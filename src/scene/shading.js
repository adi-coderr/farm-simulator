// Shared by every material: light from the computed sky, Beer-Lambert air, wind, wetness and plants that bend.
import * as THREE from 'three';
import { WIDEST } from '../physics/cameras.js';
import { MAIZE } from '../physics/land.js';
import { LOW } from '../physics/wind.js';

export const UNIT = 0.01; // scene light units per W/m2
const N = 320, SPAN = 160, PLANT = 0.5; // metres of air along the wind held in the texture; a plant does not feel gusts smaller than itself
const gusts = new Float32Array(N * 4), gustTex = new THREE.DataTexture(gusts, N, 1, THREE.RGBAFormat, THREE.FloatType);
gustTex.magFilter = gustTex.minFilter = THREE.LinearFilter; gustTex.needsUpdate = true;
const PUSHERS = 10;

/** Values shared by all shaders. */
export const U = {
  uTime: { value: 0 }, uGust: { value: gustTex }, uDir: { value: new THREE.Vector2(0, 1) }, uHome: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector3(0, 1, 0) },
  uSH: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) }, uHorizon: { value: null }, uBeta: { value: 0 }, uClip: { value: 100 },
  uWet: { value: 0 }, uRain: { value: 0 }, uPush: { value: Array.from({ length: PUSHERS }, () => new THREE.Vector4(0, 0, 0, 0)) }, uPushN: { value: 0 },
  uLens: { value: new THREE.Vector4() }, // while a camera's picture is drawn: focal length in half pictures across and up, and how the lens bends lines. x = 0: your own eyes
  uLamp: { value: new THREE.Vector4() }, uLampAt: { value: new THREE.Vector3() }, uLampWay: { value: new THREE.Vector3(0, 0, -1) }, uGrey: { value: 0 }, uInfra: { value: 0 }, // a lamp on a camera: strength and beam, place and direction as the viewer sees them; share of infrared in the picture, and in the lamp's own light
  uOwn: { value: new THREE.Vector4(LOW.h, 0.009, 1, 0.6) }, // the crop of your own field: its height, how far it bends (`give` of plantShape), the wind at its tops next to that at low crop, and how much of it the maize takes away
  uBare: { value: new THREE.Vector3() }, // how much infrared daylight a camera without infrared filter adds to each colour. 0: with the filter, and your own eyes
};
/** Light from the sky as a camera without infrared filter gets it: blue sky sends little infrared, cloud and fog as much as visible light. The picture can hold no more than 65504, which the sun would exceed. */
export const BARE = /* glsl */`uniform vec3 uBare; vec3 bare( vec3 c ) { return min( c + uBare * c.r * min( c.r / max( c.b, 1e-6 ), 1.2 ), vec3( 6e4 ) ); }`;

/** Gusts travel with the wind: the air at a plant s metres downwind is what passed the Fertobots s / U seconds ago. This is the wind at the top of low crop. */
export function updateWind(wind, time) {
  const top = wind.U10 * LOW.mean(LOW.h), stir = wind.U10 * LOW.gust(LOW.h), { crop, tall, h } = wind, lost = (c) => Math.max(0, 1 - tall.mean(c.h) / c.mean(c.h));
  U.uOwn.value.x = h; U.uOwn.value.z = crop.mean(h) / LOW.mean(LOW.h); U.uOwn.value.w = (0.6 * lost(crop)) / lost(LOW); // a crop as tall as the maize gets no shelter from it
  for (let i = 0; i < N; i++) { const g = wind.gust(((i + 0.5) / N - 0.5) * SPAN, PLANT); gusts[i * 4] = top + g.u * stir; gusts[i * 4 + 1] = g.v * stir; }
  gustTex.needsUpdate = true; U.uDir.value.set(wind.dir.x, wind.dir.z); U.uHome.value.set(wind.home.x, wind.home.z); U.uTime.value = time % 1000;
}

