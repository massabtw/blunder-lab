'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Lightbulb,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { BoardArrow } from '@/components/board/ArrowOverlay';
import type { BoardThemeId } from '@/components/board/boardThemes';
import { CapturedMaterialBar } from '@/components/board/CapturedMaterialBar';
import {
  ChessBoard,
  type SquareHighlightKind,
} from '@/components/board/ChessBoard';
import { EvalBar } from '@/components/board/EvalBar';
import { CoachPanel } from '@/components/coach/CoachPanel';
import { playChessSound } from '@/lib/audio/chessSounds';
import { formatEvalScore } from '@/lib/chess/accuracy';
import { computeMaterialSummary } from '@/lib/chess/material';
import { parseUciMove } from '@/lib/chess/pgn';
import type {
  ColorSide,
  GameAnalysis,
  ParsedGame,
  PuzzleItem,
  PuzzleStore,
  TacticalTheme,
} from '@/lib/chess/types';
import { getStockfishClient } from '@/lib/engine/stockfishClient';
import {
  emptyPuzzleStore,
  extractGlobalPuzzles,
  extractPuzzles,
  isEquivalentBestMove,
  loadPuzzleStore,
  recordPuzzleOutcome,
} from '@/lib/puzzles/puzzleUtils';
import type { CachedAnalysisEntry } from '@/lib/storage/analysisCache';

interface PuzzleTrainerProps {
  analysis: GameAnalysis | null;
  parsedGame: ParsedGame;
  playerSide: ColorSide;
  boardTheme: BoardThemeId;
  soundEnabled: boolean;
  cachedEntries?: CachedAnalysisEntry[];
  initialThemeFilter?: TacticalTheme | null;
  onPlayerSideChange: (side: ColorSide) => void;
  onBackToReview: (ply?: number) => void;
}

type PuzzleStatus = 'idle' | 'checking' | 'wrong' | 'solved' | 'revealed';

const HINT_STEPS = [
  { level: 1, title: 'Peça certa' },
  { level: 2, title: 'Seta tática' },
  { level: 3, title: 'Linha completa' },
] as const;

