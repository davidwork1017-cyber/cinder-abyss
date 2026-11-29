// 连段指示（技能格上的连段 / 储能小格）和连击计数不被触屏按钮盖住（combo-ui，2026-11-29）。
// 用户报告：旋转横屏的主屏幕 App 里，主攻键的连段小格在它上面那颗技能键底下，只露出两小截。
// comboPipProbe 在页面里跑（page.evaluate），量的是画面坐标（旋转横屏用 G.rectToFrame）：
//   - 每个显示着小格的触屏技能格（[data-tb^="s"]）：每个小格整个在自己按钮的圆里，和别的按钮（[data-tb]、出现着的 F 键）的盒子交叠面积 0，
//     elementFromPoint 打到小格中心，落在自己这颗按钮里（没被别的按钮盖住）；
//   - 连击计数（#combo.on）和每个按钮的盒子交叠面积 0。
// arg.all：把每个技能格都当成有连段（加 has-combo），arg.chg：再当成储能（加 chg）——最坏的情况，量完恢复原样
export function comboPipProbe(arg) {
  const o = arg || {};
  const F = (r) => (window.G && G.rectToFrame ? G.rectToFrame(r) : r);
  const vis = (e) => {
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
  const area = (A, B) => Math.max(0, Math.min(A.r, B.r) - Math.max(A.l, B.l)) * Math.max(0, Math.min(A.b, B.b) - Math.max(A.t, B.t));
  const R = (b) => [b.l, b.t, b.r, b.b].map(Math.round).join(',');
  const slots = Array.from(document.querySelectorAll('[data-tb^="s"]'));
  const added = [];
  if (o.all || o.chg)
    for (const s of slots)
      for (const c of [o.all || o.chg ? 'has-combo' : '', o.chg ? 'chg' : ''])
        if (c && !s.classList.contains(c)) {
          s.classList.add(c);
          added.push([s, c]);
        }
  const btns = Array.from(document.querySelectorAll('[data-tb], #t-f.on')).filter(vis).map((e) => ({ e, name: e.dataset.tb || e.id, b: box(e) }));
  const bad = [];
  const seen = [];
  for (const s of slots) {
    if (!vis(s)) continue;
    const pips = Array.from(s.querySelectorAll('.s-combo > i')).filter(vis);
    if (!pips.length) continue;
    const me = btns.find((x) => x.e === s);
    const c = { x: (me.b.l + me.b.r) / 2, y: (me.b.t + me.b.b) / 2 }, rad = (me.b.r - me.b.l) / 2;
    seen.push(s.dataset.tb + '×' + pips.length);
    pips.forEach((p, k) => {
      const pb = box(p);
      const where = s.dataset.tb + ' 第 ' + (k + 1) + ' 格 [' + R(pb) + ']';
      for (const x of btns) {
        if (x.e === s) continue;
        const a = area(pb, x.b);
        if (a > 0.5) bad.push(where + ' 压着按钮 ' + x.name + ' [' + R(x.b) + '] ' + Math.round(a) + ' px²');
      }
      // 整个在自己的圆里：小格四个角（按它自己的 transform 转过）离圆心都不超过半径。盒子中心就是转过的小格中心，角 = 中心 ± 矩阵 × 半宽 / 半高
      const t = getComputedStyle(p).transform;
      const m = t && t !== 'none' ? new DOMMatrix(t) : new DOMMatrix();
      const hw = p.offsetWidth / 2, hh = p.offsetHeight / 2, pc = { x: (pb.l + pb.r) / 2, y: (pb.t + pb.b) / 2 };
      const far = Math.max(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => Math.hypot(pc.x + m.a * sx * hw + m.c * sy * hh - c.x, pc.y + m.b * sx * hw + m.d * sy * hh - c.y)));
      if (far > rad + 0.5) bad.push(where + ' 伸出自己的按钮（离圆心 ' + far.toFixed(1) + ' > 半径 ' + rad.toFixed(1) + '）');
      // 没被盖住：小格中心那一点最上面的东西在自己这颗按钮里
      const cr = p.getBoundingClientRect();
      const hit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
      const owner = hit && hit.closest('[data-tb], #t-f');
      if (owner !== s) bad.push(where + ' 中心被盖住：' + (owner ? owner.dataset.tb || owner.id : hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') : '无'));
    });
  }
  const cb = document.getElementById('combo');
  let combo = null;
  if (cb && cb.classList.contains('on') && vis(cb)) {
    combo = box(cb);
    for (const x of btns) {
      const a = area(combo, x.b);
      if (a > 0.5) bad.push('连击计数 [' + R(combo) + '] 压着按钮 ' + x.name + ' ' + Math.round(a) + ' px²');
    }
  }
  for (const [s, c] of added) s.classList.remove(c);
  return { bad, seen, combo: combo ? R(combo) : '' };
}
