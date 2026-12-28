import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded } from './helpers.js';
import { SPECIES } from '../src/animals/species.js';
import { startle } from '../src/physics/behaviour.js';
import { edgeAt, groundHeight, outside } from '../src/physics/land.js';
import { World } from '../src/physics/world.js';

const make = (keys, seed = 5, bots = 1) => { const w = new World({ rnd: seeded(seed), hour: 9, dayOfYear: 355 }); w.timeScale = 1; w.setCount(bots); for (const k of [keys].flat()) w.herd.add(k); return w; };
/** Only the animals move, which is much faster than the whole world. */
const run = (w, seconds, each) => { for (let t = 0; t < seconds; t += 0.04) { w.herd.step(0.04, w); if (each?.(t) === false) return t; } return seconds; };
const KINDS = Object.keys(SPECIES);

for (const key of KINDS) test(`${key}: walks to the place you choose, clear of every Fertobot, and stays round it to eat`, () => {
  for (const [seed, bots, x, z] of [[3, 1, 27, 24], [8, 12, 4, 29], [21, 5, 30, 3]]) {
    const w = make(key, seed, bots), a = w.herd.list[0]; run(w, 20); const at = w.herd.send(a, x, z), far = a.distanceTo(at.x, at.z); assert.equal(a.state, 'sent'); near(Math.hypot(at.x - x, at.z - z), 0, 2.2, 'the place is near the one you asked for');
    let close = 9; const took = run(w, 90, () => { close = Math.min(close, a.distance - a.sp.girth); return a.state === 'sent'; }); assert.ok(took < 8 + 1.7 * far, `${took} s for ${far} m`); assert.ok(a.distanceTo(at.x, at.z) < 1.7, `${a.distanceTo(at.x, at.z)} m from it`); assert.ok(close > 0.4, `came ${close} m from a post`);
    let off = 0, eats = 0; const kg = a.eatenKg; run(w, 180, () => { if (!['sent', 'dash'].includes(a.state)) off = Math.max(off, a.distanceTo(at.x, at.z)); eats += a.state === 'eat'; }); assert.ok(off < 5.5, `went ${off} m away from it`); assert.ok(eats > 0.4 * (180 / 0.04) && a.eatenKg > kg, 'eats there'); assert.ok(a.home, 'still has its place');
  }
});
test('put down: stands on all four feet on the ground at that place, does not slide, and starts to eat', () => {
  for (const key of KINDS) for (const [x, z] of [[16, 16], [2, 31], [31, 9]]) {
    const w = make(key), a = w.herd.list[0]; run(w, 1); assert.equal(a.state, 'enter', 'still on the path'); const at = w.herd.put(a, x, z); near(a.x, x, 1e-9); near(a.z, z, 1e-9); assert.equal(at.x, a.x); assert.equal(a.speed, 0);
    a.feet.forEach((f, i) => { const p = a.neutral(i); assert.ok(f.down); near(Math.hypot(f.x - p.x, f.z - p.z), 0, 1e-9); near(f.y, groundHeight(f.x, f.z, w.spots), 1e-9); }); near(Math.hypot(a.feed.x - a.x, a.feed.z - a.z), a.reach, 1e-9, 'its nose came along');
    let was = a.feet.map((f) => ({ ...f })); const bite = run(w, 30, () => { a.feet.forEach((f, i) => { if (was[i].down && f.down) assert.ok(Math.hypot(was[i].x - f.x, was[i].z - f.z) < 1e-9, 'a planted foot moved'); }); was = a.feet.map((f) => ({ ...f })); return !(a.eatenKg > 0); }); assert.ok(bite < 25, `first bite after ${bite} s`); assert.ok(a.distanceTo(x, z) < 4);
  }
});
test('places it cannot stand in: outside the field, on a Fertobot or on another animal, it goes to the nearest free one', () => {
  const w = make(['cow', 'elephant'], 4, 3), [a, b] = w.herd.list; run(w, 15); w.herd.put(b, 20, 20);
  let at = w.herd.put(a, -8, 15); near(at.x, 0.4, 1e-9, 'just inside the edge'); near(at.z, 15, 1e-9); assert.ok(outside(-8, 15) > 0);
  for (const s of w.spots) { at = w.herd.put(a, s.x, s.z); const d = Math.hypot(at.x - s.x, at.z - s.z); assert.ok(d > a.sp.girth + 1.79 && d < a.sp.girth + 2.6, `${d} m from the post`); }
  at = w.herd.put(a, b.x, b.z); const d = b.distanceTo(at.x, at.z); assert.ok(d > 2.6 && d < 3.1, `${d} m from the elephant`); const kg = b.x; run(w, 0.2); near(b.x, kg, 0.05, 'the other one is not pushed away');
  at = w.herd.send(a, 8, 8); w.herd.send(b, 8, 8); assert.ok(Math.hypot(b.home.x - at.x, b.home.z - at.z) > 2.6, 'nobody else is sent to the same place');
});
test('sent while still on the path: comes in at the entry point, and goes on from there', () => {
  for (const [key, gate] of [['cow', 20], ['elephant', 60], ['goat', 95]]) {
    const w = make([], 6); w.herd.enterAt(gate); const a = w.herd.add(key), g = edgeAt(gate), at = w.herd.send(a, 16, 16); assert.equal(a.state, 'enter'); let crossed = null; const took = run(w, 90, () => { if (!crossed && outside(a.x, a.z) < 0) crossed = Math.hypot(a.x - g.x, a.z - g.z); return a.state === 'enter' || a.state === 'sent'; });
    assert.ok(crossed < 2.6, `${key} came in ${crossed} m from the entry point`); assert.ok(took < 60 && a.distanceTo(at.x, at.z) < 1.7, `${took} s`);
  }
});
test('let go: roams again', () => {
  let free = 0, led = 0; for (const seed of [2, 9, 14]) for (const go of [true, false]) { const w = make('goat', seed), a = w.herd.list[0]; w.herd.put(a, 16, 16); run(w, 5); if (go) w.herd.free(a); let far = 0; run(w, 300, () => { if (!['sent', 'dash'].includes(a.state)) far = Math.max(far, a.distanceTo(16, 16)); }); if (go) free = Math.max(free, far); else led = Math.max(led, far); assert.equal(a.home === null, go); }
  assert.ok(free > 8 && led < 5.5, `${free} m and ${led} m`);
  const w = make('cow', 3), a = w.herd.list[0]; run(w, 20); w.herd.send(a, 30, 30); run(w, 3); w.herd.free(a); assert.equal(a.state, 'roam'); assert.equal(a.home, null);
});
test('takes fright: runs a few metres and comes back to its place', () => {
  for (const key of ['chital', 'goat', 'nilgai']) { const w = make(key, 7), a = w.herd.list[0]; w.herd.put(a, 16, 16); run(w, 8); startle(w.herd, a, a.world(0, 3)); let far = 0; run(w, 5, () => { far = Math.max(far, a.distanceTo(16, 16)); }); assert.ok(far > 1.5, `${key} ran ${far} m`); run(w, 40); assert.ok(a.distanceTo(16, 16) < 5, `${key} is ${a.distanceTo(16, 16)} m away`); }
});
test('buzzer: an animal that you lead still runs, and cannot be moved while it does', () => {
  const w = make('chital', 5), a = w.herd.list[0]; w.guard.alarm = true; w.herd.picked = a; w.herd.put(a, 3, 3); let ran = false; for (let t = 0; t < 40 && !ran; t += 0.02) { w.step(0.02); ran = a.state === 'flee'; } assert.ok(ran, 'runs from the buzzer'); assert.equal(a.home, null);
  assert.equal(w.herd.send(a, 16, 16), null); assert.equal(w.herd.put(a, 16, 16), null); assert.equal(w.herd.led, null); for (let t = 0; t < 45; t += 0.02) w.step(0.02); assert.equal(w.herd.list.length, 0); assert.equal(w.herd.picked, null);
});
test('sent away, and called back', () => {
  const w = make('cow', 5), a = w.herd.list[0]; run(w, 20); w.herd.picked = a; w.herd.sendAway(); run(w, 6); assert.equal(a.state, 'leave'); assert.equal(w.herd.led, a); const at = w.herd.send(a, 12, 12); run(w, 60, () => a.state === 'sent'); assert.ok(a.distanceTo(at.x, at.z) < 1.7); run(w, 60); assert.ok(w.herd.list.includes(a));
});
test('nothing left to eat there: it gives the place up and moves on', () => {
  const w = make('cow', 5), a = w.herd.list[0], { crop } = w; for (let i = 0; i < crop.count; i++) if (Math.hypot(crop.x[i] - 16, crop.z[i] - 16) < 7) crop.eaten[i] = 1; w.herd.put(a, 16, 16); run(w, 60); assert.equal(a.home, null); assert.ok(a.distanceTo(16, 16) > 3); assert.ok(w.herd.list.includes(a));
});
test('a Fertobot dug in where you sent it: the place moves aside', () => {
  const w = make('cow', 5), a = w.herd.list[0]; run(w, 20); w.herd.send(a, 20, 20); w.place(20, 20); assert.ok(Math.hypot(a.home.x - w.spot.x, a.home.z - w.spot.z) >= a.sp.girth + 1.8 - 1e-9); let close = 9; run(w, 60, () => { close = Math.min(close, a.distance - a.sp.girth); }); assert.ok(close > 0.4, `came ${close} m from it`); assert.ok(a.distanceTo(20, 20) < 6);
});
test('two of a kind have their own numbers, and keep them', () => {
  const w = make(['cow', 'goat', 'cow', 'cow']); assert.deepEqual(w.herd.list.map((a) => w.herd.name(a)), ['Cow 1', 'Goat', 'Cow 2', 'Cow 3']); w.herd.list.splice(2, 1); assert.equal(w.herd.add('cow').no, 2); assert.deepEqual(w.herd.list.map((a) => a.no), [1, 1, 3, 2]);
});
