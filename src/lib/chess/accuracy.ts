import type {
  AnalyzedMove,
  ColorSide,
  EngineEval,
  GameAnalysis,
  MoveClassification,
  ParsedGame,
  SideSummary,
} from './types';

const WIN_PROB_K = 0.00368208;

/**
 * Lichess centipawn-to-win-probability formula in [0, 100] from White's perspective.
 */
export function cpToWinProbWhite(cp: number): number {
  const clamped = Math.max(-4000, Math.min(4000, cp));
  const raw = 50 + 50 * (2 / (1 + Math.exp(-WIN_PROB_K * clamped)) - 1);
  return Math.max(0, Math.min(100, raw));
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
 * Evaluates a score on a capped [-10, +10] pawn scale for visual graphing/bars.
 */
export function evalToDisplayPawns(
  evalData: Pick<EngineEval, 'cp' | 'mate'>
): number {
  if (evalData.mate !== null) {
    return evalData.mate > 0 ? 10 : -10;
  }
  if (evalData.cp !== null) {
    return Math.max(-10, Math.min(10, evalData.cp / 100));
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

export function classifyMove(
  winDrop: number,
  isBestMove: boolean
): MoveClassification {
  if (isBestMove || winDrop <= 1.5) return 'best';
  if (winDrop <= 5) return 'good';
  if (winDrop <= 10) return 'inaccuracy';
  if (winDrop <= 20) return 'mistake';
  return 'blunder';
}

export function moveAccuracy(winDrop: number): number {
  const drop = Math.max(0, winDrop);
  const raw = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

function summarizeSide(moves: AnalyzedMove[], side: ColorSide): SideSummary {
  const sideMoves = moves.filter((m) => m.color === side);
  const summary: SideSummary = {
    accuracy: 100,
    best: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    totalMoves: sideMoves.length,
  };

  if (sideMoves.length === 0) return summary;

  let accSum = 0;
  for (const m of sideMoves) {
    summary[m.classification] += 1;
    accSum += m.accuracy;
  }
  summary.accuracy = Number((accSum / sideMoves.length).toFixed(1));
  return summary;
}

/**
 * Builds complete move-by-move classification and accuracy metrics.
 * `positions` must have length `parsed.moves.length + 1`, where
 * `positions[i]` evaluates `moves[i].fenBefore` and `positions[i + 1]` evaluates `moves[i].fenAfter`.
 */
export function buildGameAnalysis(
  parsed: ParsedGame,
  positions: EngineEval[],
  depth: number
): GameAnalysis {
  if (positions.length < parsed.moves.length + 1) {
    throw new Error(
      `Avaliações insuficientes: esperado ${parsed.moves.length + 1}, recebido ${positions.length}.`
    );
  }

  const analyzedMoves: AnalyzedMove[] = parsed.moves.map((move, index) => {
    const evalBefore = positions[index];
    const evalAfter = positions[index + 1];

    const whiteWinBefore = evalToWinProbWhite(evalBefore);
    const whiteWinAfter = evalToWinProbWhite(evalAfter);

    const winProbBefore = winProbForSide(whiteWinBefore, move.color);
    const winProbAfter = winProbForSide(whiteWinAfter, move.color);
    const winDrop = Math.max(0, winProbBefore - winProbAfter);

    const isBestMove =
      move.uci.toLowerCase() === evalBefore.bestMoveUci.toLowerCase();
    const classification = classifyMove(winDrop, isBestMove);
    const accuracy = Number(moveAccuracy(winDrop).toFixed(1));

    return {
      ...move,
      evalBefore,
      evalAfter,
      winProbBefore,
      winProbAfter,
      winDrop: Number(winDrop.toFixed(1)),
      accuracy,
      classification,
    };
  });

  return {
    gameId: parsed.id,
    depth,
    moves: analyzedMoves,
    positions,
    whiteSummary: summarizeSide(analyzedMoves, 'w'),
    blackSummary: summarizeSide(analyzedMoves, 'b'),
  };
}
