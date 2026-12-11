'use client';

import React from 'react';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FlipVertical2,
  Pause,
  Play,
} from 'lucide-react';

interface PlaybackDockProps {
  currentPly: number;
  totalPlies: number;
  isExploring: boolean;
  isAutoPlaying: boolean;
  onFirst: () => void;
  onPrev: () => void;
  onToggleAutoPlay: () => void;
  onNext: () => void;
  onLast: () => void;
  onFlip: () => void;
}

export function PlaybackDock({
  currentPly,
  totalPlies,
  isExploring,
  isAutoPlaying,
  onFirst,
  onPrev,
  onToggleAutoPlay,
  onNext,
  onLast,
  onFlip,
}: PlaybackDockProps) {
  const atStart = currentPly === 0 && !isExploring;
  const atEnd = currentPly >= totalPlies && !isExploring;

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/90 px-2.5 py-1.5">
      <div className="font-mono text-[11px] tabular-nums text-zinc-400">
        Lance <span className="font-semibold text-zinc-200">{currentPly}</span>{' '}
        <span className="text-zinc-600">/</span> {totalPlies}
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onFirst}
          disabled={atStart}
          title="Início (Home)"
          aria-label="Ir para o início"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-300 transition hover:bg-zinc-900 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <ChevronFirst className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onPrev}
          disabled={atStart}
          title="Lance anterior (←)"
          aria-label="Lance anterior"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-300 transition hover:bg-zinc-900 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleAutoPlay}
          disabled={totalPlies === 0}
          title={isAutoPlaying ? 'Pausar replay' : 'Auto-replay (700ms)'}
          aria-label={isAutoPlaying ? 'Pausar replay' : 'Reproduzir partida'}
          className={`inline-flex h-8 w-9 items-center justify-center rounded-md border transition ${
            isAutoPlaying
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-zinc-700 hover:text-white'
          } disabled:cursor-not-allowed disabled:opacity-30`}
        >
          {isAutoPlaying ? (
            <Pause className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Play className="h-3.5 w-3.5 fill-current" />
          )}
        </button>

        <button
          type="button"
          onClick={onNext}
          disabled={atEnd}
          title="Próximo lance (→)"
          aria-label="Próximo lance"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-300 transition hover:bg-zinc-900 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <ChevronRight className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onLast}
          disabled={atEnd}
          title="Final (End)"
          aria-label="Ir para o final"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-300 transition hover:bg-zinc-900 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <ChevronLast className="h-4 w-4" />
        </button>
      </div>

      <button
        type="button"
        onClick={onFlip}
        title="Inverter tabuleiro (F)"
        aria-label="Inverter tabuleiro"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/70 px-2.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
      >
        <FlipVertical2 className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Inverter</span>
      </button>
    </div>
  );
}
