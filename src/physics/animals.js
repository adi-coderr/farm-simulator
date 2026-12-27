// Animals that walk into the field and eat it. Size sets almost everything: stride and step timing come from the
// Froude number (Alexander and Jayes 1983), appetite from body mass (Shipley et al. 1994), sinking from hoof
// pressure on the soil, and pace from the grip of the ground. Feet that are down stay where they were put.
import { SPECIES } from '../animals/species.js';
import { GUARD } from '../config.js';
import { G } from './air.js';
import { PLANT_KG } from './crop.js';
import { FIELD, edgeAt, groundHeight, nearestEdge, outside } from './land.js';
import { saturation, strength } from './soil.js';

const TAU = 2 * Math.PI, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = (a) => a - TAU * Math.round(a / TAU);
export const LEGS = [['hind', 1], ['fore', 1], ['hind', -1], ['fore', -1]]; // left hind, left fore, right hind, right fore
const GAITS = { walk: [0, 0.25, 0.5, 0.75], trot: [0, 0.5, 0.5, 1], gallop: [0, 0.42, 0.12, 0.54] };

export const froude = (v, hip) => (v * v) / (G * hip);
/** Length of one full stride in metres. */
export const strideLength = (v, hip) => 2.3 * hip * Math.pow(Math.max(froude(v, hip), 1e-4), 0.3);
/** Share of the stride that each foot spends on the ground. */
export const dutyFactor = (v, hip) => clamp(0.52 * Math.pow(Math.max(froude(v, hip), 1e-4), -0.14), 0.3, 0.8);
export const walkSpeed = (hip, fr = 0.13) => Math.sqrt(fr * G * hip);
/** Fresh leaves eaten, kg per second: 0.63 M^0.71 grams of dry food a minute, leaves being 18 percent dry matter. */
export const intakeRate = (mass) => (0.63 * Math.pow(mass, 0.71)) / 0.18 / 1000 / 60;
/** How deep a foot sinks, metres: pressure over what the soil can bear (Bekker, linear). */
export const sinkDepth = (sp, su) => clamp((0.018 * (sp.mass * G * 0.5)) / sp.hoof / (6.2 * su), 0, 0.12);

/** Buzzer loudness at d metres, and what else there is to hear, in dB. */
export const buzzerLevel = (d) => GUARD.buzzerDb - 20 * Math.log10(Math.max(d, 0.1) / 0.1) - 0.02 * d;
export function backgroundLevel(wind, rain) {
  const p = (db) => Math.pow(10, db / 10);
  return 10 * Math.log10(p(33) + p(30 + 25 * Math.log10(Math.max(wind, 1))) + (rain > 0.1 ? p(42 + 11 * Math.log10(Math.max(rain, 0.5))) : 0));
}

let nextId = 1;

export class Animal {
  /** `home`: where the Fertobot stands. */
  constructor(key, x, z, heading, rnd, home) {
    const sp = SPECIES[key]; this.home = home; this.key = key; this.sp = sp; this.id = nextId++; this.rnd = rnd;
    this.x = x; this.z = z; this.heading = heading; this.speed = 0; this.turn = 0; this.push = { x: 0, z: 0 };
    this.scale = 0.94 + rnd() * 0.1; this.hip = sp.hip * this.scale;
    this.state = 'enter'; this.t = 0; this.plant = -1; this.eatenKg = 0; this.pull = 0; this.carry = 0;
    this.headUp = 1; this.bite = rnd(); this.nextLook = 9 + rnd() * 14; this.lookFor = 0; this.fear = 0; this.used = 0; this.sink = 0;
    this.phase = rnd(); this.offsets = [...GAITS.walk]; this.feed = { x, y: 0.5, z }; this.jitter = [0, 0];
    this.feet = LEGS.map(([end, side], i) => { const p = this.neutral(i); return { end, side, x: p.x, z: p.z, y: groundHeight(p.x, p.z, home), down: true, s: 0, fx: p.x, fz: p.z, fy: 0, lift: 0 }; });
  }
  get forward() { return { x: Math.sin(this.heading), z: Math.cos(this.heading) }; }
  /** Point in the body's own axes (side to the left, ahead) to world. */
  world(side, ahead) { const s = Math.sin(this.heading), c = Math.cos(this.heading); return { x: this.x + side * c + ahead * s, z: this.z - side * s + ahead * c }; }
  neutral(i) { const [end, side] = LEGS[i], l = this.sp[end]; return this.world(side * l.x * this.scale, l.j[4][1] * this.scale); }
  get reach() { return this.sp.reach * this.scale; }
  distanceTo(x, z) { return Math.hypot(this.x - x, this.z - z); }
  /** How far it is from the Fertobot, and which way it lies from there, as a heading. */
  get distance() { return this.distanceTo(this.home.x, this.home.z); }
  get bearing() { return Math.atan2(this.x - this.home.x, this.z - this.home.z); }
  get gait() { return this.sp.trunk || froude(this.speed, this.hip) < 0.45 ? 'walk' : froude(this.speed, this.hip) < 2.2 ? 'trot' : 'gallop'; }

