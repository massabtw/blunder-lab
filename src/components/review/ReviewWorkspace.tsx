'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Play, RotateCcw, Undo2 } from 'lucide-react';
import {
  loadSoundEnabled,
  playChessSound,
  saveSoundEnabled,
  soundKindForMove,
} from '@/lib/audio/chessSounds';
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
import { formatEvalScore, shouldShowBestStar } from '@/lib/chess/accuracy';
import { exportAnnotatedPgn } from '@/lib/chess/exportPgn';
import { computeMaterialSummary } from '@/lib/chess/material';
import { parsePgnGame, parseUciMove } from '@/lib/chess/pgn';
import { SAMPLE_GAMES } from '@/lib/chess/sampleGames';
import type {
  AnalyzedMove,
  ColorSide,
  GameAnalysis,
  GamePhase,
  MoveClassification,
  NormalizedGame,
  ParsedGame,
  TacticalTheme,
} from '@/lib/chess/types';
import { extractGlobalPuzzles } from '@/lib/puzzles/puzzleUtils';
import {
  runBatchAnalysis,
  type BatchProgress,
} from '@/lib/engine/batchAnalyzer';
import {
  getStockfishClient,
  type MultiPvLine,
} from '@/lib/engine/stockfishClient';
import {
  buildAnalyzedGameRecord,
  clearHistoryStore,
  loadHistoryStore,
  upsertAnalyzedGameRecord,
  type AnalyzedGameRecord,
} from '@/lib/insights/historyStore';
import {
  getBestCachedAnalysisForPgn,
  hashPgn,
  listCachedAnalyses,
  saveCachedAnalysis,
  type CachedAnalysisEntry,
} from '@/lib/storage/analysisCache';
import { CoachPanel } from '@/components/coach/CoachPanel';
import { RaioXDashboard } from '@/components/insights/RaioXDashboard';
import { OpeningExplorer } from '@/components/openings/OpeningExplorer';
import { PuzzleTrainer } from '@/components/puzzles/PuzzleTrainer';
import { AccuracySummary } from './AccuracySummary';
import { EvalGraph } from './EvalGraph';
import { GamesSidebar, type ImportTab } from './GamesSidebar';
import { MoveList } from './MoveList';
import { MultiPvPanel } from './MultiPvPanel';
import { PlaybackDock } from './PlaybackDock';
import { TopHeader, type WorkspaceMode } from './TopHeader';

const CLASSIFICATION_LABEL: Record<
  MoveClassification,
  { label: string; badgeClass: string; borderAccent: string }
> = {
  brilliant: {
    label: 'Brilhante !!',
    badgeClass:
      'border-cyan-400/50 bg-cyan-400/15 text-cyan-300 shadow-[0_0_16px_-4px_rgba(34,211,238,0.45)]',
    borderAccent: 'border-l-2 border-l-cyan-400',
  },
  great: {
    label: 'Excelente !',
    badgeClass: 'border-blue-400/50 bg-blue-400/15 text-blue-300',
    borderAccent: 'border-l-2 border-l-blue-400',
  },
  book: {
    label: 'Livro',
    badgeClass: 'border-amber-700/50 bg-amber-950/40 text-amber-300',
    borderAccent: 'border-l-2 border-l-amber-600/70',
  },
  best: {
    label: 'Melhor lance',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    borderAccent: 'border-l-2 border-l-emerald-500/60',
  },
  good: {
    label: 'Bom lance',
    badgeClass: 'border-zinc-700 bg-zinc-900 text-zinc-300',
    borderAccent: 'border-l-2 border-l-zinc-700',
  },
  inaccuracy: {
    label: 'Imprecisão',
    badgeClass: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
    borderAccent: 'border-l-2 border-l-sky-500/60',
  },
  mistake: {
    label: 'Erro',
    badgeClass: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    borderAccent: 'border-l-2 border-l-amber-500/70',
  },
  blunder: {
    label: 'Blunder',
    badgeClass: 'border-red-500/40 bg-red-500/10 text-red-300',
    borderAccent: 'border-l-2 border-l-red-500/80',
  },
};

interface PvPreviewState {
  ply: number;
  stepIndex: number;
  fen: string;
  lastMove: { from: string; to: string } | null;
}

interface ExplorationStep {
  fen: string;
  from: string;
  to: string;
  san: string;
  moveNumber: number;
  color: ColorSide;
}

interface MultiPvLiveState {
  fen: string;
  lines: MultiPvLine[];
  depth: number;
  loading: boolean;
}

