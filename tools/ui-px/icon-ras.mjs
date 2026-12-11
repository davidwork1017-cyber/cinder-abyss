// ui-px 图标：把 tools/ui-px/icon-src.mjs 录下来的「件」按像素画的规矩画到 N × N 的格子上（不是把大图缩小）：
//   实心件 = 左上亮 / 本色 / 右下暗三档平色；细线至少 1 格、去掉拐角的重格；发光件 = 亮芯 + 1 格本色的边（不要模糊的光晕）；
//   盖在别的件上的实心件，边外 1 格压暗（件和件分得开）；最后整个图标外面补 1 格墨边。画不下的细节（折算后不到四分之一格）直接不画。
// 没有随机数、没有时间：同样的输入逐字节同样的输出。
import { PAL as PAL48 } from './pal.mjs';
export const INK = 0x07060a;
// 48 色之外只给图标加的几色：48 色里没有品红、冷白、浅紫、浅绿、电黄，技能的颜色会认错（黑洞变成敌对的红、闪电变成草绿）
export const EXTRA = [0xeaf4ff, 0xf25cc0, 0xa8287c, 0x5a1648, 0xd6c8ff, 0xc4f0a8, 0xf4e060, 0xa89028, 0x8af0d8];
export const PAL = [...PAL48, ...EXTRA];

