// ui-px 图标里单独重画的那些：原图缩到 16–32 格以后认不出来（万矢像一只手、魂潮糊成一团），这里按像素画的尺度重新摆过：
// 件少、件粗、件和件之间留一格空。画笔和 js/icons.js 是同一套（P.solid / tube / line / glow / spark / gem），坐标也一样（中心原点，±30）。
// 只给生成器用（tools/ui-px/icons.mjs），游戏里「像素画面」关着时还是 js/icons.js 的原图。
// REDRAW[键] = (g, P, G) => 画；P = icon-src.mjs 的画笔，G = 游戏数据（颜色从技能 / 物品数据里读）
const TEAL = '#4fe3c8', ICE = '#7fd4ff', BONE = '#e4dcc4', INKY = '#2a2430';
export const REDRAW = {};
const on = (keys, fn) => { for (const k of [].concat(keys)) REDRAW[k] = fn; };
const sc = (G, id) => G.SKILLS[id].color;

// ---------- 共用的小件 ----------
// 一支箭：尖朝上，长 len，从 (0, len/2) 到 (0, -len/2)
function arrow(g, P, m, o) {
  const h = o.len / 2, w = o.head || 6.5;
  P.tube(g, (p) => p.M(0, h).L(0, -h + w), o.shaft || '#a07850', o.sw || 2.6, { m });
  if (o.fletch) P.solid(g, (p) => p.P([0, h - 9, -4.6, h - 4, -4.6, h + 1, 0, h - 3, 4.6, h + 1, 4.6, h - 4]), o.fletch, { m, lw: 0 });
  P.solid(g, (p) => p.P([0, -h - 1, w, -h + w * 1.5, 0, -h + w, -w, -h + w * 1.5]), o.col, { m, hi: 0.5, lo: 0.25 });
}
// 一把剑：尖朝上，刃宽 w
function sword(g, P, m, o) {
  const w = o.w / 2, t = o.len;
  P.tube(g, (p) => p.M(0, 2).L(0, 11), o.grip || '#7c5232', 3.4, { m });
  P.solid(g, (p) => p.P([0, -t, w, -t + w * 1.6, w, 0, -w, 0, -w, -t + w * 1.6]), o.col, { m, hi: 0.45, lo: 0.35 });
  if (!o.plain) P.tube(g, (p) => p.M(0, -t + 5).L(0, -2), P.dark(o.col, 0.3), 1, { m, ink: 'rgba(0,0,0,0)' });
  P.solid(g, (p) => p.R(-w - 4, -1.6, w * 2 + 8, 3.6, 0), o.guard || '#a0703e', { m, hi: 0.3 });
}
// 魂灵：圆头、尾巴收成一缕、两只深色的眼
function ghost(g, P, x, y, k, col, tail) {
  P.solid(g, (p) => p.M(x - 8 * k, y).C(x - 8 * k, y - 13 * k, x + 8 * k, y - 13 * k, x + 8 * k, y).L(x + (tail ? 5 : 8) * k, y + 9 * k).L(x + (tail ? -3 : 3) * k, y + (tail ? 17 : 6) * k).L(x - 2 * k, y + (tail ? 8 : 10) * k).L(x - 8 * k, y + 7 * k).Z(), col, { hi: 0.5, lo: 0.3 });
  for (const e of [-3.4, 3.4]) P.solid(g, (p) => p.E(x + e * k, y - 2 * k, 1.7 * k, 2.2 * k), '#14332e', { lw: 0, hi: 0, lo: 0 });
}
const crescent = (p, r, a0, a1, t) => { // 新月：外弧半径 r，中间厚 t，两头收尖
  const n = 22;
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; p[i ? 'L' : 'M'](Math.cos(a) * r, Math.sin(a) * r); }
  for (let i = n; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / n, q = r - t * Math.sin((Math.PI * i) / n); p.L(Math.cos(a) * q, Math.sin(a) * q); }
  return p.Z();
};

