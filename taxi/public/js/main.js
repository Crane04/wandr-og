import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Game, PICKUP_R, DROP_R, rankFor } from './game.js';
import { EDGE, ROAD_W, ROAD_MAX, PITCH, CURB, roadCoords, PIER_Z0, PIER_Z1, LAND_Z0, LAND_Z1 } from './world.js';
import { buildCity } from './city.js';
import { buildCab, buildTrafficCar, buildPassenger } from './models.js';
import { FX, glowTexture } from './fx.js';
import { roadRoute, routeHeading } from './route.js';
import * as sfx from './audio.js';

const $ = (s) => document.querySelector(s);
window.addEventListener('error', (e) => { $('#err').textContent = 'Error: ' + e.message; });

// ---------------------------------------------------------------- renderer
const canvas = $('#view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 3500);
scene.add(camera);

const game = new Game(7);
const city = buildCity(scene, game.world, renderer);
const fx = new FX(scene);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.6, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- actors
const cab = buildCab();
scene.add(cab.root);

const trafficViz = new Map();
function syncTraffic() {
  const seen = new Set();
  for (const t of game.traffic.cars) {
    seen.add(t.id);
    let v = trafficViz.get(t.id);
    if (!v) { v = buildTrafficCar(t.type, t.color); scene.add(v); trafficViz.set(t.id, v); }
    v.position.set(t.x, 0, t.z);
    v.rotation.y = t.h;
  }
  for (const [id, v] of trafficViz) if (!seen.has(id)) { scene.remove(v); trafficViz.delete(id); }
}

const CLS_COL = { short: 0x38e07b, mid: 0xffd23a, long: 0xff4d5e };
const beamGeo = new THREE.CylinderGeometry(0.7, 0.7, 70, 16, 1, true); beamGeo.translate(0, 35, 0);
const ringGeo = new THREE.RingGeometry(PICKUP_R - 0.6, PICKUP_R, 48); ringGeo.rotateX(-Math.PI / 2);
const dropRingGeo = new THREE.RingGeometry(DROP_R - 0.8, DROP_R, 56); dropRingGeo.rotateX(-Math.PI / 2);
const addMat = (c, o = 0.5) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: true });

const paxViz = new Map();   // waiting passengers
function addPaxViz(p) {
  if (paxViz.has(p.id)) return;   // the spawn event and the round start both announce the same rider
  const model = buildPassenger(p.look);
  model.root.position.set(p.x, CURB, p.z);
  model.root.rotation.y = Math.atan2(p.nx, p.nz);
  scene.add(model.root);
  const col = CLS_COL[p.cls];
  const beam = new THREE.Mesh(beamGeo, addMat(col, 0.28)); beam.position.set(p.x, 0, p.z); scene.add(beam);
  const ring = new THREE.Mesh(ringGeo, addMat(col, 0.7)); ring.position.set(p.x, CURB + 0.04, p.z); scene.add(ring);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 }));
  glow.position.set(p.x, 3.2, p.z); glow.scale.set(2.2, 2.2, 1); scene.add(glow);
  paxViz.set(p.id, { p, model, beam, ring, glow, t: Math.random() * 6 });
}
function removePaxViz(id, withModel = false) {
  const v = paxViz.get(id);
  if (!v) return null;
  scene.remove(v.beam, v.ring, v.glow);
  if (withModel) scene.remove(v.model.root);
  paxViz.delete(id);
  return v;
}
game.waiting.forEach(addPaxViz);
game.events.length = 0;

// ---------------------------------------------------------------- time pickups: floating stopwatches on the road
const CLOCK_COL = 0x5fe8ff, CLOCK_BIG_COL = 0xffd23f;
function clockFaceTex(secs, big) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = big ? '#fff3c4' : '#e9fcff'; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.fill();
  g.strokeStyle = big ? '#b07a00' : '#0a6f86'; g.lineWidth = 6;
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.beginPath(); g.moveTo(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100); g.lineTo(128 + Math.sin(a) * 112, 128 - Math.cos(a) * 112); g.stroke(); }
  g.fillStyle = big ? '#7a4f00' : '#05414f'; g.font = '900 92px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('+' + secs, 128, 122);
  g.font = '800 40px system-ui, sans-serif'; g.fillText('SEC', 128, 190);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const clockFaces = {};
const clockGeo = {
  rim: new THREE.TorusGeometry(1.05, 0.16, 10, 36),
  face: new THREE.CircleGeometry(1.0, 36),
  crown: new THREE.CylinderGeometry(0.16, 0.16, 0.32, 10).translate(0, 1.32, 0),
  button: new THREE.CylinderGeometry(0.22, 0.22, 0.12, 12).translate(0, 1.52, 0),
  beam: new THREE.CylinderGeometry(0.9, 0.9, 14, 16, 1, true).translate(0, 7, 0),
  ring: new THREE.RingGeometry(2.1, 2.6, 40).rotateX(-Math.PI / 2),
};
const clockViz = new Map();
function addClockViz(c) {
  if (clockViz.has(c.id)) return;
  const col = c.big ? CLOCK_BIG_COL : CLOCK_COL;
  const key = c.secs + (c.big ? 'b' : '');
  const face = clockFaces[key] || (clockFaces[key] = clockFaceTex(c.secs, c.big));
  const root = new THREE.Group();
  const watch = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.3, metalness: 0.6, roughness: 0.3 });
  const faceMat = new THREE.MeshBasicMaterial({ map: face, toneMapped: false, side: THREE.DoubleSide });
  watch.add(new THREE.Mesh(clockGeo.rim, metal), new THREE.Mesh(clockGeo.face, faceMat), new THREE.Mesh(clockGeo.crown, metal), new THREE.Mesh(clockGeo.button, metal));
  watch.children.forEach((m) => { m.castShadow = true; });
  watch.position.y = 2.1;
  if (c.big) watch.scale.setScalar(1.25);
  const beam = new THREE.Mesh(clockGeo.beam, addMat(col, 0.22));
  const ring = new THREE.Mesh(clockGeo.ring, addMat(col, 0.75)); ring.position.y = 0.04;
  root.add(watch, beam, ring);
  root.position.set(c.x, 0, c.z);
  scene.add(root);
  clockViz.set(c.id, { c, root, watch, beam, ring, t: Math.random() * 6 });
}
function removeClockViz(id) {
  const v = clockViz.get(id);
  if (!v) return;
  scene.remove(v.root);
  v.watch.children[0].material.dispose();
  clockViz.delete(id);
}
game.clocks.forEach(addClockViz);

