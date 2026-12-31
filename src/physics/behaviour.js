// What an animal decides to do, moment by moment. There is no fixed pattern: how long it eats at one plant, when it looks
// up and at what, where it goes next and whether it scratches, digs or takes fright are all drawn at random, round averages
// of its species (`ways` in animals/species.js) and of the one animal (`temper`). Each time is drawn once, when something
// begins, so the behaviour is the same however many pictures a second are drawn.
import { intakeRate, walkSpeed } from './animals.js';
import { FIELD, groundHeight, outside } from './land.js';

const TAU = 2 * Math.PI, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = (a) => a - TAU * Math.round(a / TAU);
const bell = (r) => (r() + r() + r() - 1.5) * 2; // random, mean 0, standard deviation 1, never beyond 3
/** A time or a distance near `mid`: half of them shorter, half longer, a few much longer. */
const about = (r, mid, spread = 0.5) => mid * Math.exp(spread * bell(r));
/** Seconds until something that happens `perMinute` times a minute, at no particular moment. */
const until = (r, perMinute) => (perMinute > 0 ? (-60 / perMinute) * Math.log(1 - r()) : Infinity);
const toward = (a, p) => Math.atan2(p.x - a.x, p.z - a.z), far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
const FULL = 0.86; // share of a plant that can be eaten; the rest is stalk
const TRUNKFUL = [0.1, 0.35]; // kilograms that an elephant takes at a time: several small plants together, or as much as it can tear off a big one (est.)
const NOTICE = 11; // metres from which an animal may walk over to look at the Fertobot

/** No two are alike: one is bold and one careful, one restless and one slow. */
export function temper(a) {
  const r = a.rnd, w = a.sp.ways; a.bold = Math.exp(0.3 * bell(r)); a.lively = Math.exp(0.22 * bell(r)); a.pace = 1 + 0.06 * bell(r);
  a.next = { look: 5 + until(r, w.looks), groom: until(r, w.groom), root: until(r, w.root), rest: until(r, w.rest), jump: 20 + until(r, w.jump), visit: about(r, 25) };
  a.lookFor = 0; a.gaze = null; a.gazeFor = 0; a.idle = 0; a.halt = false; a.patchFor = about(r, w.patch); a.stayFor = 0; a.pause = null; a.lick = 0; a.nose = false; a.fed = 99; a.tries = 0;
  a.stray = a.strayTo = 0; a.haste = a.hasteTo = 1; a.strayFor = 0; a.aim = { ...a.feed }; a.salt = r() * 100;
}
const gone = (a) => a.state === 'flee' || a.state === 'leave';
const go = (a, state) => { a.state = state; a.t = 0; if (a.lookFor <= 0) a.gaze = null; };
const mates = (herd, a, within) => herd.list.filter((b) => b !== a && b.key === a.key && !gone(b) && far(a, b) < within);

/** One step of the mind: what it does now, how fast and which way it wants to go, and how high it holds its head. */
export function think(herd, a, dt, world, grip) {
  const r = a.rnd; a.fed += dt; a.fear = Math.max(0, a.fear - dt * 0.25); a.lick = 0; if (a.carry && a.state !== 'eat') a.carry = Math.max(0, a.carry - dt * 0.4); // called away from its food: it finishes what its trunk holds
  if (!gone(a)) urges(herd, a, dt, world);
  const act = { enter, walk, eat, roam, sent: roam, visit, root, groom, rest, dash, flee: away, leave: away }[a.state](herd, a, dt, world) ?? {};
  let { speed = 0, want = a.heading, head = 1, straight = 0 } = act;
  // Looking up: the head rises, and on its way somewhere it often stops
  if (a.lookFor > 0 && !gone(a) && a.state !== 'dash') { head = 1; if (a.halt) { speed = 0; want = a.heading; if (a.gaze && a.state !== 'eat' && a.state !== 'enter') { const off = wrap(toward(a, a.gaze) - a.heading); if (Math.abs(off) > 1.2) want = a.heading + off; } } }
  // Nobody walks along a ruler: pace and direction drift
  a.strayFor -= dt; if (a.strayFor < 0) { a.strayFor = 0.8 + 2.6 * r(); a.strayTo = 0.2 * bell(r); a.hasteTo = 1 + 0.13 * bell(r); }
  a.stray += (a.strayTo - a.stray) * (1 - Math.exp(-dt * 1.2)); a.haste += (a.hasteTo - a.haste) * (1 - Math.exp(-dt * 1.2));
  if (speed > 0) { want += a.stray * (1 - straight); speed *= a.pace * a.haste; }
  if (a.distance < a.sp.girth + 2.6) { const { near } = a, side = Math.abs(wrap(want - a.heading)), at = Math.abs(wrap(toward(a, near) - a.heading)); if (side > 0.35 && at < 1.7) speed *= clamp(1.35 - side, 0.3, 1); } // turning close to a Fertobot: slowly, so as not to swing into it
  a.headUp += clamp(head - a.headUp, -dt * 1.6, dt * (a.fear > 0.05 || gone(a) || a.state === 'dash' ? 3.6 : 2.2));
  // Where its nose is, or would be if it put its head down: ahead of it, low over the ground
  if (!act.aim) { const p = a.world(0.1 * Math.sin(a.t * 0.9 + a.salt), a.reach * 0.96); a.aim.x = p.x; a.aim.z = p.z; a.aim.y = groundHeight(p.x, p.z, herd.spots) + (a.nose ? 0.05 : 0.3); }
  const k = 1 - Math.exp(-dt * 6); for (const c of ['x', 'y', 'z']) a.feed[c] += (a.aim[c] - a.feed[c]) * k;
  a.drive(dt, speed, want, grip);
}

