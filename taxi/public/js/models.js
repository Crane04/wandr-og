import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildPerson, peopleReady } from './people.js';

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.05, ...o });
const emis = (c, i = 2) => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: c, emissiveIntensity: i });

function tex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}

const shadow = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
const box = (w, h, d, mat, x = 0, y = 0, z = 0, parent) => {
  const m = shadow(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
  m.position.set(x, y, z);
  if (parent) parent.add(m);
  return m;
};
const cyl = (rt, rb, h, mat, seg = 18) => shadow(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat));

// ------------------------------------------------------------------ the cab
export function buildCab() {
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  root.add(tilt);

  const yellow = new THREE.MeshPhysicalMaterial({ color: 0xffc116, metalness: 0.25, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
  const dark = std(0x16181d, { roughness: 0.5 });
  const chrome = std(0xdfe4ea, { metalness: 0.9, roughness: 0.18 });
  const leather = std(0x3a2a25, { roughness: 0.7 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xa8d8ff, transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide });
  const teal = std(0x13a7a0, { roughness: 0.4 });

  // lower body
  box(1.86, 0.28, 4.2, dark, 0, 0.46, 0, tilt);
  box(1.92, 0.4, 4.3, yellow, 0, 0.66, 0, tilt);
  // bonnet, trunk, noses
  const hood = box(1.84, 0.2, 1.5, yellow, 0, 0.94, 1.38, tilt); hood.rotation.x = -0.05;
  box(1.84, 0.5, 0.22, yellow, 0, 0.74, 2.1, tilt);
  box(1.04, 0.2, 0.06, dark, 0, 0.76, 2.23, tilt);
  box(1.4, 0.05, 0.05, chrome, 0, 0.66, 2.245, tilt);
  box(1.84, 0.24, 1.12, yellow, 0, 0.97, -1.56, tilt);
  box(1.84, 0.5, 0.22, yellow, 0, 0.74, -2.1, tilt);
  // bumpers
  box(1.9, 0.12, 0.14, chrome, 0, 0.5, 2.2, tilt);
  box(1.9, 0.12, 0.14, chrome, 0, 0.5, -2.22, tilt);
  // doors (open cabin between them)
  for (const s of [-1, 1]) {
    box(0.1, 0.46, 1.95, yellow, s * 0.93, 1.0, -0.2, tilt);
    box(0.04, 0.05, 1.95, chrome, s * 0.99, 1.24, -0.2, tilt);
  }
  // checker stripe along each side
  const checker = tex(128, 16, (g, w, h) => {
    g.fillStyle = '#111'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff';
    for (let i = 0; i < 16; i++) g.fillRect(i * 8, (i % 2) * 8, 8, 8);
  }, [1, 1]);
  checker.magFilter = THREE.NearestFilter;
  for (const s of [-1, 1]) {
    const st = shadow(new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.16), new THREE.MeshStandardMaterial({ map: checker, roughness: 0.5 })));
    st.position.set(s * 0.975, 0.74, -0.1);
    st.rotation.y = s * Math.PI / 2;
    tilt.add(st);
  }
  // teal accent line
  for (const s of [-1, 1]) box(0.02, 0.05, 4.1, teal, s * 0.96, 0.6, 0, tilt);

  // interior
  box(1.7, 0.06, 2.0, dark, 0, 0.74, -0.2, tilt);
  box(1.62, 0.22, 0.52, leather, 0, 0.86, 0.1, tilt);              // front seats
  box(1.62, 0.55, 0.14, leather, 0, 1.2, -0.2, tilt);
  box(0.06, 0.55, 0.15, dark, 0, 1.2, -0.2, tilt);                 // seat split
  box(1.62, 0.22, 0.55, leather, 0, 0.86, -0.92, tilt);            // rear bench
  box(1.62, 0.62, 0.14, leather, 0, 1.24, -1.22, tilt);
  box(1.7, 0.28, 0.38, dark, 0, 1.0, 0.78, tilt);                  // dashboard

  // windscreen + frame
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.74, 0.55), glass);
  ws.position.set(0, 1.3, 0.66); ws.rotation.x = -0.5; tilt.add(ws);
  for (const s of [-1, 1]) {
    const post = box(0.05, 0.62, 0.05, dark, s * 0.87, 1.3, 0.66, tilt); post.rotation.x = -0.5;
  }
  const top = box(1.78, 0.05, 0.06, dark, 0, 1.57, 0.5, tilt);
  // wing mirrors
  for (const s of [-1, 1]) box(0.05, 0.12, 0.14, dark, s * 1.0, 1.28, 0.68, tilt);

  // roll bar + TAXI light
  for (const s of [-1, 1]) box(0.06, 0.62, 0.06, chrome, s * 0.72, 1.5, -1.45, tilt);
  box(1.5, 0.06, 0.06, chrome, 0, 1.82, -1.45, tilt);
  const signTex = tex(256, 64, (g, w, h) => {
    g.fillStyle = '#fff6d0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#16181d'; g.font = '900 46px Trebuchet MS, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('HOP IN', w / 2, h / 2 + 2);
  });
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.9 });
  const signG = new THREE.Group();
  signG.position.set(0, 1.98, -1.45);
  tilt.add(signG);
  box(0.9, 0.26, 0.14, std(0x16181d), 0, 0, 0, signG);
  for (const s of [1, -1]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.22), signMat);
    f.position.set(0, 0, s * 0.075); f.rotation.y = s > 0 ? 0 : Math.PI; signG.add(f);
  }

  // lights
  const headMat = emis(0xfff4c8, 2.5);
  for (const s of [-1, 1]) {
    const hl = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), headMat));
    hl.position.set(s * 0.64, 0.84, 2.18); hl.scale.set(1, 0.8, 0.5); tilt.add(hl);
  }
  const tailMat = emis(0xff2a2a, 1.2);
  for (const s of [-1, 1]) box(0.34, 0.12, 0.05, tailMat, s * 0.66, 0.9, -2.22, tilt);

  // exhaust flames (boost)
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9a2a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const flames = [];
  for (const s of [-1, 1]) {
    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1, 10), flameMat);
    fl.rotation.x = -Math.PI / 2; fl.position.set(s * 0.45, 0.48, -2.3);
    fl.scale.set(1, 0.001, 1);
    tilt.add(fl); flames.push(fl);
    box(0.12, 0.12, 0.2, chrome, s * 0.45, 0.48, -2.22, tilt);
  }

  // steering wheel and driver
  const wheelG = new THREE.Group();
  wheelG.position.set(-0.42, 1.22, 0.52); wheelG.rotation.x = 0.95;
  const wheelRing = shadow(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 8, 24), dark));
  wheelG.add(wheelRing);
  tilt.add(wheelG);

  const driver = new THREE.Group();
  driver.position.set(-0.42, 0.95, 0.05);
  const skin = std(0xb27c5a, { roughness: 0.55 });
  const shirt = std(0x1f6fb5);
  const torso = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.3, 4, 10), shirt)); torso.position.y = 0.4; driver.add(torso);
  const head = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), skin)); head.position.y = 0.88; driver.add(head);
  const cap = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), std(0x16181d))); cap.position.y = 0.92; driver.add(cap);
  const brim = box(0.22, 0.02, 0.16, std(0x16181d), 0, 0.93, 0.17, driver);
  const sunglass = box(0.26, 0.05, 0.03, std(0x050505, { roughness: 0.2 }), 0, 0.89, 0.15, driver);
  const arms = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(s * 0.24, 0.62, 0.02);
    const a = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.34, 4, 8), shirt)); a.position.y = -0.2; arm.add(a);
    arm.rotation.x = -1.1; arm.rotation.z = -s * 0.15;
    driver.add(arm); arms.push(arm);
  }
  tilt.add(driver);

  // passenger seat anchor
  const seat = new THREE.Object3D();
  seat.position.set(0.4, 0.92, -0.92);
  tilt.add(seat);

  // wheels
  const tireMat = std(0x0d0d10, { roughness: 0.85 });
  const hubMat = std(0xd9dde3, { metalness: 0.9, roughness: 0.25 });
  const wheels = [];
  const wheelPos = [[-0.93, 1.38, true], [0.93, 1.38, true], [-0.93, -1.38, false], [0.93, -1.38, false]];
  for (const [x, z, front] of wheelPos) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.38, z);
    const spin = new THREE.Group();
    const tire = cyl(0.38, 0.38, 0.3, tireMat, 22); tire.rotation.z = Math.PI / 2; spin.add(tire);
    const hub = cyl(0.23, 0.23, 0.32, hubMat, 12); hub.rotation.z = Math.PI / 2; spin.add(hub);
    for (let i = 0; i < 5; i++) {
      const sp = box(0.33, 0.04, 0.08, dark); sp.rotation.x = (i / 5) * Math.PI; spin.add(sp);
    }
    pivot.add(spin);
    root.add(pivot);
    wheels.push({ pivot, spin, front });
  }

  const matBrake = tailMat;
  const flameSet = new Set(flames);
  let modelBrake = null;
  let visAng = 0, lastWheel = null;
  const doors = {};   // side (-1 | 1) -> rear door on its hinge, once the model has loaded
  const sideOf = (world) => (tilt.worldToLocal(world.clone()).x < 0 ? -1 : 1);
  // a point in cab space, out on the kerb beside a rear door (out = metres from the skin) or in on the rear bench
  const doorPoint = (side, out) => {
    const d = doors[side];
    if (!d) return null;
    tilt.updateWorldMatrix(true, false);
    return tilt.localToWorld(new THREE.Vector3(d.hinge.x + side * out, 0, d.hinge.z - d.len * 0.55));
  };
  const blurs = [];
  // swap the box-built body for the real model once it has loaded (the boxes stay as a fallback)
  loadCabModel().then((m) => {
    if (!m) return;
    for (const o of [...tilt.children]) if (o !== seat && o !== signG && !flameSet.has(o)) o.visible = false;
    tilt.add(m.body);
    // the cab is a closed sedan now: the rider sits inside, out of sight
    seat.visible = false;
    signG.position.set(0, m.roofY + 0.12, m.signZ);
    signG.scale.setScalar(0.72);
    for (const b of m.brakes) tilt.add(b);
    modelBrake = m.brakes;
    // rear doors on hinges, and a dark cabin behind them so an open door shows the inside
    for (const d of m.doors) {
      const pivot = new THREE.Group();
      pivot.position.copy(d.hinge);
      pivot.add(d.mesh);
      tilt.add(pivot);
      doors[d.side] = { pivot, side: d.side, hinge: d.hinge, len: d.len, open: 0, holds: 0 };
    }
    const d0 = m.doors[0];
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(d0.hinge.x) * 1.45, d0.top - d0.sill, d0.len), std(0x17181c, { roughness: 0.95 }));
    cabin.position.set(0, (d0.top + d0.sill) / 2, d0.hinge.z - d0.len / 2);
    tilt.add(cabin);
    for (const f of flames) f.position.z = m.rearZ - 0.05;
    for (const w of wheels) {
      const mw = m.wheels.find((k) => Math.sign(k.x) === Math.sign(w.pivot.position.x) && k.front === w.front);
      if (!mw) continue;
      for (const c of w.spin.children) c.visible = false;
      w.pivot.position.set(mw.x, mw.y, mw.z);
      w.spin.add(mw.mesh);
      // motion-blur discs over both faces of the rim, faded in with speed
      for (const sd of [-1, 1]) {
        const d = new THREE.Mesh(new THREE.CircleGeometry(mw.r * 0.86, 28), new THREE.MeshBasicMaterial({ map: wheelBlurTex(), transparent: true, opacity: 0, depthWrite: false }));
        d.rotation.y = sd * Math.PI / 2;
        d.position.x = sd * (mw.halfW + 0.006);
        w.spin.add(d); blurs.push(d);
      }
    }
  });
  return {
    root, tilt, wheels, steerWheel: wheelRing, driverArms: arms, seat, flames, tailMat: matBrake,
    hasDoors: () => !!doors[1],
    sideOf,
    doorOutside: (side) => doorPoint(side, 0.75),
    doorInside: (side) => doorPoint(side, -0.55),
    doorOpen: (side) => (doors[side] ? doors[side].open : 1),
    // hold a door open (+1) or let go of it (-1); it shuts once nobody holds it
    holdDoor(side, n) { const d = doors[side]; if (d) d.holds = Math.max(0, d.holds + n); },
    shutDoors() { for (const d of Object.values(doors)) { d.holds = 0; d.open = 0; d.pivot.rotation.y = 0; } },
    update(car, dt, brakeOn) {
      for (const d of Object.values(doors)) {
        const want = d.holds > 0 ? 1 : 0;
        d.open += Math.sign(want - d.open) * Math.min(Math.abs(want - d.open), dt * (want ? 3.5 : 4.5));
        const k = d.open * d.open * (3 - 2 * d.open);
        d.pivot.rotation.y = -d.side * k * 1.15;   // the rear edge swings out
      }
      const steerAng = -car.steer * 0.45;
      const step = lastWheel == null ? 0 : car.wheel - lastWheel;
      lastWheel = car.wheel;
      visAng += Math.max(-0.5, Math.min(0.5, step));
      const blur = Math.max(0, Math.min(0.85, (Math.abs(step) - 0.25) * 1.6));
      for (const b of blurs) { b.material.opacity = blur; b.visible = blur > 0.01; }
      for (const w of wheels) {
        if (w.front) w.pivot.rotation.y = steerAng;
        w.spin.rotation.x = visAng;
      }
      wheelRing.rotation.z = car.steer * 1.4;
      tailMat.emissiveIntensity = brakeOn ? 4 : 1.2;
      if (modelBrake) for (const b of modelBrake) b.visible = brakeOn;
      const fl = car.boosting ? 1 : 0;
      for (const f of flames) {
        const t = 0.6 + Math.random() * 0.8;
        f.visible = fl > 0;
        f.scale.set(1, Math.max(0.001, fl * (1.6 + Math.random() * 0.8)), 1);
        f.position.z = -2.3 - fl * 0.8 * t;
      }
    },
  };
}

