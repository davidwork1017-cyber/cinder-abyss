// ui-px 图标的输入：在 node 里跑 js/data.js + js/icons.js（不开 Chrome），把每个图标的画法录成一串「件」。
// js/icons.js 一个字不改：读进来以后在末尾把它的画笔（solid / tube / line / glow / spark / gem / emberFrame / drawSupport / drawGlyph）
// 换成只记录不画的版本，别的零碎直接画的笔画由 Rec2D 记下来。坐标一律是图标自己的逻辑坐标（中心为原点，约 ±32）。
// 件：{ k: 'solid' | 'tube' | 'line' | 'glow' | 'spark' | 'fill' | 'stroke' | 'frame', sub: [{ pts: [[x, y], …], closed }], col, … }
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
class Rec2D {
  constructor() { this.parts = []; this.st = []; this.m = [1, 0, 0, 1, 0, 0]; this.sub = []; this.a = 1; Object.assign(this, { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1, shadowBlur: 0, shadowColor: '', dash: null, clipSub: null }); }
  save() { this.st.push({ m: this.m, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, globalAlpha: this.globalAlpha, shadowBlur: this.shadowBlur, shadowColor: this.shadowColor, dash: this.dash, clipSub: this.clipSub }); }
  restore() { Object.assign(this, this.st.pop()); }
  scale(x, y) { this.m = mul(this.m, [x, 0, 0, y, 0, 0]); }
  translate(x, y) { this.m = mul(this.m, [1, 0, 0, 1, x, y]); }
  rotate(a) { const c = Math.cos(a), s = Math.sin(a); this.m = mul(this.m, [c, s, -s, c, 0, 0]); }
  setTransform() { this.m = [1, 0, 0, 1, 0, 0]; } // 只有 render() 开头用：那里的放大和平移就是逻辑坐标 → 128 px，这里不要
  setLineDash(d) { this.dash = d && d.length ? d : null; }
  get k() { return Math.sqrt(Math.abs(this.m[0] * this.m[3] - this.m[1] * this.m[2])); }
  at(x, y) { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  beginPath() { this.sub = []; }
  get cur() { return this.sub[this.sub.length - 1]; }
  moveTo(x, y) { this.sub.push({ pts: [this.at(x, y)], closed: false }); }
  lineTo(x, y) { if (!this.cur) return this.moveTo(x, y); if (this.cur.closed) this.sub.push({ pts: [this.cur.pts[0]], closed: false }); this.cur.pts.push(this.at(x, y)); }
  curve(p, n) { if (this.cur.closed) this.sub.push({ pts: [this.cur.pts[0]], closed: false }); const c = this.cur.pts, a = c[c.length - 1]; for (let i = 1; i <= n; i++) c.push(p(a, i / n)); }
  quadraticCurveTo(cx, cy, x, y) { const c = this.at(cx, cy), e = this.at(x, y); this.curve((a, t) => { const u = 1 - t; return [0, 1].map((i) => u * u * a[i] + 2 * u * t * c[i] + t * t * e[i]); }, 14); }
  bezierCurveTo(ax, ay, bx, by, x, y) { const b = this.at(ax, ay), c = this.at(bx, by), e = this.at(x, y); this.curve((a, t) => { const u = 1 - t; return [0, 1].map((i) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * e[i]); }, 18); }
  ellipse(x, y, rx, ry, rot, a0, a1) {
    const c = Math.cos(rot), s = Math.sin(rot), n = 40, pts = [];
    for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n, u = Math.cos(a) * rx, v = Math.sin(a) * ry; pts.push(this.at(x + u * c - v * s, y + u * s + v * c)); }
    if (this.cur && !this.cur.closed && this.cur.pts.length) this.cur.pts.push(...pts); else this.sub.push({ pts, closed: false });
  }
  arc(x, y, r, a0, a1) { this.ellipse(x, y, r, r, 0, a0, a1); }
  closePath() { if (this.cur) this.cur.closed = true; }
  clip() { this.clipSub = this.sub; }
  createLinearGradient() { const g = { stops: [], addColorStop: (t, c) => g.stops.push([t, c]) }; return g; }
  drawImage(src) { if (src && src.ctx) this.parts.push(...src.ctx.parts); }
  push(k, o) { this.parts.push(Object.assign({ k, sub: this.sub.map((s) => ({ pts: s.pts, closed: s.closed })), a: this.globalAlpha, clip: this.clipSub }, o)); }
  fill() { const s = this.fillStyle; this.push('fill', { col: typeof s === 'string' ? s : s.stops.length ? s.stops[s.stops.length >> 1][1] : '#888888' }); }
  stroke() { this.push('stroke', { col: this.strokeStyle, w: this.lineWidth * this.k, dash: this.dash && this.dash.map((d) => d * this.k), glow: this.shadowBlur ? this.shadowColor : null }); }
}

