import React, { useEffect, useState } from 'react';
import {
  Smartphone,
  Copy,
  Check,
  X,
  ArrowRight,
  KeyRound,
  QrCode,
  Share2,
  Wifi,
} from 'lucide-react';
import { authService } from '../services/auth';

interface MobileLauncherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenFieldModeHere: () => void;
}

export const MobileLauncherModal: React.FC<MobileLauncherModalProps> = ({
  isOpen,
  onClose,
  onOpenFieldModeHere,
}) => {
  const [lanUrl, setLanUrl] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPasskey, setCopiedPasskey] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    setQrFailed(false);

    const isLocal =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    if (isLocal) {
      fetch('/api/config')
        .then((r) => (r.ok ? r.json() : null))
        .then((cfg) => {
          if (cfg?.lanIp) {
            const port = window.location.port || cfg.port || '3000';
            setLanUrl(`${window.location.protocol}//${cfg.lanIp}:${port}/field`);
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const currentOriginUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/field`
      : '/field';

  const mobileFieldUrl = lanUrl || currentOriginUrl;
  const todayPasskey = authService.getCurrentDatePasscode();
  const qrImageSrc = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=10&data=${encodeURIComponent(
    mobileFieldUrl
  )}`;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(mobileFieldUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleCopyPasskey = async () => {
    try {
      await navigator.clipboard.writeText(todayPasskey);
      setCopiedPasskey(true);
      setTimeout(() => setCopiedPasskey(false), 2000);
    } catch {
      // ignore
    }
  };

  const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(
    `SiteSync Field Ops Mobile App:\n${mobileFieldUrl}\n\nOpen on location to click hoarding photos & auto-capture GPS directly to our OOH Portal.`
  )}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#191C24] border border-slate-200 dark:border-[#2C2E33] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 dark:border-[#2C2E33] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center border border-emerald-500/30">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Field Ops Mobile App
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Installable PWA • Live Camera, GPS &amp; Shared DB
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#232734]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* QR Code Frame */}
          <div className="flex flex-col items-center p-4 rounded-2xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-[#2C2E33]">
            {!qrFailed ? (
              <div className="p-2.5 bg-white rounded-2xl shadow-sm border border-slate-200">
                <img
                  src={qrImageSrc}
                  alt="Scan to open Field Ops Mobile App"
                  className="w-44 h-44 object-contain"
                  onError={() => setQrFailed(true)}
                />
              </div>
            ) : (
              <div className="w-44 h-44 rounded-2xl bg-white dark:bg-[#191C24] border border-dashed border-slate-300 dark:border-[#2C2E33] flex flex-col items-center justify-center text-center p-4 gap-2">
                <QrCode className="w-10 h-10 text-emerald-500" />
                <span className="text-[11px] text-slate-500">
                  Copy or share the mobile URL below on your phone
                </span>
              </div>
            )}

            <p className="mt-3 text-xs font-bold text-slate-700 dark:text-slate-200 text-center">
              Scan with Phone Camera &rarr; &ldquo;Add to Home Screen&rdquo;
            </p>
            {lanUrl && (
              <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                <Wifi className="w-3 h-3" />
                <span>Using local Wi-Fi IP (ensure phone is on same Wi-Fi)</span>
              </p>
            )}
          </div>

          {/* Mobile App URL Copy Box */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Direct Mobile App Link
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={mobileFieldUrl}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-mono bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-[#2C2E33] text-slate-800 dark:text-slate-200"
              />
              <button
                type="button"
                onClick={handleCopyUrl}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 shrink-0"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Today's Field Security Passkey */}
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0F1117] border border-slate-200 dark:border-[#2C2E33] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#AF1763]" />
              <div className="text-xs">
                <span className="text-slate-500 dark:text-slate-400 block text-[10px] font-bold uppercase">
                  Today&apos;s Field Login Passkey
                </span>
                <span className="font-mono font-extrabold text-slate-900 dark:text-white tracking-wider">
                  {todayPasskey}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyPasskey}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-200/80 dark:bg-[#1F2330] text-slate-700 dark:text-slate-200"
            >
              {copiedPasskey ? 'Copied!' : 'Copy Key'}
            </button>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <a
              href={whatsappShareHref}
              target="_blank"
              rel="noreferrer"
              className="py-2.5 px-3 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 flex items-center justify-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Send via WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFieldModeHere();
              }}
              className="py-2.5 px-3 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-600 to-[#0aa2c0] text-white shadow-md flex items-center justify-center gap-1.5"
            >
              <span>Open Mobile View</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