// ------------------------------------------------------------------ traffic cars
const trafficGeo = {};
function tg(key, make) { return trafficGeo[key] || (trafficGeo[key] = make()); }
export function buildTrafficCar(type, color) {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3 });
  const glass = std(0x1b2430, { roughness: 0.15, metalness: 0.4 });
  const tire = std(0x101012, { roughness: 0.9 });
  const L = type === 'van' ? 4.6 : type === 'hatch' ? 3.7 : 4.3;
  const H = type === 'van' ? 1.35 : 0.72;
  const lower = shadow(new THREE.Mesh(tg('lw' + type, () => new THREE.BoxGeometry(1.8, H, L)), body)); lower.position.y = 0.45 + H / 2; g.add(lower);
  const cabinH = type === 'van' ? 0.55 : 0.55;
  const cabL = type === 'van' ? 3.3 : type === 'hatch' ? 2.4 : 2.1;
  const cabin = shadow(new THREE.Mesh(tg('cb' + type, () => new THREE.BoxGeometry(1.62, cabinH, cabL)), glass));
  cabin.position.set(0, 0.45 + H + cabinH / 2 - (type === 'van' ? 0.55 : 0), type === 'sedan' ? -0.15 : type === 'hatch' ? -0.2 : -0.4);
  g.add(cabin);
  if (type !== 'van') {
    const roof = shadow(new THREE.Mesh(tg('rf' + type, () => new THREE.BoxGeometry(1.5, 0.08, cabL - 0.5)), body));
    roof.position.set(0, cabin.position.y + cabinH / 2 + 0.04, cabin.position.z); g.add(roof);
  }
  const wg = tg('wh', () => { const c = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 16); c.rotateZ(Math.PI / 2); return c; });
  for (const [x, z] of [[-0.88, L / 2 - 0.75], [0.88, L / 2 - 0.75], [-0.88, -L / 2 + 0.75], [0.88, -L / 2 + 0.75]]) {
    const w = shadow(new THREE.Mesh(wg, tire)); w.position.set(x, 0.36, z); g.add(w);
  }
  const tl = emis(0xff2a2a, 1.4), hl = emis(0xfff0c0, 1.5);
  for (const s of [-1, 1]) {
    const a = new THREE.Mesh(tg('lt', () => new THREE.BoxGeometry(0.3, 0.12, 0.05)), tl); a.position.set(s * 0.6, 0.85, -L / 2 - 0.01); g.add(a);
    const b = new THREE.Mesh(tg('lt', () => new THREE.BoxGeometry(0.3, 0.12, 0.05)), hl); b.position.set(s * 0.6, 0.85, L / 2 + 0.01); g.add(b);
  }
  return g;
}

