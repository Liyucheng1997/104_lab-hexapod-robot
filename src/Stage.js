import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// ---------------------------------------------------------------------------
// Everything around the robot: studio reflections, key/rim lights, night sky,
// headlights, dust, and the post chain (AO -> bloom -> tone map -> grade).
// ---------------------------------------------------------------------------

const HORIZON = new THREE.Color(0x0e2230);
const SUN = new THREE.Vector3(7, 10, 6.5).normalize();
const SHADOW_HALF = 11, SHADOW_MAP = 4096;

// Softboxes on a dark sweep: metal is only as good as what it reflects.
function studioEnvironment(renderer) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 p; void main(){
      vec3 c = mix(vec3(0.10, 0.17, 0.24), vec3(0.045, 0.07, 0.12), smoothstep(0.0, 0.7, p.y));
      c = mix(c, vec3(0.018, 0.022, 0.028), smoothstep(0.02, -0.25, p.y));
      gl_FragColor = vec4(c * 2.2, 1.0); }`,
  })));
  const card = (w, h, x, y, z, color, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  card(11, 5, 3, 13, 3, 0xf1f7ff, 6);        // overhead softbox
  card(3, 14, 15, 6, 8, 0xffffff, 6);        // key strip
  card(2, 16, -15, 5, 4, 0x4fdcff, 7);       // cyan strip
  card(14, 1.6, -4, 5, -16, 0x59c8ff, 8);    // back light bar
  card(3, 6, 13, 3, -11, 0xff9a4a, 6);       // warm kicker
  card(16, 0.8, 0, 2.2, 17, 0xdff2ff, 4);    // low front line
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.012).texture;
  pm.dispose();
  return t;
}

function sky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uHorizon: { value: HORIZON }, uSun: { value: SUN } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec3 vD; uniform vec3 uHorizon, uSun;
      float h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h(i), h(i+vec3(1,0,0)), f.x), mix(h(i+vec3(0,1,0)), h(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i+vec3(0,0,1)), h(i+vec3(1,0,1)), f.x), mix(h(i+vec3(0,1,1)), h(i+vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * n(p); p = p * 2.07 + 3.1; a *= 0.5; } return s; }
      float stars(vec3 d, float k, float cut){
        vec3 p = d * k, c = floor(p), f = fract(p) - 0.5; float r = h(c);
        return step(cut, r) * smoothstep(0.32, 0.0, length(f)) * (0.35 + 0.65 * h(c + 9.0));
      }
      void main(){
        vec3 d = normalize(vD);
        float y = max(d.y, 0.0);
        vec3 col = mix(uHorizon, vec3(0.0035, 0.0065, 0.014), pow(smoothstep(0.0, 0.62, y), 0.55));
        // galactic dust band
        float b = exp(-pow(dot(d, normalize(vec3(0.35, 0.72, -0.6))) * 2.7, 2.0));
        float neb = fbm(d * 3.2 + 4.0);
        float up = smoothstep(0.04, 0.32, y);
        col += b * up * (vec3(0.020, 0.055, 0.085) * smoothstep(0.35, 0.8, neb) + vec3(0.050, 0.020, 0.045) * smoothstep(0.52, 0.85, fbm(d * 5.0)));
        float st = stars(d, 130.0, 0.9965) + stars(d, 230.0, 0.996) * 0.55 * (0.5 + 1.5 * b);
        // ringed gas giant over the ridge line
        vec3 P = normalize(vec3(-0.40, 0.138, -0.90));
        vec3 X = normalize(cross(P, vec3(0,1,0))), Y = cross(X, P);
        vec2 q = vec2(dot(d, X), dot(d, Y)) / 0.078;
        float front = step(0.0, dot(d, P)), r = length(q), aa = fwidth(r) + 1e-4;
        float disc = front * (1.0 - smoothstep(1.0 - aa, 1.0 + aa, r));
        float ca = cos(0.42), sa = sin(0.42);
        vec2 t = vec2(ca * q.x + sa * q.y, -sa * q.x + ca * q.y);
        vec3 pl = vec3(0.0);
        vec3 lit = normalize(vec3(0.62, 0.62, 0.42));
        if (r < 1.0 + aa) {
          vec3 N = vec3(q, sqrt(max(1.0 - r * r, 0.0)));
          float band = fbm(vec3(t.y * 5.5 + 0.35 * fbm(vec3(t * 3.0, 1.0)), t.x * 0.55, 2.0));
          vec3 alb = mix(vec3(0.10, 0.21, 0.30), vec3(0.62, 0.72, 0.78), smoothstep(0.25, 0.75, band));
          pl = alb * smoothstep(-0.06, 0.9, dot(N, lit)) * 0.62;
          pl += vec3(0.12, 0.42, 0.62) * pow(clamp(1.0 - N.z, 0.0, 1.0), 3.0) * smoothstep(-0.2, 0.7, dot(N, lit));
        }
        col = mix(col + st * up * vec3(0.8, 0.92, 1.0), pl + uHorizon * 0.35, disc);
        col += front * step(1.0, r) * vec3(0.05, 0.20, 0.30) * exp(-(r - 1.0) * 6.0) * 0.55;
        float rr = length(vec2(t.x, t.y / 0.17));
        float ringA = smoothstep(1.32, 1.38, rr) * smoothstep(2.25, 2.12, rr) * (0.35 + 0.65 * n(vec3(rr * 24.0, 0.0, 0.0))) * (1.0 - 0.85 * smoothstep(0.03, 0.0, abs(rr - 1.82)));
        ringA *= front * (t.y < 0.0 ? 1.0 : 1.0 - disc);
        col = mix(col, vec3(0.42, 0.54, 0.62) * 0.62, ringA * 0.62);
        col = mix(uHorizon, col, smoothstep(0.0, 0.16, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

function dust() {
  const N = 420, R = 9, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos.set([Math.random() * 2 * R, Math.random() * 5, Math.random() * 2 * R], i * 3); seed[i] = Math.random(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uPx: { value: 1 } },
    vertexShader: `attribute float seed; uniform float uT, uPx; uniform vec3 uC; varying float vA;
      void main(){
        vec3 p = position + vec3(uT * 0.22, uT * 0.05 * (seed - 0.3), sin(uT * 0.3 + seed * 40.0) * 0.4);
        p.xz = uC.xz + mod(p.xz - uC.xz, ${(2 * R).toFixed(1)}) - ${R.toFixed(1)};
        p.y = uC.y - 1.6 + mod(p.y, 5.0);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vA = (0.25 + 0.75 * seed) * smoothstep(${R.toFixed(1)}, 4.0, distance(p.xz, uC.xz)) * (0.6 + 0.4 * sin(uT * 1.3 + seed * 90.0)) * smoothstep(0.6, 2.0, -mv.z);
        gl_PointSize = uPx * (7.0 + 9.0 * seed) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.45, 0.82, 1.0), smoothstep(0.5, 0.0, d) * vA * 0.5); }',
  }));
  m.frustumCulled = false;
  return m;
}

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uT;
    float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c, c);
      vec2 o = c * r2 * 0.006;
      vec3 col = vec3(texture2D(tDiffuse, vUv + o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - o).b);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
      col *= 1.0 - smoothstep(0.12, 0.62, r2) * 0.55;
      col += (h(gl_FragCoord.xy + fract(uT) * 61.0) - 0.5) * 0.014;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export function createStage({ renderer, scene, camera }) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene.environment = studioEnvironment(renderer);
  scene.fog = new THREE.FogExp2(HORIZON, 0.021);
  const dome = sky();
  scene.add(dome);

  // Cool key from the front right, cyan + amber rims from behind.
  scene.add(new THREE.HemisphereLight(0x7fb4dc, 0x10161c, 0.35));
  const key = new THREE.DirectionalLight(0xeaf3ff, 2.35);
  key.castShadow = true;
  key.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(key.shadow.camera, { left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 60 });
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.012;
  const rimC = new THREE.DirectionalLight(0x45d4ff, 1.3), rimW = new THREE.DirectionalLight(0xff9348, 1.2);
  scene.add(key, key.target, rimC, rimC.target, rimW, rimW.target);

  const motes = dust();
  scene.add(motes);

  // ---- post ----
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 }));
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, size.x, size.y);
  ao.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.4, thickness: 0.6, scale: 1.25, samples: 12, distanceFallOff: 1 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
  composer.addPass(ao);
  const bloom = new UnrealBloomPass(size.clone(), 0.28, 0.5, 1.35);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  // ---- adaptive quality: shed cost on slower GPUs ----
  let slow = 0, warm = 0, level = 0;
  function adapt(dt) {
    if ((warm += dt) < 3 || document.hidden) return;
    slow = dt > 0.028 ? slow + dt : Math.max(0, slow - dt * 2);
    if (slow < 1.5 || level > 2) return;
    slow = 0; warm = 0; level++;
    if (level === 1) ao.enabled = false;
    if (level === 2) setRatio(Math.min(renderer.getPixelRatio(), 1));
    if (level === 3) setRatio(0.75);
  }
  function setRatio(r) { renderer.setPixelRatio(r); composer.setPixelRatio(r); }

  // Snap the shadow camera to whole texels so shadows don't crawl while walking.
  const basis = new THREE.Matrix4().lookAt(SUN, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  const inv = basis.clone().invert(), snapped = new THREE.Vector3();
  const texel = (SHADOW_HALF * 2) / SHADOW_MAP;

  return {
    composer, ao, bloom,
    get quality() { return level; },

    attachHeadlights(head) {
      const spot = new THREE.SpotLight(0xbfefff, 60, 16, 0.42, 0.75, 1.7);
      spot.position.set(0, -0.12, 0.85);
      spot.target.position.set(0, -1.5, 5);
      head.add(spot, spot.target);
      // Visible beams.
      const L = 3.4, g = new THREE.CylinderGeometry(0.03, 0.85, L, 40, 1, true).translate(0, -L / 2, 0);
      const beam = new THREE.Mesh(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        vertexShader: `varying float vL; varying vec3 vN, vP; void main(){ vL = -position.y / ${L.toFixed(1)}; vN = normalMatrix * normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vP = mv.xyz; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: 'varying float vL; varying vec3 vN, vP; void main(){ float f = abs(dot(normalize(vN), normalize(vP))); float a = pow(clamp(1.0 - vL, 0.0, 1.0), 2.2) * pow(clamp(f, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.04, vL); gl_FragColor = vec4(vec3(0.42, 0.85, 1.0), a * 0.085); }',
      }));
      beam.position.set(0, -0.17, 0.83);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -0.32, 1).normalize());
      head.add(beam);
    },

    update(t, dt, focus) {
      snapped.copy(focus).applyMatrix4(inv);
      snapped.x = Math.round(snapped.x / texel) * texel;
      snapped.y = Math.round(snapped.y / texel) * texel;
      snapped.applyMatrix4(basis);
      key.target.position.copy(snapped);
      key.position.copy(snapped).addScaledVector(SUN, 28);
      rimC.target.position.copy(focus); rimC.position.set(focus.x - 9, focus.y + 5, focus.z - 7);
      rimW.target.position.copy(focus); rimW.position.set(focus.x + 7, focus.y + 2.5, focus.z - 9);
      dome.position.copy(camera.position);
      motes.material.uniforms.uT.value = t;
      motes.material.uniforms.uC.value.copy(focus);
      motes.material.uniforms.uPx.value = renderer.getPixelRatio() * window.innerHeight / 900;
      grade.uniforms.uT.value = t;
      adapt(dt);
    },

    render() { composer.render(); },

    resize(w, h) {
      renderer.setSize(w, h);
      composer.setSize(w, h);
    },
  };
}
