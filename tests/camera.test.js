import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded } from './helpers.js';
import { CAMERAS, GUARD, POWER } from '../src/config.js';
import { Camera, angle, electrons, expose, insects, radius, reading, signalToNoise, wifi } from '../src/physics/cameras.js';
import { inPicture } from '../src/physics/guard.js';
import { World } from '../src/physics/world.js';

const { ov2640: ov, ip4mp: ip } = CAMERAS, deg = (r) => (r * 180) / Math.PI, grass = (lux) => (0.2 * lux) / Math.PI;
const world = (o = {}, kind) => { const w = new World({ rnd: seeded(4), hour: 9, dayOfYear: 355, ...o }); w.timeScale = 1; if (kind) w.bot.camera.fit(kind); return w; };
const lit = (n, on = true) => { const c = new Camera(); c.lights = n; c.night = on ? 'on' : 'off'; c.step(0.1, 0); return c; }; // an OV2640 with this many infrared lights

test('lenses: as wide as the data sheets say, and nothing lands twice in a picture', () => {
  near(deg(ip.across), 90, 0.5); near(deg(ip.tall), 50, 0.5); near(deg(ip.corner), 107, 0.5); near(deg(ov.corner), 66, 0.5); near(deg(ov.across), 54, 1);
  for (const { lens } of [ov, ip]) { let last = 0; for (let t = 0.01; t < 1.56; t += 0.01) { const r = radius(lens, t); assert.ok(r > last); last = r; if (t < 1.4) near(angle(lens, r), t, 1e-6); } }
});
test('sensors: 40 dB at best for the OV2640, 50 dB between its brightest and darkest', () => {
  const dB = (x) => 20 * Math.log10(x); near(dB(signalToNoise(ov, ov.well, 1, 1)), 40, 1); near(dB(ov.well / reading(ov, 1)), 50, 0.2); assert.ok(reading(ov, 2) < 0.55 * reading(ov, 1), 'the converter counts for less behind more gain'); near(reading(ip, 1), ip.read, 1e-9);
});
test('exposure: a short shutter in the sun, a long one with full gain at dusk, and the right brightness in between', () => {
  const day = expose(ov, grass(1e5), 0.04); assert.ok(day.t < 1 / 1000 && day.t > 1 / 5000, `1/${1 / day.t}`); assert.equal(day.gain, 1); const dusk = expose(ov, grass(5), 0.04); near(dusk.t, 0.04, 1e-9); assert.equal(dusk.gain, ov.gain);
  const level = (c, lux) => { const { t, gain } = expose(c, grass(lux), 0.04); return (electrons(c, grass(lux), t) * gain) / c.well; }; for (const lux of [800, 3000, 3e4, 1e5]) { near(level(ov, lux), ov.aim, 0.002); near(level(ip, lux), ip.aim, 0.002); }
  near(level(ip, 5), ip.aim, 0.002); assert.ok(level(ov, 50) < 0.1 * ov.aim, 'the OV2640 may only double its gain, so a dim field stays dark');
});
test('light needed: the IP camera sees at the 0.03 lux it promises with a 1/3 s shutter, the OV2640 needs about thirty times more', () => {
  const need = (c, t, s) => { for (let lux = 1e-3; ; lux *= 1.05) if (signalToNoise(c, electrons(c, grass(lux), t), (c.wide / 640) ** 2) > s) return lux; }; // both seen 640 pixels wide
  assert.ok(need(ip, 1 / 3, 1) < 0.03); const more = need(ov, 0.04, 1) / need(ip, 0.04, 1); assert.ok(more > 25 && more < 40, `${more}`); near(signalToNoise(ov, 100, 4), 2 * signalToNoise(ov, 100), 1e-9); const a = lit(0), b = new Camera('ip4mp');
  assert.equal(a.seeing(0.3, 3), 0, 'full moon'); assert.equal(a.seeing(200, 3), 1); assert.ok(a.seeing(20, 3) > 0.5 && a.seeing(20, 3) < 0.9, 'compression takes away what is nearly black'); assert.ok(b.seeing(1, 3) > 0.9); assert.ok(b.seeing(0.001, 3) < 0.05, 'without infrared');
});
test('night vision: comes on in the dark after a few seconds, goes off by day, and reaches about 30 m', () => {
  const c = new Camera('ip4mp'); c.step(4, 1); assert.equal(c.infrared, false, 'a passing cloud'); c.step(2, 1); assert.equal(c.infrared, true); for (let i = 0; i < 20; i++) c.step(1, 4); assert.equal(c.infrared, true, 'not to and fro at dawn'); for (let i = 0; i < 7; i++) c.step(1, 9); assert.equal(c.infrared, false);
  c.step(6, 0); assert.ok(c.seeing(0, 10) > 0.8); assert.ok(c.seeing(0, 30) > 0.3 && c.seeing(0, 30) < 0.85, `${c.seeing(0, 30)} at 30 m`); assert.equal(c.seeing(0, 300), 0); assert.ok(c.contrast(10, 1.6e-4) > 0.9); assert.ok(c.contrast(8, 0.065) < 0.2 && c.contrast(8, 0.065) < 0.4 * Math.exp(-0.065 * 8), 'fog throws its light back');
  c.night = 'off'; c.step(0.1, 0); assert.equal(c.infrared, false); c.night = 'on'; c.step(0.1, 9e4); assert.equal(c.infrared, true); const o = lit(0); o.lamp = true; assert.ok(o.seeing(0, 1) > 0.3 && o.seeing(0, 4) === 0, 'the small flash light reaches about a metre');
});
test('infrared lights for the OV2640: each pair reaches further, and 6 are the fewest that show the whole reach of the motion sensor clearly, also at the edge of the picture', () => {
  const edge = ov.across / 2, reach = [2, 4, 6, 8].map((n) => lit(n).reach(0, edge)); assert.ok(reach.every((d, i) => !i || d > reach[i - 1] + 0.5)); assert.ok(reach[1] < GUARD.pirRange && reach[2] >= GUARD.pirRange, `${reach}`); assert.equal(lit(0).reach(), 0);
  const c = lit(6); near(c.reach(), 9.9, 0.3); assert.ok(c.reach(0, 0, 3) > 2 * c.reach(), 'outlines'); assert.ok(c.reach(0.065) < 0.5 * c.reach(), 'fog, 60 m visibility'); near(c.beam((28 * Math.PI) / 180), c.beam() / 2, 1e-9);
  assert.ok(c.seeing(0, 7) > 0.8 && c.seeing(0, 7, 0, edge) > 0.8); assert.ok(c.seeing(0, 15) > c.seeing(0, 15, 0, edge)); assert.equal(lit(6, false).seeing(0, 3), 0, 'switched off'); assert.equal(lit(0).seeing(0, 3), 0);
});
test('night vision in fog: by day the AI sees nearly as well as without it, at dusk the lit fog hides more, at night most of all', () => {
  const beta = 0.065, day = Math.exp(-beta * 6); for (const c of [lit(6), new Camera('ip4mp')]) { c.night = 'on'; c.step(0.1, 0); const left = [4e4, 50, 0].map((lux) => c.contrast(6, beta, lux)); near(left[0], day, 0.02, 'noon'); assert.ok(left[1] < 0.75 * day && left[1] > 1.3 * left[2] && left[2] < 0.3, `${left}`); }
  assert.equal(lit(6, false).contrast(6, beta, 4e4), day); const f = lit(0); f.lamp = true; assert.ok(f.contrast(6, beta) < 0.2, 'its white flash light does the same'); near(f.contrast(6, beta, 4e4), day, 0.01);
});
test('infrared lights: small photos show less in the dark, to the AI as in the panel', () => {
  const [s, m, l] = [0, 1, 3].map((size) => { const c = lit(4); c.size = size; return c; }); assert.ok(s.reach() < m.reach() - 1 && m.reach() < l.reach() - 1); assert.ok(s.seeing(0, 15) < m.seeing(0, 15) - 0.1 && m.seeing(0, 15) < l.seeing(0, 15) - 0.1);
  for (const k of ['first', 'most']) assert.equal(ov.lights[k] % 2, 0, 'they stand in pairs');
});
test('infrared lights: need another lens and a higher gain, come on in the dark and go off by day', () => {
  const c = new Camera(); assert.ok(c.lights === 6 && c.bare); assert.equal(c.gain, 32); assert.ok(c.seeing(20, 3) > lit(0).seeing(20, 3) + 0.1, 'less dark at dusk'); c.step(3, 12); assert.equal(c.infrared, false); c.step(3, 8); assert.equal(c.infrared, true); c.step(3, 20); assert.equal(c.infrared, true, 'not to and fro at dawn'); c.step(3, 30); assert.equal(c.infrared, false);
  c.step(3, 0); c.lights = 0; c.step(0.02, 0); assert.ok(!c.infrared && !c.bare && c.candela === 0); assert.equal(c.gain, ov.gain); const b = new Camera('ip4mp'); assert.ok(b.lights === 1 && !b.bare); assert.equal(b.gain, ip.gain); near(b.reach(), 18, 1); c.lights = 4; c.night = 'on'; const d = new Camera(); d.copy(c); assert.deepEqual([d.lights, d.night], [4, 'on']);
});
test('infrared lights: take 1.3 W each, but only while the board is awake in the dark', () => {
  const w = world({ hour: 23 }), load = () => { for (let i = 0; i < 80; i++) w.step(0.02); return w.bot.loadW; }; near(load(), POWER.sleepW, 1e-9); w.bot.camera.viewed = true; near(load(), ov.watts + 6 * 1.3, 1e-9); w.bot.camera.lights = 2; near(load(), ov.watts + 2 * 1.3, 1e-9); w.hour = 12; near(load(), ov.watts, 1e-9);
});
test('battery: a visit at night takes as much at every clock speed, and so does watching; a camera that is kept running follows the clock', () => {
  const used = (speed, set) => { const w = world({ hour: 20 }), a = w.herd.add('cow'); if (set) { w.herd.list.length = 0; set(w); } w.timeScale = speed; w.step(0.02); const full = w.bot.battery; for (let i = 0; i < 6000; i++) w.step(0.01); return full - w.bot.battery; }; // Wh in one minute
  const real = used(1), asleep = POWER.sleepW * 1; assert.ok(real > 0.05 && real < 0.16, `${real} Wh`); near(used(60), real + asleep, 0.03, 'one cow'); const seen = (w) => { w.bot.camera.viewed = true; }, kept = (w) => { w.cameraOn = true; }; near(used(60, seen), used(1, seen) + asleep, 0.01, 'watching'); near(used(60, kept), 60 * used(1, kept), 0.3, 'kept running'); assert.ok(used(60, kept) > 8.5); assert.equal(used(0), 0, 'paused');
});
test('insects: none in the cold, in wind or in rain, one every few seconds on a warm, still night', () => {
  assert.equal(insects(6, 0, 0), 0); assert.equal(insects(28, 7, 0), 0); assert.equal(insects(28, 0, 5), 0); assert.ok(insects(28, 1, 0) > 1 / 8 && insects(28, 1, 0) < 1 / 2);
});
test('Wi-Fi: weaker further from the farmhouse, and enough for the pictures', () => {
  const near0 = wifi({ x: 0, z: 0 }, 6.5), far = wifi({ x: 31, z: 31 }, 6.5); assert.ok(near0.dbm < -60 && near0.dbm > -75); assert.ok(far.dbm < near0.dbm - 5); const fps = (s) => near0.mbps / (s.kb * 0.008);
  assert.ok(fps(ov.sizes[1]) > 6 && fps(ov.sizes[1]) < 15, `VGA ${fps(ov.sizes[1])}`); assert.ok(fps(ov.sizes[3]) > 1 && fps(ov.sizes[3]) < 5, `UXGA ${fps(ov.sizes[3])}`); assert.ok(wifi({ x: 31, z: 31 }, ip.mbps).mbps > 5);
});
test('battery: a winter night is too long for the IP camera, not for the OV2640, and it starts again in the sun', () => {
  const night = (kind) => { const w = world({ hour: 16.5 }, kind); w.bot.battery = POWER.batteryWh; w.timeScale = 600; let off = 0; const at = (h) => { while (Math.abs(w.hour - h) > 0.01) { w.step(0.02); if (!w.bot.on) off++; } }; at(7); const left = w.bot.battery; at(11); return { off, left, on: w.bot.on, load: w.bot.loadW }; };
  const a = night('ov2640'), b = night('ip4mp'); assert.equal(a.off, 0); assert.ok(a.left > 0.95 * POWER.batteryWh); assert.ok(b.off > 0 && b.left < 0.02 * POWER.batteryWh, `${b.left} Wh`); assert.ok(b.on && b.load > 2, 'back by 11');
});
test('AI: the IP camera sees more of the field but makes animals smaller, and sees them at night', () => {
  const a = new Camera(), b = new Camera('ip4mp'); assert.ok(b.detail < 0.7 * a.detail); a.size = 0; assert.ok(a.detail < 0.6 * new Camera().detail, 'small photos');
  const w = world(), cow = w.herd.add('cow'); cow.x = Math.sin(w.spot.yaw + 0.65) * 6; cow.z = Math.cos(w.spot.yaw + 0.65) * 6; cow.heading = w.spot.yaw + 0.65; assert.equal(inPicture(cow, w.spot), 0); assert.equal(inPicture(cow, w.spot, ip.across), 1);
  const best = (kind, lights = 1) => { const w = world({ hour: 23 }, kind), c = w.herd.add('cow'); w.bot.camera.lights = lights; let m = 0; for (let i = 0; i < 900; i++) { c.x = Math.sin(w.spot.yaw) * 4.5; c.z = Math.cos(w.spot.yaw) * 4.5; c.heading = w.spot.yaw + 1.4; c.state = 'eat'; c.speed = 0.4; w.step(0.02); m = Math.max(m, w.guard.seen[0]?.sure ?? 0); } return m; };
  assert.equal(best('ov2640', 0), 0); assert.ok(best('ov2640', 6) > 0.6, 'with infrared lights'); assert.ok(best('ip4mp') > 0.6);
});
test('board: watching the live picture keeps it awake, so the first photo is checked at once', () => {
  const first = (watch) => { const w = world(); w.bot.camera.viewed = watch; w.herd.add('cow'); let felt = 0; for (let i = 0; i < 4000; i++) { w.step(0.02); if (!felt && w.guard.motion) felt = w.guard.t; if (w.guard.photos) return [w.guard.t - felt, w.bot.loadW]; } };
  assert.ok(first(true)[0] < 0.1); assert.ok(first(false)[0] > 2.9); const w = world(); w.step(0.02); assert.ok(w.bot.loadW < 0.1); w.bot.camera.viewed = true; w.step(0.02); near(w.bot.loadW, ov.watts, 1e-9);
});
