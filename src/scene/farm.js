// The field, its red-soil path, crops, neighbours and trees. The Fertobot stands at (0, 0),
// dug in at the north-west corner; the crop runs away to the south and east.
import * as THREE from 'three';
import { SITE } from '../config.js';
import { swayInWind } from './shading.js';

export const FIELD = { x0: -1.1, z0: -1.1, size: 34 }, ROW = 0.75, RIDGE = 0.12;
const PATH = -0.055; // the path lies a little below the field
let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const inside = (x, z) => smooth(-0.35, 0.2, Math.min(x - FIELD.x0, z - FIELD.z0, FIELD.x0 + FIELD.size - x, FIELD.z0 + FIELD.size - z));

/** Ground height: ridges under the crop rows, level where the stand is dug in. */
export function groundHeight(x, z) {
  const ridge = 0.5 - 0.5 * Math.cos((2 * Math.PI * x) / ROW), near = smooth(0.16, 0.42, Math.hypot(x, z));
  const clods = 0.012 * (Math.sin(x * 21 + Math.sin(z * 9) * 2) * Math.sin(z * 17 + x * 5));
  const k = inside(x, z);
  return k * near * ((ridge - 0.35) * RIDGE + clods) + (1 - near) * 0.006 + (1 - k) * PATH;
}

function canvas(size, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const speckle = (base, n, spread) => (g, s) => {
  g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) {
    const k = (rnd() - 0.5) * spread, r = 0.6 + rnd() ** 3 * 7, x = rnd() * s, y = rnd() * s;
    g.fillStyle = `rgba(${base.map((b) => Math.round(b + k * (0.6 + b / 160))).join()},${0.25 + rnd() * 0.4})`;
    for (const dx of [0, -s, s]) for (const dy of [0, -s, s]) { if (x + dx < -9 || x + dx > s + 9 || y + dy < -9 || y + dy > s + 9) continue; g.beginPath(); g.ellipse(x + dx, y + dy, r, r * 0.65, k, 0, 7); g.fill(); }
  }
};

function leaf(len, width, yaw, rise, droop, y0, n, out) { // curved broad leaf folded along its midrib
  const base = out.pos.length / 3, c = Math.cos(yaw), s = Math.sin(yaw), tint = 0.82 + rnd() * 0.36;
  let r = 0, y = y0, a = rise;
  for (let i = 0; i <= n; i++) {
    const t = i / n, w = width * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94) ** 0.72) * 0.5 + (i ? 0 : 0.004);
    for (const side of [-1, 0, 1]) {
      const lift = side ? w * 0.42 : 0, k = side * w, wave = side * Math.sin(t * 9 + yaw) * 0.008;
      out.pos.push(r * c - k * s, y + lift + wave, r * s + k * c); 
      const m = (side ? 0.92 : 1.32) * tint * (0.62 + 0.45 * Math.min(1, y / 0.4));
      out.col.push(0.235 * m, 0.42 * m, 0.095 * m);
    }
    r += (len / n) * Math.cos(a); y += (len / n) * Math.sin(a); a -= droop / n;
    if (i < n) for (const q of [0, 1]) { const j = base + i * 3 + q; out.idx.push(j, j + 3, j + 1, j + 1, j + 3, j + 4); }
  }
}
function plant(n = 13, segments = 7) {
  const out = { pos: [], col: [], idx: [] }, H = SITE.cropHeight;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1); // low wide leaves, small upright ones on top
    leaf(0.31 - 0.15 * t + rnd() * 0.04, 0.19 - 0.08 * t, i * 2.4 + rnd() * 0.5, 0.55 + 0.6 * t + rnd() * 0.2, 1.7 - 0.7 * t, 0.05 + t * (H - 0.18), segments, out);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.setIndex(out.idx); g.computeVertexNormals(); return g;
}

