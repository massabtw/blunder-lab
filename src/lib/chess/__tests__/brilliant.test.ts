import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { buildGameAnalysis } from '../accuracy.ts';
import {
  detectPieceSacrifice,
  evaluateBrilliantMove,
  evaluateGreatMove,
  findThreatenedValuablePieces,
  hasSafeEscapeMove,
} from '../brilliant.ts';
import { exportAnnotatedPgn } from '../exportPgn.ts';
import { classifyTacticalThemes } from '../themes.ts';
import type { EngineEval, ParsedGame, ParsedMove } from '../types.ts';

function buildSingleMove(fenBefore: string, san: string, ply = 15): { move: ParsedMove; fenAfter: string } {
  const c = new Chess(fenBefore);
  const played = c.move(san);
  assert.ok(played, `Expected ${san} to be legal in ${fenBefore}`);
  const fenAfter = c.fen();
  return {
    fenAfter,
    move: {
      ply,
      moveNumber: Math.floor((ply - 1) / 2) + 1,
      color: played.color,
      san: played.san,
      uci: `${played.from}${played.to}${played.promotion ?? ''}`,
      from: played.from,
      to: played.to,
      promotion: played.promotion,
      fenBefore,
      fenAfter,
      piece: played.piece,
      captured: played.captured,
      isCheck: c.inCheck(),
      isCheckmate: c.isCheckmate(),
    },
  };
}

