// Where you look from: fixed views, one that walks along with an animal, and the camera of the Fertobot you have chosen.
import * as THREE from 'three';
import { FIELD, MAIZE, outside } from '../physics/land.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, smooth = (t) => t * t * (3 - 2 * t), wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), DEG = Math.PI / 180, gone = (a) => a.state === 'flee' || a.state === 'leave', FAR = 13; // metres from the Fertobot at which it no longer has to be in the picture
const still = matchMedia('(prefers-reduced-motion: reduce)'), hidden = (p) => MAIZE.some((m) => p.x > m.x0 - 0.5 && p.x < m.x1 + 0.5 && p.z > m.z0 - 0.5 && p.z < m.z1 + 0.5); // among the neighbours' tall maize

export class Views {
  constructor({ camera, eye, orbit, world, bots, onChange }) {
    Object.assign(this, { camera, eye, orbit, world, bots, onChange, name: '', flight: null, animal: null, auto: true, aspect: 1.4, empty: 0 });
    this.want = { p: V(), t: V() }; this.ref = V(); this.step = V(); this.v = V();
    orbit.addEventListener('start', () => { this.flight = null; this.auto = false; }); // your hand on the camera always wins
  }

  size(w, h) {
    const before = this.aspect; this.aspect = w / h; this.camera.aspect = this.aspect;
    this.across = 2 * Math.atan(Math.tan((this.camera.fov / 2) * DEG) * this.aspect);
    this.camera.updateProjectionMatrix();
    if (this.auto && !this.flight && this.name && this.name !== 'eye') { if (this.name !== 'animals') { this.#fixed(this.name); this.#jump(); } else if (Math.abs(this.aspect / before - 1) > 0.1) this.#plan(this.animal); }
  }

  set(name, animal = this.world.herd.led) {
    if (name === 'animals' && !animal) return; const cut = ['', 'eye'].includes(this.name) || name === 'eye';
    this.name = name; this.auto = true; this.empty = 0; this.orbit.enabled = name !== 'eye'; this.animal = null;
    if (name === 'animals') { this.#plan(animal); this.#aim(0); } else if (name !== 'eye') this.#fixed(name);
    this.flight = null; if (!cut) this.#glide(clamp(this.camera.position.distanceTo(this.want.p) / 11, 1.3, 2.8)); if (!this.flight && name !== 'eye') this.#jump(); this.onChange(name);
  }
  /** Whether you see a place in the field from here. */
  sees({ x, z }) { const p = this.v.set(x, 0.5, z), far = p.distanceTo(this.camera.position); p.project(this.camera); return far < 22 && p.z < 1 && Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9; }
  /** How far the crop is above the low one that the views are made for: they go up with it, so that you look over it. */
  get more() { return Math.max(0, this.world.crop.is.height - 0.45); }
  /** The crop is of another size now. Where you went yourself you stay, unless you are down among high plants. */
  grown() { const { camera, name } = this; if (!name || name === 'eye' || (!this.auto && (outside(camera.position.x, camera.position.z) > 0.5 || camera.position.y > 1.4 * this.world.crop.is.height))) return; if (name !== 'animals') this.set(name); else if (this.animal) { this.auto = true; this.#glide(); } else this.set(this.world.post.fallen ? 'fallen' : 'front'); } // the animal you went along with may be gone
  /** The Fertobot stands somewhere else now, or you have chosen another one: go there. */
  moved() { if (this.name === 'eye') return; const name = this.world.post.fallen ? 'fallen' : ['back', 'field'].includes(this.name) ? this.name : 'front'; this.name = ''; this.set(name); }
  #jump() { this.camera.position.copy(this.want.p); this.orbit.target.copy(this.want.t); }
  #glide(time = 1.3) { this.flight = still.matches ? null : { k: 0, time, p: this.camera.position.clone(), t: this.orbit.target.clone() }; }

  #fixed(name) {
    const { p, t } = this.want, { spot, post } = this.world, { more } = this, k = clamp(1.2 / this.aspect, 1, 1.8), front = V(Math.sin(spot.yaw), 0, Math.cos(spot.yaw)), side = V(front.z, 0, -front.x); // step back when the picture is narrow
    const from = (f, s, y, ty) => { t.set(spot.x, ty, spot.z); for (const way of [1, -1]) { p.copy(t).addScaledVector(front, f * k).addScaledVector(side, s * k * way).setY(ty + (y - ty) * k); if (!hidden(p)) break; } };
    const y = 1.5 + 1.2 * more, ty = 0.72 + 0.25 * more; if (name === 'front') from(3.6, 0.9, y, ty); if (name === 'back') from(-3.6, -0.9, y, ty); if (name === 'field') from(-6, 3.4, 2.5 + 1.2 * more, 1 + 0.8 * more);
    if (name === 'fallen') { const { x, z } = post.phi, n = 1 / (Math.hypot(x, z) || 1), fx = -z * n, fz = x * n, off = (3.4 * k) / (1 + 1.6 * more); t.set(spot.x + fx * 0.7, 0.25, spot.z + fz * 0.7); for (const way of [1, -1]) { p.set(t.x + x * n * off * way, 2.9 * k + 2 * more, t.z + z * n * off * way); if (!hidden(p)) break; } } // beside where it dropped; between high plants from further above
    for (let i = 0; i < 12 && hidden(p); i++) p.lerp(t, 0.08);
  }

  /** Which way the body and the nearest Fertobot lie, seen from c. The body has its middle at m and points along f. */
  #lie(c, m, f) {
    const { half, wide } = this.shot.body, { spot } = this.shot, to = Math.atan2(m.x - c.x, m.z - c.z), see = (x, z) => wrap(Math.atan2(x - c.x, z - c.z) - to);
    const e = [[half, wide], [half, -wide], [-half, wide], [-half, -wide]].map(([l, w]) => see(m.x + f.x * l + f.z * w, m.z + f.z * l - f.x * w)), left = Math.min(...e), right = Math.max(...e), post = see(spot.x, spot.z), r = 0.36 / Math.hypot(c.x - spot.x, c.z - spot.z);
    return { to, gap: Math.max(post - r - right, left - post - r), lo: Math.min(left, post - r), hi: Math.max(right, post + r) }; // angles from the way to the middle
  }
  /** Side-on to the animal where it eats, with the Fertobot clear of its body in the same picture if it is near. */
  #plan(a) {
    const sp = a.sp, h = sp.height * a.scale, front = sp.muzzle[1] + (sp.trunk ? 0.6 : 0), back = sp.tail[0][1], centre = ((front + back) / 2) * a.scale, body = { half: ((front - back) / 2) * a.scale + 0.15, wide: sp.girth * a.scale };
    // Until it stands there: facing into the field, with the middle of its zone in reach of its mouth
    const here = a.state !== 'enter', f = here ? a.forward : a.into, short = a.reach - centre, m = here ? a.world(0, centre) : { x: a.zone.x - f.x * short, z: a.zone.z - f.z * short }; m.y = 0;
    const spot = a.near, away = V(m.x - spot.x, 0, m.z - spot.z), eye = here && this.animal === a ? this.camera.position.clone().sub(m) : away, side = Math.sign(f.z * eye.x - f.x * eye.z) || 1, u = V(f.x, 0, f.z), s = V(f.z * side, 0, -f.x * side), far = Math.hypot(away.x, away.z) > FAR; // stay on your side of it; at first, the side away from the Fertobot
    const at = (phi, d) => V().addScaledVector(s, Math.cos(phi) * d).addScaledVector(u, Math.sin(phi) * d), across = this.across, near = Math.max(2.6 + 2 * h, (body.half * 1.3) / Math.tan(across / 2));
    if (outside(m.x + s.x * near, m.z + s.z * near) > 3.2) s.negate(); // not from inside the neighbours' maize
    this.shot = { body, centre, h, at, spot }; let phi = 0.25, D = near, middle = 0, fits = far;
    for (let i = 0; i < 54 && !fits; i++) { // swing to either side; if they do not fit together, step back and try again
      const n = i % 18, far = near * (1 + 0.17 * Math.floor(i / 18)), swing = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 0.09, q = this.#lie(at(swing, far).add(m), m, f);
      if (q.gap > 0.05 && q.hi - q.lo < across * 0.92) { fits = true; phi = swing; D = far; middle = (q.lo + q.hi) / 2; }
    }
    const c = at(phi, D), look = Math.atan2(-c.x, -c.z) + middle; Object.assign(this.shot, { phi, D, off: V(c.x + Math.sin(look) * D, 0, c.z + Math.cos(look) * D) });
    if (this.animal !== a) { this.animal = a; this.watch = null; this.poor = this.rest = 0; const now = a.world(0, centre); this.ref.set(now.x, 0, now.z); }
    return fits;
  }
  /** Go round it if its body hides the Fertobot, if the Fertobot is no longer in the picture, if all you see is its back end, or if you
   *  have come into the maize. Not while it is on its way somewhere: then you just walk along. */
  #settle(a, dt) {
    const c = this.camera.position, t = this.orbit.target; this.rest -= dt; if (a.state === 'enter' || this.flight) return;
    const lost = hidden(c), busy = !lost && ['roam', 'sent', 'dash'].includes(a.state), q = this.#lie(c, a.world(0, this.shot.centre), a.forward), turn = wrap(q.to - Math.atan2(t.x - c.x, t.z - c.z)), f = a.forward, behind = f.x * Math.sin(q.to) + f.z * Math.cos(q.to) > 0.88, good = !lost && !behind && (a.distance > FAR || (q.gap > 0 && Math.max(q.hi + turn, -q.lo - turn) < this.across / 2));
    if (busy) return; this.poor = good ? 0 : this.poor + dt; if (this.poor < (lost ? 0.2 : 1.5) || (this.rest > 0 && !lost)) return; this.rest = 7;
    const { shot } = this; if (this.#plan(a)) this.#glide(); else this.shot = shot; // nothing better: stay
  }
  /** Walk along with the animal: from behind and beside it on the path, side-on once it is in the crop. */
  #aim(dt) {
    const { animal: a, shot, ref, want, step } = this, m = a.world(0, shot.centre); step.copy(ref); ref.lerp(this.v.set(m.x, 0, m.z), 1 - Math.exp(-dt * 2.6)); step.subVectors(ref, step);
    const left = (a.zone.x - ref.x) * a.way.x + (a.zone.z - ref.z) * a.way.z, k = a.state === 'enter' ? smooth(1 - clamp((left - 0.8) / 3.5, 0, 1)) : 1, c = shot.at(mix(0.72, shot.phi, k), shot.D * mix(0.85, 1, k));
    want.p.copy(ref).add(c).setY(1 + 0.6 * shot.h + 1.8 * k * this.more); want.t.copy(ref).addScaledVector(shot.off, k).setY(0.52 * shot.h + (this.aspect < 1.1 ? 0.08 * shot.D : 0)); return step;
  }
  /** Watch an animal go: from behind the Fertobot, or from where you are if that is too far away. */
  #seeOff(a, dt) {
    const { want, camera } = this, spot = this.watch?.spot ?? a.near, to = a.bearing(spot), edge = FIELD.x0 - 3.1; let w = this.watch;
    if (!w) { // pass on the side you are already on
      w = this.watch = { to, spot, stay: a.distance > FAR, side: Math.sign((camera.position.x - spot.x) * Math.cos(to) - (camera.position.z - spot.z) * Math.sin(to)) || 1 }; if (w.stay) want.p.copy(camera.position); else if (this.auto) this.#glide(1.7);
    }
    if (w.stay) { want.t.lerp(this.v.set(a.x, 0.52 * a.sp.height, a.z), 1 - Math.exp(-dt * 3)); return; }
    w.to += wrap(to - w.to) * (1 - Math.exp(-dt * 2)); const k = clamp(1.2 / this.aspect, 1, 1.8), fx = Math.sin(w.to), fz = Math.cos(w.to), ahead = Math.min(a.distanceTo(spot.x, spot.z), 5);
    want.t.set(spot.x + fx * ahead, 0.8, spot.z + fz * ahead); want.p.set(clamp(spot.x + (fz * 1.5 * w.side - fx * 3.4) * k, edge, 2 * FIELD.x0 + FIELD.size - edge), 0.8 + 1.4 * k + 1.2 * this.more, spot.z + (-fx * 1.5 * w.side - fz * 3.4) * k); // not in the maize
  }
  #track(dt) {
    const { camera, orbit, world } = this, a = this.animal; if (!a) return;
    if (gone(a)) {
      const other = world.herd.list.findLast((b) => !gone(b)); if (other) { this.#plan(other); if (this.auto) this.#glide(); this.#aim(0); return; }
      if (world.herd.list.includes(a)) this.#seeOff(a, dt);
      else if ((this.empty += dt) > 1.2) { if (this.auto) this.set('front'); else { this.animal = null; this.onChange(''); } }
      return;
    }
    const moved = this.#aim(dt); if (this.auto) this.#settle(a, dt); else { camera.position.add(moved); orbit.target.add(moved); }
  }

