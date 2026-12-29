// The sky, computed from physics: sunlight scattered by air and haze, three-dimensional clouds that the light is
// marched through, fog, the moon and stars. The same sky then lights the farm. Its total light always equals the weather
// model's figure in W/m2.
import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { BARE, LENS, SKY_UV, U, UNIT } from './shading.js';
import { pass, target } from './render.js';
import { CASCADES, SHADE } from './plants.js';
import { SOLAR_CONSTANT, twilight } from '../physics/sun.js';

const DIM = 0.3, STARS = 2e-5; // W/m2: below DIM the picture is lit as if it had this much, and shown darker; light on a clear night without a moon

const AIR = /* glsl */`
  const float RE = 6371e3, RA = 6451e3; const vec3 BR = vec3( 5.8e-6, 13.56e-6, 33.1e-6 ), BO = vec3( 0.65e-6, 1.88e-6, 0.085e-6 ); uniform float uHaze;
  float shell( vec3 o, vec3 d, float r ) { float b = dot( o, d ), c = dot( o, o ) - r * r, q = b * b - c; return q < 0.0 ? -1.0 : - b + sqrt( q ); }
  bool ground( vec3 o, vec3 d ) { float b = dot( o, d ), c = dot( o, o ) - RE * RE, q = b * b - c; return b < 0.0 && q > 0.0; }
  vec3 amount( float h ) { return vec3( exp( - h / 8000.0 ), exp( - h / 1300.0 ), max( 0.0, 1.0 - abs( h - 25e3 ) / 15e3 ) ); } // air, haze, ozone
  vec3 fade( vec3 n ) { return exp( - ( BR * n.x + uHaze * 1.1 * n.y + BO * n.z ) ); }
  vec3 toSun( vec3 p, vec3 s ) { if ( ground( p, s ) ) return vec3( 0.0 ); float L = shell( p, s, RA ); vec3 n = vec3( 0.0 ); float a = 0.0; for ( int i = 1; i <= 8; i ++ ) { float f = float( i ) / 8.0, b = f * f * L, m = 0.5 * ( a + b ); n += amount( length( p + s * m ) - RE ) * ( b - a ); a = b; } return fade( n ); }`;
const SCATTER = /* glsl */`
  uniform vec3 uSunDir, uMoonDir; uniform float uBoost, uGlow, uStars, uSet, uMoon; ${AIR}
  vec3 lamp( vec3 o, vec3 d, vec3 s ) {
    float L = shell( o, d, RA ), mu = dot( d, s ), g = 0.76, a = 0.0; vec3 n = vec3( 0.0 ), R = vec3( 0.0 ), M = vec3( 0.0 );
    for ( int i = 1; i <= 28; i ++ ) { float f = float( i ) / 28.0, b = f * f * L, m = 0.5 * ( a + b ), h; vec3 p = o + d * m, k = amount( length( p ) - RE ) * ( b - a ); vec3 T = fade( n + k * 0.5 ) * toSun( p, s ); R += T * k.x; M += T * k.y; n += k; a = b; }
    float pr = 0.0596831 * ( 1.0 + mu * mu ) + 0.028, pm = 0.0795775 * ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * mu, 1.5 ) + 0.022; // second terms: light scattered more than once
    return R * BR * pr + M * uHaze * pm;
  }
  void main() {
    float az = ( vUv.x - 0.5 ) * 6.2831853, e = vUv.y * 2.0 - 1.0, el = max( e * abs( e ), 0.0 ) * 1.5707963; vec3 d = vec3( cos( az ) * cos( el ), sin( el ), sin( az ) * cos( el ) ), o = vec3( 0.0, RE + 50.0, 0.0 );
    float low = exp( - 5.0 * d.y ), west = max( 0.0, dot( normalize( d.xz + 1e-5 ), normalize( uSunDir.xz + 1e-5 ) ) ); // after sunset most light reaches us after several bounces
    vec3 glow = mix( vec3( 0.42, 0.64, 1.15 ), mix( vec3( 0.85, 0.76, 0.9 ), vec3( 1.75, 0.86, 0.34 ), west * west ), low * 0.85 ) * ( 0.55 + 0.9 * low ) * ( 0.75 + 0.6 * west ) * uGlow + vec3( 0.5, 0.72, 1.2 ) * ( 0.8 + 0.7 * low ) * uStars;
    vec3 c = glow; if ( uSet > 0.0 ) c += lamp( o, d, uSunDir ) * uSet; if ( uMoon > 0.0 ) c += lamp( o, d, uMoonDir ) * uMoon; color = vec4( c * uBoost, 1.0 );
  }`;

