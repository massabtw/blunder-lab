'use client';

import React from 'react';
import { BookOpen } from 'lucide-react';
import type { GameAnalysis, ParsedGame, SideSummary } from '@/lib/chess/types';

interface AccuracySummaryProps {
  parsedGame: ParsedGame;
  analysis: GameAnalysis | null;
}

function PlayerAccuracyCard({
  name,
  side,
  summary,
  showBrilliant,
  showGreat,
}: {
  name: string;
  side: 'w' | 'b';
  summary: SideSummary | null;
  showBrilliant: boolean;
  showGreat: boolean;
}) {
  const accuracy = summary ? summary.accuracy : 0;
  const barColor =
    accuracy >= 90
      ? 'bg-emerald-400'
      : accuracy >= 75
        ? 'bg-sky-400'
        : accuracy >= 60
          ? 'bg-amber-400'
          : 'bg-red-400';

  return (
    <div className="px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-600 ${
              side === 'w' ? 'bg-zinc-100' : 'bg-zinc-900'
            }`}
          />
          <span className="truncate text-xs font-medium text-zinc-200">
            {name}
          </span>
        </div>
        <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
          {summary ? `${summary.accuracy.toFixed(1)}%` : '—'}
        </span>
      </div>

      {/* Subtle progress bar */}
      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-900">
        <div
          className={`h-full rounded-full transition-all duration-500 ease-out ${
            summary ? barColor : 'bg-zinc-800'
          }`}
          style={{ width: `${summary ? Math.max(4, accuracy) : 0}%` }}
        />
      </div>

      {/* Optional Brilliant / Great badges when present in the game */}
      {(showBrilliant || showGreat) && (
        <div className="mt-2 flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
          {showBrilliant && (
            <span
              title="Lances brilhantes (!!)"
              className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-cyan-400/35 bg-cyan-400/10 py-0.5 text-cyan-300 shadow-[0_0_12px_-4px_rgba(34,211,238,0.45)]"
            >
              <span className="font-bold">!!</span>
              <span>{summary ? (summary.brilliant ?? 0) : 0}</span>
            </span>
          )}
          {showGreat && (
            <span
              title="Lances excelentes / únicos (!)"
              className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-blue-400/30 bg-blue-400/10 py-0.5 text-blue-300"
            >
              <span className="font-bold">!</span>
              <span>{summary ? (summary.great ?? 0) : 0}</span>
            </span>
          )}
        </div>
      )}

      {/* Classification pills */}
      <div className="mt-2 grid grid-cols-5 gap-1 font-mono text-[10px] tabular-nums">
        <span
          title="Lances de livro"
          className="flex items-center justify-center gap-0.5 rounded border border-amber-700/35 bg-amber-950/30 py-0.5 text-amber-400/90"
        >
          <BookOpen className="h-2.5 w-2.5" />
          <span>{summary ? (summary.book ?? 0) : 0}</span>
        </span>
        <span
          title="Melhores lances"
          className="flex items-center justify-center gap-0.5 rounded border border-emerald-500/20 bg-emerald-500/5 py-0.5 text-emerald-400"
        >
          <span>★</span>
          <span>{summary ? summary.best : 0}</span>
        </span>
        <span
          title="Imprecisões"
          className="flex items-center justify-center gap-0.5 rounded border border-sky-500/20 bg-sky-500/5 py-0.5 text-sky-400"
        >
          <span>{summary ? summary.inaccuracy : 0}</span>
          <span className="opacity-75">?!</span>
        </span>
        <span
          title="Erros"
          className="flex items-center justify-center gap-0.5 rounded border border-amber-500/20 bg-amber-500/5 py-0.5 text-amber-400"
        >
          <span>{summary ? summary.mistake : 0}</span>
          <span className="opacity-75">?</span>
        </span>
        <span
          title="Blunders"
          className="flex items-center justify-center gap-0.5 rounded border border-red-500/20 bg-red-500/5 py-0.5 text-red-400"
        >
          <span>{summary ? summary.blunder : 0}</span>
          <span className="opacity-75">??</span>
        </span>
      </div>

      {/* Phase accuracy breakdown */}
      <div className="mt-2 grid grid-cols-3 gap-1 border-t border-zinc-800/70 pt-2 font-mono text-[10px] tabular-nums">
        <div
          title="Precisão na Abertura"
          className="flex items-center justify-between rounded bg-zinc-950/70 px-1.5 py-0.5"
        >
          <span className="text-[9px] uppercase tracking-wider text-zinc-500">
            Ab
          </span>
          <span className="font-medium text-zinc-300">
            {summary?.phaseAccuracy.opening != null
              ? `${summary.phaseAccuracy.opening.toFixed(0)}%`
              : '—'}
          </span>
        </div>
        <div
          title="Precisão no Meio-jogo"
          className="flex items-center justify-between rounded bg-zinc-950/70 px-1.5 py-0.5"
        >
          <span className="text-[9px] uppercase tracking-wider text-zinc-500">
            MJ
          </span>
          <span className="font-medium text-zinc-300">
            {summary?.phaseAccuracy.middlegame != null
              ? `${summary.phaseAccuracy.middlegame.toFixed(0)}%`
              : '—'}
          </span>
        </div>
        <div
          title="Precisão no Final"
          className="flex items-center justify-between rounded bg-zinc-950/70 px-1.5 py-0.5"
        >
          <span className="text-[9px] uppercase tracking-wider text-zinc-500">
            Fin
          </span>
          <span className="font-medium text-zinc-300">
            {summary?.phaseAccuracy.endgame != null
              ? `${summary.phaseAccuracy.endgame.toFixed(0)}%`
              : '—'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function AccuracySummary({
  parsedGame,
  analysis,
}: AccuracySummaryProps) {
  const showBrilliant =
    (analysis?.whiteSummary.brilliant ?? 0) > 0 ||
    (analysis?.blackSummary.brilliant ?? 0) > 0;
  const showGreat =
    (analysis?.whiteSummary.great ?? 0) > 0 ||
    (analysis?.blackSummary.great ?? 0) > 0;

  return (
    <div className="grid grid-cols-2 divide-x divide-zinc-800 border-b border-zinc-800 bg-[#09090b]">
      <PlayerAccuracyCard
        name={parsedGame.headers.white}
        side="w"
        summary={analysis?.whiteSummary ?? null}
        showBrilliant={showBrilliant}
        showGreat={showGreat}
      />
      <PlayerAccuracyCard
        name={parsedGame.headers.black}
        side="b"
        summary={analysis?.blackSummary ?? null}
        showBrilliant={showBrilliant}
        showGreat={showGreat}
      />
    </div>
  );
}
