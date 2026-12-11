import fs from 'node:fs';
import path from 'node:path';

export interface FcoChunk {
  id: string;
  page: number;
  section: string;
  openingTags: string[];
  movesMentioned: string[];
  text: string;
}

interface FcoIndexFile {
  version: number;
  sourceFile: string;
  generatedAt: string;
  totalPages: number;
  totalChunks: number;
  sections: string[];
  chunks: FcoChunk[];
}

export interface FcoHit {
  chunk: FcoChunk;
  score: number;
}

export interface FcoSearchResult {
  available: boolean;
  totalChunks: number;
  hits: FcoHit[];
}

const PT_TO_EN_SYNONYMS: Array<[RegExp, string]> = [
  [/\babertura\s+italiana\b|\bitaliana\b/g, 'italian game giuoco piano'],
  [/\bespanhola\b|\bruy\s+lopez\b/g, 'ruy lopez spanish'],
  [/\bsiciliana\b|\bdefesa\s+siciliana\b/g, 'sicilian defence defense'],
  [/\bfrancesa\b|\bdefesa\s+francesa\b/g, 'french defence defense'],
  [/\bcaro[\s-]?kann\b/g, 'caro-kann'],
  [/\bgambito\s+da\s+dama\b/g, 'queens gambit'],
  [/\brecusado\b/g, 'declined'],
  [/\baceito\b/g, 'accepted'],
  [/\blondres\b|\bsistema\s+london\b/g, 'london system'],
  [/\binglesa\b|\babertura\s+inglesa\b/g, 'english opening symmetrical'],
  [/\b[ií]ndia\s+do\s+rei\b/g, 'kings indian'],
  [/\bnimzo[\s-]?[ií]ndia\b/g, 'nimzo-indian'],
  [/\b[ií]ndia\s+da\s+dama\b/g, 'queens indian'],
  [/\bescandinava\b/g, 'scandinavian'],
  [/\bpetroff\b|\bpetrov\b|\brussa\b/g, 'petroff'],
  [/\bescocesa\b/g, 'scotch'],
  [/\bdois\s+cavalos\b/g, 'two knights'],
  [/\bquatro\s+cavalos\b/g, 'four knights'],
  [/\bgambito\s+do\s+rei\b/g, 'kings gambit'],
  [/\bholandesa\b/g, 'dutch'],
  [/\beslava\b/g, 'slav'],
  [/\bsemi[\s-]?eslava\b/g, 'semi-slav'],
  [/\bgr[uü]nfeld\b/g, 'grunfeld'],
  [/\breti\b|\br[eé]ti\b/g, 'reti'],
  [/\bpirc\b/g, 'pirc'],
  [/\bmoderna\b/g, 'modern'],
  [/\balekhine\b/g, 'alekhine'],
  [/\bestrutura\s+de\s+pe[oõ]es\b/g, 'pawn structure'],
  [/\bplanos?\b/g, 'plan plans idea'],
  [/\bcentro\b/g, 'centre center'],
  [/\bataque\b/g, 'attack'],
  [/\bdesenvolvimento\b/g, 'development'],
  [/\broque\b/g, 'castling castle'],
  [/\berros?\b/g, 'mistake blunder dubious'],
  [/\bvantagem\b/g, 'advantage'],
  [/\bsacrif[ií]cio\b/g, 'sacrifice'],
  [/\bbispo\b/g, 'bishop'],
  [/\bcavalo\b/g, 'knight'],
  [/\btorre\b/g, 'rook'],
  [/\bdama\b/g, 'queen'],
  [/\bpe[aã]o\b/g, 'pawn'],
];