// Tiling noise for the clouds: cells that puff outward, in four sizes
const PUFF = /* glsl */`
  uniform float uZ;
  vec3 h3( vec3 p, float n ) { p = mod( p, n ); p = vec3( dot( p, vec3( 127.1, 311.7, 74.7 ) ), dot( p, vec3( 269.5, 183.3, 246.1 ) ), dot( p, vec3( 113.5, 271.9, 124.6 ) ) ); return fract( sin( p ) * 43758.5453 ); }
  float cells( vec3 p, float n ) { p *= n; vec3 i = floor( p ), f = p - i; float d = 1.0; for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ ) for ( int z = -1; z <= 1; z ++ ) { vec3 o = vec3( x, y, z ), q = o + h3( i + o, n ) - f; d = min( d, dot( q, q ) ); } return 1.0 - min( 1.0, d ); }
  float grad( vec3 p, float n ) { p *= n; vec3 i = floor( p ), f = p - i, u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ); float s = 0.0; for ( int k = 0; k < 8; k ++ ) { vec3 o = vec3( k & 1, ( k >> 1 ) & 1, k >> 2 ), w = mix( 1.0 - u, u, o ); s += dot( h3( i + o, n ) * 2.0 - 1.0, f - o ) * w.x * w.y * w.z; } return s; }
  void main() {
    vec3 p = vec3( vUv, uZ ); float n = 0.0, a = 0.55, f = 4.0; for ( int i = 0; i < 5; i ++ ) { n += a * grad( p, f ); f *= 2.0; a *= 0.52; } n = clamp( n * 0.9 + 0.5, 0.0, 1.0 );
    float w = cells( p, 5.0 ) * 0.625 + cells( p, 10.0 ) * 0.25 + cells( p, 20.0 ) * 0.125;
    color = vec4( clamp( w + ( 1.0 - w ) * ( n * 1.5 - 0.75 ), 0.0, 1.0 ), cells( p, 9.0 ), cells( p, 18.0 ), cells( p, 34.0 ) );
  }`;
