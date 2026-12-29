import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded } from './helpers.js';
import { GUARD } from '../src/config.js';
import { SPECIES } from '../src/animals/species.js';
import { heatSignal, inPicture } from '../src/physics/guard.js';
import { PRESETS, World } from '../src/physics/world.js';

const world = (o = {}) => { const w = new World({ rnd: seeded(4), hour: 9, dayOfYear: 355, ...o }); w.timeScale = 1; return w; };
test('board: sleeps, wakes on motion, checks 4 photos a second, needs 2 in a row, rings 5 s, pauses 10 s', () => {
  const w = world(); w.guard.alarm = true; for (const s of Object.values(SPECIES)) s.calm = s.startle, s.startle = 99; // stay put, to time the alarm
  for (let i = 0; i < 100; i++) w.step(0.02); assert.equal(w.guard.state, 'asleep');
  w.herd.add('cow'); let woke, first, ring, silent, again;
  for (let i = 0; i < 4000 && !again; i++) {
    const p = w.guard.photos; w.step(0.02); const t = w.guard.t;
    if (!woke && w.guard.state === 'waking') woke = t; if (!first && w.guard.photos > p) first = t;
    if (!ring && w.guard.ringing) ring = t; if (ring && !silent && !w.guard.ringing) silent = t; if (silent && w.guard.ringing) again = t;
  }
  for (const s of Object.values(SPECIES)) s.startle = s.calm;
  near(first - woke, GUARD.wakeS + GUARD.settleS, 0.06, 'first photo'); assert.ok(ring - first >= GUARD.photoEveryS - 0.03, 'two photos first');
  near(silent - ring, 5, 0.05, 'rings'); assert.ok(again - silent >= 9.9, `pause ${again - silent}`);
});
test('buzzer drives a nearby deer off, and does nothing when it is switched off', () => {
  const go = (alarm) => { const w = world(); w.guard.alarm = alarm; w.herd.add('chital'); for (let i = 0; i < 3500; i++) w.step(0.02); return w.herd.list.length; };
  assert.equal(go(true), 0); assert.equal(go(false), 1);
});
test('motion sensor: feels less heat on a hot day, and with distance squared', () => {
  const cow = { sp: SPECIES.cow }; assert.ok(heatSignal(cow, 5, 18, 0, 0) > 5 * heatSignal(cow, 5, 33, 0, 0)); near(heatSignal(cow, 3, 18, 0, 0) / heatSignal(cow, 6, 18, 0, 0), 4, 1e-9);
});
test('camera: finds each animal about as often as the real AI did on 720 pictures from the simulated camera', () => {
  const share = (key) => { let photos = 0, hits = 0; for (let k = 0; k < 14; k++) { const w = world({ rnd: seeded(50 + k * 77) }), a = w.herd.add(key); for (let i = 0, last = 0; i < 900; i++) { w.step(1 / 30); if (a.state === 'enter' || w.guard.photos === last) continue; last = w.guard.photos; if (inPicture(a, w.spot)) { photos++; hits += w.guard.streak > 0 ? 1 : 0; } } } return hits / photos; };
  near(share('elephant'), 1, 0.03, 'elephant'); near(share('cow'), 0.77, 0.15, 'cow'); near(share('goat'), 0.63, 0.15, 'goat'); near(share('chital'), 0.43, 0.15, 'deer');
});
test('camera: night without infrared lights and thick fog blind it', () => {
  const best = (o, preset) => { const w = world(o); w.bot.camera.lights = 0; if (preset) { w.target = { ...preset }; for (let i = 0; i < 500; i++) w.step(0.02); } const a = w.herd.add('cow'); let m = 0; for (let i = 0; i < 1000; i++) { a.x = Math.sin(w.spot.yaw) * 4.5; a.z = Math.cos(w.spot.yaw) * 4.5; a.heading = w.spot.yaw + 1.4; a.state = 'eat'; a.speed = 0.4; w.step(0.02); m = Math.max(m, w.guard.seen[0]?.sure ?? 0); } return m; }; // a cow side-on, 4.5 m away
  assert.ok(best({}) > 0.8, 'clear day'); assert.equal(best({ hour: 23 }), 0, 'night'); assert.ok(best({}, { ...PRESETS.fog, visibility: 8 }) < 0.5, 'fog, 8 m visibility');
});
test('camera sees 55 degrees, the motion sensor 110: a cow standing to one side wakes it but is not in the picture', () => {
  const w = world(), a = w.herd.add('cow'), at = (turn) => { const b = w.spot.yaw + turn; a.x = Math.sin(b) * 4.5; a.z = Math.cos(b) * 4.5; a.heading = b; };
  at(0); assert.equal(inPicture(a, w.spot), 1); at(0.75); assert.equal(inPicture(a, w.spot), 0);
  for (let i = 0; i < 400; i++) { at(0.75); a.state = 'eat'; a.speed = 0.4; w.guard.step(0.02, w, w.bot); } assert.equal(w.guard.state, 'watching'); assert.deepEqual([w.guard.seen.length, w.guard.beside], [0, true]);
});
