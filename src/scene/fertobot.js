// The product, built to the dimensions in config.js, and one of it for every Fertobot in the field. Origin is at ground
// level; the front faces +z.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CAMERAS, PRODUCT as P } from '../config.js';
import { HINGE, PANEL_Y, PIPE_BASE, PIPE_FOOT, PIPE_HEAD, PIPE_TOP } from '../physics/post.js';
import { casts } from './plants.js';
import { U, lit } from './shading.js';

const R = P.pipe.outerDiameter / 2, RC = P.collar.diameter / 2, NOD = (7 * Math.PI) / 180, NEAR = 8; // metres within which the finest shapes are drawn
// The pipe is a cantilever: a load at the top bends it as (3x^2 - x^3) / 2, and it stays straight above that
const BEND = `uniform vec2 uBend; vec2 bentBy( float y ) { float k = clamp( ( y - ${PIPE_FOOT.toFixed(4)} ) / ${P.pipe.length.toFixed(4)}, 0.0, 1.0 ); return uBend * ( 3.0 * k * k - k * k * k ) * 0.5; }`;
// Rain: beads and runs of water on smooth surfaces. Soil splashed up near the ground.
const SKIN = /* glsl */`
  varying vec3 vHere; varying vec3 vFace; vec2 tip = vec2( 0.0 ); float bead = 0.0;
  float rh( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  void beads( vec2 p, float n, float share ) { float near = 1.0 - smoothstep( 0.07, 0.24, max( fwidth( p.x ), fwidth( p.y ) ) * n ); vec2 q = p * n, c = floor( q ), f = fract( q ) - 0.5; float h = rh( c ), r = 0.14 + 0.3 * rh( c + 7.1 ); if ( h > share ) return; vec2 d = f - ( vec2( rh( c + 3.3 ), rh( c + 5.7 ) ) - 0.5 ) * 0.5; float l = length( d ) / r; if ( l < 1.0 ) { tip += d / r * 1.1 * near; bead = max( bead, near ); } }`;

const mat = (color, roughness, metalness = 0, more = {}) => {
  const { bends = false, bend = { value: null }, dirt = 0, type = THREE.MeshPhysicalMaterial, ...rest } = more, m = new type({ color, roughness, metalness, ...rest }); m.userData.shiny = true;
  return lit(m, { key: `bot${bends}${dirt}${!!rest.map}${!!rest.transparent}${!!rest.clearcoat}`, pars: `varying vec3 vHere; varying vec3 vFace; ${bends ? BEND : ''}`, move: [['begin_vertex', `vHere = position; vFace = normal; ${bends ? `float yy = position.y + ${bends.toFixed(4)}; transformed.xz += bentBy( yy );` : ''}`]], uniforms: { uBend: bend }, fragPars: SKIN, fragment: [
    ['color_fragment', `if ( uRain > 0.02 ) { vec3 a = abs( vFace ); vec2 p = a.y > 0.7 ? vHere.xz : vec2( a.x > a.z ? vHere.z : vHere.x, vHere.y ); if ( ${bends ? 'true' : 'false'} ) p.x = atan( vHere.x, vHere.z ) * 0.055; beads( p, 95.0, uRain * 0.62 ); beads( p + 0.37, 190.0, uRain * 0.55 ); }
      ${dirt ? `{ float s = smoothstep( 0.52, 0.3, vHere.y + ${dirt.toFixed(3)} ); vec3 q = vHere * 300.0, c = floor( q ); float n = rh( c.xy + c.z * 7.3 ), r = length( fract( q ) - 0.5 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.085, 0.048 ), s * s * 0.22 + 0.6 * step( 1.0 - 0.2 * s * s, n ) * smoothstep( 0.5, 0.3, r ) ); }` : ''}`],
    ['roughnessmap_fragment', 'roughnessFactor = mix( roughnessFactor, mix( 0.06, 0.3, metalness ), bead ); roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.55, uRain );'],
    ['normal_fragment_maps', 'if ( bead > 0.0 ) { vec3 dx = normalize( dFdx( vViewPosition ) ), dy = normalize( cross( normal, dx ) ); normal = normalize( normal + ( dx * tip.x + dy * tip.y ) * mix( 0.5, 0.22, metalness ) ); }']] });
};
const mats = {
  white: mat('#e9e7df', 0.34, 0, { clearcoat: 0.35, clearcoatRoughness: 0.25 }), navy: mat('#0e1f4d', 0.38, 0, { clearcoat: 0.4, clearcoatRoughness: 0.2 }), steel: mat('#8f959b', 0.46, 0.75, { dirt: 0.0001 }), alloy: mat('#b9bdbf', 0.36, 0.85),
  lime: mat('#a9c02c', 0.42), brass: mat('#b98a3e', 0.32, 0.8), black: mat('#121318', 0.42), grey: mat('#b9bcbc', 0.42), rubber: mat('#17181c', 0.75), back: mat('#d9dad6', 0.6), glass: mat('#05070c', 0.03, 0, { clearcoat: 1, clearcoatRoughness: 0.02 }),
};