/** Things that come over it now and then, whatever it is doing. */
function urges(herd, a, dt, world) {
  const r = a.rnd, w = a.sp.ways, n = a.next, settled = ['eat', 'walk', 'roam', 'root', 'groom', 'rest'].includes(a.state), rain = clamp((world.now.rain - 6) / 20, 0, 1), full = a.sp.trunk && a.state === 'eat' && a.bite > 0.05 && a.bite < 0.9; // its trunk is busy
  for (const k in n) if (k === 'visit' || (settled && (k === 'look' || a.eatenKg > 0))) n[k] -= dt * (k === 'rest' ? 1 + 6 * rain : k === 'jump' ? 1 + clamp(world.gust.u - 1.5, 0, 3) : 1); // it comes in hungry, and eats first; heavy rain makes it stand still, a gust in the leaves makes it jumpy
  // Eyes: held on one thing for a moment, then on another
  a.gazeFor -= dt; const was = a.lookFor; a.lookFor = Math.max(0, was - dt);
  if (a.lookFor > 0) { if (a.gazeFor < 0) { a.gaze = something(herd, a); a.gazeFor = 0.7 + 2.6 * r(); } } else {
    if (a.gaze && a.fear <= 0.05 && a.state !== 'visit') { a.gaze = null; a.gazeFor = 0; } if (a.gazeFor < 0) { a.idle = 0.16 * bell(r); a.gazeFor = 1 + 4 * r(); }
    if (settled && n.look < 0 && !full) lookUp(herd, a, about(r, w.gaze / Math.sqrt(a.bold), 0.55));
  }
  if (a.fear > 0.05) a.gaze = a.alarm ?? a.near;
  if (!settled || a.lookFor > 0 || full) return;
  if (n.jump < 0) { n.jump = until(r, w.jump); if (r() < 1 / (1 + mates(herd, a, 10).length)) startle(herd, a, a.world(6 * bell(r), 6 * bell(r))); return; } // one alarm serves the whole group
  if (['groom', 'rest', 'root'].includes(a.state)) return;
  for (const k of ['groom', 'root', 'rest']) if (n[k] < 0) {
    n[k] = until(r, w[k] * a.lively); if (k === 'root' && a.distance < a.reach + 0.8) continue;
    a.plant = -1; a.pause = { for: about(r, { groom: 4.5, root: 9, rest: 15 }[k]), side: r() < 0.5 ? -1 : 1, x: a.x, z: a.z, next: 0 }; go(a, k); return;
  }
}

