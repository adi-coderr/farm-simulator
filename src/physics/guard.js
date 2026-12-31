// What the electronics do when something moves: the steps and timings of esp32_wifi_cam.ino, with a physical
// model of what the motion sensor can feel and what the camera can see.
import { CAMERAS, GUARD as K } from '../config.js';
import './cameras.js'; // works out how wide each camera sees

export const EYE = 1.29; // height of the camera's lens; the motion sensor sits beside it
const bell = (r) => (r() + r() + r() - 1.5) * 2; // random, mean 0, standard deviation 1
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Heat signal at the motion sensor: temperature difference x size / distance^2, faded by fog and rain. */
export function heatSignal(a, d, temp, sunlight, beta) {
  const surface = temp + (35 - temp) * a.sp.coat + 0.008 * sunlight; // sun warms the coat, leaves stay near air temperature
  return (Math.abs(surface - temp) * a.sp.side * Math.exp(-beta * d)) / Math.max(d, 0.5) ** 2;
}
const THRESHOLD = (8 * 0.6) / K.pirRange ** 2; // a walking person, 8 C warmer than the background, at the rated range
/** Share of an animal's height that the camera of a Fertobot at `spot` sees past the leaves, and share of its warm body that the motion sensor feels: leaves stop body heat as they stop light. */
export const visible = (crop, spot, a) => crop.shows(spot, EYE, a.x, a.z, 0, a.sp.height * a.scale);
const warmth = (crop, spot, a) => crop.shows(spot, EYE, a.x, a.z, 0.35 * a.sp.height * a.scale, a.sp.height * a.scale);

/** How sure the AI is of an animal, on average: more pixels (`detail` per radian), contrast and light help; the crop hides
 *  part of it (seen = share that shows), and the edge of the picture may cut it off (part = share of it in the picture). */
export function confidence(a, d, contrast, light, detail, part = 1, seen = 1) {
  const pixels = (a.sp.height * a.scale * seen * detail) / d, framed = clamp(part / 0.2, 0, 1) * (0.6 + 0.4 * part);
  return 0.95 * (1 - Math.exp(-pixels / 42)) * (0.55 + 0.45 * seen) * a.sp.known * framed * clamp((contrast - 0.04) / 0.3, 0, 1) * light;
}

/** How far a Fertobot at `spot` guards its crop against one kind of animal, in metres, on a clear and mild day: `felt` by the motion sensor, and `known` to the AI too. */
export function reach(crop, spot, sp, camera) {
  const upTo = (ok) => { let d = 0.5; for (let q = 0.6; q < K.pirRange + 0.01 && ok({ sp, scale: 1, x: spot.x + Math.sin(spot.yaw) * q, z: spot.z + Math.cos(spot.yaw) * q }, q); q += 0.1) d = q; return d; };
  const felt = upTo((a, d) => heatSignal(a, d, 25, 500, 0) * warmth(crop, spot, a) > THRESHOLD); return { felt, known: Math.min(felt, upTo((a, d) => confidence(a, d, 1, 1, camera.detail, 1, visible(crop, spot, a)) >= K.minConfidence)) };
}

/** Share of an animal's length, tail to nose, that is inside the picture taken at `spot` by a camera that sees this wide. */
export function inPicture(a, spot, across = CAMERAS.ov2640.across) {
  const tail = a.sp.tail[0][1] * a.scale, nose = a.sp.muzzle[1] * a.scale; let n = 0;
  for (let i = 0; i < 9; i++) { const p = a.world(0, tail + ((nose - tail) * i) / 8); if (Math.abs(wrap(Math.atan2(p.x - spot.x, p.z - spot.z) - spot.yaw)) < across / 2) n++; }
  return n / 9;
}

export class Guard {
  constructor(rnd = Math.random) { this.rnd = rnd; this.alarm = false; this.state = 'asleep'; this.t = 0; this.hold = -1; this.next = 0; this.photos = 0; this.seen = []; this.recent = []; this.log = []; this.quiet = 0; this.ringEnd = -1; this.beeps = false; this.motion = false; this.beside = false; this.views = new WeakMap(); }
  get ringing() { return this.t < this.ringEnd; }
  get cameraOn() { return this.state === 'settling' || this.state === 'watching'; }
  get awake() { return this.state !== 'asleep' && this.state !== 'off'; }
  /** Switched on again somewhere else: asleep, with nothing seen yet. */
  restart() { this.state = 'asleep'; this.hold = this.ringEnd = -1; this.quiet = 0; this.seen = []; this.recent = []; this.motion = this.beeps = this.beside = false; }
  #say(text) { this.log.push(text); if (this.log.length > 40) this.log.shift(); }

