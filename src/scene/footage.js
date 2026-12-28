// What the camera on a Fertobot delivers. The scene is drawn once for each picture the camera takes and then goes the way it
// goes in a real one: through the lens onto coloured pixels that count light and add noise, through the camera's own picture
// processing, and through its compression (JPEG or H.264). Exposure, white balance and compression follow what earlier
// pictures looked like, so they need a moment to settle. The numbers are in config.js, the formulas in physics/cameras.js.
import * as THREE from 'three';
import { FOG_BACK, FOG_NEAR, electrons, expose, radius, wifi } from '../physics/cameras.js';
import { pass, target } from './render.js';
import { U } from './shading.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), v = (value) => ({ value }), CELLS = [32, 18], DROPS = 8, GREY = (128 / 255).toFixed(6), STRIP = [1024, 64];

// Light, noise and the four coloured pixels: red, two green, blue
const SENSOR = /* glsl */`
  uniform sampler2D tScene, tAO, tGlare, tSoft; uniform vec2 uPx, uRoll; uniform vec3 uTint; uniform mat3 uLeak; uniform uint uSeed; uniform vec4 uDrop[ ${DROPS} ]; uniform int uDrops;
  uniform float uLight, uWell, uRead, uLine, uGain, uAO, uBeta, uVeil, uFringe, uBlur, uFall, uMono, uBlack, uAspect, uHaze;
  uvec3 stir( uvec3 a ) { a = a * 1664525u + 1013904223u; a.x += a.y * a.z; a.y += a.z * a.x; a.z += a.x * a.y; a ^= a >> 16u; a.x += a.y * a.z; a.y += a.z * a.x; a.z += a.x * a.y; return a; }
  vec2 bell( uvec3 a ) { vec3 u = vec3( stir( a ) ) / 4294967296.0; return sqrt( - 2.0 * log( 1.0 - u.x * 0.99999 ) ) * vec2( cos( 6.2831853 * u.y ), sin( 6.2831853 * u.y ) ); }
  void main() {
    ivec2 p = ivec2( gl_FragCoord.xy ); int k = ( p.x & 1 ) + ( p.y & 1 ); vec2 q = vUv - 0.5, flat0 = vec2( 1.0, 1.0 / uAspect ); float out0 = dot( q * flat0, q * flat0 ) * 4.0 / dot( flat0, flat0 ); // 0 in the middle, 1 in a corner
    vec2 uv = vUv + uRoll * q.y + q * uFringe * out0 * float( k - 1 ), e = uPx * uBlur * ( 0.6 + 1.1 * out0 ), bent = uv; float wet = 0.0; // a simple lens bends red and blue differently, and is softer in the corners
    for ( int i = 0; i < ${DROPS}; i ++ ) { if ( i >= uDrops ) break; vec4 d = uDrop[ i ]; float m = smoothstep( 1.0, 0.3, length( ( vUv - d.xy ) * flat0 ) / d.z ) * d.w; if ( m > wet ) { wet = m; bent = d.xy - ( vUv - d.xy ) * 1.6; } }
    vec3 c = texture( tScene, uv ).rgb * 0.28 + ( texture( tScene, uv + e ).rgb + texture( tScene, uv - e ).rgb + texture( tScene, uv + vec2( e.x, - e.y ) ).rgb + texture( tScene, uv + vec2( - e.x, e.y ) ).rgb ) * 0.18; vec2 a = texture( tAO, uv ).rg;
    c *= mix( 1.0, a.r, uAO * exp( - uBeta * a.g ) ); if ( wet > 0.0 ) c = mix( c, texture( tSoft, clamp( bent, 0.0, 1.0 ) ).rgb * 1.1, wet ); // a drop on the glass is far out of focus
    c = mix( c, texture( tGlare, uv ).rgb, uVeil ); if ( uHaze > 0.0 ) { float z = max( a.g, ${FOG_NEAR.toFixed(2)} ); c += uHaze * ( exp( - 2.0 * uBeta * ${FOG_NEAR.toFixed(2)} ) / ${FOG_NEAR.toFixed(2)} - exp( - 2.0 * uBeta * z ) / z ); } // the lamp lights up the fog in front of the lens
    float n = max( uMono > 0.5 ? dot( c, vec3( 0.35, 0.4, 0.25 ) ) : dot( c, uLeak[ k ] ) * uTint[ k ], 0.0 ) * uLight * ( 1.0 - uFall * out0 ); vec2 r = bell( uvec3( p, uSeed ) );
    n = min( n + sqrt( n ) * r.x, uWell ) + uRead * r.y + uLine * bell( uvec3( p.y, 4099u, uSeed ) ).x; color = vec4( floor( clamp( n / uWell * uGain + uBlack, 0.0, 1.0 ) * 1023.0 + 0.5 ) / 1023.0 );
  }`;
// The camera's own processing: white balance, missing colours filled in from the pixels around, colour correction, tone curve
const RAW = /* glsl */`
  uniform sampler2D tRaw, tTone, tSoft; uniform vec3 uWhite; uniform mat3 uColour; uniform float uBlack, uMono, uLift, uLevel; uniform ivec2 uLast;
  float s( ivec2 p ) { p = uLast - abs( uLast - abs( p ) ); return min( ( texelFetch( tRaw, p, 0 ).r - uBlack ) / ( 1.0 - uBlack ) * ( uMono > 0.5 ? 1.0 : uWhite[ ( p.x & 1 ) + ( p.y & 1 ) ] ), 1.0 ); }
  vec3 tone( vec3 c ) { if ( uLift > 0.0 ) { float k = clamp( pow( ( dot( textureLod( tSoft, vUv, 0.0 ).rgb, vec3( 0.25, 0.65, 0.1 ) ) * uLevel + 0.03 ) / 0.2, - uLift ), 0.6, 2.4 ); c *= mix( k, max( k, 1.0 ), smoothstep( 0.35, 1.0, max( c.r, max( c.g, c.b ) ) ) ); } c = sqrt( clamp( c, 0.0, 1.0 ) ) * 0.99609 + 0.00195; return vec3( texture( tTone, vec2( c.r, 0.5 ) ).r, texture( tTone, vec2( c.g, 0.5 ) ).r, texture( tTone, vec2( c.b, 0.5 ) ).r ); } // shadows are lifted, bright parts held back
  const vec3 Y = vec3( 0.299, 0.587, 0.114 );`;
