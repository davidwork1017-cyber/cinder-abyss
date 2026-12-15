// 开放式地图（map-open）：第 1 区灰烬荒原默认用它；网址带 ?openmap=0 时不加载这个文件（index.html），回到原来的布局。
// 第 1 区（灰烬荒原）的地形换成 GEN.open：一整片连着的荒原，而不是房间 + 走廊。
//
// 做法：在 ~180 × 150 m 的场地上撒点、切 Voronoi 格子，每个格子是 spec 里的一个「房间」（寻路 W.navNext、刷怪、宝箱、异兆照旧按房间工作），
// 相邻格子之间的边界大多敞开（门 = 边界上离障碍最远的点），所以走起来是一整片地；地形负责塑形：
//   - 几块格子整块抬成岩台（不可走），边上用一串圆形岩块咬出不规则的轮廓；
//   - 一条熔岩河沿 Voronoi 边从西到东横穿，只留两座石桥；
//   - 一道岩脊从岩台或场地边伸进来，挡出不同的路线；
//   - 格子里零星的岩块、枯树、残墙（小，避开门和格子芯，不卡寻路）。
// 起点在南边一个半圆的凹口（路标石在旁边），首领场地在北边一道关口后面，场地后面立着最高的地标（烬塔）。
// 布局只用种子随机源 R（= mulberry32(seed)，和其它生成器一样），外观只用 zone.vseed 起的伪随机，不碰 Math.random。
(function () {
  'use strict';
  const T = THREE;
  const W = G.world, L = W._terrLab();
  const { GEN, ZONE_TERRAIN, MAT, primSd, primBox, mulberry32, lvFor } = L;
  const TAU = Math.PI * 2;
  // 文案：开放式地图没有「路」。按区域：quest = 主线里这一区那一步的 id（开放图时换成 on.l1 / l2，关掉换回原来的）；intro：开场卡片里那句（只有灰烬荒原有）。
  // 新手提示、帮助页在 ui.js 按 G.openOn(id) / G.openMap 选。各区（P2）在自己那一行加，没有要换的文案就不写
  const TXT = {
    // map-big：灰烬荒原分成三片（熔岩原 → 焦木村 → 炉口关），每片出口有守关的小首领
    ash: {
      quest: 'ash_gate',
      on: { l1: G.T('穿过荒原找到首领'), l2: G.T('打倒出口的守关者，首领在炉口关'), intro: G.T('打倒每片地图出口的守关者，一路走到炉口关，击败那里的首领。') },
      off: { intro: G.T('沿着路一直向前，击败盘踞在尽头的首领。') },
    },
    // frost（P2）
    // storm（P2）
    // abyss（P2）
    // rift（P2）
  };
  for (const id in TXT) {
    const t = TXT[id];
    t.q = (G.QUEST && t.quest && G.QUEST.find((x) => x.id === t.quest)) || null;
    t.old = t.q ? { l1: t.q.l1, l2: t.q.l2 } : null;
    t.p = null;
    if (t.off && t.off.intro) for (const p of document.querySelectorAll('p')) if (p.innerHTML.indexOf(t.off.intro) >= 0) t.p = p;
  }
  function applyText(id, on) {
    const t = TXT[id];
    if (t.q && t.old && t.on) {
      t.q.l1 = on ? t.on.l1 : t.old.l1;
      t.q.l2 = on ? t.on.l2 : t.old.l2;
    }
    if (t.p && t.on && t.on.intro) t.p.innerHTML = t.p.innerHTML.replace(on ? t.off.intro : t.on.intro, on ? t.on.intro : t.off.intro);
  }

  const OPEN = {
    fw: [122, 134], fh: [160, 172], // 场地（不含起点凹口、首领场地）：可走约 1.3–1.5 万 m²（现在的 2.6–3 倍）；纵深大，主路线 260–330 m
    deadMax: 0, // 死路格（只有一扇门）最多几个
    braid: 3, // 起点到首领至少几条互相错开的路线
    sp: 21, // 撒点间距
    mesa: 0.18, // 抬成岩台的格子比例
    river: [3.0, 3.8], // 熔岩河半宽
    bridgeW: 5.5,
    ridge: [2.4, 3.0], // 岩脊半宽
    minEdge: 7, // 比这短的公共边不算相邻（太窄，算角）
    door: 2.4, // 门的最小净宽（半宽）
    startR: 8, arenaR: 15, // 起点凹口 r = 8（和原来的起点契约一样：core.r = 圆的半径，测试按 circles[0].r 找背后的墙）
    packArea: 600, // 每多少 m² 一群
    check: { box: 290, areaMin: 9000, areaMax: 30000, gap: 0, packStart: 18 },
  };
  W.openCfg = OPEN;
  // 屏障的种类（map-prep）：C.bars 里每道的 kind 查这张表。cross：怎么过（'bridge' = 两三座桥，过点记 feat bridge；'gate' = 一个关口，记 feat pass、
  // 关口那条边是 gate）；mat()：屏障挖成什么材质（挡不挡子弹跟着材质走）；line(B, pts, hw, n)：这道屏障的线记成什么 feat（外观按它画，n = 这一种的第几道）。
  // 生成器的随机数取法和种类无关：加新种类不改已有区的布局。各区（P2）在自己那一行加自己的种类，别的行不动
  const BAR_KINDS = {
    lava: { cross: 'bridge', mat: () => MAT.LAVA, line: (B, pts, hw, n) => ({ kind: 'river', pts, hw, ditch: n > 0 || !!B.ditch }) },
    cliff: { cross: 'gate', mat: () => MAT.ROCK, line: (B, pts) => ({ kind: 'cliff', pts }) },
    // 霜骨沼泽（p2-frost）：深水沟（water：挡路不挡子弹，过水是栈道 / 冰桥，外观按 cfg.deck）；冰湖（lake：一整片湖，只有一座冰桥 = 关口，
    // 关口的缺口画成冰桥，见 world.js 的 frost.openDress）
    water: { cross: 'bridge', mat: () => MAT.WATER, line: (B, pts, hw) => ({ kind: 'water', pts, hw }) },
    lake: { cross: 'gate', mat: () => MAT.WATER, line: (B, pts, hw) => ({ kind: 'water', pts, hw, lake: true }) },
    // 雷鸣遗迹（p2-storm）：直角的墙（WALL，挡人挡子弹）。wall 开 2–3 个门洞（过点记 feat bridge，外观画成门框）；wallgate 只有一个关口（feat pass）。
    // smooth: false：沿直角格子的边走，不倒圆。线记成 feat swall（外观由 wallRun 沿 WALL 边画，这条只给门洞 / 墙头的装饰用）
    wall: { cross: 'bridge', smooth: false, mat: () => MAT.WALL, line: (B, pts, hw) => ({ kind: 'swall', pts, hw }) },
    wallgate: { cross: 'gate', smooth: false, mat: () => MAT.WALL, line: (B, pts, hw) => ({ kind: 'swall', pts, hw, gate: true }) },
    // abyss（p2-abyss）：深渊（VOID：挡人不挡子弹），石桥过；flank 把桥两边补齐成直的桥面。线记成 feat chasm（外观由各区画），rift 也用它
    void: { cross: 'bridge', flank: true, mat: () => MAT.VOID, line: (B, pts, hw, n) => ({ kind: 'chasm', pts, hw, n }) },
    // 坠星裂谷（p2-rift）：水晶墙（WALL，挡人挡子弹）。crystal 开 2–3 个口子（过点记 feat bridge）；crystalgate 只有一个关口（feat pass）。
    // 线记成 feat xwall（外观由 world.js 的 rift.openDress 沿线摆晶簇）。星裂用上面烬渊的 void
    crystal: { cross: 'bridge', mat: () => MAT.WALL, line: (B, pts, hw) => ({ kind: 'xwall', pts, hw }) },
    crystalgate: { cross: 'gate', mat: () => MAT.WALL, line: (B, pts, hw) => ({ kind: 'xwall', pts, hw, gate: true }) },
  };
  W.openBarKinds = BAR_KINDS;
  // 材质的配置值（cfg.outside / cfg.jagMat）：写 MAT 的名字（'WATER'）或数字都行；没写用 d
  const matOf = (v, d) => {
    if (v == null) return d;
    const m = typeof v === 'string' ? MAT[v] : v;
    if (typeof m !== 'number') throw new Error('开放式地图：不认识的材质 ' + v);
    return m;
  };
  W.openMatOf = matOf;
  const barK = (B) => {
    const K = BAR_KINDS[B.kind];
    if (!K) throw new Error('开放式地图：不认识的屏障种类 ' + B.kind);
    return K;
  };
  // 每区的配置（data.js 的 G.OPEN_ZONES[区 id]）盖在 OPEN 上：尺寸、屏障、营地数、精英上限、小首领名册……没写的照 OPEN
  // 分片的区域（G.OPEN_ZONES[区].areas）：这一片的 cfg（def.areaCfg，game.js 进区时挂在 def 上）再盖一层；没有 def.areaCfg（测试直接拿 G.ZONES 里的 def）时按第 1 片
  const cfgFor = (def) => {
    const Z = (G.OPEN_ZONES && def && G.OPEN_ZONES[def.id]) || {}, A = def && def.areaCfg !== undefined ? def.areaCfg : Z.areas && Z.areas[0] ? Z.areas[0].cfg : null;
    return Object.assign({}, OPEN, Z, A || {});
  };
  W.openCfgFor = cfgFor;
  // 小首领：场子记录（spec.open.minis 的一项）→ 名册里的那一条（G.MINI_BOSS）
  const miniDefOf = (zone, m) => {
    const C = cfgFor(zone && zone.def), ros = C.minis && C.minis.roster;
    const id = ros ? ros[m.pick % ros.length] : null;
    return id && G.MINI_BOSS && G.MINI_BOSS[id] ? Object.assign({ id }, G.MINI_BOSS[id]) : null;
  };
  const miniDef = (m) => miniDefOf(W.zone, m);

  // ---------- 小工具 ----------
  const v2 = (x, z) => ({ x, z });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  function polyArea(P) {
    let a = 0;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j].x + P[i].x) * (P[j].z - P[i].z);
    return Math.abs(a) / 2;
  }
  function segDist(px, pz, a, b) {
    const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((px - a.x) * ex + (pz - a.z) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - a.x - ex * t, pz - a.z - ez * t);
  }
  function inPoly(P, x, z) {
    let ins = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[i], b = P[j];
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) ins = !ins;
    }
    return ins;
  }
  // 半平面裁剪（保留 nx·x + nz·z ≤ c），tags[k] = 边 k→k+1 的邻居（负数 = 场地边）
  function clipPoly(P, T, nx, nz, c, tag) {
    const out = [], ot = [], n = P.length;
    for (let k = 0; k < n; k++) {
      const a = P[k], b = P[(k + 1) % n], da = nx * a.x + nz * a.z - c, db = nx * b.x + nz * b.z - c;
      const I = () => {
        const t = da / (da - db);
        return v2(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      };
      if (da <= 0) {
        out.push(a);
        if (db > 0) {
          ot.push(T[k]);
          out.push(I());
          ot.push(tag);
        } else ot.push(T[k]);
      } else if (db <= 0) {
        out.push(I());
        ot.push(T[k]);
      }
    }
    return { P: out, T: ot };
  }
  // Chaikin 平滑（端点不动）
  function chaikin(pts, it) {
    let p = pts;
    for (let k = 0; k < it; k++) {
      const q = [p[0]];
      for (let i = 0; i + 1 < p.length; i++) {
        const a = p[i], b = p[i + 1];
        q.push(v2(a.x * 0.75 + b.x * 0.25, a.z * 0.75 + b.z * 0.25), v2(a.x * 0.25 + b.x * 0.75, a.z * 0.25 + b.z * 0.75));
      }
      q.push(p[p.length - 1]);
      p = q;
    }
    return p;
  }

  // ---------- 生成器 ----------
  let curCheck = OPEN.check;
  function openGen(R, def) {
    installHooks();
    curCheck = Object.assign({}, OPEN.check, cfgFor(def).check || {});
    const sub = (R() * 4294967296) >>> 0;
    let last = null;
    for (let att = 0; att < 40; att++) {
      const r = mulberry32((sub + Math.imul(att, 0x9e3779b1)) >>> 0);
      const out = openTry(r, def);
      if (out.ok) return out.spec;
      last = out.why;
    }
    throw new Error('open: 40 次都没摆成（' + last + '）');
  }
  // 校验阈值跟着这一区的配置走（validateSpec 在 openGen 之后读）
  Object.defineProperty(openGen, 'check', { get: () => curCheck });
  // 调试：从种子起 n 次尝试的失败原因统计
  W.openDiag = function (seed, n, def) {
    const out = {};
    for (let i = 0; i < (n || 200); i++) {
      const r = openTry(mulberry32((seed + Math.imul(i, 0x9e3779b1)) >>> 0), def || G.ZONES[0]);
      const k = r.ok ? 'ok' : String(r.why).replace(/\d+/g, '#');
      out[k] = (out[k] || 0) + 1;
    }
    return out;
  };

  // 直角格子（cfg cells: 'grid'，雷鸣遗迹）：整片网格转过一个角度 th（局部坐标 (u, v)，世界 = (u·cos + v·sin, −u·sin + v·cos)，和雷鸣遗迹原来的生成器同一个转法，
  // rbox 的 ang = th 就和格子对齐）。列宽、每一列的行高各自抖动，相邻两列的行缝错开（丁字缝）：每格是局部坐标里的一个矩形，
  // 左右两条边按邻列的行缝断开（每段一个邻居 tag，和 Voronoi 格子的约定一样），转回世界坐标后用场地矩形裁剪（场地边的 tag -1 南 / -2 东 / -3 北 / -4 西）。
  // 裁剪剩下太碎的格子（面积 < minA · sp²、内切半径 < 4 m）一开始就是岩台（不可走、整块是墙），但留在格子表里：Voronoi 顶点图（屏障沿它走）到场地边还是连着的。
  // cfg.grid：rot 转角区间（弧度，正负随机）、w / h 列宽 / 行高（× sp）、minA、grow 房间外扩（m）
  function gridCells(R, C, X0, X1, Z0, Z1) {
    const GD = Object.assign({ rot: [0.2, 0.6], w: [0.8, 1.3], h: [0.75, 1.45], minA: 0.3, grow: 1.2 }, C.grid || {});
    const rnd = (a, b) => a + R() * (b - a), sp = C.sp;
    const th = (R() < 0.5 ? -1 : 1) * rnd(GD.rot[0], GD.rot[1]), cs = Math.cos(th), sn = Math.sin(th);
    const toW = (u, v) => v2(u * cs + v * sn, -u * sn + v * cs);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, z] of [[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1]]) {
      const u = x * cs - z * sn, v = x * sn + z * cs;
      u0 = Math.min(u0, u), u1 = Math.max(u1, u), v0 = Math.min(v0, v), v1 = Math.max(v1, v);
    }
    // 列缝 cu[i]，每列的行缝 rv[i][j]
    const cu = [u0 - rnd(0, 0.5) * sp];
    while (cu[cu.length - 1] < u1) cu.push(cu[cu.length - 1] + sp * rnd(GD.w[0], GD.w[1]));
    const rv = [];
    for (let i = 0; i + 1 < cu.length; i++) {
      const r = [v0 - rnd(0, 0.9) * sp];
      while (r[r.length - 1] < v1) r.push(r[r.length - 1] + sp * rnd(GD.h[0], GD.h[1]));
      rv.push(r);
    }
    const base = [];
    let nId = 0;
    for (let i = 0; i < rv.length; i++) base.push(rv[i].slice(1).map(() => nId++));
    // 邻列里盖住 v 的那一格
    const cellAt = (i, v) => {
      if (i < 0 || i >= rv.length) return -9;
      const r = rv[i];
      for (let j = 0; j + 1 < r.length; j++) if (v >= r[j] && v < r[j + 1]) return base[i][j];
      return -9;
    };
    const raw = [];
    for (let i = 0; i < rv.length; i++) {
      const r = rv[i], ua = cu[i], ub = cu[i + 1];
      for (let j = 0; j + 1 < r.length; j++) {
        const va = r[j], vb = r[j + 1], P = [], T = [];
        // 下边 → 右边（往上，按右列的行缝断开）→ 上边 → 左边（往下，按左列的行缝断开）
        P.push(toW(ua, va)), T.push(j > 0 ? base[i][j - 1] : -9);
        const cutsR = (rv[i + 1] || []).filter((q) => q > va + 0.01 && q < vb - 0.01);
        let lo = va;
        P.push(toW(ub, va));
        for (const q of cutsR) T.push(cellAt(i + 1, (lo + q) / 2)), P.push(toW(ub, q)), (lo = q);
        T.push(cellAt(i + 1, (lo + vb) / 2));
        P.push(toW(ub, vb)), T.push(j + 2 < r.length ? base[i][j + 1] : -9);
        const cutsL = (rv[i - 1] || []).filter((q) => q > va + 0.01 && q < vb - 0.01).reverse();
        let hi = vb;
        P.push(toW(ua, vb));
        for (const q of cutsL) T.push(cellAt(i - 1, (hi + q) / 2)), P.push(toW(ua, q)), (hi = q);
        T.push(cellAt(i - 1, (hi + va) / 2));
        let Q = { P, T };
        for (const [nx, nz, c, tag] of [[0, -1, -Z0, -1], [1, 0, X1, -2], [0, 1, Z1, -3], [-1, 0, -X0, -4]]) Q = clipPoly(Q.P, Q.T, nx, nz, c, tag);
        raw.push({ old: base[i][j], P: Q.P, T: Q.T });
      }
    }
    // 整格在场地外的去掉、重新编号；碎格记成岩台
    const keep = [], remap = new Map();
    for (const q of raw) {
      if (q.P.length < 3) continue;
      const area = polyArea(q.P);
      if (area < 1) continue;
      let cx = 0, cz = 0;
      for (const p of q.P) (cx += p.x), (cz += p.z);
      const site = v2(cx / q.P.length, cz / q.P.length);
      let inR = 1e9;
      for (let k = 0; k < q.P.length; k++) inR = Math.min(inR, segDist(site.x, site.z, q.P[k], q.P[(k + 1) % q.P.length]));
      const ok = area >= GD.minA * sp * sp && inR >= 4;
      remap.set(q.old, keep.length);
      keep.push({ id: keep.length, site, P: q.P, T: q.T, area, inR, alive: ok, kind: ok ? 'cell' : 'mesa', sliver: !ok, tags: [], rect: true, growAll: GD.grow });
    }
    for (const c of keep) c.T = c.T.map((t) => (t >= 0 ? (remap.has(t) ? remap.get(t) : -5) : t <= -5 ? -5 : t));
    return { cells: keep, th };
  }
  // 帐篷（bugs-1215）：四棱锥底边半宽 1.34、角上 1.9（× 缩放 s）；碰撞圆 r 取 1.55（边上贴得住，角上略穿一点），离营地芯 d 米
  const TENT = { r: 1.55, d: [4.2, 5.4], try: [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9] };
  function openTry(R, def) {
    const rnd = (a, b) => a + R() * (b - a);
    const fail = (why) => ({ ok: false, why });
    const C = cfgFor(def);
    const FW = rnd(C.fw[0], C.fw[1]), FH = rnd(C.fh[0], C.fh[1]);
    const X0 = -FW / 2, X1 = FW / 2, Z0 = -FH / 2, Z1 = FH / 2;
    // 1–2. 格子。C.cells === 'grid'（雷鸣遗迹）：转过一个角度的直角格子（gridCells）；缺省：抖动网格撒点切 Voronoi
    const GC = C.cells === 'grid' ? gridCells(R, C, X0, X1, Z0, Z1) : null, gth = GC ? GC.th : 0;
    let cells, N;
    if (GC) (cells = GC.cells), (N = cells.filter((c) => c.alive).length);
    else {
    // 1. 撒点（抖动网格）
    const cols = Math.round(FW / C.sp), rows = Math.round(FH / C.sp), cw = FW / cols, ch = FH / rows;
    const sites = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) sites.push(v2(X0 + (i + 0.5 + (R() - 0.5) * 0.62) * cw, Z0 + (j + 0.5 + (R() - 0.5) * 0.62) * ch));
    N = sites.length;
    // 2. Voronoi 格子（场地矩形裁剪）。场地边的 tag：-1 南、-2 东、-3 北、-4 西
    cells = sites.map((s, i) => {
      let P = [v2(X0, Z0), v2(X1, Z0), v2(X1, Z1), v2(X0, Z1)], T = [-1, -2, -3, -4];
      for (let j = 0; j < N; j++) {
        if (j === i) continue;
        const o = sites[j];
        if (Math.abs(o.x - s.x) > C.sp * 3 || Math.abs(o.z - s.z) > C.sp * 3) continue;
        const nx = o.x - s.x, nz = o.z - s.z, c = nx * (s.x + o.x) * 0.5 + nz * (s.z + o.z) * 0.5;
        const q = clipPoly(P, T, nx, nz, c, j);
        P = q.P;
        T = q.T;
      }
      let inR = 1e9;
      for (let k = 0; k < P.length; k++) inR = Math.min(inR, segDist(s.x, s.z, P[k], P[(k + 1) % P.length]));
      return { id: i, site: s, P, T, area: polyArea(P), inR, alive: true, kind: 'cell', tags: [] };
    });
    }
    // 公共边
    const edges = new Map(); // key 'a,b'（a < b）→ { a, b, p0, p1, len }
    const eKey = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
    for (const c of cells) {
      for (let k = 0; k < c.P.length; k++) {
        const t = c.T[k];
        if (t < 0 || t < c.id) continue;
        const p0 = c.P[k], p1 = c.P[(k + 1) % c.P.length];
        edges.set(eKey(c.id, t), { a: c.id, b: t, p0, p1, len: dist(p0, p1), block: null });
      }
    }
    // 每格的公共边（长度够的），按 edges 的插入顺序：nbrs / 连通检查不用每次扫全部的边（map-big：建区时间）
    const cellE = cells.map(() => []);
    for (const e of edges.values()) if (e.len >= C.minEdge) cellE[e.a].push(e), cellE[e.b].push(e);
    const nbrs = (i) => cellE[i].map((e) => (e.a === i ? e.b : e.a));
    const sideSeg = (c, tag) => {
      for (let k = 0; k < c.P.length; k++) if (c.T[k] === tag) return [c.P[k], c.P[(k + 1) % c.P.length]];
      return null;
    };
    // 3. 起点格（南边）和首领格（北边）
    const tx = (R() < 0.5 ? -1 : 1) * rnd((C.startX || [0.12, 0.32])[0], (C.startX || [0.12, 0.32])[1]) * FW; // 起点偏一侧
    let sc = null, sSeg = null, best = 1e9;
    for (const c of cells) {
      if (!c.alive) continue; // 直角格子的碎格一开始就是岩台（Voronoi 格子这时都活着）
      const s = sideSeg(c, -1);
      if (!s || dist(s[0], s[1]) < 17) continue;
      const mx = (s[0].x + s[1].x) / 2, v = Math.abs(mx - tx);
      if (v < best) (best = v), (sc = c), (sSeg = s);
    }
    if (!sc) return fail('没有起点格');
    const bx = (C.bossSide === 'same' ? 1 : -1) * Math.sign(tx) * rnd((C.bossX || [0.12, 0.34])[0], (C.bossX || [0.12, 0.34])[1]) * FW; // 首领在对侧：斜穿整张图（bossSide 'same'：和起点同侧，中间的关口在对侧，路线走成 S 形）
    let bc = null, bSeg = null;
    best = 1e9;
    for (const c of cells) {
      if (!c.alive) continue;
      const s = sideSeg(c, -3);
      if (!s || dist(s[0], s[1]) < 14) continue;
      const mx = (s[0].x + s[1].x) / 2, v = Math.abs(mx - bx);
      if (v < best) (best = v), (bc = c), (bSeg = s);
    }
    if (!bc) return fail('没有首领格');
    const keep = new Set([sc.id, bc.id].concat(nbrs(sc.id), nbrs(bc.id)));
    const aliveConnected = () => {
      const seen = new Set([sc.id]), q = [sc.id];
      while (q.length) {
        const u = q.pop();
        for (const e of cellE[u]) {
          if (e.block) continue;
          const v = e.a === u ? e.b : e.a;
          if (!cells[v].alive || seen.has(v)) continue;
          seen.add(v);
          q.push(v);
        }
      }
      return seen;
    };
    // 直角格子：碎格一开始就是岩台，被它们隔开、到不了起点格的格子也抬成岩台（不然下面「始终保持连通」一格也抬不了）
    if (GC) {
      const seen = aliveConnected();
      for (const c of cells) if (c.alive && !seen.has(c.id)) (c.alive = false), (c.kind = 'mesa');
    }
    // 4. 岩台：随机挑格子抬起来，始终保持连通
    // 岩台优先挑不贴场地边的格子（场地中间的岩台塑形更有意思），贴边的排在后面
    const interior = (c) => c.T.every((t) => t >= 0);
    // 中间的岩台：离场地中心越近越先挑（带随机），路线绕着它们编成几股；五分之一挑贴边的，边线更碎
    // 熔岩河的中线先定（起点和首领中间）：河两岸 14 m 内不挑岩台，留出开阔的河岸和架桥的地方
    // 屏障（C.bars）：每道一条从西到东的线，at = 场地纵深的几成（没写 at：起点和首领中间，原来那条熔岩河）
    const BARS = (C.bars || [{ kind: 'lava', hw: C.river, cross: [2, 3] }]).map((b) => (barK(b), b)).map((b) => Object.assign({}, b, { zt: b.at == null ? (sc.site.z + bc.site.z) / 2 + rnd(-0.08, 0.08) * FH : Z0 + b.at * FH + rnd(-0.03, 0.03) * FH }));
    const nearBar = (z, m) => BARS.some((b) => Math.abs(z - b.zt) < m);
    const pullH = C.bars ? C.barPull || 170 : FH;
    const ctrW = (c) => Math.hypot(c.site.x / FW, c.site.z / FH) + R() * 0.3 + (nearBar(c.site.z, 14) ? 0.8 : 0);
    const inner = cells.filter((c) => c.alive && interior(c)).map((c) => ({ id: c.id, w: ctrW(c) })).sort((a, b) => a.w - b.w).map((q) => q.id);
    const edge = L.shuffleR(cells.filter((c) => c.alive && !interior(c)).map((c) => c.id), R);
    const order = [];
    while (inner.length || edge.length) order.push(...(R() < 0.2 && edge.length ? edge.splice(0, 1) : inner.length ? inner.splice(0, 1) : edge.splice(0, 1)));
    let nMesa = Math.round(N * C.mesa);
    for (const id of order) {
      if (nMesa <= 0) break;
      if (keep.has(id)) continue;
      cells[id].alive = false;
      const seen = aliveConnected();
      if (cells.some((c) => c.alive && !seen.has(c.id))) {
        cells[id].alive = true;
        continue;
      }
      cells[id].kind = 'mesa';
      nMesa--;
    }
    // 5. Voronoi 顶点图（熔岩河、岩脊沿它走）
    const vk = (p) => Math.round(p.x * 20) + ',' + Math.round(p.z * 20);
    const verts = new Map(); // key → { p, adj: [{ to, e }] }
    const vOf = (p) => {
      const k = vk(p);
      if (!verts.has(k)) verts.set(k, { k, p, adj: [] });
      return verts.get(k);
    };
    for (const e of edges.values()) {
      const A = vOf(e.p0), B = vOf(e.p1);
      A.adj.push({ to: B, e });
      B.adj.push({ to: A, e });
      e.va = A;
      e.vb = B;
    }
    const onSide = (p, side) => (side === 'W' ? p.x < X0 + 0.05 : side === 'E' ? p.x > X1 - 0.05 : side === 'N' ? p.z > Z1 - 0.05 : p.z < Z0 + 0.05);
    // 场地边上的顶点（裁剪出来的）不在公共边里时也要能当起点：把场地边上的格子顶点并进来
    for (const c of cells) for (const p of c.P) if (onSide(p, 'W') || onSide(p, 'E') || onSide(p, 'N') || onSide(p, 'S')) vOf(p);
    // Dijkstra（多源），cost(e) 返回 Infinity 表示不能走
    function vPath(srcs, isDst, cost) {
      const D = new Map(), prev = new Map(), done = new Set();
      for (const s of srcs) D.set(s.k, 0);
      for (;;) {
        let u = null, du = Infinity;
        for (const [k, d] of D) if (!done.has(k) && d < du) (du = d), (u = k);
        if (u === null) return null;
        done.add(u);
        const V = verts.get(u);
        if (isDst(V)) {
          const path = [V];
          let k = u;
          while (prev.has(k)) {
            const pr = prev.get(k);
            path.push(pr.v);
            k = pr.v.k;
          }
          return path.reverse().map((v, i, a) => ({ v, e: i ? prev.get(v.k).e : null }));
        }
        for (const { to, e } of V.adj) {
          if (done.has(to.k)) continue;
          const w = cost(e, V, to);
          if (!(w < Infinity)) continue;
          const nd = du + w;
          if (!D.has(to.k) || nd < D.get(to.k)) {
            D.set(to.k, nd);
            prev.set(to.k, { v: V, e });
          }
        }
      }
    }
    const touches = (e, id) => e.a === id || e.b === id;
    // 6. 屏障：熔岩河（lava，2–3 座石桥）/ 崖壁（cliff，一个关口，在起点对侧）。都沿 Voronoi 边从西到东，靠着自己的 zt，
    //    不贴起点 / 首领格，几道之间不共用顶点（不相交）
    const noise = new Map();
    for (const e of edges.values()) noise.set(e, rnd(0.75, 1.35));
    const barV = new Set(), cross = [], gateSide = -Math.sign(tx);
    for (const B of BARS) {
      const rv = vPath([...verts.values()].filter((v) => onSide(v.p, 'W') && !barV.has(v.k)), (v) => onSide(v.p, 'E'), (e, A, Bv) => {
        if (touches(e, sc.id) || touches(e, bc.id) || e.bar || barV.has(Bv.k)) return Infinity;
        if (!cells[e.a].alive && !cells[e.b].alive) return e.len * 2.2; // 岩台里面：贵，让河从可走的地上过（才有地方架桥）
        const mz = (A.p.z + Bv.p.z) / 2;
        return e.len * noise.get(e) * (1 + (4 * Math.abs(mz - B.zt)) / pullH);
      });
      if (!rv || rv.length < 5) return fail(B.kind + ' 找不到路');
      const rEdges = rv.filter((q) => q.e).map((q) => q.e);
      for (const e of rEdges) e.bar = B;
      for (const q of rv) barV.add(q.v.k);
      // 过屏障的点：河长 10–90% 之间、两边都可走、边长够；两头的格子除了这里还得有别的出口（不在屏障上的边、邻居活着），不然桥头是死路
      const rLen = rEdges.reduce((acc0, e) => acc0 + e.len, 0);
      let acc = 0;
      const cand = [];
      for (const e of rEdges) {
        const mid = (acc + e.len / 2) / rLen;
        acc += e.len;
        if (!cells[e.a].alive || !cells[e.b].alive || e.len < (C.crossLen || 8) || mid < 0.1 || mid > 0.9) continue; // cfg.crossLen：过点的边至少多长（默认 8 m）
        const exits = (id) => nbrs(id).filter((j) => j !== (e.a === id ? e.b : e.a) && cells[j].alive && !edges.get(eKey(id, j)).bar).length;
        if (exits(e.a) < 1 || exits(e.b) < 1) continue;
        cand.push({ e, mid });
      }
      let picks;
      if (barK(B).cross === 'gate') {
        // 关口：在起点对侧（离中线 ≥ 10% 场地宽，没有就只要在对侧），路线才走成 S 形
        let cg = cand.filter((q) => ((q.e.p0.x + q.e.p1.x) / 2) * gateSide >= (C.gateX || 0.1) * FW);
        if (!cg.length) cg = cand.filter((q) => ((q.e.p0.x + q.e.p1.x) / 2) * gateSide > 0);
        if (!cg.length) return fail('崖壁没有关口');
        picks = [cg[Math.floor(R() * cg.length)].e];
      } else {
        // side 'start'：石桥都在起点那一半（场地中线往对侧最多 4%），和对侧的关口错开，路线再横穿一次（Z 字）
        const cs = B.side === 'start' ? cand.filter((q) => ((q.e.p0.x + q.e.p1.x) / 2) * Math.sign(tx) >= -0.04 * FW) : cand;
        const pairs = [];
        for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) if (cs[j].mid - cs[i].mid >= (B.side ? 0.12 : C.crossGap || 0.18)) pairs.push([cs[i].e, cs[j].e]);
        if (!pairs.length) return fail(cand.length ? '两座桥太近' : '熔岩河没有过河点');
        picks = pairs[Math.floor(R() * pairs.length)].slice();
        // 第三座桥（有地方就架）：离前两座都 ≥ 18%，路线才编得成三股
        const m3 = (e) => cand.find((q) => q.e === e).mid;
        const third = cs.filter((q) => picks.every((b) => Math.abs(q.mid - m3(b)) >= (C.crossGap || 0.18))); // cfg.crossGap：几座桥之间至少隔屏障长度的几成（默认 0.18）
        if ((B.cross ? B.cross[1] : 3) >= 3 && third.length && R() < 0.85) picks.push(third[Math.floor(R() * third.length)].e);
      }
      for (const e of rEdges) e.block = picks.indexOf(e) >= 0 ? null : B.kind;
      for (const e of picks) {
        if (barK(B).cross === 'gate') e.gate = true;
        else e.bridge = true;
      }
      // 折线：顶点链 + 两头伸出场地，平滑
      const rp = rv.map((q) => v2(q.v.p.x, q.v.p.z));
      rp.unshift(v2(rp[0].x - 8, rp[0].z));
      rp.push(v2(rp[rp.length - 1].x + 8, rp[rp.length - 1].z));
      B.rs = barK(B).smooth === false ? rp : chaikin(rp, 2); // smooth: false（直角的墙）：顶点链原样，不倒圆
      B.picks = picks;
      cross.push(...picks);
    }
    const bridges = cross; // 所有过屏障的点（石桥 + 关口）：两头的格子不能抬、不能没
    // 7. 岩脊：从一块岩台或东西场地边伸进来 3–5 条边（不碰河、起点、首领格）
    const rvSet = barV;
    const ridges = [];
    for (let nr = 0; nr < (C.ridges == null ? 1 : C.ridges); nr++) {
      const ridgeSrc = [...verts.values()].filter((v) => !rvSet.has(v.k) && (v.adj.some((a) => !cells[a.e.a].alive || !cells[a.e.b].alive) || onSide(v.p, 'W') || onSide(v.p, 'E')) && !nearBar(v.p.z, 22) && !ridges.some((rg) => rg.pts.some((p) => Math.hypot(p.x - v.p.x, p.z - v.p.z) < 30)));
      let ridge = null;
      for (let t = 0; t < 30 && !ridge; t++) {
        const s0 = ridgeSrc[Math.floor(R() * ridgeSrc.length)];
        if (!s0) break;
        const chain = [s0], used = [];
        let cur = s0;
        const want = 3 + Math.floor(R() * 3);
        for (let k = 0; k < want; k++) {
          const opts = cur.adj.filter((a) => !rvSet.has(a.to.k) && chain.indexOf(a.to) < 0 && cells[a.e.a].alive && cells[a.e.b].alive && !a.e.block && !touches(a.e, sc.id) && !touches(a.e, bc.id) && a.e.len >= 6);
          if (!opts.length) break;
          const a = opts[Math.floor(R() * opts.length)];
          chain.push(a.to);
          used.push(a.e);
          cur = a.to;
        }
        if (used.length < 3) continue;
        for (const e of used) e.block = 'ridge';
        const seen = aliveConnected();
        if (cells.some((c) => c.alive && !seen.has(c.id))) {
          for (const e of used) e.block = null;
          continue;
        }
        ridge = { pts: chain.map((v) => v2(v.p.x, v.p.z)), edges: used };
      }
      if (ridge) {
        ridges.push(ridge);
        for (const p of ridge.pts) rvSet.add(vk(p));
      }
    }
    const ridge = ridges[0] || null;
    // 8. 连通 + 死路：到不了的格子抬成岩台；只剩一扇门的格子（死路）最多留 1 个（放宝箱），其余抬成岩台
    for (let it = 0; it < 40; it++) {
      const seen = aliveConnected();
      let changed = false;
      for (const c of cells) {
        if (c.alive && !seen.has(c.id)) {
          c.alive = false;
          c.kind = 'mesa';
          changed = true;
        }
      }
      const deg = (id) => nbrs(id).filter((j) => cells[j].alive && !edges.get(eKey(id, j)).block).length;
      const dead = cells.filter((c) => c.alive && c !== sc && c !== bc && deg(c.id) <= 1);
      if (dead.length > C.deadMax) {
        // 留离起点最远的 deadMax 个（宝箱）。其余：先把旁边的一段岩脊打开（成了山口）；
        // 是石桥一头的格子不能抬（桥就断了），这一次作废；别的抬成岩台
        dead.sort((a, b) => dist(b.site, sc.site) - dist(a.site, sc.site));
        for (const c of dead.slice(C.deadMax)) {
          const rEdge = [...edges.values()].find((e) => e.block === 'ridge' && (e.a === c.id || e.b === c.id) && cells[e.a === c.id ? e.b : e.a].alive);
          if (rEdge) {
            rEdge.block = null;
            rEdge.pass = true;
            continue;
          }
          if (bridges.some((e) => e.a === c.id || e.b === c.id)) return fail('石桥一头是死路');
          c.alive = false;
          c.kind = 'mesa';
        }
        changed = true;
      }
      if (!changed) break;
    }
    let live = cells.filter((c) => c.alive);
    for (const c of live) c.grow = c.T.map((t) => t >= 0 && cells[t].alive);
    if (live.length < (C.minLive || 20)) return fail('可走格子太少 ' + live.length);
    if (bridges.some((e) => !cells[e.a].alive || !cells[e.b].alive)) return fail('石桥一头被抬成了岩台');
    // 9. 挖空（障碍）
    const cuts = [], feats = [];
    // 屏障：分段的 path（每段 ≤ 5 个点），过点（桥 / 关口）的位置断开。熔岩河挖熔岩、崖壁挖岩石
    const nLine = {};
    for (const B of BARS) {
      const K = barK(B), rs = B.rs, lava = K.cross !== 'gate', gapW = lava ? C.bridgeW : C.passW || 8;
      const rhw = rs.map(() => rnd((B.hw || C.river)[0], (B.hw || C.river)[1]));
      const sAt = [0];
      for (let i = 1; i < rs.length; i++) sAt.push(sAt[i - 1] + dist(rs[i], rs[i - 1]));
      const gaps = B.picks.map((e) => {
        const m = v2((e.p0.x + e.p1.x) / 2, (e.p0.z + e.p1.z) / 2);
        let bi = 0, bd = 1e9, bt = 0;
        for (let i = 0; i + 1 < rs.length; i++) {
          const a = rs[i], b = rs[i + 1], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez;
          let t = l2 > 0 ? ((m.x - a.x) * ex + (m.z - a.z) * ez) / l2 : 0;
          t = Math.max(0, Math.min(1, t));
          const d = Math.hypot(m.x - a.x - ex * t, m.z - a.z - ez * t);
          if (d < bd) (bd = d), (bi = i), (bt = t);
        }
        const s = sAt[bi] + bt * (sAt[bi + 1] - sAt[bi]);
        const a = rs[bi], b = rs[bi + 1], ang = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2;
        const hw = rhw[bi];
        const cx = a.x + (b.x - a.x) * bt, cz = a.z + (b.z - a.z) * bt;
        e.door = v2(cx, cz);
        if (lava) feats.push({ kind: 'bridge', x: cx, z: cz, ang, len: 2 * hw + 2.6, w: C.bridgeW });
        else feats.push({ kind: 'pass', x: cx, z: cz, ang, w: gapW, hw });
        const gh = gapW / 2 + hw + 0.4; // path 的端头是半径 hw 的圆帽：缺口两边各让出 hw
        // K.flank（p2-abyss，深渊）：桥两边各补一块屏障材质的方块，把圆帽让出来的那两个弯口填平，过点是一条直的桥面（不取随机数）
        if (K.flank) {
          const s0 = gapW / 2, s1 = gh + 0.6, ox = Math.cos(ang) * (s0 + s1) / 2, oz = -Math.sin(ang) * (s0 + s1) / 2;
          for (const sg of [-1, 1]) cuts.push({ prim: { t: 'rbox', x: cx + sg * ox, z: cz + sg * oz, hx: (s1 - s0) / 2, hz: hw, ang, round: 0.1 }, mat: K.mat() });
        }
        return [s - gh, s + gh];
      });
      const atS = (s) => {
        for (let i = 0; i + 1 < rs.length; i++) {
          if (s <= sAt[i + 1] || i === rs.length - 2) {
            const t = (s - sAt[i]) / Math.max(1e-6, sAt[i + 1] - sAt[i]);
            return { p: [rs[i].x + (rs[i + 1].x - rs[i].x) * t, rs[i].z + (rs[i + 1].z - rs[i].z) * t], hw: rhw[i] + (rhw[i + 1] - rhw[i]) * t };
          }
        }
        return null;
      };
      const pieces = [];
      let cur = [];
      const pushPt = (q) => cur.push(q);
      for (let i = 0; i < rs.length; i++) {
        for (const g of gaps) {
          if (i > 0 && g[0] > sAt[i - 1] && g[0] <= sAt[i]) {
            pushPt(atS(g[0]));
            pieces.push(cur);
            cur = [atS(g[1])];
          }
        }
        if (!gaps.some((g) => sAt[i] > g[0] && sAt[i] < g[1])) pushPt({ p: [rs[i].x, rs[i].z], hw: rhw[i] });
      }
      pieces.push(cur);
      for (const pc of pieces) {
        for (let i = 0; i + 1 < pc.length; i += 4) {
          const part = pc.slice(i, i + 5);
          if (part.length < 2) continue;
          cuts.push({ prim: { t: 'path', pts: part.map((q) => q.p.slice()), hw: part.map((q) => q.hw) }, mat: K.mat() });
        }
      }
      B.hwList = rhw;
      // 屏障的线也记进 feats（外观按它画）：第一条熔岩河是主河（ashDress 的熔岩带），后面的画成熔岩沟（ditch）。n：这一种是第几道
      const n = nLine[B.kind] | 0;
      nLine[B.kind] = n + 1;
      feats.push(K.line(B, rs.map((p) => [p.x, p.z]), rhw, n));
    }
    const rs0 = (BARS.find((b) => barK(b).cross !== 'gate') || BARS[0]).rs;
    // 岩脊
    // 一条边一个胶囊；死路处理时打开的那段（山口）不挖
    for (const rg of ridges) {
      for (const e of rg.edges) {
        if (e.pass) continue;
        cuts.push({ prim: { t: 'capsule', ax: e.p0.x, az: e.p0.z, bx: e.p1.x, bz: e.p1.z, hw: rnd(C.ridge[0], C.ridge[1]) }, mat: MAT.ROCK });
      }
      feats.push({ kind: 'ridge', pts: rg.pts.map((p) => [p.x, p.z]) });
    }
    // 起点凹口、首领关口 + 场地（场地外面）
    const smx = (sSeg[0].x + sSeg[1].x) / 2, start = v2(smx, Z0 - 4);
    const amx = Math.max(Math.min(bSeg[0].x, bSeg[1].x) + 5, Math.min(Math.max(bSeg[0].x, bSeg[1].x) - 5, (bSeg[0].x + bSeg[1].x) / 2));
    // 出口地图（C.exit）：场地换成一个小的出口广场（半径 exitR），守关的小首领倒下后中间开传送门
    const arenaR = C.exit ? C.exitR || 9 : C.arenaR;
    const arenaC = v2(amx, Z1 + (C.arenaGap || 9) + arenaR - 1); // arenaGap：场地离场地边多远（p2-abyss：渊心台的石桥加长）
    // cfg.jagMat：岩台 / 场地边咬进来的圆块和四角的大圆块用什么材质（缺省岩壁；区域外面是水 / 虚空的区写成和外面一样，边线就是水岸 / 崖边）
    const jagMat = matOf(C.jagMat, MAT.ROCK);
    const avoidJag = (x, z, m) => Math.hypot(x - start.x, z - start.z) < C.startR + 6 + m || (Math.abs(x - amx) < 9 + m && z > Z1 - 10) || feats.some((f) => (f.kind === 'bridge' || f.kind === 'pass') && Math.hypot(f.x - x, f.z - z) < 7 + m + (f.kind === 'pass' ? 3 : 0));
    const phase = rnd(0, 100);
    // 岩台和场地边：一串圆形岩块咬进可走格子 1.5–4 m（打破 Voronoi 的直边）
    // 直角格子（GC）：换成和格子对齐的方块（ang = gth）：岩台边是贴墙的扶壁（沿墙 1.6–4.4 m 宽、凸出 0.9–2.4 m），场地边是一级级的方块（台阶状的边线）
    if (GC) {
      const eu = v2(Math.cos(gth), -Math.sin(gth)), ev = v2(Math.sin(gth), Math.cos(gth)); // 局部 u / v 轴在世界里的方向
      for (const c of live) {
        for (let k = 0; k < c.P.length; k++) {
          const t = c.T[k];
          if (!(t < 0 || !cells[t].alive)) continue;
          const a = c.P[k], b = c.P[(k + 1) % c.P.length], l = dist(a, b);
          if (l < 1) continue;
          const ux = (b.x - a.x) / l, uz = (b.z - a.z) / l;
          let nx = uz, nz = -ux;
          if ((c.site.x - a.x) * nx + (c.site.z - a.z) * nz > 0) (nx = -nx), (nz = -nz);
          const onRect = t < 0 && t > -5, alongU = Math.abs(ux * eu.x + uz * eu.z) > Math.abs(ux * ev.x + uz * ev.z);
          for (let s = rnd(1.5, 5); s < l - 1; s += onRect ? rnd(5, 7.6) : rnd(5.5, 9)) {
            const wx = a.x + ux * s, wz = a.z + uz * s;
            let x, z, hx, hz, rr;
            if (onRect) {
              const nz0 = L.vnoise(wx * 0.04 + phase, wz * 0.04 - phase) * 0.65 + L.vnoise(wx * 0.11 - phase, wz * 0.11 + phase) * 0.35;
              const intr = 1.5 + (12 * Math.max(0, nz0 - 0.28)) / 0.72 + rnd(-0.6, 0.6), h = Math.max(2.5, Math.min(7, intr * 0.6 + rnd(1, 2.2)));
              const reach = h * (Math.abs(nx * eu.x + nz * eu.z) + Math.abs(nx * ev.x + nz * ev.z)), off = reach - intr;
              (x = wx + nx * off), (z = wz + nz * off), (hx = h), (hz = h), (rr = h * 1.42);
            } else {
              if (R() < 0.35) continue;
              const intr = rnd(0.9, 2.4), w = rnd(0.8, 2.2), hd = (intr + 1.5) / 2, off = (1.5 - intr) / 2;
              (x = wx + nx * off), (z = wz + nz * off), (hx = alongU ? w : hd), (hz = alongU ? hd : w), (rr = Math.hypot(w, hd));
            }
            if (avoidJag(x, z, rr) || Math.hypot(x - c.site.x, z - c.site.z) < rr + 6.5) continue;
            cuts.push({ prim: { t: 'rbox', x, z, hx, hz, ang: gth, round: 0.1 }, mat: jagMat });
          }
        }
      }
    } else
    for (const c of live) {
      for (let k = 0; k < c.P.length; k++) {
        const t = c.T[k];
        const outer = t < 0 || !cells[t].alive || (edges.get(eKey(c.id, t)) && edges.get(eKey(c.id, t)).len < C.minEdge && false);
        if (!outer) continue;
        const a = c.P[k], b = c.P[(k + 1) % c.P.length], l = dist(a, b);
        if (l < 1) continue;
        const ux = (b.x - a.x) / l, uz = (b.z - a.z) / l;
        // 外法线：背向格子芯
        let nx = uz, nz = -ux;
        if ((c.site.x - a.x) * nx + (c.site.z - a.z) * nz > 0) (nx = -nx), (nz = -nz);
        const onRect = t < 0;
        for (let s = rnd(1, 4); s < l; s += onRect ? rnd(5, 7.6) : rnd(4.2, 6.5)) {
          // 场地矩形边：按沿边的低频噪声咬进 2–10 m（边线起伏，不是一条直线）；岩台边：1.2–3.8 m
          const wx = a.x + ux * s, wz = a.z + uz * s;
          const nz0 = onRect ? L.vnoise(wx * 0.04 + phase, wz * 0.04 - phase) * 0.65 + L.vnoise(wx * 0.11 - phase, wz * 0.11 + phase) * 0.35 : 0;
          const intr = onRect ? 1.5 + (12 * Math.max(0, nz0 - 0.28)) / 0.72 + rnd(-0.6, 0.6) : rnd(1.2, 3.8);
          const rr = onRect ? Math.max(3, Math.min(9, intr * 0.75 + rnd(1, 2.5))) : rnd(2.2, 4.6), off = rr - intr;
          const x = a.x + ux * s + nx * off, z = a.z + uz * s + nz * off;
          if (avoidJag(x, z, rr) || Math.hypot(x - c.site.x, z - c.site.z) < rr + 6.5) continue;
          cuts.push({ prim: { t: 'circle', x, z, r: rr }, mat: jagMat });
        }
      }
    }
    // 场地四角：大岩块把直角磨圆
    for (const [cx, cz] of [[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1]]) {
      const rr = rnd(11, 17);
      if (!avoidJag(cx, cz, rr)) {
        const x = cx + Math.sign(-cx) * rnd(0, 3), z = cz + Math.sign(-cz) * rnd(0, 3);
        cuts.push({ prim: GC ? { t: 'rbox', x, z, hx: rr * 0.72, hz: rr * 0.72, ang: gth, round: 0.1 } : { t: 'circle', x, z, r: rr }, mat: jagMat }); // 直角格子：四角也是方块
      }
    }
    // 关口两侧的岩柱（门柱）
    for (const s of [-1, 1]) cuts.push({ prim: { t: 'circle', x: amx + s * 6.4, z: Z1 + 2, r: 2.3 }, mat: MAT.ROCK });
    // 到挖空的距离（> 0：在挖空外面多远），最多量到 CUT_CAP m（用到它的地方都只比 ≤ 16 m 的阈值）。
    // 挖空按 8 m 的桶分好（每个挖空登记到外接框外扩 CUT_CAP 盖到的桶里），只算这个点所在桶里的；cuts 变了（长度 / cutsVer）就重分
    const CUT_CAP = 20, CB = 8, cidx = { n: -1, v: -1, map: null }, cbox = new WeakMap();
    let cutsVer = 0;
    const cutSd = (x, z) => {
      if (cidx.n !== cuts.length || cidx.v !== cutsVer) {
        cidx.n = cuts.length;
        cidx.v = cutsVer;
        cidx.map = new Map();
        for (const c of cuts) {
          let b = cbox.get(c);
          if (!b) cbox.set(c, (b = primBox(c.prim)));
          for (let j = Math.floor((b[1] - CUT_CAP) / CB); j <= Math.floor((b[3] + CUT_CAP) / CB); j++) {
            for (let i = Math.floor((b[0] - CUT_CAP) / CB); i <= Math.floor((b[2] + CUT_CAP) / CB); i++) {
              const k = i * 65536 + j;
              let l = cidx.map.get(k);
              if (!l) cidx.map.set(k, (l = []));
              l.push(c);
            }
          }
        }
      }
      const l = cidx.map.get(Math.floor(x / CB) * 65536 + Math.floor(z / CB));
      let d = CUT_CAP;
      if (l) for (const c of l) d = Math.min(d, -primSd(c.prim, x, z));
      return d;
    };
    // 门：公共边上离挖空最远的点（9 个采样）
    for (const e of edges.values()) {
      if (e.block || e.len < C.minEdge || !cells[e.a].alive || !cells[e.b].alive) continue;
      if (e.door) continue;
      let bd = -1e9, bp = null;
      for (let k = 1; k <= 9; k++) {
        const t = k / 10, x = e.p0.x + (e.p1.x - e.p0.x) * t, z = e.p0.z + (e.p1.z - e.p0.z) * t, d = cutSd(x, z);
        const v = Math.min(d, Math.min(t, 1 - t) * e.len);
        if (v > bd) (bd = v), (bp = v2(x, z));
      }
      if (bd < C.door) {
        e.block = 'narrow';
        continue;
      }
      e.door = bp;
    }
    // 被边上的岩块咬掉门 / 咬掉芯的格子：芯挪到格子里离挖空最远的点；到不了起点的格子抬成岩台（重新算外扩）
    for (const c of live) {
      c.core = c.site;
      if (cutSd(c.site.x, c.site.z) >= 3) continue;
      let bv = -1e9, bp = null;
      for (let t = 0; t < 60; t++) {
        const a = R() * TAU, d = R() * c.inR * 1.3, x = c.site.x + Math.sin(a) * d, z = c.site.z + Math.cos(a) * d;
        if (!inPoly(c.P, x, z)) continue;
        const v = cutSd(x, z);
        if (v > bv) (bv = v), (bp = v2(x, z));
      }
      if (!bp || bv < 2.6) c.alive = false;
      else c.core = bp;
    }
    {
      const seen = new Set([sc.id]), q = [sc.id];
      while (q.length) {
        const u = q.pop();
        for (const e of edges.values()) {
          if (!e.door || e.block || (e.a !== u && e.b !== u)) continue;
          const v = e.a === u ? e.b : e.a;
          if (!cells[v].alive || seen.has(v)) continue;
          seen.add(v);
          q.push(v);
        }
      }
      for (const c of live) if (!seen.has(c.id)) c.alive = false;
    }
    if (!sc.alive || !bc.alive) return fail('起点格 / 首领格被咬掉了');
    if (bridges.some((e) => !cells[e.a].alive || !cells[e.b].alive)) return fail('石桥一头的格子没了');
    live = live.filter((c) => c.alive);
    for (const c of live) c.grow = c.T.map((t) => t >= 0 && cells[t].alive);
    // 10. 房间：起点凹口（0）、各格子、关口、场地
    const rooms = [], links = [];
    rooms.push({ id: 0, kind: 'start', order: 0, path: true, prims: [{ t: 'circle', x: start.x, z: start.z, r: C.startR }], core: { x: start.x, z: start.z, r: 8 }, tags: [] });
    const rid = new Map();
    for (const c of live) {
      rid.set(c.id, rooms.length);
      rooms.push({ id: rooms.length, kind: 'side', order: 0, path: false, prims: [C.cpoly === false ? cellPrim(grow(c), 0.3) : { t: 'cpoly', pts: grow(c), round: 0.3 }], core: { x: c.core.x, z: c.core.z, r: Math.max(7, Math.min(11, c.inR * 0.9)) }, tags: [], cell: c.id });
    }
    const gateA = v2(amx, Z1 - 3), gateB = v2(amx, arenaC.z - arenaR + 1);
    const gid = rooms.length;
    rooms.push({ id: gid, kind: 'link', order: 0, path: true, prims: [{ t: 'capsule', ax: gateA.x, az: gateA.z, bx: gateB.x, bz: gateB.z, hw: 4.2 }], core: { x: amx, z: Z1 + 4, r: 4.2 }, axis: [[gateA.x, gateA.z], [gateB.x, gateB.z]], ends: [rid.get(bc.id), gid + 1], tags: [] });
    const aid = rooms.length;
    rooms.push({ id: aid, kind: 'arena', order: 0, path: true, prims: [{ t: 'circle', x: arenaC.x, z: arenaC.z, r: arenaR }], core: { x: arenaC.x, z: arenaC.z, r: arenaR }, tags: [] });
    // 11. 格子里的小障碍：岩块、枯树、残墙（避开门、格子芯、门之间的连线）
    const doorsOf = (cid) => {
      const out = [];
      for (const e of edges.values()) if (e.door && !e.block && (e.a === cid || e.b === cid)) out.push(e.door);
      return out;
    };
    for (const c of live) {
      const ds = doorsOf(c.id), rm = rooms[rid.get(c.id)];
      const clear = (x, z, m) => {
        if (!inPoly(c.P, x, z)) return false;
        if (Math.hypot(x - c.site.x, z - c.site.z) < 5 + m) return false;
        for (const d of ds) {
          if (Math.hypot(d.x - x, d.z - z) < 6 + m) return false;
          if (segDist(x, z, c.site, d) < m + 2.6) return false;
        }
        if (Math.hypot(x - start.x, z - start.z) < 14 + m) return false;
        return cutSd(x, z) > m + 2.5;
      };
      const tries = (m, fn, n) => {
        for (let t = 0; t < 14 && n > 0; t++) {
          const a = R() * TAU, d = rnd(0.35, 0.95) * c.inR + rnd(0, 6), x = c.site.x + Math.sin(a) * d, z = c.site.z + Math.cos(a) * d;
          if (!clear(x, z, m)) continue;
          fn(x, z, a);
          n--;
        }
      };
      const roll = R(), CL = C.clutter || [0.42, 0.66, 0.84, 1];
      if (roll < CL[0]) tries(3.2, (x, z) => cuts.push({ prim: { t: 'circle', x, z, r: rnd(1.6, 3.0) }, mat: MAT.ROCK, small: true }), 1 + (R() < 0.35 ? 1 : 0));
      else if (roll < CL[1]) tries(1.4, (x, z) => (cuts.push({ prim: { t: 'circle', x, z, r: 0.9 }, mat: MAT.ROCK, small: true }), feats.push({ kind: 'tree', x, z, r: 1.3 })), 1);
      else if (roll < CL[2]) tries(1.4, (x, z) => { const tr = rnd(0.55, 0.8); cuts.push({ prim: { t: 'circle', x, z, r: tr }, mat: MAT.ROCK, small: true }); feats.push({ kind: 'trunk', x, z, r: tr }); }, 2 + Math.floor(R() * 2));
      else {
        // 残墙：一两段矮墙（WALL），这一格记为「废墟」
        tries(3.4, (x, z, a) => {
          const ja = rnd(-0.4, 0.4), ang = GC ? gth + (ja < 0 ? 0 : Math.PI / 2) : a + ja, hz = rnd(1.8, 3.0); // 直角格子：残墙顺着格子（取数不变）
          cuts.push({ prim: { t: 'rbox', x, z, hx: 0.45, hz, ang, round: 0.1 }, mat: MAT.WALL, small: true });
          feats.push({ kind: 'wall', x, z, ang, hx: 0.45, hz });
          // 焦木村：残墙一头立一根烟囱（ashDress 的烟囱模型，碰撞是一个 1.1 m 的圆）
          if (C.chimney && R() < C.chimney) {
            const cx = x + Math.sin(ang) * (hz + 1.3), cz = z + Math.cos(ang) * (hz + 1.3);
            if (clear(cx, cz, 1.2)) {
              cuts.push({ prim: { t: 'circle', x: cx, z: cz, r: 1.1 }, mat: MAT.WALL, small: true });
              feats.push({ kind: 'chimney', x: cx, z: cz, ang: ang + rnd(-0.3, 0.3), r: 1.1 });
            }
          }
        }, 2);
        rm.tags.push('ruin');
      }
    }
    // 11b. 废屋（C.houses = [最少, 最多]，焦木村）：几座塌了的屋子，每座 2–3 段残墙围出一个角 / 一个口字少一边，墙角立一根烟囱。
    //      离门、门到格子芯的连线、起点、挖空都留出余地（不挡路、不卡寻路），用第 1 区原来的残墙 / 烟囱外观
    if (C.houses) {
      const want = C.houses[0] + Math.floor(R() * (C.houses[1] - C.houses[0] + 1));
      const order = L.shuffleR(live.filter((c) => c !== sc && c !== bc).map((c) => c.id), R);
      let made = 0;
      for (const cid of order) {
        if (made >= want) break;
        // 一个格子里摆 2–3 座挨着的（一片村子），座与座之间留 2.4 m 的巷子
        const c = cells[cid], ds = doorsOf(cid), hp = [], cap = 2 + (R() < 0.5 ? 1 : 0);
        let inCell = 0;
        for (let t = 0; t < 30 && inCell < cap; t++) {
          const a = R() * TAU, d = rnd(0.25, 0.7) * c.inR, hx = rnd(2.4, 3.4), hz = rnd(2.0, 2.9), ang = R() * TAU;
          const cx = c.site.x + Math.sin(a) * d, cz = c.site.z + Math.cos(a) * d;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const P2 = (lx, lz) => ({ x: cx + lx * ca + lz * sa, z: cz - lx * sa + lz * ca });
          // 四条边：中点、半长、朝向（局部 x / z 轴）。留 2–3 条，每条砍掉一截（塌了的口子）
          const sides = [
            { m: P2(0, hz), h: hx, a: ang + Math.PI / 2 }, { m: P2(0, -hz), h: hx, a: ang + Math.PI / 2 },
            { m: P2(hx, 0), h: hz, a: ang }, { m: P2(-hx, 0), h: hz, a: ang },
          ];
          const keep = L.shuffleR(sides.slice(), R).slice(0, 2 + (R() < 0.5 ? 1 : 0));
          const segs = keep.map((sd) => {
            const k = rnd(0.45, 0.85), off = (1 - k) * sd.h * (R() < 0.5 ? -1 : 1);
            return { x: sd.m.x + Math.sin(sd.a) * off, z: sd.m.z + Math.cos(sd.a) * off, hz: sd.h * k, ang: sd.a };
          });
          const corner = P2(hx * (R() < 0.5 ? -1 : 1), hz * (R() < 0.5 ? -1 : 1));
          // 沿每段墙取 5 个点 + 烟囱：都在格子里、在挖空外 0.8 m（烟囱 1.8 m）、离起点 14 m、离门 3.5 m、离「门 → 格子芯」的连线 1.8 m、离格子芯 2 m
          const pts = [];
          for (const q of segs) for (let k = -2; k <= 2; k++) pts.push({ x: q.x + Math.sin(q.ang) * q.hz * (k / 2), z: q.z + Math.cos(q.ang) * q.hz * (k / 2), r: 0.8 });
          pts.push({ x: corner.x, z: corner.z, r: 1.8 });
          const ok = pts.every((q) => inPoly(c.P, q.x, q.z) && cutSd(q.x, q.z) > q.r && Math.hypot(q.x - start.x, q.z - start.z) > 14 &&
            ds.every((dd) => Math.hypot(dd.x - q.x, dd.z - q.z) > 3.5 && segDist(q.x, q.z, c.core, dd) > 1.8) && Math.hypot(q.x - c.core.x, q.z - c.core.z) > 2 &&
            hp.every((h) => Math.hypot(h.x - q.x, h.z - q.z) > 2.4));
          if (!ok) continue;
          for (const q of pts) hp.push(q);
          for (const q of segs) {
            cuts.push({ prim: { t: 'rbox', x: q.x, z: q.z, hx: 0.42, hz: q.hz, ang: q.ang, round: 0.1 }, mat: MAT.WALL, small: true });
            feats.push({ kind: 'wall', x: q.x, z: q.z, ang: q.ang, hx: 0.42, hz: q.hz, house: 1 });
          }
          cuts.push({ prim: { t: 'circle', x: corner.x, z: corner.z, r: 1.0 }, mat: MAT.WALL, small: true });
          feats.push({ kind: 'chimney', x: corner.x, z: corner.z, ang: ang + rnd(-0.3, 0.3), r: 1.0 });
          feats.push({ kind: 'hfloor', x: cx, z: cz, ang, hx: hx - 0.5, hz: hz - 0.5 }); // 屋里烧黑的地板（走得过去，只是装饰）
          if (!rooms[rid.get(cid)].tags.includes('ruin')) rooms[rid.get(cid)].tags.push('ruin');
          made++;
          if (made >= want || ++inCell >= cap) break;
        }
      }
    }
    // 12. 连接（房间图）
    for (const e of edges.values()) {
      if (!e.door || e.block || !cells[e.a].alive || !cells[e.b].alive) continue;
      links.push({ a: rid.get(e.a), b: rid.get(e.b), door: { x: e.door.x, z: e.door.z }, kind: e.bridge ? 'bridge' : 'open' });
    }
    const sRoom = rid.get(sc.id), bRoom = rid.get(bc.id);
    const sDoor = v2(start.x, Z0 + 0.5);
    links.push({ a: 0, b: sRoom, door: { x: sDoor.x, z: sDoor.z }, kind: 'open' });
    links.push({ a: bRoom, b: gid, door: { x: amx, z: Z1 - 1 }, kind: 'corr' }, { a: gid, b: aid, door: { x: amx, z: arenaC.z - arenaR }, kind: 'corr' });
    // 13. 主路线（起点 → 首领）：房间图上的最短路；其余格子按离主路线最近的那格定 order
    const n = rooms.length, adj = rooms.map(() => []);
    for (const lk of links) {
      const A = rooms[lk.a].core, B = rooms[lk.b].core, d = lk.door;
      const w = Math.hypot(A.x - d.x, A.z - d.z) + Math.hypot(B.x - d.x, B.z - d.z);
      adj[lk.a].push([lk.b, w]);
      adj[lk.b].push([lk.a, w]);
    }
    const dij = (srcs) => {
      const D = new Float64Array(n).fill(Infinity), P = new Int32Array(n).fill(-1), S = new Int32Array(n).fill(-1), done = new Uint8Array(n);
      for (const s of srcs) (D[s] = 0), (S[s] = s);
      for (;;) {
        let u = -1;
        for (let i = 0; i < n; i++) if (!done[i] && D[i] < Infinity && (u < 0 || D[i] < D[u])) u = i;
        if (u < 0) break;
        done[u] = 1;
        for (const [v, w] of adj[u]) if (D[u] + w < D[v]) (D[v] = D[u] + w), (P[v] = u), (S[v] = S[u]);
      }
      return { D, P, S };
    };
    const d0 = dij([0]);
    if (!(d0.D[aid] < Infinity)) return fail('到不了首领场地');
    const route = [];
    for (let k = aid; k >= 0; k = d0.P[k]) route.push(k);
    route.reverse(); // [0, 格子…, 关口, 场地]
    const cellsOnRoute = route.filter((k) => k !== 0 && k !== gid && k !== aid);
    if (cellsOnRoute.length < (C.minRoute || 5)) return fail('主路线太短');
    cellsOnRoute.forEach((k, i) => {
      rooms[k].kind = 'room';
      rooms[k].path = true;
      rooms[k].order = i + 1;
    });
    // 编股：主路线经过的格子罚分后再找两条，每两条路线共用的格子不到较短那条的一半（起点格 / 首领格不算）
    if (C.braid > 1) {
      const routes = [new Set(cellsOnRoute)], pen = new Float64Array(rooms.length).fill(1);
      for (const k of cellsOnRoute) pen[k] = 4;
      for (let t = 1; t < C.braid; t++) {
        const adj2 = rooms.map(() => []);
        for (const lk of links) {
          const A = rooms[lk.a].core, B = rooms[lk.b].core, d = lk.door;
          const w = Math.hypot(A.x - d.x, A.z - d.z) * pen[lk.a] + Math.hypot(B.x - d.x, B.z - d.z) * pen[lk.b];
          adj2[lk.a].push([lk.b, w]);
          adj2[lk.b].push([lk.a, w]);
        }
        const D2 = new Float64Array(n).fill(Infinity), P2 = new Int32Array(n).fill(-1), dn = new Uint8Array(n);
        D2[0] = 0;
        for (;;) {
          let u = -1;
          for (let i = 0; i < n; i++) if (!dn[i] && D2[i] < Infinity && (u < 0 || D2[i] < D2[u])) u = i;
          if (u < 0) break;
          dn[u] = 1;
          for (const [v, w] of adj2[u]) if (D2[u] + w < D2[v]) (D2[v] = D2[u] + w), (P2[v] = u);
        }
        const set = new Set();
        for (let k = P2[aid]; k > 0; k = P2[k]) if (k !== gid) set.add(k);
        for (const k of set) pen[k] *= 4;
        routes.push(set);
      }
      // 起点格、首领格和它们的邻居不算（几条路线都得从那里出发 / 汇合）
      // 关口（崖壁唯一的过点）两头的格子也一样：所有路线都得从那里过
      const ends = new Set([sRoom, bRoom]);
      for (const e of cross) if (e.gate) ends.add(rid.get(e.a)).add(rid.get(e.b));
      const hubs = [...ends];
      for (const lk of links) {
        if (hubs.indexOf(lk.a) >= 0) ends.add(lk.b);
        if (hubs.indexOf(lk.b) >= 0) ends.add(lk.a);
      }
      for (let a = 0; a < routes.length; a++) {
        for (let b = a + 1; b < routes.length; b++) {
          const A = [...routes[a]].filter((k) => !ends.has(k)), B = new Set([...routes[b]].filter((k) => !ends.has(k)));
          const sh = A.filter((k) => B.has(k)).length;
          if (!A.length || !B.size || sh >= Math.min(A.length, B.size) * 0.6) return fail('路线不够分股');
        }
      }
    }
    const nR = cellsOnRoute.length;
    rooms[gid].order = nR;
    rooms[aid].order = nR + 1;
    const dr = dij(cellsOnRoute);
    for (const rm of rooms) if (rm.kind === 'side') rm.order = rooms[dr.S[rm.id]] ? rooms[dr.S[rm.id]].order : 1;
    const nPath = nR + 2;
    for (const rm of rooms) rm.lv = lvFor(rm.order, nPath) + ((def && def.areaLv) || 0); // 分片的区域：这一片整体高 areaLv 级
    // 死路格（只有一扇门的 side）：放宝箱
    const degR = rooms.map(() => 0);
    for (const lk of links) (degR[lk.a]++), (degR[lk.b]++);
    if (rooms.filter((rm) => rm.kind === 'side' && degR[rm.id] <= 1).length > C.deadMax) return fail('死路多于 ' + C.deadMax + ' 条');
    // 14. 兴趣点：营地 2–3 个（离主路线远的 side 格）、宝箱、路标石、地标
    const chests = [], packs = [];
    const sideRooms = rooms.filter((rm) => rm.kind === 'side');
    const farness = (rm) => Math.min(...cellsOnRoute.map((k) => Math.hypot(rooms[k].core.x - rm.core.x, rooms[k].core.z - rm.core.z)));
    const camps = [];
    for (const rm of sideRooms.slice().sort((a, b) => farness(b) - farness(a))) {
      if (camps.length >= (C.camps || 3)) break;
      if (camps.some((c) => Math.hypot(c.core.x - rm.core.x, c.core.z - rm.core.z) < 45)) continue;
      if (rm.tags.indexOf('ruin') >= 0) continue;
      camps.push(rm);
      rm.tags.push('camp');
    }
    const POI = [];
    // 宝箱放在格子靠外的一侧（离门远），朝格子芯
    const chestIn = (rm) => {
      const c = cells[rm.cell], ds = doorsOf(c.id);
      let bestP = null, bv = -1;
      for (let t = 0; t < 40; t++) {
        const a = R() * TAU, d = rnd(0.4, 1.0) * c.inR + 2, x = c.site.x + Math.sin(a) * d, z = c.site.z + Math.cos(a) * d;
        if (!inPoly(c.P, x, z) || cutSd(x, z) < 2.2) continue;
        const v = Math.min(...ds.map((q) => Math.hypot(q.x - x, q.z - z)), 30);
        if (v > bv) (bv = v), (bestP = v2(x, z));
      }
      if (!bestP) return null;
      const ch = { x: bestP.x, z: bestP.z, room: rm.id, ang: Math.atan2(rm.core.x - bestP.x, rm.core.z - bestP.z) };
      chests.push(ch);
      return ch;
    };
    // 14a. 营地的帐篷（bugs-1215）：原来只是外观（openDress 按外观随机数摆、没有碰撞），能走进去，宝箱有时整个被它盖住（用户 12-12：「土堆没有体积」）。
    //      改在布局里摆：每座营地 2–3 顶，离营地芯 4.2–5.4 m，避开门、门到营地芯的连线、起点、格子边和已有的障碍；每顶一个圆形碰撞（ROCK，不算 small，小首领的场子不搬它）。
    //      用自己的随机数（种子由营地芯的位置算），不从布局的 R 里取：后面宝箱 / 怪群照旧按 R 取数，宝箱（离障碍 ≥ 2.2 m）、异兆（≥ 3 m）自然避开帐篷
    for (const rm of camps) {
      const c = cells[rm.cell], ds = doorsOf(c.id);
      const tr = mulberry32((Math.imul(Math.round(rm.core.x * 64), 0x9e3779b1) ^ Math.imul(Math.round(rm.core.z * 64), 0x85ebca77) ^ 0x74656e74) >>> 0), tf = (a, b) => a + (b - a) * tr();
      const nt = 2 + Math.floor(tr() * 2), a0 = tr() * TAU;
      const ok = (x, z, tr0) => {
        if (!inPoly(c.P, x, z) || cutSd(x, z) < tr0 + 1.4) return false;
        for (let k = 0, j = c.P.length - 1; k < c.P.length; j = k++) if (segDist(x, z, c.P[j], c.P[k]) < tr0 + 1) return false;
        if (ds.some((q) => Math.hypot(q.x - x, q.z - z) < tr0 + 4 || segDist(x, z, rm.core, q) < tr0 + 1.2)) return false;
        return Math.hypot(x - start.x, z - start.z) >= 14 + tr0;
      };
      for (let i = 0; i < nt; i++) {
        const a1 = a0 + (i / nt) * TAU + tf(-0.3, 0.3), d1 = tf(TENT.d[0], TENT.d[1]), s = tf(0.9, 1.1), sy = tf(0.9, 1.1), ang = tr() * TAU, tr0 = TENT.r * s;
        // 首选的方位不行（挡门、挡路、贴着岩块）：往两边每 0.3 弧度、远近两档再找，取数固定，不吃别的随机数
        let put = false;
        for (let t = 0; t < TENT.try.length * 2 && !put; t++) {
          const a = a1 + TENT.try[t >> 1], d = Math.max(TENT.d[0], d1 - (t & 1) * 1.1), x = rm.core.x + Math.sin(a) * d, z = rm.core.z + Math.cos(a) * d;
          if (!ok(x, z, tr0) || feats.some((f) => f.kind === 'tent' && f.room === rm.id && Math.hypot(f.x - x, f.z - z) < f.r + tr0 + 1.6)) continue;
          cuts.push({ prim: { t: 'circle', x, z, r: tr0 }, mat: MAT.ROCK, tent: true });
          feats.push({ kind: 'tent', x, z, r: tr0, ang, s, sy, room: rm.id });
          put = true;
        }
      }
    }
    for (const rm of camps) {
      chestIn(rm);
      POI.push({ kind: 'camp', x: rm.core.x, z: rm.core.z, room: rm.id });
      feats.push({ kind: 'camp', x: rm.core.x, z: rm.core.z, r: 5, room: rm.id });
    }
    for (const rm of rooms) {
      if (rm.kind === 'side' && degR[rm.id] === 1) {
        rm.tags.push('spur');
        if (!chests.some((c) => c.room === rm.id)) chestIn(rm);
      }
    }
    const ruins = rooms.filter((rm) => rm.tags.indexOf('ruin') >= 0);
    if (ruins.length) chestIn(ruins[Math.floor(R() * ruins.length)]);
    // 路标石：起点格里，离起点 11–13 m
    {
      const c = sc, a = Math.atan2(c.site.x - start.x, c.site.z - start.z) + rnd(-0.5, 0.5), d = rnd(11, 13);
      const x = start.x + Math.sin(a) * d, z = start.z + Math.cos(a) * d;
      feats.push({ kind: 'waystone', x, z, r: 0.9 });
      cuts.push({ prim: { t: 'circle', x, z, r: 0.75 }, mat: MAT.ROCK });
      POI.push({ kind: 'waystone', x, z });
    }
    // 地标：首领场地后面的烬塔（最高），场地中部一块岩台上的断塔，另一侧岩台上的巨大枯树
    const lm = [];
    // 首领地图：场地后面的烬塔；出口地图：出口广场后面立一座石门（往下一片去的方向）
    if (C.exit) lm.push({ kind: 'landmark', type: 'arch', x: arenaC.x, z: arenaC.z + arenaR + 4.5, h: 11, ang: Math.PI / 2, w: 8, exit: true });
    else lm.push({ kind: 'landmark', type: 'spire', x: arenaC.x + rnd(-3, 3), z: arenaC.z + arenaR + 7, h: 30 });
    const mesas = cells.filter((c) => c.kind === 'mesa');
    const gateE = cross.find((e) => e.gate);
    if (gateE) {
      // 有关口（分段的大图）：关口两边立一对石门（地标），断塔在起点和关口中间，巨大枯树在关口和首领中间
      const gd = gateE.door, pf = feats.find((f) => f.kind === 'pass' && Math.hypot(f.x - gd.x, f.z - gd.z) < 0.5);
      lm.push({ kind: 'landmark', type: 'arch', x: gd.x, z: gd.z, h: 11, ang: pf ? pf.ang : 0, w: pf ? pf.w : 8 });
      const near = (p, ex) => mesas.filter((c) => ex.indexOf(c) < 0).sort((a, b) => dist(a.site, p) - dist(b.site, p))[0];
      const m1 = near(v2((start.x + gd.x) / 2, (start.z + gd.z) / 2), []);
      if (m1) lm.push({ kind: 'landmark', type: 'tower', x: m1.site.x, z: m1.site.z, h: 17 });
      const m2 = near(v2((gd.x + arenaC.x) / 2, (gd.z + arenaC.z) / 2), m1 ? [m1] : []);
      if (m2) lm.push({ kind: 'landmark', type: 'tree', x: m2.site.x, z: m2.site.z, h: 14 });
    } else {
      const mid = v2((start.x + arenaC.x) / 2, (start.z + arenaC.z) / 2);
      mesas.sort((a, b) => dist(a.site, mid) - dist(b.site, mid));
      if (mesas[0]) lm.push({ kind: 'landmark', type: 'tower', x: mesas[0].site.x, z: mesas[0].site.z, h: 17 });
      const m2 = mesas.slice(1).sort((a, b) => dist(b.site, mesas[0].site) - dist(a.site, mesas[0].site))[0];
      if (m2) lm.push({ kind: 'landmark', type: 'tree', x: m2.site.x, z: m2.site.z, h: 14 });
    }
    for (const q of lm) feats.push(q);
    // 中途路标石（检查点）：关口过去（首领那一侧）的格子里，离关口 9–12 m；摸到以后倒下就在这里站起来（G.respawn 的钩子）
    let checkpoint = null;
    if (gateE && C.checkpoint !== false) {
      const ra = rooms[rid.get(gateE.a)], rb = rooms[rid.get(gateE.b)], far = ra.order >= rb.order ? ra : rb, gd = gateE.door;
      const a0 = Math.atan2(far.core.x - gd.x, far.core.z - gd.z);
      // 偏在路一侧：离「关口 → 那一格的芯」这条线 ≥ 3.5 m，不挡路
      for (let t = 0; t < 32 && !checkpoint; t++) {
        const a = a0 + (t % 2 ? 1 : -1) * (0.5 + Math.floor(t / 2) * 0.12), d = 9 + (t % 3) * 1.5;
        const x = gd.x + Math.sin(a) * d, z = gd.z + Math.cos(a) * d;
        if (cutSd(x, z) < 3 || segDist(x, z, gd, far.core) < 3.5 || links.some((q) => Math.hypot(q.door.x - x, q.door.z - z) < 4)) continue;
        checkpoint = { x, z, room: far.id, r: 3 };
      }
      if (!checkpoint) return fail('关口后面放不下路标石');
      feats.push({ kind: 'waystone', x: checkpoint.x, z: checkpoint.z, r: 0.9, cp: true });
      cuts.push({ prim: { t: 'circle', x: checkpoint.x, z: checkpoint.z, r: 0.75 }, mat: MAT.ROCK });
      POI.push({ kind: 'checkpoint', x: checkpoint.x, z: checkpoint.z, room: far.id });
    }
    // 14b. 小首领的场子（C.minis）：主路线上关口前、关口后各挑一格，再挑一个离主路线远的 side 格（支路）；
    //      场子里格子里的小障碍搬走，留出 ≥ 7 m 的空地；不刷普通怪群
    const minis = [];
    if (C.minis && C.minis.n && C.minis.roster && C.minis.roster.length) {
      const nr = cellsOnRoute.length, prog = (k) => cellsOnRoute.indexOf(k) / Math.max(1, nr - 1);
      const bad = new Set([sRoom, bRoom]);
      if (gateE) bad.add(rid.get(gateE.a)).add(rid.get(gateE.b));
      for (const lk of links) for (const h of [sRoom, bRoom]) if (lk.a === h || lk.b === h) bad.add(lk.a === h ? lk.b : lk.a);
      const gp = gateE ? Math.max(prog(rid.get(gateE.a)), prog(rid.get(gateE.b))) : 0.5;
      const okRoom = (rm, ln) => {
        const c = cells[rm.cell];
        return c && c.inR >= 8 && (ln === 'exit' ? rm.id !== sRoom : !bad.has(rm.id)) && rm.tags.indexOf('camp') < 0 && !chests.some((q) => q.room === rm.id) && minis.every((m) => Math.hypot(m.x - rm.core.x, m.z - rm.core.z) >= 50);
      };
      const lanes = {
        a: () => cellsOnRoute.filter((k) => prog(k) >= 0.18 && prog(k) <= gp - 0.06).map((k) => rooms[k]),
        b: () => cellsOnRoute.filter((k) => prog(k) >= gp + 0.06 && prog(k) <= 0.88).map((k) => rooms[k]),
        side: () => sideRooms.filter((rm) => farness(rm) >= 16 && degR[rm.id] >= 1),
        // 守关（C.minis.gate）：出口前的那一格（连着出口通道的格子）优先，其次主路线后四成里离出口最近的
        exit: () => [rooms[bRoom]].concat(cellsOnRoute.filter((k) => k !== bRoom && prog(k) >= 0.6).map((k) => rooms[k]).sort((p, q) => Math.hypot(p.core.x - arenaC.x, p.core.z - arenaC.z) - Math.hypot(q.core.x - arenaC.x, q.core.z - arenaC.z))),
      };
      const want = C.minis.n[0] + Math.floor(R() * (C.minis.n[1] - C.minis.n[0] + 1));
      const order = C.minis.gate ? ['exit', 'side'] : R() < 0.5 ? ['a', 'side', 'b'] : ['b', 'side', 'a'];
      const base = cuts.length;
      for (const ln of order) {
        if (minis.length >= want) break;
        const list = lanes[ln]().filter((rm) => okRoom(rm, ln));
        // 格子芯附近搬走小障碍以后，空地够大的才行（≥ 7 m）
        const ready = [];
        for (const rm of list) {
          const c = cells[rm.cell], cx = c.core.x, cz = c.core.z;
          const keepCut = (q) => !(q.small && Math.hypot(q.prim.x - cx, q.prim.z - cz) < 11);
          let d = 1e9;
          for (const q of cuts) if (keepCut(q)) d = Math.min(d, -primSd(q.prim, cx, cz));
          if (d >= 7) ready.push({ rm, d });
        }
        if (!ready.length) {
          if (ln === 'exit') return fail('出口前放不下守关的小首领');
          continue;
        }
        // 守关的按出口远近挑第一个够大的；别的按空地大小在前三个里随机
        if (ln !== 'exit') ready.sort((p, q) => q.d - p.d);
        const pick = ln === 'exit' ? ready[0] : ready[Math.floor(R() * Math.min(3, ready.length))], rm = pick.rm, c = cells[rm.cell];
        for (let i = cuts.length - 1; i >= 0; i--) if (cuts[i].small && Math.hypot(cuts[i].prim.x - c.core.x, cuts[i].prim.z - c.core.z) < 11) cuts.splice(i, 1);
        cutsVer++;
        for (let i = feats.length - 1; i >= 0; i--) {
          const f = feats[i];
          if ((f.kind === 'tree' || f.kind === 'trunk' || f.kind === 'wall' || f.kind === 'chimney') && Math.hypot(f.x - c.core.x, f.z - c.core.z) < 11) feats.splice(i, 1);
        }
        rm.tags.push('mini');
        const r = Math.min(10, Math.max(7, pick.d - 0.5));
        minis.push({ room: rm.id, x: c.core.x, z: c.core.z, r, lane: ln, side: rm.kind === 'side', gate: ln === 'exit', seed: (R() * 4294967296) >>> 0, pick: Math.floor(R() * C.minis.roster.length) });
        feats.push({ kind: 'mini', x: c.core.x, z: c.core.z, r });
        // 圈外一圈立石（6 块，离门 ≥ 4.5 m、站得下的才立），有碰撞
        const sa = R() * TAU;
        for (let i = 0; i < 6; i++) {
          const a = sa + (i / 6) * TAU, x = c.core.x + Math.sin(a) * (r + 1.0), z = c.core.z + Math.cos(a) * (r + 1.0);
          if (links.some((q) => Math.hypot(q.door.x - x, q.door.z - z) < 4.5) || cutSd(x, z) < 1.6) continue;
          cuts.push({ prim: { t: 'circle', x, z, r: 0.6 }, mat: MAT.ROCK });
          feats.push({ kind: 'menhir', x, z, ang: a });
        }
      }
      // 名册里同一种不重复（够的话）
      const used = new Set();
      for (const m of minis) {
        let k = m.pick;
        for (let t = 0; t < C.minis.roster.length && used.has(k); t++) k = (k + 1) % C.minis.roster.length;
        used.add(k);
        m.pick = k;
      }
      void base;
    }
    // 15. 怪群：每格按面积 1–2 群，散开；离起点 ≥ 20 m、离门 ≥ 4.5 m、离挖空 ≥ 2.6 m；营地一群大的带精英
    let elites = 0;
    for (const rm of rooms) {
      if (rm.cell === undefined) continue;
      const c = cells[rm.cell], ds = doorsOf(c.id);
      const isCamp = rm.tags.indexOf('camp') >= 0;
      if (rm.tags.indexOf('mini') >= 0) continue; // 小首领的场子：不刷普通怪群
      // 主路线上的格子至少一群；旁边的格子按面积掷，可以空着（整张图的怪数和节奏都靠它）
      const want = isCamp ? 2 : Math.max(rm.path ? 1 : 0, Math.min(2, Math.round(c.area / C.packArea + (R() - 0.5) * 0.9)));
      const mine = [];
      for (let t = 0; t < 40 && mine.length < want; t++) {
        const a = R() * TAU, d = (isCamp && !mine.length ? rnd(2, 4) : rnd(0, 0.85) * c.inR + rnd(0, 4)), x = c.site.x + Math.sin(a) * d, z = c.site.z + Math.cos(a) * d;
        if (!inPoly(c.P, x, z) || cutSd(x, z) < 2.6) continue;
        if (Math.hypot(x - start.x, z - start.z) < 22) continue;
        if (links.some((q) => Math.hypot(q.door.x - x, q.door.z - z) < 4.6)) continue;
        if (packs.concat(mine).some((p) => Math.hypot(p.x - x, p.z - z) < 10)) continue;
        if (chests.some((q) => Math.hypot(q.x - x, q.z - z) < 3)) continue;
        if (feats.some((f) => f.kind === 'bridge' && Math.hypot(f.x - x, f.z - z) < 6)) continue;
        const el = elites < (C.eliteMax || 5) && (isCamp ? !mine.length : R() < (rm.path ? 0.22 : 0.12));
        if (el) elites++;
        mine.push({ room: rm.id, x, z, n: isCamp && !mine.length ? [5, 7] : [3, 5], r: isCamp ? 3 : 2.6, elite: el, ambush: false });
      }
      packs.push(...mine);
    }
    // 16. 起点 / 场地
    const r1 = rooms[sRoom].core;
    const exA = Math.atan2(r1.x - start.x, r1.z - start.z);
    const spec = {
      rooms, links, cuts, haz: [], feats, packs, chests, shotSplit: true, exit: !!C.exit,
      ...(C.outside != null ? { outside: matOf(C.outside) } : {}), // cfg.outside：区域外面（岩台格、场地外）的材质；没写 = 缺省的岩壁（挡不挡子弹跟着材质走，见 world.js 的 outsideShot）
      start: { x: start.x, z: start.z, exit: { x: start.x + Math.sin(exA) * C.startR, z: start.z + Math.cos(exA) * C.startR, ang: exA } },
      arena: {
        room: aid, x: arenaC.x, z: arenaC.z, r: arenaR, round: true,
        door: { x: amx, z: arenaC.z - arenaR - 2 }, dir: { x: 0, z: 1 },
        tp: { x: arenaC.x, z: arenaC.z - 7 },
      },
      path: route,
      open: {
        field: [X0, Z0, X1, Z1], cells: cells.map((c) => ({ id: c.id, P: c.P.map((p) => [p.x, p.z]), alive: c.alive, kind: c.kind, room: rid.has(c.id) ? rid.get(c.id) : -1 })),
        river: rs0.map((p) => [p.x, p.z]), ridge: ridge ? ridge.pts.map((p) => [p.x, p.z]) : null, bars: BARS.map((b) => ({ kind: b.kind, pts: b.rs.map((p) => [p.x, p.z]) })), poi: POI, landmarks: lm.map((q) => ({ type: q.type, x: q.x, z: q.z, h: q.h })),
        route, gate: gid, checkpoint, minis, deadEnds: rooms.filter((rm) => rm.tags.indexOf('spur') >= 0).map((rm) => rm.id),
        ...(GC ? { grid: { ang: gth } } : {}), // 直角格子的朝向（rbox 的 ang；mirrorZ 一起翻）
      },
    };
    // 起点挪到 (0, 0)
    shiftSpec(spec, -start.x, -start.z);
    // 镜头朝 -z 看（画面上方 = -z），场地往 -z 方向铺开：首领在画面上方，往前走看得更远
    mirrorZ(spec);
    // 区域自己的布局件（P2）：那一区原来的地形对象上写了 openSpec(spec, R, C, def) 就在这里调（world.js 里各区自己的地形旁边）。
    // 约定：最后一步（spec 已经是游戏里的坐标：起点在 (0, 0)、首领在 -z 方向），可以往 spec.feats / spec.cuts / spec.haz 里加东西，可以从 R 取随机数
    // （排在所有已有的取数后面，没写 openSpec 的区布局不变）；返回 false = 这一次没摆成，换下一次尝试（和别的失败一样）
    const OS = def && OPEN_INSTALL[def.id] && OPEN_INSTALL[def.id].orig.openSpec;
    if (OS && OS(spec, R, C, def) === false) return fail(def.id + ' openSpec 没摆成');
    return { ok: true, spec };
  }
  // 格子多边形往活着的邻居那边外扩 OVL m（其余边不动）。两个 sd 取 max 在公共边上只有 round 那么大，比走路 / 寻路的 pad（0.6）还小，
  // 公共边就成了一道看不见的墙；外扩以后公共边上 sd ≈ OVL。外扩边和不动边的交点落在 Voronoi 第三格里（等距线越过顶点进的是第三格），
  // 那一格是岩台时由不动的那条边挡着，不会长进岩台
  const OVL = 4;
  // cfg.cpoly === false（直角格子用）：格子的图元换成外面也精确的 sd。cpoly 在外面是下界（直角的角上斜着看只有真实距离的 0.71 倍），
  // 光栅化只在外接框 + 4 m 里盖值，角外 4–5.7 m 的地方网格停在 -4，和精确求值对不上。去掉共线点后是矩形的 → rbox（尺寸外扩 rd、圆角 rd，
  // 和 poly + rd 同一个形状，算起来便宜）；不是矩形的（贴着区域边被裁过的格子，仍是凸的）→ cpoly + exact（外面按真实距离算，见 world.js 的 cpolyOut）
  function cellPrim(pts, rd) {
    const P = [];
    for (let k = 0; k < pts.length; k++) {
      const a = pts[(k + pts.length - 1) % pts.length], b = pts[k], c = pts[(k + 1) % pts.length];
      const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
      if (la > 1e-4 && lc > 1e-4 && Math.abs(cr) > 1e-3 * la * lc) P.push(b);
    }
    if (P.length === 4) {
      const e = (i) => [P[(i + 1) % 4][0] - P[i][0], P[(i + 1) % 4][1] - P[i][1]];
      let rect = true;
      for (let i = 0; i < 4; i++) {
        const u = e(i), v = e((i + 1) % 4);
        if (Math.abs(u[0] * v[0] + u[1] * v[1]) > 1e-3 * Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1])) rect = false;
      }
      if (rect) {
        const u = e(0), v = e(1), lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
        const cx = (P[0][0] + P[1][0] + P[2][0] + P[3][0]) / 4, cz = (P[0][1] + P[1][1] + P[2][1] + P[3][1]) / 4;
        // 局部 +z = (sin a, cos a) 沿第一条边，hz 是它的一半；hx 是另一条边的一半
        return { t: 'rbox', x: cx, z: cz, hx: lv / 2 + rd, hz: lu / 2 + rd, ang: Math.atan2(u[0], u[1]), round: rd };
      }
    }
    return { t: 'cpoly', pts: P.length >= 3 ? P : pts, round: rd, exact: true };
  }
  function grow(c) {
    const P = c.P, n = P.length, lines = [];
    for (let k = 0; k < n; k++) {
      const a = P[k], b = P[(k + 1) % n], l = dist(a, b) || 1;
      let nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l;
      if ((c.site.x - a.x) * nx + (c.site.z - a.z) * nz > 0) (nx = -nx), (nz = -nz);
      // 直角格子（gridCells）：每条边都外扩 growAll（几 m）。丁字缝上同一条直线断成两段，按邻居外扩会在断点处折出一道斜边、多边形也不再是凸的；
      // 全外扩只是把岩台 / 场地边的墙面往里推一点（仍是直角），公共边、丁字缝、四格交点上都盖到 growAll 那么深（> 走路的 pad）
      const off = c.growAll != null ? c.growAll : c.T[k] >= 0 && c.grow && c.grow[k] ? OVL : 0;
      lines.push({ nx, nz, c: nx * a.x + nz * a.z + off, a, off });
    }
    const out = [];
    for (let k = 0; k < n; k++) {
      const A = lines[(k + n - 1) % n], B = lines[k], det = A.nx * B.nz - A.nz * B.nx;
      if (Math.abs(det) < 0.05) {
        const o = Math.max(A.off, B.off);
        out.push([P[k].x + B.nx * o, P[k].z + B.nz * o]);
        continue;
      }
      out.push([(A.c * B.nz - A.nz * B.c) / det, (A.nx * B.c - A.c * B.nx) / det]);
    }
    return out;
  }
  // z 取反：z / az / bz 取反，角度（局部 +z = (sin a, cos a)）换成 π - a，点数组 [x, z] 的 z 取反
  function mirrorZ(o) {
    const seen = new Set();
    const walk = (v, key) => {
      if (!v || typeof v !== 'object' || seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v)) {
        if (key === 'pts' || key === 'axis' || key === 'P' || key === 'river' || key === 'ridge') {
          for (const q of v) if (Array.isArray(q) && typeof q[0] === 'number' && !seen.has(q)) (seen.add(q), (q[1] = -q[1]));
          return;
        }
        if (key === 'field') {
          const z0 = v[1];
          v[1] = -v[3];
          v[3] = -z0;
          return;
        }
        for (const q of v) walk(q, key);
        return;
      }
      for (const k of Object.keys(v)) {
        const x = v[k];
        if (typeof x === 'number') {
          if (k === 'z' || k === 'az' || k === 'bz') v[k] = -x;
          else if (k === 'ang') v[k] = Math.PI - x;
        } else walk(x, k);
      }
    };
    walk(o, '');
  }
  // 整份 spec 平移（x / ax / bx 这类键，pts / axis / P / field 这类数组）
  function shiftSpec(o, dx, dz) {
    const seen = new Set();
    const walk = (v, key) => {
      if (!v || typeof v !== 'object' || seen.has(v)) return;
      seen.add(v);
      if (Array.isArray(v)) {
        if (key === 'pts' || key === 'axis' || key === 'P' || key === 'river' || key === 'ridge') {
          for (const q of v) if (Array.isArray(q) && typeof q[0] === 'number' && !seen.has(q)) (seen.add(q), (q[0] += dx), (q[1] += dz));
          return;
        }
        if (key === 'field') {
          v[0] += dx;
          v[2] += dx;
          v[1] += dz;
          v[3] += dz;
          return;
        }
        for (const q of v) walk(q, key);
        return;
      }
      for (const k of Object.keys(v)) {
        const x = v[k];
        if (typeof x === 'number') {
          if (k === 'x' || k === 'ax' || k === 'bx') v[k] = x + dx;
          else if (k === 'z' || k === 'az' || k === 'bz') v[k] = x + dz;
        } else walk(x, k);
      }
    };
    walk(o, '');
  }
  GEN.open = openGen;

  // ---------- 外观 ----------
  // 区域自己的外观照旧用它原来的 dress 画（灰烬荒原：ashDress 画熔岩河、石桥、枯树、残墙、焦木）；这里另加：路标石、营地、地标，以及把大网格按 32 m 切块（视锥裁剪）。
  // map-prep：开放式生成器按区域装（见下面的 OPEN_INSTALL），每区原来的地形对象（ZONE_TERRAIN[id]）留着：B = 那一区原来的。
  // 原来的对象上可以另写 openDress / openFx / openTick（world.js 里各区自己的地形旁边，能用到那一区的私有工具）：开放图用这几个，没写就用原来的 dress / fx / tick
  const ASH = ZONE_TERRAIN.ash;
  const OCOL = { stone: 0x5e5856, stoneLo: 0x433c55, rune: 0x7fe6ff, ember: 0xff8a3c, cloth: 0x6a3a2c, clothLo: 0x3a2230, wood: 0x3a2c26 };
  const tallGeo = (type) => L.geo('open/lm/' + type, () => {
    const C = OCOL, P = [];
    if (type === 'spire') {
      // 烬塔：三段收分的黑石尖塔，裂缝透出橙光，顶上一团余烬
      P.push([L.gCyl(2.2, 3.4, 10, 7), C.stone, 0, 5, 0], [L.gCyl(1.4, 2.1, 9, 7), C.stone, 0.3, 14.5, 0, 0, 0, 0.04], [L.gCyl(0.5, 1.3, 8, 6), C.stone, 0.6, 23, 0, 0, 0, 0.06]);
      P.push([L.gBox(0.25, 7, 0.25), C.ember, 1.9, 6, 1.4], [L.gBox(0.22, 6, 0.22), C.ember, -1.2, 15, 1.3], [L.gIco(1.1, 0), C.ember, 0.9, 27.8, 0]);
      P.push([L.gCyl(4, 5, 1.2, 8), C.stoneLo, 0, 0.6, 0]);
    } else if (type === 'arch') {
      // 石门（崖壁关口的地标）：两根方石柱立在缺口两边（局部 x = 沿崖壁），上面一道断了一截的横梁，梁下挂两盏余烬
      const hx = 5.0;
      for (const sx of [-1, 1]) {
        P.push([L.gBox(2.0, 9, 2.0), C.stone, sx * hx, 4.5, 0, 0, 0, sx * 0.03], [L.gBox(2.6, 0.8, 2.6), C.stoneLo, sx * hx, 0.4, 0], [L.gBox(2.4, 0.6, 2.4), C.stoneLo, sx * hx, 9.2, 0]);
        P.push([L.gBox(0.18, 4.5, 0.18), C.ember, sx * (hx - 1.01), 4.2, 0.6]);
      }
      P.push([L.gBox(7.4, 1.3, 1.8), C.stone, -1.3, 10.1, 0, 0, 0, 0.05], [L.gBox(2.6, 1.1, 1.6), C.stone, 4.2, 9.9, 0.1, 0.1, 0.2, -0.25]);
      P.push([L.gIco(0.45, 0), C.ember, -2.2, 8.6, 0], [L.gIco(0.4, 0), C.ember, 1.6, 8.9, 0]);
    } else if (type === 'tower') {
      // 断塔：方石塔，一侧塌掉，顶上歪着一截
      P.push([L.gBox(4.4, 11, 4.4), C.stone, 0, 5.5, 0], [L.gBox(3.6, 4.5, 2.2), C.stone, 0, 13.2, -1.0, 0.1, 0, 0], [L.gBox(5.2, 0.6, 5.2), C.stoneLo, 0, 11.1, 0]);
      P.push([L.gBox(1.2, 1.6, 0.2), 0x1a1416, 0, 8, 2.21], [L.gBox(1.0, 1.4, 0.2), C.ember, 0, 13, 0.11]);
    } else {
      // 巨大枯树：粗干 + 张开的大枝
      P.push([L.gCyl(1.3, 2.4, 8, 8), 0x2e2826, 0, 4, 0], L.seg(0x2e2826, 0, 7, 0, 3.6, 12, 0.6, 0.8), L.seg(0x463c36, 0, 7.5, 0, -3.2, 13.5, -0.8, 0.7), L.seg(0x2e2826, 0, 8, 0, 0.4, 14.5, -2.6, 0.6));
      P.push(L.seg(0x463c36, 2.8, 11, 0.5, 5.4, 12.6, 1.2, 0.36), L.seg(0x463c36, -2.6, 12.2, -0.6, -4.6, 13.2, 0.8, 0.32));
    }
    return L.toonGradient(L.bake('open/lm0/' + type, P).clone(), { bottom: OCOL.stoneLo, top: 0xffffff, y0: 0, y1: type === 'spire' ? 20 : 10 });
  });
  // 小首领的场子：一圈立石（有碰撞，布局里挖了 0.6 m 的圆）、两只火盆、一根挂布的旗杆
  const menhirGeo = () => L.geo('open/menhir', () => L.toonGradient(L.bake('open/menhir0', [
    [L.gBox(0.95, 2.7, 0.7), OCOL.stone, 0, 1.35, 0, 0.04, 0, -0.05],
    [L.gBox(0.75, 0.5, 0.55), OCOL.stone, 0.05, 2.85, 0, 0.1, 0.3, 0.12],
    [L.gBox(0.12, 1.3, 0.06), 0xff6a2a, 0, 1.5, 0.36],
  ]).clone(), { bottom: OCOL.stoneLo, top: 0xffffff, y0: 0, y1: 3 }));
  const bowlGeo = () => L.geo('open/bowl', () => L.toonGradient(L.bake('open/bowl0', [
    [L.gCyl(0.55, 0.3, 0.45, 7), 0x3a302e, 0, 1.05, 0],
    [L.gCyl(0.12, 0.16, 0.85, 5), 0x2e2826, 0, 0.42, 0],
    [L.gCyl(0.45, 0.5, 0.1, 6), 0x2e2826, 0, 0.05, 0],
  ]).clone(), { bottom: OCOL.stoneLo, top: 0xffffff, y0: 0, y1: 1.3 }));
  const bowlFireGeo = () => L.geo('open/bowlfire', () => L.bake('open/bowlfire0', [
    [L.gCone(0.38, 0.7, 5), 0xff8a3c, 0, 1.6, 0],
    [L.gCone(0.2, 0.9, 5), 0xffc070, 0.06, 1.66, 0.04],
  ]));
  const bannerGeo = () => L.geo('open/banner', () => L.toonGradient(L.bake('open/banner0', [
    [L.gCyl(0.07, 0.09, 4.6, 5), OCOL.wood, 0, 2.3, 0],
    [L.gBox(1.3, 0.08, 0.08), OCOL.wood, 0.55, 4.3, 0],
    [L.gBox(1.1, 1.9, 0.05), 0x7a2a22, 0.6, 3.3, 0, 0, 0, 0.04],
    [L.gBox(0.5, 0.5, 0.06), 0x1e1414, 0.6, 3.5, 0.03],
  ]).clone(), { bottom: OCOL.clothLo, top: 0xffffff, y0: 0, y1: 4.6 }));
  const waystoneGeo = () => L.geo('open/waystone', () => L.toonGradient(L.bake('open/waystone0', [
    [L.gCyl(1.2, 1.5, 0.4, 8), OCOL.stoneLo, 0, 0.2, 0],
    [L.gCyl(0.42, 0.6, 3.2, 6), OCOL.stone, 0, 2.0, 0],
    [L.gCyl(0.15, 0.42, 0.6, 6), OCOL.stone, 0, 3.9, 0],
    [L.gBox(0.1, 1.6, 0.08), OCOL.rune, 0, 2.2, 0.5],
    [L.gBox(0.08, 1.2, 0.1), OCOL.rune, 0.5, 2.0, 0],
  ]).clone(), { bottom: OCOL.stoneLo, top: 0xffffff, y0: 0, y1: 3.5 }));
  const tentGeo = () => L.geo('open/tent', () => L.toonGradient(L.bake('open/tent0', [
    [L.gCone(1.9, 2.4, 4), OCOL.cloth, 0, 1.2, 0, 0, Math.PI / 4, 0],
    [L.gCyl(0.06, 0.06, 2.8, 4), OCOL.wood, 0, 1.4, 0],
  ]).clone(), { bottom: OCOL.clothLo, top: 0xffffff, y0: 0, y1: 2.4 }));
  const fireGeo = () => L.geo('open/fire', () => L.bake('open/fire0', [
    [L.gCyl(0.9, 1.0, 0.2, 8), 0x2a2224, 0, 0.1, 0],
    [L.gCone(0.45, 0.9, 5), 0xffb04a, 0, 0.6, 0],
    [L.gCone(0.28, 1.2, 5), 0xffe0a0, 0.1, 0.7, 0.05],
  ]));
  const stakeGeo = () => L.geo('open/stake', () => L.toonGradient(L.bake('open/stake0', [[L.gCone(0.16, 1.8, 4), OCOL.wood, 0, 0.9, 0]]).clone(), { bottom: OCOL.clothLo, top: 0xffffff, y0: 0, y1: 1.8 }));

  function openDress(zone, ctx, B) {
    installHooks();
    // 开放图自己的几何体（地标 / 路标石 / 营地 / 小首领的场子）第一次建开放图时全建好（缓存）：哪张布局用到哪几种不一样，
    // 不然换布局进出时缓存的个数跟着布局涨（资源步骤按「区外基线」比）
    for (const t of ['spire', 'tower', 'tree', 'arch']) tallGeo(t);
    waystoneGeo(), tentGeo(), fireGeo(), stakeGeo(), menhirGeo(), bowlGeo(), bowlFireGeo(), bannerGeo();
    const out = (B.openDress || B.dress)(zone, ctx) || {};
    const feats = zone.feats || [], rnd = mulberry32((zone.vseed ^ 0x6f70656e) >>> 0), r = (a, b) => a + (b - a) * rnd();
    const parts = [], glow = [];
    // B.openOwn：这一区自己画的开放图件（{ landmark: true } 之类），这里就不再画通用的那一份（碰撞照旧在布局里）
    const own = B.openOwn || {};
    for (const f of feats) {
      if (own[f.kind]) continue;
      if (f.kind === 'landmark') parts.push([tallGeo(f.type), f.x, 0, f.z, 0, f.type === 'arch' ? f.ang : r(0, TAU), 0, 1, 1, 1, 1]);
      else if (f.kind === 'menhir') parts.push([menhirGeo(), f.x, 0, f.z, 0, f.ang + r(-0.2, 0.2), 0, r(0.9, 1.1), r(0.85, 1.15), r(0.9, 1.1), 1]);
      else if (f.kind === 'mini') {
        // 场子：两只火盆（发光的火苗另一个网格）+ 一根旗杆，都在圈边上、不挡路（没有碰撞的小件，离立石 / 门远一点）
        const a0 = r(0, TAU);
        for (let i = 0; i < 2; i++) {
          const a = a0 + i * Math.PI + r(-0.3, 0.3), x = f.x + Math.sin(a) * (f.r - 1.2), z = f.z + Math.cos(a) * (f.r - 1.2);
          parts.push([bowlGeo(), x, 0, z, 0, r(0, TAU), 0, 1, 1, 1, 1]);
          glow.push([bowlFireGeo(), x, 0, z, 0, r(0, TAU), 0, 1, 1, 1, 1]);
        }
        const ab = a0 + Math.PI / 2, bx = f.x + Math.sin(ab) * (f.r - 0.8), bz = f.z + Math.cos(ab) * (f.r - 0.8);
        parts.push([bannerGeo(), bx, 0, bz, 0, ab + Math.PI / 2, 0, 1, 1, 1, 1]);
      }
      else if (f.kind === 'waystone') {
        parts.push([waystoneGeo(), f.x, 0, f.z, 0, r(0, TAU), 0, 1, 1, 1, 1]);
      } else if (f.kind === 'tent') {
        // 帐篷：位置、朝向、大小都在布局里定好（有碰撞，见 openTry 的 14a）
        parts.push([tentGeo(), f.x, 0, f.z, 0, f.ang, 0, f.s, f.sy, f.s, 1]);
      } else if (f.kind === 'camp') {
        // 营地：火堆 + 一圈木桩（帐篷是单独的 tent 件）
        glow.push([fireGeo(), f.x, 0, f.z, 0, 0, 0, 1, 1, 1, 1]);
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * TAU + r(-0.1, 0.1), d = r(7.5, 8.5), x = f.x + Math.sin(a) * d, z = f.z + Math.cos(a) * d;
          if (W.sdAt(x, z) < 0.6 || rnd() < 0.35) continue;
          parts.push([stakeGeo(), x, 0, z, r(-0.25, 0.25), r(0, TAU), r(-0.25, 0.25), 1, r(0.8, 1.2), 1, 1]);
        }
      }
    }
    if (parts.length) {
      const m = new T.Mesh(L.ashMerge(parts), ctx.own(ctx.makeToonMat({ brush: 0.12, brushScale: 0.6, soft: 0.1 })));
      m.castShadow = m.receiveShadow = true;
      m.name = 'openProps';
      ctx.group.add(m);
      out.openProps = m;
    }
    if (glow.length) {
      const m = new T.Mesh(L.ashMerge(glow), ctx.own(new T.MeshBasicMaterial({ vertexColors: true, fog: true })));
      m.name = 'openGlow';
      ctx.group.add(m);
      out.openGlow = m;
    }
    if (OPEN.chunk !== false) out.chunks = chunkify(ctx.group, ctx.own);
    return out;
  }
  // ---------- 切块：大网格按 40 m 的格子分成几块，各自算包围球，镜头外的块不画 ----------
  // 静态网格（非实例化，> 6000 个三角形、外接框 > 60 m）：按三角形重心分到格子里，每块一个新的 index（共用顶点数据）。
  // 实例化网格默认不切（rock-dedupe，见下面）；OPEN.chunkInst = true 时才按实例位置分到格子里（> 64 个实例、frustumCulled = false 的那些）。
  // own：换区时一起释放（切出来的几何体 / 实例化网格不登记会每次进区漏一份）
  function chunkify(group, own) {
    const CH = OPEN.chunkM || 40, stats = { meshes: 0, chunks: 0, inst: 0, ichunks: 0 };
    const kids = group.children.slice();
    for (const m of kids) {
      if (m.userData.noChunk) continue;
      if (m.isInstancedMesh) {
        // 实例化网格不切（rock-dedupe）：它们本来就有逐实例的远处剔除（icull）；而且建区后的空档任务（成簇的岩石）会把岩石换成新的实例化网格，
        // 切过的旧块还留在场景里，同一批岩石画两遍、draw / 三角面白花，实例数还跟着 icull 的时机变（bench 高画质两种状态）
        if (OPEN.chunkInst !== true) continue;
        if (m.count < 64 || m.frustumCulled) continue;
        const g = m.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        const gr = g.boundingSphere.radius, buckets = new Map(), mt = new T.Matrix4(), p = new T.Vector3(), col = new T.Color();
        for (let i = 0; i < m.count; i++) {
          m.getMatrixAt(i, mt);
          p.setFromMatrixPosition(mt);
          const k = Math.floor(p.x / CH) + ',' + Math.floor(p.z / CH);
          if (!buckets.has(k)) buckets.set(k, []);
          buckets.get(k).push(i);
        }
        if (buckets.size < 3) continue;
        for (const list of buckets.values()) {
          const im = own(new T.InstancedMesh(g, m.material, list.length));
          const box = new T.Box3();
          let sMax = 1;
          list.forEach((i, j) => {
            m.getMatrixAt(i, mt);
            im.setMatrixAt(j, mt);
            if (m.instanceColor) {
              m.getColorAt(i, col);
              im.setColorAt(j, col);
            }
            p.setFromMatrixPosition(mt);
            box.expandByPoint(p);
            sMax = Math.max(sMax, mt.getMaxScaleOnAxis());
          });
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          // 包围球：按实例位置的外接框 + 几何体半径 × 最大缩放（three 按 geometry.boundingSphere 裁剪 InstancedMesh：r186 用 im.boundingSphere）
          const sph = new T.Sphere();
          box.getBoundingSphere(sph);
          sph.radius += gr * sMax;
          im.boundingSphere = sph;
          im.frustumCulled = true;
          im.castShadow = m.castShadow;
          im.receiveShadow = m.receiveShadow;
          im.renderOrder = m.renderOrder;
          im.name = (m.name || 'inst') + '#';
          im.onBeforeRender = m.onBeforeRender;
          im.layers.mask = m.layers.mask;
          im.visible = m.visible;
          group.add(im);
          stats.ichunks++;
        }
        m.visible = false;
        m.userData.chunked = true;
        stats.inst++;
        continue;
      }
      if (!m.isMesh || !m.geometry || !m.geometry.attributes.position) continue;
      const g = m.geometry, pos = g.attributes.position, idx = g.index;
      const nTri = idx ? idx.count / 3 : pos.count / 3;
      if (nTri < 6000) continue;
      if (!g.boundingBox) g.computeBoundingBox();
      const bb = g.boundingBox;
      if (bb.max.x - bb.min.x < 60 && bb.max.z - bb.min.z < 60) continue;
      if (m.matrixWorldNeedsUpdate || m.position.lengthSq() > 1e-6 || m.rotation.y !== 0 || m.scale.x !== 1) continue; // 只切没有变换的网格（世界坐标 = 顶点坐标）
      // 直接读 typed array（BufferAttribute 的 getX 每次一个函数调用，十几万个三角形要几十毫秒；map-big：建区时间）。
      // 两遍：先数每块多少个三角形，再按原来的三角形顺序填；块的先后 = 第一次出现的先后（和原来 Map 的插入顺序一样）
      if (pos.isInterleavedBufferAttribute || (idx && idx.isInterleavedBufferAttribute)) continue;
      const PA = pos.array, ps = pos.itemSize, IA = idx ? idx.array : null, tri = new Int32Array(nTri), keyOf = new Map(), cnt = [];
      for (let t = 0; t < nTri; t++) {
        const a = IA ? IA[t * 3] : t * 3, b = IA ? IA[t * 3 + 1] : t * 3 + 1, c = IA ? IA[t * 3 + 2] : t * 3 + 2;
        const cx = (PA[a * ps] + PA[b * ps] + PA[c * ps]) / 3, cz = (PA[a * ps + 2] + PA[b * ps + 2] + PA[c * ps + 2]) / 3;
        const k = Math.floor(cx / CH) * 65536 + Math.floor(cz / CH);
        let q = keyOf.get(k);
        if (q === undefined) keyOf.set(k, (q = cnt.length)), cnt.push(0);
        cnt[q]++;
        tri[t] = q;
      }
      if (cnt.length < 3) continue;
      const big = pos.count > 65535, lists = cnt.map((n) => (big ? new Uint32Array(n * 3) : new Uint16Array(n * 3))), fill = new Int32Array(cnt.length);
      for (let t = 0; t < nTri; t++) {
        const q = tri[t], L2 = lists[q];
        let f = fill[q];
        L2[f++] = IA ? IA[t * 3] : t * 3;
        L2[f++] = IA ? IA[t * 3 + 1] : t * 3 + 1;
        L2[f++] = IA ? IA[t * 3 + 2] : t * 3 + 2;
        fill[q] = f;
      }
      for (const I of lists) {
        const ng = own(new T.BufferGeometry());
        for (const name of Object.keys(g.attributes)) ng.setAttribute(name, g.attributes[name]);
        ng.setIndex(new T.BufferAttribute(I, 1));
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (let i = 0; i < I.length; i++) {
          const o = I[i] * ps, x = PA[o], y = PA[o + 1], z = PA[o + 2];
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          if (z < z0) z0 = z;
          if (z > z1) z1 = z;
        }
        const box = new T.Box3(new T.Vector3(x0, y0, z0), new T.Vector3(x1, y1, z1));
        ng.boundingBox = box;
        ng.boundingSphere = box.getBoundingSphere(new T.Sphere());
        const cm = new T.Mesh(ng, m.material);
        cm.castShadow = m.castShadow;
        cm.receiveShadow = m.receiveShadow;
        cm.renderOrder = m.renderOrder;
        cm.name = (m.name || 'mesh') + '#';
        cm.onBeforeRender = m.onBeforeRender;
        cm.layers.mask = m.layers.mask;
        cm.visible = m.visible;
        cm.userData.chunkOf = m.name || '';
        group.add(cm);
        stats.chunks++;
      }
      m.visible = false;
      m.userData.chunked = true;
      stats.meshes++;
    }
    return stats;
  }
  // 一区的开放图地形：生成器共用 openGen（按 G.OPEN_ZONES[id] 配置），外观 / 动画 / 定时机关先走那一区原来的（或它的 openDress / openFx / openTick）
  const openTerrain = (B) => {
    const fx = B.openFx || B.fx;
    return {
      gen: openGen,
      dress: (zone, ctx) => openDress(zone, ctx, B),
      fx: (dt, D, ctx) => {
        if (fx) fx(dt, D, ctx);
        revealTick();
      },
      tick: B.openTick || B.tick,
      orig: B,
    };
  };
  // map-prep：装开放式生成器的区域 = G.OPEN_ZONES 里写了 areas（分片）的那些，而且 world.js 里有它原来的地形。
  // 网址 ?openmap=-frost,storm：这几区这一次不装（照旧原来的布局，单张地图）；?openmap=0 整个文件不加载（index.html），所有区都是原来的
  const OPEN_SKIP = ((location.search.match(/[?&]openmap=-([a-z,]+)/) || [])[1] || '').split(',').filter(Boolean);
  const OPEN_INSTALL = {};
  for (const id of Object.keys(G.OPEN_ZONES || {})) {
    if (!G.OPEN_ZONES[id].areas || !ZONE_TERRAIN[id] || OPEN_SKIP.indexOf(id) >= 0) continue;
    OPEN_INSTALL[id] = { orig: ZONE_TERRAIN[id], open: openTerrain(ZONE_TERRAIN[id]) };
    ZONE_TERRAIN[id] = OPEN_INSTALL[id].open;
    G.OPEN_ON[id] = true;
  }
  for (const id in OPEN_INSTALL) if (TXT[id]) applyText(id, true);
  G.openMap = Object.keys(G.OPEN_ON).some((id) => G.OPEN_ON[id]);
  W.openOrigAsh = ASH;
  W.openOrig = (id) => (OPEN_INSTALL[id] ? OPEN_INSTALL[id].orig : ZONE_TERRAIN[id]);
  W.openZones = () => Object.keys(OPEN_INSTALL);
  // 运行时开关（测试用：测原来生成器的那几步关掉开放式地图跑，跑完再打开）。id：只开关这一区；不写 = 装过的所有区。
  // 关掉以后进区就是原来的布局（单张地图），灰烬荒原的文案也换回去；下次进区生效。G.openMap = 还有没有区开着
  W.openMapSet = function (on, id) {
    on = !!on;
    for (const k of id ? [id] : Object.keys(OPEN_INSTALL)) {
      const I = OPEN_INSTALL[k];
      if (!I) continue;
      ZONE_TERRAIN[k] = on ? I.open : I.orig;
      G.OPEN_ON[k] = on;
      if (TXT[k]) applyText(k, on);
    }
    G.openMap = Object.keys(G.OPEN_ON).some((k) => G.OPEN_ON[k]);
    return on;
  };

  // ---------- 小地图迷雾：走过的地方才显示（4 m 一格，半径 26 m），地标一直显示（框外的画在边上当指向） ----------
  const FOG = { cell: 4, r: 26, grid: null, base: null, nx: 0, nz: 0, x0: 0, z0: 0, dirty: false, t: 0, seen: 0, total: 0, zone: null };
  W.openFog = FOG;
  function fogReset(zone) {
    const b = zone.bounds;
    FOG.zone = zone;
    FOG.x0 = b.minX;
    FOG.z0 = b.minZ;
    FOG.nx = Math.ceil((b.maxX - b.minX) / FOG.cell) + 1;
    FOG.nz = Math.ceil((b.maxZ - b.minZ) / FOG.cell) + 1;
    FOG.grid = new Uint8Array(FOG.nx * FOG.nz);
    FOG.total = 0;
    for (let j = 0; j < FOG.nz; j++) for (let i = 0; i < FOG.nx; i++) if (W.walkable(FOG.x0 + (i + 0.5) * FOG.cell, FOG.z0 + (j + 0.5) * FOG.cell, 0)) FOG.total++;
    FOG.seen = 0;
  }
  function revealAt(x, z) {
    const g = FOG.grid;
    if (!g) return;
    const c = FOG.cell, R2 = FOG.r * FOG.r;
    const i0 = Math.max(0, Math.floor((x - FOG.r - FOG.x0) / c)), i1 = Math.min(FOG.nx - 1, Math.floor((x + FOG.r - FOG.x0) / c));
    const j0 = Math.max(0, Math.floor((z - FOG.r - FOG.z0) / c)), j1 = Math.min(FOG.nz - 1, Math.floor((z + FOG.r - FOG.z0) / c));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * FOG.nx + i;
        if (g[k]) continue;
        const cx = FOG.x0 + (i + 0.5) * c, cz = FOG.z0 + (j + 0.5) * c;
        if ((cx - x) * (cx - x) + (cz - z) * (cz - z) > R2) continue;
        g[k] = 1;
        if (W.walkable(cx, cz, 0)) FOG.seen++;
        FOG.dirty = true;
      }
    }
  }
  function revealTick() {
    const z = W.zone;
    if (!z || !z.spec || !z.spec.open) return;
    if (FOG.zone !== z) {
      fogReset(z);
      FOG.dirty = true;
    }
    const P = G.player;
    if (P) revealAt(P.x, P.z);
    FOG.t += 1;
    if (FOG.dirty && FOG.t % 6 === 0) fogPaint();
  }
  W.openReveal = (x, z) => (revealAt(x, z), fogPaint());
  W.openRevealAll = () => {
    if (FOG.grid) FOG.grid.fill(1);
    FOG.seen = FOG.total;
    fogPaint();
  };
  // 底图画好时存一份；迷雾变了就把「底图 + 迷雾」重画进 MM.cv
  W.mmBuilt = function (zone, cv) {
    if (!zone.spec || !zone.spec.open) {
      FOG.base = null;
      return;
    }
    const b = document.createElement('canvas');
    b.width = cv.width;
    b.height = cv.height;
    b.getContext('2d').drawImage(cv, 0, 0);
    FOG.base = b;
    if (FOG.zone !== zone) fogReset(zone);
    // 起点和首领场地一开始就揭开（首领在哪本来就告诉了玩家：烬塔下）
    revealAt(zone.start.x, zone.start.z);
    if (zone.arena) revealAt(zone.arena.x, zone.arena.z);
    if (P0()) revealAt(G.player.x, G.player.z);
    fogPaint();
  };
  const P0 = () => G.player && W.zone && G.state && G.state.zone === W.zone;
  let fogCv = null;
  function fogPaint() {
    FOG.dirty = false;
    const MM = L.MM, cv = MM.cv, z = W.zone;
    if (!FOG.base || !cv || !z || !FOG.grid || FOG.base.width !== cv.width) return;
    if (!fogCv || fogCv.width !== FOG.nx || fogCv.height !== FOG.nz) {
      fogCv = document.createElement('canvas');
      fogCv.width = FOG.nx;
      fogCv.height = FOG.nz;
    }
    const fg = fogCv.getContext('2d'), im = fg.createImageData(FOG.nx, FOG.nz), D = im.data;
    for (let k = 0; k < FOG.grid.length; k++) {
      D[k * 4] = 12;
      D[k * 4 + 1] = 9;
      D[k * 4 + 2] = 8;
      D[k * 4 + 3] = FOG.grid[k] ? 0 : 236;
    }
    fg.putImageData(im, 0, 0);
    const g = cv.getContext('2d'), dpr = cv.width / MM.cw;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(FOG.base, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(fogCv, FOG.x0 * MM.s + MM.ox, FOG.z0 * MM.s + MM.oz, FOG.nx * FOG.cell * MM.s, FOG.nz * FOG.cell * MM.s);
    g.setTransform(1, 0, 0, 1, 0, 0);
    MM.vDirty = true;
  }
  // 迷雾里的宝箱不画（揭开以后才有）
  W.mmHide = (x, z) => !!(W.zone && W.zone.spec && W.zone.spec.open && !fogSeen(x, z));
  const LM_CSS = { spire: '#ff8a3c', tower: '#d8c8b0', tree: '#c8b08a', arch: '#e0d0b8' };
  const MINI_DIM = { dim: true };
  W.mmOverlay = function (g, X, Z, inMM, mx, my, S) {
    const z = W.zone;
    if (!z || !z.spec || !z.spec.open) return;
    const o = z.spec.open;
    // 路标石：青色小菱形
    for (const p of o.poi) {
      if (p.kind !== 'waystone') continue;
      const x = X(p.x), y = Z(p.z);
      if (!inMM(x, y)) continue;
      g.fillStyle = '#7fe6ff';
      g.beginPath();
      g.moveTo(x, y - 3.5);
      g.lineTo(x + 3, y);
      g.lineTo(x, y + 3.5);
      g.lineTo(x - 3, y);
      g.closePath();
      g.fill();
    }
    // 中途路标石：青色菱形，没点亮时只画边
    for (const p of o.poi) {
      if (p.kind !== 'checkpoint') continue;
      const x = X(p.x), y = Z(p.z);
      if (!inMM(x, y)) continue;
      const lit = CP.zone === z && CP.on;
      g.beginPath();
      g.moveTo(x, y - 4);
      g.lineTo(x + 3.4, y);
      g.lineTo(x, y + 4);
      g.lineTo(x - 3.4, y);
      g.closePath();
      g.lineWidth = 1.6;
      g.strokeStyle = '#7fe6ff';
      g.stroke();
      if (lit) {
        g.fillStyle = '#7fe6ff';
        g.fill();
      }
    }
    // 小首领：一直显示（框外不画）；打败了变暗。minimap-v2：排进小地图的像素图标（本体的样子 + 一齿王冠，出口前守关的两齿），
    // 醒着的时候跟着本体走；没有图标队列（W.mmPush）时照旧画暗底红边的菱形
    for (const m of o.minis || []) {
      const q = MZ.zone === z ? MZ.list.find((k) => k.m === m) : null, done = !!(q && q.done);
      const live = q && q.e && !q.e.dead && q.e.awake;
      const x = X(live ? q.e.x : m.x), y = Z(live ? q.e.z : m.z);
      if (!inMM(x, y)) continue;
      if (W.mmPush) {
        const D = q ? q.def : miniDefOf(z, m);
        W.mmPush((m.gate ? 'gate_' : 'mini_') + (D ? D.id : '') + (done ? '_dim' : ''), x, y, 'mini', done ? MINI_DIM : null);
        continue;
      }
      g.beginPath();
      g.moveTo(x, y - 5);
      g.lineTo(x + 4.2, y);
      g.lineTo(x, y + 5);
      g.lineTo(x - 4.2, y);
      g.closePath();
      g.fillStyle = done ? '#3a3636' : '#2a1010';
      g.fill();
      g.lineWidth = 1.8;
      g.strokeStyle = done ? '#807878' : '#ff4a3a';
      g.stroke();
    }
    // 营地（揭开以后）：橙色小三角
    for (const p of o.poi) {
      if (p.kind !== 'camp' || !fogSeen(p.x, p.z)) continue;
      const x = X(p.x), y = Z(p.z);
      if (!inMM(x, y)) continue;
      g.fillStyle = '#ff9a3c';
      g.beginPath();
      g.moveTo(x, y - 3.5);
      g.lineTo(x + 3.5, y + 3);
      g.lineTo(x - 3.5, y + 3);
      g.closePath();
      g.fill();
    }
    // 地标：一直显示；框外的贴在框边上，指向它
    const cx = mx + S / 2, cy = my + S / 2;
    for (const q of o.landmarks) {
      let x = X(q.x), y = Z(q.z);
      const inside = inMM(x, y);
      if (!inside) {
        const dx = x - cx, dy = y - cy, k = (S / 2 - 6) / Math.max(Math.abs(dx), Math.abs(dy), 1e-6);
        x = cx + dx * k;
        y = cy + dy * k;
      }
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.lineWidth = 2;
      g.fillStyle = LM_CSS[q.type] || '#fff';
      g.beginPath();
      if (q.type === 'spire') {
        g.moveTo(x, y - 5);
        g.lineTo(x + 3, y + 4);
        g.lineTo(x - 3, y + 4);
      } else {
        g.rect(x - 2.5, y - 4, 5, 8);
      }
      g.closePath();
      g.stroke();
      g.fill();
    }
  };
  function fogSeen(x, z) {
    if (!FOG.grid) return true;
    const i = Math.floor((x - FOG.x0) / FOG.cell), j = Math.floor((z - FOG.z0) / FOG.cell);
    return i >= 0 && j >= 0 && i < FOG.nx && j < FOG.nz && !!FOG.grid[j * FOG.nx + i];
  }

  // ---------- 钩子：game.js / enemies.js / main.js 在这个文件之后才加载，第一次建区时再装（openGen / openDress 开头调） ----------
  let hooked = false;
  function installHooks() {
    if (hooked || !G.spawnZoneMobs || !G.updateEnemies || !G.rollEncounters) return;
    hooked = true;
    // 异兆：开放式地图大，进区掷 3 个（层级 ≥ 1 掷 4 个），点位照旧由 W.encSite 挑；等房间清空的异兆把还没刷出来的怪也算上
    const rollEnc0 = G.rollEncounters;
    G.rollEncounters = function (zone, tier, force) {
      let out;
      if (force || !zone || !zone.spec || !zone.spec.open || (G.debug && G.debug.noEnc)) out = rollEnc0.call(this, zone, tier, force);
      else {
        const wi = (tier | 0) >= 1 ? 1 : 0, pool = G.ENC_IDS.filter((id) => G.encW(id, wi) > 0), list = []; // G.encW：没认识铁匠时他的权重按 0 算（game.js）
        const ne = cfgFor(zone.def).enc;
        for (let n = ne ? ne[wi] : wi ? 4 : 3; n > 0 && pool.length; n--) {
          const id = G.weighted(pool, (k) => G.encW(k, wi));
          pool.splice(pool.indexOf(id), 1);
          list.push(id);
        }
        out = rollEnc0.call(this, zone, tier, list);
      }
      if (LZ.zone === zone) for (const enc of G.state.enc || []) if (enc.roomMobs) for (const m of LZ.members) if (!m.e && W.roomAt(m.x, m.z) === enc.site.room) enc.roomMobs.push(m.proxy);
      return out;
    };
    // 异兆不放进小首领的场子，也不贴着中途路标石（14 m）
    const site0 = W.encSite;
    if (site0) {
      W.encSite = function (type, taken, filter) {
        const z = W.zone, o = z && z.spec && z.spec.open;
        if (!o || (!(o.minis && o.minis.length) && !o.checkpoint)) return site0.apply(this, arguments);
        const bad = (s) => (o.minis || []).some((m) => m.room === s.room || Math.hypot(m.x - s.x, m.z - s.z) < m.r + 6) || (o.checkpoint && Math.hypot(o.checkpoint.x - s.x, o.checkpoint.z - s.z) < 14);
        return site0.call(this, type, taken, (s) => (!filter || filter(s)) && !bad(s));
      };
    }
    const spawn0 = G.spawnZoneMobs;
    G.spawnZoneMobs = function (zone) {
      lzReset();
      mzBuild(zone);
      if (!zone || !zone.spec || !zone.spec.open || OPEN.lazy === false) return spawn0.call(this, zone);
      return lzBuild(zone, spawn0, this);
    };
    const upd0 = G.updateEnemies;
    G.updateEnemies = function (dt) {
      const z = G.state.zone;
      if (LZ.zone && LZ.zone === z && LZ.left) lzTick();
      if (MZ.zone && MZ.zone === z) mzTick();
      const r = upd0.call(this, dt);
      if (z && z.spec && z.spec.open) leashTick();
      return r;
    };
    const kill0 = G.killEnemy;
    G.killEnemy = function (e) {
      const was = !!(e && !e.dead);
      const r = kill0.apply(this, arguments);
      if (was && e.dead && e.mini && !e.mini.done) miniWin(e);
      return r;
    };
    // 中途路标石（检查点）：摸到以后，倒下就在它旁边站起来（首领战里倒下照旧回场地门外）
    const resp0 = G.respawn;
    G.respawn = function () {
      const P = G.player, cp = CP.zone === G.state.zone && CP.on ? CP.spawn : null;
      if (cp && !P.respawnAt) P.respawnAt = { x: cp.x, z: cp.z };
      return resp0.apply(this, arguments);
    };
    const clr0 = G.clearEnemies;
    if (clr0) {
      G.clearEnemies = function () {
        lzReset();
        mzReset();
        return clr0.apply(this, arguments);
      };
    }
    const pre0 = W.precompile;
    if (pre0) {
      W.precompile = function () {
        const r = pre0.apply(this, arguments);
        lzWarmDone();
        return r;
      };
    }
    if (G.debug && G.debug.killAll) {
      const ka0 = G.debug.killAll;
      G.debug.killAll = function () {
        G.spawnAllPlanned();
        return ka0.apply(this, arguments);
      };
    }
  }
  W.openInstallHooks = installHooks;

  // ---------- 怪群按距离懒生成（确定性） ----------
  // 1. 建区（G.spawnZoneMobs，和现在同一时刻）：照原来的布怪代码跑一遍，只是把 G.spawnMob 临时换成记录器——
  //    人数、站位、种类、加人、精英晋升取的随机数和原来同一顺序；每只再取一个 32 位种子（也在建区时、按顺序取）。不建网格、不进 state.enemies。
  // 2. 刷出来：玩家离怪群中心 < SPAWN_D（72 m）就开始刷，每个模拟步每群刷 2 只；< FLUSH_D（60 m）或群里有怪醒了就把剩下的一次刷完。
  //    updateEnemies 本来就整帧跳过离玩家 > 50 m 的怪（SKIP_DIST），所以一只怪在能被更新、唤醒、打到之前一定已经刷出来了。
  // 3. 刷的时候 Math.random 临时换成这只怪自己的 mulberry32(种子)，刷完立刻换回：全局的模拟随机序列不受刷怪时机影响。
  //    期间建模型（W.makeMob，画面代码）的 Math.random 再换成数数的哨兵（取 G.vr），不吃这只怪的模拟序列；实验室里断言哨兵 0 次、Math.random 已复原。
  // 4. 刷出来的怪按建区时的顺序（planIdx）插进 state.enemies，不是追加到末尾：遍历顺序和「进区全刷」一样，只是少了还没刷的。
  const SPAWN_D = 72, FLUSH_D = 60, PER_STEP = 2;
  const LZ = { zone: null, members: [], packs: [], left: 0, xpK: 1, warm: [], stats: { spawned: 0, vis: 0, restoreFail: 0, maxStepMs: 0, packs: 0 } };
  W.openLazy = LZ;
  function lzReset() {
    LZ.zone = null;
    LZ.members = [];
    LZ.packs = [];
    LZ.left = 0;
  }
  function lzBuild(zone, spawn0, self) {
    const real = G.spawnMob, rec = [];
    G.spawnMob = function (type, x, z, level, opts) {
      const stub = {};
      const m = { idx: rec.length, type, x, z, level, opts: Object.assign({}, opts || {}), seed: (Math.random() * 4294967296) >>> 0, stub, e: null };
      m.proxy = { home: { x, z }, get dead() { return m.e ? m.e.dead : false; } };
      rec.push(m);
      return stub;
    };
    let out;
    try {
      out = spawn0.call(self, zone);
    } finally {
      G.spawnMob = real;
    }
    LZ.zone = zone;
    LZ.members = rec;
    LZ.xpK = cfgFor(zone.def).xpK || 1;
    const byPack = new Map();
    for (const m of rec) {
      const k = m.opts.pack == null ? 'solo' + m.idx : m.opts.pack;
      if (!byPack.has(k)) byPack.set(k, { id: k, list: [], x: 0, z: 0, next: 0, started: false, done: false, leader: null });
      byPack.get(k).list.push(m);
    }
    for (const pk of byPack.values()) {
      for (const m of pk.list) (pk.x += m.x / pk.list.length), (pk.z += m.z / pk.list.length);
      LZ.packs.push(pk);
    }
    LZ.left = rec.length;
    LZ.stats.packs = LZ.packs.length;
    // 领群（渊印）：建区时按计划定（同 sealLeaders：有精英先选精英，否则体型最大、生命最多的），刷出来时标上
    if (G.runMods && G.runMods.aura) {
      for (const pk of LZ.packs) {
        if (pk.list.length < 2) continue;
        let best = null, bs = -1;
        for (const m of pk.list) {
          const def = G.MOBS[m.type], el = !!m.opts.elite, r = def.r * (el ? 1.25 : 1);
          const RM = G.runMods, hpK = RM.tough ? 1 + RM.tough.hp : 1;
          const hp = Math.max(1, Math.round(def.hp * G.hpScale(m.level) * (el ? 4.5 : m.opts.horde ? G.BALANCE.mobHp : 1) * hpK));
          const sc = (el ? 100 : 0) + r * 10 + hp / 1e6;
          if (sc > bs) (bs = sc), (best = m);
        }
        pk.leader = best;
      }
    }
    // 模型 / 材质预热：每种（种类, 精英）建一个，放在地下，进区预热（W.precompile）编好着色器后删掉
    const seenT = new Set();
    for (const m of rec) {
      const k = m.type + (m.opts.elite ? '*' : '');
      if (seenT.has(k)) continue;
      seenT.add(k);
      const ent = visOnly(() => W.makeMob(m.type, G.TYPE_HEX[zone.def.elem], !!m.opts.elite));
      W.setEnt(ent, zone.start.x, zone.start.z, 0);
      ent.group.position.y = -30;
      LZ.warm.push(ent);
    }
    // 起点附近（< SPAWN_D）的怪群现在就刷
    lzTick(true);
    return out;
  }
  function lzWarmDone() {
    for (const ent of LZ.warm) W.removeEnt(ent);
    LZ.warm.length = 0;
  }
  // 画面代码：期间 Math.random 换成数数的哨兵（取画面随机数 G.vr），不吃模拟序列
  function visOnly(fn) {
    const r0 = Math.random;
    Math.random = () => (LZ.stats.vis++, G.vr());
    try {
      return fn();
    } finally {
      Math.random = r0;
    }
  }
  function spawnMember(m) {
    const saved = Math.random, mk = W.makeMob, rng = mulberry32(m.seed);
    Math.random = rng;
    W.makeMob = function () {
      const a = arguments;
      return visOnly(() => mk.apply(W, a));
    };
    let e;
    try {
      e = G.spawnMob(m.type, m.x, m.z, m.level, m.opts);
    } finally {
      Math.random = saved;
      W.makeMob = mk;
    }
    if (Math.random !== saved) LZ.stats.restoreFail++;
    for (const k of Object.keys(m.stub)) e[k] = m.stub[k]; // 布怪代码在 spawnMob 之后写的（ambush / packExtra）
    if (LZ.xpK !== 1) e.xpK = (e.xpK === undefined ? 1 : e.xpK) * LZ.xpK; // 这一区的经验系数（图大了怪多了，出区等级不变）
    e.planIdx = m.idx;
    m.e = e;
    // 按 planIdx 插回原位
    const arr = G.state.enemies;
    if (arr[arr.length - 1] === e) {
      arr.pop();
      let at = 0;
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i].planIdx !== undefined && arr[i].planIdx < m.idx) {
          at = i + 1;
          break;
        }
      }
      arr.splice(at, 0, e);
    }
    LZ.left--;
    LZ.stats.spawned++;
    return e;
  }
  function packDone(pk) {
    pk.done = true;
    if (pk.leader && pk.leader.e) {
      const L0 = pk.leader.e;
      L0.leader = true;
      for (const m of pk.list) if (m.e && m.e !== L0) m.e.leaderOf = L0;
      if (W.sealAura && G.sealLeaders) W.sealAura(G.sealLeaders());
    }
  }
  function lzTick(sync) {
    const P = G.player, t0 = performance.now();
    if (!P) return;
    for (const pk of LZ.packs) {
      if (pk.done) continue;
      const d = Math.hypot(P.x - pk.x, P.z - pk.z);
      if (!pk.started) {
        if (d >= SPAWN_D) continue;
        pk.started = true;
      }
      const woke = pk.list.some((m) => m.e && (m.e.awake || m.e.hp < m.e.maxHp));
      const n = sync || d < FLUSH_D || woke ? pk.list.length : PER_STEP;
      for (let k = 0; k < n && pk.next < pk.list.length; k++) spawnMember(pk.list[pk.next++]);
      if (pk.next >= pk.list.length) packDone(pk);
    }
    const ms = performance.now() - t0;
    if (!sync && ms > LZ.stats.maxStepMs) LZ.stats.maxStepMs = ms;
  }
  // 测试 / 调试：把还没刷的全刷出来（按 planIdx 顺序）
  G.spawnAllPlanned = function () {
    if (!LZ.zone || LZ.zone !== G.state.zone || !LZ.left) return 0;
    let n = 0;
    for (const pk of LZ.packs) {
      if (pk.done) continue;
      pk.started = true;
      while (pk.next < pk.list.length) (spawnMember(pk.list[pk.next++]), n++);
      packDone(pk);
    }
    return n;
  };
  // 拴绳（只在开放式地图）：群里的怪离家 > 45 m、玩家又在 20 m 外，或者玩家已经在 50 m 外，就失去目标走回家（和渊契「无光」的回家一样）
  const LEASH = { home: 45, player: 20, far: 50 };
  // 回家的怪离玩家 > 50 m（updateEnemies 整帧跳过它、镜头也看不到）就直接回到家里：不然它会停在半路，一直站在离家 35–45 m 的地方
  function leashTick() {
    const P = G.player;
    for (const e of G.state.enemies) {
      if (e.homing && !e.awake && !e.dead && e.home && e.pack != null && Math.hypot(e.x - P.x, e.z - P.z) > 50) {
        e.x = e.home.x;
        e.z = e.home.z;
        e.homing = false;
        W.setEnt(e.ent, e.x, e.z, e.ang);
        LZ.stats.homed = (LZ.stats.homed || 0) + 1;
        continue;
      }
      if (e.dead || e.isBoss || !e.awake || e.enc || e.summoned || e.pack == null || !e.home) continue;
      const dp = Math.hypot(e.x - P.x, e.z - P.z);
      // 离家太远且玩家不在跟前；或者玩家已经甩开到 50 m 外（updateEnemies 跳过它，醒着也只会停在原地）
      if (dp <= LEASH.far && (Math.hypot(e.x - e.home.x, e.z - e.home.z) <= LEASH.home || dp <= LEASH.player)) continue;
      e.awake = e.wasAwake = false;
      e.homing = true;
      e.foe = null;
      e.state = 'idle';
      e.stateT = 0;
      if (G.cancelTelegraphs) G.cancelTelegraphs(e);
      LZ.stats.leashed = (LZ.stats.leashed || 0) + 1;
    }
  }

  // ---------- 小首领（spec.open.minis，名册见 data.js 的 G.MINI_BOSS）----------
  // 建区时（G.spawnZoneMobs）只记下场子；玩家走到 45 m 内才刷（updateEnemies 跳过 > 50 m 的怪，刷出来之前碰不到它）。
  // 刷的时候 Math.random 换成这个场子自己的 mulberry32(种子)（种子在布局里，跟着布局种子走），建模型的画面代码换成数数的哨兵（同怪群懒生成）。
  // 本体是一只精英：体型、生命、伤害、架势按名册放大，名号机制借游荡者的（G.makeWanderer，巡逻的两个端点都是场子中心 = 站着不动），
  // 拴在场子那一格里；另加一记重砸和半血的连砸（圆形预警）。击败：照常走精英的掉落表（物品等级 = 它的等级；装备件数按 G.LOOT.mini，通货 / 宝石照旧），另外必定一件稀有 + 通货（rew，G.encReward），小地图上的标记变灰
  const MINI_SPAWN = 45;
  const MZ = { zone: null, list: [], stats: { spawned: 0, killed: 0 } };
  W.openMinis = MZ;
  const CP = { zone: null, at: null, spawn: null, on: false };
  W.openCheckpoint = CP;
  function mzReset() {
    MZ.zone = null;
    MZ.list = [];
  }
  function mzBuild(zone) {
    mzReset();
    const o = zone && zone.spec && zone.spec.open;
    CP.zone = zone;
    CP.at = o && o.checkpoint ? o.checkpoint : null;
    CP.on = false;
    // 站起来的位置：路标石旁边 1.8–2.6 m 能站的一点（路标石本身有碰撞）
    CP.spawn = null;
    if (CP.at) {
      for (let k = 0; k < 32 && !CP.spawn; k++) {
        const a = (k / 16) * Math.PI, d = k < 16 ? 1.8 : 2.6, x = CP.at.x + Math.sin(a) * d, z = CP.at.z + Math.cos(a) * d;
        if (W.walkable(x, z, 0.6)) CP.spawn = { x, z };
      }
      if (!CP.spawn) CP.spawn = { x: CP.at.x, z: CP.at.z };
    }
    MZ.exitOpen = false;
    MZ.exitHint = false;
    if (o && zone.spec.exit && exitFree(zone)) exitOpen(zone);
    if (!o || !o.minis || !o.minis.length) return;
    MZ.zone = zone;
    for (const m of o.minis) {
      const def = miniDefOf(zone, m);
      if (def) MZ.list.push({ m, def, e: null, done: false });
    }
  }
  // mini-presence：顶上的小首领血条（ui.js 每帧问 G.miniBar()）。交上手 = 活着、醒着、你也活着、离你不到 MINI_BAR_D 米；
  // 几只同时交上手时显示最近一次交上手 / 挨打的那只。死了、睡回去（倒下重生、拴绳）、你走远了、换区就收起
  const MINI_BAR_D = 30;
  const mzEngaged = (e, P) => !!(e && !e.dead && e.awake && P && !P.dead && Math.hypot(P.x - e.x, P.z - e.z) <= MINI_BAR_D);
  G.miniBar = function () {
    const S = G.state, P = G.player;
    if (!MZ.zone || MZ.zone !== S.zone) return null;
    let best = null, bk = -Infinity;
    for (const q of MZ.list) {
      const e = q.e;
      if (!q.eng || !mzEngaged(e, P)) continue;
      const k = Math.max(q.engT || 0, e.hurtAt || 0);
      if (k > bk) (bk = k), (best = e);
    }
    return best;
  };
  function mzTick() {
    const P = G.player;
    if (!P) return;
    for (const q of MZ.list) {
      const eng = mzEngaged(q.e, P);
      if (eng && !q.eng) q.engT = G.state.time;
      q.eng = eng;
    }
    for (const q of MZ.list) {
      if (q.e || q.done) continue;
      if (Math.hypot(P.x - q.m.x, P.z - q.m.z) >= MINI_SPAWN) continue;
      q.e = mzSpawn(q);
    }
    // 走到还封着的出口广场：提示一次去打守关者（小地图上暗底红边的菱形）
    const ez = MZ.zone, ea = ez && ez.spec.exit ? ez.arena : null;
    if (ea && !MZ.exitOpen && !MZ.exitHint && !P.dead && Math.hypot(P.x - ea.x, P.z - ea.z) <= ea.r + 1) {
      MZ.exitHint = true;
      W.text(P.x, P.z, G.T('出口还封着：先打倒守关者'), '#ffb070', 22, { kind: 'tag', plate: true, y: 2.8 });
    }
    if (CP.at && !CP.on && !P.dead && Math.hypot(P.x - CP.at.x, P.z - CP.at.z) <= CP.at.r + 0.6) {
      CP.on = true;
      W.ring(CP.at.x, CP.at.z, 2.2, 0x7fe6ff, 0.6);
      W.burst(CP.at.x, 2.2, CP.at.z, 0x9ff0ff, 18, 4, 0.6);
      W.text(P.x, P.z, G.T('路标石已点亮'), '#9ff0ff', 22, { kind: 'tag', plate: true, y: 2.6 });
      if (G.sfx) G.sfx('gem');
    }
  }
  function mzSpawn(q) {
    const zone = MZ.zone, m = q.m, D = q.def;
    const type = zone.def.mobs.indexOf(D.base) >= 0 ? D.base : zone.def.mobs[0];
    if (type !== D.base) console.warn('[openmap] 小首领 ' + D.id + ' 的 base ' + D.base + ' 不在 ' + zone.def.id + ' 的怪物表里，退回 ' + type); // mini-anim：灰焰祭司曾经这样悄悄变成了游魂
    const rm = zone.rooms[m.room];
    const lvl = zone.level + (rm && rm.lv !== undefined ? rm.lv : 0) + (D.lv || 0);
    const saved = Math.random, mk = W.makeMob;
    Math.random = mulberry32(m.seed);
    W.makeMob = function () {
      const a = arguments;
      return visOnly(() => mk.apply(W, a));
    };
    let e;
    try {
      // defOver：换掉本体的一部分怪物数值（爆裂虫的小首领不自爆：ai 换成 melee）
      // model：小首领自己的外观（world.js 的 MINI_MOB；包没到先借 base 的外观），模拟照旧按 base（type）
      const look = D.model && W.hasMobLook && W.hasMobLook(D.model) ? D.model : undefined;
      e = G.spawnMob(type, m.x, m.z, lvl, { elite: true, awake: false, pack: null, look, def: D.defOver ? Object.assign({}, G.MOBS[type], D.defOver) : undefined });
      e.look = look;
      e.maxHp = e.hp = Math.max(1, Math.round(e.hp * D.hp));
      e.dmg = e.dmgBase = e.dmg * D.dmg;
      e.poiseBase = e.poiseMax = e.poise = Math.round((e.poiseMax || e.def.poise) * D.poise);
      miniFit(e, D, zone.def.boss);
      e.xpW = D.xpW;
      const xk = cfgFor(zone.def).xpK;
      if (xk && xk !== 1) e.xpK = xk;
      e.name = D.name;
      e.mini = q;
      G.initBuildUp(e);
      const doors = zone.links.filter((l) => l.a === m.room || l.b === m.room).map((l) => l.door);
      G.makeWanderer(e, D.title, [m.room], doors, m, m);
      const base = e.encAi;
      e.encAi = function (en, dt, tg, td) {
        base(en, dt, tg, td);
        miniAi(en, dt, tg);
      };
      e.slamT = D.slam ? D.slam.every * 0.5 : 0;
      e.comboStep = 0;
    } finally {
      Math.random = saved;
      W.makeMob = mk;
    }
    if (Math.random !== saved) LZ.stats.restoreFail++;
    MZ.stats.spawned++;
    return e;
  }
  // mini-presence：体型按 G.MINI_SIZE 的统一规则（G.miniSize：本体的高 × k，宽有下限，首领封顶）。
  // 模拟只用打击半径 r（和攻击距离、血条高度），都只看数据表，和包到没到、画质无关；画面上的放大按这一刻挂着的骨架算：
  // 自己的模型（包到了）× s，借本体的外观（包没到）× sBase，包到了原地换模型时（ent.onSwap）换成 s。脚下是小首领自己的环（W.miniRing）
  function miniFit(e, D, boss) {
    const Z = G.miniSize(D, boss), ent = e.ent;
    e.r = Z.r;
    e.height = Z.h;
    e.reach = e.def.range + (e.r - e.def.r);
    e.miniZ = Z;
    const own = !!(D.model && ent.kind === D.model && !W.entBorrows(ent)); // 挂着自己的模型（不是借本体的外观在等包）
    const fit = (k) => {
      ent.k = k;
      ent.body.scale.setScalar(k);
    };
    fit(own ? Z.s : Z.sBase);
    ent.onSwap = own ? null : () => fit(Z.s);
    if (D.look && W.miniLook) W.miniLook(ent, D.look); // 外观收一档（见 G.MINI_BOSS 的 look）
    if (W.miniRing) W.miniRing(ent, Math.max(e.r + 0.6, Z.w * 0.42)); // 环在身子外面（宽的一半多一点，手里的长杆 / 锤头可以伸出去）
    return Z;
  }
  G.miniFit = (e, D, boss) => miniFit(e, D, boss === undefined ? G.state.zone && G.state.zone.def.boss : boss); // 测试 / 截图用
  // 重砸 / 连砸：和首领一样的圆形预警（敌方红边），落下时结算伤害。返回预警圈（出手动作按它对命中帧）
  function miniCircle(e, x, z, r, warn, k) {
    const seq = e.seq, el = e.elem || 'phys';
    return G.telegraph({
      shape: 'circle', x, z, r, dur: warn, dmg: e.dmg * k, dtype: el, owner: e, cancelIfOwnerDead: true, friendly: false,
      onFire() {
        if (e.dead || e.seq !== seq) return;
        W.foeHit(x, z, r, el, { k: 0.7 });
      },
    });
  }
  // ---------- 小首领的出手动作（mini-anim；只动画面，不取随机数）----------
  // 每一记落下的预警圈对一次出手动作，命中帧对在预警圈结算的那一刻（和 enemies.js 的 strikeAnim 同一个办法）：
  // 先播蓄力（hold，停在举起的姿势），剩下「出手动作的前半段」那么久时换成出手动作；连砸每一记各出手一次。
  // 动作名按骨架有没有挑：砸在自己身前 slam → attack；落在玩家脚下 / 名号的招 cast → attack；蓄力 slam_w / cast_w → windup。
  // 骨架没有某个动作时退回 windup → attack（旧的程序化骨架）；ent.gearClips 是这只换掉的同名动作
  const hasClip = (e, n) => !!((e.ent.gearClips && e.ent.gearClips[n]) || e.ent.rig.clips[n]);
  const pickClip = (e, a, b) => (hasClip(e, a) ? a : b);
  function miniStrikes(e, wclip, sclip, tgs, gap) {
    const ent = e.ent;
    if (!ent || ent.removed || !tgs.length) return;
    const lead = W.clipLead(ent, sclip), first = tgs[0].dur;
    W.play(ent, wclip, { dur: Math.max(0.1, first - lead), hold: true });
    e.mAnim = { q: tgs.map((tg, i) => ({ tg, clip: sclip, dur: i && gap ? Math.max(0.24, gap * 1.15) : 0 })) };
  }
  function miniAnim(e) {
    const A = e.mAnim, ent = e.ent;
    if (!A) return;
    if (!ent || ent.removed || e.dead || e.stunAnim || e.brokenT > 0) {
      // 破绽 / 眩晕：没有自己破绽动作的旧骨架还停在举起的蓄力姿势上，放掉
      if (ent && !ent.removed && !e.dead && /^(windup|slam_w|cast_w)$/.test(W.clipOf(ent) || '')) W.stop(ent, 0.15);
      e.mAnim = null;
      return;
    }
    const TG = G.state.telegraphs;
    while (A.q.length) {
      const h = A.q[0], tg = h.tg, left = tg.dur - tg.t;
      if (TG.indexOf(tg) < 0) {
        A.q.shift(); // 已经结算 / 被清掉（主人死了、换区）
        continue;
      }
      if (left > W.clipLead(ent, h.clip)) break;
      W.play(ent, h.clip, { contact: Math.max(left, 0.001), dur: h.dur || undefined, hold: false });
      A.q.shift();
    }
    if (!A.q.length) e.mAnim = null;
  }
  // 名号的招（拖烬的烬环、灰誓的立誓、镜影的分身、钩链）：wandererAi 在 base() 里放，这里看它的计数变了没有，补上动作并站住
  function miniTitle(e) {
    const T = e.title && G.WANDERER.titles[e.title];
    if (!T) return false;
    const step = e.encStep | 0, encT = e.encT || 0, prevT = e.mEncT;
    e.mEncT = encT;
    if (e.title === 'chain') {
      if (prevT === undefined || encT <= prevT + 1) return false;
      // 刚甩出钩链（encT 重新计时）：wandererAi 播了 windup，这里补上甩出去那一下，站住到钩链结算
      const tg = G.state.telegraphs.filter((t) => t.owner === e && t.shape === 'rect').pop();
      e.castT = Math.max(e.castT || 0, T.warn + 0.2);
      if (tg) miniStrikes(e, 'windup', pickClip(e, 'cast', 'attack'), [tg], 0);
      return true;
    }
    if (e.mStep === undefined) e.mStep = 0;
    if (step === e.mStep) return false;
    e.mStep = step;
    if (e.title === 'cinder') {
      // 烬环：一圈预警，T.warn 秒后一起落下；站住，举手 → 落下时出手
      const tgs = G.state.telegraphs.filter((t) => t.owner === e && t.shape === 'circle' && Math.abs(t.dur - T.warn) < 1e-6 && t.t < 0.05);
      e.castT = Math.max(e.castT || 0, T.warn + 0.2);
      if (tgs.length) miniStrikes(e, pickClip(e, 'cast_w', 'windup'), pickClip(e, 'cast', 'attack'), [tgs[0]], 0);
    } else {
      // 立誓（图腾）/ 镜影（分身）：当场生成，放一下施法动作，站住一会儿
      e.castT = Math.max(e.castT || 0, 0.6);
      if (!e.mAnim) W.play(e.ent, pickClip(e, 'cast', 'attack'), {}); // 正在连砸 / 重砸（还有没落下的圈）就不打断那一串出手动作
    }
    return true;
  }
  G.miniAnim = miniAnim; // enemies.js 每帧（画面那一段）调用：AI 被打断 / 暂停时出手动作也按时换上
  function miniAi(e, dt, tg) {
    if (miniTitle(e)) return;
    const D = e.mini.def, P = G.player, S = D.slam;
    if (!S || P.dead || tg !== P) return;
    const d = Math.hypot(P.x - e.x, P.z - e.z), a = Math.atan2(P.x - e.x, P.z - e.z);
    const CB = D.combo;
    if (CB && e.comboStep < CB.at.length && e.hp / e.maxHp < CB.at[e.comboStep] && e.state === 'idle' && !(e.castT > 0)) {
      e.comboStep++;
      const tgs = [];
      for (let i = 0; i < CB.n; i++) {
        const k = 1.6 + i * CB.step, x = e.x + Math.sin(a) * k, z = e.z + Math.cos(a) * k;
        if (!W.walkable(x, z, 0)) break;
        tgs.push(miniCircle(e, x, z, CB.r, CB.warn + i * CB.gap, CB.dmg));
      }
      const n = tgs.length;
      e.ang = a;
      e.atkCd = Math.max(e.atkCd, CB.warn + n * CB.gap + 0.4);
      e.castT = Math.max(e.castT || 0, CB.warn + Math.max(0, n - 1) * CB.gap + 0.2); // 连砸时站住（mini-anim）
      miniStrikes(e, pickClip(e, 'slam_w', 'windup'), pickClip(e, 'slam', 'attack'), tgs, CB.gap);
      W.text(e.x, e.z, G.T('连砸'), '#ffb070', 22, { kind: 'tag', y: 3.6 });
      e.slamT = Math.max(e.slamT, S.every * 0.7);
      return;
    }
    e.slamT -= dt;
    if (e.slamT > 0 || d > S.reach || e.state !== 'idle' || e.castT > 0) return;
    e.slamT = S.every;
    let x = P.x, z = P.z;
    const self = S.on !== 'target';
    if (self) {
      x = e.x + Math.sin(a) * S.off;
      z = e.z + Math.cos(a) * S.off;
    }
    e.ang = a;
    const t = miniCircle(e, x, z, S.r, S.warn, S.dmg);
    e.atkCd = Math.max(e.atkCd, S.warn + 0.4);
    e.castT = Math.max(e.castT || 0, S.warn + 0.2); // 重砸时站住（mini-anim）：以前预警期间照样追人，蓄力的姿势一路滑着走
    if (self) miniStrikes(e, pickClip(e, 'slam_w', 'windup'), pickClip(e, 'slam', 'attack'), [t], 0);
    else miniStrikes(e, pickClip(e, 'cast_w', 'windup'), pickClip(e, 'cast', 'attack'), [t], 0);
  }
  // 出口（spec.exit）：守关的小首领倒下后在出口广场中间开传送门，走近按 F 进下一片。这个区域打通过、或者下一片已经去过（路标石亮着），进来就开着
  function exitOpen(zone) {
    const S = G.state;
    if (!zone || !zone.spec || !zone.spec.exit || S.zone !== zone || S.portal) return false;
    const a = zone.arena;
    S.portal = { x: a.x, z: a.z, mesh: W.makePortal(a.x, a.z), to: { zone: S.zoneIdx, area: (S.area | 0) + 1 } };
    MZ.exitOpen = true;
    return true;
  }
  W.openExit = () => exitOpen(G.state.zone);
  function exitFree(zone) {
    const s = G.save, id = zone.def.id, nx = ((zone.def.area | 0) + 1);
    return s.cleared[id] !== undefined || !!((s.wp && s.wp[id]) & (1 << nx));
  }
  function miniWin(e) {
    const q = e.mini;
    q.done = true;
    MZ.stats.killed++;
    if (q.m.gate) exitOpen(MZ.zone);
    G.encReward(q.def.rew, e.level, e.x, e.z);
    W.text(e.x, e.z, G.TF('已击败「{name}」', { name: q.def.name }), '#ffd28a', 24, { kind: 'tag', plate: true, y: 3.8 });
    if (G.persist) G.persist();
  }
  // 调试 / 测试：把场子里的小首领现在就刷出来（不管距离），返回刷出来的个数
  W.openSpawnMinis = function () {
    let n = 0;
    for (const q of MZ.list) if (!q.e && !q.done) (q.e = mzSpawn(q)), n++;
    return n;
  };

  // ---------- 调试 / 截图：整张图的俯视示意（可走地面、障碍、主路线、兴趣点、地标视线） ----------
  W.openInfo = function () {
    const z = W.zone;
    if (!z || !z.spec || !z.spec.open) return null;
    const o = z.spec.open, rooms = z.rooms;
    let area = 0;
    const m = z.map;
    for (let j = 0; j < m.mz; j++) for (let i = 0; i < m.mx; i++) if (W.walkable(m.x0 + i * m.h2, m.z0 + j * m.h2, 0)) area += m.h2 * m.h2;
    // 主路线长度：起点 → 各门 → 场地中心
    const routePts = routeLine(z);
    let routeLen = 0;
    for (let i = 1; i < routePts.length; i++) routeLen += Math.hypot(routePts[i][0] - routePts[i - 1][0], routePts[i][1] - routePts[i - 1][1]);
    const deg = rooms.map(() => 0);
    for (const lk of z.links) (deg[lk.a]++), (deg[lk.b]++);
    return {
      seed: z.seed, rooms: rooms.length, cells: rooms.filter((r) => r.kind === 'room' || r.kind === 'side').length, mainRoute: o.route.length,
      links: z.links.length, area: Math.round(area), packs: z.packs.length, elites: z.packs.filter((p) => p.elite).length, chests: z.chests.length,
      deadEnds: rooms.filter((r) => (r.kind === 'side' || r.kind === 'room') && deg[r.id] <= 1).length, routeLen: Math.round(routeLen),
      bounds: z.bounds, landmarks: o.landmarks, poi: o.poi, enc: (G.state.enc || []).map((e) => ({ kind: e.kind, x: e.site.x, z: e.site.z })),
      grid: { nx: m.nx, nz: m.nz, h: m.h, ms: Math.round(m.ms) },
      fog: { seen: FOG.seen, total: FOG.total },
    };
  };
  function routeLine(z) {
    const o = z.spec.open, pts = [[z.start.x, z.start.z]];
    for (let i = 0; i + 1 < o.route.length; i++) {
      const a = o.route[i], b = o.route[i + 1], lk = z.links.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a));
      if (lk && lk.door && lk.kind === 'bridge') {
        // 过桥：沿桥的方向上桥、下桥（斜着穿过去会擦到桥边的熔岩）
        const br = z.feats.filter((f) => f.kind === 'bridge').sort((p, q) => Math.hypot(p.x - lk.door.x, p.z - lk.door.z) - Math.hypot(q.x - lk.door.x, q.z - lk.door.z))[0];
        const ux = Math.sin(br.ang), uz = Math.cos(br.ang), h = br.len / 2 + 1.5, prev = pts[pts.length - 1];
        const s0 = (prev[0] - br.x) * ux + (prev[1] - br.z) * uz >= 0 ? 1 : -1;
        pts.push([br.x + ux * h * s0, br.z + uz * h * s0], [br.x - ux * h * s0, br.z - uz * h * s0]);
      } else if (lk && lk.door) pts.push([lk.door.x, lk.door.z]);
      if (i + 1 < o.route.length - 1) pts.push([z.rooms[b].core.x, z.rooms[b].core.z]);
    }
    pts.push([z.arena.x, z.arena.z]);
    return pts;
  }
  W.openRouteLine = () => (W.zone ? routeLine(W.zone) : null);
  // 俯视示意图（canvas dataURL）。px：每米多少像素
  W.openOverview = function (o) {
    o = o || {};
    const z = W.zone, sp = z.spec, op = sp.open, b = z.bounds, px = o.px || 4, pad = 30;
    const w = Math.ceil((b.maxX - b.minX) * px) + pad * 2, h = Math.ceil((b.maxZ - b.minZ) * px) + pad * 2 + 70;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d');
    // 和小地图、镜头一样：-z 在上
    const X = (x) => pad + (x - b.minX) * px, Y = (zz) => pad + (zz - b.minZ) * px;
    const im = g.createImageData(w, h), D = im.data, m = z.map;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const wx = b.minX + (i - pad) / px, wz = b.minZ + (j - pad) / px, q = (j * w + i) * 4;
        const d = L.gridAt(m, m.sd, wx, wz);
        let c = [22, 17, 16];
        if (d >= 0) {
          const rm = W.roomAt(wx, wz), rr = z.rooms[rm];
          c = rr && rr.path ? [122, 102, 88] : [104, 88, 78];
          if (rr && rr.kind === 'arena') c = [130, 84, 70];
          if (rr && rr.kind === 'start') c = [110, 120, 128];
        } else {
          const mt = L.matAt(m, wx, wz);
          if (mt === MAT.LAVA) c = [214, 92, 40];
          else if (mt === MAT.WALL) c = [70, 64, 70];
          else if (d > -1.2) c = [52, 42, 40];
          else c = [34, 28, 28];
        }
        D[q] = c[0];
        D[q + 1] = c[1];
        D[q + 2] = c[2];
        D[q + 3] = 255;
      }
    }
    g.putImageData(im, 0, 0);
    // 格子边（细线，调试）
    if (o.cells !== false) {
      g.strokeStyle = 'rgba(255,240,220,0.10)';
      g.lineWidth = 1;
      for (const c of op.cells) {
        if (!c.alive) continue;
        g.beginPath();
        c.P.forEach((p, k) => (k ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))));
        g.closePath();
        g.stroke();
      }
    }
    // 房间图的连接（门）：细的浅色线
    g.strokeStyle = 'rgba(255,230,190,0.28)';
    g.lineWidth = 1.2;
    for (const lk of z.links) {
      const A = z.rooms[lk.a].core, B = z.rooms[lk.b].core, d = lk.door;
      g.beginPath();
      g.moveTo(X(A.x), Y(A.z));
      g.lineTo(X(d.x), Y(d.z));
      g.lineTo(X(B.x), Y(B.z));
      g.stroke();
    }
    // 其它路线（备选）：把主路线经过的格子罚分后再找两条
    const alts = altRoutes(z, 2);
    const altCol = ['rgba(120,200,255,0.85)', 'rgba(170,255,150,0.85)'];
    alts.forEach((pts, k) => {
      g.strokeStyle = altCol[k];
      g.lineWidth = 3;
      g.setLineDash([10, 7]);
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))));
      g.stroke();
    });
    g.setLineDash([]);
    // 主路线
    g.strokeStyle = '#ffd36a';
    g.lineWidth = 4;
    g.beginPath();
    routeLine(z).forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))));
    g.stroke();
    // 地标视线：起点 → 各地标（虚线），终点画塔形
    for (const q of op.landmarks) {
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.lineWidth = 1.5;
      g.setLineDash([3, 6]);
      g.beginPath();
      g.moveTo(X(z.start.x), Y(z.start.z));
      g.lineTo(X(q.x), Y(q.z));
      g.stroke();
      g.setLineDash([]);
    }
    // 怪群
    for (const p of z.packs) {
      g.fillStyle = p.elite ? '#ffc04a' : '#ff5a48';
      g.strokeStyle = '#000';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(X(p.x), Y(p.z), p.elite ? 6 : 4.5, 0, TAU);
      g.fill();
      g.stroke();
    }
    // 宝箱
    for (const c of z.chests) {
      g.fillStyle = '#ffe07a';
      g.strokeStyle = '#000';
      g.fillRect(X(c.x) - 5, Y(c.z) - 4, 10, 8);
      g.strokeRect(X(c.x) - 5, Y(c.z) - 4, 10, 8);
    }
    // 异兆
    for (const e of G.state.enc || []) {
      g.strokeStyle = '#b48cff';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(X(e.site.x), Y(e.site.z), 9, 0, TAU);
      g.stroke();
    }
    // 兴趣点
    const label = (x, y, s, col) => {
      g.font = 'bold 15px sans-serif';
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(0,0,0,0.9)';
      g.strokeText(s, x, y);
      g.fillStyle = col;
      g.fillText(s, x, y);
    };
    for (const p of op.poi) {
      if (p.kind === 'camp') {
        g.fillStyle = '#ff9a3c';
        g.beginPath();
        g.moveTo(X(p.x), Y(p.z) - 11);
        g.lineTo(X(p.x) + 10, Y(p.z) + 8);
        g.lineTo(X(p.x) - 10, Y(p.z) + 8);
        g.closePath();
        g.fill();
        label(X(p.x) + 12, Y(p.z) + 5, 'camp', '#ffb070');
      } else if (p.kind === 'waystone' || p.kind === 'checkpoint') {
        g.fillStyle = '#7fe6ff';
        g.beginPath();
        g.arc(X(p.x), Y(p.z), 7, 0, TAU);
        g.fill();
        label(X(p.x) + 10, Y(p.z) + 5, p.kind, '#9ff0ff');
      }
    }
    for (const m of op.minis || []) {
      const D = miniDef(m);
      g.strokeStyle = '#ff3a2a';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(X(m.x), Y(m.z), m.r * px, 0, TAU);
      g.stroke();
      g.fillStyle = '#2a1414';
      g.beginPath();
      g.moveTo(X(m.x), Y(m.z) - 9);
      g.lineTo(X(m.x) + 8, Y(m.z));
      g.lineTo(X(m.x), Y(m.z) + 9);
      g.lineTo(X(m.x) - 8, Y(m.z));
      g.closePath();
      g.fill();
      g.stroke();
      label(X(m.x) + 12, Y(m.z) + 5, 'mini ' + (D ? D.id : '?') + (m.side ? ' (side)' : ''), '#ff9a8a');
    }
    for (const q of op.landmarks) {
      g.fillStyle = LM_CSS[q.type];
      g.strokeStyle = '#000';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(X(q.x), Y(q.z) - 14);
      g.lineTo(X(q.x) + 8, Y(q.z) + 8);
      g.lineTo(X(q.x) - 8, Y(q.z) + 8);
      g.closePath();
      g.fill();
      g.stroke();
      label(X(q.x) + 11, Y(q.z) - 2, q.type + ' ' + q.h + 'm · ' + Math.round(Math.hypot(q.x - z.start.x, q.z - z.start.z)) + 'm', '#fff');
    }
    label(X(z.start.x) + 12, Y(z.start.z) + 5, 'START', '#cfe8ff');
    void 0;
    label(X(z.arena.x) + 18, Y(z.arena.z), 'BOSS', '#ff8a7a');
    // 比例尺 + 图例
    const ly = h - 50;
    g.fillStyle = '#fff';
    g.fillRect(pad, ly, 20 * px, 4);
    label(pad, ly - 6, '20 m', '#fff');
    const inf = W.openInfo();
    label(pad + 20 * px + 20, ly + 6, 'seed ' + z.seed + ' · area ' + inf.area + ' m² · route ' + inf.routeLen + ' m · packs ' + inf.packs + ' (elite ' + inf.elites + ') · chests ' + inf.chests + ' · dead ends ' + inf.deadEnds, '#fff');
    label(pad, ly + 34, 'gold = main route   blue / green dashed = alternative routes   white dotted = sightline start → landmark   red = pack, gold dot = elite pack, purple ring = encounter', '#ddd');
    return cv.toDataURL('image/png');
  };
  // 备选路线：主路线经过的格子边权 × 4 后再找最短路，重复 k 次（每次再罚上一条）
  function altRoutes(z, k) {
    const rooms = z.rooms, n = rooms.length, pen = new Float64Array(n).fill(1), out = [];
    const route0 = z.spec.open.route;
    for (const r of route0) if (rooms[r].kind === 'room') pen[r] = 4;
    for (let t = 0; t < k; t++) {
      const adj = rooms.map(() => []);
      for (const lk of z.links) {
        const A = rooms[lk.a].core, B = rooms[lk.b].core, d = lk.door;
        const w = Math.hypot(A.x - d.x, A.z - d.z) * pen[lk.a] + Math.hypot(B.x - d.x, B.z - d.z) * pen[lk.b];
        adj[lk.a].push([lk.b, w, lk]);
        adj[lk.b].push([lk.a, w, lk]);
      }
      const D = new Float64Array(n).fill(Infinity), P = new Int32Array(n).fill(-1), PL = new Array(n), done = new Uint8Array(n);
      D[0] = 0;
      for (;;) {
        let u = -1;
        for (let i = 0; i < n; i++) if (!done[i] && D[i] < Infinity && (u < 0 || D[i] < D[u])) u = i;
        if (u < 0) break;
        done[u] = 1;
        for (const [v, w, lk] of adj[u]) if (D[u] + w < D[v]) (D[v] = D[u] + w), (P[v] = u), (PL[v] = lk);
      }
      const A = z.arena.room;
      if (!(D[A] < Infinity)) break;
      const ids = [];
      for (let q = A; q >= 0; q = P[q]) ids.push(q);
      ids.reverse();
      const pts = [[z.start.x, z.start.z]];
      for (let i = 1; i < ids.length; i++) {
        const lk = PL[ids[i]];
        pts.push([lk.door.x, lk.door.z]);
        if (i < ids.length - 1) pts.push([rooms[ids[i]].core.x, rooms[ids[i]].core.z]);
        if (rooms[ids[i]].kind === 'room' || rooms[ids[i]].kind === 'side') pen[ids[i]] *= 3;
      }
      pts.push([z.arena.x, z.arena.z]);
      out.push(pts);
    }
    return out;
  }
  W.openAlt = (k) => (W.zone ? altRoutes(W.zone, k || 2) : null);

  // ?proto=1（像素 + 开放式地图的原型）：第 1 区固定种子 808（审过的那一张），其它区照常随机。平时（默认 / 设置里的开关）每次进区随机，和别的区一样。
  // 已经有人固定了种子（G.debug.zoneSeed / 测试）就不动它，建完区也不清掉别人固定的种子
  if (window.CA_LAB && window.CA_LAB.map && /[?&]proto=1\b/.test(location.search)) {
    const bz0 = W.buildZone;
    W.buildZone = function (def) {
      const mine = !!(def && def.id === 'ash') && W.pinnedZoneSeed() === null;
      if (mine) W.pinZoneSeed(808);
      try {
        return bz0.apply(this, arguments);
      } finally {
        if (mine) W.pinZoneSeed(null);
      }
    };
  }
})();
