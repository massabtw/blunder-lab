'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FlipVertical2,
  RotateCcw,
} from 'lucide-react';
import type { BoardArrow } from '@/components/board/ArrowOverlay';
import {
  loadBoardTheme,
  saveBoardTheme,
  type BoardThemeId,
} from '@/components/board/boardThemes';
import { CapturedMaterialBar } from '@/components/board/CapturedMaterialBar';
import {
  ChessBoard,
  type SquareHighlightKind,
} from '@/components/board/ChessBoard';
import { EvalBar } from '@/components/board/EvalBar';
import { formatEvalScore } from '@/lib/chess/accuracy';
import { computeMaterialSummary } from '@/lib/chess/material';
import { parsePgnGame, parseUciMove } from '@/lib/chess/pgn';
import { SAMPLE_GAMES } from '@/lib/chess/sampleGames';
import type {
  AnalyzedMove,
  ColorSide,
  GameAnalysis,
  MoveClassification,
  NormalizedGame,
  ParsedGame,
} from '@/lib/chess/types';
import { getStockfishClient } from '@/lib/engine/stockfishClient';
import { CoachPanel } from '@/components/coach/CoachPanel';
import { PuzzleTrainer } from '@/components/puzzles/PuzzleTrainer';
import { EvalGraph } from './EvalGraph';
import { GamesSidebar, type ImportTab } from './GamesSidebar';
import { MoveList } from './MoveList';
import { TopHeader } from './TopHeader';

const CLASSIFICATION_LABEL: Record<
  MoveClassification,
  { label: string; badgeClass: string }
> = {
  best: {
    label: 'Melhor lance',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  },
  good: {
    label: 'Bom lance',
    badgeClass: 'border-zinc-700 bg-zinc-900 text-zinc-300',
  },
  inaccuracy: {
    label: 'Imprecisão',
    badgeClass: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  },
  mistake: {
    label: 'Erro',
    badgeClass: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  },
  blunder: {
    label: 'Blunder',
    badgeClass: 'border-red-500/40 bg-red-500/10 text-red-300',
  },
};

