// The land and everything standing on it: ridged soil with clods and stones, the cart path, the neighbours' fields,
// trees, a farmhouse, drip pipes, water in the furrows and hoofprints. Heights come from physics/land.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FIELD, HOUSE, MAIZE, PATH_WIDTH, RIDGE, ROW, groundHeight, outside, smooth, standing } from '../physics/land.js';
import { U, lit, plantShape } from './shading.js';
import { Planting, casts, cropPlant, grassTuft, leafMaterial, maizePlant, palm, random, tree, haystack } from './plants.js';

const CLODS = 5200, STONES = 4200, rnd = random(77), V = (x, y, z) => new THREE.Vector3(x, y, z);
/** Distant hills, for the picture only: nothing in the physics goes that far. */
function height(x, z, spots) {
  const r = Math.hypot(x - 16, z - 16); if (r < 500) return groundHeight(x, z, spots); const a = Math.atan2(z, x);
  return groundHeight(x, z, spots) + smooth(900, 2600, r) * (55 + 45 * Math.sin(a * 3 + 1) + 30 * Math.sin(a * 7 + 2) + 16 * Math.sin(a * 17) + 9 * Math.sin(a * 41 + r * 0.002));
}

/** Points from a to b, about d apart. */
const span = (a, b, d) => { const n = Math.max(1, Math.round((b - a) / d)); return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n); };
/** A piece of ground with points at these x and z. It has a skirt that hangs down behind its edge, so no gap shows next to a finer or coarser piece. */
function tile(xs, zs, spots) {
  const X = xs.length + 2, Z = zs.length + 2, pos = new Float32Array(X * Z * 3), nor = new Float32Array(X * Z * 3), idx = new Uint32Array((X - 1) * (Z - 1) * 6), at = (list, i) => list[Math.min(list.length - 1, Math.max(0, i - 1))], h = (x, z) => height(x, z, spots); let k = 0;
  for (let j = 0; j < Z; j++) for (let i = 0; i < X; i++) {
    const x = at(xs, i), z = at(zs, j), q = (j * X + i) * 3, ex = Math.max(0.015, Math.min(40, 0.3 * (at(xs, i + 1) - at(xs, i - 1)))), ez = Math.max(0.015, Math.min(40, 0.3 * (at(zs, j + 1) - at(zs, j - 1)))), a = (h(x - ex, z) - h(x + ex, z)) / ex, b = (h(x, z - ez) - h(x, z + ez)) / ez, l = Math.hypot(a, 2, b), skirt = i === 0 || j === 0 || i === X - 1 || j === Z - 1;
    pos[q] = x; pos[q + 1] = h(x, z) - (skirt ? 0.1 + 0.02 * Math.hypot(x, z) : 0); pos[q + 2] = z; nor[q] = a / l; nor[q + 1] = 2 / l; nor[q + 2] = b / l;
  }
  for (let j = 0; j < Z - 1; j++) for (let i = 0; i < X - 1; i++) { const a = j * X + i, b = a + X; idx.set([a, b, a + 1, a + 1, b, b + 1], k); k += 6; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); return g;
}

const LAND = /* glsl */`
  varying vec3 vWorld; uniform sampler2D tSoil; uniform float uPool; float pool = 0.0; vec2 slope = vec2( 0.0 ); float damp = 0.0;
  float bump( float x, float m, float h ) { x = ( x - m ) / h; return exp( - x * x ); }
  float hash2( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  /** Rings from raindrops landing on water. */
  vec2 ripples( vec2 p, float rain ) { vec2 s = vec2( 0.0 ); if ( rain < 0.01 ) return s; for ( int i = 0; i < 3; i ++ ) { vec2 q = p * ( 5.0 + float( i ) * 1.7 ) + float( i ) * 17.3, c = floor( q ), f = fract( q ) - 0.5; float h = hash2( c ), t = fract( uTime * 1.3 + h ); vec2 o = ( vec2( hash2( c + floor( uTime * 1.3 + h ) + 3.1 ), hash2( c + floor( uTime * 1.3 + h ) + 7.7 ) ) - 0.5 ) * 0.5; vec2 d = f - o; float l = length( d ), w = l - t * 0.42; s += d / max( l, 0.01 ) * sin( w * 70.0 ) * exp( - w * w * 900.0 ) * ( 1.0 - t ) * step( hash2( c + 1.3 ), 0.35 + rain ); } return s; }`;

