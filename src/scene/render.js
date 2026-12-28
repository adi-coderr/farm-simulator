// Turns the lit scene into a picture: high dynamic range, soft contact shading, lens glare, exposure and film curve.
import * as THREE from 'three';
import { U } from './shading.js';

const VERT = 'out vec2 vUv; void main(){ vUv = vec2( ( gl_VertexID << 1 ) & 2, gl_VertexID & 2 ); gl_Position = vec4( vUv * 2.0 - 1.0, 0.0, 1.0 ); }';
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); tri.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), one = new THREE.Scene(), quad = new THREE.Mesh(tri, null); quad.frustumCulled = false; one.add(quad);

/** A full-screen drawing step. */
export function pass(fragmentShader, uniforms = {}, more = {}) {
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: `precision highp float; precision highp sampler3D; in vec2 vUv; out vec4 color;\n${fragmentShader}`, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...more });
  m.draw = (renderer, target, layer = 0) => { quad.material = m; renderer.setRenderTarget(target, layer); renderer.render(one, cam); }; return m;
}
export const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, ...o });

// Distance to the eye in metres, at half size
const DEPTH = /* glsl */`
  uniform highp sampler2D tDepth; uniform vec2 uNF;
  void main() { float z = texelFetch( tDepth, ivec2( gl_FragCoord.xy ) * 2, 0 ).r * 2.0 - 1.0; color = vec4( 2.0 * uNF.x * uNF.y / ( uNF.y + uNF.x - z * ( uNF.y - uNF.x ) ), 0.0, 0.0, 1.0 ); }`;
/** How much of the sky each point can see past its neighbours. */
const AO = /* glsl */`
  uniform highp sampler2D tFar; uniform vec4 uProj, uLens; uniform vec2 uPx;
  vec3 at( vec2 uv ) {
    float z = textureLod( tFar, uv, 0.0 ).r; vec2 p = ( ( uv * 2.0 - 1.0 ) - uProj.zw ) / uProj.xy;
    if ( uLens.x > 0.0 ) { float r = length( p ), t = r; for ( int i = 0; i < 2; i ++ ) { float q = t * t; t -= ( t * ( 1.0 + q * ( uLens.z + q * uLens.w ) ) - r ) / ( 1.0 + q * ( 3.0 * uLens.z + 5.0 * q * uLens.w ) ); } if ( r > 1e-4 ) p *= tan( t ) / r; } // back through the lens
    return vec3( p * z, - z );
  }
  void main() {
    vec3 p = at( vUv ); float d = - p.z; if ( d > 40.0 ) { color = vec4( 1.0, d, 0.0, 1.0 ); return; }
    vec3 r = at( vUv + vec2( uPx.x, 0.0 ) ) - p, l = p - at( vUv - vec2( uPx.x, 0.0 ) ), u = at( vUv + vec2( 0.0, uPx.y ) ) - p, b = p - at( vUv - vec2( 0.0, uPx.y ) );
    vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( b.z ) ? u : b ) );
    float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ), jit = fract( turn * 7.77 + 0.31 ), R = 0.12 + 0.045 * d, sum = 0.0;
    vec2 span = min( vec2( R ) * uProj.xy * 0.5 / d, vec2( 0.12 ) ), dir = vec2( cos( turn * 1.5708 ), sin( turn * 1.5708 ) );
    for ( int i = 0; i < 4; i ++ ) { // four ways out: how far does the horizon rise above the surface?
      float top = 0.0;
      for ( int k = 0; k < 4; k ++ ) { float f = ( float( k ) + jit ) * 0.25 + 0.03; vec3 v = at( clamp( vUv + dir * span * f * sqrt( f ), 0.0, 1.0 ) ) - p; float len = length( v ); top = max( top, ( dot( v, n ) / max( len, 1e-4 ) - 0.12 ) * ( 1.0 - smoothstep( 0.55, 1.0, len / ( R * 1.6 ) ) ) ); }
      sum += top; dir = vec2( - dir.y, dir.x );
    }
    color = vec4( mix( 1.0, clamp( 1.0 - sum / 4.0 * 1.5, 0.0, 1.0 ), 1.0 - smoothstep( 22.0, 40.0, d ) ), d, 0.0, 1.0 );
  }`;
const BLUR = /* glsl */`
  uniform sampler2D tAO; uniform vec2 uStep;
  void main() { vec2 c = texture( tAO, vUv ).rg; float s = c.r, w = 1.0; for ( int i = -3; i <= 3; i ++ ) { if ( i == 0 ) continue; vec2 q = texture( tAO, vUv + uStep * float( i ) ).rg; float k = exp( - float( i * i ) * 0.14 - abs( q.g - c.g ) / ( 0.02 * c.g + 0.015 ) ); s += q.r * k; w += k; } color = vec4( s / w, c.g, 0.0, 1.0 ); }`;