// ---------- 技能 ----------
// 霜环：八角的冰冠套成一圈，中间空着
on('sk-nova', (g, P) => {
  const star = (p, a, b) => { const q = []; for (let i = 0; i < 16; i++) { const r = i % 2 ? b : a, t = (i / 16) * P.TAU - P.TAU / 4; q.push(Math.cos(t) * r, Math.sin(t) * r); } return p.P(q); };
  P.solid(g, (p) => star(p, 30, 18), '#a4dcff', { hi: 0.55, lo: 0.45 });
  P.solid(g, (p) => p.E(0, 0, 12, 12), '#1c3a5c', { lw: 0, hi: 0, lo: 0 });
  P.spark(g, 0, 0, 7, '#c8ecff');
});
// 影步连斩：一把亮剑在前，两道影子剑错开跟在后面
on('sk-shadestep', (g, P) => {
  for (const [x, c] of [[17, '#2c3a6c'], [4, '#46609c']]) P.solid(g, (p) => p.P([0, -25, 4, -19, 4, 8, 8, 8, 8, 12, 2, 12, 2, 20, -2, 20, -2, 12, -8, 12, -8, 8, -4, 8, -4, -19]), c, { m: P.rot(-45, 1, x, -x * 0.7), hi: 0.15, lo: 0.2 });
  sword(g, P, P.rot(-45, 1, -5, 13), { len: 33, w: 8.6, col: '#d4deee', guard: '#8c94a8', grip: '#5e4a52' });
});
// 烬骸仆从：一颗骷髅，背后斜插一把骨刀
on('sk-thrall', (g, P) => {
  sword(g, P, P.rot(45, 1, 8, -10), { len: 22, w: 6.4, col: BONE, guard: '#8c7472' });
  P.solid(g, (p) => p.M(-19, -3).C(-19, -25, 15, -25, 15, -3).Q(15, 6, 9, 9).L(9, 20).L(-13, 20).L(-13, 9).Q(-19, 6, -19, -3).Z(), BONE, { hi: 0.4, lo: 0.3 });
  for (const x of [-10, 6]) { P.solid(g, (p) => p.E(x, -1, 5.2, 5.4), INKY, { lw: 0, hi: 0, lo: 0 }); P.glow(g, (p) => p.E(x, -1, 1.9), TEAL, { blur: 0, core: '#8af0d8' }); }
  P.solid(g, (p) => p.P([-2, 5, 1, 10, -5, 10]), INKY, { lw: 0, hi: 0, lo: 0 });
  P.line(g, (p) => p.M(-7, 14).L(-7, 20).M(-1.5, 14).L(-1.5, 20).M(4, 14).L(4, 20), '#4e4654', 2);
});
// 焚骨祭司：兜帽里一张骨脸，手边一支火把
on('sk-pyre', (g, P) => {
  P.solid(g, (p) => p.M(-24, 28).L(-21, -4).Q(-17, -24, -5, -28).Q(8, -24, 11, -4).L(14, 28).Z(), '#5c4658', { hi: 0.2, lo: 0.35 });
  P.solid(g, (p) => p.E(-5, -7, 11.5, 13), '#1c1722', { lw: 0, hi: 0, lo: 0 });
  P.solid(g, (p) => p.M(-14, -8).Q(-5, -22, 4, -8).L(3, -1).L(-1, 1).L(-1, 5).L(-9, 5).L(-9, 1).L(-13, -1).Z(), BONE, { lw: 0, hi: 0.3, lo: 0.25 });
  for (const x of [-9.6, -0.4]) P.solid(g, (p) => p.E(x, -7, 2.4), '#2a6a6c', { lw: 0, hi: 0, lo: 0 });
  P.line(g, (p) => p.M(-5, 10).L(-5, 28), '#2a1a14', 1.8);
  P.tube(g, (p) => p.M(22, 28).L(22, -6), '#7c5232', 3.4);
  P.glow(g, (p) => p.M(22, -29).Q(30, -17, 27, -10).Q(22, -5, 17, -10).Q(14, -17, 22, -29).Z(), '#e8702a', { blur: 8, core: '#ffb54a' });
  P.glow(g, (p) => p.E(22, -12, 2), '#ffd37a', { blur: 0, core: '#fff1c8' });
});
// 坠凌：三根冰锥往下砸，地上溅起碎冰
on('sk-icefall', (g, P) => {
  for (const [x, y, k] of [[-18, -13, 0.8], [17, -16, 0.72], [0, -3, 1.12]]) {
    P.line(g, (p) => p.M(x, y - 24 * k).L(x, y - 17 * k), '#6a94c4', 2.4);
    P.solid(g, (p) => p.P([x - 7 * k, y - 13 * k, x, y - 16 * k, x + 7 * k, y - 13 * k, x + 1, y + 18 * k, x - 1, y + 18 * k]), '#a4dcff', { hi: 0.55, lo: 0.4 });
  }
  P.tube(g, (p) => p.M(-24, 25).L(24, 25), '#3a5c8a', 3);
  for (const x of [-14, 13]) P.solid(g, (p) => p.P([x - 4, 23, x, 15, x + 4, 23]), '#c8ecff', { lw: 0 });
});
// 霜霰装填：一截枪膛，弩箭上结着三簇冰
on('sk-rime', (g, P) => {
  const m = P.rot(45);
  P.tube(g, (p) => p.M(0, 14).L(0, -18), '#a0703e', 3, { m });
  P.solid(g, (p) => p.P([0, -35, 6, -24, 0, -16, -6, -24]), '#c8ecff', { m, hi: 0.5, lo: 0.3 });
  for (const [x, y, a] of [[-7, -7, -55], [8, -2, 60]]) P.solid(g, (p) => p.P([0, -9, 3.6, 0, 0, 5, -3.6, 0]), ICE, { m: P.rot(45 + a, 1, (x - y) * 0.707, (x + y) * 0.707), hi: 0.5, lo: 0.2 });
  P.solid(g, (p) => p.R(-6.5, 8, 13, 20, 2), '#82797f', { m, hi: 0.3, lo: 0.4 });
  P.solid(g, (p) => p.R(-6.5, 24, 13, 5, 1), '#e8702a', { m, hi: 0.2, lo: 0.2 });
});
// 跳射：往后一跃的弧线，人在高处放箭
on('sk-leapshot', (g, P, G) => {
  const c = sc(G, 'leapshot');
  P.glow(g, (p) => p.M(4, -2).Q(-14, -12, -20, 14), '#4c8a5a', { stroke: 3, blur: 0, core: '#8fd07a' });
  P.solid(g, (p) => p.P([-28, 11, -12, 11, -20, 25]), '#8fd07a', { hi: 0.4, lo: 0.2 });
  P.line(g, (p) => p.M(1, -25).L(25, 1), '#cfc6bb', 1.8);
  P.tube(g, (p) => p.M(0, -27).C(22, -26, 27, -18, 27, 2), '#a0703e', 4.6);
  arrow(g, P, P.rot(135, 1, 14, -6), { len: 34, col: c, shaft: '#d4a07a', head: 5.6 });
});
// 索命印：一只睁着的眼，匕首从上面扎下来
on('sk-deathmark', (g, P) => {
  P.solid(g, (p) => p.M(-29, 9).Q(0, -19, 29, 9).Q(0, 37, -29, 9).Z(), '#6e7a24', { hi: 0.35, lo: 0.3 });
  P.solid(g, (p) => p.M(-21, 9).Q(0, -11, 21, 9).Q(0, 29, -21, 9).Z(), '#dce8b8', { lw: 0, hi: 0.2, lo: 0.2 });
  P.solid(g, (p) => p.E(0, 9, 8.6, 9.4), '#4c8a5a', { lw: 0, hi: 0.1, lo: 0.3 });
  P.solid(g, (p) => p.E(0, 9, 3.4, 5.4), '#0c1410', { lw: 0, hi: 0, lo: 0 });
  P.solid(g, (p) => p.P([-4.4, -19, 4.4, -19, 4.4, -2, 0, 6, -4.4, -2]), '#b8c0cc', { hi: 0.5, lo: 0.4 });
  P.solid(g, (p) => p.R(-9, -22, 18, 4.4, 0), '#b0c03e', { hi: 0.3 });
  P.tube(g, (p) => p.M(0, -24).L(0, -31), '#7c5232', 4);
});
// 秘弹连射：三颗秘弹拖着尾迹，一颗接一颗往右上飞
on('sk-arcvolley', (g, P) => {
  for (const [x, y, k] of [[-5, -15, 0.9], [2, 20, 0.9], [15, -6, 1.15]]) {
    P.glow(g, (p) => p.M(x - 20 * k, y + 13 * k).L(x - 4, y + 2.6), '#4a2a6c', { stroke: 3, blur: 0, core: '#7a4ab0' });
    P.glow(g, (p) => p.E(x, y, 5.4 * k), '#b08ae0', { blur: 7, core: '#eaf4ff' });
  }
});
// 影刺：一弯影月，匕首从里面刺出来
on('sk-shadowstab', (g, P) => {
  P.solid(g, (p) => crescent(p, 27, 1.0, 5.3, 12), '#5a4a94', { hi: 0.25, lo: 0.35 });
  sword(g, P, P.rot(45, 1, -1, 5), { len: 30, w: 8, col: '#d6dcf0', guard: '#6a94c4', grip: '#4a2a6c' });
});
// 瞬断：一刀横贯，中间那块东西错开成两半
on('sk-flashcut', (g, P) => {
  const m = P.rot(-38);
  P.solid(g, (p) => p.P([-15, -5, -9, -20, 11, -20, 17, -5]), '#8a94b4', { m, hi: 0.4, lo: 0.3 });
  P.solid(g, (p) => p.P([-9, 6, 23, 6, 17, 21, -3, 21]), '#5e6688', { m, hi: 0.3, lo: 0.35 });
  P.glow(g, (p) => p.M(-34, 2).Q(0, -3, 34, -1).Q(0, 5, -34, 2).Z(), '#6a94c4', { m, blur: 0, core: '#eaf4ff' });
  P.glow(g, (p) => p.M(-34, 1).L(34, 0), '#6a94c4', { m, blur: 0, stroke: 2.8, core: '#eaf4ff' });
});
// 魂潮：一面小幡，四缕魂火朝右边散开
on('sk-soultide', (g, P) => {
  P.tube(g, (p) => p.M(-23, 29).L(-23, -27), '#8c7472', 3.4);
  P.solid(g, (p) => p.P([-22, -25, -8, -25, -8, 0, -15, -5, -22, 0]), '#2a6a6c', { hi: 0.3, lo: 0.3 });
  for (const [x, y, qx, qy] of [[8, -22, -2, -14], [24, -8, 6, -8], [24, 11, 6, 3], [8, 24, -3, 12]]) {
    P.glow(g, (p) => p.M(-13, 2).Q(qx, qy, x, y), '#2a6a6c', { stroke: 2.6, blur: 0, core: '#58b0a8' });
    P.glow(g, (p) => p.E(x, y, 4.2), '#58b0a8', { blur: 7, core: '#eaf4ff' });
  }
});
// 乱射：转轮在中间，八道弹道朝四面甩出去
on('sk-wildfire', (g, P) => {
  P.emberFrame(g);
  for (let i = 0; i < 8; i++) { const m = P.rot(i * 45 + 22.5); P.glow(g, (p) => p.M(0, -14).L(0, -25), '#e8702a', { m, stroke: 2.6, blur: 0, core: i % 2 ? '#f6a443' : '#ffd37a' }); }
  P.solid(g, (p) => p.E(0, 0, 10), '#a39a98', { hi: 0.4, lo: 0.4 });
  for (let i = 0; i < 4; i++) P.solid(g, (p) => p.E(Math.cos(i * P.TAU / 4) * 4.9, Math.sin(i * P.TAU / 4) * 4.9, 1.8), '#2a1a14', { lw: 0, hi: 0, lo: 0 });
});
// 万矢：三支箭并排往右上飞，中间一支领头
on('sk-volley', (g, P) => {
  for (const [x, y, l] of [[-13, -9, 40], [9, 13, 40], [3, -3, 56]]) arrow(g, P, P.rot(45, 1, x, y), { len: l, col: '#b4e88a', shaft: '#d4a07a', fletch: '#4c8a5a', head: 6.6, sw: 2.6 });
});
// 一矢穿心：一支重箭斜穿过一颗心
on('sk-pierceheart', (g, P) => {
  arrow(g, P, P.rot(45, 1, 0, 0), { len: 74, col: '#f4ecd8', shaft: '#f6a443', fletch: '#cfc6bb', head: 8.6, sw: 3.6 });
  P.solid(g, (p) => p.M(0, 21).L(-19, 2).C(-25, -9, -10, -20, 0, -8).C(10, -20, 25, -9, 19, 2).Z(), '#b8283a', { hi: 0.35, lo: 0.4 });
  P.line(g, (p) => p.M(-9, 9).L(-3, 3).M(5, -5).L(12, -12), '#ffd37a', 3);
});
// 凛冬：霜框里三根冰柱拔地而起，上面飘着雪
on('sk-emberstorm', (g, P) => {
  P.emberFrame(g, P.FRAME_ICE);
  for (const [x, t, w] of [[-14, -2, 6], [14, -4, 6], [0, -20, 7.5]]) P.solid(g, (p) => p.P([x, t, x + w, t + 11, x + w, 25, x - w, 25, x - w, t + 11]), '#8ecbf4', { hi: 0.55, lo: 0.4 });
  for (const [x, y] of [[-15, -18], [15, -20]]) P.spark(g, x, y, 4, ICE);
});
// 千刃归烬：一团爆开的余烬，剑从中间穿过
on('sk-ashcuts', (g, P) => {
  P.emberFrame(g);
  P.solid(g, (p) => { const a = []; for (let i = 0; i < 20; i++) { const r = i % 2 ? 13 : 24, t = (i / 20) * P.TAU; a.push(Math.cos(t) * r, Math.sin(t) * r); } return p.P(a); }, '#c4441c', { lw: 0, hi: 0.1, lo: 0.2 });
  P.glow(g, (p) => p.E(0, 0, 10), '#e8702a', { blur: 0, core: '#f6a443' });
  sword(g, P, P.rot(45, 1, -8, 8), { len: 33, w: 8.6, col: '#f0e8dc', guard: '#4e4654', grip: '#2a1a14' });
});
// 万魂降临：一杆魂幡立在中间，两边各一只魂灵
on('sk-soulhost', (g, P) => {
  P.emberFrame(g);
  for (const s of [-1, 1]) ghost(g, P, s * 16, 8, 1.05, TEAL);
  P.tube(g, (p) => p.M(0, 25).L(0, -24), '#a0703e', 3.6);
  P.solid(g, (p) => p.P([-8, -23, 8, -23, 8, -3, 0, -8, -8, -3]), '#a82230', { hi: 0.3, lo: 0.3 });
  P.glow(g, (p) => p.E(0, -16, 2.2), '#f6a443', { blur: 0, core: '#ffd37a' });
});
// 灯海：六盏灯围着中间一团灯火
on('sk-lampsea', (g, P) => {
  P.emberFrame(g);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * P.TAU + P.TAU / 12, x = Math.cos(a) * 18.5, y = Math.sin(a) * 18.5;
    P.solid(g, (p) => p.R(x - 4.8, y - 6, 9.6, 12, 0), '#a0703e', { hi: 0.2, lo: 0.4 });
    P.glow(g, (p) => p.R(x - 1.7, y - 2.6, 3.4, 5.4, 0), '#f6a443', { blur: 0, core: '#ffd37a' });
  }
  P.glow(g, (p) => p.M(0, -9).Q(6, -1, 4, 4).Q(0, 8, -4, 4).Q(-6, -1, 0, -9).Z(), '#e8702a', { blur: 0, core: '#fff1c8' });
});

