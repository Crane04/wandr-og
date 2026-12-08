// Rendering-free city layout: roads, buildings, colliders, ramps, ground height, fare spots.
// Everything is deterministic from a seed so the headless test and the browser agree.

export const PITCH = 70;          // distance between road centre lines
export const ROAD_W = 16;         // road width (4 lanes + curbs)
export const NR = 3;              // roads run at index -NR..NR
export const ROAD_MAX = NR * PITCH; // 210, outermost road centre
export const EDGE = ROAD_MAX + 16;  // 226, outer barrier
export const SIDEWALK = 3.5;
export const LANE_OFFS = [2.2, 5.6];
export const CURB = 0.15;         // sidewalks sit this high above the asphalt
export const PIER_Z0 = EDGE, PIER_Z1 = 262, LAND_Z0 = 277, LAND_Z1 = 304;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const roadCoords = () => { const a = []; for (let i = -NR; i <= NR; i++) a.push(i * PITCH); return a; };

const PALETTES = {
  tower: [0xb9c6d6, 0x9db0c6, 0xd6d0c4, 0x8fa3b8, 0xc9b9a6, 0xa6b8b0],
  mid: [0xd9b99b, 0xcfa58a, 0xe3cdae, 0xb7c4a8, 0xd8a89a, 0xc6b7d1, 0xe2d2a0],
  low: [0xf0d9b5, 0xe8b99a, 0xc9dbb2, 0xb8d3e0, 0xf2c6c6, 0xf4e3a8],
  warehouse: [0x8a97a3, 0xa1a8ad, 0x7f8f8a, 0xb0a79a],
};

