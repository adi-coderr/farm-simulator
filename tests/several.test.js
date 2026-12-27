import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded } from './helpers.js';
import { SPECIES } from '../src/animals/species.js';
import { APART, edgeAt, groundHeight, nearestEdge, outside } from '../src/physics/land.js';
import { PANEL_Y } from '../src/physics/post.js';
import { BOTS_MAX, World } from '../src/physics/world.js';

const make = (n, o = {}) => { const w = new World({ rnd: seeded(6), hour: 10, dayOfYear: 355, ...o }); w.timeScale = 1; w.setCount(n); return w; };
const run = (w, seconds, each) => { for (let i = 0; i < seconds * 50; i++) { w.step(0.02); each?.(i * 0.02); } };
const gap = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

test('several: as many as you ask for, inside the field, apart from each other, on levelled soil', () => {
  const w = make(1), first = { ...w.spot };
  for (let n = 2; n <= BOTS_MAX; n++) {
    const before = w.spots.map((s) => ({ ...s })); w.setCount(n); assert.equal(w.bots.length, n); assert.deepEqual(w.spots.slice(0, n - 1), before, 'the others stay where they are');
    w.bots.forEach((b, i) => { assert.equal(b.spot, w.spots[i]); assert.equal(b.post.spot, b.spot); assert.ok(outside(b.spot.x, b.spot.z) < -1.09); near(groundHeight(b.spot.x, b.spot.z, w.spots), 0.006, 1e-9); w.spots.slice(0, i).forEach((s) => assert.ok(gap(s, b.spot) > (n > 9 ? 6 : 14), `${n}: ${gap(s, b.spot)} m apart`)); });
  }
  w.setCount(99); assert.equal(w.bots.length, BOTS_MAX); w.chosen = 7; w.setCount(3); assert.equal(w.chosen, 2); w.setCount(0); assert.equal(w.bots.length, 1); assert.deepEqual({ ...w.spot }, first);
});
test('several: one cannot be put on top of another', () => {
  const w = make(3); w.chosen = 1; w.place(w.spots[2].x, w.spots[2].z); assert.ok(gap(w.spots[1], w.spots[2]) >= APART - 1e-9); w.place(w.spots[1].x, w.spots[1].z + 0.6); assert.ok(gap(w.spots[1], w.spots[2]) >= APART - 1e-9, 'moving a little');
});
test('several: a gust reaches the one further along the wind later, by the distance over the speed of the air', () => {
  const w = make(2); w.wind.set(8, 270); w.chosen = 0; w.place(12, 16); w.chosen = 1; w.place(24, 16); const [a, b] = w.bots, late = gap(a.spot, b.spot) / w.wind.speed; let differ = 0; assert.ok(late > 2);
  for (let i = 0; i < 40; i++) { const now = a.wind.gust(); differ = Math.max(differ, Math.abs(now.u - b.wind.gust().u)); w.wind.step(late); near(b.wind.gust().u, now.u, 1e-9); near(b.wind.gust().v, now.v, 1e-9); } assert.ok(differ > 1, 'not at the same moment');
});
test('several: each has its own shelter, sunlight, battery and hold in the soil', () => {
  const w = make(5); w.target.wind = w.now.wind = 12; w.target.windFrom = w.now.windFrom = 270; w.step(0.02); const [nw, , , , mid] = w.bots;
  assert.ok(nw.wind.mean(PANEL_Y) < 0.7 * mid.wind.mean(PANEL_Y), 'the maize shelters the west side only');
  const north = w.bots.find((b) => b.spot.z > 25), south = nw; assert.ok(north.poa < 0.8 * south.poa, 'in December a panel looking north gets less sun');
  nw.post.depth = 0.12; nw.post.shove(1500, 1.2, { x: 1, z: 0 }); w.timeScale = 600; run(w, 5); assert.ok(nw.post.fallen); w.bots.slice(1).forEach((b) => assert.ok(b.post.lean < 0.02, 'the others stand')); assert.ok(new Set(w.bots.map((b) => b.battery.toFixed(4))).size > 2);
});
test('several: only the one that feels an animal wakes, and its buzzer drives the animal away from there', () => {
  const w = make(3); for (const b of w.bots) b.guard.alarm = true; const [here, there, other] = w.bots; w.herd.enterAt(nearestEdge(there.spot.x + 1, there.spot.z)); const a = w.herd.add('chital'); let from = null;
  run(w, 70, () => { if (a.state === 'flee') from ??= gap(a, there.spot); }); assert.ok(there.guard.photos > 0 && from !== null && from < 9, `it rang and the deer ran: ${from}`); assert.equal(here.guard.photos + other.guard.photos, 0, 'the far ones sleep'); assert.equal(w.herd.list.length, 0);
});
test('several: animals walk in beside the first one, and keep clear of all of them', () => {
  const g = (w) => edgeAt(w.herd.gate); { const w = make(4); assert.ok(gap(g(w), w.spots[0]) < 5); }
  for (const seed of [2, 9]) {
    const w = make(9, { rnd: seeded(seed) }); w.chosen = 8; w.place(4.5, 3); w.chosen = 7; w.place(3, 7); let close = 9, lean = 0; const keys = Object.keys(SPECIES); w.herd.enterAt(4 + seed);
    run(w, 60, (t) => { if (keys.length && t > (6 - keys.length) * 4) w.herd.add(keys.shift()); for (const a of w.herd.list) close = Math.min(close, a.distance - a.sp.girth); for (const b of w.bots) lean = Math.max(lean, b.post.lean); });
    assert.ok(close > 0.15, `came ${close} m from one`); assert.ok(lean < 0.03, `pushed one over by ${lean}`); assert.ok(w.crop.eatenKg > 0.3);
  }
});