// ---------- 普攻 ----------
// 机炮：三管枪口喷着火，三发曳光弹并排飞出去
on('sk-basic_gatling', (g, P) => {
  const m = P.rot(45);
  for (const [x, y, l] of [[-9, -14, 12], [0, -17, 17], [9, -14, 12]]) { P.solid(g, (p) => p.P([x, y - l, x + 2.6, y - l + 6, x + 2.6, y, x - 2.6, y, x - 2.6, y - l + 6]), '#ffc84a', { m, hi: 0.6, lo: 0.25 }); }
  P.glow(g, (p) => p.P([0, -12, 4, -5, 12, -7, 8, 1, 12, 7, -12, 7, -8, 1, -12, -7, -4, -5]), '#e8702a', { m, blur: 0, core: '#ffd37a' });
  P.solid(g, (p) => p.R(-11, 6, 22, 9, 1), '#a39a98', { m, hi: 0.4, lo: 0.4 });
  P.line(g, (p) => p.M(-3.6, 6).L(-3.6, 15).M(3.6, 6).L(3.6, 15), '#3a3340', 2, m);
  P.solid(g, (p) => p.R(-8, 16, 16, 12, 1), '#655c69', { m, hi: 0.3, lo: 0.4 });
});
// 猎弓：一支箭拐着弯往右下追过去（右上角在技能栏里有「普攻」小签，箭头不放那边）
on('sk-basic_huntbow', (g, P) => {
  P.glow(g, (p) => p.M(-28, 4).Q(-24, -21, -7, -14), '#2a5a40', { stroke: 2.6, blur: 0, core: '#8fd07a' });
  P.glow(g, (p) => p.M(-28, 17).Q(-24, -5, -10, -3), '#2a5a40', { stroke: 2.2, blur: 0, core: '#8fd07a' });
  arrow(g, P, P.rot(128, 1, 8, 4), { len: 46, col: '#c4f0a8', shaft: '#a0703e', fletch: '#4c8a5a', head: 8.6, sw: 3 });
});
// 鹰眼：准星套住目标，箭正中当中
on('sk-basic_eagle', (g, P) => {
  P.tube(g, (p) => p.E(3, -3, 18), '#f6d878', 3.4);
  P.line(g, (p) => p.M(3, -30).L(3, -17).M(3, 11).L(3, 24).M(-24, -3).L(-11, -3).M(17, -3).L(30, -3), '#ffd37a', 3);
  arrow(g, P, P.rot(45, 1, -8, 8), { len: 42, col: '#f4ecd8', shaft: '#cfc6bb', fletch: '#a0703e', head: 7, sw: 3 });
});
// 符文弓：箭身后面拖着火、冰、雷三色尾迹
on('sk-basic_runebow', (g, P) => {
  const m = P.rot(45);
  [['#e8702a', -8], ['#6ab8f0', 0], ['#f4e060', 8]].forEach(([c, x]) => P.tube(g, (p) => p.M(x * 0.5, 4).L(x, 12).L(x, 31 - Math.abs(x) * 0.5), c, 4.4, { m }));
  arrow(g, P, P.rot(45, 1, 9, -9), { len: 38, col: '#d6c8ff', shaft: '#82797f', head: 9, sw: 3.4 });
});
// 冰弓（凛羽）：寒冰箭撞上去，冰晶往两边跳
on('sk-basic_emberbow', (g, P) => {
  arrow(g, P, P.rot(45, 1, -6, 6), { len: 48, col: '#eaf4ff', shaft: '#3a5c8a', fletch: ICE, head: 8, sw: 3.4 });
  for (const [x, y, k] of [[21, -2, 1], [2, -21, 1], [23, -23, 1.15]]) P.solid(g, (p) => p.P([x, y - 8 * k, x + 5 * k, y, x, y + 8 * k, x - 5 * k, y]), '#9ad8ff', { hi: 0.6, lo: 0.35 });
});
// 刃「挥斩」：一前一后两道新月斩痕
on('sk-basic_blade', (g, P) => {
  P.solid(g, (p) => crescent(p, 28, -2.35, 0.8, 13), '#e4dcc4', { m: P.rot(0, 1, -2, 2), hi: 0.6, lo: 0.3 });
  P.solid(g, (p) => crescent(p, 17, -2.2, 0.65, 7), '#a39a98', { m: P.rot(0, 1, -10, 10), hi: 0.2, lo: 0.3 });
  P.spark(g, 22, -22, 5, '#ffd37a');
});
// 魂幡「魂引」：一只魂灵扑向右上角的标记
on('sk-basic_banner', (g, P) => {
  P.solid(g, (p) => p.M(-15, -4).C(-15, -27, 17, -27, 17, -4).C(17, 10, 4, 12, -6, 14).Q(-18, 17, -27, 29).Q(-26, 10, -15, -4).Z(), TEAL, { hi: 0.5, lo: 0.35 });
  for (const x of [-5.5, 7]) P.solid(g, (p) => p.E(x, -6, 3, 4), '#14332e', { lw: 0, hi: 0, lo: 0 });
  P.solid(g, (p) => p.E(1, 3, 2, 2.4), '#14332e', { lw: 0, hi: 0, lo: 0 });
  P.line(g, (p) => p.M(16, -27).L(27, -27).L(27, -16).M(27, 8).L(27, 19).L(16, 19), '#ffd37a', 2.6);
});