export function buildWorld(seed = 7) {
  const rnd = mulberry32(seed);
  const R = (a, b) => a + (b - a) * rnd();
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  const boxes = [];   // solid rectangles {x0,x1,z0,z1,h,color,kind}
  const circles = []; // {x,z,r,kind}
  const ramps = [];   // {cx,cz,axis,dir,len,wid,h}
  const trees = [];   // {x,z,s}
  const blocks = [];  // {cx,cz,kind}
  const hw = (PITCH - ROAD_W) / 2 - SIDEWALK; // buildable half size (23.5)

  const parks = [[-175, 35], [175, -105]];

  function split(r, depth, maxDepth, minS) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    if (depth >= maxDepth || (w < minS * 2 && d < minS * 2) || rnd() < 0.2 * depth) return [r];
    const alongX = w >= d;
    const len = alongX ? w : d;
    if (len < minS * 2) return [r];
    const t = R(0.38, 0.62);
    const a = { ...r }, b = { ...r };
    if (alongX) { const m = r.x0 + w * t; a.x1 = m; b.x0 = m; } else { const m = r.z0 + d * t; a.z1 = m; b.z0 = m; }
    return [...split(a, depth + 1, maxDepth, minS), ...split(b, depth + 1, maxDepth, minS)];
  }

  for (let bi = -NR; bi < NR; bi++) {
    for (let bj = -NR; bj < NR; bj++) {
      const cx = (bj + 0.5) * PITCH, cz = (bi + 0.5) * PITCH;
      const score = Math.abs(cx) + Math.abs(cz);
      let kind = score <= 140 ? 'tower' : score <= 210 ? 'mid' : 'low';
      if (cz === 175) kind = 'warehouse';
      if (parks.some(([px, pz]) => px === cx && pz === cz)) kind = 'park';
      blocks.push({ cx, cz, kind });
      const rect = { x0: cx - hw, x1: cx + hw, z0: cz - hw, z1: cz + hw };

      if (kind === 'park') {
        // stunt park: three kickers and trees around them
        const rs = [
          { cx: cx - 12, cz: cz, axis: 'x', dir: 1, len: 13, wid: 9, h: 2.8 },
          { cx: cx + 12, cz: cz, axis: 'x', dir: -1, len: 13, wid: 9, h: 2.8 },
          { cx: cx, cz: cz - 14, axis: 'z', dir: 1, len: 11, wid: 8, h: 2.2 },
        ];
        ramps.push(...rs);
        for (let tx = -20; tx <= 20; tx += 8) for (let tz = -20; tz <= 20; tz += 8) {
          const x = cx + tx + R(-1.5, 1.5), z = cz + tz + R(-1.5, 1.5);
          const near = rs.some((r) => {
            const hl = (r.axis === 'x' ? r.len : r.wid) / 2 + 5, hh = (r.axis === 'x' ? r.wid : r.len) / 2 + 5;
            return Math.abs(x - r.cx) < hl && Math.abs(z - r.cz) < hh;
          });
          if (near) continue;
          const s = R(0.9, 1.5);
          trees.push({ x, z, s });
          circles.push({ x, z, r: 0.9 * s, kind: 'tree' });
        }
        continue;
      }

      const maxDepth = kind === 'tower' ? 1 : kind === 'warehouse' ? 1 : 2;
      const lots = split(rect, 0, maxDepth, kind === 'low' ? 13 : 18);
      for (const l of lots) {
        let h;
        if (kind === 'tower') h = R(34, 82);
        else if (kind === 'mid') h = R(14, 30);
        else if (kind === 'low') h = R(6, 12);
        else h = R(8, 12);
        boxes.push({ x0: l.x0 + 0.8, x1: l.x1 - 0.8, z0: l.z0 + 0.8, z1: l.z1 - 0.8, h, color: pick(PALETTES[kind]), kind });
      }
    }
  }


  // outer barriers (west, east, north) and the quay railing in the south with a gap for the pier
  const T = 2;
  boxes.push({ x0: -EDGE - T, x1: -EDGE, z0: -EDGE - T, z1: EDGE + T, h: 1.1, color: 0xb8b2a6, kind: 'wall' });
  boxes.push({ x0: EDGE, x1: EDGE + T, z0: -EDGE - T, z1: EDGE + T, h: 1.1, color: 0xb8b2a6, kind: 'wall' });
  boxes.push({ x0: -EDGE - T, x1: EDGE + T, z0: -EDGE - T, z1: -EDGE, h: 1.1, color: 0xb8b2a6, kind: 'wall' });
  boxes.push({ x0: -EDGE - T, x1: -6, z0: EDGE, z1: EDGE + T, h: 1.1, color: 0xb8b2a6, kind: 'wall' });
  boxes.push({ x0: 6, x1: EDGE + T, z0: EDGE, z1: EDGE + T, h: 1.1, color: 0xb8b2a6, kind: 'wall' });
  // landing platform back wall
  boxes.push({ x0: -7, x1: 7, z0: LAND_Z1, z1: LAND_Z1 + T, h: 1.1, color: 0xb8b2a6, kind: 'wall' });

  // pier jump ramp near the end of the pier
  ramps.push({ cx: 0, cz: 254, axis: 'z', dir: 1, len: 16, wid: 9, h: 3.6, pier: true });

  const pier = [
    { x0: -5.5, x1: 5.5, z0: PIER_Z0, z1: PIER_Z1 },
    { x0: -7, x1: 7, z0: LAND_Z0, z1: LAND_Z1 },
  ];

  // ---------- passenger spots on the sidewalks ----------
  const rc = roadCoords();
  const spots = [];
  const off = ROAD_W / 2 + 1.5;
  for (const c of rc) {
    for (let k = 0; k < rc.length - 1; k++) {
      const a = rc[k] + 14, b = rc[k + 1] - 14;
      for (const side of [-1, 1]) {
        const t = R(a + 4, b - 4);
        spots.push({ x: t, z: c + side * off, nx: 0, nz: -side });        // along an x-road
        const t2 = R(a + 4, b - 4);
        spots.push({ x: c + side * off, z: t2, nx: -side, nz: 0 });       // along a z-road
      }
    }
  }
  // lamp posts (visual only)
  const lamps = [];
  for (const c of rc) {
    for (let t = -ROAD_MAX; t <= ROAD_MAX; t += 24) {
      for (const side of [-1, 1]) {
        if (Math.abs(t % PITCH) < 12 || Math.abs(Math.abs(t % PITCH) - PITCH) < 12) continue;
        lamps.push({ x: t, z: c + side * (ROAD_W / 2 + 0.4) });
        lamps.push({ x: c + side * (ROAD_W / 2 + 0.4), z: t });
      }
    }
  }

  // street trees in tree pits along the curb of the mid and low-rise blocks (solid, like park trees).
  // Separate generator so adding them never reshuffles the buildings or spots above.
  const trnd = mulberry32(seed * 31 + 5);
  const curbD = PITCH / 2 - ROAD_W / 2 - 1.1;
  for (const bk of blocks) {
    if (bk.kind !== 'mid' && bk.kind !== 'low') continue;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let t = -17; t <= 17; t += 8.5) {
        if (trnd() < 0.3) continue;
        const tt = t + (trnd() - 0.5) * 2;
        const x = bk.cx + nx * curbD + (nx === 0 ? tt : 0);
        const z = bk.cz + nz * curbD + (nz === 0 ? tt : 0);
        if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 5)) continue;
        if (lamps.some((l) => Math.hypot(l.x - x, l.z - z) < 3)) continue;
        const s = 0.8 + trnd() * 0.35;
        trees.push({ x, z, s, street: true });
        circles.push({ x, z, r: 0.45, kind: 'tree' });
      }
    }
  }

  return { boxes, circles, ramps, trees, blocks, spots, lamps, pier, parks, seed };
}

