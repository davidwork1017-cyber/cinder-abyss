'use strict';
// 静态数据：技能、辅助宝石、词缀、装备基底、通货、天赋盘、区域、怪物
(function () {
  const G = (window.G = {});

  // G.lang：'zh' | 'en'，由 index.html 头部的脚本定（?lang= 只管这一次 → localStorage 'cinder-abyss-lang' → 已有存档就中文 → 浏览器语言），不进存档。
  // G.lang：'zh' | 'en'，由 index.html 头部的脚本定（?lang= 只管这一次；否则 localStorage 'cinder-abyss-lang'；都没有就是 zh），不进存档。
  // zh 下 G.T / G.TF / G.list / G.itemName 都是原样返回（和没有这一层时逐字节一样）；en 时英文表（js/i18n/en-*.js）在本文件之前已经载入。
  //   G.T('背包')                         整句按中文原文查英文；查不到就原样返回并记一笔（G.i18n.miss）
  //   G.T('中', 'quality')                同一个中文有两种意思时带上下文：英文表里的键写成 '中@@quality'
  //   G.TF('需要 {n} 颗{cur}', { n, cur }) 拼出来的句子：模板本身就是键，{名字} 换成值。英文模板另有 {n|single|plural}（复数）、{v|x}（1 + v/100，写成 ×1.20）
  //   G.list(['a', 'b'])                  zh 用「、」连；en 写成 "a, b and c"
  //   G.itemName(item)                    物品名：存档里一直是中文；en 时按存档里的中文名现拼（见 js/i18n/en-items.js 开头；拼不出来时原样）
  //   G.baseName(item)                    底材名，同上
  (function i18n() {
    const lang = window.CA_LANG === 'en' ? 'en' : 'zh';
    G.lang = lang;
    const I = (G.i18n = { lang, miss: new Map(), dict: null, ui: true }); // ui：设置里的「语言」和标题画面的切换键，lang-launch 起所有人都有（留着给旧的检查读）
    const sub = (tpl, vars) => (vars ? tpl.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m)) : tpl);
    if (lang !== 'en') {
      G.T = (s) => s;
      G.TF = sub;
      G.list = (a) => a.join('、');
      G.itemName = (item) => item.name;
      G.baseName = (item) => item.baseName;
      return;
    }
    // 英文表：每个 js/i18n/en-*.js 往 window.CA_EN_PARTS 里推一份 { dict: { 中文原文: 英文 }, … }，这里合成一张
    // rules：按语言换的整套规则（比如触屏把「悬停」改写成「点」的那组正则），同名的几份接在一起
    const D = (I.dict = new Map()), R = (I.rules = {});
    for (const p of window.CA_EN_PARTS || []) {
      for (const k in p.dict || {}) D.set(k, p.dict[k]);
      for (const k in p.rules || {}) R[k] = (R[k] || []).concat(p.rules[k]);
    }
    const miss = (k) => I.miss.set(k, (I.miss.get(k) || 0) + 1);
    const look = (s, ctx) => {
      if (typeof s !== 'string' || !/[㐀-鿿　-〿！-～]/.test(s)) return s;
      const v = (ctx && D.get(s + '@@' + ctx)) || D.get(s);
      if (v === undefined) miss(ctx ? s + '@@' + ctx : s);
      return v === undefined ? s : v;
    };
    const num = (v) => parseFloat(String(v).replace(/[^\d.+-]/g, ''));
    // 英文模板：{k} 原样换；{k|one|other} 按数值选单复数（只写 one 时 other = one + 's'）；{k|x} 写成 ×(1 + v/100)，两位小数
    const subEn = (tpl, vars) =>
      tpl.replace(/\{(\w+)(?:\|([^}|]*)(?:\|([^}]*))?)?\}/g, (m, k, a, b) => {
        if (!vars || !Object.prototype.hasOwnProperty.call(vars, k)) return m;
        const v = vars[k];
        if (a === undefined) return String(v);
        if (a === 'x' && b === undefined) return '×' + (1 + num(v) / 100).toFixed(2);
        return Math.abs(num(v)) === 1 ? a : b === undefined ? a + 's' : b;
      });
    G.T = look;
    G.TF = (tpl, vars) => subEn(look(tpl), vars);
    G.list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
    // 物品名（lang-items）：存档里是中文，这里按带上下文的键拼英文（en-items.js 开头）。
    // 魔法物品先按现在的词缀表把中文名重拼一遍，和存档里的一样才换；旧存档里对不上的名字（改过名的词缀、别的写法）原样显示中文
    const nm = (zh, ctx) => {
      const v = D.get(zh + '@@' + ctx);
      if (v === undefined) miss(zh + '@@' + ctx);
      return v;
    };
    I.baseName = (item) => (typeof item.baseName === 'string' && nm(item.baseName, 'base')) || item.baseName;
    I.itemName = (item) => {
      const zh = item.name;
      if (typeof zh !== 'string') return zh;
      if (item.rarity === 3 || item.rarity === 4) return nm(zh, item.rarity === 4 ? 'relic' : 'unique') || zh;
      if (item.rarity === 2) {
        for (const a of G.RARE_A) {
          if (zh.indexOf(a) !== 0) continue;
          const ea = D.get(a + '@@rareA'), eb = D.get(zh.slice(a.length) + '@@rareB');
          if (ea !== undefined && eb !== undefined) return ea + ' ' + eb;
        }
        miss(zh + '@@rare');
        return zh;
      }
      const base = typeof item.baseName === 'string' ? nm(item.baseName, 'base') : undefined;
      if (base === undefined) return zh;
      if (zh === item.baseName) return base;
      if (item.rarity === 1 && Array.isArray(item.affixes)) {
        let pre = '', suf = '';
        for (const af of item.affixes) {
          const def = af && G.AFFIX_BY_ID[af.id];
          if (!def) continue;
          if (def.type === 'prefix') { if (!pre) pre = def.label; } else if (!suf) suf = def.label;
        }
        const re = (pre ? pre + '的' : '') + item.baseName + (suf ? '·' + suf : '');
        const ep = pre ? D.get(pre + '@@prefix') : '', es = suf ? D.get(suf + '@@suffix') : '';
        if (re === zh && ep !== undefined && es !== undefined) return (ep ? ep + ' ' : '') + base + (es ? ' ' + es : '');
      }
      miss(zh + '@@name');
      return zh;
    };
    G.itemName = (item) => I.itemName(item);
    G.baseName = (item) => I.baseName(item);
    // 静态数据整表换成英文（本文件末尾调用一次，在派生的拷贝之后，拷贝也一起换）：只换英文表里有的字符串；
    // skip(路径) 为真的不换——存档里认的物品名（基底名、词缀名、稀有名、烬铸 / 渊契名）一直留中文，显示时走 G.itemName
    I.walk = function (root, path, skip, seen) {
      seen = seen || new Set();
      if (!root || typeof root !== 'object' || seen.has(root)) return;
      seen.add(root);
      for (const k of Object.keys(root)) {
        const p = path ? path + '.' + k : k;
        if (skip && skip(p)) continue;
        const v = root[k];
        if (typeof v === 'string') {
          if (/[㐀-鿿]/.test(v)) {
            const e = D.get(p + '@@path') || D.get(v);
            if (e !== undefined) root[k] = e;
          }
        } else if (v && typeof v === 'object') I.walk(v, p, skip, seen);
      }
    };
  })();

  G.rand = (a, b) => a + Math.random() * (b - a);
  // 原地洗牌（Fisher–Yates，返回同一个数组）。不要用 arr.sort(() => Math.random() - 0.5)：比较函数前后矛盾时，排出来的结果取决于引擎的排序怎么走
  G.shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1)), t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  };
  G.randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
  G.pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  G.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  G.weighted = function (arr, wf) {
    let total = 0;
    for (const a of arr) total += wf(a);
    let r = Math.random() * total;
    for (const a of arr) {
      r -= wf(a);
      if (r <= 0) return a;
    }
    return arr[arr.length - 1];
  };

  // ---------- 画面随机数（fx-rng）----------
  // Math.random 只给模拟用：伤害、暴击、AI、掉落、词缀、刷怪、异兆、布局、计时。特效 / 画面上的随机（碎片、火花、贴花朝向、
  // 飘字的抖动、闪烁、待机动作的相位……）一律取 G.vr / G.vrand / G.vpick，不碰 Math.random：画质档、特效上限、姿势
  // 只改画面，玩法的随机序列不变（同一个种子 高 / 低 打出来一样）。
  // 按特效取种子：G.fxFn(名字, fn) 包过的特效每放一次，从（名字, 模拟第几步, 这一步里这个名字的第几个）起一路新的，
  // 特效里第 k 个零件拿到的数只看这三样，别的特效多取少取、帧快帧慢都挪不动它；特效之外（每帧的闪烁、调用处参数里的随机角）
  // 取这一步自己的一路（G.fxStep 每个模拟步开头起）。特效返回后接着走外面那一路，不管它里面取了几个。
  // 建外观期间（world.js 的 withVisualRandom / vfIso、G.vfx.quiet）Math.random 换成了按区域种子 / 自己的序列，
  // 这时 G.vr 照旧取 Math.random：布景的摆放和原来逐位相同（G.look 记着在不在里面）。
  let fxS = 0, fxTick = 0, fxN = 0, lookD = 0;
  const fxCnt = new Map();
  const fxMix = (a, b) => {
    let h = Math.imul((a ^ (a >>> 16)) >>> 0, 0x85ebca6b) ^ b;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  };
  const fxHash = (s) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  // mulberry32 一步
  const fxNext = () => {
    fxN++;
    fxS = (fxS + 0x6d2b79f5) | 0;
    let t = fxS;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  G.vr = () => (lookD ? Math.random() : fxNext());
  G.vrand = (a, b) => a + (lookD ? Math.random() : fxNext()) * (b - a);
  G.fxRand = (a, b) => a + fxNext() * (b - a); // 同 G.vrand，但建外观期间也不转给 Math.random（原来就有自己一路随机数的特效用）
  G.vpick = (arr) => arr[Math.floor((lookD ? Math.random() : fxNext()) * arr.length)];
  G.fxStep = () => {
    fxTick = (fxTick + 1) >>> 0;
    if (fxCnt.size) fxCnt.clear();
    fxS = fxMix(0x2545f491, fxTick);
  };
  G.fxFn = (name, fn) => {
    const id = fxHash(name);
    return function () {
      const s0 = fxS, k = fxCnt.get(id) || 0;
      fxCnt.set(id, k + 1);
      fxS = fxMix(fxMix(id, fxTick), k);
      try {
        return fn.apply(this, arguments);
      } finally {
        fxS = s0;
      }
    };
  };
  G.look = (on) => (lookD = Math.max(0, lookD + (on ? 1 : -1)));
  G.fxInfo = () => ({ tick: fxTick, n: fxN, look: lookD }); // 测试用：n = G.vr 一共取了几次（建外观期间转给 Math.random 的不算）

  // 混沌（chaos）：伤害提高 = 伤害提高 + 元素伤害提高（只算一次）+ 火焰 / 冰霜 / 闪电三项各自的提高 + 混沌伤害提高，
  // 总额外只吃 moreChaos，不吃「元素过载」的 moreElem（见 game.js 的 skillCtx）。混沌不是元素：G.ELEMS 里没有它
  G.TYPES = ['phys', 'fire', 'cold', 'light', 'chaos'];
  G.TYPE_NAME = { phys: '物理', fire: '火焰', cold: '冰霜', light: '闪电', chaos: '混沌' };
  G.TYPE_COLOR = { phys: '#e6dfd0', fire: '#ff8a3c', cold: '#86d8ff', light: '#ffe45e', chaos: '#ff6ad2' };
  G.TYPE_HEX = { phys: 0xe6dfd0, fire: 0xff7a2c, cold: 0x7fd4ff, light: 0xffe45e, chaos: 0xe0279f };
  G.CAP = { phys: 'Phys', fire: 'Fire', cold: 'Cold', light: 'Light', chaos: 'Chaos' };

  G.TAG_NAME = {
    attack: '攻击', spell: '法术', melee: '近战', projectile: '投射物', area: '范围',
    chaining: '连锁', phys: '物理', fire: '火焰', cold: '冰霜', light: '闪电', movement: '位移',
    minion: '召唤物', summon: '召唤', aura: '光环', weapon: '武器技', chaos: '混沌', duration: '持续', imbue: '装填',
  };

  // ---------- 武器伤害 ----------
  // 攻击技能（带 attack 标签）的伤害来自手里的武器：每一击 = 武器伤害 × 技能的武器倍率 wm × (1 + ATTACK_GEM_LVL × (宝石等级 − 1))，
  // 出手速度再乘上武器的攻击速度（有冷却的攻击技能——闪袭——攻速改为乘在每一击的伤害上，见 G.cdAps）。法术和召唤不看武器伤害。
  // 武器基础伤害 = 基底的 1 级伤害 × (1 + WEAPON_LVL × (物品等级 − 1))，再乘一个 0.9–1.1 的成色。
  // 攻击技能的成长几乎全在武器上（宝石等级只给一点点）：拿着当前区域物品等级的武器、宝石在成长下限时，
  // 两者相乘和改版前「宝石每级 +20%」的曲线贴得很近（角色 1–27 级都在 ±5% 以内）。起手的 1 级刃（8–12）× 裂石击 1.25 = 改版前的 10–15
  G.WEAPON_LVL = 0.12;
  // 武器伤害按物品等级一直线性成长到这么高（轮回层级 2 的物品等级到 48，层级 3 到 64；再往上不再提高）。
  // 改版前到 27 就封顶了：WEAPON_LVL_OLD_CAP 只用于修旧存档（见 game.js 的 fixItem）
  G.WEAPON_LVL_CAP = 80;
  G.WEAPON_LVL_OLD_CAP = 27;
  G.ATTACK_GEM_LVL = 0.012;
  G.FISTS = { min: 2, max: 4, aps: 1 }; // 空手

  // ---------- 远程武器：量表 ----------
  // 拿着枪械或弓时右键是这把武器的普攻（G.rangedWeapon()），R 被量表卡住：满了（max）才亮，放出去清零。
  // 热度（枪械）：开火时上涨（每种普攻的 heat / heatShot），最近 hitKeep 秒内没打中任何东西时只涨 miss 倍（对着空地预热很慢）；
  //   停火 hold 秒后每秒回落 decay（hold 够长：两群怪之间走过去、翻滚几下，热度不掉）。没有过热惩罚。
  // 专注（弓）：普攻的箭每命中一次 +hit，暴击 × crit，离你 farD 米以外命中 × far；一支箭最多算 cap 次命中（贯穿进怪堆不会一下灌满）；
  //   你每挨一下 −hurt；hold 秒没有命中后每秒回落 decay；增益生效期间不涨。按发积攒的量（专注、左轮的热度）除以出手速度倍率：射得快不等于 R 来得快。
  // 节奏（平衡机器人量过）：弓的增益 8 秒里专注不涨，一轮约 18–22 秒。
  // 枪械（gun-gauge，用户 2026-11-27「枪械的武器技好久才能用一次」）：原来 hold 1.5 / decay 6、每秒 6.5 热度，接近真实打法
  //   （走过去、每 4 秒翻滚一次、两群怪之间停 2–4 秒）时第一次 R 要打 17–47 秒、之后每 22–37 秒一次，喷枪 150 秒里只放得出 1–2 次。
  //   现在 hold 4 / decay 3、每秒 16 热度（左轮每发 5.5）：同样的打法第一次 R 约 7–9 秒、之后每 9–11 秒；对着木桩一直打每 6–7.5 秒一次。
  //   R 来得勤了，每一发的伤害相应调低（见三招的 basicSec / dur），「普攻 + R」的秒伤仍在规则 (a) 之内
  // 远距离：命中点离你 farMin 米以内不算远，到 farMax 米算满（鹰眼的额外伤害、rangeDmg 都按这个比例）
  G.RANGED = {
    max: 100,
    heat: { hold: 4, decay: 3, miss: 0.5, hitKeep: 1.0 },
    focus: { hit: 2.5, crit: 1.6, far: 1.5, farD: 8, cap: 3, hurt: 5, hold: 8, decay: 3 },
    farMin: 4, farMax: 14,
  };
  G.GAUGE_NAME = { heat: '热度', focus: '专注' };
  // 技能页上「武器普攻」卡的 id：辅助宝石镶在 save.sockets[G.BASIC_CARD] 里，换武器时不动（每种武器的普攻都用这张卡）
  G.BASIC_CARD = 'wbasic';
  // 旧存档里长弓（下标 5）的三个名字：读档时换成鹰眼长弓的同阶名字
  G.BOW_OLD_NAMES = ['榆木长弓', '筋角长弓', '渊鸣长弓'];
  // 冰弓（type 'emberbow'）第三阶原来叫「烬铸长弓」（和烬铸稀有度、烬铸左轮撞名，又带火味），改叫「凛晶长弓」。
  // 旧存档读档时按位置换成同阶的新名字（见 game.js 的 fixItem）；前两阶没改名，照抄
  G.EMBERBOW_OLD_NAMES = ['霜木长弓', '寒羽长弓', '烬铸长弓'];
  // ---------- 主动技能 ----------
  // 每个技能的打击手感：w 分量（0 轻 / 1 重 / 2 终结），kb 击退距离（世界单位，按怪物体重折算），
  // poise 每次命中削掉的架势。近战削得最多，法术次之。
  // 攻击技能没有自己的伤害区间：wm 是武器倍率（见上面的「武器伤害」），法术 / 召唤照旧用 dmg
  G.SKILLS = {
    // 裂石击（cleave）已删除：近战的三段连击改成每种武器右键的武器普攻（见下面的「武器普攻」）。
    // 旧存档里学过的裂石击读档时退成一颗同等级的无铭技能宝石（见 game.js 的 sanitize），连击的机制（combo）留给武器普攻用。
    ember: {
      name: '掷焰', icon: '焰', color: '#ff8a3c', tags: ['spell', 'projectile', 'area', 'fire'], kind: 'proj',
      dmg: { fire: [11, 17] }, time: 0.5, mana: 6, cd: 0, speed: 22, explode: 1.9, projR: 0.32, w: 0, kb: 0.45, poise: 10,
      desc: '掷出火团，命中后小范围爆炸。',
    },
    blade: {
      name: '飞刃', icon: '刃', color: '#cfd6e6', tags: ['attack', 'projectile', 'phys'], kind: 'proj',
      wm: 1.0, time: 0.36, mana: 4, cd: 0, speed: 28, pierce: 2, projR: 0.28, w: 0, kb: 0.35, poise: 8,
      desc: '掷出旋转利刃，穿透 2 个敌人。',
    },
    // 光环：放在技能栏任意一格上就常驻生效，不用按键。reserve 保留最大魔力的百分比（乘上所镶辅助的消耗倍率：节流降低，迅捷 / 扩域等抬高）；
    // time 是两次脉冲的间隔（受出手速度与迅捷影响），每次脉冲对 radius 以内（吃范围加成）的所有敌人造成一小下冰霜伤害。
    // 伤害本身很低，主要价值是不断累积冰霜异常值
    nova: {
      name: '霜环', icon: '霜', color: '#86d8ff', tags: ['spell', 'area', 'cold', 'aura'], kind: 'aura',
      dmg: { cold: [3.2, 4.8] }, time: 0.5, mana: 0, reserve: 18, cd: 0, radius: 4.5, w: 0, kb: 0, poise: 0, // 保留 25 → 18（用户定：三个光环一起约 63%，见 G.auraFits）
      desc: '光环：身边一圈寒气定时冻伤所有敌人。伤害低，但一直累积冰霜异常值，让敌人冰缓、冻结。',
    },
    // 雷塔（storm-tower，2026-11-30 用户：雷系两个技能太像，链雷改成召唤雷塔；id 留着 arc，存档不动）。
    //   在准星处（最远 range，落在可走的地面上）立起一座雷塔，活 tower.dur 秒（deploy：按键就是施放）。只能有 cap = 1 座，再放替换旧的。
    //   每 rate 秒（吃出手速度和迅捷）蓄满一次（最后 tower.charge 秒塔顶的晶体亮起来，提示要打了），朝 reach 米内（看得见的）离塔最近的敌人劈一道雷，
    //   再连锁 chain 次（每跳最远 tower.jump 米）；每第 heavy.every 道是重雷（heavy.k 倍，蓄的最后 heavy.charge 秒整个晶体亮满）；ailment：额外的闪电异常值累积。
    //   用户（看图后）：「攻击频率太低」→ 每 2 秒一道改成每秒一道、每道伤害 ×0.375、每第 3 道 ×2（3 秒里 0.375 + 0.375 + 0.75 = 原来的 1.5 道，秒伤和异常累积不变）
    //   tower-star（2026-12-12 用户「雷塔给引星人吧，不要给召唤了」）：只给引星人；不再是召唤物，是法术图腾：伤害按法术算（法术 / 闪电 / 元素加成、法术辅助），
    //   没有生命、不挨打、不嘲讽，不算召唤物数量。回响镶不上（再放一次只会替换刚立的塔）
    arc: {
      name: '雷塔', icon: '塔', color: '#ffe45e', tags: ['spell', 'chaining', 'light', 'duration'], kind: 'chain', deploy: true, noSup: ['echo'],
      // tower-star 定数（引星人同装备，规则 (a)）：塔和主力法术同时打，所以按「副手技能」定——单放和陨火 / 坠凌一档，掷焰 + 雷塔不超过掷焰 + 别的副手的 1.2 倍
      dmg: { light: [8.9, 20.7] }, time: 0.5, mana: 18, cd: 0, range: 12,
      cap: 1, rate: 1.0, reach: 9, chain: 3, ailment: 60, w: 1, kb: 0.4, poise: 14, // cap 固定 1：绵延只让它活得久，不加上限
      tower: { dur: 12, charge: 0.3, jump: 6, heavy: { every: 3, k: 2, charge: 0.7 } },
      desc: '在准星处立起一座雷塔，持续 12 秒，每秒劈下一道雷，连锁 3 次；每第 3 道是重雷，伤害翻倍。大幅累积闪电异常值。',
      alt: '只能有 1 座，再放替换旧的。雷塔不会挨打，敌人也不会去打它。施法速度越快，雷劈得越勤。',
    },
    meteor: {
      name: '陨火', icon: '陨', color: '#ff5a2c', tags: ['spell', 'area', 'fire'], kind: 'meteor',
      // 冷却 + 延迟落地（会被走开躲掉）：每一次的伤害要明显高过主力技能，穿插着放才划算
      dmg: { fire: [56, 78] }, time: 0.6, mana: 22, cd: 5, radius: 3.6, delay: 0.75, range: 15, w: 2, kb: 2.4, poise: 45,
      desc: '在准星处召下陨石，稍后落地，火焰伤害很高。',
    },
    blink: {
      name: '闪袭', icon: '闪', color: '#c7a6ff', tags: ['attack', 'melee', 'area', 'phys', 'movement'], kind: 'blink',
      // 有冷却：每一下的伤害按「穿插在主力技能之间」来定，单独按冷却循环打不过主力技能
      wm: 3.6, time: 0.2, mana: 10, cd: 3.5, radius: 3.0, range: 10, w: 2, kb: 1.8, poise: 30, stop: 80,
      desc: '瞬移到准星处，重砸落点周围的敌人。',
    },
    whirl: {
      name: '旋风斩', icon: '旋', color: '#e8c9a0', tags: ['attack', 'melee', 'area', 'phys'], kind: 'spin',
      // 持续施放：按住时原地旋转，每 time 秒（受出手速度影响）对身边一圈造成一次伤害、扣一次魔力。
      // radius 半径；move 旋转中的移动速度倍率；kb 击退（顺着旋转方向带一下，不把敌人推出圈外）；stop 每跳的顿帧毫秒数
      wm: 0.8, time: 0.3, mana: 2, cd: 0, radius: 3.0, move: 0.6, w: 0, kb: 0.18, poise: 6, stop: 12,
      desc: '按住旋转，斩击身边一圈敌人，每下耗少量魔力。松手、翻滚或施放别的技能即停。', alt: '旋转时可以慢慢走动。',
    },
    shadestep: {
      name: '影步连斩', icon: '影', color: '#9fb4ff', tags: ['attack', 'melee', 'area', 'phys', 'movement'], kind: 'flicker',
      // 持续施放：按住时自动瞬移到身边 range 以内（走得过去的）敌人旁边斩一刀，再闪向下一个。
      // 每 time 秒一刀（受出手速度影响），每刀扣一次魔力；radius 是每一刀波及目标周围的半径（吃范围加成），splash 波及到的吃几成伤害；
      // lead 闪现到落地出刀之间的秒数（第一刀 / 之后每一刀），闪现期间无敌，出刀那一刻不无敌；stop 每刀的顿帧毫秒数
      wm: 0.6, time: 0.18, mana: 2, cd: 0, range: 8, radius: 1.6, splash: 0.8, lead: [0.08, 0.1], move: 0, w: 0, kb: 0.25, poise: 9, stop: 25,
      // 层数（hunt-tune）：最多 max 层，每刀耗 1 层，砍目标的那一下暴击就不耗；普攻每打中一下 +hit 层，另外每 every 秒 +1 层；进区域、重生时是满的。
      // resume：普攻键也按着时攒到几层再自动接着闪（一套双匕连招正好 4 下）
      stack: { max: 8, hit: 1, every: 2, resume: 4 },
      desc: '按住自动闪到附近敌人身边斩击，逐个连闪，波及目标身边的敌人。最多 8 层，普攻命中和时间都能攒；每刀耗 1 层，暴击不耗。', alt: '普攻每打中一下攒 1 层，另外每 2 秒攒 1 层；暴击只看闪过去砍的那个敌人。普攻键也按着时，攒到 4 层再接着闪。闪现瞬间无敌，落地出刀时不无敌；遇到破绽敌人直接处决。优先砍准星附近、这一轮还没砍过的敌人；身边被波及的吃 80% 伤害。每刀消耗少量魔力。',
    },
    // 召唤：按键开关自动召唤（在玩家身边补到上限），Shift + 按键在准星处（最远 range，落在可走的地面上）手动唤起召唤物。召唤物在玩家自己的伤害属性里只吃不分类型的「伤害提高」（incAll，见 game.js 的 G.MINION_INC_ALL），
    // 其余按宝石等级、「召唤物」类属性（minionDmg / minionLife / minionSpeed / minionCap）和镶在这个技能上的辅助宝石成长。
    // dmg：召唤物每一击的基础伤害；life：基础生命；rate：两次出手的间隔（秒）；cap：数量上限；
    // reach：近战够得着的距离（到目标边缘）；cleave / arc：仆从横斩额外带到的敌人数与扇面角度；move：移动速度；dr：自带的伤害减免（%）；kb / poise / w：每一击的击退、削架势、分量
    thrall: {
      name: '烬骸仆从', icon: '骸', color: '#4fe3c8', tags: ['spell', 'minion', 'summon', 'phys'], kind: 'summon', minion: 'thrall',
      dmg: { phys: [11, 15] }, time: 0.6, mana: 12, cd: 0, range: 6,
      cap: 3, life: 54, rate: 0.8, reach: 0.9, move: 7.4, dr: 0, w: 0, kb: 0.1, poise: 3,
      cleave: 4, arc: 160, // 横斩：身前 160° 扇面里贴着的敌人再带到至多 4 个
      inherit: 1, // 继承武器伤害 / 装备生命时的系数（见 game.js 的 G.minionInherit）
      hold: 2, // 同时最多牵制 2 只小怪（守像 4 只）；被围满后其余的怪会去找玩家
      desc: '召唤烬骸仆从：迅捷的骸骨剑士，横斩身前的敌人，优先攻击你最近打中的目标。上限 3 具。', alt: '手动召唤时数量已满，替换受伤最重的那具。',
    },
    colossus: {
      name: '石誓守像', icon: '像', color: '#c9a86a', tags: ['spell', 'minion', 'summon', 'phys', 'area'], kind: 'summon', minion: 'colossus',
      dmg: { phys: [24, 36] }, time: 1.0, mana: 30, cd: 6, range: 6,
      cap: 1, life: 220, rate: 2.5, reach: 1.6, move: 4.4, dr: 25, w: 1, kb: 1.1, poise: 9,
      radius: 3.2, // 砸地半径（受扩域影响）
      inherit: 2.4, // 出手慢、一击重：继承的武器伤害与装备生命按 2.4 倍计
      hold: 4,
      // 首领被嘲讽的秒数原来是 0.8：首领几乎从不看守像一眼，招式全砸在玩家（站在后排的召唤师）身上，召唤师打首领反倒最容易死。
      // 和小怪一样 3 秒之后，首领每 7 秒里有 3 秒冲着守像去（招式照放，只是对准守像）
      taunt: { cd: 7, r: 6, dur: 3, boss: 3 }, // 嘲讽：冷却、半径、小怪被嘲讽的秒数、首领被嘲讽的秒数
      desc: '立起石誓守像：定时砸地伤害一圈敌人，不时嘲讽周围的敌人（含首领）。只能有 1 尊。', alt: '手动召唤时，已有的那尊在新位置重铸。',
    },
    // 焚骨祭司：法师召唤物。站在前排身后 keep 米左右（离玩家不超过 CHASE 的范围），每 rate 秒朝怪最密的地方掷一枚焚骨火弹（cast：射程，到目标边缘），
    // 火弹飞行 speed、碰到敌人或到达落点在 explode 半径内炸开（吃扩域）。每个被炸到的敌人给它攒 1 点焰蓄（一弹最多 charge.per），
    // 攒满 charge.max 放一次大招：目标身边（meteor.r 内）至少 meteor.min 个敌人时召下「坠焰」（延迟 meteor.delay 后落在最密处，半径 meteor.radius、mult 倍一击），
    // 否则对目标（首领 / 精英 / 集火目标优先）引导「灼链」：dur 秒、每 tick 秒一跳、每跳 mult 倍。
    // 身子骨很脆：没有减伤、生命很低；敌人贴到 flee 米以内时先往玩家那边退开再施法。
    // 数量上限只吃镶在它身上的「群聚」，不吃天赋 / 护符的「仆从数量」。继承武器伤害时，施法武器（杖 / 短杖 / 魂幡）按 casterInherit 倍计
    pyre: {
      name: '焚骨祭司', icon: '焚', color: '#ff9a4a', tags: ['spell', 'minion', 'summon', 'fire', 'projectile', 'area'], kind: 'summon', minion: 'pyre',
      dmg: { fire: [10, 15] }, time: 0.8, mana: 22, cd: 0, range: 6,
      cap: 2, life: 30, rate: 1.3, reach: 10, keep: 7, flee: 3.2, move: 6.6, dr: 0, w: 0, kb: 0.6, poise: 6, ailment: 20,
      speed: 17, explode: 2.1,
      charge: { per: 3, max: 7 },
      meteor: { min: 3, r: 3.4, radius: 3.4, delay: 0.85, mult: 3.2, kb: 2.2, poise: 22, w: 2 },
      beam: { dur: 2.2, tick: 0.2, mult: 0.42, poise: 3 },
      inherit: 1, casterInherit: 2.2,
      hold: 1,
      desc: '召唤焚骨祭司：在后排朝怪最密处掷火弹，攒满焰蓄放大招。很脆。上限 2 位，只有镶在它身上的群聚能多唤一位。', alt: '敌人贴近会退开。每炸到一个敌人攒一点焰蓄。大招：怪多时召坠焰砸向最密的一团，单个强敌（首领、精英、你的集火目标）用灼链持续灼烧。天赋与装备的仆从数量不加祭司。拿着杖、短杖或魂幡时继承的武器伤害更多。',
    },

    // ---------- 混沌技能（混沌流） ----------
    // 混沌吃三种元素伤害提高的总和，基础伤害按同类元素技能的 0.75 倍定：专门堆混沌的角色在 20 / 40 级和堆单一元素的角色秒伤持平。
    // 前期（宝石等级 15 以内）装备还堆不出三份元素加成：chaosEarly 的技能按 G.chaosEarlyK 再乘一点，1 级相当于 0.95 倍，到 15 级收回 0.75 倍
    // 黑洞：在准星处（最远 range，撞墙截在墙前）撕开 dur 秒的黑洞，每 tick 秒对 radius 以内的敌人造成一跳伤害；
    //   pullR × radius 以内的敌人被往中心拽：速度 pull × (0.6 + 0.4 × 越靠近中心越快) / √体重，首领固定 bossPull，离中心 core 以内不再拽。
    //   持续 = 冷却（6 秒，一跳 0.5 秒）：不加冷却缩短、持续延长时场上只有一个，伤害按「每次施放 dur / tick 跳 × 每秒施放次数」算。
    //   你自己的黑洞最多 2 个同时在场（第三个顶掉最老的），重叠时各跳各的；渊口不叠在黑洞上（刚吃过任何黑洞 / 渊口跳的敌人，渊口跳过它）。
    //   每跳最多伤到离洞心最近的 cap 个（怪聚成一团时不再每只都吃满；渊口不封顶）。持续类法术：回响镶不上
    blackhole: {
      name: '黑洞', icon: '洞', color: '#ff6ad2', tags: ['spell', 'area', 'chaos', 'duration'], kind: 'hole', noSup: ['echo'],
      dmg: { chaos: [4.9, 7.3] }, chaosEarly: true, time: 0.5, mana: 20, cd: 6, range: 14, // class-quickwins Q7：3.9–5.8 → 4.9–7.3（+25%）
      radius: 3.2, pullR: 1.35, dur: 6, tick: 0.5, pull: 4.5, bossPull: 0.5, core: 0.7,
      w: 0, kb: 0, poise: 2, useMult: 12, cap: 13,
      desc: '在准星处撕开黑洞 6 秒，把周围敌人拽向中心并持续造成混沌伤害，每跳最多伤到最近的 13 个敌人。越轻拽得越狠，首领几乎拽不动。',
      alt: '「最近」按离黑洞中心的距离算，散开的怪和单体不受这个上限影响。最多同时存在 2 个黑洞，多了顶掉最老的；渊口不叠在黑洞上。',
    },
    // 黑旋风（第三轮改）：每次施放放出 count 团又快又小的漩涡（多重投射再加），扇形每团隔 spread°，路线带一点随机的摆动（wander 弧度 / 秒）。
    //   碰到敌人就吸附 latch.t 秒（贴着它不走），期间把 latch.r 以内的小怪往漩涡拽（latch.pull / √体重，首领只挪 latch.bossPull），松开后接着飞。
    //   半径 radius 以内的敌人每 tick 秒挨一跳；撞上真墙 / 悬崖按法线反弹（最多 bounce 次，再撞就散），寿命 life 秒。
    //   上限：同一次施放对同一个敌人每 tick 秒最多一跳；被这次施放吸附过的敌人一共最多 cap 跳，只是被拽过来、卷到的最多 splashCap 跳，首领 bossCap 跳；每团最多吸附 latch.max 次，同一个敌人 latch.again 秒内不再吸。
    //   贯穿：前 N 个敌人不吸附，直接穿过（照样挨跳）；连锁：每次松开后拐向 hop.r 米内这一团还没吸过的最近敌人（每拐一次消耗 1 次）
    vortex: {
      name: '黑旋风', icon: '涡', color: '#ff6ad2', tags: ['spell', 'projectile', 'area', 'chaos', 'duration'], kind: 'vortex',
      // cd 1 秒（用户定：没有冷却太强）：一秒最多放一次，伤害不补，空出来的时间穿插别的技能
      dmg: { chaos: [3.1, 4.85] }, chaosEarly: true, time: 0.55, mana: 9, cd: 1,
      count: 3, speed: 14, life: 2.2, radius: 0.9, spread: 13, wander: 1.6,
      latch: { t: 0.4, r: 2.4, pull: 4.5, bossPull: 0.3, max: 3, again: 0.8 },
      bounce: 4, tick: 0.2, cap: 3, splashCap: 2, bossCap: 4, hop: { r: 7 },
      // useMult：单体小怪每次施放实测平均 2.9 跳（chaos-tools/fx-hits.mjs，5 个种子共 112 次）；每跳伤害按「平均每跳 × 跳数」和第二轮的 4.6 × 2.5 相同定
      w: 0, kb: 0, poise: 3, useMult: 2.9,
      desc: '放出三团小黑旋风：贴在敌人身上一会儿，把周围小怪拽来一起绞，持续造成混沌伤害；撞墙反弹。',
    },
    // 黑焰：光环（buff：不脉冲、自己不造成伤害）。你和召唤物的每一击额外造成 F% 的混沌伤害，
    //   F = min(cap, k0 + k1 × (技能等级 − 1)) × (1 + 黑焰效果%)，技能等级 = round(角色等级 × 0.75)：角色 40 级约 13%，49 级（技能 37）封顶 15%（蚀印同样 49 级封顶）；和注入一样按加成之后、暴击之前的伤害折算（相加，不再吃混沌加成）。
    //   爆燃 / 电弧这类触发伤害与霜环的脉冲不带黑焰。
    blackflame: {
      name: '黑焰', icon: '冥', color: '#e04cc0', tags: ['spell', 'aura', 'chaos'], kind: 'aura', buff: true,
      mana: 0, reserve: 25, cd: 0, time: 1, w: 0, kb: 0, poise: 0, // 保留 35 → 25（同上）
      flame: { k0: 6, k1: 0.25, cap: 15 },
      desc: '光环：你和召唤物的每一击都带上黑焰，按这一击的一定比例追加混沌伤害。',
    },

    // ---------- 第一批新技能（skill-expand；设计稿 game-workspace/tasks/skill-expand/design-note.md） ----------
    // 对等口径：宝石 20 级、不镶辅助。主力法术对掷焰 / 链雷（单体每秒 134），冷却法术对陨火（穿插着放每秒 57），
    // 远程攻击对飞刃（2.78 倍武器伤害 / 秒），近战对旋风斩（2.67）。刻式留到第二批（见 smoke「刻式：每个技能宝石都有」的例外表）
    // 冰脊：朝准星方向从地面逐段刺出一排冰棱（len × width 的直线，撞墙截断）。seg 段、每段间隔 segT 秒；同一次施放每个敌人只吃一下。
    //   不算投射物：多重 / 贯穿 / 连锁 / 远劲都镶不上（标签上没有 projectile）
    frostline: {
      name: '冰脊', icon: '脊', color: '#9fdcff', tags: ['spell', 'area', 'cold'], kind: 'line',
      // len 9 → 8、width 1.4 → 1.2（编排者定：16 只的密集怪群里原来是链雷的 1.24 倍，要收到 1.2 倍以内、单体不变。
      //   实测宽度几乎不影响（窄到 0.9 米还是 1.23 倍），长度 8 米 = 0.99 倍、单体照旧）
      dmg: { cold: [13, 19] }, time: 0.6, mana: 8, cd: 0, len: 8, width: 1.2, seg: 6, segT: 0.04, w: 0, kb: 0.3, poise: 8,
      desc: '从地面朝准星刺出一排冰棱，长 8 米，打中沿线所有敌人。', alt: '冰棱由近到远依次刺出，被墙挡住就停。不算投射物，多重投射、贯穿镶不上。',
    },
    // 坠凌：准星处（最远 range，墙前截住）dur 秒里每 tick 秒落一根冰凌（落下要 fall 秒），砸中落点 hitR 内的敌人。
    //   每 5 根里有 2 根（scatter 里的序号）随便落在圈里，其余优先砸向被砸得少的敌人：单体平均约 useMult 根（smoke 按固定种子量过），怪堆里分摊开。
    //   绵延按 durK 多落几根；回响镶不上（两场冰凌雨叠在一起不好调）。ailment：额外的异常累积速度（%），冻小怪靠它
    //   dur-tune（用户：持续技能太短、三秒按一次很累）：2.5 秒 / 冷却 4 / 每 0.25 秒一根（10 根）→ 6 秒 / 冷却 6 / 每 0.4 秒一根（15 根）。
    //   冷却 = 持续，一场接一场不断档；每秒 2.5 根、每根伤害不变（秒伤不变），魔力 18 → 27（每根 1.8 不变）。useMult 7.5 → 11.25（按根数 ×1.5）。
    //   max：同时最多几场（第 3 场顶掉最老的那场剩下的冰凌）；绵延、储能、节流叠在一起时才会有两场，绵延不加这个上限
    icefall: {
      name: '坠凌', icon: '凌', color: '#bfe6ff', tags: ['spell', 'area', 'cold', 'duration'], kind: 'rain', noSup: ['echo'],
      dmg: { cold: [6.4, 9.7] }, time: 0.55, mana: 24, cd: 6, range: 14, radius: 3.4, dur: 6, tick: 0.4, hitR: 1.2, fall: 0.24, delay: 0.2, max: 2, // class-quickwins Q7：5.6–8.4 → 6.4–9.7（+15%），魔力 27 → 24
      scatter: [1, 3], ailment: 40, w: 0, kb: 0.15, poise: 4, useMult: 11.25, // useMult：秒伤实验（固定种子、宝石 20 级）单体平均 7.5–7.8 根（10 根时），按根数折算
      desc: '在准星处落下 6 秒冰凌，共 15 根，优先砸向敌人，大幅累积冰霜异常值。', alt: '每根打中落点 1.2 米内的敌人。冷却 6 秒，正好接上下一场。绵延延长时间，多落几根。回响镶不上。首领不会被冻结。',
    },
    // 迸电：以自身为中心的一圈电击（半径 radius，吃范围加成），不穿墙，最多打最近的 maxHit 个（扩域不加个数）。贴身才打得到，单体每秒伤害比远程主力法术高约 7%。
    //   maxHit：8 只的怪群实测（编排者定：贴身技能怪群秒伤最多约为现有最好的清群技能的 1.25 倍，按 1.2 倍收）——不设上限时是链雷的 2.3 倍，4 个约 1.2 倍
    discharge: {
      name: '迸电', icon: '迸', color: '#ffe45e', tags: ['spell', 'area', 'light'], kind: 'burst',
      dmg: { light: [4, 23] }, time: 0.45, mana: 9, cd: 0, radius: 3.2, maxHit: 4, ailment: 30, w: 0, kb: 0.5, poise: 8,
      desc: '电击身边 3.2 米内最近的 4 个敌人，大幅累积闪电异常值。', alt: '要贴近才打得到，所以单体伤害比远程法术略高。扩域只加半径，不加个数。正在感电的敌人被打中时照常放出电弧。',
    },
    // 引雷：持续施放（hold）。按住时每 time 秒（吃出手速度）朝准星附近 range 内的敌人放一道电流，再连锁 chain 次（连锁辅助照加）。
    //   ramp：一直引着（每一跳都接在敌人身上），伤害每秒 +perSec%，最多 +max%（按时间算，迅捷不会让它叠得更快）；换目标不丢；
    //   你走动（两跳之间挪开 moveTol 米以上）、停手 / 换技能、或 keep 秒没接上敌人就清零。没有冷却、不是光环：储能、盛环本来就镶不上；回响镶不上
    tether: {
      name: '引雷', icon: '引', color: '#fff07a', tags: ['spell', 'chaining', 'light'], kind: 'tether', hold: true, noSup: ['echo'],
      dmg: { light: [1, 6.2] }, time: 0.2, mana: 2, cd: 0, range: 12, chain: 2, move: 0.4, w: 0, kb: 0.05, poise: 2,
      ramp: { perSec: 40, max: 80, keep: 0.5, moveTol: 0.12 }, useMult: 1.6,
      desc: '按住牵出电流，每秒 5 跳，连到另外 2 个敌人；站定引满 2 秒，伤害最高 +80%。',
      alt: '电流接在准星附近的敌人身上，换目标不丢加成。走动、停手或 0.5 秒没接上敌人都会清空加成。引的时候走得慢，每跳消耗少量魔力。松手、翻滚或施放别的技能即停。',
    },
    // 散钉：扇形甩出 count 枚铁钉（多重投射再加；每枚隔 spread°），飞 life 秒（约 8 米）。
    //   hitCap：同一次施放对同一个敌人最多中几枚（贴脸的霰弹；中满的敌人后面的钉子直接穿过去，打后面的）；每枚都击退、削架势。连锁镶不上。useMult：技能卡 / 秒伤按贴近时中 3 枚算
    nails: {
      name: '散钉', icon: '钉', color: '#b9c0cc', tags: ['attack', 'projectile', 'phys'], kind: 'proj', noSup: ['chain'],
      wm: 0.66, gunSec: 0.225, time: 0.5, mana: 5, cd: 0, count: 7, spread: 8, speed: 30, life: 0.27, projR: 0.22, pierce: 0, hitCap: 3, useMult: 3, w: 0, kb: 0.3, poise: 6, vk: 'nail', bclip: 'nails', // vk：细长的钢钉（world.js PF_DRAW.nail）
      desc: '扇形掷出 7 枚铁钉，射程 8 米，贴近时最多 3 枚打中同一个敌人。', alt: '拿枪时从枪口打出去，一枚的伤害按这把枪右键连射 0.225 秒算。每枚都会击退、削架势。多重投射加钉子、扇面变宽，单体上限不变。',
    },
    // 放血：身前 arc° 的交叉两刀（一次结算），bleed：让敌人流血，4 秒内再受到这一击物理伤害的 bleed%（规则见 G.BLEED）
    rend: {
      name: '放血', icon: '血', color: '#c8564c', tags: ['attack', 'melee', 'area', 'phys'], kind: 'melee',
      wm: 1.4, time: 0.55, mana: 7, cd: 0, bleed: 80, w: 0, kb: 0.4, poise: 12, stop: 40, // class-quickwins Q7：wm 0.9 → 1.4（同装备单体 0.69 → 约 0.85 倍最强，进规则 (a)）
      st: { shape: 'arc', range: 2.8, arc: 140, mult: 1, dir: 1, cross: true, w: 0, stop: 40, kb: 0.4, poise: 12 },
      desc: '交叉两刀砍向身前，让敌人流血：4 秒内再受到这一击物理伤害的 80%。',
      alt: '每个敌人最多 6 层流血，满了顶掉最弱的一层。流血不算命中，不触发感电电弧、汲生、震慑。物理伤害不受抗性影响。',
    },

    // ---------- 特殊弹（class-d2b1，炉匠，只能装在枪上）：kind 'round'，round 是弹种 ----------
    // 从手里的枪打出去：一份伤害 = 这把枪的右键普攻连射 basicSec 秒（同熔光炮台的 basicOf 折算：普攻的 wm × 发数，装备附加伤害 × 普攻的 addEff × 发数），
    // 全部转成弹本身的元素（elem）。弹的形状跟枪走（G.ROUND_GUN）：机炮连发 3 枚各 ×0.4、左轮一发 ×1.1（可以边走边打）、喷枪近程扇面 3 枚各 ×0.4（射程 ×0.6），
    // 三种枪一次施放的总伤害一样。每发加的热度 = 这把枪开火 basicSec 秒的热度 × 这一枚的倍率，打中算「最近打中过」，照样喂 R。
    // 没拿着枪时（只有没有职业的存档放得出来）按左轮的形状、用 wm 乘手里武器的伤害。useMult：一次施放对单体的倍率总和（以一份为 1）
    // ---------- 装填（imbue，2026-11-25 用户反馈 + dev-48：原来的铁水弹 / 雷楔 / 霜霰弹改成装填，宝石 id 不变）----------
    // 开关：按一下装上，再按一下卸下，装另一种就换过去（同一时间只有一种，见 G.imbueSet）。装着时保留 reserve% 最大魔力（和光环走同一条保留，G.reservePct）。
    // 切换要 time 秒出手，之后所有装填锁 lock 秒（不能见一只怪换一种元素）。
    // 装着时你打出的每一枚物理投射物（枪 / 弓的普攻、散钉、飞刃、跳射、反冲弹、乱射……，见 G.imbueFits）都带上这种元素：
    //   add：额外造成这一击（暴击前）add% 的元素伤害（和注入同一条 ctx.extra），每级 +addLv，ailment：这一枚的异常值累积提高；
    //   各自的效果见下（触发都有上限：同一次出手（散钉 5 枚 / 多重投射算一次出手）、同一个敌人、每秒）
    // imbue-merge（2026-12-12 用户：「装填技能是不是没必要一个元素一个，一个就行了，通过刻式来换元素」）：三个装填并成一个「装填」，
    // 元素由刻式选：原式（o）铁水 / A 雷楔 / B 霜霰（见 G.VARIANTS.imbue），数值就是原来三个装填各自的原式。老存档的迁移见 game.js「装填合并」
    imbue: {
      name: '装填', vname: '铁水', icon: '铁', color: '#ff7a3a', tags: ['imbue', 'fire'], kind: 'imbue', elem: 'fire', clsOnly: true, full: '铁水装填',
      mana: 0, reserve: 15, cd: 0, time: 0.3, lock: 1, w: 0, kb: 0, poise: 0,
      // splash：装填的投射物打死敌人时，在它身上炸开一小摊铁水（半径 r，k 份这一枚的伤害，全部火焰）；每次出手最多 1 摊，每秒最多 perSec 摊；铁水炸死的不再炸
      // wedge（雷楔）：每一击在敌人身上钉一枚雷楔（同一次出手对同一个敌人只钉 1 枚），钉满 n 枚当场放电：它挨 zap × 这几枚的伤害之和（闪电），
      //   再连到 r 米内最近的 chain 个敌人（各 chainK 份），然后清零；keep 秒没再钉就散掉
      // chilled（霜霰）：打中正被冰缓 / 冻住的敌人，这一击的伤害 ×(1 + chilled%)；shard：穿过或打死敌人时，从它背后炸出 arc° × len 米的冰屑（各 k 份），
      //   每次出手最多 1 次，每秒最多 perSec 次
      imbue: { add: 11, addLv: 0.27, ailment: 15, splash: { r: 1.6, k: 0.9, perSec: 3 } },
      // 原式就是铁水：说明写铁水的（刻式那一行列出三种元素）
      desc: '开关：装上后，你的子弹、钉子都附带火焰伤害，容易点燃；打死敌人时炸开一小摊铁水（半径 1.6 米）。保留 15% 魔力。',
      alt: '铁水造成那一枚 90% 的火焰伤害。一次出手最多炸 1 摊，每秒最多 3 摊，铁水炸死的不再炸。装上后 1 秒内不能卸下。',
      // 元素在技能页的刻式里换（G.VARIANTS.imbue）：第一次免费，之后按刻式的价付火星
    },
    recoil: {
      name: '反冲弹', icon: '冲', color: '#e0c8a0', tags: ['attack', 'projectile', 'phys', 'movement'], kind: 'round', round: 'recoil', elem: 'phys', clsOnly: true, noSup: ['chain'], bclip: 'shotgun',
      wm: 1.0, basicSec: 0.36, time: 0.5, mana: 8, cd: 3, range: 9, w: 2, kb: 0.5, poise: 45, stop: 60,
      // recoil-shotgun（2026-12-12 用户：「反冲弹能改为打出霰弹不」）：从背后拔出霰弹枪轰一片霰弹（game.js 的 shotgunBlast），不再跟手里的枪换形状、不再命中炸开。
      //   pellet：n 粒铺满 cone°（固定角度，不取随机数），射程 range 米；离你 near 米以内 ×1，到 range 米降到 ×far；贴脸（pb 米内）全部打最近的那个，同一个敌人一次最多中 cap 粒。
      //   每粒 k 份、击退 kb；架势 poise 每个敌人每次出手只削一次。多重投射：每多 1 加 2 粒、锥面宽 8°（最多 coneMax°）。
      //   7 × 0.65 = 4.55：贴脸全中和原来左轮重弹 + 命中爆炸打单体（1.98 + 2.57）一样多
      pellet: { n: 7, cone: 40, coneMax: 70, range: 9, near: 3, far: 0.5, pb: 1.6, k: 0.65, kb: 0.5, cap: 7, r: 0.12, pierce: 0 },
      // push：后坐力把你往后推的距离（米，dur 秒推完，撞墙即停，不出首领场地）
      push: { d: 3.5, dur: 0.22 },
      useMult: 4.55, // 技能卡 / 秒伤按贴脸全中算（n × k）
      desc: '朝准星轰出一片霰弹（7 粒，贴脸全中），后坐力把你往后推 3.5 米。冷却 3 秒。',
      alt: '射程 9 米，3 米外越远越弱。每粒都会击退，第一粒大量削架势。伤害按手里枪的右键开火折算，保持物理。往后推遇墙就停，不会推出首领场地，途中不无敌。',
    },

    // ---------- D2b-2（class-d2b2）：绊雷 / 硬接 / 燎地 / 心火 / 跳射 ----------
    // 都是职业专属（clsOnly）：没有职业的存档不掉，掉落池和随机数次数照旧。武器分组见 G.GEM_NEED（heavy 重兵 = 刃 / 战锤 / 太刀）。
    // 绊雷：朝准星射一枚绊雷钉在地上（最远 range 米，撞墙停；飞行途中不打怪），arm 秒后上膛；敌人走进 trig 米就炸开（radius 半径）。
    //   同时最多 mine.max 枚（多了顶掉最早那枚），每枚存在 mine.dur 秒（原稿 12 秒，按用户的持续时间要求（摆在地上的东西 6–8 秒）改成 7 秒）。
    //   拿弓按 wm 乘手里武器的伤害，有冷却，攻速折进伤害（G.cdAps）；拿枪时一枚 = 这把枪右键连射 gunSec 秒（同特殊弹的 basicOf 折算，
    //   机炮 / 喷枪的单发伤害低、攻速高，按 wm 算只有弓的三分之一）
    snare: {
      name: '绊雷', icon: '绊', color: '#d8a070', tags: ['attack', 'area', 'phys', 'duration'], kind: 'snare', clsOnly: true, bclip: 'throw',
      wm: 2.6, gunSec: 0.8, time: 0.45, mana: 8, cd: 1, speed: 24, projR: 0.2, range: 14, radius: 3.2, w: 1, kb: 0.5, poise: 18, stop: 30,
      // imbue 批（用户：「绊雷也好弱」）：半径 2.4 → 3.2、触发 1.6 → 2.2；expire：到时半径里有敌人就炸；chain：连爆（见 game.js 的 mineBoom）
      mine: { arm: 0.35, trig: 2.2, dur: 7, max: 3, expire: true },
      chain: { gap: 0.1, k: 0.25, cap: 0.5 },
      useMult: 1,
      desc: '朝准星射一枚绊雷钉在地上，敌人走进 2.2 米就炸开（半径 3.2 米）。最多 3 枚，每枚存在 7 秒。',
      hunt: '夜猎用时伤害 ×0.4，炸到的敌人冰缓 3 秒。', // 夜猎那边只做控场（缺口 #9，G.HUNT.snare），技能卡上职业是夜猎时才显示
      alt: '射出 0.35 秒后才会触发。多出来的绊雷顶掉最早那枚。飞行途中不打怪。冷却 1 秒。拿枪时一枚的伤害按这把枪右键连射 0.8 秒算。',
    },
    // 烬甲（brace-buff，2026-11-29 用户：「硬接这个技能手感很差，重做下吧，改成减伤的 buff 吧，换个名字」；id 还是 brace，存档里的宝石照用）：
    //   点一下给自己披上一层烬甲，guard.dur 秒内受到的所有伤害 −guard.dr%；冷却 cd 秒（从施放算起，所以最多 dur / cd 的时间开着）。施放很快、可以边走边放
    brace: {
      name: '烬甲', icon: '甲', color: '#e8b27a', tags: ['duration'], kind: 'brace', clsOnly: true,
      time: 0.25, mana: 12, cd: 15, move: 1,
      guard: { dur: 6, dr: 40 },
      desc: '披上一层烬甲 6 秒：受到的伤害 −40%。冷却 15 秒。',
      alt: '施放很快，可以边走边放。翻滚不会打断。所有伤害都减，包括地形和余烬地。',
    },
    // 燎地（scorch-wave，2026-11-29 用户：要一道贴地往前推的熔岩浪，打中的敌人再炸开）：
    //   砸地放出 wave.n 道熔岩浪，dur 秒推到 len 米（撞墙截断），宽 half × 2 米；扫到的敌人挨 wm 倍武器伤害，一次施放每个敌人只挨一次浪。
    //   挨了浪的敌人 blast.delay 秒后炸开（半径 r、k 份 wm），炸到身边的敌人；一次施放里每个敌人最多被 blast.cap 次爆炸炸到。一半是火（conv）。不位移
    scorch: {
      name: '燎地', icon: '燎', color: '#ff8a4a', tags: ['attack', 'area', 'phys', 'fire'], kind: 'scorch', clsOnly: true, conv: { fire: 0.5 }, bclip: 'b_slam',
      wm: 1.8, time: 0.5, mana: 10, cd: 2.5, w: 1, kb: 0.6, poise: 14, stop: 40,
      wave: { n: 1, fan: 0, len: 11, half: 1.1, dur: 0.5, k: 1 },
      blast: { r: 2, k: 1, cap: 2, delay: 0.06 },
      useMult: 2, // 单体：一下浪 + 它自己炸的那一下（×1.8 × 2 = 原来 3 块碎片 × 1.2）
      desc: '砸地放出一道熔岩浪，往前推 11 米（宽 2 米多），×1.8 武器伤害；被浪打中的敌人会炸开，波及 2 米（×1.8）。一半伤害是火焰。',
      alt: '浪穿过敌人，每个只挨一次。爆炸炸得到身边的敌人，一次施放里同一个敌人最多被炸 2 次。撞墙就停。冷却 2.5 秒。',
    },
    // 心火：把胸口的火引到兵器上，持续 hbuff.dur 秒（一按管一群怪；再按从头计时）：你的攻击至少 conv% 是火（物理补成火；化元已经转的算在里面、不叠加），
    //   你亲手打死的敌人炸成一小圈余烬（burst：半径 r、k 份心火的伤害，全火焰；余烬炸死的不再炸）。每秒最多炸 burst.cap 次。
    //   原稿 8 秒，按用户要求（自己的增益 12–20 秒）改成 16 秒
    heartfire: {
      name: '心火', icon: '心', color: '#ff6a3a', tags: ['attack', 'fire', 'area', 'duration'], kind: 'heart', clsOnly: true,
      wm: 0.9, time: 0.5, mana: 14, cd: 0, w: 0, kb: 0.6, poise: 8,
      hbuff: { dur: 16, conv: 40 }, // 不叫 buff：buff 在别处指黑焰那种增益光环
      burst: { r: 2, k: 0.55, cap: 6, chain: 0 },
      useMult: 0.55, // 技能卡：一圈余烬（心火本身不打人；单体对等按「主力攻击技能 + 心火」算，见 G.variantRatio）
      desc: '把胸口的火引到兵器上 16 秒：40% 物理伤害转成火焰，你打死的敌人炸成一小圈余烬（半径 2 米）。',
      alt: '和化元不叠：已经转成火的算在这 40% 里。爆燃、尸爆这类异常打死的不炸；余烬炸死的也不再炸，余烬不累积异常。每秒最多炸 6 次。再按一次从头计时。',
    },
    // 跳射：往后跳 leap.d 米（leap.dur 秒跳完，起跳 leap.iframe 秒无敌，撞墙 / 场地边就停），落地前朝准星连射 n 箭（各 wm 倍，at 是各箭出手的时刻）
    leapshot: {
      name: '跳射', icon: '跃', color: '#a8d890', tags: ['attack', 'projectile', 'phys', 'movement'], kind: 'leap', clsOnly: true, bclip: 'throw',
      wm: 0.9, pierce: 1, time: 0.45, mana: 8, cd: 1.5, speed: 32, projR: 0.24, range: 20, w: 0, kb: 0.4, poise: 8, // class-quickwins Q7：wm 0.75 → 0.9、每箭贯穿 1 个（打怪群 0.47 → 约 0.6 倍）
      leap: { d: 4, dur: 0.34, iframe: 0.2 },
      arrows: { n: 3, at: [0.08, 0.17, 0.26], fan: 0 },
      useMult: 3,
      desc: '往后跳 4 米，落地前朝准星连射 3 箭（各 ×0.9，贯穿 1 个敌人）。起跳的 0.2 秒无敌。',
      alt: '撞墙或到场地边就停。冷却 1.5 秒。',
    },
    // 索命印（hunter-kit 缺口 #8，只给双匕和猎弓）：朝准星附近的一个敌人（range 米内、看得见）射出一枚钉（wm 倍），留下索命印 mark.dur 秒：
    //   它受到你的伤害 +amp%（召唤物、持续伤害以外的命中都算）；它死了印跳给 jump 米内最近的敌人（时间重新计）。同一时间只有 1 个，再放换目标；和猎印互不覆盖
    deathmark: {
      name: '索命印', icon: '索', color: '#d6f08a', tags: ['attack', 'phys', 'duration'], kind: 'dmark', clsOnly: true,
      wm: 1.0, time: 0.3, mana: 6, cd: 1, range: 18, w: 0, kb: 0.2, poise: 6,
      mark: { amp: 20, dur: 12, jump: 8, burst: null, focus: 0 },
      useMult: 1,
      desc: '朝准星附近的一个敌人射出索命钉（×1.0），留下索命印 12 秒：它受到你的伤害 +20%。它死了，印跳给 8 米内最近的敌人。',
      alt: '同一时间只有 1 个索命印，再放就换目标。和猎印互不覆盖。冷却 1 秒。',
    },

    // ---------- 武器技（R 键）：每种武器自带一个，跟着手里的武器走 ----------
    // weaponOnly：不掉落、不进技能页的普通列表、镶不了辅助宝石、不占技能栏的 4 格。wtype 是对应的武器类型。
    // 攻击型（带 attack）按武器伤害 × wm 成长（等级 = 宝石的成长下限，只给一点点加成），出手节奏不吃武器攻速；
    // 法术型（长杖 / 短杖）用 edmg 作基础伤害，等级 = 武器物品等级 × 0.75，元素取你元素伤害加成最高的那一种（并列时取 elem）。
    // wt：phases 各段生效的时刻（第一段扣消耗、进冷却），cancel 之后可以接别的动作，dur 自然收招；都按秒，受出手速度影响。
    // useMult：一次施放里同一个目标平均吃到的倍率总和（技能卡 / 秒伤估算用；avgHit 返回的是「每次施放」对单体的伤害）。
    // move：施放途中的移动速度倍率。冷却技能每次的伤害按「穿插在主力技能之间额外多出 20–35% 秒伤」来定
    riposte: {
      name: '回锋斩', icon: '回', color: '#f0e2c4', tags: ['weapon', 'attack', 'melee', 'area', 'phys'], kind: 'wblade', weaponOnly: true, wtype: 'blade',
      wm: 2.2, time: 0.58, mana: 6, cd: 4, w: 1, kb: 1.0, poise: 16, move: 0.2,
      wt: { phases: [0.16, 0.4], cancel: 0.58, dur: 0.72, clip: { dur: 0.69 } }, // clip：动作时长 / 命中帧对到的时刻（缺省第一段），让回身横扫的姿势落在第二段
      // 先突刺：朝准星踏出 lunge，贯穿身前 len × width 的一条直线（撞墙截断）；再回身横扫身边一整圈
      thrust: { mult: 1.0, len: 5.5, width: 1.4, lunge: 1.0, kb: 1.0, poise: 16, stop: 50, w: 1 },
      sweep: { mult: 1.6, range: 3.4, kb: 1.6, poise: 26, stop: 90, w: 2 },
      useMult: 2.6,
      desc: '朝准星突刺，刺穿一条直线，接着回身横扫一圈。',
    },
    leyburst: {
      name: '地脉涌', icon: '涌', color: '#ffb07a', tags: ['weapon', 'spell', 'area'], kind: 'wstaff', weaponOnly: true, wtype: 'staff',
      // class-quickwins：range = 炸点离你最远多少米（准星更远时炸在 range 处，遇墙停在墙前）；原来脚下一圈 radius 5.2，现在准星处一圈 radius 4。
      // edmg 48–72 → 53–79（+10%）：单体一次约 2 秒普攻（评审的目标 ≥ 2 秒，留一点余量）
      edmg: [53, 79], elem: 'fire', time: 0.55, mana: 12, cd: 6, range: 8, radius: 4, ailment: 60, w: 1, kb: 1.4, poise: 22, move: 0.3,
      wt: { phases: [0.38], cancel: 0.55, dur: 0.7 },
      useMult: 1,
      desc: '杖尾杵地，在准星处（最远 8 米）震开一圈地脉冲击，属性取你加成最高的元素，大幅累积该元素异常值。不穿墙。',
    },
    arcvolley: {
      name: '秘弹连射', icon: '弹', color: '#c9b4ff', tags: ['weapon', 'spell', 'projectile'], kind: 'wwand', weaponOnly: true, wtype: 'wand',
      edmg: [7.5, 11.5], elem: 'light', time: 0.45, mana: 10, cd: 5, n: 5, gap: 0.09, speed: 21, projR: 0.26, range: 18, seek: 6, turn: 9, explode: 1.8,
      w: 0, kb: 0.3, poise: 6, move: 0.5,
      wt: { phases: [0.2], cancel: 0.45, dur: 0.6 },
      useMult: 5,
      desc: '连射 5 枚追踪秘弹，飞向准星附近的敌人，命中后小范围炸开。属性取你加成最高的元素。', alt: '有多个敌人时轮流分配。秘弹撞墙即散。',
    },
    shadowstab: {
      name: '影刺', icon: '刺', color: '#a9a2ff', tags: ['weapon', 'attack', 'melee', 'phys', 'movement'], kind: 'wdaggers', weaponOnly: true, wtype: 'daggers',
      wm: 3.85, time: 0.34, mana: 6, cd: 4, range: 8, radius: 1.4, w: 2, kb: 1.2, poise: 30, stop: 90, iframe: 0.3, move: 0,
      wt: { phases: [0.06, 0.16], cancel: 0.34, dur: 0.45, clip: { dur: 0.55, at: 0.16 } }, // 动作的命中帧是刺出那一下
      useMult: 1, sureCrit: true, // 必定暴击
      desc: '闪到准星附近敌人身后刺击，必定暴击，波及身边的敌人。闪现瞬间无敌。', alt: '目标要在 8 格以内、中间没有墙；附近没有目标时不会施放。',
    },
    quake: {
      name: '震地', icon: '震', color: '#d8b07a', tags: ['weapon', 'attack', 'melee', 'area', 'phys'], kind: 'whammer', weaponOnly: true, wtype: 'hammer',
      wm: 6.0, time: 0.85, mana: 8, cd: 6, len: 9, w0: 2.0, w1: 5.5, reach: 1.4, slamR: 2.2, wave: 28, w: 2, kb: 3.2, poise: 60, stop: 110, move: 0.1,
      wt: { phases: [0.5], cancel: 0.85, dur: 1.0 },
      useMult: 1,
      desc: '砸地放出冲击波，朝准星推进、越远越宽，震飞沿途敌人并大量削减架势。遇墙即止。',
    },
    flashcut: {
      name: '瞬断', icon: '断', color: '#e8f0ff', tags: ['weapon', 'attack', 'melee', 'phys', 'movement'], kind: 'wkatana', weaponOnly: true, wtype: 'katana',
      wm: 6.9, time: 0.26, mana: 8, cd: 6, range: 8, width: 1.0, dash: 0.14, delay: 0.35, w: 2, kb: 1.0, poise: 40, stop: 100, move: 0,
      wt: { phases: [0.08], cancel: 0.26, dur: 0.4, clip: { dur: 0.75, at: 0.22 } }, // 命中帧对到冲刺结束，收刀的一甩正好对上斩开
      useMult: 1,
      desc: '朝准星疾冲（途中无敌，遇墙即停），约 0.35 秒后斩开沿途所有敌人，伤害极高。',
    },
    // 魂潮：召唤型。asMinion：伤害按召唤物算——dmg 是每只魂火的基础伤害，等级 = 武器物品等级 × 0.75，每级 +MINION_DMG_LVL，
    // 只吃召唤物伤害（minionDmg / minionMore）和不分类型的「伤害提高」（incAll），不吃你其它的伤害属性、暴击与「万骸之主」的减伤。
    // n 只魂火，每隔 gap 秒放出一只，飞向准星附近（seek 以内）的敌人，碰到就在 explode 半径内炸开；life 秒内没碰到就消散。
    // frenzy：同时让所有召唤物狂热 dur 秒，攻击与移动速度 ×(1 + k)
    soultide: {
      name: '魂潮', icon: '潮', color: '#4fe3c8', tags: ['weapon', 'spell', 'minion', 'projectile'], kind: 'wbanner', weaponOnly: true, wtype: 'banner', asMinion: true,
      dmg: { phys: [17, 24] }, time: 0.5, mana: 14, cd: 8, n: 4, gap: 0.07, speed: 17, projR: 0.3, life: 1.5, range: 16, seek: 6, turn: 11, explode: 1.6,
      w: 0, kb: 0.5, poise: 8, move: 0.4,
      frenzy: { dur: 12, k: 0.15 }, // dur-tune：4 秒 +30% → 12 秒 +15%（按冷却 8 秒放时平均都是 +15%，一按管到下一次）
      wt: { phases: [0.28], cancel: 0.5, dur: 0.62 },
      useMult: 4,
      desc: '放出 4 只魂火扑向准星附近的敌人，伤害按召唤物计算。同时令召唤物狂热 12 秒：攻击与移动速度 +15%。',
    },
    // 借火（提灯，class-d2b1）：把灯里的火借出去，持续 buff.dur 秒（一按管到下一群怪）：点灯的小灯半径 lampR、灼烧 × burn，
    //   召唤物每一击附带 minionFire% 的火焰伤害；时间到了每盏小灯炸开（boom.r 半径、boom.mult 倍 edmg）。没有召唤物也有用。
    //   原稿 6 秒 / 冷却 10 秒（灼烧 ×2、附带 25%），按用户的持续时间要求（自己 / 召唤物的增益 ≥ 12 秒）改成 12 秒 / 冷却 12 秒，
    //   倍率按覆盖率折回去（×2 → ×1.6、25% → 15%），平均秒伤不变
    lendfire: {
      name: '借火', icon: '借', color: '#ffb347', tags: ['weapon', 'spell', 'fire', 'minion', 'area', 'duration'], kind: 'wlantern', weaponOnly: true, wtype: 'lantern', fixElem: true,
      edmg: [24, 36], elem: 'fire', time: 0.5, mana: 14, cd: 12, move: 0.4, w: 1, kb: 0.8, poise: 14,
      buff: { dur: 12, lampR: 3, burn: 1.6, minionFire: 25, selfFire: 20 }, // class-d2b2 调整：15 → 25（提灯比魂幡 / 短杖弱太多，见下）；
      // class-quickwins：selfFire 借火期间你自己的火焰伤害 +20%（原来没有召唤物时借火几乎没用：一次只顶 0.2 秒普攻）
      boom: { r: 2.5, mult: 1 },
      wt: { phases: [0.3], cancel: 0.5, dur: 0.65 },
      useMult: 1,
      desc: '借出灯里的火 12 秒：你的火焰伤害 +20%，小灯半径 2 → 3 米、灼烧 ×1.6，召唤物每一击附带 25% 火焰伤害；结束时每盏小灯炸开。',
      alt: '没有召唤物也有用。小灯炸开的半径 2.5 米。再按一次从头计时。',
    },

    // ---------- 远程武器（枪械 / 弓）：右键 = 武器普攻，R = 量表技 ----------
    // 右键固定是手里这把武器的普攻（basic: true，id 为 basic_<武器类型>；近战 / 施法 / 魂幡 / 空手的见下面一节）：不掉落、不进技能栏，技能页上是一张「武器普攻」卡，
    // 3 个辅助孔属于卡片本身（save.sockets[G.BASIC_CARD]），换武器时宝石不动，只按当前普攻的标签生效。
    // 普攻按武器伤害 × wm 成长（等级 = 宝石的成长下限），出手节奏乘武器攻速与出手速度，不消耗魔力。
    // time：两发之间的秒数（机炮是转满之后的最快间隔；喷枪是两跳之间）；draw：弓第一箭的拉弓时间；
    // heat：枪械每秒开火增加的热度（左轮按发：heatShot），见 G.RANGED。conv：伤害转换（{ 元素: 比例 }，'rune' = 符文弓按元素加成取元素）
    basic_gatling: {
      name: '开火', icon: '射', color: '#ffc46a', tags: ['attack', 'projectile', 'phys'], kind: 'rbasic', rtype: 'gatling', weaponOnly: true, basic: true,
      // spin：枪管空转多久才开火；rate0：刚转起来时的射速比例，ramp 秒后到最快；spread：弹道散布（度）
      // pierce：每发子弹自带穿透 1 个敌人（扫怪群时打得到后排）
      wm: 0.7, time: 0.083, mana: 0, cd: 0, spin: 0.5, rate0: 0.4, ramp: 2.5, speed: 42, projR: 0.18, range: 18, spread: 4, pierce: 1,
      heat: 16, move: 0.35, w: 0, kb: 0.06, poise: 4, addEff: 0.25,
      desc: '按住右键：空转约 0.5 秒后开火，射速渐快，子弹穿透 1 个敌人。开火时移动很慢。', alt: '约 2.5 秒射速最快。每发削不少架势。装备附加伤害按 25% 计。',
    },
    basic_flamer: {
      name: '开火', icon: '焰', color: '#ff8a3c', tags: ['attack', 'area', 'fire'], kind: 'rbasic', rtype: 'flamer', weaponOnly: true, basic: true,
      // 身前 range 半径、arc 度的扇面，每 time 秒一跳；ember：每 gap 秒在火舌尽头留下一团余烬（半径 r、持续 dur 秒、每 tick 秒对里面的敌人造成 mult 倍伤害，
      // 同一个敌人站在几团余烬里也只按一团算）
      wm: 0.45, time: 0.1, mana: 0, cd: 0, range: 5.5, arc: 60, conv: { fire: 1 }, ailment: 50,
      ember: { gap: 0.3, r: 1.5, dur: 2.5, tick: 0.5, mult: 0.3 },
      heat: 16, move: 0.55, w: 0, kb: 0, poise: 2, addEff: 0.3, // 火舌不推人：一秒十跳，推开了就喷不到了
      desc: '按住右键喷火，灼烧身前短扇面内的敌人，异常值累积快，地上留下燃烧的余烬。', alt: '纯火焰伤害。装备附加伤害按 30% 计。',
    },
    basic_revolver: {
      name: '开火', icon: '射', color: '#ffd28a', tags: ['attack', 'projectile', 'phys'], kind: 'rbasic', rtype: 'revolver', weaponOnly: true, basic: true,
      // clip 发一轮，打空后 reload 秒自动装填
      wm: 1.05, time: 0.27, mana: 0, cd: 0, clip: 6, reload: 0.6, speed: 46, projR: 0.2, range: 20,
      heatShot: 5.5, move: 0.8, w: 0, kb: 0.35, poise: 9, stop: 12, addEff: 0.75,
      desc: '右键开枪：单发伤害高，可边走边打，每 6 发自动装填。', alt: '装备附加伤害按 75% 计。',
    },
    basic_huntbow: {
      name: '射击', icon: '矢', color: '#bfe8a0', tags: ['attack', 'projectile', 'phys'], kind: 'rbasic', rtype: 'huntbow', weaponOnly: true, basic: true,
      // seek：箭会拐向身边 seek 米内的敌人，turn 每秒最多转的弧度；pierce：自带穿透 1 个敌人，穿过之后重新找下一个猎物（见 afterPlayerHit）
      wm: 0.9, time: 0.38, mana: 0, cd: 0, draw: 0.12, speed: 30, projR: 0.24, range: 22, seek: 7, turn: 7, pierce: 1,
      move: 0.6, w: 0, kb: 0.3, poise: 6,
      desc: '右键射箭：箭会拐向附近的敌人，命中后穿过去追下一个。暴击和远距离命中积攒更多专注。',
    },
    basic_eagle: {
      name: '射击', icon: '矢', color: '#e8f0d0', tags: ['attack', 'projectile', 'phys'], kind: 'rbasic', rtype: 'eagle', weaponOnly: true, basic: true,
      // critFlat / critMulti：普攻自带的暴击率与暴击伤害；far：距离 G.RANGED.farMax 以外命中时额外的伤害（之间按距离线性）
      wm: 1.0, time: 0.48, mana: 0, cd: 0, draw: 0.16, speed: 40, projR: 0.22, range: 26, critFlat: 12, critMulti: 50, far: 0.35,
      move: 0.5, w: 0, kb: 0.5, poise: 9,
      desc: '右键射箭：暴击率与暴击伤害很高，越远伤害越高。暴击和远距离命中积攒更多专注。',
    },
    basic_runebow: {
      name: '射击', icon: '矢', color: '#c9a6ff', tags: ['attack', 'projectile', 'phys'], kind: 'rbasic', rtype: 'runebow', weaponOnly: true, basic: true,
      // conv 'rune'：convK 的伤害转成你元素伤害加成最高的那种元素（都没有加成时火 / 冰 / 雷轮流）
      // chain：符文箭命中后弹向附近另一个敌人一次（打怪群时元素异常铺得开）
      wm: 1.15, time: 0.4, mana: 0, cd: 0, draw: 0.13, speed: 32, projR: 0.24, range: 22, conv: 'rune', convK: 0.6, ailment: 40, chain: 1,
      move: 0.6, w: 0, kb: 0.3, poise: 6,
      desc: '右键射箭：箭带元素，异常值累积快，命中后再弹向另一个敌人一次。', alt: '元素取你元素伤害加成最高的一种；没有加成时火、冰、雷轮流。',
    },
    basic_emberbow: {
      name: '射击', icon: '矢', color: '#9fd8ff', tags: ['attack', 'projectile', 'phys'], kind: 'rbasic', rtype: 'emberbow', weaponOnly: true, basic: true,
      // spark：每支箭命中后迸出一枚冰晶，跳向 r 米内最近的另一个敌人，最多跳 n 次，每跳 mult 倍伤害（全部转为冰霜）；
      // chill：跳到冰缓中的敌人多 +chill；shatter：冻着被打死（箭或冰晶）时碎成小冰爆，凛冬冰爆的 shatter 倍（hunter-kit 缺口 #9）
      wm: 1.1, time: 0.42, mana: 0, cd: 0, draw: 0.13, speed: 34, projR: 0.24, range: 22, spark: { n: 2, r: 6, mult: 0.35, chill: 0.15, shatter: 0.4 },
      move: 0.6, w: 0, kb: 0.3, poise: 7,
      desc: '右键射箭：命中后迸出冰晶，在附近敌人间连跳 2 次，造成冰霜伤害。', alt: '冰晶打冰缓中的敌人伤害 +15%。冻住的敌人被打死时碎成一圈小冰爆。',
    },

    // ---------- 武器普攻（近战 / 施法 / 召唤 / 空手）：每种武器的右键 ----------
    // 和枪械、弓一样：右键固定是手里这把武器的普攻（id 为 basic_<武器类型>，空手是 basic_fists），不耗魔力、不掉落、不占技能栏，
    // 辅助宝石镶在同一张「武器普攻」卡上（按这招的标签生效）。btype：对应的武器类型（'fists' = 空手）。
    // 近战的普攻是连招（combo，机制和原来裂石击的三段连击是同一套）：按住右键或连点接下一段，停手约 0.55 秒（收招之后）、翻滚或放别的技能就从头再来。
    //   每段的字段同原来的裂石击：clip 动作、time 多久之后能接下一段、hit 命中时刻、tail 收招、mult 倍率、lunge 踏步、stop 顿帧、w 分量；
    //   shape：'arc' 扇形（range / arc / dir）、'smash' 身前砸地的圆（reach / range）、'line' 身前一条直线（len 长、width 宽）；
    //   dash：这一段命中时朝准星冲过 dash 米（撞墙截断），冲过的整条路都算 line 的范围；cross：扇形画成交叉的两道；
    //   wave：砸地之后再荡开的一圈冲击波（r 半径、mult 倍率，已经被砸到的不再吃）。
    //   time（整招的平均段长）、comboAvg / comboStop 在下面统一算。单体秒伤定在同一把武器配原来裂石击的 0.8 倍左右（四种近战武器按武器秒伤对齐到 ±1%；刃的连招和旋风斩单体持平），
    //   不比各流派的主力技能强（旋风斩持平、影步连斩略低），打怪群更差：是不耗魔力的稳定输出，不是主力
    basic_blade: {
      name: '挥斩', icon: '斩', color: '#e6dfd0', tags: ['attack', 'melee', 'area', 'phys'], kind: 'melee', btype: 'blade', weaponOnly: true, basic: true,
      wm: 0.97, mana: 0, cd: 0, range: 3.4, arc: 120,
      combo: [
        { clip: 'attack1', time: 0.34, hit: 0.15, tail: 0.14, mult: 0.85, shape: 'arc', range: 3.3, arc: 120, dir: 1, lunge: 0.6, kb: 0.5, poise: 12, stop: 30, w: 0 },
        { clip: 'attack2', time: 0.34, hit: 0.15, tail: 0.14, mult: 0.9, shape: 'arc', range: 3.4, arc: 120, dir: -1, lunge: 0.6, kb: 0.6, poise: 14, stop: 35, w: 0 },
        { clip: 'b_thrust', time: 0.54, hit: 0.22, tail: 0.22, mult: 1.85, shape: 'line', len: 4.6, width: 1.4, lunge: 1.2, kb: 2.0, poise: 30, stop: 80, w: 2 },
      ],
      desc: '右键连招：横斩、回斩，第三下突刺终结，贯穿一条直线并顶飞敌人。',
    },
    basic_daggers: {
      name: '连刺', icon: '刺', color: '#bdb6ff', tags: ['attack', 'melee', 'area', 'phys'], kind: 'melee', btype: 'daggers', weaponOnly: true, basic: true,
      wm: 0.85, mana: 0, cd: 0, range: 2.8, arc: 60,
      combo: [
        { clip: 'b_stabR', time: 0.2, hit: 0.08, tail: 0.1, mult: 0.6, shape: 'line', len: 2.8, width: 1.1, lunge: 0.35, kb: 0.2, poise: 6, stop: 18, w: 0 },
        { clip: 'b_stabL', time: 0.2, hit: 0.08, tail: 0.1, mult: 0.6, shape: 'line', len: 2.8, width: 1.1, lunge: 0.35, kb: 0.2, poise: 6, stop: 18, w: 0 },
        { clip: 'b_stabR', time: 0.22, hit: 0.08, tail: 0.1, mult: 0.7, shape: 'line', len: 2.9, width: 1.1, lunge: 0.4, kb: 0.25, poise: 7, stop: 20, w: 0 },
        { clip: 'b_cross', time: 0.42, hit: 0.17, tail: 0.2, mult: 1.6, shape: 'arc', range: 3.0, arc: 170, dir: 1, cross: true, lunge: 0.6, kb: 1.2, poise: 22, stop: 70, w: 2 },
      ],
      desc: '右键连招：左右快刺三下，第四下交叉横斩终结，扫开身前一片。出手极快。',
    },
    basic_hammer: {
      name: '重击', icon: '锤', color: '#d8b07a', tags: ['attack', 'melee', 'area', 'phys'], kind: 'melee', btype: 'hammer', weaponOnly: true, basic: true,
      wm: 1.19, mana: 0, cd: 0, range: 3.6, arc: 140,
      combo: [
        { clip: 'attack1', time: 0.52, hit: 0.26, tail: 0.2, mult: 1.0, shape: 'arc', range: 3.6, arc: 140, dir: 1, lunge: 0.5, kb: 1.0, poise: 22, stop: 55, w: 1 },
        { clip: 'attack2', time: 0.52, hit: 0.26, tail: 0.2, mult: 1.1, shape: 'arc', range: 3.6, arc: 140, dir: -1, lunge: 0.5, kb: 1.1, poise: 24, stop: 60, w: 1 },
        { clip: 'b_slam', time: 0.78, hit: 0.38, tail: 0.3, mult: 2.2, shape: 'smash', range: 2.4, reach: 2.0, lunge: 0.8, kb: 2.6, poise: 55, stop: 110, w: 2,
          wave: { r: 4.4, mult: 0.6, kb: 1.6, poise: 20 } },
      ],
      desc: '右键连招：两记抡锤，第三下砸地终结，并荡开一圈冲击波。出手慢，大量削减架势。',
    },
    basic_katana: {
      name: '拔刀', icon: '拔', color: '#e8f0ff', tags: ['attack', 'melee', 'area', 'phys', 'movement'], kind: 'melee', btype: 'katana', weaponOnly: true, basic: true,
      wm: 0.95, mana: 0, cd: 0, range: 3.3, arc: 120,
      combo: [
        { clip: 'b_iai', time: 0.3, hit: 0.1, tail: 0.14, mult: 0.95, shape: 'arc', range: 3.3, arc: 120, dir: -1, lunge: 0.4, kb: 0.4, poise: 12, stop: 35, w: 0 },
        { clip: 'attack1', time: 0.32, hit: 0.14, tail: 0.14, mult: 0.85, shape: 'arc', range: 3.2, arc: 110, dir: 1, lunge: 0.4, kb: 0.5, poise: 12, stop: 35, w: 0 },
        { clip: 'flicker', time: 0.5, hit: 0.14, tail: 0.26, mult: 1.8, shape: 'line', dash: 3.5, len: 0, width: 1.3, lunge: 0, kb: 0.8, poise: 28, stop: 85, w: 2 },
      ],
      desc: '右键连招：出鞘横斩、反手回刀，第三下朝准星冲斩 3.5 米，斩到沿途敌人。',
    },
    basic_fists: {
      name: '拳击', icon: '拳', color: '#f0d6b8', tags: ['attack', 'melee', 'phys'], kind: 'melee', btype: 'fists', weaponOnly: true, basic: true,
      wm: 0.87, mana: 0, cd: 0, range: 2.4, arc: 80,
      combo: [
        { clip: 'b_jabL', time: 0.24, hit: 0.09, tail: 0.12, mult: 0.8, shape: 'arc', range: 2.4, arc: 70, dir: 1, lunge: 0.3, kb: 0.3, poise: 6, stop: 22, w: 0 },
        { clip: 'b_jabR', time: 0.24, hit: 0.09, tail: 0.12, mult: 0.8, shape: 'arc', range: 2.4, arc: 70, dir: -1, lunge: 0.3, kb: 0.3, poise: 6, stop: 22, w: 0 },
        { clip: 'b_hook', time: 0.46, hit: 0.2, tail: 0.22, mult: 1.9, shape: 'arc', range: 2.6, arc: 100, dir: 1, lunge: 0.7, kb: 2.0, poise: 24, stop: 80, w: 2 },
      ],
      desc: '空手右键连招：两记刺拳，接一记打飞敌人的重拳。',
    },
    // 施法武器的普攻：法术（spell），不看武器伤害。edmg 是基础伤害，等级 = 武器物品等级 × 0.75（和法术型武器技一样），每级 +20%；
    // 元素取你火 / 冰 / 雷里伤害加成最高的那一种（并列时取 elem；不取混沌），吃法术的伤害提高、施法速度和镶着的法术辅助。
    // 单体秒伤约是同等级掷焰的六成：一直按着不耗蓝，打不过主力技能
    // vk：投射物外形（world 的 PF_DRAW）；cyc：出手节奏（按住 / 连点一段接一段，停手约 0.55 秒、翻滚或放别的技能从第一段起，
    //   和近战连招共用 P.combo 的计数，但不是连招：走路、可取消的时刻照普通施法），每段 clip 出手动作、time 段长（再除以施法速度）、
    //   hit 生效时刻占段长的比例（缺省 0.5）、mult 这一下的倍率。time / comboAvg（平均段长 / 平均倍率）在下面统一算，秒伤估算用
    // 灵弹：两枚小灵弹接一枚蓄力的重弹（heavy：飞得慢、个头大、炸得大），重弹炸开时按这一下的元素追加 burst 里那一种：
    //   fire 火：重弹本身改成 ×orb，脚下留一片燃地（r、dur 秒，每 tick 秒 ×tickMult；站着不动的目标正好补回 ×1.8）；
    //   cold 冰：n 根冰棱从爆心往外飞 len 米（×mult，只打爆炸没炸到的、每个敌人至多一根），炸到的敌人再灌 chill 的冰缓；
    //   light 雷：电弧弹向爆炸圈外 r 米内最近的 n 个敌人（×mult）。打单体三种元素一样，追加的部分只在怪群里多出伤害
    basic_staff: {
      name: '灵弹', icon: '弹', color: '#ffb07a', tags: ['spell', 'projectile', 'area'], kind: 'proj', btype: 'staff', weaponOnly: true, basic: true, elemHex: true, vk: 'lbolt', bclip: 'b_staffA',
      edmg: [8, 12], elem: 'fire', mana: 0, cd: 0, speed: 20, explode: 1.4, projR: 0.3, w: 0, kb: 0.5, poise: 9,
      cyc: [
        { clip: 'b_staffA', time: 0.45, mult: 0.7 },
        { clip: 'b_staffB', time: 0.45, mult: 0.7 },
        { clip: 'b_staffH', time: 0.85, hit: 0.62, mult: 1.8, heavy: true, speed: 14, projR: 0.45, explode: 2.4, vk: 'lbolt3', kb: 1.6, poise: 24 },
      ],
      burst: {
        fire: { orb: 1.5, r: 1.8, dur: 1.5, tick: 0.3, tickMult: 0.06 },
        cold: { n: 4, len: 4, speed: 16, mult: 0.45, chill: 0.2 },
        light: { n: 2, r: 6, mult: 0.5 },
      },
      desc: '右键三下一轮：两枚灵弹，第三枚蓄力重弹（×1.8）大范围炸开，按元素追加：火留燃地，冰溅冰棱，雷弹向 2 个敌人。属性取你加成最高的元素。',
      alt: '停手约半秒、翻滚或施放别的技能后从第一下重来。火的重弹本身 ×1.5，燃地烧 1.5 秒；冰棱 4 根，只打爆炸圈外的敌人，炸到的敌人被冰缓；电弧打爆炸圈外 6 米内最近的 2 个（各 ×0.5）。',
    },
    // 疾咒：左右手交替甩出咒光（cyc 两段只是换手），弹向旁边 chain 个敌人；每次命中给目标叠 1 层咒痕（mark：最多 max 层、dur 秒不再叠就消失），
    // 叠到 max 的那一下引爆：它和 r 米内所有带咒痕的敌人各挨「每层 ×mult」，咒痕清空。打单体每 5 下：5 × 0.75 + 5 × 0.25 = 平均每下 ×1
    basic_wand: {
      name: '疾咒', icon: '咒', color: '#c9b4ff', tags: ['spell', 'chaining'], kind: 'chain', btype: 'wand', weaponOnly: true, basic: true, elemHex: true, bclip: 'b_wandL',
      edmg: [5, 8.5], elem: 'light', mana: 0, cd: 0, chain: 1, range: 14, w: 0, kb: 0.2, poise: 5,
      cyc: [
        { clip: 'b_wandL', time: 0.34, mult: 0.75 },
        { clip: 'b_wandR', time: 0.34, mult: 0.75 },
      ],
      mark: { max: 5, dur: 4, mult: 0.25, r: 8 },
      desc: '右键左右甩出咒光，再弹向 1 个敌人；每次命中叠 1 层咒痕，叠满 5 层引爆，附近带咒痕的敌人一起炸开。属性取你加成最高的元素。',
      alt: '咒光每下 ×0.75，引爆每层 ×0.25。咒痕 4 秒不再叠就消失；引爆波及 8 米内带咒痕的敌人，没有咒痕的不挨。',
    },
    // 魂幡的普攻：asMinion（同魂潮）——伤害按召唤物算，只吃召唤物伤害加成和镶着的召唤物辅助，等级 = 武器物品等级 × 0.75。
    // 放出一缕魂灵扑向准星附近（seek 以内）的敌人，碰到就炸开（explode），并把那个敌人标成集火目标（召唤物优先去打它）。
    // perMinion：你每有一只活着的召唤物，这一下的伤害提高这么多（最多 maxMinion 只）；没有召唤物时照样能打
    basic_banner: {
      name: '魂引', icon: '引', color: '#4fe3c8', tags: ['spell', 'minion', 'projectile'], kind: 'bspirit', btype: 'banner', weaponOnly: true, basic: true, asMinion: true, bclip: 'b_point',
      dmg: { phys: [11, 15] }, time: 0.5, mana: 0, cd: 0, speed: 15, projR: 0.3, life: 1.4, range: 15, seek: 5, turn: 11, explode: 1.6,
      perMinion: 8, maxMinion: 5, w: 0, kb: 0.4, poise: 6,
      noSup: ['ossify', 'horde', 'frenzy'], // 只作用于召唤物本身（生命、数量、速度）的辅助对这一缕魂灵没用，不让镶
      desc: '右键放出魂灵扑向准星附近的敌人，碰到即炸，召唤物集火它。每有一只召唤物伤害 +8%（最多 5 只）。', alt: '伤害按召唤物计算。',
    },
    // 提灯的普攻「点灯」（class-d2b1）：甩出一团灯火，落在准星（最远 range 米，撞墙停）小炸（explode 半径），原地留一盏小灯 lamp.dur 秒：
    //   lamp.r 米内的敌人每 tick 秒挨 mult 倍灼烧（几盏灯叠在一起也只按一盏算），召唤物在灯光里攻速 +haste；最多 max 盏，多了顶掉最早那盏。纯火焰（fixElem）。
    //   原稿小灯 4 秒，按用户的持续时间要求（摆在地上的东西 6–8 秒）改成 7 秒，灼烧倍率按时长折
    basic_lantern: {
      name: '点灯', icon: '灯', color: '#ffc35a', tags: ['spell', 'projectile', 'area', 'fire', 'duration'], kind: 'blamp', btype: 'lantern', weaponOnly: true, basic: true, bclip: 'b_point', fixElem: true,
      edmg: [5.8, 9.6], elem: 'fire', time: 0.45, mana: 0, cd: 0, speed: 18, projR: 0.3, range: 12, explode: 1.4, w: 0, kb: 0.3, poise: 6,
      lamp: { dur: 7, r: 2, tick: 0.5, mult: 0.2, max: 3, haste: 0.25 }, // class-d2b2 调整：灯光里的攻速 +15% → +25%
      desc: '右键甩出灯火，落地小炸，原地留一盏小灯 7 秒：2 米内的敌人持续灼烧，召唤物在灯光里攻速 +25%。最多 3 盏。',
      alt: '纯火焰伤害。灼烧每 0.5 秒一下，几盏灯叠在一起只按一盏算；多出来的灯顶掉最早那盏。',
    },

    // R（量表技）：rgauge 为 true——没有冷却、不扣魔力，量表满了才能放，放出去量表清零。枪械的三招按武器伤害成长（吃「热度技伤害」），
    // 弓的四招是限时增益（buff.dur 秒，吃「增益持续时间」）
    meltray: {
      name: '熔光炮台', icon: '台', color: '#ffb36a', tags: ['weapon', 'attack', 'fire', 'light'], kind: 'rgatling', weaponOnly: true, wtype: 'gatling', rgauge: true,
      // laser-beam（用户 2026-11-26：蓄力手感差 → 改成放下两座自动开火的炮台）：热度满时按 R，身体两侧各落一座炮台（turret.side 米、略靠后 back 米），
      //   活 turret.dur 秒，各自朝目标喷一道持续的熔光射线：每 tick 秒结算一次，长 len、宽 width 的直线上所有敌人挨一下（一半火焰一半闪电，两种异常值都涨）。
      //   目标：你最近亲手打中的敌人（state.focus，range 米内、看得见）优先，否则 range 米内最近的醒着的敌人；目标死了 / 走远了 / 被墙挡住就重新挑。
      //   炮管每秒最多转 turn 弧度（不瞬间对准）。炮台不能被打、没有血、不挡路；到时间、换区域、你倒下时收起；炮台还在时再放顶掉旧的（最多 n 座）。
      //   出手只要一帧（cancel 0）：按住右键扫射不断，机炮的转速也保住（见 tickRanged）——成本只剩攒热度的那段时间。
      // 伤害按机炮普攻折算（basicOf / basicSec，见 game.js 的 G.basicShots）：两座炮台活满全程打在同一个敌人身上 = 机炮转满之后扫射 basicSec 秒，
      //   普攻每发的武器伤害 × 普攻 wm、装备附加 × 普攻 addEff，乘上这几秒的发数（武器攻速、攻击速度算在内，辅助宝石不算），再按这招自己的伤害加成、暴击和「热度技伤害」结算。
      //   每一跳 = ctx 一击的 1 / (n × dur / tick)。不是召唤物：伤害、暴击都按你的攻击算，不吃召唤物加成，也不吃持续时间
      // basicSec 2.6、炮台活 3 秒（gun-gauge 实测，等装备、物品等级 10 / 40）：热度攒得快了（对着木桩每 6.2 秒一次，原来 15.4 秒、basicSec 8），
      //   「普攻 + 炮台」仍比只打普攻高约四成，和改版前一样；机炮单体已经在其他武器（含近战）最好的那套之上，没有再加的余地。
      //   两座炮台活着的 3 秒里合计约等于你自己扫射的 0.85 倍：放下去等于这 3 秒伤害翻倍，扫射不停
      wm: 1, basicOf: 'basic_gatling', basicSec: 2.6, time: 0.15, mana: 0, cd: 0, conv: { fire: 0.5, light: 0.5 }, ailment: 100,
      turret: { n: 2, dur: 3, side: 1.6, back: 0.4, tick: 0.2, len: 14, width: 1.2, range: 14, turn: 3.5, y: 0.95 },
      w: 0, kb: 0.12, poise: 6, move: 1,
      wclip: null, // 不另播动作：右键照常扫射（炮台落地的特效由 world 的 W.turret 画）
      wt: { phases: [0], cancel: 0, dur: 0.15 },
      useMult: 1, // 单体整招就是 ctx 一击（倍率已经折算进伤害里）
      desc: '热度满时可用：放下两座熔光炮台，{dur} 秒内自动发射贯穿直线的射线，约合机炮扫射 {basicSec} 秒的伤害。', alt: '放的时候不停火。伤害一半火焰、一半闪电，同时累积两种异常值。炮台优先打你正在打的敌人，否则打最近的。不能被攻击，换区域或倒下时收起。伤害随武器、附加伤害与攻击速度成长，不算召唤物。',
    },
    firestorm: {
      name: '焚天炎爆', icon: '爆', color: '#ff6a2c', tags: ['weapon', 'attack', 'area', 'fire'], kind: 'rflamer', weaponOnly: true, wtype: 'flamer', rgauge: true,
      // 半径 radius 的火浪（全部火焰）；之后留下半径 burn.r 的火场，burn.dur 秒内每 burn.tick 秒一跳。
      // 伤害和熔光炮台一样按普攻折算（basicOf / basicSec，见 game.js 的 G.basicShots）：火浪 = 喷枪持续喷射 basicSec 秒，
      //   火场每一跳 = 喷射 burn.sec 秒（不算余烬）；整招单体 = 1.6 + 10 × 0.11 = 2.7 秒，约是放招那 0.75 秒普攻的 3.6 倍。
      //   gun-gauge：热度攒得快了（对着木桩每 7.4 秒一次，原来 16.5 秒、3.3 + 10 × 0.23），每发相应调低；喷枪打一群怪时
      //   本来就在其他武器最好的那套之上，没有再加的余地（「普攻 + R」单体、成群都和改版前持平）
      wm: 1, basicOf: 'basic_flamer', basicSec: 1.6, time: 0.75, mana: 0, cd: 0, radius: 7.5, conv: { fire: 1 }, ailment: 100, burn: { r: 6, dur: 8, tick: 0.8, sec: 0.11 }, // dur-tune：火场 5 → 8 秒、每 0.5 → 0.8 秒一跳，还是 10 跳
      w: 2, kb: 2.6, poise: 70, stop: 110, move: 0.1,
      wclip: 'r_flamer',
      wt: { phases: [0.42], cancel: 0.75, dur: 0.9 },
      // 单体整招按火浪那一击的倍数计：火浪 1 击 + 火场 10 跳 × (0.11 / 1.6) ≈ 1.7（G.SKILLS 定义完之后按 burn.sec 重算一遍）
      useMult: 1.7,
      desc: '排空热度，以你为中心炸开巨大火浪，震退周围敌人，留下 8 秒火场。总伤害约等于喷枪持续喷射 {basicSec} 秒。', alt: '伤害随武器、附加伤害与攻击速度成长。',
    },
    wildfire: {
      name: '乱射', icon: '乱', color: '#ffcf7a', tags: ['weapon', 'attack', 'projectile', 'phys'], kind: 'rrevolver', weaponOnly: true, wtype: 'revolver', rgauge: true, uskill: true, replaces: 'deadeye',
      // class-wpn-fix：只有熔芯用（烬铸技，顶替普通左轮的神射）
      // dur 秒里每 gap 秒朝 range 米内的敌人开一枪：在最近的 spread 个敌人之间轮流点射，没有敌人时朝四周乱射；期间照常走动、不会被打断
      // 每发子弹贯穿 pierce 个敌人，命中处炸开半径 splash.r 的弹片，波及周围其他敌人（splash.mult 倍，不伤被打中的那个）
      // gun-gauge：R 来得勤了（约 2.3 倍），3 秒 / 每 0.07 秒一枪改成 2 秒 / 每 0.085 秒（43 → 24 枪）。不降 wm：装备附加伤害每枪照算，
      //   降 wm 在物品等级 40 时几乎不减。一次乱射约是这 2 秒普攻的 2.2–2.7 倍；左轮「普攻 + R」单体比改版前高约 5–7 %、成群约 +25 %，都还在其他武器最好的那套之下
      wm: 0.5, time: 0.2, mana: 0, cd: 0, dur: 2, gap: 0.085, range: 13, speed: 46, projR: 0.2, spread: 8, pierce: 1, splash: { r: 2, mult: 0.45 },
      w: 0, kb: 0.25, poise: 5, move: 1,
      wclip: 'r_revolver',
      wt: { phases: [0.08], cancel: 0.15, dur: 0.2, clip: { dur: 2, at: 0.08 } },
      useMult: 10, // 单体整招：原来 43 枪按 18 计，现在 24 枪
      desc: '2 秒内朝身边最多 8 个敌人轮流扫射，每发贯穿 1 个，弹片波及周围。可边走边打，不会被打断。',
    },
    // 神射（普通左轮的武器技，class-wpn-fix，用户 2026-12-12）：瞄准 time 秒（准星一直跟着鼠标，走速 × move），然后朝准星打出一发重弹：
    //   长 len、宽 width 的直线，贯穿路上所有敌人，撞墙截断（从你这里看过去墙后的打不到）。必定暴击（sureCrit，同影刺：按暴击伤害算，不按暴击率折算）。
    //   伤害按左轮普攻折算（basicOf / basicSec，同熔光炮台）：一发 = 普攻连射 basicSec 秒（武器攻速、攻击速度算在内），吃「热度技伤害」。
    //   枪械超载时（双持）两把枪各打一发，间隔 G.ULT.forge.r.deadeye.gap 秒，见那里
    deadeye: {
      name: '神射', icon: '神', color: '#ffe2a6', tags: ['weapon', 'attack', 'projectile', 'phys'], kind: 'rdeadeye', weaponOnly: true, wtype: 'revolver', rgauge: true, sureCrit: true,
      wm: 1, basicOf: 'basic_revolver', basicSec: 1.6, time: 0.4, mana: 0, cd: 0, len: 22, width: 1.0,
      w: 2, kb: 1.2, poise: 40, stop: 60, move: 0.3,
      wclip: 'fire_revolver', // 举枪瞄准、到点一记后坐（双持时 world 换成双持的那一版）
      wt: { phases: [0.4], cancel: 0.45, dur: 0.6, clip: { dur: 0.78, at: 0.4 } },
      useMult: 1,
      desc: '瞄准 0.4 秒，朝准星打出一发贯穿直线的重弹，必定暴击，约合左轮普攻 {basicSec} 秒的伤害。',
      alt: '射程 22 米，打穿路上所有敌人，撞墙停下。削大量架势。伤害随武器、附加伤害与攻击速度成长。',
    },
    volley: {
      name: '万矢', icon: '矢', color: '#bfe8a0', tags: ['weapon', 'attack'], kind: 'rbuff', weaponOnly: true, wtype: 'huntbow', rgauge: true,
      // split：每支箭分成几支追踪箭，每支 mult 倍伤害；fan：散开的角度
      buff: { dur: 8, split: 5, mult: 0.4, fan: 50 },
      time: 0.4, mana: 0, cd: 0, w: 0, kb: 0, poise: 0, move: 0.5,
      wclip: 'r_huntbow',
      wt: { phases: [0.22], cancel: 0.4, dur: 0.5 },
      useMult: 0,
      desc: '8 秒内每支箭分裂成 5 支追踪箭（每支 40% 伤害）。',
    },
    pierceheart: {
      name: '一矢穿心', icon: '穿', color: '#e8f4ff', tags: ['weapon', 'attack'], kind: 'rbuff', weaponOnly: true, wtype: 'eagle', rgauge: true,
      buff: { dur: 8, crit: 100, pierce: 99 },
      time: 0.4, mana: 0, cd: 0, w: 0, kb: 0, poise: 0, move: 0.5,
      wclip: 'r_eagle',
      wt: { phases: [0.22], cancel: 0.4, dur: 0.5 },
      useMult: 0,
      desc: '8 秒内每支箭必定暴击，并贯穿所有敌人。',
    },
    overflow: {
      name: '元素满溢', icon: '溢', color: '#c9a6ff', tags: ['weapon', 'attack'], kind: 'rbuff', weaponOnly: true, wtype: 'runebow', rgauge: true,
      // 箭的伤害全部转成元素，火 → 冰 → 雷轮流；异常累积 × ailment；每次命中在目标处炸开半径 burst.r、burst.mult 倍伤害的同元素小爆炸
      buff: { dur: 8, ailment: 2, burst: { r: 2.2, mult: 0.4 } },
      time: 0.4, mana: 0, cd: 0, w: 0, kb: 0, poise: 0, move: 0.5,
      wclip: 'r_runebow',
      wt: { phases: [0.22], cancel: 0.4, dur: 0.5 },
      useMult: 0,
      desc: '8 秒内箭带上元素（火、冰、雷轮流），异常值累积翻倍，命中处炸开同元素的小爆炸。',
    },
    emberstorm: {
      name: '凛冬', icon: '凛', color: '#9fd8ff', tags: ['weapon', 'attack', 'cold'], kind: 'rbuff', weaponOnly: true, wtype: 'emberbow', rgauge: true, uskill: true, replaces: 'frostbind',
      // class-wpn-fix：只有凛羽用（烬铸技，顶替普通冰弓的霜结）
      // fan：每次射出几支箭（各 mult 倍伤害）；spark：冰晶改为跳 n 次、每跳 mult 倍；blast：被箭或冰晶打死的敌人碎成冰爆（半径 r、mult 倍冰霜伤害）
      buff: { dur: 8, fan: 3, mult: 0.75, spread: 16, spark: { n: 4, mult: 0.45 }, blast: { r: 3, mult: 0.6 } },
      time: 0.4, mana: 0, cd: 0, w: 0, kb: 0, poise: 0, move: 0.5,
      wclip: 'r_emberbow',
      wt: { phases: [0.22], cancel: 0.4, dur: 0.5 },
      useMult: 0,
      desc: '8 秒内每次射出 3 支寒冰箭，冰晶连跳 4 次、伤害更高；被它们打死的敌人碎成一圈冰爆。',
    },
    // 霜结（普通冰弓的武器技，class-wpn-fix，用户 2026-12-12）：拉弓 time 秒后，给 range 米内（量到敌人边缘）、从你这里看得见的至多 n 个敌人各钉一枚冰晶
    //   （离准星近的先挑）；fuse 秒后一起碎开：每枚对它钉着的敌人打一下（按冰弓普攻折算：basicOf / basicSec，全部冰霜，异常累积 + ailment%）。
    //   冰晶还没碎、钉着的敌人先死了：冰晶跳到 hop 米内最近的、还没钉冰晶的敌人身上（看得见的），没有就碎在原地。首领照常吃阈值和免疫
    frostbind: {
      name: '霜结', icon: '结', color: '#a8dcff', tags: ['weapon', 'attack', 'cold'], kind: 'rfrostbind', weaponOnly: true, wtype: 'emberbow', rgauge: true,
      wm: 1, basicOf: 'basic_emberbow', basicSec: 3.5, conv: { cold: 1 }, ailment: 100, time: 0.3, mana: 0, cd: 0,
      n: 6, range: 12, fuse: 1.0, hop: 4,
      w: 1, kb: 0.3, poise: 12, stop: 40, move: 0.5,
      wclip: 'fire_emberbow',
      wt: { phases: [0.3], cancel: 0.4, dur: 0.5, clip: { dur: 0.58, at: 0.3 } },
      useMult: 1,
      desc: '给 12 米内最多 6 个敌人各钉一枚冰晶，1 秒后一起碎开：每枚约合冰弓普攻 {basicSec} 秒的冰霜伤害，冻结累积翻倍。',
      alt: '只挑看得见的敌人，离准星近的先挑。目标在碎开前死掉，冰晶跳到 4 米内另一个敌人身上。伤害随武器、附加伤害与攻击速度成长。',
    },

    // ---------- 烬铸技：拿着烬铸武器时，R 上的武器技换成它专属的这一招（G.weaponSkill 按 G.UNIQUES[..].uskill 换） ----------
    // uskill：烬铸技（界面上带余烬框 / 余烬光）；replaces：它顶替的那个普通武器技。比普通武器技强、更花哨，冷却也长得多。
    // 千刃归烬（太刀）：在附近的敌人之间连闪至多 hops 次（每次闪 dash 秒、落地停 gap 秒；闪现途中无敌、不穿墙），
    //   每一闪对沿路和目标身边 splash 米内的敌人斩出 pass 倍武器伤害的一刀，并在这一闪的目标身上留下一道斩痕（别的挨了刀的留 side 道）；最后一闪之后 delay 秒收刀，所有斩痕一齐炸开：
    //   每道斩痕 cut 倍武器伤害（同一个敌人的斩痕合成一击结算），带着残刃的敌人每层残刃再多 mark 倍（残刃被吃掉）。
    //   range：每一闪找下一个目标的距离（从你此刻的位置量到敌人边缘）；第一闪取准星附近的
    ashcuts: {
      name: '千刃归烬', icon: '烬', color: '#ffb066', tags: ['weapon', 'attack', 'melee', 'phys', 'movement'], kind: 'ukatana', weaponOnly: true, wtype: 'katana', uskill: true, replaces: 'flashcut',
      wm: 1, time: 0.3, mana: 16, cd: 10, range: 7.5, hops: 6, dash: 0.08, gap: 0.075, width: 1.1, splash: 1.8, pass: 2.8, cut: 6.5, side: 0.5, mark: 6, delay: 0.42,
      w: 2, kb: 0.6, poise: 14, stop: 30, cutPoise: 45, cutStop: 160, move: 0,
      wclip: null, // 起手不另播动作：每一闪播影步的闪斩，最后播收刀「u_katana」
      wt: { phases: [0.05], cancel: 9, dur: 9 }, // 时长由连闪自己管（打完收刀才结束）
      useMult: 55.8, // 单体首领：6 闪 × (2.8 + 6.5)
      desc: '在准星附近的敌人间连闪至多 6 次，每刀留下斩痕；收刀时斩痕一齐炸开，残刃每层追加伤害。闪现途中无敌。', alt: '残刃会被吃掉。不穿墙；附近没有敌人时提前收手，一个都没有时不会施放。',
    },
    // 三相天灾（长杖）：在准星一带（最远 range，被墙挡住时落在墙前）召来 dur 秒的元素风暴，半径 radius。
    //   每 tick 秒落下一击，火 → 冰 → 雷轮流（每种都按它自己的元素伤害加成算），落点优先砸在范围里的敌人身上，炸开半径 hitR；
    //   每一击额外 ailment% 异常累积，冻结 / 爆燃 / 感电（以及三相共鸣）会在怪群里接连触发。
    //   风暴打出来的异常照常让首领的阈值变高（拿着三相之心也一样），首领不会被冻结
    tristorm: {
      name: '三相天灾', icon: '灾', color: '#ffd08a', tags: ['weapon', 'spell', 'area', 'fire', 'cold', 'light'], kind: 'ustaff', weaponOnly: true, wtype: 'staff', uskill: true, replaces: 'leyburst',
      // dur-tune：4 秒 / 每 0.2 秒 → 6 秒 / 每 0.3 秒，还是 20 击（总伤害、useMult 不变）
      edmg: [16, 24], elem: 'fire', time: 0.7, mana: 26, cd: 12, range: 14, radius: 4.6, dur: 6, tick: 0.3, hitR: 1.8, ailment: 120, delay: 0.35,
      w: 1, kb: 0.5, poise: 6, move: 0.25,
      wclip: 'u_staff',
      wt: { phases: [0.42], cancel: 0.7, dur: 0.95, clip: { dur: 1.0 } },
      useMult: 14, // 单体平均吃到的击数（20 击里大约七成落在同一个目标身上）
      desc: '在准星一带召来 6 秒元素风暴：陨火、冰棱、落雷轮流落下，共 20 击，优先砸向敌人，大幅累积异常值。', alt: '每一击按它自己的元素伤害加成计算。首领的阈值照常变高，不会被冻结。',
    },
    // 万魂降临（魂幡）：召来 n 位英灵（champ：伤害 / 生命按召唤物算——等级 = 武器物品等级 × 0.75，吃召唤物伤害 / 生命加成与继承），
    //   在准星一带（最远 range）落下，落地时各砸一圈（slam 倍英灵一击、半径 slamR），之后自动作战 life 秒，
    //   时间到了消散（拿着万魂旗时化作魂火炸开，同魂火轮回）。英灵不占仆从的数量上限。
    //   同时把你现有的召唤物全部治疗到满，并狂热 frenzy.dur 秒
    soulhost: {
      name: '万魂降临', icon: '降', color: '#7ff0d8', tags: ['weapon', 'spell', 'minion', 'phys'], kind: 'ubanner', weaponOnly: true, wtype: 'banner', uskill: true, replaces: 'soultide',
      champ: true, minion: 'wraith',
      dmg: { phys: [5, 7] }, time: 0.75, mana: 30, cd: 15, range: 9, n: 6, life: 40, dur: 8, rate: 0.75, reach: 1.0, move: 8.2, dr: 20, cap: 6,
      cleave: 3, arc: 170, inherit: 0.35, hold: 3, slam: 4, slamR: 2.2, spread: 2.6,
      w: 0, kb: 0.4, poise: 4,
      frenzy: { dur: 4, k: 0.3 },
      wclip: 'u_banner',
      wt: { phases: [0.5], cancel: 0.75, dur: 1.0, clip: { dur: 1.05 } },
      useMult: 1,
      desc: '在准星一带召来 6 位英灵打 8 秒，消失时变成魂火炸开。同时治满你的召唤物，让它们狂热 4 秒。', alt: '英灵落地时各砸出一圈冲击。伤害与生命按召唤物计算，吃召唤物加成与继承，不占仆从数量。',
    },
    // 灯海（长明的烬铸技，替换借火）：在身边一圈（半径 r）点起 n 盏灯，持续 dur 秒：阵里的敌人每 tick 秒挨 mult 倍 edmg 的灼烧，
    //   死在阵里的普通怪必定被续火点燃，召唤物在阵里攻速 +haste。冷却 cd 秒
    lampsea: {
      name: '灯海', icon: '海', color: '#ffd27a', tags: ['weapon', 'spell', 'fire', 'area', 'minion', 'duration'], kind: 'ulantern', weaponOnly: true, wtype: 'lantern', uskill: true, replaces: 'lendfire', fixElem: true,
      edmg: [9, 14], elem: 'fire', time: 0.6, mana: 24, cd: 15, n: 8, r: 4.5, dur: 6, tick: 0.5, mult: 1, haste: 0.3, move: 0.3, w: 0, kb: 0, poise: 3,
      wt: { phases: [0.35], cancel: 0.6, dur: 0.8 },
      useMult: 12,
      desc: '在身边点起一圈 8 盏灯，持续 6 秒：阵里的敌人持续灼烧，死在阵里的必定被续火点燃，召唤物在阵里攻速 +30%。',
      alt: '灯阵半径 4.5 米，灼烧每 0.5 秒一下。冷却 15 秒。',
    },
  };
  // 特殊弹的形状（class-d2b1）：按手里的枪。n 枚、每枚 k 份；gap 连发间隔（秒）、spread 每枚错开的角度；fan 扇面角度、rangeK 射程倍率；
  // move：施放时的移动速度倍率（左轮可以边走边打，别的照普通施法 0.4）。none：手里不是枪（只有没有职业的存档放得出来）
  G.ROUND_GUN = {
    gatling: { n: 3, k: 0.4, gap: 0.07, spread: 2.5 },
    revolver: { n: 1, k: 1.1, move: 0.8 },
    flamer: { n: 3, k: 0.4, fan: 24, rangeK: 0.6 },
    none: { n: 1, k: 1.1 },
  };
  // 按普攻折算的武器技（熔光炮台、焚天炎爆）：描述里的「{basicSec} 秒」按数值填上——火浪 basicSec + 火场每跳 burn.sec × 跳数，
  // 改 basicSec / burn.sec 时文字跟着变（技能卡上的数字本来就是实时算的）
  for (const id in G.SKILLS) {
    const s = G.SKILLS[id];
    if (!s.basicOf || typeof s.desc !== 'string') continue;
    const B = s.burn, sec = s.basicSec + (B && B.sec !== undefined ? Math.round(B.dur / B.tick) * B.sec : 0);
    // lang-en：先按模板查英文再填数（填完的句子不在英文表里，文件末尾的 G.i18n.walk 就换不到了）；中文 G.T 原样返回
    s.desc = G.T(s.desc).replace('{basicSec}', String(Math.round(sec * 10) / 10)).replace('{dur}', String(s.turret ? s.turret.dur : ''));
    s.useMult = sec / s.basicSec; // 单体整招按 ctx 一击的倍数（熔光炮台 1，焚天炎爆 = 5.6 / 3.3），和上面写的一致
  }
  // 混沌技能的前期补偿（只乘在 chaosEarly 的技能上）：倍率按宝石等级从 k0 / k1（1 级）缓缓降到 1（lvl 级），之后不变。
  // 先平后陡（1 − t²）：5–10 级的角色还能拿到大部分补偿，15 级（角色 20 级左右）收回到 0.75 倍的基础
  G.CHAOS_EARLY = { k0: 0.95, k1: 0.75, lvl: 15 };
  G.chaosEarlyK = function (lvl) {
    const E = G.CHAOS_EARLY, t = Math.min(1, Math.max(0, (lvl - 1) / (E.lvl - 1)));
    return (E.k1 + (E.k0 - E.k1) * (1 - t * t)) / E.k1;
  };
  // 武器技之外的技能：能学、能掉落、能放进技能栏的那些
  G.GEM_SKILLS = Object.keys(G.SKILLS).filter((id) => !G.SKILLS[id].weaponOnly);
  for (const id in G.SKILLS) {
    const sk = G.SKILLS[id];
    if (sk.combo) {
      sk.comboAvg = sk.combo.reduce((s, c) => s + c.mult, 0) / sk.combo.length; // 连击三段的平均倍率
      sk.comboStop = sk.combo.reduce((s, c) => s + c.stop, 0) / sk.combo.length; // 三段平均的顿帧毫秒数
      if (sk.basic) sk.time = sk.combo.reduce((s, c) => s + c.time, 0) / sk.combo.length; // 武器普攻的连招：平均段长（秒伤估算用）
    }
    if (sk.cyc) {
      // 施法武器普攻的出手节奏：平均段长、平均倍率（秒伤估算用）；疾咒每一下留的一层咒痕最终都会引爆，也摊进每一下
      sk.time = sk.cyc.reduce((s, c) => s + c.time, 0) / sk.cyc.length;
      sk.comboAvg = sk.cyc.reduce((s, c) => s + c.mult, 0) / sk.cyc.length + (sk.mark ? sk.mark.mult : 0);
    }
  }

  // ---------- 刻式（技能宝石 10 级起，每个宝石技能两种变体 A / B；不选就是「原式」） ----------
  // 原表深拷一份到 G.SKILL_BASE（启动时、还没有任何代码改过 G.SKILLS 的时候）；G.applyVariants（game.js）按 save.variants
  // 重新拼出 G.SKILLS[id] = 合并(原式, set)。没选刻式的技能 G.SKILLS[id] 就是原来那个对象，一字不差。
  // set：要覆盖的字段（普通对象按字段合并，数组和 null 整个替换，combo 换了会重算 comboAvg / comboStop）。
  // 第二版（variants-v2，用户嫌第一版「只是攻速慢了、伤害高了，没有机制上的变化，特效也几乎相同」）：每个刻式都加一条原式没有的规则，
  //   由 mech 标出、参数放在和 mech 同名的对象里，技能代码按 mech 分支（game.js「刻式第二版」一节、minions.js 里标着「刻式」的地方）。
  //   数值只用来补偿机制：单体按 useMult（一次施放对单体的倍率总和，含持续 / 触发的那部分）折算，
  //   cycle：持续存在的东西（环刃、雷桩、护涡）要隔多久补一次才能一直满编，秒伤按它算、不吃出手速度；cycleK：一下的平均间隔是 time 的几倍（收尾 / 起手摊进来）。
  // name 刻式名，desc 换掉技能说明，pack 怪群 / 首领上的取舍（技能页悬停显示）。对等表见 endgame-notes/variants-v2.md（单体 ±10%，光环按总秒伤 ±5%）。
  // 裂石击不做刻式（用户定：它要从可学技能里拿掉，近战的右键连段接替），所以是 14 个技能；G.VARIANTS 里没有的技能照常是原式（第一批新技能 skill-expand 的 6 个技能的刻式在第二批 skill-batch2 补齐，20 个宝石技能 × A / B）
  G.SKILL_BASE = JSON.parse(JSON.stringify(G.SKILLS));
  G.VARIANT_LVL = 10; // 技能等级到这一级才能选（技能等级 = round(角色等级 × 0.75)，见 game.js 的 G.gemFloor / G.skillLvl）
  // 对应的角色等级（= 13）：界面、提示一律按角色等级说，技能宝石没有等级了（gem-nolvl）
  G.VARIANT_CHAR_LVL = (function () {
    let L = 1;
    while (Math.round(L * 0.75) < G.VARIANT_LVL) L++;
    return L;
  })();
  // 每个技能第一次选免费，之后每换一次（含改回原式）付火星：G.smithVariantCost(角色等级)（见 G.SMITH.variant）
  // 技能点（skillpt-live，2026-12-11 用户定）：技能不再靠技能宝石，升级给技能点，在技能页花 1 点学会 1 个技能（和天赋点分开算）。
  // 2、3、4 级各 1 点（early），之后从 from 级起每 step 级 1 点（8、14、…、56），首次击败熄烛者再给 pin 点；起手技能白送，不花点。
  // 连起手一共最多 cap 个（定的时候 = 技能最多的掌灯人的池子；tower-star 把雷塔改给引星人以后池子最多 13 个，cap 不动、够学全）。按等级推算，存档里只记读档迁移来的 skPt（见 game.js 的 G.skillPoints）
  G.SKPT = { early: [2, 3, 4], from: 8, step: 6, pin: 1, cap: 14 };
  G.VARIANT_SAFE_R = 25; // 这么远以内有醒着的怪就算在战斗中，不能换
  G.VARIANT_NAME = { o: '原版', a: 'A', b: 'B' };
  G.VARIANT_GEN = 2; // 刻式的版本：存档里记着的比它小，读档时清空免费那一次并提示一次（第二版整个重做了，旧的选择意思变了）
  G.VARIANTS = {
    ember: {
      a: {
        name: '跳焰', pack: '打一条线；跳点之间打不到',
        desc: '火团贴地弹跳 4 次：首跳落在准星，之后每 3.5 米一跳，撞墙弹回。每跳小范围爆炸，留下 2.5 秒火地。', alt: '飞在半空时不碰敌人。',
        set: { mech: 'skip', dmg: { fire: [10.1, 15.6] }, speed: 16, useMult: 1.09, skip: { hop: 3.5, n: 4, min: 2, max: 10, r: 1.7, field: { r: 1.2, dur: 2.5, tick: 0.5, mult: 0.15 } } },
      },
      b: {
        name: '黏焰', pack: '慢 1.5 秒；怪群里一串串地炸',
        desc: '火团粘在第一个敌人身上，1.5 秒后引爆，并给附近至多 2 个敌人各粘一颗较弱的火团。', alt: '宿主先死就当场爆炸。最多往外传两代，已粘上的敌人不会再粘。',
        set: { mech: 'stick', explode: 0, stick: { fuse: 1.5, r: 1.9, spread: 2, sr: 4.5, gen: 2, k: 0.25 } },
      },
    },
    blade: {
      a: {
        name: '钉刃', pack: '不再穿透；钉住一只锯一片',
        desc: '利刃钉住第一个敌人 1.2 秒，随后原地旋转 3 秒，割伤身边的敌人。最多同时 3 把。', alt: '首领不会被定住。没碰到敌人就立在飞行尽头。',
        set: { mech: 'pin', wm: 0.77, pierce: 0, useMult: 1.3, pin: { dur: 3, r: 1.3, tick: 0.3, mult: 0.25, root: 1.2, max: 3 } },
      },
      b: {
        // dur-tune：每把 4 → 12 秒（约 1.3 秒补一把 → 4 秒补一把）；满 3 把的秒伤不变；魔力 4 → 12（每把转 3 倍久，每点魔力的伤害不变）；useMult / cycle 同比 ×3
        name: '环刃', pack: '要贴身；满 3 把后偶尔补一把',
        desc: '利刃绕着你转 12 秒，割伤碰到的敌人；再放多一把，最多 3 把。', alt: '满 3 把时替换最旧的那把。',
        set: { mech: 'orbit', tags: ['attack', 'projectile', 'phys', 'duration'], wm: 0.75, mana: 12, useMult: 15.54, cycle: 4, orbit: { r: 2.0, w: 7, dur: 12, max: 3, gap: 0.4, hr: 0.55 } },
      },
    },
    nova: {
      a: {
        name: '冰棱', pack: '只打 2 个；射程翻倍',
        desc: '光环：每隔片刻朝 9 米内最近的 2 个敌人各射一枚追踪冰棱，累积冰霜异常值。',
        set: { mech: 'shard', shard: { n: 2, range: 9, speed: 20 } },
      },
      b: {
        name: '冰爆', pack: '每跳略轻；一冻冻一片',
        desc: '光环：脚下定时冒出一圈冰刺；光环里的敌人被冻住时炸开冰爆，伤害周围敌人并灌入大量冰霜异常值。', alt: '首领被重度冰缓时同样炸开。',
        set: { mech: 'burst', dmg: { cold: [2.88, 4.32] }, burst: { r: 2.5, mult: 1.0, fill: 0.25, cd: 2 } },
      },
    },
    // 雷塔 A 雷桩：插下导雷桩（原来链雷的刻式，搬过来；mult / lmult 按雷塔的基础伤害折算；tower-star 起和雷塔一样按法术算）
    //      B 浮塔：一座小雷塔跟着你飘（只有晶体和环，没有塔座）；每 0.55 秒放一道轻的电（连锁 3 次、几乎不蓄、没有重雷），
    //        站着打是原式的 0.85 倍左右，换来走到哪打到哪
    arc: {
      a: {
        // dur-tune：每根 6 → 12 秒（约 2 秒补一根 → 4 秒补一根）；满 3 根的秒伤不变；魔力 8 → 16（每根电 24 下，每点魔力的伤害不变）；useMult / cycle 同比 ×2
        name: '雷桩', pack: '定点输出；约四秒补一根',
        desc: '在准星插下导雷桩（12 秒，最多 3 根），每 0.5 秒电击 6 米内最近的敌人；10 米内的桩连起电弧。', alt: '多了替换最旧的。穿过电弧的敌人也会挨电。电击范围吃范围加成。',
        set: { mech: 'pylon', tags: ['spell', 'area', 'light', 'duration'], mana: 16, useMult: 5.38, cycle: 4, ailment: 0, pylon: { dur: 12, max: 3, r: 6, tick: 0.5, mult: 0.224, link: 10, lw: 0.9, lmult: 0.104 } },
      },
      b: {
        name: '浮塔', pack: '跟着你走；每下轻一些',
        desc: '放出一座浮塔跟着你飘，持续 12 秒，每 0.55 秒放一道电，连锁 3 次。', alt: '只能有 1 座，再放替换旧的。施法速度越快，放电越勤。',
        set: { mech: 'follow', rate: 0.55, dmg: { light: [5.9, 13.7] }, tower: { charge: 0.12, heavy: null }, follow: { side: 1.4, back: 0.7, lift: 1.1, lag: 6 } },
      },
    },
    meteor: {
      a: {
        name: '熔核', pack: '配火焰技能更强（首领约 ×1.4）',
        desc: '落地伤害较低，留下熔核 6 秒：你的火焰伤害打中熔核旁的敌人时再炸一次（最多 4 次），消散时再炸一下。', alt: '每 0.8 秒最多引爆一次。',
        set: { mech: 'core', useMult: 1.02, core: { k0: 0.6, r: 2.6, dur: 6, mult: 0.12, n: 4, gap: 0.8, end: 0.42 } },
      },
      b: {
        name: '犁焰', pack: '打一条 8 米的沟',
        // dur-tune：火沟 3 → 6 秒，每 0.5 → 1 秒一跳（还是 6 跳 × 0.03，总伤害不变），比冷却 5 秒留得久
        desc: '陨石落在准星后顺瞄准方向犁出 8 米，把敌人掀向两侧，留下 6 秒火沟。', alt: '撞墙就停。',
        set: { mech: 'plough', useMult: 1.0, plough: { k0: 0.55, r: 2.4, len: 8, w: 1.6, mult: 0.3, t: 0.6, field: { r: 1.3, dur: 6, tick: 1, mult: 0.03 } } },
      },
    },
    blink: {
      a: {
        name: '残像', pack: '适合闪离怪群；落点一击变轻',
        desc: '落地一击较轻；原地留下残像，嘲讽 7 米内的敌人 1.5 秒（首领 1 秒）后炸开。',
        set: { mech: 'decoy', useMult: 1.08, decoy: { k0: 0.45, r0: 2.4, taunt: 7, dur: 1.5, boss: 1.0, r: 3.5, mult: 0.65, hp: 99999 } },
      },
      b: {
        name: '换影', pack: '只换一个；首领改削架势',
        desc: '与准星附近的一个敌人换位，定身 1 秒并重击；落点身边的敌人挨半下。首领换不动，改为闪到它身后削 3 倍架势。',
        set: { mech: 'swap', swap: { seek: 4, stun: 1.0, r: 2.4, side: 0.5, poise: 3 } },
      },
    },
    whirl: {
      a: {
        name: '掷旋', pack: '打一条线；你可以边走边放别的',
        desc: '把旋转的武器朝准星掷出 4–9 米，在尽头悬停后飞回，全程伤到碰到的敌人。再按一次提前召回。',
        set: { mech: 'throw', wm: 1.1, time: 0.45, mana: 8, useMult: 5, cycle: 2.25, throw: { range: 9, min: 4, speed: 16, hover: 0.6, trip: 1.8, r: 1.6, gap: 0.3, cap: 5 } },
      },
      b: {
        name: '旋涡斩', pack: '吸怪聚拢；每下变轻',
        desc: '按住旋转，每下把 5 米内的敌人吸向你；松手或转满 6 下时砸地收尾，转得越久越重。每下最多绞到离你最近的 9 个敌人。', alt: '翻滚或施放别的技能会停下，不砸地。砸地也最多砸到最近的 9 个。',
        set: { mech: 'pull', wm: 0.65, useMult: 1.36, cycleK: 1.194, pull: { r: 5, v: 5, max: 6, slam: 0.36, sr: 3.5, cap: 9 } }, // cap：每下 / 砸地最多绞到最近的 9 个（聚成一团时原来是同装备别的技能的 1.87 倍，用户定压到 1.2 倍以内；散开、单体不变）
      },
    },
    shadestep: {
      a: {
        name: '影印', pack: '每刀变轻；松手一齐引爆',
        desc: '自动闪砍，每刀烙一层影印（最多 3 层）；砍到满层的敌人当场引爆，松手时全部引爆，叠得越多越痛。', alt: '最多 8 层，普攻命中和时间都能攒；每刀耗 1 层，暴击不耗。层数用完、附近没有敌人时影印也会全部引爆。闪现瞬间无敌；选中破绽敌人直接处决。',
        set: { mech: 'mark', wm: 0.35, useMult: 1.71, mark: { max: 3, mult: 0.95, dur: 4 } },
      },
      b: {
        name: '影分', pack: '每刀变轻；目标被击退时补刀落空',
        desc: '自动闪砍，每刀在目标另一侧留下分身，0.3 秒后补砍一刀（较轻）。', alt: '最多 8 层，普攻命中和时间都能攒；每刀耗 1 层，暴击不耗。分身补的那刀不耗层。闪现瞬间无敌；选中破绽敌人直接处决。',
        set: { mech: 'clone', wm: 0.42, useMult: 1.43, clone: { delay: 0.3, mult: 0.46 } },
      },
    },
    thrall: {
      a: {
        name: '骸弓', pack: '后排输出；不挡怪',
        desc: '召唤骸骨射手：站在 5 米外射骨箭，贯穿 1 个敌人；敌人贴近时后退。上限 3 具。',
        set: { mech: 'archer', dmg: { phys: [10.45, 14.25] }, reach: 9, cleave: 0, archer: { keep: 5, flee: 2.5, speed: 24, pierce: 1 } },
      },
      b: {
        name: '骸爆', pack: '更脆；倒下后自己拼回来',
        desc: '召唤骸骨剑士：生命较低，倒下时炸开骨片，3 秒后原地重组（不耗魔力）。上限 3 具。', alt: '重组不占自动召唤的间隔。',
        set: { mech: 'bone', life: 37.8, bone: { r: 2.5, mult: 2, back: 3 } },
      },
    },
    colossus: {
      a: {
        name: '磐垒', pack: '只扛不打；护域跟着守像走',
        desc: '守像跟着你，嘲讽周围的敌人（含首领），撑起 6 米护域：里面你和召唤物受到的伤害 −20%，敌人变慢。守像本身不造成伤害。', alt: '护域以守像为圆心，跟着它走。',
        // 2026-11-25 用户：「不能跟着我动吗？……嘲讽加回来吧，就加减伤光环但是不输出」。原来是扎根不动（move 0）、不嘲讽、只砸走进来的敌人
        set: { mech: 'bastion', bastion: { r: 6, dr: 20, slow: 0.25 } },
      },
      b: {
        name: '掷岩', pack: '11 米远程；砸中就嘲讽',
        desc: '守像跟着你，朝 11 米内的敌人抛掷巨石，落地砸开一圈，砸中的敌人转去打它。减伤降到 15%。', alt: '同一个敌人 7 秒内只被嘲讽一次。',
        // 2026-11-25（dev-48）：召唤师机器人里掷岩没有嘲讽，倒下 3.3 次、受伤 13.3 倍生命（原式 0.4 次 / 3.4 倍）。砸中嘲讽：小怪和首领都是 1.5 秒（首领原来想给 1 秒，dev-48 定 1.5），同一个敌人每 7 秒最多一次
        set: { mech: 'boulder', taunt: null, dr: 15, reach: 11, boulder: { keep: 6, r: 2.6, flight: 0.8, taunt: 1.5, tauntBoss: 1.5, tauntCd: 7 } },
      },
    },
    pyre: {
      a: {
        name: '焰田', pack: '怪站在火地上最痛',
        desc: '火弹较轻，落地留下 3 秒火地。焰蓄满时改放「燎原」：场上所有火地同时爆燃。上限 2 位。',
        set: { mech: 'field', tags: ['spell', 'minion', 'summon', 'fire', 'projectile', 'area', 'duration'], dmg: { fire: [9, 13.5] }, field: { r: 1.6, dur: 3, tick: 0.5, mult: 0.15, burst: 1.8, br: 2.0 } },
      },
      b: {
        name: '魂链', pack: '首领战强；清群弱',
        desc: '不掷火弹，一直对目标引导灼链，烧同一目标 3 秒后伤害翻倍；分出一道细链烧旁边一个敌人（伤害减半）。上限 2 位。',
        set: { mech: 'link', link: { tick: 0.2, k0: 0.103, k1: 0.206, ramp: 3, side: 0.5, sr: 5 } },
      },
    },
    blackhole: {
      a: {
        name: '双极', pack: '拉成一排；覆盖面小',
        desc: '在准星两侧各开一个小黑洞（相距 6.5 米），持续 6 秒；之间的引力索把敌人拽成一排，索上同样受伤。每跳最多伤到最近的 13 个敌人。',
        alt: '「最近」按离引力索的距离算。最多同时存在 2 对，多了顶掉最老的。',
        set: { mech: 'twin', radius: 2.0, twin: { gap: 6.5, w: 0.9 } },
      },
      b: {
        name: '坍缩', pack: '怪越多越重；每跳较轻',
        desc: '黑洞持续 6 秒，伤到敌人就长大。期间再按一次当场坍缩，伤害按攒下的质量；不按则结束时坍缩，伤害减半。每跳最多伤到最近的 8 个敌人，坍缩最多砸到 7 个。',
        alt: '「最近」按离黑洞中心的距离算。最多同时存在 2 个，多了顶掉最老的（不坍缩）。',
        set: { mech: 'collapse', dur: 6, tick: 0.375, dmg: { chaos: [2.93, 4.35] }, // class-quickwins Q7：跟着原式 +25%（刻式单体对等）
         useMult: 20, cap: 8, collapse: { cap: 30, k0: 0.8, k1: 0.2, end: 0.5, grow: 40, r: 1.2, hit: 7 } },
      },
    },
    vortex: {
      a: {
        // 光环（用户嫌「3 秒按一次反人类」）：放在技能栏上就常驻，三团一直绕着你转，保留魔力 20% 代替每次的消耗（三个光环一起约 63%，用户定的）。
        //   实测（huwo-tools/h-lab.mjs，单体 / 16 只怪群，相对原式）：原来一好就按 0.97 / 0.99，按实际节奏约 3.4 秒补一次（3 秒寿命 + 0.55 秒出手 + 反应）0.80 / 0.84；
        //   常驻光环每跳伤害原样是 0.89 / 0.92，略低于对等区间，每跳 +3%（[1.3, 2.04] → [1.34, 2.1]）落到 0.9 以上——仍低于原来满在场，换来的是一直占着 20% 魔力、不占出手。
        //   useMult / cycle：按实测定（每秒 3.97 跳的口径，G.variantRatio 和实测单体对得上）；照搬原来的 17.6 跳 ÷ (3 秒在场 + 1 秒冷却) = 4.4 会比实测虚高约 10%。
        //   光环不吃出手速度、没有冷却。time：每隔几秒按此刻的属性刷新一次三团的 ctx
        name: '护涡', pack: '只绞贴身的；常驻吞弹',
        desc: '光环：三团黑旋风一直绕着你转，绞伤并拽来身边的小怪，吞掉碰到的敌方弹丸。', alt: '放进技能栏即生效，不用按键；拿下技能栏立刻消散。每个敌人在旋风里每 0.2 秒挨一跳，首领拽不动。多重投射加旋风的团数。',
        set: { mech: 'guard', kind: 'aura', tags: ['spell', 'projectile', 'area', 'chaos', 'aura'], mana: 0, cd: 0, reserve: 20, time: 0.5, life: 3, dmg: { chaos: [1.34, 2.1] }, useMult: 3.97, cycle: 1, guard: { r: 2.4, w: 3.5, pull: 2.2 } },
      },
      b: {
        name: '汇涡', pack: '同一处连放越滚越大',
        desc: '三团较慢的黑旋风相互靠拢，撞到一起合成更大的一团：范围更大、更持久，最多 5 层。每跳较轻。', alt: '附近没有别的旋风时拐向最近的敌人，压在它身上就放慢。合成后的跳数是合进来的几团相加；没散的旋风会和下一次施放的合到一起。',
        set: { mech: 'merge', tags: ['spell', 'projectile', 'area', 'chaos'], speed: 7, life: 3, spread: 28, dmg: { chaos: [1.86, 2.91] }, useMult: 4.9, latch: { t: 0, max: 0 }, merge: { seek: 8, turn: 3, cap: 3, max: 5, life: 1.2, after: 0.35 } },
      },
    },
    blackflame: {
      a: {
        name: '蚀印', pack: '没叠满就死的层数浪费',
        desc: '光环：附带的黑焰减半，另一半给敌人叠蚀印；满 6 层炸开，对它和身边敌人造成攒下的混沌伤害。',
        set: { mech: 'brand', flame: { k0: 3, k1: 0.125, cap: 7.5 }, brand: { n: 6, r: 2 } },
      },
      b: {
        name: '传焰', pack: '慢一点到；越跳越旺',
        desc: '光环：每一击改为点上黑焰，2 秒内烧完同样多的混沌伤害；宿主死时余焰跳到 6 米内最近的敌人，每跳 +25%（最多 3 跳）。',
        set: { mech: 'dot', flameDot: true, dot: { dur: 2, jump: 6, k: 1.25, max: 3 } },
      },
    },

    // ---------- 第一批新技能的刻式（skill-batch2）：每个刻式一条新规则，单体按 G.variantRatio 对等（[0.9, 1.1]），在自己的场面里赢原式 ----------
    // 冰脊 A 岔脊：主脊照旧，打中的前 max 个敌人脚下各向两侧横刺一道 len 米的岔脊（k 倍伤害，这一次施放打过的不再打）。k 0.5 → 0.4：16 只的静止怪群里原来是其它最好的法术（跳焰 / 黏焰）的 1.23 倍，收到 1.2 倍以内
    //      B 冰枪：细长冰枪 len 12 米、几乎同时刺到头，扎中第一个敌人就停，额外累积冰霜异常值
    frostline: {
      a: {
        name: '岔脊', pack: '主脊略轻；怪散开时多打几只',
        desc: '冰脊照常刺出 8 米；打中的前 3 个敌人脚下再向两侧各刺出 3 米的岔脊。', alt: '岔脊伤害为主脊的四成，这一次已经打中的敌人不会再挨岔脊。',
        set: { mech: 'fork', dmg: { cold: [12, 17.5] }, fork: { len: 3, width: 1.0, k: 0.4, max: 3 } },
      },
      b: {
        name: '冰枪', pack: '只扎一只；射程 12 米',
        desc: '朝准星刺出一道 12 米的细冰枪，扎中第一个敌人就停，大幅累积冰霜异常值。', alt: '冰枪几乎同时刺到头，被墙挡住就停。',
        set: { mech: 'lance', dmg: { cold: [14, 20.5] }, len: 12, width: 0.7, segT: 0.015, ailment: 60 },
      },
    },
    // 坠凌 A 重凌：不下冰凌雨，delay 秒后落一根大冰凌（半径 radius），伤害约等于单体吃到的冰凌之和
    //      （重凌 ×0.97：实验里单体是原式的 1.22 倍——原式的 useMult 7.5 按 7.5 根算，实际每 5 根有 2 根随便落，单体只中约 6 根；收到约 1.18 倍，怪群照样大胜）
    //      B 随凌：冰凌雨跟着你走（圈心每一根都按你此刻的位置），半径 3 米、3 秒 12 根
    icefall: {
      a: {
        name: '重凌', pack: '慢 1 秒落地；怪走开就落空',
        desc: '1 秒后在准星处砸下一根巨大的冰凌，半径 2.4 米内的敌人都受到整根的伤害。', alt: '落点会先画出范围。不再是持续技能，绵延不生效。首领不会被冻结。',
        // cd / mana 写死成原来的 4 秒 / 18（dur-tune 把原式改成了 6 秒 / 27；重凌是一下砸完的，不跟着变）
        set: { mech: 'slam', tags: ['spell', 'area', 'cold'], dmg: { cold: [46, 68.8] }, useMult: 1, radius: 2.4, // class-quickwins Q7：跟着原式 +15%
        cd: 4, mana: 18, slam: { delay: 1.0, fall: 0.3 } },
      },
      b: {
        // dur-tune：3 秒 / 冷却 4 / 12 根 → 8 秒 / 冷却 8 / 每 1/3 秒一根（24 根）：每秒 3 根、每根伤害不变；魔力 18 → 36（每根 1.5 不变）；useMult 8 → 16
        name: '随凌', pack: '圈小一点；边走边打',
        desc: '冰凌雨跟着你走：8 秒内在你身边 3 米落下 24 根冰凌，优先砸向最近的敌人。', alt: '圈心跟着你移动，施放更快。冷却 8 秒，正好接上下一场。回响镶不上。首领不会被冻结。',
        set: { mech: 'follow', dmg: { cold: [5.26, 7.9] }, time: 0.4, radius: 3.0, dur: 8, tick: 1 / 3, cd: 8, mana: 36, useMult: 16 },
      },
    },
    // 迸电 A 闪迸：先朝准星冲出至多 max 米（撞墙截断，停在第一个敌人前 stop 米；冲刺本身不无敌），落地再放这一圈
    //      B 聚雷：只打最近的 1 个；连着第 n 下打中同一个敌人时过载（k 倍），普通怪眩晕 stun 秒（每个敌人 scd 秒一次），精英 / 首领改为 poise 倍削架势
    discharge: {
      a: {
        name: '闪迸', pack: '每下略轻；冲进怪堆再炸',
        desc: '变成一道电光朝准星冲出最多 5 米，落地时电击身边 3.2 米内最近的 4 个敌人。', alt: '撞墙就停，冲到敌人身前 1 米停下。冲刺途中不无敌。',
        set: { mech: 'dash', dmg: { light: [3.68, 21.16] }, dash: { max: 5, stop: 1.0 } },
      },
      b: {
        name: '聚雷', pack: '只打一个；打怪群很弱',
        desc: '只电击身边最近的 1 个敌人；连着第 3 下打中同一个敌人时过载，伤害翻倍。', alt: '过载使普通敌人眩晕 0.5 秒（每个敌人 2 秒最多一次），精英和首领改为 3 倍削架势。换了目标就重新数。',
        set: { mech: 'focus', dmg: { light: [3.28, 18.86] }, maxHit: 1, useMult: 1.3333, focus: { n: 3, k: 2, stun: 0.5, scd: 2, poise: 3 } },
      },
    },
    // 引雷 A 游雷：没有加成，也不减速；连锁 3 次、每跳最远 jump 米
    //      B 锁雷：不连锁（连锁辅助镶不上），4 秒叠到 +150%；目标死了加成转到它身边 carry 米内最近的敌人
    tether: {
      a: {
        name: '游雷', pack: '没有加成；走着打不吃亏',
        desc: '按住牵出电流，每秒 5 跳，连到另外 3 个敌人；不叠加成，牵引时照常走动。', alt: '连锁每跳最远 9 米。松手、翻滚或施放别的技能即停。',
        set: { mech: 'roam', dmg: { light: [1.48, 9.18] }, useMult: 1, move: 0.85, chain: 3, jump: 9, ramp: { perSec: 0, max: 0 } },
      },
      b: {
        name: '锁雷', pack: '不连锁；起手慢，越久越痛',
        desc: '按住锁住一个敌人，不再连锁；站定引满 4 秒，伤害最高 +150%。', alt: '目标倒下时加成转到它身边 6 米内最近的敌人。走动、停手或 0.5 秒没接上敌人都会清空加成。连锁镶不上。',
        set: { mech: 'lock', noSup: ['echo', 'chain'], dmg: { light: [0.8, 4.96] }, useMult: 2.1, chain: 0, ramp: { perSec: 37.5, max: 150 }, lock: { carry: 6 } },
      },
    },
    // 散钉 A 环钉：count 枚铁钉朝四周均匀散开（多重投射再加），同一个敌人最多中 2 枚
    //      B 钩钉：扇形照旧，铁钉不击退，改为把敌人往你身边拽 d 米（每枚；精英减半，首领拽不动）
    nails: {
      a: {
        name: '环钉', pack: '被围时最强；远处单体只中一枚',
        desc: '朝四周掷出一圈 6 枚铁钉，射程约 6.5 米，同一个敌人最多中 2 枚。', alt: '每枚都会击退、削架势。多重投射加钉子。',
        set: { mech: 'ring', wm: 0.943, count: 6, hitCap: 2, useMult: 2, life: 0.22 }, // imbue 批：原式 wm 0.42 → 0.66 之后按比例补上（单体对等 0.95），一圈 12 → 6 枚、射程不变（怪群 / 散开 / 单体都不比改之前弱，规则 (a) ≤ 1.12）
      },
      b: {
        name: '钩钉', pack: '每枚略轻；把怪拽到身前',
        desc: '扇形掷出 4 枚带钩铁钉，每中一枚把敌人往你身边拽 0.5 米。', alt: '不再击退。精英只拽一半，首领拽不动。贴近时最多 3 枚打中同一个敌人。',
        set: { mech: 'hook', wm: 0.629, count: 4, kb: 0, hook: { d: 0.53, elite: 0.5 } }, // imbue 批：wm 按原式比例补上（单体对等 0.95），7 → 4 枚（散开的怪群不超规则 (a)；贴脸单体照样中 3 枚）
      },
    },
    // 放血 A 血镰：交叉两刀化成一道往前飞的血镰（6.5 × 1.5 米的直线，撞墙截断），流血 60%
    //      B 剜创：身前 50° 的窄刺，够得更远；它打中的敌人身上最多叠 8 层流血（平常 6 层），流血 85%（出手一秒约 1.7 下、4 秒叠到约 6.8 层，层数上限放宽只多出 0.8 层，比例再补一点）
    rend: {
      a: {
        name: '血镰', pack: '流血较少；隔着 6 米也砍得到',
        desc: '挥出一道往前飞的血镰，打中 6.5 米内一条线上的敌人，让它们流血：4 秒内再受到这一击物理伤害的 60%。', alt: '被墙挡住就停。每个敌人最多 6 层流血，满了顶掉最弱的一层。',
        set: { mech: 'wave', wm: 1.52, bleed: 60, // class-quickwins Q7：跟着原式 ×1.4/0.9
        st: { shape: 'line', len: 6.5, width: 1.5, mult: 1, dir: 1, cross: false, w: 0, stop: 40, kb: 0.4, poise: 12, fx: 'rendWave' } },
      },
      b: {
        name: '剜创', pack: '只刺身前一小片；单体更痛',
        desc: '朝身前窄窄刺出一刀，够到 3.4 米，让敌人流血：4 秒内再受到这一击物理伤害的 85%。', alt: '被它刺中的敌人最多可叠 8 层流血（平常 6 层），满了顶掉最弱的一层。',
        set: { mech: 'gouge', bleed: 85, bleedCap: 8, st: { shape: 'arc', range: 3.4, arc: 50, mult: 1, dir: 1, cross: false, w: 0, stop: 40, kb: 0.4, poise: 12 } },
      },
    },
    // ---------- 特殊弹的刻式（class-d2b1）----------
    // ---------- 装填的刻式 = 元素（imbue-merge，2026-12-12）：原式铁水 / A 雷楔 / B 霜霰 ----------
    // 学会就能选（G.VARIANT_LEARN，不等 G.VARIANT_LVL）；原式也有自己的名字和说明（G.VARIANT_O），刻式那一行三个按钮写元素名，不写「原版」/ A / B。
    // 原来六种 A / B（余温 / 连溅 / 速放 / 重钉 / 冰环 / 凝寒）去掉；每种元素就是原来那个装填的原式。
    // 只改了霜霰的冰屑扇面：50° × 3.2 米 → 90° × 3.6 米（平衡实验 24 个种子：原来的冰环打会死的怪群比原式多 5–7%，
    //   放宽后机炮 / 左轮打怪群回到冰环的 1.01 / 0.99，仍不如铁水；单体 / 精英不变）
    imbue: {
      a: {
        name: '雷楔', pack: '闪电；钉满 3 枚放电',
        desc: '开关：装上后，你的子弹、钉子都附带闪电伤害，每一击在敌人身上钉一枚雷楔，钉满 3 枚就放电，再连到附近 2 个敌人。保留 15% 魔力。',
        alt: '放电造成这 3 枚伤害之和的 20%，连到的敌人各受放电的 10%。一次出手对同一个敌人只钉 1 枚、最多放 1 次电，4 秒没再钉就散掉。装上后 1 秒内不能卸下。',
        set: { icon: '楔', color: '#a69cff', tags: ['imbue', 'light'], elem: 'light', full: '雷楔装填',
          imbue: { add: 6, addLv: 0.15, ailment: 20, splash: null, wedge: { n: 3, zap: 0.2, r: 4, chain: 2, chainK: 0.1, keep: 4 } } },
      },
      b: {
        name: '霜霰', pack: '冰霜；冰屑穿过身后',
        desc: '开关：装上后，你的子弹、钉子都附带冰霜伤害，大幅累积冰缓，打被冰缓的敌人伤害 +4%；穿过或打死敌人时从它背后炸出冰屑。保留 15% 魔力。',
        alt: '冰屑是 90° 扇面、3.6 米，每个敌人受到那一枚 30% 的伤害。「穿过」只算贯穿，弹开（连锁）不算。一次出手最多炸 1 次，每秒最多 4 次。装上后 1 秒内不能卸下。',
        set: { icon: '霰', color: '#a8e4ff', tags: ['imbue', 'cold'], elem: 'cold', full: '霜霰装填',
          imbue: { add: 8, addLv: 0.2, ailment: 60, chilled: 4, splash: null, shard: { arc: 90, len: 3.6, k: 0.3, perSec: 4 } } },
      },
    },
    // 反冲弹 A 压膛（recoil-shotgun 改成收束的霰弹）：不后退，端稳 0.3 秒（time 0.6，出手在 time × 0.5），锥面收到 10°、射程 14 米、6 米内不减弱，每粒还能再穿 1 个敌人
    //        B 震膛：照样后退，起跳的地方震出一圈冲击（半径 r、k 份，把贴身的怪推开 kb）；霰弹每粒 ×1.7 / 1.8（和原来的重弹 ×1.7 对 ×1.8 一样）
    recoil: {
      a: {
        name: '压膛', pack: '不后退；收束的霰弹打得远、能穿',
        desc: '不后退，端稳 0.3 秒，打出一束收紧的霰弹（7 粒），射程 14 米，每粒能多穿 1 个敌人。', alt: '锥面 10°，6 米外越远越弱。冷却 3 秒。',
        set: { mech: 'choke', push: null, time: 0.6, range: 14, pellet: { cone: 10, coneMax: 40, range: 14, near: 6, far: 0.6, pb: 1.2, pierce: 1 }, tags: ['attack', 'projectile', 'phys'] },
      },
      b: {
        name: '震膛', pack: '退开时把贴身的怪推开',
        desc: '照样后退 3.5 米，起跳的地方震出一圈冲击（半径 2.5 米），把贴身的怪推开。霰弹伤害 −6%。', alt: '冲击受到 60% 伤害。遇墙就停，不会推出首领场地。',
        set: { mech: 'shock', pellet: { k: 0.614 }, shock: { r: 2.5, k: 0.6, kb: 2.2 }, useMult: 4.3, tags: ['attack', 'projectile', 'area', 'phys', 'movement'] },
      },
    },
    // ---------- D2b-2 的刻式（class-d2b2）----------
    // 绊雷 A 连环：炸开时朝两侧弹出 n 枚小雷（离雷 d 米，delay 秒后落地就炸，半径 r、各 k 份）；绊雷本身半径 2.4 → 1.8
    //      B 钉索：不炸，弹出 n 道铁索把 r 米内最近的 n 个敌人钉住 t 秒（精英 × elite，首领不钉、减速 bossSlow 持续 t 秒）。
    //             原稿伤害 ×0.5：刻式的单体对等（±10%）要它和原式打单体一样，改成 ×0.9（wm 2.35）、只拴最近的 3 个（怪多时打得少）
    snare: {
      a: {
        name: '连环', pack: '怪多时多炸两下；单体照原版',
        desc: '绊雷炸开时朝两侧弹出 2 枚小雷，落地就炸（各 ×0.5）。绊雷本身炸得小一点（半径 1.8 米）。', alt: '小雷离绊雷 2.6 米、半径 1.6 米。',
        set: { mech: 'cluster', radius: 2.4, cluster: { n: 2, d: 2.6, r: 1.6, k: 0.5, delay: 0.3 } },
      },
      b: {
        name: '钉索', pack: '控住最近的 3 个；怪多时打得少',
        desc: '绊雷不炸，弹出 3 道铁索，把 3 米内最近的 3 个敌人钉住 1.5 秒（精英减半，首领只减速），伤害 ×0.9。', alt: '首领减速 40%，持续 1.5 秒。',
        set: { mech: 'tether', root: { r: 3, n: 3, t: 1.5, elite: 0.5, bossSlow: 0.4 }, wm: 2.35, gunSec: 0.72 },
      },
    },
    // 烬甲 A 回火：减伤少一些、开得久一些，开着时你亲手的每一击回 heal% 最大生命（每 gap 秒最多一次）
    //      B 迸烬：只开 dur 秒、减得多；结束时把这期间挡下的伤害炸回身边（半径 r：倍率 base + 挡下的伤害 ÷ 最大生命 × per，额外最多 +cap）
    brace: {
      a: {
        name: '回火', pack: '边打边回血；减伤少一些',
        desc: '烬甲开 8 秒，受到的伤害 −25%；开着时你每打中一下回 1% 最大生命。', alt: '每 0.25 秒最多回一次（每秒最多 4%）。召唤物打中的不算。',
        set: { mech: 'mend', guard: { dur: 8, dr: 25, heal: 1, gap: 0.25 } },
      },
      b: {
        name: '迸烬', pack: '只开 4 秒；结束时把挨的打炸回去',
        desc: '烬甲只开 4 秒，受到的伤害 −55%；结束时炸开一圈余烬（半径 3 米），挡下的伤害越多越痛。', alt: '基础 ×1.2，挡下相当于最大生命 10% 的伤害多 +0.4，最多 +3。一半伤害是火焰。',
        set: {
          mech: 'burst', guard: { dur: 4, dr: 55 }, burst: { r: 3, base: 1.2, per: 4, cap: 3 },
          tags: ['attack', 'area', 'phys', 'fire', 'duration'], wm: 1, conv: { fire: 0.5 }, w: 1, kb: 1.4, poise: 30, stop: 60, useMult: 1.6,
        },
      },
    },
    // 燎地 A 燎原：扇面里三道短一些、窄一些的浪（共用「每个敌人只挨一次浪」），浪推过的地方烧成火沟（strip：宽 w、dur 秒、每 tick 秒 mult 份；几段叠着只烧一份）
    //      B 熔涌：一道又慢又宽的重浪，推到准星那一处（4–10 米）喷发一次（erupt：半径 r、k 份）；爆炸更大
    scorch: {
      a: {
        name: '燎原', pack: '三道浪摊成扇面；身后烧出火沟',
        desc: '改成朝扇面放出三道浪（各长 8 米，×1.5），打中的敌人炸开（波及 1.6 米，×1.2）；浪推过的地方烧 3 秒。', alt: '扇面 40°。每个敌人只挨一次浪。火沟宽 1.2 米，每 0.5 秒 ×0.2，几条叠着只烧一份。同一个敌人最多被炸 2 次。',
        set: {
          mech: 'fan', wm: 1.5, wave: { n: 3, fan: 40, len: 8, half: 0.75, dur: 0.42 }, blast: { r: 1.6, k: 0.8, cap: 2, delay: 0.06 },
          strip: { w: 1.2, dur: 3, tick: 0.5, mult: 0.13, max: 24 }, useMult: 2.4, // 单体：浪 + 爆炸（1.8）+ 站在火沟里约 0.6（mult 按这一式的 ×1.5 算：每跳约 ×0.2 武器伤害）
          tags: ['attack', 'area', 'phys', 'fire', 'duration'],
        },
      },
      b: {
        name: '熔涌', pack: '一道慢而宽的重浪；推到准星那一处喷发',
        desc: '改成一道又慢又宽的重浪（×0.6），推到准星那一处喷发（半径 3.5 米，×1.8）；打中的敌人炸得更大（2.6 米，×1.2）。', alt: '浪宽 3 米多，最远 10 米、最近 4 米。喷发把敌人往外推，削大量架势。同一个敌人最多被炸 2 次。',
        set: { mech: 'surge', wm: 1, kb: 1.6, poise: 36, stop: 60, wave: { n: 1, fan: 0, len: 10, half: 1.6, dur: 0.8, toAim: true, dmin: 4, k: 0.6 }, blast: { r: 2.6, k: 1.2, cap: 2, delay: 0.08 }, erupt: { r: 3.5, k: 1.8, delay: 0.05 }, useMult: 3.6 }, // 单体：浪 0.6 + 爆炸 1.2 + 喷发 1.8
      },
    },
    // 心火 A 护火：不转火、不炸，每次近战命中叠一层护火（每层受到的伤害 −dr%，最多 max 层，keep 秒没打中就全掉），
    //             身边 r 米的敌人每 tick 秒被灼烧（k 份心火的伤害，全火焰）
    //      B 连烬：余烬炸得更大（半径 3），被余烬炸死的也会接着炸（最多传 chain 代；传 3 代时打怪群是别的第二格的 1.4–1.9 倍，只传一代）
    heartfire: {
      a: {
        name: '护火', pack: '扛着打；不加伤',
        desc: '不加伤，每次近战命中叠一层护火（每层受到的伤害 −3%，最多 8 层），贴身的敌人每秒被灼烧。', alt: '4 秒没打中护火全掉。灼烧半径 2.2 米。',
        set: { mech: 'ward', hbuff: { dur: 16, conv: 0 }, burst: null, ward: { dr: 3, max: 8, keep: 4, r: 2.2, tick: 1, k: 0.25 }, useMult: 0.25 },
      },
      b: {
        name: '连烬', pack: '怪越多炸得越远',
        desc: '余烬炸得更大（半径 3 米），被余烬炸死的也会接着炸。', alt: '只再传一代，接着炸的那一圈伤害 ×0.6。每秒最多炸 6 次。',
        set: { mech: 'chain', burst: { r: 3, k: 0.55, cap: 6, chain: 1, chainK: 0.6 } },
      },
    },
    // 跳射 A 散羽：改成朝身前 fan° 扇面撒出 n 支箭（同时出手；单体按中 2 支对等）
    //      B 钉影：只射一支重箭（wm 倍；原稿 ×1.6，原式三箭打单体已经是 3 × 0.75，抬到 ×2.4 才赢得了它自己的单体场景；class-quickwins 原式抬到 3 × 0.9，钉影跟着 ×2.7、散羽 ×0.9），把目标钉住 pin.t 秒（精英 × elite，首领不受影响），打中加 focus 点专注
    // 索命印 A 连索：增伤降到 amp，印跳走时在原地炸开（r 米、burst 倍武器伤害），跳得更远（打怪群）
    //        B 定命：增伤更高、印不跳、留得更久；弓打它攒的专注 +focus（单体，攒万矢）
    deathmark: {
      a: {
        name: '连索', pack: '打一群；增伤变低',
        desc: '增伤降到 +14%；印跳走时在原地炸开，伤到 3 米内的敌人（×1.5）。印能跳 12 米。', alt: '炸开的那一下不吃索命印的增伤。',
        set: { mech: 'chain', mark: { amp: 14, dur: 12, jump: 12, burst: { r: 3, mult: 1.5 }, focus: 0 } },
      },
      b: {
        name: '定命', pack: '单体；印不再跳',
        desc: '增伤 +30%，印留 20 秒、不再跳。拿弓打它时，专注多攒 50%。', alt: '目标死了印就没了，要再放一次。',
        set: { mech: 'fix', mark: { amp: 30, dur: 20, jump: 0, burst: null, focus: 0.5 } },
      },
    },
    leapshot: {
      a: {
        name: '散羽', pack: '打一群；单体只中一两支',
        desc: '改成朝身前扇面撒出 7 支箭（各 ×0.9）。', alt: '扇面 30°，6 米外的单个敌人大约中 3 支。',
        set: { mech: 'fan', wm: 0.9, pierce: 0, arrows: { n: 7, at: [0.14], fan: 30 }, useMult: 3 },
      },
      b: {
        name: '钉影', pack: '单体；控住一个',
        desc: '只射一支重箭（×2.7），把目标钉住 1 秒（精英减半，首领不受影响），专注 +25。', alt: '钉住不算冻结，首领照常动。',
        set: { mech: 'pin', wm: 2.7, pierce: 0, arrows: { n: 1, at: [0.15], fan: 0 }, pin: { t: 1, elite: 0.5 }, focus: 25, useMult: 1 },
      },
    },
  };
  // ---------- 渊式（第三种刻式，只在戴着对应的渊契时能选）----------
  // 原来「渊契改某一个技能的打法」和这个技能自己的刻式 A / B 打架（用户：「改成技能变体，但有些变体只有装备了对应渊契才能开启」，
  // 且「渊契带来的技能变体一定要比其他技能变体强」）。这六件渊契的机制搬成技能的第三种刻式 c：名字就是渊契的机制名，
  // relic 是解锁它的渊契；渊契提示卡上「解锁 技能·渊式名：」后面那一句按参数拼（G.relicDescs 写进 c.line）。参数照刻式第二版的做法放在和 mech 同名的对象里。
  // 规则：戴着渊契才生效（摘下退回 save.variantPrev 记着的 A / B 或原式，再戴上恢复）；不看宝石等级；选进 / 退回替下的那种不花乱流石；
  // 双生坠不交替渊式。强度：单体 / 精英 / 静止怪群 / 散开怪群四种场面都不低于 A / B 里最好的那个，本来的主场高两到三成
  // （实测表见 endgame-notes/relic-variants.md）
  G.VARIANT_NAME.c = '渊式';
  Object.assign(G.VARIANTS.blade, {
    c: {
      name: '回旋', relic: 'huixuan', pack: '一条线来回两遍',
      desc: '更宽的利刃穿透敌人，飞到尽头或撞墙后折返，回程再伤一遍路上的敌人。去程、回程各最多伤到 8 个。', alt: '回程朝你飞，飞到你身边为止。同一个敌人去程、回程各挨一下。',
      set: { mech: 'boom', wm: 0.85, pierce: 99, projR: 0.7, useMult: 1.7, boom: { back: 0.7, range: 1.0, cap: 8 } },
    },
  });
  Object.assign(G.VARIANTS.whirl, {
    c: {
      name: '蓄潮', relic: 'nuchao', pack: '每 10 下卷一次潮',
      desc: '按住旋转，每下较轻并攒一层潮势；满 10 层时卷起潮涌：把身边的敌人拽到脚下，再按层数重重拍下。', alt: '松手、翻滚或被打断时攒着的潮势也会拍下。首领拽不动。每下和潮涌都最多打到离你最近的 9 个敌人。',
      set: { mech: 'tide', useMult: 1.35, tide: { pulse: 0.6, max: 10, burst: 0.7, r: 1.7, pull: 1.5, cap: 9 } },
    },
  });
  Object.assign(G.VARIANTS.meteor, {
    c: {
      name: '星雨', relic: 'zhuixing', pack: '自动砸怪最密处',
      desc: '不用按：每隔片刻自动落下一颗星，砸向附近敌人最密的地方。不耗魔力，改为保留最大魔力。', alt: '间隔受出手速度和迅捷影响，节流缩短间隔。不能手动施放；自动落下的不算施放，回响不生效。',
      set: { mech: 'star', kb: 0.8, useMult: 1.24, star: { iv: 1.8, r: 12, mult: 0.4, area: 0.85, reserve: 20 } },
    },
  });
  Object.assign(G.VARIANTS.arc, {
    c: {
      name: '电桥', relic: 'dianqiao', pack: '雷走过的地方都通电',
      desc: '雷塔劈下的雷照常连锁，经过的每一段（从塔到第一个目标、目标之间）都留下电桥，持续电击碰到的敌人。', alt: '同一个敌人同一时刻只吃一道电桥。电桥累积闪电异常值，但不引发感电电弧。最多 9 道，多了顶掉最老的。',
      set: { mech: 'bridge', tags: ['spell', 'chaining', 'light', 'duration'], useMult: 1.36, bridge: { t: 1.5, w: 0.9, tick: 0.25, mult: 0.109, max: 9 } },
    },
  });
  Object.assign(G.VARIANTS.thrall, {
    c: {
      name: '独骸', relic: 'haiwang', pack: '只有一具，更大更硬',
      desc: '仆从上限固定为 1：召唤一具骸王，体型更大、更耐打，横斩 270° 扫一大片，每刀最多砍到 4 个敌人。', alt: '够得更远；受到的伤害 −15%，同时牵制 5 只小怪。多出的仆从上限（群聚、天赋、护符、万魂旗）每个折成 +35% 伤害、+40% 生命。',
      set: { mech: 'king', king: { perDmg: 0.35, perLife: 0.4, scale: 1.5, life: 3, dmg: 3.45, cleave: 3, arc: 270, reach: 3.5, hold: 5, dr: 15 } },
    },
  });
  Object.assign(G.VARIANTS.blackhole, {
    c: {
      name: '随核', relic: 'yinli', pack: '跟着你走；贴身打',
      desc: '黑洞开在你身上并跟着你移动 6 秒，每隔片刻把周围的敌人往你脚下拽一把。每跳最多伤到离你最近的 9 个敌人。', alt: '首领的牵引不变，也不被拽。冷却不变。最多同时存在 2 个。星蚀的渊口照常在敌人脚下张开。',
      set: { mech: 'follow', useMult: 19.56, cap: 9, follow: { dur: 1, radius: 1.1, pull: 1.2, dmg: 1.63, wave: { iv: 0.75, k: 2.6, step: 2.5 } } },
    },
  });
  // 原式有自己名字的技能（imbue-merge：装填的原式是「铁水」，说明就是技能本身的）：{ 技能 id: { name, pack } }，刻式按钮、悬停用它代替「原版」
  G.VARIANT_O = { imbue: { name: '铁水', pack: '火焰；打死炸铁水' } };
  // 学会就能选刻式的技能（不等 G.VARIANT_LVL；装填的刻式就是元素，学会时就要能挑）
  G.VARIANT_LEARN = { imbue: true };
  G.VARIANT_RELIC = {}; // 渊契 id → 它解锁渊式的技能 id
  for (const id of Object.keys(G.VARIANTS)) if (G.VARIANTS[id].c) G.VARIANT_RELIC[G.VARIANTS[id].c.relic] = id;

  // ---------- 架势与处决 ----------
  // 精英和首领有架势条：命中削减，几秒不挨打后回复；打空即「破绽」——停手、易伤，可被处决。
  G.POISE = {
    delay: 3, // 多久不挨打后开始回复
    regen: 0.22, // 每秒回复的比例
    brokenElite: 4, brokenBoss: 4, // 破绽持续秒数
    taken: 1.25, // 破绽中受到的伤害倍率
    critMult: 1.3, // 暴击削架势的倍率
    bossGrow: 0.2, bossGrowMax: 2, // 首领每被击破一次，架势上限提高的比例与封顶倍率
    execRange: 7, // F 处决的最远距离（到目标边缘）
    execMelee: 2.6, // 近战键贴身处决的距离（到目标边缘）
    execHits: 8, // 处决伤害 = 这么多次平均击中……
    execEliteHp: 0.4, execEliteKill: 0.15, // ……精英至少扣 40% 最大生命，之后剩余不足 15% 的直接毙命
    execBossMin: 0.06, execBossMax: 0.12, // 首领按最大生命的比例设上下限
    execLife: 0.18, execLifeBoss: 0.1, execMana: 0.25, // 处决回复的生命（精英 / 首领）/ 魔力比例
    execFlaskElite: 0.5, execFlaskBoss: 0.34, // 处决补充的药剂充能（首领战一场能破好几次，给多了会让首领战失去压力）
  };

  // ---------- 元素异常值 ----------
  // 每个敌人有火 / 冰 / 雷三条异常值（0..1）。每次命中按这一击里该元素的伤害累积：伤害 ÷ 阈值 × rate[元素] × (1 + 异常累积速度% / 100)。
  // rate：各元素自己的累积速度——闪电（高频群伤）最快，冰霜次之，火焰最慢（靠爆燃的大伤害回本）。
  // 阈值 = 最大生命 × th（精英用 thElite，首领用 boss），首领每触发一次，该元素的阈值提高 bossGrow（封顶 bossGrowMax 倍），像架势一样越打越难。
  // 死亡时的异常：敌人死的那一刻某条异常值 ≥ deathMin（冰霜另算上「正冻着」，闪电另算上「正感电」），就按那个元素在尸体处触发一次（见 game.js 的 queueDeathProcs）：
  //   火 → 尸爆：和爆燃同一个公式；雷 → 放电：向 shockR 以内最近的 deathBoltN 个敌人各射一道电弧，每道 = 灌进闪电异常值的平均每击闪电伤害 × deathBolt；
  //   冰 → 碎冰：尸体碎成冰碴，给 shatterR 以内的敌人灌冰霜异常值（量 = 死者的阈值 × shatter，折算到对方的阈值，每个至多 shatterCap 条）。
  //   连锁保护：死亡触发打死的敌人还能再触发，但从玩家亲手的命中算起最多 deathGen 代；每帧最多 deathMax 次；死亡电弧 / 尸爆同样不累积异常值。
  // hold 秒没有再受到该元素伤害后，按每秒 decay 回落。满了即触发：
  //   冰 → 冻结 freeze 秒（精英 freezeElite 秒）；首领不会被冻结，改为 bossChill 秒的重度冰缓（移动与出手放慢 bossSlow）。
  //        异常值大于 0 时附带轻度冰缓：减速 = chillMin + (chill − chillMin) × 异常值^chillPow——挨上一下冰就有 chillMin 的保底，
  //        越满越慢，冻结前一刻到 chill（精英 chillMinElite..chillElite，首领 chillMinBoss..chillBoss）。冻结 / 重度冰缓期间不再累积冰霜异常值。
  //        冰缓放慢的是这只敌人自己的时钟：移动、出手间隔、起手 / 收招、预警圈和动作一起变慢（首领的招式和预警按固定节奏，只放慢走动、招式之间的停顿和收招）
  //   火 → 爆燃：以敌人为中心半径 blastR 的爆炸，伤害 = 灌满期间平均每击的火焰伤害 × (1 + 异常累积速度%) × blast，封顶为该敌人阈值 × blastCap；爆炸本身不累积异常值（不会连锁）
  //   雷 → 感电 shock 秒：期间它每受到一次命中，就射出 shockN 道电弧，射向 shockR 以内最近的其他敌人（附近一个都没有时，只有一道打回它自己），
  //        每道 = 这一击的 bolt 倍；电弧不再触发电弧、不累积异常值，同一个敌人每 shockGap 秒最多放一次。感电期间不再累积闪电异常值
  G.BUILDUP = {
    th: 0.18, thElite: 0.3, boss: 0.15, bossGrow: 0.5, bossGrowMax: 4,
    rate: { fire: 1, cold: 1.2, light: 1.6 },
    hold: 3, decay: 0.5,
    chill: 0.48, chillMin: 0.18, chillPow: 0.7, chillElite: 0.4, chillMinElite: 0.15, chillBoss: 0.3, chillMinBoss: 0.12,
    freeze: 1.5, freezeElite: 1.0, bossChill: 3, bossSlow: 0.5,
    blastR: 3, blast: 1, blastCap: 0.5,
    shock: 4, shockR: 6, shockN: 2, bolt: 0.3, shockGap: 0.15,
    deathMin: 0.5, deathGen: 2, deathMax: 10,
    deathBoltN: 3, deathBolt: 0.6,
    shatterR: 3, shatter: 0.4, shatterCap: 0.6,
    // 混沌 → 渊缚：小怪定身 bind 秒（精英 bindElite）并被往最近的黑洞（bindR 以内）拽，附近没有黑洞就往 packR 以内的怪群中心拽：
    //   每秒 bindPull / √体重 米，一次最多 bindPullMax 米；冻结中不拽。首领不定不拽，改为 bossBind 秒减速 bossBindSlow（和冰缓取较大的那个）。
    //   渊缚期间不再累积混沌异常值。死亡时（异常值 ≥ deathMin 或正被渊缚）在尸体处「渊陷」：voidR 以内的小怪被往尸体拽 voidT 秒（每秒 voidPull / √体重 米），不造成伤害
    bind: 1.0, bindElite: 0.6, bossBind: 2.5, bossBindSlow: 0.4,
    bindPull: 6, bindPullMax: 3.5, bindR: 8, packR: 5,
    voidR: 3, voidPull: 5, voidT: 0.35,
  };
  G.BUILDUP.rate.chaos = 1.4; // 混沌技能的基础伤害低，累积速度放在冰霜和闪电之间
  G.ELEMS = ['fire', 'cold', 'light'];
  // 有异常值的伤害类型：三种元素 + 混沌（混沌另有自己的触发「渊缚」）
  G.BUILD_TYPES = ['fire', 'cold', 'light', 'chaos'];

  // ---------- 敌人的元素抗性 ----------
  // 一条规则：每个敌人抗自己的元素（e.elem，就是它身上发光的颜色 = 所在区域的元素：灰烬 / 烬渊 / 余烛殿火焰，霜骨冰霜，雷鸣 / 裂谷闪电）。
  // mob 普通怪（含异兆里的怪、首领召唤的小怪）、elite 精英、boss 首领（含熄烛者）的抗性（%），不随层级变。物理、混沌没有抗性。
  // zone：按区域 id 覆盖，{ 区域 id: { fire: 0, … } }（缺省为空：全按上面那条规则）。
  // 生效的抗性 = max(floor, min(cap, 抗性) − 感电 − 穿透)：感电（shock）把三种元素抗性各降 shock 点，但单靠感电不会降到 0 以下；
  // 只有穿透（辅助「破障」、词缀「元素穿透」）能压到负数，最低 floor。伤害 × (1 − 生效的抗性 / 100)，在 game.js 的 G.hitEnemy 里一处结算
  // 首领原定 20%：木桩实测熄烛者（纯火）用时 ×1.25、层级 0 的区域首领到 ×1.28（异常值也累积得慢一点），超过「首领用时 ≤ +25%」，按约定降到和小怪一样的 15%
  G.ENEMY_RES = { mob: 15, elite: 15, boss: 15, cap: 75, floor: -30, shock: 15, zone: {} };

  // ---------- 流血（skill-expand）----------
  // 带 bleed% 的命中（放血自带、开刃附加）若有物理部分（结算之后的物理伤害），给敌人加一层：dur 秒内匀速造成「该击物理 × bleed%」。
  // 每个敌人最多 cap 层（不分来源），满了顶掉剩余伤害最少的那层；每 tick 秒把所有层合成一跳结算（一个淡的小数字）。
  // 跳伤走异常触发的路（proc）：不闪白、不顿帧、不削架势、不累积异常值，也不算命中——不触发感电电弧、汲生、震慑和装备的命中效果。
  // 物理没有抗性，首领照常流血
  G.BLEED = { dur: 4, tick: 0.5, cap: 6, capMax: 8 }; // capMax：刻式「剜创」打中的敌人能叠到的层数（每个敌人的存储按它开）

  // ---------- 辅助宝石 ----------
  // req：技能需带有其中任一标签；no：带有其中任一标签的技能不能镶（可缺省）；eff：效果；cost：魔力消耗倍率。
  // 镶在召唤技能上时，通用辅助作用在召唤物身上：迅捷也加快召唤物出手，注入 / 蛮力 / 致命 / 震慑 / 蚀染作用于召唤物的每一击，
  // 扩域放大守像的砸地，节流照常减消耗和冷却；回响、汲生、投射物 / 连锁类镶不上
  G.SUPPORTS = {
    multi: { name: '多重投射', req: ['projectile'], cost: 1.3, eff: { proj: 2, more: -25 }, desc: '额外发射 2 个投射物，伤害减少 25%' },
    // 焚骨祭司的火弹碰到就炸：穿透、连锁对它没有意义，镶不上召唤技能（多重投射可以：一次掷出几枚，分头砸向不同的敌人）
    pierce: { name: '贯穿', req: ['projectile'], no: ['minion'], cost: 1.15, eff: { pierce: 3 }, desc: '投射物额外穿透 3 个敌人' },
    chain: { name: '连锁', req: ['projectile', 'chaining'], no: ['minion'], cost: 1.25, eff: { chain: 2, more: -15 }, desc: '额外连锁 2 次，伤害减少 15%' },
    expanse: { name: '扩域', req: ['area'], cost: 1.2, eff: { area: 40 }, desc: '技能范围扩大 40%' },
    haste: { name: '迅捷', req: null, cost: 1.25, eff: { speed: 25 }, desc: '攻击与施法速度加快 25%' },
    fire: { name: '灼炎注入', req: null, cost: 1.2, eff: { extra: { fire: 30 } }, desc: '附加相当于这一击 30% 的火焰伤害' },
    cold: { name: '寒霜注入', req: null, cost: 1.2, eff: { extra: { cold: 30 } }, desc: '附加相当于这一击 30% 的冰霜伤害' },
    light: { name: '雷霆注入', req: null, cost: 1.2, eff: { extra: { light: 30 } }, desc: '附加相当于这一击 30% 的闪电伤害' },
    chaos: { name: '混沌注入', req: null, cost: 1.2, eff: { extra: { chaos: 30 } }, desc: '附加相当于这一击 30% 的混沌伤害' },
    brutal: { name: '蛮力', req: ['phys'], cost: 1.2, eff: { moreType: { phys: 35 } }, desc: '物理伤害额外提高 35%' },
    precise: { name: '致命', req: null, cost: 1.15, eff: { critFlat: 8, critMulti: 40 }, desc: '暴击率 +8%，暴击伤害 +40%' },
    leech: { name: '汲生', req: null, no: ['minion'], cost: 1.1, eff: { leech: 3 }, desc: '伤害的 3% 转为生命' },
    // 持续类法术原来一律镶不上回响；绵延上线后持续标签多了好几个技能，改成只有黑洞自己排除（noSup：两个黑洞对同一个敌人不叠跳）
    echo: { name: '回响', req: ['spell'], no: ['summon', 'aura'], cost: 1.4, eff: { echo: 1, more: -30 }, desc: '法术自动重复施放一次，伤害减少 30%' },
    stagger: { name: '震慑', req: ['attack', 'minion'], cost: 1.15, eff: { stun: 0.7 }, desc: '命中时让非首领敌人眩晕 0.7 秒' },
    ailment: { name: '蚀染', req: null, cost: 1.1, eff: { ailment: 35 }, desc: '异常值累积速度加快 35%' },
    frugal: { name: '节流', req: null, cost: 0.6, eff: { cdr: 25 }, desc: '魔力消耗与光环保留减少 40%，冷却缩短 25%' },
    // 绵延：持续类效果（黑洞、黑旋风、雷桩、环刃、焰田……带「持续」标签的技能或刻式）存在的时间 × (1 + dur%)。
    //   有同时存在数量上限的（雷桩、环刃）上限再 +cap；黑旋风原式吸附得更久，每次施放对吸附的敌人 / 首领的跳数上限跟着时间放大。
    //   汇涡不带持续：它对一个敌人的伤害卡在每 tick 一跳上，活得久不多打（实测单体 +0%、怪群 +14%）
    lasting: { name: '绵延', req: ['duration'], cost: 1.15, eff: { dur: 30, cap: 1 } }, // 说明按数值拼（见下面）
    // 召唤物专用
    dominion: { name: '驭灵', req: ['minion'], cost: 1.25, eff: { minionMore: 30 }, desc: '召唤物伤害额外提高 30%' },
    ossify: { name: '坚骨', req: ['minion'], cost: 1.15, eff: { minionLife: 40, minionDR: 15 }, desc: '召唤物最大生命 +40%，受到的伤害 −15%' },
    // noKind：这些召唤物镶不上（守像只能有 1 尊）。镶在焚骨祭司上时是祭司 +1
    horde: { name: '群聚', req: ['minion'], noKind: ['colossus'], cost: 1.3, eff: { minionCap: 1, minionMore: -15 }, desc: '召唤数量上限 +1（仆从或祭司，守像镶不上），召唤物伤害额外降低 15%' },
    frenzy: { name: '狂怒', req: ['minion'], cost: 1.2, eff: { minionSpeed: 20 }, desc: '召唤物攻击与移动速度 +20%' },

    // ---------- 取舍型 / 改玩法的辅助（support-expand） ----------
    // eff 里的新字段由 game.js 的 G.supXCtx 汇总进 ctx.x（more / area 这类老字段照常在 skillCtx 的循环里算）。
    // 额外的适用条件：needCd 技能要有冷却；noId 这些技能镶不上（标签对得上、机制用不上）；auraUp 能镶在黑焰这类增益光环上。
    // 镶在召唤技能上时：收束缩小守像的砸地、祭司的火弹爆炸并提高召唤物伤害；断命、化元作用于召唤物的每一击；
    // 烈爆 / 深寒 / 雷涌作用于召唤物打出来的爆燃 / 冻结 / 感电；远劲、储能、分岔、溅击镶不上
    narrow: { name: '收束', req: ['area'], cost: 1.2, eff: { area: -35, more: 25 }, desc: '范围缩小 35%，伤害 +25%',
      alt: '伤害是总额外加成。半径约为原来的八成。' },
    farshot: { name: '远劲', req: ['projectile'], no: ['minion'], cost: 1.15, eff: { projSpd: 50, more: 20, noPass: 1 }, desc: '弹速与射程 +50%，伤害 +20%，不穿透',
      alt: '也不再连锁：装备、贯穿、连锁给的穿透和连锁都失效；弓的「一矢穿心」照样贯穿。黑旋风只是飞得更快更远。' },
    swell: { name: '盛环', req: ['aura'], auraUp: true, cost: 1.5, eff: { auraEff: 30 }, desc: '光环效果 +30%，保留 ×1.5',
      alt: '霜环、护涡的伤害 +30%；黑焰附带的混沌伤害比例 +30%。光环一共最多保留 90%。' },
    charge: { name: '储能', req: null, needCd: true, no: ['minion'], cost: 1.1, eff: { charges: 1, cdMore: 30 }, desc: '多存 1 次施放，冷却延长 30%',
      alt: '存满 2 次后可以连放两下；每次冷却结束补 1 次。只能镶在有冷却的技能上。' },
    blaze: { name: '烈爆', req: null, cost: 1.1, eff: { blastK: 60, blastR: 30, blastCap: 60 }, desc: '爆燃伤害 +60%，范围 +30%',
      alt: '只对这个技能打满的爆燃生效，爆燃的伤害上限同样提高 60%。不加快火焰异常值的累积。' },
    deepfreeze: { name: '深寒', req: null, cost: 1.1, eff: { freezeK: 50, chillK: 25 }, desc: '冻结时间 +50%，冰缓减速 +25%',
      alt: '只对这个技能打满的冻结、首领的重度冰缓生效；冰缓按最近一次灌冰霜的技能算。不加快冰霜异常值的累积。' },
    surge: { name: '雷涌', req: null, cost: 1.1, eff: { shockN: 1, shockT: 25 }, desc: '感电多放 1 道电弧，时间 +25%',
      alt: '只对这个技能打满的感电生效：每次挨打射出 3 道电弧（原来 2 道），感电 5 秒（原来 4 秒）。' },
    // 破障（enemy-resist；这一组的第 5 颗，跟着敌人抗性一起上线）：元素伤害穿透敌人的元素抗性（见 G.ENEMY_RES），
    // 可以压到负数。镶在召唤技能上作用于召唤物的每一击
    breach: { name: '破障', req: null, cost: 1.15, eff: { pen: 25 }, desc: '元素伤害穿透 25% 抗性',
      alt: G.TF('每个区的敌人抗本区的元素 {res}%（首领也是）。穿透能把抗性压到负数（最低 −{floor}%），对不抗的敌人也是 +25%。物理、混沌不受影响。', { res: G.ENEMY_RES.mob, floor: Math.abs(G.ENEMY_RES.floor) }) },
    // 开刃（skill-expand）：物理技能 / 物理召唤物的每一击附带一层流血（该击物理伤害的 bleed%，规则见 G.BLEED）。光环镶不上
    serrate: { name: '开刃', req: ['phys'], no: ['aura'], cost: 1.15, eff: { bleed: 30 }, desc: '物理命中附带流血：4 秒内再造成这一击物理伤害的 30%',
      alt: '和放血共用每个敌人 6 层的上限，满了顶掉最弱的一层。出手慢、单下重的技能收益最大。' },
    // 第二批：改玩法（分岔 / 溅击 / 断命 / 化元）。分岔的分支、溅击的溅射都不会再分岔 / 溅射（不会连锁放大）
    // 分岔不扣伤害（实测扣 10% 时打不过连锁：会爆炸的投射物在密集的怪群里分出来的多半撞上已经被炸过的敌人）；代价是魔力 ×1.25 和占一个孔
    fork: { name: '分岔', req: ['projectile'], no: ['minion'], noId: ['vortex'], cost: 1.25, eff: { fork: 2, forkAng: 35 }, desc: '投射物首次命中后分出 2 枚',
      alt: '分出的两枚向左右斜飞（±35°），不再分岔、穿透或连锁；这次施放已经打中过的敌人不会再被打中。钉刃、环刃、跳焰、黏焰不分岔，黑旋风镶不上。' },
    splash: { name: '溅击', req: ['melee'], no: ['minion'], cost: 1.15, eff: { splash: 40, splashR: 2.5 }, desc: '近战命中时溅到身边 2.5 米，伤害 40%',
      alt: '溅到被打中的敌人身边的其他敌人；同一下已经直接打中的不再吃溅射。按原伤害的类型分配，会累积异常值，不暴击、不吸血。' },
    // 断命 15% 时实测清一群只快约 12%，抬到 20%（精英 10%）
    cull: { name: '断命', req: null, cost: 1.1, eff: { cull: 20, cullElite: 10 }, desc: '命中后生命低于 20% 的敌人直接倒下',
      alt: '精英为 10%，首领不受影响。召唤物的命中同样生效；爆燃、电弧、溅射这类触发出来的伤害不算。' },
    convert: { name: '化元', req: ['phys'], cost: 1.1, eff: { convert: 60 }, desc: '60% 物理伤害转为加成最高的元素',
      alt: '取火焰 / 冰霜 / 闪电伤害提高里最高的那种（并列取火焰）。转过去的部分吃元素加成、累积异常值；蛮力只加剩下的物理部分；注入照旧按总伤害附加。' },
  };

  {
    // 绵延的说明：按 eff 和雷桩 / 环刃的上限拼，改数值时跟着变
    const L = G.SUPPORTS.lasting, e = L.eff, VA = G.VARIANTS;
    L.desc = G.TF('持续时间 +{dur}%；有数量上限的效果上限 +{cap}', { dur: e.dur, cap: e.cap });
    L.alt = G.TF('黑洞、黑旋风、雷塔、雷桩、环刃、焰田的火地、坠凌的冰凌雨存在得更久，伤害跳数随之增加；黑旋风吸附得更久，每次施放对吸附住的敌人的跳数上限也按比例提高。雷桩最多 {py} 根、环刃最多 {orb} 把。冷却、增益、控制和异常的时间不变。', { py: VA.arc.a.set.pylon.max + e.cap, orb: VA.blade.b.set.orbit.max + e.cap });

  }

  // ---------- 属性显示 ----------
  G.STAT_FMT = {
    life: '+{v} 最大生命', mana: '+{v} 最大魔力', armour: '+{v} 护甲',
    incLife: '最大生命提高 {v}%', incMana: '最大魔力提高 {v}%', incArmour: '护甲提高 {v}%',
    incPhys: '物理伤害提高 {v}%', incFire: '火焰伤害提高 {v}%', incCold: '冰霜伤害提高 {v}%',
    incLight: '闪电伤害提高 {v}%', incElem: '元素伤害提高 {v}%', incAll: '你和召唤物的伤害提高 {v}%',
    addPhys: '附加 {a}–{b} 物理伤害', addFire: '附加 {a}–{b} 火焰伤害',
    addCold: '附加 {a}–{b} 冰霜伤害', addLight: '附加 {a}–{b} 闪电伤害',
    incChaos: '混沌伤害提高 {v}%', addChaos: '附加 {a}–{b} 混沌伤害', moreChaos: '混沌伤害总额外 {s}{v}%',
    elemPen: '元素伤害穿透 {v}% 抗性', bindAil: '渊缚累积速度加快 {v}%', flameEff: '黑焰的额外混沌伤害提高 {v}%', holeDur: '黑洞持续时间延长 {v}%', pullK: '黑洞与渊缚的牵引力提高 {v}%',
    resFire: '+{v}% 火焰抗性', resCold: '+{v}% 冰霜抗性', resLight: '+{v}% 闪电抗性',
    speed: '攻击与施法速度提高 {v}%', crit: '暴击率提高 {v}%', critMulti: '+{v}% 暴击伤害',
    lifeRegen: '每秒回复 {v} 生命', manaRegen: '魔力回复速度提高 {v}%', lifeOnKill: '击杀回复 {v} 生命',
    moveSpeed: '移动速度提高 {v}%', rarity: '掉落物品稀有度提高 {v}%',
    area: '技能范围扩大 {v}%', ailment: '异常值累积速度加快 {v}%（含渊缚）', costReduce: '技能消耗降低 {v}%',
    dodgeCd: '翻滚冷却缩短 {v}%', moreDmg: '总伤害额外 {s}{v}%', lessTaken: '受到的伤害减少 {v}%',
    moreLife: '最大生命额外 {s}{v}%', allMore: '你和召唤物的总伤害额外 {s}{v}%', bloodMagic: '技能消耗生命而非魔力，光环改为保留生命',
    minionDmg: '召唤物伤害提高 {v}%', minionLife: '召唤物最大生命提高 {v}%',
    minionSpeed: '召唤物攻击与移动速度提高 {v}%', minionCap: '烬骸仆从数量上限 +{v}',
    minionMore: '召唤物总伤害额外 {s}{v}%', ownLess: '你自身（非召唤物）的总伤害额外 −{v}%',
    minionArea: '召唤物的范围效果扩大 {v}%', minionCharge: '焚骨祭司攒焰蓄加快 {v}%',
    poiseDmg: '架势削减提高 {v}%', pierce: '投射物额外穿透 {v} 个敌人',
    moreElem: '元素伤害总额外 {s}{v}%', moreTaken: '受到的伤害增加 {v}%',
    // 在 75% 上限之后才扣：溢出的抗性抵消不了（基石「元素过载」的代价）
    resLoss: '各项元素抗性 −{v}%（在 75% 上限之后扣除）',
    // 召唤物继承你的装备（见 game.js 的 G.minionInherit）
    mWeapon: '召唤物每一击附加相当于你武器伤害 {v}% 的物理伤害（按武器物品等级折算）', mDef: '召唤物获得你 {v}% 的护甲与抗性（按装备物品等级折算）',
    mLife: '召唤物获得你装备上最大生命总和 {v}% 的额外生命（按装备物品等级折算）',
    // 武器的本地词缀：只改这把武器自己的伤害（不进角色属性汇总），已经算在物品的 dmg 里
    wInc: '武器物理伤害提高 {v}%', wAdd: '附加 {a}–{b} 物理伤害',
    // 远程武器（见 G.RANGED）：枪械的热度、弓的专注
    heatGain: '热度积攒速度加快 {v}%', heatDmg: '热度满时枪械普攻伤害提高 {v}%（随热度线性）', rDmg: '枪械热度技（R）伤害提高 {v}%',
    // 熄烛冠专属：你对所有敌人、召唤物对暗域内的敌人（见 G.RELIC_MECH.xizhu）
    darkDmg: '暗域增伤 {v}%',
    focusGain: '专注积攒速度加快 {v}%', buffDur: '弓的专注技（R）增益持续时间延长 {v}%', rangeDmg: '远距离命中时弓的伤害提高 {v}%',
  };
  G.LOCAL_STATS = { wInc: 1, wAdd: 1 };
  // 「提高 / 缩短 / 减少……」类的写法遇到负值时换成反义词、写绝对值（「移动速度降低 15%」，而不是「提高 -15%」）
  const FLIP = [['提高', '降低'], ['缩短', '延长'], ['减少', '增加'], ['加快', '减慢'], ['扩大', '缩小']];
  // 代价：负值，或者本身就是坏处的属性（界面上标红）
  G.statBad = (stat, v) => (stat === 'ownLess' || stat === 'moreTaken' || stat === 'resLoss' ? v > 0 : v < 0);
  // 英文（lang-items）：加算写 +{v}（正负号由下面写），乘算写 {v|x} → ×1.25（{s} 不写）、{v|x-} → ×0.75；
  // 减少类写 −{v}，遇到负值翻成 +。不用中文的反义词表 FLIP
  const fmtEn = (f, r, v) =>
    f
      .replace('{s}', '')
      .replace('{v|x-}', '×' + (1 - r / 100).toFixed(2))
      .replace('{v|x}', '×' + (1 + r / 100).toFixed(2))
      .replace('−{v}', (r >= 0 ? '−' : '+') + String(Math.abs(r)))
      .replace('+{v}', (r >= 0 ? '+' : '−') + String(Math.abs(r)))
      .replace('{v}', String(r).replace('-', '−'))
      .replace('{a}', Math.max(1, Math.round(v * 0.7)))
      .replace('{b}', Math.max(2, Math.round(v * 1.3)));
  G.fmtStat = function (stat, v) {
    let f = G.STAT_FMT[stat] || stat + ' {v}';
    let r = Math.round(v * 10) / 10;
    if (G.lang === 'en') return fmtEn(f, r, v);
    if (r < 0 && f.indexOf('{s}') < 0 && f.indexOf('+{v}') < 0) {
      const w = FLIP.find((p) => f.indexOf(p[0]) >= 0);
      if (w) {
        f = f.replace(w[0], w[1]);
        r = -r;
      }
    }
    return f
      .replace('{s}', r >= 0 ? '+' : '')
      .replace('+{v}', (r >= 0 ? '+' : '') + String(r).replace('-', '−'))
      .replace('{v}', String(r).replace('-', '−'))
      .replace('{a}', Math.max(1, Math.round(v * 0.7)))
      .replace('{b}', Math.max(2, Math.round(v * 1.3)));
  };

  // ---------- 装备 ----------
  G.SLOTS = ['weapon', 'helm', 'body', 'gloves', 'boots', 'belt', 'ring', 'amulet'];
  G.SLOT_NAME = { weapon: '武器', helm: '头盔', body: '胸甲', gloves: '手套', boots: '鞋子', belt: '腰带', ring: '戒指', amulet: '护符' };
  G.SLOT_GLYPH = { weapon: '武', helm: '盔', body: '甲', gloves: '手', boots: '靴', belt: '带', ring: '戒', amulet: '坠' };
  // 3 = 烬铸：只有轮回层级里的首领会掉的固定武器（见下面的「烬铸武器」），名字是偏暗的金红色，和稀有的亮黄分开
  // 4 = 渊契：只出在非武器部位的固定物品（见下面的「渊契」），翠色。名字和颜色各只在这里写一次（界面、光柱、图鉴都读这两个）
  G.RELIC_RARITY = 4;
  G.RELIC_NAME = '渊契';
  G.RELIC_COLOR = '#6fe0b0';
  G.RARITY_NAME = ['普通', '魔法', '稀有', '烬铸', G.RELIC_NAME];
  G.RARITY_COLOR = ['#d6d1c4', '#7f9dff', '#ffd75e', '#ff9b3d', G.RELIC_COLOR];

  // 武器：type 武器类型；wskill 自带的武器技（G.SKILLS 里的 id）；dmg 1 级时的物理伤害区间（按物品等级成长，见「武器伤害」）；
  // aps 攻击速度：攻击技能的出手速度倍率（1 = 技能本身的节奏），武器秒伤 = 平均伤害 × aps；
  // hands 1 单手 / 2 双手（模型握法用）。前三种的下标 0 / 1 / 2 不能动（旧存档靠 baseIdx 认基底），新类型只能往后加。
  // 隐含属性 imp：fixed 为 true 时不随物品等级放大，step 是每多少物品等级 +1（长弓的穿透）；also 附带的第二条（G.impAlso）。
  // caster：施法武器（武器伤害低）；drop：随机掉落时的基底权重（缺省 1）。
  // 双匕 / 长弓 / 太刀的武器秒伤比刃高一成左右：刃的隐含「物理伤害提高」随物品等级放大，其余的隐含几乎不加单体秒伤，
  // 这样同物品等级下各类攻击武器配攻击技能的秒伤都在刃的 ±10% 以内（长弓单体略低，靠穿透打群）
  G.BASES = {
    weapon: [
      { names: ['铁刃', '战刃', '烬钢刃'], type: 'blade', wskill: 'riposte', dmg: [8, 12], aps: 1.0, hands: 1, imp: { stat: 'incPhys', lo: 8, hi: 14 } },
      { names: ['木杖', '符文杖', '渊晶杖'], type: 'staff', wskill: 'leyburst', dmg: [5, 8], aps: 0.9, hands: 2, caster: true, imp: { stat: 'incElem', lo: 8, hi: 14 } },
      { names: ['骨杖', '灵枝', '雷纹短杖'], type: 'wand', wskill: 'arcvolley', dmg: [4, 8], aps: 1.0, hands: 1, caster: true, imp: { stat: 'speed', lo: 4, hi: 7 } },
      { names: ['双骨匕', '鸦喙双匕', '烬牙双刺'], type: 'daggers', wskill: 'shadowstab', dmg: [7, 13], aps: 1.2, hands: 1, imp: { stat: 'crit', lo: 20, hi: 30 } },
      { names: ['石锤', '铁誓战锤', '熔心巨锤'], type: 'hammer', wskill: 'quake', dmg: [11, 18], aps: 0.8, hands: 2, imp: { stat: 'poiseDmg', lo: 15, hi: 25 } },
      // 下标 5：原来的长弓（type 'bow'、R 箭雨）改成鹰眼长弓，旧存档里的长弓读档时换成这里的名字（见 game.js 的 fixItem / G.BOW_OLD_NAMES）
      { names: ['榆木鹰眼弓', '鹰眼长弓', '渊鸣鹰眼弓'], type: 'eagle', ranged: 'bow', wskill: 'pierceheart', dmg: [8, 15], aps: 1.0, hands: 2, imp: { stat: 'pierce', lo: 1, hi: 1, fixed: true, step: 12 } },
      { names: ['直刃太刀', '霜纹太刀', '烬月太刀'], type: 'katana', wskill: 'flashcut', dmg: [8, 14], aps: 1.05, hands: 2, imp: { stat: 'critMulti', lo: 12, hi: 20 } },
      // 魂幡：召唤师的武器，武器伤害很低；隐含属性带一点召唤物生命（also：数值 = 主隐含 × k，取整）
      // soul：召唤物继承武器伤害时按这么多倍计（魂幡的武器伤害只有刃的四成多，乘上之后和刃相当，召唤师拿魂幡不吃亏）
      { names: ['骨铃魂幡', '残旌魂幡', '渊引魂幡'], type: 'banner', wskill: 'soultide', dmg: [3, 6], aps: 0.9, hands: 2, caster: true, drop: 0.8, soul: 2.2, imp: { stat: 'minionDmg', lo: 10, hi: 16, also: { stat: 'minionLife', k: 0.5 } } },
      // ---------- 远程武器（ranged：'gun' 枪械 / 'bow' 弓）：右键是武器普攻（basic_<type>），R 由量表决定（见 G.RANGED） ----------
      // 机炮一发伤害低、射速高（转满后约 12 发 / 秒），喷枪一跳伤害低、范围打满；单体秒伤和刃配裂石击在同一档（不耗魔力，靠站得远换一点）
      { names: ['铆钉机炮', '转膛机炮', '熔轮机炮'], type: 'gatling', ranged: 'gun', wskill: 'meltray', dmg: [3, 5], aps: 1.0, hands: 2, imp: { stat: 'poiseDmg', lo: 10, hi: 16 } },
      { names: ['铁皮喷枪', '焚炉喷枪', '熔岩喷枪'], type: 'flamer', ranged: 'gun', wskill: 'firestorm', dmg: [4, 7], aps: 1.0, hands: 2, imp: { stat: 'ailment', lo: 8, hi: 12 } },
      { names: ['桦木猎弓', '追猎弓', '影羽猎弓'], type: 'huntbow', ranged: 'bow', wskill: 'volley', dmg: [7, 12], aps: 1.1, hands: 2, imp: { stat: 'speed', lo: 4, hi: 7 } },
      { names: ['刻纹弓', '符文弓', '辉纹符文弓'], type: 'runebow', ranged: 'bow', wskill: 'overflow', dmg: [7, 12], aps: 1.0, hands: 2, imp: { stat: 'incElem', lo: 6, hi: 10 } },
      // 下面两种原来只给烬铸武器用（熔芯 / 凛羽），后来成了炉匠 / 夜猎的职业武器。class-wpn-fix（用户 2026-12-12「平时打怪能掉落么」）：
      //   drop 0 不动：没有职业的存档随机掉落不出（测试 harness、bench 的掉落序列和以前一样）；dropCls 1：有职业时和机炮 / 喷枪、猎弓 / 双匕一样多
      //   （本职业武器还是占武器掉落的 65%，三种各三分之一）。普通的左轮 / 冰弓有自己的武器技（神射 / 霜结），乱射 / 凛冬留给熔芯 / 凛羽当烬铸技
      { names: ['黄铜左轮', '铁芯左轮', '烬铸左轮'], type: 'revolver', ranged: 'gun', wskill: 'deadeye', dmg: [8, 12], aps: 1.0, hands: 1, drop: 0, dropCls: 1, imp: { stat: 'crit', lo: 10, hi: 16 } },
      { names: ['霜木长弓', '寒羽长弓', '凛晶长弓'], type: 'emberbow', ranged: 'bow', wskill: 'frostbind', dmg: [8, 14], aps: 1.05, hands: 2, drop: 0, dropCls: 1, imp: { stat: 'incCold', lo: 8, hi: 14 } },
      // 下标 14：提灯（掌灯人的第三种武器，class-d2b1）。单手法器，隐含火焰伤害 + 同等数值的召唤物伤害（also 同魂幡的写法），不给 soul 继承倍率。
      // class-d2b2 调整（提灯只有魂幡 / 短杖的 0.57–0.92，明显弱的新武器没人用）：召唤物伤害一半 → 同等、小灯里召唤物攻速 +15% → +25%、借火附带火焰 15% → 25%；
      // 「仆从 + 普攻 + R」打单体从 0.74–0.82 到 0.85–0.97（÷ 好的那把），怪堆 0.91–1.01 → 1.03–1.15
      // drop 0：没有职业的存档随机掉落不出（测试 harness、bench 的掉落序列和以前一样）；dropCls：有职业时的掉落权重（G.baseDropW）
      { names: ['铜皮提灯', '琉璃提灯', '渊火提灯'], type: 'lantern', wskill: 'lendfire', dmg: [4, 7], aps: 1.0, hands: 1, caster: true, drop: 0, dropCls: 0.9, imp: { stat: 'incFire', lo: 8, hi: 14, also: { stat: 'minionDmg', k: 1 } } }, // class-d2b2 调整：召唤物伤害从一半数值改成同等数值
    ],
    helm: [{ names: ['皮盔', '铁盔', '烬钢盔'], armour: [10, 4] }],
    body: [{ names: ['皮甲', '锁甲', '烬钢甲'], armour: [20, 8] }],
    gloves: [{ names: ['皮手套', '铁护手', '烬钢护手'], armour: [6, 3] }],
    boots: [{ names: ['皮靴', '铁胫甲', '烬钢靴'], armour: [6, 3] }],
    belt: [{ names: ['皮带', '重腰带', '符文腰带'], imp: { stat: 'life', lo: 10, hi: 16 } }],
    ring: [
      { names: ['赤铜戒'], imp: { stat: 'resFire', lo: 6, hi: 10 } },
      { names: ['霜银戒'], imp: { stat: 'resCold', lo: 6, hi: 10 } },
      { names: ['雷纹戒'], imp: { stat: 'resLight', lo: 6, hi: 10 } },
      { names: ['灵石戒'], imp: { stat: 'mana', lo: 10, hi: 16 } },
    ],
    amulet: [
      { names: ['骨坠'], imp: { stat: 'incAll', lo: 4, hi: 7 } },
      { names: ['血石坠'], imp: { stat: 'lifeRegen', lo: 1, hi: 2 } },
      { names: ['星芒坠'], imp: { stat: 'crit', lo: 8, hi: 12 } },
    ],
  };

  // 词缀：tiers 由 lo/hi 按 g 的幂次增长；TIER_ILVL 是各阶所需物品等级。
  // 前 6 阶（物品等级 24 以内，层级 0 能见到的全部）和改版前一样；后 4 阶（31 / 38 / 46 / 55）给轮回层级 1 以后用，
  // 按同样的 g 接着涨。soft 的词缀（抗性、速度、暴击这类有上限或收益递增的）从 SOFT_TIER 阶往上每阶只按 √g 涨，
  // 免得一条抗性就顶满、一双鞋子跑出两倍移速
  G.TIER_ILVL = [1, 5, 9, 13, 18, 24, 31, 38, 46, 55];
  G.SOFT_TIER = 5;
  const ARM = ['helm', 'body', 'gloves', 'boots'];
  const JEW = ['ring', 'amulet'];
  function A(id, type, label, stat, lo, hi, g, slots, w) {
    return { id, type, label, stat, lo, hi, g, slots, w };
  }
  G.AFFIXES = [
    A('life', 'prefix', '健壮', 'life', 8, 14, 1.42, ARM.concat(['belt'], JEW), 10),
    A('mana', 'prefix', '灵慧', 'mana', 8, 13, 1.38, ['helm', 'belt', 'weapon'].concat(JEW), 6),
    A('armour', 'prefix', '坚固', 'armour', 10, 18, 1.5, ARM.concat(['belt']), 8),
    A('incPhys', 'prefix', '锋锐', 'incPhys', 6, 10, 1.35, ['weapon', 'gloves'].concat(JEW), 6),
    A('incFire', 'prefix', '炽燃', 'incFire', 6, 10, 1.35, ['weapon'].concat(JEW), 5),
    A('incCold', 'prefix', '凛冬', 'incCold', 6, 10, 1.35, ['weapon'].concat(JEW), 5),
    A('incLight', 'prefix', '雷殛', 'incLight', 6, 10, 1.35, ['weapon'].concat(JEW), 5),
    A('incAll', 'prefix', '凶暴', 'incAll', 4, 7, 1.33, ['weapon', 'amulet'], 4),
    // 武器上的物理附加改为本地词缀（wAdd，只加这把武器的伤害）；手套 / 首饰上的照旧对所有技能生效
    A('addPhys', 'prefix', '裂伤', 'addPhys', 2, 3, 1.5, ['gloves'].concat(JEW), 5),
    A('addFire', 'prefix', '淬火', 'addFire', 2, 4, 1.5, ['weapon', 'gloves'].concat(JEW), 4),
    A('addCold', 'prefix', '覆霜', 'addCold', 2, 4, 1.5, ['weapon', 'gloves'].concat(JEW), 4),
    A('addLight', 'prefix', '蓄电', 'addLight', 2, 4, 1.5, ['weapon', 'gloves'].concat(JEW), 4),
    A('moveSpeed', 'prefix', '迅足', 'moveSpeed', 4, 6, 1.22, ['boots'], 9),
    A('resFire', 'suffix', '御火', 'resFire', 6, 10, 1.3, ARM.concat(['belt'], JEW), 8),
    A('resCold', 'suffix', '御霜', 'resCold', 6, 10, 1.3, ARM.concat(['belt'], JEW), 8),
    A('resLight', 'suffix', '御雷', 'resLight', 6, 10, 1.3, ARM.concat(['belt'], JEW), 8),
    A('speed', 'suffix', '迅击', 'speed', 3, 5, 1.3, ['weapon', 'gloves', 'ring'], 6),
    A('crit', 'suffix', '洞察', 'crit', 6, 10, 1.35, ['weapon', 'helm', 'gloves'].concat(JEW), 6),
    A('critMulti', 'suffix', '致命', 'critMulti', 6, 10, 1.3, ['weapon'].concat(JEW), 5),
    A('lifeRegen', 'suffix', '复苏', 'lifeRegen', 1, 2, 1.5, ['helm', 'body', 'belt'].concat(JEW), 5),
    A('manaRegen', 'suffix', '清明', 'manaRegen', 8, 14, 1.3, ['helm', 'weapon'].concat(JEW), 5),
    A('lifeOnKill', 'suffix', '嗜血', 'lifeOnKill', 1, 3, 1.4, ['weapon', 'gloves', 'ring'], 4),
    A('rarity', 'suffix', '寻宝', 'rarity', 5, 9, 1.25, ['helm', 'gloves', 'boots'].concat(JEW), 4),
    // 混沌：混沌伤害提高只给混沌（三种元素的提高也给混沌），附加混沌比元素附加低一档（混沌吃三份加成）
    A('incChaos', 'prefix', '渊蚀', 'incChaos', 6, 10, 1.35, ['weapon'].concat(JEW), 4),
    A('addChaos', 'prefix', '蚀刻', 'addChaos', 1, 3, 1.5, ['weapon', 'gloves'].concat(JEW), 3),
    A('bindAil', 'suffix', '缚渊', 'bindAil', 8, 13, 1.3, ['weapon', 'gloves', 'amulet'], 4),
    // 元素穿透（enemy-resist）：你亲手的元素伤害穿透敌人的元素抗性（召唤物不吃），和辅助「破障」相加，压到负数时最低 G.ENEMY_RES.floor
    A('elemPen', 'suffix', '透元', 'elemPen', 3, 4, 1.07, ['weapon', 'amulet'], 3),
    // 召唤物词缀。baseW：按基底（BASES 里的下标）调整出现权重——杖类武器（木杖 / 骨杖）更容易出召唤物伤害；
    // minIlvl / rareOnly：只在物品等级够高的稀有物品上出现
    Object.assign(A('minionDmg', 'prefix', '统御', 'minionDmg', 6, 10, 1.35, ['weapon'].concat(JEW), 5), { baseW: { weapon: [0.4, 1.8, 1.8, 0.4, 0.4, 0.4, 0.4, 2.6, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 1.8] } }),
    // 武器本地词缀（local）：改的是这把武器自己的伤害，施法武器（杖类、魂幡）很少出
    Object.assign(A('wInc', 'prefix', '淬锋', 'wInc', 8, 13, 1.25, ['weapon'], 7), { local: true, baseW: { weapon: [1, 0.3, 0.3, 1, 1, 1, 1, 0.2, 1, 1, 1, 1, 1, 1, 0.3] } }),
    // 机炮 / 喷枪不出「重锻」：它们的基础伤害低、出手极快，固定的本地附加对它们是几倍的收益
    Object.assign(A('wAdd', 'prefix', '重锻', 'wAdd', 2, 3, 1.33, ['weapon'], 6), { local: true, baseW: { weapon: [1, 0.3, 0.3, 1, 1, 1, 1, 0.2, 0, 0, 1, 1, 1, 1, 0.3] } }),
    // 远程武器专属：baseW 只给枪械（机炮 / 喷枪 / 左轮）或弓（鹰眼 / 追猎 / 符文 / 霜弓）非零权重
    Object.assign(A('heatGain', 'suffix', '炽膛', 'heatGain', 6, 10, 1.2, ['weapon'], 6), { baseW: { weapon: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0] } }),
    Object.assign(A('heatDmg', 'prefix', '赤热', 'heatDmg', 10, 16, 1.3, ['weapon'], 5), { baseW: { weapon: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0] } }),
    Object.assign(A('focusGain', 'suffix', '凝神', 'focusGain', 6, 10, 1.2, ['weapon'], 6), { baseW: { weapon: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0] } }),
    Object.assign(A('rangeDmg', 'prefix', '远矢', 'rangeDmg', 10, 16, 1.3, ['weapon'], 5), { baseW: { weapon: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0] } }),
    A('minionLife', 'prefix', '骸固', 'minionLife', 8, 13, 1.3, ['helm', 'body', 'belt'], 5),
    Object.assign(A('minionCap', 'suffix', '万骸', 'minionCap', 1, 1, 1, ['amulet'], 2), { minIlvl: 18, rareOnly: true }),
    // 只出现在烬铸武器上的词缀行（slots 为空、权重 0：随机掉落和打造都不会出）
    A('uIncElem', 'prefix', '三相', 'incElem', 8, 13, 1.35, [], 0),
    A('uAilment', 'suffix', '蚀相', 'ailment', 8, 13, 1.3, [], 0),
    // 只出现在熄烛冠上（巅峰渊契的专属行）：不随物品等级变（g 1），区间就是 [lo, hi]
    A('darkDmg', 'suffix', '暗域', 'darkDmg', 20, 28, 1, [], 0),
    // 只出现在双生坠上：你和召唤物的总伤害额外（g 1：不分阶，区间就是 lo–hi）
    A('uAllMore', 'prefix', '双生', 'allMore', 10, 14, 1, [], 0),
  ];
  G.AFFIX_BY_ID = {};
  for (const a of G.AFFIXES) G.AFFIX_BY_ID[a.id] = a;
  for (const id of ['moveSpeed', 'resFire', 'resCold', 'resLight', 'speed', 'crit', 'critMulti', 'manaRegen', 'rarity', 'uAilment', 'heatGain', 'focusGain', 'bindAil', 'elemPen']) G.AFFIX_BY_ID[id].soft = true;

  // ---------- 烬铸武器（稀有度 3）----------
  // 名字、武器类型和词缀行都是固定的，只有数值在区间里掷。区间跟着物品等级走：每一行取这条词缀在该物品等级最高阶的区间，
  // 下限 × k[0]、上限 × k[1]（fixed 的行是固定值，不进完美度）。基础伤害按普通武器的公式在掉落的物品等级上算，成色固定取 BASE_Q
  // （普通武器 0.9–1.1 的上沿），所以层级越高掉的同一把越强。裸属性大致相当于同物品等级最好的稀有武器，强在机制上。
  // boss：只由这个首领掉（层级 1 起）；mech：机制（game.js 里按 P.uMech 判断）
  G.UNIQUE_BASE_Q = 1.1;
  G.UNIQUES = {
    jinduan: {
      name: '烬断', base: 6, boss: 'warden', mech: 'blade', mechName: '残刃', uskill: 'ashcuts',
      lines: [{ id: 'wInc', k: [1.7, 2.3] }, { id: 'crit', k: [1.6, 2.2] }, { id: 'critMulti', k: [1.1, 1.5] }, { id: 'speed', k: [0.9, 1.3] }],
      lore: '监察者的断刀，还烫手。',
    },
    sanxiang: {
      name: '三相之心', base: 1, boss: 'weaver', mech: 'tri', mechName: '三相共鸣', uskill: 'tristorm',
      lines: [{ id: 'uIncElem', k: [1.15, 1.65] }, { id: 'uAilment', k: [1.0, 1.5] }, { id: 'speed', k: [1.0, 1.4] }, { id: 'addLight', k: [0.95, 1.35] }],
      lore: '三种元素，谁也不服谁。',
    },
    wanhun: {
      name: '万魂旗', base: 7, boss: 'lord', mech: 'soul', mechName: '魂火轮回', uskill: 'soulhost',
      lines: [{ id: 'minionDmg', k: [0.1, 0.2] }, { id: 'minionLife', k: [0.3, 0.6] }, { id: 'minionCap', fixed: 1 }, { id: 'wInc', k: [2.0, 2.8] }],
      lore: '旗上拴着亡魂。',
    },
    // 熔芯（左轮）：熔渣巨像掉。R 是它专属的「乱射」；机制「熔芯弹」——每一轮的最后一发必定暴击，并在命中处炸开
    rongxin: {
      name: '熔芯', base: 12, boss: 'golem', mech: 'core', mechName: '熔芯弹', uskill: 'wildfire',
      lines: [{ id: 'wInc', k: [1.7, 2.3] }, { id: 'critMulti', k: [1.1, 1.5] }, { id: 'heatGain', k: [1.2, 1.7] }, { id: 'speed', k: [0.9, 1.3] }],
      lore: '巨像的芯做的枪。',
    },
    // 凛羽（弓，内部 id 仍是 jinyu）：第五个区域（坠星裂谷）的首领衔星巨兽掉（bossZone 兜底：首领 id 对不上时取这个区域的首领，见 G.syncUniqueBosses）。
    // R 是专属的「凛冬」；机制「碎晶连跳」写在它的普攻里（basic_emberbow 的 spark），这里加强：冰晶给目标灌冰霜异常值
    // （内部 id 仍沿用 jinyu / emberbow / emberstorm / mech 'ember'，旧存档不用迁移）
    jinyu: {
      name: '凛羽', base: 13, boss: 'behemoth', bossZone: 'rift', mech: 'ember', mechName: '碎晶连跳', uskill: 'emberstorm',
      lines: [{ id: 'wInc', k: [1.6, 2.2] }, { id: 'incCold', k: [1.2, 1.7] }, { id: 'focusGain', k: [1.2, 1.7] }, { id: 'crit', k: [1.2, 1.7] }],
      lore: '用坠星的冰削的弓。',
    },
    // 星蚀（短杖）：衔星巨兽掉，和凛羽共用一次掉落判定与保底（G.UNIQUE_ALT）。没有专属烬铸技：拿着它时武器技秘弹连射的属性固定为混沌。
    // 机制「渊口」见 G.VOID_MOUTH
    xingshi: {
      name: '星蚀', base: 2, boss: 'behemoth', bossZone: 'rift', mech: 'void', mechName: '渊口',
      lines: [{ id: 'incChaos', k: [1.6, 2.2] }, { id: 'addChaos', k: [1.2, 1.6] }, { id: 'bindAil', k: [1.3, 1.8] }, { id: 'speed', k: [1.0, 1.4] }],
      lore: '一颗烧空的坠星。',
    },
    // 长明（提灯，class-d2b1）：巅峰首领熄烛者掉（pin：不进 G.UNIQUE_BY_BOSS，掉落在 game.js 的 G.pinKill 里单独掷，见 G.RELIGHT）。
    //   R 是专属的「灯海」；机制「续火」见 G.RELIGHT
    changming: {
      name: '长明', base: 14, boss: 'snuffer', pin: true, mech: 'relight', mechName: '续火', uskill: 'lampsea',
      lines: [{ id: 'incFire', k: [1.3, 1.8] }, { id: 'minionDmg', k: [1.3, 1.8] }, { id: 'speed', k: [1.0, 1.4] }, { id: 'manaRegen', k: [1.0, 1.5] }],
      lore: '熄烛者提的灯，又亮了。',
    },
  };
  G.UNIQUE_IDS = Object.keys(G.UNIQUES);
  G.UNIQUE_BY_BOSS = {};
  // 同一个首领的第二把（及以后的）烬铸：首领 → [烬铸 id]。掉落判定次数与保底不变，掉了之后一半给 UNIQUE_BY_BOSS 的那把、一半给这里的（见 game.js 的 uniqueDrop）
  G.UNIQUE_ALT = {};
  // 首领 → 它掉的烬铸 id。boss 不在 G.BOSSES 里时（新首领还没定名）按 bossZone 取那个区域的首领（game.js 启动时再对一遍）
  // 实在对不上（那个首领还不存在）时：U.boss 暂时指向最后一个区域的首领（只为界面能显示），但不登记掉落
  G.syncUniqueBosses = function () {
    for (const k of Object.keys(G.UNIQUE_BY_BOSS)) delete G.UNIQUE_BY_BOSS[k];
    for (const k of Object.keys(G.UNIQUE_ALT)) delete G.UNIQUE_ALT[k];
    const B = G.BOSSES || {};
    for (const id of G.UNIQUE_IDS) {
      const U = G.UNIQUES[id];
      if (U.boss0 === undefined) U.boss0 = U.boss;
      if (U.pin) continue; // 巅峰首领掉的（长明）：单独掷，不登记
      let b = U.boss0;
      if (!B[b] && U.bossZone && G.ZONES) {
        const z = G.ZONES.find((zz) => zz.id === U.bossZone) || (G.ZONES.length > 4 ? G.ZONES[4] : null);
        if (z && B[z.boss]) b = z.boss;
      }
      if (B[b] && !G.UNIQUE_BY_BOSS[b]) {
        U.boss = b;
        G.UNIQUE_BY_BOSS[b] = id;
      } else if (B[b]) {
        U.boss = b;
        (G.UNIQUE_ALT[b] = G.UNIQUE_ALT[b] || []).push(id);
      } else if (!B[b] && G.ZONES && G.ZONES.length) {
        U.boss = G.ZONES[G.ZONES.length - 1].boss;
      }
    }
  };
  G.syncUniqueBosses();
  // 掉率：层级 1 为 chance[1]（15%），层级 2 起 chance[2]（25%）；首领连续 pity（2）次没掉它的武器，下一次必掉
  // （最晚第 3 次击杀，掉了就清零）。五个首领各掉一把：巨像 → 熔芯，霜织者 → 三相之心，监察者 → 烬断，烬渊之主 → 万魂旗，第五区首领 → 凛羽
  G.UNIQUE_DROP = { chance: [0, 0.15, 0.25], pity: 2 };
  G.uniqueChance = (tier) => (tier >= 2 ? G.UNIQUE_DROP.chance[2] : tier >= 1 ? G.UNIQUE_DROP.chance[1] : 0);
  // 机制数值（平衡机器人量过：对位构筑比同物品等级「6 条最高阶词缀取中值」的顶级稀有快约两到三成）：
  // 残刃：max 层引爆，mult 倍武器伤害（必定暴击），波及 r 米内别的敌人 splash 倍；带残刃的敌人倒下，残刃飞到 jump 米内最近的敌人身上
  //   （拿着烬断时 R 上是烬铸技「千刃归烬」，不再是瞬断；它收刀时把残刃吃掉换成额外伤害）
  // 三相共鸣：半径 r、另外两种元素各灌 k 条；refresh：已感电 / 冰缓的续满时间；heat：没攒过火焰伤害的敌人被灌爆时按源头的火焰伤害爆燃；
  //   grow：拿着它时首领因正常触发而变高的阈值 × grow（0 = 不变高）
  // 魂火轮回：魂火 k 倍最大生命、半径 r；继承武器伤害的比例最多 × inherit（gated：提高的部分按武器物品等级的继承折算走）；
  //   free：自动召唤不耗魔力
  G.MARK = { max: 5, mult: 11, r: 2.5, splash: 0.3, jump: 5 };
  G.TRI = { r: 5, k: 0.75, refresh: true, heat: true, grow: 0 };
  G.SOULFIRE = { k: 0.15, r: 3, inherit: 1.5, gated: true, free: true };
  // 机制说明按上面的数值写（改数值时说明跟着变）
  const pc = (x) => Math.round(x * 100) + '%';
  G.UNIQUES.jinduan.mechDesc = G.TF('暴击留下残刃；叠满 {max} 道引爆，造成 {mult} 武器伤害（物理，必定暴击），{r} 米内其他敌人受到其中 {splash}。', { max: G.MARK.max, mult: pc(G.MARK.mult), r: G.MARK.r, splash: pc(G.MARK.splash) });
  G.UNIQUES.jinduan.mechAlt = G.TF('带着残刃的敌人倒下时，残刃飞到 {r} 米内最近的敌人身上。', { r: G.MARK.jump });
  G.UNIQUES.sanxiang.mechDesc = G.TF('任何敌人触发冻结、爆燃或感电时，{r} 米内的敌人另外两种元素的异常值各加满条的 {k}。', { r: G.TRI.r, k: pc(G.TRI.k) }) +
    (G.TRI.grow < 1 ? G.T('首领的异常阈值不再变高。') : '');
  G.UNIQUES.sanxiang.mechAlt = G.T('包括触发者自己。已在感电或冰缓中的改为续满时间；被灌爆的爆燃沿用源头的火焰伤害；共鸣灌满的异常不再引发共鸣。');
  G.UNIQUES.wanhun.mechDesc = G.TF('召唤物倒下时变成魂火，对 {r} 米内的敌人造成它最大生命 {k} 的火焰伤害。自动召唤不耗魔力。', { r: G.SOULFIRE.r, k: pc(G.SOULFIRE.k) }) +
    (G.SOULFIRE.gated ? G.TF('召唤物继承的武器伤害最多提高 {p}。', { p: pc(G.SOULFIRE.inherit - 1) }) : G.TF('召唤物继承的武器伤害提高 {p}。', { p: pc(G.SOULFIRE.inherit - 1) }));
  G.UNIQUES.wanhun.mechAlt = G.SOULFIRE.gated ? G.T('继承的加成和继承本身一样，按武器的物品等级折算。') : '';
  // 熔芯弹：每一轮（6 发）的最后一发必定暴击，命中时在目标处炸开半径 r、mult 倍伤害的火焰爆炸（不伤目标本身）
  G.CORE_ROUND = { r: 2.5, mult: 0.8 };
  // 碎晶连跳（凛羽）：普攻的冰晶（basic_emberbow.spark）每跳额外灌入 ignite 条冰霜异常值
  G.EMBER_MECH = { ignite: 0.12 };
  G.UNIQUES.rongxin.mechDesc = G.TF('每轮最后一发必定暴击，并在命中处炸开，对 {r} 米内其他敌人造成 {mult} 的火焰伤害。', { r: G.CORE_ROUND.r, mult: pc(G.CORE_ROUND.mult) });
  G.UNIQUES.jinyu.mechDesc = G.TF('普攻的冰晶每跳额外灌入满条 {k} 的冰霜异常值。', { k: pc(G.EMBER_MECH.ignite) });
  // 渊口（星蚀）：任何敌人触发渊缚时，脚下张开一道小黑洞：半径 radius、持续 dur 秒、牵引 × pull、每跳伤害按你的黑洞宝石的 dmg 倍
  //   （没学黑洞时按同等级的基础值）；同时最多 max 道，每 gap 秒最多新开一道
  G.VOID_MOUTH = { radius: 2.4, dur: 1.5, pull: 0.6, dmg: 0.5, max: 2, gap: 2, tick: 0.25 }; // tick：渊口自己的跳（黑洞改成 0.5 秒一跳后渊口照旧 0.25）
  G.UNIQUES.xingshi.mechDesc = G.TF('敌人触发渊缚时，脚下张开渊口：{dur} 秒的小黑洞，半径 {radius} 米，牵引为黑洞的 {pull}，每跳伤害为你黑洞的 {dmg}。秘弹连射固定为混沌。',
    { dur: G.VOID_MOUTH.dur, radius: G.VOID_MOUTH.radius, pull: pc(G.VOID_MOUTH.pull), dmg: pc(G.VOID_MOUTH.dmg) });
  G.UNIQUES.xingshi.mechAlt = G.TF('同时最多 {max} 道，每 {gap} 秒最多新开一道。', { max: G.VOID_MOUTH.max, gap: G.VOID_MOUTH.gap });
  // 续火（长明）：死在你灯光里（小灯 lampR 米内、灯海阵里，或你身边 near 米内）的普通怪（不是精英、首领），chance 几率被重新点燃，
  //   站起来替你打 dur 秒。算烬骸仆从（伤害 / 生命按你的烬骸仆从宝石算，没学时按 1 级），但不占仆从上限，同时最多 cap 具。死在灯海里的必定点燃。
  // 掉落：熄烛者每次击杀 drop 几率，连续 pity 次没掉，下一次必掉（save.lampPity，和巅峰渊契的保底分开）。没有职业的存档不掷这一下
  G.RELIGHT = { chance: 0.3, near: 4, dur: 6, cap: 4, drop: 0.25, pity: 2 };
  G.UNIQUES.changming.mechDesc = G.TF('死在你灯光里的普通怪有 {chance} 几率被重新点燃，替你打 {dur} 秒，最多同时 {cap} 具。', { chance: pc(G.RELIGHT.chance), dur: G.RELIGHT.dur, cap: G.RELIGHT.cap });
  G.UNIQUES.changming.mechAlt = G.TF('灯光：小灯照到的地方，或你身边 {near} 米内。点燃的骸骨算烬骸仆从，不占数量上限。死在灯海里的必定点燃。', { near: G.RELIGHT.near });
  // 分解烬铸武器：固定 G.SPARK.salvHi 火星（按物品等级涨，要确认两次）

  // ---------- 渊契（稀有度 4）----------
  // 只出在非武器的 7 个部位，和烬铸武器是两条线（不进 G.UNIQUES：syncUniqueBosses 不会把它们挂到首领的烬铸掉落上）。
  // 词缀行固定，数值按烬铸的同一套规则在掉落时的物品等级上掷（G.relicLineRange）；裸属性比同物品等级的好稀有少一行，强在机制。
  // base：这个部位 BASES 里的下标；src：掉落来源（boss 区域首领 / enc 异兆 / seal 烈印 / pinnacle 熄烛者，见 G.RELIC_DROP）；
  // boss / enc：具体哪个首领、哪种异兆。机制按 id 判断（game.js「渊契」一节的 P.relic[id]），数值在 G.RELIC_MECH
  G.RELICS = {
    panzhong: {
      name: '磐踵', slot: 'boots', base: 0, src: 'boss', boss: 'golem', mechName: '踏震',
      lines: [{ id: 'moveSpeed', k: [0.9, 1.2] }, { id: 'life', k: [1.0, 1.4] }, { id: 'armour', k: [1.0, 1.3] }],
      lore: '从巨像脚上扒下来的。',
    },
    nuchao: {
      name: '怒潮', slot: 'gloves', base: 0, src: 'boss', boss: 'warden', mechName: '蓄潮',
      lines: [{ id: 'incPhys', k: [1.0, 1.4] }, { id: 'speed', k: [0.9, 1.2] }, { id: 'life', k: [0.9, 1.2] }],
    },
    duanyue: {
      name: '断岳', slot: 'belt', base: 0, src: 'enc', enc: 'trial', mechName: '崩势',
      lines: [{ id: 'life', k: [1.1, 1.5] }, { id: 'armour', k: [1.0, 1.3] }, { id: 'resCold', k: [1.0, 1.3] }],
      lore: '带扣是块山石。',
    },
    qianmu: {
      name: '千目', slot: 'helm', base: 0, src: 'enc', enc: 'wanderer', mechName: '必然',
      lines: [{ id: 'crit', k: [1.3, 1.8] }, { id: 'life', k: [0.9, 1.2] }, { id: 'resLight', k: [1.0, 1.3] }],
      lore: '七只眼，轮流睁着。',
    },
    huixuan: {
      name: '回旋', slot: 'amulet', base: 0, src: 'boss', boss: 'weaver', mechName: '回旋',
      lines: [{ id: 'critMulti', k: [1.0, 1.4] }, { id: 'incPhys', k: [1.0, 1.3] }],
      lore: '扔出去的总会回来。',
    },
    zhuixing: {
      name: '陨织袍', slot: 'body', base: 0, src: 'seal', sealOnly: true, mechName: '星雨',
      lines: [{ id: 'life', k: [1.0, 1.4] }, { id: 'resFire', k: [1.2, 1.6] }, { id: 'lifeRegen', k: [1.0, 1.3] }],
      lore: '下摆缀满了星星。',
    },
    dianqiao: {
      name: '电桥', slot: 'ring', base: 2, src: 'enc', enc: 'guard', mechName: '电桥',
      lines: [{ id: 'incLight', k: [1.2, 1.6] }, { id: 'addLight', k: [1.0, 1.3] }, { id: 'mana', k: [1.0, 1.3] }],
    },
    yibian: {
      name: '异变', slot: 'amulet', base: 2, src: 'enc', enc: 'ember', mechName: '混相',
      lines: [{ id: 'incFire', k: [0.7, 1.0] }, { id: 'incCold', k: [0.7, 1.0] }, { id: 'incLight', k: [0.7, 1.0] }],
    },
    haiwang: {
      name: '骸王冠', slot: 'helm', base: 0, src: 'boss', boss: 'lord', mechName: '独骸',
      lines: [{ id: 'minionLife', k: [1.2, 1.6] }, { id: 'life', k: [1.0, 1.3] }, { id: 'resFire', k: [1.0, 1.3] }],
      lore: '王只能有一个。',
    },
    tongshang: {
      name: '同殇甲', slot: 'body', base: 0, src: 'enc', enc: 'box', mechName: '同殇',
      lines: [{ id: 'minionLife', k: [1.2, 1.6] }, { id: 'life', k: [1.0, 1.4] }, { id: 'armour', k: [1.0, 1.3] }],
    },
    zhaohun: {
      name: '招魂带', slot: 'belt', base: 0, src: 'enc', enc: 'echo', mechName: '随影',
      lines: [{ id: 'life', k: [1.0, 1.3] }, { id: 'minionLife', k: [1.0, 1.4] }, { id: 'mana', k: [1.0, 1.3] }],
      lore: '铃一响，都会赶来。',
    },
    yinli: {
      name: '引力核', slot: 'ring', base: 3, src: 'boss', boss: 'behemoth', mechName: '随核',
      lines: [{ id: 'incChaos', k: [1.2, 1.6] }, { id: 'addChaos', k: [1.0, 1.3] }, { id: 'mana', k: [1.0, 1.3] }],
      lore: '个头小，分量重。',
    },
    yuanfu: {
      name: '渊缚链', slot: 'gloves', base: 0, src: 'seal', sealOnly: true, mechName: '锁链',
      lines: [{ id: 'addChaos', k: [1.2, 1.6] }, { id: 'bindAil', k: [1.2, 1.6] }, { id: 'life', k: [1.0, 1.3] }],
    },
    // 烈印专属（seal-relics）：每个区域首领一件，只在烈印下从它的烈印组里掉（sealOnly）
    rongzhang: {
      name: '熔掌', slot: 'gloves', base: 0, src: 'seal', sealOnly: true, mechName: '渣火',
      lines: [{ id: 'incPhys', k: [1.0, 1.4] }, { id: 'life', k: [0.9, 1.2] }, { id: 'resFire', k: [1.0, 1.3] }],
      lore: '指缝里卡着熔渣。',
    },
    shuangxiao: {
      name: '霜绡', slot: 'body', base: 0, src: 'seal', sealOnly: true, mechName: '冰梭',
      lines: [{ id: 'life', k: [1.0, 1.4] }, { id: 'incCold', k: [1.0, 1.3] }, { id: 'resCold', k: [1.2, 1.6] }],
      lore: '织得太密，透不进风。',
    },
    silei: {
      name: '司雷盔', slot: 'helm', base: 0, src: 'seal', sealOnly: true, mechName: '传雷',
      lines: [{ id: 'incLight', k: [1.0, 1.4] }, { id: 'life', k: [0.9, 1.2] }, { id: 'resLight', k: [1.0, 1.3] }],
      lore: '盔缝里一直噼啪作响。',
    },
    yuanlun: {
      name: '渊轮', slot: 'ring', base: 0, src: 'seal', sealOnly: true, mechName: '轮转',
      lines: [{ id: 'speed', k: [0.9, 1.2] }, { id: 'mana', k: [1.0, 1.3] }, { id: 'manaRegen', k: [1.0, 1.3] }],
      lore: '转一圈，换一副面孔。',
    },
    chenxing: {
      name: '沉星', slot: 'boots', base: 0, src: 'seal', sealOnly: true, mechName: '坍引',
      lines: [{ id: 'moveSpeed', k: [0.9, 1.2] }, { id: 'life', k: [1.0, 1.3] }, { id: 'armour', k: [1.0, 1.3] }],
      lore: '每走一步，地往下陷一点。',
    },
    // 巅峰专属（只有熄烛者掉，D5）：不进 G.RELIC_IDS（随机掉落、拾烬客都不出），图鉴另列在普通渊契后面（G.RELIC_CODEX）
    xizhu: {
      // rqv 2：巅峰改版（机制「暗域」、四行词缀，冰霜抗性换成生命回复、新增专属的暗域增伤）。
      // 旧存档里的熄烛冠读档时按原来的分位原地升级，见 game.js 的 migrateXizhu
      name: '熄烛冠', slot: 'helm', base: 0, src: 'pinnacle', pinnacle: true, mechName: '暗域', rqv: 2,
      lines: [{ id: 'life', k: [1.6, 2.0] }, { id: 'crit', k: [1.8, 2.3] }, { id: 'lifeRegen', k: [1.4, 1.8] }, { id: 'darkDmg', k: [1, 1] }],
      lore: '只剩一根烛芯在冒烟。',
    },
    shuangsheng: {
      name: '双生坠', slot: 'amulet', base: 0, src: 'pinnacle', pinnacle: true, mechName: '余响', rqv: 2,
      // 巅峰护符：四行都比普通渊契（k 1.0–1.4）高一截；最后一行只有它有（旧存档的升级见 game.js 的 migrateTwin）
      lines: [{ id: 'incAll', k: [1.5, 1.9] }, { id: 'speed', k: [1.3, 1.6] }, { id: 'critMulti', k: [1.3, 1.6] }, { id: 'uAllMore', k: [1, 1] }],
      lore: '一半暖，一半冷。',
    },
  };
  // 普通渊契（随机掉落、图鉴、图标都按这个列表）；巅峰专属另列
  G.RELIC_IDS = Object.keys(G.RELICS).filter((id) => !G.RELICS[id].pinnacle);
  G.RELIC_PINNACLE = Object.keys(G.RELICS).filter((id) => G.RELICS[id].pinnacle);
  G.RELIC_CODEX = G.RELIC_IDS.concat(G.RELIC_PINNACLE); // 图鉴、图标按这个列表（巅峰专属排在最后）
  // sealOnly：只在烈印下从首领的烈印组里掉（G.relicSealDrop）。拾烬客的货架、熄烛者顺带的普通渊契都只从 RELIC_OPEN 里挑
  G.RELIC_OPEN = G.RELIC_IDS.filter((id) => !G.RELICS[id].sealOnly);
  // 掉落来源：src 是各来源的总开关（boss 现在开；enc 异兆、seal 烈印等 D4 / D3 上线再开；trader 拾烬客的货架随 D4）。
  // boss：每个区域首领一件、和烬铸分开掷，几率和保底跟烬铸（G.UNIQUE_DROP）一样：层级 1 为 chance[1]（15%）、层级 2 起 chance[2]（25%），
  //   烈印（W ≥ 6）再 × sealMul、最终几率不超过 sealCap（35%）；连续 pity（2）次没掉，下一次必掉（按渊契 id 计）
  // enc：异兆成功才掷（层级 ≥ 1，15%、保底 3）；trader：拾烬客货架（层级 ≥ 2）摆一件的几率
  // seal：烈印（W ≥ minW）下击杀区域首领再掷一次（10%、保底 3，5 个首领共用 'seal' 这一份保底）。掉哪件看 pool[首领]（G.relicSealPick）：
  //   每个首领一组，含它自己那一件（再给一次机会）、异兆渊契和烈印专属（sealOnly）；图鉴里这组还有没拾到的就在没拾到的里平均挑，都拾到过就整组平均挑。
  //   烈印专属只在烈印下、只从自己的首领掉：熔掌 巨像、司雷盔 监察者、霜绡 霜织者、渊缚链 / 渊轮 烬渊之主、陨织袍 / 沉星 衔星巨兽；
  //   pool 里没有的首领（熄烛者等）不掷、也不计保底
  // 旧存档里攒下的保底计数读档时截到新的 pity（见 game.js 的 sanitize），超过的下一次就必掉
  G.RELIC_DROP = {
    src: { boss: true, enc: false, seal: false, trader: false },
    boss: { chance: [0, 0.15, 0.25], pity: 2 },
    enc: { chance: 0.15, pity: 3, minTier: 1 },
    seal: {
      chance: 0.1, pity: 3, minW: 6,
      pool: {
        golem: ['panzhong', 'duanyue', 'yibian', 'rongzhang'],
        warden: ['nuchao', 'dianqiao', 'qianmu', 'silei'],
        weaver: ['huixuan', 'tongshang', 'zhaohun', 'shuangxiao'],
        lord: ['haiwang', 'yuanfu', 'yuanlun'],
        behemoth: ['yinli', 'zhuixing', 'chenxing'],
      },
    },
    trader: { chance: 0.06, minTier: 2 },
    // 熄烛者（D5）：巅峰专属（熄烛冠 / 双生坠各半）首杀必掉，之后 chance、连续 pity 次没掉下一次必掉（保底按 'pinnacle' 存在 save.pinnacle.pity）；
    // 另外 normal 的几率掉一件随机普通渊契
    pinnacle: { chance: 0.3, pity: 3, normal: 0.2 },
    sealMul: 1.5,
    sealCap: 0.35,
  };
  // 异兆的名字（图鉴里写来源用；D4 的 G.ENCOUNTERS 上线后以那边为准）
  G.RELIC_ENC_NAME = { guard: '守隙', wanderer: '游荡者', trial: '试锋', box: '缚匣', echo: '残影', ember: '落烬' };
  G.RELIC_BY_BOSS = {};
  G.RELIC_BY_ENC = {};
  for (const id of G.RELIC_IDS) {
    const R = G.RELICS[id];
    if (R.src === 'boss') G.RELIC_BY_BOSS[R.boss] = id;
    if (R.src === 'enc') G.RELIC_BY_ENC[R.enc] = id;
  }
  // 每件渊契出在哪些首领的烈印组里（图鉴写来源用，按 RELIC_DROP.seal.pool 生成）
  G.RELIC_SEAL_BOSS = {};
  for (const kind of Object.keys(G.RELIC_DROP.seal.pool)) for (const id of G.RELIC_DROP.seal.pool[kind]) (G.RELIC_SEAL_BOSS[id] = G.RELIC_SEAL_BOSS[id] || []).push(kind);
  G.relicChance = (tier) => (tier >= 2 ? G.RELIC_DROP.boss.chance[2] : tier >= 1 ? G.RELIC_DROP.boss.chance[1] : 0);
  // 机制数值（game.js 的「渊契」一节读这里；改数值时说明跟着变）：
  // 踏震 panzhong：翻滚落地震地，半径 r（吃范围）、mult 倍武器伤害（物理攻击，吃你的加成、不吃辅助）、削架势 poise、击退 kb；两次至少隔 gap 秒；翻滚冷却 × (1 + rollCd)
  // 崩势 duanyue：精英 / 首领被打出破绽时，r 米内的普通怪同时破绽 t 秒（停手、受伤 × 破绽倍率）；处决时目标 sweepR 米内处于破绽的敌人各吃处决伤害的 sweep
  // 必然 qianmu：命中把暴击率加进计数器，满 100 必暴并扣 100；暴击伤害 critMulti（点）
  // 回旋 huixuan：飞刃改成渊式「回旋」（G.VARIANTS.blade.c）；这里只剩弓 / 左轮的普攻：到射程尽头或第一次撞墙时折返，回程 back 倍、可再中；射程 × range
  // 混相 yibian：火 / 冰 / 雷灌进同一条异常值，累积速度 rate，满了三种效果各 × k
  // 同殇 tongshang：你受到的伤害 share 转给 r 米内最近的召唤物；召唤物最大生命 +life%；召唤物倒下时你回复它最大生命的 heal
  // 随影 zhaohun：翻滚 delay 秒后召唤物闪到你落点周围、各砸一下（半径 r，各自一击 × mult，守像 × multBig）；翻滚冷却 × (1 + rollCd)
  // 蓄潮 nuchao / 星雨 zhuixing / 电桥 dianqiao / 独骸 haiwang / 随核 yinli：改成了技能的渊式（数值在 G.VARIANTS 各技能的 c 里）
  // 锁链 yuanfu：同一时刻处于渊缚的敌人连成一串（最多 max 个），其中一个受到你的伤害，其余每个分到 share
  // 渣火 rongzhang：你和召唤物每一击的物理伤害 × conv 也灌进火焰异常值（并计入爆燃的平均每击）；伤害类型不变；爆燃的击退 × kb
  // 冰梭 shuangxiao：冻结中的敌人死亡时（死亡异常那一代），射出 n 枚冰梭打 r 米内最近的 n 个不同的敌人，每枚 = 死者最大生命 × k 的冰霜伤害
  //   （会累积冰霜异常值；代数和死亡异常同一套，最多 BUILDUP.deathGen 代）
  // 传雷 silei：感电放电弧时多 extra 道，没感电的敌人排在前面，每道再给目标灌满条 fill 的闪电异常值
  // 轮转 yuanlun：这一轮（上次吃满层以来）头一次用的技能攒 1 层（最多 max；同一个再用不攒，两个技能来回换攒不满）；满层后下一个技能（不是普攻、召唤、装填）伤害 × (1 + more)，
  //   持续施放的技能在 hold 秒内都算；然后清零
  // 坍引 chenxing：命中的击退改成往回拉，距离 × k（异常触发往爆心、× procK）；同一个敌人每 gap 秒拉一次，中间的命中照常推开；最近拉到出手者（你 / 召唤物）身前 min 米（按目标的边缘算）
  // 暗域 xizhu（巅峰，熄烛冠）：你身周 r 米、每个召唤物身周 mr 米是暗域。域内的敌人造成的伤害 × (1 − weak)（首领 weakBoss，熄烛者不吃）；
  //   暗域增伤（专属词缀 darkDmg）：你的伤害对所有敌人 × (1 + darkDmg%)；召唤物的伤害对域内的敌人 × (1 + darkDmg% × mk)（召唤流吃不到暴击行，按 mk 倍补上）；
  //   far 米外的怪不会因为距离醒来；已醒的怪在 far 米外 lose 秒看不到你就失去目标、回原地（首领不吃）；还没被发现（没醒）时你的第一击必定暴击；
  //   暖光半径 × (1 − lamp)，和幽晦叠加时雾近端不低于 fogMin
  // 双生 shuangsheng（巅峰）：刻式技能（宝石 ≥ 解锁等级或选着渊式）的每次命中，delay 秒后在同一目标上落一记这一下伤害 × k 的双生一击
  //   （召唤物、光环的命中和黑焰那一份都算；同一目标累加成一记；不暴击、不累积异常、不触发命中效果、不攒层数）
  G.RELIC_MECH = {
    // r 4.5（设计稿 3.0）：从近战距离朝目标翻滚，落地离目标约 4 米，3 米够不着翻过去的那个目标
    panzhong: { r: 4.5, mult: 1.1, poise: 28, kb: 1.2, gap: 0.8, rollCd: 0.3 },
    duanyue: { r: 8, t: 2.5, sweepR: 3, sweep: 0.35 },
    qianmu: { critMulti: -15 },
    huixuan: { back: 0.6, range: 0.8 },
    yibian: { rate: 1.27, k: 0.6 },
    tongshang: { share: 0.3, r: 10, life: 25, heal: 0.08 },
    zhaohun: { delay: 0.15, r: 1.6, mult: 1.5, multBig: 1.0, rollCd: 0.15 },
    yuanfu: { max: 6, share: 0.2 },
    rongzhang: { conv: 0.5, kb: 0.5, icd: 1.5 },
    shuangxiao: { n: 3, r: 8, k: 0.2 },
    silei: { extra: 1, fill: 0.3 },
    yuanlun: { max: 3, more: 0.7, hold: 1.5 },
    chenxing: { k: 0.7, min: 1.5, gap: 0.5, procK: 0.35 },
    xizhu: { r: 8, mr: 2.5, weak: 0.2, weakBoss: 0.1, mk: 1.25, far: 9, lose: 3, lamp: 0.4, fogMin: 14 },
    shuangsheng: { k: 0.6, delay: 0.2, fx: 0.32 }, // fx：脚下双月的亮度（1 = 暖金原色）；0.32 时压在怪群脚边、怪的亮面只高 1–2 个点（灰度同帧对照）
  };
  // 机制说明（物品提示、图鉴用），按上面的数值拼
  G.relicDescs = function () {
    const M = G.RELIC_MECH, R = G.RELICS;
    const a = M.panzhong, c = M.duanyue, d = M.huixuan, h = M.yibian, t = M.tongshang, z = M.zhaohun, u = M.yuanfu;
    R.panzhong.mechDesc = G.TF('翻滚落地时震地：对 {r} 米内的敌人造成 {mult} 武器伤害（物理攻击），削架势并击退。翻滚冷却延长 {cd}。', { r: a.r, mult: pc(a.mult), cd: pc(a.rollCd) });
    R.panzhong.mechAlt = G.TF('半径吃范围加成；伤害吃你的伤害加成，不吃辅助宝石。两次至少间隔 {gap} 秒。', { gap: a.gap });
    R.duanyue.mechDesc = G.TF('精英或首领破绽时，{r} 米内的普通怪一起破绽 {t} 秒。处决时，目标 {sr} 米内破绽中的敌人各受处决伤害的 {sweep}。', { r: c.r, t: c.t, sr: c.sweepR, sweep: pc(c.sweep) });
    R.qianmu.mechDesc = G.TF('暴击不再随机：命中时累积暴击率，满 100% 必定暴击。暴击伤害 {cm}%。', { cm: String(M.qianmu.critMulti).replace('-', '−') });
    R.qianmu.mechAlt = G.T('暴击后扣掉 100%，多出的留着。必定暴击的招式照旧必暴，不动计数。召唤物不受影响。');
    R.yibian.mechDesc = G.TF('火焰、冰霜、闪电灌进同一条「混相」异常值；满时同时触发爆燃、冻结和感电，效果各 {k}。', { k: pc(h.k) });
    R.yibian.mechAlt = G.T('首领改为重度冰缓，阈值每次只提高一次。佩戴时三相之心的共鸣不生效。');
    R.tongshang.mechDesc = G.TF('你受到伤害的 {share} 转给 {r} 米内最近的召唤物。召唤物最大生命提高 {life}%；召唤物倒下时，你回复它最大生命的 {heal}。', { share: pc(t.share), r: t.r, life: t.life, heal: pc(t.heal) });
    R.tongshang.mechAlt = G.T('转过去的伤害按召唤物的减伤结算。');
    R.zhaohun.mechDesc = G.TF('翻滚时召唤物闪到你落点周围，各砸一下（半径 {r} 米，一击的 {mult}，守像 {big}），削减架势。翻滚冷却延长 {cd}。', { r: z.r, mult: pc(z.mult), big: pc(z.multBig), cd: pc(z.rollCd) });
    R.zhaohun.mechAlt = G.TF('召唤物在翻滚 {d} 秒后到达。', { d: z.delay });
    // 渊式：机制说明是「解锁 技能·渊式名：一句话」，那一句按 G.VARIANTS 的参数拼（技能页、图鉴、提示卡都用它）
    const VC = (id) => G.VARIANTS[id].c, SK = G.SKILLS;
    const bo = VC('blade').set.boom, ti = VC('whirl').set.tide, st = VC('meteor').set.star, br = VC('arc').set.bridge, kg = VC('thrall').set.king, fo = VC('blackhole').set.follow;
    VC('blade').line = G.TF('利刃穿透敌人，到尽头或撞墙后飞回你身边，回程伤害 {back}；去程、回程各最多伤到 {cap} 个。', { back: pc(bo.back), cap: bo.cap });
    VC('whirl').line = G.TF('每下 {pulse} 并攒一层潮势；满 {max} 层卷起潮涌，拽来 {r} 米内的敌人，每层 {burst} 一下。', { pulse: pc(ti.pulse), max: ti.max, r: SK.whirl.radius * ti.r, burst: pc(ti.burst) });
    VC('meteor').line = G.TF('放在技能栏上就自动落星，每 {iv} 秒砸向 {r} 米内敌人最密处，伤害 {mult}；不耗魔力，保留 {res}% 最大魔力。', { iv: st.iv, r: st.r, mult: pc(st.mult), res: st.reserve });
    VC('arc').line = G.TF('雷塔的雷经过的每一段都留下 {t} 秒电桥，每 {tick} 秒电一下碰到的敌人（{mult}）。', { t: br.t, tick: br.tick, mult: pc(br.mult) });
    VC('thrall').line = G.TF('只召唤一具骸王，生命 ×{life}、伤害 ×{dmg}，横斩 {arc}°，每刀最多砍到 {n} 个敌人。', { life: kg.life, dmg: kg.dmg, arc: kg.arc, n: kg.cleave + 1 });
    VC('blackhole').line = G.TF('黑洞开在你身上、跟着你走，每跳伤害 {dmg}，最多伤到离你最近的 {cap} 个；每 {iv} 秒把 {r} 米内的敌人往你身边拽。',
      { dmg: pc(fo.dmg), cap: VC('blackhole').set.cap, iv: fo.wave.iv, r: Math.round(SK.blackhole.radius * fo.radius * fo.wave.k) });
    for (const rq of Object.keys(G.VARIANT_RELIC)) {
      const sid = G.VARIANT_RELIC[rq], V = G.VARIANTS[sid].c;
      R[rq].mechDesc = G.TF('解锁 {skill}·{name}（戴上自动换上）：{line}', { skill: G.T(SK[sid].name), name: G.T(V.name), line: V.line });
      R[rq].mechAlt = G.T('在技能页（G）选用，切换免费；摘下后退回原来的刻式。');
    }
    R.huixuan.mechAlt = G.TF('弓和左轮的普攻也会折返，回程伤害 {back}、射程缩短 {range}（机炮、会爆炸的箭、万矢分出的箭除外）。', { back: pc(d.back), range: pc(1 - d.range) }) + R.huixuan.mechAlt;
    R.yuanfu.mechDesc = G.TF('渊缚中的敌人连成一串（最多 {max} 个）：其中一个受你伤害时，其余各分到 {share}。', { max: u.max, share: pc(u.share) });
    R.yuanfu.mechAlt = G.T('分到的伤害不暴击、不触发命中效果、不累积异常值、不带黑焰。渊缚结束即断开。首领不会被渊缚。');
    const rz = M.rongzhang, sx = M.shuangxiao, sl = M.silei, yl = M.yuanlun, cx = M.chenxing;
    R.rongzhang.mechDesc = G.TF('物理伤害也累积火焰异常值（按 {conv}），能打出爆燃。', { conv: pc(rz.conv) });
    R.rongzhang.mechAlt = G.TF('你和召唤物都算。伤害类型不变，物理照样吃物理加成；爆燃的伤害按灌进去的量算，戴着时爆燃炸开的力道减半（熔渣黏住）；同一个敌人爆燃后 {icd} 秒内不再灌。戴着异变时灌进混相条。', { icd: rz.icd });
    R.shuangxiao.mechDesc = G.TF('冻住的敌人死时碎成 {n} 枚冰梭，各打死者生命的 {k}。', { n: sx.n, k: pc(sx.k) });
    R.shuangxiao.mechAlt = G.TF('冰梭射向 {r} 米内最近的 {n} 个敌人（一个一枚），是冰霜伤害，会累积冰霜异常值，能再冻住别的敌人；连锁最多 {gen} 代。不暴击、不触发命中效果。首领不会被冻结。', { r: sx.r, n: sx.n, gen: G.BUILDUP.deathGen });
    R.silei.mechDesc = G.TF('感电的电弧多 {extra} 道，先找没感电的，每道灌 {fill} 闪电异常值。', { extra: sl.extra, fill: pc(sl.fill) });
    R.silei.mechAlt = G.TF('电弧伤害不变（这一击的 {bolt}）。正在感电的敌人不再累积。', { bolt: pc(G.BUILDUP.bolt) });
    R.yuanlun.mechDesc = G.TF('轮着用 {max} 种技能攒满层，下一个技能伤害 +{more}。', { max: yl.max, more: pc(yl.more) });
    R.yuanlun.mechAlt = G.TF('每轮里头一次用的技能攒 1 层，同一个再用不攒（只两个技能来回换攒不满）。普攻、武器技都算一种；召唤、装填只攒层，不吃满层，普攻也不吃；光环不算。持续施放的技能前 {hold} 秒都加。满层留到用掉为止。', { hold: yl.hold });
    R.chenxing.mechDesc = G.TF('命中把敌人往回拉（原击退的 {k}），每 {gap} 秒一次。', { k: pc(cx.k), gap: cx.gap });
    R.chenxing.mechAlt = G.TF('近战和投射物往你这边拉，召唤物往它自己那边拉，爆炸往爆心拉（力道按 {procK}）；最近拉到出手者身前 {min} 米。同一个敌人拉过之后 {gap} 秒内的命中照常推开。首领本来就推不动。', { procK: pc(cx.procK), min: cx.min, gap: cx.gap });
    const x = M.xizhu, s2 = M.shuangsheng;
    R.xizhu.mechDesc = G.TF('身周 {r} 米是暗域：域内敌人伤害降低 {weak}。暗域增伤：你的伤害对所有敌人生效；召唤物打域内敌人时，这份增伤按 {mk} 算。', { r: x.r, weak: pc(x.weak), mk: pc(x.mk) });
    R.xizhu.mechAlt = G.TF('召唤物身周 {mr} 米也算暗域。首领在域内只降低 {wb}，熄烛者不受影响。{far} 米外的怪不会因距离醒来；已醒的怪在 {far} 米外连续 {lose} 秒看不到你就失去目标（首领不会）。对没发现你的敌人第一击必定暴击。身边的亮光半径缩小 {lamp}。',
      { mr: x.mr, wb: pc(x.weakBoss), far: x.far, lose: x.lose, lamp: pc(x.lamp) });
    R.shuangsheng.mechDesc = G.TF('刻式技能每次命中，{d} 秒后余响一次，造成该次伤害的 {k}。', { d: s2.delay, k: pc(s2.k) });
    R.shuangsheng.mechAlt = G.TF('角色 {lvl} 级起算刻式技能（原版也算）。召唤物、光环的命中和黑焰都算，和辅助宝石「回响」叠加。余响不暴击、不累积异常值、不触发命中效果、不攒层数；同一目标同时只挂一次，期间的命中累加进去。', { lvl: G.VARIANT_CHAR_LVL });
  };
  G.relicDescs();
  // 分解渊契：同烬铸（G.SPARK.salvHi）

  G.RARE_A = ['灰烬', '霜骨', '雷鸣', '渊影', '残月', '裂魂', '荆棘', '苍白', '余烬', '暮光', '锈蚀', '血誓'];
  G.RARE_B = ['之握', '之誓', '之眼', '壁垒', '钩爪', '獠牙', '回响', '枷锁', '之冠', '断刃', '印记', '之怒'];
  // 改名前的尾词：存档里已有的稀有物品名照旧认作稀有名（不重新起名），新掉的只从上面那组里取
  G.RARE_B_OLD = ['挽歌', '低语'];

  // ---------- 通货 ----------
  G.CURRENCY = {
    dust: { name: '微光尘', color: '#9fb4ff', w: 34, desc: '把普通物品升为魔法物品，带 1 条词缀' },
    augment: { name: '增幅尘', color: '#7fe0c0', w: 22, desc: '给只有 1 条词缀的魔法物品追加 1 条词缀' },
    alch: { name: '点金石', color: '#ffd75e', w: 10, desc: '把普通物品升为稀有物品，带 4 条词缀' },
    regal: { name: '冠冕石', color: '#ffb46a', w: 12, desc: '把魔法物品升为稀有物品，并追加 1 条词缀' },
    exalt: { name: '升华石', color: '#f2e6b0', w: 13, desc: '给稀有物品追加 1 条词缀（最多 6 条）' },
    chaos: { name: '乱流石', color: '#d98cff', w: 13, desc: '移除稀有物品的 1 条随机词缀，再追加 1 条新词缀' },
    chisel: { name: '琢刻石', color: '#a6e36a', w: 7, desc: '魔法或稀有物品：挑一条词缀重洗成同类的另一条，其余不变' },
    divine: { name: '重铸石', color: '#ff8fa8', w: 6, desc: '重新随机物品所有词缀的数值' },
  };
  // 8 种通货的 id（forge-live 起只是旧存档里 save.cur 的键：读档换算成火星，之后谁也不读不写；名字、颜色、图标等 forge-clean 再删）
  G.CUR_IDS = Object.keys(G.CURRENCY);

  // ---------- 火星和铁匠（forge-core / forge-live） ----------
  // 价钱 = base ×（1 + 物品等级 / 10），四舍五入到 step 的倍数；variant 是换一次刻式的底价，按角色等级算
  G.SMITH = { ops: { rare: 40, add: 50, swap: 20, val: 10 }, variant: 20, lvl: 10, step: 5, rareN: 4 }; // rareN：升为稀有补到几条
  G.SMITH_OPS = Object.keys(G.SMITH.ops);
  // 火星的进账（forge-live，设计稿 notes/forge-design §3）：都是 base ×（1 + 等级 / 10），四舍五入到整数，再乘渊印的 Q 和祈坛「丰饶」。
  // 掉落按怪的等级，分解 / 卖按物品等级，拾烬客按它所在地点的等级，主线 / 游魂 / 重复的宝石按当时所在地图的等级。
  //   mob：普通怪 mobP 的几率给 mob（区域刷的普通怪几率再 × G.BALANCE.zoneK）；elite / chest / mini / boss：精英、宝箱、小首领、区域首领，bossFirst 首领第一次倒下另给；
  //   pin：熄烛者；encOrb：异兆里每掷一次精英掉落给的（异兆自己的奖励写在 G.ENCOUNTERS 的 rew.spark）；gemDup：重复的技能宝石 / 辅助宝石、用不上的无铭宝石；
  //   salv：分解普通 / 魔法 / 稀有，salvHi：烬铸 / 渊契；sellPlus：卖给拾烬客的魔法以上装备比分解多给的
  //   conv：旧存档换算（每颗通货值多少 base，再 ×（1 + 角色等级 / 10）），只在存档里还没有 spark 时换一次
  G.SPARK = {
    mob: 2, mobP: 0.15, elite: 8, chest: 8, mini: 16, boss: 40, bossFirst: 70, pin: 100, encOrb: 7, gemDup: 7,
    salv: [1, 2, 5], salvHi: 120, sellPlus: 1,
    conv: { exalt: 35, chisel: 15, chaos: 7, divine: 5, regal: 3, alch: 3, dust: 0.5, augment: 0.5 },
  };

  // ---------- 无铭技能宝石：没有刻下技能的空白宝石；在技能页挑一个还没学会的技能学会它（宝石没有等级，gem-nolvl） ----------
  // color 是名牌 / 界面里的珍珠色（和青色的技能宝石、白色的辅助宝石区分开）；crystal 是地上那枚晶体本身的素银色
  G.BLANK_GEM = {
    name: '无铭技能宝石', short: '无铭宝石', color: '#e2ccff', crystal: '#dfe6f0',
    desc: '在技能页（G）用它学会任一还没学会的技能',
  };

  // ---------- 天赋盘 ----------
  (function buildTree() {
    const U = 60;
    const T = (G.TREE = { start: { id: 'start', x: 0, y: 0, name: '起点', kind: 'start', arm: 'n', stats: {}, links: [] } });
    const arms = [
      {
        key: 's', color: '#e2705a', ang: 150,
        m: [['体魄', { life: 15 }], ['膂力', { incPhys: 8 }], ['体魄', { life: 15 }], ['铁骨', { incArmour: 15 }], ['膂力', { incPhys: 10 }], ['坚韧', { incLife: 5 }]],
        l: [['膂力', { incPhys: 8 }], ['横扫', { area: 8 }], ['屠戮者', { incPhys: 25, area: 12 }]],
        r: [['体魄', { life: 15 }], ['愈合', { lifeRegen: 2 }], ['不屈', { incLife: 10, lifeRegen: 4, armour: 60 }]],
        k: ['铁壁', { lessTaken: 25, moreDmg: -12 }],
      },
      {
        key: 'd', color: '#7ed67a', ang: 30,
        m: [['敏捷', { speed: 3 }], ['锐眼', { crit: 10 }], ['轻步', { moveSpeed: 3 }], ['敏捷', { speed: 4 }], ['锐眼', { crit: 12 }], ['猎手', { incAll: 6 }]],
        l: [['锐眼', { crit: 10 }], ['要害', { critMulti: 12 }], ['鹰眼', { crit: 30, critMulti: 25 }]],
        r: [['轻步', { moveSpeed: 3 }], ['敏捷', { speed: 4 }], ['疾风', { moveSpeed: 8, speed: 8, dodgeCd: 25 }]],
        k: ['孤注一掷', { moreDmg: 35, moreLife: -25 }],
      },
      {
        key: 'i', color: '#6fb2ff', ang: 210,
        m: [['心智', { mana: 15 }], ['元素亲和', { incElem: 8 }], ['冥想', { manaRegen: 15 }], ['元素亲和', { incElem: 10 }], ['延展', { area: 8 }], ['博识', { incMana: 8 }]],
        l: [['元素亲和', { incElem: 8 }], ['侵蚀', { ailment: 8 }], ['元素使', { incElem: 25, ailment: 15 }]],
        r: [['心智', { mana: 15 }], ['精算', { costReduce: 5 }], ['魔力充盈', { mana: 40, manaRegen: 30, costReduce: 10 }]],
        k: ['以血为引', { bloodMagic: 1, moreDmg: 20 }],
      },
    ];
    function add(arm, id, r, off, parent, name, stats, kind) {
      const a = ((arm.ang + off) * Math.PI) / 180;
      T[id] = { id, x: Math.cos(a) * r * U, y: Math.sin(a) * r * U, name, stats, kind: kind || 'small', arm: arm.key, color: arm.color, links: [parent] };
      T[parent].links.push(id);
    }
    for (const arm of arms) {
      const k = arm.key;
      let prev = 'start';
      arm.m.forEach((n, i) => {
        add(arm, k + 'm' + i, 1.35 + i, 0, prev, n[0], n[1]);
        prev = k + 'm' + i;
      });
      add(arm, k + 'k', 7.7, 0, prev, arm.k[0], arm.k[1], 'keystone');
      add(arm, k + 'l0', 3.1, -21, k + 'm1', arm.l[0][0], arm.l[0][1]);
      add(arm, k + 'l1', 4.1, -25, k + 'l0', arm.l[1][0], arm.l[1][1]);
      add(arm, k + 'l2', 5.2, -26, k + 'l1', arm.l[2][0], arm.l[2][1], 'notable');
      add(arm, k + 'r0', 4.1, 19, k + 'm2', arm.r[0][0], arm.r[0][1]);
      add(arm, k + 'r1', 5.1, 22, k + 'r0', arm.r[1][0], arm.r[1][1]);
      add(arm, k + 'r2', 6.2, 22, k + 'r1', arm.r[2][0], arm.r[2][1], 'notable');
    }
    // 统御（召唤物）支路：朝右上，和另外三支成「X」形四等分，基石同样落在外圈上。
    // 主干 5 个节点 + 两条各 2 个节点的旁支，末端是基石「万骸之主」
    const mArm = { key: 'm', color: '#4fe3c8', ang: 330 };
    const mm = [['统御', { minionDmg: 10 }], ['骸骨坚韧', { minionLife: 15 }], ['统御', { minionDmg: 10 }], ['灵契', { minionDmg: 10, minionLife: 10 }], ['统御', { minionDmg: 8 }]];
    let prev = 'start';
    mm.forEach((n, i) => {
      add(mArm, 'mm' + i, 1.35 + i * 1.2, 0, prev, n[0], n[1]);
      prev = 'mm' + i;
    });
    add(mArm, 'mk', 7.7, 0, prev, '万骸之主', { minionCap: 1, minionMore: 25, ownLess: 30 }, 'keystone');
    add(mArm, 'ml0', 3.3, -21, 'mm1', '迅令', { speed: 4, mana: 10 });
    add(mArm, 'ml1', 4.4, -25, 'ml0', '亡者狂潮', { minionSpeed: 10, minionDmg: 8 }, 'notable');
    add(mArm, 'mr0', 4.5, 19, 'mm2', '心智', { mana: 20 });
    add(mArm, 'mr1', 5.6, 22, 'mr0', '骸军', { minionCap: 1, minionLife: 15 }, 'notable');

    // ---------- 外圈（成长改版加的 68 个节点）----------
    // 上面 49 个节点的 id、位置和连线一个都没动：老存档点过的天赋原样有效。新节点只往外长：
    //   每条支路的两条旁支各再延伸 2–4 个节点（末端是核心天赋），再由两条外延小路汇到半径 10.6 处的第二个基石；
    //   相邻支路之间：上下两个大空隙各有一团「交汇」天赋（两头都能进），左右两个窄空隙各有一座桥。
    // 统御的两条外延就是「召唤物继承装备」的两条线：左边继承武器伤害，右边继承护甲 / 抗性 / 生命。
    // 满级 60 级约有 67 点，整个盘 117 个节点，点不满，要取舍。
    const ARMS = { s: arms[0], d: arms[1], i: arms[2], m: mArm };
    const OUTER = { key: 'o', color: '#e0be6e' };
    // 极坐标（半径 r × U，绝对角度 ang 度）放一个节点，links 是要连上的已有节点
    function at(arm, id, r, ang, name, stats, kind, links) {
      const a = (ang * Math.PI) / 180;
      T[id] = { id, x: Math.cos(a) * r * U, y: Math.sin(a) * r * U, name, stats, kind: kind || 'small', arm: arm.key, color: arm.color, links: [] };
      for (const l of links) link(id, l);
    }
    function link(a, b) {
      if (T[a].links.indexOf(b) < 0) T[a].links.push(b);
      if (T[b].links.indexOf(a) < 0) T[b].links.push(a);
    }
    // 三条经典支路的外延：off 是相对支路角度的偏移（l 旁支朝负方向、r 旁支朝正方向，和原来的旁支一致）
    const EXT = {
      s: {
        l: [['膂力', { incPhys: 8 }], ['体魄', { life: 20 }], ['碎骨', { incPhys: 20, poiseDmg: 25, area: 6 }]],
        r: [['铁骨', { incArmour: 15 }], ['铁甲', { armour: 120, incArmour: 30 }]],
        o: [['体魄', { life: 25 }], ['坚韧', { incLife: 6 }], ['铁骨', { incArmour: 15 }], ['愈合', { lifeRegen: 4 }]],
        k: ['不动如山', { lessTaken: 15, incArmour: 40, moveSpeed: -15, dodgeCd: -50 }],
      },
      d: {
        l: [['锐眼', { crit: 12 }], ['要害', { critMulti: 10 }], ['致命节奏', { crit: 25, critMulti: 20 }]],
        r: [['敏捷', { speed: 4 }], ['疾行', { moveSpeed: 6, speed: 6, dodgeCd: 15 }]],
        o: [['敏捷', { speed: 3 }], ['猎手', { incAll: 6 }], ['轻步', { moveSpeed: 3 }], ['锐眼', { crit: 12 }]],
        k: ['刃舞', { speed: 20, crit: 40, moreTaken: 15 }],
      },
      i: {
        l: [['元素亲和', { incElem: 8 }], ['侵蚀', { ailment: 8 }], ['元素共鸣', { incElem: 16, ailment: 10, area: 6 }]],
        r: [['心智', { mana: 20 }], ['深思', { incMana: 12, manaRegen: 25, costReduce: 5 }]],
        o: [['元素亲和', { incElem: 8 }], ['博识', { incMana: 6 }], ['冥想', { manaRegen: 15 }], ['延展', { area: 6 }]],
        k: ['元素过载', { moreElem: 30, resLoss: 20 }],
      },
    };
    for (const k of ['s', 'd', 'i']) {
      const arm = ARMS[k], e = EXT[k], A = arm.ang;
      const N = (j, n) => (j === n - 1 ? 'notable' : 'small');
      at(arm, k + 'l3', 6.3, A - 24, e.l[0][0], e.l[0][1], N(0, 3), [k + 'l2']);
      at(arm, k + 'l4', 7.4, A - 22, e.l[1][0], e.l[1][1], N(1, 3), [k + 'l3']);
      at(arm, k + 'l5', 8.5, A - 21, e.l[2][0], e.l[2][1], N(2, 3), [k + 'l4']);
      at(arm, k + 'r3', 7.3, A + 25, e.r[0][0], e.r[0][1], N(0, 2), [k + 'r2']);
      at(arm, k + 'r4', 8.4, A + 27, e.r[1][0], e.r[1][1], N(1, 2), [k + 'r3']);
      at(arm, k + 'o0', 9.4, A - 16, e.o[0][0], e.o[0][1], 'small', [k + 'l5']);
      at(arm, k + 'o1', 10.1, A - 8, e.o[1][0], e.o[1][1], 'small', [k + 'o0']);
      at(arm, k + 'o2', 9.4, A + 18, e.o[2][0], e.o[2][1], 'small', [k + 'r4']);
      at(arm, k + 'o3', 10.1, A + 9, e.o[3][0], e.o[3][1], 'small', [k + 'o2']);
      at(arm, k + 'k2', 10.6, A, e.k[0], e.k[1], 'keystone', [k + 'o1', k + 'o3']);
    }
    // 统御外延：左线继承武器伤害，右线继承护甲 / 抗性 / 生命，两线各自通向基石「器魂共鸣」。
    // 这两条线上只放继承属性、不放普通的召唤物伤害 / 生命：继承的武器伤害按物品等级折算，层级 0 的召唤师点进来几乎白点，
    // 不会因为天赋盘变大而在层级 0 变强（改版前统御只有 13 个节点，多出来的点只能去点通用节点）
    const M = mArm;
    at(M, 'ml2', 5.5, 303, '承锋', { mWeapon: 4 }, 'small', ['ml1']);
    at(M, 'ml3', 6.5, 303, '承锋', { mWeapon: 5 }, 'small', ['ml2']);
    at(M, 'ml4', 7.5, 304, '器灵', { mWeapon: 12 }, 'notable', ['ml3']);
    at(M, 'ml5', 8.5, 305, '承锋', { mWeapon: 5 }, 'small', ['ml4']);
    at(M, 'ml6', 9.5, 306, '兵魂', { mWeapon: 20 }, 'notable', ['ml5']);
    at(M, 'mr2', 6.6, 355, '骸甲', { mDef: 6 }, 'small', ['mr1']);
    at(M, 'mr3', 7.5, 355, '骸甲', { mDef: 8 }, 'small', ['mr2']);
    at(M, 'mr4', 8.4, 355, '承甲', { mDef: 20 }, 'notable', ['mr3']);
    at(M, 'mr5', 9.3, 354, '骸甲', { mDef: 8 }, 'small', ['mr4']);
    at(M, 'mr6', 10.2, 353, '同命', { mLife: 30 }, 'notable', ['mr5']);
    at(M, 'mo0', 10.3, 312, '承锋', { mWeapon: 5 }, 'small', ['ml6']);
    at(M, 'mo1', 10.9, 317, '承锋', { mWeapon: 5 }, 'small', ['mo0']);
    at(M, 'mo3', 11.4, 323, '器契', { mWeapon: 4, mDef: 4 }, 'small', ['mo1']);
    at(M, 'mo2', 10.9, 344, '骸甲', { mDef: 6 }, 'small', ['mr6']);
    at(M, 'mo4', 11.4, 337, '器契', { mWeapon: 4, mDef: 4 }, 'small', ['mo2']);
    // 基石的代价对召唤师也是真的：你自己的伤害大减，最大生命也跟着降
    at(M, 'mk2', 11.6, 330, '器魂共鸣', { mWeapon: 50, mDef: 30, mLife: 25, ownLess: 40, moreLife: -15 }, 'keystone', ['mo3', 'mo4']);
    // 交汇：下方（铸躯 × 迅影，近战）与上方（秘识 × 统御，法术与召唤）各一团，两头的旁支都能进；
    // 左（铸躯 × 秘识）右（迅影 × 统御）两座桥
    const O = OUTER;
    at(O, 'bi0', 6.0, 72, '坚毅', { life: 15, speed: 2 }, 'small', ['dr2']);
    at(O, 'bi1', 6.0, 108, '坚毅', { life: 15, incPhys: 5 }, 'small', ['sl2']);
    at(O, 'bx0', 8.0, 68, '锋芒', { incPhys: 6, crit: 8 }, 'small', ['dr4']);
    at(O, 'bx1', 8.0, 112, '韧皮', { life: 20, incArmour: 8 }, 'small', ['sl5']);
    at(O, 'bx2', 7.4, 79, '膂力', { incPhys: 8 }, 'small', ['bi0', 'bx0']);
    at(O, 'bx3', 7.4, 101, '体魄', { life: 20 }, 'small', ['bi1', 'bx1']);
    at(O, 'bn1', 7.0, 90, '百战', { incPhys: 15, life: 30, speed: 4 }, 'notable', ['bx2', 'bx3']);
    at(O, 'bx4', 8.4, 90, '膂力', { incPhys: 8 }, 'small', ['bn1']);
    at(O, 'bn2', 9.6, 90, '浴血', { incPhys: 12, lifeOnKill: 8, lifeRegen: 5 }, 'notable', ['bx4']);
    at(O, 'ti0', 6.0, 252, '灵引', { mana: 15, incElem: 5 }, 'small', ['ir2']);
    at(O, 'ti1', 6.0, 288, '灵引', { minionDmg: 8 }, 'small', ['ml3']);
    at(O, 'tx0', 8.0, 248, '元素亲和', { incElem: 8 }, 'small', ['ir4']);
    at(O, 'tx1', 8.0, 292, '骸骨坚韧', { minionLife: 12 }, 'small', ['ml5']);
    at(O, 'tx2', 7.4, 259, '灵契', { incElem: 6, minionDmg: 6 }, 'small', ['ti0', 'tx0']);
    at(O, 'tx3', 7.4, 281, '灵契', { minionDmg: 6, mana: 10 }, 'small', ['ti1', 'tx1']);
    at(O, 'tn1', 7.0, 270, '灵契共振', { incElem: 10, minionDmg: 10, mana: 20 }, 'notable', ['tx2', 'tx3']);
    at(O, 'tx4', 8.4, 270, '亡者狂潮', { minionSpeed: 5 }, 'small', ['tn1']);
    at(O, 'tn2', 9.6, 270, '魂火', { incElem: 15, minionDmg: 15, ailment: 10 }, 'notable', ['tx4']);
    at(O, 'lx0', 9.4, 183, '血与智', { life: 15, mana: 15 }, 'small', ['sr4', 'il5']);
    at(O, 'ln', 10.4, 183, '血智', { life: 30, mana: 30, incLife: 5, incMana: 5 }, 'notable', ['lx0']);
    at(O, 'rx0', 9.2, 2, '疾令', { speed: 3, minionSpeed: 5 }, 'small', ['dl5', 'mr5']);
    at(O, 'rn', 10.2, 4, '狩群', { speed: 6, minionSpeed: 10, moveSpeed: 4 }, 'notable', ['rx0']);
    // ---------- 焚骨祭司（法师召唤物改版加的 3 个节点）----------
    // 从统御主干的 mm4 往右上分出一小支，落在「万骸之主」和右边继承线之间的空地上：两个小节点 + 一个核心。
    // 范围效果吃到守像的砸地和祭司的火弹 / 坠焰，焰蓄只有祭司用得上。125 → 128 个节点
    at(M, 'mp0', 7.0, 341, '焚契', { minionDmg: 6, minionArea: 6 }, 'small', ['mm4']);
    at(M, 'mp1', 8.2, 343, '焚契', { minionDmg: 6, minionArea: 9 }, 'small', ['mp0']);
    at(M, 'mpn', 9.3, 338, '焚骨圣咏', { minionDmg: 6, minionArea: 15, minionCharge: 30 }, 'notable', ['mp1']);
    // ---------- 远程武器（远程改版加的 8 个节点）----------
    // 下方两条旁支和交汇团之间原来是空的：铸躯一侧（sl1 往下）是枪械的热度，迅影一侧（dr0 往下）是弓的专注，各 3 个小节点 + 1 个核心，
    // 末端的两个核心隔着正下方相望。117 → 125 个节点
    const D = ARMS.d, S2 = ARMS.s;
    at(S2, 'gn0', 4.0, 112, '炽膛', { heatGain: 15 }, 'small', ['sl1']);
    at(S2, 'gn1', 4.7, 104, '赤热', { heatDmg: 15 }, 'small', ['gn0']);
    at(S2, 'gn2', 4.2, 94, '淬膛', { rDmg: 20 }, 'small', ['gn1']);
    at(S2, 'gnn', 3.1, 100, '炉心', { heatGain: 15, heatDmg: 10, rDmg: 25 }, 'notable', ['gn2']);
    at(D, 'bw0', 3.8, 60, '凝神', { focusGain: 15 }, 'small', ['dr0']);
    at(D, 'bw1', 4.6, 67, '远射', { rangeDmg: 20 }, 'small', ['bw0']);
    at(D, 'bw2', 4.2, 78, '屏息', { buffDur: 15 }, 'small', ['bw1']);
    at(D, 'bwn', 3.1, 80, '百步穿杨', { focusGain: 15, buffDur: 20, rangeDmg: 15 }, 'notable', ['bw2']);
    // ---------- 噬渊（混沌流加的 9 个节点）----------
    // 正上方（270°）内圈原来空着的楔形：半径 1.3–5.2（两个旁支往外张开一点，核心 / 基石的名字在全览时互不压住，也不压住奥能涌流 / 灵契共振），夹在秘识的右旁支（≤ 232°）、统御的左旁支（≥ 303°）和上方交汇团（半径 6 起）之间。
    // 只从起点连出去，不连交汇团（不给上方交汇团开捷径）。旧节点一个不动。128 → 137 个节点（不含起点）
    const C = { key: 'c', color: '#ff6ad2' };
    at(C, 'cm0', 1.3, 270, '蚀心', { incChaos: 8 }, 'small', ['start']);
    at(C, 'cm1', 2.25, 270, '缚引', { bindAil: 10 }, 'small', ['cm0']);
    at(C, 'cm2', 3.2, 270, '蚀心', { incChaos: 10 }, 'small', ['cm1']);
    at(C, 'cm3', 4.25, 270, '渊潮', { incChaos: 15, incElem: 8, area: 6 }, 'notable', ['cm2']);
    // 基石：混沌伤害总额外提高，代价是最大生命（纯混沌流也躲不开的代价）
    at(C, 'ck', 5.2, 270, '以命换伤', { moreChaos: 25, moreLife: -15 }, 'keystone', ['cm3']);
    at(C, 'cl0', 3.0, 252, '噬光', { incChaos: 8, mana: 10 }, 'small', ['cm1']);
    at(C, 'cl1', 3.85, 243, '幽焰', { flameEff: 25, incChaos: 10 }, 'notable', ['cl0']);
    at(C, 'cr0', 2.95, 287, '沉坠', { bindAil: 10, holeDur: 10 }, 'small', ['cm1']);
    at(C, 'cr1', 3.85, 294, '视界', { holeDur: 20, pullK: 30, bindAil: 15 }, 'notable', ['cr0']);
  })();

  // ---------- 区域地形的数值（world.js「区域地形」一节）----------
  // slow：浅水 / 冰泥的移速系数，slowRoll：翻滚距离系数；burn：灼烧每跳伤害 = burn × G.dmgScale(区域等级)，burnTick 秒一跳；
  // thinT：薄冰站多久裂开，thinBack：离开后多久复原；wakeLos：小怪苏醒要看得见玩家；bossLeash：区域首领拴在场地里
  G.TERRAIN = { slow: 0.65, slowRoll: 0.85, burn: 3, burnTick: 0.5, thinT: 1.0, thinBack: 4, wakeLos: true, bossLeash: true };

  // ---------- 区域 ----------
  G.ZONES = [
    {
      id: 'ash', name: '灰烬荒原', level: 1, elem: 'fire', boss: 'golem',
      fog: 0x1c130f, voidc: 0x130d0b, path: 0x7a6252, rock: 0x4b3a33, accent: 0xff6a2a, sky: 0xffc9a0,
      // map-big：灰烬荒原的怪按地貌配（火与灰）：游魂、爆裂虫、熔渣巨躯（巨躯）、余烬投手（monsters-ai 的新模型，进区时按需载 mob-emberthrower 包）。mobName：这一区里的叫法
      mobs: ['husk', 'husk', 'bomber', 'brute', 'emberthrower'], mobName: { brute: '熔渣巨躯' }, desc: '烧光了的荒地。',
    },
    {
      id: 'frost', name: '霜骨沼泽', level: 5, elem: 'cold', boss: 'weaver',
      fog: 0x0e161c, voidc: 0x0a1014, path: 0x56707a, rock: 0x33454f, accent: 0x7fd4ff, sky: 0xbfe6ff,
      // p2-frost：霜骨沼泽的怪按地貌配（骨 / 冰 / 泥）：溺骨者（近战）、冰壳蟾（重型）、沼蛛（喷吐者，这一区叫沼蛛）。爆裂虫只留在灰烬荒原
      mobs: ['drownbone', 'drownbone', 'drownbone', 'drownbone', 'spitter', 'spitter', 'icetoad', 'icetoad', 'frostleech'], mobName: { spitter: '沼蛛' }, desc: '冰下全是骨头。',
    },
    {
      id: 'storm', name: '雷鸣遗迹', level: 9, elem: 'light', boss: 'warden',
      fog: 0x14131f, voidc: 0x0c0b14, path: 0x6a6480, rock: 0x3d3a52, accent: 0xffe45e, sky: 0xe0d8ff,
      // p2-storm：雷鸣遗迹的怪按地貌配（机关 / 带电的兽）：雷鬣、铜壳哨兵（monsters-ai 的新模型，进区时按需载 mob-<种> 包）、雷枢石卫（巨躯换名）。爆裂虫只留在灰烬荒原
      mobs: ['stormhyena', 'stormhyena', 'stormhyena', 'bronzesentry', 'bronzesentry', 'bronzesentry', 'stoneguard', 'bronzeram'], desc: '老机关还在转，雷没停过。',
    },
    {
      // zones-integrate：配色改成 zones-abyss 定的炭灰紫底子（原 fog 0x1a0c10、voidc 0x0f0709、path 0x6e4a4a、rock 0x3f2a2c、accent 0xff3a4a，太红太饱和），红橙只做点缀
      id: 'abyss', name: '烬渊深处', level: 13, elem: 'fire', boss: 'lord',
      fog: 0x18121e, voidc: 0x0c0810, path: 0x57525c, rock: 0x48424f, accent: 0xff6a2a, sky: 0xffb0a0,
      // p2-abyss：烬渊的怪按地貌配（深火与影）：渊铠卫、熔岩蠕虫（monsters-ai 的新模型，进区时按需载包）、影焰鬼（隙影换叫法、换配色：mobPal，见 world.js 的 MOB_PALS）
      mobs: ['abyssguard', 'abyssguard', 'lavaworm', 'lavaworm', 'shadeflame', 'shadeflame', 'shadeflame', 'cinderlizard'], desc: '灰烬从这里来。',
    },
    {
      // 第五区：烬渊之下，天穹裂开、星骸坠落的谷地。地面是墨绿的熔融琉璃，裂纹里流着星辉
      id: 'rift', name: '坠星裂谷', level: 17, elem: 'light', boss: 'behemoth',
      fog: 0x0a1613, voidc: 0x050c0a, path: 0x44685a, rock: 0x263a35, accent: 0x6effc8, sky: 0xc4ffe6,
      // p2-rift：裂谷的怪按地貌配（星辉 / 水晶）：隙影、陨角兽，加上晶背巨躯（巨躯换叫法、换成水晶背的琉璃配色：mobPal，见 world.js 的 MOB_PALS）。游魂、喷吐者不留在这一区
      mobs: ['glassmantis', 'phaser', 'phaser', 'charger', 'charger', 'glasscrab', 'glasscrab'], desc: '天裂了，星星往下掉。',
    },
  ];
  // ---------- 开放式地图（js/openmap.js）的每区配置 ----------
  // 盖在 openmap.js 的 OPEN 默认值上。fw / fh：场地宽 / 纵深（m，区间里掷）；bars：从南到北横贯场地的屏障，at = 纵深的几成，
  // kind 'lava'（熔岩河，cross 座石桥；side 'start'：桥都在起点那一半）/ 'cliff'（崖壁，只有一个关口，在起点对侧；关口后面立中途路标石）；
  // 首领默认在起点对侧（bossSide 'same'：同侧）；startX / bossX / gateX：起点、首领、关口离中线几成场地宽；
  // ridges：岩脊条数；camps：营地数；eliteMax：普通怪群里的精英上限；enc：开放图掷几个异兆 [层级 0, 层级 ≥ 1]；
  // minis：小首领，n 每次进区几只（区间），roster 名册（见 G.MINI_BOSS）；packArea：每多少 m² 一群；xpK：这一区的怪（含小首领，不含首领 / 异兆）经验系数
  G.OPEN_ZONES = {
    // 灰烬荒原：三片地图（熔岩原 → 焦木村 → 炉口关）。前两片是普通的开放图，出口前有一只守关的小首领（第一次打通前要打倒它出口才开），
    // 另外可能有一只在支路上（可选）；炉口关是首领地图：一道崖壁的关口后面就是熔渣巨像的场地。lv：这一片的怪比区域等级高几级（首领照旧 = 区域等级 + 3）
    ash: {
      xpK: 0.35, braid: 2, deadMax: 1,
      areas: [
        {
          key: 'lava', name: '熔岩原', lv: 0,
          cfg: { fw: [116, 124], fh: [140, 150], exit: true, minis: { n: [1, 2], gate: true, roster: ['ash_smith', 'ash_sac', 'ash_oath'] } },
        },
        {
          key: 'ruin', name: '焦木村', lv: 1,
          cfg: {
            fw: [120, 128], fh: [148, 158], mesa: 0.2, ridges: 2, camps: 3, exit: true,
            bars: [{ kind: 'lava', hw: [2.2, 2.8], cross: [2, 3], ditch: true }],
            clutter: [0.12, 0.26, 0.48, 1], chimney: 0.45, houses: [7, 10], // 小障碍：岩块 / 枯树 / 焦木 / 残墙的累积几率（这一片残墙多）；残墙旁边立烟囱的几率；废屋几座
            minis: { n: [1, 2], gate: true, roster: ['ash_sac', 'ash_oath', 'ash_smith'] },
          },
        },
        {
          key: 'pass', name: '炉口关', lv: 2, boss: true,
          cfg: {
            fw: [100, 108], fh: [92, 102], sp: 19, mesa: 0.14, braid: 2, ridges: 0, camps: 1, minRoute: 3, minLive: 8, checkpoint: false,
            startX: [0.15, 0.3], gateX: 0.12, passW: 8, bars: [{ at: 0.55, kind: 'cliff', hw: [2.8, 3.4], cross: [1, 1] }],
            check: { areaMin: 3500, areaMax: 12000 }, enc: [1, 2],
          },
        },
      ],
    },
    // 别的区域分片（P2）各写在自己那一行（换成 id: { … }），别的行不动；写了 areas 的区域 openmap.js 进游戏时就装开放式生成器
    // 霜骨沼泽（p2-frost）：三片地图（冰泥滩 → 骨脊湖 → 冰湖）。区域外面和岩台格都是深水（outside / jagMat：挡路不挡子弹），
    // 屏障是深水沟（water：栈道 / 冰桥过水）；冰湖的屏障是一整片湖（lake：只有一座冰桥）。浅水岸、薄冰在 world.js 的 frost.openSpec 里摆。
    // deck：过水的桥画成什么（walk 木栈道 / ice 冰桥，world.js 的 openDress 读）
    frost: {
      xpK: 0.28, braid: 2, deadMax: 1, outside: 'WATER', jagMat: 'WATER', ridges: 0, bridgeW: 4.6,
      areas: [
        {
          key: 'mud', name: '冰泥滩', lv: 0,
          cfg: {
            fw: [116, 124], fh: [140, 150], mesa: 0.16, exit: true, deck: 'walk', clutter: [0.3, 0.56, 0.86, 1],
            bars: [{ kind: 'water', hw: [2.4, 3.0], cross: [2, 3] }],
            shore: { slow: [7, 10], thin: [1, 2] }, // 浅水岸几段、薄冰几块（world.js frost.openSpec）
            minis: { n: [1, 2], gate: true, roster: ['frost_mother', 'frost_ferry', 'frost_toad'] },
          },
        },
        {
          key: 'bone', name: '骨脊湖', lv: 1,
          cfg: {
            fw: [120, 128], fh: [148, 158], mesa: 0.2, camps: 3, exit: true, deck: 'ice', clutter: [0.24, 0.44, 0.8, 1],
            bars: [{ kind: 'water', hw: [3.2, 4.0], cross: [2, 3] }],
            shore: { slow: [4, 7], thin: [1, 2] },
            minis: { n: [1, 2], gate: true, roster: ['frost_ferry', 'frost_toad', 'frost_mother'] },
          },
        },
        {
          key: 'lake', name: '冰湖', lv: 2, boss: true,
          cfg: {
            fw: [96, 104], fh: [86, 94], sp: 19, mesa: 0.14, braid: 2, camps: 1, minRoute: 3, minLive: 8, checkpoint: false, deck: 'ice',
            startX: [0.15, 0.3], gateX: 0.12, passW: 5.6, bars: [{ at: 0.55, kind: 'lake', hw: [3.6, 4.4], cross: [1, 1] }],
            shore: { slow: [3, 5], thin: [1, 1] },
            check: { areaMin: 3500, areaMax: 12000 }, enc: [1, 2],
          },
        },
      ],
    },
    // 雷鸣遗迹（p2-storm）：三片地图（外廷 → 机关廊 → 监察厅）。格子是转过一个角度的直角格子（cells 'grid'），区域外面和岩台格整片是墙（outside WALL），
    // 屏障是直角的墙：外廷、机关廊各一道开 2–3 个门洞的墙（wall），监察厅一道只有一个关口的墙（wallgate）。雷枢（定时放雷线的一对柱子）、立灯、首领厅的四根粗柱
    // 由 world.js 的 ZONE_TERRAIN.storm.openSpec 摆（nodes：每片几对雷枢）
    storm: {
      xpK: 0.33, braid: 2, deadMax: 1, cells: 'grid', cpoly: false, packArea: 520, outside: 'WALL', jagMat: 'WALL', sp: 21, minEdge: 6, mesa: 0.2,
      grid: { rot: [0.12, 0.42] }, crossLen: 6, crossGap: 0.12, clutter: [0, 0.3, 0.62, 1], // 小障碍：没有岩块；断柱（tree）/ 残柱（trunk）/ 残墙
      areas: [
        {
          key: 'court', name: '外廷', lv: 0,
          cfg: { fw: [110, 118], fh: [134, 144], exit: true, camps: 2, nodes: [1, 2], bars: [{ kind: 'wall', hw: [2.1, 2.5], cross: [2, 3] }], minis: { n: [1, 2], gate: true, roster: ['storm_keeper', 'storm_alpha', 'storm_captain'] } },
        },
        {
          key: 'works', name: '机关廊', lv: 1,
          cfg: {
            fw: [114, 122], fh: [144, 152], sp: 19, mesa: 0.18, ridges: 1, camps: 2, exit: true, nodes: [2, 3], clutter: [0, 0.45, 0.8, 1],
            bars: [{ kind: 'wall', hw: [2.1, 2.5], cross: [2, 3] }],
            minis: { n: [1, 2], gate: true, roster: ['storm_alpha', 'storm_captain', 'storm_keeper'] },
          },
        },
        {
          key: 'hall', name: '监察厅', lv: 2, boss: true,
          cfg: {
            fw: [86, 92], fh: [80, 88], sp: 19, mesa: 0.14, braid: 1, ridges: 0, camps: 1, minRoute: 3, minLive: 8, checkpoint: false, nodes: [0, 1],
            startX: [0.15, 0.3], gateX: 0.12, passW: 7, bars: [{ at: 0.55, kind: 'wallgate', hw: [2.1, 2.5], cross: [1, 1] }],
            check: { areaMin: 3500, areaMax: 12000 }, enc: [1, 2],
          },
        },
      ],
    },
    // 烬渊深处（p2-abyss）：三片地图（崖路 → 余烬口 → 渊心台）。崖路：一道深渊（void，挡人不挡子弹）横在中间，两三座石桥；
    // 余烬口：一道崖壁只留一个关口，满地余烬口（vents，按周期喷火，world.js abyssTick）；渊心台：短短一段地形，过石桥是悬在深渊上的首领场地（arenaGap 拉长那座桥）。
    // vents：world.js 的 ZONE_TERRAIN.abyss.openSpec 按它在可走格子里撒余烬口（n 个、半径 r）
    abyss: {
      xpK: 0.28, braid: 2, deadMax: 1, cpoly: false, // cpoly: false：格子外面也按真实距离算（cpoly 在外面只是下界，网格深处停在 -4，和精确 sd 差出精修带宽）
      areas: [
        {
          key: 'ledge', name: '崖路', lv: 0,
          cfg: {
            fw: [116, 124], fh: [140, 150], exit: true, chimney: 0, clutter: [0.4, 0.55, 0.8, 1], vents: { n: [4, 6], r: 1.6 },
            bars: [{ kind: 'void', hw: [3.0, 3.8], cross: [2, 3] }],
            minis: { n: [1, 2], gate: true, roster: ['abyss_warden', 'abyss_flame', 'abyss_worm'] },
          },
        },
        {
          key: 'vents', name: '余烬口', lv: 1,
          cfg: {
            fw: [126, 134], fh: [154, 164], mesa: 0.22, ridges: 2, camps: 3, exit: true, checkpoint: false, chimney: 0, clutter: [0.45, 0.6, 0.85, 1], vents: { n: [12, 16], r: 1.6 },
            gateX: 0.1, passW: 8, bars: [{ at: 0.5, kind: 'cliff', hw: [2.8, 3.4], cross: [1, 1] }],
            minis: { n: [1, 2], gate: true, roster: ['abyss_worm', 'abyss_warden', 'abyss_flame'] },
          },
        },
        {
          key: 'heart', name: '渊心台', lv: 2, boss: true,
          cfg: {
            fw: [90, 98], fh: [80, 88], sp: 19, mesa: 0.14, braid: 2, ridges: 0, camps: 1, minRoute: 3, minLive: 8, checkpoint: false, chimney: 0, clutter: [0.5, 0.6, 0.85, 1],
            startX: [0.15, 0.3], arenaGap: 20, outside: 'VOID', jagMat: 'VOID', vents: { n: [3, 4], r: 1.6 }, bars: [{ at: 0.45, kind: 'void', hw: [2.6, 3.2], cross: [2, 2] }],
            check: { areaMin: 3500, areaMax: 12000 }, enc: [1, 2],
          },
        },
      ],
    },
    // 坠星裂谷（p2-rift）：三片地图（坑沿 → 晶簇谷 → 坑底）。坑沿：一道星裂（void，挡人不挡子弹，用烬渊的那一种）横在中间，两三座石桥；
    // 晶簇谷：一道水晶墙（crystal，WALL）开两三个口子；坑底：短短一段地形，一道水晶墙只留一个关口，后面是衔星巨兽的坑底场地（arenaR 16，和原来的坑底一样大）。
    // 岩台格画成陨坑、岩脊画成水晶墙（world.js 的 ZONE_TERRAIN.rift.openSpec / openDress）
    rift: {
      xpK: 0.18, braid: 2, deadMax: 1, chimney: 0, // xpK：经验那一步（三片全清）各行和改版前持平（17 级的怪清完 24.1 级，原来 24.0）
      areas: [
        {
          key: 'rim', name: '坑沿', lv: 0,
          cfg: {
            fw: [116, 124], fh: [140, 150], exit: true, clutter: [0.4, 0.66, 0.92, 1],
            bars: [{ kind: 'void', hw: [3.0, 3.8], cross: [2, 3] }],
            minis: { n: [1, 2], gate: true, roster: ['rift_hunter', 'rift_mirror', 'rift_king'] },
          },
        },
        {
          key: 'glass', name: '晶簇谷', lv: 1,
          cfg: {
            fw: [120, 128], fh: [148, 158], mesa: 0.2, ridges: 2, camps: 3, exit: true, clutter: [0.25, 0.6, 0.9, 1],
            bars: [{ kind: 'crystal', hw: [1.8, 2.2], cross: [2, 3] }],
            minis: { n: [1, 2], gate: true, roster: ['rift_king', 'rift_hunter', 'rift_mirror'] },
          },
        },
        {
          key: 'floor', name: '坑底', lv: 2, boss: true,
          cfg: {
            fw: [90, 98], fh: [86, 94], sp: 19, mesa: 0.14, braid: 2, ridges: 0, camps: 1, minRoute: 3, minLive: 8, checkpoint: false, clutter: [0.4, 0.66, 0.92, 1],
            startX: [0.15, 0.3], gateX: 0.12, passW: 7, arenaR: 16, bars: [{ at: 0.55, kind: 'crystalgate', hw: [1.8, 2.2], cross: [1, 1] }],
            check: { areaMin: 3500, areaMax: 12000 }, enc: [1, 2],
          },
        },
      ],
    },
  };
  // 这次运行哪些区域用开放式地图（openmap.js 装的时候记上；?openmap=0 不加载 openmap.js 时全是空的；W.openMapSet 测试用开关）
  G.OPEN_ON = {};
  G.openOn = (id) => !!G.OPEN_ON[id];
  // 每个区域有几片地图（存档里「去过的地点」按它截位）。没有配 areas 的区域是一片（原来的整区）
  G.AREA_N = (z) => {
    const c = z && G.OPEN_ZONES[z.id];
    return c && c.areas ? c.areas.length : 1;
  };
  // 这次运行实际用的地点表：这一区的开放式地图关掉（?openmap=0 / ?openmap=-id / 设置里关）时只有原来那一片
  G.areasOf = (z) => {
    const c = z && G.OPEN_ZONES[z.id];
    return z && G.openOn(z.id) && c && c.areas ? c.areas : [{ key: 'main', name: z ? z.name : '', lv: 0, boss: true }];
  };
  // ---------- 小首领（开放式地图路上的场子，js/openmap.js）----------
  // 每区在 G.OPEN_ZONES[区].minis.roster 里列自己的几只。base：用哪种怪（必须在本区的怪物表 G.ZONES[].mobs 里，check-art 查；万一没有就用表里第一种并在控制台警告）；lv：比所在格子高几级；
  // look：外观收一档（本体颜色 body、发光 glow、精英金边 rim 各乘的倍数；体型大的亮色怪在手机俯视下不盖过主角）；
  // title：借 G.WANDERER.titles 的名号机制（拖烬 / 钩链 / 立誓 / 镜影）；体型不在这里写，按 G.MINI_SIZE 的统一规则从模型尺寸算（G.miniSize）；hp / dmg / poise：× 精英的生命 / 伤害 / 架势；xpW 经验权重；
  // slam：重砸，每 every 秒一次，圆形预警 r、warn 秒，伤害 dmg × 它的普攻；on 'self' 砸在身前 off 米，'target' 砸在玩家脚下；reach 玩家在这么近才砸；
  // defOver：本体换掉的怪物数值（如爆裂虫的小首领不自爆：ai 换成 melee）；model：自己的 AI 外观（world.js 的 MINI_MOB 键，按需加载；没到 / 没有就用 base 的外观，模拟始终按 base）；combo：生命降到 at 各连砸一轮，n 个圈往玩家方向一步 step 米、每个晚 gap 秒；rew：击败时在精英掉落表之外另给的（同异兆的写法：rare 件必定稀有，cur 颗通货）
  G.MINI_BOSS = {
    ash_smith: {
      name: '炉心督工', base: 'brute', model: 'mini_ash_smith', lv: 1, title: 'cinder', hp: 2.4, dmg: 1.15, poise: 2, xpW: 6,
      slam: { every: 5.5, r: 3.2, warn: 1.1, dmg: 1.4, on: 'self', off: 2.2, reach: 7 },
      combo: { at: [0.3], n: 3, r: 2.4, warn: 1.0, gap: 0.35, step: 2.8, dmg: 0.9 },
      rew: { rare: 1 }, line: '拖着火走，隔一会儿砸地；半血放一圈火，三成血连砸三下。',
    },
    ash_sac: {
      name: '烬囊母虫', base: 'bomber', lv: 1, title: 'mirror', hp: 10.5, dmg: 0.55, poise: 2.5, xpW: 6, defOver: { ai: 'melee', range: 2.2, windup: 0.6, cd: 1.8 }, model: 'mini_ash_sac',
      slam: { every: 6, r: 3.0, warn: 1.1, dmg: 1.2, on: 'target', reach: 10 },
      combo: { at: [0.45], n: 3, r: 2.2, warn: 1.0, gap: 0.35, step: 2.6, dmg: 0.8 },
      rew: { rare: 1 }, line: '往人脚下吐火团；掉血会分出会自爆的小虫。',
    },
    ash_oath: {
      name: '灰焰祭司', base: 'emberthrower', model: 'mini_ash_oath', lv: 1, title: 'oath', hp: 3.0, dmg: 1.0, poise: 1.6, xpW: 6,
      slam: { every: 6, r: 2.6, warn: 1.2, dmg: 1.2, on: 'target', reach: 14 },
      combo: { at: [0.6, 0.3], n: 3, r: 2.2, warn: 1.1, gap: 0.4, step: 2.5, dmg: 0.8 },
      rew: { rare: 1 }, line: '立图腾护身回血，往人脚下落火。',
    },
    // 别的区域的小首领（P2）各写在自己那一行（<区>_<名>: { … }，至少 3 只），别的行不动
    // 霜骨沼泽（p2-frost）：沼母（沼蛛 + 立誓，冰茧当图腾）、溺骨船夫（溺骨者 + 钩链）、老冰蟾（冰壳蟾 + 连砸，没有名号）
    frost_mother: {
      name: '沼母', base: 'spitter', model: 'mini_frost_mother', lv: 1, title: 'oath', hp: 4.2, dmg: 1.0, poise: 1.6, xpW: 6,
      slam: { every: 6, r: 2.6, warn: 1.2, dmg: 1.2, on: 'target', reach: 14 },
      combo: { at: [0.6, 0.3], n: 3, r: 2.2, warn: 1.1, gap: 0.4, step: 2.5, dmg: 0.8 },
      rew: { rare: 1 }, line: '立冰茧护身回血，往人脚下吐冰泥。',
    },
    frost_ferry: {
      name: '溺骨船夫', base: 'drownbone', model: 'mini_frost_ferry', lv: 1, title: 'chain', hp: 5.4, dmg: 1.1, poise: 2.6, xpW: 6,
      slam: { every: 5.5, r: 3.0, warn: 1.1, dmg: 1.3, on: 'self', off: 2.0, reach: 7 },
      combo: { at: [0.35], n: 3, r: 2.4, warn: 1.0, gap: 0.35, step: 2.8, dmg: 0.9 },
      rew: { rare: 1 }, line: '甩钩链把人拽到跟前，隔一会儿砸地；三成血连砸三下。',
    },
    frost_toad: {
      name: '老冰蟾', base: 'icetoad', lv: 1, title: null, hp: 2.6, dmg: 1.0, poise: 2, xpW: 6, model: 'mini_frost_toad',
      slam: { every: 6.5, r: 3.4, warn: 1.2, dmg: 1.3, on: 'target', reach: 9 },
      combo: { at: [0.7, 0.4], n: 3, r: 2.6, warn: 1.1, gap: 0.4, step: 2.8, dmg: 0.85 },
      rew: { rare: 1 }, line: '跳起来砸人脚下；七成、四成血各连砸三下。',
    },
    // 雷鸣遗迹（p2-storm）
    storm_keeper: {
      name: '守枢人', base: 'stoneguard', lv: 1, title: 'chain', hp: 1.2, dmg: 0.75, poise: 1.6, xpW: 6, model: 'mini_storm_keeper',
      slam: { every: 5.5, r: 3.2, warn: 1.1, dmg: 1.3, on: 'self', off: 2.2, reach: 7 },
      combo: { at: [0.4], n: 3, r: 2.4, warn: 1.0, gap: 0.35, step: 2.8, dmg: 0.9 },
      rew: { rare: 1 }, line: '甩钩链把人拽到跟前，隔一会儿砸地；四成血连砸三下。',
    },
    storm_alpha: {
      name: '雷鬣头狼', base: 'stormhyena', lv: 1, title: 'mirror', hp: 5.0, dmg: 0.9, poise: 3, xpW: 6, model: 'mini_storm_alpha',
      slam: { every: 6, r: 2.8, warn: 1.1, dmg: 1.2, on: 'target', reach: 10 },
      combo: { at: [0.5], n: 3, r: 2.2, warn: 1.0, gap: 0.35, step: 2.6, dmg: 0.8 },
      rew: { rare: 1 }, line: '扑得快，往人脚下落雷；掉血会分出幻影。',
    },
    storm_captain: {
      name: '哨兵长', base: 'bronzesentry', lv: 1, title: 'chain', hp: 3.3, dmg: 0.9, poise: 2, xpW: 6, model: 'mini_storm_captain',
      slam: { every: 5, r: 2.6, warn: 1.2, dmg: 1.3, on: 'target', reach: 14 },
      combo: { at: [0.6, 0.3], n: 3, r: 2.2, warn: 1.1, gap: 0.4, step: 2.5, dmg: 0.8 },
      rew: { rare: 1 }, line: '站着不动打电弹，甩钩链拽人；隔一会儿往人脚下落雷。',
    },
    // 烬渊深处（p2-abyss）：渊口看守（渊铠卫 + 拖烬）、影焰祭（影焰鬼 = 隙影 + 镜影）、老蠕虫（熔岩蠕虫 + 钩链 + 连砸）
    abyss_warden: {
      name: '渊口看守', base: 'abyssguard', lv: 1, title: 'cinder', hp: 2.6, dmg: 1.0, poise: 2, xpW: 6, model: 'mini_abyss_warden',
      slam: { every: 5.5, r: 3.2, warn: 1.1, dmg: 1.4, on: 'self', off: 2.2, reach: 7 },
      combo: { at: [0.3], n: 3, r: 2.4, warn: 1.0, gap: 0.35, step: 2.8, dmg: 0.9 },
      rew: { rare: 1 }, line: '举盾砸地，走过的地方留火；半血放一圈火，三成血连砸三下。',
    },
    abyss_flame: {
      name: '影焰祭', base: 'shadeflame', lv: 1, title: 'mirror', hp: 4.3, dmg: 0.7, poise: 2.05, model: 'mini_abyss_flame', xpW: 6,
      slam: { every: 6, r: 2.6, warn: 1.2, dmg: 1.2, on: 'target', reach: 14 },
      combo: { at: [0.45], n: 3, r: 2.2, warn: 1.1, gap: 0.4, step: 2.5, dmg: 0.8 },
      rew: { rare: 1 }, line: '闪身放火弹，往人脚下落火；六成、三成血时各分出一个残影。',
    },
    abyss_worm: {
      name: '老蠕虫', base: 'lavaworm', lv: 1, title: 'chain', hp: 2.7, dmg: 0.9, poise: 2, xpW: 6, model: 'mini_abyss_worm',
      slam: { every: 6, r: 3.0, warn: 1.1, dmg: 1.15, on: 'target', reach: 12 },
      combo: { at: [0.6, 0.3], n: 3, r: 2.4, warn: 1.0, gap: 0.35, step: 2.6, dmg: 0.85 },
      rew: { rare: 1 }, line: '钻地换位，冒头喷火；不时甩尾把人拽到身前，六成、三成血时各连砸三下。',
    },
    // 坠星裂谷（p2-rift）：坠星猎手（陨角兽 + 钩链）、碎镜隙影（隙影 + 镜影）、晶背蛮王（region-roster 前叫晶背巨躯王；本体晶背巨躯，不带称号，两轮连砸）。
    // 这一区怪物等级高，同样的倍率打得更疼：伤害倍率压到 0.7 / 0.7 / 0.62（minilab：单下最多 37% 生命，击杀 13–28 秒）；巨躯王原来带立誓，图腾减伤 + 回血拖到 50–77 秒，换成两轮连砸（同老蠕虫）
    rift_hunter: {
      name: '坠星猎手', base: 'charger', lv: 1, title: 'chain', hp: 2.4, dmg: 0.7, poise: 2.2, xpW: 6, model: 'mini_rift_hunter',
      slam: { every: 5.5, r: 3.0, warn: 1.1, dmg: 1.3, on: 'self', off: 2.2, reach: 7 },
      combo: { at: [0.4], n: 3, r: 2.4, warn: 1.0, gap: 0.35, step: 2.8, dmg: 0.9 },
      rew: { rare: 1 }, line: '低头冲撞，甩钩链把人拽到跟前；隔一会儿砸地，四成血连砸三下。',
    },
    rift_mirror: {
      name: '碎镜隙影', base: 'phaser', lv: 1, title: 'mirror', hp: 4.5, dmg: 0.7, poise: 1.6, xpW: 6, model: 'mini_rift_mirror',
      slam: { every: 6, r: 2.6, warn: 1.2, dmg: 1.2, on: 'target', reach: 14 },
      combo: { at: [0.45], n: 3, r: 2.2, warn: 1.1, gap: 0.4, step: 2.5, dmg: 0.8 },
      rew: { rare: 1 }, line: '闪身换位，往人脚下落星；六成、三成血时各分出一个残影。',
    },
    rift_king: {
      // sizeOf：体型规则拿谁的尺寸当「本体」。晶背蛮王的模型是放大的巨躯，本体为了留在裂谷名册里换成了晶壳巨蟹（矮的蟹，1.5 m），照蟹算只有 2.5 m、比裂谷的精英还矮
      name: '晶背蛮王', base: 'glasscrab', sizeOf: 'brute', lv: 1, title: null, hp: 0.92, dmg: 0.62, poise: 2, xpW: 6, model: 'mini_rift_king',
      slam: { every: 5.5, r: 3.2, warn: 1.1, dmg: 1.0, on: 'self', off: 2.2, reach: 7 },
      combo: { at: [0.7, 0.4], n: 3, r: 2.4, warn: 1.1, gap: 0.4, step: 2.8, dmg: 0.7 },
      rew: { rare: 1 }, line: '隔一会儿砸地；七成、四成血各连砸三下。',
    },
  };
  // ---------- 小首领的体型（mini-presence）----------
  // 外观的尺寸（米，绑定姿势，没放大）：[高, 水平最大跨度（x / z 取大，含手里的武器）]。按外观键记：G.MOBS 的每种怪、小首领自己的模型（MINI_MOB）、各区首领。
  // 两档画质一样（ai*_hi / _lo 量出来相同）。模型换了要重量：func 步骤「小首领的体型」拿真骨架核对，差 3% 以上就报
  G.LOOK_DIMS = {
    husk: [2.09, 1.0], brute: [3.26, 3.51], spitter: [0.91, 2.33], bomber: [1.45, 1.78], phaser: [2.35, 1.14], charger: [2.37, 3.29],
    emberthrower: [1.79, 1.18], drownbone: [2.09, 0.95], bronzesentry: [1.85, 1.46], abyssguard: [2.39, 1.4], stormhyena: [1.95, 2.28], icetoad: [1.45, 1.94], lavaworm: [1.05, 1.68],
    stoneguard: [2.58, 1.52], glasscrab: [1.5, 1.85], shadeflame: [2.26, 0.88], waxthrall: [1.78, 0.82], // region-roster 第 1 车的四种（AI 模型）
    frostleech: [0.8, 1.34], bronzeram: [1.8, 2.18], cinderlizard: [1.1, 2.82], glassmantis: [1.8, 2.05], // region-roster 第 2 车的四种（AI 模型）
    mini_ash_smith: [2.32, 1.64], mini_ash_sac: [0.8, 1.9], mini_ash_oath: [1.78, 1.51], mini_frost_mother: [1.26, 1.34], mini_frost_ferry: [2.1, 1.66], mini_frost_toad: [1.6, 1.61],
    mini_storm_keeper: [2.24, 1.72], mini_storm_alpha: [2.1, 2.61], mini_storm_captain: [2.0, 1.68], mini_abyss_warden: [2.32, 1.79], mini_abyss_flame: [2.07, 0.99], mini_abyss_worm: [1.51, 2.23],
    mini_rift_hunter: [1.7, 2.09], mini_rift_mirror: [2.17, 1.1], mini_rift_king: [2.27, 2.14],
    golem: [5.03, 5.22], weaver: [4.99, 5.27], warden: [4.78, 4.9], lord: [5.4, 6.16], behemoth: [5.8, 7.62],
  };
  // 一条规则管 15 只：小首领画出来的高 = k × 本体（base）那种怪的高（精英是 ×1.35，小首领要一眼比精英大）；
  // 扁的（蜘蛛、囊虫）按高放大会太窄或太宽：宽至少 wMin × 本体的宽，高最多 bossH × 这一区首领的高、宽最多 bossW × 首领的宽（首领始终最大）。
  // 打击半径 = 本体半径 × √(高的倍数 × 宽的倍数)，至少是精英的 ×1.25。只看本体 / 模型 / 首领的尺寸，换本体（base）以后自动按新的算；
  // 模型和本体长得不像时（D.sizeOf，见晶背蛮王）尺寸按 sizeOf 那种怪算，借本体外观等包时的倍数（sBase）仍按本体自己的高
  G.MINI_SIZE = { k: 1.65, wMin: 1.25, bossH: 0.92, bossW: 0.8, rMin: 1.25 };
  // 返回 { s: 自己的模型放大的倍数, h, w: 画出来的高 / 宽（米）, hk, wk: 对本体的倍数, r: 打击半径, sBase: 包没到、借本体外观时本体模型放大的倍数 }
  G.miniSize = function (D, boss) {
    const L = G.LOOK_DIMS, R = G.MINI_SIZE, lb = L[D.base] || L.husk, b = (D.sizeOf && L[D.sizeOf]) || lb, m = (D.model && L[D.model]) || b, bo = boss && L[boss];
    let s = Math.max((R.k * b[0]) / m[0], (R.wMin * b[1]) / m[1]);
    if (bo) s = Math.min(s, (R.bossH * bo[0]) / m[0], (R.bossW * bo[1]) / m[1]);
    const h = s * m[0], w = s * m[1], hk = h / b[0], wk = w / b[1], def = G.MOBS[D.base];
    return { s, h, w, hk, wk, r: (def ? def.r : 0.55) * Math.max(R.rMin, Math.sqrt(hk * wk)), sBase: h / lb[0] };
  };
  // 第五区上线之前就打通过烬渊深处的老存档：读档时提示一次「烬渊深处之后多了一个区域」。
  // 判定看原始存档：烬渊深处有通关记录、坠星裂谷还没有、而且这条提示没看过（save.tut[id]）。
  // 老角色的 maxTier 原样保留：已经开启的层级照常能进，只是在最高层级要打通新的末区才开下一层
  G.NEW_ZONE_NOTICE = {
    id: 'zone5', zone: 'rift', after: 'abyss',
  };
  G.zoneNoticeFor = function (raw) {
    const N = G.NEW_ZONE_NOTICE;
    const c = raw && typeof raw === 'object' && raw.cleared && typeof raw.cleared === 'object' ? raw.cleared : null;
    const seen = raw && raw.tut && typeof raw.tut === 'object' && raw.tut[N.id];
    return !!(c && typeof c[N.after] === 'number' && typeof c[N.zone] !== 'number' && !seen);
  };
  // 主线（quest D1，设计稿 notes/quest-design）：第一次打通时一步一步带路，11 步，打完进轮回层级 1 就退场。
  // kind：gate 走到首领场地门口（只在灰烬荒原）/ boss 该区首领倒下（save.cleared）/ in 进入该区 / tier 在层级 ≥ 1 进区。
  // l1 追踪条第 2 行（这一步做什么）；l2 第 3 行（怎么做）。boss 步的 l1、l2 按首领名、区域等级现算，进区步的 l2 看传送门在不在（见 ui.js）。
  // nar：这一步在这次游戏里真正完成时放一次的旁白卡（quest D3，两行，见 ui.js updateNarr）；读档推算出来的步骤不放。
  // lore：按住 Alt 时最后一行的灰字。rw：完成时直接加的火星（base，按当时所在地图的等级涨，不走掉落、不取随机数）；首领步不另给
  G.QUEST_BOSS_LV = 3; // 首领等级 = 区域等级 + 3（enemies.js spawnZoneMobs）
  G.QUEST = [
    { id: 'ash_gate', kind: 'gate', zone: 'ash', l1: '沿路走到荒原尽头', l2: '首领在路的尽头', lore: '烧光了的荒地。', rw: 15 },
    { id: 'ash_boss', kind: 'boss', zone: 'ash', lore: '灰里的火，聚到了最凶的东西身上。', nar: ['巨像倒了，吞下去的炉火散了一地。', '灰是从地底下冒上来的，接着往下走。'] },
    { id: 'frost_in', kind: 'in', zone: 'frost', lore: '冰下全是骨头。', rw: 20 },
    { id: 'frost_boss', kind: 'boss', zone: 'frost', lore: '轮回里再遇上它们，它们的火才铸得成兵器。', nar: ['网断了，冻在里面的魂一个个飘走了。', '再往下是老遗迹，那里的雷一直没停。'] },
    { id: 'storm_in', kind: 'in', zone: 'storm', lore: '老机关还在转，雷没停过。', rw: 20 },
    { id: 'storm_boss', kind: 'boss', zone: 'storm', lore: '熄烛者还在一盏一盏掐灭剩下的火。', nar: ['监察者倒了，它守的那道门开了。', '门后的路一直往下，灰也越来越厚。'] },
    { id: 'abyss_in', kind: 'in', zone: 'abyss', lore: '灰烬从这里来。', rw: 20 },
    { id: 'abyss_boss', kind: 'boss', zone: 'abyss', lore: '裂口底下压着一颗烧着的星星。', nar: ['烬渊之主倒了，可灰还在往上冒。', '裂口底下压着一颗还在烧的星星。是谁拖下来的？'] },
    { id: 'rift_in', kind: 'in', zone: 'rift', l2: '烬渊深处后面还有一区', lore: '天裂了，星星往下掉。', rw: 20 },
    { id: 'rift_boss', kind: 'boss', zone: 'rift', l2: '打赢开启轮回层级 1', lore: '有东西把落下的星星往烬渊里拖。', nar: ['巨兽倒了，再没有谁往裂口里拖星星。', '可底下那颗还在烧。灰，就是它冒的烟。'] },
    { id: 'tier_one', kind: 'tier', l1: '进轮回层级 1', l2: '按 M，在地图上选层级 1', lore: '星星还会落下来，灰还会再冒出来。', rw: 60, nar: ['天上又掉下来一颗星。', '灰比上回更厚了，再走一遍。'] },
  ];
  G.QUEST_N = G.QUEST.length;

  // 故事（story-pack，设计稿 notes/design-progression §4「灰是星火的烟」）：区域卡、首领开场白和名号、拾烬客的话、安静的游魂。
  // 都走 ui.js 的旁白卡队列（一次只放一张）；看过的记进 save.seen（G.see / G.seen，键见 G.STORY_KEYS），「见闻」页按它列。
  // boss：首领醒来时放一句（ep 名号写在血条下面，一直显示）。trader：拾烬客醒来时说一句，greet 每区一句，after 该区首领第一次倒下以后的话（先放）。
  // souls：每区第 2 片地图里一个不扑人的游魂（游魂的骨架，安静的配色，胸口一点火），F 听它说两句，给 rw 的火星（base，按所在地图的等级涨，直接加，不取随机数），然后散去
  G.STORY = {
    boss: {
      golem: { ep: '吞炉的', line: '焦木村的炉火，全进了它肚子。' },
      weaver: { ep: '织魂的', line: '被冻住的魂，都让它织进了网里。' },
      warden: { ep: '守门的', line: '门后就是往下的路，它一直守着。' },
      lord: { ep: '坐在裂口上的', line: '底下那颗星的火，全喂了它。' },
      behemoth: { ep: '拖星的', line: '星星落下来，它就叼进裂口。' },
    },
    trader: {
      greet: {
        ash: '活人？少见。灰里捡来的东西，随便看。',
        frost: '冰底下的骨头我翻过不少，都是没跑过灰的人。',
        storm: '这些老机关是谁造的，早没人记得了。',
        abyss: '再往下我就不去了。底下太亮，亮得吓人。',
        rift: '你也看见天上那道口子了？星星就是从那儿掉的。',
      },
      after: {
        ash: '巨像吞的炉火散了？那我又有得捡了。',
        frost: '网里那些魂飘走了，也不知道还能去哪儿。',
        storm: '那道门啊，早些年有个提着灯的进去过，灯是灭的。',
        abyss: '熄烛者跟我说过：火越旺，招来的灰越多。谁说得准呢。',
        rift: '巨兽是死了，可天上还会掉星星。你那团火，藏好。',
      },
    },
    souls: {
      ash: { lines: ['我在这村里打了一辈子铁。', '炉子灭了那天，我就再没暖和过。'], rw: 20, tint: 0xd8b48c },
      frost: { lines: ['我跑得不够快，灰在冰面上追上了我。', '湖底下那些，都是跟我一起跑的人。'], rw: 20, tint: 0xa8c8dc },
      storm: { lines: ['这些机关是我们修的，修到了最后一天。', '这个给你，我用不上了。'], rw: 50, tint: 0xc4bce0 },
      abyss: { lines: ['我心口还剩一点火，一直不敢让它灭。', '看见你，我就放心了。'], rw: 50, tint: 0xc8a8b4 },
      rift: { lines: ['那颗星掉下来的时候，我就在这儿看着。', '真亮啊。亮到最后，只剩灰了。'], rw: 50, tint: 0xa8d8c8 },
    },
    soulArea: 1, // 第几片地图（0 起）：每区中间那一片
    // 铁匠（forge-live）：打完吞炉的巨像后第一次见面说的两句（旁白卡，说话的人写「铁匠」）
    // wander：认识以后在路上碰到（异兆 smith），F 说话时说的一句
    smith: { meet: ['这大家伙吞的，是我师父的炉火。', '火我拿回来了。往后装备拿来，我替你改。'], wander: '又碰上了。这回不收你火星。' },
  };
  // 看过的条目的键（save.seen 只认这些）：a.<区>.<片> 区域卡、b.<首领> 开场白、tg.<区> / ta.<区> 拾烬客、s.<区> 游魂、m.smith 第一次见铁匠、m.smithw 路上碰到铁匠
  G.STORY_KEYS = (() => {
    const out = [];
    for (const z of G.ZONES) {
      const n = G.AREA_N(z);
      for (let i = 0; i < n; i++) out.push('a.' + z.id + '.' + i);
    }
    for (const k in G.STORY.boss) out.push('b.' + k);
    for (const z of G.ZONES) out.push('tg.' + z.id, 'ta.' + z.id);
    for (const z of G.ZONES) out.push('s.' + z.id);
    out.push('m.smith', 'm.smithw'); // m.smithw：路上第一次碰到铁匠说的那句（forge-wander）
    return out;
  })();

  // 每个轮回层级提高的怪物等级。五个区域是 1 / 5 / 9 / 13 / 17，每区 +4；
  // 取 20 让下一层从 21 接着往上走，不会比上一层的末区（17，首领 20）倒退：层级 n 覆盖 1+20n … 20+20n 级
  G.TIER_LEVELS = 20;

  // ---------- 余烛殿（熄烛者，巅峰首领，D5）----------
  // 不进 G.ZONES（「最后一区解锁下一层」、烬铸的 bossZone 都按 ZONES 的长度算）；G.enterPinnacle(tier) 进场，state.zoneIdx 保持原值。
  // 配色沿用烬渊深处的炭灰紫底子，强调色换成烛火的暖金。level 只是写在这里对照：场地等级按 G.pinLevel(tier) 算
  G.PINNACLE = {
    id: 'crown', name: '余烛殿', level: 17, elem: 'fire', boss: 'snuffer', pin: true,
    fog: 0x18121e, voidc: 0x0c0810, path: 0x57525c, rock: 0x48424f, accent: 0xffb24a, sky: 0xffd8a0,
    mobs: ['waxthrall'], desc: '殿里四只火盆还亮着。',
  };
  // 两个待拍板的默认值（设计稿 §13 第 2 条）：魂灯 3 盏，失败退还 2 个烛芯。改这两行即可
  G.PIN_LIVES = 3;
  G.PIN_REFUND = 2;
  // minTier：最高层级到这一层才开放；levelAdd：等级 = 17 + 20 × 层级 + levelAdd（层级 2 是 62）；
  // arena：场地圆心 / 半径（布局见 world.js「区域地形：crown」），bossR：首领的场地半径（苏醒、拴绳）；
  // braziers：火盆台在场地圆心外 r 米处、方位 angs（度，从正北顺时针），WALL 圆半径 wall；
  // phase：进入二 / 三阶段的生命比例；pause：三个阶段招式之间的停顿；pats：各阶段的招式（data 里的 patterns 是一阶段，给残影 / 测试用）；
  // gloom：二阶段的变暗（雾起止、暖光半径，走 W.setGloom）；tide：暗潮（每 iv 秒、预警 warn、伤害 k 倍、火盆 safe 米内安全）；
  // relight：站在熄灭的火盆 r 米内 t 秒点燃；snuffIv：首领每隔几秒去掐灭一个（至少留 1 个亮着）；
  // thralls：召「烛奴」的生命阈值、每次几只、同场上限；burnIn / burnOut：三阶段外圈起火的范围，burnWarn 预警，灼烧同地形（G.TERRAIN.burn × dmgScale / burnTick 秒）
  // ---------- 首领转阶段（boss-phase）----------
  // 所有首领（spawnBoss 刷的；异兆「残影」不算，按小首领待）统一的防秒杀：生命打到 at 里的每一道门槛就停在门槛上，打穿的部分不算，
  // 随后转阶段 t 秒：免疫伤害、不能被打出破绽，手上的招作废；身上的流血、异常值这些停住不走。每道门槛一场只有一次，重生满血时重来。
  // 最后一道门槛同时是狂暴线；熄烛者的二 / 三阶段用同一组门槛（G.PIN.phase）。技能不再各自对首领封顶
  // poise：门槛打断了破绽（处决落空）时，架势只补回这么多（转阶段里和之后 G.POISE.delay 秒内不回复），再破一次的机会来得更快
  // flask：区域首领每过一道门槛补的生命药剂次数（上限 3，同击杀和处决；熄烛者有魂灯，不补；残影、小首领没有门槛）
  G.GATE = { at: [0.7, 0.35], t: 1.5, poise: 0.5, flask: 1 };
  // 首领生命的总旋钮（enemies.js spawnBoss）：tier[轮回层级] 倍，层级超出数组按最后一格；kind 可单给某个首领一条（格式同 tier，代替而不是叠乘）。
  // 熄烛者不吃 tier 这条（它有自己的生命），要调就写 kind.snuffer。异兆「残影」不吃这张表（enemies.js spawnBoss）。
  // 现在：区域首领在第一轮（层级 0）加长，傀儡、织者在层级 1 再留一点，层级 2 起都是 1；熄烛者没有条目 = 不改
  G.BOSS_HP = { tier: [1], kind: { golem: [1.65, 1.2, 1], weaver: [1.6, 1.2, 1], warden: [1.2, 1], lord: [1.55, 1], behemoth: [1.4, 1] } };
  G.bossHpK = (kind, tier) => {
    const a = G.BOSS_HP.kind[kind] || (G.BOSSES[kind] && G.BOSSES[kind].pin ? null : G.BOSS_HP.tier);
    return a ? a[Math.min(Math.max(0, tier | 0), a.length - 1)] : 1;
  };

  G.PIN = {
    minTier: 2, levelAdd: 5,
    arena: { x: 0, z: -34, r: 17 }, bossR: 15,
    braziers: { r: 10.5, angs: [45, 135, 225, 315], wall: 0.9 },
    phase: G.GATE.at, pause: [1.0, 0.85, 0.7],
    pats: [['brush', 'tears', 'wick'], ['brush', 'tears', 'wick'], ['spiral', 'crown', 'dbrush']],
    gloom: { near: 16, far: 34, lamp: 10, tag: 0 },
    tide: { iv: 9, warn: 1.6, k: 0.6, safe: 4 },
    relight: { r: 2, t: 1.5 }, snuffIv: 14, snuffAct: 1.2,
    thralls: { at: [0.6, 0.45], n: 2, cap: 4 },
    burnIn: 12, burnOut: 17, burnWarn: 1.5,
    // 不会一下打空：余烛殿里首领的任何单次伤害（预警圈、暗潮、冲锋）结算后最多扣最大生命的 hitCap。
    // 层级 2 碰不到（坠冕约 45–56%）；层级 3 起怪物等级超过角色上限，坠冕 / 拂烛原本能到 90–108%
    hitCap: 0.85,
  };
  G.pinLevel = (tier) => G.PINNACLE.level + G.TIER_LEVELS * tier + G.PIN.levelAdd;

  // ---------- 怪物 ----------
  G.MOBS = {
    // mass：体重，击退距离按它折算；poise：做成精英时的架势上限（普通小怪没有架势条）；
    // sturdy：皮糙肉厚，重击也打断不了它的起手（只能躲）
    husk: { name: '游魂', hp: 30, dmg: 7, speed: 5.0, r: 0.55, range: 1.7, windup: 0.35, cd: 1.1, xp: 1, ai: 'melee', mass: 1, poise: 100 },
    brute: { name: '巨躯', hp: 100, dmg: 17, speed: 3.1, r: 0.95, range: 2.6, windup: 0.85, cd: 2.2, xp: 2.6, ai: 'slam', mass: 2.2, poise: 140, sturdy: true, heavy: true, big: true },
    spitter: { name: '喷吐者', hp: 24, dmg: 9, speed: 4.2, r: 0.55, range: 13, windup: 0.45, cd: 2.2, xp: 1.3, ai: 'ranged', mass: 0.9, poise: 90, h: 0.9 },
    bomber: { name: '爆裂虫', hp: 15, dmg: 20, speed: 7.2, r: 0.5, range: 2.2, windup: 0.7, cd: 9, xp: 0.9, ai: 'bomb', mass: 0.8, poise: 80, heavy: true },
    // h：模型高度（血条 / 飘字 / 受击特效的位置），不写时 2（巨躯 2.8）；喷吐者是一只矮蜘蛛
    // 坠星裂谷的两种新怪
    // 隙影：保持距离放单发电弹；隔几秒会闪到玩家侧面（落点先亮预警环），现身后补一轮三连扇射；被贴脸也是闪走而不是后撤
    phaser: { name: '隙影', hp: 26, dmg: 10, speed: 4.4, r: 0.55, range: 12, windup: 0.45, cd: 2.6, xp: 1.5, ai: 'blink', mass: 0.8, poise: 90, h: 2.3 },
    // 陨角兽：中距离刨地蓄力（地上亮一条冲锋道），然后沿直线猛冲；撞墙会晕一下。贴身时用角顶
    charger: { name: '陨角兽', hp: 70, dmg: 16, speed: 4.2, r: 0.85, range: 10, windup: 0.8, cd: 3.6, xp: 2.0, ai: 'charge', mass: 1.8, poise: 130, h: 2.2, heavy: true },
    // 区域重做的新怪（monsters-ai，AI 生成的外观；模型按需加载，见 world.js 的 AI_MOB）。行动都用现有的 AI 类型
    // 余烬投手（灰烬荒原）：远程，往人脚下扔余烬，和喷吐者同一档
    emberthrower: { name: '余烬投手', hp: 24, dmg: 10, speed: 4.0, r: 0.5, range: 12, windup: 0.5, cd: 2.4, xp: 1.3, ai: 'ranged', mass: 0.8, poise: 90, h: 1.7 },
    // 溺骨者（霜骨沼泽）：近战，泡胀的骨架，比游魂慢、耐打一点
    drownbone: { name: '溺骨者', hp: 34, dmg: 8, speed: 4.4, r: 0.55, range: 1.8, windup: 0.4, cd: 1.2, xp: 1.1, ai: 'melee', mass: 1.1, poise: 100, h: 2.2 },
    // 渊铠卫（烬渊深处）：近战，举盾砸人，慢而重
    // 铜壳哨兵（雷鸣遗迹）：不会走的机关，从雷晶上打电弹；皮厚、推不动
    bronzesentry: { name: '铜壳哨兵', hp: 30, dmg: 11, speed: 0, r: 0.75, range: 13, windup: 0.6, cd: 2.6, xp: 1.4, ai: 'ranged', mass: 4, poise: 130, h: 1.9 },
    // 雷枢石卫（雷鸣遗迹的重型，region-roster）：石块垒的人形机关，胸口一颗雷晶；数值逐项照抄巨躯（它顶替的就是雷鸣的巨躯），加人 / 窄路规则也一样
    // heavy：一下伤害大，怪群加人时多出来的成员不放；big：体型大，窄路上的小群（noBrute）不放
    stoneguard: { name: '雷枢石卫', hp: 100, dmg: 17, speed: 3.1, r: 0.95, range: 2.6, windup: 0.85, cd: 2.2, xp: 2.6, ai: 'slam', mass: 2.2, poise: 140, sturdy: true, heavy: true, big: true, h: 2.6, as: 'brute' },
    // 晶壳巨蟹（坠星裂谷的重型）：墨绿琉璃壳、背上长着冰青晶簇的大蟹；数值照抄巨躯（顶替裂谷原来换配色的巨躯）
    glasscrab: { name: '晶壳巨蟹', hp: 100, dmg: 17, speed: 3.1, r: 0.95, range: 2.6, windup: 0.85, cd: 2.2, xp: 2.6, ai: 'slam', mass: 2.2, poise: 140, sturdy: true, heavy: true, big: true, h: 1.6, as: 'brute' },
    // 影焰鬼（烬渊深处的远程）：裹着布条的瘦高影子、两只余烬角；数值照抄隙影（顶替烬渊原来换配色的隙影）
    shadeflame: { name: '影焰鬼', hp: 26, dmg: 10, speed: 4.4, r: 0.55, range: 12, windup: 0.45, cd: 2.6, xp: 1.5, ai: 'blink', mass: 0.8, poise: 90, h: 2.3, as: 'phaser' },
    // 烛奴（余烛殿）：一身化蜡的驼背人形，肩上插着点着的蜡烛；熄烛者召来的就是它；数值照抄游魂（原来召的是游魂）
    waxthrall: { name: '烛奴', hp: 30, dmg: 7, speed: 5.0, r: 0.55, range: 1.7, windup: 0.35, cd: 1.1, xp: 1, ai: 'melee', mass: 1, poise: 100, h: 1.85, as: 'husk' },
    // 第 2 车（region-roster）：四种都是加进区域名册的新怪，不顶替谁，所以没有 as；新的自爆 / 重型 / 冲锋不进首领召唤池（summon: false，第 1 部分第 5 节）
    // 霜囊蛭（霜骨沼泽的自爆怪）：背上鼓着冰泡的泥褐水蛭；数值照抄爆裂虫
    frostleech: { name: '霜囊蛭', hp: 15, dmg: 20, speed: 7.2, r: 0.5, range: 2.2, windup: 0.7, cd: 9, xp: 0.9, ai: 'bomb', mass: 0.8, poise: 80, heavy: true, h: 0.8, summon: false },
    // 铜犀（雷鸣遗迹的冲锋怪）：方块状的四足铜机关，背上一圈线圈；数值照抄陨角兽
    bronzeram: { name: '铜犀', hp: 70, dmg: 16, speed: 4.2, r: 0.85, range: 10, windup: 0.8, cd: 3.6, xp: 2.0, ai: 'charge', mass: 1.8, poise: 130, heavy: true, h: 1.8, summon: false },
    // 黑曜蜥（烬渊深处的重型）：又低又宽的大蜥蜴，甲缝里透着火光；烬渊原来没有重型，用轻一档的数值（陨角兽那一档）、巨躯的砸地
    cinderlizard: { name: '黑曜蜥', hp: 70, dmg: 15, speed: 3.4, r: 0.95, range: 2.4, windup: 0.85, cd: 2.4, xp: 2.0, ai: 'slam', mass: 2.0, poise: 130, sturdy: true, heavy: true, big: true, h: 1.1, summon: false },
    // 琉璃螳（坠星裂谷的成群近战）：半直立的螳螂，两只捕捉足折在胸前；数值照抄游魂
    glassmantis: { name: '琉璃螳', hp: 30, dmg: 7, speed: 5.0, r: 0.55, range: 1.7, windup: 0.35, cd: 1.1, xp: 1, ai: 'melee', mass: 1, poise: 100, h: 1.8 },
    abyssguard: { name: '渊铠卫', hp: 40, dmg: 10, speed: 3.8, r: 0.6, range: 2.0, windup: 0.55, cd: 1.5, xp: 1.5, ai: 'melee', mass: 1.5, poise: 120, h: 2.4 },
    // 雷鬣（雷鸣遗迹）：近战，成群扑咬，快而脆
    stormhyena: { name: '雷鬣', hp: 22, dmg: 6, speed: 6.0, r: 0.65, range: 1.9, windup: 0.3, cd: 1.0, xp: 0.9, ai: 'melee', mass: 0.9, poise: 90, h: 1.5 },
    // 冰壳蟾（霜骨沼泽）：重型，蹲下蓄力、跳起来砸地（和巨躯同一种砸地，预警圈沿用）
    icetoad: { name: '冰壳蟾', hp: 90, dmg: 16, speed: 3.2, r: 1.0, range: 2.6, windup: 0.9, cd: 2.4, xp: 2.4, ai: 'slam', mass: 2.0, poise: 140, sturdy: true, h: 1.5 },
    // 熔岩蠕虫（烬渊深处）：钻地挪位（= 隙影的闪身，落点先亮预警环），冒出来喷火弹
    lavaworm: { name: '熔岩蠕虫', hp: 32, dmg: 10, speed: 3.6, r: 0.85, range: 11, windup: 0.5, cd: 2.8, xp: 1.6, ai: 'blink', mass: 2.5, poise: 110, h: 1.2 },
  };
  // 首领生命比 v1 高约 12%：补偿破绽易伤与处决，战斗时长大致不变
  G.BOSSES = {
    golem: { name: '熔渣巨像', hp: 695, dmg: 16.5, speed: 3.4, r: 1.9, poise: 500, patterns: ['slam', 'charge', 'ring'] },
  // prog-curve（首领难度曲线）：tune 是层级 0（第一遍通关）的招式微调，轮回层级起不用（enemies.js 的 btune，缺省 = 共用招式原来的数值）：
  //   hpK 生命倍率、dmgK 伤害倍率、fanN 扇形弹幕的轮数（3）、fanW 相邻两发的夹角（0.2）、fanB 每轮几发（5）、
  //   slamWind 砸地的蓄力秒数（0.95）、summonCap 身边醒着的小怪少于几只才召唤（6）、spiralN 螺旋弹幕的发数（24）、barrageN 落点轰炸的落点数（7，狂暴 +3）、
  //   dropK 落点轰炸正对玩家的第一颗的伤害倍率（1）。
  //   霜织者 / 雷霆监察者更厚、霜织者的第一颗冰坠更重（前三区不再白给）；烬渊之主少一轮扇形、扇形的空隙更宽、螺旋短一截、落点少两个、砸地蓄力更长、召唤上限 4、伤害 × 0.7（不再看运气）
    weaver: { name: '霜织者', hp: 785, dmg: 15.4, speed: 3.8, r: 1.5, poise: 450, patterns: ['fan', 'barrage', 'summon', 'ring'], tune: { hpK: 1.2, dropK: 2.2 } },
    warden: { name: '雷霆监察者', hp: 875, dmg: 15.4, speed: 4.0, r: 1.7, poise: 480, patterns: ['cross', 'barrage', 'charge', 'ring'], tune: { hpK: 1.2 } },
    lord: { name: '烬渊之主', hp: 1175, dmg: 15, speed: 4.0, r: 1.9, poise: 550, patterns: ['slam', 'fan', 'spiral', 'cross', 'barrage', 'summon'], tune: { dmgK: 0.7, fanN: 2, fanW: 0.3, slamWind: 1.35, summonCap: 4, spiralN: 16, barrageN: 5 } },
    // 衔星巨兽：背上嵌着一块坠星的四足古兽。starfall 流星犁地（几道落点沿直线朝外推进）、gravity 坍缩（玩家脚下的引力井把人往里拽，到点内爆）、
    // sweep 衔星吐息（口中射线横扫一大片扇面）、slam 前蹄践踏
    behemoth: { name: '衔星巨兽', hp: 1250, dmg: 15, speed: 4.2, r: 2.0, poise: 600, patterns: ['starfall', 'gravity', 'sweep', 'slam'], tune: { dmgK: 0.7 } }, // 层级 0 伤害 × 0.7：烬渊之主好过了，到这里的等级低一截（prog-curve）
    // 熄烛者（余烛殿的巅峰首领，D5）：高瘦的长袍身形，头顶一圈烛芯冠，双手各提一盏熄灭的提灯。生命约衔星巨兽的 2.6 倍。
    // 招式按阶段换（G.PIN.pats，enemies.js「熄烛者」一节）；这里的 patterns 是一阶段的三种
    snuffer: { name: '熄烛者', hp: 3300, dmg: 15, speed: 3.6, r: 1.6, poise: 900, patterns: ['brush', 'tears', 'wick'], pin: true },
  };
  // 区域加大后的小怪（zones-balance）：关键路径 / 面积约 ×1.6，怪群数跟着面积走（×1.6），每群的人数再 ×packSize，
  // 普通怪总数约 ×2。区域刷出来的普通怪（e.horde）更脆，每只的经验 / 掉落几率打折，一整区合计约为改版前的 ×1.15。
  // 精英、首领、首领召唤的小怪、宝箱都不打折（loot-trim 起召唤小怪的物品几率例外，见 G.LOOT.summon）；怪物伤害不变。
  //   mobHp：普通怪生命倍率；packSize：生成器怪群人数的倍率（随机取整，期望值正好 ×packSize），站位半径 ×√packSize；
  //   多出来的人手只放轻怪（游魂 / 喷吐者 / 隙影），巨躯、陨角兽、爆裂虫的数量和以前一样（见 enemies.js 的 populatePack）；
  //   mobXp：普通怪经验倍率；loot：普通怪掉落几率的倍率（item 物品、gem 技能 / 辅助 / 无铭宝石；火星的几率见 G.SPARK.mobP）
  //   zoneK：各区普通怪的经验 / 掉落再乘一个系数，补各区布局加长后普通怪 / 精英涨得不一样多（普通怪灰烬、霜骨约 ×2.2，雷鸣、烬渊、裂谷约 ×1.9），
  //   让每区合计都落在 ×1.15 附近
  //   loot.item：loot-trim 起从 0.38 降到 0.04（物品见下面的 G.LOOT；通货、宝石的倍率不变）
  G.BALANCE = { mobHp: 0.55, packSize: 1.25, mobXp: 0.6, loot: { item: 0.04, gem: 0.57 }, zoneK: { ash: 1, frost: 0.97, storm: 1.08, abyss: 1.15, rift: 1.15 } };

  // ---------- 装备掉落的件数（loot-trim）----------
  // 改之前清一整区掉 22–32 件装备（精英 / 宝箱各 2 件占六成），背包（40 格）一区就快满；map-big 把灰烬荒原拆成三片地图以后
  // 一整个区域（三片 + 小首领 + 异兆）按原来的数值要掉 97–109 件。改成件数少、稀有度高：一整个区域连异兆全做约 20–24 件，
  // 每片地图 5–10 件，稀有占六成以上，按战斗时间算的稀有件数和 map-big 之前一样（约每分钟 1.6 件），普通物品每区域 1–2 件。
  // 通货、宝石、烬铸、渊契、烛芯都不变。
  //   mob：普通怪掉物品的底数（区域刷的普通怪再 × G.BALANCE.loot.item × 区域系数；直接刷的怪按底数）
  //   summon：首领召来的普通小怪（e.summoned）物品几率也按区域普通怪打折（通货、宝石照旧）
  //   normCut：普通怪掉的物品，物品等级 > il 时「普通」那一份 × k，其余算魔法（只多一个判断，不多取随机数）
  //   elite / chest：期望件数 n（走 sealCount：零头按几率补一件，渊印 Q 按比例放大），稀有度倍率 rar（× 渊印 R、物品稀有度）。
  //     rar 8：稀有 64 %、魔法 36 %、没有普通（渊印 R 到 +56 % 时精英掉的全是稀有）。精英 / 宝箱的通货、宝石照旧（每次至少 1 颗通货，不会空着）
  //     异兆里「按精英掉落表掷」（缚匣 / 落烬 / 守隙）也走 elite
  //   mini：小首领（开放式地图）走精英掉落表时的装备件数；它另有必定一件稀有（G.MINI_BOSS 的 rew），通货、宝石照旧
  //   boss：保底 1 件稀有，另外 n 件至少魔法（稀有度 × rar）
  G.LOOT = {
    mob: 0.14,
    summon: true,
    normCut: { il: 8, k: 0.3 },
    elite: { n: 0.4, rar: 8 },
    chest: { n: 0.25, rar: 8 },
    mini: { n: 0, rar: 8 },
    boss: { n: 1, rar: 8 },
  };
  // 怪物成长：MOB_KNEE（16，前四个区域的最高怪物等级）以内是原来的 1.2 / 1.15 倍每级，一位不差；
  // 再往上分三段，对上轮回层级里角色的实际成长（宝石 / 武器 / 词缀阶 / 生命都不再封顶，经验曲线也让角色等级跟着怪物等级走），
  // 用平衡机器人在层级 0 末区（第五区）、层级 1 中段与末区、层级 2 中段与末区量出来（每层 5 个区域、+TIER_LEVELS = 20 级）：
  //   17–32 级（MOB_HP_LATE / MOB_DMG_LATE）：第五区和层级 1 的前三个区域，和每层 16 级时的同等级一样；
  //   33–40 级（…LATE2）：层级 1 的后两个区域。角色的物品等级在这里跨过 31 / 38 两档词缀阶，生命跟得上每级 1.12；
  //     伤害每级只涨 1.03——层级 1 末区（第五区，37–40 级，角色 43 级左右）的首领用时与受伤和每层 16 级时的层级 1 末区相当；
  //   41 级以上（…LATE3）：层级 2。角色在 60 级封顶、物品等级还在涨，怪物生命每级 1.08、伤害每级 1.03：
  //     层级 2 中段和以前的层级 2 中段相当，末区（57–60 级）更难一截，但好装备打得过。
  G.MOB_KNEE = 16;
  G.MOB_KNEE2 = 32;
  G.MOB_KNEE3 = 40;
  G.MOB_HP_LATE = 1.09;
  G.MOB_HP_LATE2 = 1.12;
  G.MOB_HP_LATE3 = 1.08;
  G.MOB_DMG_LATE = 1.1;
  G.MOB_DMG_LATE2 = 1.03;
  G.MOB_DMG_LATE3 = 1.03;
  const late = (l, k1, k2, k3) =>
    Math.pow(k1, Math.min(l, G.MOB_KNEE2) - G.MOB_KNEE) *
    Math.pow(k2, Math.max(0, Math.min(l, G.MOB_KNEE3) - G.MOB_KNEE2)) *
    Math.pow(k3, Math.max(0, l - G.MOB_KNEE3));
  G.hpScale = (l) => (l <= G.MOB_KNEE ? Math.pow(1.2, l - 1) : Math.pow(1.2, G.MOB_KNEE - 1) * late(l, G.MOB_HP_LATE, G.MOB_HP_LATE2, G.MOB_HP_LATE3));
  G.dmgScale = (l) => (l <= G.MOB_KNEE ? Math.pow(1.15, l - 1) : Math.pow(1.15, G.MOB_KNEE - 1) * late(l, G.MOB_DMG_LATE, G.MOB_DMG_LATE2, G.MOB_DMG_LATE3));

  // ---------- 经验 ----------
  // 每只怪的经验按怪物等级指数成长（mobXp，1.17 倍 / 级）。升级所需经验在 XP_KNEE 级以内和改版前一样（多项式），
  // 再往上改为和 mobXp 同样按 1.17 倍 / 级增长——「每升一级要杀多少只同级怪」从此不变，角色等级就跟着怪物等级走，
  // 不会像改版前那样越往后升得越快（改版前轮回层级 1 打完是 42 级、怪物才 29–32 级）。
  // 每层改成 5 个区域、+20 级之后曲线不用动：每个区域清一遍，清完时仍比该区最高的怪物高 3–4 级（层级 2 的末区碰到 60 级上限）。
  // 压级：角色比怪物高出 XP_OVER 级以上，每多 1 级经验 × XP_FALL（最低 XP_FLOOR），反复刷低等级区域收益递减；
  // 越级：怪物比角色高出 XP_UNDER 级以上的部分不再多给。
  G.XP_KNEE = 16;
  G.XP_OVER = 3;
  G.XP_FALL = 0.72;
  G.XP_FLOOR = 0.02;
  G.XP_UNDER = 8;
  const xpPoly = (G.xpNeedOld = (l) => Math.round(40 + 30 * Math.pow(l, 1.5))); // 改版前的升级所需经验（读旧存档时换算经验条用）
  G.xpNeed = (l) => (l <= G.XP_KNEE ? xpPoly(l) : Math.round(xpPoly(G.XP_KNEE) * Math.pow(1.17, l - G.XP_KNEE)));
  G.mobXp = (l) => 10 * Math.pow(1.17, l - 1);
  // 等级差带来的经验倍率（d = 角色等级 − 怪物等级）
  G.xpLevelK = (d) => (d > G.XP_OVER ? Math.max(G.XP_FLOOR, Math.pow(G.XP_FALL, d - G.XP_OVER)) : 1);
  // 击杀一个敌人（{ level, isBoss, elite, def }）在角色 charLvl 级时得到的经验
  G.killXp = function (e, charLvl) {
    // xpW：异兆里的怪自带的经验权重（匣卫 1.5、游荡者 / 残影 4，乘在 def.xp 上）；xpK：再乘的倍率（层级 0 的异兆 ×0.5）
    const w = e.xpW ? ((e.def && e.def.xp) || 1) * e.xpW : e.isBoss ? 20 : ((e.def && e.def.xp) || 1) * (e.elite ? 3 : e.horde ? G.BALANCE.mobXp * (e.hordeK || 1) : 1); // horde：区域刷的普通怪（见 G.BALANCE）
    return G.mobXp(Math.min(e.level, charLvl + G.XP_UNDER)) * w * G.xpLevelK(charLvl - e.level) * (e.xpK === undefined ? 1 : e.xpK);
  };

  // ---------- 渊印（区域词缀，轮回层级 ≥ 1） ----------
  // 进区前三选一（浅印 / 深印 / 烬印）外加素印；每枚印 2–4 条印纹。w：权重，一枚印的生效权重 W 每点给数量 / 稀有度 / 经验
  // （G.SEAL.perW，各有上限 cap）；dmgK：这条印纹对「玩家每秒受到的伤害」的估算倍率，只用来算危险预算，不进战斗公式。
  // dmgK 按 D3 的清图 bot 实测校过（层级 1，单条印纹的 3 s 受伤峰值 ÷ 素印，只往上调、不往下调）：设计稿的估算里
  // 厚躯 1.0 → 1.15、领群 1.1 → 1.2、殁爆 1.08 → 1.15、疾躁 / 焚染 1.12 → 1.2、群首 1.05 → 1.1、警觉 1.05 → 1.08、回生 1.0 → 1.03
  // side：mob 怪物侧 / player 玩家侧；glyph：HUD 小签上的单字；need：技能栏上没有这类技能时这条的权重按 0 算（面板写「对你无效」）；
  // rage：同一枚印里这一组至多 2 条；p：效果的数值（game.js / enemies.js 的「渊印」各处读这里）
  G.SEAL_MODS = {
    // 焚染 / 霜染 / 雷染：怪物每一击另带 frac 倍伤害的该元素伤害（吃抗性）；元素取本区元素以外的一种，存在印纹的 el 上
    tint: { name: '染', side: 'mob', w: 1, dmgK: 1.2, p: { frac: 0.3 } },
    haste: { name: '疾躁', glyph: G.T('躁', 'seal'), side: 'mob', w: 2, dmgK: 1.2, rage: true, p: { speed: 0.2, cd: 0.15 } }, // 起手和预警时长不变
    elites: { name: '群首', glyph: G.T('首', 'seal'), side: 'mob', w: 2, dmgK: 1.1, p: { chance: 0.7, cap: 8 } }, // 关键路径房间精英几率 45% → chance，全区上限 6 → cap
    // 殁爆：普通怪死后 delay 秒在尸体处炸开（半径 r，伤害 = 它一击的 k 倍），精英用 eDelay / eR；场上最多 max 个；
    // gap 秒内只伤玩家一次（一群怪同时死、几个圈叠在脚下时只算一下，不会一口气打空）
    burst: { name: '殁爆', glyph: G.T('殁', 'seal'), side: 'mob', w: 2, dmgK: 1.15, p: { delay: 0.9, r: 1.8, eDelay: 1.1, eR: 2.6, k: 0.7, max: 8, gap: 0.35 } },
    ailRes: { name: '坚蜕', glyph: G.T('蜕', 'seal'), side: 'mob', w: 2, dmgK: 1.0, p: { th: 1.6, chillCap: 0.7, dur: 0.75 } }, // 首领只吃异常阈值
    // 领群：每群一只领群者，r 米内同群的怪伤害 +dmg、受到的伤害 −dr；领群者经验 × xp
    aura: { name: '领群', glyph: G.T('领', 'seal'), side: 'mob', w: 2, dmgK: 1.2, p: { r: 6, dmg: 0.2, dr: 0.15, xp: 2 } },
    tough: { name: '厚躯', glyph: G.T('厚', 'seal'), side: 'mob', w: 2, dmgK: 1.15, p: { hp: 0.35, boss: 0.2 } },
    fierce: { name: '凶戾', glyph: G.T('戾', 'seal'), side: 'mob', w: 2, dmgK: 1.2, rage: true, p: { dmg: 0.2, boss: 0.15 } },
    volley: { name: '连发', glyph: G.T('连', 'seal'), side: 'mob', w: 1, dmgK: 1.05, p: { n: 2, spread: 14, speed: 0.15 } }, // spread：两发的夹角（度）
    mend: { name: '回生', glyph: G.T('生', 'seal'), side: 'mob', w: 1, dmgK: 1.03, p: { idle: 3, rate: 0.02, boss: 0.005 } },
    alert: { name: '警觉', glyph: G.T('觉', 'seal'), side: 'mob', w: 2, dmgK: 1.08, p: { wake: 16, call: 1.5 } },
    frenzy: { name: '濒狂', glyph: G.T('狂', 'seal'), side: 'mob', w: 1, dmgK: 1.05, rage: true, p: { th: 0.3, speed: 0.3, dmg: 0.15 } },
    escort: { name: '侍从', glyph: G.T('从', 'seal'), side: 'mob', w: 2, dmgK: 1.08, p: { n: 2, at: 0.5 } },
    cinder: { name: '余烬地', glyph: G.T('烬', 'seal'), side: 'mob', w: 1, dmgK: 1.03, p: { chance: 0.25, t: 3, r: 1.4, max: 6 } },
    drain: { name: '枯竭', glyph: G.T('竭', 'seal'), side: 'player', w: 2, dmgK: 1.0, p: { regen: 0.4, flask: 0.3 } },
    gloom: { name: '幽晦', glyph: G.T('晦', 'seal'), side: 'player', w: 1, dmgK: 1.0, p: { near: 17, far: 38, lamp: 12, tag: 18 } },
    wane: { name: '蚀环', glyph: G.T('蚀', 'seal'), side: 'player', w: 2, dmgK: 1.0, need: 'aura', p: { eff: 0.3, reserve: 10 } },
    sluggish: { name: '迟滞', glyph: G.T('滞', 'seal'), side: 'player', w: 2, dmgK: 1.05, p: { cd: 0.25, roll: 0.25 } },
    frail: { name: '裂御', glyph: G.T('裂', 'seal'), side: 'player', w: 2, dmgK: 1.12, p: { res: 20 } },
    lonely: { name: '孤影', glyph: G.T('孤', 'seal'), side: 'player', w: 1, dmgK: 1.0, need: 'summon', p: { life: 0.35, dmg: 0.1 } },
  };
  G.SEAL_MOD_IDS = Object.keys(G.SEAL_MODS);
  // 群首在这几个区的全区精英上限（风险 1）：烬渊深处、坠星裂谷的混战离 135 个 draw 只差几个，多 2 只精英会超，这里只多 1 只
  G.SEAL_ELITE_CAP = { abyss: 7, rift: 7 };
  G.SEAL_TINT = { fire: { name: '焚染', glyph: G.T('焚', 'seal') }, cold: { name: '霜染', glyph: G.T('霜', 'seal') }, light: { name: '雷染', glyph: G.T('雷', 'seal') } };
  // perW：每点权重给的物品数量 / 稀有度 / 经验（%），cap 是上限；lieW：「烈印」的门槛（生效 W ≥ lieW）。
  // tiers：轮回层级 1 / 2 / ≥3 各一档。n 每枚印的条数，W[0..2] 浅印 / 深印 / 烬印的权重区间，budget 危险预算（dmgK 乘积上限），
  // minN3：烬印至少几条。烛芯的几率按档位，见 G.FRAG_DROP.bySeal
  G.SEAL = {
    perW: { qty: 5, rar: 6, xp: 4 },
    cap: { qty: 45, rar: 60, xp: 35 },
    lieW: 6,
    grades: ['浅印', '深印', '烬印'],
    tiers: [
      { n: [2, 3], W: [[2, 3], [4, 5], [6, 7]], budget: 1.25, minN3: 0 },
      { n: [2, 4], W: [[2, 3], [4, 6], [7, 9]], budget: 1.35, minN3: 0 },
      { n: [3, 4], W: [[3, 4], [5, 7], [8, 10]], budget: 1.45, minN3: 3 },
    ],
  };
  G.sealTierDef = (tier) => G.SEAL.tiers[G.clamp((tier | 0) - 1, 0, G.SEAL.tiers.length - 1)];

  // ---------- 异兆（随机遭遇，D4） ----------
  // 每次进区掷一次（不存档，读档重进跟着重掷）。t0Chance：层级 0 出 1 个的几率（只从 w[0] > 0 的 5 种低风险里挑）【需拍板 §13-3，单一常量】；
  // second：层级 ≥ 1 一定出 1 个，再多 1 个（不重复）的几率。reveal：走到这么近或进了那个房间，小地图上的灰色六边形换成这一种的图样；
  // lazy：走到这么近或进了那个房间才建道具、刷怪（懒生成：进区时 state.enemies 不变）。gap / startGap / chestGap / doorGap：选址的间距（异兆之间、
  // 离起点、离宝箱、离场地门）；warn：刷怪前的环形预警秒数；t0Xp：层级 0 异兆里的怪经验倍率
  G.ENC = { t0Chance: 0.4, second: 0.4, reveal: 24, lazy: 28, gap: 25, startGap: 12, chestGap: 8, doorGap: 18, warn: 0.8, t0Xp: 0.5 };
  // 8 种异兆。w：[层级 0, 层级 ≥ 1] 的权重；site：点位类型（core 大房间中心 / side 死路旁支 / nook 偏离主线的空地 / patrol 巡逻段）；
  // frag：成功时掉哪种烛芯（层级 ≥ 2）；relic：成功时掷哪件渊契（G.RELIC_BY_ENC 的键，层级 ≥ 1）；p：机制数值；rew：奖励
  //   rew.elite 按精英掉落表掷几次、rar 那几次的稀有度倍率、spark 另给多少火星（base，按异兆等级涨）、rare 另给几件必定稀有、magic 另给几件至少魔法（稀有度 × magicRar）、gem 另给 1 颗技能宝石或辅助
  G.ENCOUNTERS = {
    // 守隙：房间清空后张开裂隙，走进 r 的圈开始坚守 hold 秒；离圈超过 grace 秒计时每秒倒退 back；退回 0 后 failT 秒内没回圈（或倒下）算失败。
    // 波次在坚守计时的 waves 秒刷出 n 只本区轻怪，最后一波另加精英（层级 1 为 elite[0]、≥ 2 为 elite[1]）；刷怪点 pts 个，在 ring 环上；同场 ≤ cap，超了排队，场上 ≤ resume 再刷
    guard: {
      name: '守隙', site: 'core', w: [0, 18], frag: 'rift', relic: 'guard',
      p: { r: 5, hold: 30, grace: 5, back: 0.5, failT: 6, waves: [0, 8, 16, 24], n: [4, 5, 6, 6], elite: [1, 2], ring: [9, 12], pts: 3, cap: 8, resume: 4 },
      rew: { elite: 2, rare: 1, spark: 14 },
      desc: '清空房间后裂隙张开：站在圈里坚守 30 秒，挡住四波怪物。',
    },
    // 缚匣：走到 touch 以内或点击，锁链崩开，n 个锚点各刷 1 只匣卫（生命 = 普通怪 × hp、伤害 × dmg、经验权重 xpW）；time 秒内全杀是解缚，否则残缚
    box: {
      name: '缚匣', site: 'nook', w: [25, 14], frag: 'box', relic: 'box',
      p: { touch: 1.4, n: 3, hp: 2.2, dmg: 1.15, xpW: 1.5, time: 25, anchor: 3 },
      rew: { elite: 2, rar: 2, spark: 7 }, rewFail: { elite: 1 },
      desc: '锁链宝箱：打开后 25 秒内打倒三只匣卫，才能拿到全部奖励。',
    },
    wanderer: {
      name: '游荡者', site: 'patrol', w: [15, 16], frag: 'vow', relic: 'wanderer',
      rew: { magic: 1, magicRar: 9, spark: 14 }, // loot-trim：3 件 × 3 → 1 件 × 9（稀有 72 %）
      desc: '带名号的精英，在两个房间之间游荡，每个都有自己的招。',
    },
    // 祈坛：走到 touch 以内自动激活（不用按键）；near 以内开始「感应」（坛顶的光变亮、地上现出触发圈）
    shrine: {
      name: '祈坛', site: 'nook', w: [30, 10], p: { touch: 2.2, near: 4.4 },
      desc: '走近自动激活，随机获得一种增益。',
    },
    // 试锋：跨过旁支门口的符文开始，time 秒内打完 n 三波（最后一波含 elite 只精英）；离开小室超过 leave 秒算弃权；剩 good 秒以上是「上」
    trial: {
      name: '试锋', site: 'side', w: [0, 12], frag: 'box', relic: 'trial',
      p: { time: 45, n: [5, 6, 6], elite: 2, leave: 4, good: 15, door: 3, rune: 1.6 },
      rew: { rare: 1, spark: 21, gem: 1 }, rewMid: { rare: 1, spark: 14 }, rewFail: { spark: 7 }, // loot-trim：上 2 件稀有 → 1 件（上比中多火星和宝石）
      desc: '跨过符文开始限时试炼，剩余时间越多奖励越好。',
    },
    trader: {
      name: '拾烬客', site: 'nook', w: [20, 8], p: { touch: 3.5 },
      desc: '用火星买货架上的东西，也收你用不上的装备。',
    },
    // 残影：房间清空后浮现本区首领的残影。等级 = 房间等级 + lv，生命 = 首领 × hp，只用前 pats 种招式，不狂暴、拴在房间里；经验权重 xpW
    echo: {
      name: '残影', site: 'core', w: [0, 10], relic: 'echo',
      p: { lv: 2, hp: 0.35, pats: 2, xpW: 4 },
      rew: { rare: 1, spark: 21 }, // loot-trim：去掉另给的 1 件随机物品
      desc: '清空房间后，房间中间会出现本区首领的残影。',
    },
    // 落烬：房间清空后摸一下中心的烬核开始。time 秒内每 every 秒落一团余烬（预警 r、warn 秒，落点在 area 内随机，aim 的几率瞄着玩家），
    // 打玩家 hitK 倍本区小怪一击、打怪 × mobK；同时 ≤ max 个预警。n 块烬晶立在 ring 环上（生命 = 本级游魂 × hp），全部打碎就成功
    ember: {
      name: '落烬', site: 'core', w: [10, 12], frag: 'box', relic: 'ember',
      p: { touch: 1.4, time: 25, every: 0.6, r: 2.0, warn: 1.1, area: 10, aim: 0.4, hitK: 0.5, mobK: 3, max: 3, n: 4, ring: [6, 8], hp: 3 },
      rew: { elite: 2, rar: 1.5, spark: 7 },
      desc: '清空房间后触碰中心的烬核：25 秒内打碎四块烬晶。',
    },
    // 铁匠（forge-wander）：跟他说过话（save.smith）以后才会掷到（之前权重按 0 算，掷异兆的随机数和以前一样，见 game.js G.encW）；余烛殿里没有异兆。
    // F 说话：打招呼、说一句（G.STORY.smith.wander），然后打开铁匠页，这一次进区免费改 free 次（不存档，换区作废）；刻式照常收火星。放在最后：前 8 种的掷法不变
    smith: {
      name: '铁匠', site: 'nook', w: [12, 9], p: { touch: 3.5, free: 1 },
      desc: '路上碰到铁匠：免费改一次装备。',
    },
  };
  G.ENC_IDS = Object.keys(G.ENCOUNTERS);
  // 游荡者：本区最结实的那种怪（按 types 的顺序在区域怪物表里找），体型 × size，生命 = 精英 × hp，伤害 × dmg（同精英），架势 = 精英 × poise，
  // 经验权重 xpW（精英是 3），巡逻速度 × speed。名字「称号·名」，名从 names 里取两个字拼
  G.WANDERER = {
    types: ['brute', 'stoneguard', 'glasscrab', 'charger', 'husk'], size: 1.4, hp: 1.6, dmg: 1.3, poise: 1.5, xpW: 4, speed: 0.6,
    names: '戈烬岚朔砾霾溟烛骸刃翳殁苍蚀魇棘', // 名字的单字表：英文不整表换，按同样的下标取 rules.wanderer 的音节（G.wandererName）
    titles: {
      // 拖链者：每 every 秒甩一次钩链（长 len、宽 w 的长条预警 warn 秒），打中把玩家往它那边拽 pull 米（拽到 sdAt < stop 就停），附带 dmg 倍伤害
      chain: { name: G.T('拖链者'), every: 6, len: 11, w: 1.4, warn: 0.85, pull: 4, stop: 0.6, dmg: 0.6 },
      // 灰誓者：生命降到 at 各立 n 根图腾（生命 = 普通怪 × hp）；有图腾立着时它受到的伤害 −dr，每秒回 regen
      oath: { name: G.T('灰誓者'), at: [0.75, 0.4], n: 2, hp: 1.2, dr: 0.4, regen: 0.01, ring: 4 },
      // 镜影客：生命降到 at 各分出 1 个分身（hp 倍最大生命、dmg 倍伤害，不会再分），本体死了分身一起散
      mirror: { name: G.T('镜影客'), at: [0.6, 0.3], hp: 0.3, dmg: 0.6 },
      // 拖烬者：移动时每 every 秒留一块燃烧地面（r、t 秒，最多 max 块）；生命降到 at 时一圈 ring 个圆形预警（rr、warn 秒，伤害 burst 倍）
      cinder: { name: G.T('拖烬者'), every: 0.5, r: 1.2, t: 4, max: 10, at: 0.5, ring: 8, rr: 2, rd: 4.5, warn: 1.0, burst: 0.6 },
    },
  };
  G.WANDERER_TITLES = Object.keys(G.WANDERER.titles);
  // 祈坛的四种增益：dur 秒；stats 加进 computeStats（moveSpeed / speed / lessTaken / costReduce 都是现成的属性，encCdr 是技能冷却缩短 %）；
  // noKb：不会被击退；loot：期间击杀的物品掉落几率和火星 × loot（宝石不算）
  // 游荡者的名字：名号 + 两个单字（zh）；英文取同样的两个下标，从英文表 rules.wanderer 的音节里拼（下标由 game.js 掷，两种语言一样多的随机数）
  G.wandererName = function (title, a, b) {
    const N = G.WANDERER.names, syl = (G.i18n && G.i18n.rules && G.i18n.rules.wanderer) || null;
    return syl ? title + ' ' + syl[a % syl.length] + syl[b % syl.length].toLowerCase() : title + '·' + N[a] + N[b];
  };

  G.SHRINE_BUFFS = {
    gale: { name: '疾风', dur: 45, color: '#9fe7ff', stats: { moveSpeed: 25, speed: 15 }, desc: '移动速度 +25%，攻击 / 施法速度 +15%' },
    ward: { name: '坚壁', dur: 45, color: '#ffd28a', stats: { lessTaken: 25 }, noKb: true, desc: '受到的伤害 −25%，不会被击退' },
    bounty: { name: '丰饶', dur: 60, color: '#ffe36a', loot: 1.5, desc: '物品掉落几率、火星 ×1.5（宝石不算）' },
    surge: { name: '渊涌', dur: 30, color: '#d9a0ff', stats: { encCdr: 40, costReduce: 50 }, desc: '技能冷却 −40%，技能消耗 −50%' },
  };
  G.SHRINE_IDS = Object.keys(G.SHRINE_BUFFS);
  // 烛芯：熄烛者（D5）的开启材料，层级 ≥ minTier 才掉，按种类计数存档（save.frags，0–max）。没有保底：
  // 每个合格机会（区域首领 / 守隙 / 游荡者 / 缚匣 / 试锋 / 落烬）按这次进区择的印掷一次，bySeal[seal.g] 是浅印 / 深印 / 烬印，
  // 素印（没有印，包括读档 / 跳过择印进来的）用 plain。几率见 G.fragChance
  G.FRAGS = {
    seal: { name: '印烛芯', color: '#f0a6d8', src: '击杀区域首领' },
    rift: { name: '隙烛芯', color: '#b48cff', src: '守隙成功' },
    vow: { name: '誓烛芯', color: '#ffae5c', src: '击杀游荡者' },
    box: { name: '匣烛芯', color: '#ffd96a', src: '缚匣限时内打完、试锋「中」以上、落烬成功' },
  };
  G.FRAG_IDS = Object.keys(G.FRAGS);
  G.FRAG_DROP = { minTier: 2, max: 99, bySeal: [0.4, 0.7, 1.0], plain: 0.4 };
  G.fragChance = (seal, tier) => {
    const D = G.FRAG_DROP;
    if (!((tier | 0) >= D.minTier)) return 0;
    return seal ? D.bySeal[G.clamp(seal.g | 0, 0, D.bySeal.length - 1)] : D.plain;
  };
  // 拾烬客的货架（进店时掷一次）：items 件当前物品等级的装备（至少 1 件稀有），1 颗技能宝石或辅助；价格按 price（火星 base，按拾烬客所在地点的等级涨，四舍五入到 5）；
  // swap：任意 swap 个烛芯换 1 个指定种类（层级 ≥ fragTier，不要钱）；渊契（层级 ≥ 2，几率和开关见 G.RELIC_DROP.trader）
  G.TRADER = {
    items: 3, fragTier: 2, swap: 2,
    price: { rare: 40, magic: 10, gem: 10, relic: 300 },
  };
  // 拾烬客「碰运气」（trader-gamble）：挑一个部位（武器按本职业的武器类型），付火星，拿一件拾烬客所在地点物品等级的随机装备。
  // odds：普通 / 魔法 / 稀有的几率（不出烬铸 / 渊契）；price：第一次的价（火星 base，同货架）；同一个拾烬客每碰一次，价格 × (1 + step × 已碰次数)，四舍五入到 5。
  // 涨价记在这次遭遇的拾烬客身上（enc.gk，不存档），换一个拾烬客从原价起
  G.GAMBLE = {
    odds: [0.2, 0.55, 0.25],
    price: 15,
    step: 0.25,
  };

  // ---------- 职业（class-d2）----------
  // 五个职业，14 种武器每种只归一个职业（G.WTYPE_CLS 由下表推出来）。save.cls 没有或不认识时一切照职业之前的规则：
  // 不限武器、不限技能、掉落权重不变（测试 harness、bench、旧代码写回的存档都走这条路，Math.random 的调用次数也不变）。
  // start：新角色的起手武器类型和起手技能；node：白送的起步天赋（不花天赋点），name 是这个职业给它起的名字；
  // tags：选择页上的玩法标签；line：一句话；skLine：起手技能一句话
  // class-quickwins：play 怎么打（选择页每张卡都显示的一行）；diff 上手难度 1 易 / 2 中 / 3 难；rNote 按住 Alt 里讲 R 怎么来
  G.CLASS_IDS = ['guard', 'hunt', 'star', 'lamp', 'forge'];
  G.CLASSES = {
    guard: {
      name: '烬卫', color: '#e2705a', tags: ['近战'], weapons: ['blade', 'hammer', 'katana'],
      line: '心口的火烧得最旺，站在最前面，替后面的人挡住灰。',
      start: { type: 'blade', skill: 'rend' }, skLine: '交叉两刀，让敌人流血',
      play: '贴身砍，冷却好了放范围技清一片。血厚，最好上手。', diff: 1, rNote: 'R 冷却好了就能放。',
      node: { id: 'sm0', name: '烬卫 · 不熄', note: '烬卫的起步天赋：最大生命更高。' },
    },
    hunt: {
      name: '夜猎', color: '#7ed67a', tags: ['近战', '远程'], weapons: ['daggers', 'huntbow', 'emberbow'],
      line: '灰把天遮住以后，在暗处和冰泥里追猎游魂，靠一双快手活下来。',
      start: { type: 'huntbow', skill: 'blade' }, skLine: '掷出旋转利刃，穿透 2 个敌人',
      play: '双匕闪进闪出打暴击；拿弓就站远，攒满专注放 R。', diff: 3, rNote: '双匕的 R 走冷却；弓的 R 要先攒满专注（命中时上涨）。',
      node: { id: 'dm0', name: '夜猎 · 快手', note: '夜猎的起步天赋：出手更快。' },
    },
    star: {
      name: '引星人', color: '#6fb2ff', tags: ['法术', '远程'], weapons: ['staff', 'runebow', 'eagle'],
      line: '盯着天上的裂缝，借坠下来的星火烧敌人。',
      start: { type: 'staff', skill: 'ember' }, skLine: '掷出火团，命中后小范围爆炸',
      play: '站远放法术，大冷却技砸一片。魔力要省着用。', diff: 2, rNote: '长杖的 R 走冷却；两把弓的 R 要先攒满专注（命中时上涨）。',
      node: { id: 'im0', name: '引星人 · 望天', note: '引星人的起步天赋：最大魔力更高。' },
    },
    lamp: {
      name: '掌灯人', color: '#4fe3c8', tags: ['召唤', '法术'], weapons: ['banner', 'wand', 'lantern'],
      line: '把自己的余烬分给倒下的骸骨，让它们站起来替你打。',
      start: { type: 'banner', skill: 'thrall' }, skLine: '召唤骸骨剑士替你打',
      play: '召唤物顶在前面打，你在后面补伤害、给它们加成。', diff: 1, rNote: 'R 冷却好了就能放。',
      node: { id: 'mm0', name: '掌灯人 · 分烬', note: '掌灯人的起步天赋：召唤物伤害更高。' },
    },
    forge: {
      name: '炉匠', color: '#ffb35a', tags: ['枪械', '远程'], weapons: ['gatling', 'flamer', 'revolver'],
      line: '把首领剩下的火塞进枪膛，一发接一发地打出去。',
      start: { type: 'gatling', skill: 'snare' }, skLine: '射一枚绊雷钉在地上，敌人走近就炸', // class-quickwins：散钉 → 绊雷（散钉开局比按住机炮少一半伤害；只管新角色）
      play: '按住右键一直开火，热度满了按 R；绊雷铺在面前挡近身。', diff: 2, rNote: 'R 要先攒满热度（开火时上涨），满了才能放。',
      node: { id: 'sm0', name: '炉匠 · 铁膂', note: '炉匠的起步天赋：最大生命更高。' },
    },
  };
  // ---------- 职业被动 + 角色技（ult-slice）----------
  // 每个职业一串按角色等级解锁的被动（lv），全由 save.level 推出来，存档里不记（升级时界面层弹一条解锁提示）。
  // 被动改规则、只在机制里带数值；数值在各自的常量表里（G.ASH、G.PIERCE、G.ULT），钩子在 game.js 的「职业被动」一节。
  // ult: true 的那一条是角色技（9 级）：解锁后才有烬魄量表和 V 键。别的职业的被动、角色技以后往这张表里加
  //   name 名字 / line 一句话（先说做什么 + 数字）/ alt 按住 Alt 的细节
  G.CLASS_PASSIVES = {
    guard: [
      { id: 'ash', lv: 1, name: '承灰', line: '挨打叠余火（最多 5 层），连招终结技每层 +10% 伤害', alt: '每次受到伤害叠 1 层，8 秒没挨打清空。终结技打出后清空。打中破绽中的敌人时，普攻也算终结技（破甲）。' },
      { id: 'pierce', lv: 4, name: '破甲', line: '终结技削架势 +40%；打破绽中的敌人，普攻也算终结技', alt: '算终结技的普攻也吃承灰的余火加成，打出后同样清空余火。' },
      { id: 'ult', lv: 9, name: '焚心断', ult: true, line: '烬魄满时按 V：冲斩 6 米再回身砸地，约合 24 秒普攻的伤害', alt: '3 秒内打完，削掉架势上限的 60%。目标正处于破绽时变成终式：伤害 ×1.25，打完直接处决，返还 30 点烬魄。余火越多，砸地的火圈越大（4 → 6 米）。' },
      // guard-passives：不倒 / 回炉 / 炽身 / 焚心断强化，数值在 G.GUARD；句子里的数字由下面按表填，别手写
      { id: 'unbowed', lv: 15, name: '不倒', line: '', alt: '' },
      { id: 'reforge', lv: 24, name: '回炉', line: '', alt: '' },
      { id: 'blaze', lv: 35, name: '炽身', line: '', alt: '' },
      { id: 'ult2', lv: 50, name: '焚心断强化', line: '', alt: '' },
    ],
    // hunter-kit：夜猎「猎印」（标记、背刺、翻滚换暴击），数值在 G.HUNT / G.ULT.hunt
    hunt: [
      { id: 'mark', lv: 1, name: '猎印', line: '先手一击给敌人留下猎印 6 秒：打它暴击率 +25%，它死了印跳给 6 米内最近的敌人', alt: '3 秒没被你打过的敌人，挨的第一下算先手。同一时间只有 1 个猎印（群猎：3 个）。印每跳一次，烬魄 +2。' },
      { id: 'lean', lv: 4, name: '借势', line: '翻滚后 1.2 秒内，下一击必定暴击', alt: '这一下打中的敌人都算暴击。' },
      { id: 'ult', lv: 9, name: '千影猎杀', ult: true, line: '烬魄满时按 V：在 10 米内的敌人之间连闪 8 刀，刀刀暴击', alt: '最多 8 个目标，8 刀分给它们，每个都吃满一份；带猎印的多挨一刀。连闪时无敌。削掉架势上限的 60%。有破绽中的目标时变成终式：伤害 ×1.25，打完直接处决，返还 30 点烬魄。10 米内没有敌人时放不出来。' },
      { id: 'far', lv: 15, name: '远近', line: '弓：打 8 米外的敌人伤害 +20%。双匕：从背后打伤害 +30%', alt: '影步连斩每一刀都闪到敌人背后。' },
      { id: 'harvest', lv: 24, name: '收割', line: '打死带猎印的敌人回 15 魔力；是精英时翻滚冷却立刻转好、专注 +20', alt: '首领也算精英。' },
      { id: 'pack', lv: 35, name: '群猎', line: '同时最多 3 个猎印' },
      { id: 'ult2', lv: 50, name: '千影强化', line: '千影猎杀打完，给周围所有敌人打上猎印', alt: '20 米内的敌人都算，不受群猎的上限。' },
    ],
    // gunner-ult：炉匠「枪械超载」，数值在 G.ULT.forge；forge-passives：稳膛 / 憋火 / 余热 / 弹药匠 / 熔流，数值在 G.FORGE。
    // 句子里的数字都由下面按表填，别手写
    forge: [
      { id: 'steady', lv: 1, name: '稳膛', line: '', alt: '' },
      { id: 'vent', lv: 4, name: '憋火', line: '', alt: '' },
      { id: 'ult', lv: 9, name: '枪械超载', ult: true, line: '', alt: '' },
      { id: 'residual', lv: 15, name: '余热', line: '', alt: '' },
      { id: 'armory', lv: 24, name: '弹药匠', line: '', alt: '' },
      { id: 'flow', lv: 35, name: '熔流', line: '', alt: '' },
      { id: 'ult2', lv: 50, name: '超载强化', line: '超载中放出武器技后，热度立刻回到一半', alt: '接着再放的是平常的武器技。' },
    ],
    // star-ult：引星人「天裂坠星」，数值在 G.ULT.star；句子里的数字由下面 starText 按表填，别手写
    // star-passives：星火 / 相激 / 星轨 / 满天 / 引星，数值在 G.STAR；句子里的数字由下面按表填，别手写
    star: [
      { id: 'spark', lv: 1, name: '星火', line: '', alt: '' },
      { id: 'clash', lv: 4, name: '相激', line: '', alt: '' },
      { id: 'ult', lv: 9, name: '天裂坠星', ult: true, line: '', alt: '' },
      { id: 'trail', lv: 15, name: '星轨', line: '', alt: '' },
      { id: 'sky', lv: 24, name: '满天', line: '', alt: '' },
      { id: 'pull', lv: 35, name: '引星', line: '', alt: '' },
      { id: 'ult2', lv: 50, name: '天裂强化', line: '', alt: '' },
    ],
    // lamp-ult：掌灯人「万灯归魂」，数值在 G.ULT.lamp；lamp-passives：灯下 / 续烬 / 引魂 / 共燃 / 长夜，数值在 G.LAMP。
    // 句子里的数字都由下面按表填，别手写
    lamp: [
      { id: 'lit', lv: 1, name: '灯下', line: '', alt: '' },
      { id: 'wick', lv: 4, name: '续烬', line: '', alt: '' },
      { id: 'ult', lv: 9, name: '万灯归魂', ult: true, line: '', alt: '' },
      { id: 'soul', lv: 15, name: '引魂', line: '', alt: '' },
      { id: 'coburn', lv: 24, name: '共燃', line: '', alt: '' },
      { id: 'night', lv: 35, name: '长夜', line: '', alt: '' },
      { id: 'ult2', lv: 50, name: '万灯强化', line: '', alt: '' },
    ],
  };
  // 夜猎（hunter-kit）：
  //   mark 猎印：fresh 秒没被你打过算先手，dur 印留多久，crit 打带印的暴击率 +%，jump 死后跳多远，cap 同时几个（群猎 capPack）；strongR 千影强化打印的半径
  //   lean 借势：翻滚后多少秒内下一击必暴；far 远近：弓 d 米外 +bow，双匕背后（敌人朝向两侧 arc 弧度以外）+back；harvest 收割：魔力 / 专注
  G.HUNT = {
    mark: { fresh: 3, dur: 6, crit: 25, jump: 6, cap: 1, capPack: 3, strongR: 20 },
    lean: { t: 1.2 },
    far: { d: 8, bow: 0.2, back: 0.3, arc: 1.75 },
    harvest: { mana: 15, focus: 20 },
    // 夜猎用绊雷（缺口 #9，规则 (a)）：伤害 ×dmg（只做控场，炉匠不变）；炸到的敌人灌 chill 的冰缓（保持 3 秒，喂冰弓连跳的 +15%）
    // 怪群里的秒伤是台阶式的（一炸能不能清掉一群）：0.43–0.48 都是不带绊雷那套的 1.23 倍，0.40 是 1.16 倍；冰缓本身不改秒伤（hunter-kit 实验）
    snare: { dmg: 0.4, chill: 0.12 },
  };
  // 炉匠（forge-passives）：
  //   steady 稳膛：放宝石技能时机炮枪管照转、放完再留 keep 秒；热度的回落计时停住（原来的 class-quickwins 速赢 Q2，没有职业的测试角色照旧生效）
  //   vent 憋火：热度满着还在开火（距上一次涨热度不到 idle 秒；放宝石技能不算停火）时每秒 +1 层，最多 max 层（满层 = 过热）。
  //     每层普攻伤害 +per，放武器技时每层 +rPer，放完清空；开火期间每秒烧掉 burn 的最大生命，烧到 floor 就停（层数照攒）；停火 clear 秒清空。
  //     枪械超载期间停住：不叠层、不灼烧、不加伤害，层数留着；超载里的武器技不吃加成，放完照样清空
  //   residual 余热：放完武器技热度留 keep；这一招打中第 n 个不同的敌人时补到 many。和超载强化（G.ULT.forge.refill）取高的那个
  //   armory 弹药匠：装填不占技能栏，单独一个装填槽（就是存档里原来的 save.imbue）
  //   flow 熔流：过热时机炮 / 左轮的普攻子弹多穿 pierce 个，喷枪火舌长 range
  G.FORGE = {
    steady: { keep: 0.25 },
    vent: { idle: 0.5, max: 5, per: 0.08, rPer: 0.1, burn: 0.02, floor: 0.3, clear: 2 },
    residual: { keep: 25, many: 50, n: 5 },
    flow: { pierce: 1, range: 0.3 },
  };
  // 承灰：余火层数
  G.ASH = { max: 5, keep: 8, per: 0.1 };
  // 烬卫（guard-passives）：
  //   unbowed 不倒：受到致命伤害时留 life 点生命再回复 heal% 最大生命，之后 dur 秒受到的伤害 −less%，余火叠满；cd 秒一次（模拟时间，倒下重生 / 换区清零，首领转阶段不清）
  //   reforge 回炉：处决时余火叠满，烬魄 +gauge（受放完角色技后的冷静期限制：终式自己接的处决不另加）
  //   blaze 炽身：余火满层时，地形减速（走和翻滚）不生效；出招 / 施法时走速至少 ×move；普通小怪打中不再后仰（精英、游荡者、首领照旧，钩链和引力井照样拽）
  //   ult2 焚心断强化：焚心断打完后 dur 秒内，终结技一律按满层余火算伤害
  G.GUARD = {
    unbowed: { life: 1, heal: 25, dur: 2, less: 60, cd: 60 },
    reforge: { gauge: 15 },
    blaze: { move: 0.6 },
    ult2: { dur: 6 },
  };
  // 引星人（star-passives）：
  //   spark 星火：你亲手每施法 every 次（满天：sky 次），这一次额外在目标处（准星 snap 米内最近的、看得见的敌人，否则准星，离你最远 range 米）落下一颗小坠星：
  //     fall 秒后落地，半径 r 米，伤害 = 普攻一下的平均伤害 × mult（吸到的那个目标；半径里的其他敌人再 × splash；普通小怪再 × mob）；元素按 els 轮流（每颗换一种），照常灌异常值。
  //     施法 = 天裂强化那套：普攻、射击、宝石技能、武器技；光环、召唤不算；放下雷塔算一次，塔劈的雷不算
  //   clash 相激：你（含雷塔）的一击带着元素 B 打中一个元素 A（A ≠ B，火 / 冰 / 雷）异常值 ≥ gate 的敌人：
  //     额外一下 B 元素的伤害 = 普攻一下的平均伤害 × (base + per × (a + b))，a、b 是这一击之后两条异常值；之后两条都清零。只对精英、游荡者、首领（普通小怪不相激，异常照旧）。
  //     同一个敌人 cd 秒一次，所有敌人合起来 gap 秒一次；异常触发的伤害（爆燃、电弧、流血……）不算；已经冻住 / 感电的状态不动。
  //     相激给烬魄 +G.ULT.gain.act，每 actCd 秒最多一次
  //   trail 星轨：星火的坠星落地留下 dur 秒星轨（半径 r 米）；你的法术投射物（带法术标签的；射击的箭、召唤物的不算）穿过它多连锁 chain 次，
  //     每个投射物一次
  //   pull 引星：星火的坠星落地时，r 米内的普通小怪（不含精英、游荡者、首领）往落点拉 d 米（走渊陷的牵引：体型大的拉得近，撞墙即停），
  //     之后 hold 秒不被击退（同一下施法的灵弹紧跟着落地炸开，不然又推出去了）；坠星本身不推人
  G.STAR = {
    spark: { every: 4, sky: 3, mult: 1.5, splash: 0.5, mob: 0.25, r: 2, fall: 0.3, snap: 3, range: 14, els: ['fire', 'cold', 'light'] },
    clash: { gate: 0.25, base: 1, per: 2, cd: 1, gap: 0.5, actCd: 8 },
    trail: { dur: 3, r: 2, chain: 1 },
    pull: { r: 2, d: 0.6, hold: 0.3 },
  };
  // 破甲：终结技削架势倍率
  G.PIERCE = { poise: 1.4 };
  // 烬魄量表与角色技（DESIGN §5.2）
  //   gain：造成伤害每秒最多 dmg（首领 boss）；打死 kill / 精英 elite；每损失 1% 最大生命 hurt（烬卫 ×hurtK）；处决 exec；职业动作 act
  //   carry：每次进区域最多带进去的量；lock：放完后这么多秒不加量表
  //   sec：伤害 = 普攻秒伤 × sec；dur：打完用的时间；poise：削架势上限的比例
  //   终式（目标在破绽中）：伤害照常吃破绽的 ×1.25（G.POISE.taken），打完直接处决；refund：终式返还；dash：冲斩距离；slam：砸地半径（按余火 0 → 满 插值）
  //   parts：伤害分成几段：冲斩、砸地、火圈余烧（每跳）× burnN 跳
  G.ULT = {
    max: 100, carry: 50, lock: 3,
    // hunter-kit 量表一轮（campaign bot，前后对比见 hunter-kit 报告）：清怪约 35–45 秒满一次（原来 20–30 秒，处决占三成多），首领战放 2–3 次（原来最多 1 次）。
    //   打首领单独一条：每 1% 首领生命 dmgK × bossK（约每打掉 28% 满一次，和打得快慢无关），每秒最多 boss，不占普通的 dmg 份额
    gain: { dmg: 0.95, boss: 10, dmgK: 0.4, bossK: 9, kill: 0.55, elite: 5, hurt: 0.4, hurtK: 2, hurtCap: 0.6, exec: 10, act: 2 }, // hurtCap：挨打每秒最多加多少（烬卫 × hurtK），硬扛不能刷满
    guard: {
      id: 'fenxin', name: '焚心断', color: '#e2705a', sec: 24, dur: 3, poise: 0.6, refund: 30,
      dash: 6, width: 2.4, slam: [4, 6], parts: { dash: 0.35, slam: 0.45, burn: 0.05 }, burnN: 4,
      // 动作时间轴（秒）：冲斩出手 / 砸地落下 / 动作结束（之后火圈接着烧到 dur）
      t: { dash: 0.28, slam: 0.86, end: 1.2 },
    },
    // 千影猎杀（夜猎）：range 米内（量到敌人边缘、看得见）最多 hops 个目标，hops 刀轮流分给它们；每个目标在它分到的刀里吃满一份 sec 秒普攻，
    // 刀刀暴击（倍率按平常的暴击率折算，所以暴击伤害越高越痛）；带猎印的多挨一刀（markCut 份）。
    // t：起手 lead 秒后第一闪，之后每 hop 秒一闪（穿过目标 cut 秒，穿到身后那一刻出刀），最后一刀前多停 fin 秒，出刀后 end 秒收势。
    // hunt-ult-fx：0.2 → 0.11 秒一刀，整套 1.9 → 1.2 秒；伤害、刀数、暴击都不变，只是打得更密
    hunt: {
      id: 'qianying', name: '千影猎杀', color: '#7ed67a', sec: 17, dur: 1.2, poise: 0.6, refund: 30,
      range: 10, hops: 8, markCut: 0.25, width: 1.2, pose: 'ult_pose_hunt',
      t: { lead: 0.1, hop: 0.11, cut: 0.05, fin: 0.07, end: 0.22 },
    },
    // 枪械超载（炉匠）：不是一下打完的大招，是 dur 秒的强化状态（P.overload，见 game.js 的「枪械超载」一节）。放的那一刻热度直接满，期间不掉；
    //   普攻按手里的枪变强，照常走动、翻滚、放宝石技能。武器技 R 也变强，放出去超载就结束；一直不放 R，到点自己结束（热度还是满的，接着能放平常的 R）。
    //   gun（普攻）：
    //     gatling 机炮：rate 射速倍率，light 每发附加这么多 % 的闪电伤害，arc 命中后跳向 r 米内另外 n 个敌人，mult 倍；转速直接拉满、不回落
    //     flamer 喷枪：more 伤害倍率，range 火舌长度（平常 5.5 米）；余烬跟着变强
    //     revolver 左轮：双持，more 伤害倍率，clip 两把枪一共几发，rate 射速倍率，pierce 多穿几个；每发必定暴击
    //   r（武器技，都按整招的伤害倍率 more 算在原来那一招上）：
    //     gatling 巨型炮台：一座，turret 覆盖原来的炮台参数；light 附加闪电；arc：每一跳从射线打中的目标向 r 米内另外 n 个敌人跳电弧，mult 倍
    //     flamer 蓝焰炎爆：radius 火浪、burn 火场半径
    //     revolver 双枪齐射（熔芯的乱射）：n 发在 n × gap 秒里全部打出去，每发必定暴击；splash 弹片的倍率（平常 0.45）
    //     deadeye 神射（普通左轮）：两把枪各打一发
    //   节奏和数值按「从按下 V 起 5 秒内的总伤害」对齐焚心断 + 旋风斩、千影 + 影步连斩（gunner-ult 实验）
    forge: {
      id: 'chaozai', name: '枪械超载', color: '#ffb35a', over: true, dur: 5, pose: 'ult_pose_forge',
      refill: 50, // 超载强化（ult2）：超载中放出武器技后热度回到多少（满 100）；回满的话 5 秒内能连放两次，比别的职业多出一截
      gun: {
        gatling: { rate: 1.5, light: 80, arc: { n: 3, r: 4, mult: 0.77 } },
        flamer: { more: 4.4, range: 8 },
        revolver: { more: 1.5, clip: 12, rate: 1.4, pierce: 3 },
      },
      r: {
        gatling: { more: 3.5, light: 40, turret: { n: 1, dur: 4, side: 2.2, back: 0.6, len: 16, width: 2, range: 16, turn: 4, y: 1.75 }, arc: { n: 2, r: 4.5, mult: 0.35 } },
        flamer: { more: 5, radius: 10.5, burn: 9.3 },
        revolver: { more: 3.3, n: 12, gap: 0.025, splash: 0.47 }, // 熔芯的乱射
        // class-wpn-fix：普通左轮的神射（按技能 id 查，先于 wtype）：两把枪各打一发 n 发、间隔 gap 秒，每发 × more（本来就必定暴击）
        deadeye: { more: 1.6, n: 2, gap: 0.12 },
      },
    },
    // 天裂坠星（引星人，star-ult）：在准星处（最远 range 米，撞墙截断）撕开天裂，fall 秒后一颗大星砸下，半径 radius 米内每个敌人都吃满一份；
    //   伤害 = 普攻秒伤 × sec × wk[武器]（长杖的普攻秒伤只有两把弓的六成，wk 把它拉到和别的职业角色技相当；parts：砸下 hit，之后每 burnT 秒烧一跳 burn × burnN 跳）；砸下时削掉架势上限的 poise，
    //   并把你加成最高的元素（火 / 冰 / 雷）的异常值直接灌满（火爆燃、冰冻结（首领重度冰缓）、雷感电；首领阈值照常变高，转阶段时灌不进去）。
    //   lock：放的时候抬手定住几秒（之后照常走动、施法，星照样落）；kb：砸下的击退（轻，砸中的留在落点里吃余烧）；finR：准星 finR 米内有破绽中、看得见的敌人时星落在它身上（终式）。
    //   small（天裂强化，ult2）：星落下后 dur 秒内，每次施法在目标处（准星 snap 米内最近的敌人，否则准星）再落一颗小星：
    //     fall 秒后落地，半径 r 米，伤害 = 普攻一下的平均伤害 × mult，元素同大星；两颗之间至少隔 gap 秒
    star: {
      id: 'tianlie', name: '天裂坠星', color: '#6fb2ff', star: true, pose: 'ult_pose_star', sec: 22, wk: { staff: 1.8 }, poise: 0.6, refund: 30,
      range: 14, radius: 5, fall: 0.55, lock: 0.35, kb: 0.6, finR: 6, parts: { hit: 0.8, burn: 0.05 }, burnN: 4, burnT: 1,
      small: { dur: 8, fall: 0.3, r: 2, mult: 0.35, gap: 0.3, snap: 3, range: 14 },
    },
  };
  // 万灯归魂（掌灯人，lamp-ult）：在身边半径 r 米点起 lamps 盏灯（低画质画一半），召出 n 位持灯英灵，各从一盏灯下冲向一个目标（charge），
  //   冲过的直线上的敌人都挨一下（mult 倍英灵一击，削掉架势上限的 poise，每个敌人一次），之后照召唤物的规矩作战，dur 秒后消散。
  //   落地再震一圈：半径 br 米内的敌人挨 burst 倍英灵一击（每个敌人一次）。
  //   现有的召唤物（不算英灵）回满血，狂热 frenzy.dur 秒（攻击、移动速度 +k）。
  //   英灵的数值走万魂降临那条英灵的路（G.skillCtx('soulhost')：等级 = 武器物品等级 × 0.75，吃召唤物伤害 / 生命 / 速度、继承、狂热；
  //   角色技没有宝石，不吃辅助），再按 spirit 的倍率改：dmg 伤害、life 生命、rate 出手间隔（秒）、dr 减伤、reach、cleave / arc 横斩、move 移速。不占任何召唤上限。
  //   终式：range 米内有破绽中的敌人（看得见）时，n 位英灵都冲它；冲完你直接处决它，返还 refund。
  //   t：cast 你的起手（期间不能动）；spawn 第一位英灵现身的时刻，gap 之后每位的间隔；rise 现身用时；之后冲锋 len 米以内、每秒 speed 米
  //   万灯强化（ult2）：dur 秒后英灵不消散，变成余灯英灵（伤害 × dim、不再狂热），直到下一次放角色技（换一批新的，所以最多 n 位）；倒下不补
  G.ULT.lamp = {
    id: 'wandeng', name: '万灯归魂', color: '#4fe3c8', lamp: true, dur: 6, r: 8, lamps: 12, n: 4, range: 10, pose: 'ult_pose_lamp',
    poise: 0.6, refund: 30, dim: 0.12, dimHit: { reach: 1.1, cleave: 3, arc: 170 }, // 余灯英灵：伤害 × dim、出手回到普通的一挥
    t: { cast: 0.55, spawn: 0.12, gap: 0.07, rise: 0.25 },
    charge: { len: 10, speed: 26, width: 1.6, mult: 3, past: 1.2, burst: 7, br: 3.2 },
    frenzy: { dur: 6, k: 0.35 },
    spirit: { dmg: 1.9, life: 1.75, rate: 0.55, dr: 30, reach: 2.0, cleave: 8, arc: 360, move: 9 },
  };
  // 掌灯人（lamp-passives）：
  //   lit 灯下：离你 r 米内的召唤物（持灯英灵、续火的骸骨也算）出手间隔按攻速 +haste 走（和提灯的小灯 / 灯海不叠加，取高的那个），受到的伤害 −less%
  //   wick 续烬：召唤物倒下（被替换、解散、到时消散的不算；持灯英灵、续火的骸骨不掉）时留下一截灯芯，留 dur 秒，地上最多 max 截（多了顶掉最早那截）。
  //     走到 pick 米内捡起：回 mana% 最大魔力，烬魄 +G.ULT.gain.act（掌灯人的职业动作），下一次召唤（手动或自动）不耗魔力
  //   soul 引魂：离你 r（= 灯下的半径）米内有敌人死去（谁打死的都算），魂火飞向生命比例最低、没满血的召唤物，回复它 heal% 最大生命（精英、游荡者、首领 elite%）
  //   coburn 共燃：你的普攻打中敌人时，灯下离这个敌人最近、还没攒着的一只召唤物攒 1 次：它的下一击（打中的第一个敌人）伤害 +more；keep 秒不出手就散掉；
  //     每 gap 秒最多点燃一只（一下打中好几个敌人也只算一次）
  //   night 长夜：灯下的半径 lit.r → r 米（引魂也按这个半径），灯下的召唤物受到的伤害再 −less%（和 lit.less 相加）。
  //     原先是「石誓守像 2 尊」：平衡实验里单独就让最强的掌灯人单体 +10%（预算 +5%），改成只管生存的这一条
  G.LAMP = {
    lit: { r: 6, haste: 0, less: 15 }, // haste：平衡实验里 +15% 让最强单体 +9%（预算 +5%），先关掉；代码和说明都按表走
    wick: { dur: 10, max: 4, pick: 1.2, mana: 5 },
    soul: { heal: 12, elite: 36 },
    coburn: { more: 0.25, keep: 4, gap: 0.2 },
    night: { r: 9, less: 10 },
  };
  {
    const U = G.ULT.lamp, L = G.CLASS_PASSIVES.lamp.filter((q) => q.id === 'ult' || q.id === 'ult2');
    L[0].line = G.TF('烬魄满时按 V：点起一圈灯，召出 {n} 位持灯英灵冲杀 {dur} 秒；现有召唤物回满血、狂热 {dur} 秒', { n: U.n, dur: U.dur });
    L[0].alt = G.TF('英灵按召唤物算伤害和生命，不占召唤上限。每位先冲一次，冲过的敌人都挨一下，落地再震一圈（{br} 米），削掉架势上限的 {p}%，再自己作战。{r} 米内有破绽中的敌人时，英灵一起冲它（终式）：伤害 ×1.25，冲完你直接处决它，返还 {rf} 点烬魄。狂热时召唤物攻击、移动速度 +{fk}%。', { p: Math.round(U.poise * 100), br: U.charge.br, r: U.range, rf: U.refund, fk: Math.round(U.frenzy.k * 100) });
    L[1].line = G.T('万灯归魂召出的英灵留下来，直到下一次放角色技');
    L[1].alt = G.TF('{dur} 秒后变成余灯英灵：伤害降到 {d}%，不再狂热，倒下不补。再放万灯归魂时换成新的一批。', { dur: U.dur, d: Math.round(U.dim * 100) });
  }
  // 掌灯人的五条被动（lamp-passives）：数字都从 G.LAMP / G.ULT 取
  {
    const M = G.LAMP, L = G.CLASS_PASSIVES.lamp, by = (id) => L.find((q) => q.id === id);
    const pc = (k) => Math.round(k * 100);
    if (M.lit.haste > 0) {
      by('lit').line = G.TF('离你 {r} 米内的召唤物攻速 +{h}%，受到的伤害 −{p}%', { r: M.lit.r, h: pc(M.lit.haste), p: M.lit.less });
      by('lit').alt = G.T('地上那圈虚线就是灯下。攻速和提灯的小灯、灯海不叠加，取高的那个；减伤照常叠加。持灯英灵和续火点燃的骸骨也算。');
    } else {
      by('lit').line = G.TF('离你 {r} 米内的召唤物受到的伤害 −{p}%', { r: M.lit.r, p: M.lit.less });
      by('lit').alt = G.T('地上那圈虚线就是灯下。和其他减伤照常叠加。持灯英灵和续火点燃的骸骨也算。');
    }
    by('wick').line = G.TF('召唤物倒下时留下一截灯芯，走过去捡起：回 {m}% 魔力，下一次召唤不耗魔力', { m: M.wick.mana });
    by('wick').alt = G.TF('灯芯留 {t} 秒，地上最多 {n} 截。捡起时烬魄 +{a}。自动召唤也算一次召唤。被替换、解散的召唤物不留灯芯，持灯英灵和续火的骸骨也不留。', { t: M.wick.dur, n: M.wick.max, a: G.ULT.gain.act });
    by('soul').line = G.TF('敌人死在灯下时，魂火飞向伤得最重的召唤物，回复它 {h}% 最大生命（精英、首领 {e}%）', { h: M.soul.heal, e: M.soul.elite });
    by('soul').alt = G.TF('谁打死的都算，只看敌人死的时候在不在灯下（{r} 米，长夜后 {r2} 米）。召唤物都满血时什么也不发生。游荡者按精英算。', { r: M.lit.r, r2: M.night.r });
    by('coburn').line = G.TF('普攻打中敌人时，灯下离它最近的一只召唤物下一击 +{m}%', { m: pc(M.coburn.more) });
    by('coburn').alt = G.TF('每只召唤物最多攒 1 次，{t} 秒内没出手就散掉。每 {g} 秒最多点燃一只，一下打中好几个敌人也只算一次。只加它下一下打中的第一个敌人。', { t: M.coburn.keep, g: M.coburn.gap });
    by('night').line = G.TF('灯下范围扩到 {r} 米，范围内的召唤物受到的伤害再 −{p}%', { r: M.night.r, p: M.night.less });
    by('night').alt = G.TF('和灯下的减伤相加，共 −{t}%。引魂也按 {r} 米算。', { t: M.lit.less + M.night.less, r: M.night.r });
  }
  // 枪械超载的说明：数字都从 G.ULT.forge 取
  {
    const U = G.ULT.forge, g = U.gun, r = U.r, L = G.CLASS_PASSIVES.forge, p = L.find((q) => q.id === 'ult');
    p.line = G.TF('烬魄满时按 V：热度立刻满，手里的枪强化 {dur} 秒。期间武器技也更强，但一放出去超载就结束，留到最后再放最划算', { dur: U.dur });
    p.alt = G.TF('机炮：射速 +{gr}%，不掉转速，子弹附加 {gl}% 闪电伤害，再跳向附近 {gn} 个敌人；武器技改放一座巨型炮台。喷枪：蓝火，伤害 +{fm}%，喷到 {fr} 米；焚天炎爆更大更痛。左轮：双持，{rc} 发装填一次，发发暴击，伤害 +{rm}%，每发多穿 {rp} 个敌人；神射两把枪各打一发（熔芯的乱射一口气打空两把枪）。', { gr: Math.round((g.gatling.rate - 1) * 100), gl: g.gatling.light, gn: g.gatling.arc.n, fm: Math.round((g.flamer.more - 1) * 100), fr: g.flamer.range, rc: g.revolver.clip, rm: Math.round((g.revolver.more - 1) * 100), rp: g.revolver.pierce });
  }
  // 炉匠的五条被动（forge-passives）：数字都从 G.FORGE / G.ULT.forge 取
  {
    const F = G.FORGE, V = F.vent, R = F.residual, U = G.ULT.forge, L = G.CLASS_PASSIVES.forge, by = (id) => L.find((q) => q.id === id);
    const pc = (k) => Math.round(k * 100);
    by('steady').line = G.T('放宝石技能时照样算在开火：机炮枪管不停转，热度不往下掉');
    by('steady').alt = G.TF('放完还有 {k} 秒接回右键，枪管转速和射速都接着来。', { k: F.steady.keep });
    by('vent').line = G.TF('热度满了接着开火：每秒 +1 层，每层普攻伤害 +{p}%（最多 {n} 层），但每秒烧掉 {b}% 最大生命。放武器技时每层 +{r}% 伤害', { p: pc(V.per), n: V.max, b: pc(V.burn), r: pc(V.rPer) });
    by('vent').alt = G.TF('满 {n} 层就是过热。灼烧到 {f}% 生命就停，层数照攒。放完武器技、停火 {c} 秒，层数清空；放宝石技能不算停火。枪械超载期间不叠层、不灼烧、不加伤害，层数留着；超载里的武器技不吃这份加成。过热时放武器技，烬魄 +{a}。', { n: V.max, f: pc(V.floor), c: V.clear, a: G.ULT.gain.act });
    by('residual').line = G.TF('放完武器技热度留 {k}%；这一招打中 {n} 个以上敌人时留 {m}%', { k: R.keep, n: R.n, m: R.many });
    by('residual').alt = G.TF('炮台、火场、连射打到的都算，同一个敌人只算一次。和超载强化不叠加，取高的那个（{u}%）。', { u: U.refill });
    by('armory').line = G.T('装填不再占技能栏：另给一个装填槽，只能放装填');
    by('armory').alt = G.T('技能页上武器技右边的那一格：把装填拖进去就装上，点一下卸下。原来放在技能栏上的装填挪进装填槽，装着的照样装着。');
    by('flow').line = G.TF('过热时机炮、左轮的子弹多穿 {p} 个敌人，喷枪火舌长 {r}%', { p: F.flow.pierce, r: pc(F.flow.range) });
    by('flow').alt = G.T('只管普攻。枪械超载期间憋火停着，熔流也不生效。');
  }
  // 烬卫的四条后续被动（guard-passives）：数字都从 G.GUARD / G.ASH / G.ULT 取
  {
    const D = G.GUARD, A = G.ASH, L = G.CLASS_PASSIVES.guard, by = (id) => L.find((q) => q.id === id);
    by('unbowed').line = G.TF('受到致命伤害时不倒下，回复 {h}% 生命，{d} 秒内受到的伤害 −{p}%（{cd} 秒一次）', { h: D.unbowed.heal, d: D.unbowed.dur, p: D.unbowed.less, cd: D.unbowed.cd });
    by('unbowed').alt = G.T('触发时余火叠满。地形、灼烧的伤害也算。冷却显示在状态栏上；倒下重生、换区域后冷却清零，首领转阶段不清。');
    by('reforge').line = G.TF('处决时余火叠满，烬魄 +{g}', { g: D.reforge.gauge });
    by('reforge').alt = G.T('和处决本来给的烬魄叠加。放完焚心断后的冷静期里不加烬魄（终式自己接的那一下处决只叠余火）。');
    by('blaze').line = G.TF('余火满 {n} 层时：地形不再减速，出招时走速至少 {m}%，普通小怪打中你不会后仰', { n: A.max, m: Math.round(D.blaze.move * 100) });
    by('blaze').alt = G.T('精英、游荡者和首领打中照样后仰；钩链和引力井照样能拽动你。打出终结技、余火清空后就没了。');
    by('ult2').line = G.TF('焚心断打完后 {d} 秒内，每一次终结技都按满层余火算（+{v}% 伤害）', { d: D.ult2.dur, v: Math.round(A.max * A.per * 100) });
    by('ult2').alt = G.T('身上实际的余火照常叠、照常清空。');
  }
  // 天裂坠星的说明：数字都从 G.ULT.star 取
  {
    const U = G.ULT.star, sm = U.small, L = G.CLASS_PASSIVES.star, p0 = L.find((q) => q.id === 'ult'), p1 = L.find((q) => q.id === 'ult2');
    p0.line = G.TF('烬魄满时按 V：天上砸下一颗星，半径 {r} 米，造成约 {sec} 秒普攻的伤害（长杖约 {ss} 秒），落点再烧 {burn} 秒', { r: U.radius, sec: U.sec, ss: Math.round(U.sec * U.wk.staff), burn: U.burnN * U.burnT });
    p0.alt = G.TF('星落在准星处。砸中的敌人直接灌满一种元素异常，取你火、冰、雷里加成最高的一种：火立刻爆燃，冰立刻冻结（首领改为重度冰缓），雷立刻感电。削掉架势上限的 {p}%。首领的异常阈值照常变高，转阶段时灌不进去。准星 {fin} 米内有破绽中的敌人时砸向它，变成终式：伤害 ×1.25，砸完直接处决，返还 {ref} 点烬魄。', { p: Math.round(U.poise * 100), fin: U.finR, ref: U.refund });
    p1.line = G.TF('大星落下后 {dur} 秒内，每次施法都在目标处再落一颗小星', { dur: sm.dur });
    p1.alt = G.TF('小星半径 {r} 米，伤害是普攻一下的 {m}%，元素和大星一样。普攻、射击也算施法；两颗小星至少隔 {gap} 秒。', { r: sm.r, m: Math.round(sm.mult * 100), gap: sm.gap });
  }
  // 引星人的五条被动（star-passives）：数字都从 G.STAR / G.ULT 取
  {
    const S = G.STAR, K = S.spark, C = S.clash, L = G.CLASS_PASSIVES.star, by = (id) => L.find((q) => q.id === id);
    by('spark').line = G.TF('每施法 {n} 次，那一次额外落下一颗小坠星，砸中目标造成普攻一下 {m}% 的伤害，周围 {r} 米内的敌人 {s}%', { n: K.every, r: K.r, m: Math.round(K.mult * 100), s: Math.round(K.mult * K.splash * 100) });
    by('spark').alt = G.TF('坠星落在目标身上（准星 {s} 米内最近的敌人）。打普通小怪伤害只有 {mb}%。元素按火、冰、雷轮流，照常灌异常值。普攻、射击、宝石技能、武器技都算施法；光环、召唤不算，放下雷塔算一次，塔劈的雷不算。', { s: K.snap, mb: Math.round(K.mob * 100) });
    by('clash').line = G.TF('对精英和首领：一种元素的异常值到 {g}% 时挨了另一种元素的一下，额外爆出一下伤害，两条异常值清零', { g: Math.round(C.gate * 100) });
    by('clash').alt = G.TF('伤害是普攻一下的 {b}–{x} 倍，两条异常值越满越高。游荡者也算，普通小怪不会相激。同一个敌人 {cd} 秒最多一次。雷塔打的也算，爆燃、电弧这些异常触发的不算；已经冻住、感电的照旧。相激时烬魄 +{a}（{ac} 秒最多一次）。', { b: C.base, x: C.base + 2 * C.per, cd: C.cd, a: G.ULT.gain.act, ac: C.actCd });
    by('trail').line = G.TF('星火的坠星落地留下 {d} 秒星轨，你的法术投射物穿过它多弹跳 {c} 次', { d: S.trail.dur, c: S.trail.chain });
    by('trail').alt = G.TF('星轨半径 {r} 米。弹向 8 米内另一个还没打过的敌人，附近没有就不弹。每个投射物只加一次；射击的箭、召唤物的投射物不算。', { r: S.trail.r });
    by('sky').line = G.TF('星火改为每施法 {n} 次落一颗坠星（原来 {o} 次）', { n: K.sky, o: K.every });
    by('sky').alt = '';
    by('pull').line = G.TF('星火的坠星把 {r} 米内的普通小怪往落点拉 {d} 米', { r: S.pull.r, d: S.pull.d });
    by('pull').alt = G.TF('拉进来的 {h} 秒内不会被击退。精英、游荡者和首领不拉；块头大的拉得近一些，撞墙就停。', { h: S.pull.hold });
  }
  // 一个职业到某个等级为止解锁了哪些被动（lvl 缺省取存档等级）
  G.clsPassives = function (cls, lvl) {
    const L = G.CLASS_PASSIVES[cls];
    if (!L) return [];
    const lv = lvl === undefined ? (G.save && G.save.level) || 1 : lvl;
    return L.filter((p) => p.lv <= lv);
  };

  // 武器类型的叫法（推荐理由、选择页用）
  G.WTYPE_LABEL ={ blade: '刃', hammer: '战锤', katana: '太刀', daggers: '双匕', huntbow: '追猎弓', emberbow: '冰弓', staff: '长杖', runebow: '符文弓', eagle: '鹰眼长弓', banner: '魂幡', wand: '短杖', lantern: '提灯', gatling: '机炮', flamer: '喷枪', revolver: '左轮' };
  G.wTypeLabel = (t) => G.WTYPE_LABEL[t] || '武器';
  G.WTYPE_CLS = {};
  for (const c of G.CLASS_IDS) for (const t of G.CLASSES[c].weapons) G.WTYPE_CLS[t] = c;
  // 技能宝石要什么武器（不写进 G.SKILLS：刻式会重拼那张表）。null = 通用（掷焰、光环等）。召唤（仆从 / 守像 / 祭司）只给掌灯人的法器（class-exclusive，2026-12-08 用户；之前 summon-casters 是给两个法系）；雷塔只给引星人（tower-star）。
  // 武器分组：melee 近战（刃 / 战锤 / 太刀 / 双匕）；heavy 重兵（刃 / 战锤 / 太刀，class-d2b2）；daggers 双匕（skill-rework）；bow 弓（四种弓）；hunt 猎弓（追猎弓 / 冰弓）；gun 枪（机炮 / 喷枪 / 左轮）；
  // focus 法器（长杖 / 短杖 / 魂幡 / 提灯 + 引星人的符文弓 / 鹰眼长弓）
  G.WGROUPS = {
    melee: ['blade', 'hammer', 'katana', 'daggers'],
    heavy: ['blade', 'hammer', 'katana'],
    daggers: ['daggers'],
    bow: ['huntbow', 'emberbow', 'eagle', 'runebow'],
    hunt: ['huntbow', 'emberbow'],
    gun: ['gatling', 'flamer', 'revolver'],
    focus: ['staff', 'wand', 'banner', 'lantern', 'runebow', 'eagle'],
    lamp: ['banner', 'wand', 'lantern'],
    star: ['staff', 'runebow', 'eagle'], // tower-star：引星人的武器（雷塔只给引星人）
  };
  // need：宝石 → 能用它的武器分组（满足其一即可）；name：悬停里「需要 X」的说法
  G.GEM_NEED = {
    whirl: 'heavy', rend: 'melee', blink: 'melee', shadestep: 'daggers', // skill-rework（2026-11-28 用户）：旋风斩不给双匕、影步连斩只给双匕
    blade: 'shot', nails: 'huntgun',
    imbue: 'gun', recoil: 'gun', // 装填（imbue；imbue-merge 起三个并成一个）只给枪（class-exclusive，2026-12-08 用户「改」：装填只留给炉匠；原来是枪 + 猎弓）/ 反冲弹（class-d2b1）
    snare: 'huntgun', brace: 'melee', scorch: 'heavy', heartfire: 'heavy', leapshot: 'hunt', // class-d2b2
    deathmark: 'hunter', // hunter-kit：索命印只给双匕和猎弓
    // class-exclusive（2026-12-08 用户「改」）：召唤（仆从 / 守像 / 祭司）只给掌灯人的法器。
    // tower-star（2026-12-12 用户「雷塔给引星人吧，不要给召唤了」）：雷塔不再是召唤物，只给引星人的武器（杖、符文弓、鹰眼长弓）
    thrall: 'lamp', colossus: 'lamp', pyre: 'lamp', arc: 'star',
    meteor: 'focus', frostline: 'focus', icefall: 'focus', discharge: 'focus', tether: 'focus', blackhole: 'focus', vortex: 'focus',
  };
  G.NEED_GROUPS = { gun: ['gun'], heavy: ['heavy'], daggers: ['daggers'], hunt: ['hunt'], melee: ['melee'], shot: ['melee', 'bow', 'gun'], huntgun: ['hunt', 'gun'], focus: ['focus'], lamp: ['lamp'], star: ['star'], hunter: ['daggers', 'hunt'] };
  G.NEED_NAME = { gun: '枪（机炮、喷枪、左轮）', heavy: '重兵（刃、战锤、太刀）', daggers: '双匕', hunt: '猎弓（追猎弓、冰弓）', melee: '近战武器', shot: '近战武器、弓或枪', huntgun: '猎弓或枪', focus: '法器（杖、魂幡、提灯、符文弓、鹰眼长弓）', lamp: '掌灯人的法器（魂幡、短杖、提灯）', star: '引星人的武器（杖、符文弓、鹰眼长弓）', hunter: '双匕或猎弓（追猎弓、冰弓）' };
  // 某种武器类型能不能放某个宝石
  G.typeFitsNeed = function (type, need) {
    if (!need) return true;
    if (!type) return false;
    for (const g of G.NEED_GROUPS[need] || []) if (G.WGROUPS[g].indexOf(type) >= 0) return true;
    return false;
  };
  // 某个职业能不能用某个宝石（它的武器里有一种合适就算）
  G.classCanUse = function (cls, id) {
    const C = G.CLASSES[cls];
    if (!C) return true;
    const need = G.GEM_NEED[id] || null;
    return C.weapons.some((t) => G.typeFitsNeed(t, need));
  };
  // 每个职业能用的技能宝石（武器技不算）
  G.classGems = (cls) => G.GEM_SKILLS.filter((id) => G.classCanUse(cls, id));
  // 能用这个宝石的职业（悬停里写「只有 X 能用」）
  G.gemOwners = (id) => G.CLASS_IDS.filter((c) => G.classCanUse(c, id));
  // 辅助宝石的随机掉落池（class-exclusive）：只对召唤物有用的辅助（req 只有 minion：驭灵 / 坚骨 / 群聚 / 狂怒）只掉给有召唤技能的职业（掌灯人）。
  // 没有职业时还是全部辅助，顺序不变（测试 harness、bench 的掉落序列和以前一样）
  G.supMinionOnly = (id) => !!(G.SUPPORTS[id] && G.SUPPORTS[id].req && G.SUPPORTS[id].req.length === 1 && G.SUPPORTS[id].req[0] === 'minion');
  G.classHasMinions = (cls) => G.classGems(cls).some((id) => G.SKILLS[id].tags.indexOf('minion') >= 0);
  G.supDropPool = (cls) => (G.CLASSES[cls] && !G.classHasMinions(cls) ? Object.keys(G.SUPPORTS).filter((id) => !G.supMinionOnly(id)) : Object.keys(G.SUPPORTS));
  // 随机掉落的技能宝石池（class-d2b1）：clsOnly 的宝石（特殊弹）只在有职业的存档里掉；没有职业时还是职业之前的 20 个，
  // 掉率也不变（G.gemDropK：有职业时乘 宝石总数 / 20，老宝石不变稀），测试 harness、bench 的掉落序列和以前一样
  G.GEM_DROP_BASE = 20;
  G.gemDropPool = (cls) => (G.CLASSES[cls] ? G.GEM_SKILLS : G.GEM_SKILLS.filter((id) => !G.SKILL_BASE[id].clsOnly));
  G.gemDropK = (cls) => (G.CLASSES[cls] ? G.GEM_SKILLS.length / G.GEM_DROP_BASE : 1);
  // 掉落加权：本职业武器占武器掉落的 CLASS_LOOT.weapon，本职业能用的技能宝石占 CLASS_LOOT.gem。
  // 武器的倍率 M 按现在各基底的 drop 权重算准（M = w/(1−w) × 别的基底权重和 ÷ 本职业权重和），还是一次 G.weighted
  G.CLASS_LOOT = { weapon: 0.65, gem: 0.75 };
  // 基底的随机掉落权重：有职业时有 dropCls 的按它（提灯：没有职业时 0、有职业时照常掉），其余按 drop（缺省 1）
  G.baseDropW = (b, cls) => (cls && b.dropCls !== undefined ? b.dropCls : b.drop === undefined ? 1 : b.drop);
  G.CLASS_WM = {};
  for (const c of G.CLASS_IDS) {
    let own = 0, other = 0;
    for (const b of G.BASES.weapon) {
      const w = G.baseDropW(b, c);
      if (G.WTYPE_CLS[b.type] === c) own += w;
      else other += w;
    }
    const k = G.CLASS_LOOT.weapon;
    G.CLASS_WM[c] = own > 0 ? ((k / (1 - k)) * other) / own : 1;
  }

  // ---------- 角色基础生命 / 魔力 ----------
  // LIFE_KNEE 级以内和改版前一样（每级 +12 生命、+6 魔力）；再往上每级多给 LIFE_LATE / MANA_LATE，
  // 跟上轮回层级里怪物伤害的成长
  G.LIFE_KNEE = 20; // 前四个区域打完大约 19–20 级：之前的生命 / 魔力曲线和改版前完全一样（第五区起开始多给）
  G.LIFE_LATE = 24;
  G.MANA_LATE = 4;
  G.baseLife = (l) => 100 + 12 * (l - 1) + G.LIFE_LATE * Math.max(0, l - G.LIFE_KNEE);
  G.baseMana = (l) => 60 + 6 * (l - 1) + G.MANA_LATE * Math.max(0, l - G.LIFE_KNEE);

  // ---------- 静态数据换成英文（lang-en；只有 en 时才有 walk）----------
  // 存档里认的物品名不换（基底名、词缀名、稀有名、改名前的旧名、烬铸 / 渊契名），显示时走 G.itemName
  if (G.i18n.walk) {
    const SAVE_NAMES = /^(BASES\.\w+\.\d+\.names|AFFIXES\.\d+\.label|AFFIX_BY_ID\.\w+\.label|RARE_A|RARE_B|RARE_B_OLD|BOW_OLD_NAMES|EMBERBOW_OLD_NAMES|UNIQUES\.\w+\.name|RELICS\.\w+\.name|i18n)(\.|$)/;
    G.i18n.walk(G, '', (p) => SAVE_NAMES.test(p));
  }
})();