const ECO_RANGES: Array<{
  letter: string;
  min: number;
  max: number;
  keywords: string[];
}> = [
  { letter: 'A', min: 0, max: 3, keywords: ['other flank openings', 'bird', 'larsen'] },
  { letter: 'A', min: 4, max: 9, keywords: ['reti opening', '1 nf3'] },
  { letter: 'A', min: 10, max: 39, keywords: ['english opening', 'symmetrical english', 'reversed sicilian', '1 c4'] },
  { letter: 'A', min: 40, max: 55, keywords: ['other 1 d4 openings', 'benoni'] },
  { letter: 'A', min: 56, max: 79, keywords: ['benoni and benko', 'benoni', 'benko'] },
  { letter: 'A', min: 80, max: 99, keywords: ['dutch defence'] },
  { letter: 'B', min: 0, max: 1, keywords: ['scandinavian', 'other 1 e4 openings'] },
  { letter: 'B', min: 2, max: 5, keywords: ['alekhine defence'] },
  { letter: 'B', min: 6, max: 9, keywords: ['pirc defence', 'modern'] },
  { letter: 'B', min: 10, max: 19, keywords: ['caro-kann defence'] },
  { letter: 'B', min: 20, max: 99, keywords: ['sicilian defence', 'najdorf', 'dragon'] },
  { letter: 'C', min: 0, max: 19, keywords: ['french defence'] },
  { letter: 'C', min: 20, max: 29, keywords: ['other 1 e4 e5 openings', 'vienna', 'bishop'] },
  { letter: 'C', min: 30, max: 39, keywords: ['kings gambit'] },
  { letter: 'C', min: 40, max: 41, keywords: ['other 1 e4 e5 openings', 'philidor'] },
  { letter: 'C', min: 42, max: 43, keywords: ['petroff defence'] },
  { letter: 'C', min: 44, max: 45, keywords: ['scotch opening'] },
  { letter: 'C', min: 46, max: 49, keywords: ['four knights game'] },
  { letter: 'C', min: 50, max: 59, keywords: ['italian game', 'giuoco piano', 'two knights'] },
  { letter: 'C', min: 60, max: 99, keywords: ['ruy lopez'] },
  { letter: 'D', min: 0, max: 5, keywords: ['other 1 d4 d5 openings', 'london system', 'colle', 'torre'] },
  { letter: 'D', min: 6, max: 19, keywords: ['slav and semi-slav', 'queens gambit'] },
  { letter: 'D', min: 20, max: 29, keywords: ['queens gambit accepted'] },
  { letter: 'D', min: 30, max: 69, keywords: ['queens gambit declined'] },
  { letter: 'D', min: 70, max: 99, keywords: ['grunfeld defence'] },
  { letter: 'E', min: 0, max: 10, keywords: ['other 1 d4 nf6 openings', 'catalan'] },
  { letter: 'E', min: 11, max: 11, keywords: ['bogo-indian defence'] },
  { letter: 'E', min: 12, max: 19, keywords: ['queens indian defence'] },
  { letter: 'E', min: 20, max: 59, keywords: ['nimzo-indian defence'] },
  { letter: 'E', min: 60, max: 99, keywords: ['kings indian defence'] },
];

