// 精简 geo.json：Douglas-Peucker 简化 + 扁平化数组，并输出调试图
// 用法: node scripts/geo-pack.mjs
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const src = JSON.parse(fs.readFileSync(path.resolve('data/geo.json'), 'utf8'));
const hm = JSON.parse(fs.readFileSync(path.resolve('data/heightmap.json'), 'utf8'));
const { bbox, w: W, h: H, heights } = hm;

function dp(pts, eps) {
  if (pts.length < 3) return pts;
  let dmax = 0, k = 0;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const dx = bx - ax, dy = by - ay;
    const t = dx === 0 && dy === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (d > dmax) { dmax = d; k = i; }
  }
  if (dmax > eps) return dp(pts.slice(0, k + 1), eps).slice(0, -1).concat(dp(pts.slice(k), eps));
  return [pts[0], pts[pts.length - 1]];
}
const len = (pts) => pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
const flat = (pts) => pts.flatMap((p) => [+p[0].toFixed(4), +p[1].toFixed(4)]);

const KEEP_RIVER = new Set(['韩江', '榕江', '练江', '梅江', '汀江', '韩江东溪', '韩江西溪', '韩江北溪', '枫江', '练江水', '龙江', '黄冈河', '凤江']);
const rivers = [];
for (const r of src.rivers) {
  const L = len(r.pts);
  const named = KEEP_RIVER.has(r.name) || /韩江|榕江|练江/.test(r.name);
  if (!named && L < 0.12) continue;
  const s = dp(r.pts, 0.0025);
  if (s.length < 2) continue;
  rivers.push({ n: r.name, c: r.class, p: flat(s) });
}
const roads = [];
for (const r of src.roads) {
  const s = dp(r.pts, 0.003);
  if (s.length < 2) continue;
  roads.push({ c: r.class, p: flat(s) });
}
const water = [];
for (const w of src.water) {
  if (w.class !== 'river') continue;
  const s = dp(w.pts, 0.003);
  if (s.length < 4) continue;
  water.push({ p: flat(s) });
}

const out = { rivers, roads, water };
fs.writeFileSync(path.resolve('data/geo.json'), JSON.stringify(out));
console.log('rivers', rivers.length, 'pts', rivers.reduce((a, r) => a + r.p.length / 2, 0));
const rn = {};
for (const r of rivers) rn[r.n || '(无名)'] = (rn[r.n || '(无名)'] || 0) + 1;
console.log(rn);
console.log('roads', roads.length, 'pts', roads.reduce((a, r) => a + r.p.length / 2, 0), roads.filter((r) => r.c === 'motorway').length, 'motorway');
console.log('water rings', water.length, 'pts', water.reduce((a, r) => a + r.p.length / 2, 0));
console.log('size', (fs.statSync(path.resolve('data/geo.json')).size / 1024).toFixed(0) + 'KB');

// 调试图
const S = 4, png = new PNG({ width: W * S, height: H * S });
const px = (lon) => ((lon - bbox.west) / (bbox.east - bbox.west)) * (W - 1) * S;
const py = (lat) => ((bbox.north - lat) / (bbox.north - bbox.south)) * (H - 1) * S;
const put = (x, y, c) => {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= W * S || y >= H * S) return;
  const o = (y * W * S + x) * 4;
  png.data[o] = c[0]; png.data[o + 1] = c[1]; png.data[o + 2] = c[2]; png.data[o + 3] = 255;
};
for (let y = 0; y < H * S; y++) for (let x = 0; x < W * S; x++) {
  const h = heights[((y / S) | 0) * W + ((x / S) | 0)];
  const v = h <= 0 ? [18, 44, 80] : [70 + Math.min(120, h / 8), 78 + Math.min(110, h / 8), 70 + Math.min(90, h / 10)];
  put(x, y, v);
}
const draw = (p, c, w = 1) => {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x0 = px(p[i]), y0 = py(p[i + 1]), x1 = px(p[i + 2]), y1 = py(p[i + 3]);
    const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) || 1;
    for (let k = 0; k <= n; k++) for (let d = 0; d < w; d++) put(x0 + ((x1 - x0) * k) / n + d, y0 + ((y1 - y0) * k) / n, c);
  }
};
for (const r of roads) draw(r.p, r.c === 'motorway' ? [255, 170, 60] : [190, 150, 90], 1);
for (const w of water) draw(w.p, [90, 200, 255], 2);
for (const r of rivers) draw(r.p, [70, 160, 255], r.n ? 2 : 1);
fs.writeFileSync(path.resolve('tmp/geo-debug.png'), PNG.sync.write(png));
console.log('debug written');
