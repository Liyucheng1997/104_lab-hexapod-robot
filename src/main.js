import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Terrain } from './Terrain.js';
import { Hexapod } from './Hexapod.js';
import { GaitController } from './GaitController.js';

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a1016);
scene.fog = new THREE.FogExp2(0x0a1016, 0.011);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('app').appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(8, 6, 10);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 4;
controls.maxDistance = 40;

// ---------------------------------------------------------------------------
// Lighting
// ---------------------------------------------------------------------------
scene.add(new THREE.HemisphereLight(0x8fb6d8, 0x2a261f, 0.7));

const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
sun.position.set(14, 22, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 80;
const sc = 22;
sun.shadow.camera.left = -sc; sun.shadow.camera.right = sc;
sun.shadow.camera.top = sc; sun.shadow.camera.bottom = -sc;
sun.shadow.bias = -0.0004;
scene.add(sun);
scene.add(sun.target);

const rim = new THREE.DirectionalLight(0x4fd1c5, 0.6);
rim.position.set(-10, 6, -8);
scene.add(rim);

// ---------------------------------------------------------------------------
// World + robot
// ---------------------------------------------------------------------------
const terrain = new Terrain(scene, { size: 90, seg: 220, seed: 7 });
const robot = new Hexapod(scene);

// World-space foot landing markers.
const markerGeo = new THREE.RingGeometry(0.12, 0.2, 18);
markerGeo.rotateX(-Math.PI / 2);
for (const leg of robot.legs) {
  const m = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color: 0x4fd1c5, transparent: true, opacity: 0.8 }));
  m.visible = false;
  scene.add(m);
  leg.marker = m;
}

const gait = new GaitController();

// ---------------------------------------------------------------------------
// Body state + input
// ---------------------------------------------------------------------------
const body = { posX: 0, posZ: 0, heading: 0, vx: 0, vz: 0, omega: 0 };
const target = { vx: 0, vz: 0, omega: 0 };

let maxSpeed = 1.4;
const opts = { follow: true, adapt: true, showTargets: false };

const keys = {};
window.addEventListener('keydown', (e) => { keys[e.code] = true; });
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

function readInput() {
  const fwd = (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0);
  const turn = (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
  const strafe = (keys['KeyE'] ? 1 : 0) - (keys['KeyQ'] ? 1 : 0);
  target.vz = fwd * maxSpeed;       // body-frame forward = +Z
  target.vx = strafe * maxSpeed * 0.7;
  target.omega = turn * 1.1;
}

// ---------------------------------------------------------------------------
// Body pose: ride height + terrain-following pitch & roll
// ---------------------------------------------------------------------------
let rideHeight = 1.35;
const up = new THREE.Vector3(0, 1, 0);

function updateBodyPose() {
  const cosH = Math.cos(body.heading), sinH = Math.sin(body.heading);
  // Sample terrain under the body footprint to estimate the support plane.
  const sample = (lx, lz) => terrain.height(
    body.posX + (lx * cosH + lz * sinH),
    body.posZ + (-lx * sinH + lz * cosH)
  );
  const front = sample(0, 1.6), back = sample(0, -1.6);
  const left = sample(-1.6, 0), right = sample(1.6, 0);
  const center = (front + back + left + right) / 4;

  const targetY = center + rideHeight;
  robot.root.position.x = body.posX;
  robot.root.position.z = body.posZ;
  robot.root.position.y += (targetY - robot.root.position.y) * 0.15;

  // Desired yaw from heading; pitch/roll from local slope when adaptation on.
  let pitch = 0, roll = 0;
  if (opts.adapt) {
    pitch = Math.atan2(front - back, 3.2);   // nose up on upslope ahead
    roll = Math.atan2(right - left, 3.2);
  }
  const e = robot.root.rotation;
  e.y += (body.heading - e.y) * 0.2;
  e.x += (-pitch * 0.6 - e.x) * 0.1;
  e.z += (roll * 0.6 - e.z) * 0.1;
}

// ---------------------------------------------------------------------------
// UI wiring
// ---------------------------------------------------------------------------
function bindSlider(id, cb) {
  const el = document.getElementById(id);
  const out = document.getElementById(id + 'V');
  const apply = () => { out.textContent = (+el.value).toFixed(2); cb(+el.value); };
  el.addEventListener('input', apply); apply();
}
bindSlider('speed', (v) => maxSpeed = v);
bindSlider('lift', (v) => gait.stepHeight = v);
bindSlider('stride', (v) => gait.desiredStride = v);
bindSlider('ride', (v) => rideHeight = v);

document.querySelectorAll('#gait button').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('#gait button').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    gait.setGait(b.dataset.g);
  });
});

document.querySelectorAll('#toggles button').forEach((b) => {
  b.addEventListener('click', () => {
    const t = b.dataset.t;
    opts[t] = !opts[t];
    b.classList.toggle('active', opts[t]);
  });
});

document.getElementById('regen').addEventListener('click', () => terrain.regenerate());

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
const camFollow = new THREE.Vector3();
let fps = 60, fpsT = 0, fpsN = 0;

const sVel = document.getElementById('sVel');
const sHead = document.getElementById('sHead');
const sGround = document.getElementById('sGround');
const sStance = document.getElementById('sStance');
const sFps = document.getElementById('sFps');

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  readInput();
  // Smoothly approach the commanded velocity.
  const k = 1 - Math.exp(-8 * dt);
  body.vx += (target.vx - body.vx) * k;
  body.vz += (target.vz - body.vz) * k;
  body.omega += (target.omega - body.omega) * k;

  // Integrate world position from body-frame velocity + heading.
  body.heading += body.omega * dt;
  const cosH = Math.cos(body.heading), sinH = Math.sin(body.heading);
  body.posX += (body.vx * cosH + body.vz * sinH) * dt;
  body.posZ += (-body.vx * sinH + body.vz * cosH) * dt;

  updateBodyPose();
  robot.root.updateMatrixWorld(true); // legs need fresh matrices for IK
  gait.update(dt, robot, terrain, body, opts);

  // Camera follow.
  if (opts.follow) {
    camFollow.set(body.posX, robot.root.position.y + 0.5, body.posZ);
    controls.target.lerp(camFollow, 0.08);
  }
  controls.update();

  // Keep the sun's shadow frustum on the robot.
  sun.position.set(body.posX + 14, 22, body.posZ + 8);
  sun.target.position.set(body.posX, 0, body.posZ);

  renderer.render(scene, camera);

  // HUD stats.
  fpsT += dt; fpsN++;
  if (fpsT > 0.5) { fps = Math.round(fpsN / fpsT); fpsT = 0; fpsN = 0; sFps.textContent = fps; }
  sVel.textContent = Math.hypot(body.vx, body.vz).toFixed(2);
  sHead.textContent = Math.round(((body.heading * 180 / Math.PI) % 360 + 360) % 360) + '°';
  sGround.textContent = terrain.height(body.posX, body.posZ).toFixed(2);
  sStance.textContent = gait.stanceCount;
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// hide loader once first frame is ready
const loading = document.getElementById('loading');
requestAnimationFrame(() => {
  loading.style.opacity = '0';
  setTimeout(() => loading.remove(), 600);
});

animate();