const dest = { beam: new THREE.Mesh(beamGeo, addMat(0x4ff0ff, 0.4)), ring: new THREE.Mesh(dropRingGeo, addMat(0x4ff0ff, 0.85)), on: false };
dest.beam.visible = dest.ring.visible = false;
scene.add(dest.beam, dest.ring);

// arrow floating above the cab. It lies in a plane tipped up toward the camera, so "straight on"
// reads as an arrow pointing up the screen and a turn reads as left or right, instead of a flat sliver seen edge-on.
const arrow = new THREE.Group();
arrow.rotation.order = 'YXZ';
const arrowPointer = new THREE.Group();
{
  const shape = (w, L, hw, hl) => {   // arrow outline pointing +y in 2D (becomes +z once laid flat)
    const sh = new THREE.Shape();
    sh.moveTo(-w, -L / 2); sh.lineTo(w, -L / 2); sh.lineTo(w, L / 2 - hl); sh.lineTo(hw, L / 2 - hl);
    sh.lineTo(0, L / 2); sh.lineTo(-hw, L / 2 - hl); sh.lineTo(-w, L / 2 - hl); sh.closePath();
    const g = new THREE.ShapeGeometry(sh); g.rotateX(Math.PI / 2);
    return g;
  };
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide, depthTest: false, transparent: true });
  const edge = new THREE.MeshBasicMaterial({ color: 0x0b0d12, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.85 });
  const outline = new THREE.Mesh(shape(0.4, 2.3, 0.95, 1.05), edge); outline.renderOrder = 10;
  const fill = new THREE.Mesh(shape(0.26, 2.0, 0.78, 0.86), m); fill.position.y = 0.01; fill.renderOrder = 11;
  arrowPointer.add(outline, fill);
  arrow.add(arrowPointer);
  arrow.rotation.x = -1.05;   // tip the plane up to face the chase camera
  arrow.scale.setScalar(0.65);   // small and high, up in the sky band, so it never covers the road ahead
  m.opacity = 0.9;
  arrow.userData.mat = m;
}
scene.add(arrow);

// passengers in motion (hopping in or out)
const movers = [];
const guide = { route: null, col: 0xffffff };   // the road route the arrow follows, drawn on the minimap too
let riderViz = null;
function worldSeat() { return cab.seat.getWorldPosition(new THREE.Vector3()); }

const smooth = (k) => k * k * (3 - 2 * k);

// boarding: walk to the rear door on the rider's side, wait for it to swing open, climb in, door shuts
function startBoarding(v) {
  const from = v.model.root.position.clone();
  if (!cab.hasDoors()) {   // built-in open-top cab: just hop over the side
    v.model.pose('run', 0);
    movers.push({ kind: 'hop', v, t: 0, dur: 0.75, from });
    return;
  }
  const side = cab.sideOf(from);
  cab.holdDoor(side, 1);
  const dist = from.distanceTo(cab.doorOutside(side));
  movers.push({ kind: 'in', phase: 'walk', v, side, t: 0, dur: Math.min(1.6, Math.max(0.5, dist / 5)), from });
}
// getting out: the door opens, the rider steps out on the kerb side, the door shuts behind them
function startExit(model, cheer = true, toward = null) {
  const p = worldSeat();
  cab.seat.remove(model.root);
  scene.add(model.root);
  if (!cab.hasDoors()) {
    const right = new THREE.Vector3(-Math.cos(game.car.h), 0, Math.sin(game.car.h));
    movers.push({ kind: 'out', phase: 'away', model, t: 0, dur: 0.55, from: p, to: p.clone().addScaledVector(right, 2.6).setY(CURB), cheer, hop: true });
    return;
  }
  const side = toward ? cab.sideOf(toward) : -1;
  cab.holdDoor(side, 1);
  model.root.visible = false;
  movers.push({ kind: 'out', phase: 'door', model, side, t: 0, cheer });
}
function updateMover(m, dt) {
  m.t += dt;
  if (m.kind === 'hop') {
    const k = Math.min(1, m.t / m.dur);
    const seat = worldSeat();
    const r = m.v.model.root;
    r.position.lerpVectors(m.from, seat.setY(seat.y - 0.3), smooth(k));
    r.position.y = m.from.y + (seat.y - m.from.y) * k + Math.sin(k * Math.PI) * 1.3;
    r.rotation.y = Math.atan2(seat.x - m.from.x, seat.z - m.from.z);
    m.v.model.pose('run', m.t);
    if (k >= 1) { seatRider(m.v.model); return true; }
    return false;
  }
  if (m.kind === 'in') {
    const r = m.v.model.root;
    if (m.phase === 'walk') {
      const k = Math.min(1, m.t / m.dur);
      const to = cab.doorOutside(m.side);
      r.position.lerpVectors(m.from, to, smooth(k));
      r.rotation.y = Math.atan2(to.x - r.position.x, to.z - r.position.z) || r.rotation.y;
      m.v.model.pose(k < 0.85 ? 'run' : 'walk', m.t);
      if (k >= 1 && cab.doorOpen(m.side) > 0.9) { m.phase = 'step'; m.t = 0; }
    } else {   // step through the doorway onto the bench
      const k = Math.min(1, m.t / 0.45);
      const a = cab.doorOutside(m.side), b = cab.doorInside(m.side);
      r.position.lerpVectors(a, b, smooth(k));
      r.position.y += Math.sin(k * Math.PI) * 0.25;
      r.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      m.v.model.pose('walk', m.t);
      if (k >= 1) { cab.holdDoor(m.side, -1); seatRider(m.v.model); return true; }
    }
    return false;
  }
  // out
  const r = m.model.root;
  if (m.phase === 'door') {
    r.position.copy(cab.doorInside(m.side));
    if (cab.doorOpen(m.side) > 0.85) { m.phase = 'step'; m.t = 0; r.visible = true; }
    return false;
  }
  if (m.phase === 'step') {
    const k = Math.min(1, m.t / 0.45);
    const a = cab.doorInside(m.side), b = cab.doorOutside(m.side);
    r.position.lerpVectors(a, b, smooth(k));
    r.position.y += Math.sin(k * Math.PI) * 0.25;
    r.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    m.model.pose('walk', m.t);
    if (k >= 1) {
      cab.holdDoor(m.side, -1);
      m.out = b.clone().sub(a).setY(0).normalize();
      m.phase = 'away'; m.t = 0; m.dur = 0;
    }
    return false;
  }
  // away: (hop out over the side on the open-top cab), cheer, then stroll off
  if (m.hop && m.t < m.dur) {
    const k = m.t / m.dur;
    r.position.lerpVectors(m.from, m.to, k);
    r.position.y = m.to.y + Math.sin(k * Math.PI) * 1.2;
    m.model.pose('run', m.t);
    return false;
  }
  const e = m.t - m.dur;
  if (m.cheer && e < 1.4) m.model.pose('cheer', e);
  else {
    m.model.pose('walk', e);
    const d = m.out || new THREE.Vector3(-game.car.fz, 0, game.car.fx);
    r.position.addScaledVector(d, dt * 1.8);
    r.rotation.y = Math.atan2(d.x, d.z);
  }
  if (e > 5) { scene.remove(r); return true; }
  return false;
}
function seatRider(model) {
  const r = model.root;
  scene.remove(r);
  cab.seat.add(r); r.position.set(0, -0.5, 0); r.rotation.set(0, 0, 0);
  r.visible = true;
  riderViz = model;
}

