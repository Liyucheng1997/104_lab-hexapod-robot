import * as THREE from 'three';
import { Leg } from './Leg.js';
import {
  Part, at, box, cyl, ring, lathe, hose, plate, splineShape, circleHole, boltCircle,
  hull, hullCore, panel, decal, onHull,
} from './kit.js';
import { robotMaterials, DECALS } from './materials.js';

// ---------------------------------------------------------------------------
// The hexapod robot: armoured thorax, sensor head and power-pack abdomen,
// carried by six 3-DOF legs.
// `root` is moved/oriented by the simulation; everything hangs off it.
// Body frame: +Z forward, +Y up.
// ---------------------------------------------------------------------------

const BW = 0.95;   // body half-width  (mount x)
const BL = 1.15;   // body half-length (mount z)
const MOUNT_Y = 0.05;
const STANCE_REACH = 2.2; // outward distance of the neutral foot home

// ---- thorax ------------------------------------------------------------------

function thorax() {
  const p = new Part();
  const S = hull([
    [-1.62, 0.36, 0.3, 0.12], [-1.2, 0.56, 0.42, 0.13], [-0.55, 0.7, 0.52, 0.14],
    [0.1, 0.72, 0.54, 0.14], [0.75, 0.68, 0.48, 0.13], [1.25, 0.54, 0.38, 0.12], [1.6, 0.36, 0.28, 0.1],
  ]);
  p.add('frame', hullCore(S, { inset: 0.02, belly: 0.62 }));

  // Armour: three plates a side with slanted joints, split by a glowing seam.
  const both = (mat, o) => {
    p.add(mat, panel(S, { thick: 0.05, bevel: 0.014, ...o }), { mirror: true });
  };
  both('armor', { u: [0.6, 1.5], v: [0.13, 0.78], cut: [0.05, 0.26, 0.16, 0.05], skew: [0.1, -0.06] });
  both('armor', { u: [-0.44, 0.555], v: [0.13, 0.78], cut: [0.05, 0.05, 0.05, 0.05], skew: [-0.1, 0.1] });
  both('armor', { u: [-1.5, -0.485], v: [0.13, 0.78], cut: [0.24, 0.05, 0.05, 0.16], skew: [0.06, -0.1] });
  both('glow', { u: [-1.3, 1.3], v: [0.803, 0.818], cut: 0, thick: 0.012, bevel: 0.003, nu: 26, nv: 2 });

  // Raised secondary plates on the shoulders.
  both('dark', { u: [0.74, 1.2], v: [0.36, 0.66], cut: [0.03, 0.12, 0.09, 0.03], skew: [0.05, -0.02], thick: 0.072, bevel: 0.012 });
  both('dark', { u: [-1.2, -0.66], v: [0.36, 0.66], cut: [0.12, 0.03, 0.03, 0.09], skew: [0.02, -0.05], thick: 0.072, bevel: 0.012 });
  for (let i = 0; i < 6; i++) { // vent louvres
    const u = -1.06 + i * 0.066;
    both('heat', { u: [u, u + 0.02], v: [0.42, 0.6], cut: 0, thick: 0.0735, bevel: 0.002, nu: 2, nv: 4 });
    both('steel', { u: [u + 0.024, u + 0.05], v: [0.41, 0.61], cut: 0, thick: 0.09, bevel: 0.006, nu: 2, nv: 4 });
  }
  both('glow', { u: [0.82, 1.06], v: [0.5, 0.525], cut: 0, thick: 0.076, bevel: 0.002, nu: 4, nv: 2 });
  // Side service hatch.
  both('armor', { u: [-0.26, 0.4], v: [0.17, 0.34], cut: 0.03, thick: 0.064, bevel: 0.008 });

  // Spine.
  const spine = (mat, u, o = {}) => p.add(mat, panel(S, { u, v: [0.845, 1.155], cut: 0.05, thick: 0.06, bevel: 0.014, ...o }));
  spine('carbon', [0.36, 1.46], { cut: [0.05, 0.1, 0.1, 0.05] });
  spine('carbon', [-1.46, -0.72], { cut: [0.1, 0.05, 0.05, 0.1] });
  spine('dark', [-0.67, 0.31], { thick: 0.05 });
  for (let i = 0; i < 5; i++) {
    const u = 0.52 + i * 0.15;
    p.add('glow', panel(S, { u: [u, u + 0.075], v: [0.965, 1.035], cut: [0.0, 0.03, 0.03, 0.0], thick: 0.064, bevel: 0.002, nu: 3, nv: 2 }));
  }
  for (let i = 0; i < 7; i++) {
    const u = -1.36 + i * 0.085;
    p.add('steel', panel(S, { u: [u, u + 0.045], v: [0.9, 1.1], cut: 0, thick: 0.085, bevel: 0.008, nu: 2, nv: 6 }));
  }

  // Fasteners along the plate edges.
  for (const [u, v] of [[0.68, 0.2], [0.72, 0.72], [1.3, 0.62], [-0.36, 0.4], [-0.38, 0.72], [0.48, 0.4], [0.5, 0.72], [-0.58, 0.2], [-0.62, 0.72], [-1.3, 0.62]]) {
    p.add('steel', cyl(0.018, 0.014, 'y', 0.004, 6), { at: onHull(S, u, v, 0.053), crease: 0.3, mirror: true });
  }
  // Decals read correctly from both sides, so they are not mirrored.
  const mark = (u, v, rect, lift) => {
    p.add('decal', decal(S, { u: [u[1], u[0]], v, rect: DECALS[rect], lift }), { keepUV: true });
    p.add('decal', decal(S, { u, v: [2 - v[0], 2 - v[1]], rect: DECALS[rect], lift }), { keepUV: true });
  };
  mark([-0.32, 0.45], [0.44, 0.585], 'title', 0.052);
  mark([-0.2, 0.34], [0.2, 0.31], 'data', 0.066);
  mark([0.7, 1.12], [0.22, 0.29], 'arrows', 0.052);
  mark([-1.1, -0.72], [0.22, 0.31], 'caution', 0.052);

  // Hip yokes: clevis plates that clamp each yaw servo from above and below.
  const yoke = new THREE.Shape();
  yoke.moveTo(-0.62, -0.3); yoke.lineTo(-0.2, -0.23);
  yoke.absarc(0, 0, 0.24, -2.0, 2.0, false);
  yoke.lineTo(-0.2, 0.23); yoke.lineTo(-0.62, 0.3);
  for (const z of [BL, 0, -BL]) {
    const top = plate(yoke.clone(), 0.05, 0.012, [circleHole(0, 0, 0.135), circleHole(-0.36, 0, 0.06)]);
    top.rotateX(-Math.PI / 2);
    const m = (y) => at(BW, y, z);
    p.add('dark', top, { at: m(MOUNT_Y + 0.158), mirror: true });
    const low = plate(yoke.clone(), 0.05, 0.012, [circleHole(-0.36, 0, 0.06)]);
    low.rotateX(-Math.PI / 2);
    p.add('dark', low, { at: m(MOUNT_Y - 0.225), mirror: true });
    p.add('copper', ring(0.135, 0.165, 0.02), { at: m(MOUNT_Y + 0.19), mirror: true });
    p.add('steel', cyl(0.11, 0.05, 'y', 0.015), { at: m(MOUNT_Y - 0.26), mirror: true });
    const bolts = new Part();
    boltCircle(bolts, 'steel', { r: 0.2, n: 10, h: 0.183, size: 0.013, center: [0, MOUNT_Y, 0], phase: 0.3 });
    boltCircle(bolts, 'steel', { r: 0.19, n: 8, h: -0.25, size: 0.013, center: [0, MOUNT_Y, 0] });
    for (const g of bolts.bins.steel) p.add('steel', g, { at: at(BW, 0, z), mirror: true, crease: 0.3 });
    for (const dz of [-0.17, 0.17]) p.add('steel', cyl(0.03, 0.36, 'y', 0.006, 20), { at: at(BW - 0.3, MOUNT_Y - 0.03, z + dz), mirror: true });
  }

  // Battery modules slung between the hips.
  for (const z of [0.575, -0.575]) {
    p.add('dark', box(0.3, 0.3, 0.5, 0.05), { at: at(0.72, -0.02, z), mirror: true });
    p.add('armor', plate([[-0.2, -0.09], [-0.15, -0.13], [0.15, -0.13], [0.2, -0.09], [0.2, 0.06], [0.13, 0.12], [-0.13, 0.12], [-0.2, 0.06]], 0.04, 0.012),
      { at: at(0.875, -0.01, z, 0, Math.PI / 2, 0), mirror: true });
    for (let i = 0; i < 4; i++) p.add('glow', box(0.012, 0.028, 0.042, 0.004), { at: at(0.898, 0.05, z - 0.09 + i * 0.06), mirror: true });
    for (let i = 0; i < 5; i++) p.add('rubber', box(0.012, 0.012, 0.25, 0.003), { at: at(0.895, -0.09 + i * 0.022, z), mirror: true });
    p.add('steel', hose([[0.84, -0.12, z - 0.27], [0.93, -0.17, z - 0.2], [0.93, -0.17, z + 0.2], [0.84, -0.12, z + 0.27]], 0.013), { mirror: true });
  }

  // Keel: skid plate, light bar.
  p.add('dark', box(0.72, 0.06, 2.1, 0.025), { at: at(0, -0.24, 0) });
  p.add('carbon', box(0.5, 0.05, 1.7, 0.02), { at: at(0, -0.28, 0) });
  p.add('glow', box(0.035, 0.02, 1.4, 0.004), { at: at(0.2, -0.3, 0), mirror: true });
  for (const z of [-0.6, 0, 0.6]) p.add('steel', cyl(0.07, 0.04, 'y', 0.012, 32), { at: at(0, -0.31, z) });

  // Harness from thorax to abdomen and out to the hips.
  for (const [x, y, r] of [[0.24, 0.36, 0.034], [0.32, 0.26, 0.028], [0.34, 0.16, 0.022]]) {
    p.add('rubber', hose([[x * 0.9, y - 0.06, -1.35], [x, y, -1.62], [x * 1.12, y + 0.05, -1.85], [x, y + 0.02, -2.08], [x * 0.8, y - 0.04, -2.3]], r), { mirror: true });
    p.add('copper', ring(r * 0.7, r * 1.35, 0.045, 'z'), { at: at(x, y, -1.64), mirror: true });
  }
  for (const z of [BL, 0, -BL]) for (const d of [-0.075, 0.075]) {
    p.add('rubber', hose([[0.5, 0.26, z + d], [0.66, 0.32, z + d], [0.8, 0.3, z + d * 0.8], [0.88, 0.2, z + d * 0.7]], 0.018), { mirror: true });
  }

  // LiDAR pedestal and antennas.
  p.add('dark', cyl(0.27, 0.07, 'y', 0.02, 48, 0.23), { at: at(0, 0.755, -0.18) });
  p.add('copper', ring(0.17, 0.215, 0.02), { at: at(0, 0.795, -0.18) });
  boltCircle(p, 'steel', { r: 0.235, n: 12, h: 0.775, size: 0.012, center: [0, 0, -0.18] });
  for (const [z, h, x] of [[-1.02, 0.95, 0.3], [-1.16, 0.6, 0.34]]) {
    p.add('dark', cyl(0.036, 0.09, 'y', 0.01, 24), { at: at(x, 0.54, z, -0.3, 0, -0.18), mirror: true });
    p.add('steel', cyl(0.008, h, 'y', 0.001, 10, 0.004), { at: at(x + Math.sin(0.18) * h / 2, 0.54 + h * 0.47, z - h * 0.145, -0.3, 0, -0.18), mirror: true });
    p.add('heat', cyl(0.012, 0.035, 'y', 0.004, 12), { at: at(x + Math.sin(0.18) * h, 0.54 + h * 0.94, z - h * 0.29, -0.3, 0, -0.18), mirror: true });
  }
  return p;
}

