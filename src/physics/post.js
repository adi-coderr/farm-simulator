// The Fertobot as two linked bodies: the stand, held only by the soil around its legs, and the pipe above it,
// which bends. Tilts are rotation vectors (x, z). The stand turns about a pivot half-way down the buried legs,
// where a short rigid pile turns. The pipe is a "pseudo-rigid-body" cantilever: a stiff link on a spring hinge
// that gives the same top movement as beam theory.
import { PRODUCT as P } from '../config.js';
import { G } from './air.js';
import { standAt } from './land.js';
import { strength, LAYERS, DZ } from './soil.js';

const DEG = Math.PI / 180, DT = 0.001;
export const PIPE_BASE = P.stand.height;
export const PIPE_FOOT = PIPE_BASE + P.collar.bottomHeight, PIPE_HEAD = PIPE_FOOT + P.pipe.length;
export const PIPE_TOP = PIPE_HEAD + P.collar.topHeight;
export const PANEL_Y = PIPE_TOP + P.panel.mountGap;
export const ARM_Y = PIPE_BASE + P.arm.height;

// Bending: hinge at 0.8517 of the length from the top, spring 2.65 * 0.8517 * E I / L (Howell)
const ro = P.pipe.outerDiameter / 2, ri = ro - P.pipe.wall;
export const PIPE_I = (Math.PI / 4) * (ro ** 4 - ri ** 4);
export const HINGE = PIPE_HEAD - 0.8517 * P.pipe.length;
export const BEND_K = (2.65 * 0.8517 * P.pipe.stiffness * PIPE_I) / P.pipe.length;
const BEND_DAMPING = 0.03;

const PIPE_MASS = Math.PI * (ro ** 2 - ri ** 2) * P.pipe.density * P.pipe.length, SLICES = 8;
export const MASSES = [
  [P.stand.mass, P.stand.height * 0.5], [P.electronicsMass, PIPE_BASE + 0.18],
  ...Array.from({ length: SLICES }, (_, i) => [PIPE_MASS / SLICES, PIPE_FOOT + ((i + 0.5) / SLICES) * P.pipe.length]),
  [P.arm.mass, ARM_Y], [P.panel.mass, PANEL_Y],
];
export const TOTAL_MASS = MASSES.reduce((a, [w]) => a + w, 0);
const lower = MASSES.filter(([, y]) => y < HINGE), upper = MASSES.filter(([, y]) => y >= HINGE);
const sum = (list, f) => list.reduce((a, [m, y]) => a + f(m, y), 0);
const M_UP = sum(upper, (m) => m), S_UP = sum(upper, (m, y) => m * (y - HINGE)), J_UP = sum(upper, (m, y) => m * (y - HINGE) ** 2);
const M_LOW = sum(lower, (m) => m), Y_LOW = sum(lower, (m, y) => m * y) / M_LOW;

const v = (x, y, z) => ({ x, y, z });
const cross = (a, b) => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.hypot(a.x, a.y, a.z);
/** Rotate p by the rotation vector (r.x, 0, r.z). */
function turn(r, p) {
  const a = Math.hypot(r.x, r.z); if (a < 1e-9) return { ...p };
  const k = v(r.x / a, 0, r.z / a), c = Math.cos(a), s = Math.sin(a), kp = cross(k, p), kd = dot(k, p) * (1 - c);
  return v(p.x * c + kp.x * s + k.x * kd, p.y * c + kp.y * s, p.z * c + kp.z * s + k.z * kd);
}

/**
 * Force on a flat, nearly square plate, every 10 degrees between wind and plate: pressure coefficient, and how far
 * ahead of the middle it acts (share of the length). Read from published wind-tunnel curves: it peaks near 40 degrees,
 * where air stops following the back of the plate, and settles at 1.17 face-on.
 */