export class Farm {
  constructor(scene, tex, world, fine = true) {
    this.scene = scene; this.tex = tex; this.world = world; this.spots = world.spots; this.plantings = []; this.group = new THREE.Group(); scene.add(this.group); this.wet = { value: 0 }; this.pool = { value: 0 };
    this.#ground(); this.#crop(fine); this.#lumps(); this.#neighbours(fine); this.#grass(fine); this.#trees(); this.#pipes(); this.#house(); this.#water(); this.#prints();
  }
  #add(mesh, cast = true) { if (cast) casts(mesh); mesh.receiveShadow = true; this.group.add(mesh); return mesh; }
  /** Where the Fertobot stands that you have chosen: it gets the finest ground, and loose clods, stones and pipes round it. */
  get spot() { return this.world.spot; }
  /** Fertobots stand somewhere else now, or you have chosen another one. */
  place() {
    const r = random(5); this.#stand(); this.#field(); this.clods.fill(this.#list(this.#clodSpots(r), r)); this.stones.fill(this.#list([...this.#stoneSpots(r), ...this.rocks], r)); this.pipes.geometry.dispose(); this.pipes.geometry = this.#pipeShape(); this.printed = null;
  }
  /** What the farm shows most of, seen from the Fertobot: the part of the field in front of it. */
  #ahead() { const to = (s) => s + Math.min(6, Math.max(-6, (FIELD.x0 + FIELD.size / 2 - s) * 0.4)); return { x: to(this.spot.x), z: to(this.spot.z) }; }
  #list(spots, r = rnd) {
    const n = spots.length, at = new Float32Array(n * 4), look = new Float32Array(n * 4); spots.forEach((s, i) => { at.set([s.x, s.y ?? groundHeight(s.x, s.z, this.spots), s.z, s.turn ?? r() * 6.283], i * 4); look.set([s.size ?? 1, s.tint ?? r(), r(), 0], i * 4); }); return { at, look };
  }
  #plant(material, levels, spots, more = {}) {
    const p = new Planting(this.group, material, levels, { ...this.#list(spots), ...more }); this.plantings.push(p); return p;
  }

  #ground() {
    // Pieces from the furrows to the hills: fine where furrows are seen up close, coarse far away. Those out of view are skipped.
    const away = (from, sign) => { const o = [from]; let d = 1.2, x = from; while (Math.abs(x) < 5200) { x += sign * d; o.push(x); d *= 1.2; } return sign < 0 ? o.reverse() : o; };
    const hills = [
      [away(-8, -1), span(-8, 48, 2)], [away(48, 1), span(-8, 48, 2)], [span(-8, 48, 2), away(-8, -1)], [span(-8, 48, 2), away(48, 1)], [away(-8, -1), away(-8, -1)], [away(48, 1), away(-8, -1)], [away(-8, -1), away(48, 1)], [away(48, 1), away(48, 1)]];
    const m = this.land = lit(new THREE.MeshStandardMaterial({ roughness: 1 }), { key: 'land', pars: 'varying vec3 vWorld;', move: [['begin_vertex', 'vWorld = transformed;']], uniforms: { tSoil: { value: this.tex.soil }, uPool: this.pool, uSoak: this.wet }, fragPars: `${LAND} uniform float uSoak;`, fragment: [
      ['color_fragment', /* glsl */`{
        vec2 w = vWorld.xz; float near = 1.0 - smoothstep( 14.0, 60.0, length( vRay ) ); const vec3 F = vec3( ${FIELD.x0.toFixed(2)}, ${FIELD.z0.toFixed(2)}, ${FIELD.size.toFixed(2)} );
        vec4 a = texture2D( tSoil, w / 1.35 ), b = texture2D( tSoil, mat2( 0.8, 0.6, - 0.6, 0.8 ) * w / 0.52 + 0.3 ), big = texture2D( tSoil, mat2( 0.6, 0.8, - 0.8, 0.6 ) * w / 13.0 ), huge = texture2D( tSoil, w / 210.0 );
        float d = max( max( F.x - w.x, w.x - F.x - F.z ), max( F.y - w.y, w.y - F.y - F.z ) ), rag = ( a.a - 0.5 ) * 0.3 + ( big.a - 0.5 ) * 0.5, road = smoothstep( -0.1, 0.22, d + rag * 0.6 ) * ( 1.0 - smoothstep( ${(PATH_WIDTH - 0.3).toFixed(2)}, ${(PATH_WIDTH + 0.25).toFixed(2)}, d + rag ) ), beyond = smoothstep( ${(PATH_WIDTH - 0.3).toFixed(2)}, ${(PATH_WIDTH + 0.25).toFixed(2)}, d + rag );
        float h = a.b * 0.62 + b.b * 0.38, tone = a.a * 0.45 + b.a * 0.2 + big.a * 0.35;
        vec3 loam = mix( vec3( 0.052, 0.026, 0.013 ), vec3( 0.205, 0.113, 0.062 ), clamp( h * 0.95 + tone * 0.55 - 0.18, 0.0, 1.0 ) ), clay = mix( vec3( 0.15, 0.045, 0.017 ), vec3( 0.37, 0.142, 0.062 ), clamp( h * 0.55 + tone * 0.75 - 0.1, 0.0, 1.0 ) );
        float rut = bump( d, 1.1, 0.2 ) + bump( d, 2.4, 0.2 ), rough = mix( 1.0, 0.42, road * ( 0.35 + 0.65 * rut ) ); clay = mix( clay, vec3( 0.42, 0.185, 0.092 ), rut * 0.35 * road );
        // Far land: a patchwork of fields, seen as colour because the plants are too small to make out
        vec2 cell = floor( w / vec2( 74.0, 58.0 ) + vec2( 0.37, 0.61 ) ), cq = fract( w / vec2( 74.0, 58.0 ) + vec2( 0.37, 0.61 ) ); float kind = hash2( cell + 0.7 ), row = kind > 0.5 ? w.x : w.y, wide = fwidth( row ), stripe = ( 0.5 + 0.5 * cos( row * 8.378 ) ) , seen = 1.0 - smoothstep( 0.15, 0.6, wide ); stripe = mix( 0.62, stripe, seen );
        vec3 leafy = kind < 0.45 ? vec3( 0.066, 0.125, 0.024 ) : kind < 0.68 ? vec3( 0.11, 0.155, 0.032 ) : kind < 0.84 ? vec3( 0.25, 0.2, 0.062 ) : vec3( 0.15, 0.085, 0.048 ); leafy *= 0.72 + 0.7 * big.a * ( 0.6 + 0.8 * huge.a );
        vec3 far = mix( loam * 0.8, leafy, mix( stripe, 0.85, kind > 0.45 ? 0.5 : 0.0 ) ); float bund = 1.0 - smoothstep( 0.0, 0.018, min( min( cq.x, 1.0 - cq.x ), min( cq.y, 1.0 - cq.y ) ) ); far = mix( far, vec3( 0.12, 0.13, 0.045 ), bund ); far = mix( far, vec3( 0.045, 0.075, 0.024 ) * ( 0.7 + 0.6 * big.a ), smoothstep( 18.0, 40.0, vWorld.y ) );
        vec3 sod = mix( loam, vec3( 0.13, 0.12, 0.042 ), 0.35 + 0.5 * tone ); vec3 out3 = mix( sod, far, smoothstep( 5.0, 9.0, d + rag ) * smoothstep( 16.0, 46.0, d + rag * 4.0 ) );
        vec3 c = mix( mix( loam, clay, road ), out3, beyond );
        slope = ( ( a.rg - 0.5 ) * 1.5 + ( b.rg - 0.5 ) * 0.75 ) * rough * near; damp = uSoak; float low = 1.0 - h;
        pool = uPool * road * smoothstep( 0.55, 0.95, rut + ( big.a - 0.5 ) * 1.5 + ( low - 0.5 ) * 0.35 ) * near;
        c *= mix( 1.0, 0.44, damp ); c = mix( c, vec3( 0.15, 0.075, 0.038 ), pool * 0.8 ); diffuseColor.rgb = c; occlusion = mix( 1.0, 0.45 + 0.75 * h, 0.75 * near * rough ) ;
        #ifdef USE_LOGDEPTHBUF
        #endif
      }`],
      ['roughnessmap_fragment', 'float film = damp * smoothstep( 0.45, 1.0, damp ) * smoothstep( 0.62, 0.3, texture2D( tSoil, vWorld.xz / 1.35 ).b ); roughnessFactor = mix( mix( 0.96, 0.42, max( damp * 0.55, film ) ), 0.05, pool );'],
      ['lights_physical_fragment', 'float sheen = mix( 0.22, 1.0, max( pool, damp * 0.8 ) ), facing = sheen * mix( 1.0, 0.5, pool ); material.specularColor *= facing; material.specularColorBlended *= facing; material.specularF90 *= sheen;'], // dry soil is too rough to shine
      ['normal_fragment_maps', 'vec2 wave = ripples( vWorld.xz, uRain ) * 0.35; vec3 bent = vec3( - slope.x, 0.0, - slope.y ) * ( 1.0 - 0.4 * damp ); normal = normalize( normal + ( viewMatrix * vec4( bent, 0.0 ) ).xyz ); normal = normalize( mix( normal, ( viewMatrix * vec4( wave.x, 1.0, wave.y, 0.0 ) ).xyz, pool ) );'],
      ['lights_fragment_end', 'if ( pool > 0.01 ) radiance = mix( radiance, texture2D( uHorizon, skyUV( toWorld( reflect( - geometryViewDir, geometryNormal ) ) ) ).rgb, pool );', 'before']] });
    for (const [xs, zs] of hills) this.#add(new THREE.Mesh(tile(xs, zs, this.spots), m), false); this.#field();
  }
  /** The field, and the path round it. */
  #field() {
    for (const o of this.near ?? []) { o.removeFromParent(); o.geometry.dispose(); } this.near = [];
    const lo = -1.6, hi = FIELD.x0 + FIELD.size + 0.5, rank = (d) => (d < 5.2 ? 0 : d < 12.4 ? 1 : 2); // near the Fertobot, further away, far
    const cuts = (s) => {
      const c = [lo, ...[-12.4, -5.2, 5.2, 12.4].map((d) => s + d).filter((x) => x > lo + 0.8 && x < hi - 0.8), hi];
      return [{ a: -8, b: lo, kind: 'path', far: rank(s - lo - 2) }, ...c.slice(1).map((b, i) => ({ a: c[i], b, kind: 'crop', far: rank(Math.abs((c[i] + b) / 2 - s)) })), { a: hi, b: hi + 5.8, kind: 'path', far: rank(hi - s - 2) }, { a: hi + 5.8, b: 48, kind: 'beyond', far: 2 }];
    };
    // Points across the ridges and the ruts are close together, along them further apart
    const gap = (own, other, far, ridges) => (own === 'beyond' ? 0.8 : own === 'path' ? [0.13, 0.13, 0.2][far] : other !== 'crop' ? [0.2, 0.2, 0.6][far] : (ridges ? [0.0625, 0.08, 0.125] : [0.085, 0.15, 0.6])[far]);
    for (const x of cuts(this.spot.x)) {
      const runs = []; for (const z of cuts(this.spot.z)) { const far = Math.max(x.far, z.far), dx = gap(x.kind, z.kind, far, true), dz = gap(z.kind, x.kind, far, false), last = runs.at(-1); if (last?.dx === dx && last.dz === dz) last.b = z.b; else runs.push({ a: z.a, b: z.b, dx, dz }); }
      for (const { a, b, dx, dz } of runs) this.near.push(this.#add(new THREE.Mesh(tile(span(x.a, x.b, dx), span(a, b, dz), this.spots), this.land), false));
    }
  }

  #crop(fine) {
    const c = this.world.crop, n = c.count, at = new Float32Array(n * 4), look = new Float32Array(n * 4), state = new Float32Array(n * 4); for (let i = 0; i < n; i++) { at.set([c.x[i], 0, c.z[i], c.yaw[i]], i * 4); look.set([c.size[i], c.tint[i], (i * 0.618) % 1, 0], i * 4); }
    const own = { own: true, eaten: true, push: true }, plain = leafMaterial(this.tex, 'cropFar', own, { veins: false }), s = (this.low = this.#shapes('medium')); this.leaves = leafMaterial(this.tex, 'crop', own);
    this.crop = new Planting(this.group, this.leaves, [{ shapes: s[0], to: fine ? 5 : 3.4 }, { shapes: s[1], to: 11, material: plain }, { shapes: s[2], to: 22, material: plain }, { shapes: s[3], to: 80, material: plain }], { at, look, state, shade: { near: s[1], far: s[3], to: fine ? 42 : 20 } }); this.plantings.push(this.crop); this.easing = new Set(); this.#grow();
  }
  /** Plants of one size, in four amounts of detail: three that differ, and two for far away. */
  #shapes(size) { this.sizes ??= {}; return (this.sizes[size] ??= [0, 1, 2, 3].map((d) => (d < 3 ? [3, 17, 29] : [3, 17]).map((s) => cropPlant(s, d, size)))); }
  /** Your field has this size of plants now, all of them whole. */
  #grow() {
    const { kind, is } = this.world.crop, s = (this.shapes = this.#shapes(kind)); this.kind = kind; U.uOwn.value.y = is.give;
    this.crop.dress(s, [s[1], s[3]], 1.34 * is.height, 1.12 * is.height); this.crop.state.fill(0); this.easing.clear(); this.#stand();
  }
  /** Every plant on the ground. Those that made way for a Fertobot go where you never see them. */
  #stand() { const { crop } = this.world, { at } = this.crop; for (let i = 0; i < crop.count; i++) at[i * 4 + 1] = crop.stands(i) ? crop.y[i] : -999; this.crop.moved = true; }

  /** Loose clods and stones, each one a solid lump. */
  #lumps() {
    const shape = (seed, detail, flat) => { const r = random(seed), g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = V(); const f = [0, 1, 2, 3, 4].map(() => [V(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), 0.45 + r() * 0.5]); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); let s = 0.88 + 0.12 * Math.sin(v.x * 5 + seed) * Math.sin(v.y * 4.3 + seed * 2) * Math.sin(v.z * 4.7); for (const [n, d] of f) s = Math.min(s, d / Math.max(v.dot(n), 0.01)); v.multiplyScalar(s); p.setXYZ(i, v.x, v.y * flat, v.z); } g.computeVertexNormals(); const N = p.count; g.setAttribute('leaf', new THREE.Float32BufferAttribute(new Float32Array(N * 4), 4)); g.setAttribute('root', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3)); g.setIndex([...Array(N).keys()]); return g; };
    const s = plantShape({ height: 1, give: 0, flutter: 0 }), mat = (name, dark, light) => lit(new THREE.MeshStandardMaterial({ roughness: 0.95 }), { key: name, pars: `${s.pars} varying vec3 vSpot; varying float vLow;`, vertex: [s.normal, ['project_vertex', 'vSpot = position; vLow = position.y;']], move: [s.move], uniforms: { tSoil: { value: this.tex.soil }, uSoak: this.wet }, fragPars: 'varying vec4 vPlant; varying vec3 vSpot; varying float vLow; uniform sampler2D tSoil; uniform float uSoak;', fragment: [
      ['color_fragment', `vec4 a = texture2D( tSoil, vSpot.xz * 0.16 + vPlant.z ); diffuseColor.rgb = mix( ${dark}, ${light}, clamp( a.b * 0.7 + vPlant.y * 0.6 - 0.1, 0.0, 1.0 ) ) * mix( 1.0, 0.45, uSoak ); occlusion = 0.45 + 0.55 * smoothstep( - 0.7, 0.5, vLow );`], ['roughnessmap_fragment', 'roughnessFactor = mix( 0.95, 0.4, uSoak * 0.8 );']] });
    // The begin_vertex movement replaces the position, so the spot is taken from the raw vertex
    const clods = this.#clodSpots(rnd), stones = this.#stoneSpots(rnd), rocks = this.rocks = []; for (let i = 0; i < 46; i++) { const t = rnd() * 40 - 5, north = rnd() < 0.5, o = -1.1 - PATH_WIDTH - 0.1 - rnd() * 0.7, x = north ? t : o, z = north ? o : t, k = 0.05 + 0.13 * rnd() ** 2; rocks.push({ x, z, y: groundHeight(x, z, this.spots) + k * 0.15, size: k }); }
    this.clods = this.#plant(mat('clod', 'vec3( 0.06, 0.031, 0.016 )', 'vec3( 0.215, 0.12, 0.067 )'), [{ shapes: [shape(3, 2, 0.75), shape(5, 2, 0.7)], to: 2.4 }, { shapes: [shape(3, 1, 0.75), shape(5, 1, 0.7)], to: 5 }, { shapes: [shape(3, 0, 0.75)], to: 10 }], clods, { room: CLODS, size: 0.1, tall: 0.05, shade: { near: [shape(3, 1, 0.75)], to: 4 } });
    this.stones = this.#plant(mat('stone', 'vec3( 0.13, 0.075, 0.05 )', 'vec3( 0.34, 0.27, 0.21 )'), [{ shapes: [shape(7, 2, 0.62), shape(9, 2, 0.7)], to: 3.4 }, { shapes: [shape(7, 1, 0.62), shape(9, 1, 0.7)], to: 8 }, { shapes: [shape(7, 0, 0.62)], to: 22 }], [...stones, ...rocks], { room: STONES, size: 0.2, tall: 0.1, shade: { near: [shape(7, 1, 0.62)], to: 7 } });
  }

  /** Clods lie round the Fertobot, stones on the path near it. */
  #clodSpots(rnd) { const { spot } = this, list = []; for (let i = 0; i < CLODS; i++) { const a = rnd() * 6.283, r = 0.2 + 10 * rnd() ** 0.8, x = spot.x + Math.cos(a) * r, z = spot.z + Math.sin(a) * r; if (outside(x, z) > -0.05 || this.spots.some((s) => Math.hypot(x - s.x, z - s.z) < 0.24)) continue; const k = 0.006 + 0.03 * rnd() ** 4; list.push({ x, z, y: groundHeight(x, z, this.spots) + k * 0.25, size: k }); } return list; }
  #stoneSpots(rnd) { const c = this.#ahead(), list = []; for (let i = 0; i < STONES; i++) { const x = c.x - 11 + rnd() * 22, z = c.z - 11 + rnd() * 22, d = outside(x, z); if (d < 0 || d > PATH_WIDTH + 1) continue; const rut = Math.min(Math.abs(d - 1.1), Math.abs(d - 2.4)), k = (0.004 + 0.02 * rnd() ** 5) * (rut < 0.2 ? 0.5 : 1); list.push({ x, z, y: groundHeight(x, z, this.spots) + k * 0.2, size: k }); } return list; }

  #neighbours(fine) {
    // Low crop to the north, maize to the west; both ends of the field are framed by more crop
    const [west, east] = MAIZE, o = west.x1, end = east.x0, deep = fine ? 30 : 16, crop = [], maize = [];
    for (let x = -8; x < 44; x += ROW) for (let z = o; z > o - deep; z -= 0.46) if (x > o + 1 || z < o) { if (x < o && z > o - 0.5) continue; crop.push({ x: x + (rnd() - 0.5) * 0.08, z: z + (rnd() - 0.5) * 0.14, size: 0.84 + rnd() * 0.36 }); }
    for (let z = west.z0; z < west.z1; z += 0.7) for (let x = o; x > (fine ? west.x0 : o - 11); x -= 0.3) maize.push({ x: x + (rnd() - 0.5) * 0.08, z: z + (rnd() - 0.5) * 0.12, size: 0.86 + rnd() * 0.28 });
    for (let x = 0; x < 34; x += ROW) for (let z = end; z < end + 16; z += 0.46) crop.push({ x: x + (rnd() - 0.5) * 0.08, z, size: 0.84 + rnd() * 0.36 }); for (let z = east.z0; z < east.z1; z += 0.7) for (let x = end; x < east.x1; x += 0.32) maize.push({ x, z: z + (rnd() - 0.5) * 0.12, size: 0.86 + rnd() * 0.28 });
    this.#plant(leafMaterial(this.tex, 'crop2', { height: 0.45, give: 0.009 }, { veins: false }), [{ shapes: this.low[1], to: 9 }, { shapes: this.low[2], to: 18 }, { shapes: this.low[3], to: 70 }], crop, { size: 0.6, tall: 0.5, shade: { near: this.low[2], far: this.low[3], to: 30 } });
    this.#plant(leafMaterial(this.tex, 'maize', { height: 1.8, give: 0.0045 }, { veins: false, rough: 0.55 }), [{ shapes: [1, 2, 3].map((s) => maizePlant(s, 1)), to: 9.5 }, { shapes: [1, 2].map((s) => maizePlant(s, 2)), to: 18 }, { shapes: [1, 2].map((s) => maizePlant(s, 3)), to: 80 }], maize, { size: 1.6, tall: 1.8, shade: { near: [maizePlant(1, 2)], far: [maizePlant(2, 3)], to: 34 } });
  }

  #grass(fine) {
    const spots = [], n = fine ? 9000 : 3500; for (let i = 0; i < n; i++) { const t = -7 + 46 * rnd() ** 1.5, north = rnd() < 0.5, u = rnd(), d = u < 0.72 ? PATH_WIDTH - 0.05 + rnd() * 1.25 : u < 0.88 ? 1.75 + (rnd() + rnd() - 1) * 0.42 : (rnd() - 0.2) * 0.35, p = -1.1 - d; if (t < p) continue; spots.push({ x: north ? t : p, z: north ? p : t, size: (u < 0.72 ? 0.8 + rnd() * 0.75 : 0.3 + rnd() * 0.4) }); }
    const L = FIELD.size, o = FIELD.x0; for (let i = 0; i < n * 0.6; i++) { const t = o - 1 + (L + PATH_WIDTH + 1) * rnd(), south = rnd() < 0.5, u = rnd(), d = u < 0.8 ? PATH_WIDTH - 0.05 + rnd() * 1.25 : (rnd() - 0.2) * 0.35, p = o + L + d; if (t > p) continue; spots.push({ x: south ? t : p, z: south ? p : t, size: u < 0.8 ? 0.8 + rnd() * 0.75 : 0.3 + rnd() * 0.4 }); } // the far sides, more thinly
    this.#plant(leafMaterial(this.tex, 'grass', { height: 0.25, give: 0.012, flutter: 0.5 }, { veins: false, rough: 0.6, tint: '#d8d2a0' }), [{ shapes: [1, 2, 3].map((s) => grassTuft(s, 0)), to: 5 }, { shapes: [1, 2].map((s) => grassTuft(s, 1)), to: 30 }], spots, { size: 0.35, tall: 0.25, shade: { near: [grassTuft(1, 1)], to: 9 } });
  }

  #trees() {
    const s = plantShape({ height: 9, give: 0.00035, flutter: 1.4 }), leaves = leafMaterial(this.tex, 'tree', { height: 9, give: 0.00035, flutter: 1.4 }, { veins: false, rough: 0.5, glow: 0.6, painted: true });
    const bark = lit(new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true }), { key: 'bark', pars: s.pars + ' varying vec2 vBark;', vertex: [s.normal, ['project_vertex', 'vBark = uv;']], move: [s.move], uniforms: { tHide: { value: this.tex.hide } }, fragPars: 'varying vec2 vBark; uniform sampler2D tHide; vec2 rut;', fragment: [
      ['color_fragment', 'vec4 b = texture2D( tHide, vBark * vec2( 1.0, 0.45 ) ); rut = ( b.rg - 0.5 ) * 1.6; diffuseColor.rgb = mix( vec3( 0.045, 0.03, 0.02 ), vec3( 0.19, 0.145, 0.11 ), b.b * 0.8 + b.a * 0.3 ) * vColor.rgb * ( 1.0 - 0.35 * uRain ); occlusion = 0.6;'], ['normal_fragment_maps', 'normal = normalize( normal + vec3( - rut, 0.0 ) );']] });
    const L = [0, 1, 2, 3], kinds = [[5, true], [23, false], [41, true]].map(([seed, dome]) => [...L.map((d) => tree(seed, d, dome)), tree(seed, 2, dome, true)]), palms = [...L.map((d) => palm(4, d)), palm(4, 0)], near = [], tall = [];
    near.push({ x: -27, z: -9.5, size: 0.95 }, { x: -7.5, z: -37.5, size: 1.1 }, { x: -33, z: -33, size: 1.2 }, { x: 12, z: -39, size: 0.9 }, { x: -30, z: 16, size: 1 }, { x: 27, z: -42, size: 1.15 }, { x: 53, z: -8, size: 1.05 }, { x: 56, z: 20, size: 1.2 }, { x: 24, z: 57, size: 1.1 }, { x: 44, z: 55, size: 1 }, { x: 5, z: 58, size: 0.9 });
    tall.push({ x: -24.5, z: -27, size: 0.95 }, { x: -27.5, z: -24, size: 0.8 }, { x: 19, z: -41, size: 1 }, { x: 58, z: 38, size: 1 }, { x: 54, z: 43, size: 0.85 }, { x: -31, z: 30, size: 1 });
    for (let i = 0; i < 430; i++) { const a = rnd() * 6.283, d = 85 + 420 * rnd() ** 1.3, line = Math.round((rnd() - 0.5) * 4), x = 16 + Math.cos(a) * d, z = 16 + Math.sin(a) * d, c = rnd() < 0.7, X = c ? Math.round(x / 74 - 0.63) * 74 + 46 + line : x, Z = c ? z : Math.round(z / 58) * 58 - 35 + line; if (Math.hypot(X - 16, Z - 16) < 62) continue; (rnd() < 0.86 ? near : tall).push({ x: X, z: Z, y: height(X, Z, this.spots), size: 0.7 + rnd() * 0.7 }); }
    const both = (sets, spots, size) => { for (const [material, part] of [[bark, 'wood'], [leaves, 'green']]) { const l = [...L, 4].map((d) => sets.map((k) => k[d][part])); this.#plant(material, [{ shapes: l[0], to: 19 }, { shapes: l[1], to: 62 }, { shapes: l[2], to: 115 }, { shapes: l[3], to: 900 }], spots.map((q) => ({ ...q, turn: (q.x * 7.3 + q.z * 3.1) % 6.283, tint: Math.abs(q.x * 0.37 + q.z * 0.21) % 1 })), { size, tall: 9, shade: { near: l[4], far: l[4], to: 55 } }); } };
    both(kinds, near, 11); both([palms], tall, 14);
  }

  /** Black drip pipes along the rows near the Fertobot. */
  #pipes() { this.pipes = this.#add(new THREE.Mesh(this.#pipeShape(), lit(new THREE.MeshStandardMaterial({ color: '#15151a', roughness: 0.45 }), { key: 'pipe' }))); }
  #pipeShape() {
    const { spot } = this, c = this.world.crop, mid = this.#ahead(), first = Math.min(c.count / c.perRow - 15, Math.max(0, Math.round((mid.x - 6.375 - c.firstRow) / ROW))), rows = Array.from({ length: 15 }, (_, i) => first + i), near = [...rows].sort((a, b) => Math.abs(c.firstRow + a * ROW - spot.x) - Math.abs(c.firstRow + b * ROW - spot.x)).slice(0, 9);
    return mergeGeometries(rows.map((r) => {
      const x = c.firstRow + r * ROW + 0.11, long = near.includes(r) ? 18 : 8, end = Math.min(FIELD.z0 + FIELD.size - 0.25, mid.z + long), pts = [];
      for (let z = Math.max(FIELD.z0 + 0.25, mid.z - long); z < end; z += Math.abs(z - spot.z) < 7 ? 0.16 : 0.5) { const q = x + 0.03 * Math.sin(z * 1.7 + r) + 0.014 * Math.sin(z * 5.3 + r * 2); if (this.spots.every((s) => Math.hypot(q - s.x, z - s.z) >= 0.2)) pts.push(V(q, groundHeight(q, z, this.spots) + 0.012, z)); }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.008, 6);
    }));
  }

  /** A small farmhouse with a clay-tile roof, beyond the northern field. */
  #house() {
    const g = new THREE.Group(), std = (color, roughness = 0.9, o = {}) => lit(new THREE.MeshStandardMaterial({ color, roughness, ...o }), { key: `plain${o.vertexColors ? 'v' : ''}` }), wall = std('#d9cdb4'), base = std('#8d6a4e'), wood = std('#5a3b26'), dark = std('#1d1a17'), blue = std('#3e6f86', 0.6);
    const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); casts(b).receiveShadow = true; g.add(b); return b; };
    box(9, 2.7, 5, wall, 0, 1.35, 0); box(9.1, 0.5, 5.1, base, 0, 0.25, 0); box(9.6, 0.18, 2, base, 0, 0.09, 3.4); for (const x of [-4.4, -1.5, 1.5, 4.4]) box(0.16, 2.2, 0.16, wood, x, 1.2, 4.15); box(1, 2, 0.08, blue, 0, 1.1, 2.52); for (const x of [-2.8, 2.8]) { box(1.1, 0.95, 0.06, dark, x, 1.55, 2.52); box(1.25, 0.08, 0.1, blue, x, 2.06, 2.54); box(1.25, 0.08, 0.1, blue, x, 1.04, 2.54); for (const q of [-0.3, 0, 0.3]) box(0.03, 0.95, 0.05, wood, x + q, 1.55, 2.56); }
    // Roof: rows of half-round tiles
    const tiles = (w, l) => { const nx = 150, nz = 40, p = [], c = [], i = []; for (let a = 0; a <= nz; a++) for (let b = 0; b <= nx; b++) { const r = a / nz, k = (r * 15) % 1, u = (b / nx) * w * 5.2, n = Math.floor(u) * 13.7 + Math.floor(r * 15) * 7.3, t = Math.abs(Math.sin(n) * 43758.5) % 1; p.push((b / nx - 0.5) * w, 0.07 * Math.abs(Math.sin(u * Math.PI)) + 0.035 * (1 - k), r * l); c.push(0.62 + 0.5 * t, 0.62 + 0.42 * t, 0.62 + 0.36 * t); if (a < nz && b < nx) { const q = a * (nx + 1) + b; i.push(q, q + nx + 1, q + 1, q + 1, q + nx + 1, q + nx + 2); } } const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); m.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); m.setIndex(i); m.computeVertexNormals(); return m; };
    const clay = std('#a24a2a', 0.85, { vertexColors: true, side: THREE.DoubleSide }), roof = (w, l, y, z, tilt, turn) => { const r = new THREE.Mesh(tiles(w, l), clay); r.position.set(0, y, z); r.rotation.set(tilt, turn, 0, 'YXZ'); casts(r).receiveShadow = true; g.add(r); };
    roof(10, 3.5, 4.15, 0, 0.5, 0); roof(10, 3.5, 4.15, 0, 0.5, Math.PI); roof(10, 2.1, 2.62, 2.45, 0.24, 0);
    for (const x of [-4.5, 4.5]) { const t = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 2.7, -2.5, 0, 2.7, 2.5, 0, 4.1, 0], 3)), wall.clone()); lit(t.material, { key: 'plain' }); t.material.side = THREE.DoubleSide; t.geometry.computeVertexNormals(); t.position.x = x; g.add(t); }
    const hay = new THREE.Mesh(haystack(7), std('#d2a95c', 0.95, { vertexColors: true, side: THREE.DoubleSide })); hay.receiveShadow = true; hay.position.set(8, 0, 1.5); casts(hay); g.add(hay);
    g.position.set(HOUSE.x, height(HOUSE.x, HOUSE.z, this.spots), HOUSE.z); g.rotation.y = 0.42; this.group.add(g);
  }

  #water() {
    // One level sheet: it shows only where the furrows dip below it
    const s = FIELD.size - 0.5, g = new THREE.PlaneGeometry(s, s, 48, 48).rotateX(-Math.PI / 2).translate(FIELD.x0 + FIELD.size / 2, 0, FIELD.z0 + FIELD.size / 2); this.level = { value: -1 };
    this.waterMaterial = lit(new THREE.MeshPhysicalMaterial({ color: '#6b4a33', roughness: 0.04, transparent: true, depthWrite: false }), { key: 'water', pars: 'varying vec3 vWorld; uniform float uLevel;', move: [['begin_vertex', 'transformed.y += uLevel; vWorld = transformed;']], uniforms: { uLevel: this.level, tSoil: { value: this.tex.soil }, uPool: this.pool }, fragPars: LAND + ' uniform float uLevel;', fragment: [
      ['color_fragment', `float bed = ( 0.15 - 0.5 * cos( vWorld.x * ${(Math.PI * 2 / ROW).toFixed(5)} ) ) * ${RIDGE}, deep = uLevel - bed; if ( deep <= 0.0 ) discard; diffuseColor.a = 0.25 + 0.6 * smoothstep( 0.0, 0.03, deep ); diffuseColor.a *= smoothstep( 0.0, 0.004, deep );`],
      ['normal_fragment_maps', 'vec2 wave = ripples( vWorld.xz, uRain ) * 0.4; wave += 0.012 * vec2( sin( vWorld.z * 60.0 + uTime * 5.0 + vWorld.x * 13.0 ), cos( vWorld.x * 47.0 - uTime * 4.0 ) ); normal = normalize( ( viewMatrix * vec4( wave.x, 1.0, wave.y, 0.0 ) ).xyz );']] });
    this.water = this.#add(new THREE.Mesh(g, this.waterMaterial), false); this.water.renderOrder = 2; this.water.visible = false;
  }

  /** Hoofprints pressed into the soil. */
  #prints() {
    const MAX = 720, g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2, 4, 4).rotateX(-Math.PI / 2); g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.setAttribute('normal', q.attributes.normal); for (const k of ['pA', 'pB']) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.instanceCount = 0;
    const m = lit(new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), { key: 'print', pars: 'attribute vec4 pA, pB; varying vec2 vSpot; varying vec3 vKind; varying float vTurn;', move: [['begin_vertex', 'float c = cos( pA.w ), s = sin( pA.w ); vec3 o = vec3( position.x, 0.0, position.z ) * pB.x * 1.9; transformed = vec3( pA.x + o.x * c + o.z * s, pA.y + 0.004, pA.z - o.x * s + o.z * c ); transformed.y += dot( pB.zw, transformed.xz - pA.xz ); vSpot = position.xz * 1.9; vKind = vec3( pB.xy, pB.y < 0.0 ? 1.0 : 0.0 ); vTurn = pA.w;']], uniforms: { uSoak: this.wet }, fragPars: 'varying vec2 vSpot; varying vec3 vKind; varying float vTurn; uniform float uSoak; float dip( vec2 p ) { if ( vKind.z > 0.5 ) return smoothstep( 1.05, 0.8, length( p ) ); p.x = abs( p.x ) - 0.45; float e = length( p / vec2( 0.4 - 0.09 * p.y, 1.05 ) ); return smoothstep( 1.08, 0.72, e ); }', fragment: [
      ['color_fragment', 'float in0 = dip( vSpot ), rim = max( 0.0, dip( vSpot * 0.8 ) - in0 ), e = 0.05; vec2 grad = vec2( dip( vSpot + vec2( e, 0.0 ) ) - dip( vSpot - vec2( e, 0.0 ) ), dip( vSpot + vec2( 0.0, e ) ) - dip( vSpot - vec2( 0.0, e ) ) ) / ( 2.0 * e ); float press = clamp( abs( vKind.y ) / ( vKind.x * 0.35 ), 0.3, 1.0 ); diffuseColor = vec4( mix( vec3( 0.15, 0.085, 0.048 ), vec3( 0.062, 0.033, 0.018 ), in0 ) * mix( 1.0, 0.5, uSoak ), max( in0 * 0.88, rim * 0.5 ) * press ); occlusion = 1.0 - 0.5 * in0;'],
      ['roughnessmap_fragment', 'roughnessFactor = mix( 0.95, 0.35, uSoak );'], ['normal_fragment_maps', 'vec2 gw = grad * 0.55 * press; float ct = cos( vTurn ), st = sin( vTurn ); normal = normalize( normal + ( viewMatrix * vec4( gw.x * ct + gw.y * st, 0.0, - gw.x * st + gw.y * ct, 0.0 ) ).xyz );']] });
    this.printMesh = this.#add(new THREE.Mesh(g, m), false); this.printMesh.frustumCulled = false; this.printMesh.renderOrder = 1; this.printed = null;
  }

  update(dt, camera, envMap, env) {
    const { world } = this, { crop, soil, herd } = world, sat = Math.min(1, Math.max(0, (soil.th[0] - 0.12) / 0.3)), wet = Math.max(sat ** 1.3, Math.min(1, world.now.rain / 6)); this.wet.value += (wet - this.wet.value) * Math.min(1, dt * 1.5); U.uWet.value = this.wet.value; U.uRain.value += (Math.min(1, world.now.rain / 8) - U.uRain.value) * Math.min(1, dt * 0.8); this.pool.value = Math.min(1, soil.pond / 0.003);
    if (this.kind !== crop.kind) this.#grow();
    // Plants being eaten or trodden down move smoothly to their new shape
    for (const i of crop.changed) this.easing.add(i); crop.changed.clear();
    if (this.easing.size) { const s = this.crop.state, k = 1 - Math.exp(-dt * 7); for (const i of this.easing) { const j = i * 4, a = crop.eaten[i] - s[j], b = crop.flat[i] - s[j + 1]; s[j] += a * k; s[j + 1] += b * k; s[j + 2] = crop.fx[i]; s[j + 3] = crop.fz[i]; if (Math.abs(a) + Math.abs(b) < 0.004) { s[j] = crop.eaten[i]; s[j + 1] = crop.flat[i]; this.easing.delete(i); } } this.crop.moved = true; }
    for (const p of this.plantings) p.update(camera);
    this.water.visible = soil.pond > 0.0004; this.level.value = standing(soil.pond).level; if (envMap && this.waterMaterial.envMap !== envMap) { const first = !this.waterMaterial.envMap; this.waterMaterial.envMap = envMap; if (first) this.waterMaterial.needsUpdate = true; } this.waterMaterial.envMapIntensity = env;
    if (this.printed !== herd.steps) {
      this.printed = herd.steps; const g = this.printMesh.geometry, A = g.attributes.pA, B = g.attributes.pB, list = herd.prints, y = (x, z) => groundHeight(x, z, this.spots); g.instanceCount = Math.min(720, list.length); this.printMesh.visible = g.instanceCount > 0;
      list.slice(-720).forEach((p, i) => { const e = Math.max(p.r, 0.03), h = y(p.x, p.z); A.setXYZW(i, p.x, h, p.z, p.yaw); B.setXYZW(i, p.r, (p.round ? -1 : 1) * Math.max(p.depth, 0.002), (y(p.x + e, p.z) - y(p.x - e, p.z)) / (2 * e), (y(p.x, p.z + e) - y(p.x, p.z - e)) / (2 * e)); }); A.needsUpdate = B.needsUpdate = true;
    }
  }
}