function cells() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1344; const g = c.getContext('2d'), cols = 9, rows = 4, w = 2008 / cols, h = 1304 / rows;
  g.fillStyle = '#dfe3e6'; g.fillRect(0, 0, 2048, 1344);
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = 20 + i * w, y = 20 + j * h, k = g.createLinearGradient(x, y, x + w, y + h), n = ((i * 7 + j * 13) % 5) * 1.6, q = 15, W = w - 7, H = h - 7; k.addColorStop(0, `rgb(${15 + n},${32 + n},${74 + n * 2})`); k.addColorStop(1, `rgb(${9 + n},${22 + n},${56 + n * 2})`); g.fillStyle = k;
    g.beginPath(); g.moveTo(x + q, y); g.lineTo(x + W - q, y); g.lineTo(x + W, y + q); g.lineTo(x + W, y + H - q); g.lineTo(x + W - q, y + H); g.lineTo(x + q, y + H); g.lineTo(x, y + H - q); g.lineTo(x, y + q); g.fill(); // cells with clipped corners
    g.fillStyle = 'rgba(200,210,226,.16)'; for (let s = 7; s < H; s += 7) g.fillRect(x + 2, y + s, W - 4, 1); g.fillStyle = 'rgba(214,220,230,.85)'; for (const f of [0.17, 0.5, 0.83]) g.fillRect(x + W * f - 1.5, y, 3, h);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}
