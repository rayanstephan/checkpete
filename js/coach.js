/* The coach. It works out what a move does and why, and says so in short sentences.
   Everything it says is checked on the board or comes from Stockfish's analysis.
   A sentence is {t: what is shown, c: the recorded clips that say it}. Clips are made by tools/voice.py from script() below,
   so a new sentence has to be added there too. */
(function () {
  'use strict';
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : self.ChessEngine;
  const { Game, legal, make, unmake, name, square, colour, other, inCheck, fen } = E;
  const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }, NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const FIVE = ['pawn', 'knight', 'bishop', 'rook', 'queen'];
  const kind = p => p.toLowerCase(), word = p => NAMES[kind(p)], worth = p => WORTH[kind(p)];
  const uci = m => name(m.a) + name(m.z) + m.p, file = q => q & 7, rank = (q, c) => (c === 'w' ? 8 - (q >> 3) : (q >> 3) + 1);

  // ---- Sentences ----
  const slug = s => s.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const F = t => ({ t, c: [slug(t)] });                                  // a whole sentence
  const J = (start, shown, spoken) => ({ t: `${start} ${shown}.`, c: [slug(start), slug(spoken)] }); // an opening and a move or piece
  const moveWords = (s, m) => m.x === 'castle' ? (m.z > m.a ? 'castle kingside' : 'castle queenside') : `${word(s.b[m.a])} ${s.b[m.z] || m.x === 'ep' ? 'takes' : 'to'} ${name(m.z)}`;
  const M = (start, g, text) => { // "Play Nf3."
    const m = legal(g.s).find(x => uci(x) === text), c = new Game([], fen(g.s)), e = c.play(text);
    return J(start, e.san.replace(/[+#]$/, ''), moveWords(g.s, m));
  };
  const on = (whose, b, q) => `${whose} ${word(b[q])} on ${name(q)}`;
  const PRE_MOVE = ['I played', 'Play', 'Better was', 'My threat is', 'Now I can play', "I'd probably answer", 'Then you play'];
  const PRE_PIECE = ['It attacks', 'It also attacks', 'It protects', 'It pins', 'It uncovers an attack on', 'It stopped protecting', 'It stops me taking', 'Now I can take', 'That leaves'];

  // ---- Reading the board ----
  // What the side to move wins by starting to capture on q, if both sides capture sensibly
  function gain(s, q) {
    if (!s.b[q]) return 0;
    const takes = legal(s).filter(m => m.z === q).sort((x, y) => worth(s.b[x.a]) - worth(s.b[y.a]))[0];
    if (!takes) return 0;
    const v = worth(s.b[q]), u = make(s, takes), g = v - gain(s, q);
    unmake(s, takes, u);
    return Math.max(0, g);
  }
  const pass = s => ({ ...s, b: s.b.slice(), k: { ...s.k }, t: other(s.t), ep: -1 }); // the same board, other side to move
  function targets(s) { // pieces the side to move could win: {square: gain}
    const out = {};
    for (let q = 0; q < 64; q++) { const p = s.b[q]; if (p && colour(p) !== s.t && kind(p) !== 'k') { const g = gain(s, q); if (g > 0) out[q] = g; } }
    return out;
  }
  const guarded = (s, q) => { // could its own side take back on q?
    const p = s.b[q], c = colour(p), t = { ...s, b: s.b.slice(), k: { ...s.k }, t: c, ep: -1 };
    t.b[q] = c === 'w' ? 'n' : 'N';
    return legal(t).some(m => m.z === q);
  };
  const mates = s => legal(s).some(m => { const u = make(s, m), y = inCheck(s) && !legal(s).length; unmake(s, m, u); return y; });
  const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
  function lines(s, by) { // pins and skewers by one side: {key: {kind, from, front, back}}
    const out = {};
    for (let a = 0; a < 64; a++) {
      const p = s.b[a]; if (!p || colour(p) !== by || !'brq'.includes(kind(p))) continue;
      for (const [dr, df] of kind(p) === 'q' ? DIRS.b.concat(DIRS.r) : DIRS[kind(p)]) {
        const seen = [];
        for (let r = (a >> 3) + dr, f = file(a) + df; r >= 0 && r < 8 && f >= 0 && f < 8 && seen.length < 2; r += dr, f += df) if (s.b[r * 8 + f]) seen.push(r * 8 + f);
        if (seen.length < 2 || seen.some(q => colour(s.b[q]) === by)) continue;
        const [x, y] = seen, X = worth(s.b[x]), Y = worth(s.b[y]);
        if (kind(s.b[x]) !== 'p' && Y > X && (Y === 100 || Y > worth(p))) out[a + '-' + x] = { kind: 'pin', from: a, front: x, back: y };
        else if (X > Y && Y >= 3 && (X === 100 || (X > worth(p) && !guarded(s, a) === false)) && (Y > worth(p) || !guarded(s, y))) out[a + '-' + x] = { kind: 'skewer', from: a, front: x, back: y };
      }
    }
    return out;
  }

  // ---- What a move does ---- my / your: words for the mover's pieces and the other side's, as the coach says them
  function facts(g0, text, my, your) {
    const g = new Game([], fen(g0.s)), s0 = { ...g.s, b: g.s.b.slice(), k: { ...g.s.k } }, me = s0.t, foe = other(me), m = legal(s0).find(x => uci(x) === text);
    if (!m) return null;
    const out = [], say = f => out.push(f), p = s0.b[m.a], k = kind(p), ply = (s0.f - 1) * 2 + (me === 'b' ? 1 : 0), mine = my === 'my';
    const had = targets(s0), checked = inCheck(s0), before = checked ? null : pass(s0), risk0 = before ? targets(before) : {}, lines0 = lines(s0, me), mate0 = before && mates(before);
    const e = g.play(text), s = g.s, res = g.result(), info = { list: out, to: m.z, san: e.san, captured: e.captured, quiet: false };
    if (res?.reason === 'checkmate') { say(F("That's checkmate.")); info.mate = true; return info; }
    if (res) { say(F('It ends the game in a draw.')); return info; }
    const back = gain(s, m.z), next = pass(s), check = inCheck(s);

    if (m.x === 'castle') say(F('That gets the king safe behind the pawns and brings the rook into the game.'));
    if (e.captured) {
      const v = worth(e.captured), net = v - back, what = word(e.captured), own = word(m.p ? s.b[m.z] : p);
      info.net = net;
      if (!back) say(F(`It takes ${your} ${what} for free.`));
      else if (net > 0 && worth(m.p ? s.b[m.z] : p) <= v - 0.5) say(F(`It takes ${your} ${what}, which is worth more than the ${own}.`));
      else if (net > 0) say(F(`It takes ${your} ${what} and comes out ahead.`));
      else if (net === 0 && worth(m.p ? s.b[m.z] : p) !== v && !(v === 3 && 'nb'.includes(kind(m.p ? s.b[m.z] : p)))) say(F(`It takes a ${what}, but it can be won back.`));
      else if (net === 0) say(F(`It swaps ${my} ${own} for ${your} ${what}.`));
      else say(F(`It takes a ${what}, but gives up ${my} ${own}.`));
    }
    if (m.p) say(F(`The pawn becomes a ${NAMES[m.p]}.`));
    if (check) say(F(mine ? "It's check, so you have to deal with it now." : "It's check, so I have to deal with it now."));
    else if (checked && !e.captured) say(F(k === 'k' ? 'The king steps out of check.' : 'It blocks the check.'));

    // New threats to win something. Only worth saying if the moved piece isn't simply lost.
    const safe = back === 0 || (e.captured && worth(e.captured) >= back);
    if (safe) {
      const now = targets(next), fresh = Object.keys(now).map(Number).filter(q => now[q] > (had[q] || 0)).sort((x, y) => now[y] - now[x]);
      const direct = fresh.filter(q => { const c = pass(pass(next)); return legal(c).some(x => x.a === m.z && x.z === q); });
      if (!check && mates(next)) { say(F('It threatens checkmate on the next move.')); info.threat = true; }
      const line = Object.entries(lines(s, me)).find(([key, l]) => !lines0[key] && l.from === m.z);
      if (fresh.length) {
        const q = fresh[0], first = direct.includes(q);
        say(J(first ? 'It attacks' : 'It uncovers an attack on', on(your, s.b, q), on(your, s.b, q)));
        if (!guarded(next, q)) say(F('Nothing protects it.'));
        else { const a = legal(next).filter(x => x.z === q).sort((x, y) => worth(s.b[x.a]) - worth(s.b[y.a]))[0]; if (a && worth(s.b[a.a]) < worth(s.b[q])) say(F(`It's worth more than the ${word(s.b[a.a])} attacking it.`)); else say(F("It's attacked more times than it's protected.")); }
        if (direct.length > 1 || (check && direct.length)) { if (direct.length > 1) say(J('It also attacks', on(your, s.b, direct[1]), on(your, s.b, direct[1]))); say(F("That's a fork: one piece attacking two things at once.")); }
        info.fresh = fresh;
      }
      if (line && back === 0) {
        const l = line[1];
        if (l.kind === 'pin') { say(J('It pins', on(your, s.b, l.front), on(your, s.b, l.front))); say(F(kind(s.b[l.back]) === 'k' ? "It can't move, because the king is right behind it." : `If it moves, the ${word(s.b[l.back])} behind it gets taken.`)); }
        else say(F("That's a skewer: when the piece in front moves, the one behind it gets taken."));
      }
    }
    // Looking after its own pieces
    if (!checked) {
      const risk1 = targets(s);
      if (risk0[m.a] && !back && !e.captured) say(F(`It moves the ${word(p)} out of danger.`));
      const kept = Object.keys(risk0).map(Number).filter(q => q !== m.a && s.b[q] && colour(s.b[q]) === me && !risk1[q]).sort((x, y) => worth(s.b[y]) - worth(s.b[x]));
      if (kept.length && !e.captured) say(J('It protects', on(my, s.b, kept[0]), on(my, s.b, kept[0])));
      if (mate0 && !mates(s)) say(F('It stops checkmate.'));
    }
    info.quiet = !out.length;

    // The point of a quieter move
    if (out.length < 2 && !e.captured && m.x !== 'castle') {
      const f = file(m.z), home = me === 'w' ? 7 : 0, early = ply < 24, few = s.b.filter(x => x && !'pk'.includes(kind(x))).length <= 6;
      const reach = (st, q) => legal({ ...pass(pass(st)), t: me }).filter(x => x.a === q).length;
      if (k === 'n' && [2, 5].includes(f) && rank(m.z, me) === 3) say(F('From there the knight watches the centre.'));
      else if (k === 'n' && (f === 0 || f === 7)) say(F('A knight on the edge has fewer squares, though.'));
      else if (k === 'b' && early && kind(s.b[foe === 'b' ? 4 : 60] || '-') === 'k' && !lines(s, me).x) {
        const weak = foe === 'b' ? 13 : 53; // f7 or f2
        const c = { ...next, b: s.b.slice(), k: { ...next.k } }; if (!c.b[weak] || colour(c.b[weak]) === foe) { c.b[weak] = foe === 'b' ? 'p' : 'P'; if (legal(c).some(x => x.a === m.z && x.z === weak)) say(F('It points the bishop at the weak square next to the king.')); }
      }
      if (k === 'p' && [27, 28, 35, 36].includes(m.z)) say(F('A pawn in the centre controls key squares.'));
      if (k === 'p' && early && out.length < 2) {
        const bis = me === 'w' ? [58, 61] : [2, 5], open = bis.some(q => s.b[q] && kind(s.b[q]) === 'b' && !legal(s0).some(x => x.a === q) && legal(next).some(x => x.a === q));
        if (open) say(F('It opens the way for a bishop.'));
      }
      if (k === 'p' && early && !out.length) { // does it back up a pawn push in the middle?
        const up1 = me === 'w' ? -8 : 8, mid = me === 'w' ? [35, 36] : [27, 28];
        if (mid.some(q => !s.b[q] && Math.abs(file(q) - f) === 1 && m.z + up1 === q + (f - file(q)) && [1, 2].some(n => s.b[q - up1 * n] && kind(s.b[q - up1 * n]) === 'p' && colour(s.b[q - up1 * n]) === me))) say(F('It gets ready to push another pawn into the centre.'));
        else if ((f === 0 || f === 7) && rank(m.z, me) === 3) say(F('It stops a piece landing on the square in front.'));
      }
      if (k !== 'p' && k !== 'k' && m.a >> 3 === home && early && out.length < 2) say(F(`It brings the ${word(p)} into the game.`));
      const canCastle = st => legal({ ...st, b: st.b.slice(), k: { ...st.k } }).some(x => x.x === 'castle');
      if (!check && !canCastle(s0) && canCastle(next) && out.length < 3) say(F('Now the king is ready to castle.'));
      if (k === 'r' && !s.b.some((x, q) => x && kind(x) === 'p' && file(q) === f)) say(F('The rook is on an open file, where no pawns block it.'));
      if (k === 'p' && rank(m.z, me) >= 5 && out.length < 2) {
        const clear = !s.b.some((x, q) => x && kind(x) === 'p' && colour(x) === foe && Math.abs(file(q) - f) < 2 && rank(q, me) > rank(m.z, me));
        say(F(clear ? 'No enemy pawn can stop that pawn, so it could become a queen.' : 'It gains space and pushes the other side back.'));
      }
      if (k === 'k' && few) say(F('With few pieces left, the king comes out to help.'));
      if (!out.length && k !== 'k' && k !== 'p' && reach(s, m.z) > reach(s0, m.a) + 1) say(F(`It gives the ${word(p)} more squares to move to.`));
      if (!out.length) { info.dull = true; say(F("It's a quiet move with no direct threat.")); }
    }
    return info;
  }

  // Follow a line of best moves to where the captures stop, and see who has won what
  function harvest(g0, pv, side) {
    const g = new Game([], fen(g0.s)), got = [], lost = []; let best = null;
    for (let i = 0; i < Math.min(8, pv.length); i++) {
      const who = g.turn, e = g.play(pv[i]); if (!e) break;
      if (e.captured) (who === side ? got : lost).push(kind(e.captured));
      if (g.result()?.reason === 'checkmate') return { mate: who === side, moves: i + 1 };
      if (!inCheck(g.s) && !Object.keys(targets(g.s)).length) best = { got: got.slice(), lost: lost.slice(), moves: i + 1 };
    }
    if (!best) return null;
    const a = best.got.slice(), b = best.lost.slice();
    for (const x of best.got) { const i = b.findIndex(y => WORTH[y] === WORTH[x]); if (i >= 0) { b.splice(i, 1); a.splice(a.indexOf(x), 1); } }
    const sum = l => l.reduce((n, x) => n + WORTH[x], 0), net = sum(a) - sum(b);
    return { net, moves: best.moves, thing: net <= 0 ? '' : a.length === 1 && !b.length ? NAMES[a[0]] : 'material' };
  }
  const prize = (start, h) => !h ? [] : h.mate ? [F(`${start} lead to checkmate.`)] : h.net > 0 ? [F(h.thing === 'material' ? `${start} win material.` : `${start} win a ${h.thing}.`)] : [];

  const chance = cp => 1 / (1 + Math.exp(-0.00368 * Math.max(-1500, Math.min(1500, cp)))); // of winning, 0 to 1

  // ---- What the coach says ----
  // His own move. threat: Stockfish's best move for him if you did nothing, {best, cp, pv, mate}, or null
  function mine(g0, text, threat, cp) {
    const f = facts(g0, text, 'my', 'your'), out = [M('I played', g0, text), ...f.list.slice(0, 4)];
    if (f.mate) return { say: out, f };
    let danger = null;
    if (threat && threat.best && !f.threat) {
      const g = new Game([], fen(g0.s)); g.play(text);
      const t = new Game([], fen(pass(g.s))), h = harvest(t, threat.pv, t.turn);
      if (h && (h.mate || h.net > 0) && chance(threat.cp) - chance(-cp) > 0.08) { // cp: score now, from your side
        const m = legal(t.s).find(x => uci(x) === threat.best);
        danger = { ...m, mate: h.mate };
        if (m && !(f.fresh || []).includes(m.z)) out.push(M('My threat is', t, threat.best), ...prize('That would', h));
      }
    }
    return { say: out, f, danger };
  }

  // What to play and why. r: {best, cp, mate, pv}
  function advise(g0, r, danger, slip) {
    const f = facts(g0, r.best, 'your', 'my'), out = [];
    if (slip) out.push(F('I think I just made a mistake.'));
    out.push(M('Play', g0, r.best));
    const g = new Game([], fen(g0.s)); g.play(r.best);
    if (danger && !f.mate) {
      const still = danger.mate ? mates(g.s) : g.s.b[danger.z] && colour(g.s.b[danger.z]) === g0.turn && gain(g.s, danger.z) > 0;
      if (!still) out.push(F(danger.mate ? 'It stops checkmate.' : 'It stops my threat.'));
    }
    for (const x of f.dull ? [] : f.list) if (out.length < 5 && !out.some(y => y.t === x.t) && !(danger?.mate && /stops checkmate/.test(x.t))) out.push(x);
    if (f.mate) return out;
    if (r.mate > 1 && r.mate < 6) out.push(F(`You can force checkmate in ${['', '', 'two', 'three', 'four', 'five'][r.mate]} moves.`));
    else {
      const h = harvest(g0, r.pv, g0.turn);
      if (h && h.net > 0 && !(f.net > 0) && h.moves > 1) out.push(...prize('That should', h));
      // The next step of the plan, when there is one worth seeing
      if (r.pv.length > 2 && out.length < 5 && !inCheck(g.s)) {
        const a = new Game([], fen(g.s)); const reply = M("I'd probably answer", a, r.pv[1]); a.play(r.pv[1]);
        const n = facts(a, r.pv[2], 'your', 'my');
        if (n && (f.dull || n.mate || n.net > 0 || n.fresh?.length || /castle|O-O/.test(n.san))) out.push(reply, M('Then you play', a, r.pv[2]));
      }
    }
    return out;
  }

  // How good was your move, and why? before/after: scores from your side. reply: his best answer {best, pv}
  function judge(g0, played, best, before, after, reply, danger, bestPv) {
    const drop = chance(before) - chance(after), f = facts(g0, played, 'your', 'my');
    if (f.mate) return { grade: 'good', say: [F('Checkmate. Well played!')] };
    if (best === played || drop < 0.03) return { grade: 'good', say: [F(best === played ? 'Great, that was the best move.' : 'Good move.'), ...(best === played ? [] : f.list.filter(x => !/quiet move|fewer squares/.test(x.t)).slice(0, 2))] };
    const better = M('Better was', g0, best), why = facts(g0, best, 'your', 'my').list.filter(x => !/quiet move/.test(x.t)).slice(0, 2);
    if (drop < 0.09) return { grade: 'ok', say: [F("That's fine, but there was something stronger."), better, ...why] };
    const out = [F(drop < 0.2 ? 'That was a mistake.' : 'That was a big mistake.')];
    const g = new Game([], fen(g0.s)), m = legal(g0.s).find(x => uci(x) === played); g.play(played);
    const h = reply && harvest(g, reply.pv, g.turn), r = reply && legal(g.s).find(x => uci(x) === reply.best), hBest = harvest(g0, bestPv || [], g0.turn);
    if (r && h && (h.mate || h.net > 0)) {
      if (danger && r.z === danger.z && r.z !== m.z) out.push(F("You didn't deal with my threat."));
      else if (r.z === m.z) out.push(F(`The ${word(g.s.b[m.z])} you moved can be taken.`));
      else if (g.s.b[r.z] && colour(g.s.b[r.z]) === g0.turn && g0.s.b[r.z] && !inCheck(g0.s) && !gain(pass(g0.s), r.z)) {
        const p = { ...pass(g0.s), b: g0.s.b.slice() }; p.b[r.z] = g0.turn === 'w' ? 'n' : 'N'; p.t = g0.turn; // did the moved piece guard it?
        if (legal(p).some(x => x.a === m.a && x.z === r.z)) out.push(J('It stopped protecting', on('your', g.s.b, r.z), on('your', g.s.b, r.z)));
      }
      out.push(M('Now I can play', g, reply.best), ...prize('That would', h));
    } else if (hBest && (hBest.mate || hBest.net > 0)) out.push(F(hBest.mate ? 'You missed a checkmate.' : hBest.thing === 'material' ? 'You missed a chance to win material.' : `You missed a chance to win a ${hBest.thing}.`));
    else if (r) { out.push(M('Now I can play', g, reply.best)); const n = facts(g, reply.best, 'my', 'your'); if (n) out.push(...n.list.filter(x => !/quiet move/.test(x.t)).slice(0, 2)); }
    out.push(better, ...why);
    return { grade: 'bad', say: out };
  }

  // Who is ahead, and why. cp from your side
  function standing(s, cp, mate, you) {
    const sum = c => s.b.reduce((n, p) => n + (p && colour(p) === c && kind(p) !== 'k' ? worth(p) : 0), 0), up = sum(you) - sum(other(you)), a = Math.abs(cp);
    const band = mate ? 4 : a < 60 ? 0 : a < 160 ? 1 : a < 400 ? 2 : 3, ahead = cp > 0;
    const out = [F(!band ? 'The game is even.' : (ahead ? "You're " : "I'm ") + ['', 'slightly better.', 'clearly better.', 'winning.', 'winning.'][band])];
    if (band) {
      const good = ahead ? up : -up, whose = ahead ? 'your' : 'my', me = ahead ? "You're" : "I'm";
      if (good >= 9) out.push(F(`${me} a queen up.`)); else if (good >= 5) out.push(F(`${me} a rook up.`)); else if (good >= 3) out.push(F(`${me} a piece up.`)); else if (good >= 1) out.push(F(`${me} ${good === 1 ? 'a pawn' : 'two pawns'} up.`));
      else if (band < 3) out.push(F(`${whose === 'your' ? 'Your' : 'My'} pieces are better placed.`));
    }
    return { say: out, key: band * (ahead ? 1 : -1) };
  }

  // ---- Openings ---- moves, name and the idea behind it
  const OPENINGS = [
    ['e4', 'This is the king pawn opening. It frees the queen and a bishop straight away.'],
    ['d4', 'This is the queen pawn opening. It leads to slower, careful games.'],
    ['c4', 'This is the English Opening. White fights for the centre from the side.'],
    ['Nf3', 'White starts with a knight and keeps the plan secret for now.'],
    ['e4 e5', 'Both sides have a pawn in the centre. This is the classic start.'],
    ['e4 c5', 'This is the Sicilian Defence. Black fights for the centre from the side.'],
    ['e4 e6', 'This is the French Defence. Black builds a solid wall of pawns.'],
    ['e4 c6', "This is the Caro-Kann Defence. It's solid and hard to break down."],
    ['e4 d5', 'This is the Scandinavian Defence. Black challenges the centre pawn at once.'],
    ['e4 e5 Nf3 Nc6 Bc4', 'This is the Italian Game. The bishop aims at the weak square next to the king.'],
    ['e4 e5 Nf3 Nc6 Bb5', "This is the Ruy Lopez. The bishop puts pressure on the knight that guards Black's pawn."],
    ['e4 e5 Nf3 Nc6 d4', 'This is the Scotch Game. White opens the centre early.'],
    ['e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5', 'White is going for the Fried Liver attack. Look after the square next to the king.'],
    ['e4 e5 Nf3 Nf6', "This is Petrov's Defence. Black copies White and attacks a pawn too."],
    ['e4 e5 Nf3 d6', "This is Philidor's Defence. It's solid, but a little cramped."],
    ['e4 e5 f4', "This is the King's Gambit. White offers a pawn to attack quickly."],
    ['e4 e5 Nc3', 'This is the Vienna Game. White gets ready to push in the centre.'],
    ['e4 e5 Bc4', "This is the Bishop's Opening. It aims at the weak square next to the king."],
    ['e4 e5 Qh5', "The queen is out early, looking for a quick checkmate. Defend the pawn, then chase her."],
    ['e4 c5 Nf3 d6 d4 cxd4 Nxd4', 'This is the Open Sicilian. White gets quick development and Black gets a centre pawn.'],
    ['d4 d5', 'Both sides claim the centre with the queen pawns.'],
    ['d4 d5 c4', "This is the Queen's Gambit. White offers a side pawn to win the centre."],
    ['d4 d5 c4 e6', "This is the Queen's Gambit Declined. Black holds the centre firmly."],
    ['d4 d5 c4 dxc4', "This is the Queen's Gambit Accepted. Black takes the pawn, but White gets the centre."],
    ['d4 d5 c4 c6', "This is the Slav Defence. Black supports the centre and keeps the bishop free."],
    ['d4 d5 Bf4', 'This is the London System. White builds a strong, simple setup.'],
    ['d4 Nf6', 'Black stops White from putting a second pawn in the centre.'],
    ['d4 Nf6 Bf4', 'This is the London System. White builds a strong, simple setup.'],
    ['d4 Nf6 c4 g6 Nc3 Bg7', "This is the King's Indian Defence. Black lets White take the centre, then attacks it."],
    ['d4 Nf6 c4 e6 Nc3 Bb4', 'This is the Nimzo-Indian Defence. Black pins the knight to control the centre.'],
    ['d4 f5', "This is the Dutch Defence. Black wants an attack on White's king."]
  ];
  function opening(moves) {
    if (moves.length > 10) return null;
    const san = new Game(moves).log.map(l => l.san.replace(/[+#]/, '')).join(' '), o = OPENINGS.find(x => x[0] === san);
    return o ? F(o[1]) : null;
  }

  const LINES = {
    hello: "Hi, I'm your coach. I'll explain what's happening, and tell you what to play.",
    lost: 'Good game. Want a rematch?', draw: "It's a draw. Good game.", again: 'You can take it back and try again.', castle: 'Your king is still in the middle. Try to castle soon.'
  };
  const line = k => F(LINES[k]);

  // Everything that has to be recorded: [text, how it is read]. start = leads into a move or a piece
  function script() {
    const out = [], add = (t, how = 'whole') => out.push([t, how]), poss = ['my', 'your'];
    PRE_MOVE.forEach(t => add(t, 'move')); PRE_PIECE.forEach(t => add(t, 'piece'));
    for (let q = 0; q < 64; q++) {
      for (const p of [...FIVE, 'king']) for (const v of ['to', 'takes']) if (p !== 'pawn' || (q > 7 || v) ) add(`${p} ${v} ${name(q)}`, 'end');
      for (const w of poss) for (const p of FIVE) if (p !== 'pawn' || (q > 7 && q < 56)) add(`${w} ${p} on ${name(q)}`, 'end');
    }
    add('castle kingside', 'end'); add('castle queenside', 'end');
    for (const x of FIVE) {
      for (const w of poss) { add(`It takes ${w} ${x} for free.`); add(`It takes ${w} ${x} and comes out ahead.`); }
      for (const w of poss) for (const y of [...FIVE, 'king']) { if (WORTH_OF[x] > WORTH_OF[y]) add(`It takes ${w} ${x}, which is worth more than the ${y}.`); if (WORTH_OF[x] === WORTH_OF[y]) add(`It swaps ${w} ${x} for ${w === 'my' ? 'your' : 'my'} ${y}.`); if (WORTH_OF[y] > WORTH_OF[x] && y !== 'king') add(`It takes a ${x}, but gives up ${w} ${y}.`); }
      add(`It takes a ${x}, but it can be won back.`); add(`It's worth more than the ${x} attacking it.`); add(`It moves the ${x} out of danger.`); add(`It gives the ${x} more squares to move to.`); add(`It brings the ${x} into the game.`);
      add(`The ${x} you moved can be taken.`); add(`You missed a chance to win a ${x}.`); add(`That would win a ${x}.`); add(`That should win a ${x}.`); add(`The pawn becomes a ${x}.`); add(`If it moves, the ${x} behind it gets taken.`);
    }
    for (const m of ["You're", "I'm"]) { for (const b of ['slightly better.', 'clearly better.', 'winning.']) add(`${m} ${b}`); for (const u of ['a queen', 'a rook', 'a piece', 'a pawn', 'two pawns']) add(`${m} ${u} up.`); }
    for (const n of ['two', 'three', 'four', 'five']) add(`You can force checkmate in ${n} moves.`);
    [ "That's checkmate.", 'It ends the game in a draw.', 'That gets the king safe behind the pawns and brings the rook into the game.', "It's check, so you have to deal with it now.", "It's check, so I have to deal with it now.", 'The king steps out of check.', 'It blocks the check.',
      'It threatens checkmate on the next move.', 'Nothing protects it.', "It's attacked more times than it's protected.", "That's a fork: one piece attacking two things at once.", "It can't move, because the king is right behind it.", "That's a skewer: when the piece in front moves, the one behind it gets taken.",
      'It stops checkmate.', 'It stops my threat.', 'From there the knight watches the centre.', 'A knight on the edge has fewer squares, though.', 'It points the bishop at the weak square next to the king.', 'A pawn in the centre controls key squares.', 'It opens the way for a bishop.', 'It gets ready to push another pawn into the centre.', 'It stops a piece landing on the square in front.', 'Now the king is ready to castle.', 'The rook is on an open file, where no pawns block it.',
      'No enemy pawn can stop that pawn, so it could become a queen.', 'It gains space and pushes the other side back.', 'With few pieces left, the king comes out to help.', "It's a quiet move with no direct threat.", 'That would lead to checkmate.', 'That should lead to checkmate.', 'That would win material.', 'That should win material.', 'I think I just made a mistake.',
      'Checkmate. Well played!', 'Great, that was the best move.', 'Good move.', "That's fine, but there was something stronger.", 'That was a mistake.', 'That was a big mistake.', "You didn't deal with my threat.", 'You missed a checkmate.', 'You missed a chance to win material.', 'The game is even.', 'Your pieces are better placed.', 'My pieces are better placed.', 'The king you moved can be taken.'
    ].forEach(t => add(t));
    OPENINGS.forEach(o => add(o[1])); Object.values(LINES).forEach(t => add(t));
    const seen = new Set(); return out.filter(([t]) => !seen.has(t) && seen.add(t));
  }
  const WORTH_OF = Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [v, WORTH[k]]));

  const api = { facts, mine, advise, judge, standing, opening, line, chance, gain, slug, script, OPENINGS, passFen: g => (inCheck(g.s) ? null : fen(pass(g.s))), text: a => a.map(x => x.t).join(' '), clips: a => a.map(x => x.c) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else self.Coach = api;
})();