const LUMA = /* glsl */`${RAW}
  void main() {
    ivec2 p = ivec2( gl_FragCoord.xy ), o = p & 1, X = ivec2( 1, 0 ), V = ivec2( 0, 1 ); float c = s( p ); if ( uMono > 0.5 ) { color = vec4( tone( vec3( c ) ).r ); return; }
    float h = s( p - X ) + s( p + X ), u = s( p - V ) + s( p + V ), d = s( p - X - V ) + s( p + X - V ) + s( p - X + V ) + s( p + X + V ), hh = s( p - 2 * X ) + s( p + 2 * X ), uu = s( p - 2 * V ) + s( p + 2 * V ); vec3 rgb; // Malvar, He and Cutler (2004)
    if ( o.x != o.y ) { float a = h * 0.5 + ( 5.0 * c - d - hh + 0.5 * uu ) * 0.125, b = u * 0.5 + ( 5.0 * c - d - uu + 0.5 * hh ) * 0.125; rgb = o.y == 0 ? vec3( a, c, b ) : vec3( b, c, a ); }
    else { float g = ( h + u ) * 0.25 + ( c - ( hh + uu ) * 0.25 ) * 0.5, x = d * 0.25 + ( c - ( hh + uu ) * 0.25 ) * 0.75; rgb = o.x == 0 ? vec3( c, g, x ) : vec3( x, g, c ); }
    color = vec4( dot( tone( uColour * rgb ), Y ) );
  }`;
/** Colour, one value for every four pixels. */
const CHROMA = (osd) => /* glsl */`${RAW} uniform int uSoft; ${osd}
  void main() {
    ivec2 p = ivec2( gl_FragCoord.xy ) * 2; vec3 c = vec3( 0.0 ); float n = 0.0;
    for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) { if ( abs( x ) > uSoft || abs( y ) > uSoft ) continue; ivec2 q = p + 2 * ivec2( x, y ); c += vec3( s( q ), ( s( q + ivec2( 1, 0 ) ) + s( q + ivec2( 0, 1 ) ) ) * 0.5, s( q + ivec2( 1, 1 ) ) ); n += 1.0; }
    c = tone( uColour * c / n ); float l = dot( c, Y ); color = vec4( ( uMono > 0.5 ? vec2( 0.0 ) : mix( vec2( ( c.b - l ) * 0.564, ( c.r - l ) * 0.713 ), vec2( 0.0 ), osd( vUv ).g ) ) + ${GREY}, 0.0, 1.0 );
  }`;
/** Date, time and name that an IP camera writes into its picture. */
const OSD = /* glsl */`
  uniform sampler2D tText; uniform float uText, uTall;
  vec2 osd( vec2 uv ) {
    if ( uText < 0.5 ) return vec2( 0.0 ); float h = uTall; vec2 a = vec2( ( uv.x - 0.49 ) * 2.0, ( uv.y - ( 1.0 - 1.35 * h ) ) / h ), b = vec2( ( uv.x - 0.012 ) * 2.0, ( uv.y - 0.35 * h ) / h );
    if ( a.x > 0.0 && a.x < 1.0 && a.y > 0.0 && a.y < 1.0 ) return texture( tText, vec2( a.x, 0.5 + a.y * 0.5 ) ).ra; if ( b.x > 0.0 && b.x < 1.0 && b.y > 0.0 && b.y < 1.0 ) return texture( tText, vec2( b.x, b.y * 0.5 ) ).ra; return vec2( 0.0 );
  }`;
/** Noise reduction and sharpening. An IP camera also compares each picture with the one before: what stays the same is averaged. */
const POLISH = /* glsl */`
  uniform sampler2D tIn, tWas; uniform vec2 uPx; uniform float uNoise, uSharp, uKeep, uFresh; ${OSD}
  float soft( sampler2D t ) { return ( texture( t, vUv + uPx * vec2( 1.3, 0.45 ) ).r + texture( t, vUv + uPx * vec2( - 0.45, 1.3 ) ).r + texture( t, vUv + uPx * vec2( - 1.3, - 0.45 ) ).r + texture( t, vUv + uPx * vec2( 0.45, - 1.3 ) ).r ) * 0.25; }
  void main() {
    float c = texelFetch( tIn, ivec2( gl_FragCoord.xy ), 0 ).r, b = soft( tIn ), d = c - b, y = b + d * mix( uKeep, 1.0 + uSharp, smoothstep( uNoise * 0.8, uNoise * 2.6, abs( d ) ) ); // fine texture as weak as the noise is lost with it
    if ( uFresh < 1.0 ) { float w = texelFetch( tWas, ivec2( gl_FragCoord.xy ), 0 ).r, m = abs( b - soft( tWas ) ); y = mix( w, y, mix( uFresh, 1.0, smoothstep( uNoise * 1.2, uNoise * 3.5 + 0.02, m ) ) ); }
    vec2 t = osd( vUv ); color = vec4( mix( y, t.r, t.g ) );
  }`;
