// lang-en 漏翻扫描 + 英文布局检查（docs/i18n.md「测试」）。
//   node test/i18n-leak.mjs [--out <目录>] [--only desk|touch|webkit] [--shots]
// 每个画面先在中文里量一遍、再在英文（?lang=en）里量一遍：
//   漏翻：英文画面上看得见的汉字（DOM 文字节点、aria-label / title、2D 画布上 fillText / strokeText 画的字），
//         减去 test/i18n-leak-allow.mjs 里登记的「后面几列火车才翻」的那些；多出来的算失败，登记了却不再出现的列出来（该删）。
//   布局：test/ui-layout.mjs 的 uiLayoutCheck（a–f）+ 被裁掉的文字（overflow 截断 / 省略号），英文每一类不能比中文多；
//         还有贴边的文字（中文离卡片左边有缩进、英文同一个元素贴到边上）。
// 尺寸：桌面 1366×768（Chrome）；触屏 844×390、667×375（Chrome 手机模拟）；旋转横屏主屏幕 App iPhone 17 Pro 874×402（WebKit，cw）。
// 要开浏览器：在槽位里跑（cc-slot pool <名字> smoke -- node test/i18n-leak.mjs）。有失败时退出码 1。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webkit } from 'playwright-core';
import { launch, GAME_URL } from './harness.mjs';
import { uiLayoutCheck } from './ui-layout.mjs';
import { MOBILE_DEFAULT, standaloneContext, launch as wkLaunch } from './devices.mjs';
import { ALLOW } from './i18n-leak-allow.mjs';
import { pageInit, SCREENS, seedSave, readyFn, frames, settleAnims } from './i18n-screens.mjs';

const ready = (page) => page.waitForFunction(readyFn, null, { timeout: 120000 });

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const OUT = arg('--out', path.join(os.tmpdir(), 'i18n-leak-' + process.pid));
const ONLY = arg('--only', '');
const SHOTS = argv.includes('--shots');
fs.mkdirSync(OUT, { recursive: true });

// ---------- 页面里跑的探针 ----------
// 看得见的汉字：文字节点（所在元素看得见、在视口里）、aria-label / title / placeholder，加上画布上画过的
function leakProbe() {
  const re = /[㐀-鿿]/;
  const out = new Set();
  const vis = (e) => {
    for (let p = e; p && p.nodeType === 1; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    }
    const r = e.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    const v = n.nodeValue.trim();
    if (!v || !re.test(v)) continue;
    const el = n.parentElement;
    if (!el || el.closest('script,style') || !vis(el)) continue;
    out.add('dom:' + v.replace(/\s+/g, ' '));
  }
  for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
    if (!vis(el)) continue;
    for (const a of ['aria-label', 'title', 'placeholder']) {
      const v = el.getAttribute(a);
      if (v && re.test(v)) out.add('attr:' + v.trim());
    }
  }
  for (const k of (window.__cjkCanvas || new Map()).keys()) out.add('canvas:' + k.trim());
  return [...out];
}
// 被裁掉的文字：自己有文字、overflow 不是 visible、内容比盒子宽（或高，多行省略）
function clipProbe(roots) {
  const out = [];
  const els = new Set();
  for (const s of roots.split(',')) for (const r of document.querySelectorAll(s.trim())) for (const e of [r, ...r.querySelectorAll('*')]) els.add(e);
  for (const e of els) {
    if (!Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || !e.getClientRects().length) continue;
    const clipX = /(hidden|clip|auto|scroll)/.test(cs.overflowX) || cs.textOverflow === 'ellipsis';
    const clipY = /(hidden|clip)/.test(cs.overflowY) || cs.webkitLineClamp !== 'none';
    if ((clipX && e.scrollWidth > e.clientWidth + 1) || (clipY && e.scrollHeight > e.clientHeight + 2 && !e.hasAttribute('data-list')))
      out.push((e.id ? '#' + e.id : '') + (typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/)[0] : '') + '「' + e.textContent.trim().slice(0, 16) + '」');
  }
  return out;
}

