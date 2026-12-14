'use client';

import React, { useEffect, useRef } from 'react';
import { BookOpen } from 'lucide-react';
import { shouldShowBestStar } from '@/lib/chess/accuracy';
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
  brilliant: { symbol: '!!', className: 'text-cyan-400 font-bold' },
  great: { symbol: '!', className: 'text-blue-400 font-bold' },
  book: { symbol: 'L', className: 'text-amber-500/90' },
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
    const effectiveClassification =
      analyzed &&
      analyzed.classification === 'best' &&
      !shouldShowBestStar(analyzed)
        ? 'good'
        : analyzed?.classification;
    const badge = effectiveClassification
      ? BADGE_MAP[effectiveClassification]
      : null;
    const tooltipParts: string[] = [];
    if (analyzed?.isBookDeviation) {
      tooltipParts.push('Saída da abertura / desvio da teoria');
    }
    if (analyzed?.themes && analyzed.themes.length > 0) {
      tooltipParts.push(analyzed.themes.join(' · '));
    }

    return (
      <button
        key={move.ply}
        ref={isActive ? activeRef : undefined}
        type="button"
        onClick={() => onSelectPly(move.ply)}
        title={tooltipParts.length > 0 ? tooltipParts.join(' — ') : undefined}
        className={`relative flex w-full items-center justify-between rounded px-2 py-1 text-left font-mono text-xs tabular-nums transition ${
          isActive
            ? 'bg-emerald-500/12 text-emerald-200'
            : 'text-zinc-200 hover:bg-zinc-900/90'
        }`}
      >
        {isActive && (
          <span className="absolute inset-y-1 left-0 w-[2px] rounded-r bg-emerald-400" />
        )}
        <span className={`inline-flex items-center gap-1 ${isActive ? 'pl-1 font-semibold' : ''}`}>
          <span>{move.san}</span>
          {analyzed?.isBookDeviation && (
            <span
              aria-label="Desvio da abertura"
              className="h-1.5 w-1.5 rounded-full bg-amber-400/80"
            />
          )}
        </span>
        {badge && badge.symbol && (
          <span
            title={effectiveClassification === 'book' ? 'Lance de livro' : undefined}
            className={`ml-1.5 inline-flex min-w-[16px] items-center justify-end text-[11px] font-bold ${badge.className}`}
          >
            {effectiveClassification === 'book' ? (
              <BookOpen className="h-3 w-3" />
            ) : (
              badge.symbol
            )}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex min-h-[220px] flex-1 flex-col overflow-hidden">
      {/* Rigid 3-col column header */}
      <div className="grid grid-cols-[40px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1 border-b border-zinc-800/80 bg-zinc-950/60 px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        <span>#</span>
        <span>Brancas</span>
        <span>Pretas</span>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-1.5">
        <div className="space-y-0.5">
          {pairs.map((pair) => (
            <div
              key={pair.moveNumber}
              className="grid grid-cols-[40px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1 rounded hover:bg-zinc-950/50"
            >
              <span className="px-1.5 font-mono text-[11px] tabular-nums text-zinc-500">
                {pair.moveNumber}.
              </span>
              <div className="min-w-0">
                {pair.white ? renderMoveButton(pair.white) : null}
              </div>
              <div className="min-w-0">
                {pair.black ? renderMoveButton(pair.black) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
