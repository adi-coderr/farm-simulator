// The animals you see. Each is one smooth body moved by a skeleton: the feet stay where physics/animals.js plants them,
// and the legs, the neck and the elephant's trunk are worked out every frame so that they reach.
import * as THREE from 'three';
import { BONES } from '../animals/sculpt.js';
import { SPECIES } from '../animals/species.js';
import { LEGS } from '../physics/animals.js';
import { groundHeight } from '../physics/land.js';
import { lit, updatePushers } from './shading.js';
import { Planting, SHADE } from './plants.js';

const HELD = 12; // the most animals that can have leaves in their mouth at once, and more
const TAU = Math.PI * 2, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, wrap = (a) => a - TAU * Math.round(a / TAU);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), AXIS = { x: V(1), y: V(0, 1), z: V(0, 0, 1) };
const v1 = V(), v2 = V(), v3 = V(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m1 = new THREE.Matrix4(), ONE = V(1, 1, 1);
const turnX = (v, a, out) => { const c = Math.cos(a), s = Math.sin(a); return out.set(v.x, v.y * c - v.z * s, v.y * s + v.z * c); };

/** Has the bodies made by background workers: rough ones first, so that every animal is ready early. */
export class Studio {
  constructor() {
    this.models = {}; this.waiting = {}; this.jobs = [true, false].flatMap((rough) => Object.keys(SPECIES).map((key) => ({ key, rough })));
    const n = clamp((navigator.hardwareConcurrency ?? 4) - 3, 1, 3); for (let i = 0; i < n; i++) this.#hire();
  }
  #hire() {
    const w = new Worker(new URL('../animals/worker.js', import.meta.url), { type: 'module' }), next = () => { const job = this.jobs.shift(); if (job) w.postMessage(job); else w.terminate(); };
    w.onmessage = ({ data }) => { this.#keep(data); next(); }; w.onerror = (e) => { console.error('Could not make an animal:', e.message); next(); }; next();
  }
  #keep({ key, rough, d }) {
    const g = new THREE.BufferGeometry(), set = (n, a, s, unit) => g.setAttribute(n, new THREE.BufferAttribute(a, s, unit)); set('position', d.position, 3); set('normal', d.normal, 3); set('color', d.colour, 3); set('info', d.info, 3); set('comb', d.comb, 3); set('skinIndex', d.skinIndex, 4); set('skinWeight', d.skinWeight, 4, true); g.setIndex(new THREE.BufferAttribute(d.index, 1));
    const m = (this.models[key] ??= { key, data: d, version: 0 }); m[rough ? 'rough' : 'fine'] = g; m.version++; if (rough) m.data = d; if (m.rough) for (const done of this.waiting[key]?.splice(0) ?? []) done();
  }
  /** Someone asked for this one: make it next. */
  first(key) { this.jobs.sort((a, b) => (b.key === key) - (a.key === key)); return this.models[key]; }
  /** Resolves as soon as there is a body to show. */
  ready(key) { if (this.first(key)?.rough) return Promise.resolve(); return new Promise((done) => { (this.waiting[key] ??= []).push(done); }); }
}

const COAT_PARS = /* glsl */`
  varying vec3 vRest, vComb, vSkin; centroid varying vec3 vInfo; varying float vShell; uniform float uDensity; uniform sampler2D tHide, tHair;
  vec4 lock( vec2 p, vec2 way ) { return texture2D( tHair, vec2( p.x * way.y - p.y * way.x, dot( p, way ) ) ); }
  /** Combed hair wrapped round the body from the side, the top and the ends. On legs it lies straight down. b = height, a = tone */
  vec4 combed( float k ) { vec3 w = pow( abs( vSkin ), vec3( 5.0 ) ), p = vRest * k; vec4 flank = mix( lock( p.zy, vec2( -0.906, -0.423 ) ), lock( p.zy + 0.37, vec2( 0.0, -1.0 ) ), smoothstep( 0.6, 0.86, - vComb.y ) ); return ( flank * w.x + lock( p.xz, vec2( 0.0, -1.0 ) ) * w.y + lock( p.xy + 0.71, vec2( 0.0, -1.0 ) ) * w.z ) / ( w.x + w.y + w.z ); }
  float hash3( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
  float noise3( vec3 p ) { vec3 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( hash3( i ), hash3( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash3( i + vec3( 0, 1, 0 ) ), hash3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( hash3( i + vec3( 0, 0, 1 ) ), hash3( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash3( i + vec3( 0, 1, 1 ) ), hash3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`;