// ---------- 物品 ----------
// 手套三档和三件手部渊契：四根手指之间各留一格
function glove(g, P, c, cuff, o = {}) {
  const fist = o.fist ? 8 : 0;
  P.solid(g, (p) => p.P([-16, 8, -16, -14 + fist, 12, -14 + fist, 12, 8]), P.dark(c, 0.62), { lw: 0, hi: 0, lo: 0 });
  [[-13, -18], [-4.6, -25], [3.8, -24], [12, -17]].forEach(([x, y]) => P.tube(g, (p) => p.M(x, 4).L(x, y + fist), c, 6.4, { ink: 'rgba(0,0,0,0)' }));
  P.tube(g, (p) => p.M(12, 10).Q(21, 6, 22, -5 + fist / 2), c, 6.6);
  P.solid(g, (p) => p.P([-16, 1, 15, 1, 13, 14, -13, 14]), c, { hi: 0.25, lo: 0.35, lw: 0 });
  P.solid(g, (p) => p.P([-15, 15, 14, 15, 18, 29, -19, 29]), cuff, { hi: 0.3, lo: 0.4 });
}
on('it-gloves-0-0', (g, P) => { glove(g, P, '#a8703c', '#c08a54'); P.line(g, (p) => p.M(-14, 22).L(14, 22), '#5c3a24', 2, null, [3, 3]); });
on('it-gloves-0-1', (g, P) => { glove(g, P, '#a8aeb8', '#8a909c'); for (const x of [-10, 0, 10]) P.solid(g, (p) => p.E(x, 22, 1.7), '#2a2430', { lw: 0, hi: 0, lo: 0 }); P.line(g, (p) => p.M(-14, -5).L(12, -5), '#4e4654', 2); });
on('it-gloves-0-2', (g, P) => { glove(g, P, '#6a6070', '#5a5060'); P.glow(g, (p) => p.M(-13, 7).L(12, 7), '#e8702a', { stroke: 3, blur: 0, core: '#f6a443' }); P.glow(g, (p) => p.M(-12, 21).L(0, 26).L(12, 20), '#e8702a', { stroke: 2.4, blur: 0, core: '#e8702a' }); });
on('it-rq-nuchao', (g, P) => { glove(g, P, '#7a8698', '#6a7484', { fist: 1 }); P.tube(g, (p) => p.M(-21, 12).Q(-12, -10, 4, -5).Q(12, 2, 4, 7).Q(-2, 8, -2, 3), '#a8d0f0', 4.4); for (const x of [-12, 0, 12]) P.solid(g, (p) => p.P([x, -29, x + 2.6, -22, x - 2.6, -22]), '#a8d0f0', { lw: 0 }); });
on('it-rq-rongzhang', (g, P) => { glove(g, P, '#7a7280', '#8a828c', { fist: 1 }); for (const x of [-13, -4.6, 3.8, 12]) P.glow(g, (p) => p.M(x, -14).L(x, -4), '#e8702a', { stroke: 3, blur: 0, core: '#f6a443' }); for (const x of [-9, 8]) P.glow(g, (p) => p.M(x, -30).L(x, -24), '#e8702a', { stroke: 2.4, blur: 0, core: '#ffd37a' }); for (const x of [-10, 0, 10]) P.solid(g, (p) => p.E(x, 22, 1.7), '#2a2430', { lw: 0, hi: 0, lo: 0 }); });
on('it-rq-yuanfu', (g, P) => { glove(g, P, '#6a6070', '#5a5060'); for (let i = 0; i < 6; i++) { const x = -25 + i * 10, y = 21 - i * 8; P[i % 2 ? 'solid' : 'tube'](g, (p) => p.E(x, y, i % 2 ? 2.4 : 4.6), i % 2 ? '#a8287c' : '#f25cc0', i % 2 ? { lw: 2, hi: 0.2, lo: 0.2 } : 2.8); } });
// 锁甲：甲片上一排排环扣
on('it-body-0-1', (g, P) => {
  P.solid(g, (p) => p.P([-27, -14, -12, -25, 12, -25, 27, -14, 21, -2, 16, -6, 16, 26, -16, 26, -16, -6, -21, -2]), '#a0a6b0', { hi: 0.35, lo: 0.4 });
  for (let j = 0; j < 7; j++) for (let i = 0; i < 6; i++) { const x = -13.5 + i * 5.8 + (j % 2) * 2.9, y = -14 + j * 5.8; if (x < 15) P.solid(g, (p) => p.E(x, y, 1.5), '#5e5a68', { lw: 0, hi: 0, lo: 0 }); }
  P.solid(g, (p) => p.P([-11, -26, 11, -26, 5, -17, -5, -17]), '#a0703e', { hi: 0.5, lo: 0.3 });
  P.solid(g, (p) => p.R(-16, 19, 32, 4.6, 0), '#5c3a24', { hi: 0.3, lo: 0.2, lw: 0 });
});
// 魂幡三档：一杆幡，幡面上一个记号
function banner(g, P, pole, cloth, mark) {
  P.tube(g, (p) => p.M(-17, 30).L(-17, -27), pole, 4);
  P.tube(g, (p) => p.M(-21, -22).L(20, -22), pole, 3.6);
  P.solid(g, (p) => p.P([-11, -20, 18, -20, 18, 20, 11, 13, 3.5, 21, -4, 13, -11, 20]), cloth, { hi: 0.25, lo: 0.35 });
  mark();
}
on('it-weapon-7-0', (g, P) => banner(g, P, '#8a5c3a', '#d8ccb0', () => { P.solid(g, (p) => p.E(3.5, -5, 8, 7.4), '#5c3a24', { lw: 0, hi: 0, lo: 0 }); P.solid(g, (p) => p.R(-1.5, 1, 10, 5.4, 0), '#5c3a24', { lw: 0, hi: 0, lo: 0 }); for (const x of [0, 7]) P.solid(g, (p) => p.E(x, -5, 2), BONE, { lw: 0, hi: 0, lo: 0 }); P.solid(g, (p) => p.E(22, -15, 3), BONE, {}); }));
on('it-weapon-7-1', (g, P) => banner(g, P, '#7c5232', '#8c2a16', () => P.glow(g, (p) => p.M(3.5, -15).Q(12, -3, 8.5, 4).Q(3.5, 9, -1.5, 4).Q(-5, -3, 3.5, -15).Z(), '#f6a443', { blur: 0, core: '#ffc860' })));
on('it-weapon-7-2', (g, P) => banner(g, P, '#82797f', '#1f4a4a', () => { ghost(g, P, 3.5, -2, 1, TEAL); P.glow(g, (p) => p.E(-17, -28, 3), TEAL, { blur: 0, core: '#8af0d8' }); }));
// 左轮三档：侧面的左轮，枪口朝右上
function revolver(g, P, barrel, body, grip, hot) {
  const m = P.rot(-38, 1, -2, 2);
  P.solid(g, (p) => p.P([-20, 2, -9, 4, -14, 26, -27, 24]), grip, { m, hi: 0.3, lo: 0.4 });
  P.tube(g, (p) => p.M(-8, 6).Q(-5, 14, 3, 11).L(5, 5), barrel, 2.6, { m });
  P.solid(g, (p) => p.R(2, -11, 30, 8.6, 1), barrel, { m, hi: 0.4, lo: 0.35 });
  P.solid(g, (p) => p.R(27, -15, 4, 5, 0), barrel, { m, lw: 0 });
  P.solid(g, (p) => p.P([-22, -11, 8, -11, 8, 5, -18, 5]), body, { m, hi: 0.3, lo: 0.4 });
  P.solid(g, (p) => p.P([-25, -18, -18, -14, -18, -8, -23, -8]), barrel, { m });
  P.solid(g, (p) => p.R(-12, -12, 15, 17, 2), P.lite(body, 0.2), { m, hi: 0.4, lo: 0.4 });
  P.line(g, (p) => p.M(-11, -6.5).L(2, -6.5).M(-11, -0.5).L(2, -0.5), hot || '#2a1a14', 2, m);
  if (hot) P.glow(g, (p) => p.M(5, -7).L(31, -7), hot, { m, stroke: 2.2, blur: 0, core: '#ffd37a' });
}
on('it-weapon-12-0', (g, P) => revolver(g, P, '#d8a44c', '#a0703e', '#5c3a24'));
on('it-weapon-12-1', (g, P) => revolver(g, P, '#b8bec8', '#82889a', '#7c4a2a'));
on('it-weapon-12-2', (g, P) => revolver(g, P, '#6e6474', '#544a5a', '#5a1a12', '#f6863a'));

