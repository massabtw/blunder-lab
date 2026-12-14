import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { parseUciMove } from '../chess/pgn.ts';
import type { CoachRequest, ColorSide } from '../chess/types.ts';

const PIECE_NAMES_PT: Record<PieceSymbol, string> = {
  p: 'Peão',
  n: 'Cavalo',
  b: 'Bispo',
  r: 'Torre',
  q: 'Dama',
  k: 'Rei',
};

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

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

export interface VerifiedBoardFacts {
  playedMoveFact: string;
  refutationFact: string;
  bestMoveFact: string;
  tacticalFacts: string[];
  promptText: string;
}

function colorName(c: Color): string {
  return c === 'w' ? 'Brancas' : 'Pretas';
}

function pieceOwnerAdj(c: Color): string {
  return c === 'w' ? 'branco(a)' : 'preto(a)';
}

function computeMaterialForSide(chess: Chess, side: Color): number {
  let score = 0;
  for (const sq of SQUARES) {
    const p = chess.get(sq);
    if (!p) continue;
    score += p.color === side ? PIECE_VALUES[p.type] : -PIECE_VALUES[p.type];
  }
  return score;
}

function applySafeMove(
  chess: Chess,
  sanOrUci: string
): ReturnType<Chess['move']> | null {
  const trimmed = sanOrUci.trim();
  if (!trimmed) return null;

  const uci = parseUciMove(trimmed);
  if (uci) {
    try {
      return chess.move(uci);
    } catch {
      return null;
    }
  }

  try {
    return chess.move(trimmed);
  } catch {
    return null;
  }
}

function formatMoveDescription(
  chessBefore: Chess,
  moveToken: string
): {
  description: string;
  chessAfter: Chess;
} | null {
  const copy = new Chess(chessBefore.fen());
  const moved = applySafeMove(copy, moveToken);
  if (!moved) return null;

  const sideText = colorName(moved.color);
  const pieceText = PIECE_NAMES_PT[moved.piece];
  const oppColor: Color = moved.color === 'w' ? 'b' : 'w';

  let detail = `${pieceText} de ${moved.from} para ${moved.to}`;
  if (moved.san === 'O-O') {
    detail = `roque curto (${moved.from} para ${moved.to})`;
  } else if (moved.san === 'O-O-O') {
    detail = `roque longo (${moved.from} para ${moved.to})`;
  }

  if (moved.captured) {
    const capName = PIECE_NAMES_PT[moved.captured];
    detail += `, capturando ${capName} ${pieceOwnerAdj(oppColor)} em ${moved.to}`;
  }

  if (moved.promotion) {
    detail += `, promovendo para ${PIECE_NAMES_PT[moved.promotion]}`;
  }

  if (copy.isCheckmate()) {
    detail += ' — dá xeque-mate';
  } else if (copy.inCheck()) {
    detail += ' — dá xeque';
  }

  return {
    description: `${sideText} jogam ${moved.san} (${detail})`,
    chessAfter: copy,
  };
}

function describeVariationLine(
  startFen: string,
  moveTokens: string[],
  playerColor: ColorSide,
  maxPlies = 4
): {
  summary: string;
  materialDeltaForPlayer: number;
} {
  let cursor = new Chess(startFen);
  const initialMat = computeMaterialForSide(cursor, playerColor);
  const steps: string[] = [];

  for (const tok of moveTokens.slice(0, maxPlies)) {
    const res = formatMoveDescription(cursor, tok);
    if (!res) break;
    steps.push(res.description);
    cursor = res.chessAfter;
  }

  const finalMat = computeMaterialForSide(cursor, playerColor);
  const delta = finalMat - initialMat;

  return {
    summary: steps.join(' → '),
    materialDeltaForPlayer: delta,
  };
}

function getCapturersOfSquare(chess: Chess, targetSq: Square): Square[] {
  const verboseMoves = chess.moves({ verbose: true });
  return verboseMoves
    .filter((m) => m.to === targetSq && Boolean(m.captured))
    .map((m) => m.from);
}

