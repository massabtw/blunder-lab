import type {
  ColorSide,
  GameAnalysis,
  GamePhase,
  NormalizedGame,
  ParsedGame,
  TacticalTheme,
} from '@/lib/chess/types';

const HISTORY_STORAGE_KEY = 'blunderlab:history:v1';
const MAX_HISTORY_RECORDS = 100;

export interface AnalyzedGameRecord {
  gameId: string;
  analyzedAt: string;
  playerSide: ColorSide;
  playerName: string;
  opponentName: string;
  opening: string;
  eco?: string;
  result: string;
  overallAccuracy: number;
  phaseAccuracy: {
    opening: number | null;
    middlegame: number | null;
    endgame: number | null;
  };
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  themeCounts: Partial<Record<TacticalTheme, number>>;
}

export interface AggregatedHistoryStats {
  totalGames: number;
  avgAccuracy: number;
  totalBlunders: number;
  totalMistakes: number;
  phaseAverages: {
    opening: number | null;
    middlegame: number | null;
    endgame: number | null;
  };
  weakestPhase: GamePhase | null;
  themeRanking: Array<{ theme: TacticalTheme; count: number }>;
  openingStats: Array<{
    opening: string;
    eco?: string;
    games: number;
    avgAccuracy: number;
    blunders: number;
    mistakes: number;
  }>;
}

export function loadHistoryStore(): AnalyzedGameRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AnalyzedGameRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as AnalyzedGameRecord).gameId === 'string' &&
        typeof (item as AnalyzedGameRecord).overallAccuracy === 'number'
    );
  } catch {
    return [];
  }
}

