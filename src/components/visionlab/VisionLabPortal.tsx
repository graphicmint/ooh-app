import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Eye,
  FileDown,
  FileImage,
  Flame,
  Focus,
  ImagePlus,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Play,
  Presentation,
  RefreshCw,
  Route,
  Ruler,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import AoiCanvasDrawer, { getAoiStyle } from './AoiCanvasDrawer';
import CampaignBar from './CampaignBar';
import CornerPinLoupe from './CornerPinLoupe';
import CritiquePanel from './CritiquePanel';
import PitchReportModal from './PitchReportModal';
import type {
  AoiBox,
  CampaignItem,
  QuadPoint,
  VisionLabArtwork,
  VisionLabResult,
} from './types';

const VISIONLAB_API_BASE = '/visionlab-api';

const OOH_RETAIL_FORMATS = [
  'Highway Unipole',
  'Expressway Gantry',
  'International Airport Concourse',
  'Metro / Transit Station',
  'Mall Exterior Facade (LED)',
  'Retail Storefront / Atrium',
  'Digital DOOH Totem',
  'Bus Shelter / Street Furniture',
];

const VIEWING_DISTANCES = [
  '15m (In-Store / Retail)',
  '30m (Pedestrian / Mall)',
  '100m (Arterial Road)',
  '200m (Highway at 80 km/h)',
];

const FULL_QUAD: QuadPoint[] = [
  [0.02, 0.02],
  [0.98, 0.02],
  [0.98, 0.98],
  [0.02, 0.98],
];

const DEFAULT_SITE_QUAD: QuadPoint[] = [
  [0.25, 0.18],
  [0.75, 0.18],
  [0.75, 0.58],
  [0.25, 0.58],
];

function readImageFileInstant(file: File, idx: number): Promise<VisionLabArtwork> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        resolve({
          id: `${file.name}-${Date.now()}-${idx}`,
          name: file.name,
          isPdf: false,
          width: img.naturalWidth,
          height: img.naturalHeight,
          data_url: dataUrl,
        });
      };
      img.onerror = () => reject(new Error(`Unable to read image: ${file.name}`));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function cropDataUrlByQuad(dataUrl: string, quad: QuadPoint[]): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const xs = quad.map((p) => p[0]);
      const ys = quad.map((p) => p[1]);
      const minX = Math.max(0, Math.min(...xs));
      const maxX = Math.min(1, Math.max(...xs));
      const minY = Math.max(0, Math.min(...ys));
      const maxY = Math.min(1, Math.max(...ys));

      const sx = Math.round(minX * img.naturalWidth);
      const sy = Math.round(minY * img.naturalHeight);
      const sw = Math.max(10, Math.round((maxX - minX) * img.naturalWidth));
      const sh = Math.max(10, Math.round((maxY - minY) * img.naturalHeight));

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      }
      resolve(canvas.toDataURL('image/png'));
    };
    img.src = dataUrl;
  });
}

async function dataUrlToFile(dataUrl: string, filename: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename.replace(/[^\w.-]+/g, '_'), {
    type: blob.type || 'image/png',
  });
}

