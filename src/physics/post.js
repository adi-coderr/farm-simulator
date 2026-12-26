// The Fertobot as a rigid body held up only by the soil around its legs.
// Tilt is a rotation vector (x, z) about a pivot half-way down the buried legs, where a short rigid pile turns.
import { PRODUCT as P } from '../config.js';
import { G } from './air.js';
import { strength, LAYERS, DZ } from './soil.js';

const DEG = Math.PI / 180, DT = 0.001;
export const YAW = (180 - P.facingDeg) * DEG; // model faces +z (south); turn it to the compass heading
export const PIPE_BASE = P.stand.height;
export const PIPE_TOP = PIPE_BASE + P.collar.bottomHeight + P.pipe.length + P.collar.topHeight;
export const PANEL_Y = PIPE_TOP + P.panel.mountGap;
const PIPE_MASS = Math.PI * (P.pipe.outerDiameter - P.pipe.wall) * P.pipe.wall * P.pipe.density * P.pipe.length;
export const MASSES = [
  [P.stand.mass, P.stand.height * 0.5], [PIPE_MASS, (PIPE_BASE + PIPE_TOP) / 2],
  [P.electronicsMass, PIPE_BASE + 0.2], [P.arm.mass, PIPE_BASE + P.arm.height], [P.panel.mass, PANEL_Y],
];
export const TOTAL_MASS = MASSES.reduce((a, [w]) => a + w, 0);
const COM = MASSES.reduce((a, [w, y]) => a + w * y, 0) / TOTAL_MASS;

const v = (x, y, z) => ({ x, y, z });
const cross = (a, b) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.hypot(a.x, a.y, a.z);

/** Normal force coefficient of a flat plate at angle a to the wind (Rayleigh). */
export const plateCn = (sinA) => (sinA < 1e-4 ? 0 : 1 / (0.222 + 0.283 / sinA));
const CYLINDER_CD = 1.1;

// Soil around the legs yields bit by bit: parallel spring-sliders fitted to a hyperbolic curve.
const T50 = 0.008, YIELD = [0.15, 0.4, 1, 2.5, 6, 15].map((k) => k * T50);
const curve = (t) => t / (t + T50) / (YIELD.at(-1) / (YIELD.at(-1) + T50));
const slope = YIELD.map((t, i) => (curve(t) - (i ? curve(YIELD[i - 1]) : 0)) / (t - (i ? YIELD[i - 1] : 0)));
const STIFF = slope.map((s, i) => s - (slope[i + 1] ?? 0));

/** Largest overturning moment in N m the soil can resist, from the moisture of each layer. */
export function soilCapacity(th, depth) {
  const b = P.stand.legWidth, pivot = depth / 2;
  let lateral = 0, skin = 0;
  for (let i = 0; i < LAYERS; i++) {
    const top = i * DZ, h = Math.min(DZ, depth - top);
    if (h <= 0) break;
    const z = top + h / 2, su = strength(th[i]);
    const Np = Math.min(9, 3 + (17000 * z) / su + (0.5 * z) / b); // Matlock: weak at the surface, 9 at depth
    lateral += 4 * Np * su * b * Math.abs(z - pivot) * h;         // soil in front of and behind four legs
    skin += 0.5 * su * 4 * b * h;                                 // friction along one leg
  }
  return lateral + 4 * skin * (P.stand.width / 2);                // one pair pulls up, the other pushes down
}

