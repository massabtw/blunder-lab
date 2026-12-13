import { Chess } from 'chess.js';
import type { ColorSide } from '../chess/types.ts';

const DRILL_STORAGE_KEY = 'blunderlab:opening-drill:v1';

export interface OpeningLineStep {
  ply: number; // 1-based
  san: string;
  from: string;
  to: string;
  promotion?: string;
  fen: string;
  color: ColorSide;
  captured?: string;
  isCheck: boolean;
}

export interface DrillEvaluationResult {
  correct: boolean;
  completedLine: boolean;
  nextPly: number;
  expectedMove: OpeningLineStep | null;
}

export interface OpeningMasteryRecord {
  openingId: string;
  attempts: number;
  firstTryCorrect: number;
  completedRuns: number;
  masteryPct: number;
  lastPracticedAt: number;
}

export type OpeningDrillStore = Record<string, OpeningMasteryRecord>;

export function buildOpeningLineSteps(moves: string[]): OpeningLineStep[] {
  const chess = new Chess();
  const steps: OpeningLineStep[] = [];

  for (let i = 0; i < moves.length; i += 1) {
    try {
      const res = chess.move(moves[i]);
      if (!res) break;
      steps.push({
        ply: i + 1,
        san: res.san,
        from: res.from,
        to: res.to,
        promotion: res.promotion,
        fen: chess.fen(),
        color: res.color,
        captured: res.captured,
        isCheck: chess.inCheck(),
      });
    } catch {
      break;
    }
  }

  return steps;
}

export function isPlayerTurnAtPly(ply: number, playerSide: ColorSide): boolean {
  const sideToMove: ColorSide = ply % 2 === 0 ? 'w' : 'b';
  return sideToMove === playerSide;
}

export function evaluateDrillAttempt(
  steps: OpeningLineStep[],
  currentPly: number,
  attempt: { from: string; to: string; promotion?: string }
): DrillEvaluationResult {
  const expectedMove = steps[currentPly] ?? null;
  if (!expectedMove) {
    return {
      correct: false,
      completedLine: currentPly >= steps.length,
      nextPly: currentPly,
      expectedMove: null,
    };
  }

  const sameSquares =
    expectedMove.from === attempt.from && expectedMove.to === attempt.to;
  const samePromo =
    (expectedMove.promotion ?? undefined) === (attempt.promotion ?? undefined);

  if (sameSquares && samePromo) {
    const nextPly = currentPly + 1;
    return {
      correct: true,
      completedLine: nextPly >= steps.length,
      nextPly,
      expectedMove,
    };
  }

  return {
    correct: false,
    completedLine: false,
    nextPly: currentPly,
    expectedMove,
  };
}

export function computeOpeningMastery(
  attempts: number,
  firstTryCorrect: number,
  completedRuns: number
): number {
  if (attempts <= 0) return 0;
  const baseRatio = Math.max(0, Math.min(1, firstTryCorrect / attempts));
  const completionBonus = completedRuns > 0 ? 5 : 0;
  const raw = Math.round(baseRatio * 95 + (baseRatio >= 1 ? 5 : completionBonus));
  return Math.max(0, Math.min(100, raw));
}

export function loadOpeningDrillStore(): OpeningDrillStore {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DRILL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as OpeningDrillStore;
  } catch {
    return {};
  }
}

export function saveOpeningDrillStore(store: OpeningDrillStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DRILL_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordDrillStepOutcome(
  store: OpeningDrillStore,
  openingId: string,
  outcome: { firstTry: boolean; completedLine: boolean }
): OpeningDrillStore {
  const existing = store[openingId] ?? {
    openingId,
    attempts: 0,
    firstTryCorrect: 0,
    completedRuns: 0,
    masteryPct: 0,
    lastPracticedAt: 0,
  };

  const attempts = existing.attempts + 1;
  const firstTryCorrect = existing.firstTryCorrect + (outcome.firstTry ? 1 : 0);
  const completedRuns = existing.completedRuns + (outcome.completedLine ? 1 : 0);
  const masteryPct = computeOpeningMastery(
    attempts,
    firstTryCorrect,
    completedRuns
  );

  const next: OpeningDrillStore = {
    ...store,
    [openingId]: {
      openingId,
      attempts,
      firstTryCorrect,
      completedRuns,
      masteryPct,
      lastPracticedAt: Date.now(),
    },
  };
  saveOpeningDrillStore(next);
  return next;
}
