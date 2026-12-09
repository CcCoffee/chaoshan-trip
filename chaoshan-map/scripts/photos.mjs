// 压缩照片：统一到最大边 960px 的 JPEG（q≈4），去掉元数据
// 用法: node scripts/photos.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const spots = [];
for (const f of ['spots.json', 'food.json']) {
  const fp = path.resolve('data', f);
  if (fs.existsSync(fp)) spots.push(...JSON.parse(fs.readFileSync(fp, 'utf8')).spots);
}
fs.mkdirSync(path.resolve('tmp/photos'), { recursive: true });
let total = 0, n = 0;
for (const s of spots) {
  s.photos.forEach((p, k) => {
    const src = path.resolve(p.rawPath);
    const dst = path.resolve(p.localPath);
    if (!fs.existsSync(src)) { console.log('缺少原图', src); return; }
    let vf = "scale='if(gt(iw,ih),min(960,iw),-2)':'if(gt(iw,ih),-2,min(720,ih))'";
    if (p.crop) {
      const [x, y, w, h] = p.crop;
      vf = `crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},` + vf;
    }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', vf, '-q:v', '4', '-map_metadata', '-1', '-frames:v', '1', dst]);
    const kb = fs.statSync(dst).size / 1024;
    total += kb; n++;
    console.log(s.id, k + 1, kb.toFixed(0) + 'KB');
  });
}
console.log('照片', n, '张，合计', (total / 1024).toFixed(2) + 'MB');
