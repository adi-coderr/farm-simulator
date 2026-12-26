// Surface detail, drawn by the graphics card when the page opens: crumbly soil, leaf veins, wrinkled hide and bark.
import * as THREE from 'three';
import { pass, target } from './render.js';

const NOISE = /* glsl */`
  vec2 h2( vec2 p, float n ) { p = mod( p, n ); p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) ); return fract( sin( p ) * 43758.5453 ); }
  float vnoise( vec2 p, float n ) { p *= n; vec2 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h2( i, n ).x, h2( i + vec2( 1, 0 ), n ).x, f.x ), mix( h2( i + vec2( 0, 1 ), n ).x, h2( i + vec2( 1, 1 ), n ).x, f.x ), f.y ); }
  float fbm( vec2 p, float n ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 5; i ++ ) { s += a * vnoise( p, n ); n *= 2.0; a *= 0.5; } return s; }
  /** Round lumps scattered on a tiling grid: height, and a random number for the lump. */
  vec2 lumps( vec2 p, float n, float lo, float hi ) { p *= n; vec2 i = floor( p ), f = p - i, best = vec2( 0.0 ); for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ ) { vec2 o = vec2( x, y ), r = h2( i + o, n ), q = h2( i + o + 31.0, n ), d = o + r - f; float a = q.y * 3.1416, R = mix( lo, hi, q.x * q.x ); d = vec2( d.x * cos( a ) + d.y * sin( a ), ( d.y * cos( a ) - d.x * sin( a ) ) * 1.35 ); float h = 1.0 - dot( d, d ) / ( R * R ); if ( h > 0.0 ) { h = sqrt( h ) * R; if ( h > best.x ) best = vec2( h, r.x ); } } return best; }
  /** Distance to the nearest crack between cells. */
  float cracks( vec2 p, float n ) { p *= n; vec2 i = floor( p ), f = p - i; float a = 9.0, b = 9.0; for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ ) { vec2 o = vec2( x, y ), d = o + h2( i + o, n ) - f; float q = dot( d, d ); if ( q < a ) { b = a; a = q; } else b = min( b, q ); } return sqrt( b ) - sqrt( a ); }`;
const SOIL = /* glsl */`${NOISE}
  void main() {
    vec2 p = vUv + ( vec2( vnoise( vUv, 9.0 ), vnoise( vUv + 0.37, 9.0 ) ) - 0.5 ) * 0.03; vec2 a = lumps( p, 6.0, 0.1, 0.52 ), b = lumps( p + 0.31, 14.0, 0.1, 0.55 ), c = lumps( p + 0.73, 33.0, 0.1, 0.55 ), d = lumps( p, 80.0, 0.1, 0.5 ); float ha = a.x / 6.0, hb = b.x / 14.0, hc = c.x / 33.0, hd = d.x / 80.0;
    float base = fbm( p, 7.0 ) * 0.05, h = base + max( max( ha * 0.62, hb * 0.85 ), max( hc, hd ) ) + 0.004 * vnoise( vUv, 190.0 ) + 0.006 * fbm( vUv, 60.0 );
    float tone = ha * 0.62 > hb * 0.85 && ha * 0.62 > hc ? a.y : hb * 0.85 > hc ? b.y : hc > 0.0 ? c.y : 0.4; color = vec4( h * 8.0, mix( tone, fbm( vUv + 0.5, 24.0 ), 0.5 ), 0.0, 1.0 );
  }`;
const HIDE = /* glsl */`${NOISE}
  void main() { vec2 q = vUv + ( vec2( fbm( vUv, 5.0 ), fbm( vUv + 0.4, 5.0 ) ) - 0.5 ) * 0.09; float big = smoothstep( 0.0, 0.3, cracks( q, 7.0 ) ), fine = smoothstep( 0.0, 0.32, cracks( q, 26.0 ) ); color = vec4( big * 0.55 + fine * 0.35 + 0.2 * fbm( vUv, 40.0 ), fbm( vUv, 6.0 ), 0.0, 1.0 ); }`;
