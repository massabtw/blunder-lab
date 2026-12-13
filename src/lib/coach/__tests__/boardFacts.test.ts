import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { buildVerifiedBoardFacts } from '../boardFacts.ts';
import type { CoachRequest } from '../../chess/types.ts';

describe('boardFacts grounding for tactical Coach', () => {
  it('describes exact captured piece on Rxa3 as pawn (never queen) and includes refutationPv moves', () => {
    // Realistic middlegame position (move 27) where Black plays 27...Re8 (blunder leaving d6 undefended for 28.Rxd6),
    // while best move is 27...Rxa3 capturing White's a3 pawn.
    const fenBefore = 'r5k1/1q1b2pp/3p1p2/8/4P3/P7/2Q2PPP/3R2K1 b - - 0 27';
    const chess = new Chess(fenBefore);

    // Confirm a3 holds a White pawn and a8 holds a Black rook
    assert.equal(chess.get('a3')?.type, 'p');
    assert.equal(chess.get('a3')?.color, 'w');
    assert.equal(chess.get('a8')?.type, 'r');

    // Black plays 27... Re8 (blunder dropping d6 and f6)
    const played = chess.move('Re8');
    assert.ok(played);
    const fenAfter = chess.fen();

    const req: CoachRequest = {
      fen: fenBefore,
      fenAfter,
      moveNumber: 27,
      playedSan: played.san,
      playedUci: 'a8e8',
      bestSan: 'Rxa3',
      bestUci: 'a8a3',
      pvSan: ['Rxa3', 'Qc4+', 'Kh8'],
      bestPvUci: ['a8a3', 'c2c4', 'g8h8'],
      refutationMove: 'Rxd6',
      refutationPv: ['Rxd6', 'Kh8', 'Rxf6'],
      refutationPvUci: ['d1d6', 'g8h8', 'd6f6'],
      playerColor: 'b',
      classification: 'blunder',
      winDrop: 28.5,
      evalBeforeCp: -40,
      evalBeforeMate: null,
      evalAfterCp: 380,
      evalAfterMate: null,
      openingName: 'Sicilian Defence',
      eco: 'B20',
      phase: 'middlegame',
      themes: ['Peça pendurada'],
    };

    const facts = buildVerifiedBoardFacts(req);

    // 1. Played move fact accurately describes Rook a8 -> e8
    assert.ok(facts.playedMoveFact.includes('Re8'));
    assert.ok(facts.playedMoveFact.includes('Torre de a8 para e8'));

    // 2. Refutation fact describes Rxd6 capturing pawn and Rxf6 capturing pawn
    assert.ok(facts.refutationFact.includes('Rxd6'));
    assert.ok(facts.refutationFact.includes('capturando Peão preto(a) em d6'));
    assert.ok(facts.refutationFact.includes('Rxf6'));
    assert.ok(facts.refutationFact.includes('Saldo material: adversário ganha +2 ponto(s)'));

    // 3. Best move fact describes Rxa3 as capturing a Pawn, NEVER a Queen!
    assert.ok(facts.bestMoveFact.includes('Rxa3'));
    assert.ok(facts.bestMoveFact.includes('capturando Peão branco(a) em a3'));
    assert.equal(/capturando Dama/i.test(facts.bestMoveFact), false);

    // 4. Hanging pawn on d6 is detected cleanly in tacticalFacts
    assert.ok(
      facts.tacticalFacts.some((f) => f.includes('d6') && f.includes('sem defesa')),
      `Expected d6 hanging pawn in tacticalFacts, got: ${JSON.stringify(facts.tacticalFacts)}`
    );
  });
});
