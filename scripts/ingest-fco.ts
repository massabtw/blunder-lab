import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface FcoChunk {
  id: string;
  page: number;
  section: string;
  openingTags: string[];
  movesMentioned: string[];
  text: string;
}

export interface FcoIndexFile {
  version: number;
  sourceFile: string;
  generatedAt: string;
  totalPages: number;
  totalChunks: number;
  sections: string[];
  chunks: FcoChunk[];
}

interface OutlineRange {
  startPage: number;
  title: string;
}

const DEFAULT_PDF_PATH =
  'C:\\Users\\55419\\Downloads\\Fundamental Chess Openings.pdf';

const TARGET_CHUNK_MIN = 800;
const TARGET_CHUNK_MAX = 1200;
const CHUNK_OVERLAP = 150;

const SECTION_TAGS: Array<{ pattern: RegExp; tags: string[] }> = [
  { pattern: /queen[’']?s gambit declined/i, tags: ['queens gambit declined', 'qgd', 'd30-d69', '1.d4 d5'] },
  { pattern: /slav and semi-slav/i, tags: ['slav defense', 'semi-slav', 'd10-d19', 'd43-d49', '1.d4 d5'] },
  { pattern: /queen[’']?s gambit accepted/i, tags: ['queens gambit accepted', 'qga', 'd20-d29', '1.d4 d5'] },
  { pattern: /other 1 d4 d5/i, tags: ['london system', 'colle', 'torre', 'trompowsky', 'd00-d09', '1.d4 d5'] },
  { pattern: /nimzo-indian/i, tags: ['nimzo-indian', 'e20-e59', '1.d4 nf6'] },
  { pattern: /queen[’']?s indian/i, tags: ['queens indian', 'e12-e19', '1.d4 nf6'] },
  { pattern: /bogo-indian/i, tags: ['bogo-indian', 'e11', '1.d4 nf6'] },
  { pattern: /king[’']?s indian/i, tags: ['kings indian', 'kid', 'e60-e99', '1.d4 nf6'] },
  { pattern: /grünfeld|grunfeld/i, tags: ['grunfeld', 'd70-d99', '1.d4 nf6'] },
  { pattern: /benoni|benko/i, tags: ['benoni', 'benko gambit', 'a56-a79', '1.d4 nf6'] },
  { pattern: /dutch defence/i, tags: ['dutch defense', 'a80-a99', '1.d4 f5'] },
  { pattern: /other 1 d4 openings/i, tags: ['london system', 'trompowsky', 'veresov', 'd00-d05', 'a40-a49'] },
  { pattern: /symmetrical english|reversed sicilian|other english/i, tags: ['english opening', 'a10-a39', '1.c4'] },
  { pattern: /réti|reti/i, tags: ['reti opening', 'a04-a09', '1.nf3'] },
  { pattern: /other flank/i, tags: ['flank opening', 'bird', 'larsen', 'a00-a03'] },
  { pattern: /ruy lopez/i, tags: ['ruy lopez', 'spanish', 'c60-c99', '1.e4 e5'] },
  { pattern: /italian game/i, tags: ['italian game', 'giuoco piano', 'evans gambit', 'two knights', 'c50-c59', '1.e4 e5'] },
  { pattern: /scotch opening/i, tags: ['scotch game', 'c44-c45', '1.e4 e5'] },
  { pattern: /four knights/i, tags: ['four knights', 'c46-c49', '1.e4 e5'] },
  { pattern: /petroff/i, tags: ['petroff defense', 'russian game', 'c42-c43', '1.e4 e5'] },
  { pattern: /king[’']?s gambit/i, tags: ['kings gambit', 'c30-c39', '1.e4 e5'] },
  { pattern: /other 1 e4 e5/i, tags: ['philidor', 'vienna', 'bishop opening', 'c20-c41', '1.e4 e5'] },
  { pattern: /french defence/i, tags: ['french defense', 'c00-c19', '1.e4 e6'] },
  { pattern: /caro-kann/i, tags: ['caro-kann', 'b10-b19', '1.e4 c6'] },
  { pattern: /sicilian defence/i, tags: ['sicilian defense', 'najdorf', 'dragon', 'sveshnikov', 'b20-b99', '1.e4 c5'] },
  { pattern: /alekhine/i, tags: ['alekhine defense', 'b02-b05', '1.e4 nf6'] },
  { pattern: /pirc/i, tags: ['pirc defense', 'modern defense', 'b06-b09', '1.e4 d6'] },
  { pattern: /other 1 e4/i, tags: ['scandinavian', 'b00-b01', '1.e4 d5'] },
];

const EXTRA_KEYWORD_TAGS: Array<{ pattern: RegExp; tag: string }> = [
  { pattern: /\bgiuoco piano\b/i, tag: 'giuoco piano' },
  { pattern: /\btwo knights\b/i, tag: 'two knights' },
  { pattern: /\bnajdorf\b/i, tag: 'najdorf' },
  { pattern: /\bdragon\b/i, tag: 'dragon' },
  { pattern: /\blondon\b/i, tag: 'london system' },
  { pattern: /\bscandinavian\b/i, tag: 'scandinavian' },
  { pattern: /\btrompowsky\b/i, tag: 'trompowsky' },
  { pattern: /\bberlin\b/i, tag: 'berlin defense' },
  { pattern: /\bmarshall\b/i, tag: 'marshall attack' },
  { pattern: /\bwinawer\b/i, tag: 'winawer' },
  { pattern: /\btarrasch\b/i, tag: 'tarrasch' },
  { pattern: /\bexchange variation\b/i, tag: 'exchange variation' },
  { pattern: /\badvance variation\b/i, tag: 'advance variation' },
];

function cleanPageText(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(White to play|Black to play)\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractMovesMentioned(text: string): string[] {
  const matches = text.match(
    /\b(?:\d{1,2}\.{1,3}\s*)?(?:O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?|[a-h][1-8](?:=[QRBN])?[+#]?)\b/g
  );
  if (!matches) return [];
  const unique = new Set<string>();
  for (const m of matches) {
    const normalized = m.replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O').trim();
    if (normalized.length >= 2) {
      unique.add(normalized);
    }
    if (unique.size >= 24) break;
  }
  return Array.from(unique);
}

function detectOpeningTags(section: string, text: string): string[] {
  const tags = new Set<string>();
  for (const entry of SECTION_TAGS) {
    if (entry.pattern.test(section)) {
      for (const t of entry.tags) tags.add(t);
    }
  }
  for (const extra of EXTRA_KEYWORD_TAGS) {
    if (extra.pattern.test(section) || extra.pattern.test(text)) {
      tags.add(extra.tag);
    }
  }
  if (tags.size === 0) {
    tags.add(section.toLowerCase());
  }
  return Array.from(tags);
}

function chunkText(text: string): string[] {
  if (text.length <= TARGET_CHUNK_MAX) {
    return text.length >= 120 ? [text] : [];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    const remaining = text.length - start;
    if (remaining <= TARGET_CHUNK_MAX) {
      const tail = text.slice(start).trim();
      if (tail.length >= 120 || chunks.length === 0) {
        chunks.push(tail);
      }
      break;
    }

    let end = start + TARGET_CHUNK_MAX;
    // Prefer splitting at a sentence boundary between MIN and MAX
    const slice = text.slice(start, end);
    const minCut = Math.min(slice.length - 1, TARGET_CHUNK_MIN);
    let bestBreak = -1;

    for (let i = slice.length - 1; i >= minCut; i -= 1) {
      const ch = slice[i];
      if ((ch === '.' || ch === '?' || ch === '!') && slice[i + 1] === ' ') {
        bestBreak = i + 1;
        break;
      }
    }

    if (bestBreak === -1) {
      const lastSpace = slice.lastIndexOf(' ');
      if (lastSpace > TARGET_CHUNK_MIN * 0.7) {
        bestBreak = lastSpace;
      } else {
        bestBreak = TARGET_CHUNK_MAX;
      }
    }

    end = start + bestBreak;
    const chunk = text.slice(start, end).trim();
    if (chunk.length > 0) {
      chunks.push(chunk);
    }

    const nextStart = end - CHUNK_OVERLAP;
    start = nextStart > start ? nextStart : end;
  }

  return chunks;
}

async function resolveOutlineRanges(
  doc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>
): Promise<OutlineRange[]> {
  const outline = await doc.getOutline();
  if (!outline || outline.length === 0) return [];

  const ranges: OutlineRange[] = [];
  for (const item of outline) {
    try {
      const dest =
        typeof item.dest === 'string'
          ? await doc.getDestination(item.dest)
          : item.dest;
      if (dest && Array.isArray(dest) && dest[0]) {
        const pageIndex = await doc.getPageIndex(dest[0] as Parameters<typeof doc.getPageIndex>[0]);
        ranges.push({
          startPage: pageIndex + 1,
          title: item.title.replace(/\u2019/g, "'").trim(),
        });
      }
    } catch {
      // Skip unresolved outline entries
    }
  }

  return ranges.sort((a, b) => a.startPage - b.startPage);
}

function findSectionForPage(page: number, ranges: OutlineRange[]): string {
  let current = 'Fundamental Chess Openings';
  for (const r of ranges) {
    if (r.startPage <= page) {
      current = r.title;
    } else {
      break;
    }
  }
  return current;
}

async function main() {
  const pdfPath =
    process.argv[2] || process.env.FCO_PDF_PATH || DEFAULT_PDF_PATH;

  if (!fs.existsSync(pdfPath)) {
    console.error(`Arquivo PDF não encontrado: ${pdfPath}`);
    process.exit(1);
  }

  console.log(`Lendo PDF: ${pdfPath}`);
  const buffer = fs.readFileSync(pdfPath);
  const data = new Uint8Array(buffer);

  const doc = await pdfjs.getDocument({
    data,
    verbosity: 0,
  }).promise;

  const ranges = await resolveOutlineRanges(doc);
  const indexStartEntry = ranges.find((r) =>
    /index of named opening lines/i.test(r.title)
  );
  const introStartEntry = ranges.find((r) => /introduction/i.test(r.title));

  const firstContentPage = introStartEntry?.startPage ?? 10;
  const lastContentPage = indexStartEntry
    ? indexStartEntry.startPage - 1
    : doc.numPages;

  console.log(
    `Total de páginas: ${doc.numPages} | Indexando páginas ${firstContentPage}..${lastContentPage} (${ranges.length} seções detectadas)`
  );

  const chunks: FcoChunk[] = [];
  const sectionSet = new Set<string>();
  let emptyPages = 0;

  // Carry over short tail text across consecutive pages of the same section?
  // Keeping page-accurate chunks ensures every citation `page` is 100% exact.
  let bufferText = '';
  let bufferPage = firstContentPage;
  let bufferSection = findSectionForPage(firstContentPage, ranges);

  const flushBuffer = () => {
    const cleaned = bufferText.trim();
    if (cleaned.length < 100) {
      bufferText = '';
      return;
    }
    const pieces = chunkText(cleaned);
    pieces.forEach((piece, idx) => {
      const openingTags = detectOpeningTags(bufferSection, piece);
      const movesMentioned = extractMovesMentioned(piece);
      chunks.push({
        id: `fco-p${bufferPage}-${idx + 1}-${chunks.length + 1}`,
        page: bufferPage,
        section: bufferSection,
        openingTags,
        movesMentioned,
        text: piece,
      });
    });
    sectionSet.add(bufferSection);
    bufferText = '';
  };

  for (let p = firstContentPage; p <= lastContentPage; p += 1) {
    const section = findSectionForPage(p, ranges);
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const raw = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ');
    const cleaned = cleanPageText(raw);

    if (!cleaned || cleaned.length < 30) {
      emptyPages += 1;
      continue;
    }

    if (section !== bufferSection) {
      flushBuffer();
      bufferSection = section;
      bufferPage = p;
      bufferText = cleaned;
    } else if (!bufferText) {
      bufferPage = p;
      bufferText = cleaned;
    } else {
      bufferText = `${bufferText} ${cleaned}`;
      if (bufferText.length >= TARGET_CHUNK_MIN) {
        flushBuffer();
        bufferPage = p;
      }
    }
  }

  flushBuffer();

  const outDir = path.join(process.cwd(), 'data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'fco-index.json');

  const indexPayload: FcoIndexFile = {
    version: 1,
    sourceFile: path.basename(pdfPath),
    generatedAt: new Date().toISOString(),
    totalPages: doc.numPages,
    totalChunks: chunks.length,
    sections: Array.from(sectionSet),
    chunks,
  };

  fs.writeFileSync(outPath, JSON.stringify(indexPayload), 'utf8');

  const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
  console.log(
    `Índice FCO gerado com sucesso em ${outPath} (${sizeMb} MB): ${chunks.length} chunks em ${sectionSet.size} seções (páginas vazias/diagramas: ${emptyPages}).`
  );
}

main().catch((err) => {
  console.error('Erro na ingestão do FCO:', err);
  process.exit(1);
});
