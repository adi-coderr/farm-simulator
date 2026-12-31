import { SPECIES } from './animals/species.js';
import { CROPS, GUARD, POWER } from './config.js';
import { inside } from './physics/behaviour.js';
import { wifi } from './physics/cameras.js';
import { EYE, reach } from './physics/guard.js';
import { FIELD, MAIZE, ROW, edgeAt, nearestEdge, standAt, standing } from './physics/land.js';
import { PANEL_Y } from './physics/post.js';
import { BOTS_MAX, PRESETS } from './physics/world.js';

const $ = (id) => document.getElementById(id);
const VMAX = 25000, VMIN = 10;
const toVis = (s) => VMIN * Math.pow(VMAX / VMIN, s / 100), fromVis = (v) => (100 * Math.log(v / VMIN)) / Math.log(VMAX / VMIN);
const toRain = (s) => (s / 100) ** 2 * 120, fromRain = (r) => Math.sqrt(r / 120) * 100;
const compass = (d) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(d / 45) % 8];
const metres = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v < 9950 ? 1 : 0)} km` : `${v < 100 ? Math.round(v) : Math.round(v / 10) * 10} m`);
const clock = (h) => { const m = Math.floor(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const date = (d) => new Date(Date.UTC(2025, 0, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const rainWord = (r) => (r < 0.1 ? 'none' : `${r < 10 ? r.toFixed(1) : r.toFixed(0)} mm/h`);
const degrees = (a) => Math.round(a * 57.2958), pixels = ({ w, h }) => `${w} × ${h}`;
const press = (sel, on) => document.querySelectorAll(sel).forEach((b) => b.setAttribute('aria-pressed', String(on(b))));

let held = null; // slider being dragged: do not move it from under the finger

const PICTURES = import.meta.glob('./animals/pictures/*.webp', { eager: true, query: '?url', import: 'default' });
const DOING = { enter: 'walking in', walk: 'eating', eat: 'eating', roam: 'moving on', sent: 'on its way', visit: 'curious', root: 'digging', groom: 'licking itself', rest: 'resting', dash: 'startled', flee: 'running away', leave: 'walking away' };
/** What to call one: its number says nothing while it is the only one. */
const nameOf = (world, i = world.chosen) => (world.bots.length > 1 ? `Fertobot ${i + 1}` : 'the Fertobot');
const doing = (x) => (x.lookFor > 0 && x.state !== 'dash' ? 'looking round' : DOING[x.state]);
const cap = (t) => t[0].toUpperCase() + t.slice(1), a = (word) => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`, weight = (kg) => (kg < 0.995 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(kg < 9.95 ? 1 : 0)} kg`);

/** One button for each kind of animal: its picture, its name and what it is doing now. */
function bindAnimals(world, send) {
  for (const [key, { name }] of Object.entries(SPECIES)) {
    const b = document.createElement('button'); b.dataset.animal = key; b.innerHTML = `<img src="${PICTURES[`./animals/pictures/${key}.webp`] ?? ''}" alt="" width="120" height="84"><b>${name}</b><span></span>`;
    b.addEventListener('click', () => send(key)); $('animals').append(b);
  }
  $('away').addEventListener('click', () => world.herd.sendAway()); $('regrow').addEventListener('click', () => world.regrow());
  $('alarm').addEventListener('change', (e) => { for (const b of world.bots) b.guard.alarm = e.target.checked; });
}

/** A plant of this size beside a Fertobot, to scale: one unit is 5 cm. */
function drawPlant({ height }) {
  const n = Math.round(3 + 2.4 * height), wide = 20 * Math.min(0.65 * height, 0.27 + 0.1 * height), at = (t) => 43 - 20 * height * (0.1 + 0.72 * t);
  const leaves = Array.from({ length: n }, (_, i) => { const t = i / (n - 1), y = at(t), l = wide * (1 - 0.45 * t), up = l * (0.15 + 1.1 * t), w = 0.36 * l; return [1, -1].map((s) => `M43 ${y.toFixed(1)}q${(s * l * 0.35).toFixed(1)} ${(-up * 0.75 - w).toFixed(1)} ${(s * l).toFixed(1)} ${(-up).toFixed(1)}q${(-s * l * 0.4).toFixed(1)} ${(up * 0.45 + w).toFixed(1)} ${(-s * l).toFixed(1)} ${up.toFixed(1)}z`).join(''); }).join('');
  return `<svg viewBox="7 0 52 44" aria-hidden="true"><path class="bot" d="M16.8 43v-6h3.4v6h-1v-3.6h-1.4v3.6zM17.3 36.5h2.4V18.2h-2.4zM11.600 18.600l13.300-3 .3 1-13.300 3z"/><path class="stem" d="M43 43V${at(0.95).toFixed(1)}"/><path class="leaves" d="${leaves}"/><path class="soil" d="M8 43h50"/></svg>`;
}
/** One button for each size of plants. */
function bindPlants(world, grow) {
  for (const [size, is] of Object.entries(CROPS)) {
    const b = document.createElement('button'); b.dataset.size = size; b.innerHTML = `${drawPlant(is)}<b>${is.name}</b><span>${is.height < 1 ? `${Math.round(is.height * 100)} cm` : `${is.height} m`}</span>`;
    b.addEventListener('click', () => { if (world.crop.kind !== size) grow(size); }); $('plants').append(b);
  }
}

const senses = new WeakMap(); // what senseOf() worked out for each Fertobot
/** How far off, by day, the motion sensor of a Fertobot feels a cow in this crop, and the AI knows a cow and a goat, in metres. Worked out again about once a second: plants that are eaten hide less. */
function senseOf({ crop }, bot) {
  const { spot, camera } = bot, key = [crop.kind, spot.x, spot.z, camera.kind, camera.size].join(), t = performance.now(), was = senses.get(bot); if (was?.key === key && t < was.until) return was;
  const [cow, goat] = [SPECIES.cow, SPECIES.goat].map((sp) => reach(crop, spot, sp, camera)), now = { key, until: t + 700 + 600 * Math.random(), felt: cow.felt, cow: cow.known, goat: goat.known, leafy: cow.known < 4 }; senses.set(bot, now); return now;
}
const roughly = (m) => `${Math.round(2 * m) / 2}\u00a0m`;
let planted = ''; // the size its button was last set to
/** Which size of plants the field has, and what that means for the chosen Fertobot. */
function plantsNow(world) {
  const { crop, bot } = world, { is, kind } = crop, s = senseOf(world, bot); if (kind !== planted) { planted = kind; press('[data-size]', (b) => b.dataset.size === kind); }
  set('plantNote', `${is.like ? `About as high as ${is.like}${is.height > EYE ? ', and higher than the camera' : ''}.` : 'A few weeks old.'}${bot.post.fallen ? '' : ` ${s.leafy ? 'The leaves hide most animals: by' : 'By'} day ${nameOf(world)} can spot a cow up to ${roughly(s.cow)} away and a goat up to ${roughly(s.goat)}.`}`);
}

/** Where a spot in the field is, in words. */
function placeName({ x, z }) {
  const L = FIELD.size, w = x - FIELD.x0, n = z - FIELD.z0, [ns, a] = n <= L / 2 ? ['north', n] : ['south', L - n], [ew, b] = w <= L / 2 ? ['west', w] : ['east', L - w];
  if (Math.hypot(L / 2 - w, L / 2 - n) < 3) return 'Middle of the field';
  return a < 2.5 && b < 2.5 ? `${cap(ns)}-${ew} corner` : `${Math.round(a)} m from the ${ns} edge, ${Math.round(b)} m from the ${ew} edge`;
}

/** Which camera is fitted, how it is set up, and its live picture. */
function bindCamera(world, { watch, leave, refit, save, finds }) {
  const of = () => world.bot.camera, on = (sel, fn) => document.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => fn(b.dataset)));
  on('[data-camera]', ({ camera }) => { if (of().kind === camera) return; of().fit(camera); if (of().is.always && matchMedia('(max-width:820px)').matches) of().size = of().is.sizes.length - 1; refit(); }); // a phone cannot show 4 million pixels
  const light = (by) => { const c = of(), was = c.bare; c.lights = Math.min(c.is.lights.most, Math.max(0, c.lights + by)); if (!c.lights) c.infrared = false; set('lights', String(c.lights)); if (c.bare !== was) refit(); }; $('lessLight').addEventListener('click', () => light(-2)); $('moreLight').addEventListener('click', () => light(2)); // the first pair needs another lens
  on('[data-night]', ({ night }) => { of().night = night; }); $('camSize').addEventListener('change', (e) => { of().size = +e.target.value; refit(); }); $('lamp').addEventListener('change', (e) => { of().lamp = e.target.checked; });
  $('cameraOn').addEventListener('change', (e) => { world.cameraOn = e.target.checked; }); $('finds').addEventListener('change', (e) => finds(e.target.checked)); $('watch').addEventListener('click', () => ($('feed').hidden ? watch() : leave())); $('photo').addEventListener('click', save);
}

let drawMap = () => {}, drawHerd = () => {}, drawn = ''; // the map draws itself again when Fertobots have moved, or another one is chosen; the animals on it several times a second
/** A small map, north up. Tap or drag on it, or use the arrow keys, to choose where an animal goes, where animals walk in, or where the chosen Fertobot stands. */
function bindMap(world, { place, choose, count, lead }) {
  const { herd } = world, map = $('map'), L = FIELD.size, half = (GUARD.pirAngleDeg * Math.PI) / 360, rim = (a, r) => `${(Math.sin(a) * r).toFixed(2)} ${(Math.cos(a) * r).toFixed(2)}`, sector = (r) => `M0 0 ${rim(-half, r)}A${r} ${r} 0 0 0 ${rim(half, r)}z`;
  $('maize').innerHTML = MAIZE.map((m) => `<rect x="${m.x0}" y="${m.z0}" width="${m.x1 - m.x0}" height="${m.z1 - m.z0}"/>`).join('');
  let setting = 'herd', draft = null, grab = null, wait = 0, who = null, held = false, keys = null; // draft: the spot you are pointing at; the Fertobot or the animal (who) goes there when you let go. held: you carry the animal there by its dot
  const show = () => {
    const { chosen } = world, many = world.bots.length > 1, spots = world.spots.map((s, i) => (setting === 'spot' && i === chosen && draft) || s), at = spots[chosen], g = edgeAt(herd.gate), eat = { x: g.x + g.into.x * 3.5, z: g.z + g.into.z * 3.5 }, far = spots.map((s) => Math.hypot(g.x - s.x, g.z - s.z)), first = far.indexOf(Math.min(...far)), feels = world.bots.map((b) => senseOf(world, b).felt);
    const felt = spots.some((s, i) => { const off = Math.atan2(eat.x - s.x, eat.z - s.z) - s.yaw; return Math.hypot(eat.x - s.x, eat.z - s.z) < feels[i] && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < half; });
    $('gate').setAttribute('transform', `translate(${g.x - g.into.x * 7.5} ${g.z - g.into.z * 7.5}) rotate(${(Math.atan2(g.into.x, -g.into.z) * 180) / Math.PI})`);
    const to = (s) => `translate(${s.x} ${s.z})`, size = many ? 5 : 2.6; $('reach').innerHTML = spots.map((s, i) => `<path d="${sector(feels[i])}" transform="${to(s)} rotate(${(-s.yaw * 180) / Math.PI})"/>`).join('');
    const mark = (s, i) => `<g class="${i === chosen ? (many ? 'on' : 'on one') : ''}" transform="${to(s)}"><rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}"/>${many ? `<text y="${i > 8 ? 1.25 : 1.5}"${i > 8 ? ' class="two"' : ''}>${i + 1}</text>` : ''}</g>`, marks = spots.map(mark); marks.push(...marks.splice(chosen, 1)); $('posts').innerHTML = marks.join(''); // the chosen one on top
    // The wind sign goes in the middle, or else where it is furthest from any Fertobot. Its word is left out when there is no room for it
    const room = (x, z) => Math.min(...spots.map((s) => Math.hypot(s.x - x, s.z - z))); let sign = [16, 13]; if (room(16, 16) < 9) for (let x = 5; x <= 27; x++) for (let z = 5; z <= 26; z++) if (room(x, z) > room(...sign) + 0.01) sign = [x, z];
    const word = room(...sign) > 8.5; $('windSign').setAttribute('transform', `translate(${sign[0]} ${sign[1] - (word && room(16, 16) < 9 ? 3 : 0)})`); $('windSign').lastElementChild.style.display = word ? '' : 'none';
    animals(); if (setting === 'herd') return;
    if (setting === 'spot') {
      const looks = `looks ${compass((540 - (at.yaw * 180) / Math.PI) % 360)}, across the field.`; set('mapAt', `${many ? `${nameOf(world)}: ` : ''}${many ? placeName(at).replace(/^M/, 'm') : placeName(at)}`); set('mapHow', many ? `Tap or drag on the map to move it. Tap a number to choose another one. It ${looks}` : `Tap or drag on the map to move it. It ${looks}`); set('mapNote', Math.cos(at.yaw) < -0.35 ? 'Its panel faces away from the winter sun here, so it makes less power.' : ''); return;
    }
    const text = `${['North', 'East', 'South', 'West'][g.side]} side, ${far[first].toFixed(0)} m from ${nameOf(world, first)}`; map.setAttribute('aria-valuenow', herd.gate.toFixed(0)); map.setAttribute('aria-valuetext', text); set('mapAt', text);
    set('mapHow', 'Tap the map to set it.'); set('mapNote', `${felt ? 'In' : 'Out of'} reach of ${many ? 'the motion sensors (the pale areas)' : 'the motion sensor (the pale area)'}.`);
  };
  /** The animals: a drop for each, with its tip where it looks. The one you lead is red, with a line to the place it goes to. */
  const animals = () => {
    const { list } = herd, on = setting === 'herd', x = on ? who ?? herd.led : null, dots = $('dots'), box = $('herd'), order = [...list].sort((p, q) => (p === x) - (q === x));
    while (dots.childElementCount > list.length) dots.lastChild.remove(); while (dots.childElementCount < list.length) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', 'M0-2.5 1.2-.7A1.45 1.45 0 1 1-1.2-.7z'); dots.append(p); }
    order.forEach((q, i) => { const at = q === x && held ? draft : q, d = dots.children[i]; d.setAttribute('transform', `translate(${at.x.toFixed(1)} ${at.z.toFixed(1)}) rotate(${180 - degrees(q.heading)}) scale(${q.sp.trunk ? 1.4 : 1})`); d.classList.toggle('on', q === x); });
    const to = x && !held ? draft ?? (x.going ? x.home : null) : null, [line, ring] = $('goal').children; $('goal').style.display = to ? '' : 'none'; if (to) { line.setAttribute('d', `M${x.x.toFixed(1)} ${x.z.toFixed(1)}L${to.x.toFixed(1)} ${to.z.toFixed(1)}`); ring.setAttribute('transform', `translate(${to.x.toFixed(1)} ${to.z.toFixed(1)})`); }
    $('lead').hidden = !on; box.hidden = !on || list.length < 2; if (!on) return;
    set('mapAt', x ? `${herd.name(x)}, ${doing(x)}` : list.length ? 'They are all on their way out' : 'No animal in the field'); set('mapHow', !x ? (list.length ? '' : 'Click one above to send it in.') : x.going ? `${Math.round(x.distanceTo(x.home.x, x.home.z))} m to go.` : x.home ? 'It stays round the place you chose.' : 'Tap where it should go, on the map or in the field.'); set('mapNote', x ? 'Drag its dot to put it there at once.' : '');
    $('put').disabled = !x?.going; $('free').disabled = !x?.home; if (box.hidden) return;
    while (box.childElementCount > list.length) box.lastChild.remove(); while (box.childElementCount < list.length) { const b = document.createElement('button'); b.innerHTML = '<b></b><span></span>'; box.append(b); }
    list.forEach((q, i) => { const b = box.children[i], name = herd.name(q), text = doing(q); b.dataset.id = q.id; if (b.lastChild.textContent !== text) b.lastChild.textContent = text; const short = cap(name.replace(/^\w+ (?=[a-z])/, '')); if (b.firstChild.textContent !== short) b.firstChild.textContent = short; b.setAttribute('aria-pressed', String(q === x)); b.setAttribute('aria-label', `${name}, ${text}`); b.disabled = q.state === 'flee'; });
  };
  const change = (what) => {
    setting = what; press('[data-set]', (b) => b.dataset.set === what); map.dataset.moves = what; if (what !== 'herd') herd.picked = null; $('mapAt').parentElement.setAttribute('aria-live', what === 'spot' ? 'polite' : 'off');
    const about = what === 'herd' ? { role: 'application', 'aria-label': 'Where the chosen animal goes. The arrow keys move the place.' } : what === 'spot' ? { role: 'application', 'aria-label': 'Where the chosen Fertobot stands. The arrow keys move it.' } : { role: 'slider', 'aria-label': 'Where animals walk in', 'aria-valuemin': 0, 'aria-valuemax': 4 * L };
    for (const k of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) map.removeAttribute(k); for (const [k, v] of Object.entries(about)) map.setAttribute(k, v); show();
  };
  const settle = () => {
    clearTimeout(wait); const d = draft, a = who, down = held, { spot } = world; draft = grab = who = keys = null; held = false;
    if (d && a) { if (herd.list.includes(a)) lead[down ? 'put' : 'send'](a, d.x, d.z); } else if (d && (d.x !== spot.x || d.z !== spot.z)) place(d.x, d.z); show();
  };
  const point = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(map.getScreenCTM().inverse());
  const pick = (p) => { if (setting === 'spot') draft = standAt(p.x, p.y); else if (setting === 'gate') herd.enterAt(nearestEdge(p.x, p.y)); else if (who) draft = herd.room(who, p.x, p.y); show(); };
  map.addEventListener('pointerdown', (e) => {
    if (e.button) return; settle(); map.setPointerCapture(e.pointerId); const p = point(e); if (setting === 'gate') { pick(p); return; }
    if (setting === 'herd') { // a dot: that animal, and it comes along when you drag; elsewhere: the one you lead goes there
      const off = (a) => a.distanceTo(p.x, p.y), near = herd.list.filter((a) => a.state !== 'flee' && off(a) < (e.pointerType === 'mouse' ? 2.6 : 4.2)).sort((a, b) => off(a) - off(b))[0]; if (near) { grab = p; lead.pick(near); } who = near ?? herd.led; if (near) show(); else pick(p); return;
    }
    const far = world.spots.map((s) => Math.hypot(s.x - p.x, s.z - p.y)), i = far.indexOf(Math.min(...far)); if (far[i] > 3.4) { pick(p); return; } grab = p; if (i !== world.chosen) choose(i); show(); // you have hold of one: it moves when you drag
  });
  map.addEventListener('pointermove', (e) => { if (!map.hasPointerCapture(e.pointerId)) return; const p = point(e); if (grab && Math.hypot(p.x - grab.x, p.y - grab.y) < 1.5) return; if (grab && who) held = true; grab = null; pick(p); });
  map.addEventListener('pointerup', settle); map.addEventListener('pointercancel', () => { draft = grab = who = null; held = false; show(); });
  map.addEventListener('keydown', (e) => {
    const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key], soon = () => { show(); clearTimeout(wait); wait = setTimeout(settle, setting === 'spot' ? 400 : 700); };
    if (setting === 'spot') { if (!way) return; e.preventDefault(); const from = draft ?? world.spot; draft = standAt(from.x + way[0] * ROW, from.z + way[1] * 0.5); soon(); return; }
    if (setting === 'herd') { if (!way) return; e.preventDefault(); who ??= herd.led; if (!who) return; const from = keys ?? who.home ?? who; keys = inside(from.x + way[0], from.z + way[1]); draft = herd.room(who, keys.x, keys.z); soon(); return; }
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 8, PageDown: -8 }[e.key]; if (!by) return; e.preventDefault();
    let s = (herd.gate + by + 4 * L) % (4 * L); const g = edgeAt(s); if (g.u < 1 || g.u > L - 1) s = (Math.round(s / L) * L + Math.sign(by) + 4 * L) % (4 * L); herd.enterAt(s); show(); // step round the corner
  });
  document.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => { settle(); change(b.dataset.set); }));
  // How many, and which one
  const number = (by) => { settle(); count(world.bots.length + by); if (by > 0) change('spot'); botsNow(world); show(); }; $('fewer').addEventListener('click', () => number(-1)); $('more').addEventListener('click', () => number(1));
  $('bots').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; settle(); choose(+b.dataset.bot); botsNow(world); show(); });
  $('herd').addEventListener('click', (e) => { const a = herd.list.find((q) => q.id === +e.target.closest('button')?.dataset.id); if (!a) return; settle(); lead.pick(a); show(); });
  $('put').addEventListener('click', () => { const a = herd.led; if (a?.home) lead.put(a, a.home.x, a.home.z); show(); }); $('free').addEventListener('click', () => { const a = herd.led; if (a) herd.free(a); show(); });
  drawMap = show; drawHerd = animals; change('herd'); return { change: (what) => { settle(); change(what); } };
}

