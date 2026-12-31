// Every crop plant: where it stands, how much of it has been eaten, whether it has been trodden down, and what its leaves hide.
// All plants in the field are of one size, which you choose. The numbers of each size are in config.js.
import { CROPS, SITE } from '../config.js';
import { FIELD, ROW, groundHeight, smooth } from './land.js';

export const GAP = 0.46; // spacing along the row
const TOPS = 1.1; // height of the uppermost leaves, next to that of a usual plant
const SPREAD = 0.4; // how much of a line of sight one square metre of leaves takes away: they lie rather flat, and stand in rows (measured on pictures of the plants as drawn)

export class Crop {
  /** `spots`: where Fertobots stand. */
  constructor(spots, size = SITE.crop) {
    let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const X = [], Z = []; this.firstRow = Math.ceil(FIELD.x0 / ROW) * ROW + ROW / 2; this.firstZ = FIELD.z0 + 0.35; this.perRow = 0;
    for (let x = this.firstRow; x < FIELD.x0 + FIELD.size - 0.4; x += ROW) {
      let n = 0; for (let z = this.firstZ; z < FIELD.z0 + FIELD.size - 0.3; z += GAP, n++) { X.push(x + (rnd() - 0.5) * 0.08); Z.push(z + (rnd() - 0.5) * 0.14); }
      this.perRow = n;
    }
    const n = (this.count = X.length), f = () => new Float32Array(n);
    this.x = Float32Array.from(X); this.z = Float32Array.from(Z); this.y = f(); this.yaw = f(); this.size = f(); this.tint = f();
    this.post = f(); this.eaten = f(); this.flat = f(); this.fx = f(); this.fz = f();
    for (let i = 0; i < n; i++) { this.yaw[i] = rnd() * 6.283; this.size[i] = 0.84 + rnd() * 0.34; this.tint[i] = rnd(); }
    this.changed = new Set(); this.eatenKg = 0; this.kind = size; this.is = CROPS[size]; this.settle(spots);
  }
  /** Plant the whole field anew with plants of another size. */
  grow(size) { this.regrow(); this.kind = size; this.is = CROPS[size]; }
  /** Stand every plant on the ground, which is levelled round each Fertobot. `post`: how far a plant is from the nearest of them. */
  settle(spots) { for (let i = 0; i < this.count; i++) { this.y[i] = groundHeight(this.x[i], this.z[i], spots) - 0.01; this.post[i] = Math.min(...spots.map((s) => Math.hypot(this.x[i] - s.x, this.z[i] - s.z))); } }
  /** Big plants close to a Fertobot were taken out to dig it in. */
  stands(i) { return this.post[i] >= this.is.clear; }
  height(i) { return this.is.height * this.size[i] * (1 - 0.65 * this.eaten[i]) * (1 - 0.75 * this.flat[i]); }
  /** The plant with the lowest cost, or -1. cost(i) returns Infinity to skip one. */
  pick(cost) { let best = -1, low = Infinity; for (let i = 0; i < this.count; i++) { const c = cost(i); if (c < low) { low = c; best = i; } } return best; }
  /** Share of the crop still standing uneaten round a point, 0 to 1. Plants that were taken out for a Fertobot count as missing, but not those round `own`: open() leaves that circle out already. */
  fresh(x, z, own = null) {
    const row = Math.round((x - this.firstRow) / ROW), col = Math.round((z - this.firstZ) / GAP); let sum = 0, n = 0;
    for (let a = row - 1; a <= row + 1; a++) for (let b = col - 2; b <= col + 2; b++) { const i = a * this.perRow + b; if (a < 0 || b < 0 || b >= this.perRow || i >= this.count) continue; if (this.stands(i)) sum += (1 - this.eaten[i]) * (1 - this.flat[i]); else if (own && Math.hypot(this.x[i] - own.x, this.z[i] - own.z) < this.is.clear) continue; n++; }
    return n ? sum / n : 0;
  }
  /** Take a mouthful. Returns the kilograms actually removed. */
  bite(i, kg) {
    const mass = this.is.kg * this.size[i], got = Math.min(kg, mass * (1 - this.eaten[i]));
    this.eaten[i] = Math.min(1, this.eaten[i] + got / mass); this.eatenKg += got; this.changed.add(i); return got;
  }
  /** Plants within r of a foot or body are pressed over, away along (dx, dz). Seedlings lie flat at once, thick stems give way slowly. */
  tread(x, z, r, amount, dx, dz) {
    const row = Math.round((x - this.firstRow) / ROW), col = Math.round((z - this.firstZ) / GAP), reach = Math.ceil(r / GAP) + 1, L = Math.hypot(dx, dz) || 1, { soft } = this.is;
    for (let a = row - 1 - Math.floor(r / ROW); a <= row + 1 + Math.floor(r / ROW); a++) for (let b = col - reach; b <= col + reach; b++) {
      const i = a * this.perRow + b; if (a < 0 || b < 0 || b >= this.perRow || i >= this.count || !this.stands(i)) continue;
      const d = Math.hypot(this.x[i] - x, this.z[i] - z); if (d > r || this.flat[i] >= 1) continue;
      this.flat[i] = Math.min(1, this.flat[i] + amount * soft * (1 - (0.5 * d) / r)); this.fx[i] = dx / L; this.fz[i] = dz / L; this.changed.add(i);
    }
  }
  get damaged() { let n = 0; for (let i = 0; i < this.count; i++) if (this.eaten[i] > 0.25 || this.flat[i] > 0.45) n++; return n; }
  regrow() { for (let i = 0; i < this.count; i++) if (this.eaten[i] || this.flat[i]) { this.eaten[i] = this.flat[i] = 0; this.changed.add(i); } this.eatenKg = 0; }

