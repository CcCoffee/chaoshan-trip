// 合并三市景点数据 → data/spots.json（按导览顺序排序、校验坐标与照片）
// 用法: node scripts/spots.mjs
import fs from 'node:fs';
import path from 'node:path';

const ORDER = [
  // 潮州古城环线
  'chaozhou-guangjiqiao', 'chaozhou-paifangjie', 'chaozhou-kaiyuansi', 'chaozhou-guangjimen',
  'chaozhou-hanwengongci', 'chaozhou-jiluehuang', 'chaozhou-longhuzhai', 'chaozhou-fenghuangshan', 'raoping-daoyunlou',
  // 汕头：澄海 → 市区 → 湾内 → 潮阳 → 南澳
  'chenghai-zhanglin', 'shantou-xiaogongyuan', 'shantou-mayudao', 'shantou-queshi', 'shantou-donghaian',
  'shantou-bolanzhongxin', 'chaoyang-lianhuafeng', 'shantou-nanaodq', 'shantou-zongbingfu', 'shantou-qingao', 'shantou-sanchongya',
  // 揭阳
  'jieyang-xuegong', 'jieyang-jinxianmen', 'jieyang-shuangfengsi', 'jiexi-huangmanzhai', 'puning-deanli'
];

const hm = JSON.parse(fs.readFileSync(path.resolve('data/heightmap.json'), 'utf8'));
const { bbox, w: W, h: H, heights } = hm;
const elev = (lon, lat) => {
  const x = Math.round(((lon - bbox.west) / (bbox.east - bbox.west)) * (W - 1));
  const y = Math.round(((bbox.north - lat) / (bbox.north - bbox.south)) * (H - 1));
  return heights[y * W + x];
};

// 人工复核后的照片备注与裁剪（裁掉外加白边/水印框）
const PHOTO_NOTE = {
  'shantou-mayudao': '历史照片（约 1870 年代），非今日实景',
  'shantou-zongbingfu': '2002 年旧照，景区此后有修缮',
  'chenghai-zhanglin': '画面主体为「樟林古港」石碑'
};
const PHOTO_CROP = {
  'shantou-queshi': [0.064, 0.046, 0.874, 0.86]
};

const all = new Map();
for (const f of ['spots-chaozhou.json', 'spots-shantou.json', 'spots-jieyang.json']) {
  const p = path.resolve('data', f);
  if (!fs.existsSync(p)) { console.log('缺少', f); continue; }
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const s of j.spots) all.set(s.id, { ...s, city: s.city || j.city });
}

function pack(id, s, isFood) {
  const photos = (s.photos || []).filter((p) => p.verified !== false && p.file);
  if (!photos.length) return { err: s.noPhotoReason || '无合格照片' };
  if (!(s.lat > bbox.south && s.lat < bbox.north && s.lon > bbox.west && s.lon < bbox.east)) return { err: '坐标越界' };
  const h = elev(s.lon, s.lat);
  const base = {
    id: s.id, name: s.name, city: s.city, tier: s.tier, lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5),
    coordSource: s.coordSource || '', summary: s.summary || '', tips: s.tips || [],
    visitMinutes: s.visitMinutes || 0, factSources: s.factSources || [], elev: h,
    photos: photos.map((p, k) => ({
      file: p.file, commonsPage: p.commonsPage || '', author: p.author || '', license: p.license || '', licenseUrl: p.licenseUrl || '',
      takenAt: (p.takenAt || '').slice(0, 10), desc: p.desc || '', seen: p.seen || '',
      note: isFood ? (p.photoNote || '菜品照片，非店铺实景') : (PHOTO_NOTE[id] || ''),
      crop: PHOTO_CROP[id] || null,
      rawPath: `assets/raw/${id}${k === 0 ? '' : '-' + (k + 1)}.jpg`,
      localPath: `tmp/photos/${id}${k === 0 ? '' : '-' + (k + 1)}.jpg`
    }))
  };
  if (isFood) { base.dishes = s.dishes || []; base.bestTime = s.bestTime || ''; base.coordEvidence = s.coordEvidence || ''; }
  else { base.highlights = s.highlights || []; base.bestSeason = s.bestSeason || ''; }
  return { spot: base };
}

const out = [], dropped = [];
for (const id of ORDER) {
  const s = all.get(id);
  if (!s) { dropped.push([id, '未检索到数据']); continue; }
  const r = pack(id, s, false);
  if (r.err) { dropped.push([id, r.err]); continue; }
  out.push(r.spot);
}
fs.writeFileSync(path.resolve('data/spots.json'), JSON.stringify({ spots: out }, null, 1));
console.log('景点收录', out.length, '站');
for (const [i, s] of out.entries()) {
  const flag = s.elev <= 0 ? '  ⚠ 落点在海面' : '';
  console.log(String(i + 1).padStart(2), s.id.padEnd(24), s.name.padEnd(14), 'T' + s.tier, s.city, `${s.lat},${s.lon}`, `h=${s.elev}m`, `照片${s.photos.length}`, flag);
}
if (dropped.length) { console.log('未收录：'); for (const d of dropped) console.log(' -', d[0], d[1]); }

// ---------- 美食路线 ----------
const foodFile = path.resolve('data/spots-food.json');
const foodOut = [], foodDropped = [];
if (fs.existsSync(foodFile)) {
  const fj = JSON.parse(fs.readFileSync(foodFile, 'utf8'));
  for (const s of fj.spots) {
    const r = pack(s.id, s, true);
    if (r.err) { foodDropped.push([s.id, r.err]); continue; }
    foodOut.push(r.spot);
  }
  fs.writeFileSync(path.resolve('data/food.json'), JSON.stringify({ spots: foodOut }, null, 1));
  console.log('\n美食收录', foodOut.length, '站');
  for (const [i, s] of foodOut.entries()) {
    console.log(String(i + 1).padStart(2), s.id.padEnd(24), s.name.padEnd(16), 'T' + s.tier, s.city, `${s.lat},${s.lon}`, `h=${s.elev}m`, `照片${s.photos.length}`, s.photos[0].note.slice(0, 26) + '…');
  }
  if (foodDropped.length) { console.log('美食未收录：'); for (const d of foodDropped) console.log(' -', d[0], d[1]); }
} else {
  console.log('\n（缺少 data/spots-food.json，本次不产出美食路线）');
}
