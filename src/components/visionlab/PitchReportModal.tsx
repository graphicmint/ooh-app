import { Printer, X } from 'lucide-react';
import type { VisionLabResult } from './types';

interface PitchReportModalProps {
  result: VisionLabResult | null;
  onClose: () => void;
}

export default function PitchReportModal({ result, onClose }: PitchReportModalProps) {
  if (!result) return null;
  const { context, overlays, aoi_metrics, billboard_capture_share, critique } = result;

  return (
    <div className="print-only-container fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-4 sm:p-8 backdrop-blur-sm">
      <div className="print-sheet w-full max-w-4xl rounded-2xl bg-white text-zinc-900 shadow-2xl overflow-hidden">
        {/* Modal Action Bar (Hidden in Print) */}
        <div className="no-print flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-6 py-3.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Client Pitch Report Preview
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 transition-colors"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-300 p-1.5 text-zinc-600 hover:bg-zinc-100"
              aria-label="Close report"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Report Content */}
        <div className="p-8 space-y-6">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 pb-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-amber-600">
                OOH VisionLab · Client Pitch &amp; Pre-Test Report
              </p>
              <h1 className="mt-1 text-2xl font-bold text-zinc-900">{context?.filename}</h1>
              <p className="mt-1 text-xs text-zinc-500">
                Format: <strong className="text-zinc-800">{context?.ooh_format || 'OOH'}</strong> &nbsp;|&nbsp;
                Mode: <strong className="text-zinc-800">{context?.environment_preset}</strong> &nbsp;|&nbsp;
                Distance: <strong className="text-zinc-800">{context?.viewing_distance}</strong> &nbsp;|&nbsp;
                Generated: {new Date().toLocaleDateString()}
              </p>
            </div>
            <div className="flex gap-2.5">
              {typeof billboard_capture_share === 'number' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center">
                  <div className="text-2xl font-extrabold text-amber-700">
                    {billboard_capture_share.toFixed(1)}%
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                    Capture Share
                  </div>
                </div>
              )}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-5 py-3 text-center">
                <div className="text-3xl font-extrabold text-zinc-900">{critique.overall_score}</div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Readiness / 100
                </div>
              </div>
            </div>
          </div>

          {/* Executive Summary */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
              Creative Director Summary
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-800">{critique.executive_summary}</p>
          </div>

          {/* Visuals Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-zinc-200 p-2.5">
              <p className="mb-2 text-xs font-semibold text-zinc-700">In-Situ Environmental Mockup</p>
              <img
                src={overlays.mockup}
                alt="Environmental Mockup"
                className="w-full rounded-lg object-contain max-h-60 bg-zinc-100"
              />
            </div>
            <div className="rounded-xl border border-zinc-200 p-2.5">
              <p className="mb-2 text-xs font-semibold text-zinc-700">Full-Scene VAS Heatmap</p>
              <img
                src={overlays.heatmap}
                alt="VAS Heatmap"
                className="w-full rounded-lg object-contain max-h-60 bg-zinc-100"
              />
            </div>
            <div className="rounded-xl border border-zinc-200 p-2.5">
              <p className="mb-2 text-xs font-semibold text-zinc-700">Gaze Sequence Path (1–5)</p>
              <img
                src={overlays.gaze_path}
                alt="Gaze Path"
                className="w-full rounded-lg object-contain max-h-60 bg-zinc-100"
              />
            </div>
            <div className="rounded-xl border border-zinc-200 p-2.5">
              <p className="mb-2 text-xs font-semibold text-zinc-700">
                Distance Legibility ({context?.viewing_distance})
              </p>
              <img
                src={overlays.distance_blur}
                alt="Distance Blur"
                className="w-full rounded-lg object-contain max-h-60 bg-zinc-100"
              />
            </div>
          </div>

          {/* Key Scores & AOI Table */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-zinc-200 p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                Media Readiness Diagnostics
              </h3>
              <div className="flex justify-between text-xs">
                <span className="text-zinc-600">Environmental Cut-Through</span>
                <strong className="text-zinc-900">{critique.environmental_cut_through_score}/100</strong>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-zinc-600">3-Second Glance Comprehension</span>
                <strong className="text-zinc-900">{critique.glance_comprehension_score}/100</strong>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-zinc-600">Contrast &amp; Night/Glare Resilience</span>
                <strong className="text-zinc-900">{critique.contrast_resilience_score}/100</strong>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-zinc-600">Copy Brevity Status</span>
                <strong className={critique.copy_brevity_flagged ? 'text-rose-600' : 'text-emerald-700'}>
                  {critique.copy_brevity_flagged
                    ? `Flagged (${critique.estimated_word_count} words > 7)`
                    : critique.estimated_word_count > 0
                    ? `Optimal (${critique.estimated_word_count} words)`
                    : 'Checked'}
                </strong>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                AOI Attention Breakdown
              </h3>
              {aoi_metrics && aoi_metrics.length > 0 ? (
                <div className="space-y-1.5">
                  {aoi_metrics.map((m) => (
                    <div key={m.id || m.label} className="flex justify-between text-xs">
                      <span className="text-zinc-700">{m.label}</span>
                      <strong className="text-zinc-900">
                        {m.attention_pct}% scene ({m.within_billboard_pct ?? m.attention_pct}% ad)
                      </strong>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">No custom AOIs defined.</p>
              )}
            </div>
          </div>

          {/* Actionable Design Fixes */}
          <div className="rounded-xl border border-zinc-200 p-4 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
              Actionable Design Fixes
            </h3>
            <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed text-zinc-800">
              {(critique.recommendations || []).map((rec, i) => (
                <li key={i}>{rec}</li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
