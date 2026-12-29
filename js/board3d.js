/* The real-looking board: a wooden Staunton set on a table, lit by a photographed room, with a hand that moves the pieces.
   While anything moves it draws quickly. When the board is still it adds up many frames, each lit from a different point of
   the window and the room, which gives the soft shadows and slight lens blur of a photograph.
   Everything is at life size in metres. White sits at -z, black at +z. Squares are numbered as in engine.js.
   It only draws. The rules and the game live in index.html. */
import * as T from '../lib/three/three.js';

const S = 0.0625, TOP = 0.019, V = T.Vector3;
const spot = q => new V((3.5 - (q & 7)) * S, TOP, (3.5 - (q >> 3)) * S);
const isWhite = p => p < 'a';
// Where the fingers take hold, as a height above the board
const GRIP = { k: 0.083, q: 0.078, b: 0.063, n: 0.056, r: 0.051, p: 0.042 };
// and how thick the piece is there
const GIRTH = { k: 0.024, q: 0.023, b: 0.023, n: 0.02, r: 0.032, p: 0.017 };
const ease = t => t * t * (3 - 2 * t);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// on: {free(yes) when the camera leaves or returns to the normal view, sound(name)}
const NOISE = `
float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

export async function createBoard(box, on) {
  const changed = on.free;
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const canvas = renderer.domElement;

  const from = p => new URL('../models/' + p, import.meta.url).href;
  const gltf = new T.GLTFLoader().setMeshoptDecoder(T.MeshoptDecoder);
  const [set, handFile, room] = await Promise.all([gltf.loadAsync(from('pieces.glb?v=2')), gltf.loadAsync(from('hand.glb')), new T.EXRLoader().loadAsync(from('room.exr'))]);

  const scene = new T.Scene();
  room.mapping = T.EquirectangularReflectionMapping;
  scene.environment = new T.PMREMGenerator(renderer).fromEquirectangular(room).texture;
  scene.background = scene.environment;
  scene.backgroundBlurriness = 0.12;
  scene.backgroundIntensity = 0.75;

  // A window up to the left, and the rest of the room as a second light that only counts when the board is still
  const WINDOW = new V(0.95, 1.15, 0.1), lamp = (c, size) => {
    const l = new T.DirectionalLight(c, 1); l.castShadow = true; l.shadow.mapSize.set(size, size);
    Object.assign(l.shadow.camera, { left: -0.5, right: 0.5, top: 0.5, bottom: -0.5, near: 0.2, far: 3 });
    l.shadow.bias = -0.0003; l.shadow.normalBias = 0.0004; scene.add(l); return l;
  };
  const sun = lamp(0xfff1df, 2048), dome = lamp(0xe9eef6, 1024);
  const LIVE = { sun: 2.7, dome: 0, env: 0.52 }, STILL = { sun: 2.75, dome: 1.75, env: 0.2 };

  // ---- Wood and cloth, worked out in the shader so the grain runs right through each piece ----
  const WOOD = `
