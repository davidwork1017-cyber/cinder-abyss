// lang-en：中文界面和 main 逐字一样（docs/i18n.md「测试」）。
//   node test/zh-snapshot.mjs [--base <git 引用>] [--out <目录>] [--self]
// 把 <git 引用>（默认 origin/main）的文件导出到一个临时目录、另起一个本地服务，同一个种子、同样的存档，两边各开一个 Chrome，
// 走一遍 test/i18n-screens.mjs 的画面（第 1 列火车的 + 背包以外的几个面板），每个画面记下：
//   看得见的元素（标签、id、class、自己的文字、aria-label / title / placeholder / alt）；
//   这一段时间里 2D 画布上画过的字。
// 两边逐行比，有不同就列出来、退出码 1。--self：两边都用 <git 引用>（量这个检查本身的噪声，应该是 0）。
// 要开浏览器：在槽位里跑（cc-slot pool <名字> smoke -- node test/zh-snapshot.mjs）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { launch } from './harness.mjs';
import { serve, ROOT } from './serve.mjs';
import { pageInit, SCREENS, MORE_SCREENS, seedSave, readyFn, frames, settleAnims, settleSelfTest } from './i18n-screens.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const BASE = arg('--base', 'origin/main');
const OUT = arg('--out', '');
const SELF = argv.includes('--self');

// 导出 <git 引用> 的文件（git archive，不碰任何工作区）
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zh-snapshot-'));
execSync('git archive --format=tar ' + JSON.stringify(BASE) + ' | tar -x -C ' + JSON.stringify(tmp), { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], shell: '/bin/bash' });
const baseRev = execSync('git rev-parse --short ' + JSON.stringify(BASE), { cwd: ROOT }).toString().trim();
const headRev = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
const dirty = execSync('git status --porcelain --untracked-files=no', { cwd: ROOT }).toString().trim() ? '+改动' : '';
const servers = [];
async function urlFor(root) {
  const { server, url } = await serve({ root });
  server.unref();
  servers.push(server);
  return url + 'index.html';
}

// 看得见的元素一行一个：标签#id.class「自己的文字」[属性]
function domSnap() {
  const out = [];
  const vis = (e) => {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    // display: contents 自己没有框（getClientRects 是空的），子元素照常画出来：不能当成看不见、把整棵子树跳过（择印卡的 .sk-foot 就是这样漏掉了数值和「可掉」）
    return cs.display === 'contents' || !!e.getClientRects().length;
  };
  const walk = (e, d) => {
    if (e.nodeType !== 1 || /^(SCRIPT|STYLE|CANVAS|svg)$/i.test(e.tagName) || !vis(e)) return;
    const own = Array.from(e.childNodes).filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).filter(Boolean).join(' ');
    const attrs = ['aria-label', 'title', 'placeholder', 'alt'].map((a) => (e.hasAttribute(a) ? a + '=' + e.getAttribute(a) : '')).filter(Boolean).join(' ');
    const cls = typeof e.className === 'string' ? e.className.trim().split(/\s+/).filter(Boolean).sort().join('.') : '';
    if (own || attrs || e.id) out.push(' '.repeat(Math.min(d, 20)) + e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (cls ? '.' + cls : '') + (own ? '「' + own + '」' : '') + (attrs ? ' [' + attrs + ']' : ''));
    for (const c of e.children) walk(c, d + 1);
  };
  walk(document.body, 0);
  return out;
}

// 「hud」到「savebar」这几个画面里有两样东西按真实时间自己出来、自己收：区域卡（约 0.6 秒后淡入，再 0.5 秒出第二行，共 4 秒）和新手提示卡（亮 6～8 秒）。
// 抓取的时刻正好落在第二行刚要亮、提示卡刚要收的边上，两边差几帧就对不上。所以把它们停在固定的样子再比，字照旧逐字比：
//   区域卡：等游戏自己把这张卡放出来（字是游戏写进去的），跳过、等它收完（此后游戏不再碰它），再把「全出来了」的 class 加回去，就一直停着；离开 hud 时拿掉；
//   提示卡：等游戏自己挑出第一条提示，用 G.ui.coachPreview 把同一条摆住（不计时），一直到 savebar；到「背包」放开，__itemKit 照旧不让它再出。
// 等不到就报错（画面算进不去），不悄悄放行。
const COACH_PINNED = new Set(['hud', 'pause', 'pause-settings', 'pause-controls', 'death', 'savebar']);
async function pinHud(page) {
  await page.evaluate(async () => {
    const until = async (what, ok) => {
      const t0 = performance.now();
      while (!ok()) {
        if (performance.now() - t0 > 30000) throw new Error('pinHud：30 秒没等到' + what + '：' + JSON.stringify({ narr: G.ui.narr(), hint: G.ui.hints().current }));
        await new Promise((r) => requestAnimationFrame(r));
      }
    };
    await until('新手提示', () => G.ui.hints().current);
    const hint = (window.__coachPin = G.ui.hints().current);
    G.ui.coachPreview(hint);
    await until('区域卡', () => G.ui.narr().on && G.ui.narr().id.startsWith('a.'));
    G.ui.narrSkip();
    await until('区域卡收完', () => !G.ui.narr().on && !G.ui.narr().queued.length);
    const narr = document.getElementById('narr');
    narr.classList.add('show', 'on', 'l2');
    // 换画面都先走 __lr：拿掉区域卡；它会收起摆着的提示卡，还要留着的话当场再摆上（中间不隔帧，别的提示插不进来）
    const lr = window.__lr;
    window.__lr = (game) => {
      narr.classList.remove('show', 'on', 'l2');
      lr(game);
      if (window.__coachPin) G.ui.coachPreview(window.__coachPin);
    };
  });
}

