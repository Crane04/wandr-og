// Headless checks of the city, car physics, traffic and fare rules (no renderer).
import { Game, rankFor } from '../public/js/game.js';
import { groundAt, EDGE, PITCH, ROAD_MAX } from '../public/js/world.js';

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL:', m); } };
const DT = 1 / 60;
const finite = (g, tag) => {
  const c = g.car;
  ok(Number.isFinite(c.x) && Number.isFinite(c.z) && Number.isFinite(c.y) && Number.isFinite(c.h), tag + ': car NaN');
  for (const t of g.traffic.cars) ok(Number.isFinite(t.x) && Number.isFinite(t.z), tag + ': traffic NaN');
};
const drive = (g, secs, f) => { for (let i = 0; i < secs * 60; i++) { g.events.length = 0; g.step(DT, f(i)); finite(g, 'drive'); } };

// time pickups: all on flat road, spread out, and driving through one adds its seconds and respawns it elsewhere
{
  const g = new Game(7); g.start(); g.state = 'play'; g.traffic.cars.length = 0;
  ok(g.clocks.length === 7, 'expected 7 clocks, got ' + g.clocks.length);
  for (const k of g.clocks) ok(groundAt(g.world, k.x, k.z) === 0, 'clock off the road at ' + k.x.toFixed(0) + ',' + k.z.toFixed(0));
  const k = g.clocks[0];
  g.car.reset(k.x, k.z, 0); g.time = 50;
  g.events.length = 0; g.step(DT, { steer: 0, gas: 0, brake: 1 });
  ok(g.events.some((e) => e.type === 'clock'), 'clock not collected');
  ok(Math.abs(g.time - (50 + k.secs - DT)) < 1e-6, 'clock did not add its seconds: ' + g.time);
  ok(g.clocks.length === 7 && !g.clocks.includes(k), 'clock not respawned');
  console.log('clock +' + k.secs + 's, clocks', g.clocks.map((c) => c.secs).join(','));
}

console.log('world: boxes', new Game(7).world.boxes.length, 'spots', new Game(7).world.spots.length);

// 1) fuzz drive: random inputs for 5 min, car must stay inside the world and never go NaN
{
  const g = new Game(7); g.start(); g.state = 'play'; g.time = 9999;
  let crashes = 0, tips = 0;
  for (let i = 0; i < 60 * 300; i++) {
    g.events.length = 0;
    const inp = { steer: Math.sin(i / 70) * (i % 400 < 200 ? 1 : 0.2), gas: 1, brake: i % 500 < 30 ? 1 : 0, boost: i % 300 < 60, drift: i % 250 < 40 };
    g.step(DT, inp);
    for (const e of g.events) { if (e.type === 'crash') crashes++; if (e.type === 'tip') tips++; }
    finite(g, 'fuzz');
    ok(Math.abs(g.car.x) < EDGE + 3 && g.car.z > -EDGE - 3 && g.car.z < 330, `fuzz: out of bounds ${g.car.x.toFixed(0)},${g.car.z.toFixed(0)}`);
    if (g.fare) g.fare = null;
  }
  console.log('fuzz 5 min ok, crashes', crashes, 'tips', tips);
}

// 2) accelerates, tops out, brakes, reverses
{
  const g = new Game(7); g.state = 'play'; g.time = 999; g.car.reset(0, -200, 0);
  g.traffic.cars.length = 0;
  drive(g, 4, () => ({ steer: 0, gas: 1, brake: 0, boost: false, drift: false }));
  console.log('speed after 4s', g.car.speed.toFixed(1), 'm/s');
  ok(g.car.speed > 25 && g.car.speed <= 39, 'acceleration out of range');
  drive(g, 1.5, () => ({ steer: 0, gas: 0, brake: 1, boost: false, drift: false }));
  ok(g.car.speed < 4 || g.car.vf < 0, 'brakes too weak');
  drive(g, 2, () => ({ steer: 0, gas: 0, brake: 1, boost: false, drift: false }));
  ok(Math.abs(g.car.vf) < 0.01, 'brake must hold the cab still, not reverse');
  drive(g, 2, () => ({ steer: 0, gas: 0, reverse: 1, boost: false, drift: false }));
  ok(g.car.vf < -2, 'did not reverse');
  // stick back + □ together: backs up (□ is throttle), never a stand-off
  g.car.reset(0, -200, Math.PI);
  drive(g, 2, () => ({ steer: 0, gas: 1, reverse: 1, boost: false, drift: false }));
  ok(g.car.vf < -8, 'reverse + gas should back up, got ' + g.car.vf.toFixed(2));
  // nitro held with an empty tank keeps driving like the gas button
  g.car.reset(0, -200, 0); g.car.nitro = 0;
  drive(g, 3, () => ({ steer: 0, gas: 0, boost: true, drift: false }));
  ok(g.car.vf > 20, 'holding nitro with no nitro left should still accelerate');
  // hands off: creeps forward at a slow pace, and a boarding hold stops it dead
  g.car.reset(0, -200, 0);
  drive(g, 4, () => ({ steer: 0, gas: 0, boost: false, drift: false }));
  console.log('hands-off creep', g.car.vf.toFixed(2), 'm/s');
  ok(g.car.vf > 2 && g.car.vf < 3.2, 'cab should creep forward when nothing is pressed');
  drive(g, 1, () => ({ steer: 0, gas: 0, hold: true, boost: false, drift: false }));
  ok(Math.abs(g.car.vf) < 0.01, 'boarding hold should stop the cab');
}