// 贴边的文字：自己有文字的块，内容区左边离最近一个有底色 / 左边框的祖先（卡片、格子）的内边多远。
// 按布局量（offsetLeft，不受旋转横屏的 transform 影响），同一个元素路径取最小值。中文缩进着（≥ 4 px）、英文贴边（< 2 px）算英文布局差：
// 英文样式改了别人的内边距（比如 .arm 撞上 .ic-line.arm，护甲一行贴到卡片边上）
function edgeProbe(roots) {
  const out = {};
  const els = new Set();
  for (const s of roots.split(',')) for (const r of document.querySelectorAll(s.trim())) for (const e of [r, ...r.querySelectorAll('*')]) els.add(e);
  const X = (el) => {
    let x = 0;
    for (let n = el; n; n = n.offsetParent) x += n.offsetLeft + (n !== el ? n.clientLeft : 0);
    return x;
  };
  const boxed = (el) => {
    const cs = getComputedStyle(el);
    return (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') || cs.backgroundImage !== 'none' || parseFloat(cs.borderLeftWidth) > 0;
  };
  const name = (el) => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '');
  for (const e of els) {
    if (!(e instanceof HTMLElement) || !Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.display.startsWith('inline') || cs.visibility === 'hidden' || !e.getClientRects().length || cs.position === 'fixed') continue;
    if (cs.textAlign === 'center' || cs.textAlign === 'right' || cs.textAlign === 'end') continue;
    let b = e.parentElement;
    while (b && b !== document.body && !boxed(b)) b = b.parentElement;
    if (!b || b === document.body) continue;
    const inset = X(e) + e.clientLeft + parseFloat(cs.paddingLeft) - (X(b) + b.clientLeft);
    let key = name(e);
    for (let n = e.parentElement, i = 0; n && i < 2; n = n.parentElement, i++) key = name(n) + ' > ' + key;
    const v = { inset: Math.round(inset * 10) / 10, s: key + '「' + e.textContent.trim().slice(0, 16) + '」' };
    if (!out[key] || v.inset < out[key].inset) out[key] = v;
  }
  return out;
}

const CONFIGS = [
  { id: 'desk-1366x768', kind: 'desk', open: () => launch({ width: 1366, height: 768, title: true }) },
  { id: 'touch-844x390', kind: 'touch', open: () => launch({ width: 844, height: 390, title: true, mobile: { scale: 3 } }) },
  { id: 'touch-667x375', kind: 'touch', open: () => launch({ width: 667, height: 375, title: true, mobile: { scale: 2 } }) },
  { id: 'webkit-874x402-rot', kind: 'webkit' },
];

const allowHit = new Set();
function allowed(screen, s) {
  for (const [i, a] of ALLOW.entries()) {
    if (a.screens && !a.screens.includes(screen)) continue;
    if (typeof a.m === 'string' ? a.m === s : a.m.test(s)) {
      allowHit.add(i);
      return true;
    }
  }
  return false;
}

// 一种语言跑完所有画面：返回 { 画面: { leak, lay, clip } }
async function runLang(page, cfg, lang) {
  const res = {};
  const touch = cfg.kind !== 'desk';
  for (const S of SCREENS) {
    if (S.touch && !touch) continue;
    if (S.desk && touch) continue;
    try {
      await page.evaluate(S.go);
      await frames(page, 4);
      await settleAnims(page);
      await page.evaluate(() => window.__cjkCanvas && window.__cjkCanvas.clear());
      await frames(page, 12);
      const leak = await page.evaluate(leakProbe);
      const lay = await page.evaluate(uiLayoutCheck, { touch, roots: S.roots, head: S.head, max: 4 });
      const clip = await page.evaluate(clipProbe, S.roots);
      const edge = await page.evaluate(edgeProbe, S.roots);
      res[S.id] = { leak, lay: Object.fromEntries(Object.entries(lay.res || {}).map(([k, v]) => [k, v.n])), layS: lay.res || {}, clip, edge };
      if (SHOTS) await page.screenshot({ path: path.join(OUT, cfg.id + '-' + S.id + '-' + lang + '.png') });
    } catch (e) {
      res[S.id] = { err: String(e && e.message ? e.message : e).split('\n')[0].slice(0, 200) };
    }
  }
  await page.evaluate(() => __lr(true)).catch(() => {});
  return res;
}

