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
    if (G.ui.coachPreview) G.ui.coachPreview(null);
    // forge-live：默认还没认识铁匠（页签七个，和 main 一样可比）；要铁匠的画面自己调 __smithOn
    if (G.save && G.save.smith === 1) {
      delete G.save.smith;
      if (G.ui.smithTabs) G.ui.smithTabs();
    }
  };
  window.__smithOn = () => {
    G.save.smith = 1;
    if (G.ui.smithTabs) G.ui.smithTabs();
  };
  // 第 3 列火车·故事：放开场故事并停在第 i 格（字幕全出、还没淡出）。story.js 按需载入，等它和这一格的图都到了（最多 10 秒）
  window.__story = async (i) => {
    // 上一个画面跳过的故事还在淡出（1 秒）：等它收完再放，不然 playStory 不接
    for (let k = 0; k < 100 && G.ui.storyOn(); k++) await new Promise((r) => setTimeout(r, 50));
    G.ui.playStory(null, { paused: true, silent: true, from: i });
    for (let k = 0; k < 200 && !(G.story && G.story.active() && document.querySelector('#story.ready')); k++) await new Promise((r) => setTimeout(r, 50));
    const p = G.story.info().panels[i];
    G.story.seek(p.t0 + p.dur - 1);
  };
  // 帮助页的某个话题
  window.__help = (t) => {
    G.ui.open('help');
    const b = document.querySelector('#panel [data-act="topic"][data-topic="' + t + '"]');
    if (b) b.click();
  };
  // 某一页的 [?] 说明
  window.__hint = (tab) => {
    G.ui.open(tab);
    const b = document.querySelector('#panel [data-act="hint"]');
    if (b) b.click();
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
      S.spark = Math.max(S.spark || 0, 1234); // forge-live：原来给每种通货至少 3 个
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
  // 第 2 列火车·技能画面的存档状态（只改内存里的 G.save）：学会几样技能并到刻式等级、选一个刻式、几颗辅助宝石（镶一颗）、2 点没花的技能点
  window.__sk = () => {
    if (G.holdSave) G.holdSave(true); // 不写进存档：下一种语言重载后读到的还是原来那个 7 级角色（HUD 两边才可比）
    const S = G.save;
    S.level = Math.max(S.level || 1, 20);
    const ids = ['ember', 'nova', 'thrall', 'arc', 'molten', 'imbue', 'blackflame', 'leapshot', 'snare'].filter((id) => G.SKILLS[id]); // imbue-merge：铁水装填（molten）并进装填（imbue），新旧代码各认一个
    for (const id of ids) {
      S.skills[id] = Math.max(S.skills[id] || 0, G.VARIANT_LVL || 10);
      if (!S.sockets[id]) S.sockets[id] = [null, null, null];
    }
    S.variants = S.variants || {};
    S.variants.nova = 'a';
    for (const id of ['multi', 'lasting', 'breach', 'fork', 'cull', 'convert', 'swell']) if (G.SUPPORTS[id] && !S.supports.includes(id)) S.supports.push(id);
    if (!S.sockets.nova.includes('swell')) S.sockets.nova[0] = 'swell';
    S.bar[2] = 'nova';
    // skillpt-live：2 点没花的技能点；技能点之前的代码（zh-snapshot 的 main 一边）照旧是两颗无铭宝石
    if (G.skillPoints) {
      S.skPt = 0;
      S.skPt = Math.max(0, G.skillPoints().used - G.skillPtTotal()) + 2;
    } else S.blankGems = [12, 6];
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
  { id: 'bag', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('inv'); } },
  // —— items (train 2) ——
  { id: 'item-long', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __itemTip('long'); } },
  { id: 'item-rare', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __itemTip('rare'); } },
  { id: 'item-unique', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __itemTip('uq'); } },
  { id: 'item-relic', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __itemTip('rq'); } },
  { id: 'item-spark', desk: true, roots: '#panel-win, #tip', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('inv'); G.ui.tipAt(document.querySelector('#panel-win [data-tip="spark:n"]')); } },
  // forge-live：认识铁匠以后背包里选中一件，卡片下面有「去找铁匠」
  { id: 'item-smith', roots: '#panel-win, #panel .ui-pop, #panel .sheet', head: '#panel-head', go: () => { __lr(true); const k = __itemKit(); __smithOn(); G.ui.open('inv'); __cell(k.rare).click(); } },
  { id: 'stash', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('stash'); } },
  { id: 'trader', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('trader'); } },
  { id: 'trader-gamble', touch: true, roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('trader'); document.querySelector('[data-act="trd-view"][data-v="gmb"]').click(); } },
  { id: 'trader-sell', touch: true, roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('trader'); document.querySelector('[data-act="trd-view"][data-v="sell"]').click(); } },
  { id: 'trader-card', touch: true, roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('trader'); document.querySelector('.trd-row[data-act="trd-card"]').click(); } },
  { id: 'char', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('char'); } },
  { id: 'codex', scroll: true, roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); __itemKit(); G.ui.open('char', 'codex'); } },
  { id: 'loot', roots: '#hud', head: '#zone', go: () => {
    __lr(true);
    const kit = __itemKit(), P = G.player;
    if (!G.state.loot.some((l) => l.data === kit.rareArm)) {
      G.spawnLoot('item', kit.rareArm, P.x + 2, P.z + 1);
      G.spawnLoot('item', kit.uq, P.x - 2, P.z + 1);
    }
  } },
  { id: 'help', roots: '#panel-win', head: '#panel-head', go: () => { __lr(true); G.ui.open('help'); } },
  // forge-live：铁匠页（选中一件稀有，四种改法的价钱和预览）
  { id: 'smith', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: () => { __lr(true); const k = __itemKit(); __smithOn(); G.ui.open('smith', k.rare.uid); } },
  // 第 2 列火车·技能：技能页（选中带刻式的霜环）、辅助宝石选择、触屏的辅助 / 学习两页、刻式 / 辅助 / 武器技提示、天赋盘和节点提示、职业选择
  { id: 'skills', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel('nova'); } },
  { id: 'skills-pick', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel('nova'); document.querySelector('#panel [data-act="socket"][data-skill="nova"]:not(.full)').click(); } },
  { id: 'skills-sup', touch: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); document.querySelector('#panel [data-act="sub"][data-sub="sup"]').click(); } },
  { id: 'skills-learn', touch: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); document.querySelector('#panel [data-act="sub"][data-sub="learn"]').click(); } },
  { id: 'skills-basic', roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel(G.BASIC_CARD || 'wbasic'); } },
  { id: 'tip-variant', desk: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel('nova'); __tip('#panel [data-tip^="var:nova.b"]'); } },
  // imbue-merge：装填的元素（刻式）按钮 + 雷楔的悬停卡（main 上没有装填这个技能：zh-snapshot 对 main 时这一屏不同是预期的）
  { id: 'tip-imbue', desk: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __sk(); G.ui.open('skills'); __skSel('imbue'); __tip('#panel [data-tip^="var:imbue.a"]'); } },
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
  // seal-droptext：带烈印卡的择印面板（霜骨沼泽：霜织者那组四件，名字最长；轮回 1 里挑一个有烈印卡的 sealSeq；__wd 只把各区清到轮回 1，轮回 2 的霜骨沼泽是锁着的）。桌面和手机都跑：zh-snapshot 只比桌面，这一屏看得出「可掉」那一行的变化
  { id: 'seal-pick-lie', roots: '#panel-win, #panel .seal-pick, #tip', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); document.querySelector('#panel .tier[data-tier="1"]').click(); let s = 0; while (s < 200 && !G.rollSeals(1, 1, s).some((x) => x.W >= G.SEAL.lieW)) s++; G.save.sealSeq = s; document.querySelector('#panel .wm-node[data-key="1:0"]').click(); (document.querySelector('#panel .wm-card [data-act="enter"]') || document.querySelector('#panel .sheet [data-act="enter"]')).click(); } },
  { id: 'seal-card-tip', desk: true, roots: '#panel-win, #panel .seal-pick, #tip', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); document.querySelector('#panel .tier[data-tier="1"]').click(); document.querySelector('#panel .wm-card [data-act="enter"]').click(); __tip('#panel .seal-card [data-tip^="seal:card:"]'); } },
  { id: 'frag-tip', desk: true, roots: '#panel-win, #panel .ui-pop, #tip', head: '#panel-head', go: () => { __lr(true); __wd(); G.ui.open('map'); document.querySelector('#panel .wm-node.pin').click(); __tip('#panel [data-tip^="frag:"]'); } },
  // 异兆条上的一句话只活 2.8 秒（encNote），一张画面量下来有时就过期（zh-snapshot 两边一快一慢会对不上）：先把提示寿命放大 60 倍，下一张画面里调回来
  { id: 'enc-hud', roots: '#hud, #touch', head: '#zone', go: () => { __lr(true); __wd(); G.ui.msgLife(60); G.ui.encNoteReset(); G.player.encBuff = { id: 'gale', t: 30 }; G.ui.encNote({ kind: 'guard', txt: G.TF('走进圈里，坚守 {t} 秒', { t: G.ENCOUNTERS.guard.p.hold }), st: 'open' }); } },
  { id: 'quest-alt', roots: '#hud, #touch', head: '#zone', go: () => { __lr(true); __wd(); G.ui.msgLife(1); G.ui.encNoteReset(); document.body.classList.add('alt-on'); } },
  { id: 'help-mm', roots: '#panel-win', head: '#panel-head', go: () => { __lr(true); G.ui.msgLife(1); document.body.classList.remove('alt-on'); G.ui.open('help'); const b = document.querySelector('#panel [data-act="topic"][data-topic="mm"]'); if (b) b.click(); } },
);

