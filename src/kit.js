import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---------------------------------------------------------------------------
// Hard-surface modelling kit.
//
//   hull()   a smooth analytic body surface S(u, v)
//   panel()  an armour plate lying on S: real thickness, bevelled edges,
//            chamfered corners - gaps between plates are actual gaps
//   decal()  a texture patch that follows S
//   loft()   closed skin through a list of rings
//   Part     collects geometry per material and merges it, so a rigid link
//            with hundreds of details costs only a handful of draw calls
// ---------------------------------------------------------------------------

const V3 = THREE.Vector3;
const lerp = THREE.MathUtils.lerp;

// ---- finishing -------------------------------------------------------------

// Box-projected UVs in world units: tiling detail maps stay the same size
// on every part, whatever primitive it came from.
function boxUV(geo, scale = 1) {
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const a = new V3(), b = new V3(), c = new V3(), n = new V3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.crossVectors(b.clone().sub(a), c.clone().sub(a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    [a, b, c].forEach((q, k) => {
      let u, v;
      if (ay >= ax && ay >= az) { u = q.x; v = q.z; } else if (ax >= az) { u = q.z; v = q.y; } else { u = q.x; v = q.y; }
      uv[(i + k) * 2] = u * scale; uv[(i + k) * 2 + 1] = v * scale;
    });
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// Remove zero-area triangles (lathe poles, collapsed corners).
function dropSlivers(geo) {
  const src = {}, out = {}, p = geo.attributes.position;
  for (const [k, a] of Object.entries(geo.attributes)) { src[k] = a; out[k] = []; }
  const a = new V3(), b = new V3(), c = new V3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    if (b.sub(a).cross(c.sub(a)).lengthSq() < 1e-16) continue;
    for (const k in src) { const n = src[k].itemSize; for (let j = i * n; j < (i + 3) * n; j++) out[k].push(src[k].array[j]); }
  }
  const g = new THREE.BufferGeometry();
  for (const k in src) g.setAttribute(k, new THREE.Float32BufferAttribute(out[k], src[k].itemSize));
  return g;
}

export function finish(geo, { crease = 0.55, keepUV = false } = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'uv', 'normal'].includes(k)) g.deleteAttribute(k);
  g.clearGroups();
  g = toCreasedNormals(dropSlivers(g), crease);
  // A zero-length normal becomes NaN in the shader and bloom smears it into black blocks.
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) if (!(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 0.5)) n.setXYZ(i, 0, 1, 0);
  if (!keepUV) boxUV(g);
  return g;
}

// Mirror finished geometry across the YZ plane, keeping the winding valid.
export function mirrorX(geo) {
  const g = geo.clone();
  const swap = (attr, flipX) => {
    const s = attr.itemSize, a = attr.array;
    for (let i = 0; i < attr.count; i += 3) {
      for (let k = 0; k < s; k++) {
        const t = a[(i + 1) * s + k]; a[(i + 1) * s + k] = a[(i + 2) * s + k]; a[(i + 2) * s + k] = t;
      }
    }
    if (flipX) for (let i = 0; i < attr.count; i++) a[i * s] = -a[i * s];
  };
  swap(g.attributes.position, true);
  swap(g.attributes.normal, true);
  swap(g.attributes.uv, false);
  return g;
}

export class Part {
  constructor() { this.bins = {}; }

  _push(mat, g) { (this.bins[mat] ||= []).push(g); return this; }

  add(mat, geo, opts = {}) {
    const g = finish(geo, opts);
    if (opts.at) g.applyMatrix4(opts.at);
    this._push(mat, g);
    if (opts.mirror) this._push(mat, mirrorX(g));
    return this;
  }

  build(materials, { shadow = true } = {}) {
    const group = new THREE.Group();
    for (const [key, list] of Object.entries(this.bins)) {
      const m = new THREE.Mesh(mergeGeometries(list), materials[key]);
      const lit = !materials[key].userData.unlit;
      m.castShadow = shadow && lit;
      m.receiveShadow = lit;
      m.name = key;
      group.add(m);
    }
    return group;
  }
}