float ringsOf(vec3 q, float tight) { // q in metres, grain along y
  q.xz += 0.0022 * vec2(n3(q * vec3(38.0, 7.0, 38.0)), n3(q * vec3(38.0, 7.0, 38.0) + 9.0));
  float d = length(q.xz) * tight + 0.55 * n3(q * vec3(60.0, 9.0, 60.0)), f = fract(d);
  return smoothstep(0.0, 0.72, f) * (1.0 - smoothstep(0.84, 1.0, f));
}
vec3 woodOf(vec3 q, vec3 early, vec3 late, float tight, float pores, out float gloss) {
  float r = ringsOf(q, tight), fibre = n3(q * vec3(2600.0, 45.0, 2600.0)) * 0.6 + n3(q * vec3(900.0, 16.0, 900.0)) * 0.4;
  float pore = smoothstep(0.74, 0.9, n3(q * vec3(1500.0, 55.0, 1500.0) + 4.0)) * pores, cloud = n3(q * vec3(45.0, 14.0, 45.0) + 2.0);
  vec3 c = mix(early, late, r * (0.22 + 0.34 * cloud) + 0.14 + (fibre - 0.5) * 0.34);
  c *= 0.82 + 0.34 * n3(q * vec3(28.0, 5.0, 28.0) + 6.0); c *= 1.0 - 0.45 * pore;
  gloss = 0.05 * fibre + 0.16 * pore + 0.07 * cloud; return c;
}`;
  function woody(mat, body, seed) {
    mat.onBeforeCompile = s => {
      s.uniforms.uSeed = { value: seed || new T.Vector4() };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; varying vec3 vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vN = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; varying vec3 vN; uniform vec4 uSeed; float gGloss;\n' + NOISE + WOOD)
        .replace('#include <color_fragment>', `#include <color_fragment>\n{ vec3 P = vP; vec3 col = vec3(0.5); gGloss = 0.0; ${body} diffuseColor.rgb = col; }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + gGloss, 0.05, 1.0);');
    };
    mat.customProgramCacheKey = () => body;
    return mat;
  }

  // Tablecloth: undyed linen with soft creases
  const cloth = woody(new T.MeshPhysicalMaterial({ roughness: 0.96, sheen: 0.25, sheenRoughness: 0.7, sheenColor: new T.Color(0xcfc6b4), envMapIntensity: 0.8 }), `
    vec2 u = P.xy * 760.0; float warp = n3(vec3(P.x * 160.0, P.y * 9.0, 1.0)), weft = n3(vec3(P.x * 9.0, P.y * 160.0, 7.0));
    float weave = 0.5 + 0.5 * sin(u.x * 3.1416) * sin(u.y * 3.1416), keep = clamp(1.0 - length(fwidth(P.xy)) * 1300.0, 0.0, 1.0);
    float slub = n3(vec3(P.x * 1500.0, P.y * 40.0, 3.0)) * 0.5 + n3(vec3(P.x * 40.0, P.y * 1500.0, 5.0)) * 0.5;
    col = vec3(0.43, 0.395, 0.335) * (0.8 + 0.13 * warp + 0.13 * weft) * mix(1.0, 0.8 + 0.3 * weave, keep) * (0.85 + 0.3 * slub);
    col *= 0.94 + 0.12 * n3(vec3(P.xy * 5.0, 2.0));`);
  const table = new T.Mesh(new T.PlaneGeometry(3.4, 3.4), cloth);
  table.rotation.x = -Math.PI / 2; table.receiveShadow = true;
  scene.add(table);

  // The board: maple and walnut squares, each cut from its own bit of plank, in a walnut frame with mitred corners
  const HALF = 0.29;
  const wood = woody(new T.MeshPhysicalMaterial({ roughness: 0.36, clearcoat: 0.22, clearcoatRoughness: 0.3, envMapIntensity: 1 }), `
    vec2 g = P.xz / 0.0625 + 4.0, id = floor(g), f = fract(g); float gl;
    if (abs(P.x) < 0.25 && abs(P.z) < 0.25 && vN.y > 0.5) {
      float dark = mod(id.x + id.y, 2.0), s = h3(vec3(id, 3.0)), t = h3(vec3(id, 8.0));
      vec3 q = vec3(P.x + s * 0.05 + 0.05, P.z + t * 3.0, 0.02 + t * 0.05);
      col = dark < 0.5 ? woodOf(q, vec3(0.70, 0.50, 0.285), vec3(0.57, 0.365, 0.18), 150.0, 0.25, gl) : woodOf(q * vec3(1.0, 1.0, 1.0), vec3(0.205, 0.105, 0.052), vec3(0.098, 0.046, 0.024), 120.0, 1.0, gl);
      col *= 0.9 + 0.2 * h3(vec3(id, 5.0));
      vec2 e = min(f, 1.0 - f) * 62.5; float line = smoothstep(0.35, 0.06, min(e.x, e.y)); col *= 1.0 - 0.55 * line;
    } else {
      bool side = abs(P.x) > abs(P.z); float k = side ? sign(P.x) : sign(P.z) * 2.0;
      vec3 q = side ? vec3(P.x - 0.3 * k, P.z + k, P.y + 0.03) : vec3(P.z - 0.15 * k, P.x + k, P.y + 0.03);
      col = woodOf(q, vec3(0.17, 0.083, 0.041), vec3(0.082, 0.038, 0.02), 110.0, 1.0, gl);
      col *= 1.0 - 0.5 * smoothstep(0.0005, 0.0001, abs(abs(P.x) - abs(P.z)));
      float m = max(abs(P.x), abs(P.z)); if (vN.y > 0.5) { float inlay = smoothstep(0.0003, 0.0, abs(m - 0.2535) - 0.0011); col = mix(col, vec3(0.62, 0.43, 0.24), inlay); col *= 1.0 - 0.6 * smoothstep(0.0004, 0.0001, abs(m - 0.25)); }
    }
    gGloss = gl;`);
  const slab = new T.Mesh(new T.RoundedBoxGeometry(HALF * 2, TOP, HALF * 2, 5, 0.0035), wood);
  slab.position.y = TOP / 2 + 0.0004; slab.receiveShadow = slab.castShadow = true;
  scene.add(slab);

  // Letters and numbers stamped in the frame, readable from both sides
  {
    const c = document.createElement('canvas'); c.width = c.height = 2048;
    const g = c.getContext('2d'), at = m => m / 0.3 * 1024;
    g.fillStyle = '#c9a873'; g.font = '500 44px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) for (const turn of [0, Math.PI]) {
      const mid = at((i - 3.5) * S) * (turn ? -1 : 1);
      g.save(); g.translate(1024, 1024); g.rotate(turn); g.fillText('abcdefgh'[i], mid, at(0.2715)); g.fillText(String(8 - i), at(-0.2715), mid); g.restore();
    }
    const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
    const m = new T.Mesh(new T.PlaneGeometry(0.6, 0.6), new T.MeshStandardMaterial({ map, transparent: true, opacity: 0.85, roughness: 0.5, depthWrite: false }));
    m.rotation.set(-Math.PI / 2, 0, Math.PI); m.position.y = TOP + 0.0007; m.receiveShadow = true;
    scene.add(m);
  }

  // ---- The set: boxwood and ebonised wood under satin polish ----
  const PIECE = { w: `float gl; vec3 q = vec3(P.x + 0.012 + uSeed.x, P.y + uSeed.y * 3.0, P.z + uSeed.z);
      col = woodOf(q, vec3(0.80, 0.555, 0.285), vec3(0.65, 0.39, 0.165), 330.0, 0.2, gl) * uSeed.w; gGloss = gl;`,
    b: `float gl; vec3 q = vec3(P.x + 0.012 + uSeed.x, P.y + uSeed.y * 3.0, P.z + uSeed.z);
      col = woodOf(q, vec3(0.185, 0.078, 0.042), vec3(0.075, 0.03, 0.019), 300.0, 0.6, gl) * uSeed.w; gGloss = gl;` };
  const kinds = {};
  set.scene.updateMatrixWorld(true);
  for (const n of [...set.scene.children]) n.traverse(o => { if (o.isMesh) kinds[n.name] = o.geometry; });

  // The soft dark ring where a piece meets the board, for while things are moving
  const touch = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    f.addColorStop(0, 'rgba(0,0,0,.8)'); f.addColorStop(0.6, 'rgba(0,0,0,.75)'); f.addColorStop(0.72, 'rgba(0,0,0,.32)'); f.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = f; g.fillRect(0, 0, 128, 128);
    const geo = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat = new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.6 });
    const make = size => { const m = new T.Mesh(geo, mat); m.scale.setScalar(size); m.position.y = 0.0009; m.renderOrder = 1; m.raycast = () => {}; return m; };
    make.mat = mat; return make;
  })();
  const FOOT = { k: 0.066, q: 0.063, b: 0.056, n: 0.056, r: 0.058, p: 0.048 };

  const men = new Map(); // square -> piece on the board
  const crowd = new T.Group(); scene.add(crowd);
  let made = 0;
  function man(p, q) {
    const o = new T.Group(), w = isWhite(p), n = made++, h = k => { const x = Math.sin(n * 91.7 + k * 47.3) * 43758.5; return x - Math.floor(x); };
    // Every piece is its own bit of wood: its own grain, shade and polish
    const mat = woody(new T.MeshPhysicalMaterial({ roughness: (w ? 0.36 : 0.3) + h(5) * 0.07, clearcoat: w ? 0.18 : 0.3, clearcoatRoughness: 0.28 }), PIECE[w ? 'w' : 'b'], new T.Vector4(h(1) * 0.02, h(2), h(3) * 0.03 - 0.015, 0.9 + h(4) * 0.2));
    const m = new T.Mesh(kinds[p.toLowerCase()], mat); m.castShadow = m.receiveShadow = true;
    o.add(m); o.userData = { p };
    o.add(touch(FOOT[p.toLowerCase()]));
    return settle(o, q);
  }
  // Hand-placed pieces are never perfectly square on
  function settle(o, q) {
    const { p } = o.userData, wob = Math.sin(q * 12.9 + p.charCodeAt(0)) * 0.5;
    // Knights stand side-on, so the horse's head shows from either player's seat
    o.rotation.y = (isWhite(p) ? Math.PI : 0) + (/n/i.test(p) ? 1.2 : /b/i.test(p) ? 0.5 : 0) + wob * 0.18;
    o.position.copy(spot(q)).add(new V(Math.sin(q * 7.7) * 0.002, 0, Math.cos(q * 5.1) * 0.002));
    return o;
  }

  // ---- Marks on the squares ----
  const marks = new T.Group(); scene.add(marks);
  const tile = new T.PlaneGeometry(S * 0.97, S * 0.97).rotateX(-Math.PI / 2), dot = new T.CircleGeometry(S * 0.15, 32).rotateX(-Math.PI / 2), ring = new T.RingGeometry(S * 0.4, S * 0.47, 40).rotateX(-Math.PI / 2);
  const paint = (c, o) => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, toneMapped: false });
  const PAINT = { last: paint(0xffc93a, 0.3), sel: paint(0xffd32e, 0.6), chk: paint(0xff3b2e, 0.6), tip: paint(0x35d07f, 0.55), to: paint(0x1fd07a, 0.85), focus: paint(0xffffff, 0.45) };
  function mark(m) {
    marks.clear();
    const add = (g, k, q, y = 0.0008) => { const o = new T.Mesh(g, PAINT[k]); o.position.copy(spot(q)); o.position.y = TOP + 0.0009 + y; marks.add(o); };
    for (const q of m.last || []) add(tile, 'last', q, 0);
    if (m.chk >= 0) add(tile, 'chk', m.chk);
    if (m.sel >= 0) add(tile, 'sel', m.sel);
    for (const q of m.tip || []) add(tile, 'tip', q);
    for (const [q, full] of m.to || []) add(full ? ring : dot, 'to', q, 0.0014);
    if (m.focus >= 0) add(ring, 'focus', m.focus, 0.002);
  }

  // ---- The hand ----
  const hand = makeHand(handFile.scene);
  scene.add(hand.root);
  hand.root.visible = false;

  // ---- Camera ----
  const camera = new T.PerspectiveCamera(30, 1, 0.05, 12);
  const look = new T.OrbitControls(camera, canvas);
  Object.assign(look, { enableDamping: !still(), dampingFactor: 0.09, enablePan: false, minDistance: 0.32, maxDistance: 2.4, minPolarAngle: 0.02, maxPolarAngle: 1.5, rotateSpeed: 0.8 });
  let flipped = false, free = false, glide = null;
  function home() {
    // Steep enough to see every square, low enough to see that the pieces are solid
    const a = 49 * Math.PI / 180, side = flipped ? 1 : -1;
    const dir = new V(0, Math.sin(a), side * Math.cos(a)), goal = new V(0, 0.012, side * -0.006);
    // Back off until the board and the far pieces fit
    const cam = camera.clone(), pts = [];
    for (const x of [-1, 1]) for (const z of [-1, 1]) { pts.push(new V(x * 0.276, 0.018, z * 0.284)); pts.push(new V(x * 0.235, 0.125, z * 0.22)); }
    let near = 0.5, far = 4;
    for (let i = 0; i < 24; i++) {
      const d = (near + far) / 2;
      cam.position.copy(goal).addScaledVector(dir, d); cam.lookAt(goal); cam.updateMatrixWorld();
      if (pts.every(p => { const v = p.clone().project(cam); return Math.abs(v.x) < 0.985 && Math.abs(v.y) < 0.985; })) far = d; else near = d;
    }
    return { at: goal.clone().addScaledVector(dir, far), goal };
  }
  function goHome(slowly) {
    const h = home();
    free = false; changed(false);
    if (slowly && !still()) {
      const a = new T.Vector3().copy(camera.position).sub(look.target), b = h.at.clone().sub(h.goal);
      const sph = v => ({ r: v.length(), p: Math.acos(v.y / v.length()), t: Math.atan2(v.x, v.z) });
      const s = sph(a), e = sph(b); let turn = e.t - s.t;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      glide = { t: 0, s, e, turn, from: look.target.clone(), goal: h.goal };
    } else { glide = null; camera.position.copy(h.at); look.target.copy(h.goal); look.update(); }
    wake();
  }
  let touching = false;
  look.addEventListener('start', () => { glide = null; touching = true; });
  look.addEventListener('end', () => { touching = false; });
  look.addEventListener('change', () => { if (touching && !free) { free = true; changed(true); } wake(); });

  // ---- Moving pieces ----
  let show = null, queue = [], act = null, held = null, idlers = [];
  const place = b => {
    for (const [q, o] of men) if (o.userData.p !== b[q]) { crowd.remove(o); men.delete(q); }
    b.forEach((p, q) => { if (p && !men.has(q)) { const o = man(p, q); men.set(q, o); crowd.add(o); } });
    for (const [q, o] of men) settle(o, q);
  };
  // Work out what the hand has to do: take a captured piece away, move the piece, then the rook when castling
  function plan(n) {
    const m = n.move, side = m.white ? -1 : 1, legs = [], at = m.a, out = [];
    if (m.capAt >= 0 && men.has(m.capAt)) legs.push({ q: m.capAt, to: new V(side * 0.41 * -1, 0.0, side * 0.12), off: true });
    legs.push({ q: at, to: spot(m.z), land: m.z });
    if (m.castle) { const r = m.z > m.a; legs.push({ q: r ? m.a + 3 : m.a - 4, to: spot(r ? m.a + 1 : m.a - 1) }); }
    // Key points for the fingertips: {time, place, grip 0 open to 1 closed}
    let t = 0;
    let width = 0.02;
    const key = (dt, p, grip, extra) => { t += dt; out.push({ t, p, grip, width, ...extra }); };
    const rest = new V(side * -0.12, 0.2, side * 0.62);
    key(0, rest, 0);
    legs.forEach((l, i) => {
      const o = men.get(l.q); if (!o) return;
      const kind = o.userData.p.toLowerCase(), girth = GIRTH[kind], g = GRIP[kind], h = 0.15 + g * 0.35, a = o.position.clone(), b = l.to.clone();
      width = girth;
      const up = (v, y) => new V(v.x, TOP + y, v.z);
      key(i ? 0.24 : 0.42, up(a, g + 0.05), 0);
      key(0.16, up(a, g), 0);
      key(0.1, up(a, g), 1, { take: o });
      const far = Math.hypot(a.x - b.x, a.z - b.z);
      key(0.16 + far * 0.25, up(a.clone().lerp(b, 0.35), Math.max(g, 0.05) + h * 0.62), 1);
      key(0.16 + far * 0.4, up(b, g + 0.035), 1);
      key(0.13, up(b, l.off ? g * 0.6 : g), 1);
      key(0.09, up(b, l.off ? g * 0.6 : g), 0, { drop: o, off: l.off });
      key(0.13, up(b, g + 0.055), 0);
    });
    key(0.4, rest, 0);
    return { keys: out, t: 0, white: m.white, end: t, next: n };
  }
  // grip: 0 open to 1 holding something this wide
  function pose(p, grip, white, girth) {
    hand.root.visible = true;
    const wide = girth + 0.024; hand.set(p, wide + (girth - 0.0006 - wide) * grip, white);
  }
  function stepAct(dt) {
    act.t += dt;
    const k = act.keys; let i = 1;
    while (i < k.length - 1 && k[i].t < act.t) i++;
    for (let j = 0; j <= i; j++) if (k[j].t <= act.t && !k[j].done) {
      k[j].done = true;
      if (k[j].take) { act.piece = k[j].take; act.offset = act.piece.position.clone().sub(k[j].p); on.sound('lift'); }
      if (k[j].drop) { act.piece = null; on.sound(k[j].off ? 'aside' : 'place'); }
    }
    const a = k[i - 1], b = k[i], u = Math.min(1, (act.t - a.t) / Math.max(1e-6, b.t - a.t));
    const p = a.p.clone().lerp(b.p, ease(u));
    pose(p, a.grip + (b.grip - a.grip) * ease(u), act.white, a.width + (b.width - a.width) * ease(u));
    if (act.piece) act.piece.position.copy(p).add(act.offset);
    if (act.t >= act.end) { place(act.next.b); act = null; hand.root.visible = false; run(); }
  }
  function run() {
    if (act) return;
    const n = queue.shift();
    if (!n) { const w = idlers; idlers = []; for (const f of w) f(); wake(); return; }
    if (n.move && !still() && document.visibilityState === 'visible') act = plan(n); else { place(n.b); run(); }
    wake();
  }
  // Finish anything in progress at once
  function snap() {
    const last = queue[queue.length - 1] || (act && act.next);
    act = null; queue = []; hand.root.visible = false;
    if (last) place(last.b);
    const w = idlers; idlers = []; for (const f of w) f();
    wake();
  }

  // ---- Drawing, only when something moves ----
  const half = o => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, ...o });
  const shot = half({ samples: 4 }), one = half({ samples: 0 }), sum = half({ depthBuffer: false });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flatCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false;
  const VS = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const addUp = new T.ShaderMaterial({ uniforms: { a: { value: one.texture }, k: { value: 1 } }, vertexShader: VS, fragmentShader: 'uniform sampler2D a; uniform float k; varying vec2 u; void main() { gl_FragColor = vec4(min(texture2D(a, u).rgb, 24.0), k); }', transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  // Tone curve, darker corners and a little film grain, like a camera
  const develop = new T.ShaderMaterial({ uniforms: { a: { value: shot.texture }, b: { value: sum.texture }, mixed: { value: 0 }, px: { value: new T.Vector2() } }, vertexShader: VS, depthTest: false, depthWrite: false, fragmentShader: `
    uniform sampler2D a, b; uniform float mixed; uniform vec2 px; varying vec2 u;
    float h(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 57.0); }
    void main() {
      vec3 c = mixed <= 0.0 ? texture2D(a, u).rgb : mixed >= 1.0 ? texture2D(b, u).rgb : mix(texture2D(a, u).rgb, texture2D(b, u).rgb, mixed);
      vec2 d = u - 0.5; c *= 1.0 - 0.62 * smoothstep(0.16, 0.62, dot(d, d) * 1.25);
      c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.12); c = pow(c * 1.06, vec3(1.1));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (h(floor(u * px)) - 0.5) * 0.022;
    }` });
  function lightUp(L) { sun.intensity = L.sun; dome.intensity = L.dome; dome.visible = true; scene.environmentIntensity = L.env; touch.mat.opacity = L.dome ? 0.42 : 0.6; }
  function draw(target, cam) { renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(target); renderer.render(scene, cam); }
  function print(mixed) { develop.uniforms.mixed.value = mixed; quad.material = develop; renderer.setRenderTarget(null); renderer.render(quad, flatCam); }
  function live() { lightUp(LIVE); sun.position.copy(WINDOW); draw(shot, camera); print(0); }
  // Even spread of points, for lights and lens
  const halton = (i, b) => { let f = 1, r = 0; for (i++; i; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
  const jig = new T.PerspectiveCamera(), side = new V(), upw = new V(), W0 = WINDOW.clone().normalize(), W1 = new V(0, 1, 0).cross(W0).normalize(), W2 = W0.clone().cross(W1);
  function sample(n) {
    lightUp(STILL);
    sun.position.copy(WINDOW).addScaledVector(W1, (halton(n, 2) - 0.5) * 0.62).addScaledVector(W2, (halton(n, 3) - 0.5) * 0.5);
    const t = 6.2832 * halton(n, 5), z = Math.sqrt(1 - halton(n, 7) * 0.94), r = Math.sqrt(1 - z * z);
    dome.position.set(r * Math.cos(t), z, r * Math.sin(t)).multiplyScalar(1.4);
    // Move the lens about a point on the board: that point stays sharp, the rest softens with distance
    jig.copy(camera); const w = one.width, h = one.height, dist = camera.position.distanceTo(look.target);
    side.setFromMatrixColumn(camera.matrixWorld, 0); upw.setFromMatrixColumn(camera.matrixWorld, 1);
    const la = 6.2832 * halton(n, 11), lr = Math.sqrt(halton(n, 13)) * Math.min(0.0032, dist * 0.0036);
    jig.position.addScaledVector(side, Math.cos(la) * lr).addScaledVector(upw, Math.sin(la) * lr); jig.up.copy(upw); jig.lookAt(look.target);
    jig.setViewOffset(w, h, halton(n, 2) - 0.5, halton(n, 3) - 0.5, w, h); jig.updateMatrixWorld();
    draw(one, jig);
    addUp.uniforms.k.value = 1 / (n + 1); quad.material = addUp; renderer.autoClear = false; renderer.setRenderTarget(sum); renderer.render(quad, flatCam); renderer.autoClear = true;
  }
  let count = 0, SAMPLES = 72, asleep = false;
  // Watch how long frames take and settle on what this device can manage
  const pace = { live: [], still: [] };
  function measure(kind, ms) {
    const a = pace[kind]; if (!a || ms > 1500) return;
    a.push(ms); if (a.length < (kind === 'live' ? 14 : 5)) return;
    const mid = a.sort((x, y) => x - y)[a.length >> 1]; pace[kind] = null;
    if (kind === 'still') { if (mid > 130) { SAMPLES = 0; wake(); } else if (mid > 45) SAMPLES = 32; }
    else if (mid > 48 && renderer.getPixelRatio() > 1) { renderer.setPixelRatio(1); sun.shadow.mapSize.set(1024, 1024); sun.shadow.map?.dispose(); sun.shadow.map = null; wasW = 0; size(); }
  }

  let awake = false, before = 0, wasW = 0, wasH = 0;
  function wake() { count = 0; if (!awake) { awake = true; before = 0; requestAnimationFrame(frame); } }
  function frame(now) {
    awake = false;
    if (asleep) return;
    if (before) measure(count > 1 ? 'still' : count === 0 ? 'live' : '', now - before);
    const dt = before ? Math.min(0.05, (now - before) / 1000) : 0.016;
    let more = false;
    if (glide) {
      glide.t = Math.min(1, glide.t + dt / 0.7);
      const u = ease(glide.t), { s, e, turn } = glide, r = s.r + (e.r - s.r) * u, p = s.p + (e.p - s.p) * u, t = s.t + turn * u;
      look.target.lerpVectors(glide.from, glide.goal, u);
      camera.position.set(Math.sin(p) * Math.sin(t) * r, Math.cos(p) * r, Math.sin(p) * Math.cos(t) * r).add(look.target);
      camera.lookAt(look.target);
      if (glide.t >= 1) glide = null;
      more = true;
    } else more = look.update();
    if (act) { stepAct(dt); more = true; }
    if (more || held || count === 0) { live(); count = more || held ? 0 : 1; }
    if (!more && !held && count > 0 && count <= SAMPLES) {
      sample(count - 1); print(ease(Math.min(1, count / 28)));
      count++;
    }
    if ((more || (count > 0 && count <= SAMPLES)) && !awake) { awake = true; requestAnimationFrame(frame); }
    before = awake ? now : 0;
  }

  // ---- Fingers and mice ----
  const ray = new T.Raycaster(), flat = new T.Plane(new V(0, 1, 0), 0);
  const aim = (x, y) => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2), camera); };
  const onPlane = h => { flat.constant = -h; return ray.ray.intersectPlane(flat, new V()); };
  const squareAt = p => { if (!p) return -1; const f = Math.floor(4 - p.x / S), r = Math.floor(4 - p.z / S); return f < 0 || r < 0 || f > 7 || r > 7 ? -1 : r * 8 + f; };

  const view = {
    canvas,
    // The square under a point, and the square of the piece under it (pieces lean over the squares behind them)
    pick(x, y) {
      aim(x, y);
      const hit = ray.intersectObjects(crowd.children, true)[0];
      let piece = -1;
      if (hit) { let o = hit.object; while (o.parent !== crowd) o = o.parent; for (const [q, m] of men) if (m === o) piece = q; }
      return { piece, square: squareAt(onPlane(TOP)) };
    },
    // b: 64 squares; move: {a, z, capAt, castle, white} if this is the next move of the game shown before
    sync(b, move, marked) {
      const same = show && b.join() === show;
      show = b.join();
      mark(marked);
      if (!same) { queue.push({ b: b.slice(), move }); run(); } else if (!act && !queue.length && !held) place(b);
      wake();
    },
    turn(f, slowly) { if (f === flipped && !slowly) return; flipped = f; goHome(slowly); },
    rest(on) { if (on) snap(); asleep = on; if (!on) wake(); },
    normal() { goHome(true); },
    idle: () => (act || queue.length ? new Promise(r => idlers.push(r)) : Promise.resolve()),
    snap, mark(m) { mark(m); wake(); },
    // Dragging: the player's own hand carries the piece
    lift(q) { snap(); const o = men.get(q); if (!o) return false; held = { o, q, g: GRIP[o.userData.p.toLowerCase()], girth: GIRTH[o.userData.p.toLowerCase()], white: isWhite(o.userData.p) }; look.enabled = false; on.sound('lift'); return true; },
    drag(x, y) {
      if (!held) return -1;
      aim(x, y);
      const p = onPlane(TOP + 0.03); if (!p) return -1;
      p.x = Math.max(-0.36, Math.min(0.36, p.x)); p.z = Math.max(-0.36, Math.min(0.36, p.z));
      held.o.position.set(p.x, TOP + 0.03, p.z);
      pose(new V(p.x, TOP + 0.03 + held.g, p.z), 1, held.white, held.girth);
      wake();
      return squareAt(p);
    },
    drop(q) { // q: where it was put down, or -1 to put it back
      if (!held) return;
      const h = held; held = null; look.enabled = true; hand.root.visible = false;
      settle(h.o, q < 0 ? h.q : q); on.sound(q >= 0 && men.has(q) && q !== h.q ? 'knock' : 'place');
      if (q >= 0 && q !== h.q) { men.delete(h.q); const was = men.get(q); if (was) crowd.remove(was); men.set(q, h.o); }
      wake();
    },
    hold(on) { look.enabled = !on; },
    _debug: { at(q, h = 0) { const v = spot(q).add(new V(0, h, 0)).project(camera), r = canvas.getBoundingClientRect(); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }, camera, hand, pose, wake, look, scene, step: t => { if (act) { act.t = t; stepAct(0); }  }, get act() { return act; }, spot, GRIP, GIRTH, render: live, still(n = 72) { camera.updateMatrixWorld(); live(); const gl = renderer.getContext(), px = new Uint8Array(4); for (let i = 0; i < n; i++) { sample(i); renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } print(1); count = 1e6; } }
  };

  canvas.board = view; // for tests
  box.append(canvas);
  function size() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h || (w === wasW && h === wasH)) return;
    wasW = w; wasH = h;
    renderer.setSize(w, h, false); const b = renderer.getDrawingBufferSize(new T.Vector2()); for (const t of [shot, one, sum]) t.setSize(b.x, b.y); develop.uniforms.px.value.copy(b); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (!free) goHome(false); else wake();
  }
  new ResizeObserver(size).observe(box);
  canvas.addEventListener('webglcontextrestored', wake);
  size();
  return view;
}

