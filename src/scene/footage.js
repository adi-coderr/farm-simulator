// What the camera on a Fertobot delivers. The scene is drawn once for each picture the camera takes and then goes the way it
// goes in a real one: through the lens onto coloured pixels that count light and add noise, through the camera's own picture
// processing, and through its compression (JPEG or H.264). Exposure, white balance and compression follow what earlier
// pictures looked like, so they need a moment to settle. The numbers are in config.js, the formulas in physics/cameras.js.
import * as THREE from 'three';
import { FOG_BACK, FOG_NEAR, angle, electrons, expose, insects, radius, reading, wifi } from '../physics/cameras.js';
import { pass, target } from './render.js';
import { LOW } from '../physics/wind.js';
import { LENS, U, leafSpeed, swayOf } from './shading.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), v = (value) => ({ value }), CELLS = [32, 18], DROPS = 8, BUGS = 3, GREY = (128 / 255).toFixed(6), STRIP = [1024, 64];

// Light, noise and the four coloured pixels: red, two green, blue
const SENSOR = /* glsl */`
  uniform sampler2D tScene, tAO, tGlare, tSoft, tMove, tMost; uniform vec2 uPx, uRoll, uShake, uEven; uniform vec3 uTint; uniform mat3 uLeak; uniform uint uSeed; uniform vec4 uDrop[ ${DROPS} ], uBug[ ${BUGS * 2} ]; uniform int uDrops, uBugs;
  uniform float uLight, uWell, uRead, uGain, uAO, uBeta, uVeil, uFringe, uBlur, uEdge, uFall, uMono, uBlack, uAspect, uHaze, uMoves; uniform vec4 uBeam;
  /** How strong its own lamp is in this direction, next to the middle of the picture. Back through the lens to the angle, then the beam. */
  float beam( vec2 q ) { float r = length( q ) / uBeam.x, t = r; for ( int i = 0; i < 3; i ++ ) { float s = t * t; t -= ( t * ( 1.0 + s * ( uBeam.y + s * uBeam.z ) ) - r ) / ( 1.0 + s * ( 3.0 * uBeam.y + 5.0 * s * uBeam.z ) ); } return pow( max( cos( t ), 0.0 ), uBeam.w ); }
  uvec3 stir( uvec3 a ) { a = a * 1664525u + 1013904223u; a.x += a.y * a.z; a.y += a.z * a.x; a.z += a.x * a.y; a ^= a >> 16u; a.x += a.y * a.z; a.y += a.z * a.x; a.z += a.x * a.y; return a; }
  vec2 bell( uvec3 a ) { vec3 u = vec3( stir( a ) ) / 4294967296.0; return sqrt( - 2.0 * log( 1.0 - u.x * 0.99999 ) ) * vec2( cos( 6.2831853 * u.y ), sin( 6.2831853 * u.y ) ); }
  vec3 lens( vec2 uv, vec2 e ) { return texture( tScene, uv ).rgb * 0.28 + ( texture( tScene, uv + e ).rgb + texture( tScene, uv - e ).rgb + texture( tScene, uv + vec2( e.x, - e.y ) ).rgb + texture( tScene, uv + vec2( - e.x, e.y ) ).rgb ) * 0.18; }
  /** Light from one place while the shutter is open. Something that moves covers it only for part of that time; for the rest you see what is behind. */
  vec3 during( vec2 uv, vec2 e, float far ) {
    float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ), w = 0.0, n = 0.0; vec3 s = vec3( 0.0 ), back = s;
    if ( length( uShake / uPx ) > 1.0 ) { for ( int i = 0; i < 12; i ++ ) s += texture( tScene, uv + uShake * ( ( float( i ) + turn ) / 12.0 - 0.5 ) ).rgb; return s / 12.0; } // the camera itself shakes
    vec2 way = uMoves > 0.5 ? texture( tMost, uv ).xy : vec2( 0.0 ); float most = length( way ); if ( length( way / uPx ) < 1.0 ) return lens( uv, e );
    for ( int i = 0; i < 16; i ++ ) {
      float t = ( float( i ) + turn ) / 16.0 - 0.5; vec2 q = uv - way * t; vec4 m = texture( tMove, q ); float part = m.a > 0.5 ? length( m.xy ) / m.a / most : 0.0; vec3 c = texture( tScene, q ).rgb;
      if ( part > 0.08 && abs( t ) < 0.5 * part && m.z / m.a < far + 0.4 ) { s += c / part; w += 1.0 / part; } else { back += c; n += 1.0; }
    }
    s /= 16.0; w /= 16.0; vec4 here = texture( tMove, uv ); return w >= 1.0 ? s / w : s + ( 1.0 - w ) * ( here.a > 0.5 && length( here.xy ) > 0.25 * most && n > 0.0 ? back / n : lens( uv, e ) );
  }
  void main() {
    ivec2 p = ivec2( gl_FragCoord.xy ); int k = ( p.x & 1 ) + ( p.y & 1 ); vec2 q = vUv - 0.5, flat0 = vec2( 1.0, 1.0 / uAspect ); float out0 = dot( q * flat0, q * flat0 ) * 4.0 / dot( flat0, flat0 ); // 0 in the middle, 1 in a corner
    vec2 uv = vUv + uRoll * q.y + q * uFringe * out0 * float( k - 1 ), e = uPx * uBlur * ( 1.0 + uEdge * out0 ), bent = uv; float wet = 0.0; // a simple lens bends red and blue differently, and is softer in the corners
    for ( int i = 0; i < ${DROPS}; i ++ ) { if ( i >= uDrops ) break; vec4 d = uDrop[ i ]; float m = smoothstep( 1.0, 0.3, length( ( vUv - d.xy ) * flat0 ) / d.z ) * d.w; if ( m > wet ) { wet = m; bent = d.xy - ( vUv - d.xy ) * 1.6; } }
    vec2 a = texture( tAO, uv ).rg; vec3 c = during( uv, e, a.g );
    c *= mix( 1.0, a.r, uAO * exp( - uBeta * a.g ) ); if ( wet > 0.0 ) c = mix( c, texture( tSoft, clamp( bent, 0.0, 1.0 ) ).rgb * 1.1, wet ); // a drop on the glass is far out of focus
    c = mix( c, texture( tGlare, uv ).rgb, uVeil ); if ( uHaze > 0.0 ) { float z = max( a.g, ${FOG_NEAR.toFixed(2)} ); c += uHaze * beam( q * flat0 ) * ( exp( - 2.0 * uBeta * ${FOG_NEAR.toFixed(2)} ) / ${FOG_NEAR.toFixed(2)} - exp( - 2.0 * uBeta * z ) / z ); } // the lamp lights up the fog in front of the lens
    for ( int i = 0; i < ${BUGS}; i ++ ) { if ( i >= uBugs ) break; vec4 b = uBug[ 2 * i ], o = uBug[ 2 * i + 1 ]; vec2 d = ( vUv - b.xy ) * flat0, w = b.zw * flat0; float t = clamp( dot( d, w ) / max( dot( w, w ), 1e-9 ), 0.0, 1.0 ); c += o.y * ( 1.0 - smoothstep( 0.1, 1.0, length( d - w * t ) / ( o.x * ( 0.55 + 0.45 * abs( sin( 3.14159 * ( t * o.z + o.w ) ) ) ) ) ) ); } // an insect: a streak, wider at each beat of its wings
    float n = max( mix( dot( c, uLeak[ k ] ) * uTint[ k ], dot( c, vec3( 0.35, 0.4, 0.25 ) ), uMono ), 0.0 ) * uLight * ( 1.0 - uFall * out0 ) * ( k == 0 ? 1.0 - uEven.x * max( out0 - 0.3, 0.0 ) : k == 2 ? 1.0 + uEven.y * out0 : 1.0 ); vec2 r = bell( uvec3( p, uSeed ) ); // light that comes in at a slant loses more red in the infrared filter
    n = min( n + sqrt( n ) * r.x, uWell ) + uRead * r.y; color = vec4( floor( clamp( n / uWell * uGain + uBlack, 0.0, 1.0 ) * 1023.0 + 0.5 ) / 1023.0 );
  }`;
