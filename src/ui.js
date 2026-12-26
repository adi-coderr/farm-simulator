import { POWER, PRODUCT } from './config.js';
import { PRESETS } from './physics/world.js';
import { DZ, LAYERS, POND_MAX, saturation } from './physics/soil.js';

const $ = (id) => document.getElementById(id);
const VMAX = 25000, VMIN = 10;
const toVis = (s) => VMIN * Math.pow(VMAX / VMIN, s / 100), fromVis = (v) => (100 * Math.log(v / VMIN)) / Math.log(VMAX / VMIN);
const toRain = (s) => (s / 100) ** 2 * 120, fromRain = (r) => Math.sqrt(r / 120) * 100;
const compass = (d) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(d / 45) % 8];
const metres = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v < 9950 ? 1 : 0)} km` : `${v < 100 ? Math.round(v) : Math.round(v / 10) * 10} m`);
const clock = (h) => { const m = Math.floor(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const date = (d) => new Date(Date.UTC(2025, 0, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const rainWord = (r) => (r < 0.1 ? 'none' : `${r < 10 ? r.toFixed(1) : r.toFixed(0)} mm/h`);
const press = (sel, on) => document.querySelectorAll(sel).forEach((b) => b.setAttribute('aria-pressed', String(on(b))));

let held = null; // slider being dragged: do not move it from under the finger

export function bindControls(world, { push }) {
  const t = world.target, post = world.post;
  const show = () => {
    $('cloud').value = t.cloud * 100; $('rain').value = fromRain(t.rain); $('visibility').value = fromVis(t.visibility); $('wind').value = t.wind * 3.6; $('windFrom').value = t.windFrom; labels();
  };
  const labels = () => {
    $('cloudOut').textContent = `${Math.round(t.cloud * 100)}%`; $('rainOut').textContent = rainWord(t.rain); $('visibilityOut').textContent = metres(t.visibility);
    $('windOut').textContent = `${Math.round(t.wind * 3.6)} km/h`; $('windFromOut').textContent = compass(t.windFrom);
    $('depthOut').textContent = `${Math.round(post.depth * 100)} cm`; $('tiltOut').textContent = `${Math.round(post.tiltDeg)}°`;
  };
  const on = (id, fn) => {
    $(id).addEventListener('input', (e) => { held = id; fn(+e.target.value); labels(); });
    $(id).addEventListener('change', () => { held = null; });
  };
  on('cloud', (x) => { t.cloud = x / 100; });
  on('rain', (x) => { t.rain = toRain(x); if (t.rain > 0 && t.cloud < 0.7) { t.cloud = 0.7; $('cloud').value = 70; } }); // no rain without cloud
  on('visibility', (x) => { t.visibility = toVis(x); });
  on('wind', (x) => { t.wind = x / 3.6; });
  on('windFrom', (x) => { t.windFrom = x; });
  on('hour', (x) => { world.hour = x; });
  on('day', (x) => { world.day = x; });
  on('depth', (x) => { post.depth = x / 100; post.reset(); }); // digging it in again sets it straight
  on('tilt', (x) => { post.tiltDeg = x; });
  $('depth').value = post.depth * 100; $('tilt').value = post.tiltDeg;

  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    Object.assign(t, PRESETS[b.dataset.preset]); show(); press('[data-preset]', (x) => x === b);
  }));
  document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => { world.timeScale = +b.dataset.speed; press('[data-speed]', (x) => x === b); }));
  $('push').addEventListener('click', push);
  $('reset').addEventListener('click', () => post.reset());
  $('dry').addEventListener('click', () => world.soil.reset());
  $('cameraOn').addEventListener('change', (e) => { world.cameraOn = e.target.checked; });
  show(); readings(world);
}

const set = (id, text) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };

export function readings(world) {
  const { post, now, light, wind, soil, sun } = world;
  if (held !== 'hour') $('hour').value = world.hour; if (held !== 'day') $('day').value = world.day;
  set('hourOut', clock(world.hour)); set('dayOut', date(world.day));
  set('air', `${clock(world.hour)}, ${Math.round(world.temp)} °C, humidity ${Math.round(world.humidity * 100)}%, ${sun.elevation > 0 ? `${Math.round(light.ghi)} W/m² of sunlight` : 'sun is down'}`);

  // Hold
  const used = post.peak / post.capacity, deg = post.lean * 57.2958, box = $('hold').closest('div');
  box.classList.toggle('alarm', post.fallen || used > 0.8 || deg > 5);
  set('hold', post.fallen ? 'Fallen over' : deg > 0.5 ? `Leaning ${deg.toFixed(1)}°` : used > 0.8 ? 'Close to giving way' : 'Standing firm');
  $('holdBar').style.width = `${Math.min(100, used * 100)}%`;
  set('holdNote', post.fallen ? 'The wind and weight beat the soil’s grip. Set it upright, dig it deeper or let the soil dry.'
    : `Tipping force ${post.peak.toFixed(0)} of ${post.capacity.toFixed(0)} N·m the soil can hold`);

  const u = wind.at(1.4, world.gust), kmh = Math.hypot(u.x, u.z) * 3.6;
  set('windNow', `${kmh.toFixed(0)} km/h`); set('windNote', `Average ${(wind.mean(1.4) * 3.6).toFixed(0)} km/h, slowed by the crop`);

  set('solar', `${world.solarW.toFixed(1)} W`); set('solarNote', sun.elevation > 0 ? `${Math.round(world.poa)} W/m² on the glass, cells ${Math.round(world.cellTemp)} °C` : 'No sunlight');
  const net = world.solarW - world.loadW, full = world.battery >= POWER.batteryWh - 0.01, pct = Math.round((world.battery / POWER.batteryWh) * 100);
  const hours = world.battery / Math.max(-net, 1e-9);
  set('battery', `${pct}%`);
  set('batteryNote', world.loadW === 0 ? 'Empty, the Fertobot is off' : full && net >= 0 ? 'Full' : net >= 0 ? `Charging at ${net.toFixed(1)} W` : `Draining, ${hours > 48 ? `${Math.round(hours / 24)} days` : `${Math.round(hours)} hours`} left`);

  // An animal stands out until its contrast drops below about 5 percent
  const reach = Math.log(1 / 0.05) / world.beta;
  set('sight', reach > 1000 ? 'Clear' : metres(reach)); set('sightNote', `${Math.round(world.contrastAt(10) * 100)}% of contrast left at 10\u00a0m`);
  drawSoil(world);
}

function drawSoil({ soil, post }) {
  const W = 320, top = 34, k = 250, depth = LAYERS * DZ, cx = 118; let s = ''; // k = pixels per metre
  for (let i = 0; i < LAYERS; i++) {
    const S = saturation(soil.th[i]), mix = (a, b) => Math.round(a + (b - a) * S);
    s += `<rect x="0" y="${top + i * DZ * k}" width="${W}" height="${DZ * k + 0.6}" shape-rendering="crispEdges" fill="rgb(${mix(196, 44)},${mix(158, 50)},${mix(118, 74)})"/>`;
  }
  if (soil.pond > 0.0003) { const h = 2 + (soil.pond / POND_MAX) * 7; s += `<rect x="0" y="${top - h}" width="${W}" height="${h}" fill="#3c6ea8"/>`; }
  const w = (PRODUCT.stand.width * k) / 2, d = post.depth * k, a = Math.min(80, post.lean * 57.3), side = post.phi.z > 0 ? -1 : 1;
  s += `<g transform="translate(0 ${post.fallen ? -d / 2 - 8 : 0}) rotate(${(side * a).toFixed(2)} ${cx} ${top + d / 2})"><path d="M${cx - w + 3} 0V${top + d}M${cx + w - 3} 0V${top + d}M${cx - w} 14H${cx + w}" stroke="#fff" stroke-width="9" fill="none"/><path d="M${cx - w + 3} 0V${top + d}M${cx + w - 3} 0V${top + d}M${cx - w} 14H${cx + w}" stroke="#737a82" stroke-width="6" fill="none"/></g>`;
  for (const cm of [5, 30, 55]) {
    const S = saturation(soil.at(cm / 100 - 0.01)), y = top + (cm / 100) * k;
    s += `<text x="${W - 8}" y="${y + 4 > 184 ? 180 : y + 4}" text-anchor="end" fill="${S > 0.42 ? '#fff' : '#141b2c'}">${cm} cm: ${Math.round(S * 100)}% wet</text>`;
  }
  $('soil').innerHTML = s; $('soil').setAttribute('viewBox', `0 0 ${W} ${top + depth * k}`);
  set('water', `${(soil.pond * 1000).toFixed(1)} mm of water standing in the furrows, ${(soil.total.runoff * 1000).toFixed(0)} mm has run off`);
}
