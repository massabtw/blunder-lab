import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { Chess } from 'chess.js';
import {
  classifyTacticalThemes,
  detectBookDeviation,
  segmentGamePhases,
} from '../themes.ts';
import {
  isFcoAvailable,
  mapEcoToKeywords,
  resetFcoIndexCache,
  searchFco,
} from '../../rag/fcoSearch.ts';
import type { EngineEval, ParsedMove } from '../types.ts';

function buildParsedMoveFromPgnMoves(sanList: string[]): ParsedMove[] {
  const chess = new Chess();
  const out: ParsedMove[] = [];

  for (let i = 0; i < sanList.length; i += 1) {
    const fenBefore = chess.fen();
    const res = chess.move(sanList[i]);
    if (!res) {
      throw new Error(`Invalid test SAN move: ${sanList[i]}`);
    }
    const fenAfter = chess.fen();
    out.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color: res.color,
      san: res.san,
      uci: `${res.from}${res.to}${res.promotion ?? ''}`,
      from: res.from,
      to: res.to,
      promotion: res.promotion,
      captured: res.captured,
      fenBefore,
      fenAfter,
      piece: res.piece,
      isCheck: chess.inCheck(),
      isCheckmate: chess.isCheckmate(),
    });
  }

  return out;
}

describe('FCO RAG search', () => {
  it('maps ECO codes to expected English opening keywords', () => {
    assert.ok(
      mapEcoToKeywords('C50').some((kw) => kw.includes('italian')),
      'C50 should map to Italian Game'
    );
    assert.ok(
      mapEcoToKeywords('B90').some((kw) => kw.includes('sicilian')),
      'B90 should map to Sicilian Defence'
    );
    assert.ok(
      mapEcoToKeywords('A15').some((kw) => kw.includes('english')),
      'A15 should map to English Opening'
    );
  });

  it('returns available=false gracefully when data/fco-index.json is missing', () => {
    const originalCwd = process.cwd();
    try {
      process.chdir(os.tmpdir());
      resetFcoIndexCache();
      assert.equal(isFcoAvailable(), false);
      const res = searchFco({ openingName: 'Italian Game', topK: 3 });
      assert.equal(res.available, false);
      assert.deepEqual(res.hits, []);
    } finally {
      process.chdir(originalCwd);
      resetFcoIndexCache();
    }
  });

  it('finds relevant FCO pages for Portuguese opening queries when local index exists', () => {
    resetFcoIndexCache();
    if (!isFcoAvailable()) {
      return;
    }

    const italian = searchFco({
      openingName: 'Abertura Italiana',
      eco: 'C50',
      topK: 4,
    });
    assert.equal(italian.available, true);
    assert.ok(italian.hits.length > 0);
    assert.ok(
      italian.hits.some((h) => /italian|giuoco/i.test(h.chunk.section)),
      'Should match Italian Game section in FCO'
    );
    assert.ok(italian.hits[0].chunk.page > 0);

    const english = searchFco({
      openingName: 'Abertura Inglesa',
      eco: 'A10',
      topK: 4,
    });
    assert.ok(english.hits.length > 0);
    assert.ok(
      english.hits.some(
        (h) =>
          /english|reversed sicilian|symmetrical/i.test(h.chunk.section) ||
          h.chunk.openingTags.includes('english opening')
      ),
      'Should match English Opening section/tags in FCO'
    );
  });
});

