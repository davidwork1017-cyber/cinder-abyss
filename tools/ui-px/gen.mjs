// ui-px：像素界面的美术，全部脚本生成（固定种子，同样的输入逐字节一样）。用法：node tools/ui-px/gen.mjs [--sheet <out.png>]
//   css/ui-px-art.css   边框（九宫格）、底纹、宝珠、小件，1 个图片像素 = 1 个界面像素，放大由 CSS 的 var(--p) 决定
// 颜色只用 js/pixel.js 的 48 色
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PAL } from './pal.mjs';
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
const INK = P(0), COAL = P(1), SLATE = P(2), STONE = P(3), STONE2 = P(4), ASH = P(6), BONE = P(9), TAN = P(43);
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
  rings: [INK, [BRASS, BRONZE], [RUST, WOOD], INK, [WOOD, WOOD]], fill: -1,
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
const card = (k) => { const t = TINT[k]; return frame('card-' + k, { c: 6, cut: 2, rings: [INK, [t[1], t[0]], INK], fill: SOIL, deco(im, S) { corners(im, S, (put, tl) => { put(3, 3, t[tl ? 2 : 1]); put(4, 3, t[0]); put(3, 4, t[0]); }); } }); };
// 按钮：上沿亮、下沿厚 2 格的暗边；按下时上下对调
const button = (fill, lo, hi, edge) => {
  const im = frame('btn' + fill, { c: 4, cut: 1, rings: [INK, edge], fill });
  const S = im.w;
  for (let x = 2; x < S - 2; x++) { set(im, x, 2, hi); set(im, x, S - 3, lo); }
  return im;
};
// 格子（技能格 / 物品格）：透明底，凹进去的边，底色由 CSS 给
const cell = (k) => { const t = TINT[k]; return frame('cell-' + k, { c: 3, cut: 1, rings: [INK, [t[0], t[1]]] }); };
const chip = frame('chip', { c: 3, cut: 1, rings: [INK, [RUST, WOOD]], fill: SOIL });
const well = frame('well', { c: 3, cut: 0, rings: [[INK, WOOD], INK], fill: INK });
const bar = frame('bar', { c: 5, cut: 2, rings: [INK, [BRONZE, RUST], INK, [RUST, WOOD]], fill: SOIL, deco(im, S) { corners(im, S, (put, tl) => { put(3, 3, tl ? FLAME : EMBER); }); } });
// 键帽：下沿厚
const key = frame('key', { c: 3, cut: 1, rings: [INK, [BRONZE, RUST]], fill: SOIL });
for (let x = 1; x < key.w - 1; x++) set(key, x, key.h - 2, WOOD);
// 羊皮纸卡（区域卡 / 旁白）
const paper = frame('paper', { c: 7, cut: 2, rings: [INK, INK, [TAN, TAN]], fill: HOT, deco(im, S) { corners(im, S, (put) => { put(4, 4, RUST); put(5, 4, BRASS); put(4, 5, BRASS); }); } });

// 小件
const glyph = (rows, map) => img(rows[0].length, rows.length, (x, y) => (rows[y][x] in map ? map[rows[y][x]] : -1));
const gem = glyph(['..k..', '.khk.', 'khmdk', '.kdk.', '..k..'], { k: INK, h: GLOW, m: EMBER, d: P(17) });
const gemB = glyph(['..k..', '.khk.', 'khmdk', '.kdk.', '..k..'], { k: INK, h: GLOW, m: BRASS, d: BRONZE });
const check = glyph(['......a', '.....ab', 'a...ab.', 'ba.ab..', '.bab...', '..b....'], { a: HOT, b: FLAME });
// 滚动条拇指
const thumb = frame('thumb', { c: 2, cut: 0, rings: [[BRONZE, WOOD]], fill: RUST });

