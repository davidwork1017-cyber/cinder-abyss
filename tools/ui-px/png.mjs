// 最小的 PNG 读写（只用 node 自带的 zlib）：读 8 位 RGB / RGBA（Chrome canvas 出的就是这种），写 8 位索引色（第 0 号透明）
import zlib from 'node:zlib';
export function decode(buf) {
  let p = 8, w = 0, h = 0, ct = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12] !== 0 || (ct !== 6 && ct !== 2)) throw new Error('只解 8 位 RGB / RGBA、不隔行的 PNG'); }
    else if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), st = w * bpp, cur = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], o = y * st;
    for (let i = 0; i < st; i++) {
      const a = i >= bpp ? cur[o + i - bpp] : 0, b = y ? cur[o - st + i] : 0, c = i >= bpp && y ? cur[o - st + i - bpp] : 0;
      let v = raw[y * (st + 1) + 1 + i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[o + i] = v & 255;
    }
  }
  if (bpp === 4) return { w, h, px: cur };
  const px = Buffer.alloc(w * h * 4, 255);
  for (let i = 0; i < w * h; i++) cur.copy(px, i * 4, i * 3, i * 3 + 3);
  return { w, h, px };
}
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t, 'latin1'), d]), o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), 8 + d.length); return o; };
// idx：每个像素一个色号（0 = 透明，i = pal[i - 1]）。索引色的像素画不滤波（filter 0）压得最小
export function encodeIndexed(w, h, idx, pal) {
  const ih = Buffer.alloc(13);
  ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 3;
  const pl = Buffer.alloc((pal.length + 1) * 3);
  pal.forEach((c, i) => { pl[i * 3 + 3] = c >> 16; pl[i * 3 + 4] = (c >> 8) & 255; pl[i * 3 + 5] = c & 255; });
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = idx[y * w + x];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('PLTE', pl), chunk('tRNS', Buffer.from([0])), chunk('IDAT', zlib.deflateSync(raw, { level: 9, memLevel: 9, windowBits: 15 })), chunk('IEND', Buffer.alloc(0))]);
}