// ---------- ground queries ----------
function rampH(r, x, z) {
  const along = r.axis === 'x' ? x - r.cx : z - r.cz;
  const across = r.axis === 'x' ? z - r.cz : x - r.cx;
  if (Math.abs(across) > r.wid / 2) return null;
  if (along < -r.len / 2 || along > r.len / 2) return null;
  const t = (along * r.dir + r.len / 2) / r.len;
  return t * r.h;
}

// True on asphalt: any road strip, plus the ramp down from the south road onto the pier.
export function onRoad(x, z) {
  const hr = ROAD_W / 2;
  const near = (v) => { const k = Math.round(v / PITCH); return Math.abs(k) <= NR && Math.abs(v - k * PITCH) <= hr; };
  // roads run right up to the barrier at the city edge
  if (Math.abs(z) <= EDGE && near(x)) return true;
  if (Math.abs(x) <= EDGE && near(z)) return true;
  if (Math.abs(x) <= 6 && z >= ROAD_MAX) return true; // pier approach
  return false;
}

// Returns ground height at (x,z) or null if there is open water.
export function groundAt(world, x, z) {
  for (const r of world.ramps) {
    const h = rampH(r, x, z);
    if (h != null) return r.pier ? h : Math.max(h, CURB);
  }
  if (z > EDGE) {
    for (const p of world.pier) if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) return 0;
    return null;
  }
  return onRoad(x, z) ? 0 : CURB;
}

export function rampSlopeAt(world, x, z) {
  for (const r of world.ramps) {
    if (rampH(r, x, z) != null) return r.h / r.len;
  }
  return 0;
}

export function nearestRoadPoint(x, z) {
  // snap to the nearest point on a road lane centre
  const rc = roadCoords();
  let best = null, bd = 1e9;
  for (const c of rc) {
    const p1 = { x: Math.max(-ROAD_MAX, Math.min(ROAD_MAX, x)), z: c };
    const p2 = { x: c, z: Math.max(-ROAD_MAX, Math.min(ROAD_MAX, z)) };
    for (const p of [p1, p2]) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
  }
  return best;
}
