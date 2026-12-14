import { Chess, type Square } from 'chess.js';
import { parseUciMove } from './pgn.ts';
import type {
  ColorSide,
  EngineEval,
  GamePhase,
  MoveClassification,
  ParsedMove,
  TacticalTheme,
} from './types.ts';

const NON_PAWN_VALUES: Record<string, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 0,
  k: 0,
};

const ALL_PIECE_VALUES: Record<string, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
  k: 100,
};

function getNonPawnMaterial(fen: string): {
  white: number;
  black: number;
  hasWhiteQueen: boolean;
  hasBlackQueen: boolean;
} {
  try {
    const chess = new Chess(fen);
    let white = 0;
    let black = 0;
    let hasWhiteQueen = false;
    let hasBlackQueen = false;

    for (const row of chess.board()) {
      for (const cell of row) {
        if (!cell) continue;
        const val = NON_PAWN_VALUES[cell.type] ?? 0;
        if (cell.color === 'w') {
          white += val;
          if (cell.type === 'q') hasWhiteQueen = true;
        } else {
          black += val;
          if (cell.type === 'q') hasBlackQueen = true;
        }
      }
    }

    return { white, black, hasWhiteQueen, hasBlackQueen };
  } catch {
    return { white: 31, black: 31, hasWhiteQueen: true, hasBlackQueen: true };
  }
}

export function segmentGamePhases(moves: ParsedMove[]): {
  phases: GamePhase[];
  middlegameStartPly: number | null;
  endgameStartPly: number | null;
} {
  const phases: GamePhase[] = [];
  let inEndgame = false;
  let inMiddlegame = false;
  let middlegameStartPly: number | null = null;
  let endgameStartPly: number | null = null;
  let capturesCount = 0;

  for (let i = 0; i < moves.length; i += 1) {
    const move = moves[i];
    if (move.captured) capturesCount += 1;

    const mat = getNonPawnMaterial(move.fenBefore);
    const queensOff = !mat.hasWhiteQueen && !mat.hasBlackQueen;
    const isEndgamePosition =
      (mat.white <= 13 && mat.black <= 13) ||
      (queensOff && mat.white <= 16 && mat.black <= 16);

    if (isEndgamePosition) {
      inEndgame = true;
      inMiddlegame = true;
      if (endgameStartPly === null) endgameStartPly = move.ply;
    } else if (
      !inMiddlegame &&
      (move.ply > 20 || capturesCount >= 5 || move.isCheck)
    ) {
      inMiddlegame = true;
      if (middlegameStartPly === null) middlegameStartPly = move.ply;
    }

    if (inEndgame) {
      phases.push('endgame');
    } else if (inMiddlegame) {
      phases.push('middlegame');
    } else {
      phases.push('opening');
    }
  }

  return { phases, middlegameStartPly, endgameStartPly };
}

export function detectBookDeviation(
  moves: Array<Pick<ParsedMove, 'ply'> & { phase: GamePhase; classification: MoveClassification; winDrop: number }>
): number | null {
  for (const m of moves) {
    if (m.phase !== 'opening') break;
    if (
      m.classification === 'inaccuracy' ||
      m.classification === 'mistake' ||
      m.classification === 'blunder' ||
      m.winDrop >= 5
    ) {
      return m.ply;
    }
  }
  return null;
}

function isWinningMate(mate: number | null, side: ColorSide): boolean {
  if (mate === null || mate === 0) return false;
  return (side === 'w' && mate > 0) || (side === 'b' && mate < 0);
}

function isLosingMate(mate: number | null, side: ColorSide): boolean {
  if (mate === null || mate === 0) return false;
  return (side === 'w' && mate < 0) || (side === 'b' && mate > 0);
}

