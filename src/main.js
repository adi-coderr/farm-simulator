import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { updateWind } from './scene/shading.js';
import { buildFertobot, mats } from './scene/fertobot.js';
import { buildFarm } from './scene/farm.js';
import { buildSky } from './scene/sky.js';
import { Rainfall } from './scene/rainfall.js';
import { World } from './physics/world.js';
import { YAW, PIPE_TOP, PANEL_Y } from './physics/post.js';
import { saturation } from './physics/soil.js';
import { bindControls, readings } from './ui.js';

const $ = (id) => document.getElementById(id);
start().catch((e) => {
  console.error(e); $('fail').hidden = false;
  $('fail').textContent = 'The 3D view could not start. Turn on hardware acceleration (WebGL) in your browser settings, then reload the page.';
});

async function start() {
  await Promise.race([document.fonts.load('700 100px "Archivo Variable"', 'FERTOBOT'), new Promise((r) => setTimeout(r, 1500))]);
  const now = new Date(), day = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
  const world = new World({ hour: 10, dayOfYear: Math.min(365, day) });

  const canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), sky = buildSky(scene, renderer), farm = buildFarm(), bot = buildFertobot(), rain = new Rainfall(scene);
  scene.add(farm);
  // lean (about the pivot below ground) > heading > product
  const lean = new THREE.Group(), heading = new THREE.Group(); heading.rotation.y = YAW; heading.add(bot); lean.add(heading); scene.add(lean);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 900), eye = new THREE.PerspectiveCamera(52, 1, 0.02, 900);
  const orbit = new OrbitControls(camera, canvas); orbit.enableDamping = true; orbit.minDistance = 0.8; orbit.maxDistance = 22; orbit.maxPolarAngle = 1.62;
  let view = 'front', wasFallen = false;
  const front = new THREE.Vector3(Math.sin(YAW), 0, Math.cos(YAW)), side = new THREE.Vector3(front.z, 0, -front.x);
  const setView = (name) => {
    view = name; orbit.enabled = name !== 'eye';
    const far = innerWidth <= 820 ? 1.75 : 1; // step back on narrow screens
    const place = (f, s, y, ty) => { camera.position.copy(front).multiplyScalar(f * far).addScaledVector(side, s * far).setY(ty + (y - ty) * far); orbit.target.set(0, ty, 0); };
    if (name === 'fallen') { // stand to the side of where it dropped
      const { x, z } = world.post.phi, k = 1 / Math.hypot(x, z), fx = z * -k, fz = x * k;
      orbit.target.set(fx * 0.7, 0.25, fz * 0.7); camera.position.set(fx * 0.7 + x * k * 3.4 * far, 2.9 * far, fz * 0.7 + z * k * 3.4 * far);
    }
    if (name === 'front') place(3.6, 0.9, 1.5, 0.72); if (name === 'back') place(-3.6, -0.9, 1.5, 0.72); if (name === 'field') place(-6, 3.4, 2.5, 1);
    document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === name));
  };
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  setView('front');

  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, low = document.querySelector('.read').offsetHeight - (innerWidth <= 820 ? 120 : 0);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false);
    for (const c of [camera, eye]) { c.aspect = w / h; c.setViewOffset(w, h, 0, low / 2, w, h); c.updateProjectionMatrix(); } // centre above the readings
  };
  const resized = new ResizeObserver(size); resized.observe(canvas); size();

  // Click the Fertobot to push it at that point
  const ray = new THREE.Raycaster(), v = new THREE.Vector3(); let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || view === 'eye' || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const hit = ray.intersectObject(bot, true)[0]; if (hit) push(Math.max(0.2, hit.point.y));
  });
  const push = (height) => {
    const d = v.subVectors(orbit.target, camera.position).setY(0).normalize(); world.post.shove(120, height, { x: d.x, z: d.z });
  };
  bindControls(world, { push: () => push(1.2) });

  // Force arrows, 1 m = 100 N
  const arrow = (color) => {
    const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, fog: false, toneMapped: false });
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 12).translate(0, 0.5, 0), m), tip = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.06, 16).translate(0, 0.03, 0), m);
    rod.renderOrder = tip.renderOrder = 9; g.add(rod, tip); scene.add(g);
    const label = document.createElement('span'); $('labels').append(label);
    return { g, rod, tip, label };
  };
  const arrows = { panel: arrow('#e0531f'), pipe: arrow('#e0531f') }, UP = new THREE.Vector3(0, 1, 0), smooth = { panel: new THREE.Vector3(), pipe: new THREE.Vector3() };
  const drawArrow = (name, text, at, F, dt) => {
    const a = arrows[name], f = smooth[name]; f.lerp(v.set(F.x, F.y, F.z), 1 - Math.exp(-dt * 12)); const N = f.length();
    a.g.visible = $('forces').checked && view !== 'eye' && N > 0.4; a.label.hidden = !a.g.visible; if (!a.g.visible) return;
    const L = Math.min(1.4, N / 100 + 0.05); a.g.position.copy(at); a.g.quaternion.setFromUnitVectors(UP, v.copy(f).normalize()); a.rod.scale.y = L; a.tip.position.y = L;
    v.multiplyScalar(L + 0.08).add(at).project(camera); a.label.textContent = `${text} ${N < 10 ? N.toFixed(1) : N.toFixed(0)} N`;
    const w = canvas.clientWidth, h = canvas.clientHeight, x = Math.min(w - a.label.offsetWidth - 6, Math.max(6, (v.x * 0.5 + 0.5) * w + 8)), y = (0.5 - v.y * 0.5) * h - 12;
    a.label.hidden = v.z > 1; a.label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  };

  const axis = new THREE.Vector3(), focus = new THREE.Vector3(), lensAt = new THREE.Vector3(); let last = performance.now(), time = 0, uiAt = 0;
  const frame = (dt) => {
    time += dt; world.step(dt); updateWind(world.wind, time);
    const post = world.post, a = post.lean, pivot = post.depth / 2;
    lean.position.y = -pivot; heading.position.y = pivot; bot.setDepth(post.depth); bot.setTilt(post.tiltDeg);
    lean.quaternion.setFromAxisAngle(a > 1e-9 ? axis.set(post.phi.x / a, 0, post.phi.z / a) : axis.set(1, 0, 0), a);
    if (post.fallen !== wasFallen) { wasFallen = post.fallen; if (view !== 'eye') setView(wasFallen ? 'fallen' : 'front'); }
    farm.update(saturation(world.soil.th[0]) ** 0.8, world.soil.pond);
    focus.set(0, 0.5, 0); sky.update(world, dt, time, focus);
    if (sky.env) for (const m of [bot.parts.glass, mats.glass, mats.steel, mats.alloy, farm.water.material]) { if (m.envMap !== sky.env) { m.envMap = sky.env; m.needsUpdate = !m.userData.lit; m.userData.lit = true; } m.envMapIntensity = sky.envLevel; }
    bot.parts.led.material.emissiveIntensity = world.loadW > 0 ? 0.8 / renderer.toneMappingExposure : 0;
    scene.updateMatrixWorld();
    if (view === 'eye') { // looks out of the lens, so it leans with the post
      bot.parts.lens.getWorldPosition(eye.position); bot.parts.lens.getWorldQuaternion(eye.quaternion); eye.rotateY(Math.PI); eye.rotateX(-0.12);
    } else { orbit.update(); if (camera.position.y < 0.12) camera.position.y = 0.12; }
    const cam = view === 'eye' ? eye : camera;
    rain.update(dt, world, cam, view === 'eye' ? lensAt.copy(front).multiplyScalar(6).setY(1) : orbit.target, bot);
    cam.updateMatrixWorld();
    const p = post.rotate({ x: 0, y: PANEL_Y + pivot, z: 0 }), q = post.rotate({ x: 0, y: post.forces.pipeY + pivot, z: 0 });
    drawArrow('panel', 'Wind on panel', focus.set(p.x, p.y - pivot, p.z), post.forces.panel, dt);
    drawArrow('pipe', 'Wind on pipe', focus.set(q.x, q.y - pivot, q.z), post.forces.pipe, dt);
    renderer.render(scene, cam);
    if (time - uiAt > 0.15) { uiAt = time; readings(world); }
  };
  renderer.setAnimationLoop(() => { const t = performance.now(), dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); last = t; frame(dt); });
  window.fertobot = { world, setView, camera, orbit, renderer }; // for the browser console and automated checks
}
