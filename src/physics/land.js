// The shape of the land, shared by the physics and the picture. (0, 0) is where the first Fertobot stands at first, dug in at
// the north-west corner of the field; the crop runs away to the south (+z) and east (+x). Heights are in metres.
export const FIELD = { x0: -1.1, z0: -1.1, size: 34 }, ROW = 0.75, RIDGE = 0.12, PATH_Y = -0.055, PATH_WIDTH = 3.5;
const NEAR = FIELD.x0 - PATH_WIDTH - 1.25, FAR = FIELD.x0 + FIELD.size + PATH_WIDTH + 1.25;
/** The neighbours' maize, west and east of the field: taller than the Fertobot, so it takes the wind. */
export const MAIZE = [{ x0: NEAR - 20, x1: NEAR, z0: -4.6, z1: 40, h: 1.8 }, { x0: FAR, x1: FAR + 12, z0: -2, z1: 34, h: 1.8 }];
/** The farmhouse beyond the northern field. The Wi-Fi router is in it. */
export const HOUSE = { x: -15.5, z: -46 };
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bump = (x, mid, half) => Math.exp(-(((x - mid) / half) ** 2));

export const APART = 2.2; // metres kept between two Fertobots, so that animals can pass and the sensors see something else
const EDGE = 1.1, middle = FIELD.x0 + FIELD.size / 2; // the Fertobot is dug in at least this far inside the field
/**
 * The spot nearest to a point where the Fertobot can stand: inside the field, in a furrow, so between two rows of plants.
 * `yaw` is the way it looks, 0 along +z: across the field, towards its middle. In the middle it looks south, which gives
 * the panel most sun.
 */
export function standAt(x, z) {
  const lo = FIELD.x0 + EDGE, hi = FIELD.x0 + FIELD.size - EDGE, keep = (t) => Math.min(hi, Math.max(lo, t));
  const X = Math.min(Math.floor(hi / ROW), Math.round(keep(x) / ROW)) * ROW + 0, Z = keep(z) + 0;
  return { x: X, z: Z, yaw: Math.hypot(middle - X, middle - Z) < 3 ? 0 : Math.atan2(middle - X, middle - Z) };
}

/** Where one more Fertobot is most use: the place farthest from those that stand in the field already. */
export function standNext(spots) {
  let best = null, most = -1;
  for (const u of [0, 1, 0.5, 0.25, 0.75]) for (const w of [0, 1, 0.5, 0.25, 0.75]) { // corners first, then the middle and the sides
    const p = standAt(FIELD.x0 + u * FIELD.size, FIELD.z0 + w * FIELD.size), d = Math.min(99, ...spots.map((s) => Math.hypot(p.x - s.x, p.z - s.z))); if (d > most + 0.6) { most = d; best = p; }
  }
  return best;
}

/**
 * A place on the edge of the field, `s` metres clockwise from the north-west corner: where it is, which way is into the
 * field, which way is clockwise, and the side (0 north, 1 east, 2 south, 3 west).
 */
export function edgeAt(s) {
  const L = FIELD.size, at = ((s % (4 * L)) + 4 * L) % (4 * L), side = Math.min(3, Math.floor(at / L)), u = at - side * L, a = FIELD.x0, b = FIELD.z0;
  const [x, z] = [[a + u, b], [a + L, b + u], [a + L - u, b + L], [a, b + L - u]][side], round = [{ x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }, { x: 0, z: -1 }][side];
  return { x, z, u, side, round, into: { x: -round.z + 0, z: round.x + 0 } };
}
/** The place on the edge nearest to a point, in metres clockwise, kept a little away from the corners. */
export function nearestEdge(x, z, corner = 1) {
  const L = FIELD.size, u = x - FIELD.x0, w = z - FIELD.z0, keep = (t) => Math.min(L - corner, Math.max(corner, t));
  const d = [w, L - u, L - w, u].map((q, i) => Math.abs(q) + Math.max(0, -[u, w, u, w][i], [u, w, u, w][i] - L)), side = d.indexOf(Math.min(...d));
  return side * L + keep([u, w, L - u, L - w][side]);
}

/**
 * Rain water standing in the field, from its mean depth over the whole field in metres. It lies in the furrows only:
 * `share` of the ground is under water, `deep` is the depth in the middle of a furrow and `level` the height of its surface.
 */
export function standing(mean) {
  if (mean <= 0) return { share: 0, deep: 0, level: -0.35 * RIDGE };
  const want = (2 * Math.PI * mean) / RIDGE; let deep = RIDGE / 2 + mean, share = 1; // over the crests
  if (want < Math.PI) { // sin a - a cos a is the area under water in a cosine furrow, wet from -a to a
    let lo = 0, hi = Math.PI; for (let i = 0; i < 32; i++) { const a = (lo + hi) / 2; if (Math.sin(a) - a * Math.cos(a) < want) lo = a; else hi = a; }
    share = lo / Math.PI; deep = (RIDGE * (1 - Math.cos(lo))) / 2;
  }
  return { share, deep, level: deep - 0.35 * RIDGE };
}

/** Metres outside the field's edge; negative inside it. */
export const outside = (x, z) => Math.max(FIELD.x0 - x, x - FIELD.x0 - FIELD.size, FIELD.z0 - z, z - FIELD.z0 - FIELD.size);

/** Height of the ground, with Fertobots at `spots`. */
export function groundHeight(x, z, spots) {
  const d = outside(x, z);
  if (d < 0.35) { // ridges under the crop rows, level where a stand is dug in
    let close = 1; for (const s of spots) { const dx = x - s.x, dz = z - s.z; if (dx < 0.42 && dx > -0.42 && dz < 0.42 && dz > -0.42) close = Math.min(close, Math.hypot(dx, dz)); }
    const k = smooth(-0.35, 0.2, -d), near = smooth(0.16, 0.42, close);
    const ridge = 0.5 - 0.5 * Math.cos((2 * Math.PI * x) / ROW);
    const clods = 0.012 * (Math.sin(x * 21 + Math.sin(z * 9) * 2) * Math.sin(z * 17 + x * 5));
    return k * near * ((ridge - 0.35) * RIDGE + clods) + (1 - near) * 0.006 + (1 - k) * PATH_Y;
  }
  // Cart path with two wheel ruts, a grassy bank, then the neighbours' land
  const rough = 0.006 * Math.sin(x * 7.1 + z * 3.3) * Math.sin(z * 5.7 - x * 2.9), r = Math.hypot(x - 16, z - 16);
  const path = PATH_Y + rough - 0.03 * (bump(d, 1.1, 0.16) + bump(d, 2.4, 0.16)), bank = 0.2 * bump(d, PATH_WIDTH + 0.45, 0.34);
  const roll = smooth(70, 420, r) * (2.2 * Math.sin(x * 0.0131 + 1) * Math.sin(z * 0.0117 + 2) + 1.1 * Math.sin(x * 0.031 + z * 0.023));
  return path + bank + 0.03 * smooth(PATH_WIDTH + 0.4, PATH_WIDTH + 1.2, d) + roll;
}
