import * as THREE from 'three';
import {
  Part, at, box, cyl, ring, lathe, hose, plate, linkShape, circleHole, polyHole, splineShape, boltCircle,
  hull, panel, decal, onHull,
} from './kit.js';
import { DECALS } from './materials.js';

// ---------------------------------------------------------------------------
// A single 3-DOF spider leg: coxa (yaw) -> femur (pitch) -> tibia (pitch).
// Builds its own visual mesh hierarchy and solves analytic inverse kinematics.
//
//   legRoot (positioned + yawed at the body mount; +X points outward)
//     └ coxaPivot   (rotation.y  = IK yaw)
//         ├ hip pistons, re-aimed every frame
//         └ femurPivot (rotation.z = IK femur)
//             ├ knee piston, re-aimed every frame
//             └ tibiaPivot (rotation.z = IK tibia)  -> foot at the tip
// ---------------------------------------------------------------------------

const COXA = 0.5;
const FEMUR = 1.25;
const TIBIA = 2.0;

// Piston anchors, in the XY plane of the link that carries them.
const HIP_A = [0.3, 0.31], HIP_B = [0.52, 0.12];       // coxa -> femur
const KNEE_A = [0.2, -0.16], KNEE_B = [0.44, -0.1];    // femur -> tibia

const ALONG_X = at(0, 0, 0, 0, Math.PI / 2, 0); // hull axis (+Z) -> limb axis (+X)
const onLimb = (m) => ALONG_X.clone().multiply(m);
const bow = (x) => 0.1 * Math.sin((Math.PI * x) / TIBIA); // tibia centre line

const STANCE = new THREE.Color(0x35e0ff), SWING = new THREE.Color(0xff8a2b);

// ---- shared link models ------------------------------------------------------

function coxaPart() {
  const p = new Part();
  // Yaw servo: stacked drum with a light ring.
  p.add('frame', cyl(0.2, 0.2, 'y', 0.02), { at: at(0, -0.09, 0) });
  p.add('dark', cyl(0.215, 0.1, 'y', 0.02), { at: at(0, 0.075, 0) });
  p.add('glow', cyl(0.204, 0.018, 'y', 0.002), { at: at(0, 0.02, 0) });
  p.add('copper', ring(0.15, 0.206, 0.03, 'y'), { at: at(0, 0.14, 0) });
  p.add('steel', cyl(0.13, 0.1, 'y', 0.015), { at: at(0, 0.17, 0) });
  for (let i = 0; i < 18; i++) { // cooling ribs
    const a = (i / 18) * Math.PI * 2;
    p.add('dark', box(0.03, 0.13, 0.02, 0.005), { at: at(Math.cos(a) * 0.2, -0.09, Math.sin(a) * 0.2, 0, -a, 0) });
  }
  // Fork carrying the femur axis.
  const cheek = new THREE.Shape();
  cheek.moveTo(0.02, -0.17); cheek.lineTo(0.4, -0.19);
  cheek.absarc(COXA, 0, 0.2, -1.95, 1.75, false);
  cheek.lineTo(0.36, 0.36); cheek.lineTo(0.24, 0.36); cheek.lineTo(0.2, 0.13); cheek.lineTo(0.02, 0.1);
  for (const s of [-1, 1]) {
    p.add('dark', plate(cheek.clone(), 0.05, 0.012), { at: at(0, 0, s * 0.175) });
    p.add('copper', ring(0.1, 0.155, 0.03, 'z'), { at: at(COXA, 0, s * 0.206) });
    p.add('steel', cyl(0.1, 0.05, 'z', 0.012), { at: at(COXA, 0, s * 0.206) });
    p.add('glow', ring(0.052, 0.064, 0.056, 'z', 0.002), { at: at(COXA, 0, s * 0.206) });
    boltCircle(p, 'steel', { r: 0.177, n: 9, h: s * 0.2, size: 0.011, axis: 'z', center: [COXA, 0, 0], phase: 0.2 });
    p.add('armor', plate([[0.06, -0.13], [0.27, -0.14], [0.31, -0.09], [0.31, 0.02], [0.26, 0.07], [0.06, 0.06]], 0.03, 0.01), { at: at(0, 0, s * 0.212) });
  }
  p.add('steel', cyl(0.035, 0.46, 'z', 0.006, 20), { at: at(...HIP_A, 0) });
  p.add('frame', box(0.22, 0.24, 0.3, 0.02), { at: at(0.22, -0.03, 0) });
  for (const s of [-1, 1]) {
    p.add('rubber', hose([[0.1, 0.12, s * 0.08], [0.24, 0.24, s * 0.09], [0.4, 0.2, s * 0.08], [0.52, 0.08, s * 0.06]], 0.017));
  }
  return p;
}

