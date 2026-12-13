import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { buildGameAnalysis } from '../accuracy.ts';
import { exportAnnotatedPgn } from '../exportPgn.ts';
import { parsePgnGame } from '../pgn.ts';
import { SAMPLE_GAMES } from '../sampleGames.ts';
import type { EngineEval } from '../types.ts';
import {
  buildMultiPvLines,
  mergeMultiPvParsedLine,
  parseUciInfoLine,
  type ParsedInfoLine,
} from '../../engine/uciParser.ts';
import {
  buildOpeningLineSteps,
  computeOpeningMastery,
  evaluateDrillAttempt,
  isPlayerTurnAtPly,
} from '../../openings/drillEngine.ts';
import {
  getCachedAnalysis,
  hashPgn,
  makeAnalysisCacheKey,
} from '../../storage/analysisCache.ts';

describe('Multi-PV UCI parser', () => {
  it('parses multipv rank, score, pv and bounds from UCI info lines', () => {
    const line1 = parseUciInfoLine(
      'info depth 12 seldepth 16 multipv 1 score cp 45 nodes 12000 pv e2e4 e7e5 g1f3'
    );
    assert.ok(line1);
    assert.equal(line1.depth, 12);
    assert.equal(line1.multipv, 1);
    assert.equal(line1.cp, 45);
    assert.equal(line1.mate, null);
    assert.equal(line1.isBound, false);
    assert.deepEqual(line1.pv, ['e2e4', 'e7e5', 'g1f3']);

    const boundLine = parseUciInfoLine(
      'info depth 12 multipv 2 score mate -2 lowerbound pv d2d4 g8f6'
    );
    assert.ok(boundLine);
    assert.equal(boundLine.multipv, 2);
    assert.equal(boundLine.mate, -2);
    assert.equal(boundLine.isBound, true);
  });

  it('orders ranks 1-3 and normalizes Black-to-move evaluations to White perspective', () => {
    // Position after 1. e4 (Black to move)
    const fenAfterE4 =
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const exact = new Map<number, ParsedInfoLine>();
    const fallback = new Map<number, ParsedInfoLine>();

    // Engine reports -25 cp for Black (meaning +25 cp for White) on rank 1
    // and mate +3 for Black (meaning -3 mate from White perspective) on rank 2
    const samples = [
      'info depth 14 multipv 2 score mate 3 pv c7c5 g1f3 d7d6',
      'info depth 14 multipv 1 score cp -25 pv e7e5 g1f3 b8c6',
      'info depth 14 multipv 3 score cp -40 pv e7e6 d2d4 d7d5',
    ];

    for (const s of samples) {
      const parsed = parseUciInfoLine(s);
      assert.ok(parsed);
      mergeMultiPvParsedLine(exact, fallback, parsed, 3);
    }

    const lines = buildMultiPvLines(fenAfterE4, exact, fallback, 'e7e5', 3);
    assert.equal(lines.length, 3);
    assert.equal(lines[0].rank, 1);
    assert.equal(lines[0].cp, 25);
    assert.equal(lines[0].bestMoveSan, 'e5');
    assert.deepEqual(lines[0].pvSan, ['e5', 'Nf3', 'Nc6']);

    assert.equal(lines[1].rank, 2);
    assert.equal(lines[1].mate, -3);
    assert.equal(lines[1].bestMoveSan, 'c5');

    assert.equal(lines[2].rank, 3);
    assert.equal(lines[2].cp, 40);
    assert.equal(lines[2].bestMoveSan, 'e6');
  });
});