  /** Move toward a wanted speed and heading, within the grip of the ground. */
  drive(dt, wantSpeed, wantHeading, grip) {
    const limit = grip * G, slow = 1 - 2.5 * this.sink;
    const dv = clamp((wantSpeed * slow - this.speed) / 0.35, -0.8 * limit, 0.5 * limit) * dt;
    this.speed = Math.max(0, this.speed + dv);
    const most = Math.min(this.sp.trunk ? 0.7 : 2.4, limit / Math.max(this.speed, 0.5)); // cornering needs grip too
    const want = clamp(wrap(wantHeading - this.heading) * 2.6, -most, most);
    this.turn += clamp(want - this.turn, -6 * dt, 6 * dt); this.heading = wrap(this.heading + this.turn * dt);
    const f = this.forward;
    this.x += (f.x * this.speed + this.push.x) * dt; this.z += (f.z * this.speed + this.push.z) * dt;
    this.push.x *= Math.exp(-dt * 5); this.push.z *= Math.exp(-dt * 5);
  }

  step(dt, world, onStep) {
    const v = this.speed, h = this.hip, standing = v < 0.06;
    const target = GAITS[this.gait]; for (let i = 0; i < 4; i++) this.offsets[i] += clamp(target[i] - this.offsets[i], -dt * 0.9, dt * 0.9);
    let astray = 0; for (let i = 0; i < 4; i++) { const n = this.neutral(i), f = this.feet[i]; astray = Math.max(astray, Math.hypot(n.x - f.x, n.z - f.z)); }
    const stepping = !standing || astray > 0.16 * h || this.feet.some((f) => !f.down);
    const freq = stepping ? Math.max(v / strideLength(v, h), 0.55 / Math.sqrt(h)) : 0, duty = standing ? 0.78 : dutyFactor(v, h);
    this.phase = (this.phase + freq * dt) % 1; this.freq = freq; this.duty = duty;
    const f = this.forward;
    for (let i = 0; i < 4; i++) {
      const foot = this.feet[i], p = (((this.phase - this.offsets[i]) % 1) + 1) % 1;
      if (p < duty || !stepping) {
        if (!foot.down) { // lands: stays put until it lifts again
          foot.down = true; foot.lift = 0; const inField = outside(foot.x, foot.z) < 0;
          const su = strength(world.soil.th[0]) * (inField ? 1 : 4); foot.sink = sinkDepth(this.sp, su); this.sink += (foot.sink - this.sink) * 0.5;
          foot.y = groundHeight(foot.x, foot.z, this.home) - foot.sink; onStep?.(this, foot);
        }
        continue;
      }
      if (foot.down) { foot.down = false; foot.fx = foot.x; foot.fz = foot.z; foot.fy = foot.y; }
      const s = (p - duty) / (1 - duty), left = (1 - p) / Math.max(freq, 0.1), n = this.neutral(i); foot.s = s;
      // Land where the hip will be half-way through the coming time on the ground
      const ahead = v * (left + (duty / Math.max(freq, 0.1)) * 0.5), lx = n.x + f.x * ahead + this.turn * left * (n.z - this.z), lz = n.z + f.z * ahead - this.turn * left * (n.x - this.x);
      const e = s * s * (3 - 2 * s); foot.x = foot.fx + (lx - foot.fx) * e; foot.z = foot.fz + (lz - foot.fz) * e;
      const ground = groundHeight(foot.x, foot.z, this.home), high = h * (0.07 + 0.1 * clamp(froude(v, h), 0, 1)) + 0.05;
      foot.lift = Math.sin(Math.PI * Math.min(1, s * 1.05)); foot.y = Math.max(foot.fy + (ground - foot.fy) * e, ground - 0.02) + high * foot.lift;
    }
  }
}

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
    const p = at(), a = new Animal(key, p.x, p.z, Math.atan2(way.x, way.z), r, spot); a.zone = goal; a.way = way; a.into = into; this.list.push(a); return a;
  }
  sendAway() { for (const a of this.list) if (a.state !== 'flee') this.#leave(a, 'leave'); }
  #leave(a, how) {
    const d = Math.max(a.distance, 0.5), e = { x: (a.x - a.home.x) / d, z: (a.z - a.home.z) / d }; // away from the Fertobot, over the nearest edge that does not lead past it
    const edges = [0, 1, 2, 3].map((side) => { const g = edgeAt(side * FIELD.size + 1), o = { x: -g.into.x, z: -g.into.z }, off = Math.max(0, (g.x - a.x) * o.x + (g.z - a.z) * o.z), past = Math.max(0, -(e.x * o.x + e.z * o.z)); return { o, g, off, cost: off + (d < 9 ? 5 * past : 0) }; });
    const { o, g, off } = edges.reduce((p, q) => (q.cost < p.cost ? q : p)), turn = Math.sign(e.x * g.round.x + e.z * g.round.z) || 1, side = turn * (8 + 30 * Math.abs(e.x * g.round.x + e.z * g.round.z));
    a.state = how; a.t = 0; a.plant = -1; a.headUp = 1; a.from = { x: a.x, z: a.z }; a.exit = { x: a.x + o.x * (off + 23) + g.round.x * side, z: a.z + o.z * (off + 23) + g.round.z * side };
    if (how === 'flee' && d < 5) a.exit = { x: a.x + e.x * 45, z: a.z + e.z * 45 };
  }
  /** A plant worth walking to: near, in reach, inside the zone, not claimed by another animal. */
  #choose(a) {
    const c = this.crop, { spot } = this, claimed = new Set(this.list.filter((b) => b !== a).map((b) => b.plant)), f = a.forward;
    return c.pick((i) => {
      if (c.eaten[i] > 0.7 || c.flat[i] > 0.75 || claimed.has(i)) return Infinity;
      const dx = c.x[i] - a.x, dz = c.z[i] - a.z, d = Math.hypot(dx, dz), post = Math.hypot(c.x[i] - spot.x, c.z[i] - spot.z);
      if (post < a.sp.girth + 1.1) return Infinity;
      const angle = Math.abs(wrap(Math.atan2(dx, dz) - a.heading)), zone = Math.hypot(c.x[i] - a.zone.x, c.z[i] - a.zone.z);
      let crowd = 0; for (const b of this.list) if (b !== a) crowd += Math.max(0, 1 + a.sp.girth * 3 - Math.hypot(c.x[i] - b.x, c.z[i] - b.z));
      return Math.abs(d - a.reach) + angle * 0.7 + (d < a.reach * 0.6 ? 2 : 0) + Math.max(0, zone - 1.3) * 1.5 + crowd * 2 + (a.state === 'enter' ? zone * 3 : 0);
    });
  }

  step(dt, world) {
    const { post, soil, wind } = world, grip = 0.62 - 0.3 * saturation(soil.th[0]) * (world.now.rain > 0 || soil.pond > 0 ? 1 : 0.5);
    post.touch = [];
    for (const a of this.list) { a.t += dt; this.#think(a, dt, world, grip); }
    // Bodies are solid: they push each other apart, and push on the post
    for (const a of this.list) {
      const f = a.forward, half = (a.sp.fore.j[4][1] - a.sp.hind.j[4][1]) * 0.55 * a.scale;
      const nearest = (x, z) => { const k = clamp((x - a.x) * f.x + (z - a.z) * f.z, -half, half); return { x: x - a.x - f.x * k, z: z - a.z - f.z * k }; };
      for (const b of this.list) if (b !== a) { const n = nearest(b.x, b.z), d = Math.hypot(n.x, n.z) || 1, over = a.sp.girth + b.sp.girth * 1.3 - d; if (over > 0) { const k = (over * 3 * dt * a.sp.mass) / (a.sp.mass + b.sp.mass) / d; b.push.x += n.x * k * 3; b.push.z += n.z * k * 3; } }
      if (post.lean < 0.6) {
        const h = Math.min(a.hip * 0.8, 1.2), at = post.place({ x: 0, y: h, z: 0 }), n = nearest(at.x, at.z), d = Math.hypot(n.x, n.z) || 1e-3, over = a.sp.girth * a.scale + 0.06 - d;
        if (over > 0) { // pushes no harder than its feet can grip
          const F = Math.min(20000 * over, grip * a.sp.mass * G * 0.7); post.touch.push({ x: (n.x / d) * F, z: (n.z / d) * F, height: h });
          a.push.x -= (n.x / d) * (F / a.sp.mass) * dt * 2; a.push.z -= (n.z / d) * (F / a.sp.mass) * dt * 2;
        }
      }
    }
    for (const a of this.list) a.step(dt, world, (who, foot) => {
      const inField = outside(foot.x, foot.z) < 0.2, r = Math.sqrt(a.sp.hoof / Math.PI), f = a.forward; this.steps++;
      if (inField) this.crop.tread(foot.x, foot.z, r + 0.13, clamp(a.sp.mass / 260, 0.18, 1), f.x, f.z);
      if (inField || foot.sink > 0.006) { this.prints.push({ x: foot.x, z: foot.z, yaw: a.heading, r, depth: foot.sink, round: !!a.sp.trunk }); if (this.prints.length > 700) this.prints.splice(0, 100); }
    });
    this.list = this.list.filter((a) => !((a.state === 'flee' || a.state === 'leave') && (Math.hypot(a.x - a.from.x, a.z - a.from.z) > 42 || Math.hypot(a.x - a.exit.x, a.z - a.exit.z) < 4 || a.t > 40)));
  }

  #think(a, dt, world, grip) {
    const c = this.crop, sp = a.sp; let speed = 0, want = a.heading;
    const toward = (x, z) => Math.atan2(x - a.x, z - a.z);
    if (a.state === 'enter' || a.state === 'walk') {
      if (a.plant < 0 || c.eaten[a.plant] > 0.8) a.plant = this.#choose(a);
      if (a.plant < 0) { this.#leave(a, 'leave'); return; }
      const px = c.x[a.plant], pz = c.z[a.plant], onPath = a.state === 'enter' && outside(a.x, a.z) > 0.2;
      // Walk the path until level with the goal, then turn into the field
      const gap = (a.zone.x - a.x) * a.way.x + (a.zone.z - a.z) * a.way.z, follow = onPath && gap > 1.6;
      want = follow ? Math.atan2(a.way.x, a.way.z) : toward(px, pz);
      const d = Math.hypot(px - a.x, pz - a.z), off = Math.abs(wrap(want - a.heading));
      speed = walkSpeed(a.hip, onPath ? 0.32 : 0.13) * (follow ? 1 : clamp((d - a.reach) / 0.5, 0, 1)) * (off > 1.1 ? 0.35 : 1);
      if (!follow) {
        if (d < a.reach * 0.75 && off < 0.6) speed = 0; // too close: reach from here
        if ((d < a.reach + 0.07 && off < 0.42) || (a.state === 'walk' && a.t > 14)) { a.state = 'eat'; a.t = 0; a.bite = 0; a.jitter = [(a.rnd() - 0.5) * 0.12, (a.rnd() - 0.5) * 0.12]; }
      }
      want += this.#avoid(a, want);
    } else if (a.state === 'eat') {
      this.#eat(a, dt, world);
    } else if (a.state === 'flee' || a.state === 'leave') {
      want = toward(a.exit.x, a.exit.z); want += this.#avoid(a, want);
      speed = a.state === 'flee' ? sp.run * (sp.trunk ? 0.8 : 1) : walkSpeed(a.hip, 0.34);
    }
    // Head comes up now and then to look around; animals listen even while they eat
    a.nextLook -= dt; if (a.nextLook < 0) { a.lookFor = 2 + a.rnd() * 2.5; a.nextLook = 14 + a.rnd() * 18; }
    a.lookFor = Math.max(0, a.lookFor - dt); a.fear = Math.max(0, a.fear - dt * 0.25);
    const up = a.state === 'eat' && a.lookFor <= 0 ? 0 : 1; a.headUp += clamp(up - a.headUp, -dt * 1.6, dt * 2.2);
    a.drive(dt, speed, want, grip);
  }

  /** Steer round the Fertobot and round other animals. */
  #avoid(a, want) {
    let turn = 0; const f = { x: Math.sin(want), z: Math.cos(want) };
    for (const o of [{ x: this.spot.x, z: this.spot.z, r: 0.35 }, ...this.list.filter((b) => b !== a).map((b) => ({ x: b.x, z: b.z, r: b.sp.girth * 1.6 }))]) {
      const dx = o.x - a.x, dz = o.z - a.z, ahead = dx * f.x + dz * f.z, side = dx * f.z - dz * f.x, clear = o.r + a.sp.girth + 0.25;
      if (ahead > -0.3 && ahead < 2.2 + a.speed && Math.abs(side) < clear) turn += (side > 0 ? -1 : 1) * (1 - Math.abs(side) / clear) * 1.1 * clamp(1.6 - ahead / (2.2 + a.speed), 0.2, 1);
    }
    return clamp(turn, -1.3, 1.3);
  }

  #eat(a, dt, world) {
    const c = this.crop, i = a.plant, sp = a.sp, rate = intakeRate(sp.mass * a.scale ** 3);
    if (i < 0) { a.state = 'walk'; a.t = 0; return; }
    const h = c.height(i); a.feed = { x: c.x[i] + a.jitter[0], y: c.y[i] + Math.max(0.06, h * 0.72), z: c.z[i] + a.jitter[1] };
    if (a.headUp > 0.25) return;
    if (sp.trunk) { // wraps its trunk round a whole plant, pulls it up and carries it to its mouth
      const before = a.bite; a.bite += (dt * rate) / (PLANT_KG * c.size[i]);
      if (before < 0.3 && a.bite >= 0.3) { a.eatenKg += c.bite(i, 1); a.carry = c.size[i]; }
      if (before < 0.58 && a.bite >= 0.58) a.carry = 0;
      if (a.bite < 1) return;
    } else {
      a.bite += (dt * sp.bites) / 60;
      if (a.bite < 1) return;
      a.bite -= 1; a.eatenKg += c.bite(i, (rate * 60) / sp.bites);
      if (a.rnd() < 0.3) a.jitter = [(a.rnd() - 0.5) * 0.16, (a.rnd() - 0.5) * 0.16];
      if (c.eaten[i] < 0.86) return;
    }
    // Next plant: turn the neck if it is close enough, otherwise walk
    a.plant = this.#choose(a); a.bite = 0; a.t = 0; a.jitter = [0, 0]; if (a.plant < 0) return this.#leave(a, 'leave');
    const dx = c.x[a.plant] - a.x, dz = c.z[a.plant] - a.z, d = Math.hypot(dx, dz);
    if (!(d > a.reach - 0.2 && d < a.reach + 0.1 && Math.abs(wrap(Math.atan2(dx, dz) - a.heading)) < 0.5)) a.state = 'walk';
  }

  /** One beep of the buzzer: near animals run, further ones look up, and each alarm scares a little less. */
  hear(world) {
    const quiet = backgroundLevel(world.wind.mean(1.4), world.now.rain);
    for (const a of this.list) {
      if (a.state === 'flee') continue;
      const over = buzzerLevel(a.distance) - quiet - a.used;
      if (over > a.sp.startle) { a.fear += 0.45; if (a.fear > 0.8) { this.#leave(a, 'flee'); a.used += 3; } } else if (over > a.sp.startle - 9) { a.lookFor = Math.max(a.lookFor, 1.2); a.used += 0.15; }
    }
  }
}