// ---------- 颜色 ----------
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
function oklab(r, g, b) {
  r = lin(r); g = lin(g); b = lin(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const LAB = PAL.map((c) => oklab(c >> 16, (c >> 8) & 255, c & 255)), memo = new Map();
// 最近的色板色：色相比明暗重要（1.6 倍），不然浅紫会变成灰、品红会变成红
export function snap(c) {
  const key = (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2]);
  if (memo.has(key)) return memo.get(key);
  const p = oklab(c[0], c[1], c[2]);
  let bd = 1e9, b = 0;
  LAB.forEach((q, i) => { const d = (p[0] - q[0]) ** 2 + 2.6 * ((p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2); if (d < bd) { bd = d; b = PAL[i]; } });
  memo.set(key, b);
  return b;
}
export function col(s) {
  if (Array.isArray(s)) return s;
  if (s[0] === '#') { const h = s.length === 4 ? s.slice(1).replace(/./g, '$&$&') : s.slice(1), n = parseInt(h, 16); return [n >> 16, (n >> 8) & 255, n & 255, 1]; }
  const a = s.slice(s.indexOf('(') + 1).split(',').map(parseFloat);
  return [a[0], a[1], a[2], a[3] === undefined ? 1 : a[3]];
}
const mix = (a, b, t) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t);
const lite = (c, t) => mix(c, [255, 255, 255], t), dark = (c, t) => mix(c, [0, 0, 0], t);
const lum = (c) => (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255;
// 近黑的件提到看得见的亮度：不然和墨边混成一团（影羽弓的弓臂、焚骨祭司的袍子）
const lift = (c) => { const l = lum(c); return l >= 0.24 ? c : lite(c, (0.24 - l) / (1 - l)); };

// ---------- 形状 → 格子 ----------
const S = 5; // 一格取 5 × 5 个样点
class Ras {
  constructor(N, s, cx, cy) { Object.assign(this, { N, s, cx, cy, buf: new Array(N * N).fill(null), id: new Int16Array(N * N) }); this.o = Math.floor((N - 1) / 2) + 0.5; this.n = 0; }
  X(p) { return [(p[0] - this.cx) * this.s + this.o, (p[1] - this.cy) * this.s + this.o]; }
  // 填充：每格的覆盖率（0–1）
  cover(sub, evenodd) {
    const N = this.N, M = N * S, hit = new Float32Array(N * N), P = sub.filter((q) => q.pts.length > 2).map((q) => q.pts.map((p) => this.X(p)));
    for (let j = 0; j < M; j++) {
      const y = (j + 0.5) / S, xs = [];
      for (const q of P) for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; if ((a[1] <= y) !== (b[1] <= y)) xs.push([a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), a[1] < b[1] ? 1 : -1]); }
      xs.sort((a, b) => a[0] - b[0]);
      let w = 0;
      for (let i = 0; i + 1 < xs.length; i++) {
        w += evenodd ? 1 : xs[i][1];
        if (evenodd ? !(w & 1) : !w) continue;
        for (let k = Math.max(0, Math.ceil(xs[i][0] * S - 0.5)); k < M && (k + 0.5) / S < xs[i + 1][0]; k++) hit[((j / S) | 0) * N + ((k / S) | 0)] += 1 / (S * S);
      }
    }
    return hit;
  }
  area(sub) { const h = this.cover(sub); let a = 0; for (const v of h) a += v; return a; }
  // 线：宽度折算到不足 1.5 格时走「像素完美」的 1 格线（去掉拐角多出来的格），更宽的按距离填
  walk(sub, dash) {
    const N = this.N, cells = new Set();
    for (const q of sub) {
      const pts = q.pts.map((p) => this.X(p));
      if (q.closed) pts.push(pts[0]);
      let path = [], d = 0, di = 0, on = true;
      const flush = () => { for (let i = 1; i < path.length - 1; i++) { const a = path[i - 1], b = path[i], c = path[i + 1]; if ((a[0] === b[0] || a[1] === b[1]) && (c[0] === b[0] || c[1] === b[1]) && a[0] !== c[0] && a[1] !== c[1]) { path.splice(i, 1); } } for (const [x, y] of path) if (x >= 0 && y >= 0 && x < N && y < N) cells.add(y * N + x); path = []; };
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L * 8));
        for (let k = i ? 1 : 0; k <= (i ? n : 0); k++) {
          if (dash) { d += L / n; while (d > Math.max(1.2, dash[di % dash.length] * this.s)) { d -= Math.max(1.2, dash[di % dash.length] * this.s); di++; on = !on; if (!on) flush(); } if (!on) continue; }
          const x = Math.floor(a[0] + ((b[0] - a[0]) * k) / n), y = Math.floor(a[1] + ((b[1] - a[1]) * k) / n), l = path[path.length - 1];
          if (!l || l[0] !== x || l[1] !== y) path.push([x, y]);
        }
      }
      flush();
    }
    return cells;
  }
  stroke(sub, w, dash) {
    const N = this.N, W = w * this.s;
    if (W < 1.5 || dash) return this.walk(sub, dash);
    const out = new Set(), segs = [];
    for (const q of sub) { const p = q.pts.map((v) => this.X(v)); if (q.closed) p.push(p[0]); for (let i = 0; i + 1 < p.length; i++) segs.push([p[i], p[i + 1]]); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let n = 0; for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]]) { const px = x + ox, py = y + oy; for (const [a, b] of segs) { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy) <= W / 2) { n++; break; } } } if (n >= 3) out.add(y * N + x); }
    return out;
  }
  // 覆盖过半的格；整件都不到半格（小圆点之类）就留覆盖最多的那一格
  cells(sub, evenodd, th = 0.5, keep = 0.14) {
    const h = this.cover(sub, evenodd), out = new Set();
    let bi = -1, bv = keep;
    h.forEach((v, i) => { if (v >= th) out.add(i); if (v > bv + 1e-6) { bv = v; bi = i; } });
    if (!out.size && bi >= 0) out.add(bi);
    return out;
  }
  put(i, c, a = 1) { const o = this.buf[i]; this.buf[i] = a >= 1 || !o ? (a < 0.5 && !o ? o : [c[0], c[1], c[2]]) : mix(o, c, a); this.id[i] = this.n; }
  ring(cells, diag) { const N = this.N, out = new Set(); for (const i of cells) { const x = i % N, y = (i / N) | 0; for (const [dx, dy] of diag ? [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const X = x + dx, Y = y + dy, j = Y * N + X; if (X >= 0 && Y >= 0 && X < N && Y < N && !cells.has(j)) out.add(j); } } return out; }
  // 压在别的件上面时，边外一格压暗
  sep(cells, k = 0.5) { for (const i of this.ring(cells)) if (this.buf[i] && this.id[i] !== this.n) this.buf[i] = dark(this.buf[i], k); }
  // 实心件的三档明暗：按格在件里的位置（左上 → 右下）
  shade(cells, c, hi, lo) {
    const N = this.N;
    let x0 = N, x1 = 0, y0 = N, y1 = 0;
    for (const i of cells) { const x = i % N, y = (i / N) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, D = w * 0.8 + h, H = lite(c, hi), K = dark(c, lo);
    for (const i of cells) {
      const x = i % N, y = (i / N) | 0, t = ((x - x0 + 0.5) * 0.8 + (y - y0 + 0.5)) / D;
      // 左上的边一律亮一档、右下的边暗一档：件小的时候也看得出厚度
      const up = !cells.has(i - N) || !(x && cells.has(i - 1)), dn = !cells.has(i + N) || !(x < N - 1 && cells.has(i + 1));
      let v = t < 0.34 ? 1 : t > 0.68 ? -1 : 0;
      if (cells.size < 6) v = 0; else if (w > 3 && h > 3) { if (up && !dn && v < 1) v++; if (dn && !up && v > -1) v--; }
      this.put(i, v > 0 ? H : v < 0 ? K : c);
    }
  }
  plus(p, r, c) {
    const N = this.N, q = this.X(p), L = Math.max(0, Math.min(N < 28 ? 2 : 3, Math.round(r * this.s * 0.8)));
    const cl = (v) => Math.max(L + 1, Math.min(N - 2 - L, Math.floor(v))), x = cl(q[0]), y = cl(q[1]); // 星芒整个留在画面里
    const at = (X, Y, v) => { if (X >= 0 && Y >= 0 && X < N && Y < N) this.put(Y * N + X, v); };
    for (let k = L; k > 0; k--) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) at(x + dx * k, y + dy * k, k === L && L > 1 ? c : lite(c, 0.45));
    at(x, y, [255, 255, 255]);
  }
}