export function bindControls(world, { push, send, grow, forces, camera, ...field }) {
  const t = world.target;
  const show = () => {
    $('cloud').value = t.cloud * 100; $('rain').value = fromRain(t.rain); $('visibility').value = fromVis(t.visibility); $('wind').value = t.wind * 3.6; $('windFrom').value = t.windFrom; labels();
  };
  const labels = () => {
    $('cloudOut').textContent = `${Math.round(t.cloud * 100)}%`; $('rainOut').textContent = rainWord(t.rain); $('visibilityOut').textContent = metres(t.visibility);
    $('windOut').textContent = `${Math.round(t.wind * 3.6)} km/h`; $('windFromOut').textContent = compass(t.windFrom);
  };
  const on = (id, fn) => {
    $(id).addEventListener('input', (e) => { held = id; fn(+e.target.value); labels(); if (id in t) press('[data-preset]', () => false); }); // your own weather now, none of the three
    $(id).addEventListener('change', () => { held = null; });
  };
  // No rain without cloud: rain brings cloud, and stops when the sky clears
  on('cloud', (x) => { t.cloud = x / 100; if (t.rain > 0 && t.cloud < 0.7) { t.rain = 0; $('rain').value = 0; } });
  on('rain', (x) => { t.rain = toRain(x); if (t.rain > 0 && t.cloud < 0.7) { t.cloud = 0.7; $('cloud').value = 70; } });
  on('visibility', (x) => { t.visibility = toVis(x); });
  on('wind', (x) => { t.wind = x / 3.6; });
  on('windFrom', (x) => { t.windFrom = x; });
  on('hour', (x) => { world.hour = x; });
  on('day', (x) => { world.day = x; });
  on('depth', (x) => { world.post.depth = x / 100; world.post.reset(); }); // digging it in again sets it straight
  on('tilt', (x) => { world.post.tiltDeg = x; });

  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    Object.assign(t, PRESETS[b.dataset.preset]); show(); press('[data-preset]', (x) => x === b);
  }));
  document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => { world.timeScale = +b.dataset.speed; press('[data-speed]', (x) => x === b); }));
  bindAnimals(world, send); bindPlants(world, grow); const map = bindMap(world, field); bindCamera(world, camera); $('push').addEventListener('click', push); $('forces').addEventListener('change', (e) => forces(e.target.checked));
  $('reset').addEventListener('click', () => world.post.reset());
  $('dry').addEventListener('click', () => world.soil.reset());
  show(); readings(world); return map;
}

