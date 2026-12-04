// lang-en：列出一个源文件里所有带汉字的字符串字面量（不含注释），并标上它在哪一节、是不是已经包好、是不是拼句子的一段。
// 「节」= 这一行往上最近的一个顶层定义（两格缩进的 function X / const X = / G.X = / ui.X = function），工具按节点名挑范围。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize, context, HAN } from './tokenize.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// 不是给玩家看的：控制台、报错、地形校验的原因、触屏的画面探针 / 开发信息
export const DEV_CALL = /^(console\.\w+|Error|TypeError|RangeError|why\.push|why\.concat|fail|fragmentShader\.replace)$/;
export const DEV_SECTION = /^(js\/touch\.js:(devInfo|PROBE_COLS|probePlace|canvasInfo)|js\/world\.js:(validateSpec|cTry)|js\/vfx\.js:toMerged|js\/score\.js:ZONES)$/;
// 只在中文界面用的（英文另有一套，在英文表的 rules 里）：触屏把鼠标说法改成触屏说法的正则和替换
export const ZH_ONLY = /^(js\/ui\.js:TOUCH_TXT_ZH|js\/touch\.js:(TXT_RULES|RMB_EQUIP|fixText))$/;
// 故意不翻的字面量：语言切换键上两种语言各写自己的名字
export const KEEP = new Set(['中文']);
const PUNCT = /[\u3000-\u303f\uff01-\uff5e]/;

export function sectionsOf(src) {
  const lines = src.split('\n'), s = [];
  lines.forEach((ln, i) => {
    const m = ln.match(/^  (?:G\.([A-Za-z_][\w.]*)\s*=|(?:async )?function (\w+)|const (\w+) =|let (\w+) =|(?:ui|G)\.(\w+) = function)/);
    if (m) s.push([i + 1, m[1] || m[2] || m[3] || m[4] || m[5]]);
  });
  return (line) => {
    let r = '(top)';
    for (const [l, nm] of s) {
      if (l <= line) r = nm;
      else break;
    }
    return r;
  };
}

// 拼在 HTML 里、但汉字部分自己就是完整一段的字面量：每一段汉字两边都夹着标签（'<b>删除这个角色</b><span>…</span>'）。
// 这种整条包进 G.T 不算拼碎句子（键里带着标签，英文要保留同样的标签，i18n-check 会核对）
export function selfContained(v) {
  const parts = v.split(/(<[^>]*>)/);
  let any = false;
  for (let i = 0; i < parts.length; i += 2) {
    if (!/[\u3400-\u9fff]/.test(parts[i])) continue;
    any = true;
    // 第一段可以是上一个字面量里没写完的标签的收尾（'">删除</button>'）：汉字前面有「>」就算夹住了
    if ((i === 0 && !/^[^\u3400-\u9fff<]*>/.test(parts[i])) || i === parts.length - 1) return false;
  }
  return any;
}

export function literals(file, src) {
  src = src === undefined ? fs.readFileSync(path.join(ROOT, file), 'utf8') : src;
  const toks = tokenize(src).filter((t) => t.t !== 'com');
  const sec = sectionsOf(src);
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    // 没有汉字、只有全角标点的（'{name}？'、'「{name}」'）只在包进 G.T / G.TF 时才算：英文里也得有它
    if (t.t !== 'str' || !(HAN.test(t.v) || PUNCT.test(t.v))) continue;
    const c = context(toks, k);
    if (!HAN.test(t.v) && !c.wrapped) continue;
    const pv = toks[k - 1] ? toks[k - 1].v : '', nv = toks[k + 1] ? toks[k + 1].v : '';
    const key = nv === ':' && (pv === '{' || pv === ',') && !(toks[k - 2] && toks[k - 2].v === '?');
    const caseLabel = pv === 'case';
    const section = sec(t.line);
    // G.T('…', 'ctx')：第二个实参是字面量就是上下文（键写成 '中文@@ctx'）
    const ctx = c.wrapped && toks[k + 1] && toks[k + 1].v === ',' && toks[k + 2] && toks[k + 2].t === 'str' && toks[k + 3] && toks[k + 3].v === ')' && toks[k - 2].v === 'T' ? toks[k + 2].v : null;
    out.push({
      file, line: t.line, s: t.s, e: t.e, q: t.q, v: t.v, sec: section, call: c.call, calls: c.calls, wrapped: c.wrapped, ctx, tf: c.wrapped && toks[k - 2].v === 'TF', composed: c.composed && !selfContained(t.v),
      key: key || caseLabel, dev: c.calls.some((x) => DEV_CALL.test(x)) || DEV_SECTION.test(file + ':' + section), keep: KEEP.has(t.v) || ZH_ONLY.test(file + ':' + section),
    });
  }
  return out;
}

// 源码里字符串字面量的原始写法 → 运行时的值（\n \t \uXXXX \' \" \\）
export function unescape(v) {
  return v.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (m, x) => {
    if (x[0] === 'u') return String.fromCodePoint(parseInt(x[1] === '{' ? x.slice(2, -1) : x.slice(1), 16));
    if (x[0] === 'x' && x.length === 3) return String.fromCharCode(parseInt(x.slice(1), 16));
    return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }[x] || x;
  });
}
