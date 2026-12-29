/* Piece sounds and the coach's speaking voice. */
(function () {
  'use strict';
  const FILES = { place: ['place1', 'place2', 'place3', 'place4'], lift: ['lift1', 'lift2'], knock: ['knock'] };
  let ctx = null, on = true; const ready = {};
  // Browsers only allow sound after a tap
  function wake() {
    if (!ctx) {
      const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      ctx = new A();
      for (const f of Object.values(FILES).flat()) {
        fetch('sounds/' + f + '.mp3').then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no))).then(b => { ready[f] = b; }).catch(() => {});
      }
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake, true);
  function play(name) {
    const soft = name === 'aside', set = FILES[soft ? 'place' : name], buf = ready[set[Math.random() * set.length | 0]];
    if (!on || !ctx || !buf) return;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf; s.playbackRate.value = 0.94 + Math.random() * 0.12; g.gain.value = (soft ? 0.35 : 0.8) * (0.85 + Math.random() * 0.15);
    s.connect(g).connect(ctx.destination); s.start();
  }

  // ---- Voice ----
  const talk = window.speechSynthesis, PIECE = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
  const sq = s => s[0].toUpperCase() + ' ' + s[1];
  // Chess notation the way a person says it
  const aloud = t => t
    .replace(/O-O-O[+#]?/g, 'castle queenside').replace(/O-O[+#]?/g, 'castle kingside')
    .replace(/\b([KQRBN])([a-h]?[1-8]?)(x?)([a-h][1-8])[+#]?/g, (m, p, f, x, z) => PIECE[p] + (x ? ' takes ' : ' to ') + sq(z))
    .replace(/\b[a-h]x([a-h][1-8])(?:=([QRBN]))?[+#]?/g, (m, z, q) => 'pawn takes ' + sq(z) + (q ? ' and becomes a ' + PIECE[q] : ''))
    .replace(/\b([a-h][1-8])=([QRBN])[+#]?/g, (m, z, q) => 'pawn to ' + sq(z) + ' and becomes a ' + PIECE[q])
    .replace(/(played |Play |Now |move\. |mistake\. |^)([a-h][1-8])\b[+#]?/g, (m, a, z) => a + 'pawn to ' + sq(z))
    .replace(/\b([a-h][1-8])\b/g, (m, z) => sq(z));
  function voice() {
    const v = (talk?.getVoices() || []).filter(x => /^en/i.test(x.lang));
    const mark = x => (/natural|neural|enhanced|premium|siri/i.test(x.name) ? 8 : 0) + (/male\b/i.test(x.name) && !/female/i.test(x.name) ? 4 : 0) + (/\b(Lee|Daniel|Gordon|Arthur|William|Ryan|Oliver|Aaron|Guy)\b/i.test(x.name) ? 5 : 0) + (/en.AU/i.test(x.lang) ? 3 : /en.GB/i.test(x.lang) ? 2 : 0) - (/compact|espeak|eloquence|Albert|Zarvox|Bells|Whisper/i.test(x.name + x.voiceURI) ? 9 : 0);
    return v.sort((a, b) => mark(b) - mark(a))[0];
  }
  talk?.getVoices();
  const Sound = {
    get on() { return on; }, set on(v) { on = v; if (!v) Sound.hush(); },
    play, aloud,
    say(text) { // adds to what he is already saying
      if (!on || !talk || !text) return;
      const u = new SpeechSynthesisUtterance(aloud(text)), v = voice();
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-AU';
      u.rate = 0.98; u.pitch = 0.95;
      talk.speak(u);
    },
    hush() { talk?.cancel(); }
  };
  window.Sound = Sound;
})();
