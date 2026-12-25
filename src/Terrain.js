import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Procedural value-noise heightfield.
// The SAME height function feeds both the visual mesh and the foot/body
// ground queries, so contacts always match what you see (no raycasting needed).
// ---------------------------------------------------------------------------

function hash2(ix, iz, seed) {
  let h = ix * 374761393 + iz * 668265263 + seed * 144265 + 0x9e3779b9;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967295; // 0..1
}

function smooth(t) { return t * t * (3 - 2 * t); }

function valueNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  const ux = smooth(fx), uz = smooth(fz);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(a, b, ux),
    THREE.MathUtils.lerp(c, d, ux),
    uz
  );
}

// Shared by the ground and the rocks: procedural basalt detail in world space.
const NOISE_GLSL = /* glsl */`
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y);
  }
  float ridge(vec2 p){ return 1.0 - abs(vn(p) * 2.0 - 1.0); }
  float detail(vec2 p){
    mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
    float h = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { h += a * mix(vn(p), ridge(p), 0.55); p = R * p * 2.13 + 7.7; a *= 0.5; }
    return h;
  }
  float lineAA(float x, float w){ float d = abs(fract(x - 0.5) - 0.5) / max(fwidth(x), 1e-5); return 1.0 - smoothstep(w, w + 1.0, d); }
`;

