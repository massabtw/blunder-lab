'use client';

import React, { useMemo } from 'react';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Swords,
  Trash2,
} from 'lucide-react';
import type { GamePhase, TacticalTheme } from '@/lib/chess/types';
import {
  aggregateHistory,
  type AnalyzedGameRecord,
} from '@/lib/insights/historyStore';

interface RaioXDashboardProps {
  records: AnalyzedGameRecord[];
  hasCurrentAnalysis: boolean;
  currentGameThemeSet: Set<TacticalTheme>;
  onClearHistory: () => void;
  onGoToReview: () => void;
  onStudyOpening: (openingName: string, eco?: string) => void;
  onTrainTheme: (theme?: TacticalTheme) => void;
}

const PHASE_LABELS: Record<GamePhase, string> = {
  opening: 'Abertura',
  middlegame: 'Meio-jogo',
  endgame: 'Final',
};

function PhaseRadarSvg({
  opening,
  middlegame,
  endgame,
}: {
  opening: number | null;
  middlegame: number | null;
  endgame: number | null;
}) {
  const cx = 110;
  const cy = 104;
  const maxR = 72;

  // 3 vertices: top (opening), bottom-right (middlegame), bottom-left (endgame)
  const angles = [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6];
  const values = [opening ?? 0, middlegame ?? 0, endgame ?? 0];
  const labels = [
    { name: 'Abertura', val: opening, x: cx, y: 16, anchor: 'middle' as const },
    {
      name: 'Meio-jogo',
      val: middlegame,
      x: cx + maxR * Math.cos(angles[1]) + 8,
      y: cy + maxR * Math.sin(angles[1]) + 14,
      anchor: 'start' as const,
    },
    {
      name: 'Final',
      val: endgame,
      x: cx + maxR * Math.cos(angles[2]) - 8,
      y: cy + maxR * Math.sin(angles[2]) + 14,
      anchor: 'end' as const,
    },
  ];

  const rings = [0.25, 0.5, 0.75, 1];
  const dataPoints = values.map((v, idx) => {
    const ratio = Math.max(0.06, Math.min(1, v / 100));
    return {
      x: cx + maxR * ratio * Math.cos(angles[idx]),
      y: cy + maxR * ratio * Math.sin(angles[idx]),
    };
  });

  const dataPath = `${dataPoints
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')} Z`;

  return (
    <svg
      viewBox="0 0 220 190"
      className="h-44 w-full max-w-[230px]"
      role="img"
      aria-label="Radar de precisão por fase"
    >
      {rings.map((ring) => {
        const pts = angles
          .map((a) => {
            const x = cx + maxR * ring * Math.cos(a);
            const y = cy + maxR * ring * Math.sin(a);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polygon
            key={ring}
            points={pts}
            fill="none"
            stroke="#27272a"
            strokeWidth="1"
          />
        );
      })}

      {angles.map((a, idx) => (
        <line
          key={idx}
          x1={cx}
          y1={cy}
          x2={cx + maxR * Math.cos(a)}
          y2={cy + maxR * Math.sin(a)}
          stroke="#27272a"
          strokeWidth="1"
        />
      ))}

      <path
        d={dataPath}
        fill="rgba(16, 185, 129, 0.18)"
        stroke="#10b981"
        strokeWidth="1.8"
      />

      {dataPoints.map((p, idx) => (
        <circle
          key={idx}
          cx={p.x}
          cy={p.y}
          r="3.2"
          fill="#10b981"
          stroke="#09090b"
          strokeWidth="1.2"
        />
      ))}

      {labels.map((lbl) => (
        <text
          key={lbl.name}
          x={lbl.x}
          y={lbl.y}
          textAnchor={lbl.anchor}
          fontSize="10"
          fill="#a1a1aa"
          className="font-mono"
        >
          {lbl.name}
        </text>
      ))}
    </svg>
  );
}

export function RaioXDashboard({
  records,
  hasCurrentAnalysis,
  currentGameThemeSet,
  onClearHistory,
  onGoToReview,
  onStudyOpening,
  onTrainTheme,
}: RaioXDashboardProps) {
  const stats = useMemo(() => aggregateHistory(records), [records]);
  const maxThemeCount = stats.themeRanking[0]?.count ?? 1;

  if (records.length === 0) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-[#09090b] px-6 py-12 text-center">
        <div className="max-w-md rounded-lg border border-zinc-800 bg-[#0b0b0f] p-6">
          <div className="mx-auto mb-3 inline-flex h-10 w-10 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950 text-emerald-400">
            <Activity className="h-5 w-5" />
          </div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Seu Raio-X ainda está vazio
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            Analise uma ou mais partidas na aba{' '}
            <span className="font-medium text-zinc-200">Revisão</span> para
            construir automaticamente seu histórico de precisão por fase, ranking
            de temas táticos e desempenho por abertura.
          </p>
          <button
            type="button"
            onClick={onGoToReview}
            className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
          >
            Ir para Revisão
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 overflow-y-auto bg-[#09090b]">
      <div className="mx-auto max-w-6xl space-y-6 px-6 py-6">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-zinc-100">
              Meu Raio-X de Desempenho
            </h1>
            <p className="mt-0.5 text-xs text-zinc-400">
              Diagnóstico acumulado das suas partidas analisadas no navegador
            </p>
          </div>
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Limpar histórico
          </button>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-[#0b0b0f] md:grid-cols-4 md:divide-x md:divide-y-0">
          <div className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Partidas analisadas
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
              {stats.totalGames}
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Precisão média
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-400">
              {stats.avgAccuracy.toFixed(1)}%
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Blunders · Mistakes
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
              <span className="text-red-400">{stats.totalBlunders}</span>
              <span className="mx-1.5 text-zinc-600">/</span>
              <span className="text-amber-400">{stats.totalMistakes}</span>
            </div>
          </div>

          <div className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Fase mais crítica
            </div>
            <div className="mt-1 font-mono text-xl font-semibold text-amber-300">
              {stats.weakestPhase ? PHASE_LABELS[stats.weakestPhase] : '—'}
            </div>
          </div>
        </div>

        {/* Radar + Tactical Themes Grid */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Phase Accuracy Card */}
          <section className="rounded-lg border border-zinc-800 bg-[#0b0b0f] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Precisão por Fase da Partida
              </h2>
              {stats.weakestPhase && (
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                  Foco: {PHASE_LABELS[stats.weakestPhase]}
                </span>
              )}
            </div>

            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <PhaseRadarSvg
                opening={stats.phaseAverages.opening}
                middlegame={stats.phaseAverages.middlegame}
                endgame={stats.phaseAverages.endgame}
              />

              <div className="w-full flex-1 space-y-3">
                {(['opening', 'middlegame', 'endgame'] as const).map(
                  (phase) => {
                    const value = stats.phaseAverages[phase];
                    const isWeakest = stats.weakestPhase === phase;
                    return (
                      <div key={phase} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span
                            className={
                              isWeakest
                                ? 'font-medium text-amber-300'
                                : 'text-zinc-300'
                            }
                          >
                            {PHASE_LABELS[phase]}
                          </span>
                          <span className="font-mono tabular-nums text-zinc-200">
                            {value !== null ? `${value.toFixed(1)}%` : '—'}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isWeakest ? 'bg-amber-400' : 'bg-emerald-400'
                            }`}
                            style={{
                              width: `${value !== null ? Math.max(4, value) : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            </div>
          </section>

          {/* Tactical Themes Ranking */}
          <section className="rounded-lg border border-zinc-800 bg-[#0b0b0f] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Temas Táticos que Mais Custam Pontos
              </h2>
              {hasCurrentAnalysis && stats.themeRanking.length > 0 && (
                <button
                  type="button"
                  onClick={() => onTrainTheme()}
                  className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <Swords className="h-3 w-3" />
                  Treinar erros
                </button>
              )}
            </div>

            {stats.themeRanking.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-xs text-zinc-500">
                Nenhum tema de erro recorrente registrado ainda.
              </div>
            ) : (
              <div className="space-y-2.5">
                {stats.themeRanking.slice(0, 6).map(({ theme, count }) => {
                  const widthPct = Math.max(10, (count / maxThemeCount) * 100);
                  const canTrainCurrent =
                    hasCurrentAnalysis && currentGameThemeSet.has(theme);
                  return (
                    <div key={theme} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-zinc-200">{theme}</span>
                        <div className="flex items-center gap-2">
                          {canTrainCurrent && (
                            <button
                              type="button"
                              onClick={() => onTrainTheme(theme)}
                              className="text-[10px] font-medium text-emerald-400 hover:underline"
                            >
                              Treinar na partida
                            </button>
                          )}
                          <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                            {count}x
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                        <div
                          className="h-full rounded-full bg-red-400/80"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Openings Breakdown */}
        <section className="rounded-lg border border-zinc-800 bg-[#0b0b0f]">
          <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Desempenho por Abertura
            </h2>
            <span className="font-mono text-[11px] text-zinc-500">
              {stats.openingStats.length} abertura(s)
            </span>
          </div>

          <div className="divide-y divide-zinc-800/80">
            {stats.openingStats.map((op) => (
              <div
                key={op.opening}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-zinc-200">
                      {op.opening}
                    </span>
                    {op.eco && (
                      <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                        {op.eco}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-zinc-500">
                    {op.games} partida(s) · {op.blunders}?? · {op.mistakes}?
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                    {op.avgAccuracy.toFixed(1)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => onStudyOpening(op.opening, op.eco)}
                    className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-emerald-300 transition hover:border-emerald-500/40 hover:bg-emerald-500/10"
                  >
                    <BookOpen className="h-3 w-3" />
                    Estudar no FCO →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Recent History */}
        <section className="rounded-lg border border-zinc-800 bg-[#0b0b0f]">
          <div className="border-b border-zinc-800 px-5 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Histórico Recente de Análises
            </h2>
          </div>
          <div className="divide-y divide-zinc-800/70">
            {records.slice(0, 10).map((rec) => (
              <div
                key={rec.gameId}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-600 ${
                      rec.playerSide === 'w' ? 'bg-zinc-100' : 'bg-zinc-900'
                    }`}
                    title={rec.playerSide === 'w' ? 'Brancas' : 'Pretas'}
                  />
                  <span className="truncate font-medium text-zinc-200">
                    vs {rec.opponentName}
                  </span>
                  <span className="hidden truncate text-zinc-500 sm:inline">
                    · {rec.opening}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                  <span className="text-zinc-400">
                    {rec.blunders}?? / {rec.mistakes}?
                  </span>
                  <span className="font-semibold text-emerald-400">
                    {rec.overallAccuracy.toFixed(1)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
