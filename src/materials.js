import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Robot materials. All detail maps are painted on canvases at start-up, so the
// project ships no image files.
// ---------------------------------------------------------------------------

export const CYAN = 0x35e0ff;
export const AMBER = 0xff8a2b;

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function texture(c, { srgb = false, repeat = 1, tile = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (tile) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

// Height canvas -> tangent-space normal map (wraps at the borders).
function toNormal(c, strength) {
  const { width: w, height: h } = c;
  const src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const [o, g] = canvas(w, h), img = g.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    img.data[i] = (dx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return o;
}

// Blotches + hairline scratches: breaks up reflections so nothing looks like CG plastic.
function grunge(base, blotch, scratches, seed) {
  const S = 512, [c, g] = canvas(S), r = rng(seed);
  g.fillStyle = `rgb(${base},${base},${base})`; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 260; i++) {
    const x = r() * S, y = r() * S, R = 14 + r() * 80, v = r() > 0.5 ? 255 : 0;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      if (x + ox + R < 0 || x + ox - R > S || y + oy + R < 0 || y + oy - R > S) continue;
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, R);
      gr.addColorStop(0, `rgba(${v},${v},${v},${blotch})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr; g.fillRect(x + ox - R, y + oy - R, R * 2, R * 2);
    }
  }
  for (let i = 0; i < scratches; i++) {
    const x = r() * S, y = r() * S, a = r() * Math.PI, L = 10 + r() * 70, v = r() > 0.35 ? 255 : 40;
    g.strokeStyle = `rgba(${v},${v},${v},${0.05 + r() * 0.16})`; g.lineWidth = 0.5 + r() * 0.7;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke();
  }
  return c;
}

// Machined sub-panels, slots and rivets for the exposed inner structure.
function techHeight(seed) {
  const S = 1024, [c, g] = canvas(S), r = rng(seed);
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  const split = (x, y, w, h, d) => {
    if (d > 0 && Math.max(w, h) > 90 && r() > 0.08) {
      const k = 0.3 + r() * 0.4;
      if (w > h) { split(x, y, w * k, h, d - 1); split(x + w * k, y, w * (1 - k), h, d - 1); }
      else { split(x, y, w, h * k, d - 1); split(x, y + h * k, w, h * (1 - k), d - 1); }
      return;
    }
    const v = 118 + Math.floor(r() * 5) * 9, p = 3;
    g.fillStyle = '#2c2c2c'; g.fillRect(x, y, w, h);
    g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + p, y + p, w - p * 2, h - p * 2);
    const kind = r();
    if (kind < 0.24 && w > 46 && h > 30) {
      g.fillStyle = '#303030';
      for (let i = y + 14; i < y + h - 12; i += 11) g.fillRect(x + 14, i, w - 28, 5);
    } else if (kind < 0.42 && w > 60 && h > 60) {
      g.fillStyle = '#c4c4c4'; g.fillRect(x + 16, y + 16, w - 32, h - 32);
      g.fillStyle = '#8c8c8c'; g.fillRect(x + 21, y + 21, w - 42, h - 42);
    }
    g.fillStyle = '#dcdcdc';
    if (w > 34 && h > 34) for (const [a, b] of [[10, 10], [w - 10, 10], [10, h - 10], [w - 10, h - 10]]) {
      g.beginPath(); g.arc(x + a, y + b, 2.6, 0, 7); g.fill();
    }
  };
  split(0, 0, S, S, 6);
  return c;
}

function carbonMaps() {
  const S = 128, n = 8, q = S / n, [c, g] = canvas(S), [hc, hg] = canvas(S);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const warp = ((x + y) >> 1) % 2 === 0; // 2x2 twill
    const paint = (ctx, a, b) => {
      const gr = warp ? ctx.createLinearGradient(x * q, 0, x * q + q, 0) : ctx.createLinearGradient(0, y * q, 0, y * q + q);
      gr.addColorStop(0, a); gr.addColorStop(0.5, b); gr.addColorStop(1, a);
      ctx.fillStyle = gr; ctx.fillRect(x * q, y * q, q, q);
    };
    paint(g, warp ? '#14171a' : '#0c0e10', warp ? '#2c3136' : '#1d2125');
    paint(hg, '#404040', '#c0c0c0');
  }
  return [c, toNormal(hc, 1.2)];
}

// ---- decal atlas -----------------------------------------------------------
// Rects are [x, y, w, h] in 0..1, y measured from the top.
export const DECALS = {
  title: [0, 0, 1, 0.25],
  hazard: [0, 0.25, 0.5, 0.125],
  caution: [0.5, 0.25, 0.5, 0.125],
  emblem: [0, 0.5, 0.25, 0.5],
  data: [0.25, 0.5, 0.5, 0.25],
  arrows: [0.25, 0.75, 0.5, 0.125],
  num: [0.75, 0.5, 0.25, 0.5],
};

function decalAtlas() {
  const W = 2048, H = 1024, [c, g] = canvas(W, H);
  const ink = '#1a222b', hot = '#f0641e', font = '"Bahnschrift","DIN Alternate","Segoe UI",sans-serif';
  g.textBaseline = 'middle';
  // title
  g.fillStyle = ink; g.font = `700 218px ${font}`; g.fillText('HX-06', 36, 138);
  g.fillStyle = hot; g.fillRect(700, 40, 18, 180);
  g.fillStyle = ink; g.font = `600 74px ${font}`; g.fillText('BIONIC HEXAPOD', 752, 84);
  g.font = `400 46px ${font}`; g.fillText('18-DOF  /  TERRAIN ADAPTIVE UNIT', 752, 158);
  for (let i = 0; i < 46; i++) g.fillRect(752 + i * 17, 196, i % 5 ? 4 : 9, 26);
  // hazard
  g.save(); g.beginPath(); g.rect(0, 256, 1024, 128); g.clip();
  g.fillStyle = hot; g.fillRect(0, 256, 1024, 128); g.fillStyle = '#11161b';
  for (let i = -2; i < 14; i++) { g.beginPath(); g.moveTo(i * 96, 384); g.lineTo(i * 96 + 48, 384); g.lineTo(i * 96 + 176, 256); g.lineTo(i * 96 + 128, 256); g.fill(); }
  g.restore();
  // caution
  g.strokeStyle = hot; g.lineWidth = 7; g.strokeRect(1040, 272, 992, 96);
  g.fillStyle = hot; g.font = `700 56px ${font}`; g.fillText('CAUTION', 1066, 322);
  g.fillStyle = ink; g.font = `500 32px ${font}`; g.fillText('ACTUATOR PINCH POINT', 1330, 304); g.fillText('KEEP CLEAR WHILE POWERED', 1330, 340);
  // emblem
  g.translate(256, 768);
  const hex = (r) => { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(Math.cos(i * Math.PI / 3) * r, Math.sin(i * Math.PI / 3) * r); g.closePath(); };
  g.strokeStyle = ink; g.lineWidth = 18; hex(208); g.stroke();
  g.fillStyle = hot; hex(56); g.fill();
  for (let i = 0; i < 6; i++) {
    g.save(); g.rotate(i * Math.PI / 3 + Math.PI / 6); g.beginPath(); g.moveTo(66, -10); g.lineTo(128, -34); g.lineTo(168, 0); g.lineWidth = 14; g.stroke(); g.restore();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  // data block
  g.fillStyle = ink; g.font = `600 44px ${font}`; g.fillText('SERVICE PORT  A-02', 540, 546);
  g.font = `400 32px ${font}`; ['MAX LOAD 24 KG     48 V / 60 A', 'IP67    -40C ... +85C', 'S/N 0092-HX06-2026'].forEach((t, i) => g.fillText(t, 540, 604 + i * 46));
  g.lineWidth = 4; g.strokeRect(520, 516, 760, 228); g.fillRect(1296, 516, 200, 200);
  g.fillStyle = '#dfe5ea'; const r = rng(5);
  for (let y = 0; y < 11; y++) for (let x = 0; x < 11; x++) if (r() > 0.5) g.fillRect(1307 + x * 16, 527 + y * 16, 16, 16);
  // arrows
  g.fillStyle = hot; for (let i = 0; i < 7; i++) { const x = 540 + i * 130; g.beginPath(); g.moveTo(x, 784); g.lineTo(x + 40, 784); g.lineTo(x + 86, 832); g.lineTo(x + 40, 880); g.lineTo(x, 880); g.lineTo(x + 46, 832); g.fill(); }
  // number
  g.fillStyle = ink; g.font = `700 400px ${font}`; g.textAlign = 'center'; g.fillText('06', 1792, 790);
  return texture(c, { srgb: true, tile: false });
}

// ---------------------------------------------------------------------------

export function robotMaterials() {
  const rough = texture(grunge(168, 0.09, 420, 3), { repeat: 0.9 });
  const dirt = texture(grunge(236, 0.05, 160, 11), { repeat: 0.55, srgb: true });
  const metalRough = texture(grunge(150, 0.16, 900, 21), { repeat: 1.4 });
  const tech = texture(toNormal(techHeight(9), 2.2), { repeat: 0.85 });
  const [cc, cn] = carbonMaps();
  const carbonMap = texture(cc, { srgb: true, repeat: 13 }), carbonN = texture(cn, { repeat: 13 });

  const glow = (color, k) => {
    const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: color, emissiveIntensity: k, roughness: 0.4 });
    m.userData.unlit = true;
    return m;
  };

  return {
    // pearl-white ceramic armour
    armor: new THREE.MeshPhysicalMaterial({
      color: 0xd3d9df, map: dirt, metalness: 0.0, roughness: 0.55, roughnessMap: rough,
      clearcoat: 0.55, clearcoatRoughness: 0.22, envMapIntensity: 0.85,
    }),
    // graphite secondary armour
    dark: new THREE.MeshPhysicalMaterial({
      color: 0x20262d, metalness: 0.45, roughness: 0.62, roughnessMap: rough,
      clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 1.1,
    }),
    // exposed machined structure
    frame: new THREE.MeshStandardMaterial({
      color: 0x3b434c, metalness: 0.92, roughness: 0.62, roughnessMap: metalRough,
      normalMap: tech, normalScale: new THREE.Vector2(0.8, 0.8), envMapIntensity: 1.2,
    }),
    carbon: new THREE.MeshPhysicalMaterial({
      map: carbonMap, normalMap: carbonN, normalScale: new THREE.Vector2(0.35, 0.35),
      metalness: 0.35, roughness: 0.5, clearcoat: 0.9, clearcoatRoughness: 0.12, envMapIntensity: 1.1,
    }),
    steel: new THREE.MeshStandardMaterial({ color: 0xa2adb8, metalness: 1, roughness: 0.6, roughnessMap: metalRough, envMapIntensity: 1.2 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xf2f6fa, metalness: 1, roughness: 0.07, envMapIntensity: 1.35 }),
    copper: new THREE.MeshStandardMaterial({ color: 0xf07a2c, metalness: 1, roughness: 0.42, roughnessMap: metalRough, envMapIntensity: 1.3 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0d0f12, metalness: 0, roughness: 0.82 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x04070b, metalness: 0.2, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 }),
    lens: (() => {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0x0a2a38, metalness: 0, roughness: 0.02, clearcoat: 1, clearcoatRoughness: 0.02,
        transparent: true, opacity: 0.32, envMapIntensity: 2.4, depthWrite: false,
      });
      m.userData.unlit = true;
      return m;
    })(),
    decal: (() => {
      const m = new THREE.MeshStandardMaterial({
        map: decalAtlas(), transparent: true, roughness: 0.55, metalness: 0, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      m.userData.unlit = true;
      return m;
    })(),
    glow: glow(CYAN, 3.2),
    glowSoft: glow(CYAN, 1.3),
    eye: glow(0x6ff0ff, 5.5),
    heat: glow(AMBER, 2.6),
  };
}
