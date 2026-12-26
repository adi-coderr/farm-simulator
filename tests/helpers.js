import assert from 'node:assert/strict';
import { Wind } from '../src/physics/wind.js';
export const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} got ${a}, expected ${b} ± ${tol}`);
export const seeded = (s = 1) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
export const soil = (theta) => new Float64Array(12).fill(theta);
export const windy = (speed, from = 225, seed = 5) => { const w = new Wind(0.45, seeded(seed)); w.set(speed, from); return w; };
export const run = (post, wind, theta, seconds) => { const th = soil(theta); for (let t = 0; t < seconds; t += 0.02) { wind.step(0.02); post.step(0.02, wind, wind.gust(), 1.2, th); } };