  /** Moves the camera on and returns the one to draw with. */
  update(dt) {
    const { camera, eye, orbit, want } = this;
    if (this.name === 'eye') { const { lens } = this.bots.chosen; lens.getWorldPosition(eye.position); lens.getWorldQuaternion(eye.quaternion); eye.rotateY(Math.PI); eye.updateMatrixWorld(); return eye; }
    if (this.name === 'animals') this.#track(dt);
    if (this.flight) { // swing round what you look at, not through it
      const f = this.flight; f.k = Math.min(1, f.k + dt / f.time); const k = smooth(f.k), a = V().subVectors(f.p, f.t), b = V().subVectors(want.p, want.t), from = Math.atan2(a.x, a.z), turn = from + wrap(Math.atan2(b.x, b.z) - from) * k, r = mix(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z), k);
      orbit.target.lerpVectors(f.t, want.t, k); camera.position.set(orbit.target.x + Math.sin(turn) * r, orbit.target.y + mix(a.y, b.y, k), orbit.target.z + Math.cos(turn) * r); if (f.k >= 1) this.flight = null;
    } else if (this.name === 'animals' && this.auto) this.#jump();
    orbit.update(); camera.position.y = Math.max(camera.position.y, 0.12); camera.updateMatrixWorld(); return camera;
  }
}
