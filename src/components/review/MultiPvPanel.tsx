'use client';

import React from 'react';
import { Cpu, Loader2 } from 'lucide-react';
import { formatEvalScore } from '@/lib/chess/accuracy';
import type { MultiPvLine } from '@/lib/engine/stockfishClient';

interface MultiPvPanelProps {
  enabled: boolean;
  forcedOn: boolean;
  isLoading: boolean;
  depth: number;
  lines: MultiPvLine[];
  disabledReason?: string | null;
  onToggle: () => void;
  onPlayCandidateMove: (uci: string) => void;
}

const RANK_DOT_COLORS: Record<1 | 2 | 3, string> = {
  1: 'bg-emerald-400',
  2: 'bg-sky-400',
  3: 'bg-zinc-400',
};

export function MultiPvPanel({
  enabled,
  forcedOn,
  isLoading,
  depth,
  lines,
  disabledReason,
  onToggle,
  onPlayCandidateMove,
}: MultiPvPanelProps) {
  return (
    <div className="border-b border-zinc-800 bg-[#0b0b0f] px-4 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
          <Cpu className="h-3.5 w-3.5 text-emerald-400" />
          <span>Linhas do Motor (Top 3)</span>
          {enabled && depth > 0 && (
            <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-400">
              D{depth}
            </span>
          )}
          {enabled && isLoading && (
            <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
          )}
        </div>

        <button
          type="button"
          onClick={onToggle}
          disabled={forcedOn}
          title={
            forcedOn
              ? 'Ativo automaticamente no Modo Exploração Livre'
              : enabled
                ? 'Ocultar Top 3 linhas do motor'
                : 'Ativar Top 3 linhas candidatas ao vivo'
          }
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition ${
            enabled
              ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          } ${forcedOn ? 'cursor-default opacity-90' : ''}`}
        >
          <span>{enabled ? (forcedOn ? 'Livre · ON' : 'ON') : 'OFF'}</span>
        </button>
      </div>

      {enabled && (
        <div className="mt-2 space-y-1">
          {disabledReason ? (
            <p className="font-mono text-[11px] text-zinc-500">
              {disabledReason}
            </p>
          ) : lines.length === 0 ? (
            <p className="font-mono text-[11px] text-zinc-500">
              {isLoading
                ? 'Calculando top 3 candidatas...'
                : 'Posição terminal ou sem lances legais.'}
            </p>
          ) : (
            lines.map((line) => {
              const scoreText = formatEvalScore({
                cp: line.cp,
                mate: line.mate,
              });
              const isWhiteAdv =
                (line.mate !== null && line.mate > 0) ||
                (line.cp !== null && line.cp >= 0);

              return (
                <div
                  key={line.rank}
                  className="flex items-center gap-2 rounded border border-zinc-800/70 bg-zinc-950/80 px-2 py-1 text-xs"
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${RANK_DOT_COLORS[line.rank]}`}
                  />
                  <span
                    className={`w-11 shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                      isWhiteAdv ? 'text-zinc-100' : 'text-zinc-400'
                    }`}
                  >
                    {scoreText}
                  </span>

                  <button
                    type="button"
                    onClick={() => onPlayCandidateMove(line.bestMoveUci)}
                    title="Testar este lance no Modo Exploração Livre"
                    className="shrink-0 rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/20 hover:text-emerald-200"
                  >
                    {line.bestMoveSan || line.bestMoveUci}
                  </button>

                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-500">
                    {line.pvSan.slice(1, 5).join(' ')}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