export function saveHistoryStore(records: AnalyzedGameRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(records.slice(0, MAX_HISTORY_RECORDS))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearHistoryStore(): AnalyzedGameRecord[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  return [];
}

export function buildAnalyzedGameRecord(params: {
  game: NormalizedGame;
  parsedGame: ParsedGame;
  analysis: GameAnalysis;
  playerSide: ColorSide;
}): AnalyzedGameRecord {
  const { game, parsedGame, analysis, playerSide } = params;
  const sideSummary =
    playerSide === 'w' ? analysis.whiteSummary : analysis.blackSummary;

  const themeCounts: Partial<Record<TacticalTheme, number>> = {};
  for (const m of analysis.moves) {
    if (m.color !== playerSide) continue;
    if (
      m.classification !== 'blunder' &&
      m.classification !== 'mistake' &&
      m.classification !== 'inaccuracy'
    ) {
      continue;
    }
    for (const t of m.themes) {
      themeCounts[t] = (themeCounts[t] ?? 0) + 1;
    }
  }

  const opening =
    parsedGame.headers.opening ??
    game.opening ??
    (parsedGame.headers.eco
      ? `ECO ${parsedGame.headers.eco}`
      : 'Abertura não identificada');

  return {
    gameId: parsedGame.id || game.id,
    analyzedAt: new Date().toISOString(),
    playerSide,
    playerName:
      playerSide === 'w' ? parsedGame.headers.white : parsedGame.headers.black,
    opponentName:
      playerSide === 'w' ? parsedGame.headers.black : parsedGame.headers.white,
    opening,
    eco: parsedGame.headers.eco ?? game.eco,
    result: parsedGame.headers.result || game.result,
    overallAccuracy: sideSummary.accuracy,
    phaseAccuracy: {
      opening: sideSummary.phaseAccuracy.opening,
      middlegame: sideSummary.phaseAccuracy.middlegame,
      endgame: sideSummary.phaseAccuracy.endgame,
    },
    blunders: sideSummary.blunder,
    mistakes: sideSummary.mistake,
    inaccuracies: sideSummary.inaccuracy,
    themeCounts,
  };
}

export function upsertAnalyzedGameRecord(
  record: AnalyzedGameRecord
): AnalyzedGameRecord[] {
  const existing = loadHistoryStore();
  const filtered = existing.filter((r) => r.gameId !== record.gameId);
  const next = [record, ...filtered].slice(0, MAX_HISTORY_RECORDS);
  saveHistoryStore(next);
  return next;
}

export function aggregateHistory(
  records: AnalyzedGameRecord[]
): AggregatedHistoryStats {
  if (records.length === 0) {
    return {
      totalGames: 0,
      avgAccuracy: 0,
      totalBlunders: 0,
      totalMistakes: 0,
      phaseAverages: { opening: null, middlegame: null, endgame: null },
      weakestPhase: null,
      themeRanking: [],
      openingStats: [],
    };
  }

  let accSum = 0;
  let totalBlunders = 0;
  let totalMistakes = 0;

  const phaseTotals: Record<GamePhase, { sum: number; count: number }> = {
    opening: { sum: 0, count: 0 },
    middlegame: { sum: 0, count: 0 },
    endgame: { sum: 0, count: 0 },
  };

  const themeMap = new Map<TacticalTheme, number>();
  const openingMap = new Map<
    string,
    {
      opening: string;
      eco?: string;
      games: number;
      accSum: number;
      blunders: number;
      mistakes: number;
    }
  >();

  for (const rec of records) {
    accSum += rec.overallAccuracy;
    totalBlunders += rec.blunders;
    totalMistakes += rec.mistakes;

    (['opening', 'middlegame', 'endgame'] as const).forEach((phase) => {
      const val = rec.phaseAccuracy[phase];
      if (typeof val === 'number') {
        phaseTotals[phase].sum += val;
        phaseTotals[phase].count += 1;
      }
    });

    for (const [theme, count] of Object.entries(rec.themeCounts) as Array<
      [TacticalTheme, number]
    >) {
      if (typeof count === 'number' && count > 0) {
        themeMap.set(theme, (themeMap.get(theme) ?? 0) + count);
      }
    }

    const opKey = rec.opening.trim().toLowerCase();
    const cur = openingMap.get(opKey) ?? {
      opening: rec.opening,
      eco: rec.eco,
      games: 0,
      accSum: 0,
      blunders: 0,
      mistakes: 0,
    };
    cur.games += 1;
    cur.accSum += rec.overallAccuracy;
    cur.blunders += rec.blunders;
    cur.mistakes += rec.mistakes;
    if (!cur.eco && rec.eco) cur.eco = rec.eco;
    openingMap.set(opKey, cur);
  }

  const phaseAverages = {
    opening:
      phaseTotals.opening.count > 0
        ? phaseTotals.opening.sum / phaseTotals.opening.count
        : null,
    middlegame:
      phaseTotals.middlegame.count > 0
        ? phaseTotals.middlegame.sum / phaseTotals.middlegame.count
        : null,
    endgame:
      phaseTotals.endgame.count > 0
        ? phaseTotals.endgame.sum / phaseTotals.endgame.count
        : null,
  };

  let weakestPhase: GamePhase | null = null;
  let weakestScore = Number.POSITIVE_INFINITY;
  (['opening', 'middlegame', 'endgame'] as const).forEach((phase) => {
    const val = phaseAverages[phase];
    if (typeof val === 'number' && val < weakestScore) {
      weakestScore = val;
      weakestPhase = phase;
    }
  });

  const themeRanking = [...themeMap.entries()]
    .map(([theme, count]) => ({ theme, count }))
    .sort((a, b) => b.count - a.count);

  const openingStats = [...openingMap.values()]
    .map((o) => ({
      opening: o.opening,
      eco: o.eco,
      games: o.games,
      avgAccuracy: o.accSum / o.games,
      blunders: o.blunders,
      mistakes: o.mistakes,
    }))
    .sort((a, b) => b.games - a.games || a.avgAccuracy - b.avgAccuracy);

  return {
    totalGames: records.length,
    avgAccuracy: accSum / records.length,
    totalBlunders,
    totalMistakes,
    phaseAverages,
    weakestPhase,
    themeRanking,
    openingStats,
  };
}