describe('Game phases, book deviation and tactical themes', () => {
  it('segments opening moves and detects endgame transition on low material', () => {
    const openingMoves = buildParsedMoveFromPgnMoves([
      'e4',
      'e5',
      'Nf3',
      'Nc6',
      'Bc4',
      'Bc5',
      'c3',
      'Nf6',
      'd3',
      'd6',
    ]);
    const seg = segmentGamePhases(openingMoves);
    assert.equal(seg.phases[0], 'opening');
    assert.equal(seg.phases[5], 'opening');

    // Construct an endgame position move (king + rook vs king + pawn)
    const egChess = new Chess('6k1/5p2/8/8/8/8/5P2/4R1K1 w - - 0 35');
    const fenBefore = egChess.fen();
    const res = egChess.move('Re7');
    const fenAfter = egChess.fen();
    const egMove: ParsedMove = {
      ply: 69,
      moveNumber: 35,
      color: 'w',
      san: res.san,
      uci: 'e1e7',
      from: 'e1',
      to: 'e7',
      fenBefore,
      fenAfter,
      piece: 'r',
      isCheck: false,
      isCheckmate: false,
    };
    const egSeg = segmentGamePhases([...openingMoves, egMove]);
    assert.equal(egSeg.phases[egSeg.phases.length - 1], 'endgame');
    assert.equal(egSeg.endgameStartPly, 69);
  });

  it('detects the first meaningful inaccuracy/mistake in opening as book deviation', () => {
    const dev = detectBookDeviation([
      { ply: 1, phase: 'opening', classification: 'best', winDrop: 0 },
      { ply: 2, phase: 'opening', classification: 'good', winDrop: 1.8 },
      { ply: 5, phase: 'opening', classification: 'mistake', winDrop: 12.4 },
      { ply: 9, phase: 'opening', classification: 'blunder', winDrop: 30.1 },
    ]);
    assert.equal(dev, 5);

    const clean = detectBookDeviation([
      { ply: 1, phase: 'opening', classification: 'best', winDrop: 0 },
      { ply: 2, phase: 'opening', classification: 'good', winDrop: 2.1 },
      { ply: 18, phase: 'middlegame', classification: 'blunder', winDrop: 28 },
    ]);
    assert.equal(clean, null);
  });

  it('classifies missed mate and hanging piece tactical themes accurately', () => {
    // White had mate in 1 (Qg7#) but played a quiet move
    const matePos = new Chess('6k1/5ppp/8/8/8/5Q2/5PPP/6K1 w - - 0 1');
    const mateFenBefore = matePos.fen();
    const quiet = matePos.move('h3');
    const mateMove: ParsedMove = {
      ply: 31,
      moveNumber: 16,
      color: 'w',
      san: quiet.san,
      uci: 'h2h3',
      from: 'h2',
      to: 'h3',
      fenBefore: mateFenBefore,
      fenAfter: matePos.fen(),
      piece: 'p',
      isCheck: false,
      isCheckmate: false,
    };
    const evalBeforeMate: EngineEval = {
      cp: null,
      mate: 1,
      depth: 12,
      bestMoveUci: 'f3g7',
      bestMoveSan: 'Qg7#',
      pvUci: ['f3g7'],
      pvSan: ['Qg7#'],
    };
    const evalAfterMissed: EngineEval = {
      cp: 40,
      mate: null,
      depth: 12,
      bestMoveUci: 'f7f6',
      bestMoveSan: 'f6',
      pvUci: ['f7f6'],
      pvSan: ['f6'],
    };

    const mateThemes = classifyTacticalThemes({
      move: mateMove,
      evalBefore: evalBeforeMate,
      evalAfter: evalAfterMissed,
      phase: 'middlegame',
      classification: 'blunder',
      cpLoss: 900,
    });
    assert.ok(mateThemes.includes('Mate perdido'));

    // White drops a rook onto a square attacked by Black pawn with no defender
    const hangPos = new Chess('6k1/5ppp/8/8/8/4R3/5PPP/6K1 w - - 0 15');
    const hangFenBefore = hangPos.fen();
    const badR = hangPos.move('Re6');
    const hangMove: ParsedMove = {
      ply: 29,
      moveNumber: 15,
      color: 'w',
      san: badR.san,
      uci: `${badR.from}${badR.to}`,
      from: badR.from,
      to: badR.to,
      fenBefore: hangFenBefore,
      fenAfter: hangPos.fen(),
      piece: 'r',
      isCheck: false,
      isCheckmate: false,
    };
    const hangThemes = classifyTacticalThemes({
      move: hangMove,
      evalBefore: {
        cp: 20,
        mate: null,
        depth: 12,
        bestMoveUci: 'e3e8',
        bestMoveSan: 'Re8#',
        pvUci: ['e3e8'],
        pvSan: ['Re8#'],
      },
      evalAfter: {
        cp: -550,
        mate: null,
        depth: 12,
        bestMoveUci: 'f7e6',
        bestMoveSan: 'fxe6',
        pvUci: ['f7e6'],
        pvSan: ['fxe6'],
      },
      phase: 'middlegame',
      classification: 'blunder',
      cpLoss: 570,
    });
    assert.ok(hangThemes.includes('Peça pendurada'));
  });
});