// Combed hair, running along v: fine strands gathered into locks. r = height, g = lighter and darker locks
const HAIR = /* glsl */`${NOISE}
  float strands( vec2 p, vec2 n ) { p *= n; vec2 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); vec2 a = mod( i, n ), b = mod( i + 1.0, n ); return mix( mix( h2( a, 4096.0 ).x, h2( vec2( b.x, a.y ), 4096.0 ).x, f.x ), mix( h2( vec2( a.x, b.y ), 4096.0 ).x, h2( b, 4096.0 ).x, f.x ), f.y ); }
  void main() { vec2 q = vUv + vec2( ( vnoise( vUv, 5.0 ) - 0.5 ) * 0.05 + ( vnoise( vUv + 0.3, 13.0 ) - 0.5 ) * 0.014, 0.0 ); float lock = strands( q, vec2( 17.0, 5.0 ) ), fine = strands( q, vec2( 47.0, 9.0 ) ), hair = strands( q, vec2( 128.0, 14.0 ) ); color = vec4( lock * 0.42 + fine * 0.34 + hair * 0.24, strands( q + 0.41, vec2( 23.0, 4.0 ) ), 0.0, 1.0 ); }`;
/** Slopes from a height map: rg = slope, b = height, a = tone. */
const SLOPE = /* glsl */`
  uniform sampler2D tH; uniform float uDeep;
  void main() { vec2 e = 1.0 / vec2( textureSize( tH, 0 ) ); vec2 c = texture( tH, vUv ).rg; float x = texture( tH, vUv + vec2( e.x, 0 ) ).r - texture( tH, vUv - vec2( e.x, 0 ) ).r, y = texture( tH, vUv + vec2( 0, e.y ) ).r - texture( tH, vUv - vec2( 0, e.y ) ).r; color = vec4( clamp( vec2( x, y ) * uDeep + 0.5, 0.0, 1.0 ), clamp( c.r, 0.0, 1.0 ), c.g ); }`;
// Leaf: s across (0 at the middle), t from stalk to tip. r = height, g = vein strength, b = patchiness
const LEAF = /* glsl */`${NOISE}
  float line( float d, float w ) { return smoothstep( w, w * 0.25, abs( d ) ); }
  void main() {
    float s = ( vUv.x * 2.0 - 1.0 ), t = vUv.y, a = abs( s ), side = s > 0.0 ? 0.0 : 0.045, mid = line( a, 0.05 * ( 1.0 - t * 0.75 ) );
    float bow = t - a * 0.22 - a * a * 0.05 + side, gap = 0.092, k = bow / gap, d = ( fract( k ) - 0.5 ) * gap, veins = line( d, 0.012 * ( 1.15 - a ) ) * step( 0.02, bow ) * smoothstep( 1.0, 0.85, a );
    float net = 1.0 - smoothstep( 0.0, 0.16, cracks( vec2( s * 0.5 + 0.5, t * 2.0 ), 22.0 ) ), puff = sin( fract( k ) * 3.1416 ); puff = puff * puff;
    color = vec4( puff * 0.55 * ( 1.0 - a * 0.4 ) - mid * 0.5 - veins * 0.32 - net * 0.1 + 0.12 * fbm( vUv, 12.0 ), max( mid, max( veins * 0.7, net * 0.22 ) ), fbm( vUv * vec2( 0.5, 1.0 ), 6.0 ), 1.0 );
  }`;
const LEAF_COLOUR = /* glsl */`
  uniform sampler2D tH;
  void main() { vec4 h = texture( tH, vUv ); float a = abs( vUv.x * 2.0 - 1.0 ); vec3 c = mix( vec3( 0.105, 0.225, 0.034 ), vec3( 0.17, 0.30, 0.05 ), h.b * 1.5 - 0.25 ); c = mix( c, vec3( 0.36, 0.45, 0.17 ), h.g * 0.75 ); c = mix( c, vec3( 0.28, 0.29, 0.06 ), smoothstep( 0.86, 1.0, a ) * 0.4 + smoothstep( 0.93, 1.0, vUv.y ) * 0.35 ); color = vec4( c * ( 0.92 + 0.16 * h.r ), 1.0 ); }`;
