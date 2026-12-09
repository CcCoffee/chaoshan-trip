// 组装单文件 HTML：模板 + three.js + 数据 + 照片(base64) + 应用脚本
// 用法: node scripts/build.mjs [输出路径]
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || '../chaoshan-3d-travel-map.html');
const tpl = fs.readFileSync(path.resolve('src/index.template.html'), 'utf8');
const app = fs.readFileSync(path.resolve('src/app.js'), 'utf8');
let three = fs.readFileSync(path.resolve('tmp/three.min.js'), 'utf8');
three = three.replace(/^console\.warn\([^\n]*?\),\s*/, 'void 0,\n');

const hmRaw = JSON.parse(fs.readFileSync(path.resolve('data/heightmap.json'), 'utf8'));
const i16 = new Int16Array(hmRaw.heights);
const b64 = Buffer.from(i16.buffer).toString('base64');
const geo = JSON.parse(fs.readFileSync(path.resolve('data/geo.json'), 'utf8'));
const spotsRaw = JSON.parse(fs.readFileSync(path.resolve('data/spots.json'), 'utf8')).spots;
const foodRaw = fs.existsSync(path.resolve('data/food.json')) ? JSON.parse(fs.readFileSync(path.resolve('data/food.json'), 'utf8')).spots : [];

let photoBytes = 0;
const spots = spotsRaw.map((s) => ({
  id: s.id, name: s.name, city: s.city, tier: s.tier, lat: s.lat, lon: s.lon,
  coordSource: s.coordSource, summary: s.summary, highlights: s.highlights, tips: s.tips,
  bestSeason: s.bestSeason, visitMinutes: s.visitMinutes,
  photos: s.photos.map((p) => {
    const buf = fs.readFileSync(path.resolve(p.localPath));
    photoBytes += buf.length;
    return {
      src: 'data:image/jpeg;base64,' + buf.toString('base64'),
      author: p.author, license: p.license, licenseUrl: p.licenseUrl, commonsPage: p.commonsPage, takenAt: p.takenAt, file: p.file, note: p.note || ''
    };
  })
}));

const food = foodRaw.map((s) => ({
  id: s.id, name: s.name, city: s.city, tier: s.tier, lat: s.lat, lon: s.lon,
  coordSource: s.coordSource, summary: s.summary, dishes: s.dishes, tips: s.tips,
  bestTime: s.bestTime, visitMinutes: s.visitMinutes,
  photos: s.photos.map((p) => {
    const buf = fs.readFileSync(path.resolve(p.localPath));
    photoBytes += buf.length;
    return {
      src: 'data:image/jpeg;base64,' + buf.toString('base64'),
      author: p.author, license: p.license, licenseUrl: p.licenseUrl, commonsPage: p.commonsPage, takenAt: p.takenAt, file: p.file, note: p.note || ''
    };
  })
}));

const data = {
  meta: { builtAt: new Date().toISOString().slice(0, 16).replace('T', ' '), spots: spots.length, food: food.length, photos: spots.reduce((a, s) => a + s.photos.length, 0) + food.reduce((a, s) => a + s.photos.length, 0) },
  hm: { bbox: hmRaw.bbox, w: hmRaw.w, h: hmRaw.h, b64 },
  geo: { rivers: geo.rivers, roads: geo.roads },
  spots,
  food
};
const dataJson = JSON.stringify(data).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\!--');

const html = tpl
  .replace('/*__THREE__*/', () => three)
  .replace('/*__DATA__*/', () => dataJson)
  .replace('/*__APP__*/', () => app);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
const kb = (n) => (n / 1024).toFixed(0) + 'KB';
console.log('输出', OUT);
console.log('大小', kb(Buffer.byteLength(html)), '| three', kb(three.length), '| 数据', kb(Buffer.byteLength(dataJson)), '| 照片', kb(photoBytes), `(${data.meta.photos} 张)`, '| 站点', spots.length, '+ 美食', food.length);
if (/<\/script>/i.test(app) || /<\/script>/i.test(dataJson)) console.log('⚠ 脚本内含 </script>');
