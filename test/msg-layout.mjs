// 提示信息不压别的 HUD（msg-layout，2026-11-29）。
// 用户报告：「背包满了」这类信息的 UI 跟其他 UI 重叠了。
// msgFill 在页面里跑（page.evaluate）：把各种短暂的提示同时摆到最坏的样子——拾取记录 4 行（含「背包满了」、长名字）、一条 toast、
// 提示卡（长句）、首领条、事件条、连击计数、主线完成、天赋点提醒、大字提示（升级 / 珍品）；arg 里每一项可以单独关掉。
// msgProbe 量画面坐标（旋转横屏用 G.rectToFrame）里的盒子，返回两两交叠：
//   - 提示（拾取记录每一行、toast、提示卡、大字提示和它下面的一串、旁白卡）和固定 HUD（区域名、顶栏、小地图、追踪条、首领条、事件条、
//     连击计数、技能栏 / 触屏按钮、F 键、生命 / 法力球、药瓶、经验条、天赋点提醒）的盒子交叠；
//   - 提示和提示之间交叠；
//   - 提示压到玩家角色（投影出来的脚到头顶，左右各放宽）；
//   - 触屏：每颗按钮中心 elementFromPoint 打到的是它自己（没被提示盖住）。
// 交叠面积 > 0.5 px² 才算（盒子刚好相切不算）。
export function msgFill(arg) {
  const o = Object.assign({ feed: 4, toast: true, coach: true, boss: true, enc: true, combo: true, quest: true, pill: true, big: false, narr: false, seal: true }, arg || {});
  const P = G.player;
  const out = {};
  // 量的时候不让提示在半路消失（toast 2.4 秒、拾取记录 2.2 秒）：亮的时间 × 20，msgClear 换回来
  if (G.ui.msgLife) G.ui.msgLife(o.life || 20);
  // 渊印：区域名下面多一排小签（轮回层级 3 里词缀最多的那一枚）。改了层级，HUD 下一帧重画区域名
  if (o.seal && !(G.state.run && G.state.run.seal && G.state.run.seal.__msg)) {
    const ss = G.rollSeals(0, 3, 0);
    const seal = ss.reduce((a, b) => (b.mods.length > a.mods.length ? b : a), ss[0]);
    if (seal) {
      seal.__msg = 1;
      seal.__tier0 = G.state.tier;
      seal.__run0 = G.state.run;
      G.state.run = Object.assign({}, G.state.run || {}, { seal });
      G.state.tier = G.state.tier === 3 ? 2 : 3;
      out.seal = seal.mods.length;
    }
  } else if (!o.seal) {
    // 换回 msgFill 之前的渊印和层级（区域名下一帧照原样重画）。page.evaluate 只带这一个函数，不能调模块里别的函数
    const sl = G.state.run && G.state.run.seal;
    if (sl && sl.__msg) {
      G.state.run = sl.__run0;
      G.state.tier = sl.__tier0;
    }
  }
  G.ui.feedClear();
  if (o.feed) {
    // 长名字：稀有以上的物品一行一件（不会并成「魔法物品 ×N」），名字换成长的
    const LONG = ['熔渊守誓者的灰烬长柄战锤', '烛影缠绕的远古余烬护手', '深渊回响·焚身者的誓约指环'];
    const n = Math.max(0, o.feed - 1);
    for (let i = 0; i < n; i++) {
      const it = G.rollItem(20, 2, ['weapon', 'gloves', 'ring'][i % 3], 0);
      it.name = LONG[i % LONG.length];
      G.ui.onPickup({ kind: 'item', data: it }, false);
    }
    G.ui.feedWarn('背包满了', 'bagfull');
  }
  if (o.toast) {
    G.ui.toastReset();
    G.ui.toast('等级提升：Lv 23（获得 2 点天赋点）', '#ffd75e', null, { key: 'msg-layout' });
  }
  const co = document.getElementById('coach');
  if (o.coach) {
    co.querySelector('.co-body').textContent = typeof o.coach === 'string' ? o.coach : '首领倒下后会留下一道传送门：按 F 打开地图，选下一个区域。地图上金色的角标是主线要去的地方，层级越高怪物越强、掉落越好。';
    co.dataset.hint = 'msgtest';
    co.className = 'on';
  } else if (co.dataset.hint === 'msgtest') co.className = '';
  if (o.boss && !(G.state.boss && !G.state.boss.dead)) out.boss = !!G.spawnBoss('golem', P.x + 10, P.z - 10, 1);
  if (G.state.boss && !G.state.boss.dead) G.state.boss.awake = !!o.boss; // 首领条只在首领醒着时出来
  // 状态栏摆到最满：3 个光环、8 个增益、2 个减益（测试用的状态，msgClear 收起）
  if (!window.__stFill) {
    window.__stFill = { n: 0 };
    const on = (i) => () => window.__stFill.n > i;
    for (let i = 0; i < 13; i++) {
      const kind = i < 3 ? 'aura' : i < 11 ? 'buff' : 'debuff';
      G.statusAdd({ id: 'test-' + i, kind, icon: 'sk-nova', color: '#86d8ff', name: '测试 ' + i, on: on(i), t: kind === 'buff' ? () => 20 + i : undefined, n: kind === 'buff' ? () => i : undefined, max: () => 12, desc: () => '测试' });
    }
  }
  window.__stFill.n = o.status === false ? 0 : 13;
  G.status.tick(performance.now(), true);
  if (o.enc) G.ui.encNote({ kind: 'trial', txt: '评级「上」：奖励多 2 件稀有物品', st: 'ok' }); // 结果句（不需要正在跑的异兆）
  if (o.combo) {
    P.chain.n = 137;
    P.chain.t = 99;
  } else P.chain.n = 0;
  if (o.quest) G.ui.questDone(3, null);
  if (o.pill && G.passivePoints().free < 2) G.save.level += 2 - G.passivePoints().free; // 桌面：「有 N 点天赋尚未分配」；触屏：天赋键上的小点
  // 大字提示：真的会出的里面字最多的（烬铸武器「三相之心 · 三相共鸣」），前一条（万魂旗）缩到下面那一串里
  if (o.big) {
    G.ui.bigToastReset();
    G.ui.bigToast('烬铸武器', '万魂旗', G.RARITY_COLOR[3], '魂火轮回');
    G.ui.bigToast('烬铸武器', '三相之心', G.RARITY_COLOR[3], '三相共鸣');
  }
  if (o.narr) {
    const n = document.getElementById('narr');
    const q = G.QUEST.find((x) => x.nar);
    n.children[0].textContent = q.nar[0];
    n.children[1].textContent = q.nar[1] || '';
    n.classList.toggle('show', true);
    n.classList.toggle('on', true);
    n.classList.toggle('l2', true);
  }
  return out;
}