const DOWN = /* glsl */`
  uniform sampler2D tIn; uniform vec2 uPx; uniform float uTop;
  vec3 g( vec2 o ) { return min( texture( tIn, vUv + o * uPx ).rgb, vec3( uTop ) ); }
  void main() { color = vec4( g( vec2( 0 ) ) * 0.125 + ( g( vec2( -2, 2 ) ) + g( vec2( 2, 2 ) ) + g( vec2( -2, -2 ) ) + g( vec2( 2, -2 ) ) ) * 0.03125 + ( g( vec2( 0, 2 ) ) + g( vec2( 2, 0 ) ) + g( vec2( 0, -2 ) ) + g( vec2( -2, 0 ) ) ) * 0.0625 + ( g( vec2( -1, 1 ) ) + g( vec2( 1, 1 ) ) + g( vec2( -1, -1 ) ) + g( vec2( 1, -1 ) ) ) * 0.125, 1.0 ); }`;
const UP = /* glsl */`
  uniform sampler2D tIn; uniform vec2 uPx;
  void main() { vec3 s = vec3( 0.0 ); for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ ) s += texture( tIn, vUv + vec2( x, y ) * uPx ).rgb * float( ( 2 - abs( x ) ) * ( 2 - abs( y ) ) ); color = vec4( s / 16.0, 0.75 ); }`;
/** Camera-like film curve (Timothy Lottes, 2016): mid grey stays put, bright things roll off to white. */
const curve = (() => { const a = 1.34, d = 0.985, top = 14, i = 0.18, o = 0.205, p = Math.pow, n = (p(top, a * d) - p(i, a * d)) * o; return [a, a * d, (-p(i, a) + p(top, a) * o) / n, (p(top, a * d) * p(i, a) - p(top, a) * p(i, a * d) * o) / n].map((v) => v.toFixed(6)); })();
export const FILM = /* glsl */`
  vec3 film( vec3 c ) {
    const vec3 Y = vec3( 0.2126, 0.7152, 0.0722 ); c = mix( vec3( dot( c, Y ) ), max( c, 0.0 ), 0.88 ); // a little mixing, so that very bright colours turn white
    c = pow( c, vec3( ${curve[0]} ) ) / ( pow( c, vec3( ${curve[1]} ) ) * ${curve[2]} + ${curve[3]} );
    return clamp( mix( vec3( dot( c, Y ) ), c, 1.2 ), 0.0, 1.0 );
  }`;
const OUT = /* glsl */`
  uniform sampler2D tScene, tAO, tGlare; uniform float uExposure, uAO, uBeta, uGlare, uSharp, uDark; uniform vec2 uPx; ${FILM}
  void main() {
    vec3 c = texture( tScene, vUv ).rgb; vec2 a = texture( tAO, vUv ).rg;
    vec3 n = texture( tScene, vUv + vec2( 0.0, uPx.y ) ).rgb, s = texture( tScene, vUv - vec2( 0.0, uPx.y ) ).rgb, e = texture( tScene, vUv + vec2( uPx.x, 0.0 ) ).rgb, w = texture( tScene, vUv - vec2( uPx.x, 0.0 ) ).rgb; // crisper edges, without halos
    c = clamp( c + ( c - ( n + s + e + w ) * 0.25 ) * uSharp, min( c, min( min( n, s ), min( e, w ) ) ), max( c, max( max( n, s ), max( e, w ) ) ) );
    c *= mix( 1.0, a.r, uAO * exp( - uBeta * a.g ) ); c = mix( c, texture( tGlare, vUv ).rgb, uGlare ) * uExposure;
    { float rods = dot( c, vec3( 0.06, 0.56, 0.38 ) ); c = mix( c, rods * vec3( 0.56, 0.9, 1.5 ), uDark * 0.72 * ( 1.0 - smoothstep( 0.1, 0.9, rods ) ) ); } // in the dark the eye hardly sees colour, and blue looks brightest
    c = film( c ); c = mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) );
    color = vec4( c + ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) / 255.0, 1.0 );
  }`;