const CLOUD = /* glsl */`
  uniform sampler3D tPuff; uniform sampler2D tAir; uniform vec3 uSunDir, uSunCol, uDrift; uniform float uCover, uEdge, uHaze; ${SKY_UV}
  const float RE = 6371e3; uniform vec2 uSlab;
  float shell( vec3 d, float h ) { float b = RE * d.y, c = - h * ( 2.0 * RE + h ); return - b + sqrt( b * b - c ); }
  float thick( vec3 p, float h, bool fine ) {
    vec3 q = p + uDrift; float big = texture( tPuff, q * vec3( 0.000031, 0.0, 0.000031 ) + 0.37 ).r; vec4 n = texture( tPuff, q * vec3( 0.000125, 0.00016, 0.000125 ) );
    float over = smoothstep( 0.72, 1.0, uCover ), shape = smoothstep( 0.0, 0.12, h ) * mix( smoothstep( 1.0, 0.25 + 0.4 * big, h ), smoothstep( 1.0, 0.7, h ), over );
    float body = clamp( ( n.r * 0.72 + big * 0.42 ), 0.0, 1.2 ) * shape, d = ( body - uEdge ) / 0.34; if ( d <= 0.0 ) return 0.0;
    if ( fine ) { vec4 m = texture( tPuff, q * 0.00072 + n.gba * 0.02 ), v = texture( tPuff, q * 0.0027 + m.gba * 0.03 ); d -= ( 1.0 - ( m.g * 0.55 + m.b * 0.25 + m.a * 0.1 + v.g * 0.06 + v.b * 0.04 ) ) * 0.55 * ( 1.0 - over * 0.6 ) * ( 1.0 - 0.6 * clamp( d, 0.0, 1.0 ) ); }
    return clamp( d, 0.0, 1.0 );
  }
  float hg( float mu, float g ) { return 0.0795775 * ( 1.0 - g * g ) / pow( 1.0 + g * g - 2.0 * g * mu, 1.5 ); }
  void main() {
    float az = ( vUv.x - 0.5 ) * 6.2831853, el = vUv.y * vUv.y * 1.5707963; vec3 d = vec3( cos( az ) * cos( el ), sin( el ), sin( az ) * cos( el ) ); color = vec4( 0.0, 0.0, 0.0, 1.0 ); if ( uCover < 0.01 || el < 0.004 ) return;
    float a = shell( d, uSlab.x ), b = min( shell( d, uSlab.y ), a + 9000.0 ), wide = ( b - a ) / 40.0, dt = wide / 5.0, t = a + dt * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ), T = 1.0, mu = dot( d, uSunDir ), far = 0.0, w = 0.0; int empty = 99;
    float sigma = mix( 0.045, 0.02, smoothstep( 0.7, 1.0, uCover ) ); vec3 L = vec3( 0.0 ), skyTop = texture( tAir, vec2( 0.5, 0.97 ) ).rgb, skyLow = texture( tAir, skyUV( normalize( vec3( d.x, 0.12, d.z ) ) ) ).rgb;
    for ( int i = 0; i < 150; i ++ ) { // long steps through clear air, short ones inside a cloud
      if ( t > b ) break; vec3 p = d * t; float h = ( length( p + vec3( 0.0, RE, 0.0 ) ) - RE - uSlab.x ) / ( uSlab.y - uSlab.x ); bool in0 = h > 0.0 && h < 1.0;
      if ( empty > 8 ) { if ( in0 && thick( p, h, false ) > 0.0 ) { empty = 0; t -= wide * 0.8; } else t += wide; continue; }
      float n = in0 ? thick( p, h, true ) : 0.0; empty = n > 0.003 ? 0 : empty + 1;
      if ( n > 0.003 ) {
        float depth = 0.0, s = 30.0, u = 12.0; for ( int j = 0; j < 6; j ++ ) { vec3 q = p + uSunDir * u; float k = h + uSunDir.y * u / ( uSlab.y - uSlab.x ); if ( k > 1.0 ) break; if ( k > 0.0 ) depth += thick( q, k, j < 3 ) * s; u += s * 1.3; s *= 1.8; }
        depth *= sigma; float light = 0.0, x = 1.0, y = 1.0, g = 1.0; for ( int j = 0; j < 4; j ++ ) { light += x * exp( - depth * y ) * mix( hg( mu, 0.8 * g ), hg( mu, -0.25 * g ), 0.35 ); x *= 0.62; y *= 0.32; g *= 0.55; } // light that has bounced inside the cloud
        vec3 lit = uSunCol * light * ( 1.0 - 0.6 * exp( - depth * 2.0 - n * 2.5 ) ) * 1.9 + mix( skyLow * 0.55, skyTop * 1.1 + skyLow * 0.35, h ) * ( 0.35 + 0.65 * h );
        float e = exp( - n * sigma * dt ); L += T * ( 1.0 - e ) * lit; far += t * T * ( 1.0 - e ); w += T * ( 1.0 - e ); T *= e; if ( T < 0.008 ) { T = 0.0; break; }
      }
      t += dt;
    }
    float clear = w > 0.0 ? exp( - ( uHaze * 0.5 + 7e-6 ) * far / w ) : 1.0; vec3 air = texture( tAir, skyUV( d ) ).rgb; // distant clouds fade into the haze
    color = vec4( L * clear + air * w * ( 1.0 - clear ), T );
  }`;
