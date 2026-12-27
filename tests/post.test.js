import test from 'node:test';
import assert from 'node:assert/strict';
import { near, run, soil, windy } from './helpers.js';
import { PRODUCT } from '../src/config.js';
import { BEND_K, HINGE, MASSES, PANEL_Y, PIPE_FOOT, PIPE_HEAD, PIPE_I, Post, TOTAL_MASS, plateForce, soilCapacity } from '../src/physics/post.js';

const still = () => windy(0);
test('pipe: bends as beam theory says', () => {
  const L = PRODUCT.pipe.length, F = 120, beam = (F * L ** 3) / (3 * PRODUCT.pipe.stiffness * PIPE_I), arm = PIPE_HEAD - HINGE;
  near((F * arm * arm) / BEND_K, beam, beam * 0.05, 'top movement, m'); assert.ok(beam > 0.007 && beam < 0.01); assert.ok(HINGE > PIPE_FOOT);
});
test('panel: wind-tunnel force coefficients, weaker than the endless-plate formula when steep', () => {
  near(plateForce(1).cn, 1.17, 0.01); near(plateForce(Math.sin(20 * Math.PI / 180)).cn, 0.9, 0.01); near(plateForce(Math.sin(40 * Math.PI / 180)).cn, 1.45, 0.01); near(plateForce(0).cn, 0, 1e-9);
});
test('panel: steady wind force matches q A Cn worked by hand', () => {
  const p = new Post(), w = { speed: 0, gust: () => null, at: () => ({ x: 0, y: 0, z: -10 }) }; // steady 10 m/s from the south
  for (let i = 0; i < 100; i++) p.step(0.02, w, 1.2, soil(0.2));
  const n = p.panelNormal, s = Math.abs(n.z), hand = 0.5 * 1.2 * 100 * 0.64 * 0.42 * plateForce(s).cn;
  near(Math.hypot(p.forces.panel.x, p.forces.panel.y, p.forces.panel.z), hand, hand * 0.02, 'N');
});
test('panel: wind along the glass still pulls on its frame', () => {
  const p = new Post(), a = Post.heading({ x: 1, y: 0, z: 0 }), w = { speed: 0, gust: () => null, at: () => ({ x: a.x * 10, y: 0, z: a.z * 10 }) }; for (let i = 0; i < 50; i++) p.step(0.02, w, 1.2, soil(0.2));
  near(p.forces.panel.x * a.x + p.forces.panel.z * a.z, 0.5 * 1.2 * 100 * 0.025 * 0.42, 0.03, 'N');
});
test('wind force does not depend on how many pictures a second are drawn', () => {
  const peak = (fps) => { const p = new Post(), w = windy(15, 135), th = soil(0.22); let m = 0; for (let i = 0; i < 12 * fps; i++) { w.step(1 / fps); p.step(1 / fps, w, 1.12, th); m = Math.max(m, p.demand); } return m; };
  const a = peak(30); near(peak(60), a, a * 0.02); near(peak(125), a, a * 0.02);
});
test('stand: deeper and drier holds better', () => {
  assert.ok(soilCapacity(soil(0.2), 0.35) > 2 * soilCapacity(soil(0.42), 0.35)); assert.ok(soilCapacity(soil(0.2), 0.35) > 3 * soilCapacity(soil(0.2), 0.15));
});
test('stands in still air; a shove moves the top a visible centimetre or two and it springs back', () => {
  const p = new Post(), w = still(); run(p, w, 0.22, 3); assert.ok(p.lean < 1e-6);
  p.shove(120, 1.2, { x: 1, z: 0 }); let max = 0;
  for (let i = 0; i < 50; i++) { run(p, w, 0.22, 0.02); max = Math.max(max, p.place({ x: 0, y: PANEL_Y, z: 0 }).x); }
  run(p, w, 0.22, 5); const rest = p.place({ x: 0, y: PANEL_Y, z: 0 }).x;
  assert.ok(max > 0.01 && max < 0.035, `top moved ${max} m`); assert.ok(rest >= 0 && rest < max / 3, `rests at ${rest} m`);
});
test('a free swing loses energy and never gains it', () => {
  const p = new Post(), w = still(), th = soil(0.22), E = () => { const c = p.bend; return 0.5 * BEND_K * (c.x ** 2 + c.z ** 2); };
  p.top.x = 0.01; let peak = E(); for (let s = 0; s < 6; s++) { let m = 0; for (let i = 0; i < 25; i++) { p.step(0.01, w, 0, th); m = Math.max(m, E()); } assert.ok(m <= peak * 1.0001, `${m} after ${peak}`); peak = m; }
  assert.ok(peak < 0.2 * 0.5 * BEND_K * 1e-4, 'mostly died away in 1.5 s');
});
test('survives a storm in firm soil, falls in soaked soil when shallow', () => {
  const firm = new Post(); run(firm, windy(22), 0.22, 60); assert.ok(firm.lean < 0.03, `lean ${firm.lean}`);
  const weak = new Post(); weak.depth = 0.12; run(weak, windy(27), 0.43, 60);
  assert.ok(weak.fallen, `lean ${weak.lean}`); assert.ok(weak.lean < 1.8, 'comes to rest on the ground');
});
test('falls as fast as a free pendulum, a little slower for the soil', () => {
  const p = new Post(), w = still(); p.depth = 0.1; p.phi.x = p.top.x = 0.6; let t = 0; while (p.lean < 1.25 && t < 5) { p.step(0.01, w, 1.2, soil(0.43)); t += 0.01; }
  let J = 0, mgh = 0; for (const [m, y] of MASSES) { J += m * (y + 0.05) ** 2; mgh += m * 9.81 * (y + 0.05); }
  let a = 0.6, v = 0, T = 0; while (a < 1.25) { v += (mgh / J) * Math.sin(a) * 1e-4; a += v * 1e-4; T += 1e-4; }
  assert.ok(t > T * 0.96 && t < T * 1.25, `${t} s against ${T} s`);
});
test('once fallen, it settles', () => {
  const p = new Post(); p.depth = 0.1; p.phi.x = p.top.x = 0.6; run(p, still(), 0.43, 12); // rocks from one corner onto the edge first
  assert.ok(p.fallen && Math.hypot(p.wt.x, p.wt.z) < 0.02, `lean ${p.lean}, speed ${Math.hypot(p.wt.x, p.wt.z)}`);
  assert.ok(TOTAL_MASS > 8 && TOTAL_MASS < 13);
});
