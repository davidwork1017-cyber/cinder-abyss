// lang-en 改写工具：把指定几节里的整句字面量包进 G.T(…)，拼句子的那些列出来留给人手改成 G.TF（docs/i18n.md「怎么包」）。
//   node tools/i18n/wrap.mjs <文件> <节名…>          改写并打印要手改的拼句
//   node tools/i18n/wrap.mjs <文件> <节名…> --dry    只打印，不改
//   node tools/i18n/wrap.mjs <文件> --list           列出这个文件每节还没包的字面量条数
// 不包：已经包好的、拼句子的一段（左右或所在的三元组挨着「+」）、对象的键 / case 标签、开发用的（控制台、报错……）、KEEP 里的。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, literals } from './scan.mjs';

const args = process.argv.slice(2);
const file = args.shift();
const dry = args.includes('--dry');
const list = args.includes('--list');
const secs = new Set(args.filter((a) => !a.startsWith('--')));
if (!file) {
  console.log('用法：node tools/i18n/wrap.mjs <文件> <节名…> [--dry] | --list');
  process.exit(2);
}
const abs = path.join(ROOT, file);
let src = fs.readFileSync(abs, 'utf8');
const L = literals(file, src).filter((l) => !l.dev && !l.keep && !l.wrapped && !l.key);
if (list) {
  const m = {};
  for (const l of L) {
    const r = (m[l.sec] = m[l.sec] || { whole: 0, composed: 0 });
    l.composed ? r.composed++ : r.whole++;
  }
  for (const [k, r] of Object.entries(m).sort((a, b) => b[1].whole + b[1].composed - a[1].whole - a[1].composed)) console.log(k.padEnd(28), '整句', String(r.whole).padStart(4), '拼句', String(r.composed).padStart(4));
  process.exit(0);
}
const pick = L.filter((l) => secs.has(l.sec));
const whole = pick.filter((l) => !l.composed), comp = pick.filter((l) => l.composed);
if (!dry) {
  for (const l of whole.slice().sort((a, b) => b.s - a.s)) src = src.slice(0, l.s) + 'G.T(' + src.slice(l.s, l.e) + ')' + src.slice(l.e);
  fs.writeFileSync(abs, src);
}
console.log((dry ? '（试跑）' : '') + '包进 G.T：' + whole.length + ' 条；要手改成 G.TF 的拼句：' + comp.length + ' 段');
for (const l of comp) console.log('  ' + file + ':' + l.line + '  [' + l.sec + ']  ' + JSON.stringify(l.v));