// 面板底纹：64 × 64 可以平铺，稀疏的横向短划（锻打的铁面），只比底色亮一档
const grainR = rng('grain');
const grain = img(64, 64, () => SOIL);
for (let k = 0; k < 12; k++) { const x = Math.floor(grainR() * 64), y = Math.floor(grainR() * 64), n = 1 + Math.floor(grainR() * 4); for (let i = 0; i < n; i++) set(grain, (x + i) % 64, y, WOOD); if (grainR() < 0.3) set(grain, (x + n) % 64, (y + 1) % 64, INK); }

// ---------- 抖动的屏幕边缘（受伤红晕、濒死、倒下、标题左边的压暗）：一条边一张小图，沿边平铺。越靠边越密（4×4 有序抖动） ----------
const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], bay = (x, y) => (BAY[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
const A = (c, a) => Math.round(a * 255) * 0x1000000 + c; // 半透明的色板颜色
// n：伸进画面几格；f(t)：离边 t（0 靠边、1 最里）处有多密；cs：从边往里的颜色
function edge(n, f, cs) {
  const at = (d, o) => { const t = (d + 0.5) / n; if (f(t) < bay(d, o)) return -1; return cs[Math.max(0, Math.min(cs.length - 1, Math.floor(t * cs.length + (bay(d + 1, o + 2) - 0.5) * 0.5)))]; };
  return { l: img(n, 4, (x, y) => at(x, y)), r: img(n, 4, (x, y) => at(n - 1 - x, y)), t: img(4, n, (x, y) => at(y, x)), b: img(4, n, (x, y) => at(n - 1 - y, x)) };
}
const hurt = edge(56, (t) => Math.pow(1 - t, 1.5) * 0.8, [A(P(24), 0.62), A(P(23), 0.6), A(P(22), 0.6), A(P(22), 0.5)]);
const dusk = edge(96, (t) => Math.pow(1 - t, 1.1) * 1.05, [A(INK, 0.8), A(INK, 0.66), A(INK, 0.5)]);
const shade = img(400, 4, (x, y) => { const t = x / 400, f = t < 0.3 ? 1.1 : Math.max(0, 1.1 * (1 - (t - 0.3) / 0.7)); return f > bay(x, y) ? A(INK, 0.78) : -1; });

// ---------- 圈和准星 ----------
// 圆环：N 格宽，th 格厚，外面（和里面）包一圈墨边
const ring = (N, th, lit, lo, fill = -1, inner = true) => img(N, N, (x, y) => { const r = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2), R = N / 2; if (r > R) return -1; if (r > R - 1) return INK; if (r > R - 1 - th) return x + y < N - 1 ? lit : lo; if (inner && r > R - 2 - th) return INK; return fill; });
function outline(im) { const o = img(im.w, im.h, (x, y) => get(im, x, y)); for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) if (get(im, x, y) === -1) for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (x + i >= 0 && y + j >= 0 && x + i < im.w && y + j < im.h && get(im, x + i, y + j) !== -1) set(o, x, y, INK); return o; }
// 准星：25 × 25，中心一格。平时：圆圈 + 四根刻度；指着敌人：收紧的圈 + 斜的四角；指着掉落：菱形 + 短刻度
function reticle(col, kind) {
  const im = img(25, 25, () => -1), c = 12, dot = (x, y) => set(im, c + x, c + y, col);
  dot(0, 0);
  for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) {
    const r = Math.hypot(x, y), m = Math.abs(x) + Math.abs(y);
    if (kind === 'loot' ? m === 5 : Math.abs(r - (kind === 'enemy' ? 4.2 : 6)) < 0.5) dot(x, y);
    if (kind === '' && ((x === 0 && Math.abs(y) >= 8 && Math.abs(y) <= 10) || (y === 0 && Math.abs(x) >= 8 && Math.abs(x) <= 10))) dot(x, y);
    if (kind === 'loot' && ((x === 0 && Math.abs(y) >= 8 && Math.abs(y) <= 9) || (y === 0 && Math.abs(x) >= 8 && Math.abs(x) <= 9))) dot(x, y);
    if (kind === 'enemy' && Math.abs(x) === Math.abs(y) && Math.abs(x) >= 5 && Math.abs(x) <= 7) dot(x, y);
  }
  return outline(im);
}

