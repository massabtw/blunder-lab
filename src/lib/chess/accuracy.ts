import { Chess } from 'chess.js';
import {
  evaluateBrilliantMove,
  evaluateGreatMove,
} from './brilliant.ts';
import {
  classifyTacticalThemes,
  detectBookDeviation,
  segmentGamePhases,
} from './themes.ts';
import type {
  AnalyzedMove,
  ColorSide,
  EngineEval,
  GameAnalysis,
  GamePhase,
  MoveClassification,
  ParsedGame,
  PhaseAccuracySummary,
  SideSummary,
} from './types.ts';

const WIN_PROB_K = 0.00368208;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Lichess centipawn-to-win-probability formula in [0, 100] from White's perspective.
 */
export function cpToWinProbWhite(cp: number): number {
  const clamped = clamp(cp, -4000, 4000);
  const raw = 50 + 50 * (2 / (1 + Math.exp(-WIN_PROB_K * clamped)) - 1);
  return clamp(raw, 0, 100);
}

export function evalToWinProbWhite(
  evalData: Pick<EngineEval, 'cp' | 'mate'>
): number {
  if (evalData.mate !== null) {
    if (evalData.mate > 0) return 100;
    if (evalData.mate < 0) return 0;
    return 50;
  }
  if (evalData.cp !== null) {
    return cpToWinProbWhite(evalData.cp);
  }
  return 50;
}

export function winProbForSide(
  winProbWhite: number,
  side: ColorSide
): number {
  return side === 'w' ? winProbWhite : 100 - winProbWhite;
}

/**
 * Normalizes an engine eval into centipawns from the moving side's perspective.
 * Mate scores are mapped high enough that delaying or allowing mate yields positive cpLoss.
 */
export function evalToSideCp(
  evalData: Pick<EngineEval, 'cp' | 'mate'>,
  side: ColorSide
): number {
  const sign = side === 'w' ? 1 : -1;
  if (evalData.mate !== null && evalData.mate !== 0) {
    const whiteMateCp =
      evalData.mate > 0
        ? 4000 - Math.min(20, evalData.mate) * 100
        : -4000 + Math.min(20, Math.abs(evalData.mate)) * 100;
    return whiteMateCp * sign;
  }
  if (evalData.cp !== null) {
    return evalData.cp * sign;
  }
  return 0;
}

/**
 * Evaluates a score on a capped [-10, +10] pawn scale for visual graphing/bars.
 */
export function evalToDisplayPawns(
  evalData: Pick<EngineEval, 'cp' | 'mate'>
): number {
  if (evalData.mate !== null) {
    return evalData.mate > 0 ? 10 : -10;
  }
  if (evalData.cp !== null) {
    return clamp(evalData.cp / 100, -10, 10);
  }
  return 0;
}