// ---- LiDAR rotor ---------------------------------------------------------------

function lidar() {
  const p = new Part();
  p.add('dark', cyl(0.165, 0.04, 'y', 0.01, 48));
  p.add('glass', cyl(0.155, 0.13, 'y', 0.006, 48), { at: at(0, 0.08, 0) });
  p.add('glow', ring(0.15, 0.158, 0.012), { at: at(0, 0.045, 0) });
  p.add('armor', cyl(0.165, 0.05, 'y', 0.018, 48, 0.14), { at: at(0, 0.165, 0) });
  p.add('dark', cyl(0.07, 0.02, 'y', 0.006, 32), { at: at(0, 0.195, 0) });
  for (const s of [-1, 1]) {
    p.add('dark', box(0.13, 0.12, 0.03, 0.01), { at: at(0, 0.08, s * 0.145) });
    for (const x of [-0.035, 0.035]) {
      p.add('steel', ring(0.017, 0.028, 0.02, 'z'), { at: at(x, 0.08, s * 0.165) });
      p.add('eye', cyl(0.016, 0.014, 'z', 0.003, 20), { at: at(x, 0.08, s * 0.163) });
    }
  }
  return p;
}

// ---- abdomen --------------------------------------------------------------------
// Local origin = articulation behind the thorax; the hull extends along -Z.