// ---- transforms ------------------------------------------------------------

export function at(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  return new THREE.Matrix4().compose(
    new V3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    typeof s === 'number' ? new V3(s, s, s) : new V3(...s),
  );
}

// ---- primitives ------------------------------------------------------------

export const box = (w, h, d, r = 0.02) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.49, h * 0.49, d * 0.49));

function orient(geo, axis) {
  if (axis === 'x') geo.rotateZ(-Math.PI / 2);
  if (axis === 'z') geo.rotateX(Math.PI / 2);
  return geo;
}

// Surface of revolution from [radius, height] pairs listed bottom -> top.
export function lathe(points, axis = 'y', seg = 40) {
  return orient(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg), axis);
}

// Cylinder with chamfered rims. 6 segments = hex bolt head.
export function cyl(r, h, axis = 'y', bevel = 0.012, seg = 40, r2 = r) {
  const b = Math.min(bevel, r * 0.5, h * 0.45), H = h / 2;
  return lathe([[0, -H], [r - b, -H], [r, -H + b], [r2, H - b], [r2 - b, H], [0, H]], axis, seg);
}

export function ring(rIn, rOut, h, axis = 'y', bevel = 0.006, seg = 48) {
  const H = h / 2, b = Math.min(bevel, (rOut - rIn) * 0.4, h * 0.4);
  return lathe([
    [rIn, -H + b], [rIn + b, -H], [rOut - b, -H], [rOut, -H + b],
    [rOut, H - b], [rOut - b, H], [rIn + b, H], [rIn, H - b], [rIn, -H + b],
  ], axis, seg);
}

export function hose(points, r = 0.02, seg = 28) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new V3(...p)));
  return new THREE.TubeGeometry(c, seg, r, 10);
}

// Extruded + bevelled 2D outline in the XY plane, centred on z = 0.
export function plate(shape, depth, bevel = 0.012, holes = []) {
  const s = shape instanceof THREE.Shape ? shape : poly(shape);
  s.holes.push(...holes);
  const core = Math.max(depth - bevel * 2, 0.001);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: core, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel,
    bevelSegments: 1, curveSegments: 14,
  });
  g.translate(0, 0, -core / 2);
  return g;
}

export function poly(pts) { return new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); }
export function splineShape(pts) {
  const s = new THREE.Shape();
  s.moveTo(...pts[0]);
  s.splineThru(pts.slice(1).map((p) => new THREE.Vector2(...p)));
  s.closePath();
  return s;
}

// Two circles joined by their outer tangents: the classic linkage plate.
export function linkShape(r1, r2, L) {
  const a = Math.acos((r1 - r2) / L), s = new THREE.Shape();
  s.absarc(0, 0, r1, a, Math.PI * 2 - a, false);
  s.absarc(L, 0, r2, -a, a, false);
  s.closePath();
  return s;
}
export function circleHole(x, y, r) { const p = new THREE.Path(); p.absarc(x, y, r, 0, Math.PI * 2, true); return p; }
export function polyHole(pts) { const p = new THREE.Path(pts.map(([x, y]) => new THREE.Vector2(x, y))); p.closePath(); return p; }

// Circular pattern of hex bolts. `h` is the height of the seat along `axis`.
export function boltCircle(part, mat, { r, n, h, size = 0.016, axis = 'y', center = [0, 0, 0], phase = 0 }) {
  const flip = Math.sign(h) || 1;
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
    const g = cyl(size, size * 1.1, axis, size * 0.25, 6);
    const o = h + flip * size * 0.4;
    if (axis === 'y') g.translate(c, o, s); else if (axis === 'z') g.translate(c, s, o); else g.translate(o, c, s);
    g.translate(...center);
    part.add(mat, g, { crease: 0.3 });
  }
}