const set = (id, text) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };

/** `footage`: the live picture, if you are watching one. */
export function readings(world, footage) {
  const { bot, now, light, soil, sun } = world, { post, wind } = bot;
  if (held !== 'hour') $('hour').value = world.hour; if (held !== 'day') $('day').value = world.day;
  set('hourOut', clock(world.hour)); set('dayOut', date(world.day));
  set('air', `${clock(world.hour)}, ${Math.round(world.temp)} °C, humidity ${Math.round(world.humidity * 100)}%, ${sun.elevation > 0 ? `${Math.round(light.ghi)} W/m² of sunlight` : world.moon.elevation > 0 ? `moon ${Math.round(world.moon.lit * 100)}% lit` : 'no sun or moon'}`);

  if (held !== 'depth') $('depth').value = post.depth * 100; if (held !== 'tilt') $('tilt').value = post.tiltDeg; set('depthOut', `${Math.round(post.depth * 100)} cm`); set('tiltOut', `${Math.round(post.tiltDeg)}°`);
  const many = world.bots.length > 1, sense = senseOf(world, bot), key = [world.chosen, ...world.bots.flatMap((b) => [b.spot.x, b.spot.z, roughly(senseOf(world, b).felt)])].join(); if (key !== drawn) { drawn = key; drawMap(); }
  set('holdOf', many ? `${nameOf(world)}, hold in the soil` : 'Hold in the soil'); set('groundOf', many ? `In the ground at ${nameOf(world)}` : 'In the ground');

  // Hold
  const used = post.peak / post.capacity, deg = post.lean * 57.2958, box = $('hold').closest('div');
  box.classList.toggle('alarm', post.fallen || used > 0.8 || deg > 5);
  set('hold', post.fallen ? 'Fallen over' : deg > 0.5 ? `Leaning ${deg.toFixed(1)}°` : used > 0.8 ? 'Near its limit' : 'Standing firm');
  $('holdBar').style.width = `${Math.min(100, used * 100)}%`;
  set('holdNote', post.fallen ? 'The soil’s grip gave way. Set it upright, dig it deeper or let the soil dry.'
    : `Tipping force ${post.peak.toFixed(0)} of ${post.capacity.toFixed(0)} N·m the soil can hold${post.sway < 5e-5 ? '' : `. Top moves ${(post.sway * 1000).toFixed(post.sway < 0.01 ? 1 : 0)} mm`}`);

  set('windNow', `${(bot.windNow * 3.6).toFixed(0)} km/h`); set('windNote', `Average ${(wind.mean(PANEL_Y) * 3.6).toFixed(0)} km/h, ${wind.lee > 0.3 ? 'sheltered by the maize' : world.crop.top > PANEL_Y ? 'in among the plants' : 'slowed by the crop'}`);
  $('windArrow').setAttribute('transform', `rotate(${(world.wind.fromDeg + 180).toFixed(0)})`); $('windArrow').style.opacity = now.wind < 0.1 ? 0.2 : 1;

  set('solar', `${bot.solarW.toFixed(1)} W`); set('solarNote', sun.elevation > 0 ? `${Math.round(bot.poa)} W/m² on the glass, ${bot.shade > 0.05 ? `plants take ${Math.round(bot.shade * 100)}% of the light` : `cells ${Math.round(bot.cellTemp)} °C`}` : 'No sunlight');
  const net = bot.chargeW, full = bot.battery >= POWER.batteryWh - 0.01, pct = Math.round((bot.battery / POWER.batteryWh) * 100);
  const hours = bot.battery / Math.max(-net, 1e-9), left = hours > 48 ? `${Math.min(99, Math.round(hours / 24))} days` : hours > 1.5 ? `${Math.round(hours)} hours` : `${Math.max(2, Math.round(hours * 60))} minutes`;
  set('battery', `${pct}%`);
  set('batteryNote', bot.loadW === 0 ? 'Empty, the Fertobot is off' : full && net >= 0 ? 'Full' : net >= 0 ? `Charging at ${net.toFixed(1)} W` : `Draining, ${left} left`);

  // An animal stands out until its contrast drops below about 5 percent
  const { camera } = bot, reach = Math.log(1 / 0.05) / world.beta, see = camera.seeing(world.lux, 5, world.beta), sight = see <= 0 ? 'Too dark for a picture' : camera.infrared ? `Night vision is ${camera.running ? 'on' : 'ready'}` : see < 0.6 ? `Dim light, ${camera.gain < 10 ? 'dark' : 'noisy'} pictures` : reach > 1000 ? 'Clear view' : `Can see ${metres(reach)}`;
  const [state, about] = guardSays(world, bot); set('sight', state); set('sightNote', see > 0 && sense.leafy ? `Leaves hide a cow more than ${roughly(sense.cow)} away` : `${sight}, ${Math.round(camera.contrast(10, world.beta, world.lux) * 100)}% of contrast left at 10\u00a0m`); set('guard', about); cameraNow(world, footage);
  set('water', `${soil.pond > 0.0004 ? `Water stands ${(standing(soil.pond).deep * 100).toFixed(1)} cm deep in the furrows` : 'No water stands in the furrows'}. ${(soil.total.runoff * 1000).toFixed(0)} mm of rain has run off.`);
  botsNow(world); animalsNow(world); plantsNow(world);
}