function femurPart() {
  const p = new Part();
  p.add('steel', cyl(0.165, 0.27, 'z', 0.015));
  for (const s of [-1, 1]) {
    // Carbon side plates, lightened like a truss.
    const holes = [
      polyHole([[0.27, 0.055], [0.46, 0.05], [0.29, -0.075]]), polyHole([[0.52, 0.05], [0.55, -0.075], [0.36, -0.08]]),
      polyHole([[0.59, 0.045], [0.78, 0.04], [0.62, -0.072]]), polyHole([[0.84, 0.04], [0.87, -0.065], [0.69, -0.07]]),
      circleHole(0.98, -0.01, 0.045),
    ];
    p.add('carbon', plate(linkShape(0.175, 0.15, FEMUR), 0.032, 0.007, holes), { at: at(0, 0, s * 0.118) });
    p.add('dark', ring(0.115, 0.165, 0.03, 'z'), { at: at(FEMUR, 0, s * 0.148) });
    p.add('copper', ring(0.085, 0.115, 0.045, 'z'), { at: at(FEMUR, 0, s * 0.15) });
    p.add('dark', cyl(0.085, 0.05, 'z', 0.012), { at: at(FEMUR, 0, s * 0.15) });
    p.add('glow', cyl(0.03, 0.054, 'z', 0.004, 24), { at: at(FEMUR, 0, s * 0.15) });
    boltCircle(p, 'steel', { r: 0.14, n: 8, h: s * 0.163, size: 0.01, axis: 'z', center: [FEMUR, 0, 0] });
    p.add('rubber', hose([[0.1, 0.09, s * 0.085], [0.4, 0.06, s * 0.09], [0.8, 0.03, s * 0.085], [1.12, 0.06, s * 0.08]], 0.016));
    p.add('copper', hose([[0.12, 0.04, s * 0.07], [0.45, 0.0, s * 0.075], [0.8, -0.02, s * 0.075], [1.1, 0.0, s * 0.07]], 0.009));
    p.add('steel', cyl(0.045, 0.05, 'z', 0.008, 24), { at: at(...HIP_B, s * 0.15) });
  }
  p.add('steel', cyl(0.045, 0.2, 'z', 0.008, 20), { at: at(FEMUR, 0, 0) });
  p.add('frame', box(0.72, 0.09, 0.15, 0.015), { at: at(0.6, 0.0, 0) });
  p.add('steel', cyl(0.03, 0.2, 'z', 0.006, 20), { at: at(...KNEE_A, 0) });
  for (const x of [0.33, 0.57, 0.9]) p.add('steel', cyl(0.018, 0.25, 'z', 0.004, 16), { at: at(x, -0.1, 0) });

  // Ceramic saddle in two overlapping segments.
  const S = hull([[0.16, 0.13, 0.17, 0.05], [0.42, 0.165, 0.2, 0.05], [0.8, 0.15, 0.17, 0.045], [1.12, 0.115, 0.11, 0.05]]);
  const seg = (mat, opts) => p.add(mat, panel(S, { thick: 0.03, bevel: 0.01, sink: 0.03, ...opts }), { at: ALONG_X });
  seg('armor', { u: [0.2, 0.6], v: [0.1, 0.8], cut: [0.05, 0.08, 0.03, 0.03] });
  seg('armor', { u: [0.2, 0.6], v: [1.9, 1.2], cut: [0.05, 0.08, 0.03, 0.03] });
  seg('dark', { u: [0.24, 1.0], v: [0.88, 1.12], cut: 0.012, thick: 0.018, nu: 18 });
  seg('glow', { u: [0.3, 0.58], v: [0.965, 1.035], cut: 0.0, thick: 0.024, bevel: 0.003 });
  seg('armor', { u: [0.635, 1.06], v: [0.1, 0.8], cut: [0.08, 0.08, 0.04, 0.03] });
  seg('armor', { u: [0.635, 1.06], v: [1.9, 1.2], cut: [0.08, 0.08, 0.04, 0.03] });
  p.add('decal', decal(S, { u: [0.9, 0.99], v: [0.2, 0.78], rect: DECALS.hazard, lift: 0.032, turn: true }), { at: ALONG_X, keepUV: true });
  p.add('decal', decal(S, { u: [0.9, 0.99], v: [1.8, 1.22], rect: DECALS.hazard, lift: 0.032, turn: true }), { at: ALONG_X, keepUV: true });
  for (const [u, v] of [[0.25, 0.3], [0.54, 0.3], [0.7, 0.34]]) for (const vv of [v, 2 - v]) {
    p.add('steel', cyl(0.011, 0.01, 'y', 0.003, 6), { at: onLimb(onHull(S, u, vv, 0.032)), crease: 0.3 });
  }
  return p;
}