const COLOUR = {
  /** Rows of white spots on a spotted deer. */
  1: `{ float side = smoothstep( 0.55, 0.61, vRest.y ) * smoothstep( 0.4, 0.27, vRest.z + max( 0.0, vRest.y - 0.8 ) * 1.4 ); vec2 p = vec2( vRest.z, atan( abs( vRest.x ), vRest.y - 0.6 ) * 0.17 ) / 0.046; float e = min( length( fwidth( vRest ) ) / 0.046, 0.4 ) + 0.09; p.x += 0.5 * floor( p.y ); vec2 c = floor( p ), f = p - c - 0.5; float h = hash3( vec3( c, sign( vRest.x ) ) ), r = 0.13 + 0.12 * h; f -= ( vec2( h, fract( h * 7.7 ) ) - 0.5 ) * 0.5; diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.7, 0.6, 0.47 ), side * ( 1.0 - smoothstep( r - e, r + e, length( f * vec2( 0.85, 1.0 ) ) ) ) * 0.92 ); }`,
  /** Creased skin. */
  2: `{ vec3 w = abs( cross( dFdx( vRest ), dFdy( vRest ) ) ); w = pow( w / max( max( w.x, max( w.y, w.z ) ), 1e-20 ), vec3( 4.0 ) ) + 1e-4; w /= w.x + w.y + w.z; vec4 a = texture2D( tHide, vRest.zy * 1.5 ) * w.x + texture2D( tHide, vRest.zx * 1.5 ) * w.y + texture2D( tHide, vRest.xy * 1.5 ) * w.z, b = texture2D( tHide, vRest.zy * 4.3 ) * w.x + texture2D( tHide, vRest.zx * 4.3 ) * w.y + texture2D( tHide, vRest.xy * 4.3 ) * w.z; crease = ( a.rg - 0.5 ) * 0.55 + ( b.rg - 0.5 ) * 0.95; float deep = a.b * 0.36 + b.b * 0.64; diffuseColor.rgb *= 0.76 + 0.42 * deep; diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.29, 0.19, 0.12 ), 0.34 * smoothstep( 0.35, 0.7, a.a ) ); shine *= 0.5; occlusion *= 0.55 + 0.45 * deep; float clean = smoothstep( 0.2, 0.5, vInfo.z ); diffuseColor.rgb = mix( diffuseColor.rgb, vColor.rgb, clean ); crease *= 1.0 - clean; shine = mix( shine, 1.0, clean ); }`,
};
/** Colour sampled inside each triangle: carried on past its edge it could turn negative, which showed as black specks. */
const INSIDE = 'centroid varying vec4 vColor;';
/** Coat of one species. Fur is drawn as thin layers, each keeping only the hairs that are still long enough. */
function coat(model, tex, fur) {
  const { pattern, density, roughness, shells } = model.data, m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness }); if (fur) m.alphaToCoverage = true;
  return lit(m, {
    key: `coat${pattern}${fur ? 'fur' : ''}`, uniforms: { uShine: { value: SPECIES[model.key].shine ? 6 : 0 }, uDensity: { value: density }, uLayers: { value: Math.max(1, shells) }, tHide: { value: tex.hide }, tHair: { value: tex.hair } },
    pars: 'attribute vec3 info, comb; varying vec3 vRest, vComb, vSkin; centroid varying vec3 vInfo; varying float vShell; uniform float uLayers;',
    vertex: [['color_pars_vertex', INSIDE, 'replace'], ['begin_vertex', `vRest = position; vInfo = info; vComb = comb; vSkin = normal; vShell = 0.0;${fur ? ' vShell = ( float( gl_InstanceID ) + 1.0 ) / uLayers; transformed += ( normal * vShell * ( 1.0 - 0.35 * vShell ) + comb * vShell * vShell * 0.85 ) * info.x * step( 0.0012, info.x );' : ''}`]],
    fragPars: `${COAT_PARS} uniform float uShine; vec2 crease = vec2( 0.0 ); float shine = 1.0, tuft = 0.5;`,
    fragment: [
      ['color_pars_fragment', INSIDE, 'replace'],
      ['color_fragment', /* glsl */`{
        ${COLOUR[pattern] ?? ''}
        vec3 p = vRest * uDensity; float blur = clamp( length( fwidth( p ) ) * 0.7 - 0.45, 0.0, 1.0 ), hairy = smoothstep( 0.0, 0.003, vInfo.x );
        ${fur ? /* glsl */`
          vec3 c = floor( p ), f = p - c - 0.5; float h = hash3( c ), long0 = 0.45 + 0.55 * hash3( c + 31.0 ); f -= ( vec3( h, fract( h * 13.1 ), fract( h * 47.3 ) ) - 0.5 ) * 0.5; vec3 n0 = cross( dFdx( vRest ), dFdy( vRest ) ); n0 /= max( length( n0 ), 1e-20 );
          float r = length( f - n0 * dot( f, n0 ) ), thin = 0.46 * ( 1.0 - 0.75 * vShell / long0 ), hair = vShell > long0 ? 0.0 : 1.0 - smoothstep( thin - 0.16, thin + 0.16, r ), far = ( 1.0 - vShell ) * 0.62;
          diffuseColor.a = mix( hair, far, blur ) * hairy; if ( diffuseColor.a < 0.12 ) discard; diffuseColor.rgb *= mix( 0.8 + 0.42 * h, 1.0, blur * 0.7 ) * ( 0.72 + 0.4 * vShell );
        ` : /* glsl */`
          diffuseColor.rgb *= mix( 1.0, 0.66 + 0.68 * combed( uDensity / 21.0 ).b, hairy );
        `}
        vec4 locks = combed( uDensity / 72.0 ); tuft = locks.b * 0.75 + locks.a * 0.25; float wide = noise3( vRest * 7.0 ); // hair lies in tufts
        diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), diffuseColor.rgb, mix( 1.0, 0.84, hairy ) ) * mix( 1.0, ( 0.84 + 0.32 * tuft ) * ( 0.88 + 0.24 * wide ) * mix( 1.0, 0.66, smoothstep( 0.04, 0.16, diffuseColor.r - diffuseColor.b ) * smoothstep( 0.5, 0.25, diffuseColor.b ) ), hairy );
        float mud = smoothstep( 0.2, 0.02, vRest.y ) * 0.5; diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.13, 0.07, 0.04 ), mud ); // soil on the feet
        occlusion = vInfo.y * mix( 0.72, 1.0, smoothstep( 0.0, 0.25, vRest.y ) ); diffuseColor.rgb *= 1.0 - 0.42 * uRain * hairy;
      }`],
      ['roughnessmap_fragment', 'roughnessFactor = mix( mix( roughnessFactor, 0.12, vInfo.z ), 0.42, uRain * 0.7 * ( 1.0 - vInfo.z ) ); shine *= mix( 0.45, 1.0, max( vInfo.z, uRain ) );'],
      ['opaque_fragment', 'if ( uLamp.w > 0.0 && vInfo.z > 0.9 ) { float far = length( vViewPosition ); outgoingLight += uLamp.rgb * uShine * pow( max( - dot( vViewPosition / far, uLampWay ), 0.0 ), uLamp.w ) / ( far * far ) * smoothstep( 0.5, 0.9, dot( normal, vViewPosition / far ) ); } // eyes that see well at night throw light straight back', 'before'],
      ['lights_physical_fragment', 'material.specularColor *= shine; material.specularColorBlended *= shine; material.specularF90 *= shine;'],
      ['normal_fragment_maps', pattern === 2 ? 'normal = normalize( normal + vec3( - crease, 0.0 ) );' : /* glsl */`{ vec3 a = dFdx( - vViewPosition ), b = dFdy( - vViewPosition ), r = cross( b, normal ), q = cross( normal, a ); float k = dot( a, r ), h = tuft * 0.0034 * smoothstep( 0.0, 0.004, vInfo.x ); vec3 m = abs( k ) * normal - sign( k ) * ( dFdx( h ) * r + dFdy( h ) * q ); float l = dot( m, m ); if ( l > 1e-24 && l < 1e12 ) normal = m * inversesqrt( l ); }`]],
  });
}