/** Lifts its head. Others of its kind close by often look up too. In company each one looks less. */
export function lookUp(herd, a, seconds, at = null, echo = true) {
  const r = a.rnd, company = mates(herd, a, 10); a.lookFor = Math.max(a.lookFor, Math.min(seconds, 25)); a.gaze = at ?? something(herd, a); a.gazeFor = 0.8 + 2.6 * r(); a.halt = r() < 0.7;
  a.next.look = 1.5 + a.lookFor + until(r, 60 / Math.max(3, 60 / ((a.sp.ways.looks / a.bold) * (company.length ? 0.6 : 1)) - a.lookFor - 1.5));
  if (echo) for (const b of company) if (b.lookFor <= 0 && r() < 0.3 / Math.sqrt(company.length)) { const from = a.gaze; b.cue = { in: 0.3 + 0.9 * r(), at: from }; }
}
/** What catches its eye: the Fertobot, another animal, the way it came in, or nothing you could name. */
function something(herd, a) {
  const r = a.rnd, d = a.distance, others = herd.list.filter((b) => b !== a && far(a, b) < 15), w = [d < 5 ? 1.6 : d < 12 ? 0.9 : 0.1, others.length ? 0.9 : 0, a.gate ? 0.5 : 0, 2.2]; let k = r() * w.reduce((s, q) => s + q, 0), i = 0; while (i < 3 && (k -= w[i]) > 0) i++;
  return i === 0 ? a.near : i === 1 ? others[Math.floor(r() * others.length)] : i === 2 ? a.gate : (() => { const t = a.heading + 2.4 * (r() - 0.5); return { x: a.x + 9 * Math.sin(t), z: a.z + 9 * Math.cos(t) }; })();
}

/** Something made it jump: a few quick strides away from it, then it stands and stares. Its own kind follow. */
export function startle(herd, a, from, spread = true) {
  const r = a.rnd, base = Math.atan2(a.x - from.x, a.z - from.z); let best = null, score = -Infinity;
  for (let i = 0; i < 8; i++) { const t = base + 0.5 * bell(r), d = 3 + 5 * r(), p = inside(a.x + Math.sin(t) * d, a.z + Math.cos(t) * d), s = Math.min(far(a, p), 6) + 8 * Math.min(past(herd, a, p) - a.sp.girth - 0.9, 0) + herd.list.reduce((q, b) => q + (b === a ? 0 : 2 * Math.min(passes(a, p, b) - a.sp.girth - b.sp.girth - 0.4, 0)), 0); if (s > score) { score = s; best = p; } }
  a.plant = -1; a.goal = best; a.scare = { x: from.x, z: from.z }; go(a, 'dash');
  if (spread) for (const b of mates(herd, a, 9)) if (r() < 0.6 && b.state !== 'enter' && b.state !== 'dash') startle(herd, b, from, false); else lookUp(herd, b, 3 + 3 * r(), a, false);
}
export const inside = (x, z, m = 1.5) => ({ x: clamp(x, FIELD.x0 + m, FIELD.x0 + FIELD.size - m), z: clamp(z, FIELD.z0 + m, FIELD.z0 + FIELD.size - m) });
/** How near the straight way from a to b comes to p. */
export const passes = (a, b, p) => { const dx = b.x - a.x, dz = b.z - a.z, k = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(a.x + dx * k - p.x, a.z + dz * k - p.z); };
/** How near it comes to any Fertobot. */
const past = (herd, a, b) => Math.min(...herd.spots.map((s) => passes(a, b, s)));

/** You have sent it somewhere, or put it there: that is where it eats from now on. */
export function lead(a, home, state) { a.home = a.zone = home; a.patchFor = about(a.rnd, a.sp.ways.patch); a.plant = -1; a.tries = a.lookFor = 0; a.nose = false; go(a, state); }