const bad = [];
const report = {};
for (const cfg of CONFIGS) {
  if (ONLY && cfg.kind !== ONLY) continue;
  let browser, page, ctx;
  const errors = [];
  try {
    if (cfg.kind === 'webkit') {
      browser = await webkit.launch({ headless: true, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
      ctx = await standaloneContext(browser, MOBILE_DEFAULT, { rot: 'cw' });
      await ctx.addInitScript(pageInit);
      page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e.message)));
      await wkLaunch(page, MOBILE_DEFAULT, async () => { await page.goto(GAME_URL + '?lang=zh'); await ready(page); });
    } else {
      ({ browser, page } = await cfg.open());
      await page.addInitScript(pageInit);
      page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e.message)));
      await page.goto(GAME_URL + '?lang=zh');
      await ready(page);
    }
    page.on('response', (r) => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
    await page.evaluate(seedSave);
    const go = async (lang) => {
      const f = async () => { await page.goto(GAME_URL + '?lang=' + lang); await ready(page); };
      if (cfg.kind === 'webkit') await wkLaunch(page, MOBILE_DEFAULT, f);
      else await f();
    };
    await go('zh');
    const zh = await runLang(page, cfg, 'zh');
    await go('en');
    const en = await runLang(page, cfg, 'en');
    const lang = await page.evaluate(() => G.lang);
    if (lang !== 'en') bad.push(cfg.id + '：?lang=en 之后 G.lang = ' + lang);
    const rows = {};
    for (const id of Object.keys(en)) {
      const a = zh[id] || {}, b = en[id];
      if (b.err || a.err) {
        bad.push(cfg.id + ' ' + id + '：进不去画面（zh ' + (a.err || 'ok') + ' / en ' + (b.err || 'ok') + '）');
        continue;
      }
      const leak = b.leak.filter((s) => !allowed(id, s));
      const worse = Object.keys(b.lay).filter((k) => (b.lay[k] || 0) > (a.lay[k] || 0)).map((k) => k + ' ' + (a.lay[k] || 0) + '→' + b.lay[k] + '（' + (b.layS[k].s || []).join('；') + '）');
      const clip = b.clip.length > a.clip.length ? b.clip : [];
      const flush = Object.keys(b.edge || {}).filter((k) => a.edge && a.edge[k] && a.edge[k].inset >= 4 && b.edge[k].inset < 2).map((k) => b.edge[k].s + ' ' + a.edge[k].inset + '→' + b.edge[k].inset + ' px');
      rows[id] = { leakAll: b.leak.length, leak, worse, clip, zhClip: a.clip.length, flush };
      if (leak.length) bad.push(cfg.id + ' ' + id + ' 漏翻 ' + leak.length + '：' + leak.slice(0, 6).join(' ｜ '));
      if (worse.length) bad.push(cfg.id + ' ' + id + ' 英文布局比中文差：' + worse.join('；'));
      if (flush.length) bad.push(cfg.id + ' ' + id + ' 英文文字贴边（中文有缩进）' + flush.length + '：' + flush.slice(0, 4).join(' ｜ '));
      if (clip.length) bad.push(cfg.id + ' ' + id + ' 英文文字被裁 ' + clip.length + '（中文 ' + a.clip.length + '）：' + clip.slice(0, 4).join(' '));
    }
    if (errors.length) bad.push(cfg.id + ' 页面错误：' + errors.slice(0, 3).join(' ｜ '));
    report[cfg.id] = rows;
    console.log(cfg.id + '：' + Object.entries(rows).map(([k, r]) => k + ' ' + r.leakAll + '/' + r.leak.length + (r.worse.length ? ' 布局✗' : '') + (r.clip.length ? ' 裁✗' : '') + (r.flush.length ? ' 贴边✗' : '')).join('，'));
  } catch (e) {
    bad.push(cfg.id + '：' + String(e && e.message ? e.message : e).split('\n')[0]);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
const stale = ALLOW.map((a, i) => (allowHit.has(i) || ONLY ? null : String(a.m) + (a.why ? '（' + a.why + '）' : ''))).filter(Boolean);
fs.writeFileSync(path.join(OUT, 'i18n-leak.json'), JSON.stringify({ report, bad, stale }, null, 1));
console.log('（每个画面：看得见的汉字 / 其中没登记的；明细 ' + path.join(OUT, 'i18n-leak.json') + '）');
if (stale.length) console.log('登记了但这次没出现（该从 test/i18n-leak-allow.mjs 删掉）：' + stale.join(' ｜ '));
if (bad.length) {
  console.log('FAIL ' + bad.length);
  for (const b of bad) console.log('  ' + b);
  process.exit(1);
}
console.log('PASS');
process.exit(0);
