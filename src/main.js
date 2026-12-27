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
import { Cutaway } from './scene/cutaway.js';
import { World } from './physics/world.js';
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
  const overlay = new Overlay({ scene, holder: $('labels'), world, animals }), cutaway = new Cutaway($('soil'));
  const size = () => { const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio, 2); if (!w || !h) return; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); picture.size(w * dpr, h * dpr); views.size(w, h); };
  size(); new ResizeObserver(size).observe(canvas); views.set('front');

  // Click the Fertobot to push it at that point; click another one to choose it
  const ray = new THREE.Raycaster(), v = new THREE.Vector3(); let down = null; canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || views.name === 'eye' || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return; const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera); const hit = bots.hit(ray); if (hit) { if (hit.i === world.chosen) push(Math.max(0.2, hit.point.y)); else choose(hit.i); }
  });
  const push = (at) => { const d = v.subVectors(orbit.target, camera.position).setY(0).normalize(); world.post.shove(120, at, { x: d.x, z: d.z }); };
  // Send an animal in, as soon as its body is ready, and go along with it (or wait for it at the Fertobot's camera)
  const send = async (key) => { await animals.studio.ready(key); const a = world.herd.add(key); if (a && views.name !== 'eye') views.set('animals', a); };
  // Dig the chosen Fertobot in at another place, choose another one, or change how many there are. The ground is finest where you go
  const go = () => { bots.match(); farm.place(); rainfall.place(); views.moved(); };
  const place = (x, z) => { world.place(x, z); go(); }, choose = (i) => { world.chosen = i; go(); };
  const count = (n) => { const was = world.bot, more = n > world.bots.length; world.setCount(n); if (more) world.chosen = world.bots.length - 1; if (world.bot !== was) go(); else { bots.match(); farm.place(); rainfall.place(); } };
  bindControls(world, { push: () => push(1.2), send, place, choose, count, forces: (on) => { overlay.showForces = on; } });

  let last = performance.now(), time = 0, uiAt = -1, seen = world.bot, wasFallen = false;
  const frame = (dt) => {
    time += dt; world.step(dt); updateWind(world.wind, time);
    const { post } = world; if (seen !== world.bot) { seen = world.bot; wasFallen = post.fallen; }
    if (post.fallen !== wasFallen) { wasFallen = post.fallen; if (!['eye', 'animals'].includes(views.name)) views.set(wasFallen ? 'fallen' : 'front'); }
    sky.update(world, dt, time); bots.update(sky); scene.updateMatrixWorld();
    const cam = views.update(dt), eyes = cam === eye; bots.detail(cam); animals.update(dt, time, cam); farm.update(dt, cam, sky.env?.texture, 1); rainfall.update(dt, cam, picture.h, animals, bots); overlay.arrange(dt, eyes, sky.exposure);
    picture.draw(scene, cam, { exposure: sky.exposure, occlusion: sky.shade, beta: world.beta, dark: sky.dark }); overlay.update(cam, eyes); cutaway.update(world); if (time - uiAt > 0.15) { uiAt = time; readings(world); }
  };
  renderer.setAnimationLoop(() => { const t = performance.now(), dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); if (picture.pace(t - last)) size(); last = t; frame(dt); });
  window.fertobot = { world, frame, send, place, choose, count, views, setView: (name) => views.set(name), camera, orbit, renderer, picture, sky, farm, animals, rainfall, bots, scene, cutaway, PANEL_Y }; // for the browser console and automated checks
}
