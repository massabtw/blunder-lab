import { NextRequest, NextResponse } from 'next/server';
import type { NormalizedGame } from '@/lib/chess/types';

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_GAMES = 15;
const CHESSCOM_USER_AGENT = 'BlunderLab/1.0 (https://github.com/blunderlab)';

class UpstreamHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function mapChessComResult(
  whiteResult?: string,
  blackResult?: string
): string {
  if (whiteResult === 'win') return '1-0';
  if (blackResult === 'win') return '0-1';
  const drawSet = new Set([
    'agreed',
    'repetition',
    'stalemate',
    'insufficient',
    '50move',
    'timevsinsufficient',
  ]);
  if (
    (whiteResult && drawSet.has(whiteResult)) ||
    (blackResult && drawSet.has(blackResult))
  ) {
    return '1/2-1/2';
  }
  return '*';
}

function extractPgnTag(pgn: string, tag: string): string | undefined {
  const match = pgn.match(new RegExp(`\\[${tag}\\s+"([^"]+)"\\]`));
  return match?.[1];
}

function formatOpeningFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const slug = url.split('/').pop();
  if (!slug) return undefined;
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'TimeoutError' ||
      err.name === 'AbortError' ||
      err.message.toLowerCase().includes('timeout'))
  );
}

interface ChessComGameRaw {
  url?: string;
  pgn?: string;
  time_control?: string;
  end_time?: number;
  eco?: string;
  rules?: string;
  white?: { username?: string; rating?: number; result?: string };
  black?: { username?: string; rating?: number; result?: string };
}

