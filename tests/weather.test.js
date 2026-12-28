import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded, windy } from './helpers.js';
import { LUMENS_PER_WATT, irradiance, moonPosition, moonlight, sunPosition, sunTime, twilight } from '../src/physics/sun.js';
import { terminalVelocity, betaFromVisibility, airDensity, sampleDrop, mpLambda } from '../src/physics/air.js';
import { FIELD, MAIZE, RIDGE, ROW, standing } from '../src/physics/land.js';
import { Wind } from '../src/physics/wind.js';
import { FURROW, Soil, LOAM, conductivity, et0, pull, strength } from '../src/physics/soil.js';

test('sun: height at noon and day length', () => {
  near(sunPosition(23, 172, 12).elevation, 89.6, 0.6, 'June noon at 23N');
  near(sunPosition(23, 355, 12).elevation, 43.6, 0.6, 'December noon at 23N');
  assert.ok(sunPosition(23, 80, 8).dir.x > 0, 'morning sun is in the east');
  near(sunPosition(23, 80, 6).elevation, 0, 1, 'equinox sunrise at 6');
});
test('sun: rises and sets in Bhopal at the times in the almanac, on Indian Standard Time', () => {
  const up = (day, clock) => sunPosition(23.26, day, sunTime(clock, day, 77.41, 82.5)).elevation + 0.833, cross = (day, a, b) => { for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (up(day, a) * up(day, m) <= 0) b = m; else a = m; } return a * 60; };
  near(cross(1, 4, 12), 7 * 60 + 3, 2, '1 January, sunrise'); near(cross(1, 13, 20), 17 * 60 + 46, 2, '1 January, sunset'); near((cross(1, 4, 12) + cross(1, 13, 20)) / 2, 12 * 60 + 24, 1, '1 January, noon');
  near(cross(332, 13, 20), 17 * 60 + 34.5, 2, '28 November, the earliest sunset'); near(cross(159, 4, 12), 5 * 60 + 33.5, 3, '8 June, the earliest sunrise');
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
test('wind: slower near the ground by the log law, and blowing the right way', () => {
  const w = windy(10, 0, 3); near(w.mean(10), 10, 1e-9); assert.ok(w.mean(1.4) < 7 && w.mean(1.4) > 4.5);
  near(w.dir.z, 1, 1e-9, 'north wind blows south'); w.set(10, 270); near(w.dir.x, 1, 1e-9, 'west wind blows east');
});
test('wind: gusts have the published strength in all three directions, and fast air comes down', () => {
  const s = [0, 0, 0, 0, 0]; let n = 0; for (let k = 1; k < 9; k++) { const w = windy(10, 0, k * 31); for (let x = 0; x < 40000; x += 1.93) { const g = w.gust(x), h = w.gust(x, 0.5); s[0] += g.u ** 2; s[1] += g.v ** 2; s[2] += g.w ** 2; s[3] -= g.u * g.w; s[4] += h.w ** 2; n++; } }
  near(Math.sqrt(s[0] / n), 2.18, 0.12, 'along'); near(Math.sqrt(s[1] / n), 1.6, 0.12, 'across'); near(Math.sqrt(s[2] / n), 1.2, 0.12, 'up and down'); near(s[3] / n, 1, 0.12, 'downward pull on the crop, as the log law needs');
  assert.ok(s[4] < s[2] * 0.75, 'a wide panel feels less of the small gusts');
  const w = windy(10); assert.ok(w.stir(0.45) > 0.75 * w.uStar && w.stir(0.1) < 0.4 * w.uStar, 'gusts reach down to the leaves and fade among them');
});
test('wind: maize to the west shelters the Fertobot, the open north side does not', () => {
  const w = new Wind(0.45, seeded(3), MAIZE), at = (from) => { w.set(10, from); return w.mean(1.5); }, open = windy(10).mean(1.5);
  near(at(0), open, open * 0.01, 'north'); assert.ok(at(135) > 0.9 * open, 'south-east, across the field'); assert.ok(at(270) > 0.35 * open && at(270) < 0.6 * open, `west ${at(270)} of ${open}`);
  for (let d = 0; d < 360; d += 5) assert.ok(Math.abs(at(d) - at(d + 5)) < 0.12 * open, `no jump near ${d}`); near(w.mean(10), 10, 0.01, 'none of this at 10 m');
});
const headOf = (th) => -((((th - LOAM.r) / (LOAM.s - LOAM.r)) ** (-1 / (1 - 1 / LOAM.n)) - 1) ** (1 / LOAM.n)) / LOAM.alpha;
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
test('soil: water soaks into flooded ground as fast as Parlange and Philip say', () => {
  // Sorptivity from the soil's own curves, with a third to two thirds of the full conductivity for gravity (Philip)
  const from = 0.2, n = 4000, at = (i) => from + (LOAM.s - from) * (1 - (1 - i / n) ** 3); let S2 = 0;
  for (let i = 0; i < n; i++) S2 += (LOAM.s + (at(i) + at(i + 1)) / 2 - 2 * from) * (pull(at(i + 1)) - pull(at(i)));
  near(Math.sqrt(S2 * 3600) * 1000, 17.6, 0.2, 'mm in the first hour without gravity');
  for (const hours of [0.5, 1, 2]) {
    const s = new Soil(from); s.step(hours * 3600, 60 / 3.6e6, 0); const got = s.total.rain - s.total.runoff - s.pond, t = hours * 3600;
    const low = Math.sqrt(S2 * t) + (LOAM.Ks * t) / 3, high = Math.sqrt((S2 + 2 * LOAM.Ks * 0.05 * (LOAM.s - from)) * t) + (LOAM.Ks * t * 2) / 3; // under 5 cm of water
    assert.ok(got > low * 0.95 && got < high, `${hours} h: ${got * 1000} mm, theory ${low * 1000} to ${high * 1000}`);
  }
});
test('soil: a wet front moves as in a solution with 5 mm layers', () => {
  // 25 mm/h for an hour on field-dry loam: 18.8 mm soaks in there; the mean of two conductivities gave 21.7
  const s = new Soil(0.22); s.step(3600, 25 / 3.6e6, 0); near((s.total.rain - s.total.runoff - s.pond) * 1000, 18.8, 0.8);
  near(pull(LOAM.s) / LOAM.Ks, 0.0692, 0.0005, 'mean suction at the front, metres'); near(pull(0.3) - pull(0.299), conductivity(0.2995) * (headOf(0.3) - headOf(0.299)), 1e-11);
});
test('rain water lies in the furrows only', () => {
  const bed = (x) => (0.15 - 0.5 * Math.cos((2 * Math.PI * x) / ROW)) * RIDGE;
  for (const mean of [0.001, 0.012, 0.03, 0.055, 0.08]) { // count it over the shape of the ground
    const w = standing(mean); let water = 0, wet = 0; const n = 20000; for (let i = 0; i < n; i++) { const d = w.level - bed(((i + 0.5) / n) * ROW); if (d > 0) { water += d / n; wet += 1 / n; } }
    near(water, mean, 1e-6, 'all of it is there'); near(wet, w.share, 1e-3); near(w.level - bed(0), w.deep, 1e-9);
  }
  assert.deepEqual([standing(0).share, standing(0).deep], [0, 0]);
});
test('soil: standing water lasts for hours, and a flood flows off within the hour, not at once', () => {
  const s = new Soil(0.22); s.step(3 * 3600, 40 / 3.6e6, 0); let t = 0; while (s.pond > 1e-5 && t < 1e5) { s.step(60, 0, 0); t += 60; } assert.ok(t > 1.5 * 3600 && t < 6 * 3600, `${t / 3600} h`);
  const f = new Soil(0.4); f.pond = 0.03; const speed = (0.018 / standing(0.03).share) ** (2 / 3) * Math.sqrt(FURROW.slope) / FURROW.manning;
  f.step(1, 0, 0); near(f.total.runoff, (0.018 * speed) / FIELD.size, 1e-6, 'Manning'); f.step(3600, 0, 0); assert.ok(f.pond < FURROW.hold + 1e-3 && f.total.runoff > 0.008);
});
test('soil: a dry spell uses water as FAO-56 says', () => {
  for (const mm of [3, 6]) { // 60 cm of roots from field capacity; less is used once half of it is gone
    const s = new Soil(0.2418), all = 92.3; let used = 0; for (let d = 0; d < 20; d++) { s.step(86400, 0, mm / 1000 / 86400); used += mm * Math.min(1, (all - used) / (all / 2)); }
    near(s.total.evaporated * 1000, used, 4, `${mm} mm a day for 20 days`); assert.ok(Math.min(...s.th) > 0.08);
  }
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