// Fine surface texture worked out in the shader from the point on the model: height is GLSL giving a height in metres for P
function grain(mat, height, skin) {
  mat.customProgramCacheKey = () => height;
  mat.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vP;
${NOISE}
float bumpAt(vec3 P) { return ${height}; }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition); float h = bumpAt(vP), hx = bumpAt(vP + dFdx(vP)) - h, hy = bumpAt(vP + dFdy(vP)) - h;
  float fine = clamp(1.0 - length(dFdx(vP)) * 900.0, 0.0, 1.0); // fade out when too small to see
  vec3 a = cross(dy, normal), b = cross(normal, dx); float det = dot(dx, a);
  normal = normalize(abs(det) * normal - fine * sign(det) * (hx * a + hy * b)); }`);
    if (skin) s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
void RE_Direct_Skin(const in IncidentLight L, const in vec3 pos, const in vec3 nrm, const in vec3 view, const in vec3 coat, const in PhysicalMaterial m, inout ReflectedLight o) {
  RE_Direct_Physical(L, pos, nrm, view, coat, m, o);
  float d = dot(nrm, L.direction); vec3 w = vec3(0.42, 0.16, 0.09); // red travels furthest under the skin
  vec3 wrap = max(vec3(0.0), (d + w) / ((1.0 + w) * (1.0 + w))) - max(0.0, d) * vec3(0.86, 0.95, 0.97);
  o.directDiffuse += L.color * wrap * BRDF_Lambert(m.diffuseColor);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Skin`);
  };
  return mat;
}

