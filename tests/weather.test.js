import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded, windy } from './helpers.js';
import { LUMENS_PER_WATT, irradiance, moonPosition, moonlight, sunPosition, twilight } from '../src/physics/sun.js';
import { terminalVelocity, betaFromVisibility, airDensity, sampleDrop, mpLambda } from '../src/physics/air.js';
import { Soil, LOAM, strength, et0 } from '../src/physics/soil.js';

test('sun: height at noon and day length', () => {
  near(sunPosition(23, 172, 12).elevation, 89.6, 0.6, 'June noon at 23N');
  near(sunPosition(23, 355, 12).elevation, 43.6, 0.6, 'December noon at 23N');
  assert.ok(sunPosition(23, 80, 8).dir.x > 0, 'morning sun is in the east');
  near(sunPosition(23, 80, 6).elevation, 0, 1, 'equinox sunrise at 6');
});
test('light: clear, overcast, fog and dusk', () => {
  const s = sunPosition(23, 172, 12);
  const clear = irradiance(s, {}), grey = irradiance(s, { cloud: 1 }), fog = irradiance(s, { fogBeta: betaFromVisibility(60) });
  near(clear.ghi, 1000, 60); near(grey.ghi / clear.ghi, 0.25, 0.01);
  assert.ok(fog.dni < 1 && fog.dhi > 200, 'fog removes the direct beam but stays bright');
  for (const l of [clear, grey, fog]) near(l.dni * s.dir.y + l.dhi, l.ghi, 1e-6, 'direct + diffuse = total');
  near(twilight(0) * LUMENS_PER_WATT, 400, 5, 'sunset, lux'); near(twilight(Math.sin(-6 * Math.PI / 180)) * LUMENS_PER_WATT, 3.4, 0.2, 'end of civil twilight, lux');
});
test('light: a clear December day gives the published 4 to 5 kWh per square metre', () => {
  let sum = 0; for (let h = 0; h < 24; h += 0.05) sum += irradiance(sunPosition(23, 355, h), { cloud: 0.1 }).ghi * 0.05;
  assert.ok(sum > 4000 && sum < 5000, `${sum} Wh`);
});
test('raindrops: published fall speeds, and the drops add up to the stated rain', () => {
  for (const [d, v] of [[1, 4.03], [2, 6.49], [3, 8.06], [5, 9.09]]) near(terminalVelocity(d), v, 0.15, `${d} mm`); // Gunn and Kinzer
  for (const R of [5, 25, 100]) {
    let mm = 0; for (let D = 0.05; D < 8; D += 0.01) mm += 8000 * Math.exp(-mpLambda(R) * D) * 0.01 * terminalVelocity(D) * (Math.PI / 6) * D ** 3 * 1e-9 * 3.6e6;
    assert.ok(Math.abs(mm / R - 1) < 0.2, `${R} mm/h carried as ${mm}`);
  }
  const mean = (R) => { const r = seeded(7); let s = 0; for (let i = 0; i < 4000; i++) s += sampleDrop(R, r); return s / 4000; };
  assert.ok(mean(50) > mean(2) * 1.2, 'heavier rain has bigger drops');
});
test('air density and Koschmieder visibility', () => {
  near(airDensity(15, 0), 1.225, 0.002); near(Math.exp(-betaFromVisibility(60) * 60), 0.02, 1e-4);
});
test('wind: log profile, gust strength in all three directions', () => {
  const w = windy(10, 0, 3); near(w.mean(10), 10, 1e-9); assert.ok(w.mean(1.4) < 7 && w.mean(1.4) > 4.5);
  const s = [0, 0, 0]; let n = 0; for (let t = 0; t < 4000; t += 0.5) { const g = w.gust(t); s[0] += g.u ** 2; s[1] += g.v ** 2; s[2] += g.w ** 2; n++; }
  const [u, v, up] = s.map((x) => Math.sqrt(x / n) / w.mean(1.4));
  assert.ok(u > 0.2 && u < 0.35, `along ${u}`); assert.ok(v < u && up < v && up > 0.05, `across ${v}, up ${up}`);
  near(w.dir.z, 1, 1e-9, 'north wind blows south');
});
test('soil: water is conserved through a storm and a dry spell', () => {
  const s = new Soil(0.2), before = s.stored;
  s.step(6 * 3600, 40 / 3.6e6, 0); s.step(5 * 86400, 0, 0.2 / 3.6e6);
  near(s.stored, before + s.total.rain - s.total.runoff - s.total.drained - s.total.evaporated, 1e-9);
  for (const t of s.th) assert.ok(t >= LOAM.r && t <= LOAM.s);
});
test('soil: light rain soaks in, a downpour runs off and weakens the ground', () => {
  const a = new Soil(0.2); a.step(3600, 4 / 3.6e6, 0); near(a.total.runoff, 0, 1e-12);
  const b = new Soil(0.2); b.step(2 * 3600, 80 / 3.6e6, 0); assert.ok(b.total.runoff > 0.05);
  assert.ok(strength(b.th[0]) < strength(0.2) / 3, 'soaked soil is much weaker');
});
test('soil: ponded infiltration agrees with Green and Ampt', () => {
  const s = new Soil(0.2); s.step(3600, 200 / 3.6e6, 0); const got = (s.total.rain - s.total.runoff - s.pond) * 1000;
  const suck = (0.0889 + 0.012) * (LOAM.s - 0.2); let F = 0.01; for (let k = 0; k < 200; k++) F = LOAM.Ks * 3600 + suck * Math.log(1 + F / suck);
  near(got, F * 1000, 3, 'mm in the first hour');
});
test('soil: result does not depend on the step size', () => {
  const a = new Soil(0.2), b = new Soil(0.2);
  a.step(4 * 3600, 20 / 3.6e6, 0); for (let i = 0; i < 4 * 3600; i++) b.step(1, 20 / 3.6e6, 0);
  a.th.forEach((t, i) => near(t, b.th[i], 0.01, `layer ${i}`));
});
test('evaporation: usual midday rates', () => { near(et0(750, 38, 0.3, 2) * 3.6e6, 0.9, 0.1); near(et0(470, 25, 0.4, 1.5) * 3.6e6, 0.5, 0.08); });
test('moon: in line with the sun at real eclipses, and far too weak for the camera', () => {
  const day = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5, look = (y, m, d, h) => { const a = moonPosition(23, 0, y, day(y, m, d), h), b = sunPosition(23, day(y, m, d), h).dir; return [a.lit, (Math.acos(a.dir.x * b.x + a.dir.y * b.y + a.dir.z * b.z) * 180) / Math.PI]; };
  for (const [name, ...t] of [['8 April 2024', 2024, 4, 8, 18.3], ['12 August 2026', 2026, 8, 12, 17.77]]) { const [lit, angle] = look(...t); assert.ok(lit < 0.001 && angle < 1.2, `solar eclipse ${name}: ${angle}`); }
  for (const [name, ...t] of [['7 September 2025', 2025, 9, 7, 18.2], ['3 March 2026', 2026, 3, 3, 11.57]]) { const [lit, angle] = look(...t); assert.ok(lit > 0.999 && angle > 178.8, `lunar eclipse ${name}: ${angle}`); }
  const full = moonlight({ dir: { x: 0, y: 1, z: 0 }, power: moonPosition(23, 0, 2026, day(2026, 3, 3), 11.57).power }, {}).ghi * 110; assert.ok(full > 0.15 && full < 0.27, `full moon overhead ${full} lux`);
});
