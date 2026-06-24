import * as THREE from 'three';

// ---------------------------------------------------------------------------
// A single 3-DOF spider leg: coxa (yaw) -> femur (pitch) -> tibia (pitch).
// Builds its own visual mesh hierarchy and solves analytic inverse kinematics.
//
//   legRoot (positioned + yawed at the body mount; +X points outward)
//     └ coxaPivot   (rotation.y  = IK yaw)
//         └ femurPivot (rotation.z = IK femur)
//             └ tibiaPivot (rotation.z = IK tibia)  -> foot at the tip
// ---------------------------------------------------------------------------

const COXA = 0.5;
const FEMUR = 1.05;
const TIBIA = 1.45;

function makeSegment(length, rNear, rFar, material) {
  // Cylinder along +X with its proximal end at the local origin.
  const geo = new THREE.CylinderGeometry(rFar, rNear, length, 14);
  geo.rotateZ(-Math.PI / 2);     // lay it along +X
  geo.translate(length / 2, 0, 0);
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  return m;
}

export class Leg {
  constructor(index, mount, outwardDir, materials) {
    this.index = index;
    this.lengths = { COXA, FEMUR, TIBIA };

    // Yaw so the leg's local +X aligns with its outward direction in body space.
    const mountYaw = Math.atan2(-outwardDir.z, outwardDir.x);

    this.root = new THREE.Object3D();
    this.root.position.copy(mount);
    this.root.rotation.y = mountYaw;

    // --- visual hierarchy ---
    this.coxaPivot = new THREE.Object3D();
    this.root.add(this.coxaPivot);
    this.coxaPivot.add(makeSegment(COXA, 0.22, 0.18, materials.limb));
    this.coxaPivot.add(this._joint(0.24, materials.joint));

    this.femurPivot = new THREE.Object3D();
    this.femurPivot.position.x = COXA;
    this.coxaPivot.add(this.femurPivot);
    this.femurPivot.add(makeSegment(FEMUR, 0.2, 0.15, materials.limb));
    this.femurPivot.add(this._joint(0.22, materials.joint));

    this.tibiaPivot = new THREE.Object3D();
    this.tibiaPivot.position.x = FEMUR;
    this.femurPivot.add(this.tibiaPivot);
    this.tibiaPivot.add(makeSegment(TIBIA, 0.15, 0.05, materials.limbDark));
    this.tibiaPivot.add(this._joint(0.17, materials.joint));

    // foot tip
    const footGeo = new THREE.SphereGeometry(0.09, 10, 10);
    const foot = new THREE.Mesh(footGeo, materials.foot);
    foot.position.x = TIBIA;
    foot.castShadow = true;
    this.tibiaPivot.add(foot);

    // current world foot target (filled by the gait controller)
    this.footTarget = new THREE.Vector3();
  }

  _joint(r, mat) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 12), mat);
    m.castShadow = true;
    return m;
  }

  // Solve IK so the foot tip reaches `worldTarget`. Returns true if reachable.
  solveIK(worldTarget) {
    this.footTarget.copy(worldTarget);
    // Bring the target into the leg-root frame (handles body yaw/pitch/roll).
    const local = this.root.worldToLocal(worldTarget.clone());
    const { COXA: L1, FEMUR: L2, TIBIA: L3 } = this.lengths;

    // Coxa yaw points the leg plane toward the target.
    const yaw = Math.atan2(-local.z, local.x);
    this.coxaPivot.rotation.y = yaw;

    // Work in the now-aligned vertical plane.
    const horiz = Math.hypot(local.x, local.z);
    const r = horiz - L1;      // horizontal distance from femur joint
    const d = local.y;         // vertical (target below the mount => negative)

    let reach = Math.hypot(r, d);
    const min = Math.abs(L2 - L3) + 1e-3;
    const max = L2 + L3 - 1e-3;
    const reachable = reach <= max && reach >= min;
    reach = THREE.MathUtils.clamp(reach, min, max);

    const psi = Math.atan2(d, r);
    const cosA = THREE.MathUtils.clamp((L2 * L2 + reach * reach - L3 * L3) / (2 * L2 * reach), -1, 1);
    const cosB = THREE.MathUtils.clamp((L2 * L2 + L3 * L3 - reach * reach) / (2 * L2 * L3), -1, 1);
    const alpha = Math.acos(cosA);
    const beta = Math.acos(cosB);

    this.femurPivot.rotation.z = psi + alpha;   // knee-up configuration
    this.tibiaPivot.rotation.z = beta - Math.PI;

    return reachable;
  }
}
