// Water in and on the ground: the Richards equation in one dimension with van Genuchten loam, rain water standing in and
// flowing along the furrows, and how strong wet soil is.
import { satVapour } from './air.js';
import { FIELD, standing } from './land.js';
import { SITE } from '../config.js';
export const LOAM = { r: 0.078, s: 0.43, alpha: 3.6, n: 1.56, Ks: 2.89e-6 }; // Carsel and Parrish; Ks = 10.4 mm/h
const m = 1 - 1 / LOAM.n;
export const LAYERS = 12, DZ = 0.05;
/** Furrows: water held back by clods and low spots (mean depth, m), fall along the furrow, Manning's roughness (all est.). */
export const FURROW = { hold: 0.012, slope: 0.003, manning: 0.045 };

export const saturation = (th) => Math.min(1, Math.max(1e-4, (th - LOAM.r) / (LOAM.s - LOAM.r)));
export function conductivity(th) {
  const S = saturation(th);
  return LOAM.Ks * Math.sqrt(S) * (1 - (1 - S ** (1 / m)) ** m) ** 2;
}
export function head(th) { // negative = suction, metres of water
  return -((saturation(th) ** (-1 / m) - 1) ** (1 / LOAM.n)) / LOAM.alpha;
}
/**
 * Suction drives water by the sum of conductivity over suction (Kirchhoff's integral, m2/s). A wet and a dry layer differ
 * a thousandfold in conductivity, so the mean of the two would let far too much through; the difference of this does not.
 */
const POINTS = 1500, PULL = new Float64Array(POINTS + 1); // evenly spaced in the cube root of the air-filled share
for (let i = 1, wet = (x) => LOAM.r + (LOAM.s - LOAM.r) * (1 - (1 - x) ** 3); i <= POINTS; i++) {
  const a = wet((i - 1) / POINTS), b = wet(i / POINTS);
  let K = 0; for (let j = 0; j < 8; j++) K += conductivity(a + ((j + 0.5) / 8) * (b - a)) / 8;
  PULL[i] = PULL[i - 1] + K * (head(b) - head(a));
}
export function pull(th) {
  const x = POINTS * (1 - Math.cbrt(1 - saturation(th))), i = Math.min(POINTS - 1, Math.floor(x));
  return PULL[i] + (PULL[i + 1] - PULL[i]) * (x - i);
}
/** Moisture left at a given suction in metres: 1 m is field capacity, 150 m is where plants wilt. */
const held = (suction) => LOAM.r + (LOAM.s - LOAM.r) * (1 + (LOAM.alpha * suction) ** LOAM.n) ** -m, CAPACITY = held(1), WILT = held(150);

/** Undrained strength in Pa of tilled loam: falls exponentially as it wets (engineering estimate). */
export const strength = (th) => 2500 * Math.exp(3.2 * (1 - saturation(th)));

/** FAO-56 reference evapotranspiration in m/s of water. */
export function et0(netRadiation, T, rh, u2) {
  const es = satVapour(T) / 1000, slope = (4098 * es) / (T + 237.3) ** 2, gamma = 0.665e-3 * 101.3 * Math.exp(-SITE.altitudeM / 8400); // kPa/K, less in thin air
  const Rn = Math.max(0, netRadiation) * 0.0036 * 0.9; // MJ/m2/h, less heat into the ground
  const mmPerHour = (0.408 * slope * Rn + gamma * (37 / (T + 273)) * u2 * es * (1 - rh)) / (slope + gamma * (1 + 0.34 * u2));
  return Math.max(0, mmPerHour) / 3.6e6;
}

/**
 * What a crop takes from the soil, next to the reference grass (FAO-56, chapters 7 and 9): `plants` drink through their leaves, more the more leaf there is, and the sun
 * dries the `bare` ground between them, which small plants leave open. Moist ground and plants together come to 1.2. `roots`: how deep they drink, in metres.
 */
export function thirst({ height, lai, roots }) {
  const plants = 0.15 + (Math.min(1.2, 1 + 0.1 * height) - 0.15) * (1 - Math.exp(-0.7 * lai)), cover = ((plants - 0.15) / 1.05) ** (1 + 0.5 * height);
  return { plants, bare: Math.min(1.2 - plants, 1.2 * (1 - cover)), roots };
}
const GRASS = { plants: 1, bare: 0, roots: 0.15 };

