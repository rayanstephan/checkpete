// Makes models/pieces.glb: a Staunton set turned on a lathe from the outlines below, in millimetres.
// Needs: npm i three three-bvh-csg three-mesh-bvh @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
// The knight's head is from "A Beautiful Game" (see CREDITS.md): pass that model's .gltf file as the first argument.
import * as T from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { quantize, reorder, getBounds } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
await MeshoptEncoder.ready;

// Outline: pen moves in radius and height. l = line, q = curve through a control point.
class Pen {
  constructor() { this.p = [[0, 0]]; }
  l(r, y) { const [a, b] = this.p.at(-1), n = Math.max(1, Math.ceil(Math.hypot(r - a, y - b) / 2.5)); for (let i = 1; i <= n; i++) this.p.push([a + (r - a) * i / n, b + (y - b) * i / n]); return this; }
  q(cr, cy, r, y, n = 9) { const [a, b] = this.p.at(-1); for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; this.p.push([u * u * a + 2 * u * t * cr + t * t * r, u * u * b + 2 * u * t * cy + t * t * y]); } return this; }
  // A turned ring with a rounded edge
  ring(r, h, out) { const [, y] = this.p.at(-1), e = Math.min(h * 0.5, 1.5); return this.l(r - e, y + 0.05).q(r, y + 0.05, r, y + e, 6).l(r, y + h - e).q(r, y + h, r - e, y + h, 6).l(out, y + h + 0.15); }
  ball(r, cy, from) { const a0 = Math.asin(Math.min(1, from / r)); for (let i = 1; i <= 30; i++) { const a = Math.PI - a0 - (Math.PI - a0) * i / 30; this.p.push([Math.max(0, r * Math.sin(a)), cy + r * Math.cos(a)]); } return this; }
  // Weighted foot and sweeping stem shared by the whole set
  foot(b, neck, top) {
    return this.l(b - 1, 0).q(b, 0, b, 1.1, 5).l(b, 3.6).q(b, 5, b - 1.4, 5.1, 6).l(b - 1.9, 5.3).q(b - 0.9, 7.6, b * 0.8, 10.2, 10).q(b * 0.72, 11.4, b * 0.69, 11.5, 5).l(b * 0.66, 11.9).l(b * 0.66, 12.7)
      .q(b * 0.40, 15.5, b * 0.345 + (neck - b * 0.3) * 0.5, top * 0.52, 16).q(neck * 0.98, top * 0.78, neck * 1.05, top, 14);
  }
  geo(seg = 72) { const g = new T.LatheGeometry(this.p.map(([r, y]) => new T.Vector2(r, y)), seg); g.deleteAttribute('uv'); return g; }
}
const join = gs => { // one geometry, keeping each part's own normals
  const P = [], N = [], I = []; let o = 0;
  for (const g0 of gs) { const g = g0.index ? g0 : mergeVertices(g0); P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); for (const i of g.index.array) I.push(i + o); o += g.attributes.position.count; }
  return { P, N, I };
};
const cut = (g, cutters) => {
  const ev = new Evaluator(); ev.attributes = ['position', 'normal']; ev.useGroups = false;
  let a = new Brush(g); a.updateMatrixWorld();
  for (const [c, m] of cutters) { c.deleteAttribute('uv'); const b = new Brush(c); b.applyMatrix4(m); b.updateMatrixWorld(); a = ev.evaluate(a, b, SUBTRACTION); a.updateMatrixWorld(); }
  return a.geometry;
};
const M = (x, y, z, rx = 0, ry = 0, rz = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), new T.Vector3(1, 1, 1));