// ---- analytic hull surface ---------------------------------------------------

// Shape-preserving cubic interpolation of keys [[u, a, b, ...], ...].
function track(keys) {
  const n = keys.length, m = keys[0].length;
  const slope = (i, c) => {
    if (i === 0 || i === n - 1) {
      const j = i === 0 ? 0 : n - 2;
      return (keys[j + 1][c] - keys[j][c]) / (keys[j + 1][0] - keys[j][0]);
    }
    const d0 = (keys[i][c] - keys[i - 1][c]) / (keys[i][0] - keys[i - 1][0]);
    const d1 = (keys[i + 1][c] - keys[i][c]) / (keys[i + 1][0] - keys[i][0]);
    return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1);
  };
  return (u) => {
    let i = 0;
    while (i < n - 2 && u > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], t = THREE.MathUtils.clamp((u - keys[i][0]) / h, 0, 1);
    const t2 = t * t, t3 = t2 * t, out = [];
    for (let c = 1; c < m; c++) {
      out.push((2 * t3 - 3 * t2 + 1) * keys[i][c] + (t3 - 2 * t2 + t) * h * slope(i, c)
        + (-2 * t3 + 3 * t2) * keys[i + 1][c] + (t3 - t2) * h * slope(i + 1, c));
    }
    return out;
  };
}

