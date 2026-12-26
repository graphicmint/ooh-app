import express from 'express';
import cors from 'cors';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Optional Supabase persistence (Postgres + Storage)
const SUPABASE_URL = process.env.SUPABASE_URL?.trim();
const SUPABASE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY)?.trim();
const SUPABASE_STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'uploads';
const useSupabase = Boolean(SUPABASE_URL && SUPABASE_KEY);
const supabase = useSupabase
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } })
  : null;
let storageBucketReady = false;

app.use(cors());

// Embedded OOH VisionLab Python/FastAPI backend + /visionlab-api reverse proxy
// Mounted before express.json/urlencoded so multipart/form-data uploads stream intact.
const VISIONLAB_PORT = Number(process.env.VISIONLAB_PORT || 8001);
const VISIONLAB_BACKEND_DIR = path.join(__dirname, 'visionlab-backend');
const EXPLICIT_VISIONLAB_URL = (
  process.env.VISIONLAB_API_URL ||
  process.env.VAS_OOH_URL ||
  process.env.VITE_VAS_OOH_URL ||
  ''
)
  .trim()
  .replace(/\/+$/, '');

const USE_EMBEDDED_VISIONLAB =
  !EXPLICIT_VISIONLAB_URL && fs.existsSync(path.join(VISIONLAB_BACKEND_DIR, 'main.py'));

const VISIONLAB_UPSTREAM_URL =
  EXPLICIT_VISIONLAB_URL || `http://127.0.0.1:${VISIONLAB_PORT}`;

function resolveVisionLabPython() {
  const candidates = [
    process.env.VISIONLAB_PYTHON,
    path.join(VISIONLAB_BACKEND_DIR, '.venv', 'bin', 'python'),
    path.join(VISIONLAB_BACKEND_DIR, 'venv', 'bin', 'python'),
    '/opt/visionlab-venv/bin/python',
    process.platform === 'win32' ? 'python' : 'python3',
  ].filter(Boolean);

  for (const bin of candidates) {
    if (bin.includes(path.sep) || bin.includes('/')) {
      if (fs.existsSync(bin)) return bin;
    } else {
      return bin;
    }
  }
  return 'python3';
}

let visionlabProc = null;
let visionlabShuttingDown = false;
let visionlabRestartCount = 0;

function startEmbeddedVisionLab() {
  if (!USE_EMBEDDED_VISIONLAB || visionlabShuttingDown) return;
  const pythonBin = resolveVisionLabPython();
  console.log(
    `[visionlab] Starting embedded FastAPI engine on 127.0.0.1:${VISIONLAB_PORT} using ${pythonBin}`
  );

  visionlabProc = spawn(
    pythonBin,
    ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(VISIONLAB_PORT)],
    {
      cwd: VISIONLAB_BACKEND_DIR,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  visionlabProc.stdout?.on('data', (d) => {
    process.stdout.write(`[visionlab] ${d}`);
  });
  visionlabProc.stderr?.on('data', (d) => {
    process.stderr.write(`[visionlab] ${d}`);
  });

  visionlabProc.on('error', (err) => {
    console.error('[visionlab] Failed to spawn Python backend:', err.message);
  });

  visionlabProc.on('exit', (code, signal) => {
    visionlabProc = null;
    if (visionlabShuttingDown) return;
    console.warn(`[visionlab] Backend exited (code=${code}, signal=${signal})`);
    if (visionlabRestartCount < 5) {
      visionlabRestartCount += 1;
      setTimeout(startEmbeddedVisionLab, 3000);
    } else {
      console.error('[visionlab] Max restart attempts reached; not restarting.');
    }
  });
}

function stopEmbeddedVisionLab() {
  visionlabShuttingDown = true;
  if (visionlabProc && !visionlabProc.killed) {
    visionlabProc.kill('SIGTERM');
  }
}

if (USE_EMBEDDED_VISIONLAB) {
  startEmbeddedVisionLab();
  process.on('SIGINT', () => {
    stopEmbeddedVisionLab();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    stopEmbeddedVisionLab();
    process.exit(0);
  });
  process.on('exit', stopEmbeddedVisionLab);
}

app.use('/visionlab-api', async (req, res) => {
  const targetUrl = `${VISIONLAB_UPSTREAM_URL}/api${req.url}`;
  try {
    const headers = {};
    if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
    if (req.headers['accept']) headers['accept'] = req.headers['accept'];

    let body;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      }
      body = Buffer.concat(chunks);
    }

    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers,
      body,
      signal: AbortSignal.timeout(120000),
    });

    res.status(upstreamRes.status);
    const contentType = upstreamRes.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    const contentDisposition = upstreamRes.headers.get('content-disposition');
    if (contentDisposition) res.setHeader('Content-Disposition', contentDisposition);

    const arrayBuffer = await upstreamRes.arrayBuffer();
    res.send(Buffer.from(arrayBuffer));
  } catch (err) {
    console.error(`VisionLab proxy error (${req.method} ${targetUrl}):`, err?.message || err);
    res.status(502).json({
      detail: `OOH VisionLab backend at ${VISIONLAB_UPSTREAM_URL} is starting up or unreachable. Please retry in a few seconds.`,
    });
  }
});

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Directories
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'sites.json');
const CATEGORIES_FILE = path.join(DATA_DIR, 'categories.json');
const VENDORS_FILE = path.join(DATA_DIR, 'vendors.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DIST_DIR = path.join(__dirname, 'dist');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Serve static assets (including PWA manifest, service worker, and icons)
app.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets')));
app.use('/uploads', express.static(UPLOADS_DIR));
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
}
app.use(express.static(PUBLIC_DIR));