// 第 3 列火车·故事 / 帮助（单独一块，和别的火车的 push 分开好合并；小地图话题 help-mm 归 lang-world）
SCREENS.push(
  // 第 3 列火车·故事 / 帮助：帮助页每个话题、各页的 [?] 说明（leak：漏翻只看这一块，页面本身归别的火车）、新手提示卡、开场故事（放在最后：跳过后有 1 秒淡出）
  ...['fight', 'combo', 'skill', 'weapon', 'tree', 'enc', 'zone', 'gear', 'smith', 'credits'].map((t) => ({ id: 'help-' + t, scroll: true, roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: new Function('__lr(true); __help(' + JSON.stringify(t) + ');') })),
  ...['help', 'inv', 'stash', 'skills', 'tree', 'char', 'map'].map((t) => ({ id: 'hint-' + t, leak: '#panel .ui-pop, #panel .pg-note.hint', roots: '#panel-win, #panel .ui-pop', head: '#panel-head', go: new Function('__lr(true); __hint(' + JSON.stringify(t) + ');') })),
  // 每页第一次打开时底部那一行（PAGE_HINTS 的 once）：清掉「看过」记录再开（need：这一行必须真的出来）。trader 要碰上拾烬客才开得了，只靠 i18n-check
  ...[['inv', 'inv'], ['stash', 'stash'], ['skills', 'skills'], ['tree', 'tree'], ['char', 'char'], ['map', 'map'], ['help', 'help']].map(([t, open]) => ({
    id: 'once-' + t, leak: '#panel .pg-note.hint, #panel .tree-msg.hint', need: '#panel .pg-note.hint .pg-msg span, #panel .tree-msg.hint', roots: '#panel-win, #panel .ui-pop', head: '#panel-head',
    go: new Function('__lr(true); localStorage.removeItem("cinder-abyss-ui-seen"); G.ui.open("' + open + '");'),
  })),
  { id: 'coach', snap: false, roots: '#coach', head: '#zone', go: () => { __lr(true); G.ui.coachPreview && G.ui.coachPreview('attack'); } },
  ...[0, 2, 6].map((i) => ({ id: 'story-p' + (i + 1), roots: '#story', head: '#story .st-skip', go: new Function('return (async () => { __lr(true); await __story(' + i + '); })();') })),
);
// zh-snapshot 另外比的面板（第 2、3 列火车的内容，中文一样也要逐字不变）
export const MORE_SCREENS = [
  // stash / char（列车 2 物品）和 skills / tree（列车 2 技能）进了上面的 SCREENS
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
// 等页面上所有有限的动画放完（一直循环的不等）。真在播的动画照旧等到它自己放完，不提前放行。
// 不能挂死在半路被取消的动画上：动画被取消（换了新的过渡、display:none 等）以后变成 idle、从 getAnimations() 里掉出去，
// 这时再读 a.finished 拿到的是一个新的、永远不会结束的 promise（规范如此）。原来一个一个 await、轮到它才读 finished，
// 前面的动画还在等时它被取消（死亡画面：区域卡 #narr 淡入到一半被 narrSkip 收起，再 display:none），就永远等下去。
// 所以：一开始就给每个动画的 finished 挂上回调（取消时的 AbortError 也能收到），等的时候每 50 ms 再看一眼它是不是已经 idle 或不在列表里了。
// cap 毫秒（默认 20 秒，游戏里最长的有限动画 5 秒）还没放完就报错，写出卡住的是哪个动画，不悄悄放行。
export async function settleAnims(page, cap = 20000) {
  const stuck = await page.evaluate(async (cap) => {
    const t0 = performance.now();
    const L = document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().iterations !== Infinity);
    const done = L.map(() => false);
    L.forEach((a, i) => a.finished.then(() => (done[i] = true), () => (done[i] = true)));
    const gone = (a) => a.playState === 'idle' || !document.getAnimations().includes(a);
    for (let i = 0; i < L.length; i++) {
      while (!done[i] && !gone(L[i])) {
        if (performance.now() - t0 > cap) {
          const a = L[i], t = a.effect.target;
          return (t ? t.tagName.toLowerCase() + (t.id ? '#' + t.id : '') + (typeof t.className === 'string' && t.className ? '.' + t.className.trim().split(/\s+/).join('.') : '') : '?') + ' ' + (a.animationName || a.transitionProperty || a.id || 'animation') + ' ' + a.playState + ' t=' + Math.round(a.currentTime) + '/' + a.effect.getComputedTiming().endTime;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    return '';
  }, cap);
  if (stuck) throw new Error('settleAnims：' + cap + ' ms 还没放完：' + stuck);
}

// settleAnims 的自检（zh-snapshot / i18n-leak 开头跑一次，空白页上约 0.3 秒）：摆出死亡画面那种局面——
// settleAnims 拍下动画列表（第一次调 getAnimations）的那一刻起两个过渡 #a 250 ms、#b 1 秒，拍完当场把 #b display:none 取消
// （强制算一次样式，同步取消，不靠定时器）。列表里有 #b，但它已经 idle：旧写法等完 #a 轮到 #b 才读 finished，
// 拿到永远不结束的 promise，挂死；现在要在上限内返回。
// 核对：局面真是这样摆出来的（列表里两个、#b 当场 idle、#a 在播），#a 真放完了（拍下的那个动画 playState 是 finished；返回早了它还在 running），不能提前放行。
// 只看动画对象自己的状态，不靠 transitionend / transitioncancel 事件：机器忙时事件比 finished 晚派发，读早了会误报。
// page：工具自己的页面，只用来找到浏览器；自检开一个新的浏览器上下文（harness 的页面在默认上下文里，那里不让再开页面），跑完关掉。
// settle：要测的等待函数（默认 settleAnims；实验里传旧写法，证明自检抓得到它）
export async function settleSelfTest(page, settle = (p) => settleAnims(p, 3000)) {
  const ctx = await page.context().browser().newContext();
  const p = await ctx.newPage();
  try {
    await p.setContent('<style>i{display:block;opacity:0}i.on{opacity:1}#a.on{transition:opacity 250ms linear}#b.on{transition:opacity 1000ms linear}</style><i id="a"></i><i id="b"></i>');
    await p.evaluate(() => {
      const a = document.getElementById('a'), b = document.getElementById('b'), S = (window.__self = {});
      getComputedStyle(a).opacity;
      getComputedStyle(b).opacity;
      const orig = Document.prototype.getAnimations;
      document.getAnimations = function () {
        if (S.t0 !== undefined) return orig.call(this);
        a.classList.add('on');
        b.classList.add('on');
        const L = orig.call(this);
        S.t0 = performance.now();
        S.snap = L.length;
        const A = L.find((x) => x.effect && x.effect.target === a), B = L.find((x) => x.effect && x.effect.target === b);
        window.__selfA = A;
        b.style.display = 'none';
        getComputedStyle(b).display; // 当场算样式：#b 的过渡这时就被取消
        S.bIdle = !!B && B.playState === 'idle';
        S.aRunning = !!A && A.playState === 'running';
        return L;
      };
    });
    await settle(p);
    const r = await p.evaluate(() => Object.assign({}, window.__self, { ms: performance.now() - window.__self.t0, aState: window.__selfA ? window.__selfA.playState : 'none' }));
    if (r.snap !== 2 || !r.bIdle || !r.aRunning) throw new Error('settleAnims 自检没摆出要测的局面：' + JSON.stringify(r));
    if (r.aState !== 'finished') throw new Error('settleAnims 自检不对：' + JSON.stringify(r));
    return Math.round(r.ms);
  } finally {
    await ctx.close().catch(() => {});
  }
}