// ---------------------------------------------------------------- input
const keys = new Set();
const pad = { steer: 0, stickGas: false, stickReverse: false, gas: false, brake: false, boost: false, drift: false };
function clearPad() { pad.steer = 0; pad.stickGas = pad.stickReverse = pad.gas = pad.brake = pad.boost = pad.drift = false; }
const input = { steer: 0, gas: 0, brake: 0, reverse: 0, boost: false, drift: false, hold: false };
let honkHeld = false;
window.addEventListener('keydown', (e) => {
  sfx.unlock();
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  if (k === 'enter') pressStart();
  if (k === 'p') setPaused(!paused);
  if (k === 'h' || k === 'f') doHonk();
  if (k === 'm') { sfx.music(!sfx.musicEnabled()); $('#musicState').textContent = sfx.musicEnabled() ? 'on' : 'off'; }
  if (k === 'escape') toLobby();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('pointerdown', () => sfx.unlock());

// ---------------------------------------------------------------- physical gamepad (Xbox / PlayStation / any "standard" pad)
// Mirrors the phone: left stick (or d-pad) steers, stick forward drives, stick back reverses;
// RT gas and LT reverse are analog; □ (X) gas, × (A) brake, ○ (B) drift, △ (Y) nitro, RB drift, LB nitro,
// stick clicks honk, START starts / pauses, BACK/SELECT returns to the lobby when paused or after a shift.
// Face buttons by position. Only a pad the browser recognises (mapping 'standard') uses the W3C
// bottom/right/left/top order 0/1/2/3; many PS-layout pads (DualShock clones) fall back to raw HID order,
// [△, ○, ×, □], same as the racing game handles.
const FACE_STD = { BOTTOM: 0, RIGHT: 1, LEFT: 2, TOP: 3 }, FACE_RAW = { BOTTOM: 2, RIGHT: 1, LEFT: 3, TOP: 0 };
const GP = { LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const gp = { steer: 0, gas: 0, brake: 0, reverse: 0, boost: false, drift: false, prev: [], index: null };
function clearGp() { Object.assign(gp, { steer: 0, gas: 0, brake: 0, reverse: 0, boost: false, drift: false }); }
function setPadState() {
  const s = $('#padState');
  s.textContent = gp.index != null ? 'controller connected' : 'got a game controller? plug it in and press a button';
  s.classList.toggle('ok', gp.index != null);
}
window.addEventListener('gamepadconnected', (e) => { if (gp.index == null) { gp.index = e.gamepad.index; gp.prev = []; } setPadState(); });
window.addEventListener('gamepaddisconnected', (e) => {
  if (gp.index === e.gamepad.index) { gp.index = null; gp.prev = []; clearGp(); }
  setPadState();
});
function pollGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let g = gp.index != null ? pads[gp.index] : null;
  if (!g) {   // some browsers only expose a pad once a button is pressed, without firing the connected event
    g = [...pads].find((p) => p && p.connected) || null;
    if (!g) return;
    gp.index = g.index; gp.prev = g.buttons.map((x) => x.pressed); setPadState();
  }
  const F = g.mapping === 'standard' ? FACE_STD : FACE_RAW;
  const btn = (i) => g.buttons[i] || { pressed: false, value: 0 };
  const on = (i) => btn(i).pressed;
  const val = (i) => (btn(i).value > 0.06 ? btn(i).value : on(i) ? 1 : 0);   // analog triggers
  const ax = g.axes[0] || 0, ay = g.axes[1] || 0;
  const dx = (on(GP.RIGHT) ? 1 : 0) - (on(GP.LEFT) ? 1 : 0);
  const sx = Math.abs(ax) < 0.15 ? 0 : Math.sign(ax) * Math.min(1, (Math.abs(ax) - 0.15) / 0.75);
  gp.steer = dx || sx;
  gp.gas = Math.max(val(GP.RT), on(F.LEFT) || on(GP.UP) || ay < -0.5 ? 1 : 0);
  gp.reverse = Math.max(val(GP.LT), on(GP.DOWN) || ay > 0.6 ? 1 : 0);
  gp.brake = on(F.BOTTOM) ? 1 : 0;
  gp.boost = on(F.TOP) || on(GP.LB);
  gp.drift = on(F.RIGHT) || on(GP.RB);
  // fresh presses only
  const pressed = (i) => on(i) && !gp.prev[i];
  if (g.buttons.some((x, i) => x.pressed && !gp.prev[i])) sfx.unlock();
  if (pressed(GP.START)) pressStart();
  else if ([F.BOTTOM, F.RIGHT, F.LEFT, F.TOP, GP.RT].some(pressed) && (game.state === 'idle' || (game.state === 'over' && overT > 2.5))) startRound();
  if (pressed(GP.L3) || pressed(GP.R3)) doHonk();
  if (pressed(GP.BACK) && (paused || game.state === 'over')) toLobby();
  gp.prev = g.buttons.map((x) => x.pressed);
  if (paused) clearGp();
}

function pollInput() {
  pollGamepad();
  const kx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  input.steer = [pad.steer, gp.steer].reduce((a, s) => (Math.abs(s) > Math.abs(a) ? s : a), kx);
  input.gas = Math.max(keys.has('w') || keys.has('arrowup') || pad.gas || pad.stickGas ? 1 : 0, gp.gas);
  input.brake = Math.max(pad.brake ? 1 : 0, gp.brake);                                 // phone ×: stop, never reverse
  input.reverse = Math.max(keys.has('s') || keys.has('arrowdown') || pad.stickReverse ? 1 : 0, gp.reverse);  // stick back / S: brake, then back up
  input.boost = keys.has('shift') || pad.boost || gp.boost;
  if (input.boost) input.gas = 1;   // △ held with an empty tank still drives (engine sound and all)
  input.drift = keys.has(' ') || pad.drift || gp.drift;
  // the cab waits, stopped, while a rider is getting in
  // the cab stands still while a rider climbs in or steps out; otherwise it creeps when nothing is pressed
  input.hold = movers.some((m) => m.kind === 'in' || m.kind === 'hop' || (m.kind === 'out' && (m.phase === 'door' || m.phase === 'step')));
  if (input.hold) input.boost = input.drift = false;
}
function doHonk() {
  if (game.state !== 'play') return;
  sfx.honk();
  // nearby traffic reacts
  for (const t of game.traffic.cars) if (Math.hypot(t.x - game.car.x, t.z - game.car.z) < 22 && Math.random() < 0.5) setTimeout(() => sfx.trafficHonk(0.7), 150 + Math.random() * 500);
}

// ---------------------------------------------------------------- network
let ws = null;
// the room code survives reloads, so a phone that joined once keeps the same code
const ROOM_KEY = 'hopin.room';
const savedRoom = () => { try { return localStorage.getItem(ROOM_KEY) || undefined; } catch { return undefined; } };
const phone = { joined: false };
const sendPhone = (payload) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'to-player', player: 1, payload })); };
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'host-create', room: savedRoom() }));
  ws.onclose = () => { $('#url').textContent = 'disconnected, retrying...'; setTimeout(connect, 1500); };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'room-created') {
      try { localStorage.setItem(ROOM_KEY, m.room); } catch {}
      $('#code').textContent = m.room;
      const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
      const host = local ? m.ip + ':' + m.port : location.host;
      $('#url').textContent = `${host}/controller.html`;
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(`${local ? 'http:' : location.protocol}//${host}/controller.html?room=${m.room}`); qr.make();
        $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
      } catch (e) { /* qr optional */ }
    } else if (m.type === 'player-joined') {
      phone.joined = true; $('#phoneState').textContent = 'phone connected'; $('#phoneState').classList.add('ok');
    } else if (m.type === 'player-left') {
      phone.joined = false; $('#phoneState').textContent = 'waiting for a phone (or use keyboard)'; $('#phoneState').classList.remove('ok');
      clearPad();
    } else if (m.type === 'input' && m.player === 1) {
      if (m.joystick) {
        const x = m.joystick.x || 0, y = m.joystick.y || 0;
        pad.steer = Math.abs(x) < 0.12 ? 0 : Math.max(-1, Math.min(1, x * 1.15));
        // stick forward drives, stick back reverses, so the right thumb is free for drift and nitro
        pad.stickGas = y < -0.35;
        pad.stickReverse = y > 0.5;
      }
      if (m.action === 'reset') { clearPad(); return; }
      if (m.action) {
        const down = m.state === 'down';
        if (m.action === 'gas') pad.gas = down;
        else if (m.action === 'brake') pad.brake = down;
        else if (m.action === 'boost') { pad.boost = down; }
        else if (m.action === 'drift') pad.drift = down;
        else if (m.action === 'honk' && down) doHonk();
        else if (m.action === 'start' && down) pressStart();
        if (down) {
          sfx.unlock();
          if (game.state === 'idle' || (game.state === 'over' && overT > 2.5)) startRound();
        }
      }
    }
  };
}
connect();
$('#btnStart').onclick = () => { sfx.unlock(); startRound(); };