/** Enough of this part of the field: off to another one, or first over to that strange post. */
function moveOn(herd, a) {
  const r = a.rnd, w = a.sp.ways; a.plant = -1; a.tries = 0;
  if (!a.home && a.distance < NOTICE && a.next.visit < 0 && r() < w.curious * a.bold && !herd.list.some((b) => b.state === 'visit')) { a.next.visit = about(r, 80); a.pause = { for: about(r, 5) }; go(a, 'visit'); return; }
  a.zone = elsewhere(herd, a); a.patchFor = about(r, w.patch / a.lively); a.nose = r() < w.sniff; go(a, 'roam');
}
/** The next place to eat: roughly onward, where the crop still stands, near its own kind, not on top of anybody, seldom far from the edge. One that you have led somewhere stays round that place until it has eaten everything there. */
export function elsewhere(herd, a) {
  const r = a.rnd, w = a.sp.ways, kind = mates(herd, a, 60), { home } = a; let best = null, score = -Infinity;
  if (home) {
    for (let i = 0; i < 14; i++) {
      const t = TAU * r(), d = (1 + a.reach) * Math.sqrt(r()), p = inside(home.x + Math.sin(t) * d, home.z + Math.cos(t) * d), left = herd.crop.fresh(p.x, p.z); if (left < 0.2 || herd.spots.some((s) => far(p, s) < a.sp.girth + 1.8)) continue;
      const s = left + 0.4 * r() - 0.05 * far(p, a) + herd.list.reduce((q, b) => q - (b === a ? 0 : Math.max(0, 1 - far(p, b) / (a.reach + b.reach))), 0); if (s > score) { score = s; best = p; }
    }
    if (best) return best; a.home = null;
  }
  for (let i = 0; i < 14; i++) {
    const t = a.heading + 1.1 * bell(r), d = about(r, w.roam, 0.45), p = inside(a.x + Math.sin(t) * d, a.z + Math.cos(t) * d), post = Math.min(...herd.spots.map((s) => far(p, s))); if (post < a.sp.girth + 1.8 || (i < 10 && far(a, p) < 2)) continue;
    let s = 0.9 * r() + 2.5 * herd.crop.fresh(p.x, p.z) - 0.07 * Math.max(0, -outside(p.x, p.z) - 6) + 1.5 * Math.min(past(herd, a, p) - a.sp.girth - 1, 0);
    for (const b of herd.list) if (b !== a) { const room = 0.8 * (a.sp.reach + b.sp.reach); s -= 2 * Math.max(0, 1 - Math.min(far(p, b), far(p, b.zone)) / room); }
    if (kind.length) s -= 0.22 * Math.max(0, Math.min(...kind.map((b) => far(p, b))) - w.near);
    if (s > score) { score = s; best = p; }
  }
  const { near } = a; return best ?? inside(a.x + (a.x - near.x), a.z + (a.z - near.z), 2);
}

/** A plant to go to: near, in reach and ahead, in this part of the field, not another animal's. Never quite the same choice twice. */
function choose(herd, a) {
  const c = herd.crop, claimed = new Set(herd.list.filter((b) => b !== a).map((b) => b.plant)); a.salt = a.rnd() * 100;
  return c.pick((i) => {
    if (c.eaten[i] > 0.7 || c.flat[i] > 0.75 || i === a.last || claimed.has(i)) return Infinity;
    const dx = c.x[i] - a.x, dz = c.z[i] - a.z, d = Math.hypot(dx, dz); if (c.post[i] < a.sp.girth + 1.1 || d < a.reach * 0.7) return Infinity; // not between its own feet
    const angle = Math.abs(wrap(Math.atan2(dx, dz) - a.heading)), zone = Math.hypot(c.x[i] - a.zone.x, c.z[i] - a.zone.z), whim = Math.sin(i * 12.9898 + a.salt) * 43758.5453;
    let crowd = 0; for (const b of herd.list) if (b !== a) crowd += Math.max(0, 1 + a.sp.girth * 3 - Math.hypot(c.x[i] - b.x, c.z[i] - b.z));
    return Math.abs(d - a.reach) + angle * 0.7 + Math.max(0, zone - 1.6) * 1.2 + crowd * 2 + (a.state === 'enter' ? zone * 3 : 0.9 * (whim - Math.floor(whim)));
  });
}

/** Along the path to the entry point, a look at the field from its edge, and in. */
function enter(herd, a, dt) {
  const r = a.rnd, w = a.sp.ways, onPath = outside(a.x, a.z) > 0.2; if (a.home && !onPath) { lead(a, a.home, 'sent'); return {}; } // in the field: on to the place you chose for it
  const gap = (a.zone.x - a.x) * a.way.x + (a.zone.z - a.z) * a.way.z;
  if (onPath && gap > 1.6) return { speed: walkSpeed(a.hip, 0.32), want: Math.atan2(a.way.x, a.way.z) + steer(herd, a, Math.atan2(a.way.x, a.way.z)), straight: 0.7 };
  if (onPath && a.edge === undefined && gap < 0.9) { // the first one stops to see whether it is safe; those that follow hardly do
    a.edge = Math.min(9, about(r, (w.edge / a.bold) * (herd.list.some((b) => b !== a && outside(b.x, b.z) < 0 && !gone(b)) ? 0.4 : 1))); a.gate = { x: a.x, z: a.z }; a.lookFor = a.edge; a.gaze = r() < 0.5 && a.distance < 14 ? a.near : a.zone; a.gazeFor = 0.8 + 1.5 * r();
  }
  if (a.edge > 0) { a.edge -= dt; return { want: toward(a, a.zone) }; }
  if (!onPath && far(a, a.zone) < a.reach + 1.2 && (a.linger = (a.linger ?? 0) + dt) > 6) { go(a, 'walk'); a.patchFor = -1; a.plant = -1; return {}; } // it cannot get at a plant here: on to another part
  return walk(herd, a, dt);
}