export function buildFarm() {
  const farm = new THREE.Group(), wetMats = [];
  const soilMat = (map, color = '#fff') => { const m = new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 1.5, color, roughness: 1 }); m.userData.dry = new THREE.Color(color); wetMats.push(m); return m; };

  // Field soil with real ridges, fine near the post
  const nx = 460, nz = 150, pos = [], uv = [], idx = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = FIELD.x0 - 0.4 + (FIELD.size + 0.8) * i / nx, z = FIELD.z0 - 0.4 + (FIELD.size + 0.8) * (j / nz) ** 1.7;
    pos.push(x, groundHeight(x, z), z); uv.push(x / 1.6, z / 1.6);
    if (i < nx && j < nz) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const field = new THREE.Mesh(g, soilMat(canvas(512, speckle([112, 78, 54], 5200, 70)))); field.receiveShadow = true; farm.add(field);

  // Path of red soil around the field, then the neighbours' green rows out to the horizon
  const red = new THREE.Mesh(new THREE.PlaneGeometry(FIELD.size + 7, FIELD.size + 7), soilMat(canvas(512, speckle([142, 78, 46], 5200, 60), 24)));
  red.rotation.x = -Math.PI / 2; red.position.set(FIELD.x0 + FIELD.size / 2, PATH + 0.002, FIELD.z0 + FIELD.size / 2); red.receiveShadow = true; farm.add(red);
  const rows = canvas(512, (c, s) => {
    speckle([88, 82, 44], 1200, 40)(c, s);
    for (let r = 0; r < 4; r++) for (let i = 0; i < 1500; i++) {
      const k = rnd(), x = (r + 0.5) * s / 4 + (rnd() + rnd() - 1) * 50;
      c.fillStyle = `rgb(${62 + k * 60},${104 + k * 62},${32 + k * 24})`; c.beginPath(); c.ellipse(x, rnd() * s, 3 + rnd() * 7, 2 + rnd() * 5, rnd() * 3, 0, 7); c.fill();
    }
  }, 300);
  const far = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ map: rows, roughness: 1 }));
  far.rotation.x = -Math.PI / 2; far.position.y = -0.1; far.receiveShadow = true; farm.add(far);

  // Crop
  const leafMat = swayInWind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62 }), SITE.cropHeight, 0.009);
  const spots = [];
  for (let x = Math.ceil(FIELD.x0 / ROW) * ROW + ROW / 2; x < FIELD.x0 + FIELD.size - 0.4; x += ROW)
    for (let z = FIELD.z0 + 0.35; z < FIELD.z0 + FIELD.size - 0.3; z += 0.46) spots.push([x + (rnd() - 0.5) * 0.08, z + (rnd() - 0.5) * 0.14]);
  // Detailed, shadow-casting plants near the Fertobot; lighter ones further out
  const kinds = Array.from({ length: 6 }, () => []); spots.forEach((s, i) => kinds[(Math.hypot(...s) < 8 ? 0 : 3) + (i % 3)].push(s));
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  kinds.forEach((list, kind) => {
    const mesh = new THREE.InstancedMesh(kind < 3 ? plant() : plant(9, 3), leafMat, list.length); mesh.castShadow = mesh.receiveShadow = kind < 3; mesh.frustumCulled = false;
    list.forEach(([x, z], i) => {
      const k = 0.82 + rnd() * 0.36;
      mesh.setMatrixAt(i, M.compose(new THREE.Vector3(x, groundHeight(x, z) - 0.01, z), Q.setFromAxisAngle(up, rnd() * 7), new THREE.Vector3(k, k, k)));
      mesh.setColorAt(i, new THREE.Color().setHSL(0.25, 0.2, 0.86 + rnd() * 0.14));
    });
    farm.add(mesh);
  });

  // Standing water: one level sheet that shows only where the furrows dip below it
  const water = new THREE.Mesh(new THREE.PlaneGeometry(FIELD.size - 0.5, FIELD.size - 0.5),
    new THREE.MeshPhysicalMaterial({ color: '#4a3a2c', roughness: 0.05, transparent: true, opacity: 0.82 }));
  water.rotation.x = -Math.PI / 2; water.position.set(FIELD.x0 + FIELD.size / 2, 0, FIELD.z0 + FIELD.size / 2); water.visible = false; water.receiveShadow = true; farm.add(water);

  // Trees: crossed cut-outs round the horizon
  const treeTex = [0, 1, 2].map(() => {
    const t = canvas(256, (c, s) => {
      c.clearRect(0, 0, s, s); c.fillStyle = '#4c3b2b'; c.fillRect(s / 2 - 6, s * 0.6, 12, s * 0.4);
      for (let i = 0; i < 620; i++) {
        const a = rnd() * 7, r = Math.sqrt(rnd()), x = s / 2 + Math.cos(a) * r * s * 0.4, y = s * 0.4 + Math.sin(a) * r * s * 0.34 + Math.sin(x * 0.07) * 8, k = 1 - (y / s) * 0.8 + rnd() * 0.25;
        c.fillStyle = `rgb(${44 + k * 46},${64 + k * 58},${30 + k * 22})`; c.beginPath(); c.ellipse(x, y, 5 + rnd() * 11, 4 + rnd() * 8, a, 0, 7); c.fill();
      }
    }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
  treeTex.forEach((map) => {
    const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.48, 0), n = 110;
    for (let i = 0; i < 4; i++) geo.attributes.normal.setXYZ(i, 0, 1, 0); // lit from above whichever way they face
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.FrontSide }), n);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, d = 150 + rnd() * 230, h = 7 + rnd() * 8;
      mesh.setMatrixAt(i, M.compose(new THREE.Vector3(Math.cos(a) * d, -0.1, Math.sin(a) * d), Q.setFromAxisAngle(up, -a - Math.PI / 2), new THREE.Vector3(h * 1.1, h, h)));
    }
    mesh.frustumCulled = false; farm.add(mesh);
  });

  /** wetness 0..1 of the top soil, pond in metres of water averaged over the ground. */
  farm.update = (wetness, pond) => {
    for (const m of wetMats) { m.color.copy(m.userData.dry).multiplyScalar(1 - 0.5 * wetness); m.roughness = 1 - 0.45 * wetness ** 2; }
    water.visible = pond > 0.0004;
    // Water gathers in the bottom of a cosine furrow; near the bottom that is a parabola,
    // so area = 4/3 (ROW/pi) level^1.5 / sqrt(RIDGE), which gives the level for a given volume.
    water.position.y = -0.35 * RIDGE + Math.pow(pond * 0.75 * Math.PI * Math.sqrt(RIDGE), 2 / 3);
  };
  farm.water = water; return farm;
}