/** Things that press plants aside: [{x, z, r, k}], nearest first. */
export function updatePushers(list) { U.uPushN.value = Math.min(PUSHERS, list.length); U.uPush.value.forEach((v, i) => { const p = list[i]; p ? v.set(p.x, p.z, p.r, p.k) : v.set(0, 0, 0, 0); }); }

/** Where a point in front of a camera lands in its picture: a real lens bends straight lines. The same as radius() in physics/cameras.js. */
export const LENS = /* glsl */`
  uniform vec4 uLens;
  vec4 seen( vec4 p ) {
    vec4 c = projectionMatrix * p; if ( uLens.x == 0.0 ) return c;
    float u = p.z < 0.0 ? min( length( p.xy ) / - p.z, ${Math.tan(WIDEST).toFixed(6)} ) : ${Math.tan(WIDEST).toFixed(6)}, t = atan( u ), q = t * t;
    c.xy = p.xy * uLens.xy * ( u > 1e-3 ? t * ( 1.0 + q * ( uLens.z + q * uLens.w ) ) / u : 1.0 ); return c;
  }`;

/** Sky direction to map position: finer near the horizon. */
export const SKY_UV = /* glsl */`
  vec2 skyUV( vec3 d ) { float e = asin( clamp( d.y, -1.0, 1.0 ) ) / 1.5707963; return vec2( atan( d.z, d.x ) / 6.2831853 + 0.5, 0.5 + 0.5 * sign( e ) * sqrt( abs( e ) ) ); }`;

const FRAG_PARS = /* glsl */`
  uniform vec3 uSH[ 9 ]; uniform sampler2D uHorizon; uniform float uBeta, uClip, uWet, uRain, uTime, uGrey, uInfra; uniform vec3 uSun, uLampAt, uLampWay; uniform vec4 uLamp; varying vec3 vRay;
  ${SKY_UV} ${BARE}
  vec3 toWorld( vec3 v ) { return ( vec4( v, 0.0 ) * viewMatrix ).xyz; }
  /** Light arriving on a surface facing n from the whole sky and the ground (second-order spherical harmonics). */
  vec3 skyIrradiance( vec3 n ) {
    vec3 e = uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[6] * ( 3.0 * n.z * n.z - 1.0 ) + uSH[7] * n.x * n.z + uSH[8] * ( n.x * n.x - n.y * n.y );
    return max( e, vec3( 0.0 ) );
  }
  float occlusion = 1.0; vec3 through = vec3( 1.0, 1.15, 0.4 ); // colour of the light that shines through a leaf`;
const AMBIENT = THREE.ShaderChunk.lights_fragment_begin
  .replace('vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', 'vec3 irradiance = skyIrradiance( toWorld( geometryNormal ) ) * occlusion;')
  .replace('vec3 radiance = getIndirectLightRadiance( reflect( - geometryViewDir, radianceNormal ), radianceNormal, material.roughness );', `
    #ifdef USE_ENVMAP
      vec3 radiance = vec3( 0.0 );
    #else
      vec3 radiance = skyIrradiance( toWorld( reflect( - geometryViewDir, radianceNormal ) ) ) * RECIPROCAL_PI * occlusion;
    #endif`)
  .replace('SunLightShadow sunLightShadow;', '').replace('sunLightShadow = sunLightShadows[ i ];', '').replace('getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX )', 'sunShade()');
