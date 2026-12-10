// ui-px：数字 / 拉丁像素字体。每个字是一组笔画（折线），坐标在 5 × 7 的格子里（x 0–4、y 0–6，y 往下）；
// 按目标字高栅格化成 1 或 2 像素粗的点阵，再写成 TTF（一个像素一个方块，横向连着的并成一条）。字形是自己定的：切角、没有弧线。
// 小写字母直接用大写的字形（键帽、短标签用）
import { Buffer } from 'node:buffer';
const G = {
  0: '10,30,41,45,36,16,05,01,10', 1: '11,20,26|16,36', 2: '01,10,30,41,42,06,46', 3: '00,30,41,42,33,13|33,44,45,36,06', 4: '46,40,30,03,04,44', 5: '40,00,03,33,44,45,36,06',
  6: '40,20,02,05,16,36,45,44,33,03', 7: '00,40,41,23,26', 8: '10,30,41,42,33,13,02,01,10|13,04,05,16,36,45,44,33', 9: '06,26,44,41,30,10,01,02,13,43',
  A: '06,02,20,42,46|04,44', B: '00,06,36,45,44,33,03|33,42,41,30,00', C: '41,30,10,01,05,16,36,45', D: '00,06,26,44,42,20,00', E: '40,00,06,46|03,33', F: '40,00,06|03,33', G: '41,30,10,01,05,16,36,45,43,23', H: '00,06|40,46|03,43', I: '10,30|20,26|16,36', J: '20,40|40,45,36,16,05', K: '00,06|03,13,40|13,46', L: '00,06,46', M: '06,00,22,40,46|22,23', N: '06,00,01,45,46,40', O: '10,30,41,45,36,16,05,01,10', P: '06,00,30,41,42,33,03', Q: '10,30,41,44,26,16,05,01,10|24,46', R: '06,00,30,41,42,33,03|23,46', S: '41,30,10,01,02,13,33,44,45,36,16,05', T: '00,40|20,26', U: '00,05,16,36,45,40', V: '00,03,26,43,40', W: '00,06,24,46,40|24,23', X: '00,01,45,46|40,41,05,06', Y: '00,01,23,41,40|23,26', Z: '00,40,41,05,06,46',
  '+': '03,43|21,25', '-': '03,33', '.': '16,16', ',': '15,16,07', ':': '12,12|15,15', '/': '40,06', '%': '00,10,11,01,00|40,06|35,45,46,36,35', '!': '20,24|26,26', '(': '30,21,25,36', ')': '10,21,25,16', '[': '30,20,26,36', ']': '10,20,26,16', "'": '20,21', '×': '12,34|32,14', '·': '23,23', '?': '01,10,30,41,42,23,24|26,26', '<': '31,13,35', '>': '11,33,15', '=': '12,32|14,34', '–': '03,43', '~': '03,12,23,32', ' ': '',
};
const NARROW = { '.': 1, ',': 2, ':': 1, "'": 1, '!': 1, '·': 1, '(': 2, ')': 2, '[': 2, ']': 2, I: 3 };
export function raster(ch, H, W, pen) {
  const b = Array.from({ length: H + 2 }, () => new Array(W).fill(0));
  const X = (g) => Math.round((g * (W - pen)) / 4), Y = (g) => Math.round((g * (H - pen)) / 6);
  const dot = (x, y) => { for (let j = 0; j < pen; j++) for (let i = 0; i < pen; i++) if (b[y + j] && x + i >= 0 && x + i < W) b[y + j][x + i] = 1; };
  for (const s of (G[ch] || '').split('|')) {
    const p = s.split(',').filter(Boolean).map((t) => [X(+t[0]), Y(+t[1])]);
    for (let i = 0; i < p.length; i++) {
      let [x, y] = p[i];
      dot(x, y);
      if (!p[i + 1]) continue;
      const [x1, y1] = p[i + 1], dx = Math.abs(x1 - x), dy = Math.abs(y1 - y), n = Math.max(dx, dy), x0 = x, y0 = y;
      for (let k = 1; k <= n; k++) dot(Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n));
    }
  }
  if (ch === '.' && pen === 1) for (const y of [H - 2, H - 1]) b[y][0] = b[y][1] = 1; // 小数点：细体也要 2 × 2，一个像素的点看不见（74.4 会读成 744）
  return b;
}
// 裁掉左右空列（数字保持等宽），返回 { rows, w }
function cut(ch, b) {
  if (/[0-9]/.test(ch)) return { b, w: b[0].length };
  if (ch === ' ') return { b, w: 2 };
  let lo = 99, hi = -1;
  for (const r of b) r.forEach((v, i) => { if (v) (lo = Math.min(lo, i)), (hi = Math.max(hi, i)); });
  return hi < 0 ? { b, w: 2 } : { b: b.map((r) => r.slice(lo, hi + 1)), w: hi - lo + 1 };
}
// 细体 7 / 8 / 9 / 11 给小字，粗体（2 像素笔画）8 / 10 / 12 给大数字
export const FACES = [{ H: 7, W: 5, pen: 1, gap: 1 }, { H: 8, W: 5, pen: 1, gap: 1 }, { H: 9, W: 6, pen: 1, gap: 1 }, { H: 11, W: 7, pen: 1, gap: 1 }, { H: 8, W: 6, pen: 2, gap: 1 }, { H: 10, W: 7, pen: 2, gap: 1 }, { H: 12, W: 8, pen: 2, gap: 2 }];
const famOf = (f) => 'CinderPx' + f.H + (f.pen > 1 ? 'b' : '');

