export type ColorSide = 'w' | 'b';

export type GameSource = 'chesscom' | 'lichess' | 'pgn' | 'demo';

export interface NormalizedGame {
  id: string;
  source: GameSource;
  url?: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  timeControl?: string;
  opening?: string;
  eco?: string;
  date?: string;
  endTime?: number;
  pgn: string;
  summaryHint?: string;
}

export interface GameHeaders {
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  timeControl?: string;
  opening?: string;
  eco?: string;
  date?: string;
}

export interface ParsedMove {
  ply: number;
  moveNumber: number;
  color: ColorSide;
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
  piece: string;
  captured?: string;
  isCheck: boolean;
  isCheckmate: boolean;
}

export interface ParsedGame {
  id: string;
  headers: GameHeaders;
  initialFen: string;
  moves: ParsedMove[];
  pgn: string;
}

/**
 * Evaluation normalized to White's perspective:
 * positive = White advantage, negative = Black advantage.
 */
export interface EngineEval {
  cp: number | null;
  mate: number | null;
  depth: number;
  bestMoveUci: string;
  bestMoveSan: string;
  pvUci: string[];
  pvSan: string[];
}

export type MoveClassification =
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface AnalyzedMove extends ParsedMove {
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  winProbBefore: number;
  winProbAfter: number;
  winDrop: number;
  cpLoss: number;
  isForced: boolean;
  accuracy: number;
  classification: MoveClassification;
}

export interface SideSummary {
  accuracy: number;
  best: number;
  good: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  totalMoves: number;
}

export interface GameAnalysis {
  gameId: string;
  depth: number;
  moves: AnalyzedMove[];
  positions: EngineEval[];
  whiteSummary: SideSummary;
  blackSummary: SideSummary;
}

export interface PuzzleItem {
  id: string;
  gameId: string;
  ply: number;
  moveNumber: number;
  playerColor: ColorSide;
  fenBefore: string;
  opponentLastMove?: {
    from: string;
    to: string;
    san: string;
  };
  playedMoveSan: string;
  playedMoveUci: string;
  bestMoveUci: string;
  bestMoveSan: string;
  pvUci: string[];
  pvSan: string[];
  classification: 'mistake' | 'blunder';
  winDrop: number;
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  opening?: string;
}

export interface PuzzleAttemptRecord {
  puzzleId: string;
  solved: boolean;
  attempts: number;
  hintsUsed: number;
  lastPracticedAt: number;
}

export interface PuzzleStore {
  records: Record<string, PuzzleAttemptRecord>;
  totalAttempts: number;
  totalSolved: number;
}

export interface CoachRequest {
  fen: string;
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  pvSan: string[];
  playerColor: ColorSide;
  classification: MoveClassification;
  winDrop: number;
  evalBeforeCp: number | null;
  evalBeforeMate: number | null;
  evalAfterCp: number | null;
  evalAfterMate: number | null;
}

export interface CoachResponse {
  explanation: string;
  source: 'groq' | 'heuristic';
  model?: string;
}
