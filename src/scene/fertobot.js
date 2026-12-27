// The product, built to the dimensions in config.js. Origin is at ground level; the front faces +z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PRODUCT as P } from '../config.js';
import { HINGE, PANEL_Y, PIPE_BASE, PIPE_FOOT, PIPE_HEAD, PIPE_TOP } from '../physics/post.js';
import { lit } from './shading.js';

const R = P.pipe.outerDiameter / 2, RC = P.collar.diameter / 2, bend = { value: new THREE.Vector2() };
// The pipe is a cantilever: a load at the top bends it as (3x^2 - x^3) / 2, and it stays straight above that
const BEND = `uniform vec2 uBend; vec2 bentBy( float y ) { float k = clamp( ( y - ${PIPE_FOOT.toFixed(4)} ) / ${P.pipe.length.toFixed(4)}, 0.0, 1.0 ); return uBend * ( 3.0 * k * k - k * k * k ) * 0.5; }`;
// Rain: beads and runs of water on smooth surfaces. Soil splashed up near the ground.
const SKIN = /* glsl */`
  varying vec3 vHere; varying vec3 vFace; vec2 tip = vec2( 0.0 ); float bead = 0.0;
  float rh( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  void beads( vec2 p, float n, float share ) { float near = 1.0 - smoothstep( 0.07, 0.24, max( fwidth( p.x ), fwidth( p.y ) ) * n ); vec2 q = p * n, c = floor( q ), f = fract( q ) - 0.5; float h = rh( c ), r = 0.14 + 0.3 * rh( c + 7.1 ); if ( h > share ) return; vec2 d = f - ( vec2( rh( c + 3.3 ), rh( c + 5.7 ) ) - 0.5 ) * 0.5; float l = length( d ) / r; if ( l < 1.0 ) { tip += d / r * 1.1 * near; bead = max( bead, near ); } }`;

const mat = (color, roughness, metalness = 0, more = {}) => {
  const { bends = false, dirt = 0, type = THREE.MeshPhysicalMaterial, ...rest } = more, m = new type({ color, roughness, metalness, ...rest }); m.userData.shiny = true;
  return lit(m, { key: `bot${bends}${dirt}${!!rest.map}${!!rest.transparent}${!!rest.clearcoat}`, pars: `varying vec3 vHere; varying vec3 vFace; ${bends ? BEND : ''}`, move: [['begin_vertex', `vHere = position; vFace = normal; ${bends ? `float yy = position.y + ${bends.toFixed(4)}; transformed.xz += bentBy( yy );` : ''}`]], uniforms: { uBend: bend }, fragPars: SKIN, fragment: [
    ['color_fragment', `if ( uRain > 0.02 ) { vec3 a = abs( vFace ); vec2 p = a.y > 0.7 ? vHere.xz : vec2( a.x > a.z ? vHere.z : vHere.x, vHere.y ); if ( ${bends ? 'true' : 'false'} ) p.x = atan( vHere.x, vHere.z ) * 0.055; beads( p, 95.0, uRain * 0.62 ); beads( p + 0.37, 190.0, uRain * 0.55 ); }
      ${dirt ? `{ float s = smoothstep( 0.52, 0.3, vHere.y + ${dirt.toFixed(3)} ); vec3 q = vHere * 300.0, c = floor( q ); float n = rh( c.xy + c.z * 7.3 ), r = length( fract( q ) - 0.5 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.085, 0.048 ), s * s * 0.22 + 0.6 * step( 1.0 - 0.2 * s * s, n ) * smoothstep( 0.5, 0.3, r ) ); }` : ''}`],
    ['roughnessmap_fragment', 'roughnessFactor = mix( roughnessFactor, mix( 0.06, 0.3, metalness ), bead ); roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.55, uRain );'],
    ['normal_fragment_maps', 'if ( bead > 0.0 ) { vec3 dx = normalize( dFdx( vViewPosition ) ), dy = normalize( cross( normal, dx ) ); normal = normalize( normal + ( dx * tip.x + dy * tip.y ) * mix( 0.5, 0.22, metalness ) ); }']] });
};
export const mats = {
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
function lettering() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 4096; const g = c.getContext('2d'); g.fillStyle = '#16233f'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 350px "Archivo Variable", Arial, sans-serif';
  [...'FERTOBOT'].forEach((l, i) => g.fillText(l, 256, 260 + i * 424)); g.font = '600 148px "Archivo Variable", Arial, sans-serif'; g.fillText('01', 256, 3760); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}

