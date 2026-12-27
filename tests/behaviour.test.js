import test from 'node:test';
import assert from 'node:assert/strict';
import { near } from './helpers.js';
import { SPECIES } from '../src/animals/species.js';
import { startle } from '../src/physics/behaviour.js';
import { outside } from '../src/physics/land.js';
import { PRESETS, World } from '../src/physics/world.js';

const dice = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const make = (keys, seed, o = {}) => { const w = new World({ rnd: dice(seed), hour: 9, dayOfYear: 355, ...o }); w.timeScale = 1; for (const k of [keys].flat()) w.herd.add(k); return w; };
const here = (a) => !['enter', 'leave', 'flee'].includes(a.state);
/** Watches one animal of each world, with only the animals moving, which is much faster than the whole world: time in each state, looks, seconds at each plant, share of each plant eaten, and how far it gets about. */
const watch = (key, seeds, minutes, dt = 0.04) => seeds.map((seed) => {
  const w = make(key, seed), a = w.herd.list[0], r = { time: 0, up: 0, looks: [], states: {}, stays: [], shares: [], x: [99, -99], z: [99, -99] }; let was = false, plant = -1, stay = 0;
  for (let t = 0; t < minutes * 60; t += dt) {
    w.herd.step(dt, w); if (!here(a)) continue; r.time += dt; r.states[a.state] = (r.states[a.state] ?? 0) + dt; const up = a.lookFor > 0; if (up) { r.up += dt; if (!was) r.looks.push(0); r.looks[r.looks.length - 1] += dt; } was = up;
    r.x = [Math.min(r.x[0], a.x), Math.max(r.x[1], a.x)]; r.z = [Math.min(r.z[0], a.z), Math.max(r.z[1], a.z)];
    if (a.state === 'eat' && a.plant === plant) stay += dt; else { if (plant >= 0) { r.stays.push(stay); r.shares.push(w.crop.eaten[plant]); } plant = a.state === 'eat' ? a.plant : -1; stay = 0; }
  }
  return r;
});
const sum = (l, f) => l.reduce((s, q) => s + f(q), 0), seeds = (n, from = 1) => Array.from({ length: n }, (_, i) => from + i * 17);

