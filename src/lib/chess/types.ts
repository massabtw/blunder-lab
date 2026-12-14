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
  | 'brilliant'
  | 'great'
  | 'book'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export type TacticalTheme =
  | 'Peça pendurada'
  | 'Garfo'
  | 'Cravada / Raio-X'
  | 'Mate perdido'
  | 'Ameaça de mate ignorada'
  | 'Rei exposto'
  | 'Erro de abertura'
  | 'Troca desfavorável'
  | 'Final impreciso'
  | 'Sacrifício tático';

export interface PhaseAccuracySummary {
  opening: number | null;
  middlegame: number | null;
  endgame: number | null;
  counts: {
    opening: number;
    middlegame: number;
    endgame: number;
  };
}

export interface AnalyzedMove extends ParsedMove {
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  winProbBefore: number;
  winProbAfter: number;
  winDrop: number;
  cpLoss: number;
  isForced: boolean;
  phase: GamePhase;
  themes: TacticalTheme[];
  isBookDeviation?: boolean;
  refutationMove?: string;
  refutationMoveUci?: string;
  refutationPv?: string[];
  refutationPvUci?: string[];
  sacrificeInfo?: {
    piece: string;
    square: string;
    valueLoss: number;
  };
  accuracy: number;
  classification: MoveClassification;
}

export interface SideSummary {
  accuracy: number;
  brilliant?: number;
  great?: number;
  book?: number;
  best: number;
  good: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  totalMoves: number;
  phaseAccuracy: PhaseAccuracySummary;
}

export interface GameAnalysis {
  gameId: string;
  depth: number;
  moves: AnalyzedMove[];
  positions: EngineEval[];
  whiteSummary: SideSummary;
  blackSummary: SideSummary;
  bookDeviationPly: number | null;
  phaseRanges: {
    middlegameStartPly: number | null;
    endgameStartPly: number | null;
  };
}

export interface PuzzleItem {
  id: string;
  gameId: string;
  ply: number;
  moveNumber: number;
  playerColor: ColorSide;
  fenBefore: string;
  fenAfter?: string;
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
  refutationMove?: string;
  refutationPv?: string[];
  classification: 'mistake' | 'blunder';
  phase: GamePhase;
  themes: TacticalTheme[];
  winDrop: number;
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  opening?: string;
  eco?: string;
  whiteName?: string;
  blackName?: string;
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

export interface FcoCitation {
  section: string;
  page: number;
  excerpt?: string;
}

export interface OpeningGuideResponse {
  openingName: string;
  eco?: string;
  summary: string;
  whitePlans: string[];
  blackPlans: string[];
  pawnStructure: string;
  commonMistakes: string[];
  answer?: string;
  citations: FcoCitation[];
  source: 'groq' | 'local';
  fcoAvailable: boolean;
}

export interface CoachRequest {
  fen: string;
  fenAfter?: string;
  moveNumber?: number;
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  pvSan: string[];
  bestPvUci?: string[];
  refutationMove?: string;
  refutationPv?: string[];
  refutationPvUci?: string[];
  playerColor: ColorSide;
  classification: MoveClassification;
  winDrop: number;
  evalBeforeCp: number | null;
  evalBeforeMate: number | null;
  evalAfterCp: number | null;
  evalAfterMate: number | null;
  openingName?: string;
  eco?: string;
  phase?: GamePhase;
  themes?: TacticalTheme[];
  sacrificeInfo?: {
    piece: string;
    square: string;
    valueLoss: number;
  };
}

export interface CoachResponse {
  explanation: string;
  source: 'groq' | 'heuristic';
  model?: string;
  citations?: FcoCitation[];
}
