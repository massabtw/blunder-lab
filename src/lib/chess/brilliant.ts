import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { ColorSide, EngineEval, ParsedGame, ParsedMove } from './types.ts';

export const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

export interface SacrificeDetection {
  isSacrifice: boolean;
  sacrificedPiece?: PieceSymbol;
  sacrificedSquare?: string;
  materialDeficit?: number;
}

export interface BrilliantContext {
  move: ParsedMove;
  winProbBefore: number;
  winProbAfter: number;
  winDrop: number;
  cpLoss: number;
  isBestMove: boolean;
  isBookMove: boolean;
  isForced: boolean;
  secondBestEval?: EngineEval | null;
  previousSameSideSacrificeSquare?: string | null;
}

export interface GreatContext {
  move: ParsedMove;
  winProbBefore: number;
  winProbAfter: number;
  winDrop: number;
  cpLoss: number;
  isBestMove: boolean;
  isBookMove: boolean;
  isForced: boolean;
  secondBestEval?: EngineEval | null;
}

const WIN_PROB_K = 0.00368208;
const SQUARES: Square[] = [
  'a8', 'b8', 'c8', 'd8', 'e8', 'f8', 'g8', 'h8',
  'a7', 'b7', 'c7', 'd7', 'e7', 'f7', 'g7', 'h7',
  'a6', 'b6', 'c6', 'd6', 'e6', 'f6', 'g6', 'h6',
  'a5', 'b5', 'c5', 'd5', 'e5', 'f5', 'g5', 'h5',
  'a4', 'b4', 'c4', 'd4', 'e4', 'f4', 'g4', 'h4',
  'a3', 'b3', 'c3', 'd3', 'e3', 'f3', 'g3', 'h3',
  'a2', 'b2', 'c2', 'd2', 'e2', 'f2', 'g2', 'h2',
  'a1', 'b1', 'c1', 'd1', 'e1', 'f1', 'g1', 'h1',
];

function evalToWinProbForSide(evalData: Pick<EngineEval, 'cp' | 'mate'>, side: ColorSide): number {
  let wpWhite = 50;
  if (evalData.mate !== null && evalData.mate !== 0) {
    wpWhite = evalData.mate > 0 ? 100 : 0;
  } else if (evalData.cp !== null) {
    const clamped = Math.max(-2000, Math.min(2000, evalData.cp));
    wpWhite = 50 + 50 * (2 / (1 + Math.exp(-WIN_PROB_K * clamped)) - 1);
  }
  return side === 'w' ? wpWhite : 100 - wpWhite;
}

function flipFenTurn(fen: string): string | null {
  const parts = fen.split(' ');
  if (parts.length < 4) return null;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  // Clear en-passant target since it applies only to the original side to move.
  parts[3] = '-';
  return parts.join(' ');
}

/**
 * Inspects `fenBefore` from the opponent's attacking perspective to find all own
 * pieces of value >= 3 already hanging/attacked with immediate SEE gain >= 2.
 */
export function findThreatenedValuablePieces(
  fenBefore: string,
  playerColor: ColorSide
): Array<{ square: Square; piece: PieceSymbol; seeGain: number }> {
  const flipped = flipFenTurn(fenBefore);
  if (!flipped) return [];

  let flippedBoard: Chess;
  try {
    flippedBoard = new Chess(flipped);
  } catch {
    return [];
  }

  const oppCaptures = flippedBoard
    .moves({ verbose: true })
    .filter((m) => Boolean(m.captured));
  if (oppCaptures.length === 0) return [];

  const attackedSquares = new Set(oppCaptures.map((m) => m.to));
  const threatened: Array<{ square: Square; piece: PieceSymbol; seeGain: number }> = [];

  for (const sq of SQUARES) {
    if (!attackedSquares.has(sq)) continue;
    const piece = flippedBoard.get(sq);
    if (!piece || piece.color !== playerColor) continue;
    if (PIECE_VALUES[piece.type] < 3 || piece.type === 'k') continue;

    const seeGain = computeSquareSeeGain(flipped, sq);
    if (seeGain >= 2) {
      threatened.push({ square: sq, piece: piece.type, seeGain });
    }
  }

  return threatened;
}

