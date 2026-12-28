// The body of an animal that walks into the field and eats it. Size sets almost everything: stride and step timing come from the
// Froude number (Alexander and Jayes 1983), appetite from body mass (Shipley et al. 1994), sinking from hoof
// pressure on the soil, and pace from the grip of the ground. Feet that are down stay where they were put. What it
// decides to do is in behaviour.js.
import { SPECIES } from '../animals/species.js';
import { GUARD } from '../config.js';
import { G } from './air.js';
import { groundHeight, outside } from './land.js';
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
  /** `spots`: where Fertobots stand. */
  constructor(key, x, z, heading, rnd, spots) {
    const sp = SPECIES[key]; this.spots = spots; this.key = key; this.sp = sp; this.id = nextId++; this.rnd = rnd;
    this.scale = 0.94 + rnd() * 0.1; this.hip = sp.hip * this.scale;
    this.state = 'enter'; this.t = 0; this.plant = -1; this.eatenKg = 0; this.pull = 0; this.carry = 0;
    this.headUp = 1; this.bite = rnd(); this.fear = 0; this.used = 0;
    this.phase = rnd(); this.offsets = [...GAITS.walk]; this.feed = { x, y: 0.5, z }; this.jitter = [0, 0];
    this.feet = LEGS.map(([end, side]) => ({ end, side })); this.stand(x, z, heading);
  }
  /** Stand still at a place, on all four feet. */
  stand(x, z, heading) {
    this.x = x; this.z = z; this.heading = heading; this.speed = this.turn = this.sink = 0; this.push = { x: 0, z: 0 };
    this.feet.forEach((f, i) => { const p = this.neutral(i); Object.assign(f, { x: p.x, z: p.z, y: groundHeight(p.x, p.z, this.spots), down: true, s: 0, fx: p.x, fz: p.z, fy: 0, lift: 0 }); });
  }
  get forward() { return { x: Math.sin(this.heading), z: Math.cos(this.heading) }; }
  /** Point in the body's own axes (side to the left, ahead) to world. */
  world(side, ahead) { const s = Math.sin(this.heading), c = Math.cos(this.heading); return { x: this.x + side * c + ahead * s, z: this.z - side * s + ahead * c }; }
  neutral(i) { const [end, side] = LEGS[i], l = this.sp[end]; return this.world(side * l.x * this.scale, l.j[4][1] * this.scale); }
  get reach() { return this.sp.reach * this.scale; }
  distanceTo(x, z) { return Math.hypot(this.x - x, this.z - z); }
  /** Where the nearest Fertobot stands, and how far that is. */
  get near() { let best = this.spots[0], d = this.distanceTo(best.x, best.z); for (let i = 1; i < this.spots.length; i++) { const s = this.spots[i], q = this.distanceTo(s.x, s.z); if (q < d) { d = q; best = s; } } return best; }
  get distance() { const s = this.near; return this.distanceTo(s.x, s.z); }
  /** On its way to the place you chose for it. */
  get going() { return Boolean(this.home) && (this.state === 'sent' || this.state === 'enter'); }
  /** Which way it lies from a spot, as a heading. */
  bearing(spot) { return Math.atan2(this.x - spot.x, this.z - spot.z); }
  get gait() { return this.sp.trunk || froude(this.speed, this.hip) < 0.45 ? 'walk' : froude(this.speed, this.hip) < 2.2 ? 'trot' : 'gallop'; }

  /** How much of it moves while it stands: its head and legs as it eats, digs or scratches, or only its head as it looks round. */
  get stir() { return ['eat', 'root', 'groom'].includes(this.state) && !(this.lookFor > 0) ? 0.3 : this.headUp > 0.02 && this.headUp < 0.98 ? 0.25 : 0.06; }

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
          foot.y = groundHeight(foot.x, foot.z, this.spots) - foot.sink; onStep?.(this, foot);
        }
        continue;
      }
      if (foot.down) { foot.down = false; foot.fx = foot.x; foot.fz = foot.z; foot.fy = foot.y; }
      const s = (p - duty) / (1 - duty), left = (1 - p) / Math.max(freq, 0.1), n = this.neutral(i); foot.s = s;
      // Land where the hip will be half-way through the coming time on the ground
      const ahead = v * (left + (duty / Math.max(freq, 0.1)) * 0.5), lx = n.x + f.x * ahead + this.turn * left * (n.z - this.z), lz = n.z + f.z * ahead - this.turn * left * (n.x - this.x);
      const e = s * s * (3 - 2 * s); foot.x = foot.fx + (lx - foot.fx) * e; foot.z = foot.fz + (lz - foot.fz) * e;
      const ground = groundHeight(foot.x, foot.z, this.spots), high = h * (0.07 + 0.1 * clamp(froude(v, h), 0, 1)) + 0.05;
      foot.lift = Math.sin(Math.PI * Math.min(1, s * 1.05)); foot.y = Math.max(foot.fy + (ground - foot.fy) * e, ground - 0.02) + high * foot.lift;
    }
  }
}
