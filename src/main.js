import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { updateWind } from './scene/shading.js';
import { Picture } from './scene/render.js';
import { Sky } from './scene/sky.js';
import { buildTextures } from './scene/textures.js';
import { Farm } from './scene/farm.js';
import { Animals } from './scene/animals.js';
import { Rainfall } from './scene/rainfall.js';
import { Bots } from './scene/fertobot.js';
import { Views } from './scene/views.js';
import { Overlay } from './scene/overlay.js';
import { Footage } from './scene/footage.js';
import { Cutaway } from './scene/cutaway.js';
import { World } from './physics/world.js';
import { outside } from './physics/land.js';
import { PANEL_Y } from './physics/post.js';
import { bindControls, readings } from './ui.js';

const $ = (id) => document.getElementById(id);
start().catch((e) => {
  console.error(e); $('fail').hidden = false;
  $('fail').textContent = 'The 3D view could not start. Turn on hardware acceleration (WebGL) in your browser settings, then reload the page.';
});

async function start() {
  await Promise.race([document.fonts.load('700 100px "Archivo Variable"', 'FERTOBOT'), new Promise((r) => setTimeout(r, 1500))]);
  const now = new Date(), day = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5), world = new World({ hour: 10, year: now.getFullYear(), dayOfYear: Math.min(365, day) }), small = matchMedia('(max-width: 820px)').matches;

  const canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', depth: false, stencil: false }); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(), picture = new Picture(renderer), sky = new Sky(scene, renderer, !small), tex = buildTextures(renderer), farm = new Farm(scene, tex, world, !small), animals = new Animals(scene, tex, world, farm), rainfall = new Rainfall(scene, world, small ? 24000 : 60000), bots = new Bots(scene, world);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.06, 9000), eye = new THREE.PerspectiveCamera(42, 1, 0.03, 9000), orbit = new OrbitControls(camera, canvas); Object.assign(orbit, { enableDamping: true, minDistance: 0.8, maxDistance: 24, maxPolarAngle: 1.62 });
  const buttons = [...document.querySelectorAll('[data-view]')], views = new Views({ camera, eye, orbit, world, bots, onChange: (name) => buttons.forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === name)) });
  buttons.forEach((b) => b.addEventListener('click', () => views.set(b.dataset.view)));
  const overlay = new Overlay({ scene, holder: $('labels'), world, animals, bots, frame: $('frame'), button: $('toCamera'), hidden: () => { const a = views.name === 'animals' && views.animal; return a && outside(a.x, a.z) < 0 && world.crop.top > a.sp.height * a.scale ? a : null; } }), cutaway = new Cutaway($('soil')), footage = new Footage({ renderer, picture, world, sky, eye, animals, farm });
  let rect = [0, 0, 1, 1], box = { x: 0, y: 0, w: 1, h: 1 }; // where the camera's picture is on the stage: in screen pixels from the bottom, and in page pixels from the top
  const fit = () => { // the camera's picture goes between the heading and the buttons, and has its own size; otherwise the scene fills the stage
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = renderer.getPixelRatio(), on = Boolean(footage.bot); $('feed').hidden = !on; if (!on) { picture.size(w * dpr, h * dpr); return; }
    const c = canvas.getBoundingClientRect(), b = document.querySelector('.views').getBoundingClientRect(), low = b.top - c.top > h / 2 ? c.bottom - b.top : 0, top = Math.max(document.querySelector('header').offsetHeight, low ? 0 : b.bottom - c.top) + 8, room = Math.max(120, h - top - low - $('feedBar').offsetHeight - 8), a = footage.camera.is.aspect, W = Math.min(w, room * a), H = W / a;
    box = { x: (w - W) / 2, y: top + (room - H) / 2, w: W, h: H }; rect = [box.x * dpr, (h - box.y - H) * dpr, W * dpr, H * dpr]; $('feed').style.cssText = `left:${box.x}px;top:${box.y}px;width:${W}px`; $('frame').style.height = `${H}px`; footage.dirty = true;
  };
  const size = () => { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); fit(); views.size(w, h); };
  size(); new ResizeObserver(size).observe(canvas); views.set('front');

  // Click the Fertobot to push it at that point; click another one to choose it. Click a camera to see its picture. Click an animal to lead it, and then the ground to send it there
  const ray = new THREE.Raycaster(), v = new THREE.Vector3(); let down = null; canvas.addEventListener('pointerdown', (e) => { down = e.button ? null : [e.clientX, e.clientY]; }); // the other mouse buttons only move the view
  canvas.addEventListener('pointerup', (e) => {
    if (!down || views.name === 'eye' || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return; const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera); const hit = bots.hit(ray), i = bots.cameraAt(camera, r.width, r.height, e.clientX - r.left, e.clientY - r.top, hit), found = animals.hit(ray), { herd } = world;
    if (i >= 0) watch(i); else if (found && found.a.state !== 'flee' && !(hit?.distance < found.distance)) { map.change('herd'); herd.picked = found.a; } else if (hit) { if (hit.i === world.chosen) push(Math.max(0.2, hit.point.y)); else choose(hit.i); } else if (herd.picked) { const p = ground(ray.ray); if (p) herd.send(herd.picked, p.x, p.z); else herd.picked = null; } // a click on the sky lets it go
  });
  /** Where a click meets the crop, or the path beside it. */
  const ground = ({ origin: o, direction: d }) => { for (const y of [0.67 * world.crop.is.height, 0]) { const t = (y - o.y) / d.y, x = o.x + d.x * t, z = o.z + d.z * t, off = outside(x, z); if (t > 0 && off < (y ? 0 : 5)) return { x, z }; } return null; };
  addEventListener('keydown', (e) => { if (e.key === 'Escape') world.herd.picked = null; });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse' || views.name === 'eye') return; const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; ray.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, 1 - (y / r.height) * 2), camera); canvas.style.cursor = e.buttons ? '' : bots.cameraAt(camera, r.width, r.height, x, y) >= 0 || animals.hit(ray) ? 'pointer' : world.herd.picked && ground(ray.ray) ? 'crosshair' : ''; });
  const watch = (i = world.chosen) => { if (i !== world.chosen) choose(i); canvas.style.cursor = ''; views.set('eye'); $('cameraBox').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }; $('toCamera').addEventListener('click', () => watch()); $('change').addEventListener('click', () => watch());
  // In the camera's picture: scroll or pinch to zoom, drag to move
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left - box.x) / box.w, 1 - (e.clientY - r.top - box.y) / box.h]; }, touch = new Map(), looking = () => views.name === 'eye' && footage.live, drop = (e) => touch.delete(e.pointerId);
  canvas.addEventListener('wheel', (e) => { if (views.name !== 'eye') return; e.preventDefault(); if (looking()) footage.look(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), ...at(e)); }, { passive: false });
  canvas.addEventListener('pointerdown', (e) => { if (!looking()) return; touch.set(e.pointerId, at(e)); canvas.setPointerCapture(e.pointerId); }); canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('pointermove', (e) => {
    const was = touch.get(e.pointerId); if (!was || !looking()) return; const now = at(e), other = [...touch].find(([id]) => id !== e.pointerId)?.[1]; touch.set(e.pointerId, now); const far = (p, q) => Math.hypot((p[0] - q[0]) * box.w, (p[1] - q[1]) * box.h);
    if (other) footage.look(far(now, other) / Math.max(far(was, other), 1), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2, (now[0] - was[0]) / 2, (now[1] - was[1]) / 2); else footage.look(1, 0.5, 0.5, now[0] - was[0], now[1] - was[1]);
  });
  canvas.addEventListener('keydown', (e) => { const by = { '+': [1.25], '=': [1.25], '-': [0.8], ArrowLeft: [1, 0.1, 0], ArrowRight: [1, -0.1, 0], ArrowUp: [1, 0, -0.1], ArrowDown: [1, 0, 0.1] }[e.key]; if (!by || !looking()) return; e.preventDefault(); footage.look(by[0], 0.5, 0.5, by[1], by[2]); }); $('unzoom').addEventListener('click', () => footage.look(0, 0.5, 0.5));
  // Fit another camera, or set it up differently: join its picture again
  const refit = () => { if (footage.bot) { footage.connect(); fit(); } readings(world, footage); }, save = async () => { const file = await footage.photo(); if (!file) return; const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: `fertobot-${world.chosen + 1}-${world.bot.camera.kind}-${Date.now()}.jpg` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  const push = (at) => { const d = v.subVectors(orbit.target, camera.position).setY(0).normalize(); world.post.shove(120, at, { x: d.x, z: d.z }); };
  // Send an animal in, as soon as its body is ready, and go along with it (or wait for it at the Fertobot's camera)
  const send = async (key) => { await animals.studio.ready(key); const a = world.herd.add(key); if (a && world.herd.picked) world.herd.picked = a; if (a && views.name !== 'eye') views.set('animals', a); };
  // Lead an animal: pick one, send it to a place, or put it there and go and look
  const lead = {
    pick: (a) => { world.herd.picked = a; if (views.name === 'animals' && views.animal !== a) views.set('animals', a); }, send: (a, x, z) => { world.herd.picked = a; world.herd.send(a, x, z); },
    put: (a, x, z) => { world.herd.picked = a; if (world.herd.put(a, x, z) && views.name !== 'eye' && (views.name === 'animals' || !views.sees(a))) views.set('animals', a); },
  };
  // Dig the chosen Fertobot in at another place, choose another one, or change how many there are. The ground is finest where you go
  const go = () => { bots.match(); farm.place(); rainfall.place(); views.moved(); };
  const place = (x, z) => { world.place(x, z); go(); }, choose = (i) => { world.chosen = i; go(); };
  const count = (n) => { const was = world.bot, more = n > world.bots.length; world.setCount(n); if (more) world.chosen = world.bots.length - 1; if (world.bot !== was) go(); else { bots.match(); farm.place(); rainfall.place(); } };
  const grow = (size) => { world.grow(size); views.grown(); }; // plant the field with another size of plants
  const map = bindControls(world, { push: () => push(1.2), send, grow, place, choose, count, lead, forces: (on) => { overlay.showForces = on; }, camera: { watch, refit, save, leave: () => views.set('front'), finds: (on) => { overlay.showFinds = on; footage.dirty = true; } } });

  let last = performance.now(), time = 0, uiAt = -1, seen = world.bot, wasFallen = false, late = 0;
  const frame = (dt) => {
    time += dt; world.step(dt); updateWind(world.wind, time);
    const { post } = world; if (seen !== world.bot) { seen = world.bot; wasFallen = post.fallen; }
    if (post.fallen !== wasFallen) { wasFallen = post.fallen; if (!['eye', 'animals'].includes(views.name)) views.set(wasFallen ? 'fallen' : 'front'); }
    sky.update(world, dt, time); bots.update(sky); scene.updateMatrixWorld();
    const cam = views.update(dt), eyes = cam === eye; if ((eyes ? world.bot : null) !== footage.bot) { if (eyes) footage.open(world.bot); else footage.close(); fit(); }
    bots.detail(cam); animals.update(dt, time, cam); overlay.arrange(dt, eyes, sky.exposure); late += dt;
    if (!eyes || footage.tick(dt)) { // a camera's picture is drawn only when the camera takes one
      farm.update(late, cam, sky.env?.texture, 1); rainfall.update(late, cam, eyes ? footage.scene[1] : picture.h, animals, bots, eyes ? footage.exposed : undefined); late = 0;
      if (eyes) footage.take(scene); else { bots.shine(cam, sky); picture.draw(scene, cam, { exposure: sky.exposure, occlusion: sky.shade, beta: world.beta, dark: sky.dark }); }
    }
    overlay.update(cam, eyes); if (eyes && footage.dirty) { footage.show(rect); overlay.finds(footage); } cutaway.update(world); if (time - uiAt > 0.15) { uiAt = time; readings(world, footage); }
  };
  renderer.setAnimationLoop(() => { const t = performance.now(), dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); if (footage.bot ? footage.pace(t - last) : picture.pace(t - last)) size(); last = t; frame(dt); });
  window.fertobot = { world, frame, send, grow, place, choose, count, lead, map, views, setView: (name) => views.set(name), camera, orbit, renderer, picture, sky, farm, animals, rainfall, bots, scene, cutaway, footage, watch, refit, PANEL_Y }; // for the browser console and automated checks
}
