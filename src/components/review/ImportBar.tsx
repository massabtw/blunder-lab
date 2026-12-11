'use client';

import React, { useState } from 'react';
import {
  Activity,
  ChevronDown,
  FileText,
  Loader2,
  Play,
  Search,
  Square,
  Swords,
} from 'lucide-react';
import type { GameSource, NormalizedGame } from '@/lib/chess/types';

export type ImportTab = 'demo' | 'chesscom' | 'lichess' | 'pgn';

interface ImportBarProps {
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
  depth: number;
  onDepthChange: (depth: number) => void;
  isAnalyzing: boolean;
  progress: { current: number; total: number } | null;
  hasAnalysis: boolean;
  onAnalyze: () => void;
  onCancelAnalyze: () => void;
  workspaceMode: 'review' | 'puzzles';
  onWorkspaceModeChange: (mode: 'review' | 'puzzles') => void;
  puzzleCount: number;
}

const TAB_LABELS: Array<{ id: ImportTab; label: string }> = [
  { id: 'demo', label: 'Demo' },
  { id: 'chesscom', label: 'Chess.com' },
  { id: 'lichess', label: 'Lichess' },
  { id: 'pgn', label: 'Colar PGN' },
];

export function ImportBar({
  activeTab,
  onTabChange,
  games,
  selectedGameId,
  onSelectGame,
  onImportRemote,
  onLoadPgn,
  isFetchingGames,
  fetchError,
  depth,
  onDepthChange,
  isAnalyzing,
  progress,
  hasAnalysis,
  onAnalyze,
  onCancelAnalyze,
  workspaceMode,
  onWorkspaceModeChange,
  puzzleCount,
}: ImportBarProps) {
  const [username, setUsername] = useState('');
  const [pgnInput, setPgnInput] = useState('');

  const pct =
    progress && progress.total > 0
      ? Math.round((progress.current / progress.total) * 100)
      : 0;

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

  const filteredGames = games.filter((g) => {
    if (activeTab === 'demo') return g.source === 'demo';
    if (activeTab === 'chesscom') return g.source === 'chesscom';
    if (activeTab === 'lichess') return g.source === 'lichess';
    return g.source === 'pgn';
  });

  const activeSourceLabel = (source: GameSource) => {
    if (source === 'chesscom') return 'Chess.com';
    if (source === 'lichess') return 'Lichess';
    if (source === 'pgn') return 'PGN';
    return 'Demo';
  };

  return (
    <header className="relative border-b border-zinc-800 bg-[#09090b]">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        {/* Brand + Mode Switcher */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded border border-zinc-700 bg-zinc-900 font-mono text-xs font-bold text-emerald-400">
              BL
            </span>
            <span className="text-sm font-semibold tracking-tight text-zinc-100">
              BlunderLab
            </span>
          </div>

          <div className="hidden h-4 w-px bg-zinc-800 sm:block" />

          {/* Workspace Mode Switch */}
          <nav
            className="flex items-center rounded border border-zinc-800 bg-zinc-950 p-0.5"
            aria-label="Modo de trabalho"
          >
            <button
              type="button"
              onClick={() => onWorkspaceModeChange('review')}
              className={`flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition ${
                workspaceMode === 'review'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Revisão
            </button>
            <button
              type="button"
              onClick={() => onWorkspaceModeChange('puzzles')}
              disabled={!hasAnalysis}
              title={
                hasAnalysis
                  ? 'Treinar blunders e mistakes desta partida'
                  : 'Analise uma partida primeiro para gerar puzzles'
              }
              className={`flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition ${
                workspaceMode === 'puzzles'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : hasAnalysis
                    ? 'text-zinc-400 hover:text-zinc-200'
                    : 'cursor-not-allowed text-zinc-600'
              }`}
            >
              <Swords className="h-3.5 w-3.5" />
              Treinar Meus Erros
              {hasAnalysis && (
                <span className="ml-0.5 rounded bg-zinc-800 px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-zinc-300">
                  {puzzleCount}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Source Tabs + Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center rounded border border-zinc-800 bg-zinc-950 p-0.5"
            role="tablist"
            aria-label="Fonte de partidas"
          >
            {TAB_LABELS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`rounded-sm px-2.5 py-1 text-xs font-medium transition ${
                  activeTab === tab.id
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {(activeTab === 'chesscom' || activeTab === 'lichess') && (
            <form onSubmit={handleRemoteSubmit} className="flex items-center gap-1.5">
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
                className="h-7 w-36 rounded border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none sm:w-44"
              />
              <button
                type="submit"
                disabled={isFetchingGames || !username.trim()}
                className="inline-flex h-7 items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isFetchingGames ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                Buscar
              </button>
            </form>
          )}

          {filteredGames.length > 0 && activeTab !== 'pgn' && (
            <div className="relative">
              <select
                id="game-selector"
                name="gameId"
                value={selectedGameId}
                onChange={(e) => {
                  const found = filteredGames.find(
                    (g) => g.id === e.target.value
                  );
                  if (found) onSelectGame(found);
                }}
                aria-label="Selecionar partida"
                className="h-7 max-w-[230px] appearance-none rounded border border-zinc-800 bg-zinc-950 pl-2.5 pr-7 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none sm:max-w-[270px]"
              >
                {filteredGames.map((g) => (
                  <option key={g.id} value={g.id}>
                    [{activeSourceLabel(g.source)}] {g.white} vs {g.black} (
                    {g.result})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1.5 h-4 w-4 text-zinc-500" />
            </div>
          )}

          <select
            id="engine-depth"
            name="depth"
            value={depth}
            onChange={(e) => onDepthChange(Number(e.target.value))}
            disabled={isAnalyzing}
            aria-label="Profundidade do Stockfish"
            className="h-7 rounded border border-zinc-800 bg-zinc-950 px-2 font-mono text-xs tabular-nums text-zinc-300 focus:border-zinc-600 focus:outline-none disabled:opacity-50"
          >
            <option value={10}>D10</option>
            <option value={12}>D12</option>
            <option value={14}>D14</option>
          </select>

          {!isAnalyzing ? (
            <button
              type="button"
              onClick={onAnalyze}
              className="inline-flex h-7 items-center gap-1.5 rounded bg-emerald-500 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {hasAnalysis ? 'Reanalisar' : 'Analisar'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onCancelAnalyze}
              className="inline-flex h-7 items-center gap-1.5 rounded border border-red-500/40 bg-red-500/10 px-3 text-xs font-medium text-red-300 transition hover:bg-red-500/20"
            >
              <Square className="h-3 w-3 fill-current" />
              Parar ({pct}%)
            </button>
          )}
        </div>
      </div>

      {/* Paste PGN drawer */}
      {activeTab === 'pgn' && (
        <form
          onSubmit={handlePgnSubmit}
          className="mx-auto flex max-w-[1440px] flex-col gap-2 border-t border-zinc-800/80 px-4 py-2.5 sm:flex-row sm:items-end"
        >
          <div className="flex-1">
            <label
              htmlFor="pgn-paste-input"
              className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400"
            >
              <FileText className="h-3 w-3" />
              Cole o PGN completo da partida
            </label>
            <textarea
              id="pgn-paste-input"
              rows={2}
              value={pgnInput}
              onChange={(e) => setPgnInput(e.target.value)}
              placeholder='[White "Jogador A"] [Black "Jogador B"] 1. e4 e5 2. Nf3 Nc6 ...'
              className="w-full rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!pgnInput.trim()}
            className="inline-flex h-8 shrink-0 items-center justify-center rounded border border-zinc-700 bg-zinc-900 px-3 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Carregar PGN
          </button>
        </form>
      )}

      {/* Fetch error banner */}
      {fetchError && (
        <div className="mx-auto max-w-[1440px] border-t border-red-900/50 bg-red-950/30 px-4 py-1.5 text-xs text-red-300">
          {fetchError}
        </div>
      )}

      {/* Thin progress bar */}
      {isAnalyzing && progress && (
        <div
          className="absolute inset-x-0 bottom-0 h-[2px] bg-zinc-900"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full bg-emerald-400 transition-all duration-150 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </header>
  );
}
