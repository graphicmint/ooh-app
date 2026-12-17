import React, { useState, useEffect, useMemo, useRef } from 'react';
import type {
  OOHSite,
  OOHCategory,
  IlluminationType,
  SiteStatus,
  OOHPhotograph,
  PhotoAngle,
} from '../types/ooh';
import type { AuthUser } from '../types/auth';
import type { ToastType } from './Toast';
import { storageService } from '../services/storage';
import {
  ALL_STATES,
  calculateAspectRatio,
  derivePostalCode,
  findLocationByCity,
  generateHoardingUid,
} from '../data/indiaLocations';
import {
  captureLiveGps,
  reverseGeocodeGps,
  processFieldPhoto,
  getDistanceMeters,
  formatDistance,
  headingToCardinal,
  getFieldSyncQueue,
  enqueueFieldSite,
  removeQueuedFieldSite,
  getRecentFieldCaptures,
  recordRecentFieldCapture,
  type QueuedFieldCapture,
} from '../services/fieldCaptureUtils';
import {
  Camera,
  Image as ImageIcon,
  MapPin,
  Navigation,
  Compass,
  CheckCircle2,
  RefreshCw,
  UploadCloud,
  Wifi,
  WifiOff,
  ChevronDown,
  ChevronUp,
  Star,
  Trash2,
  Search,
  Plus,
  Edit3,
  ExternalLink,
  Download,
  Monitor,
  Loader2,
  Sparkles,
  Check,
  AlertCircle,
  Clock,
  Sun,
  Moon,
  LogOut,
  X,
} from 'lucide-react';

interface FieldOpsMobileAppProps {
  sites: OOHSite[];
  storedCategories: string[];
  storedVendors: string[];
  user: AuthUser | null;
  isDark: boolean;
  onToggleDark: () => void;
  onSwitchToDesktopPortal: (targetPortal?: 'landing' | 'advantage' | 'databoss') => void;
  onSiteSaved: () => Promise<void> | void;
  onShowToast: (title: string, message?: string, type?: ToastType) => void;
  onLogout?: () => void;
}

const MEDIA_CATEGORIES: OOHCategory[] = [
  'Billboards',
  'Unipoles',
  'Bus Shelters/BQS',
  'Gantries',
  'Digital OOH/DOOH',
  'Metro Pillars',
  'Foot Overbridge (FOB)',
  'Airport Media',
];

const ILLUMINATION_TYPES: IlluminationType[] = [
  'Front-lit',
  'Back-lit',
  'Non-lit',
  'Digital LED',
];

const SITE_STATUSES: SiteStatus[] = ['Available', 'Booked', 'Maintenance'];

const PHOTO_ANGLES: PhotoAngle[] = [
  'Day Shot',
  'Night Shot',
  'Long-angle View',
  'Close-up View',
  'Traffic Flow',
  'Drone View',
];

const DIMENSION_PRESETS: Array<{ label: string; w: number; h: number }> = [
  { label: '40 × 20 ft', w: 40, h: 20 },
  { label: '30 × 15 ft', w: 30, h: 15 },
  { label: '20 × 20 ft', w: 20, h: 20 },
  { label: '20 × 10 ft', w: 20, h: 10 },
  { label: '60 × 20 ft', w: 60, h: 20 },
  { label: '12 × 6 ft', w: 12, h: 6 },
];

const COMPASS_DIRECTIONS = [
  'North (N)',
  'North-East (NE)',
  'East (E)',
  'South-East (SE)',
  'South (S)',
  'South-West (SW)',
  'West (W)',
  'North-West (NW)',
];