export class Terrain {
  constructor(scene, { size = 80, seg = 200, seed = 1 } = {}) {
    this.scene = scene;
    this.size = size;
    this.seg = seg;
    this.seed = seed;
    this.mesh = null;
    // Driven by the main loop: the robot's scan pulse and foot contacts.
    this.uniforms = {
      uTime: { value: 0 },
      uRobot: { value: new THREE.Vector3() },
      uFeet: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 9)) }, // x, y, z, seconds since touchdown
    };
    this.material = this._groundMaterial();
    this.rocks = new THREE.Group();
    scene.add(this.rocks);
    this.build();
  }

  // World-space terrain height at (x, z).
  height(x, z) {
    const s = this.seed;
    let h = 0;
    h += valueNoise(x * 0.045, z * 0.045, s) * 4.5;      // broad hills
    h += valueNoise(x * 0.12, z * 0.12, s + 7) * 1.6;    // medium bumps
    h += valueNoise(x * 0.32, z * 0.32, s + 23) * 0.45;  // fine detail
    // central arena kept gentler so the robot has room to roam
    const r = Math.sqrt(x * x + z * z);
    const flatten = THREE.MathUtils.clamp(1 - Math.exp(-(r * r) / 90), 0.25, 1);
    return (h - 3.2) * flatten;
  }

  // Surface normal via finite differences.
  normal(x, z, target = new THREE.Vector3()) {
    const e = 0.4;
    const hl = this.height(x - e, z), hr = this.height(x + e, z);
    const hd = this.height(x, z - e), hu = this.height(x, z + e);
    target.set(hl - hr, 2 * e, hd - hu).normalize();
    return target;
  }

  _groundMaterial() {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.55 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vW;
          uniform float uTime; uniform vec3 uRobot; uniform vec4 uFeet[6];
          ${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float camD = distance(cameraPosition, vW);
          float dh = detail(vW.xz * 0.85);
          float macro = vn(vW.xz * 0.16 + 3.0);
          float dust = smoothstep(0.42, 0.68, macro + (dh - 0.5) * 0.5);
          vec3 rock = mix(vec3(0.010, 0.013, 0.017), vec3(0.052, 0.061, 0.071), smoothstep(0.3, 0.75, dh));
          rock = mix(rock, vec3(0.074, 0.077, 0.080) * (0.55 + 0.7 * dh), dust * 0.55);
          diffuseColor.rgb = rock;`)
        .replace('#include <roughnessmap_fragment>', `
          float roughnessFactor = mix(mix(0.56, 0.78, smoothstep(0.3, 0.6, dh)), 0.95, dust);`)
        .replace('#include <normal_fragment_maps>', `
          {
            float e = 0.012 + camD * 0.0012;
            float k = 0.62 * exp(-camD * 0.022);
            vec3 g = vec3(detail((vW.xz + vec2(e, 0.0)) * 0.85) - dh, 0.0, detail((vW.xz + vec2(0.0, e)) * 0.85) - dh) / e;
            vec3 wn = inverseTransformDirection(normal, viewMatrix);
            normal = normalize((viewMatrix * vec4(normalize(wn - g * k), 0.0)).xyz);
          }`)
        .replace('#include <emissivemap_fragment>', `
          {
            // What the robot's LiDAR has mapped: contours near it, a sweeping pulse beyond.
            float d = distance(vW.xz, uRobot.xz);
            vec3 cyan = vec3(0.10, 0.72, 1.0);
            float pr = mod(uTime * 7.0, 34.0);
            float behind = pr - d;
            float pulse = exp(-abs(behind) * 5.0) + 0.42 * smoothstep(0.0, 0.3, behind) * exp(-max(behind, 0.0) * 0.55);
            pulse *= smoothstep(34.0, 16.0, pr) * smoothstep(0.8, 2.2, d);
            float near = smoothstep(9.5, 2.5, d);
            float far = exp(-camD * 0.035);
            float minor = lineAA(vW.y / 0.12, 0.5), major = lineAA(vW.y / 0.6, 0.7);
            float contour = (minor * 0.34 + major * 0.8) * far;
            vec2 q = vW.xz;
            float grid = max(lineAA(q.x, 0.1), lineAA(q.y, 0.1)) * far;
            vec2 c = abs(fract(q) - 0.5);
            float cross = step(0.41, min(c.x, c.y)) * grid;
            totalEmissiveRadiance += cyan * (contour * (0.34 * near + 0.75 * pulse) + grid * 0.28 * pulse + cross * near * 0.55 + pulse * 0.035);

            // Ripples where a foot has just touched down.
            for (int i = 0; i < 6; i++) {
              float fd = distance(vW, uFeet[i].xyz), age = uFeet[i].w;
              float wave = exp(-abs(fd - age * 1.5) * 26.0) * exp(-age * 3.2) * step(age, 2.0);
              float hold = exp(-abs(fd - 0.15) * 60.0) * step(age, 100.0) * 0.55;
              totalEmissiveRadiance += cyan * (wave * 2.2 + hold);
            }
          }`);
    };
    return mat;
  }

  build() {
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.scene.remove(this.mesh);
    }
    const geo = new THREE.PlaneGeometry(this.size, this.size, this.seg, this.seg);
    geo.rotateX(-Math.PI / 2); // lie flat on XZ
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = this.height(x, z);
      pos.setY(i, y);
    }
    geo.computeVertexNormals();
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.scene.add(this.mesh);

    this.scatterRocks();
  }

  scatterRocks() {
    for (const m of this.rocks.children) m.geometry.dispose();
    this.rocks.clear();
    this.rockMaterial ||= this._rockMaterial();
    const n = Math.round(26 * (this.size / 90) ** 2);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const a = hash2(i, 99, this.seed) * Math.PI * 2;
      const rad = 8 + hash2(i, 5, this.seed) * (this.size * 0.42);
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      const sc = 0.4 + hash2(i, 17, this.seed) * 1.6;
      // Fractured boulder: a sphere cut by random planes, then roughened.
      let geo = mergeVertices(new THREE.IcosahedronGeometry(1, 9).deleteAttribute('normal').deleteAttribute('uv'), 1e-3);
      const cuts = [];
      for (let c = 0; c < 13; c++) {
        const y = hash2(i * 31 + c, 3, this.seed) * 2 - 1, t = hash2(i * 31 + c, 8, this.seed) * Math.PI * 2, r = Math.sqrt(1 - y * y);
        cuts.push([new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r), 0.56 + hash2(i * 31 + c, 11, this.seed) * 0.3]);
      }
      const sx = 0.8 + hash2(i, 21, this.seed) * 0.5, sy = 0.55 + hash2(i, 22, this.seed) * 0.5;
      const p = geo.attributes.position;
      for (let j = 0; j < p.count; j++) {
        v.fromBufferAttribute(p, j);
        for (const [cn, d] of cuts) { const o = v.dot(cn) - d; if (o > 0) v.addScaledVector(cn, -o); }
        const k = 1 + (valueNoise(v.x * 5 + i, v.y * 5 + v.z * 4, this.seed) - 0.5) * 0.09;
        p.setXYZ(j, v.x * k * sx * sc, v.y * k * sy * sc, v.z * k * sc);
      }
      geo = toCreasedNormals(geo, 0.42); // crisp fracture edges
      const m = new THREE.Mesh(geo, this.rockMaterial);
      m.position.set(x, this.height(x, z) + sc * 0.2, z);
      m.rotation.y = a;
      m.castShadow = true; m.receiveShadow = true;
      this.rocks.add(m);
    }
  }

  _rockMaterial() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.6 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float rd = detail(vW.xz * 2.3 + vW.y * vec2(1.7, 2.1));
          diffuseColor.rgb *= 0.35 + 1.1 * rd;`)
        .replace('#include <normal_fragment_maps>', `
          vec3 rn = normal - 0.10 * (dFdx(rd) * normalize(dFdx(vViewPosition)) / max(length(dFdx(vViewPosition)), 1e-4)
                                            + dFdy(rd) * normalize(dFdy(vViewPosition)) / max(length(dFdy(vViewPosition)), 1e-4)) * -1.0;
          normal = dot(rn, rn) > 1e-6 ? normalize(rn) : normal;`);
    };
    return mat;
  }

  regenerate() {
    this.seed = Math.floor(Math.random() * 100000);
    this.build();
  }
}
