// Wind near the ground: log-law mean profile plus gusts with the Kaimal turbulence spectrum.
const KAPPA = 0.41, N = 28, TWO_PI = 2 * Math.PI, ZREF = 1.4;

export class Wind {
  constructor(cropHeight, rnd = Math.random) {
    this.h = cropHeight; this.d = 0.67 * cropHeight; this.z0 = 0.1 * cropHeight;
    this.U10 = 0; this.fromDeg = 0;
    const lo = Math.log(0.003), step = (Math.log(3) - lo) / (N - 1);
    this.comp = Array.from({ length: N }, (_, i) => {
      const f = Math.exp(lo + i * step); // reduced frequency n z / U
      return {
        f, pu: rnd() * TWO_PI, pv: rnd() * TWO_PI, pw: rnd() * TWO_PI,
        au: Math.sqrt(2 * step * (105 * f) / Math.pow(1 + 33 * f, 5 / 3)),
        av: Math.sqrt(2 * step * (17 * f) / Math.pow(1 + 9.5 * f, 5 / 3)),
        aw: Math.sqrt(2 * step * (2.1 * f) / (1 + 5.3 * Math.pow(f, 5 / 3))),
      };
    });
  }
  set(U10, fromDeg) { this.U10 = U10; this.fromDeg = fromDeg; }
  get uStar() { return (KAPPA * this.U10) / Math.log((10 - this.d) / this.z0); }
  /** Unit vector the wind blows towards (+x east, +z south). */
  get dir() { const a = this.fromDeg * Math.PI / 180; return { x: -Math.sin(a), z: Math.cos(a) }; }
  mean(z) {
    const log = (y) => (this.uStar / KAPPA) * Math.log((y - this.d) / this.z0);
    return z >= this.h ? log(z) : log(this.h) * Math.exp(-2 * (1 - Math.max(z, 0) / this.h));
  }
  step(dt) {
    const k = (TWO_PI * this.mean(ZREF)) / ZREF * dt;
    for (const c of this.comp) { c.pu = (c.pu + c.f * k) % TWO_PI; c.pv = (c.pv + c.f * k) % TWO_PI; c.pw = (c.pw + c.f * k) % TWO_PI; }
  }
  /** Gust along (u), across (v) and up (w), `tau` seconds from now. */
  gust(tau = 0) {
    const w = (TWO_PI * this.mean(ZREF)) / ZREF * tau, us = this.uStar;
    let u = 0, v = 0, up = 0;
    for (const c of this.comp) { u += c.au * Math.cos(c.pu + c.f * w); v += c.av * Math.cos(c.pv + c.f * w); up += c.aw * Math.cos(c.pw + c.f * w); }
    return { u: u * us, v: v * us, w: up * us };
  }
  /** Wind vector at height z, given a gust sample (y is up). */
  at(z, g = this.gust()) {
    const m = this.mean(z), s = Math.min(1, m / Math.max(this.mean(ZREF), 1e-6)), d = this.dir;
    const u = m + g.u * s, v = g.v * s;
    return { x: d.x * u - d.z * v, y: (g.w ?? 0) * s * Math.min(1, z / ZREF), z: d.z * u + d.x * v };
  }
}
