// ui-px：把 css/style.css 里「平滑」的写法成片换成像素风的平面写法，生成 css/ui-px-flat.css（只在 html.ui-px 下生效）。
// 渐变 → 一个平色（吸到 js/pixel.js 的色板），模糊的投影 → 硬投影，发光 → 硬边，圆角 → 直角，文字投影 → 1 像素硬描边。
// 用法：node tools/ui-px/flatten.mjs。style.css 改了就重跑；产物不手改
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAL, hex, snap } from './pal.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// ---------- 很小的 CSS 解析：规则树 ----------
function parse(s) {
  let i = 0;
  const body = () => {
    const out = [];
    let buf = '';
    while (i < s.length) {
      const c = s[i];
      if (c === '"' || c === "'") {
        const j = s.indexOf(c, i + 1);
        buf += s.slice(i, j + 1);
        i = j + 1;
      } else if (c === '(') {
        let d = 0, j = i;
        do { if (s[j] === '(') d++; else if (s[j] === ')') d--; j++; } while (d);
        buf += s.slice(i, j);
        i = j;
      } else if (c === '{') { i++; out.push({ sel: buf.trim(), kids: body() }); buf = ''; }
      else if (c === ';') { i++; if (buf.trim()) out.push({ decl: buf.trim() }); buf = ''; }
      else if (c === '}') { i++; if (buf.trim()) out.push({ decl: buf.trim() }); return out; }
      else { buf += c; i++; }
    }
    return out;
  };
  return body();
}
function split(s, ch) {
  const out = [];
  let d = 0, b = '';
  for (const c of s) {
    if (c === '(') d++;
    if (c === ')') d--;
    if (!d && (ch === ' ' ? /\s/.test(c) : c === ch)) { if (b.trim()) out.push(b.trim()); b = ''; } else b += c;
  }
  if (b.trim()) out.push(b.trim());
  return out;
}