/** Dark letters on nothing, for a piece of the pipe `h` pixels long: FERTOBOT, or its number. */
function lettering(h, draw) {
  const c = document.createElement('canvas'); c.width = 512; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#16233f'; g.textAlign = 'center'; g.textBaseline = 'middle'; draw(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}
const FONT = '"Archivo Variable", Arial, sans-serif', NAME = 3584, NUMBER = 512, PX = 0.62 / 4096, PRINT = PIPE_FOOT + 0.45 + 0.31; // pixels, metres per pixel, top of the lettering
const nameY = PRINT - (NAME / 2) * PX, numberY = PRINT - (NAME + NUMBER / 2) * PX, pipeY = (PIPE_FOOT + PIPE_HEAD) / 2;
/** Parts fixed to the pipe at one height; they shift and tilt with it when it bends. */
const MOUNTS = { top: PIPE_HEAD, cam: PIPE_HEAD - 0.05, ov2640: PIPE_HEAD - 0.05, ip4mp: PIPE_HEAD - 0.07, arm: PIPE_BASE + P.arm.height, foot: PIPE_FOOT + 0.12 };
/** The parts that move: `root` holds the mounts, and the panel (`head`) tilts on the top one. */
function frame() {
  const root = new THREE.Group(), on = { root }; for (const [k, y] of Object.entries(MOUNTS)) { on[k] = new THREE.Group(); on[k].position.y = y; root.add(on[k]); }
  on.head = new THREE.Group(); on.head.position.y = PANEL_Y - PIPE_HEAD; on.top.add(on.head);
  on.lamps = new THREE.Group(); on.ov2640.add(on.lamps); on.aimed = new THREE.Group(); on.aimed.position.z = R + 0.034; on.aimed.rotation.x = NOD; on.ip4mp.add(on.aimed); return on; // the bullet camera turns on its bracket
}

/**
 * The shapes of one Fertobot, made once and used for all of them. `q` is 1 for close by, less for far away. Shapes that move
 * together and are made of the same thing are joined, so that many Fertobots are quick to draw. A material given as a word
 * is one that each Fertobot has of its own.
 */
function shapes(q) {
  const on = frame(), { root, top, cam, ov2640: ov, lamps, ip4mp: ip, aimed, arm, foot: by, head } = on, own = [], fine = q === 1, n = (k) => Math.max(6, Math.round(k * q));
  const add = (geo, m, x = 0, y = 0, z = 0, parent = root) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const cyl = (r, h, seg = 48) => new THREE.CylinderGeometry(r, r, h, n(seg)), box = (x, y, z, r = 0.003) => (fine ? new RoundedBoxGeometry(x, y, z, 3, Math.min(r, x / 2.1, y / 2.1, z / 2.1)) : new THREE.BoxGeometry(x, y, z));
  const ring = (r, h, e = 0.003) => new THREE.LatheGeometry([[0, -h / 2], [r - e, -h / 2], [r, -h / 2 + e], [r, h / 2 - e], [r - e, h / 2], [0, h / 2]].map(([x, y]) => new THREE.Vector2(x, y)), n(64)); // collar with a softened edge
  const tube = (pts, r, m, parent) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n(64), r, n(14)), m, 0, 0, 0, parent);
  const bolt = (x, y, z, axis, parent, r = 0.0065) => { if (!fine) return; const b = add(new THREE.CylinderGeometry(r, r, 0.005, 6), mats.alloy, x, y, z, parent); if (axis === 'z') b.rotation.x = Math.PI / 2; if (axis === 'x') b.rotation.z = Math.PI / 2; add(new THREE.SphereGeometry(r * 0.62, 12, 8), mats.alloy, x, y, z, parent); };

  // Stand: the legs carry on below ground, their length follows the depth control
  const S = P.stand, o = S.width / 2 - S.legWidth / 2; add(box(S.width, 0.03, S.width, 0.004), mats.steel, 0, S.height - 0.015, 0);
  for (const y of [0.09, 0.19]) for (const s of [-1, 1]) { add(box(S.width - 0.02, 0.016, 0.012, 0.002), mats.steel, 0, y, s * o); add(box(0.012, 0.016, S.width - 0.02, 0.002), mats.steel, s * o, y, 0); }
  for (const x of [-1, 1]) for (const z of [-1, 1]) bolt(x * (o - 0.002), S.height + 0.002, z * (o - 0.002), 'y', root);
  own.push({ on: 'root', legs: true, material: mats.steel, geometry: join([-1, 1].flatMap((x) => [-1, 1].map((z) => box(S.legWidth, 1, S.legWidth, 0.003).translate(x * o, 0, z * o)))) });

  // Pipe and collars
  const p0 = PIPE_FOOT, p1 = PIPE_HEAD; add(ring(RC, P.collar.bottomHeight), mats.navy, 0, PIPE_BASE + P.collar.bottomHeight / 2, 0); for (const a of [0.8, 2.4, 3.9, 5.5]) { const b = new THREE.Group(); b.rotation.y = a; root.add(b); bolt(0, PIPE_BASE + 0.03, RC + 0.0015, 'z', b, 0.0045); }
  own.push({ on: 'root', material: 'pipe', y: pipeY, geometry: new THREE.CylinderGeometry(R, R, p1 - p0, n(96), n(28)) }); const arc = 0.62 / 8 / R;
  for (const [material, y, px, rows] of [['name', nameY, NAME, 22], ['number', numberY, NUMBER, 4]]) own.push({ on: 'root', material, y, flat: true, geometry: new THREE.CylinderGeometry(R + (fine ? 0.0006 : 0.002), R + (fine ? 0.0006 : 0.002), px * PX, n(32), Math.max(2, Math.round(rows * q)), true, -arc / 2, arc) });
  add(ring(RC, P.collar.topHeight), mats.navy, 0, P.collar.topHeight / 2, 0, top); for (const a of [0.8, 2.4, 3.9, 5.5]) { const b = new THREE.Group(); b.rotation.y = a; top.add(b); bolt(0, 0.025, RC + 0.0015, 'z', b, 0.0045); }

  // OV2640: white housing with a black lens, status light under it
  add(box(0.06, 0.056, 0.075, 0.007), mats.white, 0, 0, R + 0.02, ov);
  add(new THREE.LatheGeometry([[0.0195, 0], [0.0265, 0], [0.0275, 0.002], [0.0275, 0.036], [0.0255, 0.039], [0.0215, 0.039], [0.0195, 0.031], [0.0195, 0]].map(([x, y]) => new THREE.Vector2(x, y)), n(64)), mats.black, 0, 0, R + 0.054, ov).rotation.x = Math.PI / 2;
  const eye = add(new THREE.SphereGeometry(0.0225, n(40), n(20), 0, Math.PI * 2, 0, 1.05), mats.glass, 0, 0, R + 0.0655, ov); eye.rotation.x = Math.PI / 2; for (const x of [-1, 1]) bolt(x * 0.0235, 0.021, R + 0.0575, 'z', ov, 0.0028);
  own.push({ on: 'ov2640', material: 'flash', flat: true, geometry: new THREE.CircleGeometry(0.0032, n(20)).translate(0.0235, -0.0205, R + 0.0579) });
  // The infrared lights you can add to it, in two black boxes that reach as far forward as the lens barrel, so that it is not in their light. Each LED is 3.4 mm wide and sits on a bright metal pad
  const side = 0.0395, front = R + 0.092; for (const s of [-1, 1]) { add(box(0.017, 0.058, 0.052, 0.003), mats.black, s * side, 0, front - 0.026, lamps); add(box(0.012, 0.012, 0.03, 0.002), mats.black, s * (side - 0.006), 0, R + 0.03, lamps); }
  const pairs = Array.from({ length: CAMERAS.ov2640.lights.most / 2 }, (_, k) => [-1, 1].flatMap((s) => Array.from({ length: k + 1 }, (_, i) => [s * side, (k / 2 - i) * 0.0138]))), spots = (make) => pairs.map((list) => join(list.map(([x, y]) => make().translate(x, y, 0)))); // one shape for each number of pairs
  own.push({ on: 'lamps', material: mats.alloy, flat: true, lights: spots(() => new THREE.CircleGeometry(0.0055, n(28)).translate(0, 0, front + 0.0003)) }, { on: 'lamps', material: 'infrared', flat: true, lights: spots(() => new THREE.SphereGeometry(0.0017, n(18), n(9), 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0, front + 0.0003)) });
  add(cyl(0.012, 0.01, 32), mats.black, 0, -0.06, R + 0.002, cam).rotation.x = Math.PI / 2; own.push({ on: 'cam', material: 'led', geometry: new THREE.SphereGeometry(0.0085, n(24), n(16)).translate(0, -0.06, R + 0.007) });

  // 4 MP IP camera: a white bullet on a short bracket, black glass in front with the lens in the middle and one infrared light under it, a sun shield, and an antenna
  const turned = (pts, seg, ...arc) => new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), n(seg), ...arc).rotateX(Math.PI / 2), long = 0.142;
  add(turned([[0, 0], [0.029, 0], [0.03, 0.002], [0.03, 0.01], [0.026, 0.013], [0.012, 0.014], [0.0105, 0.02], [0.0105, 0.032]], 40), mats.white, 0, 0, R - 0.002, ip); add(new THREE.SphereGeometry(0.0145, n(28), n(18)), mats.white, 0, 0, R + 0.034, ip);
  add(turned([[0, 0.006], [0.018, 0.006], [0.027, 0.012], [0.0315, 0.024], [0.0325, 0.04], [0.0325, long], [0.0315, long + 0.002], [0.0292, long + 0.002], [0.0288, long - 0.002]], 56), mats.white, 0, 0, 0, aimed); add(turned([[0, long - 0.0015], [0.0288, long - 0.0015], [0.029, long - 0.003]], 48), mats.glass, 0, 0, 0, aimed);
  add(turned([[0.0062, long - 0.0012], [0.0062, long], [0.0118, long + 0.0002], [0.0122, long - 0.0012]], 36), mats.black, 0, 0, 0, aimed); add(new THREE.SphereGeometry(0.0085, n(24), n(12), 0, Math.PI * 2, 0, 0.85), mats.glass, 0, 0, long - 0.0062, aimed).rotation.x = Math.PI / 2;
  add(turned([[0.0342, 0.03], [0.0355, 0.03], [0.0355, long + 0.016], [0.0342, long + 0.016], [0.0342, 0.03]], 40, -1.45, 2.9), mats.white, 0, 0, 0, aimed).rotation.z = Math.PI; add(cyl(0.0042, 0.1, 16), mats.black, -0.0385, -0.052, 0.036, aimed); add(cyl(0.0062, 0.016, 16), mats.black, -0.0385, -0.006, 0.036, aimed);
  own.push({ on: 'aimed', material: 'infrared', flat: true, geometry: new THREE.CircleGeometry(0.0042, n(20)).translate(0, -0.0185, long - 0.0008) });
  tube([[0, 0.004, R + 0.05], [0, -0.024, R + 0.034], [0, -0.05, R + 0.012], [0, -0.066, R - 0.004]], 0.0032, mats.rubber, ip);

  // Side arm on the product's own left (the viewer's right from the front): coupling, elbow, capped riser
  const reach = P.arm.reach; add(ring(0.029, 0.06), mats.grey, R + 0.018, 0, 0, arm).rotation.z = Math.PI / 2; add(ring(0.031, 0.018, 0.002), mats.brass, R + 0.052, 0, 0, arm).rotation.z = Math.PI / 2;
  tube([[R + 0.05, 0, 0], [R + reach - 0.07, 0, 0], [R + reach - 0.022, 0.012, 0], [R + reach - 0.006, 0.055, 0], [R + reach - 0.005, 0.09, 0]], 0.0165, mats.grey, arm); add(ring(0.021, 0.04), mats.navy, R + reach - 0.005, 0.095, 0, arm); add(ring(0.024, 0.014, 0.002), mats.brass, R + reach - 0.005, 0.12, 0, arm);
  add(box(0.085, 0.024, 0.06, 0.005), mats.navy, R + reach - 0.005, 0.139, 0, arm); for (const s of [-1, 1]) add(box(0.006, 0.018, 0.045, 0.002), mats.brass, R + reach - 0.005 + s * 0.045, 0.139, 0, arm);

  // Lime box and navy hose near the foot, on the other side
  add(box(0.042, 0.095, 0.062, 0.006), mats.lime, -R - 0.016, 0, 0.008, by); for (const s of [-1, 1]) bolt(-R - 0.0375, s * 0.036, 0.008, 'x', by, 0.0035);
  tube([[-R - 0.02, -0.045, 0.01], [-R - 0.06, -0.065, 0.012], [-R - 0.078, -0.12, 0.012], [-R - 0.05, -0.158, 0.01], [-R + 0.01, -0.155, 0.006]], 0.0105, mats.navy, by);

  // Solar panel on its bracket, lower edge to the front
  const { width: W, depth: D, thickness: T, mountGap: M } = P.panel, above = P.collar.topHeight; add(box(0.056, M + 0.02, 0.05, 0.004), mats.alloy, 0, above + M / 2 - 0.012, -0.005, top);
  const e = 0.013; for (const s of [-1, 1]) { add(box(W, T, e, 0.002), mats.alloy, 0, 0, s * (D - e) / 2, head); add(box(e, T, D - e * 2, 0.002), mats.alloy, s * (W - e) / 2, 0, 0, head); add(box(0.02, 0.004, D - 0.03, 0.001), mats.alloy, s * (W / 2 - 0.016), -T / 2 + 0.002, 0, head); }
  mats.cells ??= mat('#ffffff', 0.2, 0, { map: cells(), clearcoat: 1, clearcoatRoughness: 0.035 }); const face = add(new THREE.PlaneGeometry(W - e * 2 + 0.002, D - e * 2 + 0.002), mats.cells, 0, T / 2 - 0.0022, 0, head); face.rotation.x = -Math.PI / 2; face.castShadow = false; add(new THREE.BoxGeometry(W - e, 0.004, D - e), mats.back, 0, T / 2 - 0.0045, 0, head);
  add(box(0.11, 0.022, 0.07, 0.004), mats.black, 0.12, -0.002, -0.12, head); add(box(0.16, 0.012, 0.05, 0.002), mats.alloy, 0, -T / 2 - 0.004, 0, head); for (const s of [-1, 1]) { const b = add(box(0.018, 0.126, 0.008, 0.002), mats.alloy, s * 0.052, above + 0.036, -0.02, top); b.rotation.z = -s * 0.75; }
  tube([[0.12, -0.012, -0.12], [0.118, -0.045, -0.14], [0.085, -0.095, -0.15], [0.03, -0.112, -0.125], [0.004, -0.125, -0.09], [0, -0.17, -RC - 0.005]], 0.006, mats.rubber, head);

  // Join what moves together and is made of the same thing
  root.updateMatrixWorld(); const sets = new Map(), names = new Map(Object.entries(on).map(([k, g]) => [g, k]));
  root.traverse((m) => { if (!m.isMesh) return; let g = m.parent; while (!names.has(g)) g = g.parent; const key = `${names.get(g)}|${m.material.uuid}|${m.castShadow}`; if (!sets.has(key)) sets.set(key, { on: names.get(g), material: m.material, flat: !m.castShadow, list: [] }); sets.get(key).list.push(m.geometry.applyMatrix4(g.matrixWorld.clone().invert().multiply(m.matrixWorld))); });
  return [...own, ...[...sets.values()].map(({ list, ...s }) => ({ ...s, geometry: join(list) }))];
}
const join = (list) => mergeGeometries(list.map((g) => (g.index ? g : mergeVertices(g))));
let made = null; // the shapes for close by and for far away, and the name on the pipe