let shown = ''; // what the camera's controls were last set to
/** The camera's controls, what it is doing, and the line under its picture. */
function cameraNow(world, footage) {
  const { bot } = world, { camera } = bot, { is, picture } = camera, live = Boolean(footage?.live), key = [camera.kind, camera.size, camera.lights, camera.night, camera.lamp].join(), clear = [0, is.across / 2].map((off) => camera.reach(world.beta, off));
  if (key !== shown) {
    shown = key; press('[data-camera]', (b) => b.dataset.camera === camera.kind); press('[data-night]', (b) => b.dataset.night === camera.night); $('camSize').innerHTML = is.sizes.map((s, i) => `<option value="${i}"${i === camera.size ? ' selected' : ''}>${pixels(s)}</option>`).join(''); $('lamp').checked = camera.lamp; $('nightBox').hidden = !camera.lights; $('lightsBox').hidden = $('lampBox').hidden = $('keepBox').hidden = is.always; $('lessLight').setAttribute('aria-disabled', !camera.lights); $('moreLight').setAttribute('aria-disabled', camera.lights >= is.lights.most); // not `disabled`: whoever uses the keyboard would lose their place
    set('camView', `${degrees(is.across)}° wide, ${degrees(is.tall)}° high`); set('camNote', is.always ? 'It runs day and night, so it uses far more power. After dark it changes to black and white and lights the field with infrared.' : camera.lights ? `It sleeps with the ESP32 board, and the lights are on only while it is awake in the dark. Each is one ${is.lights.name} LED at ${is.lights.amps} A. In clean air, at 640 × 480 or more, 6 are enough for the ${GUARD.pirRange}\u00a0m that the motion sensor reaches. They need the OV2640 without infrared filter, so by day its colours turn pinkish.` : 'It sleeps with the ESP32 board. Without infrared lights it has no night vision, and its small flash light reaches only about 1 metre.');
  }
  set('lights', String(camera.lights)); set('camDark', camera.lights && camera.night === 'off' ? 'Dark, night vision is off' : camera.lights ? `Clear to ${metres(clear[0])}, edges ${metres(clear[1])}` : 'Black pictures');
  const net = wifi(bot.spot, is.mbps), { stats, exposed, gain, zoom } = footage ?? {}, data = !live || !stats.kb ? '' : is.always ? `${(stats.kbps / 1000).toFixed(1)} Mbit/s` : `${stats.kb.toFixed(0)} KB a picture`, none = '–';
  set('cameraOf', world.bots.length > 1 ? `Camera of ${nameOf(world)}` : 'Camera'); set('watch', footage?.bot ? 'Back to the farm' : 'See its live picture'); $('photo').disabled = !live;
  set('camShutter', !live ? none : exposed > 0.3 ? `${exposed.toFixed(1)} s` : `1/${Math.round(1 / exposed)} s`); set('camGain', live ? `${gain.toFixed(gain < 9.95 ? 1 : 0)}×` : none); set('camData', data || none);
  set('camNet', `${Math.round(net.dbm)} dBm, ${Math.round(net.d)} m from the house`.replace('-', '−')); set('camPower', !bot.on ? 'Off' : camera.running ? `${camera.watts.toFixed(1)} W${camera.infrared ? ' with infrared' : ''}` : `Asleep, ${POWER.sleepW} W`);
  if (!footage?.bot) return; const { trouble } = footage; $('feedLive').classList.toggle('out', !live); set('feedLive', live ? 'LIVE' : 'OFF'); set('feedNote', trouble); set('feedInfo', live ? [pixels(picture), `${Math.round(stats.fps)} fps`, data].filter(Boolean).join(', ') : `${is.name}, ${pixels(picture)}`); $('unzoom').hidden = zoom.k < 1.01; set('unzoom', `${zoom.k.toFixed(1)}×, zoom out`);
}

