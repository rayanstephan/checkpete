/* Online games without a game server. Both players' browsers hold the whole game and send each other their copy.
   Only the player whose turn it is can add a move, and each side checks the other's moves with the engine. */
(function () {
  'use strict';
  const { Game, other } = window.ChessEngine;
  const KEY = 'checkpete-online', BEAT = 4000, AWAY = 13000;
  const clean = n => String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 16) || 'Player';
  const random = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  // The same id every time on this device, so a friend's tally carries over to the next invite
  const myId = () => {
    try { const k = 'checkpete-id', v = localStorage.getItem(k) || random(6); localStorage.setItem(k, v); return v; } catch { return random(6); }
  };
  const blank = () => ({ draw: -1, nodraw: -1, resign: false, again: false });
  // Chat lines: {c: order number, t: text}. Each player keeps their own and sends them with the game.
  const line = t => String(t || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 200);
  const lines = a => (Array.isArray(a) ? a.slice(-40).filter(x => x && Number.isInteger(x.c) && line(x.t)).map(x => ({ c: x.c, t: line(x.t) })) : []);
  const whole = v => (Number.isInteger(v) ? v : -1);

  class Match {
    // saved: {code, host, id, friend, first (host's colour in round 1), round, moves, mine, his, n}
    constructor(saved, onChange) { this.d = saved; this.onChange = onChange; this.heard = 0; }
    static saved(code) { return load()[code] || null; }
    static create(name, colour, onChange) {
      const first = colour === 'w' || colour === 'b' ? colour : 'wb'[crypto.getRandomValues(new Uint8Array(1))[0] & 1];
      return new Match({ code: random(12), host: true, id: myId(), friend: null, first, round: 1, moves: [], mine: { name: clean(name), ...blank() }, his: null, n: 0 }, onChange);
    }
    static join(code, name, onChange) {
      return new Match({ code, host: false, id: myId(), friend: null, first: null, round: 1, moves: [], mine: { name: clean(name), ...blank() }, his: null, n: 0 }, onChange);
    }

    async open() {
      this.save();
      this.wake = () => { if (document.visibilityState === 'visible') this.line?.check(); };
      document.addEventListener('visibilitychange', this.wake);
      this.line = await relay(this.d.code, this.d.host, { data: (m, kept) => this.hear(m, kept), up: () => { this.send(); this.onChange(); } });
      if (this.shut) return this.line.close();
      this.beat = setInterval(() => { if (document.visibilityState === 'visible') this.send(); this.onChange(); }, BEAT);
    }
    close() { this.shut = true; clearInterval(this.beat); document.removeEventListener('visibilitychange', this.wake); this.line?.close(); }

    save() {
      const all = load();
      delete all[this.d.code];
      all[this.d.code] = this.d;
      for (const k of Object.keys(all).slice(0, -8)) delete all[k]; // keep the latest few
      try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private window */ }
    }
    send() {
      const d = this.d;
      this.line?.send(-1, { from: d.id, to: d.friend, first: d.first, round: d.round, moves: d.moves, n: d.n, me: d.mine, chat: d.said || [] });
    }
    changed() { this.d.n++; this.save(); this.send(); this.onChange(); }

    get you() { const d = this.d; if (!d.first) return null; const h = d.round % 2 ? d.first : other(d.first); return d.host ? h : other(h); }
    result(game = new Game(this.d.moves)) {
      const { mine, his } = this.d, r = game.result();
      if (r) return r;
      if (mine.resign) return { winner: other(this.you), reason: 'resignation' };
      if (his?.resign) return { winner: this.you, reason: 'resignation' };
      if (his && mine.draw >= 0 && mine.draw === his.draw) return { winner: null, reason: 'agreement' };
      return null;
    }
    // An offer stands until the other side moves or says no
    offered(by, side, asked) {
      return !!by && by.draw >= 0 && asked.nodraw !== by.draw && !this.d.moves.some((m, i) => i >= by.draw && (i % 2 ? 'b' : 'w') !== side);
    }
    view() {
      const { d, you } = this, foe = you && other(you), v = { id: d.code, host: d.host, you, moves: d.moves, round: d.round, full: this.full, up: !!this.line?.up, w: null, b: null, again: {}, draw: null };
      if (you) {
        v[you] = { name: d.mine.name, here: true };
        if (d.his) v[foe] = { name: d.his.name, here: Date.now() - this.heard < AWAY };
        v.again[you] = d.mine.again; v.again[foe] = !!d.his?.again;
        if (d.his) v.draw = this.offered(d.mine, you, d.his) ? you : this.offered(d.his, foe, d.mine) ? foe : null;
        v.result = this.result();
      }
      return v;
    }

    hear(m, kept) {
      const d = this.d;
      if (this.shut || typeof m.from !== 'string' || !m.me || typeof m.me !== 'object' || !Array.isArray(m.moves) || m.moves.length > 1200) return;
      if (d.host) { if (!d.friend) d.friend = m.from; if (m.from !== d.friend) return; } // first to join gets the seat
      else {
        if (m.to && m.to !== d.id) { this.full = true; return this.onChange(); }
        if (!['w', 'b'].includes(m.first)) return;
        d.friend = m.from; d.first = m.first;
      }
      const wasHere = Date.now() - this.heard < AWAY, news = !d.his || !(m.n <= d.heardN);
      if (!kept) this.heard = Date.now();
      if (news) {
        const his = { name: clean(m.me.name), draw: whole(m.me.draw), nodraw: whole(m.me.nodraw), resign: m.me.resign === true, again: m.me.again === true };
        if (!d.his) d.his = { name: his.name, ...blank() };
        d.heardSaid = lines(m.chat);
        if (m.round === d.round + 1 && d.mine.again && this.result()) this.rematch();
        if (m.round === d.round) {
          d.heardN = m.n;
          const game = new Game(d.moves);
          // One new move, and it has to be theirs. (A longer list only if this device has nothing yet.)
          if (!this.result(game) && m.moves.length > d.moves.length && d.moves.every((x, i) => x === m.moves[i])) {
            const extra = m.moves.slice(d.moves.length);
            if ((extra.length === 1 && game.turn !== this.you) || !d.moves.length) {
              for (const x of extra) { if (!game.play(String(x))) break; d.moves.push(String(x)); }
            }
          }
          d.his = his;
          if (his.again && d.mine.again && this.result()) { this.rematch(); this.changed(); return; }
        }
        this.save();
      }
      if (!wasHere && !kept) this.send(); // they just arrived: bring them up to date
      if (news || !wasHere) this.onChange();
    }
    rematch() { const d = this.d; d.round++; d.moves = []; Object.assign(d.mine, blank()); Object.assign(d.his, blank()); }

    chat() { return [...lines(this.d.said).map(x => ({ ...x, mine: true })), ...lines(this.d.heardSaid)].sort((a, b) => a.c - b.c); }
    say(text) {
      const t = line(text), all = this.chat(); if (!t) return;
      this.d.said = [...(this.d.said || []), { c: all.length ? all[all.length - 1].c + 1 : 1, t }].slice(-40);
      this.changed();
    }

    // Returns a reason if refused
    act(a) {
      const d = this.d, { mine, his } = d;
      if (!his || !this.you) return 'Your friend has not joined yet';
      const over = this.result();
      if (a.type === 'again') {
        if (!over) return 'The game is still going';
        mine.again = true;
        if (his.again) this.rematch();
      } else if (over) return 'The game is over';
      else if (a.type === 'move') {
        const game = new Game(d.moves);
        if (game.turn !== this.you) return 'It is not your turn';
        if (!game.play(a.move)) return 'That move is not allowed';
        d.moves.push(a.move);
      } else if (a.type === 'resign') mine.resign = true;
      else if (a.type === 'draw') mine.draw = this.offered(his, other(this.you), mine) ? his.draw : d.moves.length;
      else if (a.type === 'nodraw') mine.nodraw = his.draw;
      this.changed();
      return '';
    }
  }
  window.Match = Match;
})();
