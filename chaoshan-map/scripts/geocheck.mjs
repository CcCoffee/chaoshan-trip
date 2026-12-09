// 用 OpenStreetMap 矢量瓦片里的地名点，交叉核对每个景点的落点是否在预期城镇附近
// 用法: node scripts/geocheck.mjs
import fs from 'node:fs';
import path from 'node:path';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const Z = 10, n = 2 ** Z;
const spots = JSON.parse(fs.readFileSync(path.resolve('data/spots.json'), 'utf8')).spots;
const places = [];
const lon2x = (lon) => ((lon + 180) / 360) * n;
const lat2y = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n; };
for (const f of fs.readdirSync('tmp/mvt')) {
  const [, tx, ty] = f.replace('.pbf', '').split('_').map(Number);
  const tile = new VectorTile(new PbfReader(fs.readFileSync(path.join('tmp/mvt', f))));
  if (!tile.layers.place) continue;
  const L = tile.layers.place;
  for (let i = 0; i < L.length; i++) {
    const ft = L.feature(i), g = ft.loadGeometry();
    if (!g.length) continue;
    const p = g[0][0];
    const lon = ((tx + p.x / L.extent) / n) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + p.y / L.extent)) / n))) * 180) / Math.PI;
    places.push({ name: ft.properties['name:zh'] || ft.properties.name || '', cls: ft.properties.class, lon, lat });
  }
}
console.log('OSM 地名点', places.length);
const EXPECT = {
  'chaozhou-guangjiqiao': ['潮州'], 'chaozhou-paifangjie': ['潮州'], 'chaozhou-kaiyuansi': ['潮州'], 'chaozhou-guangjimen': ['潮州'],
  'chaozhou-hanwengongci': ['潮州'], 'chaozhou-jiluehuang': ['潮州'], 'chaozhou-longhuzhai': ['龙湖'], 'chaozhou-fenghuangshan': ['凤凰'],
  'raoping-daoyunlou': ['三饶', '饶平'], 'chenghai-zhanglin': ['樟林', '东里', '莲下', '澄海'], 'shantou-xiaogongyuan': ['汕头'],
  'shantou-mayudao': ['妈屿', '珠池', '汕头'], 'shantou-queshi': ['礐石', '汕头'], 'shantou-donghaian': ['东海岸', '新津', '汕头', '龙湖'],
  'chaoyang-lianhuafeng': ['海门', '潮阳'], 'shantou-nanaodq': ['南澳', '后宅', '云澳'], 'shantou-zongbingfu': ['深澳', '南澳'],
  'shantou-qingao': ['青澳', '后宅', '南澳'], 'shantou-sanchongya': ['云澳', '南澳'], 'jieyang-xuegong': ['揭阳'], 'jieyang-jinxianmen': ['揭阳'],
  'jieyang-shuangfengsi': ['揭阳'], 'jiexi-huangmanzhai': ['京溪园', '揭西'], 'puning-deanli': ['洪阳', '普宁']
};
let bad = 0;
for (const s of spots) {
  const near = places.map((p) => ({ ...p, d: Math.hypot((p.lon - s.lon) * 102, (p.lat - s.lat) * 111) })).sort((a, b) => a.d - b.d).slice(0, 4);
  const want = EXPECT[s.id] || [];
  const hit = near.find((p) => want.some((w) => p.name.includes(w)));
  const ok = !!hit && hit.d < 12;
  if (!ok) bad++;
  console.log((ok ? '✔' : '✘'), s.id.padEnd(24), s.lat.toFixed(4), s.lon.toFixed(4), '| 最近:', near.slice(0, 3).map((p) => `${p.name}(${p.cls},${p.d.toFixed(1)}km)`).join(' '), hit ? `| 命中「${hit.name}」${hit.d.toFixed(1)}km` : '| 未命中预期地名');
}
console.log(bad ? `\n${bad} 个景点未在预期地名 12km 内` : '\n全部景点落点与预期城镇一致');