/** To the plant it has chosen, with its nose down if it is only a step or two. */
function walk(herd, a) {
  const c = herd.crop, first = a.state === 'enter'; if (!first && a.patchFor < 0 && a.plant < 0) { moveOn(herd, a); return {}; }
  if (a.plant < 0 || c.eaten[a.plant] > 0.8) { a.plant = choose(herd, a); if (a.plant < 0) { herd.leave(a, 'leave'); return {}; } }
  const p = { x: c.x[a.plant], z: c.z[a.plant] }, d = far(a, p); let want = toward(a, p); const off = Math.abs(wrap(want - a.heading));
  if (d < a.reach * 0.58) { a.plant = -1; return {}; } // it has stepped over it
  if (!first && d > 5) { moveOn(herd, a); return {}; } // nothing left near by
  if (!first && a.t > 9) { a.last = a.plant; a.plant = -1; a.t = 0; if (++a.tries > 1) moveOn(herd, a); return {}; } // cannot get at it: another one
  if (d < a.reach + 0.07 && off < 0.42) { settle(herd, a); return {}; }
  const speed = d < a.reach * 0.75 && off < 0.6 ? 0 : walkSpeed(a.hip, outside(a.x, a.z) > 0.2 ? 0.32 : 0.13) * clamp((d - a.reach) / 0.5, 0, 1) * (off > 1.1 ? 0.35 : 1);
  want += steer(herd, a, want, d - a.reach); return { speed, want, head: !first && d < a.reach + 1.3 ? 0.3 : 1, straight: 1 - clamp((d - a.reach) / 2.5, 0, 1) };
}
/** Head down at a plant, for a few bites or for many. */
function settle(herd, a) { const r = a.rnd, c = herd.crop; go(a, 'eat'); a.load = clamp(c.is.kg * c.size[a.plant], ...TRUNKFUL); a.bite = 0; a.tries = 0; a.stayFor = about(r, a.sp.ways.stay, 0.65); a.jitter = [(r() - 0.5) * 0.14, (r() - 0.5) * 0.14]; }

function eat(herd, a, dt) {
  const c = herd.crop, i = a.plant, { sp, rnd: r } = a, rate = intakeRate(sp.mass * a.scale ** 3); if (i < 0) { go(a, 'walk'); return {}; }
  a.patchFor -= dt; const h = c.height(i), mouth = sp.trunk ? 9 : 0.85 * sp.muzzle[0] * a.scale, down = { head: 0, aim: true }; // a tall plant it eats at the height of its mouth
  a.aim.x = c.x[i] + a.jitter[0]; a.aim.y = c.y[i] + Math.max(Math.min(0.06, h / 2), Math.min(h * 0.72, mouth)); a.aim.z = c.z[i] + a.jitter[1];
  if (a.headUp > 0.25) return down; a.stayFor -= dt;
  if (sp.trunk) { // wraps its trunk round a plant, pulls it up and carries it to its mouth
    const before = a.bite; a.bite += (dt * rate) / a.load;
    if (before < 0.3 && a.bite >= 0.3) { const got = trunkful(c, i, a.load); a.eatenKg += got; a.carry = c.size[i] * Math.cbrt(got / (c.is.kg * c.size[i])); a.fed = 0; }
    if (before < 0.58 && a.bite >= 0.58) a.carry = 0; if (a.bite < 1) return down;
  } else {
    a.bite += (dt * sp.bites) / 60; if (a.bite < 1) return down; a.bite -= 1; a.fed = 0; a.eatenKg += c.bite(i, (rate * 60) / sp.bites);
    if (r() < 0.35) a.jitter = [(r() - 0.5) * 0.18, (r() - 0.5) * 0.18]; if (c.eaten[i] < FULL && a.stayFor > 0) return down;
  }
  // Enough of this one. The next is close enough to turn the neck to, or a step or two away
  a.last = i; if (a.patchFor < 0) { moveOn(herd, a); return {}; }
  a.plant = choose(herd, a); if (a.plant < 0) { herd.leave(a, 'leave'); return {}; }
  const p = { x: c.x[a.plant], z: c.z[a.plant] }, d = far(a, p); if (d > a.reach - 0.2 && d < a.reach + 0.1 && Math.abs(wrap(toward(a, p) - a.heading)) < 0.5) settle(herd, a); else go(a, 'walk');
  return down;
}

