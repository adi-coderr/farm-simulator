// The product, built to the dimensions in config.js. Origin is at ground level; the front faces +z.
import * as THREE from 'three';
import { PRODUCT as P } from '../config.js';
import { PIPE_BASE, PIPE_TOP, PANEL_Y } from '../physics/post.js';

const R = P.pipe.outerDiameter / 2, RC = P.collar.diameter / 2;
const std = (color, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
export const mats = {
  white: std('#eceae2', 0.38), navy: std('#0e1f4d', 0.42), steel: std('#9aa0a6', 0.45, 0.6), alloy: std('#aeb2b4', 0.4, 0.5),
  lime: std('#a9c02c', 0.5), brass: std('#b98a3e', 0.4, 0.4), black: std('#15171b', 0.35), grey: std('#b9bcbc', 0.55),
  glass: new THREE.MeshPhysicalMaterial({ color: '#0a0d14', roughness: 0.06, clearcoat: 1 }),
};

function cells() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 672; const g = c.getContext('2d');
  g.fillStyle = '#c9ced3'; g.fillRect(0, 0, 1024, 672); g.fillStyle = '#0c1a3a'; g.fillRect(14, 14, 996, 644);
  const cols = 9, rows = 4, w = 984 / cols, h = 632 / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = 20 + i * w, y = 20 + j * h, k = g.createLinearGradient(x, y, x + w, y + h);
    k.addColorStop(0, '#1b356f'); k.addColorStop(1, '#122750'); g.fillStyle = k; g.fillRect(x + 2, y + 2, w - 4, h - 4);
    g.fillStyle = 'rgba(205,215,230,.55)'; for (const f of [0.25, 0.5, 0.75]) g.fillRect(x + w * f - 1, y + 2, 2, h - 4);
    g.fillStyle = 'rgba(205,215,230,.10)'; for (let q = 8; q < h; q += 8) g.fillRect(x + 2, y + q, w - 4, 1);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function lettering() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 2048; const g = c.getContext('2d');
  g.fillStyle = '#16233f'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 175px "Archivo Variable", Arial, sans-serif';
  [...'FERTOBOT'].forEach((l, i) => g.fillText(l, 128, 130 + i * 212));
  g.font = '600 74px "Archivo Variable", Arial, sans-serif'; g.fillText('01', 128, 1880);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function buildFertobot() {
  const root = new THREE.Group(), parts = {};
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = root) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  };
  const cyl = (r, h, seg = 40) => new THREE.CylinderGeometry(r, r, h, seg);
  const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
  const tube = (pts, r, mat, parent) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 40, r, 12), mat, 0, 0, 0, parent);

  // Stand: the legs carry on below ground, their length follows the depth control
  const S = P.stand, o = S.width / 2 - S.legWidth / 2;
  add(box(S.width, 0.03, S.width), mats.steel, 0, S.height - 0.015, 0);
  for (const y of [0.09, 0.19]) for (const s of [-1, 1]) {
    add(box(S.width - 0.02, 0.016, 0.012), mats.steel, 0, y, s * o); add(box(0.012, 0.016, S.width - 0.02), mats.steel, s * o, y, 0);
  }
  parts.legs = [-1, 1].flatMap((x) => [-1, 1].map((z) => add(box(S.legWidth, 1, S.legWidth), mats.steel, x * o, 0, z * o)));
  root.setDepth = (d) => parts.legs.forEach((l) => { l.scale.y = S.height + d; l.position.y = (S.height - d) / 2; });

  // Pipe and collars
  const p0 = PIPE_BASE + P.collar.bottomHeight, p1 = PIPE_TOP - P.collar.topHeight;
  add(cyl(RC, P.collar.bottomHeight), mats.navy, 0, PIPE_BASE + P.collar.bottomHeight / 2, 0);
  add(cyl(R, p1 - p0, 64), mats.white, 0, (p0 + p1) / 2, 0);
  add(cyl(RC, P.collar.topHeight), mats.navy, 0, PIPE_TOP - P.collar.topHeight / 2, 0);
  const h = 0.62, arc = (h / 8) / R;
  const text = add(new THREE.CylinderGeometry(R + 0.0008, R + 0.0008, h, 24, 1, true, -arc / 2, arc),
    new THREE.MeshStandardMaterial({ map: lettering(), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }), 0, p0 + 0.45, 0);
  text.castShadow = false;

  // Camera: white housing with a black lens, status light under it
  const cy = p1 - 0.05;
  add(box(0.06, 0.056, 0.075), mats.white, 0, cy, R + 0.02);
  add(cyl(0.027, 0.04), mats.black, 0, cy, R + 0.072).rotation.x = Math.PI / 2;
  add(new THREE.SphereGeometry(0.02, 24, 16), mats.glass, 0, cy, R + 0.082);
  parts.lens = new THREE.Object3D(); parts.lens.position.set(0, cy, R + 0.108); root.add(parts.lens);
  add(cyl(0.012, 0.01, 24), mats.black, 0, cy - 0.06, R + 0.002).rotation.x = Math.PI / 2;
  parts.led = add(new THREE.SphereGeometry(0.0085, 16, 12), new THREE.MeshStandardMaterial({ color: '#0b3d22', emissive: '#0fd468', emissiveIntensity: 1.6 }), 0, cy - 0.06, R + 0.007);

  // Side arm on the product's own left (the viewer's right from the front): coupling, elbow, capped riser
  const ay = PIPE_BASE + P.arm.height, reach = P.arm.reach;
  add(cyl(0.029, 0.06), mats.grey, R + 0.018, ay, 0).rotation.z = Math.PI / 2;
  add(cyl(0.031, 0.018), mats.brass, R + 0.052, ay, 0).rotation.z = Math.PI / 2;
  tube([[R + 0.05, ay, 0], [R + reach - 0.07, ay, 0], [R + reach - 0.022, ay + 0.012, 0], [R + reach - 0.006, ay + 0.055, 0], [R + reach - 0.005, ay + 0.09, 0]], 0.0165, mats.grey);
  add(cyl(0.021, 0.04), mats.navy, R + reach - 0.005, ay + 0.095, 0);
  add(cyl(0.024, 0.014), mats.brass, R + reach - 0.005, ay + 0.12, 0);
  add(box(0.085, 0.024, 0.06), mats.navy, R + reach - 0.005, ay + 0.139, 0);
  for (const s of [-1, 1]) add(box(0.006, 0.018, 0.045), mats.brass, R + reach - 0.005 + s * 0.045, ay + 0.139, 0);

  // Lime box and navy hose near the foot, on the other side
  const by = p0 + 0.12;
  add(box(0.042, 0.095, 0.062), mats.lime, -R - 0.016, by, 0.008);
  tube([[-R - 0.02, by - 0.045, 0.01], [-R - 0.06, by - 0.065, 0.012], [-R - 0.078, by - 0.12, 0.012], [-R - 0.05, by - 0.158, 0.01], [-R + 0.01, by - 0.155, 0.006]], 0.0105, mats.navy);

  // Solar panel on its bracket, lower edge to the front
  const head = new THREE.Group(); head.position.y = PANEL_Y; root.add(head); parts.head = head;
  add(box(0.056, P.panel.mountGap + 0.02, 0.05), mats.alloy, 0, PIPE_TOP + P.panel.mountGap / 2 - 0.012, -0.005);
  const { width: W, depth: D, thickness: T } = P.panel;
  add(box(W, T, D), mats.alloy, 0, 0, 0, head);
  parts.glass = new THREE.MeshPhysicalMaterial({ map: cells(), roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04 });
  const face = add(new THREE.PlaneGeometry(W - 0.012, D - 0.012), parts.glass, 0, T / 2 + 0.0008, 0, head); face.rotation.x = -Math.PI / 2; face.castShadow = false;
  add(box(W - 0.03, 0.003, D - 0.03), std('#d9dad6', 0.7), 0, -T / 2 - 0.001, 0, head);
  for (const s of [-1, 1]) { const b = add(box(0.018, 0.2, 0.008), mats.alloy, s * 0.065, PIPE_TOP + 0.045, -0.02); b.rotation.z = -s * 0.75; }
  tube([[0.12, -0.02, -0.12], [0.11, -0.07, -0.15], [0.05, -0.105, -0.14], [0.01, -0.115, -0.1], [0, -0.16, -RC - 0.004]], 0.0065, mats.black, head);
  root.setTilt = (deg) => { head.rotation.x = deg * Math.PI / 180; };
  root.setTilt(P.panel.tiltDeg); root.setDepth(0.35);
  root.parts = parts; return root;
}