/** After all the daylight, and what a camera without infrared filter adds to that: the lamp beside a camera's lens. What it does not reach is hidden from the camera too. */
const LAMP = /* glsl */`
  if ( uBare.r > 0.0 ) {
    reflectedLight.directSpecular = bare( reflectedLight.directSpecular ); reflectedLight.indirectSpecular = bare( reflectedLight.indirectSpecular );
    #ifdef USE_CLEARCOAT
      clearcoatSpecularDirect = bare( clearcoatSpecularDirect ); clearcoatSpecularIndirect = bare( clearcoatSpecularIndirect );
    #endif
  }
  if ( uLamp.w > 0.0 ) {
    vec3 to = uLampAt - geometryPosition; float far = max( length( to ), 0.02 ); IncidentLight lamp; lamp.visible = true; lamp.direction = to / far;
    lamp.color = uLamp.rgb * pow( max( - dot( lamp.direction, uLampWay ), 0.0 ), uLamp.w ) / ( far * far ) * exp( - uBeta * far );
    PhysicalMaterial m = material; m.diffuseColor = own; m.diffuseContribution = own * ( 1.0 - metalnessFactor ); m.specularColorBlended = mix( material.specularColor, own, metalnessFactor );
    RE_Direct( lamp, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, m, reflectedLight );
  }`;
const MAPS = THREE.ShaderChunk.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );', ''); // the sky already gives this
if (!AMBIENT.includes('sunShade()') || !AMBIENT.includes('skyIrradiance( toWorld( geometryNormal ) )') || MAPS === THREE.ShaderChunk.lights_fragment_maps) console.warn('three.js lighting code changed: check scene/shading.js');

// Sun shadow, near and far part. three.js looks this up in a loop for every pixel; working out the position in the shadow
// map once per vertex gives the same result and takes a third of the time.
const SUN = 'defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0', SHADE_VERTEX_PARS = `#if ${SUN}\nuniform mat4 sunShadowMatrix[ 2 ]; varying vec4 vShadeNear; varying vec3 vShadeFar;\n#endif`;
const shadeVertex = (leaf) => `#if ${SUN}
  { vec3 away = normalize( transpose( mat3( viewMatrix ) ) * transformedNormal );${leaf ? ' if ( dot( away, uSun ) < 0.0 ) away = - away; // light shines through thin leaves' : ''}
    vShadeNear = vec4( ( sunShadowMatrix[ 0 ] * vec4( worldPosition.xyz + away * 0.014, 1.0 ) ).xyz, - mvPosition.z ); vShadeFar = ( sunShadowMatrix[ 1 ] * vec4( worldPosition.xyz + away * 0.03, 1.0 ) ).xyz; }
#endif`;
const SHADE = /* glsl */`#if ${SUN}
  uniform sampler2DShadow sunShadowMap[ 1 ]; uniform vec4 sunShadowCascade[ 2 ]; varying vec4 vShadeNear; varying vec3 vShadeFar;
  float sunShade() {
    float z = vShadeNear.w, far = 1.0; if ( z >= sunShadowCascade[ 1 ].y ) return 1.0;
    if ( z > sunShadowCascade[ 0 ].z ) far = mix( texture( sunShadowMap[ 0 ], vShadeFar - vec3( 0.0, 0.0, 0.0004 ) ), 1.0, smoothstep( sunShadowCascade[ 1 ].z, sunShadowCascade[ 1 ].y, z ) );
    if ( z >= sunShadowCascade[ 0 ].y ) return far;
    float q = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 1.5708, k = 1.05 / float( textureSize( sunShadowMap[ 0 ], 0 ).y ); vec2 o = vec2( cos( q ), sin( q ) ) * k, w = vec2( - o.y, o.x ) * 0.6; o.x *= 0.5; w.x *= 0.5; // the map holds two squares side by side
    vec3 p = vShadeNear.xyz - vec3( 0.0, 0.0, 0.0003 ); float near = ( texture( sunShadowMap[ 0 ], vec3( p.xy + o, p.z ) ) + texture( sunShadowMap[ 0 ], vec3( p.xy - o, p.z ) ) + texture( sunShadowMap[ 0 ], vec3( p.xy + w, p.z ) ) + texture( sunShadowMap[ 0 ], vec3( p.xy - w, p.z ) ) ) * 0.25;
    return mix( near, far, smoothstep( sunShadowCascade[ 0 ].z, sunShadowCascade[ 0 ].y, z ) );
  }
#endif`;