// The camera's own processing: white balance, missing colours filled in from the pixels around, colour correction, tone curve
const RAW = /* glsl */`
  uniform sampler2D tRaw, tTone, tSoft; uniform vec3 uWhite; uniform mat3 uColour; uniform float uBlack, uMono, uLift, uLevel; uniform ivec2 uLast; uniform int uWide;
  float s( ivec2 p ) { p = uLast - abs( uLast - abs( p ) ); return min( ( texelFetch( tRaw, p, 0 ).r - uBlack ) / ( 1.0 - uBlack ) * mix( uWhite[ ( p.x & 1 ) + ( p.y & 1 ) ], 1.0, uMono ), 1.0 ); } // uMono: share of the light that all pixels take in alike, whatever their colour
  vec3 tone( vec3 c ) { if ( uLift > 0.0 ) { float k = clamp( pow( ( dot( textureLod( tSoft, vUv, 0.0 ).rgb, vec3( 0.25, 0.65, 0.1 ) ) * uLevel + 0.03 ) / 0.2, - uLift ), 0.6, 2.4 ); c *= mix( k, max( k, 1.0 ), smoothstep( 0.35, 1.0, max( c.r, max( c.g, c.b ) ) ) ); } c = sqrt( clamp( c, 0.0, 1.0 ) ) * 0.99609 + 0.00195; return vec3( texture( tTone, vec2( c.r, 0.5 ) ).r, texture( tTone, vec2( c.g, 0.5 ) ).r, texture( tTone, vec2( c.b, 0.5 ) ).r ); } // shadows are lifted, bright parts held back
  /** What a simple camera chip does: each colour is an average over the nearest pixels, wider across than up because it keeps only a few lines in memory. */
  vec3 plain( ivec2 p, int wide ) { vec3 c = vec3( 0.0 ), n = vec3( 0.0 ); for ( int y = - 1; y <= 1; y ++ ) for ( int x = - wide; x <= wide; x ++ ) { ivec2 q = p + ivec2( x, y ); int k = ( q.x & 1 ) + ( q.y & 1 ); float w = float( ( wide + 1 - abs( x ) ) * ( 2 - abs( y ) ) ); c[ k ] += w * s( q ); n[ k ] += w; } return c / n; }
  const vec3 Y = vec3( 0.299, 0.587, 0.114 );`;
const LUMA = /* glsl */`${RAW}
  void main() {
    ivec2 p = ivec2( gl_FragCoord.xy ), o = p & 1, X = ivec2( 1, 0 ), V = ivec2( 0, 1 ); float c = s( p ); if ( uWide > 0 ) { color = vec4( dot( tone( uColour * plain( p, 1 ) ), Y ) ); return; } if ( uMono > 0.5 ) { color = vec4( tone( vec3( c ) ).r ); return; }
    float h = s( p - X ) + s( p + X ), u = s( p - V ) + s( p + V ), d = s( p - X - V ) + s( p + X - V ) + s( p - X + V ) + s( p + X + V ), hh = s( p - 2 * X ) + s( p + 2 * X ), uu = s( p - 2 * V ) + s( p + 2 * V ); vec3 rgb; // Malvar, He and Cutler (2004)
    if ( o.x != o.y ) { float a = h * 0.5 + ( 5.0 * c - d - hh + 0.5 * uu ) * 0.125, b = u * 0.5 + ( 5.0 * c - d - uu + 0.5 * hh ) * 0.125; rgb = o.y == 0 ? vec3( a, c, b ) : vec3( b, c, a ); }
    else { float g = ( h + u ) * 0.25 + ( c - ( hh + uu ) * 0.25 ) * 0.5, x = d * 0.25 + ( c - ( hh + uu ) * 0.25 ) * 0.75; rgb = o.x == 0 ? vec3( c, g, x ) : vec3( x, g, c ); }
    color = vec4( dot( tone( uColour * rgb ), Y ) );
  }`;
/** Colour: one value for every four pixels, or for every two next to each other in the OV2640's JPEG. */
const CHROMA = (osd) => /* glsl */`${RAW} uniform int uSoft; uniform float uNone; ${osd}
  void main() {
    ivec2 p = ivec2( gl_FragCoord.xy ) * ivec2( 2, uWide > 0 ? 1 : 2 ); vec3 c = vec3( 0.0 ); float n = 0.0;
    if ( uWide > 0 ) { c = plain( p, uWide ); n = 1.0; } else for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) { if ( abs( x ) > uSoft || abs( y ) > uSoft ) continue; ivec2 q = p + 2 * ivec2( x, y ); c += vec3( s( q ), ( s( q + ivec2( 1, 0 ) ) + s( q + ivec2( 0, 1 ) ) ) * 0.5, s( q + ivec2( 1, 1 ) ) ); n += 1.0; }
    c = tone( uColour * c / n ); float l = dot( c, Y ); color = vec4( ( uNone > 0.5 ? vec2( 0.0 ) : mix( vec2( ( c.b - l ) * 0.564, ( c.r - l ) * 0.713 ), vec2( 0.0 ), osd( vUv ).g ) ) + ${GREY}, 0.0, 1.0 );
  }`;
/** Date, time and name that an IP camera writes into its picture. */
const OSD = /* glsl */`
  uniform sampler2D tText; uniform float uText, uTall;
  vec2 osd( vec2 uv ) {
    if ( uText < 0.5 ) return vec2( 0.0 ); float h = uTall; vec2 a = vec2( ( uv.x - 0.49 ) * 2.0, ( uv.y - ( 1.0 - 1.35 * h ) ) / h ), b = vec2( ( uv.x - 0.012 ) * 2.0, ( uv.y - 0.35 * h ) / h );
    if ( a.x > 0.0 && a.x < 1.0 && a.y > 0.0 && a.y < 1.0 ) return texture( tText, vec2( a.x, 0.5 + a.y * 0.5 ) ).ra; if ( b.x > 0.0 && b.x < 1.0 && b.y > 0.0 && b.y < 1.0 ) return texture( tText, vec2( b.x, b.y * 0.5 ) ).ra; return vec2( 0.0 );
  }`;
const GRAIN = /* glsl */`uniform vec3 uNoise; float grain( float y ) { y = max( y, 0.02 ); float x = pow( y, 2.2 ); return min( 0.4545 * y / x, uNoise.z ) * sqrt( x * uNoise.x + uNoise.y ); }`; // noise to expect at this brightness: the tone curve makes it strongest in the dark
const SOFT = /* glsl */`float soft( sampler2D t ) { return ( texture( t, vUv + uPx * vec2( 1.3, 0.45 ) ).r + texture( t, vUv + uPx * vec2( - 0.45, 1.3 ) ).r + texture( t, vUv + uPx * vec2( - 1.3, - 0.45 ) ).r + texture( t, vUv + uPx * vec2( 0.45, - 1.3 ) ).r ) * 0.25; }`; // the average of the pixels around
/** Where something moves, for every 8 x 8 pixels: the picture there, or right beside it, differs from the memory by more than noise explains. Compared are averages of 4 x 4 pixels, for the memory lacks the finest texture. */
const STIR = /* glsl */`
  uniform sampler2D tIn, tWas; uniform vec2 uPx; ${GRAIN}
  float at( vec2 p ) { float y = 0.0; vec4 d = vec4( 0.0 ); for ( int i = 0; i < 16; i ++ ) { vec2 q = ( p + vec2( i & 3, i >> 2 ) * 2.0 + 1.0 ) * uPx; float v = texture( tIn, q ).r; y += v / 16.0; d[ ( i >> 1 & 1 ) + ( i >> 3 ) * 2 ] += ( v - texture( tWas, q ).r ) / 4.0; } float s = grain( y ); return max( smoothstep( s * 0.6, s + 0.01, abs( dot( d, vec4( 0.25 ) ) ) ), smoothstep( s * 0.65, s + 0.01, dot( abs( d ), vec4( 0.25 ) ) ) ); }
  void main() { float m = 0.0; for ( int i = 0; i < 9; i ++ ) m = max( m, at( ( floor( gl_FragCoord.xy ) + vec2( i % 3 - 1, i / 3 - 1 ) ) * 8.0 ) ); color = vec4( m ); }`;
