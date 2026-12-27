// The block of soil in the side panel: cut open along the front legs and coloured by how wet each layer is.
// It has its own small renderer and only draws again when something in the ground has changed.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PRODUCT as P } from '../config.js';
import { standing } from '../physics/land.js';
import { PIPE_BASE } from '../physics/post.js';
import { DZ, LAYERS, saturation } from '../physics/soil.js';

const D = LAYERS * DZ, LEG = P.stand.width / 2 - P.stand.legWidth / 2, X = [-0.44, 0.6], BACK = -0.36;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Surface of the block: level round the stand, a crop ridge to the right, clods everywhere. */
const top = (x, z) => 0.075 * (0.5 - 0.5 * Math.cos((2 * Math.PI * x) / 0.75)) * smooth(0.13, 0.34, Math.abs(x)) + 0.006 * Math.sin(x * 47 + Math.sin(z * 31) * 2) * Math.sin(z * 53 + x * 13) + 0.004 * Math.sin(x * 91 - z * 77);

const NOISE = /* glsl */`
  float h13( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
  float vn( vec3 p ) { vec3 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( h13( i ), h13( i + vec3( 1, 0, 0 ) ), f.x ), mix( h13( i + vec3( 0, 1, 0 ) ), h13( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( h13( i + vec3( 0, 0, 1 ) ), h13( i + vec3( 1, 0, 1 ) ), f.x ), mix( h13( i + vec3( 0, 1, 1 ) ), h13( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
  float fbm( vec3 p ) { return vn( p ) * 0.5 + vn( p * 2.1 ) * 0.27 + vn( p * 4.3 ) * 0.15 + vn( p * 8.7 ) * 0.08; }
  /** Lumps: distance to the nearest centre, and a random number for that lump. */
  vec2 lumps( vec3 p ) { vec3 i = floor( p ), f = p - i; vec2 b = vec2( 9.0, 0.0 ); for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ ) for ( int z = -1; z <= 1; z ++ ) { vec3 o = vec3( x, y, z ), q = i + o; float r = h13( q ); vec3 d = o + vec3( r, h13( q + 7.0 ), h13( q + 19.0 ) ) - f; float l = dot( d, d ); if ( l < b.x ) b = vec2( l, r ); } return vec2( sqrt( b.x ), b.y ); }`;

