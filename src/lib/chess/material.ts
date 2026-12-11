import { Chess } from 'chess.js';
import type { PieceType } from '@/components/board/pieces';

const STARTING_COUNTS: Record<Exclude<PieceType, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const PIECE_VALUES: Record<Exclude<PieceType, 'k'>, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
};

const ORDER: Array<Exclude<PieceType, 'k'>> = ['q', 'r', 'b', 'n', 'p'];

export interface MaterialSummary {
  capturedByWhite: Array<Exclude<PieceType, 'k'>>;
  capturedByBlack: Array<Exclude<PieceType, 'k'>>;
  whiteAdvantage: number;
  blackAdvantage: number;
}

export function computeMaterialSummary(fen: string): MaterialSummary {
  const empty: MaterialSummary = {
    capturedByWhite: [],
    capturedByBlack: [],
    whiteAdvantage: 0,
    blackAdvantage: 0,
  };

  try {
    const chess = new Chess(fen);
    const board = chess.board();
    const presentWhite: Record<Exclude<PieceType, 'k'>, number> = {
      q: 0,
      r: 0,
      b: 0,
      n: 0,
      p: 0,
    };
    const presentBlack: Record<Exclude<PieceType, 'k'>, number> = {
      q: 0,
      r: 0,
      b: 0,
      n: 0,
      p: 0,
    };

    let whiteTotal = 0;
    let blackTotal = 0;

    for (const row of board) {
      for (const cell of row) {
        if (!cell || cell.type === 'k') continue;
        const type = cell.type as Exclude<PieceType, 'k'>;
        if (cell.color === 'w') {
          presentWhite[type] += 1;
          whiteTotal += PIECE_VALUES[type];
        } else {
          presentBlack[type] += 1;
          blackTotal += PIECE_VALUES[type];
        }
      }
    }

    const capturedByWhite: Array<Exclude<PieceType, 'k'>> = [];
    const capturedByBlack: Array<Exclude<PieceType, 'k'>> = [];

    for (const type of ORDER) {
      const missingBlack = Math.max(0, STARTING_COUNTS[type] - presentBlack[type]);
      for (let i = 0; i < missingBlack; i += 1) {
        capturedByWhite.push(type);
      }
      const missingWhite = Math.max(0, STARTING_COUNTS[type] - presentWhite[type]);
      for (let i = 0; i < missingWhite; i += 1) {
        capturedByBlack.push(type);
      }
    }

    const diff = whiteTotal - blackTotal;
    return {
      capturedByWhite,
      capturedByBlack,
      whiteAdvantage: diff > 0 ? diff : 0,
      blackAdvantage: diff < 0 ? -diff : 0,
    };
  } catch {
    return empty;
  }
}