/** Noise reduction, and for the OV2640 sharpening. An IP camera also averages over time where nothing moves, which keeps fine detail; where something moves, and in the dark, over more pixels. */
const POLISH = /* glsl */`
  uniform sampler2D tIn, tWas, tStir; uniform vec2 uPx; uniform float uSharp, uKeep, uFresh, uGood; ${GRAIN} ${SOFT}
  void main() {
    float c = texelFetch( tIn, ivec2( gl_FragCoord.xy ), 0 ).r, b = soft( tIn ), d = c - b, s = grain( b ), still = uFresh < 1.0 ? ( 1.0 - smoothstep( s * 1.3, s * 2.6 + 0.02, abs( b - soft( tWas ) ) ) ) * ( 1.0 - texture( tStir, vUv ).r ) : 0.0, m = b;
    if ( uGood > 0.5 && s > 0.006 ) { // much noise: an average of the alike pixels around
      float n = 4.0; m *= 4.0; for ( int i = 0; i < 12; i ++ ) { float a = float( i ) * 2.39996, v = texture( tIn, vUv + uPx * vec2( cos( a ), sin( a ) ) * ( 2.0 + 0.3 * float( i ) ) ).r, k = exp( - ( v - b ) * ( v - b ) / ( 2.5 * s * s ) ); m += v * k; n += k; } m /= n;
    }
    float y = b + d * mix( mix( uKeep, 1.0 + uSharp, smoothstep( s * 0.8, s * 2.6, abs( d ) ) ), 1.0 + uSharp, still * smoothstep( 0.006, 0.015, s ) ); // fine texture as weak as the noise is lost with it, unless time brings it out
    if ( m != b ) y = mix( y, m, ( 1.0 - smoothstep( s * 0.5, s * 1.5, abs( b - m ) ) ) * ( 1.0 - still * ( 1.0 - 0.85 * smoothstep( 0.02, 0.045, s ) ) ) );
    y = mix( y, texelFetch( tWas, ivec2( gl_FragCoord.xy ), 0 ).r, still * ( 1.0 - mix( clamp( 0.3 / ( 1.0 + s * 150.0 ), 0.04, 0.7 ), 0.1, smoothstep( 0.03, 0.06, s ) ) ) );
    color = vec4( y );
  }`;
/** An IP camera sharpens last, so that no bright or dark rims stay behind in its memory where something has moved on; then it writes its text. */
const CRISP = /* glsl */`
  uniform sampler2D tIn; uniform vec2 uPx; uniform float uSharp; ${SOFT} ${OSD}
  void main() { float c = texelFetch( tIn, ivec2( gl_FragCoord.xy ), 0 ).r; vec2 t = osd( vUv ); color = vec4( mix( c + uSharp * ( c - soft( tIn ) ), t.r, t.g ) ); }`;
// Compression: blocks of 8 x 8 pixels as sums of waves, each rounded to steps. JPEG codes the picture itself, H.264 only what has changed
const ZIGZAG = Array.from({ length: 64 }, (_, i) => i).sort((a, b) => { const d = (a & 7) + (a >> 3), e = (b & 7) + (b >> 3); return d - e || (d % 2 ? a - b : b - a); }); // from broad waves to fine ones
const WAVES = 'uniform float uWave[ 64 ];';
const FORTH = /* glsl */`uniform sampler2D tIn, tWas; ${WAVES} uniform float uChange; void main() { ivec2 p = ivec2( gl_FragCoord.xy ), e = textureSize( tIn, 0 ) - 1; int k = p.x & 7; vec2 s = vec2( 0.0 ); for ( int i = 0; i < 8; i ++ ) { ivec2 q = ivec2( min( p.x - k + i, e.x ), p.y ); s += ( texelFetch( tIn, q, 0 ).rg - mix( vec2( 0.5 ), texelFetch( tWas, q, 0 ).rg, uChange ) ) * uWave[ k * 8 + i ]; } color = vec4( s * 255.0, 0.0, 1.0 ); }`;
const ROUND = /* glsl */`uniform sampler2D tIn; ${WAVES} uniform float uStep[ 64 ], uRound; void main() { ivec2 p = ivec2( gl_FragCoord.xy ); int e = textureSize( tIn, 0 ).y - 1, k = p.y & 7; vec2 s = vec2( 0.0 ); for ( int i = 0; i < 8; i ++ ) s += texelFetch( tIn, ivec2( p.x, min( p.y - k + i, e ) ), 0 ).rg * uWave[ k * 8 + i ]; float w = uStep[ k * 8 + ( p.x & 7 ) ]; color = vec4( sign( s ) * floor( abs( s ) / w + uRound ) * w, 0.0, 1.0 ); }`;
const BACK = /* glsl */`uniform sampler2D tIn, tBits; ${WAVES} void main() { ivec2 p = ivec2( gl_FragCoord.xy ); int k = p.x & 7; vec2 s = vec2( 0.0 ), sent = texelFetch( tBits, p >> 3, 0 ).gb, broad = ( p.y & 7 ) < 2 ? step( 0.5, sent ) : vec2( 0.0 ), fine = step( 1.5, sent ); if ( sent.x + sent.y > 0.5 ) for ( int i = 0; i < 8; i ++ ) s += texelFetch( tIn, ivec2( p.x - k + i, p.y ), 0 ).rg * uWave[ i * 8 + k ] * ( i < 2 ? max( broad, fine ) : fine ); color = vec4( s, 0.0, 1.0 ); }`;
const JOIN = /* glsl */`uniform sampler2D tIn, tWas; ${WAVES} uniform float uChange; void main() { ivec2 p = ivec2( gl_FragCoord.xy ); int k = p.y & 7; vec2 s = vec2( 0.0 ); for ( int i = 0; i < 8; i ++ ) s += texelFetch( tIn, ivec2( p.x, p.y - k + i ), 0 ).rg * uWave[ i * 8 + k ]; color = vec4( clamp( s / 255.0 + mix( vec2( 0.5 ), texelFetch( tWas, p, 0 ).rg, uChange ), 0.0, 1.0 ), 0.0, 1.0 ); }`;
/** H.264 smooths small steps between blocks, but leaves an edge alone when nothing new was sent on either side. */
const SMOOTH = /* glsl */`
  uniform sampler2D tIn, tBits; uniform float uSkip; uniform vec3 uSlack; float at( ivec2 p ) { return texelFetch( tIn, clamp( p, ivec2( 0 ), textureSize( tIn, 0 ) - 1 ), 0 ).r; }
  float edge( ivec2 p, int k, ivec2 way, float c ) { if ( k != 0 && k != 7 ) return 0.0; ivec2 o = k == 0 ? - way : way; if ( uSkip > 0.5 && texelFetch( tBits, p >> 3, 0 ).g + texelFetch( tBits, ( p + o ) >> 3, 0 ).g < 0.5 ) return 0.0; float q = at( p + o ), q1 = at( p + 2 * o ), c1 = at( p - o ); if ( abs( c - q ) > uSlack.x || abs( c - c1 ) > uSlack.y || abs( q - q1 ) > uSlack.y ) return 0.0; return clamp( ( ( q - c ) * 4.0 + c1 - q1 ) / 8.0, - uSlack.z, uSlack.z ); }
  void main() { ivec2 p = ivec2( gl_FragCoord.xy ); float c = at( p ); color = vec4( c + edge( p, p.x & 7, ivec2( 1, 0 ), c ) + edge( p, p.y & 7, ivec2( 0, 1 ), c ) ); }`;