export function mapEcoToKeywords(eco?: string): string[] {
  if (!eco) return [];
  const match = eco.trim().toUpperCase().match(/^([A-E])(\d{2})$/);
  if (!match) return [];
  const letter = match[1];
  const num = Number.parseInt(match[2], 10);

  for (const r of ECO_RANGES) {
    if (r.letter === letter && num >= r.min && num <= r.max) {
      return r.keywords;
    }
  }
  return [];
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s\-+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function expandQueryToEnglish(raw: string): string {
  let text = raw
    .toLowerCase()
    .replace(/[’']/g, '');
  for (const [pattern, replacement] of PT_TO_EN_SYNONYMS) {
    text = text.replace(pattern, ` ${replacement} `);
  }
  return normalizeText(text);
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'is',
  'are', 'with', 'this', 'that', 'by', 'as', 'from', 'o', 'e', 'de', 'da',
  'do', 'das', 'dos', 'em', 'na', 'no', 'com', 'para', 'por', 'que', 'um',
  'uma', 'os', 'as', 'se', 'como', 'qual', 'quais', 'sobre',
]);

function tokenize(text: string): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

interface IndexedEntry {
  chunk: FcoChunk;
  tf: Map<string, number>;
  length: number;
  sectionNorm: string;
  tagsNorm: string;
  movesSet: Set<string>;
}

interface PreparedIndex {
  available: boolean;
  sections: string[];
  entries: IndexedEntry[];
  idf: Map<string, number>;
  avgDocLen: number;
}

let cachedIndex: PreparedIndex | null = null;

function buildPreparedIndex(): PreparedIndex {
  const indexPath = path.join(process.cwd(), 'data', 'fco-index.json');
  if (!fs.existsSync(indexPath)) {
    return {
      available: false,
      sections: [],
      entries: [],
      idf: new Map(),
      avgDocLen: 1,
    };
  }

  try {
    const raw = fs.readFileSync(indexPath, 'utf8');
    const parsed = JSON.parse(raw) as FcoIndexFile;
    const chunks = Array.isArray(parsed.chunks) ? parsed.chunks : [];

    const docFreq = new Map<string, number>();
    const entries: IndexedEntry[] = [];
    let totalLen = 0;

    for (const chunk of chunks) {
      const tokens = tokenize(
        `${chunk.section} ${chunk.openingTags.join(' ')} ${chunk.text}`
      );
      const tf = new Map<string, number>();
      for (const tok of tokens) {
        tf.set(tok, (tf.get(tok) ?? 0) + 1);
      }
      for (const tok of tf.keys()) {
        docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
      }
      totalLen += tokens.length;

      entries.push({
        chunk,
        tf,
        length: tokens.length,
        sectionNorm: normalizeText(chunk.section),
        tagsNorm: normalizeText(chunk.openingTags.join(' ')),
        movesSet: new Set(
          chunk.movesMentioned.map((m) => m.replace(/^\d+\.+\s*/, '').trim())
        ),
      });
    }

    const N = Math.max(1, entries.length);
    const idf = new Map<string, number>();
    for (const [term, df] of docFreq.entries()) {
      idf.set(term, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
    }

    return {
      available: entries.length > 0,
      sections: parsed.sections ?? [],
      entries,
      idf,
      avgDocLen: totalLen / N || 1,
    };
  } catch {
    return {
      available: false,
      sections: [],
      entries: [],
      idf: new Map(),
      avgDocLen: 1,
    };
  }
}

function getIndex(): PreparedIndex {
  if (!cachedIndex) {
    cachedIndex = buildPreparedIndex();
  }
  return cachedIndex;
}

export function resetFcoIndexCache(): void {
  cachedIndex = null;
}

export function isFcoAvailable(): boolean {
  return getIndex().available;
}

export function getFcoMetadata(): {
  available: boolean;
  totalChunks: number;
  sections: string[];
} {
  const idx = getIndex();
  return {
    available: idx.available,
    totalChunks: idx.entries.length,
    sections: idx.sections,
  };
}

export interface SearchFcoParams {
  query?: string;
  openingName?: string;
  eco?: string;
  moves?: string[];
  topK?: number;
}

export function searchFco(params: SearchFcoParams): FcoSearchResult {
  const index = getIndex();
  if (!index.available) {
    return { available: false, totalChunks: 0, hits: [] };
  }

  const ecoKeywords = mapEcoToKeywords(params.eco);
  const openingExpanded = params.openingName
    ? expandQueryToEnglish(params.openingName)
    : '';
  const queryExpanded = params.query ? expandQueryToEnglish(params.query) : '';

  const combinedText = [
    openingExpanded,
    ecoKeywords.join(' '),
    queryExpanded,
  ]
    .filter(Boolean)
    .join(' ');

  const queryTokens = Array.from(new Set(tokenize(combinedText)));
  const openingTokens = Array.from(
    new Set(tokenize(`${openingExpanded} ${ecoKeywords.join(' ')}`))
  );
  const cleanMoves = (params.moves ?? [])
    .map((m) => m.replace(/^\d+\.+\s*/, '').trim())
    .filter((m) => m.length >= 2);

  const k1 = 1.5;
  const b = 0.75;
  const topK = params.topK ?? 5;

  const scored: FcoHit[] = [];

  for (const entry of index.entries) {
    let score = 0;

    // 1. BM25 text score
    for (const term of queryTokens) {
      const freq = entry.tf.get(term) ?? 0;
      if (freq === 0) continue;
      const idf = index.idf.get(term) ?? 0;
      const denom = freq + k1 * (1 - b + (b * entry.length) / index.avgDocLen);
      score += idf * ((freq * (k1 + 1)) / denom);
    }

    // 2. Section & opening tag boost
    for (const tok of openingTokens) {
      if (entry.sectionNorm.includes(tok)) {
        score += 3.5;
      } else if (entry.tagsNorm.includes(tok)) {
        score += 2.2;
      }
    }

    // 3. Mentioned moves match boost
    if (cleanMoves.length > 0) {
      let moveMatches = 0;
      for (const mv of cleanMoves) {
        if (entry.movesSet.has(mv)) {
          moveMatches += 1;
        }
      }
      score += Math.min(4, moveMatches * 0.8);
    }

    if (score > 0) {
      scored.push({ chunk: entry.chunk, score: Number(score.toFixed(3)) });
    }
  }

  scored.sort((aHit, bHit) => bHit.score - aHit.score);

  // Deduplicate adjacent/identical pages slightly so results span rich context
  const selected: FcoHit[] = [];
  const pageCount = new Map<number, number>();
  for (const hit of scored) {
    const cnt = pageCount.get(hit.chunk.page) ?? 0;
    if (cnt >= 2) continue;
    selected.push(hit);
    pageCount.set(hit.chunk.page, cnt + 1);
    if (selected.length >= topK) break;
  }

  return {
    available: true,
    totalChunks: index.entries.length,
    hits: selected,
  };
}
