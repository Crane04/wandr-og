import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EDGE, ROAD_W, PITCH, ROAD_MAX, NR, CURB, roadCoords, LAND_Z0, LAND_Z1, mulberry32 } from './world.js';

// Everything here is visual. Physics lives in world.js; this file only has to agree with it
// about where roads, sidewalks (CURB high), buildings and the edge barriers are.

// the physical sky is far brighter than the rest of the scene; scale it so it doesn't flood the bloom
const SKY_GAIN = 0.32;
function dimSky(sky) {
  sky.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * ' + SKY_GAIN.toFixed(3) + ', 1.0 );'); };
  sky.material.needsUpdate = true;
}
const SUN_DIR = new THREE.Vector3(-90, 120, -70).normalize();
const SLAB = PITCH / 2 - ROAD_W / 2;      // 27: block centre to curb line
const BLD = SLAB - 4.3;                   // 22.7: block centre to building line
const FAR = 9;                            // filler city runs to block index +-FAR
const DETAIL_RING = NR + 3;               // filler blocks this close get shops and roof gear
const MARK_MAX = 6 * PITCH;               // road markings and lamps out to here
const FILLER_SET = EDGE + 6;              // filler buildings keep this far back from the barrier

function canvasTex(w, h, draw, repeat, aniso = 8, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  return t;
}
const R = Math.random;
const pickR = (a) => a[Math.floor(R() * a.length)];
function speckle(g, w, h, n, lo, hi, a0, a1, size = 1) {
  for (let i = 0; i < n; i++) {
    const v = (lo + R() * (hi - lo)) | 0;
    g.fillStyle = `rgba(${v},${v},${v},${a0 + R() * (a1 - a0)})`;
    g.fillRect(R() * w, R() * h, size, size);
  }
}
function blotches(g, w, h, n, rgb, a, r0, r1) {
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h, r = r0 + R() * (r1 - r0);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

// a pane of window glass: sky reflection, then sometimes blinds, curtains or a lit room
function pane(g, x, y, w, h, o = {}) {
  const gr = g.createLinearGradient(x, y, x + w * 0.35, y + h);
  gr.addColorStop(0, o.top || '#aac3d6'); gr.addColorStop(0.45, o.mid || '#587690'); gr.addColorStop(1, o.bot || '#25384a');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  const r = R();
  if (r < (o.blinds ?? 0.22)) {
    const bh = h * (0.2 + R() * 0.7);
    g.fillStyle = 'rgba(226,220,204,0.9)'; g.fillRect(x, y, w, bh);
    g.fillStyle = 'rgba(0,0,0,0.13)'; for (let yy = y + 3; yy < y + bh; yy += 4) g.fillRect(x, yy, w, 1);
  } else if (o.curtains && r < 0.5) {
    g.fillStyle = pickR(['#c9b48a', '#8a3a3a', '#e8e0cf', '#5a6f8a', '#7a8a5a', '#d7c3c8']);
    g.fillRect(x, y, w * 0.26, h); g.fillRect(x + w * 0.74, y, w * 0.26, h);
  } else if (r < 0.6) {
    g.fillStyle = 'rgba(255,212,150,0.28)'; g.fillRect(x, y, w, h);
  }
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.beginPath(); g.moveTo(x, y + h * 0.12); g.lineTo(x + w * 0.45, y); g.lineTo(x + w * 0.7, y); g.lineTo(x, y + h * 0.6); g.closePath(); g.fill();
}

// ---------------------------------------------------------------- facade textures (4 bays x 4 floors, 128px cells)
const FACADES = {
  glass: { bay: 3.2, floor: 3.8, rough: 0.22, metal: 0.45 },
  office: { bay: 3.6, floor: 3.9, rough: 0.6, metal: 0.05 },
  brick: { bay: 3.4, floor: 3.4, rough: 0.85, metal: 0 },
  stucco: { bay: 3.6, floor: 3.3, rough: 0.9, metal: 0 },
  industrial: { bay: 4.2, floor: 4.6, rough: 0.55, metal: 0.35 },
};
function drawFacade(kind, g) {
  const C = 128;
  if (kind === 'glass') {
    g.fillStyle = '#3b444d'; g.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const x = c * C, y = r * C;
      g.fillStyle = '#56616c'; g.fillRect(x, y + C - 24, C, 24);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, y + C - 24, C, 2);
      for (let k = 0; k < 2; k++) pane(g, x + 4 + k * 62, y + 4, 58, C - 32, { top: '#c3d6e4', mid: '#6b8aa3', bot: '#2c4459', blinds: 0.14 });
    }
  } else if (kind === 'office') {
    g.fillStyle = '#e0dbd1'; g.fillRect(0, 0, 512, 512);
    speckle(g, 512, 512, 9000, 150, 255, 0.05, 0.15);
    for (let r = 0; r < 4; r++) {
      const y = r * C;
      g.fillStyle = '#4b5158'; g.fillRect(0, y + 26, 512, 76);
      for (let x = 0; x < 512; x += 32) pane(g, x + 3, y + 29, 26, 70, { blinds: 0.25 });
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, y + 102, 512, 4);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, y + 22, 512, 3);
    }
    for (let x = 0; x < 512; x += C) { g.fillStyle = '#ece8df'; g.fillRect(x, 0, 10, 512); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + 10, 0, 3, 512); }
  } else if (kind === 'brick') {
    g.fillStyle = '#a3978a'; g.fillRect(0, 0, 512, 512);
    for (let y = 0, row = 0; y < 512; y += 6, row++) {
      for (let x = (row % 2) * -7; x < 512; x += 14) {
        const k = R();
        g.fillStyle = `rgb(${(138 + k * 40) | 0},${(62 + k * 22) | 0},${(46 + k * 16) | 0})`;
        g.fillRect(x + 1, y + 1, 12, 5);
      }
    }
    blotches(g, 512, 512, 30, '40,30,25', 0.12, 20, 70);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const x = c * C + 38, y = r * C + 24, w = 52, h = 76;
      g.fillStyle = '#d6cebf'; g.fillRect(x - 6, y - 10, w + 12, 10);
      g.fillStyle = '#cfc7b8'; g.fillRect(x - 7, y + h, w + 14, 6);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - 7, y + h + 6, w + 14, 3);
      g.fillStyle = '#ece8df'; g.fillRect(x, y, w, h);
      pane(g, x + 4, y + 4, w - 8, h / 2 - 6, { curtains: true });
      pane(g, x + 4, y + h / 2 + 2, w - 8, h / 2 - 6, { curtains: true, blinds: 0 });
      if (R() < 0.12) {
        g.fillStyle = '#c9c9c4'; g.fillRect(x + 8, y + h - 26, 36, 22);
        g.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 5; k++) g.fillRect(x + 10 + k * 7, y + h - 22, 3, 15);
      }
    }
  } else if (kind === 'stucco') {
    g.fillStyle = '#f0ebe2'; g.fillRect(0, 0, 512, 512);
    speckle(g, 512, 512, 12000, 120, 255, 0.04, 0.1);
    for (let i = 0; i < 40; i++) { const x = R() * 512; const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, 'rgba(90,80,60,0)'); gr.addColorStop(1, 'rgba(90,80,60,0.08)'); g.fillStyle = gr; g.fillRect(x, R() * 256, 2 + R() * 6, 300); }
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const x = c * C + 40, y = r * C + 26, w = 48, h = 72;
      g.fillStyle = '#fbf8f2'; g.fillRect(x - 5, y - 5, w + 10, h + 10);
      pane(g, x, y, w, h, { curtains: true });
      g.fillStyle = '#fbf8f2'; g.fillRect(x + w / 2 - 2, y, 4, h);
      for (const sx of [x - 26, x + w + 4]) {
        g.fillStyle = '#41604f'; g.fillRect(sx, y - 2, 22, h + 4);
        g.fillStyle = 'rgba(0,0,0,0.25)'; for (let yy = y + 2; yy < y + h; yy += 5) g.fillRect(sx + 2, yy, 18, 2);
      }
      if (R() < 0.22) {
        g.fillStyle = '#2b2b2d'; g.fillRect(x - 14, y + h - 22, w + 28, 3); g.fillRect(x - 14, y + h + 4, w + 28, 3);
        for (let k = x - 14; k <= x + w + 14; k += 6) g.fillRect(k, y + h - 22, 2, 28);
      }
    }
  } else if (kind === 'industrial') {
    for (let x = 0; x < 512; x += 8) {
      const gr = g.createLinearGradient(x, 0, x + 8, 0);
      gr.addColorStop(0, '#9aa1a8'); gr.addColorStop(0.5, '#c5cace'); gr.addColorStop(1, '#868d94');
      g.fillStyle = gr; g.fillRect(x, 0, 8, 512);
    }
    for (let i = 0; i < 24; i++) { const x = R() * 512, y = R() * 400; const gr = g.createLinearGradient(0, y, 0, y + 140); gr.addColorStop(0, 'rgba(140,70,30,0.22)'); gr.addColorStop(1, 'rgba(140,70,30,0)'); g.fillStyle = gr; g.fillRect(x, y, 3 + R() * 5, 140); }
    for (let r = 0; r < 4; r++) {
      const y = r * C + 18;
      g.fillStyle = '#2f3337'; g.fillRect(0, y, 512, 40);
      for (let x = 0; x < 512; x += 32) pane(g, x + 3, y + 3, 26, 34, { blinds: 0.05, top: '#b9c8d2', mid: '#6d808f' });
    }
  }
}

