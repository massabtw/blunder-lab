import type { ColorSide, GameAnalysis, NormalizedGame, ParsedGame } from '@/lib/chess/types';

const DB_NAME = 'blunderlab-db';
const DB_VERSION = 1;
const STORE_NAME = 'analyses';
const MAX_CACHE_ENTRIES = 50;
export const ANALYSIS_CACHE_VERSION = 3;

export interface CachedAnalysisEntry {
  cacheKey: string;
  cacheVersion?: number;
  pgnHash: string;
  gameId: string;
  depth: number;
  white: string;
  black: string;
  whiteAccuracy: number;
  blackAccuracy: number;
  playerSide: ColorSide;
  opening?: string;
  eco?: string;
  result: string;
  pgn: string;
  analysis: GameAnalysis;
  savedAt: number;
  lastAccessedAt: number;
}

export interface SaveCachedAnalysisInput {
  game: NormalizedGame;
  parsedGame: ParsedGame;
  analysis: GameAnalysis;
  playerSide: ColorSide;
}

export function normalizePgnForHash(pgn: string): string {
  return pgn.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

/**
 * Deterministic 64-bit hash (dual 32-bit FNV-1a) for client-side cache keys.
 * Works synchronously in any JS runtime (browser or SSR/Node) without crypto dependency.
 */
export function hashPgn(pgn: string): string {
  const normalized = normalizePgnForHash(pgn);
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;

  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }

  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

export function makeAnalysisCacheKey(pgn: string, depth: number): string {
  return `${hashPgn(pgn)}:d${depth}:v${ANALYSIS_CACHE_VERSION}`;
}

function isCurrentCacheEntry(entry: CachedAnalysisEntry | undefined | null): entry is CachedAnalysisEntry {
  return Boolean(entry && entry.cacheVersion === ANALYSIS_CACHE_VERSION);
}

function getIndexedDbFactory(): IDBFactory | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.indexedDB ?? null;
  } catch {
    return null;
  }
}

function openDatabase(): Promise<IDBDatabase | null> {
  const idb = getIndexedDbFactory();
  if (!idb) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = idb.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, {
            keyPath: 'cacheKey',
          });
          store.createIndex('pgnHash', 'pgnHash', { unique: false });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
        }
      };

      request.onsuccess = () => {
        resolve(request.result);
      };

      request.onerror = () => {
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });
}

function readAllEntriesFromDb(db: IDBDatabase): Promise<CachedAnalysisEntry[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result)
          ? (req.result as CachedAnalysisEntry[])
          : [];
        list.sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getCachedAnalysis(
  pgn: string,
  depth: number
): Promise<CachedAnalysisEntry | null> {
  const db = await openDatabase();
  if (!db) return null;

  const key = makeAnalysisCacheKey(pgn, depth);

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);

      req.onsuccess = () => {
        const entry = req.result as CachedAnalysisEntry | undefined;
        if (!isCurrentCacheEntry(entry)) {
          resolve(null);
          return;
        }
        const touched: CachedAnalysisEntry = {
          ...entry,
          lastAccessedAt: Date.now(),
        };
        try {
          store.put(touched);
        } catch {
          // Ignore LRU timestamp update failures
        }
        resolve(touched);
      };

      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function getBestCachedAnalysisForPgn(
  pgn: string,
  preferredDepth?: number
): Promise<CachedAnalysisEntry | null> {
  if (typeof preferredDepth === 'number') {
    const exact = await getCachedAnalysis(pgn, preferredDepth);
    if (exact) return exact;
  }

  const db = await openDatabase();
  if (!db) return null;

  const pgnHash = hashPgn(pgn);
  const all = await readAllEntriesFromDb(db);
  const matches = all.filter(
    (entry) => entry.pgnHash === pgnHash && isCurrentCacheEntry(entry)
  );
  if (matches.length === 0) {
    db.close();
    return null;
  }

  matches.sort((a, b) => b.depth - a.depth || b.lastAccessedAt - a.lastAccessedAt);
  const best = matches[0];

  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const touched: CachedAnalysisEntry = {
      ...best,
      lastAccessedAt: Date.now(),
    };
    tx.objectStore(STORE_NAME).put(touched);
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
    return touched;
  } catch {
    db.close();
    return best;
  }
}

export async function saveCachedAnalysis(
  input: SaveCachedAnalysisInput
): Promise<CachedAnalysisEntry | null> {
  const db = await openDatabase();
  if (!db) return null;

  const now = Date.now();
  const pgnHash = hashPgn(input.game.pgn);
  const cacheKey = makeAnalysisCacheKey(input.game.pgn, input.analysis.depth);

  const entry: CachedAnalysisEntry = {
    cacheKey,
    cacheVersion: ANALYSIS_CACHE_VERSION,
    pgnHash,
    gameId: input.parsedGame.id || input.game.id,
    depth: input.analysis.depth,
    white: input.parsedGame.headers.white || input.game.white,
    black: input.parsedGame.headers.black || input.game.black,
    whiteAccuracy: input.analysis.whiteSummary.accuracy,
    blackAccuracy: input.analysis.blackSummary.accuracy,
    playerSide: input.playerSide,
    opening: input.parsedGame.headers.opening ?? input.game.opening,
    eco: input.parsedGame.headers.eco ?? input.game.eco,
    result: input.parsedGame.headers.result || input.game.result,
    pgn: input.game.pgn,
    analysis: input.analysis,
    savedAt: now,
    lastAccessedAt: now,
  };

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });

    const all = await readAllEntriesFromDb(db);
    if (all.length > MAX_CACHE_ENTRIES) {
      const toDelete = all.slice(MAX_CACHE_ENTRIES);
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const stale of toDelete) {
          store.delete(stale.cacheKey);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }

    db.close();
    return entry;
  } catch {
    db.close();
    return null;
  }
}

export async function listCachedAnalyses(): Promise<CachedAnalysisEntry[]> {
  const db = await openDatabase();
  if (!db) return [];
  const list = await readAllEntriesFromDb(db);
  db.close();
  return list.filter((entry) => isCurrentCacheEntry(entry));
}

export async function deleteCachedAnalysis(cacheKey: string): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(cacheKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export async function clearAnalysisCache(): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}
