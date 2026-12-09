// 下载 Terrarium 高程瓦片 (z=9) 并重采样为等经纬度网格高度图
// 用法: node scripts/dem.mjs
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const BBOX = { west: 115.3, east: 117.8, south: 22.4, north: 24.6 };
const Z = 9;
const W = 300, H = 264;
const TILE_DIR = path.resolve('tmp/dem');
const OUT = path.resolve('data/heightmap.json');
fs.mkdirSync(TILE_DIR, { recursive: true });

const lon2x = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const lat2y = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z;
};

const x0 = Math.floor(lon2x(BBOX.west, Z)), x1 = Math.floor(lon2x(BBOX.east, Z));
const y0 = Math.floor(lat2y(BBOX.north, Z)), y1 = Math.floor(lat2y(BBOX.south, Z));
console.log('tiles', { x0, x1, y0, y1, count: (x1 - x0 + 1) * (y1 - y0 + 1) });

const tiles = new Map();
for (let y = y0; y <= y1; y++) {
  for (let x = x0; x <= x1; x++) {
    const f = path.join(TILE_DIR, `${Z}_${x}_${y}.png`);
    if (!fs.existsSync(f)) {
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url} -> ${res.status}`);
      fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
    }
    const png = PNG.sync.read(fs.readFileSync(f));
    tiles.set(`${x}_${y}`, png);
  }
}
console.log('tiles ready', tiles.size);

function sampleAt(lon, lat) {
  const px = lon2x(lon, Z) * 256, py = lat2y(lat, Z) * 256;
  const tx = Math.floor(px / 256), ty = Math.floor(py / 256);
  const png = tiles.get(`${tx}_${ty}`);
  if (!png) return 0;
  const ix = Math.min(255, Math.max(0, Math.floor(px - tx * 256)));
  const iy = Math.min(255, Math.max(0, Math.floor(py - ty * 256)));
  const i = (iy * 256 + ix) * 4;
  const h = png.data[i] * 256 + png.data[i + 1] + png.data[i + 2] / 256 - 32768;
  return h;
}

// 双线性重采样（先在经纬度上取 3x3 子采样做平滑，避免锯齿海岸线）
const raw = new Float32Array(W * H);
for (let j = 0; j < H; j++) {
  const lat = BBOX.north - (j / (H - 1)) * (BBOX.north - BBOX.south);
  for (let i = 0; i < W; i++) {
    const lon = BBOX.west + (i / (W - 1)) * (BBOX.east - BBOX.west);
    let s = 0, n = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = Math.min(W - 1, Math.max(0, i + di)), jj = Math.min(H - 1, Math.max(0, j + dj));
      const la = BBOX.north - (jj / (H - 1)) * (BBOX.north - BBOX.south);
      const lo = BBOX.west + (ii / (W - 1)) * (BBOX.east - BBOX.west);
      s += sampleAt(lo, la); n++;
    }
    raw[j * W + i] = s / n;
  }
}

const out = new Array(W * H);
let max = -1e9, min = 1e9, land = 0, neg = 0, zero = 0;
for (let k = 0; k < raw.length; k++) {
  const v = raw[k];
  if (v > max) max = v;
  if (v < min) min = v;
  if (v > 0.5) land++;
  if (v < -0.5) neg++;
  if (Math.abs(v) <= 0.5) zero++;
  out[k] = Math.round(v);
}
console.log({ W, H, min: Math.round(min), max: Math.round(max), landPct: ((land / raw.length) * 100).toFixed(1), negPct: ((neg / raw.length) * 100).toFixed(1), zeroPct: ((zero / raw.length) * 100).toFixed(1) });
fs.writeFileSync(OUT, JSON.stringify({ bbox: BBOX, w: W, h: H, heights: out }));
console.log('written', OUT, (fs.statSync(OUT).size / 1024).toFixed(0) + 'KB');
