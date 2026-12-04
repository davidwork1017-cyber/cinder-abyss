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
  // 第 2 列火车·技能画面的存档状态（只改内存里的 G.save）：学会几样技能并到刻式等级、选一个刻式、几颗辅助宝石（镶一颗）、两颗无铭宝石
  window.__sk = () => {
    if (G.holdSave) G.holdSave(true); // 不写进存档：下一种语言重载后读到的还是原来那个 7 级角色（HUD 两边才可比）
    const S = G.save;
    S.level = Math.max(S.level || 1, 20);
    const ids = ['ember', 'nova', 'thrall', 'arc', 'molten', 'blackflame', 'leapshot', 'snare'].filter((id) => G.SKILLS[id]);
    for (const id of ids) {
      S.skills[id] = Math.max(S.skills[id] || 0, G.VARIANT_LVL || 10);
      if (!S.sockets[id]) S.sockets[id] = [null, null, null];
    }
    S.variants = S.variants || {};
    S.variants.nova = 'a';
    for (const id of ['multi', 'lasting', 'breach', 'fork', 'cull', 'convert', 'swell']) if (G.SUPPORTS[id] && !S.supports.includes(id)) S.supports.push(id);
    if (!S.sockets.nova.includes('swell')) S.sockets.nova[0] = 'swell';
    S.bar[2] = 'nova';
    S.blankGems = [12, 6];
    if (G.ui.hideTip) G.ui.hideTip();
  };
  // 技能页里选中一个技能（桌面是中间那栏，触屏打开卡片）
  window.__skSel = (id) => {
    const b = document.querySelector('#panel [data-act="sk-sel"][data-skill="' + id + '"]');
    if (b) b.click();
  };
  window.__tip = (sel) => G.ui.tipAt(document.querySelector(sel));
  // 第 3 列火车·世界的存档状态（只改内存里的 G.save）：轮回层级 2、五个区域都通关过、地点都点亮、四种烛芯各 1 个、主线停在第 2 步
  window.__wd = () => {
    if (G.holdSave) G.holdSave(true);
    const S = G.save;
    S.level = Math.max(S.level || 1, 20);
    S.maxTier = Math.max(S.maxTier || 0, 2);
    S.wp = S.wp || {};
    for (const z of G.ZONES) {
      S.cleared[z.id] = Math.max(S.cleared[z.id] === undefined ? -1 : S.cleared[z.id], 1);
      S.bossKills[z.boss] = Math.max(S.bossKills[z.boss] || 0, 1);
      S.wp[z.id] = 7;
    }
    S.frags = S.frags || {};
    for (const id of G.FRAG_IDS) S.frags[id] = Math.max(S.frags[id] || 0, 1);
    if (S.quest) S.quest.n = Math.min(1, G.QUEST_N - 1);
    if (G.ui.hideTip) G.ui.hideTip();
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
  // 第 2 列火车·技能：技能页（选中带刻式的霜环）、辅助宝石选择、触屏的辅助 / 学习两页、刻式 / 辅助 / 武器技提示、天赋盘和节点提示、职业选择
  { id: 'skills', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel('nova'); } },
  { id: 'skills-pick', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel('nova'); document.querySelector('#panel [data-act="socket"][data-skill="nova"]:not(.full)').click(); } },
  { id: 'skills-sup', touch: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); document.querySelector('#panel [data-act="sub"][data-sub="sup"]').click(); } },
  { id: 'skills-learn', touch: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); document.querySelector('#panel [data-act="sub"][data-sub="learn"]').click(); } },
  { id: 'skills-basic', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel(G.BASIC_CARD || 'wbasic'); } },
  { id: 'tip-variant', desk: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel('nova'); __tip('#panel [data-tip^="var:nova.b"]'); } },
  { id: 'tip-support', desk: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel('nova'); __tip('#panel [data-tip^="sock:"]'); } },
  { id: 'tip-wskill', desk: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __tip('#panel [data-tip^="wsk:"]'); } },
  { id: 'tree', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('tree'); } },
  { id: 'tree-node', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('tree'); const n = document.querySelector('#panel .tn.avail[data-tip^="node:"]') || document.querySelector('#panel [data-tip^="node:"]'); if (G.touch && G.touch.on) n.dispatchEvent(new MouseEvent('click', { bubbles: true })); else G.ui.tipAt(n); } },
  { id: 'class-pick', roots: '#title', head: '#title .m-head', go: () => { __lr(); G.ui.showTitle(true); G.ui.openClass('pick'); } },
];
// 第 3 列火车·世界（lang-world）：地图 / 区域卡 / 余烛殿 / 择印 / 长按卡片 / 异兆条 / 小地图图例
SCREENS.push(
  { id: 'wmap', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); } },
  { id: 'map-card', touch: true, roots: '#panel-win, #panel .sheet, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); (document.querySelector('#panel .wm-node[data-key^="1:"]') || document.querySelector('#panel .wm-node[data-key]')).click(); } },
  { id: 'map-pin', roots: '#panel-win, #panel .sheet, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); document.querySelector('#panel .wm-node.pin').click(); } },
  { id: 'map-tip', touch: true, roots: '#panel-win, #panel .sheet, #tip', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); __tip('#panel .wm-node[data-tip^="zone:"]'); } },
  { id: 'seal-pick', roots: '#panel-win, #panel .seal-pick, #tip', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); document.querySelector('#panel .tier[data-tier="1"]').click(); if (!document.querySelector('#panel .wm-card [data-act="enter"]')) document.querySelector('#panel .wm-node[data-key]').click(); (document.querySelector('#panel .wm-card [data-act="enter"]') || document.querySelector('#panel .sheet [data-act="enter"]')).click(); } },
  { id: 'seal-card-tip', desk: true, roots: '#panel-win, #panel .seal-pick, #tip', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); document.querySelector('#panel .tier[data-tier="1"]').click(); document.querySelector('#panel .wm-card [data-act="enter"]').click(); __tip('#panel .seal-card [data-tip^="seal:card:"]'); } },
  { id: 'frag-tip', desk: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); document.querySelector('#panel .wm-node.pin').click(); __tip('#panel [data-tip^="frag:"]'); } },
  // 异兆条上的一句话只活 2.8 秒（encNote），一张画面量下来有时就过期（zh-snapshot 两边一快一慢会对不上）：先把提示寿命放大 60 倍，下一张画面里调回来
  { id: 'enc-hud', roots: '#hud, #touch', head: '#zone', go: () => { __lr(true); __wd(); G.ui.msgLife(60); G.ui.encNoteReset(); G.player.encBuff = { id: 'gale', t: 30 }; G.ui.encNote({ kind: 'guard', txt: G.TF('走进圈里，坚守 {t} 秒', { t: G.ENCOUNTERS.guard.p.hold }), st: 'open' }); } },
  { id: 'quest-alt', roots: '#hud, #touch', head: '#zone', go: () => { __lr(true); __wd(); G.ui.msgLife(1); G.ui.encNoteReset(); document.body.classList.add('alt-on'); } },
  { id: 'help-mm', roots: '#panel-win', head: '#panel-head', go: () => { __lr(true); G.ui.msgLife(1); document.body.classList.remove('alt-on'); G.ui.open('help'); const b = document.querySelector('#panel [data-act="topic"][data-topic="mm"]'); if (b) b.click(); } },
);

// zh-snapshot 另外比的面板（第 2、3 列火车的内容，中文一样也要逐字不变）
export const MORE_SCREENS = [
  { id: 'stash', go: () => { __lr(true); G.ui.open('stash'); } },
  { id: 'char', go: () => { __lr(true); G.ui.open('char'); } },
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