// keys: [z, halfWidth, height, baseY]. Profile runs from the side edge (v = 0)
// over the crown (v = 1) to the opposite edge (v = 2); x > 0 for v < 1.
export function hull(keys, { profile = [[1, -0.12], [1, 0.24], [0.8, 0.64], [0.42, 0.93], [0, 1]], soft = 0.045 } = {}) {
  const k = track(keys);
  const acc = [0];
  for (let i = 1; i < profile.length; i++) {
    acc.push(acc[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  }
  const total = acc[acc.length - 1];
  const raw = (v) => {
    const side = v > 1 ? -1 : 1, d = THREE.MathUtils.clamp(v > 1 ? 2 - v : v, 0, 1) * total;
    let i = 0;
    while (i < profile.length - 2 && d > acc[i + 1]) i++;
    const t = (d - acc[i]) / (acc[i + 1] - acc[i]);
    return [side * lerp(profile[i][0], profile[i + 1][0], t), lerp(profile[i][1], profile[i + 1][1], t)];
  };
  const S = (z, v) => {
    const [w, h, y] = k(z);
    let px = 0, py = 0;
    const N = 7;
    for (let i = 0; i < N; i++) { const q = raw(v + soft * ((i / (N - 1)) * 2 - 1)); px += q[0] / N; py += q[1] / N; }
    return new V3(px * w, y + py * h, z);
  };
  S.dims = k;
  S.range = [keys[0][0], keys[keys.length - 1][0]];
  S.normal = (z, v) => {
    const e = 1e-3;
    const du = S(z + e, v).sub(S(z - e, v)), dv = S(z, v + e).sub(S(z, v - e));
    const n = du.cross(dv).normalize(), [, h, y] = k(z), p = S(z, v);
    if (n.x * p.x + n.y * (p.y - y - h * 0.1) < 0) n.negate();
    return n;
  };
  S.at = (z, v, lift = 0) => S(z, v).addScaledVector(S.normal(z, v), lift);
  return S;
}

// Matrix that stands an object upright (local +Y = normal) on the hull.
export function onHull(S, u, v, lift = 0, spin = 0) {
  const n = S.normal(u, v), p = S.at(u, v, lift);
  const zAxis = new V3(0, 0, 1).addScaledVector(n, -n.z).normalize();
  const m = new THREE.Matrix4().makeBasis(new V3().crossVectors(n, zAxis), n, zAxis);
  return m.multiply(new THREE.Matrix4().makeRotationY(spin)).setPosition(p);
}

function orientOutward(pos, idx, outward) {
  // Vote over all triangles, then flip the whole index if it faces inwards.
  let vote = 0;
  const a = new V3(), b = new V3(), c = new V3();
  for (let i = 0; i < idx.length; i += 3) {
    a.fromArray(pos, idx[i] * 3); b.fromArray(pos, idx[i + 1] * 3); c.fromArray(pos, idx[i + 2] * 3);
    vote += b.sub(a).cross(c.sub(a)).dot(outward(idx[i]));
  }
  if (vote < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
}

const arc = (S, u, v0, v1) => {
  let L = 0, p = S(u, v0);
  for (let i = 1; i <= 12; i++) { const q = S(u, lerp(v0, v1, i / 12)); L += q.distanceTo(p); p = q; }
  return L;
};

// Armour plate. u/v give its rectangle on the hull; `cut` chamfers the corners
// (u0v0, u1v0, u1v1, u0v1) and `skew` slants the two end edges, in world units.
export function panel(S, { u, v, cut = 0.06, skew = [0, 0], thick = 0.05, bevel = 0.014, lift = 0, sink = 0.05, nu = 12, nv = 10 }) {
  const [u0, u1] = u, [v0, v1] = v;
  const c = Array.isArray(cut) ? cut : [cut, cut, cut, cut];
  const Lu = Math.abs(u1 - u0), Lv = arc(S, (u0 + u1) / 2, v0, v1);
  const ramp = (s, a, b) => Math.max(a > 0 ? a - s * Lu : 0, b > 0 ? b - (1 - s) * Lu : 0, 0) / Lv;
  const lo = (s) => ramp(s, c[0], c[1]), hi = (s) => 1 - ramp(s, c[3], c[2]);

  const sb = bevel / Lu;
  const cols = new Set([0, sb, 1 - sb, 1]);
  for (const x of [c[0] / Lu, c[3] / Lu, 1 - c[1] / Lu, 1 - c[2] / Lu]) if (x > sb && x < 1 - sb) cols.add(x);
  for (let i = 1; i < nu; i++) { const s = i / nu; if (![...cols].some((x) => Math.abs(x - s) < 0.02)) cols.add(s); }
  const ss = [...cols].sort((a, b) => a - b), nc = ss.length, nr = nv + 3;

  const pos = [], nrm = [], idx = [];
  const put = (s, t, h) => {
    const uu = lerp(u0, u1, s) + lerp(skew[0], skew[1], s) * t, vv = lerp(v0, v1, t);
    const n = S.normal(uu, vv), p = S(uu, vv).addScaledVector(n, h);
    pos.push(p.x, p.y, p.z); nrm.push(n);
    return nrm.length - 1;
  };
  const grid = [];
  for (let i = 0; i < nc; i++) {
    const s = ss[i], a = lo(s), b = hi(s), tb = Math.min(bevel / Lv, (b - a) * 0.3), col = [];
    for (let j = 0; j < nr; j++) {
      const t = j === 0 ? a : j === nr - 1 ? b : lerp(a + tb, b - tb, (j - 1) / (nr - 3));
      const edge = i === 0 || i === nc - 1 || j === 0 || j === nr - 1;
      col.push([put(s, t, lift + (edge ? thick - bevel : thick)), s, t]);
    }
    grid.push(col);
  }
  for (let i = 0; i < nc - 1; i++) for (let j = 0; j < nr - 1; j++) {
    const a = grid[i][j][0], b = grid[i + 1][j][0], d = grid[i + 1][j + 1][0], e = grid[i][j + 1][0];
    idx.push(a, b, d, a, d, e);
  }
  orientOutward(pos, idx, (i) => nrm[i]);

  // Side walls down towards the hull.
  const loop = [];
  for (let i = 0; i < nc; i++) loop.push(grid[i][0]);
  for (let j = 1; j < nr; j++) loop.push(grid[nc - 1][j]);
  for (let i = nc - 2; i >= 0; i--) loop.push(grid[i][nr - 1]);
  for (let j = nr - 2; j > 0; j--) loop.push(grid[0][j]);
  const low = loop.map(([, s, t]) => put(s, t, lift - sink));
  const mid = new V3();
  loop.forEach(([k]) => mid.add(new V3().fromArray(pos, k * 3)));
  mid.divideScalar(loop.length);
  const wall = [];
  loop.forEach(([k], i) => {
    const j = (i + 1) % loop.length;
    wall.push(k, loop[j][0], low[j], k, low[j], low[i]);
  });
  orientOutward(pos, wall, (i) => new V3().fromArray(pos, i * 3).sub(mid));
  idx.push(...wall);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

// Texture patch hugging the hull; rect = [x, y, w, h] in 0..1 atlas space (y down).
export function decal(S, { u, v, rect = [0, 0, 1, 1], lift = 0.056, nu = 12, nv = 6, turn = 0 }) {
  const pos = [], uv = [], nrm = [], idx = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const s = i / nu, t = j / nv, uu = lerp(u[0], u[1], s), vv = lerp(v[0], v[1], t);
    const n = S.normal(uu, vv), p = S(uu, vv).addScaledVector(n, lift);
    pos.push(p.x, p.y, p.z); nrm.push(n);
    const [a, b] = turn < 0 ? [1 - t, 1 - s] : turn ? [t, 1 - s] : [s, t]; // quarter turns, u pointing down
    uv.push(rect[0] + a * rect[2], 1 - rect[1] - (1 - b) * rect[3]);
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * (nv + 1) + j, b = a + nv + 1;
    idx.push(a, b, b + 1, a, b + 1, a + 1);
  }
  orientOutward(pos, idx, (i) => nrm[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ---- lofted skins -------------------------------------------------------------

export function loft(rings) {
  const n = rings[0].length, pos = [], idx = [], mids = [];
  rings.forEach((r) => {
    const m = r.reduce((a, p) => a.add(p), new V3()).divideScalar(n);
    r.forEach((p) => { pos.push(p.x, p.y, p.z); mids.push(m); });
  });
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) {
    const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n;
    idx.push(a, b, d, a, d, c);
  }
  orientOutward(pos, idx, (i) => new V3().fromArray(pos, i * 3).sub(mids[i]));
  const whole = mids[0].clone().add(mids[mids.length - 1]).multiplyScalar(0.5);
  for (const i of [0, rings.length - 1]) {
    const m = mids[i * n], k = pos.length / 3, cap = [];
    pos.push(m.x, m.y, m.z); mids.push(m);
    for (let j = 0; j < n; j++) cap.push(k, i * n + j, i * n + ((j + 1) % n));
    orientOutward(pos, cap, () => m.clone().sub(whole));
    idx.push(...cap);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

// Closed body under the armour: hull crown on top, chamfered keel below.
export function hullCore(S, { u = S.range, inset = 0.03, belly = 0.6, keel = 0.6, nu = 26, nv = 30 } = {}) {
  const rings = [];
  for (let i = 0; i <= nu; i++) {
    const z = lerp(u[0], u[1], i / nu), [w, h, y] = S.dims(z), r = [];
    for (let j = 0; j <= nv; j++) {
      const p = S((z), (j / nv) * 2);
      r.push(new V3(p.x * (1 - inset / Math.max(w, 0.05)), y + (p.y - y) * (1 - inset / Math.max(h, 0.05)), z));
    }
    const W = w - inset;
    for (const [x, d] of [[-1, 0.55], [-keel, 1], [-keel * 0.4, 1.06], [keel * 0.4, 1.06], [keel, 1], [1, 0.55]]) {
      r.push(new V3(x * W, y - d * belly * h, z));
    }
    rings.push(r);
  }
  return loft(rings);
}