function tibiaPart() {
  const p = new Part();
  p.add('steel', cyl(0.13, 0.19, 'z', 0.012));
  p.add('dark', ring(0.13, 0.15, 0.1, 'z'));
  // Bowed blade: the load-bearing bone of the leg.
  const top = [[0, 0.13], [0.3, 0.15], [0.7, 0.1], [1.15, 0.055], [1.62, 0.035]];
  const low = [[1.62, -0.035], [1.15, -0.05], [0.75, -0.075], [0.44, -0.125], [0.2, -0.13], [0, -0.13]];
  const outline = [...top, ...low].map(([x, y]) => [x, y + bow(x)]);
  const slot = (a, b, h) => polyHole([[a, bow(a) + h], [b, bow(b) + h * 0.6], [b - 0.03, bow(b) - h * 0.6], [a + 0.02, bow(a) - h]]);
  p.add('carbon', plate(splineShape(outline), 0.11, 0.022, [slot(0.62, 0.84, 0.034), slot(0.9, 1.1, 0.026)]));
  p.add('steel', cyl(0.028, 0.2, 'z', 0.006, 20), { at: at(...KNEE_B, 0) });
  p.add('frame', box(0.12, 0.1, 0.15, 0.02), { at: at(KNEE_B[0], KNEE_B[1] + 0.06, 0) });
  for (const s of [-1, 1]) {
    p.add('glow', hose([0.5, 0.75, 1.0, 1.25, 1.5].map((x) => [x, bow(x) - 0.052 + x * 0.012, s * 0.056]), 0.0075));
    p.add('rubber', hose([[0.05, -0.07, s * 0.075], [0.3, 0.0, s * 0.075], [0.7, bow(0.7) + 0.02, s * 0.07], [1.5, bow(1.5) + 0.01, s * 0.05]], 0.012));
  }

  // Outer greave.
  const keys = [[0.1, 0.1, 0.12], [0.34, 0.125, 0.18], [0.85, 0.1, 0.13], [1.4, 0.055, 0.055]].map(([x, w, h]) => [x, w, h, bow(x) + 0.015]);
  const S = hull(keys);
  const seg = (mat, opts) => p.add(mat, panel(S, { thick: 0.026, bevel: 0.009, sink: 0.03, ...opts }), { at: ALONG_X });
  seg('armor', { u: [0.13, 0.7], v: [0.06, 1.94], cut: [0.1, 0.12, 0.12, 0.1], nv: 22, nu: 14 });
  seg('dark', { u: [0.72, 0.8], v: [0.12, 1.88], cut: 0.0, thick: 0.014, nv: 20, nu: 4 });
  seg('armor', { u: [0.82, 1.38], v: [0.1, 1.9], cut: [0.06, 0.12, 0.12, 0.06], nv: 22, nu: 12 });
  seg('dark', { u: [0.3, 0.58], v: [0.86, 1.14], cut: 0.02, thick: 0.036 });
  seg('glow', { u: [0.35, 0.53], v: [0.96, 1.04], cut: 0, thick: 0.041, bevel: 0.003 });
  // Lower greave: recessed spine, vents and unit marking.
  seg('dark', { u: [0.86, 1.2], v: [0.8, 1.2], cut: [0.02, 0.05, 0.05, 0.02], thick: 0.034, bevel: 0.007 });
  for (let i = 0; i < 4; i++) seg('steel', { u: [0.89 + i * 0.035, 0.91 + i * 0.035], v: [0.88, 1.12], cut: 0, thick: 0.041, bevel: 0.004, nu: 2, nv: 4 });
  seg('copper', { u: [1.06, 1.14], v: [0.93, 1.07], cut: 0.006, thick: 0.04, bevel: 0.003, nu: 2, nv: 2 });
  p.add('decal', decal(S, { u: [0.17, 0.27], v: [0.72, 1.28], rect: DECALS.num, lift: 0.0275, turn: -1 }), { at: ALONG_X, keepUV: true });
  for (const v of [0.45, 1.55]) p.add('steel', cyl(0.011, 0.01, 'y', 0.003, 6), { at: onLimb(onHull(S, 0.22, v, 0.028)), crease: 0.3 });
  return p;
}