/**
 * How many bits each block takes, and what of it is sent at all: 0 nothing, 1 only the broadest four waves, 2 everything. H.264 leaves a block
 * as it was when hardly anything in it has changed, by the count that the x264 encoder uses: a wave that changed by one step is worth 3 points
 * or less, the more empty ones lie before it; by more than one step 9. Fewer than 4 points in a block, or 6 in four neighbours, are not sent;
 * of colour, below 7 points, only the broad part.
 */
const BITS = /* glsl */`
  uniform sampler2D tIn; uniform float uStep[ 64 ], uSkip, uTint; uniform vec3 uCost; uniform vec2 uBlock; vec2 every, broad;
  const int WAY[ 64 ] = int[ 64 ]( ${ZIGZAG.join(', ')} );
  vec2 points( ivec2 b ) {
    vec2 s = vec2( 0.0 ), gap = vec2( 0.0 ); every = broad = vec2( 0.0 );
    for ( int i = 0; i < 64; i ++ ) {
      int k = WAY[ i ]; vec2 l = abs( texelFetch( tIn, b * 8 + ivec2( k & 7, k >> 3 ), 0 ).rg ) / uStep[ k ], on = step( 0.5, l ), n = on * ( uCost.x + uCost.y * log2( l + 1.0 ) + uCost.z * gap ); every += n; if ( uTint > 0.5 && ( k & 54 ) == 0 ) { broad += n; continue; }
      s += on * mix( 3.0 - step( 4.0, gap ) - step( 12.0, gap ) - step( 24.0, gap ), vec2( 9.0 ), step( 1.5, l ) ); gap = ( gap + 1.0 ) * ( 1.0 - on );
    }
    return s;
  }
  void main() {
    ivec2 b = ivec2( gl_FragCoord.xy ); vec2 s = points( b ), n = every, sent = 2.0 * step( 0.01, n );
    if ( uSkip > 0.5 && uTint > 0.5 ) { vec2 few = 1.0 - step( 7.0, s ); n = mix( n, broad, few ); sent = mix( sent, step( 0.01, n ), few ); }
    else if ( uSkip > 0.5 && s.x < 6.0 ) { float four = s.x; if ( s.x >= 4.0 ) for ( int i = 1; i < 4; i ++ ) four += points( b ^ ivec2( i & 1, i >> 1 ) ).x; if ( s.x < 4.0 || four < 6.0 ) n = sent = vec2( 0.0 ); }
    color = vec4( sent.x + sent.y < 0.5 ? uBlock.y : n.x + n.y + uBlock.x, sent, 1.0 );
  }`;
/** What the camera's electronics measure: brightness and colour in 32 x 18 places, and the size of the picture. */
const STATS = /* glsl */`uniform sampler2D tLight, tBits, tBitsC; uniform float uPart; void main() { float n = 0.0; vec2 cell = 1.0 / vec2( ${CELLS.join('.0, ')}.0 ); for ( int y = 0; y < 8; y ++ ) for ( int x = 0; x < 8; x ++ ) { vec2 q = vUv + ( ( vec2( x, y ) + 0.5 ) / 8.0 - 0.5 ) * cell; n += texture( tBits, q ).r + texture( tBitsC, q ).r * uPart; } color = vec4( texture( tLight, vUv ).rgb, n / 64.0 ); }`;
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

/** How far everything on an animal moves across the picture while the shutter is open (its bones, now and one picture ago), and how far away it is. */
const MOVE = {
  vertexShader: /* glsl */`
    attribute vec4 skinIndex, skinWeight; uniform highp sampler2D tNow, tWas; varying vec4 vNow, vWas; varying float vFar; ${LENS}
    mat4 bone( highp sampler2D t, float i ) { int k = int( i ) * 4, w = textureSize( t, 0 ).x; ivec2 p = ivec2( k % w, k / w ); return mat4( texelFetch( t, p, 0 ), texelFetch( t, p + ivec2( 1, 0 ), 0 ), texelFetch( t, p + ivec2( 2, 0 ), 0 ), texelFetch( t, p + ivec2( 3, 0 ), 0 ) ); }
    vec4 at( highp sampler2D t ) { vec4 p = vec4( position + normal * 0.012, 1.0 ), s = vec4( 0.0 ); for ( int i = 0; i < 4; i ++ ) if ( skinWeight[ i ] > 0.0 ) s += bone( t, skinIndex[ i ] ) * p * skinWeight[ i ]; return viewMatrix * vec4( s.xyz, 1.0 ); }
    void main() { vec4 p = at( tNow ); vFar = - p.z; gl_Position = vNow = seen( p ); vWas = seen( at( tWas ) ); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tAO; uniform vec2 uSize; uniform float uShare; varying vec4 vNow, vWas; varying float vFar;
    void main() { if ( texture2D( tAO, gl_FragCoord.xy / uSize ).g < vFar - 0.3 ) discard; vec2 v = ( vNow.xy / vNow.w - vWas.xy / max( vWas.w, 0.05 ) ) * 0.5 * uShare; gl_FragColor = vec4( v * min( 1.0, 0.09 / max( length( v ), 1e-6 ) ), vFar, 1.0 ); }`,
};
/** The same for leaves in the wind, which the plants' own shader moves. */
const SWAY = (code) => /* glsl */`${code} uniform float uOpen; varying vec4 vNow, vWas; varying float vFar; void main() { vec4 p = viewMatrix * vec4( plantAt( 0.0 ), 1.0 ); vFar = - p.z; gl_Position = vNow = seen( p ); vWas = seen( viewMatrix * vec4( plantAt( uOpen ), 1.0 ) ); }`;
/** The fastest thing near each of 32 x 18 places. */
const MOST = /* glsl */`uniform sampler2D tIn; void main() { vec2 n = vec2( textureSize( tIn, 0 ) ), cell = n / vec2( ${CELLS.join('.0, ')}.0 ), best = vec2( 0.0 ); for ( int y = 0; y < 18; y ++ ) for ( int x = 0; x < 18; x ++ ) { vec2 q = ( floor( gl_FragCoord.xy ) - 1.0 + ( vec2( x, y ) + 0.5 ) / 6.0 ) * cell; if ( q.x < 0.0 || q.y < 0.0 || q.x >= n.x || q.y >= n.y ) continue; vec4 m = texelFetch( tIn, ivec2( q ), 0 ); if ( m.a > 0.5 && dot( m.xy, m.xy ) > dot( best, best ) ) best = m.xy; } color = vec4( best, 0.0, 1.0 ); }`;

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
/**
 * How each camera treats its pictures: measured on real pictures from OV2640 modules and from 4 and 5 MP Hikvision cameras
 * (sharpness, noise, colour towards the corners, compression), the rest set by eye to look like them. The OV2640's curve and
 * daylight colours are the ones in Espressif's driver. blur: softness of the lens in pixels, at this share of the largest size
 * (the IP camera's largest picture is soft enough already, because the scene is drawn a little smaller for it); even: red lost
 * and blue gained in the corners, which the infrared filter causes; steep: slope of the tone curve in the dark; wide: for a simple chip, pixels to each side that
 * its colours are averaged over; bare: without its infrared filter, how much infrared daylight adds to each colour of something
 * white, from the sensitivity of a sensor with the same pixels (MT9P031); far: how much softer the lens is in infrared, which it
 * bends less than visible light (est.).
 */