// ------------------------------------------------------------------ passengers
const SKIN = [0xf1c8a5, 0xd9a07a, 0xb27c5a, 0x8a5a3c, 0x6b4328, 0x4a2e1d];
const TOPS = [0xe84a5f, 0x2a9d8f, 0xf4a261, 0x5b6cff, 0xf2f2f2, 0x8ac926, 0xff7bac, 0x222831];
const PANTS = [0x2b3a55, 0x3a3a3a, 0x7a5c3e, 0x1f4e5f, 0x6b2d5c, 0xcfc7b8];

// A customer: the footballer or James in their own clothes colour once those models have loaded,
// a block person until then (swapped in place, so anyone already standing there upgrades too).
export function buildPassenger(look) {
  const root = new THREE.Group();
  let fig = buildPerson(look);
  if (fig) root.add(fig.body);
  else {
    fig = buildBlockPassenger(look);
    root.add(fig.root);
    const block = fig;
    peopleReady.then(() => {
      const p = buildPerson(look);
      if (!p || fig !== block) return;
      root.remove(block.root);
      root.add(p.body);
      fig = p;
    });
  }
  return { root, pose: (mode, t) => fig.pose(mode, t) };
}

function buildBlockPassenger(look) {
  let s = look >>> 0;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const skin = std(pick(SKIN), { roughness: 0.6 });
  const top = std(pick(TOPS), { roughness: 0.7 });
  const pants = std(pick(PANTS), { roughness: 0.75 });
  const hairC = std(pick([0x15110e, 0x2a1b12, 0x5a3b22, 0xd8b45a, 0x8a2f2f, 0x15110e]), { roughness: 0.5 });
  const big = 0.92 + r() * 0.2;

  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const cap = (rad, len, mat, parent, x, y, z) => {
    const m = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(rad, len, 4, 10), mat));
    m.position.set(x, y, z); parent.add(m); return m;
  };
  cap(0.19, 0.38, top, body, 0, 1.12, 0);                       // torso
  const head = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 14), skin)); head.position.set(0, 1.6, 0); body.add(head);
  // hair / hat
  const style = Math.floor(r() * 5);
  if (style === 0) { const h = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairC)); h.position.set(0, 1.62, -0.01); body.add(h); }
  else if (style === 1) { const h = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), hairC)); h.position.set(0, 1.64, -0.02); h.scale.set(1, 0.9, 1); body.add(h); }
  else if (style === 2) { const h = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), std(0xffc116))); h.position.set(0, 1.64, 0); body.add(h); box(0.24, 0.02, 0.16, std(0xffc116), 0, 1.65, 0.16, body); }
  else if (style === 3) { const h = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairC)); h.position.set(0, 1.62, -0.01); body.add(h); const bun = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), hairC)); bun.position.set(0, 1.78, -0.04); body.add(bun); }
  // eyes
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), std(0x111111)); e.position.set(sx * 0.06, 1.62, 0.145); body.add(e); }

  // arms (pivot at shoulders)
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(0.25, 1.38, 0); armR.position.set(-0.25, 1.38, 0);
  cap(0.055, 0.4, top, armL, 0, -0.26, 0); cap(0.055, 0.4, top, armR, 0, -0.26, 0);
  const handL = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), skin)); handL.position.y = -0.52; armL.add(handL);
  const handR = handL.clone(); armR.add(handR);
  body.add(armL, armR);
  // legs
  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(0.11, 0.84, 0); legR.position.set(-0.11, 0.84, 0);
  cap(0.075, 0.55, pants, legL, 0, -0.4, 0); cap(0.075, 0.55, pants, legR, 0, -0.4, 0);
  body.add(legL, legR);
  const shoeMat = std(0x1a1a1a);
  const shoe = (leg) => { const m = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.24), shoeMat)); m.position.set(0, -0.8, 0.05); leg.add(m); };
  shoe(legL); shoe(legR);

  // bag
  const bagKind = Math.floor(r() * 4);
  const bag = new THREE.Group();
  if (bagKind === 0) { box(0.34, 0.26, 0.1, std(0x2b2b2b), 0, 0.0, 0, bag); bag.position.set(0, 1.2, -0.22); body.add(bag); }
  else if (bagKind === 1) { box(0.36, 0.26, 0.1, std(0x6b3a1f), 0, 0, 0, bag); bag.position.set(0.32, 0.55, 0.0); body.add(bag); armL.userData.holds = true; }
  else if (bagKind === 2) { box(0.4, 0.55, 0.22, std(0x2a6fd6), 0, 0, 0, bag); bag.position.set(0.32, 0.4, 0); body.add(bag); }

  g.scale.setScalar(big);
  return {
    root: g, body, armL, armR, legL, legR, head,
    pose(mode, t) {
      body.position.y = 0; body.rotation.set(0, 0, 0);
      if (mode === 'wave') {
        armR.rotation.set(0, 0, 2.7 + Math.sin(t * 9) * 0.25);
        armL.rotation.set(0, 0, 0.1);
        legL.rotation.x = 0; legR.rotation.x = 0;
        body.position.y = Math.abs(Math.sin(t * 4.5)) * 0.04;
        body.rotation.z = Math.sin(t * 3) * 0.04;
      } else if (mode === 'run') {
        const p = Math.sin(t * 16);
        legL.rotation.x = p * 0.9; legR.rotation.x = -p * 0.9;
        armL.rotation.set(-p * 0.9, 0, 0.1); armR.rotation.set(p * 0.9, 0, -0.1);
        body.position.y = Math.abs(p) * 0.08;
        body.rotation.x = 0.15;
      } else if (mode === 'sit') {
        legL.rotation.x = -1.5; legR.rotation.x = -1.5;
        armL.rotation.set(-0.5, 0, 0.2); armR.rotation.set(-0.5, 0, -0.2);
        body.position.y = -0.38; // lowered onto the seat
      } else if (mode === 'cheer') {
        armL.rotation.set(0, 0, -2.6 + Math.sin(t * 12) * 0.2); armR.rotation.set(0, 0, 2.6 - Math.sin(t * 12) * 0.2);
        legL.rotation.x = 0; legR.rotation.x = 0;
        body.position.y = Math.abs(Math.sin(t * 8)) * 0.18;
      } else if (mode === 'walk') {
        const p = Math.sin(t * 7);
        legL.rotation.x = p * 0.5; legR.rotation.x = -p * 0.5;
        armL.rotation.set(-p * 0.5, 0, 0.1); armR.rotation.set(p * 0.5, 0, -0.1);
      } else { // idle
        armL.rotation.set(0, 0, 0.1); armR.rotation.set(0, 0, -0.1);
        legL.rotation.x = 0; legR.rotation.x = 0;
      }
    },
  };
}

