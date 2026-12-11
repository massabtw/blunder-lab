import {
  evalToWinProbWhite,
  winProbForSide,
} from '@/lib/chess/accuracy';
import type {
  ColorSide,
  EngineEval,
  GameAnalysis,
  PuzzleItem,
  PuzzleStore,
} from '@/lib/chess/types';

const STORAGE_KEY = 'blunderlab:puzzles:v1';

export function extractPuzzles(
  analysis: GameAnalysis,
  playerColor: ColorSide,
  opening?: string
): PuzzleItem[] {
  const puzzles: PuzzleItem[] = [];

  for (const move of analysis.moves) {
    if (move.color !== playerColor) continue;
    if (move.classification !== 'blunder' && move.classification !== 'mistake') {
      continue;
    }
    if (
      !move.evalBefore.bestMoveUci ||
      move.evalBefore.bestMoveUci.toLowerCase() === move.uci.toLowerCase()
    ) {
      continue;
    }

    const prevMove = move.ply > 1 ? analysis.moves[move.ply - 2] : undefined;

    puzzles.push({
      id: `${analysis.gameId}:${playerColor}:${move.ply}`,
      gameId: analysis.gameId,
      ply: move.ply,
      moveNumber: move.moveNumber,
      playerColor,
      fenBefore: move.fenBefore,
      opponentLastMove: prevMove
        ? {
            from: prevMove.from,
            to: prevMove.to,
            san: prevMove.san,
          }
        : undefined,
      playedMoveSan: move.san,
      playedMoveUci: move.uci,
      bestMoveUci: move.evalBefore.bestMoveUci,
      bestMoveSan: move.evalBefore.bestMoveSan,
      pvUci: move.evalBefore.pvUci,
      pvSan: move.evalBefore.pvSan,
      classification: move.classification,
      phase: move.phase,
      themes: move.themes,
      winDrop: move.winDrop,
      evalBefore: move.evalBefore,
      evalAfter: move.evalAfter,
      opening,
    });
  }

  return puzzles;
}

export function isEquivalentBestMove(
  beforeEval: EngineEval,
  afterEval: EngineEval,
  playerColor: ColorSide
): boolean {
  if (afterEval.mate !== null) {
    const winningMateForPlayer =
      (playerColor === 'w' && afterEval.mate > 0) ||
      (playerColor === 'b' && afterEval.mate < 0);
    if (winningMateForPlayer) return true;
  }

  const winBefore = winProbForSide(
    evalToWinProbWhite(beforeEval),
    playerColor
  );
  const winAfter = winProbForSide(evalToWinProbWhite(afterEval), playerColor);
  return winBefore - winAfter <= 2.5;
}

export function emptyPuzzleStore(): PuzzleStore {
  return {
    records: {},
    totalAttempts: 0,
    totalSolved: 0,
  };
}

export function loadPuzzleStore(): PuzzleStore {
  if (typeof window === 'undefined') return emptyPuzzleStore();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyPuzzleStore();
    const parsed = JSON.parse(raw) as Partial<PuzzleStore>;
    return {
      records: parsed.records ?? {},
      totalAttempts: parsed.totalAttempts ?? 0,
      totalSolved: parsed.totalSolved ?? 0,
    };
  } catch {
    return emptyPuzzleStore();
  }
}

export function savePuzzleStore(store: PuzzleStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordPuzzleOutcome(
  store: PuzzleStore,
  puzzleId: string,
  solved: boolean,
  hintsUsed: number
): PuzzleStore {
  const prev = store.records[puzzleId];
  const wasAlreadySolved = Boolean(prev?.solved);

  const nextStore: PuzzleStore = {
    records: {
      ...store.records,
      [puzzleId]: {
        puzzleId,
        solved: wasAlreadySolved || solved,
        attempts: (prev?.attempts ?? 0) + 1,
        hintsUsed: Math.max(prev?.hintsUsed ?? 0, hintsUsed),
        lastPracticedAt: Date.now(),
      },
    },
    totalAttempts: store.totalAttempts + 1,
    totalSolved: store.totalSolved + (solved ? 1 : 0),
  };

  savePuzzleStore(nextStore);
  return nextStore;
}
