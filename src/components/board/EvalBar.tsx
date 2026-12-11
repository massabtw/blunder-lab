'use client';

import React from 'react';
import { evalToWinProbWhite, formatEvalScore } from '@/lib/chess/accuracy';
import type { ColorSide, EngineEval } from '@/lib/chess/types';

interface EvalBarProps {
  evaluation: Pick<EngineEval, 'cp' | 'mate'> | null;
  orientation: ColorSide;
}

export function EvalBar({ evaluation, orientation }: EvalBarProps) {
  const whitePct = evaluation ? evalToWinProbWhite(evaluation) : 50;
  const label = evaluation ? formatEvalScore(evaluation) : '0.0';
  const whiteIsWinning = whitePct >= 50;
  const whiteHeight = `${Math.max(4, Math.min(96, whitePct)).toFixed(1)}%`;

  const labelAtBottom =
    (orientation === 'w' && whiteIsWinning) ||
    (orientation === 'b' && !whiteIsWinning);

  return (
    <div
      className="relative flex h-full w-6 shrink-0 select-none flex-col overflow-hidden rounded-md border border-zinc-800 bg-zinc-900 shadow-inner"
      title={`Avaliação do motor: ${label}`}
      aria-label={`Barra de avaliação ${label}`}
    >
      {orientation === 'w' ? (
        <>
          <div className="flex-1 bg-zinc-900 transition-all duration-300 ease-out" />
          <div
            className="w-full bg-zinc-100 transition-all duration-300 ease-out"
            style={{ height: whiteHeight }}
          />
        </>
      ) : (
        <>
          <div
            className="w-full bg-zinc-100 transition-all duration-300 ease-out"
            style={{ height: whiteHeight }}
          />
          <div className="flex-1 bg-zinc-900 transition-all duration-300 ease-out" />
        </>
      )}

      {/* Center equality marker */}
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[1.5px] bg-zinc-500/50" />

      <span
        className={`pointer-events-none absolute inset-x-0 text-center font-mono text-[9px] font-bold leading-none tracking-tighter tabular-nums ${
          labelAtBottom ? 'bottom-1.5' : 'top-1.5'
        } ${whiteIsWinning ? 'text-zinc-950' : 'text-zinc-100'}`}
      >
        {label}
      </span>
    </div>
  );
}
