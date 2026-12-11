import { Chess } from 'chess.js';
import type {
  ColorSide,
  GameHeaders,
  NormalizedGame,
  ParsedGame,
  ParsedMove,
} from './types.ts';

function parseOptionalInt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function cleanHeaderValue(value: string | undefined): string | undefined {
  if (!value || value === '?' || value === '-') return undefined;
  return value.trim();
}

export function extractPgnHeaders(
  rawHeaders: Record<string, string | undefined>,
  fallback?: Partial<NormalizedGame>
): GameHeaders {
  const eco = cleanHeaderValue(rawHeaders.ECO) ?? fallback?.eco;
  const opening =
    cleanHeaderValue(rawHeaders.Opening) ??
    fallback?.opening ??
    (eco ? `Abertura ${eco}` : undefined);

  return {
    white: cleanHeaderValue(rawHeaders.White) ?? fallback?.white ?? 'Brancas',
    black: cleanHeaderValue(rawHeaders.Black) ?? fallback?.black ?? 'Pretas',
    whiteElo: parseOptionalInt(rawHeaders.WhiteElo) ?? fallback?.whiteElo,
    blackElo: parseOptionalInt(rawHeaders.BlackElo) ?? fallback?.blackElo,
    result: cleanHeaderValue(rawHeaders.Result) ?? fallback?.result ?? '*',
    timeControl: cleanHeaderValue(rawHeaders.TimeControl) ?? fallback?.timeControl,
    opening,
    eco,
    date: cleanHeaderValue(rawHeaders.Date) ?? fallback?.date,
  };
}

export function parseUciMove(uci: string): {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
} | null {
  const trimmed = uci.trim().toLowerCase();
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(trimmed)) {
    return null;
  }
  const promotion =
    trimmed.length === 5 ? (trimmed[4] as 'q' | 'r' | 'b' | 'n') : undefined;
  return {
    from: trimmed.slice(0, 2),
    to: trimmed.slice(2, 4),
    promotion,
  };
}

export function uciToSan(fen: string, uci: string): string {
  const parsed = parseUciMove(uci);
  if (!parsed) return uci;
  try {
    const chess = new Chess(fen);
    const move = chess.move(parsed);
    return move ? move.san : uci;
  } catch {
    return uci;
  }
}

export function pvUciToSan(
  fen: string,
  pvUci: string[],
  maxPlies = 6
): string[] {
  const result: string[] = [];
  try {
    const chess = new Chess(fen);
    for (const uci of pvUci.slice(0, maxPlies)) {
      const parsed = parseUciMove(uci);
      if (!parsed) break;
      const move = chess.move(parsed);
      if (!move) break;
      result.push(move.san);
    }
  } catch {
    return result;
  }
  return result;
}

export function parsePgnGame(
  pgn: string,
  meta?: Partial<NormalizedGame>
): ParsedGame {
  const trimmed = pgn.trim();
  if (!trimmed) {
    throw new Error('PGN vazio. Cole uma partida válida para analisar.');
  }

  const chess = new Chess();
  try {
    chess.loadPgn(trimmed, { strict: false });
  } catch {
    throw new Error(
      'Não foi possível interpretar este PGN. Verifique a notação dos lances.'
    );
  }

  const rawHeaders = chess.getHeaders();
  const headers = extractPgnHeaders(rawHeaders, meta);
  const verboseHistory = chess.history({ verbose: true });

  if (verboseHistory.length === 0) {
    throw new Error('A partida não possui lances válidos.');
  }

  const initialFen =
    cleanHeaderValue(rawHeaders.FEN) ??
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const moves: ParsedMove[] = verboseHistory.map((m, idx) => {
    const ply = idx + 1;
    const moveNumber = Math.floor(idx / 2) + 1;
    const promotion = m.promotion ? m.promotion : undefined;
    const uci = `${m.from}${m.to}${promotion ?? ''}`;
    const isCheckmate = m.san.endsWith('#');
    const isCheck = isCheckmate || m.san.endsWith('+');

    return {
      ply,
      moveNumber,
      color: m.color as ColorSide,
      san: m.san,
      uci,
      from: m.from,
      to: m.to,
      promotion,
      fenBefore: m.before,
      fenAfter: m.after,
      piece: m.piece,
      captured: m.captured,
      isCheck,
      isCheckmate,
    };
  });

  const id =
    meta?.id ??
    `pgn-${headers.white}-${headers.black}-${moves.length}-${moves[0]?.san ?? '0'}`
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-');

  return {
    id,
    headers,
    initialFen,
    moves,
    pgn: trimmed,
  };
}
