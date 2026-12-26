// Turns a list of muscles, bones and skin folds into one smooth animal: the shapes are blended as a signed
// distance field, meshed with surface nets, then pulled exactly onto the surface. Each vertex remembers which
// bones move it, its colour, hair length, hair direction and how sheltered from light it is.
// No drawing library in here: it runs in a background worker.
import { SPECIES } from './species.js';
import { BODIES } from './bodies.js';

export const BONES = { hips: 0, chest: 1, neckA: 2, neckB: 3, head: 4, jaw: 5, earL: 6, earR: 7, tail: 8, legs: 12, trunk: 28, count: 36 };
const LEG = { hind: [0, 2], fore: [1, 3] };

const hex = (h) => { const n = parseInt(h.slice(1), 16), f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return [f(n >> 16), f((n >> 8) & 255), f(n & 255)]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Collects the parts of one animal. `twin` parts exist on both sides. */
class Kit {
  constructor(sp) { this.sp = sp; this.parts = []; this.extra = []; this.k = sp.girth * 0.24; }
  #push(p, o) { this.parts.push({ k: this.k, tone: '#888888', ...p, ...o, rgb: hex(o.tone ?? '#888888') }); return this; }
  /** Ellipsoid; `along` and `thin` point its z and x axes when it is not square to the body. */
  blob(c, r, o = {}) {
    let basis = null; if (o.along) { const z = unit(o.along), x = unit(o.thin ? sub(o.thin, z.map((v) => v * dot(o.thin, z))) : cross([0, 1, 0], z)); basis = [x, cross(z, x), z]; }
    return this.#push({ type: 0, c, r, basis, mid: c, R: Math.max(...r) }, o);
  }
  /** Tapered rod from a to b; `flat` squeezes it sideways. */
  limb(a, b, ra, rb, o = {}) { const mid = a.map((v, i) => (v + b[i]) / 2); return this.#push({ type: 1, a, b, ra, rb, flat: o.flat ?? 1, mid, R: Math.hypot(...sub(a, b)) / 2 + Math.max(ra, rb) }, o); }
  /**
   * Both legs of one pair, from the joints in species.js. Radii: top, elbow or stifle, below it, knee or hock,
   * cannon, fetlock, foot. `ham` is the muscle from the seat bone down the back of the thigh: [point, radii].
   */
  legs(end, r, tones, o = {}) {
    const { x, j } = this.sp[end], p = j.map(([y, z], i) => [x * (o.spread?.[i] ?? 1), y, z]), t = (i) => ({ twin: true, bone: [end, i], tone: tones[i] });
    this.limb(o.top ?? p[0], p[1], r[0], r[1], { ...t(0), flat: o.flat ?? 0.8, k: this.k * 1.5 });
    if (o.ham) { const [from, ra, rb] = o.ham, q = p[1].map((v, i) => v + (p[2][i] - v) * 0.62); this.limb(from, q, ra, rb, { ...t(0), flat: 0.8, k: this.k * 1.3 }); }
    this.limb(p[1], p[2], r[2], r[3], { ...t(1), k: this.k * 0.8 }).blob(p[2], [r[3] * 0.98, r[3] * 1.4, r[3] * 1.08], { ...t(1), k: this.k * 0.3 });
    if (end === 'hind' && !o.column) { const [q, s] = [p[2], p[3]], up = unit(sub(q, s)); this.limb(add(add(q, up, r[3] * 1.15), [0, 0, -1], r[3] * 0.85), add(q, up, -r[3] * 0.4), r[3] * 0.42, r[3] * 0.8, { ...t(2), k: this.k * 0.3 }); }
    this.limb(p[2], p[3], r[4], r[4] * 0.92, { ...t(2), k: this.k * 0.4 }).blob(p[3], [r[5] * 0.94, r[5] * 1.05, r[5]], { ...t(2), k: this.k * 0.22 });
    const f = p[4], R = r[6];
    if (o.column) this.blob([f[0], R * 0.36, f[2]], [R, R * 0.52, R * 1.08], { ...t(3), k: this.k * 0.5 });
    else { // sloping pastern, then a cloven hoof that the ground cuts flat
      this.limb(p[3], [f[0], R * 1.25, f[2] - R * 0.35], r[5] * 0.76, R * 0.66, { ...t(3), tone: tones[2], k: this.k * 0.22 });
      const hoof = { ...t(3), along: [0, -0.42, 1], k: R * 0.12, hair: 0, gloss: 0.35 };
      for (const s of [1, -1]) this.blob([f[0] + s * R * 0.4, R * 0.42, f[2] + R * 0.1], [R * 0.46, R * 0.78, R * 1.12], hoof);
      this.blob([f[0], R * 1.5, f[2] - R * 0.95], [R * 0.4, R * 0.26, R * 0.22], { ...hoof, along: null, k: R * 0.2 }); // dew claws
    }
    return this;
  }
  tail(radii, tone, tuft, tuftTone) {
    const t = this.sp.tail.map(([y, z]) => [0, y, z]); for (let i = 0; i < 4; i++) this.limb(t[i], t[i + 1], radii[0] + (radii[1] - radii[0]) * (i / 4), radii[0] + (radii[1] - radii[0]) * ((i + 1) / 4), { bone: 'tail' + i, tone, k: i ? 0.004 : this.k * 0.5, hair: 0.4 });
    if (tuft) this.blob(add(t[4], [0, -tuft[1] * 0.35, 0]), tuft, { bone: 'tail3', tone: tuftTone ?? tone, k: radii[1], hair: 2.4 }); return this;
  }
  /** Head axes: a runs from the poll to the nose, b out of the forehead, x to the side. */
  get face() {
    const [y, z] = this.sp.neck[2], [my, mz] = this.sp.muzzle, l = Math.hypot(my - y, mz - z), u = [(my - y) / l, (mz - z) / l];
    const f = (a, b, x = 0) => [x, y + a * u[0] + b * u[1], z + a * u[1] - b * u[0]]; f.dir = [0, u[0], u[1]]; f.out = [0, u[1], -u[0]]; f.size = l; return f;
  }
  neck(i, dy = 0, dz = 0) { const [y, z] = this.sp.neck[i]; return [0, y + dy, z + dz]; }
  /** Tubes for horns, antlers and tusks; `ear` for thin shells; `ball` for nails. */
  tube(points, radii, o) { this.extra.push({ type: 'tube', points, radii, ...o, rgb: hex(o.tone), tip: o.tipTone ? hex(o.tipTone) : null }); return this; }
  ear(o) { this.extra.push({ type: 'ear', ...o, rgb: hex(o.tone), inner: hex(o.innerTone) }); return this; }
  ball(c, r, o) { this.extra.push({ type: 'ball', c, r, ...o, rgb: hex(o.tone) }); return this; }
  /** Eye or nostril: a lens between two lids, laid on the skin near c. r: half its length along the face, half its height. */
  eye(c, r, o) { this.extra.push({ type: 'eye', twin: true, bone: 'head', c, r, gloss: 1, rise: 0.62, ...o, rgb: hex(o.tone), pupil: hex(o.pupil ?? '#050302'), lid: hex(o.lid) }); return this; }
  /** Line of the mouth on both cheeks, through points given in head axes (a, b). */
  mouth(points, r, tone) { this.extra.push({ type: 'mouth', points, r, tone }); return this; }
}

const ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smooth = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

function distance(p, x, y, z) {
  if (p.twin) x = Math.abs(x);
  if (p.type === 0) {
    let dx = x - p.c[0], dy = y - p.c[1], dz = z - p.c[2];
    if (p.basis) { const [a, b, c] = p.basis, ex = dx * a[0] + dy * a[1] + dz * a[2], ey = dx * b[0] + dy * b[1] + dz * b[2]; dz = dx * c[0] + dy * c[1] + dz * c[2]; dx = ex; dy = ey; }
    const [rx, ry, rz] = p.r, k0 = Math.hypot(dx / rx, dy / ry, dz / rz), k1 = Math.hypot(dx / (rx * rx), dy / (ry * ry), dz / (rz * rz));
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  }
  const f = p.flat; const ax = p.a[0] + (x - p.a[0]) / f, pa0 = ax - p.a[0], pa1 = y - p.a[1], pa2 = z - p.a[2], b0 = p.b[0] - p.a[0], b1 = p.b[1] - p.a[1], b2 = p.b[2] - p.a[2];
  const h = clamp((pa0 * b0 + pa1 * b1 + pa2 * b2) / (b0 * b0 + b1 * b1 + b2 * b2), 0, 1);
  return (Math.hypot(pa0 - b0 * h, pa1 - b1 * h, pa2 - b2 * h) - (p.ra + (p.rb - p.ra) * h)) * Math.min(1, f);
}

/** `rough` above 1 makes a coarser mesh, for distance, shadows and fur. */
export function sculpt(key, rough = 1) {
  const sp = SPECIES[key], kit = new Kit(sp), look = BODIES[key](kit, sp), parts = kit.parts, h = look.cell * rough;
  const field = (x, y, z) => {
    let d = 9; for (const p of parts) {
      const mx = (p.twin ? Math.abs(x) : x) - p.mid[0], my = y - p.mid[1], mz = z - p.mid[2], far = (Math.sqrt(mx * mx + my * my + mz * mz) - p.R) * Math.min(1, p.flat ?? 1);
      if (far > d + p.k) continue; const e = distance(p, x, y, z); d = p.cut ? -smooth(-d, e, p.k) : smooth(d, e, p.k);
    }
    return Math.max(d, -y); // feet end flat on the ground
  };

  // Bounds, then only the blocks of cells that the skin passes through
  const lo = [9, 0, 9], hi = [-9, 0, -9];
  for (const p of parts) for (let i = 0; i < 3; i++) { const m = p.mid[i]; lo[i] = Math.min(lo[i], m - p.R - 0.02, p.twin && i === 0 ? -m - p.R - 0.02 : 9); hi[i] = Math.max(hi[i], m + p.R + 0.02); }
  lo[1] = -2.5 * h; const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h / 8) * 8 + 1), X = n[0], XY = n[0] * n[1];
  const D = new Float32Array(X * n[1] * n[2]).fill(NaN), id = new Int32Array(D.length).fill(-1), blocks = [];
  const at = (i, j, k) => { const q = i + j * X + k * XY; let d = D[q]; if (d !== d) d = D[q] = field(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h); return d; };
  for (let k = 0; k + 8 < n[2]; k += 8) for (let j = 0; j + 8 < n[1]; j += 8) for (let i = 0; i + 8 < X; i += 8) if (Math.abs(field(lo[0] + (i + 4) * h, lo[1] + (j + 4) * h, lo[2] + (k + 4) * h)) < 8.6 * h) blocks.push([i, j, k]);
  const pos = [], idx = [], c8 = new Float32Array(8);
  for (const [bi, bj, bk] of blocks) for (let k = bk; k < bk + 8; k++) for (let j = bj; j < bj + 8; j++) for (let i = bi; i < bi + 8; i++) {
    let mask = 0; for (let c = 0; c < 8; c++) { c8[c] = at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2)); if (c8[c] < 0) mask |= 1 << c; } if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) { const b = a | bit; if (b === a || (c8[a] < 0) === (c8[b] < 0)) continue; const t = c8[a] / (c8[a] - c8[b]); sx += (a & 1) + (bit === 1 ? t : 0); sy += ((a >> 1) & 1) + (bit === 2 ? t : 0); sz += (a >> 2) + (bit === 4 ? t : 0); m++; }
    id[i + j * X + k * XY] = pos.length / 3; pos.push(lo[0] + (i + sx / m) * h, lo[1] + (j + sy / m) * h, lo[2] + (k + sz / m) * h);
  }
  for (const [bi, bj, bk] of blocks) for (let k = bk; k < bk + 8; k++) for (let j = bj; j < bj + 8; j++) for (let i = bi; i < bi + 8; i++) {
    const q = i + j * X + k * XY, s = at(i, j, k) < 0;
    for (const [e, u, w] of [[1, X, XY], [X, XY, 1], [XY, 1, X]]) {
      const o = e === 1 ? at(i + 1, j, k) : e === X ? at(i, j + 1, k) : at(i, j, k + 1); if (s === (o < 0)) continue;
      const a = id[q], b = id[q - u], c = id[q - u - w], d = id[q - w]; if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      if (s) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
    }
  }

  // Settle each vertex onto the true surface and read everything else off the field
  const N = pos.length / 3, normal = [], colour = [], info = [], comb = [], skin = [], weight = [], e = h * 0.35;
  const grad = (x, y, z) => { const a = field(x + e, y - e, z - e), b = field(x - e, y - e, z + e), c = field(x - e, y + e, z - e), d = field(x + e, y + e, z + e); return unit([a - b - c + d, -a - b + c + d, -a + b - c + d]); };
  const boneOf = (b, x) => (Array.isArray(b) ? BONES.legs + LEG[b[0]][x >= 0 ? 0 : 1] * 4 + b[1] : b.startsWith('tail') ? BONES.tail + +b[4] : b.startsWith('trunk') ? BONES.trunk + +b[5] : BONES[b]);
  const soft = sp.girth * 0.085, tint = sp.girth * 0.035;
  // Eyes and the mouth are laid on the skin; the hair stops short of them
  const eyes = kit.extra.filter((q) => q.type === 'eye'), lines = kit.extra.filter((q) => q.type === 'mouth');
  for (const q of eyes) { let p = q.c; for (let i = 0; i < 6; i++) p = add(p, grad(...p), -field(...p)); q.at = p; q.out = grad(...p); }
  for (const q of lines) {
    q.path = q.points.map(([a, b]) => { let inside = 0, out = sp.girth; for (let i = 0; i < 22; i++) { const x = (inside + out) / 2; if (field(...kit.face(a, b, x)) < 0) inside = x; else out = x; } return kit.face(a, b, inside); });
    kit.tube(q.path, q.path.map((_, i) => q.r * (i === q.path.length - 1 ? 0.3 : 1)), { twin: true, bone: 'head', tone: q.tone, gloss: 0 });
  }
  const toLine = (p, path) => { let l = 9; for (let i = 1; i < path.length; i++) { const a = path[i - 1], s = sub(path[i], a), t = clamp(dot(sub(p, a), s) / dot(s, s), 0, 1); l = Math.min(l, Math.hypot(...sub(p, add(a, s, t)))); } return l; };
  for (let v = 0; v < N; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    for (let r = 0; r < 2; r++) { const g = grad(x, y, z), d = clamp(field(x, y, z), -h, h); x -= g[0] * d; y = Math.max(0, y - g[1] * d); z -= g[2] * d; }
    const g = grad(x, y, z); pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; normal.push(...g);
    const ds = parts.map((p) => (p.cut ? 9 : distance(p, x, y, z))), least = Math.min(...ds), w = new Map(); let cr = 0, cg = 0, cb = 0, cs = 0, hair = 0, gloss = 0;
    ds.forEach((d, i) => {
      const p = parts[i]; if (p.cut) return; const b = Math.exp(-(d - least) / soft), c = Math.exp(-(d - least) / tint);
      if (b > 0.004) { const q = boneOf(p.bone, x); w.set(q, Math.max(w.get(q) ?? 0, b)); }
      if (c > 0.01) { cr += p.rgb[0] * c; cg += p.rgb[1] * c; cb += p.rgb[2] * c; hair += (p.hair ?? 1) * c; gloss += (p.gloss ?? 0) * c; cs += c; }
    });
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4), total = top.reduce((a, b) => a + b[1], 0); for (let i = 0; i < 4; i++) { skin.push(top[i]?.[0] ?? 0); weight.push(Math.round(((top[i]?.[1] ?? 0) / total) * 255)); }
    weight[v * 4] += 255 - weight[v * 4] - weight[v * 4 + 1] - weight[v * 4 + 2] - weight[v * 4 + 3];
    let shade = 0; for (const s of [0.12, 0.3, 0.7]) { const r = sp.girth * s; shade += clamp((r - field(x + g[0] * r, y + g[1] * r, z + g[2] * r)) / r, 0, 1) * 0.42; }
    const main = top[0][0], on = { body: 0, neck: 0, head: 0, jaw: 0, leg: 0, tail: 0, trunk: 0 }; for (const [b, k] of w) on[b < 2 ? 'body' : b < 4 ? 'neck' : b === 4 ? 'head' : b === 5 ? 'jaw' : b < 12 ? 'tail' : b < 28 ? 'leg' : 'trunk'] += k; const all = [...w].reduce((a, b) => a + b[1], 0); for (const q in on) on[q] /= all;
    const c = look.paint({ x, y, z, n: g, on, rgb: [cr / cs, cg / cs, cb / cs], hair: hair / cs, hex });
    let furry = 1; const here = [Math.abs(x), y, z];
    if (on.head + on.jaw > 0.3) {
      for (const q of eyes) { const l = Math.hypot(...sub(here, q.at)), t = 0.8 * (1 - ease(q.r[0], q.r[0] * 2, l)); furry = Math.min(furry, ease(q.r[0] + h * 0.8, q.r[0] * 1.8 + h * 1.4, l)); if (t > 0) c.rgb = c.rgb.map((v, i) => v + (q.lid[i] - v) * t); }
      for (const q of lines) furry = Math.min(furry, 0.15 + 0.85 * ease(q.r + h * 0.5, q.r * 3 + h * 1.3, toLine(here, q.path)));
    }
    colour.push(...c.rgb); info.push((c.hair ?? hair / cs) * look.hair * furry, Math.max(0.25, 1 - shade), gloss / cs);
    const lie = main >= BONES.legs && main < BONES.trunk ? [0, -1, -0.12] : main === BONES.head || main === BONES.jaw ? kit.face.dir.map((q) => -q) : main >= BONES.tail ? [0, -1, 0] : main === BONES.neckA || main === BONES.neckB ? [0, -0.75, -0.65] : [0, -0.42, -0.9];
    comb.push(...unit(sub(lie, g.map((q) => q * dot(lie, g)))));
  }

  // Thin parts that a coarse field would lose
  const vertex = (p, nrm, rgb, bone, o = {}) => { pos.push(...p); normal.push(...unit(nrm)); colour.push(...rgb); info.push((o.hair ?? 0) * look.hair, o.ao ?? 1, o.gloss ?? 0.4); comb.push(...(o.comb ?? [0, -1, 0])); skin.push(BONES[bone] ?? boneOf(bone, p[0]), 0, 0, 0); weight.push(255, 0, 0, 0); return pos.length / 3 - 1; };
  const grid = (rows, cols, base, flip) => { for (let a = 0; a < rows - 1; a++) for (let b = 0; b < cols - 1; b++) { const q = base + a * cols + b; if (flip) idx.push(q, q + 1, q + cols, q + 1, q + cols + 1, q + cols); else idx.push(q, q + cols, q + 1, q + 1, q + cols, q + cols + 1); } };
  for (const part of kit.extra) for (const s of part.twin ? [1, -1] : [1]) {
    if (part.type === 'mouth') continue; // drawn as a tube
    const m = (p) => [p[0] * s, p[1], p[2]], bone = part.bone === 'ear' ? (s > 0 ? 'earL' : 'earR') : part.bone;
    if (part.type === 'tube') {
      let P = part.points.map(m), radii = part.radii; const sides = 10, base = pos.length / 3; let side = null;
      if (rough === 1) { // round off the bends
        const curve = (l, t) => { const i = Math.min(l.length - 2, Math.floor(t)), f = t - i, g = (k) => l[clamp(k, 0, l.length - 1)], mixed = (a, b, c, d) => 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f ** 3); return Array.isArray(l[0]) ? [0, 1, 2].map((k) => mixed(g(i - 1)[k], g(i)[k], g(i + 1)[k], g(i + 2)[k])) : Math.max(0.0008, mixed(g(i - 1), g(i), g(i + 1), g(i + 2))); };
        const n = (P.length - 1) * 3; [P, radii] = [P, radii].map((l) => Array.from({ length: n + 1 }, (_, i) => curve(l, i / 3)));
      }
      P.forEach((p, i) => {
        const t = unit(sub(P[Math.min(i + 1, P.length - 1)], P[Math.max(i - 1, 0)])); side = unit(side ? sub(side, t.map((q) => q * dot(side, t))) : cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])); const up = cross(t, side), f = i / (P.length - 1);
        for (let a = 0; a <= sides; a++) { const A = (a / sides) * 6.2832, d = add(side.map((q) => q * Math.cos(A)), up, Math.sin(A)), ring = 1 + (part.rings ?? 0) * Math.sin(f * 70) * (1 - f); vertex(add(p, d, radii[i] * ring), d, part.tip ? part.rgb.map((q, k) => q + (part.tip[k] - q) * f) : part.rgb, bone, { gloss: part.gloss ?? 0.45 }); }
      }); grid(P.length, sides + 1, base, true);
    } else if (part.type === 'ball') {
      const base = pos.length / 3, c = m(part.c), r = Array.isArray(part.r) ? part.r : [part.r, part.r, part.r];
      for (let a = 0; a <= 8; a++) for (let b = 0; b <= 12; b++) { const A = (a / 8) * Math.PI, B = (b / 12) * 6.2832, d = [Math.sin(A) * Math.cos(B), Math.cos(A), Math.sin(A) * Math.sin(B)]; vertex([c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], [d[0] / r[0], d[1] / r[1], d[2] / r[2]], part.rgb, bone, { gloss: part.gloss ?? 1 }); }
      grid(9, 13, base, true);
    } else if (part.type === 'eye') {
      const base = pos.length / 3, c = m(part.at), nn = m(part.out), dir = kit.face.dir, t = unit(sub(dir, nn.map((q) => q * dot(dir, nn)))), b = cross(nn, t), [rl, rh] = part.r, rows = 13, cols = 25;
      for (let a = 0; a < rows; a++) for (let i = 0; i < cols; i++) {
        const v = (i / (cols - 1)) * 6.2832, u = Math.min(1, a / 9) * 1.5, lid = Math.max(0, a - 9), ct = Math.cos(v), cb = Math.sin(v), tall = rh * (1 - 0.3 * ct * ct); // an almond, pointed at the corners
        const wide = lid ? [0, 1.06, 1.2, 1.5][lid] : Math.sin(u), up = rl * (lid ? [0, 0.34, 0.26, -0.5][lid] * (part.rim ?? 1) : part.rise * Math.cos(u) - 0.12), flat = [0, 0.2, 1, 1.4][lid];
        const p = add(add(add(c, t, ct * wide * rl), b, cb * wide * tall), nn, up), n = lid ? add(add(nn, t, ct * flat), b, cb * flat) : add(add(t.map((q) => (q * ct * Math.sin(u)) / rl), b, (cb * Math.sin(u)) / tall), nn, Math.cos(u) / (rl * part.rise));
        const slit = Math.hypot((ct * Math.sin(u)) / 0.5, (cb * Math.sin(u)) / 0.34); vertex(p, n, lid ? part.lid : slit < 1 ? part.pupil : part.rgb.map((q) => q * (1 - 0.6 * ease(1.1, 1.5, u))), 'head', { gloss: lid ? 0.2 : part.gloss, ao: lid ? 0.8 : 1 });
      }
      grid(rows, cols, base, false);
    } else {
      const root = m(part.root), along = unit(m(part.along)), out = unit(m(part.out)), across = unit(cross(along, out)), nrm = cross(across, along), big = part.length > 0.4, U = big ? 26 : 12, V = big ? 19 : 9;
      for (const face of [1, -1]) {
        const base = pos.length / 3, pt = (u, v) => { const w = part.width * part.shape(u), x = v * w, cup = part.cup * (v * v) * w + (part.curl ?? 0) * u * u * part.length; return add(add(add(root, along, u * part.length), across, x), nrm, cup - face * part.thick * (1 - 0.8 * u) * Math.sqrt(Math.max(0, 1 - v * v)) * 0.5); };
        for (let a = 0; a < U; a++) for (let b = 0; b < V; b++) {
          const u = Math.sin((a / (U - 1)) * 1.5708), v = (b / (V - 1)) * 2 - 1, q = 0.02, tu = sub(pt(Math.min(1, u + q), v), pt(Math.max(0, u - q), v)), tv = sub(pt(u, Math.min(1, v + q)), pt(u, Math.max(-1, v - q))); let nn = cross(tu, tv); if (dot(nn, nrm) * -face < 0) nn = nn.map((k) => -k); if (Math.hypot(...nn) < 1e-9) nn = nrm.map((k) => -k * face);
          vertex(pt(u, v), nn, (face < 0 ? part.inner : part.rgb).map((k) => k * (face < 0 ? 0.6 + 0.4 * u : 1)), bone, { hair: part.hair ?? 0.5, gloss: 0, ao: face < 0 ? 0.55 + 0.45 * u : 1, comb: along });
        }
        const flip = dot(cross(sub(pt(0.5, 0), pt(0.4, 0)), sub(pt(0.5, 0.2), pt(0.5, 0))), nrm) * -face > 0; grid(U, V, base, !flip);
      }
    }
  }

  // Joints that the bones turn about
  const J = new Array(BONES.count).fill(null).map(() => [0, 0, 0]), mid = (sp.hind.j[0][1] + sp.fore.j[0][1]) / 2;
  J[BONES.hips] = [0, sp.hind.j[0][0], mid]; J[BONES.chest] = [0, sp.fore.j[0][0], mid]; for (let i = 0; i < 3; i++) J[BONES.neckA + i] = [0, ...sp.neck[i]];
  J[BONES.jaw] = kit.face(look.jaw?.[0] ?? kit.face.size * 0.16, look.jaw?.[1] ?? -kit.face.size * 0.1);
  for (const x of kit.extra) if (x.type === 'ear') { J[BONES.earL] = x.root; J[BONES.earR] = [-x.root[0], x.root[1], x.root[2]]; }
  for (let i = 0; i < 4; i++) J[BONES.tail + i] = [0, ...sp.tail[i]];
  for (const end of ['hind', 'fore']) for (const s of [0, 1]) for (let i = 0; i < 4; i++) J[BONES.legs + LEG[end][s] * 4 + i] = [sp[end].x * (s ? -1 : 1), ...sp[end].j[i]];
  (look.trunk ?? []).slice(0, 8).forEach((p, i) => { J[BONES.trunk + i] = p; });

  return {
    key, joints: J, trunk: look.trunk ?? null, mouth: kit.face(kit.face.size * 0.97, 0), roughness: look.rough ?? 0.75, hair: look.hair, shells: look.shells, density: look.density, pattern: look.pattern ?? 0,
    position: new Float32Array(pos), normal: new Float32Array(normal), colour: new Float32Array(colour), info: new Float32Array(info), comb: new Float32Array(comb),
    skinIndex: new Uint8Array(skin), skinWeight: new Uint8Array(weight), index: new Uint32Array(idx),
  };
}
