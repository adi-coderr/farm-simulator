import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded } from './helpers.js';
import { edgeAt, groundHeight, outside, standAt } from '../src/physics/land.js';
import { PANEL_Y } from '../src/physics/post.js';
import { World } from '../src/physics/world.js';

const make = (x, z, o = {}) => { const w = new World({ rnd: seeded(5), hour: 10, dayOfYear: 355, ...o }); w.timeScale = 1; w.place(x, z); return w; };
const run = (w, seconds, each) => { for (let i = 0; i < seconds * 50; i++) { w.step(0.02); each?.(); } };
const CORNERS = { 'north-west': [0, 0], 'north-east': [40, -9], 'south-east': [40, 40], 'south-west': [-9, 40] };

test('place: always inside the field, between two rows, looking across it', () => {
  for (let x = -9; x < 45; x += 2.3) for (let z = -9; z < 45; z += 2.9) {
    const s = standAt(x, z); assert.ok(outside(s.x, s.z) < -1.09, `${s.x}, ${s.z} is too near the edge`); near(Math.cos((2 * Math.PI * s.x) / 0.75), 1, 1e-9, 'in a furrow');
    assert.ok(outside(s.x + Math.sin(s.yaw) * 7, s.z + Math.cos(s.yaw) * 7) < 0, 'the sensor looks into the field'); near(groundHeight(s.x, s.z, [s]), 0.006, 0.002, 'levelled soil');
  }
  near(standAt(0, 0).yaw, Math.PI / 4, 1e-9, 'south-east from the first corner');
});
for (const [name, [x, z]] of Object.entries(CORNERS)) test(`${name} corner: an animal comes in beside it, wakes it, is found by the camera, and keeps clear`, () => {
  const w = make(x, z), a = w.herd.add('cow'); let close = 9, found = false; run(w, 30, () => { close = Math.min(close, a.distance - a.sp.girth); found ||= w.guard.seen.length > 0; });
  assert.ok(a.eatenKg > 0, 'eats'); assert.ok(w.guard.photos > 0, 'wakes the Fertobot'); assert.ok(found, 'the camera finds it'); assert.ok(close > 0.4, `came ${close} m from the post`); assert.ok(w.post.lean < 0.02);
});
test('wind: the maize shelters the side of the field it stands on', () => {
  const at = (x, from) => { const w = make(x, 16); w.wind.set(10, from); return w.wind.mean(PANEL_Y); };
  assert.ok(at(0, 270) < 0.6 * at(0, 90), 'west side, west wind'); assert.ok(at(32, 90) < 0.6 * at(32, 270), 'east side, east wind'); assert.ok(at(16, 270) > at(0, 270), 'less shelter in the middle');
});
test('solar: at noon in December a panel looking north gets much less than one looking south, and in June about the same', () => {
  const watts = (z, dayOfYear) => { const w = make(16, z, { hour: 12, dayOfYear }); w.step(0.02); return w.bot.poa; };
  assert.ok(watts(32, 355) < 0.65 * watts(0, 355)); near(watts(32, 172) / watts(0, 172), 1, 0.06);
});
test('moved: stands upright again on its own ground, falls and is pushed there, and plants stand on the soil', () => {
  const w = make(0, 0); w.post.phi.x = w.post.top.x = 1.2; w.place(20, 9); assert.equal(w.post.fallen, false); const { spot } = w, foot = w.post.place({ x: 0, y: 0, z: 0 }); near(foot.x, spot.x, 1e-9); near(foot.z, spot.z, 1e-9);
  for (let i = 0; i < w.crop.count; i += 7) near(w.crop.y[i], groundHeight(w.crop.x[i], w.crop.z[i], [spot]) - 0.01, 1e-6);
  w.post.phi.x = w.post.top.x = 1.2; w.step(0.02); let flat = 0; for (let i = 0; i < w.crop.count; i++) if (w.crop.flat[i] > 0) { flat++; assert.ok(Math.hypot(w.crop.x[i] - spot.x, w.crop.z[i] - spot.z) < PANEL_Y + 1, 'flattens only the crop beside it'); } assert.ok(flat > 0);
});
test('moved onto an animal: goes in further along the row, and stays standing', () => {
  const w = make(0, 0); for (const k of ['cow', 'elephant', 'goat']) w.herd.add(k); run(w, 20); const cow = w.herd.list[0]; w.place(cow.x, cow.z); assert.ok(w.herd.list.every((a) => a.distance > a.sp.girth + 0.5)); near(w.spot.x, cow.x, 0.4);
  let lean = 0; run(w, 30, () => { lean = Math.max(lean, w.post.lean); }); assert.ok(lean < 0.02, `lean ${lean}`);
});
test('entry point: goes along with the Fertobot until you choose one yourself', () => {
  const w = make(40, 40), beside = () => { const g = edgeAt(w.herd.gate); return Math.hypot(g.x - w.spot.x, g.z - w.spot.z); }; assert.ok(beside() < 5); w.herd.enterAt(20); w.place(0, 40); assert.equal(w.herd.gate, 20);
});
