'use client';

import React, { useRef, useState } from 'react';
import { evalToWinProbWhite, formatEvalScore } from '@/lib/chess/accuracy';
import type {
  AnalyzedMove,
  EngineEval,
  GameAnalysis,
  MoveClassification,
} from '@/lib/chess/types';

interface EvalGraphProps {
  positions: EngineEval[];
  moves: AnalyzedMove[];
  currentPly: number;
  bookDeviationPly?: number | null;
  phaseRanges?: GameAnalysis['phaseRanges'];
  onSelectPly: (ply: number) => void;
}

const WIDTH = 600;
const HEIGHT = 116;
const MID_Y = HEIGHT / 2;

const CLASSIFICATION_TEXT: Record<MoveClassification, string> = {
  brilliant: 'Brilhante',
  great: 'Excelente',
  book: 'Livro',
  best: 'Melhor',
  good: 'Bom',
  inaccuracy: 'Imprecisão',
  mistake: 'Erro',
  blunder: 'Blunder',
};

const CLASSIFICATION_DOT_COLOR: Record<MoveClassification, string> = {
  brilliant: 'text-cyan-400',
  great: 'text-blue-400',
  book: 'text-amber-400',
  best: 'text-emerald-400',
  good: 'text-zinc-400',
  inaccuracy: 'text-sky-400',
  mistake: 'text-amber-400',
  blunder: 'text-red-400',
};

