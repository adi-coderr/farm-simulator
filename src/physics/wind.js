// Wind near the ground: a mean profile for low crop, slower air behind tall maize, and gusts with the Kaimal spectra.
const KAPPA = 0.41, N = 32, TWO_PI = 2 * Math.PI;
const RECOVERY = 15; // plant heights for the wind to win back 63 percent of what a tall stand took (est.)

/** Air over and inside a crop of height h, for 1 m/s of wind at 10 m: friction velocity, mean speed, size of the gusts. */
function surface(h) {
  const d = 0.67 * h, z0 = 0.1 * h, us = KAPPA / Math.log((10 - d) / z0), log = (z) => (us / KAPPA) * Math.log((z - d) / z0);
  const inside = (z) => Math.exp(-2 * (1 - Math.max(z, 0) / h));
  // Gusts keep their strength down to twice the crop's height, and lose a fifth of it at the top of the leaves
  return { h, d, us, inside, mean: (z) => (z >= h ? log(z) : log(h) * inside(z)), gust: (z) => us * (z >= h ? Math.min(1, 0.82 + (0.18 * (z - h)) / h) : 0.82 * inside(z)) };
}

export const LOW = surface(0.45); // low crop: the neighbours', and the usual ground for formulas that ask for the wind

export class Wind {
  /**
   * `stands`: blocks of tall crop { x0, x1, z0, z1, h } that shelter the Fertobots, which are at `spots`. This is the air
   * over all of them: `lee` is their mean shelter, and gusts are timed at `home`, the middle between them. The wind at one
   * of them is a LocalWind.
   */
  constructor(cropHeight, rnd = Math.random, stands = [], spots = [{ x: 0, z: 0 }]) {
    this.spots = spots; this.home = { x: 0, z: 0 }; this.moves = 0; this.over(cropHeight); this.stands = stands; this.tall = stands.length ? surface(stands[0].h) : null;
    this.U10 = 0; this.fromDeg = 0; this.lee = 0;
    const lo = Math.log(0.001), step = (Math.log(3) - lo) / (N - 1);
    this.comp = Array.from({ length: N }, (_, i) => {
      const f = Math.exp(lo + i * step); // height / length of the gust
      const au = Math.sqrt(2 * step * (105 * f) / Math.pow(1 + 33 * f, 5 / 3)), aw = Math.sqrt(2 * step * (2.1 * f) / (1 + 5.3 * Math.pow(f, 5 / 3)));
      const down = Math.min(0.95 * aw, (2 * step * 14 * f) / Math.pow(1 + 9.6 * f, 2.4) / au); // fast air comes down from above, slow air rises
      return { f, au, down, up: Math.sqrt(aw * aw - down * down), av: Math.sqrt(2 * step * (17 * f) / Math.pow(1 + 9.5 * f, 5 / 3)), pu: rnd() * TWO_PI, pv: rnd() * TWO_PI, pw: rnd() * TWO_PI };
    });
  }
  /** The crop under it is this high now. Its gusts are timed at the height of the panel, but above a tall crop where they roll along its tops (Raupach). */
  over(h) { this.h = h; this.crop = surface(h); this.ref = Math.max(1.4, 1.5 * h); this.wave = TWO_PI / (this.ref - this.crop.d); this.filters = new Map(); }
  set(U10, fromDeg) { this.U10 = U10; if (fromDeg !== this.fromDeg || !this.moves) { this.fromDeg = fromDeg; this.moved(); } }
  /** The wind has turned, or Fertobots stand somewhere else now: find their shelter again. */
  moved() {
    const n = this.spots.length, sum = (f) => this.spots.reduce((s, p) => s + f(p), 0) / n;
    this.moves++; this.home.x = sum((p) => p.x); this.home.z = sum((p) => p.z); this.lee = sum((p) => this.shelter(p));
  }
  get uStar() { return this.crop.us * this.U10; }
  /** Unit vector the wind blows towards (+x east, +z south). */
  get dir() { return heading(this.fromDeg); }
  /** Mean speed that carries the gusts across the field. */
  get speed() { return this.mean(this.ref); }
  /** Mean speed 2 m above low crop, whatever grows here: what the formula for drying asks for (FAO-56). */
  get drying() { return this.mean(2, this.lee, LOW); }