// ---------------------------------------------------------------- HUD
const el = {
  money: $('#money'), timer: $('#timer'), ride: $('#ride'), rideTitle: $('#rideTitle'), rideSub: $('#rideSub'), rideBar: $('#rideFill'),
  speed: $('#speedNum'), nitro: $('#nitroFill'), popups: $('#popups'), combo: $('#combo'), center: $('#center'),
  results: $('#results'), lobby: $('#lobby'), hud: $('#hud'), lines: $('#speedlines'), mini: $('#mini'), flash: $('#flash'),
};
const mctx = el.mini.getContext('2d');
const MS = 220; // minimap size px
el.mini.width = el.mini.height = MS * 2; // hi-dpi
const mapCanvas = document.createElement('canvas');
const MAPS = 3; // px per metre in the static map
mapCanvas.width = mapCanvas.height = Math.round((EDGE * 2 + 120) * MAPS);
(function drawStaticMap() {
  const g = mapCanvas.getContext('2d');
  const W = mapCanvas.width;
  const px = (v) => (v + EDGE + 60) * MAPS;
  g.fillStyle = '#d7d2c6'; g.fillRect(0, 0, W, W);
  g.fillStyle = '#4aa3c7'; g.fillRect(0, px(EDGE), W, W - px(EDGE)); // harbour
  g.fillStyle = '#c9c3b6'; g.fillRect(px(-EDGE), px(-EDGE), EDGE * 2 * MAPS, EDGE * 2 * MAPS);
  for (const b of game.world.blocks) {
    const hw = (PITCH - ROAD_W) / 2 - 3.5;
    g.fillStyle = b.kind === 'park' ? '#7fc06c' : b.kind === 'tower' ? '#aab4c0' : b.kind === 'warehouse' ? '#a7a9a6' : '#cbb9a4';
    g.fillRect(px(b.cx - hw), px(b.cz - hw), hw * 2 * MAPS, hw * 2 * MAPS);
  }
  g.fillStyle = '#ffffff';
  for (const c of roadCoords()) {
    g.fillRect(px(c - ROAD_W / 2), px(-ROAD_MAX - ROAD_W / 2), ROAD_W * MAPS, (ROAD_MAX * 2 + ROAD_W) * MAPS);
    g.fillRect(px(-ROAD_MAX - ROAD_W / 2), px(c - ROAD_W / 2), (ROAD_MAX * 2 + ROAD_W) * MAPS, ROAD_W * MAPS);
  }
  g.fillStyle = '#b08a5e';
  for (const p of game.world.pier) g.fillRect(px(p.x0), px(p.z0), (p.x1 - p.x0) * MAPS, (p.z1 - p.z0) * MAPS);
})();