// Default Seed Data
const DEFAULT_CLIENT_CATEGORIES = [
  'Electronics',
  'Wires & Cables',
  'Banking',
  'NBFC & Financial Services',
  'Lighting & Bulbs',
  'News Channels & Media',
  'Jewellery & Luxury',
  'FMCG & Beverages',
  'Automobile & EVs',
  'Real Estate & Infra',
  'E-Commerce & Quick Commerce',
  'Healthcare & Pharma',
  'Education & EdTech',
  'Fashion & Apparel',
  'Telecom & Tech',
  'Cement & Building Materials',
  'Government & Public Sector',
  'Entertainment & OTT',
];

const DEFAULT_VENDORS = [
  { id: 'v-1', name: 'Times OOH', contact_person: 'Corporate Sales Desk', phone: '+91 22 6635 3535', email: 'sales@timesooh.in' },
  { id: 'v-2', name: 'Bright Outdoor Media Ltd.', contact_person: 'Yogesh Lakhani', phone: '+91 98200 44555', email: 'info@brightoutdoor.com' },
  { id: 'v-3', name: 'Pioneer Publicity Corp.', contact_person: 'Regional Director', phone: '+91 11 2332 7788', email: 'business@pioneerpublicity.com' },
  { id: 'v-4', name: 'Laqshya Media Group', contact_person: 'Key Accounts Lead', phone: '+91 22 4055 9900', email: 'ooh@laqshyamedia.com' },
  { id: 'v-5', name: 'Signpost India Ltd.', contact_person: 'Strategic Alliances', phone: '+91 22 6128 0000', email: 'connect@signpostindia.com' },
  { id: 'v-6', name: 'Jagran Engage', contact_person: 'Outdoor Operations', phone: '+91 120 407 1000', email: 'engage@jagran.com' },
  { id: 'v-7', name: 'TDI International India', contact_person: 'Airports & Metro Lead', phone: '+91 11 4165 5555', email: 'corp@tdiindia.com' },
];

async function readConfigKey(key, localFile, fallbackValue) {
  if (useSupabase) {
    const { data, error } = await supabase
      .from('ooh_config')
      .select('data')
      .eq('key', key)
      .maybeSingle();
    if (error) {
      console.error(`Supabase readConfigKey(${key}) error:`, error.message);
      return fallbackValue;
    }
    if (data && data.data !== undefined) {
      return data.data;
    }
    // Seed from local file if present, otherwise fallbackValue
    let seed = fallbackValue;
    if (fs.existsSync(localFile)) {
      try {
        seed = JSON.parse(fs.readFileSync(localFile, 'utf8'));
      } catch {
        seed = fallbackValue;
      }
    }
    await writeConfigKey(key, localFile, seed);
    return seed;
  }

  if (!fs.existsSync(localFile)) {
    fs.writeFileSync(localFile, JSON.stringify(fallbackValue, null, 2), 'utf8');
    return fallbackValue;
  }
  try {
    return JSON.parse(fs.readFileSync(localFile, 'utf8'));
  } catch {
    return fallbackValue;
  }
}