export class Post {
  constructor() { this.depth = 0.35; this.tiltDeg = P.panel.tiltDeg; this.reset(); }
  reset() {
    this.phi = { x: 0, z: 0 }; this.w = { x: 0, z: 0 };
    this.slip = YIELD.map(() => ({ x: 0, z: 0 }));
    this.worst = 0; this.push = null; this.acc = 0;
    this.demand = 0; this.peak = 0; this.capacity = 1;
    this.forces = { panel: v(0, 0, 0), pipe: v(0, 0, 0), pipeY: 0.9 };
  }
  get lean() { return Math.hypot(this.phi.x, this.phi.z); }
  get fallen() { return this.lean > 0.9; }
  /** Rotate a vector fixed to the leaning body into world axes. */
  rotate(p) {
    const a = this.lean; if (a < 1e-9) return { ...p };
    const k = v(this.phi.x / a, 0, this.phi.z / a), c = Math.cos(a), s = Math.sin(a), kp = cross(k, p), kd = dot(k, p) * (1 - c);
    return v(p.x * c + kp.x * s + k.x * kd, p.y * c + kp.y * s, p.z * c + kp.z * s + k.z * kd);
  }
  /** Product axes (x right, y up, z front) turned to the compass heading, before any lean. */
  static heading(p) { const c = Math.cos(YAW), s = Math.sin(YAW); return v(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
  get panelNormal() { const t = this.tiltDeg * DEG; return this.rotate(Post.heading(v(0, Math.cos(t), Math.sin(t)))); }
  /** Shove: N newtons for 0.3 s at a height, along a horizontal unit direction. */
  shove(N, height, dir) { this.push = { N, height, dir, t: 0 }; }

  step(dt, wind, gust, rho, soilTheta) {
    this.capacity = soilCapacity(soilTheta, this.depth);
    this.acc = Math.min(this.acc + dt, 0.05);
    while (this.acc >= DT) { this.acc -= DT; this.#sub(wind, gust, rho); }
    this.peak = Math.max(this.demand, this.peak * Math.exp(-dt / 4));
  }

  #sub(wind, gust, rho) {
    const below = this.depth / 2, tau = v(0, 0, 0), omega = v(this.w.x, 0, this.w.z);
    const add = (r, F) => { const t = cross(r, F); tau.x += t.x; tau.z += t.z; };
    const arm = (p) => this.rotate(v(p.x, p.y + below, p.z)); // from the pivot, body point given above ground level
    const windAt = (r) => { const y = r.y - below, a = wind.at(y, gust), u = cross(omega, r); return v(a.x - u.x, -u.y, a.z - u.z); };

    // Panel: pressure acts along its normal, ahead of centre toward the leading edge (Rayleigh)
    const n = this.panelNormal, c0 = arm(v(0, PANEL_Y, 0)), w = windAt(c0), W = len(w);
    let Fp = v(0, 0, 0);
    if (W > 0.01) {
      const wn = dot(w, n), sinA = Math.abs(wn) / W, cosA = Math.sqrt(Math.max(0, 1 - sinA * sinA));
      const F = 0.5 * rho * W * W * P.panel.width * P.panel.depth * plateCn(sinA) * Math.sign(wn);
      Fp = v(n.x * F, n.y * F, n.z * F);
      const along = v(w.x - wn * n.x, w.y - wn * n.y, w.z - wn * n.z), L = len(along) || 1;
      const e = -(0.75 * cosA) / (4 + Math.PI * sinA) * P.panel.depth / L;
      add(v(c0.x + along.x * e, c0.y + along.y * e, c0.z + along.z * e), Fp);
    }
    // Pipe: cross-flow drag on six slices
    const axis = this.rotate(v(0, 1, 0)), dl = (PIPE_TOP - PIPE_BASE) / 6, Fc = v(0, 0, 0); let my = 0, mf = 0;
    for (let i = 0; i < 6; i++) {
      const y = PIPE_BASE + (i + 0.5) * dl, r = arm(v(0, y, 0)), u = windAt(r), ua = dot(u, axis);
      const p = v(u.x - ua * axis.x, u.y - ua * axis.y, u.z - ua * axis.z);
      const k = 0.5 * rho * CYLINDER_CD * P.pipe.outerDiameter * dl * len(p), F = v(p.x * k, p.y * k, p.z * k);
      add(r, F); Fc.x += F.x; Fc.y += F.y; Fc.z += F.z; my += y * len(F); mf += len(F);
    }
    // Weight pulls a leaning post further over
    add(arm(v(0, COM, 0)), v(0, -TOTAL_MASS * G, 0));
    if (this.push) {
      const s = this.push, F = s.N * Math.sin(Math.min(1, s.t / 0.3) * Math.PI);
      add(arm(v(0, s.height, 0)), v(s.dir.x * F, 0, s.dir.z * F));
      if ((s.t += DT) > 0.3) this.push = null;
    }
    this.demand = Math.hypot(tau.x, tau.z);
    this.forces = { panel: Fp, pipe: Fc, pipeY: mf > 1e-9 ? my / mf : 0.9 };

    // Ground stops a fall: stiff damped contact at the panel corners
    if (this.lean > 0.5) {
      const t = this.tiltDeg * DEG;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const lz = sz * P.panel.depth / 2;
        const r = arm(Post.heading(v(sx * P.panel.width / 2, PANEL_Y - lz * Math.sin(t), lz * Math.cos(t))));
        const y = r.y - below; if (y >= 0) continue;
        const u = cross(omega, r), N = Math.max(0, -y * 2e4 - u.y * 250), f = 0.5 * N / Math.max(Math.hypot(u.x, u.z), 0.05);
        add(r, v(-u.x * f, N, -u.z * f)); // friction 0.5 on soil
      }
    }

    // Soil: resistance fades for good as leaning works the legs loose
    this.worst = Math.max(this.worst, this.lean);
    const M = this.capacity * Math.min(1, Math.max(0.04, 1 - (this.worst - 0.12) / 0.5));
    let k = 0;
    this.slip.forEach((s, i) => {
      let qx = this.phi.x - s.x, qz = this.phi.z - s.z; const q = Math.hypot(qx, qz);
      if (q > YIELD[i]) { qx *= YIELD[i] / q; qz *= YIELD[i] / q; s.x = this.phi.x - qx; s.z = this.phi.z - qz; } else k += STIFF[i];
      tau.x -= STIFF[i] * M * qx; tau.z -= STIFF[i] * M * qz;
    });
    const J = MASSES.reduce((a, [m, y]) => a + m * (y + below) ** 2, 0), c = 0.1 * Math.sqrt(Math.max(k * M, 50) * J);
    this.w.x += ((tau.x - c * this.w.x) / J) * DT; this.w.z += ((tau.z - c * this.w.z) / J) * DT;
    this.phi.x += this.w.x * DT; this.phi.z += this.w.z * DT;
  }
}