export function PuzzleTrainer({
  analysis,
  parsedGame,
  playerSide,
  boardTheme,
  soundEnabled,
  cachedEntries = [],
  initialThemeFilter,
  onPlayerSideChange,
  onBackToReview,
}: PuzzleTrainerProps) {
  const [store, setStore] = useState<PuzzleStore>(emptyPuzzleStore);
  const [scope, setScope] = useState<'current' | 'global'>(() =>
    analysis ? 'current' : 'global'
  );
  const [onlyUnsolved, setOnlyUnsolved] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [status, setStatus] = useState<PuzzleStatus>('idle');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [solvedMoveSan, setSolvedMoveSan] = useState<string | null>(null);
  const [displayFen, setDisplayFen] = useState<string | null>(null);
  const [selectedTheme, setSelectedTheme] = useState<TacticalTheme | 'all'>(
    () => initialThemeFilter ?? 'all'
  );
  const [showThemeHint, setShowThemeHint] = useState(false);

  const checkAbortRef = useRef<AbortController | null>(null);
  const pvTimersRef = useRef<number[]>([]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setStore(loadPuzzleStore());
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const globalPuzzles = useMemo(
    () => extractGlobalPuzzles(cachedEntries),
    [cachedEntries]
  );

  const effectiveScope: 'current' | 'global' =
    scope === 'current' && analysis ? 'current' : 'global';

  const rawPuzzles = useMemo<PuzzleItem[]>(() => {
    const raw =
      effectiveScope === 'global'
        ? globalPuzzles
        : analysis
          ? extractPuzzles(analysis, playerSide, {
              opening: parsedGame.headers.opening,
              eco: parsedGame.headers.eco,
              whiteName: parsedGame.headers.white,
              blackName: parsedGame.headers.black,
            })
          : [];
    const currentStore = loadPuzzleStore();
    return [...raw].sort((a, b) => {
      const aSolved = currentStore.records[a.id]?.solved ? 1 : 0;
      const bSolved = currentStore.records[b.id]?.solved ? 1 : 0;
      if (aSolved !== bSolved) return aSolved - bSolved;
      if (effectiveScope === 'current') {
        return a.ply - b.ply;
      }
      return 0;
    });
  }, [
    effectiveScope,
    globalPuzzles,
    analysis,
    playerSide,
    parsedGame.headers.opening,
    parsedGame.headers.eco,
    parsedGame.headers.white,
    parsedGame.headers.black,
  ]);

  const unsolvedScopedPuzzles = useMemo(() => {
    if (!onlyUnsolved) return rawPuzzles;
    return rawPuzzles.filter((p) => !store.records[p.id]?.solved);
  }, [rawPuzzles, onlyUnsolved, store.records]);

  const themeCounts = useMemo(() => {
    const map = new Map<TacticalTheme, number>();
    for (const p of unsolvedScopedPuzzles) {
      for (const t of p.themes) {
        map.set(t, (map.get(t) ?? 0) + 1);
      }
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [unsolvedScopedPuzzles]);

  const effectiveTheme: TacticalTheme | 'all' =
    selectedTheme === 'all' || themeCounts.some(([t]) => t === selectedTheme)
      ? selectedTheme
      : 'all';

  const puzzles = useMemo<PuzzleItem[]>(() => {
    if (effectiveTheme === 'all') return unsolvedScopedPuzzles;
    return unsolvedScopedPuzzles.filter((p) =>
      p.themes.includes(effectiveTheme)
    );
  }, [unsolvedScopedPuzzles, effectiveTheme]);

  const activePuzzle =
    puzzles[Math.min(currentIndex, Math.max(0, puzzles.length - 1))] ?? null;

  const clearPvTimers = () => {
    for (const id of pvTimersRef.current) {
      window.clearTimeout(id);
    }
    pvTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      checkAbortRef.current?.abort();
      clearPvTimers();
    };
  }, []);

  function resetPuzzleState() {
    checkAbortRef.current?.abort();
    clearPvTimers();
    setHintLevel(0);
    setStatus('idle');
    setFeedback(null);
    setSolvedMoveSan(null);
    setDisplayFen(null);
    setShowThemeHint(false);
  }

  function goToPuzzle(nextIdx: number) {
    if (puzzles.length === 0) return;
    const bounded = (nextIdx + puzzles.length) % puzzles.length;
    resetPuzzleState();
    setCurrentIndex(bounded);
  }

  function playPvLine(puzzle: PuzzleItem) {
    clearPvTimers();
    if (puzzle.pvUci.length === 0) return;

    const chess = new Chess(puzzle.fenBefore);
    const steps: string[] = [];

    for (const uci of puzzle.pvUci.slice(0, 4)) {
      const parsed = parseUciMove(uci);
      if (!parsed) break;
      try {
        const res = chess.move(parsed);
        if (!res) break;
        steps.push(chess.fen());
      } catch {
        break;
      }
    }

    steps.forEach((fenStep, idx) => {
      const timer = window.setTimeout(() => {
        setDisplayFen(fenStep);
      }, idx * 650);
      pvTimersRef.current.push(timer);
    });
  }

  function handleNextHint() {
    if (!activePuzzle || status === 'checking') return;
    const nextLevel = Math.min(3, hintLevel + 1) as 1 | 2 | 3;
    setHintLevel(nextLevel);

    if (nextLevel === 3) {
      setStatus('revealed');
      setFeedback(
        `Solução: ${activePuzzle.bestMoveSan}. Reproduzindo a continuação principal.`
      );
      playPvLine(activePuzzle);
    }
  }

  async function handleAttemptMove(move: {
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
  }) {
    if (
      !activePuzzle ||
      status === 'checking' ||
      status === 'solved' ||
      status === 'revealed'
    ) {
      return;
    }

    const chess = new Chess(activePuzzle.fenBefore);
    let played;
    try {
      played = chess.move(move);
    } catch {
      return;
    }
    if (!played) return;

    const playedUci = `${played.from}${played.to}${played.promotion ?? ''}`;
    const fenAfterAttempt = chess.fen();

    // 1. Exact match with Stockfish best move -> instant success
    if (playedUci.toLowerCase() === activePuzzle.bestMoveUci.toLowerCase()) {
      setDisplayFen(fenAfterAttempt);
      setSolvedMoveSan(played.san);
      setStatus('solved');
      setFeedback(
        `Excelente! ${played.san} é o melhor lance (${formatEvalScore(activePuzzle.evalBefore)}).`
      );
      playChessSound('puzzle-success', soundEnabled);
      setStore((prev) =>
        recordPuzzleOutcome(prev, activePuzzle.id, true, hintLevel)
      );
      return;
    }

    // 2. Played the exact blunder from the game -> instant wrong feedback
    if (playedUci.toLowerCase() === activePuzzle.playedMoveUci.toLowerCase()) {
      setStatus('wrong');
      setFeedback(
        `${played.san} foi exatamente o erro da partida (${activePuzzle.classification === 'blunder' ? 'blunder' : 'mistake'}). Tente encontrar uma resposta melhor.`
      );
      playChessSound('puzzle-error', soundEnabled);
      setStore((prev) =>
        recordPuzzleOutcome(prev, activePuzzle.id, false, hintLevel)
      );
      return;
    }

    // 3. Check alternative move quickly at depth 10 via Stockfish Worker
    checkAbortRef.current?.abort();
    const controller = new AbortController();
    checkAbortRef.current = controller;

    setDisplayFen(fenAfterAttempt);
    setStatus('checking');
    setFeedback(`Verificando alternativa ${played.san} (depth 10)...`);

    try {
      const afterEval = await getStockfishClient().evaluatePosition(
        fenAfterAttempt,
        10,
        controller.signal
      );
      if (controller.signal.aborted) return;

      if (
        isEquivalentBestMove(
          activePuzzle.evalBefore,
          afterEval,
          activePuzzle.playerColor
        )
      ) {
        setSolvedMoveSan(played.san);
        setStatus('solved');
        setFeedback(
          `Boa! ${played.san} mantém a vantagem (${formatEvalScore(afterEval)}). Melhor da engine: ${activePuzzle.bestMoveSan}.`
        );
        playChessSound('puzzle-success', soundEnabled);
        setStore((prev) =>
          recordPuzzleOutcome(prev, activePuzzle.id, true, hintLevel)
        );
      } else {
        setDisplayFen(null);
        setStatus('wrong');
        setFeedback(
          `${played.san} deixa a avaliação cair para ${formatEvalScore(afterEval)}. Tente novamente ou peça uma dica.`
        );
        playChessSound('puzzle-error', soundEnabled);
        setStore((prev) =>
          recordPuzzleOutcome(prev, activePuzzle.id, false, hintLevel)
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setDisplayFen(null);
      setStatus('wrong');
      playChessSound('puzzle-error', soundEnabled);
      setFeedback('Não foi possível validar o lance alternativo.');
    }
  }

  const arrows: BoardArrow[] = useMemo(() => {
    if (!activePuzzle) return [];
    const list: BoardArrow[] = [];

    if (!displayFen && activePuzzle.opponentLastMove) {
      list.push({
        from: activePuzzle.opponentLastMove.from,
        to: activePuzzle.opponentLastMove.to,
        kind: 'opponent',
      });
    }

    if (hintLevel >= 2 || status === 'solved' || status === 'revealed') {
      const best = parseUciMove(activePuzzle.bestMoveUci);
      if (best) {
        list.push({
          from: best.from,
          to: best.to,
          kind: 'best',
        });
      }
    }

    return list;
  }, [activePuzzle, displayFen, hintLevel, status]);

  const highlightedSquares: Record<string, SquareHighlightKind> = useMemo(() => {
    if (!activePuzzle) return {};
    if (hintLevel >= 1 && status !== 'solved' && status !== 'revealed') {
      const best = parseUciMove(activePuzzle.bestMoveUci);
      if (best) {
        return { [best.from]: 'hint' };
      }
    }
    return {};
  }, [activePuzzle, hintLevel, status]);

  const boardFen =
    displayFen ?? activePuzzle?.fenBefore ?? parsedGame.initialFen;
  const boardOrientation = activePuzzle?.playerColor ?? playerSide;
  const material = useMemo(
    () => computeMaterialSummary(boardFen),
    [boardFen]
  );

  const accuracyRate =
    store.totalAttempts > 0
      ? Math.round((store.totalSolved / store.totalAttempts) * 100)
      : 0;
  const solvedInThisGame = puzzles.filter((p) => store.records[p.id]?.solved).length;
  const sessionPct =
    puzzles.length > 0
      ? Math.round(((currentIndex + 1) / puzzles.length) * 100)
      : 0;

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
      {/* Center Stage: Board */}
      <section className="flex min-w-0 flex-1 flex-col items-center justify-center bg-[#0b0b0f] px-4 py-4 lg:overflow-hidden lg:px-6 lg:py-4">
        <div className="flex w-full max-w-[600px] flex-col gap-2.5 lg:max-w-[min(640px,calc(100vh-195px))]">
          {/* Top Player Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-600 ${
                  boardOrientation === 'w' ? 'bg-zinc-900' : 'bg-zinc-100'
                }`}
              />
              <span className="truncate font-medium text-zinc-200">
                {boardOrientation === 'w'
                  ? activePuzzle?.blackName ?? parsedGame.headers.black
                  : activePuzzle?.whiteName ?? parsedGame.headers.white}
              </span>
              <CapturedMaterialBar
                capturedPieces={
                  boardOrientation === 'w'
                    ? material.capturedByBlack
                    : material.capturedByWhite
                }
                pieceColor={boardOrientation === 'w' ? 'w' : 'b'}
                advantage={
                  boardOrientation === 'w'
                    ? material.blackAdvantage
                    : material.whiteAdvantage
                }
              />
            </div>

            {activePuzzle && (
              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  activePuzzle.classification === 'blunder'
                    ? 'border-red-500/40 bg-red-500/10 text-red-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                }`}
              >
                {activePuzzle.classification} (-{activePuzzle.winDrop.toFixed(0)}%)
              </span>
            )}
          </div>

          {/* EvalBar + ChessBoard */}
          <div className="flex items-stretch gap-2.5">
            <div className="w-6 shrink-0">
              <EvalBar
                evaluation={
                  activePuzzle && (status === 'solved' || status === 'revealed')
                    ? activePuzzle.evalBefore
                    : null
                }
                orientation={boardOrientation}
              />
            </div>
            <div className="flex-1">
              <ChessBoard
                fen={boardFen}
                orientation={boardOrientation}
                theme={boardTheme}
                interactive={
                  Boolean(activePuzzle) &&
                  status !== 'checking' &&
                  status !== 'solved' &&
                  status !== 'revealed'
                }
                lastMove={
                  !displayFen && activePuzzle?.opponentLastMove
                    ? {
                        from: activePuzzle.opponentLastMove.from,
                        to: activePuzzle.opponentLastMove.to,
                      }
                    : null
                }
                arrows={arrows}
                highlightedSquares={highlightedSquares}
                onMove={handleAttemptMove}
              />
            </div>
          </div>

          {/* Bottom Player Strip */}
          <div className="flex items-center justify-between text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-600 ${
                  boardOrientation === 'w' ? 'bg-zinc-100' : 'bg-zinc-900'
                }`}
              />
              <span className="truncate font-medium text-zinc-200">
                {boardOrientation === 'w'
                  ? activePuzzle?.whiteName ?? parsedGame.headers.white
                  : activePuzzle?.blackName ?? parsedGame.headers.black}
              </span>
              <CapturedMaterialBar
                capturedPieces={
                  boardOrientation === 'w'
                    ? material.capturedByWhite
                    : material.capturedByBlack
                }
                pieceColor={boardOrientation === 'w' ? 'b' : 'w'}
                advantage={
                  boardOrientation === 'w'
                    ? material.whiteAdvantage
                    : material.blackAdvantage
                }
              />
            </div>
            <span className="font-mono text-[11px] text-zinc-500">
              {activePuzzle
                ? `Lance ${activePuzzle.moveNumber}${
                    activePuzzle.playerColor === 'w' ? '.' : '...'
                  } (${activePuzzle.playerColor === 'w' ? 'Brancas' : 'Pretas'})`
                : 'Treino'}
            </span>
          </div>
        </div>
      </section>

      {/* Right Inspector: Session Progress, Feedback, Progressive Hints & Queue */}
      <aside className="flex w-full shrink-0 flex-col border-t border-zinc-800 bg-[#09090b] lg:h-full lg:w-[390px] lg:overflow-y-auto lg:border-l lg:border-t-0 xl:w-[416px]">
        {/* Top bar: Back + Scope & Side Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
          <button
            type="button"
            onClick={() => onBackToReview(activePuzzle?.ply)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 transition hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar à revisão
          </button>

          <div className="flex items-center gap-1.5">
            {analysis && (
              <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    resetPuzzleState();
                    setCurrentIndex(0);
                    setScope('current');
                  }}
                  className={`rounded px-2 py-0.5 transition ${
                    effectiveScope === 'current'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Partida Atual
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetPuzzleState();
                    setCurrentIndex(0);
                    setScope('global');
                  }}
                  className={`rounded px-2 py-0.5 transition ${
                    effectiveScope === 'global'
                      ? 'bg-emerald-500/15 text-emerald-200'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Banco Global ({globalPuzzles.length})
                </button>
              </div>
            )}

            {effectiveScope === 'current' && (
              <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    resetPuzzleState();
                    setCurrentIndex(0);
                    onPlayerSideChange('w');
                  }}
                  className={`rounded px-2 py-0.5 transition ${
                    playerSide === 'w'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Brancas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetPuzzleState();
                    setCurrentIndex(0);
                    onPlayerSideChange('b');
                  }}
                  className={`rounded px-2 py-0.5 transition ${
                    playerSide === 'b'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Pretas
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Session Progress Header */}
        <div className="border-b border-zinc-800 bg-[#0b0b0f] px-4 py-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono font-medium tabular-nums text-zinc-200">
              {puzzles.length > 0
                ? `Puzzle ${currentIndex + 1} de ${puzzles.length}`
                : 'Sem puzzles'}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-400">
              <span className="font-semibold text-emerald-400">
                {accuracyRate}%
              </span>{' '}
              acerto · {solvedInThisGame}/{puzzles.length}{' '}
              {effectiveScope === 'global' ? 'no banco' : 'na partida'}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all duration-300 ease-out"
              style={{ width: `${sessionPct}%` }}
            />
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => {
                resetPuzzleState();
                setCurrentIndex(0);
                setOnlyUnsolved((prev) => !prev);
              }}
              className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                onlyUnsolved
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Apenas não resolvidos
            </button>

            {themeCounts.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    resetPuzzleState();
                    setCurrentIndex(0);
                    setSelectedTheme('all');
                  }}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                    effectiveTheme === 'all'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Todos ({unsolvedScopedPuzzles.length})
                </button>
                {themeCounts.map(([theme, count]) => (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => {
                      resetPuzzleState();
                      setCurrentIndex(0);
                      setSelectedTheme(theme);
                    }}
                    className={`rounded border px-2 py-0.5 text-[10px] font-medium transition ${
                      effectiveTheme === theme
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {theme} ({count})
                  </button>
                ))}
              </>
            )}
          </div>
        </div>

        {!activePuzzle ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-sm font-medium text-zinc-200">
              Nenhum blunder ou mistake encontrado para as{' '}
              {playerSide === 'w' ? 'Brancas' : 'Pretas'}.
            </p>
            <p className="mt-1.5 text-xs text-zinc-500">
              Alterne o lado acima ou selecione outra partida na biblioteca.
            </p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col justify-between">
            <div className="space-y-3.5 p-4">
              {/* Queue Navigation + Context */}
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  Encontre o melhor lance
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => goToPuzzle(currentIndex - 1)}
                    aria-label="Puzzle anterior"
                    className="rounded-md border border-zinc-800 bg-zinc-950 p-1 text-zinc-300 transition hover:bg-zinc-900"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPuzzle(currentIndex + 1)}
                    aria-label="Próximo puzzle"
                    className="rounded-md border border-zinc-800 bg-zinc-950 p-1 text-zinc-300 transition hover:bg-zinc-900"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="rounded-md border border-zinc-800 bg-zinc-950/80 p-3 text-xs leading-relaxed text-zinc-300">
                {activePuzzle.opponentLastMove ? (
                  <p>
                    Após{' '}
                    <span className="font-mono font-semibold text-zinc-100">
                      {activePuzzle.opponentLastMove.san}
                    </span>
                    , na partida foi jogado{' '}
                    <span className="font-mono font-semibold text-red-400">
                      {activePuzzle.playedMoveSan}
                    </span>
                    . Jogue a melhor resposta no tabuleiro.
                  </p>
                ) : (
                  <p>
                    Na partida foi jogado{' '}
                    <span className="font-mono font-semibold text-red-400">
                      {activePuzzle.playedMoveSan}
                    </span>
                    . Encontre a resposta mais forte.
                  </p>
                )}

                {activePuzzle.themes.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2">
                    {showThemeHint ||
                    status === 'solved' ||
                    status === 'revealed' ? (
                      activePuzzle.themes.map((t) => (
                        <span
                          key={t}
                          className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200"
                        >
                          {t}
                        </span>
                      ))
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowThemeHint(true)}
                        className="text-[10px] font-medium text-zinc-400 underline decoration-zinc-700 underline-offset-2 transition hover:text-zinc-200"
                      >
                        Ver tema tático
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Reserved-height smooth Feedback Slot */}
              <div
                className={`flex min-h-[60px] items-center gap-2.5 rounded-md border px-3 py-2.5 text-xs transition-all duration-200 ${
                  status === 'solved'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : status === 'wrong'
                      ? 'border-red-500/40 bg-red-500/10 text-red-200'
                      : status === 'checking'
                        ? 'border-sky-500/40 bg-sky-500/10 text-sky-200'
                        : status === 'revealed'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          : 'border-zinc-800/80 bg-zinc-950/40 text-zinc-500'
                }`}
              >
                {status === 'solved' && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                )}
                {status === 'wrong' && (
                  <XCircle className="h-4 w-4 shrink-0 text-red-400" />
                )}
                {status === 'checking' && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-400" />
                )}
                {status === 'revealed' && (
                  <Eye className="h-4 w-4 shrink-0 text-amber-400" />
                )}
                <span>
                  {feedback ??
                    'Clique ou arraste uma peça para testar sua resposta.'}
                </span>
              </div>

              {/* Progressive Hint Stepper Cards */}
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-1.5">
                  {HINT_STEPS.map((step) => {
                    const unlocked = hintLevel >= step.level;
                    return (
                      <div
                        key={step.level}
                        className={`rounded-md border px-2 py-1.5 text-center transition ${
                          unlocked
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                            : 'border-zinc-800/80 bg-zinc-950 text-zinc-500'
                        }`}
                      >
                        <div className="font-mono text-[10px] font-semibold">
                          Dica {step.level}
                        </div>
                        <div className="text-[10px]">{step.title}</div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {status !== 'solved' && status !== 'revealed' && (
                    <button
                      type="button"
                      onClick={handleNextHint}
                      disabled={status === 'checking' || hintLevel >= 3}
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                    >
                      <Lightbulb className="h-3.5 w-3.5" />
                      {hintLevel === 0 && 'Dica 1: Destacar peça'}
                      {hintLevel === 1 && 'Dica 2: Mostrar seta'}
                      {hintLevel === 2 && 'Dica 3: Ver continuação'}
                      {hintLevel >= 3 && 'Solução exibida'}
                    </button>
                  )}

                  {(status === 'solved' ||
                    status === 'revealed' ||
                    status === 'wrong') && (
                    <button
                      type="button"
                      onClick={resetPuzzleState}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Tentar novamente
                    </button>
                  )}

                  {(status === 'solved' || status === 'revealed') &&
                    puzzles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => goToPuzzle(currentIndex + 1)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/30"
                      >
                        Próximo puzzle
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                </div>
              </div>

              {/* Solution summary + Coach when solved/revealed */}
              {(status === 'solved' || status === 'revealed') && (
                <div className="space-y-2.5">
                  <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-300">
                    <div>
                      <span className="text-zinc-500">Melhor lance: </span>
                      <span className="font-semibold text-emerald-400">
                        {solvedMoveSan ?? activePuzzle.bestMoveSan}
                      </span>
                    </div>
                    {activePuzzle.pvSan.length > 0 && (
                      <div className="mt-1 text-[11px] text-zinc-500">
                        Linha: {activePuzzle.pvSan.slice(0, 6).join(' ')}
                      </div>
                    )}
                  </div>

                  <CoachPanel
                    cacheKey={`puzzle:${activePuzzle.id}`}
                    severity={activePuzzle.classification}
                    buttonLabel="Explicar erro com Coach"
                    request={{
                      fen: activePuzzle.fenBefore,
                      fenAfter: activePuzzle.fenAfter,
                      moveNumber: activePuzzle.moveNumber,
                      playedSan: activePuzzle.playedMoveSan,
                      playedUci: activePuzzle.playedMoveUci,
                      bestSan: activePuzzle.bestMoveSan,
                      bestUci: activePuzzle.bestMoveUci,
                      pvSan: activePuzzle.pvSan,
                      bestPvUci: activePuzzle.pvUci,
                      refutationMove:
                        activePuzzle.refutationMove ??
                        activePuzzle.evalAfter.bestMoveSan,
                      refutationPv:
                        activePuzzle.refutationPv ??
                        activePuzzle.evalAfter.pvSan,
                      refutationPvUci: activePuzzle.evalAfter.pvUci,
                      playerColor: activePuzzle.playerColor,
                      classification: activePuzzle.classification,
                      winDrop: activePuzzle.winDrop,
                      evalBeforeCp: activePuzzle.evalBefore.cp,
                      evalBeforeMate: activePuzzle.evalBefore.mate,
                      evalAfterCp: activePuzzle.evalAfter.cp,
                      evalAfterMate: activePuzzle.evalAfter.mate,
                      openingName: activePuzzle.opening ?? parsedGame.headers.opening,
                      eco: activePuzzle.eco ?? parsedGame.headers.eco,
                      phase: activePuzzle.phase,
                      themes: activePuzzle.themes,
                    }}
                  />
                </div>
              )}
            </div>

            {/* Puzzle Queue Chips */}
            <div className="border-t border-zinc-800 px-4 py-3">
              <div className="mb-2 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                <span>Fila de revisão ({puzzles.length})</span>
                <span className="font-mono tabular-nums text-zinc-400">
                  Total: {store.totalSolved} resolvidos
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {puzzles.map((p, idx) => {
                  const rec = store.records[p.id];
                  const isCurrent = idx === currentIndex;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => goToPuzzle(idx)}
                      className={`rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums transition ${
                        isCurrent
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                          : rec?.solved
                            ? 'border-zinc-800 bg-zinc-900/80 text-emerald-400'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {p.moveNumber}
                      {p.playerColor === 'w' ? '.' : '...'}
                      {p.playedMoveSan}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </aside>
    </main>
  );
}
