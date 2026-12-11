'use client';

import React, { useRef } from 'react';
import { evalToWinProbWhite, formatEvalScore } from '@/lib/chess/accuracy';
import type { AnalyzedMove, EngineEval } from '@/lib/chess/types';

interface EvalGraphProps {
  positions: EngineEval[];
  moves: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

const WIDTH = 600;
const HEIGHT = 112;
const MID_Y = HEIGHT / 2;

export function EvalGraph({
  positions,
  moves,
  currentPly,
  onSelectPly,
}: EvalGraphProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  if (positions.length < 2) {
    return (
      <div className="flex h-28 items-center justify-center border-b border-zinc-800 bg-zinc-950/60 px-4 text-xs text-zinc-500">
        Clique em <span className="mx-1 font-medium text-zinc-300">Analisar</span> para gerar o gráfico de avaliação Stockfish.
      </div>
    );
  }

  const maxIdx = positions.length - 1;
  const points = positions.map((pos, idx) => {
    const win = evalToWinProbWhite(pos); // 0..100
    const x = maxIdx === 0 ? 0 : (idx / maxIdx) * WIDTH;
    const y = HEIGHT - (win / 100) * (HEIGHT - 12) - 6;
    return { x, y, idx, win, pos };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${WIDTH} ${MID_Y} L 0 ${MID_Y} Z`;

  const currentPoint = points[Math.min(currentPly, points.length - 1)];

  function handleClick(e: React.MouseEvent<SVGSVGElement>) {
    const el = svgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width)
    );
    const targetPly = Math.round(ratio * maxIdx);
    onSelectPly(targetPly);
  }

  return (
    <div className="border-b border-zinc-800 bg-[#0c0c0f] px-3 py-2">
      <div className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        <span>Vantagem (Brancas ↑ / Pretas ↓)</span>
        <span className="font-mono tabular-nums text-zinc-300">
          {currentPoint ? formatEvalScore(currentPoint.pos) : '0.0'}
        </span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        onClick={handleClick}
        className="h-24 w-full cursor-pointer overflow-visible rounded border border-zinc-800/80 bg-zinc-950"
        role="img"
        aria-label="Gráfico de avaliação da partida"
      >
        <defs>
          <clipPath id="white-above-mid">
            <rect x="0" y="0" width={WIDTH} height={MID_Y} />
          </clipPath>
          <clipPath id="black-below-mid">
            <rect x="0" y={MID_Y} width={WIDTH} height={MID_Y} />
          </clipPath>
        </defs>

        {/* Center 0.0 line */}
        <line
          x1="0"
          y1={MID_Y}
          x2={WIDTH}
          y2={MID_Y}
          stroke="#27272a"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* White advantage fill */}
        <path
          d={areaPath}
          fill="#e4e4e7"
          fillOpacity="0.22"
          clipPath="url(#white-above-mid)"
        />

        {/* Black advantage fill */}
        <path
          d={areaPath}
          fill="#52525b"
          fillOpacity="0.35"
          clipPath="url(#black-below-mid)"
        />

        {/* Main evaluation curve */}
        <path
          d={linePath}
          fill="none"
          stroke="#e4e4e7"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />

        {/* Current ply cursor */}
        {currentPoint && (
          <line
            x1={currentPoint.x}
            y1="0"
            x2={currentPoint.x}
            y2={HEIGHT}
            stroke="#10b981"
            strokeWidth="1.4"
            strokeOpacity="0.85"
          />
        )}

        {/* Blunder and Mistake markers */}
        {moves.map((m) => {
          if (m.classification !== 'blunder' && m.classification !== 'mistake') {
            return null;
          }
          const pt = points[m.ply];
          if (!pt) return null;
          const color =
            m.classification === 'blunder' ? '#ef4444' : '#f59e0b';
          return (
            <circle
              key={m.ply}
              cx={pt.x}
              cy={pt.y}
              r={currentPly === m.ply ? 4.5 : 3.2}
              fill={color}
              stroke="#09090b"
              strokeWidth="1.2"
            >
              <title>{`${m.moveNumber}${m.color === 'w' ? '.' : '...'} ${m.san} (${m.classification})`}</title>
            </circle>
          );
        })}

        {/* Active ply dot */}
        {currentPoint && (
          <circle
            cx={currentPoint.x}
            cy={currentPoint.y}
            r="3.5"
            fill="#10b981"
            stroke="#09090b"
            strokeWidth="1.2"
          />
        )}
      </svg>
    </div>
  );
}