export function ReviewWorkspace() {
  const [activeTab, setActiveTab] = useState<ImportTab>('demo');
  const [games, setGames] = useState<NormalizedGame[]>(SAMPLE_GAMES);
  const [selectedGame, setSelectedGame] = useState<NormalizedGame>(
    SAMPLE_GAMES[0]
  );
  const [parsedGame, setParsedGame] = useState<ParsedGame>(() =>
    parsePgnGame(SAMPLE_GAMES[0].pgn, SAMPLE_GAMES[0])
  );

  const [currentPly, setCurrentPly] = useState(0);
  const [orientation, setOrientation] = useState<ColorSide>('w');
  const [explorationFen, setExplorationFen] = useState<string | null>(null);

  const [depth, setDepth] = useState(12);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [isFetchingGames, setIsFetchingGames] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchedUsername, setSearchedUsername] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>('walnut');
  const [soundEnabled, setSoundEnabled] = useState(true);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setBoardTheme(loadBoardTheme());
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const [workspaceMode, setWorkspaceMode] = useState<'review' | 'puzzles'>(
    'review'
  );

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const totalPlies = parsedGame.moves.length;

  const selectPly = useCallback(
    (ply: number) => {
      const clamped = Math.max(0, Math.min(totalPlies, ply));
      setExplorationFen(null);
      setCurrentPly(clamped);
    },
    [totalPlies]
  );

  // Keyboard navigation
  useEffect(() => {
    if (workspaceMode !== 'review') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        selectPly(currentPly - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        selectPly(currentPly + 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        selectPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        selectPly(totalPlies);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setOrientation((prev) => (prev === 'w' ? 'b' : 'w'));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [workspaceMode, currentPly, totalPlies, selectPly]);

  function activateGame(game: NormalizedGame, preferredSide?: ColorSide) {
    abortRef.current?.abort();
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysis(null);
    setAnalysisError(null);
    setExplorationFen(null);
    setWorkspaceMode('review');

    try {
      const parsed = parsePgnGame(game.pgn, game);
      setSelectedGame(game);
      setParsedGame(parsed);
      setCurrentPly(0);
      setFetchError(null);
      if (preferredSide) {
        setOrientation(preferredSide);
      } else {
        setOrientation('w');
      }
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : 'Erro ao interpretar PGN.'
      );
    }
  }

  async function handleImportRemote(
    platform: 'chesscom' | 'lichess',
    username: string
  ) {
    setIsFetchingGames(true);
    setFetchError(null);

    try {
      const res = await fetch(
        `/api/games?platform=${encodeURIComponent(platform)}&username=${encodeURIComponent(username)}`
      );
      const data = (await res.json()) as {
        games?: NormalizedGame[];
        error?: string;
      };

      if (!res.ok) {
        setFetchError(data.error ?? 'Erro ao buscar partidas.');
        return;
      }

      const imported = data.games ?? [];
      if (imported.length === 0) {
        setFetchError('Nenhuma partida padrão com PGN encontrada para este usuário.');
        return;
      }

      setGames((prev) => {
        const others = prev.filter((g) => g.source !== platform);
        return [...imported, ...others];
      });
      setSearchedUsername(username.trim());

      const first = imported[0];
      const lower = username.trim().toLowerCase();
      const userSide: ColorSide =
        first.black.toLowerCase() === lower ? 'b' : 'w';
      activateGame(first, userSide);
    } catch {
      setFetchError('Falha de conexão ao importar partidas.');
    } finally {
      setIsFetchingGames(false);
    }
  }

  function handleLoadPgn(pgn: string) {
    const customGame: NormalizedGame = {
      id: `pgn-${Date.now()}`,
      source: 'pgn',
      white: 'Brancas',
      black: 'Pretas',
      result: '*',
      pgn,
    };

    try {
      const parsed = parsePgnGame(pgn, customGame);
      const enriched: NormalizedGame = {
        ...customGame,
        id: parsed.id,
        white: parsed.headers.white,
        black: parsed.headers.black,
        whiteElo: parsed.headers.whiteElo,
        blackElo: parsed.headers.blackElo,
        result: parsed.headers.result,
        opening: parsed.headers.opening,
        eco: parsed.headers.eco,
      };
      setGames((prev) => [enriched, ...prev.filter((g) => g.source !== 'pgn')]);
      activateGame(enriched);
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : 'PGN inválido.'
      );
    }
  }

  async function handleAnalyze() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsAnalyzing(true);
    setAnalysisError(null);
    setProgress({ current: 0, total: parsedGame.moves.length + 1 });

    try {
      const client = getStockfishClient();
      const result = await client.analyzeGame(parsedGame, {
        depth,
        signal: controller.signal,
        onProgress: (current, total) => {
          setProgress({ current, total });
        },
      });
      if (!controller.signal.aborted) {
        setAnalysis(result);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setAnalysisError(
        err instanceof Error
          ? err.message
          : 'Erro durante a análise do Stockfish.'
      );
    } finally {
      if (abortRef.current === controller) {
        setIsAnalyzing(false);
      }
    }
  }

  function handleCancelAnalyze() {
    abortRef.current?.abort();
    setIsAnalyzing(false);
  }

  function handleBoardExploreMove(move: {
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
  }) {
    const baseFen =
      explorationFen ??
      (currentPly === 0
        ? parsedGame.initialFen
        : parsedGame.moves[currentPly - 1]?.fenAfter ?? parsedGame.initialFen);

    try {
      const chess = new Chess(baseFen);
      const played = chess.move(move);
      if (!played) return;

      // If the user played the exact next move of the game while not in variation, advance ply!
      const nextGameMove = parsedGame.moves[currentPly];
      if (
        !explorationFen &&
        nextGameMove &&
        nextGameMove.from === played.from &&
        nextGameMove.to === played.to &&
        (nextGameMove.promotion ?? undefined) === (played.promotion ?? undefined)
      ) {
        selectPly(currentPly + 1);
        return;
      }

      setExplorationFen(chess.fen());
    } catch {
      // Ignore illegal moves
    }
  }

  const currentMove =
    currentPly > 0 ? parsedGame.moves[currentPly - 1] ?? null : null;
  const currentAnalyzedMove: AnalyzedMove | null =
    analysis && currentPly > 0 ? analysis.moves[currentPly - 1] ?? null : null;

  const boardFen =
    explorationFen ??
    (currentMove ? currentMove.fenAfter : parsedGame.initialFen);

  const material = useMemo(
    () => computeMaterialSummary(boardFen),
    [boardFen]
  );

  const moveBadge = useMemo(() => {
    if (explorationFen || !currentAnalyzedMove) return null;
    if (currentAnalyzedMove.classification === 'good') return null;
    return {
      square: currentAnalyzedMove.to,
      classification: currentAnalyzedMove.classification,
    };
  }, [explorationFen, currentAnalyzedMove]);

  const currentEval = analysis
    ? analysis.positions[Math.min(currentPly, analysis.positions.length - 1)] ??
      null
    : null;

  const arrows: BoardArrow[] = useMemo(() => {
    if (explorationFen || !currentAnalyzedMove) return [];
    const list: BoardArrow[] = [];
    const c = currentAnalyzedMove.classification;

    if (c === 'inaccuracy' || c === 'mistake' || c === 'blunder') {
      list.push({
        from: currentAnalyzedMove.from,
        to: currentAnalyzedMove.to,
        kind: 'error',
      });
      const bestParsed = parseUciMove(currentAnalyzedMove.evalBefore.bestMoveUci);
      if (bestParsed) {
        list.push({
          from: bestParsed.from,
          to: bestParsed.to,
          kind: 'best',
        });
      }
    }
    return list;
  }, [explorationFen, currentAnalyzedMove]);

  const highlightedSquares: Record<string, SquareHighlightKind> = useMemo(() => {
    if (explorationFen || !currentAnalyzedMove) return {};
    if (
      currentAnalyzedMove.classification === 'blunder' ||
      currentAnalyzedMove.classification === 'mistake'
    ) {
      return { [currentAnalyzedMove.to]: 'error' };
    }
    return {};
  }, [explorationFen, currentAnalyzedMove]);

  const puzzleCount = useMemo(() => {
    if (!analysis) return 0;
    return analysis.moves.filter(
      (m) =>
        m.color === orientation &&
        (m.classification === 'blunder' || m.classification === 'mistake')
    ).length;
  }, [analysis, orientation]);

  const classificationInfo = currentAnalyzedMove
    ? CLASSIFICATION_LABEL[currentAnalyzedMove.classification]
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100 lg:h-screen lg:overflow-hidden">
      <TopHeader
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        workspaceMode={workspaceMode}
        onWorkspaceModeChange={setWorkspaceMode}
        hasAnalysis={Boolean(analysis)}
        puzzleCount={puzzleCount}
        depth={depth}
        onDepthChange={setDepth}
        boardTheme={boardTheme}
        onBoardThemeChange={(t) => {
          setBoardTheme(t);
          saveBoardTheme(t);
        }}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        isAnalyzing={isAnalyzing}
        progress={progress}
        onAnalyze={handleAnalyze}
        onCancelAnalyze={handleCancelAnalyze}
      />

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
        {sidebarOpen && (
          <GamesSidebar
            activeTab={activeTab}
            onTabChange={(tab) => {
              setActiveTab(tab);
              setFetchError(null);
              if (tab === 'demo') {
                const firstDemo = games.find((g) => g.source === 'demo');
                if (firstDemo && selectedGame.source !== 'demo') {
                  activateGame(firstDemo);
                }
              }
            }}
            games={games}
            selectedGameId={selectedGame.id}
            onSelectGame={(g) => activateGame(g)}
            onImportRemote={handleImportRemote}
            onLoadPgn={handleLoadPgn}
            isFetchingGames={isFetchingGames}
            fetchError={fetchError}
            searchedUsername={searchedUsername}
          />
        )}

        {workspaceMode === 'puzzles' && analysis ? (
          <div className="flex min-h-0 min-w-0 flex-1 overflow-y-auto lg:overflow-hidden">
            <PuzzleTrainer
              analysis={analysis}
              parsedGame={parsedGame}
              playerSide={orientation}
              onPlayerSideChange={setOrientation}
              onBackToReview={(ply) => {
                setWorkspaceMode('review');
                if (typeof ply === 'number') {
                  selectPly(ply);
                }
              }}
            />
          </div>
        ) : (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
            {/* Center Stage: Board + Eval Bar + Player Bars */}
            <section className="flex min-w-0 flex-1 flex-col items-center justify-center bg-[#0b0b0f] px-4 py-4 lg:overflow-hidden lg:px-6 lg:py-4">
              <div className="flex w-full max-w-[600px] flex-col gap-2.5 lg:max-w-[min(640px,calc(100vh-195px))]">
            {/* Top Player Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-600 ${
                    orientation === 'w' ? 'bg-zinc-900' : 'bg-zinc-100'
                  }`}
                />
                <span className="truncate font-medium text-zinc-200">
                  {orientation === 'w'
                    ? parsedGame.headers.black
                    : parsedGame.headers.white}
                </span>
                {(orientation === 'w'
                  ? parsedGame.headers.blackElo
                  : parsedGame.headers.whiteElo) && (
                  <span className="font-mono tabular-nums text-zinc-500">
                    (
                    {orientation === 'w'
                      ? parsedGame.headers.blackElo
                      : parsedGame.headers.whiteElo}
                    )
                  </span>
                )}
                <CapturedMaterialBar
                  capturedPieces={
                    orientation === 'w'
                      ? material.capturedByBlack
                      : material.capturedByWhite
                  }
                  pieceColor={orientation === 'w' ? 'w' : 'b'}
                  advantage={
                    orientation === 'w'
                      ? material.blackAdvantage
                      : material.whiteAdvantage
                  }
                />
              </div>
              {parsedGame.headers.opening && (
                <span className="inline-flex max-w-[260px] items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-[11px] text-zinc-400">
                  {parsedGame.headers.eco && (
                    <span className="font-mono font-semibold text-zinc-300">
                      {parsedGame.headers.eco}
                    </span>
                  )}
                  <span className="truncate">{parsedGame.headers.opening}</span>
                </span>
              )}
            </div>

            {/* EvalBar + ChessBoard */}
            <div className="flex items-stretch gap-2.5">
              <div className="w-6 shrink-0">
                <EvalBar evaluation={currentEval} orientation={orientation} />
              </div>
              <div className="flex-1">
                <ChessBoard
                  fen={boardFen}
                  orientation={orientation}
                  theme={boardTheme}
                  interactive
                  lastMove={
                    !explorationFen && currentMove
                      ? { from: currentMove.from, to: currentMove.to }
                      : null
                  }
                  moveBadge={moveBadge}
                  arrows={arrows}
                  highlightedSquares={highlightedSquares}
                  onMove={handleBoardExploreMove}
                />
              </div>
            </div>

            {/* Bottom Player Strip + Controls */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-600 ${
                    orientation === 'w' ? 'bg-zinc-100' : 'bg-zinc-900'
                  }`}
                />
                <span className="truncate font-medium text-zinc-200">
                  {orientation === 'w'
                    ? parsedGame.headers.white
                    : parsedGame.headers.black}
                </span>
                {(orientation === 'w'
                  ? parsedGame.headers.whiteElo
                  : parsedGame.headers.blackElo) && (
                  <span className="font-mono tabular-nums text-zinc-500">
                    (
                    {orientation === 'w'
                      ? parsedGame.headers.whiteElo
                      : parsedGame.headers.blackElo}
                    )
                  </span>
                )}
                <CapturedMaterialBar
                  capturedPieces={
                    orientation === 'w'
                      ? material.capturedByWhite
                      : material.capturedByBlack
                  }
                  pieceColor={orientation === 'w' ? 'b' : 'w'}
                  advantage={
                    orientation === 'w'
                      ? material.whiteAdvantage
                      : material.blackAdvantage
                  }
                />
                {explorationFen && (
                  <button
                    type="button"
                    onClick={() => setExplorationFen(null)}
                    className="ml-2 inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/20"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Voltar à partida
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => selectPly(0)}
                  disabled={currentPly === 0 && !explorationFen}
                  title="Início (Home)"
                  aria-label="Ir para o início"
                  className="rounded border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-300 transition hover:bg-zinc-900 disabled:opacity-35"
                >
                  <ChevronFirst className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => selectPly(currentPly - 1)}
                  disabled={currentPly === 0 && !explorationFen}
                  title="Lance anterior (←)"
                  aria-label="Lance anterior"
                  className="rounded border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-300 transition hover:bg-zinc-900 disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => selectPly(currentPly + 1)}
                  disabled={currentPly >= totalPlies && !explorationFen}
                  title="Próximo lance (→)"
                  aria-label="Próximo lance"
                  className="rounded border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-300 transition hover:bg-zinc-900 disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => selectPly(totalPlies)}
                  disabled={currentPly >= totalPlies && !explorationFen}
                  title="Final (End)"
                  aria-label="Ir para o final"
                  className="rounded border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-300 transition hover:bg-zinc-900 disabled:opacity-35"
                >
                  <ChevronLast className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOrientation((prev) => (prev === 'w' ? 'b' : 'w'))
                  }
                  title="Inverter tabuleiro (F)"
                  aria-label="Inverter tabuleiro"
                  className="ml-1 rounded border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-300 transition hover:bg-zinc-900"
                >
                  <FlipVertical2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Right Inspector: Accuracy, EvalGraph, Move Insight & MoveList */}
        <aside className="flex w-full shrink-0 flex-col border-t border-zinc-800 bg-[#09090b] lg:h-full lg:w-[390px] lg:overflow-hidden lg:border-l lg:border-t-0 xl:w-[416px]">
          {/* Accuracy Header */}
          <div className="grid grid-cols-2 divide-x divide-zinc-800 border-b border-zinc-800">
            <div className="px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="truncate text-xs font-medium text-zinc-300">
                  {parsedGame.headers.white}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                  {analysis ? `${analysis.whiteSummary.accuracy}%` : '—'}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-[10px] tabular-nums text-zinc-500">
                <span className="text-red-400">
                  {analysis ? analysis.whiteSummary.blunder : 0}??
                </span>
                <span className="text-amber-400">
                  {analysis ? analysis.whiteSummary.mistake : 0}?
                </span>
                <span className="text-sky-400">
                  {analysis ? analysis.whiteSummary.inaccuracy : 0}?!
                </span>
              </div>
            </div>

            <div className="px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="truncate text-xs font-medium text-zinc-300">
                  {parsedGame.headers.black}
                </span>
                <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                  {analysis ? `${analysis.blackSummary.accuracy}%` : '—'}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2 font-mono text-[10px] tabular-nums text-zinc-500">
                <span className="text-red-400">
                  {analysis ? analysis.blackSummary.blunder : 0}??
                </span>
                <span className="text-amber-400">
                  {analysis ? analysis.blackSummary.mistake : 0}?
                </span>
                <span className="text-sky-400">
                  {analysis ? analysis.blackSummary.inaccuracy : 0}?!
                </span>
              </div>
            </div>
          </div>

          {/* Eval Graph */}
          <EvalGraph
            positions={analysis?.positions ?? []}
            moves={analysis?.moves ?? []}
            currentPly={currentPly}
            onSelectPly={selectPly}
          />

          {/* Analysis error if any */}
          {analysisError && (
            <div className="border-b border-red-900/50 bg-red-950/30 px-4 py-2 text-xs text-red-300">
              {analysisError}
            </div>
          )}

          {/* Selected Move Insight */}
          <div className="border-b border-zinc-800 px-4 py-3">
            {currentAnalyzedMove && classificationInfo ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                      {currentAnalyzedMove.moveNumber}
                      {currentAnalyzedMove.color === 'w' ? '.' : '...'}{' '}
                      {currentAnalyzedMove.san}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${classificationInfo.badgeClass}`}
                    >
                      {classificationInfo.label}
                    </span>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-zinc-400">
                    {formatEvalScore(currentAnalyzedMove.evalBefore)} →{' '}
                    <span className="text-zinc-200">
                      {formatEvalScore(currentAnalyzedMove.evalAfter)}
                    </span>
                  </span>
                </div>

                {currentAnalyzedMove.classification !== 'best' &&
                  currentAnalyzedMove.evalBefore.bestMoveSan && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400">
                        <span>Melhor:</span>
                        <span className="font-mono font-semibold text-emerald-400">
                          {currentAnalyzedMove.evalBefore.bestMoveSan}
                        </span>
                        {currentAnalyzedMove.evalBefore.pvSan.length > 1 && (
                          <span className="truncate font-mono text-[11px] text-zinc-500">
                            ({currentAnalyzedMove.evalBefore.pvSan.slice(0, 5).join(' ')})
                          </span>
                        )}
                      </div>

                      <CoachPanel
                        cacheKey={`${parsedGame.id}:${currentAnalyzedMove.ply}`}
                        request={{
                          fen: currentAnalyzedMove.fenBefore,
                          playedSan: currentAnalyzedMove.san,
                          playedUci: currentAnalyzedMove.uci,
                          bestSan: currentAnalyzedMove.evalBefore.bestMoveSan,
                          bestUci: currentAnalyzedMove.evalBefore.bestMoveUci,
                          pvSan: currentAnalyzedMove.evalBefore.pvSan,
                          playerColor: currentAnalyzedMove.color,
                          classification: currentAnalyzedMove.classification,
                          winDrop: currentAnalyzedMove.winDrop,
                          evalBeforeCp: currentAnalyzedMove.evalBefore.cp,
                          evalBeforeMate: currentAnalyzedMove.evalBefore.mate,
                          evalAfterCp: currentAnalyzedMove.evalAfter.cp,
                          evalAfterMate: currentAnalyzedMove.evalAfter.mate,
                        }}
                      />
                    </div>
                  )}
              </div>
            ) : (
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>
                  {currentMove
                    ? `Lance ${currentMove.moveNumber}${
                        currentMove.color === 'w' ? '.' : '...'
                      } ${currentMove.san}`
                    : 'Posição inicial'}
                </span>
                <span className="font-mono text-[11px] text-zinc-500">
                  Use ← → e F para navegar
                </span>
              </div>
            )}
          </div>

          {/* Compact Move List */}
          <MoveList
            moves={parsedGame.moves}
            analyzedMoves={analysis?.moves}
            currentPly={currentPly}
            onSelectPly={selectPly}
          />
        </aside>
          </main>
        )}
      </div>
    </div>
  );
}