export class Soil {
  constructor(theta = 0.22) { this.reset(theta); }
  reset(theta = 0.22) {
    this.th = new Float64Array(LAYERS).fill(theta);
    this.pond = 0; // water on the ground, metres averaged over the field
    this.total = { rain: 0, runoff: 0, drained: 0, evaporated: 0 }; // metres of water, for the mass balance
  }
  get stored() { return this.th.reduce((a, b) => a + b * DZ, this.pond); }
  at(depth) { return this.th[Math.min(LAYERS - 1, Math.max(0, Math.floor(depth / DZ)))]; }
  /** Rates in m/s; `crop`: what thirst() gives for it. */
  step(seconds, rainRate, evapRate, crop = GRASS) {
    const n = Math.ceil(seconds / 20);
    for (let i = 0; i < n; i++) this.#sub(seconds / n, rainRate, evapRate, crop);
  }
  #sub(dt, rain, evap, { plants, bare, roots }) {
    const th = this.th, q = new Float64Array(LAYERS + 1), K = Array.from(th, conductivity), P = Array.from(th, pull);
    this.total.rain += rain * dt;
    // What bare ground can take: suction and gravity. The ridges drink the rain that falls on them, and what is too much
    // for them runs down into the furrow. There water soaks in and dries up all the time, but only where it stands.
    const { share } = standing(this.pond), dry = (PULL[POINTS] - P[0]) / (DZ / 2) + (LOAM.Ks + K[0]) / 2, ridges = Math.min(rain, dry) * (1 - share);
    const weight = share ? (LOAM.Ks * this.pond) / share / (DZ / 2) : 0; // the water's own pressure
    this.pond += (rain - ridges) * dt;
    let e = Math.min(this.pond, evap * share * dt); this.pond -= e; this.total.evaporated += e;
    const soak = Math.min(this.pond / dt, (dry + weight) * share); this.pond -= soak * dt;

    q[0] = ridges + soak;
    for (let i = 0; i < LAYERS - 1; i++) q[i + 1] = (P[i] - P[i + 1]) / DZ + (K[i] + K[i + 1]) / 2;
    q[LAYERS] = K[LAYERS - 1];
    for (let i = 0; i < LAYERS; i++) th[i] += (q[i] - q[i + 1]) * dt / DZ;
    this.total.drained += q[LAYERS] * dt;

    // Between the plants the sun dries the uppermost 10 cm: at full speed until 9 mm are gone, then more and more slowly (FAO-56)
    if (bare) { const top = [2 * Math.max(0, th[0] - LOAM.r), Math.max(0, th[1] - LOAM.r)], all = top[0] + top[1], out = evap * bare * (1 - share) * dt * Math.min(1, Math.max(0, (th[0] + th[1]) / 2 - LOAM.r) / (CAPACITY - 0.09 - LOAM.r)); if (all > 0) for (const i of [0, 1]) { e = Math.min((out * top[i]) / all, Math.max(0, th[i] - LOAM.r) * DZ); th[i] -= e / DZ; this.total.evaporated += e; } }
    // The crop takes water where its roots are, most of it near the top, and less once half of what they can use is gone (FAO-56)
    const deep = Math.min(LAYERS, Math.max(2, Math.round((4 * roots) / DZ))); let sum = 0, use = 0; const w = Array.from(th, (t, i) => { if (i >= deep) return 0; const a = Math.min(1, Math.max(0, (t - WILT) / (CAPACITY - WILT))), near = Math.exp((-i * DZ) / roots); use += a / deep; sum += a * near; return a * near; });
    const want = evap * plants * (1 - share) * dt * Math.min(1, use / 0.5);
    if (sum > 0) for (let i = 0; i < LAYERS; i++) { e = Math.min((want * w[i]) / sum, Math.max(0, th[i] - WILT) * DZ); th[i] -= e / DZ; this.total.evaporated += e; }

    // Overfull layers push the surplus up
    for (let i = LAYERS - 1; i >= 0; i--) {
      const over = th[i] - LOAM.s;
      if (over > 0) { th[i] = LOAM.s; if (i) th[i - 1] += over; else this.pond += over * DZ; }
    }
    // What the clods can't hold back flows out along the furrow, at Manning's speed for its depth
    const over = this.pond - FURROW.hold;
    if (over > 0) {
      const speed = (over / standing(this.pond).share) ** (2 / 3) * Math.sqrt(FURROW.slope) / FURROW.manning, away = over * Math.min(1, (speed * dt) / FIELD.size);
      this.pond -= away; this.total.runoff += away;
    }
  }
}
