// The camera on a Fertobot: what it sees, how it exposes, how noisy its picture is, when night vision comes on, what it
// uses from the battery and how fast its pictures come over Wi-Fi. The numbers of both cameras are in config.js.
import { CAMERAS, GUARD } from '../config.js';
import { HOUSE } from './land.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), THROUGH = 0.85, GREY = 0.2, PALE = 0.4; // light a lens lets through; how much light most things on a farm reflect, and how much infrared: skin, hair and leaves about twice as much
export const WIDEST = Math.PI / 3; // radians off the middle up to which a lens is described
export const FOG_NEAR = 0.3, FOG_BACK = 0.04; // metres from the lens at which a lamp beside it starts to light up the fog; share of light that fog sends back, per steradian (est.)
const IR_LUMENS = 285; // what 1 W of 850 nm light counts for on a sensor without its infrared filter, next to visible light (est.)

/** How far from the middle of the picture something t radians off the way the camera looks lands, in picture widths. */
export function radius({ f, a, b }, t) { const q = Math.min(t, WIDEST), r = f * q * (1 + q * q * (a + b * q * q)); return t > q ? (r * Math.tan(Math.min(t, 1.57))) / Math.tan(q) : r; }
/** The other way round: the angle that belongs to a place in the picture. */
export function angle(lens, r) { let lo = 0, hi = 1.57; for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2; if (radius(lens, t) < r) lo = t; else hi = t; } return lo; }
for (const c of Object.values(CAMERAS)) { const y = 0.5 / c.aspect; c.across = 2 * angle(c.lens, 0.5); c.tall = 2 * angle(c.lens, y); c.corner = 2 * angle(c.lens, Math.hypot(0.5, y)); c.wide = Math.max(...c.sizes.map((s) => s.w)); c.lights.beam = Math.log(0.5) / Math.log(Math.cos((c.lights.half * Math.PI) / 180)); if (!c.always) for (const k of ['first', 'most']) c.lights[k] -= c.lights[k] % 2; } // beam: the power of the cosine that halves the light at that angle. Lights beside a lens come in pairs

/** Electrons a pixel collects in t seconds from a surface that shines with `nits` cd/m2. */
export const electrons = (c, nits, t) => (nits * Math.PI * THROUGH * c.sense * t) / (4 * c.lens.F ** 2);
/** Noise of reading a pixel, in electrons. The converter sits behind the amplifier, so its share shrinks with gain. */
export const reading = (c, gain = c.gain) => Math.hypot(c.read, (c.adc ?? 0) / gain);
/** Signal to noise of n pixels taken together, with e electrons in each: light itself arrives unevenly, and reading a pixel adds more. Full gain unless you say otherwise. */
export const signalToNoise = (c, e, n = 1, gain = c.gain) => (e * n) / Math.sqrt(n * (e + reading(c, gain) ** 2));
/** Shutter time and gain for a picture of this mean brightness: the longest exposure first, then gain, up to `most`. */
export function expose(c, nits, longest, most = c.gain) { const rate = electrons(c, nits, 1) / c.well, t = clamp(c.aim / rate, c.shortest, longest); return { t, gain: clamp(c.aim / (rate * t), 1, most) }; }
/** What comes back to the lens from a lamp beside it, in cd/m2 for each candela: from something d metres away that reflects this share of it, and from the fog in front of that. */
function comesBack(share, d, beta) { const left = Math.exp(-2 * beta * d), z = Math.max(d, FOG_NEAR); return { thing: (share * left) / Math.PI / z ** 2, fog: beta * FOG_BACK * Math.max(0, Math.exp(-2 * beta * FOG_NEAR) / FOG_NEAR - left / z) }; }

/** Wi-Fi from the farmhouse at a spot: distance, signal, and what gets through for a camera that manages `best` Mbit/s close by (est.). */
export function wifi(spot, best) {
  const d = Math.hypot(spot.x - HOUSE.x, spot.z - HOUSE.z), dbm = -24 - 27 * Math.log10(Math.max(d, 1)); // plants and the wall take a little more than open air
  return { d, dbm, mbps: best * clamp((dbm + 90) / 30, 0.05, 1) ** 1.5 };
}

/** Insects that fly past close to the lens in a second: more on a warm night, fewer in wind and rain (est.). */
export const insects = (temp, wind, rain) => 0.25 * clamp((temp - 8) / 17, 0, 1) * clamp(1 - wind / 6, 0, 1) * clamp(1 - rain / 4, 0, 1);