export function formatEvalScore(
  evalData: Pick<EngineEval, 'cp' | 'mate'>
): string {
  if (evalData.mate !== null) {
    const prefix = evalData.mate > 0 ? '+' : '-';
    return `${prefix}M${Math.abs(evalData.mate)}`;
  }
  if (evalData.cp === null) return '0.0';
  const pawns = evalData.cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export interface ClassifyMoveOptions {
  isForced?: boolean;
  isBookMove?: boolean;
  winProbBefore?: number;
  cpLoss?: number;
  sideCpBefore?: number;
  sideCpAfter?: number;
  delayedOrLostMate?: boolean;
  allowedForcedMate?: boolean;
}

export function classifyMove(
  winDrop: number,
  isBestMove: boolean,
  options?: ClassifyMoveOptions
): MoveClassification {
  if (options?.isForced) return 'good';
  if (options?.isBookMove && winDrop < 2) return 'book';

  const wpBefore = options?.winProbBefore ?? 50;
  const cpLoss = options?.cpLoss ?? 0;
  const sideCpBefore = options?.sideCpBefore;
  const sideCpAfter = options?.sideCpAfter;
  const isDecided = wpBefore < 3 || wpBefore > 97;

  const allowedForcedMate =
    Boolean(options?.allowedForcedMate) &&
    (sideCpBefore === undefined || sideCpBefore >= -800);
  const collapsedPlayable =
    sideCpBefore !== undefined &&
    sideCpAfter !== undefined &&
    Math.abs(sideCpBefore) <= 450 &&
    cpLoss >= 300 &&
    sideCpAfter <= -150;

  if (isBestMove) return 'best';
  if (
    !isDecided &&
    !allowedForcedMate &&
    !collapsedPlayable &&
    winDrop < 1.5 &&
    cpLoss <= 15
  ) {
    return 'best';
  }

  if (winDrop >= 18 || allowedForcedMate || collapsedPlayable) {
    return 'blunder';
  }
  if (winDrop >= 12) return 'mistake';
  if (winDrop >= 6) return 'inaccuracy';

  if (isDecided) {
    if (options?.delayedOrLostMate || cpLoss >= 400) return 'mistake';
    if (cpLoss >= 250) return 'inaccuracy';
  }

  return 'good';
}

export function isDeadPositionMove(
  move: Pick<AnalyzedMove, 'winProbBefore' | 'isCheckmate' | 'evalBefore'>
): boolean {
  const isDecided = move.winProbBefore < 3 || move.winProbBefore > 97;
  return isDecided && !move.isCheckmate && move.evalBefore.mate === null;
}

export function shouldShowBestStar(
  move: Pick<
    AnalyzedMove,
    'classification' | 'isForced' | 'winProbBefore' | 'isCheckmate' | 'evalBefore'
  >
): boolean {
  if (move.classification !== 'best') return false;
  if (move.isForced) return false;
  if (isDeadPositionMove(move)) return false;
  return true;
}

export function moveAccuracy(
  winDrop: number,
  options?: {
    winProbBefore?: number;
    sideCpBefore?: number;
    cpLoss?: number;
    isBestMove?: boolean;
    allowedForcedMate?: boolean;
  }
): number {
  let effectiveDrop = Math.max(0, winDrop);

  // Penalize allowing forced mate or large centipawn losses in inclined/decided positions
  // where winProb alone flattens out near 0% or 100%.
  if (options && !options.isBestMove) {
    const wpBefore = options.winProbBefore ?? 50;
    const cpLoss = options.cpLoss ?? 0;
    const sideCpBefore = options.sideCpBefore ?? 0;
    const isDecided = wpBefore <= 1.5 || wpBefore >= 98.5;

    if (options.allowedForcedMate && sideCpBefore >= -800) {
      effectiveDrop = Math.max(effectiveDrop, 30);
    }

    if (cpLoss >= 150 && (isDecided || Math.abs(sideCpBefore) >= 150)) {
      const cappedCp = Math.min(cpLoss, 600);
      effectiveDrop = Math.max(effectiveDrop, cappedCp / 22);
    } else if (isDecided && cpLoss > 100 && effectiveDrop < 2) {
      const cappedCp = Math.min(cpLoss, 600);
      effectiveDrop = Math.max(effectiveDrop, cappedCp / 20);
    }
  }

  const raw = 100 * Math.exp(-0.078 * effectiveDrop);
  return clamp(raw, 0, 100);
}

function isForcedMovePosition(fenBefore: string): boolean {
  try {
    const chess = new Chess(fenBefore);
    return chess.moves().length === 1;
  } catch {
    return false;
  }
}

function computeVolatilityWeights(
  positions: EngineEval[],
  totalPlies: number
): number[] {
  const winProbs = positions.map((p) => evalToWinProbWhite(p));
  const windowSize = clamp(Math.round(totalPlies / 10), 2, 8);
  const halfBefore = Math.floor(windowSize / 2);
  const halfAfter = windowSize - halfBefore;

  const weights: number[] = [];
  for (let i = 0; i < totalPlies; i += 1) {
    const start = Math.max(0, i - halfBefore);
    const end = Math.min(winProbs.length - 1, i + halfAfter);
    const slice = winProbs.slice(start, end + 1);
    if (slice.length <= 1) {
      weights.push(0.5);
      continue;
    }
    const mean = slice.reduce((acc, v) => acc + v, 0) / slice.length;
    const variance =
      slice.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) /
      slice.length;
    const stdDev = Math.sqrt(variance);
    weights.push(clamp(stdDev, 0.5, 12));
  }
  return weights;
}

function computeGroupAccuracy(
  entries: Array<{ move: AnalyzedMove; weight: number }>
): number | null {
  if (entries.length === 0) return null;
  const nonForced = entries.filter(({ move }) => !move.isForced);
  const pool = nonForced.length > 0 ? nonForced : entries;

  let weightedAccSum = 0;
  let weightSum = 0;
  for (const { move, weight } of pool) {
    weightedAccSum += move.accuracy * weight;
    weightSum += weight;
  }
  const weightedMean = weightSum > 0 ? weightedAccSum / weightSum : 100;

  const harmonicPool = pool.filter(({ move }) => {
    const isUnchangedGarbageTime =
      move.winProbBefore <= 1 &&
      move.winProbAfter <= 1 &&
      move.cpLoss <= 100 &&
      move.winDrop <= 1;
    return !isUnchangedGarbageTime;
  });
  const finalHarmonicPool = harmonicPool.length > 0 ? harmonicPool : pool;

  const reciprocalSum = finalHarmonicPool.reduce(
    (sum, { move }) => sum + 1 / Math.max(move.accuracy, 5),
    0
  );
  const harmonicMean =
    reciprocalSum > 0 ? finalHarmonicPool.length / reciprocalSum : weightedMean;

  const combined = clamp(0.45 * weightedMean + 0.55 * harmonicMean, 0, 100);
  return Number(combined.toFixed(1));
}

