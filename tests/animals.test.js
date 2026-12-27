import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded } from './helpers.js';
import { SPECIES } from '../src/animals/species.js';
import { buzzerLevel, dutyFactor, intakeRate, sinkDepth, strideLength, walkSpeed } from '../src/physics/animals.js';
import { PLANT_KG } from '../src/physics/crop.js';
import { edgeAt, nearestEdge, outside } from '../src/physics/land.js';
import { World } from '../src/physics/world.js';

const make = (key, seed = 9, opts = {}) => { const w = new World({ rnd: seeded(seed), hour: 9, dayOfYear: 355, ...opts }); w.timeScale = 1; w.herd.add(key); return w; };

test('gait: a cow walks as real cows do', () => {
  const h = SPECIES.cow.hip, v = walkSpeed(h); near(v, 1.15, 0.12, 'm/s'); near(strideLength(v, h), 1.35, 0.25, 'stride, m'); near(dutyFactor(v, h), 0.69, 0.04, 'share on the ground');
});
test('appetite: a cow eats about 14 kg of fresh leaves an hour, an elephant far more', () => {
  near(intakeRate(380) * 3600, 14, 2); assert.ok(intakeRate(2700) * 3600 > 50 && intakeRate(2700) * 3600 < 75);
});
test('hooves sink a few centimetres in dry soil and deep in mud', () => { near(sinkDepth(SPECIES.cow, 17000), 0.033, 0.01); near(sinkDepth(SPECIES.cow, 2500), 0.12, 1e-6); });
test('sound fades by 6 dB for each doubling of distance', () => near(buzzerLevel(2) - buzzerLevel(4), 6.06, 0.05));

for (const key of Object.keys(SPECIES)) test(`${key}: walks in, eats at the right rate, feet never slide, keeps clear of the post`, () => {
  const w = make(key), first = w.herd.list[0], start = 60; let eatingFrom = -1, before = new Map(), closest = 9;
  for (let i = 0; i < start / 0.02; i++) {
    w.step(0.02);
    for (const a of w.herd.list) {
      closest = Math.min(closest, a.distance - a.sp.girth);
      a.feet.forEach((f, k) => { const id = `${a.id}.${k}`, p = before.get(id); if (p && p.down && f.down) assert.ok(Math.hypot(p.x - f.x, p.z - f.z) < 1e-9, 'a planted foot moved'); before.set(id, { x: f.x, z: f.z, down: f.down }); });
    }
    if (eatingFrom < 0 && first.state === 'eat' && first.headUp < 0.25) eatingFrom = i * 0.02;
  }
  assert.ok(eatingFrom > 0 && eatingFrom < 25, `first bite after ${eatingFrom} s`);
  assert.ok(first.eatenKg > 0, 'ate something'); assert.ok(outside(first.x, first.z) < 0.3, 'is in the field'); assert.ok(closest > 0.1, `came ${closest} m from the post`);
  assert.ok(first.eatenKg < intakeRate(first.sp.mass * first.scale ** 3) * (start - eatingFrom) * 1.35 + PLANT_KG * 1.2, 'no faster than its appetite');
  // What the animals swallowed is exactly what the plants lost
  let lost = 0; for (let i = 0; i < w.crop.count; i++) lost += w.crop.eaten[i] * PLANT_KG * w.crop.size[i];
  near(w.herd.list.reduce((s, a) => s + a.eatenKg, 0), lost, 1e-4, 'kg'); near(w.crop.eatenKg, lost, 1e-4, 'kg');
  assert.ok(w.post.lean < 0.02, 'post still stands');
});
test('field edge: every place is on it, points inward, and is found again from a tap', () => {
  for (let s = 1; s < 136; s += 0.9) { const g = edgeAt(s); near(outside(g.x, g.z), 0, 1e-9); near(outside(g.x + g.into.x, g.z + g.into.z), -Math.min(1, g.u, 34 - g.u), 1e-9, `inward at ${s}`); if (g.u > 1 && g.u < 33) { near(nearestEdge(g.x - g.into.x * 3, g.z - g.into.z * 3), s, 1e-6); near(nearestEdge(g.x + g.into.x * 0.5, g.z + g.into.z * 0.5), s, 1e-6); } }
});
test('walks in where you choose on all four sides, keeps clear of the Fertobot, and goes away again', () => {
  for (const [key, gate] of [['cow', 20], ['elephant', 2], ['goat', 50], ['boar', 85], ['chital', 101], ['elephant', 134]]) {
    const w = new World({ rnd: seeded(5), hour: 9, dayOfYear: 355 }); w.timeScale = 1; w.herd.gate = gate; const a = w.herd.add(key), g = edgeAt(gate); let crossed = null, near0 = 9; assert.ok(outside(a.x, a.z) > 1, 'starts outside');
    for (let i = 0; i < 1300; i++) { w.step(0.02); near0 = Math.min(near0, a.distance - a.sp.girth); if (!crossed && outside(a.x, a.z) < 0) crossed = Math.hypot(a.x - g.x, a.z - g.z); }
    assert.ok(crossed < 2.6, `${key} came in ${crossed} m from the gate at ${gate}`); assert.ok(a.eatenKg > 0 || a.state === 'eat', `${key} eats`); assert.ok(near0 > 0.4, `${key} came ${near0} m from the post`); if (Math.hypot(g.x, g.z) > 12) assert.equal(w.guard.state, 'asleep', 'too far to wake the Fertobot');
    w.herd.sendAway(); for (let i = 0; i < 2100 && w.herd.list.length; i++) w.step(0.02); assert.equal(w.herd.list.length, 0, `${key} leaves`);
  }
});
test('sent away, every animal leaves the field', () => {
  const w = make('goat'); for (let i = 0; i < 1000; i++) w.step(0.02); w.herd.sendAway(); for (let i = 0; i < 2600; i++) w.step(0.02); assert.equal(w.herd.list.length, 0);
});
test('up to eight animals fit, each comes in from outside the field and finds its own plant', () => {
  const w = make('goat'); for (const key of ['cow', 'elephant', 'boar', 'chital', 'nilgai', 'goat', 'goat']) { const a = w.herd.add(key); assert.ok(outside(a.x, a.z) > 1, `${key} starts outside`); }
  assert.equal(w.herd.add('cow'), null, 'a ninth is turned away'); for (let i = 0; i < 2000; i++) w.step(0.02);
  const eating = w.herd.list.filter((a) => a.state === 'eat').map((a) => a.plant); assert.ok(eating.length >= 5, `${eating.length} of 8 are eating`); assert.equal(new Set(eating).size, eating.length, 'no plant is shared');
  for (const a of w.herd.list) for (const b of w.herd.list) if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > (a.sp.girth + b.sp.girth) * 0.8, `${a.key} stands in ${b.key}`);
});
test('an animal forced against the post tips it', () => {
  const w = make('cow'), a = w.herd.list[0]; w.post.depth = 0.12; w.soil.reset(0.42); let most = 0;
  for (let i = 0; i < 100; i++) { a.x = 0.2; a.z = 0; a.heading = -Math.PI / 2; a.speed = 3; w.step(0.02); most = Math.max(most, w.post.lean); } assert.ok(most > 0.1, `lean ${most}`);
});
