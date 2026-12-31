// All the animals in the field: where they come in and go out, how they push each other and the Fertobots, and the marks
// they leave. The body of each is in animals.js, and what it decides to do in behaviour.js.
import { SPECIES } from '../animals/species.js';
import { Animal, backgroundLevel, buzzerLevel } from './animals.js';
import { G } from './air.js';
import { elsewhere, follow, inside, lead, lookUp, passes, temper, think } from './behaviour.js';
import { FIELD, edgeAt, nearestEdge, outside } from './land.js';
import { saturation } from './soil.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
export const HERD_MAX = 8, GATE = 4.3, LANE = 1.7; // LANE: metres outside the field, in the middle of the cart path

export class Herd {
  /** `gate`: where animals walk in, in metres clockwise round the field from its north-west corner. `spots`: where Fertobots stand. */
  constructor(crop, rnd, spots) { this.crop = crop; this.rnd = rnd; this.spots = spots; this.list = []; this.prints = []; this.steps = 0; this.gate = GATE; this.chosen = false; this.picked = null; }
  /** You choose where they walk in; until you do, it is the edge nearest to what the first Fertobot watches. */
  enterAt(s) { this.gate = s; this.chosen = true; }
  /** Fertobots stand somewhere else now. */
  moved() {
    const { crop: c, spots } = this, spot = spots[0], ahead = (GATE + FIELD.x0) * Math.SQRT2; if (!this.chosen) this.gate = nearestEdge(spot.x + Math.sin(spot.yaw) * ahead + 1e-6, spot.z + Math.cos(spot.yaw) * ahead);
    for (const a of this.list) if (a.plant >= 0 && c.post[a.plant] < a.sp.girth + 1.1) { a.plant = -1; a.carry = 0; } // too close to it now: look for another plant
    const close = (a, p) => spots.some((s) => Math.hypot(p.x - s.x, p.z - s.z) < a.sp.girth + 1.8); for (const a of this.list) if (a.home && close(a, a.home)) this.send(a, a.home.x, a.home.z);
    for (const a of this.list) if (['roam', 'visit', 'dash'].includes(a.state) || (!['enter', 'sent'].includes(a.state) && close(a, a.zone))) { a.zone = elsewhere(this, a); if (['visit', 'dash'].includes(a.state)) { a.state = 'roam'; a.t = 0; } }
  }

