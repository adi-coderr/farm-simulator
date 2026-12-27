// Every crop plant: where it stands, how much of it has been eaten and whether it has been trodden down.
import { SITE } from '../config.js';
import { FIELD, ROW, groundHeight } from './land.js';

export const PLANT_KG = 0.22, GAP = 0.46; // leaves and soft stem of one plant; spacing along the row

export class Crop {
  /** `spots`: where Fertobots stand. */
  constructor(spots) {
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
    this.changed = new Set(); this.eatenKg = 0; this.version = 0; this.settle(spots);
  }
  /** Stand every plant on the ground, which is levelled round each Fertobot. `post`: how far a plant is from the nearest of them. */
  settle(spots) { for (let i = 0; i < this.count; i++) { this.y[i] = groundHeight(this.x[i], this.z[i], spots) - 0.01; this.post[i] = Math.min(...spots.map((s) => Math.hypot(this.x[i] - s.x, this.z[i] - s.z))); } }
  height(i) { return SITE.cropHeight * this.size[i] * (1 - 0.65 * this.eaten[i]) * (1 - 0.75 * this.flat[i]); }
  /** The plant with the lowest cost, or -1. cost(i) returns Infinity to skip one. */
  pick(cost) { let best = -1, low = Infinity; for (let i = 0; i < this.count; i++) { const c = cost(i); if (c < low) { low = c; best = i; } } return best; }
  /** Share of the crop still standing uneaten round a point, 0 to 1. */
  fresh(x, z) {
    const row = Math.round((x - this.firstRow) / ROW), col = Math.round((z - this.firstZ) / GAP); let sum = 0, n = 0;
    for (let a = row - 1; a <= row + 1; a++) for (let b = col - 2; b <= col + 2; b++) { const i = a * this.perRow + b; if (a < 0 || b < 0 || b >= this.perRow || i >= this.count) continue; sum += (1 - this.eaten[i]) * (1 - this.flat[i]); n++; }
    return n ? sum / n : 0;
  }
  /** Take a mouthful. Returns the kilograms actually removed. */
  bite(i, kg) {
    const mass = PLANT_KG * this.size[i], got = Math.min(kg, mass * (1 - this.eaten[i]));
    this.eaten[i] = Math.min(1, this.eaten[i] + got / mass); this.eatenKg += got; this.changed.add(i); return got;
  }
  /** Plants within r of a foot or body are pressed over, away along (dx, dz). */
  tread(x, z, r, amount, dx, dz) {
    const row = Math.round((x - this.firstRow) / ROW), col = Math.round((z - this.firstZ) / GAP), reach = Math.ceil(r / GAP) + 1, L = Math.hypot(dx, dz) || 1;
    for (let a = row - 1 - Math.floor(r / ROW); a <= row + 1 + Math.floor(r / ROW); a++) for (let b = col - reach; b <= col + reach; b++) {
      const i = a * this.perRow + b; if (a < 0 || b < 0 || b >= this.perRow || i >= this.count) continue;
      const d = Math.hypot(this.x[i] - x, this.z[i] - z); if (d > r || this.flat[i] >= 1) continue;
      this.flat[i] = Math.min(1, this.flat[i] + amount * (1 - (0.5 * d) / r)); this.fx[i] = dx / L; this.fz[i] = dz / L; this.changed.add(i);
    }
  }
  get damaged() { let n = 0; for (let i = 0; i < this.count; i++) if (this.eaten[i] > 0.25 || this.flat[i] > 0.45) n++; return n; }
  regrow() { for (let i = 0; i < this.count; i++) if (this.eaten[i] || this.flat[i]) { this.eaten[i] = this.flat[i] = 0; this.changed.add(i); } this.eatenKg = 0; }
}