/* The hand: an open hand model whose joints are bent into a three-finger pinch, with skin colour and a sleeve.
   The model's joints are a flat list, so the finger chains are rebuilt here. */
function makeHand(model) {
  const root = new T.Group(), inner = new T.Group();
  root.add(inner); inner.add(model);
  let mesh; model.traverse(o => { if (o.isSkinnedMesh) mesh = o; });
  model.updateMatrixWorld(true);
  const bones = Object.fromEntries(mesh.skeleton.bones.map(b => [b.name, b]));
  const restAt = {}; for (const [n, b] of Object.entries(bones)) restAt[n] = b.matrixWorld.clone();
  const chains = {};
  for (const f of ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']) {
    chains[f] = (f === 'thumb' ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip'] : ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']).map(x => f + '-' + x);
  }
  // Skin: redder at the knuckles and fingertips, paler on the back of the hand
  const g = mesh.geometry = mesh.geometry.clone(), pos = g.attributes.position, col = new Float32Array(pos.count * 3), v = new V(), c = new T.Color();
  const near = (names, r) => { let m = 9; for (const n of names) m = Math.min(m, v.distanceTo(new V().setFromMatrixPosition(restAt[n]))); return Math.max(0, 1 - m / r); };
  const joints = Object.keys(restAt).filter(n => /proximal|intermediate|phalanx-distal/.test(n)), tips = Object.keys(restAt).filter(n => /tip/.test(n));
  const nails = tips.map(n => ({ inv: restAt[n].clone().invert(), w: /thumb/.test(n) ? 0.0076 : /pinky/.test(n) ? 0.0049 : 0.006, l: /thumb/.test(n) ? 0.0135 : 0.0115 })), lv = new V();
  const soft = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const at = n => new V().setFromMatrixPosition(restAt[n]), bell = (x, w) => Math.exp(-(x * x) / (w * w));
  const joint = joints.map(n => ({ inv: restAt[n].clone().invert(), big: /finger-phalanx-proximal/.test(n), mid: /intermediate|thumb-phalanx-distal/.test(n) }));
  const cords = ['index', 'middle', 'ring', 'pinky'].map(f => [at('wrist').lerp(at(f + '-finger-metacarpal'), 0.75), at(f + '-finger-phalanx-proximal')]);
  const veins = [[0, 1, 0.35], [1, 2, 0.6], [2, 3, 0.45]].map(([i, j, k]) => [cords[i][0].clone().lerp(cords[j][0], k), cords[i][1].clone().lerp(cords[j][1], 0.5).lerp(cords[j][0], 0.18)]);
  const wristInv = restAt.wrist.clone().invert(), nrm = g.attributes.normal, nv = new V(), seg = new V(), unbind = mesh.bindMatrixInverse;
  const along = ([a, b], bendy) => { // distance from the line, and how far along
    seg.copy(b).sub(a); const L = seg.length(), t = lv.copy(v).sub(a).dot(seg) / (L * L);
    lv.copy(v).sub(a).addScaledVector(seg, -Math.max(0, Math.min(1, t)));
    return [Math.abs(lv.length() * 1) + (bendy ? Math.sin(t * 9) * 0.0012 : 0), t];
  };
  const up = new V(0, 1, 0).transformDirection(restAt.wrist);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
    nv.fromBufferAttribute(nrm, i).transformDirection(mesh.bindMatrix);
    const back = soft(0.25, 0.75, nv.dot(up));
    let red = Math.min(1, near(joints, 0.013) * 0.42 + near(tips, 0.018) * 0.65), dark = 0, blue = 0, lift = 0;
    // Tendons and veins on the back of the hand
    if (back > 0) {
      for (const c2 of cords) { const [, t] = along(c2), side = lv.addScaledVector(up, -lv.dot(up)).length(); if (t > 0 && t < 1.05) lift += back * 0.0008 * bell(side, 0.0036) * soft(0.05, 0.5, t); }
      for (const c2 of veins) { const [, t] = along(c2), side = Math.abs(lv.addScaledVector(up, -lv.dot(up)).length() + Math.sin(t * 8) * 0.0015 - 0.0015); if (t > 0 && t < 1) { const k = back * bell(side, 0.0021) * soft(0, 0.2, t) * (1 - soft(0.8, 1, t)); blue = Math.max(blue, k); lift += 0.00022 * k; } }
    }
    // Knuckles: bone under the skin and the creases across it
    for (const j of joint) {
      lv.copy(v).applyMatrix4(j.inv);
      const l = lv.length(); if (l > 0.02) continue;
      const onTop = soft(0.001, 0.006, lv.y);
      if (j.big) lift += onTop * 0.0016 * bell(Math.hypot(lv.x, lv.z), 0.0062);
      else {
        lift += onTop * 0.0005 * bell(lv.z, 0.005);
        for (const z of j.mid ? [-0.0026, 0, 0.0028] : [-0.001, 0.0014]) { const k = onTop * bell(lv.z - z + Math.sin(lv.x * 900) * 0.0004, 0.00075) * (1 - soft(0.004, 0.0085, Math.abs(lv.x))); dark = Math.max(dark, k * 0.75); lift -= k * 0.00045; }
        const under = soft(0.002, 0.006, -lv.y), k = under * bell(lv.z, 0.0009); dark = Math.max(dark, k * 0.8); lift -= k * 0.0006;
      }
    }
    const mott = Math.sin(v.x * 420 + Math.sin(v.z * 300) * 2) * Math.sin(v.y * 390) * 0.016 + Math.sin(v.x * 95 + v.y * 70) * 0.02 + Math.sin(v.z * 170 + v.x * 60) * 0.014;
    let nail = 0, moon = 0, rim = 0;
    for (const t of nails) {
      lv.copy(v).applyMatrix4(t.inv);
      const x = lv.x / t.w, z = (lv.z - t.l * 0.42) / (t.l * 0.62), k = Math.pow(Math.abs(x), 2.6) + Math.pow(Math.abs(z), 3.2);
      if (lv.y > 0.0012 && k < 1.9) { nail = Math.max(nail, 1 - soft(0.82, 1.0, k)); rim = Math.max(rim, bell(k - 1.12, 0.2)); moon = Math.max(moon, (1 - soft(0.82, 1, k)) * (1 - soft(-0.9, -0.72, z))); lift += 0.00035 * (1 - soft(0.7, 1, k)) - 0.0003 * bell(k - 1.12, 0.2); }
    }
    dark = Math.max(dark, rim * 0.6);
    let R = 0.78 + mott, G = 0.6 + mott - red * 0.085, B = 0.505 + mott - red * 0.08;
    R -= dark * 0.14 + blue * 0.02; G -= dark * 0.15 + blue * 0.004; B -= dark * 0.13 - blue * 0.004;
    c.setRGB(R + (0.88 - R) * nail, G + (0.69 + moon * 0.2 - G) * nail, B + (0.63 + moon * 0.2 - B) * nail, T.SRGBColorSpace);
    c.toArray(col, i * 3);
    if (lift) { v.addScaledVector(nv, lift).applyMatrix4(unbind); pos.setXYZ(i, v.x, v.y, v.z); }
  }
  g.deleteAttribute('normal'); g.computeVertexNormals();
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  mesh.material = grain(new T.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, sheen: 0.18, sheenColor: new T.Color(0xe08a70), sheenRoughness: 0.5, envMapIntensity: 0.9 }),
    '0.00004 * n3(P * 900.0) + 0.00006 * n3(P * vec3(2100.0, 700.0, 2100.0)) + 0.00012 * n3(P * 160.0)', true);
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;

  const parentInv = new T.Matrix4(), rot = new T.Matrix4(), e = new T.Euler();
  mesh.skeleton.bones.forEach(b => { b.matrixAutoUpdate = false; });
  const upInv = {}; for (const [n, b] of Object.entries(bones)) upInv[n] = b.parent.matrixWorld.clone().invert();
  // Joint angles in radians for three gaps between thumb and fingers, solved so that the pads face each other across the piece
  const POSES = [ // [gap in metres, thumb x3, index x3, middle x3]
    [0.0195, -0.481, -0.169, -0.029, -0.691, -0.744, -0.369, -0.85, -0.796, -0.312],
    [0.031, -0.403, -0.173, -0.091, -0.59, -0.6, -0.35, -0.7, -0.76, -0.312],
    [0.055, -0.12, -0.208, -0.241, -0.458, -0.391, -0.36, -0.475, -0.768, -0.355]];
  // [bend, turn, twist] at each joint; the ring and little fingers follow the middle one, a little looser
  const BEND = { thumb: [[0, 0.161, 0.013], [0], [0]], 'index-finger': [[0], [0, 0.001], [0], [0]], 'middle-finger': [[0], [0, 0.076], [0], [0]], 'ring-finger': [[0], [0, -0.06], [0], [0]], 'pinky-finger': [[0], [0, -0.2], [0], [0]] };
  function openTo(gap) {
    const i = gap > POSES[1][0] ? 1 : 0, A = POSES[i], B = POSES[i + 1], t = (gap - A[0]) / (B[0] - A[0]), v = k => A[k] + (B[k] - A[k]) * t;
    for (let j = 0; j < 3; j++) { BEND.thumb[j][0] = v(1 + j); BEND['index-finger'][j + 1][0] = v(4 + j); BEND['middle-finger'][j + 1][0] = v(7 + j); }
    BEND['ring-finger'][1][0] = v(7) * 0.86; BEND['ring-finger'][2][0] = v(8) * 1.12; BEND['ring-finger'][3][0] = -0.36;
    BEND['pinky-finger'][1][0] = v(7) * 0.66; BEND['pinky-finger'][2][0] = v(8) * 1.02; BEND['pinky-finger'][3][0] = -0.32;
  }
  const tipAt = {}, padAt = {}, padOut = {}; // fingertips, the soft pads under them, and which way the pads face
  function bend(gap) {
    openTo(gap);
    for (const [f, names] of Object.entries(chains)) {
      let world = null;
      names.forEach((n, i) => {
        const local = i ? parentInv.copy(restAt[names[i - 1]]).invert().multiply(restAt[n]) : null;
        const w = i ? world.clone().multiply(local) : restAt[n].clone(), b = BEND[f][i];
        if (b) w.multiply(rot.makeRotationFromEuler(e.set(b[0], b[1] || 0, b[2] || 0)));
        world = w;
        bones[n].matrix.copy(upInv[n]).multiply(w);
        if (i === names.length - 1) { const t = f === 'thumb' ? 0.0085 : 0.0068; tipAt[f] = new V().setFromMatrixPosition(w); padAt[f] = new V(0, -t, 0.009).applyMatrix4(w); padOut[f] = new V(0, -1, -0.35).transformDirection(w); }
      });
    }
  }
  // Sleeve: a knitted cuff and forearm running back from the wrist
  const wrist = new V().setFromMatrixPosition(restAt.wrist), palm = new V().setFromMatrixPosition(restAt['middle-finger-metacarpal']), back = wrist.clone().sub(palm).normalize();
  const prof = [[0.0285, 0.012], [0.0292, 0.002], [0.0305, -0.0008], [0.032, 0.0008], [0.0326, 0.004], [0.0322, 0.012], [0.0318, 0.022], [0.0326, 0.0245], [0.034, 0.03]];
  for (let y = 0.034; y < 0.56; y += 0.0055) prof.push([0.0345 + y * 0.042, y]);
  const sg = new T.LatheGeometry(prof.map(p => new T.Vector2(p[0], p[1])), 72), sp = sg.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const y = sp.getY(i), a = Math.atan2(sp.getZ(i), sp.getX(i)), k = Math.max(0, Math.min(1, (y - 0.024) / 0.02));
    // Loose cloth bunches up behind the cuff and runs in slanting folds up the arm
    const bunch = Math.exp(-Math.pow((y - 0.05) / 0.045, 2)), wave = y * 150 + Math.sin(a * 2 + 1) * 1.6 + Math.sin(a * 3 + y * 30) * 0.9;
    const f = 1 + k * (Math.pow(Math.abs(Math.sin(wave * 0.5)), 1.6) * (0.075 + 0.12 * bunch) + Math.sin(a * 3 + y * 46) * 0.035 + Math.sin(a * 5 - y * 75 + 2) * 0.022) + (1 - k) * Math.sin(a * 40) * 0.008;
    const thin = 1 - 0.13 * k; sp.setXYZ(i, sp.getX(i) * f * thin, y, sp.getZ(i) * f * 0.86 * thin);
  }
  sg.computeVertexNormals();
  const sleeve = new T.Mesh(sg, grain(new T.MeshPhysicalMaterial({ color: 0x18213a, roughness: 1, sheen: 0.35, sheenColor: new T.Color(0x3d4a72), sheenRoughness: 0.8, side: T.DoubleSide, envMapIntensity: 0.6 }),
    '0.0009 * abs(sin(P.y * 1100.0 + 1.2 * sin(atan(P.z, P.x) * 60.0))) * (0.6 + 0.4 * abs(sin(atan(P.z, P.x) * 60.0))) + 0.0016 * n3(P * 110.0)'));
  sleeve.castShadow = sleeve.receiveShadow = true; sleeve.frustumCulled = false;
  sleeve.position.copy(wrist).addScaledVector(back, 0.002);
  sleeve.quaternion.setFromUnitVectors(new V(0, 1, 0), back);
  inner.add(sleeve);

  // Turn the hand so its fingers point forward and down with the back of the hand on top
  const ahead = new V().setFromMatrixPosition(restAt['middle-finger-phalanx-proximal']).sub(wrist).normalize();
  const top = new V(0, 1, 0).transformDirection(restAt.wrist); top.addScaledVector(ahead, -top.dot(ahead)).normalize();
  const own = new T.Matrix4().makeBasis(new V().crossVectors(top, ahead), top, ahead).invert();
  const DIP = 0.5, SWING = 0.5, ROLL = 0.34; // radians: fingers down, arm out to the player's right, thumb side up
  const toward = new V(Math.sin(SWING) * Math.cos(DIP), -Math.sin(DIP), Math.cos(SWING) * Math.cos(DIP));
  const over = new V(0, 1, 0).addScaledVector(toward, -toward.y).normalize().applyAxisAngle(toward, ROLL);
  const hold = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new V().crossVectors(over, toward), over, toward).multiply(own));
  return {
    root, inner, bones, bend, tipAt, padAt, padOut, BEND,
    // Put the pinch point at p. White's hand comes from -z, black's from +z.
    set(p, gap, white) {
      bend(gap);
      const pinch = padAt['index-finger'].clone().lerp(padAt['middle-finger'], 0.4).lerp(padAt.thumb, 0.5);
      inner.position.copy(pinch).negate();
      root.position.copy(p);
      root.quaternion.setFromEuler(new T.Euler(0, white ? 0 : Math.PI, 0)).multiply(hold);
    }
  };
}