  /** How high the uppermost leaves are above the foot of a Fertobot. */
  get top() { return TOPS * this.is.height; }
  /** Leaves that hang lower than `y`, in square metres for each square metre of ground: few near the ground and near the top, most in between. */
  #below(y) { const { height, lai } = this.is; return lai * smooth(0, TOPS, y / height); }
  /** How far a line of d metres from `spot` in the direction (ux, uz) runs inside the field. */
  #end(spot, ux, uz, d) { const edge = (p, u, lo) => (Math.abs(u) < 1e-9 ? Infinity : ((u > 0 ? lo + FIELD.size : lo) - p) / u); return Math.min(d, edge(spot.x, ux, FIELD.x0), edge(spot.z, uz, FIELD.z0)); }
  /**
   * Share of a line of sight that the leaves leave open (Beer-Lambert), from a Fertobot at `spot`, `y0` metres up, to a point `d` metres away in the
   * direction (ux, uz) and `y` metres up. `fresh`: share of the plants on the way that still stand.
   */
  open(spot, y0, ux, uz, d, y, fresh = 1) {
    const from = this.is.clear, to = this.#end(spot, ux, uz, d); if (to <= from) return 1;
    const a = y0 + ((y - y0) * from) / d, b = y0 + ((y - y0) * to) / d, half = Math.max(Math.abs(b - a) / 2, 0.01), mid = (a + b) / 2; // a level line has no height to go through: take it a little thick
    return Math.exp((-SPREAD * fresh * (this.#below(mid + half) - this.#below(mid - half)) * Math.hypot(to - from, b - a)) / (2 * half));
  }
  /** Share of something at (x, z), from `lo` to `hi` metres up, that shows past the leaves from a Fertobot, `y0` metres up. Eaten and trodden plants hide less. */
  shows(spot, y0, x, z, lo, hi) {
    const dx = x - spot.x, dz = z - spot.z, d = Math.max(Math.hypot(dx, dz), 0.1), N = 6, end = Math.max(0, this.#end(spot, dx / d, dz / d, d) / d), into = Math.min(0.95, end, Math.max(this.is.clear / d, (y0 - this.top) / Math.max(y0 - (lo + hi) / 2, 0.01))); // the view goes through the plants from `into` on, as far as the field goes
    let fresh = 0, sum = 0; for (const k of [1 / 6, 1 / 2, 5 / 6]) { const t = into + (end - into) * k; fresh += this.fresh(spot.x + dx * t, spot.z + dz * t, spot) / 3; }
    for (let i = 0; i < N; i++) sum += this.open(spot, y0, dx / d, dz / d, d, lo + ((hi - lo) * (i + 0.5)) / N, fresh); return sum / N;
  }
  /** Share of the light from the direction `dir` that gets through the leaves to a place `y` metres up at a Fertobot. Eaten and trodden plants take less. */
  lets(spot, y, dir) {
    const up = this.top - y, flat = Math.hypot(dir.x, dir.z); if (up <= 0 || flat < 1e-6) return 1;
    const ux = dir.x / flat, uz = dir.z / flat, d = (up * flat) / Math.max(dir.y, 0.01), from = this.is.clear, on = this.#end(spot, ux, uz, d) - from; if (on <= 0) return 1;
    let fresh = 0; for (const k of [1 / 6, 1 / 2, 5 / 6]) { const t = from + on * k; fresh += this.fresh(spot.x + ux * t, spot.z + uz * t, spot) / 3; }
    return this.open(spot, y, ux, uz, d, this.top, fresh);
  }
  /** The same for the light of the whole sky, on something that lies flat. */
  letsSky(spot, y) { if (this.top <= y) return 1; let sum = 0, all = 0; for (let e = 7.5; e < 90; e += 15) for (let a = 0; a < 8; a++) { const h = (e * Math.PI) / 180, w = Math.sin(h) * Math.cos(h), t = (a * Math.PI) / 4; all += w; sum += w * this.lets(spot, y, { x: Math.cos(h) * Math.sin(t), y: Math.sin(h), z: Math.cos(h) * Math.cos(t) }); } return sum / all; }
}
