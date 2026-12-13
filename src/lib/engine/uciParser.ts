import { pvUciToSan, uciToSan } from '../chess/pgn.ts';
import type { ColorSide } from '../chess/types.ts';

export interface ParsedInfoLine {
  depth: number;
  multipv: number;
  cp: number | null;
  mate: number | null;
  pv: string[];
  isBound: boolean;
}

export interface MultiPvLine {
  rank: 1 | 2 | 3;
  depth: number;
  cp: number | null;
  mate: number | null;
  bestMoveUci: string;
  bestMoveSan: string;
  pvUci: string[];
  pvSan: string[];
}

export function parseUciInfoLine(line: string): ParsedInfoLine | null {
  if (!line.startsWith('info ')) return null;

  const depthMatch = line.match(/\bdepth\s+(\d+)/);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  if (!depthMatch || !scoreMatch) return null;

  const depth = Number.parseInt(depthMatch[1], 10);
  const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
  const multipv = multipvMatch ? Number.parseInt(multipvMatch[1], 10) : 1;

  const kind = scoreMatch[1];
  const rawValue = Number.parseInt(scoreMatch[2], 10);
  const isBound = /\b(upperbound|lowerbound)\b/.test(line);

  const pvMatch = line.match(/\bpv\s+(.+)$/);
  const pv = pvMatch
    ? pvMatch[1]
        .trim()
        .split(/\s+/)
        .filter((tok) => /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(tok))
    : [];

  return {
    depth,
    multipv: Number.isFinite(multipv) && multipv >= 1 ? multipv : 1,
    cp: kind === 'cp' ? rawValue : null,
    mate: kind === 'mate' ? rawValue : null,
    pv,
    isBound,
  };
}

export function mergeMultiPvParsedLine(
  exactByRank: Map<number, ParsedInfoLine>,
  fallbackByRank: Map<number, ParsedInfoLine>,
  info: ParsedInfoLine,
  maxLines = 3
): void {
  if (info.multipv < 1 || info.multipv > maxLines) return;

  const targetMap = info.isBound ? fallbackByRank : exactByRank;
  const existing = targetMap.get(info.multipv);
  if (!existing || info.depth >= existing.depth) {
    targetMap.set(info.multipv, info);
  }
}

export function buildMultiPvLines(
  fen: string,
  exactByRank: Map<number, ParsedInfoLine>,
  fallbackByRank: Map<number, ParsedInfoLine>,
  fallbackBestMoveUci?: string,
  maxLines = 3
): MultiPvLine[] {
  const turn: ColorSide = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const perspectiveSign = turn === 'b' ? -1 : 1;
  const result: MultiPvLine[] = [];

  for (let rank = 1; rank <= maxLines; rank += 1) {
    const exact = exactByRank.get(rank);
    const fb = fallbackByRank.get(rank);
    const chosen =
      exact && (!fb || exact.depth >= fb.depth - 1) ? exact : (exact ?? fb);

    if (!chosen) continue;

    const pvUci =
      chosen.pv.length > 0
        ? chosen.pv
        : rank === 1 && fallbackBestMoveUci
          ? [fallbackBestMoveUci]
          : [];
    const bestMoveUci =
      pvUci[0] || (rank === 1 ? fallbackBestMoveUci ?? '' : '');
    if (!bestMoveUci) continue;

    const cp =
      chosen.cp !== null && chosen.cp !== undefined
        ? chosen.cp * perspectiveSign
        : null;
    const mate =
      chosen.mate !== null && chosen.mate !== undefined
        ? chosen.mate * perspectiveSign
        : null;

    result.push({
      rank: rank as 1 | 2 | 3,
      depth: chosen.depth,
      cp,
      mate,
      bestMoveUci,
      bestMoveSan: uciToSan(fen, bestMoveUci),
      pvUci,
      pvSan: pvUci.length > 0 ? pvUciToSan(fen, pvUci, 6) : [],
    });
  }

  return result;
}