// 换画笔的代码，接在 js/icons.js 的最后一个 })(); 前面（在它的闭包里跑，所以碰得到 pen、solid 这些）
const HOOK = `
  ;(() => {
    const P = (g, trace, m) => { g.beginPath(); trace(pen(g, m)); };
    const sc = (g, m) => g.k * (m ? Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) : 1);
    solid = (g, trace, col, o) => { o = o || {}; P(g, trace, o.m); g.push('solid', { col, hi: o.hi === undefined ? 0.3 : o.hi, lo: o.lo === undefined ? 0.45 : o.lo, lw: o.lw === undefined ? 2.3 : o.lw, rule: o.rule }); };
    tube = (g, trace, col, w, o) => { o = o || {}; P(g, trace, o.m); g.push('tube', { col, w: w * g.k, ink: o.ink }); };
    line = (g, trace, col, w, m, dash) => { P(g, trace, m); g.push('line', { col, w: (w || 1.2) * g.k, dash: dash && dash.map((d) => d * g.k) }); };
    glow = (g, trace, col, o) => { o = o || {}; P(g, trace, o.m); g.push('glow', { col, core: o.core || lite(col, 0.55), w: o.stroke ? o.stroke * g.k : 0, blur: (o.blur === undefined ? 7 : o.blur) * g.k }); };
    spark = (g, x, y, r, col) => { g.beginPath(); g.moveTo(x, y); g.push('spark', { col, r: r * g.k }); };
    gem = (g, x, y, r, col, sides, m, o) => {
      o = o || {}; const n = sides || 6, a0 = o.a0 === undefined ? -Math.PI / 2 : o.a0, ky = o.ky || 1;
      P(g, (p) => { const a = []; for (let i = 0; i < n; i++) a.push(x + Math.cos(a0 + (i / n) * TAU) * r, y + Math.sin(a0 + (i / n) * TAU) * r * ky); p.P(a); }, m);
      g.push('solid', { col, hi: 0.5, lo: 0.5, lw: o.lw || 1.9, gem: o.glow !== 0 });
    };
    emberFrame = (g, pal) => { g.sub = []; g.push('frame', { pal: pal || FRAME_EMB }); };
    drawSupport = (g, id) => { id = supKey(id); g.sub = []; g.push('disc', { col: SUP_TINT[id] || '#d8d8e0' }); drawGlyph(g, id, '#ffffff', rot(0, 1, 0, 0), 2.2); };
    drawGlyph = (g, name, col, m, w) => { const f = GLYPH[name]; if (!f) return; P(g, f, m); g.push('glyph', { name, col, fill: !!GLYPH_FILL[name] }); };
    G.__icon = { build, pen, solid: (...a) => solid(...a), tube: (...a) => tube(...a), line: (...a) => line(...a), glow: (...a) => glow(...a), spark: (...a) => spark(...a), gem: (...a) => gem(...a), emberFrame: (...a) => emberFrame(...a), arrowAt, miniLamp, rot, lite, dark, rgba, C, CH, ALLY, FRAME_EMB, FRAME_ICE, TAU };
  })();
`;

export function load() {
  const rec = {};
  let n = 0;
  const canvas = () => { const c = { ctx: new Rec2D() }; c.getContext = () => c.ctx; c.toDataURL = () => { const id = 'rec:' + n++; rec[id] = c.ctx.parts; return id; }; return c; };
  const store = { getItem: () => null, setItem() {}, removeItem() {} };
  const win = { CA_LANG: 'zh', localStorage: store, location: { search: '' }, navigator: { language: 'zh-CN' }, addEventListener() {} };
  win.window = win;
  Object.assign(win, { document: { createElement: () => canvas(), documentElement: { classList: { contains: () => false }, lang: 'zh' }, head: { appendChild() {} }, addEventListener() {} }, console, performance: { now: () => 0 }, URLSearchParams, setTimeout: () => 0 });
  const ctx = vm.createContext(win);
  const run = (f, tail) => {
    let s = fs.readFileSync(path.join(root, f), 'utf8');
    if (tail) { const i = s.lastIndexOf('})();'); s = s.slice(0, i) + tail + s.slice(i); }
    vm.runInContext(s, ctx, { filename: f });
  };
  run('js/data.js');
  run('js/icons.js', HOOK);
  const G = win.G, I = G.icons;
  const keys = [...new Set([...I.keys(), ...I.rqIcons().map((k) => 'it-rq-' + k), ...I.fragIcons(), ...I.uiIcons().map((k) => 'ui-' + k), ...I.stIcons().map((k) => 'st-' + k), 'basicnone', ...I.cpIcons().map((k) => 'cp-' + k)])];
  const parts = (key) => rec[I.url(key)] || null;
  return { G, keys, parts, P: G.__icon, draw: (fn) => { const g = new Rec2D(); fn(g); return g.parts; } };
}