const edit = (source, list) => list.reduce((s, [at, code, how = 'after']) => {
  const tag = at.startsWith('#') || at.includes(' ') ? at : `#include <${at}>`; if (!s.includes(tag)) throw new Error(`No ${tag} in the shader`);
  return s.replace(tag, () => (how === 'after' ? `${tag}\n${code}` : how === 'before' ? `${code}\n${tag}` : code));
}, source);

/**
 * Give a material the farm's light and air. `vertex` and `fragment` are lists of [place, code, 'after' | 'before' | 'replace'].
 * `move` is vertex code that must also shape the shadow; use shadowOf() for that. Vertex code works in world metres
 * when the mesh sits at the origin.
 */
export function lit(material, { key = '', pars = '', move = [], vertex = [], fragPars = '', fragment = [], uniforms = {}, leaf = 0, air = true } = {}) {
  material.fog = false; const all = { ...U, ...uniforms };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, all);
    shader.vertexShader = edit(shader.vertexShader, [['common', `varying vec3 vRay; uniform vec3 uSun; ${LENS} ${WIND}\n${pars}`], ...move, ...vertex, ['project_vertex', 'gl_Position = seen( mvPosition );'],
['shadowmap_pars_vertex', SHADE_VERTEX_PARS, 'replace'], ['shadowmap_vertex', shadeVertex(leaf), 'replace'], ['fog_vertex', 'vRay = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;']]);
    shader.fragmentShader = edit(shader.fragmentShader, [['common', `${FRAG_PARS}\n${fragPars}`], ['shadowmap_pars_fragment', SHADE, 'replace'], ['lights_fragment_begin', AMBIENT, 'replace'], ['lights_fragment_maps', MAPS, 'replace'],
      ...(leaf ? [['lights_physical_pars_fragment', /* glsl */`
        void RE_Leaf( const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 c, const in PhysicalMaterial m, inout ReflectedLight r ) {
          RE_Direct_Physical( l, p, n, v, c, m, r );
          r.directDiffuse += saturate( - dot( n, l.direction ) ) * l.color * m.diffuseColor * through * ${(leaf * 0.3183).toFixed(4)};
        }
        #undef RE_Direct
        #define RE_Direct RE_Leaf`]] : []),
      ...fragment, ['lights_physical_fragment', `vec3 own = diffuseColor.rgb; // the colour of this place in the lamp's light
      if ( uGrey + uBare.r > 0.0 ) { // in infrared leaves are pale, and dark things less dark. Leaves turn pale only beyond the deepest red, so they add less red than other things do. Metals mirror the infrared in their surroundings instead
        float pale = ${leaf ? '0.38 + 0.6 * dot( diffuseColor.rgb, vec3( 0.3, 0.5, 0.2 ) )' : '0.9 * pow( max( diffuseColor.r, 0.0 ), 0.65 )'}; own = mix( own, vec3( pale ), uInfra ); vec3 c = diffuseColor.rgb * ( 1.0 - uGrey ), more = pale * ( uGrey + uBare * ( 1.0 - metalnessFactor ) * ${leaf ? 'vec3( 0.72, 1.27, 0.91 )' : 'vec3( 0.84, 0.97, 0.9 )'} ); diffuseColor.rgb = c + more;${leaf ? ' through = ( c * through + more ) / max( c + more, vec3( 1e-4 ) );' : ''} }`, 'before'],
      ['lights_fragment_end', LAMP],
      ['opaque_fragment', `gl_FragColor.rgb = min( gl_FragColor.rgb, vec3( uClip ) );${air ? `
        { float far = length( vRay ); vec3 d = vRay / far; d.y = max( d.y, 0.012 ); // what the air between here and the eye takes away, and adds
          gl_FragColor.rgb = mix( bare( texture2D( uHorizon, skyUV( normalize( d ) ) ).rgb ), gl_FragColor.rgb, exp( - uBeta * far ) ); }` : ''}`]]);
  };
  material.customProgramCacheKey = () => `lit|${key}|${leaf}|${air}`;
  material.userData.shape = { key, pars, move, uniforms, leaf }; return material;
}

