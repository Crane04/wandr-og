import { groundAt } from './world.js';

export const CAR_R = 1.15;      // collision circle radius (two circles, front and back)
export const CIRCLE_OFF = 1.3;  // distance of each circle from the centre
const GRAV = 25;

export const TUNE = {
  maxV: 38, boostV: 54, acc: 24, boostAcc: 44, brake: 40, reverseV: 13,
  creepV: 2.8, creepAcc: 3,   // hands off: rolls along at walking-ish pace, like an automatic in drive
  turn: 2.3, grip: 9, driftGrip: 1.9,
};

export class Car {
  constructor() { this.reset(0, 0, 0); }

  reset(x, z, heading) {
    this.gear = 1;                    // 1 drive, -1 reverse: which way the cab creeps when nothing is pressed
    this.x = x; this.z = z; this.y = 0; this.vy = 0; this.lastVy = 0;
    this.h = heading;                 // yaw; forward = (sin h, cos h)
    this.vx = 0; this.vz = 0;
    this.steer = 0;
    this.nitro = 0.3;
    this.air = false; this.airT = 0;
    this.drifting = false; this.boosting = false;
    this.vf = 0; this.vl = 0;         // forward and lateral speed (read only)
    this.roll = 0; this.pitch = 0;
    this.wheel = 0;
    this.slipT = 0;
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get fx() { return Math.sin(this.h); }
  get fz() { return Math.cos(this.h); }

  // inp: { steer:-1..1 (+ = right), gas:0..1, brake:0..1, reverse:0..1, boost:bool, drift:bool }
  // brake only ever stops the cab; reverse brakes if rolling forward, then backs up
  step(dt, inp, world, emit) {
    const T = TUNE;
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    const rx = -fz, rz = fx;      // right-hand vector
    let vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * rx + this.vz * rz;
    const grounded = !this.air;

    // steering smoothing
    this.steer += (inp.steer - this.steer) * Math.min(1, 11 * dt);

    this.boosting = !!(inp.boost && this.nitro > 0.01);
    const maxV = this.boosting ? T.boostV : T.maxV;

    if (grounded) {
      // hold: a rider is climbing in, so the cab brakes to a stop and stays put (no creeping into reverse)
      const hold = !!inp.hold;
      // holding nitro is always full gas: boosted while there's nitro, plain gas once it runs out
      const rev = hold ? 0 : inp.reverse || 0, brk = hold ? 0 : inp.brake || 0;
      const throttle = hold ? 0 : Math.max(inp.gas || 0, inp.boost ? 1 : 0);
      // reverse picks the direction: with stick back held, □ is throttle for backing up, not forward gas
      const gas = rev > 0 ? 0 : throttle;
      if (hold) vf -= Math.sign(vf) * Math.min(Math.abs(vf), T.brake * dt);
      if (gas > 0) {
        const a = (this.boosting ? T.boostAcc : T.acc) * gas;
        vf += a * Math.max(0, 1 - Math.max(0, vf) / maxV) * dt;
        if (vf < 0) vf += T.brake * 0.6 * gas * dt; // gas while rolling backwards brakes first
      }
      if (brk > 0) vf -= Math.sign(vf) * Math.min(Math.abs(vf), T.brake * brk * dt);
      if (gas > 0) this.gear = 1;
      if (rev > 0) this.gear = -1;
      // nothing pressed: creep in the last gear instead of rolling to a stop (brake or a boarding rider stops it)
      if (!gas && !brk && !rev && !hold) {
        const target = T.creepV * this.gear;
        if (this.gear > 0 && vf < target) vf = Math.min(target, vf + T.creepAcc * dt);
        if (this.gear < 0 && vf > target) vf = Math.max(target, vf - T.creepAcc * dt);
      }
      if (rev > 0 && !brk) {
        if (vf > 0.5) vf = Math.max(0, vf - T.brake * rev * dt);
        else vf = Math.max(-T.reverseV * (throttle ? 1.25 : 1), vf - T.acc * (throttle ? 1 : 0.7) * rev * dt);
      }
      if (this.boosting) { this.nitro = Math.max(0, this.nitro - 0.33 * dt); vf += 8 * dt; }
      // passive drag
      vf -= vf * (gas > 0 ? 0.04 : 0.32) * dt;
      if (vf > maxV) vf = Math.max(maxV, vf - 25 * dt);
    } else {
      vf -= vf * 0.02 * dt;
    }

    // handbrake drift
    const handbrake = grounded && inp.drift && Math.abs(vf) > 8;
    // yaw
    const speedFactor = Math.abs(vf) / (Math.abs(vf) + 5) / (1 + Math.abs(vf) / 48);
    let yawRate = -this.steer * T.turn * speedFactor * (vf >= 0 ? 1 : -1) * (grounded ? 1 : 0.15);
    if (handbrake) { yawRate *= 1.55; vf -= vf * 0.35 * dt; }
    this.h += yawRate * dt;

    // lateral grip
    if (grounded) {
      const grip = handbrake ? T.driftGrip : (Math.abs(this.steer) > 0.6 && Math.abs(vf) > 28 ? 5.2 : T.grip);
      vl *= Math.exp(-grip * dt);
    }

    this.drifting = grounded && Math.abs(vl) > 4.6 && Math.abs(vf) > 12;

    // recompose velocity with the new heading (keeps some sideways slide)
    const nfx = Math.sin(this.h), nfz = Math.cos(this.h);
    this.vx = nfx * vf + (-nfz) * vl;
    this.vz = nfz * vf + nfx * vl;

    // integrate and resolve collisions
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.collide(world, emit);

    // vertical
    const gh = groundAt(world, this.x, this.z);
    if (!this.air) {
      if (gh == null || gh < this.y - 0.18) {
        this.air = true; this.airT = 0;
        this.vy = Math.max(this.lastVy, 0);
        if (gh == null && this.y <= 0.01) this.vy = 0;
      } else {
        this.lastVy = (gh - this.y) / Math.max(dt, 1e-4);
        if (this.lastVy > 20) this.lastVy = 20;
        this.y = gh;
      }
    }
    if (this.air) {
      this.vy -= GRAV * dt;
      this.y += this.vy * dt;
      this.airT += dt;
      if (gh != null && this.y <= gh) {
        const impact = -this.vy;
        const t = this.airT;
        this.y = gh; this.vy = 0; this.air = false; this.airT = 0; this.lastVy = 0;
        if (emit) emit({ type: 'land', airTime: t, impact });
        if (impact > 6) { this.vx *= 0.97; this.vz *= 0.97; }
      }
    }

    // visual-only body motion
    const nvf = this.vx * nfx + this.vz * nfz;
    const nvl = this.vx * (-nfz) + this.vz * nfx;
    const rollTarget = THREE_clamp(-(this.steer * nvf) * 0.0045 - nvl * 0.012, -0.22, 0.22);
    this.roll += (rollTarget - this.roll) * Math.min(1, 8 * dt);
    const pitchTarget = this.air ? THREE_clamp(this.vy * 0.03, -0.35, 0.35) : (this.lastVy > 0.5 ? -Math.atan(this.lastVy / Math.max(8, nvf)) * 0.8 : 0);
    this.pitch += (pitchTarget - this.pitch) * Math.min(1, 6 * dt);
    this.wheel += nvf * dt / 0.38;
    this.vf = nvf; this.vl = nvl;
  }

  collide(world, emit) {
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    let worst = 0;
    for (const s of [1, -1]) {
      for (let iter = 0; iter < 2; iter++) {
        const cx = this.x + fx * CIRCLE_OFF * s, cz = this.z + fz * CIRCLE_OFF * s;
        let hit = null;
        for (const b of world.boxes) {
          if (this.y > b.h - 0.1) continue;
          const px = Math.max(b.x0, Math.min(cx, b.x1)), pz = Math.max(b.z0, Math.min(cz, b.z1));
          let dx = cx - px, dz = cz - pz;
          let d2 = dx * dx + dz * dz;
          if (d2 >= CAR_R * CAR_R) continue;
          let nx, nz, pen;
          if (d2 < 1e-8) {
            // centre inside the box: push out along the shortest side
            const l = cx - b.x0, r = b.x1 - cx, t = cz - b.z0, bo = b.z1 - cz;
            const m = Math.min(l, r, t, bo);
            if (m === l) { nx = -1; nz = 0; } else if (m === r) { nx = 1; nz = 0; } else if (m === t) { nx = 0; nz = -1; } else { nx = 0; nz = 1; }
            pen = m + CAR_R;
          } else { const d = Math.sqrt(d2); nx = dx / d; nz = dz / d; pen = CAR_R - d; }
          if (!hit || pen > hit.pen) hit = { nx, nz, pen };
        }
        for (const c of world.circles) {
          if (c.kind === 'tree' && this.y > 3) continue;
          const dx = cx - c.x, dz = cz - c.z;
          const rr = CAR_R + c.r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2) || 1e-4;
          const pen = rr - d;
          if (!hit || pen > hit.pen) hit = { nx: dx / d, nz: dz / d, pen };
        }
        if (!hit) break;
        this.x += hit.nx * hit.pen; this.z += hit.nz * hit.pen;
        const vn = this.vx * hit.nx + this.vz * hit.nz;
        if (vn < 0) {
          const impact = -vn;
          this.vx -= (1.25) * vn * hit.nx; this.vz -= (1.25) * vn * hit.nz;
          const k = 1 - Math.min(0.4, impact * 0.022);
          this.vx *= k; this.vz *= k;
          worst = Math.max(worst, impact);
        }
      }
    }
    if (worst > 3 && emit) emit({ type: 'crash', strength: worst });
  }
}

function THREE_clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
