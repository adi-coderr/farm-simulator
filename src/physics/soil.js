// Water in the ground: 1-D Richards equation with van Genuchten loam, plus how strong wet soil is.
import { satVapour } from './air.js';
export const LOAM = { r: 0.078, s: 0.43, alpha: 3.6, n: 1.56, Ks: 2.89e-6 }; // Carsel and Parrish; Ks = 10.4 mm/h
const m = 1 - 1 / LOAM.n;
export const LAYERS = 12, DZ = 0.05, POND_MAX = 0.012;

export const saturation = (th) => Math.min(1, Math.max(1e-4, (th - LOAM.r) / (LOAM.s - LOAM.r)));
export function conductivity(th) {
  const S = saturation(th);
  return LOAM.Ks * Math.sqrt(S) * (1 - (1 - S ** (1 / m)) ** m) ** 2;
}
export function head(th) { // negative = suction, metres of water
  const S = Math.min(saturation(th), 0.9999);
  return -((S ** (-1 / m) - 1) ** (1 / LOAM.n)) / LOAM.alpha;
}
/** Undrained strength in Pa of tilled loam: falls exponentially as it wets (engineering estimate). */
export const strength = (th) => 2500 * Math.exp(3.2 * (1 - saturation(th)));

/** FAO-56 reference evapotranspiration in m/s of water. */
export function et0(netRadiation, T, rh, u2) {
  const es = satVapour(T) / 1000, slope = (4098 * es) / (T + 237.3) ** 2, gamma = 0.066;
  const Rn = Math.max(0, netRadiation) * 0.0036 * 0.9; // MJ/m2/h, less heat into the ground
  const mmPerHour = (0.408 * slope * Rn + gamma * (37 / (T + 273)) * u2 * es * (1 - rh)) / (slope + gamma * (1 + 0.34 * u2));
  return Math.max(0, mmPerHour) / 3.6e6;
}

export class Soil {
  constructor(theta = 0.22) { this.reset(theta); }
  reset(theta = 0.22) {
    this.th = new Float64Array(LAYERS).fill(theta);
    this.pond = 0;
    this.total = { rain: 0, runoff: 0, drained: 0, evaporated: 0 }; // metres of water, for the mass balance
  }
  get stored() { return this.th.reduce((a, b) => a + b * DZ, this.pond); }
  at(depth) { return this.th[Math.min(LAYERS - 1, Math.max(0, Math.floor(depth / DZ)))]; }
  step(seconds, rainRate, evapRate) { // rates in m/s
    const n = Math.ceil(seconds / 20);
    for (let i = 0; i < n; i++) this.#sub(seconds / n, rainRate, evapRate);
  }
  #sub(dt, rain, evap) {
    const th = this.th, q = new Float64Array(LAYERS + 1);
    this.total.rain += rain * dt;
    this.pond += rain * dt;
    let e = Math.min(this.pond, evap * dt);
    this.pond -= e; this.total.evaporated += e;
    const left = evap * dt - e;

    const K = Array.from(th, conductivity), h = Array.from(th, head);
    // Suction and gravity pull water in, limited by what is there and what fits
    q[0] = Math.min(this.pond / dt, 0.5 * (LOAM.Ks + K[0]) * ((this.pond - h[0]) / (DZ / 2) + 1));
    for (let i = 0; i < LAYERS - 1; i++) q[i + 1] = 0.5 * (K[i] + K[i + 1]) * ((h[i] - h[i + 1]) / DZ + 1);
    q[LAYERS] = K[LAYERS - 1];
    this.pond -= q[0] * dt;
    for (let i = 0; i < LAYERS; i++) th[i] += (q[i] - q[i + 1]) * dt / DZ;
    this.total.drained += q[LAYERS] * dt;

    // Roots and surface drying, weighted to the top and throttled when dry
    let wsum = 0; for (let i = 0; i < LAYERS; i++) wsum += Math.exp(-i / 3);
    for (let i = 0; i < LAYERS; i++) {
      const stress = Math.min(1, saturation(th[i]) / 0.35);
      e = Math.min((left * Math.exp(-i / 3) / wsum) * stress, Math.max(0, th[i] - LOAM.r - 0.005) * DZ);
      th[i] -= e / DZ; this.total.evaporated += e;
    }
    // Overfull layers push the surplus up; a full surface pond runs off
    for (let i = LAYERS - 1; i >= 0; i--) {
      const over = th[i] - LOAM.s;
      if (over > 0) { th[i] = LOAM.s; if (i) th[i - 1] += over; else this.pond += over * DZ; }
    }
    if (this.pond > POND_MAX) { this.total.runoff += this.pond - POND_MAX; this.pond = POND_MAX; }
  }
}