// Compression: blocks of 8 x 8 pixels as sums of waves, each rounded to steps. JPEG codes the picture itself, H.264 only what has changed
const WAVES = 'uniform float uWave[ 64 ]; uniform vec2 uFrom;';
const FORTH = /* glsl */`uniform sampler2D tIn, tWas; ${WAVES} uniform float uChange; void main() { ivec2 p = ivec2( gl_FragCoord.xy ), e = textureSize( tIn, 0 ) - 1; int k = p.x & 7; vec2 s = vec2( 0.0 ); for ( int i = 0; i < 8; i ++ ) { ivec2 q = ivec2( min( p.x - k + i, e.x ), p.y ); s += ( texelFetch( tIn, q, 0 ).rg - mix( vec2( 0.5 ), texelFetch( tWas, q, 0 ).rg, uChange ) ) * uWave[ k * 8 + i ]; } color = vec4( s * 255.0, 0.0, 1.0 ); }`;
const ROUND = /* glsl */`uniform sampler2D tIn; ${WAVES} uniform float uStep[ 64 ], uRound; void main() { ivec2 p = ivec2( gl_FragCoord.xy ); int e = textureSize( tIn, 0 ).y - 1, k = p.y & 7; vec2 s = vec2( 0.0 ); for ( int i = 0; i < 8; i ++ ) s += texelFetch( tIn, ivec2( p.x, min( p.y - k + i, e ) ), 0 ).rg * uWave[ k * 8 + i ]; float w = uStep[ k * 8 + ( p.x & 7 ) ]; color = vec4( sign( s ) * floor( abs( s ) / w + uRound ) * w, 0.0, 1.0 ); }`;
const BACK = /* glsl */`uniform sampler2D tIn, tBits; uniform float uSkip; ${WAVES} void main() { ivec2 p = ivec2( gl_FragCoord.xy ); int k = p.x & 7; vec2 s = vec2( 0.0 ); if ( uSkip < 0.5 || texelFetch( tBits, p >> 3, 0 ).r > 0.5 ) for ( int i = 0; i < 8; i ++ ) s += texelFetch( tIn, ivec2( p.x - k + i, p.y ), 0 ).rg * uWave[ i * 8 + k ]; color = vec4( s, 0.0, 1.0 ); }`;
const JOIN = /* glsl */`uniform sampler2D tIn, tWas; ${WAVES} uniform float uChange; void main() { ivec2 p = ivec2( gl_FragCoord.xy ); int k = p.y & 7; vec2 s = vec2( 0.0 ); for ( int i = 0; i < 8; i ++ ) s += texelFetch( tIn, ivec2( p.x, p.y - k + i ), 0 ).rg * uWave[ i * 8 + k ]; color = vec4( clamp( s / 255.0 + mix( vec2( 0.5 ), texelFetch( tWas, p, 0 ).rg, uChange ), 0.0, 1.0 ), 0.0, 1.0 ); }`;
/** H.264 smooths small steps between blocks. */
const SMOOTH = /* glsl */`
  uniform sampler2D tIn; uniform vec3 uSlack; float at( ivec2 p ) { return texelFetch( tIn, clamp( p, ivec2( 0 ), textureSize( tIn, 0 ) - 1 ), 0 ).r; }
  float edge( ivec2 p, int k, ivec2 way, float c ) { if ( k != 0 && k != 7 ) return 0.0; ivec2 o = k == 0 ? - way : way; float q = at( p + o ), q1 = at( p + 2 * o ), c1 = at( p - o ); if ( abs( c - q ) > uSlack.x || abs( c - c1 ) > uSlack.y || abs( q - q1 ) > uSlack.y ) return 0.0; return clamp( ( ( q - c ) * 4.0 + c1 - q1 ) / 8.0, - uSlack.z, uSlack.z ); }
  void main() { ivec2 p = ivec2( gl_FragCoord.xy ); float c = at( p ); color = vec4( c + edge( p, p.x & 7, ivec2( 1, 0 ), c ) + edge( p, p.y & 7, ivec2( 0, 1 ), c ) ); }`;
/** How many bits each block takes. H.264 leaves a block as it was when hardly anything in it has changed: one or two waves by one step. */
const BITS = /* glsl */`uniform sampler2D tIn; uniform float uStep[ 64 ], uSkip; uniform vec4 uCost; void main() { ivec2 p = ivec2( gl_FragCoord.xy ) * 8; float n = 0.0, some = 0.0, most = 0.0; for ( int i = 0; i < 64; i ++ ) { vec2 l = abs( texelFetch( tIn, p + ivec2( i & 7, i >> 3 ), 0 ).rg ) / uStep[ i ], on = step( 0.5, l ); some += on.x + on.y; most = max( most, max( l.x, l.y ) ); n += dot( on, uCost.x + uCost.y * log2( l + 1.0 ) ); } color = vec4( some < 0.5 || ( uSkip > 0.5 && some < 2.5 && most < 1.5 ) ? uCost.w : n + uCost.z ); }`;
/** What the camera's electronics measure: brightness and colour in 32 x 18 places, and the size of the picture. */
const STATS = /* glsl */`uniform sampler2D tLight, tBits, tBitsC; void main() { float n = 0.0; vec2 cell = 1.0 / vec2( ${CELLS.join('.0, ')}.0 ); for ( int y = 0; y < 8; y ++ ) for ( int x = 0; x < 8; x ++ ) { vec2 q = vUv + ( ( vec2( x, y ) + 0.5 ) / 8.0 - 0.5 ) * cell; n += texture( tBits, q ).r + texture( tBitsC, q ).r * 0.25; } color = vec4( texture( tLight, vUv ).rgb, n / 64.0 ); }`;
/** The picture on the screen: `uRect` in screen pixels, `uPart` the part of it you have zoomed in on. */
const SHOW = /* glsl */`
  uniform sampler2D tY, tC; uniform vec4 uRect, uPart; uniform float uOn, uMono;
  void main() {
    vec2 q = ( gl_FragCoord.xy - uRect.xy ) / uRect.zw; vec3 c = vec3( 0.039, 0.063, 0.133 ); if ( all( greaterThan( q, vec2( 0.0 ) ) ) && all( lessThan( q, vec2( 1.0 ) ) ) ) { c = vec3( 0.03 );
      if ( uOn > 0.5 ) {
        vec2 uv = mix( uPart.xy, uPart.zw, q ), w = ( uPart.zw - uPart.xy ) / uRect.zw, small = max( w * vec2( textureSize( tY, 0 ) ), 1.0 ); float y = 0.0; vec2 d = vec2( 0.0 ); int n = int( clamp( ceil( max( small.x, small.y ) * 0.5 ), 1.0, 4.0 ) );
        if ( small.x <= 1.0 ) { y = texture( tY, uv ).r; d = texture( tC, uv ).rg; } else for ( int i = 0; i < n * n; i ++ ) { vec2 o = uv + ( ( vec2( i % n, i / n ) + 0.5 ) / float( n ) - 0.5 ) * w; y += texture( tY, o ).r / float( n * n ); d += texture( tC, o ).rg / float( n * n ); }
        d = uMono > 0.5 ? vec2( 0.0 ) : d - ${GREY}; c = clamp( vec3( y + 1.402 * d.y, y - 0.344 * d.x - 0.714 * d.y, y + 1.772 * d.x ), 0.0, 1.0 );
      } }
    color = vec4( c, 1.0 );
  }`;