// ---------- 标题徽记：断开的铜环、渊口、一簇余烬，四帧火苗（横着排，CSS 用 steps(4) 放） ----------
function poly(cmds) { // 三次贝塞尔一串：[x0, y0, [c1x, c1y, c2x, c2y, x, y], …] → 折线
  const out = [[cmds[0], cmds[1]]];
  for (const b of cmds.slice(2)) { const [x0, y0] = out[out.length - 1]; for (let i = 1; i <= 12; i++) { const t = i / 12, a = 1 - t; out.push([a * a * a * x0 + 3 * a * a * t * b[0] + 3 * a * t * t * b[2] + t * t * t * b[4], a * a * a * y0 + 3 * a * a * t * b[1] + 3 * a * t * t * b[3] + t * t * t * b[5]]); } }
  return out;
}
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const FL = poly([60, 96, [45, 87, 41, 70, 51, 55], [52, 64, 56, 67, 59, 62], [58, 49, 64, 39, 63, 24], [77, 38, 83, 59, 75, 78], [71, 88, 66, 93, 60, 96]]);
const FI = poly([60, 92, [53, 86, 52, 77, 57, 70], [58, 75, 61, 76, 62, 72], [63, 67, 66, 64, 66, 58], [71, 66, 72, 77, 68, 85], [66, 89, 63, 91, 60, 92]]);
const EM = 60;
const emblem = (() => {
  const im = img(EM * 4, EM, () => -1), R = rng('emblem');
  for (let f = 0; f < 4; f++) {
    const sway = [0, 1.6, 0.4, -1.4][f], puff = [0, 1.5, 3, 1][f];
    const put = (x, y, c) => { if (x >= 0 && x < EM) set(im, f * EM + x, y, c); };
    for (let y = 0; y < EM; y++) for (let x = 0; x < EM; x++) {
      const X = x * 2 + 1, Y = y * 2 + 1, dx = X - 60, dy = Y - 60, r = Math.hypot(dx, dy), gap = dy > 0 && Math.abs(dx) < 16;
      if (r > 55) continue;
      if (!gap && r > 45.6) { put(x, y, r > 53 || r < 47.6 ? INK : dx + dy < -40 ? GLOW : dx + dy < 20 ? BRASS : BRONZE); continue; }
      if (Math.abs(r - 41) < 1 && Math.floor(Math.atan2(dy, dx) * 14) % 2 === 0) { put(x, y, RUST); continue; }
    }
    // 三枚铆钉、渊口
    for (const [X, Y] of [[60, 10], [14, 60], [106, 60]]) for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const m = Math.abs(i) + Math.abs(j); if (m <= 3) put((X >> 1) + i, (Y >> 1) + j, m === 3 ? INK : m === 0 ? HOT : i + j < 0 ? GLOW : BRASS); }
    for (let x = 17; x < 43; x++) { const y = 49 - Math.round(Math.sin(((x - 17) / 26) * Math.PI) * 1.4); put(x, y, EMBER); put(x, y + 1, P(16)); if (x > 19 && x < 41) put(x, y + 2, INK); }
    // 火苗：越高摆得越多
    for (let y = 0; y < EM; y++) for (let x = 0; x < EM; x++) {
      const Y = y * 2 + 1, k = Math.max(0, (96 - Y) / 72), X = x * 2 + 1 - sway * k * k * 3, Y2 = 96 - (96 - Y) * (1 + puff * 0.012 * (1 - 0.3 * k));
      if (!inside(FL, X, Y2)) continue;
      if (inside(FI, X, Y2)) { put(x, y, Y2 > 80 ? HOT : GLOW); continue; }
      put(x, y, Y2 < 44 ? GLOW : Y2 < 64 + (bay(x, y) - 0.5) * 14 ? FLAME : Y2 < 84 + (bay(x, y) - 0.5) * 10 ? EMBER : P(17));
    }
    // 火星
    for (let k = 0; k < 3; k++) { const q = (f / 4 + k / 3) % 1; put(22 + k * 10 + Math.round(R() * 2), 34 - Math.round(q * 22), q < 0.6 ? GLOW : EMBER); }
  }
  return im;
})();

