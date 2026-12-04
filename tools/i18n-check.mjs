#!/usr/bin/env node
// lang-en 覆盖检查（不开浏览器）：node tools/i18n-check.mjs [--todo] [--files] [--glossary] [--quiet]
//   漏包   tools/i18n/scope.mjs 里列为「翻完」的节，还有没包进 G.T / G.TF 的给玩家看的汉字字面量（错误）
//   数据表 scope.mjs 的 WALKED 节（data.js 末尾 G.i18n.walk 整表换的静态数据）：整句不用包，但英文表里要有这个键（'原文' 或 '原文@@上下文'）；拼句照样要 G.TF（错误）
//   缺词   包好了的键（G.T('…') / G.TF('…') 的第一个实参、index.html 里写死的中文）英文表里没有（错误）
//   占位   英文和中文的 {名字} 占位不一致、HTML 标签不一致（错误）
//   汉字   英文里还留着汉字（错误；KEEP 里的除外）
//   避用   英文里出现了别的游戏的专有说法（tools/i18n/glossary.mjs 的 AVOID，错误）
//   术语   中文里有术语表的词、英文里却没有对应写法（提示，--glossary 列出明细）
//   多余   英文表里的键在源码里已经找不到（提示）
// --todo：把缺词按「'中文': '',」打印出来，贴进 js/i18n/en-*.js 再填英文。--files：每个文件还没包的条数（后面几列火车的工作量）。
// 有错误时退出码 1。docs/i18n.md 有用法。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, literals, unescape, KEEP } from './i18n/scan.mjs';
import { DONE, WALKED } from './i18n/scope.mjs';
import { TERMS, AVOID } from './i18n/glossary.mjs';

const args = new Set(process.argv.slice(2));
const HAN = /[㐀-鿿]/;
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

// ---------- 英文表 ----------
function loadDict() {
  const dir = path.join(ROOT, 'js/i18n');
  const win = { CA_EN_PARTS: [] };
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^en-.*\.js$/.test(f)).sort() : [];
  const dict = new Map(), where = new Map(), dup = [];
  for (const f of files) {
    const before = win.CA_EN_PARTS.length;
    vm.runInNewContext(fs.readFileSync(path.join(dir, f), 'utf8'), { window: win }, { filename: 'js/i18n/' + f });
    for (const p of win.CA_EN_PARTS.slice(before))
      for (const k in p.dict || {}) {
        if (dict.has(k) && dict.get(k) !== p.dict[k]) dup.push(k + '（' + where.get(k) + ' / ' + f + '）');
        dict.set(k, p.dict[k]);
        where.set(k, f);
      }
  }
  return { dict, where, dup, files };
}