  /** `bot`: the Fertobot it is in. */
  step(dt, world, bot) {
    this.t += dt; const t = this.t, { herd, light, temp, beta } = world, { spot } = bot;
    if (!bot.on) { this.state = 'off'; this.motion = false; this.beeps = false; this.seen = []; return; }
    if (this.state === 'off') this.state = 'asleep';

    const upright = bot.post.lean < 0.35; // a fallen sensor faces the ground
    this.motion = false;
    if (upright) for (const a of herd.list) {
      const d = a.distanceTo(spot.x, spot.z), off = Math.abs(wrap(a.bearing(spot) - spot.yaw)); if (d > 1.5 * K.pirRange || off > (K.pirAngleDeg * Math.PI) / 360) continue;
      const moving = Math.min(1, a.speed / 0.4 + a.stir); // a still animal is invisible to it
      if (heatSignal(a, d, temp, light.ghi, beta) * moving * warmth(world.crop, spot, a) > THRESHOLD) this.motion = true;
    }
    if (this.motion) this.hold = t + K.motionHoldS;

    const ready = !bot.camera.is.always && (world.cameraOn || bot.camera.viewed); // the board is awake and its camera runs
    if (this.state === 'asleep' && this.motion) {
      this.state = 'waking'; this.until = t + (ready ? 0 : K.wakeS); this.since = t; this.checked = this.hits = this.rings = this.streak = 0; this.recent = []; this.#say('Woken up by the motion sensor');
    } else if (this.state === 'waking' && t >= this.until) { this.state = 'settling'; this.until = t + (ready || bot.camera.is.always ? 0 : K.settleS); this.#say('Motion woke the board: checking for animals');
    } else if (this.state === 'settling' && t >= this.until && !bot.camera.starting) { this.state = 'watching'; this.next = t; }
    if (this.state === 'watching') {
      if (t >= this.next) { this.next = t + K.photoEveryS; this.#photo(world, bot); }
      if (t > this.hold && !this.ringing) { this.#say(`Motion ended after ${Math.round(t - this.since)} s: ${this.checked} photos checked, animal in ${this.hits}, alarm rang ${this.rings} time${this.rings === 1 ? '' : 's'}`); this.state = 'asleep'; this.seen = []; }
    }
    const was = this.beeps; this.beeps = this.ringing && (t - this.ringStart) % (K.beepOnS + K.beepOffS) < K.beepOnS;
    if (this.beeps && !was) { this.beepAt = t; herd.hear(world, bot); }
  }

  #photo(world, { spot, post, camera }) {
    this.photos++; this.checked++; this.beside = false; // beside: an animal is close, but outside the picture
    const now = [], t = this.t;
    for (const a of world.herd.list) {
      const d = a.distanceTo(spot.x, spot.z), part = inPicture(a, spot, camera.is.across); if (d > 40 || post.lean > 0.35) continue; if (!part) { this.beside ||= d < K.pirRange; continue; } const off = Math.min(Math.abs(wrap(a.bearing(spot) - spot.yaw)), camera.is.across / 2); // its lamp is weaker beside the middle
      // The answer differs from animal to animal, slowly with how it stands, and again in every photo
      let q = this.views.get(a); if (!q) this.views.set(a, (q = { look: bell(this.rnd), sure: 0 })); q.look = 0.975 * q.look + 0.22 * bell(this.rnd);
      const mean = confidence(a, d, camera.contrast(d, world.beta, world.lux, off), camera.seeing(world.lux, d, world.beta, off), camera.detail, part, visible(world.crop, spot, a)), c = clamp(mean + a.sp.swing * Math.min(1, mean / 0.35) * (q.look + bell(this.rnd)), 0, 0.97);
      if (c >= 0.25) { q.sure = q.sure ? q.sure + (c - q.sure) * 0.15 : c; now.push({ id: a.id, name: a.sp.seenAs, sure: c, steady: q.sure, t }); }
    }
    now.sort((a, b) => b.sure - a.sure); const best = now[0], hit = Boolean(best && best.sure >= K.minConfidence);
    this.seen = [...now, ...this.seen.filter((s) => t - s.t < 0.6 && !now.some((q) => q.id === s.id))]; // one missed photo does not make it vanish
    this.recent.push(hit); if (this.recent.length > 20) this.recent.shift(); // the last 5 seconds
    this.streak = hit ? this.streak + 1 : 0; if (hit) this.hits++;
    if (hit && this.streak === 1) this.#say(`Animal check: ${best.name} ${Math.round(best.sure * 100)}%`);
    if (this.streak >= K.photosToRing && this.t > this.quiet && !this.ringing && this.alarm) {
      this.ringStart = this.t; this.ringEnd = this.t + K.ringS; this.quiet = this.ringEnd + K.pauseS; this.rings++;
      this.#say(`ANIMAL DETECTED: ${best.name} ${Math.round(best.sure * 100)}%: buzzer ON for ${K.ringS} s`);
    }
  }
}
