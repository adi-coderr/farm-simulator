// Patches shared by every material: Beer-Lambert fog and wind-blown plants.
import * as THREE from 'three';

// three.js "exp2" fog falls off as exp(-(bd)^2); real fog and rain follow exp(-bd).
THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, 1.0 - exp( - fogDensity * vFogDepth ) );
#endif`;

const N = 256, SPAN = 120; // seconds of gust history and future held in the texture
const data = new Float32Array(N * 4);
const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.FloatType);
tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
const uniforms = { uGust: { value: tex }, uDir: { value: new THREE.Vector2(0, 1) }, uSpeed: { value: 1 }, uTime: { value: 0 } };

/** Frozen turbulence: a gust at the post now reaches a plant s metres downwind s / U seconds later. */
export function updateWind(wind, time) {
  const top = wind.mean(wind.h);
  for (let i = 0; i < N; i++) {
    const g = wind.gust((i / (N - 1) - 0.5) * SPAN);
    data[i * 4] = top + g.u * 0.8; data[i * 4 + 1] = g.v * 0.8;
  }
  tex.needsUpdate = true;
  uniforms.uDir.value.set(wind.dir.x, wind.dir.z);
  uniforms.uSpeed.value = Math.max(wind.mean(1.4), 0.4);
  uniforms.uTime.value = time;
}

/** Bends instanced plants by drag (speed squared), up to a limit, with leaf flutter. `give` = bend per (m/s)^2. */
export function swayInWind(material, height, give) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uGust; uniform vec2 uDir; uniform float uSpeed; uniform float uTime;`)
      .replace('#include <project_vertex>', THREE.ShaderChunk.project_vertex.replace('mvPosition = modelViewMatrix * mvPosition;', `
        #ifdef USE_INSTANCING
        {
          vec2 at = instanceMatrix[3].xz;
          vec2 g = texture2D( uGust, vec2( 0.5 - dot( at, uDir ) / uSpeed / ${SPAN.toFixed(1)}, 0.5 ) ).xy;
          float up = clamp( transformed.y / ${height.toFixed(2)}, 0.0, 1.2 );
          vec2 q = ( uDir * g.x + vec2( -uDir.y, uDir.x ) * g.y ) * length( g );
          vec2 bend = q * ${give.toFixed(5)}; bend /= 1.0 + length( bend ) * 1.6;
          float phase = dot( at, vec2( 12.9, 78.2 ) ) + transformed.x * 9.0 + transformed.z * 7.0;
          float flutter = sin( uTime * 13.0 + phase ) * min( length( g ) * 0.0035, 0.03 );
          mvPosition.xz += bend * up * up * ${height.toFixed(2)};
          mvPosition.y -= dot( bend, bend ) * 0.5 * up * up * ${height.toFixed(2)};
          mvPosition.xyz += vec3( 0.4, 1.0, 0.4 ) * flutter * up;
        }
        #endif
        mvPosition = modelViewMatrix * mvPosition;`));
  };
  return material;
}
