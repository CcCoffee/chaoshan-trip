// 从高程数据做填洼 + D8 汇流累积，提取主要河道（韩江/榕江/练江等）
// 用法: node scripts/rivers.mjs
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const hm = JSON.parse(fs.readFileSync(path.resolve('data/heightmap.json'), 'utf8'));
const { bbox, w: W, h: H, heights } = hm;
const N = W * H;
const idx = (x, y) => y * W + x;
const isSea = (i) => heights[i] <= 0;

// ---------- 优先洪泛填洼（以海为出口） ----------
const filled = new Float32Array(N).fill(NaN);
const heap = []; // [elev, idx]
const push = (e, i) => {
  heap.push([e, i]);
  let k = heap.length - 1;
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (heap[p][0] <= heap[k][0]) break;
    [heap[p], heap[k]] = [heap[k], heap[p]];
    k = p;
  }
};
const pop = () => {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let k = 0;
    for (;;) {
      const l = 2 * k + 1, r = l + 1;
      let m = k;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
      if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
      if (m === k) break;
      [heap[m], heap[k]] = [heap[k], heap[m]];
      k = m;
    }
  }
  return top;
};
for (let i = 0; i < N; i++) if (isSea(i)) { filled[i] = heights[i]; push(heights[i], i); }
const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1];
while (heap.length) {
  const [e, i] = pop();
  if (e > filled[i]) continue;
  const x = i % W, y = (i / W) | 0;
  for (let d = 0; d < 8; d++) {
    const nx = x + DX[d], ny = y + DY[d];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const n = idx(nx, ny);
    if (!Number.isNaN(filled[n])) continue;
    filled[n] = Math.max(heights[n], e + 0.01);
    push(filled[n], n);
  }
}

// ---------- D8 流向 + 汇流累积 ----------
const down = new Int32Array(N).fill(-1);
for (let i = 0; i < N; i++) {
  if (isSea(i)) continue;
  const x = i % W, y = (i / W) | 0;
  let best = -1, bestS = 0;
  for (let d = 0; d < 8; d++) {
    const nx = x + DX[d], ny = y + DY[d];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const n = idx(nx, ny);
    const dist = d % 2 === 0 ? 1 : 1.4142;
    const s = (filled[i] - filled[n]) / dist;
    if (s > bestS) { bestS = s; best = n; }
  }
  down[i] = best;
}
const order = [...Array(N).keys()].filter((i) => !isSea(i)).sort((a, b) => filled[b] - filled[a]);
const acc = new Float32Array(N).fill(1);
for (const i of order) { const d = down[i]; if (d >= 0) acc[d] += acc[i]; }

// ---------- 提取河道折线 ----------
const THRESH = Number(process.env.THRESH || 400);
const isRiver = (i) => !isSea(i) && acc[i] >= THRESH;
const upCount = new Uint8Array(N);
for (let i = 0; i < N; i++) if (isRiver(i) && down[i] >= 0 && isRiver(down[i])) upCount[down[i]]++;

const lines = [];
const used = new Set();
for (let i = 0; i < N; i++) {
  if (!isRiver(i) || upCount[i] > 0 || used.has(i)) continue;
  const cells = [];
  let c = i;
  while (c >= 0 && isRiver(c) && !used.has(c)) { cells.push(c); used.add(c); c = down[c]; }
  if (cells.length < 6) continue;
  lines.push(cells);
}
// 合并过长主干：把支流汇入后的下游段保留即可（每条线独立追踪到海）
const toLonLat = (i) => {
  const x = i % W, y = (i / W) | 0;
  return [+(bbox.west + (x / (W - 1)) * (bbox.east - bbox.west)).toFixed(4),
    +(bbox.north - (y / (H - 1)) * (bbox.north - bbox.south)).toFixed(4)];
};
// Douglas-Peucker 简化
function dp(pts, eps) {
  if (pts.length < 3) return pts;
  let dmax = 0, idxMax = 0;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  for (let k = 1; k < pts.length - 1; k++) {
    const [px, py] = pts[k];
    const dx = bx - ax, dy = by - ay;
    const t = dx === 0 && dy === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
    const qx = ax + t * dx, qy = ay + t * dy;
    const d = Math.hypot(px - qx, py - qy);
    if (d > dmax) { dmax = d; idxMax = k; }
  }
  if (dmax > eps) {
    const a = dp(pts.slice(0, idxMax + 1), eps), b = dp(pts.slice(idxMax), eps);
    return a.slice(0, -1).concat(b);
  }
  return [pts[0], pts[pts.length - 1]];
}
const rivers = lines.map((cells) => {
  const pts = cells.map(toLonLat);
  const simp = dp(pts, 0.012);
  return { cells: cells.length, area: Math.round(acc[cells[0]]), pts: simp, raw: pts };
}).sort((a, b) => b.area - a.area);

console.log('rivers', rivers.length, rivers.slice(0, 12).map((r) => `${r.area}km2/${r.cells}格/终点${r.pts[r.pts.length - 1]}`).join('  '));
fs.writeFileSync(path.resolve('data/rivers-raw.json'), JSON.stringify(rivers.map((r) => ({ area: r.area, cells: r.cells, pts: r.pts }))));

// ---------- 调试图 ----------
const S = 4, png = new PNG({ width: W * S, height: H * S });
for (let y = 0; y < H * S; y++) for (let x = 0; x < W * S; x++) {
  const i = idx((x / S) | 0, (y / S) | 0);
  const h = heights[i];
  let r, g, b;
  if (h <= 0) { r = 20; g = 50; b = 90; }
  else { const v = Math.min(255, 90 + h / 6); r = v; g = v; b = v - 20; }
  if (isRiver(i)) { r = 255; g = 60; b = 60; }
  const o = (y * W * S + x) * 4;
  png.data[o] = r; png.data[o + 1] = g; png.data[o + 2] = b; png.data[o + 3] = 255;
}
// 标注终点序号
rivers.slice(0, 12).forEach((rv, k) => {
  const [lon, lat] = rv.pts[rv.pts.length - 1];
  const cx = Math.round(((lon - bbox.west) / (bbox.east - bbox.west)) * (W - 1) * S);
  const cy = Math.round(((bbox.north - lat) / (bbox.north - bbox.south)) * (H - 1) * S);
  for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5 && Math.abs(dx) !== 5 && Math.abs(dy) !== 5) continue;
    const X = cx + dx, Y = cy + dy;
    if (X < 0 || Y < 0 || X >= W * S || Y >= H * S) continue;
    const o = (Y * W * S + X) * 4;
    png.data[o] = 255; png.data[o + 1] = 230; png.data[o + 2] = 0;
  }
});
fs.writeFileSync(path.resolve('tmp/rivers-debug.png'), PNG.sync.write(png));
console.log('debug png written');