const wave = new Float32Array(64); for (let k = 0; k < 8; k++) for (let i = 0; i < 8; i++) wave[k * 8 + i] = (k ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * i + 1) * k * Math.PI) / 16);
// Step sizes in the JPEG standard: coarse for fine detail, which the eye misses least
const JPEG_Y = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const JPEG_C = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99)];
/** The curve from light to brightness on the screen, as a table over the square root of the light. */
function curve(f) { const d = new Uint8Array(1024); for (let i = 0; i < 256; i++) d.fill(Math.round(255 * clamp(f((i / 255) ** 2), 0, 1)), i * 4, i * 4 + 4); const t = new THREE.DataTexture(d, 256, 1); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }
const line = (x, y) => (q) => { let i = 1; while (i < x.length - 1 && q > x[i]) i++; return y[i - 1] + ((y[i] - y[i - 1]) * (q - x[i - 1])) / (x[i] - x[i - 1]); };
const invert = (m) => new THREE.Matrix3().set(...m).invert(), mixed = (m, k, sat) => { // take away what leaked between the colours, then more or less colourful
  const e = invert(m).elements, id = [1, 0, 0, 0, 1, 0, 0, 0, 1], a = id.map((q, i) => q + (e[i] - q) * k), Y = [0.299, 0.587, 0.114], out = new THREE.Matrix3(); for (let c = 0; c < 3; c++) { const g = Y[0] * a[c * 3] + Y[1] * a[c * 3 + 1] + Y[2] * a[c * 3 + 2]; for (let r = 0; r < 3; r++) out.elements[c * 3 + r] = g + (a[c * 3 + r] - g) * sat; } return out;
};
const rows = (m) => new THREE.Matrix3().fromArray(m); // read by row in the shader, so it is stored turned over
/** How each camera treats its pictures. Estimates, set by eye to look like real pictures from them; the OV2640's curve and daylight colours are the ones in Espressif's driver. */
const LOOK = {
  ov2640: (() => { const leak = [0.76, 0.21, 0.03, 0.2, 0.65, 0.15, 0.04, 0.31, 0.65]; return {
    tint: [65 / 94, 1, 65 / 84], leak, colour: mixed(leak, 0.8, 0.92), grey: 0.72, veil: 0.09, fringe: 0.0016, blur: 0.55, fall: 0.42, line: 0.12, black: 0.0156, lift: 0, soft: 0, keep: 0.72, sharp: 0.75, settle: 0.32, near: 0.2,
    tone: () => curve(line([0, 4, 8, 16, 32, 40, 48, 56, 64, 72, 80, 96, 112, 144, 176, 208, 256].map((x) => x / 256), [0, 14, 26, 49, 90, 105, 117, 126, 136, 143, 150, 163, 175, 196, 215, 232, 255].map((y) => y / 255))) }; })(),
  ip4mp: (() => { const leak = [0.8, 0.17, 0.03, 0.14, 0.74, 0.12, 0.03, 0.22, 0.75]; return {
    tint: [0.6, 1, 0.65], leak, colour: mixed(leak, 1, 1.06), grey: 0.28, veil: 0.028, fringe: 0.0005, blur: 0.5, fall: 0.24, line: 0.05, black: 0.0156, lift: 0.3, soft: 1, keep: 0.3, sharp: 1.15, settle: 0.45, near: 0.12,
    tone: () => curve((x) => { const y = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055; return y + 0.1 * y * (1 - y) * (2 * y - 1); }) }; })(),
};

export class Footage {
  constructor({ renderer, picture, world, sky, eye }) {
    Object.assign(this, { r: renderer, picture, world, sky, eye, state: 'closed', bot: null, fine: 1, zoom: { x: 0.5, y: 0.5, k: 1 }, dirty: true, drops: [], seed: 1, late: 0 });
    this.stats = { fps: 0, kb: 0, kbps: 0 }; this.last = new THREE.Quaternion(); this.turn = new THREE.Vector2(); this.q = new THREE.Quaternion();
    this.where = (x, y) => { const u = Math.hypot(x, y), { lens, aspect } = this.camera.is, s = u > 1e-6 ? (2 * radius(lens, Math.atan(u))) / u : 2 * lens.f; return [x * s, y * s * aspect]; };
  }
  get camera() { return this.bot.camera; }
  get live() { return this.state === 'live'; }