function summarizePhaseAccuracy(
  sideEntries: Array<{ move: AnalyzedMove; weight: number }>
): PhaseAccuracySummary {
  const byPhase = (phase: GamePhase) =>
    sideEntries.filter(({ move }) => move.phase === phase);

  const openingEntries = byPhase('opening');
  const middleEntries = byPhase('middlegame');
  const endEntries = byPhase('endgame');

  return {
    opening: computeGroupAccuracy(openingEntries),
    middlegame: computeGroupAccuracy(middleEntries),
    endgame: computeGroupAccuracy(endEntries),
    counts: {
      opening: openingEntries.length,
      middlegame: middleEntries.length,
      endgame: endEntries.length,
    },
  };
}

function summarizeSide(
  moves: AnalyzedMove[],
  weights: number[],
  side: ColorSide
): SideSummary {
  const sideEntries = moves
    .map((m, idx) => ({ move: m, weight: weights[idx] ?? 1 }))
    .filter(({ move }) => move.color === side);

  const emptyPhases: PhaseAccuracySummary = {
    opening: null,
    middlegame: null,
    endgame: null,
    counts: { opening: 0, middlegame: 0, endgame: 0 },
  };

  const summary: SideSummary = {
    accuracy: 100,
    brilliant: 0,
    great: 0,
    book: 0,
    best: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    totalMoves: sideEntries.length,
    phaseAccuracy: emptyPhases,
  };

  if (sideEntries.length === 0) return summary;

  for (const { move } of sideEntries) {
    if (move.classification === 'best') {
      if (shouldShowBestStar(move)) {
        summary.best += 1;
      } else {
        summary.good += 1;
      }
    } else if (move.classification === 'brilliant') {
      summary.brilliant = (summary.brilliant ?? 0) + 1;
    } else if (move.classification === 'great') {
      summary.great = (summary.great ?? 0) + 1;
    } else if (move.classification === 'book') {
      summary.book = (summary.book ?? 0) + 1;
    } else {
      summary[move.classification] += 1;
    }
  }

  summary.accuracy = computeGroupAccuracy(sideEntries) ?? 100;
  summary.phaseAccuracy = summarizePhaseAccuracy(sideEntries);
  return summary;
}

/**
 * Builds complete move-by-move classification and accuracy metrics.
 * `positions` must have length `parsed.moves.length + 1`, where
 * `positions[i]` evaluates `moves[i].fenBefore` and `positions[i + 1]` evaluates `moves[i].fenAfter`.
 */
export interface BuildGameAnalysisOptions {
  secondBestByPly?: Map<number, EngineEval>;
}

