// ui-px：界面用的色板 = js/pixel.js 的 48 色（直接从那里读，不另抄一份）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const t = fs.readFileSync(path.join(root, 'js/pixel.js'), 'utf8'), a = t.indexOf('const PAL = ['), b = t.indexOf('];', a);
export const PAL = t.slice(a, b).replace(/\/\/.*$/gm, '').match(/0x[0-9a-f]{6}/gi).map((h) => parseInt(h, 16));
if (PAL.length !== 48) throw new Error('js/pixel.js 的色板读出来不是 48 色：' + PAL.length);
export const hex = (n) => '#' + n.toString(16).padStart(6, '0');
// 和像素画面的查表同一个加权距离
export function snap(r, g, b) {
  let bi = 0, bd = 1e9;
  for (const p of PAL) {
    const x = r - (p >> 16), y = g - ((p >> 8) & 255), z = b - (p & 255), d = x * x * 0.3 + y * y * 0.55 + z * z * 0.15;
    if (d < bd) (bd = d), (bi = p);
  }
  return bi;
}
