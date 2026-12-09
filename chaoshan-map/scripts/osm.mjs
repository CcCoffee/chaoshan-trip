// 从 OpenFreeMap (OSM) 矢量瓦片提取河道、水体面、主干道路
// 用法: node scripts/osm.mjs
import fs from 'node:fs';
import path from 'node:path';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const BBOX = { west: 115.3, east: 117.8, south: 22.4, north: 24.6 };
const Z = 10;
const DIR = path.resolve('tmp/mvt');
fs.mkdirSync(DIR, { recursive: true });
const UA = 'Mozilla/5.0 (Macintosh) ChaoshanMapBot/1.0';

const tj = await (await fetch('https://tiles.openfreemap.org/planet', { headers: { 'User-Agent': UA } })).json();
const TPL = tj.tiles[0];
console.log('tile template', TPL);

const lon2x = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const lat2y = (lat, z) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z;
};
const x0 = Math.floor(lon2x(BBOX.west, Z)), x1 = Math.floor(lon2x(BBOX.east, Z));
const y0 = Math.floor(lat2y(BBOX.north, Z)), y1 = Math.floor(lat2y(BBOX.south, Z));
console.log('tiles', x0, x1, y0, y1, (x1 - x0 + 1) * (y1 - y0 + 1));

const inB = (p) => p[0] >= BBOX.west - 0.02 && p[0] <= BBOX.east + 0.02 && p[1] >= BBOX.south - 0.02 && p[1] <= BBOX.north + 0.02;
const rivers = [], roads = [], water = [];
const seen = new Set();
const pushLine = (arr, props, pts, key) => {
  const seg = pts.filter(inB);
  if (seg.length < 2) return;
  const sig = key + '|' + seg.map((p) => p[0].toFixed(4) + ',' + p[1].toFixed(4)).join(';');
  if (seen.has(sig)) return;
  seen.add(sig);
  arr.push({ ...props, pts: seg });
};

for (let ty = y0; ty <= y1; ty++) {
  for (let tx = x0; tx <= x1; tx++) {
    const f = path.join(DIR, `${Z}_${tx}_${ty}.pbf`);
    if (!fs.existsSync(f)) {
      const url = TPL.replace('{z}', Z).replace('{x}', tx).replace('{y}', ty);
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) { console.log('skip', url, res.status); continue; }
      fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
    }
    const buf = fs.readFileSync(f);
    const tile = new VectorTile(new PbfReader(buf));
    const n = 2 ** Z;
    const toLL = (x, y, ext) => [((tx + x / ext) / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + y / ext)) / n))) * 180) / Math.PI];
    const geomLines = (g, ext) => g.map((line) => line.map((p) => toLL(p.x, p.y, ext)));
    if (tile.layers.waterway) {
      const L = tile.layers.waterway;
      for (let i = 0; i < L.length; i++) {
        const ft = L.feature(i);
        const cls = ft.properties.class;
        if (cls !== 'river' && cls !== 'canal') continue;
        for (const pts of geomLines(ft.loadGeometry(), L.extent)) {
          pushLine(rivers, { name: ft.properties.name || '', class: cls }, pts, 'r' + (ft.properties.name || '') + cls);
        }
      }
    }
    if (tile.layers.transportation) {
      const L = tile.layers.transportation;
      for (let i = 0; i < L.length; i++) {
        const ft = L.feature(i);
        const cls = ft.properties.class;
        if (cls !== 'motorway' && cls !== 'trunk') continue;
        for (const pts of geomLines(ft.loadGeometry(), L.extent)) {
          pushLine(roads, { name: ft.properties.name || '', ref: ft.properties.ref || '', class: cls }, pts, 'd' + cls + (ft.properties.ref || ''));
        }
      }
    }
    if (tile.layers.water) {
      const L = tile.layers.water;
      for (let i = 0; i < L.length; i++) {
        const ft = L.feature(i);
        const cls = ft.properties.class;
        if (cls === 'ocean') continue;
        const g = ft.loadGeometry();
        for (const ring of g) {
          const pts = ring.map((p) => toLL(p.x, p.y, L.extent));
          const inside = pts.filter(inB);
          if (inside.length < 4) continue;
          const sig = 'w' + pts.slice(0, 3).map((p) => p[0].toFixed(4) + ',' + p[1].toFixed(4)).join(';');
          if (seen.has(sig)) continue;
          seen.add(sig);
          water.push({ class: cls, pts: inside });
        }
      }
    }
  }
}
const names = {};
for (const r of rivers) names[r.name || '(无名)'] = (names[r.name || '(无名)'] || 0) + r.pts.length;
console.log('rivers', rivers.length, names);
console.log('roads', roads.length, roads.reduce((a, r) => a + r.pts.length, 0), 'pts;', [...new Set(roads.map((r) => r.ref))].slice(0, 20).join(','));
console.log('water polys', water.length, [...new Set(water.map((w) => w.class))].join(','));
fs.writeFileSync(path.resolve('data/geo.json'), JSON.stringify({ rivers, roads, water }));
console.log('written data/geo.json', (fs.statSync(path.resolve('data/geo.json')).size / 1024).toFixed(0) + 'KB');