function ttf(face) {
  const U = 100, { H, gap } = face, em = H + (face.pen > 1 ? 5 : 4), asc = H + 2, desc = em - asc;
  const list = [['.notdef', { b: [], w: 4 }]];
  const cmap = {};
  for (const ch of Object.keys(G)) {
    const g = cut(ch, raster(ch, H, face.W, face.pen));
    cmap[ch.codePointAt(0)] = list.length;
    if (/[A-Z]/.test(ch)) cmap[ch.toLowerCase().charCodeAt(0)] = list.length;
    list.push([ch, g]);
  }
  const glyf = [], loca = [0], hmtx = [];
  let off = 0, maxPts = 0, maxCon = 0, aMax = 0;
  for (const [, g] of list) {
    const rects = [];
    g.b.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x]) { let e = x; while (r[e + 1]) e++; rects.push([x, H - 1 - y, e + 1, H - y]); x = e; } });
    const aw = (g.w + gap) * U;
    aMax = Math.max(aMax, aw);
    hmtx.push([aw, rects.length ? Math.min(...rects.map((r) => r[0])) * U : 0]);
    if (!rects.length) { loca.push(off); continue; }
    const pts = [], ends = [];
    for (const [x0, y0, x1, y1] of rects) { pts.push([x0, y0], [x0, y1], [x1, y1], [x1, y0]); ends.push(pts.length - 1); }
    maxPts = Math.max(maxPts, pts.length); maxCon = Math.max(maxCon, ends.length);
    const xs = pts.map((p) => p[0] * U), ys = pts.map((p) => p[1] * U);
    let b = Buffer.alloc(10 + ends.length * 2 + 2 + pts.length * 5), o = 0;
    const i16 = (v) => { b.writeInt16BE(v, o); o += 2; };
    [ends.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].forEach(i16);
    ends.forEach(i16); i16(0);
    for (let i = 0; i < pts.length; i++) b[o++] = 1;
    xs.forEach((v, i) => i16(v - (i ? xs[i - 1] : 0)));
    ys.forEach((v, i) => i16(v - (i ? ys[i - 1] : 0)));
    if (b.length % 4) b = Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]);
    glyf.push(b); off += b.length; loca.push(off);
  }
  const buf = (n, f) => { const b = Buffer.alloc(n); let o = 0; f({ u16: (v) => { b.writeUInt16BE(v & 0xffff, o); o += 2; }, u32: (v) => { b.writeUInt32BE(v >>> 0, o); o += 4; }, skip: (k) => (o += k), str: (s) => { b.write(s, o, 'latin1'); o += s.length; } }); return b; };
  const n = list.length, codes = Object.keys(cmap).map(Number).sort((a, b) => a - b);
  const segs = [];
  for (const c of codes) { const l = segs[segs.length - 1]; if (l && l[1] === c - 1 && cmap[c] - c === l[2]) l[1] = c; else segs.push([c, c, cmap[c] - c]); }
  segs.push([0xffff, 0xffff, 1]);
  const sc = segs.length, p2 = 2 ** Math.floor(Math.log2(sc));
  const name = famOf(face), nm = Buffer.from(name, 'utf16le').swap16();
  const T = {
    'OS/2': buf(96, (w) => { w.u16(4); w.u16(6 * U); w.u16(face.pen > 1 ? 700 : 400); w.u16(5); w.u16(0); for (let i = 0; i < 10; i++) w.u16(U); w.u16(0); w.skip(10); w.u32(1); w.skip(12); w.str('CNDR'); w.u16(face.pen > 1 ? 0x20 : 0x40); w.u16(codes[0]); w.u16(codes[codes.length - 1]); w.u16(asc * U); w.u16(-desc * U); w.u16(0); w.u16(asc * U); w.u16(desc * U); w.u32(1); w.u32(0); w.u16(H * U); w.u16(H * U); w.u16(0); w.u16(32); w.u16(1); }),
    cmap: buf(12 + 16 + sc * 8, (w) => { w.u16(0); w.u16(1); w.u16(3); w.u16(1); w.u32(12); w.u16(4); w.u16(16 + sc * 8); w.u16(0); w.u16(sc * 2); w.u16(p2 * 2); w.u16(Math.log2(p2)); w.u16(sc * 2 - p2 * 2); segs.forEach((s) => w.u16(s[1])); w.u16(0); segs.forEach((s) => w.u16(s[0])); segs.forEach((s) => w.u16(s[2])); segs.forEach(() => w.u16(0)); }),
    glyf: Buffer.concat(glyf),
    head: buf(54, (w) => { w.u32(0x10000); w.u32(0x10000); w.u32(0); w.u32(0x5f0f3cf5); w.u16(0x000b); w.u16(em * U); w.skip(16); w.u16(0); w.u16(-desc * U); w.u16(aMax); w.u16(asc * U); w.u16(0); w.u16(6); w.u16(2); w.u16(1); w.u16(0); }),
    hhea: buf(36, (w) => { w.u32(0x10000); w.u16(asc * U); w.u16(-desc * U); w.u16(0); w.u16(aMax); w.u16(0); w.u16(0); w.u16(aMax); w.u16(1); w.skip(14); w.u16(n); }),
    hmtx: buf(n * 4, (w) => hmtx.forEach((h) => { w.u16(h[0]); w.u16(h[1]); })),
    loca: buf((n + 1) * 4, (w) => loca.forEach((l) => w.u32(l))),
    maxp: buf(32, (w) => { w.u32(0x10000); w.u16(n); w.u16(maxPts); w.u16(maxCon); w.u16(0); w.u16(0); w.u16(2); w.skip(14); }),
    name: buf(6 + 5 * 12 + nm.length, (w) => { w.u16(0); w.u16(5); w.u16(66); for (const id of [1, 2, 3, 4, 6]) { w.u16(3); w.u16(1); w.u16(0x409); w.u16(id); w.u16(nm.length); w.u16(0); } w.skip(0); w.str(nm.toString('latin1')); }),
    post: buf(32, (w) => { w.u32(0x30000); }),
  };
  const tags = Object.keys(T).sort(), nt = tags.length, q = 2 ** Math.floor(Math.log2(nt));
  const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] << 24) | ((b[i + 1] || 0) << 16) | ((b[i + 2] || 0) << 8) | (b[i + 3] || 0)) >>> 0)) >>> 0; return s; };
  const dir = Buffer.alloc(12 + nt * 16), parts = [dir];
  dir.writeUInt32BE(0x10000, 0); dir.writeUInt16BE(nt, 4); dir.writeUInt16BE(q * 16, 6); dir.writeUInt16BE(Math.log2(q), 8); dir.writeUInt16BE(nt * 16 - q * 16, 10);
  let pos = dir.length, headAt = 0;
  tags.forEach((t, i) => { const b = T[t], o = 12 + i * 16; if (t === 'head') headAt = pos; dir.write(t, o, 'latin1'); dir.writeUInt32BE(sum(b), o + 4); dir.writeUInt32BE(pos, o + 8); dir.writeUInt32BE(b.length, o + 12); const pad = Buffer.alloc((4 - (b.length % 4)) % 4); parts.push(b, pad); pos += b.length + pad.length; });
  const all = Buffer.concat(parts);
  all.writeUInt32BE((0xb1b0afba - sum(all)) >>> 0, headAt + 8);
  return all;
}
export function buildFonts() {
  let css = '/* 由 tools/ui-px/gen.mjs 生成，不要手改。字形见 tools/ui-px/font.mjs */\n', n = 0;
  for (const f of FACES) { const b = ttf(f); n += b.length; css += "@font-face { font-family: '" + famOf(f) + "'; src: url(data:font/ttf;base64," + b.toString('base64') + ") format('truetype'); }\n"; }
  return { css, info: FACES.length + ' 套点阵，' + Object.keys(G).length + ' 个字形，TTF 共 ' + (n / 1024).toFixed(1) + ' KB' };
}
if (process.argv[2] === '--show') for (const f of FACES) { const s = process.argv[3] || '0123456789'; const rs = [...s].map((c) => cut(c, raster(c, f.H, f.W, f.pen)).b); for (let y = 0; y < f.H + 1; y++) console.log(rs.map((r) => r[y].map((v) => (v ? '#' : '.')).join('')).join(' ')); console.log(); }