async function writeConfigKey(key, localFile, value) {
  if (useSupabase) {
    const { error } = await supabase
      .from('ooh_config')
      .upsert({ key, data: value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) {
      console.error(`Supabase writeConfigKey(${key}) error:`, error.message);
    }
    return;
  }
  fs.writeFileSync(localFile, JSON.stringify(value, null, 2), 'utf8');
}

async function readCategories() {
  return readConfigKey('categories', CATEGORIES_FILE, DEFAULT_CLIENT_CATEGORIES);
}

async function writeCategories(cats) {
  return writeConfigKey('categories', CATEGORIES_FILE, cats);
}

async function readVendors() {
  return readConfigKey('vendors', VENDORS_FILE, DEFAULT_VENDORS);
}

async function writeVendors(vendors) {
  return writeConfigKey('vendors', VENDORS_FILE, vendors);
}

function getSitePhysicalKey(site) {
  if (!site) return '';
  const normAddr = String(site.location?.address || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const normCity = String(site.location?.city || '')
    .toLowerCase()
    .trim();
  const w = Math.round(site.dimensions?.width || 0);
  const h = Math.round(site.dimensions?.height || 0);

  if (normAddr && normCity && w > 0 && h > 0) {
    return `${normCity}_${normAddr}_${w}x${h}`;
  }
  return String(site.uid || '').trim().toUpperCase();
}

function cleanSiteName(name) {
  return String(name || '')
    .replace(/\s*\((?:copy|\d+)\)/gi, '')
    .trim();
}

function consolidateSitesByUid(sitesList) {
  if (!Array.isArray(sitesList) || sitesList.length === 0) return [];
  const map = new Map();
  const physicalKeyToCanonicalUid = new Map();

  for (const site of sitesList) {
    if (!site || !site.uid) continue;
    const uid = String(site.uid).trim().toUpperCase();
    const physKey = getSitePhysicalKey(site);

    const matchedCanonicalUid = physicalKeyToCanonicalUid.get(physKey) || (map.has(uid) ? uid : null);

    if (!matchedCanonicalUid) {
      const initialCampaigns = Array.isArray(site.campaign_history) ? [...site.campaign_history] : [];
      if (
        site.client_current_brand &&
        !initialCampaigns.some(
          (c) => String(c.client_name).toLowerCase().trim() === String(site.client_current_brand).toLowerCase().trim()
        )
      ) {
        initialCampaigns.push({
          id: 'camp-base-' + uid,
          client_name: site.client_current_brand,
          client_category: site.client_category || 'General',
          campaign_name: site.notes ? site.notes.slice(0, 40) : 'Primary Campaign',
          photographs: Array.isArray(site.photographs) ? site.photographs : [],
          created_at: site.created_at || new Date().toISOString(),
          is_active: site.status === 'Booked',
        });
      }

      // Sort campaigns chronologically (newest first)
      initialCampaigns.sort((a, b) => {
        const timeA = new Date(a.created_at || a.start_date || 0).getTime();
        const timeB = new Date(b.created_at || b.start_date || 0).getTime();
        return timeB - timeA;
      });

      initialCampaigns.forEach((c, idx) => {
        c.is_active = idx === 0;
      });

      const primaryBrand = initialCampaigns.length > 0 ? initialCampaigns[0].client_name : site.client_current_brand;
      const primaryCategory = initialCampaigns.length > 0 ? initialCampaigns[0].client_category : site.client_category;

      const registeredSite = {
        ...site,
        uid,
        site_name: cleanSiteName(site.site_name),
        client_current_brand: primaryBrand,
        client_category: primaryCategory,
        campaign_history: initialCampaigns,
        photographs: Array.isArray(site.photographs) ? site.photographs : [],
      };

      map.set(uid, registeredSite);
      physicalKeyToCanonicalUid.set(physKey, uid);
    } else {
      const existing = map.get(matchedCanonicalUid);

      // Prefer canonical original UID (e.g. MAH-MUMB-0049-01 over MAH-MUMB-0049-02)
      let canonicalUid = existing.uid;
      const isExistingCopy = existing.site_name.toLowerCase().includes('copy') || existing.uid.includes('-02-');
      const isIncomingOriginal = !site.site_name.toLowerCase().includes('copy') && site.uid.includes('-01-');
      if (isExistingCopy && isIncomingOriginal) {
        canonicalUid = uid;
      }

      const mergedCampaigns = [...(existing.campaign_history || [])];

      if (Array.isArray(site.campaign_history)) {
        for (const camp of site.campaign_history) {
          const exists = mergedCampaigns.some(
            (c) =>
              c.id === camp.id ||
              (String(c.client_name).toLowerCase().trim() === String(camp.client_name).toLowerCase().trim() &&
                String(c.client_category).toLowerCase().trim() === String(camp.client_category).toLowerCase().trim())
          );
          if (!exists) mergedCampaigns.push(camp);
        }
      }

      if (
        site.client_current_brand &&
        !mergedCampaigns.some(
          (c) => String(c.client_name).toLowerCase().trim() === String(site.client_current_brand).toLowerCase().trim()
        )
      ) {
        mergedCampaigns.push({
          id: 'camp-dup-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
          client_name: site.client_current_brand,
          client_category: site.client_category || 'General',
          campaign_name: site.notes ? site.notes.slice(0, 40) : 'Archived Campaign Booking',
          photographs: Array.isArray(site.photographs) ? site.photographs : [],
          created_at: site.created_at || new Date().toISOString(),
          is_active: false,
        });
      }

      // Strict Chronological Sort of all campaigns (newest first)
      mergedCampaigns.sort((a, b) => {
        const timeA = new Date(a.created_at || a.start_date || 0).getTime();
        const timeB = new Date(b.created_at || b.start_date || 0).getTime();
        return timeB - timeA;
      });

      mergedCampaigns.forEach((c, idx) => {
        c.is_active = idx === 0;
      });

      const existingPhotoUrls = new Set((existing.photographs || []).map((p) => p.url));
      const mergedPhotos = [...(existing.photographs || [])];
      if (Array.isArray(site.photographs)) {
        for (const p of site.photographs) {
          if (!existingPhotoUrls.has(p.url)) {
            existingPhotoUrls.add(p.url);
            mergedPhotos.push(p);
          }
        }
      }

      const latestBrand = mergedCampaigns[0]?.client_name || site.client_current_brand || existing.client_current_brand;
      const latestCategory = mergedCampaigns[0]?.client_category || site.client_category || existing.client_category;

      const mergedSite = {
        ...existing,
        uid: canonicalUid,
        site_name: cleanSiteName(existing.site_name) || cleanSiteName(site.site_name),
        client_current_brand: latestBrand,
        client_category: latestCategory,
        status: site.status === 'Booked' || existing.status === 'Booked' ? 'Booked' : existing.status,
        photographs: mergedPhotos,
        campaign_history: mergedCampaigns,
        updated_at: new Date().toISOString(),
      };

      if (canonicalUid !== existing.uid) {
        map.delete(existing.uid);
      }
      map.set(canonicalUid, mergedSite);
      physicalKeyToCanonicalUid.set(physKey, canonicalUid);
    }
  }

  return Array.from(map.values());
}

async function ensureStorageBucket() {
  if (!useSupabase || storageBucketReady) return;
  const { error } = await supabase.storage.getBucket(SUPABASE_STORAGE_BUCKET);
  if (error) {
    const { error: createErr } = await supabase.storage.createBucket(SUPABASE_STORAGE_BUCKET, {
      public: true,
    });
    if (createErr && !String(createErr.message).toLowerCase().includes('already exists')) {
      throw new Error(`Failed to create Supabase storage bucket "${SUPABASE_STORAGE_BUCKET}": ${createErr.message}`);
    }
  }
  storageBucketReady = true;
}

async function uploadDataUrlToStorage(dataUrl, filename) {
  const matches = String(dataUrl).match(/^data:image\/([A-Za-z0-9-+.]+);base64,(.+)$/);
  if (!matches || matches.length !== 3) {
    throw new Error('Malformed base64 image string');
  }

  const rawSubtype = matches[1].toLowerCase();
  const ext = rawSubtype.replace('jpeg', 'jpg').replace('svg+xml', 'svg');
  const mimeType = `image/${rawSubtype}`;
  const buffer = Buffer.from(matches[2], 'base64');
  const safeName = (filename || 'upload').replace(/[^a-zA-Z0-9_-]/g, '_');
  const newFilename = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${safeName}.${ext}`;

  if (useSupabase) {
    await ensureStorageBucket();
    const { error: uploadError } = await supabase.storage
      .from(SUPABASE_STORAGE_BUCKET)
      .upload(newFilename, buffer, { contentType: mimeType, upsert: false });
    if (uploadError) {
      throw new Error(`Supabase storage upload failed: ${uploadError.message}`);
    }
    const { data: publicData } = supabase.storage
      .from(SUPABASE_STORAGE_BUCKET)
      .getPublicUrl(newFilename);
    return { url: publicData.publicUrl, filename: newFilename };
  }

  const filePath = path.join(UPLOADS_DIR, newFilename);
  fs.writeFileSync(filePath, buffer);
  return { url: `/uploads/${newFilename}`, filename: newFilename };
}

async function persistPhotoArray(photos, fallbackPrefix) {
  if (!Array.isArray(photos)) return photos;
  const result = [];
  for (const photo of photos) {
    if (photo && typeof photo.url === 'string' && photo.url.startsWith('data:image/')) {
      try {
        const uploaded = await uploadDataUrlToStorage(photo.url, photo.caption || fallbackPrefix);
        result.push({ ...photo, url: uploaded.url });
      } catch (err) {
        console.error('Image persistence failed, keeping original URL:', err.message);
        result.push(photo);
      }
    } else {
      result.push(photo);
    }
  }
  return result;
}

async function persistSiteMedia(site) {
  if (!site) return site;
  const updated = { ...site };
  if (Array.isArray(updated.photographs)) {
    updated.photographs = await persistPhotoArray(updated.photographs, updated.uid || 'site');
  }
  if (Array.isArray(updated.campaign_history)) {
    const nextHistory = [];
    for (const camp of updated.campaign_history) {
      if (camp && Array.isArray(camp.photographs)) {
        nextHistory.push({
          ...camp,
          photographs: await persistPhotoArray(camp.photographs, camp.client_name || updated.uid || 'campaign'),
        });
      } else {
        nextHistory.push(camp);
      }
    }
    updated.campaign_history = nextHistory;
  }
  return updated;
}

async function readDb() {
  if (useSupabase) {
    const { data, error } = await supabase
      .from('ooh_sites')
      .select('uid, data');
    if (error) {
      console.error('Supabase readDb error:', error.message);
      return [];
    }
    if (!data || data.length === 0) {
      // Seed once from local data/sites.json if available
      if (fs.existsSync(DB_FILE)) {
        try {
          const seedRaw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
          const consolidatedSeed = consolidateSitesByUid(seedRaw);
          if (consolidatedSeed.length > 0) {
            const persistedSeed = [];
            for (const site of consolidatedSeed) {
              persistedSeed.push(await persistSiteMedia(site));
            }
            await writeDb(persistedSeed);
            return persistedSeed;
          }
        } catch (err) {
          console.error('Failed seeding sites from local sites.json:', err);
        }
      }
      return [];
    }
    return consolidateSitesByUid(data.map((row) => row.data));
  }

  if (!fs.existsSync(DB_FILE)) {
    return [];
  }
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    const consolidated = consolidateSitesByUid(raw);
    // Persist consolidated records back to DB file
    fs.writeFileSync(DB_FILE, JSON.stringify(consolidated, null, 2), 'utf8');
    return consolidated;
  } catch (err) {
    console.error('Failed reading sites.json:', err);
    return [];
  }
}

async function writeDb(sites) {
  const consolidated = consolidateSitesByUid(sites);

  if (useSupabase) {
    const now = new Date().toISOString();
    for (const s of consolidated) {
      const row = {
        uid: s.uid,
        data: s,
        updated_at: now,
      };
      const { error: upsertErr } = await supabase
        .from('ooh_sites')
        .upsert(row, { onConflict: 'uid' });
      if (upsertErr) {
        throw new Error(`Supabase writeDb upsert error (${s.uid}): ${upsertErr.message}`);
      }
    }

    // Remove any rows in Supabase that are no longer in consolidated
    const { data: existingRows, error: listErr } = await supabase
      .from('ooh_sites')
      .select('uid');
    if (!listErr && Array.isArray(existingRows)) {
      const activeUids = new Set(consolidated.map((s) => s.uid));
      const staleUids = existingRows.map((r) => r.uid).filter((uid) => !activeUids.has(uid));
      if (staleUids.length > 0) {
        const { error: delErr } = await supabase
          .from('ooh_sites')
          .delete()
          .in('uid', staleUids);
        if (delErr) {
          console.error('Supabase writeDb delete stale error:', delErr.message);
        }
      }
    }
    return;
  }

  fs.writeFileSync(DB_FILE, JSON.stringify(consolidated, null, 2), 'utf8');
}

// Sync helper
async function autoSyncVendorAndCategory(site) {
  if (site.client_category) {
    const cats = await readCategories();
    if (!cats.includes(site.client_category.trim())) {
      cats.push(site.client_category.trim());
      await writeCategories(cats);
    }
  }
  if (site.vendor_name) {
    const vendors = await readVendors();
    const exists = vendors.some((v) => v.name.toLowerCase() === site.vendor_name.trim().toLowerCase());
    if (!exists) {
      vendors.push({
        id: 'v-' + Date.now(),
        name: site.vendor_name.trim(),
        phone: site.vendor_contact?.trim() || undefined,
      });
      await writeVendors(vendors);
    }
  }
}

// --- REST API ROUTES ---

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'BlitzDeck & SiteSync OOH API',
    persistence: useSupabase ? 'supabase' : 'local-file',
    timestamp: new Date().toISOString(),
  });
});

// Runtime public portal config (so Render env vars work without requiring a frontend rebuild)
app.get('/api/config', (req, res) => {
  // Detect local Wi-Fi / LAN IPv4 so desktop localhost can generate a phone-reachable /field URL
  let lanIp = '';
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        if (net.family === 'IPv4' && !net.internal) {
          lanIp = net.address;
          break;
        }
      }
      if (lanIp) break;
    }
  } catch {
    // ignore
  }

  res.json({
    visionlabEmbedded: USE_EMBEDDED_VISIONLAB,
    visionlabApiBase: '/visionlab-api',
    lanIp,
    port: Number(PORT),
  });
});

// GET /api/categories
app.get('/api/categories', async (req, res) => {
  const categories = await readCategories();
  res.json({ categories });
});

// POST /api/categories
app.post('/api/categories', async (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Category name is required' });

  const categories = await readCategories();
  const trimmed = name.trim();
  if (!categories.includes(trimmed)) {
    categories.push(trimmed);
    await writeCategories(categories);
  }
  res.json({ success: true, categories });
});

// GET /api/vendors
app.get('/api/vendors', async (req, res) => {
  const vendors = await readVendors();
  res.json({ vendors });
});

// POST /api/vendors
app.post('/api/vendors', async (req, res) => {
  const vendorData = req.body;
  if (!vendorData || !vendorData.name || !vendorData.name.trim()) {
    return res.status(400).json({ error: 'Vendor name is required' });
  }

  const vendors = await readVendors();
  const trimmedName = vendorData.name.trim();
  const existing = vendors.find((v) => v.name.toLowerCase() === trimmedName.toLowerCase());

  if (!existing) {
    const newVendor = {
      id: vendorData.id || 'v-' + Date.now(),
      name: trimmedName,
      contact_person: vendorData.contact_person?.trim(),
      phone: vendorData.phone?.trim(),
      email: vendorData.email?.trim(),
    };
    vendors.push(newVendor);
    await writeVendors(vendors);
    return res.status(201).json({ success: true, vendor: newVendor, vendors });
  }
  res.json({ success: true, vendor: existing, vendors });
});

// GET /api/sites - list with search & filters
app.get('/api/sites', async (req, res) => {
  let sites = await readDb();
  const { q, category, illumination, status, city, clientCategory, vendor } = req.query;

  if (q) {
    const query = String(q).toLowerCase();
    sites = sites.filter(
      (s) =>
        s.uid.toLowerCase().includes(query) ||
        s.site_name.toLowerCase().includes(query) ||
        s.location.city.toLowerCase().includes(query) ||
        (s.client_category && s.client_category.toLowerCase().includes(query)) ||
        (s.vendor_name && s.vendor_name.toLowerCase().includes(query)) ||
        (s.client_current_brand && s.client_current_brand.toLowerCase().includes(query)) ||
        (s.location.landmark && s.location.landmark.toLowerCase().includes(query))
    );
  }

  if (category && category !== 'All') {
    sites = sites.filter((s) => s.category === category);
  }

  if (illumination && illumination !== 'All') {
    sites = sites.filter((s) => s.illumination === illumination);
  }

  if (status && status !== 'All') {
    sites = sites.filter((s) => s.status === status);
  }

  if (city && city !== 'All') {
    sites = sites.filter((s) => s.location.city === city);
  }

  if (clientCategory && clientCategory !== 'All') {
    sites = sites.filter((s) => s.client_category === clientCategory);
  }

  if (vendor && vendor !== 'All') {
    sites = sites.filter((s) => s.vendor_name === vendor);
  }

  res.json({ total: sites.length, sites });
});

// GET /api/sites/:uid - single site
app.get('/api/sites/:uid', async (req, res) => {
  const sites = await readDb();
  const site = sites.find((s) => s.uid === req.params.uid);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  res.json(site);
});

// POST /api/sites - create or consolidate site
app.post('/api/sites', async (req, res) => {
  try {
    const incomingSite = await persistSiteMedia(req.body);
    if (!incomingSite.uid || !incomingSite.site_name || !incomingSite.category) {
      return res.status(400).json({ error: 'Missing mandatory fields: uid, site_name, category' });
    }

    const sites = await readDb();
    const existingIndex = sites.findIndex(
      (s) => String(s.uid).trim().toUpperCase() === String(incomingSite.uid).trim().toUpperCase()
    );

    if (existingIndex !== -1) {
      // UID already exists: consolidate and group campaigns together under single UID card
      const consolidated = consolidateSitesByUid([sites[existingIndex], incomingSite]);
      const merged = consolidated[0];
      sites[existingIndex] = merged;
      await autoSyncVendorAndCategory(merged);
      await writeDb(sites);
      return res.status(200).json(merged);
    }

    const siteWithTimestamps = {
      ...incomingSite,
      created_at: incomingSite.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await autoSyncVendorAndCategory(siteWithTimestamps);

    sites.push(siteWithTimestamps);
    await writeDb(sites);
    res.status(201).json(siteWithTimestamps);
  } catch (err) {
    console.error('POST /api/sites failed:', err);
    res.status(500).json({ error: err?.message || 'Failed to save site to database' });
  }
});

// PUT /api/sites/:uid - update site
app.put('/api/sites/:uid', async (req, res) => {
  try {
    const sites = await readDb();
    const idx = sites.findIndex((s) => s.uid === req.params.uid);
    if (idx === -1) return res.status(404).json({ error: 'Site not found' });

    const incomingBody = await persistSiteMedia(req.body);
    const updatedSite = {
      ...sites[idx],
      ...incomingBody,
      uid: req.params.uid,
      updated_at: new Date().toISOString(),
    };

    await autoSyncVendorAndCategory(updatedSite);

    sites[idx] = updatedSite;
    await writeDb(sites);
    res.json(updatedSite);
  } catch (err) {
    console.error(`PUT /api/sites/${req.params.uid} failed:`, err);
    res.status(500).json({ error: err?.message || 'Failed to update site in database' });
  }
});

// POST /api/sites/:uid/campaigns - append campaign history to site
app.post('/api/sites/:uid/campaigns', async (req, res) => {
  const sites = await readDb();
  const idx = sites.findIndex((s) => s.uid === req.params.uid);
  if (idx === -1) return res.status(404).json({ error: 'Site not found' });

  const { client_name, client_category, campaign_name, start_date, end_date, photographs, rate_booked, notes } = req.body;
  if (!client_name || !client_name.trim()) {
    return res.status(400).json({ error: 'Client name is required for campaign' });
  }

  const persistedPhotos = await persistPhotoArray(photographs || [], client_name.trim());

  const campaignRecord = {
    id: 'camp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    client_name: client_name.trim(),
    client_category: (client_category || sites[idx].client_category || 'General').trim(),
    campaign_name: campaign_name?.trim() || undefined,
    start_date: start_date || undefined,
    end_date: end_date || undefined,
    photographs: persistedPhotos,
    rate_booked: rate_booked !== undefined && rate_booked !== '' ? Number(rate_booked) : undefined,
    notes: notes?.trim() || undefined,
    created_at: new Date().toISOString(),
    is_active: true,
  };

  const existingHistory = sites[idx].campaign_history || [];
  const updatedHistory = [
    campaignRecord,
    ...existingHistory.map((c) => ({ ...c, is_active: false })),
  ];

  const updatedPhotographs = [
    ...(campaignRecord.photographs || []),
    ...(sites[idx].photographs || []),
  ];

  const updatedSite = {
    ...sites[idx],
    client_current_brand: campaignRecord.client_name,
    client_category: campaignRecord.client_category,
    status: 'Booked',
    campaign_history: updatedHistory,
    photographs: updatedPhotographs,
    updated_at: new Date().toISOString(),
  };

  await autoSyncVendorAndCategory(updatedSite);
  sites[idx] = updatedSite;
  await writeDb(sites);

  res.status(201).json({ success: true, campaign: campaignRecord, site: updatedSite });
});

// DELETE /api/sites/:uid - delete site
app.delete('/api/sites/:uid', async (req, res) => {
  let sites = await readDb();
  const exists = sites.some((s) => s.uid === req.params.uid);
  if (!exists) return res.status(404).json({ error: 'Site not found' });

  sites = sites.filter((s) => s.uid !== req.params.uid);
  await writeDb(sites);
  res.json({ success: true, message: `Site ${req.params.uid} removed.` });
});

// POST /api/upload - image upload (Supabase Storage when configured, local uploads/ fallback)
app.post('/api/upload', async (req, res) => {
  const { dataUrl, filename } = req.body;
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Invalid image data URL' });
  }

  try {
    const uploaded = await uploadDataUrlToStorage(dataUrl, filename);
    res.json({ success: true, url: uploaded.url, filename: uploaded.filename });
  } catch (err) {
    console.error('Upload write failed:', err);
    res.status(500).json({ error: 'Failed to store uploaded image' });
  }
});

// GET /api/stats
app.get('/api/stats', async (req, res) => {
  const sites = await readDb();
  const totalSites = sites.length;
  const available = sites.filter((s) => s.status === 'Available').length;
  const booked = sites.filter((s) => s.status === 'Booked').length;
  const maintenance = sites.filter((s) => s.status === 'Maintenance').length;
  const totalSqFt = sites.reduce((sum, s) => sum + s.dimensions.total_sq_ft, 0);
  const totalMonthlyVal = sites.reduce((sum, s) => sum + s.rate_per_month, 0);

  // Client category breakdown
  const clientCategoryBreakdown = {};
  sites.forEach((s) => {
    const cat = s.client_category || 'Unassigned';
    clientCategoryBreakdown[cat] = (clientCategoryBreakdown[cat] || 0) + 1;
  });

  // Vendor breakdown
  const vendorBreakdown = {};
  sites.forEach((s) => {
    const ven = s.vendor_name || 'Direct / Self';
    vendorBreakdown[ven] = (vendorBreakdown[ven] || 0) + 1;
  });

  res.json({
    totalSites,
    available,
    booked,
    maintenance,
    totalSqFt,
    totalMonthlyVal,
    clientCategoryBreakdown,
    vendorBreakdown,
  });
});

// Catch-all route to serve SPA frontend
if (fs.existsSync(DIST_DIR)) {
  app.use((req, res, next) => {
    if (
      req.method === 'GET' &&
      !req.path.startsWith('/api') &&
      !req.path.startsWith('/visionlab-api')
    ) {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    } else {
      next();
    }
  });
}

app.listen(PORT, () => {
  console.log(
    `BlitzDeck, SiteSync & OOH VisionLab Server running on http://localhost:${PORT} (persistence: ${useSupabase ? `supabase + bucket "${SUPABASE_STORAGE_BUCKET}"` : 'local-file'}, visionlab proxy: ${VISIONLAB_UPSTREAM_URL})`
  );
});
