// The body of each species: what shapes it is made of, in metres, and how it is coloured. Joints come from species.js.
const mixRgb = (a, b, t) => { t = Math.min(1, Math.max(0, t)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth 3D noise, 0 to 1. */
function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = (t) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k); let s = 0;
  for (let c = 0; c < 8; c++) { const a = c & 1, b = (c >> 1) & 1, d = c >> 2; s += hash(i + a, j + b, k + d) * (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w); } return s;
}
const blotch = (x, y, z, f) => 0.62 * noise(x * f, y * f, z * f) + 0.26 * noise(x * f * 2.7, y * f * 2.7, z * f * 2.7) + 0.12 * noise(x * f * 7, y * f * 7, z * f * 7);
/** Where the white of a body stops on the leg or neck beside it: at a ragged edge, as in a real coat, not little by little. */
const until = (on, x, y, z, f) => step(0.38, 0.62, on.body + (noise(x * f, y * f, z * f) - 0.5) * 0.5);

export const BODIES = {
  // An Indian zebu: shoulder hump, dewlap, long hanging ears, red coat with white
  cow(k, sp) {
    const coat = '#8f5230', f = k.face, chest = { bone: 'chest', tone: coat }, hips = { bone: 'hips', tone: coat };
    k.blob([0, 0.915, 0.2], [0.225, 0.325, 0.4], chest).blob([0, 0.85, -0.12], [0.27, 0.31, 0.42], chest).blob([0, 1.05, -0.2], [0.17, 0.15, 0.38], chest)
      .blob([0, 0.995, -0.47], [0.2, 0.235, 0.26], hips).limb([0.095, 1.155, -0.38], [0.082, 1.1, -0.66], 0.058, 0.05, { ...hips, twin: true })
      .limb([0, 1.195, -0.62], [0, 1.21, 0.3], 0.042, 0.05, chest).blob([0, 1.3, 0.33], [0.08, 0.125, 0.16], { ...chest, k: 0.1 })
      .blob([0, 0.8, 0.43], [0.14, 0.19, 0.17], chest)
      .limb([0, 0.72, 0.5], [0, 1.02, 0.86], 0.075, 0.07, { bone: 'neckA', tone: coat, flat: 0.42, k: 0.09 }) // dewlap
      .blob([0, 0.62, -0.38], [0.09, 0.08, 0.13], { ...hips, tone: '#d9a58c', hair: 0.2, k: 0.05 }).limb([0.045, 0.57, -0.34], [0.05, 0.515, -0.335], 0.016, 0.011, { ...hips, twin: true, tone: '#d49a80', hair: 0, k: 0.02 });
    k.limb([0, 1.06, 0.46], k.neck(1), 0.18, 0.135, { bone: 'neckA', tone: coat, flat: 0.72 }).limb(k.neck(1), k.neck(2, -0.02, -0.02), 0.135, 0.1, { bone: 'neckB', tone: coat, flat: 0.78 });
    k.blob([0.13, 0.98, 0.37], [0.095, 0.21, 0.14], { bone: ['fore', 0], twin: true, tone: coat, k: 0.11 });
    k.legs('fore', [0.11, 0.074, 0.062, 0.043, 0.0325, 0.038, 0.047], [coat, coat, '#b98a68', '#2b2420']);
    k.legs('hind', [0.16, 0.105, 0.082, 0.047, 0.036, 0.04, 0.047], [coat, coat, '#b98a68', '#2b2420'], { top: [0.115, 0.96, -0.47], flat: 0.72, ham: [[0.095, 0.98, -0.62], 0.09, 0.055] });
    const H = { bone: 'head', tone: coat }, s = 0.035;
    k.blob(f(0.09, 0.0), [0.098, 0.11, 0.13], { ...H, along: f.dir, k: 0.05 }).limb(f(0.13, 0.02), f(0.4, -0.008), 0.083, 0.06, { ...H, flat: 0.95, k: s })
      .blob(f(0.44, -0.018), [0.073, 0.063, 0.058], { ...H, tone: '#4a3a34', hair: 0.1, gloss: 0.45, along: f.dir, k: s }).blob(f(-0.015, 0.06), [0.075, 0.045, 0.055], { ...H, k: s })
      .blob(f(0.15, -0.055, 0.056), [0.036, 0.075, 0.09], { ...H, twin: true, along: f.dir, k: s }).blob(f(0.155, 0.04, 0.08), [0.024, 0.024, 0.036], { ...H, twin: true, along: f.dir, k: 0.02 })
      .limb(f(0.12, -0.09), f(0.41, -0.066), 0.05, 0.034, { bone: 'jaw', tone: coat, k: 0.03 })
      .blob(f(0.49, 0.0, 0.04), [0.013, 0.013, 0.016], { ...H, twin: true, cut: true, k: 0.012 });
    k.tail([0.03, 0.013], coat, [0.035, 0.12, 0.035], '#2a1a14');
    k.ear({ twin: true, bone: 'ear', root: f(0.035, 0.03, 0.082), along: [0.86, -0.42, -0.12], out: [0.25, 0.3, 0.92], length: 0.235, width: 0.062, cup: 0.55, curl: -0.1, thick: 0.012, shape: (u) => Math.sin(Math.PI * (0.16 + 0.84 * u)) ** 0.7, tone: coat, innerTone: '#c98d78' });
    k.tube([[0.045, 0, 0], [0.085, 0.035, -0.012], [0.12, 0.09, -0.02], [0.138, 0.155, -0.01], [0.135, 0.215, 0.012]].map((p) => [p[0], f(-0.02, 0.07)[1] + p[1], f(-0.02, 0.07)[2] + p[2]]), [0.027, 0.024, 0.019, 0.013, 0.004], { twin: true, bone: 'head', tone: '#5d5248', tipTone: '#241f1b', rings: 0.05 });
    k.eye(f(0.158, 0.028, 0.0865), [0.024, 0.0175], { tone: '#2a150b', lid: '#2b1912' }).eye(f(0.482, 0.012, 0.045), [0.0165, 0.0095], { tone: '#0a0504', pupil: '#050202', lid: '#33251f', gloss: 0, rise: 0.15 });
    k.mouth([[0.497, -0.045], [0.47, -0.057], [0.43, -0.061], [0.39, -0.064], [0.35, -0.073]], 0.0038, '#1c100c');
    return {
      cell: 0.0135, hair: 0.009, shells: 8, density: 260,
      paint({ x, y, z, n, on, rgb, hex }) {
        const white = hex('#e6dac8'), body = until(on, x, y, z, 11); let c = mixRgb(rgb, hex('#5e2d1b'), step(1.08, 1.36, y) * 0.5 * (on.body + on.neck));
        let w = step(0.545, 0.575, blotch(x + 3.1, y * 0.9 + 0.4, z * 0.8 + 1.2, 2.6)) * body;
        w = Math.max(w, step(0.71, 0.64, y + (noise(x * 9, y * 9, z * 9) - 0.5) * 0.14) * body); // pale belly
        w = Math.max(w, step(0.46, 0.38, y + (noise(x * 14, 3, z * 14) - 0.5) * 0.12) * step(0.07, 0.1, y) * on.leg);
        const t = (y - f(0, 0)[1]) * f.dir[1] + (z - f(0, 0)[2]) * f.dir[2]; w = Math.max(w, on.head * step(0.045, 0.028, Math.abs(x) + noise(x * 40, y * 40, z * 40) * 0.012) * step(0.02, 0.08, t) * step(0.42, 0.36, t) * step(0, 0.3, n[1] * f.out[1] + n[2] * f.out[2]));
        return { rgb: mixRgb(c, white, w * 0.95) };
      },
    };
  },

  // A brown Indian goat with a beard, backswept horns and hanging ears
  goat(k, sp) {
    const coat = '#9c6638', f = k.face, chest = { bone: 'chest', tone: coat }, hips = { bone: 'hips', tone: coat };
    k.blob([0, 0.51, 0.11], [0.112, 0.16, 0.21], chest).blob([0, 0.47, -0.075], [0.142, 0.16, 0.215], chest).blob([0, 0.565, -0.12], [0.085, 0.085, 0.2], chest)
      .blob([0, 0.55, -0.265], [0.098, 0.115, 0.13], hips).limb([0, 0.645, -0.32], [0, 0.65, 0.18], 0.024, 0.03, chest).blob([0, 0.65, 0.18], [0.045, 0.045, 0.085], chest).blob([0, 0.47, 0.235], [0.066, 0.09, 0.075], chest);
    k.limb([0, 0.57, 0.23], k.neck(1), 0.09, 0.062, { bone: 'neckA', tone: coat, flat: 0.72 }).limb(k.neck(1), k.neck(2, -0.012, -0.012), 0.062, 0.05, { bone: 'neckB', tone: coat, flat: 0.8 });
    k.blob([0.07, 0.52, 0.215], [0.048, 0.115, 0.075], { bone: ['fore', 0], twin: true, tone: coat, k: 0.055 });
    k.legs('fore', [0.054, 0.037, 0.031, 0.0205, 0.0148, 0.018, 0.0215], [coat, coat, '#3d2a1d', '#1d1815']);
    k.legs('hind', [0.08, 0.053, 0.04, 0.0225, 0.016, 0.019, 0.0215], [coat, coat, '#3d2a1d', '#1d1815'], { top: [0.062, 0.52, -0.255], flat: 0.74, ham: [[0.05, 0.55, -0.335], 0.046, 0.026] });
    const H = { bone: 'head', tone: coat }, s = 0.018;
    k.blob(f(0.045, 0.004), [0.046, 0.053, 0.062], { ...H, along: f.dir, k: 0.025 }).limb(f(0.06, 0.012), f(0.185, -0.004), 0.041, 0.027, { ...H, flat: 0.88, k: s }).blob(f(0.205, -0.008), [0.0275, 0.026, 0.0265], { ...H, tone: '#5b4334', hair: 0.3, gloss: 0.25, along: f.dir, k: s })
      .blob(f(0.07, 0.022, 0.035), [0.013, 0.013, 0.02], { ...H, twin: true, along: f.dir, k: 0.012 }).blob(f(0.075, -0.022, 0.024), [0.018, 0.034, 0.045], { ...H, twin: true, along: f.dir, k: s })
      .limb(f(0.075, -0.035), f(0.19, -0.03), 0.024, 0.0155, { bone: 'jaw', tone: coat, k: 0.016 }).limb(f(0.17, -0.045), f(0.185, -0.105), 0.013, 0.005, { bone: 'jaw', tone: '#3b2a1e', hair: 2, k: 0.012 })
      .blob(f(0.226, -0.001, 0.014), [0.005, 0.005, 0.008], { ...H, twin: true, cut: true, k: 0.005 });
    k.tail([0.017, 0.009], coat, null); k.blob([0, 0.7, -0.402], [0.017, 0.036, 0.016], { bone: 'tail1', tone: coat, hair: 1.2, k: 0.02 });
    k.ear({ twin: true, bone: 'ear', root: f(0.018, 0.018, 0.04), along: [0.62, -0.76, 0.12], out: [0.55, 0.35, 0.75], length: 0.17, width: 0.036, cup: 0.5, curl: 0.05, thick: 0.008, shape: (u) => Math.sin(Math.PI * (0.18 + 0.8 * u)) ** 0.6, tone: '#6d4426', innerTone: '#c79a86' });
    const h0 = f(-0.005, 0.044); k.tube([[0.018, 0, 0], [0.022, 0.03, -0.008], [0.027, 0.058, -0.026], [0.034, 0.08, -0.055], [0.043, 0.093, -0.088], [0.053, 0.096, -0.12], [0.063, 0.09, -0.15]].map((p) => [p[0], h0[1] + p[1], h0[2] + p[2]]), [0.0135, 0.0125, 0.0115, 0.0095, 0.0072, 0.005, 0.0015], { twin: true, bone: 'head', tone: '#6b5d4d', tipTone: '#2c2620', rings: 0.12 });
    k.eye(f(0.072, 0.016, 0.0375), [0.0135, 0.0095], { tone: '#6e4a1e', pupil: '#0c0704', lid: '#3a2417', rise: 0.5 }).eye(f(0.221, 0.004, 0.0165), [0.0085, 0.0042], { tone: '#0c0605', pupil: '#060303', lid: '#4a3328', gloss: 0, rise: 0.15 });
    k.mouth([[0.228, -0.018], [0.21, -0.0235], [0.185, -0.0255], [0.16, -0.027], [0.14, -0.031]], 0.0019, '#22130c');
    return {
      cell: 0.0072, hair: 0.02, shells: 11, density: 330,
      paint({ x, y, z, n, on, rgb, hair, hex }) {
        const c = mixRgb(rgb, hex('#3f2514'), step(0.61, 0.67, y + (noise(x * 20, y * 20, z * 20) - 0.5) * 0.05) * 0.85 * on.body);
        let w = step(0.56, 0.6, blotch(x + 1.9, y + 5.2, z * 0.9 + 2.3, 5)) * until(on, x, y, z, 22); w = Math.max(w, on.body * step(0.42, 0.34, y) * step(0.1, -0.5, n[1]));
        const t = (y - f(0, 0)[1]) * f.dir[1] + (z - f(0, 0)[2]) * f.dir[2]; w = Math.max(w, (on.head + on.jaw) * step(0.013, 0.005, Math.abs(Math.abs(x) - 0.026)) * step(0.06, 0.09, t) * step(0.2, 0.17, t) * 0.8);
        return { rgb: mixRgb(c, hex('#e3d6c0'), w), hair: hair * (1 - 0.72 * on.leg * step(0.44, 0.34, y) - 0.45 * on.head) }; // short on the legs and face
      },
    };
  },

  // Heavy shoulders, long wedge of a head, a crest of bristles down the back
  boar(k, sp) {
    const coat = '#5a4d42', f = k.face, chest = { bone: 'chest', tone: coat }, hips = { bone: 'hips', tone: coat };
    k.blob([0, 0.555, 0.17], [0.17, 0.25, 0.28], chest).blob([0, 0.5, -0.1], [0.182, 0.2, 0.29], chest).blob([0, 0.61, -0.1], [0.12, 0.12, 0.28], chest).blob([0, 0.545, -0.35], [0.14, 0.17, 0.18], hips)
      .limb([0, 0.675, -0.4], [0, 0.785, 0.16], 0.04, 0.05, chest).blob([0, 0.5, 0.34], [0.115, 0.16, 0.13], chest);
    k.limb([0, 0.64, 0.22], k.neck(1, 0.0), 0.185, 0.165, { bone: 'neckA', tone: coat, flat: 0.8, k: 0.09 }).limb(k.neck(1, 0.0), k.neck(2, -0.02), 0.165, 0.125, { bone: 'neckB', tone: coat, flat: 0.82, k: 0.09 });
    k.blob([0.095, 0.55, 0.27], [0.075, 0.175, 0.12], { bone: ['fore', 0], twin: true, tone: coat, k: 0.09 });
    k.legs('fore', [0.08, 0.055, 0.045, 0.029, 0.0215, 0.025, 0.029], [coat, coat, '#241f1b', '#15120f']);
    k.legs('hind', [0.115, 0.074, 0.056, 0.032, 0.023, 0.026, 0.029], [coat, coat, '#241f1b', '#15120f'], { top: [0.085, 0.52, -0.33], flat: 0.78, ham: [[0.07, 0.53, -0.45], 0.065, 0.036] });
    const H = { bone: 'head', tone: coat }, s = 0.04;
    k.blob(f(0.06, 0.0), [0.1, 0.12, 0.13], { ...H, along: f.dir, k: 0.06 }).limb(f(0.1, 0.012), f(0.43, -0.018), 0.1, 0.048, { ...H, flat: 0.82, k: s }).blob(f(0.47, -0.02), [0.046, 0.045, 0.026], { ...H, tone: '#5a4a44', hair: 0, gloss: 0.35, along: f.dir, k: 0.014 })
      .blob(f(0.1, -0.055, 0.062), [0.042, 0.08, 0.1], { ...H, twin: true, along: f.dir, k: s }).blob(f(0.17, 0.045, 0.054), [0.017, 0.018, 0.03], { ...H, twin: true, along: f.dir, k: 0.02 })
      .limb(f(0.1, -0.08), f(0.38, -0.062), 0.06, 0.028, { bone: 'jaw', tone: coat, k: 0.025 }).blob(f(0.494, -0.015, 0.016), [0.008, 0.009, 0.012], { ...H, twin: true, cut: true, k: 0.006 });
    k.tail([0.016, 0.007], coat, [0.012, 0.045, 0.012], '#15120f');
    k.ear({ twin: true, bone: 'ear', root: f(0.0, 0.085, 0.068), along: [0.42, 0.88, -0.2], out: [0.45, 0.05, 0.88], length: 0.115, width: 0.05, cup: 0.7, thick: 0.01, shape: (u) => Math.sin(Math.PI * (0.3 + 0.7 * u)) ** 0.8, tone: '#2c2621', innerTone: '#5f4c44', hair: 0.9 });
    k.tube([f(0.352, -0.058, 0.036), f(0.36, -0.045, 0.057), f(0.358, -0.02, 0.071), f(0.347, 0.008, 0.077), f(0.329, 0.034, 0.074)], [0.0095, 0.0092, 0.0076, 0.0052, 0.0013], { twin: true, bone: 'jaw', tone: '#d9cdb2', tipTone: '#efe8d6', gloss: 0.6 });
    k.eye(f(0.172, 0.036, 0.056), [0.0135, 0.0105], { tone: '#33190b', lid: '#17120f' });
    k.mouth([[0.462, -0.056], [0.42, -0.054], [0.36, -0.058], [0.3, -0.069], [0.25, -0.083]], 0.0034, '#120d0a');
    return {
      cell: 0.0098, hair: 0.028, shells: 12, density: 150, rough: 0.8,
      paint({ x, y, z, n, on, rgb, hair, hex }) {
        const crest = step(0.05, 0.015, Math.abs(x)) * step(0.6, 0.7, y) * step(-0.38, -0.1, z) * step(0.66, 0.45, z) * step(0.1, 0.5, n[1]);
        const pale = 0.5 * step(0.35, 0.7, noise(x * 5, y * 5 + 3, z * 5)) * (on.body + on.neck * 0.8) + 0.45 * (on.head + on.jaw) * step(0.6, 0.45, y);
        return { rgb: mixRgb(mixRgb(rgb, hex('#8b775f'), pale), hex('#2c2520'), Math.max(crest, on.leg * step(0.4, 0.25, y))), hair: (0.85 - 0.5 * on.leg - 0.5 * (on.head + on.jaw)) * hair + crest * 1.9 };
      },
    };
  },

  // The "blue bull": tall slate-grey antelope, sloping back, black mane, white throat and ankle rings
  nilgai(k, sp) {
    const coat = '#656b71', f = k.face, chest = { bone: 'chest', tone: coat }, hips = { bone: 'hips', tone: coat };
    k.blob([0, 0.985, 0.2], [0.182, 0.28, 0.36], chest).blob([0, 0.93, -0.12], [0.2, 0.25, 0.38], chest).blob([0, 1.05, -0.2], [0.135, 0.14, 0.33], chest).blob([0, 0.995, -0.46], [0.16, 0.2, 0.22], hips)
      .limb([0, 1.15, -0.56], [0, 1.27, 0.26], 0.034, 0.045, chest).blob([0, 1.26, 0.3], [0.058, 0.085, 0.17], chest).blob([0, 0.9, 0.42], [0.11, 0.165, 0.13], chest);
    k.limb([0, 1.1, 0.4], k.neck(1), 0.17, 0.112, { bone: 'neckA', tone: coat, flat: 0.68, k: 0.1 }).limb(k.neck(1), k.neck(2, -0.02, -0.015), 0.112, 0.082, { bone: 'neckB', tone: coat, flat: 0.75 });
    k.blob([0.11, 1.0, 0.38], [0.075, 0.2, 0.12], { bone: ['fore', 0], twin: true, tone: coat, k: 0.09 });
    k.legs('fore', [0.085, 0.06, 0.05, 0.0335, 0.0245, 0.029, 0.034], [coat, coat, '#2b2d30', '#17150f']);
    k.legs('hind', [0.13, 0.085, 0.064, 0.036, 0.026, 0.03, 0.034], [coat, coat, '#2b2d30', '#17150f'], { top: [0.095, 0.95, -0.44], flat: 0.72, ham: [[0.075, 0.99, -0.57], 0.075, 0.042] });
    const H = { bone: 'head', tone: coat }, s = 0.03;
    k.blob(f(0.07, 0.0), [0.074, 0.083, 0.1], { ...H, along: f.dir, k: 0.04 }).limb(f(0.1, 0.012), f(0.36, -0.008), 0.065, 0.045, { ...H, flat: 0.86, k: s }).blob(f(0.4, -0.014), [0.048, 0.045, 0.043], { ...H, tone: '#2a2624', hair: 0.1, gloss: 0.5, along: f.dir, k: s })
      .blob(f(0.13, 0.03, 0.056), [0.018, 0.018, 0.03], { ...H, twin: true, along: f.dir, k: 0.018 }).blob(f(0.125, -0.04, 0.038), [0.027, 0.052, 0.07], { ...H, twin: true, along: f.dir, k: s })
      .limb(f(0.1, -0.062), f(0.37, -0.046), 0.038, 0.026, { bone: 'jaw', tone: coat, k: 0.026 }).blob(f(0.436, -0.001, 0.024), [0.008, 0.008, 0.012], { ...H, twin: true, cut: true, k: 0.008 });
    k.blob([0, 1.13, 0.655], [0.02, 0.06, 0.03], { bone: 'neckA', tone: '#1a1a1c', hair: 5, k: 0.03 }); // throat tuft
    k.tail([0.024, 0.012], coat, [0.022, 0.085, 0.022], '#141416');
    k.ear({ twin: true, bone: 'ear', root: f(0.0, 0.03, 0.062), along: [0.72, 0.62, -0.32], out: [0.45, -0.1, 0.88], length: 0.17, width: 0.052, cup: 0.8, thick: 0.009, shape: (u) => Math.sin(Math.PI * (0.18 + 0.82 * u)) ** 0.75, tone: coat, innerTone: '#d9d3cb' });
    const h0 = f(0.025, 0.066); k.tube([[0.032, 0, 0], [0.036, 0.045, 0], [0.04, 0.09, 0.007], [0.043, 0.14, 0.02], [0.045, 0.185, 0.038]].map((p) => [p[0], h0[1] + p[1], h0[2] + p[2]]), [0.021, 0.018, 0.0135, 0.008, 0.0015], { twin: true, bone: 'head', tone: '#2a2624', tipTone: '#0f0d0c' });
    k.eye(f(0.133, 0.022, 0.0605), [0.019, 0.0135], { tone: '#23130b', lid: '#141416', rise: 0.52 }).eye(f(0.432, 0.01, 0.028), [0.0135, 0.007], { tone: '#080505', pupil: '#040202', lid: '#1e1b1a', gloss: 0, rise: 0.15 });
    k.mouth([[0.442, -0.03], [0.415, -0.038], [0.375, -0.041], [0.335, -0.044], [0.3, -0.051]], 0.0032, '#0e0c0c');
    return {
      cell: 0.0118, hair: 0.0095, shells: 9, density: 270,
      paint({ x, y, z, n, on, rgb, hair, hex }) {
        const black = hex('#17181b'), mane = step(0.035, 0.012, Math.abs(x)) * step(0.15, 0.4, n[1] - n[2] * 0.6) * step(1.2, 1.27, y) * step(0.1, 0.26, z) * (on.body + on.neck);
        const c = mixRgb(mixRgb(rgb, hex('#4c5258'), blotch(x, y, z, 6) * 0.7), black, on.leg * step(0.88, 0.5, y) * 0.65);
        let w = on.leg * Math.max(step(0.018, 0.01, Math.abs(y - 0.165)), step(0.018, 0.01, Math.abs(y - 0.095)));
        w = Math.max(w, on.neck * step(0.35, 0.7, n[2] - n[1] * 0.3) * step(1.5, 1.44, y) * step(1.26, 1.32, y)); // throat patch
        w = Math.max(w, on.jaw * 0.8 * step(0.2, -0.4, n[0] * n[0] < 0.5 ? n[1] * f.out[1] + n[2] * f.out[2] : 0), on.body * step(0.8, 0.72, y) * step(-0.3, -0.75, n[1]) * 0.8);
        return { rgb: mixRgb(mixRgb(c, black, mane), hex('#e4dfd6'), w), hair: hair + mane * 4.5 };
      },
    };
  },

  // Spotted deer stag in rufous summer coat
  chital(k, sp) {
    const coat = '#a25b31', f = k.face, chest = { bone: 'chest', tone: coat }, hips = { bone: 'hips', tone: coat };
    k.blob([0, 0.665, 0.12], [0.112, 0.165, 0.225], chest).blob([0, 0.64, -0.085], [0.126, 0.15, 0.235], chest).blob([0, 0.72, -0.14], [0.086, 0.088, 0.21], chest).blob([0, 0.7, -0.305], [0.102, 0.125, 0.145], hips)
      .limb([0, 0.8, -0.37], [0, 0.812, 0.18], 0.024, 0.028, chest).blob([0, 0.81, 0.18], [0.042, 0.05, 0.1], chest).blob([0, 0.63, 0.27], [0.066, 0.1, 0.08], chest);
    k.limb([0, 0.745, 0.255], k.neck(1), 0.096, 0.06, { bone: 'neckA', tone: coat, flat: 0.7, k: 0.06 }).limb(k.neck(1), k.neck(2, -0.012, -0.008), 0.06, 0.047, { bone: 'neckB', tone: coat, flat: 0.8 });
    k.blob([0.068, 0.68, 0.245], [0.047, 0.125, 0.075], { bone: ['fore', 0], twin: true, tone: coat, k: 0.055 });
    k.legs('fore', [0.052, 0.036, 0.03, 0.0195, 0.0132, 0.0165, 0.0205], [coat, coat, '#8d5d3a', '#17130f']);
    k.legs('hind', [0.084, 0.052, 0.038, 0.0215, 0.0145, 0.0175, 0.0205], [coat, coat, '#8d5d3a', '#17130f'], { top: [0.062, 0.65, -0.3], flat: 0.72, ham: [[0.05, 0.69, -0.385], 0.048, 0.026] });
    const H = { bone: 'head', tone: coat }, s = 0.018;
    k.blob(f(0.045, 0.0), [0.046, 0.053, 0.063], { ...H, along: f.dir, k: 0.025 }).limb(f(0.065, 0.009), f(0.228, -0.005), 0.0395, 0.0255, { ...H, flat: 0.86, k: s }).blob(f(0.255, -0.007), [0.0255, 0.0245, 0.0235], { ...H, tone: '#1d1613', hair: 0.05, gloss: 0.7, along: f.dir, k: 0.014 })
      .blob(f(0.082, 0.02, 0.035), [0.012, 0.012, 0.02], { ...H, twin: true, along: f.dir, k: 0.012 }).blob(f(0.08, -0.022, 0.025), [0.017, 0.032, 0.045], { ...H, twin: true, along: f.dir, k: s })
      .limb(f(0.07, -0.036), f(0.235, -0.028), 0.023, 0.015, { bone: 'jaw', tone: '#e9dfce', k: 0.016 }).blob(f(0.275, 0.0, 0.013), [0.0045, 0.0045, 0.007], { ...H, twin: true, cut: true, k: 0.004 });
    k.tail([0.019, 0.013], coat, [0.019, 0.045, 0.016], '#e9e0d0');
    k.ear({ twin: true, bone: 'ear', root: f(-0.002, 0.016, 0.038), along: [0.82, 0.42, -0.38], out: [0.45, -0.05, 0.88], length: 0.125, width: 0.037, cup: 0.8, thick: 0.007, shape: (u) => Math.sin(Math.PI * (0.2 + 0.8 * u)) ** 0.7, tone: coat, innerTone: '#e6d6c4' });
    const h0 = f(0.012, 0.042), at = (l) => l.map((p) => [p[0], h0[1] + p[1], h0[2] + p[2]]), bone = { twin: true, bone: 'head', tone: '#7b5c3e', tipTone: '#d8c6a4', gloss: 0.25 };
    k.tube(at([[0.02, 0, 0], [0.032, 0.036, -0.034], [0.055, 0.08, -0.07], [0.09, 0.132, -0.104], [0.13, 0.195, -0.125], [0.163, 0.265, -0.13], [0.182, 0.34, -0.115], [0.186, 0.415, -0.085], [0.178, 0.475, -0.052], [0.165, 0.525, -0.022]]), [0.0145, 0.0135, 0.0128, 0.0122, 0.0116, 0.0108, 0.0098, 0.0082, 0.0055, 0.0015], bone); // main beam
    k.tube(at([[0.026, 0.02, -0.018], [0.036, 0.045, 0.02], [0.046, 0.082, 0.062], [0.054, 0.13, 0.1], [0.058, 0.185, 0.122]]), [0.0105, 0.01, 0.0085, 0.006, 0.0014], bone).tube(at([[0.176, 0.31, -0.124], [0.166, 0.345, -0.142], [0.152, 0.39, -0.156], [0.135, 0.44, -0.162]]), [0.0092, 0.0078, 0.0055, 0.0014], bone);
    k.eye(f(0.085, 0.0145, 0.0385), [0.0145, 0.0102], { tone: '#25130a', lid: '#24140d', rise: 0.5 }).eye(f(0.272, 0.002, 0.0155), [0.0078, 0.0042], { tone: '#090504', pupil: '#050202', lid: '#1d1613', gloss: 0, rise: 0.15 });
    k.mouth([[0.278, -0.014], [0.262, -0.021], [0.235, -0.0235], [0.205, -0.0255], [0.18, -0.029]], 0.0019, '#22130c');
    return {
      cell: 0.0082, hair: 0.0075, shells: 8, density: 380, pattern: 1,
      paint({ x, y, z, n, on, rgb, hair, hex }) {
        const c = mixRgb(mixRgb(rgb, hex('#4f2a15'), step(0.025, 0.008, Math.abs(x)) * step(0.78, 0.82, y) * 0.9 * on.body), hex('#6d4126'), step(0.02, 0.0, Math.abs(x)) * 0.6 * on.head);
        let w = Math.max(on.body * step(0.56, 0.5, y) * step(0.0, -0.5, n[1]), on.neck * step(0.35, 0.75, n[2] - n[1] * 0.4) * step(0.88, 0.96, y), on.leg * step(-0.1, -0.7, n[0] * Math.sign(x)) * 0.8);
        return { rgb: mixRgb(c, hex('#e8dfcf'), w), hair };
      },
    };
  },

  // An Asian bull elephant: twin-domed head, modest ears, tusks, columns for legs
  elephant(k, sp) {
    const skin = '#6f6862', f = k.face, chest = { bone: 'chest', tone: skin, k: 0.2 }, hips = { bone: 'hips', tone: skin, k: 0.2 };
    k.blob([0, 1.52, 0.05], [0.62, 0.7, 0.98], chest).blob([0, 1.78, 0.62], [0.47, 0.56, 0.5], chest).blob([0, 1.66, -0.68], [0.5, 0.6, 0.52], hips).limb([0, 2.02, -0.72], [0, 2.18, 0.3], 0.24, 0.3, chest)
      .limb([0, 1.95, 0.9], k.neck(2, 0.02, 0.02), 0.44, 0.36, { bone: 'neckA', tone: skin, k: 0.16, flat: 0.85 });
    k.blob([0.31, 1.62, 0.74], [0.2, 0.42, 0.28], { bone: ['fore', 0], twin: true, tone: skin, k: 0.16 });
    k.legs('fore', [0.25, 0.21, 0.205, 0.168, 0.16, 0.158, 0.2], [skin, skin, skin, '#6d655e'], { column: true, flat: 0.9 });
    k.legs('hind', [0.33, 0.235, 0.215, 0.162, 0.155, 0.155, 0.19], [skin, skin, skin, '#6d655e'], { column: true, top: [0.28, 1.5, -0.74], flat: 0.85 });
    const H = { bone: 'head', tone: skin, k: 0.1 };
    k.blob([0, 2.1, 1.5], [0.33, 0.4, 0.34], H).blob([0.135, 2.4, 1.46], [0.17, 0.17, 0.2], { ...H, twin: true }).blob([0, 1.98, 1.72], [0.21, 0.32, 0.16], H).blob([0.23, 1.92, 1.52], [0.11, 0.22, 0.2], { ...H, twin: true }).blob([0.215, 2.13, 1.7], [0.05, 0.05, 0.08], { ...H, twin: true, k: 0.05 })
      .limb([0, 1.76, 1.5], [0, 1.54, 1.72], 0.155, 0.065, { bone: 'jaw', tone: skin, k: 0.08 }).blob([0.13, 1.76, 1.76], [0.075, 0.11, 0.09], { ...H, twin: true, k: 0.06 });
    const trunk = [[0, 1.84, 1.82], [0, 1.62, 1.93], [0, 1.4, 1.99], [0, 1.18, 2.02], [0, 0.97, 2.03], [0, 0.77, 2.02], [0, 0.58, 2.0], [0, 0.41, 1.99], [0, 0.25, 2.0]], r = [0.185, 0.155, 0.132, 0.113, 0.097, 0.084, 0.073, 0.064, 0.055];
    for (let i = 0; i < 8; i++) k.limb(trunk[i], trunk[i + 1], r[i], r[i + 1], { bone: 'trunk' + i, tone: skin, k: i ? 0.03 : 0.09 });
    k.blob([0, 0.215, 2.0], [0.024, 0.03, 0.024], { bone: 'trunk7', tone: '#8d8077', cut: true, k: 0.02 });
    k.tail([0.05, 0.022], skin, [0.03, 0.12, 0.05], '#1b1816');
    // Ear: broad at the top, hanging to a rounded point low down
    k.ear({ twin: true, bone: 'ear', root: [0.33, 2.16, 1.42], along: [0.42, -0.42, -0.8], out: [0.86, 0.08, 0.45], length: 0.68, width: 0.42, cup: -0.1, curl: 0.16, thick: 0.03, shape: (u) => (0.72 + 0.5 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1))) * Math.sqrt(Math.max(0, 1 - u ** 4)) * (0.62 + 0.38 * Math.sin(Math.min(1, u * 5) * 1.5708)), tone: skin, innerTone: '#877a71', hair: 0 });
    k.blob([0.142, 1.69, 1.83], [0.062, 0.062, 0.1], { ...H, twin: true, along: [0.16, -0.76, 0.7], k: 0.05 }); // fold of skin that the tusk grows out of
    k.tube([[0.115, 1.81, 1.72], [0.13, 1.72, 1.79], [0.145, 1.64, 1.86], [0.162, 1.56, 1.95], [0.178, 1.495, 2.06], [0.193, 1.45, 2.18], [0.203, 1.432, 2.3], [0.207, 1.44, 2.41], [0.206, 1.465, 2.5]], [0.044, 0.044, 0.043, 0.0415, 0.0385, 0.0345, 0.0285, 0.02, 0.004], { twin: true, bone: 'head', tone: '#a08a64', tipTone: '#d6c8a8', gloss: 0.5 });
    k.eye([0.262, 2.12, 1.715], [0.028, 0.019], { tone: '#33200f', pupil: '#0b0604', lid: '#4c4540', rise: 0.5 });
    for (const end of ['fore', 'hind']) for (let i = -2; i <= 2; i++) { const [, z] = sp[end].j[4], R = end === 'fore' ? 0.2 : 0.19, a = i * 0.42; k.ball([sp[end].x + Math.sin(a) * R * 0.93, 0.055, z + Math.cos(a) * R * 1.0], [0.036, 0.04, 0.022], { twin: true, bone: [end, 3], tone: '#c0b3a0', gloss: 0.3 }); }
    return {
      cell: 0.027, hair: 0, shells: 0, density: 30, rough: 0.92, pattern: 2, trunk, jaw: [0.05, -0.25],
      paint({ x, y, z, on, rgb, hex }) {
        const pink = step(0.52, 0.72, blotch(x, y, z, 9)) * (on.trunk * step(0.9, 1.7, y) * 0.55 + on.head * 0.3 * step(1.62, 1.8, z));
        return { rgb: mixRgb(mixRgb(rgb, hex('#94836d'), step(0.8, 0.1, y) * 0.4 + 0.18 * step(0.4, 0.7, blotch(x, y, z, 2.4))), hex('#b98f7d'), pink) };
      },
    };
  },
};
