'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  FileText,
  Flame,
  Layers,
  Loader2,
  Search,
  Timer,
  X,
  Zap,
} from 'lucide-react';
import type { NormalizedGame } from '@/lib/chess/types';
import type { BatchProgress } from '@/lib/engine/batchAnalyzer';
import {
  hashPgn,
  type CachedAnalysisEntry,
} from '@/lib/storage/analysisCache';

export type ImportTab = 'demo' | 'chesscom' | 'lichess' | 'pgn';

interface GamesSidebarProps {
  activeTab: ImportTab;
  onTabChange: (tab: ImportTab) => void;
  games: NormalizedGame[];
  selectedGameId: string;
  onSelectGame: (game: NormalizedGame) => void;
  onImportRemote: (
    platform: 'chesscom' | 'lichess',
    username: string
  ) => Promise<void>;
  onLoadPgn: (pgn: string) => void;
  isFetchingGames: boolean;
  fetchError: string | null;
  searchedUsername: string | null;
  cachedByPgnHash?: Map<string, CachedAnalysisEntry>;
  batchProgress?: BatchProgress | null;
  onStartBatch?: (gamesToAnalyze: NormalizedGame[], depth: 10 | 12) => void;
  onCancelBatch?: () => void;
}

const SOURCE_TABS: Array<{ id: ImportTab; label: string }> = [
  { id: 'demo', label: 'Demo' },
  { id: 'chesscom', label: 'Chess.com' },
  { id: 'lichess', label: 'Lichess' },
  { id: 'pgn', label: 'PGN' },
];

function parseTimeControlInfo(tc?: string): {
  label: string;
  category: 'bullet' | 'blitz' | 'rapid' | 'other';
} {
  if (!tc) return { label: 'Padrão', category: 'other' };
  const lower = tc.toLowerCase();
  if (lower === 'bullet' || lower === 'ultrabullet') {
    return { label: 'Bullet', category: 'bullet' };
  }
  if (lower === 'blitz') return { label: 'Blitz', category: 'blitz' };
  if (lower === 'rapid' || lower === 'classical') {
    return { label: lower === 'classical' ? 'Clássico' : 'Rapid', category: 'rapid' };
  }

  const baseStr = tc.split('+')[0];
  const incStr = tc.split('+')[1];
  const baseSec = Number.parseInt(baseStr, 10);
  if (!Number.isFinite(baseSec)) {
    return { label: tc, category: 'other' };
  }
  const mins = Math.round(baseSec / 60);
  const label = incStr ? `${mins}+${incStr}` : `${mins}m`;
  if (baseSec < 180) return { label, category: 'bullet' };
  if (baseSec < 600) return { label, category: 'blitz' };
  return { label, category: 'rapid' };
}

function getResultBadge(
  game: NormalizedGame,
  searchedUsername: string | null
): { text: string; className: string } {
  if (game.result === '1/2-1/2') {
    return {
      text: 'D',
      className: 'border-zinc-700 bg-zinc-800/80 text-zinc-300',
    };
  }

  if (searchedUsername && (game.source === 'chesscom' || game.source === 'lichess')) {
    const lower = searchedUsername.trim().toLowerCase();
    const isWhite = game.white.toLowerCase() === lower;
    const isBlack = game.black.toLowerCase() === lower;
    if (isWhite || isBlack) {
      const won =
        (isWhite && game.result === '1-0') ||
        (isBlack && game.result === '0-1');
      if (won) {
        return {
          text: 'W',
          className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
        };
      }
      if (game.result === '1-0' || game.result === '0-1') {
        return {
          text: 'L',
          className: 'border-red-500/40 bg-red-500/15 text-red-300',
        };
      }
    }
  }

  if (game.result === '1-0') {
    return {
      text: '1-0',
      className: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
    };
  }
  if (game.result === '0-1') {
    return {
      text: '0-1',
      className: 'border-red-500/35 bg-red-500/10 text-red-300',
    };
  }
  return {
    text: '*',
    className: 'border-zinc-700 bg-zinc-900 text-zinc-400',
  };
}