function abdomen() {
  const p = new Part();
  const S = hull([
    [-2.0, 0.2, 0.18, 0.16], [-1.78, 0.42, 0.38, 0.14], [-1.4, 0.62, 0.56, 0.1], [-0.9, 0.7, 0.62, 0.06],
    [-0.45, 0.58, 0.5, 0.03], [-0.12, 0.34, 0.28, 0],
  ]);
  p.add('frame', hullCore(S, { inset: 0.02, belly: 0.72 }));

  // Bellows neck.
  for (let i = 0; i < 6; i++) p.add(i % 2 ? 'rubber' : 'dark', ring(0.05, i % 2 ? 0.19 : 0.225, 0.045, 'z', 0.012), { at: at(0, 0.06, 0.16 - i * 0.05) });

  // Overlapping tergites, like the segmented back of an arthropod.
  const segs = [[-0.56, -0.16, 0.1], [-1.0, -0.6, 0.06], [-1.44, -1.04, 0.06], [-1.86, -1.48, 0.12]];
  segs.forEach(([a, b, c], i) => {
    const side = (v) => p.add('armor', panel(S, {
      u: [a, b], v, cut: [i === 3 ? 0.2 : 0.09, i === 0 ? 0.16 : 0.03, 0.03, c], skew: [-0.09, -0.09], thick: 0.055, bevel: 0.014, lift: 0,
    }), { mirror: true });
    side([0.14, 0.8]);
    p.add('carbon', panel(S, { u: [a - 0.05, b - 0.05], v: [0.85, 1.15], cut: 0.05, thick: 0.065, bevel: 0.014 }));
    p.add('glow', panel(S, { u: [a - 0.026, a - 0.012], v: [0.2, 0.78], cut: 0, skew: [-0.09, -0.09], thick: 0.012, bevel: 0.002, nu: 2 }), { mirror: true });
    p.add('steel', cyl(0.017, 0.014, 'y', 0.004, 6), { at: onHull(S, b - 0.09, 0.3, 0.058), crease: 0.3, mirror: true });
    p.add('steel', cyl(0.017, 0.014, 'y', 0.004, 6), { at: onHull(S, b - 0.15, 0.7, 0.058), crease: 0.3, mirror: true });
  });
  // Power-cell gauge down the middle.
  for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) {
    const u = segs[i][0] + 0.03 + k * 0.095;
    p.add('glow', panel(S, { u: [u, u + 0.06], v: [0.94, 1.06], cut: 0.012, thick: 0.069, bevel: 0.003, nu: 2, nv: 2 }));
  }
  p.add('decal', decal(S, { u: [-0.74, -0.9], v: [0.42, 0.62], rect: DECALS.num, lift: 0.057 }), { keepUV: true });
  p.add('decal', decal(S, { u: [-0.9, -0.74], v: [1.58, 1.38], rect: DECALS.num, lift: 0.057 }), { keepUV: true });
  p.add('decal', decal(S, { u: [-1.18, -1.36], v: [0.42, 0.6], rect: DECALS.emblem, lift: 0.057 }), { keepUV: true });
  p.add('decal', decal(S, { u: [-1.36, -1.18], v: [1.58, 1.4], rect: DECALS.emblem, lift: 0.057 }), { keepUV: true });

  // Radiators along the flanks: heat glow behind a fin stack.
  const w = (z) => S.dims(z)[0];
  p.add('heat', hose([-1.5, -1.2, -0.9, -0.6].map((z) => [w(z) - 0.005, S.dims(z)[2] - 0.05, z]), 0.03), { mirror: true });
  for (let i = 0; i < 19; i++) {
    const z = -1.56 + i * 0.055, y = S.dims(z)[2] - 0.05;
    p.add('steel', box(0.13, 0.17, 0.014, 0.004), { at: at(w(z) + 0.005, y, z), mirror: true });
  }
  for (const dy of [0.085, -0.085]) {
    p.add('dark', hose([-1.62, -1.2, -0.9, -0.52].map((z) => [w(z) + 0.05, S.dims(z)[2] - 0.05 + dy, z]), 0.02), { mirror: true });
  }

  // Reactor port at the tail.
  const tail = [0, 0.16, -2.0];
  const T = (dz) => at(tail[0], tail[1], tail[2] + dz);
  p.add('dark', ring(0.13, 0.24, 0.14, 'z', 0.02), { at: T(0.02) });
  p.add('copper', ring(0.115, 0.15, 0.05, 'z', 0.01), { at: T(-0.05) });
  p.add('glow', cyl(0.115, 0.03, 'z', 0.004), { at: T(-0.0) });
  p.add('dark', cyl(0.05, 0.08, 'z', 0.012), { at: T(-0.03) });
  for (let i = 0; i < 6; i++) p.add('dark', box(0.022, 0.24, 0.03, 0.004), { at: at(0, 0.16, -2.045, 0, 0, (i / 6) * Math.PI) });
  boltCircle(p, 'steel', { r: 0.19, n: 10, h: -0.05, size: 0.012, axis: 'z', center: tail });
  // Heat-shield fins flanking it.
  for (const [a, s] of [[0.6, 1], [1.25, 0.82]]) {
    const f = plate([[0, 0], [0.34, 0.05], [0.42, 0.13], [0.1, 0.15], [-0.12, 0.1]], 0.025, 0.007);
    f.rotateY(Math.PI / 2);
    p.add('dark', f, { at: at(Math.cos(a) * 0.36, 0.16 + Math.sin(a) * 0.34, -1.72, 0, 0, a - Math.PI / 2, s), mirror: true });
  }
  return p;
}