// 画面的外框：所有件的几何范围（火星、烬铸框不算）
export function bounds(parts) {
  let b = [1e9, 1e9, -1e9, -1e9];
  for (const p of parts) {
    if (p.k === 'frame' || p.k === 'spark' || p.k === 'disc' || p.k === 'glyph') continue;
    const w = p.k === 'solid' || p.k === 'fill' ? 0 : (p.w || 0) / 2;
    for (const s of p.sub) for (const q of s.pts) b = [Math.min(b[0], q[0] - w), Math.min(b[1], q[1] - w), Math.max(b[2], q[0] + w), Math.max(b[3], q[1] + w)];
  }
  return b[0] > b[2] ? [-30, -30, 30, 30] : b.map((v, i) => (i < 2 ? Math.max(-33, v) : Math.min(33, v)));
}

// 件 → Int32Array(N × N)，每格 0xRRGGBB，-1 = 透明。o.fit：画面占多大（默认裁到画面本身，最小 34 个单位）
export function raster(parts, N, o = {}) {
  const fr = parts.find((p) => p.k === 'frame'), disc = parts.find((p) => p.k === 'disc'), only = parts.length === 1 && parts[0].k === 'glyph';
  const b = o.box || (disc ? [-26, -26, 26, 26] : bounds(parts)), pad = fr ? 4 : 2;
  const odd = (N - pad) % 2 ? N - pad : N - pad - 1; // 奇数格：左右对称的图标中线落在一整列格子上
  const L = Math.max(b[2] - b[0], b[3] - b[1], o.min || 34);
  const R = new Ras(N, odd / L, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2), s = R.s;
  for (const p of parts) {
    R.n++;
    if (p.k === 'frame') continue;
    if (p.k === 'disc') { drawDisc(R, col(p.col)); continue; }
    if (p.k === 'glyph') { drawGlyph(R, p, disc ? (N - 8) / 2 / 9.6 : only ? (N - 3) / 2 / 9.8 : s, !!disc); continue; }
    if (p.k === 'spark') { R.plus(p.sub[0].pts[0], p.r, col(p.col)); continue; }
    const c0 = col(p.col), a = c0[3] * p.a, c = p.k === 'solid' || p.k === 'tube' ? lift(c0) : c0;
    if (p.k === 'solid') {
      const cells = R.cells(p.sub, p.rule === 'evenodd');
      if (p.lw > 0) R.sep(cells);
      R.shade(cells, c, p.hi * 0.9, p.lo * 0.85);
      if (p.gem && cells.size > 12) { const q = R.X(p.sub[0].pts.reduce((m, v) => [m[0] + v[0] / p.sub[0].pts.length, m[1] + v[1] / p.sub[0].pts.length], [0, 0])), i = Math.floor(q[1] - 1) * N + Math.floor(q[0] - 1); if (cells.has(i)) R.put(i, [255, 255, 255]); }
    } else if (p.k === 'tube') {
      const cells = R.stroke(p.sub, p.w);
      if (p.ink !== 'rgba(0,0,0,0)') R.sep(cells);
      if (p.w * s < 1.8) for (const i of cells) R.put(i, c);
      else { for (const i of cells) { const up = !cells.has(i - N) || !cells.has(i - 1), dn = !cells.has(i + N) || !cells.has(i + 1); R.put(i, up && !dn ? lite(c, 0.3) : dn && !up ? dark(c, 0.34) : c); } }
    } else if (p.k === 'line' || p.k === 'stroke') {
      if (p.w * s * a < 0.24) continue;
      for (const i of R.stroke(p.sub, p.w, p.dash)) R.put(i, c, Math.min(1, a * Math.max(0.6, Math.min(1, p.w * s * 1.6))));
    } else if (p.k === 'glow') {
      const core = col(p.core), thin = p.w && p.w * s < 1.5, cells = p.w ? R.stroke(p.sub, p.w) : R.cells(p.sub);
      if (core[3] < 0.5 && !p.w && cells.size > N * N * 0.12) continue; // 衬在后面的一大团淡光：像素画里会变成实心的色块，不画
      if (thin) { for (const i of cells) { const j = i + N; if (p.blur * s > 1.6 && j < N * N && !cells.has(j) && !R.buf[j]) R.put(j, dark(c, 0.15)); } } // 细的光线：只在下面垫一格本色，不加粗成条
      else if (p.blur * s >= 1.1 && (cells.size > 1 || p.blur > 5)) for (const i of R.ring(cells)) R.put(i, c, R.buf[i] ? 0.75 : 1);
      for (const i of cells) R.put(i, core[3] < 1 && !R.buf[i] ? mix(c, core, core[3]) : core, R.buf[i] ? Math.max(0.5, core[3]) : 1);
    } else if (p.k === 'fill') {
      const cells = R.cells(p.sub, false, 0.5, a > 0.5 ? 0.14 : 0.4);
      for (const i of cells) if (a > 0.6 || R.buf[i]) R.put(i, c, a);
    }
  }
  return finish(R, fr);
}

