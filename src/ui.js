import { SPECIES } from './animals/species.js';
import { GUARD, POWER } from './config.js';
import { FACING } from './physics/animals.js';
import { FIELD, MAIZE, edgeAt, nearestEdge } from './physics/land.js';
import { PANEL_Y } from './physics/post.js';
import { PRESETS } from './physics/world.js';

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

const PICTURES = import.meta.glob('./animals/pictures/*.webp', { eager: true, query: '?url', import: 'default' });
const DOING = { enter: 'walking in', walk: 'eating', eat: 'eating', flee: 'running away', leave: 'walking away' };
const cap = (t) => t[0].toUpperCase() + t.slice(1), a = (word) => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`, weight = (kg) => (kg < 0.995 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(kg < 9.95 ? 1 : 0)} kg`);

/** One button for each kind of animal: its picture, its name and what it is doing now. */
function bindAnimals(world, send) {
  for (const [key, { name }] of Object.entries(SPECIES)) {
    const b = document.createElement('button'); b.dataset.animal = key; b.innerHTML = `<img src="${PICTURES[`./animals/pictures/${key}.webp`] ?? ''}" alt="" width="120" height="84"><b>${name}</b><span></span>`;
    b.addEventListener('click', () => send(key)); $('animals').append(b);
  }
  $('away').addEventListener('click', () => world.herd.sendAway()); $('regrow').addEventListener('click', () => world.crop.regrow());
  $('alarm').addEventListener('change', (e) => { world.guard.alarm = e.target.checked; });
}

/** A small map, north up. Tap or drag on it, or use the arrow keys, to choose where animals walk in. */
function bindMap(world) {
  const { herd } = world, map = $('map'), L = FIELD.size, half = (GUARD.pirAngleDeg * Math.PI) / 360, rim = (a) => `${(Math.sin(a) * GUARD.pirRange).toFixed(2)} ${(Math.cos(a) * GUARD.pirRange).toFixed(2)}`;
  $('maize').innerHTML = MAIZE.map((m) => `<rect x="${m.x0}" y="${m.z0}" width="${m.x1 - m.x0}" height="${m.z1 - m.z0}"/>`).join(''); $('reach').setAttribute('d', `M0 0 ${rim(FACING - half)}A${GUARD.pirRange} ${GUARD.pirRange} 0 0 0 ${rim(FACING + half)}z`);
  const show = () => {
    const g = edgeAt(herd.gate), eat = { x: g.x + g.into.x * 3.5, z: g.z + g.into.z * 3.5 }, far = Math.hypot(g.x, g.z), off = Math.atan2(eat.x, eat.z) - FACING, felt = Math.hypot(eat.x, eat.z) < GUARD.pirRange && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < half;
    $('gate').setAttribute('transform', `translate(${g.x - g.into.x * 7.5} ${g.z - g.into.z * 7.5}) rotate(${(Math.atan2(g.into.x, -g.into.z) * 180) / Math.PI})`);
    const text = `${['North', 'East', 'South', 'West'][g.side]} side, ${far.toFixed(0)} m from the Fertobot`; map.setAttribute('aria-valuenow', herd.gate.toFixed(0)); map.setAttribute('aria-valuetext', text); set('gateAt', text);
    set('gateNote', felt ? 'In reach of the motion sensor (the pale area).' : 'Out of reach of the motion sensor (the pale area).');
  };
  const pick = (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(map.getScreenCTM().inverse()); herd.gate = nearestEdge(p.x, p.y); show(); };
  map.addEventListener('pointerdown', (e) => { map.setPointerCapture(e.pointerId); pick(e); }); map.addEventListener('pointermove', (e) => { if (map.hasPointerCapture(e.pointerId)) pick(e); });
  map.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 8, PageDown: -8 }[e.key]; if (!by) return; e.preventDefault();
    let s = (herd.gate + by + 4 * L) % (4 * L); const g = edgeAt(s); if (g.u < 1 || g.u > L - 1) s = (Math.round(s / L) * L + Math.sign(by) + 4 * L) % (4 * L); herd.gate = s; show(); // step round the corner
  });
  show();
}