// ---- head ---------------------------------------------------------------------
// Local origin = neck joint at the front of the thorax.

function lensUnit(p, m, r) {
  const put = (mat, g, dz = 0) => p.add(mat, g, { at: m.clone().multiply(at(0, 0, dz)), mirror: true });
  put('dark', ring(r * 0.86, r * 1.3, r * 0.9, 'z', r * 0.12), -r * 0.1);
  put('copper', ring(r * 0.82, r * 0.98, r * 0.2, 'z', r * 0.05), r * 0.34);
  put('glass', cyl(r * 0.86, r * 0.2, 'z', 0.002), -r * 0.2);
  put('eye', ring(r * 0.46, r * 0.62, r * 0.12, 'z', 0.001), -r * 0.05);
  put('eye', cyl(r * 0.17, r * 0.14, 'z', 0.001, 20), -r * 0.05);
  put('steel', ring(r * 0.66, r * 0.84, r * 0.16, 'z', 0.002), 0);
  const dome = [];
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI / 2; dome.push([Math.cos(a) * r * 0.84, Math.sin(a) * r * 0.42]); }
  dome[10][0] = 0;
  put('lens', lathe(dome, 'z', 32), r * 0.18);
}

function head() {
  const p = new Part();
  const S = hull([[-0.08, 0.26, 0.2, 0], [0.12, 0.39, 0.27, 0], [0.42, 0.41, 0.26, -0.01], [0.68, 0.33, 0.19, -0.03], [0.86, 0.22, 0.1, -0.05]]);
  p.add('dark', hullCore(S, { inset: 0.015, belly: 0.85, keel: 0.7 }));
  for (let i = 0; i < 4; i++) p.add(i % 2 ? 'dark' : 'rubber', ring(0.05, i % 2 ? 0.2 : 0.17, 0.045, 'z', 0.012), { at: at(0, 0, -0.2 + i * 0.045) });

  const both = (mat, o) => p.add(mat, panel(S, { thick: 0.032, bevel: 0.01, sink: 0.03, ...o }), { mirror: true });
  both('armor', { u: [-0.02, 0.42], v: [0.12, 0.84], cut: [0.08, 0.04, 0.03, 0.06], skew: [0.02, 0.1] });
  p.add('armor', panel(S, { u: [0.07, 0.6], v: [0.9, 1.1], cut: [0.02, 0.025, 0.025, 0.02], thick: 0.042, bevel: 0.01 }));
  p.add('copper', panel(S, { u: [0.2, 0.38], v: [0.97, 1.03], cut: 0, thick: 0.048, bevel: 0.003 }));
  both('glow', { u: [0.06, 0.36], v: [0.2, 0.235], cut: 0, thick: 0.036, bevel: 0.002 });
  // Wrap-around visor carrying the eye cluster.
  p.add('glass', panel(S, { u: [0.47, 0.845], v: [0.1, 1.9], cut: [0.03, 0.06, 0.06, 0.03], thick: 0.028, bevel: 0.01, nu: 14, nv: 40 }));
  both('armor', { u: [0.475, 0.75], v: [0.64, 0.86], cut: [0.02, 0.09, 0.03, 0.02], thick: 0.05, bevel: 0.01 }); // brow

  // Eight eyes in a spider's arrangement: two principal, six secondary.
  lensUnit(p, at(0.115, -0.005, 0.9, -0.08, 0.1, 0), 0.088);
  lensUnit(p, at(0.29, 0.02, 0.79, -0.1, 0.62, 0), 0.06);
  lensUnit(p, at(0.09, 0.128, 0.835, -0.5, 0.1, 0), 0.034);
  lensUnit(p, at(0.42, 0.055, 0.56, -0.12, 1.2, 0), 0.042);

  // Chin: sensor bar + headlights.
  p.add('armor', plate([[-0.2, 0.05], [0.2, 0.05], [0.24, 0], [0.13, -0.075], [-0.13, -0.075], [-0.24, 0]], 0.24, 0.018), { at: at(0, -0.155, 0.7, 0.18, 0, 0) });
  p.add('eye', box(0.1, 0.018, 0.02, 0.004), { at: at(0.075, -0.17, 0.822, 0.18, 0, 0), mirror: true });

  // Chelicera sockets.
  p.add('steel', cyl(0.055, 0.09, 'x', 0.012, 32), { at: at(0.2, -0.17, 0.52), mirror: true });
  return p;
}