/**
 * Checks whether the piece sitting on `square` in `fenBefore` has at least one
 * legal move to safety without suffering immediate net material loss >= 2.
 */
export function hasSafeEscapeMove(fenBefore: string, square: Square): boolean {
  let board: Chess;
  try {
    board = new Chess(fenBefore);
  } catch {
    return true;
  }

  const moves = board.moves({ verbose: true, square });
  for (const m of moves) {
    if (m.promotion && m.promotion !== 'q') continue;
    const next = new Chess(fenBefore);
    try {
      next.move(m);
    } catch {
      continue;
    }
    if (next.isCheckmate()) return true;

    const capVal = m.captured ? PIECE_VALUES[m.captured] : 0;
    const promoVal = m.promotion ? PIECE_VALUES[m.promotion] - 1 : 0;
    const immediateGain = capVal + promoVal;
    const seeOnDest = computeSquareSeeGain(next.fen(), m.to);
    if (seeOnDest - immediateGain < 2) {
      return true;
    }
  }

  return false;
}

/**
 * Computes Static Exchange Evaluation (SEE) gain for the side to move if it initiates
 * legal captures on `sq` in `fen`. Uses legal `chess.js` moves so pins, discovered
 * checks and king safety are respected accurately.
 */
export function computeSquareSeeGain(fen: string, sq: Square, depth = 0): number {
  if (depth >= 6) return 0;
  const board = new Chess(fen);
  const rawCaptures = board.moves({ verbose: true }).filter((m) => m.to === sq);
  if (rawCaptures.length === 0) return 0;

  // Deduplicate pawn promotion captures onto `sq` by keeping queen promotion only.
  const seenFrom = new Set<string>();
  const captures = rawCaptures
    .filter((m) => {
      if (m.promotion && m.promotion !== 'q') return false;
      const key = `${m.from}:${m.to}`;
      if (seenFrom.has(key)) return false;
      seenFrom.add(key);
      return true;
    })
    .sort((a, b) => PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece])
    .slice(0, 4);

  let bestGain = 0;
  for (const cap of captures) {
    const targetVal = cap.captured ? PIECE_VALUES[cap.captured] : 0;
    const promoGain = cap.promotion ? PIECE_VALUES[cap.promotion] - 1 : 0;
    const nextBoard = new Chess(fen);
    try {
      nextBoard.move(cap);
    } catch {
      continue;
    }
    if (nextBoard.isCheckmate()) {
      return 100;
    }
    const replyGain = computeSquareSeeGain(nextBoard.fen(), sq, depth + 1);
    bestGain = Math.max(bestGain, targetVal + promoGain - replyGain);
  }

  return bestGain;
}

/**
 * Checks deterministically whether `move` offers a genuine material sacrifice
 * (either placing a piece >= 3 on a square where the opponent wins >= 2 material points
 * via legal SEE after accounting for any capture on `move`, or intentionally leaving
 * another piece >= 3 en prise with >= 2 material deficit).
 */
