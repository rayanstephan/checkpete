/* Piece sounds and the coach's voice. The coach is made of recorded phrases (sounds/coach/, made by tools/voice.py). */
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

  // ---- The coach's voice ----
  const clips = new Map(); // name -> promise of {buf, from, len}, or null if it can't be had
  function clip(n) {
    if (!clips.has(n)) clips.set(n, fetch('sounds/coach/' + n + '.mp3?v=2').then(r => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); })
      .then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no))).then(buf => {
        // MP3 adds a little silence at both ends: find where the voice really is
        const d = buf.getChannelData(0); let a = 0, z = d.length - 1;
        while (a < z && Math.abs(d[a]) < 0.004) a++;
        while (z > a && Math.abs(d[z]) < 0.004) z--;
        a = Math.max(0, a - buf.sampleRate * 0.006); z = Math.min(d.length, z + buf.sampleRate * 0.02);
        return { buf, from: a / buf.sampleRate, len: (z - a) / buf.sampleRate };
      }).catch(() => { clips.delete(n); return null; }));
    return clips.get(n);
  }
  let turn = 0, line = Promise.resolve(), playing = [], free = 0;
  const Sound = {
    get on() { return on; }, set on(v) { on = v; if (!v) Sound.hush(); },
    play,
    // sentences: [{c: [clip, clip]}], said after anything he is already saying
    say(sentences) {
      if (!on || !sentences || !sentences.length) return;
      wake(); if (!ctx) return;
      const mine = turn, ready = sentences.map(s => Promise.all(s.c.map(clip)));
      line = line.then(async () => {
        for (const wait of ready) {
          const parts = await wait;
          if (mine !== turn || !on) return;
          if (parts.some(x => !x)) continue; // never say half a sentence
          let at = Math.max(ctx.currentTime + 0.04, free);
          for (const x of parts) {
            const s = ctx.createBufferSource(); s.buffer = x.buf; s.connect(ctx.destination); s.start(at, x.from, x.len);
            playing.push(s); s.onended = () => { playing = playing.filter(y => y !== s); };
            at += x.len + 0.015;
          }
          free = at + 0.26;
        }
      });
    },
    hush() { turn++; for (const s of playing) { try { s.stop(); } catch { /* finished */ } } playing = []; free = 0; }
  };
  window.Sound = Sound;
})();