/** The whole sky in one direction. */
const LOOK = (read) => /* glsl */`
  uniform sampler2D tAir, tCloudA, tCloudB; uniform float uMix, uGain, uTau, uGround, uNight; uniform vec2 uLit; uniform vec3 uSunDir, uFogCol; ${SKY_UV}
  vec4 clouds( vec3 d ) { vec2 q = vec2( atan( d.z, d.x ) / 6.2831853 + 0.5, sqrt( asin( clamp( d.y, 0.0, 1.0 ) ) / 1.5707963 ) ); return mix( ${read}( tCloudA, q ) * vec4( uLit.xxx, 1.0 ), ${read}( tCloudB, q ) * vec4( uLit.yyy, 1.0 ), uMix ); }
  vec3 fogLight( vec3 d ) { float mu = max( dot( d, uSunDir ), 0.0 ); return uFogCol * ( 0.62 + 0.5 * max( d.y, 0.0 ) + 0.5 * pow( mu, 6.0 ) * exp( - uTau * 0.12 ) ); }
  vec3 look( vec3 d ) {
    float up = max( d.y, 0.0 ); vec3 q = normalize( vec3( d.x, max( d.y, 0.0005 ), d.z ) ); vec4 k = clouds( q ); vec3 c = texture( tAir, skyUV( q ) ).rgb * k.a + k.rgb;
    c = mix( fogLight( q ), c, exp( - uTau / max( up, 0.02 ) ) ) * uGain;
    return mix( c, vec3( 1.0, 0.98, 0.55 ) * uGround, smoothstep( 0.0, -0.03, d.y ) );
  }`;
const MAP = /* glsl */`vec4 plain( sampler2D t, vec2 q ) { return textureLod( t, q, 0.0 ); } ${LOOK('plain')} uniform float uEven;
  void main() { float az = ( vUv.x - 0.5 ) * 6.2831853, e = vUv.y * 2.0 - 1.0, el = ( uEven > 0.5 ? e : e * abs( e ) ) * 1.5707963; color = vec4( min( look( vec3( cos( az ) * cos( el ), sin( el ), sin( az ) * cos( el ) ) ), vec3( 6e4 ) ), 1.0 ); }`;
const DOME = /* glsl */`
  precision highp float; varying vec3 vDir; uniform vec3 uDisc, uFrom;
  uniform vec2 uSize;
  vec4 soft( sampler2D t, vec2 q ) { // cubic filter from four taps: no blocks where the map is enlarged
    vec2 p = q * uSize - 0.5, i = floor( p ), f = p - i, w0 = ( 1.0 - f ) * ( 1.0 - f ) * ( 1.0 - f ) / 6.0, w1 = ( 4.0 - 6.0 * f * f + 3.0 * f * f * f ) / 6.0, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3, a = w0 + w1, b = w2 + w3, x = ( i - 0.5 + w1 / a ) / uSize, y = ( i + 1.5 + w3 / b ) / uSize;
    return ( textureLod( t, x, 0.0 ) * a.x + textureLod( t, vec2( y.x, x.y ), 0.0 ) * b.x ) * a.y + ( textureLod( t, vec2( x.x, y.y ), 0.0 ) * a.x + textureLod( t, y, 0.0 ) * b.x ) * b.y;
  }
  ${LOOK('soft')} ${BARE}
  float h( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
  void main() {
    vec3 d = normalize( vDir ), c = look( d ); float open = d.y > 0.0 ? clouds( d ).a * exp( - uTau / max( d.y, 0.02 ) ) : 0.0, r = acos( clamp( dot( d, uSunDir ), -1.0, 1.0 ) ) / 0.004653;
    if ( r < 1.0 ) { float z = sqrt( 1.0 - r * r ), day = uFrom.x + uFrom.y + uFrom.z == 0.0 ? 0.4 + 0.6 * z : smoothstep( -0.02, 0.12, dot( ( d - uSunDir * dot( d, uSunDir ) ) / 0.004653 - uSunDir * z, uFrom ) ); c += uDisc * open * day * smoothstep( 1.0, 0.97, r ); } // the moon shows its lit side
    if ( uNight > 0.0 && open > 0.05 ) { vec3 q = d * 210.0, i = floor( q ), f = fract( q ) - 0.5; float s = h( i ); if ( s > 0.982 ) c += vec3( 0.85, 0.92, 1.0 ) * uNight * open * smoothstep( 0.24, 0.0, length( f - ( vec3( h( i + 3.0 ), h( i + 7.0 ), h( i + 11.0 ) ) - 0.5 ) * 0.5 ) ) * pow( ( s - 0.982 ) / 0.018, 5.0 ) * smoothstep( 0.0, 0.25, d.y ); }
    gl_FragColor = vec4( bare( c ), 1.0 );
  }`;

