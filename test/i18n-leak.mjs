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
import { pageInit, SCREENS, seedSave, readyFn, frames, settleAnims, settleSelfTest } from './i18n-screens.mjs';

const ready = (page) => page.waitForFunction(readyFn, null, { timeout: 120000 });

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const OUT = arg('--out', path.join(os.tmpdir(), 'i18n-leak-' + process.pid));
const ONLY = arg('--only', '');
const SHOTS = argv.includes('--shots');
fs.mkdirSync(OUT, { recursive: true });

// ---------- 页面里跑的探针 ----------
// 看得见的汉字：文字节点（所在元素看得见、在视口里）、aria-label / title / placeholder，加上画布上画过的。
// sel：只看这几块里面的（画面的 leak 字段，比如各页的 [?] 说明：页面本身归别的火车），这时不算画布
function leakProbe(sel) {
  const re = /[㐀-鿿]/;
  const out = new Set();
  const inRoot = (e) => !sel || !!(e && e.closest(sel));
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
    if (!el || el.closest('script,style') || !inRoot(el) || !vis(el)) continue;
    out.add('dom:' + v.replace(/\s+/g, ' '));
  }
  for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]')) {
    if (!inRoot(el) || !vis(el)) continue;
    for (const a of ['aria-label', 'title', 'placeholder']) {
      const v = el.getAttribute(a);
      if (v && re.test(v)) out.add('attr:' + v.trim());
    }
  }
  if (!sel) for (const k of (window.__cjkCanvas || new Map()).keys()) out.add('canvas:' + k.trim());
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

// 新手提示卡：每一条摆上去量一遍（触屏的提示卡最多 4 行、首领战里 2 行，多出来的被截掉）。返回被截掉的条目（id 或 id@boss）。
// calm 的提示只在身边没有醒着的敌人时出（ui.js inFight），首领战里出不来，不量 2 行
async function coachFit(page) {
  return page.evaluate(() => {
    if (!G.ui.coachPreview || !G.ui.hintTexts) return null;
    __lr(true);
    const out = [];
    const body = document.querySelector('#coach .co-body');
    const root = document.documentElement;
    const boss0 = root.classList.contains('t-boss');
    for (const h of G.ui.hintTexts()) {
      G.ui.coachPreview(h.id);
      for (const boss of h.calm ? [false] : [false, true]) {
        root.classList.toggle('t-boss', boss);
        if (body.scrollHeight > body.clientHeight + 2) out.push(h.id + (boss ? '@boss' : ''));
      }
    }
    root.classList.toggle('t-boss', boss0);
    G.ui.coachPreview(null);
    return out;
  });
}