// ---------------------------------------------------------------- shopfront atlas (4 x 4 cells of 384 x 256)
const SHOPS = [
  ['DELI', '#1f5e3b', '#fff'], ['PIZZA', '#b3261e', '#fff'], ['COFFEE', '#3b2a20', '#f2d8b0'], ['PHARMACY', '#f4f4f0', '#1a7a3a'],
  ['LAUNDRY', '#2a5aa8', '#fff'], ['BAKERY', '#f2d7a6', '#6b3a1a'], ['FLOWERS', '#d9748f', '#fff'], ['BOOKS', '#22324a', '#f4d27a'],
  ['DINER', '#d9302c', '#fff'], ['HARDWARE', '#f2b400', '#1a1a1a'], ['BARBER', '#1b1b1b', '#e8e8e8'], ['GROCERY', '#3f8a2e', '#fff'],
  ['HOTEL', 'lobby'], ['BANK', 'lobby'], ['LOADING 1', 'garage'], ['LOADING 2', 'garage'],
];
function drawShops(g) {
  const W = 384, H = 256;
  SHOPS.forEach(([name, sign, fg], i) => {
    const x0 = (i % 4) * W, y0 = Math.floor(i / 4) * H;
    g.save(); g.beginPath(); g.rect(x0, y0, W, H); g.clip();
    if (sign === 'garage') {
      g.fillStyle = '#8d949a'; g.fillRect(x0, y0, W, H);
      g.fillStyle = '#2b2d30'; g.fillRect(x0 + 34, y0 + 34, W - 68, H - 34);
      for (let y = y0 + 40; y < y0 + H; y += 9) { g.fillStyle = '#9ea7ae'; g.fillRect(x0 + 40, y, W - 80, 6); g.fillStyle = '#6f777e'; g.fillRect(x0 + 40, y + 6, W - 80, 3); }
      for (let x = x0 + 34; x < x0 + W - 34; x += 24) { g.fillStyle = '#f2c230'; g.fillRect(x, y0 + 14, 12, 14); g.fillStyle = '#1b1b1b'; g.fillRect(x + 12, y0 + 14, 12, 14); }
      g.fillStyle = '#1b1b1b'; g.font = '900 30px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, x0 + W / 2, y0 + 120);
    } else if (sign === 'lobby') {
      g.fillStyle = '#cfc6b4'; g.fillRect(x0, y0, W, H);
      speckle(g, W, H, 1500, 120, 255, 0.05, 0.15);
      g.fillStyle = '#23262b'; g.fillRect(x0 + 40, y0 + 18, W - 80, 46);
      g.fillStyle = '#d9b45a'; g.font = '700 32px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name.split('').join(' '), x0 + W / 2, y0 + 42);
      g.fillStyle = '#2a2e33'; g.fillRect(x0 + 48, y0 + 80, W - 96, H - 80);
      for (let k = 0; k < 3; k++) pane(g, x0 + 56 + k * 94, y0 + 88, 86, H - 92, { blinds: 0, top: '#9fb3c2', mid: '#3d4c58', bot: '#1c242c' });
      g.fillStyle = 'rgba(255,214,140,0.25)'; g.fillRect(x0 + 56, y0 + 88, W - 112, H - 92);
    } else {
      g.fillStyle = '#2d2c2b'; g.fillRect(x0, y0, W, H);
      g.fillStyle = sign; g.fillRect(x0 + 8, y0 + 12, W - 16, 58);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x0 + 8, y0 + 66, W - 16, 4);
      g.fillStyle = fg; g.font = `900 ${name.length > 7 ? 36 : 42}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, x0 + W / 2, y0 + 42);
      // display window with an interior: back wall, shelves, goods
      const wx = x0 + 14, wy = y0 + 84, ww = 250, wh = 150;
      const gr = g.createLinearGradient(0, wy, 0, wy + wh); gr.addColorStop(0, '#3a332c'); gr.addColorStop(1, '#1d1a17');
      g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(255,220,160,0.22)'; g.fillRect(wx, wy, ww, 40);
      for (let s = 0; s < 3; s++) {
        const sy = wy + 44 + s * 36;
        g.fillStyle = '#6b5a48'; g.fillRect(wx + 6, sy + 24, ww - 12, 4);
        for (let k = wx + 10; k < wx + ww - 16; k += 8 + R() * 10) { g.fillStyle = `hsl(${(R() * 360) | 0},55%,${45 + R() * 25}%)`; g.fillRect(k, sy + 24 - (8 + R() * 14), 6 + R() * 6, 24); }
      }
      g.fillStyle = 'rgba(190,215,235,0.18)'; g.fillRect(wx, wy, ww, wh);
      g.fillStyle = 'rgba(255,255,255,0.2)'; g.beginPath(); g.moveTo(wx, wy + 60); g.lineTo(wx + 90, wy); g.lineTo(wx + 140, wy); g.lineTo(wx, wy + 120); g.fill();
      g.fillStyle = '#1b1c1e'; g.fillRect(wx + ww / 2 - 2, wy, 4, wh); g.lineWidth = 6; g.strokeStyle = '#1b1c1e'; g.strokeRect(wx, wy, ww, wh);
      g.fillStyle = '#3a3a3a'; g.fillRect(wx, wy + wh, ww, H - (wy - y0) - wh);
      // door
      const dx = x0 + 280, dy = y0 + 90;
      g.fillStyle = '#1b1c1e'; g.fillRect(dx, dy, 90, H - 90 - (y0 - y0));
      pane(g, dx + 8, dy + 8, 74, 110, { blinds: 0, top: '#8aa0b0', mid: '#3a4652', bot: '#1d2329' });
      g.fillStyle = '#c9c9c9'; g.fillRect(dx + 70, dy + 70, 4, 26);
      g.fillStyle = '#efe8d8'; g.font = '700 13px Arial'; g.fillText('OPEN', dx + 45, dy + 30);
    }
    g.restore();
  });
}

// ---------------------------------------------------------------- billboard ads (2 x 3 cells of 512 x 256)
const ADS = [
  ['WANDR.FUN', 'PLAY TOGETHER. PHONES ARE CONTROLLERS.', '#14161c', '#ffc116', '#ffffff'],
  ['HOP IN CABS', 'WE GET YOU THERE. MOSTLY.', '#ffc116', '#1a1a1a', '#1a1a1a'],
  ['IRON COURTYARD', 'NOW FIGHTING ON WANDR', '#3b4a6b', '#ffffff', '#cfe0ff'],
  ['LAST BLOCK', 'HOLD THE LINE', '#1c1f24', '#ff4d5e', '#e0e0e0'],
  ['NITRO RACING', 'FLOOR IT', '#d9302c', '#ffffff', '#ffe7a0'],
  ['98.4 SUNSET FM', 'DRIVE TIME HITS', '#ff8a3d', '#ffffff', '#2a1a10'],
];
function drawAds(g) {
  ADS.forEach(([title, sub, bg, fg, sfg], i) => {
    const x0 = (i % 2) * 512, y0 = Math.floor(i / 2) * 256;
    const gr = g.createLinearGradient(x0, y0, x0 + 512, y0 + 256); gr.addColorStop(0, bg); gr.addColorStop(1, '#000');
    g.fillStyle = bg; g.fillRect(x0, y0, 512, 256);
    g.globalAlpha = 0.35; g.fillStyle = gr; g.fillRect(x0, y0, 512, 256); g.globalAlpha = 1;
    g.fillStyle = fg; g.font = '900 64px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(title, x0 + 256, y0 + 108, 480);
    g.fillStyle = sfg; g.font = '700 24px Arial'; g.fillText(sub, x0 + 256, y0 + 180, 470);
  });
}

// ---------------------------------------------------------------- geometry bucket: quads/boxes/arbitrary geo with vertex colours
class Bucket {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; }
  quad(a, b, c, d, uv, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const [u0, v0, u1, v1] = uv || [0, 0, 1, 1];
    for (const [p, u, v] of [[a, u0, v0], [b, u1, v0], [c, u1, v1], [a, u0, v0], [c, u1, v1], [d, u0, v1]]) {
      this.p.push(p[0], p[1], p[2]); this.n.push(nx, ny, nz); this.uv.push(u, v); this.c.push(col.r, col.g, col.b);
    }
  }
  box(x0, x1, y0, y1, z0, z1, col, uvs = 0.25) {
    const s = uvs;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0 * s, y0 * s, x1 * s, y1 * s], col); // +z
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1 * s, y0 * s, x0 * s, y1 * s], col); // -z
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [z1 * s, y0 * s, z0 * s, y1 * s], col); // +x
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [z0 * s, y0 * s, z1 * s, y1 * s], col); // -x
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [x0 * s, z1 * s, x1 * s, z0 * s], col); // top
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0 * s, z0 * s, x1 * s, z1 * s], col); // bottom
  }
  geo(g, col, m) {
    let ng = g.index ? g.toNonIndexed() : g;
    if (m) ng = ng.clone().applyMatrix4(m);
    const P = ng.attributes.position, N = ng.attributes.normal, U = ng.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(N.getX(i), N.getY(i), N.getZ(i));
      this.uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0); this.c.push(col.r, col.g, col.b);
    }
  }
  mesh(mat, shadow = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadow; m.receiveShadow = true;
    return m;
  }
}
const col = (hex) => new THREE.Color(hex);
const WHITE = col(0xffffff);
// geometry with a baked colour, for merging multi-coloured props into one InstancedMesh
function tinted(g, hex) {
  const ng = g.index ? g.toNonIndexed() : g;
  const c = col(hex), a = new Float32Array(ng.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  ng.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2));
  return ng;
}
const boxG = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cylG = (r0, r1, h, x = 0, y = 0, z = 0, seg = 10) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z);

export function buildCity(scene, world, renderer) {
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const rnd = mulberry32(99);
  const RR = (a, b) => a + (b - a) * rnd();
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const rc = roadCoords();
  const occluders = [];  // extra camera blockers (filler buildings outside the playable city)
  const dummy = new THREE.Object3D();
  const tc = new THREE.Color();

  // ---------------------------------------------------------------- sky, light, fog, reflections
  const sky = new Sky();
  sky.scale.setScalar(3000);
  const su = sky.material.uniforms;
  su.turbidity.value = 3.2; su.rayleigh.value = 1.15; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.82;
  su.sunPosition.value.copy(SUN_DIR);
  dimSky(sky);
  scene.add(sky);
  const FOG = 0xbfd0de;
  scene.fog = new THREE.Fog(FOG, 160, 1250);

  // reflections come from the same sky over a dark city-coloured ground, not a studio room
  {
    const envScene = new THREE.Scene();
    const s2 = new Sky(); s2.scale.setScalar(50);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) s2.material.uniforms[k].value = su[k].value;
    s2.material.uniforms.sunPosition.value.copy(SUN_DIR);
    dimSky(s2);
    envScene.add(s2);
    const groundEnv = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5b5955, side: THREE.BackSide }));
    groundEnv.position.y = -0.5;
    envScene.add(groundEnv);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    if ('environmentIntensity' in scene) scene.environmentIntensity = 0.5;
    pmrem.dispose();
  }

  scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x6f6658, 0.55));
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.0);
  sun.position.set(-90, 120, -70);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 20; sc.far = 420;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  // clouds: soft lumpy sprites high up
  const cloudTex = canvasTex(256, 128, (g, w, h) => {
    for (let i = 0; i < 26; i++) {
      const x = 40 + R() * 176, y = 50 + R() * 40 - Math.abs(x - 128) * 0.15, r = 18 + R() * 34;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const sh = g.createLinearGradient(0, 0, 0, h); sh.addColorStop(0.5, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(70,80,100,0.25)');
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = sh; g.fillRect(0, 0, w, h);
  });
  const clouds = [];
  for (let i = 0; i < 22; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
    const a = rnd() * Math.PI * 2, d = 900 + rnd() * 900;
    s.position.set(Math.sin(a) * d, 240 + rnd() * 220, Math.cos(a) * d);
    s.scale.set(380 + rnd() * 360, 150 + rnd() * 110, 1);
    scene.add(s); clouds.push(s);
  }

  // ---------------------------------------------------------------- textures and materials
  const tex = {
    asphalt: canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#4b4d52'; g.fillRect(0, 0, w, h);
      blotches(g, w, h, 30, '255,255,255', 0.04, 40, 120);
      blotches(g, w, h, 30, '0,0,0', 0.07, 30, 100);
      speckle(g, w, h, 30000, 30, 120, 0.25, 0.6);
      speckle(g, w, h, 3000, 140, 200, 0.2, 0.5, 2);
      g.strokeStyle = 'rgba(22,22,24,0.5)'; g.lineWidth = 1.2;
      for (let i = 0; i < 7; i++) { let x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 14; k++) { x += (R() - 0.5) * 24; y += (R() - 0.5) * 24; g.lineTo(x, y); } g.stroke(); }
    }, null, aniso),
    concrete: canvasTex(512, 512, (g, w, h) => {
      const n = 4, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = (182 + R() * 18) | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 10})`; g.fillRect(i * s, j * s, s, s); }
      speckle(g, w, h, 22000, 90, 230, 0.1, 0.25);
      blotches(g, w, h, 14, '60,55,45', 0.12, 10, 40);
      g.fillStyle = 'rgba(70,64,56,0.6)';
      for (let i = 0; i < n; i++) { g.fillRect(i * s, 0, 2, h); g.fillRect(0, i * s, w, 2); }
    }, null, aniso),
    grass: canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#58843a'; g.fillRect(0, 0, w, h);
      blotches(g, w, h, 40, '120,150,60', 0.25, 20, 80);
      blotches(g, w, h, 30, '30,60,20', 0.25, 20, 70);
      for (let i = 0; i < 26000; i++) { g.fillStyle = `hsla(${85 + R() * 30},${40 + R() * 25}%,${22 + R() * 28}%,0.7)`; g.fillRect(R() * w, R() * h, 1, 2 + R() * 3); }
    }, null, aniso),
    roof: canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#77736d'; g.fillRect(0, 0, w, h);
      speckle(g, w, h, 14000, 50, 200, 0.2, 0.5);
      blotches(g, w, h, 8, '30,30,30', 0.2, 10, 40);
      g.fillStyle = 'rgba(0,0,0,0.15)'; for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 2, h);
    }, null, aniso),
    shops: canvasTex(1536, 1024, (g) => drawShops(g), null, aniso),
    ads: canvasTex(1024, 768, (g) => drawAds(g), null, aniso),
    manhole: canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#3a3b3d'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#26272a'; g.lineWidth = 4; for (let r = 14; r < 64; r += 12) { g.beginPath(); g.arc(64, 64, r, 0, 7); g.stroke(); }
      g.lineWidth = 3; for (let a = 0; a < 8; a++) { g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a * 0.785) * 60, 64 + Math.sin(a * 0.785) * 60); g.stroke(); }
      speckle(g, w, h, 900, 80, 160, 0.2, 0.4);
    }),
    barricade: canvasTex(256, 64, (g, w, h) => {
      for (let x = -64; x < w + 64; x += 32) { g.fillStyle = (x / 32) % 2 ? '#f25a1a' : '#f4f1ea'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 32, 0); g.lineTo(x + 64, h); g.lineTo(x + 32, h); g.fill(); }
    }),
    roadSign: canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = '#f25a1a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#1a1a1a'; g.lineWidth = 8; g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#1a1a1a'; g.font = '900 40px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ROAD', w / 2, 44); g.fillText('CLOSED', w / 2, 88);
    }),
  };
  const facadeTex = {};
  for (const k of Object.keys(FACADES)) facadeTex[k] = canvasTex(512, 512, (g) => drawFacade(k, g), null, aniso);

  const mats = {
    facade: {},
    shops: new THREE.MeshStandardMaterial({ map: tex.shops, vertexColors: true, roughness: 0.5, metalness: 0.05 }),
    roof: new THREE.MeshStandardMaterial({ map: tex.roof, vertexColors: true, roughness: 0.95 }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 }),
    concrete: new THREE.MeshStandardMaterial({ map: tex.concrete, vertexColors: true, roughness: 0.9 }),
    grass: new THREE.MeshStandardMaterial({ map: tex.grass, roughness: 1 }),
  };
  for (const [k, f] of Object.entries(FACADES)) mats.facade[k] = new THREE.MeshStandardMaterial({ map: facadeTex[k], vertexColors: true, roughness: f.rough, metalness: f.metal });

  const B = { shops: new Bucket(), roof: new Bucket(), trim: new Bucket(), metal: new Bucket(), concrete: new Bucket(), grass: new Bucket(), facade: {} };
  for (const k of Object.keys(FACADES)) B.facade[k] = new Bucket();

  // ---------------------------------------------------------------- ground
  const L = 1700;
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(L * 2, L + EDGE), new THREE.MeshStandardMaterial({ map: tex.asphalt, roughness: 0.92 }));
  asphalt.geometry.attributes.uv.array.forEach((v, i, a) => { a[i] = v * (i % 2 ? (L + EDGE) : L * 2) / 9; });
  asphalt.rotation.x = -Math.PI / 2; asphalt.position.set(0, 0, (EDGE - L) / 2);
  asphalt.receiveShadow = true;
  scene.add(asphalt);

  // a raised slab of paving: world-space uv on top so 1.5 m flags line up across blocks
  const curbCol = col(0xc9c4ba);
  function slab(x0, x1, z0, z1, h = CURB, y0 = 0) {
    const s = 1 / 6;
    B.concrete.quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], [x0 * s, z1 * s, x1 * s, z0 * s], WHITE);
    B.trim.quad([x0, y0, z1], [x1, y0, z1], [x1, h, z1], [x0, h, z1], null, curbCol);
    B.trim.quad([x1, y0, z0], [x0, y0, z0], [x0, h, z0], [x1, h, z0], null, curbCol);
    B.trim.quad([x1, y0, z1], [x1, y0, z0], [x1, h, z0], [x1, h, z1], null, curbCol);
    B.trim.quad([x0, y0, z0], [x0, y0, z1], [x0, h, z1], [x0, h, z0], null, curbCol);
  }

  // ---------------------------------------------------------------- buildings
  const TINT = {
    glass: [0xffffff, 0xdfe9f2, 0xe9efe9, 0xf2e8da, 0xd9e3ea],
    office: [0xffffff, 0xf2ece0, 0xe6e3dc, 0xd9d4ca, 0xefe2d0],
    brick: [0xffffff, 0xf0d8c4, 0xd8c0a8, 0xe8e0d8, 0xc8b098, 0xffe0c8],
    industrial: [0xffffff, 0xdfe6e8, 0xe8e2d8, 0xd0dad4],
  };
  const PARAPET = { glass: 0x454c54, office: 0xd8d2c6, brick: 0xcbc2b2, industrial: 0x8d949a };
  const roofs = [];         // { x, z, y, type }
  const awnings = [];       // { x, y, z, ry, w, color }
  const AWNING_COLS = [0x1f5e3b, 0xb3261e, 0x2a5aa8, 0x3b2a20, 0xd9748f, 0xf2b400, 0x22324a, 0x7a2a4a, 0x2f7a6a];

  // facade around a box from y0 to y1; streetFaces says which sides get shopfronts at ground level
  function building(b, style, tint, opts = {}) {
    const { x0, x1, z0, z1 } = b;
    const y0 = b.y0 || 0, top = b.h;
    const f = FACADES[style];
    const tintC = col(tint);
    const gf = opts.shops ? (style === 'industrial' ? 5.2 : 4.6) : 0;
    const offU = Math.floor(rnd() * 4) / 4, offV = Math.floor(rnd() * 4) / 4;
    const faces = [
      { nx: 1, nz: 0, cx: x1, cz: (z0 + z1) / 2, W: z1 - z0 },
      { nx: -1, nz: 0, cx: x0, cz: (z0 + z1) / 2, W: z1 - z0 },
      { nx: 0, nz: 1, cx: (x0 + x1) / 2, cz: z1, W: x1 - x0 },
      { nx: 0, nz: -1, cx: (x0 + x1) / 2, cz: z0, W: x1 - x0 },
    ];
    const floors = Math.max(1, Math.round((top - y0 - gf) / f.floor));
    for (const fc of faces) {
      const rx = fc.nz, rz = -fc.nx;
      const Lx = fc.cx - rx * fc.W / 2, Lz = fc.cz - rz * fc.W / 2;
      const street = opts.shops && opts.street(fc);
      const bays = Math.max(1, Math.round(fc.W / f.bay)) / 4;
      if (gf) {
        if (street) {
          const n = Math.max(1, Math.round(fc.W / 7));
          for (let i = 0; i < n; i++) {
            const a = (fc.W * i) / n, e = (fc.W * (i + 1)) / n;
            let cell;
            if (style === 'industrial') cell = 14 + (rnd() < 0.5 ? 1 : 0);
            else if (style === 'glass' || style === 'office') cell = rnd() < 0.35 ? 12 + (rnd() < 0.5 ? 1 : 0) : Math.floor(rnd() * 12);
            else cell = Math.floor(rnd() * 12);
            const cu = (cell % 4) / 4, cv = 1 - (Math.floor(cell / 4) + 1) / 4, px = 0.5 / 1536;
            B.shops.quad([Lx + rx * a, y0, Lz + rz * a], [Lx + rx * e, y0, Lz + rz * e], [Lx + rx * e, y0 + gf, Lz + rz * e], [Lx + rx * a, y0 + gf, Lz + rz * a], [cu + px, cv + px, cu + 0.25 - px, cv + 0.25 - px], WHITE);
            if (cell < 12 && opts.awnings) {
              const mid = (a + e) / 2;
              awnings.push({ x: Lx + rx * mid + fc.nx * 0.75, z: Lz + rz * mid + fc.nz * 0.75, y: y0 + 3.05, ry: Math.atan2(fc.nx, fc.nz), w: (e - a) * 0.86, color: pick(AWNING_COLS) });
            }
          }
        } else {
          B.facade[style].quad([Lx, y0, Lz], [Lx + rx * fc.W, y0, Lz + rz * fc.W], [Lx + rx * fc.W, y0 + gf, Lz + rz * fc.W], [Lx, y0 + gf, Lz], [offU, offV, offU + bays, offV + 0.25], tintC);
        }
      }
      B.facade[style].quad([Lx, y0 + gf, Lz], [Lx + rx * fc.W, y0 + gf, Lz + rz * fc.W], [Lx + rx * fc.W, top, Lz + rz * fc.W], [Lx, top, Lz], [offU, offV, offU + bays, offV + floors / 4], tintC);
    }
    // roof
    const s = 1 / 7;
    B.roof.quad([x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0], [x0 * s, z1 * s, x1 * s, z0 * s], tintC.clone().lerp(WHITE, 0.6));
    // parapet and cornice / string course
    const pc = col(PARAPET[style] ?? 0xd8d0c0).multiply(style === 'brick' || style === 'industrial' ? WHITE : tintC);
    const ph = style === 'glass' ? 1.2 : 0.9, t = 0.3;
    B.trim.box(x0 - 0.05, x1 + 0.05, top, top + ph, z1 - t, z1 + 0.05, pc);
    B.trim.box(x0 - 0.05, x1 + 0.05, top, top + ph, z0 - 0.05, z0 + t, pc);
    B.trim.box(x1 - t, x1 + 0.05, top, top + ph, z0 + t, z1 - t, pc);
    B.trim.box(x0 - 0.05, x0 + t, top, top + ph, z0 + t, z1 - t, pc);
    if (style !== 'glass' && style !== 'industrial' && opts.detail) {
      const o = 0.35, cc = pc.clone().multiplyScalar(0.92);
      B.trim.box(x0 - o, x1 + o, top - 0.55, top, z0 - o, z1 + o, cc);
      if (gf) B.trim.box(x0 - 0.16, x1 + 0.16, y0 + gf - 0.05, y0 + gf + 0.35, z0 - 0.16, z1 + 0.16, cc);
    }
    if (gf && style === 'glass') B.metal.box(x0 - 0.08, x1 + 0.08, y0 + gf - 0.05, y0 + gf + 0.3, z0 - 0.08, z1 + 0.08, col(0x3a4048));
    return { floors, gf, f };
  }

  // fire escape on a street face of a brick walk-up
  const tmpM = new THREE.Matrix4(), basis = new THREE.Matrix4(), rotM = new THREE.Matrix4();
  const iron = col(0x2b2d30);
  function fireEscape(fc, y0, floorH, floors) {
    const rx = fc.nz, rz = -fc.nx;
    const W = 4.4, D = 1.25;
    basis.makeBasis(new THREE.Vector3(rx, 0, rz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(fc.nx, 0, fc.nz)).setPosition(fc.cx, 0, fc.cz);
    const put = (sx, sy, sz, lx, ly, lz, rotZ = 0) => {
      tmpM.makeTranslation(lx, ly, lz); if (rotZ) tmpM.multiply(rotM.makeRotationZ(rotZ));
      B.metal.geo(new THREE.BoxGeometry(sx, sy, sz), iron, basis.clone().multiply(tmpM));
    };
    for (let k = 0; k < floors; k++) {
      const y = y0 + k * floorH + 0.15;
      put(W, 0.07, D, 0, y, D / 2);
      put(W, 0.05, 0.05, 0, y + 1.0, D - 0.03);
      put(0.05, 0.05, D, -W / 2, y + 1.0, D / 2); put(0.05, 0.05, D, W / 2, y + 1.0, D / 2);
      for (let i = 0; i <= 6; i++) put(0.03, 1.0, 0.03, -W / 2 + (W * i) / 6, y + 0.5, D - 0.03);
      if (k < floors - 1) {
        const dir = k % 2 ? 1 : -1, run = W * 0.7, ang = Math.atan2(floorH, run) * dir;
        put(Math.hypot(run, floorH), 0.06, 0.55, 0, y + floorH / 2, D * 0.55, ang);
      }
    }
    // drop ladder to the second floor
    put(0.05, 2.4, 0.05, W / 2 - 0.3, y0 - 1.2 + 0.15, D - 0.05); put(0.05, 2.4, 0.05, W / 2 - 0.8, y0 - 1.2 + 0.15, D - 0.05);
  }

  // water tower on a roof (classic wooden tank on legs)
  const wood = col(0x6e5137), woodDark = col(0x4a3524), legC = col(0x3b3d40);
  function waterTower(x, z, y) {
    const leg = 2.2, r = 1.55, h = 3.0;
    for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.metal.geo(cylG(0.09, 0.09, leg, x + dx * 1.1, y + leg / 2, z + dz * 1.1, 6), legC);
    B.metal.geo(cylG(r + 0.2, r + 0.2, 0.15, x, y + leg, z, 16), legC);
    B.trim.geo(cylG(r, r * 1.04, h, x, y + leg + h / 2 + 0.07, z, 16), wood);
    for (let k = 0; k < 3; k++) B.metal.geo(cylG(r * 1.04 + 0.03, r * 1.04 + 0.03, 0.07, x, y + leg + 0.5 + k * 1.0, z, 16), woodDark);
    B.trim.geo(new THREE.ConeGeometry(r + 0.15, 1.3, 16).translate(x, y + leg + h + 0.72, z), woodDark);
  }

  function blockStreetTest(bx, bz, half) {
    return (fc) => {
      if (fc.nx) return Math.abs(fc.cx - (bx + fc.nx * half)) < 1.2;
      return Math.abs(fc.cz - (bz + fc.nz * half)) < 1.2;
    };
  }

  // ---- the playable city: world.boxes are the colliders, we dress them
  const blockOf = (x, z) => ({ bx: Math.floor(x / PITCH) * PITCH + PITCH / 2, bz: Math.floor(z / PITCH) * PITCH + PITCH / 2 });
  const fireCandidates = [];
  for (const b of world.boxes) {
    if (b.kind === 'wall') continue;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const { bx, bz } = blockOf(cx, cz);
    let style;
    if (b.kind === 'tower') style = rnd() < 0.55 ? 'glass' : 'office';
    else if (b.kind === 'mid') style = rnd() < 0.62 ? 'brick' : rnd() < 0.5 ? 'stucco' : 'office';
    else if (b.kind === 'low') style = rnd() < 0.55 ? 'stucco' : 'brick';
    else style = 'industrial';
    const tint = style === 'stucco' ? b.color : pick(TINT[style]);
    const street = blockStreetTest(bx, bz, BLD);
    const info = building({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, h: b.h }, style, tint, { shops: b.h >= 6, street, detail: true, awnings: true });
    const w = b.x1 - b.x0, d = b.z1 - b.z0;
    if (b.kind === 'tower' && rnd() < 0.7) {
      const sb = { x0: cx - w * 0.32, x1: cx + w * 0.32, z0: cz - d * 0.32, z1: cz + d * 0.32, y0: b.h, h: b.h + b.h * 0.28 };
      building(sb, style, tint, { detail: false });
      roofs.push({ type: 'antenna', x: cx, z: cz, y: sb.h });
      roofs.push({ type: 'ac', x: b.x0 + 2.5, z: b.z0 + 2.5, y: b.h });
    } else {
      roofs.push({ type: 'ac', x: cx + (rnd() - 0.5) * w * 0.4, z: cz + (rnd() - 0.5) * d * 0.4, y: b.h });
      if (rnd() < 0.5) roofs.push({ type: 'ac', x: cx + (rnd() - 0.5) * w * 0.5, z: cz + (rnd() - 0.5) * d * 0.5, y: b.h });
      if (rnd() < 0.6) B.trim.box(b.x0 + 2, b.x0 + 4.6, b.h, b.h + 2.8, b.z1 - 5, b.z1 - 2, col(0xb9b3a8));   // stair bulkhead
      if ((style === 'brick' || style === 'stucco') && b.h >= 12 && rnd() < 0.45) waterTower(cx + (rnd() - 0.5) * w * 0.3, cz + (rnd() - 0.5) * d * 0.3, b.h);
    }
    if (style === 'brick' && b.h >= 12) {
      const faces = [
        { nx: 1, nz: 0, cx: b.x1, cz, W: d }, { nx: -1, nz: 0, cx: b.x0, cz, W: d },
        { nx: 0, nz: 1, cx, cz: b.z1, W: w }, { nx: 0, nz: -1, cx, cz: b.z0, W: w },
      ].filter((fc) => street(fc) && fc.W > 9);
      if (faces.length) fireCandidates.push({ fc: pick(faces), info });
    }
    if (b.kind !== 'tower' && b.h < 22 && rnd() < 0.12) roofs.push({ type: 'billboard', x: cx, z: cz, y: b.h, b, street });
  }
  for (const { fc, info } of fireCandidates) {
    // shift the fire escape off-centre so it doesn't sit over the shop door line
    const rx = fc.nz, rz = -fc.nx, sh = fc.W * 0.2;
    fireEscape({ ...fc, cx: fc.cx + rx * sh, cz: fc.cz + rz * sh }, info.gf + 0.1, info.f.floor, Math.max(1, info.floors - 1));
  }

  // sidewalks under every block of the playable city
  for (const bk of world.blocks) slab(bk.cx - SLAB, bk.cx + SLAB, bk.cz - SLAB, bk.cz + SLAB);

  // parks: grass, a cross of paths, low hedges
  for (const bk of world.blocks) {
    if (bk.kind !== 'park') continue;
    const g0 = BLD + 0.8, y = CURB + 0.01, s = 1 / 8;
    B.grass.quad([bk.cx - g0, y, bk.cz + g0], [bk.cx + g0, y, bk.cz + g0], [bk.cx + g0, y, bk.cz - g0], [bk.cx - g0, y, bk.cz - g0], [0, 0, 6, 6], WHITE);
    const py = CURB + 0.02, pw = 1.6;
    B.concrete.quad([bk.cx - g0, py, bk.cz + 18 + pw], [bk.cx + g0, py, bk.cz + 18 + pw], [bk.cx + g0, py, bk.cz + 18 - pw], [bk.cx - g0, py, bk.cz + 18 - pw], [0, 0, 2 * g0 * s, 2 * pw * s], col(0xd8cdb8));
  }

  // ---- filler city beyond the barrier so streets don't end in nothing
  const STYLES_NEAR = ['brick', 'stucco', 'office', 'brick', 'glass', 'industrial'];
  for (let i = -FAR; i < FAR; i++) for (let j = -FAR; j < FAR; j++) {
    if (i >= -NR && i < NR && j >= -NR && j < NR) continue;      // the playable city
    const cx = (i + 0.5) * PITCH, cz = (j + 0.5) * PITCH;
    if (cz + SLAB > EDGE - 0.5) continue;                      // the harbour is south
    const ring = Math.max(Math.abs(i + 0.5), Math.abs(j + 0.5)) - 0.5;
    const near = ring < DETAIL_RING;
    slab(cx - SLAB, cx + SLAB, cz - SLAB, cz + SLAB);
    let x0 = cx - BLD, x1 = cx + BLD, z0 = cz - BLD, z1 = cz + BLD;
    if (x0 < FILLER_SET && x1 > -FILLER_SET && z0 < FILLER_SET && z1 > -FILLER_SET) {
      if (cx > 0 && x0 < FILLER_SET && Math.abs(cz) < EDGE) x0 = Math.max(x0, FILLER_SET);
      if (cx < 0 && x1 > -FILLER_SET && Math.abs(cz) < EDGE) x1 = Math.min(x1, -FILLER_SET);
      if (cz < 0 && z1 > -FILLER_SET && Math.abs(cx) < EDGE) z1 = Math.min(z1, -FILLER_SET);
    }
    if (x1 - x0 < 6 || z1 - z0 < 6) continue;
    // split into 1-4 lots
    const lots = [{ x0, x1, z0, z1 }];
    const cuts = near ? (rnd() < 0.6 ? 2 : 1) : (rnd() < 0.5 ? 1 : 0);
    for (let k = 0; k < cuts; k++) {
      const l = lots.shift(), alongX = (l.x1 - l.x0) >= (l.z1 - l.z0), t = RR(0.38, 0.62);
      if (alongX) { const m = l.x0 + (l.x1 - l.x0) * t; lots.push({ ...l, x1: m - 0.8 }, { ...l, x0: m + 0.8 }); }
      else { const m = l.z0 + (l.z1 - l.z0) * t; lots.push({ ...l, z1: m - 0.8 }, { ...l, z0: m + 0.8 }); }
    }
    const north = Math.max(0, -cz) / (FAR * PITCH);
    for (const l of lots) {
      const style = near ? pick(STYLES_NEAR) : pick(['glass', 'office', 'brick', 'office']);
      let h = style === 'industrial' ? RR(9, 13) : style === 'glass' || style === 'office' ? RR(28, 70) + north * 90 : RR(12, 30);
      if (!near) h *= 1.15;
      const tint = style === 'stucco' ? pick([0xf0d9b5, 0xe8b99a, 0xc9dbb2, 0xb8d3e0, 0xf2c6c6, 0xf4e3a8]) : pick(TINT[style]);
      building({ ...l, h }, style, tint, { shops: near && h >= 8, street: blockStreetTest(cx, cz, BLD), detail: near, awnings: near && ring < NR + 2 });
      occluders.push({ x0: l.x0, x1: l.x1, z0: l.z0, z1: l.z1, h });
      if (near) roofs.push({ type: 'ac', x: (l.x0 + l.x1) / 2, z: (l.z0 + l.z1) / 2, y: h });
      if (near && (style === 'brick' || style === 'stucco') && h > 14 && rnd() < 0.35) waterTower((l.x0 + l.x1) / 2 + 2, (l.z0 + l.z1) / 2 - 2, h);
    }
  }

  // far skyline, hazy in the fog: north/east/west and across the harbour
  for (let k = 0; k < 170; k++) {
    const a = rnd() * Math.PI * 2, d = 760 + rnd() * 700;
    const x = Math.sin(a) * d, z = -Math.cos(a) * d;
    if (z > EDGE - 60 && z < 760) continue;
    const w = RR(22, 50), dd = RR(22, 50), h = RR(40, 150) * (z < 0 ? 1.3 : 0.8);
    building({ x0: x - w / 2, x1: x + w / 2, z0: z - dd / 2, z1: z + dd / 2, h }, pick(['glass', 'office', 'office', 'brick']), pick(TINT.office), {});
  }
  // the opposite shore
  {
    const s = new Bucket();
    s.box(-1700, 1700, -1, 1.2, 740, 900, col(0x8c8a84));
    scene.add(s.mesh(mats.trim, false));
  }

  // merge everything into a handful of meshes
  for (const [k, b] of Object.entries(B.facade)) if (b.p.length) scene.add(b.mesh(mats.facade[k]));
  for (const k of ['shops', 'roof', 'trim', 'metal', 'concrete', 'grass']) if (B[k].p.length) scene.add(B[k].mesh(mats[k], k !== 'concrete' && k !== 'grass'));

  // awnings (instanced, sloped fabric with a valance)
  if (awnings.length) {
    const ag = mergeGeometries([
      new THREE.BoxGeometry(1, 0.05, 1.5).applyMatrix4(new THREE.Matrix4().makeRotationX(0.38)).translate(0, 0, 0),
      new THREE.BoxGeometry(1, 0.32, 0.04).translate(0, -0.42, 0.7),
    ]);
    const am = new THREE.InstancedMesh(ag, new THREE.MeshStandardMaterial({ roughness: 0.85 }), awnings.length);
    awnings.forEach((a, i) => {
      dummy.position.set(a.x, a.y, a.z); dummy.rotation.set(0, a.ry, 0); dummy.scale.set(a.w, 1, 1); dummy.updateMatrix();
      am.setMatrixAt(i, dummy.matrix); am.setColorAt(i, tc.set(a.color));
    });
    am.castShadow = am.receiveShadow = true;
    scene.add(am);
  }

  // roof gear: AC units, antennas with beacons, billboards
  const acs = roofs.filter((r) => r.type === 'ac');
  const acGeo = mergeGeometries([tinted(boxG(2.4, 1.3, 2.4, 0, 0.65, 0), 0x9a9fa5), tinted(cylG(0.7, 0.7, 0.12, 0, 1.36, 0, 14), 0x55595e)]);
  const ac = new THREE.InstancedMesh(acGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.4 }), acs.length);
  acs.forEach((r, i) => { dummy.position.set(r.x, r.y, r.z); dummy.rotation.set(0, rnd() * 3, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); ac.setMatrixAt(i, dummy.matrix); });
  ac.castShadow = true; scene.add(ac);
  const ant = roofs.filter((r) => r.type === 'antenna');
  const antM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.3, 14, 6), new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 0.7, roughness: 0.4 }), ant.length);
  const beacon = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3b3b, toneMapped: false }), ant.length);
  const mtx = new THREE.Matrix4();
  ant.forEach((r, i) => { mtx.makeTranslation(r.x, r.y + 7, r.z); antM.setMatrixAt(i, mtx); mtx.makeTranslation(r.x, r.y + 14.3, r.z); beacon.setMatrixAt(i, mtx); });
  antM.castShadow = true;
  scene.add(antM, beacon);
  {
    const bbs = roofs.filter((r) => r.type === 'billboard');
    const frameB = new Bucket();
    const adMat = new THREE.MeshStandardMaterial({ map: tex.ads, roughness: 0.6 });
    bbs.forEach((r, k) => {
      const b = r.b, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      const faces = [{ nx: 1, nz: 0 }, { nx: -1, nz: 0 }, { nx: 0, nz: 1 }, { nx: 0, nz: -1 }].map((f) => ({ ...f, cx: f.nx ? (f.nx > 0 ? b.x1 : b.x0) : cx, cz: f.nz ? (f.nz > 0 ? b.z1 : b.z0) : cz }));
      const fc = faces.find((f) => r.street(f)) || faces[0];
      const W = 12, H = 5, y = b.h + 3.2, ry = Math.atan2(fc.nx, fc.nz);
      const px = cx + fc.nx * ((b.x1 - b.x0) / 2 - 3), pz = cz + fc.nz * ((b.z1 - b.z0) / 2 - 3);
      const m = new THREE.Matrix4().makeRotationY(ry).setPosition(px, 0, pz);
      for (const lx of [-W / 3, W / 3]) frameB.geo(cylG(0.15, 0.15, y - b.h + 0.5, lx, b.h + (y - b.h + 0.5) / 2, -0.3, 6), col(0x3a3d42), m);
      frameB.geo(boxG(W + 0.4, H + 0.4, 0.25, 0, y + H / 2, -0.15), col(0x2b2d31), m);
      const cell = k % ADS.length, u0 = (cell % 2) / 2, v0 = 1 - (Math.floor(cell / 2) + 1) / 3;
      const pg = new THREE.PlaneGeometry(W, H); const uv = pg.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.5, v0 + uv.getY(i) / 3);
      pg.translate(0, y + H / 2, 0.01).applyMatrix4(m);
      const ad = new THREE.Mesh(pg, adMat); ad.castShadow = true; scene.add(ad);
    });
    if (frameB.p.length) scene.add(frameB.mesh(mats.metal));
  }

  // ---------------------------------------------------------------- road surface details
  const markMat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const flat = new THREE.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2);
  const mk = (n, mat) => { const m = new THREE.InstancedMesh(flat, mat, Math.max(1, n)); m.receiveShadow = true; m.frustumCulled = false; return m; };
  const rcExt = []; for (let k = -6; k <= 6; k++) rcExt.push(k * PITCH);
  const seg = [];
  for (let k = 0; k < rcExt.length - 1; k++) seg.push([rcExt[k] + ROAD_W / 2 + 0.5, rcExt[k + 1] - ROAD_W / 2 - 0.5]);
  const yellow = [], whites = [], zebra = [], stops = [];
  const Y = 0.02;
  const wet = (x, z) => z > EDGE - 4;   // nothing south of the quay
  const insideWall = (v) => Math.abs(v) < EDGE;
  for (const c of rcExt) for (const [a, b] of seg) {
    for (const axis of ['x', 'z']) {
      // a road crossing the barrier: stop the paint at the wall
      const crossesWall = (insideWall(a) !== insideWall(b)) || (insideWall(c) && (!insideWall(a) || !insideWall(b)));
      if (axis === 'x' && wet(0, c)) continue;
      if (axis === 'z' && wet(0, (a + b) / 2)) continue;
      const sa = crossesWall ? (a < 0 ? Math.min(b, -EDGE - 3) : Math.max(a, EDGE + 3)) : a;
      const sb = crossesWall ? (a < 0 ? Math.min(b, -EDGE - 3) : b) : b;
      const pieces = crossesWall && insideWall(c) ? (a < 0 ? [[a, -EDGE - 3], [-EDGE + 3, b]] : [[a, EDGE - 3], [EDGE + 3, b]]) : [[sa, sb]];
      for (const [pa, pb] of pieces) {
        if (pb - pa < 3) continue;
        if (axis === 'z' && wet(0, pb)) continue;
        for (const o of [-0.22, 0.22]) yellow.push({ axis, c: c + o, a: pa, b: pb, w: 0.16 });
        for (const o of [-3.9, 3.9]) for (let t = pa + 2; t < pb - 3; t += 7) whites.push({ axis, c: c + o, a: t, b: t + 3.4, w: 0.15 });
      }
    }
  }
  for (const cx of rcExt) for (const cz of rcExt) {
    if (cz > EDGE) continue;
    for (const [ox, oz, ax] of [[0, 1, 'x'], [0, -1, 'x'], [1, 0, 'z'], [-1, 0, 'z']]) {
      const edge = ROAD_W / 2 + 2.2;
      if (wet(0, cz + oz * edge)) continue;
      for (let i = -3; i <= 3; i++) {
        if (ax === 'x') zebra.push({ x: cx + i * 2.1, z: cz + oz * edge, w: 1, d: 3.2 });
        else zebra.push({ x: cx + ox * edge, z: cz + i * 2.1, w: 3.2, d: 1 });
      }
      // stop bar on the inbound half
      if (ax === 'x') stops.push({ x: cx - oz * ROAD_W / 4, z: cz + oz * (edge + 2.3), w: ROAD_W / 2 - 0.6, d: 0.45 });
      else stops.push({ x: cx + ox * (edge + 2.3), z: cz + ox * ROAD_W / 4, w: 0.45, d: ROAD_W / 2 - 0.6 });
    }
  }
  const paint = markMat(0xeceae2), yPaint = markMat(0xe8b92a);
  const yM = mk(yellow.length, yPaint), wM = mk(whites.length, paint), zM = mk(zebra.length + stops.length, paint);
  const setSeg = (im, i, s) => {
    const len = s.b - s.a, mid = (s.a + s.b) / 2;
    if (s.axis === 'x') { dummy.position.set(mid, Y, s.c); dummy.scale.set(len, 1, s.w); } else { dummy.position.set(s.c, Y, mid); dummy.scale.set(s.w, 1, len); }
    dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
  };
  yellow.forEach((s, i) => setSeg(yM, i, s)); whites.forEach((s, i) => setSeg(wM, i, s));
  [...zebra, ...stops].forEach((s, i) => { dummy.position.set(s.x, Y, s.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(s.w * 0.9, 1, s.d); dummy.updateMatrix(); zM.setMatrixAt(i, dummy.matrix); });
  yM.count = yellow.length; wM.count = whites.length; zM.count = zebra.length + stops.length;
  scene.add(yM, wM, zM);

  // manholes, tar patches and oil stains so the asphalt isn't one clean sheet
  {
    const holes = [], patches = [], stains = [];
    for (const c of rc) for (let t = -ROAD_MAX; t <= ROAD_MAX; t += 9) {
      const tm = ((t % PITCH) + PITCH) % PITCH;
      if (tm < 13 || tm > PITCH - 13) continue;
      for (const axis of [0, 1]) {
        const lane = pick([-5.6, -2.2, 2.2, 5.6]);
        const p = axis ? [c + lane, t] : [t, c + lane];
        if (wet(p[0], p[1])) continue;
        const r = rnd();
        if (r < 0.08) holes.push(p);
        else if (r < 0.2) patches.push([...p, RR(1.5, 4), RR(1, 3), rnd() * 3]);
        if (rnd() < 0.55) stains.push([axis ? c + lane + RR(-0.4, 0.4) : t, axis ? t : c + lane + RR(-0.4, 0.4), RR(0.8, 1.8)]);
      }
    }
    const hm = new THREE.InstancedMesh(new THREE.CircleGeometry(0.4, 20).rotateX(-Math.PI / 2), markMat(0xffffff), holes.length);
    hm.material.map = tex.manhole; hm.material.roughness = 0.5; hm.material.metalness = 0.4;
    holes.forEach(([x, z], i) => { dummy.position.set(x, 0.015, z); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1.6); dummy.updateMatrix(); hm.setMatrixAt(i, dummy.matrix); });
    hm.receiveShadow = true;
    const pm = new THREE.InstancedMesh(flat, markMat(0x3b3d41), patches.length);
    pm.material.roughness = 0.8;
    patches.forEach(([x, z, w, d, r], i) => { dummy.position.set(x, 0.008, z); dummy.rotation.set(0, r, 0); dummy.scale.set(w, 1, d); dummy.updateMatrix(); pm.setMatrixAt(i, dummy.matrix); });
    pm.receiveShadow = true;
    const stainTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
    const sm = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ map: stainTex, color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }), stains.length);
    stains.forEach(([x, z, s], i) => { dummy.position.set(x, 0.01, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(s, 1, s * 2.2); dummy.updateMatrix(); sm.setMatrixAt(i, dummy.matrix); });
    scene.add(hm, pm, sm);
  }

  // ---------------------------------------------------------------- street furniture
  const furnMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.25 });
  function instanced(geo, items, mat = furnMat) {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y ?? CURB, it.z); dummy.rotation.set(0, it.ry || 0, 0); dummy.scale.setScalar(it.s || 1); dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      if (it.color != null) m.setColorAt(i, tc.set(it.color));
    });
    m.count = items.length;
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    return m;
  }

  // street lamps: pole, arm reaching over the road, head; local +z points at the road
  const lamps = [];
  for (const c of rcExt) {
    for (let t = -MARK_MAX; t <= MARK_MAX; t += 26) {
      const tm = ((t % PITCH) + PITCH) % PITCH;
      if (tm < 13 || tm > PITCH - 13) continue;
      if (Math.abs(Math.abs(t) - EDGE) < 10) continue;
      for (const side of [-1, 1]) {
        const off = ROAD_W / 2 + 0.6;
        if (!wet(t, c + side * off) && c + side * off < EDGE - 2) lamps.push({ x: t, z: c + side * off, ry: side > 0 ? Math.PI : 0 });
        if (!wet(c + side * off, t) && t < EDGE - 2) lamps.push({ x: c + side * off, z: t, ry: -side * Math.PI / 2 });
      }
    }
  }
  const lampGeo = mergeGeometries([
    tinted(cylG(0.2, 0.24, 0.7, 0, 0.35, 0, 8), 0x343a37),
    tinted(cylG(0.07, 0.11, 7.6, 0, 3.8, 0, 8), 0x3d4440),
    tinted(boxG(0.08, 0.08, 2.3, 0, 7.45, 1.1), 0x3d4440),
    tinted(boxG(0.55, 0.16, 0.85, 0, 7.42, 2.3), 0x2c2f33),
    tinted(boxG(0.42, 0.03, 0.66, 0, 7.33, 2.3), 0xf2efe4),
  ]);
  instanced(lampGeo, lamps);

  // traffic signals at every junction of the playable city; lights cycle N-S / E-W
  const signals = [], lightsZ = [], lightsX = [];
  const rotLocal = (x, z, ry, lx, lz) => [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];
  for (const cx of rc) for (const cz of rc) {
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = cx + sx * (ROAD_W / 2 + 1.0), z = cz + sz * (ROAD_W / 2 + 1.0);
      if (Math.abs(x) > EDGE - 2 || Math.abs(z) > EDGE - 2) continue;
      const ry = -sx * Math.PI / 2;           // arm (+z local) reaches across the north-south road
      signals.push({ x, z, ry });
      // head on the arm faces z-traffic, head on the pole faces x-traffic
      const f = -sx * sz;
      for (let k = 0; k < 3; k++) {
        const [ax, az] = rotLocal(x, z, ry, f * 0.2, 4.6);
        lightsZ.push({ x: ax, z: az, y: 5.25 - k * 0.32, k });
        const [bx, bz] = rotLocal(x, z, ry, 0, 0.38);
        lightsX.push({ x: bx, z: bz, y: 3.75 - k * 0.32, k });
      }
    }
  }
  const sigGeo = mergeGeometries([
    tinted(cylG(0.1, 0.13, 6.2, 0, 3.1, 0, 8), 0x2e3236),
    tinted(boxG(0.12, 0.12, 5.2, 0, 5.85, 2.55), 0x2e3236),
    tinted(boxG(0.4, 1.05, 0.34, 0, 4.95, 4.6), 0x2a2a1e),
    tinted(boxG(0.55, 1.2, 0.04, 0, 4.95, 4.6), 0x1a1a1a),
    tinted(boxG(0.36, 1.05, 0.4, 0, 3.45, 0.2), 0x2a2a1e),
    tinted(boxG(0.7, 0.18, 0.04, 0, 2.55, 0.12), 0x1f6f3a),   // street name plate
  ]);
  instanced(sigGeo, signals);
  const lightGeo = new THREE.SphereGeometry(0.12, 10, 8);
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const lzM = instanced(lightGeo, lightsZ.map((l) => ({ ...l, color: 0x111111 })), lightMat);
  const lxM = instanced(lightGeo, lightsX.map((l) => ({ ...l, color: 0x111111 })), lightMat);
  lzM.castShadow = lxM.castShadow = false;
  const LIT = [new THREE.Color(2.4, 0.15, 0.08), new THREE.Color(2.2, 1.2, 0.05), new THREE.Color(0.1, 2.0, 0.6)];
  const OFF = new THREE.Color(0.07, 0.07, 0.07);
  function setLights(m, list, state) {   // state: 0 red, 1 amber, 2 green
    list.forEach((l, i) => m.setColorAt(i, l.k === (2 - state) ? LIT[state] : OFF));
    m.instanceColor.needsUpdate = true;
  }
  let sigPhase = -1;

  // small things on the sidewalks, kept clear of fares, lamps and trees
  const hydrants = [], bins = [], benches = [], papers = [], mailboxes = [], shelters = [], pits = [];
  const taken = [...world.spots.map((s) => [s.x, s.z, 3.5]), ...lamps.map((l) => [l.x, l.z, 1.5]), ...world.trees.map((t) => [t.x, t.z, 1.6])];
  const free = (x, z, r) => !taken.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < tr + r);
  const furnish = (bx, bz, park) => {
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const at = (d, t) => [bx + nx * d + (nx === 0 ? t : 0), bz + nz * d + (nz === 0 ? t : 0)];
      const ry = Math.atan2(nx, nz);
      const tryPut = (list, d, r, extra = {}) => {
        for (let k = 0; k < 6; k++) {
          const t = RR(-19, 19), [x, z] = at(d, t);
          if (Math.abs(x) > EDGE - 3 && Math.abs(x) < EDGE + 8) continue;
          if (Math.abs(z) > EDGE - 3 && Math.abs(z) < EDGE + 8) continue;
          if (!free(x, z, r)) continue;
          taken.push([x, z, r]);
          list.push({ x, z, ry, ...extra });
          return true;
        }
        return false;
      };
      if (rnd() < 0.7) tryPut(hydrants, SLAB - 0.7, 0.6, { color: rnd() < 0.8 ? 0xc22b20 : 0xe0b020 });
      tryPut(bins, SLAB - 0.8, 0.6);
      if (rnd() < 0.4) tryPut(bins, SLAB - 0.8, 0.6);
      if (!park && rnd() < 0.35) tryPut(papers, BLD + 0.6, 1.2, { color: pick([0x2a5aa8, 0xc22b20, 0xe0b020, 0x2f7a4a]) });
      if (rnd() < (park ? 0.9 : 0.3)) tryPut(benches, SLAB - 2.0, 1.3);
      if (!park && rnd() < 0.2) tryPut(mailboxes, SLAB - 0.8, 0.6);
      if (!park && rnd() < 0.1) tryPut(shelters, SLAB - 1.6, 3.0);
    }
  };
  for (const bk of world.blocks) furnish(bk.cx, bk.cz, bk.kind === 'park');
  for (let i = -NR - 2; i < NR + 2; i++) for (let j = -NR - 2; j < NR + 2; j++) {
    if (i >= -NR && i < NR && j >= -NR && j < NR) continue;
    const cz = (j + 0.5) * PITCH; if (cz + SLAB > EDGE) continue;
    furnish((i + 0.5) * PITCH, cz, false);
  }
  for (const t of world.trees) if (t.street) pits.push({ x: t.x, z: t.z, y: CURB + 0.005 });
  instanced(mergeGeometries([
    tinted(cylG(0.15, 0.17, 0.55, 0, 0.3, 0, 10), 0xffffff), tinted(new THREE.SphereGeometry(0.15, 10, 6, 0, 6.3, 0, 1.6).translate(0, 0.58, 0), 0xffffff),
    tinted(cylG(0.06, 0.06, 0.42, 0, 0.42, 0, 6).rotateZ(Math.PI / 2), 0xffffff), tinted(cylG(0.2, 0.2, 0.06, 0, 0.6, 0, 10), 0xffffff),
  ]), hydrants);
  instanced(mergeGeometries([tinted(cylG(0.3, 0.27, 0.95, 0, 0.48, 0, 12), 0x2e4a38), tinted(cylG(0.33, 0.33, 0.08, 0, 0.98, 0, 12), 0x24382b)]), bins);
  instanced(mergeGeometries([
    tinted(boxG(1.8, 0.07, 0.45, 0, 0.46, 0), 0x8a5a36), tinted(boxG(1.8, 0.42, 0.06, 0, 0.78, -0.22), 0x8a5a36),
    tinted(boxG(0.06, 0.46, 0.4, -0.8, 0.23, 0), 0x2b2d30), tinted(boxG(0.06, 0.46, 0.4, 0.8, 0.23, 0), 0x2b2d30),
  ]), benches);
  instanced(mergeGeometries([tinted(boxG(0.5, 0.75, 0.45, 0, 0.62, 0), 0xffffff), tinted(boxG(0.06, 0.25, 0.06, 0, 0.12, 0), 0x2b2d30), tinted(boxG(0.4, 0.3, 0.02, 0, 0.75, 0.235), 0xdedede)]), papers);
  instanced(mergeGeometries([tinted(boxG(0.5, 0.75, 0.5, 0, 0.6, 0), 0x2a4f9a), tinted(cylG(0.25, 0.25, 0.5, 0, 0.98, 0, 12).rotateX(Math.PI / 2), 0x2a4f9a), tinted(boxG(0.1, 0.25, 0.1, 0, 0.12, 0), 0x1b1b1b)]), mailboxes);
  instanced(boxG(1.2, 0.03, 1.2), pits.map((p) => ({ ...p, color: 0x3a2e24 })), new THREE.MeshStandardMaterial({ roughness: 1 }));
  {
    const frame = mergeGeometries([
      tinted(boxG(4.2, 0.12, 1.7, 0, 2.55, 0), 0xd8dadc),
      tinted(cylG(0.05, 0.05, 2.5, -2, 1.25, -0.7, 6), 0x5a5f66), tinted(cylG(0.05, 0.05, 2.5, 2, 1.25, -0.7, 6), 0x5a5f66),
      tinted(cylG(0.05, 0.05, 2.5, -2, 1.25, 0.7, 6), 0x5a5f66), tinted(cylG(0.05, 0.05, 2.5, 2, 1.25, 0.7, 6), 0x5a5f66),
      tinted(boxG(3.0, 0.06, 0.4, 0, 0.45, -0.45), 0x8a5a36),
      tinted(boxG(0.06, 1.9, 1.3, 2.0, 1.4, 0), 0x2a5aa8),
    ]);
    instanced(frame, shelters);
    const glassM = new THREE.MeshPhysicalMaterial({ color: 0xcfe4ee, roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.25, depthWrite: false });
    instanced(boxG(4.0, 1.9, 0.03, 0, 1.4, -0.72), shelters, glassM).castShadow = false;
  }

  // trees: three shapes, lumpy canopies, per-instance tint
  {
    const canopy = (r, x, y, z, seed) => {
      const prng = mulberry32(seed);
      let g = new THREE.IcosahedronGeometry(r, 1);
      g.deleteAttribute('normal'); g.deleteAttribute('uv');
      g = mergeVertices(g);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const k = 0.82 + prng() * 0.36; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.9, p.getZ(i) * k); }
      g.translate(x, y, z);
      g.computeVertexNormals();
      return g;
    };
    const variants = [0, 1, 2].map((v) => {
      const parts = [tinted(cylG(0.16, 0.28, 3.4, 0, 1.7, 0, 7), 0x5a4232), tinted(cylG(0.07, 0.1, 1.4, 0.35, 3.2, 0, 5).rotateZ(-0.5), 0x5a4232)];
      const n = 4 + v;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + v, rr = k === 0 ? 0 : 1.0;
        parts.push(tinted(canopy(1.5 + (k === 0 ? 0.5 : 0) + v * 0.15, Math.cos(a) * rr, 4.2 + (k === 0 ? 0.8 : (k % 2) * 0.6), Math.sin(a) * rr, v * 10 + k).toNonIndexed(), 0xffffff));
      }
      for (const pp of parts) { if (!pp.attributes.normal) pp.computeVertexNormals(); }
      return mergeGeometries(parts.map((pp) => { const q = pp.index ? pp.toNonIndexed() : pp; if (!q.attributes.uv) q.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 2), 2)); return q; }));
    });
    // canopy vertices are white; colour them green per instance, and keep the trunk brown by baking
    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
    const groups = [[], [], []];
    world.trees.forEach((t, i) => groups[i % 3].push(t));
    groups.forEach((list, v) => {
      // bake green into the canopy (white verts) and leave trunk colours, then tint per instance lightly
      const g = variants[v].clone();
      const c = g.attributes.color;
      for (let i = 0; i < c.count; i++) if (c.getX(i) > 0.99) c.setXYZ(i, 0.27, 0.46, 0.2);
      instanced(g, list.map((t) => ({ x: t.x, z: t.z, y: t.street ? CURB : CURB, s: t.s * (t.street ? 0.95 : 1.05), ry: rnd() * 6, color: tc.setHSL(0.22 + rnd() * 0.1, 0.35 + rnd() * 0.2, 0.75 + rnd() * 0.25).getHex() })), leafMat);
    });
    // hedges along park edges
    const hedges = [];
    for (const bk of world.blocks) if (bk.kind === 'park') {
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let t = -20; t <= 20; t += 2.6) {
        const x = bk.cx + nx * (BLD + 0.4) + (nx === 0 ? t : 0), z = bk.cz + nz * (BLD + 0.4) + (nz === 0 ? t : 0);
        if (!free(x, z, 1.2)) continue;
        if (world.ramps.some((r) => Math.abs(x - r.cx) < 12 && Math.abs(z - r.cz) < 12)) continue;
        hedges.push({ x, z, s: 0.8 + rnd() * 0.4, ry: rnd() * 6, color: tc.setHSL(0.27, 0.4, 0.28 + rnd() * 0.08).getHex() });
      }
    }
    instanced(canopy(0.9, 0, 0.45, 0, 77).toNonIndexed(), hedges, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }));
  }

  // ---------------------------------------------------------------- city edge: barriers where roads leave, planters elsewhere, quay in the south
  {
    const jersey = [], planters = [], boards = [];
    const bandAt = (v) => rc.some((c) => Math.abs(v - c) <= ROAD_W / 2 + 0.5);
    const edges = [
      { axis: 'z', fixed: -EDGE - 1, from: -EDGE - 2, to: EDGE + 2 },   // west wall runs along z at x=-EDGE-1
      { axis: 'z', fixed: EDGE + 1, from: -EDGE - 2, to: EDGE + 2 },
      { axis: 'x', fixed: -EDGE - 1, from: -EDGE - 2, to: EDGE + 2 },   // north wall runs along x at z=-EDGE-1
    ];
    for (const e of edges) {
      for (let t = e.from; t < e.to; t += 2) {
        if (e.axis === 'z' && t > EDGE - 2) continue;
        const x = e.axis === 'z' ? e.fixed : t + 1, z = e.axis === 'z' ? t + 1 : e.fixed;
        const ry = e.axis === 'z' ? Math.PI / 2 : 0;
        if (bandAt(t + 1)) jersey.push({ x, z, ry, y: 0 }); else planters.push({ x, z, ry });
      }
      for (const c of rc) {
        const x = e.axis === 'z' ? e.fixed : c, z = e.axis === 'z' ? c : e.fixed;
        if (z > EDGE - 2) continue;
        // face the barricade board into the city
        const inward = e.axis === 'z' ? (e.fixed < 0 ? Math.PI / 2 : -Math.PI / 2) : (e.fixed < 0 ? 0 : Math.PI);
        boards.push({ x, z, ry: inward, y: 0 });
      }
    }
    instanced(mergeGeometries([tinted(boxG(1.98, 0.32, 0.8, 0, 0.16, 0), 0xc9c5bc), tinted(boxG(1.98, 0.8, 0.32, 0, 0.7, 0), 0xc9c5bc), tinted(boxG(1.98, 0.1, 0.33, 0, 0.75, 0), 0xf25a1a)]), jersey);
    instanced(mergeGeometries([tinted(boxG(1.95, 0.75, 1.6, 0, 0.375, 0), 0xb5ada0), tinted(boxG(1.75, 0.5, 1.4, 0, 0.95, 0), 0x3f6b33)]), planters);
    // barricade boards with stripes + ROAD CLOSED sign
    const boardMat = new THREE.MeshStandardMaterial({ map: tex.barricade, roughness: 0.6 });
    const signMat = new THREE.MeshStandardMaterial({ map: tex.roadSign, roughness: 0.6 });
    const legs = mergeGeometries([tinted(boxG(0.08, 1.9, 0.08, -2.8, 0.95, 0), 0xe8e4da), tinted(boxG(0.08, 1.9, 0.08, 2.8, 0.95, 0), 0xe8e4da)]);
    instanced(legs, boards.map((b) => ({ ...b, ...offsetIn(b, 0.9) })));
    const bg = new THREE.PlaneGeometry(6, 0.45); bg.translate(0, 1.55, 0);
    instanced(bg, boards.map((b) => ({ ...b, ...offsetIn(b, 0.95) })), boardMat).castShadow = true;
    const bg2 = new THREE.PlaneGeometry(6, 0.45); bg2.translate(0, 1.0, 0);
    instanced(bg2, boards.map((b) => ({ ...b, ...offsetIn(b, 0.95) })), boardMat);
    const sg = new THREE.PlaneGeometry(1.6, 0.8); sg.translate(0, 2.3, 0);
    instanced(sg, boards.map((b) => ({ ...b, ...offsetIn(b, 0.96) })), signMat);
    function offsetIn(b, d) { return { x: b.x + Math.sin(b.ry) * d, z: b.z + Math.cos(b.ry) * d }; }

    // south quay: stone edge, railing, promenade out to the water
    const q = new Bucket();
    const stone = col(0xb9b2a4);
    for (const [a, b] of [[-L, -6.5], [6.5, L]]) {
      const s = 1 / 6;
      q.quad([a, CURB, EDGE + 8], [b, CURB, EDGE + 8], [b, CURB, EDGE - 0.01], [a, CURB, EDGE - 0.01], [a * s, (EDGE + 8) * s, b * s, EDGE * s], WHITE);
      q.quad([a, -3, EDGE + 8], [b, -3, EDGE + 8], [b, CURB, EDGE + 8], [a, CURB, EDGE + 8], [a * s, 0, b * s, 0.5], stone);
    }
    const qm = q.mesh(mats.concrete, false); scene.add(qm);
    const wallB = new Bucket();
    for (const [a, b] of [[-EDGE - 2, -6], [6, EDGE + 2]]) wallB.box(a, b, 0, 0.6, EDGE, EDGE + 2, stone);
    wallB.box(-7, 7, 0, 0.6, LAND_Z1, LAND_Z1 + 2, stone);
    scene.add(wallB.mesh(mats.trim));
    const rail = new Bucket(), rc2 = col(0x2b2d30);
    for (const [a, b] of [[-EDGE - 2, -6], [6, EDGE + 2], [-L, -EDGE - 2], [EDGE + 2, L]]) {
      const z = a < -EDGE - 1 || b > EDGE + 3 ? EDGE + 7.6 : EDGE + 1;
      const y0 = z > EDGE + 2 ? CURB : 0.6;
      rail.box(a, b, y0 + 0.95, y0 + 1.02, z - 0.04, z + 0.04, rc2);
      rail.box(a, b, y0 + 0.5, y0 + 0.54, z - 0.03, z + 0.03, rc2);
      for (let x = a; x <= b; x += 2.2) rail.box(x - 0.03, x + 0.03, y0, y0 + 1.0, z - 0.03, z + 0.03, rc2);
    }
    scene.add(rail.mesh(mats.metal));
  }

  // ---------------------------------------------------------------- sea
  const seaNormal = canvasTex(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const n = Math.sin(x * 0.18) * Math.cos(y * 0.13) + Math.sin((x + y) * 0.07) + 0.5 * Math.sin(x * 0.41 - y * 0.29);
      const nx = 128 + n * 16, ny = 128 + (Math.cos(x * 0.1 + y * 0.2) + 0.5 * Math.cos(y * 0.37)) * 16;
      const i = (y * w + x) * 4; img.data[i] = nx; img.data[i + 1] = ny; img.data[i + 2] = 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, [90, 40], aniso, false);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 1600), new THREE.MeshPhysicalMaterial({ color: 0x1d5f7a, roughness: 0.12, metalness: 0.0, normalMap: seaNormal, normalScale: new THREE.Vector2(0.35, 0.35), clearcoat: 0.8, clearcoatRoughness: 0.15 }));
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, -0.6, EDGE + 800);
  sea.receiveShadow = true;
  scene.add(sea);

  // ---------------------------------------------------------------- ramps
  const rampTex = canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#e8b422'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b1d22';
    for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w / 2, y + 16); g.lineTo(w, y); g.lineTo(w, y + 8); g.lineTo(w / 2, y + 24); g.lineTo(0, y + 8); g.fill(); }
  }, [0.2, 0.1]);
  for (const r of world.ramps) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.lineTo(r.len, 0); sh.lineTo(r.len, r.h); sh.lineTo(0, 0);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: r.wid, bevelEnabled: false });
    geo.translate(-r.len / 2, 0, -r.wid / 2);
    const mesh = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ color: 0x8c9096, roughness: 0.8 }), new THREE.MeshStandardMaterial({ map: rampTex, roughness: 0.6 })]);
    mesh.castShadow = mesh.receiveShadow = true;
    if (r.axis === 'x') mesh.rotation.y = r.dir > 0 ? 0 : Math.PI;
    else mesh.rotation.y = r.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
    mesh.position.set(r.cx, 0, r.cz);
    scene.add(mesh);
  }

  // ---------------------------------------------------------------- harbour: pier, landing, boats
  const deckTex = canvasTex(256, 256, (g, w, h) => {
    for (let y = 0; y < h; y += 16) { const v = (130 + R() * 40) | 0; g.fillStyle = `rgb(${v},${(v * 0.78) | 0},${(v * 0.55) | 0})`; g.fillRect(0, y, w, 15); g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, y + 15, w, 1); }
    speckle(g, w, h, 4000, 40, 120, 0.1, 0.3);
  }, null, aniso);
  const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.9 });
  const pileMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 });
  const deck = (x0, x1, z0, z1) => {
    const g = new THREE.BoxGeometry(x1 - x0, 0.6, z1 - z0);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (x1 - x0) / 4, uv.getY(i) * (z1 - z0) / 4);
    const m = new THREE.Mesh(g, deckMat);
    m.position.set((x0 + x1) / 2, -0.3, (z0 + z1) / 2); m.receiveShadow = m.castShadow = true; scene.add(m);
    for (let z = z0 + 6; z < z1 - 2; z += 8) for (const x of [x0 + 0.3, x1 - 0.3]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 3.2, 8), pileMat); p.position.set(x, -1.8, z); scene.add(p); }
  };
  for (const p of world.pier) deck(p.x0, p.x1, p.z0, p.z1);
  // jump sign
  const signTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#ffd23a'; g.fillRect(0, 0, w, h); g.fillStyle = '#16181d'; g.font = '900 44px Trebuchet MS, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SEND IT', w / 2, h / 2);
    g.lineWidth = 8; g.strokeStyle = '#16181d'; g.strokeRect(4, 4, w - 8, h - 8);
  });
  for (const x of [-4.5, 4.5]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 5, 8), new THREE.MeshStandardMaterial({ color: 0x555555 })); post.position.set(x, 2.5, 236); scene.add(post); }
  const jumpSign = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.6), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6 }));
  jumpSign.position.set(0, 5.2, 236); jumpSign.rotation.y = Math.PI; jumpSign.castShadow = true; scene.add(jumpSign);
  const jumpSign2 = jumpSign.clone(); jumpSign2.rotation.y = 0; jumpSign2.position.z = 235.9; scene.add(jumpSign2);
  const target = new THREE.Mesh(new THREE.RingGeometry(2, 5, 36), new THREE.MeshBasicMaterial({ color: 0xff3b6b, side: THREE.DoubleSide }));
  target.rotation.x = -Math.PI / 2; target.position.set(0, 0.04, (LAND_Z0 + LAND_Z1) / 2 + 2); scene.add(target);
  const target2 = new THREE.Mesh(new THREE.RingGeometry(0.4, 1.4, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  target2.rotation.x = -Math.PI / 2; target2.position.copy(target.position); scene.add(target2);

  const boats = [];
  const boatMat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.2 });
  const mkBoat = (x, z, c, s = 1) => {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5 * s, 1.4 * s, 14 * s), boatMat(c)); hull.position.y = 0.2; g.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(2.5 * s, 5 * s, 4), boatMat(c)); bow.rotation.x = Math.PI / 2; bow.rotation.z = Math.PI / 4; bow.position.set(0, 0.2, 9 * s); bow.scale.set(1, 1, 0.56); g.add(bow);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.4 * s, 2 * s, 5 * s), boatMat(0xf4f1ea)); cab.position.set(0, 1.9 * s, -1.5 * s); g.add(cab);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6 * s, 6), boatMat(0xdddddd)); mast.position.set(0, 4.6 * s, 0); g.add(mast);
    g.position.set(x, -0.2, z); g.rotation.y = rnd() * 6; g.traverse((o) => { o.castShadow = true; });
    scene.add(g); boats.push({ g, base: g.position.clone(), ph: rnd() * 6 });
  };
  mkBoat(-60, 300, 0x2c6fd1); mkBoat(70, 330, 0xd1493b, 1.2); mkBoat(-120, 360, 0xf2c230, 0.9); mkBoat(140, 290, 0x2fa56a); mkBoat(10, 420, 0xffffff, 3.2);
  mkBoat(-300, 380, 0xffffff, 2.2); mkBoat(320, 460, 0x2c3e66, 1.6);

  return {
    sun,
    occluders,
    update(t, dt, car) {
      sun.target.position.set(car.x, 0, car.z);
      sun.position.set(car.x - 90, 120, car.z - 70);
      seaNormal.offset.set(t * 0.01, t * 0.006);
      for (const b of boats) { b.g.position.y = -0.2 + Math.sin(t * 0.9 + b.ph) * 0.12; b.g.rotation.z = Math.sin(t * 0.7 + b.ph) * 0.02; }
      for (let i = 0; i < clouds.length; i++) { const c = clouds[i]; c.position.x += dt * (3 + (i % 3)); if (c.position.x > 1800) c.position.x = -1800; }
      // signals: 7s green, 2s amber, then the cross street
      const ph = t % 18;
      const p = ph < 7 ? 0 : ph < 9 ? 1 : ph < 16 ? 2 : 3;
      if (p !== sigPhase) {
        sigPhase = p;
        setLights(lzM, lightsZ, p === 0 ? 2 : p === 1 ? 1 : 0);
        setLights(lxM, lightsX, p === 2 ? 2 : p === 3 ? 1 : 0);
      }
    },
  };
}
