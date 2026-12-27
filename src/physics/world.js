// Ties the models together. Sun, soil water and battery follow the simulated clock;
// wind, sway, falling drops and animals always run in real time.
import { POWER, PRODUCT, SITE } from '../config.js';
import { airDensity, betaFromRain, betaFromVisibility, satVapour } from './air.js';
import { LUMENS_PER_WATT, irradiance, moonPosition, moonlight, planeOfArray, sunPosition } from './sun.js';
import { Wind } from './wind.js';
import { FIELD, MAIZE, standAt } from './land.js';
import { Soil, et0 } from './soil.js';
import { PANEL_Y, Post, SPREAD } from './post.js';
import { Crop } from './crop.js';
import { Herd } from './animals.js';
import { Guard } from './guard.js';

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

export class World {
  constructor({ rnd = Math.random, year = 2026, dayOfYear = 172, hour = 10 } = {}) {
    this.target = { ...PRESETS.sun };   // what the controls ask for
    this.now = { ...PRESETS.sun };      // what the weather has eased to
    this.year = year; this.day = dayOfYear; this.hour = hour; this.timeScale = 60; this.cameraOn = false;
    this.spot = standAt(0, 0);          // where the Fertobot stands and which way it looks; the parts below share it
    this.wind = new Wind(SITE.cropHeight, rnd, MAIZE, this.spot); this.soil = new Soil(); this.post = new Post(this.spot);
    this.crop = new Crop(this.spot); this.herd = new Herd(this.crop, rnd, this.spot); this.guard = new Guard(rnd);
    this.battery = 0.6 * POWER.batteryWh; this.solarW = 0; this.windNow = 0;
    this.step(0);
  }
  /** Dig the Fertobot in at another spot, as near to (x, z) as it can stand. If an animal is there, it goes further along the row. */
  place(x, z) {
    const at = standAt(x, z), free = (s) => this.herd.list.every((a) => a.distanceTo(s.x, s.z) > a.reach + 0.5); let to = at;
    for (let k = 1; k < 2 * FIELD.size && !free(to); k++) for (const side of [1, -1]) { const s = standAt(at.x, at.z + side * k * 0.5); if (free(s)) { to = s; break; } }
    Object.assign(this.spot, to); this.post.reset(); this.guard.restart(); this.wind.moved(); this.crop.settle(this.spot); this.herd.moved();
  }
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
    const fair = seasonal(SITE.meanC, this.day) + seasonal(SITE.swingC, this.day) * (1 - 0.6 * n.cloud) * Math.cos((2 * Math.PI * (this.hour - 15)) / 24);
    const rainy = Math.max(Math.min(fair, dew), fair - 3.5 * wet);
    this.temp = rainy + (Math.min(rainy, dew + 1.5) - rainy) * foggy;
    this.humidity = Math.max(Math.min(1, satVapour(dew) / satVapour(this.temp)), 0.93 * wet, foggy);
    this.rho = airDensity(this.temp, this.humidity, 101325 * Math.exp(-SITE.altitudeM / 8400));
    this.fogBeta = Math.max(0, betaFromVisibility(n.visibility) - betaFromVisibility(25000)) * foggy; // haze is spread through the sky already
    this.beta = betaFromVisibility(n.visibility) + betaFromRain(n.rain);

    // Light
    this.sun = sunPosition(SITE.latitudeDeg, this.day, this.hour);
    const weather = { cloud: n.cloud, rain: n.rain, fogBeta: this.fogBeta }; this.light = irradiance(this.sun, weather);
    this.moon = moonPosition(SITE.latitudeDeg, SITE.longitudeDeg, this.year, this.day, this.hour); this.moon.light = moonlight(this.moon, weather);
    this.lux = (this.light.ghi + this.moon.light.ghi) * LUMENS_PER_WATT + 0.002 * (1 - 0.7 * n.cloud); // plus stars

    // Wind, animals and post, in real time
    this.wind.set(n.wind, n.windFrom); this.wind.step(dt);
    this.gust = this.wind.gust(); const air = this.wind.at(PANEL_Y, this.wind.gust(0, SPREAD));
    this.windNow += (Math.hypot(air.x, air.z) - this.windNow) * (1 - Math.exp(-dt / 0.7)); // a wind meter needs most of a second to follow a gust
    this.herd.step(dt, this);
    this.post.step(dt, this.wind, this.rho, this.soil.th);
    this.#crush();

    // Panel
    const normal = this.post.panelNormal, u = this.wind.mean(PANEL_Y);
    this.poa = normal.y > 0 ? planeOfArray(this.light, this.sun.dir, normal, SITE.albedo) : 0;
    this.cellTemp = this.temp + this.poa / (25 + 6.84 * u); // Faiman
    this.solarW = Math.max(0, PRODUCT.panel.width * PRODUCT.panel.depth * POWER.moduleEfficiency * this.poa
      * (1 + POWER.tempCoefficient * (this.cellTemp - 25)) * POWER.wiringEfficiency);

    // Electronics and battery. Lithium cells take a limited current, and less as they fill up.
    this.guard.step(dt, this);
    const empty = this.battery <= 0 && this.solarW < POWER.cameraW;
    this.loadW = empty ? 0 : (this.cameraOn || this.guard.awake ? POWER.cameraW : POWER.sleepW) + (this.guard.ringing ? POWER.buzzerW : 0);
    const room = clamp((1 - this.battery / POWER.batteryWh) / 0.1, 0, 1), most = POWER.maxChargeC * POWER.batteryWh * room;
    const spare = this.solarW - this.loadW;
    this.chargeW = spare > 0 ? Math.min(spare, most) * POWER.chargeEfficiency : spare;
    this.battery = clamp(this.battery + (this.chargeW * sim) / 3600, 0, POWER.batteryWh);

    // Soil water: sunlight in, less heat radiated back to the sky (FAO-56; cloud holds it in)
    const e = (this.humidity * satVapour(this.temp)) / 1000, sky = 5.67e-8 * (this.temp + 273.15) ** 4 * (0.34 - 0.14 * Math.sqrt(e)) * (1 - 0.8 * n.cloud);
    this.et = et0(this.light.ghi * (1 - SITE.albedo) - sky, this.temp, this.humidity, this.wind.mean(2));
    if (sim > 0) this.soil.step(sim, n.rain / 3.6e6, this.et);
  }
  /** A falling post flattens the crop under it. */
  #crush() {
    if (this.post.lean < 1.1) { this.crushed = false; return; } if (this.crushed) return; this.crushed = true;
    for (let y = 0.2; y < PANEL_Y + 0.1; y += 0.15) { const p = this.post.place({ x: 0, y, z: 0 }); this.crop.tread(p.x, p.z, y > 1.2 ? 0.4 : 0.22, 1, p.x - this.spot.x, p.z - this.spot.z); }
  }
  /** Share of an object's contrast left after d metres of this air. */
  contrastAt(d) { return Math.exp(-this.beta * d); }
}
