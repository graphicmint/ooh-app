import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, RotateCcw } from 'lucide-react';
import type { QuadPoint } from './types';

const CORNER_LABELS = ['TL', 'TR', 'BR', 'BL'] as const;

interface CornerPinLoupeProps {
  imageUrl: string;
  altText?: string;
  quad: QuadPoint[];
  onChangeQuad: (next: QuadPoint[]) => void;
  defaultQuad: QuadPoint[];
  title: string;
  accentColor?: string;
  maxHeightClass?: string;
}

export default function CornerPinLoupe({
  imageUrl,
  altText = 'Perspective pin canvas',
  quad,
  onChangeQuad,
  defaultQuad,
  title,
  accentColor = '#10b981',
  maxHeightClass = 'max-h-[460px]',
}: CornerPinLoupeProps) {
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const activePinIdx = draggingIdx !== null ? draggingIdx : selectedIdx;

  const drawLoupe = (pinIdx: number | null = activePinIdx) => {
    if (pinIdx === null || !loupeCanvasRef.current || !imgRef.current) return;
    const img = imgRef.current;
    if (!img.complete || img.naturalWidth === 0) return;

    const canvas = loupeCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const zoom = 4.0;

    const [nx, ny] = quad[pinIdx];
    const cx = nx * img.naturalWidth;
    const cy = ny * img.naturalHeight;

    const srcSpan = Math.max(40, Math.min(img.naturalWidth, img.naturalHeight) / zoom);
    const sx = cx - srcSpan / 2;
    const sy = cy - srcSpan / 2;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, srcSpan, srcSpan, 0, 0, size, size);

    const mid = size / 2;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mid, 8);
    ctx.lineTo(mid, mid - 8);
    ctx.moveTo(mid, mid + 8);
    ctx.lineTo(mid, size - 8);
    ctx.moveTo(8, mid);
    ctx.lineTo(mid - 8, mid);
    ctx.moveTo(mid + 8, mid);
    ctx.lineTo(size - 8, mid);
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(mid, mid, 3, 0, Math.PI * 2);
    ctx.fill();
  };

  useEffect(() => {
    const id = requestAnimationFrame(() => drawLoupe(activePinIdx));
    return () => cancelAnimationFrame(id);
  }, [activePinIdx, quad, imageUrl]);

  const handlePinMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingIdx === null || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(0.005, Math.min(0.995, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.005, Math.min(0.995, (e.clientY - rect.top) / rect.height));
    const next: QuadPoint[] = quad.map((pt, i) =>
      i === draggingIdx ? [Number(x.toFixed(4)), Number(y.toFixed(4))] : pt
    );
    onChangeQuad(next);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-200">{title}</span>
        <div className="flex items-center gap-1.5">
          {CORNER_LABELS.map((lbl, idx) => (
            <button
              key={lbl}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                activePinIdx === idx
                  ? 'bg-amber-500 text-zinc-950'
                  : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              {lbl}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onChangeQuad(defaultQuad)}
            className="flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-zinc-500"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        </div>
      </div>

      <div className="relative flex justify-center rounded-xl border border-zinc-800 bg-zinc-950 p-3">
        <div
          ref={containerRef}
          onPointerMove={handlePinMove}
          onPointerUp={() => setDraggingIdx(null)}
          className="relative inline-block max-w-full select-none touch-none"
        >
          <img
            ref={imgRef}
            src={imageUrl}
            alt={altText}
            draggable={false}
            onLoad={() => requestAnimationFrame(() => drawLoupe(activePinIdx))}
            className={`block ${maxHeightClass} w-auto max-w-full rounded-lg pointer-events-none`}
          />
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full pointer-events-none"
          >
            <polygon
              points={quad.map((p) => `${p[0] * 100},${p[1] * 100}`).join(' ')}
              fill="rgba(16, 185, 129, 0.14)"
              stroke={accentColor}
              strokeWidth="0.45"
            />
          </svg>

          {quad.map((pt, idx) => {
            const isSelected = activePinIdx === idx;
            return (
              <div
                key={idx}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setSelectedIdx(idx);
                  setDraggingIdx(idx);
                }}
                style={{ left: `${pt[0] * 100}%`, top: `${pt[1] * 100}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 flex h-7 w-7 cursor-grab items-center justify-center rounded-full border-2 font-mono text-[10px] font-bold shadow-lg active:cursor-grabbing transition-transform ${
                  isSelected
                    ? 'scale-125 border-white bg-amber-400 text-zinc-950 ring-4 ring-amber-400/30 z-20'
                    : 'border-white bg-emerald-500 text-zinc-950 hover:scale-110 z-10'
                }`}
              >
                {CORNER_LABELS[idx]}
              </div>
            );
          })}
        </div>

        {/* 4x Precision Inspect Loupe */}
        {activePinIdx !== null && (
          <div className="pointer-events-none absolute right-3 top-3 z-30 flex flex-col items-center rounded-2xl border border-emerald-400/60 bg-zinc-950/95 p-2 shadow-2xl backdrop-blur-md">
            <div className="mb-1 flex w-full items-center justify-between gap-2 px-1 font-mono text-[10px]">
              <span className="flex items-center gap-1 font-bold text-amber-300">
                <Crosshair className="h-3 w-3 text-emerald-400" />
                {CORNER_LABELS[activePinIdx]} · 4× ZOOM
              </span>
              <span className="text-zinc-400 tabular-nums">
                {(quad[activePinIdx][0] * 100).toFixed(1)}%, {(quad[activePinIdx][1] * 100).toFixed(1)}%
              </span>
            </div>
            <canvas
              ref={loupeCanvasRef}
              width={156}
              height={156}
              className="rounded-xl border border-zinc-800"
            />
          </div>
        )}
      </div>
    </div>
  );
}