const TRAFFIC_PEAKS = [
  'Morning Traffic',
  'Evening Traffic',
  'Both Peak Windows',
];

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const FieldOpsMobileApp: React.FC<FieldOpsMobileAppProps> = ({
  sites,
  storedCategories,
  storedVendors,
  user,
  isDark,
  onToggleDark,
  onSwitchToDesktopPortal,
  onSiteSaved,
  onShowToast,
  onLogout,
}) => {
  // Active Mobile Bottom Tab
  const [activeTab, setActiveTab] = useState<'capture' | 'nearby' | 'queue'>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'nearby' || tabParam === 'queue') return tabParam;
    }
    return 'capture';
  });

  // Connectivity & PWA Install State
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showIosInstallHelp, setShowIosInstallHelp] = useState(false);
  const [isStandalonePwa, setIsStandalonePwa] = useState(false);

  // Offline Queue & Recent Syncs
  const [syncQueue, setSyncQueue] = useState<QueuedFieldCapture[]>(() =>
    getFieldSyncQueue()
  );
  const [recentCaptures, setRecentCaptures] = useState(() =>
    getRecentFieldCaptures()
  );
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);

  // Editing an existing site vs creating a new site
  const [editingSite, setEditingSite] = useState<OOHSite | null>(null);
  const [justSubmittedSite, setJustSubmittedSite] = useState<{
    site: OOHSite;
    wasQueuedOffline: boolean;
    wasUpdate: boolean;
  } | null>(null);

  // Camera File Input Refs
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const quickSnapInputRef = useRef<HTMLInputElement | null>(null);
  const [quickSnapTargetSite, setQuickSnapTargetSite] = useState<OOHSite | null>(
    null
  );

  // GPS & Sensor State
  const [latitude, setLatitude] = useState<number>(19.076);
  const [longitude, setLongitude] = useState<number>(72.8777);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [hasLiveGpsFix, setHasLiveGpsFix] = useState(false);
  const [isCapturingGps, setIsCapturingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isReadingCompass, setIsReadingCompass] = useState(false);

  // Location Fields (Auto-filled from GPS Reverse Geocode, editable by Ops)
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('Mumbai');
  const [district, setDistrict] = useState('Mumbai Suburban');
  const [state, setState] = useState('Maharashtra');
  const [pincode, setPincode] = useState('400050');
  const [tier, setTier] = useState('Tier 1');

  // Photos & Geo-Stamp State
  const [photos, setPhotos] = useState<OOHPhotograph[]>([]);
  const [geoStampEnabled, setGeoStampEnabled] = useState(true);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);

  // Physical Site Specs
  const [siteName, setSiteName] = useState('');
  const [category, setCategory] = useState<OOHCategory>('Billboards');
  const [width, setWidth] = useState<number>(40);
  const [height, setHeight] = useState<number>(20);
  const [illumination, setIllumination] =
    useState<IlluminationType>('Front-lit');
  const [facingDirection, setFacingDirection] = useState<string>('');
  const [trafficPeak, setTrafficPeak] = useState<string>('Morning Traffic');
  const [status, setStatus] = useState<SiteStatus>('Available');
  const [serialNo, setSerialNo] = useState<number>(1);
  const [customUid, setCustomUid] = useState<string>('');
  const [isUidManual, setIsUidManual] = useState(false);

  // Optional Commercial & Notes Section (Collapsible)
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [clientCurrentBrand, setClientCurrentBrand] = useState('');
  const [clientCategory, setClientCategory] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorContact, setVendorContact] = useState('');
  const [ratePerMonth, setRatePerMonth] = useState<string>('');
  const [trafficFootfall, setTrafficFootfall] = useState('');
  const [notes, setNotes] = useState('');

  // Submit State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Nearby Search State
  const [nearbySearch, setNearbySearch] = useState('');

  // Detect standalone PWA mode & install prompt
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true;
    setIsStandalonePwa(standalone);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Auto-sync queued items when connection returns
  useEffect(() => {
    if (isOnline && syncQueue.length > 0 && !isSyncingQueue) {
      handleSyncAllQueued();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  // Auto-capture live GPS on initial mount for brand-new site capture
  useEffect(() => {
    if (!editingSite && !hasLiveGpsFix) {
      handleCaptureGps(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Smart Serial Number Suggestion based on existing sites in the same PIN code
  useEffect(() => {
    if (editingSite || isUidManual) return;
    const pinTail = (pincode || '0001').replace(/\D/g, '').slice(-4);
    const matchingInPin = sites.filter((s) => {
      const sPin = (s.location?.pincode || '').replace(/\D/g, '').slice(-4);
      return sPin && sPin === pinTail;
    });
    setSerialNo(matchingInPin.length + 1);
  }, [pincode, sites, editingSite, isUidManual]);

  // Computed Auto UID
  const generatedUid = useMemo(() => {
    return generateHoardingUid({
      state,
      city,
      pincode,
      serialNo,
      illumination,
      width,
      height,
      trafficType: trafficPeak,
    });
  }, [state, city, pincode, serialNo, illumination, width, height, trafficPeak]);

  const activeUid = editingSite
    ? editingSite.uid
    : isUidManual && customUid.trim()
    ? customUid.trim().toUpperCase()
    : generatedUid;

  // Capture Live GPS + Reverse Geocode
  const handleCaptureGps = async (autoFillAddress: boolean = true) => {
    setIsCapturingGps(true);
    setGpsError(null);
    try {
      const reading = await captureLiveGps();
      setLatitude(reading.latitude);
      setLongitude(reading.longitude);
      setGpsAccuracy(reading.accuracyMeters);
      setHasLiveGpsFix(true);

      if (reading.heading !== null && !facingDirection) {
        setFacingDirection(headingToCardinal(reading.heading));
      }

      if (autoFillAddress) {
        const geo = await reverseGeocodeGps(reading.latitude, reading.longitude);
        setAddress(geo.address);
        if (geo.landmark) setLandmark(geo.landmark);
        setCity(geo.city);
        setDistrict(geo.district);
        setState(geo.state);
        setPincode(geo.pincode);
        setTier(geo.tier);
      }
    } catch (err: any) {
      setGpsError(err?.message || 'Unable to acquire GPS fix.');
    } finally {
      setIsCapturingGps(false);
    }
  };

  // Read Phone Compass Sensor (DeviceOrientationEvent)
  const handleReadCompass = async () => {
    setIsReadingCompass(true);
    try {
      if (
        typeof DeviceOrientationEvent !== 'undefined' &&
        typeof (DeviceOrientationEvent as any).requestPermission === 'function'
      ) {
        const perm = await (DeviceOrientationEvent as any).requestPermission();
        if (perm !== 'granted') {
          onShowToast(
            'Compass Permission Denied',
            'Select facing direction using the quick compass pills below.',
            'info'
          );
          setIsReadingCompass(false);
          return;
        }
      }

      let resolved = false;
      const handler = (event: DeviceOrientationEvent) => {
        const webkitHeading = (event as any).webkitCompassHeading;
        const alpha = event.alpha;
        let heading: number | null = null;
        if (typeof webkitHeading === 'number' && !Number.isNaN(webkitHeading)) {
          heading = webkitHeading;
        } else if (typeof alpha === 'number' && !Number.isNaN(alpha)) {
          heading = (360 - alpha) % 360;
        }

        if (heading !== null && !resolved) {
          resolved = true;
          const cardinal = headingToCardinal(heading);
          setFacingDirection(cardinal);
          onShowToast(
            'Compass Captured',
            `Facing set to ${cardinal} (${Math.round(heading)}°)`,
            'success'
          );
          window.removeEventListener('deviceorientation', handler, true);
          setIsReadingCompass(false);
        }
      };

      window.addEventListener('deviceorientation', handler, true);
      setTimeout(() => {
        if (!resolved) {
          window.removeEventListener('deviceorientation', handler, true);
          setIsReadingCompass(false);
          onShowToast(
            'Compass Sensor Unavailable',
            'Tap one of the direction pills (N, NE, E, SE, S, SW, W, NW) directly.',
            'info'
          );
        }
      }, 2200);
    } catch {
      setIsReadingCompass(false);
    }
  };

  // Handle Camera / Gallery Photo Selection
  const handlePhotoFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setIsProcessingPhoto(true);
    setFormError(null);
    try {
      const hour = new Date().getHours();
      const defaultAngle: PhotoAngle =
        hour >= 19 || hour < 6 ? 'Night Shot' : 'Day Shot';

      const processed: OOHPhotograph[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const dataUrl = await processFieldPhoto(file, {
          enabled: geoStampEnabled,
          latitude: hasLiveGpsFix ? latitude : null,
          longitude: hasLiveGpsFix ? longitude : null,
          accuracyMeters: gpsAccuracy,
          city,
          state,
          pincode,
          facing: facingDirection || undefined,
        });

        processed.push({
          id: `field-photo-${Date.now()}-${i}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          url: dataUrl,
          caption:
            siteName.trim() ||
            (landmark.trim()
              ? `${landmark.trim()} - ${defaultAngle}`
              : `${city} Site Photo ${photos.length + i + 1}`),
          angle: defaultAngle,
          timestamp: new Date().toISOString(),
          is_primary: photos.length === 0 && i === 0,
        });
      }

      setPhotos((prev) => [...prev, ...processed]);
    } catch (err: any) {
      onShowToast(
        'Photo Processing Error',
        err?.message || 'Could not process camera image.',
        'error'
      );
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  // Quick 1-Tap Snap Photo directly onto an Existing Nearby Site
  const handleQuickSnapForExistingSite = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!quickSnapTargetSite || files.length === 0) return;

    const target = quickSnapTargetSite;
    setQuickSnapTargetSite(null);
    setIsProcessingPhoto(true);

    try {
      const hour = new Date().getHours();
      const defaultAngle: PhotoAngle =
        hour >= 19 || hour < 6 ? 'Night Shot' : 'Day Shot';

      const newPhotos: OOHPhotograph[] = [];
      for (let i = 0; i < files.length; i++) {
        const dataUrl = await processFieldPhoto(files[i], {
          enabled: geoStampEnabled,
          latitude: hasLiveGpsFix ? latitude : target.location.latitude,
          longitude: hasLiveGpsFix ? longitude : target.location.longitude,
          accuracyMeters: gpsAccuracy,
          city: target.location.city,
          state: target.location.state,
          pincode: target.location.pincode,
          facing: target.facing_direction,
        });

        newPhotos.push({
          id: `field-snap-${Date.now()}-${i}`,
          url: dataUrl,
          caption: `${target.site_name} (${defaultAngle} • Field Audit)`,
          angle: defaultAngle,
          timestamp: new Date().toISOString(),
          is_primary: true,
        });
      }

      const existingDemoted = (target.photographs || []).map((p) => ({
        ...p,
        is_primary: false,
      }));

      const updatedSite: OOHSite = {
        ...target,
        photographs: [...newPhotos, ...existingDemoted],
        updated_at: new Date().toISOString(),
      };

      await storageService.saveSite(updatedSite);
      recordRecentFieldCapture(updatedSite, 'updated');
      setRecentCaptures(getRecentFieldCaptures());
      await onSiteSaved();

      onShowToast(
        'Site Photo Synced!',
        `Added ${newPhotos.length} fresh field photo(s) to ${target.uid}.`,
        'success'
      );
    } catch (err: any) {
      onShowToast(
        'Upload Queued / Error',
        err?.message || 'Unable to sync photo right now.',
        'error'
      );
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleSetPrimaryPhoto = (id: string) => {
    setPhotos((prev) =>
      prev.map((p) => ({
        ...p,
        is_primary: p.id === id,
      }))
    );
  };

  const handleUpdatePhotoAngle = (id: string, angle: PhotoAngle) => {
    setPhotos((prev) =>
      prev.map((p) => (p.id === id ? { ...p, angle } : p))
    );
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (remaining.length > 0 && !remaining.some((p) => p.is_primary)) {
        remaining[0] = { ...remaining[0], is_primary: true };
      }
      return remaining;
    });
  };

  // Load an existing site into the mobile editor
  const handleStartEditExistingSite = (site: OOHSite) => {
    setEditingSite(site);
    setJustSubmittedSite(null);
    setSiteName(site.site_name);
    setCategory(site.category);
    setStatus(site.status);
    setIllumination(site.illumination);
    setWidth(site.dimensions.width || 40);
    setHeight(site.dimensions.height || 20);
    setFacingDirection(site.facing_direction || '');
    setTrafficPeak(site.traffic_peak || 'Morning Traffic');
    setAddress(site.location.address || '');
    setLandmark(site.location.landmark || '');
    setCity(site.location.city || 'Mumbai');
    setDistrict(site.location.district || '');
    setState(site.location.state || 'Maharashtra');
    setPincode(site.location.pincode || '');
    setTier(site.location.tier || 'Tier 1');
    setLatitude(site.location.latitude);
    setLongitude(site.location.longitude);
    setPhotos(site.photographs || []);
    setClientCurrentBrand(site.client_current_brand || '');
    setClientCategory(site.client_category || '');
    setVendorName(site.vendor_name || '');
    setVendorContact(site.vendor_contact || '');
    setRatePerMonth(
      site.rate_per_month && site.rate_per_month > 0
        ? String(site.rate_per_month)
        : ''
    );
    setTrafficFootfall(site.traffic_footfall || '');
    setNotes(site.notes || '');
    setShowOptionalDetails(true);
    setFormError(null);
    setActiveTab('capture');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Reset Form for Next Fresh Site Capture
  const handleResetForNewSite = (refreshGps: boolean = true) => {
    setEditingSite(null);
    setJustSubmittedSite(null);
    setPhotos([]);
    setSiteName('');
    setIsUidManual(false);
    setCustomUid('');
    setClientCurrentBrand('');
    setClientCategory('');
    setVendorName('');
    setVendorContact('');
    setRatePerMonth('');
    setTrafficFootfall('');
    setNotes('');
    setFormError(null);
    if (refreshGps) {
      handleCaptureGps(true);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // City manual change helper
  const handleCityInputChange = (val: string) => {
    setCity(val);
    const loc = findLocationByCity(val);
    if (loc) {
      setState(loc.state);
      setDistrict(loc.district);
      setTier(loc.tier);
      const derived = derivePostalCode(address, landmark, loc.city, loc.state);
      setPincode(derived.pincode);
    }
  };

  // Submit Site to Shared Portal Database (or Queue Offline if disconnected)
  const handleSubmitFieldSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    if (photos.length === 0) {
      setFormError(
        'Please click at least 1 photograph of the site before submitting.'
      );
      return;
    }

    if (!city.trim()) {
      setFormError('City name is required.');
      return;
    }

    if (!width || width <= 0 || !height || height <= 0) {
      setFormError('Please enter valid site dimensions (Width × Height in ft).');
      return;
    }

    // Auto-derive a clean descriptive Site Name if ops left it blank in a hurry
    const effectiveSiteName =
      siteName.trim() ||
      [landmark.trim() || address.split(',')[0]?.trim() || city.trim(), category]
        .filter(Boolean)
        .join(' — ');

    const effectiveAddress =
      address.trim() ||
      `${landmark.trim() ? landmark.trim() + ', ' : ''}${city.trim()} (${latitude.toFixed(
        5
      )}, ${longitude.toFixed(5)})`;

    const totalSqFt = Math.round(Number(width) * Number(height));
    const ratioInfo = calculateAspectRatio(Number(width), Number(height));
    const parsedRate =
      ratePerMonth.trim() !== '' && !Number.isNaN(Number(ratePerMonth))
        ? Math.max(0, Number(ratePerMonth))
        : editingSite?.rate_per_month || 0;

    const opsAuditTag = `Field captured by ${user?.name || 'Operations Team'}${
      hasLiveGpsFix && gpsAccuracy ? ` (Live GPS ±${gpsAccuracy}m)` : ''
    }`;
    const combinedNotes = notes.trim()
      ? notes.trim().includes('Field captured by')
        ? notes.trim()
        : `${notes.trim()} • ${opsAuditTag}`
      : opsAuditTag;

    const normalizedPhotos = photos.map((p, idx) => ({
      ...p,
      caption: p.caption || `${effectiveSiteName} (${p.angle || 'Site View'})`,
      is_primary: photos.some((ph) => ph.is_primary)
        ? Boolean(p.is_primary)
        : idx === 0,
    }));

    const sitePayload: OOHSite = {
      uid: activeUid,
      site_name: effectiveSiteName,
      category,
      status: clientCurrentBrand.trim() && status === 'Available' ? 'Booked' : status,
      illumination,
      location: {
        address: effectiveAddress,
        city: city.trim(),
        district: district.trim() || undefined,
        state: state.trim() || 'Maharashtra',
        pincode: pincode.trim() || undefined,
        landmark: landmark.trim() || undefined,
        latitude: Number(latitude),
        longitude: Number(longitude),
        google_maps_url: `https://maps.google.com/?q=${latitude},${longitude}`,
        tier: tier || undefined,
      },
      dimensions: {
        width: Number(width),
        height: Number(height),
        unit: 'ft',
        total_sq_ft: totalSqFt,
        aspect_ratio: ratioInfo.ratioText,
      },
      rate_per_month: parsedRate,
      photographs: normalizedPhotos,
      facing_direction: facingDirection.trim() || undefined,
      traffic_peak: trafficPeak,
      traffic_footfall: trafficFootfall.trim() || undefined,
      serial_number: serialNo,
      client_current_brand: clientCurrentBrand.trim() || undefined,
      client_category: clientCategory.trim() || undefined,
      vendor_name: vendorName.trim() || undefined,
      vendor_contact: vendorContact.trim() || undefined,
      notes: combinedNotes,
      campaign_history: editingSite?.campaign_history,
      created_at: editingSite?.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    setIsSubmitting(true);
    const wasUpdate = Boolean(editingSite);

    try {
      if (!navigator.onLine) {
        const nextQueue = enqueueFieldSite(sitePayload, user?.email);
        setSyncQueue(nextQueue);
        await storageService.saveSite(sitePayload);
        await onSiteSaved();
        setJustSubmittedSite({
          site: sitePayload,
          wasQueuedOffline: true,
          wasUpdate,
        });
        onShowToast(
          'Saved Offline to Sync Queue',
          `${sitePayload.uid} will auto-sync to the portal once signal returns.`,
          'info'
        );
        return;
      }

      const saved = await storageService.saveSite(sitePayload);
      removeQueuedFieldSite(saved.uid);
      setSyncQueue(getFieldSyncQueue());
      recordRecentFieldCapture(saved, wasUpdate ? 'updated' : 'created');
      setRecentCaptures(getRecentFieldCaptures());
      await onSiteSaved();

      setJustSubmittedSite({
        site: saved,
        wasQueuedOffline: false,
        wasUpdate,
      });

      onShowToast(
        wasUpdate ? 'Site Updated on Portal!' : 'New Site Live on Portal!',
        `${saved.uid} (${saved.site_name}) synced to the shared database.`,
        'success'
      );
    } catch (err: any) {
      // Network/server drop mid-upload: preserve safely in offline queue
      const nextQueue = enqueueFieldSite(sitePayload, user?.email);
      setSyncQueue(nextQueue);
      setJustSubmittedSite({
        site: sitePayload,
        wasQueuedOffline: true,
        wasUpdate,
      });
      onShowToast(
        'Saved to Offline Queue',
        `${err?.message || 'Network unreachable.'} Queued safely for 1-tap retry.`,
        'info'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Sync all offline queued captures
  const handleSyncAllQueued = async () => {
    const queue = getFieldSyncQueue();
    if (queue.length === 0 || isSyncingQueue) return;

    setIsSyncingQueue(true);
    let syncedCount = 0;
    for (const item of queue) {
      try {
        const saved = await storageService.saveSite(item.site);
        removeQueuedFieldSite(item.site.uid);
        recordRecentFieldCapture(saved, 'created');
        syncedCount++;
      } catch {
        // Keep remaining items in queue
      }
    }
    setSyncQueue(getFieldSyncQueue());
    setRecentCaptures(getRecentFieldCaptures());
    setIsSyncingQueue(false);

    if (syncedCount > 0) {
      await onSiteSaved();
      onShowToast(
        'Offline Captures Synced',
        `Synced ${syncedCount} field site(s) to the portal database.`,
        'success'
      );
    }
  };

  // Trigger PWA Install
  const handleInstallAppClick = async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredInstallPrompt(null);
      }
      return;
    }
    setShowIosInstallHelp(true);
  };

  // Nearby Sites sorted by live GPS distance
  const nearbySites = useMemo(() => {
    const q = nearbySearch.trim().toLowerCase();
    return sites
      .map((site) => {
        const dist = getDistanceMeters(
          latitude,
          longitude,
          site.location.latitude,
          site.location.longitude
        );
        return { site, distanceMeters: dist };
      })
      .filter(({ site }) => {
        if (!q) return true;
        return (
          site.uid.toLowerCase().includes(q) ||
          site.site_name.toLowerCase().includes(q) ||
          site.location.city.toLowerCase().includes(q) ||
          (site.location.landmark || '').toLowerCase().includes(q) ||
          site.location.address.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }, [sites, latitude, longitude, nearbySearch]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 dark:bg-[#0B0D13] text-slate-900 dark:text-slate-100 pb-24">
      {/* Hidden Camera & Gallery Inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoFilesSelected}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handlePhotoFilesSelected}
        className="hidden"
      />
      <input
        ref={quickSnapInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleQuickSnapForExistingSite}
        className="hidden"
      />

      {/* Top Sticky Mobile App Bar */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#252936] px-3.5 py-2.5 shadow-sm">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 via-[#0DCAF0] to-[#AF1763] p-[1.5px] shrink-0 shadow-sm">
              <div className="w-full h-full rounded-[10px] bg-white dark:bg-[#141720] flex items-center justify-center">
                <Camera className="w-4 h-4 text-emerald-500" />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm font-black tracking-tight text-slate-900 dark:text-white truncate">
                  SiteSync Field Ops
                </h1>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    isOnline
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {isOnline ? (
                    <>
                      <Wifi className="w-2.5 h-2.5" /> Live
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-2.5 h-2.5" /> Offline
                    </>
                  )}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {user ? `${user.name} • Shared Portal DB` : 'OOH On-Site Capture'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isStandalonePwa && (
              <button
                type="button"
                onClick={handleInstallAppClick}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-1 hover:bg-emerald-500/25 transition-colors"
                title="Install Field Ops App to Home Screen"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">Install</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleDark}
              className="p-2 rounded-xl border border-slate-200 dark:border-[#252936] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E2230]"
              title="Toggle Daylight / Dark Theme"
            >
              {isDark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-slate-600" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSwitchToDesktopPortal('landing')}
              className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 dark:bg-[#1E2230] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#2C3142] flex items-center gap-1 hover:border-[#AF1763]"
              title="Open Full Web Portal"
            >
              <Monitor className="w-3.5 h-3.5 text-[#AF1763]" />
              <span>Portal</span>
            </button>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="p-2 rounded-xl border border-slate-200 dark:border-[#252936] text-rose-500 hover:bg-rose-500/10"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Install on Phone Helper Modal (iOS / Android instructions) */}
      {showIosInstallHelp && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#191C24] border border-slate-200 dark:border-[#2C2E33] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Download className="w-4 h-4 text-emerald-500" />
                Install Field Ops on Your Phone
              </h3>
              <button
                type="button"
                onClick={() => setShowIosInstallHelp(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-[#2C2E33]">
                <p className="font-bold text-slate-900 dark:text-white mb-1">
                  Android (Chrome / Edge):
                </p>
                <p>
                  Tap the browser menu <strong>(⋮)</strong> in the top-right and
                  select <strong>&ldquo;Add to Home screen&rdquo;</strong> or{' '}
                  <strong>&ldquo;Install app&rdquo;</strong>.
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-[#2C2E33]">
                <p className="font-bold text-slate-900 dark:text-white mb-1">
                  iPhone (Safari):
                </p>
                <p>
                  Tap the <strong>Share</strong> icon at the bottom of Safari and
                  choose <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowIosInstallHelp(false)}
              className="w-full py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white"
            >
              Got It
            </button>
          </div>
        </div>
      )}

      {/* Main Mobile Container */}
      <main className="flex-1 w-full max-w-lg mx-auto px-3.5 pt-3.5 space-y-3.5">
        {/* Offline Queue Banner if items waiting */}
        {syncQueue.length > 0 && (
          <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-between gap-3">
            <div className="text-xs">
              <p className="font-bold text-amber-800 dark:text-amber-300">
                {syncQueue.length} capture{syncQueue.length > 1 ? 's' : ''} waiting
                to sync
              </p>
              <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
                {isOnline
                  ? 'Connection restored — tap Sync Now'
                  : 'Saved safely on phone until signal returns'}
              </p>
            </div>
            <button
              type="button"
              disabled={!isOnline || isSyncingQueue}
              onClick={handleSyncAllQueued}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 text-slate-950 disabled:opacity-50 flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`}
              />
              <span>Sync Now</span>
            </button>
          </div>
        )}

        {/* ==================== TAB 1: CAPTURE / EDIT SITE ==================== */}
        {activeTab === 'capture' && (
          <>
            {justSubmittedSite ? (
              <div className="rounded-3xl bg-white dark:bg-[#161923] border border-emerald-500/40 p-6 text-center space-y-4 shadow-lg">
                <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto border border-emerald-500/30">
                  <CheckCircle2 className="w-9 h-9" />
                </div>

                <div className="space-y-1">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    {justSubmittedSite.site.uid}
                  </span>
                  <h2 className="text-lg font-black text-slate-900 dark:text-white pt-1">
                    {justSubmittedSite.wasQueuedOffline
                      ? 'Saved Offline (Queued for Sync)'
                      : justSubmittedSite.wasUpdate
                      ? 'Site Updated on Portal!'
                      : 'Site Published to Portal!'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <strong>{justSubmittedSite.site.site_name}</strong> •{' '}
                    {justSubmittedSite.site.location.city} (
                    {justSubmittedSite.site.photographs.length} photo
                    {justSubmittedSite.site.photographs.length !== 1 ? 's' : ''})
                  </p>
                </div>

                {justSubmittedSite.site.photographs[0] && (
                  <img
                    src={justSubmittedSite.site.photographs[0].url}
                    alt={justSubmittedSite.site.site_name}
                    className="w-full h-44 object-cover rounded-2xl border border-slate-200 dark:border-[#262B3A]"
                  />
                )}

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-[#252936] text-left text-[11px] space-y-1 text-slate-600 dark:text-slate-300">
                  <p>
                    <strong>GPS:</strong>{' '}
                    {justSubmittedSite.site.location.latitude.toFixed(6)},{' '}
                    {justSubmittedSite.site.location.longitude.toFixed(6)}
                  </p>
                  <p>
                    <strong>Specs:</strong> {justSubmittedSite.site.category} •{' '}
                    {justSubmittedSite.site.dimensions.width}×
                    {justSubmittedSite.site.dimensions.height} ft •{' '}
                    {justSubmittedSite.site.illumination}
                  </p>
                  <p>
                    <strong>Portal Status:</strong>{' '}
                    {justSubmittedSite.site.rate_per_month > 0
                      ? `₹${justSubmittedSite.site.rate_per_month.toLocaleString(
                          'en-IN'
                        )}/mo`
                      : 'Live in database — back-office can add commercial rate anytime'}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => handleResetForNewSite(true)}
                    className="w-full py-3.5 rounded-2xl text-sm font-extrabold bg-gradient-to-r from-emerald-600 to-[#0aa2c0] text-white shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Capture Next Site Location</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleStartEditExistingSite(justSubmittedSite.site)
                      }
                      className="py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#222634] text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit This Site</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSwitchToDesktopPortal('advantage')}
                      className="py-2.5 rounded-xl text-xs font-bold bg-[#AF1763]/15 text-[#AF1763] dark:text-[#f472b6] border border-[#AF1763]/30 flex items-center justify-center gap-1.5"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>View on Portal</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitFieldSite} className="space-y-3.5">
                {/* Edit Mode Banner */}
                {editingSite && (
                  <div className="p-3 rounded-2xl bg-[#0D6EFD]/15 border border-[#0D6EFD]/35 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-wider font-extrabold text-[#0D6EFD] dark:text-[#6ea8fe]">
                        Updating Existing Portal Site
                      </p>
                      <p className="text-xs font-mono font-bold text-slate-900 dark:text-white truncate">
                        {editingSite.uid}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResetForNewSite(true)}
                      className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white dark:bg-[#191C24] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#2C2E33] shrink-0"
                    >
                      + New Site Instead
                    </button>
                  </div>
                )}

                {/* Validation Error Banner */}
                {formError && (
                  <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <span className="font-semibold">{formError}</span>
                  </div>
                )}

                {/* SECTION 1: CAMERA CAPTURE */}
                <section className="rounded-3xl bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#252936] p-4 shadow-sm space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-black flex items-center justify-center">
                        1
                      </span>
                      <div>
                        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                          Site Photographs
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Click live camera shots of hoarding &amp; traffic view
                        </p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-[#222634] text-slate-700 dark:text-slate-300">
                      {photos.length} {photos.length === 1 ? 'photo' : 'photos'}
                    </span>
                  </div>

                  {/* Primary Camera CTA + Gallery Button */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      disabled={isProcessingPhoto}
                      onClick={() => cameraInputRef.current?.click()}
                      className="col-span-2 py-4 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-[#0aa2c0] hover:brightness-110 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2.5 transition-all"
                    >
                      {isProcessingPhoto ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>Processing...</span>
                        </>
                      ) : (
                        <>
                          <Camera className="w-5 h-5 stroke-[2.3]" />
                          <span>Click Site Photo</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isProcessingPhoto}
                      onClick={() => galleryInputRef.current?.click()}
                      className="py-4 px-3 rounded-2xl bg-slate-100 dark:bg-[#212534] hover:bg-slate-200 dark:hover:bg-[#2A2F42] text-slate-800 dark:text-slate-200 font-bold text-xs border border-slate-200 dark:border-[#2E3346] flex flex-col items-center justify-center gap-1"
                    >
                      <ImageIcon className="w-4 h-4 text-[#0DCAF0]" />
                      <span>Gallery</span>
                    </button>
                  </div>

                  {/* Geo-Stamp Watermark Toggle */}
                  <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#10121A] border border-slate-200/80 dark:border-[#232736] cursor-pointer">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Stamp GPS, Facing &amp; Timestamp on photos
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={geoStampEnabled}
                      onChange={(e) => setGeoStampEnabled(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 rounded"
                    />
                  </label>

                  {/* Captured Photo Previews */}
                  {photos.length > 0 && (
                    <div className="space-y-2.5 pt-1">
                      {photos.map((photo, index) => (
                        <div
                          key={photo.id}
                          className="flex gap-3 p-2.5 rounded-2xl bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#242938]"
                        >
                          <div className="relative w-24 h-20 rounded-xl overflow-hidden shrink-0 bg-slate-900">
                            <img
                              src={photo.url}
                              alt={photo.caption}
                              className="w-full h-full object-cover"
                            />
                            {photo.is_primary && (
                              <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-emerald-500 text-white">
                                MAIN
                              </span>
                            )}
                          </div>

                          <div className="flex-1 min-w-0 flex flex-col justify-between">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                                Shot #{index + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleSetPrimaryPhoto(photo.id)}
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold flex items-center gap-1 ${
                                    photo.is_primary
                                      ? 'bg-amber-500/20 text-amber-500'
                                      : 'bg-slate-200/70 dark:bg-[#1F2433] text-slate-500'
                                  }`}
                                >
                                  <Star className="w-3 h-3" />
                                  <span>{photo.is_primary ? 'Primary' : 'Set Main'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemovePhoto(photo.id)}
                                  className="p-1 rounded-lg text-rose-500 hover:bg-rose-500/10"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Angle Quick Selector */}
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {PHOTO_ANGLES.slice(0, 5).map((ang) => (
                                <button
                                  key={ang}
                                  type="button"
                                  onClick={() =>
                                    handleUpdatePhotoAngle(photo.id, ang)
                                  }
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                                    photo.angle === ang
                                      ? 'bg-[#0DCAF0] text-slate-950 font-bold'
                                      : 'bg-white dark:bg-[#1B1F2C] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-[#2A2F42]'
                                  }`}
                                >
                                  {ang.replace(' View', '')}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* SECTION 2: LIVE GPS & LOCATION AUTO-CAPTURE */}
                <section className="rounded-3xl bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#252936] p-4 shadow-sm space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-[#0DCAF0]/15 text-[#0aa2c0] dark:text-[#0DCAF0] text-xs font-black flex items-center justify-center">
                        2
                      </span>
                      <div>
                        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                          GPS &amp; Site Location
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Auto-captured coordinates &amp; street address
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isCapturingGps}
                      onClick={() => handleCaptureGps(true)}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#0DCAF0]/15 text-[#0aa2c0] dark:text-[#0DCAF0] border border-[#0DCAF0]/35 flex items-center gap-1.5 active:scale-95 transition-all"
                    >
                      <Navigation
                        className={`w-3.5 h-3.5 ${
                          isCapturingGps ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{isCapturingGps ? 'Locating...' : 'Capture GPS'}</span>
                    </button>
                  </div>

                  {/* Live Coordinates Pill Card */}
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#242938] space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-slate-800 dark:text-slate-200">
                        <MapPin className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span>
                          {latitude.toFixed(6)}, {longitude.toFixed(6)}
                        </span>
                      </div>

                      {hasLiveGpsFix ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                          GPS Locked {gpsAccuracy ? `±${gpsAccuracy}m` : ''}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 dark:bg-[#222634] text-slate-600 dark:text-slate-400">
                          {isCapturingGps ? 'Acquiring satellites...' : 'Centroid / Manual'}
                        </span>
                      )}
                    </div>

                    {gpsError && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                        {gpsError}
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-1 border-t border-slate-200/70 dark:border-[#222634] text-[11px]">
                      <a
                        href={`https://maps.google.com/?q=${latitude},${longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#0D6EFD] dark:text-[#5ca0ff] font-bold flex items-center gap-1 hover:underline"
                      >
                        <span>Verify Pin on Google Maps</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCaptureGps(false)}
                        className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white font-semibold"
                      >
                        Pin Only (Keep Text)
                      </button>
                    </div>
                  </div>

                  {/* Editable Reverse-Geocoded Location Fields */}
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Landmark / Junction
                      </label>
                      <input
                        type="text"
                        value={landmark}
                        onChange={(e) => setLandmark(e.target.value)}
                        placeholder="e.g. Near Bandra Toll Naka / Metro Pillar 42"
                        className="w-full px-3.5 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A] focus:border-[#0DCAF0] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        Street Address / Corridor
                      </label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Auto-filled from GPS or enter road/corridor"
                        className="w-full px-3.5 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A] focus:border-[#0DCAF0] outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          City *
                        </label>
                        <input
                          type="text"
                          required
                          value={city}
                          onChange={(e) => handleCityInputChange(e.target.value)}
                          placeholder="Mumbai"
                          className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A] focus:border-[#0DCAF0] outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Pincode
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={pincode}
                          onChange={(e) =>
                            setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder="400050"
                          className="w-full px-3 py-2.5 rounded-xl text-xs font-mono bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A] focus:border-[#0DCAF0] outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        State
                      </label>
                      <select
                        value={state}
                        onChange={(e) => setState(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A] outline-none"
                      >
                        {ALL_STATES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </section>

                {/* SECTION 3: PHYSICAL SPECS & FACING COMPASS */}
                <section className="rounded-3xl bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#252936] p-4 shadow-sm space-y-3.5">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-[#AF1763]/15 text-[#AF1763] dark:text-[#f472b6] text-xs font-black flex items-center justify-center">
                      3
                    </span>
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        Site Details &amp; Physical Specs
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Quick-tap format, dimensions, illumination &amp; facing
                      </p>
                    </div>
                  </div>

                  {/* Site Name */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Site Title / Location Name
                      </label>
                      {(landmark || address) && !siteName && (
                        <button
                          type="button"
                          onClick={() =>
                            setSiteName(
                              `${
                                landmark.trim() ||
                                address.split(',')[0]?.trim() ||
                                city
                              } — ${category}`
                            )
                          }
                          className="text-[10px] font-bold text-[#0DCAF0] hover:underline"
                        >
                          Auto-fill from Landmark
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={siteName}
                      onChange={(e) => setSiteName(e.target.value)}
                      placeholder={`Auto-named if left blank (e.g. ${
                        landmark || city
                      } — ${category})`}
                      className="w-full px-3.5 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A] focus:border-[#AF1763] outline-none"
                    />
                  </div>

                  {/* Media Format Pills */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                      Media Format
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {MEDIA_CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategory(cat)}
                          className={`px-3 py-2 rounded-xl text-xs font-bold text-left transition-all border ${
                            category === cat
                              ? 'bg-[#AF1763] text-white border-[#AF1763] shadow-sm'
                              : 'bg-slate-50 dark:bg-[#10121A] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#262B3A]'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Dimensions Quick Presets + Custom W x H */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Size (Width × Height in Feet)
                      </label>
                      <span className="text-[11px] font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                        {Math.round(width * height).toLocaleString()} sq.ft
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {DIMENSION_PRESETS.map((preset) => {
                        const active =
                          Number(width) === preset.w && Number(height) === preset.h;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setWidth(preset.w);
                              setHeight(preset.h);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border transition-all ${
                              active
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-slate-50 dark:bg-[#10121A] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#262B3A]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="relative">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={1}
                          value={width}
                          onChange={(e) => setWidth(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-xl text-xs font-mono font-bold bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-semibold">
                          W (ft)
                        </span>
                      </div>
                      <div className="relative">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={1}
                          value={height}
                          onChange={(e) => setHeight(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-xl text-xs font-mono font-bold bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-semibold">
                          H (ft)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Illumination Type */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                      Illumination
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {ILLUMINATION_TYPES.map((illum) => (
                        <button
                          key={illum}
                          type="button"
                          onClick={() => setIllumination(illum)}
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all ${
                            illumination === illum
                              ? 'bg-[#0D6EFD] text-white border-[#0D6EFD]'
                              : 'bg-slate-50 dark:bg-[#10121A] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#262B3A]'
                          }`}
                        >
                          {illum}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Compass Facing Direction */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Facing / Traffic Approach
                      </label>
                      <button
                        type="button"
                        onClick={handleReadCompass}
                        disabled={isReadingCompass}
                        className="text-[11px] font-bold text-[#0DCAF0] flex items-center gap-1"
                      >
                        <Compass
                          className={`w-3.5 h-3.5 ${
                            isReadingCompass ? 'animate-spin' : ''
                          }`}
                        />
                        <span>
                          {isReadingCompass ? 'Reading...' : 'Use Phone Compass'}
                        </span>
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 mb-2">
                      {COMPASS_DIRECTIONS.map((dir) => {
                        const shortLabel =
                          dir.match(/\((.+)\)/)?.[1] || dir.slice(0, 2);
                        const isSelected = facingDirection === dir;
                        return (
                          <button
                            key={dir}
                            type="button"
                            onClick={() => setFacingDirection(dir)}
                            className={`py-1.5 rounded-lg text-[11px] font-bold border ${
                              isSelected
                                ? 'bg-[#0DCAF0] text-slate-950 border-[#0DCAF0]'
                                : 'bg-slate-50 dark:bg-[#10121A] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#262B3A]'
                            }`}
                          >
                            {shortLabel}
                          </button>
                        );
                      })}
                    </div>

                    <input
                      type="text"
                      value={facingDirection}
                      onChange={(e) => setFacingDirection(e.target.value)}
                      placeholder="e.g. North-West / Facing Traffic from Airport towards Bandra"
                      className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A] outline-none"
                    />
                  </div>

                  {/* Traffic Peak & Current Status */}
                  <div className="grid grid-cols-1 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                        Peak Traffic Window
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {TRAFFIC_PEAKS.map((pk) => (
                          <button
                            key={pk}
                            type="button"
                            onClick={() => setTrafficPeak(pk)}
                            className={`py-2 px-2 rounded-xl text-[11px] font-bold border ${
                              trafficPeak === pk
                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                                : 'bg-slate-50 dark:bg-[#10121A] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#262B3A]'
                            }`}
                          >
                            {pk.replace(' Windows', '')}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                        Current Site Status
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {SITE_STATUSES.map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setStatus(st)}
                            className={`py-2 px-2 rounded-xl text-xs font-bold border ${
                              status === st
                                ? st === 'Available'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : st === 'Booked'
                                  ? 'bg-[#0D6EFD] text-white border-[#0D6EFD]'
                                  : 'bg-amber-500 text-slate-950 border-amber-500'
                                : 'bg-slate-50 dark:bg-[#10121A] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#262B3A]'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Auto-Generated UID Preview */}
                  {!editingSite && (
                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#242938] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase tracking-wider font-extrabold text-slate-400">
                          Auto Site UID
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] text-slate-400">
                            Serial #
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={99}
                            value={serialNo}
                            onChange={(e) =>
                              setSerialNo(Math.max(1, Number(e.target.value) || 1))
                            }
                            className="w-12 px-1.5 py-0.5 rounded-lg text-center text-xs font-mono font-bold bg-white dark:bg-[#191C24] border border-slate-200 dark:border-[#2C2E33]"
                          />
                        </div>
                      </div>
                      <input
                        type="text"
                        value={isUidManual ? customUid : generatedUid}
                        onChange={(e) => {
                          setIsUidManual(true);
                          setCustomUid(e.target.value.toUpperCase());
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono font-extrabold text-[#AF1763] dark:text-[#f472b6] bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#262B3A]"
                      />
                    </div>
                  )}
                </section>

                {/* SECTION 4: OPTIONAL COMMERCIAL & FIELD NOTES */}
                <section className="rounded-3xl bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#252936] overflow-hidden shadow-sm">
                  <button
                    type="button"
                    onClick={() => setShowOptionalDetails((prev) => !prev)}
                    className="w-full p-4 flex items-center justify-between text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 text-xs font-black flex items-center justify-center">
                        4
                      </span>
                      <div>
                        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                          Remaining Details (Optional)
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Current brand on board, vendor, rate or field notes — can
                          also be filled later on Portal
                        </p>
                      </div>
                    </div>
                    {showOptionalDetails ? (
                      <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>

                  {showOptionalDetails && (
                    <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-100 dark:border-[#232736]">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Brand Currently Displayed (if any)
                          </label>
                          <input
                            type="text"
                            value={clientCurrentBrand}
                            onChange={(e) => setClientCurrentBrand(e.target.value)}
                            placeholder="e.g. Tanishq / SBI / Vacant"
                            className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Advertiser Industry Category
                          </label>
                          <select
                            value={clientCategory}
                            onChange={(e) => setClientCategory(e.target.value)}
                            className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                          >
                            <option value="">-- Optional / Fill on Portal --</option>
                            {storedCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Media Owner / Vendor (if on plate)
                          </label>
                          <input
                            type="text"
                            list="field-vendors-list"
                            value={vendorName}
                            onChange={(e) => setVendorName(e.target.value)}
                            placeholder="Select or type vendor name"
                            className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                          />
                          <datalist id="field-vendors-list">
                            {storedVendors.map((v) => (
                              <option key={v} value={v} />
                            ))}
                          </datalist>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Vendor Phone / Contact
                          </label>
                          <input
                            type="tel"
                            value={vendorContact}
                            onChange={(e) => setVendorContact(e.target.value)}
                            placeholder="Optional phone on structure"
                            className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Monthly Rate (₹ Optional)
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            value={ratePerMonth}
                            onChange={(e) => setRatePerMonth(e.target.value)}
                            placeholder="Leave blank if TBD"
                            className="w-full px-3 py-2.5 rounded-xl text-xs font-mono bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                            Est. Daily Traffic
                          </label>
                          <input
                            type="text"
                            value={trafficFootfall}
                            onChange={(e) => setTrafficFootfall(e.target.value)}
                            placeholder="e.g. 1.5L+ vehicles/day"
                            className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Field Condition &amp; Visibility Notes
                        </label>
                        <textarea
                          rows={2}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="e.g. Clear 200m visibility from flyover, zero tree obstruction, front-lit working..."
                          className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A]"
                        />
                      </div>
                    </div>
                  )}
                </section>

                {/* PRIMARY SUBMIT BUTTON */}
                <button
                  type="submit"
                  disabled={isSubmitting || isProcessingPhoto}
                  className="w-full py-4 px-5 rounded-2xl bg-gradient-to-r from-[#AF1763] via-[#d63384] to-[#0D6EFD] hover:brightness-110 active:scale-[0.99] disabled:opacity-60 text-white font-extrabold text-sm shadow-xl shadow-[#AF1763]/25 flex items-center justify-center gap-2.5 transition-all"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Syncing Site &amp; Photos to Portal...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-5 h-5" />
                      <span>
                        {editingSite
                          ? 'Update Site on Portal Database'
                          : 'Submit Site to Portal Database'}
                      </span>
                    </>
                  )}
                </button>
              </form>
            )}
          </>
        )}

        {/* ==================== TAB 2: NEARBY & EXISTING SITES ==================== */}
        {activeTab === 'nearby' && (
          <div className="space-y-3">
            <div className="rounded-3xl bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#252936] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Nearby &amp; Existing Portal Sites
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sorted by GPS proximity — snap fresh photos or update specs
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCaptureGps(false)}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-[#0DCAF0]/15 text-[#0aa2c0] dark:text-[#0DCAF0] flex items-center gap-1"
                >
                  <Navigation
                    className={`w-3 h-3 ${isCapturingGps ? 'animate-spin' : ''}`}
                  />
                  <span>Refresh GPS</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={nearbySearch}
                  onChange={(e) => setNearbySearch(e.target.value)}
                  placeholder="Search by UID, Site Name, Landmark or City..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#262B3A] outline-none"
                />
              </div>
            </div>

            {nearbySites.slice(0, 30).map(({ site, distanceMeters }) => {
              const cover =
                site.photographs?.find((p) => p.is_primary)?.url ||
                site.photographs?.[0]?.url;
              return (
                <div
                  key={site.uid}
                  className="rounded-2xl bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#252936] p-3 flex flex-col gap-2.5 shadow-xs"
                >
                  <div className="flex gap-3">
                    {cover ? (
                      <img
                        src={cover}
                        alt={site.site_name}
                        className="w-20 h-20 rounded-xl object-cover shrink-0 bg-slate-800"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-xl bg-slate-800 flex items-center justify-center text-slate-500 shrink-0">
                        <ImageIcon className="w-6 h-6" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-mono font-bold text-[#AF1763] dark:text-[#f472b6] truncate">
                          {site.uid}
                        </span>
                        {hasLiveGpsFix && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                            {formatDistance(distanceMeters)}
                          </span>
                        )}
                      </div>

                      <h3 className="text-xs font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                        {site.site_name}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {site.location.landmark || site.location.address} •{' '}
                        {site.location.city}
                      </p>

                      <div className="flex items-center gap-1.5 mt-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#222634]">
                          {site.category}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#222634] font-mono">
                          {site.dimensions.width}×{site.dimensions.height}ft
                        </span>
                        {site.rate_per_month === 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold">
                            Rate TBD
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-[#222634]">
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSnapTargetSite(site);
                        quickSnapInputRef.current?.click();
                      }}
                      className="py-2 px-3 rounded-xl text-xs font-bold bg-emerald-600 text-white flex items-center justify-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>+ Snap Fresh Photo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStartEditExistingSite(site)}
                      className="py-2 px-3 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#222634] text-slate-800 dark:text-slate-200 flex items-center justify-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Update Site / GPS</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ==================== TAB 3: SYNC QUEUE & RECENT ACTIVITY ==================== */}
        {activeTab === 'queue' && (
          <div className="space-y-3.5">
            <div className="rounded-3xl bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#252936] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Offline Sync Queue ({syncQueue.length})
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sites captured without network auto-upload when back online
                  </p>
                </div>
                {syncQueue.length > 0 && (
                  <button
                    type="button"
                    disabled={!isOnline || isSyncingQueue}
                    onClick={handleSyncAllQueued}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 text-white disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        isSyncingQueue ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Sync All</span>
                  </button>
                )}
              </div>

              {syncQueue.length === 0 ? (
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span className="font-semibold">
                    All field captures are synced with the Portal database!
                  </span>
                </div>
              ) : (
                <div className="space-y-2">
                  {syncQueue.map((item) => (
                    <div
                      key={item.site.uid}
                      className="p-3 rounded-2xl bg-slate-50 dark:bg-[#10121A] border border-amber-500/30 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono font-bold text-amber-500">
                          {item.site.uid}
                        </p>
                        <p className="text-xs font-bold truncate">
                          {item.site.site_name}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-500 shrink-0">
                        Pending Sync
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#161923] border border-slate-200 dark:border-[#252936] p-4 space-y-3">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#0DCAF0]" />
                <span>Recent Field Submissions ({recentCaptures.length})</span>
              </h2>

              {recentCaptures.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                  Sites you capture or update from this phone will appear here.
                </p>
              ) : (
                <div className="space-y-2">
                  {recentCaptures.map((rec) => (
                    <div
                      key={rec.uid + rec.syncedAt}
                      className="p-2.5 rounded-2xl bg-slate-50 dark:bg-[#10121A] border border-slate-200 dark:border-[#242938] flex items-center gap-3"
                    >
                      {rec.photoUrl && (
                        <img
                          src={rec.photoUrl}
                          alt={rec.site_name}
                          className="w-12 h-12 rounded-xl object-cover shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 truncate">
                            {rec.uid}
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0">
                            {rec.mode === 'updated' ? 'Updated' : 'Created'}
                          </span>
                        </div>
                        <p className="text-xs font-bold truncate">
                          {rec.site_name}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {rec.city} •{' '}
                          {new Date(rec.syncedAt).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Fixed Bottom Mobile App Tab Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#141720]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#252936] px-4 py-2 shadow-2xl">
        <div className="max-w-lg mx-auto grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('capture')}
            className={`py-2 px-3 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all ${
              activeTab === 'capture'
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-extrabold'
                : 'text-slate-500 dark:text-slate-400 font-semibold'
            }`}
          >
            <Plus className="w-5 h-5" />
            <span className="text-[11px]">
              {editingSite ? 'Edit Site' : 'Capture Site'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('nearby')}
            className={`py-2 px-3 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all ${
              activeTab === 'nearby'
                ? 'bg-[#0DCAF0]/15 text-[#0aa2c0] dark:text-[#0DCAF0] font-extrabold'
                : 'text-slate-500 dark:text-slate-400 font-semibold'
            }`}
          >
            <MapPin className="w-5 h-5" />
            <span className="text-[11px]">Nearby ({sites.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`relative py-2 px-3 rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all ${
              activeTab === 'queue'
                ? 'bg-[#AF1763]/15 text-[#AF1763] dark:text-[#f472b6] font-extrabold'
                : 'text-slate-500 dark:text-slate-400 font-semibold'
            }`}
          >
            <UploadCloud className="w-5 h-5" />
            <span className="text-[11px]">Synced / Queue</span>
            {syncQueue.length > 0 && (
              <span className="absolute top-1.5 right-5 w-4 h-4 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black flex items-center justify-center">
                {syncQueue.length}
              </span>
            )}
          </button>
        </div>
      </nav>
    </div>
  );
};
