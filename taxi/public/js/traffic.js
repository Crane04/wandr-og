import { PITCH, ROAD_MAX, LANE_OFFS, mulberry32, roadCoords } from './world.js';

export const TRAFFIC_R = 1.7;
const TYPES = ['sedan', 'sedan', 'hatch', 'van', 'sedan', 'hatch'];
const COLORS = [0xd23b3b, 0x2f6fd6, 0xf2f2f2, 0x2b2b30, 0x3ba66b, 0x8a5bd0, 0xe27a2e, 0x9aa3ad, 0x1f9aa6];

// Cars on rails: they follow lanes on the road grid, turn at junctions, slow for cars ahead.
export class Traffic {
  constructor(world, count = 26, seed = 11) {
    this.world = world;
    this.rnd = mulberry32(seed);
    this.cars = [];
    this.nextId = 1;
    for (let i = 0; i < count; i++) this.spawn();
  }

  spawn() {
    const rnd = this.rnd, rc = roadCoords();
    for (let tries = 0; tries < 40; tries++) {
      const axis = rnd() < 0.5 ? 'x' : 'z';
      const roadC = rc[Math.floor(rnd() * rc.length)];
      const dirSign = rnd() < 0.5 ? -1 : 1;
      const along = (rnd() * 2 - 1) * (ROAD_MAX - 10);
      const laneMag = LANE_OFFS[Math.floor(rnd() * 2)];
      const c = { id: this.nextId++, axis, roadC, dirSign, along, laneMag, speed: 0, hitT: 0, nmT: 0, honkT: 0 };
      c.lat = this.laneLat(c);
      this.place(c);
      if (this.cars.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 12)) continue;
      c.target = 9 + rnd() * 8;
      c.speed = c.target;
      c.color = COLORS[Math.floor(rnd() * COLORS.length)];
      c.type = TYPES[Math.floor(rnd() * TYPES.length)];
      c.h = this.heading(c);
      c.nextC = this.nextCoord(c);
      this.cars.push(c);
      return c;
    }
    return null;
  }

  laneLat(c) { return c.axis === 'x' ? c.roadC - c.dirSign * c.laneMag : c.roadC + c.dirSign * c.laneMag; }
  heading(c) { return c.axis === 'x' ? (c.dirSign > 0 ? Math.PI / 2 : -Math.PI / 2) : (c.dirSign > 0 ? 0 : Math.PI); }
  place(c) { if (c.axis === 'x') { c.x = c.along; c.z = c.lat; } else { c.z = c.along; c.x = c.lat; } }
  nextCoord(c) {
    const a = c.along;
    return c.dirSign > 0 ? (Math.floor(a / PITCH + 1e-6) + 1) * PITCH : (Math.ceil(a / PITCH - 1e-6) - 1) * PITCH;
  }

  update(dt, player) {
    const rnd = this.rnd;
    for (const c of this.cars) {
      c.nmT -= dt; c.honkT -= dt;
      // look ahead for a car to follow
      let limit = c.target;
      const fx = c.axis === 'x' ? c.dirSign : 0, fz = c.axis === 'z' ? c.dirSign : 0;
      const others = this.cars.concat(player ? [{ x: player.x, z: player.z, speed: player.speed, isPlayer: true }] : []);
      for (const o of others) {
        if (o === c) continue;
        const dx = o.x - c.x, dz = o.z - c.z;
        const ahead = dx * fx + dz * fz;
        const lat = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 11 && lat < 2.6) {
          const gap = ahead - 4.2;
          limit = Math.min(limit, gap < 1 ? 0 : Math.min(o.speed || 0, gap * 1.5));
        }
      }
      if (c.hitT > 0) { c.hitT -= dt; limit = 0; }
      if (c.speed < limit) c.speed = Math.min(limit, c.speed + 7 * dt);
      else c.speed = Math.max(limit, c.speed - 26 * dt);

      c.along += c.dirSign * c.speed * dt;
      c.lat += (this.laneLat(c) - c.lat) * Math.min(1, 5 * dt);

      // junction
      if ((c.dirSign > 0 && c.along >= c.nextC) || (c.dirSign < 0 && c.along <= c.nextC)) this.junction(c, rnd);

      this.place(c);
      const th = this.heading(c);
      let dh = th - c.h;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      c.h += dh * Math.min(1, 7 * dt);
      c.vx = Math.sin(c.h) * c.speed; c.vz = Math.cos(c.h) * c.speed;
    }
  }

  junction(c, rnd) {
    const J = c.nextC;            // coordinate of the crossing road, along our axis
    const ok = (v) => Math.abs(v) <= ROAD_MAX + 1e-6;
    const options = [];
    if (ok(J + c.dirSign * PITCH)) options.push({ t: 'straight', w: 0.55 });
    // turning onto the crossing road: its along-axis is our roadC
    for (const nd of [-1, 1]) if (ok(c.roadC + nd * PITCH)) options.push({ t: 'turn', nd, w: 0.225 });
    if (!options.length) { c.dirSign = -c.dirSign; c.nextC = this.nextCoord(c); return; }
    let r = rnd() * options.reduce((s, o) => s + o.w, 0), pick = options[0];
    for (const o of options) { r -= o.w; if (r <= 0) { pick = o; break; } }
    if (pick.t === 'straight') { c.nextC = J + c.dirSign * PITCH; return; }
    // turn: swap axis, keep the world position continuous
    const oldRoadC = c.roadC, newAlong = c.lat;
    c.axis = c.axis === 'x' ? 'z' : 'x';
    c.roadC = J;
    c.lat = J;
    c.along = newAlong;
    c.dirSign = pick.nd;
    c.nextC = oldRoadC + pick.nd * PITCH;
  }
}