/** The neck as an animal licks its side: how far each part turns away from straight ahead, and how steeply it rises. */
const LICK = [[0.75, 1.75, 2.6], [0.1, -0.05, -0.45]];

/** One animal's skeleton and meshes. */
class Rig {
  constructor(a, parent) {
    this.a = a; this.parent = parent; this.version = 0; const n = BONES.count; this.bones = Array.from({ length: n }, () => new THREE.Bone()); this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    this.P = Array.from({ length: n }, () => V()); this.Q = Array.from({ length: n }, () => new THREE.Quaternion()); this.body = new THREE.Matrix4(); this.inv = new THREE.Matrix4(); this.meshes = {}; this.seed = (a.id * 7.31) % 10;
    this.yF = this.yH = null; this.trot = this.run = this.lean = this.yaw = this.alert = 0; this.stiff = 1; this.flick = [0, 0]; this.nextFlick = 1; this.curl = []; this.bend = this.lick = this.lickSide = this.smell = this.grab = this.chew = this.swish = 0; this.shook = -9; this.nextShake = 6 + 30 * Math.random(); this.nextSwish = 0; this.swishTo = 0.2; this.mouth = V(); this.tip = V();
  }
  /** Take the newest body the workers have made. */
  dress(model, coats) {
    if (!model || this.version === model.version) return; this.version = model.version; const d = model.data; this.data = d; this.J = d.joints.map((j) => V(...j));
    const add = (name, geo, material, cast) => { if (this.meshes[name]) this.meshes[name].geometry = geo; else { const s = new THREE.SkinnedMesh(geo, material); s.bindMode = 'detached'; s.bind(this.skeleton, m1.identity()); s.frustumCulled = false; s.receiveShadow = true; if (cast) { s.castShadow = true; s.layers.set(SHADE); } this.parent.add(s); this.meshes[name] = s; } };
    if (model.rough) { add('rough', model.rough, coats.skin); add('shade', model.rough, coats.skin, true); if (coats.fur) { model.fur ??= (() => { const g = new THREE.InstancedBufferGeometry(); g.setIndex(model.rough.index); for (const k of Object.keys(model.rough.attributes)) g.setAttribute(k, model.rough.attributes[k]); g.instanceCount = d.shells; return g; })(); add('fur', model.fur, coats.fur); } } if (model.fine) add('fine', model.fine, coats.skin);
    if (!this.legs) this.#measure();
  }
  /** Lengths and natural angles that stay the same. */
  #measure() {
    const { J } = this, sp = this.a.sp, B = BONES; this.legs = LEGS.map(([end, side], i) => {
      const b = B.legs + i * 4, foot = V(side * sp[end].x, 0, sp[end].j[4][1]), s = [J[b + 1].clone().sub(J[b]), J[b + 2].clone().sub(J[b + 1]), J[b + 3].clone().sub(J[b + 2])], leg = { b, end, fore: end === 'fore', s, foot, ankle: J[b + 3].clone().sub(foot), low: 0 };
      let most = 0; for (let q = 0.05; q > -0.7; q -= 0.02) { const l = this.#reach(leg, q, 0).length(); if (l > most) { most = l; leg.low = q; } } leg.most = most; return leg;
    });
    const line = [J[B.neckA], J[B.neckB], J[B.head], V(...this.data.mouth)]; this.neck = [0, 1, 2].map((i) => { const d = line[i + 1].clone().sub(line[i]); return { d, l: d.length(), a: Math.atan2(d.y, d.z) }; });
    if (this.data.trunk) { const t = this.data.trunk.map((p) => V(...p)); this.trunk = t.slice(0, 8).map((p, i) => ({ d: t[i + 1].clone().sub(p), l: t[i + 1].distanceTo(p) })); this.long = this.trunk.reduce((s, t) => s + t.l, 0); this.hang = t[8]; }
  }
  /** The end of a leg bent by q (0 as sculpted), with the front knee folded by `fold`. */
  #reach({ s, fore }, q, fold, out = v3) { const [a, b, c] = fore ? [q, -0.9 * q - 0.45 * fold, fold] : [-q, 0.9 * q, -0.75 * q]; out.set(0, 0, 0); out.add(turnX(s[0], a, v1)); out.add(turnX(s[1], b, v1)); return out.add(turnX(s[2], c, v1)); }
  #place(b, p, q) { this.P[b].copy(p); this.Q[b].copy(q); }
  /** Where a point of the standing body has moved to, if it belongs to bone b. */
  #at(b, p, out) { return out.copy(p).sub(this.J[b]).applyQuaternion(this.Q[b]).add(this.P[b]); }