export function buildFertobot() {
  const root = new THREE.Group(), parts = {}, mounts = [];
  const add = (geo, m, x = 0, y = 0, z = 0, parent = root) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
  const cyl = (r, h, seg = 48) => new THREE.CylinderGeometry(r, r, h, seg), box = (x, y, z, r = 0.003) => new RoundedBoxGeometry(x, y, z, 3, Math.min(r, x / 2.1, y / 2.1, z / 2.1));
  const ring = (r, h, e = 0.003) => new THREE.LatheGeometry([[0, -h / 2], [r - e, -h / 2], [r, -h / 2 + e], [r, h / 2 - e], [r - e, h / 2], [0, h / 2]].map(([x, y]) => new THREE.Vector2(x, y)), 64); // collar with a softened edge
  const tube = (pts, r, m, parent) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 64, r, 14), m, 0, 0, 0, parent);
  /** Parts fixed to the pipe at one height; they shift and tilt with it when it bends. */
  const mount = (y) => { const g = new THREE.Group(); g.position.y = y; root.add(g); mounts.push([g, y]); return g; };
  const bolt = (x, y, z, axis, parent, r = 0.0065) => { const b = add(new THREE.CylinderGeometry(r, r, 0.005, 6), mats.alloy, x, y, z, parent); if (axis === 'z') b.rotation.x = Math.PI / 2; if (axis === 'x') b.rotation.z = Math.PI / 2; add(new THREE.SphereGeometry(r * 0.62, 12, 8), mats.alloy, x, y, z, parent); };

  // Stand: the legs carry on below ground, their length follows the depth control
  const S = P.stand, o = S.width / 2 - S.legWidth / 2; add(box(S.width, 0.03, S.width, 0.004), mats.steel, 0, S.height - 0.015, 0);
  for (const y of [0.09, 0.19]) for (const s of [-1, 1]) { add(box(S.width - 0.02, 0.016, 0.012, 0.002), mats.steel, 0, y, s * o); add(box(0.012, 0.016, S.width - 0.02, 0.002), mats.steel, s * o, y, 0); }
  for (const x of [-1, 1]) for (const z of [-1, 1]) bolt(x * (o - 0.002), S.height + 0.002, z * (o - 0.002), 'y', root);
  parts.legs = [-1, 1].flatMap((x) => [-1, 1].map((z) => add(box(S.legWidth, 1, S.legWidth, 0.003), mats.steel, x * o, 0, z * o)));
  root.setDepth = (d) => parts.legs.forEach((l) => { l.scale.y = S.height + d; l.position.y = (S.height - d) / 2; });

  // Pipe and collars
  const p0 = PIPE_FOOT, p1 = PIPE_HEAD, mid = (p0 + p1) / 2; add(ring(RC, P.collar.bottomHeight), mats.navy, 0, PIPE_BASE + P.collar.bottomHeight / 2, 0); for (const a of [0.8, 2.4, 3.9, 5.5]) { const b = new THREE.Group(); b.rotation.y = a; root.add(b); bolt(0, PIPE_BASE + 0.03, RC + 0.0015, 'z', b, 0.0045); }
  const pipe = mat('#e9e7df', 0.34, 0, { clearcoat: 0.35, clearcoatRoughness: 0.25, bends: mid, dirt: mid }); add(new THREE.CylinderGeometry(R, R, p1 - p0, 96, 28), pipe, 0, mid, 0);
  const h = 0.62, arc = h / 8 / R, ty = p0 + 0.45, print = mat('#ffffff', 0.4, 0, { map: lettering(), transparent: true, polygonOffset: true, polygonOffsetFactor: -2, bends: ty, type: THREE.MeshStandardMaterial }); add(new THREE.CylinderGeometry(R + 0.0006, R + 0.0006, h, 32, 24, true, -arc / 2, arc), print, 0, ty, 0).castShadow = false;
  const top = mount(PIPE_HEAD); add(ring(RC, P.collar.topHeight), mats.navy, 0, P.collar.topHeight / 2, 0, top); for (const a of [0.8, 2.4, 3.9, 5.5]) { const b = new THREE.Group(); b.rotation.y = a; top.add(b); bolt(0, 0.025, RC + 0.0015, 'z', b, 0.0045); }

  // Camera: white housing with a black lens, status light under it
  const cam = mount(p1 - 0.05); add(box(0.06, 0.056, 0.075, 0.007), mats.white, 0, 0, R + 0.02, cam);
  add(new THREE.LatheGeometry([[0.0195, 0], [0.0265, 0], [0.0275, 0.002], [0.0275, 0.036], [0.0255, 0.039], [0.0215, 0.039], [0.0195, 0.031], [0.0195, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 64), mats.black, 0, 0, R + 0.054, cam).rotation.x = Math.PI / 2;
  const eye = add(new THREE.SphereGeometry(0.0225, 40, 20, 0, Math.PI * 2, 0, 1.05), mats.glass, 0, 0, R + 0.0655, cam); eye.rotation.x = Math.PI / 2; for (const x of [-1, 1]) bolt(x * 0.0235, 0.021, R + 0.0575, 'z', cam, 0.0028);
  parts.lens = new THREE.Object3D(); parts.lens.position.set(0, 0, R + 0.108); cam.add(parts.lens); add(cyl(0.012, 0.01, 32), mats.black, 0, -0.06, R + 0.002, cam).rotation.x = Math.PI / 2;
  parts.led = add(new THREE.SphereGeometry(0.0085, 24, 16), lit(new THREE.MeshStandardMaterial({ color: '#0b3d22', emissive: '#0fd468', emissiveIntensity: 1, roughness: 0.25 }), { key: 'led' }), 0, -0.06, R + 0.007, cam);

  // Side arm on the product's own left (the viewer's right from the front): coupling, elbow, capped riser
  const ay = PIPE_BASE + P.arm.height, reach = P.arm.reach, arm = mount(ay); add(ring(0.029, 0.06), mats.grey, R + 0.018, 0, 0, arm).rotation.z = Math.PI / 2; add(ring(0.031, 0.018, 0.002), mats.brass, R + 0.052, 0, 0, arm).rotation.z = Math.PI / 2;
  tube([[R + 0.05, 0, 0], [R + reach - 0.07, 0, 0], [R + reach - 0.022, 0.012, 0], [R + reach - 0.006, 0.055, 0], [R + reach - 0.005, 0.09, 0]], 0.0165, mats.grey, arm); add(ring(0.021, 0.04), mats.navy, R + reach - 0.005, 0.095, 0, arm); add(ring(0.024, 0.014, 0.002), mats.brass, R + reach - 0.005, 0.12, 0, arm);
  add(box(0.085, 0.024, 0.06, 0.005), mats.navy, R + reach - 0.005, 0.139, 0, arm); for (const s of [-1, 1]) add(box(0.006, 0.018, 0.045, 0.002), mats.brass, R + reach - 0.005 + s * 0.045, 0.139, 0, arm);

  // Lime box and navy hose near the foot, on the other side
  const by = mount(p0 + 0.12); add(box(0.042, 0.095, 0.062, 0.006), mats.lime, -R - 0.016, 0, 0.008, by); for (const s of [-1, 1]) bolt(-R - 0.0375, s * 0.036, 0.008, 'x', by, 0.0035);
  tube([[-R - 0.02, -0.045, 0.01], [-R - 0.06, -0.065, 0.012], [-R - 0.078, -0.12, 0.012], [-R - 0.05, -0.158, 0.01], [-R + 0.01, -0.155, 0.006]], 0.0105, mats.navy, by);

  // Solar panel on its bracket, lower edge to the front
  const { width: W, depth: D, thickness: T, mountGap: M } = P.panel, head = (parts.head = new THREE.Group()); head.position.y = PANEL_Y - PIPE_HEAD; top.add(head); const above = P.collar.topHeight; add(box(0.056, M + 0.02, 0.05, 0.004), mats.alloy, 0, above + M / 2 - 0.012, -0.005, top);
  const e = 0.013; for (const s of [-1, 1]) { add(box(W, T, e, 0.002), mats.alloy, 0, 0, s * (D - e) / 2, head); add(box(e, T, D - e * 2, 0.002), mats.alloy, s * (W - e) / 2, 0, 0, head); add(box(0.02, 0.004, D - 0.03, 0.001), mats.alloy, s * (W / 2 - 0.016), -T / 2 + 0.002, 0, head); }
  parts.glass = mat('#ffffff', 0.2, 0, { map: cells(), clearcoat: 1, clearcoatRoughness: 0.035 }); const face = add(new THREE.PlaneGeometry(W - e * 2 + 0.002, D - e * 2 + 0.002), parts.glass, 0, T / 2 - 0.0022, 0, head); face.rotation.x = -Math.PI / 2; face.castShadow = false; add(new THREE.BoxGeometry(W - e, 0.004, D - e), mats.back, 0, T / 2 - 0.0045, 0, head);
  add(box(0.11, 0.022, 0.07, 0.004), mats.black, 0.12, -0.002, -0.12, head); add(box(0.16, 0.012, 0.05, 0.002), mats.alloy, 0, -T / 2 - 0.004, 0, head); for (const s of [-1, 1]) { const b = add(box(0.018, 0.126, 0.008, 0.002), mats.alloy, s * 0.052, above + 0.036, -0.02, top); b.rotation.z = -s * 0.75; }
  tube([[0.12, -0.012, -0.12], [0.118, -0.045, -0.14], [0.085, -0.095, -0.15], [0.03, -0.112, -0.125], [0.004, -0.125, -0.09], [0, -0.17, -RC - 0.005]], 0.006, mats.rubber, head);
  root.setTilt = (deg) => { head.rotation.x = (deg * Math.PI) / 180; };

  /** Bend the pipe; b is the physics hinge angle about world x and z, yaw the way the Fertobot faces. */
  root.setBend = (b, yaw) => {
    const c = Math.cos(yaw), s = Math.sin(yaw), wx = -b.z * (PIPE_HEAD - HINGE), wz = b.x * (PIPE_HEAD - HINGE); bend.value.set(wx * c - wz * s, wx * s + wz * c); // tip movement, in the product's own axes
    for (const [g, y] of mounts) { const k = Math.min(1, Math.max(0, (y - PIPE_FOOT) / P.pipe.length)), f = (3 * k * k - k ** 3) / 2, slope = (6 * k - 3 * k * k) / 2 / P.pipe.length; g.position.x = bend.value.x * f; g.position.z = bend.value.y * f; g.rotation.set(bend.value.y * slope, 0, -bend.value.x * slope); }
  };
  root.shiny = [...Object.values(mats), pipe, print, parts.glass]; root.setTilt(P.panel.tiltDeg); root.setDepth(0.35); root.setBend({ x: 0, z: 0 }, 0); root.parts = parts; return root;
}