function detectsForkByMove(chessAfterMove: Chess, movedTo: string, attackerPieceType: string): boolean {
  try {
    // Check which enemy pieces the moved piece attacks from `movedTo`
    const attackerColor = chessAfterMove.get(movedTo as Square)?.color;
    if (!attackerColor) return false;

    const enemyKingSquare = (() => {
      for (const row of chessAfterMove.board()) {
        for (const cell of row) {
          if (cell && cell.color !== attackerColor && cell.type === 'k') {
            return cell.square;
          }
        }
      }
      return null;
    })();

    // Temporarily flip turn or inspect attacks via FEN
    const fenParts = chessAfterMove.fen().split(' ');
    fenParts[1] = attackerColor;
    fenParts[3] = '-';
    const probe = new Chess(fenParts.join(' '));
    const movesFromSquare = probe.moves({
      square: movedTo as Square,
      verbose: true,
    });

    const attackerVal = ALL_PIECE_VALUES[attackerPieceType] ?? 3;
    let valuableTargets = 0;

    for (const m of movesFromSquare) {
      if (m.captured) {
        const capVal = ALL_PIECE_VALUES[m.captured] ?? 0;
        if (capVal > attackerVal || capVal >= 3) {
          valuableTargets += 1;
        }
      }
    }

    if (enemyKingSquare && probe.isAttacked(enemyKingSquare as Square, attackerColor)) {
      // Only count king if the piece at movedTo actually gives check
      const checksKing = movesFromSquare.some((m) => m.to === enemyKingSquare);
      if (checksKing) valuableTargets += 1;
    }

    return valuableTargets >= 2;
  } catch {
    return false;
  }
}