// ---------- 第二遍：进游戏看了以后补的 ----------
// 飞刃：三片宽刃的回旋镖，绕着中间的轴
on('sk-blade', (g, P) => {
  for (let i = 0; i < 3; i++) P.solid(g, (p) => p.M(-3, 2).C(-9, -10, -5, -26, 14, -28).C(6, -20, 6, -12, 8, -3).Z(), '#cfd6e4', { m: P.rot(i * 120), hi: 0.55, lo: 0.45 });
  P.solid(g, (p) => p.E(0, 0, 5.6), '#4a5468', { hi: 0.3, lo: 0.3 });
});
// 翻滚：一道粗箭头翻过去，后面两道风
on('ui-roll', (g, P) => {
  P.tube(g, (p) => p.M(-17, 10).C(-15, -17, 13, -19, 17, 2), '#ffb54a', 6.4);
  P.solid(g, (p) => p.P([6, 1, 28, 1, 17, 17]), '#ffb54a', { hi: 0.4, lo: 0.3 });
  P.line(g, (p) => p.M(-28, 1).L(-21, 1).M(-29, 10).L(-22, 10).M(-27, 19).L(-9, 19), '#e8702a', 3);
});

// 换色（画好以后整色替换）：顶阶的符文弓和猎弓弓臂太暗，棕底的格子（#2a1a14）上只剩一根弦，弓臂提亮两档
export const LIFT = {
  'it-weapon-5-2': new Map([[0x4e4654, 0x82797f], [0x3a3340, 0x655c69]]),
  'it-weapon-10-2': new Map([[0x3a3340, 0x82797f]]),
};