/** How many there are, and a button for each with what it is doing. */
function botsNow(world) {
  const { bots, chosen } = world, box = $('bots'), n = bots.length; set('count', String(n)); $('fewer').disabled = n <= 1; $('more').disabled = n >= BOTS_MAX; box.hidden = n < 2;
  while (box.childElementCount > n) box.lastChild.remove(); while (box.childElementCount < n) { const b = document.createElement('button'), i = box.childElementCount; b.dataset.bot = i; b.innerHTML = `<b>${i + 1}</b><span></span>`; box.append(b); }
  if (n > 1) bots.forEach((b, i) => {
    const e = box.children[i], down = b.post.fallen, text = down ? 'Fallen over' : guardSays(world, b)[0]; if (e.lastChild.textContent !== text) e.lastChild.textContent = text;
    e.setAttribute('aria-pressed', String(i === chosen)); e.setAttribute('aria-label', `Fertobot ${i + 1}, ${text}`); e.classList.toggle('bad', down || b.guard.ringing || b.guard.state === 'off'); e.classList.toggle('loud', b.guard.ringing);
  });
}

/** What the electronics of one are doing: a few words, and a sentence. */
function guardSays(world, bot) {
  const { herd } = world, { guard, spot, camera } = bot, ip = camera.is.always, open = ip || camera.viewed || world.cameraOn, its = nameOf(world, world.bots.indexOf(bot)), Its = cap(its), felt = Math.round(senseOf(world, bot).felt);
  const best = guard.seen[0], real = best && herd.list.find((x) => x.id === best.id)?.sp.name.toLowerCase(), sure = best && Math.round(best.steady * 100), other = best && real && real !== best.name ? ` The AI knows only 10 animals and has no ${real}.` : '';
  const { recent } = guard, found = recent.filter(Boolean).length;
  if (guard.state === 'off') return ['No power', `The battery is empty, so ${its} is off.`];
  if (guard.ringing) return ['Buzzer on', 'The buzzer is on for 5 seconds. Animals close enough to be startled run away.'];
  if (bot.post.fallen) return ['Fallen over', `${Its} lies on the ground, so its sensor and camera notice nothing.`];
  if (camera.starting) return ['Starting', 'The power is back, and the camera is starting.'];
  const near = Math.min(...herd.list.filter((x) => x.state !== 'enter').map((x) => x.distanceTo(spot.x, spot.z)));
  if (guard.state === 'asleep') return [open ? 'Waiting' : 'Asleep', `${near > felt && near < 99 ? `The nearest animal is ${near.toFixed(0)} m away. ` : ''}${open ? `The camera is on, but the AI checks its photos only after something warm moves within about ${felt}\u00a0m.` : `${Its} sleeps until something warm moves within about ${felt}\u00a0m of its motion sensor.`}`];
  if (guard.state !== 'watching') return ['Waking up', `The motion sensor felt something warm move. The ${ip ? 'board' : 'camera'} is starting.`];
  if (!best) return ['Watching', guard.beside ? `The motion sensor feels an animal, but it is outside the camera’s view. The sensor covers ${GUARD.pirAngleDeg}°, the camera only ${degrees(camera.is.across)}°.` : 'The AI checks 4 photos a second. No animal found yet.'];
  if (!recent.slice(-4).some(Boolean)) return ['Not sure', `Perhaps ${a(best.name)}, but the AI must be 50% sure to act.${other.replace('The AI', 'It')}`];
  return [cap(best.name), `${cap(a(best.name))}, about ${sure}% sure, in ${recent.length > 1 ? `${found} of the last ${recent.length} photos` : 'the first photo'}.${other}${guard.alarm ? '' : ' The buzzer is off, so the animal stays.'}`];
}

function animalsNow({ herd, crop }) {
  for (const b of $('animals').children) {
    const now = herd.list.filter((x) => x.key === b.dataset.animal).map(doing), n = now.length, same = new Set(now).size === 1, text = !n ? (herd.full ? 'Field is full' : 'Send in') : same ? (n > 1 ? `${n} ${now[0]}` : cap(now[0])) : `${n} in the field`;
    if (b.lastChild.textContent !== text) b.lastChild.textContent = text; b.classList.toggle('here', n > 0); b.disabled = herd.full;
  }
  drawHerd();
  const hurt = crop.damaged; set('eaten', crop.eatenKg > 0 || hurt ? `${weight(crop.eatenKg)} of crop eaten, ${hurt || 'no'} ${hurt === 1 ? 'plant' : 'plants'} badly damaged` : 'The crop is untouched');
  $('away').disabled = !herd.list.some((x) => x.state !== 'leave' && x.state !== 'flee'); $('regrow').disabled = !(crop.eatenKg > 0 || hurt); document.querySelector('[data-view=animals]').hidden = !herd.list.length;
}