function findHangingAndOverloadedPieces(
  fenAfter: string,
  playerColor: ColorSide
): string[] {
  const facts: string[] = [];
  const chessAfter = new Chess(fenAfter);
  const oppColor: Color = playerColor === 'w' ? 'b' : 'w';

  if (chessAfter.inCheck()) {
    facts.push(`O rei das ${colorName(playerColor)} ficou em xeque.`);
  }

  const attackedValuableSquares: Array<{
    square: Square;
    piece: PieceSymbol;
    hanging: boolean;
    defenders: Set<Square>;
  }> = [];

  for (const sq of SQUARES) {
    const piece = chessAfter.get(sq);
    if (!piece || piece.color !== playerColor || piece.type === 'k') continue;

    // Only inspect squares actually legally capturable by opponent right now
    const capturers = getCapturersOfSquare(chessAfter, sq);
    if (capturers.length === 0) continue;

    // Test what happens after the cheapest legal capture of `sq`
    let bestOutcomeDelta = Number.POSITIVE_INFINITY;
    const commonDefenders = new Set<Square>();

    for (const attackerSq of capturers) {
      const attackerPiece = chessAfter.get(attackerSq);
      if (!attackerPiece) continue;

      const testBoard = new Chess(fenAfter);
      let capMove: ReturnType<Chess['move']> | null = null;
      try {
        capMove = testBoard.move({ from: attackerSq, to: sq });
      } catch {
        try {
          capMove = testBoard.move({ from: attackerSq, to: sq, promotion: 'q' });
        } catch {
          capMove = null;
        }
      }
      if (!capMove) continue;

      const recaptures = testBoard
        .moves({ verbose: true })
        .filter((m) => m.to === sq && Boolean(m.captured));

      for (const rec of recaptures) {
        commonDefenders.add(rec.from);
      }

      if (recaptures.length === 0) {
        bestOutcomeDelta = Math.min(bestOutcomeDelta, -PIECE_VALUES[piece.type]);
      } else {
        const net = PIECE_VALUES[attackerPiece.type] - PIECE_VALUES[piece.type];
        bestOutcomeDelta = Math.min(bestOutcomeDelta, net);
      }
    }

    const isUndefended = commonDefenders.size === 0;
    if (isUndefended || bestOutcomeDelta < 0) {
      attackedValuableSquares.push({
        square: sq,
        piece: piece.type,
        hanging: isUndefended,
        defenders: commonDefenders,
      });

      const pieceName = PIECE_NAMES_PT[piece.type];
      if (isUndefended) {
        facts.push(
          `${pieceName} ${pieceOwnerAdj(playerColor)} em ${sq} está sem defesa e atacado(a) pelo adversário.`
        );
      } else {
        facts.push(
          `${pieceName} ${pieceOwnerAdj(playerColor)} em ${sq} sofre ataque vantajoso de peça adversária de menor valor.`
        );
      }
    } else if (PIECE_VALUES[piece.type] >= 3) {
      attackedValuableSquares.push({
        square: sq,
        piece: piece.type,
        hanging: false,
        defenders: commonDefenders,
      });
    }
  }

  // Detect overloaded defenders (one piece solely defending 2+ attacked pieces)
  const soleDefenderTargets = new Map<Square, string[]>();
  for (const item of attackedValuableSquares) {
    if (item.defenders.size === 1) {
      const [onlyDef] = [...item.defenders];
      const list = soleDefenderTargets.get(onlyDef) ?? [];
      list.push(`${PIECE_NAMES_PT[item.piece]} em ${item.square}`);
      soleDefenderTargets.set(onlyDef, list);
    }
  }

  for (const [defSq, targets] of soleDefenderTargets.entries()) {
    if (targets.length >= 2) {
      const defPiece = chessAfter.get(defSq);
      const defName = defPiece ? PIECE_NAMES_PT[defPiece.type] : 'Peça';
      facts.push(
        `${defName} ${pieceOwnerAdj(playerColor)} em ${defSq} está sobrecarregado(a), sendo a única defesa de: ${targets.join(' e ')}.`
      );
    }
  }

  // Keep prompt compact and high-signal
  if (facts.length === 0) {
    const oppCheckSquares = chessAfter
      .moves({ verbose: true })
      .filter((m) => m.san.includes('+'));
    if (oppCheckSquares.length > 0 && oppColor) {
      facts.push(
        `O adversário dispõe de xeques táticos imediatos (${oppCheckSquares
          .slice(0, 2)
          .map((m) => m.san)
          .join(', ')}).`
      );
    }
  }

  return facts.slice(0, 5);
}