// 等摆好：进场动画（有限次的）都走完，再等 msgLayout 补量的那一次（480 ms）。最多等 4 秒
export async function msgSettle() {
  const t0 = performance.now();
  const busy = () => document.getAnimations().filter((a) => a.playState === 'running' && isFinite(a.effect && a.effect.getTiming ? a.effect.getComputedTiming().endTime : 0)).length;
  while (busy() && performance.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 560));
  return { ms: Math.round(performance.now() - t0), busy: busy() };
}

// 收回 msgFill 摆出来的东西（首领留着由调用方处理）
export function msgClear(all) {
  if (all) {
    const sl = G.state.run && G.state.run.seal;
    if (sl && sl.__msg) {
      G.state.run = sl.__run0;
      G.state.tier = sl.__tier0;
    }
    if (G.state.boss && !G.state.boss.dead) G.state.boss.awake = false;
  }
  if (window.__stFill) window.__stFill.n = 0;
  G.status.tick(performance.now(), true);
  G.ui.feedClear();
  G.ui.toastReset();
  G.ui.bigToastReset();
  const co = document.getElementById('coach');
  if (co.dataset.hint === 'msgtest') co.className = '';
  const n = document.getElementById('narr');
  n.classList.remove('show', 'on', 'l2');
  G.player.chain.n = 0;
  if (G.ui.msgLife) G.ui.msgLife(1);
}

