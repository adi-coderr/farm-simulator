// Sky dome, sunlight and exposure, all driven by the computed irradiance.
import * as THREE from 'three';

const lerp = (a, b, t) => a.clone().lerp(b, Math.min(1, Math.max(0, t)));
const rgb = (hex) => { const n = parseInt(hex, 16); return new THREE.Vector3(n >> 16, (n >> 8) & 255, n & 255).divideScalar(255); };
const C = { dayZ: rgb('3b78bd'), dayH: rgb('c6dcea'), duskZ: rgb('55608f'), duskH: rgb('f0ad72'), nightZ: rgb('080d1a'), nightH: rgb('182133'),
  greyZ: rgb('8b949c'), greyH: rgb('bcc3c7'), fog: rgb('cdd2d4') };

export function buildSky(scene, renderer) {
  const u = { uSun: { value: new THREE.Vector3() }, uZ: { value: new THREE.Vector3() }, uH: { value: new THREE.Vector3() }, uFog: { value: new THREE.Vector3() },
    uTau: { value: 0 }, uCloud: { value: 0 }, uDark: { value: 0 }, uDay: { value: 1 }, uDrift: { value: new THREE.Vector2() }, uBeam: { value: 1 }, uLinear: { value: 0 } };
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: u,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position,1.); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
      varying vec3 d; uniform vec3 uSun,uZ,uH,uFog; uniform float uTau,uCloud,uDark,uDay,uBeam,uLinear; uniform vec2 uDrift;
      float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+17.; a*=.5; } return s; }
      void main(){
        vec3 v = normalize(d); float el = max(v.y, 0.), mu = max(dot(v,uSun), 0.);
        vec3 c = mix(uH, uZ, pow(el, .55));
        c += uBeam * vec3(1.,.86,.62) * (pow(mu, 9.)*.16 + pow(mu, 90.)*.3);
        c += uBeam * vec3(1.,.95,.85) * smoothstep(.99985, .99993, mu) * 3.;
        if (v.y > .012 && uCloud > .01) {
          vec2 p = v.xz/(v.y+.09)*1.15 + uDrift; float n = fbm(p), lit = fbm(p + normalize(uSun.xz+.001)*.14);
          float edge = mix(.74, .12, pow(uCloud, .8)), cover = smoothstep(edge, edge+.2, n) * smoothstep(.012, .12, v.y);
          vec3 bright = mix(vec3(.99,.98,.96), uH, .25) * uDay, shade = mix(vec3(.66,.70,.76), vec3(.44,.48,.52), uDark) * uDay;
          float k = clamp(.55 + (n-lit)*3.2 - uCloud*.42 - uDark*.3, 0., 1.);
          c = mix(c, mix(shade, bright, k) + uBeam*pow(mu,20.)*.2, cover * .94);
        }
        c = mix(uFog, c, exp(-uTau / max(el, .015)));       // looking up through the fog layer
        c = clamp(c, 0., 1.2); if (uLinear > .5) c = pow(c, vec3(2.2)) * 1.4;
        gl_FragColor = vec4(c, 1.);
      }` });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat); dome.frustumCulled = false; dome.renderOrder = -1; scene.add(dome);
  scene.fog = new THREE.FogExp2(0xffffff, 0.0002);

  const sun = new THREE.DirectionalLight('#fff', 1), amb = new THREE.HemisphereLight('#fff', '#7a6a50', 1);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 60 }); scene.add(sun, sun.target, amb);

  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(); let env = null, last = -1e9, drift = new THREE.Vector2();
  const envDome = new THREE.Mesh(dome.geometry, mat); envScene.add(envDome);

  return {
    sun, dome,
    update(world, dt, time, focus) {
      const { sun: s, light, now: n } = world, el = s.elevation, d = s.dir;
      const day = THREE.MathUtils.smoothstep(el, -9, 9), dusk = Math.exp(-(((el - 1) / 7) ** 2)) * (1 - n.cloud * 0.9);
      let z = lerp(lerp(C.nightZ, C.dayZ, day), C.duskZ, dusk * 0.8), h = lerp(lerp(C.nightH, C.dayH, day), C.duskH, dusk * 0.85);
      const over = n.cloud ** 2.5, dim = (0.12 + 0.88 * day) * (1 - 0.3 * Math.min(1, n.rain / 60) * n.cloud);
      z = lerp(z, C.greyZ.clone().multiplyScalar(dim), over); h = lerp(h, C.greyH.clone().multiplyScalar(dim), over);
      const tau = world.fogBeta * 150 * Math.min(1, Math.max(0, Math.log(1000 / n.visibility) / 1.5));
      const fogC = C.fog.clone().multiplyScalar((0.1 + 0.9 * day) * (1 - 0.12 * Math.min(1, tau / 20)));
      const haze = lerp(h, lerp(fogC, h, dusk * 0.5), Math.min(1, tau * 2));
      u.uSun.value.set(d.x, d.y, d.z); u.uZ.value.copy(z); u.uH.value.copy(h); u.uFog.value.copy(haze); u.uTau.value = tau;
      u.uCloud.value = n.cloud; u.uDark.value = Math.min(1, n.rain / 30); u.uDay.value = dim; u.uBeam.value = Math.min(1, light.dni / 500);
      const w = world.wind; drift.x -= w.dir.x * w.U10 * dt * 0.0011; drift.y -= w.dir.z * w.U10 * dt * 0.0011; u.uDrift.value.copy(drift);
      scene.fog.color.setRGB(haze.x, haze.y, haze.z, THREE.SRGBColorSpace); scene.fog.density = world.beta;

      const low = Math.exp(-Math.max(0, el) / 9);
      sun.color.setRGB(1, 0.96 - 0.34 * low, 0.9 - 0.62 * low); sun.intensity = light.dni / 260;
      sun.position.set(focus.x + d.x * 25, focus.y + d.y * 25, focus.z + d.z * 25); sun.target.position.copy(focus); sun.castShadow = light.dni > 4;
      amb.color.setRGB(0.55 + z.x * 0.5, 0.55 + z.y * 0.5, 0.55 + z.z * 0.5); amb.intensity = light.dhi / 90 + light.ghi / 520 + 0.2; // sky, light bounced off the land, night glow
      // The eye adapts, but not completely: dull weather still looks duller
      const adapt = light.ghi + 25; renderer.toneMappingExposure = 0.62 * Math.pow(900 / adapt, 0.62);

      if (time - last > 2.5) { // refresh reflections
        last = time; u.uLinear.value = 1; const next = pmrem.fromScene(envScene, 0, 0.1, 10); u.uLinear.value = 0;
        env?.dispose(); env = next; this.env = env.texture; this.envLevel = Math.max(0.03, light.ghi / 1100);
      }
    },
  };
}