export function GamesSidebar({
  activeTab,
  onTabChange,
  games,
  selectedGameId,
  onSelectGame,
  onImportRemote,
  onLoadPgn,
  isFetchingGames,
  fetchError,
  searchedUsername,
  cachedByPgnHash,
  batchProgress,
  onStartBatch,
  onCancelBatch,
}: GamesSidebarProps) {
  const [username, setUsername] = useState('');
  const [pgnInput, setPgnInput] = useState('');
  const [batchMenuOpen, setBatchMenuOpen] = useState(false);
  const [batchCount, setBatchCount] = useState<5 | 10>(5);
  const [batchDepth, setBatchDepth] = useState<10 | 12>(10);
  const batchPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!batchMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        batchPopoverRef.current &&
        !batchPopoverRef.current.contains(e.target as Node)
      ) {
        setBatchMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [batchMenuOpen]);

  const filteredGames = games.filter((g) => {
    if (activeTab === 'demo') return g.source === 'demo';
    if (activeTab === 'chesscom') return g.source === 'chesscom';
    if (activeTab === 'lichess') return g.source === 'lichess';
    return g.source === 'pgn';
  });

  async function handleRemoteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (activeTab !== 'chesscom' && activeTab !== 'lichess') return;
    if (!username.trim()) return;
    await onImportRemote(activeTab, username.trim());
  }

  function handlePgnSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pgnInput.trim()) return;
    onLoadPgn(pgnInput);
  }

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-zinc-800 bg-[#09090b] lg:h-full lg:w-[292px] lg:overflow-hidden lg:border-b-0 lg:border-r">
      {/* Source Segmented Control */}
      <div className="border-b border-zinc-800 p-3">
        <div
          className="grid grid-cols-4 rounded-md border border-zinc-800 bg-zinc-950 p-0.5"
          role="tablist"
          aria-label="Fonte de partidas"
        >
          {SOURCE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => onTabChange(tab.id)}
              className={`rounded px-1.5 py-1 text-[11px] font-medium transition ${
                activeTab === tab.id
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Username search */}
        {(activeTab === 'chesscom' || activeTab === 'lichess') && (
          <form onSubmit={handleRemoteSubmit} className="mt-2.5 flex gap-1.5">
            <input
              id="remote-username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={
                activeTab === 'chesscom'
                  ? 'Usuário Chess.com...'
                  : 'Usuário Lichess...'
              }
              aria-label="Nome de usuário"
              className="h-8 min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isFetchingGames || !username.trim()}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isFetchingGames ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>Buscar</span>
            </button>
          </form>
        )}

        {/* PGN Paste Form */}
        {activeTab === 'pgn' && (
          <form onSubmit={handlePgnSubmit} className="mt-2.5 space-y-2">
            <label
              htmlFor="pgn-paste-input"
              className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400"
            >
              <FileText className="h-3 w-3" />
              Colar PGN completo
            </label>
            <textarea
              id="pgn-paste-input"
              rows={4}
              value={pgnInput}
              onChange={(e) => setPgnInput(e.target.value)}
              placeholder='[White "Jogador A"] [Black "Jogador B"] 1. e4 e5 ...'
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!pgnInput.trim()}
              className="inline-flex h-8 w-full items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Carregar PGN
            </button>
          </form>
        )}

        {fetchError && (
          <div className="mt-2 rounded border border-red-900/60 bg-red-950/30 px-2.5 py-1.5 text-[11px] text-red-300">
            {fetchError}
          </div>
        )}
      </div>

      {/* Scrollable Games List Header + Batch Review Control */}
      <div className="relative flex items-center justify-between border-b border-zinc-800/80 px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        <div className="flex min-w-0 items-center gap-1.5">
          <span>Partidas ({filteredGames.length})</span>
          {searchedUsername &&
            (activeTab === 'chesscom' || activeTab === 'lichess') && (
              <span className="truncate font-mono text-zinc-400">
                · @{searchedUsername}
              </span>
            )}
        </div>

        {onStartBatch && filteredGames.length > 0 && !batchProgress && (
          <div ref={batchPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setBatchMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] font-medium normal-case tracking-normal text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-200"
            >
              <Layers className="h-3 w-3 text-emerald-400" />
              <span>Analisar em lote</span>
            </button>

            {batchMenuOpen && (
              <div className="absolute right-0 top-full z-30 mt-1.5 w-56 rounded-lg border border-zinc-800 bg-[#0c0c10] p-3 normal-case tracking-normal shadow-xl">
                <div className="mb-2 text-[11px] font-semibold text-zinc-200">
                  Análise em lote (Worker único)
                </div>

                <div className="space-y-2.5 text-[11px]">
                  <div>
                    <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Quantidade
                    </div>
                    <div className="grid grid-cols-2 gap-1 rounded border border-zinc-800 bg-zinc-950 p-0.5">
                      {([5, 10] as const).map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setBatchCount(cnt)}
                          className={`rounded py-1 font-mono text-[11px] font-medium transition ${
                            batchCount === cnt
                              ? 'bg-zinc-800 text-zinc-100'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {filteredGames.length >= cnt
                            ? `${cnt} partidas`
                            : `Até ${cnt} (${filteredGames.length})`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Profundidade
                    </div>
                    <div className="grid grid-cols-2 gap-1 rounded border border-zinc-800 bg-zinc-950 p-0.5">
                      {([10, 12] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setBatchDepth(d)}
                          className={`rounded py-1 font-mono text-[11px] font-medium transition ${
                            batchDepth === d
                              ? 'bg-zinc-800 text-zinc-100'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          D{d} {d === 10 ? '(Rápida)' : '(Precisa)'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const slice = filteredGames.slice(0, batchCount);
                      setBatchMenuOpen(false);
                      onStartBatch(slice, batchDepth);
                    }}
                    className="inline-flex h-7 w-full items-center justify-center rounded border border-emerald-500/40 bg-emerald-500/15 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                  >
                    Iniciar lote ({Math.min(batchCount, filteredGames.length)})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Active Batch Progress Strip */}
      {batchProgress && (
        <div className="border-b border-zinc-800 bg-zinc-950/90 px-3 py-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-mono font-semibold tabular-nums text-emerald-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              Analisando {batchProgress.currentGameIndex}/
              {batchProgress.totalGames} · {batchProgress.overallPct}%
            </span>
            {onCancelBatch && (
              <button
                type="button"
                onClick={onCancelBatch}
                className="inline-flex items-center gap-0.5 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 transition hover:border-red-500/40 hover:text-red-300"
              >
                <X className="h-3 w-3" />
                Cancelar
              </button>
            )}
          </div>
          <div className="mt-1 truncate text-[10px] text-zinc-400">
            {batchProgress.currentLabel}
          </div>
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-zinc-900">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all duration-300"
              style={{ width: `${Math.max(4, batchProgress.overallPct)}%` }}
            />
          </div>
        </div>
      )}

      <div className="max-h-56 flex-1 space-y-1.5 overflow-y-auto p-2 lg:max-h-none">
        {filteredGames.length === 0 ? (
          <div className="px-2 py-6 text-center text-xs text-zinc-500">
            {activeTab === 'chesscom' || activeTab === 'lichess'
              ? 'Busque um usuário acima para listar as 15 partidas mais recentes.'
              : 'Nenhuma partida carregada nesta aba.'}
          </div>
        ) : (
          filteredGames.map((game) => {
            const isSelected = game.id === selectedGameId;
            const badge = getResultBadge(game, searchedUsername);
            const tc = parseTimeControlInfo(game.timeControl);
            const cached = cachedByPgnHash?.get(hashPgn(game.pgn));
            const lowerUser = searchedUsername?.trim().toLowerCase();
            const displayAcc = cached
              ? lowerUser && game.black.toLowerCase() === lowerUser
                ? cached.blackAccuracy
                : cached.playerSide === 'b'
                  ? cached.blackAccuracy
                  : cached.whiteAccuracy
              : null;

            return (
              <button
                key={game.id}
                type="button"
                onClick={() => onSelectGame(game)}
                className={`group relative w-full rounded-md border p-2.5 text-left transition ${
                  isSelected
                    ? 'border-emerald-500/50 bg-zinc-900/90'
                    : 'border-zinc-800/80 bg-zinc-950/70 hover:border-zinc-700 hover:bg-zinc-900/50'
                }`}
              >
                {isSelected && (
                  <span className="absolute inset-y-2 left-0 w-[2px] rounded-r bg-emerald-400" />
                )}

                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-1 text-xs">
                      <span className="truncate font-medium text-zinc-100">
                        {game.white}
                      </span>
                      {game.whiteElo && (
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
                          {game.whiteElo}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-xs">
                      <span className="truncate text-zinc-400">
                        {game.black}
                      </span>
                      {game.blackElo && (
                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
                          {game.blackElo}
                        </span>
                      )}
                    </div>
                  </div>

                  <span
                    className={`mt-0.5 inline-flex h-5 min-w-[24px] shrink-0 items-center justify-center rounded border px-1 font-mono text-[10px] font-semibold tabular-nums ${badge.className}`}
                  >
                    {badge.text}
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                  <span className="truncate">
                    {game.eco ? `${game.eco} · ` : ''}
                    {game.opening ?? 'Partida Padrão'}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    {cached && displayAcc !== null && (
                      <span
                        title={`Análise salva em cache (D${cached.depth})`}
                        className="inline-flex items-center gap-1 font-mono tabular-nums text-emerald-400"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        <span>{displayAcc.toFixed(0)}%</span>
                      </span>
                    )}
                    <span className="inline-flex shrink-0 items-center gap-1 font-mono tabular-nums text-zinc-400">
                      {tc.category === 'bullet' && (
                        <Flame className="h-3 w-3 text-amber-400" />
                      )}
                      {tc.category === 'blitz' && (
                        <Zap className="h-3 w-3 text-yellow-400" />
                      )}
                      {tc.category === 'rapid' && (
                        <Timer className="h-3 w-3 text-emerald-400" />
                      )}
                      {tc.category === 'other' && (
                        <Clock className="h-3 w-3 text-zinc-500" />
                      )}
                      {tc.label}
                    </span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
