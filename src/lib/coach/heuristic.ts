import { Chess, type Square } from 'chess.js';
import { formatEvalScore } from '@/lib/chess/accuracy';
import { parseUciMove } from '@/lib/chess/pgn';
import type { CoachRequest, ColorSide } from '@/lib/chess/types';

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_NAMES_PT: Record<string, string> = {
  p: 'peão',
  n: 'cavalo',
  b: 'bispo',
  r: 'torre',
  q: 'dama',
  k: 'rei',
};

function materialBalanceWhite(chess: Chess): number {
  let score = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const val = PIECE_VALUES[cell.type] ?? 0;
      score += cell.color === 'w' ? val : -val;
    }
  }
  return score;
}

function countAttackingCapturesOnSquare(
  chess: Chess,
  targetSquare: string
): Array<{ piece: string; value: number }> {
  const moves = chess.moves({ verbose: true });
  return moves
    .filter((m) => m.to === targetSquare && Boolean(m.captured))
    .map((m) => ({
      piece: m.piece,
      value: PIECE_VALUES[m.piece] ?? 0,
    }))
    .sort((a, b) => a.value - b.value);
}

function isPlayerWinningMate(
  mate: number | null,
  playerColor: ColorSide
): boolean {
  if (mate === null) return false;
  return (playerColor === 'w' && mate > 0) || (playerColor === 'b' && mate < 0);
}

function isOpponentWinningMate(
  mate: number | null,
  playerColor: ColorSide
): boolean {
  if (mate === null) return false;
  return (playerColor === 'w' && mate < 0) || (playerColor === 'b' && mate > 0);
}

export function analyzeHeuristic(req: CoachRequest): string {
  const evalBeforeLabel = formatEvalScore({
    cp: req.evalBeforeCp,
    mate: req.evalBeforeMate,
  });
  const evalAfterLabel = formatEvalScore({
    cp: req.evalAfterCp,
    mate: req.evalAfterMate,
  });

  const pvLine =
    req.pvSan.length > 0 ? req.pvSan.slice(0, 4).join(' ') : req.bestSan;

  if (req.classification === 'brilliant') {
    const sacSq = req.sacrificeInfo?.square
      ? ` em ${req.sacrificeInfo.square}`
      : '';
    return `Sacrifício brilhante (!!): ${req.playedSan} oferece material${sacSq} de forma calculada (${evalAfterLabel}).\nA continuação do motor confirma a compensação tática com ${pvLine}.`;
  }

  // 1. Check mate missed or mate allowed
  if (isOpponentWinningMate(req.evalAfterMate, req.playerColor)) {
    const mateIn = Math.abs(req.evalAfterMate ?? 1);
    return `${req.playedSan} expõe o rei e permite xeque-mate forçado em ${mateIn} ${
      mateIn === 1 ? 'lance' : 'lances'
    } (${evalAfterLabel}).\nO lance correto era ${req.bestSan}, mantendo a defesa em ordem (${pvLine}).`;
  }

  if (isPlayerWinningMate(req.evalBeforeMate, req.playerColor)) {
    const mateIn = Math.abs(req.evalBeforeMate ?? 1);
    return `${req.playedSan} deixa escapar uma rede de mate forçado em ${mateIn} ${
      mateIn === 1 ? 'lance' : 'lances'
    }.\nJogando ${req.bestSan} primeiro, o ataque decisivo se concretizava com ${pvLine}.`;
  }

  // 2. Inspect board consequences with chess.js
  try {
    const afterPlayedChess = new Chess(req.fen);
    const playedParsed = parseUciMove(req.playedUci);
    const bestParsed = parseUciMove(req.bestUci);

    const playedMove = playedParsed ? afterPlayedChess.move(playedParsed) : null;
    const playedTo = playedMove?.to;
    const movedPieceName = playedMove
      ? PIECE_NAMES_PT[playedMove.piece] ?? 'peça'
      : 'peça';

    let vulnerabilityNote = '';
    if (playedMove && playedTo) {
      const captures = countAttackingCapturesOnSquare(
        afterPlayedChess,
        playedTo
      );
      if (captures.length > 0) {
        const movedValue = PIECE_VALUES[playedMove.piece] ?? 0;
        const lowestAttacker = captures[0];
        if (lowestAttacker.value < movedValue) {
          vulnerabilityNote = `${req.playedSan} coloca o(a) ${movedPieceName} em ${playedTo}, casa atacada por um(a) ${
            PIECE_NAMES_PT[lowestAttacker.piece] ?? 'peça'
          } de menor valor.`;
        } else {
          vulnerabilityNote = `${req.playedSan} deixa o(a) ${movedPieceName} vulnerável em ${playedTo} sem compensação suficiente.`;
        }
      }
    }

    // Check if best move captures material or delivers check
    const bestChess = new Chess(req.fen);
    const bestMove = bestParsed ? bestChess.move(bestParsed) : null;
    const beforeMat = materialBalanceWhite(new Chess(req.fen));
    const afterBestMat = bestMove ? materialBalanceWhite(bestChess) : beforeMat;
    const matGainForPlayer =
      req.playerColor === 'w'
        ? afterBestMat - beforeMat
        : beforeMat - afterBestMat;

    let bestIdeaNote = `A alternativa ${req.bestSan} mantinha a avaliação em ${evalBeforeLabel} seguindo com ${pvLine}.`;
    if (bestMove?.captured && matGainForPlayer > 0) {
      bestIdeaNote = `O melhor lance era ${req.bestSan}, capturando material em ${bestMove.to} e preservando vantagem (${pvLine}).`;
    } else if (bestMove && bestChess.inCheck()) {
      bestIdeaNote = `${req.bestSan} ganhava tempo com xeque e assumia a iniciativa na linha ${pvLine}.`;
    }

    if (vulnerabilityNote) {
      return `${vulnerabilityNote} A avaliação caiu de ${evalBeforeLabel} para ${evalAfterLabel}.\n${bestIdeaNote}`;
    }
  } catch {
    // Fallback to evaluation delta description if FEN/UCI cannot be simulated
  }

  return `${req.playedSan} cede iniciativa e faz a avaliação cair de ${evalBeforeLabel} para ${evalAfterLabel} (queda de ${req.winDrop.toFixed(
    0
  )}% de chance de vitória).\nO lance mais forte era ${req.bestSan}, consolidando a posição com ${pvLine}.`;
}
