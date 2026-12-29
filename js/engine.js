/* CheckPete chess engine: full rules, notation and a computer player.
   Runs in the page, in a Web Worker and in Node (the server checks every move with it).
   Squares are 0-63: 0 = a8, 7 = h8, 56 = a1, 63 = h1. White pieces are capitals. */
(function () {
  'use strict';

  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const file = q => q & 7, row = q => q >> 3;
  const name = q => 'abcdefgh'[file(q)] + (8 - row(q));
  const square = n => 'abcdefgh'.indexOf(n[0]) + (8 - +n[1]) * 8;
  const colour = p => (p < 'a' ? 'w' : 'b');
  const other = c => (c === 'w' ? 'b' : 'w');

  // ---- Precomputed move tables ----
  const ORTHO = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const JUMPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  const steps = (q, dirs, far) => dirs.map(([dr, df]) => {
    const out = [];
    let r = row(q) + dr, f = file(q) + df;
    while (r >= 0 && r < 8 && f >= 0 && f < 8) {
      out.push(r * 8 + f);
      if (!far) break;
      r += dr; f += df;
    }
    return out;
  }).filter(a => a.length);
  const all = [...Array(64).keys()];
  const ROOK = all.map(q => steps(q, ORTHO, true));
  const BISHOP = all.map(q => steps(q, DIAG, true));
  const QUEEN = all.map(q => ROOK[q].concat(BISHOP[q]));
  const KNIGHT = all.map(q => steps(q, JUMPS).flat());
  const KING = all.map(q => steps(q, ORTHO.concat(DIAG)).flat());
  // Pawn captures: PAWN.w[q] = squares a white pawn on q attacks
  const PAWN = {
    w: all.map(q => steps(q, [[-1, -1], [-1, 1]]).flat()),
    b: all.map(q => steps(q, [[1, -1], [1, 1]]).flat())
  };

  // Castling rights as bits: K=1 Q=2 k=4 q=8. Touching these squares removes rights.
  const LOSES = { 60: 3, 63: 1, 56: 2, 4: 12, 7: 4, 0: 8 };

  // ---- Positions ----
  function parse(fen) {
    const [b, t, c, ep, h, f] = fen.split(' ');
    const s = { b: [], t, c: 0, ep: ep && ep !== '-' ? square(ep) : -1, h: +h || 0, f: +f || 1, k: {} };
    for (const ch of b.replace(/\//g, '')) {
      if (ch >= '1' && ch <= '8') for (let i = 0; i < +ch; i++) s.b.push('');
      else s.b.push(ch);
    }
    'KQkq'.split('').forEach((x, i) => { if (c.includes(x)) s.c |= 1 << i; });
    s.k.w = s.b.indexOf('K'); s.k.b = s.b.indexOf('k');
    return s;
  }

  function placement(s) {
    let out = '';
    for (let r = 0; r < 8; r++) {
      let gap = 0;
      for (let f = 0; f < 8; f++) {
        const p = s.b[r * 8 + f];
        if (!p) { gap++; continue; }
        if (gap) out += gap;
        gap = 0; out += p;
      }
      if (gap) out += gap;
      if (r < 7) out += '/';
    }
    return out;
  }
  const rights = s => 'KQkq'.split('').filter((x, i) => s.c & (1 << i)).join('') || '-';
  const fen = s => [placement(s), s.t, rights(s), s.ep < 0 ? '-' : name(s.ep), s.h, s.f].join(' ');

  // Identity of a position for the repetition rule. En passant counts only if it can really be played.
  function key(s) {
    const ep = s.ep >= 0 && legal(s).some(m => m.x === 'ep') ? name(s.ep) : '-';
    return placement(s) + s.t + rights(s) + ep;
  }

  function attacked(s, q, by) {
    const b = s.b, w = by === 'w';
    const P = w ? 'P' : 'p', N = w ? 'N' : 'n', B = w ? 'B' : 'b', R = w ? 'R' : 'r', Q = w ? 'Q' : 'q', K = w ? 'K' : 'k';
    for (const t of PAWN[other(by)][q]) if (b[t] === P) return true;
    for (const t of KNIGHT[q]) if (b[t] === N) return true;
    for (const t of KING[q]) if (b[t] === K) return true;
    for (const ray of ROOK[q]) for (const t of ray) { const p = b[t]; if (p) { if (p === R || p === Q) return true; break; } }
    for (const ray of BISHOP[q]) for (const t of ray) { const p = b[t]; if (p) { if (p === B || p === Q) return true; break; } }
    return false;
  }
  const inCheck = s => attacked(s, s.k[s.t], other(s.t));

  // ---- Moves ---- {a: from, z: to, p: promotion letter, x: 'ep' | 'castle'}
  function pseudo(s, loud) {
    const out = [], b = s.b, me = s.t, w = me === 'w';
    const pawn = (a, z, x) => {
      if (z < 8 || z > 55) for (const p of loud ? 'q' : 'qrbn') out.push({ a, z, p, x });
      else out.push({ a, z, p: '', x });
    };
    for (let a = 0; a < 64; a++) {
      const p = b[a];
      if (!p || colour(p) !== me) continue;
      const kind = p.toLowerCase();
      if (kind === 'p') {
        const d = w ? -8 : 8;
        if (!b[a + d]) {
          if (!loud || a + d < 8 || a + d > 55) pawn(a, a + d, '');
          if (!loud && row(a) === (w ? 6 : 1) && !b[a + 2 * d]) pawn(a, a + 2 * d, '');
        }
        for (const z of PAWN[me][a]) {
          if (b[z] ? colour(b[z]) !== me : z === s.ep) pawn(a, z, b[z] ? '' : 'ep');
        }
      } else if (kind === 'n' || kind === 'k') {
        for (const z of (kind === 'n' ? KNIGHT : KING)[a]) {
          if (b[z] ? colour(b[z]) !== me : !loud) out.push({ a, z, p: '', x: '' });
        }
        if (kind === 'k' && !loud && a === (w ? 60 : 4)) {
          const foe = other(me), R = w ? 'R' : 'r';
          if (s.c & (w ? 1 : 4) && b[a + 3] === R && !b[a + 1] && !b[a + 2] &&
            !attacked(s, a, foe) && !attacked(s, a + 1, foe) && !attacked(s, a + 2, foe)) out.push({ a, z: a + 2, p: '', x: 'castle' });
          if (s.c & (w ? 2 : 8) && b[a - 4] === R && !b[a - 1] && !b[a - 2] && !b[a - 3] &&
            !attacked(s, a, foe) && !attacked(s, a - 1, foe) && !attacked(s, a - 2, foe)) out.push({ a, z: a - 2, p: '', x: 'castle' });
        }
      } else {
        for (const ray of (kind === 'r' ? ROOK : kind === 'b' ? BISHOP : QUEEN)[a]) {
          for (const z of ray) {
            if (!b[z]) { if (!loud) out.push({ a, z, p: '', x: '' }); continue; }
            if (colour(b[z]) !== me) out.push({ a, z, p: '', x: '' });
            break;
          }
        }
      }
    }
    return out;
  }

  function make(s, m) {
    const b = s.b, me = s.t, w = me === 'w', p = b[m.a];
    const capAt = m.x === 'ep' ? m.z + (w ? 8 : -8) : m.z;
    const u = { p, cap: b[capAt], capAt, c: s.c, ep: s.ep, h: s.h };
    b[capAt] = '';
    b[m.a] = '';
    b[m.z] = m.p ? (w ? m.p.toUpperCase() : m.p) : p;
    if (p === 'K' || p === 'k') s.k[me] = m.z;
    if (m.x === 'castle') {
      const right = m.z > m.a, from = right ? m.a + 3 : m.a - 4, to = right ? m.a + 1 : m.a - 1;
      b[to] = b[from]; b[from] = '';
    }
    s.c &= ~((LOSES[m.a] || 0) | (LOSES[m.z] || 0));
    const isPawn = p === 'P' || p === 'p';
    s.ep = -1;
    if (isPawn && Math.abs(m.z - m.a) === 16) s.ep = (m.a + m.z) / 2;
    s.h = isPawn || u.cap ? 0 : s.h + 1;
    if (!w) s.f++;
    s.t = other(me);
    return u;
  }

  function unmake(s, m, u) {
    const b = s.b, me = other(s.t);
    s.t = me;
    if (me === 'b') s.f--;
    b[m.z] = '';
    b[m.a] = u.p;
    b[u.capAt] = u.cap;
    if (u.p === 'K' || u.p === 'k') s.k[me] = m.a;
    if (m.x === 'castle') {
      const right = m.z > m.a, from = right ? m.a + 3 : m.a - 4, to = right ? m.a + 1 : m.a - 1;
      b[from] = b[to]; b[to] = '';
    }
    s.c = u.c; s.ep = u.ep; s.h = u.h;
  }

  // A legal move never leaves your own king in check
  function legal(s) {
    const me = s.t;
    return pseudo(s).filter(m => {
      const u = make(s, m), ok = !attacked(s, s.k[me], other(me));
      unmake(s, m, u);
      return ok;
    });
  }

  function perft(s, depth) {
    if (!depth) return 1;
    let n = 0;
    for (const m of legal(s)) { const u = make(s, m); n += perft(s, depth - 1); unmake(s, m, u); }
    return n;
  }

  const uci = m => name(m.a) + name(m.z) + m.p;

  function san(s, m) {
    const p = s.b[m.a], kind = p.toUpperCase(), takes = s.b[m.z] || m.x === 'ep';
    let t;
    if (m.x === 'castle') t = m.z > m.a ? 'O-O' : 'O-O-O';
    else if (kind === 'P') t = (takes ? name(m.a)[0] + 'x' : '') + name(m.z) + (m.p ? '=' + m.p.toUpperCase() : '');
    else {
      const rivals = legal(s).filter(o => o.z === m.z && o.a !== m.a && s.b[o.a] === p);
      let from = '';
      if (rivals.length) {
        if (!rivals.some(o => file(o.a) === file(m.a))) from = name(m.a)[0];
        else if (!rivals.some(o => row(o.a) === row(m.a))) from = name(m.a)[1];
        else from = name(m.a);
      }
      t = kind + from + (takes ? 'x' : '') + name(m.z);
    }
    const u = make(s, m);
    if (inCheck(s)) t += legal(s).length ? '+' : '#';
    unmake(s, m, u);
    return t;
  }

  // Neither side can possibly give checkmate
  function deadMaterial(s) {
    const minor = [];
    for (let q = 0; q < 64; q++) {
      const k = s.b[q].toLowerCase();
      if (!k || k === 'k') continue;
      if (k !== 'b' && k !== 'n') return false;
      minor.push({ k, shade: (row(q) + file(q)) & 1 });
    }
    return minor.length < 2 || minor.every(m => m.k === 'b' && m.shade === minor[0].shade);
  }

  // ---- A whole game ----
  class Game {
    constructor(moves = [], from = START) {
      this.start = from;
      this.s = parse(from);
      this.log = [];
      this.seen = [key(this.s)];
      for (const m of moves) if (!this.play(m)) throw new Error('Illegal move ' + m);
    }
    get turn() { return this.s.t; }
    get moves() { return this.log.map(l => l.uci); }
    legal() { return legal(this.s); }
    play(text) {
      const m = legal(this.s).find(x => uci(x) === text);
      if (!m) return null;
      const entry = { uci: text, san: san(this.s, m), m };
      entry.u = make(this.s, m);
      entry.captured = entry.u.cap;
      this.log.push(entry);
      this.seen.push(key(this.s));
      return entry;
    }
    undo() {
      const e = this.log.pop();
      if (!e) return false;
      this.seen.pop();
      unmake(this.s, e.m, e.u);
      return true;
    }
    fen() { return fen(this.s); }
    check() { return inCheck(this.s); }
    // null while the game is on, otherwise {winner: 'w' | 'b' | null, reason}
    result() {
      const s = this.s;
      if (!legal(s).length) return inCheck(s) ? { winner: other(s.t), reason: 'checkmate' } : { winner: null, reason: 'stalemate' };
      if (deadMaterial(s)) return { winner: null, reason: 'not enough pieces to checkmate' };
      const now = this.seen[this.seen.length - 1];
      if (this.seen.filter(k => k === now).length >= 3) return { winner: null, reason: 'same position three times' };
      if (s.h >= 100) return { winner: null, reason: '50 moves without a capture or pawn move' };
      return null;
    }
  }

  // ---- Computer player: alpha-beta search with a capture search at the end ----
  const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  const T = s => s.trim().split(/\s+/).map(Number);
  const TABLE = {
    p: T('0 0 0 0 0 0 0 0 50 50 50 50 50 50 50 50 10 10 20 30 30 20 10 10 5 5 10 25 25 10 5 5 0 0 0 20 20 0 0 0 5 -5 -10 0 0 -10 -5 5 5 10 10 -20 -20 10 10 5 0 0 0 0 0 0 0 0'),
    n: T('-50 -40 -30 -30 -30 -30 -40 -50 -40 -20 0 0 0 0 -20 -40 -30 0 10 15 15 10 0 -30 -30 5 15 20 20 15 5 -30 -30 0 15 20 20 15 0 -30 -30 5 10 15 15 10 5 -30 -40 -20 0 5 5 0 -20 -40 -50 -40 -30 -30 -30 -30 -40 -50'),
    b: T('-20 -10 -10 -10 -10 -10 -10 -20 -10 0 0 0 0 0 0 -10 -10 0 5 10 10 5 0 -10 -10 5 5 10 10 5 5 -10 -10 0 10 10 10 10 0 -10 -10 10 10 10 10 10 10 -10 -10 5 0 0 0 0 5 -10 -20 -10 -10 -10 -10 -10 -10 -20'),
    r: T('0 0 0 0 0 0 0 0 5 10 10 10 10 10 10 5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 0 0 0 5 5 0 0 0'),
    q: T('-20 -10 -10 -5 -5 -10 -10 -20 -10 0 0 0 0 0 0 -10 -10 0 5 5 5 5 0 -10 -5 0 5 5 5 5 0 -5 0 0 5 5 5 5 0 -5 -10 5 5 5 5 5 0 -10 -10 0 5 0 0 0 0 -10 -20 -10 -10 -5 -5 -10 -10 -20'),
    k: T('-30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -20 -30 -30 -40 -40 -30 -30 -20 -10 -20 -20 -20 -20 -20 -20 -10 20 20 0 0 0 0 20 20 20 30 10 0 0 10 30 20'),
    // King in the endgame walks to the centre
    e: T('-50 -40 -30 -20 -20 -30 -40 -50 -30 -20 -10 0 0 -10 -20 -30 -30 -10 20 30 30 20 -10 -30 -30 -10 30 40 40 30 -10 -30 -30 -10 30 40 40 30 -10 -30 -30 -10 20 30 30 20 -10 -30 -30 -30 0 0 0 0 -30 -30 -50 -30 -30 -30 -30 -30 -30 -50')
  };

  function evaluate(s) {
    let score = 0, heavy = 0;
    for (let q = 0; q < 64; q++) {
      const p = s.b[q];
      if (!p) continue;
      const k = p.toLowerCase(), w = p !== k;
      if (k === 'k') continue;
      if (k !== 'p') heavy += VALUE[k];
      const v = VALUE[k] + TABLE[k][w ? q : q ^ 56];
      score += w ? v : -v;
    }
    const kt = heavy < 2600 ? TABLE.e : TABLE.k;
    score += kt[s.k.w] - kt[s.k.b ^ 56];
    return s.t === 'w' ? score : -score;
  }

  const MATE = 100000;
  // how: {depth, ms, noise}. Noise is in hundredths of a pawn: more noise, weaker play.
  function think(moves, how) {
    const g = new Game(moves), s = g.s, L = { depth: 20, ms: 1000, noise: 0, ...how }, end = Date.now() + L.ms;
    let nodes = 0;
    const tick = () => { if ((++nodes & 1023) === 0 && Date.now() > end) throw tick; };
    const order = ms => {
      for (const m of ms) {
        const c = s.b[m.z];
        m.o = (c ? 10 * VALUE[c.toLowerCase()] - VALUE[s.b[m.a].toLowerCase()] + 10000 : 0) + (m.p === 'q' ? 9000 : 0);
      }
      return ms.sort((x, y) => y.o - x.o);
    };
    const step = (m, fn) => { // play, look, take back; null if the move was illegal
      const me = s.t, u = make(s, m);
      try { return attacked(s, s.k[me], s.t) ? null : fn(); } finally { unmake(s, m, u); }
    };
    const quiet = (a, b) => {
      tick();
      const stand = evaluate(s);
      if (stand >= b) return b;
      if (stand > a) a = stand;
      for (const m of order(pseudo(s, true))) {
        const v = step(m, () => -quiet(-b, -a));
        if (v === null) continue;
        if (v >= b) return b;
        if (v > a) a = v;
      }
      return a;
    };
    const search = (d, a, b, ply) => {
      tick();
      if (s.h >= 100) return 0;
      const chk = inCheck(s);
      if (chk && ply < 12) d++;
      if (d <= 0) return quiet(a, b);
      let any = false;
      for (const m of order(pseudo(s))) {
        const v = step(m, () => -search(d - 1, -b, -a, ply + 1));
        if (v === null) continue;
        any = true;
        if (v >= b) return b;
        if (v > a) a = v;
      }
      return any ? a : chk ? ply - MATE : 0;
    };

    let root = order(legal(s)).map(m => ({ m, n: (Math.random() - 0.5) * 2 * L.noise, v: 0 }));
    if (!root.length) return null;
    // A move that repeats an earlier position is worth a draw
    for (const r of root) r.rep = step(r.m, () => g.seen.includes(key(s)));
    let best = root[0];
    try {
      for (let d = 1; d <= L.depth; d++) {
        let a = -Infinity, top = null;
        for (const r of root) {
          const floor = L.noise ? -Infinity : a;
          r.v = r.rep ? 0 : step(r.m, () => -search(d - 1, -Infinity, -floor, 1)) + r.n;
          if (r.v > a) { a = r.v; top = r; }
        }
        best = top;
        root = [top, ...root.filter(r => r !== top)];
        if (Math.abs(a) > MATE - 100) break;
      }
    } catch (e) { if (e !== tick) throw e; }
    return uci(best.m);
  }

  const api = { START, Game, parse, fen, legal, make, unmake, inCheck, key, perft, think, name, square, colour, other };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    self.ChessEngine = api;
    if (typeof document === 'undefined') self.onmessage = e => self.postMessage({ id: e.data.id, move: think(e.data.moves, e.data.how) });
  }
})();
