// All the animals in the field: where they come in and go out, how they push each other and the Fertobot, and the marks
// they leave. The body of each is in animals.js, and what it decides to do in behaviour.js.
import { SPECIES } from '../animals/species.js';
import { Animal, backgroundLevel, buzzerLevel } from './animals.js';
import { G } from './air.js';
import { elsewhere, follow, lookUp, temper, think } from './behaviour.js';
import { FIELD, edgeAt, nearestEdge, outside } from './land.js';
import { saturation } from './soil.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
export const HERD_MAX = 8, GATE = 4.3, LANE = 1.7; // LANE: metres outside the field, in the middle of the cart path

export class Herd {
  /** `gate`: where animals walk in, in metres clockwise round the field from its north-west corner. `spot`: where the Fertobot stands. */
  constructor(crop, rnd, spot) { this.crop = crop; this.rnd = rnd; this.spot = spot; this.list = []; this.prints = []; this.steps = 0; this.gate = GATE; this.chosen = false; }
  /** You choose where they walk in; until you do, it is the edge nearest to what the Fertobot watches. */
  enterAt(s) { this.gate = s; this.chosen = true; }
  /** The Fertobot stands somewhere else now. */
  moved() {
    const { crop: c, spot } = this, ahead = (GATE + FIELD.x0) * Math.SQRT2; if (!this.chosen) this.gate = nearestEdge(spot.x + Math.sin(spot.yaw) * ahead + 1e-6, spot.z + Math.cos(spot.yaw) * ahead);
    for (const a of this.list) if (a.plant >= 0 && Math.hypot(c.x[a.plant] - spot.x, c.z[a.plant] - spot.z) < a.sp.girth + 1.1) { a.plant = -1; a.carry = 0; } // too close to it now: look for another plant
    for (const a of this.list) if (['roam', 'visit', 'dash'].includes(a.state) || (a.state !== 'enter' && Math.hypot(a.zone.x - spot.x, a.zone.z - spot.z) < a.sp.girth + 1.8)) { a.zone = elsewhere(this, a); if (['visit', 'dash'].includes(a.state)) { a.state = 'roam'; a.t = 0; } }
  }

  get full() { return this.list.length >= HERD_MAX; }
  /** Bring in one animal: along the path to the gate, then into the crop there, clear of the others and of the Fertobot. */
  add(key) {
    if (this.full) return null; const sp = SPECIES[key], r = this.rnd, n = this.list.length, g = edgeAt(this.gate), { round, into } = g, { spot } = this, clear = sp.trunk ? 5 : 3.4, beside = 1 + 1.7 * sp.girth /* room to pass the Fertobot */; let goal, best = -Infinity;
    const inside = (p) => outside(p.x, p.z) < -1.499, along = (p) => (p.x - spot.x) * round.x + (p.z - spot.z) * round.z, deepness = (p) => (p.x - g.x) * into.x + (p.z - g.z) * into.z, keep = (t) => clamp(t, FIELD.x0 + 1.5, FIELD.x0 + FIELD.size - 1.5), atEdge = outside(spot.x, spot.z) > -2;
    for (let i = 0; i < 12; i++) {
      const deep = (sp.trunk ? 4.4 : 3.4) + r() * (1.2 + 0.4 * n), aside = (r() - 0.5) * (0.8 + 1.3 * n); let p = { x: g.x + into.x * deep + round.x * aside, z: g.z + into.z * deep + round.z * aside };
      if (Math.hypot(p.x - spot.x, p.z - spot.z) < clear) { // not on top of the Fertobot: in front of it if it stands at the edge, otherwise further into the field
        const a = spot.yaw + clamp(wrap(Math.atan2(p.x - spot.x, p.z - spot.z) - spot.yaw), -0.6, 0.6), on = deepness(spot) - deepness(p) + Math.sqrt(clear ** 2 - along(p) ** 2);
        p = atEdge ? { x: spot.x + Math.sin(a) * clear, z: spot.z + Math.cos(a) * clear } : { x: p.x + into.x * on, z: p.z + into.z * on };
      }
      p = { x: keep(p.x), z: keep(p.z) }; const off = along(p);
      if (Math.abs(off) < beside && deepness(spot) < deepness(p)) p = (off < 0 ? [-beside, beside] : [beside, -beside]).map((b) => ({ x: p.x + round.x * (b - off), z: p.z + round.z * (b - off) })).find(inside) ?? p; // the Fertobot is in the way: go in on one side of it
      const room = Math.min(...this.list.map((q) => Math.hypot(p.x - q.zone.x, p.z - q.zone.z) - (sp.girth + q.sp.girth) * 2), 9); if (room > best) { best = room; goal = p; }
    }
    // It comes along the path from the side away from the Fertobot, or from the other side where the field ends
    const level = (goal.x - g.x) * round.x + (goal.z - g.z) * round.z, start = { x: g.x + round.x * level - into.x * LANE, z: g.z + round.z * level - into.z * LANE };
    let from = Math.sign(along(start)) || 1; if ((from > 0 ? FIELD.size - g.u : g.u) - level * from < 5) from = -from;
    const way = { x: -round.x * from, z: -round.z * from }; let back = 7; const at = () => ({ x: start.x - way.x * back, z: start.z - way.z * back });
    while (back < 60 && this.list.some((q) => { const p = at(); return Math.hypot(q.x - p.x, q.z - p.z) < 2 * (sp.reach + q.sp.reach); })) back += 1; // queue behind one that is still on the path
    const p = at(), a = new Animal(key, p.x, p.z, Math.atan2(way.x, way.z), r, spot); a.zone = goal; a.way = way; a.into = into; temper(a); this.list.push(a); return a;
  }
  sendAway() { for (const a of this.list) if (a.state !== 'flee') this.leave(a, 'leave'); }
  /** Off the field, for good: walking (`leave`) or running (`flee`). */
  leave(a, how) {
    const d = Math.max(a.distance, 0.5), e = { x: (a.x - a.home.x) / d, z: (a.z - a.home.z) / d }; // away from the Fertobot, over the nearest edge that does not lead past it
    const edges = [0, 1, 2, 3].map((side) => { const g = edgeAt(side * FIELD.size + 1), o = { x: -g.into.x, z: -g.into.z }, off = Math.max(0, (g.x - a.x) * o.x + (g.z - a.z) * o.z), past = Math.max(0, -(e.x * o.x + e.z * o.z)); return { o, g, off, cost: off + (d < 9 ? 5 * past : 0) }; });
    const { o, g, off } = edges.reduce((p, q) => (q.cost < p.cost ? q : p)), turn = Math.sign(e.x * g.round.x + e.z * g.round.z) || 1, side = turn * (8 + 30 * Math.abs(e.x * g.round.x + e.z * g.round.z));
    a.state = how; a.t = 0; a.plant = -1; a.lookFor = 0; a.gaze = null; a.from = { x: a.x, z: a.z }; a.exit = { x: a.x + o.x * (off + 23) + g.round.x * side, z: a.z + o.z * (off + 23) + g.round.z * side };
    if (how === 'flee' && d < 5) a.exit = { x: a.x + e.x * 45, z: a.z + e.z * 45 };
  }
  /** A mark in the soil: a hoofprint, or a pit dug by a snout. */
  mark(print) { this.prints.push(print); this.steps++; if (this.prints.length > 700) this.prints.splice(0, 100); }

