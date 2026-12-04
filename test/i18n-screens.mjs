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
  { id: 'bag', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); G.ui.open('inv'); } },
  { id: 'help', roots: '#panel-win', head: '#panel-head', go: () => { __lr(true); G.ui.open('help'); } },
];
// zh-snapshot 另外比的面板（第 2、3 列火车的内容，中文一样也要逐字不变）
export const MORE_SCREENS = [
  { id: 'stash', go: () => { __lr(true); G.ui.open('stash'); } },
  { id: 'char', go: () => { __lr(true); G.ui.open('char'); } },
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