export class Picture {
  constructor(renderer) {
    this.r = renderer; const v = (value) => ({ value });
    this.depth = pass(DEPTH, { tDepth: v(null), uNF: v(new THREE.Vector2()) }); this.ao = pass(AO, { tFar: v(null), uProj: v(new THREE.Vector4()), uLens: U.uLens, uPx: v(new THREE.Vector2()) });
    this.blur = pass(BLUR, { tAO: v(null), uStep: v(new THREE.Vector2()) }); this.down = pass(DOWN, { tIn: v(null), uPx: v(new THREE.Vector2()), uTop: v(1e4) });
    this.up = pass(UP, { tIn: v(null), uPx: v(new THREE.Vector2()) }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor });
    this.out = pass(OUT, { tScene: v(null), tAO: v(null), tGlare: v(null), uExposure: v(1), uAO: v(1), uBeta: v(0), uGlare: v(0.035), uSharp: v(0.5), uDark: v(0), uPx: v(new THREE.Vector2()) });
    this.scale = devicePixelRatio > 1.5 ? 0.8 : 1; this.slow = 0; this.quick = 0; this.w = this.h = 0;
  }
  size(w, h, scale = this.scale) {
    w = Math.max(2, Math.round(w * scale)); h = Math.max(2, Math.round(h * scale)); if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.#free();
    this.scene = target(w, h, { depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2); this.far = target(hw, hh, { format: THREE.RedFormat, type: THREE.FloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter }); this.a = target(hw, hh, { format: THREE.RGFormat }); this.b = target(hw, hh, { format: THREE.RGFormat });
    this.chain = []; for (let i = 0, x = Math.ceil(hw / 2), y = Math.ceil(hh / 2); i < 5 && Math.min(x, y) > 6; i++) { this.chain.push(target(x, y)); x = Math.ceil(x / 2); y = Math.ceil(y / 2); }
  }
  #free() { for (const t of [this.scene, this.far, this.a, this.b, ...(this.chain ?? [])]) { t?.depthTexture?.dispose(); t?.dispose(); } }
  /** Lower the resolution when frames come late, raise it again when there is time to spare. */
  pace(ms) {
    if (ms > 250) return; this.slow = ms > 19 ? this.slow + 1 : Math.max(0, this.slow - 0.5); this.quick = ms < 17.6 ? this.quick + 1 : 0;
    if (this.slow > 24 && this.scale > 0.5) { this.scale = Math.max(0.5, this.scale * 0.88); this.slow = 0; this.quick = -600; return true; }
    if (this.quick > 300 && this.scale < 1) { this.scale = Math.min(1, this.scale * 1.08); this.quick = -300; return true; }
  }
  /** The scene as light, with its shading and glare. Anything brighter than `top` counts as `top` for the glare. */
  light(scene, camera, top) {
    const { r, depth, ao, blur, down, up } = this, p = camera.projectionMatrix.elements, lens = U.uLens.value; r.setRenderTarget(this.scene); r.render(scene, camera);
    depth.uniforms.tDepth.value = this.scene.depthTexture; depth.uniforms.uNF.value.set(camera.near, camera.far); depth.draw(r, this.far); ao.uniforms.tFar.value = this.far.texture; if (lens.x) ao.uniforms.uProj.value.set(lens.x, lens.y, 0, 0); else ao.uniforms.uProj.value.set(p[0], p[5], -p[8], -p[9]); ao.uniforms.uPx.value.set(1 / this.far.width, 1 / this.far.height); ao.draw(r, this.a);
    for (const [from, to, x, y] of [[this.a, this.b, 1 / this.a.width, 0], [this.b, this.a, 0, 1 / this.a.height]]) { blur.uniforms.tAO.value = from.texture; blur.uniforms.uStep.value.set(x, y); blur.draw(r, to); }
    let from = this.scene; down.uniforms.uTop.value = top; for (const t of this.chain) { down.uniforms.tIn.value = from.texture; const k = from === this.scene ? 2 : 1; down.uniforms.uPx.value.set(k / from.width, k / from.height); down.draw(r, t); from = t; }
    r.autoClear = false; for (let i = this.chain.length - 1; i > 0; i--) { const s = this.chain[i]; up.uniforms.tIn.value = s.texture; up.uniforms.uPx.value.set(1 / s.width, 1 / s.height); up.draw(r, this.chain[i - 1]); } r.autoClear = true;
  }
  /** The whole picture as your eyes would see it, on the screen. */
  draw(scene, camera, { exposure, occlusion, beta, dark }) {
    this.light(scene, camera, 60 / exposure); const { r, out } = this, u = out.uniforms; u.tScene.value = this.scene.texture; u.tAO.value = this.a.texture; u.tGlare.value = this.chain[0].texture; u.uPx.value.set(1 / this.w, 1 / this.h); u.uExposure.value = exposure; u.uAO.value = occlusion; u.uBeta.value = beta; u.uDark.value = dark; out.draw(r, null);
  }
}
