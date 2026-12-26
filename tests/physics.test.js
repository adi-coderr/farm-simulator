import test from 'node:test';
import assert from 'node:assert/strict';
import { sunPosition, irradiance } from '../src/physics/sun.js';
import { terminalVelocity, betaFromVisibility, airDensity, sampleDrop } from '../src/physics/air.js';
import { Wind } from '../src/physics/wind.js';
import { Soil, LOAM, strength } from '../src/physics/soil.js';
import { Post, soilCapacity, plateCn, TOTAL_MASS } from '../src/physics/post.js';
import { World, PRESETS } from '../src/physics/world.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b} ± ${tol}`);
const seeded = (s = 1) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const still = (rho = 1.2) => { const w = new Wind(0.45, seeded()); w.set(0, 0); return w; };
const run = (post, wind, theta, seconds) => {
  const th = new Float64Array(12).fill(theta);
  for (let t = 0; t < seconds; t += 0.02) { wind.step(0.02); post.step(0.02, wind, wind.gust(), 1.2, th); }
};

test('sun: height at noon and day length', () => {
  near(sunPosition(23, 172, 12).elevation, 89.6, 0.6, 'June noon at 23N');
  near(sunPosition(23, 355, 12).elevation, 43.6, 0.6, 'December noon at 23N');
  assert.ok(sunPosition(23, 80, 8).dir.x > 0, 'morning sun is in the east');
  near(sunPosition(23, 80, 6).elevation, 0, 1, 'equinox sunrise at 6');
});
test('light: clear, overcast and fog', () => {
  const s = sunPosition(23, 172, 12);
  const clear = irradiance(s, {}), grey = irradiance(s, { cloud: 1 }), fog = irradiance(s, { fogBeta: betaFromVisibility(60) });
  near(clear.ghi, 1000, 60); near(grey.ghi / clear.ghi, 0.25, 0.01);
  assert.ok(fog.dni < 1 && fog.dhi > 200, 'fog removes the direct beam but stays bright');
  for (const l of [clear, grey, fog]) near(l.dni * s.dir.y + l.dhi, l.ghi, 1e-6, 'direct + diffuse = total');
});
test('raindrops: published fall speeds and sizes', () => {
  near(terminalVelocity(1), 4.03, 0.1); near(terminalVelocity(2), 6.49, 0.15); near(terminalVelocity(5), 9.09, 0.15); // Gunn and Kinzer
  const mean = (R) => { const r = seeded(7); let s = 0; for (let i = 0; i < 4000; i++) s += sampleDrop(R, r); return s / 4000; };
  assert.ok(mean(50) > mean(2) * 1.2, 'heavier rain has bigger drops');
});
test('air density and Koschmieder visibility', () => {
  near(airDensity(15, 0), 1.225, 0.002); near(Math.exp(-betaFromVisibility(60) * 60), 0.02, 1e-4);
});
test('wind: log profile and gust strength', () => {
  const w = new Wind(0.45, seeded(3)); w.set(10, 0);
  near(w.mean(10), 10, 1e-9); assert.ok(w.mean(1.4) < 7 && w.mean(1.4) > 4.5);
  let s2 = 0, n = 0; for (let t = 0; t < 4000; t += 0.5) { const g = w.gust(t).u; s2 += g * g; n++; }
  const intensity = Math.sqrt(s2 / n) / w.mean(1.4); assert.ok(intensity > 0.2 && intensity < 0.35, `turbulence intensity ${intensity}`);
  near(w.dir.z, 1, 1e-9, 'north wind blows south');
});
test('soil: water is conserved through a storm and a dry spell', () => {
  const s = new Soil(0.2), before = s.stored;
  s.step(6 * 3600, 40 / 3.6e6, 0); s.step(5 * 86400, 0, 0.2 / 3.6e6);
  near(s.stored, before + s.total.rain - s.total.runoff - s.total.drained - s.total.evaporated, 1e-9);
  for (const t of s.th) assert.ok(t >= LOAM.r && t <= LOAM.s);
});
test('soil: light rain soaks in, a downpour runs off', () => {
  const a = new Soil(0.2); a.step(3600, 4 / 3.6e6, 0); near(a.total.runoff, 0, 1e-12);
  const b = new Soil(0.2); b.step(2 * 3600, 80 / 3.6e6, 0); assert.ok(b.total.runoff > 0.05);
  assert.ok(strength(b.th[0]) < strength(0.2) / 3, 'soaked soil is much weaker');
});
test('soil: result does not depend on the step size', () => {
  const a = new Soil(0.2), b = new Soil(0.2);
  a.step(4 * 3600, 20 / 3.6e6, 0); for (let i = 0; i < 4 * 3600; i++) b.step(1, 20 / 3.6e6, 0);
  a.th.forEach((t, i) => near(t, b.th[i], 0.01, `layer ${i}`));
});
test('post: deeper and drier holds better; flat plate drag', () => {
  const dry = new Float64Array(12).fill(0.2), wet = new Float64Array(12).fill(0.42);
  assert.ok(soilCapacity(dry, 0.35) > 2 * soilCapacity(wet, 0.35)); assert.ok(soilCapacity(dry, 0.35) > 3 * soilCapacity(dry, 0.15));
  near(plateCn(1), 1.98, 0.01);
});
test('post: stands in still air and springs back from a shove', () => {
  const p = new Post(), w = still(); run(p, w, 0.22, 3); assert.ok(p.lean < 1e-6);
  p.shove(120, 1.2, { x: 1, z: 0 }); let max = 0;
  for (let i = 0; i < 50; i++) { run(p, w, 0.22, 0.02); max = Math.max(max, p.lean); }
  run(p, w, 0.22, 3);
  assert.ok(max > 1e-4 && p.lean < max, `peak ${max}, rest ${p.lean}`); assert.ok(p.phi.z <= 0, 'leans the way it was pushed');
});
test('post: survives a storm in firm soil, falls in soaked soil when shallow', () => {
  const firm = new Post(), w1 = new Wind(0.45, seeded(5)); w1.set(22, 225); run(firm, w1, 0.22, 60); assert.ok(firm.lean < 0.03, `lean ${firm.lean}`);
  const weak = new Post(); weak.depth = 0.15; const w2 = new Wind(0.45, seeded(5)); w2.set(22, 225); run(weak, w2, 0.43, 60);
  assert.ok(weak.fallen, `lean ${weak.lean}`); assert.ok(weak.lean < 1.8, 'comes to rest on the ground');
});
test('post: once fallen, it settles', () => {
  const p = new Post(); p.depth = 0.1; p.phi.x = 0.6; run(p, still(), 0.43, 12); // rocks from one corner onto the edge first
  assert.ok(p.fallen && Math.hypot(p.w.x, p.w.z) < 0.02, `lean ${p.lean}, speed ${Math.hypot(p.w.x, p.w.z)}`);
});
test('world: a sunny day charges, all presets stay finite', () => {
  for (const name of Object.keys(PRESETS)) {
    const w = new World({ rnd: seeded(9), hour: 5 }); w.target = { ...PRESETS[name] }; w.timeScale = 600;
    const start = w.battery; let peak = 0;
    for (let i = 0; i < 24 * 3600 / 12; i++) { w.step(0.02); peak = Math.max(peak, w.solarW); }
    for (const x of [w.temp, w.battery, w.post.lean, w.poa, w.soil.stored]) assert.ok(Number.isFinite(x));
    if (name === 'sun') { assert.ok(w.battery > start); assert.ok(peak > 25 && peak < 50, `peak ${peak} W`); }
    console.log(name, 'peak', peak.toFixed(1), 'W; lean', w.post.lean.toFixed(4), '; top soil', w.soil.th[0].toFixed(3));
  }
  assert.ok(TOTAL_MASS > 8 && TOTAL_MASS < 13);
});