// ------------------------------------------------------------------ the cab model
// "Ford Mondeo TAXI" by TSB3DMODELS on Sketchfab, CC BY-NC 4.0.
// The file has three meshes: all four wheels merged in one, the roof light, and the body.
// The wheels are split back apart here so each one can roll and the front pair can steer.
const CAB_URL = '/models/cab/taxi.glb';
const CAB_LEN = 4.6;          // metres, bumper to bumper
const CAB_FLIP = false;       // model front faces +y in its own space, which maps to our +z

let cabPromise = null;
export function loadCabModel() {
  if (cabPromise) return cabPromise;
  cabPromise = new GLTFLoader().loadAsync(CAB_URL).then((gltf) => {
    const meshes = [];
    gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
    // bounding boxes in the file's own (z-up) space
    const bb = (m) => { m.geometry.computeBoundingBox(); return m.geometry.boundingBox; };
    const sized = meshes.map((m) => ({ m, b: bb(m) }));
    sized.sort((a, b) => (b.b.max.y - b.b.min.y) - (a.b.max.y - a.b.min.y));
    const body = sized[0];
    const rest = sized.slice(1);
    // the wheel mesh is the one whose lowest point is the ground; the other is the roof light
    rest.sort((a, b) => a.b.min.z - b.b.min.z);
    const wheelsM = rest[0], light = rest[1];
    const groundZ = Math.min(body.b.min.z, wheelsM.b.min.z);
    const s = CAB_LEN / (body.b.max.y - body.b.min.y);

    // file space (x, y, z-up) -> cab space (x, y-up, z-forward), scaled to metres, sitting on y=0
    const M = new THREE.Matrix4()
      .makeTranslation(0, -groundZ * s, 0)
      .multiply(new THREE.Matrix4().makeRotationY(CAB_FLIP ? Math.PI : 0))
      .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
      .multiply(new THREE.Matrix4().makeScale(s, s, s));
    const toCab = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(M);

    // a geometry made of some of the triangles of a non-indexed source (t = first vertex of each)
    const subGeo = (src, tris) => {
      const g = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(src.attributes)) {
        const arr = new attr.array.constructor(tris.length * 3 * attr.itemSize);
        tris.forEach((t, i) => { for (let v = 0; v < 3; v++) for (let c = 0; c < attr.itemSize; c++) arr[(i * 3 + v) * attr.itemSize + c] = attr.array[(t + v) * attr.itemSize + c]; });
        g.setAttribute(name, new THREE.BufferAttribute(arr, attr.itemSize, attr.normalized));
      }
      return g;
    };
    const centroid = (pos, t) => [0, 1, 2].map((a) => (pos.getComponent(t, a) + pos.getComponent(t + 1, a) + pos.getComponent(t + 2, a)) / 3);

    // cut the two rear doors (panel + window) out of the body so they can swing open.
    // File units: x across, y along (front is -y), z up; the rear door sits between the panel seams at y 7 and 30.
    const bodySrc = body.m.geometry.index ? body.m.geometry.toNonIndexed() : body.m.geometry.clone();
    const bpos = bodySrc.attributes.position;
    const keep = [], doorTris = { '-1': [], '1': [] };
    for (let t = 0; t < bpos.count; t += 3) {
      const [cx, cy, cz] = centroid(bpos, t);
      if (Math.abs(cx) > 28.5 && cy > 6 && cy < 31 && cz > -15 && cz < 28.5) doorTris[cx < 0 ? -1 : 1].push(t);
      else keep.push(t);
    }
    const bodyGeo = subGeo(bodySrc, keep).applyMatrix4(M);
    const bodyMesh = new THREE.Mesh(bodyGeo, body.m.material);
    bodyMesh.castShadow = bodyMesh.receiveShadow = true;
    const group = new THREE.Group();
    group.add(bodyMesh);
    const doorMat = body.m.material.clone();
    doorMat.side = THREE.DoubleSide;
    const doors = [];
    for (const side of [-1, 1]) {
      const g = subGeo(bodySrc, doorTris[side]).applyMatrix4(M);
      g.computeBoundingBox();
      const b = g.boundingBox;
      // hinge on the front edge (cab forward is +z), at the outer skin
      const hinge = new THREE.Vector3(side > 0 ? b.max.x : b.min.x, 0, b.max.z);
      g.translate(-hinge.x, 0, -hinge.z);
      const mesh = new THREE.Mesh(g, doorMat);
      mesh.castShadow = mesh.receiveShadow = true;
      doors.push({ side, mesh, hinge, len: b.max.z - b.min.z, sill: b.min.y, top: b.max.y });
    }

    // split the merged wheels into four by quadrant, each recentred on its hub
    const src = wheelsM.m.geometry.index ? wheelsM.m.geometry.toNonIndexed() : wheelsM.m.geometry;
    const pos = src.attributes.position;
    const quads = {};
    for (let t = 0; t < pos.count; t += 3) {
      const [cx, cy] = centroid(pos, t);
      const k = (cx < 0 ? 'L' : 'R') + (cy < 0 ? 'B' : 'F');
      (quads[k] || (quads[k] = [])).push(t);
    }
    const wheels = [];
    for (const tris of Object.values(quads)) {
      const g = subGeo(src, tris);
      g.applyMatrix4(M);
      g.computeBoundingBox();
      const hub = g.boundingBox.getCenter(new THREE.Vector3());
      g.translate(-hub.x, -hub.y, -hub.z);
      const mesh = new THREE.Mesh(g, wheelsM.m.material);
      mesh.castShadow = mesh.receiveShadow = true;
      const sz = g.boundingBox.getSize(new THREE.Vector3());
      wheels.push({ mesh, x: hub.x, y: hub.y, z: hub.z, front: hub.z > 0, r: sz.y / 2, halfW: sz.x / 2 });
    }

    // where things go on this body
    bodyGeo.computeBoundingBox();
    const cb = bodyGeo.boundingBox;
    const lb = light.b, lc = toCab((lb.min.x + lb.max.x) / 2, (lb.min.y + lb.max.y) / 2, lb.min.z);
    // brake lights: glowing patches stuck onto the tail where the model's lamps are
    const brakeMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -4 });
    const ray = new THREE.Raycaster();
    const brakes = [-1, 1].map((sd) => {
      const x = sd * cb.max.x * 0.66, y = 0.95;
      ray.set(new THREE.Vector3(x, y, cb.min.z - 2), new THREE.Vector3(0, 0, 1));
      const hit = ray.intersectObject(bodyMesh)[0];
      const b = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.09), brakeMat);
      b.position.set(x, y, (hit ? hit.point.z : cb.min.z) - 0.015);
      b.rotation.y = Math.PI;
      b.visible = false;
      return b;
    });
    return { body: group, wheels, doors, roofY: lc.y, signZ: lc.z, rearZ: cb.min.z, brakes };
  }).catch((e) => { console.warn('cab model failed to load, keeping the built-in cab', e); return null; });
  return cabPromise;
}

// a spinning-rim smear: dark tyre ring, blurred grey hub streaks
let _blurTex = null;
function wheelBlurTex() {
  if (_blurTex) return _blurTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(60,62,66,0.95)');
  gr.addColorStop(0.18, 'rgba(150,152,156,0.85)');
  gr.addColorStop(0.55, 'rgba(95,98,104,0.8)');
  gr.addColorStop(0.72, 'rgba(40,41,44,0.9)');
  gr.addColorStop(0.9, 'rgba(18,18,20,0.95)');
  gr.addColorStop(1, 'rgba(18,18,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(200,202,206,0.18)';
  for (let r = 14; r < 44; r += 5) { g.lineWidth = 2; g.beginPath(); g.arc(64, 64, r, 0, 7); g.stroke(); }
  _blurTex = new THREE.CanvasTexture(c);
  _blurTex.colorSpace = THREE.SRGBColorSpace;
  return _blurTex;
}