// ---------- 源码 ----------
function jsFiles() {
  return fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f).sort();
}
// index.html 里写死的中文：body 的文字节点（去掉首尾空白）、aria-label / title、<title>。和 index.html 里英文替换脚本取的一样
function htmlStrings() {
  const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const ent = (s) => s.replace(/&(amp|lt|gt|quot|nbsp|#\d+|#x[0-9a-f]+);/gi, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' })[e.toLowerCase()] || String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
  const out = new Set();
  const title = /<title>([^<]*)<\/title>/.exec(src);
  if (title && HAN.test(title[1])) out.add(ent(title[1]).trim());
  const body = src.slice(src.indexOf('<body')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of body.matchAll(/>([^<]+)</g)) {
    const t = ent(m[1]).trim();
    if (t && HAN.test(t)) out.add(t);
  }
  for (const m of body.matchAll(/\s(?:aria-label|title)="([^"]*)"/g)) {
    const t = ent(m[1]).trim();
    if (t && HAN.test(t)) out.add(t);
  }
  return out;
}

const { dict, dup, files: dictFiles } = loadDict();
const errors = [], notes = [];
const err = (kind, msg) => errors.push([kind, msg]);

const todo = [];
const wrapped = new Map(); // 键 → 第一次出现的位置
const allLits = new Set(); // 源码里所有带汉字的字面量的值（判断「多余」）
const perFile = [];
let unwrappedDone = 0, walkedMiss = 0;
const ctxKeys = new Set([...dict.keys()].filter((k) => k.includes('@@')).map((k) => k.split('@@')[0]));
for (const f of jsFiles()) {
  const L = literals(f);
  const scope = DONE[f] || [], walkedScope = (WALKED && WALKED[f]) || [];
  let open = 0;
  for (const l of L) {
    const v = unescape(l.v);
    allLits.add(v);
    if (l.wrapped) {
      const key = l.ctx ? v + '@@' + l.ctx : v;
      if (!wrapped.has(key)) wrapped.set(key, f + ':' + l.line);
      continue;
    }
    if (l.dev || l.keep || l.key) continue;
    // 数据表：整句由 walk 按英文表换（存档名由 G.itemName 按 '原文@@上下文' 查），只要英文表里有
    if (walkedScope.includes(l.sec) && !l.composed) {
      if (!dict.has(v) && !ctxKeys.has(v)) {
        walkedMiss++;
        todo.push([v, f + ':' + l.line]);
        err('缺词', f + ':' + l.line + ' [' + l.sec + '，数据表] ' + JSON.stringify(v).slice(0, 90));
      }
      continue;
    }
    open++;
    if (scope.includes('*') || scope.includes(l.sec) || walkedScope.includes(l.sec)) {
      unwrappedDone++;
      err('漏包', f + ':' + l.line + ' [' + l.sec + '] ' + (l.composed ? '（拼句，改成 G.TF）' : '') + JSON.stringify(v).slice(0, 90));
    }
  }
  perFile.push([f, open]);
}
const html = htmlStrings();
for (const s of html) if (!wrapped.has(s)) wrapped.set(s, 'index.html');

// 缺词
for (const [k, at] of wrapped) {
  if (dict.has(k)) continue;
  const base = k.split('@@')[0];
  if (k.includes('@@') && dict.has(base)) continue; // 带上下文的键退回不带的
  if (KEEP.has(k)) continue;
  todo.push([k, at]);
  err('缺词', at + ' ' + JSON.stringify(k).slice(0, 100));
}

// 英文本身
const ph = (s) => [...new Set([...s.matchAll(/\{(\w+)(?:\|[^}]*)?\}/g)].map((m) => m[1]))].sort().join(','); // 英文可以多次用同一个占位（{n} {n|item}）
const tags = (s) => [...s.matchAll(/<\/?([a-zA-Z][\w-]*)/g)].map((m) => m[0].toLowerCase()).sort().join(',');
const termHit = [];
for (const [k, v] of dict) {
  const zh = k.split('@@')[0];
  if (typeof v !== 'string') {
    err('占位', '「' + k + '」的英文不是字符串');
    continue;
  }
  if (ph(zh) !== ph(v)) err('占位', JSON.stringify(zh).slice(0, 60) + ' → ' + JSON.stringify(v).slice(0, 60) + '：占位 {' + ph(zh) + '} ≠ {' + ph(v) + '}');
  if (tags(zh) !== tags(v)) err('占位', JSON.stringify(zh).slice(0, 60) + ' → ' + JSON.stringify(v).slice(0, 60) + '：标签不一致');
  if (/[\u3400-\u9fff\u3000-\u303f\uff01-\uff5e]/.test(v.replace(/中文/g, '')) && !KEEP.has(zh)) err('汉字', JSON.stringify(zh).slice(0, 60) + ' → ' + JSON.stringify(v).slice(0, 80));
  for (const re of AVOID) if (re.test(v)) err('避用', JSON.stringify(v).slice(0, 80) + ' 里有 ' + re);
  const plain = zh.replace(/<[^>]*>/g, '');
  for (const [term, ens] of TERMS) {
    if ([...term].length < 2 || !plain.includes(term)) continue;
    // 更长的术语已经覆盖了这个词（「轮回层级」里的「层级」）就不另算
    if (TERMS.some(([t2]) => t2 !== term && t2.includes(term) && plain.includes(t2))) continue;
    const lv = v.toLowerCase();
    if (!ens.some((e) => lv.includes(e.toLowerCase()))) termHit.push(term + ' → ' + ens[0] + '：' + JSON.stringify(zh).slice(0, 50) + ' → ' + JSON.stringify(v).slice(0, 70));
  }
}
for (const d of dup) err('重复', '同一个键两份英文不一样：' + d);

// 多余
const stale = [];
for (const k of dict.keys()) {
  const base = k.split('@@')[0];
  if (wrapped.has(k) || wrapped.has(base) || allLits.has(base) || html.has(base)) continue;
  if (/^[A-Z_]+(\.\w+)+$/.test(base)) continue; // 数据路径键（'SKILLS.ember.name'）
  stale.push(k);
}

// ---------- 输出 ----------
const byKind = {};
for (const [k] of errors) byKind[k] = (byKind[k] || 0) + 1;
console.log('英文表：' + dictFiles.join(' ') + '，' + dict.size + ' 条');
console.log('包好的键：' + wrapped.size + '（其中 index.html ' + html.size + '）');
console.log('翻完的节里漏包：' + unwrappedDone + '；数据表缺词：' + walkedMiss);
console.log('错误：' + (errors.length ? Object.entries(byKind).map(([k, n]) => k + ' ' + n).join('，') : '无'));
console.log('提示：术语不一致 ' + termHit.length + '，英文表里多余 ' + stale.length);
if (!args.has('--quiet')) {
  for (const [k, m] of errors.slice(0, 200)) console.log('  [' + k + '] ' + m);
  if (errors.length > 200) console.log('  …还有 ' + (errors.length - 200) + ' 条');
  if (stale.length) console.log('  [多余] ' + stale.slice(0, 20).map((s) => JSON.stringify(s).slice(0, 40)).join(' '));
}
if (args.has('--glossary')) for (const t of termHit) console.log('  [术语] ' + t);
if (args.has('--files')) {
  console.log('还没包的给玩家看的字面量（全仓库）：');
  for (const [f, n] of perFile.sort((a, b) => b[1] - a[1])) if (n) console.log('  ' + f.padEnd(22) + String(n).padStart(6));
}
if (args.has('--todo')) for (const [k] of todo) console.log('    ' + JSON.stringify(k) + ": '',");
process.exit(errors.length ? 1 : 0);