function drawMinimap(t) {
  const c = game.car, S = MS * 2;
  mctx.clearRect(0, 0, S, S);
  mctx.save();
  mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2 - 4, 0, 7); mctx.clip();
  mctx.fillStyle = '#2c3340'; mctx.fillRect(0, 0, S, S);
  mctx.translate(S / 2, S / 2);
  const ch = Math.cos(c.h), sh = Math.sin(c.h);
  mctx.transform(-ch, -sh, sh, -ch, 0, 0);   // rotate the world so the cab's heading points up
  const k = 0.95 * 2;           // minimap px per metre
  mctx.save();
  mctx.scale(k, k);
  mctx.translate(-c.x, -c.z);
  mctx.drawImage(mapCanvas, -EDGE - 60, -EDGE - 60, mapCanvas.width / MAPS, mapCanvas.height / MAPS);
  // the way to go, by road
  if (guide.route) {
    mctx.strokeStyle = '#' + guide.col.toString(16).padStart(6, '0');
    mctx.lineWidth = 6; mctx.lineJoin = 'round'; mctx.lineCap = 'round';
    mctx.globalAlpha = 0.85;
    mctx.beginPath(); mctx.moveTo(c.x, c.z);
    for (const p of guide.route) mctx.lineTo(p.x, p.z);
    mctx.stroke();
    mctx.globalAlpha = 1;
  }
  // time pickups: small stopwatch dots
  for (const k of game.clocks) { mctx.fillStyle = k.big ? '#ffd23f' : '#5fe8ff'; mctx.strokeStyle = '#06323c'; mctx.lineWidth = 0.8; mctx.beginPath(); mctx.arc(k.x, k.z, k.big ? 3.4 : 2.6, 0, 7); mctx.fill(); mctx.stroke(); }
  // passengers
  for (const p of game.waiting) { mctx.fillStyle = '#' + CLS_COL[p.cls].toString(16).padStart(6, '0'); mctx.strokeStyle = '#111'; mctx.lineWidth = 0.9; mctx.beginPath(); mctx.arc(p.x, p.z, 4.2, 0, 7); mctx.fill(); mctx.stroke(); }
  if (game.fare) {
    const f = game.fare, pulse = 5 + Math.sin(t * 7) * 1.5;
    mctx.fillStyle = '#4ff0ff'; mctx.strokeStyle = '#04252b'; mctx.lineWidth = 1;
    mctx.beginPath(); mctx.moveTo(f.destX, f.destZ - pulse * 1.3); mctx.lineTo(f.destX + pulse, f.destZ); mctx.lineTo(f.destX, f.destZ + pulse * 1.3); mctx.lineTo(f.destX - pulse, f.destZ); mctx.closePath(); mctx.fill(); mctx.stroke();
  }
  mctx.restore();
  mctx.restore();
  // car marker (always centre, pointing up)
  mctx.save(); mctx.translate(S / 2, S / 2);
  mctx.fillStyle = '#ffc116'; mctx.strokeStyle = '#111'; mctx.lineWidth = 3;
  mctx.beginPath(); mctx.moveTo(0, -16); mctx.lineTo(11, 12); mctx.lineTo(0, 6); mctx.lineTo(-11, 12); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
  mctx.strokeStyle = 'rgba(255,255,255,.7)'; mctx.lineWidth = 4;
  mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2 - 4, 0, 7); mctx.stroke();

  // edge arrows: anything off the map gets a pointer on the rim showing which way it is
  const rimR = S / 2 - 4;
  const toMap = (x, z) => {           // same rotation as the map: cab heading is up
    const dx = (x - c.x) * k, dz = (z - c.z) * k;
    return [-ch * dx + sh * dz, -sh * dx - ch * dz];
  };
  const edgeArrow = (x, z, color, big) => {
    const [mx, my] = toMap(x, z);
    const d = Math.hypot(mx, my);
    if (d < rimR - 10) return;        // on the map already
    const a = Math.atan2(my, mx), r = rimR - (big ? 18 : 14), s = big ? 16 : 12;
    mctx.save();
    mctx.translate(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r);
    mctx.rotate(a);
    mctx.fillStyle = color; mctx.strokeStyle = '#111'; mctx.lineWidth = 3;
    mctx.beginPath(); mctx.moveTo(s, 0); mctx.lineTo(-s * 0.7, s * 0.8); mctx.lineTo(-s * 0.3, 0); mctx.lineTo(-s * 0.7, -s * 0.8); mctx.closePath();
    mctx.fill(); mctx.stroke();
    mctx.restore();
  };
  if (game.fare) {
    edgeArrow(game.fare.destX, game.fare.destZ, '#4ff0ff', true);
  } else {
    for (const p of game.waiting) edgeArrow(p.x, p.z, '#' + CLS_COL[p.cls].toString(16).padStart(6, '0'), false);
  }
}

function popup(text, cls = '') {
  const d = document.createElement('div');
  d.className = 'pop ' + cls; d.textContent = text;
  el.popups.appendChild(d);
  setTimeout(() => d.remove(), 1500);
  while (el.popups.children.length > 5) el.popups.firstChild.remove();
}
function say(text, ms = 900, big = false) {
  el.center.textContent = text;
  el.center.className = big ? 'big show' : 'show';
  el.center.style.animation = 'none'; void el.center.offsetWidth; el.center.style.animation = '';
  clearTimeout(say.t);
  if (ms) say.t = setTimeout(() => { el.center.className = ''; }, ms);
}
function flash(a = 0.5, color = '#fff') {
  el.flash.style.background = color;
  el.flash.style.transition = 'none'; el.flash.style.opacity = a; void el.flash.offsetWidth;
  el.flash.style.transition = 'opacity .5s'; el.flash.style.opacity = 0;
}