const ART = { win, bar, chip, well, key, paper, thumb, grain, gem, gemb: gemB, check };
for (const k of ['n', 'r0', 'r1', 'r2', 'r3', 'r4', 'red', 'green']) { ART['card-' + k] = card(k); ART['cell-' + k] = cell(k); }
Object.assign(ART, { btn: button(WOOD, SOIL, RUST, [BRONZE, RUST]), 'btn-hi': button(RUST, WOOD, BRONZE, [FLAME, EMBER]), 'btn-pri': button(P(16), P(15), P(17), [FLAME, EMBER]), 'btn-prihi': button(P(17), P(16), EMBER, [GLOW, FLAME]), 'btn-red': button(P(22), P(15), P(23), [P(24), P(23)]), 'btn-gh': button(COAL, INK, SLATE, [WOOD, SOIL]), 'seg': button(COAL, INK, SLATE, [WOOD, SOIL]), 'seg-on': button(P(16), P(17), P(15), [FLAME, EMBER]) });
for (const [k, e] of [['hurt', hurt], ['dusk', dusk]]) for (const d in e) ART[k + '-' + d] = e[d];
// 行（商人货架、图鉴、职业）：一格墨边 + 一格亮暗边，里面平的
const row = (lit, lo, fill) => img(9, 9, (x, y) => { const e = Math.min(x, y, 8 - x, 8 - y), cor = (x === 0 || x === 8) && (y === 0 || y === 8); return cor ? -1 : e === 0 ? INK : e === 1 ? (x === 1 || y === 1 ? lit : lo) : fill; });
Object.assign(ART, { row: row(RUST, WOOD, SOIL), 'row-on': row(GLOW, EMBER, SOIL), 'row-rl': row(P(34), P(30), SOIL), 'row-red': row(P(23), P(15), SOIL) });
Object.assign(ART, { shade, 'ring-n': ring(14, 1, BRASS, BRONZE, SOIL), stick: ring(54, 1, P(9), P(7), A(INK, 0.3)), knob: ring(26, 2, GLOW, BRASS, P(13)), ret: reticle(HOT, ''), 'ret-en': reticle(P(24), 'enemy'), 'ret-loot': reticle(GLOW, 'loot'), emblem });
let css = '/* 由 tools/ui-px/gen.mjs 生成，不要手改 */\nhtml.ui-px {\n';
for (const k in ART) css += '  --a-' + k + ': url(data:image/png;base64,' + png(ART[k]).toString('base64') + ');\n';
css += '}\n';
// --check：产物是不是和脚本对得上；js/uipx.js 里抄的那份色板（像素画面关着时 pixel.js 不加载）和 js/pixel.js 一样
if (process.argv.includes('--check')) {
  const u = fs.readFileSync(path.join(root, 'js/uipx.js'), 'utf8'), a = u.indexOf('const PAL = ['), pal = u.slice(a, u.indexOf(']', a)).match(/0x[0-9a-f]{6}/gi).map((h) => parseInt(h, 16));
  if (pal.join() !== PAL.join()) { console.error('js/uipx.js 的 PAL 和 js/pixel.js 的色板不一样：照 js/pixel.js 改过来'); process.exit(1); }
  if (fs.readFileSync(path.join(root, 'css/ui-px-art.css'), 'utf8') !== css) { console.error('css/ui-px-art.css 和 tools/ui-px/gen.mjs 对不上：重跑 node tools/ui-px/gen.mjs，把产物一起提交'); process.exit(1); }
  console.log('ok');
  process.exit(0);
}
fs.writeFileSync(path.join(root, 'css/ui-px-art.css'), css);
console.log('ui-px-art.css', (css.length / 1024).toFixed(1) + ' KB，', Object.keys(ART).length, '件');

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