  /** 0 in the open, 1 right behind the maize. Wind wanders about 15 degrees to each side, so nearby directions count too. */
  shelter(spot) {
    let sum = 0, all = 0;
    for (let off = -30; off <= 30; off += 5) {
      const w = Math.exp(-0.5 * (off / 15) ** 2), d = heading(this.fromDeg + off); let far = Infinity; all += w;
      for (const s of this.stands) far = Math.min(far, upwind(s, d, spot));
      if (far < Infinity) sum += w * Math.exp(-far / (RECOVERY * this.tall.h));
    }
    return sum / all;
  }
  /** Mean speed at height z. */
  mean(z, lee = this.lee, crop = this.crop) { const open = crop.mean(z); return this.U10 * (lee ? open - lee * (open - this.tall.mean(z)) : open); }
  /** Strength of the gusts at height z. Behind the maize the air is slower but stirred up by the leaves. */
  stir(z, lee = this.lee) { const { crop, tall } = this; return this.U10 * (lee ? (1 - lee) * crop.gust(z) + lee * 0.82 * tall.us * (z >= crop.h ? 1 : crop.inside(z)) : crop.gust(z)); }

  step(dt) {
    const k = this.wave * this.speed * dt;
    for (const c of this.comp) { c.pu = (c.pu + c.f * k) % TWO_PI; c.pv = (c.pv + c.f * k) % TWO_PI; c.pw = (c.pw + c.f * k) % TWO_PI; }
  }
  /**
   * Gust along (u), across (v) and up (w), for a strength of 1, in the air now `upwind` metres before `home`.
   * Something `size` metres wide does not feel gusts much smaller than itself as one push (Vickery).
   */
  gust(upwind = 0, size = 0) {
    let soft = this.filters.get(size); if (!soft) this.filters.set(size, (soft = this.comp.map((c) => 1 / (1 + Math.pow((c.f * this.wave * size) / Math.PI, 4 / 3)))));
    const k = this.wave * upwind; let u = 0, v = 0, w = 0;
    this.comp.forEach((c, i) => { const s = soft[i], along = Math.cos(c.pu + c.f * k); u += s * c.au * along; v += s * c.av * Math.cos(c.pv + c.f * k); w += s * (c.up * Math.cos(c.pw + c.f * k) - c.down * along); });
    return { u, v, w };
  }
  /** Wind vector at height z, given a gust sample (y is up). */
  at(z, g = this.gust(), lee = this.lee) {
    const s = this.stir(z, lee), d = this.dir, u = this.mean(z, lee) + g.u * s, v = g.v * s;
    return { x: d.x * u - d.z * v, y: g.w * s, z: d.z * u + d.x * v };
  }
}

/** The wind where one Fertobot stands: the gusts that cross the whole field, sooner or later than elsewhere, and its own shelter. */
export class LocalWind {
  constructor(wind, spot) { this.wind = wind; this.spot = spot; this.seen = -1; this.shade = 0; }
  get lee() { const { wind } = this; if (this.seen !== wind.moves) { this.seen = wind.moves; this.shade = wind.shelter(this.spot); } return this.shade; }
  get speed() { return this.wind.speed; }
  mean(z) { return this.wind.mean(z, this.lee); }
  gust(upwind = 0, size = 0) { const { dir, home } = this.wind, { x, z } = this.spot; return this.wind.gust(upwind - (x - home.x) * dir.x - (z - home.z) * dir.z, size); }
  at(z, g = this.gust()) { return this.wind.at(z, g, this.lee); }
}

const heading = (fromDeg) => { const a = (fromDeg * Math.PI) / 180; return { x: -Math.sin(a), z: Math.cos(a) }; };
/** Metres from a place against the wind to the nearest side of a block, or Infinity if the wind misses it. */
function upwind(s, d, { x, z }) {
  let near = 0, far = Infinity;
  for (const [a, b, k] of [[s.x0 - x, s.x1 - x, -d.x], [s.z0 - z, s.z1 - z, -d.z]]) {
    if (Math.abs(k) < 1e-9) { if (a > 0 || b < 0) return Infinity; continue; }
    near = Math.max(near, Math.min(a / k, b / k)); far = Math.min(far, Math.max(a / k, b / k));
  }
  return near <= far ? near : Infinity;
}