/** The camera fitted to one Fertobot. */
export class Camera {
  constructor(kind = 'ov2640') { this.viewed = this.running = false; this.fit(kind); }
  fit(kind) { this.kind = kind; this.is = CAMERAS[kind]; this.size = this.is.first; this.lights = this.is.lights.first; this.lamp = false; this.night = 'auto'; this.infrared = false; this.wait = this.starting = 0; }
  /** Set up like another one. */
  copy(o) { this.fit(o.kind); Object.assign(this, { size: o.size, lights: o.lights, lamp: o.lamp, night: o.night, infrared: o.infrared }); }
  get picture() { return this.is.sizes[this.size]; }
  /** The longest it can expose: one picture's time. */
  get longest() { return this.is.slowest ?? 1 / this.picture.fps; }
  /** Pixels per radian that reach the AI. */
  get detail() { return this.is.lens.f * Math.min(GUARD.aiWidth, this.picture.w); }
  /** Pixels of the sensor behind each pixel of the photo that reaches the AI. */
  get joined() { return this.picture.join * Math.max(1, this.picture.w / GUARD.aiWidth) ** 2; }
  /** An OV2640 with infrared lights has a lens without infrared filter, by day too. The IP camera moves its filter away only at night. */
  get bare() { return this.lights > 0 && !this.is.always; }
  /** The highest gain it may use. */
  get gain() { return (this.lights && this.is.lights.gain) || this.is.gain; }
  /** What it takes from the battery while it runs. */
  get watts() { return this.is.watts + (this.infrared ? this.lights * this.is.lights.watts : 0) + (this.lamp ? this.is.lampW : 0); }
  /** What all its infrared lights together count for, in candela. */
  get glow() { return this.lights * this.is.lights.each * IR_LUMENS; }
  /** The light it gives now: infrared, and its flash light. */
  get candela() { return (this.infrared ? this.glow : 0) + (this.lamp ? this.is.lampCd : 0); }

  /** Starts when it gets power. Night vision comes on in the dark, but not for a passing cloud. */
  step(seconds, lux, power = true) {
    const { nightLux, dayLux, holdS } = this.is.lights; this.starting = power ? Math.max(0, this.starting - seconds) : this.is.bootS; if (!power || !this.lights) { this.infrared = false; this.wait = 0; return; }
    const want = this.night === 'auto' ? lux < (this.infrared ? dayLux : nightLux) : this.night === 'on';
    this.wait = want === this.infrared ? 0 : this.wait + seconds; if (this.wait > holdS || (this.wait > 0 && this.night !== 'auto')) { this.infrared = want; this.wait = 0; }
  }
  /** Strength of its own lamp `off` radians beside the middle, in candela. */
  beam(off = 0) { return this.candela * Math.cos(off) ** (this.infrared ? this.is.lights.beam : 1); }
  /** What it sees of something d metres away and `off` radians beside the middle, in cd/m2: by daylight, by its own lamp, and the lamp's light that fog throws back at it. */
  #parts(lux, d, beta, off) { const lamp = this.beam(off), { thing, fog } = comesBack(this.infrared ? PALE : GREY, d, beta); return { day: (GREY * lux) / Math.PI, own: lamp * thing, fog: lamp * fog }; }
  /** Share of the contrast of something d metres away that is left. By daylight fog hides it bit by bit; the light of its own lamp also comes straight back from the fog. What counts is how much of the light each of them gives. */
  contrast(d, beta, lux = 0, off = 0) { const { day, own, fog } = this.#parts(lux, d, beta, off), left = Math.exp(-beta * d); return own ? (day * left + own) / (day + own + fog) : left; }
  /** How well the AI can make out something d metres away and `off` radians beside the middle in this light, from the noise in the photo it gets and what compression took away from it: 0 to 1. */
  seeing(lux, d, beta = 0, off = 0) {
    const { is, gain } = this, { day, own } = this.#parts(lux, d, beta, off), e = electrons(is, day + own, this.longest), s = 1 / Math.hypot(1 / Math.max(signalToNoise(is, e, this.joined, gain), 1e-9), (is.coarse * is.well) / gain / Math.max(e, 1e-9));
    return clamp(Math.log(s / GUARD.noisy) / Math.log(GUARD.clean / GUARD.noisy), 0, 1) * (this.infrared ? GUARD.greySkill : 1);
  }
  /** How far its infrared lights show an animal clearly in full darkness, `off` radians beside the middle: the distance at which its light is still `times` as strong as the noise, in a picture 640 pixels wide. At 3 times you see no more than outlines. */
  reach(beta = 0, off = 0, times = 10) {
    const { is, gain } = this, lamp = this.glow * Math.cos(off) ** is.lights.beam, good = (d) => { const { thing, fog } = comesBack(PALE, d, beta); return (signalToNoise(is, electrons(is, lamp * thing, this.longest), this.joined, gain) * thing) / (thing + fog) > times; };
    let lo = 0, hi = 200; if (lamp) for (let i = 0; i < 24; i++) { const d = (lo + hi) / 2; if (good(d)) lo = d; else hi = d; } return lo;
  }
}