// The colour of direct sunlight after crossing the air, worked out the same way on the processor
const BR = [5.8e-6, 13.56e-6, 33.1e-6], BO = [0.65e-6, 1.88e-6, 0.085e-6];
function sunColour(s, haze, up = 0) {
  const RE = 6371e3, RA = 6451e3, o = RE + 50 + up, y = Math.max(s, up ? -0.02 : 0.002), L = -o * y + Math.sqrt(o * o * y * y - o * o + RA * RA), n = [0, 0, 0]; let a = 0;
  for (let i = 1; i <= 16; i++) { const b = (i / 16) ** 2 * L, m = (a + b) / 2, h = Math.sqrt(o * o + m * m + 2 * o * m * y) - RE; n[0] += Math.exp(-h / 8000) * (b - a); n[1] += Math.exp(-h / 1300) * (b - a); n[2] += Math.max(0, 1 - Math.abs(h - 25e3) / 15e3) * (b - a); a = b; }
  return BR.map((r, i) => Math.exp(-(r * n[0] + haze * 1.1 * n[1] + BO[i] * n[2])));
}

// Density threshold that gives each share of sky covered, measured from the cloud map itself
const COVER = [[0, 1.02], [0.02, 0.94], [0.064, 0.922], [0.148, 0.884], [0.275, 0.848], [0.447, 0.812], [0.658, 0.767], [0.822, 0.717], [0.938, 0.662], [1, 0.05]];
const edgeFor = (c) => { const i = Math.max(1, COVER.findIndex(([x]) => x >= c)), [a, p] = COVER[i - 1], [b, q] = COVER[i]; return p + ((q - p) * (c - a)) / (b - a); };

