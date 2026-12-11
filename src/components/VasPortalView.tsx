import React, { useEffect, useState } from 'react';
import {
  Activity,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
} from 'lucide-react';

const BUILD_TIME_VAS_URL =
  (import.meta.env.VITE_VAS_OOH_URL as string | undefined)?.trim() || '';

const isLocalHost = () => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
};

export const VasPortalView: React.FC = () => {
  const [vasUrl, setVasUrl] = useState<string>(() => {
    if (BUILD_TIME_VAS_URL) return BUILD_TIME_VAS_URL.replace(/\/$/, '');
    return isLocalHost() ? 'http://127.0.0.1:8000' : '';
  });
  const [status, setStatus] = useState<'checking' | 'online' | 'offline' | 'unconfigured'>('checking');
  const [geminiReady, setGeminiReady] = useState<boolean>(false);
  const [reloadKey, setReloadKey] = useState<number>(0);

  const resolveAndCheck = async () => {
    setStatus('checking');

    let targetUrl = BUILD_TIME_VAS_URL.replace(/\/$/, '');

    // Check runtime config from server.js (picks up Render VAS_OOH_URL / VITE_VAS_OOH_URL)
    if (!targetUrl) {
      try {
        const cfgRes = await fetch('/api/config');
        if (cfgRes.ok) {
          const cfg = await cfgRes.json().catch(() => ({}));
          if (cfg?.vasOohUrl) {
            targetUrl = String(cfg.vasOohUrl).trim().replace(/\/$/, '');
          }
        }
      } catch {
        // Ignore config fetch failure (e.g., pure Vite dev without Express)
      }
    }

    // Only fall back to local 127.0.0.1:8000 when running locally,
    // so public HTTPS deployments never trigger the browser's Local Network Access prompt.
    if (!targetUrl && isLocalHost()) {
      targetUrl = 'http://127.0.0.1:8000';
    }

    setVasUrl(targetUrl);

    if (!targetUrl) {
      setStatus('unconfigured');
      return;
    }

    try {
      const res = await fetch(`${targetUrl}/api/health`, { method: 'GET' });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setGeminiReady(Boolean(data?.gemini_configured));
        setStatus('online');
      } else {
        setStatus('offline');
      }
    } catch {
      setStatus('offline');
    }
  };

  useEffect(() => {
    resolveAndCheck();
  }, []);

  const handleReload = () => {
    setReloadKey((k) => k + 1);
    resolveAndCheck();
  };

  return (
    <div className="flex flex-col flex-1 w-full bg-[#06080d]">
      {/* Slim VAS-OOH Integration Bar */}
      <div className="border-b border-slate-200 dark:border-[#2C2E33] bg-white/95 dark:bg-[#12151C] px-4 sm:px-6 py-2">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
              <Activity className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>VAS-OOH Studio (OOH VisionLab)</span>
            </span>

            {status === 'checking' ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300">
                <Loader2 className="w-3 h-3 animate-spin" />
                Connecting…
              </span>
            ) : status === 'online' ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                <CheckCircle2 className="w-3 h-3" />
                Engine Online{geminiReady ? ' • Gemini AI Active' : ''}
              </span>
            ) : status === 'unconfigured' ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                <AlertTriangle className="w-3 h-3" />
                Cloud URL Not Configured
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                <AlertTriangle className="w-3 h-3" />
                VAS-OOH Server Waking / Offline
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReload}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-[#2C2E33] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#191C24] flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Reload VAS-OOH Studio"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Reload</span>
            </button>

            {vasUrl && (
              <a
                href={vasUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#F59E0B]/15 text-[#d97706] dark:text-[#fbbf24] border border-[#F59E0B]/30 hover:bg-[#F59E0B]/25 flex items-center gap-1.5 transition-colors"
                title="Open VAS-OOH in a full browser tab"
              >
                <span>Open Full Tab</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Main Embedded VAS-OOH Studio or Helper */}
      {status === 'unconfigured' ? (
        <div className="flex-1 flex items-center justify-center p-8 bg-slate-50 dark:bg-[#06080d]">
          <div className="max-w-lg w-full rounded-2xl border border-amber-500/30 bg-white dark:bg-[#191C24] p-7 text-center shadow-xl">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-gradient-to-tr from-[#F59E0B] to-[#F97316] text-white flex items-center justify-center shadow-lg shadow-[#F59E0B]/25">
              <Activity className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Connect VAS-OOH Cloud Service
            </h2>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Deploy <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0F1117] text-[#F59E0B] font-mono">ooh-vas-portal</code> as a Render Docker Web Service, then set{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0F1117] text-slate-300 font-mono">
                VAS_OOH_URL
              </code>{' '}
              in this service&apos;s Render Environment Variables to your deployed HTTPS URL.
            </p>
            <div className="mt-5 flex items-center justify-center">
              <button
                type="button"
                onClick={handleReload}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-[#F59E0B] to-[#F97316] text-white shadow-md hover:brightness-110 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Check Connection</span>
              </button>
            </div>
          </div>
        </div>
      ) : status === 'offline' ? (
        <div className="flex-1 flex items-center justify-center p-8 bg-slate-50 dark:bg-[#06080d]">
          <div className="max-w-lg w-full rounded-2xl border border-amber-500/30 bg-white dark:bg-[#191C24] p-7 text-center shadow-xl">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-gradient-to-tr from-[#F59E0B] to-[#F97316] text-white flex items-center justify-center shadow-lg shadow-[#F59E0B]/25">
              <Activity className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              VAS-OOH Engine Starting or Unreachable
            </h2>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Could not reach the VAS-OOH service at{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0F1117] text-[#F59E0B] font-mono">
                {vasUrl}
              </code>
              . If hosted on Render Free Tier, wait ~30 seconds for the service to wake up and click Retry.
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleReload}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-[#F59E0B] to-[#F97316] text-white shadow-md hover:brightness-110 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Connection</span>
              </button>
              <a
                href={vasUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-[#2C2E33] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#222631] flex items-center gap-1.5"
              >
                <span>Open Direct URL</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      ) : (
        <iframe
          key={reloadKey}
          src={vasUrl}
          title="VAS-OOH — OOH VisionLab Visual Attention Studio"
          className="w-full flex-1 border-0 min-h-[calc(100vh-8.5rem)] bg-[#06080d]"
          allow="clipboard-read; clipboard-write"
        />
      )}
    </div>
  );
};
