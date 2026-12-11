// 像素风界面的图标图集（ui-px-icons）：node tools/ui-px/icons.mjs [--check]
//   读 js/icons.js 的每个图标（icon-src.mjs 在 node 里把画的过程记成一件一件），按像素画的规矩重画到 16–32 格（icon-ras.mjs），
//   认不出来的换成 icon-redraw.mjs 里单独画的。不开浏览器、没有随机数，同样的输入出同样的图。
//   出两个文件：assets/ui/icons-px.png（一张图，八种格数）、js/assets/ui-icons.js（图标键的顺序、每种格数在图里的位置，js/icons.js 读它）
//   --check：重新算一遍和提交的比（比解开后的像素，不比压缩后的字节——不同版本的 zlib 压出来不一样）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { load } from './icon-src.mjs';
import { raster, PAL } from './icon-ras.mjs';
import { LIFT, REDRAW } from './icon-redraw.mjs';
import { encodeIndexed } from './png.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PNG = path.join(root, 'assets/ui/icons-px.png'), JS = path.join(root, 'js/assets/ui-icons.js');
const COLS = 16, PAIRS = [[32, 16], [28, 20], [26, 22], [24, 18]]; // 两种格数并排一行，图小一点

const L = load(), bad = Object.keys({ ...REDRAW, ...LIFT }).filter((k) => !L.keys.includes(k));
if (bad.length) throw new Error('icon-redraw.mjs 里有不存在的图标键：' + bad.join('、'));
const src = L.keys.map((k) => (REDRAW[k] ? { p: L.draw((g) => REDRAW[k](g, L.P, L.G)), o: REDRAW[k].o || {} } : { p: L.parts(k), o: {} }));
const rows = Math.ceil((L.keys.length + 1) / COLS), W = COLS * 48, H = rows * PAIRS.reduce((a, p) => a + p[0], 0);
const ix = new Uint8Array(W * H), at = {}, num = new Map(PAL.map((c, i) => [c, i + 1]));
let y0 = 0;
for (const [a, b] of PAIRS) {
  for (const [N, x0] of [[a, 0], [b, COLS * a]]) {
    at[N] = [x0, y0];
    src.forEach((s, i) => {
      const o = raster(s.p, N, s.o), c = i + 1, lift = LIFT[L.keys[i]]; // 第 0 格空着：没有像素图的图标落在那里
      let n = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const v = o[y * N + x];
        if (v < 0) continue;
        n++;
        ix[(y0 + Math.floor(c / COLS) * N + y) * W + x0 + (c % COLS) * N + x] = num.get((lift && lift.get(v)) ?? v);
      }
      if (n < 12) throw new Error(L.keys[i] + ' 在 ' + N + ' 格下几乎是空的');
    });
  }
  y0 += rows * a;
}
const sha = crypto.createHash('sha256').update(ix).update(PAL.join()).digest('hex').slice(0, 12);
const js = '// 生成物，别手改：node tools/ui-px/icons.mjs。像素风界面的图标图集 assets/ui/icons-px.png：keys 第 i 个在每种格数的第 i + 1 格（一行 ' + COLS + ' 个，第 0 格空），at：格数 → 左上角\n' +
  'window.CA_UI_ICONS = ' + JSON.stringify({ src: 'assets/ui/icons-px.png?v=' + sha, w: W, h: H, cols: COLS, at, keys: L.keys.join(' ') }) + ';\n';

if (process.argv.includes('--check')) {
  const die = (m) => { console.error('像素图标' + m + '：重跑 node tools/ui-px/icons.mjs'); process.exit(1); };
  if (!fs.existsSync(PNG) || !fs.existsSync(JS)) die('没有生成');
  if (fs.readFileSync(JS, 'utf8') !== js) die('和 js/icons.js / js/data.js 对不上（图标改过，或者加了新图标）');
  const buf = fs.readFileSync(PNG), idat = [];
  let pal = null;
  for (let p = 8; p < buf.length; ) { const n = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + n); if (t === 'IDAT') idat.push(d); else if (t === 'PLTE') pal = d; p += 12 + n; }
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = (y) => raw.subarray(y * (W + 1) + 1, (y + 1) * (W + 1));
  if (raw.length !== (W + 1) * H || PAL.some((c, i) => pal.readUIntBE(i * 3 + 3, 3) !== c)) die('的图尺寸或色板不对');
  for (let y = 0; y < H; y++) if (raw[y * (W + 1)] !== 0 || row(y).compare(ix, y * W, (y + 1) * W) !== 0) die('的图和生成脚本算出来的不一样');
  console.log('像素图标 ' + L.keys.length + ' 个（单独重画 ' + Object.keys(REDRAW).length + ' 个）和生成脚本一致');
} else {
  const png = encodeIndexed(W, H, ix, PAL);
  fs.writeFileSync(PNG, png);
  fs.writeFileSync(JS, js);
  console.log(L.keys.length + ' 个图标（单独重画 ' + Object.keys(REDRAW).length + ' 个），' + W + '×' + H + '，图 ' + png.length + ' 字节，js ' + js.length + ' 字节（gz ' + zlib.gzipSync(js).length + '）');
}