let shownMoney = 0, lastSecs = -1, overT = 0, nitroReady = false;
function updateHUD(dt, t) {
  const c = game.car;
  shownMoney += (game.money - shownMoney) * Math.min(1, 8 * dt);
  el.money.textContent = '$' + Math.round(shownMoney);
  const secs = Math.ceil(game.time);
  if (secs !== lastSecs) {
    lastSecs = secs;
    el.timer.textContent = secs;
    el.timer.classList.toggle('low', secs <= 10 && game.state === 'play');
    if (secs <= 5 && secs > 0 && game.state === 'play') sfx.beep();
  }
  const kmh = Math.round(c.speed * 3.6);
  el.speed.textContent = kmh;
  el.nitro.style.width = Math.round(c.nitro * 100) + '%';
  el.nitro.parentElement.classList.toggle('ready', c.nitro > 0.3);
  el.nitro.parentElement.classList.toggle('boosting', c.boosting);
  const ready = c.nitro > 0.3;
  if (ready !== nitroReady) { nitroReady = ready; sendPhone({ type: 'meter', ready }); }
  el.lines.style.opacity = Math.max(0, Math.min(1, (c.speed - 34) / 16)) * (c.boosting ? 1 : 0.55);
  el.combo.textContent = game.combo >= 2 ? `COMBO x${game.combo}` : '';
  el.combo.classList.toggle('show', game.combo >= 2);

  // ride card
  if (game.fare) {
    const f = game.fare;
    const d = Math.hypot(f.destX - c.x, f.destZ - c.z);
    const left = Math.max(0, f.par - f.t);
    el.ride.classList.add('on');
    el.rideTitle.textContent = `DROP OFF  ${Math.round(d)} m`;
    el.rideSub.textContent = `FARE $${f.base}  +  TIPS $${f.tips}`;
    el.rideBar.style.width = Math.max(0, Math.min(100, (left / f.par) * 100)) + '%';
    el.rideBar.classList.toggle('late', left <= 0);
  } else {
    let best = null, bd = 1e9;
    for (const p of game.waiting) { const d = Math.hypot(p.x - c.x, p.z - c.z); if (d < bd) { bd = d; best = p; } }
    el.ride.classList.add('on');
    el.rideTitle.textContent = best ? `NEAREST FARE  ${Math.round(bd)} m` : 'NO FARES';
    el.rideSub.textContent = best ? `${best.cls === 'short' ? 'SHORT' : best.cls === 'mid' ? 'MEDIUM' : 'LONG'} TRIP  $${game.fareValue(best.dist)}` : '';
    el.rideBar.style.width = '0%';
  }
  drawMinimap(t);
}

// ---------------------------------------------------------------- flow
function startRound() {
  setPaused(false);
  sfx.unlock();
  sfx.music(true);
  el.lobby.classList.add('off');
  el.results.classList.remove('on');
  el.hud.classList.add('on');
  // clear visuals
  for (const id of [...paxViz.keys()]) removePaxViz(id, true);
  for (const m of movers) { if (m.v) scene.remove(m.v.model.root); if (m.model) scene.remove(m.model.root); }
  movers.length = 0;
  if (riderViz) { cab.seat.remove(riderViz.root); riderViz = null; }
  cab.shutDoors();
  game.start();
  game.waiting.forEach(addPaxViz);
  for (const id of [...clockViz.keys()]) removeClockViz(id);
  game.clocks.forEach(addClockViz);
  game.events.length = 0;
  shownMoney = 0; lastSecs = -1; overT = 0;
  camH = 0; camInit = false;
}
// START: begins a shift from the lobby or the results, pauses and resumes during one
let paused = false;
function pressStart() {
  if (game.state === 'idle' || game.state === 'over') startRound();
  else setPaused(!paused);
}
function setPaused(on) {
  if (on && game.state !== 'play' && game.state !== 'countdown') return;
  paused = on;
  $('#paused').classList.toggle('on', paused);
  if (paused) sfx.silence();
  clearPad();
  sendPhone({ type: 'paused', on: paused });
}
function toLobby() {
  setPaused(false);
  game.state = 'idle';
  sfx.silence(); sfx.music(false);
  el.lobby.classList.remove('off');
  el.hud.classList.remove('on');
  el.results.classList.remove('on');
}

