import { Car, CAR_R, CIRCLE_OFF } from './car.js';
import { Traffic, TRAFFIC_R } from './traffic.js';
import { buildWorld, mulberry32, groundAt, EDGE, PITCH, NR, ROAD_MAX } from './world.js';

export const START_TIME = 120;
export const RATING_TIME = { AMAZING: 25, GREAT: 18, GOOD: 12, SLOW: 6 };
export const MAX_WAITING = 8;
export const PICKUP_R = 8, DROP_R = 9.5;
// time pickups lying on the streets: drive through one for extra seconds
export const MAX_CLOCKS = 7, CLOCK_R = 3.4, CLOCK_SECS = 10, CLOCK_BIG_SECS = 20;

export const RANKS = [
  [0, 'LEARNER'], [90, 'STREET RUNNER'], [220, 'HUSTLER'], [400, 'ROAD PRO'], [650, 'LEGEND'], [950, 'KING OF THE CITY'],
];
export const rankFor = (money) => RANKS.reduce((r, [min, name]) => (money >= min ? name : r), RANKS[0][1]);
export const classFor = (dist) => (dist < 180 ? 'short' : dist < 340 ? 'mid' : 'long');

// Everything about a round except drawing. step() returns nothing; read this.events after it.
export class Game {
  constructor(seed = 7) {
    this.world = buildWorld(seed);
    this.rnd = mulberry32(seed * 31 + 5);
    this.car = new Car();
    this.traffic = new Traffic(this.world, 26, seed + 4);
    this.events = [];
    this.state = 'idle'; // idle, countdown, play, over
    this.reset();
  }

  reset() {
    this.car.reset(0, 60, 0);
    this.car.nitro = 0.3;
    this.time = START_TIME;
    this.countdown = 0;
    this.money = 0;
    this.fare = null;
    this.waiting = [];
    this.combo = 0; this.comboT = 0;
    this.driftAcc = 0;
    this.nextPaxId = 1;
    this.stats = { fares: 0, nearMisses: 0, jumps: 0, bestCombo: 0, crashes: 0, bestFare: 0, bailed: 0, biggestAir: 0 };
    for (let i = 0; i < MAX_WAITING; i++) this.spawnPax();
    this.clocks = [];
    this.nextClockId = 1;
    for (let i = 0; i < MAX_CLOCKS; i++) this.spawnClock(30);
  }

  // ---------- time pickups ----------
  // a random spot in a lane of a random street, away from the cab and the other clocks
  spawnClock(minDistFromCar = 70) {
    let x = 0, z = 0;
    for (let i = 0; i < 80; i++) {
      const line = (Math.floor(this.rnd() * (2 * NR + 1)) - NR) * PITCH;
      const along = (this.rnd() * 2 - 1) * ROAD_MAX;
      const lane = (this.rnd() < 0.5 ? -1 : 1) * (2 + this.rnd() * 2.5);
      if (this.rnd() < 0.5) { x = line + lane; z = along; } else { x = along; z = line + lane; }
      if (Math.hypot(x - this.car.x, z - this.car.z) < minDistFromCar) continue;
      if (this.clocks.some((c) => Math.hypot(c.x - x, c.z - z) < 60)) continue;
      if (groundAt(this.world, x, z) !== 0) continue;   // flat road only (no ramps, kerbs or water)
      break;
    }
    const big = this.rnd() < 0.2;
    const clock = { id: this.nextClockId++, x, z, secs: big ? CLOCK_BIG_SECS : CLOCK_SECS, big };
    this.clocks.push(clock);
    this.emit({ type: 'clock-spawn', clock });
    return clock;
  }

  collectClocks() {
    const car = this.car;
    for (let i = this.clocks.length - 1; i >= 0; i--) {
      const c = this.clocks[i];
      if (car.y > 3 || Math.hypot(c.x - car.x, c.z - car.z) > CLOCK_R + 1) continue;
      this.clocks.splice(i, 1);
      this.time += c.secs;
      this.emit({ type: 'clock', clock: c });
      this.spawnClock();
    }
  }

  start() {
    this.reset();
    this.state = 'countdown';
    this.countdown = 3.2;
    this.emit({ type: 'countdown' });
  }

  emit(e) { this.events.push(e); }