// 开场故事的字幕：每一格停在字幕全出处量一遍。字出框、框出画面 / 窗口、压到「跳过」都算（返回出问题的格 id 和原因）
async function capFit(page) {
  return page.evaluate(async () => {
    if (!window.__story) return null;
    __lr(true);
    await __story(0);
    const out = [];
    const R = (e) => e.getBoundingClientRect();
    const vw = innerWidth, vh = innerHeight;
    for (const p of G.story.info().panels) {
      G.story.seek(p.t0 + p.dur - 1);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const cap = document.querySelector('#story .st-cap'), stage = document.querySelector('#story .st-stage') || cap.parentNode;
      const skip = document.querySelector('#story .st-skip');
      const c = R(cap), s = R(stage), why = [];
      for (const e of cap.querySelectorAll('p')) if (e.scrollWidth > e.clientWidth + 1 || R(e).right > c.right + 1) why.push('字出框');
      // 旋转横屏（WebKit 874×402 rot）：整页转了 90°，比的是转过之后的框，所以只比框和舞台、跳过键的相对位置
      if (!document.querySelector('#story.tall') && (c.left < s.left - 1 || c.right > s.right + 1 || c.top < s.top - 1 || c.bottom > s.bottom + 1)) why.push('框出画面');
      if (skip && skip.offsetParent) {
        const k = R(skip);
        if (c.left < k.right && c.right > k.left && c.top < k.bottom && c.bottom > k.top) why.push('压到跳过');
      }
      if (why.length) out.push(p.id + '（' + [...new Set(why)].join('、') + '）');
    }
    __lr(true);
    return out;
  });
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
  { id: 'desk-2560x1440', kind: 'desk', open: () => launch({ width: 2560, height: 1440, title: true }) }, // pc-ui：界面缩放 133%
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
      if (S.need && !(await page.evaluate((s) => !!document.querySelector(s), S.need))) throw new Error('没出来：' + S.need);
      const leak = await page.evaluate(leakProbe, S.leak || '');
      // scroll：画面里能滚的块（图鉴列表、长的帮助话题）一屏一屏滚到底，每屏都查漏翻（布局、裁字只看第一屏）
      if (S.scroll) {
        const n = await page.evaluate((roots) => {
          const els = [];
          for (const s of roots.split(',')) for (const r of document.querySelectorAll(s.trim())) for (const e of [r, ...r.querySelectorAll('*')]) {
            const cs = getComputedStyle(e);
            if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 4 && !els.includes(e)) els.push(e);
          }
          window.__scrollEls = els;
          return els.length;
        }, S.roots);
        for (let i = 0; i < n; i++) {
          for (let k = 1; k < 40; k++) {
            const more = await page.evaluate(([i, k]) => {
              const e = window.__scrollEls[i];
              const top = Math.min(k * Math.max(40, e.clientHeight - 24), e.scrollHeight - e.clientHeight);
              const moved = top > e.scrollTop;
              e.scrollTop = top;
              return moved;
            }, [i, k]);
            if (!more) break;
            await frames(page, 3);
            for (const s of await page.evaluate(leakProbe, S.leak || '')) if (!leak.includes(s)) leak.push(s);
          }
        }
        if (n) {
          await page.evaluate(() => { for (const e of window.__scrollEls) e.scrollTop = 0; });
          await frames(page, 3);
        }
      }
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
  res['coach-fit'] = { fit: await coachFit(page).catch((e) => ['err ' + String(e.message || e).slice(0, 80)]) };
  res['cap-fit'] = { fit: await capFit(page).catch((e) => ['err ' + String(e.message || e).slice(0, 80)]) };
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
    try {
      console.log(cfg.id + '：settleAnims 自检 ok（' + (await settleSelfTest(page.context())) + ' ms）');
    } catch (e) {
      bad.push(cfg.id + '：' + String(e && e.message ? e.message : e).split('\n')[0].slice(0, 200));
    }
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
    // 新手提示：每一条现在的写法（不用等它真的弹出来；触屏配置拿到的是触屏说法），去掉标签后不该有汉字
    const hints = await page.evaluate(() => (G.ui.hintTexts ? G.ui.hintTexts() : []));
    const hintLeak = hints.flatMap((h) => [h.html, h.panel].map((s) => String(s || '').replace(/<[^>]*>/g, '')).filter((s) => /[㐀-鿿]/.test(s)).map((s) => h.id + '：' + s.slice(0, 40)));
    if (!hints.length) bad.push(cfg.id + '：拿不到新手提示（G.ui.hintTexts）');
    if (hintLeak.length) bad.push(cfg.id + ' 新手提示漏翻 ' + hintLeak.length + '：' + hintLeak.slice(0, 4).join(' ｜ '));
    // 新角色第一次进游戏（seenStory / seenHelp 都没有）：离开标题画面后开场故事自己放起来，字幕、「跳过」、底下的提示都是英文
    await page.evaluate(() => {
      const x = G.newClassSave('hunt');
      x.seenHelp = x.seenStory = false;
      localStorage.setItem('cinder-abyss-save-v1', JSON.stringify(x));
    });
    await go('en');
    const fresh = await page.evaluate(async () => {
      if (window.__cjkCanvas) window.__cjkCanvas.clear();
      G.ui.hideTitle();
      for (let k = 0; k < 200 && !(G.story && G.story.active() && document.querySelector('#story.ready')); k++) await new Promise((r) => setTimeout(r, 50));
      if (!(G.story && G.story.active())) return null;
      G.story.pause(true);
      const p = G.story.info().panels[0];
      G.story.seek(p.t0 + p.dur - 1);
      return true;
    });
    let freshRow = null;
    if (!fresh) bad.push(cfg.id + '：新角色进游戏没有放开场故事');
    else {
      await frames(page, 6);
      const leak = (await page.evaluate(leakProbe, '')).filter((s) => !allowed('story-fresh', s));
      if (leak.length) bad.push(cfg.id + ' story-fresh 漏翻 ' + leak.length + '：' + leak.slice(0, 6).join(' ｜ '));
      if (SHOTS) await page.screenshot({ path: path.join(OUT, cfg.id + '-story-fresh-en.png') });
      freshRow = { leakAll: leak.length, leak, worse: [], clip: [], zhClip: 0, flush: [] };
    }
    const rows = {};
    {
      const a = (zh['coach-fit'] || {}).fit || [], b = (en['coach-fit'] || {}).fit;
      if (!b) bad.push(cfg.id + '：量不了新手提示卡（G.ui.coachPreview）');
      else {
        const worse = b.filter((x) => !a.includes(x));
        if (worse.length) bad.push(cfg.id + ' 新手提示卡英文被截（中文没截）：' + worse.join('、'));
        console.log(cfg.id + ' 提示卡被截：zh ' + (a.join('、') || '无') + ' / en ' + (b.join('、') || '无'));
      }
      delete zh['coach-fit'];
      delete en['coach-fit'];
    }
    {
      const a = (zh['cap-fit'] || {}).fit || [], b = (en['cap-fit'] || {}).fit;
      if (!b) bad.push(cfg.id + '：量不了开场故事字幕（__story）');
      else if (b.length) bad.push(cfg.id + ' 开场故事字幕英文放不下：' + b.join('、'));
      console.log(cfg.id + ' 故事字幕：zh ' + (a.join('、') || '都放得下') + ' / en ' + (b.join('、') || '都放得下'));
      delete zh['cap-fit'];
      delete en['cap-fit'];
    }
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
    if (freshRow) rows['story-fresh'] = freshRow;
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
