// Ties the models together. Sun, soil water and battery follow the simulated clock;
// wind, sway, falling drops and animals always run in real time.
import { SITE } from '../config.js';
import { airDensity, betaFromRain, betaFromVisibility, satVapour } from './air.js';
import { LUMENS_PER_WATT, irradiance, moonPosition, moonlight, sunPosition, sunTime } from './sun.js';
import { Wind } from './wind.js';
import { APART, FIELD, MAIZE, standAt, standNext } from './land.js';
import { Soil, et0, thirst } from './soil.js';
import { Crop } from './crop.js';
import { Herd } from './herd.js';
import { Fertobot } from './fertobot.js';

export const BOTS_MAX = 12;

export const PRESETS = {
  sun: { cloud: 0.15, rain: 0, visibility: 25000, wind: 3, windFrom: 250 },
  rain: { cloud: 1, rain: 25, visibility: 12000, wind: 9, windFrom: 225 },
  fog: { cloud: 0.3, rain: 0, visibility: 60, wind: 0.8, windFrom: 60 },
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Value for a day of the year from twelve mid-month values. */
export function seasonal(monthly, day) {
  const m = (((day - 15.5) / 365) * 12 + 12) % 12, i = Math.floor(m);
  return monthly[i] + (monthly[(i + 1) % 12] - monthly[i]) * (m - i);
}

/** Where the air is in its daily swing, -1 to 1: coldest at sunrise, about 6, and warmest at 15. It cools fast in the evening and slowly before dawn (est.). */
export function warmth(hour) { const t = (hour + 9) % 24; return t < 15 ? Math.cos(Math.PI * (t / 15) ** 0.7) : -Math.cos((Math.PI * (t - 15)) / 9); }

export class World {
  constructor({ rnd = Math.random, year = 2026, dayOfYear = 172, hour = 10 } = {}) {
    this.target = { ...PRESETS.sun };   // what the controls ask for
    this.now = { ...PRESETS.sun };      // what the weather has eased to
    this.year = year; this.day = dayOfYear; this.hour = hour; this.timeScale = 60; this.cameraOn = false;
    this.spots = [standAt(0, 0)];       // where each Fertobot stands and which way it looks; the parts below share this list
    this.rnd = rnd; this.crop = new Crop(this.spots); this.wind = new Wind(this.crop.is.height, rnd, MAIZE, this.spots); this.soil = new Soil(); this.herd = new Herd(this.crop, rnd, this.spots);
    this.bots = [new Fertobot(this.spots[0], this.wind, rnd)]; this.chosen = 0;
    this.step(0);
  }
  /** The Fertobot you have chosen: the readings, the settings and the fixed views are about this one. */
  get bot() { return this.bots[this.chosen]; }
  get spot() { return this.bot.spot; }
  get post() { return this.bot.post; }
  get guard() { return this.bot.guard; }

  /** How many Fertobots stand in the field. A new one goes to the place farthest from the others, set up like the chosen one; the newest goes first. */
  setCount(n) {
    n = clamp(Math.round(n), 1, BOTS_MAX); const { bots, spots } = this; if (n === bots.length) return;
    bots.length = spots.length = Math.min(n, bots.length);
    while (bots.length < n) {
      const at = standNext(spots), spot = this.#free(at.x, at.z), b = new Fertobot(spot, this.wind, this.rnd), like = this.bots[Math.min(this.chosen, bots.length - 1)];
      b.post.depth = like.post.depth; b.post.tiltDeg = like.post.tiltDeg; b.guard.alarm = like.guard.alarm; b.camera.copy(like.camera); spots.push(spot); bots.push(b);
    }
    this.chosen = Math.min(this.chosen, n - 1); this.#moved();
  }
  /** Plant the field anew with plants of another size: one of CROPS in config.js. */
  grow(size) { this.crop.grow(size); this.wind.over(this.crop.is.height); this.wind.moved(); for (const a of this.herd.list) a.carry = 0; this.regrow(); }
  /** Every plant is whole again, but a Fertobot that lies on the ground flattens those under it anew. */
  regrow() { this.crop.regrow(); for (const b of this.bots) b.crushed = false; }
  /** Dig the chosen Fertobot in at another spot, as near to (x, z) as it can stand. */
  place(x, z) { this.bot.moveTo(this.#free(x, z, this.spot)); this.#moved(); }
  /** The spot nearest to (x, z). If an animal or another Fertobot is there, it is further along the row. */
  #free(x, z, own = null) {
    const free = (s) => this.herd.list.every((a) => a.distanceTo(s.x, s.z) > a.reach + 0.5) && this.spots.every((p) => p === own || Math.hypot(p.x - s.x, p.z - s.z) >= APART), at = standAt(x, z); if (free(at)) return at;
    for (let k = 1; k < 2 * FIELD.size; k++) for (const side of [1, -1]) { const s = standAt(at.x, at.z + side * k * 0.5); if (free(s)) return s; }
    return at;
  }
  #moved() { this.wind.moved(); this.crop.settle(this.spots); this.herd.moved(); }

  step(dt) {
    const n = this.now, t = this.target, k = 1 - Math.exp(-dt / 1.2);
    for (const key of ['cloud', 'rain', 'wind']) n[key] += (t[key] - n[key]) * k;
    if (t.rain === 0 && n.rain < 0.05) n.rain = 0;
    n.visibility = Math.exp(Math.log(n.visibility) + Math.log(t.visibility / n.visibility) * k);
    n.windFrom = (n.windFrom + (((t.windFrom - n.windFrom + 540) % 360) - 180) * k + 360) % 360;

    const sim = dt * this.timeScale;
    this.hour += sim / 3600;
    while (this.hour >= 24) { this.hour -= 24; if (++this.day > 365) { this.day = 1; this.year++; } }

    // Air: season, time of day and cloud set the temperature. Fog forms when air has cooled to its dew point.
    const foggy = clamp(Math.log(1000 / n.visibility) / 1.5, 0, 1), wet = clamp(n.rain / 5, 0, 1), dew = seasonal(SITE.dewC, this.day);
    const fair = seasonal(SITE.meanC, this.day) + seasonal(SITE.swingC, this.day) * (1 - 0.6 * n.cloud) * warmth(this.hour);
    const rainy = Math.max(Math.min(fair, dew), fair - 3.5 * wet);
    this.temp = rainy + (Math.min(rainy, dew + 1.5) - rainy) * foggy;
    this.humidity = Math.max(Math.min(1, satVapour(dew) / satVapour(this.temp)), 0.93 * wet, foggy);
    this.rho = airDensity(this.temp, this.humidity, 101325 * Math.exp(-SITE.altitudeM / 8400));
    this.fogBeta = Math.max(0, betaFromVisibility(n.visibility) - betaFromVisibility(25000)) * foggy; // haze is spread through the sky already
    this.beta = betaFromVisibility(n.visibility) + betaFromRain(n.rain);

    // Light
    const solar = sunTime(this.hour, this.day, SITE.longitudeDeg, SITE.clockDeg); this.sun = sunPosition(SITE.latitudeDeg, this.day, solar);
    const weather = { cloud: n.cloud, rain: n.rain, fogBeta: this.fogBeta }; this.light = irradiance(this.sun, weather);
    this.moon = moonPosition(SITE.latitudeDeg, SITE.longitudeDeg, this.year, this.day, solar); this.moon.light = moonlight(this.moon, weather);
    this.lux = (this.light.ghi + this.moon.light.ghi) * LUMENS_PER_WATT + 0.002 * (1 - 0.7 * n.cloud); // plus stars

    // Wind, animals and Fertobots, in real time
    this.wind.set(n.wind, n.windFrom); this.wind.step(dt); this.gust = this.wind.gust();
    this.herd.step(dt, this); for (const b of this.bots) b.step(dt, sim, this);

    // Soil water: sunlight in, less heat radiated back to the sky (FAO-56; cloud holds it in)
    const e = (this.humidity * satVapour(this.temp)) / 1000, sky = 5.67e-8 * (this.temp + 273.15) ** 4 * (0.34 - 0.14 * Math.sqrt(e)) * (1 - 0.8 * n.cloud);
    this.et = et0(this.light.ghi * (1 - SITE.albedo) - sky, this.temp, this.humidity, this.wind.drying);
    if (sim > 0) this.soil.step(sim, n.rain / 3.6e6, this.et, thirst(this.crop.is));
  }
  /** Share of an object's contrast left after d metres of this air. */
  contrastAt(d) { return Math.exp(-this.beta * d); }
}