async function fetchChessComGames(username: string): Promise<NormalizedGame[]> {
  const cleanUser = encodeURIComponent(username.trim().toLowerCase());
  const archivesRes = await fetch(
    `https://api.chess.com/pub/player/${cleanUser}/games/archives`,
    {
      headers: {
        'User-Agent': CHESSCOM_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    }
  );

  if (archivesRes.status === 404) {
    throw new UpstreamHttpError(404, 'Usuário não encontrado no Chess.com.');
  }
  if (archivesRes.status === 429) {
    throw new UpstreamHttpError(
      429,
      'Limite de requisições do Chess.com atingido. Tente novamente em instantes.'
    );
  }
  if (!archivesRes.ok) {
    throw new UpstreamHttpError(
      502,
      'Falha ao consultar arquivos do Chess.com.'
    );
  }

  const archivesJson = (await archivesRes.json()) as { archives?: string[] };
  const archives = Array.isArray(archivesJson.archives)
    ? archivesJson.archives
    : [];

  if (archives.length === 0) {
    return [];
  }

  const collected: NormalizedGame[] = [];

  // Iterate backwards from the most recent archive until we collect MAX_GAMES standard PGN games.
  for (let i = archives.length - 1; i >= 0 && collected.length < MAX_GAMES; i -= 1) {
    const archiveUrl = archives[i];
    const monthRes = await fetch(archiveUrl, {
      headers: {
        'User-Agent': CHESSCOM_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (monthRes.status === 429) {
      if (collected.length > 0) break;
      throw new UpstreamHttpError(
        429,
        'Limite de requisições do Chess.com atingido. Tente novamente em instantes.'
      );
    }
    if (!monthRes.ok) continue;

    const monthJson = (await monthRes.json()) as { games?: ChessComGameRaw[] };
    const monthGames = Array.isArray(monthJson.games) ? monthJson.games : [];

    // Sort newest first inside the month archive
    const sorted = [...monthGames].sort(
      (a, b) => (b.end_time ?? 0) - (a.end_time ?? 0)
    );

    for (const g of sorted) {
      if (collected.length >= MAX_GAMES) break;
      if (!g.pgn || (g.rules && g.rules !== 'chess')) continue;

      const endTime = g.end_time;
      const dateStr = endTime
        ? new Date(endTime * 1000).toISOString().slice(0, 10).replace(/-/g, '.')
        : extractPgnTag(g.pgn, 'Date');

      collected.push({
        id: g.url ?? `chesscom-${endTime ?? collected.length}`,
        source: 'chesscom',
        url: g.url,
        white: g.white?.username ?? extractPgnTag(g.pgn, 'White') ?? 'Brancas',
        black: g.black?.username ?? extractPgnTag(g.pgn, 'Black') ?? 'Pretas',
        whiteElo: g.white?.rating,
        blackElo: g.black?.rating,
        result:
          extractPgnTag(g.pgn, 'Result') ??
          mapChessComResult(g.white?.result, g.black?.result),
        timeControl: g.time_control ?? extractPgnTag(g.pgn, 'TimeControl'),
        eco: extractPgnTag(g.pgn, 'ECO'),
        opening:
          extractPgnTag(g.pgn, 'Opening') ??
          formatOpeningFromUrl(g.eco) ??
          undefined,
        date: dateStr,
        endTime,
        pgn: g.pgn,
      });
    }
  }

  return collected.sort((a, b) => (b.endTime ?? 0) - (a.endTime ?? 0));
}

interface LichessGameRaw {
  id?: string;
  speed?: string;
  perf?: string;
  variant?: string;
  status?: string;
  winner?: 'white' | 'black';
  createdAt?: number;
  lastMoveAt?: number;
  pgn?: string;
  clock?: { initial?: number; increment?: number };
  opening?: { eco?: string; name?: string };
  players?: {
    white?: { user?: { name?: string }; rating?: number };
    black?: { user?: { name?: string }; rating?: number };
  };
}

function mapLichessResult(g: LichessGameRaw): string {
  if (g.winner === 'white') return '1-0';
  if (g.winner === 'black') return '0-1';
  if (g.status === 'draw' || g.status === 'stalemate') return '1/2-1/2';
  return '*';
}

async function fetchLichessGames(username: string): Promise<NormalizedGame[]> {
  const cleanUser = encodeURIComponent(username.trim());
  const url = `https://lichess.org/api/games/user/${cleanUser}?max=${MAX_GAMES}&pgnInJson=true&opening=true&perfType=ultraBullet,bullet,blitz,rapid,classical`;

  const res = await fetch(url, {
    headers: {
      Accept: 'application/x-ndjson',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });

  if (res.status === 404) {
    throw new UpstreamHttpError(404, 'Usuário não encontrado no Lichess.');
  }
  if (res.status === 429) {
    throw new UpstreamHttpError(
      429,
      'Limite de requisições do Lichess atingido. Aguarde alguns segundos.'
    );
  }
  if (!res.ok) {
    throw new UpstreamHttpError(502, 'Falha ao consultar partidas do Lichess.');
  }

  const rawText = await res.text();
  const lines = rawText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const games: NormalizedGame[] = [];

  for (const line of lines) {
    let g: LichessGameRaw;
    try {
      g = JSON.parse(line) as LichessGameRaw;
    } catch {
      continue;
    }

    if (!g.pgn || (g.variant && g.variant !== 'standard')) continue;

    const timestampMs = g.lastMoveAt ?? g.createdAt;
    const endTime = timestampMs ? Math.floor(timestampMs / 1000) : undefined;
    const dateStr = timestampMs
      ? new Date(timestampMs).toISOString().slice(0, 10).replace(/-/g, '.')
      : undefined;

    const timeControl =
      g.clock?.initial !== undefined
        ? `${g.clock.initial}+${g.clock.increment ?? 0}`
        : g.speed;

    games.push({
      id: g.id ? `lichess-${g.id}` : `lichess-${games.length}`,
      source: 'lichess',
      url: g.id ? `https://lichess.org/${g.id}` : undefined,
      white: g.players?.white?.user?.name ?? 'Brancas',
      black: g.players?.black?.user?.name ?? 'Pretas',
      whiteElo: g.players?.white?.rating,
      blackElo: g.players?.black?.rating,
      result: extractPgnTag(g.pgn, 'Result') ?? mapLichessResult(g),
      timeControl,
      eco: g.opening?.eco,
      opening: g.opening?.name,
      date: dateStr,
      endTime,
      pgn: g.pgn,
    });
  }

  return games.slice(0, MAX_GAMES);
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const platform = searchParams.get('platform')?.trim().toLowerCase();
  const username = searchParams.get('username')?.trim();

  if (!platform || (platform !== 'chesscom' && platform !== 'lichess')) {
    return NextResponse.json(
      { error: 'Parâmetro platform inválido. Use chesscom ou lichess.' },
      { status: 400 }
    );
  }

  if (!username || username.length < 2 || username.length > 50) {
    return NextResponse.json(
      { error: 'Informe um nome de usuário válido.' },
      { status: 400 }
    );
  }

  try {
    const games =
      platform === 'chesscom'
        ? await fetchChessComGames(username)
        : await fetchLichessGames(username);

    return NextResponse.json({ games }, { status: 200 });
  } catch (err) {
    if (err instanceof UpstreamHttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (isTimeoutError(err)) {
      return NextResponse.json(
        {
          error:
            'Tempo limite excedido ao consultar o servidor de partidas. Tente novamente.',
        },
        { status: 504 }
      );
    }
    return NextResponse.json(
      { error: 'Não foi possível importar as partidas no momento.' },
      { status: 502 }
    );
  }
}