const LOOK = {
  ov2640: (() => { const leak = [0.76, 0.21, 0.03, 0.2, 0.65, 0.15, 0.04, 0.31, 0.65]; return {
    tint: [65 / 94, 1, 65 / 84], leak, colour: mixed(leak, 0.8, 0.92), grey: 0.72, veil: 0.09, fringe: 0.0016, blur: (k) => 0.35 + 0.2 * k, edge: 0.2, fall: 0.15, even: [0.38, 0.07], black: 0.0156, lift: 0, steep: 3.6, soft: 0, wide: 2, keep: 0.72, sharp: 1.3, settle: 0.32, near: 0.2, bare: [2.05, 0.22, 0.83], far: 1.6,
    tone: () => curve(line([0, 4, 8, 16, 32, 40, 48, 56, 64, 72, 80, 96, 112, 144, 176, 208, 256].map((x) => x / 256), [0, 14, 26, 49, 90, 105, 117, 126, 136, 143, 150, 163, 175, 196, 215, 232, 255].map((y) => y / 255))) }; })(),
  ip4mp: (() => { const leak = [0.8, 0.17, 0.03, 0.14, 0.74, 0.12, 0.03, 0.22, 0.75]; return {
    tint: [0.6, 1, 0.65], leak, colour: mixed(leak, 1, 1.06), grey: 0.28, veil: 0.028, fringe: 0.0005, blur: (k) => (k < 1 ? 0.3 : 0), edge: 0.2, fall: 0.24, even: [0, 0], black: 0.0156, lift: 0.3, steep: 16, soft: 1, wide: 0, keep: 0.3, sharp: 1.15, settle: 0.45, near: 0.12, far: 1,
    tone: () => curve((x) => { const y = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055; return y + 0.1 * y * (1 - y) * (2 * y - 1); }) }; })(),
};

export class Footage {
  constructor({ renderer, picture, world, sky, eye, animals, farm }) {
    Object.assign(this, { r: renderer, picture, world, sky, eye, animals, farm, bugs: [], kept: new Map(), movers: new THREE.Scene(), state: 'closed', bot: null, fine: 1, zoom: { x: 0.5, y: 0.5, k: 1 }, dirty: true, drops: [], seed: 1, late: 0 });
    this.stats = { fps: 0, kb: 0, kbps: 0 }; this.last = new THREE.Quaternion(); this.turn = new THREE.Vector2(); this.q = new THREE.Quaternion();
    this.where = (x, y) => { const u = Math.hypot(x, y), { lens, aspect } = this.camera.is, s = u > 1e-6 ? (2 * radius(lens, Math.atan(u))) / u : 2 * lens.f; return [x * s, y * s * aspect]; };
  }
  get camera() { return this.bot.camera; }
  get live() { return this.state === 'live'; }