/** What an elephant takes at one go: the plant itself, as much of it as it can, and small ones that stand beside it. */
function trunkful(c, i, most) { let got = c.bite(i, most); for (let k = 1; k < 3 && got < most * 0.8; k++) for (const j of [i - k, i + k]) if (Math.floor(j / c.perRow) === Math.floor(i / c.perRow) && j >= 0 && c.stands(j)) got += c.bite(j, most - got); return got; }

/** Off to another part of the field, looking about or with its nose along the ground; or, brisker, to the place you sent it to. */
function roam(herd, a) {
  const d = far(a, a.zone), sent = a.state === 'sent'; if (d < Math.max(1, a.reach * 0.7) || a.t > (sent ? 120 : 25)) { go(a, 'walk'); return {}; }
  let want = toward(a, a.zone); const off = Math.abs(wrap(want - a.heading)); want += steer(herd, a, want, d);
  return { speed: walkSpeed(a.hip, sent ? 0.2 : 0.15) * (a.nose ? 0.75 : 1) * (off > 1.1 ? 0.4 : 1), want, head: a.nose ? 0.15 : 0.9, straight: d < 2 ? 0.7 : sent ? 0.4 : 0 };
}

/** Comes up to the Fertobot, a few steps at a time, and stretches its nose out to it. It does not touch it. */
function visit(herd, a, dt) {
  const spot = a.near, d = a.distance, stop = a.reach + (a.sp.trunk ? 1 : 0.6), there = d < stop + 0.2; if (a.t > 25 || a.pause.for < 0) { if (there && a.rnd() < 0.3 / a.bold) startle(herd, a, spot, false); else { a.next.visit = Math.max(a.next.visit, 20); moveOn(herd, a); } return {}; }
  a.gaze = spot; if (there) a.pause.for -= dt; const want = toward(a, spot), faces = Math.abs(wrap(want - a.heading)) < 0.7, k = there ? 0.72 : 0.5; if (faces) { a.aim.x = a.x + (spot.x - a.x) * k; a.aim.z = a.z + (spot.z - a.z) * k; a.aim.y = groundHeight(a.aim.x, a.aim.z, herd.spots) + 0.62 * a.hip; }
  const slow = Math.sin(a.t * 1.1 + a.salt) > -0.35 ? 1 : 0.15; return { speed: walkSpeed(a.hip, 0.07) * clamp((d - stop) / 0.6, 0, 1) * slow * (faces ? 1 : 0.3), want: want + steer(herd, a, want, d, spot), head: there ? 0.45 : 0.9, straight: 1, aim: faces };
}