const EMPTY_MULTIPV_STATE: MultiPvLiveState = {
  fen: '',
  lines: [],
  depth: 0,
  loading: false,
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
  const [explorationTrail, setExplorationTrail] = useState<ExplorationStep[]>(
    []
  );
  const [pvPreview, setPvPreview] = useState<PvPreviewState | null>(null);
  const [manualMultiPvEnabled, setManualMultiPvEnabled] = useState(false);
  const [multiPvState, setMultiPvState] =
    useState<MultiPvLiveState>(EMPTY_MULTIPV_STATE);

  const [depth, setDepth] = useState(12);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);

  const [isFetchingGames, setIsFetchingGames] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchedUsername, setSearchedUsername] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [boardTheme, setBoardTheme] = useState<BoardThemeId>('walnut');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('review');
  const [historyRecords, setHistoryRecords] = useState<AnalyzedGameRecord[]>(
    []
  );
  const [cachedEntries, setCachedEntries] = useState<CachedAnalysisEntry[]>([]);
  const [puzzleThemeTarget, setPuzzleThemeTarget] = useState<{
    theme?: TacticalTheme;
    key: number;
  } | null>(null);
  const [openingStudyTarget, setOpeningStudyTarget] = useState<{
    openingName?: string;
    eco?: string;
    key: number;
  } | null>(null);

  const selectedPgnHashRef = useRef<string>(hashPgn(SAMPLE_GAMES[0].pgn));

  useEffect(() => {
    selectedPgnHashRef.current = hashPgn(selectedGame.pgn);
  }, [selectedGame.pgn]);

  useEffect(() => {
    let active = true;
    const id = window.setTimeout(() => {
      setBoardTheme(loadBoardTheme());
      setSoundEnabled(loadSoundEnabled());
      setHistoryRecords(loadHistoryStore());
      void listCachedAnalyses().then((entries) => {
        if (!active) return;
        setCachedEntries(entries);
        const match = entries.find(
          (e) => e.pgnHash === selectedPgnHashRef.current
        );
        if (match) {
          setAnalysis((prev) => prev ?? match.analysis);
        }
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(id);
    };
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      batchAbortRef.current?.abort();
    };
  }, []);

  const totalPlies = parsedGame.moves.length;

  const selectPly = useCallback(
    (ply: number, options?: { keepAutoPlay?: boolean }) => {
      const clamped = Math.max(0, Math.min(totalPlies, ply));
      if (!options?.keepAutoPlay) {
        setIsAutoPlaying(false);
      }
      setExplorationTrail([]);
      setPvPreview(null);
      setCurrentPly(clamped);
      if (clamped > 0 && clamped !== currentPly) {
        const move = parsedGame.moves[clamped - 1];
        const analyzedMove = analysis?.moves[clamped - 1];
        if (move) {
          playChessSound(
            soundKindForMove({
              ...move,
              classification: analyzedMove?.classification,
            }),
            soundEnabled
          );
        }
      }
    },
    [totalPlies, currentPly, parsedGame.moves, analysis?.moves, soundEnabled]
  );

  useEffect(() => {
    if (!isAutoPlaying || workspaceMode !== 'review') return;
    if (currentPly >= totalPlies) {
      const stopId = window.setTimeout(() => setIsAutoPlaying(false), 0);
      return () => window.clearTimeout(stopId);
    }
    const timer = window.setInterval(() => {
      const next = currentPly + 1;
      if (next >= totalPlies) {
        setIsAutoPlaying(false);
      }
      selectPly(next, { keepAutoPlay: next < totalPlies });
    }, 700);
    return () => window.clearInterval(timer);
  }, [isAutoPlaying, workspaceMode, currentPly, totalPlies, selectPly]);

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

      if (e.key === 'Escape') {
        if (explorationTrail.length > 0 || pvPreview) {
          e.preventDefault();
          setExplorationTrail([]);
          setPvPreview(null);
        }
      } else if (e.key === 'ArrowLeft') {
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
  }, [
    workspaceMode,
    currentPly,
    totalPlies,
    selectPly,
    explorationTrail.length,
    pvPreview,
  ]);

  const cachedByPgnHash = useMemo(() => {
    const map = new Map<string, CachedAnalysisEntry>();
    for (const entry of cachedEntries) {
      const existing = map.get(entry.pgnHash);
      if (
        !existing ||
        entry.depth > existing.depth ||
        (entry.depth === existing.depth &&
          entry.lastAccessedAt > existing.lastAccessedAt)
      ) {
        map.set(entry.pgnHash, entry);
      }
    }
    return map;
  }, [cachedEntries]);

  function activateGame(game: NormalizedGame, preferredSide?: ColorSide) {
    abortRef.current?.abort();
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysis(null);
    setAnalysisError(null);
    setExplorationTrail([]);
    setPvPreview(null);
    setMultiPvState(EMPTY_MULTIPV_STATE);
    setWorkspaceMode('review');

    try {
      const parsed = parsePgnGame(game.pgn, game);
      const targetHash = hashPgn(game.pgn);
      selectedPgnHashRef.current = targetHash;
      setSelectedGame(game);
      setParsedGame(parsed);
      setCurrentPly(0);
      setFetchError(null);
      if (preferredSide) {
        setOrientation(preferredSide);
      } else {
        setOrientation('w');
      }

      const exactCached = cachedEntries.find(
        (e) => e.pgnHash === targetHash && e.depth === depth
      );
      const fallbackCached = exactCached ?? cachedByPgnHash.get(targetHash);
      if (fallbackCached) {
        setAnalysis(fallbackCached.analysis);
      }

      void getBestCachedAnalysisForPgn(game.pgn, depth).then((entry) => {
        if (!entry || selectedPgnHashRef.current !== targetHash) return;
        setAnalysis((prev) => prev ?? entry.analysis);
      });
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
    batchAbortRef.current?.abort();
    setBatchProgress(null);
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
        const record = buildAnalyzedGameRecord({
          game: selectedGame,
          parsedGame,
          analysis: result,
          playerSide: orientation,
        });
        setHistoryRecords(upsertAnalyzedGameRecord(record));
        void saveCachedAnalysis({
          game: selectedGame,
          parsedGame,
          analysis: result,
          playerSide: orientation,
        }).then(() => {
          void listCachedAnalyses().then(setCachedEntries);
        });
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
    batchAbortRef.current?.abort();
    setIsAnalyzing(false);
    setBatchProgress(null);
  }

  async function handleStartBatch(
    gamesToAnalyze: NormalizedGame[],
    batchDepth: 10 | 12
  ) {
    if (gamesToAnalyze.length === 0) return;

    abortRef.current?.abort();
    setIsAnalyzing(false);
    setProgress(null);
    setAnalysisError(null);

    batchAbortRef.current?.abort();
    const controller = new AbortController();
    batchAbortRef.current = controller;

    setBatchProgress({
      currentGameIndex: 1,
      totalGames: gamesToAnalyze.length,
      currentPly: 0,
      totalPlies: 1,
      overallPct: 0,
      currentLabel: `${gamesToAnalyze[0].white} vs ${gamesToAnalyze[0].black}`,
      skippedCached: 0,
      analyzedCount: 0,
    });

    try {
      await runBatchAnalysis({
        games: gamesToAnalyze,
        depth: batchDepth,
        searchedUsername,
        defaultSide: orientation,
        signal: controller.signal,
        onProgress: (p) => {
          if (!controller.signal.aborted) {
            setBatchProgress(p);
          }
        },
        onGameCompleted: (payload) => {
          if (controller.signal.aborted) return;
          setHistoryRecords(payload.historyRecords);
          const { cachedEntry } = payload;
          if (cachedEntry) {
            setCachedEntries((prev) => [
              cachedEntry,
              ...prev.filter((e) => e.cacheKey !== cachedEntry.cacheKey),
            ]);
          } else {
            void listCachedAnalyses().then(setCachedEntries);
          }

          if (hashPgn(payload.game.pgn) === selectedPgnHashRef.current) {
            setAnalysis(payload.analysis);
          }
        },
      });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setAnalysisError(
          err instanceof Error
            ? err.message
            : 'Erro durante a análise em lote.'
        );
      }
    } finally {
      if (batchAbortRef.current === controller) {
        setBatchProgress(null);
      }
    }
  }

  function handleCancelBatch() {
    batchAbortRef.current?.abort();
    setBatchProgress(null);
  }

  function handleBoardExploreMove(move: {
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
  }) {
    const latestExplore =
      explorationTrail.length > 0
        ? explorationTrail[explorationTrail.length - 1]
        : null;
    const baseFen =
      latestExplore?.fen ??
      pvPreview?.fen ??
      (currentPly === 0
        ? parsedGame.initialFen
        : parsedGame.moves[currentPly - 1]?.fenAfter ?? parsedGame.initialFen);

    try {
      const chess = new Chess(baseFen);
      const moveNumberBefore = chess.moveNumber();
      const played = chess.move(move);
      if (!played) return;

      // If the user played the exact next move of the game while not in variation, advance ply!
      const nextGameMove = parsedGame.moves[currentPly];
      if (
        explorationTrail.length === 0 &&
        !pvPreview &&
        nextGameMove &&
        nextGameMove.from === played.from &&
        nextGameMove.to === played.to &&
        (nextGameMove.promotion ?? undefined) === (played.promotion ?? undefined)
      ) {
        selectPly(currentPly + 1);
        return;
      }

      setPvPreview(null);
      setIsAutoPlaying(false);
      setExplorationTrail((prev) => [
        ...prev,
        {
          fen: chess.fen(),
          from: played.from,
          to: played.to,
          san: played.san,
          moveNumber: moveNumberBefore,
          color: played.color,
        },
      ]);
      playChessSound(
        soundKindForMove({
          san: played.san,
          captured: played.captured,
          isCheck: chess.inCheck(),
        }),
        soundEnabled
      );
    } catch {
      // Ignore illegal moves
    }
  }

  function handleUndoExploreStep() {
    setExplorationTrail((prev) => prev.slice(0, -1));
  }

  function handlePlayMultiPvCandidate(uci: string) {
    const parsed = parseUciMove(uci);
    if (!parsed) return;
    handleBoardExploreMove(parsed);
  }

  const currentMove =
    currentPly > 0 ? parsedGame.moves[currentPly - 1] ?? null : null;
  const currentAnalyzedMove: AnalyzedMove | null =
    analysis && currentPly > 0 ? analysis.moves[currentPly - 1] ?? null : null;

  const activePvPreview =
    pvPreview && pvPreview.ply === currentPly ? pvPreview : null;

  const latestExploreStep =
    explorationTrail.length > 0
      ? explorationTrail[explorationTrail.length - 1]
      : null;
  const isInSandbox = explorationTrail.length > 0;
  const isOverlayPreview = Boolean(isInSandbox || activePvPreview);

  const boardFen =
    latestExploreStep?.fen ??
    activePvPreview?.fen ??
    (currentMove ? currentMove.fenAfter : parsedGame.initialFen);

  const multiPvEnabled = isInSandbox || manualMultiPvEnabled;
  const isEngineBatchOrGameBusy = isAnalyzing || Boolean(batchProgress);

  useEffect(() => {
    if (
      workspaceMode !== 'review' ||
      !multiPvEnabled ||
      isEngineBatchOrGameBusy ||
      isAutoPlaying
    ) {
      return;
    }

    const targetFen = boardFen;
    const targetDepth = Math.max(depth, 12);
    const controller = new AbortController();

    const debounceId = window.setTimeout(() => {
      setMultiPvState((prev) => ({
        fen: targetFen,
        lines: prev.fen === targetFen ? prev.lines : [],
        depth: prev.fen === targetFen ? prev.depth : 0,
        loading: true,
      }));

      void getStockfishClient()
        .analyzePositionMultiPV(targetFen, {
          depth: targetDepth,
          multiPv: 3,
          signal: controller.signal,
          onUpdate: (lines, currentDepth) => {
            if (!controller.signal.aborted) {
              setMultiPvState({
                fen: targetFen,
                lines,
                depth: currentDepth,
                loading: true,
              });
            }
          },
        })
        .then((finalLines) => {
          if (!controller.signal.aborted) {
            setMultiPvState({
              fen: targetFen,
              lines: finalLines,
              depth: finalLines[0]?.depth ?? targetDepth,
              loading: false,
            });
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          if (!controller.signal.aborted) {
            setMultiPvState({
              fen: targetFen,
              lines: [],
              depth: 0,
              loading: false,
            });
          }
        });
    }, 150);

    return () => {
      window.clearTimeout(debounceId);
      controller.abort();
    };
  }, [
    workspaceMode,
    multiPvEnabled,
    isEngineBatchOrGameBusy,
    isAutoPlaying,
    boardFen,
    depth,
  ]);

  const activeMultiPvLines =
    multiPvEnabled &&
    !isEngineBatchOrGameBusy &&
    multiPvState.fen === boardFen
      ? multiPvState.lines
      : [];
  const activeMultiPvDepth =
    multiPvEnabled &&
    !isEngineBatchOrGameBusy &&
    multiPvState.fen === boardFen
      ? multiPvState.depth
      : 0;
  const activeMultiPvLoading =
    multiPvEnabled &&
    !isEngineBatchOrGameBusy &&
    !isAutoPlaying &&
    (multiPvState.fen !== boardFen || multiPvState.loading);

  const material = useMemo(
    () => computeMaterialSummary(boardFen),
    [boardFen]
  );

  const moveBadge = useMemo(() => {
    if (isOverlayPreview || !currentAnalyzedMove) return null;
    if (currentAnalyzedMove.classification === 'good') return null;
    if (
      currentAnalyzedMove.classification === 'best' &&
      !shouldShowBestStar(currentAnalyzedMove)
    ) {
      return null;
    }
    return {
      square: currentAnalyzedMove.to,
      classification: currentAnalyzedMove.classification,
      isForced: currentAnalyzedMove.isForced,
    };
  }, [isOverlayPreview, currentAnalyzedMove]);

  function handlePreviewPvStep(stepIndex: number) {
    if (!currentAnalyzedMove) return;
    const pvUci = currentAnalyzedMove.evalBefore.pvUci;
    if (pvUci.length === 0) return;

    setIsAutoPlaying(false);
    setExplorationTrail([]);

    try {
      const chess = new Chess(currentAnalyzedMove.fenBefore);
      let lastMoveSquares: { from: string; to: string } | null = null;
      let lastPlayed: { san: string; captured?: string } | null = null;

      for (let i = 0; i <= stepIndex && i < pvUci.length; i += 1) {
        const parsed = parseUciMove(pvUci[i]);
        if (!parsed) break;
        const m = chess.move(parsed);
        if (!m) break;
        lastMoveSquares = { from: m.from, to: m.to };
        lastPlayed = { san: m.san, captured: m.captured };
      }

      if (lastPlayed) {
        playChessSound(
          soundKindForMove({
            san: lastPlayed.san,
            captured: lastPlayed.captured,
            isCheck: chess.inCheck(),
          }),
          soundEnabled
        );
      }

      setPvPreview({
        ply: currentPly,
        stepIndex,
        fen: chess.fen(),
        lastMove: lastMoveSquares,
      });
    } catch {
      // Ignore invalid PV step
    }
  }

  function handleSimulateNextPvStep() {
    if (!currentAnalyzedMove) return;
    const maxStep = Math.min(4, currentAnalyzedMove.evalBefore.pvSan.length - 1);
    if (maxStep < 0) return;
    if (!activePvPreview) {
      handlePreviewPvStep(0);
      return;
    }
    const nextIdx =
      activePvPreview.stepIndex >= maxStep ? 0 : activePvPreview.stepIndex + 1;
    handlePreviewPvStep(nextIdx);
  }

  const currentEval = useMemo(() => {
    if (multiPvEnabled && activeMultiPvLines.length > 0) {
      const top = activeMultiPvLines[0];
      return {
        cp: top.cp,
        mate: top.mate,
        depth: top.depth,
        bestMoveUci: top.bestMoveUci,
        bestMoveSan: top.bestMoveSan,
        pvUci: top.pvUci,
        pvSan: top.pvSan,
      };
    }
    if (isInSandbox) return null;
    return analysis
      ? analysis.positions[Math.min(currentPly, analysis.positions.length - 1)] ??
          null
      : null;
  }, [multiPvEnabled, activeMultiPvLines, isInSandbox, analysis, currentPly]);

  const arrows: BoardArrow[] = useMemo(() => {
    if (activePvPreview && currentAnalyzedMove) {
      const nextUci =
        currentAnalyzedMove.evalBefore.pvUci[activePvPreview.stepIndex + 1];
      const nextParsed = nextUci ? parseUciMove(nextUci) : null;
      return nextParsed
        ? [{ from: nextParsed.from, to: nextParsed.to, kind: 'best' }]
        : [];
    }

    if (multiPvEnabled && activeMultiPvLines.length > 0) {
      const pvArrows: BoardArrow[] = [];
      const seenSquares = new Set<string>();
      for (const line of activeMultiPvLines) {
        const parsed = parseUciMove(line.bestMoveUci);
        if (!parsed) continue;
        const sqKey = `${parsed.from}-${parsed.to}`;
        if (seenSquares.has(sqKey)) continue;
        seenSquares.add(sqKey);
        const kind =
          line.rank === 1 ? 'pv1' : line.rank === 2 ? 'pv2' : 'pv3';
        pvArrows.push({
          from: parsed.from,
          to: parsed.to,
          kind,
        });
      }
      return pvArrows;
    }

    if (isInSandbox || !currentAnalyzedMove) return [];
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
  }, [
    activePvPreview,
    currentAnalyzedMove,
    multiPvEnabled,
    activeMultiPvLines,
    isInSandbox,
  ]);

  const highlightedSquares: Record<string, SquareHighlightKind> = useMemo(() => {
    if (isOverlayPreview || !currentAnalyzedMove) return {};
    if (
      currentAnalyzedMove.classification === 'blunder' ||
      currentAnalyzedMove.classification === 'mistake'
    ) {
      return { [currentAnalyzedMove.to]: 'error' };
    }
    return {};
  }, [isOverlayPreview, currentAnalyzedMove]);

  const puzzleCount = useMemo(() => {
    if (!analysis) return 0;
    return analysis.moves.filter(
      (m) =>
        m.color === orientation &&
        (m.classification === 'blunder' || m.classification === 'mistake')
    ).length;
  }, [analysis, orientation]);

  const globalPuzzles = useMemo(
    () => extractGlobalPuzzles(cachedEntries),
    [cachedEntries]
  );

  function handleExportPgn() {
    const content = exportAnnotatedPgn(parsedGame, analysis);
    const safeWhite = parsedGame.headers.white
      .replace(/[^a-z0-9_-]+/gi, '_')
      .replace(/^_+|_+$/g, '');
    const safeBlack = parsedGame.headers.black
      .replace(/[^a-z0-9_-]+/gi, '_')
      .replace(/^_+|_+$/g, '');
    const filename = `${safeWhite || 'White'}_vs_${safeBlack || 'Black'}_blunderlab.pgn`;

    const blob = new Blob([content], { type: 'application/x-chess-pgn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const classificationInfo = currentAnalyzedMove
    ? CLASSIFICATION_LABEL[currentAnalyzedMove.classification]
    : null;

  const currentGameThemeSet = useMemo(() => {
    const set = new Set<TacticalTheme>();
    if (!analysis) return set;
    for (const m of analysis.moves) {
      if (m.color !== orientation) continue;
      if (
        m.classification !== 'blunder' &&
        m.classification !== 'mistake' &&
        m.classification !== 'inaccuracy'
      ) {
        continue;
      }
      for (const t of m.themes) {
        set.add(t);
      }
    }
    return set;
  }, [analysis, orientation]);

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100 lg:h-screen lg:overflow-hidden">
      <TopHeader
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        workspaceMode={workspaceMode}
        onWorkspaceModeChange={(mode) => {
          setIsAutoPlaying(false);
          if (mode === 'puzzles') {
            setPuzzleThemeTarget(null);
          }
          setWorkspaceMode(mode);
        }}
        hasAnalysis={Boolean(analysis)}
        puzzleCount={puzzleCount}
        globalPuzzleCount={globalPuzzles.length}
        canExportPgn={parsedGame.moves.length > 0}
        onExportPgn={handleExportPgn}
        depth={depth}
        onDepthChange={setDepth}
        boardTheme={boardTheme}
        onBoardThemeChange={(t) => {
          setBoardTheme(t);
          saveBoardTheme(t);
        }}
        soundEnabled={soundEnabled}
        onToggleSound={() =>
          setSoundEnabled((prev) => {
            const next = !prev;
            saveSoundEnabled(next);
            return next;
          })
        }
        isAnalyzing={isEngineBatchOrGameBusy}
        progress={
          batchProgress
            ? {
                current: batchProgress.currentGameIndex,
                total: batchProgress.totalGames,
              }
            : progress
        }
        onAnalyze={handleAnalyze}
        onCancelAnalyze={handleCancelAnalyze}
      />

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
        {sidebarOpen &&
          workspaceMode !== 'openings' &&
          workspaceMode !== 'raiox' && (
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
            cachedByPgnHash={cachedByPgnHash}
            batchProgress={batchProgress}
            onStartBatch={(slice, d) => {
              void handleStartBatch(slice, d);
            }}
            onCancelBatch={handleCancelBatch}
          />
        )}

        {workspaceMode === 'openings' ? (
          <OpeningExplorer
            boardTheme={boardTheme}
            soundEnabled={soundEnabled}
            initialSelection={openingStudyTarget}
          />
        ) : workspaceMode === 'raiox' ? (
          <RaioXDashboard
            records={historyRecords}
            hasCurrentAnalysis={Boolean(analysis) || globalPuzzles.length > 0}
            currentGameThemeSet={currentGameThemeSet}
            onClearHistory={() => setHistoryRecords(clearHistoryStore())}
            onGoToReview={() => setWorkspaceMode('review')}
            onStudyOpening={(openingName, eco) => {
              setOpeningStudyTarget({
                openingName,
                eco,
                key: Date.now(),
              });
              setWorkspaceMode('openings');
            }}
            onTrainTheme={(theme) => {
              if (!analysis && globalPuzzles.length === 0) return;
              setPuzzleThemeTarget({ theme, key: Date.now() });
              setWorkspaceMode('puzzles');
            }}
          />
        ) : workspaceMode === 'puzzles' &&
          (analysis || globalPuzzles.length > 0) ? (
          <div className="flex min-h-0 min-w-0 flex-1 overflow-y-auto lg:overflow-hidden">
            <PuzzleTrainer
              key={`${parsedGame.id}:${puzzleThemeTarget?.key ?? 0}`}
              analysis={analysis}
              parsedGame={parsedGame}
              playerSide={orientation}
              boardTheme={boardTheme}
              soundEnabled={soundEnabled}
              cachedEntries={cachedEntries}
              initialThemeFilter={puzzleThemeTarget?.theme ?? null}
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
                <button
                  type="button"
                  onClick={() => {
                    setIsAutoPlaying(false);
                    setOpeningStudyTarget({
                      openingName: parsedGame.headers.opening,
                      eco: parsedGame.headers.eco,
                      key: Date.now(),
                    });
                    setWorkspaceMode('openings');
                  }}
                  title="Abrir guia completo no Fundamental Chess Openings"
                  className="inline-flex max-w-[290px] items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-[11px] text-zinc-400 transition hover:border-emerald-500/40 hover:text-emerald-200"
                >
                  {parsedGame.headers.eco && (
                    <span className="font-mono font-semibold text-zinc-300">
                      {parsedGame.headers.eco}
                    </span>
                  )}
                  <span className="truncate">{parsedGame.headers.opening}</span>
                  <span className="shrink-0 font-medium text-emerald-400">
                    Estudar no FCO →
                  </span>
                </button>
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
                    activePvPreview
                      ? activePvPreview.lastMove
                      : latestExploreStep
                        ? {
                            from: latestExploreStep.from,
                            to: latestExploreStep.to,
                          }
                        : currentMove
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
                {activePvPreview && (
                  <button
                    type="button"
                    onClick={() => {
                      setExplorationTrail([]);
                      setPvPreview(null);
                    }}
                    className="ml-2 inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Visualizando linha do motor — Voltar
                  </button>
                )}
              </div>
            </div>

            {/* Sandbox Exploration Banner */}
            {isInSandbox && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    Exploração Livre
                  </span>
                  <span className="truncate font-mono text-[11px] text-zinc-200">
                    {explorationTrail
                      .map(
                        (s) =>
                          `${s.moveNumber}${s.color === 'w' ? '.' : '...'} ${s.san}`
                      )
                      .join(' → ')}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleUndoExploreStep}
                    className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-900"
                  >
                    <Undo2 className="h-3 w-3" />
                    Desfazer lance
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExplorationTrail([]);
                      setPvPreview(null);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/20"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Voltar à partida (Esc)
                  </button>
                </div>
              </div>
            )}

            {/* Ergonomic Playback Dock */}
            <PlaybackDock
              currentPly={currentPly}
              totalPlies={totalPlies}
              isExploring={isOverlayPreview}
              isAutoPlaying={isAutoPlaying}
              onFirst={() => selectPly(0)}
              onPrev={() => selectPly(currentPly - 1)}
              onToggleAutoPlay={() => {
                if (currentPly >= totalPlies) {
                  setCurrentPly(0);
                }
                setExplorationTrail([]);
                setPvPreview(null);
                setIsAutoPlaying((prev) => !prev);
              }}
              onNext={() => selectPly(currentPly + 1)}
              onLast={() => selectPly(totalPlies)}
              onFlip={() =>
                setOrientation((prev) => (prev === 'w' ? 'b' : 'w'))
              }
            />
          </div>
        </section>

        {/* Right Inspector: Accuracy, EvalGraph, Move Insight & MoveList */}
        <aside className="flex w-full shrink-0 flex-col border-t border-zinc-800 bg-[#09090b] lg:h-full lg:w-[390px] lg:overflow-hidden lg:border-l lg:border-t-0 xl:w-[416px]">
          <AccuracySummary parsedGame={parsedGame} analysis={analysis} />

          {/* Eval Graph */}
          <EvalGraph
            positions={analysis?.positions ?? []}
            moves={analysis?.moves ?? []}
            currentPly={currentPly}
            bookDeviationPly={analysis?.bookDeviationPly}
            phaseRanges={analysis?.phaseRanges}
            onSelectPly={selectPly}
          />

          {/* Live Top-3 Multi-PV Engine Lines */}
          <MultiPvPanel
            enabled={multiPvEnabled}
            forcedOn={isInSandbox}
            isLoading={activeMultiPvLoading}
            depth={activeMultiPvDepth}
            lines={activeMultiPvLines}
            disabledReason={
              isEngineBatchOrGameBusy
                ? 'Aguardando conclusão da análise em andamento...'
                : isAutoPlaying
                  ? 'Pausado durante o auto-replay.'
                  : null
            }
            onToggle={() => setManualMultiPvEnabled((prev) => !prev)}
            onPlayCandidateMove={handlePlayMultiPvCandidate}
          />

          {/* Analysis error if any */}
          {analysisError && (
            <div className="border-b border-red-900/50 bg-red-950/30 px-4 py-2 text-xs text-red-300">
              {analysisError}
            </div>
          )}

          {/* Selected Move Insight */}
          <div
            className={`border-b border-zinc-800 bg-[#0b0b0f] px-4 py-3 ${
              classificationInfo ? classificationInfo.borderAccent : ''
            }`}
          >
            {currentAnalyzedMove && classificationInfo ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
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
                    <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                      {
                        (
                          {
                            opening: 'Abertura',
                            middlegame: 'Meio-jogo',
                            endgame: 'Final',
                          } satisfies Record<GamePhase, string>
                        )[currentAnalyzedMove.phase]
                      }
                    </span>
                    {currentAnalyzedMove.isBookDeviation && (
                      <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        Saída da teoria
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-xs tabular-nums text-zinc-400">
                    {formatEvalScore(currentAnalyzedMove.evalBefore)} →{' '}
                    <span className="font-semibold text-zinc-200">
                      {formatEvalScore(currentAnalyzedMove.evalAfter)}
                    </span>
                  </span>
                </div>

                {currentAnalyzedMove.themes.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {currentAnalyzedMove.themes.map((theme) => (
                      <span
                        key={theme}
                        className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-300"
                      >
                        {theme}
                      </span>
                    ))}
                  </div>
                )}

                {currentAnalyzedMove.classification === 'brilliant' && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-cyan-400/25 bg-cyan-400/5 px-2.5 py-1.5">
                      <span className="text-[11px] font-medium text-cyan-200">
                        Sacrifício tático calculado
                        {currentAnalyzedMove.sacrificeInfo?.square
                          ? ` em ${currentAnalyzedMove.sacrificeInfo.square}`
                          : ''}
                      </span>
                      {currentAnalyzedMove.evalBefore.pvSan.length > 0 && (
                        <button
                          type="button"
                          onClick={handleSimulateNextPvStep}
                          className="inline-flex items-center gap-1 rounded border border-cyan-400/40 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-cyan-200 transition hover:bg-cyan-400/15"
                        >
                          <Play className="h-2.5 w-2.5 fill-current text-cyan-400" />
                          {activePvPreview ? 'Avançar PV' : 'Ver continuação'}
                        </button>
                      )}
                    </div>

                    <CoachPanel
                      cacheKey={`${parsedGame.id}:${currentAnalyzedMove.ply}`}
                      severity="brilliant"
                      buttonLabel="Explicar sacrifício (!!)"
                      request={{
                        fen: currentAnalyzedMove.fenBefore,
                        fenAfter: currentAnalyzedMove.fenAfter,
                        moveNumber: currentAnalyzedMove.moveNumber,
                        playedSan: currentAnalyzedMove.san,
                        playedUci: currentAnalyzedMove.uci,
                        bestSan: currentAnalyzedMove.evalBefore.bestMoveSan,
                        bestUci: currentAnalyzedMove.evalBefore.bestMoveUci,
                        pvSan: currentAnalyzedMove.evalBefore.pvSan,
                        bestPvUci: currentAnalyzedMove.evalBefore.pvUci,
                        refutationMove:
                          currentAnalyzedMove.refutationMove ??
                          currentAnalyzedMove.evalAfter.bestMoveSan,
                        refutationPv:
                          currentAnalyzedMove.refutationPv ??
                          currentAnalyzedMove.evalAfter.pvSan,
                        refutationPvUci:
                          currentAnalyzedMove.refutationPvUci ??
                          currentAnalyzedMove.evalAfter.pvUci,
                        playerColor: currentAnalyzedMove.color,
                        classification: currentAnalyzedMove.classification,
                        winDrop: currentAnalyzedMove.winDrop,
                        evalBeforeCp: currentAnalyzedMove.evalBefore.cp,
                        evalBeforeMate: currentAnalyzedMove.evalBefore.mate,
                        evalAfterCp: currentAnalyzedMove.evalAfter.cp,
                        evalAfterMate: currentAnalyzedMove.evalAfter.mate,
                        openingName: parsedGame.headers.opening,
                        eco: parsedGame.headers.eco,
                        phase: currentAnalyzedMove.phase,
                        themes: currentAnalyzedMove.themes,
                        sacrificeInfo: currentAnalyzedMove.sacrificeInfo,
                      }}
                    />
                  </div>
                )}

                {currentAnalyzedMove.classification === 'great' && (
                  <p className="rounded border border-blue-400/25 bg-blue-400/5 px-2.5 py-1.5 text-[11px] text-blue-200">
                    Lance único (!) — única continuação que mantém ou vira a posição.
                  </p>
                )}

                {currentAnalyzedMove.classification !== 'best' &&
                  currentAnalyzedMove.classification !== 'book' &&
                  currentAnalyzedMove.classification !== 'brilliant' &&
                  currentAnalyzedMove.classification !== 'great' &&
                  currentAnalyzedMove.evalBefore.bestMoveSan && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1 text-xs text-zinc-400">
                          <span>Melhor:</span>
                          {currentAnalyzedMove.evalBefore.pvSan
                            .slice(0, 5)
                            .map((san, idx) => {
                              const isPreviewed =
                                activePvPreview?.stepIndex === idx;
                              return (
                                <button
                                  key={`${san}-${idx}`}
                                  type="button"
                                  onClick={() => handlePreviewPvStep(idx)}
                                  title="Visualizar este lance da linha no tabuleiro"
                                  className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition ${
                                    isPreviewed
                                      ? 'bg-emerald-500/20 font-semibold text-emerald-200 ring-1 ring-emerald-500/50'
                                      : idx === 0
                                        ? 'bg-emerald-500/10 font-semibold text-emerald-400 hover:bg-emerald-500/20'
                                        : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                                  }`}
                                >
                                  {san}
                                </button>
                              );
                            })}
                        </div>

                        <button
                          type="button"
                          onClick={handleSimulateNextPvStep}
                          className="inline-flex items-center gap-1 rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-200"
                        >
                          <Play className="h-2.5 w-2.5 fill-current text-emerald-400" />
                          {activePvPreview ? 'Avançar PV' : 'Simular melhor linha'}
                        </button>
                      </div>

                      <CoachPanel
                        cacheKey={`${parsedGame.id}:${currentAnalyzedMove.ply}`}
                        severity={currentAnalyzedMove.classification}
                        request={{
                          fen: currentAnalyzedMove.fenBefore,
                          fenAfter: currentAnalyzedMove.fenAfter,
                          moveNumber: currentAnalyzedMove.moveNumber,
                          playedSan: currentAnalyzedMove.san,
                          playedUci: currentAnalyzedMove.uci,
                          bestSan: currentAnalyzedMove.evalBefore.bestMoveSan,
                          bestUci: currentAnalyzedMove.evalBefore.bestMoveUci,
                          pvSan: currentAnalyzedMove.evalBefore.pvSan,
                          bestPvUci: currentAnalyzedMove.evalBefore.pvUci,
                          refutationMove:
                            currentAnalyzedMove.refutationMove ??
                            currentAnalyzedMove.evalAfter.bestMoveSan,
                          refutationPv:
                            currentAnalyzedMove.refutationPv ??
                            currentAnalyzedMove.evalAfter.pvSan,
                          refutationPvUci:
                            currentAnalyzedMove.refutationPvUci ??
                            currentAnalyzedMove.evalAfter.pvUci,
                          playerColor: currentAnalyzedMove.color,
                          classification: currentAnalyzedMove.classification,
                          winDrop: currentAnalyzedMove.winDrop,
                          evalBeforeCp: currentAnalyzedMove.evalBefore.cp,
                          evalBeforeMate: currentAnalyzedMove.evalBefore.mate,
                          evalAfterCp: currentAnalyzedMove.evalAfter.cp,
                          evalAfterMate: currentAnalyzedMove.evalAfter.mate,
                          openingName: parsedGame.headers.opening,
                          eco: parsedGame.headers.eco,
                          phase: currentAnalyzedMove.phase,
                          themes: currentAnalyzedMove.themes,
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
