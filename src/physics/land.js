// The shape of the land, shared by the physics and the picture. The Fertobot stands at (0, 0), dug in at the
// north-west corner of the field; the crop runs away to the south (+z) and east (+x). Heights are in metres.
export const FIELD = { x0: -1.1, z0: -1.1, size: 34 }, ROW = 0.75, RIDGE = 0.12, PATH_Y = -0.055, PATH_WIDTH = 3.5;
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bump = (x, mid, half) => Math.exp(-(((x - mid) / half) ** 2));

/** Metres outside the field's edge; negative inside it. */
export const outside = (x, z) => Math.max(FIELD.x0 - x, x - FIELD.x0 - FIELD.size, FIELD.z0 - z, z - FIELD.z0 - FIELD.size);

export function groundHeight(x, z) {
  const d = outside(x, z);
  if (d < 0.35) { // ridges under the crop rows, level where the stand is dug in
    const k = smooth(-0.35, 0.2, -d), near = smooth(0.16, 0.42, Math.hypot(x, z));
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