// Ankle + claw. Local +X runs down to the contact point at x = 0.42.
function footPart() {
  const p = new Part();
  p.add('dark', cyl(0.062, 0.1, 'x', 0.012), { at: at(0.02, 0, 0) });
  p.add('copper', ring(0.03, 0.068, 0.022, 'x'), { at: at(0.085, 0, 0) });
  p.add('dark', cyl(0.052, 0.05, 'x', 0.01), { at: at(0.15, 0, 0) });
  p.add('steel', lathe([[0, 0.15], [0.042, 0.16], [0.036, 0.24], [0.022, 0.34], [0.018, 0.38], [0, 0.385]], 'x', 24));
  p.add('rubber', lathe([[0, 0.375], [0.022, 0.375], [0.028, 0.39], [0.022, 0.413], [0, 0.42]], 'x', 24));
  const claw = splineShape([[0.12, 0.02], [0.17, 0.085], [0.27, 0.1], [0.385, 0.062], [0.28, 0.062], [0.2, 0.04]]);
  for (let i = 0; i < 3; i++) p.add('dark', plate(claw.clone(), 0.03, 0.007), { at: at(0, 0, 0, (i * Math.PI * 2) / 3) });
  return p;
}

const pistonBarrel = (L, r) => new Part()
  .add('dark', cyl(r, L - 0.06, 'x', 0.008, 24), { at: at(L / 2 + 0.03, 0, 0) })
  .add('copper', ring(r * 0.55, r * 1.16, 0.03, 'x'), { at: at(L, 0, 0) })
  .add('steel', cyl(r * 0.95, 0.045, 'z', 0.006, 20));
// Unit-length shaft: stretched to the live stroke, its tail stays inside the barrel.
const pistonRod = (r) => new Part()
  .add('chrome', cyl(r * 0.52, 1, 'x', 0.003, 20), { at: at(-0.5, 0, 0) })
  .add('steel', cyl(r * 0.95, 0.045, 'z', 0.006, 20));