export function msgProbe(arg) {
  const o = Object.assign({ player: true }, arg || {});
  const F = (r) => (window.G && G.rectToFrame ? G.rectToFrame(r) : r);
  const vis = (e) => {
    if (!e) return false;
    for (let p = e; p && p.nodeType === 1; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return false;
    }
    const r = e.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const box = (e) => {
    const r = F(e.getBoundingClientRect());
    return { l: r.left, t: r.top, r: r.right, b: r.bottom };
  };
  const uni = (bs) => (bs.length ? { l: Math.min(...bs.map((k) => k.l)), t: Math.min(...bs.map((k) => k.t)), r: Math.max(...bs.map((k) => k.r)), b: Math.max(...bs.map((k) => k.b)) } : null);
  const R = (b) => [b.l, b.t, b.r, b.b].map(Math.round).join(',');
  const touch = document.documentElement.classList.contains('touch-ui');
  const vw = G.viewW ? G.viewW() : innerWidth, vh = G.viewH ? G.viewH() : innerHeight;
  // 提示
  const msg = [];
  document.querySelectorAll('#feed .fd').forEach((e, i) => {
    if (vis(e)) msg.push({ n: '拾取记录 ' + (i + 1) + (e.classList.contains('warn') ? '（' + e.textContent.trim() + '）' : ''), g: 'feed', e, b: box(e) });
  });
  document.querySelectorAll('#toasts .toast').forEach((e) => vis(e) && msg.push({ n: 'toast', g: 'toast', e, b: box(e) }));
  for (const [n, sel] of [['提示卡', '#coach.on'], ['大字提示', '#big-toast.on'], ['大字提示（下面一串）', '#big-toast-stack.on'], ['旁白卡', '#narr.show']]) {
    const e = document.querySelector(sel);
    if (vis(e)) msg.push({ n, g: n, e, b: box(e) });
  }
  // 固定 HUD
  const hud = [];
  const add = (n, e, b) => hud.push({ n, e, b: b || box(e) });
  const one = (n, sel) => {
    const e = document.querySelector(sel);
    if (vis(e)) add(n, e);
  };
  // 区域名只量字（区域名、副标题、印记），桌面上的按键提示单独算
  const zb = uni(['#zone-name', '#zone-sub', '#seal-chips'].map((s) => document.querySelector(s)).filter((e) => vis(e) && e.textContent.trim()).map(box));
  if (zb) add('区域名', document.getElementById('zone-box'), zb);
  one('按键提示', '#keyhints');
  one('顶栏', '#t-top');
  one('首领条', '#boss-box.on');
  one('事件条', '#enc-bar.on');
  // 状态栏（buff-bar）：增益、减益各量一块（中间空着的不算）
  for (const [n, sel] of [['状态栏', '#status-row.on .st-l'], ['状态栏（减益）', '#status-row.on .st-r']]) {
    const e = document.querySelector(sel);
    if (e && e.children.length && vis(e)) add(n, e, uni([...e.children].map(box)));
  }
  one('连击计数', '#combo.on');
  const qb = uni([...document.querySelectorAll('#quest.on .q-k, #quest.on .q-goal, #quest.on .q-how, #quest.on .q-alt')].filter(vis).map(box)); // 追踪条只量字（身后很淡的暗底不算）
  if (qb) add('追踪条', document.getElementById('quest'), qb);
  const mm = G.world.mmTouch;
  if (touch && mm) add('小地图', null, { l: mm.x, t: mm.y, r: mm.x + 172 * mm.k, b: mm.y + 172 * mm.k });
  else if (!touch) add('小地图', null, { l: vw - 172 - 14, t: 14, r: vw - 14, b: 186 });
  one('天赋点提醒', '#pp-remind.on');
  one('经验条', '#xp');
  if (touch) {
    for (const e of document.querySelectorAll('[data-tb], #t-f.on')) if (vis(e)) add('按钮 ' + (e.dataset.tb || e.id), e);
  } else {
    one('技能栏', '#bar');
    one('生命球', '.orb.life');
    one('法力球', '.orb.mana');
    one('生命药瓶', '#flask-life');
    one('法力药瓶', '#flask-mana');
  }
  // 玩家：身体（腰到肩，0.4–1.6 m）投影出来的框，左右各 2 m 高的 1/4，四周放宽 4 px——提示不能压（k: 'player'）；
  // 整个人（脚到 2 m，左右各 0.4 倍高，四周 8 px）只记下来（k: 'body'，不算不合格）
  let pl = null, body = null;
  if (o.player && G.world.project) {
    const Pp = G.player;
    const a = G.world.project(Pp.x, 0.4, Pp.z), b = G.world.project(Pp.x, 1.6, Pp.z);
    const hw = (Math.abs(a.y - b.y) / 1.2) * 0.5, cx = (a.x + b.x) / 2;
    pl = { l: cx - hw - 4, r: cx + hw + 4, t: Math.min(a.y, b.y) - 4, b: Math.max(a.y, b.y) + 4 };
    const f = G.world.project(Pp.x, 0, Pp.z), h = G.world.project(Pp.x, 2.0, Pp.z);
    const hh = Math.abs(f.y - h.y);
    body = { l: cx - hh * 0.4 - 8, r: cx + hh * 0.4 + 8, t: Math.min(f.y, h.y) - 8, b: Math.max(f.y, h.y) + 8 };
  }
  const area = (A, B) => Math.max(0, Math.min(A.r, B.r) - Math.max(A.l, B.l)) * Math.max(0, Math.min(A.b, B.b) - Math.max(A.t, B.t));
  const ov = (A, B) => [Math.round(Math.min(A.r, B.r) - Math.max(A.l, B.l)), Math.round(Math.min(A.b, B.b) - Math.max(A.t, B.t))].join('×');
  const hits = [];
  for (const m of msg) {
    for (const h of hud) if (area(m.b, h.b) > 0.5) hits.push({ k: 'hud', a: m.n, b: h.n, ov: ov(m.b, h.b), A: R(m.b), B: R(h.b) });
    if (pl && area(m.b, pl) > 0.5) hits.push({ k: 'player', a: m.n, b: '玩家身体', ov: ov(m.b, pl), A: R(m.b), B: R(pl) });
    else if (body && area(m.b, body) > 0.5) hits.push({ k: 'body', a: m.n, b: '玩家（头脚）', ov: ov(m.b, body), A: R(m.b), B: R(body) });
    if (m.b.l < -0.5 || m.b.t < -0.5 || m.b.r > vw + 0.5 || m.b.b > vh + 0.5) hits.push({ k: 'out', a: m.n, b: '画面边', ov: '', A: R(m.b), B: '0,0,' + Math.round(vw) + ',' + Math.round(vh) });
  }
  for (let i = 0; i < msg.length; i++)
    for (let j = i + 1; j < msg.length; j++) if (msg[i].g !== msg[j].g && area(msg[i].b, msg[j].b) > 0.5) hits.push({ k: 'msg', a: msg[i].n, b: msg[j].n, ov: ov(msg[i].b, msg[j].b), A: R(msg[i].b), B: R(msg[j].b) });
  // 固定 HUD 之间（按钮和按钮不算；提示以外的东西互相压着也记下来，便于排查）
  for (let i = 0; i < hud.length; i++)
    for (let j = i + 1; j < hud.length; j++) {
      if (hud[i].n.startsWith('按钮') && hud[j].n.startsWith('按钮')) continue;
      if (area(hud[i].b, hud[j].b) > 0.5) hits.push({ k: 'fixed', a: hud[i].n, b: hud[j].n, ov: ov(hud[i].b, hud[j].b), A: R(hud[i].b), B: R(hud[j].b) });
    }
  // 触屏：提示卡点得到（pointer-events: auto），还不能压摇杆区和整个按钮簇的外框（压上去会抢摇杆 / 按钮的点按）
  if (touch) {
    const st = document.getElementById('t-stick');
    const bs = hud.filter((h) => h.n.startsWith('按钮')).map((h) => h.b);
    const clu = bs.length ? uni(bs) : null;
    for (const m of msg) {
      if (!m.e || getComputedStyle(m.e).pointerEvents === 'none') continue;
      if (st && vis(st) && area(m.b, box(st)) > 0.5) hits.push({ k: 'hud', a: m.n, b: '摇杆区', ov: ov(m.b, box(st)), A: R(m.b), B: R(box(st)) });
      if (clu && area(m.b, clu) > 0.5) hits.push({ k: 'hud', a: m.n, b: '按钮簇外框', ov: ov(m.b, clu), A: R(m.b), B: R(clu) });
    }
  }
  // 触屏：按钮没被提示盖住
  if (touch)
    for (const h of hud) {
      if (!h.n.startsWith('按钮') || !h.e) continue;
      const cr = h.e.getBoundingClientRect();
      const t = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
      if (t && !h.e.contains(t)) {
        const m = msg.find((x) => x.e && x.e.contains(t));
        if (m) hits.push({ k: 'tap', a: m.n, b: h.n, ov: '中心被盖住', A: R(m.b), B: R(h.b) });
      }
    }
  return {
    vw: Math.round(vw),
    vh: Math.round(vh),
    msg: msg.map((m) => m.n + ' [' + R(m.b) + ']'),
    hud: hud.filter((h) => !h.n.startsWith('按钮')).map((h) => h.n + ' [' + R(h.b) + ']'),
    player: pl ? R(pl) : '',
    body: body ? R(body) : '',
    info: G.ui.msgLayoutInfo ? G.ui.msgLayoutInfo() : null,
    feedMax: G.ui.feedFit ? G.ui.feedFit() : 0,
    hits,
  };
}

// 判：提示压固定 HUD（hud）、压别的提示（msg）、压玩家身体（player）、出画面（out）、盖住按钮中心（tap）都不合格；
// fixed（固定 HUD 互相压）和 body（只压到头脚）只记下来；状态栏（buff-bar）压到别的固定 HUD 也不合格
// 例外：没在打的时候，提示卡 / 旁白卡哪儿都放不下（矮屏的长提示），照旧留在中间一格碰到玩家（msgLayout 记在 info.over 里，和原来一样几秒就收起）
export function msgJudge(r, where) {
  const over = ((r.info && r.info.over) || []).map((id) => (id === 'coach' ? '提示卡' : id === 'narr' ? '旁白卡' : id));
  return r.hits.filter((h) => (['hud', 'msg', 'player', 'out', 'tap'].includes(h.k) || (h.k === 'fixed' && (h.a + h.b).includes('状态栏'))) && !(h.k === 'player' && over.includes(h.a))).map((h) => where + '：' + h.a + ' [' + h.A + '] × ' + h.b + ' [' + h.B + '] ' + h.ov);
}
