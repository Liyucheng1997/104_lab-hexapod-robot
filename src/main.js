import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createStage } from './Stage.js';
import { Terrain } from './Terrain.js';
import { Hexapod } from './Hexapod.js';
import { GaitController } from './GaitController.js';

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
const scene = new THREE.Scene();

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('app').appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(6.1, 3.2, 8.0);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 2.5;
controls.maxDistance = 40;

const stage = createStage({ renderer, scene, camera });

// ---------------------------------------------------------------------------
// World + robot
// ---------------------------------------------------------------------------
const terrain = new Terrain(scene, { size: 150, seg: 360, seed: 7 });
const robot = new Hexapod(scene);
stage.attachHeadlights(robot.head);

// World-space foot landing markers.
const markerGeo = new THREE.RingGeometry(0.12, 0.2, 18);
markerGeo.rotateX(-Math.PI / 2);
for (const leg of robot.legs) {
  const m = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({
    color: 0x4fd1c5, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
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
  const strafe = (keys['KeyQ'] ? 1 : 0) - (keys['KeyE'] ? 1 : 0); // facing +Z, the robot's left is +X
  target.vz = fwd * maxSpeed;       // body-frame forward = +Z
  target.vx = strafe * maxSpeed * 0.7;
  target.omega = turn * 1.1;
}

// ---------------------------------------------------------------------------
// Body pose: ride height + terrain-following pitch & roll
// ---------------------------------------------------------------------------
let rideHeight = 1.35;
robot.root.rotation.order = 'YXZ'; // heading first, then pitch/roll about the body's own axes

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
  frame(Math.min(clock.getDelta(), 0.05));
}

let time = 0;
function frame(dt) {
  time += dt;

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
  robot.update(time, dt, body);

  // Feed the ground shader: scan origin and foot contacts.
  terrain.uniforms.uTime.value = time;
  terrain.uniforms.uRobot.value.copy(robot.root.position);
  robot.legs.forEach((leg, i) => {
    const f = terrain.uniforms.uFeet.value[i];
    if (leg.swinging) f.w = 1000;                 // airborne: no ring
    else {
      if (f.w > 100) f.w = 0;                     // touchdown
      f.set(leg.footTarget.x, leg.footTarget.y, leg.footTarget.z, Math.min(f.w + dt, 99));
    }
  });

  // Camera follow.
  if (opts.follow) {
    camFollow.set(body.posX, robot.root.position.y + 0.5, body.posZ);
    controls.target.lerp(camFollow, 0.08);
  }
  controls.update();

  stage.update(time, dt, robot.root.position);
  stage.render();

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
  stage.resize(window.innerWidth, window.innerHeight);
});

// hide loader once first frame is ready
const loading = document.getElementById('loading');
requestAnimationFrame(() => {
  loading.style.opacity = '0';
  setTimeout(() => loading.remove(), 600);
});

// Test hook: open index.html#debug to drive frames by hand from the console.
if (location.hash === '#debug') window.__hexapod = { frame, robot, body, terrain, gait, camera, controls, stage, renderer, scene, opts };

animate();
