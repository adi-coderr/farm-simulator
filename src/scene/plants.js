// Everything that grows, as real 3D leaves: the crop, the neighbours' crops, grass and trees. Plants are drawn in
// groups; each frame picks the ones in view and gives near ones more detail.
import * as THREE from 'three';
import { CROPS } from '../config.js';
import { U, lit, plantShape, shadowOf } from './shading.js';

export const random = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const TAU = Math.PI * 2, V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Collects leaves and stems into one geometry. */
class Growth {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.leaf = []; this.root = []; this.idx = []; }
  vertex(p, n, u, v, c, leaf, root) { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); this.col.push(c[0], c[1], c[2]); this.leaf.push(...leaf); this.root.push(root.x, root.y, root.z); return this.pos.length / 3 - 1; }
  /**
   * A curved blade. Starts at `at`, heads out along `yaw`, first rising at angle `rise`, then bending down by `droop`.
   * `wide(t)` is half its width; `fold` lifts the sides; `wave` ruffles the edge. `n` by `m` pieces.
   */
  blade({ at, yaw, rise, droop, length, wide, fold = 0.4, wave = 0, twist = 0, n, m = 1, order = 0.5, shade = 1, tone = [1, 1, 1], stalk = 0, phase = 0 }) {
    const c = Math.cos(yaw), s = Math.sin(yaw), base = this.pos.length / 3, across = 2 * m + 1, P = []; let r = 0, y = 0, a = rise;
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = wide(t), tw = twist * t, up = V(-Math.sin(a) * c, Math.cos(a), -Math.sin(a) * s), side = V(-s, 0, c).multiplyScalar(Math.cos(tw)).addScaledVector(up, Math.sin(tw));
      for (let j = 0; j < across; j++) { const k = j / m - 1, lift = Math.abs(k) * w * fold + wave * w * Math.sin(t * 13 + phase * 6 + (k > 0 ? 1.7 : 0)) * k * k; P.push(V(at.x + r * c, at.y + y, at.z + r * s).addScaledVector(side, k * w).addScaledVector(up, lift)); }
      const step = length / n; r += step * Math.cos(a); y += step * Math.sin(a); a -= (droop / n) * (0.4 + 1.2 * t);
    }
    const A = V(), B = V();
    for (let i = 0; i <= n; i++) for (let j = 0; j < across; j++) {
      const q = i * across + j, t = i / n; A.copy(P[Math.min(i + 1, n) * across + j]).sub(P[Math.max(i - 1, 0) * across + j]); B.copy(P[i * across + Math.min(j + 1, across - 1)]).sub(P[i * across + Math.max(j - 1, 0)]); B.cross(A).normalize(); if (!B.lengthSq()) B.set(0, 1, 0);
      const k = shade * (0.72 + 0.28 * t); this.vertex(P[q], B, 0.5 + 0.5 * (j / m - 1), Math.max(0, (t - stalk) / (1 - stalk)), [k * tone[0], k * tone[1], k * tone[2]], [order, t, t * t, phase], at);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < across - 1; j++) { const q = base + i * across + j; this.idx.push(q, q + 1, q + across, q + 1, q + across + 1, q + across); }
    return this;
  }
  /** A round stem or branch through points, with a radius at each. */
  stem(points, radii, sides, { tone = [1, 1, 1], order = 0, flex = 0, u = 0.5 } = {}) {
    const base = this.pos.length / 3, S = V(1, 0, 0), T = V(), N = V(); let run = 0;
    points.forEach((p, i) => {
      T.copy(points[Math.min(i + 1, points.length - 1)]).sub(points[Math.max(i - 1, 0)]).normalize(); if (i === 0) S.set(Math.abs(T.y) > 0.9 ? 1 : 0, Math.abs(T.y) > 0.9 ? 0 : 1, 0); S.addScaledVector(T, -S.dot(T)).normalize(); const B = T.clone().cross(S); if (i) run += p.distanceTo(points[i - 1]);
      for (let k = 0; k <= sides; k++) { const a = (k / sides) * TAU; N.copy(S).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a)); this.vertex(p.clone().addScaledVector(N, radii[i]), N, u < 0 ? (k / sides) * 2 : u, u < 0 ? run : 0.02, tone, [order, 0, flex * (i / points.length), 0], points[0]); }
    });
    for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < sides; k++) { const q = base + i * (sides + 1) + k; this.idx.push(q, q + 1, q + sides + 1, q + 1, q + sides + 2, q + sides + 1); }
    return this;
  }
  done() {
    const g = new THREE.InstancedBufferGeometry(), a = (n, d, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(d, s));
    a('position', this.pos, 3); a('normal', this.nor, 3); a('uv', this.uv, 2); a('color', this.col, 3); a('leaf', this.leaf, 4); a('root', this.root, 3); g.setIndex(this.idx); return g;
  }
}