  #make() {
    const rgba = { uText: v(0), uTall: v(0.05), tText: v(null) }, s = this.p = { frame: {} }, U2 = () => v(new THREE.Vector2());
    this.text = Object.assign(document.createElement('canvas'), { width: STRIP[0], height: STRIP[1] * 2 }); rgba.tText.value = this.words = new THREE.CanvasTexture(this.text); this.words.generateMipmaps = false; this.words.minFilter = THREE.LinearFilter; this.osd = rgba;
    s.sensor = pass(SENSOR, { tScene: v(null), tAO: v(null), tGlare: v(null), tSoft: v(null), uPx: U2(), uRoll: v(this.turn), uTint: v(new THREE.Vector3()), uLeak: v(new THREE.Matrix3()), uSeed: v(1), uDrop: v(Array.from({ length: DROPS }, () => new THREE.Vector4())), uDrops: v(0), ...Object.fromEntries('uLight uWell uRead uLine uGain uAO uBeta uVeil uFringe uBlur uFall uMono uBlack uAspect uHaze'.split(' ').map((k) => [k, v(0)])) });
    const raw = { tRaw: v(null), tTone: v(null), tSoft: v(null), uWhite: v(new THREE.Vector3(1, 1, 1)), uColour: v(new THREE.Matrix3()), uBlack: v(0), uMono: v(0), uLift: v(0), uLevel: v(1), uLast: v(new THREE.Vector2()) }; this.raw = raw;
    s.luma = pass(LUMA, raw); s.chroma = pass(CHROMA(OSD), { ...raw, uSoft: v(0), ...rgba }); s.polish = pass(POLISH, { tIn: v(null), tWas: v(null), uPx: U2(), uNoise: v(0), uSharp: v(0), uKeep: v(1), uFresh: v(1), ...rgba });
    const w = { uWave: v(wave) }; s.forth = pass(FORTH, { tIn: v(null), tWas: v(null), uChange: v(0), ...w }); s.round = pass(ROUND, { tIn: v(null), uStep: v(new Float32Array(64)), uRound: v(0.5), ...w }); s.back = pass(BACK, { tIn: v(null), tBits: v(null), uSkip: v(0), ...w }); s.join = pass(JOIN, { tIn: v(null), tWas: v(null), uChange: v(0), ...w });
    s.smooth = pass(SMOOTH, { tIn: v(null), uSlack: v(new THREE.Vector3()) }); s.bits = pass(BITS, { tIn: v(null), uSkip: v(0), uStep: v(new Float32Array(64)), uCost: v(new THREE.Vector4()) }); s.stats = pass(STATS, { tLight: v(null), tBits: v(null), tBitsC: v(null) });
    s.show = pass(SHOW, { tY: v(null), tC: v(null), uRect: v(new THREE.Vector4()), uPart: v(new THREE.Vector4(0, 0, 1, 1)), uOn: v(0), uMono: v(0) });
    this.buffer = new Float32Array(CELLS[0] * CELLS[1] * 4); this.tones = {};
  }
  /** Memory for pictures of this size; about 14 bytes for each pixel. */
  #room(w, h) {
    this.#free(); const one = { format: THREE.RedFormat, type: THREE.UnsignedByteType }, two = { format: THREE.RGFormat, type: THREE.UnsignedByteType }, f1 = { format: THREE.RedFormat }, f2 = { format: THREE.RGFormat }, cw = w / 2, ch = h / 2, bw = Math.ceil(w / 8), bh = Math.ceil(h / 8);
    this.t = { raw: target(w, h, f1), y: target(w, h, one), y2: target(w, h, one), was: target(w, h, one), now: target(w, h, one), a: target(w, h, f1), b: target(w, h, f1), c: target(cw, ch, two), cWas: target(cw, ch, two), cNow: target(cw, ch, two), ca: target(cw, ch, f2), cb: target(cw, ch, f2), bits: target(bw, bh, f1), bitsC: target(Math.ceil(cw / 8), Math.ceil(ch / 8), f1), stats: target(...CELLS, { type: THREE.FloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter }) };
  }
  #free() { if (this.t) for (const t of Object.values(this.t)) t.dispose(); this.t = null; }

  /** Watch the camera of this Fertobot. */
  open(bot) { if (this.bot && this.bot !== bot) this.bot.camera.viewed = false; this.bot = bot; bot.camera.viewed = true; if (!this.p) this.#make(); this.connect(); }
  close() { if (this.bot) this.bot.camera.viewed = false; this.bot = null; this.state = 'closed'; this.#free(); }
  /** Join its stream again, after a change of camera or picture size. It has to find its brightness and colours anew. */
  connect() {
    const { camera } = this, { w, h } = camera.picture, l = LOOK[camera.kind], s = this.raw; this.#room(w, h); this.#aim(); this.state = 'waiting'; this.wait = 0.9 + 0.8 * Math.random(); this.next = 0; this.dirty = true; this.zoom = { x: 0.5, y: 0.5, k: 1 }; this.drops = [];
    this.white = [1, 1, 1]; this.X = 0; this.qp = [32, 30]; this.whole = this.part = this.gap = 0; this.age = 0; this.busy = false; this.stats = { fps: 0, kb: 0, kbps: 0 }; this.since = 0; this.fine = 1; this.used = null; this.stamp = ''; this.key = (this.key ?? 0) + 1;
    s.tTone.value = this.tones[camera.kind] ??= l.tone(); s.uColour.value.copy(l.colour); s.uBlack.value = l.black; s.uLast.value.set(w - 1, h - 1); this.p.chroma.uniforms.uSoft.value = l.soft; this.osd.uText.value = camera.kind === 'ip4mp' ? 1 : 0; this.osd.uTall.value = (0.5 * camera.is.aspect * STRIP[1]) / STRIP[0];
  }
  /** Size at which the scene is drawn for it. Small pictures are drawn larger, so that edges fall on pixels as they do in a real one. */
  get scene() { const { w, h } = this.camera.picture, k = Math.min(this.camera.kind === 'ov2640' ? 2 : 1, (this.camera.kind === 'ov2640' ? 1600 : 1920) / w) * this.fine; return [Math.round(w * k), Math.round(h * k)]; }

  /** What stops the picture, in a few words; or nothing. */
  get trouble() { const { bot, camera } = this; return !bot.on ? 'No signal. The battery is empty.' : camera.starting > 0 ? `Starting up, ${Math.ceil(camera.starting)} s` : this.state === 'waiting' ? 'Connecting…' : ''; }

  /** Time passes; true when the camera takes its next picture now. */
  tick(dt) {
    const { bot, camera, eye } = this, { is, picture } = camera; this.net = wifi(bot.spot, is.mbps); this.#wet(dt);
    // Shaking: a picture is read line by line, so it leans when the camera turns meanwhile
    this.q.copy(this.last).invert().multiply(eye.quaternion); this.last.copy(eye.quaternion); const read = Math.min(0.04, camera.longest), k = (2 * read * is.lens.f) / Math.max(dt, 0.004); this.turn.set(clamp(-this.q.y * k, -0.05, 0.05), clamp(this.q.x * k * is.aspect, -0.05, 0.05));
    if (!bot.on || camera.starting > 0) { if (this.state !== 'off') { this.state = 'off'; this.dirty = true; } return false; } if (this.state === 'off') this.connect();
    if (this.state === 'waiting') { if ((this.wait -= dt) > 0) return false; this.state = 'live'; }
    this.since += dt; if ((this.next -= dt) > 0) return false;
    // The next one comes when the sensor is ready and the last has been sent. Wi-Fi is uneven, more so when the signal is weak
    const kb = this.stats.kb || picture.kb || picture.kbps / 8 / picture.fps, weak = clamp((-62 - this.net.dbm) / 25, 0, 1), sending = (kb * 0.008) / this.net.mbps, gap = Math.max(1 / picture.fps, camera.is.always ? 0 : sending * (0.75 + 0.5 * Math.random())) + (Math.random() < 0.004 + 0.02 * weak ? 0.15 + 0.5 * Math.random() * (0.4 + weak) : 0);
    this.next = Math.max(this.next + gap, 0); this.gone = this.since; this.since = 0; return true;
  }

  /** Draw the scene smaller for it when the computer cannot keep up. */
  pace(ms) { if (ms > 400) return; this.late = ms > 48 ? this.late + 1 : Math.max(0, this.late - 0.15); if (this.late > 10 && this.fine > 0.55) { this.fine *= 0.82; this.late = 0; } }

  /** Raindrops that the wind blows onto the glass, under the edge of the panel. They run down or dry up. */
  #wet(dt) {
    const { bot, world, drops } = this, R = world.now.rain, w = bot.wind.at(1.3), into = -(w.x * Math.sin(bot.spot.yaw) + w.z * Math.cos(bot.spot.yaw)), rate = (R / 25) * (0.015 + 0.08 * Math.max(0, into - 1)), near = LOOK[this.camera.kind].near;
    if (Math.random() < rate * dt) { if (drops.length >= DROPS) drops.shift(); const big = Math.random(); drops.push({ x: Math.random(), y: 0.1 + 0.85 * Math.random(), r: near * (0.75 + 0.6 * big), a: 0, top: 0.35 + 0.35 * big, run: big > 0.75 ? 0.03 + 0.1 * Math.random() : 0, left: 12 + 25 * Math.random() }); }
    for (const d of drops) { d.left -= dt; d.y -= d.run * dt; d.a += ((d.left > 0 ? d.top : 0) - d.a) * (1 - Math.exp(-dt * (d.left > 0 ? 9 : 0.4))); } this.drops = drops.filter((d) => (d.left > 0 || d.a > 0.02) && d.y > -0.3);
  }

  /** The view for everything that is worked out before drawing: wide enough for the whole picture. */
  #aim() { const { eye } = this, { is } = this.camera, x = Math.tan(is.corner / 2) / Math.hypot(1, 1 / is.aspect); eye.aspect = is.aspect; eye.fov = (360 / Math.PI) * Math.atan((x * 1.03) / is.aspect); eye.updateProjectionMatrix(); }

  /** One picture: draw the scene through this camera's lens and take it all the way to the viewer. */
  take(scene) {
    const { r, picture, world, sky, eye, camera, p, t, raw } = this, { is } = camera, l = LOOK[camera.kind], { lens } = is, { w, h } = camera.picture, nits = Math.max(sky.nits, 1e-9), full = camera.picture.join, set = (u, o) => { for (const k in o) u[k].value = o[k]; };
    // Light: what one unit of the drawn scene leaves in a pixel
    const unit = electrons(is, nits, 1) * full, well = is.well * full, longest = camera.longest, blind = !r.extensions.has('EXT_color_buffer_float'); if (!this.X || blind) { const { t, gain } = expose(is, nits * Math.max(sky.grey, 1e-9), longest); this.X = clamp(t * gain * (blind ? 1 : 2.2), is.shortest, longest * is.gain); } // the first pictures are too bright
    if (blind) this.white = l.tint.map((a) => 1 / a); // this computer cannot measure the picture, so the camera keeps to daylight colours
    const T = clamp(this.X, is.shortest, longest), gain = clamp(this.X / T, 1, is.gain), lit = unit * T, mono = camera.infrared ? 1 : 0; this.exposed = T; this.gain = gain; this.used = { lit, gain, well, mono };
    const lamp = camera.candela / nits; U.uLens.value.set(2 * lens.f, 2 * lens.f * is.aspect, lens.a, lens.b); U.uLamp.value.set(lamp, lamp, lamp * (mono ? 1 : 0.92), lamp > 0 ? (mono ? 2.2 : 1) : 0); U.uLampAt.value.set(mono ? 0.022 : 0.012, mono ? -0.004 : -0.024, 0); U.uLampWay.value.set(0, 0, -1); U.uGrey.value = mono ? 0.55 + 0.45 * sky.dark : 0; U.uClip.value = Math.min(6e4, (40 * well) / (lit * gain));
    picture.size(...this.scene, 1); picture.light(scene, eye, (30 * well) / (lit * gain)); U.uLens.value.set(0, 0, 0, 0); U.uLamp.value.w = 0; U.uGrey.value = 0;
    const s = p.sensor.uniforms, { chain } = picture, deep = chain.at(-1).texture; set(s, { tScene: picture.scene.texture, tAO: picture.a.texture, tGlare: chain[0].texture, tSoft: chain[Math.min(1, chain.length - 1)].texture, uSeed: (this.seed = (this.seed + 1) % 65521), uLight: lit, uWell: well, uRead: is.read * Math.sqrt(full), uLine: is.read * l.line * Math.sqrt(full), uGain: gain, uAO: sky.shade * (lamp ? 0.5 : 1), uBeta: world.beta, uVeil: l.veil, uFringe: l.fringe, uBlur: l.blur, uFall: l.fall, uMono: mono, uBlack: l.black, uAspect: is.aspect, uHaze: lamp * world.beta * FOG_BACK, uDrops: this.drops.length });
    s.uPx.value.set(1 / w, 1 / h); s.uTint.value.set(...l.tint); s.uLeak.value.copy(rows(l.leak)); this.drops.forEach((d, i) => s.uDrop.value[i].set(d.x, d.y, d.r, d.a)); p.sensor.draw(r, t.raw);

    // The camera's processing
    const noise = this.#noise(gain, lit, well), change = camera.kind === 'ip4mp' && this.age % (2 * camera.picture.fps) ? 1 : 0; if (this.osd.uText.value) this.#write();
    set(raw, { tRaw: t.raw.texture, tSoft: deep, uMono: mono, uLift: l.lift * (mono ? 0.4 : 1), uLevel: (lit / well) * gain }); raw.uWhite.value.set(...this.white); p.luma.draw(r, t.y); p.chroma.draw(r, t.c);
    const q = p.polish.uniforms; set(q, { tIn: t.y.texture, tWas: t.was.texture, uNoise: noise, uSharp: l.sharp / (1 + 0.1 * (gain - 1)), uKeep: l.keep / (1 + 0.25 * (gain - 1)), uFresh: camera.kind === 'ip4mp' && this.age ? clamp(0.75 / (1 + noise * 45), 0.14, 0.7) : 1 }); q.uPx.value.set(1 / w, 1 / h); p.polish.draw(r, t.y2);

    // Compression, first brightness, then colour. The bits are fitted to real encoders; H.264 also follows what moves, which makes changes cheaper
    const h264 = camera.kind === 'ip4mp', size = 0.625 * 2 ** (this.qp[change] / 6), steps = (table, k) => { for (let i = 0; i < 64; i++) this.table[i] = h264 ? size * k : Math.max(1, table[i] * 0.75); return this.table; }; this.table ??= new Float32Array(64); // 0.75: jpeg_quality 12
    const code = (from, was, a, b, out, table, k, bits) => {
      set(p.forth.uniforms, { tIn: from.texture, tWas: was.texture, uChange: change }); p.forth.draw(r, a); set(p.round.uniforms, { tIn: a.texture, uRound: !h264 ? 0.5 : change ? 0.17 : 0.33 }); p.round.uniforms.uStep.value.set(steps(table, k)); p.round.draw(r, b);
      p.bits.uniforms.tIn.value = b.texture; p.bits.uniforms.uStep.value.set(this.table); p.bits.uniforms.uCost.value.set(...(!h264 ? [3.04, 1.4, -2.33, 6.33] : change ? [0.55, 0.4, 0.4, 0.06] : [2.1, 1.5, 1.5, 0.06])); p.bits.uniforms.uSkip.value = p.back.uniforms.uSkip.value = change; p.bits.draw(r, bits); set(p.back.uniforms, { tIn: b.texture, tBits: bits.texture }); p.back.draw(r, a); set(p.join.uniforms, { tIn: a.texture, tWas: was.texture, uChange: change }); p.join.draw(r, out);
    };
    code(t.y2, t.was, t.a, t.b, h264 ? t.y : t.now, JPEG_Y, 1, t.bits); if (h264) { p.smooth.uniforms.tIn.value = t.y.texture; p.smooth.uniforms.uSlack.value.set(size * 1.4, size * 0.38, size * (change ? 0.08 : 0.16)).divideScalar(255); p.smooth.draw(r, t.now); } code(t.c, t.cWas, t.ca, t.cb, t.cNow, JPEG_C, 0.9, t.bitsC);
    [t.was, t.now] = [t.now, t.was]; [t.cWas, t.cNow] = [t.cNow, t.cWas]; this.age++; this.dirty = true;

    // Measure this picture; the answer comes a moment later and is used for the next ones
    const f = this.stats; this.gap += (this.gone - this.gap) * (this.age > 2 ? 0.08 : 1); f.fps = 1 / Math.max(this.gap, 1e-3); if (this.busy || blind) return; this.busy = true; set(p.stats.uniforms, { tLight: deep, tBits: t.bits.texture, tBitsC: t.bitsC.texture }); p.stats.draw(r, t.stats); r.setRenderTarget(null);
    const { used, key } = this, at = performance.now(); r.readRenderTargetPixelsAsync(t.stats, 0, 0, ...CELLS, this.buffer).then((px) => { if (key === this.key && this.t) this.#settle(px, used, l, w, h, change, at); }).catch(() => {}).finally(() => { if (key === this.key) this.busy = false; });
  }
  /** Noise to expect in the finished picture, at middle brightness. */
  #noise(gain, lit, well) { const { is } = this.camera, full = well / is.well, e = (is.aim * well) / gain; return (0.55 * 0.32 * Math.sqrt(e + is.read ** 2 * full) * gain) / well / is.aim; }

  /** What the camera makes of its last picture: brightness, white balance, and how coarse the compression has to be. */
  #settle(px, { lit, gain, well, mono }, l, w, h, change, at) {
    const { is } = this.camera, [W, H] = CELLS; let sum = 0, weight = 0, bits = 0, n = 0; const c = [0, 0, 0], k = (lit * gain) / well;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const o = (j * W + i) * 4, x = ((i + 0.5) / W - 0.5) * 2, y = ((j + 0.5) / H - 0.5) * 2, fall = 1 - (l.fall * (x * x + (y * y) / is.aspect ** 2)) / (1 + 1 / is.aspect ** 2), m = is.always ? 1.4 - 0.6 * Math.max(Math.abs(x), Math.abs(y)) : 1; bits += px[o + 3];
      const v3 = [0, 1, 2].map((a) => Math.min(1, fall * k * (mono ? px[o] * 0.35 + px[o + 1] * 0.4 + px[o + 2] * 0.25 : (px[o] * l.leak[a * 3] + px[o + 1] * l.leak[a * 3 + 1] + px[o + 2] * l.leak[a * 3 + 2]) * l.tint[a]))); sum += m * (v3[0] + 2 * v3[1] + v3[2]) * 0.25; weight += m; if (Math.max(...v3) < 0.92) { for (let a = 0; a < 3; a++) c[a] += v3[a]; n++; }
    }
    const now = at / 1000, dt = clamp(now - (this.at ?? now - 0.05), 0.01, 0.3), ease = 1 - Math.exp(-dt / l.settle), mean = Math.max(sum / weight, 1e-5), miss = is.aim / mean; this.at = now; if (!Number.isFinite(mean)) return;
    if (Math.abs(Math.log(miss)) > (is.always ? 0.03 : 0.07)) this.X = clamp(this.X * clamp(miss, 0.12, 8) ** ease, is.shortest, this.camera.longest * is.gain);
    if (!mono) { // pull the average colour of the picture towards grey; a field full of green turns it a little purple. In the dark it falls back to daylight
      const day = l.tint.map((a) => 1 / a), known = n > 20 && mean > 0.004 ? l.grey : 0, want = [0, 1, 2].map((a) => day[a] + (clamp(c[1] / Math.max(c[a], 1e-6), 0.6, 3.2) - day[a]) * known), low = Math.min(...want); this.white = this.white.map((a, i) => a + (want[i] / low - a) * (1 - Math.exp(-dt / (l.settle * 1.6))));
    }
    const total = (bits / (W * H)) * Math.ceil(w / 8) * Math.ceil(h / 8), kb = total / 8000 + (is.always ? 0.1 : 0.6), f = this.stats; if (!is.always) { f.kb += (kb - f.kb) * (f.kb ? 0.15 : 1); f.kbps = f.kb * 8 * f.fps; return; }
    // H.264 at a steady data rate: a whole picture every 2 seconds takes over a quarter of the data, what changes in between the rest
    const { kbps, fps } = this.camera.picture, room = kbps / 4, more = 2 * fps - 1, q = this.qp; if (!change) { this.whole = kb; q[0] = clamp(q[0] + clamp(5 * Math.log2(kb / (0.28 * room)), -3, 6), 22, 47); } else { this.part += (kb - this.part) * (this.part ? 0.1 : 1); q[1] = clamp(q[1] + clamp(2.2 * Math.log2((kb * more) / Math.max(room - this.whole, room / 3)), -0.6, 1.5), Math.max(22, q[0] - 5), 47); }
    f.kb = (this.whole + this.part * more) / (more + 1); f.kbps = f.kb * 8 * f.fps;
  }

  /** Date, time and name, as the camera's clock has them. */
  #write() {
    const { world } = this, s = Math.floor(world.hour * 3600), two = (n) => String(n).padStart(2, '0'), d = new Date(Date.UTC(world.year, 0, world.day)), stamp = `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(Math.floor(s / 3600) % 24)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`, name = `Fertobot ${two(world.bots.indexOf(this.bot) + 1)}`; if (stamp + name === this.stamp) return; this.stamp = stamp + name;
    const g = this.text.getContext('2d'), [W, H] = STRIP; g.clearRect(0, 0, W, H * 2); g.font = '46px Arial, Helvetica, sans-serif'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 6; g.strokeStyle = '#000'; g.fillStyle = '#fff'; const put = (t, x, y, side) => { g.textAlign = side; g.strokeText(t, x, y); g.fillText(t, x, y); }; put(stamp, W - 8, H / 2 + 2, 'right'); put(name, 8, H * 1.5 + 2, 'left'); this.words.needsUpdate = true;
  }

  /** Draw the newest picture on the screen, inside `rect` (screen pixels from the bottom left). */
  show(rect) { const { p, t, zoom: z } = this, u = p.show.uniforms, e = 0.5 / z.k; u.uRect.value.set(...rect); u.uPart.value.set(z.x - e, z.y - e, z.x + e, z.y + e); u.uOn.value = this.live && this.age ? 1 : 0; u.uMono.value = this.used?.mono ?? 0; u.tY.value = t.was.texture; u.tC.value = t.cWas.texture; p.show.draw(this.r, null); this.dirty = false; }
  /** Zoom in by `k` round a place in the picture (0 to 1), or move it. */
  look(k, x, y, dx = 0, dy = 0) { const z = this.zoom, to = clamp(z.k * k, 1, 8), e = 0.5 / to, at = [z.x + (x - 0.5) / z.k, z.y + (y - 0.5) / z.k]; z.x = clamp(at[0] - (x - 0.5) / to - dx / to, e, 1 - e); z.y = clamp(at[1] - (y - 0.5) / to - dy / to, e, 1 - e); z.k = to; this.dirty = true; }
  /** The newest picture as a JPEG file, in its real size. */
  async photo() {
    const { r, p, t, camera } = this, { w, h } = camera.picture; if (!this.live || !this.age) return null; const out = target(w, h, { type: THREE.UnsignedByteType }), u = p.show.uniforms, px = new Uint8Array(w * h * 4); u.uRect.value.set(0, 0, w, h); u.uPart.value.set(0, 0, 1, 1); u.uOn.value = 1; u.tY.value = t.was.texture; u.tC.value = t.cWas.texture; p.show.draw(r, out); r.readRenderTargetPixels(out, 0, 0, w, h, px); out.dispose(); r.setRenderTarget(null); this.dirty = true;
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'), d = g.createImageData(w, h); for (let y = 0; y < h; y++) d.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); g.putImageData(d, 0, 0); return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.92));
  }
}