describe('Brilliant (!!) and Great (!) detectors', () => {
  it('detects Greek Gift Bxh7+ sacrifice as Brilliant (!!) when position stays winning and was not +12 beforehand', () => {
    // Classic Greek Gift position: Bd3 takes h7 pawn with check; Black King on g8 can recapture Kxh7
    const fen = 'r1bq1rk1/ppp1bppp/2n1p3/3pP3/3P4/3B1N2/PPP2PPP/RNBQ1RK1 w - - 0 9';
    const { move, fenAfter } = buildSingleMove(fen, 'Bxh7+', 17);

    const sac = detectPieceSacrifice(fenAfter, move);
    assert.equal(sac.isSacrifice, true);
    assert.equal(sac.sacrificedPiece, 'b');
    assert.equal(sac.sacrificedSquare, 'h7');
    assert.ok((sac.materialDeficit ?? 0) >= 2);

    const brilliant = evaluateBrilliantMove({
      move,
      winProbBefore: 66,
      winProbAfter: 71,
      winDrop: 0,
      cpLoss: 0,
      isBestMove: true,
      isBookMove: false,
      isForced: false,
      secondBestEval: {
        cp: 35,
        mate: null,
        depth: 10,
        bestMoveUci: 'c2c3',
        bestMoveSan: 'c3',
        pvUci: ['c2c3'],
        pvSan: ['c3'],
      },
    });
    assert.ok(brilliant, 'Expected Bxh7+ to qualify as Brilliant');
    assert.equal(brilliant?.square, 'h7');

    // Same sacrifice when ALREADY winning >= 90% (+12) must NOT be marked Brilliant
    const notBrilliantAlreadyWon = evaluateBrilliantMove({
      move,
      winProbBefore: 96,
      winProbAfter: 97,
      winDrop: 0,
      cpLoss: 0,
      isBestMove: true,
      isBookMove: false,
      isForced: false,
    });
    assert.equal(notBrilliantAlreadyWon, null);
  });

  it('does NOT mark normal equal captures/trades as Brilliant (!!)', () => {
    // White Nf3 captures Black e5 pawn defended by Nc6, while White Qe2 cleanly defends e5 -> equal 3-for-3 trade (+1 pawn net)
    const fen = 'r1bqkb1r/pppp1ppp/2n5/4p3/8/2N2N2/PPPPQPPP/R1B1KB1R w KQkq - 4 4';
    const { move, fenAfter } = buildSingleMove(fen, 'Nxe5', 7);

    const sac = detectPieceSacrifice(fenAfter, move);
    assert.equal(sac.isSacrifice, false);
  });

  it('detects Great (!) only-move when #2 drops >= 15% winProb and distinguishes routine best moves', () => {
    const fen = 'r2q1rk1/ppp2ppp/2n1bn2/3pp3/4P3/1BP2N2/PP1P1PPP/RNBQ1RK1 w - - 0 8';
    const { move } = buildSingleMove(fen, 'exd5', 15);

    const isGreat = evaluateGreatMove({
      move,
      winProbBefore: 60,
      winProbAfter: 59,
      winDrop: 1,
      cpLoss: 8,
      isBestMove: true,
      isBookMove: false,
      isForced: false,
      secondBestEval: {
        cp: -180,
        mate: null,
        depth: 10,
        bestMoveUci: 'd2d3',
        bestMoveSan: 'd3',
        pvUci: ['d2d3'],
        pvSan: ['d3'],
      },
    });
    assert.equal(isGreat, true);

    // If 2nd best is nearly equal, it is 'best', NOT 'great'
    const isRoutineBest = evaluateGreatMove({
      move,
      winProbBefore: 56,
      winProbAfter: 55,
      winDrop: 1,
      cpLoss: 8,
      isBestMove: true,
      isBookMove: false,
      isForced: false,
      secondBestEval: {
        cp: 35,
        mate: null,
        depth: 10,
        bestMoveUci: 'd2d3',
        bestMoveSan: 'd3',
        pvUci: ['d2d3'],
        pvSan: ['d3'],
      },
    });
    assert.equal(isRoutineBest, false);
  });

  it('integrates Brilliant (!!) & Great (!) into buildGameAnalysis and exports $3 / $1 NAGs', () => {
    const fenStart = 'r1bq1rk1/ppp1bppp/2n1p3/3pP3/3P4/3B1N2/PPP2PPP/RNBQ1RK1 w - - 0 9';
    const { move: m1, fenAfter: f1 } = buildSingleMove(fenStart, 'Bxh7+', 17);
    const { move: m2 } = buildSingleMove(f1, 'Kxh7', 18);

    const positions: EngineEval[] = [
      {
        cp: 180,
        mate: null,
        depth: 12,
        bestMoveUci: m1.uci,
        bestMoveSan: m1.san,
        pvUci: [m1.uci, m2.uci],
        pvSan: [m1.san, m2.san],
      },
      {
        cp: 230,
        mate: null,
        depth: 12,
        bestMoveUci: m2.uci,
        bestMoveSan: m2.san,
        pvUci: [m2.uci],
        pvSan: [m2.san],
      },
      {
        cp: 230,
        mate: null,
        depth: 12,
        bestMoveUci: 'f3g5',
        bestMoveSan: 'Ng5+',
        pvUci: ['f3g5'],
        pvSan: ['Ng5+'],
      },
    ];

    const secondBestByPly = new Map<number, EngineEval>([
      [
        17,
        {
          cp: 20,
          mate: null,
          depth: 10,
          bestMoveUci: 'c2c3',
          bestMoveSan: 'c3',
          pvUci: ['c2c3'],
          pvSan: ['c3'],
        },
      ],
      [
        18,
        {
          // Kh8 loses immediately vs Kxh7
          cp: 750,
          mate: null,
          depth: 10,
          bestMoveUci: 'g8h8',
          bestMoveSan: 'Kh8',
          pvUci: ['g8h8'],
          pvSan: ['Kh8'],
        },
      ],
    ]);

    const parsed: ParsedGame = {
      id: 'brilliant-pgn-test',
      headers: { white: 'Tactical', black: 'Defender', result: '*' },
      initialFen: fenStart,
      moves: [m1, m2],
      pgn: '',
    };

    const analysis = buildGameAnalysis(parsed, positions, 12, { secondBestByPly });
    assert.equal(analysis.moves[0].classification, 'brilliant');
    assert.deepEqual(analysis.moves[0].themes, ['Sacrifício tático']);
    assert.equal(
      analysis.moves[0].themes.includes('Troca desfavorável'),
      false
    );
    assert.equal(analysis.whiteSummary.brilliant, 1);
    assert.equal(analysis.moves[1].classification, 'great');
    assert.deepEqual(analysis.moves[1].themes, []);
    assert.equal(analysis.blackSummary.great, 1);

    const pgnOut = exportAnnotatedPgn(parsed, analysis);
    assert.ok(pgnOut.includes('$3'), 'Expected $3 NAG for Brilliant move in PGN');
    assert.ok(pgnOut.includes('$1'), 'Expected $1 NAG for Great move in PGN');
  });

  it('excludes desperado Bxd4 after pawn fork d4 on Be3 and Nc3 (classified as best without Troca desfavorável)', () => {
    // Black's pawn on d4 forks White's Be3 and Nc3. Playing 18.Bxd4 is a desperado/damage-control move, NOT Brilliant!
    const fenBefore = 'r1bq1rk1/ppp1bppp/5n2/4p3/3pP3/2N1B3/PPQ2PPP/R4RK1 w - - 0 18';
    const threatened = findThreatenedValuablePieces(fenBefore, 'w');
    assert.ok(
      threatened.length >= 2,
      `Expected >= 2 threatened pieces (Be3 & Nc3), got ${JSON.stringify(threatened)}`
    );

    const { move } = buildSingleMove(fenBefore, 'Bxd4', 35);
    const positions: EngineEval[] = [
      {
        cp: -180,
        mate: null,
        depth: 12,
        bestMoveUci: move.uci,
        bestMoveSan: move.san,
        pvUci: [move.uci, 'e5d4'],
        pvSan: [move.san, 'exd4'],
      },
      {
        cp: -180,
        mate: null,
        depth: 12,
        bestMoveUci: 'e5d4',
        bestMoveSan: 'exd4',
        pvUci: ['e5d4'],
        pvSan: ['exd4'],
      },
    ];

    const parsed: ParsedGame = {
      id: 'desperado-fork-regression',
      headers: { white: 'Player', black: 'Opponent', result: '*' },
      initialFen: fenBefore,
      moves: [move],
      pgn: '',
    };

    const analysis = buildGameAnalysis(parsed, positions, 12);
    assert.equal(analysis.moves[0].classification, 'best');
    assert.equal(
      analysis.moves[0].themes.includes('Troca desfavorável'),
      false
    );
    assert.deepEqual(analysis.moves[0].themes, []);
  });

  it('excludes trapped single-piece desperado with no safe escape square', () => {
    // White Na8 is attacked by Kb8 and its only two legal moves (Nxc7, Nxb6) both lose >= 2 points cleanly
    const trappedFen = 'Nk6/ppp5/1p6/8/8/8/8/4K3 w - - 0 1';
    assert.equal(hasSafeEscapeMove(trappedFen, 'a8'), false);

    const { move } = buildSingleMove(trappedFen, 'Nxc7', 21);
    const result = evaluateBrilliantMove({
      move,
      winProbBefore: 55,
      winProbAfter: 55,
      winDrop: 0,
      cpLoss: 0,
      isBestMove: true,
      isBookMove: false,
      isForced: false,
    });
    assert.equal(result, null);
  });

  it('rejects sacrifice moves that drop evaluation (e.g. +1.4 -> +1.1) when a better move exists', () => {
    const fen = 'r1bq1rk1/ppp1bppp/2n1p3/3pP3/3P4/3B1N2/PPP2PPP/RNBQ1RK1 w - - 0 9';
    const { move } = buildSingleMove(fen, 'Bxh7+', 17);

    const result = evaluateBrilliantMove({
      move,
      winProbBefore: 63.0, // ~+1.4
      winProbAfter: 60.8,  // ~+1.1
      winDrop: 2.2,
      cpLoss: 30,
      isBestMove: false,
      isBookMove: false,
      isForced: false,
    });
    assert.equal(result, null);

    // Also confirm book moves never receive negative tactical themes
    const bookThemes = classifyTacticalThemes({
      move,
      evalBefore: {
        cp: 20,
        mate: null,
        depth: 12,
        bestMoveUci: move.uci,
        bestMoveSan: move.san,
        pvUci: [move.uci],
        pvSan: [move.san],
      },
      evalAfter: {
        cp: 15,
        mate: null,
        depth: 12,
        bestMoveUci: 'g8h8',
        bestMoveSan: 'Kh8',
        pvUci: ['g8h8'],
        pvSan: ['Kh8'],
      },
      phase: 'opening',
      classification: 'book',
      cpLoss: 5,
    });
    assert.deepEqual(bookThemes, []);
  });
});
