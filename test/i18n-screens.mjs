// lang-en 的画面表和页面里跑的小工具，给 test/i18n-leak.mjs（漏翻 + 英文布局）和 test/zh-snapshot.mjs（中文和 main 逐字一样）共用。

// 每一页导航前装上（addInitScript）：
//   window.__cjkCanvas：2D 画布上 fillText / strokeText 画过的带汉字的字（每个画面开始时清空）；
//   window.__canvasText：画过的所有字（zh-snapshot 比对用）；
//   window.__lr(game)：画面之间复位（活过来、关掉开场故事 / 暂停 / 面板 / 开场卡 / 存档条 / 触屏提示卡；game = true 时离开标题画面）
export function pageInit() {
  const re = /[㐀-鿿]/;
  window.__cjkCanvas = new Map();
  window.__canvasText = new Set();
  for (const fn of ['fillText', 'strokeText']) {
    const P = CanvasRenderingContext2D.prototype, f = P[fn];
    P[fn] = function (t) {
      if (typeof t === 'string') {
        if (re.test(t)) window.__cjkCanvas.set(t, (window.__cjkCanvas.get(t) || 0) + 1);
        if (window.__canvasText.size < 5000) window.__canvasText.add(t);
      }
      return f.apply(this, arguments);
    };
  }
  window.__lr = (game) => {
    if (G.player && G.player.dead) Object.assign(G.player, { dead: false, deadT: 0 });
    if (G.ui.storyOn()) document.querySelector('.st-skip').click();
    if (G.ui.paused()) document.querySelector('#pause [data-tact="resume"]').click();
    G.ui.close();
    if (G.ui.saveBarKind()) G.ui.saveBar(null);
    const h = document.getElementById('t-hint');
    if (h) h.classList.remove('on');
    if (game && G.ui.titleOn()) G.ui.hideTitle();
    G.ui.close();
  };
  // —— items (train 2) ——
  // 物品画面用的一套东西（只放一次）：掷骰子时把 Math.random 换成固定种子，中文 / 英文、main / 分支拿到的物品一样。
  // 只用 main 也有的接口（zh-snapshot 两边都跑它）。最长的魔法名：雷殛的影羽猎弓·嗜血（英文 Thunderstruck Shadowfeather Hunting Bow of the Leech）
  window.__itemKit = () => {
    const S = G.save, KEY = 'i18n-item-kit';
    const R = Math.random;
    const seeded = (sd, fn) => {
      Math.random = () => ((sd = (Math.imul(sd, 1103515245) + 12345) >>> 0) / 4294967296);
      try {
        return fn();
      } finally {
        Math.random = R;
      }
    };
    let kit = window.__kit && S.bag.includes(window.__kit.long) ? window.__kit : null;
    if (!kit) {
      // 换语言重新载入后：存档里已经有这套东西了（按 uid 找回来），不再加一套
      const prev = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (prev) {
        const back = {};
        for (const k of Object.keys(prev)) back[k] = prev[k] ? S.bag.find((x) => x.uid === prev[k]) || null : null;
        if (back.long) kit = back;
      }
    }
    if (!kit) {
      kit = seeded(20261204, () => {
        let long = null;
        for (let i = 0; i < 20000 && !long; i++) {
          const it = G.rollItem(40, 1, 'weapon', 10);
          if (it.affixes.map((a) => a.id).sort().join() === 'incLight,lifeOnKill') long = it;
        }
        if (!long) long = G.rollItem(40, 1, 'weapon', 10);
        const k = { long, rare: G.rollItem(9, 2, 'weapon'), rareArm: G.rollItem(9, 2, 'body'), magic: G.rollItem(9, 1, 'ring'), normal: G.rollItem(9, 0, 'boots') };
        k.uq = G.rollUnique(Object.keys(G.UNIQUES)[0], 30, 0.6);
        k.rq = G.RELICS && G.rollRelic ? G.rollRelic(Object.keys(G.RELICS)[0], 30, 0.6) : null;
        const stash = [G.rollItem(9, 2, 'helm'), G.rollItem(9, 1, 'gloves')];
        for (const it of [k.long, k.rare, k.rareArm, k.magic, k.normal, k.uq, k.rq, ...stash]) if (it && S.bag.length < G.BAG_SIZE) S.bag.push(it);
        if (G.stash && G.stash.ok()) for (const it of stash) G.stash.put(it);
        return k;
      });
      for (const id of Object.keys(G.CURRENCY)) S.cur[id] = Math.max(S.cur[id] || 0, 3);
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(kit).map(([k, it]) => [k, it ? it.uid : null]))));
      G.persist();
    }
    window.__kit = kit;
    // 拾烬客的货架不进存档：每次载入用自己的种子重掷，两种语言一样
    if (!G.state.trader || !G.state.trader.stock) seeded(1204, () => G.traderOpen({ level: 28 }));
    // 情境提示按真实时间出，物品画面里会随机冒出来：点掉亮着的那条（和玩家点一下一样），这一页之后不再出（不改存档）
    const co = document.getElementById('coach');
    if (co && co.classList.contains('on')) co.click();
    if (G.ui.hintsGap) G.ui.hintsGap(1e9);
    G.ui.close();
    G.computeStats();
    return kit;
  };
  window.__cell = (it) => document.querySelector('#panel-win [data-item="' + it.uid + '"]');
  // 桌面：悬停提示；触屏：点一下出卡片
  window.__itemTip = (k) => {
    const kit = __itemKit();
    G.ui.open('inv');
    const c = __cell(kit[k]);
    if (G.touch && G.touch.on) c.click();
    else G.ui.tipAt(c);
  };
}