export function buildVerifiedBoardFacts(req: CoachRequest): VerifiedBoardFacts {
  const chessBefore = new Chess(req.fen);
  const playedRes = formatMoveDescription(
    chessBefore,
    req.playedUci || req.playedSan
  );

  const playedMoveFact = playedRes
    ? playedRes.description
    : `${colorName(req.playerColor)} jogam ${req.playedSan}.`;

  const fenAfter =
    req.fenAfter ?? playedRes?.chessAfter.fen() ?? chessBefore.fen();

  // Opponent refutation PV from fenAfter
  const refutationTokens =
    req.refutationPvUci && req.refutationPvUci.length > 0
      ? req.refutationPvUci
      : req.refutationPv && req.refutationPv.length > 0
        ? req.refutationPv
        : req.refutationMove
          ? [req.refutationMove]
          : [];

  let refutationFact =
    'Nenhuma punição tática direta fornecida após o lance.';
  if (refutationTokens.length > 0) {
    const refLine = describeVariationLine(
      fenAfter,
      refutationTokens,
      req.playerColor,
      4
    );
    if (refLine.summary) {
      const oppMatGain = -refLine.materialDeltaForPlayer;
      const matNote =
        oppMatGain > 0
          ? ` Saldo material: adversário ganha +${oppMatGain} ponto(s).`
          : oppMatGain < 0
            ? ` Saldo material: jogador ganha +${Math.abs(oppMatGain)} ponto(s).`
            : ' Saldo material: equilibrado na sequência.';
      refutationFact = `${refLine.summary}.${matNote}`;
    }
  }

  const oppMate =
    req.evalAfterMate !== null &&
    req.evalAfterMate !== undefined &&
    ((req.playerColor === 'w' && req.evalAfterMate < 0) ||
      (req.playerColor === 'b' && req.evalAfterMate > 0));
  if (oppMate && req.evalAfterMate !== null) {
    refutationFact += ` Leva a xeque-mate forçado contra o jogador em ${Math.abs(
      req.evalAfterMate
    )} lance(s).`;
  }

  // Best move + PV from fenBefore
  const bestTokens =
    req.bestPvUci && req.bestPvUci.length > 0
      ? req.bestPvUci
      : req.pvSan && req.pvSan.length > 0
        ? req.pvSan
        : [req.bestUci || req.bestSan];

  const bestLine = describeVariationLine(
    req.fen,
    bestTokens,
    req.playerColor,
    4
  );
  const bestSingle = formatMoveDescription(
    chessBefore,
    req.bestUci || req.bestSan
  );
  let bestMoveFact = bestLine.summary
    ? `${bestLine.summary}.`
    : bestSingle?.description ?? `Melhor lance: ${req.bestSan}.`;

  if (bestLine.materialDeltaForPlayer > 0) {
    bestMoveFact += ` Saldo material: jogador ganha +${bestLine.materialDeltaForPlayer} ponto(s).`;
  } else if (bestLine.materialDeltaForPlayer === 0) {
    bestMoveFact += ' Mantém o equilíbrio material e a segurança posicional.';
  }

  const tacticalFacts = findHangingAndOverloadedPieces(
    fenAfter,
    req.playerColor
  );

  const promptLines = [
    'FATOS VERIFICADOS DO TABULEIRO (USE EXCLUSIVAMENTE ESTES FATOS):',
    `- Lance jogado: ${playedMoveFact}`,
  ];

  if (req.classification === 'brilliant' || req.sacrificeInfo) {
    const sacPieceKey = req.sacrificeInfo?.piece as PieceSymbol | undefined;
    const sacPieceLabel =
      (sacPieceKey && PIECE_NAMES_PT[sacPieceKey]) || 'peça';
    const sacSq = req.sacrificeInfo?.square;
    const lossPts = req.sacrificeInfo?.valueLoss;
    promptLines.push(
      `- Sacrifício brilhante (!!): o lance oferece ${sacPieceLabel}${
        sacSq ? ` em ${sacSq}` : ''
      }${
        lossPts ? ` (déficit material imediato de ~${lossPts} ponto(s))` : ''
      }, mas o motor confirma que o sacrifício compensa e gera ataque/vantagem real.`
    );
    promptLines.push(
      `- Resposta esperada do adversário e continuação tática: ${refutationFact}`
    );
  } else {
    promptLines.push(
      `- Punição do adversário a partir da posição resultante (refutationPv): ${refutationFact}`,
      `- Melhor lance e continuação recomendada (bestMove PV): ${bestMoveFact}`
    );
  }

  if (tacticalFacts.length > 0) {
    promptLines.push(
      `- Relações táticas reais após o lance jogado: ${tacticalFacts.join(' | ')}`
    );
  } else {
    promptLines.push(
      '- Relações táticas reais após o lance jogado: nenhuma peça sem defesa imediata; erro decorre da sequência de punição ou perda de iniciativa acima.'
    );
  }

  return {
    playedMoveFact,
    refutationFact,
    bestMoveFact,
    tacticalFacts,
    promptText: promptLines.join('\n'),
  };
}