  #make() {
    const rgba = { uText: v(0), uTall: v(0.05), tText: v(null) }, s = this.p = { frame: {} }, U2 = () => v(new THREE.Vector2());
    this.text = Object.assign(document.createElement('canvas'), { width: STRIP[0], height: STRIP[1] * 2 }); rgba.tText.value = this.words = new THREE.CanvasTexture(this.text); this.words.generateMipmaps = false; this.words.minFilter = THREE.LinearFilter; this.osd = rgba;
    s.sensor = pass(SENSOR, { tScene: v(null), tAO: v(null), tGlare: v(null), tSoft: v(null), tMove: v(null), tMost: v(null), uPx: U2(), uRoll: v(this.turn), uShake: U2(), uEven: U2(), uBug: v(Array.from({ length: BUGS * 2 }, () => new THREE.Vector4())), uBugs: v(0), uTint: v(new THREE.Vector3()), uLeak: v(new THREE.Matrix3()), uSeed: v(1), uBeam: v(new THREE.Vector4()), uDrop: v(Array.from({ length: DROPS }, () => new THREE.Vector4())), uDrops: v(0), ...Object.fromEntries('uLight uWell uRead uGain uAO uBeta uVeil uFringe uBlur uEdge uFall uMono uBlack uAspect uHaze uMoves'.split(' ').map((k) => [k, v(0)])) });
    const raw = { tRaw: v(null), tTone: v(null), tSoft: v(null), uWhite: v(new THREE.Vector3(1, 1, 1)), uColour: v(new THREE.Matrix3()), uBlack: v(0), uMono: v(0), uLift: v(0), uLevel: v(1), uLast: v(new THREE.Vector2()), uWide: v(0) }; this.raw = raw;
    s.luma = pass(LUMA, raw); s.chroma = pass(CHROMA(OSD), { ...raw, uSoft: v(0), uNone: v(0), ...rgba }); const calm = { tIn: v(null), tWas: v(null), uPx: U2(), uNoise: v(new THREE.Vector3()) }; s.stir = pass(STIR, calm); s.polish = pass(POLISH, { ...calm, tStir: v(null), uSharp: v(0), uKeep: v(1), uFresh: v(1), uGood: v(0) }); s.crisp = pass(CRISP, { tIn: v(null), uPx: U2(), uSharp: v(0), ...rgba }); s.most = pass(MOST, { tIn: v(null) });
    const w = { uWave: v(wave) }; s.forth = pass(FORTH, { tIn: v(null), tWas: v(null), uChange: v(0), ...w }); s.round = pass(ROUND, { tIn: v(null), uStep: v(new Float32Array(64)), uRound: v(0.5), ...w }); s.back = pass(BACK, { tIn: v(null), tBits: v(null), ...w }); s.join = pass(JOIN, { tIn: v(null), tWas: v(null), uChange: v(0), ...w });
    s.smooth = pass(SMOOTH, { tIn: v(null), tBits: v(null), uSkip: v(0), uSlack: v(new THREE.Vector3()) }); s.bits = pass(BITS, { tIn: v(null), uSkip: v(0), uTint: v(0), uStep: v(new Float32Array(64)), uCost: v(new THREE.Vector3()), uBlock: v(new THREE.Vector2()) }); s.stats = pass(STATS, { tLight: v(null), tBits: v(null), tBitsC: v(null), uPart: v(0.25) });
    s.show = pass(SHOW, { tY: v(null), tC: v(null), uRect: v(new THREE.Vector4()), uPart: v(new THREE.Vector4(0, 0, 1, 1)), uOn: v(0), uMono: v(0) });
    this.buffer = new Float32Array(CELLS[0] * CELLS[1] * 4); this.tones = {};
  }
  /** Memory for pictures of this size; about 14 bytes for each pixel. `tall`: colour is stored for every line, not for every other one. */
  #room(w, h, tall) {
    this.#free(); const one = { format: THREE.RedFormat, type: THREE.UnsignedByteType }, two = { format: THREE.RGFormat, type: THREE.UnsignedByteType }, f1 = { format: THREE.RedFormat }, f2 = { format: THREE.RGFormat }, cw = w / 2, ch = tall ? h : h / 2, bw = Math.ceil(w / 8), bh = Math.ceil(h / 8);
    this.t = { raw: target(w, h, f1), y: target(w, h, one), y2: target(w, h, f1), y3: target(...(tall ? [1, 1] : [w, h]), f1), was: target(w, h, one), now: target(w, h, one), a: target(w, h, f1), b: target(w, h, f1), c: target(cw, ch, two), cWas: target(cw, ch, two), cNow: target(cw, ch, two), ca: target(cw, ch, f2), cb: target(cw, ch, f2), stir: target(...(tall ? [1, 1] : [bw, bh]), one), bits: target(bw, bh), bitsC: target(Math.ceil(cw / 8), Math.ceil(ch / 8)), move: target(480, Math.round((480 * h) / w), { depthBuffer: true }), most: target(...CELLS, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter }), stats: target(...CELLS, { type: THREE.FloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter }) };
  }
  #free() { if (this.t) for (const t of Object.values(this.t)) t.dispose(); this.t = null; for (const rig of [...this.kept.keys()]) this.#drop(rig); }
  #drop(rig) { const k = this.kept.get(rig); k.m.removeFromParent(); k.m.material.dispose(); k.was.dispose(); this.kept.delete(rig); }

  /** Watch the camera of this Fertobot. */
  open(bot) { if (this.bot && this.bot !== bot) this.bot.camera.viewed = false; this.bot = bot; bot.camera.viewed = true; if (!this.p) this.#make(); this.connect(); }
  close() { if (this.bot) this.bot.camera.viewed = false; this.bot = null; this.state = 'closed'; this.#free(); }
  /** Join its stream again, after a change of camera or picture size. It has to find its brightness and colours anew. */
  connect() {
    const { camera } = this, { w, h } = camera.picture, l = LOOK[camera.kind], s = this.raw; this.#room(w, h, l.wide > 0); this.#aim(); this.state = 'waiting'; this.wait = 0.9 + 0.8 * Math.random(); this.next = 0; this.dirty = true; this.zoom = { x: 0.5, y: 0.5, k: 1 }; this.drops = []; this.bugs = [];
    this.slant = Array.from({ length: CELLS[0] * CELLS[1] }, (_, k) => Math.cos(angle(camera.is.lens, Math.hypot(((k % CELLS[0]) + 0.5) / CELLS[0] - 0.5, ((Math.floor(k / CELLS[0]) + 0.5) / CELLS[1] - 0.5) / camera.is.aspect)))); // how far each measured place is beside the middle, for the beam of its lamp
    this.white = l.tint.map((a) => (camera.is.always ? 1 / a : 1)); this.at = null; this.X = 0; this.level = 26; this.qp = [26, 33]; this.whole = this.part = this.gap = 0; this.age = 0; this.busy = false; this.stats = { fps: 0, kb: 0, kbps: 0 }; this.since = 0; this.fine = 1; this.used = null; this.stamp = ''; this.key = (this.key ?? 0) + 1;
    s.tTone.value = this.tones[camera.kind] ??= l.tone(); s.uColour.value.copy(l.colour); s.uBlack.value = l.black; s.uLast.value.set(w - 1, h - 1); s.uWide.value = l.wide; this.p.chroma.uniforms.uSoft.value = l.soft; this.p.stats.uniforms.uPart.value = l.wide ? 0.5 : 0.25; this.osd.uText.value = camera.kind === 'ip4mp' ? 1 : 0; this.osd.uTall.value = (0.5 * camera.is.aspect * STRIP[1]) / STRIP[0];
  }
  /** Size at which the scene is drawn for it. Small pictures are drawn larger, so that edges fall on pixels as they do in a real one. */
  get scene() { const { w, h } = this.camera.picture, k = Math.min(this.camera.kind === 'ov2640' ? 2 : 1, (this.camera.kind === 'ov2640' ? 1600 : 1920) / w) * this.fine; return [Math.round(w * k), Math.round(h * k)]; }

  /** What stops the picture, in a few words; or nothing. */
  get trouble() { const { bot, camera } = this; return !bot.on ? 'No signal. The battery is empty.' : camera.starting > 0 ? `Starting up, ${Math.ceil(camera.starting)} s` : this.state === 'waiting' ? 'Connecting…' : ''; }

  /** Time passes; true when the camera takes its next picture now. */
  tick(dt) {
    const { bot, camera, eye } = this, { is, picture } = camera; this.net = wifi(bot.spot, is.mbps); this.#wet(dt); this.#fly(dt);
    // Shaking: a picture is read line by line, so it leans when the camera turns meanwhile
    this.q.copy(this.last).invert().multiply(eye.quaternion); this.last.copy(eye.quaternion); const read = (this.read = Math.min(0.04, camera.longest)), k = (2 * read * is.lens.f) / Math.max(dt, 0.004); this.turn.set(clamp(-this.q.y * k, -0.05, 0.05), clamp(this.q.x * k * is.aspect, -0.05, 0.05));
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

  /** At night insects fly past in the lamp's light, some so close to the lens that they show as pale streaks. */
  #fly(dt) {
    const { camera, world, bot } = this, { is } = camera, w = bot.wind.at(1.3), r = Math.random;
    if (this.live && camera.candela > 0 && this.bugs.length < BUGS && r() < dt * insects(world.temp, Math.hypot(w.x, w.z), world.now.rain)) {
      const d = 0.25 + 0.9 * r() ** 1.4, side = r() < 0.5 ? -1 : 1, size = 0.002 + 0.009 * r() ** 2.5; this.bugs.push({ x: side * d * Math.tan(is.across / 2) * 1.05, y: d * (r() - 0.5) * 2 * Math.tan(is.tall / 2), d, size, way: (side > 0 ? Math.PI : 0) + (r() - 0.5) * 1.4, v: 0.5 + 1.1 * r(), beat: 0.45 / size, turn: r(), t: 0 });
    }
    for (const b of this.bugs) { b.t += dt; b.way += (r() - 0.5) * 9 * Math.sqrt(dt); b.x += Math.cos(b.way) * b.v * dt; b.y += Math.sin(b.way) * b.v * dt; b.turn = (b.turn + b.beat * dt) % 1; } this.bugs = this.bugs.filter((b) => b.t < 6 && Math.abs(b.x) < b.d * Math.tan(is.across / 2) * 1.3 && Math.abs(b.y) < b.d * Math.tan(is.tall / 2) * 1.4);
  }

  /** Leaves that the wind moves by a pixel or more while the shutter is open for T seconds. Only then are the plants near the camera drawn once more, to see how far each leaf gets. */
  #leaves(T) {
    const { world, farm, picture, movers, t, camera } = this, { U10, crop, speed } = world.wind, way = leafSpeed(U10 * Math.max(...[crop, LOW].map((c) => c.mean(c.h) + 2.5 * c.gust(c.h)))) * T * camera.is.lens.f * camera.picture.w; if (way < 2.5) { this.plants?.forEach((q) => (q.m.visible = false)); return 0; } // `way`: how far the fastest leaf tip gets, in pixels, if it is 1 m away; few leaves reach half of that
    const u = (this.sway ??= { uOpen: v(0), uCarry: v(0), uShare: v(1), tAO: v(null), uSize: v(new THREE.Vector2()) }); u.uOpen.value = T; u.uCarry.value = speed; u.tAO.value = picture.a.texture; u.uSize.value.set(t.move.width, t.move.height);
    this.plants ??= farm.plantings.flatMap(({ levels }) => levels.flatMap(({ meshes }, i) => meshes.filter(({ mesh }) => mesh.material.userData.shape.leaf).map(({ mesh, g }) => { const { uniforms, code } = swayOf(mesh.material), m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: SWAY(code), fragmentShader: MOVE.fragmentShader, uniforms: { ...uniforms, ...u }, side: THREE.DoubleSide })); m.frustumCulled = false; movers.add(m); return { m, mesh, from: i ? Math.sqrt(levels[i - 1].to) : 1 }; })));
    let any = 0; for (const q of this.plants) { q.m.visible = q.mesh.visible && way > 2.5 * q.from; if (q.m.visible) any = 1; } return any;
  }

  /** Works out what blurs because it moves while the shutter is open, and whether there is any. `far`: how much of the time since the last picture that is. */
  #moves(far, T) {
    const { r, animals, kept, movers, t, eye, p } = this, { is, picture } = this.camera, e = eye.matrixWorld.elements; let most = 0;
    for (const [, rig] of animals.rigs) {
      const s = rig.skeleton, body = rig.meshes.fine?.visible ? rig.meshes.fine : rig.meshes.rough; if (!s.boneTexture || !body) continue; let k = kept.get(rig), now = s.boneMatrices;
      if (!k) { const { width, height } = s.boneTexture.image, was = new THREE.DataTexture(now.slice(), width, height, THREE.RGBAFormat, THREE.FloatType), m = new THREE.Mesh(body.geometry, new THREE.ShaderMaterial({ ...MOVE, uniforms: { tNow: v(null), tWas: v(was), tAO: v(null), uShare: v(0), uSize: v(new THREE.Vector2()), uLens: U.uLens } })); m.frustumCulled = false; movers.add(m); kept.set(rig, (k = { m, was, next: now.slice() })); }
      const w = k.was.image.data; w.set(k.next); k.next.set(now); if (Math.hypot(now[12] - w[12], now[14] - w[14]) > 1 + 15 * this.gone) w.set(now); /* put there: it did not run */ k.was.needsUpdate = true; k.m.geometry = body.geometry; const u = k.m.material.uniforms; u.tNow.value = s.boneTexture; u.tAO.value = this.picture.a.texture; u.uShare.value = far; u.uSize.value.set(t.move.width, t.move.height);
      let way = 0; for (let b = 12; b < rig.bones.length * 16; b += 16) way = Math.max(way, Math.hypot(now[b] - w[b], now[b + 1] - w[b + 1], now[b + 2] - w[b + 2]) / Math.max(Math.hypot(now[b] - e[12], now[b + 2] - e[14]), 0.5)); k.m.visible = way * far * is.lens.f * picture.w > 1; if (k.m.visible) most = Math.max(most, way);
    }
    for (const rig of [...kept.keys()]) if (animals.rigs.get(rig.a) !== rig) this.#drop(rig);
    const leaves = this.#leaves(T); if (!most && !leaves) return 0; const clear = r.getClearAlpha(); r.setClearAlpha(0); r.setRenderTarget(t.move); r.render(movers, eye); r.setClearAlpha(clear); p.most.uniforms.tIn.value = t.move.texture; p.most.draw(r, t.most); return 1;
  }

  /** The view for everything that is worked out before drawing: wide enough for the whole picture. */
  #aim() { const { eye } = this, { is } = this.camera, x = Math.tan(is.corner / 2) / Math.hypot(1, 1 / is.aspect); eye.aspect = is.aspect; eye.fov = (360 / Math.PI) * Math.atan((x * 1.03) / is.aspect); eye.updateProjectionMatrix(); }

  /** One picture: draw the scene through this camera's lens and take it all the way to the viewer. */
  take(scene) {
    const { r, picture, world, sky, eye, camera, p, t, raw } = this, { is } = camera, l = LOOK[camera.kind], { lens } = is, { w, h } = camera.picture, nits = Math.max(sky.nits, 1e-9), full = camera.picture.join, set = (u, o) => { for (const k in o) u[k].value = o[k]; };
    // Night vision makes the picture black and white. `alike`: how much of the light is infrared alone, which all pixels take in alike. Without infrared filter an OV2640 gets the same light by day in black and white as in colour
    const mono = camera.infrared ? 1 : 0, alike = mono * (camera.bare ? sky.dark : 1), extra = camera.bare ? 1 - alike : 0;
    // Light: what one unit of the drawn scene leaves in a pixel
    const unit = electrons(is, nits, 1) * full, well = is.well * full, longest = camera.longest, blind = !r.extensions.has('EXT_color_buffer_float'); if (!this.X || blind) { const { t, gain } = expose(is, nits * Math.max(sky.grey, 1e-9) * (extra ? 1 + (extra * (l.bare[0] + l.bare[1] + l.bare[2])) / 3 : 1) + 0.0026 * camera.candela, longest, camera.gain); this.X = clamp(t * gain * (blind || is.always ? 1 : 2.2), is.shortest, longest * camera.gain); } // 0.0026: how bright a lit field is for each candela of its lamp. The first pictures after a start are too bright and green
    if (blind) this.white = l.tint.map((a) => 1 / a); // this computer cannot measure the picture, so the camera keeps to daylight colours
    const T = clamp(this.X, is.shortest, longest), gain = clamp(this.X / T, 1, camera.gain), lit = unit * T; this.exposed = T; this.gain = gain;
    const lamp = camera.candela / nits, power = mono ? is.lights.beam : 1, haze = lamp * world.beta * FOG_BACK; this.used = { lit, gain, well, mono, alike, power, glow: haze * Math.exp(-2 * world.beta * FOG_NEAR) / FOG_NEAR }; U.uLens.value.set(2 * lens.f, 2 * lens.f * is.aspect, lens.a, lens.b); U.uLamp.value.set(lamp, lamp, lamp * (mono ? 1 : 0.92), lamp > 0 ? power : 0); U.uInfra.value = mono; if (!mono) U.uLampAt.value.set(0.012, -0.024, 0); else U.uLampAt.value.set(is.always ? 0.022 : 0, is.always ? -0.004 : 0, 0); /* the lights beside the OV2640 stand on both sides of its lens */ U.uLampWay.value.set(0, 0, -1); U.uGrey.value = camera.bare ? alike : mono ? 0.55 + 0.45 * sky.dark : 0; if (extra) U.uBare.value.set(...l.bare).multiplyScalar(extra); U.uClip.value = Math.min(6e4, (40 * well) / (lit * gain));
    picture.size(...this.scene, 1); picture.light(scene, eye, (30 * well) / (lit * gain)); const moves = this.#moves(Math.min(1, T / Math.max(this.gone, 1e-3)), T); U.uLens.value.set(0, 0, 0, 0); U.uLamp.value.w = 0; U.uGrey.value = U.uInfra.value = 0; U.uBare.value.setScalar(0);
    const s = p.sensor.uniforms, { chain } = picture, deep = chain.at(-1).texture; set(s, { tScene: picture.scene.texture, tAO: picture.a.texture, tGlare: chain[0].texture, tSoft: chain[Math.min(1, chain.length - 1)].texture, uSeed: (this.seed = (this.seed + 1) % 65521), uLight: lit, uWell: well, uRead: reading(is, gain) * Math.sqrt(full), uGain: gain, uAO: sky.shade * (1 - (0.5 * lamp) / (lamp + 393 * sky.grey + 1e-9)), uBeta: world.beta, uVeil: l.veil, uFringe: l.fringe, uBlur: l.blur(w / is.wide) * (1 + (l.far - 1) * alike), uEdge: l.edge, uFall: l.fall, uMoves: moves, tMove: t.move.texture, tMost: t.most.texture, uBugs: this.bugs.length, uMono: alike, uBlack: l.black, uAspect: is.aspect, uHaze: haze, uDrops: this.drops.length }); // the lamp also lights up what lies in the shade of the sky; 393 grey: daylight, as strong as a lamp that gives as much 5 m away
    s.uBeam.value.set(lens.f, lens.a, lens.b, power); s.uPx.value.set(1 / w, 1 / h); s.uTint.value.set(...l.tint); s.uLeak.value.copy(rows(l.leak)); if (camera.bare) s.uEven.value.set(0, 0); else s.uEven.value.set(...l.even); s.uShake.value.copy(this.turn).multiplyScalar(T / this.read);
    this.bugs.forEach((b, i) => { const at = (q) => this.where((b.x + Math.cos(b.way) * b.v * q) / b.d, (b.y + Math.sin(b.way) * b.v * q) / b.d).map((c) => 0.5 + 0.5 * c), a = at(-T / 2), z = at(T / 2), wide = ((b.size + 0.0007) / b.d) * lens.f, long = Math.hypot(z[0] - a[0], (z[1] - a[1]) / is.aspect); s.uBug.value[2 * i].set(a[0], a[1], z[0] - a[0], z[1] - a[1]); s.uBug.value[2 * i + 1].set(wide, ((0.025 * lamp) / b.d ** 2) * (b.d / Math.hypot(b.x, b.y, b.d)) ** power * Math.min(1, (2 * wide) / (long + wide)), b.beat * T, b.turn); });
    this.drops.forEach((d, i) => s.uDrop.value[i].set(d.x, d.y, d.r, d.a)); p.sensor.draw(r, t.raw);

    // The camera's processing
    const [shot, floor] = this.#noise(gain, well, mono), change = camera.kind === 'ip4mp' && this.age % (2 * camera.picture.fps) ? 1 : 0; if (this.osd.uText.value) this.#write();
    p.chroma.uniforms.uNone.value = mono; set(raw, { tRaw: t.raw.texture, tSoft: deep, uMono: alike, uLift: l.lift * (mono ? 0.4 : 1), uLevel: (lit / well) * gain }); raw.uWhite.value.set(...this.white); p.luma.draw(r, t.y); p.chroma.draw(r, t.c);
    const q = p.polish.uniforms, sharp = l.sharp / (1 + 0.1 * (gain - 1)), last = is.always ? 1 + sharp : 1; set(q, { tIn: t.y.texture, tWas: t.y3.texture, uSharp: is.always ? 0 : sharp, uKeep: l.keep / (1 + (is.always ? 0.25 : 0.02) * (gain - 1)) / last, uGood: is.always ? 1 : 0, uFresh: is.always && this.age ? 0 : 1 }); q.uNoise.value.set(shot, floor, l.steep); q.uPx.value.set(1 / w, 1 / h); if (!q.uFresh.value) { p.stir.draw(r, t.stir); q.tStir.value = t.stir.texture; } p.polish.draw(r, t.y2);
    if (is.always) { set(p.crisp.uniforms, { tIn: t.y2.texture, uSharp: sharp }); p.crisp.uniforms.uPx.value.set(1 / w, 1 / h); p.crisp.draw(r, t.y); }

    // Compression, first brightness, then colour. The bits are fitted to real encoders (Chrome's JPEG, x264): so many for each wave, for each doubling of its size, for each empty wave before it, and for a block with and without content. H.264 also follows what moves, which makes changes cheaper
    const h264 = camera.kind === 'ip4mp', size = 0.625 * 2 ** (this.qp[change] / 6), steps = (table, k) => { for (let i = 0; i < 64; i++) this.table[i] = h264 ? size * k : Math.max(1, table[i] * 0.75); return this.table; }; this.table ??= new Float32Array(64); // 0.75: jpeg_quality 12
    const code = (from, was, a, b, out, table, k, bits) => {
      set(p.forth.uniforms, { tIn: from.texture, tWas: was.texture, uChange: change }); p.forth.draw(r, a); set(p.round.uniforms, { tIn: a.texture, uRound: !h264 ? 0.5 : change ? 0.17 : 0.33 }); p.round.uniforms.uStep.value.set(steps(table, k)); p.round.draw(r, b);
      p.bits.uniforms.tIn.value = b.texture; p.bits.uniforms.uStep.value.set(this.table); p.bits.uniforms.uCost.value.set(...(!h264 ? [3.04, 1.4, 0] : change ? [0, 2.26, 0.52] : [3.79, 0, 0.85])); p.bits.uniforms.uBlock.value.set(...(h264 ? [0.06, 0.06] : [-2.33, 6.33])); p.bits.uniforms.uSkip.value = change; p.bits.uniforms.uTint.value = table === JPEG_C ? 1 : 0; p.bits.draw(r, bits); set(p.back.uniforms, { tIn: b.texture, tBits: bits.texture }); p.back.draw(r, a); set(p.join.uniforms, { tIn: a.texture, tWas: was.texture, uChange: change }); p.join.draw(r, out);
    };
    code(h264 ? t.y : t.y2, t.was, t.a, t.b, h264 ? t.y : t.now, JPEG_Y, 1, t.bits); if (h264) { set(p.smooth.uniforms, { tIn: t.y.texture, tBits: t.bits.texture, uSkip: change }); p.smooth.uniforms.uSlack.value.set(size * 1.4, size * 0.38, size * (change ? 0.08 : 0.16)).divideScalar(255); p.smooth.draw(r, t.now); } code(t.c, t.cWas, t.ca, t.cb, t.cNow, JPEG_C, 0.9, t.bitsC);
    [t.was, t.now] = [t.now, t.was]; if (h264) [t.y2, t.y3] = [t.y3, t.y2]; [t.cWas, t.cNow] = [t.cNow, t.cWas]; this.age++; this.dirty = true;

    // Measure this picture; the answer comes a moment later and is used for the next ones
    const f = this.stats; this.gap += (this.gone - this.gap) * (this.age > 2 ? 0.08 : 1); f.fps = 1 / Math.max(this.gap, 1e-3); if (this.busy || blind) return; this.busy = true; set(p.stats.uniforms, { tLight: deep, tBits: t.bits.texture, tBitsC: t.bitsC.texture }); p.stats.draw(r, t.stats); r.setRenderTarget(null);
    const { used, key } = this, at = performance.now(); r.readRenderTargetPixelsAsync(t.stats, 0, 0, ...CELLS, this.buffer).then((px) => { if (key === this.key && this.t) this.#settle(px, used, l, w, h, change, at); }).catch(() => {}).finally(() => { if (key === this.key) this.busy = false; });
  }
  /** Noise to expect after the missing colours are filled in: what grows with the light, and what is always there (as shares of full brightness, squared). */
  #noise(gain, well, mono) { const { is } = this.camera, left = !is.always ? 0.15 : mono ? 1 : 0.3; return [(left * gain) / well, (left * reading(is, gain) ** 2 * (well / is.well) * gain ** 2) / well ** 2]; }

  /** What the camera makes of its last picture: brightness, white balance, and how coarse the compression has to be. */
  #settle(px, { lit, gain, well, alike, power, glow }, l, w, h, change, at) {
    const { is } = this.camera, [W, H] = CELLS; let sum = 0, weight = 0, bits = 0, n = 0; const c = [0, 0, 0], k = (lit * gain) / well;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const o = (j * W + i) * 4, x = ((i + 0.5) / W - 0.5) * 2, y = ((j + 0.5) / H - 0.5) * 2, fall = 1 - (l.fall * (x * x + (y * y) / is.aspect ** 2)) / (1 + 1 / is.aspect ** 2), m = is.always ? 1.4 - 0.6 * Math.max(Math.abs(x), Math.abs(y)) : 1; bits += px[o + 3]; if (glow) for (let a = 0; a < 3; a++) px[o + a] += glow * this.slant[j * W + i] ** power; // the fog that its lamp lights up counts too
      const v3 = [0, 1, 2].map((a) => Math.min(1, fall * k * ((px[o] * 0.35 + px[o + 1] * 0.4 + px[o + 2] * 0.25) * alike + (px[o] * l.leak[a * 3] + px[o + 1] * l.leak[a * 3 + 1] + px[o + 2] * l.leak[a * 3 + 2]) * l.tint[a] * (1 - alike)))); sum += m * (v3[0] + 2 * v3[1] + v3[2]) * 0.25; weight += m; if (Math.max(...v3) < 0.92) { for (let a = 0; a < 3; a++) c[a] += v3[a]; n++; }
    }
    const now = at / 1000, dt = this.at || !is.always ? clamp(now - (this.at ?? now - 0.05), 0.01, 0.3) : 9, ease = 1 - Math.exp(-dt / l.settle), mean = Math.max(sum / weight, 1e-5), miss = is.aim / mean; this.at = now; if (!Number.isFinite(mean)) return;
    if (Math.abs(Math.log(miss)) > (is.always ? 0.03 : 0.07)) this.X = clamp(this.X * clamp(miss, 0.12, 8) ** ease, is.shortest, this.camera.longest * this.camera.gain);
    if (alike < 0.5) { // pull the average colour of the picture towards grey; a field full of green turns it a little purple. In the dark an IP camera falls back to daylight; the OV2640 turns green
      const day = l.tint.map((a) => 1 / a), known = n > 20 && mean > 0.004 ? l.grey : 0, want = [0, 1, 2].map((a) => day[a] + (clamp(c[1] / Math.max(c[a], 1e-6), 0.6, 3.2) - day[a]) * known).map((q) => q + (1 - q) * (is.always ? 0 : clamp(1.2 - 40 * mean, 0, 1))), low = Math.min(...want); this.white = this.white.map((a, i) => a + (want[i] / low - a) * (1 - Math.exp(-dt / (l.settle * 1.6))));
    }
    const total = (bits / (W * H)) * Math.ceil(w / 8) * Math.ceil(h / 8), kb = total / 8000 + (is.always ? 0.1 : 0.6), f = this.stats; if (!is.always) { f.kb += (kb - f.kb) * (f.kb ? 0.15 : 1); f.kbps = f.kb * 8 * f.fps; return; }
    // H.264, as real cameras do it: a fine whole picture every 2 seconds, and what changes in between 7 steps coarser. Both shift together until the data fits the limit, but get no finer than 20, so a quiet night takes far less
    const { kbps, fps } = this.camera.picture, more = 2 * fps - 1, q = this.qp; if (!change) this.whole = kb; else this.part += (kb - this.part) * (this.part ? 0.1 : 1);
    if (this.part) this.level = clamp(this.level + clamp(0.35 * Math.log2((this.whole + this.part * more) / (kbps / 4)), -0.12, 0.4), 13, 44); q[0] = Math.max(20, this.level); q[1] = Math.max(20, this.level + 7);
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
