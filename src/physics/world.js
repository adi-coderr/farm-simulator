// Ties the models together. Sun, soil water and battery follow the simulated clock;
// wind, sway and falling drops always run in real time.
import { POWER, PRODUCT, SITE } from '../config.js';
import { airDensity, betaFromRain, betaFromVisibility, satVapour } from './air.js';
import { irradiance, planeOfArray, sunPosition } from './sun.js';
import { Wind } from './wind.js';
import { Soil, et0 } from './soil.js';
import { Post } from './post.js';

export const PRESETS = {
  sun: { cloud: 0.15, rain: 0, visibility: 25000, wind: 3, windFrom: 250 },
  rain: { cloud: 1, rain: 25, visibility: 12000, wind: 9, windFrom: 225 },
  fog: { cloud: 0.3, rain: 0, visibility: 60, wind: 0.8, windFrom: 60 },
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class World {
  constructor({ rnd = Math.random, dayOfYear = 172, hour = 10 } = {}) {
    this.target = { ...PRESETS.sun };   // what the controls ask for
    this.now = { ...PRESETS.sun };      // what the weather has eased to
    this.day = dayOfYear; this.hour = hour; this.timeScale = 60; this.cameraOn = false;
    this.wind = new Wind(SITE.cropHeight, rnd); this.soil = new Soil(); this.post = new Post();
    this.battery = 0.6 * POWER.batteryWh;
    this.step(0);
  }
  step(dt) {
    const n = this.now, t = this.target, k = 1 - Math.exp(-dt / 1.2);
    for (const key of ['cloud', 'rain', 'wind']) n[key] += (t[key] - n[key]) * k;
    if (t.rain === 0 && n.rain < 0.05) n.rain = 0;
    n.visibility = Math.exp(Math.log(n.visibility) + Math.log(t.visibility / n.visibility) * k);
    n.windFrom = (n.windFrom + (((t.windFrom - n.windFrom + 540) % 360) - 180) * k + 360) % 360;

    const sim = dt * this.timeScale;
    this.hour += sim / 3600;
    while (this.hour >= 24) { this.hour -= 24; this.day = (this.day % 365) + 1; }

    // Air
    const foggy = clamp((Math.log(1000 / n.visibility)) / 1.5, 0, 1), wet = clamp(n.rain / 5, 0, 1);
    this.temp = SITE.meanTempC - 11 * foggy - 4 * wet
      + 7 * (1 - 0.65 * n.cloud) * (1 - 0.8 * foggy) * Math.cos((2 * Math.PI * (this.hour - 15)) / 24);
    const dry = Math.min(1, satVapour(SITE.dewPointC) / satVapour(this.temp));
    this.humidity = Math.max(dry, 0.93 * wet, foggy);
    this.rho = airDensity(this.temp, this.humidity);
    this.fogBeta = Math.max(0, betaFromVisibility(n.visibility) - betaFromVisibility(25000));
    this.beta = betaFromVisibility(n.visibility) + betaFromRain(n.rain);

    // Light
    this.sun = sunPosition(SITE.latitudeDeg, this.day, this.hour);
    // Thin haze is spread through the sky already, so only real fog forms a layer
    this.light = irradiance(this.sun, { cloud: n.cloud, rain: n.rain, fogBeta: this.fogBeta * foggy });

    // Wind and post, in real time
    this.wind.set(n.wind, n.windFrom); this.wind.step(dt);
    this.gust = this.wind.gust();
    this.post.step(dt, this.wind, this.gust, this.rho, this.soil.th);

    // Panel and battery
    const normal = this.post.panelNormal, u = this.wind.mean(1.4);
    this.poa = normal.y > 0 ? planeOfArray(this.light, this.sun.dir, normal, SITE.albedo) : 0;
    this.cellTemp = this.temp + this.poa / (25 + 6.84 * u); // Faiman
    this.solarW = Math.max(0, PRODUCT.panel.width * PRODUCT.panel.depth * POWER.moduleEfficiency * this.poa
      * (1 + POWER.tempCoefficient * (this.cellTemp - 25)) * POWER.wiringEfficiency);
    this.loadW = this.battery <= 0 && this.solarW < POWER.cameraW ? 0 : this.cameraOn ? POWER.cameraW : POWER.sleepW;
    this.battery = clamp(this.battery + (this.solarW - this.loadW) * sim / 3600, 0, POWER.batteryWh);

    // Soil water
    const net = this.light.ghi * (1 - SITE.albedo) - 50;
    this.et = et0(net, this.temp, this.humidity, this.wind.mean(2));
    if (sim > 0) this.soil.step(sim, n.rain / 3.6e6, this.et);
  }
  /** Share of an object's contrast left after d metres of this air. */
  contrastAt(d) { return Math.exp(-this.beta * d); }
}