  /** The one that you lead: the one you picked, or else the last that came in. */
  get led() { const { picked: p, list } = this; return p && p.state !== 'flee' ? p : list.findLast((a) => a.state !== 'flee' && a.state !== 'leave') ?? null; }
  /** What to call one: its number says nothing while it is the only one of its kind. */
  name(a) { return a.no > 1 || this.list.some((b) => b !== a && b.key === a.key) ? `${a.sp.name} ${a.no}` : a.sp.name; }
  /** You tell one where to go: it walks there and stays round that place. Gives the place, or nothing while it runs from the buzzer. */
  send(a, x, z) { if (a.state === 'flee') return null; const at = this.room(a, x, z); if (a.state === 'enter') a.home = at; else lead(a, at, 'sent'); return at; } // one that is still outside comes in where all do, and goes on from there
  /** You put one down somewhere, there and then. It faces the way it did, unless its head or tail would touch another one. */
  put(a, x, z) {
    if (a.state === 'flee') return null; const at = this.room(a, x, z), ends = (b, p, h) => [b.sp.muzzle[1], b.sp.tail[0][1]].map((l) => ({ x: p.x + Math.sin(h) * l * b.scale, z: p.z + Math.cos(h) * l * b.scale }));
    const near = this.list.filter((b) => b !== a && b.distanceTo(at.x, at.z) < 2 * (a.reach + b.reach)).map((b) => [b, ...ends(b, b, b.heading)]), clear = (h) => { const [p, q] = ends(a, at, h); return Math.min(9, ...near.map(([b, s, t]) => Math.min(passes(p, q, s), passes(p, q, t), passes(s, t, p), passes(s, t, q)) - a.sp.girth - b.sp.girth)); };
    const ways = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, Math.PI].map((t) => wrap(a.heading + t)); a.stand(at.x, at.z, ways.find((h) => clear(h) > 0.15) ?? ways.reduce((p, q) => (clear(q) > clear(p) ? q : p)));
    lead(a, at, 'walk'); a.edge = a.carry = 0; a.headUp = 1; const nose = a.world(0, a.reach); for (const p of [a.feed, a.aim]) Object.assign(p, { x: nose.x, z: nose.z, y: 0.3 }); return at;
  }
  /** It goes where it likes again. */
  free(a) { a.home = null; if (a.state === 'sent') { a.zone = elsewhere(this, a); a.state = 'roam'; a.t = 0; } }
  /** The free place nearest to (x, z): in the field, clear of the Fertobots, of the other animals and of the places you chose for them. */
  room(a, x, z) {
    const at = inside(x, z), far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z), others = this.list.filter((b) => b !== a).flatMap((b) => [b, b.home].filter(Boolean).map((p) => [p, 0.8 * (a.sp.reach + b.sp.reach)]));
    const free = (p) => this.spots.every((s) => far(s, p) >= a.sp.girth + 1.8) && others.every(([q, d]) => far(q, p) >= d); if (free(at)) return at;
    for (let r = 0.3; r < FIELD.size; r += 0.3) for (let i = 0; i < 32; i++) { const t = (i / 16) * Math.PI, p = inside(at.x + Math.sin(t) * r, at.z + Math.cos(t) * r); if (free(p)) return p; }
    return at;
  }

  get full() { return this.list.length >= HERD_MAX; }
  /** Bring in one animal: along the path to the gate, then into the crop there, clear of the others and of the Fertobots. */
  add(key) {
    if (this.full) return null; const sp = SPECIES[key], r = this.rnd, same = this.list.filter((q) => q.key === key).map((q) => q.no), n = this.list.length, g = edgeAt(this.gate), { round, into } = g, near = (s) => Math.hypot(s.x - g.x, s.z - g.z), spot = this.spots.reduce((p, q) => (near(q) < near(p) ? q : p)) /* the Fertobot it may meet first */, others = this.spots.filter((s) => s !== spot), clear = sp.trunk ? 5 : 3.4, beside = 1 + 1.7 * sp.girth /* room to pass the Fertobot */; let goal, best = -Infinity;
    const inside = (p) => outside(p.x, p.z) < -1.499, along = (p) => (p.x - spot.x) * round.x + (p.z - spot.z) * round.z, deepness = (p) => (p.x - g.x) * into.x + (p.z - g.z) * into.z, keep = (t) => clamp(t, FIELD.x0 + 1.5, FIELD.x0 + FIELD.size - 1.5), atEdge = outside(spot.x, spot.z) > -2;
    for (let i = 0; i < 12 || (best < 0 && others.length && i < 60); i++) { // if another Fertobot is in the way everywhere, look further to the sides
      const deep = (sp.trunk ? 4.4 : 3.4) + r() * (1.2 + 0.4 * n), aside = (r() - 0.5) * (0.8 + 1.3 * n + Math.max(0, i - 11) * 0.25); let p = { x: g.x + into.x * deep + round.x * aside, z: g.z + into.z * deep + round.z * aside };
      if (Math.hypot(p.x - spot.x, p.z - spot.z) < clear) { // not on top of the Fertobot: in front of it if it stands at the edge, otherwise further into the field
        const a = spot.yaw + clamp(wrap(Math.atan2(p.x - spot.x, p.z - spot.z) - spot.yaw), -0.6, 0.6), on = deepness(spot) - deepness(p) + Math.sqrt(clear ** 2 - along(p) ** 2);
        p = atEdge ? { x: spot.x + Math.sin(a) * clear, z: spot.z + Math.cos(a) * clear } : { x: p.x + into.x * on, z: p.z + into.z * on };
      }
      p = { x: keep(p.x), z: keep(p.z) }; const off = along(p);
      if (Math.abs(off) < beside && deepness(spot) < deepness(p)) p = (off < 0 ? [-beside, beside] : [beside, -beside]).map((b) => ({ x: p.x + round.x * (b - off), z: p.z + round.z * (b - off) })).find(inside) ?? p; // the Fertobot is in the way: go in on one side of it
      const room = Math.min(...this.list.map((q) => Math.hypot(p.x - q.zone.x, p.z - q.zone.z) - (sp.girth + q.sp.girth) * 2), 9, ...others.flatMap((s) => { const d = deepness(s), side = Math.abs((p.x - s.x) * round.x + (p.z - s.z) * round.z); return [Math.hypot(p.x - s.x, p.z - s.z) - clear, d > 0 && d < deepness(p) ? side - beside : 9].map((q) => (q < 0 ? 5 * q - 9 : 9)); })); if (room > best) { best = room; goal = p; }
    }
    // It comes along the path from the side away from the Fertobot, or from the other side where the field ends
    const level = (goal.x - g.x) * round.x + (goal.z - g.z) * round.z, start = { x: g.x + round.x * level - into.x * LANE, z: g.z + round.z * level - into.z * LANE };
    let from = Math.sign(along(start)) || 1; if ((from > 0 ? FIELD.size - g.u : g.u) - level * from < 5) from = -from;
    const way = { x: -round.x * from, z: -round.z * from }; let back = 7; const at = () => ({ x: start.x - way.x * back, z: start.z - way.z * back });
    while (back < 60 && this.list.some((q) => { const p = at(); return Math.hypot(q.x - p.x, q.z - p.z) < 2 * (sp.reach + q.sp.reach); })) back += 1; // queue behind one that is still on the path
    const p = at(), a = new Animal(key, p.x, p.z, Math.atan2(way.x, way.z), r, this.spots); a.zone = goal; a.home = null; a.way = way; a.into = into; a.no = 1; while (same.includes(a.no)) a.no++; temper(a); this.list.push(a); return a;
  }
  sendAway() { for (const a of this.list) if (a.state !== 'flee') this.leave(a, 'leave'); }
  /** Off the field, for good: walking (`leave`) or running (`flee`), away from the Fertobot at `from`. */
  leave(a, how, from = a.near) {
    const d = Math.max(a.distanceTo(from.x, from.z), 0.5), e = { x: (a.x - from.x) / d, z: (a.z - from.z) / d }; // away from the Fertobot, over the nearest edge that does not lead past it
    const others = this.spots.filter((s) => s !== from), ways = [1, -1].slice(0, others.length ? 2 : 1).flatMap((flip) => [0, 1, 2, 3].map((side) => {
      const g = edgeAt(side * FIELD.size + 1), o = { x: -g.into.x, z: -g.into.z }, off = Math.max(0, (g.x - a.x) * o.x + (g.z - a.z) * o.z), past = Math.max(0, -(e.x * o.x + e.z * o.z)), along = e.x * g.round.x + e.z * g.round.z, aside = flip * (Math.sign(along) || 1) * (8 + 30 * Math.abs(along));
      const exit = { x: a.x + o.x * (off + 23) + g.round.x * aside, z: a.z + o.z * (off + 23) + g.round.z * aside }; // the other Fertobots should not be in the way either
      return { exit, cost: off + (d < 9 ? 5 * past : 0) + others.reduce((q, s) => q + 9 * Math.max(0, a.sp.girth + 1.4 - passes(a, exit, s)), 0) };
    }));
    a.state = how; a.t = 0; a.plant = -1; a.lookFor = 0; a.gaze = a.home = null; a.from = { x: a.x, z: a.z }; a.exit = ways.reduce((p, q) => (q.cost < p.cost ? q : p)).exit;
    if (how === 'flee' && d < 5) a.exit = { x: a.x + e.x * 45, z: a.z + e.z * 45 };
  }
  /** A mark in the soil: a hoofprint, or a pit dug by a snout. */
  mark(print) { this.prints.push(print); this.steps++; if (this.prints.length > 700) this.prints.splice(0, 100); }

  step(dt, world) {
    const { bots, soil } = world, grip = 0.62 - 0.3 * saturation(soil.th[0]) * (world.now.rain > 0 || soil.pond > 0 ? 1 : 0.5);
    for (const { post } of bots) post.touch = [];
    follow(this, dt); for (const a of this.list) { a.t += dt; think(this, a, dt, world, grip); }
    // Bodies are solid: they push each other apart, and push on the posts
    for (const a of this.list) {
      const f = a.forward, half = (a.sp.fore.j[4][1] - a.sp.hind.j[4][1]) * 0.55 * a.scale;
      const nearest = (x, z) => { const k = clamp((x - a.x) * f.x + (z - a.z) * f.z, -half, half); return { x: x - a.x - f.x * k, z: z - a.z - f.z * k }; };
      for (const b of this.list) if (b !== a) {
        const n = nearest(b.x, b.z); if (Math.hypot(n.x, n.z) < 0.04) { const s = b.id > a.id ? 0.04 : -0.04, g = b.id > a.id ? f : b.forward; n.x = g.z * s; n.z = -g.x * s; } // exactly in line: one to each side
        const d = Math.hypot(n.x, n.z), over = a.sp.girth + b.sp.girth * 1.3 - d; if (over <= 0) continue;
        const part = a.sp.mass / (a.sp.mass + b.sp.mass) / d, k = over * 9 * dt * part, out = over * Math.min(1, 7 * dt) * part; b.push.x += n.x * k; b.push.z += n.z * k; b.x += n.x * out; b.z += n.z * out;
        if (n.x * f.x + n.z * f.z > 0.3 * d) a.speed = Math.min(a.speed, 0.4 + 6 * Math.max(0, 0.15 - over)); // running into another one stops it
      }
      for (const { post } of bots) if (post.lean < 0.6 && a.distanceTo(post.spot.x, post.spot.z) < 6) {
        const h = Math.min(a.hip * 0.8, 1.2), at = post.place({ x: 0, y: h, z: 0 }), n = nearest(at.x, at.z), d = Math.hypot(n.x, n.z) || 1e-3, over = a.sp.girth * a.scale + 0.06 - d;
        if (over > 0) { // pushes no harder than its feet can grip
          const F = Math.min(20000 * over, grip * a.sp.mass * G * 0.7); post.touch.push({ x: (n.x / d) * F, z: (n.z / d) * F, height: h });
          a.push.x -= (n.x / d) * (F / a.sp.mass) * dt * 2; a.push.z -= (n.z / d) * (F / a.sp.mass) * dt * 2;
        }
      }
    }
    for (const a of this.list) a.step(dt, world, (who, foot) => {
      const inField = outside(foot.x, foot.z) < 0.2, r = Math.sqrt(a.sp.hoof / Math.PI), f = a.forward, wade = clamp(this.crop.is.height - 0.45, 0, 1) * 0.5 * a.sp.girth; // in a tall crop its body breaks plants too (est.)
      if (inField) this.crop.tread(foot.x, foot.z, r + 0.13 + wade, clamp(a.sp.mass / 260, 0.18, 1), f.x, f.z);
      if (inField || foot.sink > 0.006) this.mark({ x: foot.x, z: foot.z, yaw: a.heading, r, depth: foot.sink, round: !!a.sp.trunk });
    });
    this.list = this.list.filter((a) => !((a.state === 'flee' || a.state === 'leave') && (Math.hypot(a.x - a.from.x, a.z - a.from.z) > 42 || Math.hypot(a.x - a.exit.x, a.z - a.exit.z) < 4 || a.t > 40)));
    if (this.picked && (this.picked.state === 'flee' || !this.list.includes(this.picked))) this.picked = null;
  }

  /** One beep of the buzzer of one Fertobot: near animals run, further ones look up, and each alarm scares a little less. */
  hear(world, { spot, wind }) {
    const quiet = backgroundLevel(wind.mean(1.4), world.now.rain);
    for (const a of this.list) {
      if (a.state === 'flee') continue;
      const over = buzzerLevel(a.distanceTo(spot.x, spot.z)) - quiet - a.used;
      if (over > a.sp.startle) { a.fear += 0.45; a.alarm = spot; if (a.fear > 0.8) { this.leave(a, 'flee', spot); a.used += 3; } else lookUp(this, a, 1.5, spot); } else if (over > a.sp.startle - 9) { lookUp(this, a, 1.2, spot); a.used += 0.15; }
    }
  }
}
