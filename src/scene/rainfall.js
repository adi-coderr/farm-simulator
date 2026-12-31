// Falling rain. Every drop has a real size (Marshall-Palmer), falls at the real speed for that size (Atlas) and is
// carried by the wind. A map of what stands in the way (leaves, animals, the panel) ends its fall there, with a splash.
// The graphics card moves the drops; each one drawn stands for about 60 real ones.
import * as THREE from 'three';
import { PRODUCT as P } from '../config.js';
import { mpLambda } from '../physics/air.js';
import { GAP } from '../physics/crop.js';
import { MAIZE, PATH_WIDTH, ROW, groundHeight, outside } from '../physics/land.js';
import { PIPE_TOP, PIPE_BASE } from '../physics/post.js';
import { BONES } from '../animals/sculpt.js';
import { BARE, LENS, U } from './shading.js';

const N = 256, CELL = 0.08, BOX = 14, CLOSE = 3.5, HIGH = 7, WETTEST = 120, SITES = 24, QUEUE = 8, DRIP = 4.5, EYE = 0.016; // metres, mm/h, mm, and the seconds in which a falling drop looks like one streak

/** Seen from above: the height each drop would hit, and the underside of what it hits. */
class Shelter {
  constructor(world) {
    this.world = world; this.data = new Float32Array(N * N * 4); this.texture = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat, THREE.FloatType); this.wait = 0; this.v = new THREE.Vector3();
    let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); this.leafy = Float32Array.from({ length: N * N }, () => (rnd() < 0.16 ? 0 : 0.55 + 0.45 * rnd())); this.still = new Float32Array(N * N * 4);
    this.corner = new THREE.Vector2(); this.#lay(-8, -8);
  }
  /** Fertobots stand somewhere else now, on levelled soil. */
  place() { this.#lay(this.corner.x, this.corner.y); this.wait = 0; }
  /** Cover another part of the farm: the ground, and the neighbours' maize and crop. */
  #lay(x0, z0) {
    this.corner.set(x0, z0);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL, g = groundHeight(x, z, this.world.spots), k = j * N + i, leaf = this.leafy[k], up = outside(x, z) < PATH_WIDTH + 1.25 ? 0 : MAIZE.some((m) => x > m.x0 && x < m.x1 && z > m.z0 && z < m.z1) ? 1.7 * leaf : Math.abs(x / ROW - Math.round(x / ROW)) > 0.18 ? 0.4 * leaf : 0; this.still.set([g + up, -99, g, up ? 1 : 0], k * 4);
    }
  }
  #disc(x, z, r, top, under, kind, leafy) {
    const d = this.data, { x: X0, y: Z0 } = this.corner, i0 = Math.max(0, Math.floor((x - r - X0) / CELL)), i1 = Math.min(N - 1, Math.floor((x + r - X0) / CELL)), j0 = Math.max(0, Math.floor((z - r - Z0) / CELL)), j1 = Math.min(N - 1, Math.floor((z + r - Z0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = X0 + (i + 0.5) * CELL - x, dz = Z0 + (j + 0.5) * CELL - z, q = (dx * dx + dz * dz) / (r * r); if (q > 1) continue; const c = j * N + i, k = c * 4, h = leafy ? d[k + 2] + top * this.leafy[c] * (1 - 0.6 * q) : top - 0.35 * r * q; if (h > d[k]) { d[k] = h; d[k + 1] = under; d[k + 3] = kind; } }
  }
  update(dt, animals, bots, centre) {
    if ((this.wait -= dt) > 0) return; this.wait = 0.08; const { world, v, corner } = this, { crop } = world, half = (N * CELL) / 2;
    if (Math.max(Math.abs(centre.x - corner.x - half), Math.abs(centre.z - corner.y - half)) > half - BOX * 0.5) this.#lay(Math.round((centre.x - half) / CELL) * CELL, Math.round((centre.z - half) / CELL) * CELL); // you have moved on
    const wide = (GAP / 2 + 0.05) * Math.min(1.25, crop.is.height / 0.45); this.data.set(this.still); for (let i = 0; i < crop.count; i++) if (crop.stands(i) && Math.abs(crop.x[i] - corner.x - half) < half + 0.4 && Math.abs(crop.z[i] - corner.y - half) < half + 0.4) this.#disc(crop.x[i], crop.z[i], wide * crop.size[i], crop.height(i), -99, 1, true);
    for (const [a, r] of animals.rigs) if (r.legs) for (const [b, k] of [[BONES.hips, 1.15], [BONES.chest, 1.2], [BONES.neckA, 0.8], [BONES.neckB, 0.55], [BONES.head, 0.6]]) { v.copy(r.P[b]).applyMatrix4(r.body); if (b === BONES.hips) { const f = a.forward; for (const s of [-0.9, 0, 0.9]) this.#disc(v.x + f.x * a.sp.hip * s * 0.45, v.z + f.z * a.sp.hip * s * 0.45, a.sp.girth * k * a.scale, v.y + a.sp.girth * 0.75 * a.scale, a.hip * 0.5, 2); } else this.#disc(v.x, v.z, a.sp.girth * k * a.scale, v.y + a.sp.girth * 0.5 * a.scale, v.y - a.sp.girth, 2); }
    const hw = P.panel.width / 2, hd = P.panel.depth / 2; bots.list.forEach((bot, i) => {
      const { post, spot } = world.bots[i], m = bot.head.matrixWorld; if (Math.max(Math.abs(spot.x - corner.x - half), Math.abs(spot.z - corner.y - half)) > half + 1) return;
      for (let x = -hw; x <= hw + 0.001; x += hw / 10) for (let z = -hd; z <= hd + 0.001; z += hd / 7) { v.set(x, P.panel.thickness / 2, z).applyMatrix4(m); this.#disc(v.x, v.z, 0.05, v.y + 0.004, v.y - 0.33, 3); }
      if (post.lean < 0.3) { const t = post.place({ x: 0, y: PIPE_TOP, z: 0 }); this.#disc(t.x, t.z, 0.06, t.y, PIPE_BASE, 3); }
    });
    this.texture.needsUpdate = true;
  }
}

const VERT = /* glsl */`
  attribute vec4 drop; attribute float rank; uniform highp sampler2D tRoof; uniform vec3 uCentre, uEdgeA, uEdgeB; uniform vec2 uDrift, uWind, uCorner; uniform float uClock, uThin, uPx, uDripEvery, uShutter, uBox; uniform vec3 uSH[ 9 ], uLampAt, uLampWay; uniform vec4 uLamp; varying float vA, vAcross, vAlong; varying vec3 vLight;
  ${LENS} ${BARE}
  float h1( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
  vec4 roof( vec2 p ) { ivec2 c = ivec2( floor( ( p - uCorner ) / ${CELL} ) ); return any( lessThan( c, ivec2( 0 ) ) ) || any( greaterThanEqual( c, ivec2( ${N} ) ) ) ? vec4( -0.055, -99.0, -0.055, 0.0 ) : texelFetch( tRoof, c, 0 ); }
  void main() {
    float D = drop.w, vt = max( 0.1, 9.65 - 10.3 * exp( -0.6 * D ) ), id = rank * 977.0 + drop.x * 131.0, since = -1.0, ends = 0.24; vec3 at, V, land = vec3( 0.0 ); vA = 0.0; vAcross = position.x; vAlong = position.y;
    bool drip = rank < 0.0, on = true; vec2 wind = uWind;
    if ( drip ) { // water that ran down the panel leaves its lower edge
      float every = uDripEvery * ${QUEUE.toFixed(1)} * ( 0.6 + 0.8 * drop.z ), clock = uClock / every + drop.y, t = fract( clock ) * every; on = t < 1.1 && uDripEvery < 60.0; at = mix( uEdgeA, uEdgeB, drop.x ); at.y -= 4.905 * t * t; at.xz += wind * t * t * 0.35; V = vec3( wind.x * t * 0.7, - 9.81 * t, wind.y * t * 0.7 ); vt = max( 0.5, 9.81 * t ); id += floor( clock );
      vec4 r = roof( at.xz ); if ( at.y < r.x && r.w < 2.5 ) { float fall = sqrt( max( 0.0, 2.0 * ( mix( uEdgeA.y, uEdgeB.y, drop.x ) - r.x ) / 9.81 ) ); since = max( 0.0, t - fall ); land = vec3( at.x, r.x, at.z ); }
    } else {
      on = rank < exp( - uThin * D ); float H = ${HIGH.toFixed(1)} + vt * ends, turn = drop.y - vt * uClock / H, y = fract( turn ) * H - vt * ends; id += floor( turn );
      vec2 xz = fract( drop.xz + vec2( h1( id ), h1( id + 3.7 ) ) + ( uDrift - uCentre.xz ) / uBox ) * uBox - uBox * 0.5 + uCentre.xz; at = vec3( xz.x, y, xz.y ); V = vec3( wind.x, - vt, wind.y );
      // Look back up the way it came: the first thing in its path is where it ended
      for ( int k = 8; k >= 0; k -- ) { float up = float( k ) * 0.31; vec2 q = xz - wind * ( up / vt ); vec4 r = roof( q ); if ( y + up < r.x && y + up > r.y ) { since = ( r.x - y ) / vt; land = vec3( xz.x - wind.x * since, r.x, xz.y - wind.y * since ); break; } }
      if ( on ) { vec2 off = abs( xz - uCentre.xz ) / ( uBox * 0.5 ); vA = 1.0 - smoothstep( 0.75, 1.0, max( off.x, off.y ) ); }
    }
    if ( drip ) vA = 1.0; gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); if ( ! on || vA <= 0.0 ) return; bool splash = since >= 0.0; if ( splash != ( position.z > 0.5 ) || since > ends ) return;
    vec3 a, b; float w;
    if ( splash ) { // a little crown of droplets, thrown up and pulled back down
      float n = position.z + id * 1.7, turn = 6.2832 * h1( n ), hard = 0.4 + 0.5 * min( D / 3.0, 1.4 ); vec3 v = vec3( cos( turn ), 0.0, sin( turn ) ) * ( 0.25 + 0.6 * h1( n + 1.3 ) ) * hard; v.y = ( 0.7 + 1.1 * h1( n + 2.1 ) ) * hard; vec3 p = land + v * since; p.y += 0.004 - 4.905 * since * since; if ( p.y < land.y ) return;
      a = ( viewMatrix * vec4( p, 1.0 ) ).xyz; b = ( viewMatrix * vec4( p - ( v - vec3( 0.0, 9.81 * since, 0.0 ) ) * 0.006, 1.0 ) ).xyz; w = 0.00045 + 0.0005 * h1( n + 5.0 ); vA *= 0.75 * ( 1.0 - since / ends ) * ( 1.0 - smoothstep( 6.0, 9.0, - a.z ) );
    } else { a = ( viewMatrix * vec4( at, 1.0 ) ).xyz; b = ( viewMatrix * vec4( at - V * uShutter, 1.0 ) ).xyz; w = D * 0.0005; float s = length( b - a ); vA *= uBox < ${BOX.toFixed(1)} ? min( 0.85, 5.0 * w / ( s + 2.0 * w ) ) * smoothstep( 0.12, 0.45, - a.z ) : min( drip ? 0.42 : 0.5, ( drip ? 10.0 : 38.0 ) * w / max( s, 0.004 ) ) * smoothstep( 0.5, 2.4, - a.z ); } // a pixel sees a falling drop only for part of the exposure
    if ( a.z > -0.12 || b.z > -0.12 ) return; float thin = max( w, 0.55 * uPx * - a.z ); vA *= max( w / thin, 0.3 ); vec3 along = b - a; if ( length( along ) < 2.0 * w ) along = normalize( along + vec3( 0.0, 1e-5, 0.0 ) ) * 2.0 * w;
    vec3 side = normalize( cross( along, a ) ) * thin; gl_Position = seen( vec4( a + along * position.y + side * position.x, 1.0 ) );
    vLight = bare( max( vec3( 0.0 ), uSH[ 0 ] + uSH[ 1 ] - uSH[ 6 ] - uSH[ 8 ] ) * 0.3183 ); // a drop is a lens: it shows the bright sky
    if ( uLamp.w > 0.0 ) { vec3 to = a - uLampAt; float far = max( length( to ), 0.15 ); vLight += uLamp.rgb * pow( max( dot( to / far, uLampWay ), 0.0 ), uLamp.w ) * 0.2 / ( far * far ); } // close to a lamp it lights up
  }`;
const FRAG = /* glsl */`
  varying float vA, vAcross, vAlong; varying vec3 vLight; uniform float uClip;
  void main() { gl_FragColor = vec4( min( vLight * 1.05, vec3( uClip ) ), vA * ( 1.0 - 0.8 * vAcross * vAcross ) * ( 1.0 - 0.7 * vAlong ) ); }`;

export class Rainfall {
  constructor(scene, world, count) {
    this.world = world; this.shelter = new Shelter(world); this.wind = { x: 0, z: 0 }; const v = (value) => ({ value });
    this.u = { tRoof: v(this.shelter.texture), uCorner: v(this.shelter.corner), uCentre: v(new THREE.Vector3()), uEdgeA: v(new THREE.Vector3()), uEdgeB: v(new THREE.Vector3()), uDrift: v(new THREE.Vector2()), uWind: v(new THREE.Vector2()), uClock: v(0), uThin: v(9), uPx: v(0.001), uDripEvery: v(99), uShutter: v(EYE), uBox: v(BOX), uSH: U.uSH, uClip: U.uClip, uLens: U.uLens, uLamp: U.uLamp, uLampAt: U.uLampAt, uLampWay: U.uLampWay, uBare: U.uBare };
    // One streak and five splash droplets for each drop
    const g = new THREE.InstancedBufferGeometry(), pos = [], idx = []; for (let q = 0; q < 6; q++) { const b = q * 4; for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) pos.push(x, y, q); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); } g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const drips = SITES * QUEUE, n = drips + count, drop = new Float32Array(n * 4), rank = new Float32Array(n), L = mpLambda(WETTEST), top = 1 - Math.exp(-L * 5), site = Array.from({ length: SITES }, Math.random);
    for (let i = 0; i < n; i++) { const d = i < drips; drop.set(d ? [(Math.floor(i / QUEUE) + 0.2 + 0.6 * site[Math.floor(i / QUEUE)]) / SITES, (i % QUEUE) / QUEUE + site[Math.floor(i / QUEUE)] * 9.7 + Math.random() * 0.09, (site[Math.floor(i / QUEUE)] * 5.3) % 1, DRIP * (0.75 + 0.35 * Math.random())] : [Math.random(), Math.random(), Math.random(), 0.5 - Math.log(1 - Math.random() * top) / L], i * 4); rank[i] = d ? -1 : Math.random(); }
    g.setAttribute('drop', new THREE.InstancedBufferAttribute(drop, 4)); g.setAttribute('rank', new THREE.InstancedBufferAttribute(rank, 1)); g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false; scene.add(this.mesh);
  }
  place() { this.shelter.place(); }
  /** `shutter`: for how long a camera's picture is exposed; short exposures freeze the drops. A camera sees mostly the drops close to it, so they all fall there. */
  update(dt, camera, height, animals, bots, shutter) {
    const { u, world, wind } = this, R = world.now.rain, box = shutter ? CLOSE : BOX; u.uShutter.value = shutter ?? EYE; u.uBox.value = box; this.mesh.visible = R > 0.05; if (!this.mesh.visible) return;
    const w = world.bot.wind.at(2.5), k = 1 - Math.exp(-dt / 0.45); wind.x += (w.x - wind.x) * k; wind.z += (w.z - wind.z) * k; // drops need about half a second to follow a gust
    u.uWind.value.set(wind.x, wind.z); u.uDrift.value.x = (u.uDrift.value.x + wind.x * dt) % (BOX * 64); u.uDrift.value.y = (u.uDrift.value.y + wind.z * dt) % (BOX * 64); u.uClock.value = (u.uClock.value + dt) % 600; u.uThin.value = mpLambda(R) - mpLambda(WETTEST);
    const e = camera.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1; u.uCentre.value.set(e[12] - (e[8] / l) * box * 0.36, 0, e[14] - (e[10] / l) * box * 0.36); u.uPx.value = 2 / (camera.projectionMatrix.elements[5] * height); this.shelter.update(dt, animals, bots, u.uCentre.value);
    // Water drips from the panel nearest to you
    const away = (s) => Math.hypot(s.x - e[12], s.z - e[14]), i = world.spots.reduce((p, s, k) => (away(s) < away(world.spots[p]) ? k : p), 0), m = bots.list[i].head.matrixWorld, { width, depth, thickness } = P.panel; for (const [q, x] of [[u.uEdgeA, -0.47], [u.uEdgeB, 0.47]]) q.value.set(x * width, -thickness / 2, depth / 2 + 0.003).applyMatrix4(m);
    const caught = Math.max(0, world.bots[i].post.panelNormal.y) * width * depth * (R / 3.6e6), one = (Math.PI / 6) * (DRIP / 1000) ** 3; u.uDripEvery.value = Math.min(99, (SITES * one) / Math.max(caught, 1e-12)); // seconds between drips at one spot
  }
}