export class Sky {
  constructor(scene, renderer, fine = true) {
    const v = (value) => ({ value }), V = () => new THREE.Vector3(); this.r = renderer; this.haze = 4.5e-5;
    this.air = target(256, 128, { wrapS: THREE.RepeatWrapping }); this.sun = V(); this.v = V();
    this.scatter = pass(SCATTER, { uSunDir: v(this.sun), uHaze: v(this.haze), uMoonDir: v(V()), uBoost: v(1), uGlow: v(0), uSet: v(1), uMoon: v(0), uStars: v(STARS / SOLAR_CONSTANT / Math.PI) });
    // Cloud noise, one layer at a time
    const S = 96, puff = new THREE.WebGL3DRenderTarget(S, S, S, { type: THREE.UnsignedByteType, depthBuffer: false }), t = puff.texture; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter;
    const make = pass(PUFF, { uZ: v(0) }); for (let i = 0; i < S; i++) { make.uniforms.uZ.value = (i + 0.5) / S; make.draw(renderer, puff, i); } make.dispose();
    this.W = fine ? 4096 : 1536; this.H = fine ? 896 : 352; this.maps = [0, 1, 2].map(() => target(this.W, this.H, { wrapS: THREE.RepeatWrapping })); this.row = 0; this.hurry = 0; this.drift = V(); this.ready = 0;
    this.cloud = pass(CLOUD, { tPuff: v(t), tAir: v(this.air.texture), uSunDir: v(V()), uSunCol: v(V()), uDrift: v(V()), uCover: v(0), uEdge: v(1), uHaze: v(this.haze), uSlab: v(new THREE.Vector2(1300, 2500)) });

    const look = (this.look = { tAir: v(this.air.texture), tCloudA: v(null), tCloudB: v(null), uMix: v(0), uLit: v(new THREE.Vector2(1, 1)), uGain: v(1), uTau: v(0), uGround: v(0), uNight: v(0), uSunDir: v((this.lamp = V())), uFogCol: v(V()) });
    this.map = pass(MAP, { ...look, uEven: v(0) }); this.horizon = target(256, 128, { wrapS: THREE.RepeatWrapping }); const fine32 = renderer.extensions.has('EXT_color_buffer_float'); this.small = target(48, 32, { type: fine32 ? THREE.FloatType : THREE.HalfFloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter }); this.even = target(1024, 512, { wrapS: THREE.RepeatWrapping });
    this.even.texture.mapping = THREE.EquirectangularReflectionMapping; U.uHorizon.value = this.horizon.texture; this.gain = null; this.busy = false; this.sh = U.uSH.value.map(V);
    this.disc = v(V()); const dome = (this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: { ...look, uLens: U.uLens, uBare: U.uBare, uDisc: this.disc, uFrom: v((this.from = V())), uSize: v(new THREE.Vector2(this.W, this.H)) }, fragmentShader: DOME,
      vertexShader: `varying vec3 vDir; ${LENS} void main(){ vDir = position; gl_Position = seen( mat4( mat3( viewMatrix ) ) * vec4( position, 1.0 ) ).xyww; }` }))); dome.frustumCulled = false; dome.renderOrder = 5; scene.add(dome);

    const sun = (this.light = new SunLight('#fff', 1)); sun.castShadow = true; sun.shadow.mapSize.set(fine ? 2048 : 1024, fine ? 2048 : 1024); sun.shadow.bias = -0.00035; sun.shadow.normalBias = 0.016; sun.shadow.radius = 1.4; sun.shadow.camera.far = 42; sun.shadow.camera.layers.set(SHADE); CASCADES[0] = sun.shadow.getCamera(0); CASCADES[1] = sun.shadow.getCamera(1); scene.add(sun);
    this.pmrem = new THREE.PMREMGenerator(renderer); this.env = null; this.envAt = -1e9; this.buffer = new (fine32 ? Float32Array : Uint16Array)(48 * 32 * 4); // some phones cannot draw with 32 bits a number; 16 are enough here
  }

  /** Total light and its shape over all directions, from the small map. */
  #measure(px) {
    if (px instanceof Uint16Array) px = Float32Array.from(px, (q) => THREE.DataUtils.fromHalfFloat(q)); const W = 48, H = 32, s = Array.from({ length: 9 }, () => [0, 0, 0]); let E = 0;
    for (let j = 0; j < H; j++) {
      const e = ((j + 0.5) / H) * 2 - 1, el = e * Math.abs(e) * 1.5708, y = Math.sin(el), c = Math.cos(el), dw = (6.2832 / W) * c * Math.abs(e) * 2 * 1.5708 * (2 / H);
      for (let i = 0; i < W; i++) {
        const az = ((i + 0.5) / W - 0.5) * 6.2832, x = Math.cos(az) * c, z = Math.sin(az) * c, k = (j * W + i) * 4, b = [1, y, z, x, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y];
        if (y > 0) E += (0.2126 * px[k] + 0.7152 * px[k + 1] + 0.0722 * px[k + 2]) * y * dw;
        for (let q = 0; q < 9; q++) for (let a = 0; a < 3; a++) s[q][a] += px[k + a] * b[q] * dw;
      }
    }
    // Basis constants squared, times how a matt surface averages light: pi, 2 pi / 3, pi / 4
    const f = [0.0795775 * 3.14159, 0.238732 * 2.0944, 0.238732 * 2.0944, 0.238732 * 2.0944, 1.092548 * 0.785398, 1.092548 * 0.785398, 0.0994718 * 0.785398, 1.092548 * 0.785398, 0.273137 * 0.785398];
    s.forEach((a, q) => this.sh[q].set(a[0] * f[q], a[1] * f[q], a[2] * f[q])); return E;
  }

  update(world, dt, time) {
    const { r, look, cloud } = this, { light, moon, now: n } = world, d = world.sun.dir, first = this.gain === null, u = cloud.uniforms, step = THREE.MathUtils.smoothstep, up = (y) => step(y, -0.035, -0.012);
    // Air: recomputed only when the sun has moved. After dark the numbers are scaled up, so that they keep their precision.
    this.haze = 2.2e-5 + 0.3 * Math.min(2.5e-4, 3.912 / n.visibility); const rel = moon.power / SOLAR_CONSTANT;
    if (first || this.sun.distanceToSquared(d) > 1e-7) {
      this.sun.set(d.x, d.y, d.z).normalize(); const q = this.scatter.uniforms, dusk = twilight(d.y), sky = Math.max(dusk, STARS) + 80 * (Math.min(1, Math.max(0, d.y / 0.15)) + rel * Math.min(1, Math.max(0, moon.dir.y / 0.15))), boost = Math.max(1, 20 / sky);
      q.uHaze.value = this.haze; q.uGlow.value = (2.2 * dusk * step(-d.y, -0.04, 0.05)) / SOLAR_CONSTANT / Math.PI; q.uSet.value = d.y > -0.33 ? 0.3 + 0.7 * step(d.y, -0.07, 0.01) : 0; q.uMoon.value = moon.dir.y > -0.1 && d.y < 0.05 ? rel : 0; q.uMoonDir.value.copy(moon.dir); q.uBoost.value = boost; this.scatter.draw(r, this.air);
      // The clouds are lit by whichever is stronger up there
      const day = sunColour(d.y, this.haze, 1800).map((c) => c * boost * up(d.y)), night = sunColour(moon.dir.y, this.haze, 1800).map((c) => c * boost * rel * up(moon.dir.y)), bySun = day[0] >= night[0];
      this.above = { dir: bySun ? d : moon.dir, col: bySun ? day : night }; this.level = 0.1 * this.above.col[1] + (boost * sky * 0.15) / SOLAR_CONSTANT;
      if (!first && this.v.copy(this.above.dir).angleTo(u.uSunDir.value) > 0.15) { if (this.hurry < 2) this.row = 0; this.hurry = 3; } // the clock jumped: redo the clouds quickly
    }
    const bySun = d.y > -0.02 || moon.dir.y < 0, lamp = bySun ? d : moon.dir; this.lamp.copy(lamp).normalize(); U.uSun.value.copy(this.lamp); if (bySun) this.from.set(0, 0, 0); else this.from.copy(this.sun);

    // Clouds: a strip at a time into a spare map, blended in when it is complete. They drift with the wind aloft.
    const w = world.wind, k = w.U10 * 1.7 + 2; this.drift.x -= w.dir.x * k * dt; this.drift.z -= w.dir.z * k * dt;
    const strips = first ? 1 : this.hurry ? 14 : world.timeScale > 300 ? 28 : 64, rows = Math.ceil(this.H / strips);
    for (let pass = 0; pass < (first ? 3 : 1); pass++) {
      if (this.row === 0) { u.uSunDir.value.copy(this.above.dir); u.uSunCol.value.set(...this.above.col); this.maps[2].level = this.level; u.uDrift.value.copy(this.drift); u.uCover.value = n.cloud; u.uEdge.value = edgeFor(n.cloud); u.uHaze.value = this.haze; u.uSlab.value.set(1300 - 500 * Math.min(1, n.rain / 10), 2300 + 900 * n.cloud); }
      const work = this.maps[2]; work.scissorTest = true; work.scissor.set(0, this.row, this.W, rows); cloud.draw(r, work); this.row += rows;
      if (this.row >= this.H) { this.row = 0; this.maps = [this.maps[1], this.maps[2], this.maps[0]]; this.hurry = Math.max(0, this.hurry - 1); }
    }
    look.uLit.value.set(this.level / this.maps[0].level, this.level / this.maps[1].level); look.tCloudA.value = this.maps[0].texture; look.tCloudB.value = this.maps[1].texture; look.uMix.value = this.row / this.H;

    // All the light there is, sun, dusk, moon and stars. The eye adapts to it, but not completely: dull weather still looks duller.
    const ghi = light.ghi + moon.light.ghi + STARS, dhi = light.dhi + moon.light.dhi + STARS, lift = Math.max(1, DIM / ghi), E = ghi * lift * UNIT, el = world.sun.elevation, // `nits`: cd/m2 for each unit of light in the drawn scene; `grey`: how bright most things are in it
      shine = 1 - dhi / ghi; this.nits = world.lux / E; this.grey = (0.2 * E) / Math.PI; this.dark = 1 - step(el, -9, -2);
    this.exposure = ((1.75 * Math.PI) / E) * Math.max(0.045 + 0.1 * shine * this.dark, Math.pow((ghi * UNIT) / 9, 0.17) * (1 - 0.65 * this.dark) * (1 - 0.25 * Math.exp(-(((el - 1.5) / 4) ** 2)))); U.uClip.value = 24 / this.exposure; this.shade = Math.min(1, 0.45 + (0.55 * dhi) / ghi);

    // Fog layer, brightness and what the ground throws back
    const tau = world.fogBeta * 150 * Math.min(1, Math.max(0, Math.log(1000 / n.visibility) / 1.5)), g = sunColour(Math.max(lamp.y, 0.03), this.haze), m = 0.2126 * g[0] + 0.7152 * g[1] + 0.0722 * g[2];
    look.uTau.value = tau; look.uFogCol.value.set(0.55 + 0.45 * (g[0] / m), 1, 0.55 + 0.45 * (g[2] / m) + 0.06).multiplyScalar(first ? 0.1 : this.dhi / Math.max(this.gain, 1e-9) / 2.9); this.dhi = dhi * lift * UNIT;
    look.uGround.value = (E * 0.15) / Math.PI; look.uGain.value = this.gain ?? 1; look.uNight.value = (step(-el, 5, 13) * 3 * (1 - n.cloud * 0.5) * (1 - 0.6 * shine)) / this.exposure;
    const measure = (px) => { const E = this.#measure(px), was = this.gainUsed; if (!(E > 0)) return; this.gain = this.gain === null ? this.dhi / E : this.gain * (1 + (Math.min(8, Math.max(0.12, (this.dhi / E) * (was / this.gain))) - 1) * 0.6); };
    const small = () => { this.map.uniforms.uEven.value = 0; this.gainUsed = look.uGain.value; this.map.draw(r, this.small); };
    if (first) for (let i = 0; i < 5; i++) { small(); r.readRenderTargetPixels(this.small, 0, 0, 48, 32, this.buffer); measure(this.buffer); look.uGain.value = this.gain; look.uFogCol.value.setLength(1).multiplyScalar((this.dhi / this.gain / 2.9) * 1.7); }
    else if (!this.busy) { this.busy = true; small(); r.readRenderTargetPixelsAsync(this.small, 0, 0, 48, 32, this.buffer).then(measure).catch(() => {}).finally(() => { this.busy = false; }); }
    const ease = first ? 1 : 1 - Math.exp(-dt * 8); U.uSH.value.forEach((a, i) => a.lerp(this.sh[i], ease)); this.map.uniforms.uEven.value = 0; this.map.draw(r, this.horizon);

    // Direct light, from the sun or the moon
    const c = sunColour(lamp.y, this.haze), l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 1e-9, I = (bySun ? light : moon.light).dni * lift * UNIT; this.light.color.setRGB(c[0] / l, c[1] / l, c[2] / l); this.light.intensity = I; this.light.position.copy(this.lamp); if (this.lamp.y < 0.02) this.light.position.y = 0.02;
    this.disc.value.set(c[0], c[1], c[2]).multiplyScalar(Math.min(3e4, (I / l) * 14700, bySun ? 3e4 : 9 / this.exposure / l)); r.shadowMap.autoUpdate = I > 2e-4; U.uBeta.value = world.beta;
    if (time - this.envAt > (world.timeScale > 300 ? 0.7 : 2)) { // mirror image of the sky for glass, water and wet surfaces
      this.envAt = time; this.map.uniforms.uEven.value = 1; this.map.draw(r, this.even); this.env = this.pmrem.fromEquirectangular(this.even.texture, this.env ?? undefined);
    }
  }
}
