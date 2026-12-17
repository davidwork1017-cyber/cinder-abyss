'use strict';
// 状态栏（buff-bar）：玩家身上此刻有哪些光环、增益、层数、减益，还剩多久。
// 桌面排在技能栏正上方（增益靠左、减益靠右），触屏排在左上角区域名下面。悬停 / 点一下看说明。
//
// 加一个新状态：在这里（或者状态自己所在的文件里，等本文件载入之后）调一次 G.statusAdd({...})，别的都不用改：
//   id     唯一的名字
//   kind   'aura' 常驻 | 'buff' 有时限的增益 | 'stack' 攒层数 | 'debuff' 减益（红框，单独靠右）
//   icon   G.icons 的图标键（'sk-nova'、'st-slow'……）
//   color  图标底色和说明卡标题的颜色
//   name   名字（已经过 G.T 的文字；数据表里的名字载入时就换好了）
//   on()   此刻在不在身上
//   t()    还剩几秒（没有时限的不写）
//   dur()  总共几秒，倒计时条按它画（不写就按出现以来见过的最大值）
//   n() / max()  层数 / 层数上限（没有层数的不写；n() 是 0 时角标不出）
//   tag()  没有时限时条上写的字（不写是「常驻」）
//   desc() 说明：先写效果和数字。开着说明卡时每次刷新都会重算
// on / t / dur / n 每 0.2 秒读一次，只许读状态、返回数字或真假，不许改游戏状态、不许用 Math.random、也不要新建对象。
(function () {
  const G = window.G;
  const P = G.player;
  const LIST = (G.STATUS = []);
  const BY = {};
  const TICK = 200; // 毫秒：一秒刷 5 次
  const LOW = 3; // 最后几秒：闪、秒数带一位小数
  const LINGER = 1500; // 毫秒：全没了以后这一行再留一会儿，免得旁边的天赋提醒、提示跟着短增益跳来跳去
  // 一行最多几格，多出来的收进最后一格「+N」。zone：排在区域名下面时（触屏；矮窗口的桌面），窄手机再少一格，免得伸到中间的事件条下面；够宽的矮窗口（≥ 1240）放得下 8 格，碰不到首领条
  const CAP = { desk: 12, wide: 8, zone: 5, narrow: 4 };
  const SHORT = 760; // 桌面窗口矮于这么多：技能栏上面没有地方了（大字提示会被顶到角色身上），也排到区域名下面

  G.statusAdd = function (d) {
    if (BY[d.id]) return BY[d.id].d;
    const s = { d, on: false, seq: 0, top: 0, el: null, i: LIST.length, kt: -1, kf: -1, kn: -1, low: false, tag: '', tEl: null, fEl: null, nEl: null };
    BY[d.id] = s;
    LIST.push(s);
    return d;
  };
  const pct = (v) => Math.round(v * 10) / 10;

  // =====================================================================
  // 登记表
  // =====================================================================
  const SK = G.SKILLS;
  // 光环：原式是光环的，或者有一种刻式会变成光环的（护涡）。G.auraOn 管「在技能栏上、这会儿是光环、保留放得下」
  for (const id of Object.keys(SK)) {
    const V = G.VARIANTS[id];
    if (SK[id].kind !== 'aura' && !(V && Object.keys(V).some((k) => V[k].set && V[k].set.kind === 'aura'))) continue;
    G.statusAdd({
      id: 'aura-' + id, kind: 'aura', icon: 'sk-' + id, color: SK[id].color, sk: id,
      on: () => G.auraOn(id),
      desc: () => (id === 'blackflame' ? G.TF('你和召唤物的每一击额外造成 {v}% 混沌伤害', { v: pct(G.flamePct()) }) : id === 'nova' ? G.TF('每 {t} 秒冻伤身边 {r} 米内的敌人，累积冰霜异常值', { t: pct(SK.nova.time), r: pct(SK.nova.radius) }) : G.T('三团黑旋风绕着你转，绞伤贴身的敌人，吞掉敌方弹丸')) + G.TF('。保留 {v}% 魔力', { v: pct(G.auraReserve(id)) }),
    });
  }
  // 装填：开关，装着就一直在（G.imbueOn 同一时间只有一种）
  for (const id of Object.keys(SK)) {
    if (SK[id].kind !== 'imbue') continue;
    G.statusAdd({
      id: 'imbue-' + id, kind: 'aura', icon: 'sk-' + id, sk: id,
      get color() { return SK[id].color; }, // 装填的颜色跟着元素（刻式）走（imbue-merge）
      on: () => G.save.imbue === id && G.imbueOn() === id,
      desc: () => {
        const I = SK[id].imbue;
        return G.TF('子弹、钉子附带 {v}% {elem}伤害，异常值累积 +{a}%。保留 {r}% 魔力', { v: pct(I.add + I.addLv * ((G.skillLvl(id) || 1) - 1)), elem: G.TYPE_NAME[SK[id].elem], a: I.ailment || 0, r: pct(G.auraReserve(id)) });
      },
    });
  }
  // 磐垒：站在守像的护域里才有
  G.statusAdd({
    id: 'bastion', kind: 'aura', icon: 'sk-colossus', color: '#d2b47a', name: G.T('磐垒'),
    on: () => G.bastionK(P.x, P.z) < 1,
    tag: () => '−' + Math.round((1 - G.bastionK(P.x, P.z)) * 100) + '%',
    desc: () => G.TF('站在守像的护域里：受到的伤害 −{v}%', { v: Math.round((1 - G.bastionK(P.x, P.z)) * 100) }),
  });
  // 烬甲
  G.statusAdd({
    id: 'guard', kind: 'buff', icon: 'sk-brace', color: SK.brace.color, sk: 'brace',
    on: () => !!P.guard && P.guard.t > 0, t: () => P.guard.t, dur: () => P.guard.dur,
    desc: () => G.TF('受到的伤害 −{v}%', { v: P.guard.dr }) + (P.guard.mech === 'mend' ? G.TF('，每打中一下回 {v}% 最大生命', { v: SK.brace.guard.heal }) : P.guard.mech === 'burst' ? G.T('，结束时把挡下的伤害炸回身边') : ''),
  });
  // 心火（护火的层数写在角标上）
  G.statusAdd({
    id: 'heart', kind: 'buff', icon: 'sk-heartfire', color: SK.heartfire.color, sk: 'heartfire',
    on: () => !!P.heart && P.heart.t > 0, t: () => P.heart.t, dur: () => P.heart.dur,
    n: () => (P.heart.mech === 'ward' ? P.heart.ward : 0), max: () => (SK.heartfire.ward ? SK.heartfire.ward.max : 0),
    desc: () => {
      const H = P.heart, w = SK.heartfire.ward;
      if (H.mech === 'ward' && w) return G.TF('护火 {n} / {max} 层：受到的伤害 −{v}%，贴身的敌人每秒被灼烧', { n: H.ward, max: w.max, v: pct(H.ward * w.dr) });
      return G.TF('{v}% 物理伤害转成火焰，打死的敌人炸成一圈余烬', { v: H.conv });
    },
  });
  // 弓的专注技：每种一条（P.rbuff 同一时间只有一种）
  const RB = {
    volley: (B) => G.TF('每支箭分裂成 {n} 支追踪箭，每支 {v}% 伤害', { n: B.split, v: Math.round(B.mult * 100) }),
    pierceheart: () => G.T('每支箭必定暴击，贯穿所有敌人'),
    overflow: (B) => G.TF('箭带上元素，异常值累积 ×{v}，命中处再炸一圈', { v: B.ailment }),
    emberstorm: (B) => G.TF('每次射出 {n} 支寒冰箭，冰晶连跳 {k} 次', { n: B.fan, k: B.spark.n }),
  };
  for (const id of Object.keys(SK)) {
    if (SK[id].kind !== 'rbuff') continue;
    G.statusAdd({
      id: 'bow-' + id, kind: 'buff', icon: 'sk-' + id, color: SK[id].color, sk: id,
      on: () => !!P.rbuff && P.rbuff.id === id && P.rbuff.t > 0, t: () => P.rbuff.t, dur: () => P.rbuff.dur,
      desc: () => (RB[id] ? RB[id](SK[id].buff) : SK[id].desc),
    });
  }
  // 借火
  G.statusAdd({
    id: 'lend', kind: 'buff', icon: 'sk-lendfire', color: SK.lendfire.color, sk: 'lendfire',
    on: () => !!P.lend && P.lend.t > 0, t: () => P.lend.t, dur: () => P.lend.dur,
    desc: () => G.TF('你的火焰伤害 +{a}%，召唤物每一击附带 {b}% 火焰伤害，小灯灼烧 ×{c}', { a: P.lend.self, b: P.lend.fire, c: P.lend.burn }),
  });
  // 乱射
  G.statusAdd({
    id: 'wildfire', kind: 'buff', icon: 'sk-wildfire', color: SK.wildfire.color, sk: 'wildfire',
    on: () => !!P.rstate && P.rstate.t > 0 && !P.rstate.ov, t: () => P.rstate.t, dur: () => P.rstate.dur, // 超载里的双枪齐射 0.3 秒就打完，不单出一格
    desc: () => G.T('自动朝身边的敌人轮流扫射，可以照常走动'),
  });
  // 枪械超载（炉匠的角色技）：按手里的枪说强化了什么
  G.statusAdd({
    id: 'overload', kind: 'buff', icon: 'st-overload', color: G.ULT.forge.color, name: G.T(G.ULT.forge.name),
    on: () => !!P.overload, t: () => P.overload.t, dur: () => P.overload.dur,
    desc: () => {
      const U = G.ULT.forge, g = U.gun, w = G.rangedWeapon(), ty = w && w.type;
      const pc = (k) => Math.round((k - 1) * 100);
      const line = ty === 'gatling' ? G.TF('射速 +{r}%，不掉转速，子弹附加 {l}% 闪电伤害，再跳向附近 {n} 个敌人', { r: pc(g.gatling.rate), l: g.gatling.light, n: g.gatling.arc.n })
        : ty === 'flamer' ? G.TF('蓝火：伤害 +{m}%，喷到 {r} 米', { m: pc(g.flamer.more), r: g.flamer.range })
        : ty === 'revolver' ? G.TF('双持，发发暴击，伤害 +{m}%，每发多穿 {p} 个敌人', { m: pc(g.revolver.more), p: g.revolver.pierce })
        : G.T('手里的枪强化');
      return line + G.T('。热度不掉，放出武器技后超载结束');
    },
  });
  // 天裂强化（引星人角色技的 50 级强化）：大星落下后几秒内，每次施法都在目标处再落一颗小星
  G.statusAdd({
    id: 'starboost', kind: 'buff', icon: 'sk-meteor', color: G.ULT.star.color, name: G.T('天裂强化'),
    on: () => !!G.starBoost && G.starBoost() > 0, t: () => G.starBoost(), dur: () => G.ULT.star.small.dur,
    desc: () => G.TF('每次施法都在目标处再落一颗小星：半径 {r} 米，伤害是普攻一下的 {m}%', { r: G.ULT.star.small.r, m: Math.round(G.ULT.star.small.mult * 100) }),
  });
  // 星火（引星人，star-passives）：这一轮施法了几次；差一次时下一次施法落坠星
  G.statusAdd({
    id: 'starfire', kind: 'stack', icon: 'st-starfire', color: G.ULT.star.color, name: G.T('星火'),
    on: () => !!G.starSpark && !!G.starSpark() && G.starSpark().n > 0,
    n: () => G.starSpark().n, max: () => G.starSpark().every,
    desc: () => {
      const s = G.starSpark();
      return s.n >= s.every - 1 ? G.T('下一次施法落下一颗小坠星') : G.TF('再施法 {k} 次落下一颗小坠星', { k: s.every - s.n });
    },
  });
  // 万灯归魂（掌灯人的角色技，lamp-ult）：灯圈还亮着的几秒
  G.statusAdd({
    id: 'lampult', kind: 'buff', icon: 'st-lampult', color: G.ULT.lamp.color, name: G.T(G.ULT.lamp.name),
    on: () => !!G.lampUlt && G.lampUlt.on, t: () => Math.max(0, G.lampUlt.dur - G.lampUlt.t), dur: () => G.lampUlt.dur,
    desc: () => G.TF('{n} 位持灯英灵替你作战，灯熄了就消散', { n: G.ULT.lamp.n }) + (G.cpHas && G.cpHas('ult2') ? G.T('（万灯强化：留下来变成余灯英灵）') : ''),
  });
  // 召唤物狂热（魂潮 / 万魂降临）
  G.statusAdd({
    id: 'frenzy', kind: 'buff', icon: 'sk-soultide', color: SK.soultide.color, name: G.T('召唤物狂热'),
    on: () => G.minionFrenzyT() > 0 && G.state.minions.length > 0, t: () => G.minionFrenzyT(),
    desc: () => G.TF('召唤物的攻击与移动速度 +{v}%', { v: Math.round(G.minionFrenzyK() * 100) }),
  });
  // 祈坛的增益
  for (const id of G.SHRINE_IDS) {
    const B = G.SHRINE_BUFFS[id];
    G.statusAdd({
      id: 'shrine-' + id, kind: 'buff', icon: 'st-' + id, color: B.color, name: B.name,
      on: () => !!P.encBuff && P.encBuff.id === id, t: () => P.encBuff.t, dur: () => B.dur,
      desc: () => B.desc,
    });
  }
  // 职业被动：焚徒的承灰（余火）、夜猎的借势
  G.statusAdd({
    id: 'ash', kind: 'stack', icon: 'st-ash', color: '#ff8a4a', name: G.T('余火'),
    on: () => P.ash.n > 0 && G.cpHas('ash'), t: () => P.ash.t, dur: () => G.ASH.keep,
    n: () => P.ash.n, max: () => G.ASH.max,
    desc: () => G.TF('{n} / {max} 层：下一次终结技伤害 +{v}%。挨打叠层，{t} 秒没挨打就清空', { n: P.ash.n, max: G.ASH.max, v: Math.round(P.ash.n * G.ASH.per * 100), t: G.ASH.keep }),
  });
  // 烬卫（guard-passives）：炽身（余火满层，没有时限）、不倒的减伤窗口和冷却、焚心断强化的窗口
  const GU = () => G.GUARD;
  G.statusAdd({
    id: 'blaze', kind: 'buff', icon: 'st-blaze', color: '#ffa050', name: G.T('炽身'),
    on: () => !!G.guardBlaze && G.guardBlaze(), tag: () => G.T('满层'),
    desc: () => G.TF('地形不减速，出招时走速至少 {m}%，普通小怪打中不后仰。打出终结技、余火清空后结束', { m: Math.round(GU().blaze.move * 100) }),
  });
  G.statusAdd({
    id: 'unbowed', kind: 'buff', icon: 'st-unbowed', color: '#ffb070', name: G.T('不倒'),
    on: () => P.gd.ubT > 0, t: () => P.gd.ubT, dur: () => GU().unbowed.dur,
    desc: () => G.TF('受到的伤害 −{p}%', { p: GU().unbowed.less }),
  });
  G.statusAdd({
    id: 'unbowed-cd', kind: 'buff', icon: 'st-unbowed', color: '#8a7a70', name: G.T('不倒冷却'),
    on: () => P.gd.ubCd > 0 && !(P.gd.ubT > 0), t: () => P.gd.ubCd, dur: () => GU().unbowed.cd,
    desc: () => G.T('冷却中受到致命伤害会照常倒下'),
  });
  G.statusAdd({
    id: 'guard-ult2', kind: 'buff', icon: 'cp-guard_ult2', color: '#ff8a4a', name: G.T('焚心断强化'),
    on: () => P.gd.empT > 0, t: () => P.gd.empT, dur: () => GU().ult2.dur,
    desc: () => G.TF('终结技按满层余火算：伤害 +{v}%', { v: Math.round(G.ASH.max * G.ASH.per * 100) }),
  });
  // 掌灯人（lamp-passives）：续烬捡到的免费召唤（用掉为止，没有时限）、共燃攒着的召唤物数（n / 场上的召唤物）
  G.statusAdd({
    id: 'lamp-wick', kind: 'buff', icon: 'st-wick', color: '#ffc46a', name: G.T('续烬'),
    on: () => !!P.lp.free && G.cpHas('wick'), tag: () => G.T('免费'),
    desc: () => G.T('下一次召唤不耗魔力（手动或自动召唤都算）'),
  });
  G.statusAdd({
    id: 'lamp-coburn', kind: 'buff', icon: 'st-coburn', color: '#4fe3c8', name: G.T('共燃'),
    on: () => G.cpHas('coburn') && G.lampCbN() > 0, n: () => G.lampCbN(), max: () => G.state.minions.length,
    desc: () => G.TF('{n} 只召唤物攒着共燃：下一击 +{m}%', { n: G.lampCbN(), m: Math.round(G.LAMP.coburn.more * 100) }),
  });
  // 炉匠（forge-passives）：憋火的层数；满层是过热（熔流解锁后另有穿透 / 火舌加长）。超载期间停住，这一行跟着收起来
  const FV = () => G.FORGE.vent;
  G.statusAdd({
    id: 'vent', kind: 'stack', icon: 'st-vent', color: '#ff9a40', name: G.T('憋火'),
    on: () => P.vent.n > 0 && P.vent.n < FV().max && !P.overload && G.cpHas('vent'),
    n: () => P.vent.n, max: () => FV().max,
    desc: () => G.TF('{n} / {max} 层：普攻伤害 +{b}%，放武器技 +{r}%。每秒烧掉 {burn}% 最大生命（到 {f}% 停）', { n: P.vent.n, max: FV().max, b: Math.round(P.vent.n * FV().per * 100), r: Math.round(P.vent.n * FV().rPer * 100), burn: Math.round(FV().burn * 100), f: Math.round(FV().floor * 100) }),
  });
  G.statusAdd({
    id: 'overheat', kind: 'stack', icon: 'st-overheat', color: '#ff6a3a', name: G.T('过热'),
    on: () => P.vent.n >= FV().max && !P.overload && G.cpHas('vent'),
    n: () => P.vent.n, max: () => FV().max,
    desc: () => G.TF('普攻伤害 +{b}%，放武器技 +{r}%', { b: Math.round(FV().max * FV().per * 100), r: Math.round(FV().max * FV().rPer * 100) }) + (G.cpHas('flow') ? G.TF('；熔流：子弹多穿 {p} 个，喷枪火舌长 {g}%', { p: G.FORGE.flow.pierce, g: Math.round(G.FORGE.flow.range * 100) }) : '') + G.TF('。每秒烧掉 {burn}% 最大生命（到 {f}% 停）', { burn: Math.round(FV().burn * 100), f: Math.round(FV().floor * 100) }),
  });
  G.statusAdd({
    id: 'lean', kind: 'buff', icon: 'st-lean', color: '#9fdcb0', name: G.T('借势'),
    on: () => P.hm.lean > 0, t: () => P.hm.lean, dur: () => G.HUNT.lean.t,
    desc: () => G.T('下一击必定暴击'),
  });
  // 渊契：轮转、蓄潮
  const RQ = () => G.relicState;
  G.statusAdd({
    id: 'yuanlun', kind: 'stack', icon: 'it-rq-yuanlun', color: '#8ff0dc', name: G.T('轮转'),
    on: () => !!P.relic.yuanlun && RQ().lunN > 0, n: () => RQ().lunN, max: () => G.RELIC_MECH.yuanlun.max,
    desc: () => G.TF('{n} / {max} 层：轮着用不同的技能攒层，攒满后下一个技能伤害 ×{v}', { n: RQ().lunN, max: G.RELIC_MECH.yuanlun.max, v: 1 + G.RELIC_MECH.yuanlun.more }),
  });
  G.statusAdd({
    id: 'tide', kind: 'stack', icon: 'it-rq-nuchao', color: '#7fc4e8', name: G.T('蓄潮'),
    on: () => RQ().spin > 0, n: () => RQ().spin, max: () => (SK.whirl.tide ? SK.whirl.tide.max : 10),
    desc: () => G.TF('{n} / {max} 层：攒满或松手时卷起潮涌，层数越多越痛', { n: RQ().spin, max: SK.whirl.tide ? SK.whirl.tide.max : 10 }),
  });
  // 减益：踩着减速 / 灼烧的地面（离开就没了，没有时限）
  G.statusAdd({
    id: 'slow', kind: 'debuff', icon: 'st-slow', color: '#e0605a', name: G.T('减速'),
    on: () => (G.groundBad() & 1) !== 0,
    tag: () => '−' + Math.round((1 - G.TERRAIN.slow) * 100) + '%',
    desc: () => G.TF('踩着难走的地面：移动速度 −{v}%，翻滚也变短。走开就没了', { v: Math.round((1 - G.TERRAIN.slow) * 100) }),
  });
  G.statusAdd({
    id: 'burn', kind: 'debuff', icon: 'st-burn', color: '#e0605a', name: G.T('灼烧'),
    on: () => (G.groundBad() & 2) !== 0,
    tag: () => G.T('灼烧'),
    desc: () => G.TF('踩着烧着的地面：每 {t} 秒受一次火焰伤害。走开就没了', { t: G.TERRAIN.burnTick }),
  });

  // =====================================================================
  // 显示
  // =====================================================================
  const ui = { root: null, desk: null, zone: null, low: null, cap: 0, l: null, r: null, more: null, at: -1e9, off: -1e9, on: false, touch: null, n: 0, seq: 0, tip: '', show: [], moreN: -1 };
  const nameOf = (d) => {
    const s = d.sk && SK[d.sk];
    return d.name || (s ? s.name + (s.vname ? ' · ' + s.vname : '') : d.id);
  };
  const secs = (t) => (t < LOW ? (Math.ceil(t * 10 - 1e-6) / 10).toFixed(1) : String(Math.ceil(t - 1e-6)));
  const E = (tag, cls, p) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (p) p.appendChild(e);
    return e;
  };
  function tile(s) {
    const d = s.d, e = E('div', 'st ' + d.kind);
    e.dataset.tip = 'st:' + d.id;
    e.dataset.st = d.id;
    e.style.setProperty('--c', d.color);
    E('span', 'st-i', e).innerHTML = G.icons.html(d.icon);
    s.nEl = E('b', 'st-n', e);
    const bar = E('span', 'st-s', e);
    s.fEl = E('i', 'st-f', bar);
    s.tEl = E('span', 'st-t', bar);
    s.el = e;
  }
  // desk：桌面放在哪个元素前面（技能栏）；zone：触屏放进哪个盒子（区域名那一列）
  function init(desk, zone) {
    const r = (ui.root = E('div', ''));
    r.id = 'status-row';
    ui.l = E('div', 'st-l', r);
    ui.r = E('div', 'st-r', r);
    ui.more = E('div', 'st more');
    ui.more.dataset.tip = 'st:*';
    ui.desk = desk;
    ui.zone = zone;
    // 触屏：点一下出一张卡片，列出所有状态；再点一下或过 6 秒收起
    r.addEventListener('click', (e) => {
      if (!ui.touch) return;
      const open = r.classList.contains('open');
      clearTimeout(ui.shut);
      if (open) return close();
      const tl = e.target.closest('.st');
      if (!tl) return;
      r.dataset.tip = 'st:*';
      r.classList.add('open');
      document.documentElement.classList.add('st-tip');
      G.ui.tipAt(r);
      ui.shut = setTimeout(close, 6000);
    });
    document.addEventListener('touchstart', (e) => {
      if (r.classList.contains('open') && !r.contains(e.target)) close();
    }, { passive: true });
    place(false, false, CAP.desk);
  }
  function close() {
    clearTimeout(ui.shut);
    if (!ui.root.classList.contains('open')) return;
    ui.root.classList.remove('open');
    document.documentElement.classList.remove('st-tip');
    delete ui.root.dataset.tip;
    G.ui.hideTip();
  }
  // low：排在区域名下面
  function place(touch, low, cap) {
    if (ui.touch === touch && ui.low === low && ui.cap === cap) return;
    if (ui.touch !== null) close();
    ui.touch = touch;
    if (ui.low !== low) {
      ui.low = low;
      ui.root.classList.toggle('under', low);
      if (low) ui.zone.appendChild(ui.root);
      else ui.desk.parentNode.insertBefore(ui.root, ui.desk);
    }
    ui.cap = cap;
    ui.n = -1; // 一行放几格变了：重排
  }

  // 顺序：光环（按登记顺序）→ 增益 / 层数（先来的在左，新来的排最后；续时间不换位置）→ 减益（靠右）
  const rank = (s) => (s.d.kind === 'aura' ? 0 : s.d.kind === 'debuff' ? 2 : 1);
  const order = (a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.i - b.i : a.seq - b.seq);
  function layout() {
    const all = LIST.filter((s) => s.on).sort(order);
    const cap = ui.cap;
    let show = all;
    if (all.length > cap) {
      // 放不下：先收常驻的（它们不变），再收来得最早的增益；减益一定留着
      const drop = all.length - cap + 1;
      const hide = new Set(all.slice(0, drop));
      show = all.filter((s) => !hide.has(s));
    }
    const more = all.length - show.length;
    for (const s of show) {
      // 装填（G.VARIANT_O）：同一个状态换了元素，图标 / 颜色跟着换（重做这一格）
      const vk = s.d.sk && G.VARIANT_O[s.d.sk] ? SK[s.d.sk].variant || 'o' : '';
      if (s.el && vk !== (s.vk || '')) {
        if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
        s.el = null;
      }
      s.vk = vk;
      if (!s.el) tile(s);
    }
    const put = (host, els) => {
      for (let i = 0; i < els.length; i++) if (host.childNodes[i] !== els[i]) host.insertBefore(els[i], host.childNodes[i] || null);
      while (host.childNodes.length > els.length) host.removeChild(host.lastChild);
    };
    if (more !== ui.moreN) ui.more.textContent = '+' + (ui.moreN = more);
    const L = show.filter((s) => s.d.kind !== 'debuff').map((s) => s.el);
    if (more) L.unshift(ui.more);
    put(ui.l, L);
    put(ui.r, show.filter((s) => s.d.kind === 'debuff').map((s) => s.el));
    ui.show = show;
    ui.n = all.length;
  }
  // 一格的字：只在变了的时候写
  function paint(s) {
    const d = s.d;
    let f = 36;
    if (d.t) {
      const t = Math.max(0, d.t());
      const dur = d.dur ? d.dur() : (s.top = Math.max(s.top, t));
      f = Math.ceil(G.clamp(t / Math.max(0.01, dur), 0, 1) * 36);
      const kt = t < LOW ? 1e4 + Math.ceil(t * 10 - 1e-6) : Math.ceil(t - 1e-6);
      if (kt !== s.kt) {
        s.kt = kt;
        s.tEl.textContent = secs(t);
      }
      const low = t < LOW && dur > LOW + 1; // 本来就只有一两秒的不闪
      if (low !== s.low) s.el.classList.toggle('low', (s.low = low));
    }
    const n = d.n ? d.n() : 0;
    if (n !== s.kn) {
      s.kn = n;
      if (d.t) s.nEl.textContent = n ? String(n) : '';
      else if (d.n) s.tEl.textContent = n + '/' + d.max();
    }
    if (!d.t && d.n) f = Math.round((n / Math.max(1, d.max())) * 36);
    if (!d.t && !d.n) {
      const tag = d.tag ? d.tag() : G.T('常驻');
      if (tag !== s.tag) s.tEl.textContent = s.tag = tag;
    }
    if (f !== s.kf) {
      s.kf = f;
      s.fEl.style.transform = 'scaleX(' + (f / 36).toFixed(3) + ')';
    }
  }
  // 主循环每帧调（ui.js 的 update）：每 0.2 秒才真的看一遍。force：测试用，立刻看
  function tick(now, force) {
    if (!ui.root || (!force && now - ui.at < TICK)) return false;
    ui.at = now;
    const touch = !!(G.touch && G.touch.on), low = touch || G.viewH() < SHORT;
    place(touch, low, !low ? CAP.desk : touch ? (G.viewW() < 700 ? CAP.narrow : CAP.zone) : G.viewW() < 1240 ? CAP.zone : CAP.wide);
    const live = !P.dead && !!G.state.zone;
    let ch = ui.n < 0;
    for (let i = 0; i < LIST.length; i++) {
      const s = LIST[i], on = live && s.d.on();
      if (on && s.el && s.d.sk && G.VARIANT_O[s.d.sk] && (SK[s.d.sk].variant || 'o') !== (s.vk || '')) ch = true; // 装填换了元素：layout 里重做这一格
      if (on === s.on) continue;
      s.on = on;
      ch = true;
      s.top = 0;
      if (on) s.seq = ++ui.seq;
    }
    if (ch) layout();
    for (let i = 0; i < ui.show.length; i++) paint(ui.show[i]);
    if (ui.n > 0) ui.off = now;
    const on = ui.n > 0 || now - ui.off < LINGER;
    if (on !== ui.on) ui.root.classList.toggle('on', (ui.on = on));
    if (!ui.n || G.ui.isOpen()) close();
    return true;
  }

  // ---------- 说明卡 ----------
  const left = (d) => (d.t ? G.TF('剩 {t} 秒', { t: secs(Math.max(0, d.t())) }) : d.kind === 'debuff' ? G.T('减益') : d.kind === 'aura' ? G.T('常驻') : '');
  // id：某一个状态，或者 '*' = 全部（触屏点开的卡片、「+N」）
  function tipHtml(id) {
    if (id !== '*') {
      const s = BY[id];
      if (!s || !s.on || !s.d.on()) return '';
      const d = s.d, k = left(d);
      return '<div class="tcard st-card ' + d.kind + '" style="--c:' + d.color + '"><div class="stc-h"><b>' + nameOf(d) + '</b><span>' + k + '</span></div><div class="tc-desc">' + d.desc() + '</div></div>';
    }
    let h = '';
    const all = LIST.filter((x) => x.on && x.d.on()).sort(order);
    for (const s of all) {
      const d = s.d;
      h += '<div class="stc-r ' + d.kind + '" style="--c:' + d.color + '">' + G.icons.html(d.icon) + '<div><div class="stc-h"><b>' + nameOf(d) + '</b><span>' + left(d) + '</span></div><div class="stc-d">' + d.desc() + '</div></div></div>';
    }
    return h ? '<div class="tcard st-card all' + (all.length > 4 ? ' two' : '') + '">' + h + '</div>' : '';
  }

  G.status = {
    init,
    over: (t) => !!(ui.root && !ui.touch && t && t.nodeType === 1 && ui.root.contains(t)), // 桌面：鼠标在某一格上（准星照样画，按键照样出手）。触屏点格子是看列表，不算点画面
    tick,
    tipHtml,
    close,
    by: BY, // 测试用
    view: () => LIST.filter((s) => s.on).sort(order).map((s) => s.d.id), // 测试用：此刻在身上的，按显示顺序
    name: (id) => (BY[id] ? nameOf(BY[id].d) : ''),
  };
})();