  step(dt, world) {
    const { post, soil, wind } = world, grip = 0.62 - 0.3 * saturation(soil.th[0]) * (world.now.rain > 0 || soil.pond > 0 ? 1 : 0.5);
    post.touch = [];
    follow(this, dt); for (const a of this.list) { a.t += dt; think(this, a, dt, world, grip); }
    // Bodies are solid: they push each other apart, and push on the post
    for (const a of this.list) {
      const f = a.forward, half = (a.sp.fore.j[4][1] - a.sp.hind.j[4][1]) * 0.55 * a.scale;
      const nearest = (x, z) => { const k = clamp((x - a.x) * f.x + (z - a.z) * f.z, -half, half); return { x: x - a.x - f.x * k, z: z - a.z - f.z * k }; };
      for (const b of this.list) if (b !== a) {
        const n = nearest(b.x, b.z); if (Math.hypot(n.x, n.z) < 0.04) { const s = b.id > a.id ? 0.04 : -0.04, g = b.id > a.id ? f : b.forward; n.x = g.z * s; n.z = -g.x * s; } // exactly in line: one to each side
        const d = Math.hypot(n.x, n.z), over = a.sp.girth + b.sp.girth * 1.3 - d; if (over <= 0) continue;
        const part = a.sp.mass / (a.sp.mass + b.sp.mass) / d, k = over * 9 * dt * part, out = over * Math.min(1, 7 * dt) * part; b.push.x += n.x * k; b.push.z += n.z * k; b.x += n.x * out; b.z += n.z * out;
        if (n.x * f.x + n.z * f.z > 0.3 * d) a.speed = Math.min(a.speed, 0.4 + 6 * Math.max(0, 0.15 - over)); // running into another one stops it
      }
      if (post.lean < 0.6) {
        const h = Math.min(a.hip * 0.8, 1.2), at = post.place({ x: 0, y: h, z: 0 }), n = nearest(at.x, at.z), d = Math.hypot(n.x, n.z) || 1e-3, over = a.sp.girth * a.scale + 0.06 - d;
        if (over > 0) { // pushes no harder than its feet can grip
          const F = Math.min(20000 * over, grip * a.sp.mass * G * 0.7); post.touch.push({ x: (n.x / d) * F, z: (n.z / d) * F, height: h });
          a.push.x -= (n.x / d) * (F / a.sp.mass) * dt * 2; a.push.z -= (n.z / d) * (F / a.sp.mass) * dt * 2;
        }
      }
    }
    for (const a of this.list) a.step(dt, world, (who, foot) => {
      const inField = outside(foot.x, foot.z) < 0.2, r = Math.sqrt(a.sp.hoof / Math.PI), f = a.forward;
      if (inField) this.crop.tread(foot.x, foot.z, r + 0.13, clamp(a.sp.mass / 260, 0.18, 1), f.x, f.z);
      if (inField || foot.sink > 0.006) this.mark({ x: foot.x, z: foot.z, yaw: a.heading, r, depth: foot.sink, round: !!a.sp.trunk });
    });
    this.list = this.list.filter((a) => !((a.state === 'flee' || a.state === 'leave') && (Math.hypot(a.x - a.from.x, a.z - a.from.z) > 42 || Math.hypot(a.x - a.exit.x, a.z - a.exit.z) < 4 || a.t > 40)));
  }

  /** One beep of the buzzer: near animals run, further ones look up, and each alarm scares a little less. */
  hear(world) {
    const quiet = backgroundLevel(world.wind.mean(1.4), world.now.rain);
    for (const a of this.list) {
      if (a.state === 'flee') continue;
      const over = buzzerLevel(a.distance) - quiet - a.used;
      if (over > a.sp.startle) { a.fear += 0.45; if (a.fear > 0.8) { this.leave(a, 'flee'); a.used += 3; } else lookUp(this, a, 1.5, this.spot); } else if (over > a.sp.startle - 9) { lookUp(this, a, 1.2, this.spot); a.used += 0.15; }
    }
  }
}