function finish(R, fr) {
  const N = R.N, out = new Int32Array(N * N).fill(-1);
  for (let i = 0; i < N * N; i++) if (R.buf[i]) out[i] = snap(R.buf[i]);
  const full = new Set();
  out.forEach((v, i) => { if (v >= 0) full.add(i); });
  for (const i of R.ring(full)) out[i] = INK;
  if (fr) {
    // 烬铸框：一格宽的方框，四角亮、边上一暗一亮
    const F = fr.pal, c = snap(col(F.glow)), hi = snap(col(F.hi)), lo = snap(col(F.lo));
    for (let i = 0; i < N; i++) for (const [x, y] of [[i, 0], [i, N - 1], [0, i], [N - 1, i]]) { const e = Math.min(x + y, N - 1 - x + y, x + N - 1 - y, 2 * N - 2 - x - y); out[y * N + x] = e < 1 ? -1 : e < 3 ? hi : x === N - 1 || y === N - 1 ? lo : c; }
    for (const [x, y] of [[1, 1], [N - 2, 1], [1, N - 2], [N - 2, N - 2]]) out[y * N + x] = hi;
  }
  return out;
}

// 辅助宝石：一颗平色的圆宝石（外面一圈浅边），刻纹占满里面
function drawDisc(R, c) {
  const N = R.N, m = (N - 1) / 2, r = (N - 2) / 2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x - m, dy = y - m, d = Math.hypot(dx, dy);
    if (d > r + 0.1) continue;
    const l = (-dx - dy * 1.2) / (r * 1.55);
    R.put(y * N + x, d > r - 0.95 ? (l > 0.2 ? lite(c, 0.4) : c) : dark(c, 0.56));
  }
}
function drawGlyph(R, p, k, onDisc) {
  const N = R.N, c = col(p.col), q = p.sub.map((s) => ({ pts: s.pts, closed: s.closed }));
  // 刻纹自己的坐标 ±9.6 → 居中放大
  let b = [1e9, 1e9, -1e9, -1e9];
  for (const s of q) for (const v of s.pts) b = [Math.min(b[0], v[0]), Math.min(b[1], v[1]), Math.max(b[2], v[0]), Math.max(b[3], v[1])];
  const G = new Ras(N, (k * 9.6 * 2) / Math.max(b[2] - b[0], b[3] - b[1]), (b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
  const cells = p.fill ? G.cells(q) : G.walk(q);
  if (p.fill) for (const i of G.walk(q)) cells.add(i);
  if (onDisc) { for (const i of R.ring(cells)) if (R.buf[i]) R.buf[i] = dark(R.buf[i], 0.55); for (const i of cells) R.put(i, [255, 251, 240]); } else if (p.fill) R.shade(cells, c, 0.5, 0.3); else for (const i of cells) R.put(i, c);
}