const ovate = (width) => (t) => width * 0.5 * (t < 0.1 ? 0.07 + t * 0.6 : 0.13 * Math.max(0, 1 - (t - 0.1) * 6) + Math.sin(Math.PI * Math.min(1, (t - 0.1) / 0.9) ** 0.66) ** 0.88);
/**
 * How the crop is built at each size, all lengths in metres. leaves: how many. on: where on the stem the lowest and the highest one sit.
 * long, wide: length and width of a leaf at the bottom, half-way up and at the top. For the lowest and the highest one: stalk, its length;
 * rise and droop, how steeply the leaf starts and how far it bends down (radians); shade, how much light it gets. stem: radius at the foot.
 */
const BUILD = {
  seedling: { leaves: 6, on: [0.032, 0.066], long: [0.04, 0.07, 0.05], wide: [0.027, 0.042, 0.028], stalk: [0.012, 0.004], rise: [0.25, 1.15], droop: [0.8, 0.7], shade: [0.85, 1.04], stem: 0.0022 },
  small: { leaves: 9, on: [0.012, 0.13], long: [0.17, 0.165, 0.115], wide: [0.098, 0.095, 0.068], stalk: [0.01, 0], rise: [0.6, 1.3], droop: [1.7, 0.95], shade: [0.72, 1.04], stem: 0.006 },
  medium: { leaves: 13, on: [0.012, 0.252], long: [0.36, 0.275, 0.19], wide: [0.205, 0.16, 0.115], stalk: [0, 0], rise: [0.72, 1.32], droop: [1.95, 1], shade: [0.62, 1.04], stem: 0.011 },
  large: { leaves: 17, on: [0.09, 0.63], long: [0.28, 0.31, 0.17], wide: [0.165, 0.185, 0.1], stalk: [0.09, 0.02], rise: [0.4, 1.3], droop: [1.65, 1], shade: [0.52, 1.04], stem: 0.013 },
  tall: { leaves: 22, on: [0.17, 1.02], long: [0.27, 0.33, 0.17], wide: [0.165, 0.205, 0.1], stalk: [0.12, 0.02], rise: [0.35, 1.3], droop: [1.6, 1], shade: [0.45, 1.04], stem: 0.016 },
  giant: { leaves: 26, on: [0.32, 1.62], long: [0.27, 0.34, 0.17], wide: [0.17, 0.215, 0.1], stalk: [0.14, 0.02], rise: [0.3, 1.3], droop: [1.55, 1], shade: [0.4, 1.04], stem: 0.02 },
};
/** The crop of the product pictures: broad pointed leaves on short stalks, big and low outside, small and upright on top. As it grows, the stem carries them higher. */
export function cropPlant(seed, detail, size = 'medium') {
  const b = BUILD[size], H = CROPS[size].height, rnd = random(seed), g = new Growth(), k = b.long[0] / 0.36, count = b.leaves, [n, m, wider] = [[9, 2, 1], [5, 1, 1], [3, 1, 1.25], [2, 1, 1.7]][detail], line = ([p, q], t) => p + (q - p) * t, bow = ([p, q, r], t) => p + (r - p) * t + (4 * q - 2 * p - 2 * r) * t * (1 - t);
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1), r = [rnd(), rnd(), rnd(), rnd(), rnd()]; if ((detail === 2 && i % 3 === 1) || (detail === 3 && i % 3)) continue;
    const yaw = i * 2.4 + r[2] * 0.6, at = V((r[0] - 0.5) * 0.015 * k, line(b.on, t), (r[1] - 0.5) * 0.015 * k), stalk = line(b.stalk, t), foot = at.clone(); let more = 0;
    if (stalk && detail < 2) { at.add(V(Math.cos(yaw) * stalk * 0.75, stalk * 0.66, Math.sin(yaw) * stalk * 0.75)); g.stem([foot, foot.clone().lerp(at, 0.5).add(V(0, -stalk * 0.04, 0)), at], [0.3, 0.22, 0.17].map((w) => w * b.stem), detail ? 3 : 4, { tone: [1.15, 1.1, 0.8], order: t }); } else more = stalk; // far off its stalk counts as part of the leaf
    g.blade({ at, yaw, rise: line(b.rise, t) + r[3] * 0.18, droop: line(b.droop, t) + r[4] * 0.3, length: (bow(b.long, t) + r[0] * 0.05 * k) * 1.05 + more,
      wide: ovate((bow(b.wide, t) + r[1] * 0.02 * k) * wider), fold: 0.34 + r[2] * 0.2, wave: 0.2, twist: (r[3] - 0.5) * 0.7, n, m, order: t, shade: line(b.shade, t), stalk: 0.08, phase: r[4], tone: [0.93 + 0.12 * t, 1, 1.08] });
  }
  if (H < 0.5) { if (detail < 2) g.stem([V(0, -0.03, 0), V(0.003, H * 0.3, 0.002), V(0, H * 0.62, 0)], [b.stem, b.stem * 0.727, b.stem * 0.364], detail ? 4 : 7, { tone: [1.1, 1.1, 0.8] }); }
  else if (detail < 3) { const top = b.on[1] + 0.01, bent = [0, 0.3, 0.55, 0.8, 1].map((t, i) => V(0.012 * Math.sin(i * 2.1 + seed), t ? top * t : -0.03, 0.012 * Math.cos(i * 1.7 + seed))); g.stem(bent, [1, 0.86, 0.7, 0.5, 0.25].map((w) => w * b.stem), [8, 5, 3][detail], { tone: [1.05, 1.05, 0.75] }); }
  return g.done();
}
/** Maize for the neighbours: a jointed stalk, long arching leaves and a tassel. */
export function maizePlant(seed, detail) {
  const rnd = random(seed), g = new Growth(), H = 1.75, count = 11, n = [8, 5, 3, 2][detail];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1), r = [rnd(), rnd(), rnd(), rnd()]; if ((detail === 2 && i % 3 === 2) || (detail === 3 && i % 2)) continue;
    g.blade({ at: V(0, 0.16 + t * (H - 0.35), 0), yaw: i * Math.PI + r[0] * 0.9 + seed, rise: 1.05 - 0.15 * t + r[1] * 0.2, droop: 2.1 - 0.7 * t + r[2] * 0.5, length: 0.62 + 0.3 * Math.sin(Math.PI * (0.2 + 0.7 * t)), wide: (q) => 0.043 * [1, 1, 1.5, 2][detail] * Math.min(1, 0.55 + q * 3) * (1 - q ** 2.4), fold: 0.45, wave: 0.35, twist: (r[3] - 0.5) * 1.6, n, m: 1, order: t, shade: 0.6 + 0.42 * t, phase: r[0], tone: i < 2 ? [1.5, 1.05, 0.7] : [0.95, 1, 0.85] });
  }
  g.stem([V(0, -0.05, 0), V(0.01, H * 0.5, 0), V(0, H, 0.01)], [0.016, 0.013, 0.006], detail > 1 ? 3 : 6, { tone: [1.15, 1.15, 0.8], flex: 0.2 });
  if (detail < 2) for (let i = 0; i < 7; i++) { const a = i * 2.4; g.blade({ at: V(0, H - 0.03, 0), yaw: a, rise: 1.45 - 0.12 * (i % 3), droop: 0.5, length: 0.24, wide: (q) => 0.007 * (1 - q * 0.5), fold: 0, n: 3, order: 1, tone: [2.6, 1.7, 1.6], phase: rnd() }); }
  return g.done();
}
/** A tuft of grass; dry blades mixed in. */
export function grassTuft(seed, detail) {
  const rnd = random(seed), g = new Growth(), n = detail ? 2 : 4;
  for (let i = 0; i < (detail ? 7 : 13); i++) { const a = rnd() * TAU, r = rnd() * 0.05, dry = rnd() < 0.25; g.blade({ at: V(Math.cos(a) * r, -0.01, Math.sin(a) * r), yaw: a + (rnd() - 0.5), rise: 1.05 + rnd() * 0.45, droop: 0.7 + rnd() * 1.3, length: 0.12 + rnd() * 0.2, wide: (q) => (detail ? 0.0055 : 0.0036) * (1 - q ** 1.6), fold: 0.3, n, order: 0.5, shade: 0.75, phase: rnd(), tone: dry ? [2.1, 1.25, 1.3] : [0.95 + rnd() * 0.35, 1, 0.8] }); }
  return g.done();
}