/** A boar pushes its snout through the soil and turns plants over with it. */
function root(herd, a, dt) {
  const q = a.pause, f = a.forward; q.for -= dt; q.next -= dt; if (q.for < 0 || a.distance < a.reach + 0.6 || outside(a.x + f.x * 2, a.z + f.z * 2) > -0.4) { go(a, 'walk'); return {}; }
  const p = a.world(0.17 * Math.sin(a.t * 2.3 + a.salt), a.reach * (0.98 + 0.05 * Math.sin(a.t * 3.7))), y = groundHeight(p.x, p.z, herd.spots); a.aim.x = p.x; a.aim.z = p.z; a.aim.y = y + 0.03 + 0.05 * Math.max(0, Math.sin(a.t * 3.7));
  if (q.next < 0 && a.headUp < 0.2) { q.next = 0.5 + 0.7 * a.rnd(); herd.crop.tread(a.feed.x, a.feed.z, 0.26, 0.55, f.x, f.z); herd.mark({ x: a.feed.x, z: a.feed.z, yaw: a.heading, r: 0.08 + 0.05 * a.rnd(), depth: 0.05, round: true }); }
  const want = a.heading + 0.5 * a.stray; return { speed: 0.13 * (1 + Math.sin(a.t * 1.3 + a.salt)), want: want + steer(herd, a, want), head: 0, aim: true };
}
/** Turns its head back to lick or nibble its own side. */
function groom(herd, a, dt) { a.pause.for -= dt; if (a.pause.for < 0) go(a, 'walk'); else if (a.lookFor <= 0) a.lick = a.pause.side; return {}; }
/** Stands with its head half down and chews. In heavy rain it turns its back to the weather. */
function rest(herd, a, dt, world) {
  a.pause.for -= dt; if (a.pause.for < 0) { go(a, 'walk'); return {}; }
  const to = ((world.now.windFrom + 180) * Math.PI) / 180; return { want: world.now.rain > 6 ? Math.atan2(Math.sin(to), -Math.cos(to)) : a.heading, head: 0.62 };
}
/** Quick strides away, then a long stare back. */
function dash(herd, a) {
  const d = far(a, a.goal); if (d < 1 || a.t > 3) { a.zone = a.home ?? (d < 1 ? a.goal : inside(a.x, a.z)); go(a, a.home ? 'sent' : 'walk'); lookUp(herd, a, about(a.rnd, 5), a.scare, false); a.halt = true; return {}; }
  const want = toward(a, a.goal), off = Math.abs(wrap(want - a.heading)); return { speed: Math.min(a.sp.run * 0.55, 0.6 + 2.4 * Math.sqrt(Math.max(d - 0.7, 0))) * (off > 1 ? 0.2 : 1), want: want + steer(herd, a, want) }; // wheels round first, and slows down over its last strides
}
function away(herd, a) {
  const want = toward(a, a.exit), flee = a.state === 'flee'; a.gaze = null;
  return { speed: flee ? a.sp.run * (a.sp.trunk ? 0.8 : 1) : walkSpeed(a.hip, 0.34), want: want + steer(herd, a, want), straight: 0.4 };
}

/** Turn away from other animals that stand in the way, and find a way between the Fertobots. `go`: how far it will walk; what is beyond does not matter. `but`: one it wants to go up to. */
function steer(herd, a, want, go = Infinity, but = null) {
  let turn = 0; const f = { x: Math.sin(want), z: Math.cos(want) }, on = 2.2 + a.speed;
  for (const o of herd.list) if (o !== a) {
    const dx = o.x - a.x, dz = o.z - a.z, ahead = dx * f.x + dz * f.z, side = dx * f.z - dz * f.x, clear = 1.6 * o.sp.girth + a.sp.girth + 0.25;
    if (ahead > -0.3 && ahead < on && Math.abs(side) < clear) turn += (side > 0 ? -1 : 1) * (1 - Math.abs(side) / clear) * 1.1 * clamp(1.6 - ahead / on, 0.2, 1);
  }
  turn = clamp(turn, -1.3, 1.3);
  // Posts do not move: of all the ways it could turn, the one that passes them with room to spare and leads least astray. Big ones turn slowly, so they look further ahead
  const see = Math.min(2.4 + 1.8 * a.speed + a.sp.girth, go + a.sp.girth + 0.4), clear = a.sp.girth + 0.8, posts = herd.spots.filter((s) => s !== but && Math.abs(s.x - a.x) < see && Math.abs(s.z - a.z) < see); if (!posts.length) return turn;
  let best = turn, low = Infinity;
  for (let i = 0; i < 25; i++) {
    const t = turn + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.16, x = Math.sin(want + t), z = Math.cos(want + t); let cost = 0.5 * Math.abs(t - turn) + 0.12 * Math.abs(wrap(want + t - a.heading));
    for (const s of posts) { const dx = s.x - a.x, dz = s.z - a.z, ahead = dx * x + dz * z; if (ahead > 0 && ahead < see) cost += 6 * Math.max(0, clear - Math.abs(dx * z - dz * x)) * clamp(1.7 - ahead / see, 0, 1); }
    if (cost < low - 1e-9) { low = cost; best = t; }
  }
  return best;
}

/** Another one looked up: look the same way, a moment later. */
export function follow(herd, dt) { for (const a of herd.list) if (a.cue && (a.cue.in -= dt) < 0) { const { at } = a.cue; a.cue = null; if (!gone(a) && a.state !== 'enter' && a.state !== 'sent') lookUp(herd, a, about(a.rnd, a.sp.ways.gaze * 0.7), at, false); } }