export function detectPieceSacrifice(
  fenAfter: string,
  move: Pick<ParsedMove, 'to' | 'color' | 'piece' | 'captured' | 'promotion' | 'isCheckmate'>
): SacrificeDetection {
  if (move.isCheckmate) return { isSacrifice: false };

  let chessAfter: Chess;
  try {
    chessAfter = new Chess(fenAfter);
  } catch {
    return { isSacrifice: false };
  }
  if (chessAfter.isGameOver()) return { isSacrifice: false };

  const capturedVal = move.captured ? PIECE_VALUES[move.captured as PieceSymbol] ?? 0 : 0;
  const promoVal = move.promotion ? (PIECE_VALUES[move.promotion as PieceSymbol] ?? 1) - 1 : 0;
  const immediateGain = capturedVal + promoVal;

  // Quick prefilter: only squares legally attacked by the opponent's captures exist
  const opponentCaptures = chessAfter.moves({ verbose: true }).filter((m) => Boolean(m.captured));
  if (opponentCaptures.length === 0) return { isSacrifice: false };
  const attackedSquares = new Set(opponentCaptures.map((m) => m.to));

  let bestCandidate: SacrificeDetection = { isSacrifice: false };
  let bestDeficit = 0;

  for (const sq of SQUARES) {
    if (!attackedSquares.has(sq)) continue;
    const piece = chessAfter.get(sq);
    if (!piece || piece.color !== move.color) continue;
    if (PIECE_VALUES[piece.type] < 3 || piece.type === 'k') continue;

    const seeAfter = computeSquareSeeGain(fenAfter, sq);
    const netDeficit = seeAfter - immediateGain;
    if (netDeficit >= 2 && netDeficit > bestDeficit) {
      bestDeficit = netDeficit;
      bestCandidate = {
        isSacrifice: true,
        sacrificedPiece: piece.type,
        sacrificedSquare: sq,
        materialDeficit: netDeficit,
      };
    }
  }

  return bestCandidate;
}

export function evaluateBrilliantMove(
  ctx: BrilliantContext
): { piece: PieceSymbol; square: string; valueLoss: number } | null {
  if (ctx.isBookMove || ctx.isForced || ctx.move.isCheckmate) return null;

  // Require the move to be the top engine choice or practically tied within noise
  // (never award !! to a sacrifice that drops meaningful eval like +1.4 -> +1.1).
  if (!ctx.isBestMove && (ctx.cpLoss > 15 || ctx.winDrop > 0.8)) return null;

  // Position must neither be already completely won nor lost after the sacrifice.
  if (ctx.winProbBefore >= 90 || ctx.winProbAfter < 48) return null;

  const sacrifice = detectPieceSacrifice(ctx.move.fenAfter, ctx.move);
  if (
    !sacrifice.isSacrifice ||
    !sacrifice.sacrificedPiece ||
    !sacrifice.sacrificedSquare ||
    (sacrifice.materialDeficit ?? 0) < 2
  ) {
    return null;
  }

  // Prevent repeating !! across consecutive turns for the same ignored piece.
  if (
    sacrifice.sacrificedSquare !== ctx.move.to &&
    sacrifice.sacrificedSquare === ctx.previousSameSideSacrificeSquare
  ) {
    return null;
  }

  // Anti-desperado filter on fenBefore:
  // 1. If the player already had 2+ valuable pieces hanging/forked (e.g. pawn fork on
  //    Be3 and Nc3 followed by 18.Bxd4), a capture with a forked piece is damage control, not !!.
  // 2. If the sacrificed piece was already under profitable attack before the move and had
  //    no safe legal escape square (trapped piece), delivering it for a pawn is a desperado, not !!.
  const threatenedBefore = findThreatenedValuablePieces(
    ctx.move.fenBefore,
    ctx.move.color
  );
  if (threatenedBefore.length >= 2) {
    return null;
  }
  if (threatenedBefore.length > 0) {
    const originSquare = (
      sacrifice.sacrificedSquare === ctx.move.to
        ? ctx.move.from
        : sacrifice.sacrificedSquare
    ) as Square;
    const originWasThreatened = threatenedBefore.some(
      (t) => t.square === originSquare
    );
    if (
      originWasThreatened &&
      !hasSafeEscapeMove(ctx.move.fenBefore, originSquare)
    ) {
      return null;
    }
  }

  // When MultiPV=2 data is available, ensure the sacrifice is genuinely competitive
  // with or stronger than #2 (and not clearly inferior or redundant when already ahead).
  if (ctx.secondBestEval) {
    const secondWp = evalToWinProbForSide(ctx.secondBestEval, ctx.move.color);
    if (ctx.winProbAfter < secondWp - 1) {
      return null;
    }
    if (
      ctx.winProbBefore >= 55 &&
      ctx.winProbAfter - secondWp < 2 &&
      ctx.winProbBefore - secondWp < 2
    ) {
      return null;
    }
  }

  return {
    piece: sacrifice.sacrificedPiece,
    square: sacrifice.sacrificedSquare,
    valueLoss: sacrifice.materialDeficit ?? 2,
  };
}

