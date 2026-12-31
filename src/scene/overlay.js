// Notes drawn over the scene: arrows for the wind's push, the number of each Fertobot and its buzzer, a button at the camera
// of the one you have chosen, the animal you lead and where it goes, and what the AI finds in the camera's picture.
import * as THREE from 'three';
import { GUARD } from '../config.js';
import { PANEL_Y } from '../physics/post.js';

const UP = new THREE.Vector3(0, 1, 0), RED = [1.5, 0.13, 0.02], v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Vector3();

export class Overlay {
  /** `hidden`: gives the animal that you go along with, while the crop hides it from you. */
  constructor({ scene, holder, world, animals, bots, frame, button, hidden }) {
    Object.assign(this, { scene, holder, world, animals, bots, frame, button, hidden, showForces: true, showFinds: true, boxes: new Map(), tags: [] });
    const arrow = () => {
      const m = new THREE.MeshBasicMaterial({ fog: false }), g = new THREE.Group(), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 16).translate(0, 0.5, 0), m), tip = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.09, 24).translate(0, 0.045, 0), m);
      g.add(rod, tip); g.visible = false; scene.add(g); return { g, m, rod, tip, F: new THREE.Vector3(), at: new THREE.Vector3(), label: this.#span('force') };
    };
    this.arrows = { panel: arrow(), pipe: arrow() }; this.led = this.#span('tag over'); this.goal = this.#span('tag over goal');
  }
  #span(name) { const s = document.createElement('span'); s.className = name; s.hidden = true; this.holder.append(s); return s; }

  /** Put a label beside a point of the scene; one of the class `over` stands above it and points at it. */
  #pin(label, at, cam, text) {
    v.copy(at).project(cam); const W = this.holder.clientWidth, H = this.holder.clientHeight; label.hidden = v.z > 1 || Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02; if (label.hidden) return;
    if (text !== undefined && label.textContent !== text) label.textContent = text; const over = label.classList.contains('over'), w0 = label.offsetWidth, h0 = label.offsetHeight, x = Math.min(W - w0 - 6, Math.max(6, (v.x * 0.5 + 0.5) * W + (over ? -w0 / 2 : 9))), y = Math.min(H - h0 - 6, Math.max(6, (0.5 - v.y * 0.5) * H - (over ? h0 + 8 : 13)));
    label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  }

  /** Before drawing: arrows are part of the scene. 1 metre stands for 100 newtons. */
  arrange(dt, eye, exposure) {
    const { post } = this.world;
    for (const [name, a] of Object.entries(this.arrows)) {
      const F = post.forces[name]; a.F.lerp(v.set(F.x, F.y, F.z), 1 - Math.exp(-dt * 5)); const N = (a.N = a.F.length()); a.on = N > (a.on ? 0.7 : 1.2); a.g.visible = this.showForces && !eye && a.on; if (!a.g.visible) continue; // too weak to matter below about 1 N
      const p = post.place({ x: 0, y: name === 'panel' ? PANEL_Y : post.forces.pipeY, z: 0 }), L = Math.max(0.05, N / 100); a.g.position.set(p.x, p.y, p.z); a.g.quaternion.setFromUnitVectors(UP, v.copy(a.F).normalize()); a.rod.scale.y = L; a.tip.position.y = L; a.at.copy(v).multiplyScalar(L + 0.1).add(a.g.position); a.m.color.setRGB(...RED.map((c) => c / exposure), THREE.LinearSRGBColorSpace);
    }
  }

  /** After drawing: labels on top of the picture. */
  update(cam, eye) {
    const { world, button } = this;
    for (const [name, a] of Object.entries(this.arrows)) if (a.g.visible) this.#pin(a.label, a.at, cam, `Wind on ${name} ${a.N < 10 ? a.N.toFixed(1) : a.N.toFixed(0)} N`); else a.label.hidden = true;
    const { tags } = this, many = world.bots.length > 1; while (tags.length > world.bots.length) tags.pop().remove(); while (tags.length < world.bots.length) tags.push(this.#span('tag'));
    world.bots.forEach(({ guard: g, post }, i) => {
      const t = tags[i]; if (eye || !(many || g.ringing)) { t.hidden = true; return; } const p = post.place({ x: 0, y: PANEL_Y + 0.1, z: 0 }), text = [many && i + 1, g.ringing && 'Buzzer on'].filter(Boolean).join(': ');
      t.classList.toggle('buzz', g.ringing); t.classList.toggle('beep', g.ringing && g.beeps); this.#pin(t, w.set(p.x, p.y, p.z), cam, text);
    });
    const { picked } = world.herd, a = eye ? null : picked ?? this.hidden(), to = a && a === picked && a.going ? a.home : null; if (a) this.#pin(this.led, w.set(a.x, a.sp.height * a.scale + 0.12, a.z), cam, a.home || a !== picked ? world.herd.name(a) : `${world.herd.name(a)}: click where it should go`); else this.led.hidden = true;
    if (to) this.#pin(this.goal, w.set(to.x, 0.9 * world.crop.is.height, to.z), cam, 'Goes here'); else this.goal.hidden = true;
    // The camera button stands beside the lens, while you can see the lens
    const { lens } = this.bots.chosen; lens.getWorldPosition(v); lens.getWorldDirection(w); const off = v.distanceTo(cam.position); button.hidden = eye || off > 12 || w.dot(q.subVectors(cam.position, v)) < 0.15 * off; if (button.hidden) return;
    v.project(cam); const W = this.holder.clientWidth, H = this.holder.clientHeight, x = (v.x * 0.5 + 0.5) * W, y = (0.5 - v.y * 0.5) * H; button.hidden = v.z > 1 || x < 0 || x > W || y < 0 || y > H; if (!button.hidden) button.style.transform = `translate(${(x - button.offsetWidth - 14 - 60 / off).toFixed(1)}px,${(y - button.offsetHeight / 2).toFixed(1)}px)`;
  }

  /** Boxes round what the AI finds, in the camera's picture. */
  finds(footage) {
    const { world, animals, frame, boxes } = this, { guard, herd } = world, seen = this.showFinds && footage.live && guard.state === 'watching' ? guard.seen : [];
    for (const [id, b] of boxes) if (!seen.some((s) => s.id === id)) { b.remove(); boxes.delete(id); }
    for (const s of seen) {
      const a = herd.list.find((q) => q.id === s.id), q = a && animals.outline(a, footage.eye, footage.where); let b = boxes.get(s.id); if (!q) { b?.remove(); boxes.delete(s.id); continue; }
      if (!b) { b = document.createElement('div'); b.className = 'box'; b.append(document.createElement('i')); frame.append(b); boxes.set(s.id, b); }
      const { x, y, k } = footage.zoom, edge = (t) => Math.min(1, Math.max(0, t)), px = (t) => edge((edge(t * 0.5 + 0.5) - x) * k + 0.5) * 100, py = (t) => edge(0.5 - (edge(t * 0.5 + 0.5) - y) * k) * 100, [l, r, t, o] = [px(q[0]), px(q[2]), py(q[3]), py(q[1])]; b.hidden = r - l < 0.2 || o - t < 0.2;
      b.style.cssText = `left:${l}%;top:${t}%;width:${r - l}%;height:${o - t}%`; b.classList.toggle('weak', s.sure < GUARD.minConfidence); b.classList.toggle('high', t < 7); const text = `${s.name} ${Math.round(s.sure * 100)}%`; if (b.firstChild.textContent !== text) b.firstChild.textContent = text;
    }
  }
}