const PLATE = [[0, 0.25], [0.45, 0.2], [0.9, 0.17], [1.25, 0.13], [1.45, 0.08], [1.25, 0.06], [1.18, 0.045], [1.16, 0.03], [1.16, 0.015], [1.17, 0]];
export function plateForce(sinA) {
  const a = (Math.asin(Math.min(1, Math.abs(sinA))) / DEG) / 10, i = Math.min(8, Math.floor(a)), t = a - i;
  return { cn: PLATE[i][0] + (PLATE[i + 1][0] - PLATE[i][0]) * t, ahead: PLATE[i][1] + (PLATE[i + 1][1] - PLATE[i][1]) * t };
}
const EDGE_CD = 1; // square front edge of the panel's frame, for the part of the wind that runs along the glass
export const SPREAD = Math.sqrt(P.panel.width * P.panel.depth); // gusts much smaller than this do not push the panel as one
const CYLINDER_CD = 1.2 * 0.7; // smooth cylinder, less the air that slips past the ends of one only 10 widths long
const ARM_AREA = 0.0126, STAND_AREA = 0.046;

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
  return lateral + 4 * skin * (P.stand.width - b) / 2;            // one pair pulls up, the other pushes down
}

export class Post {
  /** `spot`: where it stands and which way it faces. */
  constructor(spot = standAt(0, 0)) { this.spot = spot; this.depth = 0.35; this.tiltDeg = P.panel.tiltDeg; this.reset(); }
  reset() {
    this.phi = { x: 0, z: 0 }; this.w = { x: 0, z: 0 };   // stand
    this.top = { x: 0, z: 0 }; this.wt = { x: 0, z: 0 };  // pipe above the hinge
    this.slip = YIELD.map(() => ({ x: 0, z: 0 }));
    this.worst = 0; this.push = null; this.touch = []; this.acc = 0; this.sway = 0;
    this.demand = 0; this.peak = 0; this.capacity = 1;
    this.forces = { panel: v(0, 0, 0), pipe: v(0, 0, 0), pipeY: 0.9 };
  }
  get lean() { return Math.hypot(this.phi.x, this.phi.z); }
  get fallen() { return this.lean > 0.9; }
  /** How far the pipe is bent, as the turn of its hinge. */
  get bend() { return { x: this.top.x - this.phi.x, z: this.top.z - this.phi.z }; }
  /** Where a point fixed to the Fertobot (metres from its foot, before leaning) is on the farm now. */
  place(p) { const q = this.offset(p); return v(this.spot.x + q.x, q.y, this.spot.z + q.z); }
  /** The same, still measured from its foot. */
  offset(p) {
    const below = this.depth / 2;
    if (p.y < HINGE) { const q = turn(this.phi, v(p.x, p.y + below, p.z)); q.y -= below; return q; }
    const h = turn(this.phi, v(0, HINGE + below, 0)), q = turn(this.top, v(p.x, p.y - HINGE, p.z));
    return v(h.x + q.x, h.y + q.y - below, h.z + q.z);
  }
  /** Product axes (x right, y up, z front) turned to the compass heading, before any lean. */
  heading(p) { const c = Math.cos(this.spot.yaw), s = Math.sin(this.spot.yaw); return v(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
  get panelNormal() { const t = this.tiltDeg * DEG; return turn(this.top, this.heading(v(0, Math.cos(t), Math.sin(t)))); }
  /** Shove: N newtons at most, over 0.3 s, at a height, along a horizontal unit direction. */
  shove(N, height, dir) { this.push = { N, height, dir, t: 0 }; }

  /** `wind` has moved on by dt already, so each small step looks back at the air that was passing then. */
  step(dt, wind, rho, soilTheta) {
    this.capacity = soilCapacity(soilTheta, this.depth);
    this.acc = Math.min(this.acc + dt, 0.05);
    let most = 0, gust = null, n = 0;
    while (this.acc >= DT) { this.acc -= DT; if (n++ % 4 === 0) gust = wind.gust(-wind.speed * this.acc, SPREAD); this.#sub(wind, gust, rho); most = Math.max(most, this.demand); }
    this.peak = Math.max(most, this.peak * Math.exp(-dt / 4));
    const at = this.offset(v(0, PANEL_Y, 0));
    this.sway = Math.max(Math.hypot(at.x, at.z), this.sway * Math.exp(-dt / 1.5));
  }

  #sub(wind, gust, rho) {
    const below = this.depth / 2, l1 = HINGE + below;
    const w1 = v(this.w.x, 0, this.w.z), w2 = v(this.wt.x, 0, this.wt.z);
    const arm1 = turn(this.phi, v(0, l1, 0)), vHinge = cross(w1, arm1);
    const t1 = v(0, 0, 0), t2 = v(0, 0, 0); // torque about the pivot, and about the hinge
    const low = (r, F) => { const t = cross(r, F); t1.x += t.x; t1.z += t.z; };
    const high = (r, F) => { low(arm1, F); const t = cross(r, F); t2.x += t.x; t2.z += t.z; };
    const apply = (y, F) => (y < HINGE ? low(turn(this.phi, v(0, y + below, 0)), F) : high(turn(this.top, v(0, y - HINGE, 0)), F));
    /** Air speed past a point, less the point's own movement. */
    const airAt = (y) => {
      const up = y >= HINGE, r = up ? turn(this.top, v(0, y - HINGE, 0)) : turn(this.phi, v(0, y + below, 0));
      const u = cross(up ? w2 : w1, r), a = wind.at(Math.max(0, (up ? arm1.y + r.y : r.y) - below), gust);
      return v(a.x - u.x - (up ? vHinge.x : 0), a.y - u.y - (up ? vHinge.y : 0), a.z - u.z - (up ? vHinge.z : 0));
    };

    // Panel: pressure acts along its normal, ahead of centre toward the leading edge. The frame's edge adds drag along the glass
    const n = this.panelNormal, c0 = turn(this.top, v(0, PANEL_Y - HINGE, 0)), w = airAt(PANEL_Y), W = len(w);
    let Fp = v(0, 0, 0);
    if (W > 0.01) {
      const wn = dot(w, n), { cn, ahead } = plateForce(wn / W);
      const F = 0.5 * rho * W * W * P.panel.width * P.panel.depth * cn * Math.sign(wn);
      Fp = v(n.x * F, n.y * F, n.z * F);
      const along = v(w.x - wn * n.x, w.y - wn * n.y, w.z - wn * n.z), L = len(along) || 1;
      const side = turn(this.top, this.heading(v(1, 0, 0))), s = Math.min(1, Math.abs(dot(along, side)) / L), t = Math.sqrt(1 - s * s); // edge-on length the wind meets
      const e = (-ahead * (s * P.panel.width + t * P.panel.depth)) / L;
      high(v(c0.x + along.x * e, c0.y + along.y * e, c0.z + along.z * e), Fp);
      const k = 0.5 * rho * EDGE_CD * P.panel.thickness * (s * P.panel.depth + t * P.panel.width) * L, Fe = v(along.x * k, along.y * k, along.z * k);
      high(c0, Fe); Fp = v(Fp.x + Fe.x, Fp.y + Fe.y, Fp.z + Fe.z);
    }
    // Pipe, side arm and stand: drag of the wind that crosses them
    const axis = turn(this.top, v(0, 1, 0)), Fc = v(0, 0, 0); let my = 0, mf = 0;
    const drag = (y, cdA) => {
      const u = airAt(y), ua = dot(u, axis), p = v(u.x - ua * axis.x, u.y - ua * axis.y, u.z - ua * axis.z);
      const k = 0.5 * rho * cdA * len(p), F = v(p.x * k, p.y * k, p.z * k), N = len(F);
      apply(y, F); Fc.x += F.x; Fc.y += F.y; Fc.z += F.z; my += y * N; mf += N;
    };
    const dl = (PIPE_TOP - PIPE_BASE) / 6;
    for (let i = 0; i < 6; i++) drag(PIPE_BASE + (i + 0.5) * dl, CYLINDER_CD * P.pipe.outerDiameter * dl);
    drag(ARM_Y, ARM_AREA); drag(PIPE_BASE / 2, STAND_AREA);

    // Weight pulls a leaning post further over
    low(turn(this.phi, v(0, Y_LOW + below, 0)), v(0, -M_LOW * G, 0));
    high(turn(this.top, v(0, S_UP / M_UP, 0)), v(0, -M_UP * G, 0));
    if (this.push) {
      const s = this.push, F = s.N * Math.sin(Math.min(1, s.t / 0.3) * Math.PI);
      apply(s.height, v(s.dir.x * F, 0, s.dir.z * F));
      if ((s.t += DT) > 0.3) this.push = null;
    }
    for (const c of this.touch) apply(c.height, v(c.x, 0, c.z)); // an animal leaning on it
    this.forces = { panel: Fp, pipe: Fc, pipeY: mf > 1e-9 ? my / mf : 0.9 };

    // Ground stops a fall: stiff damped contact at the panel corners
    if (this.lean > 0.5) {
      const t = this.tiltDeg * DEG;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const lz = (sz * P.panel.depth) / 2;
        const r = turn(this.top, this.heading(v((sx * P.panel.width) / 2, PANEL_Y - HINGE - lz * Math.sin(t), lz * Math.cos(t))));
        const y = arm1.y + r.y - below; if (y >= 0) continue;
        const u = cross(w2, r); u.x += vHinge.x; u.y += vHinge.y; u.z += vHinge.z;
        const N = Math.max(0, -y * 2e4 - u.y * 250), f = (0.5 * N) / Math.max(Math.hypot(u.x, u.z), 0.05);
        high(r, v(-u.x * f, N, -u.z * f)); // friction 0.5 on soil
      }
    }

    // Soil: resistance fades for good as leaning works the legs loose
    this.worst = Math.max(this.worst, this.lean);
    const M = this.capacity * Math.min(1, Math.max(0.04, 1 - (this.worst - 0.12) / 0.5));
    let k = 0, sx = 0, sz = 0;
    this.slip.forEach((s, i) => {
      let qx = this.phi.x - s.x, qz = this.phi.z - s.z; const q = Math.hypot(qx, qz);
      if (q > YIELD[i]) { qx *= YIELD[i] / q; qz *= YIELD[i] / q; s.x = this.phi.x - qx; s.z = this.phi.z - qz; } else k += STIFF[i];
      sx += STIFF[i] * M * qx; sz += STIFF[i] * M * qz;
    });
    this.demand = Math.hypot(sx, sz);

    // Two coupled swings: [a11 a12; a12 a22] * acceleration = torque
    const a11 = sum(lower, (m, y) => m * (y + below) ** 2) + M_UP * l1 * l1, a12 = l1 * S_UP, a22 = J_UP, det = a11 * a22 - a12 * a12;
    const cs = 0.1 * Math.sqrt(Math.max(k * M, 50) * (a11 + 2 * a12 + a22)), cb = 2 * BEND_DAMPING * Math.sqrt(BEND_K * J_UP);
    for (const ax of ['x', 'z']) {
      const spring = BEND_K * (this.top[ax] - this.phi[ax]) + cb * (this.wt[ax] - this.w[ax]);
      const b1 = t1[ax] + spring - (ax === 'x' ? sx : sz) - cs * this.w[ax], b2 = t2[ax] - spring;
      this.w[ax] += ((b1 * a22 - b2 * a12) / det) * DT; this.wt[ax] += ((b2 * a11 - b1 * a12) / det) * DT;
    }
    for (const ax of ['x', 'z']) { this.phi[ax] += this.w[ax] * DT; this.top[ax] += this.wt[ax] * DT; }
  }
}
