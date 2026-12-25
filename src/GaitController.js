import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Phase-based gait engine.
//
// Each leg cycles through a STANCE phase (foot planted, body slides over it)
// and a SWING phase (foot lifts and reaches forward to the next foothold).
// Stride is computed per-leg from the body's linear + angular velocity so the
// planted foot stays fixed in the world while the body moves & turns.
// Foot height is sampled from the terrain, giving free terrain adaptation.
// ---------------------------------------------------------------------------

export const GAITS = {
  // offsets: per-leg phase (0..1); duty: fraction of cycle spent in stance.
  // Leg order: 0 Rf, 1 Rm, 2 Rr, 3 Lf, 4 Lm, 5 Lr.
  tripod: { duty: 0.5, offsets: [0.0, 0.5, 0.0, 0.5, 0.0, 0.5] },
  ripple: { duty: 0.65, offsets: [0.0, 0.33, 0.66, 0.5, 0.83, 0.16] },
  wave:   { duty: 0.83, offsets: [0.0, 0.66, 0.33, 0.16, 0.5, 0.83] },
};

export class GaitController {
  constructor() {
    this.phase = 0;
    this.gait = 'tripod';
    this.stepHeight = 0.6;
    this.desiredStride = 0.95;
    this.maxCadence = 2.2;
    this.stanceCount = 6;

    this.strides = Array.from({ length: 6 }, () => new THREE.Vector2()); // per-leg, body frame

    this._w = new THREE.Vector3();   // scratch world target
  }

  setGait(name) { if (GAITS[name]) this.gait = name; }

  // body: { posX, posZ, heading, vx, vz, omega }  (vx,vz are body-frame velocity)
  update(dt, hexapod, terrain, body, opts = {}) {
    const { duty, offsets } = GAITS[this.gait];
    const showTargets = !!opts.showTargets;

    const speedLin = Math.hypot(body.vx, body.vz);
    const speedAng = Math.abs(body.omega) * 1.6; // turn contribution
    const effSpeed = speedLin + speedAng;

    // Cadence scales with speed so stride length stays ~constant and the legs
    // freeze when the body stops (no marching in place).
    const cadence = THREE.MathUtils.clamp(effSpeed / this.desiredStride, 0, this.maxCadence);
    this.phase = (this.phase + cadence * dt) % 1;
    const stanceDuration = duty / Math.max(cadence, 1e-3);

    const cosH = Math.cos(body.heading), sinH = Math.sin(body.heading);
    let stance = 0;

    // Coming to a halt: airborne feet are lowered as the body slows, and below
    // walking speed every foot keeps its place instead of creeping back home.
    const moving = effSpeed > 0.02;
    const liftScale = THREE.MathUtils.smoothstep(effSpeed, 0.02, 0.25);
    const blend = 1 - Math.exp(-12 * dt);

    for (let i = 0; i < hexapod.legs.length; i++) {
      const leg = hexapod.legs[i];
      const home = hexapod.homeLocal[i]; // body-frame XZ (Vector2)

      // Per-leg ground velocity (body frame) including rotation about Y:
      //   v_i = (vx + omega*z, vz - omega*x)
      const velX = body.vx + body.omega * home.y;
      const velZ = body.vz - body.omega * home.x;
      const stride = this.strides[i];
      if (moving) {
        stride.x += (velX * stanceDuration - stride.x) * blend;
        stride.y += (velZ * stanceDuration - stride.y) * blend;
      }

      // Phase -> offset factor along the stride (front:+0.5 ... back:-0.5).
      const lp = (this.phase + offsets[i]) % 1;
      let factor, lift;
      if (lp < duty) {                       // STANCE: sweep front -> back
        const t = lp / duty;
        factor = 0.5 - t;
        lift = 0;
      } else {                               // SWING: return back -> front + arc
        const t = (lp - duty) / (1 - duty);
        factor = -0.5 + t;
        lift = Math.sin(Math.PI * t) * this.stepHeight * liftScale;
      }

      // Foot position in body frame, then rotate by heading into the world.
      const fxLocal = home.x + stride.x * factor;
      const fzLocal = home.y + stride.y * factor;
      const worldX = body.posX + (fxLocal * cosH + fzLocal * sinH);
      const worldZ = body.posZ + (-fxLocal * sinH + fzLocal * cosH);
      const groundY = terrain.height(worldX, worldZ);

      this._w.set(worldX, groundY + lift, worldZ);
      leg.solveIK(this._w);
      leg.swinging = lift > 0.01;
      if (!leg.swinging) stance++;

      if (leg.marker) {
        leg.marker.position.set(worldX, groundY + 0.02, worldZ);
        leg.marker.visible = showTargets;
        leg.marker.material.color.setHex(leg.swinging ? 0xf6a35c : 0x4fd1c5);
      }
    }
    this.stanceCount = stance;
  }
}