  // ---------- fares ----------
  pickSpot(minDistFromCar, exclude) {
    const spots = this.world.spots;
    for (let i = 0; i < 60; i++) {
      const s = spots[Math.floor(this.rnd() * spots.length)];
      if (Math.hypot(s.x - this.car.x, s.z - this.car.z) < minDistFromCar) continue;
      if (exclude && Math.hypot(s.x - exclude.x, s.z - exclude.z) < 90) continue;
      if (this.waiting.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 40)) continue;
      return s;
    }
    return spots[Math.floor(this.rnd() * spots.length)];
  }

  spawnPax() {
    const s = this.pickSpot(45);
    let dest = null;
    for (let i = 0; i < 40; i++) {
      const d = this.world.spots[Math.floor(this.rnd() * this.world.spots.length)];
      const dist = Math.hypot(d.x - s.x, d.z - s.z);
      if (dist >= 90) { dest = d; break; }
    }
    dest = dest || this.world.spots[0];
    const dist = Math.hypot(dest.x - s.x, dest.z - s.z);
    const pax = {
      id: this.nextPaxId++, x: s.x, z: s.z, nx: s.nx, nz: s.nz,
      destX: dest.x, destZ: dest.z, dist, cls: classFor(dist),
      look: Math.floor(this.rnd() * 1e6),
    };
    this.waiting.push(pax);
    this.emit({ type: 'pax-spawn', pax });
    return pax;
  }

  fareValue(dist) { return Math.round(5 + dist * 0.12); }
  parTime(dist) { return dist / 15 + 8; }

  addTip(label, amount, nitro = 0.06) {
    this.comboT = 2.6;
    this.combo = Math.min(99, this.combo + 1);
    this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo);
    const mult = Math.min(5, 1 + (this.combo - 1) * 0.25);
    const pay = this.fare ? Math.round(amount * mult) : 0;
    if (this.fare) this.fare.tips += pay;
    this.car.nitro = Math.min(1, this.car.nitro + nitro);
    this.emit({ type: 'tip', label, amount: pay, combo: this.combo, carrying: !!this.fare });
  }

  // ---------- main step ----------
  step(dt, input) {
    const car = this.car;
    if (this.state === 'countdown') {
      this.countdown -= dt;
      car.step(dt, { steer: 0, gas: 0, brake: 1, boost: false, drift: false }, this.world, null);
      this.traffic.update(dt, car);
      if (this.countdown <= 0) { this.state = 'play'; this.emit({ type: 'go' }); }
      return;
    }
    if (this.state === 'over' || this.state === 'idle') {
      this.traffic.update(dt, car);
      car.step(dt, { steer: 0, gas: 0, brake: 0.6, boost: false, drift: false }, this.world, null);
      return;
    }

    // play
    this.time -= dt;
    if (this.time <= 0) {
      this.time = 0;
      this.state = 'over';
      this.emit({ type: 'over', rank: rankFor(this.money) });
      return;
    }
    this.comboT -= dt;
    if (this.comboT <= 0) this.combo = 0;

    const speed0 = car.speed;
    car.step(dt, input, this.world, (e) => {
      if (e.type === 'crash') {
        if (e.strength > 5) { this.combo = 0; this.stats.crashes++; }
        this.emit({ type: 'crash', strength: e.strength });
      } else if (e.type === 'land') {
        this.emit({ type: 'land', airTime: e.airTime, impact: e.impact });
        if (e.airTime > 0.55) {
          this.stats.jumps++;
          this.stats.biggestAir = Math.max(this.stats.biggestAir, e.airTime);
          const big = e.airTime > 1.3;
          this.addTip(big ? 'BIG AIR' : 'AIR TIME', Math.round(e.airTime * (big ? 14 : 8)), 0.12);
        }
      }
    });

    // water
    if (car.y < -3) {
      this.emit({ type: 'splash', x: car.x, z: car.z });
      this.time = Math.max(1, this.time - 4);
      car.reset(0, EDGE - 18, Math.PI);
      car.nitro = Math.min(car.nitro, 0.2);
      this.combo = 0;
    }

    // traffic
    this.traffic.update(dt, car);
    this.trafficInteract(dt);

    // drift tips
    if (car.drifting) {
      this.driftAcc += dt;
      car.nitro = Math.min(1, car.nitro + 0.1 * dt);
      if (this.driftAcc > 0.7) { this.driftAcc = 0; this.addTip('DRIFT', 1, 0.0); }
    } else this.driftAcc = Math.max(0, this.driftAcc - dt);

    this.collectClocks();

    // fare logic
    if (this.fare) this.updateRide(dt);
    else this.tryPickup();
  }

  trafficInteract(dt) {
    const car = this.car;
    const fx = Math.sin(car.h), fz = Math.cos(car.h);
    for (const t of this.traffic.cars) {
      for (const s of [1, -1]) {
        const cx = car.x + fx * CIRCLE_OFF * s, cz = car.z + fz * CIRCLE_OFF * s;
        const dx = cx - t.x, dz = cz - t.z;
        const rr = CAR_R + TRAFFIC_R;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && Math.abs(car.y) < 2.5) {
          const d = Math.sqrt(d2) || 1e-4;
          const nx = dx / d, nz = dz / d, pen = rr - d;
          car.x += nx * pen * 0.7; car.z += nz * pen * 0.7;
          t.x -= nx * pen * 0.3; t.z -= nz * pen * 0.3;
          const rvx = car.vx - (t.vx || 0), rvz = car.vz - (t.vz || 0);
          const vn = rvx * nx + rvz * nz;
          if (vn < 0) {
            car.vx -= 1.2 * vn * nx * 0.7; car.vz -= 1.2 * vn * nz * 0.7;
            car.vx *= 0.9; car.vz *= 0.9;
            t.hitT = 1.3; t.speed *= 0.2; t.honkT = 0;
            const impact = -vn;
            if (impact > 4 && t.nmT < 0.2) {
              t.nmT = 0.6;
              if (impact > 5) { this.combo = 0; this.stats.crashes++; }
              this.emit({ type: 'crash', strength: impact, traffic: true });
              this.emit({ type: 'traffic-honk', x: t.x, z: t.z });
            }
          }
        }
      }
      // near miss
      if (t.nmT <= 0 && car.speed > 16 && !car.air) {
        const dx = t.x - car.x, dz = t.z - car.z;
        const d = Math.hypot(dx, dz);
        if (d > 3.4 && d < 4.9) {
          const rvx = car.vx - (t.vx || 0), rvz = car.vz - (t.vz || 0);
          const closing = rvx * dx + rvz * dz; // >0 means the traffic car is in the direction we move relative to it
          if (Math.hypot(rvx, rvz) > 13 && closing > 0) {
            t.nmT = 2.2;
            this.stats.nearMisses++;
            this.addTip('NEAR MISS', 3, 0.07);
          }
        }
      }
    }
  }

  tryPickup() {
    const car = this.car;
    if (car.speed > 10 || car.air) return;
    for (const p of this.waiting) {
      if (Math.hypot(p.x - car.x, p.z - car.z) < PICKUP_R) {
        const base = this.fareValue(p.dist);
        this.fare = {
          pax: p, t: 0, base, par: this.parTime(p.dist), tips: 0,
          destX: p.destX, destZ: p.destZ, dist: p.dist,
        };
        this.waiting = this.waiting.filter((q) => q !== p);
        this.emit({ type: 'pickup', pax: p, base });
        this.car.nitro = Math.min(1, this.car.nitro + 0.1);
        this.spawnPax();
        return;
      }
    }
  }

  updateRide(dt) {
    const f = this.fare, car = this.car;
    f.t += dt;
    const d = Math.hypot(f.destX - car.x, f.destZ - car.z);
    f.remaining = d;
    if (d < DROP_R && car.speed < 13 && !car.air) {
      const remain = Math.max(0, f.par - f.t);
      const speedTip = Math.round(f.base * 0.6 * (remain / f.par));
      const rating = remain / f.par > 0.55 ? 'AMAZING' : remain / f.par > 0.25 ? 'GREAT' : remain > 0 ? 'GOOD' : 'SLOW';
      // the passenger's review decides the time you earn back
      const bonusTime = RATING_TIME[rating];
      const total = f.base + speedTip + f.tips;
      this.money += total;
      this.time += bonusTime;
      this.stats.fares++;
      this.stats.bestFare = Math.max(this.stats.bestFare, total);
      this.emit({ type: 'dropoff', pax: f.pax, base: f.base, speedTip, tips: f.tips, total, bonusTime, rating });
      this.fare = null;
      this.car.nitro = Math.min(1, this.car.nitro + 0.15);
      return;
    }
    if (f.t > f.par * 2.2 + 12) {
      this.stats.bailed++;
      this.emit({ type: 'bail', pax: f.pax });
      this.fare = null;
    }
  }
}
