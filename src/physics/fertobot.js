// One Fertobot: where it stands, its body, its panel and battery, and its electronics. Each one in the field has its own.
import { POWER, PRODUCT, SITE } from '../config.js';
import { Camera } from './cameras.js';
import { Guard } from './guard.js';
import { PANEL_Y, Post, SPREAD } from './post.js';
import { planeOfArray } from './sun.js';
import { LocalWind } from './wind.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Fertobot {
  /** `spot`: where it stands and which way it looks. `wind`: the wind over the whole field. */
  constructor(spot, wind, rnd) {
    this.spot = spot; this.wind = new LocalWind(wind, spot); this.post = new Post(spot); this.guard = new Guard(rnd); this.camera = new Camera();
    this.battery = 0.6 * POWER.batteryWh; this.solarW = this.poa = this.loadW = this.chargeW = 0; this.cellTemp = 25; this.windNow = 0; this.crushed = false; this.on = true;
  }
  /** Dug in again at another spot. */
  moveTo(spot) { Object.assign(this.spot, spot); this.post.reset(); this.guard.restart(); this.crushed = false; }

  /** `sim`: seconds that pass on the simulated clock, which the battery follows. */
  step(dt, sim, world) {
    const air = this.wind.at(PANEL_Y, this.wind.gust(0, SPREAD));
    this.windNow += (Math.hypot(air.x, air.z) - this.windNow) * (1 - Math.exp(-dt / 0.7)); // a wind meter needs most of a second to follow a gust
    this.post.step(dt, this.wind, world.rho, world.soil.th);
    this.#crush(world.crop);

    // Panel
    const normal = this.post.panelNormal, u = this.wind.mean(PANEL_Y);
    this.poa = normal.y > 0 ? planeOfArray(world.light, world.sun.dir, normal, SITE.albedo) : 0;
    this.cellTemp = world.temp + this.poa / (25 + 6.84 * u); // Faiman
    this.solarW = Math.max(0, PRODUCT.panel.width * PRODUCT.panel.depth * POWER.moduleEfficiency * this.poa
      * (1 + POWER.tempCoefficient * (this.cellTemp - 25)) * POWER.wiringEfficiency);

    // Electronics and battery. Lithium cells take a limited current, and less as they fill up.
    // An IP camera runs day and night by itself; the OV2640 is part of the board and sleeps with it.
    const { camera, guard } = this, { is } = camera, up = () => guard.awake || (!is.always && (world.cameraOn || camera.viewed)); if (this.battery <= 0) this.on = false; else if (this.battery > POWER.restart * POWER.batteryWh) this.on = true;
    camera.step(Math.max(dt, sim), world.lux, this.on); guard.step(dt, world, this);
    camera.running = this.on && (is.always || up());
    this.loadW = !this.on ? 0 : (is.always ? camera.watts + (up() ? POWER.boardW : POWER.sleepW) : up() ? camera.watts : POWER.sleepW) + (guard.ringing ? POWER.buzzerW : 0);
    const room = clamp((1 - this.battery / POWER.batteryWh) / 0.1, 0, 1), most = POWER.maxChargeC * POWER.batteryWh * room;
    const spare = this.solarW - this.loadW;
    this.chargeW = spare > 0 ? Math.min(spare, most) * POWER.chargeEfficiency : spare;
    this.battery = clamp(this.battery + (this.chargeW * sim) / 3600, 0, POWER.batteryWh);
  }
  /** A falling post flattens the crop under it. */
  #crush(crop) {
    if (this.post.lean < 1.1) { this.crushed = false; return; } if (this.crushed) return; this.crushed = true;
    for (let y = 0.2; y < PANEL_Y + 0.1; y += 0.15) { const p = this.post.place({ x: 0, y, z: 0 }); crop.tread(p.x, p.z, y > 1.2 ? 0.4 : 0.22, 1, p.x - this.spot.x, p.z - this.spot.z); }
  }
}
