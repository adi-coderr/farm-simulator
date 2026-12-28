import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded } from './helpers.js';
import { POWER } from '../src/config.js';
import { World, PRESETS } from '../src/physics/world.js';

test('air temperature follows the seasons', () => {
  const at = (d, h) => new World({ rnd: seeded(2), dayOfYear: d, hour: h }).temp;
  near(at(355, 12), 23, 2.5, 'December noon'); near(at(355, 3), 12, 2.5, 'December night'); near(at(140, 14), 41, 2.5, 'May afternoon'); near(at(210, 14), 29.5, 2.5, 'July afternoon');
});
test('air temperature is lowest at sunrise and highest in the afternoon', () => {
  for (const d of [15, 135, 227]) {
    const t = Array.from({ length: 96 }, (_, i) => new World({ rnd: seeded(2), dayOfYear: d, hour: i / 4 }).temp), low = t.indexOf(Math.min(...t)) / 4, high = t.indexOf(Math.max(...t)) / 4;
    near(low, 6, 0.5, `day ${d}, coldest hour`); near(high, 15, 0.5, `day ${d}, warmest hour`);
    t.forEach((x, i) => assert.ok(Math.abs(x - t[(i + 1) % 96]) < 1, `day ${d}: jumps at ${i / 4} h`)); // no steps, also at midnight
  }
});
for (const name of Object.keys(PRESETS)) test(`${name}: one whole day stays finite, and charging respects the battery`, () => {
  const w = new World({ rnd: seeded(9), hour: 5 }); w.target = { ...PRESETS[name] }; w.timeScale = 600; const start = w.bot.battery; let peak = 0, charge = 0;
  for (let i = 0; i < 24 * 3600 / 12; i++) { w.step(0.02); peak = Math.max(peak, w.bot.solarW); charge = Math.max(charge, w.bot.chargeW); assert.ok(w.bot.battery <= POWER.batteryWh + 1e-9); }
  for (const x of [w.temp, w.bot.battery, w.post.lean, w.bot.poa, w.soil.stored, w.humidity, w.lux]) assert.ok(Number.isFinite(x));
  assert.ok(charge <= POWER.maxChargeC * POWER.batteryWh, `charged at ${charge} W`);
  if (name === 'sun') { assert.ok(w.bot.battery > start); assert.ok(peak > 25 && peak < 50, `peak ${peak} W`); }
});