export function EvalGraph({
  positions,
  moves,
  currentPly,
  bookDeviationPly,
  phaseRanges,
  onSelectPly,
}: EvalGraphProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverPly, setHoverPly] = useState<number | null>(null);

  if (positions.length < 2) {
    return (
      <div className="flex h-28 items-center justify-center border-b border-zinc-800 bg-zinc-950/60 px-4 text-center text-xs text-zinc-500">
        Clique em <span className="mx-1 font-medium text-zinc-300">Analisar</span>{' '}
        para gerar o gráfico interativo de avaliação.
      </div>
    );
  }

  const maxIdx = positions.length - 1;
  const points = positions.map((pos, idx) => {
    const win = evalToWinProbWhite(pos); // 0..100
    const x = maxIdx === 0 ? 0 : (idx / maxIdx) * WIDTH;
    const y = HEIGHT - (win / 100) * (HEIGHT - 14) - 7;
    return { x, y, idx, win, pos };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${WIDTH} ${MID_Y} L 0 ${MID_Y} Z`;

  const currentPoint = points[Math.min(currentPly, points.length - 1)];
  const hoveredPoint =
    hoverPly !== null ? points[Math.min(hoverPly, points.length - 1)] : null;
  const hoveredMove =
    hoverPly !== null && hoverPly > 0 ? moves[hoverPly - 1] ?? null : null;

  function getPlyFromMouse(e: React.MouseEvent<SVGSVGElement>): number {
    const el = svgRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width)
    );
    return Math.round(ratio * maxIdx);
  }

  const tooltipLeftPct = hoveredPoint
    ? Math.max(12, Math.min(88, (hoveredPoint.x / WIDTH) * 100))
    : 50;

  return (
    <div className="relative border-b border-zinc-800 bg-[#0b0b0f] px-3 py-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        <span>Vantagem · Brancas ↑ / Pretas ↓</span>
        <span className="font-mono tabular-nums text-zinc-300">
          {currentPoint ? formatEvalScore(currentPoint.pos) : '0.0'}
        </span>
      </div>

      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          onClick={(e) => onSelectPly(getPlyFromMouse(e))}
          onMouseMove={(e) => setHoverPly(getPlyFromMouse(e))}
          onMouseLeave={() => setHoverPly(null)}
          className="h-24 w-full cursor-pointer overflow-visible rounded-md border border-zinc-800/80 bg-zinc-950"
          role="img"
          aria-label="Gráfico de avaliação da partida"
        >
          <defs>
            <linearGradient id="white-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f4f4f5" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#f4f4f5" stopOpacity="0.06" />
            </linearGradient>
            <linearGradient id="black-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#52525b" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#52525b" stopOpacity="0.48" />
            </linearGradient>
            <clipPath id="white-above-mid">
              <rect x="0" y="0" width={WIDTH} height={MID_Y} />
            </clipPath>
            <clipPath id="black-below-mid">
              <rect x="0" y={MID_Y} width={WIDTH} height={MID_Y} />
            </clipPath>
          </defs>

          {/* Center 0.0 reference line */}
          <line
            x1="0"
            y1={MID_Y}
            x2={WIDTH}
            y2={MID_Y}
            stroke="#27272a"
            strokeDasharray="4 3"
            strokeWidth="1"
          />

          {/* Phase markers (Middlegame / Endgame) */}
          {phaseRanges?.middlegameStartPly &&
            points[phaseRanges.middlegameStartPly] && (
              <g>
                <line
                  x1={points[phaseRanges.middlegameStartPly].x}
                  y1="0"
                  x2={points[phaseRanges.middlegameStartPly].x}
                  y2={HEIGHT}
                  stroke="#27272a"
                  strokeDasharray="2 3"
                  strokeWidth="1"
                />
                <text
                  x={Math.min(WIDTH - 24, points[phaseRanges.middlegameStartPly].x + 3)}
                  y="10"
                  fontSize="8"
                  fill="#71717a"
                >
                  Meio
                </text>
              </g>
            )}

          {phaseRanges?.endgameStartPly &&
            points[phaseRanges.endgameStartPly] && (
              <g>
                <line
                  x1={points[phaseRanges.endgameStartPly].x}
                  y1="0"
                  x2={points[phaseRanges.endgameStartPly].x}
                  y2={HEIGHT}
                  stroke="#27272a"
                  strokeDasharray="2 3"
                  strokeWidth="1"
                />
                <text
                  x={Math.min(WIDTH - 24, points[phaseRanges.endgameStartPly].x + 3)}
                  y="10"
                  fontSize="8"
                  fill="#71717a"
                >
                  Final
                </text>
              </g>
            )}

          {/* Book deviation marker */}
          {bookDeviationPly &&
            points[bookDeviationPly] && (
              <g>
                <line
                  x1={points[bookDeviationPly].x}
                  y1="0"
                  x2={points[bookDeviationPly].x}
                  y2={HEIGHT}
                  stroke="#f59e0b"
                  strokeOpacity="0.4"
                  strokeDasharray="2 2"
                  strokeWidth="1"
                />
                <text
                  x={Math.min(WIDTH - 28, points[bookDeviationPly].x + 3)}
                  y={HEIGHT - 4}
                  fontSize="8"
                  fill="#f59e0b"
                  fillOpacity="0.8"
                >
                  Livro
                </text>
              </g>
            )}

          {/* White & Black gradient area fills */}
          <path
            d={areaPath}
            fill="url(#white-grad)"
            clipPath="url(#white-above-mid)"
          />
          <path
            d={areaPath}
            fill="url(#black-grad)"
            clipPath="url(#black-below-mid)"
          />

          {/* Evaluation curve */}
          <path
            d={linePath}
            fill="none"
            stroke="#e4e4e7"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />

          {/* Hover vertical guide */}
          {hoveredPoint && (
            <line
              x1={hoveredPoint.x}
              y1="0"
              x2={hoveredPoint.x}
              y2={HEIGHT}
              stroke="#71717a"
              strokeDasharray="2 2"
              strokeWidth="1"
            />
          )}

          {/* Current ply cursor */}
          {currentPoint && (
            <line
              x1={currentPoint.x}
              y1="0"
              x2={currentPoint.x}
              y2={HEIGHT}
              stroke="#10b981"
              strokeWidth="1.5"
              strokeOpacity="0.9"
            />
          )}

          {/* Brilliant, Blunder and Mistake markers */}
          {moves.map((m) => {
            if (
              m.classification !== 'brilliant' &&
              m.classification !== 'great' &&
              m.classification !== 'blunder' &&
              m.classification !== 'mistake'
            ) {
              return null;
            }
            const pt = points[m.ply];
            if (!pt) return null;
            const color =
              m.classification === 'brilliant'
                ? '#22d3ee'
                : m.classification === 'great'
                  ? '#60a5fa'
                  : m.classification === 'blunder'
                    ? '#ef4444'
                    : '#f59e0b';
            return (
              <circle
                key={m.ply}
                cx={pt.x}
                cy={pt.y}
                r={
                  currentPly === m.ply || hoverPly === m.ply
                    ? 4.8
                    : m.classification === 'brilliant'
                      ? 3.7
                      : 3.1
                }
                fill={color}
                stroke={m.classification === 'brilliant' ? '#ecfeff' : '#09090b'}
                strokeWidth="1.2"
              />
            );
          })}

          {/* Hovered point highlight */}
          {hoveredPoint && (
            <circle
              cx={hoveredPoint.x}
              cy={hoveredPoint.y}
              r="3.6"
              fill="#f4f4f5"
              stroke="#09090b"
              strokeWidth="1.2"
            />
          )}

          {/* Active ply dot */}
          {currentPoint && (
            <circle
              cx={currentPoint.x}
              cy={currentPoint.y}
              r="3.8"
              fill="#10b981"
              stroke="#09090b"
              strokeWidth="1.3"
            />
          )}
        </svg>

        {/* Interactive Hover Tooltip */}
        {hoveredPoint && (
          <div
            style={{ left: `${tooltipLeftPct}%` }}
            className="pointer-events-none absolute -top-8 z-20 -translate-x-1/2 whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-900/95 px-2 py-1 font-mono text-[10px] shadow-lg"
          >
            <span className="text-zinc-200">
              {hoveredMove
                ? `${hoveredMove.moveNumber}${hoveredMove.color === 'w' ? '.' : '...'} ${hoveredMove.san}`
                : 'Início'}
            </span>
            <span className="mx-1.5 text-zinc-600">·</span>
            <span className="font-semibold text-zinc-100">
              {formatEvalScore(hoveredPoint.pos)}
            </span>
            {hoveredMove && (
              <>
                <span className="mx-1.5 text-zinc-600">·</span>
                <span
                  className={
                    CLASSIFICATION_DOT_COLOR[hoveredMove.classification]
                  }
                >
                  {CLASSIFICATION_TEXT[hoveredMove.classification]}
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