export function bindControls(world, { push, send, forces }) {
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
  bindAnimals(world, send); bindMap(world); $('push').addEventListener('click', push); $('forces').addEventListener('change', (e) => forces(e.target.checked));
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
  set('air', `${clock(world.hour)}, ${Math.round(world.temp)} °C, humidity ${Math.round(world.humidity * 100)}%, ${sun.elevation > 0 ? `${Math.round(light.ghi)} W/m² of sunlight` : world.moon.elevation > 0 ? `moon ${Math.round(world.moon.lit * 100)}% lit` : 'no sun or moon'}`);

  // Hold
  const used = post.peak / post.capacity, deg = post.lean * 57.2958, box = $('hold').closest('div');
  box.classList.toggle('alarm', post.fallen || used > 0.8 || deg > 5);
  set('hold', post.fallen ? 'Fallen over' : deg > 0.5 ? `Leaning ${deg.toFixed(1)}°` : used > 0.8 ? 'Near its limit' : 'Standing firm');
  $('holdBar').style.width = `${Math.min(100, used * 100)}%`;
  set('holdNote', post.fallen ? 'The soil’s grip gave way. Set it upright, dig it deeper or let the soil dry.'
    : `Tipping force ${post.peak.toFixed(0)} of ${post.capacity.toFixed(0)} N·m the soil can hold${post.sway < 5e-5 ? '' : `. Top moves ${(post.sway * 1000).toFixed(post.sway < 0.01 ? 1 : 0)} mm`}`);

  set('windNow', `${(world.windNow * 3.6).toFixed(0)} km/h`); set('windNote', `Average ${(wind.mean(PANEL_Y) * 3.6).toFixed(0)} km/h, ${wind.lee > 0.3 ? 'sheltered by the maize' : 'slowed by the crop'}`);
  $('windArrow').setAttribute('transform', `translate(16 16) rotate(${(wind.fromDeg + 180).toFixed(0)})`); $('windArrow').style.opacity = now.wind < 0.1 ? 0.2 : 1;

  set('solar', `${world.solarW.toFixed(1)} W`); set('solarNote', sun.elevation > 0 ? `${Math.round(world.poa)} W/m² on the glass, cells ${Math.round(world.cellTemp)} °C` : 'No sunlight');
  const net = world.chargeW, full = world.battery >= POWER.batteryWh - 0.01, pct = Math.round((world.battery / POWER.batteryWh) * 100);
  const hours = world.battery / Math.max(-net, 1e-9);
  set('battery', `${pct}%`);
  set('batteryNote', world.loadW === 0 ? 'Empty, the Fertobot is off' : full && net >= 0 ? 'Full' : net >= 0 ? `Charging at ${net.toFixed(1)} W` : `Draining, ${hours > 48 ? `${Math.round(hours / 24)} days` : `${Math.round(hours)} hours`} left`);

  // An animal stands out until its contrast drops below about 5 percent
  const reach = Math.log(1 / 0.05) / world.beta, sight = world.lux < GUARD.darkLux ? 'Too dark for a picture' : world.lux < GUARD.brightLux ? 'Dim light, weak pictures' : reach > 1000 ? 'Clear view' : `Can see ${metres(reach)}`;
  const [state, about] = guardSays(world); set('sight', state); set('sightNote', `${sight}, ${Math.round(world.contrastAt(10) * 100)}% of contrast left at 10\u00a0m`); set('guard', about);
  set('water', `${(soil.pond * 1000).toFixed(1)} mm of water standing in the furrows, ${(soil.total.runoff * 1000).toFixed(0)} mm has run off`);
  animalsNow(world);
}

/** What the electronics are doing: a few words, and a sentence. */
function guardSays({ guard, herd }) {
  const best = guard.seen[0], real = best && herd.list.find((x) => x.id === best.id)?.sp.name.toLowerCase(), sure = best && Math.round(best.steady * 100), other = best && real && real !== best.name ? ` The AI knows only 10 animals and has no ${real}.` : '';
  const { recent } = guard, found = recent.filter(Boolean).length;
  if (guard.state === 'off') return ['No power', 'The battery is empty, so the Fertobot is off.'];
  if (guard.ringing) return ['Buzzer on', 'The buzzer is on for 5 seconds. Animals close enough to be startled run away.'];
  const near = Math.min(...herd.list.filter((x) => x.state !== 'enter').map((x) => x.distance));
  if (guard.state === 'asleep') return ['Asleep', `${near > GUARD.pirRange && near < 99 ? `The nearest animal is ${near.toFixed(0)} m away. ` : ''}The Fertobot sleeps until something warm moves within about ${GUARD.pirRange}\u00a0m of its motion sensor.`];
  if (guard.state !== 'watching') return ['Waking up', 'The motion sensor felt something warm move. The camera is starting.'];
  if (!best) return ['Watching', guard.beside ? 'The motion sensor feels an animal, but it is outside the camera’s view. The sensor covers 110°, the camera only 55°.' : 'The camera checks 4 photos a second. No animal found yet.'];
  if (!recent.slice(-4).some(Boolean)) return ['Not sure', `Perhaps ${a(best.name)}, but the AI must be 50% sure to act.${other.replace('The AI', 'It')}`];
  return [cap(best.name), `${cap(a(best.name))}, about ${sure}% sure, in ${found} of the last ${recent.length} photos.${other}${guard.alarm ? '' : ' The buzzer is off, so the animal stays.'}`];
}

function animalsNow({ herd, crop }) {
  for (const b of $('animals').children) {
    const doing = herd.list.filter((x) => x.key === b.dataset.animal).map((x) => DOING[x.state]), n = doing.length, same = new Set(doing).size === 1, text = !n ? (herd.full ? 'Field is full' : 'Send in') : same ? (n > 1 ? `${n} ${doing[0]}` : cap(doing[0])) : `${n} in the field`;
    if (b.lastChild.textContent !== text) b.lastChild.textContent = text; b.classList.toggle('here', n > 0); b.disabled = herd.full;
  }
  const dots = $('dots'); while (dots.childElementCount > herd.list.length) dots.lastChild.remove(); while (dots.childElementCount < herd.list.length) dots.append(document.createElementNS('http://www.w3.org/2000/svg', 'circle'));
  herd.list.forEach((x, i) => { const c = dots.children[i]; c.setAttribute('cx', x.x.toFixed(1)); c.setAttribute('cy', x.z.toFixed(1)); c.setAttribute('r', x.sp.trunk ? 1.9 : 1.3); });
  const hurt = crop.damaged; set('eaten', crop.eatenKg > 0 || hurt ? `${weight(crop.eatenKg)} of crop eaten, ${hurt || 'no'} ${hurt === 1 ? 'plant' : 'plants'} badly damaged` : 'The crop is untouched');
  $('away').disabled = !herd.list.some((x) => x.state !== 'leave' && x.state !== 'flee'); $('regrow').disabled = !(crop.eatenKg > 0 || hurt); document.querySelector('[data-view=animals]').hidden = !herd.list.length;
}