/** One leaf as a folded kite (4 triangles) or a flat one (2), for trees. Its lit side is the one facing out of the crown. */
function leaflet(g, at, yaw, pitch, length, width, light, tone, phase, out, flat) {
  const c = Math.cos(yaw), s = Math.sin(yaw), d = V(c * Math.cos(pitch), Math.sin(pitch), s * Math.cos(pitch)), side = V(-s, 0, c), up = side.clone().cross(d), n = up.clone(), under = n.dot(out) < 0; if (under) n.negate(); n.lerp(out, 0.6).normalize();
  const k = [light * tone[0], light * tone[1], light * tone[2]], l = [0.5, 0.5, 1, phase], mid = at.clone().addScaledVector(d, length * 0.45), a = g.vertex(at, n, 0.5, 0.05, k, l, at), L = g.vertex(mid.clone().addScaledVector(side, -width).addScaledVector(up, width * 0.3), n, 0.08, 0.5, k, l, at), R = g.vertex(mid.clone().addScaledVector(side, width).addScaledVector(up, width * 0.3), n, 0.92, 0.5, k, l, at), e = g.vertex(at.clone().addScaledVector(d, length).add(V(0, -length * 0.12, 0)), n, 0.5, 0.95, k, l, at);
  const face = (x, y, z) => (under ? g.idx.push(x, z, y) : g.idx.push(x, y, z)); if (flat) { face(a, R, L); face(R, e, L); } else { const m = g.vertex(mid, n, 0.5, 0.5, k, l, at); face(a, m, L); face(a, R, m); face(m, e, L); face(m, R, e); }
}
/** The shaded inside of a clump: a ragged lump covered in painted leaves, that stops the sky showing through a dense crown. */
function heartOf(g, c, r, seed, detail) {
  const ball = new THREE.IcosahedronGeometry(1, [3, 1, 1, 0][detail]), p = ball.attributes.position, n = V(), base = g.pos.length / 3, noise = (k) => { const s = Math.sin(Math.round(n.x * 997) * 12.9898 + Math.round(n.y * 997) * 78.233 + Math.round(n.z * 997) * 37.719 + seed * 7 + k) * 43758.5453; return s - Math.floor(s); };
  for (let i = 0; i < p.count; i++) {
    n.fromBufferAttribute(p, i); const t = Math.floor(i / 3) * 3, mid = [p.getX(t) + p.getX(t + 1) + p.getX(t + 2), p.getY(t) + p.getY(t + 1) + p.getY(t + 2), p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)].map(Math.abs), flat = mid[1] > mid[0] && mid[1] > mid[2] ? [n.x, n.z] : mid[0] > mid[2] ? [n.z, n.y] : [n.x, n.y];
    const k = r * (0.8 + 0.35 * noise(0)), light = 0.3 + 0.3 * (0.5 + 0.5 * n.y); g.vertex(V(c.x + n.x * k, c.y + n.y * k * 0.8, c.z + n.z * k), n, 5.5 + flat[0] * 0.33, 0.5 + flat[1] * 0.33, [light * 0.7, light, light * 0.66], [0.5, 0, 0, 0], c);
  }
  for (let i = 0; i < p.count; i++) g.idx.push(base + i);
}
/** A slightly domed square of painted leaves, standing in for a few hundred real ones. */
function spray(g, c, out, size, turn, light, tone, phase) {
  const x = V(out.z, 0, -out.x); if (x.lengthSq() < 0.01) x.set(1, 0, 0); x.normalize().applyAxisAngle(out, turn); const y = out.clone().cross(x), k = [light * tone[0], light * tone[1], light * tone[2]], base = g.pos.length / 3;
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const o = V(0, 0, 0).addScaledVector(x, u * 0.5).addScaledVector(y, v * 0.5); g.vertex(c.clone().addScaledVector(o, size), o.multiplyScalar(0.9).add(out).normalize(), 2.5 + u * 0.49, 0.5 + v * 0.49, k, [0.5, 0.5, 0.6, phase], c); }
  g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