export function evaluateGreatMove(ctx: GreatContext): boolean {
  if (ctx.isBookMove || ctx.isForced) return false;
  if (!ctx.isBestMove && (ctx.winDrop > 1.5 || ctx.cpLoss > 15)) return false;
  if (!ctx.secondBestEval) return false;

  const secondWp = evalToWinProbForSide(ctx.secondBestEval, ctx.move.color);
  const gapBefore = ctx.winProbBefore - secondWp;
  const gapAfter = ctx.winProbAfter - secondWp;

  // Only move: keeps/turns a fighting position (winProbAfter >= 25%) while #2 drops >= 15%.
  return ctx.winProbAfter >= 25 && gapBefore >= 15 && gapAfter >= 12;
}

/**
 * Selects indices in `parsedGame.moves` that warrant a fast MultiPV=2 verification
 * during game analysis (to detect !! sacrifices and ! only-moves without slowing down
 * the entire game).
 */
export function selectCriticalCandidateIndices(
  parsedGame: ParsedGame,
  positions: EngineEval[],
  maxCandidates = 14
): number[] {
  const scored: Array<{ idx: number; priority: number }> = [];
  const standardStart = parsedGame.initialFen.startsWith(
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
  );

  for (let i = 0; i < parsedGame.moves.length; i += 1) {
    const move = parsedGame.moves[i];
    const evalBefore = positions[i];
    const evalAfter = positions[i + 1];
    if (!evalBefore || !evalAfter) continue;

    const wpBefore = evalToWinProbForSide(evalBefore, move.color);
    const wpAfter = evalToWinProbForSide(evalAfter, move.color);
    const winDrop = Math.max(0, wpBefore - wpAfter);

    const isBest = move.uci.toLowerCase() === evalBefore.bestMoveUci.toLowerCase();
    if (!isBest && winDrop > 0.8) continue;
    if (wpBefore >= 92 || wpAfter < 35) continue;

    try {
      const c = new Chess(move.fenBefore);
      if (c.moves().length <= 1) continue;
    } catch {
      continue;
    }

    const sacrifice = detectPieceSacrifice(move.fenAfter, move);
    if (standardStart && move.ply <= 6 && !sacrifice.isSacrifice) {
      continue;
    }

    let prevOpponentDrop = 0;
    if (i > 0) {
      const prevMove = parsedGame.moves[i - 1];
      const prevBefore = evalToWinProbForSide(positions[i - 1], prevMove.color);
      const prevAfter = evalToWinProbForSide(positions[i], prevMove.color);
      prevOpponentDrop = Math.max(0, prevBefore - prevAfter);
    }

    const isCritical =
      sacrifice.isSacrifice ||
      prevOpponentDrop >= 6 ||
      wpBefore < 45 ||
      move.isCheck ||
      Boolean(move.captured) ||
      Boolean(move.promotion) ||
      evalAfter.mate !== null;

    if (!isCritical) continue;

    const priority =
      (sacrifice.isSacrifice ? 100 : 0) +
      (prevOpponentDrop >= 12 ? 30 : prevOpponentDrop) +
      (wpBefore < 45 ? 25 : 0) +
      (move.isCheck ? 15 : 0) +
      (move.captured ? 10 : 0);

    scored.push({ idx: i, priority });
  }

  return scored
    .sort((a, b) => b.priority - a.priority || a.idx - b.idx)
    .slice(0, maxCandidates)
    .map((item) => item.idx)
    .sort((a, b) => a - b);
}
