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
import type { CachedAnalysisEntry } from '@/lib/storage/analysisCache';

const STORAGE_KEY = 'blunderlab:puzzles:v1';

export function extractPuzzles(
  analysis: GameAnalysis,
  playerColor: ColorSide,
  meta?:
    | string
    | {
        opening?: string;
        eco?: string;
        whiteName?: string;
        blackName?: string;
      }
): PuzzleItem[] {
  const puzzles: PuzzleItem[] = [];
  const metaObj = typeof meta === 'string' ? { opening: meta } : meta ?? {};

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
      fenAfter: move.fenAfter,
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
      refutationMove: move.refutationMove ?? move.evalAfter.bestMoveSan,
      refutationPv: move.refutationPv ?? move.evalAfter.pvSan,
      classification: move.classification,
      phase: move.phase,
      themes: move.themes,
      winDrop: move.winDrop,
      evalBefore: move.evalBefore,
      evalAfter: move.evalAfter,
      opening: metaObj.opening,
      eco: metaObj.eco,
      whiteName: metaObj.whiteName,
      blackName: metaObj.blackName,
    });
  }

  return puzzles;
}

export function extractGlobalPuzzles(
  entries: CachedAnalysisEntry[]
): PuzzleItem[] {
  const byPgnHash = new Map<string, CachedAnalysisEntry>();
  for (const entry of entries) {
    const existing = byPgnHash.get(entry.pgnHash);
    if (
      !existing ||
      entry.depth > existing.depth ||
      (entry.depth === existing.depth && entry.savedAt > existing.savedAt)
    ) {
      byPgnHash.set(entry.pgnHash, entry);
    }
  }

  const orderedGames = [...byPgnHash.values()].sort(
    (a, b) => b.savedAt - a.savedAt
  );

  const seenIds = new Set<string>();
  const globalList: PuzzleItem[] = [];

  for (const entry of orderedGames) {
    const items = extractPuzzles(entry.analysis, entry.playerSide, {
      opening: entry.opening,
      eco: entry.eco,
      whiteName: entry.white,
      blackName: entry.black,
    });
    for (const item of items) {
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      globalList.push(item);
    }
  }

  return globalList;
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
