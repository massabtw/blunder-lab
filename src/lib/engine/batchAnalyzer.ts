import { parsePgnGame } from '@/lib/chess/pgn';
import type {
  ColorSide,
  GameAnalysis,
  NormalizedGame,
  ParsedGame,
} from '@/lib/chess/types';
import { getStockfishClient } from '@/lib/engine/stockfishClient';
import {
  buildAnalyzedGameRecord,
  loadHistoryStore,
  upsertAnalyzedGameRecord,
  type AnalyzedGameRecord,
} from '@/lib/insights/historyStore';
import {
  getCachedAnalysis,
  saveCachedAnalysis,
  type CachedAnalysisEntry,
} from '@/lib/storage/analysisCache';

export interface BatchProgress {
  currentGameIndex: number;
  totalGames: number;
  currentPly: number;
  totalPlies: number;
  overallPct: number;
  currentLabel: string;
  skippedCached: number;
  analyzedCount: number;
}

export interface BatchGameCompletedPayload {
  game: NormalizedGame;
  parsedGame: ParsedGame;
  analysis: GameAnalysis;
  cachedEntry: CachedAnalysisEntry | null;
  historyRecords: AnalyzedGameRecord[];
  fromCache: boolean;
}

export interface BatchAnalyzeOptions {
  games: NormalizedGame[];
  depth: 10 | 12;
  searchedUsername?: string | null;
  defaultSide?: ColorSide;
  signal?: AbortSignal;
  onProgress?: (progress: BatchProgress) => void;
  onGameCompleted?: (payload: BatchGameCompletedPayload) => void;
}

export interface BatchAnalyzeSummary {
  totalAttempted: number;
  analyzedCount: number;
  skippedCached: number;
}

function resolvePlayerSide(
  game: NormalizedGame,
  searchedUsername?: string | null,
  defaultSide: ColorSide = 'w'
): ColorSide {
  const lower = searchedUsername?.trim().toLowerCase();
  if (lower) {
    if (game.black.toLowerCase() === lower) return 'b';
    if (game.white.toLowerCase() === lower) return 'w';
  }
  return defaultSide;
}

export async function runBatchAnalysis(
  options: BatchAnalyzeOptions
): Promise<BatchAnalyzeSummary> {
  const {
    games,
    depth,
    searchedUsername,
    defaultSide = 'w',
    signal,
    onProgress,
    onGameCompleted,
  } = options;

  const totalGames = games.length;
  let analyzedCount = 0;
  let skippedCached = 0;
  let latestHistory = loadHistoryStore();

  const client = getStockfishClient();

  for (let i = 0; i < totalGames; i += 1) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const game = games[i];
    const currentLabel = `${game.white} vs ${game.black}`;

    let parsedGame: ParsedGame;
    try {
      parsedGame = parsePgnGame(game.pgn, game);
    } catch {
      onProgress?.({
        currentGameIndex: i + 1,
        totalGames,
        currentPly: 1,
        totalPlies: 1,
        overallPct: Math.round(((i + 1) / Math.max(1, totalGames)) * 100),
        currentLabel,
        skippedCached,
        analyzedCount,
      });
      continue;
    }

    const playerSide = resolvePlayerSide(game, searchedUsername, defaultSide);
    const totalPositions = parsedGame.moves.length + 1;

    const cached = await getCachedAnalysis(game.pgn, depth);
    if (cached) {
      skippedCached += 1;
      const rec = buildAnalyzedGameRecord({
        game,
        parsedGame,
        analysis: cached.analysis,
        playerSide,
      });
      latestHistory = upsertAnalyzedGameRecord(rec);

      onProgress?.({
        currentGameIndex: i + 1,
        totalGames,
        currentPly: totalPositions,
        totalPlies: totalPositions,
        overallPct: Math.round(((i + 1) / Math.max(1, totalGames)) * 100),
        currentLabel,
        skippedCached,
        analyzedCount,
      });

      onGameCompleted?.({
        game,
        parsedGame,
        analysis: cached.analysis,
        cachedEntry: cached,
        historyRecords: latestHistory,
        fromCache: true,
      });
      continue;
    }

    onProgress?.({
      currentGameIndex: i + 1,
      totalGames,
      currentPly: 0,
      totalPlies: totalPositions,
      overallPct: Math.round((i / Math.max(1, totalGames)) * 100),
      currentLabel,
      skippedCached,
      analyzedCount,
    });

    const analysis = await client.analyzeGame(parsedGame, {
      depth,
      signal,
      onProgress: (ply, total) => {
        const gameFraction = ply / Math.max(1, total);
        const overallPct = Math.min(
          100,
          Math.round(((i + gameFraction) / Math.max(1, totalGames)) * 100)
        );
        onProgress?.({
          currentGameIndex: i + 1,
          totalGames,
          currentPly: ply,
          totalPlies: total,
          overallPct,
          currentLabel,
          skippedCached,
          analyzedCount,
        });
      },
    });

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    analyzedCount += 1;
    const savedEntry = await saveCachedAnalysis({
      game,
      parsedGame,
      analysis,
      playerSide,
    });
    const rec = buildAnalyzedGameRecord({
      game,
      parsedGame,
      analysis,
      playerSide,
    });
    latestHistory = upsertAnalyzedGameRecord(rec);

    onGameCompleted?.({
      game,
      parsedGame,
      analysis,
      cachedEntry: savedEntry,
      historyRecords: latestHistory,
      fromCache: false,
    });
  }

  return {
    totalAttempted: totalGames,
    analyzedCount,
    skippedCached,
  };
}