/**
 * A tree: trunk, limbs, and a crown of leafy clumps. `dome` gives a dense mango-like crown, otherwise a flatter,
 * open one such as a babul. Detail 0 to 3. `solid` leaves out the painted sprays: that shape casts the shadow.
 */
export function tree(seed, detail, dome = true, solid = false) {
  const rnd = random(seed), wood = new Growth(), green = new Growth(), H = dome ? 8.2 : 7.4, R = dome ? 3.6 : 4.2, clumps = [], sides = [10, 7, 5, 4][detail], fork = V((rnd() - 0.5) * 0.4, H * (dome ? 0.27 : 0.36), (rnd() - 0.5) * 0.4), count = dome ? 19 : 15;
  for (let i = 0; i < count; i++) { const t = (i + 0.5) / count, a = i * 2.4 + rnd() * 0.5, y = dome ? 0.34 + 0.58 * t : 0.68 + 0.2 * Math.sqrt(1 - t) + rnd() * 0.05, r = R * (dome ? Math.sin(Math.PI * Math.min(1, 0.26 + 0.7 * t)) * 0.76 : Math.sqrt(t) * 0.86); clumps.push({ c: V(Math.cos(a) * r, y * H, Math.sin(a) * r), r: (dome ? 1.5 : 1.2) * (0.8 + rnd() * 0.45) }); }
  wood.stem([V(0, -0.25, 0), V(0.02, 0.25, 0), V(fork.x * 0.4, fork.y * 0.55, fork.z * 0.4), fork], [0.42, 0.27, 0.21, 0.19], sides, { u: -1 });
  clumps.forEach(({ c }, i) => { if (detail > 1 && i % 2) return; const m = fork.clone().lerp(c, 0.5); m.y += dome ? -0.2 : 0.35; m.x += (rnd() - 0.5) * 0.5; m.z += (rnd() - 0.5) * 0.5; wood.stem([fork.clone().add(V(0, -0.15, 0)), m, c], [0.12, 0.075, 0.025], Math.max(3, sides - 3), { u: -1 }); if (detail < 2) for (let k = 0; k < 4; k++) { const a = rnd() * TAU, e = c.clone().add(V(Math.cos(a) * 0.9, (rnd() - 0.2) * 0.8, Math.sin(a) * 0.9)); wood.stem([m.clone().lerp(c, 0.6), e], [0.035, 0.01], 3, { u: -1 }); } });
  const middle = V(0, H * (dome ? 0.6 : 0.72), 0), sprays = solid ? 44 : [130, 46, 14, 0][detail], per = [6, 4, 3, 2][detail], cards = solid ? 0 : [13, 9, 6, 4][detail], big = (solid ? 2.2 : [1, 1.05, 1.5, 1][detail]) * (dome ? 1 : 0.85), o = V(0, 0, 0), h = V(0, 0, 0);
  clumps.forEach(({ c, r }, i) => {
    heartOf(green, c, r * (dome ? 0.62 : 0.34), i + seed, detail);
    for (let k = 0; k < sprays + cards; k++) {
      const card = k >= sprays, n = k - sprays, u = card ? 1 - (2 * (n + 0.5)) / cards : rnd() * 2 - 1, a = card ? n * 2.4 + i : rnd() * TAU, q = Math.sqrt(1 - u * u), rr = r * (card ? 0.62 + 0.16 * rnd() : 0.7 + 0.42 * Math.sqrt(rnd())); o.set(q * Math.cos(a), u * 0.78, q * Math.sin(a)); const at = c.clone().addScaledVector(o, rr); h.copy(at).sub(middle); const deep = Math.min(1, Math.hypot(h.x / R, h.y / (H * 0.42), h.z / R)); o.addScaledVector(h, 0.35 / R).normalize();
      const light = (0.36 + 0.64 * deep ** 1.5) * (0.62 + 0.38 * Math.min(1, Math.max(0, 0.55 + 0.6 * u))), tone = [0.7 + rnd() * 0.16, 0.7, 0.62], ph = rnd();
      if (card) { o.x += (rnd() - 0.5) * 0.9; o.y += (rnd() - 0.5) * 0.7; o.z += (rnd() - 0.5) * 0.9; spray(green, at, o.normalize(), r * [1.2, 1.3, 1.5, 1.8][detail] * (dome ? 1 : 0.92), rnd() * TAU, light, tone, ph); continue; }
      for (let l = 0; l < per; l++) leaflet(green, at, a + (l - per / 2 + 0.5) * 0.75 + (rnd() - 0.5) * 0.6, -0.2 - rnd() * 0.9 + u * 0.5, (0.22 + rnd() * 0.13) * big, 0.05 * big, light * (0.88 + rnd() * 0.24), tone, ph, o, detail > 0);
    }
  });
  return { wood: wood.done(), green: green.done() };
}
/** A stack of straw: a rough cone thatched with drooping stalks. */
export function haystack(seed) {
  const rnd = random(seed), g = new Growth(), at = (t) => 1.55 * Math.min(1, (1 - t) * 1.25) ** 0.72 * (0.93 + 0.07 * Math.sin(t * 9)), H = 2.9;
  for (let j = 0; j < 9; j++) for (let i = 0; i < 28; i++) { const b = g.pos.length / 3; for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const a = ((i + u) / 28) * TAU, t = (j + v) / 9, r = at(t) * 0.94, n = V(Math.cos(a), 0.55, Math.sin(a)).normalize(); g.vertex(V(Math.cos(a) * r, t * H * 0.97, Math.sin(a) * r), n, 0.5, 0.5, [0.34, 0.3, 0.24], [0, 0, 0, 0], n); } g.idx.push(b, b + 2, b + 1, b, b + 3, b + 2); }
  for (let i = 0; i < 1700; i++) { const t = 0.06 + 0.93 * rnd(), a = rnd() * TAU, r = at(t) + 0.02, k = 0.62 + 0.6 * rnd(), n = 0.8 + 0.3 * rnd(); g.blade({ at: V(Math.cos(a) * r, t * H, Math.sin(a) * r), yaw: a + (rnd() - 0.5) * 1.5, rise: -0.75 - 0.35 * rnd(), droop: 0.5, length: 0.28 + 0.3 * rnd(), wide: () => 0.014, fold: 0, n: 2, shade: k, tone: [1, n, n * 0.9] }); }
  const b = new THREE.BufferGeometry(); for (const [k, d] of [['position', g.pos], ['normal', g.nor], ['color', g.col]]) b.setAttribute(k, new THREE.Float32BufferAttribute(d, 3)); b.setIndex(g.idx); return b;
}
/** A palm: ringed curving trunk and feathered fronds. */
export function palm(seed, detail) {
  const rnd = random(seed), wood = new Growth(), green = new Growth(), H = 10.5, lean = 0.9, pts = [], rad = [], top = V(lean, H, 0); for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(V(lean * t * t, H * t - (i ? 0 : 0.2), 0)); rad.push(0.2 - 0.07 * t + (i === 0 ? 0.09 : 0)); } wood.stem(pts, rad, [10, 6, 4, 3][detail], { tone: [1.25, 1.2, 1.15], u: -1 });
  const fronds = [24, 20, 16, 13][detail], leaflets = detail ? 0 : 22, fat = 1;
  for (let f = 0; f < fronds; f++) {
    const yaw = f * 2.4, t = f / fronds, rise = 1.25 - 1.75 * t + rnd() * 0.2, len = 3.1 - Math.abs(t - 0.4) * 0.8, c = Math.cos(yaw), s = Math.sin(yaw); let a = rise, r = 0, y = 0; const spine = [top.clone()], n = [10, 6, 4, 3][detail], dirs = [];
    for (let i = 0; i < n; i++) { dirs.push(a); r += (len / n) * Math.cos(a); y += (len / n) * Math.sin(a); a -= (1.5 + t * 0.4) / n; spine.push(V(top.x + r * c, top.y + y, r * s)); } dirs.push(a);
    if (!detail) green.stem(spine, spine.map((_, i) => 0.022 * (1 - (i / n) * 0.85)), 3, { tone: [1.3, 1.1, 0.9], flex: 1 });
    else { // a strip folded along the middle, with the leaflets painted on it
      const base = green.pos.length / 3, light = 0.62 + 0.38 * (1 - t), k = [light * 0.72, light * 0.8, light * 0.6], ph = rnd(); spine.forEach((p, i) => { for (const j of [-1, 0, 1]) { const w = 0.52, up = V(-Math.sin(dirs[i]) * c, Math.cos(dirs[i]), -Math.sin(dirs[i]) * s); green.vertex(V(p.x - s * j * w, p.y - Math.abs(j) * w * 0.42, p.z + c * j * w), up.add(V(-s * j * 0.5, 0, c * j * 0.5)).normalize(), 3.5 + j * 0.49, i / n, k, [0.5, i / n, (i / n) ** 2, ph], top); } });
      for (let i = 0; i < n; i++) for (const j of [0, 1]) { const q = base + i * 3 + j; green.idx.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); }
    }
    for (let l = 0; l < leaflets; l++) for (const side of [-1, 1]) { const q = 0.12 + (0.88 * (l + 0.5)) / leaflets, i = Math.min(n - 1, Math.floor(q * n)), at = spine[i].clone().lerp(spine[i + 1], q * n - i); leaflet(green, at, yaw + side * (1.05 - q * 0.45), dirs[i] * 0.5 - 0.55, 0.62 * Math.sin(Math.PI * (0.18 + 0.72 * q)) + 0.14, 0.017 * fat, 0.7 + 0.3 * (1 - t), [0.72, 0.8, 0.6], rnd(), V(0, 1, 0), true); }
  }
  return { wood: wood.done(), green: green.done() };
}