const made = {};
made.p = join([new Pen().foot(16.5, 5.6, 30).ring(10.2, 2.7, 6.4).l(5.9, 33.7).ball(8.6, 41, 5.6).geo(52)]);
{
  const g = new Pen().foot(20, 10.4, 37).ring(13.6, 2.6, 11.4).q(11.8, 41.5, 15.6, 44.8, 8).l(16.2, 45.6).l(16.2, 59.2).q(16.2, 60, 15.5, 60, 4).l(11.6, 60).q(11, 60, 10.9, 59.3, 4).l(10.8, 52.2).l(0, 51.8).geo(72);
  made.r = join([cut(g, [0, 1].map(i => [new T.BoxGeometry(44, 13, 7), M(0, 60, 0, 0, i * Math.PI / 2 + 0.785)]))]);
}
{
  const g = new Pen().foot(19.5, 5.9, 45).ring(11.6, 2.5, 8.6).ring(9.4, 2, 6.2).q(5.4, 51.6, 6.6, 53.2, 8).q(13, 57.4, 11.8, 63.4, 14).q(9.6, 72, 3.6, 78.4, 14).l(2.8, 79).ball(3.8, 81.9, 2.6).geo(64);
  made.b = join([cut(g, [[new T.BoxGeometry(26, 3.6, 30), M(14.6, 77, 0, 0, 0, 0.9)]])]);
}
{
  const g = new Pen().foot(22, 6.4, 52).ring(13.2, 2.7, 9.8).ring(10.8, 2.2, 7.2).q(6.2, 59.8, 6.9, 63, 8).q(8, 74, 15, 84.6, 18).q(15.7, 86.4, 14.6, 86.5, 6).q(13.2, 86.2, 12, 83.4, 6).l(10.4, 79.6).q(8.6, 85.6, 3.4, 87.8, 12).l(2.9, 88.1).ball(4.3, 91.6, 2.8).geo(112);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z), k = Math.max(0, Math.min(1, (y - 75) / 9)) * Math.max(0, Math.min(1, (r - 10.6) / 1.2)); if (k) p.setY(i, y - k * 5.2 * Math.pow(Math.abs(Math.cos(Math.atan2(z, x) * 4)), 3)); }
  g.computeVertexNormals(); made.q = join([g]);
}
{
  const g = new Pen().foot(23, 6.8, 57).ring(14, 2.9, 10.4).ring(11.4, 2.3, 7.6).q(6.6, 65.4, 7.3, 69, 8).q(8.6, 80, 13.2, 89.2, 18).q(13.8, 90.8, 12.6, 91.2, 7).q(8, 92.6, 4.2, 94.6, 10).q(3.2, 95.2, 3.1, 96, 4).l(0, 96).geo(64);
  const s = new T.Shape(), a = 1.5, w = 3.3, L = 5.2; // a cross with flared arms
  s.moveTo(-w * 0.8, -L - 0.4); s.quadraticCurveTo(-a, -2.4, -a, -a); s.quadraticCurveTo(-2.4, -a, -L, -w * 0.8); s.lineTo(-L, w * 0.8); s.quadraticCurveTo(-2.4, a, -a, a); s.quadraticCurveTo(-a, 2.4, -w * 0.8, L); s.lineTo(w * 0.8, L); s.quadraticCurveTo(a, 2.4, a, a); s.quadraticCurveTo(2.4, a, L, w * 0.8); s.lineTo(L, -w * 0.8); s.quadraticCurveTo(2.4, -a, a, -a); s.quadraticCurveTo(a, -2.4, w * 0.8, -L - 0.4); s.closePath();
  const c = new T.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: true, bevelSize: 0.6, bevelThickness: 0.7, bevelSegments: 3, curveSegments: 8 }); c.deleteAttribute('uv'); c.translate(0, 0, -1.1); c.scale(1.45, 1.45, 1.6); c.translate(0, 103.6, 0);
  made.k = join([g, c]);
}
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
{ // knight: the sculpted head on our own foot
  const d = await io.read(process.argv[2]), n = d.getRoot().listNodes().find(x => x.getName() === 'Knight_B1'), pr = n.getMesh().listPrimitives()[0];
  const P = [...pr.getAttribute('POSITION').getArray()], N = [...pr.getAttribute('NORMAL').getArray()], I0 = [...pr.getIndices().getArray()], I = [];
  let lo = 9; for (let i = 1; i < P.length; i += 3) lo = Math.min(lo, P[i]);
  const k = 1000 * 0.86, cutY = 0.0245; // drop the model's own foot
  for (let i = 0; i < I0.length; i += 3) if ([0, 1, 2].some(j => P[I0[i + j] * 3 + 1] - lo > cutY)) I.push(I0[i], I0[i + 1], I0[i + 2]);
  for (let i = 0; i < P.length; i += 3) { P[i] *= k; P[i + 1] = (P[i + 1] - lo) * k - 5.2; P[i + 2] *= k; }
  const b = 19.5, foot = new Pen().l(b - 1, 0).q(b, 0, b, 1.1, 5).l(b, 3.6).q(b, 5, b - 1.4, 5.1, 6).l(b - 1.9, 5.3).q(b - 0.9, 7.6, b * 0.84, 10.6, 10).q(b * 0.8, 12, b * 0.77, 12.1, 5).l(b * 0.75, 12.4).l(b * 0.75, 13.4).q(b * 0.74, 15.6, b * 0.6, 16.4, 8).l(0, 16.8).geo(64);
  const head = new T.BufferGeometry(); head.setAttribute('position', new T.BufferAttribute(new Float32Array(P), 3)); head.setAttribute('normal', new T.BufferAttribute(new Float32Array(N), 3)); head.setIndex(I);
  made.n = join([foot, head]);
}
const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene();
for (const [k, g] of Object.entries(made)) {
  const A = (t, a) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf), pr = doc.createPrimitive().setAttribute('POSITION', A('VEC3', new Float32Array(g.P.map(x => x / 1000)))).setAttribute('NORMAL', A('VEC3', new Float32Array(g.N))).setIndices(A('SCALAR', new Uint32Array(g.I)));
  const n = doc.createNode(k).setMesh(doc.createMesh(k).addPrimitive(pr)); scene.addChild(n);
  const b = getBounds(n); console.log(k, g.I.length / 3, 'height', (b.max[1] * 1000).toFixed(1), 'width', ((b.max[0] - b.min[0]) * 1000).toFixed(1));
}
await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ pattern: /NORMAL/, quantizeNormal: 10 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write('pieces.glb', doc);
