import * as THREE from 'three';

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

export class Terrain {
  constructor(scene, { size = 80, seg = 200, seed = 1 } = {}) {
    this.scene = scene;
    this.size = size;
    this.seg = seg;
    this.seed = seed;
    this.mesh = null;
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

  build() {
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.scene.remove(this.mesh);
    }
    const geo = new THREE.PlaneGeometry(this.size, this.size, this.seg, this.seg);
    geo.rotateX(-Math.PI / 2); // lie flat on XZ
    const pos = geo.attributes.position;
    const colorBase = new THREE.Color(0x2c3a31);
    const colorHigh = new THREE.Color(0x6d7b5a);
    const colorLow = new THREE.Color(0x202a2c);
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = this.height(x, z);
      pos.setY(i, y);
      const t = THREE.MathUtils.clamp((y + 4) / 9, 0, 1);
      const c = colorLow.clone().lerp(colorBase, Math.min(t * 2, 1)).lerp(colorHigh, Math.max(t - 0.5, 0) * 2);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.95, metalness: 0.02, flatShading: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.scene.add(this.mesh);

    this.scatterRocks();
  }

  scatterRocks() {
    this.rocks.clear();
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x4a4f52, roughness: 1.0, metalness: 0.05, flatShading: true });
    const n = 26;
    for (let i = 0; i < n; i++) {
      const a = hash2(i, 99, this.seed) * Math.PI * 2;
      const rad = 8 + hash2(i, 5, this.seed) * (this.size * 0.42);
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      const sc = 0.4 + hash2(i, 17, this.seed) * 1.6;
      const geo = new THREE.IcosahedronGeometry(sc, 0);
      const p = geo.attributes.position;
      for (let j = 0; j < p.count; j++) {
        p.setXYZ(j,
          p.getX(j) * (0.7 + hash2(i * 13 + j, 3, this.seed) * 0.6),
          p.getY(j) * (0.5 + hash2(i * 13 + j, 8, this.seed) * 0.5),
          p.getZ(j) * (0.7 + hash2(i * 13 + j, 11, this.seed) * 0.6));
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, rockMat);
      m.position.set(x, this.height(x, z) + sc * 0.25, z);
      m.rotation.y = a;
      m.castShadow = true; m.receiveShadow = true;
      this.rocks.add(m);
    }
  }

  regenerate() {
    this.seed = Math.floor(Math.random() * 100000);
    this.build();
  }
}