test('no pattern: every visit is different, some plants get a few bites and others many', () => {
  const runs = watch('cow', seeds(12), 5), stays = runs.flatMap((r) => r.stays), mean = sum(stays, (s) => s) / stays.length, spread = Math.sqrt(sum(stays, (s) => (s - mean) ** 2) / stays.length) / mean;
  assert.ok(spread > 0.4, `time at a plant varies by ${spread}`); assert.equal(new Set(runs.map((r) => r.stays.map((s) => s.toFixed(1)).join())).size, 12);
  const shares = runs.flatMap((r) => r.shares); assert.ok(shares.filter((s) => s < 0.6).length > shares.length / 2, 'leaves most plants half eaten'); assert.ok(mean > 5 && mean < 100, `${mean} s at a plant`);
});
test('looking up: a nilgai as often and as long as measured on farmland, a cow alone about 4 percent of the time', () => {
  const nilgai = watch('nilgai', seeds(60), 6), cow = watch('cow', seeds(60), 6), share = (l) => sum(l, (r) => r.up) / sum(l, (r) => r.time), long = nilgai.flatMap((r) => r.looks).sort((a, b) => a - b);
  near(long.length / (sum(nilgai, (r) => r.time) / 60), 1.4, 0.2, 'looks a minute'); near(long[long.length >> 1], 6, 0.8, 'seconds, median'); near(share(cow), 0.042, 0.015, 'share of its time');
});
for (const key of Object.keys(SPECIES)) test(`${key}: eats most of the time, does other things in between, and moves on to other parts of the field`, () => {
  const runs = watch(key, seeds(15, 3), 5), time = sum(runs, (r) => r.time), eating = sum(runs, (r) => (r.states.eat ?? 0) + (r.states.walk ?? 0)) / time, kinds = new Set(runs.flatMap((r) => Object.keys(r.states))), size = runs.map((r) => Math.hypot(r.x[1] - r.x[0], r.z[1] - r.z[0])).sort((a, b) => a - b);
  assert.ok(eating > 0.6 && eating < 0.97, `eats ${eating} of the time`); assert.ok(kinds.size >= 5, `only ${[...kinds]}`); assert.ok(size[7] > 5, `usually stays within ${size[7]} m`);
});
test('the picture rate does not change the behaviour', () => {
  const eating = (dt) => { const l = watch('goat', seeds(40), 5, dt); return [sum(l, (r) => r.states.eat ?? 0) / sum(l, (r) => r.time), sum(l, (r) => r.stays.length) / sum(l, (r) => r.time / 60)]; }, [a, n] = eating(0.05), [b, m] = eating(0.012); near(a, b, 0.05, 'time spent eating'); near(n / m, 1, 0.12, 'plants a minute');
});
test('curious: comes up to the Fertobot, stretches out its nose, and does not touch it', () => {
  const { ways } = SPECIES.cow, was = ways.curious; ways.curious = 99; let visits = 0, touched = 0; for (const s of seeds(8)) { const w = make('cow', s), [a] = w.herd.list; let close = 9; for (let t = 0; t < 240; t += 0.04) { w.herd.step(0.04, w); if (a.state === 'visit') close = Math.min(close, a.distance - a.reach); touched += w.post.touch.length; } visits += close < 0.85; }
  ways.curious = was; assert.ok(visits >= 6, `${visits} of 8 went to look`); assert.equal(touched, 0);
});
test('a boar digs: plants are pushed over and pits are left in the soil', () => {
  const w = make('boar', 5), [a] = w.herd.list; let pits = 0; for (let t = 0; t < 240; t += 0.04) { const n = w.herd.steps, dug = a.state === 'root'; w.herd.step(0.04, w); if (dug && w.herd.steps > n) pits += w.herd.prints.slice(n - w.herd.steps).filter((p) => p.round).length; } assert.ok(pits > 5, `${pits} pits`);
});
test('heavy rain: animals stand still more often, with their backs to the wind', () => {
  let rest = 0, back = 0, dry = 0; for (const s of seeds(8)) { const w = make(['cow', 'nilgai'], s), d = make(['cow', 'nilgai'], s); Object.assign(w.now, PRESETS.rain, { rain: 50 }); for (let t = 0; t < 240; t += 0.05) { w.herd.step(0.05, w); d.herd.step(0.05, d); for (const a of d.herd.list) dry += a.state === 'rest'; const to = ((w.now.windFrom + 180) * Math.PI) / 180; for (const a of w.herd.list) if (a.state === 'rest') { rest++; if (a.t > 5) back += Math.cos(a.heading - Math.atan2(Math.sin(to), -Math.cos(to))) > 0.85 ? 1 : -1; } } }
  assert.ok(rest > 1.5 * dry, `${rest} against ${dry}`); assert.ok(back > 0.2 * rest, 'most stand with their backs to it');
});
test('a fright: a deer runs a few metres, its group reacts, and all stay in one piece and in or beside the field', () => {
  for (const s of seeds(4)) {
    const w = make(Array(6).fill('chital'), s), { list } = w.herd; for (let t = 0; t < 60; t += 0.04) w.step(0.04); const a = list[0], x = a.x, z = a.z; startle(w.herd, a, a.world(0, 4)); let ran = 0, reacted = 0, pair = 9, off = -9;
    for (let t = 0; t < 12; t += 0.02) { w.step(0.02); ran = Math.max(ran, Math.hypot(a.x - x, a.z - z)); reacted = Math.max(reacted, list.filter((b) => b !== a && (b.lookFor > 0 || b.state === 'dash')).length); for (const b of list) { off = Math.max(off, outside(b.x, b.z)); for (const c of list) if (c.id > b.id) pair = Math.min(pair, Math.hypot(b.x - c.x, b.z - c.z) / (2 * b.sp.girth)); } }
    assert.ok(ran > 1.5 && ran < 12, `ran ${ran} m`); assert.ok(reacted >= 1, 'the others notice'); assert.ok(pair > 0.6, `two of them ${pair} of their width apart`); assert.ok(off < 3, `${off} m outside`); assert.ok(w.post.lean < 0.02);
  }
});