/** Shadow-only meshes live in this layer. Everything that casts a shadow must be in it. */
export const SHADE = 1;
export const casts = (mesh) => { mesh.castShadow = true; mesh.layers.enable(SHADE); return mesh; };
/** The sun's shadow has a sharp near part and a coarse far part; the sky fills these in. */
export const CASCADES = [null, null];

/**
 * Many plants of one kind. `at` = [x, y, z, turn] and `look` = [size, tint, seed, height] for each, `state` optional.
 * `levels` = [{ shapes: [geometry...], to: metres, material? }], nearest first. `shade` = { near: [geometry...], far: [geometry...],
 * to: metres }: simpler shapes that cast the shadow. `tall` is the height, to know how far a shadow reaches. `room` is the
 * most plants it can ever hold, if fill() is used later.
 */
export class Planting {
  constructor(parent, material, levels, { at, look, state = null, size = 0.5, tall = 0.5, shade = null, room: most = at.length / 4 }) {
    this.at = at; this.look = look; this.state = state; this.n = at.length / 4; this.size = size; this.tall = tall; this.moved = true; this.lastView = new THREE.Matrix4(); this.lastSun = 9; this.frustum = new THREE.Frustum(); this.m = new THREE.Matrix4();
    const depth = shade && shadowOf(material), sets = { iA: at, iB: look, ...(state ? { iC: state } : {}) };
    const meshes = (shapes, cascade = -1, own = material) => shapes.map((shape) => {
      const g = new THREE.InstancedBufferGeometry(); g.setIndex(shape.index); for (const k of Object.keys(shape.attributes)) g.setAttribute(k, shape.attributes[k]); const room = Math.ceil(most / shapes.length) + 1; g.instanceCount = 0;
      for (const k of Object.keys(sets)) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const mesh = new THREE.Mesh(g, own), item = { mesh, g, n: 0 }; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.visible = false; parent.add(mesh);
      if (cascade >= 0) { mesh.layers.set(SHADE); mesh.castShadow = true; mesh.customDepthMaterial = depth; mesh.onBeforeShadow = (r, o, c, view) => { g.instanceCount = view === CASCADES[cascade] ? item.n : 0; }; }
      return item;
    });
    this.levels = levels.map(({ shapes, to, material: own }) => ({ from: 0, to: to * to, meshes: meshes(shapes, -1, own) }));
    this.shades = shade ? [...(shade.near ? [{ from: 0, to: Math.min(shade.to ?? 14, 14) ** 2, meshes: meshes(shade.near, 0) }] : []), ...(shade.far ? [{ from: 81, to: (shade.to ?? 42) ** 2, meshes: meshes(shade.far, 1) }] : [])] : [];
  }
  /** Put other plants in their place. */
  fill({ at, look }) { this.at = at; this.look = look; this.n = at.length / 4; this.moved = true; }
  /** Give its plants other shapes, as many as before: for each level, and for each part of the shadow. */
  dress(levels, shades, size, tall) {
    [...this.levels, ...this.shades].forEach(({ meshes }, k) => meshes.forEach(({ g }, i) => { const shape = [...levels, ...shades][k][i]; g.setIndex(shape.index); for (const name of Object.keys(shape.attributes)) g.setAttribute(name, shape.attributes[name]); }));
    this.size = size; this.tall = tall; this.moved = true;
  }
  /** Choose what to draw for this camera. */
  update(camera) {
    const sun = U.uSun.value; if (!this.moved && Math.abs(sun.y - this.lastSun) < 0.02 && this.lastView.equals(camera.matrixWorldInverse)) return; this.moved = false; this.lastSun = sun.y; this.lastView.copy(camera.matrixWorldInverse);
    const { at, look, state, levels, shades, size } = this, P = this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).planes, cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, all = [...levels, ...shades], far = Math.max(...all.map((l) => l.to));
    const reach = shades.length ? this.tall * Math.min(3, Math.sqrt(1 - Math.min(1, sun.y * sun.y)) / Math.max(sun.y, 0.05)) : 0, f = [0, 1, 2, 3].map((i) => [P[i].normal.x, P[i].normal.y, P[i].normal.z, P[i].constant + size]); for (const l of all) for (const m of l.meshes) m.n = 0;
    const put = (L, i, k) => { const m = L[i % L.length], a = m.g.attributes, j = m.n * 4, A = a.iA.array, B = a.iB.array; if (j >= A.length) return; m.n++; for (let q = 0; q < 4; q++) { A[j + q] = at[k + q]; B[j + q] = look[k + q]; } if (state) { const C = a.iC.array; for (let q = 0; q < 4; q++) C[j + q] = state[k + q]; } };
    for (let i = 0, k = 0; k < at.length; i++, k += 4) {
      const x = at[k], y = at[k + 1], z = at[k + 2], d = (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2; if (d > far) continue;
      let in0 = 1e9; for (let q = 0; q < 4; q++) { const p = f[q]; in0 = Math.min(in0, p[0] * x + p[1] * y + p[2] * z + p[3]); } if (in0 < -reach) continue;
      if (in0 >= 0) for (const l of levels) if (d <= l.to) { put(l.meshes, i, k); break; }
      for (const l of shades) if (d >= l.from && d <= l.to) put(l.meshes, i, k);
    }
    for (const l of all) for (const m of l.meshes) { m.g.instanceCount = m.n; m.mesh.visible = m.n > 0; if (m.n) for (const k of ['iA', 'iB', 'iC']) { const a = m.g.attributes[k]; if (a) { a.clearUpdateRanges(); a.addUpdateRange(0, m.n * 4); a.needsUpdate = true; } } }
  }
}

