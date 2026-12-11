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
import {
  ChessBoard,
  type SquareHighlightKind,
} from '@/components/board/ChessBoard';
import { EvalBar } from '@/components/board/EvalBar';
import { formatEvalScore } from '@/lib/chess/accuracy';
import { parseUciMove } from '@/lib/chess/pgn';
import type {
  ColorSide,
  GameAnalysis,
  ParsedGame,
  PuzzleItem,
  PuzzleStore,
} from '@/lib/chess/types';
import { getStockfishClient } from '@/lib/engine/stockfishClient';
import { CoachPanel } from '@/components/coach/CoachPanel';
import {
  emptyPuzzleStore,
  extractPuzzles,
  isEquivalentBestMove,
  loadPuzzleStore,
  recordPuzzleOutcome,
} from '@/lib/puzzles/puzzleUtils';

interface PuzzleTrainerProps {
  analysis: GameAnalysis;
  parsedGame: ParsedGame;
  playerSide: ColorSide;
  onPlayerSideChange: (side: ColorSide) => void;
  onBackToReview: (ply?: number) => void;
}

type PuzzleStatus = 'idle' | 'checking' | 'wrong' | 'solved' | 'revealed';

export function PuzzleTrainer({
  analysis,
  parsedGame,
  playerSide,
  onPlayerSideChange,
  onBackToReview,
}: PuzzleTrainerProps) {
  const [store, setStore] = useState<PuzzleStore>(emptyPuzzleStore);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [status, setStatus] = useState<PuzzleStatus>('idle');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [solvedMoveSan, setSolvedMoveSan] = useState<string | null>(null);
  const [displayFen, setDisplayFen] = useState<string | null>(null);

  const checkAbortRef = useRef<AbortController | null>(null);
  const pvTimersRef = useRef<number[]>([]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setStore(loadPuzzleStore());
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const puzzles = useMemo<PuzzleItem[]>(() => {
    const raw = extractPuzzles(
      analysis,
      playerSide,
      parsedGame.headers.opening
    );
    const currentStore = loadPuzzleStore();
    return [...raw].sort((a, b) => {
      const aSolved = currentStore.records[a.id]?.solved ? 1 : 0;
      const bSolved = currentStore.records[b.id]?.solved ? 1 : 0;
      if (aSolved !== bSolved) return aSolved - bSolved;
      return a.ply - b.ply;
    });
  }, [analysis, playerSide, parsedGame.headers.opening]);

  const activePuzzle = puzzles[Math.min(currentIndex, Math.max(0, puzzles.length - 1))] ?? null;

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
        setStore((prev) =>
          recordPuzzleOutcome(prev, activePuzzle.id, true, hintLevel)
        );
      } else {
        setDisplayFen(null);
        setStatus('wrong');
        setFeedback(
          `${played.san} deixa a avaliação cair para ${formatEvalScore(afterEval)}. Tente novamente ou peça uma dica.`
        );
        setStore((prev) =>
          recordPuzzleOutcome(prev, activePuzzle.id, false, hintLevel)
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setDisplayFen(null);
      setStatus('wrong');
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

  const accuracyRate =
    store.totalAttempts > 0
      ? Math.round((store.totalSolved / store.totalAttempts) * 100)
      : 0;
  const solvedInThisGame = puzzles.filter((p) => store.records[p.id]?.solved).length;

  return (
    <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px]">
      {/* Left: Board */}
      <section className="flex flex-col items-center justify-center border-b border-zinc-800 px-4 py-4 lg:border-b-0 lg:border-r lg:px-6 lg:py-6">
        <div className="flex w-full max-w-[600px] flex-col gap-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-300">
              {activePuzzle
                ? `Lance ${activePuzzle.moveNumber}${
                    activePuzzle.playerColor === 'w' ? '.' : '...'
                  } — Encontre o melhor lance das ${
                    activePuzzle.playerColor === 'w' ? 'Brancas' : 'Pretas'
                  }`
                : 'Treinar Meus Erros'}
            </span>
            {activePuzzle && (
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                  activePuzzle.classification === 'blunder'
                    ? 'border-red-500/40 bg-red-500/10 text-red-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                }`}
              >
                {activePuzzle.classification} (-{activePuzzle.winDrop.toFixed(0)}%)
              </span>
            )}
          </div>

          <div className="flex items-stretch gap-2.5">
            <div className="w-7 shrink-0">
              <EvalBar
                evaluation={
                  activePuzzle && (status === 'solved' || status === 'revealed')
                    ? activePuzzle.evalBefore
                    : null
                }
                orientation={activePuzzle?.playerColor ?? playerSide}
              />
            </div>
            <div className="flex-1">
              <ChessBoard
                fen={
                  displayFen ??
                  activePuzzle?.fenBefore ??
                  parsedGame.initialFen
                }
                orientation={activePuzzle?.playerColor ?? playerSide}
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
        </div>
      </section>

      {/* Right: Puzzle Controls & Stats */}
      <aside className="flex flex-col bg-[#09090b]">
        {/* Top controls & side selector */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <button
            type="button"
            onClick={() => onBackToReview(activePuzzle?.ply)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar à revisão
          </button>

          <div className="flex items-center rounded border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                resetPuzzleState();
                setCurrentIndex(0);
                onPlayerSideChange('w');
              }}
              className={`rounded-sm px-2 py-0.5 transition ${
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
              className={`rounded-sm px-2 py-0.5 transition ${
                playerSide === 'b'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Pretas
            </button>
          </div>
        </div>

        {/* Session & Persisted Stats */}
        <div className="grid grid-cols-3 divide-x divide-zinc-800 border-b border-zinc-800 text-center">
          <div className="px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              Nesta partida
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-zinc-100">
              {solvedInThisGame}/{puzzles.length}
            </div>
          </div>
          <div className="px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              Resolvidos
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-400">
              {store.totalSolved}
            </div>
          </div>
          <div className="px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              Taxa de acerto
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-zinc-100">
              {accuracyRate}%
            </div>
          </div>
        </div>

        {!activePuzzle ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
            <p className="text-sm font-medium text-zinc-200">
              Nenhum blunder ou mistake encontrado para as{' '}
              {playerSide === 'w' ? 'Brancas' : 'Pretas'}.
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Alterne o lado acima ou importe outra partida para treinar erros.
            </p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col justify-between">
            <div className="space-y-4 p-4">
              {/* Queue Header */}
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs tabular-nums text-zinc-400">
                  Puzzle {currentIndex + 1} de {puzzles.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => goToPuzzle(currentIndex - 1)}
                    aria-label="Puzzle anterior"
                    className="rounded border border-zinc-800 bg-zinc-950 p-1 text-zinc-300 hover:bg-zinc-900"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPuzzle(currentIndex + 1)}
                    aria-label="Próximo puzzle"
                    className="rounded border border-zinc-800 bg-zinc-950 p-1 text-zinc-300 hover:bg-zinc-900"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Context */}
              <div className="rounded border border-zinc-800 bg-zinc-950/70 p-3 text-xs leading-relaxed text-zinc-300">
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
                    . Encontre o melhor lance no tabuleiro.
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
              </div>

              {/* Feedback Banner */}
              {feedback && (
                <div
                  className={`flex items-start gap-2 rounded border p-3 text-xs ${
                    status === 'solved'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : status === 'wrong'
                        ? 'border-red-500/40 bg-red-500/10 text-red-200'
                        : status === 'checking'
                          ? 'border-sky-500/40 bg-sky-500/10 text-sky-200'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  {status === 'solved' && (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  )}
                  {status === 'wrong' && (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  )}
                  {status === 'checking' && (
                    <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-sky-400" />
                  )}
                  {status === 'revealed' && (
                    <Eye className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  )}
                  <span>{feedback}</span>
                </div>
              )}

              {/* Actions: Progressive Hints & Retry / Next */}
              <div className="flex flex-wrap items-center gap-2">
                {status !== 'solved' && status !== 'revealed' && (
                  <button
                    type="button"
                    onClick={handleNextHint}
                    disabled={status === 'checking' || hintLevel >= 3}
                    className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    {hintLevel === 0 && 'Dica 1: Destacar peça'}
                    {hintLevel === 1 && 'Dica 2: Mostrar seta'}
                    {hintLevel === 2 && 'Dica 3: Ver continuação'}
                    {hintLevel >= 3 && 'Solução exibida'}
                  </button>
                )}

                {(status === 'solved' || status === 'revealed' || status === 'wrong') && (
                  <button
                    type="button"
                    onClick={resetPuzzleState}
                    className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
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
                      className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                    >
                      Próximo puzzle
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  )}
              </div>

              {/* Solution summary when solved/revealed */}
              {(status === 'solved' || status === 'revealed') && (
                <div className="space-y-3">
                  <div className="rounded border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-300">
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
                    buttonLabel="Explicar erro com Coach"
                    request={{
                      fen: activePuzzle.fenBefore,
                      playedSan: activePuzzle.playedMoveSan,
                      playedUci: activePuzzle.playedMoveUci,
                      bestSan: activePuzzle.bestMoveSan,
                      bestUci: activePuzzle.bestMoveUci,
                      pvSan: activePuzzle.pvSan,
                      playerColor: activePuzzle.playerColor,
                      classification: activePuzzle.classification,
                      winDrop: activePuzzle.winDrop,
                      evalBeforeCp: activePuzzle.evalBefore.cp,
                      evalBeforeMate: activePuzzle.evalBefore.mate,
                      evalAfterCp: activePuzzle.evalAfter.cp,
                      evalAfterMate: activePuzzle.evalAfter.mate,
                    }}
                  />
                </div>
              )}
            </div>

            {/* Puzzle Queue Chips */}
            <div className="border-t border-zinc-800 px-4 py-3">
              <div className="mb-2 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Fila de revisão ({puzzles.length})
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
                      className={`rounded border px-2 py-1 font-mono text-[11px] tabular-nums transition ${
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
