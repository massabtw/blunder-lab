import React from 'react';
import type { ColorSide } from '@/lib/chess/types';

export type ArrowKind =
  | 'best'
  | 'error'
  | 'hint'
  | 'opponent'
  | 'pv1'
  | 'pv2'
  | 'pv3';

export interface BoardArrow {
  from: string;
  to: string;
  kind: ArrowKind;
}

interface ArrowOverlayProps {
  arrows: BoardArrow[];
  orientation: ColorSide;
}

const ARROW_COLORS: Record<ArrowKind, string> = {
  best: '#10b981',
  error: '#ef4444',
  hint: '#f59e0b',
  opponent: '#60a5fa',
  pv1: '#10b981',
  pv2: '#38bdf8',
  pv3: '#a1a1aa',
};

const ARROW_STROKE_WIDTH: Record<ArrowKind, number> = {
  best: 12,
  error: 12,
  hint: 12,
  opponent: 12,
  pv1: 11,
  pv2: 9,
  pv3: 8,
};

const ARROW_OPACITY: Record<ArrowKind, number> = {
  best: 0.86,
  error: 0.86,
  hint: 0.86,
  opponent: 0.55,
  pv1: 0.84,
  pv2: 0.56,
  pv3: 0.4,
};

function squareCenter(
  square: string,
  orientation: ColorSide
): { x: number; y: number } | null {
  if (!/^[a-h][1-8]$/.test(square)) return null;
  const fileIdx = square.charCodeAt(0) - 97; // 0..7 (a..h)
  const rankIdx = Number.parseInt(square[1], 10) - 1; // 0..7 (1..8)

  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? 7 - rankIdx : rankIdx;

  return {
    x: col * 100 + 50,
    y: row * 100 + 50,
  };
}

export function ArrowOverlay({ arrows, orientation }: ArrowOverlayProps) {
  if (arrows.length === 0) return null;

  return (
    <svg
      viewBox="0 0 800 800"
      className="pointer-events-none absolute inset-0 h-full w-full z-20"
      aria-hidden="true"
    >
      <defs>
        {(Object.keys(ARROW_COLORS) as ArrowKind[]).map((kind) => (
          <marker
            key={kind}
            id={`arrow-head-${kind}`}
            markerWidth="3.8"
            markerHeight="3.8"
            refX="2.4"
            refY="1.9"
            orient="auto"
          >
            <polygon
              points="0 0.2, 3.6 1.9, 0 3.6"
              fill={ARROW_COLORS[kind]}
            />
          </marker>
        ))}
      </defs>

      {arrows.map((arrow, idx) => {
        const start = squareCenter(arrow.from, orientation);
        const end = squareCenter(arrow.to, orientation);
        if (!start || !end) return null;

        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const len = Math.hypot(dx, dy);
        if (len < 1) return null;

        const ux = dx / len;
        const uy = dy / len;

        // Trim endpoints slightly so the arrow sits cleanly around piece centers
        const x1 = start.x + ux * 16;
        const y1 = start.y + uy * 16;
        const x2 = end.x - ux * 20;
        const y2 = end.y - uy * 20;

        return (
          <line
            key={`${arrow.kind}-${arrow.from}-${arrow.to}-${idx}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={ARROW_COLORS[arrow.kind]}
            strokeWidth={ARROW_STROKE_WIDTH[arrow.kind]}
            strokeLinecap="round"
            opacity={ARROW_OPACITY[arrow.kind]}
            markerEnd={`url(#arrow-head-${arrow.kind})`}
          />
        );
      })}
    </svg>
  );
}