/** One Fertobot in the picture, leaning, bending and lit as the physics says. */
class Model {
  constructor(number) {
    made ??= { levels: [shapes(1), shapes(0.3)], name: lettering(NAME, (g) => { g.font = `700 350px ${FONT}`; [...'FERTOBOT'].forEach((l, i) => g.fillText(l, 256, 260 + i * 424)); }) };
    const bend = (this.bend = { value: new THREE.Vector2() }), on = (this.on = frame()), ink = (map, y) => mat('#ffffff', 0.4, 0, { map, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, bends: y, bend, type: THREE.MeshStandardMaterial });
    this.own = { pipe: mat('#e9e7df', 0.34, 0, { clearcoat: 0.35, clearcoatRoughness: 0.25, bends: pipeY, bend, dirt: pipeY }), name: ink(made.name, nameY), number: ink(lettering(NUMBER, (g) => { g.font = `600 148px ${FONT}`; g.fillText(String(number).padStart(2, '0'), 256, 3760 - NAME); }), numberY), led: lit(new THREE.MeshStandardMaterial({ color: '#0b3d22', emissive: '#0fd468', emissiveIntensity: 1, roughness: 0.25 }), { key: 'led' }), flash: lit(new THREE.MeshStandardMaterial({ color: '#d8c46a', emissive: '#fff6e0', emissiveIntensity: 0, roughness: 0.3 }), { key: 'led' }), infrared: lit(new THREE.MeshStandardMaterial({ color: '#1a0c10', emissive: '#ff1408', emissiveIntensity: 0, roughness: 0.2 }), { key: 'led' }) };
    this.lenses = { ov2640: new THREE.Object3D(), ip4mp: new THREE.Object3D() }; this.lenses.ov2640.position.set(0, 0, R + 0.108); on.ov2640.add(this.lenses.ov2640); this.lenses.ip4mp.position.z = 0.146; on.aimed.add(this.lenses.ip4mp); this.kind = ''; this.head = on.head; this.legs = []; this.leds = []; this.lights = this.level = -1;
    this.levels = made.levels.map((list) => list.map((s) => { const m = new THREE.Mesh(s.geometry ?? s.lights[0], this.own[s.material] ?? s.material); if (s.lights) this.leds.push([m, s.lights]); m.position.y = s.y ?? 0; m.receiveShadow = true; m.visible = false; if (!s.flat) casts(m); if (s.legs) this.legs.push(m); on[s.on].add(m); return m; }));
    // lean (about the pivot below ground) > heading > product
    this.lean = new THREE.Group(); this.heading = new THREE.Group(); this.heading.add(on.root); this.lean.add(this.heading);
  }
  /** Where the fitted camera looks from. */
  get lens() { return this.lenses[this.kind]; }
  pose({ post, spot, camera }) {
    if (camera.kind !== this.kind) { this.kind = camera.kind; for (const k in this.lenses) this.on[k].visible = k === this.kind; } const lights = camera.bare ? camera.lights : 0; if (lights !== this.lights) { this.lights = lights; this.on.lamps.visible = lights > 0; if (lights) for (const [m, shapes] of this.leds) m.geometry = shapes[lights / 2 - 1]; }
    const a = post.lean, pivot = post.depth / 2, h = P.stand.height; this.lean.position.set(spot.x, -pivot, spot.z); this.heading.position.y = pivot; this.heading.rotation.y = spot.yaw; this.lean.quaternion.setFromAxisAngle(a > 1e-9 ? axis.set(post.phi.x / a, 0, post.phi.z / a) : axis.set(1, 0, 0), a);
    for (const l of this.legs) { l.scale.y = h + post.depth; l.position.y = (h - post.depth) / 2; } this.head.rotation.x = (post.tiltDeg * Math.PI) / 180;
    // The physics bends the pipe about world x and z; here it bends in the product's own axes
    const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw), wx = -post.bend.z * (PIPE_HEAD - HINGE), wz = post.bend.x * (PIPE_HEAD - HINGE), b = this.bend.value.set(wx * c - wz * s, wx * s + wz * c);
    for (const [name, y] of Object.entries(MOUNTS)) { const g = this.on[name], k = Math.min(1, Math.max(0, (y - PIPE_FOOT) / P.pipe.length)), f = (3 * k * k - k ** 3) / 2, slope = (6 * k - 3 * k * k) / 2 / P.pipe.length; g.position.x = b.x * f; g.position.z = b.y * f; g.rotation.set(b.y * slope, 0, -b.x * slope); }
  }
  /** Fine shapes close by, simple ones far away. */
  detail(d) { const level = d < NEAR + (this.level === 0 ? 1 : 0) ? 0 : 1; if (level === this.level) return; this.level = level; this.levels.forEach((l, i) => { for (const m of l) m.visible = i === level; }); }
  dispose() { this.lean.removeFromParent(); this.own.number.map.dispose(); for (const m of Object.values(this.own)) m.dispose(); }
}
const axis = new THREE.Vector3(), eyeAt = new THREE.Vector3(), eyeWay = new THREE.Vector3();

