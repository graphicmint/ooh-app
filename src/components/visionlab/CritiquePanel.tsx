import { AlertTriangle, CheckCircle2, Eye, Flame, Layers, Sparkles, Sun, Type } from 'lucide-react';
import { getAoiStyle } from './AoiCanvasDrawer';
import type { AoiMetric, VisionLabCritique } from './types';

function scoreColor(score: number): string {
  if (score >= 80) return 'text-emerald-400';
  if (score >= 60) return 'text-amber-400';
  return 'text-rose-400';
}

function barColor(score: number): string {
  if (score >= 80) return 'bg-emerald-500';
  if (score >= 60) return 'bg-amber-500';
  return 'bg-rose-500';
}

interface CritiquePanelProps {
  critique?: VisionLabCritique;
  aoiMetrics?: AoiMetric[];
  billboardCaptureShare?: number;
  isStudio?: boolean;
}

export default function CritiquePanel({
  critique,
  aoiMetrics,
  billboardCaptureShare,
  isStudio,
}: CritiquePanelProps) {
  if (!critique) return null;

  const isGemini = critique.source === 'gemini';

  return (
    <div className="space-y-4">
      {/* Overall Score & Billboard Capture Share */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Media Readiness
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  isGemini
                    ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                    : 'border-zinc-700 bg-zinc-800 text-zinc-400'
                }`}
              >
                <Sparkles className="h-2.5 w-2.5" />
                {isGemini ? 'Gemini 4 Hydrogen' : 'CV Heuristic Mode'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-300">{critique.executive_summary}</p>
          </div>

          <div className="flex shrink-0 flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3">
            <span className={`text-3xl font-bold tabular-nums ${scoreColor(critique.overall_score)}`}>
              {critique.overall_score}
            </span>
            <span className="text-[10px] uppercase tracking-wider text-zinc-500">/ 100</span>
          </div>
        </div>

        {/* Billboard Capture Share */}
        {typeof billboardCaptureShare === 'number' && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                <Flame className="h-3.5 w-3.5 text-amber-400" />
                Billboard Capture Share
              </span>
              <span className="font-bold tabular-nums text-amber-300">
                {billboardCaptureShare.toFixed(1)}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-500 transition-all"
                style={{ width: `${Math.min(100, billboardCaptureShare)}%` }}
              />
            </div>
            <p className="text-[11px] text-zinc-500">
              {isStudio
                ? 'Studio Mode: 100% isolated creative attention.'
                : `${billboardCaptureShare.toFixed(1)}% of total scene attention lands on the hoarding vs. ${(
                    100 - billboardCaptureShare
                  ).toFixed(1)}% on surrounding clutter.`}
            </p>
          </div>
        )}

        {!isGemini && critique.note && (
          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-300/90">
            {critique.note}
          </div>
        )}
      </div>

      {/* AOI Attention Breakdown */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            AOI Attention Breakdown
          </h3>
          <span className="text-[11px] text-zinc-500">% of scene (hoarding share)</span>
        </div>

        {aoiMetrics && aoiMetrics.length > 0 ? (
          <div className="space-y-2.5">
            {aoiMetrics.map((m) => {
              const style = getAoiStyle(m.label);
              return (
                <div key={m.id || m.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: style.color }} />
                      {m.label}
                    </span>
                    <span className="font-semibold tabular-nums text-zinc-100">
                      {m.attention_pct}%{' '}
                      {!isStudio && typeof m.within_billboard_pct === 'number' && (
                        <span className="font-normal text-[11px] text-zinc-500">
                          ({m.within_billboard_pct}% of ad)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, (isStudio ? m.attention_pct : m.within_billboard_pct) || m.attention_pct)}%`,
                        backgroundColor: style.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            No AOI bounding boxes drawn. Draw boxes on the creative to measure Brand Logo, Headline, and Product/CTA attention %.
          </p>
        )}
      </div>

      {/* 3 Audit Dimensions */}
      <div className="grid grid-cols-1 gap-3">
        {/* Environmental Cut-Through */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/75 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <Layers className="h-3.5 w-3.5 text-amber-400" />
              Environmental Cut-Through
            </span>
            <span className={`text-sm font-bold tabular-nums ${scoreColor(critique.environmental_cut_through_score)}`}>
              {critique.environmental_cut_through_score}/100
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full rounded-full ${barColor(critique.environmental_cut_through_score)}`}
              style={{ width: `${critique.environmental_cut_through_score}%` }}
            />
          </div>
          <p className="text-xs leading-relaxed text-zinc-400">{critique.environmental_cut_through_verdict}</p>
        </div>

        {/* 3-Second Glance & Word Count */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/75 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <Eye className="h-3.5 w-3.5 text-sky-400" />
              3-Second Glance &amp; Copy
            </span>
            <span className={`text-sm font-bold tabular-nums ${scoreColor(critique.glance_comprehension_score)}`}>
              {critique.glance_comprehension_score}/100
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1 text-zinc-400">
              <Type className="h-3 w-3" /> Word Count
            </span>
            {critique.copy_brevity_flagged ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 font-semibold text-rose-300">
                <AlertTriangle className="h-3 w-3" />
                {critique.estimated_word_count} words (&gt; 7 limit)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                {critique.estimated_word_count > 0 ? `${critique.estimated_word_count} words (Optimal)` : 'Checked'}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-zinc-400">{critique.glance_comprehension_verdict}</p>
          <p className="text-xs leading-relaxed text-zinc-500">{critique.copy_brevity_verdict}</p>
        </div>

        {/* Contrast & Night/Glare Resilience */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/75 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <Sun className="h-3.5 w-3.5 text-emerald-400" />
              Contrast &amp; Night/Glare Resilience
            </span>
            <span className={`text-sm font-bold tabular-nums ${scoreColor(critique.contrast_resilience_score)}`}>
              {critique.contrast_resilience_score}/100
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full rounded-full ${barColor(critique.contrast_resilience_score)}`}
              style={{ width: `${critique.contrast_resilience_score}%` }}
            />
          </div>
          <p className="text-xs leading-relaxed text-zinc-400">{critique.contrast_resilience_verdict}</p>
        </div>
      </div>

      {/* Actionable Design Fixes */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Actionable Design Fixes
        </h3>
        <ul className="space-y-2">
          {(critique.recommendations || []).map((rec, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-xs leading-relaxed text-zinc-300">
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[10px] font-bold text-amber-300">
                {idx + 1}
              </span>
              <span>{rec}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
