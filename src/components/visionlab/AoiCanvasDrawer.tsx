import React, { useRef, useState } from 'react';
import { Crosshair, Trash2 } from 'lucide-react';
import type { AoiBox } from './types';

export interface AoiPreset {
  label: string;
  color: string;
  bg: string;
  badge: string;
}

export const AOI_PRESETS: AoiPreset[] = [
  {
    label: 'Brand Logo',
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.18)',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  {
    label: 'Headline',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.18)',
    badge: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  },
  {
    label: 'Product/CTA',
    color: '#10b981',
    bg: 'rgba(16, 185, 129, 0.18)',
    badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
];

export function getAoiStyle(label: string): AoiPreset {
  return AOI_PRESETS.find((p) => p.label === label) || AOI_PRESETS[0];
}

interface AoiCanvasDrawerProps {
  imageUrl: string;
  aois: AoiBox[];
  onChangeAois: (next: AoiBox[]) => void;
}

interface DraftBox {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export default function AoiCanvasDrawer({
  imageUrl,
  aois,
  onChangeAois,
}: AoiCanvasDrawerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [activeLabel, setActiveLabel] = useState<string>(AOI_PRESETS[0].label);
  const [draftBox, setDraftBox] = useState<DraftBox | null>(null);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e);
    setDraftBox({ startX: pt.x, startY: pt.y, endX: pt.x, endY: pt.y });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draftBox || !containerRef.current) return;
    const pt = getNormalizedPoint(e);
    setDraftBox((prev) => (prev ? { ...prev, endX: pt.x, endY: pt.y } : null));
  };

  const handlePointerUp = () => {
    if (!draftBox) return;
    const x = Math.min(draftBox.startX, draftBox.endX);
    const y = Math.min(draftBox.startY, draftBox.endY);
    const width = Math.abs(draftBox.endX - draftBox.startX);
    const height = Math.abs(draftBox.endY - draftBox.startY);
    setDraftBox(null);

    if (width < 0.015 || height < 0.015) return;

    const newAoi: AoiBox = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: activeLabel,
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      width: Number(width.toFixed(4)),
      height: Number(height.toFixed(4)),
    };
    onChangeAois([...aois, newAoi]);
  };

  const draftRect = draftBox
    ? {
        x: Math.min(draftBox.startX, draftBox.endX),
        y: Math.min(draftBox.startY, draftBox.endY),
        width: Math.abs(draftBox.endX - draftBox.startX),
        height: Math.abs(draftBox.endY - draftBox.startY),
      }
    : null;

  return (
    <div className="space-y-3">
      {/* AOI Tool Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-400 mr-1">
            <Crosshair className="h-3.5 w-3.5 text-amber-400" />
            Draw AOI:
          </span>
          {AOI_PRESETS.map((preset) => {
            const active = activeLabel === preset.label;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => setActiveLabel(preset.label)}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all ${
                  active
                    ? preset.badge + ' ring-1 ring-white/20'
                    : 'border-zinc-700/80 bg-zinc-800/60 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: preset.color }} />
                {preset.label}
              </button>
            );
          })}
        </div>

        {aois.length > 0 && (
          <button
            type="button"
            onClick={() => onChangeAois([])}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-rose-400 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear ({aois.length})
          </button>
        )}
      </div>

      {/* Interactive Image Canvas */}
      <div className="relative flex justify-center rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 overflow-hidden">
        <div
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="relative inline-block max-w-full select-none cursor-crosshair touch-none"
        >
          <img
            src={imageUrl}
            alt="Creative AOI canvas"
            draggable={false}
            className="block max-h-[460px] w-auto rounded-lg object-contain pointer-events-none"
          />

          {/* Existing AOI Boxes */}
          {aois.map((aoi) => {
            const style = getAoiStyle(aoi.label);
            return (
              <div
                key={aoi.id}
                style={{
                  left: `${aoi.x * 100}%`,
                  top: `${aoi.y * 100}%`,
                  width: `${aoi.width * 100}%`,
                  height: `${aoi.height * 100}%`,
                  borderColor: style.color,
                  backgroundColor: style.bg,
                }}
                className="absolute border-2 rounded-sm pointer-events-none"
              >
                <span
                  style={{ backgroundColor: style.color }}
                  className="absolute -top-5 left-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-zinc-950 whitespace-nowrap shadow"
                >
                  {aoi.label}
                </span>
              </div>
            );
          })}

          {/* Active Draft Box */}
          {draftRect && (
            <div
              style={{
                left: `${draftRect.x * 100}%`,
                top: `${draftRect.y * 100}%`,
                width: `${draftRect.width * 100}%`,
                height: `${draftRect.height * 100}%`,
                borderColor: getAoiStyle(activeLabel).color,
                backgroundColor: getAoiStyle(activeLabel).bg,
              }}
              className="absolute border-2 border-dashed rounded-sm pointer-events-none"
            />
          )}
        </div>
      </div>

      {/* Drawn AOI Pills */}
      {aois.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {aois.map((aoi) => {
            const style = getAoiStyle(aoi.label);
            return (
              <div
                key={aoi.id}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${style.badge}`}
              >
                <span className="font-medium">{aoi.label}</span>
                <span className="text-[10px] opacity-75">
                  {Math.round(aoi.width * 100)}%×{Math.round(aoi.height * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => onChangeAois(aois.filter((item) => item.id !== aoi.id))}
                  className="ml-0.5 rounded hover:bg-black/20 px-1 text-xs leading-none"
                  title="Remove AOI"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-zinc-500">
          Tip: Click and drag over the creative above to mark Brand Logo, Headline, or Product/CTA regions for exact attention % measurement.
        </p>
      )}
    </div>
  );
}