// 第 1 列火车的画面。go：进到这个画面（page.evaluate 里跑）；roots / head：给 uiLayoutCheck 的范围；touch：只在触屏跑
export const SCREENS = [
  { id: 'title', roots: '#title', head: '#title .t-main', go: () => { __lr(); G.ui.showTitle(true); } },
  { id: 'title-settings', roots: '#title', head: '#title .m-head', go: () => { __lr(); G.ui.showTitle(true); document.querySelector('#title [data-tact="settings"]').click(); } },
  { id: 'title-controls', roots: '#title', head: '#title .m-head', go: () => { __lr(); G.ui.showTitle(true); document.querySelector('#title [data-tact="help"]').click(); } },
  { id: 'title-credits', roots: '#title', head: '#title .m-head', go: () => { __lr(); G.ui.showTitle(true); document.querySelector('#title [data-tact="credits"]').click(); } },
  { id: 'title-chars', roots: '#title', head: '#title .m-head', go: () => { __lr(); G.ui.showTitle(true); document.querySelector('#title [data-tact="chars"]').click(); } },
  { id: 'intro', roots: '#intro', head: '#intro .intro-sub', go: () => { __lr(true); G.ui.showIntro(); } },
  { id: 'hud', roots: '#hud, #touch', head: '#zone', go: () => { __lr(true); } },
  { id: 'touch-hint', touch: true, roots: '#t-hint', head: '#t-hint .th-title', go: () => { __lr(true); document.getElementById('t-hint').classList.add('on'); } },
  { id: 'pause', roots: '#pause', head: '#pause .m-head', go: () => { __lr(true); G.ui.pause(); } },
  { id: 'pause-settings', roots: '#pause', head: '#pause .m-head', go: () => { __lr(true); G.ui.pause(); document.querySelector('#pause [data-tact="settings"]').click(); } },
  { id: 'pause-controls', roots: '#pause', head: '#pause .m-head', go: () => { __lr(true); G.ui.pause(); document.querySelector('#pause [data-tact="help"]').click(); } },
  { id: 'death', roots: '#death', head: '#death', go: () => { __lr(true); G.player.dead = true; G.player.deadT = 1e9; } },
  { id: 'savebar', roots: '#save-bar', head: '#zone', go: () => { __lr(true); G.ui.saveBar('fail'); } },
  { id: 'bag', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('inv'); } },
  // —— items (train 2) ——
  { id: 'item-long', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __itemTip('long'); } },
  { id: 'item-rare', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __itemTip('rare'); } },
  { id: 'item-unique', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __itemTip('uq'); } },
  { id: 'item-relic', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __itemTip('rq'); } },
  { id: 'item-cur', desk: true, roots: '#panel-win, #tip', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('inv'); G.ui.tipAt(document.querySelector('#panel-win [data-tip^="cur:"]')); } },
  { id: 'stash', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('stash'); } },
  { id: 'trader', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('trader'); } },
  { id: 'trader-gamble', touch: true, roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('trader'); document.querySelector('[data-act="trd-view"][data-v="gmb"]').click(); } },
  { id: 'trader-sell', touch: true, roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('trader'); document.querySelector('[data-act="trd-view"][data-v="sell"]').click(); } },
  { id: 'trader-card', touch: true, roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('trader'); document.querySelector('.trd-row[data-act="trd-card"]').click(); } },
  { id: 'char', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('char'); } },
  { id: 'codex', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('char', 'codex'); } },
  { id: 'loot', roots: '#hud', head: '#zone', go: () => {
    __lr(true);
    const kit = __itemKit(), P = G.player;
    if (!G.state.loot.some((l) => l.data === kit.rareArm)) {
      G.spawnLoot('item', kit.rareArm, P.x + 2, P.z + 1);
      G.spawnLoot('item', kit.uq, P.x - 2, P.z + 1);
      G.spawnLoot('cur', Object.keys(G.CURRENCY)[0], P.x, P.z + 2.5);
    }
  } },
  { id: 'help', roots: '#panel-win', head: '#panel-head', go: () => { __lr(true); G.ui.open('help'); } },
];
// zh-snapshot 另外比的面板（第 2、3 列火车的内容，中文一样也要逐字不变）
export const MORE_SCREENS = [
  // stash / char 进了上面的 SCREENS（列车 2，物品）
  { id: 'skills', go: () => { __lr(true); G.ui.open('skills'); } },
  { id: 'tree', go: () => { __lr(true); G.ui.open('tree'); } },
  { id: 'map', go: () => { __lr(true); G.ui.open('map'); } },
];

// 角色存档：一个 7 级的夜猎（「角色」页有一张卡、标题画面有「继续游戏」），开场故事看过、触屏提示卡看过；写好以后要重载
export function seedSave() {
  const x = G.newClassSave('hunt');
  x.level = 7;
  x.seenHelp = x.seenStory = true;
  localStorage.setItem('cinder-abyss-save-v1', JSON.stringify(x));
  if (G.touch && G.touch.keys) localStorage.setItem(G.touch.keys.HINT_KEY, '1');
}
export const readyFn = () => window.G && G.ui && G.state && G.state.zone && G.player && G.player.ent && document.getElementById('title').classList.contains('ready');

export async function frames(page, n) {
  await page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
}
export async function settleAnims(page) {
  await page.evaluate(async () => {
    for (const a of document.getAnimations()) if (a.effect && a.effect.getComputedTiming().iterations !== Infinity) await a.finished.catch(() => {});
  });
}
