'use strict';
// 召唤物：烬骸仆从（快速近战，最多 3 具起）、石誓守像（缓慢、坚固、砸地 + 嘲讽，只有 1 尊）与焚骨祭司（后排施法，火弹炸怪群、攒满焰蓄放坠焰 / 灼链，2 位起）。
// 全自动：跟随玩家、自己挑目标，优先打玩家最近亲手打中的敌人（集火目标）；敌人也会转头打它们。
// 召唤物不进存档：读档后需要重新召唤（开着自动召唤的技能会自己补上，见 game.js 的 updateAutoSummon）。数值来自 G.skillCtx(技能).minion（宝石等级、召唤物属性、镶在技能上的辅助）
(function () {
  const G = window.G;
  const TAU = Math.PI * 2;
  const S = G.state;
  const P = G.player;

  const ALLY_HEX = (G.ALLY_HEX = 0x4fe3c8); // 友方召唤物统一的魂火青（与 world 的血条 / 地面圈、界面的 --ally 同色）
  const LEASH = 20; // 离玩家超过这么远：直接回到玩家身边重新现身
  // 寻敌（按种类，见 KIND 的 acq / chase，量到敌人边缘）：已经醒着的敌人（在打玩家或召唤物）离玩家 chase 以内都去打；
  // 还睡着的只认离玩家 acq 以内、和玩家之间没有墙挡着的（玩家自己也快走到了），召唤物不替你去远处拉怪。
  // 集火目标（玩家亲手打中的）放宽到 FOCUS_R。新种类没写 acq / chase 的用 ACQ / CHASE
  const ACQ = 13, CHASE = 17, FOCUS_R = 19;
  const NEAR_R = 20; // 每 NEAR_GAP 秒先筛一遍离玩家这么近的敌人（near），各只召唤物挑目标只看这一份，不再各自扫一遍全区的怪
  const NEAR_GAP = 0.1;
  const SEEK_GAP = 0.25; // 多久重新挑一次目标
  const REFRESH_GAP = 0.5; // 多久按当前属性 / 辅助刷新一次数值（生命上限、伤害、攻速）
  const STUCK_T = 1.5; // 想走却走不动这么久：跟随时直接回到玩家身边，追击时放弃这个目标
  const PLAYER_R = 0.5;

  // 各类召唤物的体型与动作节奏（秒，按 1 倍攻速）
  const KIND = {
    thrall: { r: 0.5, height: 1.85, rise: 0.7, atkDur: 0.5, atkHit: 0.22, name: G.T('烬骸仆从'), fallback: 'husk', acq: 13, chase: 17 },
    colossus: { r: 0.95, height: 3.0, rise: 1.0, atkDur: 1.0, atkHit: 0.55, tauntDur: 0.8, tauntHit: 0.35, name: G.T('石誓守像'), fallback: 'brute', acq: 13, chase: 17 },
    // 万魂降临的英灵（烬铸技）：借仆从的骨架，world 给它一身半透明的魂火躯壳，大一圈；有时限（m.expire），不占仆从的上限
    wraith: { r: 0.55, height: 2.4, rise: 0.4, atkDur: 0.42, atkHit: 0.19, name: G.T('万魂英灵'), fallback: 'husk', scale: 1.2, acq: 13, chase: 17 },
    // 万灯归魂的持灯英灵（掌灯人角色技，lamp-ult）：同一副仆从骨架，盾换成左手提的一盏灯，一身灯火金的半透明躯壳；不占任何上限，冲锋由 game.js 推（m.ext）
    lampspirit: { r: 0.55, height: 2.3, rise: 0.25, atkDur: 0.42, atkHit: 0.19, name: G.T('持灯英灵'), fallback: 'husk', scale: 1.15, acq: 13, chase: 17 },
    // 焚骨祭司：atk 掷一枚火弹；big 坠焰的起手（举杖召星），chan 灼链的引导（时长由技能数据定）。后排施法，寻敌范围大一些
    pyre: { r: 0.45, height: 2.1, rise: 0.8, atkDur: 0.62, atkHit: 0.36, bigDur: 0.9, bigHit: 0.55, name: G.T('焚骨祭司'), fallback: 'spitter', acq: 15, chase: 18 },
    // 雷塔（storm-tower）：施放放下的召唤物，不走动（刻式「浮塔」跟着你飘）。实体只拿来挂血条、受击、嘲讽这些召唤物的共用逻辑，
    // 身体不画（world 的 W.towerOn 在形状批 / 塔座的实例化网格里画），所以借守像的骨架、把网格藏起来。height：血条的高度
    tower: { r: 0.7, height: 2.5, rise: 0.45, name: G.T('雷塔'), fallback: 'brute', acq: 13, chase: 17 },
  };
  const blade = (m) => m.kind === 'thrall' || m.kind === 'wraith' || m.kind === 'lampspirit'; // 仆从与英灵：近战横斩
  const dodger = (m) => m.kind !== 'colossus'; // 仆从、英灵、祭司都会躲小怪的预警圈（守像太慢不躲）

  const list = S.minions;
  let markShown = null; // 当前头顶有集火标记的敌人
  let refreshT = 0;
  // 狂热（魂潮）：剩余秒数与攻击 / 移动速度的加成比例。期间出手间隔、攻击动作与移动都快 (1 + frenzyK) 倍
  let frenzyT = 0;
  let frenzyK = 0;
  const frenzyMul = () => (frenzyT > 0 ? 1 + frenzyK : 1);

  const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
  function turn(m, target, rate, dt) {
    let d = (target - m.ang) % TAU;
    if (d > Math.PI) d -= TAU;
    else if (d < -Math.PI) d += TAU;
    const k = rate * dt;
    m.ang += Math.abs(d) <= k ? d : Math.sign(d) * k;
  }

  // ---------- 模型（world 的召唤物骨架还没好时，先借小怪的骨架染成青色） ----------
  // bow：刻式「骸弓」的仆从换成持弓、背箭袋的那副骨架（world 的 thrallBow：同一副骷髅，剑盾换成弓）
  function makeEnt(kind, bow) {
    const W = G.world;
    if (kind === 'tower' && typeof W.makeTowerEnt === 'function') return W.makeTowerEnt();
    // 点缀色：英灵是烬铸的余烬橙，祭司的杖头 / 掌心 / 袍角是焚火橙，其余是魂火青
    if (typeof W.makeMinion === 'function') return W.makeMinion(kind === 'thrall' && bow ? 'thrallBow' : kind, kind === 'wraith' ? 0xffa050 : kind === 'pyre' ? 0xff8a3c : kind === 'lampspirit' ? 0x4fe3c8 : ALLY_HEX);
    return W.makeMob(KIND[kind].fallback, ALLY_HEX, false);
  }
  function riseFx(x, z, big) {
    const W = G.world;
    if (typeof W.summonFx === 'function') W.summonFx(x, z, !!big);
    else {
      W.ring(x, z, big ? 2.4 : 1.4, ALLY_HEX, 0.5);
      W.burst(x, 0.4, z, ALLY_HEX, big ? 26 : 14, big ? 5 : 3.5, 0.6);
    }
  }
  function startRise(m) {
    const k = KIND[m.kind];
    m.rising = m.riseMax = k.rise;
    m.state = 'idle';
    m.stateT = 0;
    m.strikeT = -1;
    m.target = null;
    m.moving = false;
    m.stuckT = 0;
    m.riseClip = G.world.play(m.ent, 'rise', { dur: k.rise });
    if (!m.riseClip) G.world.setEntScale(m.ent, 0.25 * (m.size || 1)); // 没有破土动作：从地里长出来
    else if (m.size) G.world.setEntScale(m.ent, m.size); // 体型倍率（召唤物数据里的 size，目前没有技能用到）
    G.world.setEnt(m.ent, m.x, m.z, m.ang);
    if (m.kind === 'wraith' && typeof G.world.champFx === 'function') G.world.champFx(m.x, m.z);
    else if (m.kind !== 'lampspirit') riseFx(m.x, m.z, m.kind === 'colossus'); // 持灯英灵的现身由 game.js 的 lampSpiritRise 画
  }

  // ---------- 落点 ----------
  const _spot = { x: 0, z: 0 };
  // 从玩家朝 (tx, tz) 方向、最远 range 处找一个可走的位置；整条线都不行就在玩家身边找
  function spotToward(tx, tz, range, pad) {
    const W = G.world;
    let dx = tx - P.x, dz = tz - P.z, d = Math.hypot(dx, dz);
    if (d > 1e-3) {
      dx /= d;
      dz /= d;
    } else {
      dx = Math.sin(P.face);
      dz = Math.cos(P.face);
      d = 1.5;
    }
    d = Math.min(d, range);
    while (d > 0.8) {
      const x = P.x + dx * d, z = P.z + dz * d;
      if (W.walkable(x, z, pad)) {
        _spot.x = x;
        _spot.z = z;
        return _spot;
      }
      d -= 0.4;
    }
    return spotNear(1.6, pad, Math.atan2(dx, dz));
  }
  // 玩家身边半径约 r 的一圈里找一个可走的位置（从 a0 方向开始转圈试）
  function spotNear(r, pad, a0) {
    const W = G.world;
    for (let ring = 0; ring < 3; ring++) {
      const rr = r * (1 - ring * 0.3);
      for (let i = 0; i < 10; i++) {
        const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.63;
        const x = P.x + Math.sin(a) * rr, z = P.z + Math.cos(a) * rr;
        if (W.walkable(x, z, pad)) {
          _spot.x = x;
          _spot.z = z;
          return _spot;
        }
      }
    }
    _spot.x = P.x;
    _spot.z = P.z;
    return _spot;
  }

  // ---------- 召唤 / 解散 ----------
  const boneQ = []; // 刻式「骸爆」：倒下后正等着拼回来的仆从 { sk, x, z, t }（算进现存数量，自动召唤不会另补一具）
  function aliveOf(skill) {
    let n = 0;
    for (let i = 0; i < boneQ.length; i++) if (boneQ[i].sk === skill) n++;
    for (let i = 0; i < list.length; i++) if (!list[i].dead && list[i].skill === skill && !list[i].relit) n++; // 续火的骸骨不占上限（class-d2b1）
    return n;
  }
  G.minionCount = aliveOf; // 某个召唤技能现存的召唤物数量（自动召唤据此判断要不要补）
  // 受伤最重（生命比例最低）的那只；一样时取最早召唤的
  function weakestOf(skill) {
    let best = null;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (m.dead || m.skill !== skill || m.relit) continue;
      const f = m.hp / m.maxHp;
      if (!best || f < best.hp / best.maxHp - 1e-6 || (Math.abs(f - best.hp / best.maxHp) <= 1e-6 && m.born < best.born)) best = m;
    }
    return best;
  }
  // 从列表里拿掉一只召唤物。ang / type：倒下的方向与死法；quiet：不演倒地（换区域、删档时直接消失）
  function removeMinion(m, ang, type, quiet) {
    const W = G.world;
    if (m.dead) return;
    if (m.beamOn) endBeam(m);
    if (m.kind === 'tower') return removeTower(m, quiet ? 'quiet' : m.hp <= 0 ? 'break' : 'fade');
    m.dead = true;
    m.hp = 0;
    m.target = null;
    if (!quiet) {
      // 物理致死不传 type：骸骨 / 石像化作一圈魂火青的消散，不留灰土；元素致死照常带上元素的死法
      W.die(m.ent, { ang: ang === undefined ? m.ang + Math.PI : ang, type: type && type !== 'phys' ? type : undefined, force: m.kind === 'colossus' ? 0 : 3, color: ALLY_HEX });
      W.burst(m.x, m.height * 0.5, m.z, ALLY_HEX, m.kind === 'colossus' ? 22 : 10, 3.5, 0.5);
    }
    W.removeEnt(m.ent);
    const i = list.indexOf(m);
    if (i >= 0) list.splice(i, 1);
    vfxOff(m);
  }

  // ---------- 来源：召唤物只在它的来源还在时存在 ----------
  // 召唤技能：学会了，而且放在技能栏上（拿下来、收进右键备用都不算）；英灵（万魂降临，有 m.expire）：手里还拿着给这招的武器。
  // 判断只在这里：以后装备给的召唤 / 刻式要加条件，改 sourceOn 这一处即可
  // 职业用不了的（summon-casters：召唤只给法器职业）也算不在：不带进新区域、骸爆不再拼回来。只看职业不看手里的武器（换武器时不解散）
  function skillOn(id) {
    const save = G.save;
    return !!(save && save.skills[id] && Array.isArray(save.bar) && save.bar.indexOf(id) >= 0 && !(save.cls && G.CLASSES[save.cls] && !G.classCanUse(save.cls, id)));
  }
  function sourceOn(m) {
    if (m.ult) return !!(G.lampSpiritOn && G.lampSpiritOn(m)); // 持灯英灵：灯圈期间这一批；余灯英灵要有万灯强化（game.js）
    if (m.relit) return P.uMech === 'relight'; // 续火的骸骨：手里还拿着长明（class-d2b1）
    if (m.kind === 'tower') return skillOn(m.skill); // 雷塔：技能还在技能栏上（有时限，但不是武器技）
    if (m.expire) return !!G.save && G.weaponSkill() === m.skill;
    return skillOn(m.skill);
  }
  G.minionSourceOn = sourceOn;
  // 解散（不是倒下）：来源没了、上限降了被裁掉、满编时被新召唤的顶掉，都走这里。站着原地化作魂火青的碎屑消散，不演倒地；
  // 不触发魂火轮回、同殇、骸爆这些倒下才有的效果（召唤物本来就不掉落、不给经验）。quiet：直接消失，不演（换区域时）
  function dismissMinion(m, quiet) {
    if (!m || m.dead) return false;
    if (m.kind === 'tower') {
      removeTower(m, quiet ? 'quiet' : 'fade');
      S.stats.minionsDismissed = (S.stats.minionsDismissed || 0) + 1;
      return true;
    }
    if (!quiet) {
      G.world.die(m.ent, { stand: true, linger: 0, fade: 0.4, color: ALLY_HEX });
      G.world.burst(m.x, m.height * 0.55, m.z, ALLY_HEX, 8, 1.6, 0.45);
    }
    removeMinion(m, undefined, undefined, true);
    S.stats.minionsDismissed = (S.stats.minionsDismissed || 0) + 1;
    return true;
  }
  G.dismissMinion = dismissMinion;
  // 来源已经不在的召唤物全部解散，等着拼回来的骸爆仆从也作废。返回解散了几只
  function checkSources(quiet) {
    let n = 0;
    for (let i = list.length - 1; i >= 0; i--) if (!list[i].dead && !sourceOn(list[i]) && dismissMinion(list[i], quiet)) n++;
    for (let i = boneQ.length - 1; i >= 0; i--) if (!skillOn(boneQ[i].sk)) boneQ.splice(i, 1);
    return n;
  }
  G.checkMinionSources = checkSources;

  // 召唤一只（由技能的施放调用）：落点限制在 range 以内的可走地面；数量已满时先替换受伤最重的那只
  G.summonMinion = function (skillId, tx, tz, ctxIn) {
    const sk = G.SKILLS[skillId];
    if (!sk || sk.kind !== 'summon' || !S.zone) return null;
    const ctx = ctxIn && ctxIn.minion ? ctxIn : G.skillCtx(skillId);
    const mi = ctx.minion;
    const kind = mi.kind;
    const K = KIND[kind];
    const at = spotToward(tx, tz, sk.range || 6, K.r + 0.1);
    const x = at.x, z = at.z;
    let guard = 0;
    while (aliveOf(skillId) >= mi.cap && guard++ < 20) {
      const w = weakestOf(skillId);
      if (!w) break;
      dismissMinion(w);
    }
    const m = {
      kind, skill: skillId, name: K.name, ent: makeEnt(kind, mi.mech === 'archer'),
      x, z, ang: Math.atan2(x - P.x, z - P.z), r: K.r * (mi.size || 1), height: K.height * (mi.size || 1), size: mi.size, // size：体型倍率（缺省 1）
      hp: mi.life, maxHp: mi.life, dr: mi.dr, armour: mi.armour || 0, res: mi.res || null, dead: false,
      target: null, atkT: 0.25, tauntCd: mi.taunt ? 1.5 : 0, tauntCdMax: mi.taunt ? mi.taunt.cd : 0,
      state: 'idle', stateT: 0, strikeT: -1, rising: 0, riseMax: K.rise, riseClip: true,
      moving: false, stuckT: 0, seekT: 0, hurtT: 0, volley: null, ignore: null, ignoreT: 0,
      navT: 0, navWp: false, navX: 0, navZ: 0, navTx: 0, navTz: 0,
      spX: 0, spZ: 0, spBest: Infinity, spT: 0,
      born: S.time, ctx,
      charge: 0, beamT: 0, beamTick: 0, beamOn: false, fleeT: 0, braveT: 0, losT: 0, // 焚骨祭司：焰蓄、灼链、退避
    };
    list.push(m);
    startRise(m);
    G.sfx('cast');
    return m;
  };

  // 万魂降临：在 (x, z) 附近落下一位英灵，dur 秒后消散（拿着万魂旗时化作魂火炸开）。ctx 是武器技的上下文（ctx.minion 是英灵的数值）。
  // 英灵不占任何召唤技能的上限；换下武器就解散（见 sourceOn）
  G.summonChampion = function (skillId, x, z, ctx, dur) {
    if (!S.zone || !ctx || !ctx.minion) return null;
    const mi = ctx.minion;
    const K = KIND.wraith;
    const W = G.world;
    let at = { x, z };
    if (!W.walkable(x, z, K.r + 0.1)) at = spotToward(x, z, 12, K.r + 0.1);
    const m = {
      kind: 'wraith', skill: skillId, name: K.name, ent: makeEnt('wraith'),
      x: at.x, z: at.z, ang: Math.atan2(at.x - P.x, at.z - P.z), r: K.r, height: K.height,
      hp: mi.life, maxHp: mi.life, dr: mi.dr, armour: mi.armour || 0, res: mi.res || null, dead: false,
      target: null, atkT: 0.1, tauntCd: 0, tauntCdMax: 0,
      state: 'idle', stateT: 0, strikeT: -1, rising: 0, riseMax: K.rise, riseClip: true,
      moving: false, stuckT: 0, seekT: 0, hurtT: 0, volley: null, ignore: null, ignoreT: 0,
      navT: 0, navWp: false, navX: 0, navZ: 0, navTx: 0, navTz: 0,
      spX: 0, spZ: 0, spBest: Infinity, spT: 0,
      born: S.time, ctx, expire: S.time + (dur || 8), life: dur || 8,
    };
    list.push(m);
    startRise(m);
    return m;
  };
  // 续火（长明，class-d2b1）：死在灯光里的普通怪站起来，算烬骸仆从（数值按你的烬骸仆从宝石，没学时 1 级），dur 秒后消散。
  // 不占仆从上限（aliveOf / weakestOf 跳过 m.relit），同时最多 G.RELIGHT.cap 具（game.js 的 relightCheck 管）。外观：灯火映着的骸骨（world.relitLook）
  G.relitCount = function () {
    let n = 0;
    for (const m of list) if (!m.dead && m.relit) n++;
    return n;
  };
  G.summonRelit = function (x, z, dur) {
    if (!S.zone) return null;
    const ctx = G.skillCtx('thrall');
    if (!ctx || !ctx.minion) return null;
    const mi = ctx.minion;
    const K = KIND.thrall;
    const W = G.world;
    let at = { x, z };
    if (!W.walkable(x, z, K.r + 0.1)) at = spotToward(x, z, 6, K.r + 0.1);
    const m = {
      kind: 'thrall', skill: 'thrall', relit: true, name: K.name, ent: makeEnt('thrall', mi.mech === 'archer'),
      x: at.x, z: at.z, ang: Math.atan2(at.x - P.x, at.z - P.z), r: K.r, height: K.height,
      hp: mi.life, maxHp: mi.life, dr: mi.dr, armour: mi.armour || 0, res: mi.res || null, dead: false,
      target: null, atkT: 0.1, tauntCd: 0, tauntCdMax: 0,
      state: 'idle', stateT: 0, strikeT: -1, rising: 0, riseMax: K.rise, riseClip: true,
      moving: false, stuckT: 0, seekT: 0, hurtT: 0, volley: null, ignore: null, ignoreT: 0,
      navT: 0, navWp: false, navX: 0, navZ: 0, navTx: 0, navTz: 0,
      spX: 0, spZ: 0, spBest: Infinity, spT: 0,
      born: S.time, ctx, expire: S.time + (dur || 6), life: dur || 6,
    };
    if (W.relitLook) W.relitLook(m.ent, dur || 6);
    list.push(m);
    startRise(m);
    return m;
  };
  // 万灯归魂：一位持灯英灵在 (x, z)（不能站就挪到附近）现身，rise 秒长出来。ctx 是 game.js 的 lampSpiritCtx（数值定在这一刻），
  // cast 第几次施放（m.ult）。不占任何召唤上限（skill 'lampult' 不是 G.SKILLS 里的技能，aliveOf 数不到）；没有到期时刻，由 game.js 收
  G.summonLampSpirit = function (x, z, ctx, cast, rise) {
    if (!S.zone || !ctx || !ctx.minion) return null;
    const mi = ctx.minion;
    const K = KIND.lampspirit;
    const W = G.world;
    let at = { x, z };
    if (!W.walkable(x, z, K.r + 0.1)) at = spotToward(x, z, 12, K.r + 0.1);
    const m = {
      kind: 'lampspirit', skill: 'lampult', ult: cast, name: K.name, ent: makeEnt('lampspirit'),
      x: at.x, z: at.z, ang: Math.atan2(P.x - at.x, P.z - at.z), r: K.r, height: K.height,
      hp: mi.life, maxHp: mi.life, dr: mi.dr, armour: mi.armour || 0, res: mi.res || null, dead: false,
      target: null, atkT: 0.1, tauntCd: 0, tauntCdMax: 0,
      state: 'idle', stateT: 0, strikeT: -1, rising: 0, riseMax: K.rise, riseClip: true,
      moving: false, stuckT: 0, seekT: 0, hurtT: 0, volley: null, ignore: null, ignoreT: 0,
      navT: 0, navWp: false, navX: 0, navZ: 0, navTx: 0, navTz: 0,
      spX: 0, spZ: 0, spBest: Infinity, spT: 0,
      born: S.time, ctx, expire: Infinity, ext: null, dim: false,
    };
    list.push(m);
    startRise(m);
    if (rise > 0) m.rising = m.riseMax = rise;
    return m;
  };
  // 灯圈到点：持灯英灵消散（quiet：换区 / 职业变了，直接消失）
  G.expireLampSpirit = function (m, quiet) {
    if (!m || m.dead) return;
    if (quiet) return void dismissMinion(m, true);
    // 站着原地化作灯火金的碎屑淡掉（和解散一样不演倒地、不触发倒下才有的效果）
    G.world.die(m.ent, { stand: true, linger: 0, fade: 0.5, color: 0x4fe3c8 });
    if (G.world.lampSpiritFade) G.world.lampSpiritFade(m.x, m.z, m.height);
    removeMinion(m, undefined, undefined, true);
  };
  // 时间到了：消散（魂火轮回照常炸开）
  function expireMinion(m) {
    if (m.dead) return;
    if (m.kind === 'tower') return removeTower(m, 'fade');
    if (G.soulFire) G.soulFire(m);
    if (G.world.champFade) G.world.champFade(m.x, m.z, m.height);
    removeMinion(m, m.ang + Math.PI, undefined);
  }

  // 散掉所有召唤物（删档 / 换存档时）
  G.clearMinions = function () {
    clearBolts();
    clearRocks();
    boneQ.length = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (m.beamOn) endBeam(m);
      m.dead = true;
      m.target = null;
      if (m.tfx && G.world && G.world.towerOff) G.world.towerOff(m.tfx, 'quiet');
      m.tfx = null;
      if (G.world && m.ent) G.world.removeEnt(m.ent);
      vfxOff(m);
    }
    list.length = 0;
    S.focus = null;
    S.focusT = 0;
    frenzyT = 0;
    setMark(null);
  };

  // 让所有召唤物狂热 dur 秒，攻击与移动速度 ×(1 + k)（重复施放刷新时长，取较高的加成）。返回受影响的召唤物数量。
  // 每只召唤物身上的特效走 world.frenzyFx(ent, dur)（可选）
  G.minionFrenzy = function (dur, k) {
    frenzyK = frenzyT > 0 ? Math.max(frenzyK, k) : k;
    frenzyT = Math.max(frenzyT, dur);
    let n = 0;
    for (const m of list) {
      if (m.dead) continue;
      n++;
      if (G.world && typeof G.world.frenzyFx === 'function') G.world.frenzyFx(m.ent, dur);
      else if (G.world) G.world.burst(m.x, m.height * 0.6, m.z, ALLY_HEX, 10, 3, 0.4);
    }
    return n;
  };
  // 狂热剩余秒数与当前倍率（界面 / 测试用）
  G.minionFrenzyState = () => ({ t: frenzyT, mult: frenzyMul() });
  G.minionFrenzyT = () => frenzyT; // 状态栏每 0.2 秒读：不新建对象
  G.minionFrenzyK = () => frenzyK;

  // 全部回到玩家身边重新现身（换区域、重生、离得太远）
  function regroup(m, i, n) {
    if (m.beamOn) endBeam(m);
    const p = spotNear(m.kind === 'colossus' ? 3 : 2.2, m.r + 0.1, P.face + Math.PI + (n > 1 ? (i - (n - 1) / 2) * 0.8 : 0));
    m.x = p.x;
    m.z = p.z;
    m.ang = P.face;
    startRise(m);
  }
  G.regroupMinions = function () {
    checkSources(true); // 来源已经不在的不带进新区域
    for (let i = list.length - 1; i >= 0; i--) if (list[i].kind === 'tower') removeTower(list[i], 'quiet'); // 雷塔放在原地，不跟着进新区域 / 重生点
    for (let i = 0; i < list.length; i++) regroup(list[i], i, list.length);
    // 等着拼回来的骸爆仆从：换区域 / 重生时在你身边一起拼好
    for (const b of boneQ) {
      b.x = P.x;
      b.z = P.z;
      b.t = Math.min(b.t, 0.5);
    }
    S.focus = null;
    S.focusT = 0;
    setMark(null);
  };

  // 召唤物受到伤害（敌人近战、预警圈、弹丸都走这里）。src：伤害来源 { x, z }
  G.hurtMinion = function (m, amount, dtype, src) {
    if (!m || m.dead || !(amount > 0)) return false;
    if (m.decoy) return true; // 刻式「残像」：诱饵挨打不掉血，时间到了自己炸开
    if (m.noFoe) return false; // 刻式「浮塔」：飘在你身边，不挨打
    if (P.relic && P.relic.xizhu) amount *= G.darkWeakK(src); // 渊契「暗域」：域内的敌人伤害降低
    const W = G.world;
    // 继承来的护甲 / 抗性和玩家受击同一套结算：护甲减物理（封顶 80%），抗性减对应元素；再乘自带的减伤
    let k = 1 - (m.dr || 0) / 100;
    if (!dtype || dtype === 'phys') {
      if (m.armour > 0) k *= 1 - Math.min(0.8, m.armour / (m.armour + 10 * amount));
    } else if (m.res && m.res[dtype] > 0) k *= 1 - m.res[dtype] / 100;
    const dmg = Math.max(1, amount * k);
    m.hp -= dmg;
    m.hurtT = 0.35;
    if (G.combat) G.combat.taken = S.time; // 召唤物挨打也算在打（音乐的战斗强度）
    const ang = src && dist(src.x, src.z, m.x, m.z) > 0.05 ? Math.atan2(m.x - src.x, m.z - src.z) : m.ang + Math.PI;
    if (m.kind === 'tower') {
      if (m.tfx) m.tfx.hurt = 1; // 塔身闪一下（world 画）
    } else {
      W.flash(m.ent, 0.8);
      W.hitReact(m.ent, ang, m.kind === 'colossus' ? 0.5 : 0.9);
    }
    if (m.hp <= 0) {
      if (G.soulFire) G.soulFire(m); // 万魂旗：倒下时化作魂火炸开（被替换、换区域时的消失不算）
      if (P.relic && P.relic.tongshang) G.relicMinionDown(m); // 渊契「同殇」：召唤物倒下时回血
      if (m.ctx.minion.mech === 'bone' && !m.relit) boneBurst(m); // 刻式「骸爆」：炸一圈骨片，过一会儿拼回来
      removeMinion(m, ang, G.TYPE_NAME[dtype] ? dtype : 'phys');
    }
    return true;
  };

  // ---------- 集火目标 ----------
  G.focusTarget = function () {
    const e = S.focus;
    if (!e || e.dead || !(S.focusT > 0)) return null;
    return e;
  };
  function setMark(e) {
    if (markShown === e) return;
    markShown = e;
    const W = G.world;
    if (W && typeof W.focusMark === 'function') W.focusMark(e ? e.ent : null);
  }

  // ---------- 技能卡用的数值 ----------
  const typeMult = (ctx, t) => Math.max(0, 1 + (ctx.inc[t] || 0) / 100) * (ctx.moreType[t] === undefined ? 1 : ctx.moreType[t]);
  // { count 现有数量, cap 上限, dmgMin / dmgMax 每一击（不算暴击）, avg 平均每一击（含暴击）, life 生命上限,
  //   rate 每秒出手次数, interval 出手间隔秒数, dps 满编时的秒伤, move 移动速度, dr 伤害减免 %,
  //   radius 砸地半径（守像）, taunt 嘲讽 { cd, r, dur }（守像）, kind }
  G.minionInfo = function (skillId) {
    const sk = G.SKILLS[skillId];
    if (!sk || (sk.kind !== 'summon' && !(sk.deploy && sk.mech !== 'pylon')) || !G.save) return null;
    const ctx = G.skillCtx(skillId);
    const mi = ctx.minion;
    let lo = 0, hi = 0, extra = 0;
    for (const t in ctx.base) {
      lo += ctx.base[t][0] * typeMult(ctx, t);
      hi += ctx.base[t][1] * typeMult(ctx, t);
    }
    for (const t in ctx.extra) extra += ctx.extra[t];
    const k = (1 + extra / 100) * ctx.more;
    return {
      count: aliveOf(skillId), cap: mi.cap, dmgMin: lo * k, dmgMax: hi * k, avg: G.avgHit(ctx),
      life: mi.life, rate: 1 / mi.interval, interval: mi.interval, dps: G.skillDps(ctx),
      move: mi.move, dr: mi.dr, radius: mi.radius, kind: mi.kind,
      armour: mi.armour || 0, res: mi.res || { fire: 0, cold: 0, light: 0 }, inherit: mi.inherit || null,
      taunt: mi.taunt ? { cd: mi.taunt.cd, r: mi.taunt.r, dur: mi.taunt.dur } : null,
    };
  };

  // ---------- 数值刷新：属性 / 辅助变了以后，生命上限按比例跟着变；超出上限的解散 ----------
  function refreshAll() {
    checkSources(); // 技能拿下了 / 武器换了：先解散
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (m.expire) continue; // 英灵：数值定在降临那一刻，到时自己消散
      const ctx = G.skillCtx(m.skill);
      const mi = ctx.minion;
      m.ctx = ctx;
      if (m.kind === 'thrall' && !!(m.ent && m.ent.rig && m.ent.rig.bowRig) !== (mi.mech === 'archer')) swapGear(m);
      m.dr = mi.dr;
      m.armour = mi.armour || 0;
      m.res = mi.res || null;
      if (mi.life !== m.maxHp) {
        m.hp = Math.max(1, (m.hp / m.maxHp) * mi.life);
        m.maxHp = mi.life;
      }
      if (mi.taunt) m.tauntCdMax = mi.taunt.cd;
      if ((m.size || 1) !== (mi.size || 1)) {
        // 刻式换了（技能页，非战斗时）：体型跟着变
        const K = KIND[m.kind];
        m.size = mi.size;
        m.r = K.r * (mi.size || 1);
        m.height = K.height * (mi.size || 1);
        if (!(m.rising > 0)) G.world.setEntScale(m.ent, mi.size || 1);
      }
    }
    for (const id in G.SKILLS) {
      if ((G.SKILLS[id].kind !== 'summon' && !G.SKILLS[id].deploy) || !aliveOf(id)) continue;
      const cap = G.skillCtx(id).minion.cap;
      let guard = 0;
      while (aliveOf(id) > cap && guard++ < 20) dismissMinion(weakestOf(id)); // 上限降了：多出来的解散
    }
  }

  // 刻式在召唤物活着时换了（技能页；戴上 / 摘下渊契也会换）：仆从的剑盾 ↔ 弓箭袋跟着换。只换画面的实体：
  // 位置、朝向、生命、目标、出手计时都在 m 上不动；血条 / 脚环 / 遮挡镂空跟着 m.ent 走；骸王冠和体型下一次 relicKings 重新套上
  function swapGear(m) {
    const W = G.world, old = m.ent;
    if (m.king) {
      if (W.rvCrown) W.rvCrown(old, false);
      m.king = false;
      if (m.r0 !== undefined) {
        m.r = m.r0;
        m.height = m.h0;
      }
    }
    m.ent = makeEnt('thrall', m.ctx.minion.mech === 'archer');
    if (m.size && m.size !== 1) W.setEntScale(m.ent, m.size);
    W.setEnt(m.ent, m.x, m.z, m.ang);
    if (m.rising > 0) W.play(m.ent, 'rise', { dur: m.rising });
    W.removeEnt(old);
    S.stats.minionGearSwaps = (S.stats.minionGearSwaps || 0) + 1;
  }
  G.refreshMinions = refreshAll; // 换刻式、换技能栏 / 装备之后立刻刷新（来源、上限、数值、体型）

  // ---------- 移动 ----------
  const SLIDE = [0.7, -0.7, 1.3, -1.3];
  function step(m, dx, dz, d) {
    const W = G.world, pad = m.r * 0.8;
    let nx = m.x + dx * d, nz = m.z + dz * d;
    if (W.walkable(nx, nz, pad)) {
      m.x = nx;
      m.z = nz;
      return true;
    }
    for (let i = 0; i < SLIDE.length; i++) {
      const c = Math.cos(SLIDE[i]), s = Math.sin(SLIDE[i]);
      nx = m.x + (dx * c + dz * s) * d;
      nz = m.z + (dz * c - dx * s) * d;
      if (W.walkable(nx, nz, pad)) {
        m.x = nx;
        m.z = nz;
        return true;
      }
    }
    return false;
  }
  // 朝 (tx, tz) 走到 stop 以内；在 stop + slack 以内就算到了（互相推挤会把召唤物往外挤一点）。返回是否已经到了
  // 隔着墙时沿通道走（G.navPoint 给路点，每 0.25 秒或目标挪远了重算一次）
  const _nav = { x: 0, z: 0 };
  function moveTo(m, tx, tz, speed, stop, dt, slack) {
    const d = Math.hypot(tx - m.x, tz - m.z);
    if (d <= stop + (slack || 0)) return true;
    m.navT -= dt;
    if (m.navT <= 0 || Math.abs(m.navTx - tx) + Math.abs(m.navTz - tz) > 1.5) {
      m.navT = 0.25;
      m.navTx = tx;
      m.navTz = tz;
      m.navWp = false;
      if (G.navPoint) {
        G.navPoint(m.x, m.z, tx, tz, m.r, _nav);
        m.navWp = _nav.x !== tx || _nav.z !== tz;
        m.navX = _nav.x;
        m.navZ = _nav.z;
      }
    }
    const gx = m.navWp ? m.navX : tx, gz = m.navWp ? m.navZ : tz;
    const dx = gx - m.x, dz = gz - m.z, dd = Math.hypot(dx, dz);
    if (dd < 1e-3) {
      m.navT = 0;
      return false;
    }
    turn(m, Math.atan2(dx, dz), 9, dt);
    // 浅水 / 冰泥（危险区 SLOW）里和玩家、小怪一样减速（zones-integrate）
    const Wd = G.world;
    if (Wd.hazardAt && Wd.hazardAt(m.x, m.z) & Wd.HAZ.slow) speed *= G.TERRAIN.slow;
    const ok = step(m, dx / dd, dz / dd, Math.min(m.navWp ? dd : d - stop, speed * dt));
    m.moving = true;
    m.stuckT = ok ? Math.max(0, m.stuckT - dt) : m.stuckT + dt;
    return false;
  }
  // 互相推开：不和敌人、玩家、别的召唤物叠在一起（只推召唤物自己）
  function pushOff(m, ox, oz, min, k) {
    const dx = m.x - ox, dz = m.z - oz;
    if (Math.abs(dx) >= min || Math.abs(dz) >= min) return;
    const d = Math.hypot(dx, dz);
    if (d >= min || d < 1e-4) return;
    const nx = m.x + (dx / d) * (min - d) * k, nz = m.z + (dz / d) * (min - d) * k;
    if (G.world.walkable(nx, nz, m.r * 0.8)) {
      m.x = nx;
      m.z = nz;
    }
  }
  function separate(m, dt) {
    const k = Math.min(1, 10 * dt), es = S.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.dead) pushOff(m, e.x, e.z, (m.r + e.r) * 0.92, k);
    }
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o !== m && !o.dead) pushOff(m, o.x, o.z, (m.r + o.r) * 0.9, k);
    }
    if (!P.dead) pushOff(m, P.x, P.z, m.r + PLAYER_R, k);
  }

  // ---------- 目标 ----------
  // near：离玩家 NEAR_R 以内的敌人（每 NEAR_GAP 秒重筛一次，里面可能有刚死的，用的时候照常判 dead）；
  // 其中还睡着、离玩家不超过最大 acq、和玩家之间没有墙的，记 e.allySee = nearSeq（视线每次重筛只算一遍，不是每只召唤物各算）
  const near = [];
  let nearT = 0, nearSeq = 0, acqMax = 0;
  for (const k in KIND) acqMax = Math.max(acqMax, KIND[k].acq || ACQ);
  function refreshNear() {
    near.length = 0;
    nearSeq++;
    const es = S.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead) continue;
      const dp = dist(e.x, e.z, P.x, P.z) - e.r;
      if (dp > NEAR_R) continue;
      near.push(e);
      if (!e.awake && dp <= acqMax && los(P.x, P.z, e.x, e.z)) e.allySee = nearSeq;
    }
  }
  function inReach(m, e) {
    if (!e || e.dead) return false;
    const K = KIND[m.kind], dp = dist(e.x, e.z, P.x, P.z) - e.r;
    if (e.awake) return dp <= (K.chase || CHASE);
    return dp <= (K.acq || ACQ) && e.allySee === nearSeq;
  }
  function pickTarget(m) {
    const skip = m.ignoreT > 0 ? m.ignore : null; // 刚放弃的（够不着的）目标先不考虑
    const f = G.focusTarget();
    if (f && f !== skip && dist(f.x, f.z, P.x, P.z) - f.r <= FOCUS_R) return f; // 集火目标：只要不太远就去打它
    if (m.target && m.target !== skip && inReach(m, m.target)) return m.target;
    let best = null, bd = Infinity;
    const es = near;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e === skip || !inReach(m, e)) continue;
      const d = dist(e.x, e.z, m.x, m.z) - e.r;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  // ---------- 出手 ----------
  function hitInfo(m, ang) {
    const sk = m.ctx.sk;
    _info.ang = ang;
    _info.w = sk.w || 0;
    _info.kb = sk.kb || 0;
    _info.poise = sk.poise || 0;
    _info.minion = m;
    return _info;
  }
  const _info = { ang: 0, w: 0, kb: 0, poise: 0, quiet: true, minion: null };

  function startAttack(m, e) {
    const K = KIND[m.kind], mi = m.ctx.minion, fz = frenzyMul();
    const k = Math.min(1, mi.interval / fz / m.ctx.sk.rate); // 攻速快了（含狂热），动作也跟着快（不慢于原速）
    const dur = K.atkDur * k, hit = K.atkHit * k;
    m.state = 'attack';
    m.stateT = dur;
    m.strikeT = hit;
    m.target = e;
    m.atkT = mi.interval; // 狂热的加速在倒计时里算（每秒减 fz），这里不再除，免得算两遍
    m.ang = Math.atan2(e.x - m.x, e.z - m.z);
    G.world.play(m.ent, 'attack', { dur, contact: hit });
  }
  // 命中帧：仆从砍面前的目标；守像在身前砸出一圈
  function strike(m) {
    const W = G.world, ctx = m.ctx;
    const mech = ctx.minion.mech;
    if (mech === 'archer' || mech === 'boulder') {
      // 刻式「骸弓」射箭 /「掷岩」抛石：目标死了就不出手
      const e = m.target;
      if (!e || e.dead || e.execLock) return;
      if (mech === 'archer') shootArrow(m, e);
      else throwRock(m, e);
      return;
    }
    if (blade(m)) {
      const e = m.target;
      // 玩家正在处决的目标不去抢（处决只属于玩家）
      const reach = ctx.minion.reach + m.r + 0.6;
      if (!e || e.dead || e.execLock || dist(e.x, e.z, m.x, m.z) - e.r > reach) return;
      const a0 = Math.atan2(e.x - m.x, e.z - m.z);
      G.hitEnemy(e, ctx, 1, hitInfo(m, a0));
      const crit = G.lastHit.crit, type = G.lastHit.type;
      // 横斩带到身前扇面里贴着的其他敌人（至多 cleave 个）：清怪群有用，单挑首领不变
      let extra = ctx.minion.cleave;
      if (extra > 0) {
        const es = S.enemies, half = ctx.minion.arc / 2;
        for (let i = 0; i < es.length && extra > 0; i++) {
          const o = es[i];
          if (o === e || o.dead || o.execLock || dist(o.x, o.z, m.x, m.z) - o.r > reach) continue;
          let d = (Math.atan2(o.x - m.x, o.z - m.z) - a0) % TAU;
          if (d > Math.PI) d -= TAU;
          else if (d < -Math.PI) d += TAU;
          if (Math.abs(d) > half) continue;
          const inf = hitInfo(m, a0 + d);
          // 渊式「独骸」一刀带到 12 个：和溅击一样，只给前 3 个敌人闪白、冒火花（其余照常吃伤害；命中火花的地面擦痕每片一次 draw call）
          if (m.king && ctx.minion.cleave - extra >= 2) inf.splash = 2;
          G.hitEnemy(o, ctx, 1, inf);
          inf.splash = 0;
          extra--;
        }
      }
      if (m.king && G.world.rvCleave) G.world.rvCleave(m.x, m.z, a0, reach, (ctx.minion.arc * 180) / Math.PI); // 渊式「独骸」：淡翠的宽扇面刀光
      G.sfx('impact', { type, w: 0, crit });
      return;
    }
    const R = ctx.minion.radius;
    const cx = m.x + Math.sin(m.ang) * 1.3, cz = m.z + Math.cos(m.ang) * 1.3;
    const es = S.enemies;
    let n = 0;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead || e.execLock || dist(e.x, e.z, cx, cz) - e.r > R) continue;
      G.hitEnemy(e, ctx, 1, hitInfo(m, Math.atan2(e.x - cx, e.z - cz)));
      n++;
    }
    if (W.colossusSlam) W.colossusSlam(cx, cz, R); // skill-b1：物理的碎石语言（碎石、暗土色细环、尘、暗的地裂痕）；原来是粗的薄荷环 + 浅薄荷贴花
    else {
      W.ring(cx, cz, R, ALLY_HEX, 0.35);
      W.burst(cx, 0.3, cz, 0xcbbba6, 14, 5, 0.45);
      W.decal(5, cx, cz, R * 0.8, G.vr() * TAU, 0x9fe8da, 2.2);
    }
    if (dist(cx, cz, P.x, P.z) < 14) W.shake(0.1);
    G.sfx(n ? 'impact' : 'hit', { type: 'phys', w: 1, crit: false });
  }
  // 嘲讽：周围的敌人在几秒内只打守像（首领时间更短，招式照放不误）
  function canTaunt(m) {
    const t = m.ctx.minion.taunt;
    if (!t || m.tauntCd > 0) return false;
    const es = S.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.dead && e.awake && dist(e.x, e.z, m.x, m.z) - e.r <= t.r) return true;
    }
    return false;
  }
  function startTaunt(m) {
    const K = KIND[m.kind];
    m.state = 'taunt';
    m.stateT = K.tauntDur;
    m.strikeT = K.tauntHit;
    m.tauntCd = m.tauntCdMax;
    G.world.play(m.ent, 'taunt', { dur: K.tauntDur, contact: K.tauntHit });
  }
  function taunt(m) {
    const W = G.world, t = m.ctx.minion.taunt, es = S.enemies;
    let n = 0;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead || dist(e.x, e.z, m.x, m.z) - e.r > t.r) continue;
      if (G.tauntEnemy && G.tauntEnemy(e, m, t.dur, t.boss)) n++;
    }
    if (W.thinRing) W.thinRing(m.x, m.z, t.r, 0x3fb8a2, 0x1e4a42, 0.5); // skill-b1：嘲讽范围一道细边，白环去掉
    else W.ring(m.x, m.z, t.r, ALLY_HEX, 0.5);
    W.burst(m.x, m.height * 0.7, m.z, ALLY_HEX, 16, 4, 0.5);
    if (n) W.text(m.x, m.z, G.T('嘲讽'), '#4fe3c8', 18, { y: m.height + 1.2 }); // 抬到头顶血条上方，不压住血条
    G.sfx('boss');
    m.taunted = n;
  }

  // ---------- 闪避小怪的预警圈 ----------
  // 预警圈出现 DODGE_REACT 秒以后（反应时间），站在里面的仆从朝圈外迈步；返回单位方向（写进 _esc），不用躲时返回 null
  const DODGE_REACT = 0.3;
  const _esc = { x: 0, z: 0 };
  function dodgeDir(m) {
    const ts = S.telegraphs;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t || t.friendly || !(t.dmg > 0) || t.t < DODGE_REACT || (t.owner && t.owner.isBoss)) continue;
      const dx = m.x - t.x, dz = m.z - t.z;
      if (t.shape === 'rect') {
        const s = Math.sin(t.ang), c = Math.cos(t.ang);
        const along = dx * s + dz * c, perp = dx * c - dz * s;
        if (Math.abs(along) > t.len / 2 + m.r || Math.abs(perp) > t.w / 2 + m.r) continue;
        const k = perp >= 0 ? 1 : -1;
        _esc.x = c * k;
        _esc.z = -s * k;
        return _esc;
      }
      const d = Math.hypot(dx, dz);
      if (d > t.r + m.r) continue;
      if (d < 1e-3) {
        _esc.x = Math.sin(m.ang + Math.PI / 2);
        _esc.z = Math.cos(m.ang + Math.PI / 2);
      } else {
        _esc.x = dx / d;
        _esc.z = dz / d;
      }
      return _esc;
    }
    return null;
  }

  // ---------- 焚骨祭司 ----------
  // 视线：两点之间没有墙（和玩家的技能一样按 W.shotFree 判断：虚空 / 深水 / 熔岩不挡）
  function los(x0, z0, x1, z1) {
    const W = G.world, dx = x1 - x0, dz = z1 - z0;
    const n = Math.ceil(Math.hypot(dx, dz) / 0.4);
    for (let i = 1; i < n; i++) if (!W.shotFree(x0 + (dx * i) / n, z0 + (dz * i) / n, -0.3)) return false;
    return true;
  }
  // (x, z) 半径 R 以内（算上敌人半径）还活着的敌人数
  function crowd(x, z, R, skip) {
    const es = near; // 只数玩家附近的（挑目标、找怪堆都在这一片里）
    let n = 0;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e !== skip && !e.dead && dist(e.x, e.z, x, z) - e.r <= R) n++;
    }
    return n;
  }
  // 祭司够得着（射程以内、看得见）的敌人
  function castable(m, e, extra) {
    if (!e || e.dead || e.execLock) return false;
    if (dist(e.x, e.z, P.x, P.z) - e.r > (KIND[m.kind].chase || CHASE)) return false;
    return dist(e.x, e.z, m.x, m.z) - e.r <= m.ctx.minion.reach + (extra || 0);
  }
  // 挑目标：集火目标优先（火弹照样炸到它身边的怪）；否则在够得着的敌人里挑身边最挤的一个（同样挤取近的）。
  // 射程外的也算（走过去），只是排在后面
  function pickCast(m) {
    const f = G.focusTarget();
    const skip = m.ignoreT > 0 ? m.ignore : null;
    if (f && f !== skip && dist(f.x, f.z, P.x, P.z) - f.r <= FOCUS_R) return f;
    const R = m.ctx.minion.explode, es = near;
    let best = null, bs = -Infinity;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e === skip || !inReach(m, e)) continue;
      const d = dist(e.x, e.z, m.x, m.z) - e.r;
      const sc = crowd(e.x, e.z, R) * 3 - d * 0.25 - (d > m.ctx.minion.reach ? 6 : 0) + (e === m.target ? 1 : 0);
      if (sc > bs) {
        bs = sc;
        best = e;
      }
    }
    return best;
  }
  // 最挤的一团：以每个够得着的敌人为圆心数 R 内的敌人，取最多的那一团的重心。返回 { n, x, z } 或 null
  const _clu = { n: 0, x: 0, z: 0 };
  function densest(m, R) {
    const es = near;
    let bn = 0, bx = 0, bz = 0;
    for (let i = 0; i < es.length; i++) {
      const c = es[i];
      if (!castable(m, c, 2)) continue;
      let n = 0, sx = 0, sz = 0;
      for (let j = 0; j < es.length; j++) {
        const e = es[j];
        if (e.dead || dist(e.x, e.z, c.x, c.z) - e.r > R) continue;
        n++;
        sx += e.x;
        sz += e.z;
      }
      if (n > bn) {
        bn = n;
        bx = sx / n;
        bz = sz / n;
      }
    }
    if (!bn) return null;
    _clu.n = bn;
    _clu.x = bx;
    _clu.z = bz;
    return _clu;
  }
  // 灼链的目标：集火目标 > 首领 > 精英 > 生命最多的，都要在射程以内、看得见
  function beamTarget(m) {
    const f = G.focusTarget();
    const ok = (e) => castable(m, e, 1) && los(m.x, m.z, e.x, e.z);
    if (f && ok(f)) return f;
    let best = null, bs = -1;
    const es = S.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!ok(e)) continue;
      const sc = (e.isBoss ? 1e12 : 0) + (e.elite ? 1e9 : 0) + e.hp;
      if (sc > bs) {
        bs = sc;
        best = e;
      }
    }
    return best;
  }
  // 贴身的敌人（退避用）：flee 米以内最近的一只
  function threat(m) {
    const R = m.ctx.minion.flee, es = S.enemies;
    let best = null, bd = R;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead || !e.awake) continue;
      const d = dist(e.x, e.z, m.x, m.z) - e.r - m.r;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  // 火弹：从杖头飞向目标（目标还活着就一路追着它），碰到敌人或到达落点在 R 半径内炸开，撞墙也炸。
  // 同一次施放的几枚（多重投射）各炸各的，同一个敌人只吃其中一枚
  const bolts = [];
  const _sk = { x: 0, y: 0, z: 0 };
  function throwBolts(m, e) {
    const W = G.world, mi = m.ctx.minion;
    W.entSocket(m.ent, 'weapon', _sk);
    const n = mi.bolts;
    const aims = [e];
    if (n > 1) {
      // 其余几枚分给目标身边的其他敌人（近的优先），不够就散在目标两侧
      const es = S.enemies.filter((o) => o !== e && !o.dead && castable(m, o, 2) && dist(o.x, o.z, e.x, e.z) < 7);
      es.sort((a, b) => dist(a.x, a.z, e.x, e.z) - dist(b.x, b.z, e.x, e.z));
      for (let i = 0; i < n - 1; i++) aims.push(es[i] || null);
    }
    const cast = n > 1 ? new Set() : null;
    const a0 = Math.atan2(e.x - m.x, e.z - m.z);
    for (let i = 0; i < aims.length; i++) {
      const t = aims[i];
      let tx, tz;
      if (t) {
        tx = t.x;
        tz = t.z;
      } else {
        const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.35, d = dist(e.x, e.z, m.x, m.z);
        tx = m.x + Math.sin(a) * d;
        tz = m.z + Math.cos(a) * d;
      }
      const dx = tx - _sk.x, dz = tz - _sk.z, dd = Math.hypot(dx, dz) || 1;
      const mesh = W.makePyreBolt ? W.makePyreBolt() : W.makeProjectile(0xff8a3c, 0.28, false, { kind: 'ember', dx: dx / dd, dz: dz / dd, tint: ALLY_HEX });
      mesh.position.set(_sk.x, _sk.y, _sk.z);
      bolts.push({
        m, ctx: m.ctx, tg: t, x: _sk.x, z: _sk.z, y0: _sk.y, d0: dd, tx, tz, life: 2.2, mesh, cast,
        R: mi.explode, per: mi.charge ? mi.charge.per : 0, wob: G.vr() * TAU,
      });
    }
    G.sfx('cast');
  }
  function boltBlast(b) {
    const W = G.world, R = b.R, es = S.enemies, m = b.m;
    let n = 0;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead || e.execLock || dist(e.x, e.z, b.x, b.z) - e.r > R) continue;
      if (b.cast) {
        if (b.cast.has(e)) continue;
        b.cast.add(e);
      }
      G.hitEnemy(e, b.ctx, 1, { ang: Math.atan2(e.x - b.x, e.z - b.z), w: b.ctx.sk.w || 0, kb: b.ctx.sk.kb || 0, poise: b.ctx.sk.poise || 0, quiet: true, minion: m });
      n++;
    }
    if (W.pyreBlast) W.pyreBlast(b.x, b.z, R, b.mesh);
    else if (!W.projImpact(b.mesh, b.x, b.z, 'blast', R)) {
      W.ring(b.x, b.z, R, 0xff8a3c, 0.3);
      W.burst(b.x, 1, b.z, 0xff8a3c, 14, 5, 0.4);
    }
    if (dist(b.x, b.z, P.x, P.z) < 16) G.sfx('impact', { type: 'fire', w: 0, crit: false });
    // 刻式「焰田」：落地留一片火地（祭司的火地都记着 pyre，燎原时一齐引爆）
    const F = b.ctx.minion.mech === 'field' ? b.ctx.minion.vx : null;
    if (F && G.vField) G.vField({ kind: 'burn', x: b.x, z: b.z, r: F.r * Math.sqrt(b.ctx.area), dur: F.dur * (b.ctx.durK || 1), tick: F.tick, mult: F.mult, ctx: b.ctx, key: 'vPyreT', hex: 0xff9a4a, pyre: true, minion: m && !m.dead ? m : null, noDecal: true });
    // 焰蓄：每炸到一个敌人 +1（一弹最多 per 点）；祭司已经倒下就不算了
    if (n && m && !m.dead && m.ctx.minion.charge) {
      m.charge = Math.min(m.ctx.minion.charge.max, m.charge + Math.min(b.per, n) * (m.ctx.minion.chargeK || 1));
      S.stats.pyreHits = (S.stats.pyreHits || 0) + n;
    }
  }
  function updateBolts(dt) {
    const W = G.world;
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      if (b.tg && !b.tg.dead) {
        b.tx = b.tg.x;
        b.tz = b.tg.z;
      }
      b.life -= dt;
      let dx = b.tx - b.x, dz = b.tz - b.z;
      const d = Math.hypot(dx, dz);
      const stepLen = b.ctx.minion.speed * dt;
      let boom = d <= stepLen || b.life <= 0;
      if (!boom) {
        dx /= d;
        dz /= d;
        const nx = b.x + dx * stepLen, nz = b.z + dz * stepLen;
        if (!W.shotFree(nx, nz, -0.4)) boom = true;
        else {
          b.x = nx;
          b.z = nz;
          // 半路擦到别的敌人也炸
          const es = S.enemies;
          for (let j = 0; j < es.length && !boom; j++) {
            const e = es[j];
            if (!e.dead && dist(e.x, e.z, b.x, b.z) <= e.r + 0.3) boom = true;
          }
        }
      } else {
        b.x = b.tx;
        b.z = b.tz;
      }
      // 一道低低的弧线：越近越低，落点贴地炸开
      const k = G.clamp(1 - Math.hypot(b.tx - b.x, b.tz - b.z) / Math.max(1, b.d0), 0, 1);
      const y = b.y0 + (0.9 - b.y0) * k + Math.sin(k * Math.PI) * Math.min(1.6, b.d0 * 0.12);
      b.mesh.position.set(b.x, y, b.z);
      if (boom) {
        boltBlast(b);
        W.removeMesh(b.mesh);
        bolts.splice(i, 1);
      }
    }
  }
  function clearBolts() {
    for (const b of bolts) if (G.world) G.world.removeMesh(b.mesh);
    bolts.length = 0;
  }
  G.minionBolts = () => bolts.length; // 测试用

  // 出手：掷火弹 / 坠焰起手 / 灼链引导
  function pyreSpeedK(m) {
    return Math.min(1, m.ctx.minion.interval / frenzyMul() / m.ctx.sk.rate);
  }
  function startBolt(m, e) {
    const K = KIND.pyre, k = pyreSpeedK(m);
    m.state = 'attack';
    m.stateT = K.atkDur * k;
    m.strikeT = K.atkHit * k;
    m.target = e;
    m.atkT = m.ctx.minion.interval;
    m.ang = Math.atan2(e.x - m.x, e.z - m.z);
    G.world.play(m.ent, 'attack', { dur: m.stateT, contact: m.strikeT });
  }
  // 大招：怪够多 → 坠焰砸向最挤的一团；否则灼链烧单个强敌。都不成（没有看得见的目标）就先不放
  function startBig(m) {
    const K = KIND.pyre, mi = m.ctx.minion;
    if (mi.mech === 'field') {
      // 刻式「焰田」：燎原——场上有祭司的火地才放，举杖之后所有火地一齐爆燃
      const fs = G.rangedFields ? G.rangedFields().filter((f) => f.pyre) : [];
      if (!fs.length) return false;
      m.state = 'meteor';
      m.stateT = K.bigDur;
      m.strikeT = K.bigHit;
      m.bigX = fs[fs.length - 1].x;
      m.bigZ = fs[fs.length - 1].z;
      m.ang = Math.atan2(m.bigX - m.x, m.bigZ - m.z);
      m.charge = 0;
      m.atkT = mi.interval;
      G.world.play(m.ent, 'cast2', { dur: K.bigDur, contact: K.bigHit });
      if (G.world.pyreCharge) G.world.pyreCharge(m.ent, 0, true);
      return true;
    }
    const c = densest(m, mi.meteor.r);
    if (c && c.n >= mi.meteor.min) {
      m.state = 'meteor';
      m.stateT = K.bigDur;
      m.strikeT = K.bigHit;
      m.bigX = c.x;
      m.bigZ = c.z;
      m.ang = Math.atan2(c.x - m.x, c.z - m.z);
      m.charge = 0;
      m.atkT = mi.interval;
      G.world.play(m.ent, 'cast2', { dur: K.bigDur, contact: K.bigHit });
      if (G.world.pyreCharge) G.world.pyreCharge(m.ent, 0, true);
      return true;
    }
    const e = beamTarget(m);
    if (!e) return false;
    m.state = 'beam';
    m.target = e;
    m.stateT = mi.beam.dur;
    m.strikeT = -1;
    m.beamTick = 0.05;
    m.charge = 0;
    m.ang = Math.atan2(e.x - m.x, e.z - m.z);
    m.beamOn = true;
    G.world.play(m.ent, 'channel', { dur: mi.beam.dur + 0.25 });
    if (G.world.pyreCharge) G.world.pyreCharge(m.ent, 0, true);
    G.sfx('cast');
    return true;
  }
  // 燎原：所有祭司留下的火地各炸一圈（每片 field.br 半径、field.burst 倍），炸完收起
  function flareFields(m) {
    const W = G.world, F = m.ctx.minion.vx, ctx = m.ctx, ak = Math.sqrt(ctx.area);
    const fs = G.rangedFields ? G.rangedFields() : [];
    let n = 0, hit = 0;
    for (let i = fs.length - 1; i >= 0; i--) {
      const f = fs[i];
      if (!f.pyre) continue;
      const R = F.br * ak;
      for (const e of S.enemies) {
        if (e.dead || e.execLock || dist(e.x, e.z, f.x, f.z) - e.r > R) continue;
        G.hitEnemy(e, f.ctx, F.burst, { ang: Math.atan2(e.x - f.x, e.z - f.z), w: 1, kb: 0.8, poise: 8, quiet: true, minion: m });
        hit++;
      }
      if (W.blastFx) W.blastFx(f.x, f.z, R);
      fs.splice(i, 1);
      n++;
    }
    if (n) {
      if (dist(m.x, m.z, P.x, P.z) < 16) W.shake(0.25);
      G.sfx('hit');
    }
    S.stats.vFlares = (S.stats.vFlares || 0) + 1;
    S.stats.vFlareFields = (S.stats.vFlareFields || 0) + n;
    S.stats.vFlareHits = (S.stats.vFlareHits || 0) + hit;
  }
  function castMeteor(m) {
    if (m.ctx.minion.mech === 'field') return flareFields(m);
    const W = G.world, mi = m.ctx.minion, M = mi.meteor, ctx = m.ctx;
    const x = m.bigX, z = m.bigZ, R = M.radius;
    if (W.pyreMeteor) W.pyreMeteor(x, z, R, M.delay);
    else W.meteorFall(x, z, M.delay, 0xff7a2c);
    G.telegraph({
      shape: 'circle', x, z, r: R, dur: M.delay, dmg: 0, friendly: true,
      onFire() {
        let n = 0;
        const es = S.enemies;
        for (let i = 0; i < es.length; i++) {
          const e = es[i];
          if (e.dead || e.execLock || dist(e.x, e.z, x, z) - e.r > R) continue;
          G.hitEnemy(e, ctx, M.mult, { ang: Math.atan2(e.x - x, e.z - z), w: M.w, kb: M.kb, poise: M.poise, quiet: true, minion: m });
          n++;
        }
        if (W.pyreMeteorLand) W.pyreMeteorLand(x, z, R);
        else {
          W.ring(x, z, R, 0xff7a2c, 0.45);
          W.burst(x, 0.8, z, 0xff7a2c, 40, 8, 0.6);
        }
        if (dist(x, z, P.x, P.z) < 16) W.shake(0.25);
        G.sfx('hit');
        S.stats.pyreMeteors = (S.stats.pyreMeteors || 0) + 1;
        S.stats.pyreMeteorHits = (S.stats.pyreMeteorHits || 0) + n;
      },
    });
  }
  function endBeam(m) {
    m.beamOn = false;
    if (G.world && G.world.pyreBeam) G.world.pyreBeam(m.ent, null);
  }
  // 灼链每帧：目标死了 / 跑出射程 / 被墙挡住就换身边最近的另一个；没有就收手
  function updateBeam(m, dt) {
    const W = G.world, mi = m.ctx.minion, B = mi.beam;
    if (mi.mech === 'link') return updateLink(m, dt);
    let e = m.target;
    if (!e || e.dead || !castable(m, e, 2) || !los(m.x, m.z, e.x, e.z)) {
      e = m.target = beamTarget(m);
      if (!e) {
        endBeam(m);
        m.state = 'idle';
        m.stateT = 0;
        G.world.stop(m.ent);
        return;
      }
    }
    turn(m, Math.atan2(e.x - m.x, e.z - m.z), 8, dt);
    m.beamTick -= dt;
    if (m.beamTick <= 0) {
      m.beamTick += B.tick * pyreSpeedK(m);
      G.hitEnemy(e, m.ctx, B.mult, { ang: Math.atan2(e.x - m.x, e.z - m.z), w: 0, kb: 0, poise: B.poise, quiet: true, minion: m });
      S.stats.pyreBeamTicks = (S.stats.pyreBeamTicks || 0) + 1;
    }
    if (W.pyreBeam) W.pyreBeam(m.ent, e);
  }

  // 刻式「魂链」：一直引导灼链。盯着同一个目标越烧越旺（ramp 秒从 k0 涨到 k1），换目标从头涨；
  // 目标身边 sr 米内最近的另一个敌人再分一道细链（side 倍）。目标没了就换（射程内、看得见），都没有就收手回到空闲
  function updateLink(m, dt) {
    const W = G.world, mi = m.ctx.minion, L = mi.vx;
    let e = m.target;
    if (!e || e.dead || !castable(m, e, 2) || !los(m.x, m.z, e.x, e.z)) {
      const n = pickCast(m);
      if (n !== e) m.linkT = 0;
      e = m.target = n;
      if (!e) {
        endBeam(m);
        linkOff(m);
        m.state = 'idle';
        m.stateT = 0;
        G.world.stop(m.ent);
        return;
      }
    }
    m.stateT = 1e9;
    m.linkT = (m.linkT || 0) + dt;
    turn(m, Math.atan2(e.x - m.x, e.z - m.z), 8, dt);
    // 细链：目标身边最近的另一个
    let o = null, od = L.sr;
    for (const q of S.enemies) {
      if (q === e || q.dead || q.execLock) continue;
      const d = dist(q.x, q.z, e.x, e.z) - q.r;
      if (d < od) {
        od = d;
        o = q;
      }
    }
    const k = L.k0 + (L.k1 - L.k0) * Math.min(1, m.linkT / L.ramp);
    m.beamTick -= dt;
    if (m.beamTick <= 0) {
      m.beamTick += L.tick * pyreSpeedK(m);
      G.hitEnemy(e, m.ctx, k, { ang: Math.atan2(e.x - m.x, e.z - m.z), w: 0, kb: 0, poise: 2, quiet: true, minion: m });
      if (o) G.hitEnemy(o, m.ctx, k * L.side, { ang: Math.atan2(o.x - e.x, o.z - e.z), w: 0, kb: 0, poise: 1, quiet: true, minion: m, faint: true });
      S.stats.vLinkTicks = (S.stats.vLinkTicks || 0) + 1;
      if (o) S.stats.vLinkSide = (S.stats.vLinkSide || 0) + 1;
      S.stats.vLinkK = k;
    }
    if (W.pyreBeam) W.pyreBeam(m.ent, e);
    if (o && W.kv) {
      if (!m.vLink) m.vLink = W.kv('band', { hex: 0xff9a4a, w: 0.35, y: 1.2 });
      m.vLink.x0 = e.x;
      m.vLink.z0 = e.z;
      m.vLink.x1 = o.x;
      m.vLink.z1 = o.z;
    } else linkOff(m);
    // 烧满了：链子发白一档
    if (W.pyreCharge && m.linkT >= L.ramp && !m.linkFull) W.pyreCharge(m.ent, 1, false);
    m.linkFull = m.linkT >= L.ramp;
  }
  function linkOff(m) {
    if (m.vLink && G.world.kvOff) G.world.kvOff(m.vLink);
    m.vLink = null;
  }
  function startLink(m, e) {
    m.state = 'beam';
    m.target = e;
    m.stateT = 1e9;
    m.strikeT = -1;
    m.beamTick = 0.05;
    m.linkT = 0;
    m.ang = Math.atan2(e.x - m.x, e.z - m.z);
    m.beamOn = true;
    G.world.play(m.ent, 'channel', { dur: 30 });
    G.sfx('cast');
  }

  // ---------- 刻式「骸爆」：倒下时炸开，back 秒后在原地拼回来 ----------
  function boneBurst(m) {
    const W = G.world, ctx = m.ctx, B = ctx.minion.vx, R = B.r * Math.sqrt(ctx.area);
    let n = 0;
    for (const e of S.enemies) {
      if (e.dead || e.execLock || dist(e.x, e.z, m.x, m.z) - e.r > R) continue;
      G.hitEnemy(e, ctx, B.mult, { ang: Math.atan2(e.x - m.x, e.z - m.z), w: 1, kb: 0.9, poise: 8, quiet: true, minion: m });
      n++;
    }
    W.ring(m.x, m.z, R, 0xe8e0c8, 0.3);
    W.burst(m.x, 0.9, m.z, 0xe8e0c8, 18, 6, 0.45);
    W.burst(m.x, 0.6, m.z, ALLY_HEX, 8, 3, 0.4);
    boneQ.push({ sk: m.skill, x: m.x, z: m.z, t: B.back });
    S.stats.vBoneBursts = (S.stats.vBoneBursts || 0) + 1;
    S.stats.vBoneHits = (S.stats.vBoneHits || 0) + n;
  }
  function updateBones(dt) {
    for (let i = boneQ.length - 1; i >= 0; i--) {
      const b = boneQ[i];
      b.t -= dt;
      if (b.t > 0 || P.dead) continue;
      boneQ.splice(i, 1);
      const sk = b.sk;
      if (!skillOn(sk) || !S.zone || G.SKILLS[sk].mech !== 'bone') continue;
      if (aliveOf(sk) >= G.skillCtx(sk).minion.cap) continue;
      // 不耗魔力、不进冷却：在原地（离你太远就在你身边）重新拼起来
      const near = dist(b.x, b.z, P.x, P.z) <= 12 && G.world.walkable(b.x, b.z, 0.6);
      const m2 = G.summonMinion(sk, near ? b.x : P.x, near ? b.z : P.z);
      if (m2 && near) {
        m2.x = b.x;
        m2.z = b.z;
        G.world.setEnt(m2.ent, b.x, b.z, m2.ang);
      }
      if (m2) S.stats.vBoneBack = (S.stats.vBoneBack || 0) + 1;
    }
  }
  G.minionBones = () => boneQ.length; // 测试用

  // ---------- 刻式「掷岩」：守像抛出的巨石（高抛，flight 秒落地，砸开 r 一圈） ----------
  const rocks = [];
  function throwRock(m, e) {
    const B = m.ctx.minion.vx, W = G.world;
    // 画面：巨石从守像的右拳出来（砸地那一下从地里掀起来，出手这一帧的姿势；只是画面，命中只看落点）。原来从身体中心 2.4 米高处出来
    const hs = W.entSocket && m.ent ? W.entSocket(m.ent, 'weapon') : { x: m.x, y: 2.4, z: m.z };
    const hy = Math.max(0.5, hs.y);
    const h = W.kv ? W.kv('rock', { hex: 0x7a6a58, s: 0.9, x: hs.x, z: hs.z, y: hy }) : null;
    rocks.push({ m, ctx: m.ctx, x0: hs.x, z0: hs.z, y0: hy, tx: e.x, tz: e.z, tg: e, t: 0, T: B.flight, h });
    G.sfx('swing', { step: 1 });
    S.stats.vRocks = (S.stats.vRocks || 0) + 1;
  }
  function updateRocks(dt) {
    const W = G.world;
    for (let i = rocks.length - 1; i >= 0; i--) {
      const r = rocks[i];
      r.t += dt;
      // 落点跟着目标走到半路为止（后半程定住，看得出落在哪）
      if (r.t < r.T * 0.5 && r.tg && !r.tg.dead) {
        r.tx = r.tg.x;
        r.tz = r.tg.z;
      }
      const k = Math.min(1, r.t / r.T);
      if (r.h) {
        r.h.x = r.x0 + (r.tx - r.x0) * k;
        r.h.z = r.z0 + (r.tz - r.z0) * k;
        r.h.y = r.y0 * (1 - k) + 0.4 * k + Math.sin(k * Math.PI) * 3.2;
        r.h.rx += dt * 6;
        r.h.rz += dt * 4;
      }
      if (k < 1) continue;
      rocks.splice(i, 1);
      if (r.h) W.kvOff(r.h);
      const B = r.ctx.minion.vx, R = B.r * Math.sqrt(r.ctx.area);
      let n = 0;
      for (const e of S.enemies) {
        if (e.dead || e.execLock || dist(e.x, e.z, r.tx, r.tz) - e.r > R) continue;
        G.hitEnemy(e, r.ctx, 1, { ang: Math.atan2(e.x - r.tx, e.z - r.tz), w: 1, kb: 1.1, poise: 9, quiet: true, minion: r.m });
        n++;
        // 砸中嘲讽（守像还在时）：同一个敌人每 tauntCd 秒最多一次
        if (B.taunt > 0 && r.m && !r.m.dead && !e.dead && !(S.time - (e.rockTauntAt === undefined ? -1e9 : e.rockTauntAt) < B.tauntCd) && G.tauntEnemy && G.tauntEnemy(e, r.m, B.taunt, B.tauntBoss)) {
          e.rockTauntAt = S.time;
          S.stats.vRockTaunts = (S.stats.vRockTaunts || 0) + 1;
        }
      }
      W.smashFx(r.tx, r.tz, R, G.vr() * TAU);
      W.decal(5, r.tx, r.tz, R * 0.8, G.vr() * TAU, 0x9fe8da, 2.2);
      if (dist(r.tx, r.tz, P.x, P.z) < 14) W.shake(0.12);
      G.sfx(n ? 'impact' : 'hit', { type: 'phys', w: 1, crit: false });
      S.stats.vRockHits = (S.stats.vRockHits || 0) + n;
    }
  }
  function clearRocks() {
    for (const r of rocks) if (r.h && G.world) G.world.kvOff(r.h);
    rocks.length = 0;
  }
  G.minionRocks = () => rocks.length; // 测试用

  // ---------- 刻式「磐垒」的护域 / 骸弓的箭：召唤物身上的刻式件 ----------
  function vfxOff(m) {
    linkOff(m);
    if (!m.vfx || !G.world.kvOff) return;
    for (const h of m.vfx) G.world.kvOff(h);
    m.vfx = null;
    linkOff(m);
  }
  function bastionFx(m) {
    const W = G.world, B = m.ctx.minion.vx;
    if (!W.kv) return;
    // skill-b1：护域只画边——一圈魂火青的细线 + 外沿一圈小石碑（画进形状批）；原来是半透明的罩子 + 6 米的浅色宽符环
    // 磐垒改版（2026-11-25）：再铺一层很淡的友方青色（加色 6%，符环着色器的「铺底」，k < 0），跟着守像走；预警圈的红照样看得清
    if (!m.vfx) m.vfx = [W.kv('glyph', { hex: ALLY_HEX, y: 0.06, k: 1, edge: 1, stones: 8, ew: 0.06 }), W.kv('glyph', { hex: ALLY_HEX, y: 0.03, k: -1 })];
    const a = m.rising > 0 ? 0.35 : 0.7;
    for (const g of m.vfx) {
      g.x = m.x;
      g.z = m.z;
      g.s = B.r * 2;
      g.a = a;
    }
    m.vfx[0].ry += 0.004;
  }
  // 骸弓：射一支骨箭（贯穿 archer.pierce 个），箭归这具仆从（命中算召唤物的）
  function shootArrow(m, e) {
    const A = m.ctx.minion.vx, W = G.world, mi = m.ctx.minion;
    const a = Math.atan2(e.x - m.x, e.z - m.z), dx = Math.sin(a), dz = Math.cos(a);
    G.spawnProjectile({
      owner: 'p', x: m.x + dx * 0.6, z: m.z + dz * 0.6, y0: 1.3, dx, dz, speed: A.speed, r: 0.25, life: (mi.reach + 3) / A.speed, color: 0xe8e0c8,
      ctx: m.ctx, pierce: A.pierce, chain: 0, explode: 0, hit: new Set(), vk: 'arrow', tint: ALLY_HEX, minion: m,
    });
    // 出手的一小撮骨屑放在射手的出手点（W.muzzleWorld，只是画面）；箭的画面也从那里出来再并到弹道上
    const mp = W.muzzleWorld && m.ent ? W.muzzleWorld(m.ent) : { x: m.x + dx * 0.6, y: 1.3, z: m.z + dz * 0.6 };
    if (m.ent) m.ent.bowShots = (m.ent.bowShots | 0) + 1; // 画面：弦在这一帧撒放（world 的 thrallBowPost 数这个）
    W.burst(mp.x, mp.y, mp.z, 0xe8e0c8, 3, 2, 0.15);
    S.stats.vArrows = (S.stats.vArrows || 0) + 1;
  }
  // 骸弓 / 掷岩：离 keep 米以内有醒着的敌人就往后（偏向玩家）退一步。返回 true 表示这一帧在退
  function kite(m, dt, keepR) {
    let th = null, bd = keepR;
    for (const e of S.enemies) {
      if (e.dead || !e.awake) continue;
      const d = dist(e.x, e.z, m.x, m.z) - e.r - m.r;
      if (d < bd) {
        bd = d;
        th = e;
      }
    }
    if (!th) return false;
    let dx = m.x - th.x, dz = m.z - th.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    const px = P.x - m.x, pz = P.z - m.z, pd = Math.hypot(px, pz);
    if (pd > 1.5) {
      dx += (px / pd) * 0.6;
      dz += (pz / pd) * 0.6;
    }
    const l = Math.hypot(dx, dz) || 1;
    turn(m, Math.atan2(dx, dz), 12, dt);
    const ok = step(m, dx / l, dz / l, m.ctx.minion.move * frenzyMul() * dt);
    m.moving = true;
    return ok;
  }

  // 祭司空闲时的一帧：躲预警圈 → 敌人贴身就往玩家那边退 → 焰蓄满了放大招 → 射程内看得见就掷火弹 → 否则走近 / 跟随
  // 返回 true：回到玩家身边重新现身了（这一帧不再往下走）
  function updatePyre(m, i, dt, fz, pi, pn) {
    const mi = m.ctx.minion;
    m.seekT -= dt;
    if (m.seekT <= 0 || (m.target && m.target.dead)) {
      m.seekT = SEEK_GAP;
      const nt = pickCast(m);
      if (nt !== m.target) m.stuckT = 0;
      m.target = nt;
    }
    if (m.braveT > 0) m.braveT -= dt;
    const esc = dodgeDir(m);
    if (esc) {
      turn(m, Math.atan2(esc.x, esc.z), 12, dt);
      step(m, esc.x, esc.z, mi.move * fz * dt);
      m.moving = true;
      return;
    }
    const th = m.braveT > 0 ? null : threat(m);
    if (th) {
      // 退开：背离贴身的敌人，偏向玩家（躲到前排身后）；连续退了一阵还甩不掉就硬着头皮施法
      m.fleeT += dt;
      if (m.fleeT > 1.4) {
        m.fleeT = 0;
        m.braveT = 2.2;
      }
      let dx = m.x - th.x, dz = m.z - th.z;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d;
      dz /= d;
      const px = P.x - m.x, pz = P.z - m.z, pd = Math.hypot(px, pz);
      if (pd > 1.5) {
        dx += (px / pd) * 0.7;
        dz += (pz / pd) * 0.7;
      }
      const l = Math.hypot(dx, dz) || 1;
      turn(m, Math.atan2(dx, dz), 12, dt);
      if (!step(m, dx / l, dz / l, mi.move * fz * dt)) m.braveT = 1.2; // 退无可退
      m.moving = true;
      return;
    }
    m.fleeT = Math.max(0, m.fleeT - dt);
    if (mi.charge && m.charge >= mi.charge.max && m.atkT <= 0 && startBig(m)) return;
    const e = m.target;
    if (e) {
      const d = dist(e.x, e.z, m.x, m.z) - e.r;
      m.losT -= dt;
      if (m.losT <= 0) {
        m.losT = 0.2;
        m.losOk = los(m.x, m.z, e.x, e.z);
      }
      // 看不见目标（隔着墙）又一直绕不过去：先放下它，换别的打
      m.losBad = m.losOk ? 0 : (m.losBad || 0) + dt;
      if (m.losBad > 2.5) {
        m.losBad = 0;
        m.ignore = e;
        m.ignoreT = 2.5;
        m.target = null;
        m.seekT = 0;
        return;
      }
      if (d <= mi.reach && m.losOk) {
        m.stuckT = 0;
        turn(m, Math.atan2(e.x - m.x, e.z - m.z), 10, dt);
        if (mi.mech === 'link') startLink(m, e); // 刻式「魂链」：不掷火弹，接上灼链
        else if (m.atkT <= 0) startBolt(m, e);
        return;
      }
      // 走到射程以内（看不见就再走近些），但不越过 keep：站在后排
      if (!moveTo(m, e.x, e.z, mi.move * fz, m.losOk ? Math.min(mi.reach * 0.85, Math.max(mi.keep, d - 1)) : 2, dt, 0.3) && m.stuckT > STUCK_T) {
        m.ignore = e;
        m.ignoreT = 2.5;
        m.target = null;
        m.seekT = 1;
        m.stuckT = 0;
      }
      return;
    }
    return followIdle(m, i, dt, mi, fz, pi, pn);
  }

  // ---------- 跟随 ----------
  function followSpot(m, idx, n) {
    const W = G.world;
    const back = P.drawFace + Math.PI;
    let a, r;
    if (m.kind === 'colossus') {
      a = back;
      r = 4;
    } else if (m.kind === 'pyre') {
      // 祭司站在玩家身后两侧更远处（idx 是第几位祭司）
      a = back + (idx % 2 ? 0.5 : -0.5) + Math.floor(idx / 2) * 0.25;
      r = 4.6;
    } else {
      a = back + (n > 1 ? (idx - (n - 1) / 2) * (TAU / Math.max(3, n + 1)) : 0.6);
      r = 2.4 + (idx % 2) * 1.2;
    }
    let x = P.x + Math.sin(a) * r, z = P.z + Math.cos(a) * r;
    if (W.walkable(x, z, m.r)) {
      _spot.x = x;
      _spot.z = z;
      return _spot;
    }
    x = P.x + Math.sin(a) * r * 0.45;
    z = P.z + Math.cos(a) * r * 0.45;
    if (W.walkable(x, z, m.r)) {
      _spot.x = x;
      _spot.z = z;
      return _spot;
    }
    // 走廊里两侧都是墙：在玩家身边转圈找一个真正能站的位置（找不到就站在玩家脚边，由停步判定接手）
    return spotNear(r * 0.8, m.r, a);
  }

  // 没有目标时跟着玩家走：走到跟随点（idx / n：同类里第几只、共几只）。走不过去又离得远就回到玩家身边重新现身（返回 true）
  function followIdle(m, i, dt, mi, fz, idx, n) {
    const sp = followSpot(m, idx, n);
    const far = dist(m.x, m.z, sp.x, sp.z);
    const speed = mi.move * fz * (far > 6 ? 1.35 : 1);
    // 跟随点挪远了（玩家走动 / 转身）就重新开始计「走不过去」的时间
    if (Math.abs(sp.x - m.spX) + Math.abs(sp.z - m.spZ) > 1.2) {
      m.spX = sp.x;
      m.spZ = sp.z;
      m.spBest = far;
      m.spT = 0;
    } else if (far < m.spBest - 0.25) {
      m.spBest = far;
      m.spT = 0;
    } else m.spT += dt;
    const nearP = dist(m.x, m.z, P.x, P.z) <= 6;
    if (nearP && (m.spT > 1.0 || m.stuckT > STUCK_T)) {
      // 离玩家不远、却一直挪不近跟随点（走廊里被墙 / 同伴挡着）：就地站好，不对着墙原地踏步
      m.stuckT = 0;
      if (dist(m.x, m.z, P.x, P.z) > 1.2) turn(m, Math.atan2(P.x - m.x, P.z - m.z), 4, dt);
    } else if (!moveTo(m, sp.x, sp.z, speed, m.moving0 ? 0.3 : 1.0, dt)) {
      if (m.stuckT > STUCK_T && !nearP) {
        regroup(m, i, list.length);
        return true;
      }
    } else m.stuckT = 0;
    return false;
  }

  // ---------- 每帧 ----------

  // ---------- 雷塔（storm-tower） ----------
  // 链雷改成的召唤技能（id 仍是 arc）：施放时在准星处放下一座雷塔（刻式「浮塔」跟着你飘），活 tower.dur 秒（吃绵延）。
  // 数值在施放那一刻定下（同英灵：m.expire，refreshAll 不刷新）。每 interval 秒蓄满一次，朝塔 reach 米内看得见的、离塔最近的敌人劈一道雷，
  // 再连锁 chain 次（每跳 tower.jump 米内最近的、这一道还没劈过的）。蓄满时没有敌人就一直蓄着，敌人一进范围马上劈。
  // 原式有生命、会被打碎、定时嘲讽（同守像）；浮塔不挨打（m.noFoe：敌人不选它、弹丸不撞它）、不嘲讽
  function towerSpot(ctx, a, follow) {
    const W = G.world, sk = ctx.sk;
    if (follow) return followPoint(sk.follow, 1);
    const at = spotToward(a.tx, a.tz, sk.range || 12, KIND.tower.r + 0.1);
    return { x: at.x, z: at.z };
  }
  // 浮塔该在的位置：你右后方 side / back 米（撞墙时换到左后方，再不行就在你头顶）。k：0..1 只是给第一帧用的
  const _fp = { x: 0, z: 0 };
  function followPoint(F, k) {
    const W = G.world, f = P.face, s = Math.sin(f), c = Math.cos(f);
    for (const sd of [1, -1]) {
      const x = P.x - s * F.back + c * F.side * sd * k, z = P.z - c * F.back - s * F.side * sd * k;
      if (W.walkable(x, z, 0.2)) {
        _fp.x = x;
        _fp.z = z;
        return _fp;
      }
    }
    _fp.x = P.x;
    _fp.z = P.z;
    return _fp;
  }
  function towersOf(skill) {
    const out = [];
    for (const m of list) if (!m.dead && m.kind === 'tower' && m.skill === skill) out.push(m);
    return out;
  }
  // 这个技能自己的塔还立着（离散掉还有 0.3 秒以上）：按住技能键时不再连着放（game.js）
  G.towerUp = function (skill) {
    for (const m of list) if (!m.dead && m.kind === 'tower' && m.skill === skill && m.expire - S.time > 0.3) return true;
    return false;
  };
  G.castTower = function (ctx, a) {
    if (!S.zone || !ctx.minion) return null;
    const W = G.world, sk = ctx.sk, mi = ctx.minion, T = sk.tower, follow = mi.mech === 'follow';
    const at = towerSpot(ctx, a, follow);
    let old = towersOf(ctx.id), guard = 0;
    while (old.length >= mi.cap && guard++ < 20) {
      old.sort((p, q) => p.born - q.born);
      removeTower(old[0], 'fade'); // 多了替换最老的那座
      old = towersOf(ctx.id);
    }
    const K = KIND.tower, dur = T.dur * ctx.durK;
    const m = {
      kind: 'tower', skill: ctx.id, name: follow ? G.T('浮塔') : K.name, ent: makeEnt('tower'),
      x: at.x, z: at.z, ang: Math.atan2(at.x - P.x, at.z - P.z), r: follow ? 0.4 : K.r, height: follow ? 2.1 : K.height,
      hp: mi.life, maxHp: follow ? 0 : mi.life, dr: mi.dr, armour: mi.armour || 0, res: mi.res || null, dead: false,
      target: null, atkT: 0, tauntCd: mi.taunt ? 1.0 : 0, tauntCdMax: mi.taunt ? mi.taunt.cd : 0,
      state: 'idle', stateT: 0, strikeT: -1, rising: K.rise, riseMax: K.rise, riseClip: true,
      moving: false, stuckT: 0, seekT: 0, hurtT: 0, volley: null, ignore: null, ignoreT: 0,
      navT: 0, navWp: false, navX: 0, navZ: 0, navTx: 0, navTz: 0,
      spX: 0, spZ: 0, spBest: Infinity, spT: 0,
      born: S.time, ctx, expire: S.time + dur, life: dur,
      anchor: !follow, follow, noFoe: follow,
      // 第一道雷：落地之后蓄一次的一半就劈（不当帧劈：连放也不会多劈）。strikeN：劈了几道（每第 heavy.every 道是重雷）
      chargeT: Math.max(T.charge, mi.interval * 0.5), losT: 0, losOk: false, strikeN: 0,
    };
    m.tfx = W.towerOn ? W.towerOn(m.x, m.z, { follow, dur, y: follow ? sk.follow.lift : 0 }) : null;
    W.setEnt(m.ent, m.x, m.z, m.ang);
    list.push(m);
    if (!follow) {
      W.bolt([{ x: P.x, z: P.z }, { x: m.x, z: m.z }], 0xffe45e, true, { v2: true, emit: true }); // 从杖头引下来，落地成塔
      if (W.b3PylonZig) W.b3PylonZig(m.x, m.z, 0xffe45e, true);
    }
    G.sfx('cast');
    S.stats.towers = (S.stats.towers || 0) + 1;
    return m;
  };
  // 拿掉一座塔。how：'fade' 时间到 / 被替换（塔身沉下去散掉）、'break' 被打碎（碎开）、'quiet' 换区域（直接消失）
  function removeTower(m, how) {
    const W = G.world;
    if (m.dead) return;
    m.dead = true;
    m.hp = 0;
    m.target = null;
    if (m.tfx && W.towerOff) W.towerOff(m.tfx, how);
    m.tfx = null;
    if (how !== 'quiet') W.burst(m.x, m.height * 0.8, m.z, 0xffe45e, how === 'break' ? 12 : 6, how === 'break' ? 4 : 2, 0.35);
    W.removeEnt(m.ent);
    const i = list.indexOf(m);
    if (i >= 0) list.splice(i, 1);
  }
  // 塔要劈的目标：reach 米内看得见的、离塔最近的（集火目标在范围内时先劈它）
  function towerTarget(m) {
    const mi = m.ctx.minion, R = mi.reach;
    const f = G.focusTarget();
    if (f && dist(f.x, f.z, m.x, m.z) - f.r <= R && los(m.x, m.z, f.x, f.z)) return f;
    let best = null, bd = R;
    const es = S.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.dead || e.execLock) continue;
      const d = dist(e.x, e.z, m.x, m.z) - e.r;
      if (d <= bd && los(m.x, m.z, e.x, e.z)) {
        bd = d;
        best = e;
      }
    }
    return best;
  }
  const _tp = [];
  // 下一道是不是重雷
  const towerHeavyNext = (m) => !!(m.ctx.sk.tower.heavy && (m.strikeN + 1) % m.ctx.sk.tower.heavy.every === 0);
  function towerStrike(m, first) {
    const W = G.world, ctx = m.ctx, T = ctx.sk.tower, heavy = towerHeavyNext(m), mk = heavy ? T.heavy.k : 1;
    m.strikeN++;
    const hit = new Set();
    _tp.length = 0;
    const pts = [{ x: m.x, z: m.z }];
    let cur = first, jumps = ctx.chain, px = m.x, pz = m.z;
    while (cur) {
      hit.add(cur);
      pts.push({ x: cur.x, z: cur.z });
      const cx = cur.x, cz = cur.z;
      G.hitEnemy(cur, ctx, mk, hitInfo(m, Math.atan2(cx - px, cz - pz)));
      px = cx;
      pz = cz;
      cur = null;
      if (jumps-- <= 0) break;
      let nd = T.jump;
      for (const e of S.enemies) {
        if (e.dead || e.execLock || hit.has(e)) continue;
        const d = dist(e.x, e.z, cx, cz);
        if (d <= nd) {
          nd = d;
          cur = e;
        }
      }
    }
    // 画面：和链雷同一套折线（W.bolt 的 v2），从塔顶起；浮塔一秒快两跳，画成细的小电弧（minor：一闪就灭、火花少，同时最多 4 道）；重雷的落点照常放满
    const y0 = m.tfx ? m.tfx.topY : 2.4;
    if (m.follow) W.bolt(pts, 0xffe45e, true, { y0 });
    else W.bolt(pts, 0xffe45e, false, { v2: true, calm: !heavy, y0 });
    if (m.tfx) m.tfx.fire = heavy || m.follow ? 1 : 0.6;
    // 渊式「电桥」：塔劈下的雷走过的每一段都通电。塔改成每秒一道以后每座塔每 2 秒最多铺一次（铺桥的频率和原来每 2 秒一道一样）
    if (ctx.sk.mech === 'bridge' && G.relicBridges && !(S.time - (m.bridgeT || -99) < 1.95)) {
      m.bridgeT = S.time;
      G.relicBridges(pts, ctx);
    }
    G.sfx('impact', { type: 'light', w: 1, crit: G.lastHit && G.lastHit.crit });
    S.stats.towerStrikes = (S.stats.towerStrikes || 0) + 1;
    S.stats.towerHits = (S.stats.towerHits || 0) + hit.size;
  }
  function updateTower(m, dt, fz) {
    const W = G.world, mi = m.ctx.minion, T = m.ctx.sk.tower;
    if (m.hurtT > 0) m.hurtT -= dt;
    if (m.follow) {
      // 浮塔：平滑地追着你右后方的那个点（不碰撞、不寻路：它是飘着的）
      const F = m.ctx.sk.follow, fp = followPoint(F, 1), k = 1 - Math.exp(-F.lag * dt);
      m.x += (fp.x - m.x) * k;
      m.z += (fp.z - m.z) * k;
      m.ang = P.face;
    }
    if (m.rising > 0) {
      m.rising = Math.max(0, m.rising - dt);
    } else {
      if (m.tauntCd > 0) m.tauntCd = Math.max(0, m.tauntCd - dt);
      if (mi.taunt && canTaunt(m)) {
        m.tauntCd = m.tauntCdMax;
        taunt(m);
      }
      if (m.chargeT > 0) m.chargeT = Math.max(0, m.chargeT - dt * fz);
      const cw = towerHeavyNext(m) ? T.heavy.charge : T.charge; // 蓄的最后这一段亮起来：重雷蓄得长、亮得满
      if (m.chargeT <= cw) {
        // 蓄的最后一段（和蓄满等着时）每 0.2 秒找一次目标；找到了而且蓄满了就劈
        m.losT -= dt;
        if (m.losT <= 0 || (m.target && m.target.dead)) {
          m.losT = 0.2;
          m.target = towerTarget(m);
        }
        if (m.chargeT <= 0 && m.target && !m.target.dead) {
          towerStrike(m, m.target);
          m.chargeT = mi.interval;
          m.target = null;
          m.losT = 0;
        }
      }
    }
    if (m.tfx) {
      const h = m.tfx;
      h.x = m.x;
      h.z = m.z;
      h.ang = m.ang;
      h.rise = m.riseMax > 0 ? 1 - m.rising / m.riseMax : 1;
      const hv = towerHeavyNext(m), cw = hv ? T.heavy.charge : T.charge;
      // 蓄的最后 cw 秒从 0 亮起来（蓄满等着时一直亮着）；普通的一道只亮到 0.55，重雷亮满
      h.charge = m.rising > 0 ? 0 : G.clamp(1 - m.chargeT / cw, 0, 1) * (hv || !T.heavy ? 1 : 0.55);
      h.left = m.expire - S.time;
      h.hp = m.maxHp > 0 ? m.hp / m.maxHp : 1;
    }
    W.setEnt(m.ent, m.x, m.z, m.ang);
  }

  G.updateMinions = function (dt) {
    const W = G.world;
    // 集火目标：过期或死了就清掉；有召唤物时在它头顶标出来
    if (S.focusT > 0) S.focusT -= dt;
    if (S.focus && (S.focus.dead || !(S.focusT > 0))) S.focus = null;
    if (frenzyT > 0) frenzyT = Math.max(0, frenzyT - dt);
    const fz = frenzyMul();
    const lampOn = !!(G.lampAny && G.lampAny()); // 场上有小灯 / 灯海（class-d2b1）
    if (bolts.length) updateBolts(dt); // 祭司倒下了，飞在半路的火弹照样落地
    if (rocks.length) updateRocks(dt); // 守像倒下了，抛在半空的巨石照样落地
    if (boneQ.length) updateBones(dt);
    if (!list.length) {
      setMark(null);
      nearT = 0; // 下一次有召唤物的第一帧就重筛，不用上一批留下的名单（可能是别的区域的怪）
      near.length = 0;
      return;
    }
    setMark(S.focus && !S.focus.dead ? S.focus : null);
    nearT -= dt;
    if (nearT <= 0) {
      nearT = NEAR_GAP;
      refreshNear();
    }

    refreshT -= dt;
    if (refreshT <= 0) {
      refreshT = REFRESH_GAP;
      refreshAll();
    }

    let ti = 0, tn = 0, pi = 0, pn = 0;
    for (let i = 0; i < list.length; i++) {
      if (blade(list[i])) tn++;
      else if (list[i].kind === 'pyre') pn++;
    }

    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (!m || m.dead) continue;
      if (m.expire && S.time >= m.expire) {
        expireMinion(m);
        continue;
      }
      if (m.kind === 'tower') {
        updateTower(m, dt, fz * (lampOn ? G.lampHaste(m) : 1));
        continue;
      }
      const K = KIND[m.kind];
      const mi = m.ctx.minion;
      m.moving = false;
      if (m.hurtT > 0) m.hurtT -= dt;
      if (m.ignoreT > 0) m.ignoreT -= dt;
      if (m.atkT > 0) m.atkT -= dt * fz * (lampOn ? G.lampHaste(m) : 1); // 提灯的小灯 / 灯海里攻速更快（class-d2b1）
      if (m.tauntCd > 0) m.tauntCd = Math.max(0, m.tauntCd - dt);

      if (m.rising > 0) {
        m.rising -= dt;
        if (!m.riseClip) W.setEntScale(m.ent, (0.25 + 0.75 * G.clamp(1 - m.rising / m.riseMax, 0, 1)) * (m.size || 1));
        if (m.rising <= 0) {
          m.rising = 0;
          if (!m.riseClip) W.setEntScale(m.ent, m.size || 1);
        }
      } else if (!P.dead && m.ext) {
        m.moving = m.ext.st === 2; // 万灯归魂的冲锋途中：走位和出手由 game.js 推
      } else if (!P.dead) {
        if (dist(m.x, m.z, P.x, P.z) > LEASH) {
          regroup(m, i, list.length);
          continue;
        }
        if (m.state !== 'idle') {
          // 出手中：站定，到命中帧结算
          const t0 = m.strikeT;
          m.stateT -= dt;
          if (t0 >= 0) {
            m.strikeT -= dt;
            if (m.strikeT < 0) {
              if (m.state === 'attack') {
                if (m.kind !== 'pyre') strike(m);
                else if (m.target && !m.target.dead) throwBolts(m, m.target);
              } else if (m.state === 'meteor') castMeteor(m);
              else taunt(m);
            }
          }
          if (m.state === 'beam') {
            if (m.stateT > 0) updateBeam(m, dt);
            if (m.stateT <= 0 && m.beamOn) endBeam(m);
          } else if (m.state === 'meteor') turn(m, Math.atan2(m.bigX - m.x, m.bigZ - m.z), 6, dt);
          else if (m.target && !m.target.dead) turn(m, Math.atan2(m.target.x - m.x, m.target.z - m.z), 6, dt);
          if (m.stateT <= 0) {
            m.state = 'idle';
            m.strikeT = -1;
          }
        } else if (m.kind === 'pyre') {
          if (updatePyre(m, i, dt, fz, pi, pn)) continue;
        } else {
          m.seekT -= dt;
          if (m.seekT <= 0 || (m.target && m.target.dead)) {
            m.seekT = SEEK_GAP;
            const nt = pickTarget(m);
            if (nt !== m.target) m.stuckT = 0;
            m.target = nt;
          }
          const e = m.target;
          const esc = dodger(m) ? dodgeDir(m) : null;
          if (esc) {
            // 仆从身手灵活：看清小怪的预警圈之后会闪出去（守像太慢不躲；首领的招式也不躲，照样要吃）
            turn(m, Math.atan2(esc.x, esc.z), 12, dt);
            step(m, esc.x, esc.z, mi.move * fz * dt);
            m.moving = true;
          } else if (m.kind === 'colossus' && canTaunt(m)) startTaunt(m);
          else if (mi.mech === 'bastion') {
            // 刻式「磐垒」：和原式一样走到敌人身边扛着（嘲讽在上面），只是从不出手，伤害 0；没有敌人就跟着你。
            // 召唤师机器人（衔星巨兽，层级 2）：落脚点限在你身边 4 米时，被嘲讽的首领连招砸在你身上，倒下 2.67 次；走过去扛 0 次（原式 0.67）
            if (e) {
              if (moveTo(m, e.x, e.z, mi.move * fz, e.r + m.r + Math.max(mi.reach, mi.radius * 0.7) * 0.85, dt, 0.45)) {
                m.stuckT = 0;
                turn(m, Math.atan2(e.x - m.x, e.z - m.z), 6, dt);
              } else if (m.stuckT > STUCK_T) {
                m.ignore = e;
                m.ignoreT = 2.5;
                m.target = null;
                m.seekT = 1;
                m.stuckT = 0;
              }
            } else if (followIdle(m, i, dt, mi, fz, 0, 1)) continue;
          } else if ((mi.mech === 'archer' || mi.mech === 'boulder') && e) {
            // 刻式「骸弓」/「掷岩」：保持距离；射程内看得见就出手，否则走近到射程的八成
            const d = dist(e.x, e.z, m.x, m.z) - e.r;
            m.losT = (m.losT || 0) - dt;
            if (m.losT <= 0) {
              m.losT = 0.2;
              m.losOk = los(m.x, m.z, e.x, e.z);
            }
            if (!kite(m, dt, mi.mech === 'archer' ? mi.vx.flee : 2.6)) {
              if (d <= mi.reach && m.losOk) {
                m.stuckT = 0;
                turn(m, Math.atan2(e.x - m.x, e.z - m.z), 10, dt);
                if (m.atkT <= 0) startAttack(m, e);
              } else if (!moveTo(m, e.x, e.z, mi.move * fz, m.losOk ? Math.max(mi.vx.keep, mi.reach * 0.8) : 2, dt, 0.3) && m.stuckT > STUCK_T) {
                m.ignore = e;
                m.ignoreT = 2.5;
                m.target = null;
                m.seekT = 1;
                m.stuckT = 0;
              }
            }
          } else if (e) {
            const gap = m.kind === 'colossus' ? Math.max(mi.reach, mi.radius * 0.7) : mi.reach;
            const stop = e.r + m.r + gap * 0.85;
            if (moveTo(m, e.x, e.z, mi.move * fz, stop, dt, 0.45)) {
              m.stuckT = 0;
              turn(m, Math.atan2(e.x - m.x, e.z - m.z), 10, dt);
              if (m.atkT <= 0) startAttack(m, e);
            } else if (m.stuckT > STUCK_T) {
              m.ignore = e;
              m.ignoreT = 2.5;
              m.target = null;
              m.seekT = 1;
              m.stuckT = 0;
            }
          } else if (followIdle(m, i, dt, mi, fz, blade(m) ? ti : 0, tn)) continue;
        }
        if (blade(m)) ti++;
        else if (m.kind === 'pyre') pi++;
        separate(m, dt);
      }
      m.moving0 = m.moving;
      if (mi.mech === 'bastion') bastionFx(m); // 刻式「磐垒」的护域跟着守像走
      // 站在玩家和镜头之间（镜头在 +z 一侧俯视）、身子正好盖住玩家：镂空显示，玩家不会被挡没
      if (W.allyOcclude) {
        const oz = m.z - P.z;
        W.allyOcclude(m.ent, !P.dead && oz > 0.1 && oz < m.height * 0.95 && Math.abs(m.x - P.x) < m.r + 0.6, dt);
      }
      W.setEnt(m.ent, m.x, m.z, m.ang);
      W.animEnt(m.ent, dt, m.moving, S.time);
    }
  };
})();