const NORMAL = /* glsl */`
  uniform sampler2D tH; uniform float uDeep;
  void main() { vec2 e = 1.0 / vec2( textureSize( tH, 0 ) ); float x = texture( tH, vUv + vec2( e.x, 0 ) ).r - texture( tH, vUv - vec2( e.x, 0 ) ).r, y = texture( tH, vUv + vec2( 0, e.y ) ).r - texture( tH, vUv - vec2( 0, e.y ) ).r; color = vec4( normalize( vec3( - x * uDeep, - y * uDeep, 1.0 ) ) * 0.5 + 0.5, 1.0 ); }`;

/** Painted leaves for tree crowns: a spray of about 300 leaves on the left, one feathered palm frond on the right. Red = light and shade. */
function foliage(anisotropy) {
  const S = 512, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = S * 2; c.height = S; let seed = 77; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), grey = (v) => { const k = Math.round(255 * Math.min(1, Math.max(0, v))); return `rgb(${k},${k},${k})`; };
  const leaf = (x, y, a, L, W, light) => { g.save(); g.translate(x, y); g.rotate(a); for (const s of [1, -1]) { g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(L * 0.2, W * 1.15 * s, L * 0.65, W * 0.95 * s, L, 0); g.closePath(); g.fillStyle = grey(light * (s > 0 ? 1 : 0.8)); g.fill(); } g.strokeStyle = grey(light * 1.25); g.lineWidth = Math.max(1, W * 0.14); g.beginPath(); g.moveTo(0, 0); g.lineTo(L * 0.92, 0); g.stroke(); g.restore(); };
  const all = []; for (let t = 0; t < 34; t++) { const a = t * 2.4 + rnd() * 0.5, far = S * (0.1 + 0.36 * Math.sqrt((t + 0.5) / 34)), x = S / 2 + Math.cos(a) * far, y = S / 2 + Math.sin(a) * far; for (let k = 0; k < 9; k++) { const q = a + (k - 4) * 0.62 + (rnd() - 0.5) * 0.5, L = S * (0.095 + rnd() * 0.055); all.push([x + (rnd() - 0.5) * 16, y + (rnd() - 0.5) * 16, q, L, L * (0.13 + rnd() * 0.05), rnd()]); } }
  all.sort((p, q) => p[5] - q[5]).forEach(([x, y, a, L, W], i) => leaf(x, y, a, L, W, 0.34 + 0.56 * (i / all.length) + rnd() * 0.12));
  const mid = S * 1.5; for (let i = 0; i < 46; i++) { const t = 0.05 + (0.93 * i) / 46, L = S * 0.46 * Math.sin(Math.PI * (0.2 + 0.72 * t)) ** 0.8; for (const s of [1, -1]) leaf(mid, S * (1 - t), -Math.PI / 2 + s * (1.1 - 0.55 * t) + (rnd() - 0.5) * 0.08, L, S * 0.0135, 0.55 + rnd() * 0.4); } g.strokeStyle = grey(0.95); g.lineWidth = 6; g.beginPath(); g.moveTo(mid, S); g.lineTo(mid, S * 0.04); g.stroke();
  const t = new THREE.CanvasTexture(c); t.premultiplyAlpha = true; t.anisotropy = anisotropy; return t;
}

export function buildTextures(renderer) {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()), v = (value) => ({ value });
  const map = (w, h, o = {}) => target(w, h, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy, ...o });
  const make = (height, w, h, finish, deep, o) => {
    const H = target(w, h, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }), p = pass(height); p.draw(renderer, H); p.dispose();
    const out = finish.map((code) => { const t = map(w, h, o), q = pass(code, { tH: v(H.texture), uDeep: v(deep) }); q.draw(renderer, t); q.dispose(); return t.texture; }); H.dispose(); return out;
  };
  const edge = { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
  const [soil] = make(SOIL, 1024, 1024, [SLOPE], 1.6), [hide] = make(HIDE, 512, 512, [SLOPE], 1.4), [hair] = make(HAIR, 512, 512, [SLOPE], 1), [leaf, leafNormal] = make(LEAF, 512, 1024, [LEAF_COLOUR, NORMAL], 7, edge);
  renderer.setRenderTarget(null); return { soil, hide, hair, leaf, leafNormal, foliage: foliage(anisotropy) };
}
