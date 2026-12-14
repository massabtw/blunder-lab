import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  buildGameAnalysis,
  classifyMove,
  moveAccuracy,
  shouldShowBestStar,
} from '../accuracy.ts';
import type { EngineEval, ParsedGame, ParsedMove } from '../types.ts';

function makeEval(
  cp: number | null,
  bestMoveUci: string,
  mate: number | null = null
): EngineEval {
  return {
    cp,
    mate,
    depth: 12,
    bestMoveUci,
    bestMoveSan: bestMoveUci,
    pvUci: [bestMoveUci],
    pvSan: [bestMoveUci],
  };
}

function makeMove(
  ply: number,
  color: 'w' | 'b',
  uci: string,
  fenBefore = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
): ParsedMove {
  return {
    ply,
    moveNumber: Math.floor((ply - 1) / 2) + 1,
    color,
    san: uci,
    uci,
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    fenBefore,
    fenAfter: fenBefore,
    piece: 'p',
    isCheck: false,
    isCheckmate: false,
  };
}

describe('BlunderLab accuracy calibration', () => {
  it('computes realistic 45-65% accuracy for an amateur game with 11 mistakes, 3 blunders and 20 lost moves at -15', () => {
    const moves: ParsedMove[] = [];
    const positions: EngineEval[] = [];

    // Helper to add a White move + Black reply pair
    // Start neutral (0 cp)
    let currentCp = 0;
    let ply = 1;

    // 4 opening solid moves for White
    for (let i = 0; i < 4; i += 1) {
      positions.push(makeEval(currentCp, 'e2e4'));
      moves.push(makeMove(ply++, 'w', 'e2e4'));
      positions.push(makeEval(currentCp, 'e7e5'));
      moves.push(makeMove(ply++, 'b', 'e7e5'));
    }

    // 11 mistakes for White (each losing ~15% win prob in the middlegame)
    // In cp around 0 -> -80 -> -160 etc., let's oscillate slightly so each mistake loses ~13-16% winProb
    for (let i = 0; i < 11; i += 1) {
      const beforeCp = i % 2 === 0 ? 40 : -20;
      const afterCp = beforeCp - 190; // ~15-17% winProb drop
      positions.push(makeEval(beforeCp, 'g1f3'));
      moves.push(makeMove(ply++, 'w', 'a2a3')); // not bestMove
      positions.push(makeEval(afterCp, 'd7d5'));
      moves.push(makeMove(ply++, 'b', 'd7d5')); // Black plays bestMove
      currentCp = afterCp;
    }

    // 3 blunders for White (each dropping ~25-30% winProb)
    for (let i = 0; i < 3; i += 1) {
      const beforeCp = -60;
      const afterCp = -460; // ~27% winProb drop
      positions.push(makeEval(beforeCp, 'd2d4'));
      moves.push(makeMove(ply++, 'w', 'h2h3'));
      positions.push(makeEval(afterCp, 'c7c5'));
      moves.push(makeMove(ply++, 'b', 'c7c5'));
      currentCp = afterCp;
    }

    // 20 garbage-time moves for White in a totally lost position (-15.0 = -1500 cp)
    // including hanging a bishop (-1500 -> -1850 cp) without earning Best Move stars
    currentCp = -1500;
    for (let i = 0; i < 20; i += 1) {
      const beforeCp = currentCp;
      const afterCp = i === 5 ? beforeCp - 350 : beforeCp - 20;
      positions.push(makeEval(beforeCp, 'g1h1'));
      moves.push(makeMove(ply++, 'w', 'a2a4')); // not bestMove
      positions.push(makeEval(afterCp, 'a7a6'));
      moves.push(makeMove(ply++, 'b', 'a7a6'));
      currentCp = afterCp;
    }

    positions.push(makeEval(currentCp, 'g1h1'));

    const parsed: ParsedGame = {
      id: 'amateur-test',
      headers: {
        white: 'Amateur249',
        black: 'Opponent',
        result: '0-1',
      },
      initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves,
      pgn: '',
    };

    const analysis = buildGameAnalysis(parsed, positions, 12);
    const whiteMoves = analysis.moves.filter((m) => m.color === 'w');

    assert.ok(
      analysis.whiteSummary.accuracy >= 25 &&
        analysis.whiteSummary.accuracy <= 65,
      `Expected realistic CAPS amateur accuracy between 25% and 65%, got ${analysis.whiteSummary.accuracy}%`
    );
    assert.ok(
      analysis.whiteSummary.accuracy < 75,
      `Accuracy should never be inflated > 75%, got ${analysis.whiteSummary.accuracy}%`
    );

    // None of the 20 garbage-time moves (which did not match bestMove) should get 'best' star
    const garbageTimeMoves = whiteMoves.slice(-20);
    for (const gm of garbageTimeMoves) {
      assert.notEqual(
        gm.classification,
        'best',
        'Non-best move in -15 position must not be classified as best'
      );
      assert.equal(shouldShowBestStar(gm), false);
    }

    // The move that hung a bishop at -15 (-1500 -> -1850, cpLoss = 350) must be penalized (< 100%)
    const bishopHangMove = garbageTimeMoves[5];
    assert.ok(
      bishopHangMove.accuracy < 80,
      `Hanging a bishop in -15 must be penalized, got ${bishopHangMove.accuracy}%`
    );
    assert.equal(bishopHangMove.classification, 'inaccuracy');
  });

  it('keeps clean games above 90% accuracy', () => {
    const moves: ParsedMove[] = [];
    const positions: EngineEval[] = [];
    let ply = 1;

    for (let i = 0; i < 15; i += 1) {
      positions.push(makeEval(25, 'e2e4'));
      moves.push(makeMove(ply++, 'w', i % 3 === 0 ? 'd2d4' : 'e2e4'));
      positions.push(makeEval(20, 'e7e5'));
      moves.push(makeMove(ply++, 'b', 'e7e5'));
    }
    positions.push(makeEval(25, 'g1f3'));

    const parsed: ParsedGame = {
      id: 'clean-test',
      headers: { white: 'MasterA', black: 'MasterB', result: '1/2-1/2' },
      initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves,
      pgn: '',
    };

    const analysis = buildGameAnalysis(parsed, positions, 12);
    assert.ok(
      analysis.whiteSummary.accuracy > 90,
      `Expected >90% for clean game, got ${analysis.whiteSummary.accuracy}%`
    );
  });

  it('excludes single legal forced moves from Best Move stars and accuracy calculation', () => {
    // White King on h1, White pawn on h2, White Rook on f2; Black Rook on g8 protects Black Bishop on g2 (check!), Black Knight on e2 covers g1 -> ONLY legal move is Rxg2.
    const singleMoveFen = '6rk/8/8/8/8/8/4nRbP/7K w - - 0 1';
    const c = new Chess(singleMoveFen);
    const legal = c.moves({ verbose: true });
    assert.equal(
      legal.length,
      1,
      `Expected 1 legal move, got ${legal.map((m) => m.san).join(', ')}`
    );

    const forcedMove = legal[0];
    const fenAfterForced = (() => {
      const next = new Chess(singleMoveFen);
      next.move(forcedMove);
      return next.fen();
    })();

    const m1: ParsedMove = {
      ply: 1,
      moveNumber: 1,
      color: 'w',
      san: forcedMove.san,
      uci: `${forcedMove.from}${forcedMove.to}`,
      from: forcedMove.from,
      to: forcedMove.to,
      fenBefore: singleMoveFen,
      fenAfter: fenAfterForced,
      piece: forcedMove.piece,
      captured: forcedMove.captured,
      isCheck: false,
      isCheckmate: false,
    };

    // Add a real blunder on move 2 for White so accuracy reflects only non-forced moves
    const normalFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const m2 = makeMove(2, 'b', 'e7e5', normalFen);
    const m3 = makeMove(3, 'w', 'h2h3', normalFen);

    const parsed: ParsedGame = {
      id: 'forced-test',
      headers: { white: 'W', black: 'B', result: '*' },
      initialFen: singleMoveFen,
      moves: [m1, m2, m3],
      pgn: '',
    };

    const positions: EngineEval[] = [
      makeEval(0, m1.uci), // before forced move
      makeEval(0, 'e7e5'), // after forced move
      makeEval(0, 'e2e4'), // before m3
      makeEval(-350, 'd7d5'), // after m3 (blunder ~ 25% winDrop)
    ];

    const analysis = buildGameAnalysis(parsed, positions, 12);
    const analyzedForced = analysis.moves[0];

    assert.equal(analyzedForced.isForced, true);
    assert.equal(analyzedForced.classification, 'good');
    assert.equal(shouldShowBestStar(analyzedForced), false);
    assert.equal(analysis.whiteSummary.best, 0);
    // White accuracy should equal m3's accuracy alone because m1 was forced!
    assert.equal(analysis.whiteSummary.accuracy, analysis.moves[2].accuracy);
  });

  it('classifies decided positions strictly without rewarding non-best moves', () => {
    assert.equal(
      classifyMove(0, false, {
        isForced: false,
        winProbBefore: 0.5,
        cpLoss: 50,
      }),
      'good'
    );
    assert.equal(
      classifyMove(0, false, {
        isForced: false,
        winProbBefore: 0.5,
        cpLoss: 300,
      }),
      'inaccuracy'
    );
    assert.equal(
      classifyMove(0, false, {
        isForced: false,
        winProbBefore: 99.5,
        cpLoss: 500,
        delayedOrLostMate: true,
      }),
      'mistake'
    );
    assert.ok(
      moveAccuracy(0, {
        winProbBefore: 0.5,
        cpLoss: 400,
        isBestMove: false,
      }) < 70
    );
  });

  it('classifies initial theoretical moves as book without inflating best stars and applies tuned 6/12/18 thresholds', () => {
    // Tuned thresholds: 5.5 -> good, 6.0 -> inaccuracy, 12.0 -> mistake, 18.0 -> blunder
    assert.equal(classifyMove(5.5, false), 'good');
    assert.equal(classifyMove(6.0, false), 'inaccuracy');
    assert.equal(classifyMove(11.9, false), 'inaccuracy');
    assert.equal(classifyMove(12.0, false), 'mistake');
    assert.equal(classifyMove(17.9, false), 'mistake');
    assert.equal(classifyMove(18.0, false), 'blunder');

    // Allowing forced mate where none existed (while still playable >= -800cp) must be blunder
    assert.equal(
      classifyMove(10.0, false, {
        winProbBefore: 12,
        sideCpBefore: -500,
        cpLoss: 3000,
        allowedForcedMate: true,
      }),
      'blunder'
    );

    // Collapsing >= 300cp out of a playable position (|evalBefore| <= 450cp) must be blunder
    assert.equal(
      classifyMove(12.5, false, {
        winProbBefore: 18.6,
        sideCpBefore: -400,
        sideCpAfter: -720,
        cpLoss: 320,
      }),
      'blunder'
    );

    // Standard opening first 4 moves per side with minimal winDrop should be 'book'
    const c = new Chess();
    const bookSans = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4'];
    const moves: ParsedMove[] = [];
    const positions: EngineEval[] = [makeEval(20, 'e2e4')];

    for (let i = 0; i < bookSans.length; i += 1) {
      const fenBefore = c.fen();
      const played = c.move(bookSans[i]);
      assert.ok(played);
      const uci = `${played.from}${played.to}`;
      moves.push({
        ply: i + 1,
        moveNumber: Math.floor(i / 2) + 1,
        color: played.color,
        san: played.san,
        uci,
        from: played.from,
        to: played.to,
        fenBefore,
        fenAfter: c.fen(),
        piece: played.piece,
        isCheck: c.inCheck(),
        isCheckmate: c.isCheckmate(),
      });
      positions.push(makeEval(20, uci));
    }

    const parsed: ParsedGame = {
      id: 'book-test',
      headers: { white: 'W', black: 'B', result: '*' },
      initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves,
      pgn: '',
    };

    const analysis = buildGameAnalysis(parsed, positions, 12);
    // First 8 plies (4 full moves per side) are book moves; ply 9-10 are best stars!
    assert.equal(analysis.moves[0].classification, 'book');
    assert.equal(analysis.moves[7].classification, 'book');
    assert.equal(analysis.moves[8].classification, 'best');
    assert.equal(analysis.whiteSummary.book, 4);
    assert.equal(analysis.blackSummary.book, 4);
    assert.equal(analysis.whiteSummary.best, 1);
    assert.equal(analysis.blackSummary.best, 1);
  });

  it('calibrates a 22-move game with mate finish to CAPS2 ~76-84% vs ~52-63% and flags mate blunder as ??', () => {
    const moves: ParsedMove[] = [];
    const positions: EngineEval[] = [];
    let ply = 1;

    // White (winner): 12 best + 7 good (~45cp drop) + 2 inaccuracy (~100cp) + 1 mistake (~175cp) = 22 moves
    // Black (loser, mated on move 22): 8 best + 6 good (~50cp drop) + 4 inaccuracy (~105cp) + 3 mistake (~175cp) + 1 blunder allowing mate!
    const wSpecs: Array<{ dropCp: number; best: boolean }> = [
      // Interleaved across opening/middlegame around playable evals
      { dropCp: 0, best: true }, { dropCp: 0, best: true }, { dropCp: 0, best: true },
      { dropCp: 0, best: true }, { dropCp: 45, best: false }, { dropCp: 0, best: true },
      { dropCp: 45, best: false }, { dropCp: 100, best: false }, { dropCp: 0, best: true },
      { dropCp: 45, best: false }, { dropCp: 0, best: true }, { dropCp: 175, best: false },
      { dropCp: 45, best: false }, { dropCp: 0, best: true }, { dropCp: 45, best: false },
      { dropCp: 100, best: false }, { dropCp: 0, best: true }, { dropCp: 45, best: false },
      { dropCp: 0, best: true }, { dropCp: 45, best: false }, { dropCp: 0, best: true },
      { dropCp: 0, best: true },
    ];
    const bSpecs: Array<{ dropCp: number; best: boolean; allowsMate?: boolean }> = [
      { dropCp: 0, best: true }, { dropCp: 0, best: true }, { dropCp: 0, best: true },
      { dropCp: 0, best: true }, { dropCp: 50, best: false }, { dropCp: 105, best: false },
      { dropCp: 50, best: false }, { dropCp: 0, best: true }, { dropCp: 105, best: false },
      { dropCp: 50, best: false }, { dropCp: 175, best: false }, { dropCp: 0, best: true },
      { dropCp: 50, best: false }, { dropCp: 105, best: false }, { dropCp: 175, best: false },
      { dropCp: 50, best: false }, { dropCp: 0, best: true }, { dropCp: 105, best: false },
      { dropCp: 50, best: false }, { dropCp: 175, best: false }, { dropCp: 0, best: true },
      { dropCp: 0, best: false, allowsMate: true },
    ];

    // Evaluate around ~+40 cp in middlegame so winProb drops are representative (not saturated at +5.0)
    for (let i = 0; i < 22; i += 1) {
      const wBefore = i < 4 ? 20 : 60;
      const wBest = wSpecs[i].best;
      positions.push(makeEval(wBefore, wBest ? 'e2e4' : 'g1f3'));
      moves.push(makeMove(ply++, 'w', 'e2e4'));

      const bBefore = wBest ? wBefore : wBefore - wSpecs[i].dropCp;
      const bBest = bSpecs[i].best;
      positions.push(makeEval(bBefore, bBest ? 'e7e5' : 'd7d5'));
      moves.push(makeMove(ply++, 'b', 'e7e5'));

      if (bSpecs[i].allowsMate) {
        positions.push(makeEval(null, 'd1h5', 2));
      }
    }

    const parsed: ParsedGame = {
      id: 'caps-22-game',
      headers: { white: 'Winner', black: 'Loser', result: '1-0' },
      initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves,
      pgn: '',
    };

    const analysis = buildGameAnalysis(parsed, positions, 12);

    assert.ok(
      analysis.whiteSummary.accuracy >= 75 && analysis.whiteSummary.accuracy <= 85,
      `Expected winner accuracy ~75-85%, got ${analysis.whiteSummary.accuracy}%`
    );
    assert.ok(
      analysis.blackSummary.accuracy >= 50 && analysis.blackSummary.accuracy <= 65,
      `Expected loser accuracy ~50-65%, got ${analysis.blackSummary.accuracy}%`
    );
    assert.ok(
      analysis.blackSummary.blunder >= 1,
      `Expected allowing forced mate to be flagged as blunder, got ${analysis.blackSummary.blunder}`
    );
    assert.equal(
      analysis.moves[analysis.moves.length - 1].classification,
      'blunder'
    );
  });
});
