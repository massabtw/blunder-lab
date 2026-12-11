'use client';

import React, { useEffect, useRef } from 'react';
import type {
  AnalyzedMove,
  MoveClassification,
  ParsedMove,
} from '@/lib/chess/types';

interface MoveListProps {
  moves: ParsedMove[];
  analyzedMoves?: AnalyzedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

const BADGE_MAP: Record<
  MoveClassification,
  { symbol: string; className: string }
> = {
  best: { symbol: '★', className: 'text-emerald-400' },
  good: { symbol: '', className: 'text-zinc-500' },
  inaccuracy: { symbol: '?!', className: 'text-sky-400' },
  mistake: { symbol: '?', className: 'text-amber-400' },
  blunder: { symbol: '??', className: 'text-red-400' },
};

export function MoveList({
  moves,
  analyzedMoves,
  currentPly,
  onSelectPly,
}: MoveListProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [currentPly]);

  const analyzedByPly = new Map<number, AnalyzedMove>();
  if (analyzedMoves) {
    for (const am of analyzedMoves) {
      analyzedByPly.set(am.ply, am);
    }
  }

  const pairs: Array<{
    moveNumber: number;
    white?: ParsedMove;
    black?: ParsedMove;
  }> = [];

  for (let i = 0; i < moves.length; i += 2) {
    pairs.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: moves[i],
      black: moves[i + 1],
    });
  }

  const renderMoveButton = (move: ParsedMove) => {
    const isActive = currentPly === move.ply;
    const analyzed = analyzedByPly.get(move.ply);
    const badge = analyzed ? BADGE_MAP[analyzed.classification] : null;

    return (
      <button
        key={move.ply}
        ref={isActive ? activeRef : undefined}
        type="button"
        onClick={() => onSelectPly(move.ply)}
        className={`flex w-full items-center justify-between rounded-sm px-2 py-1 text-left font-mono text-xs tabular-nums transition ${
          isActive
            ? 'bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-500/40'
            : 'text-zinc-200 hover:bg-zinc-900'
        }`}
      >
        <span>{move.san}</span>
        {badge && badge.symbol && (
          <span className={`ml-1.5 text-[11px] font-semibold ${badge.className}`}>
            {badge.symbol}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto px-2 py-2">
      <div className="space-y-0.5">
        {pairs.map((pair) => (
          <div
            key={pair.moveNumber}
            className="grid grid-cols-[36px_1fr_1fr] items-center gap-1"
          >
            <span className="px-1 font-mono text-[11px] tabular-nums text-zinc-500">
              {pair.moveNumber}.
            </span>
            <div>{pair.white ? renderMoveButton(pair.white) : null}</div>
            <div>{pair.black ? renderMoveButton(pair.black) : null}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