export class Cutaway {
  constructor(holder) {
    this.holder = holder; const canvas = holder.querySelector('canvas'), r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })); r.toneMapping = THREE.NeutralToneMapping;
    const scene = (this.scene = new THREE.Scene()), pm = new THREE.PMREMGenerator(r), room = new RoomEnvironment(); scene.environment = pm.fromScene(room, 0.04).texture; scene.environmentIntensity = 0.55; pm.dispose(); room.dispose();
    const sun = new THREE.DirectionalLight('#fff3e0', 2.6); sun.position.set(-0.6, 1.5, 1.1); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -0.8, right: 0.8, top: 0.8, bottom: -0.8, near: 0.1, far: 4 }); sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0008; sun.shadow.radius = 3; r.shadowMap.enabled = true; scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(17, 1.4, 0.5, 12);

    // Soil: top, front and right faces
    this.wet = new THREE.DataTexture(new Float32Array(LAYERS), 1, LAYERS, THREE.RedFormat, THREE.FloatType); this.wet.magFilter = this.wet.minFilter = THREE.LinearFilter;
    const soil = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
    soil.onBeforeCompile = (s) => {
      s.uniforms.tWet = { value: this.wet }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float deep; varying float vDeep; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = deep; vP = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tWet; varying float vDeep; varying vec3 vP; float wet = 0.0, bumpy = 0.0;${NOISE}`)
        .replace('#include <color_fragment>', /* glsl */`{
          float d = max( vDeep, 0.0 ), wave = ( fbm( vP * 9.0 ) - 0.5 ) * 0.05; wet = texture2D( tWet, vec2( 0.5, clamp( ( d + wave * 0.5 ) / ${D.toFixed(2)}, 0.01, 0.99 ) ) ).r;
          vec2 big = lumps( vP * 34.0 ), small = lumps( vP * 95.0 ), stone = lumps( vP * vec3( 13.0, 17.0, 13.0 ) ); float grain = fbm( vP * 60.0 );
          vec3 c = mix( vec3( 0.36, 0.235, 0.14 ), vec3( 0.47, 0.25, 0.125 ), smoothstep( 0.17, 0.3, d + wave ) ); c *= 0.62 + 0.5 * grain + 0.22 * big.y + 0.12 * small.y;
          c *= mix( 1.0, smoothstep( 0.75, 0.35, big.x ) * 0.45 + 0.62, 0.8 ); bumpy = ( 0.5 - big.x ) * 0.007 + ( 0.5 - small.x ) * 0.0022 + grain * 0.004;
          float s = step( 0.86, stone.y ) * smoothstep( 0.27, 0.24, stone.x + ( grain - 0.5 ) * 0.12 ); c = mix( c, vec3( 0.42, 0.39, 0.35 ) * ( 0.75 + 0.5 * grain ), s ); bumpy += s * sqrt( max( 0.0, 0.075 - stone.x * stone.x ) ) * 0.05;
          diffuseColor.rgb = mix( c, c * vec3( 0.2, 0.27, 0.44 ), smoothstep( 0.05, 0.95, wet ) );
        }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( 0.96, 0.42, smoothstep( 0.6, 1.0, wet ) );')
        .replace('#include <normal_fragment_maps>', '{ vec3 a = dFdx( - vViewPosition ), b = dFdy( - vViewPosition ), q = cross( b, normal ), w = cross( normal, a ); float k = dot( a, q ); vec3 m = abs( k ) * normal - sign( k ) * ( dFdx( bumpy ) * q + dFdy( bumpy ) * w ); float l = dot( m, m ); if ( l > 1e-24 && l < 1e12 ) normal = m * inversesqrt( l ); }');
    };
    const face = (cols, rows, at) => {
      const p = [], d = [], idx = []; for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const [x, y, z, deep] = at(i / cols, j / rows); p.push(x, y, z); d.push(deep); }
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const q = j * (cols + 1) + i; idx.push(q, q + cols + 1, q + 1, q + 1, q + cols + 1, q + cols + 2); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('deep', new THREE.Float32BufferAttribute(d, 1)); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, soil); m.castShadow = m.receiveShadow = true; scene.add(m); return m;
    };
    const lerp = (a, b, t) => a + (b - a) * t; face(150, 60, (u, v) => { const x = lerp(X[0], X[1], u), z = lerp(BACK, LEG, v); return [x, top(x, z), z, 0]; });
    face(150, 40, (u, v) => { const x = lerp(X[0], X[1], u), t = top(x, LEG); return [x, lerp(t, -D, v), LEG, lerp(0, D, v)]; }); face(60, 40, (u, v) => { const z = lerp(LEG, BACK, u), t = top(X[1], z); return [X[1], lerp(t, -D, v), z, lerp(0, D, v)]; });

    // Water standing on the surface, with its cut edge
    this.water = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0), new THREE.MeshPhysicalMaterial({ color: '#4d7fae', roughness: 0.04, transparent: true, opacity: 0.62, depthWrite: false })); this.water.scale.set(X[1] - X[0] - 0.001, 0.05, LEG - BACK - 0.001); this.water.position.set((X[0] + X[1]) / 2, 0, (LEG + BACK) / 2); scene.add(this.water);

    // The stand and the start of the pipe, leaning about the same point as in the physics
    const steel = new THREE.MeshStandardMaterial({ color: '#a7adb3', metalness: 0.75, roughness: 0.42 }), navy = new THREE.MeshStandardMaterial({ color: '#16296b', roughness: 0.4 }), white = new THREE.MeshPhysicalMaterial({ color: '#f1efe8', roughness: 0.35, clearcoat: 0.3 });
    this.lean = new THREE.Group(); this.stand = new THREE.Group(); this.lean.add(this.stand); scene.add(this.lean); const S = P.stand;
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; this.stand.add(o); return o; }, box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
    this.legs = [-1, 1].flatMap((x) => [-1, 1].map((z) => add(box(S.legWidth, 1, S.legWidth), steel, x * LEG, 0, z * LEG))); add(box(S.width, 0.03, S.width), steel, 0, S.height - 0.015, 0);
    for (const y of [0.09, 0.19]) for (const s of [-1, 1]) { add(box(S.width - 0.02, 0.016, 0.012), steel, 0, y, s * LEG); add(box(0.012, 0.016, S.width - 0.02), steel, s * LEG, y, 0); }
    const R = P.pipe.outerDiameter / 2, base = PIPE_BASE, collar = P.collar.bottomHeight; add(new THREE.CylinderGeometry(P.collar.diameter / 2, P.collar.diameter / 2, collar, 48), navy, 0, base + collar / 2, 0); add(new THREE.CylinderGeometry(R, R, 0.5, 48), white, 0, base + 0.25, 0);

    this.marks = [5, 30, 55].map((cm) => { const e = document.createElement('span'); holder.append(e); return { cm, e, at: new THREE.Vector3(X[1], 0.02 - cm / 100, LEG) }; }); this.axis = new THREE.Vector3(); this.key = '';
    new ResizeObserver(() => this.#size()).observe(holder); this.#size();
  }
  #size() {
    const w = this.holder.clientWidth, h = this.holder.clientHeight; if (!w || !h) return; this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.setSize(w, h, false); const c = this.camera; c.aspect = w / h;
    const far = 3.75 * Math.max(1, 1.42 / c.aspect), mid = new THREE.Vector3(0.09, -0.19, -0.12); c.position.set(mid.x + far * 0.4, mid.y + far * 0.34, mid.z + far * 0.85); c.lookAt(mid); c.updateProjectionMatrix(); c.updateMatrixWorld();
    for (const m of this.marks) { const p = m.at.clone().project(c); m.e.style.transform = `translate(${((p.x * 0.5 + 0.5) * w - 6).toFixed(1)}px,${((0.5 - p.y * 0.5) * h).toFixed(1)}px) translate(-100%,-50%)`; } this.key = '';
  }
  /** Draws only when the wetness, the water, the digging depth or the lean has visibly changed. */
  update({ soil, post }) {
    const c = Math.cos(post.spot.yaw), s = Math.sin(post.spot.yaw), { x, z } = post.phi, px = x * c - z * s, pz = x * s + z * c, a = Math.hypot(px, pz); // lean, in the product's own axes
    const S = Array.from(soil.th, saturation), key = [...S.map((v) => Math.round(v * 150)), Math.round(soil.pond * 4000), Math.round(post.depth * 100), Math.round(px * 400), Math.round(pz * 400)].join(); if (key === this.key || !this.holder.clientWidth) return; this.key = key;
    S.forEach((v, i) => { this.wet.image.data[i] = v; }); this.wet.needsUpdate = true; this.water.visible = soil.pond > 0.0004; this.water.position.y = standing(soil.pond).level - 0.006; // the stand's level ground is 0 here
    const d = post.depth; this.lean.position.y = -d / 2; this.stand.position.y = d / 2; this.lean.quaternion.setFromAxisAngle(a > 1e-9 ? this.axis.set(px / a, 0, pz / a) : this.axis.set(1, 0, 0), a); for (const l of this.legs) { l.scale.y = P.stand.height + d; l.position.y = (P.stand.height - d) / 2; }
    for (const { cm, e } of this.marks) { const t = `${cm} cm deep: ${Math.round(saturation(soil.at(cm / 100 - 0.01)) * 100)}% wet`; if (e.textContent !== t) e.textContent = t; }
    this.renderer.render(this.scene, this.camera);
  }
}