function showResults(rank) {
  const s = game.stats;
  $('#resMoney').textContent = '$' + game.money;
  $('#resRank').textContent = rank;
  $('#resStats').innerHTML = [
    ['Fares', s.fares], ['Best fare', '$' + s.bestFare], ['Best combo', 'x' + s.bestCombo],
    ['Near misses', s.nearMisses], ['Jumps', s.jumps], ['Biggest air', s.biggestAir.toFixed(1) + 's'],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  el.results.classList.add('on');
  sfx.fanfare();
}

function handleEvents() {
  for (const e of game.events) {
    switch (e.type) {
      case 'countdown': sfx.beep(); break;
      case 'go': say('GO!', 700, true); sfx.beep(true); break;
      case 'pax-spawn': addPaxViz(e.pax); break;
      case 'clock-spawn': addClockViz(e.clock); break;
      case 'clock': {
        removeClockViz(e.clock.id);
        sfx.clock(e.clock.big);
        fx.burst(new THREE.Vector3(e.clock.x, 2, e.clock.z), e.clock.big ? CLOCK_BIG_COL : CLOCK_COL, 26, 9, 0.22, 0.6);
        flash(0.18, e.clock.big ? '#ffe27a' : '#9ff3ff');
        popup(`+${e.clock.secs}s TIME`, 'time');
        sendPhone({ type: 'rumble', ms: 50 });
        break;
      }
      case 'pickup': {
        sfx.pickup();
        const v = removePaxViz(e.pax.id);
        if (v) { v.beam.visible = false; startBoarding(v); }
        dest.on = true;
        dest.beam.material.color.set(CLS_COL[e.pax.cls]); dest.ring.material.color.set(CLS_COL[e.pax.cls]);
        dest.beam.position.set(e.pax.destX, 0, e.pax.destZ); dest.ring.position.set(e.pax.destX, CURB + 0.05, e.pax.destZ);
        dest.beam.visible = dest.ring.visible = true;
        say('HOP IN!  ' + e.pax.cls.toUpperCase() + ' TRIP', 900);
        break;
      }
      case 'dropoff': {
        sfx.cash();
        dest.on = false; dest.beam.visible = dest.ring.visible = false;
        if (riderViz) { startExit(riderViz, true, new THREE.Vector3(e.pax.destX, 0, e.pax.destZ)); riderViz = null; }
        fx.coins(new THREE.Vector3(game.car.x, game.car.y + 2, game.car.z), 40);
        flash(0.25, '#ffe9a0');
        say(`${e.rating}!  +$${e.total}`, 1500, true);
        if (e.speedTip) popup(`SPEED BONUS +$${e.speedTip}`, 'good');
        if (e.bonusTime) popup(`+${e.bonusTime}s TIME`, 'time');
        break;
      }
      case 'bail': {
        sfx.bail();
        dest.on = false; dest.beam.visible = dest.ring.visible = false;
        if (riderViz) { startExit(riderViz, false, new THREE.Vector3(e.pax.destX, 0, e.pax.destZ)); riderViz = null; }
        say('PASSENGER BAILED', 1400);
        break;
      }
      case 'tip': {
        sfx.tip(e.combo);
        popup(e.carrying ? `${e.label}  +$${e.amount}` : e.label, e.combo > 2 ? 'hot' : '');
        break;
      }
      case 'crash': {
        const s = Math.min(1, e.strength / 18);
        sfx.crash(s);
        shakeAmt = Math.max(shakeAmt, 0.15 + s * 0.6);
        const p = new THREE.Vector3(game.car.x + game.car.fx * 1.8, game.car.y + 0.8, game.car.z + game.car.fz * 1.8);
        fx.burst(p, 0xffd27a, 10 + Math.round(s * 20), 6 + s * 8, 0.18, 0.5);
        sendPhone({ type: 'rumble', ms: 60 + Math.round(s * 200) });
        if (e.strength > 9) flash(0.2, '#fff');
        break;
      }
      case 'traffic-honk': sfx.trafficHonk(0.9); break;
      case 'land': {
        sfx.land(Math.min(1, e.impact / 18));
        fx.burst(new THREE.Vector3(game.car.x, game.car.y + 0.2, game.car.z), 0xd9d2c4, 6, 3, 0.4, 0.5, 1);
        if (e.impact > 8) { shakeAmt = Math.max(shakeAmt, 0.3); sendPhone({ type: 'rumble', ms: 120 }); }
        break;
      }
      case 'splash': {
        sfx.splash(); fx.splash(new THREE.Vector3(e.x, 0.2, e.z));
        shakeAmt = 0.5; flash(0.4, '#9ad8ff');
        say('SPLASH!  -4s', 1200);
        break;
      }
      case 'over': {
        sfx.silence();
        say("TIME'S UP!", 1500, true);
        setTimeout(() => showResults(e.rank), 1800);
        overT = 0;
        break;
      }
    }
  }
  game.events.length = 0;
}

// ---------------------------------------------------------------- camera
let camH = 0, camInit = false, camY = 3, shakeAmt = 0, camDist = 9;
const camPos = new THREE.Vector3();
const lookAt = new THREE.Vector3();
function boxBlocks(x, y, z) {
  for (const b of game.world.boxes) if (x > b.x0 - 0.6 && x < b.x1 + 0.6 && z > b.z0 - 0.6 && z < b.z1 + 0.6 && y < b.h) return true;
  for (const b of city.occluders) if (x > b.x0 - 0.6 && x < b.x1 + 0.6 && z > b.z0 - 0.6 && z < b.z1 + 0.6 && y < b.h) return true;
  return false;
}
function updateCamera(dt, t) {
  const c = game.car;
  if (game.state === 'idle') {
    // lobby orbit around the cab
    const a = t * 0.25;
    camera.position.set(c.x + Math.sin(a) * 9, 3.2, c.z + Math.cos(a) * 9);
    camera.lookAt(c.x, 1.1, c.z);
    camera.fov = 50; camera.updateProjectionMatrix();
    return;
  }
  const spd = c.speed;
  const vdir = spd > 6 ? Math.atan2(c.vx, c.vz) : c.h;
  const target = c.h + angDiff(vdir, c.h) * (c.drifting ? 0.45 : 0.15);
  if (!camInit) { camH = c.h; camInit = true; }
  camH += angDiff(target, camH) * (1 - Math.exp(-5 * dt));
  const wantDist = 8.6 + spd * 0.055 + (c.boosting ? 1.8 : 0);
  camDist += (wantDist - camDist) * (1 - Math.exp(-3 * dt));
  const wantY = c.y + 3.5 + spd * 0.018;
  camY += (wantY - camY) * (1 - Math.exp(-6 * dt));
  const sx = Math.sin(camH), sz = Math.cos(camH);
  // pull in if a building would be between us and the cab
  let d = camDist;
  for (let k = 0; k < 10 && boxBlocks(c.x - sx * d, camY, c.z - sz * d); k++) d -= 1.1;
  d = Math.max(3.2, d);
  camPos.set(c.x - sx * d, camY, c.z - sz * d);
  if (shakeAmt > 0) { camPos.x += (Math.random() - 0.5) * shakeAmt; camPos.y += (Math.random() - 0.5) * shakeAmt; shakeAmt = Math.max(0, shakeAmt - dt * 1.6); }
  camera.position.copy(camPos);
  lookAt.set(c.x + sx * 6, c.y + 1.2, c.z + sz * 6);
  camera.lookAt(lookAt);
  const fov = 60 + Math.min(1, spd / 54) * 16 + (c.boosting ? 6 : 0);
  if (Math.abs(fov - camera.fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, 6 * dt); camera.updateProjectionMatrix(); }
}
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }

// ---------------------------------------------------------------- per-frame visuals
const tmp = new THREE.Vector3();
function updateActors(dt, t) {
  const c = game.car;
  cab.root.position.set(c.x, c.y, c.z);
  cab.root.rotation.y = c.h;
  cab.tilt.rotation.z = c.roll;
  cab.tilt.rotation.x = c.pitch;
  const braking = (input.brake > 0 || input.reverse > 0) && c.vf > 1;
  cab.update(c, dt, braking || input.brake > 0 || input.hold);
  syncTraffic();

  // waiting passengers wave and pulse
  for (const v of paxViz.values()) {
    v.t += dt;
    v.model.pose('wave', v.t);
    const d = Math.hypot(v.p.x - c.x, v.p.z - c.z);
    const s = 1 + Math.sin(v.t * 4) * 0.04;
    v.ring.scale.set(s, 1, s);
    v.beam.material.opacity = 0.2 + 0.1 * Math.sin(v.t * 3);
    v.glow.scale.setScalar(2 + Math.sin(v.t * 5) * 0.3 + (d < 60 ? 0.6 : 0));
    // rider faces the cab when it is close
    if (d < 40) v.model.root.rotation.y = Math.atan2(c.x - v.p.x, c.z - v.p.z);
  }
  // stopwatches spin and bob
  for (const v of clockViz.values()) {
    v.t += dt;
    // faces the camera with a little wobble, so the +SEC face is always readable (a full spin goes edge-on)
    v.watch.rotation.y = Math.atan2(camera.position.x - v.c.x, camera.position.z - v.c.z) + Math.sin(v.t * 2.4) * 0.45;
    v.watch.position.y = 2.1 + Math.sin(v.t * 3) * 0.18;
    v.beam.material.opacity = 0.09 + 0.04 * Math.sin(v.t * 4);
    const s = 1 + Math.sin(v.t * 5) * 0.06; v.ring.scale.set(s, 1, s);
  }
  if (dest.on) {
    dest.beam.material.opacity = 0.32 + 0.12 * Math.sin(t * 4);
    const s = 1 + Math.sin(t * 5) * 0.05; dest.ring.scale.set(s, 1, s);
  }

  // movers (boarding, exiting)
  for (let i = movers.length - 1; i >= 0; i--) if (updateMover(movers[i], dt)) movers.splice(i, 1);
  if (riderViz) riderViz.pose('sit', t);

  // arrow: points at the dropoff, or at the nearest passenger
  let tx = null, tz = null, col = 0xffffff;
  if (game.fare) { tx = game.fare.destX; tz = game.fare.destZ; col = CLS_COL[game.fare.pax.cls]; }
  else {
    let bd = 1e9;
    for (const p of game.waiting) { const d = Math.hypot(p.x - c.x, p.z - c.z); if (d < bd) { bd = d; tx = p.x; tz = p.z; col = CLS_COL[p.cls]; } }
  }
  arrow.visible = tx != null && game.state === 'play';
  guide.route = null;
  if (arrow.visible) {
    // follow the roads: aim at a point a little way along the route, or straight at the kerb once close
    let ax = tx, az = tz;
    if (Math.hypot(tx - c.x, tz - c.z) > 26) {
      guide.route = roadRoute(c.x, c.z, tx, tz);
      const d = routeHeading(guide.route);
      ax = c.x + d.x; az = c.z + d.z;
    }
    guide.col = col;
    arrow.position.set(c.x, c.y + 4.5 + Math.sin(t * 5) * 0.08, c.z);
    camera.getWorldDirection(tmp);
    arrow.rotation.y = Math.atan2(tmp.x, tmp.z);                      // the plane faces the camera
    arrowPointer.rotation.y = Math.atan2(ax - c.x, az - c.z) - arrow.rotation.y;   // and the arrow turns within it
    arrow.userData.mat.color.set(col);
  }

  // particles
  if (game.state === 'play' || game.state === 'countdown') {
    const fx_ = c.fx, fz_ = c.fz, rx = -fz_, rz = fx_;
    if (c.drifting || ((input.brake || input.reverse) && c.vf > 12)) {
      for (const s of [-1, 1]) {
        tmp.set(c.x - fx_ * 1.4 + rx * 0.9 * s, c.y + 0.2, c.z - fz_ * 1.4 + rz * 0.9 * s);
        if (Math.random() < 0.8) fx.smoke(tmp, new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.6, (Math.random() - 0.5) * 1.5), 0xe4e0d8, 0.7, 0.9, 0.45);
      }
    }
    if (c.boosting) {
      for (const s of [-1, 1]) {
        tmp.set(c.x - fx_ * 2.4 + rx * 0.45 * s, c.y + 0.5, c.z - fz_ * 2.4 + rz * 0.45 * s);
        fx.spark(tmp, new THREE.Vector3(-fx_ * 10 + (Math.random() - 0.5) * 2, Math.random() * 2, -fz_ * 10 + (Math.random() - 0.5) * 2), 0xffa030, 0.35, 0.3, 0);
      }
    }
  }
  fx.update(dt);
}

// ---------------------------------------------------------------- loop
const STEP = 1 / 60;
let acc = 0, last = performance.now(), clockT = 0;
let boostWas = false, lastCountdown = 4;
function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(0.05, (now - last) / 1000);
  last = now;
  clockT += real;
  pollInput();

  if (paused) { composer.render(); acc = 0; return; }
  acc += real;
  let n = 0;
  while (acc >= STEP && n++ < 5) {
    game.step(STEP, input);
    handleEvents();
    acc -= STEP;
  }
  if (game.state === 'over') overT += real;
  if (game.state === 'countdown') {
    const c = Math.ceil(game.countdown - 0.2);
    if (c !== lastCountdown && c > 0 && c <= 3) { lastCountdown = c; say(String(c), 900, true); sfx.beep(); }
  } else lastCountdown = 4;

  const c = game.car;
  if (game.state === 'play') {
    sfx.engine(c.speed, input.gas, c.boosting, true);
    sfx.skid(c.drifting ? Math.min(1, Math.abs(c.vl) / 10) : ((input.brake || input.reverse) && c.vf > 14 ? 0.5 : 0));
    if (c.boosting && !boostWas) sfx.boost();
  } else if (game.state === 'countdown') sfx.engine(0, 0.6, false, true);
  else sfx.silence();
  boostWas = c.boosting;

  city.update(clockT, real, c);
  updateActors(real, clockT);
  updateCamera(real, clockT);
  if (game.state !== 'idle') updateHUD(real, clockT);
  composer.render();
}
requestAnimationFrame(frame);
window.__hop = { game, startRound, toLobby, camera, cab };
