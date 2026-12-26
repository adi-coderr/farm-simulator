// Notes drawn over the scene: arrows for the wind's push, the buzzer, and what the AI finds in the Fertobot's picture.
import * as THREE from 'three';
import { GUARD } from '../config.js';
import { PANEL_Y } from '../physics/post.js';

const UP = new THREE.Vector3(0, 1, 0), RED = [1.5, 0.13, 0.02], v = new THREE.Vector3(), w = new THREE.Vector3();

export class Overlay {
  constructor({ scene, holder, world, animals }) {
    Object.assign(this, { scene, holder, world, animals, showForces: true, boxes: new Map() });
    const arrow = () => {
      const m = new THREE.MeshBasicMaterial({ fog: false }), g = new THREE.Group(), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 16).translate(0, 0.5, 0), m), tip = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.09, 24).translate(0, 0.045, 0), m);
      g.add(rod, tip); g.visible = false; scene.add(g); return { g, m, rod, tip, F: new THREE.Vector3(), at: new THREE.Vector3(), label: this.#span('force') };
    };
    this.arrows = { panel: arrow(), pipe: arrow() }; this.buzz = this.#span('buzz'); this.buzz.textContent = 'Buzzer on'; this.frame = document.createElement('div'); this.frame.className = 'frame'; this.frame.hidden = true; holder.append(this.frame);
  }
  #span(name) { const s = document.createElement('span'); s.className = name; s.hidden = true; this.holder.append(s); return s; }

  /** Put a label beside a point of the scene. */
  #pin(label, at, cam, text) {
    v.copy(at).project(cam); const W = this.holder.clientWidth, H = this.holder.clientHeight; label.hidden = v.z > 1 || Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02; if (label.hidden) return;
    if (text !== undefined && label.textContent !== text) label.textContent = text; const x = Math.min(W - label.offsetWidth - 6, Math.max(6, (v.x * 0.5 + 0.5) * W + 9)), y = Math.min(H - label.offsetHeight - 6, Math.max(6, (0.5 - v.y * 0.5) * H - 13));
    label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  }

  /** Before drawing: arrows are part of the scene. 1 metre stands for 100 newtons. */
  arrange(dt, eye, exposure) {
    const { post } = this.world;
    for (const [name, a] of Object.entries(this.arrows)) {
      const F = post.forces[name]; a.F.lerp(v.set(F.x, F.y, F.z), 1 - Math.exp(-dt * 12)); const N = (a.N = a.F.length()); a.on = N > (a.on ? 0.7 : 1.2); a.g.visible = this.showForces && !eye && a.on; if (!a.g.visible) continue; // too weak to matter below about 1 N
      const p = post.place({ x: 0, y: name === 'panel' ? PANEL_Y : post.forces.pipeY, z: 0 }), L = Math.max(0.05, N / 100); a.g.position.set(p.x, p.y, p.z); a.g.quaternion.setFromUnitVectors(UP, v.copy(a.F).normalize()); a.rod.scale.y = L; a.tip.position.y = L; a.at.copy(v).multiplyScalar(L + 0.1).add(a.g.position); a.m.color.setRGB(...RED.map((c) => c / exposure), THREE.LinearSRGBColorSpace);
    }
  }

  /** After drawing: labels and boxes on top of the picture. */
  update(cam, eye) {
    const { world, animals, frame, boxes } = this, { guard, post, herd } = world;
    for (const [name, a] of Object.entries(this.arrows)) if (a.g.visible) this.#pin(a.label, a.at, cam, `Wind on ${name} ${a.N < 10 ? a.N.toFixed(1) : a.N.toFixed(0)} N`); else a.label.hidden = true;
    if (guard.ringing && !eye) { const p = post.place({ x: 0, y: PANEL_Y + 0.1, z: 0 }); this.#pin(this.buzz, w.set(p.x, p.y, p.z), cam); this.buzz.classList.toggle('beep', guard.beeps); } else this.buzz.hidden = true;
    frame.hidden = !eye; if (!eye) return;
    const W = this.holder.clientWidth, H = this.holder.clientHeight, h = Math.min(H, (W * 3) / 4), x0 = (W - (h * 4) / 3) / 2, y0 = (H - h) / 2; frame.style.cssText = `left:${x0}px;top:${y0}px;width:${(h * 4) / 3}px;height:${h}px`;
    for (const [id, b] of boxes) if (guard.state !== 'watching' || !guard.seen.some((s) => s.id === id)) { b.remove(); boxes.delete(id); }
    if (guard.state === 'watching') for (const s of guard.seen) {
      const a = herd.list.find((q) => q.id === s.id), q = a && animals.outline(a, cam); let b = boxes.get(s.id); if (!q) { b?.remove(); boxes.delete(s.id); continue; }
      if (!b) { b = document.createElement('div'); b.className = 'box'; b.append(document.createElement('i')); frame.append(b); boxes.set(s.id, b); } const px = (t) => Math.min(W - x0, Math.max(x0, (t * 0.5 + 0.5) * W)) - x0, py = (t) => Math.min(H - y0, Math.max(y0, (0.5 - t * 0.5) * H)) - y0;
      b.style.cssText = `left:${px(q[0])}px;top:${py(q[3])}px;width:${px(q[2]) - px(q[0])}px;height:${py(q[1]) - py(q[3])}px`; b.classList.toggle('weak', s.sure < GUARD.minConfidence); const text = `${s.name} ${Math.round(s.sure * 100)}%`; if (b.firstChild.textContent !== text) b.firstChild.textContent = text;
    }
  }
}