  pose(dt, time, world) {
    const { a, J, P, Q, data } = this, sp = a.sp, k = a.scale, B = BONES, zf = sp.fore.j[4][1], zh = sp.hind.j[4][1], ease = (rate) => 1 - Math.exp(-dt * rate), t = a.phase * TAU, move = Math.min(1, a.speed / 0.5);
    const under = (end, ahead) => { const l = a.world(sp[end].x * k, ahead * k), r = a.world(-sp[end].x * k, ahead * k); return (groundHeight(l.x, l.z, world.spots) + groundHeight(r.x, r.z, world.spots)) / 2 - a.sink; };
    const yF = under('fore', zf), yH = under('hind', zh); if (this.yF === null) { this.yF = yF; this.yH = yH; } this.yF += (yF - this.yF) * ease(9); this.yH += (yH - this.yH) * ease(9);
    this.trot += ((a.gait === 'trot') - this.trot) * ease(6); this.run += ((a.gait === 'gallop') - this.run) * ease(6); const { trot, run } = this, walk = 1 - Math.max(trot, run), hip = sp.hip;

    // Where the mouth wants to be decides how far the shoulders must come down
    const w = sp.trunk ? 0 : smooth(1, 0.1, a.headUp), pull = !sp.trunk && a.state === 'eat' ? Math.sin(Math.PI * smooth(0.32, 0.62, a.bite)) * (a.headUp < 0.3) : 0;

    // Body: height and slope follow the ground under the feet; the back rises and falls with the steps
    const mid = J[B.hips].z, tilt = -Math.atan2(this.yF - this.yH, (zf - zh) * k) + run * 0.075 * Math.cos(t + 0.6), bob = hip * (walk * move * 0.009 * Math.cos(2 * t + 0.7) + trot * 0.024 * Math.cos(2 * t) + run * 0.045 * Math.sin(t) - 0.012 - 0.022 * move), breath = Math.sin(time * 1.7 + this.seed) * 0.0015 * hip;
    this.body.makeRotationY(a.heading).setPosition(a.x, mix(this.yH, this.yF, (0 - zh) / (zf - zh)) + (bob + breath) * k, a.z); this.body.multiply(m1.makeScale(k, k, k)).multiply(m1.makeRotationX(tilt));
    if (this.lean > 1e-4) { const py = J[B.hips].y, pz = zh * 0.7; this.body.multiply(m1.makeTranslation(0, py, pz)).multiply(m1.makeRotationX(this.lean)).multiply(m1.makeTranslation(0, -py, -pz)); }
    this.inv.copy(this.body).invert(); const local = (p, out) => out.set(p.x, p.y, p.z).applyMatrix4(this.inv);

    const curve = clamp(a.turn * 0.13, -0.2, 0.2), sway = walk * move * 0.028 * Math.sin(t), flex = run * 0.13 * Math.sin(t + 0.4); // back bends into turns, hips roll, spine flexes in a gallop
    q1.setFromAxisAngle(AXIS.y, -curve).multiply(q2.setFromAxisAngle(AXIS.z, sway)).multiply(q2.setFromAxisAngle(AXIS.x, flex)); this.#place(B.hips, J[B.hips], q1);
    q1.setFromAxisAngle(AXIS.y, curve).multiply(q2.setFromAxisAngle(AXIS.z, -sway * 0.8)).multiply(q2.setFromAxisAngle(AXIS.x, -flex * 0.7)); this.#place(B.chest, J[B.chest], q1);

    this.legs.forEach((leg, i) => this.#leg(leg, a.feet[i], i, local));
    this.#head(dt, time, world, w, pull, local); this.#tail(dt, time);
    for (let b = 0; b < B.count; b++) { v1.copy(J[b]).applyQuaternion(Q[b]).negate().add(P[b]); this.bones[b].matrixWorld.multiplyMatrices(this.body, m1.compose(v1, Q[b], ONE)); }
  }

  /** Bend one leg so that its foot is exactly where it was put down. */
  #leg(leg, foot, i, local) {
    const { a, P, Q, J } = this, b = leg.b, heavy = !!a.sp.trunk, v = Math.min(1, a.speed / 0.6), p = (((a.phase - a.offsets[i]) % 1) + 1) % 1, u = clamp(p / Math.max(a.duty ?? 0.7, 0.01), 0, 1), s = clamp(foot.s, 0, 1);
    const lift = foot.down ? smooth(0.7, 1, u) * 0.55 * v : 0.55 * v * (1 - smooth(0.35, 0.95, s)) + 0.6 * Math.sin(Math.PI * Math.min(1, s * 1.08)) - 0.12 * smooth(0.75, 0.92, s) * (1 - smooth(0.95, 1, s)), pitch = lift * (heavy ? 0.35 : 1);
    const fold = leg.fore && !foot.down ? Math.sin(Math.PI * Math.min(1, s * 1.12)) * (heavy ? 0.55 : 0.75 + 0.55 * Math.min(1, a.speed / 3)) : 0, hip = this.#at(leg.fore ? BONES.chest : BONES.hips, J[b], V());
    const end = local(foot, V()); end.y += Math.sin(Math.max(0, pitch)) * Math.sqrt(a.sp.hoof / Math.PI) * 0.7; const ankle = turnX(leg.ankle, pitch, V()).add(end), to = ankle.clone().sub(hip); let D = to.length();
    let lo = leg.low, hi = 1.55; const most = this.#reach(leg, lo, fold).length(); if (D > most) { ankle.copy(hip).addScaledVector(to, most / D); to.copy(ankle).sub(hip); D = most; }
    for (let n = 0; n < 13; n++) { const q = (lo + hi) / 2; if (this.#reach(leg, q, fold).length() > D) lo = q; else hi = q; }
    const q = (lo + hi) / 2, swing = new THREE.Quaternion().setFromUnitVectors(this.#reach(leg, q, fold).normalize(), to.normalize()), bends = leg.fore ? [q, -0.9 * q - 0.45 * fold, fold] : [-q, 0.9 * q, -0.75 * q];
    let at = hip; for (let n = 0; n < 3; n++) { q1.copy(swing).multiply(q2.setFromAxisAngle(AXIS.x, bends[n])); this.#place(b + n, at, q1); at = v2.copy(leg.s[n]).applyQuaternion(q1).add(P[b + n]).clone(); }
    this.#place(b + 3, ankle, q1.setFromAxisAngle(AXIS.x, pitch));
  }

  #head(dt, time, world, w, pull, local) {
    const { a, J, Q, P, neck, data } = this, B = BONES, sp = a.sp, ease = (r) => 1 - Math.exp(-dt * r), t = a.phase * TAU, move = Math.min(1, a.speed / 0.5), base = this.#at(B.chest, J[B.neckA], V()), scared = a.state === 'flee';
    // Looking round: the head turns quickly to what caught its eye (physics/behaviour.js) and stays on it, until something else does
    const see = a.gaze ? wrap(Math.atan2(a.gaze.x - a.x, a.gaze.z - a.z) - a.heading) : 0, want = a.gaze ? (Math.abs(see) > 2.6 ? Math.sign(this.yaw || see) : Math.sign(see)) * Math.min(Math.abs(see), 1.25) : clamp(a.turn * 0.55, -0.6, 0.6) + a.idle, alert = a.headUp > 0.6 && (a.lookFor > 0 || a.state === 'visit' || a.edge > 0);
    this.yaw += (want - this.yaw) * ease(a.gaze && !sp.trunk ? 5.5 : 2.6); this.alert += ((alert ? 1 : 0) - this.alert) * ease(4);
    // Flies: every now and then it shakes its head
    if (time > this.nextShake) { this.nextShake = time + (8 - 50 * Math.log(1 - Math.random())) * (world.now.rain > 2 ? 0.3 : 1); if (!scared && a.headUp > 0.5 && !a.lick) this.shook = time; } const since = (time - this.shook) / (sp.trunk ? 2.4 : 0.9), shake = since < 1 ? Math.sin(since * TAU * (sp.trunk ? 2 : 4.5)) * Math.sin(since * Math.PI) * (sp.trunk ? 0.1 : 0.3) : 0;
    const stoop = { cow: 0.2, goat: 0.1, boar: 0.06, nilgai: 0.16, chital: 0.12, elephant: 0.03 }[a.key] * (1 - this.alert), nod = move * 0.045 * Math.sin(2 * t + 0.9) + this.run * 0.09 * Math.sin(t), share = [0.28, 0.32, 0.4];
    const pitch = neck.map((n, i) => n.a + (i < 2 ? -stoop - nod + (scared ? -0.3 : 0) : nod * 0.6 + stoop * 0.35 + (scared ? 0.22 : 0)) + Math.sin(time * 0.9 + this.seed) * 0.012), yaw = share.map((f) => this.yaw * f + shake * f * 0.5);
    if (w > 0) { // reach down to the plant: head pointing down as steeply as the neck allows, neck arched
      const m = local(a.feed, V()), [l1, l2, l3] = neck.map((n) => n.l), arm = (l1 + l2) * 0.985; m.y += pull * 0.05 * sp.hip + 0.012 * Math.sin(a.bite * TAU * 2); m.z -= pull * 0.075 * sp.hip; m.x += pull * 0.03 * Math.sin(this.seed + Math.floor(time / 2.3)); m.sub(base);
      this.bend += (clamp(Math.atan2(m.x, m.z), -1.2, 1.2) - this.bend) * (w < 0.05 ? 1 : ease(9)); const R = Math.max(0.12, Math.hypot(m.x, m.z)), turn = this.bend, away = (q) => Math.hypot(R - l3 * Math.cos(q), m.y - l3 * Math.sin(q)); let down = -1.3, flat = Math.atan2(m.y, R); const short = Math.max(0, away(flat) - arm);
      if (away(down) > arm) { for (let n = 0; n < 12; n++) { const q = (down + flat) / 2; if (away(q) > arm) down = q; else flat = q; } down = flat; } else if (away(down) < arm * 0.86) { let tuck = -1.9; for (let n = 0; n < 10; n++) { const q = (down + tuck) / 2; if (away(q) < arm * 0.86) down = q; else tuck = q; } } // too near: draws its nose back
      const px = R - l3 * Math.cos(down), py = m.y - l3 * Math.sin(down), d = Math.min(arm, Math.hypot(px, py)), line = Math.atan2(py, px), first = line + Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), aim = [first, Math.atan2(d * Math.sin(line) - l1 * Math.sin(first), d * Math.cos(line) - l1 * Math.cos(first)), down];
      for (let i = 0; i < 3; i++) { pitch[i] = mix(pitch[i], aim[i], w); yaw[i] = mix(yaw[i], turn, w); }
      this.lean += (clamp(this.lean + (short / Math.max(0.3, base.z)) * 0.9 - (short ? 0 : 0.02), 0, 0.2) * w - this.lean) * ease(3.5);
    } else this.lean *= 1 - ease(3);
    // Licks its side: the neck bends right round, and the head works up and down
    this.lick += ((a.lick ? 1 : 0) - this.lick) * ease(a.lick ? 2.6 : 3.4); if (a.lick) this.lickSide = a.lick; if (this.lick > 0.003) { const l = smooth(0, 1, this.lick), rub = Math.sin(time * 5.1 + this.seed), [turns, slopes] = LICK; for (let i = 0; i < 3; i++) { yaw[i] = mix(yaw[i], this.lickSide * (turns[i] + (i === 2 ? 0.1 * rub : 0)), l); pitch[i] = mix(pitch[i], slopes[i] + (i === 2 ? 0.14 * rub : 0), l); } }
    // Muscles have their limits: no part of the neck turns faster than this
    const was = (this.held ??= [...pitch, ...yaw]), most = dt * (sp.trunk ? 1.2 : scared || shake ? 9 : 5); [pitch, yaw].forEach((set, k) => { for (let i = 0; i < 3; i++) set[i] = was[k * 3 + i] += clamp(set[i] - was[k * 3 + i], -most, most); });
    let p = base; [B.neckA, B.neckB, B.head].forEach((b, i) => { q1.setFromAxisAngle(AXIS.y, yaw[i]).multiply(q2.setFromAxisAngle(AXIS.x, neck[i].a - pitch[i])); if (i === 2 && shake) q1.multiply(q2.setFromAxisAngle(AXIS.z, shake)); this.#place(b, p, q1); p = v2.copy(neck[i].d).applyQuaternion(q1).add(P[b]).clone(); }); this.mouth.copy(p);
    // Jaw: opens to take a bite, then chews
    const eating = a.state === 'eat' && a.t > 0.2; this.chew += (((eating || a.fed < 7 || (a.state === 'rest' && sp.mass !== 80)) && !scared && a.fear <= 0.05 && !(this.alert > 0.5 && a.fed > 2.5) ? 1 : 0) - this.chew) * ease(5); const chew = this.chew, c = time * (sp.mass > 150 ? 7.2 : 11) + this.seed; let open = chew * (0.05 + 0.05 * Math.sin(c)); if (eating && w > 0.6 && !sp.trunk) open = a.bite < 0.36 ? 0.3 * Math.sin(Math.PI * smooth(0, 0.36, a.bite)) : a.bite > 0.6 ? open : 0; if (sp.trunk) open = 0.04 + 0.3 * smooth(0.44, 0.52, a.bite) * (1 - smooth(0.6, 0.68, a.bite)) + chew * 0.035 * (1 + Math.sin(time * 5));
    q1.copy(Q[B.head]).multiply(q2.setFromAxisAngle(AXIS.y, chew * 0.055 * Math.cos(c))).multiply(q2.setFromAxisAngle(AXIS.x, open)); this.#place(B.jaw, this.#at(B.head, J[B.jaw], V()), q1);
    // Ears: flick now and then; an elephant fans itself, faster in the heat
    if (time > this.nextFlick) { this.nextFlick = time + 0.6 + ((Math.sin(time * 91 + this.seed) + 1) / 2) * 3.2; this.flick[Math.sin(time * 57) > 0 ? 0 : 1] = time; }
    for (const [i, b, side] of [[0, B.earL, 1], [1, B.earR, -1]]) { const u = (time - this.flick[i]) / 0.32, f = u < 1 ? Math.sin(u * Math.PI * 3) * (1 - u) * 0.45 : 0, fan = sp.trunk ? 0.2 + 0.26 * Math.sin(time * (1.1 + 0.06 * clamp(world.temp - 20, 0, 20)) + this.seed) : 0; q1.copy(Q[B.head]).multiply(q2.setFromAxisAngle(AXIS.y, -side * (f * 0.7 + fan + (scared ? -0.35 : 0)))).multiply(q2.setFromAxisAngle(AXIS.z, side * f * 0.6)); this.#place(b, this.#at(B.head, J[b], V()), q1); }
    if (this.trunk) this.#bendTrunk(dt, time, local);
  }

  /** The trunk keeps its length: it follows a smooth curve from the face to wherever its tip has to be. */
  #bendTrunk(dt, time, local) {
    const { a, J, P, Q, trunk, long } = this, B = BONES, q = Q[B.head], root = this.#at(B.head, J[B.trunk], V()), eat = (this.grab += ((a.state === 'eat' && a.headUp < 0.35 ? 1 : 0) - this.grab) * (1 - Math.exp(-dt * 2.6))) * (1 - smooth(0, 0.3, this.smell)), b = a.bite, sway = Math.sin(time * 0.8 + this.seed), hang = this.#at(B.head, this.hang, V()).add(V(0.09 * sway, 0.06, 0.05 * Math.sin(time * 0.63) + 0.05 * Math.sin(a.phase * TAU * 2) * Math.min(1, a.speed)));
    const plant = local(a.feed, V()), mouth = this.#at(B.head, V(0, 1.7, 1.62), V()); plant.y = Math.max(plant.y - 0.16, 0.12);
    const out = eat * smooth(0, 0.22, b) * (1 - smooth(0.33, 0.52, b)), up = eat * smooth(0.33, 0.54, b) * (1 - smooth(0.64, 0.92, b));
    // On its guard, or near something strange, it holds the tip of its trunk up to smell the air
    this.smell += ((this.alert > 0.4 && this.grab < 0.12 ? 1 : 0) - this.smell) * (1 - Math.exp(-dt * 1.8)); const air = this.smell * (1 - Math.max(out, up)), scent = this.#at(B.head, V(0.18 * Math.sin(time * 0.7 + this.seed), 1.28 + 0.12 * Math.sin(time * 1.3), 2.5), V());
    const tip = hang.clone().lerp(scent, air).lerp(plant, out).lerp(mouth, up); tip.z += 0.42 * Math.sin(Math.PI * up) + 0.1 * Math.sin(Math.PI * out); // swings forward on the way, never through the legs
    const way = V(0, -0.93, 0.37).applyQuaternion(q), end = V(0, -1, 0.06 + 0.1 * sway * (1 - out)).lerp(V(0, 0.55, 0.83), air).lerp(V(0, -0.5, -0.86), out * 0.8), from = Math.atan2(end.y, end.z), turn = mix(from < -0.5 ? from + TAU : from, 2.29, up), pts = (m) => [root, root.clone().addScaledVector(way, m), tip.clone().addScaledVector(end, -m), tip];
    end.set(end.x * (1 - up), Math.sin(turn), Math.cos(turn)).normalize(); // the tip curls round toward the mouth
    const on = (c, u, o) => { const i = 1 - u; return o.set(0, 0, 0).addScaledVector(c[0], i * i * i).addScaledVector(c[1], 3 * i * i * u).addScaledVector(c[2], 3 * i * u * u).addScaledVector(c[3], u * u * u); }, run = (c, keep) => { let l = 0; v1.copy(c[0]); for (let i = 1; i <= 28; i++) { on(c, i / 28, v2); l += v2.distanceTo(v1); v1.copy(v2); if (keep) keep[i] = l; } return l; };
    let lo = 0.02, hi = 2.4; for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (run(pts(m)) < long) lo = m; else hi = m; } this.bow = mix(this.bow ?? lo, (lo + hi) / 2, 1 - Math.exp(-dt * 8)); const c = pts(this.bow), at = [0], whole = run(c, at);
    let s = 0, p = root; q1.copy(q); trunk.forEach((t, i) => { s += t.l; const want = Math.min(whole, (s / long) * whole); let n = 1; while (n < 28 && at[n] < want) n++; const u = (n - 1 + (want - at[n - 1]) / Math.max(1e-6, at[n] - at[n - 1])) / 28; on(c, u, v3).sub(p).normalize(); v3.copy((this.curl[i] ??= v3.clone()).lerp(v3, 1 - Math.exp(-dt * 16)).normalize()); v1.copy(t.d).normalize().applyQuaternion(q1); q1.premultiply(q2.setFromUnitVectors(v1, v3)); this.#place(B.trunk + i, p, q1); p = v3.multiplyScalar(t.l).add(p).clone(); }); this.tip.copy(p);
  }

  #tail(dt, time) {
    const { a, J, Q } = this, B = BONES, small = a.sp.mass < 150; if (time > this.nextSwish) { this.nextSwish = time + 0.8 + 5 * Math.random() ** 2; this.swishTo = Math.random() < 0.55 ? 0.05 : 0.15 + 0.35 * Math.random(); } this.swish += (this.swishTo - this.swish) * (1 - Math.exp(-dt * 3)); const wag = this.swish * (small ? 0.8 : 1), rate = small ? 9 : 5.2, up = { chital: 0.62, boar: 0.72, nilgai: 0.3 }[a.key] ?? 0.12; this.raise = mix(this.raise ?? 0, a.state === 'flee' ? 1 : 0, 1 - Math.exp(-dt * 6));
    let b0 = B.hips; for (let i = 0; i < 4; i++) { const b = B.tail + i, p = this.#at(b0, J[b], V()); q1.copy(Q[b0]).multiply(q2.setFromAxisAngle(AXIS.z, Math.sin(time * rate + this.seed - i * 0.8) * wag * (0.5 + 0.35 * i))).multiply(q2.setFromAxisAngle(AXIS.x, this.raise * up * (i ? 0.8 : 1.4) + Math.min(0.12, a.speed * 0.03))); this.#place(b, p, q1); b0 = b; }
  }

  remove() { for (const m of Object.values(this.meshes)) m.removeFromParent(); this.skeleton.dispose(); }
}

/** Draws every animal of the herd. */
export class Animals {
  constructor(scene, tex, world, farm) {
    this.scene = scene; this.tex = tex; this.world = world; this.farm = farm; this.studio = new Studio(); this.rigs = new Map(); this.coats = {}; this.group = new THREE.Group(); scene.add(this.group);
    // Leaves on their way to a mouth: a small bunch between teeth, a plant from the field in a trunk
    const f = () => new Float32Array(HELD * 4), hold = () => new Planting(this.group, farm.leaves, [{ shapes: farm.low[1].slice(0, 1), to: 60 }], { at: f(), look: f(), state: f(), size: 2.5 }); this.bunches = hold(); this.pulled = hold();
  }
  #coat(model) { return (this.coats[model.key] ??= { skin: coat(model, this.tex, false), fur: model.data.shells ? coat(model, this.tex, true) : null }); }
  update(dt, time, camera) {
    const { rigs, world, studio } = this, list = world.herd.list, push = [], H = world.crop.is.height;
    for (const [a, r] of rigs) if (!list.includes(a)) { r.remove(); rigs.delete(a); }
    for (const a of list) {
      let r = rigs.get(a); if (!r) { r = new Rig(a, this.group); rigs.set(a, r); studio.first(a.key); } const model = studio.models[a.key]; if (!model?.rough) continue; r.dress(model, this.#coat(model)); r.pose(dt, time, world);
      const d = Math.hypot(a.x - camera.position.x, a.z - camera.position.z), { fine, rough, fur } = r.meshes, near = fine && d < 11 * Math.max(1, a.sp.height * 0.7); if (fine) fine.visible = near; rough.visible = !near; if (fur) fur.visible = d < 7;
      // What tips the plants over: the whole body of an animal lower than they are, only the legs of a tall one. High plants lean less to make way
      if (a.sp.hind.j[1][0] < 1.1 * H) { const f = a.forward, wide = a.sp.girth * a.scale + 0.12, k = Math.min(1, (1.7 * wide) / H); for (const z of [a.sp.fore.j[4][1], a.sp.hind.j[4][1]]) push.push({ x: a.x + f.x * z * a.scale, z: a.z + f.z * z * a.scale, r: wide, k, d }); } else for (const q of a.feet) push.push({ x: q.x, z: q.z, r: Math.sqrt(a.sp.hoof / Math.PI) + 0.16, k: 0.8, d });
    }
    push.sort((p, q) => p.d - q.d); updatePushers(push.slice(0, 10)); this.#hold(camera);
  }
  /** Edges of an animal in the picture of `cam`: left, bottom, right, top, from -1 to 1. Null when it is outside. `where` is the camera's lens: it turns slopes into places in the picture. */
  outline(a, cam, where) {
    const r = this.rigs.get(a), g = r?.legs && this.studio.models[a.key]?.rough; if (!g) return null;
    const { position: p, skinIndex: s } = g.attributes, box = [9, 9, -9, -9], every = Math.max(1, Math.floor(p.count / 500));
    for (let i = 0; i < p.count; i += every) {
      v1.fromBufferAttribute(p, i).applyMatrix4(r.bones[s.getX(i)].matrixWorld).applyMatrix4(cam.matrixWorldInverse); const z = -v1.z; if (z < 0.2) continue;
      const [x, y] = where(v1.x / z, v1.y / z); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
    return box[0] < 1 && box[2] > -1 && box[1] < 1 && box[3] > -1 ? box : null;
  }
  /** Which animal a ray meets first, and how far away. Each is a box, a little larger when it is far off, so that small ones can be clicked too. */
  hit({ ray: { origin: o, direction: d } }) {
    let first = null; for (const a of this.world.herd.list) {
      const { sp, scale: k } = a, f = a.forward, x = o.x - a.x, z = o.z - a.z, more = 0.008 * Math.hypot(x, z), wide = sp.girth * k + more; let near = 0, far = Infinity;
      for (const [p, w, lo, hi] of [[x * f.z - z * f.x, d.x * f.z - d.z * f.x, -wide, wide], [o.y, d.y, 0, sp.height * k + more], [x * f.x + z * f.z, d.x * f.x + d.z * f.z, sp.tail[0][1] * k - more, sp.muzzle[1] * k + more]]) { const u = (lo - p) / w, v = (hi - p) / w; near = Math.max(near, Math.min(u, v)); far = Math.min(far, Math.max(u, v)); }
      if (near < far && !(first?.distance < near)) first = { a, distance: near };
    }
    return first;
  }
  #hold(camera) {
    const { bunches, pulled, farm } = this, n = [0, 0]; if (this.kind !== farm.kind) { this.kind = farm.kind; pulled.dress([farm.shapes[1]], [], 2.5, 1); }
    for (const [a, r] of this.rigs) {
      const from = a.sp.trunk ? 1 : 0, { at, look, state } = from ? pulled : bunches, i = n[from], size = !r.legs || i >= HELD ? 0 : a.sp.trunk ? a.carry : a.state === 'eat' && a.headUp < 0.3 && a.bite > 0.38 && a.bite < 0.92 ? 0.3 * a.sp.hip ** 0.4 * (1 - smooth(0.62, 0.92, a.bite)) : 0; if (size < 0.03) continue;
      v1.copy(a.sp.trunk ? r.tip : r.mouth).applyMatrix4(r.body); const f = a.forward; at.set([v1.x, v1.y - (a.sp.trunk ? 0.27 * this.world.crop.is.height : 0.05) * size, v1.z, a.id * 2.4], i * 4); look.set([size, 0.5, 0.3, 0], i * 4); state.set([0, 0.42, f.z, -f.x], i * 4); n[from]++;
    }
    for (const [k, p] of [bunches, pulled].entries()) { for (let i = n[k]; i < HELD; i++) p.at[i * 4 + 1] = -999; p.moved = true; p.update(camera); }
  }
}