describe('Annotated PGN exporter', () => {
  it('preserves headers, injects eval/best-move annotations and parses cleanly in chess.js', () => {
    const sample = SAMPLE_GAMES[0];
    const parsedGame = parsePgnGame(sample.pgn, sample);

    const positions: EngineEval[] = [
      {
        cp: 20,
        mate: null,
        depth: 12,
        bestMoveUci: parsedGame.moves[0].uci,
        bestMoveSan: parsedGame.moves[0].san,
        pvUci: [parsedGame.moves[0].uci],
        pvSan: [parsedGame.moves[0].san],
      },
      ...parsedGame.moves.map(
        (m): EngineEval => ({
          cp: 25,
          mate: null,
          depth: 12,
          bestMoveUci: m.uci,
          bestMoveSan: m.san,
          pvUci: [m.uci],
          pvSan: [m.san],
        })
      ),
    ];

    // Move index 2 (White's 2. Nf3): evalBefore=positions[2], evalAfter=positions[3]
    positions[2] = {
      cp: 40,
      mate: null,
      depth: 12,
      bestMoveUci: 'd2d4',
      bestMoveSan: 'd4',
      pvUci: ['d2d4', 'e5d4'],
      pvSan: ['d4', 'exd4'],
    };
    positions[3] = {
      cp: -420,
      mate: null,
      depth: 12,
      bestMoveUci: 'd7d5',
      bestMoveSan: 'd5',
      pvUci: ['d7d5'],
      pvSan: ['d5'],
    };

    const analysis = buildGameAnalysis(parsedGame, positions, 12);
    const pgnOut = exportAnnotatedPgn(parsedGame, analysis);

    assert.ok(pgnOut.includes(`[White "${parsedGame.headers.white}"]`));
    assert.ok(pgnOut.includes('[Annotator "BlunderLab (Stockfish D12)"]'));
    assert.ok(pgnOut.includes('[%eval '));
    assert.ok(pgnOut.includes('Melhor: '));
    assert.ok(pgnOut.includes('$4'));

    // Confirm valid round-trip with chess.js
    const verifyChess = new Chess();
    verifyChess.loadPgn(pgnOut);
    assert.equal(verifyChess.history().length, parsedGame.moves.length);
  });
});

describe('Opening Drill engine & deterministic cache keys', () => {
  it('validates expected opening moves, detects deviations and computes mastery', () => {
    const steps = buildOpeningLineSteps(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
    assert.equal(steps.length, 5);
    assert.equal(isPlayerTurnAtPly(0, 'w'), true);
    assert.equal(isPlayerTurnAtPly(1, 'w'), false);
    assert.equal(isPlayerTurnAtPly(1, 'b'), true);

    // Correct first move 1. e4
    const hit = evaluateDrillAttempt(steps, 0, { from: 'e2', to: 'e4' });
    assert.equal(hit.correct, true);
    assert.equal(hit.nextPly, 1);
    assert.equal(hit.completedLine, false);

    // Wrong 2nd White move (playing d4 instead of Nf3 at ply 2)
    const miss = evaluateDrillAttempt(steps, 2, { from: 'd2', to: 'd4' });
    assert.equal(miss.correct, false);
    assert.equal(miss.nextPly, 2);
    assert.equal(miss.expectedMove?.san, 'Nf3');

    // Final move completes the line
    const finish = evaluateDrillAttempt(steps, 4, { from: 'f1', to: 'c4' });
    assert.equal(finish.correct, true);
    assert.equal(finish.completedLine, true);

    assert.equal(computeOpeningMastery(0, 0, 0), 0);
    assert.equal(computeOpeningMastery(5, 5, 1), 100);
    assert.ok(computeOpeningMastery(4, 2, 0) < 60);
  });

  it('generates deterministic PGN hashes and safely no-ops IndexedDB in Node/SSR', async () => {
    const k1 = makeAnalysisCacheKey('1. e4 e5  2. Nf3 Nc6', 12);
    const k2 = makeAnalysisCacheKey('1. e4  e5 2. Nf3 Nc6\r\n', 12);
    const k3 = makeAnalysisCacheKey('1. e4 e5 2. Nf3 Nc6', 14);
    assert.equal(k1, k2);
    assert.notEqual(k1, k3);
    assert.equal(hashPgn('1. e4 e5'), hashPgn('  1. e4 e5 '));

    const ssrRes = await getCachedAnalysis('1. e4 e5', 12);
    assert.equal(ssrRes, null);
  });
});