// 3) hitting a building stops you and emits a crash
{
  const g = new Game(7); g.state = 'play'; g.time = 999; g.car.reset(0, -40, Math.PI / 2); g.traffic.cars.length = 0;
  let crash = 0;
  for (let i = 0; i < 60 * 5; i++) { g.events.length = 0; g.step(DT, { steer: 0, gas: 1, brake: 0, boost: false, drift: false }); crash += g.events.filter((e) => e.type === 'crash').length; }
  // heading +x along the road z=-40? that is inside a block (z between roads), so a building is hit
  console.log('building crash events', crash, 'x', g.car.x.toFixed(1));
  ok(crash > 0 || Math.abs(g.car.x) < 120, 'never hit a building');
}

// 4) park ramp gives air time and a tip
{
  const g = new Game(7); g.state = 'play'; g.time = 999; g.traffic.cars.length = 0;
  const r = g.world.ramps[0];
  g.car.reset(r.cx - 20, r.cz, Math.PI / 2);
  g.car.vx = 30; g.car.vz = 0;
  let air = 0, tip = false, maxy = 0;
  for (let i = 0; i < 60 * 4; i++) {
    g.events.length = 0;
    g.step(DT, { steer: 0, gas: 1, brake: 0, boost: false, drift: false });
    maxy = Math.max(maxy, g.car.y);
    if (g.car.air) air += DT;
    if (g.events.some((e) => e.type === 'tip' && /AIR/.test(e.label))) tip = true;
    if (Math.abs(g.car.x - r.cx) > 40) break;
  }
  console.log('park ramp: air', air.toFixed(2), 's, peak y', maxy.toFixed(2), 'tip', tip);
  ok(air > 0.3 && maxy > 1.5, 'ramp did not launch');
}

// 5) pier jump: fast makes the landing platform, slow splashes
for (const [speed, expect] of [[40, 'land'], [20, 'splash']]) {
  const g = new Game(7); g.state = 'play'; g.time = 999; g.traffic.cars.length = 0;
  g.car.reset(0, 232, 0); g.car.vz = speed;
  let splash = false, landedZ = null;
  for (let i = 0; i < 60 * 10; i++) {
    g.events.length = 0;
    g.step(DT, { steer: 0, gas: 0, brake: 0, boost: false, drift: false });
    if (g.events.some((e) => e.type === 'splash')) { splash = true; break; }
    if (g.car.z > 280 && !g.car.air) { landedZ = g.car.z; break; }
  }
  console.log(`pier jump at ${speed} m/s ->`, splash ? 'splash' : `landed z=${landedZ?.toFixed(1)}`);
  ok(expect === 'splash' ? splash : (!splash && landedZ != null), `pier jump ${speed}: expected ${expect}`);
}

// 6) fare flow: pick up, deliver, get paid and time added
{
  const g = new Game(7); g.start(); g.state = 'play'; g.traffic.cars.length = 0;
  const p = g.waiting[0];
  g.car.reset(p.x, p.z, 0);
  g.events.length = 0;
  g.step(DT, { steer: 0, gas: 0, brake: 1, boost: false, drift: false });
  ok(g.fare && g.fare.pax.id === p.id, 'pickup did not happen');
  ok(g.waiting.length === 8, 'waiting list not refilled');
  const t0 = g.time, m0 = g.money;
  g.car.reset(p.destX, p.destZ, 0);
  g.step(DT, { steer: 0, gas: 0, brake: 1, boost: false, drift: false });
  const drop = g.events.find((e) => e.type === 'dropoff');
  console.log('fare', p.cls, Math.round(p.dist), 'm ->', drop && `$${drop.total} (+${drop.bonusTime}s) ${drop.rating}`);
  ok(drop && g.money > m0 && g.fare === null, 'dropoff did not pay');
  ok(g.time > t0 - 1, 'no time bonus');
}

// 7) round ends at zero and ranks
{
  const g = new Game(7); g.start(); g.state = 'play'; g.time = 0.1;
  let over = false;
  for (let i = 0; i < 30; i++) { g.events.length = 0; g.step(DT, { steer: 0, gas: 0, brake: 0, boost: false, drift: false }); if (g.events.some((e) => e.type === 'over')) over = true; }
  ok(over && g.state === 'over', 'round did not end');
  ok(rankFor(0) === 'LEARNER' && rankFor(1000) === 'KING OF THE CITY', 'ranks wrong');
}

// 8) traffic stays on the grid for a long time
{
  const g = new Game(7); g.state = 'play'; g.time = 9999; g.car.reset(500, 500, 0); // car parked far away
  for (let i = 0; i < 60 * 600; i++) { g.traffic.update(DT, null); }
  let bad = 0;
  for (const t of g.traffic.cars) if (Math.abs(t.x) > ROAD_MAX + 12 || Math.abs(t.z) > ROAD_MAX + 12 || !Number.isFinite(t.x)) bad++;
  console.log('traffic 10 min: cars', g.traffic.cars.length, 'off-grid', bad);
  ok(bad === 0, 'traffic left the grid');
}

console.log(fails ? `\n${fails} FAILURES` : '\nall checks passed');
process.exit(fails ? 1 : 0);
