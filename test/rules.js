// Rules tests. Run: npm test
'use strict';
const assert = require('assert');
const { Game, parse, perft, fen, think, START } = require('../js/engine.js');

// Published move counts for tricky positions (castling, en passant, promotion, pins)
const counts = [
  ['start', START, 4, 197281],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['endgame pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
  ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
  ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
  ['position 6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 3, 89890]
];
for (const [n, f, d, want] of counts) {
  const s = parse(f);
  assert.strictEqual(perft(s, d), want, n);
  assert.strictEqual(fen(s), f, n + ' board restored');
  console.log('ok  ' + n + ': ' + want + ' positions');
}
const over = (moves, from) => new Game(moves.split(' ').filter(Boolean), from).result();
assert.deepStrictEqual(over('f2f3 e7e5 g2g4 d8h4'), { winner: 'b', reason: 'checkmate' });
assert.strictEqual(new Game('f2f3 e7e5 g2g4 d8h4'.split(' ')).log[3].san, 'Qh4#');
assert.strictEqual(over('', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').reason, 'stalemate');
assert.match(over('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8').reason, /three times/);
assert.match(over('', '8/8/4k3/8/8/3BK3/8/8 w - - 0 1').reason, /not enough/);
assert.strictEqual(over('', '8/8/4k3/8/8/3RK3/8/8 w - - 0 1'), null);
assert.match(over('e3e4', '8/8/2k5/8/8/3RK3/8/8 w - - 99 80').reason, /50 moves/);
const ep = new Game('e2e4 a7a6 e4e5 d7d5 e5d6'.split(' '));
assert.strictEqual(ep.log[4].san, 'exd6'); ep.undo();
assert.strictEqual(ep.play('e1e3'), null);
assert.strictEqual(new Game([], '4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1').play('e1g1').san, 'O-O');
assert.strictEqual(new Game([], '4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1').play('e1g1'), null, 'no castling through check');
console.log('ok  mate, stalemate, draws, en passant, castling');
for (const [level, how] of [['depth 1', { depth: 1 }], ['full', { ms: 800 }]]) {
  const t = Date.now(), m = think('f2f3 e7e5 g2g4'.split(' '), how);
  assert.strictEqual(m, 'd8h4', level + ' finds mate in one');
  const o = Date.now(), q = think(['e2e4'], how);
  assert.ok(new Game(['e2e4']).play(q));
  console.log('ok  ' + level + ' search: mate found, reply ' + q + ' in ' + (Date.now() - o) + ' ms');
}

// ---- Coach ----
const Coach = require('../js/coach.js');
const say = (moves, m) => Coach.sentence(Coach.study(moves.split(' ').filter(Boolean), m, 'my', 'your'));
assert.match(say('e2e4 e7e5', 'g1f3'), /threatens to take your pawn on e5/);
assert.match(say('e2e4 d7d5', 'e4d5'), /swaps|wins|takes/);
assert.match(say('f2f3 e7e5 g2g4', 'd8h4'), /is checkmate/);
assert.match(say('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5', 'e1g1'), /king away safely/);
assert.match(say('e2e4 e7e5 f1c4 b8c6', 'd1h5'), /checkmate on f7/);
assert.match(say('e2e4 e7e5 d1h5 g8f6', 'h5e5'), /wins your pawn|takes your pawn/);
const j = Coach.judge(['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5'], 'g8f6', 'g7g6', 0, -10000, 'h5f7');
assert.strictEqual(j.grade, 'bad'); console.log('ok  coach: "' + j.text + '"');
// Nothing the coach says may crash, in any position it could meet
for (let n = 0; n < 60; n++) {
  const g = new Game();
  while (!g.result() && g.log.length < 120) {
    const l = g.legal(), m = l[Math.random() * l.length | 0], t = 'abcdefgh'[m.a & 7] + (8 - (m.a >> 3)) + 'abcdefgh'[m.z & 7] + (8 - (m.z >> 3)) + m.p;
    assert.ok(Coach.sentence(Coach.study(g.moves, t, 'my', 'your')) && !/undefined|NaN/.test(Coach.advise(g.moves, t, 0)));
    g.play(t);
  }
}
console.log('ok  coach spoke in 60 random games');
