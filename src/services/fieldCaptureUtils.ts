import type { OOHSite } from '../types/ooh';
import {
  INDIA_LOCATIONS,
  type LocationRecord,
  derivePostalCode,
  findLocationByCity,
} from '../data/indiaLocations';

export interface LiveGpsReading {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  heading: number | null;
  timestamp: string;
}

export interface ReverseGeocodeResult {
  address: string;
  landmark: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  tier: string;
  source: 'nominatim' | 'nearest_city';
}

export interface PhotoStampOptions {
  enabled: boolean;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  city?: string;
  state?: string;
  pincode?: string;
  facing?: string;
}

export interface QueuedFieldCapture {
  site: OOHSite;
  queuedAt: string;
  capturedBy?: string;
}

const OFFLINE_QUEUE_KEY = 'ooh_field_ops_sync_queue_v1';
const RECENT_CAPTURES_KEY = 'ooh_field_ops_recent_v1';

/**
 * Calculates Haversine distance in meters between two lat/lng coordinates.
 */
export function getDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000; // Earth radius in meters
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '';
  if (meters < 1000) return `${meters} m away`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km away`;
}

/**
 * Finds the closest Indian city from INDIA_LOCATIONS for offline / fallback geocoding.
 */
export function findNearestIndianLocation(lat: number, lng: number): LocationRecord {
  let best = INDIA_LOCATIONS[0];
  let bestDist = Infinity;
  for (const loc of INDIA_LOCATIONS) {
    const d = getDistanceMeters(lat, lng, loc.lat, loc.lng);
    if (d < bestDist) {
      bestDist = d;
      best = loc;
    }
  }
  return best;
}

/**
 * Converts a compass bearing (0-360 degrees) to human-readable cardinal facing.
 */
export function headingToCardinal(degrees: number): string {
  const norm = ((degrees % 360) + 360) % 360;
  const dirs = [
    'North (N)',
    'North-East (NE)',
    'East (E)',
    'South-East (SE)',
    'South (S)',
    'South-West (SW)',
    'West (W)',
    'North-West (NW)',
  ];
  const idx = Math.round(norm / 45) % 8;
  return dirs[idx];
}

/**
 * Captures high-accuracy GPS coordinates from the mobile device.
 */
export function captureLiveGps(): Promise<LiveGpsReading> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('GPS Geolocation is not supported by this browser.'));
      return;
    }

    const onSuccess = (pos: GeolocationPosition) => {
      resolve({
        latitude: Number(pos.coords.latitude.toFixed(6)),
        longitude: Number(pos.coords.longitude.toFixed(6)),
        accuracyMeters: Math.round(pos.coords.accuracy || 0),
        heading:
          pos.coords.heading !== null && !Number.isNaN(pos.coords.heading)
            ? Math.round(pos.coords.heading)
            : null,
        timestamp: new Date().toISOString(),
      });
    };

    // First attempt high-accuracy satellite/GPS fix
    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        // Fallback to network/coarse location if high-accuracy times out indoors/canyons
        if (err.code === err.TIMEOUT || err.code === err.POSITION_UNAVAILABLE) {
          navigator.geolocation.getCurrentPosition(
            onSuccess,
            (fallbackErr) => {
              reject(new Error(humanizeGeoError(fallbackErr)));
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 }
          );
        } else {
          reject(new Error(humanizeGeoError(err)));
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  });
}

function humanizeGeoError(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) {
    return 'Location permission denied. Please allow Location access in your phone browser settings.';
  }
  if (err.code === err.POSITION_UNAVAILABLE) {
    return 'GPS signal unavailable. Ensure Location / GPS is turned ON on your phone.';
  }
  if (err.code === err.TIMEOUT) {
    return 'GPS fix timed out. Step into open sky view or enter address manually.';
  }
  return err.message || 'Unable to read GPS location.';
}

/**
 * Reverse-geocodes GPS coordinates into Street Address, Landmark, City, District, State, and PIN.
 * Falls back cleanly to the nearest Indian city in INDIA_LOCATIONS when offline.
 */
export async function reverseGeocodeGps(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult> {
  const nearest = findNearestIndianLocation(lat, lng);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1&accept-language=en`;

    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};

      const roadParts = [
        addr.house_number,
        addr.road || addr.pedestrian || addr.highway,
        addr.neighbourhood || addr.residential || addr.quarter,
        addr.suburb || addr.city_district,
      ].filter(Boolean);

      const landmarkCandidate =
        addr.amenity ||
        addr.shop ||
        addr.building ||
        addr.commercial ||
        addr.industrial ||
        addr.railway ||
        addr.aeroway ||
        addr.junction ||
        addr.neighbourhood ||
        addr.suburb ||
        '';

      const rawCity =
        addr.city ||
        addr.town ||
        addr.municipality ||
        addr.village ||
        addr.county ||
        nearest.city;

      const matchedMaster = findLocationByCity(rawCity);
      const finalCity = matchedMaster ? matchedMaster.city : rawCity || nearest.city;
      const finalState = matchedMaster
        ? matchedMaster.state
        : addr.state || nearest.state;
      const finalDistrict = matchedMaster
        ? matchedMaster.district
        : addr.state_district || addr.county || nearest.district;
      const finalTier = matchedMaster ? matchedMaster.tier : nearest.tier;

      const streetAddress =
        roadParts.length > 0
          ? roadParts.join(', ')
          : (data?.display_name || '')
              .split(',')
              .slice(0, 3)
              .map((s: string) => s.trim())
              .filter(Boolean)
              .join(', ') || `Near ${finalCity} (${lat.toFixed(4)}, ${lng.toFixed(4)})`;

      const cleanPostcode = String(addr.postcode || '').replace(/\D/g, '');
      const derivedPin =
        cleanPostcode.length === 6
          ? cleanPostcode
          : derivePostalCode(streetAddress, landmarkCandidate, finalCity, finalState)
              .pincode;

      return {
        address: streetAddress,
        landmark: landmarkCandidate,
        city: finalCity,
        district: finalDistrict,
        state: finalState,
        pincode: derivedPin,
        tier: finalTier,
        source: 'nominatim',
      };
    }
  } catch {
    // Offline or Nominatim blocked — fall back to offline nearest city centroid
  }

  const fallbackAddress = `${nearest.city} Corridor (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
  const fallbackPin = derivePostalCode('', '', nearest.city, nearest.state).pincode;

  return {
    address: fallbackAddress,
    landmark: '',
    city: nearest.city,
    district: nearest.district,
    state: nearest.state,
    pincode: fallbackPin,
    tier: nearest.tier,
    source: 'nearest_city',
  };
}

/**
 * Compresses mobile camera photos to crisp max 1600px JPEG and optionally stamps
 * verified GPS coordinates, facing direction, city/PIN, and timestamp at the bottom.
 */
export async function processFieldPhoto(
  file: File,
  stamp?: PhotoStampOptions
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to read captured photo'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image file'));
    image.src = rawDataUrl;
  });

  const MAX_DIM = 1600;
  let targetW = img.naturalWidth || 1280;
  let targetH = img.naturalHeight || 960;

  if (targetW > MAX_DIM || targetH > MAX_DIM) {
    const ratio = Math.min(MAX_DIM / targetW, MAX_DIM / targetH);
    targetW = Math.round(targetW * ratio);
    targetH = Math.round(targetH * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;

  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Optional OOH Field Audit Geo-Stamp Overlay
  if (stamp?.enabled) {
    const barHeight = Math.max(58, Math.round(targetH * 0.082));
    const barY = targetH - barHeight;

    const grad = ctx.createLinearGradient(0, barY - 16, 0, targetH);
    grad.addColorStop(0, 'rgba(10, 14, 23, 0)');
    grad.addColorStop(0.25, 'rgba(10, 14, 23, 0.78)');
    grad.addColorStop(1, 'rgba(10, 14, 23, 0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, barY - 16, targetW, barHeight + 16);

    // Emerald left verification stripe
    const padX = Math.max(14, Math.round(targetW * 0.018));
    ctx.fillStyle = '#10B981';
    ctx.fillRect(padX, barY + Math.round(barHeight * 0.16), 4, Math.round(barHeight * 0.68));

    const primaryFontSize = Math.max(13, Math.round(barHeight * 0.30));
    const secondaryFontSize = Math.max(11, Math.round(barHeight * 0.25));
    const textX = padX + 12;

    const gpsText =
      stamp.latitude != null && stamp.longitude != null
        ? `GPS: ${stamp.latitude.toFixed(6)}, ${stamp.longitude.toFixed(6)}${
            stamp.accuracyMeters ? ` (±${stamp.accuracyMeters}m)` : ''
          }`
        : 'GPS: Pending Fix';
    const facingText = stamp.facing ? `  •  Facing: ${stamp.facing}` : '';

    const locParts = [stamp.city, stamp.state, stamp.pincode].filter(Boolean).join(', ');
    const nowStr = new Date().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold ${primaryFontSize}px sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(
      `${gpsText}${facingText}`,
      textX,
      barY + Math.round(barHeight * 0.15)
    );

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `${secondaryFontSize}px sans-serif`;
    ctx.fillText(
      `${locParts ? locParts + '  •  ' : ''}Captured: ${nowStr}  •  SiteSync Field Ops`,
      textX,
      barY + Math.round(barHeight * 0.55)
    );
  }

  return canvas.toDataURL('image/jpeg', 0.84);
}

// --- OFFLINE SYNC QUEUE & RECENT CAPTURES ---

export function getFieldSyncQueue(): QueuedFieldCapture[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueFieldSite(site: OOHSite, capturedBy?: string): QueuedFieldCapture[] {
  const queue = getFieldSyncQueue().filter((item) => item.site.uid !== site.uid);
  const next: QueuedFieldCapture[] = [
    { site, queuedAt: new Date().toISOString(), capturedBy },
    ...queue,
  ];
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function removeQueuedFieldSite(uid: string): QueuedFieldCapture[] {
  const next = getFieldSyncQueue().filter((item) => item.site.uid !== uid);
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function getRecentFieldCaptures(): Array<{
  uid: string;
  site_name: string;
  city: string;
  photoUrl?: string;
  syncedAt: string;
  mode: 'created' | 'updated';
}> {
  try {
    const raw = localStorage.getItem(RECENT_CAPTURES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordRecentFieldCapture(
  site: OOHSite,
  mode: 'created' | 'updated'
): void {
  try {
    const existing = getRecentFieldCaptures().filter((r) => r.uid !== site.uid);
    const next = [
      {
        uid: site.uid,
        site_name: site.site_name,
        city: site.location.city,
        photoUrl: site.photographs?.[0]?.url,
        syncedAt: new Date().toISOString(),
        mode,
      },
      ...existing,
    ].slice(0, 25);
    localStorage.setItem(RECENT_CAPTURES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}
