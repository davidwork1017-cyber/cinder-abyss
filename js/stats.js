'use strict';
// 战斗数据（play-stats，docs/stats.md）：记下玩家自己打出来的数字——每场首领战、每次进区、每个职业各技能的累计——只存在这台设备上，
// 在设置里导出成一段文字，拿来看平衡（机器人测的只能参考）。解码：node tools/stats/report.mjs。
//
// 规矩：
//   - 只读模拟：不取随机数、不写 G.save、不改敌人和玩家身上的任何字段。开不开，同一个种子打出来逐位相同。
//   - 钩子在命中 / 出手的必经之路上：不建对象、不拼字符串。每个来源（技能 id）一行定长数组，这一区第一次用到时才建；JSON 只在进出区、首领战结束时拼。
//   - 存在自己的键里（cinder-abyss-stats-<第几栏>），跟着存档走：G.persist 写成了才写；删角色进回收位、恢复时一起回来。
//   - 一栏最多 CAP 个字符，满了先丢最早的。存储满了让存档先写：丢最早的数据，再把存档写一遍（room）。
//   - 自动测试默认不记（navigator.webdriver、window.__skipTitle、window.__noStory）；window.__stats = true 或 G.pstats.enable(true) 打开。
(function () {
  const G = window.G;
  const VER = 1; // 记录的格式版本
  const CAP = 300 * 1024; // 一栏最多多少个字符
  const MAX_FIGHTS = 200; // 最多留几场首领战
  const VISIT_KEEP = 0.35; // 满了先丢最早的进区记录，丢到它们占不到 CAP 的这个比例，再丢最早的首领战
  const MIN_VISIT = 3; // 待了不到几秒、什么也没干的进区不记
  const AUTO_T = 60; // 没有别的事发生时，隔多少秒把打到一半的也写一次（网页崩了最多丢这么多）
  const KEY = 'cinder-abyss-stats-', TRASH = KEY + 'trash', BAK = KEY + 'bak';
  const key = (i) => KEY + (i + 1);

  // ---------- 存储（每一次读写都可能抛错：隐私模式、满了） ----------
  const get = (k) => {
    try {
      return window.localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  };
  const put = (k, v) => {
    try {
      window.localStorage.setItem(k, v);
      return true;
    } catch (e) {
      return false;
    }
  };
  const del = (k) => {
    try {
      window.localStorage.removeItem(k);
    } catch (e) {}
  };

  // ---------- 版本 ----------
  // 没有构建步骤，塞不进提交号：记「页面的 Last-Modified（GitHub Pages 上就是上线时刻）/ 数值表的指纹」，report.mjs 按时刻对回提交。
  // 指纹只算数字和键名（不算文字）：中英文一样，改了数值就变
  let ver = null;
  function build() {
    if (ver) return ver;
    let h = 2166136261;
    const eat = (s) => {
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    };
    const walk = (o, d) => {
      if (typeof o === 'number') eat(String(o));
      else if (o && typeof o === 'object' && d < 9) for (const k of Object.keys(o)) eat(k), walk(o[k], d + 1);
    };
    for (const k of ['SKILLS', 'VARIANTS', 'SUPPORTS', 'BASES', 'AFFIXES', 'RELIC_MECH', 'BOSSES', 'MOBS', 'PIN', 'BALANCE', 'BUILDUP', 'POISE', 'BLEED', 'ULT', 'GATE', 'HUNT', 'LOOT']) walk(G[k], 0);
    const t = Date.parse(document.lastModified);
    ver = (t > 0 && Date.now() - t > 10000 ? new Date(t).toISOString().slice(0, 16) + 'Z' : '?') + '/' + (h >>> 0).toString(36);
    return ver;
  }

  // ---------- 内存 ----------
  const on0 = window.__stats === true || !(navigator.webdriver || window.__skipTitle || window.__noStory);
  let cur = 0; // 现在记的是哪一栏（下标 0–5）
  let fights = [], visits = []; // 记完的：一条一段 JSON 文本，从早到晚
  let tot = {}; // { 职业: { 来源: [出手, 秒, 命中, 伤害] } }，不含正在进行的这一区
  let lost = [0, 0]; // 满了丢掉的：首领战、进区
  let V = null; // 正在进行的这一区
  let live = []; // 正在打的首领（最多一两个）
  let dirty = false, wroteT = 0;

  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const r1 = (v) => Math.round(num(v) * 10) / 10;
  const r3 = (v) => Math.round(num(v) * 1000) / 1000;

  // 一行：0 出手 1 秒数 2–4 命中 5–7 伤害（小怪 / 精英 / 首领）
  function row(map, id) {
    let a = map.get(id);
    if (!a) map.set(id, (a = new Float64Array(8)));
    return a;
  }
  const clsId = () => (G.save && typeof G.save.cls === 'string' ? G.save.cls : '-');

  // 此刻的装备和技能（一场首领战开头记一份）
  function gear() {
    const S = G.save, P = G.player;
    let il = 0, n = 0;
    const r = [0, 0, 0, 0, 0], u = [];
    for (const k of G.SLOTS) {
      const it = S.equip && S.equip[k];
      if (!it) continue;
      il += num(it.ilvl);
      n++;
      if (r[it.rarity] !== undefined) r[it.rarity]++;
      if (it.uq || it.rq) u.push(it.uq || it.rq);
    }
    const w = S.equip && S.equip.weapon, B = w && G.BASES.weapon[w.baseIdx | 0];
    const card = (id) => [id, (S.skills && S.skills[id]) || 0, (S.variants && S.variants[id]) || '', ((S.sockets && S.sockets[id]) || []).filter(Boolean)];
    return {
      w: B ? [B.type, num(w.ilvl), num(w.rarity)] : null,
      il: n ? r1(il / n) : 0, n, r, u, off: G.lvlOffCount ? G.lvlOffCount() : 0,
      hp: Math.round(num(P.maxLife)), pt: (S.passives || []).length,
      bar: (S.bar || []).filter(Boolean).map(card), bs: ((S.sockets && S.sockets[G.BASIC_CARD]) || []).filter(Boolean),
    };
  }

  // ---------- 首领战 ----------
  function fightOf(e) {
    for (let i = 0; i < live.length; i++) if (live[i].e === e) return live[i];
    return null;
  }
  function startFight(e) {
    if (!V || e.dead || G.player.dead || fightOf(e)) return;
    const s = G.state, seal = s.run && s.run.seal;
    live.push({
      e, o: null, at: Date.now(), t: 0, r: 0, th: -1, h0: e.hp / e.maxHp, mh: e.maxHp, sk: new Map(), tk: [0, 0, 0], fl: [0, 0],
      br: 0, brT: 0, bk: false, ph: Math.max(e.gate | 0, e.phase | 0), phs: [], by: null,
      head: {
        k: e.bossKind || e.type, z: V.z, a: V.a, ti: V.ti, lv: num(e.level), ec: e.echo ? 1 : undefined, pin: e.pin ? 1 : undefined,
        sl: seal ? [seal.g].concat(seal.mods.map((m) => (m.el ? m.id + ':' + m.el : m.id))) : undefined, c: clsId(), L: G.save.level | 0, g: gear(),
      },
    });
  }
  function fightJson(f, o) {
    const sk = {};
    for (const [id, a] of f.sk) sk[id] = [a[0], r1(a[1]), a[4], Math.round(a[7])];
    return JSON.stringify(Object.assign({ v: VER, b: build(), at: Math.round(f.at / 1000) }, f.head, {
      o: f.o || o, t: r1(f.t), r: r1(f.r), th: f.th < 0 ? undefined : r1(f.th), mh: Math.round(f.mh), h0: r3(f.h0), h1: r3(Math.max(0, f.e.hp) / f.mh),
      sk, tk: f.tk.map(Math.round), fl: f.fl, br: [f.br, r1(f.brT)], phases: f.phs.length ? f.phs : undefined, by: f.by || undefined,
    }));
  }
  // 打完的收进列表。o：没有结果的那些（没打完就走了）记成什么
  function endFights(o) {
    for (const f of live) fights.push(fightJson(f, o));
    if (live.length) dirty = true;
    live.length = 0;
    while (fights.length > MAX_FIGHTS) fights.shift(), lost[0]++;
  }

  // ---------- 一次进区 ----------
  const busy = (v) => !!v && (v.t >= MIN_VISIT || v.k[0] + v.k[1] + v.k[2] > 0 || v.sk.size > 0);
  function visitJson(v) {
    const sk = {};
    for (const [id, a] of v.sk) sk[id] = [a[0], r1(a[1]), a[2], a[3], a[4], Math.round(a[5]), Math.round(a[6]), Math.round(a[7])];
    return JSON.stringify({
      v: VER, b: build(), at: Math.round(v.at / 1000), z: v.z, a: v.a, ti: v.ti, lv: v.lv, c: v.c, L: [v.L, G.save.level | 0], t: r1(v.t), r: r1(v.r),
      k: v.k, d: v.d.length ? v.d : undefined, m: v.m.length ? v.m : undefined, tk: v.tk.map(Math.round), fl: v.fl, sk,
    });
  }
  function addTot(T, v) {
    const C = T[v.c] || (T[v.c] = {});
    for (const [id, a] of v.sk) {
      const q = C[id] || (C[id] = [0, 0, 0, 0]);
      q[0] += a[0];
      q[1] = r1(q[1] + a[1]);
      q[2] += a[2] + a[3] + a[4];
      q[3] = Math.round(q[3] + a[5] + a[6] + a[7]);
    }
  }
  function endVisit() {
    if (!V) return;
    endFights('leave');
    if (busy(V)) {
      visits.push(visitJson(V));
      addTot(tot, V);
      dirty = true;
    }
    V = null;
  }

  // ---------- 写 ----------
  const size = (l) => l.reduce((s, x) => s + x.length + 1, 0);
  // 整份文本。正在进行的也带上（结果记 quit = 打到一半关了页面）：页面还开着的话，下次写时它们会变成打完的样子，不会重复
  function text(max) {
    const f = live.map((x) => fightJson(x, 'quit')), v = busy(V) ? [visitJson(V)] : [];
    let T = tot;
    if (v.length) addTot((T = JSON.parse(JSON.stringify(tot))), V);
    const tt = JSON.stringify(T);
    let nf = size(fights), nv = size(visits);
    const rest = tt.length + size(f) + size(v) + 80;
    while (nf + nv + rest > max && (visits.length || fights.length)) {
      const V0 = visits.length && (nv > max * VISIT_KEEP || !fights.length);
      const x = (V0 ? visits : fights).shift();
      if (V0) nv -= x.length + 1;
      else nf -= x.length + 1;
      lost[V0 ? 1 : 0]++;
    }
    return '{"v":' + VER + ',"f":[' + fights.concat(f).join(',') + '],"a":[' + visits.concat(v).join(',') + '],"t":' + tt + ',"lost":' + JSON.stringify(lost) + '}';
  }
  const empty = () => !fights.length && !visits.length && !live.length && !busy(V);
  function write() {
    if (empty()) return true;
    let max = CAP;
    for (let i = 0; i < 4; i++, max /= 2) if (put(key(cur), text(max))) return true;
    return false;
  }
  function parse(txt) {
    try {
      const o = JSON.parse(txt);
      if (!o || o.v !== VER || !Array.isArray(o.f) || !Array.isArray(o.a)) return null;
      return o;
    } catch (e) {
      return null;
    }
  }
  function adopt(txt) {
    const o = txt ? parse(txt) : null;
    fights = o ? o.f.map((x) => JSON.stringify(x)) : [];
    visits = o ? o.a.map((x) => JSON.stringify(x)) : [];
    tot = o && o.t && typeof o.t === 'object' ? o.t : {};
    lost = o && Array.isArray(o.lost) ? [num(o.lost[0]), num(o.lost[1])] : [0, 0];
    dirty = false;
  }

  const ST = (G.pstats = {
    on: on0,
    CAP, MAX_FIGHTS, KEYS: { slot: key, trash: TRASH, bak: BAK },
    // 测试用：中途打开 / 关掉。打开时从现在站着的这一区记起；关掉时没写的直接丢
    enable(v) {
      ST.on = !!v;
      V = null;
      live.length = 0;
      adopt(null);
      if (ST.on) {
        ST.load(G.slots.cur(), true);
        ST.enter();
      }
      return ST.on;
    },

    // ---------- 钩子（调用方先看 G.pstats.on） ----------
    // 打掉敌人 v 点生命（真正扣掉的，不含打穿的部分）。ctx.src：异常、渊契触发的来源；没有就按技能 id
    hit(e, ctx, v) {
      if (!V) return;
      if (!(v > 0)) v = 0;
      const id = ctx.src || ctx.id || 'other', c = e.isBoss ? 2 : e.elite ? 1 : 0;
      let a = row(V.sk, id);
      a[2 + c]++;
      a[5 + c] += v;
      if (c !== 2) return;
      let f = fightOf(e);
      if (!f) {
        startFight(e); // 首领醒来那一帧之前先挨了一下
        if (!(f = fightOf(e))) return;
        f.h0 = Math.min(1, (e.hp + v) / e.maxHp);
      }
      if (f.th < 0) f.th = f.t;
      a = row(f.sk, id);
      a[4]++;
      a[7] += v;
    },
    // 封顶还回去的那一截（角色技打首领）
    giveBack(e, id, v) {
      if (!V || !(v > 0)) return;
      row(V.sk, id)[7] -= v;
      const f = fightOf(e);
      if (f) row(f.sk, id)[7] -= v;
    },
    // 出手一次（连招每一段、持续施放每一跳、每一发各算一次）
    cast(id) {
      if (!V) return;
      row(V.sk, id)[0]++;
      for (let i = 0; i < live.length; i++) row(live[i].sk, id)[0]++;
    },
    took(v) {
      if (!V) return;
      V.tk[0] += v;
      V.tk[1]++;
      if (v > V.tk[2]) V.tk[2] = v;
      for (let i = 0; i < live.length; i++) {
        const q = live[i].tk;
        q[0] += v;
        q[1]++;
        if (v > q[2]) q[2] = v;
      }
    },
    flask(kind) {
      if (!V) return;
      const i = kind === 'life' ? 0 : 1;
      V.fl[i]++;
      for (const f of live) f.fl[i]++;
    },
    // 玩家倒下。首领战这时候只记下结果，等重生再收：倒下以后它被身上的持续伤害烧死，还算打赢
    died(src, dtype) {
      if (!V) return;
      const o = src && src.owner && src.owner.type ? src.owner : src && src.type ? src : null;
      const by = o ? (o.mini ? 'mini:' : '') + o.type : 'env:' + (dtype || 'phys');
      V.d.push([r1(V.t), by]);
      for (const f of live) {
        f.o = 'death';
        f.by = by;
      }
    },
    respawn() {
      if (V) endFights('leave');
    },
    wake(e) {
      if (!V) return;
      if (e.isBoss) startFight(e);
      else if (e.mini) V.mw.set(e, V.t);
    },
    kill(e) {
      if (!V) return;
      V.k[e.isBoss ? 2 : e.elite ? 1 : 0]++;
      if (e.mini) {
        const D = e.mini.def || {};
        V.m.push([D.model || D.base || e.type, r1(V.t - (V.mw.has(e) ? V.mw.get(e) : V.t))]);
      }
      const f = e.isBoss && fightOf(e);
      if (!f) return;
      f.o = 'kill';
      f.by = null;
      live.splice(live.indexOf(f), 1);
      fights.push(fightJson(Object.assign({}, f, { e: { hp: 0 } })));
      while (fights.length > MAX_FIGHTS) fights.shift(), lost[0]++;
      dirty = true; // 跟着首领倒下那次存档一起写
    },
    leave: endVisit,
    enter() {
      const s = G.state, z = s.zone && s.zone.def;
      if (!z || !G.save) return;
      V = {
        at: Date.now(), z: z.id, a: z.area | 0, ti: s.tier | 0, lv: num(s.zone.level), c: clsId(), L: G.save.level | 0, t: 0, r: 0,
        k: [0, 0, 0], d: [], m: [], mw: new Map(), tk: [0, 0, 0], fl: [0, 0], sk: new Map(),
      };
    },
    // 每帧一次。dt 游戏时间，raw 真实时间（顿帧、慢动作时 dt 小）；面板开着、暂停、大招演出时不走
    tick(dt, raw) {
      if (!V) return;
      V.t += dt;
      V.r += raw;
      const P = G.player, c = P.dead || !P.cast || !P.cast.id ? null : P.cast;
      if (c) row(V.sk, c.id)[1] += dt;
      for (let i = 0; i < live.length; i++) {
        const f = live[i], e = f.e;
        if (f.o) continue;
        f.t += dt;
        f.r += raw;
        if (c) row(f.sk, c.id)[1] += dt;
        const b = e.brokenT > 0;
        if (b) f.brT += dt;
        if (b && !f.bk) f.br++;
        f.bk = b;
        const g = Math.max(e.gate | 0, e.phase | 0); // 转阶段的门槛（boss-phase）/ 熄烛者的阶段
        if (g > f.ph) {
          f.ph = g;
          f.phs.push({ at: r3(e.hp / e.maxHp), t: r1(f.t) });
        }
      }
    },

    // ---------- 跟着存档走（game.js 的栏位操作里调） ----------
    // 读档：i 栏，有没有存档，存档原文是不是和备份一样
    load(i, has, isBak) {
      V = null;
      live.length = 0;
      cur = i;
      let t = get(key(i));
      if (!has && t) {
        // 存档没了、数据还在：第 1 栏的挪进备份（存档从 -bak 放回来时再取），别的栏跟着存档一起没
        if (i === 0) put(BAK, t);
        del(key(i));
        t = null;
      }
      if (!t && i === 0 && isBak && (t = get(BAK))) put(key(i), t);
      adopt(t);
    },
    // 第 1 栏的存档写备份时（只有一次）：数据也备一份
    backup() {
      const t = get(key(0));
      if (t && get(BAK) === null) put(BAK, t);
    },
    // G.persist 写成了以后调：有新记录才写；平时隔 AUTO_T 秒写一次打到一半的
    saved(i) {
      if (i !== cur) return;
      const t = V ? V.r : 0;
      if (t < wroteT) wroteT = 0; // 换了区
      if (!dirty && !(t - wroteT > AUTO_T)) return;
      wroteT = t;
      if (write()) dirty = false;
    },
    // k 栏删掉了：数据跟进回收位（顶掉原来那份，和存档一样）。正在玩的角色先把手上的并进去
    trash(k) {
      if (k === cur) endVisit();
      const t = k === cur && !empty() ? text(CAP) : get(key(k));
      del(key(k));
      del(TRASH);
      if (t) put(TRASH, t);
      if (k === cur) {
        adopt(null);
        ST.enter(); // 「删除这个角色」当场换成新角色、人还站在原地：从头记
      }
    },
    // 恢复到 k 栏（调用方随后重载页面）
    untrash(k) {
      const t = get(TRASH);
      del(TRASH);
      del(key(k));
      if (t) put(key(k), t);
      if (k === cur) ST.load(k, true);
    },
    // 空栏 k 里新建了角色：清掉以前留下的
    fresh(k) {
      del(key(k));
      if (k === cur) adopt(null);
    },
    // 还没存过的新角色改落在 k 栏
    move(k) {
      cur = k;
      del(key(k));
    },
    // 存档写不进去（存储满了）：各份数据里最大的一份丢掉早的一半，再试一次；都小到没什么可丢了就算了。返回写成了没有
    room(k, v) {
      for (let n = 0; n < 24; n++) {
        let bk = null, bt = null;
        for (const x of [key(0), key(1), key(2), key(3), key(4), key(5), TRASH, BAK]) {
          const t = get(x);
          if (t && (!bt || t.length > bt.length)) bk = x, bt = t;
        }
        if (!bt) return false;
        const o = bt.length > 4000 ? parse(bt) : null;
        del(bk);
        if (o && (o.f.length > 1 || o.a.length > 1)) {
          const f = o.f.length >> 1, a = o.a.length >> 1;
          if (bk === key(cur)) fights.splice(0, f), visits.splice(0, a);
          const L = Array.isArray(o.lost) ? o.lost : [0, 0];
          o.lost = [num(L[0]) + f, num(L[1]) + a];
          if (bk === key(cur)) lost = o.lost.slice();
          o.f.splice(0, f);
          o.a.splice(0, a);
          put(bk, JSON.stringify(o));
        }
        if (put(k, v)) return true;
      }
      return false;
    },

    // ---------- 导出 / 清空（设置页） ----------
    // { slots: 各栏的数据 }。正在玩的这一栏用内存里最新的（不用等下一次存档）
    data() {
      const L = G.slots.list().slots, out = [];
      for (let i = 0; i < G.SLOT_N; i++) {
        const t = i === cur && !empty() ? text(CAP) : get(key(i)), o = t ? parse(t) : null;
        if (!o) continue;
        const s = L[i] || {};
        out.push({ slot: i + 1, cur: i === cur ? 1 : 0, cls: i === cur ? clsId() : s.cls || '-', level: i === cur ? G.save.level | 0 : s.level | 0, d: o });
      }
      return { v: VER, at: Math.round(Date.now() / 1000), b: build(), slots: out };
    },
    // 记了多少：首领战、进区（设置页的说明行用）
    count() {
      let f = 0, a = 0;
      for (const s of ST.data().slots) (f += s.d.f.length), (a += s.d.a.length);
      return { f, a };
    },
    json: () => JSON.stringify(ST.data()),
    // 「CINDER-STATS v1 <z|j><长度>.<校验> <base64> END」。z = deflate-raw 压过，j = 浏览器没有 CompressionStream，原样。
    // 长度和校验（FNV-1a）用来认出粘贴时被截断的
    async pack() {
      let by = new TextEncoder().encode(ST.json()), kind = 'j';
      if (window.CompressionStream) {
        try {
          const s = new Blob([by]).stream().pipeThrough(new CompressionStream('deflate-raw'));
          by = new Uint8Array(await new Response(s).arrayBuffer());
          kind = 'z';
        } catch (e) {
          /* 老浏览器没有 deflate-raw：不压 */
        }
      }
      let bin = '';
      for (let i = 0; i < by.length; i += 8192) bin += String.fromCharCode.apply(null, by.subarray(i, i + 8192));
      const b64 = btoa(bin);
      let h = 2166136261;
      for (let i = 0; i < b64.length; i++) h = Math.imul(h ^ b64.charCodeAt(i), 16777619);
      return 'CINDER-STATS v1 ' + kind + b64.length + '.' + (h >>> 0).toString(36) + ' ' + b64 + ' END';
    },
    // 清空：所有角色的都清，从现在站着的这一区重新记
    clear() {
      for (let i = 0; i < G.SLOT_N; i++) del(key(i));
      del(TRASH);
      del(BAK);
      V = null;
      live.length = 0;
      adopt(null);
      ST.enter();
    },
  });

  if (on0) build(); // 趁数值表还没被这一局改过（刻式会换掉技能的数值）

  // 关页面、切到后台：打到一半的也写下来。比 main.js 的存档监听先注册，存档那次就会带上
  const now = () => {
    if (ST.on && !empty()) dirty = true;
  };
  window.addEventListener('pagehide', now, true);
  window.addEventListener('beforeunload', now, true);
  document.addEventListener('visibilitychange', () => document.hidden && now(), true);
})();