// Folding manipulator, hinged at its origin, pointing forwards.
function chelicera() {
  const p = new Part();
  p.add('copper', ring(0.028, 0.06, 0.1, 'x', 0.008), {});
  p.add('dark', plate([[-0.03, -0.045], [0.2, -0.06], [0.3, -0.03], [0.3, 0.025], [0.2, 0.05], [-0.03, 0.045]], 0.06, 0.012), { at: at(0, 0, 0, 0, -Math.PI / 2, 0) });
  p.add('armor', plate([[0.04, 0.0], [0.2, -0.005], [0.26, 0.03], [0.2, 0.066], [0.04, 0.06]], 0.082, 0.012), { at: at(0, 0, 0, 0, -Math.PI / 2, 0) });
  p.add('steel', cyl(0.032, 0.085, 'x', 0.008, 24), { at: at(0, 0, 0.3) });
  for (const s of [-1, 1]) {
    const c = splineShape([[0.27, 0.045], [0.37, 0.05], [0.46, 0.0], [0.5, -0.1], [0.42, -0.04], [0.36, -0.025], [0.28, -0.04]]);
    p.add('dark', plate(c, 0.028, 0.007), { at: at(s * 0.026, 0, 0, 0, -Math.PI / 2, 0) });
  }
  p.add('glow', box(0.014, 0.012, 0.12, 0.003), { at: at(0.043, 0.03, 0.13), mirror: true });
  return p;
}

