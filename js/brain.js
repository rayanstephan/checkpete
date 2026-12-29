/* The computer player and the coach's analysis.
   1320 and up: Stockfish, held to a rating with its own UCI_Elo setting.
   Below 1320 (Stockfish's lowest setting): our engine with mistakes added. test/ratings.md says how those were measured. */
(function () {
  'use strict';
  const MIN = 400, MAX = 2800;
  const noiseFor = // [measured rating, noise]
    [[1255, 0], [1140, 60], [965, 120], [830, 200], [660, 320], [470, 500], [250, 800]];
  function settings(elo) {
    let i = 0;
    while (i < noiseFor.length - 2 && elo < noiseFor[i + 1][0]) i++;
    const [r1, n1] = noiseFor[i], [r2, n2] = noiseFor[i + 1] || noiseFor[i];
    const t = r1 === r2 ? 0 : (r1 - elo) / (r1 - r2);
    return { depth: 1, ms: 400, noise: Math.max(0, Math.round(n1 + (n2 - n1) * t)) };
  }

  // ---- Stockfish in a worker, one question at a time ----
  let fish = null, dead = false, queue = [], job = null;
  function start() {
    if (fish || dead) return;
    try { fish = new Worker('lib/stockfish/stockfish-19-lite-single.js'); } catch { return fail(); }
    fish.onerror = fail;
    fish.onmessage = e => { for (const l of String(e.data).split('\n')) hear(l); };
    fish.postMessage('uci');
  }
  function fail() {
    dead = true; try { fish?.terminate(); } catch { /* gone */ }
    fish = null;
    const all = [job, ...queue].filter(Boolean); job = null; queue = [];
    for (const j of all) j.done(null);
  }
  function hear(l) {
    if (!job) return;
    if (l.startsWith('info') && l.includes(' pv ')) {
      const s = l.match(/score (cp|mate) (-?\d+)/);
      if (s) {
        job.mate = s[1] === 'mate' ? +s[2] : 0;
        job.cp = s[1] === 'cp' ? +s[2] : +s[2] > 0 ? 10000 : -10000;
        job.pv = l.split(' pv ')[1].trim().split(' ');
      }
    } else if (l.startsWith('bestmove')) {
      const j = job; job = null;
      clearTimeout(j.timer);
      j.done({ best: l.split(' ')[1], cp: j.cp || 0, mate: j.mate || 0, pv: j.pv || [] });
      next();
    }
  }
  function next() {
    if (job || !queue.length || !fish) return;
    job = queue.shift();
    fish.postMessage('setoption name UCI_LimitStrength value ' + !!job.elo);
    if (job.elo) fish.postMessage('setoption name UCI_Elo value ' + job.elo);
    fish.postMessage('position ' + (typeof job.moves === 'string' ? 'fen ' + job.moves : 'startpos' + (job.moves.length ? ' moves ' + job.moves.join(' ') : '')));
    fish.postMessage('go ' + job.go);
    job.timer = setTimeout(fail, 30000); // includes the first download
  }
  const ask = (moves, go, elo) => new Promise(done => {
    if (dead) return done(null);
    start();
    if (!fish) return done(null);
    queue.push({ moves, go, elo, done }); next();
  });
  // Forget questions about a position that is no longer on the board
  function drop() { for (const j of queue.splice(0)) j.done(null); if (job && fish) fish.postMessage('stop'); }

  // ---- Our own engine in a worker ----
  let own = null, asked = 0;
  function think(moves, how) {
    return new Promise(done => {
      const here = () => setTimeout(() => done(window.ChessEngine.think(moves, how)), 20);
      try { own = own || new Worker('js/engine.js'); } catch { return here(); }
      const id = ++asked;
      own.onerror = () => { own = null; here(); };
      own.addEventListener('message', function on(e) { if (e.data.id === id) { this.removeEventListener('message', on); done(e.data.move); } });
      own.postMessage({ id, moves, how });
    });
  }

  async function move(moves, elo) {
    if (elo >= 1320) {
      const r = await ask(moves, 'movetime ' + (elo < 2000 ? 400 : 900), elo);
      if (r) return r.best;
      if (!dead) return null; // dropped
      return think(moves, { depth: 20, ms: 1000, noise: 0 }); // Stockfish could not load
    }
    return think(moves, settings(elo));
  }
  window.Brain = { MIN, MAX, settings, move, drop, study: moves => ask(moves, 'depth 14 movetime 700'), glance: fen => ask(fen, 'depth 12 movetime 400'), get working() { return !dead; } };
})();