function hasPinnedHighValuePiece(fen: string, victimSide: ColorSide): boolean {
  try {
    const chess = new Chess(fen);
    const board = chess.board();
    let kingPos: { r: number; c: number } | null = null;
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const cell = board[r][c];
        if (cell && cell.color === victimSide && cell.type === 'k') {
          kingPos = { r, c };
        }
      }
    }
    if (!kingPos) return false;

    const dirs = [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      [-1, -1], [-1, 1], [1, -1], [1, 1],
    ];

    for (const [dr, dc] of dirs) {
      const isDiag = dr !== 0 && dc !== 0;
      let ownPieceFound: { type: string } | null = null;
      let r = kingPos.r + dr;
      let c = kingPos.c + dc;

      while (r >= 0 && r < 8 && c >= 0 && c < 8) {
        const cell = board[r][c];
        if (cell) {
          if (cell.color === victimSide) {
            if (!ownPieceFound) {
              ownPieceFound = { type: cell.type };
            } else {
              break; // two friendly pieces block pin
            }
          } else {
            // Enemy piece
            const canPin =
              cell.type === 'q' ||
              (isDiag && cell.type === 'b') ||
              (!isDiag && cell.type === 'r');
            if (ownPieceFound && canPin) {
              return true;
            }
            break;
          }
        }
        r += dr;
        c += dc;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function hasHangingPieceOnDestination(fenAfter: string, destSquare: string): boolean {
  try {
    const chess = new Chess(fenAfter);
    const targetPiece = chess.get(destSquare as Square);
    if (!targetPiece) return false;
    const targetVal = ALL_PIECE_VALUES[targetPiece.type] ?? 0;

    const opponentMoves = chess.moves({ verbose: true });
    const captures = opponentMoves.filter(
      (m) => m.to === destSquare && Boolean(m.captured)
    );
    if (captures.length === 0) return false;

    // If attacked by lower-value piece, or check if undefended by simulating a capture
    const attackedByLower = captures.some(
      (m) => (ALL_PIECE_VALUES[m.piece] ?? 0) < targetVal
    );
    if (attackedByLower) return true;

    const probe = new Chess(fenAfter);
    const firstCap = captures[0];
    const res = probe.move({
      from: firstCap.from,
      to: firstCap.to,
      promotion: firstCap.promotion,
    });
    if (!res) return false;

    const recaptures = probe
      .moves({ verbose: true })
      .filter((m) => m.to === destSquare && Boolean(m.captured));
    return recaptures.length === 0;
  } catch {
    return false;
  }
}

export function classifyTacticalThemes(params: {
  move: ParsedMove;
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  phase: GamePhase;
  classification: MoveClassification;
  cpLoss: number;
}): TacticalTheme[] {
  const { move, evalBefore, evalAfter, phase, classification, cpLoss } = params;
  if (classification === 'brilliant') {
    return ['Sacrifício tático'];
  }
  if (
    classification === 'great' ||
    classification === 'best' ||
    classification === 'good' ||
    classification === 'book'
  ) {
    return [];
  }

  const themes = new Set<TacticalTheme>();

  // 1. Mate missed or mate allowed
  if (isWinningMate(evalBefore.mate, move.color) && !move.isCheckmate) {
    if (
      !isWinningMate(evalAfter.mate, move.color) ||
      Math.abs(evalAfter.mate ?? 0) > Math.abs(evalBefore.mate ?? 0)
    ) {
      themes.add('Mate perdido');
    }
  }

  if (
    isLosingMate(evalAfter.mate, move.color) &&
    !isLosingMate(evalBefore.mate, move.color)
  ) {
    themes.add('Ameaça de mate ignorada');
  }

  // 2. Check opponent's punishment move (evalAfter.pvUci[0]) or missed bestMove (evalBefore.bestMoveUci) for Fork / Hanging piece
  const replyUci = evalAfter.pvUci[0];
  if (replyUci) {
    const parsedReply = parseUciMove(replyUci);
    if (parsedReply) {
      try {
        const afterReply = new Chess(move.fenAfter);
        const replyRes = afterReply.move(parsedReply);
        if (replyRes) {
          if (detectsForkByMove(afterReply, replyRes.to, replyRes.piece)) {
            themes.add('Garfo');
          }
          if (
            replyRes.captured &&
            (ALL_PIECE_VALUES[replyRes.captured] ?? 0) >= 3 &&
            cpLoss >= 150
          ) {
            themes.add(
              move.captured ? 'Troca desfavorável' : 'Peça pendurada'
            );
          }
          if (afterReply.inCheck() && move.ply >= 14) {
            themes.add('Rei exposto');
          }
        }
      } catch {
        // Ignore simulation errors
      }
    }
  }

  // Check if player missed a fork with bestMove
  const bestParsed = parseUciMove(evalBefore.bestMoveUci);
  if (bestParsed && !themes.has('Garfo')) {
    try {
      const afterBest = new Chess(move.fenBefore);
      const bestRes = afterBest.move(bestParsed);
      if (bestRes && detectsForkByMove(afterBest, bestRes.to, bestRes.piece)) {
        themes.add('Garfo');
      }
    } catch {
      // Ignore simulation errors
    }
  }

  // 3. Direct hanging piece on destination square
  if (hasHangingPieceOnDestination(move.fenAfter, move.to)) {
    themes.add(move.captured ? 'Troca desfavorável' : 'Peça pendurada');
  }

  // 4. Pin / X-ray detection
  if (hasPinnedHighValuePiece(move.fenAfter, move.color)) {
    themes.add('Cravada / Raio-X');
  }

  // 5. Phase-specific context
  if (phase === 'opening' && themes.size < 2) {
    themes.add('Erro de abertura');
  } else if (phase === 'endgame' && themes.size === 0) {
    themes.add('Final impreciso');
  }

  // 6. Fallback theme if still empty
  if (themes.size === 0) {
    if (move.captured && cpLoss >= 120) {
      themes.add('Troca desfavorável');
    } else if (cpLoss >= 250) {
      themes.add('Peça pendurada');
    } else if (phase === 'opening') {
      themes.add('Erro de abertura');
    } else if (phase === 'endgame') {
      themes.add('Final impreciso');
    } else {
      themes.add('Rei exposto');
    }
  }

  return Array.from(themes).slice(0, 2);
}