// ---------- 颜色 ----------
const VARS = {};
for (const m of src.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{3,8})\s*;/gi)) if (!(m[1] in VARS)) VARS[m[1]] = m[2];
function rgba(c) {
  let m;
  c = c.trim();
  if (c === 'transparent') return [0, 0, 0, 0];
  if (c === '#fff' || c === 'white') return [255, 255, 255, 1];
  if ((m = /^#([0-9a-f]{3})$/i.exec(c))) return [...m[1]].map((h) => parseInt(h + h, 16)).concat(1);
  if ((m = /^#([0-9a-f]{6})$/i.exec(c))) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255, 1]; }
  if ((m = /^rgba?\(([^)]*)\)$/i.exec(c))) { const a = m[1].split(/[\s,/]+/).map(parseFloat); return [a[0], a[1], a[2], a[3] === undefined ? 1 : a[3]]; }
  return null;
}
const isColor = (t) => /^(#|rgba?\(|color-mix\(|transparent$|white$|black$|currentColor$|var\(--(c|rc|cc|gold|ember|ember-2|bronze|line|line-2|bg-\d|text|dim|faint|zc|k)\b)/i.test(t);
function alpha(c) {
  const v = rgba(c);
  if (v) return v[3];
  const m = /^color-mix\(in srgb, .* (\d+(?:\.\d+)?)%, transparent\)$/.exec(c);
  return m ? +m[1] / 100 : 1;
}
const isDark = (c) => { const v = rgba(c); return !!v && Math.max(v[0], v[1], v[2]) < 48; };
// 平色吸到色板（半透明的只换颜色、留透明度）；带变量的算不出来，原样
function flatCol(c) {
  const m = /^var\((--[\w-]+)\)$/.exec(c), v = rgba(m && VARS[m[1]] && !/^--(c|rc|cc|zc)$/.test(m[1]) ? VARS[m[1]] : c);
  if (!v || v[3] === 0) return c;
  const p = snap(v[0], v[1], v[2], true);
  return v[3] >= 1 ? hex(p) : 'rgba(' + [(p >> 16) & 255, (p >> 8) & 255, p & 255].join(', ') + ', ' + Math.min(1, +(v[3] * 1.05).toFixed(2)) + ')';
}
function gradFlat(g) {
  const m = /^(linear|radial)-gradient\(([\s\S]*)\)$/.exec(g);
  if (!m) return null; // 重复渐变（刻度、斜纹）和锥形（冷却扇形）本来就是硬边，不动
  const stops = split(m[2], ',').map((a) => split(a, ' ')[0]).filter((t) => isColor(t));
  if (!stops.length) return null;
  const as = stops.map(alpha), lo = Math.min(...as), hi = Math.max(...as);
  if (lo < 0.5 * hi || hi < 0.3) return { c: flatCol(stops[as.indexOf(hi)]), a: hi, fade: true, radial: m[1] === 'radial' };
  const a = stops[0], b = stops[stops.length - 1];
  if (stops.length === 3) return { c: flatCol(stops[1]), a: hi };
  const x = rgba(a), y = rgba(b);
  if (x && y) return { c: flatCol('rgba(' + [0, 1, 2].map((i) => Math.round(x[i] * 0.5 + y[i] * 0.5)).join(',') + ',' + ((x[3] + y[3]) / 2).toFixed(2) + ')'), a: hi };
  return { c: 'color-mix(in srgb, ' + a + (m[1] === 'radial' ? ' 38%, ' : ' 50%, ') + b + ')', a: hi };
}
function background(v) {
  if (!/gradient\(/.test(v)) {
    const t = split(v, ' ');
    return t.length === 1 && isColor(t[0]) ? flatCol(t[0]) : v;
  }
  const L = split(v, ',');
  const keep = [];
  let base = null;
  for (const l of L) {
    const parts = split(l, ' ');
    const g = parts.find((p) => /gradient\(/.test(p)), f = g && gradFlat(g);
    if (!g) { if (parts.length === 1 && isColor(parts[0])) base = flatCol(parts[0]); else keep.push(l); continue; }
    if (!f) { keep.push(l); continue; }
    if (parts.length > 1) { keep.push(l.replace(g, 'linear-gradient(' + f.c + ', ' + f.c + ')')); continue; }
    if (f.fade && L.length > 1) continue; // 叠在上面的一层光：去掉
    if (f.fade && f.radial && f.a < 0.35) { base = base || 'none'; continue; }
    base = f.c;
  }
  return [...keep, base || (keep.length ? '' : 'none')].filter(Boolean).join(', ');
}
const INK = '#07060a', SOIL = hex(PAL[10]), WOOD = hex(PAL[11]);
// 底色分三层，都是暖的：窗口、浮窗 = 褐色；窗口里的格子、行、小框 = 半透明的墨，压出来正好是原来那种深褐；其余（战斗界面上的条、宝珠、键帽）= 墨色
const WINDOW = /(#panel-win|\.icard|\.icard\.r3|\.tcard|#confirm|\.pause-card|\.sheet|\.intro-card|\.lc-box|\.seal-card|\.m-acts|\.seal-pick\.cpt)$/;
const INSET = /(\.cell|\.eq|\.cell\.empty|\.eq\.empty|\.cur|\.craft-btn:disabled|\.skill-card|\.bind|\.bind\.lock|\.sk-nums|\.sk-num|\.sm-list span|\.sup|\.pk-row|\.pk-row\.off|\.tree-zoom button|\.pts|\.tnc-ico|\.tier|\.cz-aff|\.w?barslot|\.seg-b|\.intro-keys div|\.sk-combo span|\.sv-btn|\.sv-rq\.lock|\.sk-auto-btn|\.wsk-card|\.uskill|\.sm-learn|\.cx-row|\.found|\.trd-row|\.trd-frag|\.gmb-o|\.gmb-go|\.pin-node|\.pn-slot|\.m-save|\.ch-trash|\.cl-fx|\.sh-tab|\.th-list div|\.cl-row:disabled|\.(sk|sup)-row|\.alt-fd|\.smith-op|\.smith-op:disabled|\.smith-ln\.pick|\.smith-col|\.smith-pay\.btn:disabled)$/;
function layer(v, sel) {
  const L = split(sel, ',');
  if (v !== INK) return v;
  return L.every((s) => WINDOW.test(s)) ? SOIL : L.every((s) => INSET.test(s)) ? 'rgba(7, 6, 10, 0.5)' : v;
}
function boxShadow(v) {
  if (v === 'none') return v;
  const imp = /!important/.test(v) ? ' !important' : '', out = [];
  for (const l of split(v.replace('!important', ''), ',')) {
    const t = split(l, ' '), inset = t.includes('inset'), c = t.find(isColor), n = t.filter((x) => x !== 'inset' && x !== c);
    const num = n.map(parseFloat);
    if (!c || num.some(Number.isNaN)) return v;
    if (!num[2]) out.push(l);
    else if (inset) continue;
    else if (isDark(c)) out.push('var(--sh, 2px) var(--sh, 2px) 0 rgba(7, 6, 10, 0.6)');
    else if (alpha(c) > 0.05) out.push('0 0 0 var(--bw, 1px) ' + (rgba(c) ? flatCol(c.replace(/[\d.]+\)$/, (a) => (+a.slice(0, -1) < 1 ? Math.min(1, +a.slice(0, -1) * 1.1).toFixed(2) + ')' : a))) : c));
  }
  return ([...new Set(out)].join(', ') || 'none') + imp;
}
const OUT = 'var(--tp, 1px) 0 0 ' + INK + ', calc(-1 * var(--tp, 1px)) 0 0 ' + INK + ', 0 var(--tp, 1px) 0 ' + INK + ', 0 calc(-1 * var(--tp, 1px)) 0 ' + INK;
function textShadow(v) {
  if (v === 'none') return v;
  return split(v, ',').some((l) => { const c = split(l, ' ').find(isColor); return c && isDark(c); }) ? OUT : 'none';
}
const px = (v) => v.replace(/(^|[\s(])(\d*\.?\d+)px/g, (a, s, n) => (+n === 0 || +n > 3 ? a : s + (+n <= 1.5 ? 'var(--bw, 1px)' : 'calc(' + Math.round(+n) + ' * var(--bw, 1px))')));
const ROUND = /orb|stick|spin/;
// 没有框、看不见的点按区：圆角只是按得到的范围（避开 iPhone 的屏幕圆角，test/corner-mask.mjs），照 style.css 的来
const HITAREA = /(#t-stick|#panel-close)$/;
// 不碰的：3D 画布和叠加层、开场故事（自己就是硬边漫画格）、屏幕边缘的红晕 / 暗角和标题的压暗（手写成抖动的贴图，见 css/ui-px.css）
const SKIP = /#vignette|#lowlife|#death(?![\w-])|t-shade|t-veil|#story|\.st-(?!row)|\.ci-grade|\.ci-cover|#gl|#overlay|#rot|probe/;
function decl(d, sel) {
  const i = d.indexOf(':'), k = d.slice(0, i).trim(), v = d.slice(i + 1).trim().replace(/\s+/g, ' ');
  if (k.startsWith('--')) return null;
  if (/radius/.test(k) && HITAREA.test(sel)) return null;
  if (/radius/.test(k)) return [k, v === '50%' && ROUND.test(sel) ? v : '0'];
  if (k === 'box-shadow') return [k, boxShadow(v)];
  if (k === 'text-shadow') return [k, textShadow(v)];
  if (k === 'background' || k === 'background-color' || k === 'background-image') {
    const imp = /!important/.test(v) ? ' !important' : '';
    return [k, layer(background(v.replace(/\s*!important/, '')), sel) + imp];
  }
  if (/^background-/.test(k)) return [k, v];
  if (k === 'border-image') { const m = /^((?:linear|radial)-gradient\([\s\S]*\)) 1$/.exec(v), f = m && gradFlat(m[1]); return f ? ['border-image', 'linear-gradient(' + f.c + ', ' + f.c + ') 1'] : [k, v]; }
  if (/^border(?!-(collapse|spacing))/.test(k) || /^outline/.test(k)) {
    let w = /-color$/.test(k) ? v : px(v);
    w = split(w, ' ').map((t) => (rgba(t) ? flatCol(t).replace(SOIL, WOOD) : t)).join(' '); // 褐色窗口上的细线往亮走一档，不和底混在一起
    return [k, w];
  }
  if (k === 'filter' && /drop-shadow/.test(v)) return [k, v.replace(/drop-shadow\((?:[^()]|\([^()]*\))*\)/g, 'drop-shadow(0 var(--tp, 1px) 0 ' + INK + ')').replace(/(drop-shadow\([^#]*#07060a\))( drop-shadow\([^#]*#07060a\))+/, '$1')];
  if (k === 'filter' && !/blur/.test(v)) return [k, v];
  if (k === 'filter') return [k, 'none'];
  if (k === '-webkit-backdrop-filter' || k === 'backdrop-filter') return [k, 'none'];
  return undefined;
}
function pre(sel) {
  return split(sel, ',').map((s) => {
    if (/^:root/.test(s)) return null;
    let m;
    if ((m = /^:where\(html/.exec(s))) return 'html.ui-px:where(' + s.slice(m[0].length);
    if (/^html/.test(s)) return 'html.ui-px' + s.slice(4);
    return 'html.ui-px ' + s;
  }).filter(Boolean).join(', ');
}
// 关键帧里有发光 / 投影的也换一份，名字加 px-
const KF = new Set();
const tree = parse(src);
const walkKf = (L) => { for (const n of L) if (n.kids) { const m = /^@keyframes ([\w-]+)$/.exec(n.sel); if (m && n.kids.some((f) => f.kids && f.kids.some((d) => d.decl && /^(box-shadow|text-shadow|filter|border-color|background)\b/.test(d.decl)))) KF.add(m[1]); else walkKf(n.kids); } };
walkKf(tree);
const st = { rules: 0, decls: 0, grad: 0, shadow: 0, tshadow: 0, radius: 0 };
function emit(L, ind) {
  let o = '';
  for (const n of L) {
    if (!n.kids) continue;
    const kf = /^@keyframes ([\w-]+)$/.exec(n.sel);
    if (kf) {
      if (!KF.has(kf[1])) continue;
      o += ind + '@keyframes px-' + kf[1] + ' {' + n.kids.map((f) => ' ' + f.sel + ' { ' + f.kids.map((d) => { const r = decl(d.decl, ''); return r ? r.join(': ') : d.decl; }).join('; ') + '; }').join('') + ' }\n';
      continue;
    }
    if (n.sel[0] === '@') { const b = emit(n.kids, ind + '  '); if (b) o += ind + n.sel.replace(/\s+/g, ' ') + ' {\n' + b + ind + '}\n'; continue; }
    if (SKIP.test(n.sel)) continue;
    const ds = [];
    for (const d of n.kids) {
      if (!d.decl) continue;
      const a = /^animation(-name)?\s*:([\s\S]*)$/.exec(d.decl);
      if (a) { const v = a[2].trim().replace(/\s+/g, ' '); ds.push('animation' + (a[1] || '') + ': ' + v.replace(/(^|[\s,])([a-z][\w-]*)/g, (x, s, w) => (KF.has(w) ? s + 'px-' + w : x))); continue; }
      const r = decl(d.decl, n.sel);
      if (r) { ds.push(r[0] + ': ' + r[1]); st.decls++; if (/gradient/.test(d.decl)) st.grad++; if (/^box-shadow/.test(d.decl)) st.shadow++; if (/^text-shadow/.test(d.decl)) st.tshadow++; if (/radius/.test(d.decl)) st.radius++; }
    }
    const p = ds.length && pre(n.sel.replace(/\s+/g, ' '));
    if (p) { o += ind + p + ' { ' + ds.join('; ') + '; }\n'; st.rules++; }
  }
  return o;
}
const css = '/* 由 tools/ui-px/flatten.mjs 从 css/style.css 生成，不要手改（改了 style.css 就重跑） */\n' + emit(tree, '');
if (process.argv.includes('--check')) {
  if (fs.readFileSync(path.join(root, 'css/ui-px-flat.css'), 'utf8') !== css) { console.error('css/ui-px-flat.css 和 css/style.css 对不上：重跑 node tools/ui-px/flatten.mjs，把产物一起提交'); process.exit(1); }
  console.log('ok');
  process.exit(0);
}
fs.writeFileSync(path.join(root, 'css/ui-px-flat.css'), css);
console.log('css/ui-px-flat.css', (css.length / 1024).toFixed(1) + ' KB', JSON.stringify(st), '色板', PAL.length);