// ---------------------------------------------------------------------------

export class Hexapod {
  constructor(scene) {
    this.root = new THREE.Object3D();
    scene.add(this.root);

    this.materials = robotMaterials();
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
      const mount = new THREE.Vector3(def.x, MOUNT_Y, def.z);
      const dir = new THREE.Vector3(...def.dir).normalize();
      const leg = new Leg(i, mount, dir, this.materials);
      this.body.add(leg.root);
      this.legs.push(leg);

      const home = mount.clone().addScaledVector(dir, STANCE_REACH);
      this.homeLocal.push(new THREE.Vector2(home.x, home.z));
    }
  }

  _buildBody() {
    const g = new THREE.Group();
    g.add(thorax().build(this.materials));

    this.rotor = lidar().build(this.materials);
    this.rotor.position.set(0, 0.82, -0.18);
    g.add(this.rotor);

    this.abdomen = abdomen().build(this.materials);
    this.abdomen.position.set(0, 0.16, -1.72);
    this.abdomen.rotation.x = 0.1;
    g.add(this.abdomen);

    this.head = head().build(this.materials);
    this.head.position.set(0, 0.12, 1.72);
    g.add(this.head);

    const fang = chelicera().build(this.materials);
    this.chelicerae = [-1, 1].map((s) => {
      const c = fang.clone();
      c.position.set(s * 0.2, -0.17, 0.52);
      c.scale.x = s;
      this.head.add(c);
      return c;
    });
    return g;
  }

  // Secondary motion: purely cosmetic, never touches the leg kinematics.
  update(t, dt, motion) {
    const k = 1 - Math.exp(-5 * dt);
    this.rotor.rotation.y += dt * 7;

    const busy = Math.min(Math.hypot(motion.vx, motion.vz) + Math.abs(motion.omega), 1);
    const look = motion.omega * 0.32 + Math.sin(t * 0.55) * 0.16 * (1 - busy);
    const nod = Math.sin(t * 0.8) * 0.035 + busy * 0.04;
    this.head.rotation.y += (look - this.head.rotation.y) * k;
    this.head.rotation.x += (nod - this.head.rotation.x) * k;

    this.abdomen.rotation.y += (-motion.omega * 0.14 - this.abdomen.rotation.y) * k * 0.6;
    this.abdomen.rotation.x = 0.1 + Math.sin(t * 1.3) * 0.012 + Math.sin(t * 7) * 0.008 * busy;

    this.chelicerae.forEach((c, i) => {
      c.rotation.x = 0.28 + Math.sin(t * 1.7 + i * 1.9) * 0.07;
      c.rotation.y = (i ? -1 : 1) * (0.1 + Math.sin(t * 1.1 + i) * 0.04);
    });

    const pulse = 0.5 + 0.5 * Math.sin(t * 2.1);
    this.materials.glow.emissiveIntensity = 2.6 + pulse * 1.1;
    this.materials.heat.emissiveIntensity = 1.8 + busy * 1.8 + pulse * 0.3;
    for (const leg of this.legs) leg.updateVisuals(dt);
  }
}
