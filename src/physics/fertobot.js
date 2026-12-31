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
    this.battery = 0.6 * POWER.batteryWh; this.solarW = this.poa = this.shade = this.loadW = this.chargeW = 0; this.cellTemp = 25; this.windNow = 0; this.crushed = false; this.on = true;
  }
  /** Dug in again at another spot. */
  moveTo(spot) { Object.assign(this.spot, spot); this.post.reset(); this.guard.restart(); this.crushed = false; }

  /** `sim`: seconds that pass on the simulated clock, which the battery follows. Animals move in real time (`dt`), and so do you: what the board uses for them and for you is counted in real time too, or one visit would empty the battery when the clock runs fast. */
  step(dt, sim, world) {
    const air = this.wind.at(PANEL_Y, this.wind.gust(0, SPREAD));
    this.windNow += (Math.hypot(air.x, air.z) - this.windNow) * (1 - Math.exp(-dt / 0.7)); // a wind meter needs most of a second to follow a gust
    this.post.step(dt, this.wind, world.rho, world.soil.th);
    this.#crush(world.crop);

    // Panel. Plants that are higher than it is now, standing or fallen, take some of its light. The cells are in series, so a leaf's shadow on one of them holds back the others too (est.)
    const normal = this.post.panelNormal, u = this.wind.mean(PANEL_Y), { crop } = world, at = this.post.place({ x: 0, y: PANEL_Y, z: 0 }), through = crop.lets(at, at.y, world.sun.dir), sky = crop.letsSky(at, at.y), glass = (sun, sky) => (normal.y > 0 ? planeOfArray(world.light, world.sun.dir, normal, SITE.albedo, sun, sky) : 0), open = glass(1, 1);
    this.poa = glass(through, sky); this.shade = open > 0 ? 1 - this.poa / open : 0; // shade: share of the light that the plants take
    this.cellTemp = world.temp + this.poa / (25 + 6.84 * u); // Faiman
    this.solarW = Math.max(0, PRODUCT.panel.width * PRODUCT.panel.depth * POWER.moduleEfficiency * glass(through ** 2, sky)
      * (1 + POWER.tempCoefficient * (this.cellTemp - 25)) * POWER.wiringEfficiency);

    // Electronics and battery. Lithium cells take a limited current, and less as they fill up.
    // An IP camera runs day and night by itself; the OV2640 is part of the board and sleeps with it.
    const { camera, guard } = this, { is } = camera, kept = !is.always && world.cameraOn, up = () => guard.awake || kept || (!is.always && camera.viewed), takes = (awake) => (is.always ? camera.watts + (awake ? POWER.boardW : POWER.sleepW) : awake ? camera.watts : POWER.sleepW); if (this.battery <= 0) this.on = false; else if (this.battery > POWER.restart * POWER.batteryWh) this.on = true;
    camera.step(Math.max(dt, sim), world.lux, this.on); guard.step(dt, world, this);
    camera.running = this.on && (is.always || up());
    this.loadW = this.on ? takes(up()) + (guard.ringing ? POWER.buzzerW : 0) : 0;
    const room = clamp((1 - this.battery / POWER.batteryWh) / 0.1, 0, 1), most = POWER.maxChargeC * POWER.batteryWh * room, real = Math.min(dt, sim);
    const flow = (load) => { const spare = this.solarW - load; return spare > 0 ? Math.min(spare, most) * POWER.chargeEfficiency : spare; };
    this.chargeW = flow(this.loadW);
    this.battery = clamp(this.battery + (this.chargeW * real + flow(this.on ? takes(kept) : 0) * (sim - real)) / 3600, 0, POWER.batteryWh);
  }
  /** A falling post flattens the crop under it, whatever its size. */
  #crush(crop) {
    if (this.post.lean < 1.1) { this.crushed = false; return; } if (this.crushed) return; this.crushed = true;
    for (let y = 0.2; y < PANEL_Y + 0.1; y += 0.15) { const p = this.post.place({ x: 0, y, z: 0 }); crop.tread(p.x, p.z, y > 1.2 ? 0.4 : 0.22, 1 / crop.is.soft, p.x - this.spot.x, p.z - this.spot.z); }
  }
}
