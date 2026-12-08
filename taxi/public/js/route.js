// Shortest drive along the road grid, so the guide arrow and the minimap show the way by road
// instead of a straight line through the buildings. Roads run along x = i*PITCH and z = j*PITCH.
import { PITCH, NR, ROAD_MAX } from './world.js';

const clampR = (v) => Math.max(-ROAD_MAX, Math.min(ROAD_MAX, v));
const clampK = (k) => Math.max(-NR, Math.min(NR, k));

// the nearest point on a road centre line, and the two intersections at the ends of that stretch
function snap(x, z) {
  const kx = clampK(Math.round(x / PITCH)), kz = clampK(Math.round(z / PITCH));
  const dx = Math.abs(x - kx * PITCH), dz = Math.abs(z - kz * PITCH);
  if (dx <= 8 && dz <= 8) return { x: kx * PITCH, z: kz * PITCH, ends: [[kx, kz], [kx, kz]], road: 'n' + kx + ',' + kz };
  if (dz <= dx) {   // on a road running along x, at z = kz*PITCH
    const px = clampR(x);
    const a = clampK(Math.floor(px / PITCH)), b = clampK(Math.ceil(px / PITCH));
    return { x: px, z: kz * PITCH, ends: [[a, kz], [b, kz]], road: 'z' + kz };
  }
  const pz = clampR(z);
  const a = clampK(Math.floor(pz / PITCH)), b = clampK(Math.ceil(pz / PITCH));
  return { x: kx * PITCH, z: pz, ends: [[kx, a], [kx, b]], road: 'x' + kx };
}

const key = (i, j) => (i + NR) * (2 * NR + 1) + (j + NR);
const N = (2 * NR + 1) ** 2;

// points from (ax, az) to (bx, bz) along the roads, both ends snapped onto the road
export function roadRoute(ax, az, bx, bz) {
  const s = snap(ax, az), t = snap(bx, bz);
  const d = (p, i, j) => Math.abs(p.x - i * PITCH) + Math.abs(p.z - j * PITCH);
  // same stretch of road: straight there
  const sameStretch = s.road === t.road && s.ends.every((e, n) => e[0] === t.ends[n][0] && e[1] === t.ends[n][1]);
  let best = sameStretch ? Math.hypot(s.x - t.x, s.z - t.z) : Infinity;

  // Dijkstra over the intersections, starting from both ends of the cab's stretch
  const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  for (const [i, j] of s.ends) { const k = key(i, j); dist[k] = Math.min(dist[k], d(s, i, j)); }
  for (;;) {
    let u = -1;
    for (let k = 0; k < N; k++) if (!done[k] && dist[k] < Infinity && (u < 0 || dist[k] < dist[u])) u = k;
    if (u < 0) break;
    done[u] = 1;
    const i = Math.floor(u / (2 * NR + 1)) - NR, j = (u % (2 * NR + 1)) - NR;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj;
      if (Math.abs(ni) > NR || Math.abs(nj) > NR) continue;
      const v = key(ni, nj);
      if (dist[u] + PITCH < dist[v]) { dist[v] = dist[u] + PITCH; prev[v] = u; }
    }
  }
  let via = -1;
  for (const [i, j] of t.ends) { const k = key(i, j); const L = dist[k] + d(t, i, j); if (L < best) { best = L; via = k; } }

  const pts = [{ x: s.x, z: s.z }];
  if (via >= 0) {
    const chain = [];
    for (let k = via; k >= 0; k = prev[k]) chain.push(k);
    chain.reverse();
    for (const k of chain) pts.push({ x: (Math.floor(k / (2 * NR + 1)) - NR) * PITCH, z: ((k % (2 * NR + 1)) - NR) * PITCH });
  }
  pts.push({ x: t.x, z: t.z });
  // drop repeats (the cab or the target sitting right on an intersection)
  return pts.filter((p, n) => n === 0 || Math.hypot(p.x - pts[n - 1].x, p.z - pts[n - 1].z) > 0.01);
}

// which way to drive now: along the road the route is on, switching to the next road
// `turnAt` metres before the corner, so the arrow says "turn here" in time. Returns a unit {x, z}.
export function routeHeading(pts, turnAt = 24) {
  for (let n = 1; n < pts.length; n++) {
    const a = pts[n - 1], b = pts[n], L = Math.hypot(b.x - a.x, b.z - a.z);
    const last = n === pts.length - 1;
    if (L > turnAt || last) return { x: (b.x - a.x) / L, z: (b.z - a.z) / L };
    // this stretch is short: the corner at its end is close, so show the road after it
    const c = pts[n + 1], M = Math.hypot(c.x - b.x, c.z - b.z);
    return { x: (c.x - b.x) / M, z: (c.z - b.z) / M };
  }
  return { x: 0, z: 1 };
}
