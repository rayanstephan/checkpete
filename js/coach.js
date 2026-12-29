/* The coach: works out in plain words what a move does. Everything it says is checked on the board. */
(function () {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : self.ChessEngine;
  const { Game, legal, make, unmake, name, colour, other, inCheck } = E;
  const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
  const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const HOME = { N: [57, 62], B: [58, 61], n: [1, 6], b: [2, 5] };
  const kind = p => p.toLowerCase(), word = p => NAMES[kind(p)], worth = p => WORTH[kind(p)];
  const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const uci = m => name(m.a) + name(m.z) + m.p;

  // What the side to move wins by starting to capture on q, if both sides capture sensibly
  function gain(s, q) {
    if (!s.b[q]) return 0;
    const takes = legal(s).filter(m => m.z === q).sort((x, y) => worth(s.b[x.a]) - worth(s.b[y.a]))[0];
    if (!takes) return 0;
    const v = worth(s.b[q]), u = make(s, takes), g = v - gain(s, q);
    unmake(s, takes, u);
    return Math.max(0, g);
  }
  // The same board with the other side to move
  const pass = s => ({ ...s, b: s.b.slice(), k: { ...s.k }, t: other(s.t), ep: -1 });
  // Pieces the side to move could win: {square: gain}
  function targets(s) {
    const out = {};
    for (let q = 0; q < 64; q++) {
      const p = s.b[q];
      if (p && colour(p) !== s.t && kind(p) !== 'k') { const g = gain(s, q); if (g > 0) out[q] = g; }
    }
    return out;
  }
  function mateIn1(s) {
    return legal(s).find(m => { const u = make(s, m), y = inCheck(s) && !legal(s).length; unmake(s, m, u); return y; });
  }

  // Facts about a move. my / your are the words for the mover's and the other side's pieces.
  function study(moves, text, my, your) {
    const g = new Game(moves), s0 = g.s, me = s0.t, foe = other(me);
    const m = legal(s0).find(x => uci(x) === text);
    if (!m) return null;
    const p = s0.b[m.a], k = kind(p), did = [], early = moves.length < 24;
    const had = targets(s0), checked = inCheck(s0), risk0 = checked ? {} : targets(pass(s0));
    const at = (q, b) => word(b[q]) + ' on ' + name(q);
    const entry = g.play(text), s1 = g.s, r = g.result();
    const out = { san: entry.san, piece: word(p), from: m.a, to: m.z, did, wins: 0, forks: false, risky: false };
    if (r && r.reason === 'checkmate') { did.push('is checkmate'); out.mate = true; return out; }
    if (r) { did.push('ends the game in a draw'); return out; }

    const reply = gain(s1, m.z); // what the other side gets by taking the moved piece
    if (entry.captured) {
      const v = worth(entry.captured), net = v - reply, what = word(entry.captured);
      out.wins = net;
      const back = legal(s1).some(x => x.z === m.z);
      if (!back) did.push(`wins ${your} ${what}, and nothing can take back`);
      else if (net > 0) did.push(reply ? `takes ${your} ${what}, which is worth more than what ${your === 'your' ? 'you get' : 'I get'} back` : `wins ${your} ${what} safely`);
      else if (net === 0) did.push(`swaps ${my} ${word(p)} for ${your} ${what}`);
      else did.push(`takes ${your} ${what}, but gives up ${my} ${word(p)}`);
    }
    if (m.p) did.push(`turns the pawn into a ${NAMES[m.p]}`);
    if (m.x === 'castle') did.push('tucks the king away safely and brings the rook into the game');
    if (g.check()) did.push('gives check');
    else if (checked && !entry.captured) did.push('gets out of check');

    // New things it threatens to take next
    const next = pass(s1), now = targets(next);
    const fresh = Object.keys(now).map(Number).filter(q => now[q] > (had[q] || 0)).sort((x, y) => now[y] - now[x]);
    if (reply <= (entry.captured ? worth(entry.captured) : 0) && reply < 1) {
      if (fresh.length > 1) { did.push(`attacks ${your} ${at(fresh[0], s1.b)} and ${your} ${at(fresh[1], s1.b)} at once`); out.forks = true; }
      else if (fresh.length) did.push(`threatens to take ${your} ${at(fresh[0], s1.b)}`);
      if (!g.check()) { const x = mateIn1(next); if (x) { did.push(`threatens checkmate on ${name(x.z)}`); out.threat = true; } }
    }
    out.fresh = fresh;

    const risk1 = targets(s1);
    if (risk0[m.a] && !reply && !entry.captured) did.push(`moves ${my} ${word(p)} out of danger`);
    const saved = Object.keys(risk0).map(Number).filter(q => q !== m.a && s1.b[q] && colour(s1.b[q]) === me && !risk1[q]);
    if (saved.length && !entry.captured) did.push(`protects ${my} ${at(saved[0], s1.b)}`);
    out.savesSelf = !!risk0[m.a];
    out.loose = Object.keys(risk1).map(Number).sort((x, y) => risk1[y] - risk1[x])[0];
    if (out.loose !== undefined) { out.looseName = at(out.loose, s1.b); out.looseGain = risk1[out.loose]; }

    if (!did.length || (did.length < 2 && early && !entry.captured)) {
      const f = m.z & 7, rank = me === 'w' ? 8 - (m.z >> 3) : (m.z >> 3) + 1;
      if (HOME[p]?.includes(m.a)) did.push(`brings ${my} ${word(p)} into the game`);
      else if (k === 'p' && [27, 28, 35, 36].includes(m.z)) did.push('takes space in the centre');
      else if (k === 'p' && early && (f === 3 || f === 4)) did.push(`opens lines for ${my} bishop and queen`);
      else if (k === 'p' && rank >= 5) did.push('pushes the pawn closer to becoming a queen');
      else if (k === 'r' && !s1.b.some((x, q) => (q & 7) === f && x && kind(x) === 'p')) did.push('puts the rook on an open file');
      else if (k === 'k' && !did.length) did.push('moves the king');
      else if (k !== 'p' && !did.length) {
        const reach = (s, q) => legal(s).filter(x => x.a === q).length, a = reach(s0, m.a), b = reach(next, m.z);
        if (b > a) did.push(`gives ${my} ${word(p)} more squares to go to (${b}, up from ${a})`);
      }
    }
    if (!did.length) did.push('is a quiet move that makes no direct threat');
    return out;
  }

  const sentence = f => list(f.did.slice(0, 3));

  // A nudge towards the best move without giving it away
  function nudge(moves, best, mate) {
    const f = study(moves, best, 'your', 'my'), g = new Game(moves);
    if (!f) return '';
    const piece = `your ${f.piece} on ${name(f.from)}`;
    if (f.mate) return 'You have checkmate in one move. Can you find it?';
    if (mate > 1 && mate < 6) return `You can force checkmate in ${mate} moves. Start with ${piece}.`;
    if (g.check()) return `You're in check. Look at ${piece}.`;
    if (f.wins > 0) return `You can win material with a capture. Look at ${piece}.`;
    if (f.forks) return `One move attacks two of my pieces at once. Look at ${piece}.`;
    if (f.threat) return `You can threaten checkmate. Look at ${piece}.`;
    if (f.savesSelf) return `Careful, ${piece} is in danger.`;
    if (/O-O/.test(f.san)) return 'Think about keeping your king safe.';
    if (f.fresh?.length) return `You can attack something of mine. Look at ${piece}.`;
    return `Look at ${piece}. Where would it be more useful?`;
  }

  // Chance of winning from a score in hundredths of a pawn, 0 to 1
  const chance = cp => 1 / (1 + Math.exp(-0.00368 * Math.max(-1500, Math.min(1500, cp))));

  // How good was the player's move? before and after: scores from the player's side
  function judge(moves, played, best, before, after, reply) {
    const drop = chance(before) - chance(after), f = study(moves, played, 'your', 'my');
    const san = f.san, b = best !== played && study(moves, best, 'your', 'my');
    if (!b || drop < 0.03) return { grade: 'good', text: `${b ? 'Good move' : 'Great, the best move'}. ${san} ${sentence(f)}.` };
    const better = `${b.san} was better: it ${sentence(b)}.`;
    if (drop < 0.09) return { grade: 'ok', text: `${san} is playable. ${better}` };
    const a = reply && study([...moves, played], reply, 'my', 'your');
    return { grade: 'bad', text: `${drop < 0.2 ? 'That was a mistake' : 'That was a big mistake'}. ${a ? `Now ${a.san} ${sentence(a)}. ` : ''}${better}` };
  }

  const api = { study, sentence, nudge, judge, chance, gain, mateIn1 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else self.Coach = api;
})();