let library = null;
function links(materials) {
  library ||= {
    coxa: coxaPart().build(materials),
    femur: femurPart().build(materials),
    tibia: tibiaPart().build(materials),
    foot: footPart().build(materials),
    hipBarrel: pistonBarrel(0.24, 0.034).build(materials),
    hipRod: pistonRod(0.034).build(materials),
    kneeBarrel: pistonBarrel(0.54, 0.042).build(materials),
    kneeRod: pistonRod(0.042).build(materials),
  };
  return library;
}

// ---- the leg -----------------------------------------------------------------

export class Leg {
  constructor(index, mount, outwardDir, materials) {
    this.index = index;
    this.lengths = { COXA, FEMUR, TIBIA };
    const kit = links(materials); // geometry is shared by all six legs

    // Yaw so the leg's local +X aligns with its outward direction in body space.
    const mountYaw = Math.atan2(-outwardDir.z, outwardDir.x);

    this.root = new THREE.Object3D();
    this.root.position.copy(mount);
    this.root.rotation.y = mountYaw;

    this.coxaPivot = new THREE.Object3D();
    this.coxaPivot.add(kit.coxa.clone());
    this.root.add(this.coxaPivot);

    this.femurPivot = new THREE.Object3D();
    this.femurPivot.position.x = COXA;
    this.femurPivot.add(kit.femur.clone());
    this.coxaPivot.add(this.femurPivot);

    this.tibiaPivot = new THREE.Object3D();
    this.tibiaPivot.position.x = FEMUR;
    this.tibiaPivot.add(kit.tibia.clone());
    this.femurPivot.add(this.tibiaPivot);

    const foot = kit.foot.clone();
    foot.position.set(1.582, 0.055, 0);
    foot.rotation.z = -0.131;
    this.tibiaPivot.add(foot);

    // Contact light: cyan while the foot carries load, amber while it swings.
    this.contactMat = materials.glow.clone();
    const led = new THREE.Mesh(ring(0.03, 0.06, 0.03, 'x', 0.004), this.contactMat);
    led.position.x = 0.112;
    foot.add(led);

    const mount2 = (parent, barrel, rod, z) => {
      const b = barrel.clone(), r = rod.clone();
      b.position.z = r.position.z = z;
      parent.add(b, r);
      return [b, r, r.getObjectByName('chrome')];
    };
    this.hipPistons = [-0.215, 0.215].map((z) => mount2(this.coxaPivot, kit.hipBarrel, kit.hipRod, z));
    this.kneePiston = mount2(this.femurPivot, kit.kneeBarrel, kit.kneeRod, 0);

    // current world foot target (filled by the gait controller)
    this.footTarget = new THREE.Vector3();
    this.swinging = false;
  }

  // Aim barrel and rod at each other. A is in the carrier link, B in the driven
  // link, which is hinged at x = `hinge` and rotated by `angle`.
  _aim([barrel, rod, shaft], A, B, hinge, angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const bx = hinge + B[0] * c - B[1] * s, by = B[0] * s + B[1] * c;
    const a = Math.atan2(by - A[1], bx - A[0]);
    barrel.position.x = A[0]; barrel.position.y = A[1]; barrel.rotation.z = a;
    rod.position.x = bx; rod.position.y = by; rod.rotation.z = a;
    shaft.scale.x = Math.hypot(bx - A[0], by - A[1]) - 0.1;
  }

  updateVisuals(dt) {
    this.contactMat.emissive.lerp(this.swinging ? SWING : STANCE, 1 - Math.exp(-14 * dt));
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

    for (const p of this.hipPistons) this._aim(p, HIP_A, HIP_B, L1, this.femurPivot.rotation.z);
    this._aim(this.kneePiston, KNEE_A, KNEE_B, L2, this.tibiaPivot.rotation.z);
    return reachable;
  }
}