/** Shadow material with the same movement as the visible one. */
export function shadowOf(material) {
  const { key, pars, move, uniforms } = material.userData.shape, m = new THREE.MeshDepthMaterial({ side: material.side });
  m.onBeforeCompile = (shader) => { Object.assign(shader.uniforms, U, uniforms); shader.vertexShader = edit(shader.vertexShader, [['common', `uniform vec3 uSun; ${WIND}\n${pars}`], ...move.filter(([at]) => at !== 'beginnormal_vertex')]); };
  m.customProgramCacheKey = () => `shadow|${key}`; return m;
}

/** Vertex code that gives a plant's place now and `ago` seconds earlier, for the blur in a camera's picture. `uCarry`: how fast the wind carries its gusts along, in m/s. */
export function swayOf(material) {
  const { pars, move, uniforms } = material.userData.shape, code = move.map(([, c]) => c).join('\n').replaceAll('uTime', '( uTime - ago )').replaceAll('windAt( iA.xz )', 'windAt( iA.xz + uDir * uCarry * ago )');
  return { uniforms: { ...U, ...uniforms }, code: `${LENS} ${WIND}\n${pars} uniform float uCarry; vec3 plantAt( float ago ) { vec3 transformed = position; ${code} return transformed; }` };
}
/** Speed of the fastest leaf tips in this wind at the top of a crop, in m/s: the same numbers as in plantShape(). */
export const leafSpeed = (wind) => 12 * Math.min(wind * 0.0045, 0.035);

const box = (b) => `vec4( ${[b.x0, b.x1, b.z0, b.z1].map((q) => q.toFixed(2)).join(', ')} )`;
const WIND = /* glsl */`
  uniform sampler2D uGust; uniform vec2 uDir, uHome; uniform float uTime; uniform vec4 uOwn, uPush[ ${PUSHERS} ]; uniform int uPushN;
  float lee = 0.6; // how much of the wind right behind the maize is missing
  /** Share of the wind left at a plant by maize standing upwind of it. */
  float past( vec2 at, vec4 b ) {
    vec2 k = - uDir + 1e-4, a = ( b.xz - at ) / k, c = ( b.yw - at ) / k, lo = min( a, c ), hi = max( a, c ); float near = max( lo.x, lo.y ), hit = smoothstep( -3.0, 3.0, min( hi.x, hi.y ) - near ) * step( 0.0, near );
    return 1.0 - lee * hit * exp( - near / ${(15 * MAIZE[0].h).toFixed(1)} );
  }
  vec2 windAt( vec2 at ) { return texture2D( uGust, vec2( 0.5 - dot( at - uHome, uDir ) / ${SPAN.toFixed(1)}, 0.5 ) ).xy * past( at, ${box(MAIZE[0])} ) * past( at, ${box(MAIZE[1])} ); }
  vec2 gustVector( vec2 g ) { return uDir * g.x + vec2( - uDir.y, uDir.x ) * g.y; }`;

/**
 * Plants, one instance each: iA = x, y, z, turn; iB = size, tint, seed, height; iC = eaten, trodden flat, and which way.
 * Geometry gives leaf = (order from bottom 0 to top 1, distance along the leaf, flutter, phase) and root = where the leaf joins.
 * `give`: bend per (m/s)^2. Drag grows with speed squared; plants streamline, so the bend levels off. `own`: the crop of your
 * own field, whose height and give can change.
 */
