'use strict';
// 界面：HUD、面板（背包 / 技能 / 天赋 / 地图 / 帮助）、悬浮提示、飘字提示、音效合成
(function () {
  const G = window.G;

  // ============================================================
  // 小工具
  // ============================================================
  const $ = (id) => document.getElementById(id);
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  const hexCss = (n) => '#' + n.toString(16).padStart(6, '0');
  const fmt1 = (v) => String(Math.round(v * 10) / 10);
  const fmtInt = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const signed = (v) => (v >= 0 ? '+' : '') + fmt1(v);
  const IC = G.icons;
  // 带稀有度底框的物品图标
  const ibox = (inner, cls) => '<span class="ibox' + (cls ? ' ' + cls : '') + '">' + inner + '</span>';
  const itemIcon = (item, cls) => ibox(IC.item(item), 'r' + item.rarity + (cls ? ' ' + cls : ''));
  // 按住 Alt 才展开的详情（触发规则、边界情况）：数据里的 alt / mechAlt。没有详情就什么都不加，提示行也不出；
  // 展开与否由 body 的 alt-on 类切换（见 update），所以浮窗、技能卡都不用重渲染
  // 职业专属的一句（缺口 #9：夜猎用绊雷）：存档职业是夜猎、技能带 hunt 这一句时接在说明后面
  const clsNote = (sk) => (sk.hunt && G.save && G.save.cls === 'hunt' ? ' <span class="sk-cls">' + sk.hunt + '</span>' : '');
  const altBox = (d) => (d && ui.foldAlt ? altFold(d) : d ? '<div class="alt-box"><div class="alt-d">' + d + '</div><div class="alt-h">' + (G.touch && G.touch.on ? G.T('长按查看详情') : G.T('按住 <kbd>Alt</kbd> 查看详情')) + '</div></div>' : '');
  // 窄屏的技能卡 / 辅助卡里（ui.foldAlt）：详情做成点开的折叠「详情」，不用长按
  const altFold = (d) => G.T('<details class="alt-fold"><summary>详情</summary><div class="alt-fd">') + d + '</div></details>';

  const KEY_LABEL = [G.T('左键'), G.T('右键'), 'Q', 'E'];
  const W_SLOT = 4; // 施放系统里武器技的格子号（R 键）；技能栏存档只有前 4 格，这一格由手里的武器决定

  // ---------- 武器 ----------
  // 武器类型名：优先用数据里的写法，没有就用这张表
  const WTYPE_NAME = { blade: G.T('刃'), staff: G.T('长杖'), wand: G.T('短杖'), daggers: G.T('双匕'), hammer: G.T('战锤'), bow: G.T('长弓'), katana: G.T('太刀'), banner: G.T('魂幡'), lantern: G.T('提灯'), gatling: G.T('机炮'), flamer: G.T('喷枪'), revolver: G.T('左轮'), huntbow: G.T('猎弓'), eagle: G.T('长弓'), runebow: G.T('符文弓'), emberbow: G.T('霜弓') };
  const WTYPE_ORDER = ['blade', 'staff', 'wand', 'daggers', 'hammer', 'bow', 'katana', 'banner'];
  const GUN_TYPES = ['gatling', 'flamer', 'revolver'];
  const wBase = (item) => (item && item.slot === 'weapon' && G.BASES.weapon ? G.BASES.weapon[item.baseIdx | 0] || null : null);
  const wTypeOf = (baseIdx) => {
    const b = G.BASES.weapon && G.BASES.weapon[baseIdx];
    return (b && b.type) || (IC.weaponType ? IC.weaponType(baseIdx) : WTYPE_ORDER[baseIdx]) || 'blade';
  };
  const wTypeName = (baseIdx) => {
    const b = G.BASES.weapon && G.BASES.weapon[baseIdx];
    return (b && (b.typeName || b.label)) || WTYPE_NAME[wTypeOf(baseIdx)] || G.T('武器');
  };
  // 武器的伤害数值：{ min, max, aps（每秒攻击次数）, dps, type }；不是武器、或数据里还没有伤害时返回 null
  function wStats(item) {
    if (!item || item.slot !== 'weapon') return null;
    try {
      if (typeof G.weaponStats === 'function') {
        const s = G.weaponStats(item);
        if (s && isFinite(s.min) && isFinite(s.max)) {
          const aps = s.aps > 0 ? s.aps : 1;
          return { min: s.min, max: s.max, aps, dps: isFinite(s.dps) ? s.dps : ((s.min + s.max) / 2) * aps, type: s.type || wTypeOf(item.baseIdx | 0) };
        }
      }
    } catch (e) {
      /* 数据层还没就绪时退回物品上的字段 */
    }
    if (Array.isArray(item.dmg) && isFinite(item.dmg[0])) {
      const aps = item.aps > 0 ? item.aps : 1;
      return { min: item.dmg[0], max: item.dmg[1], aps, dps: ((item.dmg[0] + item.dmg[1]) / 2) * aps, type: wTypeOf(item.baseIdx | 0) };
    }
    return null;
  }
  // 武器技的成长方式：attack 随武器伤害；minion 按召唤物（魂幡）；其余是法术，随武器物品等级与元素加成
  const wGrowKind = (sk) => (sk.tags.indexOf('attack') >= 0 ? 'attack' : sk.wtype === 'lantern' ? 'spell' : sk.tags.indexOf('minion') >= 0 || sk.minion || sk.wtype === 'banner' ? 'minion' : 'spell'); // 提灯的借火 / 灯海是法术（带召唤物标签只因为管召唤物）
  const WGROW_TIP = { attack: G.T('随武器伤害成长'), minion: G.T('按召唤物计算'), spell: G.T('随武器物品等级与元素加成成长') };
  const isWSkill = (id) => !!(id && G.SKILLS[id] && (G.SKILLS[id].weaponOnly || G.SKILLS[id].tags.indexOf('weapon') >= 0));
  // 某件武器自带的武器技 id（数据里没有时为 null）
  const wSkillOf = (item) => {
    if (item && typeof G.weaponSkillOf === 'function') return G.weaponSkillOf(item); // 烬铸武器：它的烬铸技
    const b = wBase(item);
    return b && b.wskill && G.SKILLS[b.wskill] ? b.wskill : null;
  };
  // 烬铸技：拿着烬铸武器时顶替普通武器技的那一招（数据里 uskill: true，replaces 是被顶替的那个）
  const isUSkill = (id) => !!(id && G.SKILLS[id] && G.SKILLS[id].uskill);
  // 烬铸技 id → 它所属的烬铸武器的数据（G.UNIQUES 里的一项）
  const uOfSkill = (id) => {
    for (const k of G.UNIQUE_IDS || []) if (G.UNIQUES[k].uskill === id) return G.UNIQUES[k];
    return null;
  };
  // 烬铸技的一句来历：「烬断专属 · 替换「瞬断」」
  const uSkillSrc = (id) => {
    const sk = G.SKILLS[id], U = uOfSkill(id), rp = sk && sk.replaces && G.SKILLS[sk.replaces];
    return (U ? G.TF('{u}专属', { u: G.T(U.name, 'unique') }) : G.T('烬铸武器专属')) + (rp ? G.TF(' · 替换「{name}」', { name: rp.name }) : '');
  };
  // 当前 R 键上的武器技 id（没拿武器 / 数据还没有时为 null）
  function curWSkill() {
    let id = null;
    try {
      id = typeof G.weaponSkill === 'function' ? G.weaponSkill() : wSkillOf(G.save.equip.weapon);
    } catch (e) {
      id = null;
    }
    return id && G.SKILLS[id] ? id : null;
  }
  const fmtDmg = (v) => (v < 10 ? fmt1(v) : fmtInt(v));
  // 卡片上的标签行：「召唤」紧挨着「召唤物」是重复的说法（1280 宽时还会把标签行挤成两行），卡片上不显示
  const cardTags = (sk) => (sk.tags.indexOf('minion') >= 0 ? sk.tags.filter((t) => t !== 'summon') : sk.tags);
  // 面板页签：[页名, 名字, 按键, 竖屏的一个字]。仓库没有快捷键
  const TABS = [
    ['inv', G.T('背包'), 'I', G.T('包', 'tab')],
    ['stash', G.T('仓库'), '', G.T('仓', 'tab')],
    ['smith', G.T('铁匠'), 'B', G.T('铁', 'tab')], // forge-live：跟铁匠说过话（save.smith）以后才露出来，见 smithTabs
    ['char', G.T('属性'), 'C', G.T('属', 'tab')],
    ['skills', G.T('技能'), 'G', G.T('技', 'tab')],
    ['tree', G.T('天赋'), 'P', G.T('赋', 'tab')],
    ['map', G.T('地图'), 'M', G.T('图', 'tab')],
    ['help', G.T('帮助'), 'H', G.T('帮', 'tab')],
  ];
  const ARM_INFO = {
    s: { name: G.T('铸躯'), hint: G.T('生命 · 护甲 · 物理') },
    d: { name: G.T('迅影'), hint: G.T('速度 · 暴击 · 机动') },
    i: { name: G.T('秘识'), hint: G.T('魔力 · 元素 · 范围') },
    m: { name: G.T('统御'), hint: G.T('召唤物 · 继承装备') },
    c: { name: G.T('噬渊'), hint: G.T('混沌 · 渊缚 · 黑洞') },
    o: { name: G.T('交汇'), hint: G.T('相邻支路之间的混合') },
  };
  const ARM_ORDER = ['s', 'd', 'i', 'm', 'c', 'o'];
  const KIND_NAME = { small: G.T('小型天赋'), notable: G.T('核心天赋'), keystone: G.T('基石天赋'), start: G.T('起点') };
  const ALLY = G.icons.ally || '#4fe3c8'; // 友方召唤物的青色（与世界里的血条、地面圈同色）
  const MINION_STATS = ['minionDmg', 'minionLife', 'minionSpeed', 'minionCap', 'minionMore', 'minionArea', 'minionCharge'];
  const MINION_NAME = { thrall: G.T('烬骸仆从'), colossus: G.T('石誓守像'), pyre: G.T('焚骨祭司') };
  const ZONE_GLYPH = { ash: G.T('烬', 'zone'), frost: G.T('霜', 'zone'), storm: G.T('雷', 'zone'), abyss: G.T('渊', 'zone'), rift: G.T('星', 'zone') };
  const ZONE_ORD = [G.T('第一境'), G.T('第二境'), G.T('第三境'), G.T('第四境'), G.T('第五境'), G.T('第六境')];

  // 音效（G.sfx）和混音总线在 js/audio.js（G.audio）

  // ============================================================
  // 界面状态
  // ============================================================
  const ui = {
    msgLife: 1, // 测试用（msg-layout 的重叠检查）：toast、大字提示、拾取记录、事件条结果句亮多久乘几倍，量布局时不在半路消失
    isOpen: false,
    tab: 'inv',
    sel: null, // 背包页选中的物品 uid
    invMsg: '',
    invOk: '', // 成功提示（丢下了什么、分解得了多少），绿色
    flash: false, // 下一次渲染让详情卡闪一下
    lastSel: { uid: null, t: 0 }, // 自己判定双击，避免重渲染后原生 dblclick 丢失
    picker: null, // { skill, idx } 正在选辅助宝石的插槽
    treeMsg: '',
    restored: {}, // render() 写回的滚动位置：data-scroll → { node, top }
    treeMsgBad: false,
    resetArmed: false,
    resetTimer: 0,
    learnArm: null, // 技能点（skillpt-live）：点了「学会」第一下、等着确认的技能 id（再点一次才真的学会）
    forgetArm: null, // 遗忘：点了第一下、等着确认的技能 id
    learnTimer: 0,
    learnMsg: '', // 技能页顶部的一行结果（刚学会 / 遗忘了什么）
    mapTier: 0,
    zcard: null, // 地图页（窄屏）开着的区域卡：区域序号的字符串，或 'pin'（余烛殿）
    helpTopic: 'keys', // 帮助页当前的话题
    sealPick: null, // 择印面板（层级 ≥ 1 点「进入」后叠在地图页上）：{ zone, tier, seals: [浅印, 深印, 烬印] }
    tipEl: null,
    mouseX: -1,
    mouseY: -1,
    overCanvas: false, // 鼠标正停在游戏画面上（不是面板 / HUD 按钮）
    intro: false, // 开场卡片开着（此时游戏暂停，isOpen() 也算打开）
    altOn: false, // body 上的 alt-on 类现在的状态（跟着 G.input.alt）
    fresh: new Set(), // 刚拾到、还没看过的物品 uid
    bagMsg: '', // 背包页底部的一行结果（一键分解的收获等）
    confirm: null, // { uid, x, y } 正在确认丢弃的稀有物品
    salvArm: { uid: null, t: 0 }, // Shift+点击分解稀有物品：第一次点击只是上膛
    bulkArm: null, // 一键分解含稀有：第一次点击只是上膛 { key: 要分解的物品 uid 串, t }，BULK_ARM_MS 内再点一次才分解
    noClick: false, // 拖拽松手时浏览器紧跟着派发的那一次 click 不算数
    groundLoot: null, // 鼠标正指着的地面掉落
    groundSig: '',
    hoverEnemy: null,
    card: null, // 打开着的物品卡 { uid, stash, view: 'info' | 'cmp' | 'craft', ovf }（docs/ui.md）
    cardTimer: 0, // 桌面单击：等双击窗口过了再开卡
    pop: null, // 打开着的小菜单 { kind: 'filter' | 'more' | 'hint', at: 锚点选择器 }
    stashPage: 0,
    stashView: 'stash', // 窄屏仓库页现在显示的格子：'stash' / 'bag'
    charSub: 'stats', // 属性页的子页签：'stats' / 'codex'
    skSub: 'skills', // 技能页（窄屏）的子页签：'skills' / 'sup' / 'learn'
    skSel: null, // 技能页（桌面）中间那张卡片是哪一行：技能 id / 武器普攻卡 / 'wskill'
    foldAlt: false, // 正在画窄屏的技能卡：Alt 详情做成折叠
    sm: { uid: null, op: null, idx: -1, res: null, t: 0 }, // 铁匠页（forge-core）：选中的装备、改法、要换的那条、上一次改完的结果和时刻
  };

  const el = {}; // 常用 DOM 引用
  const hud = {}; // HUD 缓存：只在数值变化时写 DOM

  // ============================================================
  // HUD
  // ============================================================
  function initHud() {
    const slotsEl = $('slots');
    hud.slots = [];
    for (let i = 0; i < 4; i++) {
      const d = document.createElement('div');
      d.className = 'slot empty';
      d.innerHTML =
        '<div class="s-icon"><i class="s-img ico"></i><div class="s-cd"></div><span class="s-cdnum"></span></div>' +
        G.T('<i class="s-ring"></i><span class="s-auto">自动</span>') + // 召唤技能开着自动召唤：转动的光圈 + 角标
        '<div class="s-key">' + KEY_LABEL[i] + '</div><div class="s-bubble"></div><div class="s-combo"><i></i><i></i><i></i></div>';
      slotsEl.appendChild(d);
      hud.slots.push({
        el: d,
        icon: d.querySelector('.s-icon'),
        img: d.querySelector('.s-img'),
        cd: d.querySelector('.s-cd'),
        num: d.querySelector('.s-cdnum'),
        bubble: d.querySelector('.s-bubble'),
        pips: Array.from(d.querySelectorAll('.s-combo > i')),
        lit: 0, // 连段指示：亮着几格
        id: undefined,
        cdq: 0,
        numTxt: '',
        na: false,
        casting: false,
        auto: false, // 自动召唤开着
        left: 0, // 上一帧的冷却剩余
        held: false, // 上一帧这个键是否按着
        fxT: -1e9, // 拒绝施放 / 冷却转好 的动画起点
        fx: '',
      });
    }
    // 第五格「武器技」（R）：不在 #slots 里（那四格对应存档里的技能栏），隔一道竖线跟在后面，内容随手里的武器变
    const wsep = document.createElement('div');
    wsep.className = 'bar-sep';
    const ws = document.createElement('div');
    ws.id = 'wslot';
    ws.className = 'slot wslot empty nowpn';
    ws.innerHTML =
      G.T('<div class="s-icon"><i class="s-img ico"></i><div class="s-gfill"><i></i></div><div class="s-cd"></div><span class="s-cdnum"></span><span class="s-none">无武器</span></div>') +
      G.T('<div class="s-key"><b>R</b><span class="s-ktxt">武器技</span></div><div class="s-bubble"></div><div class="s-combo"><i></i><i></i><i></i></div><i class="s-ember"></i>');
    // 远程武器的量表（热度 / 专注）：R 格左边一根竖条，满了才能放 R；R 格里也跟着从下往上灌
    const gauge = document.createElement('div');
    gauge.id = 'gauge';
    gauge.innerHTML = G.T('<div class="g-track"><i class="g-fill"></i><i class="g-ticks"></i><span class="g-num"></span></div><div class="s-key g-name">热度</div>');
    $('bar').appendChild(wsep);
    $('bar').appendChild(gauge);
    $('bar').appendChild(ws);
    buildUltHud();
    hud.gauge = { el: gauge, fill: gauge.querySelector('.g-fill'), num: gauge.querySelector('.g-num'), name: gauge.querySelector('.g-name'), kind: '', q: -1, full: null, on: null, wfill: ws.querySelector('.s-gfill > i') };
    hud.slots.push({
      el: ws, icon: ws.querySelector('.s-icon'), img: ws.querySelector('.s-img'), cd: ws.querySelector('.s-cd'), num: ws.querySelector('.s-cdnum'),
      bubble: ws.querySelector('.s-bubble'), pips: Array.from(ws.querySelectorAll('.s-combo > i')),
      lit: 0, id: undefined, cdq: 0, numTxt: '', na: false, casting: false, left: 0, held: false, fxT: -1e9, fx: '',
      wpn: undefined, // 上一帧有没有拿武器
      keyTxt: ws.querySelector('.s-ktxt'),
    });
    const orb = (name) => ({ fill: $(name + '-fill'), num: $(name + '-num'), maxEl: $(name + '-max'), v: -1, max: -1, q: -1, res: $(name + '-res'), rq: -1 });
    hud.life = orb('life');
    hud.mana = orb('mana');
    const flask = (name) => {
      const root = $('flask-' + name);
      return { root, pips: Array.from(root.querySelectorAll('.pip > i')), q: [-1, -1, -1], ready: null };
    };
    hud.flaskLife = flask('life');
    hud.flaskMana = flask('mana');
    hud.dodge = { root: $('dodge'), cd: $('dodge').querySelector('.d-cd'), q: -1 };
    G.icons.cls('ui-roll'); // 翻滚键的图标（index.html 里 .d-ui 写好了类名，这里画出来、注册规则；桌面和触屏一样，touch-icons）
    hud.xp = { fill: $('xp-fill'), lv: $('xp-lv'), pct: $('xp-pct'), level: -1, need: 1, q: -1 };
    hud.zone = { name: $('zone-name'), sub: $('zone-sub'), seal: $('seal-chips'), ref: null, tier: -1 };
    hud.boss = { box: $('boss-box'), name: $('boss-name'), ep: $('boss-ep'), fill: $('boss-fill'), trail: $('boss-trail'), num: $('boss-num'), ail: $('boss-ail'), ailSig: '', on: false, ref: null, q: -1, hp: -1, poise: $('boss-poise-fill'), pq: -1, brk: false, far: false, brkTxt: $('boss-break-txt') };
    // 血条上的两道转阶段门槛（G.GATE）；过了的变暗
    hud.boss.gates = Array.from(document.querySelectorAll('.boss-gates i'));
    hud.boss.gates.forEach((el, i) => (el.style.left = G.GATE.at[i] * 100 + '%'));
    hud.boss.gate = -1;
    hud.boss.ward = false;
    // 首领的元素异常值三小段
    hud.boss.bu = {};
    for (const t of G.ELEMS) {
      const el = document.querySelector('.boss-bu .' + t);
      hud.boss.bu[t] = { el, fill: el.querySelector('b'), q: -1, on: false };
    }
    hud.combo = { el: $('combo'), num: $('combo-n'), bar: $('combo-bar'), n: 0, tier: -1, q: -1, fading: false };
    hud.low = { el: $('lowlife'), orb: document.querySelector('.orb.life'), on: false, beatT: -1e9 };
    hud.bagN = { el: $('kh-new'), n: -1 };
    hud.remind = { el: $('pp-remind'), n: -1 };
    hud.skDot = { el: $('kh-sk'), on: null }; // 没花的技能点（skillpt-live）：技能键旁一个点
    hud.vig = { el: $('vignette'), q: 0, hurtAt: -1e9 };
    hud.death = { el: $('death'), sub: $('death').querySelector('.death-sub'), on: false };
    hud.cost = {};
    hud.costT = -1e9;
    hud.free = 0;
    hud.skFree = false;
    // 召唤物条：生命球右边、技能栏左边的一小条，每只召唤物一个图标 + 血条；守像另有嘲讽冷却
    const mn = document.createElement('div');
    mn.id = 'minions';
    $('hud').appendChild(mn);
    hud.mn = { root: mn, chips: [], n: -1, on: false, list: [] };

    // HUD 上真正可点的按钮：快捷键提示与天赋提醒
    const hudEl = $('hud');
    hudEl.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) {
        e.preventDefault(); // 不抢键盘焦点，免得之后空格 / 回车误触按钮
        e.stopPropagation(); // 不当作游戏里的鼠标输入
      }
    });
    hudEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-open]');
      if (b) {
        G.sfx('click');
        toggle(b.dataset.open);
      }
    });
  }

  // 手里的远程武器（G.rangedWeapon）：null，或 { family, type, basic, gauge: { kind, v, max, full, name } }
  function rangedNow() {
    try {
      const rw = typeof G.rangedWeapon === 'function' ? G.rangedWeapon() : null;
      return rw && rw.gauge ? rw : null;
    } catch (e) {
      return null;
    }
  }
  // 量表：R 格左边的竖条（热度橙红 / 专注青绿），R 格里同步从下往上灌；没满时 R 格压暗，满了一闪一闪
  function updateGauge(rw) {
    const g = hud.gauge;
    if (!g) return;
    const on = !!rw;
    if (on !== g.on) {
      g.on = on;
      g.el.classList.toggle('on', on);
      hud.slots[W_SLOT].el.classList.toggle('ranged', on);
      if (!on) {
        hud.slots[W_SLOT].el.classList.remove('gated', 'gfull');
        g.full = null;
      }
    }
    if (!on) return;
    const kind = rw.gauge.kind;
    if (kind !== g.kind) {
      g.kind = kind;
      g.el.dataset.kind = kind;
      hud.slots[W_SLOT].el.dataset.gauge = kind;
      g.name.textContent = rw.gauge.name || (kind === 'heat' ? G.T('热度') : G.T('专注'));
    }
    const max = rw.gauge.max > 0 ? rw.gauge.max : 100;
    const q = Math.round(G.clamp(rw.gauge.v / max, 0, 1) * 200) / 2;
    if (q !== g.q) {
      g.q = q;
      g.fill.style.transform = 'scaleY(' + q / 100 + ')';
      g.wfill.style.transform = 'scaleY(' + q / 100 + ')';
      g.num.textContent = Math.floor(q);
    }
    const full = !!rw.gauge.full || q >= 100;
    if (full !== g.full) {
      if (full && g.full === false) slotFx(hud.slots[W_SLOT], 'ready', '', performance.now());
      g.full = full;
      g.el.classList.toggle('full', full);
      hud.slots[W_SLOT].el.classList.toggle('gated', !full);
      hud.slots[W_SLOT].el.classList.toggle('gfull', full);
    }
  }

  // ---- 职业被动 / 角色技（ult-slice）----
  // 技能栏最右边一颗圆钮：烬魄环（职业色，顺时针灌满）+ 中间的技能字 + 上面一排余火小格（承灰）。
  // 角色技还没解锁时环是暗的、写「{lv} 级」；没有职业 / 职业没有被动时整颗不显示
  function buildUltHud() {
    const sep = document.createElement('div');
    sep.className = 'bar-sep ult-sep';
    const u = document.createElement('div');
    u.id = 'ult';
    u.dataset.tip = 'cpas:ult';
    u.setAttribute('role', 'button');
    u.innerHTML =
      '<div class="u-ash" data-tip="cpas:ash"><i></i><i></i><i></i><i></i><i></i></div>' +
      '<div class="u-ring"><div class="u-core"><b class="u-glyph"></b><span class="u-num"></span></div></div>' +
      G.T('<div class="s-key"><b>V</b><span class="s-ktxt">角色技</span></div>') + '<div class="s-bubble"></div>';
    $('bar').appendChild(sep);
    $('bar').appendChild(u);
    u.addEventListener('click', () => {
      if (!G.ui.isOpen() && G.ultPress) G.ultPress();
    });
    hud.ult = { el: u, sep, ring: u.querySelector('.u-ring'), glyph: u.querySelector('.u-glyph'), num: u.querySelector('.u-num'), ash: Array.from(u.querySelectorAll('.u-ash > i')), ashBox: u.querySelector('.u-ash'), bubble: u.querySelector('.s-bubble'), cls: null, on: null, q: -1, ready: null, lock: null, ashN: -1, ashOn: null, act: null, fx: '', fxT: -1e9 };
  }
  // 职业被动 / 角色技的圆标（bugs-1215）：有图标画图标（js/icons.js 的 cpKey），没有的照旧写名字的第一个字
  function cpIco(p, cls) {
    return G.icons && G.icons.cpKey ? G.icons.cpKey(cls || G.save.cls, p.id) : '';
  }
  function cpGlyph(p) {
    const k = cpIco(p);
    return k ? '<span class="cp-glyph cp-ico">' + G.icons.html(k) + '</span>' : '<span class="cp-glyph">' + p.name.slice(0, 1) + '</span>';
  }
  function ultPassives() {
    const cls = G.save && G.save.cls;
    return cls && G.CLASS_PASSIVES ? G.CLASS_PASSIVES[cls] || [] : [];
  }
  function updateUltHud(now) {
    const h = hud.ult;
    if (!h || !G.ultState) return;
    const list = ultPassives();
    const cls = list.length ? G.save.cls : null;
    if (cls !== h.cls) {
      h.cls = cls;
      h.el.classList.toggle('on', !!cls);
      h.sep.classList.toggle('on', !!cls);
      if (cls) {
        const up = list.find((p) => p.ult);
        h.el.style.setProperty('--c', (G.ULT[cls] && G.ULT[cls].color) || G.CLASSES[cls].color);
        const k = up ? cpIco(up, cls) : '';
        h.glyph.classList.toggle('cp-ico', !!k);
        if (k) h.glyph.innerHTML = G.icons.html(k);
        else h.glyph.textContent = up ? up.name.slice(0, 1) : '';
        h.ulv = up ? up.lv : 0;
      }
      h.on = h.q = h.ready = h.lock = h.ashOn = h.act = null;
      h.ashN = -1;
    }
    if (!cls) return;
    const st = G.ultState();
    if (st.on !== h.on) {
      h.on = st.on;
      h.el.classList.toggle('locked', !st.on);
      if (st.on && G.cutin) G.cutin.prime(cls); // 立绘先载好、解码好，第一次放就有
      if (!st.on) h.num.textContent = G.TF('{lv} 级', { lv: h.ulv });
    }
    if (st.on) {
      // 枪械超载：开着的时候圆环和数字改画剩余时间（圆环从满倒着走，数字是秒）
      const over = st.over > 0;
      const q = over ? 1000 + Math.ceil(st.over * 100) : Math.floor(G.clamp(st.v / G.ULT.max, 0, 1) * 100);
      if (q !== h.q) {
        h.q = q;
        h.ring.style.setProperty('--u', over ? (q - 1000) / 100 : q / 100);
        h.num.textContent = over ? Math.ceil(st.overT) : q >= 100 ? '' : q;
      }
      if (st.ready !== h.ready) {
        if (st.ready && h.ready === false) ultFx('ready', '', now);
        h.ready = st.ready;
        h.el.classList.toggle('ready', st.ready);
      }
      const lock = st.lock > 0 && !over;
      if (lock !== h.lock) {
        h.lock = lock;
        h.el.classList.toggle('lock', lock);
      }
      if (st.act !== h.act) {
        h.act = st.act;
        h.el.classList.toggle('casting', st.act);
      }
    }
    if (st.ashOn !== h.ashOn) {
      h.ashOn = st.ashOn;
      h.ashBox.classList.toggle('on', st.ashOn);
    }
    if (st.ashOn && st.ash !== h.ashN) {
      h.ashN = st.ash;
      for (let i = 0; i < h.ash.length; i++) h.ash[i].classList.toggle('lit', i < st.ash);
      h.ashBox.classList.toggle('full', st.ash >= G.ASH.max);
    }
    if (h.fx && now - h.fxT > 620) {
      h.el.classList.remove(h.fx);
      h.fx = '';
    }
  }
  function ultFx(kind, text, now) {
    const h = hud.ult;
    if (!h) return;
    if (h.fx) h.el.classList.remove(h.fx);
    void h.el.offsetWidth;
    h.fx = kind;
    h.fxT = now;
    h.bubble.textContent = text;
    h.el.classList.add(kind);
    G.sfx(kind);
  }
  // 职业被动的说明卡（属性页那一行、天赋页左边那一列、技能栏的圆钮、余火小格都用它）
  // 卡里的几块：passiveTip 拼成浮窗，passiveSheet 拼成窄屏 / 触屏轻点出来的卡片
  function passiveParts(id) {
    const cls = G.save.cls;
    const p = ultPassives().find((x) => x.id === id);
    if (!p) return null;
    const C = G.CLASSES[cls];
    const got = (G.save.level | 0) >= p.lv;
    const kind = (p.ult ? G.TF('{cls}角色技', { cls: C.name }) : G.TF('{cls}职业被动', { cls: C.name })) + ' · ' + (got ? G.T('已解锁') : G.TF('{lv} 级解锁', { lv: p.lv }));
    let extra = '';
    if (p.ult && got) {
      const st = G.ultState();
      extra = '<div class="tc-hint">' + G.TF('烬魄 {v} / {max}', { v: Math.floor(st.v), max: G.ULT.max }) + (G.ultTotal ? ' · ' + G.TF('按现在的武器约 {n} 伤害', { n: fmtInt(G.ultTotal()) }) : '') + '</div>' +
        '<div class="tc-hint dim">' + G.TF('打怪、挨打、处决都攒烬魄；换区最多带 {n} 点过去', { n: G.ULT.carry }) + '</div>';
    } else if (p.id === 'ash' && got) {
      extra = '<div class="tc-hint">' + G.TF('现在 {n} / {max} 层', { n: G.ultState().ash, max: G.ASH.max }) + '</div>';
    }
    return { p, C, got, kind, extra, glyph: cpGlyph(p) };
  }
  function passiveTip(id) {
    const c = passiveParts(id);
    if (!c) return '';
    return '<div class="tcard cpas' + (c.got ? '' : ' off') + '" style="--c:' + c.C.color + '">' + tcHead(c.glyph, c.p.name, c.kind) +
      '<div class="tc-desc">' + c.p.line + '</div>' + altBox(c.p.alt) + c.extra + '</div>';
  }
  // 天赋页（窄屏 / 触屏）：左上「被动 n/m」打开的卡片。没有 id = 整列（每行和属性页一样写一句话），点一行换成这一条的详情
  function passiveSheet(id) {
    const C = G.CLASSES[G.save.cls];
    if (!id) {
      const lv = G.save.level | 0;
      let h = '';
      for (const p of ultPassives()) h += passiveRow(p, lv, ' data-act="tree-cpas" data-id="' + p.id + '"');
      return sheetHtml({ cls: 'tcpas', rc: C.color, head: '<div class="sh-ttl"><div class="sh-name">' + G.T('职业被动') + '</div><div class="sh-kind">' + C.name + '</div></div>', body: '<div class="st-cpas" style="--c:' + C.color + '">' + h + '</div>' });
    }
    const c = passiveParts(id);
    if (!c) return '';
    return sheetHtml({
      cls: 'tcpas' + (c.got ? '' : ' off'),
      rc: c.C.color,
      head: c.glyph + '<div class="sh-ttl"><div class="sh-name" style="color:' + c.C.color + '">' + c.p.name + '</div><div class="sh-kind">' + c.kind + '</div></div>',
      body: '<div class="tcpas-body"><div class="tc-desc">' + c.p.line + '</div>' + (c.p.alt ? '<div class="tcpas-alt">' + c.p.alt + '</div>' : '') + c.extra + '</div>',
    });
  }
  // 天赋页盘面左边的一列（桌面）：本职业的被动和角色技，悬停出说明卡。解锁了的亮着，没到等级的灰着写「N 级解锁」；
  // 放不下名字时（窗口窄、英文）只画圆标和「N 级」。没有被动的职业不画
  function passiveStrip() {
    const list = ultPassives();
    if (!list.length) return '';
    const lv = G.save.level | 0;
    let h = '<div class="tree-cp" data-float style="--c:' + G.CLASSES[G.save.cls].color + '"><div class="tree-cp-t">' + G.T('职业被动') + '</div>';
    for (const p of list) {
      const got = lv >= p.lv;
      h += '<div class="cp-row' + (got ? '' : ' off') + (p.ult ? ' ult' : '') + '" data-tip="cpas:' + p.id + '">' + cpGlyph(p) +
        '<span class="cp-txt"><b>' + p.name + '</b>' + (got ? (p.ult ? '<span>' + G.T('角色技') + '</span>' : '') : '<span>' + G.TF('{lv} 级解锁', { lv: p.lv }) + '</span><i class="cp-lv">' + G.TF('{lv} 级', { lv: p.lv }) + '</i>') + '</span></div>';
    }
    return h + '</div>';
  }
  // 窄屏 / 触屏：一列放不下（会盖住天赋点），换成「n 点可用」旁边的一个按钮
  function passiveChip() {
    const list = ultPassives();
    if (!list.length) return '';
    const lv = G.save.level | 0;
    return '<button type="button" tabindex="-1" class="tree-chip cp-chip" data-act="tree-cpas" style="--c:' + G.CLASSES[G.save.cls].color + '">' + G.T('被动') + ' <b>' + list.filter((p) => lv >= p.lv).length + '/' + list.length + '</b><i class="dd"></i></button>';
  }
  const passiveRow = (p, lv, attr) =>
    '<div class="cp-row' + (lv >= p.lv ? '' : ' off') + (p.ult ? ' ult' : '') + '" data-tip="cpas:' + p.id + '"' + attr + '>' + cpGlyph(p) + '<span class="cp-txt"><b>' + p.name + '</b><span>' + (lv >= p.lv ? p.line : G.TF('{lv} 级解锁', { lv: p.lv })) + '</span></span></div>';
  // 属性页最上面一组：本职业的被动和角色技，没到等级的灰着写「N 级解锁」
  function passiveRows() {
    const list = ultPassives();
    if (!list.length) return '';
    const lv = G.save.level | 0;
    let h = G.T('<div class="st-group">职业</div><div class="st-cpas">');
    for (const p of list) h += passiveRow(p, lv, '');
    return h + '</div>';
  }
  function passiveToast(cls, p) {
    bigToast(p.ult ? G.T('角色技解锁') : G.T('职业被动解锁'), p.name, (G.CLASSES[cls] || {}).color, p.ult ? G.T('烬魄满了按 V 放出') : p.line);
  }
  function ultReady() {
    if (hud.ult) ultFx('ready', '', performance.now());
  }
  function ultDeny() {
    const st = G.ultState ? G.ultState() : null;
    if (!st || !st.on) return;
    ultFx('deny', G.T('烬魄未满'), performance.now());
  }

  // full（可选）：球满格对应的数值（魔力球按保留前的上限画，顶上那一截是光环保留）
  function setOrb(o, cur, max, full) {
    const v = Math.max(0, Math.ceil(cur));
    if (v !== o.v) {
      o.v = v;
      o.num.textContent = v;
    }
    if (max !== o.max) {
      o.max = max;
      o.maxEl.textContent = '/ ' + max;
    }
    const fm = full > 0 ? full : max;
    const q = fm > 0 ? Math.round(G.clamp(cur / fm, 0, 1) * 200) / 2 : 0; // 0.5% 精度
    if (q !== o.q) {
      o.q = q;
      o.fill.style.transform = 'translateY(' + (100 - q) + '%)';
    }
    if (o.res) {
      const rq = fm > 0 ? Math.round(G.clamp(1 - max / fm, 0, 1) * 200) / 2 : 0;
      if (rq !== o.rq) {
        o.rq = rq;
        o.res.classList.toggle('on', rq > 0);
        o.res.style.height = rq + '%';
      }
    }
  }

  // 技能格下面的连段格：近战连招按段数；施法普攻三下以上一轮的（灵弹）也亮，疾咒只是左右换手、不显示
  const comboSteps = (sk) => sk.combo || (sk.cyc && sk.cyc.length > 2 ? sk.cyc : null);
  // 按了空的药剂（game.js，toast-zero）：药剂图标轻轻抖一下（只动这个小图标）
  function flaskDeny(kind) {
    const f = kind === 'life' ? hud.flaskLife : hud.flaskMana;
    if (!f || !f.root) return;
    f.root.classList.remove('deny');
    void f.root.offsetWidth;
    f.root.classList.add('deny');
  }
  // 首领过门槛补了一次生命药剂（enemies.js gateStart）：药剂图标亮一下、轻轻一跳（只动这个小图标，不出文字）
  function flaskGain(kind) {
    const f = kind === 'life' ? hud.flaskLife : hud.flaskMana;
    if (!f || !f.root) return;
    f.root.classList.remove('gain');
    void f.root.offsetWidth;
    f.root.classList.add('gain');
  }
  function setFlask(f, charges) {
    for (let i = 0; i < 3; i++) {
      const q = Math.round(G.clamp(charges - i, 0, 1) * 20) / 20;
      if (q !== f.q[i]) {
        f.q[i] = q;
        f.pips[i].style.transform = 'scaleY(' + q + ')';
        f.pips[i].parentNode.classList.toggle('full', q >= 1);
      }
    }
    const ready = charges >= 1;
    if (ready !== f.ready) {
      f.ready = ready;
      f.root.classList.toggle('ready', ready);
    }
  }

  function update() {
    const P = G.player;
    const S = G.save;
    const st = G.state;
    const now = performance.now();
    // 按住 Alt：浮窗和技能卡里的详情由 body 上的 alt-on 类切换（不重渲染）；浮窗变高了要重新摆位
    const altOn = !!(G.input && G.input.alt);
    if (altOn !== ui.altOn) {
      ui.altOn = altOn;
      document.body.classList.toggle('alt-on', altOn);
      if (ui.tipEl && el.tip.classList.contains('on')) placeTip(G.rectToFrame(ui.tipEl.getBoundingClientRect()));
      else if (ui.groundLoot) wui.tipX = -1;
    }
    if (!ml.mo) msgLayoutInit();
    updateEncHud();
    if (G.status.tick(now)) stTipRefresh();
    updatePinHud();
    updateQuestHud(now);
    updateNarr(now);

    setOrb(hud.life, P.life, P.maxLife, P.maxLifeRaw || P.maxLife);
    setOrb(hud.mana, P.mana, P.maxMana, P.maxManaRaw || P.maxMana);
    setFlask(hud.flaskLife, P.flask.life);
    setFlask(hud.flaskMana, P.flask.mana);

    // 翻滚冷却
    const dq = P.roll.cd > 0 && P.roll.cdMax > 0 ? Math.ceil(G.clamp(P.roll.cd / P.roll.cdMax, 0, 1) * 50) / 50 : 0;
    if (dq !== hud.dodge.q) {
      hud.dodge.q = dq;
      hud.dodge.cd.style.setProperty('--cd', dq);
      hud.dodge.root.classList.toggle('cooling', dq > 0);
    }

    // 技能消耗与天赋点：不必每帧算，约 0.4 秒刷新一次
    if (now - hud.costT > 400) {
      hud.costT = now;
      for (let i = 0; i < 4; i++) {
        const id = S.bar[i];
        if (id) hud.cost[id] = G.skillCtx(id).cost;
      }
      const wid = curWSkill();
      if (wid) hud.cost[wid] = skillCost(wid);
      hud.free = G.passivePoints().free;
      hud.skFree = skPtDot();
      // 「新」标记只对还在背包里的物品有意义（装备、分解、丢弃之后就不算了）
      if (ui.fresh.size) {
        for (const uid of Array.from(ui.fresh)) if (!S.bag.some((it) => it.uid === uid)) ui.fresh.delete(uid);
      }
    }

    // 技能栏
    const blood = P.S.bloodMagic > 0;
    const wpn = !!S.equip.weapon;
    const rw = rangedNow();
    for (let i = 0; i < hud.slots.length; i++) {
      const s = hud.slots[i];
      const basic = i === 1 && G.weaponBasic ? G.weaponBasic() : null; // 右键就是手里武器的普攻（空手是拳击）
      const id = (i === W_SLOT ? curWSkill() : basic || S.bar[i]) || null;
      if (i === 1 && !!basic !== !!s.basic) {
        s.basic = !!basic;
        s.el.classList.toggle('basic', !!basic);
      }
      if (i === W_SLOT && wpn !== s.wpn) {
        s.wpn = wpn;
        s.el.classList.toggle('nowpn', !wpn); // 空手：格子里写「无武器」
      }
      // 装填（G.VARIANT_O）：刻式就是元素，换元素时图标 / 颜色跟着换（同一个 id）
      const sv = id && G.VARIANT_O[id] ? G.SKILLS[id].variant || 'o' : '';
      if (id !== s.id || sv !== (s.sv || '')) {
        s.id = id;
        s.sv = sv;
        s.el.classList.toggle('empty', !id);
        s.el.dataset.skill = id || '';
        s.left = 0;
        if (id) {
          const sk = G.SKILLS[id];
          s.img.className = 's-img ico ' + IC.cls('sk-' + id);
          s.icon.style.setProperty('--c', sk.color);
          s.el.classList.toggle('has-combo', !!comboSteps(sk));
          s.el.classList.toggle('aura', sk.kind === 'aura');
          if (i === W_SLOT) {
            // 烬铸技：R 格换上余烬光框，键位下的字换成「烬铸技」
            s.el.classList.toggle('uskill', !!sk.uskill);
            if (s.keyTxt) s.keyTxt.textContent = sk.uskill ? G.T('烬铸技') : G.T('武器技');
          }
          if (!(id in hud.cost)) hud.cost[id] = skillCost(id);
        } else {
          s.img.className = 's-img ico';
          s.el.classList.remove('has-combo');
          s.el.classList.remove('aura');
          if (i === W_SLOT) {
            s.el.classList.remove('uskill');
            if (s.keyTxt) s.keyTxt.textContent = G.T('武器技');
          }
        }
      }
      // 连段指示：正在出第几段（出手中算上这一段），窗口过了就熄灭
      let lit = 0;
      if (id && comboSteps(G.SKILLS[id]) && !P.dead) {
        if (P.cast && P.cast.id === id && (P.cast.st || P.cast.cs)) lit = P.cast.step + 1;
        else if (P.combo.t > 0) lit = P.combo.step;
      }
      // 连段格按这一招的段数显示：武器普攻的连招大多 3 段（多的藏起来），双匕 4 段（不够就补一格）
      let nc = id && comboSteps(G.SKILLS[id]) ? comboSteps(G.SKILLS[id]).length : 3;
      // 储能：格子上方的小格改成显示存着几次（亮着的是存货）
      const chg = id && !P.dead ? G.chargeInfo(id) : null;
      if (chg) {
        nc = chg.max;
        lit = chg.n;
      }
      if (!!chg !== !!s.chg) {
        s.chg = !!chg;
        s.el.classList.toggle('has-combo', !!chg || !!(id && comboSteps(G.SKILLS[id])));
        s.el.classList.toggle('chg', !!chg); // 储能的小格：更大、亮着的是青色
      }
      const stk = !!(chg && chg.stk); // 影步连斩的层数：格子多，画窄的
      if (stk !== !!s.stk) {
        s.stk = stk;
        s.el.classList.toggle('stk', stk);
      }
      while (nc > s.pips.length) s.pips.push(s.pips[0].parentNode.appendChild(document.createElement('i')));
      if (lit !== s.lit || nc !== s.nc) {
        s.lit = lit;
        s.nc = nc;
        for (let k = 0; k < s.pips.length; k++) s.pips[k].className = (k >= nc ? 'x' : k < lit ? 'on' : '') + (k === nc - 1 ? ' fin' : '');
      }
      // 触屏（combo-ui）：小格画成按钮圆里的一段弧，每格的角度（--a）和弧长（--l，度）在这里排：终结格长一点，整段弧居中，最长 120°；桌面的样式不读这两个值
      const arcK = nc + (chg ? 'c' : '');
      if (arcK !== s.arcK) {
        s.arcK = arcK;
        const seg = [];
        let tot = 0;
        for (let k = 0; k < nc; k++) {
          seg.push(chg ? 24 : k === nc - 1 ? 28 : 20);
          tot += seg[k] + (k ? 7 : 0);
        }
        const f = tot > 120 ? 120 / tot : 1;
        let a = -tot / 2;
        for (let k = 0; k < nc; k++) {
          s.pips[k].style.setProperty('--a', ((a + seg[k] / 2) * f).toFixed(1) + 'deg');
          s.pips[k].style.setProperty('--l', (seg[k] * f).toFixed(1));
          a += seg[k] + 7;
        }
      }
      let cdq = 0;
      let numTxt = '';
      let na = false;
      let left = 0;
      if (id) {
        left = P.cds[id] || 0;
        if (left > 0) {
          cdq = Math.ceil(G.clamp(left / (P.cdMax[id] || left), 0, 1) * 60) / 60;
          numTxt = left >= 1 ? String(Math.ceil(left)) : left.toFixed(1);
        }
        const cost = hud.cost[id];
        na = (cost > 0 && (blood ? P.life <= cost : P.mana < cost)) || !!(chg && chg.stk && chg.n < 1);
      }
      // 职业（class-d2）：放不出来的宝石格子变灰，按下时说明原因（没有职业时不查）
      const blk = id && i !== W_SLOT && G.save.cls ? G.castBlock(id) : null;
      if (!!blk !== !!s.blk) {
        s.blk = !!blk;
        s.el.classList.toggle('cls-off', !!blk);
      }
      // 冷却自然走完：闪一下。按下却放不出来：格子抖一下并说明原因
      const held = !st.paused && slotDown(i);
      if (id && !P.dead) {
        if (s.left > 0 && s.left < 0.3 && left <= 0) slotFx(s, 'ready', '', now);
        if (held && !s.held) {
          const sk = G.SKILLS[id];
          const shift = !!(G.input.keys.ShiftLeft || G.input.keys.ShiftRight);
          if (sk.kind === 'aura') slotFx(s, s.aoff ? 'deny' : 'ready', s.aoff ? G.T('保留不足') : '', now); // 光环：按了也只是亮一下，提示它一直生效（保留放不下时说明为什么没生效）
          else if (blk) slotFx(s, 'deny', blk.why === 'cls' ? G.T('职业用不了') : G.T('武器不对'), now);
          else if (sk.kind === 'summon' && !shift) slotFx(s, 'ready', '', now); // 召唤：按键是自动召唤的开关，不是施放
          else if (i === W_SLOT && rw && !rw.gauge.full) slotFx(s, 'deny', G.TF('{g}未满', { g: rw.gauge.name }), now); // 远程武器的 R 要量表灌满
          else if (left > 0.15) slotFx(s, 'deny', G.T('冷却中'), now);
          else if (chg && chg.stk && chg.n < 1) slotFx(s, 'deny', G.T('层数不足'), now); // 影步连斩：层数用完了
          else if (na) slotFx(s, 'deny', blood ? G.T('生命不足') : G.T('魔力不足'), now);
        }
      } else if (i === W_SLOT && !P.dead && held && !s.held) {
        slotFx(s, 'deny', wpn ? G.T('没有武器技') : G.T('没有武器'), now); // R 格空着也按了：说清楚为什么放不出来
      }
      s.left = left;
      s.held = held;
      // 光环保留放不下（超过 90%，见 G.auraFits）：格子变暗、角标「保留不足」
      const aoff = !!(id && G.SKILLS[id] && G.SKILLS[id].kind === 'aura' && !G.auraOn(id));
      if (aoff !== !!s.aoff) {
        s.aoff = aoff;
        s.el.classList.toggle('aoff', aoff);
        const tag = s.el.querySelector('.s-auto');
        if (tag) tag.textContent = aoff ? G.T('保留不足') : G.T('自动');
      }
      // 装填（imbue）开着：格子亮一圈元素色的边（开关的状态；世界里看投射物的拖尾）
      const ion = !!(id && G.SKILLS[id] && G.SKILLS[id].kind === 'imbue' && G.imbueOn && G.imbueOn() === id);
      if (ion !== !!s.ion || (ion && s.imbC !== G.SKILLS[id].color)) {
        s.ion = ion;
        s.imbC = ion ? G.SKILLS[id].color : '';
        s.el.classList.toggle('imb-on', ion);
        if (ion) s.el.style.setProperty('--imb', G.SKILLS[id].color);
      }
      // 装填的格子：悬停 / 触屏长按出详情（名字、做什么、Alt 里的细节）
      const itip = id && G.SKILLS[id] && G.SKILLS[id].kind === 'imbue' ? 'txt:' + (G.SKILLS[id].full || G.SKILLS[id].name) + '：' + String(G.SKILLS[id].desc).replace(/<[^>]+>/g, '') + (G.SKILLS[id].alt ? ' ' + G.SKILLS[id].alt : '') : '';
      if (itip !== (s.itip || '')) {
        s.itip = itip;
        if (itip) s.el.dataset.tip = itip;
        else delete s.el.dataset.tip;
      }
      if (s.fx && now - s.fxT > 620) {
        s.el.classList.remove(s.fx);
        s.fx = '';
      }
      if (cdq !== s.cdq) {
        s.cdq = cdq;
        s.cd.style.setProperty('--cd', cdq);
      }
      if (numTxt !== s.numTxt) {
        if (!numTxt !== !s.numTxt) s.el.classList.toggle('cooling', !!numTxt);
        s.numTxt = numTxt;
        s.num.textContent = numTxt;
      }
      if (na !== s.na) {
        s.na = na;
        s.el.classList.toggle('na', na);
      }
      const casting = !!(P.cast && P.cast.slot === i);
      if (casting !== s.casting) {
        s.casting = casting;
        s.el.classList.toggle('casting', casting);
      }
      const auto = i !== W_SLOT && !!id && G.SKILLS[id].kind === 'summon' && G.autoSummonOn(id) && !blk; // 变灰的不补，也不转光圈
      if (auto !== s.auto) {
        s.auto = auto;
        s.el.classList.toggle('auto', auto);
      }
    }

    updateGauge(rw);
    updateUltHud(now);

    // 武器技的新手提示亮着时，R 格跟着一闪一闪，指给玩家看
    const wHint = !!(coach.cur && (coach.cur.id === 'wskill' || coach.cur.id === 'rgauge') && coach.state === 'show');
    if (wHint !== hud.wHint) {
      hud.wHint = wHint;
      hud.slots[W_SLOT].el.classList.toggle('hint', wHint);
    }

    // 经验条
    const x = hud.xp;
    if (S.level !== x.level) {
      x.level = S.level;
      x.need = G.xpNeed(S.level);
      x.lv.textContent = G.TF('等级 {n}', { n: S.level });
    }
    const xq = Math.round(G.clamp(S.xp / x.need, 0, 1) * 500) / 5;
    if (xq !== x.q) {
      x.q = xq;
      x.fill.style.transform = 'scaleX(' + xq / 100 + ')';
      x.pct.textContent = Math.floor(xq) + '%';
    }

    // 区域信息
    const z = hud.zone;
    const zcpt = compactUi();
    if (st.zone !== z.ref || st.tier !== z.tier || zcpt !== z.cpt) {
      z.ref = st.zone;
      z.tier = st.tier;
      z.cpt = zcpt;
      // 分片的区域（map-big）：窄屏 / 触屏的名字行直接写这一片的名字（「熔岩原」），第二行照旧；桌面名字行写区域，第二行前面加「熔岩原 1/3」
      const zd0 = st.zone.def;
      z.name.textContent = zcpt && zd0.areaName ? zd0.areaName : zd0.name;
      // 进区（toast-zero：不再弹区名 toast）：区名亮一下，告诉玩家换了地方
      z.name.classList.remove('fresh');
      void z.name.offsetWidth;
      z.name.classList.add('fresh');
      // 分片的区域：先写这是第几片（「熔岩原 1/3」），怪物等级按这一片算
      const zd = st.zone.def;
      z.sub.innerHTML =
        (zd.areaName && !zcpt ? zd.areaName + ' <b>' + ((zd.area | 0) + 1) + '/' + zd.areaN + '</b><i></i>' : '') +
        G.TF('怪物等级 <b>{lv}</b><i></i>轮回层级 <b>{tier}</b>', { lv: st.zone.level + (zd.areaLv || 0), tier: st.tier });
      if (z.seal) z.seal.innerHTML = sealChips(st.run && st.run.seal, 'hud');
      if (st.zone !== z.cardRef) {
        z.cardRef = st.zone;
        narrArea(st); // 区域卡（story-pack）：第一次进这一片
      }
    }

    // 首领血条。mini-presence：区域首领没交上手时，交上手的小首领用同一个框的小一号（.mini：窄、矮，名字后面一个「小首领 · 名号」的小签）；
    // 首领醒着就只显示首领（G.miniBar 见 openmap.js：最近一次交上手 / 挨打的那只，死了、睡回去、走远、换区收起）
    const b0 = st.boss;
    const bossUp = !!(b0 && b0.awake && !b0.dead);
    const b = bossUp ? b0 : G.miniBar ? G.miniBar() : null;
    const hb = hud.boss;
    const bossOn = !!b;
    // 顶上挂着条的那只小首领：头顶的名字 / 血条（world.js）和准星名牌不再重复画（同首领）
    G.barMini = !bossUp && b && b.mini ? b : null;
    if (bossOn !== hb.on) {
      hb.on = bossOn;
      hb.box.classList.toggle('on', bossOn);
    }
    if (bossUp !== hb.up) {
      hb.up = bossUp;
      if (bossUp) {
        G.sfx('boss');
        narrBoss(b0); // 首领开场白（story-pack）
      }
    }
    if (bossOn) {
      if (b !== hb.ref) {
        hb.ref = b;
        const mini = !bossUp && b.mini;
        hb.box.classList.toggle('mini', !!mini);
        if (mini) {
          const T = b.title && G.WANDERER.titles[b.title];
          hb.name.innerHTML = '<span class="bn">' + esc(b.name) + '</span><em class="bt">' + (T ? G.TF('小首领 · {name}', { name: esc(T.name) }) : G.T('小首领')) + '</em>';
        } else hb.name.textContent = b.name;
        // 名号（story-pack）：区域首领的血条下面一行小字（残影、熄烛者、小首领没有）。在框里占位，首领条的高度跟着变，msgLayout / 名牌照旧让开
        const B = !mini && b.isBoss && !b.pin && G.STORY.boss[b.bossKind];
        const ep = B && b.name === G.BOSSES[b.bossKind].name ? B.ep : '';
        if (hb.ep.textContent !== ep) hb.ep.textContent = ep;
        hb.box.classList.toggle('has-ep', !!ep);
        hb.q = -1;
        hb.hp = -1;
        hb.pq = -1;
        hb.ailSig = hb.resSig = null;
      }
      const bq = Math.round(G.clamp(b.hp / b.maxHp, 0, 1) * 1000) / 1000;
      if (bq !== hb.q) {
        hb.q = bq;
        hb.fill.style.transform = 'scaleX(' + bq + ')';
        hb.trail.style.transform = 'scaleX(' + bq + ')';
      }
      const hp = Math.max(0, Math.ceil(b.hp));
      if (hp !== hb.hp) {
        hb.hp = hp;
        hb.num.textContent = fmtInt(hp) + ' / ' + fmtInt(b.maxHp);
      }
      const enr = !!b.enraged;
      if (enr !== hb.enr) {
        hb.enr = enr;
        hb.box.classList.toggle('enraged', enr);
      }
      // 转阶段（boss-phase）：过了的门槛变暗；免疫的时候血条是钢色
      const gn = b.gate > 0 ? b.gate : 0, wd = b.gateT > 0;
      if (gn !== hb.gate) {
        hb.gate = gn;
        hb.gates.forEach((el, i) => el.classList.toggle('past', i < gn));
      }
      if (wd !== hb.ward) {
        hb.ward = wd;
        hb.box.classList.toggle('ward', wd);
      }
      const asig = ailSig(b);
      if (asig !== hb.ailSig) {
        hb.ailSig = asig;
        hb.ail.innerHTML = ailHtml(b, false);
      }
      // 元素抗性小签（血条左上，和右上的异常状态对称）
      const rsig = resSig(b);
      if (rsig !== hb.resSig) {
        hb.resSig = rsig;
        if (!hb.res) {
          hb.res = document.createElement('div');
          hb.res.id = 'boss-res';
          hb.box.appendChild(hb.res);
        }
        hb.res.innerHTML = resChips(b, false);
      }
      // 元素异常值：平时按累积量涨，触发中（重度冰缓 / 感电 / 刚爆燃）整段亮着闪动
      if (b.bu) {
        const on = { fire: b.blastT > 0, cold: b.bossChill > 0, light: b.shockT > 0 };
        for (const t of G.ELEMS) {
          const u = hb.bu[t];
          const q = on[t] ? 1 : Math.round(G.clamp(b.bu[t], 0, 1) * 200) / 200;
          if (q !== u.q) {
            u.q = q;
            u.fill.style.transform = 'scaleX(' + q + ')';
          }
          if (on[t] !== u.on) {
            u.on = on[t];
            u.el.classList.toggle('on', on[t]);
          }
        }
      }
      // 架势条：平时是剩余架势；破绽中变成金色，随破绽时间缩短
      const brk = b.brokenT > 0 && !b.executed; // 处决过之后只是在爬起来，不再提示
      if (brk !== hb.brk) {
        hb.brk = brk;
        hb.box.classList.toggle('broken', brk);
      }
      // 够不着的时候和头顶的提示说同一句话：「靠近处决」
      const bfar = brk && !G.execReach(b);
      if (bfar !== hb.far) {
        hb.far = bfar;
        hb.box.classList.toggle('far', bfar);
        hb.brkTxt.textContent = bfar ? G.T('靠近处决') : G.T('处决');
      }
      const pq = Math.round(G.clamp(brk ? b.brokenT / (b.brokenMax || 1) : b.poiseMax > 0 ? b.poise / b.poiseMax : 0, 0, 1) * 250) / 250;
      if (pq !== hb.pq) {
        hb.pq = pq;
        hb.poise.style.transform = 'scaleX(' + pq + ')';
      }
    } else {
      hb.ref = null;
      if (hb.brk) {
        hb.brk = false;
        hb.box.classList.remove('broken');
      }
    }

    // 连击计数：连续命中 2 次起显示，数字每涨一次弹一下；最后 0.8 秒变淡，断了就收起
    const cb = hud.combo;
    const cn = P.dead ? 0 : P.chain.n;
    if (cn !== cb.n) {
      if (cn >= 2 && cn > cb.n) {
        cb.num.textContent = cn;
        const tier = cn >= 50 ? 3 : cn >= 25 ? 2 : cn >= 10 ? 1 : 0;
        cb.el.classList.remove('pop');
        void cb.el.offsetWidth; // 重新触发弹跳动画
        cb.el.className = 'on pop t' + tier;
        cb.fading = false;
      } else if (cn < 2) {
        cb.el.className = '';
        cb.fading = false;
      }
      cb.n = cn;
    }
    if (cn >= 2) {
      const cq = Math.round(G.clamp(P.chain.t / 2.5, 0, 1) * 48) / 48;
      if (cq !== cb.q) {
        cb.q = cq;
        cb.bar.style.transform = 'scaleX(' + cq + ')';
      }
      const fading = P.chain.t < 0.8;
      if (fading !== cb.fading) {
        cb.fading = fading;
        cb.el.classList.toggle('fading', fading);
      }
    }

    // 背包里还没看过的新物品数
    const bn = hud.bagN;
    if (ui.fresh.size !== bn.n) {
      bn.n = ui.fresh.size;
      bn.el.textContent = bn.n ? String(bn.n) : '';
      bn.el.classList.toggle('on', bn.n > 0);
    }

    // 没花的技能点（还有能学的技能）：技能键旁一个点；触屏顶栏的技能键跟着它（touch.js）
    const sd = hud.skDot;
    if (sd.el && sd.on !== hud.skFree) {
      sd.on = hud.skFree;
      sd.el.classList.toggle('on', sd.on);
    }

    // 未分配天赋点提醒
    const r = hud.remind;
    if (hud.free !== r.n) {
      r.n = hud.free;
      r.el.classList.toggle('on', r.n > 0);
      if (r.n > 0) r.el.innerHTML = G.TF('有 <b>{n}</b> 点天赋尚未分配<kbd>P</kbd>', { n: r.n });
    }

    // 受伤闪红 + 濒死脉动
    const v = hud.vig;
    let op = 0;
    const hk = 1 - (now - v.hurtAt) / 480;
    if (hk > 0) op = hk * 0.9;
    const lf = P.maxLife > 0 ? P.life / P.maxLife : 1;
    const lowOn = lf < LOW_LIFE && !P.dead;
    if (lowOn) {
      const low = ((LOW_LIFE - lf) / LOW_LIFE) * 0.34 + 0.1;
      if (low > op) op = low;
    }
    op = Math.round(op * 50) / 50;
    if (op !== v.q) {
      v.q = op;
      v.el.style.opacity = op;
    }
    // 濒死警告：屏幕边缘随心跳一下一下地亮，越危险跳得越快
    const lw = hud.low;
    if (lowOn !== lw.on) {
      lw.on = lowOn;
      lw.el.classList.toggle('on', lowOn);
      lw.orb.classList.toggle('low', lowOn);
      if (!lowOn) lw.el.classList.remove('beat');
    }
    if (lowOn && !st.paused && now - lw.beatT > 620 + (lf / LOW_LIFE) * 520) {
      lw.beatT = now;
      lw.el.classList.remove('beat');
      void lw.el.offsetWidth; // 重新触发一次脉冲动画
      lw.el.classList.add('beat');
      G.sfx('heart');
    }

    // 死亡遮罩
    const dead = !!P.dead;
    if (dead !== hud.death.on) {
      hud.death.on = dead;
      hud.death.el.classList.toggle('on', dead);
      const pin = st.pin && !st.pin.done ? st.pin : null; // 余烛殿：倒下熄一盏魂灯（toast-zero：写在这里，不弹 toast）
      if (dead && pin) hud.death.sub.textContent = pin.lives > 1 ? G.TF('熄了一盏魂灯 · 还剩 {n} 盏 · 即将在门外重燃', { n: pin.lives - 1 }) : G.T('最后一盏魂灯熄了 · 退还部分烛芯');
      else if (dead) hud.death.sub.textContent = P.respawnAt ? G.T('即将在首领的竞技场门外重燃') : G.T('即将在区域入口重燃');
    }

    updateMinionBar();
    updateWorldUi(now);
    updateCoach(now);
  }

  // ---------- 召唤物条 ----------
  // 守像排最前，其余按召唤的先后；格子复用，只在数值变化时写 DOM
  function mnChip(i) {
    const m = hud.mn;
    let c = m.chips[i];
    if (c) return c;
    const d = document.createElement('div');
    d.className = 'mn';
    d.innerHTML = '<div class="mn-icon"><i class="ico"></i><b class="mn-t"></b></div><div class="mn-hp"><i></i></div><div class="mn-tc"><i></i></div>';
    m.root.appendChild(d);
    c = { el: d, img: d.querySelector('.ico'), hp: d.querySelector('.mn-hp > i'), tc: d.querySelector('.mn-tc > i'), tTxt: d.querySelector('.mn-t'), kind: '', q: -1, low: null, tq: -1, tn: '', ready: null, rise: null, on: false };
    m.chips.push(c);
    return c;
  }
  function updateMinionBar() {
    const m = hud.mn;
    const src = liveMinions();
    const list = m.list;
    list.length = 0;
    for (let i = 0; i < src.length; i++) {
      const x = src[i];
      if (x && !x.dead && x.kind === 'colossus') list.push(x);
    }
    for (let i = 0; i < src.length; i++) {
      const x = src[i];
      if (x && !x.dead && x.kind !== 'colossus' && x.kind !== 'pyre') list.push(x);
    }
    for (let i = 0; i < src.length; i++) {
      const x = src[i];
      if (x && !x.dead && x.kind === 'pyre') list.push(x);
    }
    const on = list.length > 0 && !G.player.dead;
    if (on !== m.on) {
      m.on = on;
      m.root.classList.toggle('on', on);
    }
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      const c = mnChip(i);
      const kind = x.kind === 'colossus' || x.kind === 'pyre' ? x.kind : 'thrall';
      if (!c.on || c.kind !== kind) {
        c.on = true;
        c.kind = kind;
        c.el.className = 'mn ' + kind;
        const sid = x.skill && G.SKILLS[x.skill] ? x.skill : kind;
        c.img.className = 'ico ' + (G.SKILLS[sid] ? IC.cls('sk-' + sid) : '');
        c.q = c.tq = -1;
        c.tn = '';
        c.ready = c.low = c.rise = null;
      }
      const f = x.maxHp > 0 ? G.clamp(x.hp / x.maxHp, 0, 1) : 0;
      const q = Math.round(f * 50) / 50;
      if (q !== c.q) {
        c.q = q;
        c.hp.style.transform = 'scaleX(' + q + ')';
      }
      const low = f < 0.35;
      if (low !== c.low) {
        c.low = low;
        c.el.classList.toggle('low', low);
      }
      const rise = x.rising > 0;
      if (rise !== c.rise) {
        c.rise = rise;
        c.el.classList.toggle('rise', rise);
      }
      if (kind === 'colossus') {
        // 嘲讽：冷却中时条从空涨到满、角上写剩余秒数；转好时角标亮起
        const max = x.tauntCdMax > 0 ? x.tauntCdMax : 0;
        const left = Math.max(0, x.tauntCd || 0);
        const tq = max > 0 ? Math.round((1 - G.clamp(left / max, 0, 1)) * 40) / 40 : 1;
        if (tq !== c.tq) {
          c.tq = tq;
          c.tc.style.transform = 'scaleX(' + tq + ')';
        }
        const ready = left <= 0.05;
        if (ready !== c.ready) {
          c.ready = ready;
          c.el.classList.toggle('ready', ready);
        }
        const tn = ready ? G.T('嘲') : String(Math.ceil(left));
        if (tn !== c.tn) {
          c.tn = tn;
          c.tTxt.textContent = tn;
        }
      } else if (kind === 'pyre') {
        // 焚骨祭司：下面一道焰蓄条，攒满时整枚图标亮起（马上放坠焰 / 灼链）
        const max = x.ctx && x.ctx.minion && x.ctx.minion.charge ? x.ctx.minion.charge.max : 0;
        const tq = max > 0 ? Math.round(G.clamp((x.charge || 0) / max, 0, 1) * 28) / 28 : 0;
        if (tq !== c.tq) {
          c.tq = tq;
          c.tc.style.transform = 'scaleX(' + tq + ')';
        }
        const ready = tq >= 1 || x.state === 'beam' || x.state === 'meteor';
        if (ready !== c.ready) {
          c.ready = ready;
          c.el.classList.toggle('ready', ready);
        }
      }
    }
    for (let i = list.length; i < m.chips.length; i++) {
      const c = m.chips[i];
      if (c.on) {
        c.on = false;
        c.kind = '';
        c.el.className = 'mn off';
      }
    }
  }

  function hurt() {
    hud.vig.hurtAt = performance.now();
  }

  const LOW_LIFE = 0.35;
  // 技能栏第 i 格对应的输入此刻是否按着（与 game.js 的判定一致，不含按键缓冲）
  function slotDown(i) {
    const inp = G.input;
    if (i === 0) return inp.mouse.b[0];
    if (i === 1) return inp.mouse.b[2];
    return !!inp.keys[i === 2 ? 'KeyQ' : i === 3 ? 'KeyE' : 'KeyR'];
  }
  // 技能消耗：武器技可能还没接进 skillCtx，算不出来就当没有消耗
  function skillCost(id) {
    try {
      const c = G.skillCtx(id).cost;
      return isFinite(c) ? c : 0;
    } catch (e) {
      return 0;
    }
  }
  function slotFx(s, kind, text, now) {
    if (s.fx) s.el.classList.remove(s.fx);
    void s.el.offsetWidth;
    s.fx = kind;
    s.fxT = now;
    s.bubble.textContent = text;
    s.el.classList.add(kind);
    G.sfx(kind);
  }

  // 敌人身上的异常状态
  // 元素异常值触发后的状态：爆燃（刚炸过，亮 1 秒）、冻结、冰缓（首领的重度冰缓，或冰霜异常值带来的轻度冰缓）、感电
  const AIL_NAME = { burn: G.T('爆燃'), chill: G.T('冰缓'), freeze: G.T('冻结'), shock: G.T('感电'), stun: G.T('眩晕'), bleed: G.T('流血') };
  function ailList(e) {
    const out = [];
    if (e.blastT > 0) out.push('burn');
    if (e.freeze > 0) out.push('freeze');
    else if (e.bossChill > 0 || (e.bu && e.bu.cold > 0)) out.push('chill'); // 轻度冰缓有保底：异常值不为空就在减速
    if (e.shockT > 0) out.push('shock');
    if (e.stunT > 0) out.push('stun');
    if (G.bleedStacks(e) > 0) out.push('bleed'); // 流血（skill-expand）
    return out;
  }
  const ailSig = (e) => ailList(e).join(',');
  function ailHtml(e, named) {
    return ailList(e).map((a) => '<span class="ail ' + a + '">' + IC.ail(a) + (named ? AIL_NAME[a] : '') + '</span>').join('');
  }
  // 敌人的元素抗性小签（名牌、首领血条）：「抗火 15%」，前面一面元素色的小盾（纯 CSS，不画图标画布）；感电压低时变暗、写压低后的数。
  // 没有抗性的敌人不出。alt：名牌上带「按住 Alt 查看详情」
  const RES_CH = { fire: G.T('火', 'res'), cold: G.T('冰', 'res'), light: G.T('雷', 'res') };
  function resSig(e) {
    let s = '';
    for (const t of G.ELEMS) {
      const r = G.enemyResNow(e, t);
      if (r) s += t + r;
    }
    return s + (e.shockT > 0 ? 's' : '');
  }
  function resChips(e, alt) {
    let h = '', d = '';
    for (const t of G.ELEMS) {
      const r0 = G.enemyRes(e, t);
      if (!r0) continue;
      const r = G.enemyResNow(e, t);
      h += '<span class="res-chip' + (r < r0 ? ' low' : '') + '" style="--ac:' + G.TYPE_COLOR[t] + '"><i></i>' + G.TF('抗{el} {r}%', { el: RES_CH[t], r }) + '</span>';
      const rs = Math.max(0, r0 - G.ENEMY_RES.shock);
      d += rs > 0 ? G.TF('{type}伤害 −{r0}%；感电时抗性降到 {rs}%。', { type: G.TYPE_NAME[t], r0, rs }) : G.TF('{type}伤害 −{r0}%；感电时抗性归零。', { type: G.TYPE_NAME[t], r0 });
    }
    if (!h) return '';
    return h + (alt ? altBox(d + G.TF('破障、元素穿透能把抗性压到负数（最低 −{n}%）。', { n: Math.abs(G.ENEMY_RES.floor) })) : '');
  }

  // ============================================================
  // 烬铸 / 渊契掉落：屏幕正中的大字提示（几秒后淡出）。
  // 上一条还没放完又来一条（同一只首领同时掉渊契和烬铸）：新的占正中的大字，先到的缩成一行排在下面（#big-toast-stack），
  // 各自放满自己的时间（被挤下去的至少再留 BT_KEEP 毫秒），谁也不会被顶掉；排着的超过 BT_MAX 条时只留最新的 BT_MAX - 1 条，其余并成「另有 N 件珍品」
  // ============================================================
  const BT_SHOW = 4300, BT_KEEP = 2600, BT_MAX = 3;
  let btCur = null; // 正中那一条：{ title, name, color, until }
  const btStack = []; // 缩到下面的几条（先到的在前）
  function btStackRender() {
    let box = el.bigToastStack;
    if (!box) {
      box = el.bigToastStack = document.createElement('div');
      box.id = 'big-toast-stack';
      document.body.appendChild(box);
      msgWatch(box);
    }
    const now = performance.now();
    for (let i = btStack.length - 1; i >= 0; i--) if (btStack[i].until <= now) btStack.splice(i, 1);
    const rows = btStack.length > BT_MAX ? btStack.slice(btStack.length - (BT_MAX - 1)) : btStack.slice();
    let html = rows
      .slice()
      .reverse()
      .map((b) => '<div class="bts-row" style="--c:' + esc(b.color || '#ff9b3d') + '"><span class="bts-t">' + esc(b.title) + '</span>' + esc(b.name) + '</div>')
      .join('');
    if (btStack.length > rows.length) html += '<div class="bts-row bts-more">' + G.TF('另有 {n} 件珍品', { n: btStack.length - rows.length }) + '</div>';
    box.innerHTML = html;
    box.classList.toggle('on', btStack.length > 0);
    clearTimeout(box._t);
    if (btStack.length) box._t = setTimeout(btStackRender, Math.max(30, Math.min.apply(null, btStack.map((b) => b.until)) - now + 5));
  }
  // 收起全部大字提示（正中那条和排在下面的）：测试用
  function bigToastReset() {
    btCur = null;
    btStack.length = 0;
    if (el.bigToastStack) btStackRender();
    const box = el.bigToast;
    if (box) {
      clearTimeout(box._t1);
      clearTimeout(box._t2);
      box.classList.remove('on', 'out');
    }
  }
  function bigToast(title, name, color, sub) {
    let box = el.bigToast;
    if (!box) {
      box = el.bigToast = document.createElement('div');
      box.id = 'big-toast';
      document.body.appendChild(box);
      msgWatch(box);
    }
    const now = performance.now();
    if (btCur && btCur.until > now) {
      btCur.until = Math.max(btCur.until, now + BT_KEEP * ui.msgLife);
      btStack.push(btCur);
    }
    btCur = { title, name, color, until: now + BT_SHOW * ui.msgLife };
    btStackRender();
    box.innerHTML = '<div class="bt-t">' + esc(title) + '</div><div class="bt-n">' + esc(name) + '</div>' + (sub ? '<div class="bt-s">' + esc(sub) + '</div>' : '');
    if (color) box.style.setProperty('--c', color);
    box.classList.toggle('rq', color === G.RELIC_COLOR); // 渊契：底色和光晕换成冷的翠色
    box.classList.remove('on', 'out');
    void box.offsetWidth; // 重新触发入场动画
    box.classList.add('on');
    clearTimeout(box._t1);
    clearTimeout(box._t2);
    box._t1 = setTimeout(() => box.classList.add('out'), 3600 * ui.msgLife);
    box._t2 = setTimeout(() => box.classList.remove('on', 'out'), 4300 * ui.msgLife);
  }

  // ============================================================
  // 存档提示条：没写进去（满了 / 隐私模式）、迁移没做成、另一个标签页改了存档。一直挂着，不会自己淡掉
  // fail：下一次写成功就收起（也能点 × 关掉）；stale：只能刷新，关不掉
  // ============================================================
  const SAVE_BAR = {
    fail: G.T('存档没写进去：浏览器存储满了或不能用。进度先留在内存里，关掉页面就没了。'),
    legacy: G.T('存档备份没写进去（存储满了或不能用），这次先只用一个存档，下次打开再试。'),
    stale: G.T('这个存档在另一个标签页里改过了。这里不再存档，免得互相覆盖，刷新后接着玩。'),
  };
  let saveBarKind = null;
  function saveBar(kind, force) {
    const bar = el.saveBar || (el.saveBar = $('save-bar'));
    if (!bar) return saveBarKind;
    if (saveBarKind === 'stale' && !force) return saveBarKind; // 刷新提示一旦出来就一直在
    if (!kind) {
      if (saveBarKind === 'legacy' && !force) return saveBarKind; // 写成功不收迁移的提示，要点 ×
      saveBarKind = null;
      bar.className = '';
      bar.innerHTML = '';
      return null;
    }
    saveBarKind = kind;
    bar.className = 'on ' + kind;
    bar.innerHTML = '<span>' + SAVE_BAR[kind] + '</span>' +
      (kind === 'stale' ? G.T('<button type="button" tabindex="-1" class="btn sm primary" data-sb="reload">刷新</button>') : '<button type="button" tabindex="-1" class="btn sm" data-sb="close">×</button>');
    return kind;
  }

  // ============================================================
  // 飘字提示（toast）
  // ============================================================
  // toast-zero：toast 只留给少数重要的时刻（首次击败首领、轮回层级解锁、升级、渊式切换、选职业、余烛殿），
  // 别的提示都写在玩家正看着的地方（拾取记录、面板里的小字、事件条、追踪条、死亡遮罩）。
  // 同一时刻只亮一条：后来的排队（最多 TOAST_QMAX 条，同一个 key 的并成一条）；同一个 key 60 秒内最多一次。
  // opt.key：节流 / 合并用（缺省为文字本身）；opt.replace：同一个 key 正亮着或排着时改写那一条，不受 60 秒限制
  const TOAST_SHOW = 2400, TOAST_FADE = 500, TOAST_GAP = 60000, TOAST_QMAX = 3;
  let lastToast = { msg: '', t: 0 }; // 最近一条真正亮出来的（旁白卡等它出完再放）
  let toastCur = null; // 正亮着的：{ key, msg, el, out（在淡出） }
  const toastQueue = [];
  const toastKeyAt = {};
  const toastStats = { shown: 0, keys: {} }; // 测试 / 计数读：这次页面里一共亮过几条
  // icon：可选的图标 HTML（G.icons.* 的返回值），显示在文字前面
  function toast(msg, color, icon, opt) {
    msg = touchText(msg);
    const key = (opt && opt.key) || msg;
    const now = performance.now();
    if (opt && opt.replace) {
      if (toastCur && toastCur.key === key && !toastCur.out) {
        toastPaint(toastCur.el, msg, color, icon);
        toastCur.msg = msg;
        toastTimer(TOAST_SHOW * ui.msgLife);
        return;
      }
      const q = toastQueue.find((o) => o.key === key);
      if (q) return void Object.assign(q, { msg, color, icon });
    } else {
      if (now - (toastKeyAt[key] === undefined ? -1e9 : toastKeyAt[key]) < TOAST_GAP) return;
      if ((toastCur && toastCur.key === key) || toastQueue.some((o) => o.key === key)) return;
    }
    toastKeyAt[key] = now;
    toastQueue.push({ key, msg, color, icon });
    while (toastQueue.length > TOAST_QMAX) toastQueue.shift();
    if (!toastCur) toastPump();
  }
  function toastPaint(d, msg, color, icon) {
    d.classList.toggle('has-icon', !!icon);
    if (icon) {
      d.innerHTML = icon;
      d.appendChild(document.createTextNode(msg));
    } else d.textContent = msg;
    if (color) d.style.setProperty('--c', color);
  }
  // 按真实时间放（setTimeout）：面板开着、游戏暂停时照样走完。当前这条到时淡出，淡出完了放队里的下一条
  let toastT = 0;
  function toastTimer(ms) {
    clearTimeout(toastT);
    toastT = setTimeout(toastPump, ms);
  }
  function toastPump() {
    if (toastCur) {
      if (!toastCur.out) {
        toastCur.out = true;
        toastCur.el.classList.add('out');
        return toastTimer(TOAST_FADE);
      }
      if (toastCur.el.parentNode) toastCur.el.parentNode.removeChild(toastCur.el);
      toastCur = null;
    }
    const o = toastQueue.shift();
    if (!o) return;
    const box = el.toasts || (el.toasts = $('toasts'));
    const d = document.createElement('div');
    d.className = 'toast';
    toastPaint(d, o.msg, o.color, o.icon);
    box.appendChild(d);
    toastCur = { key: o.key, msg: o.msg, el: d, out: false };
    lastToast = { msg: o.msg, t: performance.now() };
    toastStats.shown++;
    toastStats.keys[o.key] = (toastStats.keys[o.key] || 0) + 1;
    toastTimer(TOAST_SHOW * ui.msgLife);
  }
  function toastReset() {
    lvlToast.at = -1e9;
    lvlToast.pend = 0;
    lvlToast.skPend = 0;
    clearTimeout(toastT);
    toastQueue.length = 0;
    if (toastCur && toastCur.el.parentNode) toastCur.el.parentNode.removeChild(toastCur.el);
    toastCur = null;
    for (const k in toastKeyAt) delete toastKeyAt[k];
  }
  // 有没花的技能点、还有能学的技能（HUD 技能键、面板页签上的点）
  const skPtDot = () => !!(G.save && G.skillPoints && G.skillPoints().free > 0 && G.learnable().length > 0);
  // 升级（game.js）：这条还亮着或排着时又升了：改写成最新的等级、天赋点加在一起，不另弹一条。
  // 上一条升级提示出来不到 60 秒又升了：不再弹（金环、经验条、「有 N 点天赋尚未分配」照常在），点数记着，算进下一条升级提示
  const lvlToast = { pts: 0, sk: 0, at: -1e9, pend: 0, skPend: 0 };
  function levelToast(level, gained) {
    const now = performance.now();
    const live = (toastCur && toastCur.key === 'lvl' && !toastCur.out) || toastQueue.some((o) => o.key === 'lvl');
    // 技能点（skillpt-live）：跨过的这几级给了几点（按等级推算，到上限就不再给）
    const sk = G.skillPtTotal ? G.skillPtTotal(level) - G.skillPtTotal(level - gained) : 0;
    if (!live && now - lvlToast.at < TOAST_GAP) {
      lvlToast.pend += gained;
      lvlToast.skPend += sk;
      return;
    }
    lvlToast.pts = live ? lvlToast.pts + gained : gained + lvlToast.pend;
    lvlToast.sk = live ? lvlToast.sk + sk : sk + lvlToast.skPend;
    lvlToast.pend = 0;
    lvlToast.skPend = 0;
    if (!live) lvlToast.at = now;
    const msg = lvlToast.sk > 0
      ? G.TF('等级提升：Lv {lv}（天赋点 +{n} · 技能点 +{k}）', { lv: level, n: lvlToast.pts, k: lvlToast.sk })
      : G.TF('等级提升：Lv {lv}（获得 {n} 点天赋点）', { lv: level, n: lvlToast.pts });
    toast(msg, '#ffd75e', null, { key: 'lvl', replace: true });
  }


  // ============================================================
  // 物品相关的 HTML 片段
  // ============================================================
  // 装备等级（item-level）：等级不够装不上；规则出来前就穿着的暂不生效（G.liveGear）
  const lvlOff = (it) => !!(it && G.lvlOff && G.lvlOff(it));
  const lvlNote = (it) => G.TF('等级不够：需要 {need} 级（你现在 {lv} 级）', { need: G.itemNeedLvl(it), lv: G.save.level });
  const worn = (it) => { const e = it && G.save.equip[it.slot]; return !!e && (e === it || e.uid === it.uid); };
  function findItem(uid) {
    const S = G.save;
    for (const it of S.bag) if (it.uid === uid) return { item: it, equipped: false };
    for (const slot of G.SLOTS) {
      const it = S.equip[slot];
      if (it && it.uid === uid) return { item: it, equipped: true };
    }
    return null;
  }

  // ============================================================
  // 换装评估：把物品临时换上身算一遍，再原样换回来
  // ============================================================
  const VD_TTL = 700; // 毫秒；地面名牌每帧都会问，面板重渲染时整体清空
  const vdCache = new Map(); // uid → { t, v }

  // 一个伤害来源在「总伤害」里怎么算（见 totalDps）：
  //   hold 一直在打的（召唤物、法术图腾、光环）：和别的来源同时存在，直接相加；
  //   cd   有冷却的技能：G.skillDps 已经把冷却摊进去了，所以也相加，但它出手的那段时间占掉主力技能的位置（busy）；
  //   fill 没有冷却、能一直放的（主力技能、右键普攻）：它们互相替代，只有最强的那个真正在打
  function srcKind(c) {
    if (c.minion && c.sk.mech !== 'pylon') return 'hold'; // 雷桩不是实体，按施放折算
    if (c.totem || c.reserve > 0) return 'hold';
    return c.cd > castT(c) ? 'cd' : 'fill';
  }
  // 一直在打的那一类叫什么（写在「总伤害」那一行里）
  const HOLD_NAME = { m: G.T('召唤物', 'vd'), t: G.T('图腾', 'vd'), a: G.T('光环', 'vd') };
  const holdOf = (c) => (c.minion && c.sk.mech !== 'pylon' ? 'm' : c.totem ? 't' : 'a');
  const castT = (c) => Math.max((c.cycle || c.time) + c.stopAvg, 0.01); // 一次出手占用的时间（含顿帧）

  function statSnap() {
    const P = G.player;
    const save = G.save;
    const dps = {};
    const src = {}; // 技能 id → { dps, kind, busy, gauge }：算总伤害用
    // 武器普攻（basic）不是学会的技能，但它就是右键
    const usable = (id) => !!(id && G.SKILLS[id] && (G.SKILLS[id].basic || save.skills[id]));
    const add = (id) => {
      if (src[id]) return src[id].dps;
      const c = G.skillCtx(id);
      let d = G.skillDps(c) || 0;
      const kind = srcKind(c);
      // 魔力不够、开不起来的光环不算进总伤害（换上这件装备之后开得起来了，总伤害就该涨）
      if (kind === 'hold' && c.reserve > 0 && G.auraOn && !G.auraOn(id)) d = 0;
      src[id] = { dps: d, kind, busy: kind === 'cd' ? castT(c) / c.cd : kind === 'fill' ? 1 : 0, gauge: !!c.sk.rgauge, hk: kind === 'hold' ? holdOf(c) : null };
      return d;
    };
    for (const i of [0, 2, 3]) {
      const id = save.bar[i];
      if (!usable(id) || dps[id] !== undefined) continue;
      dps[id] = add(id);
    }
    // 右键单独记：换武器会换掉右键的武器普攻（换了类型）或改变它的伤害
    const rid = G.slotSkill(1);
    const rmb = usable(rid) ? { id: rid, dps: add(rid) } : null;
    // R 键的武器技：换武器会换掉它（换类型）或改变它的伤害（同类型，等级 / 武器伤害不同）
    const wid = typeof G.weaponSkill === 'function' ? G.weaponSkill() : null;
    const ws = wid ? { id: wid, dps: add(wid) } : null;
    return {
      dps, rmb, ws, src, life: P.maxLife, mana: P.maxMana, armour: P.armour,
      rf: P.res.fire, rc: P.res.cold, rl: P.res.light, res: P.res.fire + P.res.cold + P.res.light,
      move: P.moveSpeed, regen: P.lifeRegen,
    };
  }
  // 这一套配置打单体的总伤害（估算）：一直在打的来源相加；冷却技能相加（秒伤已按冷却摊过），
  // 它们出手占掉的时间从主力技能那一份里扣掉；剩下的时间归能一直放的那几个技能，按各自的秒伤分
  // （Σd² / Σd：只有一个主力时就是它自己，有两个势均力敌的就取中间；秒伤低的副手技能拉不动这个数）。
  // 这样每个来源按它真正打出的那一份算，召唤物、图腾、光环不会因为「只占技能栏一格」就被当成四分之一
  function totalDps(s) {
    let hold = 0, cdSum = 0, busy = 0, fSum = 0, fSq = 0, cap = 0;
    const gauges = [];
    const hk = {};
    for (const id in s.src) {
      const o = s.src[id];
      if (o.kind === 'hold') { hold += o.dps; if (o.dps > 0) hk[o.hk] = 1; }
      else if (o.kind === 'cd') { cdSum += o.dps; busy += o.busy; }
      // R 键的量表技（熔光炮台、焚天炎爆……）没有冷却、攒满量表才放一次，G.skillDps 按「一直能放」折算，
      // 高得没法持续：按最强的普通填充技能封顶，不让它一个人决定总伤害
      else if (o.gauge) gauges.push(o.dps);
      else { fSum += o.dps; fSq += o.dps * o.dps; cap = Math.max(cap, o.dps); }
    }
    for (const g of gauges) {
      const d = Math.min(g, cap || g);
      fSum += d;
      fSq += d * d;
    }
    const fill = fSum > 0 ? fSq / fSum : 0;
    const t = hold + cdSum + Math.max(0, 1 - busy) * fill;
    // hold / t：一直在打的那几个来源占多少（召唤物按满编算，和技能卡、角色页一个口径）
    return { t, holdPct: t > 0 ? (hold / t) * 100 : 0, kinds: ['m', 't', 'a'].filter((k) => hk[k]).map((k) => HOLD_NAME[k]) };
  }
  // 粗略的「有效生命」：一半按物理（护甲对一次典型攻击的减免），一半按三种元素平均
  function effLife(s) {
    const hit = 9 * G.dmgScale(G.state.zone ? G.state.zone.level : G.save.level);
    const red = Math.min(0.8, s.armour / (s.armour + 10 * hit));
    const el3 = (1 / (1 - s.rf / 100) + 1 / (1 - s.rc / 100) + 1 / (1 - s.rl / 100)) / 3;
    return s.life * (0.5 / (1 - red) + 0.5 * el3);
  }

  // 返回 { badge: 'up' | 'down' | 'eq', score, empty, lines: [{ label, text, pct, good }] }；
  // 物品正穿在身上时返回 null。不改存档，不改当前生命 / 魔力，也不碰战斗中的状态（千目计数、双生待发、持续施放……，见 G.statTrial）。
  function verdict(item) {
    const save = G.save;
    const slot = item.slot;
    const cur = save.equip[slot];
    if (cur === item || (cur && cur.uid === item.uid)) return null;
    if (G.offClassItem && G.offClassItem(item)) return null; // 别的职业的武器（class-d2）：装不上，不比
    if (lvlOff(item)) return null; // 等级不够：装不上，不比
    const now = performance.now();
    const hit = vdCache.get(item.uid);
    if (hit && now - hit.t < VD_TTL) return hit.v;

    const a = statSnap();
    // 换上之后的数值：G.statTrial 按 dry 模式试算（不碰正在打的仗、不写存档、不动武器模型），算完原样还回去
    const b = G.statTrial(slot, item, statSnap);

    const lines = [];
    let faint = false; // 有变化，但小到不值得单列一行
    // 两边右键是同一个技能时，和技能栏上的技能一起比；不是同一个时单独列一行「右键：A → B」，再比两边右键的秒伤
    if (a.rmb && b.rmb && a.rmb.id === b.rmb.id) {
      if (a.dps[a.rmb.id] === undefined) a.dps[a.rmb.id] = a.rmb.dps;
      if (b.dps[b.rmb.id] === undefined) b.dps[b.rmb.id] = b.rmb.dps;
    } else if (a.rmb || b.rmb) {
      const nm = (r) => (r ? G.TF('「{name}」', { name: G.SKILLS[r.id].name }) : G.T('无'));
      lines.push({ label: G.T('右键'), text: nm(a.rmb) + ' → ' + nm(b.rmb), pct: null, neutral: true });
      const ra = a.rmb ? a.rmb.dps || 0 : 0;
      const rb = b.rmb ? b.rmb.dps || 0 : 0;
      const d = rb - ra;
      const pct = ra > 0 ? (d / ra) * 100 : null;
      if (Math.abs(d) >= 0.05 && (pct === null || Math.abs(pct) >= 0.5)) lines.push({ label: G.T('右键秒伤'), text: signed(d), pct, good: d > 0 });
      else if (Math.abs(d) > 1e-6) faint = true;
    }
    for (const id in Object.assign({}, a.dps, b.dps)) {
      const av = a.dps[id] || 0;
      const bv = b.dps[id] || 0;
      const d = bv - av;
      const pct = av > 0 ? (d / av) * 100 : null;
      // 秒伤变化不到 0.5% 的不列出来（否则会出现「+0.1 +0%」这种噪音行）
      if (Math.abs(d) >= 0.05 && (pct === null || Math.abs(pct) >= 0.5)) {
        lines.push({ label: G.TF('{name} 秒伤', { name: G.SKILLS[id].name }), text: signed(d), pct, good: d > 0 });
      } else if (Math.abs(d) > 1e-6) faint = true;
    }
    // 武器技：同一个技能时比秒伤（算进总伤害，见 totalDps）；换了另一类武器就只列出换成了什么
    if (a.ws && b.ws && a.ws.id === b.ws.id) {
      const d = b.ws.dps - a.ws.dps;
      const pct = a.ws.dps > 0 ? (d / a.ws.dps) * 100 : null;
      if (Math.abs(d) >= 0.05 && (pct === null || Math.abs(pct) >= 0.5)) {
        lines.push({ label: G.TF('武器技 {name} 秒伤', { name: G.SKILLS[a.ws.id].name }), text: signed(d), pct, good: d > 0 });
      } else if (Math.abs(d) > 1e-6) faint = true;
    } else if (a.ws || b.ws) {
      const nm = (w) => (w ? G.TF('「{name}」', { name: G.SKILLS[w.id].name }) : G.T('无'));
      lines.push({ label: G.T('武器技'), text: nm(a.ws) + ' → ' + nm(b.ws), pct: null, neutral: true });
    }
    const num = (label, d, unit, pct) => {
      if (Math.abs(d) >= 0.05) lines.push({ label, text: signed(d) + (unit || ''), pct: pct === undefined ? null : pct, good: d > 0 });
    };
    num(G.T('最大生命'), b.life - a.life, '', a.life > 0 ? ((b.life - a.life) / a.life) * 100 : undefined);
    num(G.T('护甲'), b.armour - a.armour);
    num(G.T('元素抗性合计'), b.res - a.res, '%');
    num(G.T('最大魔力'), b.mana - a.mana);
    num(G.T('移动速度'), (b.move / a.move - 1) * 100, '%');
    num(G.T('生命回复'), b.regen - a.regen, G.T(' /秒'));

    const ea = effLife(a);
    const def = ea > 0 ? (effLife(b) / ea - 1) * 100 : 0;
    const util = (a.mana > 0 ? (b.mana / a.mana - 1) * 15 : 0) + (b.move / a.move - 1) * 50 + (a.life > 0 ? ((b.regen - a.regen) / a.life) * 300 : 0);
    // 总伤害：每个来源按它真正打出的那一份加权（见 totalDps），而不是技能栏上每个技能各算四分之一。
    // 召唤师的仆从占六七成输出，以前只占四分之一的分量，角标会把「统御」说成不如「炽燃」
    const ta = totalDps(a);
    const tot = ta.t > 0 ? (totalDps(b).t / ta.t - 1) * 100 : 0;
    // 角标跟着总伤害走，所以把这个数直接写在第一行；变化不到 0.5% 的和技能行一样不写（噪音）。
    // 召唤物 / 图腾 / 光环占了一成半以上时顺便写出占比：这个数解释了角标为什么这么判（它们按满编算）
    if (Math.abs(tot) >= 0.5) {
      const at = Math.abs(tot);
      // 召唤物 / 图腾 / 光环占了一成半以上时在下面补一行占比：这个数解释了角标为什么这么判（它们按满编算）
      if (ta.holdPct >= 15 && ta.kinds.length) {
        lines.unshift({ label: G.TF('{what}占总伤害', { what: G.list(ta.kinds) }), text: Math.round(ta.holdPct) + '%', pct: null, neutral: true });
      }
      lines.unshift({ label: G.T('总伤害'), text: (tot >= 0 ? '+' : '-') + (at < 9.95 ? at.toFixed(1) : Math.round(at)) + '%', pct: null, good: tot > 0, total: true });
    }
    const score = tot + def + util;
    const v = { badge: score > 0.5 ? 'up' : score < -0.5 ? 'down' : 'eq', score, total: tot, empty: !cur, lines, faint };
    vdCache.set(item.uid, { t: now, v });
    return v;
  }
  const VD_GLYPH = { up: '▲', down: '▼', eq: '＝' };
  const VD_HEAD = { up: G.T('装备后更强'), down: G.T('装备后变弱'), eq: G.T('装备后基本持平') };

  function verdictBlock(v) {
    let h = '<div class="ic-vd vd-' + v.badge + '"><div class="vd-head"><b>' + VD_GLYPH[v.badge] + '</b>' +
      (v.empty ? G.T('这个部位还空着 · ') : '') + VD_HEAD[v.badge] + '</div>';
    if (!v.lines.length) h += '<div class="vd-line none">' + (v.faint ? G.T('秒伤的变化不到 0.5%，可以忽略') : G.T('与当前装备没有数值上的差别')) + '</div>';
    for (const l of v.lines) {
      // 百分比不到 10% 时带一位小数，不会把 0.6% 写成「+1%」或「+0%」
      const ap = l.pct === null ? 0 : Math.abs(l.pct);
      h += '<div class="vd-line ' + (l.neutral ? 'neutral' : l.good ? 'good' : 'bad') + '"><span>' + l.label + '</span><b>' + (l.neutral ? l.text : l.text.replace('-', '−')) + '</b>' +
        (l.pct === null ? '' : '<em>' + (l.pct >= 0 ? '+' : '−') + (ap < 9.95 ? ap.toFixed(1) : Math.round(ap)) + '%</em>') + '</div>';
    }
    return h + '</div>';
  }

  // 词缀某一阶的数值区间（与 items.js 的掷骰公式一致）
  function tierRange(def, tier) {
    return G.affixRange(def, tier);
  }
  function maxTierFor(ilvl) {
    let t = 0;
    for (let i = 0; i < G.TIER_ILVL.length; i++) if (G.TIER_ILVL[i] <= ilvl) t = i;
    return t;
  }

  // o：{ tag 顶部角标, vd 换装评估, hint 底部操作提示, affTips 词缀行可悬停看阶级区间, compact 烬铸卡片省掉来历等（详情栏用）,
  //      dock 手机的物品卡（compactUi）：基底名和物品等级并成一行（稀有度 · 部位卡片头上已经写了），烬铸 / 渊契的机制提到属性行前面，一打开就看得到 }
  function itemCard(item, o) {
    o = o || {};
    const L = G.itemLines(item);
    const off = lvlOff(item), idle = off && worn(item); // idle：穿在身上、等级不够暂不生效
    let h = '<div class="icard r' + item.rarity + (idle ? ' lvl-idle' : '') + '">';
    if (o.tag) h += '<div class="ic-tag">' + o.tag + '</div>';
    if (!o.noHead) {
      h += '<div class="ic-head">' + itemIcon(item) + '<div class="ic-ttl"><div class="ic-name">' + esc(G.itemName(item)) + '</div>';
      if (item.name !== item.baseName) h += '<div class="ic-base">' + esc(G.baseName(item)) + '</div>';
      h += '</div></div>';
    } else if (item.name !== item.baseName && !o.dock) h += '<div class="ic-base sh">' + esc(G.baseName(item)) + '</div>'; // 卡片头部已经有名字和图标：只补一行基底名
    const isW = item.slot === 'weapon';
    // 手机的物品卡：卡片头上已经有「稀有度 · 部位 · 等级」，这里只留基底名（左）和物品等级（右），省一行
    if (o.dock && o.noHead) h += '<div class="ic-meta dk"><span class="ic-base">' + (item.name !== item.baseName ? esc(G.baseName(item)) : '') + '</span><span>' + G.TF('物品等级 {n}', { n: item.ilvl }) + '</span></div>';
    else h += '<div class="ic-meta"><span>' + G.RARITY_NAME[item.rarity] + ' · ' + (isW ? G.SLOT_NAME.weapon + ' · ' + wTypeName(item.baseIdx | 0) : G.SLOT_NAME[item.slot]) + '</span><span>' + G.TF('物品等级 {n}', { n: item.ilvl }) + '</span></div>';
    // 职业（class-d2）：有职业的角色看武器时多一行「职业：X」，别的职业的标红（装不上）
    let req = '';
    if (isW && G.clsDef && G.clsDef()) {
      const wc = G.CLASSES[G.WTYPE_CLS[G.wTypeOfItem(item)]];
      const off = G.offClassItem(item);
      if (wc) req += '<div class="ic-cls' + (off ? ' off' : '') + '">' + G.TF('职业：{cls}', { cls: wc.name }) + (off ? G.TF(' · {cls}装不上', { cls: G.clsDef().name }) : '') + '</div>';
    }
    // 需要等级（物品等级 − 5，1–60 级）：2 级起才写；不够时标红，穿在身上的再写一行暂不生效
    const need = G.itemNeedLvl ? G.itemNeedLvl(item) : 1;
    if (need > 1 || off) req += '<div class="ic-need' + (off ? ' off' : '') + '">' + G.TF('需要等级 {n}', { n: need }) + (off ? G.TF('（你现在 {lv} 级）', { lv: G.save.level }) : '') + '</div>';
    h += o.dock && req ? '<div class="ic-req">' + req + '</div>' : req; // 手机：职业和需要等级排在同一行（放不下就折行）
    // 穿着、暂不生效的武器：伤害一节写替身的数（就是现在真正在用的），武器技也是替身的（烬铸技不生效）
    const si = idle && isW ? G.standInWeapon(item) : null;
    if (idle) h += '<div class="ic-need off idle">' + (si ? G.TF('暂不生效：按 {lv} 级普通武器算 {a}–{b}', { lv: si.ilvl, a: si.dmg[0], b: si.dmg[1] }) : G.TF('暂不生效，升到 {n} 级后生效', { n: need })) + '</div>';
    const U = (item.rarity === 3 && G.UNIQUES[item.uq]) || (item.rarity === 4 && G.RELICS[item.rq]);
    const mech = U ? '<div class="ic-uq' + (o.dock ? ' dk' : '') + '"><b>' + esc(U.mechName) + '</b><span>' + esc(U.mechDesc) + '</span>' + altBox(U.mechAlt ? esc(U.mechAlt) : '') + '</div>' : '';
    // 手机（dock）：机制提到属性行前面，一打开就看得到。渊契就在最上面；烬铸武器放在伤害和烬铸技那一行后面（weaponBlock 把小字说明挪到它下面）
    if (isW) h += weaponBlock(si || item, off ? null : o.cmp, U && o.dock ? mech : ''); // 等级不够的武器不和身上的比（装不上）
    else if (U && o.dock) h += mech;
    if (L.armour) h += '<div class="ic-line arm">' + G.TF('护甲 <b>{n}</b>', { n: L.armour }) + '</div>';
    // 暂不生效的武器：隐含属性也写替身的（在用的那一条，不压暗）
    if (si) h += si.imp ? '<div class="ic-line imp live">' + esc(G.itemLines(si).imp) + '</div>' : '';
    else if (L.imp) h += '<div class="ic-line imp">' + esc(L.imp) + '</div>';
    if (U) {
      // 烬铸：词缀行后面写区间（固定行不写），再给完美度、机制、来历和「无法改造」
      h += '<div class="ic-sep"></div>';
      L.affixes.forEach((a, i) => {
        const r = G.uniqueRange(item, i);
        const fixed = U.lines[i] && U.lines[i].fixed !== undefined;
        const rng = r[0] + '–' + r[1];
        // 词缀本身以括号结尾（如「（含渊缚）」）：区间并进同一对括号，不连着写两对
        const tail = !fixed && /）$/.test(a.text);
        h += '<div class="ic-line aff uq">' + esc(tail ? a.text.slice(0, -1) : a.text) + (fixed ? '' : tail ? '<em class="ic-rng in">，' + rng + '</em>）' : '<em class="ic-rng">（' + rng + '）</em>') + '</div>';
      });
      const pf = Math.round(G.uniquePerfect(item) * 100);
      h += '<div class="ic-perf"><span>' + G.TF('完美度 <b>{p}%</b>', { p: pf }) + '</span><i style="--p:' + pf + '%"></i></div>';
      if (!o.dock) h += mech;
      // 背包详情栏（o.compact）里省掉来历和「无法改造」（「无法改造」写在卡片下面，见 sheet），免得把按钮挤出窗口
      if (!o.compact) {
        if (U.lore) h += '<div class="ic-lore">' + esc(U.lore) + '</div>'; // 有几件没有来历，整行不出
        h += '<div class="ic-lock">' + lockText(item) + '</div>';
      }
    } else if (L.affixes.length) {
      h += '<div class="ic-sep"></div>';
      L.affixes.forEach((a, i) => {
        // 武器的本地词缀（只改这把武器的伤害）标一下，免得以为会再加一遍
        const af = item.affixes[i];
        const def = af && G.AFFIX_BY_ID[af.id];
        const local = !!(a.local || (def && (def.local || (G.LOCAL_STATS && G.LOCAL_STATS[def.stat]))));
        h += '<div class="ic-line aff ' + a.type + '"' + (o.affTips ? ' data-tip="aff:' + item.uid + ':' + i + '"' : '') + '><span class="ic-tier t' + a.tier + '">T' + a.tier + '</span>' + esc(a.text) +
          (local ? '<em class="ic-loc">' + G.T('已计入武器') + '</em>' : '') + '</div>';
      });
    } else {
      h += '<div class="ic-sep"></div><div class="ic-line none">' + G.T('没有词缀') + '</div>';
    }
    if (o.vd) h += verdictBlock(o.vd);
    if (item.lk) h += '<div class="ic-lk"><i class="lk-ico"></i>' + G.T('已锁定 · Ctrl+点击解锁') + '</div>';
    if (o.hint) h += '<div class="ic-hint">' + o.hint + '</div>';
    h += '</div>';
    return h;
  }

  // 烬铸 / 渊契「无法改造」的说法
  const lockText = (it) => (it.rarity === 3 ? G.TF('{r}武器无法改造', { r: G.RARITY_NAME[it.rarity] }) : G.TF('{r}无法改造', { r: G.RARITY_NAME[it.rarity] }));

  // 武器卡片上的伤害一节：物理伤害、每秒攻击、武器秒伤（cmp 给出时，每行后面标出与它相比的变化），以及自带的武器技
  // mech：手机物品卡上的烬铸机制（itemCard 的 dock）。给了就排成 伤害 → 武器技那一行 → 机制 → 小字说明，机制不用滚就看得到
  function weaponBlock(item, cmp, mech) {
    const w = wStats(item);
    const c = cmp && cmp !== item && cmp.uid !== item.uid ? wStats(cmp) : null;
    let h = '<div class="ic-wpn">', notes = '';
    if (w) {
      // d：差值；pct：是否带百分比
      const delta = (d, base, digits) => {
        if (!c || Math.abs(d) < (digits ? 0.005 : 0.05)) return c ? '<em class="wd-eq">＝</em>' : '';
        const p = base > 0 ? (d / base) * 100 : 0;
        const ap = Math.abs(p);
        return '<em class="' + (d > 0 ? 'wd-up' : 'wd-down') + '">' + (d > 0 ? '▲' : '▼') + (digits ? Math.abs(d).toFixed(2) : fmt1(Math.abs(d))) +
          (base > 0 ? '<i>' + (d > 0 ? '+' : '−') + (ap < 9.95 ? ap.toFixed(1) : Math.round(ap)) + '%</i>' : '') + '</em>';
      };
      h +=
        '<div class="ic-line wd"><span>' + G.T('物理伤害') + '</span><b>' + Math.round(w.min) + '–' + Math.round(w.max) + '</b>' + (c ? delta((w.min + w.max - c.min - c.max) / 2, (c.min + c.max) / 2) : '') + '</div>' +
        '<div class="ic-line wd"><span>' + G.T('每秒攻击') + '</span><b>' + w.aps.toFixed(2) + '</b>' + (c ? delta(w.aps - c.aps, c.aps, 2) : '') + '</div>' +
        '<div class="ic-line wd dps"><span>' + G.T('武器秒伤') + '</span><b>' + fmt1(w.dps) + '</b>' + (c ? delta(w.dps - c.dps, c.dps) : '') + '</div>';
      const b = wBase(item);
      if (b && b.caster) notes += '<div class="ic-wcmp">' + G.T('施法武器：武器伤害低，法术与召唤不看它') + '</div>';
      if (c) notes += '<div class="ic-wcmp">' + G.TF('箭头是与身上那把（秒伤 {dps}）相比', { dps: fmt1(c.dps) }) + '</div>';
      if (!mech) h += notes;
    }
    const wid = wSkillOf(item);
    if (wid) {
      const sk = G.SKILLS[wid];
      const cw = cmp ? wSkillOf(cmp) : null;
      const u = !!sk.uskill;
      const rp = u && sk.replaces && G.SKILLS[sk.replaces];
      h +=
        '<div class="ic-wsk' + (u ? ' uq' : '') + '" style="--c:' + sk.color + '"' + (u ? ' data-tip="wsk:' + wid + '"' : '') + '><span class="tc-skico sm">' + IC.skill(wid) + '</span><span><em>' + (u ? G.T('烬铸技 <kbd>R</kbd>') : G.T('武器技 <kbd>R</kbd>')) + '</em><b>' + sk.name + '</b></span>' +
        (sk.cd > 0 ? '<i>' + G.TF('冷却 {n} 秒', { n: fmt1(sk.cd) }) + '</i>' : '') + '</div>' + (mech ? mech + notes : '') +
        (u ? '<div class="ic-usk"><span class="u-d">' + esc(sk.desc) + '</span>' + (rp ? '<em>' + G.TF('替换这类武器的武器技「{name}」', { name: rp.name }) + '</em>' : '') + '</div>' : '') +
        (cw && cw !== wid ? '<div class="ic-wcmp">' + G.TF('换上后 <kbd>R</kbd> 从「{a}」变为「{b}」', { a: G.SKILLS[cw].name, b: sk.name }) + '</div>' : '');
    } else if (mech) h += mech + notes; // 没有武器技的烬铸（现在没有这种）：机制接在伤害后面
    return h + '</div>';
  }

  // 物品提示：卡片 + 换装评估，身上同部位有装备时并排列出来对比
  function itemTip(item, equipped, hint) {
    if (equipped) return itemCard(item, { tag: G.T('已装备'), hint });
    const eq = G.save.equip[item.slot];
    const card = itemCard(item, { vd: verdict(item), hint, cmp: eq });
    return eq ? '<div class="tip-pair">' + card + itemCard(eq, { tag: G.T('当前装备') }) + '</div>' : card;
  }

  function bagCell(item, sel, idx) {
    const v = verdict(item);
    return (
      '<div class="cell r' + item.rarity + (sel ? ' sel' : '') + (G.offClassItem && G.offClassItem(item) ? ' cls-off' : '') + (lvlOff(item) ? ' lvl-off' : '') + '" data-act="sel" data-item="' + item.uid + '" data-idx="' + idx + '" data-tip="item:' + item.uid + '" data-drag="item:' + item.uid + '">' +
      IC.item(item) +
      '<span class="c-ilvl">' + item.ilvl + '</span>' +
      (v ? '<span class="c-vd vd-' + v.badge + '">' + VD_GLYPH[v.badge] + '</span>' : '') +
      (item.affixes.length ? '<span class="c-aff">' + '<i></i>'.repeat(item.affixes.length) + '</span>' : '') +
      (ui.fresh.has(item.uid) ? '<span class="c-new"></span>' : '') +
      (item.lk ? '<span class="c-lk"><i class="lk-ico"></i></span>' : '') +
      '</div>'
    );
  }

  // ---------- 一键分解 ----------
  const BULK_ARM_MS = 4000;
  // 一键分解的范围：0 普通，1 含魔法，2 含稀有（含稀有时魔法也算上）
  const bulkCap = () => (G.save.opts.salvageRare ? 2 : G.save.opts.salvageMagic ? 1 : 0);
  // 换装评估为 ▲（装备后更强）的稀有物品留下，不一键分解（评估只读，和浮窗里的是同一个）
  // 等级不够的稀有物品（item-level）没法评估，也留下：升级后可能用得上，不在一键分解里悄悄分掉
  const bulkKeep = (it) => {
    if (it.rarity !== 2) return false;
    if (lvlOff(it)) return true;
    const v = verdict(it);
    return !!v && v.badge === 'up';
  };
  const bulkPlan = () => G.salvagePlan(bulkCap(), bulkKeep);
  // 这一批分解能得多少火星（固定的数，不掷骰子）
  const sparkRes = (n) => '<span class="res-cur spark-c">' + IC.spark() + G.TF('{n} 火星', { n: fmtInt(n) }) + '</span>';
  const bulkExpectHtml = (plan) => sparkRes(plan.reduce((a, it) => a + G.salvageSpark(it), 0));
  // 上膛时按钮的浮窗：这一批会留下什么
  function bulkKeepText() {
    const bag = G.save.bag;
    const lk = bag.filter((it) => it.lk && it.rarity <= 2).length;
    const up = bag.filter((it) => it.rarity === 2 && !it.lk && !lvlOff(it) && bulkKeep(it)).length;
    const lv = bag.filter((it) => it.rarity === 2 && !it.lk && lvlOff(it)).length;
    const top = bag.filter((it) => it.rarity >= 3).length;
    const parts = [];
    if (up) parts.push(G.TF('更强（▲）的稀有 {n} 件', { n: up }));
    if (lv) parts.push(G.TF('等级不够的稀有 {n} 件', { n: lv }));
    if (lk) parts.push(G.TF('锁定的 {n} 件', { n: lk }));
    if (top) parts.push(G.TF('烬铸 / 渊契 {n} 件', { n: top }));
    return G.TF('{s} 秒内再点一次确认。', { s: BULK_ARM_MS / 1000 }) + (parts.length ? G.TF('会留下：{list}', { list: G.list(parts) }) : '');
  }
  function bulkDisarm() {
    clearTimeout(ui.bulkTimer);
    if (ui.bulkArm && ui.bagMsg && ui.bagMsg.indexOf('bulk-arm') >= 0) ui.bagMsg = '';
    ui.bulkArm = null;
  }

  // 角色属性表
  function statSheet() {
    const P = G.player;
    const S = P.S;
    const s = (k) => S[k] || 0;
    const row = (label, val, color) =>
      '<div class="st-row"><span>' + label + '</span><b' + (color ? ' style="color:' + color + '"' : '') + '>' + val + '</b></div>';
    const pct = (v) => signed(v) + '%';
    // 乘算的「总额外」：英文写成 ×1.XX（docs/i18n.md），中文照旧 +X%
    const mul = (v) => (G.lang === 'en' ? '×' + (1 + v / 100).toFixed(2) : pct(v));
    let h = passiveRows() + G.T('<div class="st-group">生存</div><div class="st-grid">');
    h += row(G.T('生命'), Math.max(0, Math.ceil(P.life)) + ' / ' + P.maxLife, '#ff8a7a');
    h += row(G.T('魔力'), Math.max(0, Math.floor(P.mana)) + ' / ' + P.maxMana, '#8ab4ff');
    h += row(G.T('护甲'), fmtInt(P.armour));
    h += row(G.T('生命回复'), fmt1(P.lifeRegen) + G.T(' /秒'));
    for (const t of ['fire', 'cold', 'light']) {
      const v = Math.round(P.res[t]);
      h += row(G.TF('{t}抗性', { t: G.TYPE_NAME[t] }), v + '%' + (v >= 75 ? G.T(' 满') : ''), G.TYPE_COLOR[t]);
    }
    h += row(G.T('魔力回复'), fmt1(P.manaRegen) + G.T(' /秒'));
    h += G.T('</div><div class="st-group">攻势</div><div class="st-grid">');
    h += row(G.T('攻击与施法速度'), pct((P.speedMult - 1) * 100));
    h += row(G.T('移动速度'), Math.round((P.moveSpeed / 7.2) * 100) + '%');
    h += row(G.T('暴击率'), fmt1(5 * (1 + s('crit') / 100)) + '%');
    h += row(G.T('暴击伤害'), Math.round(150 + s('critMulti')) + '%');
    h += row(G.T('物理伤害'), pct(s('incAll') + s('incPhys')), G.TYPE_COLOR.phys);
    h += row(G.T('元素伤害'), pct(s('incAll') + s('incElem')));
    for (const t of ['fire', 'cold', 'light']) {
      const v = s('inc' + G.CAP[t]);
      if (v) h += row(G.TF('{t}伤害', { t: G.TYPE_NAME[t] }), pct(s('incAll') + s('incElem') + v), G.TYPE_COLOR[t]);
    }
    // 混沌：吃三种元素各自的提高（元素伤害提高只算一次）+ 混沌伤害提高。学了混沌技能、或身上有混沌专属的属性时才列出来
    const chInc = s('incFire') + s('incCold') + s('incLight') + s('incChaos');
    const chaosSk = Object.keys(G.save.skills).some((id) => G.SKILLS[id] && G.SKILLS[id].tags.indexOf('chaos') >= 0);
    if (chaosSk || s('incChaos') || s('moreChaos') || s('addChaos')) {
      h += row(G.T('混沌伤害'), pct(s('incAll') + s('incElem') + chInc), G.TYPE_COLOR.chaos);
      if (s('moreChaos')) h += row(G.T('混沌总额外'), mul(s('moreChaos')), G.TYPE_COLOR.chaos);
    }
    if (G.flamePct && G.flamePct() > 0) h += row(G.T('黑焰额外混沌'), fmt1(G.flamePct()) + '%', G.TYPE_COLOR.chaos);
    if (s('elemPen')) h += row(G.T('元素穿透'), fmt1(s('elemPen')) + '%'); // 装备上的「元素穿透」（辅助「破障」另算在技能上）
    for (const t of G.TYPES) {
      const v = s('add' + G.CAP[t]);
      if (v) h += row(G.TF('附加{t}', { t: G.TYPE_NAME[t] }), Math.max(1, Math.round(v * 0.7)) + '–' + Math.max(2, Math.round(v * 1.3)), G.TYPE_COLOR[t]);
    }
    if (s('ownLess')) h += row(G.T('自身总伤害'), G.lang === 'en' ? mul(-s('ownLess')) : '−' + fmt1(s('ownLess')) + '%', '#ff7a6a');
    // 召唤物：学会了召唤技能，或者身上 / 天赋里有召唤物属性时才列出来
    const hasSummon = Object.keys(G.save.skills).some((id) => G.SKILLS[id] && G.SKILLS[id].kind === 'summon');
    if (hasSummon || MINION_STATS.some((k) => s(k)) || s('mWeapon') || s('mDef') || s('mLife')) {
      h += G.T('</div><div class="st-group ally">召唤物</div><div class="st-grid">');
      h += row(G.T('召唤物伤害'), pct(s('minionDmg') + s('incAll') * G.MINION_INC_ALL), ALLY);
      h += row(G.T('召唤物生命'), pct(s('minionLife')), ALLY);
      h += row(G.T('攻击与移动速度'), pct(s('minionSpeed')), ALLY);
      h += row(G.T('仆从数量上限'), '+' + fmt1(s('minionCap')), ALLY);
      if (s('minionMore')) h += row(G.T('召唤物总伤害'), mul(s('minionMore')), s('minionMore') > 0 ? '#ffb066' : '#ff7a6a');
      if (s('minionArea')) h += row(G.T('召唤物范围'), pct(s('minionArea')), ALLY);
      if (s('minionCharge')) h += row(G.T('焰蓄攒得快'), pct(s('minionCharge')), ALLY);
      if (s('mWeapon')) {
        // 万魂旗：显示提高后的比例，并写明倍数（倍数随武器物品等级折算）
        const wMul = P.uMech === 'soul' ? G.minionInherit(null).wMul : 1;
        h += row(G.T('继承武器伤害'), wMul > 1 ? G.TF('{p}%（万魂旗 × {k}）', { p: fmt1(s('mWeapon') * wMul), k: +wMul.toFixed(2) }) : fmt1(s('mWeapon')) + '%', ALLY);
      }
      if (s('mDef')) h += row(G.T('继承护甲与抗性'), fmt1(Math.min(100, s('mDef'))) + '%', ALLY);
      if (s('mLife')) h += row(G.T('继承装备生命'), fmt1(s('mLife')) + '%', ALLY);
    }
    h += G.T('</div><div class="st-group">其他</div><div class="st-grid">');
    h += row(G.T('技能范围'), pct(s('area')));
    h += row(G.T('异常累积速度'), (s('ailment') > 0 ? '+' : '') + pct(s('ailment')));
    h += row(G.T('物品稀有度'), pct(s('rarity')));
    h += row(G.T('击杀回复'), fmt1(s('lifeOnKill')));
    if (s('costReduce')) h += row(G.T('消耗降低'), fmt1(s('costReduce')) + '%');
    if (s('dodgeCd')) h += row(G.T('翻滚冷却'), pct(-s('dodgeCd')), s('dodgeCd') > 0 ? null : '#ff7a6a');
    if (s('moreElem')) h += row(G.T('元素总伤害'), mul(s('moreElem')), s('moreElem') > 0 ? '#ffb066' : '#ff7a6a');
    if (s('moreTaken')) h += row(G.T('承受伤害'), '+' + fmt1(s('moreTaken')) + '%', '#ff7a6a');
    if (s('resLoss')) h += row(G.T('元素抗性（上限后）'), '−' + fmt1(s('resLoss')) + '%', '#ff7a6a');
    if (s('moreDmg')) h += row(G.T('总伤害'), mul(s('moreDmg')), s('moreDmg') > 0 ? '#ffb066' : '#ff7a6a');
    if (s('allMore')) h += row(G.T('你和召唤物总伤害'), mul(s('allMore')), '#ffb066');
    if (s('lessTaken')) h += row(G.T('承受伤害'), '−' + fmt1(s('lessTaken')) + '%', '#9fdc8a');
    if (s('moreLife')) h += row(G.T('生命总量'), mul(s('moreLife')), s('moreLife') > 0 ? '#9fdc8a' : '#ff7a6a');
    if (s('bloodMagic')) h += row(G.T('技能消耗'), G.T('生命'), '#ff7a6a');
    h += '</div>';
    // 每组（小标题 + 两列数值）包成一块：宽屏按列排开时一组不拆到两列
    return '<div class="st-sec">' + h.replace(/<\/div><div class="st-group/g, '</div></div><div class="st-sec"><div class="st-group') + '</div>';
  }

  // 烬铸图鉴：三把烬铸武器（拾到过没有、见过的最高完美度）和各首领的保底进度
  // 和这把烬铸共用首领掉落与保底的另一把（衔星巨兽：凛羽 / 星蚀），没有时 null
  function shareOf(id) {
    const D = G.UNIQUES[id], alt = (G.UNIQUE_ALT && G.UNIQUE_ALT[D.boss]) || [];
    if (!alt.length) return null;
    const first = G.UNIQUE_BY_BOSS[D.boss];
    return id === first ? alt[0] : first;
  }
  function codexHtml() {
    const U0 = G.save.uniq || { found: {}, best: {}, pity: {} };
    const U = Object.assign({}, G.codexView ? G.codexView().uniq : U0, { pity: U0.pity || {} }); // 拾到过 / 最高完美度：所有角色合起来；保底按当前角色
    const pity = G.UNIQUE_DROP.pity;
    const nFound = G.UNIQUE_IDS.filter((id) => U.found[id]).length;
    let rows = '';
    for (const id of G.UNIQUE_IDS) {
      const D = G.UNIQUES[id];
      const found = !!U.found[id];
      const boss = G.BOSSES[D.boss];
      const n = U.pity[D.boss] || 0;
      const fake = { slot: 'weapon', baseIdx: D.base, baseName: G.BASES.weapon[D.base].names[2], rarity: 3, uq: id };
      rows +=
        '<div class="cx-row' + (found ? ' found' : '') + '" data-uq="' + id + '">' +
        '<span class="ibox r3' + (found ? '' : ' unk') + '">' + IC.item(fake) + '</span>' +
        '<div class="cx-main"><div class="cx-name">' + (found ? esc(G.T(D.name, 'unique')) : '？？？') + '<em>' + wTypeName(D.base) + '</em></div>' +
        '<div class="cx-sub"><b>' + esc(D.mechName) + '</b> · ' + G.TF('{boss}（轮回 1 起）', { boss: esc(boss.name) }) + (shareOf(id) ? G.TF(' · 与{name}共用掉落与保底', { name: esc(G.T(G.UNIQUES[shareOf(id)].name, 'unique')) }) : '') + '</div>' +
        '<div class="cx-stat"><span>' + (found ? G.TF('最高完美度 <b>{p}%</b>', { p: U.best[id] || 0 }) : G.T('尚未拾到')) + '</span>' +
        '<span class="cx-pity">' + G.TF('保底 <b>{n}</b>/{max}', { n, max: pity }) + '<i style="--p:' + Math.round((n / pity) * 100) + '%"></i></span></div></div></div>';
    }
    return (
      '<div class="sec-title sm codex-t">' + G.T('烬铸图鉴') + '<span class="sec-note">' + G.TF('已拾到 {n} / {total}', { n: nFound, total: G.UNIQUE_IDS.length }) + '</span></div>' +
      '<div class="codex">' + rows +
      '<div class="cx-note">' + G.TF('层级 1 约 {a}%、层级 2 起约 {b}%，最晚第 {k} 次必掉', { a: Math.round(G.UNIQUE_DROP.chance[1] * 100), b: Math.round(G.UNIQUE_DROP.chance[2] * 100), k: pity + 1 }) + '</div></div>' +
      relicCodexHtml()
    );
  }
  // 渊契图鉴（排在烬铸后面）：13 件普通渊契 + 2 件巅峰专属（G.RELIC_CODEX，巅峰的排在最后），拾到过的显示名字、图标和最高完美度；没拾到的是基底的暗剪影。
  // 每件写来源（首领 / 异兆 / 烈印 / 熄烛者；来源还没开放时写「尚未开放」；在某个首领烈印组里的补一句，见 G.RELIC_SEAL_BOSS）和保底进度（烈印两件共用一份，巅峰两件共用 save.pinnacle.pity）
  function relicCodexHtml() {
    const U0 = G.save.relic || { found: {}, best: {}, pity: {} };
    const U = Object.assign({}, G.codexView ? G.codexView().relic : U0, { pity: U0.pity || {} });
    const D = G.RELIC_DROP;
    const list = G.RELIC_CODEX || G.RELIC_IDS;
    const nFound = list.filter((id) => U.found[id]).length;
    let rows = '';
    for (const id of list) {
      const R = G.RELICS[id];
      const found = !!U.found[id];
      const pin = R.src === 'pinnacle';
      const key = R.src === 'seal' ? 'seal' : id;
      const max = pin ? D.pinnacle.pity : G.relicPityMax(key);
      const n = pin ? (G.save.pinnacle && G.save.pinnacle.pity) || 0 : U.pity[key] || 0;
      const open = pin || !!D.src[R.src];
      // 烈印来源按 RELIC_DROP.seal.pool 生成：烈印专属的写「烈印下击杀<首领>」，首领 / 异兆那几件补一句（烈印开着时）
      const sealBy = (G.RELIC_SEAL_BOSS && G.RELIC_SEAL_BOSS[id]) || [];
      const sealNames = G.list(sealBy.map((k) => esc(G.BOSSES[k].name)));
      const alsoSeal = R.src !== 'seal' && sealBy.length && D.src.seal ? G.TF('；烈印下击杀{boss}也可能掉', { boss: sealNames }) : '';
      const src = (R.src === 'boss' ? G.TF('{boss}（轮回 1 起）', { boss: esc(G.BOSSES[R.boss].name) }) : R.src === 'enc' ? G.TF('异兆「{name}」', { name: esc(G.RELIC_ENC_NAME[R.enc] || R.enc) }) : pin ? G.TF('{boss}（巅峰，首杀必掉）', { boss: esc(G.BOSSES.snuffer.name) }) : G.TF('烈印下击杀{boss}', { boss: sealNames || G.T('首领') })) + alsoSeal;
      const icon = found ? IC.item({ slot: R.slot, baseIdx: R.base, baseName: '', rarity: 4, rq: id }) : IC.item({ slot: R.slot, baseIdx: R.base, baseName: G.BASES[R.slot][R.base].names[2], rarity: 0 });
      rows +=
        '<div class="cx-row rq' + (pin ? ' pin' : '') + (found ? ' found' : '') + '" data-rq="' + id + '">' +
        '<span class="ibox r4' + (found ? '' : ' unk') + '">' + icon + '</span>' +
        '<div class="cx-main"><div class="cx-name">' + (found ? esc(G.T(R.name, 'relic')) : '？？？') + '<em>' + G.SLOT_NAME[R.slot] + '</em></div>' +
        '<div class="cx-sub"><b>' + esc(R.mechName) + '</b> · ' + src + (open ? '' : G.T(' · 尚未开放')) + '</div>' +
        '<div class="cx-stat"><span>' + (found ? G.TF('最高完美度 <b>{p}%</b>', { p: U.best[id] || 0 }) : G.T('尚未拾到')) + '</span>' +
        (open ? '<span class="cx-pity">' + G.TF('保底 <b>{n}</b>/{max}', { n, max }) + '<i style="--p:' + Math.round((n / max) * 100) + '%"></i></span>' : '') + '</div></div></div>';
    }
    return (
      '<div class="sec-title sm codex-t rq">' + G.TF('{name}图鉴', { name: G.RELIC_NAME }) + '<span class="sec-note">' + G.TF('已拾到 {n} / {total}', { n: nFound, total: list.length }) + '</span></div>' +
      '<div class="codex rq">' + rows +
      '<div class="cx-note">' + G.TF('区域首领：层级 1 约 {a}%、层级 2 起约 {b}%，最晚第 {k} 次必掉', { a: Math.round(D.boss.chance[1] * 100), b: Math.round(D.boss.chance[2] * 100), k: D.boss.pity + 1 }) + '</div></div>'
    );
  }

  // ============================================================
  // UI-R 共用组件（B1，说明见 docs/ui.md）
  //   面板外壳：页签（TABS）、页头的 [?]、每页第一次打开时的一行提示（本地记「看过了」，不进存档）
  //   .sheet：物品卡等「点了才出现」的卡片。头部固定 / 中间唯一的滚动区（data-list）/ 底部操作条（.sh-acts）
  //     宽屏桌面：锚在格子旁边的浮卡；窄屏和触屏（compactUi()）：横屏从右侧滑出，竖屏从底部升起
  //   .ui-pop：锚在按钮下面的小菜单（筛选、「⋯」、[?] 的说明）。点外面就关
  //   data-list：一个页面状态里只有它能纵向滚动（test/ui-layout.mjs 按这个标记检查）
  // ============================================================
  const UI_SEEN_KEY = 'cinder-abyss-ui-seen'; // 设备本地：哪些页的一次性提示看过了（{ inv: 1, … }）。不进存档
  // 每次都读 localStorage（只有几个字节）：别的标签页、清掉浏览器数据之后都跟着变。存储不能用时退回内存里的一份
  let uiSeenMem = {};
  function uiSeenMap() {
    try {
      return JSON.parse(localStorage.getItem(UI_SEEN_KEY) || '{}') || {};
    } catch (e) {
      return uiSeenMem;
    }
  }
  // 设置里关了「新手提示」：每页的一次性说明也不出（[?] 里的说明照常能看）
  const uiSeen = (tab) => !hintsOn() || !!uiSeenMap()[tab];
  function uiSeenClear() {
    uiSeenMem = {};
    try {
      localStorage.removeItem(UI_SEEN_KEY);
    } catch (e) {}
  }
  function uiSeenMark(tab) {
    if (!PAGE_HINTS[tab] || uiSeenMap()[tab]) return;
    const m = uiSeenMap();
    m[tab] = 1;
    uiSeenMem = m;
    try {
      localStorage.setItem(UI_SEEN_KEY, JSON.stringify(m));
    } catch (e) {}
  }
  // 窄屏 / 触屏的排法（和 css 里「手机」那组媒体查询同一个条件）；竖屏另算
  // 量位置：mobile-m2 的旋转横屏把画面转了 90°，有 G.rectToFrame / G.viewW 时换到画面坐标（没有时就是原样）
  const fRect = (r) => (G.rectToFrame ? G.rectToFrame(r) : r);
  const fW = () => (G.viewW ? G.viewW() : window.innerWidth);
  const fH = () => (G.viewH ? G.viewH() : window.innerHeight);
  // 世界层（3D 画面、叠加层）按屏幕像素算，界面按画面坐标（界面缩放 G.uiK 之前的 CSS 像素，见 world.js 开头）：
  // W.project 的结果换到画面坐标再拿去摆 DOM、和画面坐标比；反过来交给世界层的（鼠标在叠加层上的名牌）乘回去
  const wproj = (x, y, z) => {
    const q = G.world.project(x, y, z), k = G.uiK || 1;
    if (k !== 1) (q.x /= k), (q.y /= k);
    return q;
  };
  const COMPACT_MQ = '(max-width: 900px), (max-height: 500px)';
  const compactUi = () => !!G.rot || window.matchMedia(COMPACT_MQ).matches; // 旋转横屏（mobile-m2）一定是手机
  const portraitUi = () => compactUi() && fW() <= 600;
  // 每页的说明：once = 第一次打开时底部那一行；list = 点 [?] 看到的全部。触屏、桌面各一套说法
  const TREE_LEGEND = G.T('<span class="lg alloc"><i></i>已点亮</span><span class="lg avail"><i></i>可点亮</span><span class="lg locked"><i></i>未连接</span>');
  const PAGE_HINTS = {
    inv: {
      touch: { once: G.T('点物品看详情，点两下直接穿上'), list: [G.T('点物品：看详情、装备、分解'), G.T('同一件物品连点两下：直接穿上'), G.T('按住物品：看浮窗；按住拖到装备栏：换装'), G.T('「筛选」：一键分解的范围、整理、图鉴'), G.T('<b class="vd-up">▲</b> 表示装备后更强')] },
      desk: { once: G.T('单击物品打开操作，双击或右键穿上'), list: [G.T('单击物品：装备、分解、丢弃、锁定'), G.T('双击或右键：穿上 / 卸下'), G.T('拖动：整理、换装，拖出窗口丢弃'), G.T('改装备找铁匠（B），花火星'), G.T('Shift+点击 分解 · Ctrl+点击 锁定'), G.T('<b class="vd-up">▲</b> 表示装备后更强')] },
    },
    stash: {
      touch: { once: G.T('点物品取出，或放进仓库'), list: [G.T('仓库所有角色共用，4 页共 160 格'), G.T('点仓库里的物品：取进背包'), G.T('切到「背包」，点物品：放进仓库'), G.T('只放物品，宝石不进仓库')] },
      desk: { once: G.T('点仓库物品取进背包，点背包物品放进仓库'), list: [G.T('仓库所有角色共用，4 页共 160 格'), G.T('点仓库里的物品：取进背包'), G.T('点背包里的物品：选「放进仓库」'), G.T('Shift+点击背包物品：直接放进仓库'), G.T('拖动：背包物品拖进仓库，仓库物品拖回背包'), G.T('只放物品，宝石不进仓库')] },
    },
    skills: {
      touch: { once: G.T('点技能看详情、放到技能键上、镶辅助'), list: [G.T('点技能：看数值，放到技能键上，镶辅助宝石'), G.T('卡片里点空的辅助槽：选一颗镶上；点镶着的：取下'), G.T('辅助：看每颗辅助宝石镶在哪，点它换个技能镶'), G.T('学习：用技能点学新技能'), G.T('最上面一排是技能键上现在放的技能')] },
      desk: { once: G.T('点技能看详情，把图标拖进技能栏'), list: [G.T('点列表里的技能：中间显示它的卡片'), G.T('把技能图标拖进技能栏，或点卡上的按键标签'), G.T('点空的辅助槽选宝石，或把右边的辅助宝石拖进槽里'), G.T('点镶着的辅助宝石：取下'), G.T('按住 Alt：看详细说明')] },
    },
    trader: {
      touch: { once: G.T('点一行看详情和对比，按钮直接买卖'), list: [G.T('货架：这次带来的货，火星够就能买'), G.T('碰运气：挑一个部位付火星，随机拿一件，同一个拾烬客每次涨价'), G.T('卖出：按分解价收，魔法以上多给一点'), G.T('稀有以上要点两次才卖，锁定的不卖'), G.T('烛芯：轮回 2 起，任意 2 个换 1 个指定种类')] },
      desk: { once: G.T('点「买下」「卖」直接成交，悬停看详情'), list: [G.T('货架：这次带来的货，火星够就能买'), G.T('碰运气：挑一个部位付火星，随机拿一件，同一个拾烬客每次涨价'), G.T('卖出：按分解价收，魔法以上多给一点'), G.T('稀有以上要点两次才卖，锁定的不卖'), G.T('烛芯：轮回 2 起，任意 2 个换 1 个指定种类')] },
    },
    tree: {
      touch: { once: G.T('点天赋看详情，按「点亮」才花点数'), list: [TREE_LEGEND, G.T('点天赋：看详情，按「点亮」或「退回」'), G.T('点亮后卡片不关，接着点下一个'), G.T('双指缩放，放大后单指拖动'), G.T('左上的点数：各支路进度、已获得的加成、重置')] },
      desk: { once: G.T('单击点亮，再点一次退回'), list: [TREE_LEGEND, G.T('单击：点亮，再点一次退回'), G.T('滚轮缩放，按住拖动平移'), G.T('鼠标停在天赋上看详情')] },
    },
    char: {
      touch: { once: G.T('属性跟着装备和天赋变'), list: [G.T('属性：这个角色现在的全部数值'), G.T('图鉴：烬铸和渊契的收集进度与保底'), G.T('见闻：这个角色看过的旁白和听过的话'), G.T('拾到过的记录所有角色共用，保底按角色算')] },
      desk: { once: G.T('属性跟着装备和天赋变'), list: [G.T('属性：这个角色现在的全部数值'), G.T('图鉴：烬铸和渊契的收集进度与保底'), G.T('见闻：这个角色看过的旁白和听过的话'), G.T('拾到过的记录所有角色共用，保底按角色算')] },
    },
    // B4a：地图、帮助。渊印的图例放在地图的 [?] 里
    map: {
      touch: { once: G.T('点地点看详情，再点「进入」或「传送」'), list: [G.T('点地图上的地点：怪物等级、首领和「进入」'), G.T('亮着的地点去过，可以直接传送'), G.T('按住地点：看浮窗'), G.T('轮回层级越高，怪物和物品等级越高'), G.T('<i class="sc mob">戾</i> 怪物侧词缀，强化怪物'), G.T('<i class="sc player">竭</i> 玩家侧词缀，削弱你'), G.T('<i class="lg-ring"></i> 小地图上的领头怪'), G.T('拾取、画质、删除角色：菜单 → 设置')] },
      desk: { once: G.T('选好轮回层级，点地点，再点右边的「进入」'), list: [G.T('选好轮回层级，点地图上的地点，再点右边的「进入」'), G.T('亮着的地点去过，可以直接传送'), G.T('轮回层级越高，怪物和物品等级越高'), G.T('<i class="sc mob">戾</i> 怪物侧词缀，强化怪物'), G.T('<i class="sc player">竭</i> 玩家侧词缀，削弱你'), G.T('<i class="lg-ring"></i> 小地图上的领头怪'), G.T('拾取、画质、删除角色：Esc → 设置')] },
    },
    smith: {
      touch: { once: G.T('点一件装备，再挑一种改法'), list: [G.T('点装备：出四种改法和价钱'), G.T('挑一种改法，下面写着可能变成什么样'), G.T('价钱看物品等级，越高越贵'), G.T('变灰的改法现在用不了，原因写在下面'), G.T('烬铸和渊契不能改')] },
      desk: { once: G.T('点左边一件装备，再挑一种改法'), list: [G.T('点左边的装备：右边出四种改法和价钱'), G.T('挑一种改法，下面写着可能变成什么样'), G.T('价钱看物品等级，越高越贵'), G.T('变灰的改法现在用不了，原因写在下面'), G.T('烬铸和渊契不能改')] },
    },
    help: {
      touch: { once: G.T('选一个话题看说明'), list: [G.T('选一个话题，旁边只显示这一节'), G.T('「操作」最下面可以重新显示新手提示')] },
      desk: { once: G.T('选一个话题看说明'), list: [G.T('选一个话题，右边只显示这一节'), G.T('「操作」最下面可以重新显示新手提示')] },
    },
  };
  const pageHints = (tab) => (PAGE_HINTS[tab] ? PAGE_HINTS[tab][touchOn() ? 'touch' : 'desk'] : null);
  // 页面底部的一行：一次性提示 / 新手提示 / 操作结果。触屏上浮在页面底部（不占格子的高度），桌面在页面最下面占一行
  // keep：窄屏上这一行一直占着位置（右边放 right，比如背包的件数），内容换了页面不跳
  function pageNote(tab, html, cls, keep, right) {
    if (!html && PAGE_HINTS[tab] && !uiSeen(tab)) {
      html = '<span>' + pageHints(tab).once + '</span>';
      cls = 'hint';
    }
    if (!html && !keep) return '';
    return '<div class="pg-note inv-tips ' + (cls || '') + '"><div class="pg-msg">' + (html || '') + '</div>' + (right ? '<div class="pg-r">' + right + '</div>' : '') + '</div>';
  }
  // [?] 按钮（页头里；竖屏放进页面的工具栏）
  const helpBtn = (cls) => '<button type="button" tabindex="-1" class="ui-q' + (cls ? ' ' + cls : '') + (ui.pop && ui.pop.kind === 'hint' ? ' on' : '') + '" data-act="hint" aria-label="' + G.T('这一页的说明') + '">?</button>';

  // 小菜单：ui.pop = { kind, at }（at：锚点按钮的选择器）。内容按 kind 现做
  function popHtml() {
    const p = ui.pop;
    if (!p) return '';
    let rows = '';
    if (p.kind === 'hint') {
      const H = pageHints(ui.tab);
      if (!H) return '';
      rows = G.T('<div class="pop-t">这一页怎么用</div>') + H.list.map((t) => '<div class="pop-line">' + t + '</div>').join('');
    } else if (p.kind === 'filter') {
      const S = G.save;
      const withRare = !!S.opts.salvageRare;
      const withMagic = withRare || !!S.opts.salvageMagic;
      rows =
        G.T('<div class="pop-t">一键分解的范围</div>') +
        '<button type="button" tabindex="-1" class="pop-row chk' + (withMagic ? ' on' : '') + '" data-act="opt" data-opt="salvageMagic"' + (withRare ? ' disabled' : '') + G.T('><i></i>含魔法</button>') +
        '<button type="button" tabindex="-1" class="pop-row chk' + (withRare ? ' on' : '') + G.T('" data-act="opt" data-opt="salvageRare"><i></i>含稀有<em>留下锁定的、更强的</em></button>') +
        '<div class="pop-sep"></div>' +
        '<button type="button" tabindex="-1" class="pop-row" data-act="sort"' + (S.bag.length > 1 ? '' : ' disabled') + G.T('>整理背包</button>') +
        G.T('<button type="button" tabindex="-1" class="pop-row" data-act="codex">图鉴<em>烬铸和渊契</em></button>');
    } else if (p.kind === 'more') {
      const f = cardItem();
      if (!f) return '';
      rows =
        (f.equipped ? '' : G.T('<button type="button" tabindex="-1" class="pop-row" data-act="drop">丢弃</button>')) +
        '<button type="button" tabindex="-1" class="pop-row lk-btn' + (f.item.lk ? ' on' : '') + '" data-act="lock" aria-pressed="' + !!f.item.lk + '"><i class="lk-ico"></i>' + (f.item.lk ? G.T('解锁') : G.T('锁定')) + '</button>';
    }
    return '<div class="ui-pop pop-' + p.kind + '" data-pop="' + p.kind + '">' + rows + '</div>';
  }
  // 小菜单贴在锚点按钮下面（放不下就放上面），左右夹在面板里
  function placePop() {
    const pop = el.body.querySelector('.ui-pop');
    if (!pop || !ui.pop) return;
    const at = el.panel.querySelector(ui.pop.at);
    const br = fRect(el.body.getBoundingClientRect());
    if (!at) return;
    const r = fRect(at.getBoundingClientRect());
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const vh = fH();
    // 左右夹在页面正文里（触屏上正文已经让开了安全区和圆角）
    const lo = br.left + 2, hi = br.right - 2;
    let x = r.right - w;
    if (x < lo) x = r.left;
    x = G.clamp(x, lo, Math.max(lo, hi - w));
    let y = r.bottom + 4;
    if (y + h > vh - 8) y = Math.max(8, r.top - 4 - h);
    pop.style.left = Math.round(x - br.left) + 'px';
    pop.style.top = Math.round(y - br.top) + 'px';
  }

  // ---------- 卡片（.sheet） ----------
  // o：{ head, body, acts, msg, cls }。body 是唯一的滚动区（data-list），acts 是底部固定的操作条
  function sheetHtml(o) {
    return (
      '<div class="sheet ' + (compactUi() ? (portraitUi() ? 'dock bottom' : 'dock side') : 'pop') + (o.cls ? ' ' + o.cls : '') + '"' + (o.rc ? ' style="--rc:' + o.rc + '"' : '') + '>' +
      '<div class="sh-head">' + o.head + '<button type="button" tabindex="-1" class="sh-x" data-act="card-close" aria-label="' + G.T('收起') + '">✕</button></div>' +
      '<div class="sh-body scroll" data-list data-scroll="sheet">' + o.body + '</div>' +
      (o.msg || '') +
      (o.acts ? '<div class="sh-acts act-row">' + o.acts + '</div>' : '') +
      '</div>'
    );
  }
  // 卡片的头部：图标、名字、类型（固定不滚）
  const sheetHead = (item, extra) =>
    itemIcon(item) + '<div class="sh-ttl"><div class="sh-name" style="color:' + G.RARITY_COLOR[item.rarity] + '">' + esc(G.itemName(item)) + '</div>' +
    '<div class="sh-kind">' + G.RARITY_NAME[item.rarity] + ' · ' + (item.slot === 'weapon' ? wTypeName(item.baseIdx | 0) : G.SLOT_NAME[item.slot]) + ' · ' + G.TF('{n} 级', { n: item.ilvl }) + '</div></div>' + (extra || '');
  // 卡片里现在是哪件物品：背包 / 身上（findItem），或仓库里的（ui.card.stash）
  function cardItem() {
    if (!ui.card) return null;
    if (ui.card.stash) {
      const it = (ui.stashCache || []).find((x) => x.uid === ui.card.uid);
      return it ? { item: it, stash: true } : null;
    }
    return findItem(ui.card.uid);
  }
  function openCard(uid, stash) {
    clearTimeout(ui.cardTimer);
    ui.cardTimer = 0;
    ui.card = { uid, stash: !!stash, view: 'info', ovf: false };
    ui.pop = null;
    ui.confirm = null;
    if (!stash) ui.sel = uid;
  }
  function closeCard() {
    clearTimeout(ui.cardTimer);
    ui.cardTimer = 0;
    const had = !!ui.card;
    ui.card = null;
    if (ui.pop && ui.pop.kind === 'more') ui.pop = null;
    return had;
  }
  // 物品卡：背包页和仓库页共用。stashTab：在仓库页（操作条换成 放进仓库 / 取出）
  function itemSheet(stashTab) {
    const f = cardItem();
    if (!f) {
      ui.card = null;
      return '';
    }
    const S = G.save;
    const it = f.item;
    const touch = touchOn();
    const dock = compactUi();
    const view = ui.card.view;
    const eqOf = !f.equipped && !f.stash ? S.equip[it.slot] : null;
    const stashOk = !!(G.stash && G.stash.ok());
    // 中间：物品卡 / 对比（身上那件）。改装备在铁匠那一页（forge-live）：跟铁匠说过话以后卡片下面有「去找铁匠」
    let body;
    if (view === 'cmp' && eqOf) {
      body = '<div class="detail-card cmp" data-item="' + eqOf.uid + '">' + itemCard(eqOf, { tag: G.T('当前装备'), compact: true, dock }) + '</div>';
    } else {
      body =
        '<div class="detail-card' + (ui.flash ? ' flash' : '') + '" data-item="' + it.uid + '">' +
        itemCard(it, { noHead: true, vd: f.equipped || f.stash ? null : verdict(it), affTips: !touch, compact: true, dock, cmp: f.equipped || f.stash ? null : eqOf }) + '</div>';
      // 桌面：前缀 / 后缀各几条
      if (!dock && !f.stash) body += affCount(it);
      if (G.smith.met() && !f.stash && it.rarity < 3) body += '<button type="button" tabindex="-1" class="smith-go" data-act="smith-go">' + G.T('去找铁匠') + '</button>';
      else if (it.rarity >= 3) body += '<div class="ic-lock">' + lockText(it) + '</div>'; // 烬铸 / 渊契：卡片里省掉的「无法改造」写在这儿（以前在通货栏）
    }
    ui.flash = false;
    const B = (act, label, cls, extra) => '<button type="button" tabindex="-1" class="btn' + (cls ? ' ' + cls : '') + '" data-act="' + act + '"' + (extra || '') + '>' + label + '</button>';
    const lockB = (cls) => B('lock', '<i class="lk-ico"></i>' + (it.lk ? G.T('已锁') : G.T('锁定')), 'lk-btn' + (it.lk ? ' on' : '') + (cls ? ' ' + cls : ''), ' aria-pressed="' + !!it.lk + '"' + (touch ? '' : ' data-tip="txt:' + (it.lk ? G.T('已锁定：不会被分解或卖掉。点击或 Ctrl+点击物品解锁') : G.T('锁定后不会被一键分解、自动分解或卖掉。也可以 Ctrl+点击物品')) + '"'));
    const ovf = ui.card.ovf; // 触屏：按钮放不下（有一个窄过 44 px）时，丢弃 / 锁定收进「⋯」
    const moreB = B('more', '⋯', ui.pop && ui.pop.kind === 'more' ? 'on' : '', G.T(' aria-label="更多"'));
    let acts;
    if (f.stash) {
      acts = B('stash-take', G.T('取出'), 'primary', ' data-uid="' + it.uid + '"');
    } else if (stashTab) {
      acts = (f.equipped ? '' : B('stash-put', G.T('放进仓库'), 'primary', stashOk ? '' : ' disabled')) + lockB();
    } else if (f.equipped) {
      acts = B('unequip', G.T('卸下'), 'primary') + lockB();
    } else {
      acts =
        B('equip', G.T('装备'), 'primary') + B('salvage', G.T('分解')) +
        (stashOk ? B('stash-put', G.T('仓库'), '', touch ? '' : G.T(' data-tip="txt:放进所有角色共用的仓库"')) : '') +
        (ovf ? moreB : B('drop', G.T('丢弃')) + lockB());
    }
    const msg = ui.invMsg ? '<div class="inv-msg sh-msg">' + esc(ui.invMsg) + '</div>' : ui.invOk ? '<div class="inv-msg sh-msg ok">' + esc(ui.invOk) + '</div>' : '';
    const cmpB = dock && eqOf ? '<button type="button" tabindex="-1" class="sh-b' + (view === 'cmp' ? ' on' : '') + G.T('" data-act="cmp">对比</button>') : '';
    const hd = view === 'cmp' && eqOf ? eqOf : it;
    return sheetHtml({ head: sheetHead(hd, cmpB), body, acts, msg, cls: (f.equipped ? 'eqd' : f.stash ? 'st' : 'bg') + (hd.rarity >= 3 ? ' top' : ''), rc: G.RARITY_COLOR[hd.rarity] });
  }
  // 桌面卡片：前缀 / 后缀各几条（烬铸、渊契不写）
  function affCount(it) {
    if (it.rarity >= 3) return '';
    let np = 0, ns = 0;
    for (const a of it.affixes) {
      if (G.AFFIX_BY_ID[a.id].type === 'prefix') np++;
      else ns++;
    }
    const cap = it.rarity === 2 ? 3 : it.rarity === 1 ? 1 : 0;
    return cap ? '<div class="aff-count">' + G.TF('前缀 <b>{np}</b>/{cap}<i></i>后缀 <b>{ns}</b>/{cap}<i></i>悬停词缀查看阶级', { np, ns, cap }) + '</div>' : '';
  }
  // 卡片放好位置：桌面浮卡锚在格子旁边（复用浮窗的摆法），窄屏的侧滑卡 / 底部卡由 css 定位
  function placeCard() {
    const sh = el.body.querySelector('.sheet');
    if (!sh) return;
    if (sh.classList.contains('pop')) {
      const src = ui.card && el.body.querySelector('[data-item="' + ui.card.uid + '"].cell, [data-item="' + ui.card.uid + '"].eq, .cell[data-uid="' + ui.card.uid + '"]');
      const br = fRect(el.body.getBoundingClientRect());
      const pw = fRect(el.win.getBoundingClientRect());
      const vw = fW(), vh = fH();
      // 卡片整个在页面正文里：不盖页头和页签，太高就让中间那段滚动（data-list）
      sh.style.maxHeight = Math.max(160, Math.floor(br.height)) + 'px';
      const w = sh.offsetWidth, h = sh.offsetHeight;
      const r = src ? fRect(src.getBoundingClientRect()) : { left: vw / 2, right: vw / 2, top: vh / 2 - h / 2, bottom: vh / 2 };
      // 背包格里的物品：卡片放在整块格子外面（先左后右），别的格子和下面的通货照样点得到、拖得到；放不下才贴着这一格
      const grid = src && src.closest('.bag');
      const g = grid ? fRect(grid.getBoundingClientRect()) : r;
      let x = g.left - 12 - w;
      if (x < 8) x = g.right + 12;
      if (x + w > vw - 8) {
        x = r.right + 10;
        if (x + w > vw - 8) x = r.left - 10 - w;
        if (x < 8) x = G.clamp(r.left, 8, Math.max(8, vw - w - 8));
      }
      x = G.clamp(x, pw.left + 8, Math.max(pw.left + 8, pw.right - w - 8));
      const y = G.clamp(r.top - 40, br.top, Math.max(br.top, br.bottom - h));
      sh.style.left = Math.round(x - br.left) + 'px';
      sh.style.top = Math.round(y - br.top) + 'px';
    }
    // 触屏：按钮放不下就把丢弃 / 锁定收进「⋯」，再排一次（每次开卡最多一次）
    if (touchOn() && ui.card && !ui.card.ovf && Array.from(sh.querySelectorAll('.sh-acts .btn')).some((b) => b.getBoundingClientRect().width < 43.5 || (G.lang === 'en' && b.scrollWidth > b.clientWidth + 1))) { // 英文：字比按钮宽（Salvage 被截）也收
      ui.card.ovf = true;
      render();
    }
  }
  // 单击 / 轻点物品：桌面等双击的窗口过了才开卡（双击、拖动都不会闪一下）；触屏马上开
  const CARD_DELAY = 250;
  // now：马上开（身上的装备没有双击动作，不用等）
  function clickItem(uid, stash, now) {
    clearTimeout(ui.cardTimer);
    if (ui.card && ui.card.uid === uid && !stash === !ui.card.stash) {
      closeCard(); // 再点一次同一件：收起
      return render();
    }
    if (now || touchOn() || stash || compactUi()) {
      openCard(uid, stash);
      return render();
    }
    ui.sel = uid;
    render();
    ui.cardTimer = setTimeout(() => {
      ui.cardTimer = 0;
      if (!ui.isOpen || ui.sel !== uid || !findItem(uid) || drag.on || drag.armed) return; // 这段时间里开始拖了：不开卡
      openCard(uid, false);
      render();
    }, CARD_DELAY);
  }

  // ---------- 格子 ----------
  function eqCell(slot, cls) {
    const it = G.save.equip[slot];
    if (it)
      return (
        '<div class="eq r' + it.rarity + (ui.sel === it.uid ? ' sel' : '') + (lvlOff(it) ? ' lvl-off' : '') + (cls || '') + '" data-slot="' + slot + '" data-act="sel" data-item="' + it.uid + '" data-tip="item:' + it.uid + '" data-drag="item:' + it.uid + '">' +
        IC.item(it) + '<span class="c-ilvl">' + it.ilvl + '</span>' +
        (it.lk ? '<span class="c-lk"><i class="lk-ico"></i></span>' : '') +
        '<span class="eq-name">' + G.SLOT_NAME[slot] + '</span></div>'
      );
    return '<div class="eq empty' + (cls || '') + '" data-slot="' + slot + '">' + IC.slot(slot) + '<span class="eq-name">' + G.SLOT_NAME[slot] + '</span></div>';
  }
  // 背包格（40 格）；竖屏 7 列时补两格空位，最后一行不缺角
  function bagGrid() {
    const S = G.save;
    let bag = '';
    for (let i = 0; i < G.BAG_SIZE; i++) {
      const it = S.bag[i];
      bag += it ? bagCell(it, ui.sel === it.uid, i) : '<div class="cell empty" data-idx="' + i + '"></div>';
    }
    if (portraitUi()) bag += '<div class="cell empty pad"></div>'.repeat((7 - (G.BAG_SIZE % 7)) % 7);
    return '<div class="bag" data-grid="bag">' + bag + '</div>';
  }
  // 一键分解：按钮上的件数和上膛状态（上膛后要分解的东西变了就不算数）
  function bulkState() {
    const plan = bulkPlan();
    const armed = !!(ui.bulkArm && ui.bulkArm.key === plan.map((it) => it.uid).join() && performance.now() - ui.bulkArm.t < BULK_ARM_MS);
    if (ui.bulkArm && !armed) bulkDisarm();
    return { n: plan.length, armed };
  }
  function bulkBtn(b, cls) {
    return (
      '<button type="button" tabindex="-1" class="btn sm bulk' + (b.armed ? ' armed' : '') + (cls ? ' ' + cls : '') + '" data-act="salvage-all"' + (b.n ? '' : ' disabled') +
      (b.armed && !touchOn() ? ' data-tip="txt:' + bulkKeepText() + '"' : '') + '>' +
      (b.armed ? G.T('确认分解') : compactUi() ? G.T('分解') : G.T('一键分解')) + (b.n ? G.TF('<em>（{n}）</em>', { n: b.n }) : '') + '</button>'
    );
  }
  const filterBtn = (cls) => '<button type="button" tabindex="-1" class="btn sm flt' + (ui.pop && ui.pop.kind === 'filter' ? ' on' : '') + (cls ? ' ' + cls : '') + G.T('" data-act="filter">筛选<i class="dd"></i></button>');

  // ============================================================
  // 背包页：背包格 + 装备栏 + 工具（筛选 / 一键分解 / ?）和现有的火星。物品详情是点了才出现的卡片
  // ============================================================
  // 火星的数（背包、铁匠、拾烬客三页的顶上，属性页的那一条）：图标 + 数，悬停看说明
  const sparkChip = (cls) => '<span class="spark-n' + (cls ? ' ' + cls : '') + '" data-tip="spark:n" aria-label="' + G.T('火星') + ' ' + (G.save.spark || 0) + '">' + IC.spark() + '<b>' + fmtInt(G.save.spark || 0) + '</b></span>';
  function renderInv() {
    const S = G.save;
    if (ui.sel && !findItem(ui.sel)) ui.sel = null;
    if (ui.card && !cardItem()) ui.card = null;
    const b = bulkState();
    const compact = compactUi();
    const portrait = portraitUi();
    let eq = '';
    for (const slot of G.SLOTS) eq += eqCell(slot);
    const coach = coachBanner('inv');
    const count = '<span class="bag-n">' + (portrait ? '' : G.T('背包 ')) + '<b>' + S.bag.length + '</b> / ' + G.BAG_SIZE + '</span>'; // 竖屏放在工具行里，省掉「背包」两个字
    const keep = compact && !portrait;
    const right = keep ? count : '';
    const msg = ui.bagMsg
      ? pageNote('inv', ui.bagMsg, 'res' + (b.armed ? ' bulk-on' : ''), keep, right)
      : ui.invMsg && !ui.card
        ? pageNote('inv', '<span class="inv-msg">' + esc(ui.invMsg) + '</span>', 'res', keep, right)
        : ui.invOk && !ui.card
          ? pageNote('inv', '<span class="inv-msg ok">' + esc(ui.invOk) + '</span>', 'res', keep, right)
          : coach
            ? pageNote('inv', coach, 'coach', keep, right)
            : pageNote('inv', '', '', keep, right);
    let html;
    if (compact) {
      // 窄屏 / 触屏：横屏 背包格 | 装备 2×4 + 工具；竖屏一列：装备 4×2、工具行、背包 7 列
      html =
        '<div class="inv inv2 cpt' + (portrait ? ' por' : '') + '"><div class="pg-row">' +
        '<div class="inv-bag">' + bagGrid() + '</div>' +
        '<div class="inv-side"><div class="eq-grid">' + eq + '</div>' +
        '<div class="inv-tools">' + filterBtn() + bulkBtn(b) + sparkChip() + (portrait ? count + helpBtn('in-page') : '') + '</div></div></div>' +
        msg + '</div>';
    } else {
      html =
        '<div class="inv inv2 wide">' +
        G.T('<div class="col inv-eq"><div class="sec-title">装备</div><div class="eq-grid">') + eq + '</div></div>' +
        G.T('<div class="col inv-main"><div class="sec-title">背包<span class="sec-note">') + S.bag.length + ' / ' + G.BAG_SIZE + '</span>' + sparkChip() + filterBtn() + bulkBtn(b) + '</div>' +
        bagGrid() + '</div>' +
        msg + '</div>';
    }
    el.body.innerHTML = html + itemSheet(false) + popHtml();
  }

  // ============================================================
  // 仓库页（class-d2 的共享仓库，独立一页）：桌面 仓库格 | 背包格 并排；触屏一个格子区，旁边切换 仓库 1–4 / 背包
  // 写入守卫（另一个标签页在写、存档写不进去、老角色没选职业）照旧在 G.stash 里
  // ============================================================
  function stashCells(items, pg, P) {
    let cells = '';
    for (let i = pg * P; i < (pg + 1) * P; i++) {
      const it = items[i];
      cells += it
        ? '<div class="cell r' + it.rarity + (ui.card && ui.card.stash && ui.card.uid === it.uid ? ' sel' : '') + (G.offClassItem && G.offClassItem(it) ? ' cls-off' : '') + (lvlOff(it) ? ' lvl-off' : '') + '" data-act="stash-take" data-uid="' + it.uid + '" data-tip="stash:' + it.uid + '"' + (compactUi() ? '' : ' data-drag="stash:' + it.uid + '"') + '>' + IC.item(it) + '<span class="c-ilvl">' + it.ilvl + '</span></div>'
        : '<div class="cell empty"></div>';
    }
    return cells;
  }
  // 取出 / 放进仓库（点按、卡片、拖动共用一条路；写的顺序在 G.stash 里：先写收的那一边）
  function stashTake(uid) {
    const it = (ui.stashCache || []).find((x) => x.uid === uid);
    const r = G.stash.take(uid);
    ui.stashBad = r !== true;
    ui.stashMsg = r === true ? G.TF('「{name}」取进了背包', { name: it ? G.itemName(it) : G.T('物品') }) : r === 'bag' ? G.T('背包满了') : G.T('没取出来');
    if (r === true) {
      ui.fresh.add(uid);
      G.sfx('pickup', { r: it ? it.rarity : 0 });
    }
    return r === true;
  }
  function stashPut(item) {
    const ok = G.stash.put(item);
    ui.stashBad = !ok;
    if (ui.tab !== 'stash') ui.invOk = ok ? G.TF('「{name}」放进了仓库', { name: G.itemName(item) }) : ''; // 背包页的卡片里放的：结果写在背包页
    ui.stashMsg = ok ? G.TF('「{name}」放进了仓库', { name: G.itemName(item) }) : G.stash.list().length >= G.stash.MAX ? G.T('仓库满了') : G.T('没放进去');
    if (ok) {
      if (ui.sel === item.uid) ui.sel = null;
      closeCard();
      G.sfx('click');
    } else if (ui.tab !== 'stash') {
      ui.invMsg = ui.stashMsg;
    }
    return ok;
  }
  function renderStash() {
    const ok = !!(G.stash && G.stash.ok());
    const items = ok ? G.stash.list() : [];
    ui.stashCache = items;
    if (ui.card && !cardItem()) ui.card = null;
    if (ui.sel && !findItem(ui.sel)) ui.sel = null;
    const P = G.stash ? G.stash.PAGE : 40, N = G.stash ? G.stash.PAGES : 4;
    const pg = G.clamp(ui.stashPage | 0, 0, N - 1);
    const compact = compactUi();
    const touchV = compact ? ui.stashView || 'stash' : 'both';
    const total = items.length + ' / ' + P * N;
    const keepN = compact && !portraitUi();
    const msg = ui.stashMsg ? pageNote('stash', '<span class="inv-msg' + (ui.stashBad ? '' : ' ok') + '">' + esc(ui.stashMsg) + '</span>', 'res', keepN) : pageNote('stash', '', '', keepN);
    if (!ok) {
      el.body.innerHTML =
        '<div class="stp off"><div class="stp-off"><b>' + G.T('现在不能用仓库') + '</b><span>' + (G.stash ? G.T('另一个标签页在玩，或者存档写不进去。刷新后再试。') : G.T('这个存档还不能用仓库。')) + '</span></div></div>';
      return;
    }
    let tabs = '';
    for (let p = 0; p < N; p++) {
      const n = items.slice(p * P, (p + 1) * P).length;
      const on = p === pg && touchV !== 'bag';
      tabs += '<button type="button" tabindex="-1" class="sh-tab' + (on ? ' on' : '') + '" data-act="stash-page" data-p="' + p + '">' + (compact && p === 0 ? G.T('仓库 ') : '') + (p + 1) + (n ? '<em>' + n + '</em>' : '') + '</button>';
    }
    const stashGrid = '<div class="bag sh-grid" data-grid="stash">' + stashCells(items, pg, P) + '</div>';
    let html;
    if (compact) {
      const portrait = portraitUi();
      html =
        '<div class="stp cpt' + (portrait ? ' por' : '') + '"><div class="pg-row">' +
        '<div class="stp-grid">' + (touchV === 'bag' ? bagGrid() : stashGrid) + '</div>' +
        '<div class="stp-side"><div class="sh-tabs">' + tabs +
        '<button type="button" tabindex="-1" class="sh-tab bagv' + (touchV === 'bag' ? ' on' : '') + '" data-act="stash-view" data-v="bag">' + G.T('背包') + '<em>' + G.save.bag.length + '</em></button></div>' +
        '<div class="stp-n">' + (touchV === 'bag' ? G.TF('背包 <b>{n}</b> / {max}', { n: G.save.bag.length, max: G.BAG_SIZE }) : G.TF('仓库 <b>{n}</b>', { n: total })) + (touchV === 'bag' ? '' : G.T('<span class="stp-all">所有角色共用</span>')) + '</div>' + // 背包不是共用的，只在仓库页写
        (portrait ? helpBtn('in-page') : '') + '</div></div>' +
        msg + '</div>';
    } else {
      html =
        '<div class="stp wide">' +
        '<div class="col stp-l"><div class="sec-title">' + G.T('仓库') + '<span class="sec-note">' + G.TF('{n} · 所有角色共用', { n: total }) + '</span></div><div class="sh-tabs">' + tabs + '</div>' + stashGrid + '</div>' +
        '<div class="col stp-r"><div class="sec-title">' + G.T('背包') + '<span class="sec-note">' + G.save.bag.length + ' / ' + G.BAG_SIZE + '</span></div><div class="sh-tabs sp"></div>' + bagGrid() + '</div>' +
        msg + '</div>';
    }
    el.body.innerHTML = html + itemSheet(true) + popHtml();
  }

  // ============================================================
  // 属性页：子页签 属性 | 图鉴。顶上一行只读的火星和烛芯；只有下面的内容区滚动
  // ============================================================
  function charStrip() {
    const S = G.save;
    let h = '<span class="cs-c spark' + (S.spark ? '' : ' zero') + '" data-tip="spark:n" aria-label="' + G.T('火星') + '">' + IC.spark() + '<b>' + fmtInt(S.spark || 0) + '</b></span>';
    const F = S.frags || {};
    if (G.FRAG_IDS && G.FRAG_IDS.some((id) => F[id])) {
      h += '<i class="cs-sep"></i>';
      for (const id of G.FRAG_IDS) {
        const f = G.FRAGS[id];
        h += '<span class="cs-c frag' + (F[id] ? '' : ' zero') + '" style="--c:' + f.color + '" data-tip="frag:' + id + '" aria-label="' + f.name + '">' + IC.frag(id) + '<b>' + (F[id] || 0) + '</b></span>';
      }
    }
    return '<div class="char-strip">' + h + '</div>';
  }
  // 见闻（story-pack）：这个角色看过的旁白卡、区域卡、首领开场白、拾烬客的话、游魂说的话。没看过的只占一行「……」（不剧透），按出场顺序排
  function loreHtml() {
    const ST = G.STORY;
    let seen = 0, total = 0;
    const row = (ok, head, lines) => {
      total++;
      if (ok) seen++;
      return '<div class="lore-row' + (ok ? '' : ' no') + '">' + (head ? '<b>' + esc(head) + '</b>' : '') + (ok ? lines.map((l) => '<p>' + esc(l) + '</p>').join('') : '<p>' + G.T('……') + '</p>') + '</div>';
    };
    const sec = (t, body) => '<div class="lore-sec"><div class="sec-title sm">' + t + '</div>' + body + '</div>';
    let nar = '';
    for (const q of G.QUEST) if (q.nar) nar += row(G.questTold(q.id), '', q.nar);
    let areas = '';
    for (const z of G.ZONES) {
      const A = (G.OPEN_ZONES[z.id] && G.OPEN_ZONES[z.id].areas) || [{ name: z.name }];
      // 区域的一句话只写一次（在区域名后面，进过这一区的任何一片才写）；每片地图只写地名
      let h = '', any = false;
      A.forEach((a, i) => {
        const ok = G.seen('a.' + z.id + '.' + i);
        any = any || ok;
        h += row(ok, ok ? a.name : '', []);
      });
      areas += '<div class="lore-grp"><em>' + esc(z.name) + (any ? '<span>' + esc(z.desc) + '</span>' : '') + '</em>' + h + '</div>';
    }
    let boss = '';
    for (const k in ST.boss) boss += row(G.seen('b.' + k), G.seen('b.' + k) ? G.TF('{name} · {ep}', { name: G.BOSSES[k].name, ep: ST.boss[k].ep }) : '', [ST.boss[k].line]);
    let trd = '';
    for (const z of G.ZONES) {
      if (ST.trader.greet[z.id]) trd += row(G.seen('tg.' + z.id), '', [ST.trader.greet[z.id]]);
      if (ST.trader.after[z.id]) trd += row(G.seen('ta.' + z.id), '', [ST.trader.after[z.id]]);
    }
    let soul = '';
    for (const z of G.ZONES) if (ST.souls[z.id]) soul += row(G.seen('s.' + z.id), G.seen('s.' + z.id) ? z.name : '', ST.souls[z.id].lines);
    const smith = row(G.seen('m.smith'), '', ST.smith.meet) + row(G.seen('m.smithw'), '', [ST.smith.wander]); // forge-live：第一次见铁匠；forge-wander：路上碰到
    const body = sec(G.T('旁白'), nar) + sec(G.T('各地'), areas) + sec(G.T('首领'), boss) + sec(G.ENCOUNTERS.trader.name, trd) + sec(G.T('游魂'), soul) + sec(G.T('铁匠'), smith);
    return '<div class="sec-title sm codex-t">' + G.T('见闻') + '<span class="sec-note">' + G.TF('已见 {n} / {total}', { n: seen, total }) + '</span></div><div class="lore">' + body + '</div>';
  }
  function renderChar() {
    const sub = ui.charSub === 'codex' || ui.charSub === 'lore' ? ui.charSub : 'stats';
    const S = G.save;
    const subs =
      '<div class="subtabs">' +
      '<button type="button" tabindex="-1" class="subtab' + (sub === 'stats' ? ' on' : '') + G.T('" data-act="sub" data-sub="stats">属性</button>') +
      '<button type="button" tabindex="-1" class="subtab' + (sub === 'codex' ? ' on' : '') + G.T('" data-act="sub" data-sub="codex">图鉴</button>') +
      '<button type="button" tabindex="-1" class="subtab' + (sub === 'lore' ? ' on' : '') + G.T('" data-act="sub" data-sub="lore">见闻</button>') +
      '<span class="sub-note">' + (sub === 'stats' ? G.TF('等级 {n}', { n: S.level }) : sub === 'lore' ? G.T('这个角色一路上看到、听到的') : G.T('拾到过的记录所有角色共用')) + '</span>' +
      (portraitUi() ? helpBtn('in-page') : '') + '</div>';
    const body = sub === 'stats' ? '<div class="stats char-stats scroll" data-list data-scroll="stats"><div class="st-cols">' + statSheet() + '</div></div>' : sub === 'lore' ? '<div class="char-codex char-lore scroll" data-list data-scroll="lore">' + loreHtml() + '</div>' : '<div class="char-codex scroll" data-list data-scroll="codex">' + codexHtml() + '</div>';
    el.body.innerHTML = '<div class="charp' + (compactUi() ? ' cpt' : ' wide') + '">' + subs + charStrip() + body + pageNote('char', '') + '</div>' + popHtml();
  }

  // ============================================================
  // 技能页
  // ============================================================
  // 某个辅助宝石现在镶在哪：{ skill, idx } 或 null
  function supLocation(supId) {
    const sockets = G.save.sockets;
    for (const sid in sockets) {
      const arr = sockets[sid];
      for (let i = 0; i < arr.length; i++) if (arr[i] === supId) return { skill: sid, idx: i };
    }
    return null;
  }
  function reqText(sup) {
    return sup.req ? sup.req.map((t) => G.TAG_NAME[t]).join(' / ') : '';
  }
  // 辅助宝石镶不上某个技能的原因：缺标签，或者技能带着它排斥的标签（例如回响不能用于召唤）
  function unfitText(skillId, sup) {
    const sk = G.SKILLS[skillId];
    const bad = sup.no && sk ? sup.no.filter((t) => sk.tags.indexOf(t) >= 0) : [];
    if (bad.length) return G.TF('不能用于{tags}技能', { tags: bad.map((t) => G.TAG_NAME[t] || t).join(' / ') });
    if (sup.needCd && sk && !(sk.cd > 0)) return G.T('只能用于有冷却的技能'); // 储能
    if (sup.noId && sup.noId.indexOf(skillId) >= 0) return G.TF('{name}用不上', { name: sk.name });
    const vs = fitVariants(skillId, sup);
    if (vs.length) return G.TF('选{list}刻式时才能镶', { list: vs.join(' / ') });
    return G.TF('需要标签：{tags}', { tags: reqText(sup) });
  }
  // 这个技能的哪几种刻式用得上这颗辅助（标签随刻式变的时候，例如绵延只认雷桩）：刻式名的数组
  function fitVariants(skillId, sup) {
    const supId = Object.keys(G.SUPPORTS).find((k) => G.SUPPORTS[k] === sup);
    if (!supId || !G.VARIANTS[skillId] || !G.SKILL_V || !G.SKILL_V[skillId]) return [];
    const keep = G.SKILLS[skillId], out = [];
    for (const v of ['o'].concat(Object.keys(G.VARIANTS[skillId]))) {
      G.SKILLS[skillId] = G.skillVariant(skillId, v);
      if (G.supportFits(skillId, supId)) out.push(varName(skillId, v));
    }
    G.SKILLS[skillId] = keep;
    return out;
  }
  // 单位（lang-en）：中文「12 秒」「3.5 米」，英文 12s / 3.5m
  const uS = (v) => G.TF('{v} 秒', { v });
  const uM = (v) => G.TF('{v} 米', { v });
  // 适用范围的一句话：「任意技能」/ 「物理」/ 「任意技能（召唤物除外）」
  function scopeText(sup) {
    const no = sup.no && sup.no.length ? G.TF('（{tags}除外）', { tags: sup.no.map((t) => G.TAG_NAME[t] || t).join(' / ') }) : '';
    return (sup.req ? reqText(sup) : sup.needCd ? G.T('有冷却的技能') : G.T('任意技能')) + no;
  }

  // 召唤技能的召唤物数值：优先用 G.minionInfo（minions.js），缺的字段按 ctx.minion 自己算，都没有就给个不出错的空值
  function minionStats(id, ctx) {
    ctx = ctx || G.skillCtx(id);
    const m = ctx.minion || null;
    let info = null;
    try {
      info = typeof G.minionInfo === 'function' ? G.minionInfo(id) : null;
    } catch (err) {
      info = null;
    }
    info = info || {};
    // 不含暴击的每一击区间（与 G.calcHit 同一套乘法）
    let lo = 0;
    let hi = 0;
    for (const t in ctx.base) {
      const k = Math.max(0, 1 + ((ctx.inc && ctx.inc[t]) || 0) / 100) * (ctx.moreType && ctx.moreType[t] !== undefined ? ctx.moreType[t] : 1);
      lo += ctx.base[t][0] * k;
      hi += ctx.base[t][1] * k;
    }
    let ex = 0;
    for (const t in ctx.extra) ex += ctx.extra[t];
    lo *= (1 + ex / 100) * ctx.more;
    hi *= (1 + ex / 100) * ctx.more;
    const n = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
    const sk = G.SKILLS[id] || {};
    let count = 0;
    for (const mm of liveMinions()) if (mm && !mm.dead && !mm.relit && (mm.skill === id || (!mm.skill && mm.kind === sk.minion))) count++; // 续火的骸骨不算
    const rateCtx = m && m.interval > 0 ? 1 / m.interval : 0;
    return {
      count: n(info.count, count),
      cap: n(info.cap, m ? m.cap : sk.cap || 0),
      dmgMin: Math.round(n(info.dmgMin, lo)),
      dmgMax: Math.round(n(info.dmgMax, hi)),
      life: Math.round(n(info.life, m ? m.life : sk.life || 0)),
      // 每秒出手次数。minionInfo.rate 若给的是间隔秒数（> 1 秒一次的召唤物也只有守像），以 ctx 为准
      rate: rateCtx || n(info.rate, 0),
      dr: m ? m.dr : sk.dr || 0,
      radius: m ? m.radius : 0,
      taunt: m ? m.taunt : sk.taunt || null,
      dps: ctx.minion && G.skillDps ? G.skillDps(ctx) : 0,
    };
  }
  const liveMinions = () => (G.state && Array.isArray(G.state.minions) ? G.state.minions : []);

  // 召唤技能卡上的「继承装备」一行：统御外圈的天赋让召唤物继承你的武器伤害、护甲 / 抗性、装备生命。
  // 一点都没有时给一句去哪里点的提示
  function inheritNote(ctx) {
    const h = ctx.minion && ctx.minion.inherit;
    if (!h) return '';
    if (!(h.weapon > 0 || h.def > 0 || h.lifePct > 0)) {
      return G.T('<div class="sk-inh off"><i></i>统御外圈天赋可让召唤物继承武器伤害、护甲与抗性、装备生命</div>');
    }
    const parts = [];
    if (h.add) {
      const item = G.save.equip.weapon;
      const src = item ? wTypeName(item.baseIdx | 0) : G.T('空手');
      parts.push(G.TF('武器 <b>{lo}–{hi}</b> 物理 / 每击（{src}伤害 × {pct}%', { lo: fmtInt(h.add[0]), hi: fmtInt(h.add[1]), src, pct: fmt1(h.wMul > 1 ? h.wBase : h.weapon) }) + (h.wMul > 1 ? G.TF(' × 万魂旗 {k}', { k: +h.wMul.toFixed(2) }) : '') +
        (h.gate < 1 ? G.TF(' × 物品等级 {il} 折算 {pct}%', { il: h.ilvl, pct: Math.round(h.gate * 100) }) : '') + (h.soul > 1 ? G.TF(' × {k} 倍', { k: h.soul }) : '') + (ctx.sk.inherit > 1 ? G.TF(' × 守像 {k}', { k: ctx.sk.inherit }) : '') + G.T('）'));
    } else if (h.weapon > 0) {
      parts.push(G.T('武器：没有装备武器，无可继承'));
    }
    if ((h.def > 0 || h.lifePct > 0) && h.gateDef < 1) parts.push(G.TF('防御与生命按装备平均物品等级 {il} 折算 {pct}%', { il: h.ilvlDef, pct: Math.round(h.gateDef * 100) }));
    if (h.def > 0) {
      parts.push(G.TF('护甲 <b>{v}</b>', { v: fmtInt(h.armour) }));
      parts.push(G.TF('抗性 <b>{v}</b>', { v: G.ELEMS.map((t) => '<span style="color:' + G.TYPE_COLOR[t] + '">' + Math.round(h.res[t]) + '%</span>').join(' / ') }));
    }
    if (h.lifePct > 0) parts.push(G.TF('生命 <b>+{v}</b>', { v: fmtInt(h.life) }));
    return G.TF('<div class="sk-inh"><i></i><span>继承装备：{list}</span></div>', { list: parts.join(' · ') });
  }

  // 攻击技能卡上的一行：每一击 = 武器伤害 × 武器倍率 × 技能等级加成，出手速度随武器攻速
  function attackNote(ctx) {
    const w = ctx.weapon || G.FISTS || null;
    if (!w || !(ctx.wm > 0)) return '';
    const item = G.save.equip.weapon;
    const src = item ? wTypeName(item.baseIdx | 0) : G.T('空手');
    const lk = ctx.levelK > 1.0005 ? G.TF('<span class="wn-op">×</span>等级 <b>+{pct}%</b>', { pct: Math.round((ctx.levelK - 1) * 100) }) : '';
    return (
      G.TF('<div class="sk-anote wpn"><i></i><span>伤害取自武器：{src} <b>{lo}–{hi}</b><span class="wn-op">×</span>倍率 <b>{pct}%</b>', { src, lo: Math.round(w.min), hi: Math.round(w.max), pct: Math.round(ctx.wm * 100) }) + lk +
      G.TF(' · 攻速 <b>×{aps}</b>', { aps: (w.aps > 0 ? w.aps : 1).toFixed(2) }) + (G.cdAps && G.cdAps(ctx.sk) ? G.T('（攻速折进伤害）') : '') + (item ? '' : G.T('（空手很弱）')) + '</span></div>'
    );
  }

  // ---------- 武器普攻卡：右键固定是手里武器的普攻（空手是拳击）；3 个辅助孔属于卡片本身（save.sockets[G.BASIC_CARD]） ----------
  const BASIC_KEY = () => G.BASIC_CARD || 'wbasic';
  const RANGED_ORDER = ['gatling', 'flamer', 'revolver', 'huntbow', 'eagle', 'runebow', 'emberbow'];
  // 卡片底下一排：每种武器各自的普攻（近战、施法、魂幡、空手在前，远程在后）
  const BASIC_ORDER = ['blade', 'daggers', 'hammer', 'katana', 'staff', 'wand', 'banner', 'lantern', 'fists'].concat(RANGED_ORDER);
  const basicTypeName = (t) => {
    if (t === 'fists') return G.T('空手');
    const bi = (G.BASES.weapon || []).findIndex((b) => b && b.type === t);
    return bi >= 0 ? wTypeName(bi) : t;
  };
  const GAUGE_TXT = {
    heat: G.T('热度：开火上涨，停火回落。满了 <kbd>R</kbd> 亮起，放出时排空'),
    focus: G.T('专注：命中上涨，暴击和远距离更多，挨打会掉。满了 <kbd>R</kbd> 亮起，放出限时增益'),
  };
  // 技能名（辅助孔的主人可能是武器普攻卡，它不是一个技能）
  const skName = (id) => (id === BASIC_KEY() ? G.T('武器普攻') : G.SKILLS[id] ? G.SKILLS[id].name : String(id));
  function basicCard(parts) {
    const S = G.save, key = BASIC_KEY(), rw = rangedNow();
    const id = G.weaponBasic ? G.weaponBasic() : null;
    const sk = id ? G.SKILLS[id] : null;
    const socks = S.sockets[key] || [null, null, null];
    let live = [];
    try {
      live = id && typeof G.basicSupports === 'function' ? G.basicSupports(id) : [];
    } catch (e) {
      live = [];
    }
    let sockets = '';
    for (let i = 0; i < 3; i++) {
      const sup = socks[i];
      const picking = ui.picker && ui.picker.skill === key && ui.picker.idx === i;
      if (sup && G.SUPPORTS[sup]) {
        const idle = id && live.indexOf(sup) < 0; // 镶着，但对现在这把武器的普攻不生效
        sockets +=
          '<button type="button" tabindex="-1" class="sock full' + (idle ? ' idle' : '') + '" data-act="socket" data-skill="' + key + '" data-idx="' + i + '" data-tip="sock:' + sup + '" data-drag="sup:' + sup + '">' +
          IC.sup(sup) + G.SUPPORTS[sup].name + (idle ? G.T('<em>不生效</em>') : '') + '</button>';
      } else {
        sockets += '<button type="button" tabindex="-1" class="sock' + (picking ? ' picking' : '') + '" data-act="socket" data-skill="' + key + '" data-idx="' + i + G.T('"><i></i>空槽</button>');
      }
    }
    const row = BASIC_ORDER.filter((t) => G.SKILLS['basic_' + t]).map((t) => {
      const bid = 'basic_' + t, bs = G.SKILLS[bid];
      return '<span class="wsl' + (bid === id ? ' on' : '') + '" style="--c:' + bs.color + '" data-tip="wsk:' + bid + '">' + IC.skill(bid) + '<em>' + basicTypeName(t) + '</em></span>';
    }).join('');
    const num = (label, val, cls) => '<div class="sk-num' + (cls ? ' ' + cls : '') + '"><span>' + label + '</span><b>' + val + '</b></div>';
    let body;
    if (sk) {
      let ctx = null, avg = 0, rate = 0;
      try {
        ctx = G.skillCtx(id);
        avg = G.avgHit(ctx);
        rate = G.skillRate(ctx);
      } catch (e) {
        ctx = null;
      }
      const g = sk.rtype && rw ? rw.gauge : null;
      let nums = '';
      if (ctx && sk.combo) {
        // 近战连招：每段平均、整套的段数和秒伤（按住右键一路打完、攻速快慢整串一起缩放）
        nums = num(G.T('每段平均'), fmtDmg(avg), 'hl') + num(G.T('连招'), G.TF('{n} 段', { n: sk.combo.length })) + num(G.T('估算秒伤'), fmtDmg(avg * rate)) +
          num(G.T('暴击率'), fmt1(ctx.crit) + '%') + num(G.T('魔力消耗'), G.T('无'));
      } else if (ctx) {
        nums = num(sk.rtype === 'flamer' ? G.T('每一跳') : sk.cyc ? G.T('每发平均') : G.T('每发伤害'), fmtDmg(avg), 'hl') +
          num(sk.rtype === 'flamer' ? G.T('每秒几跳') : G.T('每秒几发'), rate > 0 ? rate.toFixed(2) : '—') +
          num(G.T('估算秒伤'), fmtDmg(avg * rate)) +
          num(G.T('暴击率'), fmt1(ctx.crit) + '%') +
          (g ? num(g.name, Math.floor(g.v) + ' / ' + g.max, g.full ? 'full' : '') : '') +
          (sk.perMinion ? num(G.T('召唤物加成'), '+' + Math.round(((ctx.more / Math.max(1e-6, 1 + (G.player.S.minionMore || 0) / 100)) - 1) * 100) + '%') : '') +
          num(G.T('魔力消耗'), G.T('无'));
      }
      // 元素：施法武器的普攻取你加成最高的元素
      const el = ctx && !ctx.attack && !sk.asMinion ? Object.keys(ctx.base)[0] : null;
      body =
        '<div class="sk-desc"><span class="sk-dt">' + sk.desc + '</span>' + altBox(sk.alt) + '</div>' +
        (sk.combo ? '<div class="sk-combo">' + sk.combo.map((c, i) => '<span' + (c.w >= 2 ? ' class="fin"' : '') + '>' + (c.w >= 2 ? G.T('终结 ') : G.TF('第 {n} 段 ', { n: i + 1 })) + '×' + c.mult + '</span>').join('<i></i>') + '</div>' : '') +
        (comboSteps(sk) && !sk.combo ? '<div class="sk-combo">' + sk.cyc.map((c, i) => '<span' + (c.heavy ? ' class="fin">' + G.T('重弹 ') : '>' + G.TF('第 {n} 发 ', { n: i + 1 })) + '×' + c.mult + '</span>').join('<i></i>') + '</div>' : '') + // 灵弹：三下一轮
        (nums ? '<div class="sk-nums">' + nums + '</div>' : '') +
        (ctx && ctx.attack ? attackNote(ctx) : '') +
        (el ? G.TF('<div class="sk-anote"><i></i><span>法术：随武器物品等级成长，属性取加成最高的元素（现在是 <b style="color:{c}">{el}</b>）</span></div>', { c: G.TYPE_COLOR[el], el: G.TYPE_NAME[el] }) : '') +
        (sk.asMinion ? G.T('<div class="sk-anote"><i></i><span>伤害按召唤物计算，吃召唤物加成和辅助</span></div>') : '') +
        (g ? '<div class="sk-anote gauge ' + g.kind + '"><i></i><span>' + (GAUGE_TXT[g.kind] || '') + '</span></div>' : '');
    } else {
      body =
        G.T('<div class="sk-desc"><kbd>右键</kbd>是武器自己的普攻，不耗魔力。</div>') +
        G.T('<div class="sk-anote"><i></i><span>辅助孔属于这张卡，换武器不用取下</span></div>');
    }
    const item = S.equip.weapon;
    const src = item ? G.TF('来自 {item} · {type}', { item: esc(G.itemName(item)), type: wTypeName(item.baseIdx | 0) }) : G.T('空手');
    const P = {
      // 左轮 / 冰弓原来只有烬铸（熔芯 / 凛羽）才有，普攻卡带余烬描边；class-wpn-fix 之后普通的也会掉，描边只留给烬铸那把
      cls: 'skill-card basic-card' + (sk ? '' : ' off') + (sk && /revolver|emberbow/.test(sk.rtype) && S.equip.weapon && S.equip.weapon.rarity === 3 ? ' uq' : ''),
      c: sk ? sk.color : '#a08868',
      lock: '',
      icon: '<div class="sk-icon"' + (id ? ' data-tip="wsk:' + id + '"' : '') + '>' + (id ? IC.skill(id) : IC.basicBlank ? IC.basicBlank() : '') + '</div>',
      title: '<div class="sk-name">' + G.T('武器普攻') + (sk ? '<em class="bc-name">' + sk.name + '</em>' : '') + '</div>' + '<div class="wsk-src">' + src + '</div>',
      binds: '<span class="bind lock' + (sk ? ' on' : '') + G.T('">右键</span>'),
      name: G.T('武器普攻') + (sk ? '<em class="bc-name">' + sk.name + '</em>' : ''),
      kind: src,
      up: '',
      body: body + '<div class="wsk-row">' + row + '</div>',
      socks: G.T('<div class="sk-socks"><span class="sk-socks-label">辅助</span>') + sockets + '</div>',
    };
    return parts ? P : cardFull(P, key);
  }

  // 技能页右栏顶上的武器技一节：当前武器技的卡片（数值、成长方式；不能镶辅助），下面一排是每种武器各自的武器技
  function wskillSection(parts) {
    const S = G.save;
    const item = S.equip.weapon;
    const id = curWSkill();
    const row = (G.BASES.weapon || [])
      .map((b, bi) => {
        const wid = b && b.wskill && G.SKILLS[b.wskill] ? b.wskill : null;
        const type = wTypeOf(bi);
        const on = !!item && (item.baseIdx | 0) === bi;
        return (
          '<span class="wsl' + (on ? ' on' : '') + '" style="--c:' + (wid ? G.SKILLS[wid].color : IC.wskColor(type)) + '"' + (wid ? ' data-tip="wsk:' + wid + '"' : '') + '>' +
          (wid ? IC.skill(wid) : IC.wsk(type)) + '<em>' + wTypeName(bi) + '</em></span>'
        );
      })
      .join('');
    let main, icon = '', title = '', wname = '', wsrc = '';
    if (!id) {
      main =
        '<div class="wsk-empty"><div class="wsk-slot">R</div><div><b>' + (item ? G.T('这把武器没有武器技') : G.T('没有装备武器')) + '</b>' +
        G.T('<p>每种武器自带一招 <kbd>R</kbd> 键<b>武器技</b>。') + (item ? '' : G.T('装备武器即可使用。')) + '</p></div></div>';
    } else {
      const sk = G.SKILLS[id];
      let ctx = null;
      let avg = 0;
      let rate = 0;
      try {
        ctx = G.skillCtx(id);
        avg = G.avgHit(ctx);
        rate = G.skillRate(ctx);
      } catch (e) {
        ctx = null;
      }
      const blood = G.player.S.bloodMagic > 0;
      const num = (label, val, cls) => '<div class="sk-num' + (cls ? ' ' + cls : '') + '"><span>' + label + '</span><b>' + val + '</b></div>';
      const isAtk = sk.tags.indexOf('attack') >= 0;
      let lvl = 0;
      try {
        lvl = typeof G.weaponSkillLevel === 'function' ? G.weaponSkillLevel(id) : 0;
      } catch (e) {
        lvl = 0;
      }
      let nums = ctx
        ? num(G.T('每次伤害'), fmtDmg(avg), 'hl') +
          num(G.T('冷却'), ctx.cd > 0 ? uS(fmt1(ctx.cd)) : G.T('无')) +
          num(G.T('估算秒伤'), fmtDmg(avg * rate)) +
          num(blood ? G.T('生命消耗') : G.T('魔力消耗'), ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无')) +
          num(G.T('暴击率'), sk.sureCrit ? G.T('必定暴击') : fmt1(ctx.crit) + '%') +
          num(G.T('等级'), lvl ? 'Lv ' + lvl : '—')
        : '';
      // 烬铸技：换一组更能说明它的数字
      if (ctx && sk.uskill) {
        const cdN = num(G.T('冷却'), uS(fmt1(ctx.cd)));
        const costN = num(blood ? G.T('生命消耗') : G.T('魔力消耗'), ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无'));
        if (ctx.minion) {
          const one = G.avgHit(ctx);
          nums = num(G.T('英灵每击'), fmtDmg(one), 'hl') + num(G.T('英灵生命'), fmtInt(ctx.minion.life)) + num(G.T('数量 · 持续'), G.TF('{n} 位 · {d} 秒', { n: sk.n, d: sk.dur })) + cdN + costN + num(G.T('等级'), lvl ? 'Lv ' + lvl : '—');
        } else if (sk.kind === 'ustaff') {
          const per = avg / (sk.useMult || 1);
          nums = num(G.T('每一击'), fmtDmg(per), 'hl') + num(G.T('击数'), G.TF('{n} 击 · {d} 秒', { n: Math.round(sk.dur / sk.tick), d: sk.dur })) + num(G.T('异常累积'), '+' + sk.ailment + '%') + cdN + costN + num(G.T('等级'), lvl ? 'Lv ' + lvl : '—');
        } else {
          const per = avg / (sk.useMult || 1);
          nums = num(G.T('单体总伤'), fmtDmg(avg), 'hl') + num(G.T('每一闪 · 斩痕'), fmtDmg(per * sk.pass) + ' · ' + fmtDmg(per * sk.cut)) + num(G.T('每层残刃'), fmtDmg(per * sk.mark)) + cdN + costN + num(G.T('暴击率'), fmt1(ctx.crit) + '%');
        }
      }
      // 远程武器的量表技：没有冷却、不耗魔力，量表满了才能放
      if (ctx && sk.rgauge) {
        const rw = rangedNow(), g = rw && rw.gauge;
        const gN = num(g ? g.name : G.T('能量条'), g ? Math.floor(g.v) + ' / ' + g.max : '—', g && g.full ? 'full' : '');
        if (sk.buff) {
          const dur = sk.buff.dur * Math.max(0.1, 1 + ((G.player.S && G.player.S.buffDur) || 0) / 100);
          nums = num(G.T('增益持续'), uS(fmt1(dur)), 'hl') + gN + num(G.T('冷却'), G.T('无')) + num(G.T('魔力消耗'), G.T('无')) + num(G.T('暴击率'), fmt1(ctx.crit) + '%') + num(G.T('等级'), lvl ? 'Lv ' + lvl : '—');
        } else if (sk.basicOf) {
          // 按普攻折算的（熔光炮台、焚天炎爆）：整招的伤害（炮台 = 两座打满全程的合计），冷却那格换成折合几秒普攻
          nums = num(sk.turret ? G.T('两座合计') : G.T('整招伤害'), fmtDmg(avg), 'hl') + gN + num(G.T('折合普攻'), uS(fmt1(sk.basicSec * (sk.useMult || 1)))) + num(G.T('魔力消耗'), G.T('无')) + num(G.T('暴击率'), fmt1(ctx.crit) + '%') + num(G.T('等级'), lvl ? 'Lv ' + lvl : '—');
        } else {
          nums = num(sk.useMult > 1 ? G.T('整招伤害') : G.T('每次伤害'), fmtDmg(avg), 'hl') + gN + num(G.T('冷却'), G.T('无')) + num(G.T('魔力消耗'), G.T('无')) + num(G.T('暴击率'), fmt1(ctx.crit) + '%') + num(G.T('等级'), lvl ? 'Lv ' + lvl : '—');
        }
      }
      const w = ctx && ctx.weapon ? ctx.weapon : wStats(item);
      const gk = wGrowKind(sk);
      const bsk = sk.basicOf && G.SKILLS[sk.basicOf];
      const grow = gk === 'attack' && bsk && ctx
        ? G.T('攻击型：按普攻折算：') + (sk.turret
            ? G.TF('两座炮台打满 {d} 秒 = 机炮转满之后扫射 <b>{s} 秒</b>（每秒约 <b>{r}</b> 发', { d: sk.turret.dur, s: fmt1(sk.basicSec), r: fmt1(G.basicShots(sk) / sk.basicSec) })
            : G.TF('火浪 = 喷枪持续喷射 <b>{s} 秒</b>，火场烧满再加 <b>{s2} 秒</b>（每秒约 <b>{r}</b> 跳', { s: fmt1(sk.basicSec), s2: fmt1(sk.basicSec * ((sk.useMult || 1) - 1)), r: fmt1(G.basicShots(sk) / sk.basicSec) })) +
          G.T('），伤害取自武器') + (w ? ' <b>' + Math.round(w.min) + '–' + Math.round(w.max) + '</b>' : '') + G.T('，等级随角色等级')
        : gk === 'attack'
        ? G.T('攻击型：伤害取自武器') + (w ? ' <b>' + Math.round(w.min) + '–' + Math.round(w.max) + '</b>' : '') + (ctx && ctx.wm > 0 ? G.TF('<span class="wn-op">×</span>倍率 <b>{pct}%</b>', { pct: Math.round(ctx.wm * 100) }) : '') + G.T('，等级随角色等级')
        : gk === 'minion'
          ? (sk.champ ? G.T('召唤型：英灵按召唤物计算，等级随武器物品等级') : G.T('召唤型：魂火按召唤物计算，等级随武器物品等级')) + (lvl ? G.TF('（Lv {n}）', { n: lvl }) : '') + (sk.champ ? G.T('，吃召唤物伤害加成、生命加成与继承（辅助宝石不算）') : G.T('，吃召唤物伤害加成（辅助宝石不算）'))
          : G.T('法术型：等级 = 武器物品等级 × 0.75') + (lvl ? G.TF('（Lv {n}）', { n: lvl }) : '') + (sk.kind === 'wwand' && G.player.uMech === 'void' ? G.T('，属性固定为混沌') : G.T('，吃元素伤害加成'));
      icon = '<div class="sk-icon">' + IC.skill(id) + '</div>';
      wname = sk.name + (sk.uskill ? G.T('<em class="usk-tag">烬铸技</em>') : '');
      wsrc = G.TF('来自 {item} · {type}', { item: esc(item ? G.itemName(item) : ''), type: wTypeName(item ? item.baseIdx | 0 : 0) }) +
        (sk.uskill && sk.replaces && G.SKILLS[sk.replaces] ? G.TF(' · 替换「{name}」', { name: G.SKILLS[sk.replaces].name }) : '') +
        (sk.kind === 'wwand' && G.player.uMech === 'void' ? G.T(' · 属性固定为混沌') : '');
      title = '<div class="sk-name">' + wname + '</div><div class="wsk-src">' + wsrc + '</div>';
      main =
        '<div class="sk-desc">' + sk.desc + altBox(sk.alt) + '</div>' +
        (nums ? '<div class="sk-nums">' + nums + '</div>' : '') +
        '<div class="sk-anote wpn"><i></i><span>' + grow + '</span></div>' +
        (sk.rgauge
          ? '<div class="sk-anote gauge ' + (GUN_TYPES.indexOf(sk.wtype) >= 0 ? 'heat' : 'focus') + '"><i></i><span>' + G.TF('{g}满时 R 亮起，放出后清零', { g: GUN_TYPES.indexOf(sk.wtype) >= 0 ? G.T('热度') : G.T('专注') }) + (sk.uskill ? G.T('；烬铸武器专属') : '') + G.T('；不能镶辅助</span></div>')
          : '<div class="sk-anote cd"><i></i><span>' + (sk.uskill ? G.T('烬铸武器专属；') : '') + G.T('不能镶辅助</span></div>'));
    }
    // 第二排：三把烬铸武器各自的烬铸技（拿着的那把亮起）
    const urow = Object.keys(G.SKILLS).filter(isUSkill).map((u) =>
      '<span class="usl' + (u === id ? ' on' : '') + '" style="--c:' + G.SKILLS[u].color + '" data-tip="wsk:' + u + '">' + IC.skill(u) + '<em>' + esc(uOfSkill(u) ? G.T(uOfSkill(u).name, 'unique') : '') + '</em></span>').join('');
    const rows = '<div class="wsk-row">' + row + '</div>' + (urow ? G.T('<div class="wsk-row urow"><b>烬铸技</b>') + urow + '</div>' : '');
    const P = {
      cls: 'wsk-card' + (isUSkill(id) ? ' uskill' : ''),
      c: id ? G.SKILLS[id].color : '#8c7f6d',
      lock: '',
      icon: icon || '<div class="sk-icon"><span class="wsk-slot">R</span></div>',
      title: title,
      binds: '',
      name: id ? wname : G.T('武器技'),
      kind: id ? wsrc : item ? G.T('这把武器没有武器技') : G.T('没有装备武器'),
      up: '',
      body: main + rows,
      socks: '',
    };
    if (parts) return P;
    return '<div class="' + P.cls + '" style="--c:' + P.c + '">' + (id ? '<div class="sk-top">' + icon + '<div class="sk-title">' + title + '</div></div>' : '') + main + rows + '</div>';
  }

  // 召唤技能卡上的「自动召唤」开关：点它切换；写明在技能栏上按哪个键也能切换、Shift 是手动召唤
  function autoRow(id) {
    const on = G.autoSummonOn(id);
    const slot = G.save.bar.indexOf(id);
    const k = slot >= 0 ? KEY_LABEL[slot] : '';
    const how = slot < 0
      ? G.T('放进技能栏后生效')
      : (on ? G.T('数量不满时在你身边自动补上，魔力不够就暂停') : G.T('开启后自动召唤到上限')) + (touchOn() ? G.T(' · 轻点技能键切换 · 从技能键拖出去松手，在准星处召唤一次') : G.TF(' · 按 <kbd>{k}</kbd> 切换 · <kbd>Shift</kbd>+<kbd>{k}</kbd> 在准星处召唤一次', { k }));
    return (
      '<div class="sk-auto' + (on ? ' on' : '') + '">' +
      '<button type="button" tabindex="-1" class="sk-auto-btn" data-act="autosum" data-skill="' + id + '" aria-pressed="' + on + G.T('"><i></i>自动召唤<b>') + (on ? G.T('开') : G.T('关')) + '</b></button>'
 +
      '<span>' + how + '</span></div>'
    );
  }

  function skillCard(id, parts) {
    const S = G.save;
    const sk = G.SKILLS[id];
    const ctx = G.skillCtx(id);
    const avg = G.avgHit(ctx);
    const rate = G.skillRate(ctx); // 含命中时的顿帧，受冷却限制，和实际打出来的节奏一致
    const blood = G.player.S.bloodMagic > 0;
    const socks = S.sockets[id] || [null, null, null];
    // 职业（class-d2）：放不出来的宝石变灰，写明原因（别的职业的：改选到能用的职业就恢复）
    const blk = G.castBlock ? G.castBlock(id) : null;

    let binds = '';
    if (armoryImb(id) && !blk) binds = '<button type="button" tabindex="-1" class="bind imb' + (S.imbue === id ? ' on' : '') + '" data-act="imbslot" data-skill="' + id + '">' + G.T('装填槽') + '</button>'; // 弹药匠：装填只进装填槽
    for (let i = 0; i < 4 && !(blk && blk.why === 'cls') && !armoryImb(id); i++) { // 别的职业的技能不给按键标签（上不了技能栏）
      if (i === 1) {
        binds += G.T('<span class="bind locked" data-tip="txt:右键固定是武器普攻，不能绑别的技能">') + KEY_LABEL[i] + '</span>';
        // 右键改版时三格都满、被收起来的技能：标一下，点任意一个按键标签绑上就取出来
        if (S.rmbKeep === id) binds += G.T('<span class="bind locked kept" data-tip="txt:没绑按键：点左键 / Q / E 绑上">收起</span>');
        continue;
      }
      binds +=
        '<button type="button" tabindex="-1" class="bind' + (S.bar[i] === id ? ' on' : '') + '" data-act="bind" data-skill="' + id + '" data-slot="' + i + '">' + KEY_LABEL[i] + '</button>';
    }
    let sockets = '';
    for (let i = 0; i < 3; i++) {
      const sup = socks[i];
      const picking = ui.picker && ui.picker.skill === id && ui.picker.idx === i;
      if (sup) {
        const idle = !G.supportFits(id, sup); // 镶着，但对这一刻的刻式不生效（换回用得上的刻式就生效）
        sockets +=
          '<button type="button" tabindex="-1" class="sock full' + (idle ? ' idle' : '') + '" data-act="socket" data-skill="' + id + '" data-idx="' + i + '" data-tip="sock:' + sup + '" data-drag="sup:' + sup + '">' +
          IC.sup(sup) + G.SUPPORTS[sup].name + (idle ? G.T('<em>不生效</em>') : '') + '</button>';
      } else {
        sockets +=
          '<button type="button" tabindex="-1" class="sock' + (picking ? ' picking' : '') + '" data-act="socket" data-skill="' + id + '" data-idx="' + i + G.T('"><i></i>空槽</button>');
      }
    }
    const num = (label, val, cls) => '<div class="sk-num' + (cls ? ' ' + cls : '') + '"><span>' + label + '</span><b>' + val + '</b></div>';
    let nums;
    let note = '';
    const tower = !!(sk.deploy && sk.mech !== 'pylon' && ctx.totem); // 雷塔（tower-star 起是法术图腾，不是召唤物）
    const mi = sk.kind === 'summon' ? minionStats(id, ctx) : null;
    if (tower) {
      // 雷塔：每道雷的平均伤害、间隔、持续、秒伤（一座，重雷算进去）
      const T = sk.tower, hv = T.heavy, dps = G.skillDps(ctx);
      nums =
        num(G.T('平均击中'), fmtInt(avg), 'hl') +
        num(G.T('每道雷间隔'), uS(fmt1(ctx.totem.interval))) +
        num(G.T('持续'), uS(fmt1(T.dur * ctx.durK))) +
        num(G.T('估算秒伤'), fmtInt(dps)) +
        num(blood ? G.T('生命消耗') : G.T('魔力消耗'), ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无')) +
        num(G.T('暴击率'), fmt1(ctx.crit) + '%');
      const bits = [G.TF('施放 {s} 秒', { s: fmt1(ctx.time) }), G.TF('射程 {r} 米 · 连锁 {n} 次', { r: fmt1(ctx.totem.reach), n: ctx.chain })];
      if (hv) bits.push(G.TF('每第 {n} 道是 {k} 倍的重雷', { n: hv.every, k: hv.k }));
      note = '<div class="sk-anote"><i></i>' + bits.join(' · ') + '</div>';
    } else if (mi) {
      // 召唤技能：卡片上是召唤物自己的数值（每一击、出手频率、生命、现存数量 / 上限）
      const tank = !!(ctx.minion && ctx.minion.mech === 'bastion'); // 刻式「磐垒」：只扛不打，卡片上不写伤害
      nums =
        (tank ? num(G.T('伤害'), G.T('无'), 'hl') : num(G.T('每击伤害'), mi.dmgMin === mi.dmgMax ? fmtInt(mi.dmgMin) : fmtInt(mi.dmgMin) + '–' + fmtInt(mi.dmgMax), 'hl')) +
        num(G.T('每秒攻击'), mi.rate > 0 && !tank ? mi.rate.toFixed(2) : '—') +
        num(G.T('召唤物生命'), fmtInt(mi.life)) +
        num(G.T('数量'), mi.count + ' / ' + mi.cap, mi.count >= mi.cap ? 'full' : '') +
        num(blood ? G.T('生命消耗') : G.T('魔力消耗'), ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无')) +
        num(G.T('冷却'), ctx.cd > 0 ? uS(fmt1(ctx.cd)) : G.T('无'));
      const bits = [G.TF('施放 {s} 秒', { s: fmt1(ctx.time) })];
      if (mi.dr > 0) bits.push(G.TF('减伤 {v}%', { v: Math.round(mi.dr) }));
      if (ctx.minion && ctx.minion.mech === 'boulder' && ctx.minion.vx.taunt > 0) bits.push(G.TF('命中嘲讽 {s} 秒', { s: fmt1(ctx.minion.vx.taunt) })); // 刻式「掷岩」：砸中就嘲讽
      if (tank) {
        const B = ctx.minion.vx;
        bits.push(G.TF('护域 {r} 米：减伤 {dr}% · 敌人减速 {sl}%', { r: B.r, dr: B.dr, sl: Math.round(B.slow * 100) }));
      } else if (mi.radius > 0) bits.push(G.TF('砸地半径 {r}', { r: fmt1(mi.radius) }));
      if (mi.taunt) bits.push(G.TF('嘲讽 {s} 秒 / 半径 {r}', { s: fmt1(mi.taunt.cd), r: fmt1(mi.taunt.r) }));
      const pm = ctx.minion && ctx.minion.charge ? ctx.minion : null;
      if (pm) {
        // 焚骨祭司：火弹的爆炸半径、一次几枚，焰蓄攒满放的两种大招
        bits.push(G.TF('火弹爆炸半径 {r}', { r: fmt1(pm.explode) }) + (pm.bolts > 1 ? G.TF(' · 一次 {n} 枚', { n: pm.bolts }) : ''));
        bits.push(G.TF('焰蓄 {n} 点：坠焰 {k} 倍 / 半径 {r}，灼链 {s} 秒 × 每跳 {k2} 倍', { n: pm.charge.max, k: fmt1(pm.meteor.mult), r: fmt1(pm.meteor.radius), s: fmt1(pm.beam.dur), k2: fmt1(pm.beam.mult) }));
      }
      if (mi.dps > 0) bits.push((mi.cap > 1 ? G.TF('满员秒伤约 {v}', { v: fmtInt(mi.dps) }) : G.TF('秒伤约 {v}', { v: fmtInt(mi.dps) })) + (pm ? G.T('（单体）') : ''));
      note = '<div class="sk-mnote"><i></i>' + bits.join(' · ') + '</div>' + inheritNote(ctx) + (blk ? '' : autoRow(id)); // 变灰的召唤宝石不给自动召唤开关
    } else if (sk.kind === 'imbue') {
      // 装填（imbue）：开关，不打人；卡片上是附带的元素伤害、保留和这种装填的效果
      const I = sk.imbue, add = I.add + I.addLv * ((G.skillLvl(id) || 1) - 1), on = G.imbueOn && G.imbueOn() === id;
      const EN = { fire: G.T('火焰'), cold: G.T('冰霜'), light: G.T('闪电') };
      nums =
        num(G.TF('附带{el}', { el: EN[sk.elem] }), fmt1(add) + '%', 'hl') +
        num(blood ? G.T('生命保留') : G.T('魔力保留'), fmt1(G.auraReserve(id)) + '%') +
        (I.splash ? num(G.T('铁水'), G.TF('半径 {r} 米', { r: fmt1(I.splash.r) })) : '') +
        (I.wedge ? num(G.T('放电'), G.TF('{n} 枚 · {pct}%', { n: I.wedge.n, pct: Math.round(I.wedge.zap * 100) })) : '') +
        (I.chilled ? num(G.T('打冰缓的敌人'), '+' + I.chilled + '%') : '') +
        (I.shard ? num(G.T('冰屑'), Math.round(I.shard.k * 100) + '%') : '');
      note = '<div class="sk-anote"><i></i>' + (on ? G.T('装着') : S.imbue === id ? G.T('保留不足 / 武器不对，没生效') : armoryImb(id) ? G.T('放进装填槽就装上') : G.T('按一下装上，再按卸下')) + G.T(' · 只对物理投射物（枪、散钉、飞刃、反冲弹）</div>');
    } else if (sk.buff) {
      // 黑焰：不脉冲、自己没有伤害；卡片上是每一击额外的混沌伤害比例和保留
      const F = G.auraOn(id) ? G.flamePct() : Math.min(sk.flame.cap, sk.flame.k0 + sk.flame.k1 * ((G.skillLvl(id) || 1) - 1)) * (1 + Math.max(0, G.player.S.flameEff || 0) / 100);
      nums =
        num(G.T('额外混沌'), fmt1(F) + '%', 'hl') +
        num(blood ? G.T('生命保留') : G.T('魔力保留'), fmt1(ctx.reserve) + '%') +
        num(G.T('封顶'), fmt1(sk.flame.cap) + '%');
      note = '<div class="sk-anote"><i></i>' + (G.auraOn(id) ? G.T('生效中') : G.auraSlotted(id) ? G.T('保留不足，未生效') : G.T('放进技能栏即生效')) + G.T(' · 不用按键</div>');
    } else if (sk.kind === 'aura' && sk.mech === 'guard') {
      // 刻式「护涡」光环：常驻绕身的旋风。avg 是贴身单体每秒挨的总量（useMult 跳），每跳 = avg ÷ useMult
      const tick = avg / sk.useMult, dps = avg * rate;
      nums =
        num(G.T('每跳伤害'), tick < 10 ? fmt1(tick) : fmtInt(tick), 'hl') +
        num(G.T('估算秒伤'), dps < 10 ? fmt1(dps) : fmtInt(dps)) +
        num(G.T('旋风'), G.TF('{n} 团', { n: sk.count + Math.max(0, ctx.proj - 1) })) +
        num(blood ? G.T('生命保留') : G.T('魔力保留'), fmt1(ctx.reserve) + '%') +
        num(G.T('绕身半径'), fmt1(sk.guard.r * Math.sqrt(ctx.area))) +
        num(G.T('暴击率'), fmt1(ctx.crit) + '%');
      note = '<div class="sk-anote"><i></i>' + (G.auraOn(id) ? G.T('生效中') : G.auraSlotted(id) ? G.T('保留不足，未生效') : G.T('放进技能栏即生效')) + G.T(' · 不用按键</div>');
    } else if (sk.kind === 'aura') {
      // 光环：没有施放，只有保留；卡片上是每一跳的伤害、每秒几跳和半径
      nums =
        num(G.T('每跳伤害'), avg < 10 ? fmt1(avg) : fmtInt(avg), 'hl') +
        num(G.T('每秒脉冲'), rate.toFixed(2)) +
        num(G.T('估算秒伤'), avg * rate < 10 ? fmt1(avg * rate) : fmtInt(avg * rate)) +
        num(blood ? G.T('生命保留') : G.T('魔力保留'), fmt1(ctx.reserve) + '%') +
        num(G.T('半径'), fmt1(G.auraRadius(ctx))) +
        num(G.T('暴击率'), fmt1(ctx.crit) + '%');
      note = '<div class="sk-anote"><i></i>' + (G.auraOn(id) ? G.T('生效中') : G.auraSlotted(id) ? G.T('保留不足，未生效') : G.T('放进技能栏即生效')) + G.T(' · 不用按键</div>');
    } else {
      nums =
        num(ctx.cd > 0 ? G.T('每次伤害') : G.T('平均击中'), fmtInt(avg), 'hl') +
        num(sk.kind === 'spin' || sk.kind === 'flicker' ? G.T('每秒斩击') : G.T('每秒施放'), rate.toFixed(2)) +
        num(G.T('估算秒伤'), fmtInt(avg * rate * G.durDpsK(ctx) + G.bleedDps(ctx, G.bleedHps(ctx, rate)))) + // 绵延：黑洞 / 黑旋风多跳几下、雷桩 / 环刃多一个；流血叠稳之后的那一份
        num((blood ? G.T('生命消耗') : G.T('魔力消耗')) + (sk.kind === 'spin' || sk.kind === 'flicker' ? G.T(' / 每下') : ''), ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无')) +
        num(G.T('冷却'), ctx.cd > 0 ? uS(fmt1(ctx.cd)) : G.T('无')) +
        num(G.T('暴击率'), fmt1(ctx.crit) + '%');
      // 冷却技能：秒伤按冷却折算（单独循环施放打不过主力技能），价值在于穿插
      if (ctx.cd > 0) note = G.T('<div class="sk-anote cd"><i></i>冷却技能：秒伤按冷却折算</div>');
      // 混沌流的两招：写清每次伤害是怎么算出来的
      if (sk.kind === 'hole') {
        const dur = sk.dur * (1 + Math.max(0, G.player.S.holeDur || 0) / 100);
        note += G.TF('<div class="sk-anote"><i></i>持续 {d} 秒 · 每 {t} 秒一跳（每次伤害按 {n} 跳计）· 半径 {r}</div>', { d: fmt1(dur), t: sk.tick, n: sk.useMult, r: fmt1(sk.radius * Math.sqrt(ctx.area)) });
      } else if (sk.kind === 'vortex') {
        const L = sk.latch, nv = sk.count + Math.max(0, ctx.proj - 1);
        note =
          G.TF('<div class="sk-anote"><i></i>每次 {n} 团 · 吸附 {t} 秒，拽近 {r} 米内的小怪 · 每团最多吸 {max} 次、撞墙弹 {b} 次、飞 {life} 秒</div>', { n: nv, t: L.t, r: fmt1(L.r), max: L.max, b: sk.bounce, life: sk.life }) +
          G.TF('<div class="sk-anote"><i></i>同一次施放对同一个敌人每 {t} 秒最多一跳；被吸附的一共最多 {cap} 跳、卷到的 {sc} 跳、首领 {bc} 跳（单体平均每次约 {n} 跳）· 贯穿：前几个敌人不吸附、直接穿过 · 连锁：松开后拐向附近下一个敌人</div>', { t: sk.tick, cap: sk.cap, sc: sk.splashCap, bc: sk.bossCap, n: sk.useMult });

      }
      // 第一批新技能（skill-expand）：换一组更能说明它的数字
      const blood2 = blood ? G.T('生命消耗') : G.T('魔力消耗');
      if (sk.kind === 'tether' && !(sk.ramp.max > 0)) {
        // 刻式「游雷」：没有加成
        const per0 = avg / (sk.useMult || 1);
        nums =
          num(G.T('每跳伤害'), fmtInt(per0), 'hl') +
          num(G.T('每秒跳数'), rate.toFixed(2)) +
          num(G.T('估算秒伤'), fmtInt(per0 * rate)) +
          num(blood2 + G.T(' / 每跳'), ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无')) +
          num(G.T('冷却'), G.T('无')) +
          num(G.T('暴击率'), fmt1(ctx.crit) + '%');
        note = G.TF('<div class="sk-anote"><i></i>不叠加成，牵引时照常走动 · 连锁 {n} 次（每跳最远 {j} 米）· 射程 {r} 米</div>', { n: ctx.chain, j: sk.jump || 7, r: sk.range });
      } else if (sk.kind === 'tether') {
        const per0 = avg / (sk.useMult || 1), kMax = 1 + sk.ramp.max / 100;
        nums =
          num(G.T('每跳伤害'), fmtInt(per0) + ' → ' + fmtInt(per0 * kMax), 'hl') +
          num(G.T('每秒跳数'), rate.toFixed(2)) +
          num(G.T('估算秒伤'), fmtInt(per0 * rate) + ' → ' + fmtInt(per0 * kMax * rate)) +
          num(blood2 + G.T(' / 每跳'), ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无')) +
          num(G.T('冷却'), G.T('无')) +
          num(G.T('暴击率'), fmt1(ctx.crit) + '%');
        note = G.TF('<div class="sk-anote"><i></i>站定引满 {s} 秒伤害 +{max}% · 连锁 {n} 次 · 射程 {r} 米</div>', { s: fmt1(sk.ramp.max / sk.ramp.perSec), max: sk.ramp.max, n: ctx.chain, r: sk.range });
      } else if (sk.kind === 'rain' && sk.slam) {
        // 刻式「重凌」：一根大冰凌
        nums =
          num(G.T('整根伤害'), fmtInt(avg), 'hl') +
          num(G.T('落地'), G.TF('{s} 秒后', { s: fmt1(sk.slam.delay + sk.slam.fall) })) +
          num(G.T('半径'), uM(fmt1(sk.radius * Math.sqrt(ctx.area)))) +
          num(G.T('异常累积'), '+' + Math.round(ctx.ailment) + '%') +
          num(G.T('冷却'), uS(fmt1(ctx.cd))) +
          num(blood2, ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无'));
        note = G.T('<div class="sk-anote cd"><i></i>冷却技能：秒伤按冷却折算 · 范围里的每个敌人都吃整根</div>');
      } else if (sk.kind === 'rain') {
        const n = Math.max(1, Math.round((sk.dur * ctx.durK) / sk.tick));
        nums =
          num(G.T('每根伤害'), fmtInt(avg / (sk.useMult || 1)), 'hl') +
          num(G.T('根数 · 持续'), G.TF('{n} 根 · {s} 秒', { n, s: fmt1(sk.dur * ctx.durK) })) +
          num(G.T('单体每次约'), fmtInt(avg * ctx.durK)) +
          num(G.T('异常累积'), '+' + Math.round(ctx.ailment) + '%') +
          num(G.T('冷却'), uS(fmt1(ctx.cd))) +
          num(blood2, ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无'));
        note = G.TF('<div class="sk-anote cd"><i></i>冷却技能：秒伤按冷却折算 · 半径 {r} 米', { r: fmt1(sk.radius * Math.sqrt(ctx.area)) }) + (sk.mech === 'follow' ? G.T('（圈心跟着你）') : '') + G.TF(' · 单体按 {n} 根计</div>', { n: sk.useMult });
      } else if (sk.hitCap) {
        const per = avg / (sk.useMult || 1), nn = sk.count + Math.max(0, ctx.proj - 1);
        nums =
          num(G.T('每枚伤害'), fmtInt(per), 'hl') +
          num(G.T('贴近每次'), fmtInt(avg)) +
          num(G.T('每秒施放'), rate.toFixed(2)) +
          num(G.T('估算秒伤'), fmtInt(G.skillDps(ctx))) +
          num(blood2, ctx.cost > 0 ? fmt1(ctx.cost) : G.T('无')) +
          num(G.T('暴击率'), fmt1(ctx.crit) + '%');
        note = G.TF('<div class="sk-anote"><i></i>每次 {n} 枚 · 同一个敌人最多中 {cap} 枚 · 射程约 {r} 米（贴近的估算按中 {u} 枚算）</div>', { n: nn, cap: sk.hitCap, r: fmt1(sk.speed * sk.life * G.projSpdK(ctx)), u: sk.useMult });
      } else if (sk.kind === 'line') {
        const k = Math.sqrt(ctx.area);
        note += G.TF('<div class="sk-anote"><i></i>长 {l} 米 · 宽 {w} 米 · ', { l: fmt1(sk.len * k), w: fmt1(sk.width * k) }) +
          (sk.mech === 'lance' ? G.T('扎中第一个敌人就停') : sk.mech === 'fork' ? G.TF('前 {n} 个敌人脚下各刺出两道 {l} 米的岔脊（伤害 {pct}%）', { n: sk.fork.max, l: fmt1(sk.fork.len * k), pct: Math.round(sk.fork.k * 100) }) : G.T('同一次施放每个敌人只中一下')) + '</div>';
      } else if (sk.kind === 'burst' && sk.focus) {
        note += G.TF('<div class="sk-anote"><i></i>只打身边 {r} 米内最近的 1 个 · 连着第 {n} 下过载 ×{k}（平均击中已按这个折算）</div>', { r: fmt1(sk.radius * Math.sqrt(ctx.area)), n: sk.focus.n, k: sk.focus.k });
      } else if (sk.kind === 'round' && sk.pellet) {
        // 反冲弹（recoil-shotgun）：霰弹，形状不跟手里的枪走
        const S0 = sk.pellet, ex = Math.max(0, ctx.proj - 1);
        note += G.TF('<div class="sk-anote"><i></i>{n} 粒，每粒 {pct}% · 锥面 {c}° · 射程 {r} 米（{near} 米外越远越弱）· 同一个敌人最多中 {cap} 粒', { n: S0.n + 2 * ex, pct: Math.round(S0.k * 100), c: Math.round(Math.min(S0.coneMax || 70, S0.cone + 8 * ex)), r: fmt1(S0.range), near: fmt1(S0.near), cap: S0.cap || S0.n }) +
          (G.roundGun() ? G.TF(' · 伤害按右键连射 {s} 秒算', { s: sk.basicSec }) : '') + '</div>';
      } else if (sk.kind === 'round') {
        // 特殊弹（class-d2b1）：弹的形状跟手里的枪走
        const sh = G.roundShape(), gun = G.roundGun();
        note += '<div class="sk-anote"><i></i>' + G.TF('{gun}：', { gun: gun ? G.wTypeLabel(gun) : G.T('没拿枪') }) + (sh.n > 1 ? G.TF('{n} 枚，每枚 {pct}%', { n: sh.n, pct: Math.round(sh.k * 100) }) : G.TF('一发 {pct}%', { pct: Math.round(sh.k * 100) })) +
          (sh.move ? G.T('，可以边走边打') : '') + (sh.rangeK ? G.TF('，射程 ×{k}', { k: sh.rangeK }) : '') + (gun ? G.TF(' · 伤害按右键连射 {s} 秒算', { s: sk.basicSec }) : '') + '</div>';
      } else if (sk.kind === 'snare') {
        // class-d2b2：绊雷
        const M = sk.mine;
        note += G.TF('<div class="sk-anote"><i></i>最多 {n} 枚 · 每枚 {s} 秒 · 敌人走进 {r} 米触发', { n: M.max + (ctx.durCap || 0), s: fmt1(M.dur * ctx.durK), r: M.trig }) + (sk.mech === 'tether' ? G.TF(' · 钉住 {s} 秒', { s: sk.root.t }) : G.TF(' · 炸开半径 {r} 米', { r: fmt1(sk.radius * Math.sqrt(ctx.area)) })) + (G.roundGun() ? G.TF(' · 拿枪：一枚按右键连射 {s} 秒算', { s: sk.gunSec }) : '') + '</div>';
      } else if (sk.kind === 'brace') {
        // 烬甲（brace-buff）
        const Gd = sk.guard;
        note += G.TF('<div class="sk-anote"><i></i>持续 {s} 秒 · 受到的伤害 −{dr}%', { s: fmt1(Gd.dur * ctx.durK), dr: Gd.dr }) + (sk.mech === 'mend' ? G.TF(' · 打中回 {v}% 生命', { v: Gd.heal }) : sk.mech === 'burst' ? G.TF(' · 结束时炸开（半径 {r} 米）', { r: fmt1(sk.burst.r * Math.sqrt(ctx.area)) }) : '') + '</div>';
      } else if (sk.kind === 'scorch') {
        // scorch-wave：熔岩浪 + 命中爆炸
        const Wv = sk.wave, B = sk.blast, ak = Math.sqrt(ctx.area);
        note += '<div class="sk-anote"><i></i>' + (Wv.n > 1 ? G.TF('{n} 道浪', { n: Wv.n }) : G.T('一道浪')) + G.TF(' · 长 {l} 米 · 宽 {w} 米 · 爆炸半径 {r} 米', { l: fmt1(Wv.len), w: fmt1(Wv.half * 2 * ak), r: fmt1(B.r * ak) }) + (sk.erupt ? G.TF(' · 喷发半径 {r} 米', { r: fmt1(sk.erupt.r * ak) }) : '') + (sk.strip ? G.TF(' · 火沟 {s} 秒', { s: fmt1(sk.strip.dur * ctx.durK) }) : '') + G.T(' · 一半伤害是火焰</div>');
      } else if (sk.kind === 'heart') {
        note += G.TF('<div class="sk-anote"><i></i>持续 {s} 秒', { s: fmt1(sk.hbuff.dur * ctx.durK) }) + (sk.ward ? G.TF(' · 护火每层 −{dr}%（最多 {n} 层）', { dr: sk.ward.dr, n: sk.ward.max }) : G.TF(' · 物理转火 {v}% · 余烬半径 {r} 米', { v: sk.hbuff.conv, r: sk.burst.r })) + '</div>';
      } else if (sk.kind === 'leap') {
        note += G.TF('<div class="sk-anote"><i></i>往后跳 {d} 米 · ', { d: sk.leap.d }) + (sk.arrows.n > 1 ? G.TF('{n} 支箭', { n: sk.arrows.n }) : G.T('一支箭')) + G.TF(' · 起跳 {s} 秒无敌</div>', { s: sk.leap.iframe });
      } else if (sk.kind === 'burst') {
        note += '<div class="sk-anote"><i></i>' + (sk.dash ? G.TF('先朝准星冲出至多 {d} 米 · ', { d: sk.dash.max }) : '') + G.TF('以自身为中心，半径 {r} 米，最多打最近的 {n} 个，不穿墙</div>', { r: fmt1(sk.radius * Math.sqrt(ctx.area)), n: sk.maxHit });
      }
      // 流血（放血自带 / 开刃）：每层多少、叠稳几层、流血那一份秒伤
      const bl = G.bleedInfo(ctx, G.bleedHps(ctx, rate));
      if (bl) note += G.TF('<div class="sk-anote"><i></i>流血：每层 {per}（{s} 秒）· 打单体叠到 {n} 层（上限 {cap}）· 流血秒伤约 {dps}</div>', { per: fmtInt(bl.per), s: G.BLEED.dur, n: fmt1(bl.n), cap: Math.max(G.BLEED.cap, sk.bleedCap || 0), dps: fmtInt(bl.dps) });

      // 攻击技能：伤害取自手里的武器
      if (ctx.attack) note = attackNote(ctx) + note;
    }
    const lockLine = blk ? '<div class="sk-lock"><i></i>' + blk.text + '</div>' : '';
    const vn = sk.vname ? '<i class="sk-vn">' + sk.vname + '</i>' : '';
    const P = {
      cls: 'skill-card' + (blk ? ' cls-off' : ''),
      c: sk.color,
      lock: lockLine,
      icon: '<div class="sk-icon" data-drag="skill:' + id + '" data-tip="skdrag:' + id + '">' + IC.skill(id) + '</div>',
      title: '<div class="sk-name">' + sk.name + vn + '</div>' +
        '<div class="sk-tags">' + cardTags(sk).map((t) => '<span>' + G.TAG_NAME[t] + '</span>').join('') + '</div>',
      binds,
      name: sk.name + vn,
      kind: cardTags(sk).map((t) => G.TAG_NAME[t]).join(' · '),
      up: '', // 技能宝石没有等级（gem-nolvl）：卡上不再有「升至 Lv」入口
      body:
        '<div class="sk-desc"><span class="sk-dt">' + sk.desc + clsNote(sk) + '</span>' + altBox(sk.alt) + '</div>' + variantRow(id) +
        (sk.combo ? '<div class="sk-combo">' + sk.combo.map((c, i) => '<span' + (c.w >= 2 ? ' class="fin"' : '') + '>' + (c.w >= 2 ? G.T('终结 ') : G.TF('第 {n} 段 ', { n: i + 1 })) + '×' + c.mult + '</span>').join('<i></i>') + '</div>' : '') +
        '<div class="sk-nums' + (mi ? ' ally' : '') + '">' + nums + '</div>' + note,
      socks: G.T('<div class="sk-socks"><span class="sk-socks-label">辅助</span>') + sockets + '</div>',
      forget: forgetRow(id),
    };
    return parts ? P : cardFull(P, id);
  }
  // 遗忘（skillpt-live）：学会了的、这个职业能用的技能卡底下一行。点一下选中（按钮变成「再点一次遗忘」），几秒内再点才真的遗忘；
  // 不能遗忘时按钮变灰，旁边写原因（战斗中 / 只剩这一个 / 火星不够）
  function forgetRow(id) {
    if (!G.forgetBlock || !G.SKILLS[id] || G.SKILLS[id].weaponOnly) return '';
    const why = G.forgetBlock(id);
    if (why === 'none' || why === 'off') return '';
    const cost = G.forgetCost(), armed = !why && ui.forgetArm === id;
    const note = why === 'combat' ? G.T('战斗中不能遗忘') : why === 'last' ? G.T('只剩这一个技能') : why === 'cost' ? G.TF('火星不够，还差 {n}', { n: cost - (G.save.spark || 0) }) : G.T('镶着的辅助宝石退回，刻式留着');
    return (
      '<div class="sk-fgt' + (why ? ' off' : '') + '"><button type="button" tabindex="-1" class="btn sm' + (armed ? ' armed' : '') + '" data-act="forget" data-skill="' + id + '"' + (why ? ' disabled' : '') + '>' +
      (armed ? G.T('再点一次遗忘') : G.TF('遗忘 · 退回 1 点 · {n} 火星', { n: cost })) + '</button><span' + (why ? ' class="bad"' : '') + '>' + note + '</span></div>'
    );
  }
  // 桌面上的大卡片（技能页中间那一栏，一次一张）。正在给它选辅助时，说明以下那一段换成辅助宝石列表
  function cardFull(P, id) {
    return (
      '<div class="' + P.cls + '" style="--c:' + P.c + '">' + P.lock +
      '<div class="sk-top">' + P.icon + '<div class="sk-title">' + P.title + '</div>' + (P.binds ? '<div class="sk-binds">' + P.binds + '</div>' : '') + '</div>' +
      (ui.picker && ui.picker.skill === id ? pickerHtml() : P.body + (P.socks || '') + (P.forget || '')) +
      '</div>'
    );
  }

  // ============================================================
  // 技能页（UI-R B2，docs/ui.md「技能页」）
  //   桌面：技能栏在上；下面三栏 技能列表 | 选中的那张大卡片（一次一张，跟着列表的选中项）| 辅助宝石（拖到槽里）
  //   窄屏 / 触屏：技能栏、子页签 技能 | 辅助 | 学习、44 px 一行的列表（唯一滚动区）；点一行出卡片（.sheet，状态在 ui.card：{ sk } / { sup }）
  //   选辅助：卡片中间那段换成辅助宝石列表（#picker），不另开浮层
  // ============================================================
  const SK_W = 'wskill'; // 列表里武器技那一行的键（武器技跟着手里的武器换）
  const SLOT_TOUCH = [G.T('大按钮'), G.T('普攻键'), G.T('技能 1'), G.T('技能 2'), G.T('武器技')];
  const slotName = (i) => (touchOn() ? SLOT_TOUCH[i] : i === 4 ? 'R' : KEY_LABEL[i]);
  // 这个职业学会的 / 别的职业的（还学着）/ 没学会、这个职业能用的。武器技不算，它跟着武器走
  function skGroups() {
    const S = G.save;
    const C = G.clsDef ? G.clsDef() : null;
    const canUse = (id) => !C || G.classCanUse(S.cls, id);
    const all = Object.keys(G.SKILLS).filter((id) => !isWSkill(id));
    return {
      C,
      known: all.filter((id) => S.skills[id] && canUse(id)),
      off: all.filter((id) => S.skills[id] && !canUse(id)),
      unknown: all.filter((id) => !S.skills[id] && canUse(id)),
    };
  }
  // 列表里能选的一行：武器普攻、武器技一直都在；技能要学会了
  const skValid = (k) => k === BASIC_KEY() || k === SK_W || !!(G.SKILLS[k] && G.save.skills[k] && !isWSkill(k));
  const skDefault = () => (G.save.bar[0] && skValid(G.save.bar[0]) ? G.save.bar[0] : BASIC_KEY()); // 桌面默认选中技能栏第一格
  // G.ui.open('skills', x)：x 是子页签（skills / sup / learn），或者一行的键（技能 id / 武器普攻卡 / 'wskill'：桌面选中它，窄屏开它的卡片）
  function skOpen(x) {
    ui.picker = null;
    if (x === 'skills' || x === 'sup' || x === 'learn') {
      ui.skSub = x;
      closeCard();
    } else if (skValid(x)) {
      ui.skSub = 'skills';
      closeCard();
      if (compactUi()) ui.card = { sk: x };
      else ui.skSel = x;
    }
  }
  const skParts = (k) => (k === BASIC_KEY() ? basicCard(true) : k === SK_W ? wskillSection(true) : skillCard(k, true));

  // 列表的一行（44 px）：图标、名字和等级、类型、3 个辅助槽小点、在哪个键上。桌面上拖图标进技能栏
  function skRow(k, on) {
    const S = G.save;
    let c, icon, name, sub, key = '', socks = null, off = false, drag = '';
    if (k === BASIC_KEY()) {
      const id = G.weaponBasic ? G.weaponBasic() : null;
      c = id ? G.SKILLS[id].color : '#a08868';
      icon = id ? IC.skill(id) : IC.basicBlank ? IC.basicBlank() : '';
      name = G.T('武器普攻');
      sub = id ? G.TF('{name} · 随武器', { name: G.SKILLS[id].name }) : G.T('空手');
      key = slotName(1);
      socks = S.sockets[k] || [];
    } else if (k === SK_W) {
      const id = curWSkill();
      c = id ? G.SKILLS[id].color : '#8c7f6d';
      icon = id ? IC.skill(id) : '';
      name = id ? G.SKILLS[id].name : G.T('武器技');
      sub = isUSkill(id) ? G.T('烬铸技 · 随武器') : G.T('武器技 · 随武器');
      key = slotName(4);
      off = !id;
    } else {
      const sk = G.SKILLS[k];
      c = sk.color;
      icon = IC.skill(k);
      name = sk.name;
      sub = cardTags(sk).slice(0, 3).map((t) => G.TAG_NAME[t]).join(' · ');
      const slot = S.bar.indexOf(k);
      key = slot >= 0 ? slotName(slot) : S.rmbKeep === k ? G.T('收起') : '';
      socks = S.sockets[k] || [];
      off = !!(G.castBlock && G.castBlock(k));
      drag = ' data-drag="skill:' + k + '"';
    }
    const dots = '<span class="skr-dots">' + (socks ? [0, 1, 2].map((i) => '<i' + (socks[i] ? ' class="on"' : '') + '></i>').join('') : '') + '</span>';
    return (
      '<button type="button" tabindex="-1" class="sk-row' + (on ? ' on' : '') + (off ? ' cls-off' : '') + '" data-act="sk-sel" data-skill="' + k + '" style="--c:' + c + '">' +
      '<span class="skr-ic"' + drag + '>' + icon + '</span><span class="skr-t"><b>' + name + '</b><span>' + sub + '</span></span>' + dots +
      '<span class="skr-k' + (key ? '' : ' none') + '">' + key + '</span></button>'
    );
  }
  function skListHtml(k, g) {
    let h = skRow(BASIC_KEY(), k === BASIC_KEY()) + skRow(SK_W, k === SK_W) + g.known.map((id) => skRow(id, id === k)).join('');
    if (g.off.length) h += G.TF('<div class="sm-title cls-group">其他职业<span>{cls}用不了</span></div>', { cls: g.C.name }) + g.off.map((id) => skRow(id, id === k)).join('');
    return h;
  }
  // 还没学的技能（skillpt-live）：这个职业能学、还没学会的每一个，各带「学会 · 1 点」（第一下选中，再点一次才学会）。
  // 手里的武器用不了的写「需要 X」，照样能学；没有技能点时按钮变灰，写下一点在几级
  function learnHtml(g) {
    const pt = G.skillPoints();
    const left = G.learnable();
    if (!left.length) return '<div class="skill-more done"><div class="sm-title">' + G.T('还没学的技能') + '</div><div class="sm-note">' + G.T('能学的都学会了') + '</div></div>';
    const can = pt.free > 0;
    const item = (id) => {
      const c = G.SKILLS[id];
      const armed = can && ui.learnArm === id;
      const blk = G.castBlock ? G.castBlock(id) : null;
      const need = blk && blk.why === 'weapon' ? '<small class="sm-need">' + blk.text + '</small>' : '';
      return (
        '<button type="button" tabindex="-1" class="sm-learn' + (armed ? ' armed' : '') + '" style="--c:' + c.color + '" data-act="learn" data-skill="' + id + '" data-tip="learn:' + id + '"' + (can ? '' : ' aria-disabled="true"') + '>' +
        IC.skill(id) + '<b class="sml-t">' + c.name + need + '</b><em>' + (armed ? G.T('再点一次学会') : G.T('学会 · 1 点')) + '</em></button>'
      );
    };
    return (
      '<div class="skill-more' + (can ? ' can-learn' : ' no-pt') + '"><div class="sm-title">' + G.T('还没学的技能') +
      (can ? '' : '<span>' + (pt.next ? G.TF('下一点：{lv} 级', { lv: pt.next }) : G.T('没有技能点了')) + '</span>') + '</div>' +
      '<div class="sm-list">' + left.map(item).join('') + '</div></div>'
    );
  }
  // 技能页顶上一行：技能点 N · 已学 a / b · 下一点 L 级，下面是刚才学会 / 遗忘的结果
  function ptBarHtml() {
    const pt = G.skillPoints(), pool = G.skillPool();
    const known = pool.filter((id) => G.save.skills[id]).length;
    const top =
      G.TF('<b>技能点 {n}</b>', { n: pt.free }) + '<span>' + G.TF('已学 {a} / {b}', { a: known, b: pool.length }) + '</span>' +
      (pt.next ? '<span>' + G.TF('下一点 {lv} 级', { lv: pt.next }) + '</span>' : '');
    return (
      '<div class="skpt-bar' + (pt.free > 0 && known < pool.length ? ' has' : '') + '"><div class="bk-txt"><div class="bk-top">' + top + '</div>' +
      (ui.learnMsg ? '<div class="bk-msg">' + ui.learnMsg + '</div>' : '') + '</div></div>'
    );
  }
  // 技能栏：四个格子（技能图标可以拖进来）+ 第五格武器技。点一格看它的卡片
  function barStripHtml() {
    const S = G.save;
    let bar = '';
    const bidB = G.weaponBasic ? G.weaponBasic() : null;
    for (let i = 0; i < 4; i++) {
      if (i === 1 && bidB) {
        // 右键固定是武器普攻：不能拖进拖出
        const bk = G.SKILLS[bidB];
        bar +=
          '<div class="barslot basic" data-act="sk-sel" data-skill="' + BASIC_KEY() + '" data-tip="txt:' + G.T('右键固定是武器普攻') + (S.rmbKeep && G.SKILLS[S.rmbKeep] ? G.TF('；收起的「{name}」在下面列表里，点按键标签绑上', { name: G.SKILLS[S.rmbKeep].name }) : '') + '" style="--c:' + bk.color + '">' +
          '<div class="bs-icon">' + IC.skill(bidB) + '</div><div class="bs-txt"><span>' + (touchOn() ? G.T('普攻键', 'bar') : G.T('右键 · <i class="bs-long">武器</i>普攻')) + '</span><b>' + bk.name + '</b></div></div>';
        continue;
      }
      const id = S.bar[i];
      const off = id && G.castBlock && G.castBlock(id);
      bar +=
        '<div class="barslot' + (id ? '' : ' empty') + (off ? ' cls-off' : '') + '" data-slot="' + i + '"' + (id ? ' data-act="sk-sel" data-skill="' + id + '" data-drag="skill:' + id + '" data-tip="skdrag:' + id + '" style="--c:' + G.SKILLS[id].color + '"' : '') + '>' +
        '<div class="bs-icon">' + (id ? IC.skill(id) : '') + '</div><div class="bs-txt"><span>' + slotName(i) + '</span><b>' + (id ? G.SKILLS[id].name : G.T('空')) + '</b></div></div>';
    }
    // 第五格：武器技，跟着武器走，不能拖放
    const wid = curWSkill();
    bar +=
      '<div class="wbarslot' + (wid ? '' : ' empty') + (isUSkill(wid) ? ' uskill' : '') + '" data-act="sk-sel" data-skill="' + SK_W + '"' + (wid ? ' data-tip="wsk:' + wid + '" style="--c:' + G.SKILLS[wid].color + '"' : ' data-tip="txt:' + (S.equip.weapon ? G.T('这把武器没有武器技') : G.T('装备武器后 R 是它的武器技')) + '"') + '>' +
      '<div class="bs-icon">' + (wid ? IC.skill(wid) : '') + '</div><div class="bs-txt"><span>' + (touchOn() ? slotName(4) : 'R · ' + (isUSkill(wid) ? G.T('烬铸技') : G.T('武器技'))) + '</span><b>' + (wid ? G.SKILLS[wid].name : S.equip.weapon ? G.T('无') : G.T('无武器')) + '</b></div></div>';
    // 弹药匠（炉匠 24 级被动）：武器技右边多一格装填槽，只能放装填（就是 save.imbue：装着的那一种）
    if (G.cpHas && G.cpHas('armory')) {
      const im = S.imbue && G.SKILLS[S.imbue] && S.skills[S.imbue] ? S.imbue : null;
      bar +=
        '<div class="wbarslot imbslot' + (im ? '' : ' empty') + '"' + (im ? ' data-act="sk-sel" data-skill="' + im + '" data-drag="skill:' + im + '" data-tip="skdrag:' + im + '" style="--c:' + G.SKILLS[im].color + '"' : ' data-tip="txt:' + G.T('装填槽：把装填拖到这里就装上') + '"') + '>' +
        '<div class="bs-icon">' + (im ? IC.skill(im) : '') + '</div><div class="bs-txt"><span>' + G.T('装填槽') + '</span><b>' + (im ? G.SKILLS[im].name : G.T('空')) + '</b></div></div>';
    }
    return '<div class="barstrip">' + bar + '</div>';
  }
  const armoryImb = (id) => !!(G.cpHas && G.cpHas('armory') && id && G.SKILLS[id] && G.SKILLS[id].kind === 'imbue');
  // 桌面右栏的辅助宝石卡（拖到槽里）
  function supCards() {
    const S = G.save;
    let sups = '';
    for (const id of Object.keys(G.SUPPORTS)) {
      if (!S.supports.includes(id)) continue;
      const sp = G.SUPPORTS[id];
      const loc = supLocation(id);
      sups +=
        '<div class="sup' + (loc ? ' used' : '') + '" data-drag="sup:' + id + '" style="--c:' + IC.supColor(id) + '"><div class="sup-top">' + IC.sup(id) + '<b>' + sp.name + '</b>' +
        '<span class="sup-req">' + scopeText(sp) + '</span></div>' +
        '<div class="sup-desc">' + sp.desc + altBox(sp.alt) + '</div>' +
        G.TF('<div class="sup-foot"><span>消耗 ×{k}</span>', { k: sp.cost }) +
        (loc ? G.TF('<span class="sup-loc">镶于 {name}</span>', { name: skName(loc.skill) }) : G.T('<span class="sup-free">未使用</span>')) +
        '</div></div>';
    }
    return sups || G.T('<div class="sup-none">还没有辅助宝石。<br>精英和首领会掉落。</div>');
  }
  // 窄屏「辅助」子页签：一行一颗（44 px），点开看卡片
  function supRows() {
    const S = G.save;
    let h = '';
    for (const id of Object.keys(G.SUPPORTS)) {
      if (!S.supports.includes(id)) continue;
      const sp = G.SUPPORTS[id];
      const loc = supLocation(id);
      const on = ui.card && ui.card.sup === id;
      h +=
        '<button type="button" tabindex="-1" class="sup-row' + (loc ? ' used' : '') + (on ? ' on' : '') + '" data-act="sup-sel" data-sup="' + id + '" style="--c:' + IC.supColor(id) + '">' +
        '<span class="skr-ic">' + IC.sup(id) + '</span><span class="skr-t"><b>' + sp.name + '</b><span>' + scopeText(sp) + '</span></span>' +
        '<span class="spr-loc">' + (loc ? G.TF('镶于 {name}', { name: skName(loc.skill) }) : G.T('未使用')) + '</span></button>';
    }
    return h || G.T('<div class="sup-none">还没有辅助宝石。<br>精英和首领会掉落。</div>');
  }
  // 选辅助宝石：给 ui.picker 那个槽列出能镶的（能镶的在前，已镶在别处的写明会移过来）
  function pickerHtml() {
    const pk = ui.picker;
    const S = G.save;
    const rows = [];
    for (const id of Object.keys(G.SUPPORTS)) {
      if (!S.supports.includes(id)) continue;
      const sp = G.SUPPORTS[id];
      const loc = supLocation(id);
      const fits = G.supportFits(pk.skill, id);
      let rank;
      let html;
      if (!fits) {
        rank = 3;
        html =
          '<div class="pk-row off"><div class="pk-top">' + IC.sup(id) + '<b>' + sp.name + '</b><span class="pk-note bad">' + unfitText(pk.skill, sp) + '</span></div>' +
          '<div class="pk-desc">' + sp.desc + '</div></div>';
      } else if (loc && loc.skill === pk.skill) {
        rank = 2;
        html =
          '<div class="pk-row off"><div class="pk-top">' + IC.sup(id) + '<b>' + sp.name + G.T('</b><span class="pk-note">已镶在这个技能上</span></div>') +
          '<div class="pk-desc">' + sp.desc + '</div></div>';
      } else {
        rank = loc ? 1 : 0;
        html =
          '<button type="button" tabindex="-1" class="pk-row" data-act="pick" data-sup="' + id + '"><div class="pk-top">' + IC.sup(id) + '<b>' + sp.name + '</b>' +
          (loc ? G.TF('<span class="pk-note warn">正用于 {name} · 选择后移过来</span>', { name: skName(loc.skill) }) : G.TF('<span class="pk-note">消耗 ×{k}</span>', { k: sp.cost })) +
          '</div><div class="pk-desc">' + sp.desc + '</div></button>';
      }
      rows.push({ rank, html });
    }
    rows.sort((a, b) => a.rank - b.rank);
    return (
      G.TF('<div id="picker" class="on"><div class="pk-title"><span>为「{name}」选择辅助宝石</span>', { name: skName(pk.skill) }) +
      G.T('<button type="button" tabindex="-1" class="btn sm pk-back" data-act="pick-back">返回</button></div>') +
      (rows.length ? '<div class="pk-list">' + rows.map((r) => r.html).join('') + '</div>' : G.T('<div class="pk-empty">还没有辅助宝石。精英怪和首领会掉落。</div>')) +
      '</div>'
    );
  }
  // 窄屏的技能卡：头部（图标、名字、类型）/ 中间唯一滚动（辅助槽在最上面，选辅助时换成列表）/ 操作条（放到哪个技能键）
  function skSheet(k) {
    const S = G.save;
    ui.foldAlt = true; // 卡片里的「详情」做成折叠（altBox）
    const P = skParts(k);
    const pick = ui.picker && ui.picker.skill === k;
    const head = P.icon + '<div class="sh-ttl"><div class="sh-name">' + P.name + '</div><div class="sh-kind">' + P.kind + '</div></div>';
    let body;
    if (pick) body = pickerHtml();
    else {
      const keep = S.rmbKeep === k ? G.TF('<div class="sk-anote"><i></i><span>没绑按键：放到{a} / {b} / {c}就能用</span></div>', { a: slotName(0), b: slotName(2), c: slotName(3) }) : '';
      body = P.lock + (P.up ? '<div class="sk-up">' + P.up + '</div>' : '') + keep + P.socks + P.body + (P.forget || '');
    }
    ui.foldAlt = false;
    let acts = '';
    if (armoryImb(k)) {
      acts = '<button type="button" tabindex="-1" class="btn sk-bind' + (S.imbue === k ? ' on' : '') + '" data-act="imbslot" data-skill="' + k + '">' + (S.imbue === k ? G.T('卸下') : G.T('装填槽')) + '</button>';
      acts = G.T('<span class="sh-al">放到</span>') + acts;
    } else if (G.SKILLS[k] && k !== SK_W) {
      for (const i of [0, 2, 3]) {
        acts += '<button type="button" tabindex="-1" class="btn sk-bind' + (S.bar[i] === k ? ' on' : '') + '" data-act="bind" data-skill="' + k + '" data-slot="' + i + '">' + slotName(i) + '</button>';
      }
      acts = G.T('<span class="sh-al">放到</span>') + acts;
    }
    const msg = ui.learnMsg ? '<div class="sh-msg bk-msg">' + ui.learnMsg + '</div>' : '';
    return sheetHtml({ head, body: '<div class="skc-in ' + P.cls + '">' + body + '</div>', acts, msg, cls: 'skc', rc: P.c });
  }
  // 窄屏的辅助宝石卡：说明、镶在哪；「镶到」列出用得上它、还有空槽的技能；镶着时操作条是「取下」
  function supSheet(id) {
    const S = G.save;
    const sp = G.SUPPORTS[id];
    const loc = supLocation(id);
    ui.foldAlt = true;
    const desc = '<div class="sup-desc">' + sp.desc + altBox(sp.alt) + '</div>';
    ui.foldAlt = false;
    const g = skGroups();
    let rows = '';
    for (const t of [BASIC_KEY()].concat(g.known)) {
      if (!G.supportFits(t, id)) continue;
      const socks = S.sockets[t] || [];
      let free = 0;
      for (let i = 0; i < 3; i++) if (!socks[i]) free++;
      const ic = t === BASIC_KEY() ? (G.weaponBasic && G.weaponBasic() ? IC.skill(G.weaponBasic()) : '') : IC.skill(t);
      if (loc && loc.skill === t) rows += '<div class="pk-row off"><div class="pk-top">' + ic + '<b>' + skName(t) + G.T('</b><span class="pk-note">镶在这里</span></div></div>');
      else if (!free) rows += '<div class="pk-row off"><div class="pk-top">' + ic + '<b>' + skName(t) + G.T('</b><span class="pk-note">三个槽都满了</span></div></div>');
      else rows += '<button type="button" tabindex="-1" class="pk-row" data-act="sup-put" data-sup="' + id + '" data-skill="' + t + '"><div class="pk-top">' + ic + '<b>' + skName(t) + '</b>' + G.TF('<span class="pk-note">空槽 {n}', { n: free }) + (loc ? G.TF(' · 从「{name}」移过来', { name: skName(loc.skill) }) : '') + '</span></div></button>';
    }
    const body =
      desc + '<div class="spc-at">' + (loc ? G.TF('镶在「{name}」上', { name: skName(loc.skill) }) : G.T('还没镶')) + G.TF(' · 消耗 ×{k}', { k: sp.cost }) + '</div>' +
      G.T('<div class="pk-title"><span>镶到</span></div>') + (rows ? '<div class="pk-list">' + rows + '</div>' : G.T('<div class="pk-empty">学会的技能都用不上它</div>'));
    const head = ibox(IC.sup(id), 'gemb') + '<div class="sh-ttl"><div class="sh-name">' + sp.name + '</div><div class="sh-kind">' + scopeText(sp) + '</div></div>';
    const acts = loc ? '<button type="button" tabindex="-1" class="btn" data-act="sup-take" data-sup="' + id + G.T('">取下</button>') : '';
    return sheetHtml({ head, body: '<div class="skc-in">' + body + '</div>', acts, cls: 'skc supc', rc: IC.supColor(id) });
  }

  function renderSkills() {
    const S = G.save;
    const compact = compactUi();
    const portrait = portraitUi();
    const g = skGroups();
    // 卡片 / 选中项跟着排法换：窄屏用卡片（ui.card.sk），桌面用 ui.skSel
    if (ui.card && !ui.card.sk && !ui.card.sup) ui.card = null;
    if (ui.card && ui.card.sk && !skValid(ui.card.sk)) ui.card = null;
    if (ui.card && ui.card.sup && !S.supports.includes(ui.card.sup)) ui.card = null;
    if (!compact) {
      if (ui.card && ui.card.sk) ui.skSel = ui.card.sk;
      if (ui.card) ui.card = null;
      if (!ui.skSel || !skValid(ui.skSel)) ui.skSel = skDefault();
    }
    const shown = compact ? ui.card && ui.card.sk : ui.skSel;
    if (ui.picker && ui.picker.skill !== shown) ui.picker = null;
    const coach = coachBanner('skills');
    const keep = compact && !portrait; // 横屏底部那一行一直占着（列表不贴到 iPhone 的圆角上，内容换了页面不跳）
    const note = () =>
      ui.learnMsg && compact && !ui.card && ui.skSub !== 'learn'
        ? pageNote('skills', '<span class="bk-msg">' + ui.learnMsg + '</span>', 'res', keep)
        : coach ? pageNote('skills', coach, 'coach', keep) : pageNote('skills', '', '', keep);
    let html;
    if (compact) {
      const sub = ui.skSub === 'sup' || ui.skSub === 'learn' ? ui.skSub : 'skills';
      const pt = G.skillPoints(), canL = pt.free > 0 && G.learnable().length > 0;
      const st = (id, label, cls) => '<button type="button" tabindex="-1" class="subtab' + (sub === id ? ' on' : '') + (cls ? ' ' + cls : '') + '" data-act="sub" data-sub="' + id + '">' + label + '</button>';
      const subNote = sub === 'sup' ? G.TF('辅助宝石 {n} / {max}', { n: S.supports.length, max: Object.keys(G.SUPPORTS).length }) :
 sub === 'learn' ? G.TF('技能点 {n}', { n: pt.free }) : '';
      const subs =
        '<div class="subtabs">' + st('skills', G.T('技能')) + st('sup', G.T('辅助')) + st('learn', G.T('学习') + (canL ? '<b class="sk-ptn">' + pt.free + '</b>' : ''), canL ? '' : 'dim') +
        (subNote ? '<span class="sub-note">' + subNote + '</span>' : '') + (portrait ? helpBtn('in-page') : '') + '</div>';
      const list =
        sub === 'sup'
          ? '<div class="sk-list sup-rows scroll" data-list data-scroll="sups">' + supRows() + '</div>'
          : sub === 'learn'
            ? '<div class="sk-list learn scroll" data-list data-scroll="learn">' + ptBarHtml() + learnHtml(g) + '</div>'
            : '<div class="sk-list scroll" data-list data-scroll="skills">' + skListHtml(shown, g) + '</div>';
      html = '<div class="skp cpt' + (portrait ? ' por' : '') + '">' + barStripHtml() + subs + list + note() + '</div>';
      const sheet = ui.card ? (ui.card.sk ? skSheet(ui.card.sk) : supSheet(ui.card.sup)) : '';
      el.body.innerHTML = html + sheet + popHtml();
      return;
    }
    const card = shown === SK_W ? wskillSection() : shown === BASIC_KEY() ? basicCard() : skillCard(shown);
    html =
      '<div class="skills skp wide">' +
      G.T('<div class="skb-top"><div class="sec-title">技能栏<span class="sec-note">拖进格子，或点卡上的按键标签</span></div>') + barStripHtml() + '</div>' +
      '<div class="sk-cols"><div class="col sk-l">' + ptBarHtml() + G.T('<div class="sec-title">技能<span class="sec-note">点一个看详情，拖图标进技能栏</span></div>') +
      '<div class="sk-list scroll" data-list data-scroll="skills">' + skListHtml(shown, g) + learnHtml(g) + '</div></div>' +
      G.T('<div class="col sk-m"><div class="sec-title">详情<span class="sec-note">') + (shown === SK_W ? G.T('<kbd>R</kbd> 随武器更换') : G.T('点辅助槽，或把宝石拖进来')) + '</span></div>' +
      '<div class="sk-detail scroll" data-list data-scroll="skcard">' + card + '</div></div>' +
      G.T('<div class="col sk-r"><div class="sec-title">辅助宝石<span class="sec-note">') + S.supports.length + ' / ' + Object.keys(G.SUPPORTS).length + '</span></div>' +
      '<div class="sup-list scroll" data-list data-scroll="sups">' + supCards() + '</div></div></div>' +
      note() + '</div>';
    el.body.innerHTML = html + popHtml();
  }
  // 收起选辅助的列表（卡片中间换回原来的内容）。返回原来是不是开着的，调用方决定要不要重画
  function closePicker() {
    if (!ui.picker) return false;
    ui.picker = null;
    return true;
  }


  // ============================================================
  // 天赋页（SVG）
  // ============================================================
  const NODE_R = { small: 12, notable: 17, keystone: 18, start: 16 };
  const n1 = (v) => Math.round(v * 10) / 10;

  // 核心 / 基石天赋名字的摆放（相对节点中心的 x / y 与对齐方式）：在上 / 下 / 左 / 右几个候选位置里挑一个
  // 和其他节点、已经摆好的名字重叠最少的。按全览时的名字放大倍数（约 1.45）估算，天赋盘是静态的，算一次缓存
  let treeLabelCache = null;
  function treeLabels() {
    if (treeLabelCache) return treeLabelCache;
    const T = G.TREE;
    const K = 1.45;
    const out = {};
    const boxes = [];
    const ids = Object.keys(T).filter((id) => T[id].kind === 'notable' || T[id].kind === 'keystone');
    ids.sort((a, b) => (T[a].kind === 'keystone' ? 0 : 1) - (T[b].kind === 'keystone' ? 0 : 1));
    let yTop = Infinity;
    for (const id in T) yTop = Math.min(yTop, T[id].y);
    yTop -= 20;
    const over = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    for (const id of ids) {
      const n = T[id];
      const r = NODE_R[n.kind] * (n.kind === 'keystone' ? 1.42 : 1);
      const fs = n.kind === 'keystone' ? 18.5 : 17;
      // 英文名按拉丁字母宽度估（约 0.56 字号 / 字母）；中文一字一格，照旧
      const w = G.lang === 'en' ? n.name.length * fs * 0.56 : n.name.length * (fs + (n.kind === 'keystone' ? 2 : 1));
      const len = Math.hypot(n.x, n.y) || 1;
      const ux = n.x / len, uy = n.y / len;
      // 候选：x / y 是文字基线锚点，a 是对齐；pref 是偏好（越小越优先：沿半径朝外的一侧优先）
      const C = [
        { x: 0, y: -(r + 10), a: 'middle', pref: uy < 0 ? 0 : 2 },
        { x: 0, y: r + fs + 6, a: 'middle', pref: uy > 0 ? 0 : 2 },
        { x: r + 10, y: 6, a: 'start', pref: ux > 0 ? 0.5 : 2.5 },
        { x: -(r + 10), y: 6, a: 'end', pref: ux < 0 ? 0.5 : 2.5 },
        { x: 0, y: -(r + 26), a: 'middle', pref: 3 },
        { x: 0, y: r + fs + 22, a: 'middle', pref: 3 },
      ];
      let best = null;
      for (const c of C) {
        const x0 = c.a === 'middle' ? c.x - w / 2 : c.a === 'start' ? c.x : c.x - w;
        // 放大 K 倍（以节点为原点），换成绝对坐标
        const b = [n.x + x0 * K, n.y + (c.y - fs * 0.86) * K, n.x + (x0 + w) * K, n.y + (c.y + fs * 0.18) * K];
        let cost = c.pref * 40;
        for (const oid in T) {
          if (oid === id) continue;
          const o = T[oid];
          const rr = NODE_R[o.kind] + 5;
          cost += over(b, [o.x - rr, o.y - rr, o.x + rr, o.y + rr]) * 3;
        }
        for (const ob of boxes) cost += over(b, ob) * 4;
        if (b[1] < yTop) cost += (yTop - b[1]) * w * K * 3; // 全览时盘面最上方压着图例，名字别往那里放
        if (!best || cost < best.cost) best = { c, b, cost };
      }
      boxes.push(best.b);
      out[id] = { x: best.c.x, y: best.c.y, a: best.c.a };
    }
    treeLabelCache = out;
    return out;
  }

  function renderTree() {
    const S = G.save;
    const T = G.TREE;
    const alloc = new Set(S.passives);
    const pts = G.passivePoints();
    const canSpend = pts.free > 0;

    let edges = '';
    let nodes = '';
    let labels = '';
    for (const id in T) {
      const n = T[id];
      for (const l of n.links) {
        if (id < l) {
          const m = T[l];
          const a = alloc.has(id);
          const b = alloc.has(l);
          edges +=
            '<line class="te' + (a && b ? ' on' : a || b ? ' near' : '') + '" style="--c:' + (n.color || m.color) + '" x1="' + n1(n.x) + '" y1="' + n1(n.y) + '" x2="' + n1(m.x) + '" y2="' + n1(m.y) + '"/>';
        }
      }
    }
    for (const id in T) {
      const n = T[id];
      const r = NODE_R[n.kind];
      const isAlloc = alloc.has(id);
      const avail = !isAlloc && n.links.some((l) => alloc.has(l));
      const state = isAlloc ? 'alloc' : avail ? 'avail' + (canSpend ? ' can' : '') : 'locked';
      let shape;
      if (n.kind === 'keystone') {
        shape =
          '<rect class="shape" x="' + -r + '" y="' + -r + '" width="' + 2 * r + '" height="' + 2 * r + '" rx="2" transform="rotate(45)"/>' +
          '<rect class="inner" x="-7" y="-7" width="14" height="14" transform="rotate(45)"/>';
      } else if (n.kind === 'notable') {
        shape = '<circle class="shape" r="' + r + '"/><circle class="inner ring" r="' + (r - 6) + '"/>';
      } else if (n.kind === 'start') {
        shape = '<circle class="shape" r="' + r + '"/><rect class="inner" x="-5" y="-5" width="10" height="10" transform="rotate(45)"/>';
      } else {
        shape = '<circle class="shape" r="' + r + '"/>';
      }
      const cn = G.clsNodeOf ? G.clsNodeOf(id) : null; // 职业白送的起步天赋（class-d2）：职业色的圈 + 名字
      if (cn) {
        const len = Math.hypot(n.x, n.y) || 1, ux = n.x / len, uy = n.y / len;
        const lx = ux * (r + 24), ly = uy * (r + 24) + (uy > 0.3 ? 14 : uy < -0.3 ? -4 : 5);
        labels +=
          '<g transform="translate(' + n1(n.x) + ' ' + n1(n.y) + ')"><text class="tl cls alloc" style="--c:' + G.clsDef().color + '" x="' + n1(lx) + '" y="' + n1(ly) + '" text-anchor="' + (ux > 0.3 ? 'start' : ux < -0.3 ? 'end' : 'middle') + '">' + cn.name + '</text></g>';
      }
      nodes +=
        '<g class="tn ' + n.kind + ' ' + state + (cn ? ' clsn' : '') + '" data-act="node" data-node="' + id + '" data-r="' + r + '" data-tip="node:' + id + '" style="--c:' + (n.color || '#ffb066') + '" transform="translate(' + n1(n.x) + ' ' + n1(n.y) + ')">' +
        '<circle class="halo" r="' + (r + (n.kind === 'small' ? 7 : 11)) + '"/>' + shape + '<circle class="hit" r="' + (r + 8) + '"/></g>';

      // 核心 / 基石天赋直接标出名字（摆放位置见 treeLabels）
      if (n.kind === 'notable' || n.kind === 'keystone') {
        const L = treeLabels()[id];
        labels +=
          '<g transform="translate(' + n1(n.x) + ' ' + n1(n.y) + ')"><text class="tl ' + n.kind + ' ' + (isAlloc ? 'alloc' : avail ? 'avail' : '') + '" style="--c:' + n.color + '" x="' + n1(L.x) + '" y="' + n1(L.y) + '" text-anchor="' + L.a + '">' + n.name + '</text></g>';
      }
    }

    // 各支路已点数量与属性汇总
    const armCount = {};
    const armTotal = {};
    const armColor = {};
    const sum = {};
    for (const id in T) {
      const n = T[id];
      if (n.kind === 'start') continue;
      armTotal[n.arm] = (armTotal[n.arm] || 0) + 1;
      armCount[n.arm] = armCount[n.arm] || 0;
      armColor[n.arm] = n.color;
      if (alloc.has(id)) {
        armCount[n.arm]++;
        for (const k in n.stats) sum[k] = (sum[k] || 0) + n.stats[k];
      }
    }
    let arms = '';
    // 已知的支路按固定顺序排，数据里新加了别的支路也照样列出来
    const armKeys = ARM_ORDER.filter((k) => armTotal[k]).concat(Object.keys(armTotal).filter((k) => ARM_ORDER.indexOf(k) < 0));
    for (const k of armKeys) {
      const info = ARM_INFO[k] || { name: G.T('支路'), hint: '' };
      arms +=
        '<div class="arm" style="--c:' + armColor[k] + '"><i></i><b>' + info.name + '</b><span>' + info.hint + '</span><em>' + armCount[k] + ' / ' + armTotal[k] + '</em></div>';
    }
    let sumHtml = '';
    for (const k in sum) sumHtml += '<div class="ts-line">' + esc(G.fmtStat(k, sum[k])) + '</div>';
    if (!sumHtml) sumHtml = G.T('<div class="ts-none">还没有点亮天赋。<br>从中央起点沿连线向外点亮。</div>');

    const svg =
      '<svg id="tree-svg" data-pan viewBox="' + vbStr(treeVb()) + '" preserveAspectRatio="xMidYMid meet">' +
      '<g class="tdeco"><circle r="81"/><circle r="231"/><circle r="381"/><circle r="462"/><circle r="564"/><circle r="636"/></g>' +
      '<g>' + edges + '</g><g>' + nodes + '</g><g>' + labels + '</g></svg>';
    // 缩放按钮：盘面右下角竖排（放大 / 全览 / 缩小），不挡盘面上方
    const zoom =
      '<div class="tree-zoom" data-float>' +
      G.T('<button type="button" tabindex="-1" data-act="tree-zoom" data-z="in" title="放大" aria-label="放大">＋</button>') +
      '<button type="button" tabindex="-1" data-act="tree-zoom" data-z="fit"' + (ui.tv ? '' : ' class="on"') + G.T('>全览</button>') +
      G.T('<button type="button" tabindex="-1" data-act="tree-zoom" data-z="out" title="缩小" aria-label="缩小">－</button>') + '</div>';
    const coach = coachBanner('tree');
    if (!compactUi()) {
      // 桌面：盘面 | 侧栏（和以前一样，图例和操作说明挪进页头的 [?]）
      if (ui.card && ui.card.tree) ui.card = null;
      el.body.innerHTML =
        '<div class="tree">' +
        '<div class="tree-view">' + svg + passiveStrip() + zoom + '</div>' +
        '<div class="col col-side tree-side">' +
        G.T('<div class="sec-title">天赋点</div>') +
        '<div class="pts' + (pts.free > 0 ? ' has' : '') + '"><b>' + pts.free + '</b>' + G.TF('<div><span>可用天赋点</span><em>已用 {used} · 共 {total}</em></div>', { used: pts.used, total: pts.total }) + '</div>' +
        '<div class="pts-note">' + ptsNote() + '</div>' +
        (coach ? '<div class="side-coach">' + coach + '</div>' : '') +
        '<div class="arms">' + arms + '</div>' +
        G.T('<div class="sec-title">已获得的加成</div>') +
        '<div class="tree-sum scroll" data-scroll="treesum" data-list>' + sumHtml + '</div>' +
        (ui.treeMsg || uiSeen('tree') ? '<div class="tree-msg' + (ui.treeMsgBad ? ' bad' : '') + '">' + esc(ui.treeMsg) + '</div>' : '<div class="tree-msg hint">' + pageHints('tree').once + '</div>') +
        resetBtn(pts) +
        '</div></div>' + popHtml();
      treeApply();
      return;
    }
    // 窄屏 / 触屏：盘面铺满正文。左上「n 点可用」打开汇总卡；右下缩放；触屏点节点出节点卡（tnodeSheet）
    if (ui.card && ui.card.tree === 'node' && !(touchOn() && T[ui.card.id])) ui.card = null;
    const portrait = portraitUi();
    const card = ui.card && ui.card.tree;
    const chip =
      '<button type="button" tabindex="-1" class="tree-chip' + (pts.free > 0 ? ' has' : '') + (card === 'sum' ? ' on' : '') + '" data-act="tree-sum"><b>' + pts.free + G.T('</b> 点可用<i class="dd"></i></button>');
    // 底部一行（浮在盘面左下，不挡点击）：卡片没开时的操作结果 → 新手提示 → 第一次打开的提示
    const note = ui.treeMsg && !card ? pageNote('tree', '<span class="tree-msg' + (ui.treeMsgBad ? ' bad' : '') + '">' + esc(ui.treeMsg) + '</span>', 'res') : pageNote('tree', coach, coach ? 'coach' : '');
    el.body.innerHTML =
      '<div class="tree cpt' + (portrait ? ' por' : '') + '">' +
      '<div class="tree-view">' + svg +
      // 卡片开着时不放「n 点可用」：节点卡里写着剩几点，汇总卡就是它打开的那张（盘面让位以后也不会被它挡住）
      '<div class="tree-top" data-float>' + (card ? '<i></i>' : '<span class="tree-chips">' + chip + passiveChip() + '</span>') + (portrait ? helpBtn('in-page') : '') + '</div>' +
      zoom + note + '</div></div>' +
      (card === 'sum' ? tsumSheet(pts, arms, sumHtml) : card === 'node' ? tnodeSheet(ui.card.id) : card === 'cpas' ? passiveSheet(ui.card.id) : '') +
      popHtml();
    treeDock();
  }
  const ptsNote = () => G.T('每级 1 点；首次击败每个首领 +2 点。') + (G.clsDef && G.clsDef() ? '<br>' + G.TF('{node}是{cls}自带的，不占天赋点。', { node: G.clsDef().node.name, cls: G.clsDef().name }) : '');
  const resetBtn = (pts) =>
    '<button type="button" tabindex="-1" class="btn' + (ui.resetArmed ? ' danger' : '') + '" data-act="tree-reset"' + (pts.used > 0 ? '' : ' disabled') + '>' +
    (ui.resetArmed ? G.T('再点一次确认重置') : G.T('重置全部天赋')) + '</button>';
  // 卡片里的一行操作结果（已点亮 / 无法退回…）
  const treeMsgHtml = () => (ui.treeMsg ? '<div class="inv-msg sh-msg' + (ui.treeMsgBad ? '' : ' ok') + '">' + esc(ui.treeMsg) + '</div>' : '');
  // 汇总卡（窄屏 / 触屏）：天赋点、各支路进度、已获得的加成（唯一滚动区）、重置
  function tsumSheet(pts, arms, sumHtml) {
    return sheetHtml({
      cls: 'tsum',
      head: '<div class="sh-ttl"><div class="sh-name">' + G.TF('天赋点 <b class="tsum-n{has}">{n}</b> 可用', { has: pts.free > 0 ? ' has' : '', n: pts.free }) + '</div><div class="sh-kind">' + G.TF('已用 {used} · 共 {total}', { used: pts.used, total: pts.total }) + '</div></div>',
      body: '<div class="pts-note">' + ptsNote() + '</div><div class="arms">' + arms + G.T('</div><div class="sec-title sm">已获得的加成</div><div class="tree-sum">') + sumHtml + '</div>',
      msg: treeMsgHtml(),
      acts: resetBtn(pts),
    });
  }
  // 节点卡（触屏）：名字、类型、属性、能不能点；「点亮」/「退回」之后卡片留着，接着点下一个
  function tnodeSheet(id) {
    const T = G.TREE;
    const n = T[id];
    const S = G.save;
    const pts = G.passivePoints();
    const cn = G.clsNodeOf ? G.clsNodeOf(id) : null;
    const alloc = S.passives.includes(id);
    const avail = !alloc && n.links.some((l) => S.passives.includes(l));
    const color = cn ? G.clsDef().color : n.color || '#ffb066';
    let lines = '';
    for (const k in n.stats) lines += '<div class="tnc-stat' + (!cn && G.statBad(k, n.stats[k]) ? ' bad' : '') + '">' + esc(G.fmtStat(k, n.stats[k])) + '</div>';
    let state, act = '';
    const B = (label, cls, dis) => '<button type="button" tabindex="-1" class="btn ' + cls + '" data-act="node-go"' + (dis ? ' disabled' : '') + '>' + label + '</button>';
    if (cn) state = '<div class="tnc-st ok">' + cn.note + G.T('</div><div class="tnc-st ok">职业自带 · 不花天赋点 · 不能退回</div>');
    else if (n.kind === 'start') state = G.T('<div class="tnc-st">所有支路从这里出发</div>');
    else if (alloc) {
      state = G.T('<div class="tnc-st ok">已点亮</div>');
      act = B(G.T('退回'), '');
    } else if (avail && pts.free > 0) {
      state = G.T('<div class="tnc-st">可点亮，花 1 点</div>');
      act = B(G.T('点亮'), 'primary');
    } else {
      state = '<div class="tnc-st bad">' + (avail ? G.T('没有可用的天赋点') : G.T('还没连上：先点亮相邻的天赋')) + '</div>';
      act = B(G.T('点亮'), 'primary', true);
    }
    const kind = cn ? G.T('职业起步天赋') : KIND_NAME[n.kind] + (ARM_INFO[n.arm] ? ' · ' + ARM_INFO[n.arm].name : '');
    return sheetHtml({
      cls: 'tnode' + (alloc || cn ? ' lit' : ''),
      rc: color,
      head:
        '<i class="tnc-ico ' + n.kind + (alloc || cn ? ' alloc' : avail ? ' avail' : '') + '" style="--c:' + color + '"></i>' +
        '<div class="sh-ttl"><div class="sh-name" style="color:' + color + '">' + (cn ? cn.name : n.name) + '</div><div class="sh-kind">' + kind + '</div></div>' +
        G.T('<span class="tnc-pts">剩 <b>') + pts.free + G.T('</b> 点</span>'),
      body: '<div class="tnc-body">' + lines + state + '</div>',
      msg: treeMsgHtml(),
      acts: act,
    });
  }
  // 卡片开着时盘面让开卡片（横屏让出右边，竖屏让出下面），整个盘面还看得见、点得到
  function treeDock() {
    const view = el.body.querySelector('.tree.cpt .tree-view');
    if (!view) return;
    view.style.right = view.style.bottom = '';
    const sh = el.body.querySelector('.sheet.dock');
    if (sh) {
      // 按排版位置量（offset*，都相对 #panel-body）：卡片的入场动画带位移，getBoundingClientRect 会差十几像素
      const t = view.parentElement;
      if (sh.classList.contains('bottom')) view.style.bottom = Math.max(0, t.offsetTop + t.offsetHeight - sh.offsetTop + 6) + 'px';
      else view.style.right = Math.max(0, t.offsetLeft + t.offsetWidth - sh.offsetLeft + 6) + 'px';
    }
    // 汇总卡下面还有内容（支路、加成）时底边渐隐，看得出能往下滑
    const lb = el.body.querySelector('.sheet.tsum .sh-body');
    if (lb) {
      const more = () => lb.classList.toggle('more', lb.scrollTop + lb.clientHeight < lb.scrollHeight - 2);
      lb.addEventListener('scroll', more, { passive: true });
      requestAnimationFrame(more);
    }
    treeApply();
  }

  // 点亮 / 退回一个节点（桌面单击、触屏节点卡里的按钮），结果写进 ui.treeMsg
  function treeToggle(id) {
    const n = G.TREE[id];
    if (!n || n.kind === 'start') return;
    if (G.save.passives.includes(id)) {
      if (G.refundPassive(id)) {
        ui.treeMsg = G.TF('已退回「{name}」', { name: n.name });
        ui.treeMsgBad = false;
        G.sfx('click');
      } else if (G.clsNodeOf && G.clsNodeOf(id)) {
        ui.treeMsg = G.TF('「{name}」是职业自带的起步天赋，不能退回', { name: G.clsNodeOf(id).name });
        ui.treeMsgBad = true;
      } else {
        ui.treeMsg = G.TF('无法退回「{name}」：它后面的天赋会与起点断开', { name: n.name });
        ui.treeMsgBad = true;
      }
    } else if (G.allocPassive(id)) {
      ui.treeMsg = G.TF('已点亮「{name}」', { name: n.name });
      ui.treeMsgBad = false;
      G.sfx(n.kind === 'small' ? 'pickup' : 'gem');
    } else {
      ui.treeMsg = G.passivePoints().free <= 0 ? G.T('没有可用的天赋点') : G.TF('需要先点亮与「{name}」相邻的天赋', { name: n.name });

      ui.treeMsgBad = true;
    }
    disarmReset();
  }
  // 天赋页的卡片也放在 ui.card 里（点外面、Esc 收起都和物品卡一样）：{ tree: 'node', id } / { tree: 'sum' }。
  // ovf: true —— 不走物品卡「按钮放不下收进 ⋯」那一步
  function treeCard(kind, id) {
    clearTimeout(ui.cardTimer);
    ui.cardTimer = 0;
    ui.card = { tree: kind, id: id || null, ovf: true };
    ui.pop = null;
    ui.treeMsg = '';
    ui.treeMsgBad = false;
    if (kind === 'sum') disarmReset();
  }
  // 触屏点盘面：取离手指最近的节点（点按区 = 屏幕上半径 22 px，放大后不小于节点本身 + 8），不按层叠顺序。没有就是 null
  function treePick(e) {
    const svg = document.getElementById('tree-svg');
    if (!svg) return null;
    const p = G.toFrame(e.clientX, e.clientY);
    const k = treeScale(svg, treeVb());
    let best = null, bd = Infinity;
    for (const g of svg.querySelectorAll('.tn')) {
      const b = fRect(g.querySelector('.shape').getBoundingClientRect());
      const d = Math.hypot(p.x - (b.left + b.right) / 2, p.y - (b.top + b.bottom) / 2);
      if (d < bd && d <= Math.max(22, (+g.dataset.r + 8) * k)) {
        bd = d;
        best = g;
      }
    }
    return best;
  }

  // 盘面尺寸变了（转屏、触屏的画面变量晚一帧到、卡片让位）就重算缩放：名字字号、触屏的点按圆
  const treeRO = typeof ResizeObserver === 'function' ? new ResizeObserver(() => treeApply()) : null;
  // ---------- 天赋盘的缩放与平移 ----------
  // ui.tv：当前视口（SVG 用户坐标的 { x, y, w, h }），null 表示「全览」——整个盘缩放到正好放下。
  // 视口的宽高比始终和全览一致（preserveAspectRatio meet 负责留边），缩放范围是全览的 1 倍到 1 / TREE_ZMAX 倍
  const TREE_ZMAX = 3.2;
  let treeBox = null;
  function treeFit() {
    if (treeBox) return treeBox;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id in G.TREE) {
      const n = G.TREE[id];
      x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x);
      y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y);
    }
    // 四周留出节点、光圈和名字的位置（名字左右伸出去最多）
    // 顶上多留一些：图例和缩放按钮压在盘面上方
    const px = 92, py = 60, top = 96;
    treeBox = { x: x0 - px, y: y0 - top, w: x1 - x0 + 2 * px, h: y1 - y0 + py + top };
    return treeBox;
  }
  const treeVb = () => ui.tv || treeFit();
  const vbStr = (v) => n1(v.x) + ' ' + n1(v.y) + ' ' + n1(v.w) + ' ' + n1(v.h);
  // 视口中心不出全览的范围，宽度夹在缩放范围内
  function treeClamp(v) {
    const F = treeFit();
    const w = G.clamp(v.w, F.w / TREE_ZMAX, F.w);
    const h = (w * F.h) / F.w;
    let cx = v.x + v.w / 2, cy = v.y + v.h / 2;
    cx = G.clamp(cx, F.x + w / 2, F.x + F.w - w / 2);
    cy = G.clamp(cy, F.y + h / 2, F.y + F.h - h / 2);
    return w >= F.w - 0.5 ? null : { x: cx - w / 2, y: cy - h / 2, w, h };
  }
  // 屏幕像素 / SVG 用户单位
  function treeScale(svg, v) {
    const cw = svg.clientWidth || 1, ch = svg.clientHeight || 1;
    return Math.min(cw / v.w, ch / v.h);
  }
  // 把视口写到 SVG 上，并按缩放调整名字的字号：缩得越小名字相对越大，屏幕上不小于约 11 像素
  function treeApply() {
    const svg = document.getElementById('tree-svg');
    if (!svg) return;
    if (treeRO && !svg.dataset.ro) {
      svg.dataset.ro = 1;
      treeRO.disconnect();
      treeRO.observe(svg);
    }
    // 触屏：这次打开游戏以后第一次看天赋盘（ui.tv 还没定过）：放大一档、对准前沿（treeFront）。之后记住玩家自己的缩放和平移，「全览」照旧一下回去
    if (ui.tv === undefined && touchOn() && compactUi() && svg.clientWidth > 0) ui.tv = treeFront(svg).v;
    const v = treeVb();
    svg.setAttribute('viewBox', vbStr(v));
    const k = treeScale(svg, v);
    const lk = G.clamp(0.66 / k, 1, 2.2);
    svg.style.setProperty('--lk', lk.toFixed(3));
    svg.classList.toggle('zoomed', !!ui.tv);
    // 窄屏 / 触屏：名字在屏幕上不到 11 px 时先不画（放大以后就出来）。桌面照旧
    svg.classList.toggle('nolab', compactUi() && 17 * lk * k < 10.95);
    // 触屏：节点的点按区是屏幕上直径 44 px 的圆（看得见的部分不变）；挨得近时取离手指最近的那个（treePick）
    if (touchOn() && svg.dataset.hk !== k.toFixed(4)) {
      svg.dataset.hk = k.toFixed(4);
      for (const g of svg.querySelectorAll('.tn')) g.lastChild.setAttribute('r', n1(Math.max(+g.dataset.r + 8, 22 / k)));
    }
    const fit = el.body.querySelector('.tree-zoom [data-z="fit"]');
    if (fit) fit.classList.toggle('on', !ui.tv);
  }
  // 前沿：已点亮的天赋和现在能点亮的。触屏默认的视口：以前沿的外框中心为准放大一档（和「＋」一样 0.7 倍）；
  // 能点亮的每一个都要整个在盘面里、不压在左上的点数 / 右下的缩放 / 底部那一行下面，放不下就少放大一点（最多退回全览）；
  // 能点亮的彼此挨得太近（屏幕上不到 44 px）而盘面还放得下时，再放大，直到 44 px 或放不下为止。
  // 返回 { v: 视口（null = 全览）, close: 不到 44 px 的对数, av: 能点亮的个数 }（测试也读）
  function treeFront(svg) {
    const T = G.TREE, alloc = new Set(G.save.passives), F = treeFit();
    const fr = [], av = [];
    for (const id in T) {
      const n = T[id];
      const a = alloc.has(id), can = !a && n.links.some((l) => alloc.has(l));
      if (a || can) fr.push(n);
      if (can) av.push(n);
    }
    if (!fr.length) return { v: null, close: 0, av: 0 };
    const r = fRect(svg.getBoundingClientRect());
    const cw = svg.clientWidth, ch = svg.clientHeight;
    const blocks = Array.from(el.body.querySelectorAll('.tree-view [data-float], .tree-view > .pg-note')).map((n) => fRect(n.getBoundingClientRect())).filter((b) => b.width > 0 && b.height > 0);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of fr) {
      x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x);
      y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    // 按宽度 w 摆出来的视口和每个能点亮的天赋在屏幕上的位置
    const lay = (w) => {
      const h = (w * F.h) / F.w;
      const v = treeClamp({ x: cx - w / 2, y: cy - h / 2, w, h });
      const u = v || F;
      const k = Math.min(cw / u.w, ch / u.h);
      const ox = r.left + (cw - u.w * k) / 2, oy = r.top + (ch - u.h * k) / 2;
      const pts = av.map((n) => ({ x: ox + (n.x - u.x) * k, y: oy + (n.y - u.y) * k, rr: NODE_R[n.kind] * k + 3 }));
      const ok = pts.every((p) => p.x - p.rr >= r.left && p.x + p.rr <= r.left + cw && p.y - p.rr >= r.top && p.y + p.rr <= r.top + ch && !blocks.some((b) => p.x + p.rr > b.left && p.x - p.rr < b.right && p.y + p.rr > b.top && p.y - p.rr < b.bottom));
      // 挨着的一对 = 每个天赋和离它最近的那个；同一对只算一次
      const near = new Set();
      for (let i = 0; i < pts.length; i++) {
        let d = Infinity, j0 = -1;
        for (let j = 0; j < pts.length; j++) if (j !== i) { const dd = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y); if (dd < d) (d = dd), (j0 = j); }
        if (d < 44) near.add(Math.min(i, j0) + '-' + Math.max(i, j0));
      }
      return { v, ok, close: near.size };
    };
    let best = null;
    for (const f of [0.7, 0.8, 0.9]) {
      const L = lay(F.w * f);
      if (L.ok) {
        best = L;
        break;
      }
    }
    if (!best) return Object.assign(lay(F.w), { v: null, av: av.length });
    for (let w = (best.v ? best.v.w : F.w) * 0.85; best.close && w >= F.w / TREE_ZMAX; w *= 0.85) {
      const L = lay(w);
      if (!L.ok) break;
      best = L;
    }
    return Object.assign(best, { av: av.length });
  }
  // 以屏幕点 (sx, sy) 为中心缩放 f 倍（f < 1 放大）；不给点就以视口中心
  function treeZoom(f, sx, sy) {
    const svg = document.getElementById('tree-svg');
    if (!svg) return;
    const v = treeVb();
    const r = G.rectToFrame(svg.getBoundingClientRect());
    const k = treeScale(svg, v);
    const ox = r.left + (r.width - v.w * k) / 2, oy = r.top + (r.height - v.h * k) / 2;
    if (sx === undefined) {
      sx = r.left + r.width / 2;
      sy = r.top + r.height / 2;
    }
    const ux = v.x + (sx - ox) / k, uy = v.y + (sy - oy) / k; // 鼠标下的那一点（用户坐标）
    const F = treeFit();
    const w = G.clamp(v.w * f, F.w / TREE_ZMAX, F.w);
    const h = (w * F.h) / F.w;
    const k2 = Math.min(r.width / w, r.height / h);
    const ox2 = r.left + (r.width - w * k2) / 2, oy2 = r.top + (r.height - h * k2) / 2;
    ui.tv = treeClamp({ x: ux - (sx - ox2) / k2, y: uy - (sy - oy2) / k2, w, h });
    treeApply();
  }
  // 拖动平移：在盘面上按下左键拖动（挪出几像素才算拖，没挪动就还是一次点击）
  const tpan = { on: false, armed: false, x: 0, y: 0, v: null };
  function treePanDown(e) {
    if (e.button !== 0 || !ui.isOpen || ui.tab !== 'tree') return;
    const view = e.target.closest ? e.target.closest('.tree-view') : null;
    if (!view || e.target.closest('.tree-zoom, .tree-cp') || !ui.tv) return; // 全览时没有可平移的余地
    tpan.armed = true;
    tpan.on = false;
    const p = G.toFrame(e.clientX, e.clientY);
    tpan.x = p.x;
    tpan.y = p.y;
    tpan.v = Object.assign({}, ui.tv);
  }
  function treePanMove(e) {
    if (!tpan.armed || tpinch.on) return;
    if (!(e.buttons & 1)) {
      tpan.armed = tpan.on = false;
      return;
    }
    const p = G.toFrame(e.clientX, e.clientY);
    const dx = p.x - tpan.x, dy = p.y - tpan.y;
    if (!tpan.on && Math.hypot(dx, dy) < 6) return;
    if (!tpan.on) {
      tpan.on = true;
      hideTip();
    }
    const svg = document.getElementById('tree-svg');
    if (!svg) return;
    const k = treeScale(svg, tpan.v);
    ui.tv = treeClamp({ x: tpan.v.x - dx / k, y: tpan.v.y - dy / k, w: tpan.v.w, h: tpan.v.h }) || ui.tv;
    treeApply();
    el.body.querySelector('.tree-view').classList.add('panning');
  }
  function treePanUp() {
    if (!tpan.armed) return;
    if (tpan.on) {
      swallowClick(); // 拖完松手不算点了节点
      const view = el.body.querySelector('.tree-view');
      if (view) view.classList.remove('panning');
    }
    tpan.armed = tpan.on = false;
  }
  function treeWheel(e) {
    if (!ui.isOpen || ui.tab !== 'tree') return;
    const view = e.target.closest ? e.target.closest('.tree-view') : null;
    if (!view) return;
    e.preventDefault();
    hideTip();
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const p = G.toFrame(e.clientX, e.clientY);
    treeZoom(Math.exp(G.clamp(d, -240, 240) * 0.0016), p.x, p.y);
  }

  // 双指缩放（触屏）：两根手指落在盘面上就取消平移（长按由 js/touch.js 取消），按两指距离缩放、两指中点跟着手走
  const tpinch = { pts: new Map(), on: false, d0: 0, m0: null, v0: null, block: 0 }; // block：这段时间里盘面上的 click 不算（两指手势从第二根手指落下到全部抬起后 400 ms）
  const pinchMid = () => {
    const a = Array.from(tpinch.pts.values());
    return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.max(1, Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y)) };
  };
  function treePinchDown(e) {
    if (e.pointerType !== 'touch' || !ui.isOpen || ui.tab !== 'tree') return;
    if (!e.target.closest || !e.target.closest('#tree-svg')) return;
    tpinch.pts.set(e.pointerId, G.toFrame(e.clientX, e.clientY));
    if (tpinch.pts.size !== 2) return;
    tpinch.block = Infinity;
    tpan.armed = tpan.on = false;
    const view = el.body.querySelector('.tree-view');
    if (view) view.classList.remove('panning');
    hideTip();
    const m = pinchMid();
    tpinch.on = true;
    tpinch.d0 = m.d;
    tpinch.m0 = m;
    tpinch.v0 = Object.assign({}, treeVb());
  }
  function treePinchMove(e) {
    if (!tpinch.pts.has(e.pointerId)) return;
    tpinch.pts.set(e.pointerId, G.toFrame(e.clientX, e.clientY));
    if (!tpinch.on || tpinch.pts.size !== 2) return;
    const svg = document.getElementById('tree-svg');
    if (!svg) return;
    const m = pinchMid();
    const v0 = tpinch.v0;
    const r = fRect(svg.getBoundingClientRect());
    const k0 = treeScale(svg, v0);
    // 两指刚落下时中点下面的那一点（用户坐标）跟着现在的中点走
    const ux = v0.x + (tpinch.m0.x - (r.left + (r.width - v0.w * k0) / 2)) / k0;
    const uy = v0.y + (tpinch.m0.y - (r.top + (r.height - v0.h * k0) / 2)) / k0;
    const F = treeFit();
    const w = G.clamp((v0.w * tpinch.d0) / m.d, F.w / TREE_ZMAX, F.w);
    const h = (w * F.h) / F.w;
    const k2 = Math.min(r.width / w, r.height / h);
    ui.tv = treeClamp({ x: ux - (m.x - (r.left + (r.width - w * k2) / 2)) / k2, y: uy - (m.y - (r.top + (r.height - h * k2) / 2)) / k2, w, h });
    treeApply();
  }
  function treePinchUp(e) {
    if (!tpinch.pts.delete(e.pointerId)) return;
    if (tpinch.on && tpinch.pts.size < 2) {
      tpinch.on = false;
      swallowClick(); // 松手不算点了节点
    }
    if (!tpinch.pts.size && tpinch.block === Infinity) tpinch.block = performance.now() + 400;
  }

  // ============================================================
  // 渊印：择印面板、印纹小签、说明
  // ============================================================
  const sPct = (v) => +(v * 100).toFixed(1) + '%';
  // 每条印纹一行说明（数值都读 G.SEAL_MODS，改数值时说明跟着变）
  const SEAL_DESC = {
    tint: (p, m) => G.TF('怪物每一击另带相当于 {v} 伤害的{el}伤害（吃你的抗性）', { v: sPct(p.frac), el: G.TYPE_NAME[m.el] }),
    haste: (p) => G.TF('怪物移速 +{v}，出手间隔 −{cd}', { v: sPct(p.speed), cd: sPct(p.cd) }),
    elites: (p) => {
      const cap = G.SEAL_ELITE_CAP || {}, few = G.ZONES.filter((z) => cap[z.id]).map((z) => z.name + ' ' + cap[z.id]);
      return G.TF('关键路径房间的精英几率 45% → {v}，全区精英上限 6 → {cap}', { v: sPct(p.chance), cap: p.cap }) + (few.length ? G.TF('（{list}）', { list: G.list(few) }) : '');
    },
    burst: (p) => G.TF('普通怪死后 {t} 秒炸开（半径 {r} 米；精英 {eR} 米、{eT} 秒），伤害为它一击的 {v}，有预警圈', { t: p.delay, r: p.r, eR: p.eR, eT: p.eDelay, v: sPct(p.k) }),
    ailRes: (p) => G.TF('怪物异常阈值 ×{th}，冰缓 ×{chill}，冻结和渊缚时长 ×{dur}（首领只吃阈值）', { th: p.th, chill: p.chillCap, dur: p.dur }),
    aura: (p) => G.TF('每群一只领头怪（橙环）：{r} 米内同群的怪伤害 +{dmg}、受到的伤害 −{dr}；领头怪经验 ×{xp}', { r: p.r, dmg: sPct(p.dmg), dr: sPct(p.dr), xp: p.xp }),
    tough: (p) => G.TF('怪物生命 +{v}（首领 +{b}）', { v: sPct(p.hp), b: sPct(p.boss) }),
    fierce: (p) => G.TF('怪物伤害 +{v}（首领 +{b}）', { v: sPct(p.dmg), b: sPct(p.boss) }),
    volley: (p) => G.TF('喷吐者、隙影每次出手射 {n} 发（夹角 {a}°），弹速 +{v}', { n: p.n, a: p.spread, v: sPct(p.speed) }),
    mend: (p) => G.TF('怪物 {t} 秒没挨打后，每秒回复 {v} 最大生命（首领 {b}）', { t: p.idle, v: sPct(p.rate), b: sPct(p.boss) }),
    alert: (p) => G.TF('唤醒距离 12 → {r} 米；一群怪醒来，同房间的其它怪群 {t} 秒后也醒', { r: p.wake, t: p.call }),
    frenzy: (p) => G.TF('怪物生命低于 {th} 时移速 +{sp}、伤害 +{dmg}（首领除外）', { th: sPct(p.th), sp: sPct(p.speed), dmg: sPct(p.dmg) }),
    escort: (p) => G.TF('首领醒来时召来 {n} 只本区精英，首领半血时再来 {n} 只', { n: p.n }),
    cinder: (p) => G.TF('普通怪死亡时 {v} 几率留下 {t} 秒的燃烧地面（对怪也生效）', { v: sPct(p.chance), t: p.t }),
    drain: (p) => G.TF('你的生命回复、魔力回复 −{v}，药剂充能获取 −{f}', { v: sPct(p.regen), f: sPct(p.flask) }),
    gloom: (p) => G.TF('视野收近，{r} 米外的敌人不显示血条', { r: p.tag }),
    wane: (p) => G.TF('光环效果 −{v}，每个光环保留 +{r}%', { v: sPct(p.eff), r: p.reserve }),
    sluggish: (p) => G.TF('技能冷却 +{v}，翻滚冷却 +{r}', { v: sPct(p.cd), r: sPct(p.roll) }),
    frail: (p) => G.TF('你的元素抗性各 −{v}%（上限之后扣）', { v: p.res }),
    lonely: (p) => G.TF('召唤物最大生命 −{life}、伤害 −{dmg}', { life: sPct(p.life), dmg: sPct(p.dmg) }),
  };
  G.sealModDesc = (m) => SEAL_DESC[m.id](m.id === 'tint' ? G.SEAL_MODS.tint.p : G.SEAL_MODS[m.id].p, m);
  function sealRewardText(W) {
    const r = G.sealReward(W);
    return G.TF('数量 +{qty} · 稀有度 +{rar} · 经验 +{xp}', { qty: sPct(r.qty), rar: sPct(r.rar), xp: sPct(r.xp) });
  }
  // 印纹小签：每条一个单字签（怪物侧橙红、玩家侧紫色），最后一个签写总加成（数量）。where：hud / map / card
  function sealChips(seal, where) {
    if (!seal) return '';
    let h = '<span class="seal-chips">';
    seal.mods.forEach((m, i) => {
      const d = G.SEAL_MODS[m.id], dead = G.sealModW(m) === 0;
      h += '<i class="sc ' + d.side + (dead ? ' dead' : '') + '" data-tip="seal:' + where + ':' + i + '">' + G.sealModGlyph(m) + '</i>';
    });
    h += '<i class="sc sum' + (seal.W >= G.SEAL.lieW ? ' lie' : '') + '" data-tip="seal:' + where + ':sum">+' + Math.round(G.sealReward(seal.W).qty * 100) + '%</i></span>';
    return h;
  }
  // 烈印下这个区域的首领能掉哪几件渊契（seal-droptext）：按 G.RELIC_DROP.seal.pool[区域首领] 生成，不写死名字。
  // 图鉴（所有角色合起来，和 G.relicSealPick 同一份）没拾到的先掉：排前面、亮色，前面一个「未拾到」小签（和图鉴「尚未拾到」一个说法）；
  // 拾到过的排后面、暗一档。全都拾到过就整组一样亮、不加标记。没有烈印组的区域（余烛殿等）返回 ''
  function sealDropHtml(zi, cls) {
    const D = G.RELIC_DROP, z = G.ZONES[zi];
    const pool = (D && D.src.seal && z && D.seal.pool[z.boss]) || [];
    if (!pool.length) return '';
    const found = (G.codexView ? G.codexView().relic.found : G.save.relic && G.save.relic.found) || {};
    // 名字之间的「·」是单独的元素：间距由 CSS 给（桌面 / 英文留空，窄屏横屏的中文贴紧，四件也能一行放下）；后面的 <wbr> 让放不下时在名字之间折行
    const nm = (id) => '<i data-rq="' + id + '">' + esc(G.T(G.RELICS[id].name, 'relic')) + '</i>', SEP = '<b class="sd-s">·</b><wbr>';
    const miss = pool.filter((id) => !found[id]), got = pool.filter((id) => found[id]);
    const list = !miss.length ? got.map(nm).join(SEP) :
      '<span class="sd-new"><em>' + G.T('未拾到') + '</em><wbr>' + miss.map(nm).join(SEP) + '</span>' + (got.length ? SEP + '<span class="sd-got">' + got.map(nm).join(SEP) + '</span>' : '');
    return '<div class="' + cls + '" data-boss="' + z.boss + '">' + G.TF('可掉 {list}', { list }) + '</div>';
  }
  // 印的总加成说明里烈印那两行：几率 / 保底读 G.RELIC_DROP.seal，下面一行是这个区域首领的那一组（没有烈印组的区域整段不写）
  function sealLieTip(zi) {
    const drop = sealDropHtml(zi, 'tc-desc sd-tip');
    if (!drop) return '';
    const S = G.RELIC_DROP.seal, z = G.ZONES[zi];
    return '<div class="tc-desc">' + G.TF('烈印：击败{boss}时 {p}% 几率多掉一件渊契，最晚第 {k} 次必掉；没拾到的先掉', { boss: esc(G.BOSSES[z.boss].name), p: Math.round(S.chance * 100), k: S.pity + 1 }) + '</div>' + drop;
  }
  // 悬停说明：hud / map 读这次进区的印，card:<第几张>:<第几条> 读择印面板上的
  function sealTip(id) {
    const a = id.split(':');
    let seal = null, i = a[1];
    if (a[0] === 'card') {
      seal = ui.sealPick && ui.sealPick.seals[+a[1]];
      i = a[2];
    } else seal = G.state.run && G.state.run.seal;
    if (!seal) return '';
    if (i === 'sum') {
      return '<div class="tcard seal-tc"><div class="tc-name">' + G.sealName(seal) + '</div><div class="tc-kind">' + G.TF('渊印 · 权重 {w}', { w: seal.W }) + (seal.W >= G.SEAL.lieW ? G.T(' · 烈印') : '') + '</div>' +
        '<div class="tc-desc">' + sealRewardText(seal.W) + '</div>' +
        (seal.W >= G.SEAL.lieW ? sealLieTip(a[0] === 'card' ? ui.sealPick && ui.sealPick.zone : G.state.zoneIdx) : '') +
        fragLine(seal, a[0] === 'card' ? ui.sealPick && ui.sealPick.tier : G.state.tier, 'tc-desc') + '</div>';
    }
    const m = seal.mods[+i];
    if (!m) return '';
    const d = G.SEAL_MODS[m.id], w = G.sealModW(m);
    return '<div class="tcard seal-tc"><div class="tc-name">' + G.sealModName(m) + '</div><div class="tc-kind">' + G.TF('{side}词缀 · 权重 {w}', { side: d.side === 'mob' ? G.T('怪物侧') : G.T('玩家侧'), w: w === 0 ? G.T('0（对你无效）') : w }) + '</div>' +
      '<div class="tc-desc">' + G.sealModDesc(m) + '</div></div>';
  }
  function sealCardHtml(seal, i, T) {
    const key = '<kbd>' + (i + 1) + '</kbd>';
    if (!seal) {
      return '<button type="button" tabindex="-1" class="seal-card plain" data-act="seal-pick" data-i="0">' + key +
        G.T('<div class="sk-name">素印</div><div class="sk-none">没有词缀和加成</div>') + '<div class="sk-fill"></div><div class="sk-foot"><div class="sk-rw dim">' + G.T('数量 +0% · 稀有度 +0% · 经验 +0%') + '</div>' +
        fragLine(null, ui.sealPick && ui.sealPick.tier, 'sk-frag') + '</div></button>';
    }
    const lie = seal.W >= G.SEAL.lieW, dz = G.sealDanger(seal), dk = G.clamp((dz - 1) / Math.max(0.01, T.budget - 1), 0, 1);
    let rows = '';
    seal.mods.forEach((m, j) => {
      const d = G.SEAL_MODS[m.id], dead = G.sealModW(m) === 0;
      rows += '<div class="sk-mod' + (dead ? ' dead' : '') + '" data-tip="seal:card:' + (i - 1) + ':' + j + '"><i class="sc ' + d.side + '">' + G.sealModGlyph(m) + '</i><b>' + G.sealModName(m) + '</b>' +
        (dead ? G.T('<em>对你无效</em>') : '') + '<span>' + G.sealModDesc(m) + '</span></div>';
    });
    return '<button type="button" tabindex="-1" class="seal-card g' + seal.g + (lie ? ' lie' : '') + '" data-act="seal-pick" data-i="' + i + '">' + key +
      (lie ? '<span class="sk-lie">' + G.T('烈', 'seal') + '</span>' : '') +
      '<div class="sk-name">' + G.sealName(seal) + '</div>' +
      '<div class="sk-mods">' + rows + '</div><div class="sk-fill"></div>' +
      // sk-foot：桌面上 display: contents（照旧一行一项）；窄屏 / 触屏的择印面板里这几项排成一段，危险度条跟在加成后面（combo-ui：四张卡一屏放下、不用滚）
      '<div class="sk-foot"><div class="sk-rw">' + sealRewardText(seal.W) + '</div>' +
      '<div class="sk-danger"><span>' + G.T('危险度') + '</span><div class="sk-bar"><i style="width:' + Math.round(dk * 100) + '%"></i></div></div>' +
      fragLine(seal, ui.sealPick && ui.sealPick.tier, 'sk-frag') +
      (lie && ui.sealPick ? sealDropHtml(ui.sealPick.zone, 'sk-drop') : '') + '</div></button>';
  }
  function sealPickHtml() {
    const sp = ui.sealPick;
    if (!sp) return '';
    const z = G.ZONES[sp.zone], T = G.sealTierDef(sp.tier);
    let cards = sealCardHtml(null, 0, T);
    sp.seals.forEach((s, i) => (cards += sealCardHtml(s, i + 1, T)));
    // 窄屏 / 触屏（B4a）：铺满页面正文的一层，头部固定，几张印并排，印的这一排是唯一的滚动区
    const cpt = compactUi(), por = portraitUi();
    // 横屏的窄屏 / 触屏（combo-ui）：四张印一屏放下，印这一排不再单独滚；屏幕实在太矮（667×320 这一类）放不下时，整块面板（.sp-box）兜底能滚。
    // 竖屏照旧：头部固定，印这一排（.sp-cards）滚
    const land = cpt && !por;
    return '<div class="seal-pick' + (cpt ? ' cpt' : '') + (por ? ' por' : '') + '"><div class="sp-box' + (land ? ' scroll" data-list data-scroll="seal-box' : '') + '">' +
      '<div class="sp-head"><div class="sec-title">' + G.TF('选印 · {zone} · 轮回 {n}', { zone: z.name, n: sp.tier }) + '</div>' +
      '<span class="sp-note">' + G.T('词缀越凶，掉落和经验越多。') + (touchOn() ? G.T('点一张印进区') : G.T('数字键 1–4 选择，Esc 返回')) + '</span>' +
      '<button type="button" tabindex="-1" class="btn sm" data-act="seal-cancel">' + G.T('返回') + '</button></div>' +
      '<div class="sp-cards' + (cpt && !land ? ' scroll" data-list data-scroll="seals' : '') + '">' + cards + '</div></div></div>';
  }
  function pickSeal(i) {
    const sp = ui.sealPick;
    if (!sp) return false;
    const seal = i > 0 ? sp.seals[i - 1] : null;
    if (i > 0 && !seal) return false;
    ui.sealPick = null;
    G.sfx('click');
    G.enterZone(sp.zone, sp.tier, seal, sp.area);
    close();
    return true;
  }

  // ============================================================
  // 地图页
  // ============================================================
  // 地图上的区域卡片（只在触屏下挂 data-tip）：长按看全部信息（区域、怪物等级、元素、简介、首领、解锁条件），手机上卡片太挤时也能看全
  function zoneTip(key) {
    const [zi, ti] = key.split(':').map(Number);
    const z = G.ZONES[zi];
    if (!z) return '';
    const S = G.save, boss = G.BOSSES[z.boss];
    const clearedAt = (q) => S.cleared[q.id] !== undefined && S.cleared[q.id] >= ti;
    const locked = zi > 0 && !clearedAt(G.ZONES[zi - 1]);
    const st = locked ? G.TF('先在本层级击败「{name}」的首领', { name: G.ZONES[zi - 1].name }) : clearedAt(z) ? G.T('本层级已通关') : G.T('还没通关');
    return (
      '<div class="tcard" style="--c:' + hexCss(z.accent) + '">' + tcHead('<span class="tc-glyph">' + (ZONE_GLYPH[z.id] || z.name[0]) + '</span>', z.name, (ZONE_ORD[zi] || '') + G.TF(' · 轮回层级 {n}', { n: ti })) +
      '<div class="tc-desc">' + G.TF('怪物等级 <b>{n}</b>', { n: z.level + ti * G.TIER_LEVELS }) + ' · <span style="color:' + G.TYPE_COLOR[z.elem] + '">' + G.TYPE_NAME[z.elem] + '</span></div>' +
      '<div class="tc-desc">' + z.desc + '</div>' +
      '<div class="tc-desc">' + G.TF('首领 <b>{name}</b>', { name: boss.name }) + (S.bossKills[z.boss] ? G.T(' · 曾击败') : '') + '</div>' +
      '<div class="tc-hint' + (locked ? ' dim' : '') + '">' + st + '</div></div>'
    );
  }

  // 第 i 个区域在层级 tier 上的状态（桌面卡片、触屏卡片、区域卡共用）
  function zoneState(i, tier) {
    const S = G.save, st = G.state, z = G.ZONES[i];
    const clearedAt = (q) => S.cleared[q.id] !== undefined && S.cleared[q.id] >= tier;
    // 主线（quest D2）：这一步要去的区域卡片上一个金色「主线」角标。关了「显示主线」不画
    const Q = S.quest, qs = Q && !Q.off && Q.n < G.QUEST_N ? G.QUEST[Q.n] : null;
    return {
      z,
      locked: i > 0 && !clearedAt(G.ZONES[i - 1]),
      cleared: clearedAt(z),
      here: st.zoneIdx === i && st.tier === tier && !st.pin, // 在余烛殿里时不算在哪个区域
      lvl: z.level + tier * G.TIER_LEVELS,
      boss: G.BOSSES[z.boss],
      quest: !!(qs && qs.zone && qs.zone === z.id),
    };
  }
  const zoneVars = (z) => '--fog:' + hexCss(z.fog) + ';--acc:' + hexCss(z.accent) + ';--path:' + hexCss(z.path) + ';--rock:' + hexCss(z.rock) + ';--sky:' + hexCss(z.sky);
  const zoneMeta = (s) => '<div class="z-meta"><span>' + G.TF('怪物等级 <b>{n}</b>', { n: s.lvl }) + '</span><span style="color:' + G.TYPE_COLOR[s.z.elem] + '">' + G.TYPE_NAME[s.z.elem] + '</span></div>';
  const zoneBoss = (s) => G.T('<div class="z-boss"><span>首领</span>') + '<b>' + s.boss.name + '</b>' + (G.save.bossKills[s.z.boss] ? G.T('<em>曾击败</em>') : '') + '</div>';
  const zoneLock = (i) => '<div class="z-lock">' + G.TF('先在本层级击败「{name}」的首领', { name: G.ZONES[i - 1].name }) + '</div>';
  const zoneEnter = (s, i) => '<button type="button" tabindex="-1" class="btn primary" data-act="enter" data-zone="' + i + '">' + (s.here ? G.T('重新进入') : G.T('进入')) + '</button>';
  // 余烛殿有几种烛芯在手里
  const pinFragN = () => G.FRAG_IDS.filter((id) => G.save.frags && G.save.frags[id] > 0).length;

  // ---------- 世界地图（map-big）：五个区域沿一条往下走的路排开，每个区域几个地点（G.areasOf），余烛殿在最底下 ----------
  // 地点的位置按区域写死（地图框的百分比），一个区域只有一片时用中间那个位置。底图是内联 SVG（区域一块配色的底 + 地貌纹样 + 连线），地点是按钮
  const WM_POS = {
    ash: [[10, 14], [22, 21], [34, 14]],
    frost: [[50, 22], [62, 29], [74, 23]],
    storm: [[86, 41], [74, 48], [62, 42]],
    abyss: [[45, 54], [33, 61], [21, 55]],
    rift: [[24, 74], [38, 80], [52, 74]],
  };
  const WM_PIN = [70, 78];
  // 区域名写在底的下沿外面的区域（p2-rift：坠星裂谷分成三片后底变高，名字写在上沿会压到烬渊深处的「余烬口」；
  // wm-bake：雷鸣遗迹写在上沿会压到霜骨沼泽的「骨脊湖」「冰湖」，挪到下沿，下面是空地）
  const WM_RNAME_BELOW = { storm: 1, rift: 1 };
  const wmMix = (a, b, k) => {
    const c = (sh) => Math.round(((a >> sh) & 255) * (1 - k) + ((b >> sh) & 255) * k);
    return (c(16) << 16) | (c(8) << 8) | c(0);
  };
  const wmPos = (z, a, n) => {
    const p = WM_POS[z.id] || [[50, 50], [50, 50], [50, 50]];
    return n === 1 ? p[1] : p[Math.min(a, p.length - 1)];
  };
  // 一个区域在地图上的位置：各地点 + 底的椭圆（地图框的百分比）。底图烘焙（tools/worldmap/bake.mjs）也用这一份，对得上
  // full：按 WM_POS 里预留的全部 3 个位置算（底图烘焙用：以后区域分片了底图不用重烘）；不带时按现在有几片算（SVG 的底）
  function wmRegion(z, full) {
    const list = G.areasOf(z), n = list.length, pts = list.map((_, a) => wmPos(z, a, n));
    const all = (full && WM_POS[z.id]) || pts, xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    return { pts, cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, rx: (Math.max(...xs) - Math.min(...xs)) / 2 + 9, ry: (Math.max(...ys) - Math.min(...ys)) / 2 + 9 };
  }
  const wmLayout = () => ({ regions: G.ZONES.map((z) => Object.assign({ id: z.id }, wmRegion(z, true), { all: WM_POS[z.id] })), pin: WM_PIN });
  // 一个地点的状态：去过（路标石亮）、能不能进（区域在这一层解锁了，第 1 片或去过的）、在不在这里
  function areaState(i, a, tier) {
    const s = zoneState(i, tier), z = s.z, list = G.areasOf(z), A = list[a], n = list.length;
    const lit = n === 1 ? !s.locked : !!(((G.save.wp && G.save.wp[z.id]) || 0) & (1 << a));
    const open = !s.locked && (a === 0 || lit);
    const here = s.here && (G.state.area | 0) === a;
    return { s, z, A, a, n, i, lit, open, here, boss: !!A.boss, lvl: s.lvl + (A.lv || 0) };
  }
  // 选中的地点（桌面右边的卡片；窄屏是 ui.zcard）：没选过时 = 当前所在 → 主线要去的区域的第 1 片 → 灰烬荒原第 1 片
  function wmDefaultKey(tier) {
    const st = G.state;
    if (st.zone && !st.pin && st.tier === tier) return st.zoneIdx + ':' + (st.area | 0);
    return '0:0';
  }
  // 区域的地貌纹样（不取随机数：按区域序号的固定小哈希摆）
  function wmPattern(z, cx, cy, rx, ry, k) {
    let out = '', h = 1234567 + k * 7919;
    const rnd = () => ((h = (h * 1103515245 + 12345) >>> 0) / 4294967296);
    const acc = hexCss(z.accent);
    for (let j = 0; j < 9; j++) {
      const x = cx + (rnd() * 2 - 1) * rx * 0.8, y = cy + (rnd() * 2 - 1) * ry * 0.7, l = 1.5 + rnd() * 2.5;
      if (z.id === 'ash') out += '<path d="M' + x.toFixed(1) + ' ' + y.toFixed(1) + ' q' + (l / 2).toFixed(1) + ' ' + (-l / 3).toFixed(1) + ' ' + l.toFixed(1) + ' 0" stroke="' + acc + '" stroke-opacity="0.55" fill="none" stroke-width="0.35"/>';
      else if (z.id === 'frost') out += '<path d="M' + x.toFixed(1) + ' ' + y.toFixed(1) + ' l' + (l / 2).toFixed(1) + ' ' + (l / 3).toFixed(1) + ' l' + (l / 3).toFixed(1) + ' ' + (-l / 2).toFixed(1) + '" stroke="#cfefff" stroke-opacity="0.45" fill="none" stroke-width="0.25"/>';
      else if (z.id === 'storm') out += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + l.toFixed(1) + '" height="' + (l * 0.6).toFixed(1) + '" stroke="' + acc + '" stroke-opacity="0.4" fill="none" stroke-width="0.25"/>';
      else if (z.id === 'abyss') out += '<path d="M' + x.toFixed(1) + ' ' + y.toFixed(1) + ' l' + (l / 3).toFixed(1) + ' ' + l.toFixed(1) + '" stroke="#ff6a2a" stroke-opacity="0.45" fill="none" stroke-width="0.3"/>';
      else out += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (l / 6).toFixed(2) + '" fill="' + acc + '" fill-opacity="0.6"/>';
    }
    return out;
  }
  function worldMapHtml(tier, cpt) {
    const S = G.save, Q = S.quest, qs = Q && !Q.off && Q.n < G.QUEST_N ? G.QUEST[Q.n] : null;
    const sel = cpt ? ui.zcard : ui.wsel || wmDefaultKey(tier);
    let svg = '', nodes = '', labels = '', prev = null;
    G.ZONES.forEach((z, i) => {
      const list = G.areasOf(z), n = list.length, s = zoneState(i, tier);
      const { pts, cx, cy, rx, ry } = wmRegion(z);
      svg += '<g class="wm-reg' + (s.locked ? ' locked' : '') + '"><ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="' + hexCss(wmMix(z.fog, z.path, 0.45)) + '" stroke="' + hexCss(z.accent) + '" stroke-opacity="0.5" stroke-width="0.35"/>' + wmPattern(z, cx, cy, rx, ry, i) + '</g>';
      // 连线：上一个区域的最后一片 → 这个区域的第 1 片，区域里一片接一片
      const line = (prev ? [prev] : []).concat(pts);
      if (line.length > 1) svg += '<polyline points="' + line.map((p) => p[0] + ',' + p[1]).join(' ') + '" class="wm-path' + (s.locked ? ' locked' : '') + '"/>';
      prev = pts[pts.length - 1];
      // 区域名写在底的上沿外面（不压地点）；只有一片的区域地点不再写一遍名字。
      // 区域名带一点区域的主题色（地点名是统一的米白）：缩到和地点名一样大时（卡片开着的窄排版）也分得出哪个是区域、哪个是地点
      labels += '<span class="wm-rname' + (s.locked ? ' locked' : '') + '" style="left:' + cx + '%;top:' + (WM_RNAME_BELOW[z.id] ? cy + ry + 1 : Math.max(0.5, cy - ry - 5)) + '%' + (s.locked ? '' : ';color:' + hexCss(wmMix(0xf0dcc0, z.accent, 0.6))) + '">' + z.name + (s.cleared ? G.T('<em>已通关</em>') : '') + '</span>';
      list.forEach((A, a) => {
        const st = areaState(i, a, tier), p = pts[a], key = i + ':' + a;
        const quest = !!(qs && qs.zone === z.id && ((qs.kind === 'in' && a === 0) || ((qs.kind === 'gate' || qs.kind === 'boss') && st.boss)));
        nodes +=
          '<button type="button" tabindex="-1" class="wm-node' + (st.lit ? ' lit' : '') + (st.open ? '' : ' shut') + (st.boss ? ' boss' : '') + (st.here ? ' here' : '') + (sel === key ? ' sel' : '') + (quest ? ' q-dot' : '') + '"' +
          ' data-act="wsel" data-key="' + key + '" style="left:' + p[0] + '%;top:' + p[1] + '%;' + zoneVars(z) + '"' + (touchOn() ? ' data-tip="zone:' + i + ':' + tier + '"' : quest ? ' data-tip="txt:' + G.T('主线要去这里') + '"' : '') + '>' +
          '<i class="wm-dot"></i>' + (n > 1 ? '<span class="wm-name">' + A.name + '</span>' : '') + '</button>';
      });
    });
    // 余烛殿：没开时地点不画，底图上那块殿的地形压成一片暗影（和没解锁的区域一样暗，不像缺了一个地点）
    if (!(G.pinOpen && G.pinOpen())) svg += '<defs><radialGradient id="wm-pinlk"><stop offset="0.55" stop-color="#0c0908" stop-opacity="0.72"/><stop offset="1" stop-color="#0c0908" stop-opacity="0"/></radialGradient></defs><ellipse class="wm-pinlock" cx="' + WM_PIN[0] + '" cy="' + WM_PIN[1] + '" rx="9.5" ry="13.5" fill="url(#wm-pinlk)"/>';
    if (G.pinOpen && G.pinOpen()) {
      svg += '<polyline points="' + prev[0] + ',' + prev[1] + ' ' + WM_PIN[0] + ',' + WM_PIN[1] + '" class="wm-path"/>';
      nodes += '<button type="button" tabindex="-1" class="wm-node pin lit' + (G.state.pin ? ' here' : '') + (sel === 'pin' ? ' sel' : '') + '" data-act="' + (cpt ? 'zone' : 'wsel') + '" data-' + (cpt ? 'zone' : 'key') + '="pin" style="left:' + WM_PIN[0] + '%;top:' + WM_PIN[1] + '%"><i class="wm-dot">' + G.T('烛', 'pin') + '</i><span class="wm-name">' + G.PINNACLE.name + '</span></button>';
    }
    // wm-focus：地图的内容（底图、区域、连线、地点）放在里面一层 .wm-in（平时铺满框）；窄屏 / 触屏时带上次收窄的量（重画以后从原来的大小过渡，不先跳回铺满），见 wmFocus
    const sq = cpt && ui.wmSq ? ' style="right:' + ui.wmSq[0] + 'px;bottom:' + ui.wmSq[1] + 'px"' : '';
    return '<div class="wmap"><div class="wm-in"' + sq + '><i class="wm-bgslot"></i><svg class="wm-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' + svg + '</svg>' + labels + nodes + '</div></div>';
  }
  // 世界地图的底图（assets/ui/worldmap.webp，tools/worldmap/bake.mjs 用游戏自己的地形俯拍拼成）：第一次打开地图才载，启动时不载。
  // 一张 <img> 反复用（地图页每次重画只把它挪进新的框里）；关掉面板 / 换到别的页时 src 换成 1×1 的 GIF，解码出来的那 6 MB 马上放掉（WebKit 不放就一直留着）
  const WM_BG = 'assets/ui/worldmap.webp';
  let wmBg = null;
  function wmBgMount() {
    const slot = el.body.querySelector('.wm-bgslot');
    if (!slot) return;
    if (!wmBg) {
      wmBg = document.createElement('img');
      wmBg.className = 'wm-bg';
      wmBg.alt = '';
      wmBg.decoding = 'async';
      wmBg.onload = () => wmBg.closest('.wmap') && wmBg.closest('.wmap').classList.add('has-bg');
    }
    if (wmBg.dataset.on !== '1') {
      wmBg.dataset.on = '1';
      wmBg.src = WM_BG;
    }
    slot.replaceWith(wmBg);
    if (wmBg.complete && wmBg.naturalWidth > 1) wmBg.closest('.wmap').classList.add('has-bg');
  }
  function wmBgFree() {
    if (!wmBg || wmBg.dataset.on !== '1') return;
    wmBg.dataset.on = '0';
    wmBg.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    if (wmBg.parentNode) wmBg.parentNode.removeChild(wmBg);
  }
  const wmBgState = () => ({ made: !!wmBg, on: !!wmBg && wmBg.dataset.on === '1', src: wmBg ? wmBg.src.slice(0, 40) : '', w: wmBg ? wmBg.naturalWidth : 0, inDom: !!(wmBg && wmBg.isConnected) });
  // 选中地点的卡片内容（桌面右侧 / 窄屏的区域卡共用）
  function areaCard(key, tier) {
    const [i, a] = String(key).split(':').map(Number), z = G.ZONES[i];
    if (!z) return null;
    const list = G.areasOf(z);
    if (!(a >= 0 && a < list.length)) return null;
    const st = areaState(i, a, tier), s = st.s, n = st.n;
    const kind = (n > 1 ? G.TF('{zone} · 第 {a} / {n} 片', { zone: z.name, a: a + 1, n }) : ZONE_ORD[i] || '') + G.TF(' · 轮回 {n}', { n: tier }) + (st.here ? G.T(' · 当前所在') : '');
    const meta = '<div class="z-meta"><span>' + G.TF('怪物等级 <b>{n}</b>', { n: st.lvl }) + '</span><span style="color:' + G.TYPE_COLOR[z.elem] + '">' + G.TYPE_NAME[z.elem] + '</span></div>';
    const what = st.boss ? zoneBoss(s) : G.T('<div class="z-boss"><span>出口</span><b>守关的小首领</b><em>') + (st.lit && list[a + 1] && areaState(i, a + 1, tier).lit ? G.T('出口已开') : G.T('打倒它出口才开')) + '</em></div>';
    const status = s.locked ? '' : st.lit ? G.T('路标石已点亮，可以传送') : a === 0 ? G.TF('从这里进入{zone}', { zone: z.name }) : G.T('还没到过');
    const btn = s.locked ? zoneLock(i) : st.open ? '<button type="button" tabindex="-1" class="btn primary" data-act="enter" data-zone="' + i + '" data-area="' + a + '">' + (st.here ? G.T('重新进入') : st.lit && a > 0 ? G.T('传送') : G.T('进入')) + '</button>' : '<div class="z-lock">' + G.TF('先打通「{name}」的出口', { name: list[a - 1].name }) + '</div>';
    return {
      head: '<span class="zs-g" style="' + zoneVars(z) + '">' + (ZONE_GLYPH[z.id] || z.name[0]) + '</span><div class="sh-ttl"><div class="sh-name">' + (n > 1 ? st.A.name : z.name) + '</div><div class="sh-kind">' + kind + '</div></div>',
      body: '<div class="zs-in">' + meta + '<div class="z-desc">' + z.desc + '</div>' + what + (status ? '<div class="zs-st">' + status + (s.quest ? G.T(' · 主线要去这里') : '') + '</div>' : '') + '</div>',
      acts: btn, z,
    };
  }

  // 区域卡（窄屏 / 触屏，B4a）：点区域卡片从右侧滑出（竖屏从底部升起），里面是区域的全部信息和「进入」；余烛殿的卡片里是烛芯、层级和「点燃」
  function zoneSheet(tier) {
    const k = ui.zcard;
    if (k === null || k === undefined) return '';
    if (k === 'pin') {
      if (!G.pinOpen || !G.pinOpen()) return (ui.zcard = null), '';
      const S = G.save, PN = G.PIN, ready = G.pinReady();
      const t = (ui.pinTier = G.clamp(ui.pinTier || PN.minTier, PN.minTier, S.maxTier));
      const kills = (S.pinnacle && S.pinnacle.kills) || 0;
      let slots = '', tiers = '';
      for (const id of G.FRAG_IDS) {
        const f = G.FRAGS[id], n = (S.frags && S.frags[id]) || 0;
        slots += '<div class="pn-slot' + (n ? ' ok' : '') + '" data-tip="frag:' + id + '" style="--c:' + f.color + '">' + ibox(IC.frag(id), 'curb') + '<span>' + f.name + '</span><b>' + n + '</b></div>';
      }
      for (let j = PN.minTier; j <= S.maxTier; j++) tiers += '<button type="button" tabindex="-1" class="tier' + (j === t ? ' on' : '') + '" data-act="pin-tier" data-tier="' + j + '">' + j + '</button>';
      return sheetHtml({
        cls: 'zs pin' + (ready ? ' ready' : ''),
        rc: '#b08650',
        head: '<span class="zs-g pn">' + G.T('烛', 'pin') + '</span><div class="sh-ttl"><div class="sh-name">' + G.PINNACLE.name + '</div><div class="sh-kind">' + G.TF('首领 {name}', { name: G.BOSSES.snuffer.name }) + (S.bossKills.snuffer ? G.TF(' · 已击败 {n} 次', { n: kills }) : '') + (G.state.pin ? G.T(' · 当前所在') : '') + '</div></div>',
        body:
          '<div class="zs-in"><div class="pn-desc">' + G.PINNACLE.desc + G.TF('四种烛芯各献 1 个进场；倒下 {n} 次失败，退还 {k} 个。', { n: G.PIN_LIVES, k: G.PIN_REFUND }) + '</div>' +
          '<div class="pn-slots">' + slots + '</div>' +
          '<div class="pn-row"><span class="pn-k">' + G.T('层级') + '</span><div class="tiers">' + tiers + '</div><span class="pn-lv">' + G.TF('首领等级 <b>{n}</b>', { n: G.pinLevel(t) }) + '</span></div>' +
          (ready ? '' : '<div class="pn-need">' + G.TF('四种烛芯各需 1 个：轮回 {t} 起的首领和异兆会掉（{rates}），拾烬客 2 换 1', { t: G.FRAG_DROP.minTier, rates: fragRates() }) + '</div>') +
          (ui.pinMsg ? '<div class="pn-need bad">' + esc(ui.pinMsg) + '</div>' : '') + '</div>',
        acts: '<button type="button" tabindex="-1" class="btn primary pn-go" data-act="pin-light"' + (ready ? '' : ' disabled') + '>' + G.T('点燃') + '</button>',
      });
    }
    if (String(k).indexOf(':') > 0) {
      const c = areaCard(k, tier);
      if (!c) return (ui.zcard = null), '';
      return sheetHtml({ cls: 'zs', rc: hexCss(c.z.accent), head: c.head, body: c.body, acts: c.acts });
    }
    const i = +k, s = zoneState(i, tier), z = s.z;
    if (!z) return (ui.zcard = null), '';
    const st = s.locked ? '' : s.cleared ? G.T('本层级已通关') : G.T('还没通关');
    return sheetHtml({
      cls: 'zs',
      rc: hexCss(z.accent),
      head: '<span class="zs-g" style="' + zoneVars(z) + '">' + (ZONE_GLYPH[z.id] || z.name[0]) + '</span><div class="sh-ttl"><div class="sh-name">' + z.name + '</div><div class="sh-kind">' + (ZONE_ORD[i] || '') + G.TF(' · 轮回 {n}', { n: tier }) + (s.here ? G.T(' · 当前所在') : '') + '</div></div>',
      body: '<div class="zs-in">' + zoneMeta(s) + '<div class="z-desc">' + z.desc + '</div>' + zoneBoss(s) + (st ? '<div class="zs-st">' + st + (s.quest ? G.T(' · 主线要去这里') : '') + '</div>' : '') + '</div>',
      acts: s.locked ? zoneLock(i) : zoneEnter(s, i),
    });
  }

  function renderMap() {
    const S = G.save;
    const st = G.state;
    const tier = (ui.mapTier = G.clamp(ui.mapTier, 0, S.maxTier));
    const cpt = compactUi(), por = portraitUi();
    const ine = ui.sealPick ? ' inert' : ''; // 择印那一层盖着时，下面的地图点不到（.map-in 是 display: contents，不影响排法）
    // 主线（quest D2）：第 11 步（进轮回层级 1）在层级「1」的按钮上点一个金点。关了「显示主线」不画
    const Q = S.quest, qOn = !!(Q && !Q.off && Q.n < G.QUEST_N), qs = qOn ? G.QUEST[Q.n] : null;
    const qTier = !!(qs && qs.kind === 'tier');

    let tiers = '';
    for (let t = 0; t <= S.maxTier; t++) {
      tiers += '<button type="button" tabindex="-1" class="tier' + (t === tier ? ' on' : '') + (qTier && t === 1 ? ' q-dot' : '') + '" data-act="tier" data-tier="' + t + '"' + (qTier && t === 1 ? ' data-tip="txt:' + G.T('主线：进轮回层级 1') + '"' : '') + '>' + t + '</button>';
    }
    const run = st.run && st.run.seal;
    // 本次进区的印（层级 ≥ 1 才有）：一行。图例在 [?] 里
    const sealNow = S.maxTier >= 1
      ? '<div class="seal-now"><span class="sn-k">' + G.T('本次进区') + '</span>' +
        (run ? '<b class="sn-name g' + run.g + '">' + G.sealName(run) + '</b>' + sealChips(run, 'map') + '<span class="sn-rw">' + sealRewardText(run.W) + '</span>' : G.T('<b class="sn-name plain">素印</b><span class="sn-rw">没有词缀</span>')) + '</div>'
      : '';

    if (!cpt) {
      // 桌面（map-big）：层级 + 世界地图（左）+ 选中地点的卡片（右，余烛殿选中时是点燃的那一块）。拾取、画质、删除角色挪进了设置
      const key = ui.wsel || wmDefaultKey(tier);
      let side = '';
      if (key === 'pin' && G.pinOpen && G.pinOpen()) side = pinNodeHtml();
      else {
        const c = areaCard(key === 'pin' ? wmDefaultKey(tier) : key, tier) || areaCard('0:0', tier);
        side = '<div class="wm-card zs" style="' + zoneVars(c.z) + '"><div class="sh-head">' + c.head + '</div>' + c.body + '<div class="act-row">' + c.acts + '</div></div>';
      }
      el.body.innerHTML =
        '<div class="map wide">' +
        '<div class="map-in"' + ine + '>' +
        '<div class="map-top"><div class="sec-title">' + G.T('轮回层级') + '</div>' +
        '<div class="tier-row"><div class="tiers">' + tiers + '</div>' +
        '<div class="tier-note">' + G.TF('每高一层，怪物等级 +{n}，物品等级随之提高。', { n: G.TIER_LEVELS }) +
        (S.maxTier === 0 ? G.T('击败最后一个区域的首领后开启下一层。') : G.T('在最高层级击败最后一个区域的首领开启下一层。')) + '</div></div>' +
        sealNow + '</div>' +
        '<div class="wm-wrap">' + worldMapHtml(tier, false) + '<div class="wm-side">' + side + '</div></div>' +
        pageNote('map', '') +
        '</div>' +
        sealPickHtml() +
        '</div>' + popHtml();
      wmBgMount();
      return;
    }
    // 窄屏 / 触屏：层级一行 + 世界地图（铺满）；点地点出区域卡（右侧滑出 / 竖屏底部升起），余烛殿的卡照旧
    if (ui.sealPick) ui.zcard = null;
    el.body.innerHTML =
      '<div class="map cpt' + (por ? ' por' : '') + '">' +
      '<div class="map-in"' + ine + '>' +
      '<div class="map-bar"><span class="mb-k">' + G.T('轮回') + '</span><div class="tiers">' + tiers + '</div>' + sealNow + (por ? helpBtn('in-page') : '') + '</div>' +
      worldMapHtml(tier, true) +
      pageNote('map', '') +
      '</div>' +
      sealPickHtml() +
      '</div>' + zoneSheet(tier) + popHtml();
    wmBgMount();
    wmFocus();
  }
  // wm-focus / wm-all：窄屏 / 触屏的区域卡停在地图的一边（横屏在右边、竖屏在下边），会盖住那一侧的地点。卡片开着时，地图的内容那一层（.wm-in）
  // 从卡片那边收窄到刚好让**每个**地点（连名字）都露在卡片外、点得到：开着卡片直接点别的地点就换卡片，不用先收起。地点按百分比摆，跟着收拢，
  // 不会被挤出框外；收多少只看排版和卡片的边、和选了哪个地点无关（横屏卡片整高，换地点时地图不动；竖屏卡片高矮跟内容走，地图跟着卡片上沿）；关掉卡片放回铺满。
  // 框和别处的排版不动；桌面（地图和卡片并排）不走这里。量的是排版坐标（offsetLeft / offsetTop，不受旋转横屏的整体旋转影响）
  // 字太挤时一级级收（触屏字号不低于 11px）：tight = 区域名缩到 11px、字距收紧，tight2 = 再去掉区域名后面的「已通关」小字（地点亮着已经看得出来），
  // below = 再把地点名从点的右边挪到点的下面（竖屏窄排版本来就这么放）；下面还挤的名字一个个挑空着的位置：上面（.nm-up）、左边（.nm-left）或右边（.nm-right，横屏、不碰卡片时）；
  // 挑不到空位的名字先试着挪开挡路的那一个名字（wm-names）；还放不下才先不显示（.nm-hide；点一下卡片标题里就是它的名字。现在的地点和尺寸里不会出现，667×320 也都放得下）。
  // 卡片关着时（wm-bake）：只挪压到别的东西的地点名（默认的位置 → 下面 / 上面 / 左边，.nm-below / .nm-up / .nm-left），不收窄、不缩字、不藏名字
  const WM_TIGHT = ['', 'tight', 'tight tight2', 'tight tight2 below'];
  let wmFocusInfo = null;
  function wmFocus() {
    const map = el.body.querySelector('.map.cpt .wmap'), inner = map && map.querySelector('.wm-in');
    if (!inner) return;
    const sh = el.body.querySelector('.sheet.dock.zs');
    const k = ui.zcard;
    let sr = 0, sb = 0, lv = 0;
    wmFocusInfo = null;
    map.classList.remove('tight', 'tight2', 'below');
    for (const n of map.querySelectorAll('.wm-node.nm-below, .wm-node.nm-up, .wm-node.nm-left, .wm-node.nm-right, .wm-node.nm-hide')) n.classList.remove('nm-below', 'nm-up', 'nm-left', 'nm-right', 'nm-hide');
    if (sh && k !== null && k !== undefined) {
      const off = (e) => {
        let x = 0, y = 0;
        for (let n = e; n; n = n.offsetParent) (x += n.offsetLeft), (y += n.offsetTop);
        return [x, y];
      };
      const W = map.clientWidth, H = map.clientHeight, m = off(map), s = off(sh), PAD = 8;
      const side = sh.classList.contains('side'), por = !!map.closest('.por');
      // 没被盖住的那块：卡片左边（横屏）/ 上边（竖屏）以内
      const vis = side ? Math.min(W, s[0] - m[0] - map.clientLeft) : Math.min(H, s[1] - m[1] - map.clientTop);
      const full = side ? W : H;
      let g = null;
      if (vis > 0) {
        // 卡片关着（铺满、原来的字号）时就已经叠着的不算：那是原来的排版，这里只管收窄带来的
        const base = new Set(wmFit(inner, side, por, W, H, 0, PAD, false).clash.map((c) => c.s));
        for (lv = 0; lv < WM_TIGHT.length; lv++) {
          if (lv) map.classList.add(...WM_TIGHT[lv].split(' '));
          g = wmFit(inner, side, por, W, H, vis, PAD, lv === 3, base);
          g.clash = g.clash.filter((c) => !base.has(c.s));
          if (!g.clash.length) break;
        }
        if (g && g.place) for (const [n, pos] of g.place) n.classList.add('nm-' + pos);
      }
      if (lv === WM_TIGHT.length) lv--; // 收到最紧还挤：留在最紧的一级（测试会报出来）
      const fit = g ? g.fit : full;
      if (fit < full) {
        if (side) sr = Math.round(full - fit);
        else sb = Math.round(full - fit);
      }
      wmFocusInfo = { k, side, vis, full, worst: g && g.worst, clash: g && g.clash.length ? g.clash.map((c) => c.s) : null, tight: lv, up: map.querySelectorAll('.wm-node.nm-up').length, right: map.querySelectorAll('.wm-node.nm-right').length, hide: map.querySelectorAll('.wm-node.nm-hide').length, sr, sb };
    } else {
      // 卡片关着：铺满、原来的字号；压到区域名 / 别的地点的名字挑个空位（667×320 一类小屏上区域名贴着框的上沿，第一个地点的名字会顶上去）
      const por = !!map.closest('.por');
      const g0 = wmFit(inner, true, por, map.clientWidth, map.clientHeight, 0, 8, false, null, true);
      if (g0.place) for (const [n, pos] of g0.place) n.classList.add('nm-' + pos);
      wmFocusInfo = { k: null, closed: true, moved: g0.place ? g0.place.size : 0, clash: g0.clash.length ? g0.clash.map((c) => c.s) : null };
    }
    ui.wmSq = sr || sb ? [sr, sb] : null;
    inner.style.right = sr + 'px';
    inner.style.bottom = sb + 'px';
    map.classList.toggle('squeezed', !!(sr || sb));
  }
  // 按现在的字号算：收窄到多少（fit：.wm-in 收窄后的宽 / 高）才能让每个地点、名字、区域名都落在卡片外；收窄以后的排版里有没有东西叠在一起或被裁（clash）。
  // 地点、区域名按百分比摆在 .wm-in 里，名字和区域名的大小是固定像素，所以收窄以后的位置直接算得出来，不用等过渡放完再量。
  // vis = 0：不收窄、只列出铺满时叠在一起的（当底数）；below：地点名默认在点的下面，挤的名字再挑上面 / 右边（返回 place：地点 → 'up' | 'right'），
  // base 里的（卡片关着时本来就叠着的）不算挤
  // place0（卡片关着）：不收窄，只给压到别的东西的名字挑位置，从默认的位置（横屏点的右边、竖屏点的下面）开始挑
  function wmFit(inner, side, por, W, H, vis, PAD, below, base, place0) {
    const full = side ? W : H, items = [];
    for (const n of inner.querySelectorAll('.wm-node')) {
      const nm = n.querySelector('.wm-name');
      items.push({ o: n, fx: parseFloat(n.style.left) / 100, fy: parseFloat(n.style.top) / 100, kind: 'dot', w: 24, h: 24 });
      if (nm) items.push({ o: n, fx: parseFloat(n.style.left) / 100, fy: parseFloat(n.style.top) / 100, kind: 'name', w: nm.offsetWidth, h: nm.offsetHeight });
    }
    for (const l of inner.querySelectorAll('.wm-rname')) items.push({ o: l, fx: parseFloat(l.style.left) / 100, fy: parseFloat(l.style.top) / 100, kind: 'reg', w: l.offsetWidth, h: l.offsetHeight });
    // 每一项在 .wm-in 里的框（iw × ih 是收窄以后的大小）
    const box = (it, iw, ih) => {
      const x = it.fx * iw, y = it.fy * ih;
      if (it.kind === 'dot') return [x - 12, y - 12, x + 12, y + 12];
      if (it.kind === 'reg') return [x - it.w / 2, y, x + it.w / 2, y + it.h];
      const pos = it.pos || (por || below ? 'below' : 'right');
      // 上下离点心 13px；below 一级名字的行高收到 12px（框矮 4px）、框往外挪 2px（CSS 37px），字还在原来的地方
      const O = below ? 15 : 13;
      if (pos === 'up') return [x - it.w / 2, y - O - it.h, x + it.w / 2, y - O];
      if (pos === 'below') return [x - it.w / 2, y + O, x + it.w / 2, y + O + it.h];
      if (pos === 'left') return [x - 14 - it.w, y - it.h / 2, x - 14, y + it.h / 2];
      return [x + 14, y - it.h / 2, x + 14 + it.w, y + it.h / 2];
    };
    // 往卡片那边最远伸到哪：x0 + fit × f ≤ vis − PAD，f 是这一项的百分比位置，x0 是它往卡片那边伸出去的像素
    let fit = full, worst = null;
    if (vis > 0)
      for (const it of items) {
        const f = side ? it.fx : it.fy;
        if (!(f > 0)) continue;
        const b = box(it, side ? 1 : W, side ? H : 1), ext = side ? b[2] - it.fx : b[3] - it.fy;
        const lim = (vis - PAD - ext) / f;
        if (lim < fit) (fit = lim), (worst = it.o.dataset.key || it.o.dataset.zone || it.o.textContent);
      }
    if (vis > 0) fit = Math.max(Math.min(full, vis) * 0.5, Math.min(full, fit)); // 最多收到一半（不把整张图挤成一条）
    const lim = vis > 0 ? vis : Infinity;
    const iw = side ? fit : W, ih = side ? H : fit;
    const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
    const id = (it) => it.kind + ' ' + (it.o.dataset.key || it.o.dataset.zone || it.o.textContent.replace(G.T('已通关'), ''));
    // 挤的名字一个个挑位置：下面 → 上面 → 左边 → 右边（右边只在横屏、而且不伸进卡片 / 框外时），挑第一个不和别的东西叠、不出框的；
    // 都不行：先试着挪开挡路的那一个名字（见下），还不行名字先不显示
    let place = null;
    if ((below && vis > 0) || place0) {
      place = new Map();
      // 名字放在现在挑的位置上时挡着它的东西（出框 / 伸进卡片返回 null）；还没挑位置的名字、藏起来的、卡片关着时本来就叠着的不算
      const blockers = (it) => {
        const b = box(it, iw, ih);
        if (b[0] < 0 || b[1] < 0 || b[2] > Math.min(iw, side ? lim : iw) || b[3] > Math.min(ih, side ? ih : lim)) return null;
        const out = [];
        for (const o of items) {
          if (o === it || o.o === it.o || o.pos === 'hide' || (o.kind === 'name' && o.pos === undefined)) continue;
          if (!hit(b, box(o, iw, ih))) continue;
          if (base && base.has(id(it) + ' × ' + id(o)) || (base && base.has(id(o) + ' × ' + id(it)))) continue;
          out.push(o);
        }
        return out;
      };
      const free = (it) => {
        const bl = blockers(it);
        return !!bl && !bl.length;
      };
      const def = por || below ? 'below' : 'right';
      const order = place0 ? (por ? ['below', 'up', 'left'] : ['right', 'below', 'up', 'left']) : por ? ['below', 'up', 'left'] : ['below', 'up', 'left', 'right'];
      for (const it of items) {
        if (it.kind !== 'name') continue;
        let pick = null;
        for (const pos of order) {
          it.pos = pos;
          if (free(it)) {
            pick = pos;
            break;
          }
        }
        it.pos = pick || (place0 ? def : 'hide'); // 哪儿都放不下：名字先不显示（选中的那个，卡片标题里就是它的名字）；卡片关着时留在原处
      }
      // wm-names：放不下的名字再试一次——它的某个位置只被**一个**已经放好的名字挡着、那个名字能挪到它别的空位上，就挪开它、占这个位置。
      // 只挪一层（不连锁），按地点的顺序、位置的先后试，结果固定（667×320 上中间一排的四个名字原来全藏，这样都放得下）
      if (!place0)
        for (const it of items) {
          if (it.kind !== 'name' || it.pos !== 'hide') continue;
          let done = false;
          for (const pos of order) {
            it.pos = pos;
            const bl = blockers(it);
            if (!bl || bl.length !== 1 || bl[0].kind !== 'name') continue;
            const o = bl[0], was = o.pos;
            for (const q of order) {
              if (q === was) continue;
              o.pos = q;
              if (free(o) && free(it)) {
                done = true;
                break;
              }
            }
            if (done) break;
            o.pos = was;
          }
          if (!done) it.pos = 'hide';
        }
      for (const it of items) if (it.kind === 'name' && it.pos !== def) place.set(it.o, it.pos);
    }
    const bs = items.map((it) => (it.pos === 'hide' ? [-1e6, -1e6, -1e6, -1e6] : box(it, iw, ih)));
    const clash = [];
    for (let i = 0; i < items.length; i++) {
      const b = bs[i];
      const nm = (...xs) => xs.filter((x) => x.kind === 'name').map((x) => x.o);
      if (items[i].pos === 'hide') continue;
      if (b[0] < 0 || b[1] < 0 || b[2] > Math.min(iw, side ? lim : iw) || b[3] > Math.min(ih, side ? ih : lim)) clash.push({ s: 'clip ' + id(items[i]), names: nm(items[i]) });
      for (let j = i + 1; j < items.length; j++) if (items[j].o !== items[i].o && hit(b, bs[j])) clash.push({ s: id(items[i]) + ' × ' + id(items[j]), names: nm(items[i], items[j]) });
    }
    return { fit, worst, clash, place };
  }

  // ============================================================
  // 帮助页
  // ============================================================
  // 普通物品的处理方式：manual 手动拾取 / auto 自动拾取 / scrap 走过就分解
  function normMode() {
    const o = G.save.opts;
    return o.autoSalvage ? 'scrap' : o.autoWhite ? 'auto' : 'manual';
  }

  // 帮助页的召唤一节：召唤技能、集火、召唤物辅助宝石（宝石名单从数据里取，数据改了这里跟着变）
  function helpSummon() {
    const name = (id, fb) => (G.SKILLS[id] ? G.SKILLS[id].name : fb);
    const sups = Object.keys(G.SUPPORTS).filter((id) => {
      const sp = G.SUPPORTS[id];
      return sp.req && sp.req.length === 1 && sp.req[0] === 'minion';
    });
    const gems = sups.map((id) => '<div class="hc" style="--c:' + IC.supColor(id) + '">' + IC.sup(id) + '<b>' + G.SUPPORTS[id].name + '</b><span>' + G.SUPPORTS[id].desc + '</span></div>').join('');
    const blocked = ['echo', 'leech', 'pierce', 'chain'].filter((id) => G.SUPPORTS[id]).map((id) => G.SUPPORTS[id].name);
    return (
      G.T('<div class="sec-title">召唤与集火</div>') +
      G.T('<p>召唤技能的按键开关<b class="c-ally">自动召唤</b>（技能卡上也能切换）：没到上限、魔力够时自动补，魔力不够暂停（以血为引时低于四成生命不补）。') + (touchOn() ? G.T('从技能键拖出去松手，在准星处手动召唤。') : G.T('按住 <kbd>Shift</kbd> 再按键，在准星处手动召唤。')) + '</p>' +
      G.TF('<p><b class="c-ally">{thrall}</b>满了再召唤会替换伤得最重的那具；<b class="c-ally">{colossus}</b>只有一尊，会<b>嘲讽</b>周围的敌人（含首领）。</p>', { thrall: name('thrall', G.T('烬骸仆从')), colossus: name('colossus', G.T('石誓守像')) }) +
      G.TF('<p><b class="c-ally">{pyre}</b>是清怪主力：在后排掷火弹、攒<b>焰蓄</b>放大招，很脆。上限 2 位，只有镶在它身上的群聚能多唤一位；多重投射让它分头掷；拿杖或魂幡时继承更多武器伤害。</p>', { pyre: name('pyre', G.T('焚骨祭司')) }) +
      G.T('<p>召唤物优先<b>集火</b>你<b>亲手打中</b>的敌人。仆从最多缠住两只怪、守像四只。</p>') +
      G.T('<p>你的伤害属性里，召唤物<b>只吃不分类型的「伤害提高」</b>；其余随角色等级、「召唤物」属性和辅助成长；<b class="c-ally">统御</b>外圈天赋让它们<b>继承武器伤害、护甲与抗性、装备生命</b>。</p>') +
      (gems ? '<div class="hc-list">' + gems + '</div>' : '') +
      G.T('<p>通用辅助也能镶：迅捷、注入、蛮力、致命、震慑、蚀染作用于召唤物，扩域放大守像砸地和祭司火弹。') + (blocked.length ? G.TF('{list}镶不上召唤技能。', { list: G.list(blocked) }) : '') + '</p>'
    );
  }

  // 帮助页的元素异常值一节（数值从 G.BUILDUP 取，数据改了这里跟着变）
  function helpBuildUp() {
    const B = G.BUILDUP;
    const c = (t, txt) => '<b style="color:' + G.TYPE_COLOR[t] + '">' + txt + '</b>';
    const pc = (v) => Math.round(v * 100) + '%';
    return (
      G.T('<div class="sec-title">元素异常值</div>') +
      G.TF('<p>每个敌人有{fire}、{cold}、{light}三条<b>异常值</b>（血条下三小段），灌满分别触发爆燃、冻结、感电。命中时按元素伤害灌入：普通敌人受到其生命 {th} 的火焰伤害灌满，精英 {thE}，首领最慢且越打越难。累积速度：{rl}、{rc}、{rf}。几秒不受该元素伤害就回落。</p>', {
        fire: c('fire', G.T('火焰')), cold: c('cold', G.T('冰霜')), light: c('light', G.T('闪电')), th: pc(B.th), thE: pc(B.thElite),
        rl: c('light', G.TF('闪电 ×{r}', { r: B.rate.light })), rc: c('cold', G.TF('冰霜 ×{r}', { r: B.rate.cold })), rf: c('fire', G.TF('火焰 ×{r}', { r: B.rate.fire })),
      }) +
      G.TF('<p>{h}：冻住 {f} 秒（精英 {fe} 秒）。首领改为 {bc} 秒重度冰缓，移动和出手慢 {bs}。未满时也有冰缓：挨一下冰就慢 {cm}，越满越慢，最多 {c}（精英 {cme}～{ce}，首领 {cmb}～{cb}）。</p>', {
        h: c('cold', G.T('冰霜 → 冻结')), f: B.freeze, fe: B.freezeElite, bc: B.bossChill, bs: pc(B.bossSlow), cm: pc(B.chillMin), c: pc(B.chill),
        cme: pc(B.chillMinElite), ce: pc(B.chillElite), cmb: pc(B.chillMinBoss), cb: pc(B.chillBoss),
      }) +
      G.TF('<p>{h}：炸伤周围 {r} 米内的敌人，伤害{dmg}，吃异常累积速度加成（有上限）。爆炸不再引发爆燃。</p>', {
        h: c('fire', G.T('火焰 → 爆燃')), r: B.blastR, dmg: B.blast === 1 ? G.T('为灌满期间你平均一击的火焰伤害') : G.TF('为灌满期间平均一击火焰伤害的 {p}', { p: pc(B.blast) }),
      }) +
      G.TF('<p>{h}：{s} 秒内它每挨一下，射出至多 {n} 道电弧打向最近的其他敌人，每道为该击伤害的 {p}；身边没有别的敌人时打回它自己。电弧不再引发电弧。</p>', {
        h: c('light', G.T('闪电 → 感电')), s: B.shock, n: B.shockN, p: pc(B.bolt),
      }) +
      G.TF('<p><b>死亡时的异常</b>：死时某条过了中间的刻度（{p} 以上；正冻着算冰霜、正感电算闪电），在尸体处再触发一次：{cb}（同爆燃）、{oc}（向最近 {n} 个敌人各射一道电弧，每道为平均一击闪电伤害的 {bp}）、{sh}（给 {r} 米内的敌人灌一截冰霜异常值）。一串最多连 {g} 层。</p>', {
        p: pc(B.deathMin), cb: c('fire', G.T('尸爆')), oc: c('light', G.T('放电')), n: B.deathBoltN, bp: pc(B.deathBolt), sh: c('cold', G.T('碎冰')), r: B.shatterR, g: B.deathGen,
      }) +
      G.T('<p><b>异常累积速度</b>（蚀染、侵蚀、元素使）让异常值涨得更快。物理伤害不累积异常值，它削架势。</p>') +
      G.TF('<p><b>流血</b>（放血、开刃）：带流血的物理命中给敌人叠一层，{d} 秒内再造成这一击物理伤害的一部分（放血 {a}%，开刃 {b}%）。每个敌人最多 {cap} 层（血条右下的暗红小格），满了顶掉最弱的一层。流血不算命中，不引发电弧、不汲生。</p>', {
        d: G.BLEED.dur, a: G.SKILLS.rend.bleed, b: G.SUPPORTS.serrate.eff.bleed, cap: G.BLEED.cap,
      }) +
      G.TF('<p>{v}伤害有自己的一条（第四段），满了就{ab}：小怪定住 {b} 秒（精英 {be} 秒），并被拽向 {r} 米内最近的黑洞，没有就拽向怪群中心；首领改为 {bb} 秒减速 {bs}%。正被渊缚或混沌过半的敌人死时{as}：把身边的小怪往里拽（无伤害）。混沌伤害吃火焰、冰霜、闪电伤害提高的总和，不吃「元素过载」。</p>', {
        v: c('chaos', G.T('混沌')), ab: c('chaos', G.T('渊缚')), b: B.bind, be: B.bindElite, r: B.bindR, bb: B.bossBind, bs: Math.round(B.bossBindSlow * 100), as: c('chaos', G.T('渊陷')),
      })
    );
  }

  // 帮助页的武器一节：攻击技能吃武器伤害、武器技在 R 上；各种武器的攻速、隐含属性与武器技从数据里取
  function helpWeapons() {
    const atk = Object.keys(G.SKILLS).filter((id) => {
      const sk = G.SKILLS[id];
      return !isWSkill(id) && sk.tags.indexOf('attack') >= 0 && sk.kind !== 'summon';
    }).map((id) => G.SKILLS[id].name);
    const F = G.FISTS || { min: 2, max: 4 };
    const gl = G.ATTACK_GEM_LVL ? +(G.ATTACK_GEM_LVL * 100).toFixed(1) : 1.5;
    const rows = (G.BASES.weapon || []).map((b, bi) => {
      const wid = b.wskill && G.SKILLS[b.wskill] ? b.wskill : null;
      const sk = wid ? G.SKILLS[wid] : null;
      let imp = '';
      if (b.imp) {
        const lo = G.fmtStat(b.imp.stat, b.imp.lo);
        imp = b.imp.lo === b.imp.hi || b.imp.fixed ? lo : lo.replace(String(b.imp.lo), b.imp.lo + '–' + b.imp.hi);
        // 附带的第二条隐含属性（魂幡：召唤物生命）
        const a = b.imp.also;
        if (a && a.stat && a.k > 0) {
          const alo = Math.max(1, Math.round(b.imp.lo * a.k));
          const ahi = Math.max(1, Math.round(b.imp.hi * a.k));
          const t = G.fmtStat(a.stat, alo);
          imp += G.T('，') + (alo === ahi ? t : t.replace(String(alo), alo + '–' + ahi));
        }
      }
      const bits = [];
      if (b.aps) bits.push(G.TF('每秒攻击 {n}', { n: b.aps.toFixed(2) }));
      if (b.caster) bits.push(G.T('施法武器，武器伤害低'));
      if (b.ranged) bits.push(b.ranged === 'gun' ? G.T('枪械 · 热度') : G.T('弓 · 专注'));
      if (b.hands === 2) bits.push(G.T('双手'));
      if (imp) bits.push(esc(imp));
      return (
        '<div class="hc hw" style="--c:' + (sk ? sk.color : '#c9b48e') + '">' + IC.html('it-weapon-' + bi + '-0') + '<b>' + wTypeName(bi) + '</b>' +
        '<span>' + bits.join(' · ') + (G.SKILLS['basic_' + b.type] ? G.TF('<br><em>右键「{n}」</em>', { n: G.SKILLS['basic_' + b.type].name }) + G.SKILLS['basic_' + b.type].desc : '') +
        (sk ? G.TF('<br><em>{kind}「{n}」</em>', { kind: sk.rgauge ? (b.ranged === 'gun' ? G.T('热度技') : G.T('专注技')) : G.T('武器技', 'help'), n: sk.name }) + (sk.cd > 0 ? G.TF('冷却 {s} 秒。', { s: fmt1(sk.cd) }) : '') + sk.desc : '') + '</span></div>'
      );
    }).join('');
    return (
      G.T('<div class="sec-title">武器与武器技</div>') +
      G.TF('<p>武器决定<b>攻击</b>技能{list}的伤害：每一击 = 武器物理伤害 × 技能<b>武器倍率</b>，技能每级再 +{gl}%，出手速度乘武器<b>攻击速度</b>。法术和召唤不看武器。空手只有 {lo}–{hi} 的拳头伤害。</p>', {
        list: atk.length ? G.TF('（{names}）', { names: G.list(atk) }) : '', gl, lo: F.min, hi: F.max,
      }) +
      G.T('<p><b>本地词缀</b>（如「附加物理伤害」）已算进武器伤害。</p>') +
      G.T('<p>每种武器自带 <kbd>R</kbd> 键<b>武器技</b>，换武器就换招，不能镶辅助。</p>') +
      helpBasics() +
      helpRanged() +
      helpUSkills() +
      (rows ? '<div class="hc-list">' + rows + '</div>' : '')
    );
  }

  // 帮助页：武器普攻（右键）——每种武器一招，近战是连招
  function helpBasics() {
    if (!G.SKILLS.basic_blade) return '';
    return (
      G.T('<div class="sec-title">武器普攻（右键）</div>') +
      G.T('<p><kbd>右键</kbd>是武器自己的<b>普攻</b>，不耗魔力：近战武器是<b>连招</b>，杖是法术，魂幡放出魂灵。</p>') +
      G.T('<p>技能页最上面的<b>「武器普攻」卡</b>有 3 个辅助孔，按当前普攻的标签生效，换武器不用取下。</p>')
    );
  }

  // 帮助页：远程武器（枪械 / 弓）——右键普攻、量表与 R
  function helpRanged() {
    if (!G.SKILLS.basic_gatling && !G.SKILLS.basic_eagle) return '';
    const R = G.RANGED || {};
    return (
      G.T('<div class="sec-title">枪械与弓</div>') +
      G.T('<p>拿着<b>枪械</b>或<b>弓</b>时，<kbd>右键</kbd>是这把武器的射击，按住连发。</p>') +
      G.T('<p><kbd>R</kbd> 要等<b>能量条</b>（R 格左边的竖条）攒满才亮，放出后清零。') +
      G.T('枪械攒<b style="color:#ffb36a">热度</b>：开火上涨，停火回落，R 是排空热度的大招。') +
      G.TF('弓攒<b style="color:#9fe0b8">专注</b>：命中上涨，暴击和{far}命中涨得更多，挨打会掉，R 是约 8 秒的增益（期间不涨）。</p>', { far: R.farD ? G.TF(' {d} 米外', { d: R.farD }) : G.T('远距离') })
    );
  }

  // 帮助页：烬铸技（拿着烬铸武器时顶替 R 上的武器技）
  function helpUSkills() {
    const ids = Object.keys(G.SKILLS).filter(isUSkill);
    if (!ids.length) return '';
    const rows = ids.map((id) => {
      const sk = G.SKILLS[id];
      return '<div class="hc hw uskill" style="--c:' + sk.color + '">' + IC.skill(id) + '<b>' + sk.name + '</b><span><em>' + esc(uSkillSrc(id)) + '</em>' + (sk.cd > 0 ? G.TF('冷却 {s} 秒。', { s: fmt1(sk.cd) }) : '') + sk.desc + '</span></div>';
    }).join('');
    return (
      G.TF('<p><b style="color:{c}">烬铸技</b>：拿着烬铸武器时 <kbd>R</kbd> 换成它专属的烬铸技，更强、冷却更长。</p>', { c: G.RARITY_COLOR[3] }) +
      '<div class="hc-list">' + rows + '</div>'
    );
  }

  // 触屏模式（js/touch.js）开着：提示、操作说明换成触屏说法
  const touchOn = () => !!(G.touch && G.touch.on);
  // 提示卡、飘出的提示、追踪条里写着键位的地方：触屏模式下换成对应的按钮（桌面原样返回）
  // 触屏顶栏的按钮是图标（touch-icons）：说法写成「点顶栏的 [图标]「背包」」，图标夹在字里（.ui-in），用到时才画。
  // 写着 <kbd> 的是 HTML（提示卡、面板提示条），才夹图标；不带 <kbd> 的那一类也会进纯文字的地方（飘字、追踪条、异兆条用 textContent），只写字
  const tIco = (id) => G.icons.ui(id, 'ui-in');
  const TOUCH_PANEL = { I: ['bag', G.T('「背包」')], G: ['skills', G.T('「技能」')], P: ['tree', G.T('「天赋」')], M: ['map', G.T('「地图」')], H: ['menu', G.T('菜单看操作说明')] };
  const touchPanel = (k, html) => G.TF('点顶栏的{ico}{name}', { ico: html ? tIco(TOUCH_PANEL[k][0]) : '', name: TOUCH_PANEL[k][1] });
  // 英文（lang-en）时换成英文表里的同一套规则（G.i18n.rules.touchTxt，见 js/i18n/en-ui.js）：说明文字是英文，中文的正则对不上
  const TOUCH_TXT_ZH = [
    [/按 ?<kbd>([QE]|左键)<\/kbd> 开关<b>自动召唤<\/b>（补到上限，魔力不够时暂停），<kbd>Shift<\/kbd>\+<kbd>\1<\/kbd> 在准星处召唤/g, '轻点技能键开关<b>自动召唤</b>（补到上限，魔力不够时暂停），拖出去松手在准星处召唤'],
    [/按 ?<kbd>([IGPMH])<\/kbd>/g, (m, k) => touchPanel(k, true)],
    [/按 ([IGPMH])(?![A-Za-z])/g, (m, k) => touchPanel(k, false)],
    [/按 ?<kbd>B<\/kbd>/g, (m) => touchPanel('I', true) + '，切到「铁匠」页'],
    [/按 ?<kbd>R<\/kbd>/g, '点<b>武器技键</b>'],
    [/按 ?<kbd>F<\/kbd>/g, () => '点' + tIco('hand') + '<b>互动键</b>'],
    [/按 F(?![A-Za-z])/g, '点互动键'],
    [/按住 ?<kbd>右键<\/kbd>/g, '按住<b>普攻键</b>'],
    [/<kbd>右键<\/kbd>/g, '<b>普攻键</b>'],
    [/<kbd>左键<\/kbd>/g, '<b>大按钮</b>'],
    [/<kbd>空格<\/kbd>/g, () => tIco('roll') + '<b>翻滚键</b>'],
  ];
  const TOUCH_TXT = G.lang === 'en' ? enTouchRules((G.i18n.rules && G.i18n.rules.touchTxt) || []) : TOUCH_TXT_ZH;
  // 英文规则里的替换写成字符串：'@panel1' / '@panel0' = 按键打开的面板（touchPanel），'{ico:hand}' 这类 = 按钮图标
  function enTouchRules(list) {
    return list.map(([re, to]) => [re, to === '@panel1' ? (m, k) => touchPanel(k, true) : to === '@panel0' ? (m, k) => touchPanel(k, false) : /\{ico:\w+\}/.test(to) ? () => to.replace(/\{ico:(\w+)\}/g, (x, id) => tIco(id)) : to]);
  }
  function touchText(s) {
    if (!touchOn() || typeof s !== 'string') return s;
    for (const [re, to] of TOUCH_TXT) s = s.replace(re, to);
    return s;
  }
  // 触屏的操作说明（标题画面 / 暂停菜单的「操作说明」）。键名以 ui: 开头的画成按钮上的图标（touch-icons），说明里照样写出中文名
  const HELP_TOUCH = [
    [[G.T('左下')], G.T('拖动移动')],
    [[G.T('大按钮')], G.T('主攻技能，按住连放')],
    [[G.T('技能键')], G.T('轻点自动瞄准；拖出去手动瞄准，松手放出，拖回按钮上取消')],
    [['ui:roll'], G.T('翻滚：短暂无敌，可取消挥砍')],
    [[G.T('药瓶')], G.T('生命 / 魔力药剂')],
    [['ui:hand'], G.T('互动：附近有破绽中的敌人或掉落时出现，处决或拾取')],
    [[G.T('点名牌')], G.T('拾取地上的物品；点宝箱打开')],
    [['ui:bag', 'ui:skills', 'ui:tree', 'ui:map'], G.T('背包 / 技能 / 天赋 / 地图')],
    [['ui:labels'], G.T('名牌：展开地上所有的名牌')],
    [['ui:menu'], G.T('菜单：暂停、设置、操作说明')],
    [['ui:rot', 'rot'], G.T('换方向：转着横屏时，画面换个方向')],
  ];
  // 一个键名的写法：图标键（ui:xxx）画图标，普通键写字；第二格写 rot 的只在旋转横屏时列出
  const helpKeyCap = (x) => (x.indexOf('ui:') === 0 ? '<kbd class="kb-ico">' + tIco(x.slice(3)) + '</kbd>' : '<kbd>' + x + '</kbd>');
  const helpRows = () => (touchOn() ? HELP_TOUCH.filter((k) => k[0][1] !== 'rot' || document.documentElement.classList.contains('t-rot')).map((k) => [k[0].filter((x) => x !== 'rot'), k[1]]) : helpKeysCls());
  // 有角色技的职业多一行 V（插在 F 后面）
  function helpKeysCls() {
    const up = ultPassives().find((p) => p.ult);
    if (!up) return HELP_KEYS;
    const out = HELP_KEYS.slice();
    out.splice(HELP_KEYS.findIndex((k) => k[0][0] === 'F') + 1, 0, [['V'], G.TF('角色技「{n}」（烬魄满时，{lv} 级解锁）', { n: up.name, lv: up.lv })]);
    return out;
  }
  // 按键表：帮助页和标题画面 / 暂停菜单里的「操作说明」共用
  const HELP_KEYS = [
    [['W', 'A', 'S', 'D'], G.T('移动（方向键亦可）')],
    [[G.T('左键'), 'Q', 'E'], G.T('朝准星施放技能，可按住')],
    [[G.T('右键')], G.T('武器普攻，随武器而变')],
    [['R'], G.T('武器技（枪械和弓要先攒满能量条）')],
    [[G.T('空格')], G.T('翻滚，短暂无敌，可取消挥砍')],
    [['1', '2'], G.T('生命 / 魔力药剂')],
    [['F'], G.T('处决破绽中的敌人，否则拾取')],
    [['Alt'], G.T('按住：展开名牌概要和浮窗详情')],
    [['I', 'C', 'G', 'P', 'M'], G.T('背包 / 属性 / 技能 / 天赋 / 地图')],
    [['H', 'Esc'], G.T('打开帮助 / 关闭面板；没有面板时 Esc 暂停')],
  ];
  // 帮助页（B4a）：左边一列话题，右边只显示一个话题（唯一的滚动区）；竖屏话题是顶上一排横滑的标签。
  // 暂停菜单的「操作说明」直接打开「操作」这一节，只留一份文字
  // 本职业的被动和角色技（随等级解锁）：一项一行
  function helpPassives() {
    const list = ultPassives();
    if (!list.length) return '';
    return G.TF('<p><b>{cls}的职业被动</b>：随角色等级解锁，天赋页左边和属性页最上面能看到。</p>', { cls: G.clsDef().name }) +
      list.map((p) => '<p><b>' + p.name + '</b>' + G.TF('（{lv} 级）', { lv: p.lv }) + '：' + p.line + '</p>').join('');
  }
  const helpKey = (k, t) => '<div class="hk"><span class="hk-keys">' + k.map(helpKeyCap).join('') + '</span><span>' + t + '</span></div>';
  const HELP_TOPICS = [
    ['keys', G.T('操作'), () =>
      G.T('<div class="sec-title">操作</div>') +
      helpRows().map((k) => helpKey(k[0], k[1])).join('') +
      G.T('<div class="help-foot"><button type="button" tabindex="-1" class="btn sm" data-act="tut-reset">重新显示新手提示</button>') +
      '<span>' + (ui.tutMsg || G.TF('已看过 {n} / {all} 条', { n: Object.keys(G.save.tut).length, all: HINTS.length })) + '</span></div>'
    ],
    ['fight', G.T('战斗', 'help'), () =>
      G.T('<div class="sec-title">战斗须知</div>') +
      G.T('<p>地上的<b class="c-red">红色区域</b>是即将落下的攻击，填满前走出去或翻滚穿过。</p>') +
      G.T('<p>护甲减少物理伤害，抗性减少对应元素伤害（上限 75%）。</p>') +
      // 敌人的元素抗性（数值读 G.ENEMY_RES）
      G.TF('<p><b>敌人的抗性</b>：每个区的敌人抗本区的元素{who}，名牌和首领血条上写着「抗火」这类小签。物理、混沌不受抗性影响。感电让三种元素抗性各降 {s}%（不会降到 0 以下）；辅助<b>破障</b>和装备上的<b>元素穿透</b>能把抗性压到负数，最低 −{f}%。</p>', {
        who: G.ENEMY_RES.boss === G.ENEMY_RES.mob ? G.TF(' {m}%（首领也是）', { m: G.ENEMY_RES.mob }) : G.TF('，小怪和精英 {m}%，首领 {b}%', { m: G.ENEMY_RES.mob, b: G.ENEMY_RES.boss }),
        s: G.ENEMY_RES.shock, f: Math.abs(G.ENEMY_RES.floor),
      }) +
      helpBuildUp() +
      G.T('<p>屏幕边缘的箭头指向画面外的精英、首领和传送门。</p>') +
      G.T('<p><b>重燃</b>：倒下后在区域入口重燃（首领战在竞技场门外），不损失经验和物品。怪物回到原位，首领回满生命。</p>')
    ],
    ['combo', G.T('连击'), () =>
      G.T('<div class="sec-title">连击、架势与处决</div>') +
      G.T('<p><b>连击</b>：近战普攻按住逐段打出（双匕四段，其余三段），末段<b>终结技</b>伤害最高、打飞敌人。停手、翻滚或换技能会从头开始。</p>') +
      G.T('<p>动作中的按键会被记住，能出手时立刻放出。<b>翻滚可以取消挥砍</b>。</p>') +
      G.T('<p><b>架势</b>：精英和首领血条下的白条，命中削减，几秒不挨打回复。打空后露出<b class="c-gold">破绽</b>：停止出招，受到的伤害 +25%。</p>') +
      G.T('<p><b>处决</b>：对破绽中的敌人按 <kbd>F</kbd>，无敌重创，回复生命、魔力和药剂。首领每被击破一次，架势更难打空。</p>') +
      G.TF('<p><b>首领转阶段</b>：生命打到 {a} 和 {b} 时，首领各停手约 {t} 秒，期间<b>免疫</b>伤害，也打不出破绽。打穿门槛的那部分伤害不算。每过一道门槛补 1 次生命药剂。</p>', { a: Math.round(G.GATE.at[0] * 100) + '%', b: Math.round(G.GATE.at[1] * 100) + '%', t: G.GATE.t }) +
      helpPassives()
    ],
    ['skill', G.T('技能'), () =>
      G.T('<div class="sec-title">技能与辅助宝石</div>') +
      G.T('<p>升级得<b class="c-teal">技能点</b>：2、3、4 级各 1 点，之后从 8 级起每 6 级 1 点，首次击败熄烛者再给 1 点。在技能页（<kbd>G</kbd>）花 1 点学会 1 个技能，再把它拖到技能栏。技能随角色等级成长。</p>') +
      G.TF('<p><b>遗忘</b>：在技能卡上把学会的技能退掉，退回 1 点技能点，镶着的辅助宝石回到辅助宝石栏，选过的刻式留着。价钱和换一次刻式一样（现在 {n} 火星）；战斗中、只剩一个技能时不能遗忘。</p>', { n: G.smithVariantCost(G.save.level) }) +
      G.T('<p>每个技能有 3 个辅助槽。<b>辅助宝石</b>会改变镶着它的技能，魔力消耗也会变高。一颗只能镶一个技能，技能要带它要求的标签。</p>') +
      G.TF('<p><b>刻式</b>：技能的 A / B 两种改法，各加一条新规则，角色 {lv} 级起可选。首次免费，之后每换一次 {n} 火星（价钱随角色等级涨）；{r} 米内有醒着的敌人时不能换。</p>', {
        lv: G.VARIANT_CHAR_LVL, n: G.smithVariantCost(G.save.level), r: G.VARIANT_SAFE_R,
      }) +
      G.TF('<p><b>光环</b>（{nova}）放进技能栏即常驻生效，<b>保留</b>一部分最大魔力（以血为引时保留生命）。</p>', { nova: G.SKILLS.nova ? G.SKILLS.nova.name : G.T('霜环') }) +
      helpSummon()
    ],
    ['weapon', G.T('武器', 'help'), () => helpWeapons()],
    ['tree', G.T('天赋'), () =>
      G.T('<div class="sec-title">天赋盘</div>') +
      G.T('<p>每升一级得 1 点天赋，首次击败每个首领再得 2 点。五条支路：<b style="color:#e2705a">铸躯</b>（生命与物理）、<b style="color:#7ed67a">迅影</b>（速度与暴击）、<b style="color:#6fb2ff">秘识</b>（魔力与元素）、<b class="c-ally">统御</b>（召唤物）、<b style="color:#ff6ad2">噬渊</b>（混沌、渊缚与黑洞）；相邻支路间有<b style="color:#e0be6e">交汇</b>天赋。满级也点不满，要有取舍。</p>') +
      G.T('<p>每条支路有两个<b>基石天赋</b>，效果强但有代价。天赋可随时免费退回。</p>')
    ],
    ['enc', G.T('异兆', 'help'), () => helpEnc()],
    // minimap-v2：小地图的图例（图标来自 js/mmicons.js 的像素图集）
    ['mm', G.T('小地图', 'help'), () =>
      G.T('<div class="sec-title">小地图</div>') +
      (G.mmIcons ? G.mmIcons.legendHtml() : '') +
      '<p class="m-note">' + (touchOn() ? G.T('按住小地图上的图标，看它是什么。') : G.T('鼠标停在小地图的图标上，看它是什么。')) + '</p>'
    ],
    ['zone', G.T('区域', 'help'), () =>
      G.T('<div class="sec-title">区域与轮回</div>') +
      touchText(G.T('<p>每个区域尽头有一名首领，击败后出现传送门，在门前按 <kbd>F</kbd> 打开地图。</p>')) +
      G.TF('<p>击败最后一个区域（{zone}）的首领开启<b>轮回层级</b>：每高一层，怪物等级 +{n}，物品等级随之提高。</p>', { zone: G.ZONES[G.ZONES.length - 1].name, n: G.TIER_LEVELS }) +
      G.TF('<p><b>渊印</b>：轮回 1 起，进区前选一枚印给这一区加词缀。词缀越多越凶（<b class="c-red">橙红</b>签强化怪物，<b style="color:#c49cff">紫色</b>签削弱你），物品数量、稀有度和经验加得越多。总权重 {w} 以上为<b>烈印</b>：击败区域首领时 {p}% 几率多掉一件这个首领的渊契（最晚第 {k} 次必掉，没拾到的先掉），择印卡上写着能掉哪几件。轮回 {t} 起，印还决定<b>烛芯</b>几率：{rates}。</p>', {
        w: G.SEAL.lieW, p: Math.round(G.RELIC_DROP.seal.chance * 100), k: G.RELIC_DROP.seal.pity + 1, t: G.FRAG_DROP.minTier, rates: fragRates(),
      }) +
      G.T('<p>游戏会自动存档。</p>')
    ],
    ['gear', G.T('装备', 'help'), () =>
      G.T('<div class="sec-title">装备与词缀</div>') +
      G.TF('<p>装备分<b style="color:{c0}">普通</b>、<b style="color:{c1}">魔法</b>（最多 2 条词缀）和<b style="color:{c2}">稀有</b>（最多 6 条）。词缀分前缀与后缀，各占一半。</p>', { c0: G.RARITY_COLOR[0], c1: G.RARITY_COLOR[1], c2: G.RARITY_COLOR[2] }) +
      G.T('<p><span class="ic-tier t4">T4</span> 是词缀阶级，物品等级决定最高阶。</p>') +
      G.T('<p><b class="vd-up">▲</b> <b class="vd-down">▼</b> 是与身上同部位的比较。悬停背包格子或<b>地上的名牌</b>看完整属性。</p>') +
      G.TF('<p><b style="color:{c}">烬铸</b>武器由轮回层级的首领掉落：词缀行固定、数值在区间内掷出（<b>完美度</b>），带独有机制并把 <kbd>R</kbd> 换成<b>烬铸技</b>。无法改造。「烬铸图鉴」记录收集和保底。</p>', { c: G.RARITY_COLOR[3] }) +
      G.T('<p><b>背包操作</b>：右键装备 / 卸下；拖动换装、整理，拖出窗口丢弃；Shift+点击分解（稀有需再点一次）。</p>')
    ],
    // 火星与铁匠（forge-live）：价钱按这个角色现在的等级写
    ['smith', G.T('火星', 'help'), () => {
      const lv = Math.max(1, G.save.level), ops = G.SMITH_OPS.map((op) => '<div class="hc hc-sm">' + IC.spark() + '<b>' + SMITH_TXT[op].n + '</b><span>' + G.TF('{n} 火星 · {d}', { n: G.smithCost(op, lv), d: SMITH_TXT[op].d }) + '</span></div>').join('');
      return (
      G.T('<div class="sec-title">火星与铁匠</div>') +
      G.T('<p><b class="c-spark">火星</b>：怪物倒下直接到账，不用捡。精英、宝箱、首领给得多，怪物等级越高给得越多；分解装备、异兆、主线和游魂也给。</p>') +
      G.TF('<p><b>铁匠</b>：打倒{boss}以后认识他，{how}，花火星改装备（下面是物品等级 {lv} 的价钱）：</p>', { boss: G.BOSSES.golem.name, how: touchOn() ? G.T('之后在菜单里打开「铁匠」页') : G.T('之后按 <kbd>B</kbd> 打开铁匠页'), lv }) +
      '<div class="hc-list">' + ops + '</div>' +
      G.T('<p>价钱看物品等级，越高越贵。烬铸武器和渊契不能改。拾烬客、换刻式也收火星。</p>')
      );
    }],
    ['credits', G.T('致谢'), () =>
      G.T('<div class="sec-title">素材来源</div>') +
      G.T('<p class="credits">地面与岩壁贴图来自 <b>Poly Haven</b>、<b>ambientCG</b>，布景模型来自 <b>KayKit</b>（Kay Lousberg）与 <b>Kenney</b>，主角、游魂、烬骸仆从与喷吐者的模型和人形角色的部分动作来自 <b>Quaternius</b>，均以 CC0 授权公开，在此致谢。</p>')
    ],
  ];
  function renderHelp() {
    const id = HELP_TOPICS.some((t) => t[0] === ui.helpTopic) ? ui.helpTopic : (ui.helpTopic = 'keys');
    const T = HELP_TOPICS.find((t) => t[0] === id);
    const por = portraitUi();
    const topics = HELP_TOPICS.map((t) => '<button type="button" tabindex="-1" class="ht' + (t[0] === id ? ' on' : '') + '" data-act="topic" data-topic="' + t[0] + '">' + t[1] + '</button>').join('');
    el.body.innerHTML =
      '<div class="help2' + (compactUi() ? ' cpt' : ' wide') + (por ? ' por' : '') + '">' +
      // 竖屏：话题是顶上一排横滑的标签，[?] 在这一排的右边（不跟着滑）
      (por ? '<div class="h-tbar">' : '') + '<div class="h-topics scroll" data-list data-scroll="help-topics">' + topics + '</div>' + (por ? helpBtn('in-page') + '</div>' : '') +
      '<div class="h-body scroll" data-list data-scroll="help-' + id + '"><div class="help h-in">' + T[2]() + '</div></div>' +
      pageNote('help', '') +
      '</div>' + popHtml();
  }

  // ============================================================
  // 渲染调度
  // ============================================================
  const RENDER = { inv: renderInv, stash: renderStash, smith: renderSmith, char: renderChar, skills: renderSkills, tree: renderTree, map: renderMap, help: renderHelp, trader: renderTrader }; // trader：异兆「拾烬客」，不在页签里

  let openFresh = false, shutScroll = null; // 面板刚打开 / 关面板时记下的各列表滚动位置（pc-hitch，见 render）
  function scrollsNow() {
    const o = {};
    el.body.querySelectorAll('[data-scroll]').forEach((n) => {
      o[n.dataset.scroll] = n.scrollTop;
    });
    return o;
  }
  function render() {
    if (!ui.isOpen) return;
    vdCache.clear(); // 装备 / 构筑可能刚变过，换装评估重新算
    // 重建 DOM 会丢滚动位置，先记下来。刚打开时用关面板那一刻记下的（pc-hitch）：关着的时候面板不重画，DOM 和滚动位置都没变，
    // 而这时去读 scrollTop 要先把上次的旧内容整个排一遍版（HUD 按钮开天赋 / 地图 / 帮助时多一次 5–20 ms 的强制排版）
    const scrolls = openFresh && shutScroll ? shutScroll : scrollsNow();
    openFresh = false;
    RENDER[ui.tab]();
    // 写回 scrollTop 会让新元素各触发一次 scroll 事件；记下写回的值，
    // 监听那边据此认出「这是恢复位置，不是玩家在滚」，不去收起选择器
    ui.restored = {};
    el.body.querySelectorAll('[data-scroll]').forEach((n) => {
      const v = scrolls[n.dataset.scroll];
      if (!v) return;
      n.scrollTop = v;
      if (n.scrollTop > 0) ui.restored[n.dataset.scroll] = { node: n, top: n.scrollTop };
    });
    el.body.dataset.tab = ui.tab;
    for (const t of el.tabBtns) {
      t.classList.toggle('on', t.dataset.tab === ui.tab);
      if (t.dataset.tab === 'stash') t.classList.toggle('dim', !(G.stash && G.stash.ok())); // 仓库不能用时页签变灰（点进去看原因）
      if (t.dataset.tab === 'skills') t.classList.toggle('dot', skPtDot()); // 没花的技能点（skillpt-live）
    }
    smithTabs();
    smTabsShow();
    el.q.hidden = !PAGE_HINTS[ui.tab];
    el.q.classList.toggle('on', !!(ui.pop && ui.pop.kind === 'hint'));
    placeCard();
    placePop();
    renderConfirm();
    retipSoon();
    hud.costT = -1e9; // 构筑可能变了，HUD 下一帧重新算消耗与天赋点
  }

  // ============================================================
  // 悬浮提示
  // ============================================================
  const tcHead = (icon, name, kind) =>
    '<div class="tc-head">' + icon + '<div><div class="tc-name">' + name + '</div>' + (kind ? '<div class="tc-kind">' + kind + '</div>' : '') + '</div></div>';

  // 「还没学的技能」里一个技能的说明卡（skillpt-live）：同地上技能宝石的卡（名字、标签、说明、基础数值），下面写学会它会怎样
  function learnTip(id) {
    const sk = G.SKILLS[id];
    if (!sk) return '';
    const S = G.save, pt = G.skillPoints();
    const blk = G.castBlock ? G.castBlock(id) : null;
    let state = S.skills[id]
      ? G.T('<div class="tc-state dup">已经学会了</div>')
      : pt.free > 0
        ? '<div class="tc-state new">' + (G.freeBarSlot() >= 0 ? G.T('花 1 点技能点学会，并放进技能栏的空格') : G.T('花 1 点技能点学会，在技能页绑定按键')) + '</div>'
        : '<div class="tc-state dup">' + (pt.next ? G.TF('没有技能点 · 下一点 {lv} 级', { lv: pt.next }) : G.T('没有技能点了')) + '</div>';
    if (blk && blk.why === 'weapon') state += '<div class="tc-state warn">' + G.TF('手里的武器用不了：{why}', { why: blk.text }) + '</div>';
    if (!S.skills[id] && pt.free > 0) state += G.T('<div class="tc-hint">点一下选中，再点一次学会</div>');
    return skillInfoTip(id, G.T('还没学会'), state);
  }

  // ---------- 刻式 ----------
  // 刻式名：原式有自己名字的（G.VARIANT_O：装填的「铁水」）用它，否则「原版」
  const varName = (id, v) => (v === 'o' ? (G.VARIANT_O[id] ? G.VARIANT_O[id].name : G.T('原版')) : G.VARIANTS[id][v].name);
  // 技能卡上的刻式一行：角色到 G.VARIANT_CHAR_LVL 级（技能 ≥ G.VARIANT_LVL）时「原式 / A 名 / B 名」三个按钮 + 价格；没到时一行灰字。
  // 有渊式的技能下面再一行「渊式」按钮（不看宝石等级）：没戴渊契时灰着、写「装备某某解锁」；选着渊式时亮的是渊式，渊契没戴时亮替下的那种
  function variantRow(id) {
    const V = G.VARIANTS[id];
    if (!V) return '';
    const S = G.save;
    const m0 = ui.varMsg && ui.varMsg.id === id ? '<div class="sv-msg' + (ui.varMsg.bad ? ' bad' : '') + '">' + ui.varMsg.text + '</div>' : '';
    if (!G.variantOpen(id) && G.VARIANT_LEARN[id]) return ''; // 学会就能选的（装填）：没学会时不显示
    if (!G.variantOpen(id)) return G.TF('<div class="sk-var lock"><span class="sv-label">刻式</span><span class="sv-lock">角色 {lv} 级解锁 A / B 两种刻式</span></div>', { lv: G.VARIANT_CHAR_LVL }) + (V.c ? rqRow(id) + m0 : '');
    const sel = S.variants[id] || 'o', cur = sel === 'c' ? (G.variantRelicOn(id) ? 'c' : S.variantPrev[id] || 'o') : sel;
    const cost = G.variantCost(id), have = S.spark || 0;
    let btns = '';
    for (const v of ['o', 'a', 'b']) {
      // 装填（G.VARIANT_O）：三个按钮就是三种元素的名字，不写 A / B
      btns +=
        '<button type="button" tabindex="-1" class="sv-btn' + (cur === v ? ' on' : '') + '" data-act="variant" data-skill="' + id + '" data-v="' + v + '" data-tip="var:' + id + '.' + v + '">' +
        (G.VARIANT_O[id] ? varName(id, v) : v === 'o' ? G.T('原版') : '<em>' + G.VARIANT_NAME[v] + '</em>' + V[v].name) + '</button>';
    }
    const price = cost
      ? '<span class="sv-cost' + (have < cost ? ' bad' : '') + '">' + G.TF('换一次 {n} 火星（有 {have}）', { n: cost, have }) + '</span>'
      : G.T('<span class="sv-cost free">第一次选免费</span>');
    return (G.VARIANT_O[id] ? G.T('<div class="sk-var"><span class="sv-label">元素</span>') : G.T('<div class="sk-var"><span class="sv-label">刻式</span>')) + btns + price + '</div>' + (V.c ? rqRow(id) : '') + m0;
  }
  // 渊式那一行：按钮（渊式名）+ 右边一句状态（使用中 / 免费切换 / 装备某某解锁）
  function rqRow(id) {
    const V = G.VARIANTS[id].c, S = G.save, worn = G.variantRelicOn(id), sel = S.variants[id] === 'c', R = G.RELICS[V.relic];
    const note = !worn ? G.TF('装备{relic}解锁', { relic: G.T(R.name, 'relic') }) + (sel ? G.T('（已选，戴上恢复）') : '') : sel ? G.T('使用中') : G.T('免费切换');
    return (
      G.T('<div class="sk-var sk-rq"><span class="sv-label">渊式</span>') +
      '<button type="button" tabindex="-1" class="sv-btn sv-rq' + (worn && sel ? ' on' : '') + (worn ? '' : ' lock') + '" data-act="variant" data-skill="' + id + '" data-v="c" data-tip="var:' + id + '.c"' + (worn ? '' : ' aria-disabled="true"') + '>' +
      V.name + '</button><span class="sv-cost' + (worn ? ' free' : ' rqlock') + '">' + note + '</span></div>'
    );
  }
  // 刻式改动的字段怎么写（悬停里逐条列「原式 → 刻式」）
  const VAR_FIELD = {
    time: [G.T('出手'), G.T(' 秒')], cd: [G.T('冷却'), G.T(' 秒')], radius: [G.T('半径'), ''], explode: [G.T('爆炸半径'), ''], speed: [G.T('弹速'), ''], mana: [G.T('魔力消耗'), ''],
    dur: [G.T('持续'), G.T(' 秒')], pull: [G.T('牵引'), ''], delay: [G.T('延迟'), G.T(' 秒')], range: [G.T('范围'), ''], chain: [G.T('连锁'), G.T(' 次')], pierce: [G.T('穿透'), ''],
    count: [G.T('一次'), G.T(' 团')], rate: [G.T('出手间隔'), G.T(' 秒')], move: [G.T('移动'), ''], dr: [G.T('减伤'), '%'], cleave: [G.T('横斩带到'), G.T(' 个')], reserve: [G.T('保留'), '%'],
  };
  function variantTip(key) {
    const cut = key.lastIndexOf('.');
    const id = key.slice(0, cut), v = key.slice(cut + 1);
    const V = G.VARIANTS[id];
    if (!V || !(v === 'o' || v === 'a' || v === 'b' || (v === 'c' && V.c))) return '';
    const S = G.save, base = G.SKILL_BASE[id], VO = G.VARIANT_O[id];
    // 数值按这一刻式临时拼好的定义算（宝石、辅助、装备都是现在的）
    const keep = G.useVariant(id, v);
    const sk = G.SKILLS[id], ctx = G.skillCtx(id);
    let nums = '';
    if (sk.kind === 'imbue') {
      // 装填（imbue）：附带的元素伤害和这一种的效果（自己不打人，没有秒伤）
      const I = sk.imbue, EN = { fire: G.T('火焰'), cold: G.T('冰霜'), light: G.T('闪电') };
      nums = G.TF('附带{el} {v}% · 保留 {r}%', { el: EN[sk.elem], v: fmt1(I.add + I.addLv * ((G.skillLvl(id) || 1) - 1)), r: fmt1(G.auraReserve(id)) }) +
        (I.splash ? G.T(' · 打死炸铁水') + (I.splash.chain ? G.TF('（连溅 {n} 摊）', { n: I.splash.chain }) : '') : '') + (I.wedge ? G.TF(' · {n} 枚放电 {pct}%', { n: I.wedge.n, pct: Math.round(I.wedge.zap * 100) }) : '') +
        (I.chilled ? G.TF(' · 打冰缓 +{v}%', { v: I.chilled }) : '') + (I.shard ? G.TF(' · 冰屑 {pct}%', { pct: Math.round(I.shard.k * 100) }) : '');
    } else if (sk.buff) {
      const F = Math.min(sk.flame.cap, sk.flame.k0 + sk.flame.k1 * ((G.skillLvl(id) || 1) - 1)) * (1 + Math.max(0, G.player.S.flameEff || 0) / 100);
      nums = (sk.flameDot ? G.TF('黑焰灼烧 {v}%', { v: fmt1(F) }) : G.TF('额外混沌 {v}%', { v: fmt1(F) })) + (sk.brand ? G.TF(' + 蚀印 {v}%', { v: fmt1(F) }) : '') + G.TF(' · 保留 {r}%', { r: fmt1(ctx.reserve) });
    } else if (sk.kind === 'aura' && sk.mech === 'guard') {
      nums = G.TF('每跳 {v} · 贴身秒伤约 {dps} · 保留 {r}%', { v: fmt1(G.avgHit(ctx) / sk.useMult), dps: fmtInt(G.skillDps(ctx)), r: fmt1(ctx.reserve) }); // 刻式「护涡」光环
    } else if (sk.kind === 'aura') {
      nums = G.TF('每跳 {v} · 半径 {rad} · 保留 {r}%', { v: fmt1(G.avgHit(ctx)), rad: fmt1(G.auraRadius(ctx)), r: fmt1(ctx.reserve) });
    } else if (ctx.minion) {
      nums = G.TF('每击 {v} · 每秒 {r} 击 · 生命 {life} · 上限 {cap} · 满员秒伤约 {dps}', { v: fmtInt(G.avgHit(ctx)), r: (1 / ctx.minion.interval).toFixed(2), life: fmtInt(ctx.minion.life), cap: ctx.minion.cap, dps: fmtInt(G.skillDps(ctx)) });
    } else {
      // 秒伤和技能卡同一个算法（G.skillDps，冷却技能按冷却折算）；下面的比值按设计稿 §5.2 的口径
      nums = (ctx.cd > 0 ? G.TF('每次伤害 {v}', { v: fmtInt(G.avgHit(ctx)) }) : G.TF('平均击中 {v}', { v: fmtInt(G.avgHit(ctx)) })) + G.TF(' · 估算秒伤约 {dps}', { dps: fmtInt(G.skillDps(ctx)) }) + (ctx.cd > 0 ? G.TF(' · 冷却 {s} 秒', { s: fmt1(ctx.cd) }) : '');
    }
    G.SKILLS[id] = keep;
    const rows = [];
    const toAura = sk.kind === 'aura' && base.kind !== 'aura'; // 刻式「护涡」：按键技能改成光环，出手 / 冷却 / 魔力 / 飞行这些行不再有意义
    if (toAura) rows.push(G.TF('改为光环：保留魔力 {r}%，不用按键', { r: fmt1(ctx.reserve) }));
    if (v !== 'o') {
      const set = V[v].set;
      for (const k of Object.keys(set)) {
        if (toAura && k !== 'dmg') continue;
        const f = VAR_FIELD[k];
        if (k === 'dmg' || k === 'wm') {
          const avg = (s) => (k === 'wm' ? s.wm : Object.keys(s.dmg).reduce((a, t) => a + s.dmg[t][0] + s.dmg[t][1], 0));
          rows.push(G.TF('每一击伤害 ×{k}', { k: Math.round((avg(sk) / avg(base)) * 100) / 100 }));
        } else if (k === 'life' && sk.kind === 'summon') rows.push(G.TF('召唤物生命 {a} → {b}', { a: base.life, b: fmt1(sk.life) }));
        else if (k === 'life') rows.push(G.TF('飞行 {a} → {b} 秒', { a: base.life, b: sk.life }));
        else if (f && typeof set[k] === 'number' && typeof base[k] === 'number' && set[k] !== base[k]) rows.push(f[0] + ' ' + fmt1(base[k]) + ' → ' + fmt1(set[k]) + (k === 'count' && id === 'nails' ? G.T(' 枚') : f[1]));
      }
    }
    const r = v === 'o' ? 1 : G.variantRatio(id, v);
    const total = sk.kind === 'aura' && !toAura;
    // 渊式：选进去、退回替下的那种都不花钱；渊契没戴时渊式按钮灰着
    const sel = S.variants[id] || 'o', worn = !V.c || G.variantRelicOn(id);
    const cur = (sel === 'c' && !worn ? S.variantPrev[id] || 'o' : sel) === v;
    const cost = v === 'c' || (sel === 'c' && v === (S.variantPrev[id] || 'o')) ? 0 : G.variantCost(id), have = S.spark || 0;
    const state = v === 'c' && !worn
      ? G.TF('<div class="tc-state dup">装备{relic}解锁', { relic: G.T(G.RELICS[V.c.relic].name, 'relic') }) + (sel === 'c' ? G.T('（已选，戴上恢复）') : '') + '</div>'
      : cur
      ? G.T('<div class="tc-state dup">当前刻式</div>')
      : G.variantBusy()
        ? G.TF('<div class="tc-state dup">战斗中不能换（{r} 米内还有醒着的敌人）</div>', { r: G.VARIANT_SAFE_R })
        : G.T('<div class="tc-state new">点击换成它：') + (cost ? G.TF('{n} 火星（有 {have}）', { n: cost, have }) : v === 'c' || sel === 'c' ? G.T('免费（渊式切换不花钱）') : G.T('免费（这个技能第一次选）')) + '</div>';
    return (
      '<div class="tcard" style="--c:' + (VO ? sk.color : base.color) + '">' + tcHead('<div class="tc-skico">' + IC.skill(id, '', VO ? v : '') + '</div>', varName(id, v), base.name + ' · ' + (VO ? G.T('元素') : v === 'o' ? G.T('不选刻式') : v === 'c' ? G.TF('渊式（{relic}解锁）', { relic: G.T(G.RELICS[V.c.relic].name, 'relic') }) : G.TF('刻式 {v}', { v: G.VARIANT_NAME[v] }))) +
      '<div class="tc-desc">' + (v === 'o' ? base.desc : V[v].desc) + '</div>' + altBox(v === 'o' ? base.alt : V[v].alt) +
      (rows.length ? '<div class="tc-foot">' + rows.join(' · ') + '</div>' : '') +
      '<div class="tc-stat">' + nums + '</div>' +
      (VO ? '<div class="tc-foot">' + (v === 'o' ? VO.pack : V[v].pack) + '</div>' : '') +
      (v === 'o' || sk.kind === 'brace' || VO ? '' : '<div class="tc-foot">' + G.TF('{what} <b>×{k}</b>（相对原版）', { what: total ? G.T('总秒伤') : G.T('单体秒伤'), k: r.toFixed(2) }) + (total ? ' · ' + (sk.buff ? G.T('按你自己每一击的黑焰比例') : G.T('按主力技能 + 霜环')) : toAura ? G.T(' · 光环常驻，不占出手') : '') + '</div>' +
        G.TF('<div class="tc-foot">怪群：{pack}</div>', { pack: V[v].pack })) +

      state + '</div>'
    );
  }

  function tipHtml(kind, id) {
    if (kind === 'frag') return fragTip(id);
    if (kind === 'st') return G.status.tipHtml(id);
    if (kind === 'cpas') return passiveTip(id);
    if (kind === 'zone') return zoneTip(id);
    if (kind === 'trd') {
      const o = G.state.trader && G.state.trader.stock && G.state.trader.stock[+id];
      return o && o.kind === 'item' ? itemTip(o.item, false, G.T('拾烬客的货架 · 点「买下」')) : '';
    }
    if (kind === 'smi') {
      const f = findItem(id);
      return f ? itemTip(f.item, f.equipped, G.T('点击 选中')) : '';
    }
    if (kind === 'var') return variantTip(id);
    if (kind === 'seal') return sealTip(id);
    if (kind === 'stash') {
      const it = (ui.stashCache || []).find((x) => x.uid === id);
      return it ? itemTip(it, false, G.T('点击 取进背包')) : '';
    }
    if (kind === 'item') {
      const f = findItem(id);
      if (!f) return '';
      return itemTip(f.item, f.equipped, f.equipped ? G.T('右键 卸下 · 拖到背包 卸下') : G.T('右键 装备 · 拖动 整理 / 换装 · ') + (f.item.lk ? G.T('已锁定，不能分解') : G.T('Shift+点击 分解 · Ctrl+点击 锁定')));
    }
    if (kind === 'spark') {
      const n = G.save.spark || 0;
      return (
        '<div class="tcard" style="--c:' + IC.sparkColor + '">' + tcHead(ibox(IC.spark(), 'curb'), G.T('火星'), G.TF('有 {n}', { n: fmtInt(n) })) +
        '<div class="tc-desc">' + (G.smith.met() ? G.T('在铁匠那里改装备，在拾烬客那里买东西，换刻式也要用') : G.T('在拾烬客那里买东西、换刻式时用；打倒第一个首领以后，铁匠也收它')) + '</div>' +
        '<div class="tc-hint">' + G.T('怪物倒下直接到账；分解装备、异兆、主线也给') + '</div></div>'
      );
    }
    if (kind === 'aff') {
      // 详情里的一条词缀：它所在的阶、每一阶的数值范围
      const cut = id.lastIndexOf(':');
      const f = findItem(id.slice(0, cut));
      const af = f && f.item.affixes[+id.slice(cut + 1)];
      if (!af) return '';
      const def = G.AFFIX_BY_ID[af.id];
      const top = maxTierFor(f.item.ilvl);
      const r = tierRange(def, af.tier);
      const span = r[1] - r[0];
      let rows = '';
      for (let t = 0; t < G.TIER_ILVL.length; t++) {
        const tr = tierRange(def, t);
        const sample = G.fmtStat(def.stat, tr[0]) === G.fmtStat(def.stat, tr[1]) ? String(tr[0]) : tr[0] + ' – ' + tr[1];
        rows +=
          '<div class="tr-row' + (t === af.tier ? ' now' : '') + (t > top ? ' off' : '') + '"><span class="ic-tier t' + (t + 1) + '">T' + (t + 1) + '</span>' +
          '<b>' + sample + '</b><em>' + G.TF('物品等级 {n}+', { n: G.TIER_ILVL[t] }) + '</em></div>';
      }
      return (
        '<div class="tcard"><div class="tc-name">' + G.T(def.label, def.type) + '</div>' +
        '<div class="tc-kind">' + (def.type === 'prefix' ? G.TF('前缀 · 第 {t} 阶 / 共 {n} 阶', { t: af.tier + 1, n: G.TIER_ILVL.length }) : G.TF('后缀 · 第 {t} 阶 / 共 {n} 阶', { t: af.tier + 1, n: G.TIER_ILVL.length })) + '</div>' +
        '<div class="tc-stat">' + esc(G.fmtStat(def.stat, af.v)) + '</div>' +
        '<div class="tr-bar"><i style="width:' + (span > 0 ? Math.round(((af.v - r[0]) / span) * 100) : 100) + '%"></i></div>' +
        '<div class="tc-foot">' + G.TF('本阶范围 {a} – {b}', { a: r[0], b: r[1] }) + (span > 0 ? G.T(' · 重铸石可在范围内重掷') : '') + '</div>' +
        '<div class="tr-list">' + rows + '</div>' +
        '<div class="tc-foot">' + G.TF('这件物品（等级 {lv}）最高可出现第 {t} 阶', { lv: f.item.ilvl, t: top + 1 }) + '</div></div>'
      );
    }
    if (kind === 'learn') return learnTip(id);
    if (kind === 'txt') return '<div class="tcard slim"><div class="tc-desc">' + esc(id) + '</div></div>';
    if (kind === 'wsk') {
      // 武器技说明：名字、来自哪种武器、描述、冷却；正拿着这把武器时说清楚在 R 上
      const sk = G.SKILLS[id];
      if (!sk) return '';
      const cur = curWSkill() === id;
      // 远程武器的普攻 / 量表技
      const rt = sk.rtype || sk.wtype, rbi = (G.BASES.weapon || []).findIndex((b) => b && b.type === rt), rName = rbi >= 0 ? wTypeName(rbi) : G.T('远程武器');
      const gName = GUN_TYPES.indexOf(rt) >= 0 ? G.T('热度') : G.T('专注');
      if (sk.basic) {
        const on = !!(G.weaponBasic && G.weaponBasic() === id);
        const bName = sk.rtype ? rName : basicTypeName(sk.btype);
        const grow = sk.combo ? G.TF('{n} 段连招 · 伤害随武器成长', { n: sk.combo.length }) : sk.asMinion ? G.T('伤害按召唤物计算') : sk.edmg ? G.T('法术 · 随武器的物品等级成长') : G.T('伤害随武器成长');
        return (
          '<div class="tcard" style="--c:' + sk.color + '">' + tcHead('<span class="tc-skico">' + IC.skill(id) + '</span>', sk.name, G.TF('武器普攻 · {w} · 右键', { w: bName })) +
          '<div class="tc-desc">' + sk.desc + clsNote(sk) + '</div>' + altBox(sk.alt) +
          '<div class="tc-foot">' + grow + G.T(' · 不耗魔力') + (sk.rtype ? G.TF(' · 积攒{g}', { g: gName }) : '') + '</div>' +
          '<div class="tc-hint' + (on ? ' ok' : '') + '">' + (on ? G.T('正在右键上') : sk.btype === 'fists' ? G.T('空手时右键') : G.TF('装备{w}即可用右键', { w: bName })) + '</div></div>'
        );
      }
      if (sk.rgauge) {
        const U = sk.uskill ? uOfSkill(id) : null;
        return (
          '<div class="tcard' + (sk.uskill ? ' uskill' : '') + '" style="--c:' + sk.color + '">' + tcHead('<span class="tc-skico">' + IC.skill(id) + '</span>', sk.name, (sk.uskill ? G.T('烬铸技', 'tip') : G.T('武器技', 'tip')) + ' · ' + rName + ' · ' + G.TF('{g}技', { g: gName })) +
          '<div class="tc-desc">' + sk.desc + clsNote(sk) + '</div>' + altBox(sk.alt) +
          '<div class="tc-foot">' + G.TF('{g}满时 R 亮起，放出后清零', { g: gName }) + (sk.buff ? G.T(' · 吃增益持续时间') : G.T(' · 吃热度技伤害')) + G.T(' · 不能镶辅助</div>') +
          '<div class="tc-hint' + (cur ? ' ok' : '') + '">' + (cur ? G.T('正在 R 键上') : U ? G.TF('装备「{u}」即可在 R 键使用', { u: G.T(U.name, 'unique') }) : G.TF('装备{w}即可在 R 键使用', { w: rName })) + '</div></div>'
        );
      }
      if (sk.uskill) {
        // 烬铸技：余烬框；写明是哪把烬铸武器专属、顶替了哪个武器技
        const U = uOfSkill(id);
        const rp = sk.replaces && G.SKILLS[sk.replaces];
        return (
          '<div class="tcard uskill" style="--c:' + sk.color + '">' + tcHead('<span class="tc-skico">' + IC.skill(id) + '</span>', sk.name, G.TF('烬铸技 · {src}', { src: esc(uSkillSrc(id)) }) + (sk.cd > 0 ? G.TF(' · 冷却 {s} 秒', { s: fmt1(sk.cd) }) : '')) +
          '<div class="tc-desc">' + sk.desc + clsNote(sk) + '</div>' + altBox(sk.alt) +
          '<div class="tc-foot">' + WGROW_TIP[wGrowKind(sk)] + G.T(' · 不能镶辅助') + (rp ? G.TF(' · 替换「{name}」', { name: rp.name }) : '') + '</div>' +
          '<div class="tc-hint' + (cur ? ' ok' : '') + '">' + (cur ? G.T('正在 R 键上') : U ? G.TF('装备「{u}」即可在 R 键使用', { u: G.T(U.name, 'unique') }) : G.T('装备对应的烬铸武器即可在 R 键使用')) + '</div></div>'
        );
      }
      const bi = (G.BASES.weapon || []).findIndex((b) => b && b.wskill === id);
      return (
        '<div class="tcard" style="--c:' + sk.color + '">' + tcHead('<span class="tc-skico">' + IC.skill(id) + '</span>', sk.name, G.TF('武器技 · {w}', { w: bi >= 0 ? wTypeName(bi) : G.T('武器') }) + (sk.cd > 0 ? G.TF(' · 冷却 {s} 秒', { s: fmt1(sk.cd) }) : '')) +
        '<div class="tc-desc">' + sk.desc + clsNote(sk) + '</div>' + altBox(sk.alt) +
        '<div class="tc-foot">' + WGROW_TIP[wGrowKind(sk)] + G.T(' · 不能镶辅助</div>') +
        '<div class="tc-hint' + (cur ? ' ok' : '') + '">' + (cur ? G.T('正在 R 键上') : bi >= 0 ? G.TF('装备一把{w}即可在 R 键使用', { w: wTypeName(bi) }) : G.T('装备一把这种武器即可在 R 键使用')) + '</div></div>'
      );
    }
    if (kind === 'skdrag') {
      const sk = G.SKILLS[id];
      const blk = G.castBlock ? G.castBlock(id) : null; // 职业（class-d2）：变灰的写明原因
      return '<div class="tcard slim' + (blk ? ' cls-off' : '') + '" style="--c:' + sk.color + '"><div class="tc-name">' + sk.name + '</div>' +
        (blk ? '<div class="tc-lock">' + blk.text + '</div>' : '') +
        G.T('<div class="tc-hint">拖到技能栏的格子里绑定按键</div></div>');
    }
    if (kind === 'sock') {
      const sp = G.SUPPORTS[id];
      return (
        '<div class="tcard" style="--c:' + IC.supColor(id) + '">' + tcHead(ibox(IC.sup(id), 'gemb'), sp.name, G.T('辅助宝石')) + '<div class="tc-desc">' + sp.desc + '</div>' + altBox(sp.alt) +
        G.TF('<div class="tc-foot">魔力消耗 ×{k}', { k: sp.cost }) + (sp.req || sp.no ? G.TF(' · 适用：{scope}', { scope: scopeText(sp) }) : '') + '</div>' +
        G.T('<div class="tc-hint">点击取下 · 拖到别的辅助槽移动</div></div>')
      );
    }
    if (kind === 'node') {
      const n = G.TREE[id];
      const cn = G.clsNodeOf ? G.clsNodeOf(id) : null; // 职业白送的起步天赋（class-d2）：按职业起名
      if (cn) {
        let ls = '';
        for (const k in n.stats) ls += '<div class="tc-stat">' + esc(G.fmtStat(k, n.stats[k])) + '</div>';
        return (
          '<div class="tcard" style="--c:' + G.clsDef().color + '"><div class="tc-name">' + cn.name + '</div>' +
          G.T('<div class="tc-kind">职业起步天赋 · 自带</div>') + ls + '<div class="tc-desc">' + cn.note + '</div>' +
          G.T('<div class="tc-hint ok">不花天赋点 · 不能退回</div></div>')
        );
      }
      const alloc = G.save.passives.includes(id);
      const avail = !alloc && n.links.some((l) => G.save.passives.includes(l));
      let lines = '';
      for (const k in n.stats) lines += '<div class="tc-stat' + (G.statBad(k, n.stats[k]) ? ' bad' : '') + '">' + esc(G.fmtStat(k, n.stats[k])) + '</div>';
      let hint;
      if (n.kind === 'start') hint = G.T('<div class="tc-desc">所有支路从这里出发。</div>');
      else if (alloc) hint = G.T('<div class="tc-hint ok">已点亮 · 点击退回</div>');
      else if (avail) hint = '<div class="tc-hint">' + (G.passivePoints().free > 0 ? G.T('点击点亮') : G.T('可点亮 · 没有可用的天赋点')) + '</div>';
      else hint = G.T('<div class="tc-hint dim">未连接 · 先点亮相邻的天赋</div>');

      return (
        '<div class="tcard" style="--c:' + (n.color || '#ffb066') + '"><div class="tc-name">' + n.name + '</div>' +
        '<div class="tc-kind">' + KIND_NAME[n.kind] + (ARM_INFO[n.arm] ? ' · ' + ARM_INFO[n.arm].name : '') + '</div>' + lines + hint + '</div>'
      );
    }
    return '';
  }

  // 把提示框摆到矩形 r 旁边：优先右侧，放不下就左侧，再不行就贴边并躲到上 / 下方
  // 桌面上面板里的浮窗：整个放在页面正文里（和 B1 的桌面物品卡同一条规矩：不盖页头和页签，先放右边、放不下放左边、上下夹在正文里）。
  // 不缩小（桌面字不能变小）：比正文还宽先去掉对比卡，还放不下（比正文高或宽）这一个就照旧只夹在视口里，tip.dataset.fb = 1（测试按这个放行并记下来）
  function placeTipIn(r, preferLeft) {
    const tip = el.tip;
    const b0 = fRect(el.body.getBoundingClientRect());
    const B = { l: b0.left + 4, t: b0.top + 4, r: b0.right - 4, b: b0.bottom - 4 };
    if (tip.classList.contains('one')) tip.classList.remove('one');
    if (tip.style.transform) tip.style.transform = '';
    let w = tip.offsetWidth;
    const h = tip.offsetHeight;
    if (w > B.r - B.l && tip.querySelector('.tip-pair')) {
      tip.classList.add('one');
      w = tip.offsetWidth;
    }
    if (w > B.r - B.l || h > B.b - B.t) return false;
    let x = r.right + 12;
    if (x + w > B.r || (preferLeft && r.left - 12 - w >= B.l)) x = r.left - 12 - w;
    if (x < B.l) x = G.clamp(r.left, B.l, B.r - w);
    let y = G.clamp(r.top - 6, B.t, B.b - h);
    if (x < r.right && x + w > r.left && y < r.bottom && y + h > r.top) {
      if (r.bottom + 10 + h <= B.b) y = r.bottom + 10;
      else if (r.top - 10 - h >= B.t) y = r.top - 10 - h;
    }
    tip.style.left = Math.round(x) + 'px';
    tip.style.top = Math.round(y) + 'px';
    delete tip.dataset.fb;
    return true;
  }
  function placeTip(r, preferLeft) {
    const tip = el.tip;
    if (ui.isOpen && !compactUi() && ui.tipEl && el.body.contains(ui.tipEl)) {
      if (placeTipIn(r, preferLeft)) return;
      tip.dataset.fb = 1; // 放不进正文：照旧夹在视口里
    } else delete tip.dataset.fb;
    const vw = G.viewW();
    const vh = G.viewH();
    // 手机（尤其横屏）上浮窗可能比屏幕还大：先去掉右边那张「当前装备」对比卡，还放不下就整体缩小（最多缩到 0.7）
    if (tip.classList.contains('one')) tip.classList.remove('one');
    if (tip.style.transform) tip.style.transform = '';
    let w = tip.offsetWidth;
    let h = tip.offsetHeight;
    if ((w > vw - 16 || h > vh - 16) && tip.querySelector('.tip-pair')) {
      tip.classList.add('one');
      w = tip.offsetWidth;
      h = tip.offsetHeight;
    }
    const k = Math.max(0.7, Math.min(1, (vw - 16) / w, (vh - 16) / h));
    if (k < 1) {
      tip.style.transform = 'scale(' + k.toFixed(3) + ')';
      w *= k;
      h *= k;
    }
    // 状态栏：说明摆在这一行上面（矮窗口里这一行在左上，就摆在下面），不挡旁边几格
    if (ui.tipEl && !touchOn() && G.status.over(ui.tipEl)) {
      tip.style.left = Math.round(G.clamp((r.left + r.right) / 2 - w / 2, 8, Math.max(8, vw - w - 8))) + 'px';
      tip.style.top = Math.round(r.top > vh / 2 ? Math.max(8, r.top - 10 - h) : r.bottom + 10) + 'px';
      return;
    }
    let x = r.right + 12;
    if (x + w > vw - 8 || (preferLeft && r.left - 12 - w >= 8)) x = r.left - 12 - w;
    if (x < 8) x = G.clamp(r.left, 8, Math.max(8, vw - w - 8));
    let y = G.clamp(r.top - 6, 8, Math.max(8, vh - h - 8));
    if (x < r.right && x + w > r.left && y < r.bottom && y + h > r.top) {
      y = r.bottom + 10 + h <= vh - 8 ? r.bottom + 10 : Math.max(8, r.top - 10 - h);
    }
    tip.style.left = Math.round(x) + 'px';
    tip.style.top = Math.round(y) + 'px';
  }
  function showTip(target) {
    if (drag.on) return;
    const key = target.dataset.tip;
    // 卡片开着的那件物品：卡片里已经有全部内容，不再盖一层浮窗
    if (ui.card && (key === 'item:' + ui.card.uid || key === 'stash:' + ui.card.uid) && !target.closest('.sheet')) return hideTip();
    const cut = key.indexOf(':');
    const kind = key.slice(0, cut);
    const id = key.slice(cut + 1);
    const html = tipHtml(kind, id);
    if (!html) return hideTip();
    ui.tipEl = target;
    ui.groundLoot = null;
    el.tip.innerHTML = ui.stTip = html;
    el.tip.classList.add('on');
    placeTip(G.rectToFrame(target.getBoundingClientRect()));
    // 看过了：去掉「新」标记
    if (kind === 'item' && ui.fresh.delete(id)) {
      const dot = target.querySelector('.c-new');
      if (dot) dot.remove();
    }
  }
  // 状态栏的说明卡开着时：剩几秒跟着走，状态没了就收起
  function stTipRefresh() {
    const key = (ui.tipEl && ui.tipEl.dataset.tip) || '';
    if (key.slice(0, 3) !== 'st:') return;
    const h = G.status.tipHtml(key.slice(3));
    if (!h) return hideTip();
    if (h === ui.stTip) return;
    el.tip.innerHTML = ui.stTip = h;
    if (ui.tipEl.isConnected) placeTip(G.rectToFrame(ui.tipEl.getBoundingClientRect()));
  }
  function hideTip() {
    if (!ui.tipEl && !el.tip.classList.contains('on')) return;
    ui.tipEl = null;
    ui.groundLoot = null;
    ui.groundSig = '';
    el.tip.classList.remove('on');
  }
  // render() 之后的那一次放到下一帧（pc-hitch）：elementFromPoint 要先排版，在重画的同一个任务里调，等于把刚写进去的整个面板强制排版一次
  // （HUD 按钮开面板时每次 10–30 ms，卡在点击的处理里）；下一帧浏览器已经排好版，几乎不花时间。同一帧里重画几次只找一次
  let retipQ = 0;
  function retipSoon() {
    if (retipQ) return;
    retipQ = requestAnimationFrame(() => {
      retipQ = 0;
      retip();
    });
  }
  // 重渲染之后，鼠标下面的元素换了一批：按鼠标位置重新决定提示
  function retip() {
    if (ui.mouseX < 0 || !ui.isOpen || drag.on) return hideTip();
    const sp = G.toScreen(ui.mouseX, ui.mouseY);
    const under = document.elementFromPoint(sp.x, sp.y);
    const t = under && under.closest('[data-tip]');
    if (t) showTip(t);
    else hideTip();
  }

  // ============================================================
  // 面板操作
  // ============================================================
  const selItem = () => (ui.card && !ui.card.stash ? findItem(ui.card.uid) : ui.sel ? findItem(ui.sel) : null);
  function equipSel(item) {
    if (G.equip(item)) {
      ui.invMsg = '';
      G.sfx('pickup');
    } else if (G.offClassItem && G.offClassItem(item)) {
      ui.invMsg = G.TF('「{name}」是{cls}的武器，{me}装不上', { name: G.itemName(item), cls: G.CLASSES[G.WTYPE_CLS[G.wTypeOfItem(item)]].name, me: G.clsDef().name });
    } else if (lvlOff(item)) {
      ui.invMsg = lvlNote(item);
    } else {
      ui.invMsg = G.T('无法装备这件物品');
    }
    render();
  }

  // 确认框（丢弃稀有）的位置：卡片开着时摆在卡片中间，否则跟着鼠标
  function cardPoint() {
    const sh = ui.card && el.body.querySelector('.sheet');
    if (!sh) return { x: ui.mouseX, y: ui.mouseY };
    const r = sh.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.6 };
  }

  const ACT = {
    // ---- 拾烬客（异兆）----
    'trd-buy'(d) {
      const r = G.traderBuy(+d.i);
      ui.trdMsg = r === true ? G.T('成交') : r === 'cost' ? G.T('火星不够') : r === 'bag' ? G.T('背包已满') : '';
      render();
    },
    'trd-sell'(d) {
      const f = findItem(d.item);
      if (!f || f.equipped) return;
      if (f.item.lk) {
        ui.trdMsg = G.TF('「{name}」已锁定，先解锁', { name: G.itemName(f.item) });
        return render();
      }
      const now = performance.now();
      // 稀有以上要再点一次确认（同 Shift+点击分解）
      if (f.item.rarity >= 2 && !(ui.trdArm && ui.trdArm.uid === d.item && now - ui.trdArm.t < 3000)) {
        ui.trdArm = { uid: d.item, t: now };
        ui.trdMsg = G.TF('再点一次，确认卖掉「{name}」', { name: G.itemName(f.item) });
        G.sfx('click');
        return render();
      }
      ui.trdArm = null;
      const res = G.traderSell(f.item);
      ui.fresh.delete(d.item);
      ui.trdMsg = res !== false ? (res ? G.TF('卖掉了「{name}」，得到 {n} 火星', { name: G.itemName(f.item), n: res }) : G.TF('卖掉了「{name}」', { name: G.itemName(f.item) })) : '';
      render();
    },
    // 窄屏：子页签 货架 / 卖出 / 烛芯
    'trd-view'(d) {
      G.sfx('click');
      ui.trdView = d.v;
      ui.trdMsg = '';
      ui.trdArm = null;
      closeCard();
      render();
    },
    // 窄屏：点一行出卡片；再点同一行收起，点另一行换内容
    'trd-card'(d) {
      const k = d.i !== undefined ? { trd: 'stock', i: +d.i } : { trd: 'sell', uid: d.item };
      const same = ui.card && ui.card.trd === k.trd && (k.trd === 'stock' ? ui.card.i === k.i : ui.card.uid === k.uid);
      ui.trdMsg = '';
      if (same) closeCard();
      else {
        closeCard();
        ui.card = Object.assign({ uid: k.uid || 'trd:' + k.i, stash: false, view: 'info', ovf: false }, k);
        ui.pop = null;
      }
      render();
    },
    // 碰运气（trader-gamble）：挑种类 / 碰一次
    'gmb-pick'(d) {
      G.sfx('click');
      ui.gmbPick = d.g;
      ui.trdMsg = '';
      render();
    },
    'gmb-go'() {
      const r = G.traderGamble(ui.gmbPick);
      ui.trdMsg = r && typeof r === 'object' ? G.TF('碰到了{r}「{name}」，已放进背包', { r: G.RARITY_NAME[r.rarity], name: G.itemName(r) }) : r === 'cost' ? G.T('火星不够') : r === 'bag' ? G.T('背包已满') : '';
      render();
    },
    'trd-swap'(d) {
      const r = G.traderSwap(d.frag);
      ui.trdMsg = r ? G.TF('换得 1 个{name}', { name: G.FRAGS[d.frag].name }) : G.TF('烛芯不够（要 {n} 个其它种类的）', { n: G.TRADER.swap });
      render();
    },
    tab(d) {
      G.sfx('click');
      open(d.tab);
    },
    // ---- 铁匠（forge-core / forge-live）----
    'smith-go'() {
      const f = cardItem();
      if (!f || f.stash) return;
      G.sfx('click');
      open('smith', f.item.uid);
    },
    'sm-pick'(d) {
      const same = !!ui.card && ui.card.uid === d.item; // 窄屏：再点一次同一件收起卡片
      closeCard();
      ui.pop = null;
      if (ui.sm.uid !== d.item) smReset(d.item);
      if (compactUi() && !same) ui.card = smCard(d.item);
      G.sfx('click');
      render();
    },
    'sm-op'(d) {
      const S = ui.sm;
      if (S.op !== d.op) S.idx = -1;
      S.op = d.op;
      S.res = null;
      G.sfx('click');
      render();
    },
    'sm-line'(d) {
      ui.sm.op = 'swap';
      ui.sm.idx = +d.idx;
      ui.sm.res = null;
      G.sfx('click');
      render();
    },
    'sm-pay'() {
      const S = ui.sm, f = findItem(S.uid), op = f && smOp(f.item);
      if (!op || performance.now() - S.t < SM_PAY_GAP) return; // 手快双击：不连着花两次
      const r = G.smith.craft(f.item, op, op === 'swap' ? S.idx : undefined);
      S.t = performance.now();
      if (r.ok) {
        S.op = op;
        S.res = { uid: f.item.uid, op, before: r.before, after: r.after, changed: r.changed };
        G.sfx('craft');
      } else G.sfx('deny');
      render();
      const b = el.body.querySelector('.smith-pv, .sheet.smith-sh .sh-body');
      if (r.ok && b) b.scrollTop = 0; // 结果写在最上面
    },
    close() {
      G.sfx('click');
      close();
    },

    // ---- 背包 ----
    sel(d, a, e) {
      const f = findItem(d.item);
      if (!f) return;
      clearTimeout(ui.cardTimer); // 上一下单击还在等双击窗口：这一下（Shift / Ctrl / 另一件）说了算
      ui.cardTimer = 0;
      const now = performance.now();
      if (e && (e.ctrlKey || e.metaKey)) {
        // Ctrl+点击：锁定 / 解锁（Mac 上 Ctrl+点击走右键菜单，见 onPanelContext）
        toggleLock(f.item);
        ui.lastSel = { uid: null, t: 0 };
        return;
      }
      if (e && e.shiftKey && ui.tab === 'stash') {
        // 仓库页：Shift+点击背包物品直接放进仓库
        ui.lastSel = { uid: null, t: 0 };
        if (!f.equipped) {
          ui.card = { uid: d.item, stash: false, view: 'info', ovf: false };
          ACT['stash-put']();
        }
        return;
      }
      if (e && e.shiftKey) {
        // Shift+点击：分解背包物品；稀有物品要再点一次确认
        if (f.equipped) {
          ui.invMsg = G.T('穿在身上的装备要先卸下才能分解');
        } else if (f.item.lk) {
          ui.salvArm = { uid: null, t: 0 };
          ui.sel = d.item;
          ui.invMsg = G.T('已锁定，先解锁（Ctrl+点击）');
        } else if (f.item.rarity >= 2 && !(ui.salvArm.uid === d.item && now - ui.salvArm.t < 3000)) {
          ui.salvArm = { uid: d.item, t: now };
          ui.sel = d.item;
          ui.invMsg = f.item.rarity === 3 ? G.TF('再 Shift+点击一次，确认分解{r}武器「{name}」', { r: G.RARITY_NAME[3], name: G.itemName(f.item) }) : f.item.rarity === 4 ? G.TF('再 Shift+点击一次，确认分解{r}「{name}」', { r: G.RARITY_NAME[4], name: G.itemName(f.item) }) : G.TF('再 Shift+点击一次，确认分解{r}物品「{name}」', { r: G.RARITY_NAME[f.item.rarity], name: G.itemName(f.item) });
          G.sfx('click');
        } else {
          ui.salvArm = { uid: null, t: 0 };
          if (G.salvage(f.item)) {
            if (ui.sel === d.item) ui.sel = null;
            ui.fresh.delete(d.item);
            ui.invMsg = '';
            G.sfx('craft');
          }
        }
        ui.lastSel = { uid: null, t: 0 };
        render();
        return;
      }
      // 双击背包物品 → 装备（触屏：450 ms 内点同一格算点两下，穿上并收起卡片）
      if (ui.tab === 'inv' && !f.equipped && ui.lastSel.uid === d.item && now - ui.lastSel.t < (touchOn() ? 450 : 380)) {
        ui.lastSel = { uid: null, t: 0 };
        closeCard();
        ui.sel = d.item;
        equipSel(f.item);
        return;
      }
      ui.lastSel = { uid: d.item, t: now };
      if (ui.sel !== d.item) {
        ui.invMsg = '';
        G.sfx('click');
      }
      // 开卡：桌面上背包页的背包物品等双击窗口过了才开；身上的、仓库页的没有双击动作，马上开；
      // 键盘 / 脚本触发的点击（detail 为 0）不会是双击的第一下，也马上开
      clickItem(d.item, false, f.equipped || ui.tab === 'stash' || !e || e.detail === 0);
    },
    equip() {
      const f = selItem();
      if (!f) return;
      if (ui.card && G.equip(f.item)) {
        // 卡片里点「装备」：穿上后收起卡片（物品已经从格子里挪到装备栏）
        closeCard();
        ui.invMsg = '';
        G.sfx('pickup');
        return render();
      }
      equipSel(f.item);
    },
    // ---- 卡片和小菜单（docs/ui.md）----
    'card-close'() {
      closeCard();
      ui.zcard = null; // wm-focus：地图的区域卡 / 余烛殿卡的 ✕ 也收起（以前只收物品卡，点了不动）
      G.sfx('click');
      render();
    },
    cmp() {
      if (!ui.card) return;
      ui.card.view = ui.card.view === 'cmp' ? 'info' : 'cmp';
      G.sfx('click');
      render();
    },
    more() {
      ui.pop = ui.pop && ui.pop.kind === 'more' ? null : { kind: 'more', at: '.sheet [data-act="more"]' };
      G.sfx('click');
      render();
    },
    filter() {
      ui.pop = ui.pop && ui.pop.kind === 'filter' ? null : { kind: 'filter', at: '[data-act="filter"]' };
      closeCard();
      G.sfx('click');
      render();
    },
    hint() {
      uiSeenMark(ui.tab);
      ui.pop = ui.pop && ui.pop.kind === 'hint' ? null : { kind: 'hint', at: portraitUi() ? '#panel-body .ui-q' : '#panel-q' };
      G.sfx('click');
      render();
    },
    // 帮助页：换话题
    topic(d) {
      ui.helpTopic = d.topic;
      G.sfx('click');
      render();
    },
    sub(d) {
      if (ui.tab === 'skills') {
        ui.skSub = d.sub === 'sup' || d.sub === 'learn' ? d.sub : 'skills';
        closeCard();
        ui.picker = null;
      } else ui.charSub = d.sub === 'codex' || d.sub === 'lore' ? d.sub : 'stats';
      G.sfx('click');
      render();
    },
    'stash-view'(d) {
      ui.stashView = d.v === 'bag' ? 'bag' : 'stash';
      closeCard();
      G.sfx('click');
      render();
    },
    // ---- 共享仓库（class-d2）----
    stash() {
      // 旧入口（背包页的「共享仓库」按钮）：现在是单独的「仓库」页签
      G.sfx('click');
      open('stash');
    },
    'stash-page'(d) {
      ui.stashPage = +d.p | 0;
      ui.stashView = 'stash';
      closeCard();
      G.sfx('click');
      render();
    },
    'stash-take'(d, a) {
      // 窄屏 / 触屏：点仓库格先出卡片（「取出」在卡片里），免得手一滑就挪了东西；桌面照旧点一下就取
      if (a && a.classList.contains('cell') && compactUi()) {
        if (ui.lastSel.uid === d.uid && performance.now() - ui.lastSel.t < 450) return;
        ui.lastSel = { uid: d.uid, t: performance.now() };
        G.sfx('click');
        return clickItem(d.uid, true);
      }
      closeCard();
      stashTake(d.uid);
      render();
    },
    'stash-put'() {
      const f = selItem();
      if (!f || f.equipped) return;
      stashPut(f.item);
      render();
    },
    unequip() {
      const f = selItem();
      if (!f) return;
      const ok = G.unequip(f.item.slot);
      ui.invMsg = ok ? '' : G.T('背包已满，无法卸下');
      if (ok) closeCard();
      G.sfx('click');
      render();
    },
    salvage() {
      const f = selItem();
      if (!f) return;
      if (f.item.lk) {
        ui.salvArm = { uid: null, t: 0 };
        ui.invMsg = G.T('已锁定，先解锁');
        render();
        return;
      }
      const now = performance.now();
      if (f.item.rarity >= 3 && !(ui.salvArm.uid === f.item.uid && now - ui.salvArm.t < 4000)) {
        // 烬铸武器 / 渊契：第一次点只是上膛，4 秒内再点一次「分解」才真的分解
        ui.salvArm = { uid: f.item.uid, t: now };
        ui.invMsg = G.TF('再点一次「分解」确认：分解「{name}」可得 {got}', { name: G.itemName(f.item), got: G.TF('{n} 火星', { n: G.salvageSpark(f.item) }) });
        G.sfx('click');
        render();
        return;
      }
      ui.salvArm = { uid: null, t: 0 };
      if (G.salvage(f.item)) {
        ui.sel = null;
        ui.invMsg = '';
        G.sfx('craft');
      } else {
        ui.invMsg = G.T('无法分解这件物品');
      }
      render();
    },
    'salvage-all'() {
      const plan = bulkPlan();
      if (!plan.length) return render();
      const key = plan.map((it) => it.uid).join();
      const rares = plan.filter((it) => it.rarity === 2).length;
      const now = performance.now();
      // 含稀有、这一批里真有稀有：第一下只上膛，显示件数和预计收获，BULK_ARM_MS 内再点一次才分解
      if (rares && !(ui.bulkArm && ui.bulkArm.key === key && now - ui.bulkArm.t < BULK_ARM_MS)) {
        clearTimeout(ui.bulkTimer);
        ui.bulkArm = { key, t: now };
        ui.bagMsg = G.TF('<b class="bulk-arm">再点一次确认</b><span>分解 {n} 件（稀有 {r}）</span><i></i><span>得到</span>', { n: plan.length, r: rares }) + bulkExpectHtml(plan);
        ui.bulkTimer = setTimeout(() => {
          if (!ui.bulkArm || ui.bulkArm.t !== now) return;
          bulkDisarm();
          if (ui.isOpen && ui.tab === 'inv') render();
        }, BULK_ARM_MS);
        G.sfx('click');
        return render();
      }
      bulkDisarm();
      const r = G.salvageBulk(bulkCap(), bulkKeep);
      if (r) {
        // 一行小结：分解了几件、换回了什么
        const parts = [];
        if (r.byRarity[0]) parts.push(G.TF('普通 {n}', { n: r.byRarity[0] }));
        if (r.byRarity[1]) parts.push(G.TF('魔法 {n}', { n: r.byRarity[1] }));
        if (r.byRarity[2]) parts.push(G.TF('稀有 {n}', { n: r.byRarity[2] }));
        ui.bagMsg = G.TF('<b>分解了 {n} 件</b>', { n: r.n }) + '<span>' + parts.join(' · ') + '</span><i></i>' + G.T('<span>获得</span>') + sparkRes(r.spark);
        for (const uid of Array.from(ui.fresh)) if (!findItem(uid)) ui.fresh.delete(uid);
        if (ui.sel && !findItem(ui.sel)) ui.sel = null;
        G.sfx('craft');
      }
      render();
    },
    lock() {
      const f = selItem();
      if (ui.pop && ui.pop.kind === 'more') ui.pop = null;
      if (f) toggleLock(f.item);
    },
    sort() {
      ui.pop = null;
      G.sortBag();
      G.sfx('click');
      render();
    },
    // 存档里的布尔选项开关
    opt(d) {
      const o = G.save.opts;
      if (!(d.opt in o)) return;
      o[d.opt] = !o[d.opt];
      G.persist();
      if (d.opt === 'mute' && G.audio) G.audio.apply();
      G.sfx('click');
      render();
    },
    // 画质：立即生效并存档
    quality(d) {
      if (G.QUALITY_IDS.indexOf(d.q) < 0) return;
      G.save.opts.quality = d.q;
      if (G.world.setQuality) G.world.setQuality(d.q);
      G.persist();
      G.sfx('click');
      render();
    },
    // 音乐来源（music-ai）：录制 = assets/music 里做好的乐曲（默认，存档里没有这个键）；生成 = score.js 现场合成
    cutin(d) {
      if (G.CUTIN_MODES.indexOf(d.v) < 0) return;
      G.setCutinMode(d.v);
      G.persist();
      G.sfx('click');
    },
    musicsrc(d) {
      const o = G.save.opts;
      if (d.v === 'gen') o.musicSrc = 'gen';
      else if (d.v === 'rec') delete o.musicSrc;
      else return;
      G.persist();
      G.sfx('click');
      render();
    },
    normmode(d) {
      const o = G.save.opts;
      o.autoWhite = d.mode !== 'manual';
      o.autoSalvage = d.mode === 'scrap';
      G.persist();
      G.sfx('click');
      render();
    },
    drop() {
      const f = selItem();
      if (ui.pop && ui.pop.kind === 'more') ui.pop = null;
      const p = cardPoint();
      if (f && !f.equipped) askDrop(f.item, p.x, p.y);
    },
    'drop-yes'() {
      const c = ui.confirm;
      ui.confirm = null;
      const f = c && !c.kind ? findItem(c.uid) : null;
      if (f && !f.equipped) dropToGround(f.item);
      render();
    },
    'drop-no'() {
      // 丢弃确认、换宝石确认共用的「取消」：什么都不做
      ui.confirm = null;
      G.sfx('click');
      render();
    },
    'tut-reset'() {
      // 从头再看一遍：看过的记录清空、「新手提示」开关打开（写成 true，所有角色共用），每页的一次性说明也重新出
      G.save.tut = {};
      G.save.opts.hints = true;
      uiSeenClear();
      G.persist();
      coach.cur = null;
      coach.state = '';
      coach.gapT = 0;
      coach.vet = false; // 玩家自己要求从头再看一遍：基础操作的提示也照出
      coach.ever = { moved: 0, cast: [false, false, false, false, false], rolled: false };
      el.coach.className = '';
      ui.tutMsg = G.T('已重置，提示会在用得上的时候再次出现');
      G.sfx('click');
      render();
    },
    codex() {
      // 图鉴在「属性」页签的「图鉴」子页
      ui.charSub = 'codex';
      G.sfx('click');
      open('char');
    },

    // ---- 技能 ----
    // 点列表的一行 / 技能栏的一格：桌面换中间那张卡片；窄屏开它的卡片（再点一次收起）
    'sk-sel'(d) {
      const k = d.skill;
      if (!skValid(k)) return;
      ui.picker = null;
      if (compactUi()) {
        const same = ui.card && ui.card.sk === k;
        closeCard();
        if (!same) ui.card = { sk: k };
      } else ui.skSel = k;
      G.sfx('click');
      render();
    },
    'sup-sel'(d) {
      const same = ui.card && ui.card.sup === d.sup;
      closeCard();
      if (!same && G.SUPPORTS[d.sup]) ui.card = { sup: d.sup };
      G.sfx('click');
      render();
    },
    'pick-back'() {
      ui.picker = null;
      G.sfx('click');
      render();
    },
    // 辅助卡的「镶到」：镶进那个技能的第一个空槽（镶在别处的先取下来）
    'sup-put'(d) {
      const socks = G.save.sockets[d.skill] || [];
      let idx = -1;
      for (let i = 0; i < 3 && idx < 0; i++) if (!socks[i]) idx = i;
      if (idx < 0 || !G.supportFits(d.skill, d.sup)) return G.sfx('deny');
      const loc = supLocation(d.sup);
      if (loc) G.socketSupport(loc.skill, loc.idx, null);
      if (G.socketSupport(d.skill, idx, d.sup)) G.sfx('gem');
      else if (loc) G.socketSupport(loc.skill, loc.idx, d.sup); // 没镶上：放回原处
      render();
    },
    'sup-take'(d) {
      const loc = supLocation(d.sup);
      if (loc) G.socketSupport(loc.skill, loc.idx, null);
      G.sfx('click');
      render();
    },
    autosum(d) {
      G.toggleAutoSummon(d.skill, undefined, true);
      render();
    },
    // 弹药匠的装填槽：装上这一种 / 已经装着就卸下
    imbslot(d) {
      G.imbueSlot(G.save.imbue === d.skill ? null : d.skill);
      G.sfx('click');
      render();
    },
    bind(d) {
      const slot = +d.slot;
      G.bindSkill(slot, G.save.bar[slot] === d.skill ? null : d.skill);
      G.sfx('click');
      render();
    },
    socket(d) {
      const idx = +d.idx;
      const socks = G.save.sockets[d.skill];
      if (socks && socks[idx]) {
        // 已镶嵌：点击取下
        G.socketSupport(d.skill, idx, null);
        ui.picker = null;
      } else if (ui.picker && ui.picker.skill === d.skill && ui.picker.idx === idx) {
        ui.picker = null;
      } else {
        ui.picker = { skill: d.skill, idx };
      }
      G.sfx('click');
      render();
    },
    // 换刻式：点哪个换哪个（扣费、战斗中拒绝都在 G.setVariant 里），结果写在这张卡下面
    variant(d) {
      const id = d.skill;
      if (!G.VARIANTS[id]) return;
      const r = G.setVariant(id, d.v);
      const nm = varName(id, d.v);
      const kept = r.ok && d.v !== 'c' && G.save.variants[id] === 'c'; // 渊式选着、渊契没戴：改的是替下的那种
      ui.varMsg = r.ok
        ? { id, text: r.same ? G.TF('已经是「{v}」', { v: nm }) : kept ? G.TF('渊契没戴时用「{v}」，戴上恢复渊式', { v: nm }) + (r.cost ? G.TF('（用掉 {n} 火星）', { n: r.cost }) : '') : G.TF('「{sk}」换成了「{v}」', { sk: G.SKILLS[id].name, v: nm }) + (r.cost ? G.TF('，用掉 {n} 火星', { n: r.cost }) : G.T('（免费）')) }
        : { id, text: r.msg, bad: true };
      G.sfx(r.ok && !r.same ? 'gem' : r.ok ? 'click' : 'deny');
      render();
      retip();
    },
    // 技能点（skillpt-live）：「学会 · 1 点」第一下选中（按钮变成「再点一次学会」），几秒内再点同一个才真的学会
    learn(d) {
      const id = d.skill;
      const sk = G.SKILLS[id];
      if (!sk) return;
      clearTimeout(ui.learnTimer);
      ui.forgetArm = null;
      const why = G.learnBlock(id);
      if (why) {
        ui.learnArm = null;
        ui.learnMsg = '<span class="bad">' + (why === 'known' ? G.TF('「{name}」已经学会了', { name: sk.name }) : why === 'pts' ? G.T('没有技能点') : G.TF('学不了「{name}」', { name: sk.name })) + '</span>';
        G.sfx('deny');
        render();
        return;
      }
      if (ui.learnArm !== id) {
        ui.learnArm = id;
        ui.learnMsg = '';
        ui.learnTimer = setTimeout(() => {
          ui.learnArm = null;
          if (ui.isOpen && ui.tab === 'skills') render();
        }, ARM_MS);
        G.sfx('click');
        render();
        return;
      }
      ui.learnArm = null;
      const r = G.learnSkillPt(id);
      if (r && isSummon(id)) summonPing(); // 学会召唤技能：等着出召唤提示（原来是捡到召唤宝石时）
      ui.learnMsg = !r ? '<span class="bad">' + G.TF('学不了「{name}」', { name: sk.name }) + '</span>' :
        G.TF('学会了「{name}」', { name: sk.name }) + (r.slot >= 0 ? G.TF('，已放进技能栏的 <kbd>{key}</kbd>', { key: KEY_LABEL[r.slot] }) : G.T('，技能栏满了：点它卡片上的按键标签绑定'));
      render();
      retip();
    },
    // 遗忘：同上，两下确认。忘掉以后列表跳回默认的那一行
    forget(d) {
      const id = d.skill;
      const sk = G.SKILLS[id];
      if (!sk || G.forgetBlock(id)) return;
      clearTimeout(ui.learnTimer);
      ui.learnArm = null;
      if (ui.forgetArm !== id) {
        ui.forgetArm = id;
        ui.learnTimer = setTimeout(() => {
          ui.forgetArm = null;
          if (ui.isOpen && ui.tab === 'skills') render();
        }, ARM_MS);
        G.sfx('click');
        render();
        return;
      }
      ui.forgetArm = null;
      const r = G.forgetSkill(id);
      if (r) {
        ui.learnMsg = G.TF('忘掉了「{name}」，退回 1 点技能点', { name: sk.name }) + (r.sups.length ? G.TF('，{n} 颗辅助宝石回到了辅助宝石栏', { n: r.sups.length }) : '');
        if (ui.skSel === id) ui.skSel = null;
        if (ui.card && ui.card.sk === id) closeCard();
      }
      render();
    },
    pick(d) {
      const pk = ui.picker;
      if (!pk) return;
      // 一颗辅助宝石只能镶在一处：先从原来的技能上取下再镶过来
      const loc = supLocation(d.sup);
      if (loc) G.socketSupport(loc.skill, loc.idx, null);
      if (G.socketSupport(pk.skill, pk.idx, d.sup)) G.sfx('gem');
      ui.picker = null;
      render();
    },

    // ---- 天赋 ----
    node(d) {
      // 触屏：先出节点卡，按「点亮」才算（再点同一个收起）；桌面单击直接点亮 / 退回
      if (touchOn()) {
        if (ui.card && ui.card.tree === 'node' && ui.card.id === d.node) closeCard();
        else treeCard('node', d.node);
        G.sfx('click');
        return render();
      }
      treeToggle(d.node);
      render();
    },
    'node-go'() {
      if (ui.card && ui.card.tree === 'node') treeToggle(ui.card.id);
      render();
    },
    // 窄屏 / 触屏左上的「n 点可用」：汇总卡
    'tree-sum'() {
      if (ui.card && ui.card.tree === 'sum') closeCard();
      else treeCard('sum');
      G.sfx('click');
      render();
    },
    // 窄屏 / 触屏：「被动 n/m」打开职业被动那一列（没有 id），点一行看这一条的详情
    'tree-cpas'(d) {
      treeCard('cpas', d.id);
      G.sfx('click');
      render();
    },
    'tree-zoom'(d) {
      if (d.z === 'fit') ui.tv = null;
      else treeZoom(d.z === 'in' ? 0.7 : 1 / 0.7);
      treeApply();
    },
    'tree-reset'() {
      if (!ui.resetArmed) {
        ui.resetArmed = true;
        clearTimeout(ui.resetTimer);
        ui.resetTimer = setTimeout(() => {
          ui.resetArmed = false;
          if (ui.isOpen && ui.tab === 'tree') render();
        }, 3500);
        G.sfx('click');
      } else {
        disarmReset();
        if (G.resetPassives()) {
          ui.treeMsg = G.T('已重置全部天赋');

          ui.treeMsgBad = false;
          G.sfx('craft');
        }
      }
      render();
    },

    // 设置「新手提示」开关（hint-once）：一动就写进 opts.hints（之后不再按等级算默认）；关掉时亮着的那条在 updateCoach 里收起
    hints() {
      G.save.opts.hints = !hintsOn();
      G.persist();
      G.sfx('click');
      render();
    },
    // 地图页「显示主线」开关（quest D2）：存在 save.quest.off，默认开
    quest() {
      const Q = G.save.quest;
      if (!Q) return;
      Q.off = !Q.off;
      G.persist();
      G.sfx('click');
      render();
    },
    // ---- 地图 ----
    // 窄屏：点区域卡片开区域卡，再点同一张收起
    zone(d) {
      ui.zcard = ui.zcard === d.zone ? null : d.zone;
      ui.pinMsg = '';
      G.sfx('click');
      render();
    },
    // 世界地图：点地点。桌面换右边的卡片，窄屏开 / 收区域卡
    wsel(d) {
      if (compactUi()) ui.zcard = ui.zcard === d.key ? null : d.key;
      else ui.wsel = d.key;
      ui.pinMsg = '';
      G.sfx('click');
      render();
    },
    tier(d) {
      ui.mapTier = +d.tier;
      G.sfx('click');
      render();
    },
    enter(d) {
      G.sfx('click');
      const zi = +d.zone, area = d.area !== undefined ? +d.area : undefined, run = G.save.run;
      // 同一个区域、同一层里换一片（传送 / 重进）：接着用这一次的印，不再择印
      if (run && !run.pin && run.zone === zi && run.tier === ui.mapTier && G.state.zoneIdx === zi && G.state.tier === ui.mapTier && !G.state.pin) {
        G.enterZone(zi, ui.mapTier, 'resume', area);
        close();
        return;
      }
      // 渊印：轮回层级 ≥ 1 先弹择印面板（三枚印由 sealSeq 定，关掉再开还是这三枚），层级 0 直接进
      if (ui.mapTier >= 1) {
        ui.zcard = null;
        ui.sealPick = { zone: zi, tier: ui.mapTier, area, seals: G.rollSeals(zi, ui.mapTier) };
        render();
        return;
      }
      G.enterZone(zi, ui.mapTier, undefined, area);
      close();
    },
    'seal-pick'(d) {
      pickSeal(+d.i);
    },
    // 余烛殿（D5）：选层级、点燃
    'pin-tier'(d) {
      ui.pinTier = +d.tier;
      ui.pinMsg = '';
      G.sfx('click');
      render();
    },
    'pin-light'() {
      const r = G.lightPinnacle(ui.pinTier || G.PIN.minTier);
      if (!r.ok) {
        ui.pinMsg = r.msg;
        G.sfx('deny');
        render();
        return;
      }
      ui.pinMsg = '';
      G.sfx('click');
      close();
    },
    'seal-cancel'() {
      ui.sealPick = null;
      G.sfx('click');
      render();
    },
  };

  const ARM_MS = 4000; // 学会 / 遗忘的「再点一次确认」保持多久
  function disarmReset() {
    ui.resetArmed = false;
    clearTimeout(ui.resetTimer);
    ui.learnArm = null;
    ui.forgetArm = null;
    clearTimeout(ui.learnTimer);
  }

  function onPanelClick(e) {
    if (ui.noClick) return; // 拖拽松手带出来的 click：不算点击
    if (ui.tab === 'tree' && performance.now() < tpinch.block && e.target.closest('#tree-svg')) return; // 两指手势带出来的：不开卡、不点亮
    let a = e.target.closest('[data-act]');
    if (ui.tab === 'tree' && touchOn() && e.target.closest('#tree-svg')) a = treePick(e); // 触屏点盘面：离手指最近的节点（treePick）
    // 这一页里点了任何东西：一次性提示以后不再自动出（docs/ui.md「说明文字」）
    if (el.body.contains(e.target) && PAGE_HINTS[ui.tab] && !uiSeen(ui.tab) && (!a || a.dataset.act !== 'hint')) {
      uiSeenMark(ui.tab);
      if (!a) render();
    }
    // 小菜单、卡片开着时，点到外面就收起（点到另一件物品：卡片直接换内容，见 ACT.sel）
    const act = a && !a.disabled ? a.dataset.act : '';
    let shut = false;
    if (ui.pop && !e.target.closest('.ui-pop') && act !== ui.pop.kind) {
      ui.pop = null;
      shut = true;
    }
    if (ui.card && !e.target.closest('.sheet') && !e.target.closest('.ui-pop') && act !== 'sel' && act !== 'sk-sel' && act !== 'sup-sel' && act !== 'trd-card' && act !== 'sm-pick' && !(act === 'stash-take' && a.classList.contains('cell')) && !(ui.card.tree && (act === 'node' || act === 'tree-sum' || act === 'tree-zoom')) && !e.target.closest('#confirm')) {
      closeCard();
      shut = true;
    }
    if (ui.zcard !== null && !e.target.closest('.sheet') && !e.target.closest('.ui-pop') && act !== 'zone') {
      ui.zcard = null;
      shut = true;
    }
    if (shut && !act) {
      render();
      return;
    }
    // 选择器 / 确认框开着时，点到别处就先收起
    if (ui.picker && !e.target.closest('#picker') && !(a && a.dataset.act === 'socket') && closePicker() && !(a && !a.disabled)) render();
    if (ui.confirm && !e.target.closest('#confirm')) {
      ui.confirm = null;
      renderConfirm();
    }
    if (!a || a.disabled) return;
    if (a.dataset.act !== 'salvage-all') {
      ui.bagMsg = '';
      if (ui.bulkArm) bulkDisarm();
    }
    ui.invOk = '';
    if (a.dataset.act !== 'tut-reset') ui.tutMsg = '';
    ACT[a.dataset.act](a.dataset, a, e);
  }

  // 右键：背包物品 → 装备；身上的装备 → 卸下
  function onPanelContext(e) {
    e.preventDefault();
    clearTimeout(ui.cardTimer); // 单击后马上右键：不再弹出卡片
    ui.cardTimer = 0;
    if (drag.on) return cancelDrag();
    const c = e.target.closest('[data-item]');
    if (!c || !c.dataset.act || c.dataset.act === 'sm-pick') return; // 铁匠页右键不穿不卸
    const f = findItem(c.dataset.item);
    if (!f) return;
    if (e.ctrlKey && e.button === 0) return toggleLock(f.item); // Mac：Ctrl+左键会变成右键菜单，这里当锁定 / 解锁
    ui.bagMsg = '';
    ui.sel = f.item.uid;
    if (f.equipped) {
      ui.invMsg = G.unequip(f.item.slot) ? '' : G.T('背包已满，无法卸下');
      G.sfx('click');
      render();
    } else {
      ui.fresh.delete(f.item.uid);
      equipSel(f.item);
    }
  }

  // ---------- 锁定 ----------
  function toggleLock(item) {
    const on = G.toggleLock(item);
    if (on === null) return;
    ui.sel = item.uid;
    ui.salvArm = { uid: null, t: 0 };
    ui.bagMsg = '';
    if (ui.bulkArm) bulkDisarm();
    ui.invMsg = '';
    ui.invOk = on ? G.TF('已锁定「{name}」', { name: G.itemName(item) }) : G.TF('已解锁「{name}」', { name: G.itemName(item) });
    G.sfx('click');
    render();
  }

  // ---------- 丢到地上 ----------
  function dropToGround(item) {
    const name = G.itemName(item);
    const color = G.RARITY_COLOR[item.rarity];
    const icon = itemIcon(item);
    if (!G.dropItem(item)) {
      ui.invMsg = G.T('现在不能丢弃物品');
      return false;
    }
    if (ui.sel === item.uid) ui.sel = null;
    ui.fresh.delete(item.uid);
    ui.invMsg = '';
    ui.invOk = G.TF('丢下了「{name}」', { name }); // 背包开着时写在背包的绿字里（toast-zero）
    G.sfx('drop');
    return true;
  }
  // 稀有物品先问一句；其余直接丢
  function askDrop(item, x, y) {
    if (item.rarity >= 2) {
      ui.confirm = { uid: item.uid, x, y };
      G.sfx('click');
    } else {
      dropToGround(item);
    }
    render();
  }
  function renderConfirm() {
    const box = el.confirm;
    const c = ui.confirm;
    const f = c && ui.isOpen && ui.tab === 'inv' ? findItem(c.uid) : null;
    if (!f || f.equipped) {
      ui.confirm = null;
      box.classList.remove('on');
      return;
    }
    box.innerHTML =
      '<div class="cf-top">' + itemIcon(f.item) + '<div><b style="color:' + G.RARITY_COLOR[f.item.rarity] + '">' + esc(G.itemName(f.item)) + '</b>' +
      G.T('<span>把这件稀有物品丢到地上？<br>离开区域后消失。</span></div></div>') +
      G.T('<div class="cf-row"><button type="button" tabindex="-1" class="btn danger" data-act="drop-yes">丢下</button>') +
      G.T('<button type="button" tabindex="-1" class="btn" data-act="drop-no">取消</button></div>');
    box.classList.add('on');
    box.style.left = Math.round(G.clamp(c.x - box.offsetWidth / 2, 8, G.viewW() - box.offsetWidth - 8)) + 'px';
    box.style.top = Math.round(G.clamp(c.y - box.offsetHeight - 12, 8, G.viewH() - box.offsetHeight - 8)) + 'px';
  }

  // ============================================================
  // 余烛殿（D5）：魂灯（HUD 左上 3 个小烛，纯 CSS，不画图标画布）、首领血条上的阶段名、地图页的「余烛殿」节点
  // ============================================================
  const pinHud = { box: null, key: '', bkey: '' };
  const PIN_PHASE = [G.T('残焰'), G.T('熄灯'), G.T('冠焰')];
  // ============================================================
  // 主线追踪条（quest D1）：右上小地图正下方，三行字（主线 k/11 · 做什么 · 怎么做），按住 Alt 多出等级、奖励和一句背景。
  // 只有 DOM（WebGL draw 0 增加）。每帧只比几个整数 / 布尔（步数、存档代数、要不要显示），内容最多每秒重算两次
  // ============================================================
  const qh = { root: null, k: null, goal: null, how: null, alt: null, n: -1, epoch: -1, vis: null, key: '', at: 0, pulse: false, doneQ: [], done: null, log: [] };
  // 完成一步（toast-zero：不弹 toast）：追踪条自己亮 QDONE_MS 毫秒「主线 n/N 完成」+ 得到的火星，再换成下一步；火星也记一行拾取记录
  const QDONE_MS = 3000, QDONE_MS_BARE = 1500;
  function initQuestHud() {
    const r = (qh.root = document.createElement('div'));
    r.id = 'quest';
    r.innerHTML = '<div class="q-k"></div><div class="q-goal"></div><div class="q-how"></div><div class="q-alt"></div><div class="q-h">' + G.T('按住 <kbd>Alt</kbd> 查看详情') + '</div>';
    qh.k = r.children[0];
    qh.goal = r.children[1];
    qh.how = r.children[2];
    qh.alt = r.children[3];
    $('hud').appendChild(r);
  }
  const sparkIcon = () => ibox(IC.spark(), 'curb');
  // 第 n 步（0 起）现在该显示的三行和 Alt 详情。首领等级、区域等级按 G.ZONES 现算
  function questView(n) {
    const q = G.QUEST[n], st = G.state, S = G.save;
    const Z = q.zone ? G.ZONES.find((z) => z.id === q.zone) : null;
    let goal = q.l1 || '', how = q.l2 || '';
    if (q.kind === 'boss') {
      goal = G.TF('击败{name}', { name: G.BOSSES[Z.boss].name });
      how = q.l2 || G.TF('首领 {lv} 级', { lv: Z.level + G.QUEST_BOSS_LV });
    } else if (q.kind === 'in') {
      goal = G.TF('去{zone}', { zone: Z.name });
      // 本区首领倒下、传送门还在：指传送门（按 F 打开地图，portal-interact）；传送门没了（重进过区域）：按 M 开地图
      how = st.portal && !st.pin ? G.T('走近传送门按 F，在地图上选它') : q.l2 || G.T('按 M 打开地图选它');
    }
    const det = [];
    if (Z) det.push(G.TF('怪物 {lv} 级 · 首领 {blv} 级（你 {plv} 级）', { lv: Z.level, blv: Z.level + G.QUEST_BOSS_LV, plv: S.level }));
    else det.push(G.TF('层级 1 怪物等级 +{n}（你 {plv} 级）', { n: G.TIER_LEVELS, plv: S.level }));
    det.push(q.rw ? G.TF('奖励 {n} 火星', { n: G.sparkAmt(q.rw, Z ? Z.level : G.sparkLvl()) }) : G.T('首次击败另得 2 点天赋'));
    return { k: G.TF('主线 {n}/{total}', { n: n + 1, total: G.QUEST_N }), goal, how, det, lore: q.lore };
  }
  function updateQuestHud(now) {
    const Q = G.save.quest, st = G.state;
    const n = Q ? Q.n : G.QUEST_N;
    // 第一次进区时右上「正在载入场景…」那一条正好压在追踪条上：素材就绪前先不显示，就绪后淡入（quest D2）
    const can = !!(Q && !Q.off && !ui.intro && !story.on && !menu.title && !menu.pause && !(G.world.assetsLoading && G.world.assetsLoading()));
    // 完成提示：一条一条放（同一时刻完成两步时排着）；看不见追踪条时（面板、载入中）先等着
    if (qh.done && now - qh.done.at >= (qh.done.got ? QDONE_MS : QDONE_MS_BARE)) {
      qh.done = null;
      qh.root.classList.remove('done');
      qh.key = '';
      qh.pulse = true;
    }
    if (!qh.done && qh.doneQ.length && can) {
      qh.done = qh.doneQ.shift();
      qh.done.at = now;
      qh.key = '';
      qh.pulse = false;
    }
    if (!Q || Q.off) {
      qh.doneQ.length = 0; // 关了「显示主线」：完成提示不排着（拾取记录里照样有火星那一行）
      if (qh.done) qh.root.classList.remove('done');
      qh.done = null;
    }
    const vis = can && (n < G.QUEST_N || !!qh.done);
    if (vis !== qh.vis) {
      qh.vis = vis;
      qh.root.classList.toggle('on', vis);
      document.body.classList.toggle('quest-on', vis);
    }
    if (G.saveEpoch !== qh.epoch) {
      // 换了存档（读档 / 新游戏）：不亮
      qh.epoch = G.saveEpoch;
      qh.n = n;
      qh.pulse = false;
      qh.key = '';
      qh.doneQ.length = 0;
      qh.done = null;
      qh.root.classList.remove('done');
    } else if (n !== qh.n) {
      if (n > qh.n && !qh.done && !qh.doneQ.length) qh.pulse = true;
      qh.n = n;
      qh.key = '';
    }
    if (!vis) return;
    if (qh.done) {
      if (!qh.key) {
        qh.key = 'done';
        const d = qh.done;
        qh.k.textContent = G.TF('主线 {n}/{total} 完成', { n: d.n, total: G.QUEST_N });
        qh.goal.textContent = d.got ? G.TF('获得 {n} 火星', { n: d.got }) : '';
        qh.how.textContent = '';
        qh.root.classList.remove('pulse');
        qh.root.classList.add('done');
      }
      return;
    }
    if (qh.key && now - qh.at < 500 && !qh.pulse) return;
    qh.at = now;
    const key = n + '|' + (st.portal && !st.pin ? 1 : 0) + '|' + G.save.level;
    if (key !== qh.key && n < G.QUEST_N) {
      qh.key = key;
      const v = questView(n);
      qh.k.textContent = v.k;
      qh.goal.textContent = v.goal;
      qh.how.textContent = touchText(v.how);
      qh.alt.innerHTML = v.det.map((t) => '<div>' + esc(t) + '</div>').join('') + '<div class="q-lore">' + (v.lore.match(/[^，。]+[，。]?/g) || []).map((c) => '<span>' + esc(c) + '</span>').join('') + '</div>';
    }
    // 换步骤时亮一下（1.2 秒）；首领醒着时不亮，打完再亮
    if (qh.pulse && !(st.boss && st.boss.awake && !st.boss.dead)) {
      qh.pulse = false;
      qh.root.classList.remove('pulse');
      void qh.root.offsetWidth; // 重新开始动画
      qh.root.classList.add('pulse');
    }
  }
  // game.js 推进主线时调：n 完成到第几步，got 这次得的火星（首领步为 null）
  function questDone(n, got) {
    const has = got > 0;
    qh.doneQ.push({ n, got: has ? got : null, at: 0 });
    qh.log.push(G.TF('主线 {n}/{total} 完成', { n, total: G.QUEST_N }) + (has ? ' · ' + G.TF('{n} 火星', { n: got }) : ''));
    if (qh.log.length > 20) qh.log.shift();
    if (has) feedPush({ key: 'quest' + n, icon: sparkIcon(), name: G.TF('主线奖励 · {n} 火星', { n: got }), color: '#ffd98a', pr: 4 });
  }

  // ============================================================
  // 主线旁白卡（quest D3）：首领步 / 进轮回层级 1 在这次游戏里真正完成时（G.onQuest，读档推算的不算）放一张两行的旁白卡，
  // 和开场故事的字幕框同一个样子。不在战斗里放：排着，等没有醒着的敌人、没有敌方预警圈连续 1 秒，完成提示和掉落飘字都出完了再放。
  // 每个角色每张卡只放一次（开始放时记进 save.quest.told 并马上存档）。点卡片、回车或 Esc 跳过；不受「显示主线」开关影响。
  // story-pack：同一个卡片、同一条队列还放这几种（一次只放一张，不会叠在一起；摆放照旧由 msgLayout 管）：
  //   area 区域卡：第一次进这一片地图，大字写这一片的名字，下面一行「区域 · 区域的一句话」。要求安静（同上）但不等首领倒下的 1.5 秒；放起来以后敌人醒了也不提前收；
  //   boss 首领开场白：首领醒来时插到队首，不等安静、不因为在打而收起（这一次进区每只首领放一次）。不接点击（打架时点画面是走路 / 施法）；
  //   say 说话的人（拾烬客、安静的游魂）：卡片左上角写名字。拾烬客醒来时说一句（只在没看过时出卡，交易面板上一直写着）；游魂是 F 听它说的，马上放。
  // 区域卡 / 开场白 / 说话记进 save.seen（G.see），「见闻」页按它列；自动测试默认关（G.storyOn，window.__noStory）。只碰 DOM，不取随机数、不改模拟用到的状态
  // ============================================================
  const NARR_IN = 0.4, NARR_GAP = 0.5, NARR_OUT = 0.6, NARR_SKIP = 0.25; // 淡入、第二行晚多少、淡出、跳过时的淡出（秒）
  const nc = { root: null, who: null, l1: null, l2: null, q: [], cur: null, last: 0, epoch: -1, gapAt: 0, held: false, bossSeen: new WeakSet() };
  function initNarr() {
    const r = (nc.root = document.createElement('div'));
    r.id = 'narr';
    r.setAttribute('role', 'status');
    r.innerHTML = '<p></p><p></p><b class="nw"></b>'; // 说话的人的名签放在最后（两行的顺序和以前一样），画在卡片上沿
    nc.l1 = r.children[0];
    nc.l2 = r.children[1];
    nc.who = r.children[2];
    r.addEventListener('mousedown', (e) => {
      if (nc.cur && nc.cur.kind === 'boss') return; // 开场白在打的时候放：不接点击（CSS 里也是 pointer-events: none）
      e.stopPropagation(); // 点卡片只是跳过，不是游戏输入
      e.preventDefault();
      narrSkip();
    });
    document.body.appendChild(r);
    G.onQuest((e) => {
      const q = G.QUEST[e.step - 1];
      if (window.__noNarr || !q || !q.nar || q.id !== e.id || G.questTold(e.id)) return; // __noNarr：自动测试默认关（见 test/smoke.mjs），旁白那几步再打开
      narrPush({ id: e.id, kind: 'nar', lines: q.nar });
    });
  }
  // 排一张卡（同一个 id 已经在放 / 在排就不再排）。front：插到队首（首领开场白）
  function narrPush(it, front) {
    if ((nc.cur && nc.cur.id === it.id) || nc.q.some((x) => x.id === it.id)) return false;
    Object.assign(it, { at: performance.now(), epoch: G.saveEpoch, calm: 0 });
    if (front) nc.q.unshift(it);
    else nc.q.push(it);
    return true;
  }
  // 这张卡还要不要放：主线卡看 quest.told；区域卡、拾烬客的话看 save.seen（游魂说话之前已经记过，开场白每次进区都放）
  // 故事卡（区域卡、开场白、拾烬客、游魂）在故事关掉以后也算过期：排上之后才关的（测试页先载入、install 才关故事）不放
  const narrStale = (it) => it.epoch !== G.saveEpoch || (it.kind === 'nar' ? G.questTold(it.id) : !G.storyOn() || ((it.kind === 'area' || it.kind === 'trader') && G.seen(it.id)));
  // 区域卡：第一次进这一片（HUD 发现换了区时调）。余烛殿、关掉故事时不放
  function narrArea(st) {
    if (!G.storyOn() || st.pin || !st.zone) return;
    const zd = st.zone.def, k = 'a.' + zd.id + '.' + (zd.area | 0);
    if (G.seen(k) || !G.STORY_KEYS.includes(k)) return;
    const z = G.ZONES[st.zoneIdx] || zd;
    narrPush({ id: k, kind: 'area', lines: zd.areaName ? [zd.areaName, G.TF('{region} · {desc}', { region: z.name, desc: z.desc })] : [z.name, z.desc] });
  }
  // 首领开场白：区域首领醒来的那一帧（首领条发现 bossUp 时调）。残影、熄烛者没有
  function narrBoss(b) {
    const B = b && G.STORY.boss[b.bossKind];
    if (!G.storyOn() || !B || b !== G.state.boss || b.pin || b.name !== G.BOSSES[b.bossKind].name || nc.bossSeen.has(b)) return;
    nc.bossSeen.add(b);
    const id = 'b.' + b.bossKind;
    for (let i = nc.q.length - 1; i >= 0; i--) if (nc.q[i].id === id) nc.q.splice(i, 1);
    if (nc.cur && nc.cur.kind !== 'boss') narrSkip(); // 正在放的别的卡收起，开场白接着放
    narrPush({ id, kind: 'boss', lines: [B.line], who: b.name }, true);
  }
  // 拾烬客说哪一句：先放首领倒下以后的话（按区域顺序，第一句没看过的），都看过了放这一区的招呼。同一个拾烬客记在 enc 上，面板上写同一句
  function traderLine(enc) {
    if (enc.line) return enc.line;
    const S = G.save, T = G.STORY.trader;
    let key = '';
    for (const z of G.ZONES) if (S.cleared && typeof S.cleared[z.id] === 'number' && T.after[z.id] && !G.seen('ta.' + z.id)) {
      key = 'ta.' + z.id;
      break;
    }
    const zid = (G.state.zone && G.state.zone.def.id) || 'ash';
    if (!key) key = 'tg.' + (T.greet[zid] ? zid : 'ash');
    const k2 = key.split('.');
    return (enc.line = { key, text: (k2[0] === 'ta' ? T.after : T.greet)[k2[1]] });
  }
  // game.js 拾烬客醒来时调：没看过这一句才出卡
  function traderWake(enc) {
    if (!G.storyOn() || !enc) return;
    const L = traderLine(enc);
    if (!G.seen(L.key)) narrPush({ id: L.key, kind: 'trader', lines: [L.text], who: G.ENCOUNTERS.trader.name });
  }
  // 交易面板打开：这一句已经写在面板上了，算看过，排着的卡不再放
  function traderSeen(enc) {
    if (!enc || !G.storyOn()) return null;
    const L = traderLine(enc);
    if (G.see(L.key)) G.persist();
    for (let i = nc.q.length - 1; i >= 0; i--) if (nc.q[i].id === L.key) nc.q.splice(i, 1);
    if (nc.cur && nc.cur.id === L.key) narrSkip();
    return L.text;
  }
  // game.js 听完游魂（G.soulTalk）调：说的两句马上放，奖励进飘字
  function soulTalk(s, got) {
    const S = G.STORY.souls[s.zone];
    if (!S) return;
    narrPush({ id: 's.' + s.zone, kind: 'soul', lines: S.lines, who: G.T('游魂') }, true);
    if (got > 0) feedPush({ key: 'soul' + s.zone, icon: sparkIcon(), name: G.TF('游魂留下的 · {n} 火星', { n: got }), color: '#c4dcec', pr: 4 });
  }
  // game.js 第一次跟铁匠说话（G.smithTalk）调：两句马上放（同游魂，不等安静）。关掉故事时不放，返回 false（铁匠页照样打开）
  function smithMeet() {
    if (!G.storyOn()) return false;
    return narrPush({ id: 'm.smith', kind: 'smith', lines: G.STORY.smith.meet, who: G.T('铁匠') }, true);
  }
  // game.js 路上碰到的铁匠（异兆 smith，forge-wander）说话时调：一句，马上放。关掉故事时不放，返回 false（铁匠页照样打开）
  function smithWander() {
    if (!G.storyOn()) return false;
    return narrPush({ id: 'm.smithw', kind: 'smith', lines: [G.STORY.smith.wander], who: G.T('铁匠') }, true);
  }
  // 这张卡还在放 / 在排（game.js 等铁匠的话说完再开铁匠页）
  const narrBusy = (id) => !!((nc.cur && nc.cur.id === id) || nc.q.some((x) => x.id === id));
  // 战斗结束了没有：玩家活着、在区域里、素材载好了，没有醒着的敌人，也没有敌方的预警圈
  function narrCalm() {
    const st = G.state;
    if (G.player.dead || !st.zone || (G.world.assetsLoading && G.world.assetsLoading())) return false;
    if (narrAwake()) return false;
    for (const t of st.telegraphs) if (!t.friendly) return false;
    return true;
  }
  function narrAwake() {
    for (const e of G.state.enemies) if (e.awake && !e.dead) return true;
    return false;
  }
  function narrSkip() {
    const c = nc.cur;
    if (!c || c.out) return false;
    c.out = true;
    c.end = c.t + NARR_SKIP;
    nc.root.style.setProperty('--narr-out', NARR_SKIP + 's');
    nc.root.classList.remove('on');
    return true;
  }
  function updateNarr(now) {
    // 按真实时间走（只是界面，和模拟无关）：帧率很低时一帧 0.5 秒以上，原来封顶 0.1 秒会把 5 秒的卡拖成 20 秒。
    // 单帧封顶 1 秒：切到后台再回来（rAF 停了很久）最多跳 1 秒，盖着的时候照旧停住（见下面 blocked）
    const dt = nc.last ? Math.min(1, (now - nc.last) / 1000) : 0;
    nc.last = now;
    if (G.saveEpoch !== nc.epoch) {
      // 换了角色 / 读档：之前那份存档排着的卡不带过去（换档之后才排上的留着，可能和换档在同一帧），正在放的收起
      nc.epoch = G.saveEpoch;
      for (let i = nc.q.length - 1; i >= 0; i--) if (nc.q[i].epoch !== G.saveEpoch) nc.q.splice(i, 1);
      if (nc.cur) narrSkip();
    }
    // 面板、暂停菜单、开场卡片、开场故事、标题画面盖着时：先藏起来、计时停住，关掉后接着放
    // ml.narrWait：手机上旁白卡这会儿哪儿都放不下（道里排满了大字提示 / toast，中间一格会压到玩家或按钮）：先等着，计时停住（msg-layout）
    const blocked = ui.isOpen || ui.intro || story.on || menu.title || menu.pause || ml.narrWait;
    if (blocked !== nc.held) {
      nc.held = blocked;
      nc.root.classList.toggle('held', blocked);
    }
    if (blocked) return;
    const c = nc.cur;
    if (c) {
      c.t += dt;
      if (!c.out && c.t >= NARR_GAP && !c.l2) {
        c.l2 = true;
        nc.root.classList.add('l2');
      }
      // 又打起来了（敌人醒了）或倒下了：提前收起（开场白、区域卡、游魂说话不因为敌人醒了收起）
      if (!c.out && (G.player.dead || (c.kind !== 'boss' && c.kind !== 'area' && c.kind !== 'soul' && c.kind !== 'smith' && narrAwake()))) narrSkip();
      if (!c.out && c.t >= c.dur - NARR_OUT) {
        c.out = true;
        c.end = c.dur;
        nc.root.style.setProperty('--narr-out', NARR_OUT + 's');
        nc.root.classList.remove('on');
      }
      if (c.out && c.t >= c.end) {
        nc.cur = null;
        nc.root.classList.remove('show', 'l2');
        nc.gapAt = now;
      }
      return;
    }
    if (!nc.q.length) return;
    const it = nc.q[0];
    if (narrStale(it)) {
      nc.q.shift();
      return;
    }
    if (it.kind === 'boss' || it.kind === 'soul' || it.kind === 'smith') {
      // 开场白、游魂和铁匠说话：不等安静；只等上一张收完 0.3 秒、玩家活着
      if (now - nc.gapAt < 300 || G.player.dead) return;
    } else {
      // 主线卡：首领倒下那一刻之后至少 1.5 秒（区域卡、拾烬客 0.6 秒）；完成提示排完、最后一条飘字出来 1.2 秒后；两张卡之间隔 0.8 秒
      if (now - it.at < (it.kind === 'nar' ? 1500 : 600) || now - nc.gapAt < 800 || qh.done || qh.doneQ.length || now - lastToast.t < 1200) return;
      if (!narrCalm()) {
        it.calm = 0;
        return;
      }
      if (!it.calm) it.calm = now;
      if (now - it.calm < (it.kind === 'nar' ? 1000 : 500)) return;
    }
    nc.q.shift();
    if (it.kind === 'nar') G.questTell(it.id);
    else G.see(it.id);
    G.persist(); // 马上存：放过的卡关页面后不再放
    const n = it.lines.reduce((a, l) => a + (l.match(/[㐀-鿿]/g) || []).length, 0);
    const dur = it.kind === 'area' ? 4 : it.kind === 'boss' ? 4.2 : it.kind === 'nar' ? Math.max(5, 1.6 + 0.14 * n) : Math.max(4.2, 1.6 + 0.14 * n);
    nc.cur = { id: it.id, kind: it.kind, t: 0, dur, out: false, end: 0, l2: false };
    nc.who.textContent = it.who || '';
    nc.l1.textContent = it.lines[0];
    nc.l2.textContent = it.lines[1] || '';
    nc.root.dataset.id = it.id;
    nc.root.dataset.k = it.kind;
    nc.root.style.setProperty('--narr-in', NARR_IN + 's');
    nc.root.classList.remove('l2');
    nc.root.classList.add('show');
    void nc.root.offsetWidth; // 从透明开始淡入
    nc.root.classList.add('on');
  }

  function initPinHud() {
    const d = document.createElement('div');
    d.id = 'pin-lamps';
    $('zone-box').insertBefore(d, $('keyhints'));
    pinHud.box = d;
  }
  function updatePinHud() {
    const S = G.state.pin;
    const key = S ? S.lives + '|' + G.PIN_LIVES + '|' + S.phase + '|' + (S.done ? 1 : 0) : '';
    if (key !== pinHud.key) {
      pinHud.key = key;
      pinHud.box.classList.toggle('on', !!S);
      if (S) {
        let h = '<span class="pl-k">' + G.T('魂灯') + '</span>';
        for (let i = 0; i < G.PIN_LIVES; i++) h += '<i class="lamp' + (i < S.lives ? ' on' : '') + '"></i>';
        h += '<span class="pl-ph">' + (S.done ? G.T('熄烛者已倒下') : PIN_PHASE[S.phase] || '') + '</span>';
        pinHud.box.innerHTML = h;
        pinHud.box.dataset.tip = 'txt:' + G.TF('倒下熄一盏魂灯，在门外重生；{n} 盏都熄灭即失败，退还 {k} 个烛芯', { n: G.PIN_LIVES, k: G.PIN_REFUND });
      }
    }
    // 首领血条上写阶段名
    const b = G.state.boss, hb = hud.boss;
    const bkey = b && b.pin && hb.ref === b ? b.name + PIN_PHASE[b.phase || 0] : '';
    if (bkey && bkey !== pinHud.bkey) hb.name.textContent = b.name + ' · ' + PIN_PHASE[b.phase || 0];
    pinHud.bkey = bkey;
  }
  // 地图页的「余烛殿」节点：最高层级 ≥ G.PIN.minTier 才有。4 个烛芯槽、层级选择、「点燃」（扣 4 个烛芯进场）
  function pinNodeHtml() {
    const S = G.save, PN = G.PIN;
    if (!G.pinOpen || !G.pinOpen()) return '';
    const ready = G.pinReady();
    const t = (ui.pinTier = G.clamp(ui.pinTier || PN.minTier, PN.minTier, S.maxTier));
    let slots = '';
    for (const id of G.FRAG_IDS) {
      const f = G.FRAGS[id], n = (S.frags && S.frags[id]) || 0;
      slots += '<div class="pn-slot' + (n ? ' ok' : '') + '" data-tip="frag:' + id + '" style="--c:' + f.color + '">' + ibox(IC.frag(id), 'curb') + '<span>' + f.name + '</span><b>' + n + '</b></div>';
    }
    let tiers = '';
    for (let k = PN.minTier; k <= S.maxTier; k++) tiers += '<button type="button" tabindex="-1" class="tier' + (k === t ? ' on' : '') + '" data-act="pin-tier" data-tier="' + k + '">' + k + '</button>';
    const here = !!G.state.pin, kills = (S.pinnacle && S.pinnacle.kills) || 0;
    return '<div class="pin-node' + (ready ? ' ready' : '') + (here ? ' here' : '') + '">' +
      '<div class="pn-art"><span class="pn-glyph">' + G.T('烛', 'pin') + '</span>' + (here ? '<span class="z-here">' + G.T('当前所在') + '</span>' : '') + '</div>' +
      '<div class="pn-body"><div class="pn-head"><b class="pn-name">' + G.PINNACLE.name + '</b><span class="pn-boss">' + G.TF('首领 <b>{name}</b>', { name: G.BOSSES.snuffer.name }) + (S.bossKills.snuffer ? G.TF('<em>已击败 {n} 次</em>', { n: kills }) : '') + '</span></div>' +
      '<div class="pn-desc">' + G.PINNACLE.desc + G.TF('四种烛芯各献 1 个进场；倒下 {n} 次失败，退还 {k} 个。', { n: G.PIN_LIVES, k: G.PIN_REFUND }) + '</div>' +
      '<div class="pn-slots">' + slots + '</div>' +
      '<div class="pn-row"><span class="pn-k">' + G.T('层级') + '</span><div class="tiers">' + tiers + '</div><span class="pn-lv">' + G.TF('首领等级 <b>{n}</b>', { n: G.pinLevel(t) }) + '</span>' +
      '<button type="button" tabindex="-1" class="btn primary pn-go" data-act="pin-light"' + (ready ? '' : ' disabled') + '>' + G.T('点燃') + '</button></div>' +
      (ready ? '' : '<div class="pn-need">' + G.TF('四种烛芯各需 1 个：轮回 {t} 起的首领和异兆会掉（{rates}），拾烬客 2 换 1', { t: G.FRAG_DROP.minTier, rates: fragRates() }) + '</div>') +
      (ui.pinMsg ? '<div class="pn-need bad">' + esc(ui.pinMsg) + '</div>' : '') +
      '</div></div>';
  }

  // ============================================================
  // 异兆（D4）：计时条（守隙 / 缚匣 / 试锋 / 落烬）、拾烬客面板、背包里的烛芯
  // ============================================================
  const encHud = { bar: null, fill: null, name: null, txt: null, key: '', note: null, told: {}, on: false, notes: [], push: '' };
  function initEncHud() {
    const b = document.createElement('div');
    b.id = 'enc-bar';
    b.innerHTML = '<div class="eb-name"></div><div class="eb-track"><i class="eb-fill"></i></div><div class="eb-txt"></div>';
    $('hud').appendChild(b);
    encHud.bar = b;
    encHud.name = b.querySelector('.eb-name');
    encHud.fill = b.querySelector('.eb-fill');
    encHud.txt = b.querySelector('.eb-txt');
  }
  // 事件条上的一句话（toast-zero：异兆不弹 toast，开始的目标、结果、祈坛增益、用法都写在这一条里）。
  // o：{ kind, txt, st: 'go' 开始（计时条前 ENC_GO_MS 毫秒先写目标句）| 'ok' / 'fail' 结果 | 'hint' 用法（once：同一种这次游戏只提示一次）, color }
  const ENC_GO_MS = 3000, ENC_NOTE_MS = 2800, ENC_HINT_MS = 3200; // 目标句和原来的 toast 差不多长（2.9 秒）
  function encNote(o) {
    if (o.once) {
      if (encHud.told[o.kind]) return;
      encHud.told[o.kind] = 1;
    }
    const now = performance.now();
    encHud.note = Object.assign({}, o, { zone: G.state.zone, at: now, until: now + (o.st === 'go' ? ENC_GO_MS : o.st === 'hint' ? ENC_HINT_MS : ENC_NOTE_MS) * ui.msgLife });
    encHud.notes.push(o.kind + ':' + o.st + ':' + o.txt);
    if (encHud.notes.length > 20) encHud.notes.shift();
  }
  function encPulse() {
    encHud.bar.classList.remove('pulse');
    void encHud.bar.offsetWidth; // 重新开始动画
    encHud.bar.classList.add('pulse');
  }
  const ENC_TIMED = { guard: 1, box: 1, trial: 1, ember: 1 };
  function updateEncHud() {
    const st = G.state, P = G.player, now = performance.now();
    let run = null, echo = null, open = null;
    for (const e of st.enc || []) {
      if (e.st === 'run' && ENC_TIMED[e.kind]) run = run || e;
      else if (e.st === 'run' && e.kind === 'echo' && e.mob && !e.mob.dead) echo = echo || e;
      else if (e.st === 'open' && e.kind === 'guard' && Math.hypot(e.site.x - P.x, e.site.z - P.z) < 40) open = open || e;
    }
    let N = encHud.note;
    if (N && now >= N.until) N = encHud.note = null;
    if (N && N.zone !== st.zone) N = encHud.note = null; // 换了区：上一区的那句不再显示
    // 显示什么：正在跑的计时异兆（开头 3 秒先写目标句）> 结果 / 增益 / 用法 > 残影 > 守隙张开
    let kind = '', name = '', txt = '', k = 0, mode = '';
    if (run) {
      const D = G.ENCOUNTERS[run.kind], p = D.p;
      kind = run.kind;
      name = D.name;
      k = run.k;
      if (N && N.st === 'go' && N.kind === run.kind) txt = N.txt;
      else if (run.kind === 'guard') txt = G.TF('坚守 {t} / {hold} 秒', { t: Math.floor(run.t), hold: p.hold }) + (run.away > 0.3 ? (run.away > p.grace ? G.T(' · 正在倒退，回到圈里！') : G.T(' · 回到圈里')) : '');
      else if (run.kind === 'box') txt = run.t > 0 ? G.TF('剩 {t} 秒 · 匣卫 {n} 只', { t: Math.ceil(run.t), n: run.mobs.filter((e) => !e.dead).length }) : G.T('超时：奖励变少');
      else if (run.kind === 'trial') txt = G.TF('剩 {t} 秒 · 第 {w} / {n} 波', { t: Math.max(0, Math.ceil(run.t)), w: run.wave, n: p.n.length }) + (run.leaveT > 0.2 ? G.T(' · 回到小室里！') : '');
      else if (run.kind === 'ember') txt = G.TF('剩 {t} 秒 · 烬晶 {k} / {n}', { t: Math.max(0, Math.ceil(run.t)), k: run.shards ? run.shards.filter((e) => !e.dead).length : p.n, n: p.n });
    } else if (N && N.st !== 'go') {
      kind = N.kind;
      name = G.ENCOUNTERS[N.kind] ? G.ENCOUNTERS[N.kind].name : '';
      txt = N.txt;
      mode = N.st;
      k = N.st === 'ok' ? 1 : 0;
    } else if (echo) {
      kind = 'echo';
      name = G.ENCOUNTERS.echo.name;
      txt = G.TF('击败「{name}」的残影', { name: G.BOSSES[st.zone.def.boss].name });
      k = echo.mob.hp / echo.mob.maxHp;
    } else if (open) {
      kind = 'guard';
      name = G.ENCOUNTERS.guard.name;
      txt = G.TF('走进圈里，坚守 {t} 秒', { t: G.ENCOUNTERS.guard.p.hold });
      mode = 'open';
    }
    const on = !!kind;
    const key = on ? kind + '|' + mode + '|' + txt + '|' + Math.round(k * 200) + '|' + ((N && N.color) || '') : '';
    if (key !== encHud.key) {
      encHud.key = key;
      if (on) {
        encHud.name.textContent = name;
        encHud.txt.textContent = touchText(txt);
        encHud.fill.style.width = (G.clamp(k, 0, 1) * 100).toFixed(1) + '%';
        encHud.bar.dataset.kind = kind;
        encHud.bar.dataset.mode = mode;
        if (N && N.color) encHud.bar.style.setProperty('--c', N.color);
        else encHud.bar.style.removeProperty('--c');
      }
      encHud.bar.classList.toggle('on', on);
    }
    // 触屏上事件条排在哪一格由 msgLayout 管（首领条下面，见「提示的摆放」）
    // 出现时、来了新的一句时亮一下
    const nat = N ? N.at : encHud.nat;
    if (on && (!encHud.on || nat !== encHud.nat)) encPulse();
    encHud.on = on;
    encHud.nat = nat;
  }
  function fragTip(id) {
    const f = G.FRAGS[id];
    if (!f) return '';
    const n = (G.save.frags && G.save.frags[id]) || 0, D = G.FRAG_DROP;
    return (
      '<div class="tcard" style="--c:' + f.color + '">' + tcHead(ibox(IC.frag(id), 'curb'), f.name, G.TF('烛芯 · 持有 {n}', { n })) +
      '<div class="tc-desc">' + G.TF('开启熄烛者用，四种各需一个。来源：{src}（轮回 {t} 起）；拾烬客 {k} 换 1。', { src: f.src, t: D.minTier, k: G.TRADER.swap }) + '</div>' +
      '<div class="tc-hint">' + G.TF('几率看选的印：{rates}', { rates: fragRates() }) + '</div></div>'
    );
  }
  // 烛芯几率（G.fragChance）：「素印 40%、浅印 40%、深印 70%、烬印 100%」
  function fragRates() {
    const D = G.FRAG_DROP, pc = (v) => Math.round(v * 100) + '%';
    return G.list([G.TF('素印 {v}', { v: pc(D.plain) })].concat(G.SEAL.grades.map((g, i) => g + ' ' + pc(D.bySeal[i]))));
  }
  // 择印卡片 / 印的悬停里的一行「烛芯 70%」：层级 < minTier 不写
  function fragLine(seal, tier, cls) {
    const p = G.fragChance(seal, tier || 0);
    return p > 0 ? '<div class="' + cls + '">' + G.TF('烛芯 {v}%', { v: Math.round(p * 100) }) + '</div>' : '';
  }
  function helpEnc() {
    return (
      G.T('<div class="sec-title">异兆</div>') +
      G.T('<p><b>异兆</b>是区域里随机出现的小事件，在小地图上是<b>六边形</b>：灰色的还没走近，走近后紫框里画着这件事的样子。轮回 1 起每次进区至少一个。</p>') +
      G.T('<p><b style="color:#b48cff">守隙</b>：清空房间后站进圈里坚守 30 秒。<b style="color:#ffd75e">缚匣</b>：打开锁链箱，25 秒内打倒三只匣卫。') +
      G.T('<b style="color:#ff9a3c">游荡者</b>：带名号的精英。<b style="color:#5fe0f0">祈坛</b>：走近即可获得一种增益。') +
      G.T('<b style="color:#ff5a4a">试锋</b>：跨过符文开始限时试炼。<b style="color:#5fe07a">拾烬客</b>：按 <kbd>F</kbd> 交易。') +
      G.T('<b style="color:#ff9a9a">残影</b>：清空房间后首领残影浮现。<b style="color:#ff8a3c">落烬</b>：触碰烬核，打碎四块烬晶。</p>') +
      (G.smith.met() ? G.T('<p><b style="color:#f2c48a">铁匠</b>：认识他以后偶尔在路上碰到，按 <kbd>F</kbd> 说话，免费改一次装备，离开这片地图就作废。</p>') : '') +
      G.TF('<p>轮回 {t} 起，区域首领和异兆（守隙、游荡者、缚匣、试锋、落烬）会掉<b>烛芯</b>，用来开启巅峰首领。几率看这次进区选的印：{rates}，没有保底。</p>', { t: G.FRAG_DROP.minTier, rates: fragRates() }) +
      // 余烛殿（D5）
      G.T('<div class="sec-title">余烛殿</div>') +
      G.TF('<p>最高轮回层级到 {t} 后，地图页出现<b style="color:#ffb24a">余烛殿</b>：印、隙、誓、匣四种烛芯各献 1 个，选好层级点「点燃」，挑战<b style="color:#ffd27a">熄烛者</b>（首领等级 = 17 + {k} × 层级 + {a}）。</p>', { t: G.PIN.minTier, k: G.TIER_LEVELS, a: G.PIN.levelAdd }) +
      G.TF('<p>三个阶段：<b>残焰</b>；{p1}% 进入<b>熄灯</b>，场地变暗，定时涌来<b style="color:#b48cff">暗潮</b>，站在亮着的火盆<b style="color:#ffc870">暖金色圈</b>里躲，熄灭的火盆旁站 {s} 秒可重新点燃；{p2}% 进入<b>冠焰</b>，外圈起火、场地缩小。</p>', {
        p1: Math.round(G.PIN.phase[0] * 100), s: G.PIN.relight.t, p2: Math.round(G.PIN.phase[1] * 100),
      }) +
      G.TF('<p><b>魂灯</b>：倒下熄一盏并在门外重生，首领保留进度；{n} 盏熄灭即失败，退还 {r} 个烛芯。首次击败必掉一件巅峰{relic}。</p>', { n: G.PIN_LIVES, r: G.PIN_REFUND, relic: G.RELIC_NAME })
    );
  }
  // 拾烬客（异兆，B4b）：桌面两列（货架 + 烛芯换取 | 卖出）不变；窄屏 / 触屏分成子页签 货架 | 卖出 | 烛芯，一行 44 px，
  // 点一行出卡片（详情、对比、价格），行尾的按钮直接买卖。只有列表那一块滚动（data-list）
  // 价钱（火星）：不够时变红
  const trdPrice = (n) => '<span class="tp spark-c' + ((G.save.spark || 0) >= n ? '' : ' short') + '" data-tip="spark:n">' + IC.spark() + '<b>' + fmtInt(n) + '</b></span>';
  // 卖掉一件得到多少火星：分解价，魔法以上多给一点（G.sellSpark）
  const trdGot = (it) => '<span class="tp spark-c">' + IC.spark() + '<b>' + fmtInt(G.sellSpark(it)) + '</b></span>';
  // 货架一格的图标、名字、颜色
  function trdWare(o) {
    if (o.kind === 'item') return { icon: IC.item(o.item), name: G.itemName(o.item), color: G.RARITY_COLOR[o.item.rarity] };
    if (o.kind === 'skill') return { icon: IC.skill(o.data.id), name: G.TF('技能宝石 · {name}', { name: G.SKILLS[o.data.id].name }), color: '#3fe0c8' };
    return { icon: IC.sup(o.data), name: G.TF('辅助宝石 · {name}', { name: G.SUPPORTS[o.data].name }), color: '#f0f0f4' };
  }
  // 碰运气（trader-gamble）：挑种类的一排图标、几率、价格和「碰一次」。桌面在右列卖出上面（左列货架 + 烛芯不加长、不出滚动），窄屏是单独的子页签
  function gambleHtml(enc, compact) {
    const g = G.GAMBLE, opts = G.gambleOpts();
    if (!opts.includes(ui.gmbPick)) {
      // 默认挑身上武器的类型（本职业能用时），否则第一种
      const w = G.save.equip.weapon, b = w && G.BASES.weapon[w.baseIdx];
      ui.gmbPick = b && opts.includes('w:' + b.type) ? 'w:' + b.type : opts[0];
    }
    let chips = '';
    for (const id of opts) {
      const o = G.gambleOpt(id);
      const ic = o.baseIdx !== undefined ? IC.html('it-weapon-' + o.baseIdx + '-0') : IC.slot(o.slot);
      chips += '<button type="button" tabindex="-1" class="gmb-o' + (id === ui.gmbPick ? ' on' : '') + '" data-act="gmb-pick" data-g="' + id + '">' + ibox(ic) + '<span>' + o.label + '</span></button>';
    }
    const odds = g.odds.map((p, r) => '<span style="color:' + G.RARITY_COLOR[r] + '">' + G.RARITY_NAME[r] + ' ' + Math.round(p * 100) + '%</span>').join('');
    const price = G.gamblePrice(enc), ok = G.traderCanPay(price);
    const k = enc.gk | 0;
    const alt = G.TF('物品等级跟货架一样（{lv}），词缀和怪物掉的一样；不会出烬铸和{relic}。', { lv: enc.level, relic: G.RELIC_NAME }) + (G.clsDef() ? G.T('武器只有你这个职业能用的几种。') : '') +
      G.TF('同一个拾烬客每碰一次，价格涨原价的 {p}%；换一个拾烬客，从原价算起。', { p: Math.round(g.step * 100) });
    const fold = ui.foldAlt;
    ui.foldAlt = compact || !!(G.touch && G.touch.on); // 触屏：详情做成点开的折叠，不靠长按
    const box = altBox(alt);
    ui.foldAlt = fold;
    return (
      '<div class="gmb">' +
      '<div class="gmb-lead">' + G.TF('付火星，随机拿一件你挑的部位 · 物品等级 {lv}', { lv: enc.level }) + '</div>' +
      '<div class="gmb-opts">' + chips + '</div>' +
      '<div class="gmb-odds">' + odds + '</div>' +
      '<div class="gmb-go"><span class="gmb-k">' + (k ? G.TF('第 {k} 次', { k: k + 1 }) : G.T('原价')) + '</span><span class="trd-price">' + trdPrice(price) + '</span>' +
      '<button type="button" tabindex="-1" class="btn sm" data-act="gmb-go"' + (ok ? '' : ' disabled') + G.T('>碰一次</button></div>') +
      box + '</div>'
    );
  }
  function renderTrader() {
    const enc = G.state.trader, S = G.save;
    const compact = compactUi();
    if (!enc || !enc.stock) {
      el.body.innerHTML = G.T('<div class="trader"><div class="sec-title">拾烬客</div><p class="trd-none">拾烬客不在这里。</p></div>');
      return;
    }
    const card = (attrs) => (compact ? ' data-act="trd-card"' + attrs : ''); // 窄屏：整行能点（出卡片）
    const on = (attrs) => (ui.card && ui.card.trd && attrs === (ui.card.trd === 'stock' ? ' data-i="' + ui.card.i + '"' : ' data-item="' + ui.card.uid + '"') ? ' sel' : '');
    let stock = '';
    enc.stock.forEach((o, i) => {
      const w = trdWare(o);
      const tip = o.kind === 'item' && !compact ? ' data-tip="trd:' + i + '"' : '';
      const ok = !o.sold && G.traderCanPay(o.price);
      const at = ' data-i="' + i + '"';
      stock +=
        '<div class="trd-row' + (o.sold ? ' sold' : '') + (o.relic ? ' relic' : '') + on(at) + '"' + tip + card(at) + '>' + ibox(w.icon) + '<span class="trd-name" style="color:' + w.color + '">' + esc(w.name) + '</span>' +
        '<span class="trd-price">' + trdPrice(o.price) + '</span>' +
        '<button type="button" tabindex="-1" class="btn sm" data-act="trd-buy" data-i="' + i + '"' + (ok ? '' : ' disabled') + '>' + (o.sold ? G.T('已售') : G.T('买下')) + '</button></div>';
    });
    let sell = '';
    for (const it of S.bag) {
      const at = ' data-item="' + it.uid + '"';
      sell +=
        '<div class="trd-row' + on(at) + '"' + (compact ? '' : ' data-tip="item:' + it.uid + '"') + card(at) + '>' + ibox(IC.item(it)) + '<span class="trd-name" style="color:' + G.RARITY_COLOR[it.rarity] + '">' + esc(G.itemName(it)) + '</span>' +
        '<span class="trd-price">' + trdGot(it) + '</span><button type="button" tabindex="-1" class="btn sm" data-act="trd-sell" data-item="' + it.uid + '"' + (it.lk ? ' disabled>' + G.T('已锁') : '>' + G.T('卖')) + '</button></div>';
    }
    const F = S.frags || {}, swapOn = (G.state.tier || 0) >= G.TRADER.fragTier;
    let frags = '';
    for (const id of G.FRAG_IDS) {
      const f = G.FRAGS[id];
      let other = 0;
      for (const o of G.FRAG_IDS) if (o !== id) other += F[o] || 0;
      frags +=
        '<div class="trd-frag" data-tip="frag:' + id + '" style="--c:' + f.color + '">' + ibox(IC.frag(id), 'curb') + '<span>' + f.name + ' <b>' + (F[id] || 0) + '</b></span>' +
        '<button type="button" tabindex="-1" class="btn sm" data-act="trd-swap" data-frag="' + id + '"' + (swapOn && other >= G.TRADER.swap ? '' : ' disabled') + G.T('>换 1 个</button></div>');
    }
    const swapNote = swapOn ? G.TF('任意 {n} 个换 1 个指定种类，不收钱', { n: G.TRADER.swap }) : G.TF('轮回 {n} 起开放', { n: G.TRADER.fragTier });
    const sellNote = G.T('按分解价，魔法以上多给一点');
    // 拾烬客的话（story-pack）：醒来时说的那一句，面板上一直写着（打开面板就算看过）
    const sayTxt = traderSeen(enc);
    const say = sayTxt ? '<p class="trd-say">' + esc(G.TF('「{line}」', { line: sayTxt })) + '</p>' : '';
    if (!compact) {
      // 桌面：两列不变（各自是一个列表）；一次性提示在最下面占一行
      el.body.innerHTML =
        '<div class="trader">' +
        '<div class="col scroll" data-list data-scroll="trd1"><div class="sec-title">' + G.T('拾烬客的货架') + '<span class="sec-note">' + G.TF('物品等级 {n}', { n: enc.level }) + '</span>' + sparkChip() + '</div>' + say + stock +
        G.T('<div class="sec-title">烛芯换取<span class="sec-note">') + swapNote + '</span></div><div class="trd-frags">' + frags + '</div>' +
        '<p class="trd-msg">' + esc(ui.trdMsg || '') + '</p></div>' +
        '<div class="col scroll" data-list data-scroll="trd2"><div class="sec-title">' + G.T('碰运气') + '<span class="sec-note">' + G.TF('每碰一次涨价 {p}%', { p: Math.round(G.GAMBLE.step * 100) }) + '</span></div>' + gambleHtml(enc, false) +
        G.T('<div class="sec-title">卖给拾烬客<span class="sec-note">') + sellNote + '</span></div>' + (sell || G.T('<p class="trd-none">背包是空的</p>')) + '</div>' +
        pageNote('trader', '') +
        '</div>' + popHtml();
      return;
    }
    const v = ui.trdView === 'sell' || ui.trdView === 'frag' || ui.trdView === 'gmb' ? ui.trdView : 'stock';
    const portrait = portraitUi();
    const note = v === 'stock' ? G.TF('物品等级 {n}', { n: enc.level }) : v === 'gmb' ? G.TF('每碰一次涨价 {p}%', { p: Math.round(G.GAMBLE.step * 100) }) : v === 'sell' ? sellNote : swapNote;
    const sub = (k, label, n) => '<button type="button" tabindex="-1" class="subtab' + (v === k ? ' on' : '') + '" data-act="trd-view" data-v="' + k + '">' + label + (n !== undefined ? '<em>' + n + '</em>' : '') + '</button>';
    const subs = '<div class="subtabs">' + sub('stock', G.T('货架')) + sub('gmb', G.T('碰运气')) + sub('sell', G.T('卖出'), S.bag.length) + sub('frag', G.T('烛芯')) + sparkChip('sub') + (portrait ? helpBtn('in-page') : '<span class="sub-note">' + note + '</span>') + '</div>';
    const list = v === 'stock' ? stock : v === 'gmb' ? gambleHtml(enc, true) : v === 'sell' ? sell || G.T('<p class="trd-none">背包是空的</p>') : '<div class="trd-frags">' + frags + '</div>';
    const msg = ui.trdMsg && !ui.card ? pageNote('trader', '<span class="inv-msg ok">' + esc(ui.trdMsg) + '</span>', 'res', true) : pageNote('trader', '', '', true);
    el.body.innerHTML =
      '<div class="trp cpt' + (portrait ? ' por' : '') + '" data-v="' + v + '">' + subs +
      '<div class="trd-list scroll" data-list data-scroll="trd-' + v + '">' + (portrait ? '<p class="trd-lead">' + note + '</p>' : '') + (v === 'stock' ? say : '') + list + '</div>' +
      msg + '</div>' + traderSheet() + popHtml();
  }
  // 拾烬客的卡片（窄屏）：货架上的一格（ui.card = { trd: 'stock', i }）或背包里要卖的一件（{ trd: 'sell', uid }）
  function traderSheet() {
    const c = ui.card;
    if (!c || !c.trd) return '';
    const S = G.save, enc = G.state.trader;
    const B = (act, label, extra) => '<button type="button" tabindex="-1" class="btn primary" data-act="' + act + '"' + (extra || '') + '>' + label + '</button>';
    const msg = ui.trdMsg ? '<div class="inv-msg sh-msg ok">' + esc(ui.trdMsg) + '</div>' : '';
    if (c.trd === 'stock') {
      const o = enc && enc.stock && enc.stock[c.i];
      if (!o) {
        ui.card = null;
        return '';
      }
      const cost = G.T('<div class="trd-cost"><span>价格</span>') + trdPrice(o.price) + '</div>';
      const acts = B('trd-buy', o.sold ? G.T('已售') : G.T('买下'), ' data-i="' + c.i + '"' + (!o.sold && G.traderCanPay(o.price) ? '' : ' disabled'));
      if (o.kind === 'item') {
        const it = o.item, eqOf = S.equip[it.slot];
        const body = cost + '<div class="detail-card">' + itemCard(it, { noHead: true, vd: verdict(it), affTips: false, compact: true, dock: compactUi(), cmp: eqOf }) + '</div>';
        return sheetHtml({ head: sheetHead(it), body, acts, msg, cls: 'trd' + (it.rarity >= 3 ? ' top' : ''), rc: G.RARITY_COLOR[it.rarity] });
      }
      const w = trdWare(o);
      let desc;
      if (o.kind === 'skill') {
        const sk = G.SKILLS[o.data.id], have = S.skills[o.data.id] || 0;
        const off = G.save.cls && G.classCanUse && !G.classCanUse(G.save.cls, o.data.id);
        desc = '<p class="tc-desc">' + sk.desc + '</p><p class="trd-gem">' + (have ? G.T('已学会') : G.T('还没学会')) + (off ? G.T('。这个职业用不上') : '') + '</p>';
      } else {
        const sp = G.SUPPORTS[o.data];
        desc = '<p class="tc-desc">' + sp.desc + '</p><p class="trd-gem">' + G.TF('魔力消耗 ×{k}', { k: sp.cost }) + (sp.req || sp.no ? G.TF(' · 适用：{scope}', { scope: scopeText(sp) }) : '') + '</p>';
      }
      const head = ibox(w.icon, 'gemb') + '<div class="sh-ttl"><div class="sh-name" style="color:' + w.color + '">' + esc(w.name.replace(/^.*? · /, '')) + '</div><div class="sh-kind">' + (o.kind === 'skill' ? G.T('技能宝石') : G.T('辅助宝石')) + '</div></div>';
      return sheetHtml({ head, body: cost + '<div class="trd-gemd">' + desc + '</div>', acts, msg, cls: 'trd', rc: w.color });
    }
    const f = findItem(c.uid);
    if (!f || f.equipped) {
      ui.card = null;
      return '';
    }
    const it = f.item;
    const body = G.T('<div class="trd-cost"><span>卖出得到</span>') + trdGot(it) + '</div><div class="detail-card">' + itemCard(it, { noHead: true, vd: verdict(it), affTips: false, compact: true, dock: compactUi(), cmp: S.equip[it.slot] }) + '</div>';
    const acts = B('trd-sell', it.lk ? G.T('已锁') : G.T('卖'), ' data-item="' + it.uid + '"' + (it.lk ? ' disabled' : ''));
    return sheetHtml({ head: sheetHead(it), body, acts, msg, cls: 'trd' + (it.rarity >= 3 ? ' top' : ''), rc: G.RARITY_COLOR[it.rarity] });
  }

  // ============================================================
  // 铁匠页（forge-core / forge-live，认识铁匠以后才开）：左边身上和背包里的装备，右边四种改法、预览、付火星的按钮，改完并排写原来和现在。
  // 规则和价钱在 items.js（G.smithBlock / smithCost / smithPreview / smithOp），付账和免费次数在 game.js（G.smith）
  // 窄屏：一整页格子，点一件从旁边出卡片
  // ============================================================
  const SM_PAY_GAP = 350; // 毫秒：两次付账至少隔这么久
  const SMITH_TXT = {
    rare: { n: G.T('升为稀有'), d: G.T('原有词缀保留，补到 4 条') },
    add: { n: G.T('加一条词缀'), d: G.T('随机多 1 条，最多 6 条') },
    swap: { n: G.T('换一条词缀'), d: G.T('你挑一条换掉，其余不动') },
    val: { n: G.T('重洗数值'), d: G.T('词缀不变，数值重新掷') },
  };
  const smCard = (uid) => ({ uid, stash: false, view: 'info', ovf: false });
  function smReset(uid) {
    const S = ui.sm;
    S.uid = uid;
    S.idx = -1;
    S.res = null;
  }
  // G.ui.open('smith', x)：x 是物品 uid（选中它），或一次异兆（enc.free：还能免费改几次）
  function smOpen(x) {
    if (x && typeof x === 'object') G.smith.visit(x);
    const uid = typeof x === 'string' ? x : null;
    smReset(uid || ui.sm.uid);
    if (uid && compactUi()) ui.card = smCard(uid);
  }
  // 铁匠页能不能开：说过话以后（save.smith）；第一次见面那一下（state.smithNpc 在说话）；路上的铁匠异兆（x 是那次异兆）
  const smithOk = (x) => G.smith.met() || !!(G.state.smithNpc && G.state.smithNpc.st === 'talk') || !!(x && typeof x === 'object');
  // 铁匠的页签：认识他以前藏着（页签七个），之后八个、窄屏放不下时横着滑（forge-core 的 smith-tabs）。换角色、读档后下一次画面板时跟着变
  function smithTabs() {
    const t = el.tabBtns && el.tabBtns.find((b) => b.dataset.tab === 'smith');
    if (!t) return;
    const on = G.smith.met() || (ui.isOpen && ui.tab === 'smith');
    if (t.hidden === !on) return;
    t.hidden = !on;
    const box = t.parentNode;
    box.classList.toggle('smith-tabs', on);
    if (on) box.setAttribute('data-list', '');
    else box.removeAttribute('data-list');
  }
  // 窄屏页签一排放不下时横着滑：让现在这一页的页签露出来
  function smTabsShow() {
    const t = el.tabBtns.find((b) => b.dataset.tab === ui.tab), box = t && t.parentNode;
    if (!box || box.scrollWidth <= box.clientWidth) return;
    const a = t.offsetLeft - box.offsetLeft, b = a + t.offsetWidth;
    if (a < box.scrollLeft) box.scrollLeft = a;
    else if (b > box.scrollLeft + box.clientWidth) box.scrollLeft = b - box.clientWidth;
  }
  // 现在选着哪种改法：上次选的还能用就接着用；刚改完、原来那种用不了了就先不选；否则第一种能用的
  function smOp(it) {
    const S = ui.sm;
    const ok = (op) => G.smithBlock(it, op) === null;
    if (S.op && ok(S.op)) return S.op;
    if (S.res) return null;
    return G.SMITH_OPS.find(ok) || null;
  }
  // 数值范围写进属性那句话里：「+12–18 最大生命」「附加 3–5 到 4–7 物理伤害」。only：只要数字那一段
  function smRange(stat, lo, hi, only) {
    const N = /\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)?/g;
    const a = G.fmtStat(stat, lo), hs = G.fmtStat(stat, hi).match(N) || [];
    let k = 0, nums = '';
    const s = a.replace(N, (x) => {
      const y = hs[k++];
      const z = y === undefined || y === x ? x : x.indexOf('–') >= 0 ? G.TF('{a} 到 {b}', { a: x, b: y }) : x + '–' + y;
      if (!nums || z !== x) nums = z;
      return z;
    });
    return only ? nums : s;
  }
  const smSpark = '<i class="smith-sp" aria-hidden="true">' + IC.spark() + '</i>'; // forge-live：火星的图标（像素图集里也有）
  const smBal = () => '<span class="smith-bal" data-tip="spark:n">' + smSpark + G.T('火星') + ' <b>' + fmtInt(G.smith.sparks()) + '</b></span>';
  function smCells() {
    const S = G.save;
    const cell = (it) =>
      '<div class="cell r' + it.rarity + (ui.sm.uid === it.uid ? ' sel' : '') + (it.rarity >= 3 ? ' smith-no' : '') + '" data-act="sm-pick" data-item="' + it.uid + '" data-tip="smi:' + it.uid + '">' + IC.item(it) +
      '<span class="c-ilvl">' + it.ilvl + '</span>' + (it.affixes.length ? '<span class="c-aff">' + '<i></i>'.repeat(it.affixes.length) + '</span>' : '') + (it.lk ? '<span class="c-lk"><i class="lk-ico"></i></span>' : '') + '</div>';
    const worn = G.SLOTS.map((s) => S.equip[s]).filter(Boolean);
    const grid = (a, none) => (a.length ? '<div class="smith-cells">' + a.map(cell).join('') + '</div>' : '<p class="smith-none">' + none + '</p>');
    return (
      '<div class="sec-title">' + G.T('身上') + '</div>' + grid(worn, G.T('身上没有装备')) +
      '<div class="sec-title">' + G.T('背包') + '<span class="sec-note">' + S.bag.length + ' / ' + G.BAG_SIZE + '</span></div>' + grid(S.bag, G.T('背包是空的'))
    );
  }
  // 四种改法：名字、做什么（用不了就写原因）、价钱
  function smOps(it, cur) {
    const free = G.smith.free() > 0;
    return '<div class="smith-ops">' + G.SMITH_OPS.map((op) => {
      const c = G.smith.can(it, op), T = SMITH_TXT[op];
      return (
        '<button type="button" tabindex="-1" class="smith-op' + (op === cur ? ' on' : '') + '" data-act="sm-op" data-op="' + op + '"' + (c.why !== null ? ' disabled' : '') + '>' +
        '<span class="smith-nm">' + T.n + '</span>' +
        (c.why !== null ? '<em class="smith-why">' + c.why + '</em>' : '<em class="smith-d">' + T.d + '</em>') +
        (c.why !== null ? '' : '<b class="smith-pr' + (c.short ? ' short' : '') + '">' + (free ? G.T('免费') : smSpark + c.cost) + '</b>') + '</button>'
      );
    }).join('') + '</div>';
  }
  // 可能出现的词缀，前缀一组、后缀一组
  function smPool(title, pool) {
    const grp = (type, name) => {
      const a = pool.filter((p) => p.type === type);
      return a.length ? '<div class="smith-grp"><span class="smith-gt">' + name + '</span>' + a.map((p) => '<span class="smith-pl">' + esc(smRange(p.stat, p.lo, p.hi)) + '</span>').join('') + '</div>' : '';
    };
    return '<div class="smith-t">' + title + '<em>' + G.TF('{n} 种', { n: pool.length }) + '</em></div>' + grp('prefix', G.T('前缀')) + grp('suffix', G.T('后缀'));
  }
  // 选中的改法会变成什么样（不掷随机数）
  function smPreview(it, op) {
    if (!op) return '';
    const P = G.smithPreview(it, op, op === 'swap' ? ui.sm.idx : undefined), k = it.affixes.length;
    if (op === 'rare') return '<p class="smith-lead">' + (k ? G.TF('原有 {k} 条保留，再补 {n} 条', { k, n: P.n }) : G.TF('补 {n} 条词缀', { n: P.n })) + '</p>' + smPool(G.T('可能出现'), P.pool);
    if (op === 'add') return '<p class="smith-lead">' + G.TF('随机多 1 条，现在 {k} / 6 条', { k }) + '</p>' + smPool(G.T('可能出现'), P.pool);
    if (op === 'val')
      return '<p class="smith-lead">' + G.T('每条在括号里的范围内重新掷') + '</p>' + P.lines.map((l) => '<div class="smith-ln"><span>' + esc(G.fmtStat(l.stat, l.v)) + '</span><em>' + (l.ok ? G.TF('（{r}）', { r: smRange(l.stat, l.lo, l.hi, true) }) : G.T('固定')) + '</em></div>').join('');
    return (
      '<p class="smith-lead">' + G.T('点要换掉的那条') + '</p>' +
      P.lines.map((l, i) => '<button type="button" tabindex="-1" class="smith-ln pick' + (i === ui.sm.idx ? ' on' : '') + '" data-act="sm-line" data-idx="' + i + '"' + (l.ok ? '' : ' disabled') + '><span>' + esc(G.fmtStat(l.stat, l.v)) + '</span><em>' + (l.ok ? (l.type === 'prefix' ? G.T('前缀') : G.T('后缀')) : G.T('换不了')) + '</em></button>').join('') +
      (P.n ? smPool(G.T('可能换成'), P.pool) : '')
    );
  }
  // 改完：原来 | 现在，变了的那几行亮一下；武器的伤害变了也写
  function smResult(it) {
    const r = ui.sm.res;
    if (!r || r.uid !== it.uid) return '';
    const dmg = it.slot === 'weapon' && r.before.dmg && r.before.dmg.join() !== r.after.dmg.join();
    const col = (x, title, now) => {
      const other = now ? r.before : r.after;
      const keep = (a) => other.affixes.some((b) => b.id === a.id && b.tier === a.tier && b.v === a.v);
      return (
        '<div class="smith-col' + (now ? ' now' : '') + '"><div class="smith-ct">' + title + '</div><div class="smith-cn" style="color:' + G.RARITY_COLOR[x.rarity] + '">' + esc(G.itemName(x)) + '</div>' +
        (dmg ? '<div class="smith-cl' + (now ? ' chg' : ' old') + '">' + G.TF('伤害 {a}–{b}', { a: x.dmg[0], b: x.dmg[1] }) + '</div>' : '') +
        (x.affixes.length ? x.affixes.map((a, i) => '<div class="smith-cl' + (now ? (r.changed.indexOf(i) >= 0 ? ' chg' : '') : keep(a) ? '' : ' old') + '">' + esc(G.fmtStat(G.AFFIX_BY_ID[a.id].stat, a.v)) + '</div>').join('') : '<div class="smith-cl old">' + G.T('没有词缀') + '</div>') + '</div>'
      );
    };
    return '<div class="smith-res">' + col(r.before, G.T('原来'), false) + col(r.after, G.T('现在'), true) + '</div>';
  }
  function smPay(it, op) {
    const c = op ? G.smith.can(it, op, op === 'swap' ? ui.sm.idx : undefined) : null;
    const pick = op === 'swap' && ui.sm.idx < 0;
    const txt = !op ? G.T('挑一种改法') : pick || c.why !== null ? G.T('先点要换掉的那条') : c.short ? G.TF('火星不够，还差 {n}', { n: c.short }) : c.free ? G.T('免费改这一次') : G.TF('花 {n} 火星', { n: c.cost });
    return '<button type="button" tabindex="-1" class="btn primary smith-pay" data-act="sm-pay"' + (op && !pick && c.ok ? '' : ' disabled') + '>' + txt + '</button>';
  }
  function smithSheet() {
    const f = ui.card && findItem(ui.card.uid);
    if (!f) {
      ui.card = null;
      return '';
    }
    const it = f.item;
    if (it.rarity >= 3) return sheetHtml({ head: sheetHead(it), body: '<div class="cl-none">' + lockText(it) + '</div>', cls: 'smith-sh', rc: G.RARITY_COLOR[it.rarity] });
    const op = smOp(it);
    return sheetHtml({ head: sheetHead(it), body: '<div class="smith-sb">' + smResult(it) + smOps(it, op) + '<div class="smith-pb">' + smPreview(it, op) + '</div></div>', acts: smPay(it, op), cls: 'smith-sh', rc: G.RARITY_COLOR[it.rarity] });
  }
  function renderSmith() {
    const S = ui.sm;
    if (S.uid && !findItem(S.uid)) smReset(null);
    const f = S.uid ? findItem(S.uid) : null, it = f && f.item;
    if (compactUi()) {
      el.body.innerHTML =
        '<div class="smith cpt' + (portraitUi() ? ' por' : '') + '"><div class="smith-top">' + smBal() + (portraitUi() ? helpBtn('in-page') : '') + '</div>' +
        '<div class="smith-list scroll" data-list data-scroll="smith-list">' + smCells() + '</div>' + pageNote('smith', '', '', true) + '</div>' + smithSheet() + popHtml();
      return;
    }
    const op = it && it.rarity < 3 ? smOp(it) : null;
    const right = !it
      ? '<p class="smith-none">' + G.T('点左边一件装备') + '</p>'
      : it.rarity >= 3
        ? '<p class="smith-none">' + lockText(it) + '</p>'
        : smOps(it, op) + '<div class="smith-pv scroll" data-list data-scroll="smith-' + op + '">' + smResult(it) + smPreview(it, op) + '</div>' + smPay(it, op);
    el.body.innerHTML =
      '<div class="smith wide">' +
      '<div class="col smith-l scroll" data-list data-scroll="smith-list">' + smCells() + '</div>' +
      '<div class="col smith-m">' + (it ? '<div class="sh-head">' + sheetHead(it) + '</div><div class="smith-card scroll" data-list data-scroll="smith-card"><div class="detail-card">' + itemCard(it, { noHead: true, affTips: true, compact: true }) + '</div></div>' : '') + '</div>' +
      '<div class="col smith-r"><div class="sec-title">' + G.T('改法') + smBal() + '</div>' + right + '</div>' +
      pageNote('smith', '') + '</div>' + popHtml();
  }

  // ============================================================
  // 打开 / 关闭
  // ============================================================
  // sub：属性页的子页签（'stats' / 'codex' / 'lore'）
  function open(tab, sub) {
    if (menu.title) return; // 标题画面上不开面板
    if (!RENDER[tab]) tab = 'inv';
    if (tab === 'smith' && !smithOk(sub)) return; // 还没认识铁匠：B 键不开
    if (tab === 'char' && sub) ui.charSub = sub === 'codex' || sub === 'lore' ? sub : 'stats';
    if (tab === 'help' && sub) ui.helpTopic = sub; // 帮助页的话题（暂停菜单的「操作说明」打开「操作」）
    if (ui.intro) closeIntro();
    closePause();
    const wasOpen = ui.isOpen;
    if (!wasOpen || tab !== ui.tab) {
      // 换页时清掉各页的临时状态
      cancelDrag();
      ui.picker = null;
      ui.confirm = null;
      ui.invMsg = '';
      ui.invOk = '';
      ui.bagMsg = '';
      ui.tutMsg = '';
      ui.treeMsg = '';
      ui.treeMsgBad = false;
      ui.learnMsg = '';
      ui.trdMsg = '';
      ui.trdArm = null;
      ui.trdView = 'stock'; // 拾烬客每次打开先看货架
      disarmReset();
      ui.sealPick = null;
      if (wasOpen) uiSeenMark(ui.tab); // 离开这一页：一次性提示算看过了
      closeCard();
      ui.pop = null;
      ui.zcard = null;
      ui.stashMsg = '';
      ui.stashView = 'stash'; // 仓库页每次打开先看仓库
      if (tab === 'map') ui.mapTier = G.clamp(G.state.tier || 0, 0, G.save.maxTier);
    }
    if (tab === 'skills' && sub) skOpen(sub);
    if (tab === 'smith') smOpen(sub);
    if (tab !== 'map') wmBgFree();
    ui.tab = tab;
    ui.isOpen = true;
    if (!wasOpen) openFresh = true; // 这次 render 用关面板时记下的滚动位置
    if (!wasOpen) ml.paint = true; // 提示的摆放等这一帧画完再量（见 msgDirty）
    el.panel.classList.add('on');
    document.body.classList.add('panel-open');
    hideTip();
    render();
  }

  function close() {
    if (ui.intro) closeIntro();
    closePause();
    if (!ui.isOpen) return;
    cancelDrag();
    ui.isOpen = false;
    ui.picker = null;
    ui.confirm = null;
    ui.sealPick = null;
    uiSeenMark(ui.tab); // 关掉面板：这一页的一次性提示以后不再自动出
    closeCard();
    ui.pop = null;
    ui.zcard = null;
    disarmReset();
    shutScroll = scrollsNow(); // 关之前记下各列表的滚动位置；下次打开时 render 用它（关着的时候面板不重画，位置不会变）
    ml.paint = true;
    el.panel.classList.remove('on');
    el.confirm.classList.remove('on');
    document.body.classList.remove('panel-open');
    wmBgFree();
    hideTip();
    hud.costT = -1e9;
    G.persist();
  }

  function toggle(tab) {
    if (ui.isOpen && ui.tab === tab) close();
    else open(tab);
  }

  function refresh() {
    hud.costT = -1e9;
    render();
  }

  function showHelp() {
    G.save.seenHelp = true;
    open('help');
  }

  // 开场故事（js/story.js）：用到时才插进页面，平常进游戏不加载它和它的图。
  // done(reason)：放完 'end' / 跳过 'skip' / 加载失败 'fail' 都会调；放着的时候游戏暂停（isOpen() 算打开）
  const story = { on: false, loading: null };
  function loadStory() {
    if (G.story) return Promise.resolve(true);
    if (!story.loading) {
      story.loading = new Promise((res) => {
        const s = document.createElement('script');
        s.src = 'js/story.js';
        s.onload = () => res(!!G.story);
        s.onerror = () => {
          story.loading = null; // 没加载上（断网）：下次再试，这次直接跳过
          res(false);
        };
        document.head.appendChild(s);
      });
    }
    return story.loading;
  }
  function playStory(done, opts) {
    if (story.on) return false;
    story.on = true;
    hideTip();
    const root = document.getElementById('story');
    if (root) root.classList.add('on'); // 先盖一层黑，脚本和第一格的图到了再开始
    const end = (r) => {
      story.on = false;
      if (root) root.classList.remove('on');
      if (done) done(r);
    };
    loadStory().then((ok) => {
      if (!ok) return end('fail');
      G.story.play(opts).then(end);
    });
    return true;
  }

  // 开场卡片：只讲三件事，其余交给之后的情境提示。开着的时候游戏暂停
  function showIntro() {
    G.save.seenHelp = true;
    ui.intro = true;
    el.intro.classList.add('on');
  }
  function closeIntro() {
    if (!ui.intro) return;
    ui.intro = false;
    el.intro.classList.remove('on');
    G.sfx('click');
  }

  // ============================================================
  // 标题画面与暂停菜单
  // ============================================================
  // 标题画面：载入时盖在存档所在的区域上（main.js 照常进区；模拟不推进，敌人先藏起来，镜头绕着角色缓慢漂移）。
  // 暂停菜单：没有面板开着时按 Esc 打开。两者开着时 isOpen() 都算打开，主循环不推进模拟，冷却、增益都停着
  const menu = {
    title: false,
    pause: false,
    ready: false, // 区域建好了（main.js 调 titleReady）：继续 / 新游戏才能点
    view: null, // 菜单里打开的子页：settings / help / credits / chars
    del: null, // 角色页里正在删的栏位 { k, step: 1 | 2 }（确认两次）
    delSelf: 0, // 暂停菜单的设置里删当前角色：0 没在删 / 1 第一次确认 / 2 第二次确认
    stAsk: false, // 设置里清空战斗数据：行里正在问确认（play-stats）
    stMsg: '', // 战斗数据那一行刚做完的事（已复制……），换页就清
    stTxt: '', // 剪贴板不让写时，把文字摆出来自己复制
    offAsk: false, // 设置里第一次打开「自动分解其他职业武器」：行里正在问确认（T36）
    devInfo: false, // 设置里的「设备信息」点开了没有（rot-safe）
    hidden: [], // 标题画面期间藏起来的敌人 / 召唤物模型
    after: null, // 离开标题画面后要做的事（首次运行的开场卡片）
    t: 0, // 标题画面开了多久（秒，镜头漂移的相位）
    q0: null, // 进标题画面前镜头的朝向（游戏镜头只平移不旋转，离开时还原）
    focus: null,
    off: null,
  };
  const hasSave = () => (G.hasSave ? G.hasSave() : true);

  // ---------- 角色栏位（多存档） ----------
  // 角色名：「职业 · 等级」。D1 还没有职业，一律「未定」
  const clsName = (cls) => (cls && G.CLASSES && G.CLASSES[cls] ? G.CLASSES[cls].name : G.T('未定'));
  const charLabel = (sum) => clsName(sum && sum.cls) + ' · ' + G.TF('{n} 级', { n: (sum && sum.level) || 1 });
  const curSummary = () => ({ cls: typeof G.save.cls === 'string' ? G.save.cls : null, level: G.save.level || 1 });
  const zoneName = (sum) => (sum.pin ? G.PINNACLE.name : (G.ZONES[sum.zone | 0] || G.ZONES[0]).name);
  function agoText(t) {
    if (!(t > 0)) return G.T('更早以前');
    const s = (Date.now() - t) / 1000;
    if (s < 90) return G.T('刚刚');
    if (s < 3600) return G.TF('{n} 分钟前', { n: Math.round(s / 60) });
    if (s < 86400) return G.TF('{n} 小时前', { n: Math.round(s / 3600) });
    if (s < 86400 * 30) return G.TF('{n} 天前', { n: Math.round(s / 86400) });
    const d = new Date(t);
    return G.TF('{y} 年 {m} 月 {d} 日', { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() });
  }
  // 第二次确认的话：回收位里已经有一个角色时，写明它会被彻底删掉
  function delFinalText() {
    const tr = G.slots ? G.slots.trash() : null;
    // 删掉的角色先进回收位（能恢复）；只有回收位里原来那个会被顶掉、找不回来
    return tr ? G.TF('回收位里的 {name} 会被彻底删除，找不回来。确定删除？', { name: esc(charLabel(tr.sum)) }) : G.T('删掉后先放进回收位，在角色页可以恢复。确定删除？');
  }
  const DEL_ALT = G.T('删掉的角色先放进回收位，在角色页可以恢复。回收位只放最近删掉的一个，再删一个，原来那个就彻底没了。');
  const slotList = () => (G.slots ? G.slots.list() : { active: 0, slots: [] });
  const slotsFull = () => !!G.slots && hasSave() && G.slots.firstEmpty() < 0;
  function charCard(sum, k, active) {
    // 窄屏 / 矮屏（B4b）：紧凑卡片 64 px，整张点一下就是「进入」，右边一个「删除」；「改选职业」挪到底下那一行
    if (sum && compactUi())
      return (
        '<div class="ch-card cpt' + (active ? ' ch-on' : '') + '" role="button" data-tact="ch-play" data-slot="' + k + '"' + (sum.cls && G.CLASSES[sum.cls] ? ' data-cls="' + sum.cls + '" style="--cc:' + G.CLASSES[sum.cls].color + '"' : '') + '>' +
        '<div class="ch-txt"><div class="ch-top"><b>' + esc(charLabel(sum)) + '</b></div>' +
        '<div class="ch-sub">' + esc(zoneName(sum)) + ' · ' + (sum.tier > 0 ? G.TF('轮回 {n}', { n: sum.tier }) : G.T('初入')) + '</div>' +
        '<div class="ch-t">' + agoText(sum.t) + (active ? G.T('<em>上次玩的</em>') : '') + '</div></div>' +
        '<button type="button" tabindex="-1" class="btn sm ghost ch-x" data-tact="ch-del" data-slot="' + k + G.T('">删除</button></div>')
      );
    if (!sum)
      return (
        '<button type="button" tabindex="-1" class="ch-card empty" data-tact="ch-new" data-slot="' + k + '">' +
        G.T('<b>新建角色</b>') + '<span>' + G.TF('第 {n} 栏 · 空', { n: k + 1 }) + '</span></button>'
      );
    return (
      '<div class="ch-card' + (active ? ' ch-on' : '') + '" data-slot="' + k + '"' + (sum.cls && G.CLASSES[sum.cls] ? ' data-cls="' + sum.cls + '" style="--cc:' + G.CLASSES[sum.cls].color + '"' : '') + '>' +
      '<div class="ch-top"><b>' + esc(charLabel(sum)) + '</b>' + (active ? G.T('<em>上次玩的</em>') : '') + '</div>' +
      '<div class="ch-sub">' + esc(zoneName(sum)) + ' · ' + (sum.tier > 0 ? G.TF('轮回 {n}', { n: sum.tier }) : G.T('初入')) + '</div>' +
      '<div class="ch-t">' + agoText(sum.t) + '</div>' +
      '<div class="ch-acts"><button type="button" tabindex="-1" class="btn sm primary" data-tact="ch-play" data-slot="' + k + G.T('">进入</button>') +
      // 那一次免费改选（class-d2；class-quickwins：新角色 10 级以前也有）：只在载入着的这个角色卡上
      (G.slots && G.slots.loaded(k) && G.canRepick() ? G.T('<button type="button" tabindex="-1" class="btn sm" data-tact="cl-re">改选职业</button>') : '') +
      '<button type="button" tabindex="-1" class="btn sm ghost" data-tact="ch-del" data-slot="' + k + G.T('">删除</button></div></div>')
    );
  }
  function menuChars() {
    const L = slotList();
    const del = menu.del;
    if (del && L.slots[del.k]) {
      const sum = L.slots[del.k];
      const card = '<div class="m-save"><i>' + esc(charLabel(sum)) + '</i><i>' + esc(zoneName(sum)) + '</i><i>' + (sum.tier > 0 ? G.TF('轮回 {n}', { n: sum.tier }) : G.T('初入')) + '</i><i>' + agoText(sum.t) + '</i></div>';
      if (del.step === 1)
        return (
          '<div class="ch-del" data-step="1"><p class="m-warn">' + G.TF('删除 {name}？', { name: esc(charLabel(sum)) }) + '</p>' + card +
          G.T('<div class="m-acts"><button type="button" tabindex="-1" class="btn danger" data-tact="ch-del2">确认删除</button>') +
          G.T('<button type="button" tabindex="-1" class="btn" data-tact="ch-cancel">取消</button></div></div>')
        );
      return (
        '<div class="ch-del" data-step="2"><p class="m-warn">' + delFinalText() + '</p>' + card + altBox(DEL_ALT) +
        G.T('<div class="m-acts"><button type="button" tabindex="-1" class="btn danger" data-tact="ch-del3">真的删除</button>') +
        G.T('<button type="button" tabindex="-1" class="btn" data-tact="ch-cancel">取消</button></div></div>')
      );
    }
    menu.del = null;
    const tr = G.slots ? G.slots.trash() : null;
    const room = L.slots.some((s) => !s);
    const cpt = compactUi();
    // 窄屏：卡片区是唯一的滚动区；载入着的角色还能免费改选一次时，「改选职业」放在底下那一行
    const re = cpt && G.slots && G.slots.loaded(G.slots.cur()) && G.canRepick() ? G.T('<button type="button" tabindex="-1" class="btn sm" data-tact="cl-re">改选职业</button>') : '';
    return (
      '<div class="ch-grid' + (cpt ? ' cpt scroll" data-list data-scroll="chars"' : '"') + '>' + L.slots.map((s, k) => charCard(s, k, !!s && k === L.active)).join('') + '</div>' +
      (tr
        ? '<div class="ch-trash"><span>' + G.TF('回收位：<b>{name}</b> · {ago}删除', { name: esc(charLabel(tr.sum)), ago: agoText(tr.t) }) + '</span>' +
          (room ? G.T('<button type="button" tabindex="-1" class="btn sm" data-tact="ch-restore">恢复</button>') : G.T('<em>栏位满了，先腾出一栏</em>')) + '</div>'
        : '') +
      G.T('<div class="ch-foot"><p class="m-note">最多 6 个角色。设置、图鉴、新手提示和共享仓库所有角色共用。</p>') + re +
      G.T('<button type="button" tabindex="-1" class="btn sm" data-tact="story">重看开场</button></div>')
    );
  }
  // ---------- 职业选择（class-d2）----------
  // 一个子页三种用法：new 新角色（标题「新游戏」/ 空栏「新建角色」）、pick 老角色第一次选（离开标题画面前，默认选中推荐的）、
  // repick 老角色用掉那一次免费改选（角色页）。标题场景里的主角跟着选中的职业换上手里的武器（就是预览，不另开渲染）
  const startBase = (c) => G.BASES.weapon.findIndex((b) => b.type === G.CLASSES[c].start.type);
  function clsWIcon(t) {
    const bi = G.BASES.weapon.findIndex((b) => b.type === t);
    return '<span class="cl-wi" title="' + G.wTypeLabel(t) + '">' + IC.item({ slot: 'weapon', baseIdx: bi, baseName: G.BASES.weapon[bi].names[0], rarity: 0 }) + '</span>';
  }
  // 老角色选这个职业时手里会拿什么：现在这把（是这个职业的）/ 背包里物品等级最高的一把 / 没有（空手）
  function clsHeld(c) {
    const S = G.save, w = S.equip && S.equip.weapon;
    if (w && !G.offClassItem(w, c)) return w;
    let best = null;
    for (const it of S.bag) if (it.slot === 'weapon' && !G.offClassItem(it, c) && (!best || it.ilvl > best.ilvl || (it.ilvl === best.ilvl && it.rarity > best.rarity))) best = it;
    return best;
  }
  function clsPreview(c) {
    if (!G.world || !G.world.setPlayerGear) return;
    // hunter-model：预览时主角也换成这个职业的外观（有自己模型的职业；包没到先是烬卫的，到了再换）；c 为空 = 回到存档的职业
    if (G.world.setPlayerClass) G.world.setPlayerClass(c || undefined);
    if (!c) return G.world.setPlayerGear(G.save.equip);
    const m = menu.cls && menu.cls.mode;
    const w = m === 'new' ? null : clsHeld(c);
    G.world.setPlayerGear({ weapon: w || { slot: 'weapon', baseIdx: startBase(c), rarity: 0 } });
  }
  function openClass(mode, k) {
    const rec = mode === 'pick' ? G.classRecommend() : null; // 推荐只给第一次选（改选时标「现在」）
    let sel = rec ? rec.cls : G.CLASS_IDS[0];
    if (mode === 'repick') sel = G.CLASS_IDS.find((c) => c !== G.save.cls) || sel;
    menu.cls = { mode, k: k === undefined ? -1 : k, sel, rec };
    menu.view = 'cls';
    menu.del = null;
    clsPreview(sel);
    renderMenu();
  }
  function closeClass() {
    if (!menu.cls) return;
    menu.cls = null;
    clsPreview(null);
  }
  // one：窄屏只显示选中的这一张（不是按钮，职业在上面那排标签里换）
  // 选中的职业卡右边的半身像（hunter-model）：只给有自己主角外观的职业（tools/portrait/bake.mjs 用游戏里的模型拍的，assets/ui/portrait-<职业>.webp）
  const CLS_PIC = { guard: 1, hunt: 1, lamp: 1, forge: 1, star: 1 };
  function clsCard(c, sel, rec, one) {
    const C = G.CLASSES[c], sk = G.SKILLS[C.start.skill];
    const cur = menu.cls.mode === 'repick' && c === G.save.cls;
    return (
      (one ? '<div class="cl-card on cl-one-card" style="--c:' + C.color + '">' : '<button type="button" tabindex="-1" class="cl-card' + (sel ? ' on' : '') + (cur ? ' cl-now' : '') + '" data-tact="cl-sel" data-cls="' + c + '" style="--c:' + C.color + '">') +
      (CLS_PIC[c] ? '<img class="cl-pic" src="assets/ui/portrait-' + c + '.webp" alt="" draggable="false">' : '') +
      '<div class="cl-top"><b>' + C.name + '</b>' + C.tags.map((t) => '<i>' + t + '</i>').join('') + clsDiff(C.diff) + (rec ? G.T('<em>推荐</em>') : cur ? G.T('<em class="dim">现在</em>') : '') + '</div>' +
      '<div class="cl-play">' + C.play + '</div>' + // class-quickwins：怎么打（每张卡都显示）
      '<div class="cl-line">' + C.line + '</div>' +
      G.T('<div class="cl-row"><span class="cl-k">武器</span>') + C.weapons.map(clsWIcon).join('') + '<span class="cl-v">' + C.weapons.map(G.wTypeLabel).join(' · ') + '</span></div>' +
      (menu.cls.mode === 'new'
        ? G.T('<div class="cl-row"><span class="cl-k">起手</span><span class="tc-skico sm" style="--c:') + sk.color + '">' + IC.skill(C.start.skill) + '</span><span class="cl-v">' + G.TF('{w} + {sk}：{line}', { w: G.wTypeLabel(C.start.type), sk: sk.name, line: C.skLine }) + '</span></div>'
        : G.T('<div class="cl-row"><span class="cl-k">保留</span><span class="cl-v">') + clsKeep(c) + '</span></div>') + // 老角色：手里的东西不会被换掉，写留下的

      (one ? '</div>' : '</button>')
    );
  }
  // 上手难度（class-quickwins）：「难度」+ 三格，亮几格就是几（1 易 / 2 中 / 3 难）
  const DIFF_NAME = [null, G.T('易'), G.T('中'), G.T('难')];
  function clsDiff(d) {
    const n = Math.max(1, Math.min(3, d | 0));
    let pips = '';
    for (let i = 1; i <= 3; i++) pips += '<s' + (i <= n ? ' class="on"' : '') + '></s>';
    return '<span class="cl-diff" title="' + G.TF('难度：{d}', { d: DIFF_NAME[n] }) + '">' + G.T('难度') + pips + '</span>';
  }
  // 老角色选这个职业时留着能用的：手里会拿的那把武器的类型 · 技能栏上这个职业能用的宝石
  function clsKeep(c) {
    const S = G.save, held = clsHeld(c), out = [];
    if (held) out.push(G.wTypeLabel(G.wTypeOfItem(held)));
    for (const id of S.bar.concat(S.rmbKeep ? [S.rmbKeep] : [])) if (id && S.skills[id] && G.SKILLS[id] && G.classCanUse(c, id) && out.indexOf(G.SKILLS[id].name) < 0) out.push(G.SKILLS[id].name);
    return out.length ? esc(out.join(' · ')) : G.T('学过的技能和东西都还在，只是这个职业暂时用不上');
  }
  // 新角色 10 级以前的那次改选（class-quickwins）：没有新职业的武器 / 能用的技能时补发起手武器和起手技能（见 G.applyClass）
  const kitRe = () => menu.cls && menu.cls.mode === 'repick' && G.save.clsReLv > 0;
  // 老角色选这个职业之后会怎样（两三行，说清楚东西都还在）
  function clsEffect(c) {
    const S = G.save, out = [];
    const w = S.equip && S.equip.weapon;
    const held = clsHeld(c);
    if (w && G.offClassItem(w, c)) out.push(S.bag.length < G.BAG_SIZE ? G.TF('卸下 {item}，放进背包', { item: esc(G.itemName(w)) }) : G.TF('卸下 {item}，放进共享仓库', { item: esc(G.itemName(w)) }));
    if (held && held !== w) out.push(G.TF('换上背包里的 {item}', { item: esc(G.itemName(held)) }));
    else if (!held && kitRe()) out.push(G.TF('还没有{cls}的武器：给一把 1 级{w}', { cls: G.CLASSES[c].name, w: G.wTypeLabel(G.CLASSES[c].start.type) }));
    else if (!held) out.push(G.TF('还没有{cls}的武器，先空手，捡到再换', { cls: G.CLASSES[c].name }));
    const lock = Object.keys(S.skills).filter((id) => G.SKILLS[id] && !G.classCanUse(c, id)).map((id) => G.SKILLS[id].name);
    const back = menu.cls.mode === 'repick' ? Object.keys(S.clsLock || {}).filter((id) => S.skills[id] && G.classCanUse(c, id)).map((id) => G.SKILLS[id].name) : [];
    if (back.length) out.push(G.TF('恢复：{list}', { list: G.list(back) }));
    out.push(lock.length ? G.TF('变灰：{list}（还学着，改选能恢复）', { list: G.list(lock) }) : G.T('学过的技能都能用'));
    if (kitRe() && !Object.keys(S.skills).some((id) => G.SKILLS[id] && G.GEM_SKILLS.indexOf(id) >= 0 && G.classCanUse(c, id))) out.push(G.TF('学会起手技能{sk}', { sk: G.SKILLS[G.CLASSES[c].start.skill].name }));
    return out;
  }
  function clsAlt(c) {
    const C = G.CLASSES[c], n = G.TREE[C.node.id];
    const gems = G.classGems(c).map((id) => G.SKILLS[id].name);
    const st = Object.keys(n.stats).map((k) => G.fmtStat(k, n.stats[k])).join(G.T('，'));
    // class-quickwins：讲清 R——每把武器的武器技名字 + 说明的第一句，再说 R 怎么来（冷却 / 攒满量表）
    const first = (t) => String(t || '').split(/(?<=[。！])|(?<=[.!])\s/)[0];
    const rl = C.weapons.map((t) => {
      const b = G.BASES.weapon.find((x) => x.type === t), ws = b && G.SKILLS[b.wskill];
      return ws ? G.TF('{w}「{sk}」：{line}', { w: G.wTypeLabel(t), sk: ws.name, line: first(ws.desc) }) : '';
    }).filter(Boolean);
    return (
      G.TF('R（武器技）：{note}<br>', { note: C.rNote }) + rl.map((t) => '· ' + t + '<br>').join('') +
      G.TF('能学的技能：{list}。<br>', { list: G.list(gems) }) +
      G.TF('自带的起步天赋：{node}（{stats}），不花天赋点。<br>', { node: C.node.name, stats: st }) +
      G.TF('掉落：武器多半是{cls}的。别的职业的武器可以放进共享仓库给别的角色。', { cls: C.name }) +
      (menu.cls.mode === 'new' ? G.T('<br>10 级以前可以在角色页免费改选一次，东西一件不删。') : menu.cls.mode === 'pick' ? G.T('<br>东西一件不删。之后能在角色页免费改选一次。') : G.T('<br>这是唯一一次免费改选，改完就不能再改。'))
    );
  }
  function menuClass() {
    const M = menu.cls;
    if (!M) return '';
    const rec = M.rec;
    let head = '';
    if (M.mode === 'pick') head = G.T('<p class="cl-intro">这个角色还没有职业。挑一个，东西一件不删，以后还能免费改一次。</p>') + (rec ? G.TF('<p class="cl-rec">推荐 <b>{cls}</b>：{why}</p>', { cls: G.CLASSES[rec.cls].name, why: esc(rec.why) }) : '');
    else if (M.mode === 'repick') head = G.T('<p class="cl-intro">免费改选只有这一次。变灰的技能换到能用的职业就恢复。</p>');
    const fx = M.mode === 'new' ? '' : '<div class="cl-fx">' + clsEffect(M.sel).map((t) => '<div>' + t + '</div>').join('') + '</div>';
    const ok = M.mode === 'new' ? G.TF('以{cls}开始', { cls: G.CLASSES[M.sel].name }) : M.mode === 'pick' ? G.TF('选定{cls}', { cls: G.CLASSES[M.sel].name }) : G.TF('改成{cls}', { cls: G.CLASSES[M.sel].name });
    const same = M.mode === 'repick' && M.sel === G.save.cls;
    const acts =
      '<div class="m-acts"><button type="button" tabindex="-1" class="btn primary' + (same ? ' off' : '') + '" data-tact="cl-ok">' + ok + '</button>' +
      (touchOn() || compactUi() ? G.T('<button type="button" tabindex="-1" class="btn" data-tact="back">返回</button>') : '') + '</div>'; // 触屏 / 矮屏：底栏里放「返回」，右上那个不再重复
    if (compactUi()) {
      // 窄屏 / 矮屏（B4b）：顶上一排五个职业标签，下面只放选中的这一张（唯一的滚动区），底栏 开始 / 返回
      const tabs = G.CLASS_IDS.map((c) => {
        const C = G.CLASSES[c];
        return '<button type="button" tabindex="-1" class="cl-tab' + (c === M.sel ? ' on' : '') + (rec && rec.cls === c ? ' rec' : '') + '" data-tact="cl-sel" data-cls="' + c + '" style="--c:' + C.color + '">' + C.name + '</button>';
      }).join('');
      return '<div class="cl-tabs">' + tabs + '</div><div class="cl-one scroll" data-list data-scroll="cls">' + head + clsCard(M.sel, true, !!rec && rec.cls === M.sel, true) + fx + altBox(clsAlt(M.sel)) + '</div>' + acts;
    }
    return (
      head +
      '<div class="cl-list">' + G.CLASS_IDS.map((c) => clsCard(c, c === M.sel, !!rec && rec.cls === c)).join('') + '</div>' +
      fx + altBox(clsAlt(M.sel)) + acts
    );
  }
  // 选定之后的一条提示：职业、卸下 / 换上的武器
  function clsToast(d) {
    if (!d) return;
    const C = G.CLASSES[d.cls];
    const bits = [d.mode === 'repick' ? G.TF('改成了{cls}', { cls: C.name }) : G.TF('选定了{cls}', { cls: C.name })];
    for (const m of d.moved || []) bits.push(m.to === 'bag' ? G.TF('{item} 放进了背包', { item: m.name }) : m.to === 'stash' ? G.TF('{item} 放进了共享仓库', { item: m.name }) : G.TF('{item} 还在身上（背包和仓库都满了）', { item: m.name }));
    if (d.equipped) bits.push(G.TF('换上了 {item}', { item: d.equipped }));
    if (d.skill) bits.push(G.TF('学会了{sk}', { sk: d.skill }));
    toast(bits.join(G.T('，')), C.color);
  }
  const clsTitle = () => (menu.cls && menu.cls.mode === 'pick' ? G.T('为这个角色选职业') : menu.cls && menu.cls.mode === 'repick' ? G.T('改选职业') : G.T('选择职业'));

  // 载入角色：换角色 / 新建后页面要重载（~6–10 秒），先盖一层「正在载入角色…」，重载后由 main.js 在区域建好时揭开
  const LOAD_CHAR_KEY = 'cinder-abyss-load-char';
  function loadingOn() {
    document.documentElement.classList.add('char-loading');
    try {
      window.sessionStorage.setItem(LOAD_CHAR_KEY, '1');
    } catch (err) {
      /* 存储不可用：重载后就看不到这层，标题画面自己有「正在载入」 */
    }
  }
  function loadingOff() {
    document.documentElement.classList.remove('char-loading');
    try {
      window.sessionStorage.removeItem(LOAD_CHAR_KEY);
    } catch (err) {
      /* 同上 */
    }
  }
  // 换角色 / 新建后重载页面进去：重载后跳过标题画面（和原来新游戏确认后一样），上一个角色的召唤物、区域、计时器一点不留
  function enterReload() {
    loadingOn();
    try {
      window.sessionStorage.setItem(G.PLAY_ONCE_KEY, '1');
    } catch (err) {
      /* 存储不可用：重载后先到标题画面，「继续游戏」就是这个角色 */
    }
    location.reload();
  }

  // 存档概要：等级 / 手里的武器 / 轮回层级 / 所在区域（游戏没有职业，起手武器类型就是这个角色的路子）
  function saveLine() {
    const S = G.save;
    const w = S.equip && S.equip.weapon;
    const zone = S.run && S.run.pin ? G.PINNACLE.name : (G.ZONES[S.lastZone | 0] || G.ZONES[0]).name;
    return (
      '<i>' + G.TF('{n} 级', { n: S.level || 1 }) + '</i>' +
      '<i>' + (w && w.slot === 'weapon' ? esc(wTypeName(w.baseIdx | 0)) : G.T('空手')) + '</i>' +
      '<i>' + (S.tier > 0 ? G.TF('轮回 {n}', { n: S.tier }) : G.T('初入')) + '</i>' +
      '<i>' + esc(zone) + '</i>'
    );
  }

  const SET_Q = [['high', G.T('高')], ['mid', G.T('中')], ['low', G.T('低')]];
  const SET_N = [['manual', G.T('手动拾取')], ['auto', G.T('自动拾取')], ['scrap', G.T('自动丢弃')]];
  const SET_T = [['auto', G.T('自动')], ['on', G.T('开')], ['off', G.T('关')]];
  // 音量滑条：[存档里的键, 名字, 说明]
  const SET_VOL = [
    ['volMaster', G.T('总音量'), G.T('所有声音一起调')],
    ['volSfx', G.T('音效'), G.T('打击、技能、拾取和界面')],
    ['volAmb', G.T('环境音'), G.T('各区的风声、水声、火声')],
    ['volMusic', G.T('音乐'), G.T('各区的背景音乐，交战时换成战斗段')],
  ];
  const SET_CUTIN = [['full', G.T('完整')], ['short', G.T('简短')], ['off', G.T('关', 'cutin')]];
  const SET_MSRC = [['rec', G.T('录制')], ['gen', G.T('生成')]];
  function volSlider(k) {
    const v = G.save.opts[k] | 0;
    return '<div class="vol"><input type="range" tabindex="-1" min="0" max="100" step="5" value="' + v + '" data-tact="vol" data-k="' + k + '"><output>' + v + '</output></div>';
  }
  // 手机版 M2 的触屏设置（只在触屏模式下显示；存在这台设备上）：按钮大小、左手模式、震动（没有震动接口的设备不显示）
  const SET_TS = [['s', G.T('小')], ['m', G.T('中')], ['l', G.T('大')]];
  // 设置（B4a）：分组（画面 / 操作 / 拾取 / 打击手感 / 声音 / 角色），放得下时两列；开关整行都能点，行高 44 px（触屏）
  const setSeg = (list, cur, tact, key) => '<div class="seg">' + list.map((o) => '<button type="button" tabindex="-1" class="seg-b' + (cur === o[0] ? ' on' : '') + '" data-tact="' + tact + '" data-' + key + '="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>';
  const setRow = (name, note, ctrl) => '<div class="m-row"><div class="opt-text"><b>' + name + '</b><span>' + note + '</span></div>' + ctrl + '</div>';
  // 开关行：整行是一个按钮（data-tact 在行上，on 也在行上），右边画一个开关
  const setSw = (name, note, on, attrs) => '<button type="button" tabindex="-1" class="m-row sw' + (on ? ' on' : '') + '" ' + attrs + '><span class="opt-text"><b>' + name + '</b><span>' + note + '</span></span><span class="switch' + (on ? ' on' : '') + '"><i></i></span></button>';
  const setGrp = (name, rows) => (rows ? '<div class="m-grp"><div class="m-gt">' + name + '</div>' + rows + '</div>' : '');
  function touchSettings() {
    const P = G.touch.prefs;
    return (
      setRow(G.T('按钮大小'), G.T('右下的攻击、技能、翻滚键'), setSeg(SET_TS, P.size, 'tsize', 'v')) +
      setSw(G.T('左手模式'), G.T('摇杆放右边，按钮放左边'), P.mirror, 'data-tact="tmirror"') +
      (G.touch.canVibe() ? setSw(G.T('震动'), G.T('挨重击、翻滚、残血时短震一下'), P.vibe, 'data-tact="tvibe"') : '')
    );
  }
  // 删除这个角色（从地图页挪过来，只在游戏里的暂停菜单有；标题画面的角色页另有删除）：确认两次，话和以前一样
  function setDelRow() {
    const d = menu.delSelf;
    return (
      '<div class="m-row del">' +
      (d === 2
        ? '<span class="del-warn">' + delFinalText() + G.T('</span><span class="m-dacts"><button type="button" tabindex="-1" class="btn danger" data-tact="del-final">真的删除</button>') +
          G.T('<button type="button" tabindex="-1" class="btn" data-tact="del-cancel">取消</button></span>')
        : d
        ? '<span class="del-warn">' + G.TF('删除 {name}？', { name: esc(charLabel(curSummary())) }) + '</span><span class="m-dacts"><button type="button" tabindex="-1" class="btn danger" data-tact="del-confirm">' + G.T('确认删除') + '</button>' +
          G.T('<button type="button" tabindex="-1" class="btn" data-tact="del-cancel">取消</button></span>')
        : G.T('<span class="opt-text"><b>删除这个角色</b><span>删掉的先放进回收位，在角色页可以恢复</span></span><button type="button" tabindex="-1" class="btn ghost" data-tact="del-save">删除</button>')) +
      '</div>'
    );
  }
  // 自动分解其他职业武器（T36）：只有有职业的角色才显示（没有职业时什么武器都能用）。设置所有角色共用（存在全局那份里）。
  // 第一次打开时不直接打开，行里换成一段说明和「打开 / 取消」（和「删除这个角色」同一种行内确认）；确认过记在 tut.ascls，以后点了就开
  const OFFCLS_NAME = G.T('自动分解其他职业武器');
  function setOffClsRow(o) {
    const C = G.clsDef && G.clsDef();
    if (!C) return '';
    if (menu.offAsk && !o.salvageOffCls)
      return (
        '<div class="m-row ask offcls"><span class="opt-text"><b>' + G.TF('{name}？', { name: OFFCLS_NAME }) + '</b><span>' + G.TF('捡到{cls}用不了的武器时直接分解成火星，所得和手动分解一样。', { cls: C.name }) +
        G.TF('仓库、身上和背包里已有的不动；锁定的、烬铸和{relic}不分解。以后在这里随时能关。', { relic: G.RELIC_NAME }) + '</span></span>' +
        G.T('<span class="m-dacts"><button type="button" tabindex="-1" class="btn primary" data-tact="offcls-yes">打开</button>') +
        G.T('<button type="button" tabindex="-1" class="btn" data-tact="offcls-no">取消</button></span></div>')
      );
    return setSw(OFFCLS_NAME, G.T('捡到本职业用不了的武器时直接分解（不动仓库和身上的装备）'), !!o.salvageOffCls, 'data-tact="offcls"');
  }
  // 设置 → 画面「像素画面」（style-pixel，默认开）和 设置 → 地图「开放式荒原」（map-open，默认开）：存在这台设备上，不进存档，标题画面上还没有存档时也存得住。
  // localStorage 'cinder-abyss-lab'：只记和默认不一样的（px: false = 像素关，map: false = 开放式荒原关），两个都是默认时删掉这个键；
  // 老设备上的 { map: true } / { px: true } 照旧能用（就是默认：开）。脚本在开机时由 index.html 按它加载，改了要重新载入才生效：
  // 开关和这一次实际加载的不一样时，那一组下面多一行「重新载入后生效」+ 按钮。网址带 ?proto= / ?openmap= 时这一次以网址为准
  const LAB_KEY = 'cinder-abyss-lab';
  function labGet() {
    try {
      const o = JSON.parse(localStorage.getItem(LAB_KEY) || 'null');
      return { px: !(o && o.px === false), map: !(o && o.map === false) };
    } catch (e) {
      return { px: true, map: true };
    }
  }
  function labFlip(k) {
    const o = labGet();
    o[k] = !o[k];
    try {
      if (!o.px || !o.map) localStorage.setItem(LAB_KEY, JSON.stringify(Object.assign(o.px ? {} : { px: false }, o.map ? {} : { map: false })));
      else localStorage.removeItem(LAB_KEY);
    } catch (e) {}
  }
  function labNote(cur, loaded, px) {
    const L = window.CA_LAB || {};
    if (L.url) return G.T('<div class="m-row lab-note"><span class="opt-text"><b>这次由网址决定</b><span>网址里带了 proto / px / openmap 参数，开关下次打开游戏时生效</span></span></div>');
    // 像素画面：界面已经当场换了（G.uipx），只有 3D 画面要重新载入
    if (cur !== !!loaded && px) return G.T('<div class="m-row lab-note"><span class="opt-text"><b>画面重新载入后生效</b><span>界面已经换好，进度会先存好</span></span><button type="button" tabindex="-1" class="btn" data-tact="labreload">重新载入</button></div>');
    if (cur !== !!loaded) return G.T('<div class="m-row lab-note"><span class="opt-text"><b>重新载入后生效</b><span>进度会先存好</span></span><button type="button" tabindex="-1" class="btn" data-tact="labreload">重新载入</button></div>');
    return '';
  }
  function setPxRows() {
    const cur = labGet();
    return setSw(G.T('像素画面'), G.T('像素风画面，暗处靠火光照亮；关掉回到原来的立体画面'), cur.px, 'data-tact="labpx"') + labNote(cur.px, (window.CA_LAB || {}).px, true);
  }
  // 设置 → 语言（lang-en）：存在这台设备上（localStorage 'cinder-abyss-lang'），不进存档；换了重新载入。所有人都看得到（lang-launch）。
  // 两种语言的名字各用自己的文字写，不翻译
  const LANG_SEG = [['zh', '中文'], ['en', 'English']];
  function setLangRow() {
    return setGrp(G.T('语言') + ' · Language', setRow(G.T('界面语言'), G.T('换了会重新载入，进度先存好'), setSeg(LANG_SEG, G.lang, 'lang', 'lang')));
  }
  // 换语言：记在这台设备上，去掉网址里一次性的 ?lang= 再载入（不然网址又把它盖回去）
  G.setLang = function (v) {
    if (v !== 'zh' && v !== 'en') return false;
    try {
      localStorage.setItem('cinder-abyss-lang', v);
    } catch (e) {}
    if (G.persist) G.persist();
    const q = location.search.replace(/([?&])lang=(en|zh)\b&?/, '$1').replace(/[?&]$/, '');
    location.replace(location.pathname + q + location.hash);
    return true;
  };
  function setMapRows() {
    const cur = labGet();
    return setSw(G.T('开放式荒原'), G.T('灰烬荒原是一整片连着的大地图，路自己选；关掉回到原来的房间和走廊'), cur.map, 'data-tact="labmap"') + labNote(cur.map, (window.CA_LAB || {}).map);
  }
  // 设置 → 画面「界面缩放」（pc-ui）：自动 = 按屏幕高度（1080p 100%、1440p 133%）；手动 90–150%。窗口放不下时实际用的比选的小，说明行写实际的数
  const SET_UIK = [['auto', G.T('自动')], ['90', '90%'], ['100', '100%'], ['115', '115%'], ['130', '130%'], ['150', '150%']];
  function uiScaleRow() {
    const p = G.uiScalePref(), now = Math.round((G.uiK || 1) * 100);
    const note = p === 'auto' ? G.TF('自动：按屏幕高度放大，现在 {n}%', { n: now }) : now !== p ? G.TF('窗口放不下，现在按 {n}% 显示', { n: now }) : G.T('HUD、面板、浮窗的文字和按钮一起放大');
    return setRow(G.T('界面缩放'), note, setSeg(SET_UIK, String(p), 'uiscale', 'v')).replace('<div class="m-row">', '<div class="m-row uik">');
  }
  // 设置 → 战斗数据（play-stats，js/stats.js）：只存在这台设备上。导出 = 所有角色的一段文字（复制）或 .json 文件（下载）
  function setStatsRow() {
    const n = G.pstats.count(), has = n.f + n.a > 0;
    const note = menu.stMsg || (has ? G.TF('记了 {f} 场首领战、{a} 次进区。只存在本机，导出后可以发给开发者分析平衡', { f: n.f, a: n.a }) : G.T('打过首领、清过地图就有了。只存在本机，导出后可以发给开发者分析平衡'));
    return (
      '<div class="m-row pst"><span class="opt-text"><b>' + G.T('导出战斗数据') + '</b><span class="pst-note">' + note + '</span></span>' +
      (has ? '<span class="m-dacts"><button type="button" tabindex="-1" class="btn primary" data-tact="st-copy">' + G.T('复制') + '</button><button type="button" tabindex="-1" class="btn" data-tact="st-file">' + G.T('下载文件') + '</button></span>' : '') +
      '</div>' +
      (menu.stTxt ? '<textarea class="pst-txt" readonly rows="4" data-tact="st-sel" aria-label="' + G.T('导出战斗数据') + '">' + esc(menu.stTxt) + '</textarea>' : '') +
      (!has
        ? ''
        : menu.stAsk
        ? '<div class="m-row ask pst"><span class="opt-text"><b>' + G.T('清空战斗数据？') + '</b><span>' + G.T('所有角色的记录都会清掉，找不回来。存档不受影响') + '</span></span><span class="m-dacts"><button type="button" tabindex="-1" class="btn danger" data-tact="st-clear-yes">' +
          G.T('确认清空') + '</button><button type="button" tabindex="-1" class="btn" data-tact="st-clear-no">' + G.T('取消') + '</button></span></div>'
        : '<div class="m-row pst"><span class="opt-text"><b>' + G.T('清空数据') + '</b><span>' + G.T('从头记，存档不受影响') + '</span></span><button type="button" tabindex="-1" class="btn ghost" data-tact="st-clear">' + G.T('清空') + '</button></div>')
    );
  }
  function menuSettings() {
    const S = G.save, o = S.opts, Q = S.quest;
    const q = G.world.quality ? G.world.quality() : o.quality;
    return (
      '<div class="m-grps">' +
      setLangRow() +
      setGrp(G.T('画面'),
        // 像素画面下画质不管泛光 / 环境光遮蔽 / 抗锯齿（像素画面不走后期链），只调阴影、贴图和薄雾：说明行跟着改（style-pixel）
        setRow(G.T('画质'), G.px && G.world.pxRender ? (o.quality === 'auto' ? G.T('自动选择，掉帧时调低阴影、贴图和薄雾') : G.T('像素画面下：调阴影、贴图和薄雾的细节')) : o.quality === 'auto' ? G.T('自动选择，明显掉帧时会自动调低') : G.T('电脑吃力时调低'), setSeg(SET_Q, q, 'quality', 'q')) +
        // vf-vfx3：区域氛围（飘雪、余烬、远处的雷……），默认开
        setSw(G.T('环境特效'), G.T('各区飘雪、余烬、远雷这类背景效果'), o.ambience !== false, 'data-tact="opt" data-opt="ambience"') +
        // pc-ui：界面缩放（只在桌面；存在这台设备上，见 world.js 的 G.uiScalePref）
        (touchOn() || !G.uiScalePref ? '' : uiScaleRow()) +
        // 像素画面（style-pixel）：默认开，存在这台设备上
        setPxRows()) +
      // 触屏操作（mobile M1）：自动 = 手机、平板上打开；存在这台设备上（不进存档）。手机版 M2 的几项只在触屏模式下显示
      setGrp(G.T('操作'), (G.touch ? setRow(G.T('触屏操作'), G.T('自动：手机、平板上打开'), setSeg(SET_T, G.touch.mode, 'touchmode', 'm')) : '') + (touchOn() ? touchSettings() : '') +
        // hint-once：新手提示开关（所有角色共用）。关了只剩改版说明；帮助页「重新显示新手提示」会把它打开
        setSw(G.T('新手提示'), G.T('操作和系统说明，每条只出一次'), hintsOn(), 'data-tact="hints"')) +
      setGrp(G.T('拾取'),
        setRow(G.T('普通物品'), G.T('魔法、稀有物品总是自动拾取'), setSeg(SET_N, normMode(), 'normmode', 'mode')) +
        setSw(G.T('折叠普通物品的名牌'), G.T('地上只留一个小点，悬停或按住 Alt 展开'), !!o.hideNormal, 'data-tact="opt" data-opt="hideNormal"') +
        setOffClsRow(o) +
        // 主线（quest D2）：关了只藏追踪条、小地图上的金色记号和地图上的角标，进度和奖励照常记。主线走完以后不再显示这个开关
        (Q && Q.n < G.QUEST_N ? setSw(G.T('显示主线'), G.T('追踪条、小地图上的金色箭头和区域卡片上的角标。关了进度照常记'), !Q.off, 'data-tact="quest"') : '')) +
      // 开放式荒原（map-open）：默认开，存在这台设备上
      setGrp(G.T('地图'), setMapRows()) +
      // 打击手感（vf-vfx2）：三个开关，默认都开
      setGrp(G.T('打击手感'),
        setSw(G.T('受击闪光'), G.T('敌人挨打时闪一下亮光'), o.hitFlash !== false, 'data-tact="opt" data-opt="hitFlash"') +
        setSw(G.T('顿帧'), G.T('重击、暴击时画面停顿一瞬'), o.hitStop !== false, 'data-tact="opt" data-opt="hitStop"') +
        setSw(G.T('镜头震动'), G.T('大招落地、挨重击时镜头晃一下'), o.shake !== false, 'data-tact="opt" data-opt="shake"') +
        // ult-slice：放角色技时的定格演出。三档战斗结果完全一样，只差画面
        setRow(G.T('大招演出'), G.cutinMode() === 'off' ? G.T('放角色技时不定格，直接出招') : G.cutinMode() === 'short' ? G.T('定格一瞬、闪一下技能名') : G.T('放角色技时定格、镜头切近，约 2 秒，可按空格跳过'), setSeg(SET_CUTIN, G.cutinMode(), 'cutin', 'v'))) +
      // sfx-synth：声音。滑条拖动时立即生效（onMenuInput），松手才存档
      setGrp(G.T('声音'), setSw(G.T('静音'), G.T('关掉所有声音'), !!o.mute, 'data-tact="opt" data-opt="mute"') + SET_VOL.map((v) => setRow(v[1], v[2], volSlider(v[0]))).join('') +
        setRow(G.T('音乐来源'), o.musicSrc === 'gen' ? G.T('游戏实时生成的音乐') : G.T('做好的乐曲，没加载好时先用实时生成的'), setSeg(SET_MSRC, o.musicSrc === 'gen' ? 'gen' : 'rec', 'musicsrc', 'v'))) +
      setGrp(G.T('战斗数据'), setStatsRow()) +
      (menu.title ? '' : setGrp(G.T('角色'), setDelRow())) +
      '</div>' +
      (touchOn() ? G.T('<p class="m-note">设置会存进存档；触屏的几项只存在这台设备上。</p>') + setDevRow() : G.T('<p class="m-note">设置会存进存档。</p>'))
    );
  }
  // 设备信息（rot-safe，只在触屏模式下）：收着，点开是一小块等宽字（屏幕、视口、安全区……），反馈画面问题时截图用；数值由 touch.js 实时刷新
  const canCopy = () => !!(window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText);
  function setDevRow() {
    const on = !!menu.devInfo;
    return (
      '<div class="m-dev-box"><button type="button" tabindex="-1" class="m-row m-dev-row' + (on ? ' on' : '') + G.T('" data-tact="devinfo"><span class="opt-text"><b>设备信息</b><span>屏幕和视口的数值，反馈画面问题时截图用</span></span><span class="m-dev-t">') + (on ? G.T('收起') : G.T('展开')) + '</span></button>' +
      (on ? '<pre id="m-dev" class="m-dev">' + esc(G.touch.devText()) + '</pre>' + (canCopy() ? G.T('<button type="button" tabindex="-1" class="btn ghost m-dev-copy" data-tact="devcopy">复制</button>') : '') +
        // 画面测试（rot-safe2）：屏幕底边涂几条色带，截图看哪一层画到了底；不存，刷新就关
        setSw(G.T('画面测试'), G.T('在屏幕底边涂几条色带，截图发回来'), G.touch.probeOn(), 'data-tact="devprobe"') : '') +
      '</div>'
    );
  }
  function menuHelp() {
    return (
      '<div class="m-keys">' + helpRows().map((k) => helpKey(k[0], k[1])).join('') + '</div>' +
      '<p class="m-note">' + (G.openMap ? touchText(G.T('每片地图打倒出口的守关者，在传送门前按 F；第三片里是首领。')) : G.T('沿着路一直走，打倒尽头的首领。')) + G.T('战斗、宝石、天赋和火星的说明在游戏里按 <kbd>H</kbd> 查看。') + '</p>'
    );
  }
  // 素材致谢：和 assets/README.md 的清单一致（全部 CC0）
  const CREDITS = [
    ['Poly Haven', G.T('地面与岩壁贴图')],
    ['ambientCG', G.T('地面与岩壁贴图')],
    ['KayKit Dungeon Remastered、Halloween Bits（Kay Lousberg）', G.T('布景模型')],
    ['Kenney Nature Kit', G.T('布景模型')],
    ['Quaternius Ultimate Modular Men', G.T('主角模型')],
    ['Quaternius Animated Zombie、Animated Monster、Easy Enemy', G.T('游魂、烬骸仆从、喷吐者等角色模型')],
    [G.T('Tozan、Tsorthan Grove、Robin Lamb（OpenGameArt）'), G.T('霜骨沼泽、烬渊深处的探索音乐，倒下时的短音乐')],
  ];
  function menuCredits() {
    return (
      '<div class="m-credits">' + CREDITS.map((c) => '<div class="m-cr"><b>' + c[0] + '</b><span>' + c[1] + ' · CC0</span></div>').join('') + '</div>' +
      G.T('<p class="m-note">以上素材均以 CC0 授权公开，在此致谢。渲染用 three.js r186（MIT 许可）。部分场景模型由 AI 根据我们的文字描述生成，经脚本处理后使用。标题画面和各区的其余背景音乐由 AI（ACE-Step 1.5）根据我们的文字描述生成，经剪辑后使用；没加载好时先用游戏实时生成的音乐。其余美术、音乐、音效与玩法均为原创。</p>')
    );
  }
  const MENU_VIEW = {
    settings: [G.T('设置'), menuSettings],
    help: [G.T('操作说明'), menuHelp],
    credits: [G.T('致谢'), menuCredits],
    chars: [G.T('角色'), menuChars],
    cls: [clsTitle, menuClass],
  };

  function renderMenu() {
    if (menu.title) {
      const has = hasSave();
      el.tContinue.classList.toggle('has', has); // 没有存档时不显示「继续游戏」
      el.tSave.innerHTML = has ? saveLine() : '';
      // 角色：有存档才显示；6 栏都满时「新游戏」变灰，提示先删一个
      const n = has ? slotList().slots.filter(Boolean).length : 0;
      el.tCharsN.textContent = has ? n + ' / ' + (G.SLOT_N || 6) : '';
      const full = slotsFull();
      const lock = has && !!G.slots && G.slots.legacy();
      el.tChars.classList.toggle('has', has && !lock);
      el.tNew.classList.toggle('off', full || lock);
      el.tNewHint.textContent = lock ? G.T('存档写不进去，暂时不能新建') : full ? G.T('6 栏都满了，先删一个') : '';
      el.tNew.classList.toggle('wide', !!el.tNewHint.textContent); // 矮屏两列时有说明的那个占一整行
      el.title.classList.toggle('ready', menu.ready);
    }
    const host = menu.title ? el.tView : el.pView;
    const list = menu.title ? el.tMenu : el.pMenu;
    const v = MENU_VIEW[menu.view];
    list.style.display = v ? 'none' : '';
    // 同一个子页里重画（点职业卡、删除确认的下一步）：不再播一遍弹出动画，免得每点一下闪一次
    const still = !!v && host.firstElementChild && host.firstElementChild.dataset && host.firstElementChild.dataset.view === menu.view;
    // 职业选择在窄屏 / 矮屏上底栏已经有「返回」：右上不再放第二个（Esc 照常返回）。m-body 是子页的滚动区；职业选择和角色页窄屏时滚的是里面的列表
    const cpt = compactUi() && (menu.view === 'cls' || menu.view === 'chars');
    host.innerHTML = v
      ? '<div class="m-view' + (still ? ' still' : '') + (cpt ? ' cpt' : '') + '" data-view="' + menu.view + '"><div class="m-head"><b>' + (typeof v[0] === 'function' ? v[0]() : v[0]) + '</b>' +
        (cpt && menu.view === 'cls' ? '' : G.T('<button type="button" tabindex="-1" class="btn sm" data-tact="back">返回<kbd>Esc</kbd></button>')) + '</div>' +
        '<div class="m-body" data-list data-scroll="menu">' + v[1]() + '</div></div>'
      : '';
    (menu.title ? el.title : el.pause).classList.toggle('sub', !!v);
    if (!menu.title) el.pause.classList.toggle('set', menu.view === 'settings'); // 设置：卡片放宽，放得下时两列
    if (menu.title) {
      el.title.classList.toggle('chars', menu.view === 'chars' || menu.view === 'cls');
      el.title.classList.toggle('clsv', menu.view === 'cls'); // 职业选择：藏起标志，手机上改成底部一栏、上面露出主角
    }
  }

  // 标题画面期间敌人 / 召唤物先藏起来（模拟不推进，它们会定在原地）
  function hideActors() {
    const st = G.state;
    for (const list of [st.enemies, st.minions || []]) {
      for (const e of list) {
        const g = e.ent && e.ent.group;
        if (g && g.visible) {
          g.visible = false;
          menu.hidden.push(g);
        }
      }
    }
  }
  function showActors() {
    for (const g of menu.hidden) g.visible = true;
    menu.hidden.length = 0;
  }

  // fromGame：从暂停菜单回来（区域早就建好了）；false：载入时，等 main.js 进区后调 titleReady
  function showTitle(fromGame) {
    if (ui.isOpen) close();
    closeIntro();
    closePause();
    menu.title = true;
    // 标题画面盖着时 G.ui.update 不跑（main.js），旁白卡的 held 不会自己切：正在放 / 排着的卡这里直接藏起来、计时停住，回到游戏后照常接着放
    if (nc.root && !nc.held) {
      nc.held = true;
      nc.root.classList.add('held');
    }
    closeClass();
    menu.view = null;
    menu.ready = !!fromGame;
    menu.t = 0;
    menu.focus = null;
    const cam = G.world.camera;
    menu.q0 = cam ? cam.quaternion.clone() : null;
    document.documentElement.classList.add('title-on');
    el.title.classList.add('on');
    hideTip();
    if (fromGame) hideActors();
    renderMenu();
  }
  function titleReady() {
    menu.ready = true;
    hideActors();
    if (menu.title) renderMenu();
  }
  function hideTitle() {
    if (!menu.title) return;
    closeClass();
    menu.title = false;
    menu.view = null;
    document.documentElement.classList.remove('title-on');
    el.title.classList.remove('on', 'sub', 'chars', 'clsv');
    showActors();
    const cam = G.world.camera;
    if (cam && menu.q0) {
      cam.quaternion.copy(menu.q0); // 镜头位置下一帧由 W.update 摆回角色身上
      cam.updateMatrixWorld();
    }
    G.world.update(0);
    const f = menu.after;
    menu.after = null;
    if (f) f();
  }
  // 每帧（标题画面开着时，由 main.js 调用）：区域的火光、飘尘照常动，角色原地站着呼吸，镜头绕着角色慢慢转一点、平移一点
  function titleFrame(dt) {
    const W = G.world, P = G.player, cam = W.camera;
    if (!cam || !menu.ready) return;
    menu.t += dt;
    W.update(dt);
    if (P.ent) W.animEnt(P.ent, dt, false);
    if (!menu.focus) {
      // 游戏镜头的焦点：视线和 1 米高的水平面的交点；镜头相对焦点的偏移在整个标题画面期间不变
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(menu.q0 || cam.quaternion);
      const k = (1 - cam.position.y) / fwd.y;
      menu.focus = new THREE.Vector3(cam.position.x + fwd.x * k, 1, cam.position.z + fwd.z * k);
      menu.off = cam.position.clone().sub(menu.focus).multiplyScalar(1.12);
    }
    const t = menu.t;
    const yaw = Math.sin(t * 0.06) * 0.26; // 左右各转约 15 度，一个来回约 100 秒
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // 职业选择（class-d2）：镜头推近到主角身上（距离 × 0.42），看得清他手里换上的起手武器；离开子页再慢慢拉回去。
    // 漂移和往左让的距离一起缩，主角还在画面右侧的同一处，只是更大
    const zk = menu.view === 'cls' ? (G.viewW() < 560 ? 0.6 : 0.42) : 1; // 手机竖屏上留出头顶的余量
    menu.zoom = menu.zoom === undefined ? zk : menu.zoom + (zk - menu.zoom) * Math.min(1, dt * 3);
    const z = menu.zoom, o = menu.off, k = (1 - z) / 0.58; // k：推近的程度 0..1
    // 窄屏（手机）：主角居中、往画面上方挪（职业选择那一栏在下面）；宽屏：往下挪一点，别顶到画面上沿
    const narrow = G.viewW() < 560;
    const side = narrow ? 3.5 * (1 - k) : 3.5;
    const ox = o.x * c + o.z * s, oz = -o.x * s + o.z * c, ol = Math.hypot(ox, oz) || 1;
    const fwd = (narrow ? -1.8 : 0.9) * k; // 沿镜头朝向（水平）挪：正 = 远离镜头，主角在画面里往下
    // 焦点往镜头左边让 3.5 米：角色站在画面右侧，左边一栏留给标志和按钮
    const fx = menu.focus.x + (Math.sin(t * 0.045) * 1.6 - side * c) * z - (ox / ol) * fwd, fz = menu.focus.z + (Math.cos(t * 0.07) * 1.0 + side * s) * z - (oz / ol) * fwd;
    cam.position.set(fx + ox * z, menu.focus.y + o.y * z, fz + oz * z);
    cam.lookAt(fx, menu.focus.y, fz);
    cam.updateMatrixWorld();
  }

  function openPause() {
    if (menu.title || menu.pause || ui.isOpen || ui.intro) return false;
    menu.pause = true;
    menu.view = null;
    el.pause.classList.add('on');
    document.body.classList.add('paused');
    hideTip();
    renderMenu();
    G.sfx('click');
    return true;
  }
  function closePause() {
    if (!menu.pause) return;
    menu.pause = false;
    menu.view = null;
    menu.delSelf = 0;
    menu.offAsk = menu.stAsk = false;
    menu.stMsg = menu.stTxt = '';
    el.pause.classList.remove('on', 'sub');
    document.body.classList.remove('paused');
    el.pView.innerHTML = '';
    el.pMenu.style.display = '';
    hideTip();
  }

  // 新游戏：没有存档时直接开始（区域已经在背后建好）；有存档时在第一个空栏建一个新角色、重载进去（原来的角色都留着）。6 栏都满时不动
  function newGame() {
    if (hasSave()) {
      const k = G.slots && !G.slots.legacy() ? G.slots.firstEmpty() : -1;
      G.sfx('click');
      if (k < 0) {
        renderMenu();
        return;
      }
      return openClass('new', k); // 先选职业（class-d2），选定后在这一栏建角色、重载进去
    }
    G.sfx('click');
    openClass('new', -1);
  }
  // 职业选定（新角色）：有存档时在 k 栏建好、重载进去；没有存档时就地换上起手、开始
  function newWithClass(cls, k) {
    if (hasSave()) {
      if (G.slots.create(k, cls)) enterReload();
      else renderMenu();
      return;
    }
    closeClass();
    G.applyClass(cls, 'new');
    if (G.world && G.world.setPlayerClass) G.world.setPlayerClass(); // 职业定了：外观换成它的
    startHere(k);
  }
  // 还没有存档的新角色就地开始（不重载）：k = 落在哪一栏（-1 = 当前栏）
  function startHere(k) {
    if (k >= 0 && G.slots) G.slots.claim(k);
    if (G.holdSave) G.holdSave(false);
    G.persist();
    G.sfx('click');
    hideTitle();
  }
  const MENU_ACT = {
    // 设置 → 画面「界面缩放」（pc-ui）：立即生效（整页重排），存在这台设备上
    uiscale(d) {
      G.sfx('click');
      if (G.setUiScale) G.setUiScale(d.v === 'auto' ? 'auto' : +d.v);
      renderMenu();
    },
    // 设置 → 语言 / 标题画面右下的切换键（lang-en）
    lang(d) {
      G.sfx('click');
      if (d.lang && d.lang !== G.lang) G.setLang(d.lang);
    },
    // 设置 → 画面「像素画面」/ 地图「开放式荒原」：存在这台设备上（见 labGet），不改存档
    labpx() {
      labFlip('px');
      if (!(window.CA_LAB || {}).url) G.uipx.set(labGet().px); // 界面当场换；3D 画面要重新载入（labNote）
      G.sfx('click');
      renderMenu();
    },
    labmap() {
      labFlip('map');
      G.sfx('click');
      renderMenu();
    },
    labreload() {
      G.persist();
      location.reload();
    },
    // 设置 → 战斗数据（play-stats）
    // 全选摆出来的那段文字（点一下它也会再全选）；iOS 上只读的文本框光 select() 不一定选得上，要再给一次范围
    'st-sel'() {
      const a = document.querySelector('.pst-txt');
      if (!a) return;
      a.focus({ preventScroll: true });
      a.select();
      a.setSelectionRange(0, a.value.length);
    },
    'st-copy'() {
      G.sfx('click');
      const done = (t, msg, txt) => {
        if (menu.view !== 'settings') return; // 等压缩的时候已经换页了
        menu.stMsg = msg;
        menu.stTxt = txt;
        renderMenu();
        if (txt) MENU_ACT['st-sel']();
      };
      const p = G.pstats.pack();
      const ok = (t) => done(t, G.TF('已复制（约 {n} KB）', { n: Math.max(1, Math.round(t.length / 1024)) }), '');
      const no = (t) => done(t, G.T('浏览器不让复制，请手动复制下面这段文字'), t);
      // Safari 只认点击当下的写入：把还没压好的文字当 Promise 交给剪贴板；没有 ClipboardItem 的浏览器等压好再写
      const late = () => p.then((t) => (canCopy() ? navigator.clipboard.writeText(t).then(() => ok(t), () => no(t)) : no(t)));
      let w = null;
      try {
        if (canCopy() && navigator.clipboard.write && window.ClipboardItem) w = navigator.clipboard.write([new ClipboardItem({ 'text/plain': p.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      } catch (e) {
        w = null;
      }
      return w ? w.then(() => p.then(ok), late) : late();
    },
    'st-file'() {
      G.sfx('click');
      const t = G.pstats.json(), a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([t], { type: 'application/json' }));
      a.download = 'cinder-stats-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      menu.stMsg = G.TF('已下载（约 {n} KB）', { n: Math.max(1, Math.round(t.length / 1024)) });
      menu.stTxt = '';
      renderMenu();
    },
    'st-clear'() {
      menu.stAsk = true;
      G.sfx('click');
      renderMenu();
    },
    'st-clear-no'() {
      menu.stAsk = false;
      G.sfx('click');
      renderMenu();
    },
    'st-clear-yes'() {
      G.pstats.clear();
      menu.stAsk = false;
      menu.stMsg = G.T('已清空');
      menu.stTxt = '';
      G.sfx('click');
      renderMenu();
    },
    devinfo() {
      menu.devInfo = !menu.devInfo;
      G.sfx('click');
      renderMenu();
    },
    devprobe() {
      G.touch.probe(!G.touch.probeOn());
      G.sfx('click');
      renderMenu();
    },
    devcopy() {
      const b = document.querySelector('.m-dev-copy');
      const say = (t) => b && (b.textContent = t);
      try {
        navigator.clipboard.writeText(G.touch.devText()).then(() => say(G.T('已复制')), () => say(G.T('复制失败')));
      } catch (e) {
        say(G.T('复制失败'));
      }
    },
    // 自动分解其他职业武器（T36）：开着就关（关着时存档里不留这个键）；没开过（tut.ascls 没有）先在行里问一次，问过的直接开
    offcls() {
      const S = G.save, o = S.opts;
      if (o.salvageOffCls) delete o.salvageOffCls;
      else if (S.tut.ascls) o.salvageOffCls = true;
      else menu.offAsk = true;
      if (!menu.offAsk) G.persist();
      G.sfx('click');
      renderMenu();
    },
    'offcls-yes'() {
      const S = G.save;
      S.tut.ascls = 1;
      S.opts.salvageOffCls = true;
      menu.offAsk = false;
      G.persist();
      G.sfx('click');
      renderMenu();
    },
    'offcls-no'() {
      menu.offAsk = false;
      G.sfx('click');
      renderMenu();
    },
    // 设置里的「删除这个角色」（B4a 从地图页挪过来）：确认两次，删掉的进回收位，换成一个新角色
    'del-save'() {
      menu.delSelf = 1;
      G.sfx('click');
      renderMenu();
    },
    'del-cancel'() {
      menu.delSelf = 0;
      G.sfx('click');
      renderMenu();
    },
    'del-confirm'() {
      menu.delSelf = 2;
      G.sfx('click');
      renderMenu();
    },
    'del-final'() {
      menu.delSelf = 0;
      if (G.resetSave()) location.reload(); // 回收位写不进去时什么都不删（提示条已经亮了）
      else renderMenu();
    },
    touchmode(d) {
      if (G.touch) G.touch.setMode(d.m);
      G.sfx('click');
      renderMenu();
    },
    tsize(d) {
      if (G.touch) G.touch.setPref('size', d.v);
      G.sfx('click');
      renderMenu();
    },
    tmirror() {
      if (G.touch) G.touch.setPref('mirror', !G.touch.prefs.mirror);
      G.sfx('click');
      renderMenu();
    },
    tvibe() {
      if (G.touch) G.touch.setPref('vibe', !G.touch.prefs.vibe);
      G.sfx('click');
      renderMenu();
    },
    continue() {
      G.sfx('click');
      if (G.needClassPick && G.needClassPick()) return openClass('pick'); // 老角色先选职业（class-d2）
      hideTitle();
    },
    'cl-sel'(d) {
      if (!menu.cls || !G.CLASSES[d.cls]) return;
      menu.cls.sel = d.cls;
      G.sfx('click');
      clsPreview(d.cls);
      renderMenu();
    },
    'cl-ok'() {
      const M = menu.cls;
      if (!M) return;
      if (M.mode === 'repick' && M.sel === G.save.cls) return G.sfx('click');
      G.sfx('click');
      if (M.mode === 'new') return newWithClass(M.sel, M.k);
      const r = G.applyClass(M.sel, M.mode);
      closeClass();
      if (r && r.ok) ui.clsDone = { cls: M.sel, mode: M.mode, moved: r.moved, equipped: r.equipped, skill: r.skill };
      if (M.mode === 'pick') {
        menu.view = null;
        hideTitle();
        if (r && r.ok) clsToast(ui.clsDone);
      } else {
        menu.view = 'chars';
        renderMenu();
      }
    },
    'cl-re'() {
      G.sfx('click');
      if (G.canRepick()) openClass('repick');
    },
    new: newGame,
    // 标题画面的「开场故事」：重看一遍，放完回到标题画面（存档不动）
    story() {
      G.sfx('click');
      playStory(null, {});
    },
    // 角色页：进入（当前加载的就是它就直接继续，否则设成 active 后重载）/ 新建 / 删除（确认两次）/ 恢复
    'ch-play'(d) {
      const k = +d.slot;
      if (G.slots.loaded(k)) return MENU_ACT.continue();
      G.sfx('click');
      if (G.slots.select(k)) enterReload();
    },
    'ch-new'(d) {
      const k = +d.slot;
      G.sfx('click');
      openClass('new', k); // 先选职业（class-d2）
    },
    'ch-del'(d) {
      menu.del = { k: +d.slot, step: 1 };
      G.sfx('click');
      renderMenu();
    },
    'ch-del2'() {
      if (menu.del) menu.del.step = 2;
      G.sfx('click');
      renderMenu();
    },
    'ch-del3'() {
      const del = menu.del;
      menu.del = null;
      if (!del) return;
      G.sfx('click');
      const was = G.slots.cur() === del.k;
      if (G.slots.remove(del.k) && was) location.reload(); // 删的是当前加载的角色：重载回标题画面（不再写回它）
      else renderMenu();
    },
    'ch-cancel'() {
      menu.del = null;
      G.sfx('click');
      renderMenu();
    },
    'ch-restore'() {
      G.sfx('click');
      const k = G.slots.restore();
      // 现在载入的是还没存过的新角色（标题画面上什么都没有时）：重载，让「继续游戏」指向恢复回来的角色
      if (k >= 0 && !G.slots.loaded(G.slots.cur())) location.reload();
      else renderMenu();
    },
    resume() {
      G.sfx('click');
      closePause();
    },
    // 返回主菜单：先存档，再盖上标题画面；「继续游戏」回到刚才的位置
    menu() {
      G.persist();
      G.sfx('click');
      showTitle(true);
    },
    back() {
      if (menu.offAsk) menu.offAsk = false;
      else if (menu.stAsk) menu.stAsk = false;
      else if (menu.delSelf) menu.delSelf = 0;
      else if (menu.del) menu.del = null;
      else if (menu.view === 'cls') {
        const re = menu.cls && menu.cls.mode === 'repick';
        closeClass();
        menu.view = re ? 'chars' : null;
      } else menu.view = null;
      G.sfx('click');
      renderMenu();
    },
  };
  function onMenuClick(e) {
    const a = e.target.closest('[data-tact]');
    if (!a) return;
    const d = a.dataset;
    const k = d.tact;
    if ((k === 'continue' || k === 'new' || k === 'chars' || k.startsWith('ch-') || k.startsWith('cl-')) && !menu.ready) return;
    if (k === 'new' && el.tNew.classList.contains('off')) return G.sfx('click');
    if (k === 'help' && menu.pause && !menu.title) {
      // 游戏里的「操作说明」直接打开帮助页的「操作」（只留一份文字）；标题画面上帮助页打不开，照旧是只读的一页
      G.sfx('click');
      open('help', 'keys');
    } else if (MENU_VIEW[k] && k !== 'cls') {
      closeClass();
      menu.view = k;
      menu.del = null;
      menu.delSelf = 0;
      menu.offAsk = menu.stAsk = false;
      menu.stMsg = menu.stTxt = '';
      menu.devInfo = false;
      G.sfx('click');
      renderMenu();
    } else if (k === 'quality' || k === 'opt' || k === 'normmode' || k === 'quest' || k === 'hints' || k === 'musicsrc' || k === 'cutin') {
      ACT[k](d); // 和存档选项走同一套：立即生效并存档
      renderMenu();
    } else if (MENU_ACT[k]) MENU_ACT[k](d);
  }
  // 音量滑条：拖动时立即生效，松手（change）时存档并放一声试听
  function onMenuInput(e) {
    const a = e.target;
    if (!a || a.dataset.tact !== 'vol') return;
    const k = a.dataset.k;
    if (!SET_VOL.some((o) => o[0] === k)) return;
    const v = Math.max(0, Math.min(100, Math.round(+a.value) || 0));
    G.save.opts[k] = v;
    const out = a.parentNode.querySelector('output');
    if (out) out.textContent = String(v);
    if (G.audio) G.audio.apply();
    if (e.type === 'change') {
      G.persist();
      if (k === 'volMaster' || k === 'volSfx') G.sfx('impact', { type: 'phys', w: 1, crit: false });
    }
  }
  // 标题画面 / 暂停菜单的按键（抢在 main.js 之前）：子页里 Esc 返回上一层；标题画面上回车 = 第一个按钮，其余按键都不进游戏
  function onMenuKey(e) {
    if (story.on) return; // 开场故事放着：按键归它
    if (!menu.title && !menu.pause) return;
    // 标题画面上按键不进游戏，按住 Alt 的详情（删除确认里的回收位说明）在这里切
    if (menu.title && (e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight')) {
      document.body.classList.add('alt-on');
      e.preventDefault();
      return;
    }
    if (e.code === 'Escape' && menu.view) {
      MENU_ACT.back();
    } else if (menu.title) {
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !menu.view && menu.ready) {
        if (hasSave()) MENU_ACT.continue();
        else newGame();
      }
      if (e.ctrlKey || e.metaKey) return; // 浏览器快捷键照常
    } else return;
    e.stopPropagation();
    e.preventDefault();
  }

  // ============================================================
  // 拖拽（指针事件 + 跟手的幽灵图标；不用 HTML5 DnD）
  // 来源：[data-drag="kind:id"]，kind = item / cur / sup / skill
  // ============================================================
  const drag = { on: false, armed: null, kind: '', id: '', src: null, hover: null, info: null, x: 0, y: 0, item: null, equipped: false, from: null, fromSlot: -1 };
  const NO_DROP = { el: null, ok: false, label: '', run: null };

  function dragDown(e) {
    drag.armed = null;
    if (e.button !== 0 || !ui.isOpen || drag.on) return;
    const src = e.target.closest ? e.target.closest('[data-drag]') : null;
    if (!src || !el.panel.contains(src)) return;
    const key = src.dataset.drag;
    const cut = key.indexOf(':');
    drag.armed = { kind: key.slice(0, cut), id: key.slice(cut + 1), src, x: e.clientX, y: e.clientY };
  }
  function dragMove(e) {
    if (drag.on) {
      const p = G.toFrame(e.clientX, e.clientY);
      return dragTrack(p.x, p.y);
    }
    const a = drag.armed;
    if (!a) return;
    if (!(e.buttons & 1)) {
      drag.armed = null;
      return;
    }
    if (Math.hypot(e.clientX - a.x, e.clientY - a.y) < (e.pointerType === 'touch' ? 8 : 6)) return; // 没挪出几像素：还是一次点击（手指按住不动是长按看详情，挪过 8 px 才是拖拽）
    drag.armed = null;
    const p = G.toFrame(e.clientX, e.clientY);
    dragStart(a, p.x, p.y);
  }
  function dragUp(e) {
    drag.armed = null;
    if (!drag.on) return;
    const p = G.toFrame(e.clientX, e.clientY);
    dragTrack(p.x, p.y);
    const info = drag.info;
    endDrag();
    swallowClick();
    if (info && info.ok && info.run) {
      info.run();
    } else if (info && info.label && !info.ok) {
      if (ui.tab === 'inv') ui.invMsg = info.label;
      G.sfx('deny');
    }
    render();
  }

  function dragStart(a, x, y) {
    let icon;
    drag.item = null;
    drag.equipped = false;
    drag.from = null;
    drag.fromSlot = -1;
    drag.fromImb = false;
    if (a.kind === 'item') {
      const f = findItem(a.id);
      if (!f) return;
      drag.item = f.item;
      drag.equipped = f.equipped;
      icon = itemIcon(f.item);
    } else if (a.kind === 'stash') {
      // 仓库里的一件（桌面仓库页）：拖回背包 = 取出
      const it = (ui.stashCache || []).find((x) => x.uid === a.id);
      if (!it) return;
      drag.item = it;
      icon = itemIcon(it);
    } else if (a.kind === 'sup') {
      if (!G.SUPPORTS[a.id]) return;
      if (a.src.classList.contains('sock')) drag.from = { skill: a.src.dataset.skill, idx: +a.src.dataset.idx };
      icon = ibox(IC.sup(a.id), 'gemb');
    } else if (a.kind === 'skill') {
      if (!G.SKILLS[a.id] || !G.save.skills[a.id]) return;
      if (a.src.classList.contains('barslot')) drag.fromSlot = +a.src.dataset.slot;
      else if (a.src.classList.contains('imbslot')) drag.fromImb = true; // 从装填槽拖出来
      icon = '<span class="ibox sk" style="--c:' + G.SKILLS[a.id].color + '">' + IC.skill(a.id) + '</span>';
    } else {
      return;
    }
    drag.on = true;
    drag.kind = a.kind;
    drag.id = a.id;
    drag.src = a.src;
    drag.hover = null;
    drag.info = NO_DROP;
    if (closePicker()) render(); // 选辅助的列表盖着辅助槽：换回卡片，让出落点
    // 拖物品时收起物品卡和小菜单（桌面上卡片盖在装备栏上，得让出落点）
    if ((a.kind === 'item' || a.kind === 'stash') && (ui.card || ui.pop)) {
      closeCard();
      ui.pop = null;
      for (const n of el.body.querySelectorAll('.sheet, .ui-pop')) n.remove();
    }
    if (ui.confirm) {
      ui.confirm = null;
      renderConfirm();
    }
    hideTip();
    a.src.classList.add('drag-src');
    el.ghost.innerHTML = icon + '<em></em>';
    el.ghost.className = 'on';
    document.body.classList.add('dragging');
    markTargets();
    dragTrack(x, y);
    edge.t = edge.acc = edge.inAt = 0;
    if (!edge.raf) edge.raf = requestAnimationFrame(edgeScroll);
    G.sfx('click');
  }

  // 拖起来的瞬间把所有落点标出来：能放的亮，不能放的暗
  function markTargets() {
    const body = el.body;
    // 仓库页：背包的物品能放进仓库，仓库的物品能拖回背包；宝石不进仓库
    const sg = body.querySelector('[data-grid="stash"]');
    if (sg) {
      if (drag.kind === 'item') sg.classList.add(drag.equipped ? 'drop-no' : 'drop-zone');
      else if (drag.kind === 'stash') {
        const bg = body.querySelector('.stp [data-grid="bag"]');
        if (bg) bg.classList.add('drop-zone');
        sg.classList.add('drop-no');
      } else sg.classList.add('drop-no');
    }
    if (drag.kind === 'item') {
      if (!drag.equipped) {
        body.querySelectorAll('.eq').forEach((n) => n.classList.add(n.dataset.slot === drag.item.slot && !lvlOff(drag.item) ? 'drop-ok' : 'drop-no'));
      } else {
        const bag = body.querySelector('.bag');
        if (bag) bag.classList.add('drop-zone');
      }
    } else if (drag.kind === 'sup') {
      body.querySelectorAll('.sock').forEach((n) => n.classList.add(G.supportFits(n.dataset.skill, drag.id) ? 'drop-ok' : 'drop-no'));
    } else if (drag.kind === 'skill') {
      const imb = armoryImb(drag.id);
      body.querySelectorAll('.barslot').forEach((n) => n.classList.add(imb ? 'drop-no' : 'drop-ok'));
      body.querySelectorAll('.imbslot').forEach((n) => n.classList.add(imb ? 'drop-ok' : 'drop-no'));
    }
  }

  function unequipTo(item, idx) {
    if (!G.unequip(item.slot)) {
      ui.invMsg = G.T('背包已满，无法卸下');
      return;
    }
    if (idx >= 0) G.moveBagItem(item, idx);
    ui.invMsg = '';
    G.sfx('drop');
  }
  function socketDrop(skill, idx) {
    const from = drag.from;
    const sup = drag.id;
    const displaced = (G.save.sockets[skill] || [])[idx] || null;
    if (!G.socketSupport(skill, idx, sup)) return;
    // 从别的孔拖过来、目标孔里原本有宝石：能放回去就两颗对调
    if (from && displaced && displaced !== sup && G.supportFits(from.skill, displaced)) G.socketSupport(from.skill, from.idx, displaced);
    G.sfx('gem');
  }

  // 指针下面是 under 时，松手会发生什么
  function dropInfo(under) {
    const q = (sel) => (under && under.closest ? under.closest(sel) : null);
    const inWin = !!q('#panel-win');
    const save = G.save;
    // 仓库页（桌面）：拖动存取，和点按走同一条路（stashPut / stashTake）
    const sgEl = inWin ? q('[data-grid="stash"]') : null;
    if (drag.kind === 'stash') {
      const bg = inWin ? q('.stp [data-grid="bag"]') : null;
      if (!bg) return NO_DROP; // 仓库里的东西不能丢到地上；仓库里不能挪位置
      if (save.bag.length >= G.BAG_SIZE) return { el: bg, ok: false, label: G.T('背包满了'), run: null };
      const uid = drag.id;
      return { el: bg, ok: true, label: G.T('取进背包'), run: () => stashTake(uid) };
    }
    if (sgEl && drag.kind !== 'item') return { el: sgEl, ok: false, label: G.T('只放物品，宝石不进仓库'), run: null };
    if (sgEl) {
      const item = drag.item;
      if (drag.equipped) return { el: sgEl, ok: false, label: G.T('先卸下，再放进仓库'), run: null };
      if (!(G.stash && G.stash.ok())) return { el: sgEl, ok: false, label: G.T('现在不能用仓库'), run: null };
      if (G.stash.list().length >= G.stash.MAX) return { el: sgEl, ok: false, label: G.T('仓库满了'), run: null };
      // 仓库是紧凑排列的：放进去 = 排到最后（这一页有空格时亮那一格）
      return { el: sgEl.querySelector('.cell.empty') || sgEl, ok: true, label: G.T('放进仓库'), run: () => stashPut(item) };
    }
    if (drag.kind === 'item') {
      const item = drag.item;
      if (!inWin) {
        if (drag.equipped) return { el: null, ok: false, label: G.T('先卸下，才能丢弃'), run: null };
        const x = drag.x, y = drag.y;
        return { el: null, ok: true, label: G.T('丢到地上'), run: () => askDrop(item, x, y) };
      }
      const eqEl = q('.eq');
      if (eqEl) {
        if (drag.equipped) return NO_DROP;
        if (eqEl.dataset.slot !== item.slot) return { el: eqEl, ok: false, label: G.TF('这一格只能放{slot}', { slot: G.SLOT_NAME[eqEl.dataset.slot] }), run: null };
        if (lvlOff(item)) return { el: eqEl, ok: false, label: lvlNote(item), run: null };
        const old = save.equip[item.slot];
        return {
          el: eqEl, ok: true, label: old ? G.TF('替换 {name}', { name: G.itemName(old) }) : G.T('装备'),
          run: () => {
            ui.sel = item.uid;
            ui.fresh.delete(item.uid);
            equipSel(item);
          },
        };
      }
      const cell = q('.cell');
      if (cell) {
        const idx = +cell.dataset.idx;
        if (!drag.equipped) {
          if (cell === drag.src) return NO_DROP;
          if (!cell.dataset.item) {
            // 背包是紧凑排列的：拖到空格 = 排到队尾。把真正的落点（第一个空格）亮出来，话也照实说
            const n = save.bag.length;
            if (save.bag[n - 1] === item) return NO_DROP; // 已经在队尾了
            return {
              el: el.body.querySelector('.cell[data-idx="' + n + '"]') || cell, ok: true, label: G.T('移到末尾'),
              run: () => {
                G.moveBagItem(item, n);
                G.sfx('drop');
              },
            };
          }
          return {
            el: cell, ok: true, label: G.T('交换位置'),
            run: () => {
              G.moveBagItem(item, idx);
              G.sfx('drop');
            },
          };
        }
        const other = cell.dataset.item ? findItem(cell.dataset.item) : null;
        if (other && other.item.slot === item.slot) {
          if (lvlOff(other.item)) return { el: cell, ok: false, label: lvlNote(other.item), run: null };
          return {
            el: cell, ok: true, label: G.TF('换上 {name}', { name: G.itemName(other.item) }),
            run: () => {
              ui.sel = other.item.uid;
              ui.fresh.delete(other.item.uid);
              equipSel(other.item);
            },
          };
        }
        if (save.bag.length >= G.BAG_SIZE) return { el: cell, ok: false, label: G.T('背包已满，无法卸下'), run: null };
        return { el: cell, ok: true, label: G.T('卸下'), run: () => unequipTo(item, idx) };
      }
      if (drag.equipped && q('.col-m')) {
        const bag = el.body.querySelector('.bag');
        if (save.bag.length >= G.BAG_SIZE) return { el: bag, ok: false, label: G.T('背包已满，无法卸下'), run: null };
        return { el: bag, ok: true, label: G.T('卸下'), run: () => unequipTo(item, -1) };
      }
      return NO_DROP;
    }
    if (drag.kind === 'sup') {
      const sock = inWin ? q('.sock') : null;
      if (sock) {
        const skill = sock.dataset.skill;
        const idx = +sock.dataset.idx;
        if (drag.from && drag.from.skill === skill && drag.from.idx === idx) return NO_DROP;
        if (!G.supportFits(skill, drag.id)) return { el: sock, ok: false, label: unfitText(skill, G.SUPPORTS[drag.id]), run: null };
        return { el: sock, ok: true, label: G.TF('镶进 {name}', { name: skName(skill) }), run: () => socketDrop(skill, idx) };
      }
      if (drag.from && inWin && q('.sk-r')) {
        const from = drag.from;
        return {
          el: el.body.querySelector('.sup-list'), ok: true, label: G.T('取下'),
          run: () => {
            G.socketSupport(from.skill, from.idx, null);
            G.sfx('click');
          },
        };
      }
      return NO_DROP;
    }
    if (drag.kind === 'skill') {
      const bs = inWin ? q('.barslot') : null;
      const id = drag.id;
      // 弹药匠：装填只进装填槽；装填槽里的拖出去就卸下
      const ib = inWin ? q('.imbslot') : null;
      if (ib) {
        if (!armoryImb(id)) return { el: ib, ok: false, label: G.T('只能放装填'), run: null };
        if (drag.fromImb) return NO_DROP;
        return { el: ib, ok: true, label: G.T('装进装填槽'), run: () => { G.imbueSlot(id); G.sfx('pickup'); } };
      }
      if (bs && armoryImb(id)) return { el: bs, ok: false, label: G.T('装填放进装填槽'), run: null };
      if (drag.fromImb && inWin && !q('.barstrip')) return { el: null, ok: true, label: G.T('卸下'), run: () => { G.imbueSlot(null); G.sfx('click'); } };
      if (bs) {
        const slot = +bs.dataset.slot;
        if (slot === drag.fromSlot) return NO_DROP;
        return {
          el: bs, ok: true, label: G.TF('绑定到 {key}', { key: KEY_LABEL[slot] }),
          run: () => {
            G.bindSkill(slot, id);
            G.sfx('pickup');
          },
        };
      }
      if (drag.fromSlot >= 0 && inWin && !q('.barstrip')) {
        const slot = drag.fromSlot;
        return {
          el: null, ok: true, label: G.T('移出技能栏'),
          run: () => {
            G.bindSkill(slot, null);
            G.sfx('click');
          },
        };
      }
    }
    return NO_DROP;
  }

  function dragTrack(x, y) {
    drag.x = x;
    drag.y = y;
    el.ghost.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    const sp = G.toScreen(x, y); // drag.x / y 是画面坐标，elementFromPoint 要屏幕坐标
    const info = dropInfo(document.elementFromPoint(sp.x, sp.y));
    if (drag.hover !== info.el || (drag.info && drag.info.ok !== info.ok)) {
      if (drag.hover) drag.hover.classList.remove('drop-hover', 'drop-bad');
      drag.hover = info.el;
      if (info.el) info.el.classList.add(info.ok ? 'drop-hover' : 'drop-bad');
    }
    drag.info = info;
    const cap = el.ghost.lastChild;
    if (cap.textContent !== info.label) cap.textContent = info.label;
    el.ghost.classList.toggle('ok', info.ok && !!info.label);
    el.ghost.classList.toggle('bad', !info.ok && !!info.label);
  }

  // 技能页拖宝石 / 技能时，指针贴近指针下那个滚动区（data-list：技能列表、卡片、辅助列表）的上下边（EDGE_SCROLL 像素内）就自动滚动，越贴边越快，
  // 远处的孔不用松手再滚。滚轮照常能滚（拖拽不拦 wheel）；列表一滚，scroll 监听会按指针位置重算落点。
  // 进了边带先停 EDGE_DELAY 再滚：从贴边的孔拖起、或松手落在贴边的孔上时，列表不会被顺手带走
  const EDGE_SCROLL = 40, EDGE_SPEED = 900, EDGE_DELAY = 250; // 边带宽度；贴到边上时每秒滚多少像素；进边带后等多少毫秒
  const edge = { raf: 0, t: 0, acc: 0, inAt: 0 };
  function edgeScroll(now) {
    edge.raf = 0;
    if (!drag.on || (drag.kind !== 'sup' && drag.kind !== 'skill') || ui.tab !== 'skills') return;
    edge.raf = requestAnimationFrame(edgeScroll);
    const dt = edge.t ? Math.min(0.25, (now - edge.t) / 1000) : 0; // 按真实时间滚，帧率低时速度不变；一帧最多按 250 毫秒算，卡顿后不会一下跳很远
    edge.t = now;
    const x = drag.x, y = drag.y;
    let list = null, r = null;
    for (const n of el.body.querySelectorAll('[data-list]')) {
      const b = G.rectToFrame(n.getBoundingClientRect());
      if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) (list = n), (r = b);
    }
    if (!list || !dt) {
      edge.acc = edge.inAt = 0;
      return;
    }
    let k = 0;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      if (y < r.top + EDGE_SCROLL) k = -(1 - (y - r.top) / EDGE_SCROLL);
      else if (y > r.bottom - EDGE_SCROLL) k = 1 - (r.bottom - y) / EDGE_SCROLL;
    }
    if (!k) {
      edge.acc = edge.inAt = 0;
      return;
    }
    if (!edge.inAt) edge.inAt = now;
    if (now - edge.inAt < EDGE_DELAY) return;
    // 慢的时候一帧不到 1 像素：攒够整像素再滚
    edge.acc += k * EDGE_SPEED * dt;
    const step = edge.acc < 0 ? Math.ceil(edge.acc) : Math.floor(edge.acc);
    if (!step) return;
    edge.acc -= step;
    list.scrollTop += step;
  }

  function endDrag() {
    if (edge.raf) cancelAnimationFrame(edge.raf);
    edge.raf = 0;
    drag.on = false;
    drag.hover = null;
    drag.info = null;
    el.ghost.className = '';
    document.body.classList.remove('dragging');
    el.panel.querySelectorAll('.drag-src, .drop-ok, .drop-no, .drop-hover, .drop-bad, .drop-zone').forEach((n) => {
      n.classList.remove('drag-src', 'drop-ok', 'drop-no', 'drop-hover', 'drop-bad', 'drop-zone');
    });
  }
  // Esc / 右键 / 失焦 / 换页：放弃这次拖拽，什么都不改
  function cancelDrag() {
    drag.armed = null;
    if (!drag.on) return false;
    endDrag();
    retip();
    return true;
  }
  // 松手后浏览器会立刻补一个 click（同一轮事件里）；只吞掉这一个，不影响玩家随后的真实点击
  function swallowClick() {
    ui.noClick = true;
    setTimeout(() => {
      ui.noClick = false;
    }, 0);
  }

  // ============================================================
  // 世界层：准星、脚下的生命 / 魔力弧、敌人名牌、方向箭头、地面掉落（提示 + 名牌文字）、拾取记录
  // ============================================================
  const wui = {
    ret: null, retState: 'off', arc: null, arcOn: null, arcX: 0, arcY: 0, lifeEl: null, manaEl: null, lifeQ: -1, manaQ: -1, lifeLow: null,
    plate: null, plateSig: '', plateOn: false, busyAt: -1e9, hits: -1, arrows: [], cands: [], tipX: 0, tipY: 0,
    feed: null, feedList: [],
    exec: null, execTxt: null, execOn: false, execFar: null, execX: -1, execY: -1,
    mplate: null, mpSig: '', mpOn: false, mpX: -1, mpY: -1,
  };

  function initWorldUi() {
    const root = $('wui');
    const arcL = 'M-5,23 C-24,23 -41,15 -45,2';
    const arcR = 'M5,23 C24,23 41,15 45,2';
    root.innerHTML =
      '<div id="parc"><svg viewBox="-52 -6 104 36" width="104" height="36">' +
      '<path class="pa-edge" d="' + arcL + '"/><path class="pa-edge" d="' + arcR + '"/>' +
      '<path class="pa-track" d="' + arcL + '"/><path class="pa-track" d="' + arcR + '"/>' +
      '<path class="pa-life" d="' + arcL + '" pathLength="100"/><path class="pa-mana" d="' + arcR + '" pathLength="100"/>' +
      '</svg></div><div id="nameplate"></div><div id="mplate"></div><div id="arrows"></div>' +
      '<div id="execp"><div class="ep"><kbd>F</kbd><i class="ico ico-ui-hand ui-in t-fk"></i><span></span></div><i></i></div>';
    wui.exec = $('execp');
    wui.execTxt = wui.exec.querySelector('span');
    wui.arc = $('parc');
    wui.lifeEl = root.querySelector('.pa-life');
    wui.manaEl = root.querySelector('.pa-mana');
    wui.plate = $('nameplate');
    wui.mplate = $('mplate');
    const box = $('arrows');
    for (let i = 0; i < 6; i++) {
      const d = document.createElement('div');
      d.className = 'arrow';
      d.innerHTML = '<i></i><b></b>';
      box.appendChild(d);
      wui.arrows.push({ el: d, tip: d.firstChild, txt: d.lastChild, on: false, kind: '', x: -1, y: -1, a: 99 });
    }
    wui.ret = $('reticle');
    // r-ping 是「找准星」时从外面收拢过来的一圈
    wui.ret.innerHTML = '<i class="r-ping"></i><i class="r-ring"></i><i class="r-dot"></i><i class="r-t t1"></i><i class="r-t t2"></i><i class="r-t t3"></i><i class="r-t t4"></i>';
    rx.ping = wui.ret.firstChild;
    wui.feed = $('feed');
  }

  // 准星要随时找得到：鼠标停了一阵再动、从隐藏变回显示（关面板、鼠标回到窗口）、换区域、复活、切回窗口时，
  // 外圈从大往小收拢一下，把视线引到准星上
  const RET_IDLE = 2200; // 毫秒：鼠标停这么久后再动就提示一下
  const rx = { ping: null, pingAt: -1e9, pings: 0, moveAt: 0, live: false, zone: null, dead: false, want: false };
  function retOnCanvas(t) {
    return !!t && (t === document.body || t === document.documentElement || t.tagName === 'CANVAS' || G.status.over(t));
  }
  function retPing(now) {
    if (now - rx.pingAt < 700 || !rx.ping || !rx.ping.animate) return;
    rx.pingAt = now;
    wui.ret.dataset.ping = ++rx.pings; // 测试用：提示过几次
    // 0.09 秒内从 3.2 倍淡入，再用 0.36 秒减速收拢到准星外圈，最后 0.15 秒淡掉
    rx.ping.animate(
      [
        { transform: 'scale(3.2)', opacity: 0 },
        { transform: 'scale(2.7)', opacity: 1, offset: 0.15, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' },
        { transform: 'scale(1.05)', opacity: 0.9, offset: 0.75 },
        { transform: 'scale(1)', opacity: 0 },
      ],
      { duration: 600 }
    );
  }

  // 鼠标指着哪个敌人：先用鼠标的地面落点粗筛，再按屏幕上「脚 → 头」的一条胶囊判定
  function enemyAt(mx, my) {
    const W = G.world;
    const m = G.input.mouse;
    const es = G.state.enemies;
    let best = null;
    let bd = 1e9;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead) continue;
      const h = (e.height || 1.8) * (e.elite ? 1.3 : 1);
      const dx = e.x - m.wx;
      const dz = e.z - m.wz;
      const reach = e.r + h * 1.6 + 1;
      if (dx * dx + dz * dz > reach * reach) continue;
      const f = wproj(e.x, 0, e.z);
      if (!f.ok) continue;
      const t = wproj(e.x, h, e.z);
      const s = wproj(e.x + e.r, 0, e.z);
      const rpx = Math.max(16, (s.x - f.x) * 1.2);
      const ty = G.clamp(my, t.y, f.y);
      const k = f.y !== t.y ? (ty - t.y) / (f.y - t.y) : 0;
      const d = Math.hypot(mx - (t.x + (f.x - t.x) * k), my - ty);
      if (d <= rpx && d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  // 召唤物的身高（世界单位）：名牌和悬停判定用
  const MINION_H = { thrall: 1.75, colossus: 2.9, pyre: 1.95 };
  // 鼠标指着哪只召唤物（判定方法与 enemyAt 相同）
  function minionAt(mx, my) {
    const ms = liveMinions();
    if (!ms.length) return null;
    const W = G.world;
    const m = G.input.mouse;
    let best = null;
    let bd = 1e9;
    for (let i = 0; i < ms.length; i++) {
      const x = ms[i];
      if (!x || x.dead) continue;
      const h = x.height || MINION_H[x.kind] || 1.8;
      const r = x.r || (x.kind === 'colossus' ? 1.1 : 0.5);
      const dx = x.x - m.wx;
      const dz = x.z - m.wz;
      const reach = r + h * 1.6 + 1;
      if (dx * dx + dz * dz > reach * reach) continue;
      const f = wproj(x.x, 0, x.z);
      if (!f.ok) continue;
      const t = wproj(x.x, h, x.z);
      const s = wproj(x.x + r, 0, x.z);
      const rpx = Math.max(14, (s.x - f.x) * 1.2);
      const ty = G.clamp(my, t.y, f.y);
      const k = f.y !== t.y ? (ty - t.y) / (f.y - t.y) : 0;
      const d = Math.hypot(mx - (t.x + (f.x - t.x) * k), my - ty);
      if (d <= rpx && d < bd) {
        bd = d;
        best = x;
      }
    }
    return best;
  }
  // 召唤物的小名牌：名字、生命、在做什么（守像另写嘲讽冷却）
  function minionPlate(x) {
    const p = wui.mplate;
    if (!x) {
      if (wui.mpOn) {
        wui.mpOn = false;
        wui.mpSig = '';
        p.classList.remove('on');
      }
      return;
    }
    const sk = x.skill && G.SKILLS[x.skill];
    const name = x.name || MINION_NAME[x.kind] || (sk ? sk.name : G.T('召唤物'));
    const tg = x.target && !x.target.dead ? x.target : null;
    const focus = typeof G.focusTarget === 'function' ? G.focusTarget() : null;
    const doing = x.rising > 0 ? G.T('正在现身') : x.state === 'beam' && tg ? G.TF('灼链 {name}', { name: tg.name }) : x.state === 'meteor' ? G.T('召下坠焰') : tg ? (tg === focus ? G.T('集火 ') : G.T('攻击 ')) + tg.name : G.T('跟随中');
    const cmax = x.kind === 'pyre' && x.ctx && x.ctx.minion && x.ctx.minion.charge ? x.ctx.minion.charge.max : 0;
    const taunt = x.kind === 'colossus' && x.tauntCdMax > 0 ? (x.tauntCd > 0.05 ? G.TF('嘲讽 {s} 秒', { s: Math.ceil(x.tauntCd) }) : G.T('嘲讽就绪'))
      : cmax ? (x.charge >= cmax ? G.T('焰蓄已满') : G.TF('焰蓄 {n} / {max}', { n: Math.floor(x.charge || 0), max: cmax })) : '';

    const sig = name + '|' + Math.ceil(x.hp) + '|' + x.maxHp + '|' + doing + '|' + taunt;
    if (sig !== wui.mpSig) {
      wui.mpSig = sig;
      p.className = 'on ' + (x.kind === 'colossus' || x.kind === 'pyre' ? x.kind : 'thrall');
      p.innerHTML =
        '<div class="mp-top"><b>' + esc(name) + G.T('</b><em>召唤物</em></div>') +
        '<div class="mp-hp"><i style="width:' + Math.round(G.clamp(x.maxHp > 0 ? x.hp / x.maxHp : 0, 0, 1) * 100) + '%"></i><span>' + fmtInt(Math.max(0, Math.ceil(x.hp))) + ' / ' + fmtInt(x.maxHp) + '</span></div>' +
        '<div class="mp-note"><span' + (tg && tg === focus ? ' class="focus"' : '') + '>' + esc(doing) + '</span>' + (taunt ? '<span class="' + ((cmax ? x.charge < cmax : x.tauntCd > 0.05) ? '' : 'ready') + '">' + taunt + '</span>' : '') + '</div>';
    }
    wui.mpOn = true;
    const q = wproj(x.x, (x.height || MINION_H[x.kind] || 1.8) + 0.45, x.z);
    const px = Math.round(q.x);
    const py = Math.round(q.y - 8);
    if (px !== wui.mpX || py !== wui.mpY) {
      wui.mpX = px;
      wui.mpY = py;
      p.style.transform = 'translate(' + px + 'px,' + py + 'px) translate(-50%,-100%)';
    }
  }

  // 地面掉落的一行概要与升降标记（半秒重算一次）
  function lootInfo(l, now) {
    let u = l.ui;
    if (!u) u = l.ui = { base: l.label, t: -1e9, badge: '', alt: '', normal: false };
    if (now - u.t < 500) return u;
    u.t = now;
    const save = G.save;
    if (l.kind === 'item') {
      const v = verdict(l.data);
      u.badge = v ? VD_GLYPH[v.badge] : '';
      u.alt = G.TF('{r} {slot} · 物品等级 {lv}', { r: G.RARITY_NAME[l.data.rarity], slot: G.SLOT_NAME[l.data.slot], lv: l.data.ilvl });
      u.normal = l.data.rarity === 0;
    } else if (l.kind === 'skill' || l.kind === 'blank') {
      // 技能宝石 / 无铭宝石不再掉落（skillpt-live），地上只会有测试造出来的：没有角标、没有说明
      u.badge = '';
      u.alt = '';
    } else if (l.kind === 'frag') {
      // 烛芯：没有升降角标，Alt 概要写持有几个（以前落进辅助宝石分支：名牌挂 ▲、Alt 写「新的辅助宝石」）
      u.badge = '';
      u.alt = G.TF('烛芯 · 持有 {n}', { n: (save.frags && save.frags[l.data]) || 0 });
    } else {
      const have = save.supports.indexOf(l.data) >= 0;
      u.badge = have ? '' : '▲';
      u.alt = have ? G.T('已拥有 · 化为火星') : G.T('新的辅助宝石');
    }
    return u;
  }
  // 名牌文字由 world.js 按 loot.label 画；这里只负责决定此刻写什么
  function syncLabels(hover, live, now) {
    const loot = G.state.loot;
    const alt = live && G.input.alt;
    const hide = G.save.opts.hideNormal;
    for (let i = 0; i < loot.length; i++) {
      const l = loot[i];
      const u = lootInfo(l, now);
      let txt;
      if (alt) txt = u.base + ' · ' + u.alt + (u.badge ? ' · ' + u.badge : '');
      else if (hide && u.normal && l !== hover) txt = '·';
      else txt = u.base + (u.badge && u.badge !== '＝' ? ' ' + u.badge : '');
      if (l.label !== txt) l.label = txt;
    }
  }

  // 重复的辅助宝石化成多少火星（和 game.js G.pickup 同一个算法）
  const dupSpark = () => G.sparkAmt(G.SPARK.gemDup, G.sparkLvl());
  // 一个技能的说明卡（名字、标签、说明、基础数值；按角色此刻的技能等级算），kind 写在名字下面，state 接在最后（「还没学的技能」的悬停用）
  function skillInfoTip(id, kind, state) {
    const sk = G.SKILLS[id];
    const lv = G.gemFloor(); // 学会了就是这个等级（技能随角色等级成长，gem-nolvl）
    const k = (sk.kind === 'summon' || sk.deploy ? G.minionDmgK(lv) : 1 + 0.2 * (lv - 1)) * (sk.chaosEarly && G.chaosEarlyK ? G.chaosEarlyK(lv) : 1);
    const dmgs = sk.dmg || {};
    let dmg = Object.keys(dmgs).map((t) => '<b style="color:' + G.TYPE_COLOR[t] + '">' + Math.round(dmgs[t][0] * k) + '–' + Math.round(dmgs[t][1] * k) + ' ' + G.TYPE_NAME[t] + '</b>').join(' + ') || G.T('无');
    if (sk.wm && sk.kind !== 'summon') {
      // 攻击技能：伤害取自武器，写倍率和按当前武器算出的数
      const wb = (G.skillBase && G.skillBase(id, lv).phys) || null;
      // 有冷却的攻击技能（闪袭）把武器攻速折进每一击（G.cdAps）：倍率后面也写上，和括号里的数对得上
      const cdA = !!(G.cdAps && G.cdAps(sk));
      const aps = cdA ? G.weaponStats(G.liveWeapon()).aps : 1;
      dmg = G.TF('武器伤害 × {p}%', { p: Math.round(sk.wm * (1 + (G.ATTACK_GEM_LVL || 0.03) * (lv - 1)) * 100) }) +
        (cdA ? G.TF(' × 攻速 {aps}', { aps: aps.toFixed(2) }) : '') +
        (wb ? G.TF('（当前武器 {dmg}）', { dmg: '<b style="color:' + G.TYPE_COLOR.phys + '">' + Math.round(wb[0]) + '–' + Math.round(wb[1]) + ' ' + G.TYPE_NAME.phys + '</b>' }) : '');
    }
    if (sk.kind === 'summon' || (sk.deploy && sk.mech !== 'pylon')) {
      // 召唤宝石：写召唤物自己的基础数值（还没算召唤物属性和辅助）
      dmg = G.TF('<span class="c-ally">召唤物</span>每击 {dmg}', { dmg }) + (sk.life ? G.TF('<br>召唤物生命 {n}', { n: Math.round(sk.life * G.minionLifeK(lv)) }) : '') + (sk.cap ? (sk.cap > 1 ? G.TF(' · 基础上限 {n} 具', { n: sk.cap }) : G.T(' · 只有 1 尊')) : '');
    }
    return (
      '<div class="tcard" style="--c:' + sk.color + '">' + tcHead('<span class="ibox sk" style="--c:' + sk.color + '">' + IC.skill(id) + '</span>', sk.name, kind) +
      '<div class="tc-tags">' + cardTags(sk).map((t) => '<span>' + G.TAG_NAME[t] + '</span>').join('') + '</div>' +
      '<div class="tc-desc">' + sk.desc + clsNote(sk) + '</div>' + altBox(sk.alt) +
      '<div class="tc-foot">' + (sk.buff ? G.TF('额外混沌 {p}%（每一击）', { p: fmt1(Math.min(sk.flame.cap, sk.flame.k0 + sk.flame.k1 * (lv - 1))) }) : (sk.kind === 'summon' ? '' : sk.kind === 'aura' ? G.T('每跳基础伤害 ') : sk.useMult > 1 && !sk.weaponOnly ? G.T('每跳基础伤害 ') : G.T('基础伤害 ')) + dmg) + '<br>' +
      (sk.buff
        ? G.TF('魔力保留 {p}%', { p: sk.reserve })
        : sk.kind === 'aura'
        ? G.TF('魔力保留 {p}%', { p: sk.reserve }) + ' · ' + (sk.mech === 'guard' ? G.TF('旋风绕身 · 每 {t} 秒一跳', { t: sk.tick }) : G.TF('每 {t} 秒一跳 · 半径 {r}', { t: sk.time, r: sk.radius }))
        : G.TF('魔力 {n}', { n: sk.mana ? Math.round(sk.mana * (1 + 0.05 * (lv - 1))) : G.T('无') }) + G.TF(' · 施放 {t} 秒', { t: sk.time }) + (sk.cd ? G.TF(' · 冷却 {t} 秒', { t: sk.cd }) : '')) +
      G.T('<br>技能随角色等级成长</div>') +
      state + '</div>'
    );
  }
  function groundTipHtml(l) {
    const save = G.save;
    const P = G.player;
    const far = Math.hypot(l.x - P.x, l.z - P.z) > 7;
    if (l.kind === 'item') {
      const hint = far ? G.T('太远了，走近一些再拾取') : save.bag.length >= G.BAG_SIZE ? G.T('背包已满') : G.T('点击名牌拾取 · 或靠近后按 F');
      return itemTip(l.data, false, hint);
    }
    const foot = '<div class="tc-hint">' + (far ? G.T('太远了，走近一些') : G.T('走过去自动拾取 · 或点击名牌')) + '</div>';
    if (l.kind === 'frag') {
      // 烛芯：和图鉴 / 余烛殿里同一张说明卡，最后接上拾取提示（frag-tip：以前落到下面的辅助宝石分支里抛错）
      const ft = fragTip(l.data);
      if (ft) return ft.slice(0, -'</div>'.length) + foot + '</div>';
    }
    const sp = l.kind === 'support' ? G.SUPPORTS[l.data] : null;
    if (!sp) {
      // 技能宝石 / 无铭宝石不再掉落（skillpt-live），地上只会有测试造出来的；不认识的种类、查不到的辅助宝石也一样：只写名字，不抛错
      return '<div class="tcard"><div class="tc-name">' + esc(l.label || '') + '</div>' + foot + '</div>';
    }
    const have = save.supports.indexOf(l.data) >= 0;
    const fits = Object.keys(save.skills).filter((id) => G.supportFits(id, l.data)).map((id) => G.SKILLS[id].name);
    return (
      '<div class="tcard" style="--c:' + IC.supColor(l.data) + '">' + tcHead(ibox(IC.sup(l.data), 'gemb'), sp.name, G.T('辅助宝石')) +
      '<div class="tc-desc">' + sp.desc + '</div>' + altBox(sp.alt) +
      '<div class="tc-foot">' + G.TF('魔力消耗 ×{k}', { k: sp.cost }) + G.TF(' · 适用：{scope}', { scope: scopeText(sp) }) +
      G.TF('<br>你的技能里可镶嵌：{list}', { list: fits.length ? G.list(fits) : G.T('暂无') }) + '</div>' +
      (have
        ? '<div class="tc-state dup">' + G.TF('已经拥有 · 拾取后化为 {n} 火星', { n: dupSpark() }) + '</div>'
        : G.T('<div class="tc-state new">新的辅助宝石</div>')) +
      foot + '</div>'
    );
  }

  function groundTip(l) {
    if (!l) {
      if (ui.groundLoot) hideTip();
      return;
    }
    const sig = l.kind + '|' + (l.kind === 'item' ? l.data.uid + '|' + ((G.save.equip[l.data.slot] || {}).uid || '') : '') +
      '|' + (Math.hypot(l.x - G.player.x, l.z - G.player.z) > 7 ? 1 : 0) + '|' + G.save.bag.length;
    const tip = el.tip;
    if (l !== ui.groundLoot || sig !== ui.groundSig) {
      ui.tipEl = null;
      ui.groundLoot = l;
      ui.groundSig = sig;
      tip.innerHTML = groundTipHtml(l);
      tip.classList.add('on');
      wui.tipX = -1;
      coach.sawGround = true;
    }
    if (wui.tipX !== ui.mouseX || wui.tipY !== ui.mouseY) {
      wui.tipX = ui.mouseX;
      wui.tipY = ui.mouseY;
      // 提示框放在鼠标背向角色的一侧，尽量不盖住自己
      placeTip({ left: ui.mouseX - 14, right: ui.mouseX + 14, top: ui.mouseY - 40, bottom: ui.mouseY + 18 }, ui.mouseX < wui.arcX);
    }
  }

  // 准星指着的敌人的名牌；返回这一帧有没有显示。首领不出（名字、血量、异常状态都在首领血条上）。
  // 打起来的时候（按着攻击键、正在出招、刚命中过）头顶要留给伤害数字、血条和处决提示：
  // 小怪的名牌缩成血条上方的一行（名字、等级、异常状态图标）；精英干脆不出——它的名字和血条本来就画在头顶。
  // 停手细看时才是带血量的完整名牌。
  function plateFor(e, now) {
    const p = wui.plate;
    if (slotDown(0) || slotDown(1) || slotDown(2) || slotDown(3) || slotDown(W_SLOT) || G.player.cast || G.player.exec) wui.busyAt = now;
    const mini = now - wui.busyAt < 900;
    if (!e || e.isBoss || e === G.barMini || (e.elite && (mini || e.brokenT > 0))) {
      if (wui.plateOn) {
        wui.plateOn = false;
        wui.plateSig = '';
        p.classList.remove('on');
      }
      return false;
    }
    const sig = (mini ? 'm|' : 'f|') + e.name + '|' + e.level + '|' + (mini ? '' : Math.ceil(e.hp) + '|' + resSig(e)) + '|' + ailSig(e) + '|' + (e.awake ? 1 : 0);
    if (sig !== wui.plateSig) {
      wui.plateSig = sig;
      p.className = 'on' + (e.elite ? ' elite' : '') + (mini ? ' mini' : '');
      const top = '<b>' + esc(e.name) + '</b><span>Lv ' + e.level + '</span>' + (e.elite ? G.T('<em>精英</em>') : '');
      p.innerHTML = mini
        ? '<div class="np-top">' + top + ailHtml(e, false) + '</div>'
        : '<div class="np-top">' + top + '</div>' +
          '<div class="np-hp"><i style="width:' + Math.round(G.clamp(e.hp / e.maxHp, 0, 1) * 100) + '%"></i><span>' + fmtInt(Math.max(0, Math.ceil(e.hp))) + ' / ' + fmtInt(e.maxHp) + '</span></div>' +
          (resSig(e) ? '<div class="np-res">' + resChips(e, true) + '</div>' : '') + // 元素抗性：只在停手细看的完整名牌上
          (ailSig(e) ? '<div class="np-ail">' + ailHtml(e, true) + '</div>' : e.awake ? '' : G.T('<div class="np-note">尚未察觉你</div>'));
      // 尺寸只在内容变了的时候量一次（下面用它把名牌夹在屏幕里）
      wui.plateW = p.offsetWidth;
      wui.plateH = p.offsetHeight;
    }
    wui.plateOn = true;
    const h = (e.height || 1.8) * (e.elite ? 1.3 : 1);
    const q = wproj(e.x, h + 0.35, e.z);
    // 镜头近了以后，画面上方的高个子敌人头顶会顶出屏幕：名牌夹在屏幕里（左右各留 6 像素，上边留 6 像素）
    const hw = (wui.plateW || 0) / 2, vw = G.viewW();
    const x = Math.min(Math.max(q.x, hw + 6), Math.max(hw + 6, vw - hw - 6));
    const y = Math.max(q.y - (e.elite ? 24 : mini ? 16 : 10), (wui.plateH || 0) + 6);
    p.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) translate(-50%,-100%)';
    return true;
  }

  const ARROW_TXT = { boss: G.T('首', 'arrow'), elite: G.T('精', 'arrow'), portal: G.T('门', 'arrow') };
  function updateArrows(live) {
    const st = G.state;
    const P = G.player;
    const W = G.world;
    const c = wui.cands;
    let n = 0;
    const add = (kind, x, z) => {
      const o = c[n] || (c[n] = { kind: '', x: 0, z: 0, d: 0 });
      o.kind = kind;
      o.x = x;
      o.z = z;
      o.d = Math.hypot(x - P.x, z - P.z);
      n++;
    };
    if (live && !P.dead) {
      if (st.boss && st.boss.awake && !st.boss.dead) add('boss', st.boss.x, st.boss.z);
      if (st.portal) add('portal', st.portal.x, st.portal.z);
      const es = st.enemies;
      for (let i = 0; i < es.length && n < 12; i++) {
        const e = es[i];
        if (e.elite && e.awake && !e.dead && !e.isBoss) add('elite', e.x, e.z);
      }
    }
    const vw = G.viewW();
    const vh = G.viewH();
    const L = 46, R = vw - 46, T = 120, B = vh - 218;
    let used = 0;
    let org = null;
    for (let i = 0; i < n && used < wui.arrows.length; i++) {
      const o = c[i];
      const p = wproj(o.x, 1, o.z);
      if (p.ok && p.x > 20 && p.x < vw - 20 && p.y > 20 && p.y < vh - 150) continue; // 在画面里，不需要箭头
      if (!org) org = wproj(P.x, 1, P.z);
      // 镜头不转：屏幕右 = 世界 +x，屏幕下 = 世界 +z（纵向按俯角压扁一些）
      const dx = o.x - P.x;
      const dy = (o.z - P.z) * 0.62;
      const cx = G.clamp(org.x, L + 1, R - 1);
      const cy = G.clamp(org.y, T + 1, B - 1);
      let k = 1e9;
      if (dx > 0) k = Math.min(k, (R - cx) / dx);
      else if (dx < 0) k = Math.min(k, (L - cx) / dx);
      if (dy > 0) k = Math.min(k, (B - cy) / dy);
      else if (dy < 0) k = Math.min(k, (T - cy) / dy);
      if (k === 1e9) continue;
      const x = Math.round(cx + dx * k);
      let y = Math.round(cy + dy * k);
      if (y < 240 && (x < 340 || x > vw - 210)) y = 240; // 让开左上的区域信息 / 提示卡和右上的小地图
      const a = Math.round(Math.atan2(dy, dx) * 50) / 50;
      const ar = wui.arrows[used++];
      if (!ar.on || ar.kind !== o.kind) {
        ar.on = true;
        ar.kind = o.kind;
        ar.el.className = 'arrow on ' + o.kind;
        ar.txt.textContent = ARROW_TXT[o.kind];
      }
      if (ar.x !== x || ar.y !== y) {
        ar.x = x;
        ar.y = y;
        ar.el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      }
      if (ar.a !== a) {
        ar.a = a;
        ar.tip.style.transform = 'rotate(' + a + 'rad) translate(21px, 0)';
      }
    }
    for (let i = used; i < wui.arrows.length; i++) {
      const ar = wui.arrows[i];
      if (ar.on) {
        ar.on = false;
        ar.el.className = 'arrow';
      }
    }
  }

  // ---------- 顶上首领条的下沿（mini-presence）----------
  // 首领条 / 小首领条亮着时，它占的那一块的左右和下沿（连同挂在条下面的抗性 / 异常小签、破绽处决签）+ 6 px。
  // 头上的浮签（处决签、互动签、画布上的拾烬客名牌）横向落在这一块里时不高过 y：矮横屏上条离战斗很近，处决签正好在打它的时候出。
  // 只在条的 class / 小签 / 画面尺寸变了时量一次（offset* 不带进场位移）；没有条时 null。world.js 画名牌也用（G.topBarFloor）
  const TB_GAP = 6;
  function topBarFloor() {
    const hb = hud.boss;
    if (!hb || !hb.on || !hb.box) return null;
    const bx = hb.box, sig = bx.className + '|' + hb.resSig + '|' + hb.ailSig + '|' + innerWidth + 'x' + innerHeight;
    if (sig !== hb.flSig) {
      hb.flSig = sig;
      const fr = mlFrame(bx), hudEl = document.getElementById('hud');
      const t0 = bx.offsetParent === hudEl ? bx.offsetTop : fr.top;
      let b = t0 + bx.offsetHeight;
      const brk = bx.classList.contains('broken') ? document.getElementById('boss-break') : null;
      for (const c of [hb.res, hb.ail, brk]) if (c && c.offsetParent === bx && c.offsetHeight > 0 && c.childElementCount + (c.textContent ? 1 : 0) > 0) b = Math.max(b, t0 + c.offsetTop + c.offsetHeight);
      hb.fl = { l: Math.round(fr.left), r: Math.round(fr.right), y: Math.round(b + TB_GAP) };
    }
    return hb.fl;
  }
  G.topBarFloor = topBarFloor;

  // ---------- 互动提示（trader-v2）----------
  // 走近能互动的东西时，它头上浮一张小签：桌面「[F] 交易」，触屏把键帽换成互动键的手形图标（写法同 #execp）。
  // 只在 F 真按下去会做这件事时显示：G.fTarget() 指着的就是它（触屏互动键的显隐也按 G.fTarget，两边不会说法不一）。
  // 走进 range − hyst 才出现，走出 range 才收起：站在边上不闪。range 就是 F 的距离，所以亮着时按 F 一定有用。
  // addPrompt({ id, key, label, range, hyst, target(ft) → 这次 F 指着的、归这张签管的东西或 null, at(c) → 头顶的世界坐标 { x, y, z } })
  //   可选 tag(c) → 它头上已经画着的名牌的屏幕位置 [x, y]（文字中线）和 tagHalf（名牌半宽）：小签叠在名牌上面，不压字；onShow(c)：亮起的那一帧调一次
  // label 可以是字符串或 (c) => 字符串。每帧只写 transform / class，不量布局
  const prompts = [];
  function addPrompt(o) {
    const p = Object.assign({ key: 'F', range: 3.5, hyst: 0.4 }, o, { el: null, txt: null, cur: null, on: false, side: false, x: -1, y: -1, lbl: '' });
    prompts.push(p);
    return p;
  }
  function promptEl(p) {
    const root = $('wui');
    if (!root) return null;
    const el = document.createElement('div');
    el.className = 'ipr';
    el.dataset.ip = p.id;
    el.innerHTML = '<div class="ep"><kbd></kbd><i class="ico ico-ui-hand ui-in t-fk"></i><span></span></div><i></i>';
    el.querySelector('kbd').textContent = p.key;
    p.txt = el.querySelector('span');
    root.appendChild(el);
    return (p.el = el);
  }
  // 顶上固定 HUD 的下沿：触屏是顶栏（#t-top），桌面顶上中间是空的。只在画面尺寸 / 触屏开关 / 旋转变了时量一次，每帧不读布局
  const PR_H = 26;
  const prTop = { sig: '', y: 8 };
  function promptTop() {
    const touch = document.documentElement.classList.contains('touch-ui');
    const sig = G.viewW() + 'x' + G.viewH() + (touch ? 't' : '') + (G.rot ? 'r' : '');
    if (sig !== prTop.sig) {
      prTop.sig = sig;
      const t = touch && $('t-top');
      prTop.y = t && t.getClientRects().length ? Math.round(mlFrame(t).bottom) + 4 : 8;
    }
    return prTop.y;
  }
  function updatePrompts(can) {
    if (!prompts.length) return;
    const P = G.player, W = G.world;
    const ft = can && G.fTarget ? G.fTarget() : null;
    for (const p of prompts) {
      let c = ft ? p.target(ft) : null;
      let at = null;
      if (c) {
        at = p.at(c);
        const d = Math.hypot(at.x - P.x, at.z - P.z);
        if (d > (p.on && c === p.cur ? p.range : p.range - p.hyst)) c = null;
      }
      const on = !!c;
      if (on && !p.el && !promptEl(p)) continue;
      if (on !== p.on) {
        p.on = on;
        if (p.el) p.el.classList.toggle('on', on);
        if (on && p.onShow) p.onShow(c);
      }
      p.cur = c;
      if (!on) continue;
      const lbl = typeof p.label === 'function' ? p.label(c) : p.label;
      if (lbl !== p.lbl) p.txt.textContent = p.lbl = lbl;
      // 有名牌（world 画在画布上的，例如「拾烬客」）：叠在名牌正上方；名牌被压在画面上沿、上面放不下时，挪到名牌右边并排
      // 顶上让开固定 HUD（触屏的顶栏）：小签的上沿不高过 top；小签底边在 qy − 12，高约 PR_H
      const tag = p.tag ? p.tag(c) : null, fl = topBarFloor();
      let top = promptTop();
      let qx, qy, side = false;
      if (fl) {
        const x0 = tag ? tag[0] : wproj(at.x, at.y, at.z).x;
        if (x0 > fl.l - 60 && x0 < fl.r + 60) top = Math.max(top, fl.y); // 在顶上的条下面：上沿不高过条的下沿
      }
      if (tag) {
        qx = tag[0];
        qy = tag[1] - 11;
        if (qy - 12 - PR_H < top) (side = true), (qx = tag[0] + Math.max(p.tagHalf || 24, (p.tagHalfOf && p.tagHalfOf(c)) || 0) + 6), (qy = Math.max(tag[1], top + PR_H / 2)); // tagHalfOf：名牌实际的半宽（world.js 量的）
      } else {
        const q = wproj(at.x, at.y, at.z);
        qx = q.x;
        qy = Math.max(q.y, top + 12 + PR_H);
      }
      qx = Math.round(G.clamp(qx, side ? 8 : 60, G.viewW() - 60));
      // 压到中间那一列的卡片（事件条、首领条、提示卡…）：挪到卡片下面（卡片按从上到下排好，一张张让）
      const hw = (34 + lbl.length * 16) / 2, xl = side ? qx : qx - hw, xr = side ? qx + 2 * hw : qx + hw;
      for (const k of fl ? [{ l: fl.l, t: 0, r: fl.r, b: fl.y - 4 }].concat(ml.cards) : ml.cards) {
        const yt = side ? qy - PR_H / 2 : qy - 12 - PR_H, yb = yt + PR_H;
        if (xr > k.l - 4 && xl < k.r + 4 && yb > k.t - 4 && yt < k.b + 4) qy += k.b + 4 - yt;
      }
      qy = Math.round(Math.min(qy, G.viewH() - 40));
      if (side !== p.side) {
        p.side = side;
        p.el.classList.toggle('side', side);
      }
      if (qx !== p.x || qy !== p.y) {
        p.x = qx;
        p.y = qy;
        p.el.style.transform = 'translate(' + qx + 'px,' + qy + 'px)';
      }
    }
  }
  // 测试 / 样张用：每张签现在的状态
  const promptState = () => prompts.map((p) => ({ id: p.id, on: p.on, key: p.key, label: p.lbl, x: p.x, y: p.y, side: p.side, kind: p.cur && p.cur.kind }));
  // 能用 F 互动的三种异兆（G.encNearest 管的那几种）：拾烬客、缚匣、落烬的烬核。说的是按下去会发生什么
  const ENC_PROMPT = { trader: G.T('交易'), box: G.T('崩开锁链'), ember: G.T('开始落烬') };
  for (const k in ENC_PROMPT) {
    addPrompt({
      id: k,
      label: ENC_PROMPT[k],
      target: (ft) => (ft.kind === 'enc' && ft.ref.kind === k ? ft.ref : null),
      at: (enc) => ({ x: enc.site.x, y: (enc.prop && enc.prop.headY) || 2, z: enc.site.z }),
      tag: (enc) => (enc.prop && enc.prop.tagAt ? (G.uiK || 1) === 1 ? enc.prop.tagAt : enc.prop.tagAt.map((v) => v / G.uiK) : null), // 拾烬客头上有名牌（world.js H.tagAt，世界坐标 → 画面坐标）；缚匣、烬核没有
      tagHalf: 22,
      // 事件条上还写着同一种的用法（「走近按 F 交易」，醒来时提示 3.2 秒）：小签已经说了，那句提前收起，不和小签抢中间那一块
      onShow: (enc) => {
        const N = encHud.note;
        if (N && N.st === 'hint' && N.kind === enc.kind) N.until = performance.now();
      },
    });
  }

  // 路上的铁匠（异兆 smith，forge-wander）：F 先说话，说过以后 F 打开铁匠页（这次进区还有免费改的话照样免费）
  addPrompt({
    id: 'encsmith',
    label: (enc) => (enc.st === 'done' ? G.T('改装备') : G.T('说话')),
    target: (ft) => (ft.kind === 'enc' && ft.ref.kind === 'smith' ? ft.ref : null),
    at: (enc) => ({ x: enc.site.x, y: (enc.npc && enc.npc.headY) || 2.3, z: enc.site.z }),
    tag: (enc) => (enc.npc && enc.npc.tagAt ? (G.uiK || 1) === 1 ? enc.npc.tagAt : enc.npc.tagAt.map((v) => v / G.uiK) : null),
    tagHalf: 16,
    tagHalfOf: (enc) => enc.npc && enc.npc.tagHalf && enc.npc.tagHalf / (G.uiK || 1),
    onShow: (enc) => {
      const N = encHud.note;
      if (N && N.st === 'hint' && N.kind === enc.kind) N.until = performance.now();
    },
  });

  // 传送门（portal-interact）：走近不再自己传送，F 才走进去。首领的门打开地图，出口的门（portal.to）进下一片，写出那一片的名字。
  // range = G.PORTAL_R（F 够得着的距离），走进 2.0 m 亮起
  addPrompt({
    id: 'portal',
    range: G.PORTAL_R || 2.4,
    hyst: 0.4,
    label: (pt) => {
      const to = pt.to, A = to && G.ZONES[to.zone] ? G.areasOf(G.ZONES[to.zone])[to.area] : null;
      return to ? (A && A.name ? G.TF('前往{name}', { name: A.name }) : G.T('前往下一片')) : G.T('打开地图');
    },
    target: (ft) => (ft.kind === 'portal' ? ft.ref : null),
    at: (pt) => ({ x: pt.x, y: 2.4, z: pt.z }),
  });

  // 宝箱：F 打开（3.5 m 内、没开过，和 F 的距离一样）。只在 F 真会打开这一个时亮（G.fTarget 指着它：近处的掉落、更近的传送门先占 F 时不亮）
  addPrompt({
    id: 'chest',
    label: G.T('打开', 'chest'),
    target: (ft) => (ft.kind === 'chest' ? ft.ref : null),
    at: (c) => ({ x: c.x, y: 1.3, z: c.z }),
  });

  // 安静的游魂（story-pack）：F 是听它说话
  addPrompt({
    id: 'soul',
    label: G.T('倾听'),
    target: (ft) => (ft.kind === 'soul' ? ft.ref : null),
    at: (s) => ({ x: s.x, y: (s.prop && s.prop.headY) || 2.3, z: s.z }),
    tag: (s) => (s.prop && s.prop.tagAt) || null,
    tagHalf: 16,
  });

  // 铁匠（forge-live）：第一次见面 F 是「说话」，说过话以后 F 打开铁匠页
  addPrompt({
    id: 'smith',
    label: (n) => (n.st === 'done' ? G.T('改装备') : G.T('说话')),
    target: (ft) => (ft.kind === 'smith' ? ft.ref : null),
    at: (n) => ({ x: n.x, y: (n.H && n.H.headY) || 2.3, z: n.z }),
    tag: (n) => (n.H && n.H.tagAt ? (G.uiK || 1) === 1 ? n.H.tagAt : n.H.tagAt.map((v) => v / G.uiK) : null),
    tagHalf: 16,
    tagHalfOf: (n) => n.H && n.H.tagHalf && n.H.tagHalf / (G.uiK || 1), // 英文「Blacksmith」比 2×16 宽：并排时按实际宽度让开
  });

  function updateWorldUi(now) {
    const P = G.player;
    const W = G.world;
    const live = !ui.isOpen && !ui.intro;

    // 准星 + 鼠标指着什么
    let loot = null;
    let enemy = null;
    let ally = null;
    // 面板 / 开场卡片刚关掉：鼠标不动就没有 mousemove，overCanvas 还停在「鼠标在面板上」，准星和系统指针会一起消失。
    // 这里按鼠标现在的位置重新判断一次（只在关掉的那一帧读一次布局）
    if (live && !rx.live && ui.mouseX >= 0) {
      const sp = G.toScreen(ui.mouseX, ui.mouseY);
      ui.overCanvas = retOnCanvas(document.elementFromPoint(sp.x, sp.y));
    }
    rx.live = live;
    const aim = live && ui.overCanvas && ui.mouseX >= 0;
    if (aim && !P.dead) {
      loot = W.lootLabelAt(ui.mouseX * (G.uiK || 1), ui.mouseY * (G.uiK || 1)); // 名牌画在叠加层上（世界坐标）
      if (!loot) enemy = enemyAt(ui.mouseX, ui.mouseY);
      if (!loot && !enemy) ally = minionAt(ui.mouseX, ui.mouseY); // 敌人优先：准星压在混战里时总是先看敌人
    }
    minionPlate(ally);
    const rs = !aim ? 'off' : loot ? 'loot' : enemy ? 'enemy' : ally ? 'ally' : 'aim';
    if (rs !== wui.retState) {
      if (wui.retState === 'off') rx.want = true; // 从隐藏变回显示：提示一下在哪
      wui.retState = rs;
      wui.ret.className = rs;
    }
    // 换区域 / 复活后画面整个变了，也提示一下；隐藏着的时候先记下，显示出来再提示
    if (G.state.zone !== rx.zone) {
      if (rx.zone) rx.want = true;
      rx.zone = G.state.zone;
    }
    if (P.dead !== rx.dead) {
      if (!P.dead) rx.want = true;
      rx.dead = P.dead;
    }
    if (rx.want && rs !== 'off') {
      rx.want = false;
      retPing(now);
    }
    ui.hoverEnemy = enemy;
    syncLabels(loot, live, now);
    if (live) groundTip(G.status.over(ui.tipEl) ? null : loot); // 鼠标停在状态栏的格子上：后面正好有掉落也不换掉它的说明
    // 刚命中过也算「正在打」
    if (G.state.stats.hits !== wui.hits) {
      if (wui.hits >= 0 && G.state.stats.hits > wui.hits) wui.busyAt = now;
      wui.hits = G.state.stats.hits;
    }
    G.state.hover = plateFor(enemy, now) ? enemy : null; // 名牌亮着时 world 不重复画精英的名字

    // 脚下的生命 / 魔力弧
    const arcOn = live && !P.dead;
    if (arcOn !== wui.arcOn) {
      wui.arcOn = arcOn;
      wui.arc.classList.toggle('on', arcOn);
    }
    if (arcOn) {
      const f = wproj(P.x, 0, P.z);
      const ax = Math.round(f.x);
      const ay = Math.round(f.y);
      if (ax !== wui.arcX || ay !== wui.arcY) {
        wui.arcX = ax;
        wui.arcY = ay;
        wui.arc.style.transform = 'translate(' + ax + 'px,' + ay + 'px)';
      }
      const lq = P.maxLife > 0 ? Math.round(G.clamp(P.life / P.maxLife, 0, 1) * 100) : 0;
      if (lq !== wui.lifeQ) {
        wui.lifeQ = lq;
        wui.lifeEl.style.strokeDasharray = lq + ' 100';
      }
      const mq = P.maxMana > 0 ? Math.round(G.clamp(P.mana / P.maxMana, 0, 1) * 100) : 0;
      if (mq !== wui.manaQ) {
        wui.manaQ = mq;
        wui.manaEl.style.strokeDasharray = mq + ' 100';
      }
      const low = lq < LOW_LIFE * 100;
      if (low !== wui.lifeLow) {
        wui.lifeLow = low;
        wui.arc.classList.toggle('low', low);
      }
    }

    updateArrows(live);

    // 处决提示：浮在露出破绽的敌人头上（多个时取最近的）；够不着时变暗并改口
    let ex = null;
    if (live && !P.dead && !P.exec) {
      const es = G.state.enemies;
      let bd = 1e9;
      for (let i = 0; i < es.length; i++) {
        const e = es[i];
        if (e.dead || !(e.brokenT > 0) || e.executed) continue;
        const d = Math.hypot(e.x - P.x, e.z - P.z);
        if (d < bd) {
          bd = d;
          ex = e;
        }
      }
    }
    if (!!ex !== wui.execOn) {
      wui.execOn = !!ex;
      wui.exec.classList.toggle('on', !!ex);
      wui.execFar = null;
    }
    if (ex) {
      const far = !G.execReach(ex);
      if (far !== wui.execFar) {
        wui.execFar = far;
        wui.exec.classList.toggle('far', far);
        wui.execTxt.textContent = far ? G.T('靠近处决') : G.T('处决');
      }
      const h = Math.min(3.6, (ex.height || 2) * (ex.elite ? 1.3 : 1));
      const q = wproj(ex.x, h + 0.5, ex.z);
      const vw = G.viewW();
      // 留在画面里，并且让开右上角的小地图（和方向箭头同一套避让）
      const qx = Math.round(G.clamp(q.x, 80, vw - 80));
      let qy = Math.round(G.clamp(q.y - (ex.isBoss ? 4 : 30), 96, G.viewH() - 230));
      if (qx > vw - 290 && qy < 244) qy = 244;
      // 顶上的首领条 / 小首领条：签（qy 往上 12 px 起、高 EH）横向落在条下面时，往下推到条的下沿以下（mini-presence）
      const fl = topBarFloor();
      if (fl) {
        const ep = wui.execEp || (wui.execEp = wui.exec.querySelector('.ep'));
        const hw = (ep && ep.offsetWidth ? ep.offsetWidth : 120) / 2, eh = ep && ep.offsetHeight ? ep.offsetHeight : 28;
        if (qx + hw > fl.l && qx - hw < fl.r && qy - 12 - eh < fl.y) qy = Math.min(fl.y + 12 + eh, G.viewH() - 40);
      }
      if (qx !== wui.execX || qy !== wui.execY) {
        wui.execX = qx;
        wui.execY = qy;
        wui.exec.style.transform = 'translate(' + qx + 'px,' + qy + 'px)';
      }
    }

    updatePrompts(live && !P.dead && !P.exec && !menu.pause && !menu.title && !story.on);

    // 拾取记录：到点淡出
    const fl = wui.feedList;
    for (let i = fl.length - 1; i >= 0; i--) {
      const f = fl[i];
      if (!f.die) f.die = now + f.life; // 第一次画出来：从这一帧开始算
      if (now > f.die) {
        f.el.remove();
        fl.splice(i, 1);
      } else if (!f.out && now > f.die - FEED_FADE_MS) {
        f.out = true;
        f.el.classList.add('out');
      }
    }
  }

  // ---------- 提示的摆放（msg-layout） ----------
  // 一条规则：固定 HUD 先占位，短暂的提示按顺序一个接一个往下排（上一个的下沿 + 6），不压固定 HUD、不压彼此、不压玩家身体。
  // 触屏：
  //   中间一格（顶栏下面）：首领条（固定）→ 事件条 → 旁白卡 / 提示卡。卡片右边让开连击计数；排在这里会压到玩家身体或按钮、
  //     或让开连击计数后会挤到区域名那一列的，挪进道里。
  //   道（没有按钮的那一边：右手在左边、区域名下面；左手在右边、小地图 / 追踪条下面）：挪过来的旁白卡 / 提示卡 → 大字提示（和它下面的一串）→ toast → 拾取记录。
  //     顶 = 量出来的下沿 + 6（渊印那一排小签、副标题折行都算），每一项宽到旁边中间一格 / 连击计数的边 − 8，最多 300 px；底 = 这一边最高的按钮。
  //     放不下时先少放拾取记录的行（feedFit，按要紧程度挤），大字提示、toast 不让。卡片（不压摇杆区、按钮簇外框）依次试：中间一格 → 道 → 另一边那一列 →
  //     没在打时照旧留在中间一格（碰到玩家也行，和原来一样）→ 打着时先等着（旁白卡停住计时，提示卡先藏起来、计时也停住）。
  //   详见 docs/ui.md「提示的摆放」
  // 桌面：中间一列 首领条 → 事件条 → toast；大字提示排在玩家脚下（不再盖在角色身上），旁白卡让到它下面；提示卡排在区域名 / 按键提示下面。
  // 只在有东西出现 / 收起 / 换字、改尺寸、转方向时重排（MutationObserver + resize），每帧不量布局；
  // 进场动画（位移 6–14 px）走完后再补量一次
  const ML_GAP = 6;
  const ml = { mo: null, t2: 0, raf: 0, paint: false, styled: new Set(), info: null, lane: null, narrWait: false, cards: [] };
  const mlFrame = (e) => (G.rectToFrame ? G.rectToFrame(e.getBoundingClientRect()) : e.getBoundingClientRect());
  const mlShown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  function mlSet(e, k, v) {
    if (!e) return;
    if (e.style[k] !== v) e.style[k] = v;
    if (v) ml.styled.add(e);
  }
  function mlLane(e, on) {
    if (!e) return;
    if (on) {
      if (e.dataset.lane !== '1') e.dataset.lane = '1';
    } else if (e.dataset.lane) delete e.dataset.lane;
  }
  // 玩家身体（腰到肩，0.4–1.6 m）投影到画面上的框，四周放宽 4 px
  function mlTorso() {
    const P = G.player;
    if (!P || !G.world || !G.world.project) return null;
    const a = wproj(P.x, 0.4, P.z), b = wproj(P.x, 1.6, P.z);
    if (!a.ok || !b.ok) return null;
    const hw = (Math.abs(a.y - b.y) / 1.2) * 2 * 0.25; // 2 m 高的 1/4
    const cx = (a.x + b.x) / 2;
    return { l: cx - hw - 4, r: cx + hw + 4, t: Math.min(a.y, b.y) - 4, b: Math.max(a.y, b.y) + 4 };
  }
  const mlHit = (A, B) => !!A && !!B && Math.min(A.r, B.r) - Math.max(A.l, B.l) > 0.5 && Math.min(A.b, B.b) - Math.max(A.t, B.t) > 0.5;
  function mlClear() {
    for (const e of ml.styled) {
      e.style.top = '';
      e.style.translate = '';
      e.style.bottom = '';
      e.style.removeProperty('--lane-w');
    }
    ml.styled.clear();
    mlLane(el.coach, false);
    mlLane(nc.root, false);
  }
  // again：有东西变了（不是补量那一次）时为真，480 ms 后补量一次
  function msgLayout(again) {
    clearTimeout(ml.t2);
    ml.t2 = 0;
    if (!ml.mo) return;
    const coach = el.coach, narr = nc.root, enc = encHud.bar, boss = hud.boss && hud.boss.box, feed = wui.feed;
    const toasts = el.toasts || (el.toasts = $('toasts'));
    const big = el.bigToast, bigS = el.bigToastStack;
    if (menu.title || !feed) {
      ml.cards = [];
      mlClear();
      ml.mo.takeRecords();
      return;
    }
    const touch = touchOn();
    const panel = ui.isOpen;
    const hudEl = document.getElementById('hud');
    // #hud 里的固定框按布局量（offset*，不带进场位移、闪动；#hud 铺满画面，坐标就是画面坐标）
    const box = (e) =>
      e.offsetParent === hudEl ? { l: e.offsetLeft, t: e.offsetTop, r: e.offsetLeft + e.offsetWidth, b: e.offsetTop + e.offsetHeight } : (({ left, top, right, bottom }) => ({ l: left, t: top, r: right, b: bottom }))(mlFrame(e));
    const info = { touch, lane: [], centre: [] };
    // 矮手机（画面高不到 350）：格子矮一截；大字提示亮着的那几秒，状态栏先让出来（道里放不下两样）
    const stRow = document.getElementById('status-row');
    if (stRow) stRow.classList.toggle('squat', touch && G.viewH() < 350);
    if (stRow) stRow.classList.toggle('yield', touch && G.viewH() < 350 && !!((big && big.classList.contains('on')) || (bigS && bigS.classList.contains('on'))));
    if (touch) {
      const vw = G.viewW(), vh = G.viewH();
      const torso = mlTorso();
      const mirror = document.documentElement.classList.contains('t-mirror');
      const btns = [];
      for (const e of document.querySelectorAll('[data-tb], #t-f.on')) if (mlShown(e)) btns.push(box(e));
      const cb = document.getElementById('combo');
      const combo = cb && cb.classList.contains('on') ? box(cb) : null;
      // 卡片（提示卡点得到、旁白卡也是一整块）还不能压摇杆区和整个按钮簇的外框：压上去会抢摇杆 / 按钮的点按
      const stE = document.getElementById('t-stick');
      const stick = stE && mlShown(stE) ? box(stE) : null;
      const clu = btns.length ? btns.reduce((u, k) => ({ l: Math.min(u.l, k.l), t: Math.min(u.t, k.t), r: Math.max(u.r, k.r), b: Math.max(u.b, k.b) })) : null;
      const cardOK = (bx, overOK) => (overOK || !mlHit(bx, torso)) && !mlHit(bx, stick) && !mlHit(bx, clu) && !btns.some((k) => mlHit(bx, k));
      const top = document.getElementById('t-top');
      const zr = box(document.getElementById('zone-box'));
      const bossOn = !!(boss && boss.classList.contains('on'));
      const fight = bossOn || !!combo || !!(enc && enc.classList.contains('on')); // 在打：这几样都看得见（DOM 上看得到，变了会重排）
      const br = bossOn ? box(boss) : null;
      let y = top ? box(top).b + 2 : 56;
      const centre = [];
      if (br) {
        y = Math.max(y, br.b + ML_GAP);
        centre.push(Object.assign({ n: 'boss' }, br));
      }
      // 首领条 / 小首领条亮着时刚收起、正在淡出的提示卡（交上手就收起）：留在原处（在道里的留在道里），没有摆过的挪到条下面，
      // 不回默认位置（触屏的默认位置就是条那一块，淡出的那几帧会压在条上）（mini-presence）
      const coachFade = !!(br && coach && !coach.classList.contains('on'));
      // 卡片先回中间一格量宽度（在道里时宽度跟着道）
      if (!coachFade) mlLane(coach, false);
      mlLane(narr, false);
      // 中间一格：一个接一个往下排；卡片右边让开连击计数，压到玩家身体或按钮、挤到区域名那一列的，挪进道里
      const place = (e, card) => {
        mlSet(e, 'translate', '');
        const h = e.offsetHeight, w = e.offsetWidth;
        const l = vw / 2 - w / 2, r = vw / 2 + w / 2;
        let dx = 0;
        if (combo && y < combo.b && y + h > combo.t && r > combo.l - ML_GAP) dx = combo.l - ML_GAP - r;
        const bx = { l: l + dx, r: r + dx, t: y, b: y + h };
        if (card && (bx.l < zr.r + ML_GAP || !cardOK(bx, card === 'over'))) return false;
        if (card === 'over' && mlHit(bx, torso)) info.over = (info.over || []).concat(e.id);
        mlSet(e, 'top', Math.round(y) + 'px');
        mlSet(e, 'translate', dx ? Math.round(dx) + 'px 0' : '');
        centre.push(Object.assign({ n: e.id }, bx));
        y = bx.b + ML_GAP;
        return true;
      };
      if (enc && enc.classList.contains('on')) place(enc, false);
      else if (!bossOn) mlSet(enc, 'top', ''); // 首领条 / 小首领条亮着时，正在淡出的事件条留在原处（回默认位置会在淡出的那几帧压在条上）
      const narrOn = !!narr && narr.classList.contains('show') && (!narr.classList.contains('held') || ml.narrWait);
      const lane = [];
      if (narrOn) {
        if (!place(narr, true)) lane.push(narr);
      } else mlSet(narr, 'top', '');
      if (coach && coach.classList.contains('on') && !narrOn && !panel) {
        if (!place(coach, true)) lane.push(coach);
      } else if (coachFade) {
        if (!coach.style.top) mlSet(coach, 'top', Math.round(br.b + ML_GAP) + 'px');
      } else mlSet(coach, 'top', '');
      if (coach && coach.dataset.wait && !lane.includes(coach)) delete coach.dataset.wait;
      // 两边的列：左边从区域名下面开始，右边从小地图 / 追踪条下面开始；首领条亮着时都从它下面开始（不然整列都只能到首领条的边那么宽）。
      // 道是没有按钮的那一边（右手：左边；左手 t-mirror：右边）；卡片在道里也放不下时试另一边（data-lane="alt"）
      const fr = mlFrame(feed);
      const q = document.getElementById('quest');
      const mm = G.world.mmTouch;
      const colL = { right: false, x0: mirror ? zr.l : fr.left, top: zr.b + ML_GAP };
      colL.x1 = Math.min(vw - 8, colL.x0 + Math.min(300, vw * 0.42));
      const colR = { right: true, x1: mm ? mm.x + 172 * mm.k : vw - 8, top: mm ? mm.y + 172 * mm.k + ML_GAP : 0 };
      // 列的两边夹在画面里（旋转横屏时小地图那一列可能很靠左：原来 x0 会是负的，卡片按列宽排出画面左边）
      colR.x0 = Math.max(8, colR.x1 - Math.min(300, vw * 0.42));
      if (q && q.classList.contains('on')) {
        const qb = [...q.querySelectorAll('.q-k, .q-goal')].filter((k) => k.getClientRects().length && getComputedStyle(k).display !== 'none').map(mlFrame);
        for (const k of qb) colR.top = Math.max(colR.top, k.bottom + ML_GAP);
      }
      // 连击计数也挡（在右边）：它旁边那一段收窄，不用整列都排到它下面
      const obst = combo ? centre.concat([Object.assign({ n: 'combo' }, combo)]) : centre;
      for (const c of [colL, colR]) {
        if (br) c.top = Math.max(c.top, br.b + ML_GAP);
        c.W0 = Math.max(120, Math.round(c.x1 - c.x0));
        // 每一项的宽：它那一段高度里旁边有中间一格的东西（连击计数），就到那东西的边 − 8 为止
        c.w = (t, b) => {
          let a0 = c.x0, a1 = c.x1;
          for (const o of obst)
            if (o.b > t && o.t < b) {
              if (!c.right) a1 = Math.min(a1, o.l - 8);
              else a0 = Math.max(a0, o.r + 8);
            }
          return Math.max(120, Math.round(a1 - a0));
        };
        // 底：这一列里最高的按钮上沿（F 键也算），没有按钮就到画面底边上 10 px
        c.floor = vh - 10;
        for (const k of btns) if (k.r > c.x0 && k.l < c.x1 && k.b > c.top) c.floor = Math.min(c.floor, k.t - ML_GAP);
        c.y = c.top;
      }
      const ln = mirror ? colR : colL, alt = mirror ? colL : colR;
      let ly = ln.top;
      const W0 = ln.W0;
      const laneW = ln.w;
      const floor = ln.floor;
      const lx0 = ln.x0, lx1 = ln.x1;
      const fit = (e, t, c) => {
        c = c || ln;
        e.style.setProperty('--lane-w', c.W0 + 'px');
        let h = e.offsetHeight;
        const w = c.w(t, t + h);
        if (w < c.W0) {
          e.style.setProperty('--lane-w', w + 'px');
          h = e.offsetHeight;
        }
        ml.styled.add(e);
        return { h, w: Math.min(w, c.W0) };
      };
      const colBox = (c, t, f) => (c.right ? { l: c.x1 - f.w, r: c.x1, t, b: t + f.h } : { l: c.x0, r: c.x0 + f.w, t, b: t + f.h });
      // 先排要紧的（大字提示、toast 不让），挪进来的卡片放得下才进道
      const firm = [];
      if (big && big.classList.contains('on') && !big.classList.contains('out')) firm.push(big);
      else mlSet(big, 'top', '');
      if (bigS && bigS.classList.contains('on')) firm.push(bigS);
      else mlSet(bigS, 'top', '');
      if (!panel && toasts.children.length) firm.push(toasts);
      else mlSet(toasts, 'top', '');
      let need = 0;
      for (const e of firm) need += fit(e, ly).h + ML_GAP;
      const items = [];
      let narrWait = false;
      for (const c of lane) {
        mlLane(c, true);
        const f = fit(c, ly);
        if (ly + f.h + need <= floor && cardOK(colBox(ln, ly, f))) {
          if (c === coach && coach.dataset.wait) delete coach.dataset.wait;
          items.push(c);
          continue;
        }
        // 另一边那一列（左手时是区域名下面，右手时是追踪条下面）
        if (c.dataset.lane !== 'alt') c.dataset.lane = 'alt';
        const fa = fit(c, alt.y, alt);
        if (alt.y + fa.h <= alt.floor && cardOK(colBox(alt, alt.y, fa))) {
          mlSet(c, 'top', Math.round(alt.y) + 'px');
          info.alt = (info.alt || []).concat(c.id);
          alt.y += fa.h + ML_GAP;
          if (c === coach && coach.dataset.wait) delete coach.dataset.wait;
          continue;
        }
        // 哪儿都放不下：没在打（没有连击计数、首领条、事件条）时照旧留在中间一格，哪怕碰到玩家（和原来一样，几秒就收起）；
        // 打着的时候先等着，有地方了再出来（旁白卡停住计时；提示卡藏起来、计时也停住，和旁白卡放着时它让开一样）
        mlLane(c, false);
        c.style.removeProperty('--lane-w');
        if (!fight && place(c, 'over')) {
          if (c === coach && coach.dataset.wait) delete coach.dataset.wait;
          continue;
        }
        mlSet(c, 'top', '');
        if (c === narr) narrWait = true;
        else if (c.dataset.wait !== '1') c.dataset.wait = '1';
        info.wait = (info.wait || []).concat(c.id);
      }
      ml.narrWait = narrWait;
      // 旁白卡等着时提示卡也等着（平时旁白卡放着它就让开；等着的旁白卡是 held，不再把它藏起来）
      if (narrWait && coach && coach.classList.contains('on') && coach.dataset.wait !== '1') coach.dataset.wait = '1';
      items.push(...firm);
      for (const e of items) {
        const h = fit(e, ly).h;
        mlSet(e, 'top', Math.round(ly) + 'px');
        info.lane.push(e.id);
        ly += h + (e === toasts ? 3 : ML_GAP);
      }
      const lw = laneW(ly, floor);
      feed.style.setProperty('--lane-w', lw + 'px');
      ml.styled.add(feed);
      mlSet(feed, 'top', Math.round(ly) + 'px');
      info.lane.push('feed');
      info.centre = centre.map((c) => c.n);
      info.w = lw;
      info.side = mirror ? 'right' : 'left';
      ml.lane = { top: ly, floor, l: lx0, r: lx1, busy: items.length > 0 };
      info.floor = Math.round(floor);
      feedTrim();
    } else {
      ml.lane = null;
      if (coach && coach.dataset.wait) delete coach.dataset.wait;
      mlLane(coach, false);
      mlLane(narr, false);
      for (const e of [feed, toasts, big, bigS, coach, narr]) if (e) e.style.removeProperty('--lane-w');
      mlSet(feed, 'top', '');
      mlSet(enc, 'top', '');
      mlSet(enc, 'translate', '');
      mlSet(narr, 'translate', '');
      mlSet(coach, 'translate', '');
      // 中间一列：首领条 → 事件条 → toast
      let y = 0;
      for (const e of [boss, enc]) if (e && e.classList.contains('on')) y = Math.max(y, box(e).b + ML_GAP);
      const zb = document.getElementById('zone-box');
      const zr0 = zb ? box(zb) : null;
      const zr = zr0 ? { right: zr0.r, bottom: zr0.b } : null;
      let tb = null; // toast 的框
      if (!panel && toasts.children.length) {
        // 窄窗口里 toast 伸到左上那一列（区域名、按键提示）下面：排到那一列下面
        const tw = toasts.offsetWidth;
        // 矮窗口的状态栏排在这一列最下面，比按键提示窄：toast 碰不到它时只排到按键提示下面
        const sr = stRow && zb.contains(stRow) && stRow.offsetHeight ? box(stRow) : null;
        const tl = fW() / 2 - tw / 2 - ML_GAP;
        if (zr && tl < zr.right) y = Math.max(y, (sr && tl >= sr.r ? sr.t - 7 : zr.bottom) + ML_GAP);
        if (y > 92) mlSet(toasts, 'top', Math.round(y) + 'px');
        else mlSet(toasts, 'top', '');
        y = Math.max(y, 92);
        tb = { l: fW() / 2 - tw / 2, t: y, b: y + toasts.offsetHeight };
        y = tb.b + ML_GAP;
      } else mlSet(toasts, 'top', '');
      // 提示卡：区域名 / 按键提示下面；事件条、toast 伸到这一列时排到它们下面
      if (coach && coach.classList.contains('on') && zb) {
        let ct = Math.max(122, zr.bottom + 8);
        if (tb && tb.l < 22 + coach.offsetWidth + ML_GAP && tb.b + ML_GAP > ct) ct = tb.b + ML_GAP;
        // 窄窗口里事件条伸到左上这一列：提示卡排到它下面
        if (enc && enc.classList.contains('on')) {
          const er = box(enc);
          const el0 = fW() / 2 - enc.offsetWidth / 2; // 事件条居中（translate -50%）
          if (el0 < 22 + coach.offsetWidth + ML_GAP && er.b + ML_GAP > ct) ct = er.b + ML_GAP;
        }
        mlSet(coach, 'top', Math.round(ct) + 'px');
      } else mlSet(coach, 'top', '');
      // 大字提示：玩家脚下（连同下面那一串、旁白卡，一起放在玩家脚下到技能栏 / 天赋点提醒之间）
      const cbx = coach && coach.classList.contains('on') ? { t: coach.offsetTop, b: coach.offsetTop + coach.offsetHeight, r: 22 + coach.offsetWidth } : null;
      // 居中的东西伸进左上那一列的提示卡：往右让开
      const clear = (e, t, h) => {
        const l = fW() / 2 - e.offsetWidth / 2;
        const dx = cbx && t < cbx.b && t + h > cbx.t && l < cbx.r + ML_GAP ? Math.round(cbx.r + ML_GAP - l) : 0;
        mlSet(e, 'translate', dx ? dx + 'px 0' : '');
      };
      let by = 0;
      let fl = fH() - 8;
      const con = document.getElementById('console');
      const pp = document.getElementById('pp-remind'), st = con && con.contains(stRow) ? stRow : null; // 状态栏在技能栏上面时（矮窗口在左上）
      for (const e of [con && con.querySelector('#bar'), st && st.classList.contains('on') ? st : null, pp && pp.classList.contains('on') ? pp : null]) if (e && e.getClientRects().length) fl = Math.min(fl, mlFrame(e).top - ML_GAP);
      const torso = mlTorso();
      const bigOn = !!big && big.classList.contains('on');
      const stOn = !!bigS && bigS.classList.contains('on');
      if (bigOn) {
        const P = G.player;
        const f = P && G.world && G.world.project ? wproj(P.x, 0, P.z) : null;
        let t = Math.max(y, f && f.ok ? f.y + 16 : fH() * 0.47);
        const h0 = big.offsetHeight;
        const h = h0 + (stOn ? bigS.offsetHeight + 4 : 0);
        if (t + h > fl) t = Math.max(y, fl - h);
        mlSet(big, 'top', Math.round(t + h0 / 2) + 'px'); // 大字提示按中心摆（translate -50%）
        clear(big, t, h0);
        by = t + h0 + 4;
        info.big = Math.round(t);
      } else {
        mlSet(big, 'top', '');
        mlSet(big, 'translate', '');
      }
      if (stOn && by) {
        mlSet(bigS, 'top', Math.round(by) + 'px');
        clear(bigS, by, bigS.offsetHeight);
        by += bigS.offsetHeight + ML_GAP;
      } else {
        mlSet(bigS, 'top', '');
        mlSet(bigS, 'translate', '');
      }
      // 旁白卡在大字提示下面；那里放不下（矮窗口）就排到上面中间一列（toast 下面，不压玩家身体）；都放不下先等着（停住计时）
      mlSet(narr, 'top', '');
      mlSet(narr, 'bottom', '');
      let wait = false;
      const narrOn = !!narr && narr.classList.contains('show') && (!narr.classList.contains('held') || ml.narrWait);
      if (narrOn && by && narr.offsetTop < by) {
        const nh = narr.offsetHeight;
        const ny = by + nh <= fl ? by : y + nh <= (torso ? torso.t : fH() * 0.3) ? y : -1;
        if (ny >= 0) {
          mlSet(narr, 'top', Math.round(ny) + 'px');
          mlSet(narr, 'bottom', 'auto');
          info.narr = Math.round(ny);
        } else {
          wait = true;
          info.wait = ['narr'];
        }
      }
      ml.narrWait = wait;
    }
    ml.info = info;
    // 互动提示（updatePrompts）要让开的中间那一列卡片：首领条、事件条、中间一格里的旁白卡 / 提示卡、桌面的 toast。在这里顺手记下（每帧不量）
    const cards = [];
    for (const e of [boss, enc]) if (e && e.classList.contains('on')) cards.push(mlFrame(e));
    for (const e of [narr, coach]) if (touch && e && mlShown(e) && !e.dataset.lane && (e === coach ? e.classList.contains('on') : e.classList.contains('show'))) cards.push(mlFrame(e));
    if (!touch && !panel && toasts.children.length) cards.push(mlFrame(toasts));
    ml.cards = cards.map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
    ml.mo.takeRecords(); // 上面自己改的不再触发一遍
    // 进场动画还在走：走完再量一次
    if (again === true) ml.t2 = setTimeout(msgLayout, 480);
  }
  // 有东西变了：同一轮里并成一次（微任务里跑，和改动落在同一帧，不闪）。
  // 开 / 关面板那一次例外（hitch-depth）：body 换了 panel-open、面板刚整页重画，这时在微任务里读 offset* 等于在点击的处理里
  // 把整个新面板强制排一遍版（PC 上 HUD 按钮开面板，点击处理 42 ms 里 38 ms 是这一下）。改成这一帧画完以后再量（下一帧摆好）：
  // 排版照样要做，但落在这一帧本来就有的排版里，不再卡在点击里；提示晚一帧挪位
  function msgDirty() {
    if (ml.raf) return;
    ml.raf = 1;
    if (ml.paint) {
      ml.paint = false;
      requestAnimationFrame(() =>
        setTimeout(() => {
          ml.raf = 0;
          msgLayout(true);
        }, 0)
      );
      return;
    }
    queueMicrotask(() => {
      ml.raf = 0;
      msgLayout(true);
    });
  }
  function msgLayoutInit() {
    if (ml.mo || !wui.feed || !el.coach) return;
    // html 的 style：touch.js 每隔几十帧把同样的变量再写一遍，值没变的不算
    ml.mo = new MutationObserver((recs) => {
      for (const r of recs) if (!(r.attributeName === 'style' && r.oldValue === r.target.getAttribute('style'))) return msgDirty();
    });
    const watch = (e, o) => e && ml.mo.observe(e, o);
    const cls = { attributes: true, attributeFilter: ['class'] };
    const all = { attributes: true, attributeFilter: ['class'], childList: true, subtree: true, characterData: true };
    watch(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'], attributeOldValue: true });
    watch(document.body, cls);
    watch(el.coach, all);
    watch(nc.root, all);
    watch(encHud.bar, cls);
    watch(encHud.name, { childList: true, characterData: true, subtree: true });
    watch(hud.boss && hud.boss.box, cls);
    watch(document.getElementById('combo'), cls);
    // 区域名那一列：区名、副标题、渊印小签换了字；状态栏（字一直在变）只看整行出现 / 收起
    for (const id of ['zone-name', 'zone-sub', 'seal-chips']) watch(document.getElementById(id), { childList: true, subtree: true, characterData: true });
    watch(document.getElementById('status-row'), cls);
    // 主线追踪条（左手时道在它下面）：收成一行 / 展开 / 完成、换了一步
    const qe = document.getElementById('quest');
    watch(qe, cls);
    if (qe) for (const k of qe.querySelectorAll('.q-k, .q-goal')) watch(k, { childList: true, characterData: true, subtree: true });
    watch(el.toasts || (el.toasts = $('toasts')), { childList: true });
    watch(wui.feed, { childList: true });
    watch(document.getElementById('panel'), cls);
    // 大字提示是用到时才建的：建的时候（bigToast / btStackRender）各自 watch
    const re = () => {
      cancelAnimationFrame(ml.rz);
      ml.rz = requestAnimationFrame(() => msgLayout(true)); // touch.js 先按新尺寸摆好
    };
    window.addEventListener('resize', re);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', re);
    msgDirty();
  }
  function msgWatch(e) {
    if (ml.mo && e) ml.mo.observe(e, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true, characterData: true });
  }

  // ---------- 拾取记录（带图标；pickup-feed：拾取不弹 toast，一切拾取结果都只在这里，一件事最多一行） ----------
  // 一行一条、小图标小字；桌面最多 4 行、触屏 3 行；一行亮 2.2 秒，有同类并进来就再续 2.2 秒，到点淡出。
  // 合并：火星（一行「火星 +N」）/ 同一种烛芯 / 重复宝石化成的火星按 key 合计；没有 ▲ 的普通、魔法物品各并成「普通物品 ×N」「魔法物品 ×N」（只有一件时写名字）；
  // 稀有以上、带 ▲ 的、技能和辅助宝石各占一行。不写「共 N 个」：背包里看得到
  const FEED_MS = 2200;
  const FEED_WARN_MS = 3000; // 警告（背包满了 / 走近一点）：game.js 每 2.5 秒最多再报一次，亮 3 秒，站在掉落上时一直是同一行
  const FEED_FADE_MS = 400;
  // 触屏最多 3 行，再按拾取记录下面还有多少地方减：左手模式 / 矮屏上技能键、翻滚、药瓶摆在左边时，最低一行不压到它们（最少 1 行）
  const FEED_ROW_TOUCH = 25; // 一行 22 + 间距 3
  function feedFit() {
    if (!touchOn()) return 4;
    const fe = wui.feed;
    if (!fe) return 3;
    // msg-layout：道已经量好了（顶、底、左右）：拾取记录放到道底为止；道里还有大字提示 / toast / 卡片时可以一行都不放（它们先）
    if (ml.lane) return Math.max(ml.lane.busy ? 0 : 1, Math.min(3, Math.floor((ml.lane.floor - ml.lane.top + 3) / FEED_ROW_TOUCH)));
    const F = (e) => (G.rectToFrame ? G.rectToFrame(e.getBoundingClientRect()) : e.getBoundingClientRect());
    const fr = F(fe);
    const mw = parseFloat(getComputedStyle(fe).maxWidth);
    const left = fr.left, right = left + (isFinite(mw) ? mw : 300), top = fr.top;
    let lim = Infinity;
    for (const b of document.querySelectorAll('[data-tb], #t-f.on')) {
      const r = F(b);
      if (r.width < 1 || r.height < 1) continue;
      if (r.right > left && r.left < right && r.bottom > top) lim = Math.min(lim, r.top);
    }
    return Math.max(1, Math.min(3, Math.floor((lim - top + 3) / FEED_ROW_TOUCH)));
  }
  const feedMax = feedFit;
  // 行数满了先挤掉最不要紧的（同样要紧挤掉最早的）：pr 4 新技能 / 宝石 / 烬铸以上 / 警告，3 稀有、▲ 和自动分解（东西被化掉了，得让人看到），2 烛芯 / 重复宝石，1 火星和并起来的普通、魔法物品
  function feedTrim() {
    const fl = wui.feedList;
    while (fl.length > feedMax()) {
      let k = 0;
      for (let i = 1; i < fl.length; i++) if ((fl[i].pr || 1) < (fl[k].pr || 1)) k = i;
      fl.splice(k, 1)[0].el.remove();
    }
  }
  // 一行的寿命从它第一次画出来的那一帧算起（die 为 0 时由每帧的更新补上）：主线程忙的时候不会还没看到就过期
  const feedLife = (f, now) => (f.die = f.die ? now + f.life : 0);
  function feedPaint(f) {
    const many = f.cnt > 1 && f.group;
    const n = f.plus ? '+' + fmtInt(f.n) : f.n > 1 || f.showN ? '×' + f.n : '';
    f.el.innerHTML = (f.icon || '') + '<span class="fd-t">' + esc(many ? f.group : f.name) + '</span>' + '<b>' + n + '</b>' +
      (f.up ? '<em class="fd-up">▲</em>' : '') + (f.note ? '<em class="fd-note">' + esc(f.note) + '</em>' : '');
  }
  // o：{ key, icon, name, color, group（并了两件以上时的名字）, n（这次加几，缺省 1）, showN（只有 1 时也写 ×1）, plus（写成「+n」）, up（▲）, note, cls }
  function feedPush(o) {
    const now = performance.now();
    const fl = wui.feedList;
    let f = null;
    for (const x of fl) if (x.key === o.key && !x.out) f = x;
    if (f) {
      f.n += o.n || 1;
      f.cnt++;
      if (o.up) f.up = true;
      feedLife(f, now);
      feedPaint(f);
      if (o.plus) feedBump(f);
      return f;
    }
    const d = document.createElement('div');
    d.className = 'fd' + (o.cls ? ' ' + o.cls : '');
    d.style.setProperty('--c', o.color);
    f = Object.assign({}, o, { el: d, n: o.n || 1, cnt: 1, die: 0, life: (o.cls === 'warn' ? FEED_WARN_MS : FEED_MS) * ui.msgLife, out: false });
    feedPaint(f);
    wui.feed.appendChild(d);
    fl.push(f);
    feedTrim();
    return f;
  }
  // 火星那一行又加了数：数字跳一下（只动 CSS 动画，重新挂上 class）
  function feedBump(f) {
    const b = f.el.querySelector('b');
    if (!b) return;
    b.classList.remove('bump');
    void b.offsetWidth;
    b.classList.add('bump');
  }
  // game.js G.addSpark 每加一次火星调一次。打怪、异兆、自动分解这些顺手得的记进拾取记录的一行「火星 +N」（亮着时累加）；
  // 自动拾取分解的普通物品（auto）也记在这一行。有自己那一行或那句话的不再记：自动分解其他职业武器（scrap）、重复宝石（feedDup）、主线（questDone）、游魂（soulTalk）、手动分解和卖东西（面板里写着）
  const SPARK_QUIET = { gem: 1, quest: 1, soul: 1, salvage: 1, sell: 1 };
  function onSpark(n, src) {
    if (ui.isOpen && (ui.tab === 'inv' || ui.tab === 'smith' || ui.tab === 'trader')) render(); // 顶上的火星数跟着变
    if (SPARK_QUIET[src] || !wui.feed) return;
    if (src === 'scrap') return; // 自动分解其他职业武器：那一行里写着得了多少
    feedPush({ key: 'spark', icon: ibox(IC.spark(), 'curb'), name: G.T('火星'), color: IC.sparkColor, n, plus: true, cls: 'spark' });
    // 声音借以前捡通货的那两下（G.sfx 用自己的随机序列，不碰模拟）；一群怪同时倒下时 0.15 秒内只响一次
    const now = performance.now();
    if (src !== 'auto' && now - sparkSfxT > 150) {
      sparkSfxT = now;
      G.sfx('pickup', { cur: 1 });
    }
  }
  let sparkSfxT = -1e9;
  // 清空拾取记录（测试用；新开一场景前）
  function feedClear() {
    for (const f of wui.feedList) f.el.remove();
    wui.feedList.length = 0;
  }
  // game.js：拾取时的警告（背包满了 / 走近一点），game.js 已经按 key 节流；同一个 key 还亮着时只续时间
  function feedWarn(msg, key) {
    feedPush({ key: 'warn:' + (key || msg), name: msg, color: '#ff8a6a', cls: 'warn', pr: 4 });
  }
  // game.js：手动分解的结果写在背包页的绿色小字里（面板开着就马上重画）
  function salvNote(msg) {
    ui.invOk = msg;
    if (ui.isOpen && ui.tab === 'inv') render();
  }
  // 自动分解其他职业武器（T36）的拾取记录：一件一行「自动分解 · 名字 → 火星 n」（写法和手动分解的结果一样）；
  // 上一行还亮着时再来一件就并成一行「自动分解 N 件 → …」，火星合计
  const sparkText = (n) => G.TF('{n} 火星', { n: fmtInt(n) });
  function feedOffCls(it, res) {
    const now = performance.now();
    const fl = wui.feedList;
    let f = null;
    for (const o of fl) if (o.key === 'offcls' && !o.out) f = o;
    if (!f) {
      const d = document.createElement('div');
      d.className = 'fd offcls';
      d.style.setProperty('--c', '#7fe0c0');
      wui.feed.appendChild(d);
      f = { key: 'offcls', el: d, n: 0, cnt: 0, sum: 0, die: 0, life: FEED_MS, out: false, pr: 3 };
      fl.push(f);
      feedTrim();
    }
    f.n++;
    f.sum += res || 0;
    const got = f.sum ? sparkText(f.sum) : '';
    const txt = (f.n > 1 ? G.TF('自动分解 {n} 件', { n: f.n }) : G.TF('自动分解 · {name}', { name: G.itemName(it) })) + (got ? ' → ' + got : G.T('，没有分出东西'));
    f.el.innerHTML = (f.n > 1 ? '' : itemIcon(it)) + '<span class="fd-t">' + esc(txt) + '</span>';
    f.el.classList.toggle('noic', f.n > 1);
    f.el.dataset.n = f.n;
    feedLife(f, now);
  }
  // 重复的辅助宝石化成了火星：「重复辅助宝石 → 火星 +n」，同一种并成一行合计
  function feedDup(key, what, how) {
    feedPush({ key: key + ':spark', icon: ibox(IC.spark(), 'curb'), name: what + G.T(' → 火星'), color: IC.sparkColor, n: how.spark || 0, plus: true, pr: 2 });
  }
  // game.js 每成功拾取一件掉落就调一次；how 见 G.pickup（宝石的结果：新学会 / 升级 / 重复化成火星；自动分解的普通物品 t 'scrap'）
  function onPickup(loot, scrapped, offRes, how) {
    if (loot.kind === 'item') {
      const it = loot.data;
      if (offRes) {
        feedOffCls(it, offRes);
        return;
      }
      if (scrapped) {
        feedPush({ key: 'x0', icon: itemIcon(it), name: G.itemName(it), group: G.T('普通物品'), note: G.T('已分解'), color: '#8c7f6d' });
        return;
      }
      ui.fresh.add(it.uid);
      const v = verdict(it);
      const up = !!(v && v.badge === 'up');
      if (it.rarity >= 2 || up) feedPush({ key: 'i' + it.uid, icon: itemIcon(it), name: G.itemName(it), color: G.RARITY_COLOR[it.rarity], up, pr: it.rarity >= 3 ? 4 : 3 });
      else feedPush({ key: 'r' + it.rarity, icon: itemIcon(it), name: G.itemName(it), group: it.rarity ? G.T('魔法物品') : G.T('普通物品'), color: G.RARITY_COLOR[it.rarity] });
    } else if (loot.kind === 'skill' || loot.kind === 'blank') {
      return; // 技能宝石 / 无铭宝石不再掉落（skillpt-live），捡起来什么也不给，也不记
    } else if (loot.kind === 'frag') {
      const F = G.FRAGS[loot.data];
      feedPush({ key: 'f' + loot.data, icon: ibox(IC.frag(loot.data), 'curb'), name: F.name, color: F.color, pr: 2 });
    } else {
      if (how && how.t === 'dup') return feedDup('dupsup', G.T('重复辅助宝石'), how);
      feedPush({ key: 'p' + loot.data, icon: ibox(IC.sup(loot.data), 'gemb'), name: G.TF('辅助宝石 · {name}', { name: G.SUPPORTS[loot.data].name }), color: '#f0f0f4', pr: 4 });
    }
  }

  // ============================================================
  // 新手引导：一次只出一条、用到的时候才出、做到了就消失；看过的记在 G.save.tut
  // ============================================================
  const coach = {
    cur: null, state: '', t: 0, last: 0, hideAt: 0, gapT: 0, pollT: 0, urgT: 0, base: null,
    px: null, pz: 0, moved: 0, cast: [false, false, false, false, false], rolled: false, sawGround: false,
    minT: 0, // 当前这条至少要亮多久（秒，按字数算）——哪怕玩家一眨眼就做到了，也得留出读完的时间
    fightT: 0, // 需要清静的提示亮着的时候，已经连续打了多久
    epoch: -1, vet: false, // 这份存档读进来时是不是老角色（3 级以上）：只在读档 / 删档时判定一次
    visT: 0, // 当前这条最多亮多久（秒，按字数算：一行 6 秒、两行 8 秒，改版说明最多 12 秒）
    // 这份存档读进来以后玩家自己已经做过的事（走了多远、用过哪几个键、翻滚过没有）：会了的基础提示不再出
    ever: { moved: 0, cast: [false, false, false, false, false], rolled: false },
    tutRef: null, // 上次见到的 save.tut（换了一份就从头记，见 updateCoach）
    defEp: -2, defOn: true, // 「新手提示」开关没动过时的默认（读档那一刻按这份存档算一次，见 hintsOn）
    summonPing: false, // 第一次拾到召唤宝石 / 第一次施放召唤：等着出召唤提示（看过之后不再记）
  };
  const COACH_DONE_MS = 1200; // 「做到了」之后再留多久
  const COACH_MIN_S = 2.5; // 做到了也至少亮这么久（秒），一眼扫完
  const COACH_GAP_MS = 30000; // 两条提示之间至少隔 30 秒：不一条接一条地出（紧急提示不等）
  const COACH_FIGHT_S = 1.2; // 需要清静的提示亮着时打起来了：连续打这么久就收起
  const socketCount = () => {
    let n = 0;
    for (const id in G.save.sockets) for (const s of G.save.sockets[id]) if (s) n++;
    return n;
  };
  const equipSig = () => G.SLOTS.map((s) => (G.save.equip[s] ? G.save.equip[s].uid : '')).join(',');
  // 身边 r 以内有没有满足条件的活着的敌人
  const enemyNear = (r, fn) => {
    const P = G.player;
    return G.state.enemies.some((e) => !e.dead && Math.hypot(e.x - P.x, e.z - P.z) < r && fn(e));
  };
  // 右键的武器普攻是连招（近战武器 / 空手），或者技能栏上有连招技能
  const comboOnBar = () => !!(G.weaponBasic && G.weaponBasic() && G.SKILLS[G.weaponBasic()].combo) || G.save.bar.some((id) => id && G.SKILLS[id] && G.SKILLS[id].combo);
  const lifeFrac = () => (G.player.maxLife > 0 ? G.player.life / G.player.maxLife : 1);
  const inFight = () => enemyNear(14, (e) => e.awake); // 身边有醒着的敌人
  const isSummon = (id) => !!(id && G.SKILLS[id] && G.SKILLS[id].kind === 'summon');
  const minionCount = () => liveMinions().reduce((n, m) => n + (m && !m.dead ? 1 : 0), 0);
  const focusNow = () => (typeof G.focusTarget === 'function' ? G.focusTarget() : null);
  function summonPing() {
    if (!G.save.tut.summon) coach.summonPing = true;
  }

  // prog-curve（Q2a）→ forge-live：背包里比身上那件高 UPGRADE_GAP 级以上、火星够在铁匠那里「升为稀有」的普通 / 魔法装备，没有返回 null。
  // 没认识铁匠时一直是 null（这条提示要先认识铁匠）
  const UPGRADE_GAP = 2;
  function upgradePick() {
    const S = G.save;
    if (!G.smith.met()) return null;
    let best = null;
    for (const it of S.bag) {
      if (!it || it.rarity > 1 || !G.canEquip(it)) continue;
      const c = G.smith.can(it, 'rare');
      if (!c.ok) continue;
      const eq = S.equip[it.slot];
      if (!eq || eq.rarity > 2) continue;
      const d = (it.ilvl | 0) - (eq.ilvl | 0);
      if (d >= UPGRADE_GAP && (!best || d > best.d)) best = { it, cost: c.free ? 0 : c.cost, d };
    }
    return best;
  }
  // 每条只出一次：一出现就记进 save.tut（做没做到、被顶掉、被点掉、打起来收起都一样），之后不再出。
  // when：什么时候该出现；done(b)：玩家做到了（b 是出现那一刻的快照），做到了就提前收起；
  // 亮多久按字数算（coachShow 的 visT：一行 6 秒、两行 8 秒），点一下卡片立刻收起；两条之间至少隔 COACH_GAP_MS。
  // max：旧的停留上限，现在只在比 visT 还短时起作用（处决、首领门口这种稍纵即逝的）
  // basic：基础操作，读档时已经 3 级以上的老角色直接跳过；known：玩家自己已经会了（这份存档读进来以后做过）就直接记为看过、不出；
  // need：要先看过哪一条；panel：打开对应页签时在面板里接着提示
  // urgent：稍纵即逝的时机——条件一满足就立刻顶掉正在显示的那条（不等间隔；被顶掉的那条也算看过了）。
  //   排在前面的更要紧：后面的紧急提示顶不掉前面的
  // calm：和战斗无关、需要腾出手来做的事（看掉落、开面板）——身边有敌人时不出，亮着的时候打起来了就收起
  // note：改版说明（读旧存档时说一次改了什么），不是新手教学：设置里关掉「新手提示」也照出（每条一次），最多亮 12 秒
  const HINTS = [
    {
      id: 'execute', urgent: true, max: 10,
      get html() {
        return G.TF('敌人露出<b class="c-gold">破绽</b>：靠近{how} <b>处决</b>，重创并回复生命、魔力和药剂', { how: touchOn() ? G.TF('点{ico}', { ico: tIco('hand') }) : G.T('按 <kbd>F</kbd>') });
      },
      when: () => enemyNear(16, (e) => e.brokenT > 0.8 && !e.executed),
      done: (b) => G.state.stats.execs > b.execs,
    },
    {
      id: 'flask', urgent: true, max: 14,
      get html() {
        return touchOn() ? G.T('生命见底：点右下的<b>红药瓶</b>（蓝的是魔力）。击杀敌人充能') : G.T('生命见底：按 <kbd>1</kbd> 喝<b>生命药剂</b>（<kbd>2</kbd> 魔力）。击杀敌人充能');
      },
      when: () => lifeFrac() < 0.5 && G.player.flask.life >= 1,
      done: (b) => G.player.flask.life < b.flask - 0.5 || lifeFrac() > 0.9,
    },
    {
      id: 'move', basic: true, max: 40,
      known: () => coach.ever.moved > 5,
      get html() {
        const go = G.openOn('ash') ? G.T('往出口走，打倒守关者') : G.T('沿着路一直往前走'); // map-big：灰烬荒原分三片，每片出口有守关者（新手提示只在第 1 区出现）
        return touchOn() ? G.TF('在左下拖动<b>摇杆</b>移动，{go}', { go }) : G.TF('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动，{go}', { go });
      },
      when: () => true,
      done: () => coach.moved > 5,
    },
    {
      id: 'attack', basic: true, need: 'move', max: 60,
      known: () => coach.ever.cast[0] && coach.ever.cast[1],
      // 右键是武器普攻（刃起手是「挥斩」连招，杖类是「灵弹」/「疾咒」），左键是起手的掷焰
      get html() {
        const bid = G.weaponBasic ? G.weaponBasic() : null;
        const bk = bid && G.SKILLS[bid];
        const l = G.save && G.save.bar[0] && G.SKILLS[G.save.bar[0]];
        const cast = l ? G.TF('施放「{n}」', { n: l.name }) : G.T('放技能');
        const basic = bk ? G.TF('「{name}」', { name: bk.name }) : '';
        if (touchOn()) return G.TF('按住右下的<b>大按钮</b>{cast}，旁边的是武器普攻{basic}。会自动瞄准，从按钮拖出去可以手动瞄', { cast, basic });
        return G.TF('按住 <kbd>右键</kbd> 武器普攻{basic}，<kbd>左键</kbd> {cast}，都朝准星方向', { cast, basic });
      },
      when: () => true,
      done: () => coach.cast[0] && coach.cast[1],
    },
    {
      id: 'dodge', basic: true, need: 'attack', max: 40,
      known: () => coach.ever.rolled,
      get html() {
        return touchOn() ? G.TF('点{ico}<b>翻滚</b>，途中无敌。滚出地上的<b class="c-red">红色区域</b>', { ico: tIco('roll') }) : G.T('<kbd>空格</kbd> 翻滚，途中无敌。滚出地上的<b class="c-red">红色区域</b>');
      },
      when: () => G.state.enemies.some((e) => e.awake && !e.dead),
      done: () => coach.rolled,
    },
    {
      id: 'combo', need: 'attack', max: 30,
      get html() {
        const bid = G.weaponBasic ? G.weaponBasic() : null;
        const sk = bid && G.SKILLS[bid];
        const n = sk && sk.combo ? sk.combo.length : 3;
        const v = { n: ['', G.T('一', 'count'), G.T('两', 'count'), G.T('三', 'count'), G.T('四', 'count')][n] || n, name: sk ? G.TF('「{name}」', { name: sk.name }) : '' };
        if (touchOn()) return G.TF('按住<b>普攻键</b>连出<b>{n}段</b>{name}，末段是<b>终结技</b>，伤害最高。出招中可点{ico}<b>翻滚</b>取消', Object.assign(v, { ico: tIco('roll') }));
        return G.TF('按住 <kbd>右键</kbd> 连出<b>{n}段</b>{name}，末段是<b>终结技</b>，伤害最高。出招中可按 <kbd>空格</kbd> 翻滚取消', v);
      },
      when: () => comboOnBar() && enemyNear(9, (e) => e.awake),
      done: (b) => G.state.stats.finishers > b.finishers,
    },
    {
      // 第一次能用 R：手里的武器有武器技、它没在冷却、身边有醒着的敌人
      id: 'wskill', need: 'attack', max: 30,
      known: () => coach.ever.cast[W_SLOT],
      get html() {
        const id = curWSkill();
        const sk = id ? G.SKILLS[id] : null;
        return G.TF('{how} 放<b>武器技</b>{name}：每种武器自带一招，有冷却、单次伤害高', { how: touchOn() ? G.T('点<b>武器技键</b>', 'ws') : G.T('按 <kbd>R</kbd>', 'ws'), name: sk ? G.TF('「{name}」', { name: sk.name }) : '' }); // 英文把武器技名放前面（手机提示卡首领战只两行），how 用小写（@@ws）
      },
      when: () => {
        const id = curWSkill();
        return !!id && !rangedNow() && !(G.player.cds[id] > 0) && enemyNear(11, (e) => e.awake); // 远程武器的 R 由下面的量表提示讲
      },
      done: () => {
        const id = curWSkill();
        return !!coach.cast[W_SLOT] || !!(id && G.player.cds[id] > 0);
      },
    },
    {
      // 第一次拿上枪械或弓：右键变成武器普攻、R 被量表卡住
      id: 'ranged', calm: true, max: 26,
      get html() {
        const rw = rangedNow();
        const gun = rw && rw.family === 'gun';
        const bk = rw && G.SKILLS[rw.basic];
        const g = rw ? rw.gauge.name : G.T('能量条');
        return G.TF('拿上了{w}：<kbd>右键</kbd>现在是它的普攻「{b}」。{act}积攒<b class="c-gold">{g}</b>（R 格旁的竖条），满了 <kbd>R</kbd> 才亮', {
          w: gun ? G.T('<b>枪械</b>') : G.T('<b>弓</b>'), b: bk ? bk.name : gun ? G.T('开火') : G.T('射击'), act: gun ? G.T('开火', 'act') : G.T('命中', 'act'), g,
        });
      },
      when: () => !!rangedNow(),
      done: () => {
        const rw = rangedNow();
        return !!rw && rw.gauge.v > rw.gauge.max * 0.15;
      },
    },
    {
      // 量表第一次灌满：按 R
      id: 'rgauge', urgent: true, need: 'ranged', max: 18,
      get html() {
        const rw = rangedNow(), id = curWSkill(), sk = id ? G.SKILLS[id] : null;
        return G.TF('<b class="c-gold">{g}满了</b>：按 <kbd>R</kbd> 放出{what}', { g: rw ? rw.gauge.name : G.T('能量条'), what: sk ? G.TF('「{name}」', { name: sk.name }) : G.T('这把武器的 R 技') });
      },
      when: () => {
        const rw = rangedNow();
        return !!rw && rw.gauge.full && !!curWSkill();
      },
      done: () => {
        const rw = rangedNow();
        return !rw || !rw.gauge.full;
      },
    },
    {
      id: 'poise', max: 30,
      html: G.T('精英和首领血条下的<b>白条是架势</b>，打空后敌人露出<b class="c-gold">破绽</b>。近战和终结技削得最多'),
      when: () => enemyNear(12, (e) => e.awake && e.poiseMax > 0 && !(e.brokenT > 0)),
      done: (b) => G.state.stats.breaks > b.breaks,
    },
    {
      id: 'summon', max: 40,
      // 显示时按技能栏现场拼：召唤宝石绑在哪个键就写哪个键（不在技能栏上时退回不带键的说法）
      get html() {
        const bar = (G.save && G.save.bar) || [];
        let i = -1;
        for (let k = 0; k < bar.length && i < 0; k++) if (bar[k] && G.SKILLS[bar[k]] && G.SKILLS[bar[k]].kind === 'summon') i = k;
        const k = i >= 0 && KEY_LABEL[i] ? KEY_LABEL[i] : '';
        const how = k
          ? G.TF('按 <kbd>{k}</kbd> 开关<b>自动召唤</b>（补到上限，魔力不够时暂停），<kbd>Shift</kbd>+<kbd>{k}</kbd> 在准星处召唤', { k })
          : G.T('放进技能栏，按它的键开关<b>自动召唤</b>');
        return G.TF('学会了<b class="c-ally">召唤</b>：{how}。召唤物优先<b>集火</b>你打中的敌人', { how });
      },
      when: () => coach.summonPing,
      done: () => minionCount() > 0 && !!focusNow(),
    },
    {
      // 第一次唤起焚骨祭司：讲清楚它站后排、靠焰蓄放大招、怕被贴身
      id: 'pyre', max: 30,
      html: G.T('<b class="c-ally">焚骨祭司</b>在后排掷火弹，炸到敌人攒<b>焰蓄</b>（图标下的橙条），满了放<b>坠焰</b>或<b>灼链</b>。它很脆，让仆从挡在前面'),
      when: () => G.state.minions.some((m) => m && !m.dead && m.kind === 'pyre' && !(m.rising > 0)),
      done: () => (G.state.stats.pyreMeteors || 0) + (G.state.stats.pyreBeamTicks || 0) > 0,
    },
    {
      id: 'loot', calm: true, max: 22,
      get html() {
        return touchOn() ? G.TF('有掉落：魔法、稀有物品走过去就捡，普通物品点名牌，或点{hand}捡起。<br>点顶栏的{labels}展开全部名牌', { hand: tIco('hand'), labels: tIco('labels') }) : G.T('有掉落：魔法、稀有物品走过去就捡，普通物品按 <kbd>F</kbd> 或点名牌。<br>准星停在名牌上看属性，按住 <kbd>Alt</kbd> 看概要');
      },
      when: () => G.state.loot.some((l) => l.kind === 'item' && Math.hypot(l.x - G.player.x, l.z - G.player.z) < 9),
      done: (b) => coach.sawGround || G.save.bag.length > b.bag,
    },
    {
      id: 'bag', calm: true, max: 45,
      html: G.T('背包里有装备：按 <kbd>I</kbd>，<b>右键</b>或拖到装备栏穿上。<b class="vd-up">▲</b> 表示比身上的强'),
      when: () => G.save.bag.length > 0,
      done: (b) => equipSig() !== b.equip,
      panel: { tab: 'inv', html: G.T('<b>右键</b>穿上带 <b class="vd-up">▲</b> 的装备，或拖到左边装备栏') },
    },
    {
      // forge-live：认识铁匠以后一句，告诉玩家火星拿去哪儿花
      id: 'craft', calm: true, max: 45,
      html: G.T('<b>铁匠</b>能帮你改装备了：按 <kbd>B</kbd>，挑一件，花<b class="c-spark">火星</b>改'),
      when: () => G.smith.met() && G.save.bag.length + Object.keys(G.save.equip).length > 0,
      done: () => ui.isOpen && ui.tab === 'smith',
    },
    {
      // prog-curve（Q2a）→ forge-live：背包里有一件比身上那件高 2 级以上的普通 / 魔法装备，火星够在铁匠那里「升为稀有」
      id: 'upgrade', calm: true, max: 45, need: 'craft',
      get html() {
        const u = upgradePick();
        if (!u) return G.T('背包里有更高等级的装备：按 <kbd>B</kbd>，让铁匠<b>升为稀有</b>');
        return G.TF('背包里的{slot}比身上的高 {n} 级：按 <kbd>B</kbd>，让铁匠<b>升为稀有</b>（{c} 火星）', { slot: G.SLOT_NAME[u.it.slot], n: u.d, c: u.cost });
      },
      when: () => !!upgradePick(),
      done: (b) => G.save.spark < b.spark || !upgradePick(),
      panel: { tab: 'smith', html: G.T('点那件更高等级的装备，再点<b>升为稀有</b>') },
    },
    {
      id: 'support', calm: true, max: 45,
      html: G.T('得到<b>辅助宝石</b>：按 <kbd>G</kbd>，<b>拖进技能的辅助槽</b>'),
      when: () => G.save.supports.length > 0 && socketCount() === 0,
      done: () => socketCount() > 0,
      panel: { tab: 'skills', html: G.T('把宝石<b>拖进</b>技能的辅助槽（技能要有它要求的标签）') },
    },
    {
      // skillpt-live：有没花的技能点、还有能学的技能
      id: 'skpt', calm: true, max: 45,
      html: G.T('有<b>技能点</b>可用：按 <kbd>G</kbd> 在技能页学一个新技能'),
      when: () => G.skillPoints().free > 0 && G.learnable().length > 0,
      done: (b) => G.skillPoints().free < b.skfree || !G.learnable().length,
      panel: { tab: 'skills', html: G.T('点「还没学的技能」里的「学会」，<b>再点一次</b>确认') },
    },
    {
      id: 'passive', calm: true, max: 45,
      html: G.T('有<b>天赋点</b>可用：按 <kbd>P</kbd> 打开天赋盘'),
      when: () => G.passivePoints().free > 0,
      done: (b) => G.save.passives.length > b.passives || G.passivePoints().free <= 0,
      panel: { tab: 'tree', html: G.T('从中央出发，点亮<b>相邻</b>的天赋，随时可退回') },
    },
    {
      id: 'boss', urgent: true, max: 9,
      html: G.T('前方是<b>首领</b>竞技场。看清红色预警，留好翻滚和药剂'),
      when: () => {
        const st = G.state;
        const z = st.zone;
        return !!(z && st.boss && !st.boss.dead && !st.boss.awake && G.world.nearArena(G.player.x, G.player.z));
      },
      done: () => !G.state.boss || G.state.boss.awake || G.state.boss.dead,
    },
    {
      id: 'portal', calm: true, max: 40,
      html: G.T('首领倒下了。捡完战利品，在<b>传送门</b>前按 <kbd>F</kbd>，在地图上选下一个区域'),
      when: () => !!G.state.portal,
      done: (b) => (ui.isOpen && ui.tab === 'map') || G.state.zone !== b.zone,
    },
  ];

  // 「新手提示」开关：设置里动过就是 opts.hints（所有角色共用）；没动过（老存档、新设备都没有这个键）按这份存档算默认——
  // 10 级以上、进过轮回层级或打通过烬渊深处的老手默认关，其余默认开。只在读档那一刻算一次，玩着玩着升到 10 级也不会突然关掉
  function hintsDefault(S) {
    return !(S && ((S.level | 0) >= 10 || (S.maxTier | 0) >= 1 || (S.cleared && typeof S.cleared.abyss === 'number')));
  }
  function hintsOn() {
    const o = G.save && G.save.opts;
    if (o && typeof o.hints === 'boolean') return o.hints;
    if (coach.defEp !== G.saveEpoch) {
      coach.defEp = G.saveEpoch;
      coach.defOn = hintsDefault(G.save);
    }
    return coach.defOn;
  }
  function coachShow(h, now) {
    const P = G.player;
    coach.cur = h;
    coach.state = 'show';
    coach.t = 0;
    coach.fightT = 0;
    // 亮多久：去掉标签后按字数算，一行（≈ 45 字以内）6 秒、两行 8 秒；改版说明字多，最多 12 秒。
    // max 比这还短的（处决、首领门口）照 max；minT 是做到了也至少亮的时间
    const n = h.html.replace(/<[^>]*>/g, '').length;
    coach.visT = Math.min(h.note ? G.clamp(3 + n / 12, 6, 12) : G.clamp(3 + n / 15, 6, 8), h.max || 99);
    coach.minT = Math.min(COACH_MIN_S, coach.visT);
    coach.moved = 0;
    coach.cast = [false, false, false, false, false];
    coach.rolled = false;
    coach.sawGround = false;
    const cs = G.state.stats;
    coach.base = {
      bag: G.save.bag.length, spark: G.save.spark || 0, equip: equipSig(), passives: G.save.passives.length, flask: P.flask.life, zone: G.state.zone,
      finishers: cs.finishers, breaks: cs.breaks, execs: cs.execs, skfree: G.skillPoints().free,
    };
    el.coachBody.innerHTML = touchText(h.html);
    el.coach.dataset.hint = h.id;
    el.coach.className = 'on';
    G.sfx('pickup');
    coachSeen(h.id); // 出现即算看过：以后不再出（存档立刻写下，刷新也不会再来一遍）
  }
  // 收起当前这条（到时间、被点掉、打起来了、开关关了）：下一条至少隔 COACH_GAP_MS
  function coachHide(now) {
    const h = coach.cur;
    coach.cur = null;
    coach.state = '';
    coach.gapT = now + COACH_GAP_MS;
    el.coach.className = '';
    if (h && ui.isOpen && h.panel && h.panel.tab === ui.tab) render(); // 面板里的那一句也收掉
  }
  // 点一下提示卡：立刻收起（触屏、鼠标都是）
  function coachTap(e) {
    if (!coach.cur) return;
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    coachHide(performance.now());
  }
  // 出现即记：save.tut[id] 立刻写下并存档（刷新也不再出）
  function coachSeen(id) {
    G.save.tut[id] = 1;
    G.persist();
  }
  // 面板里接着提示的那一句（当前提示与这个页签有关时）
  function coachBanner(tab) {
    const h = coach.cur;
    return h && coach.state === 'show' && h.panel && h.panel.tab === tab ? G.T('<b class="co-mark">提示</b><span>') + touchText(h.panel.html) + '</span>' : '';
  }

  function updateCoach(now) {
    const P = G.player;
    const st = G.state;
    const dt = Math.min(0.1, Math.max(0, (now - coach.last) / 1000));
    coach.last = now;
    if (ui.intro || menu.pause) return;

    // 换了一份存档（读档 / 删档 / 新开）：重新判断是不是老角色，玩家「已经会了」的记录也从头记。
    // 只在这一刻判定——本次从 1 级玩上来的新角色，中途升到 3 级也照样把基础提示看完
    if (coach.epoch !== G.saveEpoch) {
      coach.epoch = G.saveEpoch;
      coach.vet = G.save.level >= 3;
      coach.summonPing = false;
      if (coach.cur) coachHide(now);
    }
    // 看过的记录换了一份（读档、「重新显示新手提示」，测试里直接换 save.tut）：从头来——亮着的那条收起，「已经会了」从头记，也不用等间隔
    if (coach.tutRef !== G.save.tut) {
      coach.tutRef = G.save.tut;
      coach.ever = { moved: 0, cast: [false, false, false, false, false], rolled: false };
      if (coach.cur) {
        coach.cur = null;
        coach.state = '';
        el.coach.className = '';
      }
      coach.gapT = 0;
    }

    // 累计：走了多远、用过哪几个键、有没有翻滚过（这一条亮着时的 / 读档以来的）
    if (coach.px !== null && !st.paused) {
      const d = Math.hypot(P.x - coach.px, P.z - coach.pz);
      if (d < 2) {
        coach.moved += d;
        coach.ever.moved += d;
      }
    }
    coach.px = P.x;
    coach.pz = P.z;
    if (P.cast) {
      coach.cast[P.cast.slot] = true;
      coach.ever.cast[P.cast.slot] = true;
      if (!coach.summonPing && isSummon(P.cast.id)) summonPing();
    }
    if (!coach.summonPing && minionCount() > 0 && !G.save.tut.summon) summonPing(); // 自动召唤不经过 P.cast：看到召唤物就算第一次召唤
    if (coach.summonPing && G.save.tut.summon) coach.summonPing = false; // 已经看过（或测试里统一标成看过）
    if (P.roll.t > 0) coach.rolled = coach.ever.rolled = true;

    const on = hintsOn();
    const may = (c) => !G.save.tut[c.id] && (on || c.note); // 关掉「新手提示」时只剩改版说明

    // 稍纵即逝的提示（处决、濒死喝药、首领门口）：条件满足时不等间隔，直接顶掉正在显示的那条
    let urgent = null;
    if (on && now - coach.urgT > 200 && !st.paused && !P.dead) {
      coach.urgT = now;
      const holding = coach.cur && coach.cur.urgent && coach.state === 'show' ? HINTS.indexOf(coach.cur) : 1e9;
      for (let i = 0; i < HINTS.length && i < holding; i++) {
        const c = HINTS[i];
        if (c.urgent && may(c) && c !== coach.cur && c.when()) {
          urgent = c;
          break;
        }
      }
    }
    if (urgent) {
      coachShow(urgent, now);
      return;
    }

    const h = coach.cur;
    if (h) {
      if (coach.state === 'done') {
        if (now >= coach.hideAt) coachHide(now);
        return;
      }
      if (!on && !h.note) {
        // 刚在设置里关掉了：亮着的这条立刻收起
        coachHide(now);
        return;
      }
      if (!st.paused && !el.coach.dataset.wait) coach.t += dt; // msg-layout：手机上提示卡等着出来时（data-wait）不算亮着的时间
      // 需要清静的提示：打起来了就收起（已经算看过）
      if (h.calm && !st.paused && inFight()) {
        coach.fightT += dt;
        if (coach.fightT > COACH_FIGHT_S) {
          coachHide(now);
          return;
        }
      } else coach.fightT = 0;
      if (h.done(coach.base)) {
        // 做到了：打上「做到了」，留一下（至少亮够 minT）就收起
        coach.state = 'done';
        coach.hideAt = now + Math.max(COACH_DONE_MS, (coach.minT - coach.t) * 1000);
        el.coach.className = 'on done';
        if (ui.isOpen && h.panel && h.panel.tab === ui.tab) render(); // 面板里的那一句也收掉
      } else if (coach.t > coach.visT) coachHide(now);
      return;
    }
    if (now < coach.gapT || now - coach.pollT < 250) return;
    coach.pollT = now;
    if (st.paused || P.dead) return; // 面板开着 / 倒地时不弹新的
    const tut = G.save.tut;
    let fight = -1; // 用到的时候才算
    for (const c of HINTS) {
      if (!may(c)) continue;
      if (c.basic && coach.vet) {
        tut[c.id] = 1; // 老角色不需要基础操作提示（不单独存档：跟着下一次正常存档写进去）
        continue;
      }
      if (c.need && !tut[c.need]) continue;
      if (c.known && c.known()) {
        tut[c.id] = 1; // 玩家自己已经会了：不用再教（同上，不单独存档）
        continue;
      }
      if (c.calm) {
        if (fight < 0) fight = inFight() ? 1 : 0;
        if (fight) continue;
      }
      if (!c.when()) continue;
      coachShow(c, now);
      return;
    }
  }

  // ============================================================
  // 初始化
  // ============================================================
  function init() {
    el.panel = $('panel');
    el.body = $('panel-body');
    el.win = $('panel-win');
    el.tip = $('tip');
    el.toasts = $('toasts');
    el.intro = $('intro');
    el.ghost = $('drag-ghost');
    el.confirm = $('confirm');
    el.coach = $('coach');
    el.coachBody = el.coach.querySelector('.co-body');
    el.coach.addEventListener('click', coachTap); // 点一下提示卡就收起
    el.title = $('title');
    el.tMenu = $('t-menu');
    el.tView = $('t-view');
    el.tContinue = $('t-continue');
    el.tSave = $('t-save');
    el.tNew = $('t-new');
    el.tNewHint = $('t-new-hint');
    el.tChars = $('t-chars');
    el.tCharsN = $('t-chars-n');
    el.saveBar = $('save-bar');
    el.saveBar.addEventListener('click', (e) => {
      const a = e.target.closest('[data-sb]');
      if (!a) return;
      if (a.dataset.sb === 'reload') location.reload();
      else if (saveBarKind !== 'stale') saveBar(null, true);
    });
    el.saveBar.addEventListener('mousedown', (e) => e.stopPropagation());
    if (G.slots && G.slots.legacy()) saveBar('legacy');
    el.pause = $('pause');
    el.pMenu = $('p-menu');
    el.pView = $('p-view');

    const tabs = $('tabs');
    // 页签：横屏 / 桌面写两个字，竖屏一个字（css 切换）；有快捷键的带按键角标
    tabs.innerHTML = TABS.map(
      (t) => '<button type="button" tabindex="-1" class="tab" data-act="tab" data-tab="' + t[0] + '"><span class="tl2">' + t[1] + '</span><span class="tl1" aria-hidden="true">' + t[3] + '</span>' + (t[2] ? '<kbd>' + t[2] + '</kbd>' : '') + '</button>'
    ).join('');
    el.tabBtns = Array.from(tabs.children);
    el.tabBtns.find((b) => b.dataset.tab === 'smith').hidden = true; // 认识铁匠以后才露出来（smithTabs）
    if (G.save) smithTabs(); // 读进来的存档已经认识他：一开始就是八个页签
    el.q = $('panel-q');

    initHud();
    initEncHud();
    G.status.init($('bar'), $('zone-box')); // 状态栏（js/status.js）：桌面在技能栏上面，触屏在区域名下面
    initPinHud();
    initQuestHud();
    initNarr();
    initWorldUi();
    IC.warm(); // 图标趁空闲分批画好，第一次打开背包不再卡顿
    document.documentElement.style.setProperty('--relic', G.RELIC_COLOR); // 渊契的颜色只在 data.js 写一次，样式表里读 --relic

    const panel = el.panel;
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('mousedown', (e) => {
      e.stopPropagation(); // 面板上的点击不是游戏输入
      if (e.target.closest('button')) e.preventDefault(); // 按钮不拿焦点，避免空格 / 回车重复触发
      if (e.target === panel) close(); // 点面板外的暗处关闭
    });
    panel.addEventListener('contextmenu', onPanelContext);

    // 拖拽：整窗监听，指针移出面板也跟得上
    window.addEventListener('pointerdown', dragDown, true);
    window.addEventListener('pointermove', dragMove, true);
    window.addEventListener('pointerup', dragUp, true);
    window.addEventListener('pointercancel', cancelDrag, true);
    window.addEventListener('blur', cancelDrag);
    // 天赋盘：滚轮缩放、拖动平移
    el.body.addEventListener('wheel', treeWheel, { passive: false });
    el.body.addEventListener('pointerdown', treePanDown);
    el.body.addEventListener('pointerdown', treePinchDown);
    window.addEventListener('pointermove', treePinchMove);
    window.addEventListener('pointerup', treePinchUp);
    window.addEventListener('pointercancel', treePinchUp);
    window.addEventListener('pointermove', treePanMove);
    window.addEventListener('pointerup', treePanUp);
    window.addEventListener('pointercancel', treePanUp);
    // 抢在 main.js 之前处理的按键：拖拽中 / 确认框开着时 Esc 只取消这一步，不关面板；开场卡片用回车或空格关闭
    window.addEventListener(
      'keydown',
      (e) => {
        const sp = ui.isOpen && ui.tab === 'map' && ui.sealPick;
        const dg = sp && /^(Digit|Numpad)([1-4])$/.exec(e.code);
        if (dg || (sp && e.code === 'Escape')) {
          // 择印面板：数字键 1–4 直接选（1 是素印），Esc 只收起面板
          if (dg) pickSeal(+dg[2] - 1);
          else ACT['seal-cancel']();
          e.stopPropagation();
          e.preventDefault();
        } else if (e.code === 'Escape' && ui.isOpen && !drag.on && !ui.confirm && (ui.card || ui.pop || ui.zcard !== null)) {
          // 卡片 / 小菜单开着：Esc 只收起它，不关面板
          ui.pop = null;
          ui.zcard = null;
          closeCard();
          render();
          e.stopPropagation();
          e.preventDefault();
        } else if (e.code === 'Escape' && (drag.on || ui.confirm)) {
          if (!cancelDrag()) {
            ui.confirm = null;
            renderConfirm();
          }
          e.stopPropagation();
          e.preventDefault();
        } else if (nc.cur && !nc.cur.out && !ui.isOpen && !ui.intro && !menu.title && !menu.pause && (e.code === 'Escape' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
          // 主线旁白卡放着：Esc / 回车只跳过它（不开暂停菜单）
          if (!e.repeat) narrSkip();
          e.stopPropagation();
          e.preventDefault();
        } else if (ui.intro && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) {
          closeIntro();
          e.stopPropagation();
          e.preventDefault();
        }
      },
      true
    );
    el.intro.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      e.preventDefault();
    });
    // 标题画面 / 暂停菜单：点击不是游戏输入，按钮不拿焦点
    window.addEventListener('keydown', onMenuKey, true);
    window.addEventListener(
      'keyup',
      (e) => {
        if (menu.title && (e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight')) document.body.classList.remove('alt-on');
      },
      true
    );
    // 标题画面右下的语言切换键（lang-en）：所有人都看得到（lang-launch），写的是另一种语言的名字
    {
      const f = el.title.querySelector('.t-foot');
      if (f) f.insertAdjacentHTML('beforeend', '<button type="button" class="t-link t-lang" tabindex="-1" data-tact="lang" data-lang="' + (G.lang === 'en' ? 'zh' : 'en') + '">' + (G.lang === 'en' ? '中文' : 'English') + '</button>');
    }
    for (const m of [el.title, el.pause]) {
      m.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        if (e.target.closest('button')) e.preventDefault();
      });
      m.addEventListener('click', onMenuClick);
      m.addEventListener('input', onMenuInput);
      m.addEventListener('change', onMenuInput);
    }
    el.intro.addEventListener('click', (e) => {
      if (e.target === el.intro || e.target.closest('#intro-go')) closeIntro();
    });
    // 滚动时收起悬浮提示（选辅助的列表在卡片里面，跟着滚，不用收）
    el.body.addEventListener(
      'scroll',
      (e) => {
        const n = e.target;
        const key = n && n.dataset ? n.dataset.scroll : undefined;
        const rec = key ? ui.restored[key] : null;
        if (rec) {
          // render() 刚把滚动位置写回去：不是玩家在滚
          delete ui.restored[key];
          if (rec.node === n && rec.top === n.scrollTop) return;
        }
        hideTip();
        if (drag.on) dragTrack(drag.x, drag.y); // 拖拽中滚动（滚轮 / 贴边自动滚）：指针没动，底下的东西换了
      },
      true
    );

    // 悬浮提示：整个文档一个监听
    document.addEventListener('mouseover', (e) => {
      if (drag.on) return;
      const t = e.target.closest ? e.target.closest('[data-tip]') : null;
      if (t) {
        if (t !== ui.tipEl) showTip(t);
      } else if (!ui.groundLoot) {
        hideTip(); // 地面掉落的提示由 updateWorldUi 自己管
      }
    });
    document.addEventListener('mousemove', (e) => {
      const p = G.toFrame(e.clientX, e.clientY);
      ui.mouseX = p.x;
      ui.mouseY = p.y;
      const t = e.target;
      ui.overCanvas = !t || retOnCanvas(t);
      wui.ret.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)'; // 准星直接跟鼠标，不等下一帧
      const now = performance.now();
      if (now - rx.moveAt > RET_IDLE && wui.retState !== 'off') retPing(now); // 停了一阵再动：提示一下准星在哪
      rx.moveAt = now;
    });
    // 鼠标不动、它下面的东西变了（面板关掉、提示卡收起）时浏览器会补发 mouseover：顺手更新准星的位置和「在不在画面上」
    document.addEventListener('mouseover', (e) => {
      const p = G.toFrame(e.clientX, e.clientY);
      ui.mouseX = p.x;
      ui.mouseY = p.y;
      ui.overCanvas = retOnCanvas(e.target);
      wui.ret.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
    });
    // 切回窗口：鼠标可能一直停在原处，提示一下准星在哪
    window.addEventListener('focus', () => {
      rx.want = true;
    });
    document.documentElement.addEventListener('mouseleave', () => {
      ui.mouseX = -1;
      ui.overCanvas = false;
      hideTip();
    });
    window.addEventListener('resize', () => {
      if (ui.isOpen) {
        if (ui.tab === 'inv' || ui.tab === 'stash' || ui.tab === 'char' || ui.tab === 'skills' || ui.tab === 'tree' || ui.card || ui.pop) render(); // 宽屏 / 窄屏 / 竖屏的排法和卡片位置跟着变
        hideTip();
        if (ui.tab === 'tree') treeApply(); // 名字字号跟着面板尺寸重算
      }
    });
  }

  G.ui = {
    init,
    wmBgState, // 测试用：世界地图底图的状态（载没载、在不在页面里）
    wmLayout, // 底图烘焙用：地点和区域底的位置
    wmFocusInfo: () => wmFocusInfo, // 测试用：wm-focus 上一次量到的（地点、卡片、没被盖住的那块）
    update,
    open,
    close,
    toggle,
    isOpen: () => ui.isOpen || ui.intro || menu.pause || menu.title || story.on, // 面板、开场卡片、暂停菜单、标题画面或开场故事开着：游戏暂停
    playStory,
    storyOn: () => story.on,
    addPrompt, // 互动提示：别的互动物以后也可以挂一张（见 updatePrompts 上面的说明）
    promptState, // 测试用：每张互动提示现在亮没亮、写的什么、在哪
    refresh,
    toast,
    toastReset,
    toastStats: () => ({ shown: toastStats.shown, keys: Object.assign({}, toastStats.keys), cur: toastCur ? toastCur.msg : '', queued: toastQueue.map((o) => o.msg) }),
    levelToast,
    passiveToast,
    ultReady,
    ultDeny,
    flaskDeny,
    flaskGain,
    encNote,
    encNotes: () => encHud.notes.slice(),
    // 测试用：忘掉「这次游戏已经提示过哪几种异兆的用法」
    encNoteReset() {
      for (const k in encHud.told) delete encHud.told[k];
      encHud.note = null;
      encHud.notes.length = 0;
    },
    saveBar: (kind) => saveBar(kind),
    saveBarKind: () => saveBarKind,
    hurt,
    showHelp,
    showIntro,
    pause: openPause, // 暂停菜单（没有面板开着时才打开，返回是否打开了）
    paused: () => menu.pause,
    showTitle,
    hideTitle, // 测试用：离开标题画面（不经「继续游戏」）
    titleReady,
    titleOn: () => menu.title,
    titleFrame,
    afterTitle: (f) => {
      menu.after = f;
    },
    openClass, // 职业选择子页（class-d2）：'new' / 'pick' / 'repick'
    classView: () => (menu.view === 'cls' && menu.cls ? { mode: menu.cls.mode, sel: menu.cls.sel, rec: menu.cls.rec } : null),
    loadingOff, // 「正在载入角色…」：main.js 在区域建好时揭开
    tipAt: (elx) => elx && elx.dataset && elx.dataset.tip && showTip(elx), // 触屏长按技能格（装填）出详情
    hideTip: () => hideTip(),
    onPickup,
    onSpark, // 加了火星（game.js G.addSpark）
    smithMeet, // 第一次跟铁匠说话：两句旁白（game.js）
    smithWander, // 路上碰到铁匠说话：一句（game.js 异兆 smith）
    narrBusy, // 某张旁白卡还在放 / 在排
    smithTabs, // 铁匠页签露不露（game.js 写了 save.smith 以后）
    feedWarn, // 拾取时的警告（game.js）
    salvNote, // 手动分解的结果（game.js）
    feedClear, // 清空拾取记录（测试用）
    msgLayout: () => msgLayout(true), // 测试用：马上按现在的样子重排一次
    msgLayoutInfo: () => ml.info,
    msgLife: (k) => (ui.msgLife = k > 0 ? k : 1), // 测试用：提示亮多久乘几倍（1 = 照旧） // 测试读：上次重排时各提示排在哪（touch：centre / lane）
    feedFit, // 现在最多几行（桌面 4；触屏 3，左边有按钮挡着时更少）
    bigToast,
    bigToastReset,
    verdict, // 换装评估（只读）：{ badge, score, empty, lines } | null
    questDone,
    // 测试读：追踪条现在显示的字、显不显示、排队中的完成提示
    narr: () => ({ on: !!nc.cur, id: nc.cur ? nc.cur.id : '', kind: nc.cur ? nc.cur.kind : '', who: nc.cur ? nc.who.textContent : '', out: !!(nc.cur && nc.cur.out), t: nc.cur ? nc.cur.t : 0, dur: nc.cur ? nc.cur.dur : 0, lines: nc.cur ? [nc.l1.textContent, nc.l2.textContent] : [], queued: nc.q.map((x) => x.id), held: nc.root.classList.contains('held') }),
    traderWake, // game.js：拾烬客醒来（story-pack）
    soulTalk, // game.js：听完安静的游魂（story-pack）
    narrSkip,
    quest: () => ({ on: !!qh.vis, k: qh.k.textContent, goal: qh.goal.textContent, how: qh.how.textContent, alt: qh.alt.textContent, done: qh.done ? qh.k.textContent : '', log: qh.log.slice(), queued: (qh.done ? [qh.done] : []).concat(qh.doneQ).map((d) => G.TF('主线 {n}/{total} 完成', { n: d.n, total: G.QUEST_N })) }),
    // 测试用：天赋盘回到「这次还没看过」（下次在触屏上打开按前沿放大一档）；treeFront() 读默认视口的结果
    treeViewReset: () => {
      ui.tv = undefined;
    },
    treeFront: () => {
      const svg = document.getElementById('tree-svg');
      return svg ? Object.assign({}, treeFront(svg), { tv: ui.tv }) : null;
    },
    // 测试用：把两条提示之间的间隔改成从现在起 ms 毫秒（0 = 下一轮就能出）
    hintsGap: (ms) => {
      coach.gapT = performance.now() + (ms || 0);
      coach.pollT = 0;
    },
    // 测试用（prog-curve）：「升级装备」提示现在会挑哪件（null = 不出）
    upgradePick: () => {
      const u = upgradePick();
      return u ? { uid: u.it.uid, cost: u.cost, d: u.d } : null;
    },
    // 测试用（lang-en 漏翻扫描）：每条新手提示现在的写法（含面板里那一句，触屏时已换成触屏说法），不显示、不记看过
    hintTexts: () => HINTS.map((h) => ({ id: h.id, calm: !!h.calm, html: touchText(h.html), panel: h.panel ? touchText(h.panel.html) : '' })),
    // 测试用：把某条提示摆到提示卡上看样子（不记看过、不碰存档；收起：coachPreview(null)）
    coachPreview: (id) => {
      const h = id && HINTS.find((x) => x.id === id);
      if (!h) {
        if (el.coach.dataset.preview) {
          el.coach.className = '';
          coach.gapT = 0;
        }
        delete el.coach.dataset.preview;
        return false;
      }
      // 正亮着的那条收掉（不算看过），摆着的时候不出别的
      coach.cur = null;
      coach.state = '';
      coach.gapT = performance.now() + 1e9;
      el.coachBody.innerHTML = touchText(h.html);
      el.coach.dataset.preview = h.id;
      el.coach.className = 'on';
      return true;
    },
    hints: () => ({ current: coach.cur ? coach.cur.id : null, state: coach.state, all: HINTS.map((h) => h.id), notes: HINTS.filter((h) => h.note).map((h) => h.id), veteran: coach.vet, minShow: coach.minT, visFor: coach.visT, shownFor: coach.t, on: hintsOn(), explicit: typeof G.save.opts.hints === 'boolean', gapLeft: Math.max(0, coach.gapT - performance.now()) }),
  };
})();