async function snapAll(url, tag) {
  const { browser, page, errors } = await launch({ width: 1366, height: 768, title: true, seed: 'zh-snapshot', url });
  const res = {};
  try {
    console.log('settleAnims 自检 ok（' + (await settleSelfTest(page)) + ' ms）');
    await page.addInitScript(pageInit);
    await page.waitForFunction(readyFn, null, { timeout: 120000 });
    await page.evaluate(seedSave);
    await page.goto(url); // 不带 ?lang：默认的中文（带了参数会亮出「语言」一行和切换键，那是有意的）
    await page.waitForFunction(readyFn, null, { timeout: 120000 });
    await page.evaluate(() => G.debug.hold(true));
    for (const S of [...SCREENS.filter((s) => !s.touch && s.snap !== false), ...MORE_SCREENS]) { // snap: false = 要用分支才有的测试钩子（新手提示卡），main 上摆不出来
      try {
        if (!COACH_PINNED.has(S.id)) await page.evaluate(() => (window.__coachPin = ''));
        await page.evaluate(S.go);
        // 开场故事几屏之后的画面：等故事真的收完（G.ui.storyOn 变假）再拍，不然会拍到还在淡出的故事层（buff-bar 撞到过）。老版本没有这个钩子就不等
        if (!S.id.startsWith('story-')) await page.waitForFunction(() => !(G.ui.storyOn && G.ui.storyOn()), null, { timeout: 60000 });
        if (S.id === 'hud') await pinHud(page);
        await frames(page, 4);
        await settleAnims(page);
        await page.evaluate(() => window.__canvasText.clear());
        await frames(page, 8);
        res[S.id] = { dom: await page.evaluate(domSnap), canvas: (await page.evaluate(() => [...window.__canvasText])).sort() };
        if (OUT) await page.screenshot({ path: path.join(OUT, 'zh-' + tag + '-' + S.id + '.png') });
      } catch (e) {
        res[S.id] = { err: String(e && e.message ? e.message : e).split('\n')[0].slice(0, 200) };
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return { res, errors };
}

if (OUT) fs.mkdirSync(OUT, { recursive: true });
let code = 0;
try {
  const baseUrl = await urlFor(tmp);
  const headUrl = SELF ? await urlFor(tmp) : await urlFor(ROOT);
  const A = await snapAll(baseUrl, 'base');
  const B = await snapAll(headUrl, SELF ? 'base2' : 'head');
  const bad = [];
  let lines = 0;
  for (const id of Object.keys(A.res)) {
    const a = A.res[id], b = B.res[id] || {};
    if (a.err || b.err) {
      bad.push(id + '：进不去画面（' + (a.err || 'ok') + ' / ' + (b.err || 'ok') + '）');
      continue;
    }
    lines += a.dom.length;
    const diff = [];
    const n = Math.max(a.dom.length, b.dom.length);
    for (let i = 0; i < n && diff.length < 6; i++) if (a.dom[i] !== b.dom[i]) diff.push('第 ' + (i + 1) + ' 行 main「' + (a.dom[i] || '（无）').trim().slice(0, 120) + '」 ≠ 分支「' + (b.dom[i] || '（无）').trim().slice(0, 120) + '」');
    if (diff.length) bad.push(id + ' DOM ' + a.dom.length + '/' + b.dom.length + ' 行：' + diff.join(' ｜ '));
    const ca = a.canvas.join('\n'), cb = b.canvas.join('\n');
    if (ca !== cb) {
      const onlyA = a.canvas.filter((s) => !b.canvas.includes(s)), onlyB = b.canvas.filter((s) => !a.canvas.includes(s));
      bad.push(id + ' 画布的字不一样：只在 main ' + JSON.stringify(onlyA.slice(0, 6)) + '，只在分支 ' + JSON.stringify(onlyB.slice(0, 6)));
    }
  }
  for (const [t, e] of [['main', A.errors], ['分支', B.errors]]) if (e.length) bad.push(t + ' 页面错误：' + e.slice(0, 3).join(' ｜ '));
  console.log('zh-snapshot：main ' + baseRev + (SELF ? '（自检：两边都是它）' : ' vs 分支 ' + headRev + dirty) + '，' + Object.keys(A.res).length + ' 个画面，' + lines + ' 行 DOM');
  if (bad.length) {
    code = 1;
    console.log('FAIL ' + bad.length);
    for (const b of bad) console.log('  ' + b);
  } else console.log('PASS：中文界面逐字一样');
} finally {
  for (const s of servers) s.close();
  if (tmp.startsWith(path.join(os.tmpdir(), 'zh-snapshot-'))) fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);
