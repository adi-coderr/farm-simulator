import test from 'node:test';
import assert from 'node:assert/strict';
import { near, seeded } from './helpers.js';
import { CROPS, SITE } from '../src/config.js';
import { SPECIES } from '../src/animals/species.js';
import { Camera } from '../src/physics/cameras.js';
import { reach, visible } from '../src/physics/guard.js';
import { FIELD } from '../src/physics/land.js';
import { PANEL_Y } from '../src/physics/post.js';
import { Soil, thirst } from '../src/physics/soil.js';
import { World } from '../src/physics/world.js';
import { cropPlant } from '../src/scene/plants.js';

const SIZES = Object.keys(CROPS), make = (size, opts = {}) => { const w = new World({ rnd: seeded(7), hour: 9, dayOfYear: 355, ...opts }); w.timeScale = 1; if (size) w.grow(size); return w; };
const rises = (list, what) => list.forEach((x, i) => assert.ok(!i || x > list[i - 1], `${what}: ${list.map((v) => +v.toFixed(3)).join(' ')}`));
const ahead = (w, key, d) => ({ sp: SPECIES[key], scale: 1, x: w.spot.x + Math.sin(w.spot.yaw) * d, z: w.spot.z + Math.cos(w.spot.yaw) * d });

test('plant sizes: at least five, each higher, leafier, heavier and with deeper roots than the one before', () => {
  assert.ok(SIZES.length >= 5); for (const k of ['height', 'lai', 'kg', 'roots']) rises(SIZES.map((s) => CROPS[s][k]), k); assert.equal(make().crop.kind, SITE.crop);
});
test('plant sizes: the plants you see have the height and the leaves that the physics counts with', () => {
  for (const size of SIZES) {
    let area = 0, top = 0; for (const seed of [3, 17, 29]) {
      const { attributes: { position: p, leaf }, index } = cropPlant(seed, 0, size);
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k)), at = (q) => [p.getX(q), p.getY(q), p.getZ(q)], [A, B, C] = [a, b, c].map(at), u = B.map((x, k) => x - A[k]), v = C.map((x, k) => x - A[k]);
        top = Math.max(top, A[1], B[1], C[1]); if ([a, b, c].some((q) => leaf.getY(q) > 0)) area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 6;
      }
    }
    const { height, lai } = CROPS[size]; near(top / height, 1, 0.06, `${size}: height`); near((area * 1.03) / (0.46 * 0.75) / lai, 1, 0.12, `${size}: leaves`); // plants differ in size: 1.03 is the mean of their size squared
  }
});
test('another size: the whole field is planted anew, and back at the first one all is as it was', () => {
  const w = make(), wind = () => w.wind.mean(PANEL_Y), first = wind(); w.crop.bite(40, 1); w.crop.tread(w.crop.x[90], w.crop.z[90], 0.3, 1, 1, 0); assert.ok(w.crop.damaged > 0);
  w.grow('tall'); assert.equal(w.crop.damaged, 0); assert.equal(w.crop.eatenKg, 0); assert.equal(w.crop.height(40), CROPS.tall.height * w.crop.size[40]); for (let i = 0; i < 50; i++) w.step(0.02); w.grow('medium'); near(wind(), first, 1e-9, 'wind');
});
test('wind: the higher the crop, the less of it reaches the panel, but it never stops', () => {
  const left = SIZES.map((s) => { const w = make(s); w.wind.set(8, 180); return w.wind.mean(PANEL_Y); }); rises([...left].reverse(), 'wind at the panel, highest crop first'); assert.ok(left.at(-1) > 0.8 && left.at(-1) < 0.5 * left[2], `${left}`);
});
test('camera and motion sensor: the higher the crop, the more it hides', () => {
  for (const key of ['goat', 'cow', 'elephant']) { // the two highest hide small animals completely; between the bare stalks of the highest you can look a little further
    const seen = SIZES.map((s) => { const w = make(s); return visible(w.crop, w.spot, ahead(w, key, 5)); }), last = seen.pop(); assert.ok(last < 0.25 * seen.at(-2), `${key}: ${last}`); rises(seen.reverse(), `${key}, highest crop first`);
  }
  for (const [key, was] of [['goat', 0.63], ['chital', 0.74], ['cow', 0.77], ['elephant', 0.87]]) { const w = make('medium'); near(visible(w.crop, w.spot, ahead(w, key, 5)), was, 0.03, `${key} in the crop of the 720 test pictures`); }
  const far = SIZES.map((s) => { const w = make(s); return reach(w.crop, w.spot, SPECIES.cow, new Camera()); }); near(far[2].known, 7, 0.11, 'as far as the motion sensor reaches'); near(far.at(-1).known, 2.2, 0.6, 'very tall: a cow is known'); assert.ok(far.at(-1).felt < 4 && far.at(-1).felt >= far.at(-1).known);
  const w = make('giant'), a = ahead(w, 'cow', 4), before = visible(w.crop, w.spot, a); for (let i = 0; i < w.crop.count; i++) if (w.crop.post[i] < 6) w.crop.bite(i, 9); near(visible(w.crop, w.spot, a), 1, 0.01, 'all eaten'); assert.ok(before < 0.2);
});
test('panel: only a crop higher than it takes light away, most when the sun is low', () => {
  const shade = (size, hour) => { const w = make(size, { hour, dayOfYear: 352 }); w.step(0.02); return w.bot.shade; };
  for (const size of SIZES.slice(0, -1)) assert.equal(shade(size, 8), 0, size); assert.ok(shade('giant', 8) > 0.15 && shade('giant', 12) < 0.05, `${shade('giant', 8)} ${shade('giant', 12)}`); assert.equal(shade('giant', 23), 0);
});
test('soil: water use follows FAO-56; between seedlings the bare top dries first, tall plants drink from deeper', () => {
  for (const size of SIZES) { const { plants, bare } = thirst(CROPS[size]); assert.ok(plants > 0 && bare >= 0 && plants + bare <= 1.2 + 1e-9, size); } const t = SIZES.map((s) => thirst(CROPS[s])); rises(t.map((q) => q.plants), 'plants'); assert.ok(t[0].bare > 1 && t.at(-1).bare < 0.15);
  const after = (size, s = new Soil(0.27)) => { for (let i = 0; i < 6 * 24; i++) s.step(3600, 0, 5 / 86.4e6, thirst(CROPS[size])); return s; }, [low, high] = ['seedling', 'giant'].map((q) => after(q)); // six dry days, 5 mm of drying power a day
  assert.ok(low.th[0] < high.th[0] - 0.03, `top ${low.th[0]} ${high.th[0]}`); assert.ok(low.at(0.4) > high.at(0.4) + 0.005, `deep ${low.at(0.4)} ${high.at(0.4)}`); for (const s of [low, high]) near(s.stored, 0.27 * 0.05 * 12 - s.total.evaporated - s.total.drained, 1e-6, 'water kept in the books');
});
for (const key of ['goat', 'cow', 'elephant']) test(`${key}: eats from plants of every size`, () => {
  for (const size of SIZES) {
    const w = make(size), a = w.herd.add(key); w.herd.put(a, 8, 8); for (let i = 0; i < 2600 && a.eatenKg < 0.02; i++) w.step(0.04); assert.ok(a.eatenKg > 0.01, `${size}: ${a.eatenKg} kg`); near(w.crop.eatenKg, a.eatenKg, 1e-6, size);
    assert.ok([a.x, a.z, a.heading, a.aim.y, a.feed.y].every(Number.isFinite), size); assert.ok(a.aim.y < 1.2 * a.sp.muzzle[0] || a.sp.trunk, `${size}: reaches for ${a.aim.y} m`);
  }
});
test('elephant: a trunkful is several small plants or a piece of a big one', () => {
  const taken = (size) => { const w = make(size), a = w.herd.add('elephant'); w.herd.put(a, 8, 8); const { crop } = w; let got = 0; for (let i = 0; i < 4000 && !got; i++) { w.step(0.04); got = crop.eatenKg; } let touched = 0; for (let i = 0; i < crop.count; i++) if (crop.eaten[i] > 0) touched++; return { got, touched }; };
  const [few, one, piece] = ['seedling', 'medium', 'giant'].map(taken); assert.ok(few.touched > 2 && few.got < 0.04, JSON.stringify(few)); assert.equal(one.touched, 1); near(one.got, CROPS.medium.kg, 0.05, 'the whole plant'); assert.equal(piece.touched, 1); assert.ok(piece.got > 0.3 && piece.got < 0.4, `${piece.got}`);
});
test('round a Fertobot big plants are taken out: nothing eats or treads there, and small ones stay', () => {
  const w = make('giant'), { crop } = w, near0 = () => Array.from({ length: crop.count }, (_, i) => i).filter((i) => crop.post[i] < 0.8); assert.ok(near0().length > 0 && near0().every((i) => !crop.stands(i))); crop.tread(w.spot.x, w.spot.z, 0.7, 1, 1, 0); assert.equal(crop.damaged, 0);
  w.place(16, 16); assert.ok(near0().every((i) => !crop.stands(i))); w.grow('medium'); assert.ok(near0().every((i) => crop.stands(i)));
});
test('panel: eaten plants give the light back, and a Fertobot that lies among plants gets less', () => {
  const w = make('giant', { hour: 8, dayOfYear: 352 }); w.step(0.02); const before = w.bot.shade; for (let i = 0; i < w.crop.count; i++) w.crop.bite(i, 9); w.step(0.02); assert.ok(before > 0.15 && w.bot.shade < 0.001, `${before} ${w.bot.shade}`);
  const f = make('giant', { hour: 10 }), { yaw } = f.spot; f.step(0.02); const up = f.bot.shade; f.post.shove(4000, 1.3, { x: -Math.sin(yaw), z: -Math.cos(yaw) }); for (let i = 0; i < 300; i++) f.step(0.02); assert.ok(f.post.fallen && f.post.panelNormal.y > 0); assert.ok(f.bot.shade > up + 0.1, `${up} ${f.bot.shade}`);
});
test('another size: a Fertobot that lies on the ground flattens the new plants too', () => {
  const w = make('medium'); w.post.shove(4000, 1.3, { x: 1, z: 0 }); for (let i = 0; i < 300; i++) w.step(0.02); assert.ok(w.post.fallen && w.crop.damaged > 0); w.grow('large'); w.step(0.02); assert.ok(w.crop.damaged > 0); w.regrow(); assert.equal(w.crop.damaged, 0); w.step(0.02); assert.ok(w.crop.damaged > 0);
});
test('camera: the circle cleared round its own Fertobot is not taken for missing plants beyond it', () => {
  for (const size of ['large', 'tall', 'giant']) { const w = make(size), { crop, spot } = w, a = ahead(w, 'cow', 2), whole = crop.fresh; const seen = visible(crop, spot, a); crop.fresh = () => 1; const full = visible(crop, spot, a); crop.fresh = whole; near(seen, full, 1e-9, size); }
});
test('camera: the bare path beside the field is not taken for missing plants', () => {
  const w = make('medium'); w.place(8, 8); const { crop, spot } = w, a = { sp: SPECIES.goat, scale: 1, x: FIELD.x0 - 1.7, z: spot.z }, seen = visible(crop, spot, a); crop.fresh = () => 1; near(seen, visible(crop, spot, a), 1e-9, 'a goat on the path'); assert.ok(seen < 0.85, `${seen}`);
});
