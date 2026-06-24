import * as THREE from 'three';
import { Leg } from './Leg.js';

// ---------------------------------------------------------------------------
// The hexapod robot: a sculpted spider-like body carrying six 3-DOF legs.
// `root` is moved/oriented by the simulation; the legs hang off it.
// ---------------------------------------------------------------------------

const BW = 0.95;   // body half-width  (mount x)
const BL = 1.15;   // body half-length (mount z)
const STANCE_REACH = 1.7; // outward distance of the neutral foot home

export class Hexapod {
  constructor(scene) {
    this.root = new THREE.Object3D();
    scene.add(this.root);

    this.materials = this._materials();
    this.body = this._buildBody();
    this.root.add(this.body);

    // Six legs, three per side: front / mid / rear.
    const legDefs = [
      { x: BW, z: BL, dir: [1, 0, 0.55] },   // 0 R-front
      { x: BW, z: 0, dir: [1, 0, 0] },       // 1 R-mid
      { x: BW, z: -BL, dir: [1, 0, -0.55] }, // 2 R-rear
      { x: -BW, z: BL, dir: [-1, 0, 0.55] }, // 3 L-front
      { x: -BW, z: 0, dir: [-1, 0, 0] },     // 4 L-mid
      { x: -BW, z: -BL, dir: [-1, 0, -0.55] }, // 5 L-rear
    ];

    this.legs = [];
    this.homeLocal = []; // neutral foot home in body frame (XZ), y handled by terrain
    for (let i = 0; i < legDefs.length; i++) {
      const def = legDefs[i];
      const mount = new THREE.Vector3(def.x, 0.05, def.z);
      const dir = new THREE.Vector3(...def.dir).normalize();
      const leg = new Leg(i, mount, dir, this.materials);
      this.body.add(leg.root);
      this.legs.push(leg);

      const home = mount.clone().addScaledVector(dir, STANCE_REACH);
      this.homeLocal.push(new THREE.Vector2(home.x, home.z));
    }
  }

  _materials() {
    return {
      shell: new THREE.MeshStandardMaterial({ color: 0x1f2a33, metalness: 0.8, roughness: 0.35 }),
      shellTop: new THREE.MeshStandardMaterial({ color: 0x2a3b46, metalness: 0.7, roughness: 0.3 }),
      accent: new THREE.MeshStandardMaterial({ color: 0xf6a35c, metalness: 0.4, roughness: 0.3, emissive: 0x4a2300, emissiveIntensity: 0.5 }),
      eye: new THREE.MeshStandardMaterial({ color: 0x4fd1c5, emissive: 0x1fb8a8, emissiveIntensity: 2.2, metalness: 0.2, roughness: 0.2 }),
      limb: new THREE.MeshStandardMaterial({ color: 0x39474f, metalness: 0.75, roughness: 0.4 }),
      limbDark: new THREE.MeshStandardMaterial({ color: 0x222c32, metalness: 0.8, roughness: 0.45 }),
      joint: new THREE.MeshStandardMaterial({ color: 0x141a1f, metalness: 0.9, roughness: 0.3 }),
      foot: new THREE.MeshStandardMaterial({ color: 0xf6a35c, metalness: 0.5, roughness: 0.35, emissive: 0x3a1c00, emissiveIntensity: 0.6 }),
    };
  }

  _buildBody() {
    const g = new THREE.Group();

    // Central carapace (cephalothorax) — a flattened, slightly tapered dome.
    const thorax = new THREE.Mesh(new THREE.SphereGeometry(1.25, 28, 20), this.materials.shell);
    thorax.scale.set(1.0, 0.42, 1.25);
    thorax.castShadow = true;
    g.add(thorax);

    // Top plating for a layered, mechanical look.
    const plate = new THREE.Mesh(new THREE.SphereGeometry(0.95, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), this.materials.shellTop);
    plate.scale.set(1.0, 0.55, 1.2);
    plate.position.y = 0.12;
    plate.castShadow = true;
    g.add(plate);

    // Glowing core/sensor ridge.
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.9, 16), this.materials.accent);
    core.rotation.x = Math.PI / 2;
    core.position.set(0, 0.34, 0.1);
    g.add(core);

    // Abdomen — large rounded segment at the rear.
    const abdomen = new THREE.Mesh(new THREE.SphereGeometry(1.0, 26, 20), this.materials.shell);
    abdomen.scale.set(0.95, 0.7, 1.15);
    abdomen.position.set(0, 0.05, -1.7);
    abdomen.castShadow = true;
    g.add(abdomen);
    const abPlate = new THREE.Mesh(new THREE.SphereGeometry(0.7, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), this.materials.shellTop);
    abPlate.scale.set(0.95, 0.8, 1.15);
    abPlate.position.set(0, 0.2, -1.7);
    g.add(abPlate);

    // Head + eyes at the front for an unmistakable spider silhouette.
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 16), this.materials.shellTop);
    head.scale.set(0.9, 0.7, 0.9);
    head.position.set(0, 0.0, 1.25);
    head.castShadow = true;
    g.add(head);

    const eyeGeo = new THREE.SphereGeometry(0.1, 10, 10);
    const eyePos = [[-0.28, 0.18, 1.55], [0.28, 0.18, 1.55], [-0.13, 0.28, 1.62], [0.13, 0.28, 1.62]];
    for (const p of eyePos) {
      const e = new THREE.Mesh(eyeGeo, this.materials.eye);
      e.position.set(...p);
      g.add(e);
    }

    // Mandibles / forward sensors.
    for (const s of [-1, 1]) {
      const mand = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5, 8), this.materials.accent);
      mand.position.set(s * 0.2, -0.1, 1.7);
      mand.rotation.x = Math.PI / 2.2;
      g.add(mand);
    }

    g.position.y = 0; // body sits at root origin; root carries world height
    return g;
  }
}