/** Leaf material: veined, glossy on top, lets light through, wets in the rain. */
export function leafMaterial(tex, name, shape, { glow = 0.75, rough = 0.5, veins = true, tint = '#ffffff', painted = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: tint, vertexColors: true, side: THREE.DoubleSide, roughness: rough, map: tex.leaf, normalMap: veins ? tex.leafNormal : null }), s = plantShape(shape); if (veins) m.normalScale.set(0.9, 0.9); m.alphaToCoverage = painted;
  return lit(m, { key: name, pars: s.pars, vertex: [s.normal], move: [s.move], leaf: glow, uniforms: painted ? { tFoliage: { value: tex.foliage } } : {}, fragPars: `varying vec4 vPlant; varying vec4 vLeaf; bool flatLeaf = false;${painted ? ' uniform sampler2D tFoliage;' : ''}`, fragment: [
    ...(painted ? [['map_fragment', /* glsl */`{ // u from 2: a see-through spray or palm frond; u from 5: the solid inside of a crown
      float u = vMapUv.x; vec4 f = texture2D( tFoliage, vec2( ( u - ( u < 4.5 ? 2.0 : 5.0 ) ) * 0.5, vMapUv.y ) ); float edge = clamp( ( f.a - 0.4 ) / max( fwidth( f.a ), 0.05 ) + 0.5, 0.0, 1.0 );
      if ( u > 1.5 ) { flatLeaf = true; if ( u > 4.5 ) edge = 1.0; if ( edge < 0.08 ) discard; diffuseColor = vec4( diffuse * vec3( 0.135, 0.262, 0.042 ) * ( u > 4.5 ? f.r : f.r / max( f.a, 0.05 ) ) * 1.25, edge ); }
    }`], ['normal_fragment_maps', 'if ( flatLeaf && ! gl_FrontFacing ) normal = - normal;']] : []),
    ['color_fragment', 'diffuseColor.rgb *= mix( vec3( 0.86, 0.9, 0.8 ), vec3( 1.16, 1.07, 1.05 ), vPlant.y ); if ( ! gl_FrontFacing && ! flatLeaf ) diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.33 ) ) ), 0.22 ) * 1.12; occlusion = clamp( vColor.g, 0.25, 1.0 ); float wetLeaf = uRain; diffuseColor.rgb *= 1.0 - 0.18 * wetLeaf;'],
    ['roughnessmap_fragment', 'roughnessFactor = mix( gl_FrontFacing ? roughnessFactor : 0.72, 0.2, wetLeaf * 0.75 );'], ['lights_physical_fragment', 'if ( flatLeaf ) { float shine = vLeaf.z < 0.0001 ? 0.0 : 0.35; material.specularColorBlended *= shine; material.specularColor *= shine; material.specularF90 *= shine; }']] });
}
