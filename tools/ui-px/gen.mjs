// ui-px：像素界面的美术，全部脚本生成（固定种子，同样的输入逐字节一样）。用法：node tools/ui-px/gen.mjs [--sheet <out.png>]
//   css/ui-px-art.css   边框（九宫格）、底纹、宝珠、小件，1 个图片像素 = 1 个界面像素，放大由 CSS 的 var(--p) 决定
//   css/ui-px-font.css  数字 / 拉丁字体（方向 B）：同一套笔画骨架按大写字高 7 / 8 / 10 栅格化，写成 TTF
// 颜色只用 js/pixel.js 的 48 色
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PAL } from './pal.mjs';
import { buildFonts } from './font.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// ---------- 随机（只用于磨损的缺口） ----------
function rng(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- PNG（带调色板的 8 位，够小） ----------
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
function chunk(t, d) { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }
function png(im) {
  const cols = [...new Set(im.d)], ih = Buffer.alloc(13), pl = Buffer.alloc(cols.length * 3), tr = Buffer.alloc(cols.length), raw = Buffer.alloc((im.w + 1) * im.h);
  ih.writeUInt32BE(im.w, 0); ih.writeUInt32BE(im.h, 4); ih[8] = 8; ih[9] = 3;
  cols.forEach((c, i) => { pl[i * 3] = (c >>> 16) & 255; pl[i * 3 + 1] = (c >>> 8) & 255; pl[i * 3 + 2] = c & 255; tr[i] = c === -1 ? 0 : c >= 0x1000000 ? Math.floor(c / 0x1000000) : 255; });
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) raw[y * (im.w + 1) + 1 + x] = cols.indexOf(im.d[y * im.w + x]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('PLTE', pl), chunk('tRNS', tr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const img = (w, h, f) => { const d = new Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = f(x, y); return { w, h, d }; };
const set = (im, x, y, c) => { if (x >= 0 && y >= 0 && x < im.w && y < im.h) im.d[y * im.w + x] = c; };
const get = (im, x, y) => im.d[y * im.w + x];

// ---------- 颜色档：按色板的下标取 ----------
const P = (i) => PAL[i];
const INK = P(0), COAL = P(1), SLATE = P(2), STONE = P(3), STONE2 = P(4), ASH = P(6), BONE = P(9);
const SOIL = P(10), WOOD = P(11), RUST = P(12), BRONZE = P(13), BRASS = P(14), EMBER = P(18), FLAME = P(19), GLOW = P(20), HOT = P(21);
// 稀有度 / 状态的三档：暗、本色、亮
const TINT = {
  n: [RUST, BRONZE, BRASS], r0: [P(5), P(7), P(8)], r1: [P(26), P(27), P(28)], r2: [BRONZE, FLAME, GLOW], r3: [P(16), P(17), EMBER], r4: [P(33), P(34), P(29)],
  red: [P(15), P(22), P(24)], green: [P(30), P(31), P(32)],
};

// 九宫格边框。c：角块边长；cut：切角；rings：从外到里每一圈的 [左上, 右下]；中间 1 像素是可拉伸的边
function frame(name, { c, cut = 1, rings, fill = -1, deco }) {
  const S = 2 * c + 1, R = rng(name);
  const im = img(S, S, (x, y) => {
    const a = Math.min(x + y, S - 1 - x + y, x + S - 1 - y, 2 * (S - 1) - x - y) - cut;
    const d = Math.min(x, y, S - 1 - x, S - 1 - y, a);
    if (d < 0) return -1;
    if (d >= rings.length) return fill;
    const tl = x + y < S - 1 || (x + y === S - 1 && y < x); // 左上来光
    const q = rings[d];
    return Array.isArray(q) ? q[tl ? 0 : 1] : q;
  });
  if (deco) deco(im, S, R);
  return im;
}
const corners = (im, S, f) => { for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) f((x, y, c) => set(im, fx ? S - 1 - x : x, fy ? S - 1 - y : y, c), !fx && !fy, fx, fy); };

// 面板大框：铁底、黄铜条、四角加厚的角片 + 一颗余烬铆钉
const win = frame('win', {
  c: 12, cut: 3,
  rings: [INK, [BRASS, BRONZE], [RUST, WOOD], INK, [SLATE, SLATE]], fill: -1,
  deco(im, S, R) {
    corners(im, S, (put, tl) => {
      const L = 11; // 角片：两臂各 11 长、3 厚，末端斜切
      for (let i = 4; i < L; i++) for (let k = 4; k < 6; k++) { if (i + k > L + 3) continue; put(i, k, k === 4 ? BRONZE : RUST); put(k, i, k === 4 ? BRONZE : RUST); }
      for (let i = 4; i < L - 1; i++) { put(i, 6, INK); put(6, i, INK); }
      put(L - 1, 4, INK); put(4, L - 1, INK); put(L - 1, 5, INK); put(5, L - 1, INK);
      // 铆钉
      for (const [x, y, c] of [[5, 4, INK], [4, 5, INK], [5, 5, EMBER], [6, 5, INK], [5, 6, INK], [4, 4, tl ? GLOW : FLAME]]) put(x, y, c);
      if (R() < 0.8) put(7 + Math.floor(R() * 3), 1, RUST); // 磨损：黄铜条上缺一格
      if (R() < 0.8) put(1, 7 + Math.floor(R() * 3), RUST);
    });
  },
});
// 浮窗 / 卡片：按稀有度换色
const card = (k) => { const t = TINT[k]; return frame('card-' + k, { c: 6, cut: 2, rings: [INK, [t[1], t[0]], INK], fill: COAL, deco(im, S) { corners(im, S, (put, tl) => { put(3, 3, t[tl ? 2 : 1]); put(4, 3, t[0]); put(3, 4, t[0]); }); } }); };
// 按钮：上沿亮、下沿厚 2 格的暗边；按下时上下对调
const button = (fill, lo, hi, edge) => {
  const im = frame('btn' + fill, { c: 4, cut: 1, rings: [INK, edge], fill });
  const S = im.w;
  for (let x = 2; x < S - 2; x++) { set(im, x, 2, hi); set(im, x, S - 3, lo); }
  return im;
};
// 格子（技能格 / 物品格）：透明底，凹进去的边，底色由 CSS 给
const cell = (k) => { const t = TINT[k]; return frame('cell-' + k, { c: 3, cut: 1, rings: [INK, [t[0], t[1]]] }); };
const chip = frame('chip', { c: 3, cut: 1, rings: [INK, [RUST, WOOD]], fill: COAL });
const well = frame('well', { c: 3, cut: 0, rings: [[INK, STONE], COAL], fill: INK });
const bar = frame('bar', { c: 5, cut: 2, rings: [INK, [BRONZE, RUST], INK, [STONE, SLATE]], fill: COAL, deco(im, S) { corners(im, S, (put, tl) => { put(3, 3, tl ? FLAME : EMBER); }); } });
// 键帽：下沿厚
const key = frame('key', { c: 3, cut: 1, rings: [INK, [BRONZE, RUST]], fill: SOIL });
for (let x = 1; x < key.w - 1; x++) set(key, x, key.h - 2, WOOD);
// 羊皮纸卡（区域卡 / 旁白）
const paper = frame('paper', { c: 7, cut: 2, rings: [INK, INK, [HOT, P(8)]], fill: BONE, deco(im, S) { corners(im, S, (put) => { put(4, 4, RUST); put(5, 4, BRASS); put(4, 5, BRASS); }); } });

// 小件
const glyph = (rows, map) => img(rows[0].length, rows.length, (x, y) => (rows[y][x] in map ? map[rows[y][x]] : -1));
const gem = glyph(['..k..', '.khk.', 'khmdk', '.kdk.', '..k..'], { k: INK, h: GLOW, m: EMBER, d: P(17) });
const gemB = glyph(['..k..', '.khk.', 'khmdk', '.kdk.', '..k..'], { k: INK, h: GLOW, m: BRASS, d: BRONZE });
const check = glyph(['......a', '.....ab', 'a...ab.', 'ba.ab..', '.bab...', '..b....'], { a: HOT, b: FLAME });
// 滚动条拇指
const thumb = frame('thumb', { c: 2, cut: 0, rings: [[BRONZE, WOOD]], fill: RUST });

// 面板底纹：64 × 64 可以平铺，稀疏的横向短划（锻打的铁面），只比底色亮一档
const grainR = rng('grain');
const grain = img(64, 64, () => COAL);
for (let k = 0; k < 18; k++) { const x = Math.floor(grainR() * 64), y = Math.floor(grainR() * 64), n = 1 + Math.floor(grainR() * 4); for (let i = 0; i < n; i++) set(grain, (x + i) % 64, y, SLATE); if (grainR() < 0.3) set(grain, (x + n) % 64, (y + 1) % 64, INK); }

const ART = { win, bar, chip, well, key, paper, thumb, grain, gem, gemb: gemB, check };
for (const k of ['n', 'r0', 'r1', 'r2', 'r3', 'r4', 'red', 'green']) { ART['card-' + k] = card(k); ART['cell-' + k] = cell(k); }
Object.assign(ART, { btn: button(WOOD, SOIL, RUST, [BRONZE, RUST]), 'btn-hi': button(RUST, WOOD, BRONZE, [FLAME, EMBER]), 'btn-pri': button(P(16), P(15), P(17), [FLAME, EMBER]), 'btn-prihi': button(P(17), P(16), EMBER, [GLOW, FLAME]), 'btn-red': button(P(22), P(15), P(23), [P(24), P(23)]), 'btn-gh': button(COAL, INK, SLATE, [WOOD, SOIL]), 'seg': button(COAL, INK, SLATE, [WOOD, SOIL]), 'seg-on': button(P(16), P(17), P(15), [FLAME, EMBER]) });
const CELL = { win: 12, bar: 5, chip: 3, well: 3, key: 3, paper: 7, thumb: 2 };
let css = '/* 由 tools/ui-px/gen.mjs 生成，不要手改 */\nhtml.ui-px {\n';
for (const k in ART) css += '  --a-' + k + ': url(data:image/png;base64,' + png(ART[k]).toString('base64') + ');\n';
css += '}\n';
fs.writeFileSync(path.join(root, 'css/ui-px-art.css'), css);
const f = buildFonts();
fs.writeFileSync(path.join(root, 'css/ui-px-font.css'), f.css);
console.log('ui-px-art.css', (css.length / 1024).toFixed(1) + ' KB，', Object.keys(ART).length, '件；ui-px-font.css', (f.css.length / 1024).toFixed(1) + ' KB，', f.info);

// 联络表：--sheet out.png（放大 6 倍，检查用，不进仓库）
const i = process.argv.indexOf('--sheet');
if (i > 0) {
  const K = 6, W = 900, rows = [];
  let x = 8, y = 8, rh = 0;
  for (const k in ART) { const a = ART[k]; if (x + a.w * K + 8 > W) { x = 8; y += rh + 8; rh = 0; } rows.push([a, x, y]); x += a.w * K + 8; rh = Math.max(rh, a.h * K); }
  const H = y + rh + 8, s = img(W, H, () => P(4));
  for (const [a, ax, ay] of rows) for (let yy = 0; yy < a.h * K; yy++) for (let xx = 0; xx < a.w * K; xx++) { const c = get(a, Math.floor(xx / K), Math.floor(yy / K)); if (c !== -1) set(s, ax + xx, ay + yy, c); }
  fs.writeFileSync(process.argv[i + 1], png(s));
}