export function VisionLabPortal() {
  // Backend health status (via /visionlab-api/health)
  const [engineStatus, setEngineStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [geminiReady, setGeminiReady] = useState(false);

  // Campaign State
  const [campaignName, setCampaignName] = useState('Q4 OOH Pre-Test Campaign');
  const [campaignItems, setCampaignItems] = useState<CampaignItem[]>([]);
  const [isExportingCampaign, setIsExportingCampaign] = useState(false);

  // Creative & PDF State
  const [artworks, setArtworks] = useState<VisionLabArtwork[]>([]);
  const [activeArtworkId, setActiveArtworkId] = useState<string | null>(null);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [isDraggingCreative, setIsDraggingCreative] = useState(false);
  const [isCarouselExpanded, setIsCarouselExpanded] = useState(false);
  const [pdfCropQuad, setPdfCropQuad] = useState<QuadPoint[]>(FULL_QUAD);
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string | null>(null);

  // Format, Distance & AOI State
  const [oohFormat, setOohFormat] = useState('Highway Unipole');
  const [viewingDistance, setViewingDistance] = useState('100m (Arterial Road)');
  const [aois, setAois] = useState<AoiBox[]>([]);

  // Custom Site State
  const [customBgFile, setCustomBgFile] = useState<File | null>(null);
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [customQuad, setCustomQuad] = useState<QuadPoint[]>(DEFAULT_SITE_QUAD);

  // Analysis & Export State
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<'pptx' | 'jpg' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionLabResult | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [heatmapOpacity, setHeatmapOpacity] = useState(55);
  const [showAoisOnResult, setShowAoisOnResult] = useState(true);
  const [envViewMode, setEnvViewMode] = useState<'mockup' | 'gaze_path' | 'distance_blur'>('mockup');

  const creativeInputRef = useRef<HTMLInputElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const resultsAnchorRef = useRef<HTMLDivElement | null>(null);

  const activeArtwork = artworks.find((a) => a.id === activeArtworkId) || artworks[0] || null;
  const effectiveCreativeUrl =
    activeArtwork?.isPdf && croppedPreviewUrl
      ? croppedPreviewUrl
      : activeArtwork?.data_url || null;

  const checkEngineHealth = async () => {
    setEngineStatus('checking');
    try {
      const res = await fetch(`${VISIONLAB_API_BASE}/health`, { method: 'GET' });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setGeminiReady(Boolean(data?.gemini_configured));
        setEngineStatus('online');
      } else {
        setEngineStatus('offline');
      }
    } catch {
      setEngineStatus('offline');
    }
  };

  useEffect(() => {
    checkEngineHealth();
  }, []);

  useEffect(() => {
    return () => {
      if (customBgUrl) URL.revokeObjectURL(customBgUrl);
    };
  }, [customBgUrl]);

  // Update cropped preview whenever PDF crop quad changes
  useEffect(() => {
    if (!activeArtwork || !activeArtwork.isPdf) {
      setCroppedPreviewUrl(null);
      return;
    }
    let cancelled = false;
    cropDataUrlByQuad(activeArtwork.data_url, pdfCropQuad).then((url) => {
      if (!cancelled) setCroppedPreviewUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [activeArtwork?.id, pdfCropQuad]);

  const handleUploadCreatives = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setError(null);

    const pdfFiles = files.filter(
      (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
    );
    const imageFiles = files.filter(
      (f) =>
        !pdfFiles.includes(f) &&
        (f.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(f.name))
    );

    if (!pdfFiles.length && !imageFiles.length) {
      setError('Please upload JPG, PNG, WEBP, or PDF files.');
      return;
    }

    const collected: VisionLabArtwork[] = [];
    try {
      // Read JPG/PNG/WEBP instantly on client
      if (imageFiles.length > 0) {
        const imgs = await Promise.all(
          imageFiles.map((f, idx) => readImageFileInstant(f, idx))
        );
        collected.push(...imgs);
      }

      // Extract PDF pages via /visionlab-api/extract-creative
      if (pdfFiles.length > 0) {
        setIsExtractingPdf(true);
        const formData = new FormData();
        pdfFiles.forEach((f) => formData.append('files', f));
        const res = await fetch(`${VISIONLAB_API_BASE}/extract-creative`, {
          method: 'POST',
          body: formData,
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || 'Failed to extract PDF pages.');
        }
        const data = await res.json();
        const pdfPages: VisionLabArtwork[] = (data.pages || []).map(
          (p: VisionLabArtwork) => ({ ...p, isPdf: true })
        );
        collected.push(...pdfPages);
      }

      setArtworks(collected);
      setActiveArtworkId(collected[0]?.id || null);
      setPdfCropQuad(FULL_QUAD);
      setAois([]);
      setResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load creative(s).');
    } finally {
      setIsExtractingPdf(false);
    }
  };

  const handleSelectArtwork = (id: string) => {
    setActiveArtworkId(id);
    setPdfCropQuad(FULL_QUAD);
    setAois([]);
    setResult(null);
  };

  const handleCustomBgChange = (bgFile: File | null) => {
    if (customBgUrl) URL.revokeObjectURL(customBgUrl);
    setCustomBgFile(bgFile);
    setCustomBgUrl(bgFile ? URL.createObjectURL(bgFile) : null);
    if (!bgFile) setCustomQuad(DEFAULT_SITE_QUAD);
  };

  const handleAnalyze = async () => {
    if (!activeArtwork || !effectiveCreativeUrl) return;
    setIsAnalyzing(true);
    setError(null);

    try {
      const creativeFile = await dataUrlToFile(
        effectiveCreativeUrl,
        `${activeArtwork.name}.png`
      );
      const formData = new FormData();
      formData.append('file', creativeFile);
      formData.append(
        'environment_preset',
        customBgFile ? 'Custom Site Photo' : 'Clean Canvas (Studio Mode)'
      );
      formData.append('ooh_format', oohFormat);
      formData.append('viewing_distance', viewingDistance);
      formData.append('aois', JSON.stringify(aois));
      if (customBgFile) {
        formData.append('custom_bg', customBgFile);
        formData.append('custom_quad', JSON.stringify(customQuad));
      }

      const res = await fetch(`${VISIONLAB_API_BASE}/analyze`, {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Analysis failed (${res.status})`);
      }

      const data: VisionLabResult = await res.json();
      data.context = { ...(data.context || {}), filename: activeArtwork.name };
      setResult(data);
      setEngineStatus('online');
      setTimeout(() => {
        resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze creative.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAddToCampaign = () => {
    if (!result) return;
    setCampaignItems((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ...result,
      },
    ]);
  };

  const handleExportFile = async (fmt: 'pptx' | 'jpg') => {
    if (!result) return;
    setExportingFmt(fmt);
    try {
      const res = await fetch(`${VISIONLAB_API_BASE}/export/${fmt}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(result),
      });
      if (!res.ok) throw new Error(`Export ${fmt.toUpperCase()} failed`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ooh-visionlab-report.${fmt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to export ${fmt.toUpperCase()}`);
    } finally {
      setExportingFmt(null);
    }
  };

  const handleExportCampaignPptx = async () => {
    if (campaignItems.length === 0) return;
    setIsExportingCampaign(true);
    try {
      const res = await fetch(`${VISIONLAB_API_BASE}/export/campaign-pptx`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_name: campaignName, items: campaignItems }),
      });
      if (!res.ok) throw new Error('Campaign PPTX export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(campaignName || 'ooh-campaign').toLowerCase().replace(/[^\w-]+/g, '-')}.pptx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export Campaign PPTX.');
    } finally {
      setIsExportingCampaign(false);
    }
  };

  return (
    <div className="bg-tech-grid flex-1 w-full text-zinc-100 flex flex-col">
      {/* Studio Sub-Header Bar */}
      <div className="no-print border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-zinc-950 shadow-lg shadow-amber-500/20 ring-1 ring-white/20">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-zinc-50">OOH VisionLab</h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                  <Cpu className="h-2.5 w-2.5" /> Campaign Pre-Test AI
                </span>
                {engineStatus === 'checking' ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" /> Connecting…
                  </span>
                ) : engineStatus === 'online' ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-2.5 w-2.5" /> Engine Online
                    {geminiReady ? ' · Gemini AI' : ''}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={checkEngineHealth}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
                    title="Click to re-check VisionLab backend"
                  >
                    <AlertTriangle className="h-2.5 w-2.5" /> Backend Waking · Retry
                    <RefreshCw className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-zinc-400">
                Visual Saliency Telemetry &amp; Media Readiness Studio
              </p>
            </div>
          </div>

          {result && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleAddToCampaign}
                className="flex items-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition-colors"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save to Campaign
              </button>
              <button
                type="button"
                disabled={exportingFmt === 'pptx'}
                onClick={() => handleExportFile('pptx')}
                className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-sky-500/60 hover:text-sky-300 transition-colors disabled:opacity-50"
              >
                <Presentation className="h-3.5 w-3.5 text-sky-400" />
                {exportingFmt === 'pptx' ? 'Saving…' : 'Save PPTX'}
              </button>
              <button
                type="button"
                disabled={exportingFmt === 'jpg'}
                onClick={() => handleExportFile('jpg')}
                className="flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors disabled:opacity-50"
              >
                <FileImage className="h-3.5 w-3.5 text-emerald-400" />
                {exportingFmt === 'jpg' ? 'Saving…' : 'Save JPG'}
              </button>
              <button
                type="button"
                onClick={() => setShowReport(true)}
                className="flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
              >
                <FileDown className="h-3.5 w-3.5" />
                Save PDF
              </button>
            </div>
          )}
        </div>
      </div>

      <main className="no-print mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {/* 1. Campaign Bar */}
        <CampaignBar
          campaignName={campaignName}
          onChangeCampaignName={setCampaignName}
          campaignItems={campaignItems}
          onRemoveItem={(id) =>
            setCampaignItems((prev) => prev.filter((it) => it.id !== id))
          }
          onNewCampaign={() => {
            setCampaignName('New OOH Campaign');
            setCampaignItems([]);
          }}
          onExportCampaignPptx={handleExportCampaignPptx}
          isExportingCampaign={isExportingCampaign}
        />

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* 2. Upload Creative (Left) + Creative Preview / PDF Cropper (Right) */}
        <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 backdrop-blur-xl p-5 shadow-2xl space-y-4">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* Left: Upload Creative Card + OOH/Retail & Viewing Distance Dropdowns */}
            <div className="lg:col-span-5 space-y-4">
              <div
                role="button"
                tabIndex={0}
                onClick={() => creativeInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') creativeInputRef.current?.click();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingCreative(true);
                }}
                onDragLeave={() => setIsDraggingCreative(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingCreative(false);
                  handleUploadCreatives(e.dataTransfer.files);
                }}
                className={`group flex flex-col justify-between rounded-2xl border p-5 text-left transition-all cursor-pointer ${
                  isDraggingCreative
                    ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50'
                    : activeArtwork
                    ? 'border-amber-500/60 bg-gradient-to-br from-amber-500/10 via-zinc-900/90 to-zinc-950'
                    : 'border-dashed border-zinc-700 bg-zinc-900/70 hover:border-amber-500/60'
                }`}
              >
                <input
                  ref={creativeInputRef}
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => handleUploadCreatives(e.target.files)}
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
                    <Upload className="h-5 w-5" />
                  </div>
                  {isExtractingPdf ? (
                    <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                      Extracting PDF…
                    </span>
                  ) : activeArtwork ? (
                    <span className="max-w-[180px] truncate rounded-full bg-amber-500/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                      {artworks.length > 1
                        ? `${artworks.length} pages/files`
                        : activeArtwork.name}
                    </span>
                  ) : (
                    <span className="rounded-full border border-zinc-700 bg-zinc-800/80 px-2.5 py-0.5 font-mono text-[10px] text-zinc-400">
                      JPG · PNG · WEBP · PDF
                    </span>
                  )}
                </div>
                <div className="mt-4">
                  <h2 className="text-sm font-semibold text-zinc-100">1. Upload Creative</h2>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                    Drop JPG, PNG, WEBP, or multi-page PDF artworks here, or click to browse.
                  </p>
                </div>
              </div>

              {/* OOH & Retail Format Dropdown */}
              <div className="space-y-1.5">
                <label
                  htmlFor="ooh-format-select"
                  className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                >
                  <MapPin className="h-3.5 w-3.5 text-amber-400" />
                  OOH &amp; Retail Format
                </label>
                <div className="relative">
                  <select
                    id="ooh-format-select"
                    value={oohFormat}
                    onChange={(e) => setOohFormat(e.target.value)}
                    className="w-full appearance-none rounded-xl border border-zinc-700/80 bg-zinc-950/90 px-3.5 py-2.5 pr-9 text-xs font-medium text-zinc-100 focus:border-amber-500 focus:outline-none"
                  >
                    {OOH_RETAIL_FORMATS.map((fmt) => (
                      <option key={fmt} value={fmt}>
                        {fmt}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                </div>
              </div>

              {/* Viewing Distance Dropdown */}
              <div className="space-y-1.5">
                <label
                  htmlFor="viewing-distance-select"
                  className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                >
                  <Ruler className="h-3.5 w-3.5 text-sky-400" />
                  Viewing Distance
                </label>
                <div className="relative">
                  <select
                    id="viewing-distance-select"
                    value={viewingDistance}
                    onChange={(e) => setViewingDistance(e.target.value)}
                    className="w-full appearance-none rounded-xl border border-zinc-700/80 bg-zinc-950/90 px-3.5 py-2.5 pr-9 text-xs font-medium text-zinc-100 focus:border-sky-500 focus:outline-none"
                  >
                    {VIEWING_DISTANCES.map((dist) => (
                      <option key={dist} value={dist}>
                        {dist}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                </div>
              </div>
            </div>

            {/* Right: Uploaded Creative Preview (or PDF TL/TR/BL/BR Cropper with 4x Zoom) */}
            <div className="lg:col-span-7">
              {!activeArtwork ? (
                <div className="flex h-64 items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/60 p-6 text-center">
                  <p className="text-xs text-zinc-500">
                    Uploaded creative preview will appear here on the right.
                  </p>
                </div>
              ) : activeArtwork.isPdf ? (
                <div className="rounded-2xl border border-amber-500/30 bg-zinc-950/80 p-3.5">
                  <CornerPinLoupe
                    imageUrl={activeArtwork.data_url}
                    altText={activeArtwork.name}
                    quad={pdfCropQuad}
                    onChangeQuad={setPdfCropQuad}
                    defaultQuad={FULL_QUAD}
                    title="PDF Creative Selector — drag TL, TR, BR, BL to isolate the exact creative"
                    accentColor="#f59e0b"
                    maxHeightClass="max-h-[420px]"
                  />
                </div>
              ) : (
                <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-200">{activeArtwork.name}</span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {activeArtwork.width}×{activeArtwork.height} px
                    </span>
                  </div>
                  <div className="flex justify-center rounded-xl bg-zinc-950 p-2">
                    <img
                      src={activeArtwork.data_url}
                      alt={activeArtwork.name}
                      className="max-h-[380px] w-auto max-w-full rounded-lg object-contain"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Multi-Page PDF / Multi-Artwork Expandable Strip */}
          {artworks.length > 1 && (
            <div className="w-full rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-amber-400" />
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    Uploaded Creatives &amp; PDF Pages ({artworks.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCarouselExpanded((v) => !v)}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-300 hover:border-amber-500/50 hover:text-amber-300 transition-colors"
                >
                  {isCarouselExpanded ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                  {isCarouselExpanded ? 'Compact Strip' : 'Expand Full Width'}
                </button>
              </div>

              {isCarouselExpanded ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {artworks.map((art) => {
                    const selected = art.id === activeArtwork?.id;
                    return (
                      <button
                        key={art.id}
                        type="button"
                        onClick={() => handleSelectArtwork(art.id)}
                        className={`flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                          selected
                            ? 'border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/50'
                            : 'border-zinc-800 bg-zinc-900/70 hover:border-zinc-600'
                        }`}
                      >
                        <div className="h-28 w-full bg-zinc-950 flex items-center justify-center p-1.5">
                          <img
                            src={art.data_url}
                            alt={art.name}
                            className="max-h-full max-w-full object-contain rounded"
                          />
                        </div>
                        <div className="px-2.5 py-1.5 border-t border-zinc-800/80">
                          <p className="truncate font-mono text-[11px] font-medium text-zinc-200">
                            {art.name}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="relative flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      carouselRef.current?.scrollBy({ left: -340, behavior: 'smooth' })
                    }
                    aria-label="Previous artwork"
                    className="flex h-20 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-amber-500/50"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div
                    ref={carouselRef}
                    className="flex flex-1 gap-3 overflow-x-auto scroll-smooth py-1"
                  >
                    {artworks.map((art) => {
                      const selected = art.id === activeArtwork?.id;
                      return (
                        <button
                          key={art.id}
                          type="button"
                          onClick={() => handleSelectArtwork(art.id)}
                          className={`flex w-44 shrink-0 flex-col overflow-hidden rounded-xl border text-left transition-all ${
                            selected
                              ? 'border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/50'
                              : 'border-zinc-800 bg-zinc-900/70 hover:border-zinc-600'
                          }`}
                        >
                          <div className="h-20 w-full bg-zinc-950 flex items-center justify-center p-1">
                            <img
                              src={art.data_url}
                              alt={art.name}
                              className="max-h-full max-w-full object-contain rounded"
                            />
                          </div>
                          <div className="px-2 py-1 border-t border-zinc-800/80">
                            <p className="truncate font-mono text-[10px] font-medium text-zinc-200">
                              {art.name}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      carouselRef.current?.scrollBy({ left: 340, behavior: 'smooth' })
                    }
                    aria-label="Next artwork"
                    className="flex h-20 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-amber-500/50"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 3. Selection Area for Brand Logo, Headline, Product/CTA */}
        {effectiveCreativeUrl && (
          <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 backdrop-blur-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <SlidersHorizontal className="h-4 w-4 text-amber-400" />
                AOI Selection Area (Brand Logo, Headline, Product/CTA)
              </h2>
              <span className="font-mono text-[11px] text-zinc-400">{activeArtwork?.name}</span>
            </div>
            <AoiCanvasDrawer imageUrl={effectiveCreativeUrl} aois={aois} onChangeAois={setAois} />
          </section>
        )}

        {/* 4. Upload Custom Site (Left) + Inspect Loupe (Right) + Run Analysis */}
        <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 backdrop-blur-xl p-5 shadow-2xl space-y-4">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* Left: Upload Custom Site Card + Run CTA */}
            <div className="lg:col-span-5 space-y-4">
              <div
                role="button"
                tabIndex={0}
                onClick={() => bgInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') bgInputRef.current?.click();
                }}
                className={`group flex flex-col justify-between rounded-2xl border p-5 text-left transition-all cursor-pointer ${
                  customBgUrl
                    ? 'border-emerald-400/70 bg-gradient-to-br from-emerald-500/10 via-zinc-900/90 to-zinc-950'
                    : 'border-zinc-800/90 bg-zinc-900/70 hover:border-emerald-500/50'
                }`}
              >
                <input
                  ref={bgInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleCustomBgChange(f);
                  }}
                />
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
                    <ImagePlus className="h-5 w-5" />
                  </div>
                  {customBgFile ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCustomBgChange(null);
                      }}
                      title="Remove custom site photo"
                      className="flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-rose-500/50 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" /> Clear Site
                    </button>
                  ) : (
                    <span className="rounded-full border border-zinc-700 bg-zinc-800/80 px-2.5 py-0.5 font-mono text-[10px] text-zinc-400">
                      OPTIONAL · 4-PIN WARP
                    </span>
                  )}
                </div>
                <div className="mt-4">
                  <h2 className="text-sm font-semibold text-zinc-100">2. Upload Custom Site</h2>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                    {customBgFile
                      ? `Loaded: ${customBgFile.name} — adjust the 4 pins with the inspect loupe on the right.`
                      : 'Optional: upload a real-world site photo to composite your creative in-situ, or leave empty for isolated creative analysis.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={!activeArtwork || isAnalyzing}
                onClick={handleAnalyze}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-6 py-3 text-xs font-bold text-zinc-950 shadow-lg shadow-amber-500/20 hover:from-amber-400 hover:to-orange-400 transition-all disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Running Saliency &amp; Vision AI…
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    {result ? 'Re-Run Vision Analysis' : 'Run Vision Analysis'}
                  </>
                )}
              </button>
            </div>

            {/* Right: Custom Site Preview with 4-Pin Inspect Loupe */}
            <div className="lg:col-span-7">
              {!customBgUrl ? (
                <div className="flex h-52 items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/60 p-6 text-center">
                  <p className="text-xs text-zinc-500">
                    No custom site uploaded — analysis will run on the isolated creative. Upload a site photo on the left to inspect &amp; pin hoarding corners here.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-emerald-500/30 bg-zinc-950/80 p-3.5">
                  <CornerPinLoupe
                    imageUrl={customBgUrl}
                    altText="Custom site background"
                    quad={customQuad}
                    onChangeQuad={setCustomQuad}
                    defaultQuad={DEFAULT_SITE_QUAD}
                    title="Custom Site 4-Corner Pin & Inspect Loupe"
                    accentColor="#10b981"
                    maxHeightClass="max-h-[540px]"
                  />
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 5. Vertical Results Stack: Heatmap -> Environmental Mockup -> Media Readiness */}
        {result && (
          <div ref={resultsAnchorRef} className="space-y-6">
            {/* 5A. Heatmap Section */}
            <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 backdrop-blur-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Flame className="h-4 w-4 text-amber-400" />
                  VAS Heatmap (Artwork-Masked Visual Saliency)
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 rounded-lg border border-zinc-700/80 bg-zinc-950 px-3 py-1 text-xs text-zinc-300">
                    <span>Opacity</span>
                    <input
                      type="range"
                      min={10}
                      max={95}
                      value={heatmapOpacity}
                      onChange={(e) => setHeatmapOpacity(Number(e.target.value))}
                      className="h-1.5 w-24 accent-amber-500 cursor-pointer"
                    />
                    <span className="w-8 text-right font-mono tabular-nums text-amber-300">
                      {heatmapOpacity}%
                    </span>
                  </label>
                  {result.aoi_metrics && result.aoi_metrics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAoisOnResult((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        showAoisOnResult
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                          : 'border-zinc-700 bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      AOIs {showAoisOnResult ? 'On' : 'Off'}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex justify-center rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="relative inline-block max-w-full">
                  <img
                    src={result.overlays.mockup}
                    alt="Creative base for heatmap"
                    className="block max-h-[520px] w-auto rounded-lg object-contain"
                  />
                  <img
                    src={result.overlays.heatmap_lut}
                    alt="VAS Heatmap Overlay"
                    style={{ opacity: heatmapOpacity / 100 }}
                    className="pointer-events-none absolute inset-0 h-full w-full rounded-lg object-contain"
                  />
                  {showAoisOnResult && result.aoi_metrics && result.aoi_metrics.length > 0 && (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    >
                      {result.aoi_metrics.map((aoi) => {
                        if (!aoi.poly_norm || aoi.poly_norm.length < 3) return null;
                        const style = getAoiStyle(aoi.label);
                        return (
                          <polygon
                            key={aoi.id || aoi.label}
                            points={aoi.poly_norm.map((p) => `${p[0] * 100},${p[1] * 100}`).join(' ')}
                            fill="transparent"
                            stroke={style.color}
                            strokeWidth="0.45"
                          />
                        );
                      })}
                    </svg>
                  )}
                </div>
              </div>
            </section>

            {/* 5B. Environmental Mockup (+ Gaze Path & Distance Blur) Section */}
            <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 backdrop-blur-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Eye className="h-4 w-4 text-sky-400" />
                  Environmental Mockup &amp; Viewing Simulation
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'mockup', label: 'Environmental Mockup', icon: Eye },
                      { id: 'gaze_path', label: 'Gaze Path (1–5)', icon: Route },
                      {
                        id: 'distance_blur',
                        label: `Distance Blur (${result.context?.viewing_distance})`,
                        icon: Focus,
                      },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = envViewMode === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setEnvViewMode(tab.id)}
                        className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-sky-500 text-zinc-950 font-semibold'
                            : 'bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-center rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <img
                  src={result.overlays[envViewMode] || result.overlays.mockup}
                  alt={envViewMode}
                  className="block max-h-[520px] w-auto rounded-lg object-contain"
                />
              </div>
            </section>

            {/* 5C. Media Readiness Section */}
            <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 backdrop-blur-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Cpu className="h-4 w-4 text-emerald-400" />
                  Media Readiness &amp; AI Audit
                </h2>
                <button
                  type="button"
                  onClick={handleAddToCampaign}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 transition-colors"
                >
                  <BookmarkPlus className="h-4 w-4" />
                  Save Analysis to Campaign
                </button>
              </div>
              <CritiquePanel
                critique={result.critique}
                aoiMetrics={result.aoi_metrics}
                billboardCaptureShare={result.billboard_capture_share}
                isStudio={result.context?.is_studio}
              />
            </section>
          </div>
        )}
      </main>

      {showReport && <PitchReportModal result={result} onClose={() => setShowReport(false)} />}
    </div>
  );
}

export default VisionLabPortal;