export function plantShape({ height, give, eaten = false, push = false, flutter = 1, own = false }) {
  return {
    pars: /* glsl */`
      attribute vec4 iA; attribute vec4 iB; attribute vec4 leaf; attribute vec3 root; ${eaten ? 'attribute vec4 iC;' : ''} varying vec4 vPlant; varying vec4 vLeaf;
      mat3 plantTurn;
      vec3 turnTo( vec3 v, vec2 way, float a ) { vec3 k = vec3( way.y, 0.0, - way.x ); return v * cos( a ) + cross( k, v ) * sin( a ) + k * dot( k, v ) * ( 1.0 - cos( a ) ); }${push ? /* glsl */`
      /** Which way passing legs and bodies tip this plant over, and how far. */
      vec3 tipped() { vec2 way = vec2( 0.0 ); for ( int i = 0; i < uPushN; i ++ ) { vec4 b = uPush[ i ]; vec2 d = iA.xz - b.xy; float l = length( d ); way += d / max( l, 0.05 ) * ( 1.0 - smoothstep( b.z * 0.4, b.z + 0.12, l ) ) * b.w; } float k = length( way ); return vec3( way / max( k, 0.001 ), min( k, 1.0 ) * 0.95 * ( 1.0 - iC.y ) ); }` : ''}`,
    normal: ['beginnormal_vertex', /* glsl */`
      { float c = cos( iA.w ), s = sin( iA.w ); plantTurn = mat3( c, 0.0, - s, 0.0, 1.0, 0.0, s, 0.0, c ); objectNormal = plantTurn * objectNormal; ${eaten ? 'if ( iC.y > 0.001 ) objectNormal = turnTo( objectNormal, iC.zw, iC.y * 1.35 );' : ''}${push ? ' vec3 tp = tipped(); if ( tp.z > 0.01 ) objectNormal = turnTo( objectNormal, tp.xy, tp.z );' : ''} }`],
    move: ['begin_vertex', /* glsl */`
      {
        float c = cos( iA.w ), s = sin( iA.w ); mat3 rot = mat3( c, 0.0, - s, 0.0, 1.0, 0.0, s, 0.0, c ); vec3 p = transformed; float full = ${own ? 'uOwn.x; lee = uOwn.w' : height.toFixed(3)};
        ${eaten ? /* glsl */`
          float from = min( 0.85 / full, 1.0 ), gone = clamp( ( iC.x * 1.3 - abs( from - leaf.x ) / max( from, 1.0 - from ) ) / 0.3, 0.0, 1.0 ); // eaten from the top, or from where a mouth reaches a tall plant
          if ( gone > 0.0 ) { float cut = 1.0 - gone + ( gone < 1.0 ? 0.13 * sin( leaf.w * 9.0 + position.x * 90.0 + position.z * 70.0 ) * step( 0.05, gone ) : 0.0 ); if ( leaf.y > cut ) p = root + ( p - root ) * max( cut, 0.0 ) / max( leaf.y, 0.001 ); }` : ''}
        p = rot * p * iB.x;
        vec2 g = windAt( iA.xz )${own ? ' * uOwn.z' : ''}, q = gustVector( g ) * length( g ) * ${own ? 'uOwn.y' : give.toFixed(5)}; q /= 1.0 + length( q ) * 1.6;
        float up = clamp( p.y / full, 0.0, 1.25 ), beat = length( g ), ph = iB.z * 40.0 + leaf.w * 6.28;
        vec3 shift = vec3( q.x, - dot( q, q ) * 0.5, q.y ) * up * up * full;
        shift += vec3( 0.35, 1.0, 0.35 ) * sin( uTime * ( 7.0 + 5.0 * fract( leaf.w * 7.3 ) ) + ph ) * min( beat * 0.0045, 0.035 ) * leaf.z * ${flutter.toFixed(2)};
        ${eaten ? /* glsl */`if ( iC.y > 0.001 ) { p = turnTo( p, iC.zw, iC.y * 1.35 ); shift *= 1.0 - 0.8 * iC.y; p.y = max( p.y, 0.012 + 0.03 * leaf.x ); }` : ''}
        ${push ? 'vec3 tp = tipped(); if ( tp.z > 0.01 ) p = turnTo( p, tp.xy, tp.z );' : ''}
        p += shift; vec3 w = vec3( iA.x, iA.y, iA.z ) + p;
        vPlant = iB; vLeaf = leaf; transformed = w;
      }`],
  };
}