export function buildGameAnalysis(
  parsed: ParsedGame,
  positions: EngineEval[],
  depth: number,
  options?: BuildGameAnalysisOptions
): GameAnalysis {
  if (positions.length < parsed.moves.length + 1) {
    throw new Error(
      `Avaliações insuficientes: esperado ${parsed.moves.length + 1}, recebido ${positions.length}.`
    );
  }

  const weights = computeVolatilityWeights(positions, parsed.moves.length);
  const { phases, middlegameStartPly, endgameStartPly } = segmentGamePhases(
    parsed.moves
  );

  const STANDARD_START_PREFIX = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  let bookSequenceActive = parsed.initialFen.startsWith(STANDARD_START_PREFIX);
  const prevSacrificeSquareBySide: Record<ColorSide, string | null> = {
    w: null,
    b: null,
  };

  const analyzedMoves: AnalyzedMove[] = parsed.moves.map((move, index) => {
    const evalBefore = positions[index];
    const evalAfter = positions[index + 1];

    const whiteWinBefore = evalToWinProbWhite(evalBefore);
    const whiteWinAfter = evalToWinProbWhite(evalAfter);

    const winProbBefore = winProbForSide(whiteWinBefore, move.color);
    const winProbAfter = winProbForSide(whiteWinAfter, move.color);
    const winDrop = Math.max(0, winProbBefore - winProbAfter);

    const sideCpBefore = evalToSideCp(evalBefore, move.color);
    const sideCpAfter = evalToSideCp(evalAfter, move.color);
    const cpLoss = Math.max(0, sideCpBefore - sideCpAfter);

    const isForced = isForcedMovePosition(move.fenBefore);
    const isBestMove =
      move.uci.toLowerCase() === evalBefore.bestMoveUci.toLowerCase();

    const hadWinningMateBefore =
      evalBefore.mate !== null &&
      ((move.color === 'w' && evalBefore.mate > 0) ||
        (move.color === 'b' && evalBefore.mate < 0));
    const hasWinningMateAfter =
      evalAfter.mate !== null &&
      ((move.color === 'w' && evalAfter.mate > 0) ||
        (move.color === 'b' && evalAfter.mate < 0));
    const delayedOrLostMate =
      hadWinningMateBefore &&
      !move.isCheckmate &&
      (!hasWinningMateAfter ||
        Math.abs(evalAfter.mate ?? 0) >= Math.abs(evalBefore.mate ?? 0));

    const hadOpponentMateBefore =
      evalBefore.mate !== null &&
      ((move.color === 'w' && evalBefore.mate < 0) ||
        (move.color === 'b' && evalBefore.mate > 0));
    const hasOpponentMateAfter =
      evalAfter.mate !== null &&
      ((move.color === 'w' && evalAfter.mate < 0) ||
        (move.color === 'b' && evalAfter.mate > 0));
    const allowedForcedMate =
      !hadOpponentMateBefore &&
      hasOpponentMateAfter &&
      !move.isCheckmate &&
      sideCpBefore >= -800;

    let isBookMove = false;
    if (
      bookSequenceActive &&
      move.ply <= 8 &&
      !isForced &&
      !hadWinningMateBefore &&
      !allowedForcedMate &&
      winDrop < 2 &&
      cpLoss <= 45
    ) {
      isBookMove = true;
    } else {
      bookSequenceActive = false;
    }

    let classification = classifyMove(winDrop, isBestMove, {
      isForced,
      isBookMove,
      winProbBefore,
      cpLoss,
      sideCpBefore,
      sideCpAfter,
      delayedOrLostMate,
      allowedForcedMate,
    });

    let sacrificeInfo: AnalyzedMove['sacrificeInfo'];
    if (classification === 'best') {
      const secondBestEval = options?.secondBestByPly?.get(move.ply);
      const sacrifice = evaluateBrilliantMove({
        move,
        winProbBefore,
        winProbAfter,
        winDrop,
        cpLoss,
        isBestMove,
        isBookMove,
        isForced,
        secondBestEval,
        previousSameSideSacrificeSquare: prevSacrificeSquareBySide[move.color],
      });
      if (sacrifice) {
        classification = 'brilliant';
        sacrificeInfo = sacrifice;
        prevSacrificeSquareBySide[move.color] = sacrifice.square;
      } else {
        prevSacrificeSquareBySide[move.color] = null;
        if (
          evaluateGreatMove({
            move,
            winProbBefore,
            winProbAfter,
            winDrop,
            cpLoss,
            isBestMove,
            isBookMove,
            isForced,
            secondBestEval,
          })
        ) {
          classification = 'great';
        }
      }
    } else {
      prevSacrificeSquareBySide[move.color] = null;
    }

    const accuracy = Number(
      moveAccuracy(winDrop, {
        winProbBefore,
        sideCpBefore,
        cpLoss,
        isBestMove,
        allowedForcedMate,
      }).toFixed(1)
    );

    const phase = phases[index] ?? 'middlegame';
    const themes = classifyTacticalThemes({
      move,
      evalBefore,
      evalAfter,
      phase,
      classification,
      cpLoss: Math.round(cpLoss),
    });

    const refutationMoveUci =
      evalAfter.bestMoveUci || evalAfter.pvUci[0] || '';
    const refutationMove =
      evalAfter.bestMoveSan || evalAfter.pvSan[0] || '';
    const refutationPv = evalAfter.pvSan;
    const refutationPvUci = evalAfter.pvUci;

    return {
      ...move,
      evalBefore,
      evalAfter,
      winProbBefore,
      winProbAfter,
      winDrop: Number(winDrop.toFixed(1)),
      cpLoss: Math.round(cpLoss),
      isForced,
      phase,
      themes,
      refutationMove,
      refutationMoveUci,
      refutationPv,
      refutationPvUci,
      sacrificeInfo,
      accuracy,
      classification,
    };
  });

  const bookDeviationPly = detectBookDeviation(analyzedMoves);
  if (bookDeviationPly !== null) {
    const devMove = analyzedMoves.find((m) => m.ply === bookDeviationPly);
    if (devMove) {
      devMove.isBookDeviation = true;
    }
  }

  return {
    gameId: parsed.id,
    depth,
    moves: analyzedMoves,
    positions,
    whiteSummary: summarizeSide(analyzedMoves, weights, 'w'),
    blackSummary: summarizeSide(analyzedMoves, weights, 'b'),
    bookDeviationPly,
    phaseRanges: {
      middlegameStartPly,
      endgameStartPly,
    },
  };
}
