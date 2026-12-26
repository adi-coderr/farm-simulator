// Falling rain. Each drop is a real drop: size from the Marshall-Palmer spectrum, gravity against
// quadratic drag, carried by the wind and gusts. We draw a sample of them in a box round the viewer.
import * as THREE from 'three';
import { PRODUCT as P } from '../config.js';
import { G, dropConcentration, sampleDrop, terminalVelocity } from '../physics/air.js';
import { PANEL_Y, PIPE_BASE, PIPE_TOP } from '../physics/post.js';
import { groundHeight } from './farm.js';

const MAX = 14000, SIZE = 13, HIGH = 7.5, SHUTTER = 1 / 45, DROPLETS = 2600;

export class Rainfall {
  constructor(scene) {
    this.p = new Float32Array(MAX * 3); this.v = new Float32Array(MAX * 3); this.D = new Float32Array(MAX); this.live = 0;
    const g = new THREE.BufferGeometry(); this.line = new Float32Array(MAX * 6); this.alpha = new Float32Array(MAX * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.line, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('a', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.color = { value: new THREE.Color() };
    this.streaks = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: this.color },
      vertexShader: 'attribute float a; varying float k; void main(){ vec4 m = modelViewMatrix*vec4(position,1.); k = a*smoothstep(.25,1.2,-m.z)*clamp(5./-m.z,.35,1.); gl_Position = projectionMatrix*m; }',
      fragmentShader: 'uniform vec3 c; varying float k; void main(){ gl_FragColor = vec4(c, k); }' }));
    this.streaks.frustumCulled = false; scene.add(this.streaks);

    // Splash and drip droplets: plain ballistic flight
    this.sp = new Float32Array(DROPLETS * 3).fill(-50); this.sv = new Float32Array(DROPLETS * 3); this.next = 0; this.dripDebt = 0;
    const s = new THREE.BufferGeometry(); s.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(s, new THREE.PointsMaterial({ size: 0.007, transparent: true, opacity: 0.75, depthWrite: false })); this.points.frustumCulled = false; scene.add(this.points);
    this.a = new THREE.Vector3(); this.inv = new THREE.Matrix4();
  }
  #spawn(i, box, R, wind, anywhere) {
    const D = (this.D[i] = sampleDrop(R)), vt = terminalVelocity(D), k = i * 3, y = anywhere ? Math.random() * HIGH : HIGH + Math.random() * 0.4;
    this.p[k] = box.x + (Math.random() - 0.5) * SIZE; this.p[k + 1] = y; this.p[k + 2] = box.z + (Math.random() - 0.5) * SIZE;
    const w = wind.at(Math.max(y, 0.5)); this.v[k] = w.x; this.v[k + 1] = -vt; this.v[k + 2] = w.z;
  }
  #splash(x, y, z, D, n) {
    for (let j = 0; j < n; j++) {
      const k = this.next * 3, a = Math.random() * 6.283, s = (0.35 + Math.random() * 0.9) * Math.min(1.5, D / 2.5); this.next = (this.next + 1) % DROPLETS;
      this.sp[k] = x; this.sp[k + 1] = y + 0.005; this.sp[k + 2] = z; this.sv[k] = Math.cos(a) * s * 0.7; this.sv[k + 1] = 0.6 + s; this.sv[k + 2] = Math.sin(a) * s * 0.7;
    }
  }
  update(dt, world, camera, target, bot) {
    const R = world.now.rain, { wind } = world, gust = world.gust;
    const want = R < 0.05 ? 0 : Math.min(MAX, Math.round(dropConcentration(R) * 8)); // about 8 of every 1270 m3 worth
    // Keep the box between the viewer and what they look at
    const view = this.a.copy(target).sub(camera.position).setLength(Math.min(4.5, camera.position.distanceTo(target))).add(camera.position), box = { x: view.x, z: view.z };
    const gustNow = [0.2, 1, 2, 4, 6, 8].map((y) => wind.at(y, gust));
    while (this.live < want) this.#spawn(this.live++, box, R, wind, true);
    this.live = Math.max(want, 0);

    const panel = bot.parts.head; panel.updateWorldMatrix(true, false); const M = this.inv.copy(panel.matrixWorld).invert(), q = new THREE.Vector3(), q0 = new THREE.Vector3();
    const { p, v, line, alpha } = this, hw = P.panel.width / 2, hd = P.panel.depth / 2, h2 = SIZE / 2, r2 = (P.pipe.outerDiameter / 2) ** 2, standing = world.post.lean < 0.3;
    const steps = Math.max(1, Math.ceil(dt / 0.02)), h = dt / steps;
    for (let i = 0; i < this.live; i++) {
      const k = i * 3, vt = terminalVelocity(this.D[i]), drag = G / (vt * vt); let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        const y = p[k + 1], w = gustNow[y < 0.5 ? 0 : y < 1.5 ? 1 : y < 3 ? 2 : y < 5 ? 3 : y < 7 ? 4 : 5];
        const rx = v[k] - w.x, ry = v[k + 1], rz = v[k + 2] - w.z, c = Math.min(drag * Math.hypot(rx, ry, rz) * h, 0.9);
        v[k] -= rx * c; v[k + 1] -= ry * c + G * h; v[k + 2] -= rz * c;
        const ox = p[k], oy = y, oz = p[k + 2]; p[k] += v[k] * h; p[k + 1] += v[k + 1] * h; p[k + 2] += v[k + 2] * h;
        if (Math.abs(ox) < 2.2 && Math.abs(oz) < 2.2 && oy < 2) {
          q0.set(ox, oy, oz).applyMatrix4(M); q.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(M);
          if (q0.y > 0.013 && q.y <= 0.013) {
            const f = (q0.y - 0.013) / (q0.y - q.y), x = q0.x + (q.x - q0.x) * f, z = q0.z + (q.z - q0.z) * f;
            if (Math.abs(x) < hw && Math.abs(z) < hd) { this.#splash(ox + (p[k] - ox) * f, oy + (p[k + 1] - oy) * f, oz + (p[k + 2] - oz) * f, this.D[i], 3); dead = true; }
          } else if (standing && p[k + 1] > PIPE_BASE && p[k + 1] < PIPE_TOP && p[k] ** 2 + p[k + 2] ** 2 < r2) { this.#splash(p[k], p[k + 1], p[k + 2], this.D[i], 1); dead = true; }
        }
        if (!dead && p[k + 1] < 0.12) { const g = groundHeight(p[k], p[k + 2]); if (p[k + 1] <= g) { if (Math.hypot(p[k] - camera.position.x, p[k + 2] - camera.position.z) < 6) this.#splash(p[k], g, p[k + 2], this.D[i], 2); dead = true; } }
      }
      if (dead) this.#spawn(i, box, R, wind, false);
      for (const [o, b] of [[0, box.x], [2, box.z]]) { const e = p[k + o] - b; if (e > h2) p[k + o] -= SIZE; else if (e < -h2) p[k + o] += SIZE; }
      const j = i * 6; // streak length = what a 1/45 s exposure would smear
      line[j] = p[k]; line[j + 1] = p[k + 1]; line[j + 2] = p[k + 2]; line[j + 3] = p[k] - v[k] * SHUTTER; line[j + 4] = p[k + 1] - v[k + 1] * SHUTTER; line[j + 5] = p[k + 2] - v[k + 2] * SHUTTER;
      const a = Math.min(0.85, 0.22 + this.D[i] * 0.17); alpha[i * 2] = a; alpha[i * 2 + 1] = a * 0.3;
    }
    const g = this.streaks.geometry; g.setDrawRange(0, this.live * 2); g.attributes.position.needsUpdate = g.attributes.a.needsUpdate = true; this.streaks.visible = this.live > 0;

    // Water caught by the panel leaves its lowest edge in 5 mm drips
    const n = world.post.panelNormal;
    this.dripDebt += Math.max(0, n.y) * P.panel.width * P.panel.depth * (R / 3.6e6) * dt / 5e-8;
    while (this.dripDebt >= 1) {
      this.dripDebt -= 1; const k = this.next * 3; this.next = (this.next + 1) % DROPLETS;
      q.set((Math.random() - 0.5) * 2 * hw, -0.014, hd + 0.004).applyMatrix4(panel.matrixWorld); this.sp.set([q.x, q.y, q.z], k); this.sv.set([0, 0, 0], k);
    }
    const w = gustNow[1];
    for (let i = 0; i < DROPLETS; i++) {
      const k = i * 3; if (this.sp[k + 1] < -1) continue;
      this.sv[k] += (w.x - this.sv[k]) * dt * 0.9; this.sv[k + 1] -= G * dt; this.sv[k + 2] += (w.z - this.sv[k + 2]) * dt * 0.9;
      for (let c = 0; c < 3; c++) this.sp[k + c] += this.sv[k + c] * dt;
      if (this.sp[k + 1] < -0.05) this.sp[k + 1] = -50;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    const b = 0.25 + 0.65 * THREE.MathUtils.smoothstep(world.sun.elevation, -8, 12); this.color.value.setRGB(b, b * 1.02, b * 1.05); this.points.material.color.setRGB(b, b, b);
  }
}