/** All the Fertobots in the picture. */
export class Bots {
  constructor(scene, world) { this.scene = scene; this.world = world; this.list = []; this.match(); }
  /** The one you have chosen. */
  get chosen() { return this.list[this.world.chosen]; }
  /** As many as there are in the field. */
  match() { const n = this.world.bots.length; while (this.list.length > n) this.list.pop().dispose(); while (this.list.length < n) { const m = new Model(this.list.length + 1); this.list.push(m); this.scene.add(m.lean); } }
  /** Stand them as the physics says; each is lit by the sky, and its green light burns while it has power. */
  update(sky) {
    const { bots } = this.world, env = sky.env?.texture; this.list.forEach((m, i) => { m.pose(bots[i]); m.own.led.emissiveIntensity = bots[i].loadW > 0 ? (0.9 + 2 * sky.dark) / sky.exposure : 0;
      const { camera } = bots[i]; m.own.flash.emissiveIntensity = camera.running && camera.lamp ? 30 / sky.exposure : 0; m.own.infrared.emissiveIntensity = camera.running && camera.infrared ? (0.05 + 1.1 * sky.dark) / sky.exposure : 0; }); // 850 nm light glows dull red
    if (env) for (const m of [...Object.values(mats), ...this.list.flatMap((b) => [b.own.pipe, b.own.name, b.own.number])]) if (m.envMap !== env) { const first = !m.envMap; m.envMap = env; if (first) m.needsUpdate = true; }
  }
  /** The white flash light of the chosen one lights up what is in front of it. Your eyes adapt to it, so it is drawn weaker than it is. */
  shine(camera, sky) {
    const { camera: c } = this.world.bot, { lens } = this.chosen, k = c.running && c.lamp ? 38 / sky.exposure : 0; U.uLamp.value.set(k, k, 0.92 * k, k > 0 ? 1 : 0); if (!k) return;
    lens.getWorldPosition(U.uLampAt.value).applyMatrix4(camera.matrixWorldInverse); U.uLampWay.value.set(0, 0, 1).transformDirection(lens.matrixWorld).transformDirection(camera.matrixWorldInverse);
  }
  /** The one whose camera is at (x, y) on the screen, in pixels, or -1. `hit`: what is under that point. */
  cameraAt(view, W, H, x, y, hit = null) {
    let best = -1, least = 1e9; this.list.forEach((m, i) => {
      m.lens.getWorldPosition(eyeAt); m.lens.getWorldDirection(eyeWay); const far = eyeAt.distanceTo(view.position), seen = eyeWay.dot(axis.subVectors(view.position, eyeAt)) > 0, size = ((0.05 / far) * H) / (2 * Math.tan((view.fov * Math.PI) / 360));
      eyeAt.addScaledVector(eyeWay, m.kind === 'ip4mp' ? -0.07 : -0.05); const on = hit?.i === i && hit.point.distanceTo(eyeAt) < (m.kind === 'ip4mp' ? 0.11 : 0.075); eyeAt.project(view); if (eyeAt.z > 1) return; const off = Math.hypot((eyeAt.x * 0.5 + 0.5) * W - x, (0.5 - eyeAt.y * 0.5) * H - y);
      if ((on || (seen && off < Math.max(size, 13) && (!hit || hit.i === i || hit.distance > far))) && off < least) { least = off; best = i; }
    }); return best;
  }
  detail(camera) { const c = camera.matrixWorld.elements; this.list.forEach((m) => { const p = m.lean.position; m.detail(Math.hypot(c[12] - p.x, c[13] - 0.7, c[14] - p.z)); }); }
  /** Which one a ray meets first, and where; or nothing. */
  hit(ray) { let first = null; this.list.forEach((m, i) => { const h = ray.intersectObject(m.lean, true).find((q) => { for (let g = q.object.parent; g; g = g.parent) if (!g.visible) return false; return true; }); if (h && (!first || h.distance < first.distance)) first = { i, point: h.point, distance: h.distance }; }); return first; }
}
