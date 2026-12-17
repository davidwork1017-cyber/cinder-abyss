'use strict';
// 图标：全部用 canvas 现画，缓存成 data URL，并按需注册成 CSS 类（.ico-<key>）。
// 画法统一：左上来光、深色描边、两段明暗 + 内侧倒角、发光件单独叠一层，
// 所以装备 / 通货 / 技能 / 辅助宝石放在一起是同一套东西。
(function () {
  const G = window.G;
  const PX = 128; // 画布边长；界面里按 20–64 CSS 像素显示，2 倍屏也不糊
  const U = PX / 64; // 逻辑坐标：以图标中心为原点，范围约 ±30
  const TAU = Math.PI * 2;
  const INK = '#150d09';

  // ---------- 颜色 ----------
  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(a, b, t) {
    const x = rgb(a), y = rgb(b);
    const f = (i) => Math.round(x[i] + (y[i] - x[i]) * t).toString(16).padStart(2, '0');
    return '#' + f(0) + f(1) + f(2);
  }
  const lite = (c, t) => mix(c, '#ffffff', t);
  const dark = (c, t) => mix(c, '#000000', t);
  function rgba(hex, a) {
    const c = rgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }

  // ---------- 画笔：带仿射变换与轻微手抖的路径 ----------
  // m = [a, b, c, d, e, f]：X = a·x + c·y + e，Y = b·x + d·y + f
  function rot(deg, s, tx, ty) {
    const r = (deg * Math.PI) / 180, k = s || 1;
    const c = Math.cos(r) * k, n = Math.sin(r) * k;
    return [c, n, -n, c, tx || 0, ty || 0];
  }
  const ID = [1, 0, 0, 1, 0, 0];
  const frac = (v) => v - Math.floor(v);
  function pen(g, m, amp, seed) {
    m = m || ID;
    const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5];
    const sc = Math.sqrt(Math.abs(a * d - b * c));
    const ang = Math.atan2(b, a);
    const jit = (x, y, k) => (amp ? (frac(Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719 + k * 4.13) * 43758.5453) - 0.5) * 2 * amp : 0);
    const X = (x, y) => a * x + c * y + e + jit(x, y, 0);
    const Y = (x, y) => b * x + d * y + f + jit(x, y, 1);
    const p = {
      M(x, y) { g.moveTo(X(x, y), Y(x, y)); return p; },
      L(x, y) { g.lineTo(X(x, y), Y(x, y)); return p; },
      Q(cx, cy, x, y) { g.quadraticCurveTo(X(cx, cy), Y(cx, cy), X(x, y), Y(x, y)); return p; },
      C(ax, ay, bx, by, x, y) { g.bezierCurveTo(X(ax, ay), Y(ax, ay), X(bx, by), Y(bx, by), X(x, y), Y(x, y)); return p; },
      Z() { g.closePath(); return p; },
      // 椭圆 / 圆（不抖，否则接不上头）
      E(x, y, rx, ry) {
        const cx = a * x + c * y + e, cy = b * x + d * y + f;
        g.moveTo(cx + Math.cos(ang) * rx * sc, cy + Math.sin(ang) * rx * sc);
        g.ellipse(cx, cy, rx * sc, (ry === undefined ? rx : ry) * sc, ang, 0, TAU);
        g.closePath();
        return p;
      },
      // 多边形：[x0, y0, x1, y1, ...]
      P(arr) {
        p.M(arr[0], arr[1]);
        for (let i = 2; i < arr.length; i += 2) p.L(arr[i], arr[i + 1]);
        return p.Z();
      },
      // 圆角矩形
      R(x, y, w, h, r) {
        r = Math.min(r || 0, w / 2, h / 2);
        return p.M(x + r, y).L(x + w - r, y).Q(x + w, y, x + w, y + r).L(x + w, y + h - r).Q(x + w, y + h, x + w - r, y + h)
          .L(x + r, y + h).Q(x, y + h, x, y + h - r).L(x, y + r).Q(x, y, x + r, y).Z();
      },
    };
    return p;
  }

  // 实心件：渐变底色 → 内侧倒角（左上亮、右下暗）→ 深色描边
  function solid(g, trace, col, o) {
    o = o || {};
    const m = o.m, rule = o.rule || 'nonzero';
    g.save();
    g.beginPath();
    trace(pen(g, m));
    const gr = g.createLinearGradient(-18, -22, 16, 24);
    gr.addColorStop(0, lite(col, o.hi === undefined ? 0.3 : o.hi));
    gr.addColorStop(0.5, col);
    gr.addColorStop(1, dark(col, o.lo === undefined ? 0.45 : o.lo));
    g.fillStyle = gr;
    g.fill(rule);
    if (o.bevel !== 0) {
      g.clip(rule);
      const w = o.bevel || 2;
      g.lineWidth = w;
      g.strokeStyle = 'rgba(0,0,0,0.34)';
      g.translate(-w * 0.62, -w * 0.62);
      g.beginPath();
      trace(pen(g, m));
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,' + (o.shine === undefined ? 0.4 : o.shine) + ')';
      g.translate(w * 1.24, w * 1.24);
      g.beginPath();
      trace(pen(g, m));
      g.stroke();
    }
    g.restore();
    if (o.lw !== 0) {
      g.beginPath();
      trace(pen(g, m, 0.28, 3));
      g.lineWidth = o.lw || 2.3;
      g.strokeStyle = o.ink || INK;
      g.stroke();
    }
  }

  // 管状件（杖身、绳、带子、环）：描边 → 本色 → 高光 / 暗部
  function tube(g, trace, col, w, o) {
    o = o || {};
    const m = o.m;
    const run = (lw, style, dx, amp) => {
      g.save();
      if (dx) g.translate(dx, dx);
      g.beginPath();
      trace(pen(g, m, amp || 0, 5));
      g.lineWidth = lw;
      g.strokeStyle = style;
      g.stroke();
      g.restore();
    };
    g.lineCap = o.cap || 'round';
    run(w + 2.6, o.ink || INK, 0, 0.2);
    run(w, col);
    run(w * 0.34, dark(col, 0.38), w * 0.26);
    run(w * 0.3, lite(col, 0.42), -w * 0.24);
    g.lineCap = 'round';
  }

  // 细线：刻痕、缝线、纹路
  function line(g, trace, col, w, m, dash) {
    g.save();
    g.beginPath();
    trace(pen(g, m, 0.15, 9));
    g.lineWidth = w || 1.2;
    g.strokeStyle = col;
    if (dash) g.setLineDash(dash);
    g.stroke();
    g.restore();
  }

  // 发光件：外发光 + 亮芯
  function glow(g, trace, col, o) {
    o = o || {};
    g.save();
    g.shadowColor = col;
    g.shadowBlur = (o.blur === undefined ? 7 : o.blur) * U;
    g.beginPath();
    trace(pen(g, o.m));
    if (o.stroke) {
      g.lineWidth = o.stroke;
      g.strokeStyle = o.core || lite(col, 0.55);
      g.stroke();
      g.stroke();
    } else {
      g.fillStyle = o.core || lite(col, 0.55);
      g.fill();
      g.fill();
    }
    g.restore();
  }

  // 四角星芒
  function spark(g, x, y, r, col) {
    const k = r * 0.2;
    glow(g, (p) => p.P([x, y - r, x + k, y - k, x + r, y, x + k, y + k, x, y + r, x - k, y + k, x - r, y, x - k, y - k]), col, { blur: 4, core: '#ffffff' });
  }

  // 刻面宝石：底色、亮面、暗面、高光点
  function gem(g, x, y, r, col, sides, m, o) {
    o = o || {};
    const n = sides || 6, a0 = o.a0 === undefined ? -Math.PI / 2 : o.a0, ky = o.ky || 1;
    const pt = (i, k) => [x + Math.cos(a0 + (i / n) * TAU) * r * k, y + Math.sin(a0 + (i / n) * TAU) * r * k * ky];
    const ring = (k) => { const a = []; for (let i = 0; i < n; i++) a.push.apply(a, pt(i, k)); return a; };
    if (o.glow !== 0) glow(g, (p) => p.P(ring(1)), col, { m, blur: o.glow || 5, core: col });
    solid(g, (p) => p.P(ring(1)), col, { m, hi: 0.5, lo: 0.5, bevel: 1.4, lw: o.lw || 1.9 });
    g.save();
    g.beginPath();
    pen(g, m).P(ring(0.52));
    g.fillStyle = rgba('#ffffff', 0.3);
    g.fill();
    g.restore();
    line(g, (p) => { for (let i = 0; i < n; i++) { const a = pt(i, 1), b = pt(i, 0.52); p.M(a[0], a[1]).L(b[0], b[1]); } }, rgba('#ffffff', 0.34), 0.8, m);
    g.save();
    g.beginPath();
    pen(g, m).E(x - r * 0.26, y - r * 0.3 * ky, r * 0.17);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fill();
    g.restore();
  }

  // 材质色
  const C = {
    leather: '#a2683c', leatherD: '#74482a', hide: '#c08a54', iron: '#a4adb7', ironD: '#737c88', steel: '#c3ccd6',
    dusk: '#5b5466', duskD: '#3d3846', ember: '#ff8a3c', wood: '#8f6038', woodD: '#69431f', bone: '#e4dac0', boneD: '#b7a885',
    gold: '#e9b949', copper: '#d07a44', silver: '#d2dbe5', stone: '#8f8c88', cloth: '#7d3b2c', cord: '#6a4a30',
    fire: '#ff7a2c', cold: '#86d8ff', light: '#ffe45e', mana: '#6f9dff', blood: '#e2362e', abyss: '#c05cff', leaf: '#7ed67a',
  };
  const ALLY = '#4fe3c8'; // 友方仆从的魂火青色：世界里的血条、地面圈、界面上的仆从条都用这一种
  // 混沌：近黑的核 / 品红的边 / 亮芯（和 world.js 混沌特效一节的 CH_* 同色）
  const CH = { core: '#12061a', rim: '#f03cb4', hi: '#ffd2f2' };

  // =====================================================================
  // 装备
  // =====================================================================
  // 武器 0：刃（铁刃 / 战刃 / 烬钢刃）
  function drawBlade(g, t) {
    const m = rot(45, 1.1, -1.5, 1.5);
    const steel = t === 2 ? '#4b4655' : t === 1 ? C.steel : C.iron;
    const hw = t === 1 ? 4.8 : 3.7;
    if (t === 2) {
      // 波刃
      solid(g, (p) => p.M(-hw, 7).L(-hw - 1.6, 1).L(-hw + 0.6, -5).L(-hw - 1.4, -11).L(-hw + 0.4, -17).L(0, -27).L(hw - 0.4, -17).L(hw + 1.4, -11).L(hw - 0.6, -5).L(hw + 1.6, 1).L(hw, 7).Z(), steel, { m });
      glow(g, (p) => p.M(0, 5).L(0, -20), C.ember, { m, stroke: 1.2, blur: 2.2 });
    } else {
      solid(g, (p) => p.M(-hw, 7).L(-hw, -17).L(0, -27).L(hw, -17).L(hw, 7).Z(), steel, { m });
      line(g, (p) => p.M(0, 5).L(0, -18), dark(steel, 0.42), 1.3, m);
      if (t === 1) line(g, (p) => p.M(-1.7, 4).L(-1.7, -15), rgba('#ffffff', 0.5), 0.8, m);
    }
    // 护手
    const gc = t === 2 ? C.duskD : t === 1 ? C.gold : C.ironD;
    if (t === 0) solid(g, (p) => p.R(-8.5, 7, 17, 3.8, 1.4), gc, { m });
    else if (t === 1) solid(g, (p) => p.M(-11, 6).Q(-9, 9.5, -4, 7.2).L(4, 7.2).Q(9, 9.5, 11, 6).L(11.5, 10).Q(6, 12.5, 4, 11.2).L(-4, 11.2).Q(-6, 12.5, -11.5, 10).Z(), gc, { m });
    else solid(g, (p) => p.P([-12, 5, -5, 7.4, 0, 6, 5, 7.4, 12, 5, 9, 11.5, 0, 12.6, -9, 11.5]), gc, { m });
    // 握柄与配重
    solid(g, (p) => p.R(-2.1, 11, 4.2, 9.5, 1), t === 2 ? '#2e2630' : C.leatherD, { m, bevel: 1.2 });
    line(g, (p) => p.M(-2, 13.5).L(2, 14.6).M(-2, 16.2).L(2, 17.3), rgba('#000000', 0.5), 0.9, m);
    if (t === 2) gem(g, 0, 23, 3.1, C.ember, 4, m);
    else solid(g, (p) => p.E(0, 22.8, t === 1 ? 3.1 : 2.6), gc, { m, bevel: 1.2 });
  }

  // 武器 1：长杖（木杖 / 符文杖 / 渊晶杖）
  function drawStaff(g, t) {
    const m = rot(32, 1, 3, 2);
    const wood = t === 2 ? '#4a3f52' : C.wood;
    tube(g, (p) => p.M(0, 27).Q(t === 0 ? -1.6 : 0, 8, 0, -11), wood, 3.4, { m });
    if (t === 0) {
      // 盘曲的杖头
      tube(g, (p) => p.M(0, -10).C(-1, -22, 10, -25, 11, -17).C(11.5, -11, 4, -10.5, 4.5, -15.5), wood, 3.4, { m });
      solid(g, (p) => p.R(-2.6, 9, 5.2, 5, 1), C.leatherD, { m, bevel: 1 });
      line(g, (p) => p.M(-2.4, 11).L(2.4, 12), rgba('#000000', 0.5), 0.9, m);
    } else if (t === 1) {
      solid(g, (p) => p.R(-2.8, -13, 5.6, 3.6, 1), C.gold, { m, bevel: 1 });
      solid(g, (p) => p.R(-2.6, 8, 5.2, 3.2, 1), C.gold, { m, bevel: 1 });
      tube(g, (p) => p.E(0, -20.5, 7.2), C.gold, 2.6, { m });
      glow(g, (p) => p.P([0, -25.2, 3.2, -20.5, 0, -15.8, -3.2, -20.5]), C.mana, { m, blur: 6, core: lite(C.mana, 0.6) });
      line(g, (p) => p.M(-0.2, 1).L(1.2, -1.2).L(-1, -3).L(0.4, -5.4), lite(C.mana, 0.4), 1, m);
    } else {
      // 三爪托着一块渊晶
      solid(g, (p) => p.M(-2.4, -9).Q(-9, -13, -7.4, -23).L(-4.6, -20).Q(-5, -14, -1, -12.4).L(1, -12.4).Q(5, -14, 4.6, -20).L(7.4, -23).Q(9, -13, 2.4, -9).Z(), C.duskD, { m });
      gem(g, 0, -21, 6, C.abyss, 4, m, { ky: 1.35, glow: 8 });
      solid(g, (p) => p.R(-2.7, 6, 5.4, 3, 1), C.ironD, { m, bevel: 1 });
      glow(g, (p) => p.M(0, 2).L(0, -5), C.abyss, { m, stroke: 1, blur: 3 });
    }
  }

  // 武器 2：短杖（骨杖 / 灵枝 / 雷纹短杖）
  function drawWand(g, t) {
    const m = rot(45, 1.12, -2, 2);
    if (t === 0) {
      tube(g, (p) => p.M(0, 20).L(0, -16), C.bone, 3.6, { m });
      solid(g, (p) => p.E(-2.3, -19, 3.1).E(2.3, -19, 3.1), C.bone, { m, bevel: 1.2 });
      solid(g, (p) => p.E(-2.1, 22, 2.7).E(2.1, 22, 2.7), C.bone, { m, bevel: 1.2 });
      line(g, (p) => p.M(-1.8, 6).L(1.8, 6.8).M(-1.8, 9.4).L(1.8, 10.2).M(-1.8, 12.8).L(1.8, 13.6), dark(C.bone, 0.5), 1, m);
    } else if (t === 1) {
      tube(g, (p) => p.M(0, 22).C(-3, 12, 3, 4, 0, -6).C(-2, -12, 1, -16, 0, -20), C.wood, 3.2, { m });
      tube(g, (p) => p.M(0, 2).Q(4, -1, 7.5, -3.5), C.wood, 1.8, { m });
      solid(g, (p) => p.M(7, -3.5).Q(13.5, -9.5, 15.5, -3).Q(11, 0.5, 7, -3.5).Z(), C.leaf, { m, bevel: 1.1, lw: 1.8 });
      solid(g, (p) => p.M(-1, -9).Q(-9, -11, -9.5, -17.5).Q(-3, -17, -1, -9).Z(), C.leaf, { m, bevel: 1.1, lw: 1.8 });
      glow(g, (p) => p.E(0, -22, 3), C.leaf, { m, blur: 7, core: lite(C.leaf, 0.7) });
    } else {
      tube(g, (p) => p.M(0, 22).L(0, -12), C.ironD, 3.8, { m });
      solid(g, (p) => p.R(-3, 15, 6, 3, 1), C.gold, { m, bevel: 1 });
      solid(g, (p) => p.R(-3, -13, 6, 3, 1), C.gold, { m, bevel: 1 });
      // 叉形杖头夹着电火花
      solid(g, (p) => p.P([-3, -12, -6.5, -22, -4, -22.5, -1.4, -15, 1.4, -15, 4, -22.5, 6.5, -22, 3, -12]), C.ironD, { m, bevel: 1.2 });
      glow(g, (p) => p.M(0, 12).L(1.6, 7).L(-1.4, 3.4).L(1.4, -1).L(-1, -5).L(0.6, -9), C.light, { m, stroke: 1.3, blur: 4 });
      spark(g, 12.2, -17.4, 5.2, C.light);
    }
  }

  // 武器 3：双匕（两柄交叉的短刃；t0 骨匕、t1 鸦喙般的乌钢弯刃配金护手、t2 暗刃烬火刃口）
  function drawDaggers(g, t) {
    const steel = t === 2 ? '#4b4655' : t === 1 ? '#7d8796' : C.bone;
    const one = (m, back) => {
      g.save();
      if (back) g.globalAlpha = 0.92;
      // 刃：t1 / t2 微弯，t2 带一道回钩
      if (t === 0) solid(g, (p) => p.M(-3.2, 5).L(-3.6, -6).Q(-3.4, -15, 0, -22).Q(2.2, -15, 3.6, -6).L(3.2, 5).Z(), steel, { m, hi: 0.4 });
      else if (t === 1) solid(g, (p) => p.M(-3, 5).L(-4.6, -6).Q(-4.4, -17, 2.6, -24).Q(1.6, -21, 2.2, -18).Q(5, -12, 4.4, -5).L(3.2, 5).Z(), steel, { m });
      else solid(g, (p) => p.M(-3, 5).L(-3.4, -6).L(-5.4, -10).L(-3, -12).Q(-1.4, -19, 2.6, -24).Q(4, -14, 3.4, -4).L(3.2, 5).Z(), steel, { m });
      if (t === 2) glow(g, (p) => p.M(3.1, 3).Q(3.6, -12, 2.4, -21), C.ember, { m, stroke: 1.1, blur: 2.4 });
      else if (t === 0) line(g, (p) => p.M(-1, 1).L(1, -3).M(0.6, -6).L(-0.8, -10).M(-1.4, 3.4).L(-0.2, 1.6), dark(steel, 0.45), 1, m);
      else line(g, (p) => p.M(0, 3).L(0, -14), dark(steel, 0.42), 1.1, m);
      if (t === 1) line(g, (p) => p.M(-1.8, 2.5).L(-2.4, -12), rgba('#ffffff', 0.55), 0.8, m);
      // 护手、握柄、柄头
      const gc = t === 2 ? C.duskD : t === 1 ? C.gold : C.ironD;
      if (t === 1) solid(g, (p) => p.M(-8, 4).Q(-6.4, 7.4, -3, 5.8).L(3, 5.8).Q(6.4, 7.4, 8, 4).L(8.2, 7.6).Q(4, 9.6, 2.6, 8.8).L(-2.6, 8.8).Q(-4, 9.6, -8.2, 7.6).Z(), gc, { m, bevel: 1.2 });
      else solid(g, (p) => p.R(-6.6, 5, 13.2, 3.4, 1.2), gc, { m, bevel: 1.2 });
      solid(g, (p) => p.R(-1.9, 8.4, 3.8, 7.6, 1), t === 2 ? '#2e2630' : C.leatherD, { m, bevel: 1 });
      line(g, (p) => p.M(-1.8, 10.6).L(1.8, 11.5).M(-1.8, 13).L(1.8, 13.9), rgba('#000000', 0.5), 0.8, m);
      if (t === 2) gem(g, 0, 18, 2.4, C.ember, 4, m, { glow: 4, lw: 1.5 });
      else solid(g, (p) => p.E(0, 17.6, 2.3), gc, { m, bevel: 1 });
      g.restore();
    };
    one(rot(-38, 1.16, -1.8, 2), true);
    one(rot(38, 1.16, 1.8, 2), false);
  }

  // 武器 4：战锤（双手长柄 + 大锤头；t0 皮绳捆着的石锤头、t1 钢锤金箍带尖喙、t2 暗石锤头透出熔火裂纹）
  function drawHammer(g, t) {
    const m = rot(40, 1.05, -1, 2);
    const haft = t === 2 ? C.ironD : C.wood;
    tube(g, (p) => p.M(0, 27).L(0, -13), haft, 3.2, { m });
    // 握把缠绳 + 柄尾
    solid(g, (p) => p.R(-2.5, 14, 5, 9, 1), t === 2 ? '#2e2630' : C.leatherD, { m, bevel: 1 });
    line(g, (p) => p.M(-2.3, 16).L(2.3, 17.2).M(-2.3, 18.6).L(2.3, 19.8).M(-2.3, 21.2).L(2.3, 22.4), rgba('#000000', 0.5), 0.9, m);
    solid(g, (p) => p.R(-2.8, 24, 5.6, 3.6, 1.2), t === 1 ? C.gold : C.ironD, { m, bevel: 1 });
    if (t === 0) {
      // 一块打磨过的石头，用皮绳捆在木柄上
      solid(g, (p) => p.P([-13, -21, -10.6, -25, -2, -26, 9, -25.4, 13.4, -22, 13, -13.6, 9.6, -10.6, -3, -10, -10.4, -10.8, -13.6, -14]), C.stone, { m, hi: 0.32, lo: 0.5 });
      line(g, (p) => p.M(-9, -22).L(-6, -19.6).M(7, -14).L(10, -16.4), rgba('#34302c', 0.8), 1.1, m);
      tube(g, (p) => p.M(-3.4, -26.4).L(3.4, -9.6).M(3.4, -26.4).L(-3.4, -9.6), C.cord, 1.6, { m });
    } else if (t === 1) {
      // 一面平锤、一面尖喙
      solid(g, (p) => p.M(-4, -25).L(-14, -25.6).L(-15.4, -24).L(-15.4, -12).L(-14, -10.4).L(-4, -11).Z(), C.steel, { m });
      solid(g, (p) => p.M(4, -23.4).L(19, -18.4).L(4, -12.6).Z(), C.steel, { m });
      solid(g, (p) => p.R(-4.4, -26.6, 8.8, 17.2, 1.4), C.gold, { m, bevel: 1.2 });
      solid(g, (p) => p.P([0, -33, 2.4, -26.6, -2.4, -26.6]), C.steel, { m, bevel: 0.9, lw: 1.6 });
      line(g, (p) => p.M(-13.6, -22.6).L(-13.6, -13), rgba('#ffffff', 0.55), 0.9, m);
      solid(g, (p) => p.R(-2.7, -2, 5.4, 3, 1), C.gold, { m, bevel: 1 });
    } else {
      // 暗石锤头：裂纹里透出烬火
      solid(g, (p) => p.P([-15, -23, -11, -27, 11, -27, 15, -23, 15.6, -13, 11, -9, -11, -9, -15.6, -13]), '#4a4450', { m, hi: 0.3, lo: 0.5 });
      glow(g, (p) => p.M(-11, -24).L(-7, -19).L(-9.4, -14.6).L(-5, -11.4).M(9, -25).L(6, -20).L(10, -16).L(7.4, -11), C.ember, { m, stroke: 1.2, blur: 3 });
      solid(g, (p) => p.R(-3.6, -28.4, 7.2, 21, 1), C.duskD, { m, bevel: 1.1 });
      gem(g, 0, -18, 2.8, C.ember, 4, m, { glow: 5, lw: 1.5 });
    }
  }

  // 武器 5：长弓（弓身 + 弦 + 搭着的一支箭；t0 木弓、t1 反曲弓金弓梢、t2 暗弓发光弦）
  function drawBow(g, t) {
    const m = rot(40, 1.04, 2, 0);
    const wood = t === 2 ? '#4a3f52' : t === 1 ? '#a86a3a' : C.wood;
    const strCol = t === 2 ? C.abyss : '#e8dcc0';
    // 弦（先画，压在弓身底下）
    if (t === 2) glow(g, (p) => p.M(5, -25).L(5, 25), C.abyss, { m, stroke: 1, blur: 4, core: lite(C.abyss, 0.6) });
    else line(g, (p) => p.M(5, -25).L(5, 25), strCol, 1.1, m);
    // 箭：从弦伸出弓外
    tube(g, (p) => p.M(5, 0).L(-19, 0), t === 2 ? C.duskD : C.woodD, 1.4, { m });
    solid(g, (p) => p.M(5.6, 0).L(9.4, -3).L(11, -3).L(8, 0).L(11, 3).L(9.4, 3).Z(), t === 1 ? C.cloth : t === 2 ? C.abyss : C.bone, { m, bevel: 0, lw: 1.2 });
    if (t === 2) glow(g, (p) => p.P([-27, 0, -19, -3.4, -20.4, 0, -19, 3.4]), C.abyss, { m, blur: 5, core: lite(C.abyss, 0.5) });
    solid(g, (p) => p.P([-27, 0, -19, -3.4, -20.4, 0, -19, 3.4]), t === 2 ? lite(C.abyss, 0.3) : C.steel, { m, bevel: 0.8, lw: 1.4 });
    // 弓身：t1 两梢外翻
    const limb = t === 1
      ? (p) => p.M(9, -27).Q(4, -27, 3.8, -24).C(-6, -20, -9.6, -10, -9, 0).C(-9.6, 10, -6, 20, 3.8, 24).Q(4, 27, 9, 27)
      : (p) => p.M(5, -25).C(-5, -21, -9.4, -10, -9, 0).C(-9.4, 10, -5, 21, 5, 25);
    tube(g, limb, wood, 3, { m });
    // 握把
    solid(g, (p) => p.R(-11.4, -4.4, 4.8, 8.8, 1.4), t === 2 ? '#2e2630' : C.leatherD, { m, bevel: 1 });
    line(g, (p) => p.M(-11, -2).L(-7, -1).M(-11, 1).L(-7, 2), rgba('#000000', 0.5), 0.8, m);
    if (t === 1) {
      solid(g, (p) => p.E(8.6, -26.6, 1.9).E(8.6, 26.6, 1.9), C.gold, { m, bevel: 0.8, lw: 1.4 });
      solid(g, (p) => p.R(-10.6, -7, 3.4, 2, 0.6).R(-10.6, 5, 3.4, 2, 0.6), C.gold, { m, bevel: 0, lw: 1.1 });
    }
    if (t === 2) gem(g, -9, 0, 2.3, C.abyss, 4, m, { glow: 5, lw: 1.4 });
  }

  // 武器 6：太刀（修长微弯的单刃 + 扁圆镡 + 长柄缠绳；t0 直刃铁刀、t1 钢刃带霜色刃纹配金镡、t2 暗刃烬火刃口）
  function drawKatana(g, t) {
    const m = rot(45, 1.17, 0, 0.5);
    const steel = t === 2 ? '#4b4655' : t === 1 ? C.steel : C.iron;
    // 刃：刃背（左）与刃口（右）都沿同一条弧线弯，尖头斜切
    const N = 10, L = 32, y0 = 6;
    const cx = (f) => (t === 0 ? 1.2 : 3.2) * f * f; // 越往刃尖越往右弯（直刃太刀几乎不弯）
    const edge = (p) => {
      p.M(-1.8 + cx(0), y0);
      for (let i = 1; i <= N; i++) { const f = i / N; p.L(-2.1 + cx(f) - 0.2 * f, y0 - L * f); }
      p.L(1.8 + cx(1), y0 - L - 2.6); // 切先
      for (let i = N; i >= 0; i--) { const f = i / N; p.L(2.2 + cx(f) - (f > 0.9 ? (f - 0.9) * 7 : 0), y0 - L * f + (f > 0.9 ? 1.4 : 0)); }
      return p.Z();
    };
    solid(g, edge, steel, { m, bevel: 1.1 });
    if (t === 1) glow(g, (p) => { for (let i = 0; i <= 20; i++) { const f = i / 20; p[i ? 'L' : 'M'](0.6 + cx(f * 0.9) + Math.sin(f * 30) * 0.5, y0 - 2 - L * 0.9 * f); } }, C.cold, { m, stroke: 0.9, blur: 2.4, core: '#eefaff' });
    else if (t === 2) glow(g, (p) => { for (let i = 0; i <= 10; i++) { const f = i / 10; p[i ? 'L' : 'M'](1.6 + cx(f * 0.9), y0 - 2 - L * 0.9 * f); } }, C.ember, { m, stroke: 1.1, blur: 2.6 });
    else line(g, (p) => { for (let i = 0; i <= 10; i++) { const f = i / 10; p[i ? 'L' : 'M'](-0.4 + cx(f * 0.85), y0 - 2 - L * 0.85 * f); } }, dark(steel, 0.42), 1, m);
    // 镡：扁圆
    const gc = t === 2 ? C.duskD : t === 1 ? C.gold : C.ironD;
    solid(g, (p) => p.E(0, 7.6, 6.4, 2.6), gc, { m, bevel: 1.1 });
    // 柄：缠绳的菱形花纹
    const wrap = t === 2 ? '#7a1f1c' : t === 1 ? C.cloth : '#2e2630';
    solid(g, (p) => p.R(-2.2, 9.6, 4.4, 15, 1.2), wrap, { m, bevel: 1, hi: 0.35 });
    line(g, (p) => { for (let y = 10.6; y < 23.5; y += 3.2) p.M(-2, y).L(2, y + 1.6).M(2, y).L(-2, y + 1.6); }, t === 0 ? rgba(C.hide, 0.8) : rgba('#f3e2c0', 0.7), 0.9, m);
    solid(g, (p) => p.R(-2.5, 24.2, 5, 2.8, 1), gc, { m, bevel: 0.8, lw: 1.6 });
    if (t === 2) gem(g, 0, 7.6, 1.9, C.ember, 4, m, { glow: 4, lw: 1.2 });
  }

  // 武器 7：魂幡（一根高杆 + 横担上垂下的残破幡布 + 几串小骨符；
  // t0 木杆麻布、墨画的魂纹，t1 红幡金边、铜顶，t2 暗铁杆、黑幡上一道魂火青的符纹）
  function drawBanner(g, t) {
    const m = rot(18, 0.88, -6.5, 0.5);
    const pole = t === 2 ? C.duskD : t === 1 ? C.woodD : C.wood;
    const trim = t === 2 ? C.ironD : t === 1 ? C.gold : C.boneD;
    const clothC = t === 2 ? '#2d3038' : t === 1 ? C.cloth : '#cfc4a6';
    // 骨符：一根细绳吊着一小块骨片（先画绳子，压在横担下面）
    const charm = (x0, y0, x1, y1, r) => {
      line(g, (p) => p.M(x0, y0).L(x1, y1 - r), t === 2 ? rgba(ALLY, 0.7) : rgba(C.cord, 0.95), 1, m);
      solid(g, (p) => p.M(x1, y1 - r * 1.3).L(x1 + r * 0.8, y1).L(x1, y1 + r * 1.5).L(x1 - r * 0.8, y1).Z(), C.bone, { m, bevel: 0.8, lw: 1.4, hi: 0.4 });
    };
    charm(-1.4, -19, -6, -8, 2.2);
    charm(16, -20, 18.4, -9.5, 2);
    charm(16, -20, 15.6, -3.6, 1.7);
    // 杆
    tube(g, (p) => p.M(0, 29).L(0, -23), pole, 2.9, { m });
    // 幡布：从横担垂下，右缘随风微摆，下摆撕成参差的布条
    const cloth = (p) => p.M(1.4, -19).L(14, -19.4).C(14.8, -11, 12.6, -3, 14.6, 5).L(12.4, 2.6).L(11, 8.6).L(9, 3.4).L(7, 10).L(5.4, 4.6).L(3.4, 8.2).L(2, 3).C(1, -4, 2.6, -11, 1.4, -19).Z();
    solid(g, cloth, clothC, { m, hi: 0.22, lo: 0.5, bevel: 1.1, lw: 1.9 });
    // 布上的破口与纹样
    solid(g, (p) => p.P([10.2, -6, 11.6, -4.6, 10.8, -2.8, 9.6, -4.2]), dark(clothC, 0.55), { m, bevel: 0, lw: 1 });
    if (t === 0) {
      // 墨画的魂纹：一个圈 + 下垂的三笔
      line(g, (p) => p.E(7.6, -12.6, 2.6).M(7.6, -9.6).L(7.6, -3).M(5.4, -8).L(4.6, -4).M(9.8, -8).L(10.4, -4.4), rgba('#3a2a22', 0.85), 1.2, m);
    } else if (t === 1) {
      line(g, (p) => p.M(2.6, -16.6).L(13, -16.8).M(2.6, -16.6).C(2.2, -8, 3, -2, 2.8, 2), lite(C.gold, 0.1), 1.1, m);
      glow(g, (p) => p.P([7.8, -14.4, 10.2, -10.6, 7.8, -6.8, 5.4, -10.6]), C.gold, { m, blur: 3, core: lite(C.gold, 0.45) });
      line(g, (p) => p.M(7.8, -6).L(7.8, -0.6), rgba(C.gold, 0.9), 1.1, m);
    } else {
      // 魂火青的符纹：发光的眼形 + 往下淌的一道
      glow(g, (p) => p.M(4, -11).Q(7.8, -15.4, 11.6, -11).Q(7.8, -6.6, 4, -11).Z(), ALLY, { m, stroke: 1.2, blur: 5, core: '#c9fff2' });
      glow(g, (p) => p.E(7.8, -11, 1.3), ALLY, { m, blur: 5, core: '#f2fffb' });
      glow(g, (p) => p.M(7.8, -7.6).L(7.2, -3).L(8.4, 0.6), ALLY, { m, stroke: 1, blur: 4, core: '#c9fff2' });
    }
    // 横担
    tube(g, (p) => p.M(-2.2, -19.6).L(16.4, -20.2), pole, 2, { m });
    solid(g, (p) => p.E(16.6, -20.2, 1.6), trim, { m, bevel: 0.6, lw: 1.3 });
    // 杆顶
    if (t === 0) {
      solid(g, (p) => p.E(0, -25, 3.1, 2.8), C.bone, { m, bevel: 1, lw: 1.7 });
      solid(g, (p) => p.E(-1.1, -25.4, 0.8).E(1.1, -25.4, 0.8), '#3a2a22', { m, bevel: 0, lw: 0 });
    } else if (t === 1) {
      solid(g, (p) => p.R(-2.4, -24.4, 4.8, 2.8, 0.8), C.gold, { m, bevel: 0.8, lw: 1.5 });
      solid(g, (p) => p.P([0, -32, 2.6, -25, 0, -23.6, -2.6, -25]), C.copper, { m, bevel: 0.9, lw: 1.6 });
    } else {
      // 一弯暗铁月钩托着一点魂火
      solid(g, (p) => p.M(-1.6, -22).Q(-7, -27, -3, -32).Q(-4, -27.6, 0, -25).Q(4, -27.6, 3, -32).Q(7, -27, 1.6, -22).Z(), C.ironD, { m, bevel: 1, lw: 1.6 });
      gem(g, 0, -27.6, 2.1, ALLY, 4, m, { glow: 5, lw: 1.3 });
    }
    // 握把缠布 + 杆尾
    solid(g, (p) => p.R(-2.3, 11, 4.6, 8.4, 1), t === 2 ? '#2e2630' : C.leatherD, { m, bevel: 1 });
    line(g, (p) => p.M(-2.1, 13).L(2.1, 14.1).M(-2.1, 15.6).L(2.1, 16.7), rgba('#000000', 0.5), 0.9, m);
    solid(g, (p) => p.P([-1.8, 27, 1.8, 27, 0, 31.4]), trim, { m, bevel: 0.6, lw: 1.4 });
  }

  // 头盔（皮盔 / 铁盔 / 烬钢盔）
  function drawHelm(g, t) {
    if (t === 0) {
      solid(g, (p) => p.M(-15, 5).L(-13.5, 17).Q(-10, 19, -8, 15.5).L(-8, 5).Z(), C.leatherD, {});
      solid(g, (p) => p.M(15, 5).L(13.5, 17).Q(10, 19, 8, 15.5).L(8, 5).Z(), C.leatherD, {});
      solid(g, (p) => p.M(-16, 5).C(-18, -24, 18, -24, 16, 5).Z(), C.leather, {});
      solid(g, (p) => p.M(-17, 2).Q(0, -3, 17, 2).L(17, 7.5).Q(0, 2.5, -17, 7.5).Z(), C.hide, { bevel: 1.4 });
      line(g, (p) => p.M(0, -1).L(0, -17), rgba('#2a160a', 0.75), 1.2, null, [2.4, 2.2]);
      solid(g, (p) => p.E(0, -18.6, 2.3), C.hide, { bevel: 1 });
    } else if (t === 1) {
      solid(g, (p) => p.M(-15, 3).L(-14, 18).L(-7.5, 20).L(-6, 6).Z(), C.ironD, {});
      solid(g, (p) => p.M(15, 3).L(14, 18).L(7.5, 20).L(6, 6).Z(), C.ironD, {});
      solid(g, (p) => p.M(-16, 5).C(-18, -25, 18, -25, 16, 5).Z(), C.iron, {});
      solid(g, (p) => p.R(-2.6, -19, 5.2, 39, 1.6), C.steel, { bevel: 1.4 });
      solid(g, (p) => p.M(-17.5, 2).Q(0, -2, 17.5, 2).L(17.5, 7).Q(0, 3, -17.5, 7).Z(), C.steel, { bevel: 1.4 });
      for (const x of [-13, -7.5, 7.5, 13]) solid(g, (p) => p.E(x, 4.2 - Math.abs(x) * 0.02, 1.15), C.ironD, { bevel: 0, lw: 1.3 });
    } else {
      // 两侧的翼刃
      solid(g, (p) => p.P([-14, -6, -25, -21, -20.5, -3.5, -15, 3]), C.duskD, {});
      solid(g, (p) => p.P([14, -6, 25, -21, 20.5, -3.5, 15, 3]), C.duskD, {});
      solid(g, (p) => p.M(-15, 20).L(-16, 2).C(-17, -25, 17, -25, 16, 2).L(15, 20).L(5.5, 22).L(3.2, 12).L(-3.2, 12).L(-5.5, 22).Z(), C.dusk, {});
      solid(g, (p) => p.P([0, -24, 3.2, -12, 0, 1, -3.2, -12]), C.duskD, { bevel: 1.2 });
      glow(g, (p) => p.P([-11.5, 1.5, -2.5, 3.5, -2.5, 6.8, -11.5, 5.5]).P([11.5, 1.5, 2.5, 3.5, 2.5, 6.8, 11.5, 5.5]), C.ember, { blur: 6 });
    }
  }

  // 胸甲（皮甲 / 锁甲 / 烬钢甲）
  function drawBody(g, t) {
    const sil = (p) => p.M(-19, -17).L(-9, -21).Q(0, -13, 9, -21).L(19, -17).L(22, -6).L(14.5, -2.5).L(15, 21).L(-15, 21).L(-14.5, -2.5).L(-22, -6).Z();
    if (t === 0) {
      solid(g, sil, C.leather, {});
      solid(g, (p) => p.R(-15.6, 9.5, 31.2, 4.6, 1), C.leatherD, { bevel: 1.2 });
      solid(g, (p) => p.R(-3, 8.8, 6, 6, 1), C.ironD, { bevel: 1, lw: 1.6 });
      line(g, (p) => p.M(0, -14.5).L(0, 8), rgba('#2a160a', 0.7), 1.3);
      line(g, (p) => p.M(-4, -11).L(4, -7).M(4, -11).L(-4, -7).M(-4, -4).L(4, 0).M(4, -4).L(-4, 0), lite(C.hide, 0.3), 1.2);
      line(g, (p) => p.M(-19, -8).L(-13.5, -5.5).M(19, -8).L(13.5, -5.5), rgba('#2a160a', 0.6), 1.1);
    } else if (t === 1) {
      solid(g, sil, C.iron, {});
      // 锁环纹
      g.save();
      g.beginPath();
      sil(pen(g));
      g.clip();
      g.lineWidth = 1;
      g.strokeStyle = rgba('#1c232b', 0.55);
      for (let r = 0; r < 9; r++) {
        for (let c = -5; c <= 5; c++) {
          const x = c * 4.6 + (r % 2 ? 2.3 : 0), y = -15 + r * 4.4;
          g.beginPath();
          g.arc(x, y, 2.3, 0.15 * Math.PI, 0.85 * Math.PI);
          g.stroke();
        }
      }
      g.restore();
      solid(g, (p) => p.M(-9.5, -21.5).Q(0, -13, 9.5, -21.5).L(7, -16.5).Q(0, -9.5, -7, -16.5).Z(), C.gold, { bevel: 1.2, lw: 1.8 });
      solid(g, (p) => p.R(-15.8, 16.4, 31.6, 4.8, 1), C.ironD, { bevel: 1.2 });
    } else {
      solid(g, (p) => p.M(-12, -19).Q(0, -12, 12, -19).L(15, -3).L(12.5, 21).L(-12.5, 21).L(-15, -3).Z(), C.dusk, {});
      solid(g, (p) => p.M(-10, -17).C(-18, -24, -27, -17, -24, -6).Q(-17, -6, -12.5, -8.5).Z(), C.duskD, {});
      solid(g, (p) => p.M(10, -17).C(18, -24, 27, -17, 24, -6).Q(17, -6, 12.5, -8.5).Z(), C.duskD, {});
      line(g, (p) => p.M(-13.5, 5).Q(0, 10, 13.5, 5).M(-13, 12.5).Q(0, 17.5, 13, 12.5), rgba('#000000', 0.5), 1.3);
      glow(g, (p) => p.M(0, -3).L(0, 19).M(-6, -9).L(-11, -1).M(6, -9).L(11, -1), C.ember, { stroke: 1.1, blur: 4 });
      gem(g, 0, -6.5, 4.6, C.ember, 4, null, { glow: 7 });
    }
  }

  // 手套（皮手套 / 铁护手 / 烬钢护手）
  function drawGloves(g, t) {
    const m = rot(-12, 1.04, -1, 0);
    const base = t === 2 ? C.dusk : t === 1 ? C.iron : C.leather;
    const cuff = t === 2 ? C.duskD : t === 1 ? C.steel : C.hide;
    // 拇指在后
    solid(g, (p) => p.M(8, 6).Q(17.5, 2, 17, -8).Q(15.5, -13, 11.5, -9.5).L(8, -3).Z(), base, { m });
    solid(g, (p) => p.M(-10, 9).L(-11, -8).Q(-11.5, -21, -6.4, -21.5).Q(-3.4, -22, -3, -18.5).Q(-2, -24.5, 2.4, -23.5).Q(5, -23, 5, -18).Q(7, -22, 10, -19.5).Q(11.6, -18, 10.6, -8).L(10, 9).Z(), base, { m });
    line(g, (p) => p.M(-3.2, -18).L(-3.4, -7).M(4.6, -17.5).L(4.2, -7), rgba('#000000', 0.45), 1.2, m);
    if (t >= 1) {
      line(g, (p) => p.M(-10.5, -13).L(-3.5, -13.5).M(-3.2, -15.5).L(4.6, -15).M(4.8, -12.5).L(10.4, -12).M(-10.6, -6).L(10.4, -5), rgba('#000000', 0.42), 1.1, m);
    }
    if (t === 2) glow(g, (p) => p.E(-7, -2, 1.5).E(-1.6, -3, 1.5).E(3.8, -2.6, 1.5).E(8.4, -1.4, 1.3), C.ember, { m, blur: 4 });
    // 袖口
    if (t === 0) {
      solid(g, (p) => p.M(-11.5, 8).L(11.5, 8).L(13, 21).L(-13, 21).Z(), cuff, { m });
      line(g, (p) => p.M(-10.5, 11.6).L(10.8, 11.6), rgba('#2a160a', 0.7), 1.1, m, [2.4, 2]);
    } else {
      solid(g, (p) => p.M(-11.5, 7).L(11.5, 7).L(15.5, 22).L(-15.5, 22).Z(), cuff, { m });
      solid(g, (p) => p.R(-12.4, 6, 24.8, 3.6, 1.2), t === 2 ? C.dusk : C.ironD, { m, bevel: 1 });
      if (t === 1) for (const x of [-9, -3, 3, 9]) solid(g, (p) => p.E(x * 1.15, 17.5, 1.1), C.ironD, { m, bevel: 0, lw: 1.2 });
      else glow(g, (p) => p.M(-10, 14).L(0, 18.5).L(10, 14), C.ember, { m, stroke: 1.1, blur: 4 });
    }
  }

  // 鞋子（皮靴 / 铁胫甲 / 烬钢靴）
  function drawBoots(g, t) {
    const base = t === 2 ? C.dusk : t === 1 ? C.iron : C.leather;
    const m = rot(0, 1.02, -2, -1);
    solid(g, (p) => p.M(-13, 19).L(23, 19).L(23, 23).L(-13, 23).Z(), t === 0 ? '#3a2416' : '#2c2a30', { m, bevel: 1 });
    if (t === 2) solid(g, (p) => p.M(-10, -21).L(4, -21).L(5.5, 2).Q(15, 3.5, 26, 13).L(22.5, 19.5).L(-11.5, 19.5).Z(), base, { m });
    else solid(g, (p) => p.M(-10, -21).L(4, -21).L(5.5, 2).Q(18, 4, 21.5, 13).L(21.5, 19.5).L(-11.5, 19.5).Z(), base, { m });
    if (t === 0) {
      solid(g, (p) => p.M(-11.5, -22.5).L(5.5, -22.5).L(6, -14.5).L(-12, -13.5).Z(), C.hide, { m, bevel: 1.3 });
      line(g, (p) => p.M(2, -9).L(5.4, -7.6).M(2.2, -4.6).L(5.6, -3.2).M(3, 0).L(6.6, 1.6), lite(C.hide, 0.35), 1.3, m);
      line(g, (p) => p.M(-10.5, 12).Q(4, 9, 21, 13.5), rgba('#2a160a', 0.6), 1.1, m, [2.4, 2]);
    } else {
      // 护膝、胫甲的接缝、鞋头
      solid(g, (p) => p.M(-12, -17).Q(-3, -29, 6.5, -17).Q(-3, -11, -12, -17).Z(), t === 2 ? C.duskD : C.steel, { m, bevel: 1.3 });
      line(g, (p) => p.M(-10.4, -7).L(4.6, -8).M(-10.8, 1).L(5.4, 0).M(-11.2, 9.5).Q(4, 7, 13, 6), rgba('#000000', 0.45), 1.2, m);
      solid(g, (p) => (t === 2 ? p.M(13, 6).Q(20, 8, 26, 13).L(22.5, 19.5).L(12, 19.5).Z() : p.M(12.5, 7.5).Q(20, 8.5, 21.5, 13).L(21.5, 19.5).L(12, 19.5).Z()), t === 2 ? C.duskD : C.ironD, { m, bevel: 1.2 });
      if (t === 2) {
        glow(g, (p) => p.M(-3, -6).L(-3, 6).M(-7.5, 13).L(8, 12), C.ember, { m, stroke: 1.1, blur: 4 });
        gem(g, -3, -19, 2.6, C.ember, 4, m, { glow: 5 });
      } else {
        for (const y of [-4, 4.4]) solid(g, (p) => p.E(-7, y, 1.1), C.ironD, { m, bevel: 0, lw: 1.2 });
      }
    }
  }

  // 腰带（皮带 / 重腰带 / 符文腰带）
  function drawBelt(g, t) {
    const strap = t === 2 ? '#463c4e' : t === 1 ? C.leatherD : C.leather;
    const w = t === 0 ? 8 : 10.5;
    tube(g, (p) => p.M(-26, -5).Q(0, 9, 26, -5), strap, w, { cap: 'butt' });
    if (t === 0) {
      line(g, (p) => p.M(-24, -7.2).Q(0, 6.6, 24, -7.2), rgba('#2a160a', 0.55), 0.9, null, [2.2, 2]);
      for (const x of [9, 14, 19]) solid(g, (p) => p.E(x, 1.2 - (x * x) / 96 + 1.2, 0.9), '#2a160a', { bevel: 0, lw: 0 });
      solid(g, (p) => p.R(-7, -4.6, 13, 13.4, 2).R(-3.6, -1.4, 6.2, 7, 1), C.iron, { rule: 'evenodd', bevel: 1.3 });
      solid(g, (p) => p.R(-4.4, 1.2, 8.6, 1.9, 0.8), C.ironD, { bevel: 0, lw: 1.3 });
    } else if (t === 1) {
      for (const x of [-21, -15, 15, 21]) solid(g, (p) => p.E(x, 1.8 - (x * x) / 100, 1.5), C.gold, { bevel: 0.8, lw: 1.3 });
      solid(g, (p) => p.R(-9.5, -8, 19, 19, 3), C.gold, { bevel: 1.6 });
      solid(g, (p) => p.R(-5.6, -4.2, 11.2, 11.4, 1.6), C.ironD, { bevel: 1.2, lw: 1.6 });
      solid(g, (p) => p.P([0, -2, 3.4, 1.5, 0, 5, -3.4, 1.5]), C.gold, { bevel: 0.8, lw: 1.3 });
    } else {
      // 三块嵌着符文的甲片
      const plate = (x, y, a) => {
        const m = rot(a, 1, x, y);
        solid(g, (p) => p.P([-5.2, -6.6, 5.2, -6.6, 6.6, 0, 5.2, 6.6, -5.2, 6.6, -6.6, 0]), C.duskD, { m, bevel: 1.3 });
        return m;
      };
      let m = plate(-16.5, -0.6, 14);
      glow(g, (p) => p.M(-2, -3).L(2, 0).L(-2, 3), C.mana, { m, stroke: 1.1, blur: 4 });
      m = plate(16.5, -0.6, -14);
      glow(g, (p) => p.M(2, -3).L(-2, 0).L(2, 3), C.mana, { m, stroke: 1.1, blur: 4 });
      m = plate(0, 2.4, 0);
      solid(g, (p) => p.P([-7.4, -8.4, 7.4, -8.4, 9, 0, 7.4, 8.4, -7.4, 8.4, -9, 0]), C.dusk, { m: rot(0, 1, 0, 2.4), bevel: 1.5 });
      glow(g, (p) => p.M(0, -4.6).L(0, 4.6).M(-3.2, -1.6).L(0, 1.4).L(3.2, -1.6), C.mana, { m, stroke: 1.2, blur: 5 });
    }
  }

  // 戒指（赤铜戒 / 霜银戒 / 雷纹戒 / 灵石戒）：按 baseIdx 区分
  function drawRing(g, idx) {
    const band = [C.copper, C.silver, '#b08a3c', C.stone][idx];
    const jewel = [C.fire, C.cold, C.light, C.mana][idx];
    solid(g, (p) => p.E(0, 7.5, 16, 14.5).E(0, 7.5, 10.4, 9.2), band, { rule: 'evenodd', bevel: 1.8 });
    if (idx === 2) line(g, (p) => p.M(-13, 11).L(-10.5, 15).L(-8.6, 12.6).L(-5.4, 17.4).M(13, 11).L(10.5, 15).L(8.6, 12.6).L(5.4, 17.4), dark(band, 0.55), 1.1);
    if (idx === 3) line(g, (p) => p.M(-13.4, 5).L(-11, 8.6).M(12, 12.5).L(13.6, 9).M(-4, 20.4).L(-1.4, 18.6), dark(band, 0.5), 1.1);
    // 戒托
    solid(g, (p) => p.P([-6.4, -6, 6.4, -6, 4.6, -1.2, -4.6, -1.2]), dark(band, 0.12), { bevel: 1.1, lw: 1.8 });
    if (idx === 0) gem(g, 0, -11.5, 6.6, jewel, 8, null, { ky: 0.86 });
    else if (idx === 1) gem(g, 0, -12.5, 7, jewel, 4, null, { ky: 1.15 });
    else if (idx === 2) gem(g, 0, -11.5, 6.4, jewel, 4, null, { a0: -Math.PI / 4 });
    else gem(g, 0, -11.5, 6.4, jewel, 10, null);
  }

  // 护符（骨坠 / 血石坠 / 星芒坠）
  function drawAmulet(g, idx) {
    tube(g, (p) => p.M(-19, -27).Q(-15, -6, 0, -3).Q(15, -6, 19, -27), idx === 0 ? C.cord : idx === 1 ? C.gold : C.silver, 1.9, {});
    if (idx === 0) {
      solid(g, (p) => p.R(-3.4, -5.4, 6.8, 4.4, 1.2), C.leatherD, { bevel: 1, lw: 1.7 });
      solid(g, (p) => p.M(-4.6, -1.4).L(4.6, -1.4).Q(6.4, 12, -3.4, 23.5).Q(-1.4, 10, -4.6, -1.4).Z(), C.bone, {});
      line(g, (p) => p.M(-1.6, 3).L(2.6, 3.4).M(-1, 8).L(2.4, 8.2), dark(C.bone, 0.45), 1);
    } else if (idx === 1) {
      solid(g, (p) => p.E(0, -3.6, 2.6), C.gold, { bevel: 0.8, lw: 1.5 });
      solid(g, (p) => p.M(0, -2.5).C(13, 7, 11.5, 22.5, 0, 22.5).C(-11.5, 22.5, -13, 7, 0, -2.5).Z(), C.gold, {});
      glow(g, (p) => p.M(0, 3).C(8, 10, 7, 18.5, 0, 18.5).C(-7, 18.5, -8, 10, 0, 3).Z(), C.blood, { blur: 5, core: C.blood });
      solid(g, (p) => p.M(0, 3).C(8, 10, 7, 18.5, 0, 18.5).C(-7, 18.5, -8, 10, 0, 3).Z(), C.blood, { hi: 0.5, lo: 0.5, bevel: 1.3, lw: 1.6 });
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.beginPath();
      g.arc(-2.4, 9.6, 1.4, 0, TAU);
      g.fill();
    } else {
      solid(g, (p) => p.E(0, -3.8, 2.4), C.silver, { bevel: 0.8, lw: 1.5 });
      const pts = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU - Math.PI / 2, r = i % 4 === 0 ? 15 : i % 2 === 0 ? 10 : 5.6;
        pts.push(Math.cos(a) * r, 10 + Math.sin(a) * r);
      }
      glow(g, (p) => p.P(pts), C.light, { blur: 7, core: C.light });
      solid(g, (p) => p.P(pts), '#ffe9a0', { hi: 0.6, lo: 0.3, bevel: 0.9, lw: 1.7, shine: 0.6 });
      gem(g, 0, 10, 4, '#fffbe6', 8, null, { glow: 6, lw: 1.2 });
    }
  }

  // ---------- 远程武器 ----------
  // 机炮（铆钉机炮 / 转膛机炮 / 熔轮机炮）：三根枪管 + 方机匣 + 侧挂弹鼓 + 后握把；t0 铆钉铁皮、t1 钢管铜箍、t2 暗钢管口烧红
  function drawGatling(g, t) {
    const m = rot(45, 1.08, -1, 1.5);
    const metal = t === 2 ? '#3d3944' : t === 1 ? C.steel : C.iron, ring = t === 1 ? C.gold : t === 2 ? C.copper : C.ironD;
    for (const x of [-3.8, 0, 3.8]) tube(g, (p) => p.M(x, -1).L(x, -26), dark(metal, x ? 0.18 : 0.05), 2.7, { m });
    if (t === 2) for (const x of [-3.8, 0, 3.8]) glow(g, (p) => p.E(x, -26.5, 1.6), C.ember, { m, blur: 4, core: lite(C.ember, 0.4) });
    solid(g, (p) => p.R(-7, -24.5, 14, 3.2, 1.2).R(-7, -13, 14, 3.2, 1.2), ring, { m, bevel: 0.8, lw: 1.6 });
    solid(g, (p) => p.R(-7.4, -2, 14.8, 15, 2.2), metal, { m });
    line(g, (p) => p.M(-4.4, 1.5).L(4.4, 1.5).M(-4.4, 4.5).L(4.4, 4.5).M(-4.4, 7.5).L(4.4, 7.5), t === 2 ? rgba(C.ember, 0.9) : rgba('#000000', 0.45), 1.1, m);
    if (t === 0) for (const [x, y] of [[-5.4, 0], [5.4, 0], [-5.4, 11], [5.4, 11]]) solid(g, (p) => p.E(x, y, 0.9), C.ironD, { m, bevel: 0, lw: 0.8 });
    solid(g, (p) => p.E(10.5, 6, 5.4), t === 1 ? C.gold : C.ironD, { m, hi: 0.45, bevel: 1.1 });
    solid(g, (p) => p.E(10.5, 6, 2.2), dark(metal, 0.3), { m, bevel: 0, lw: 1.2 });
    solid(g, (p) => p.M(-2.8, 12.6).L(2.6, 12.6).L(4.6, 23).L(-0.6, 23.4).Z(), C.leatherD, { m, bevel: 1 });
    solid(g, (p) => p.R(-9.4, -9, 3.2, 8, 1), C.leatherD, { m, bevel: 0.8, lw: 1.5 });
  }
  // 喷枪（铁皮喷枪 / 焚炉喷枪 / 熔岩喷枪）：输焰管 + 喇叭喷嘴 + 骑在上面的燃料罐 + 引火；t0 灰铁皮、t1 铜罐、t2 黑曜石罐透出熔岩
  function drawFlamer(g, t) {
    const m = rot(45, 1.08, -1, 1.5);
    const metal = t === 2 ? '#3a3540' : C.iron, tank = t === 2 ? '#2a2228' : t === 1 ? C.copper : '#8a8f96';
    tube(g, (p) => p.M(0, 6).L(0, -20), metal, 3.6, { m });
    solid(g, (p) => p.M(-2.6, -19).L(-6, -27).L(6, -27).L(2.6, -19).Z(), dark(metal, 0.1), { m, bevel: 0.9 });
    glow(g, (p) => p.E(0, -28.5, 3.2, 1.8), C.fire, { m, blur: 6, core: lite(C.fire, 0.5) });
    solid(g, (p) => p.R(-11.5, -14, 7.4, 20, 3.6), tank, { m, hi: 0.45 });
    solid(g, (p) => p.R(-12, -9, 8.4, 2.2, 0.8).R(-12, 1, 8.4, 2.2, 0.8), t === 1 ? C.ironD : C.gold, { m, bevel: 0, lw: 1.3 });
    if (t === 2) glow(g, (p) => p.M(-9, -12).L(-7, -7).L(-9, -3).L(-6.6, 3), C.ember, { m, stroke: 1.2, blur: 3 });
    solid(g, (p) => p.E(-7.8, -16.4, 2.4), C.silver, { m, bevel: 0.6, lw: 1.3 });
    line(g, (p) => p.M(-7.8, -16.4).L(-6.6, -17.6), '#a8261c', 0.9, m);
    solid(g, (p) => p.R(-4.6, 5, 9.2, 8, 1.6), metal, { m });
    solid(g, (p) => p.M(-2.6, 12.4).L(2.6, 12.4).L(4.4, 22.6).L(-0.6, 23).Z(), C.leatherD, { m, bevel: 1 });
    solid(g, (p) => p.R(2.4, -6, 3, 7, 1), C.leatherD, { m, bevel: 0.8, lw: 1.5 });
  }
  // 烬铸左轮：发黑的八棱长管、粗转轮、焦黑骨木握把，枪身烧着余烬的裂纹（只有一档）
  function drawRevolver(g, t) {
    const m = rot(45, 1.15, 0, 1);
    t = t || 0; // 三档名字相同、只用得到第 0 档；另两档只在细节上区分（图标各不相同）
    const blk = '#2e2628';
    glow(g, (p) => p.E(0, -6, 12, 18), C.ember, { m, blur: 10, core: rgba(C.ember, 0.12) });
    solid(g, (p) => p.R(-2.6, -27, 5.2, 21, 1), blk, { m, hi: 0.35 });
    solid(g, (p) => p.R(-1.6, -27, 3.2, 1.6, 0.6).R(-0.8, -29, 1.6, 2.4, 0.4), C.gold, { m, bevel: 0, lw: 1.2 });
    glow(g, (p) => p.M(1.6, -8).L(1, -15).L(1.8, -20).L(1.2, -25), C.ember, { m, stroke: 1, blur: 3 });
    solid(g, (p) => p.R(-5.8, -7, 11.6, 9.6, 2.4), blk, { m, hi: 0.4 });
    for (const y of [-4.6, -2.2, 0.2]) line(g, (p) => p.M(-5, y).L(5, y), rgba('#000000', 0.5), 0.8, m);
    for (const x of [-3.2, 0, 3.2]) glow(g, (p) => p.E(x, -5.6, 0.9), C.ember, { m, blur: 3, core: '#ffd2a0' });
    solid(g, (p) => p.M(-4.4, 2.4).L(4, 2.4).L(3.4, 7).L(-4.6, 7).Z(), blk, { m });
    solid(g, (p) => p.M(-3.6, 6.2).L(2.4, 6.2).L(7, 21).Q(3.4, 23.4, 0.6, 21.6).Z(), '#4a2a1c', { m, bevel: 1.1 });
    solid(g, (p) => p.E(4.6, 20.4, 1.6), C.gold, { m, bevel: 0, lw: 1.1 });
    tube(g, (p) => p.M(-1.6, 7.2).Q(-4.6, 10, -1.4, 12), blk, 1.2, { m });
    solid(g, (p) => p.P([-3.6, 2.4, -6.4, -1, -4, -1]), blk, { m, bevel: 0, lw: 1.3 });
    if (t >= 1) glow(g, (p) => p.M(-1.6, -9).L(-1, -14).L(-1.8, -19), C.ember, { m, stroke: 0.9, blur: 3 });
    if (t >= 2) gem(g, 1.4, 14, 1.8, C.ember, 4, m, { glow: 4, lw: 1.1 });
  }
  // 弓的共用骨架：弦 + 搭着的箭 + 弓身（limb 由各弓给），握把
  function bowBase(g, m, limb, wood, strCol, arrowTip, glowStr) {
    if (glowStr) glow(g, (p) => p.M(5, -25).L(5, 25), glowStr, { m, stroke: 1, blur: 4, core: lite(glowStr, 0.6) });
    else line(g, (p) => p.M(5, -25).L(5, 25), strCol, 1.1, m);
    tube(g, (p) => p.M(5, 0).L(-19, 0), C.woodD, 1.4, { m });
    solid(g, (p) => p.M(5.6, 0).L(9.4, -3).L(11, -3).L(8, 0).L(11, 3).L(9.4, 3).Z(), C.bone, { m, bevel: 0, lw: 1.2 });
    solid(g, (p) => p.P([-27, 0, -19, -3.4, -20.4, 0, -19, 3.4]), arrowTip, { m, bevel: 0.8, lw: 1.4 });
    tube(g, limb, wood, 3, { m });
  }
  // 猎弓（桦木猎弓 / 追猎弓 / 影羽猎弓）：短而弯的反曲弓，梢头外卷；t1 青绿猎绳、t2 乌木弓配影羽和青色猎眼
  function drawHuntbow(g, t) {
    const m = rot(40, 1.06, 2, 0);
    const wood = t === 0 ? '#c9a27a' : t === 1 ? '#5a4030' : '#2e2830';
    const limb = (p) => p.M(10.5, -24).Q(6.5, -27, 5, -23).C(-2, -21, -10, -12, -9, 0).C(-10, 12, -2, 21, 5, 23).Q(6.5, 27, 10.5, 24);
    bowBase(g, m, limb, wood, '#e8dcc0', C.steel, null);
    solid(g, (p) => p.E(10.6, -24, 1.7).E(10.6, 24, 1.7), C.bone, { m, bevel: 0.6, lw: 1.3 });
    solid(g, (p) => p.R(-11.4, -4.4, 4.8, 8.8, 1.4), t === 0 ? C.leatherD : '#23443e', { m, bevel: 1 });
    if (t >= 1) line(g, (p) => p.M(-11.2, -2).L(-6.8, -1).M(-11.2, 1).L(-6.8, 2), '#5fbfa8', 1, m);
    if (t === 2) {
      gem(g, -10.6, 0, 2.2, ALLY, 4, m, { glow: 5, lw: 1.3 });
      solid(g, (p) => p.M(8, -2.6).L(13.4, -6).L(13, -3).L(9, 0).L(13, 3).L(13.4, 6).L(8, 2.6).Z(), '#3a3346', { m, bevel: 0, lw: 1.1 });
    }
  }
  // 符文弓（刻纹弓 / 符文弓 / 辉纹符文弓）：灰蓝石纹弓臂、银包角，弓臂上的符刻随档次越来越亮
  function drawRunebow(g, t) {
    const m = rot(40, 1.05, 2, 0);
    const wood = t === 2 ? '#3c4660' : '#5a6680', rune = t === 2 ? '#c9a6ff' : t === 1 ? '#9fd0ff' : '#7c8aa6';
    const limb = (p) => p.M(5, -25).C(-4, -21, -10, -10, -9.6, 0).C(-10, 10, -4, 21, 5, 25);
    bowBase(g, m, limb, wood, '#e2e8f4', C.silver, t === 2 ? '#c9a6ff' : null);
    solid(g, (p) => p.P([5, -25, 8, -28, 7, -23]).P([5, 25, 8, 28, 7, 23]), C.silver, { m, bevel: 0, lw: 1.2 });
    solid(g, (p) => p.R(-11.6, -4.6, 5, 9.2, 1.4), '#2a2232', { m, bevel: 1 });
    const marks = (p) => p.M(-8.6, -8).L(-7, -10).M(-6.4, -14).L(-4.4, -15.4).M(-3.4, -19).L(-1.4, -20).M(-8.6, 8).L(-7, 10).M(-6.4, 14).L(-4.4, 15.4).M(-3.4, 19).L(-1.4, 20);
    if (t >= 1) glow(g, marks, rune, { m, stroke: 1.3, blur: t === 2 ? 5 : 3 });
    else line(g, marks, rune, 1.2, m);
    glow(g, (p) => p.E(-9, 0, 4.6), rune, { m, stroke: 1, blur: t ? 4 : 1, core: rgba(lite(rune, 0.4), t ? 0.9 : 0.5) });
  }
  // 冰弓（霜木长弓 / 寒羽长弓 / 凛晶长弓）：棱角分明的霜钢弓臂，弓背伸出淡蓝的冰晶尖刺，握把托着一颗发冷光的冰核；
  // t0 灰蓝霜木、冰刺只在梢头；t1 深一档的寒钢、弓臂上亮起细细的冰裂纹；t2 暗霜钢、冰刺更多更长、冰弦和冰核都亮起来
  function drawEmberbow(g, t) {
    const m = rot(40, 1.06, 2, 0);
    t = t || 0;
    const ICE_C = '#7fd4ff', ICE_P = '#cdeeff', ICE_D = '#3f8fc8';
    if (t >= 1) glow(g, (p) => p.E(-4, 0, 13, 21), ICE_D, { m, blur: 10, core: rgba(ICE_D, t >= 2 ? 0.14 : 0.08) });
    const wood = t === 0 ? '#6c8094' : t === 1 ? '#3e5268' : '#25374b';
    const limb = (p) => p.M(5, -25).L(-2, -21).L(-8, -13).L(-9.6, 0).L(-8, 13).L(-2, 21).L(5, 25);
    bowBase(g, m, limb, wood, '#e2f2ff', '#bfe8ff', t >= 2 ? '#9fd8ff' : null);
    // 冰晶尖刺：梢头一对（各档都有），t1 起弓背中段一对，t2 再长出一对小的
    const tips = (p) => p.P([0, -22, -3.4, -29.5, 1.8, -23]).P([0, 22, -3.4, 29.5, 1.8, 23]);
    const mids = (p) => p.P([-6, -15, -14.5, -19.5, -8.6, -11]).P([-6, 15, -14.5, 19.5, -8.6, 11]);
    const smalls = (p) => p.P([-8.6, -7, -14, -8.6, -9.4, -4]).P([-8.6, 7, -14, 8.6, -9.4, 4]);
    solid(g, tips, ICE_P, { m, hi: 0.7, lo: 0.35, bevel: 0.6, lw: 1.3 });
    if (t >= 1) solid(g, mids, ICE_P, { m, hi: 0.7, lo: 0.35, bevel: 0.6, lw: 1.3 });
    if (t >= 2) solid(g, smalls, ICE_P, { m, hi: 0.7, lo: 0.35, bevel: 0.5, lw: 1.2 });
    // 冰晶的高光棱：每枚尖刺中间一道白线
    line(g, (p) => {
      p.M(-0.4, -23).L(-2.6, -28).M(-0.4, 23).L(-2.6, 28);
      if (t >= 1) p.M(-7.4, -14.6).L(-12.6, -18.4).M(-7.4, 14.6).L(-12.6, 18.4);
    }, rgba('#ffffff', 0.75), 0.8, m);
    // 冰裂纹：t0 只是刻痕，t1 / t2 发冷光
    const cracks = (p) => p.M(-3, -19).L(-6.6, -14).L(-8.2, -8).M(-3, 19).L(-6.6, 14).L(-8.2, 8);
    if (t >= 1) glow(g, cracks, ICE_C, { m, stroke: t >= 2 ? 1.3 : 1, blur: t >= 2 ? 4 : 2.5, core: rgba(ICE_P, 0.9) });
    else line(g, cracks, rgba('#a8d8f4', 0.55), 0.9, m);
    // 握把：深蓝缠绳，两道霜银箍
    solid(g, (p) => p.R(-11.8, -4.6, 5, 9.2, 1.4), '#1d2a3a', { m, bevel: 1 });
    line(g, (p) => p.M(-11.6, -2).L(-7, -2.6).M(-11.6, 0.4).L(-7, -0.2).M(-11.6, 2.8).L(-7, 2.2), rgba('#6e8fae', 0.7), 0.8, m);
    solid(g, (p) => p.R(-12.2, -5.4, 5.8, 1.4, 0.6).R(-12.2, 4, 5.8, 1.4, 0.6), '#b8d4ea', { m, bevel: 0, lw: 1.1 });
    // 冰核：菱形的冰晶，档次越高越亮
    gem(g, -13.8, 0, t >= 2 ? 3 : 2.6, t === 0 ? '#8fc4e6' : ICE_C, 4, m, { glow: t === 0 ? 2 : t === 1 ? 5 : 7, lw: 1.3, ky: 1.35 });
    if (t >= 1) glow(g, (p) => p.E(5, -25, 1.5).E(5, 25, 1.5), ICE_C, { m, blur: 4, core: '#eaf8ff' });
    if (t >= 2) spark(g, m[0] * -13.8 + m[4], m[1] * -13.8 + m[5], 5.2, '#ffffff'); // spark 不吃变换：手动换到图标坐标
  }


  // 武器 14：提灯（class-d2b1；铜皮 / 琉璃 / 渊火）。斜挑的灯杆，杆头的钩下挂一盏六角灯框，罩里一点亮芯（亮芯单独一层发光）；
  // t2：灯框缠骨饰、灯罩暗红
  function lanternIcon(g, t, uq) {
    const m = rot(40, 1.05, -6, 4);
    const glass = t === 2 ? '#b8442a' : t === 1 ? '#f0b04a' : '#d8903e', frame = t === 0 ? C.copper : C.gold;
    tube(g, (p) => p.M(0, 24).L(0, -16), C.ironD, 3.2, { m });
    solid(g, (p) => p.R(-2.6, 15, 5.2, 8, 1.2), C.leatherD, { m, bevel: 1 });
    tube(g, (p) => p.M(0, -16).Q(0, -22, 5, -22).Q(9, -22, 9, -18), C.ironD, 2.2, { m });
    // 灯挂在钩下（屏幕上竖直往下，不跟杆转）
    const hx = 15.2, hy = -6.6;
    tube(g, (p) => p.M(hx, hy - 3).L(hx, hy + 1), C.ironD, 1.3);
    const hexP = (cx, cy, rx, ry) => [cx - rx, cy, cx - rx * 0.5, cy - ry, cx + rx * 0.5, cy - ry, cx + rx, cy, cx + rx * 0.5, cy + ry, cx - rx * 0.5, cy + ry];
    solid(g, (p) => p.P([hx - 6, hy + 4, hx, hy, hx + 6, hy + 4]), frame, { hi: 0.5, bevel: 0.9, lw: 1.7 });
    solid(g, (p) => p.R(hx - 7, hy + 4, 14, 18, 2.4), glass, { hi: 0.45, lo: 0.4, bevel: 1.1, lw: 1.9 });
    for (const x of [-7, 0, 7]) tube(g, (p) => p.M(hx + x, hy + 4).L(hx + x, hy + 22), frame, 1.3);
    solid(g, (p) => p.R(hx - 8, hy + 3, 16, 2.6, 0.8), frame, { bevel: 0.7, lw: 1.5 });
    solid(g, (p) => p.R(hx - 8, hy + 21, 16, 2.8, 0.8), frame, { bevel: 0.7, lw: 1.5 });
    if (t === 2) {
      tube(g, (p) => p.M(hx - 8, hy + 6).Q(hx, hy + 13, hx + 8, hy + 19), C.bone, 1.6);
      solid(g, (p) => p.P([hx - 1.4, hy - 0.4, hx, hy - 5.4, hx + 1.4, hy - 0.4]), C.bone, { bevel: 0, lw: 1.3 });
    }
    // 亮芯最后画（单独一层发光，压在框和骨饰上面）
    glow(g, (p) => p.M(hx, hy + 7.5).C(hx + 3.6, hy + 11.5, hx + 3, hy + 16.5, hx, hy + 17).C(hx - 3, hy + 16.5, hx - 3.6, hy + 11.5, hx, hy + 7.5).Z(), C.ember, { blur: 8, core: '#fff1c8' });
    if (uq) spark(g, hx + 9, hy + 2, 4.2, '#ffe2b8');
  }
  function drawLantern(g, t) {
    lanternIcon(g, t, false);
  }
  const WEAPON_TYPES = ['blade', 'staff', 'wand', 'daggers', 'hammer', 'eagle', 'katana', 'banner'];
  const WEAPON_DRAW = {
    blade: drawBlade, staff: drawStaff, wand: drawWand, daggers: drawDaggers, hammer: drawHammer, bow: drawBow, eagle: drawBow, katana: drawKatana, banner: drawBanner,
    gatling: drawGatling, flamer: drawFlamer, revolver: drawRevolver, huntbow: drawHuntbow, runebow: drawRunebow, emberbow: drawEmberbow, lantern: drawLantern,
  };
  function weaponType(baseIdx) {
    const b = G.BASES && G.BASES.weapon && G.BASES.weapon[baseIdx];
    return (b && WEAPON_DRAW[b.type] ? b.type : WEAPON_TYPES[baseIdx]) || 'blade';
  }
  // 各部位的图稿大小不一，统一放大到差不多占满格子
  const ITEM_SCALE = { weapon: 1.2, helm: 1.2, body: 1.17, gloves: 1.2, boots: 1.18, belt: 1.08, ring: 1.3, amulet: 1.1 };
  const ITEM_DRAW = {
    // 按基底的 type 选画法（数据里没写 type 的老基底按下标 0 / 1 / 2 退回刃 / 长杖 / 短杖）
    weapon: (g, base, tier) => (WEAPON_DRAW[weaponType(base)] || drawBlade)(g, tier),
    helm: (g, base, tier) => drawHelm(g, tier),
    body: (g, base, tier) => drawBody(g, tier),
    gloves: (g, base, tier) => drawGloves(g, tier),
    boots: (g, base, tier) => drawBoots(g, tier),
    belt: (g, base, tier) => drawBelt(g, tier),
    ring: (g, base) => drawRing(g, base),
    amulet: (g, base) => drawAmulet(g, base),
  };

  // =====================================================================
  // 通货：两种尘是一小堆，五种石各有轮廓与刻纹
  // =====================================================================
  // 火星（forge-live）：一团往上窜的火苗，里头一层亮的芯，右上和左边各飘一粒小火星
  const SPARK_COL = '#ff9a3c';
  function drawSpark(g) {
    const fl = (p) => p.M(0, -26).Q(5, -13, 12, -5).Q(20, 5, 13, 16).Q(7, 23, 0, 23).Q(-7, 23, -13, 16).Q(-20, 5, -12, -5).Q(-6, -12, -2, -18).Q(1, -12, 0, -26).Z();
    glow(g, fl, SPARK_COL, { blur: 8, core: SPARK_COL });
    solid(g, fl, SPARK_COL, { hi: 0.45, lo: 0.4 });
    solid(g, (p) => p.M(0, -6).Q(5, 2, 7, 9).Q(8, 18, 0, 19).Q(-8, 18, -7, 9).Q(-5, 2, 0, -6).Z(), '#ffd27a', { hi: 0.35 });
    spark(g, 14, -18, 5, '#ffd27a');
    spark(g, -15, -13, 3.6, SPARK_COL);
  }

  const CUR_DRAW = {
    dust(g, col) {
      solid(g, (p) => p.M(-23, 18).Q(-16, 1, -4, 0).Q(2, -6, 9, 1).Q(19, 4, 23, 18).Z(), col, { hi: 0.4 });
      line(g, (p) => p.M(-12, 11).L(-11, 11.4).M(-3, 8).L(-2, 8.4).M(5, 12).L(6, 12.4).M(12, 10).L(13, 10.4).M(-6, 14).L(-5, 14.2).M(0, 13).L(1, 13.2), rgba('#ffffff', 0.75), 1.5);
      spark(g, -10, -13, 8, col);
      spark(g, 9, -19, 5.4, col);
      spark(g, 15, -7, 3.8, col);
    },
    augment(g, col) {
      solid(g, (p) => p.M(-20, 19).Q(-12, 8, 0, 9).Q(13, 8, 20, 19).Z(), dark(col, 0.25), { hi: 0.3 });
      // 一大一小两枚晶片
      solid(g, (p) => p.P([8, -3, 15.5, 4, 12.6, 14.5, 5.2, 13]), dark(col, 0.1), { hi: 0.4 });
      glow(g, (p) => p.P([-4, -25, 5, -12, 2.4, 13, -9, 13.5, -11.6, -11]), col, { blur: 7, core: col });
      solid(g, (p) => p.P([-4, -25, 5, -12, 2.4, 13, -9, 13.5, -11.6, -11]), col, { hi: 0.55 });
      line(g, (p) => p.M(-4, -25).L(-3, 13).M(-11.6, -11).L(-3.6, -8).L(5, -12), rgba('#ffffff', 0.5), 1);
      spark(g, 13.5, -15, 5.4, col);
    },
    alch(g, col) {
      glow(g, (p) => p.P([-16, -4, -6, -17, 9, -18, 19, -5, 16, 12, 2, 20, -14, 13]), col, { blur: 6, core: col });
      solid(g, (p) => p.P([-16, -4, -6, -17, 9, -18, 19, -5, 16, 12, 2, 20, -14, 13]), col, { hi: 0.5 });
      line(g, (p) => p.M(-6, -17).L(-2, -3).L(19, -5).M(-2, -3).L(-14, 13).M(-2, -3).L(2, 20).M(-16, -4).L(-2, -3), dark(col, 0.42), 1.2);
      line(g, (p) => p.M(-4.6, -14.5).L(-1.2, -4.6).M(1, -4.4).L(15.4, -5.8), rgba('#ffffff', 0.6), 1);
      spark(g, 10.5, -13, 6, '#fff3c0');
    },
    regal(g, col) {
      // 石身 + 冠齿
      solid(g, (p) => p.P([-17, -3, -18.5, -19, -9.5, -10, 0, -24, 9.5, -10, 18.5, -19, 17, -3, 14, 15, 0, 21, -14, 15]), col, { hi: 0.42 });
      solid(g, (p) => p.M(-17.4, -3.4).L(17.4, -3.4).L(16.6, 2).L(-16.6, 2).Z(), dark(col, 0.25), { bevel: 1.1, lw: 1.7 });
      for (const x of [-10, 0, 10]) gem(g, x, -0.7, 2.1, x ? '#fff0c4' : '#ff5a4a', 4, null, { glow: 3, lw: 1.1 });
      line(g, (p) => p.M(-10, 6).L(-6, 15).M(10, 6).L(6, 15).M(0, 5).L(0, 18), dark(col, 0.4), 1.1);
      spark(g, 0, -24, 4.4, '#fff3c0');
    },
    exalt(g, col) {
      glow(g, (p) => p.P([0, -27, 10.5, -6, 6, 19, -6, 19, -10.5, -6]), col, { blur: 8, core: col });
      solid(g, (p) => p.P([0, -27, 10.5, -6, 6, 19, -6, 19, -10.5, -6]), col, { hi: 0.6, lo: 0.4 });
      line(g, (p) => p.M(0, -27).L(0, 19).M(-10.5, -6).L(0, -1).L(10.5, -6), dark(col, 0.45), 1.1);
      // 向上的三道升势
      line(g, (p) => p.M(-19, 4).L(-15, -2).L(-11.6, 3).M(11.6, 3).L(15, -2).L(19, 4).M(-20, 14).L(-15.6, 8).L(-12, 13).M(12, 13).L(15.6, 8).L(20, 14), lite(col, 0.3), 1.8);
      spark(g, 0, -27, 5.4, '#ffffff');
    },
    chaos(g, col) {
      solid(g, (p) => p.M(-17, -8).Q(-10, -22, 4, -20).Q(19, -17, 19, -2).Q(20, 13, 7, 19).Q(-9, 23, -17, 11).Q(-22, 2, -17, -8).Z(), dark(col, 0.2), { hi: 0.3 });
      glow(g, (p) => p.M(1.4, 1).C(-4.6, -3, 0, -9.6, 6, -6.4).C(13, -2.6, 10.6, 9.4, 1, 10.4).C(-10.4, 11.6, -14, -3.6, -6, -11).C(-1, -15.6, 7, -15.6, 11.6, -12.4), col, { stroke: 1.9, blur: 5, core: lite(col, 0.6) });
      line(g, (p) => p.M(13, 9).L(17, 13.4).M(-13, 10).L(-9, 16).M(-15, -5).L(-19, -1), dark(col, 0.6), 1.2);
    },
    divine(g, col) {
      solid(g, (p) => p.P([-12, -19, 12, -19, 20, -6, 14, 17, -14, 17, -20, -6]), col, { hi: 0.42 });
      solid(g, (p) => p.E(0, -1.4, 12.2), dark(col, 0.3), { bevel: 1.3, lw: 1.6 });
      // 首尾相追的两道弧：重掷
      const arr = (a0, m) => {
        glow(g, (p) => { for (let i = 0; i <= 10; i++) { const a = a0 + (i / 10) * 2.2; p[i ? 'L' : 'M'](Math.cos(a) * 7.4, -1.4 + Math.sin(a) * 7.4); } }, col, { stroke: 1.9, blur: 4, core: '#fff2f5', m });
        const a = a0 + 2.2, x = Math.cos(a) * 7.4, y = -1.4 + Math.sin(a) * 7.4, tx = -Math.sin(a), ty = Math.cos(a);
        glow(g, (p) => p.P([x + tx * 4, y + ty * 4, x - ty * 3.2, y + tx * 3.2, x + ty * 3.2, y - tx * 3.2]), col, { blur: 3, core: '#fff2f5', m });
      };
      arr(-2.6);
      arr(-2.6 + Math.PI);
    },
    // 琢刻石：一块削开一面的晶石，一把刻刀斜着抵在切口上，崩出一片碎晶
    chisel(g, col) {
      const stone = [-24, 4, -16, -9, -5, -13, 6, -5, 7, 12, -5, 22, -19, 18];
      glow(g, (p) => p.P(stone), col, { blur: 6, core: col });
      solid(g, (p) => p.P(stone), col, { hi: 0.45 });
      line(g, (p) => p.M(-1, 0).L(-6, 21).M(-1, 0).L(-22, 7).M(-1, 0).L(6, 11).M(-12, -4).L(-16, -9), dark(col, 0.42), 1.1);
      // 削开的那一面：更亮的平切面
      solid(g, (p) => p.P([-5, -13, 6, -5, -1, 0, -12, -4]), lite(col, 0.55), { hi: 0.5, lo: 0.12, bevel: 1.1, lw: 1.6 });
      line(g, (p) => p.M(-10.4, -4.6).L(-4.6, -11), rgba('#ffffff', 0.85), 1.2);
      // 崩出去的碎晶
      solid(g, (p) => p.P([9, -12, 14.5, -15, 13.4, -8.6]), lite(col, 0.25), { hi: 0.6, bevel: 0.8, lw: 1.4 });
      // 刻刀：木柄、铁箍、扁刃，刃口落在切面的边上
      const m = rot(45, 0.88, 8.6, -12.6);
      tube(g, (p) => p.M(0, -19).L(0, -6.5), '#9a6a3e', 6.4, { m });
      solid(g, (p) => p.R(-4.3, -7.6, 8.6, 3.8, 0.8), C.ironD, { m, hi: 0.5, bevel: 0.9, lw: 1.6 });
      solid(g, (p) => p.P([-2.6, -3.8, 2.6, -3.8, 3.5, 8, 3.5, 10.6, -3.5, 10.6, -3.5, 8]), C.steel, { m, hi: 0.55, lo: 0.35, bevel: 1, lw: 1.7 });
      line(g, (p) => p.M(-3.3, 8).L(3.3, 8), dark(C.steel, 0.35), 1, m);
      line(g, (p) => p.M(-1, -3).L(-1.6, 7.4), rgba('#ffffff', 0.7), 1, m);
      spark(g, 2.4, -5.4, 6.4, '#ffffff');
    },
  };

  // =====================================================================
  // 技能：亮色主体 + 元素色辉光，底板由界面的格子提供
  // =====================================================================
  const SKILL_DRAW = {
    // 裂石击已删除（新月斩痕挪给了刃的普攻「挥斩」，见 BASIC_DRAW.blade）
    // 掷焰：拖着尾焰的火球
    ember(g, col) {
      const m = rot(-48, 1.02, 2, -2);
      const flame = (p, k) => p.M(0, -25 * k).C(9 * k, -13 * k, 16 * k, -4 * k, 12.5 * k, 8 * k).C(9 * k, 19 * k, -9 * k, 19 * k, -12.5 * k, 8 * k).C(-16 * k, -1 * k, -7 * k, -5 * k, -6.5 * k, -13 * k).C(-3 * k, -9 * k, -2 * k, -17 * k, 0, -25 * k).Z();
      glow(g, (p) => flame(p, 1), col, { m, blur: 9, core: col });
      solid(g, (p) => flame(p, 1), col, { m, hi: 0.3, lo: 0.35 });
      solid(g, (p) => flame(p, 0.6), '#ffd27a', { m: rot(-48, 1.02, -1.2, 1.4), hi: 0.6, lo: 0.1, lw: 0, bevel: 0 });
      glow(g, (p) => p.E(0, 5, 4.2), '#ffffff', { m: rot(-48, 1.02, -1.2, 1.4), blur: 4, core: '#fffbe6' });
      glow(g, (p) => p.E(15, -17, 2).E(21, -9, 1.4).E(9, -23, 1.3), col, { blur: 3, core: '#ffd27a' });
    },
    // 飞刃：三片弯刃的回旋镖
    blade(g, col) {
      for (let i = 0; i < 3; i++) {
        const m = rot(i * 120 + 14, 1, 0, 0);
        solid(g, (p) => p.M(-2.6, -3).Q(3, -15, -5, -26).Q(14, -20, 8.4, -1.6).Z(), lite(col, 0.25), { m, hi: 0.6 });
        line(g, (p) => p.M(1.6, -5).Q(5.6, -14, 1.4, -21), rgba('#28303c', 0.6), 1, m);
      }
      solid(g, (p) => p.E(0, 0, 5.6).E(0, 0, 2.2), dark(col, 0.3), { rule: 'evenodd', bevel: 1.2, lw: 1.9 });
      line(g, (p) => { for (let i = 0; i <= 8; i++) { const a = 0.5 + (i / 8) * 1.1; p[i ? 'L' : 'M'](Math.cos(a) * 26, Math.sin(a) * 26); } for (let i = 0; i <= 8; i++) { const a = 3.7 + (i / 8) * 0.9; p[i ? 'L' : 'M'](Math.cos(a) * 26.5, Math.sin(a) * 26.5); } }, rgba('#ffffff', 0.7), 1.5);
    },
    // 霜环：一圈向外的冰棱
    nova(g, col) {
      glow(g, (p) => p.E(0, 0, 13), col, { stroke: 4, blur: 8, core: col });
      for (let i = 0; i < 8; i++) {
        const big = i % 2 === 0;
        const m = rot(i * 45, 1, 0, 0);
        solid(g, (p) => p.P([0, big ? -27 : -22, big ? 4.4 : 3.4, -12, 0, -9, big ? -4.4 : -3.4, -12]), lite(col, big ? 0.5 : 0.25), { m, hi: 0.7, lo: 0.3, lw: 1.9, bevel: 1.1 });
      }
      solid(g, (p) => p.E(0, 0, 12.4).E(0, 0, 7.4), lite(col, 0.35), { rule: 'evenodd', hi: 0.6, bevel: 1.3, lw: 1.9 });
      spark(g, 0, 0, 6.4, '#ffffff');
    },
    // 雷塔（storm-tower，原来的链雷）：台阶石座上一根收腰的塔身，顶上悬着一颗菱形晶体，绕着一道斜环；晶体朝右下劈出一道短雷
    arc(g, col) {
      const stone = '#5e5a78', bronze = '#b8863a';
      solid(g, (p) => p.P([-16, 27, 16, 27, 13, 21, -13, 21]), dark(stone, 0.15), { hi: 0.4, lo: 0.45, lw: 1.9, bevel: 1.1 });
      solid(g, (p) => p.P([-11, 21, 11, 21, 9, 16, -9, 16]), stone, { hi: 0.45, lo: 0.4, lw: 1.9, bevel: 1.1 });
      solid(g, (p) => p.P([-6.4, 16, 6.4, 16, 4.4, -3, -4.4, -3]), lite(stone, 0.15), { hi: 0.5, lo: 0.45, lw: 1.9, bevel: 1.1 });
      solid(g, (p) => p.P([-6, 8, 6, 8, 5.6, 5, -5.6, 5]), bronze, { hi: 0.6, lo: 0.3, lw: 1.4, bevel: 0.8 });
      solid(g, (p) => p.P([-8, -3, 8, -3, 5, -7, -5, -7]), bronze, { hi: 0.6, lo: 0.3, lw: 1.6, bevel: 0.9 });
      const gem = (p) => p.P([0, -27, 5.6, -17.4, 0, -10.6, -5.6, -17.4]);
      glow(g, gem, col, { blur: 9, core: col });
      solid(g, gem, lite(col, 0.45), { hi: 0.75, lo: 0.15, bevel: 1.1, lw: 1.9 });
      line(g, (p) => p.E(0, -16, 10.5, 3.2), rgba(lite(col, 0.3), 0.9), 1.6, rot(-12, 1, 0, 0));
      glow(g, (p) => p.M(5, -15).L(12, -9).L(9.6, -5.4).L(17, 0).L(14.6, 3.4).L(22, 9), col, { stroke: 1.9, blur: 5, core: '#fffbe0' });
      spark(g, 22, 9, 4.2, '#ffffff');
      spark(g, 0, -18.4, 3, '#ffffff');
    },
    // 陨火：带着火尾砸下来的石头
    meteor(g, col) {
      const m = rot(0, 1, 0, 0);
      const tail = (p) => p.M(-17, 3).C(-6, -10, 10, -22, 27, -28).C(18, -15, 11, -3, 1.4, 14).Z();
      glow(g, tail, col, { m, blur: 9, core: col });
      solid(g, tail, col, { m, hi: 0.35, lo: 0.2, lw: 2 });
      solid(g, (p) => p.M(-9, 3).C(0, -6, 10, -14, 20, -20).C(13, -10, 7, -2, -1, 9).Z(), '#ffd27a', { m, hi: 0.5, lo: 0, lw: 0, bevel: 0 });
      solid(g, (p) => p.P([-20, 3, -11, -4, -1, 0, 3.4, 10, -1, 20, -12, 23, -21, 16, -23.4, 8]), '#5a3a34', { m, hi: 0.22, lo: 0.5 });
      glow(g, (p) => p.M(-17, 8).L(-11, 9).L(-9, 15).M(-11, 9).L(-6, 4.6).M(-14, 18).L(-9, 15).L(-3.6, 16), col, { m, stroke: 1.3, blur: 4, core: '#ffd27a' });
      line(g, (p) => p.M(-27, 25).L(-17, 27.4).M(-5, 27).L(6, 24), rgba(col, 0.8), 1.6);
    },
    // 闪袭：一道突进的残影，尽头亮起
    blink(g, col) {
      const m = rot(-40, 1, 0, 0);
      line(g, (p) => p.M(-27, -7).L(-12, -7).M(-28, 7).L(-10, 7).M(-24, 0).L(-15, 0), rgba(lite(col, 0.4), 0.85), 1.7, m);
      for (let i = 0; i < 3; i++) {
        const x = -12 + i * 10, k = 0.7 + i * 0.22;
        const chev = (p) => p.P([x - 4 * k, -11 * k, x + 2 * k, -11 * k, x + 10 * k, 0, x + 2 * k, 11 * k, x - 4 * k, 11 * k, x + 4 * k, 0]);
        if (i === 2) glow(g, chev, col, { m, blur: 9, core: col });
        solid(g, chev, i === 2 ? lite(col, 0.6) : mix(col, '#2a2040', 0.55 - i * 0.25), { m, hi: 0.5, lo: 0.3, lw: 1.9, bevel: 1.1 });
      }
      spark(g, 19, -16.4, 6.4, '#ffffff');
    },
    // 旋风斩：三道首尾相追的弧形刃光绕着中心转，外圈甩出几道风痕
    whirl(g, col) {
      // 一道新月形的刃光：外沿从 a0 扫到 a1、半径由 r0 收到 r1，内沿稍细
      const blade = (p, a0, a1, r0, r1, w) => {
        const N = 14;
        for (let i = 0; i <= N; i++) { const f = i / N, a = a0 + (a1 - a0) * f, r = r0 + (r1 - r0) * f; p[i ? 'L' : 'M'](Math.cos(a) * r, Math.sin(a) * r); }
        for (let i = N; i >= 0; i--) { const f = i / N, a = a0 + (a1 - a0) * f, r = r0 + (r1 - r0) * f - w * Math.sin(f * Math.PI); p.L(Math.cos(a) * r, Math.sin(a) * r); }
        return p.Z();
      };
      glow(g, (p) => p.E(0, 0, 17), col, { stroke: 3, blur: 9, core: col });
      for (let i = 0; i < 3; i++) {
        const a0 = (i * TAU) / 3 - 0.3;
        glow(g, (p) => blade(p, a0, a0 + 1.9, 26, 9, 6.5), col, { blur: 6, core: col });
        solid(g, (p) => blade(p, a0, a0 + 1.9, 26, 9, 6.5), lite(col, 0.45), { hi: 0.7, lo: 0.25, lw: 1.8, bevel: 1.1 });
        line(g, (p) => { for (let k = 0; k <= 8; k++) { const f = k / 8, a = a0 + 0.15 + 1.4 * f, r = 24.4 - 11 * f; p[k ? 'L' : 'M'](Math.cos(a) * r, Math.sin(a) * r); } }, rgba('#ffffff', 0.7), 1.2);
      }
      // 外圈的风痕
      line(g, (p) => { for (const a0 of [0.9, 3.0, 5.1]) for (let k = 0; k <= 6; k++) { const a = a0 + k * 0.09; p[k ? 'L' : 'M'](Math.cos(a) * 28, Math.sin(a) * 28); } }, rgba(lite(col, 0.3), 0.75), 1.5);
      solid(g, (p) => p.E(0, 0, 6.2).E(0, 0, 2.6), dark(col, 0.25), { rule: 'evenodd', bevel: 1.2, lw: 1.8 });
      spark(g, 0, 0, 5.6, '#ffffff');
    },
    // 影步连斩：一柄朝左上斜指的直刃，往右上错开两道越来越小、越来越淡的影子（一闪一闪地换位），刃尖亮起
    shadestep(g, col) {
      const blade = (p) => p.P([0, -27, 3.3, -21, 3.3, 3, -3.3, 3, -3.3, -21]);
      const hilt = (p) => p.R(-8.6, 3, 17.2, 3.6, 1.6).R(-2, 6.6, 4, 7.8, 1).E(0, 16.6, 2.5);
      const A = -40, ca = Math.cos((A * Math.PI) / 180), sa = Math.sin((A * Math.PI) / 180);
      // 剑身中点（局部 (0, -4)）落在 (qx, qy)，缩放 k
      const at = (qx, qy, k) => rot(A, k, qx - 4 * k * sa, qy + 4 * k * ca);
      const qx = -3.5, qy = 3;
      // 影子：暗色剪影，边上透出一点本色的光
      for (const [d, k, a] of [[23, 0.64, 0.42], [12.5, 0.8, 0.7]]) {
        const m = at(qx + ca * d, qy + sa * d, k);
        g.save();
        g.globalAlpha = a;
        glow(g, blade, col, { m, blur: 6, core: dark(col, 0.1) });
        solid(g, (p) => { blade(p); return hilt(p); }, mix(col, '#141226', 0.6), { m, hi: 0.35, lo: 0.3, bevel: 0, lw: 1.5 });
        g.restore();
      }
      const k = 0.94, m = at(qx, qy, k);
      glow(g, blade, col, { m, blur: 9, core: col });
      solid(g, blade, lite(col, 0.6), { m, hi: 0.7, lo: 0.25, lw: 2, bevel: 1.1 });
      line(g, (p) => p.M(0, -20).L(0, 0.5), rgba(dark(col, 0.5), 0.7), 1.2, m);
      solid(g, hilt, dark(col, 0.35), { m, hi: 0.4, lo: 0.4, lw: 1.9, bevel: 1 });
      // 刃尖：局部 (0, -27)
      spark(g, qx + 23 * k * sa, qy - 23 * k * ca, 6, '#ffffff');
    },
    // 烬骸仆从：一颗骷髅，眼窝里是青色的魂火；身后斜插一柄带缺口的剑，左下挂一面小圆盾
    thrall(g, col) {
      // 魂火的底光：让骷髅一眼看上去是「自己人」
      glow(g, (p) => p.E(-3, 1, 13), ALLY, { blur: 10, core: rgba(ALLY, 0.18) });
      // 剑：剑柄藏在骷髅后面，刃从右上方伸出来，刃口两处缺口
      const m = rot(45, 1, 7, -7);
      solid(g, (p) => p.P([-3.2, 8, -3.2, -16, 0, -24, 3.2, -16, 3.2, -11, 1.2, -9.4, 3.2, -7.6, 3.2, -1, 1.4, 0.6, 3.2, 2.2, 3.2, 8]), C.steel, { m, hi: 0.55, lo: 0.4, bevel: 1.1, lw: 2 });
      line(g, (p) => p.M(-0.6, -20).L(-0.6, 6), rgba('#ffffff', 0.6), 1, m);
      solid(g, (p) => p.R(-8.4, 8, 16.8, 3.8, 1.4), C.copper, { m, hi: 0.4, bevel: 1, lw: 1.8 });
      // 小圆盾：左下，被骷髅压住一角
      solid(g, (p) => p.E(-16, 15, 10), C.ironD, { hi: 0.35, lo: 0.5, bevel: 1.3, lw: 2 });
      solid(g, (p) => p.E(-16, 15, 10).E(-16, 15, 7.2), C.copper, { rule: 'evenodd', hi: 0.4, bevel: 0.9, lw: 1.5 });
      solid(g, (p) => p.E(-16, 15, 2.6), C.iron, { bevel: 0.8, lw: 1.4 });
      // 骷髅：头盖骨 + 颧骨 + 下颌
      const skull = (p) => p.M(-14, 1).C(-17, -22, 13, -22, 10, 1).L(8.6, 6.6).L(4.4, 8.2).L(4, 14.6).L(-8.4, 14.6).L(-8.8, 8.2).L(-12.6, 6.6).Z();
      solid(g, skull, C.bone, { hi: 0.4, lo: 0.42, bevel: 1.5, lw: 2.2 });
      // 眼窝与魂火
      solid(g, (p) => p.E(-7.6, -1.6, 4.2, 3.8).E(3.8, -1.6, 4.2, 3.8), '#241812', { hi: 0.1, lo: 0.3, bevel: 0, lw: 1.3 });
      glow(g, (p) => p.E(-7.2, -1.4, 2.2).E(4.2, -1.4, 2.2), ALLY, { blur: 7, core: '#e2fff8' });
      // 鼻孔与牙
      solid(g, (p) => p.P([-1.9, 2.8, 0, 6.8, -3.8, 6.8]), '#241812', { bevel: 0, lw: 1 });
      line(g, (p) => p.M(-5.6, 9.8).L(-5.6, 14).M(-2, 9.8).L(-2, 14.2).M(1.6, 9.8).L(1.6, 14).M(-8, 10).L(4, 10), rgba('#3a2a1c', 0.85), 1.1);
      // 头盖骨上的一道裂纹
      line(g, (p) => p.M(-9, -15.6).L(-6.6, -11).L(-8.8, -8.6).L(-7, -5.6), rgba('#5a4630', 0.8), 1.1);
      spark(g, 22.6, -21.6, 4.6, col === ALLY ? '#ffffff' : lite(col, 0.4));
    },
    // 焚骨祭司：兜帽下的骷髅，眼窝里是青色的魂火；右边竖着一根骨木长杖，杖头铁笼里关着一团焚火，火舌往上蹿
    pyre(g, col) {
      const FIRE = C.ember, robe = '#3b2e2a', robeL = '#5a4640', robeD = '#1c1412';
      // 杖头的火光先铺底：让整枚图标带着暖色
      glow(g, (p) => p.E(15, -17, 12), FIRE, { blur: 12, core: rgba(FIRE, 0.22) });
      glow(g, (p) => p.E(-4, 2, 13), ALLY, { blur: 10, core: rgba(ALLY, 0.14) });
      // 长杖：从右下竖到右上，两道铜箍
      tube(g, (p) => p.M(14, 28).Q(16.6, 8, 15, -10), C.woodD, 3.2);
      line(g, (p) => p.M(14.6, 24).Q(16.4, 8, 15.2, -6), rgba(C.wood, 0.8), 1);
      solid(g, (p) => p.R(12.2, 4, 6.4, 2.6, 1).R(12.4, 14, 6.2, 2.6, 1), C.copper, { hi: 0.45, bevel: 0.7, lw: 1.4 });
      // 铁笼里的焚火
      const flame = (p, k, x, y) => p.M(x, y - 14 * k).C(x + 5 * k, y - 7 * k, x + 8.5 * k, y - 2 * k, x + 6.5 * k, y + 4 * k).C(x + 4.6 * k, y + 9.4 * k, x - 4.6 * k, y + 9.4 * k, x - 6.5 * k, y + 4 * k).C(x - 8.5 * k, y - 1 * k, x - 3.4 * k, y - 3.4 * k, x - 3 * k, y - 7.4 * k).C(x - 1.4 * k, y - 5 * k, x - 1 * k, y - 9.6 * k, x, y - 14 * k).Z();
      glow(g, (p) => flame(p, 1.25, 15, -19), FIRE, { blur: 9, core: FIRE });
      solid(g, (p) => flame(p, 1.25, 15, -19), FIRE, { hi: 0.35, lo: 0.3, lw: 1.6, bevel: 0.6 });
      solid(g, (p) => flame(p, 0.7, 15, -16.6), '#ffd27a', { hi: 0.6, lo: 0.1, lw: 0, bevel: 0 });
      glow(g, (p) => p.E(15, -14.4, 2.6), '#ffffff', { blur: 4, core: '#fffbe6' });
      line(g, (p) => p.M(15, -9.6).Q(7.6, -16, 11, -26).M(15, -9.6).Q(22.4, -16, 19, -26).M(15, -9.6).L(15, -27.4), rgba(C.ironD, 0.95), 1.9);
      solid(g, (p) => p.E(15, -28.4, 3), C.bone, { hi: 0.4, bevel: 0.8, lw: 1.4 });
      // 兜帽与法袍：焦黑的布，下摆烧得参差
      const hood = (p) => p.M(-21, 27).L(-19.6, 6).C(-21, -12, -14, -25.6, -3.4, -25.6).C(7.4, -25.6, 13.4, -13, 11.6, 6).L(12.6, 27).L(7, 23.6).L(3, 27.4).L(-2.6, 23).L(-7.6, 27.4).L(-12.4, 23.4).L(-16.6, 27.4).Z();
      solid(g, hood, robe, { hi: 0.32, lo: 0.5, bevel: 1.4, lw: 2.2 });
      line(g, (p) => p.M(-12.6, 9).Q(-15, 18, -14, 24).M(5.4, 9.6).Q(7, 18, 6, 23), rgba(robeL, 0.9), 1.2);
      // 下摆破口里的余烬
      glow(g, (p) => p.E(-9.6, 24.6, 1.4).E(0.6, 25, 1.2).E(9.4, 24.4, 1.1), FIRE, { blur: 4, core: '#ffd27a' });
      // 兜帽里的阴影和骷髅脸
      solid(g, (p) => p.M(-14, 6).C(-15.6, -9, -10, -19.4, -3.4, -19.4).C(3.4, -19.4, 8.4, -9, 7, 6).Q(-3.4, 10, -14, 6).Z(), robeD, { hi: 0.05, lo: 0.3, bevel: 0, lw: 1.4 });
      const skull = (p) => p.M(-11, -3).C(-12.6, -18, 6, -18, 4.6, -3).L(3.4, 1.4).L(0.6, 2.6).L(0.4, 7.4).L(-7, 7.4).L(-7.2, 2.6).L(-10, 1.4).Z();
      solid(g, skull, C.bone, { hi: 0.4, lo: 0.42, bevel: 1.2, lw: 1.9 });
      solid(g, (p) => p.E(-6.6, -5, 3.2, 2.9).E(0.4, -5, 3.2, 2.9), '#241812', { hi: 0.1, lo: 0.3, bevel: 0, lw: 1.1 });
      glow(g, (p) => p.E(-6.4, -4.8, 1.7).E(0.6, -4.8, 1.7), ALLY, { blur: 6, core: '#e2fff8' });
      solid(g, (p) => p.P([-3, -1.6, -1.6, 1.4, -4.4, 1.4]), '#241812', { bevel: 0, lw: 0.9 });
      line(g, (p) => p.M(-5, 3.6).L(-5, 7).M(-3, 3.6).L(-3, 7.2).M(-1, 3.6).L(-1, 7), rgba('#3a2a1c', 0.85), 1);
      // 胸前一串骨珠
      for (let i = 0; i < 5; i++) solid(g, (p) => p.E(-12 + i * 4.4, 12.6 + Math.abs(i - 2) * -0.9, 1.7), i % 2 ? C.bone : C.boneD, { hi: 0.4, bevel: 0.5, lw: 1 });
      // 左手托着的一小簇火
      glow(g, (p) => flame(p, 0.45, -21, 14), FIRE, { blur: 5, core: '#ffd27a' });
      solid(g, (p) => p.E(-21, 17.4, 3.2, 2), C.bone, { hi: 0.4, bevel: 0.6, lw: 1.2 });
    },
    // 石誓守像：圆石垒成的宽肩、缩在两肩之间的方头、胸口一道发光的誓印、两只巨石拳头
    colossus(g, col) {
      const st = C.stone, stL = mix(C.stone, '#d8d0c2', 0.22), stD = mix(C.stone, '#3e3a36', 0.3);
      // 手臂：从肩头垂到拳头
      tube(g, (p) => p.M(-15, -8).Q(-21, 2, -19.6, 10), stD, 7);
      tube(g, (p) => p.M(15, -8).Q(21, 2, 19.6, 10), stD, 7);
      // 躯干
      solid(g, (p) => p.P([-12.6, -15, 12.6, -15, 14.6, 3, 8.6, 17.6, -8.6, 17.6, -14.6, 3]), st, { hi: 0.32, lo: 0.5, bevel: 1.6, lw: 2.2 });
      line(g, (p) => p.M(-12.4, 6).L(-6, 8.6).M(6.4, 9.4).L(12.2, 5.4).M(-1.6, 17.4).L(-0.6, 12.6), rgba('#34302c', 0.85), 1.1);
      // 方头：缩在两肩之间，眉骨下透出青光
      solid(g, (p) => p.P([-6.4, -25.6, 6.4, -25.6, 7.4, -15, -7.4, -15]), stD, { hi: 0.4, lo: 0.45, bevel: 1.2, lw: 2 });
      solid(g, (p) => p.P([-7.6, -21.4, 7.6, -21.4, 7, -19, -7, -19]), mix(stD, '#000000', 0.2), { bevel: 0, lw: 1.2 });
      glow(g, (p) => p.R(-4.6, -18.6, 9.2, 2, 1), ALLY, { blur: 5, core: '#e2fff8' });
      // 青铜护颈
      solid(g, (p) => p.M(-9, -15.6).Q(0, -10.6, 9, -15.6).L(8, -12.4).Q(0, -7.8, -8, -12.4).Z(), C.copper, { hi: 0.45, lo: 0.45, bevel: 1, lw: 1.7 });
      // 肩头两块圆石
      for (const s of [-1, 1]) {
        solid(g, (p) => p.P([s * 7.6, -14, s * 11, -19, s * 18, -19.4, s * 22.6, -14.4, s * 22, -7, s * 16.6, -3.6, s * 10, -6]), stL, { hi: 0.45, lo: 0.5, bevel: 1.4, lw: 2.1 });
        line(g, (p) => p.M(s * 12.4, -15.4).L(s * 16.6, -11.6), rgba('#34302c', 0.8), 1.1);
      }
      // 胸口誓印：圆环 + 竖线 + 菱形
      glow(g, (p) => p.E(0, 2.8, 6.2), ALLY, { stroke: 1.9, blur: 7, core: '#c9fff2' });
      glow(g, (p) => p.M(0, -3.6).L(0, 9.4), ALLY, { stroke: 1.5, blur: 5, core: '#c9fff2' });
      glow(g, (p) => p.P([0, -0.4, 3, 2.8, 0, 6, -3, 2.8]), ALLY, { blur: 6, core: '#f2fffb' });
      // 两只巨石拳头 + 青铜腕箍
      for (const s of [-1, 1]) {
        const x = 19.6 * s;
        solid(g, (p) => p.R(x - 6.4, 6.4, 12.8, 3.6, 1.2), C.copper, { hi: 0.45, bevel: 0.8, lw: 1.6 });
        solid(g, (p) => p.P([x - 8.6, 12, x - 4.6, 9.4, x + 4.6, 9.4, x + 9.4, 13, x + 9.4, 21, x + 4.6, 25.4, x - 4.6, 25.4, x - 9.4, 20.6]), stL, { hi: 0.45, lo: 0.5, bevel: 1.4, lw: 2.1 });
        line(g, (p) => p.M(x - 6, 15.4).L(x + 6, 15.4).M(x - 6.4, 19.6).L(x + 6.4, 19.6).M(x - 0.6, 10).L(x - 0.6, 15.2), rgba('#34302c', 0.85), 1.1);
      }
      if (col !== ALLY) spark(g, 0, -27, 3.8, lite(col, 0.4));
    },
    // ---------- 混沌流：近黑的核、品红的边、亮芯（CH_*） ----------
    // 黑洞：一个圆洞，外圈品红的光环，里面三道往里卷的螺旋亮线，右上一颗正被吸进去的星屑
    blackhole(g) {
      glow(g, (p) => p.E(0, 0, 21), CH.rim, { stroke: 4.4, blur: 9, core: CH.rim });
      solid(g, (p) => p.E(0, 0, 19), CH.core, { hi: 0.12, lo: 0.2, bevel: 1.2, lw: 2.2 });
      for (let k = 0; k < 3; k++) {
        const a0 = (k / 3) * TAU;
        glow(g, (p) => { for (let i = 0; i <= 14; i++) { const t = i / 14, a = a0 + t * 2.6, r = 17 - t * 13; p[i ? 'L' : 'M'](Math.cos(a) * r, Math.sin(a) * r); } }, CH.rim, { stroke: 1.5, blur: 3, core: CH.hi });
      }
      glow(g, (p) => p.E(0, 0, 21), CH.hi, { stroke: 1.1, blur: 0, core: CH.hi });
      spark(g, 17, -17, 4.6, CH.hi);
    },
    // 黑旋风：上宽下窄的漏斗（三层卷起的环），底下一点近黑的核，两侧甩出的尖片
    vortex(g) {
      for (let i = 0; i < 4; i++) {
        const y = -18 + i * 10, rx = 20 - i * 4.6, ry = 4.6 - i * 0.7;
        solid(g, (p) => p.E(i % 2 ? 1.5 : -1.5, y, rx, ry).E(i % 2 ? 1.5 : -1.5, y + 0.8, rx - 3.2, Math.max(1, ry - 2)), i === 0 ? CH.hi : CH.rim, { rule: 'evenodd', hi: 0.5, lo: 0.4, bevel: 0.8, lw: 1.8 });
      }
      glow(g, (p) => p.E(0, 21, 4.4, 2.2), CH.rim, { blur: 6, core: CH.core });
      solid(g, (p) => p.P([20, -4, 27, -9, 23, -2]).P([-20, 6, -27, 2, -23, 9]), CH.hi, { hi: 0.6, lo: 0.3, bevel: 0, lw: 1.3 });
    },
    // 黑焰：一团火焰剪影，填近黑，外描一道品红硬边，焰尖一点亮芯
    blackflame(g) {
      const flame = (p, k, dx, dy) => p.M(dx, dy - 26 * k).C(dx + 10 * k, dy - 12 * k, dx + 17 * k, dy - 2 * k, dx + 13 * k, dy + 10 * k).C(dx + 9 * k, dy + 21 * k, dx - 9 * k, dy + 21 * k, dx - 13 * k, dy + 10 * k)
        .C(dx - 17 * k, dy, dx - 7 * k, dy - 4 * k, dx - 6 * k, dy - 13 * k).C(dx - 3 * k, dy - 9 * k, dx - 2 * k, dy - 18 * k, dx, dy - 26 * k).Z();
      glow(g, (p) => flame(p, 1, 0, 2), CH.rim, { blur: 9, core: CH.rim });
      solid(g, (p) => flame(p, 0.92, 0, 2.6), CH.core, { hi: 0.18, lo: 0.2, bevel: 1, lw: 2.2 });
      glow(g, (p) => flame(p, 0.5, 0.6, 7), CH.rim, { stroke: 1.6, blur: 3, core: CH.rim });
      spark(g, 0, -22, 4.4, CH.hi);
    },
    // ---------- 第一批新技能（skill-expand） ----------
    // 冰脊：一排从地面斜着刺出来的冰棱，由近到远越来越高
    frostline(g, col) {
      line(g, (p) => p.M(-27, 24).L(27, 12), rgba(dark(col, 0.35), 0.9), 2.4);
      for (let i = 0; i < 4; i++) {
        const x = -19 + i * 13, y = 23 - i * 3, h = 15 + i * 6, w = 4.6 + i * 0.8;
        const spike = (p) => p.P([x - w, y, x + 1.6, y - h, x + w, y - 1.2, x + 1, y + 1.2]);
        if (i >= 2) glow(g, spike, col, { blur: 7, core: col });
        solid(g, spike, lite(col, 0.25 + i * 0.12), { hi: 0.7, lo: 0.3, lw: 1.9, bevel: 1.1 });
        line(g, (p) => p.M(x + 1.6, y - h).L(x + 0.6, y - 1), rgba('#ffffff', 0.6), 1.1);
      }
      spark(g, 21, -15, 5, '#ffffff');
    },
    // 坠凌：三根斜着落下的冰凌，带下坠的细线，地上溅起两片冰碴
    icefall(g, col) {
      const m = rot(24, 1, 0, 0);
      const cone = (x, y, h, w) => (p) => p.P([x - w, y - h, x + w, y - h, x, y]);
      for (const [x, y, h, w, k] of [[-13, 6, 20, 5, 0.35], [3, 16, 24, 5.8, 0.6], [15, -2, 17, 4.6, 0.4]]) {
        line(g, (p) => p.M(x, y - h - 3).L(x, y - h - 11), rgba(lite(col, 0.4), 0.75), 1.6, m);
        if (k > 0.5) glow(g, cone(x, y, h, w), col, { m, blur: 7, core: col });
        solid(g, cone(x, y, h, w), lite(col, k), { m, hi: 0.7, lo: 0.3, lw: 1.9, bevel: 1 });
        line(g, (p) => p.M(x - w * 0.4, y - h + 1).L(x, y - 2), rgba('#ffffff', 0.55), 1, m);
      }
      solid(g, (p) => p.P([-8, 26, -3, 20, 1, 26]).P([11, 26, 15, 21, 18, 27]), lite(col, 0.4), { hi: 0.6, lw: 1.3, bevel: 0.7 });
      line(g, (p) => p.M(-22, 28).L(24, 28), rgba(dark(col, 0.3), 0.8), 1.8);
    },
    // 迸电：中间一点小亮芯，六道折线电弧往外放射，没有圆盘
    discharge(g, col) {
      for (let i = 0; i < 6; i++) {
        const m = rot(i * 60 + 10, 1, 0, 0);
        const zz = (p) => p.M(0, -5).L(3, -11).L(-2, -15).L(2.6, -21).L(-1, -26);
        glow(g, zz, col, { m, stroke: i % 2 ? 1.6 : 2.2, blur: 5, core: '#fffbe0' });
      }
      solid(g, (p) => p.E(0, 0, 5), lite(col, 0.5), { hi: 0.7, lo: 0.2, lw: 1.8, bevel: 1 });
      spark(g, 0, 0, 6.4, '#ffffff');
    },
    // 引雷：左下的手心一点，一道双股折线牵到右上被缠住的目标
    tether(g, col) {
      const zz = (p) => p.M(-18, 18).L(-9, 9).L(-12, 3).L(-2, -2).L(-4, -8).L(7, -12).L(5, -17).L(14, -19);
      glow(g, zz, col, { stroke: 2.6, blur: 7, core: '#fffbe0' });
      line(g, (p) => p.M(-17, 15).L(-7, 6).L(-9, 1).L(1, -5).L(-1, -10).L(10, -15), rgba(lite(col, 0.5), 0.8), 1.2);
      solid(g, (p) => p.E(18, -21, 6.4).E(18, -21, 3.2), dark(col, 0.25), { rule: 'evenodd', hi: 0.5, lw: 1.8, bevel: 1 });
      solid(g, (p) => p.E(-20, 20, 4.6), lite(col, 0.45), { hi: 0.7, lw: 1.8, bevel: 1 });
      spark(g, 15, -19, 4.4, '#ffffff');
    },
    // 散钉：五枚铁钉从左下扇形飞向右上，尾后各一道短速度线
    // 神射（普通左轮，class-wpn-fix）：左下一把左轮，一道笔直的细弹道穿过右上的准星圈，准星中心一记暴击星芒
    deadeye(g, col) {
      const tx = 14, ty = -14;
      line(g, (p) => p.E(tx, ty, 9.5), rgba(lite(col, 0.2), 0.9), 1.5);
      line(g, (p) => p.M(tx, ty - 14).L(tx, ty - 6).M(tx, ty + 6).L(tx, ty + 14).M(tx - 14, ty).L(tx - 6, ty).M(tx + 6, ty).L(tx + 14, ty), lite(col, 0.3), 1.3);
      glow(g, (p) => p.M(-9, 9).L(27, -27), col, { stroke: 1.8, blur: 5, core: lite(col, 0.6) });
      const m = rot(45, 0.82, -15, 15);
      solid(g, (p) => p.R(-2.4, -20, 4.8, 15, 1), '#2e2628', { m, hi: 0.35, lw: 2.2 });
      solid(g, (p) => p.R(-6, -6, 12, 9, 2.4), '#3a2e2a', { m, hi: 0.4, lw: 2.2 });
      solid(g, (p) => p.M(-3.6, 3).L(2.4, 3).L(7, 16).Q(3.4, 18.4, 0.6, 16.6).Z(), '#5a3a22', { m, bevel: 1.1, lw: 2.2 });
      glow(g, (p) => p.E(-8, 8, 3.2), '#ffb050', { blur: 6, core: '#fff0c8' });
      spark(g, tx, ty, 6.4, '#ffffff');
    },
    // 霜结（普通冰弓，class-wpn-fix）：三枚冰晶钉在三处，各自脚下一圈收拢的细边，之间连着淡蓝的冰链
    frostbind(g, col) {
      const P3 = [[-15, 12], [15, 10], [0, -16]];
      for (let i = 0; i < 3; i++) {
        const [x0, y0] = P3[i], [x1, y1] = P3[(i + 1) % 3];
        line(g, (p) => p.M(x0, y0 - 6).L(x1, y1 - 6), rgba(lite(col, 0.3), 0.85), 1.3, null, [2.6, 2]);
      }
      for (const [x, y] of P3) {
        line(g, (p) => p.E(x, y + 5, 8, 3.2), rgba(col, 0.85), 1.3, null, [2.2, 1.8]);
        glow(g, (p) => p.P([x, y - 15, x + 4, y - 6, x, y + 3, x - 4, y - 6]), '#4aa8e8', { blur: 6, core: rgba('#dff4ff', 0.9) });
        solid(g, (p) => p.P([x, y - 13, x + 2.6, y - 6, x, y + 1, x - 2.6, y - 6]), lite(col, 0.45), { hi: 0.7, lo: 0.3, lw: 1.3, bevel: 0.7 });
      }
      spark(g, 0, -16, 5, '#ffffff');
    },
    nails(g, col) {
      for (let i = 0; i < 5; i++) {
        const m = rot(18 + i * 13.5, 1.08, -17, 19);
        line(g, (p) => p.M(0, -2).L(0, -9), rgba(lite(col, 0.3), 0.6), 1.4, m);
        if (i === 2) glow(g, (p) => p.P([-2, -14, 2, -14, 1.3, -32, 0, -39, -1.3, -32]), col, { m, blur: 6, core: lite(col, 0.4) });
        solid(g, (p) => p.P([-2, -14, 2, -14, 1.3, -32, 0, -39, -1.3, -32]), i === 2 ? lite(col, 0.45) : lite(col, 0.15), { m, hi: 0.65, lo: 0.35, lw: 1.7, bevel: 0.9 });
        solid(g, (p) => p.R(-3.8, -15.6, 7.6, 3, 0.7), dark(col, 0.2), { m, hi: 0.45, lw: 1.4, bevel: 0.7 });
      }
      spark(g, 18, -20, 4.6, '#ffffff');
    },
    // ---------- 装填（imbue，2026-11-25）：左边一颗子弹、右边一支箭，斜朝右上，元素「装」在弹头 / 箭头上（三颗共用底子，记号各不相同）----------
    // ---------- 反冲弹（class-d2b1）：弹头斜朝右上 ----------
    _imbBase(g, col) {
      const mb = rot(45, 1.05, -10, 8), ma = rot(45, 1.05, 9, -6);
      // 子弹：铁色弹头 + 铜壳
      solid(g, (p) => p.M(-4.2, 12).L(-4.2, -2).Q(-4.2, -11, 0, -14).Q(4.2, -11, 4.2, -2).L(4.2, 12).Z(), '#6a5c56', { m: mb, hi: 0.4, lo: 0.5, lw: 1.9 });
      solid(g, (p) => p.R(-5, 9.5, 10, 3.6, 1), C.copper, { m: mb, bevel: 0.9, lw: 1.5 });
      // 箭：细杆 + 尾羽 + 箭头
      line(g, (p) => p.M(0, 18).L(0, -8), C.wood || '#8a6a48', 2.2, ma);
      solid(g, (p) => p.P([0, 18, -4, 22, -4, 15, 0, 12]).P([0, 18, 4, 22, 4, 15, 0, 12]), '#c8c0b0', { m: ma, hi: 0.5, lw: 1.2, bevel: 0.5 });
      solid(g, (p) => p.P([-4, -6, 0, -18, 4, -6, 0, -8]), C.iron, { m: ma, hi: 0.55, lo: 0.4, lw: 1.6, bevel: 0.8 });
      return { mb, ma };
    },
    // 铁水装填：两个尖上都裹着发红的铁水，往下挂着滴
    molten(g, col) {
      const { mb, ma } = SKILL_DRAW._imbBase(g, col);
      glow(g, (p) => p.M(-3.4, -4).Q(0, -14, 3.4, -4).Q(0, -7, -3.4, -4).Z(), col, { m: mb, blur: 6, core: lite(col, 0.5) });
      glow(g, (p) => p.P([-3, -7, 0, -16, 3, -7, 0, -9]), col, { m: ma, blur: 6, core: lite(col, 0.5) });
      const drop = (x, y, k) => (p) => p.M(x, y - 5 * k).C(x + 3.4 * k, y - 0.4 * k, x + 3.4 * k, y + 3 * k, x, y + 4.4 * k).C(x - 3.4 * k, y + 3 * k, x - 3.4 * k, y - 0.4 * k, x, y - 5 * k).Z();
      solid(g, drop(-3, 13, 1.1), dark(col, 0.1), { hi: 0.6, lo: 0.3, lw: 1.5, bevel: 0.7 });
      solid(g, drop(17, 4, 0.9), dark(col, 0.1), { hi: 0.6, lo: 0.3, lw: 1.4, bevel: 0.6 });
      spark(g, -2, -12, 4, '#ffd8a0');
    },
    // 雷楔装填：箭头上钉着一枚蓝紫小楔，楔子和子弹头之间拉一道折线电弧
    wedge(g, col) {
      const { mb, ma } = SKILL_DRAW._imbBase(g, col);
      solid(g, (p) => p.P([-2, -10, 2, -10, 0, -22]), lite(col, 0.2), { m: ma, hi: 0.7, lo: 0.3, lw: 1.4, bevel: 0.6 });
      solid(g, (p) => p.P([-1.6, -6, 1.6, -6, 0, -16]), lite(col, 0.2), { m: mb, hi: 0.7, lo: 0.3, lw: 1.3, bevel: 0.6 });
      glow(g, (p) => p.M(-6, -10).L(-1, -14).L(-3, -18).L(4, -20).L(2, -24).L(9, -25), col, { stroke: 1.6, blur: 5, core: lite(col, 0.6) });
      spark(g, 18, -20, 4.4, '#ffffff');
    },
    // 霜霰装填：两个尖后头各迸出几道淡青的冰屑
    rime(g, col) {
      const { mb, ma } = SKILL_DRAW._imbBase(g, col);
      for (const [m, l] of [[mb, 11], [ma, 13]]) {
        for (const a of [-24, 0, 24]) {
          glow(g, (p) => p.P([-1.4, -13, 0, -13 - l * (a ? 0.75 : 1), 1.4, -13]), col, { m: rot(45 + a, 1.05, m === mb ? -10 : 9, m === mb ? 8 : -6), blur: 4, core: lite(col, 0.55) });
        }
      }
      solid(g, (p) => p.P([-22, 24, -18, 18, -14, 24]).P([20, 26, 24, 21, 27, 27]), lite(col, 0.35), { hi: 0.6, lw: 1.2, bevel: 0.6 });
    },
    // 反冲弹：粗弹头加一道往后指的弧形箭头
    recoil(g, col) {
      const m = rot(45, 1.25, 5, -5);
      solid(g, (p) => p.M(-6.4, 10).L(-6.4, -4).Q(-6.4, -15, 0, -19).Q(6.4, -15, 6.4, -4).L(6.4, 10).Z(), '#9a8a74', { m, hi: 0.45, lo: 0.5, lw: 2.1 });
      solid(g, (p) => p.R(-7.2, 7, 14.4, 4.6, 1.2), C.copper, { m, bevel: 1, lw: 1.7 });
      line(g, (p) => p.M(-6.4, -2).L(6.4, -2), dark('#9a8a74', 0.45), 1.1, m);
      glow(g, (p) => p.M(4, 22).Q(-16, 22, -19, 4), col, { stroke: 2.4, blur: 5, core: lite(col, 0.5) });
      solid(g, (p) => p.P([-24, 7, -19, -3, -14, 7]), lite(col, 0.2), { hi: 0.6, lw: 1.6, bevel: 0.7 });
    },
    // 放血：交叉的两道刃痕（钢色，边上带一点血色），下面挂两滴暗红
    rend(g, col) {
      const steel = mix(C.steel, col, 0.25);
      const cut = (p) => p.M(-23, -19).Q(-7, 3, 22, 17).Q(1, -8, -23, -19).Z();
      const cut2 = (p) => p.M(21, -21).Q(-1, -9, -22, 16).Q(6, 2, 21, -21).Z();
      glow(g, cut, col, { blur: 7, core: lite(col, 0.3) });
      solid(g, cut, lite(steel, 0.35), { hi: 0.7, lo: 0.25, lw: 1.9, bevel: 0.9 });
      glow(g, cut2, col, { blur: 7, core: lite(col, 0.3) });
      solid(g, cut2, lite(steel, 0.5), { hi: 0.75, lo: 0.25, lw: 1.9, bevel: 0.9 });
      const drop = (x, y, k) => (p) => p.M(x, y - 5 * k).C(x + 3.2 * k, y - 0.6 * k, x + 3.4 * k, y + 1.8 * k, x + 2.2 * k, y + 3.2 * k).C(x + 1 * k, y + 4.4 * k, x - 1 * k, y + 4.4 * k, x - 2.2 * k, y + 3.2 * k).C(x - 3.4 * k, y + 1.8 * k, x - 3.2 * k, y - 0.6 * k, x, y - 5 * k).Z();
      solid(g, drop(-6, 21, 1.3), col, { hi: 0.5, lo: 0.3, lw: 1.7, bevel: 0.8 });
      solid(g, drop(6, 25, 0.95), dark(col, 0.2), { hi: 0.5, lo: 0.3, lw: 1.5, bevel: 0.7 });
    },
    // ---------- class-d2b2（画完整体放大一点，和别的技能图标一样占满；spark 不吃变换，坐标手动乘）----------
    // 绊雷：地上的三脚铁雷，中间一点红灯；脚下一道断续的触发圈
    snare(g, col) {
      g.save();
      g.scale(1.3, 1.3);
      line(g, (p) => p.E(0, 12, 22, 8), rgba(lite(col, 0.15), 0.8), 1.5, null, [3.2, 2.8]);
      for (const [x1, y1] of [[-17, 19], [17, 19], [0, 23]]) tube(g, (p) => p.M(0, 6).L(x1, y1), C.ironD, 3);
      solid(g, (p) => p.M(-13, 8).Q(-13, -9, 0, -10).Q(13, -9, 13, 8).Z(), '#5a524a', { hi: 0.45, lo: 0.5, lw: 2 });
      solid(g, (p) => p.R(-15, 6, 30, 4.6, 1.4), C.iron, { bevel: 1, lw: 1.7 });
      for (const x of [-7, 0, 7]) line(g, (p) => p.M(x, -6).L(x * 1.3, 6), dark('#5a524a', 0.4), 1.1);
      glow(g, (p) => p.E(0, -9, 3.4), '#ff3a20', { blur: 8, core: '#ffd0a0' });
      g.restore();
      spark(g, 6.5, -18, 4.4, '#ffe0c0');
    },
    // 索命印（hunter-kit）：一枚斜插下来的细钉，钉尖落在三段断开的环正中，钉尾一缕淡金绿的光
    deathmark(g, col) {
      g.save();
      g.scale(1.25, 1.25);
      for (const [a0, a1] of [[0.35, 1.75], [2.45, 3.85], [4.55, 5.95]]) line(g, (p) => p.M(Math.cos(a0) * 15, 10 + Math.sin(a0) * 6).Q(Math.cos((a0 + a1) / 2) * 17, 10 + Math.sin((a0 + a1) / 2) * 7, Math.cos(a1) * 15, 10 + Math.sin(a1) * 6), rgba(lite(col, 0.2), 0.95), 2.2);
      const m = rot(-28, 1, 2, -4);
      line(g, (p) => p.M(0, -24).L(0, -12), rgba(lite(col, 0.45), 0.7), 2.4, m, [3, 2.4]);
      tube(g, (p) => p.M(0, -12).L(0, 8), C.ironD, 3.2, { m });
      solid(g, (p) => p.P([-3.2, 6, 3.2, 6, 0, 16]), C.iron, { m, bevel: 0.5, lw: 1.3 });
      solid(g, (p) => p.R(-5, -14, 10, 3.4, 1), dark(col, 0.25), { m, bevel: 0.6, lw: 1.2 });
      glow(g, (p) => p.E(0, 10, 3.2), col, { blur: 7, core: lite(col, 0.6) });
      g.restore();
    },
    // 烬甲（brace-buff）：一块护胸甲（上宽下收、中间一道脊），甲片缝里透出暖光，外面绕着一圈余烬碎片
    brace(g, col) {
      g.save();
      g.scale(1.1, 1.1);
      const plate = (p) => p.M(-17, -16).Q(0, -22, 17, -16).L(15, 4).Q(10, 18, 0, 24).Q(-10, 18, -15, 4).Z();
      glow(g, plate, col, { blur: 8, core: lite(col, 0.4) });
      solid(g, plate, mix(C.steel, '#3a2418', 0.35), { hi: 0.65, lo: 0.35, lw: 1.9, bevel: 0.9 });
      line(g, (p) => p.M(0, -19).L(0, 22), rgba(dark(col, 0.2), 0.8), 1.6);
      for (const y of [-6, 4, 13]) glow(g, (p) => p.M(-12 + Math.abs(y) * 0.2, y).Q(0, y + 3, 12 - Math.abs(y) * 0.2, y), col, { stroke: 1.6, blur: 4, core: lite(col, 0.5) });
      g.restore();
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.4, r = 28 + (i % 2) * 3;
        const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.85;
        solid(g, (p) => p.M(x - 2.6, y).L(x, y - 2.8).L(x + 2.8, y + 0.4).L(x + 0.4, y + 2.8).Z(), mix(col, '#5a1a08', 0.35), { hi: 0.5, lo: 0.4, lw: 1.1, bevel: 0.5 });
      }
      spark(g, 22, -20, 4, '#ffe0b0');
    },
    // 燎地（scorch-wave）：左下一柄砸进地里的锤头，一道锯齿状的熔缝从锤下往右上裂开（越远越细），缝边翘起几块暗岩，尽头窜起几根火舌
    scorch(g, col) {
      g.save();
      g.scale(1.1, 1.1);
      const crack = [[-12, 17], [-6, 12], [-3, 14], [3, 6], [8, 8], [13, 0], [17, 1], [22, -8]];
      const path = (p) => {
        p.M(crack[0][0], crack[0][1]);
        for (let i = 1; i < crack.length; i++) p.L(crack[i][0], crack[i][1]);
      };
      line(g, path, rgba(dark(col, 0.75), 0.9), 5.2);
      glow(g, path, col, { stroke: 2.6, blur: 6, core: lite(col, 0.45) });
      line(g, (p) => p.M(3, 6).L(1, 0), rgba(col, 0.9), 1.3);
      line(g, (p) => p.M(13, 0).L(16, 5), rgba(col, 0.9), 1.2);
      const rock = (x, y, r, k) => (p) => p.M(x - r, y + r * 0.3).L(x - r * 0.4, y - r * k).L(x + r * 0.7, y - r * 0.5 * k).L(x + r, y + r * 0.4).Z();
      for (const [x, y, r, k] of [[-4, 19, 3.6, 1.1], [7, 12, 3, 1], [1, 3, 2.8, 1.3], [18, 6, 2.4, 1]]) solid(g, rock(x, y, r, k), mix('#5e4a52', col, 0.15), { hi: 0.6, lo: 0.4, lw: 1.3, bevel: 0.6 });
      const tongue = (x, y, h, w) => (p) => p.M(x, y - h).C(x + w, y - h * 0.5, x + w * 0.9, y, x, y + 1).C(x - w * 0.9, y, x - w, y - h * 0.5, x, y - h).Z();
      for (const [x, y, h, w] of [[19, -6, 11, 3.6], [25, -9, 14, 4], [29, -6, 9, 3.2]]) {
        glow(g, tongue(x, y, h, w), col, { blur: 6, core: lite(col, 0.4) });
        solid(g, tongue(x, y, h, w), mix(col, '#ff6a2a', 0.3), { hi: 0.6, lo: 0.3, lw: 1.3, bevel: 0.5 });
      }
      const m = rot(-28, 1, -18, 6);
      tube(g, (p) => p.M(0, -2).L(0, -26), C.wood, 3.4, { m });
      solid(g, (p) => p.R(-8, -2, 16, 9, 1.5), lite(C.steel, 0.05), { m, hi: 0.7, lo: 0.3, lw: 1.9, bevel: 0.9 });
      solid(g, (p) => p.R(-8.5, 2, 17, 2.2, 0.6), C.gold, { m, bevel: 0.6, lw: 1.2 });
      g.restore();
      spark(g, 30, -22, 4, '#ffe0b0');
    },
    // 心火：胸口的一团火（左下），一道火线往右边一把竖着的兵器上引，刃上缠着火
    heartfire(g, col) {
      g.save();
      g.scale(1.1, 1.1);
      const fx = -12, fy = 12;
      glow(g, (p) => p.M(fx + 4, fy - 4).C(fx + 12, fy - 12, fx + 10, fy - 22, fx + 18, fy - 26), col, { stroke: 2.4, blur: 5, core: lite(col, 0.5) });
      solid(g, (p) => p.M(10, -26).L(14, -22).L(14, 16).L(10, 16).L(6, 16).L(6, -22).Z(), lite(C.steel, 0.1), { hi: 0.7, lo: 0.3, lw: 1.9, bevel: 0.9 });
      solid(g, (p) => p.R(3, 15, 14, 3.2, 1), C.gold, { bevel: 0.8, lw: 1.5 });
      tube(g, (p) => p.M(10, 19).L(10, 27), C.leatherD, 3.2);
      glow(g, (p) => p.M(14, 10).Q(18, 2, 14, -6).Q(18, -14, 14, -22), col, { stroke: 1.8, blur: 5, core: lite(col, 0.5) });
      const fl = (p) => p.M(fx, fy - 13).C(fx + 8, fy - 5, fx + 8, fy + 4, fx, fy + 7).C(fx - 8, fy + 4, fx - 8, fy - 5, fx, fy - 13).Z();
      glow(g, fl, col, { blur: 9, core: lite(col, 0.4) });
      solid(g, fl, mix(col, '#7a1e0a', 0.25), { hi: 0.55, lo: 0.35, lw: 1.8, bevel: 0.8 });
      glow(g, (p) => p.M(fx, fy - 5).C(fx + 3.4, fy - 1, fx + 3, fy + 3, fx, fy + 4).C(fx - 3, fy + 3, fx - 3.4, fy - 1, fx, fy - 5).Z(), '#ffd27a', { blur: 4, core: '#fff1c8' });
      g.restore();
    },
    // 跳射：一张弓（右上），后面一道往回跳的弧线（左下）
    leapshot(g, col) {
      g.save();
      g.scale(1.25, 1.25);
      line(g, (p) => p.M(4, 6).Q(-12, -14, -24, 12), rgba(lite(col, 0.25), 0.9), 2.6, null, [3.6, 2.6]);
      solid(g, (p) => p.P([-25, 15, -21.5, 6, -18, 14]), lite(col, 0.2), { hi: 0.6, lw: 1.5, bevel: 0.6 });
      const m = rot(35, 1, 9, -5);
      tube(g, (p) => p.M(-4, -20).Q(11, 0, -4, 20), C.wood, 4.4, { m });
      line(g, (p) => p.M(-4, -20).L(-4, 20), rgba('#e8e0cc', 0.9), 1.3, m);
      arrowAt(g, rot(125, 1.05, 12, -6), col, {});
      g.restore();
    },
  };

  // =====================================================================
  // 武器技：按武器类型画（技能 id 由数据决定，图标跟着 G.BASES.weapon[i].wskill 找到类型）
  // =====================================================================
  const WSKILL_COLOR = {
    blade: '#f0e2c4', staff: '#c79bff', wand: '#9fd0ff', daggers: '#b58cff', hammer: '#e8b070', bow: '#a8e08a', katana: '#ff9a7a', banner: ALLY,
    gatling: '#ffb36a', flamer: '#ff6a2c', revolver: '#ffcf7a', huntbow: '#bfe8a0', eagle: '#e8f4ff', runebow: '#c9a6ff', emberbow: '#9fd8ff', lantern: '#ffb347',
  };
  // 一支箭（尖朝 -y，长约 30）：箭杆、箭羽、箭镞；col 是箭镞 / 光的颜色
  function arrowAt(g, m, col, o) {
    o = o || {};
    if (o.trail) line(g, (p) => p.M(0, 10).L(0, 10 + o.trail), rgba(lite(col, 0.4), 0.6), 1.5, m);
    tube(g, (p) => p.M(0, 11).L(0, -9), o.shaft || C.woodD, 1.5, { m });
    solid(g, (p) => p.M(0, 8).L(-3, 12).L(-3, 14).L(0, 11.4).L(3, 14).L(3, 12).Z(), o.fletch || C.bone, { m, bevel: 0, lw: 1.1 });
    glow(g, (p) => p.P([0, -16, 3, -8, 0, -9.6, -3, -8]), col, { m, blur: o.blur || 5, core: lite(col, 0.55) });
    solid(g, (p) => p.P([0, -16, 3, -8, 0, -9.6, -3, -8]), lite(col, 0.35), { m, bevel: 0, lw: 1.2 });
  }
  // 提灯的小灯（点灯 / 借火 / 灯海共用）：六角框 + 罩里的火苗
  function miniLamp(g, x, y, k, col, hot) {
    solid(g, (p) => p.P([x - 5 * k, y - 6 * k, x, y - 10 * k, x + 5 * k, y - 6 * k]), C.gold, { hi: 0.5, bevel: 0.7, lw: 1.4 });
    solid(g, (p) => p.R(x - 5.4 * k, y - 6 * k, 10.8 * k, 13 * k, 1.8 * k), '#d08a3a', { hi: 0.45, lo: 0.4, bevel: 0.8, lw: 1.6 });
    glow(g, (p) => p.M(x, y - 3 * k).C(x + 2.6 * k, y, x + 2 * k, y + 4 * k, x, y + 4.4 * k).C(x - 2 * k, y + 4 * k, x - 2.6 * k, y, x, y - 3 * k).Z(), col, { blur: hot ? 8 : 5, core: '#fff1c8' });
    solid(g, (p) => p.R(x - 6 * k, y + 6 * k, 12 * k, 2.4 * k, 0.6), C.gold, { bevel: 0.6, lw: 1.3 });
  }
  const WSKILL_DRAW = {
    // 借火：中间一盏灯，火往两边借出去（两道火舌）；两边各一个骷髅剪影的头顶被点亮
    lantern(g, col) {
      for (const sx of [-1, 1]) {
        glow(g, (p) => p.M(0, -2).Q(sx * 10, -16, sx * 19, -10).Q(sx * 12, -9, sx * 2, 4).Z(), col, { blur: 6, core: rgba(lite(col, 0.4), 0.8) });
        solid(g, (p) => p.E(sx * 19, 6, 5.6, 6).R(sx * 19 - 3.4, 9, 6.8, 6, 1.4), C.boneD, { hi: 0.4, lo: 0.5, bevel: 0.8, lw: 1.6 });
        glow(g, (p) => p.E(sx * 19, -3.6, 2.4), col, { blur: 5, core: '#fff1c8' });
      }
      miniLamp(g, 0, 8, 1.3, col, true);
    },
    // 熔光炮台：左下、右下各一座矮炮台，两道细射线斜着朝上方交汇，交汇处一小团光（外焰橙红、芯偏暖，不发白）
    gatling(g, col) {
      const tx = 0, ty = -21;
      for (const sx of [-1, 1]) {
        const bx = sx * 16, by = 17, mx = bx + sx * -4.6, my = by - 12;
        glow(g, (p) => p.M(mx - 2.4, my).L(tx - 1.6, ty).L(tx + 1.6, ty).L(mx + 2.4, my).Z(), '#ff6a2c', { blur: 7, core: rgba('#ff7a2c', 0.7) });
        solid(g, (p) => p.M(mx - 0.7, my).L(tx - 0.5, ty).L(tx + 0.5, ty).L(mx + 0.7, my).Z(), lite(col, 0.45), { hi: 0, lo: 0, lw: 0, bevel: 0 });
        solid(g, (p) => p.R(-3, -13, 6, 13, 1.6), C.ironD, { m: rot(-sx * 21, 1, bx, by), bevel: 1, lw: 1.4 });
        solid(g, (p) => p.M(bx - 9, by + 9).L(bx - 6, by - 1).L(bx + 6, by - 1).L(bx + 9, by + 9).Z(), '#5a4636', { hi: 0.35, lo: 0.5, bevel: 1, lw: 1.6 });
        glow(g, (p) => p.E(mx, my, 2.6), col, { blur: 5, core: lite(col, 0.5) });
      }
      glow(g, (p) => p.M(-10, 1).L(-6, -4).L(-9, -9).L(-4, -14).L(-5, -19), C.light, { stroke: 1.2, blur: 4, core: '#ffe9a8' });
      glow(g, (p) => p.E(tx, ty, 6.5), col, { blur: 10, core: lite(col, 0.55) });
      spark(g, tx, ty, 5, '#fff3d0');
    },
    // 焚天炎爆：中心一团白热，一圈往外翻卷的火浪，地上一圈烧红的焦痕
    flamer(g, col) {
      const ky = 0.5;
      glow(g, (p) => p.E(0, 6, 26, 26 * ky), '#7a2008', { stroke: 4, blur: 8, core: rgba('#c2401a', 0.8) });
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + 0.3, x = Math.cos(a) * 19, y = 6 + Math.sin(a) * 19 * ky, k = 0.8 + (i % 3) * 0.15;
        const tr = (p) => p.M(x - 4 * k, y + 2).C(x - 5 * k, y - 6 * k, x - 1, y - 9 * k, x + 1 * k, y - 15 * k).C(x + 2, y - 9 * k, x + 5 * k, y - 6 * k, x + 4 * k, y + 2).Z();
        glow(g, tr, col, { blur: 5, core: rgba(lite(col, 0.3), 0.85) });
        solid(g, tr, lite(col, 0.35), { hi: 0.7, lo: 0.2, lw: 1.3, bevel: 0 });
      }
      glow(g, (p) => p.E(0, 4, 9, 8), '#ffd08a', { blur: 12, core: '#fff4dc' });
      spark(g, 0, 2, 9, '#ffffff');
    },
    // 万矢：一支箭在中间裂成五支追踪箭，各自拐着弯扑向右上
    huntbow(g, col) {
      line(g, (p) => p.M(-24, 24).L(-10, 10), rgba(lite(col, 0.4), 0.7), 2, null);
      glow(g, (p) => p.E(-9, 9, 4), col, { blur: 8, core: '#ffffff' });
      const ends = [[-2, -26, -0.5], [10, -22, -0.2], [20, -14, 0.1], [24, -2, 0.35], [22, 10, 0.6]];
      for (const [x, y, b] of ends) {
        const mx = (-9 + x) / 2 + b * 10, my = (9 + y) / 2 - (1 - b) * 4;
        line(g, (p) => p.M(-9, 9).Q(mx, my, x, y), rgba(lite(col, 0.3), 0.8), 1.4);
        const ang = (Math.atan2(y - my, x - mx) * 180) / Math.PI + 90;
        glow(g, (p) => p.P([0, -5, 2.4, 1.5, 0, 0.4, -2.4, 1.5]), col, { m: rot(ang, 1, x, y), blur: 4, core: lite(col, 0.6) });
      }
      spark(g, -9, 9, 5, '#ffffff');
    },
    // 一矢穿心：一支箭笔直贯穿三个靶心，箭尖一记暴击星芒
    eagle(g, col) {
      const m = rot(45, 1.25, 0, 0);
      for (const [x, y, r] of [[-12, 12, 6], [0, 0, 6.6], [12, -12, 7.2]]) {
        solid(g, (p) => p.E(x, y, r), '#5a3a2a', { hi: 0.3, lw: 1.5, bevel: 0.8 });
        line(g, (p) => p.E(x, y, r * 0.55), rgba('#e8d8c0', 0.7), 1.2);
      }
      line(g, (p) => p.M(-28, 28).L(-14, 14), rgba(lite(col, 0.4), 0.8), 2);
      glow(g, (p) => p.M(-1.2, 22).L(-1.2, -16).L(1.2, -16).L(1.2, 22).Z(), col, { m, blur: 6, core: lite(col, 0.3) });
      arrowAt(g, m, col, { shaft: '#d8d0c0' });
      spark(g, 15, -15, 8, '#ffffff');
      glow(g, (p) => p.E(0, 0, 2.2), '#ffd75e', { blur: 5, core: '#fff6d0' });
    },
    // 元素满溢：中间一枚箭镞，火、冰、雷三团元素绕着它转，拖着三色的弧
    runebow(g) {
      const E = [['#ff7a2c', -90], ['#86d8ff', 30], ['#ffe45e', 150]];
      for (const [c, a0] of E) {
        const a = (a0 * Math.PI) / 180;
        line(g, (p) => { for (let k = 0; k <= 10; k++) { const b = a - 1.6 + (k / 10) * 1.6; p[k ? 'L' : 'M'](Math.cos(b) * 18, Math.sin(b) * 18); } return p; }, rgba(c, 0.85), 2.2);
        glow(g, (p) => p.E(Math.cos(a) * 18, Math.sin(a) * 18, 5), c, { blur: 8, core: lite(c, 0.55) });
      }
      const m = rot(45, 1.1, 0, 0);
      glow(g, (p) => p.P([0, -12, 6, 2, 0, -1, -6, 2]), '#c9a6ff', { m, blur: 8, core: '#efe2ff' });
      solid(g, (p) => p.P([0, -12, 6, 2, 0, -1, -6, 2]), '#d8c4ff', { m, hi: 0.7, lw: 1.5, bevel: 0.8 });
      spark(g, 0, -3, 5, '#ffffff');
    },

    // 回锋斩：一记向右上的直刺（穿出去的刃光），外面绕着一道回身横扫的环形刃光
    blade(g, col) {
      const ring = (p, a0, a1, r0, r1) => {
        const N = 22;
        for (let i = 0; i <= N; i++) { const a = a0 + ((a1 - a0) * i) / N; p[i ? 'L' : 'M'](Math.cos(a) * r0, Math.sin(a) * r0); }
        for (let i = N; i >= 0; i--) { const f = i / N, a = a0 + (a1 - a0) * f, r = r1 + (r0 - r1) * (1 - Math.sin(f * Math.PI)) * 0.6; p.L(Math.cos(a) * r, Math.sin(a) * r); }
        return p.Z();
      };
      glow(g, (p) => ring(p, 0.2, 4.9, 26, 20), col, { blur: 7, core: col });
      solid(g, (p) => ring(p, 0.2, 4.9, 26, 20), lite(col, 0.4), { hi: 0.7, lo: 0.3, lw: 1.8, bevel: 1.1 });
      // 回旋方向的箭头尖
      const a = 4.9, x = Math.cos(a) * 23, y = Math.sin(a) * 23;
      solid(g, (p) => p.P([x + 5, y - 4.4, x + 1.4, y + 4.8, x - 3.2, y - 2.6]), lite(col, 0.5), { hi: 0.7, lw: 1.6, bevel: 0.9 });
      const m = rot(45, 1, 0, 0);
      line(g, (p) => p.M(-3.6, 16).L(-3.6, 6).M(3.6, 17).L(3.6, 8).M(0, 20).L(0, 10), rgba(lite(col, 0.5), 0.85), 1.5, m);
      glow(g, (p) => p.P([0, -22, 3.4, -15, 3, 8, -3, 8, -3.4, -15]), col, { m, blur: 8, core: col });
      solid(g, (p) => p.P([0, -22, 3.4, -15, 3, 8, -3, 8, -3.4, -15]), lite(col, 0.65), { m, hi: 0.7, lo: 0.25, lw: 1.9, bevel: 1.1 });
      solid(g, (p) => p.R(-7, 8, 14, 3.4, 1.2).R(-1.8, 11.4, 3.6, 5.6, 1), dark(col, 0.4), { m, hi: 0.4, lw: 1.7, bevel: 0.9 });
      spark(g, 15.5, -15.5, 5.6, '#ffffff');
    },
    // 地脉涌：地面上一圈裂开的光环，环上一根根地脉之刺往上涌
    staff(g, col) {
      const ky = 0.42, cy = 10;
      glow(g, (p) => p.E(0, cy, 24, 24 * ky), col, { stroke: 3.4, blur: 9, core: col });
      line(g, (p) => p.E(0, cy, 16, 16 * ky), rgba(lite(col, 0.5), 0.8), 1.4);
      const spikes = [[-21, 1], [-12, 0.75], [-4, 1.25], [5, 0.85], [13, 1.1], [21, 0.8]];
      for (const [x, k] of spikes) {
        const yb = cy + Math.sqrt(Math.max(0, 1 - (x / 24) * (x / 24))) * 24 * ky * (x % 2 ? -1 : 1) * 0.5;
        const h = 22 * k;
        solid(g, (p) => p.P([x - 3.4 * k, yb, x - 0.6, yb - h, x + 1, yb - h + 2, x + 3.4 * k, yb]), lite(col, 0.3 + k * 0.15), { hi: 0.7, lo: 0.3, lw: 1.7, bevel: 1 });
      }
      glow(g, (p) => p.E(0, cy, 5.6, 2.6), '#ffffff', { blur: 6, core: '#ffffff' });
      spark(g, -4, cy - 30, 4.4, '#ffffff');
    },
    // 秘弹连射：五颗小秘弹拖着弯曲的尾迹，从左下汇向右上的一个准星
    wand(g, col) {
      const tx = 15, ty = -15;
      glow(g, (p) => p.E(tx, ty, 7.6), col, { stroke: 1.6, blur: 5, core: lite(col, 0.5) });
      line(g, (p) => p.M(tx, ty - 11).L(tx, ty - 6).M(tx, ty + 6).L(tx, ty + 11).M(tx - 11, ty).L(tx - 6, ty).M(tx + 6, ty).L(tx + 11, ty), lite(col, 0.4), 1.4);
      const bolts = [[-24, 6, -0.9], [-18, 18, -0.4], [-6, 24, 0.3], [-14, -4, -1.3], [4, 12, 0.9]];
      bolts.forEach(([x, y, bend], i) => {
        const k = 0.55 + i * 0.1, ex = x + (tx - x) * k, ey = y + (ty - y) * k;
        const mx = (x + ex) / 2 + bend * 6, my = (y + ey) / 2 - bend * 6;
        line(g, (p) => p.M(x, y).Q(mx, my, ex, ey), rgba(lite(col, 0.3), 0.75), 1.8);
        glow(g, (p) => p.E(ex, ey, 3.4), col, { blur: 6, core: lite(col, 0.7) });
      });
      spark(g, tx, ty, 4.4, '#ffffff');
    },
    // 影刺：一道暗色的身影残像（新月形），一柄短刃从它背后斜刺下去，刃尖迸出暴击的星芒
    daggers(g, col) {
      glow(g, (p) => p.M(-6, -25).C(-26, -18, -26, 14, -6, 22).C(-16, 10, -16, -12, -6, -25).Z(), col, { blur: 8, core: mix(col, '#141226', 0.45) });
      solid(g, (p) => p.M(-6, -25).C(-26, -18, -26, 14, -6, 22).C(-16, 10, -16, -12, -6, -25).Z(), mix(col, '#141226', 0.55), { hi: 0.35, lo: 0.4, lw: 1.6, bevel: 0 });
      line(g, (p) => p.M(-24, -9).L(-31, -9).M(-25, 0).L(-32, 0).M(-24, 9).L(-30, 9), rgba(lite(col, 0.3), 0.7), 1.5);
      const m = rot(-145, 1.05, 4, 1);
      glow(g, (p) => p.M(-3, 5).L(-3.4, -9).Q(-2, -18, 1.4, -22).Q(3.6, -14, 3.2, -6).L(3, 5).Z(), col, { m, blur: 7, core: col });
      solid(g, (p) => p.M(-3, 5).L(-3.4, -9).Q(-2, -18, 1.4, -22).Q(3.6, -14, 3.2, -6).L(3, 5).Z(), lite(col, 0.6), { m, hi: 0.7, lo: 0.25, lw: 1.9, bevel: 1.1 });
      solid(g, (p) => p.R(-6.4, 5, 12.8, 3.2, 1.2).R(-1.8, 8.2, 3.6, 7.6, 1), dark(col, 0.45), { m, hi: 0.4, lw: 1.7, bevel: 0.9 });
      spark(g, 15.4, 19.6, 8, '#ffffff');
      spark(g, 22.4, 11, 3.6, lite(col, 0.5));
    },
    // 震地：锤头砸在左下的地面，冲击波朝右上一路变宽
    hammer(g, col) {
      for (let i = 0; i < 3; i++) {
        const r = 12 + i * 8.5, w = 0.5 + i * 0.16, a0 = -Math.PI / 4;
        glow(g, (p) => { for (let k = 0; k <= 8; k++) { const a = a0 - w + (2 * w * k) / 8; p[k ? 'L' : 'M'](-12 + Math.cos(a) * r, 12 + Math.sin(a) * r); } return p; }, col, { stroke: 3.2 - i * 0.6, blur: 6, core: lite(col, 0.5 - i * 0.1) });
      }
      // 碎石
      solid(g, (p) => p.P([6, 0, 9, -3, 11, 0, 8.6, 2.4]).P([-1, 8, 2, 6, 3.4, 9, 0, 10.4]).P([13, 10, 16, 8.4, 17, 11.6]), dark(col, 0.25), { hi: 0.4, lw: 1.3, bevel: 0 });
      glow(g, (p) => p.E(-12, 13, 9, 4), col, { blur: 8, core: lite(col, 0.6) });
      const m = rot(-40, 1.08, -12, 10);
      tube(g, (p) => p.M(0, -5).L(0, -27), C.wood, 3.2, { m });
      solid(g, (p) => p.R(-12.5, -6.5, 25, 12, 1.8), C.steel, { m, hi: 0.5, lo: 0.45, bevel: 1.3 });
      solid(g, (p) => p.R(-3.4, -8, 6.8, 15, 1), dark(col, 0.3), { m, hi: 0.45, bevel: 1 });
      line(g, (p) => p.M(-10.6, -3.6).L(-10.6, 3).M(10.6, -3.6).L(10.6, 3), rgba('#ffffff', 0.6), 1, m);
      spark(g, 19, -19, 5.4, '#ffffff');
    },
    // 箭雨：五支箭斜着落向地上的一个圈
    bow(g, col) {
      glow(g, (p) => p.E(2, 18, 21, 7.6), col, { stroke: 2.2, blur: 6, core: lite(col, 0.4) });
      const arrows = [[-14, -8, 0.95], [-2, -18, 1.05], [10, -10, 0.9], [-6, 2, 0.85], [14, 3, 0.8]];
      for (const [x, y, k] of arrows) {
        const m = rot(-150, k, x, y);
        line(g, (p) => p.M(0, 14).L(0, 26), rgba(lite(col, 0.4), 0.55), 1.4, m);
        tube(g, (p) => p.M(0, 9).L(0, -6), C.woodD, 1.3, { m });
        solid(g, (p) => p.M(0, 7).L(-2.6, 10.6).L(-2.6, 12.4).L(0, 10).L(2.6, 12.4).L(2.6, 10.6).Z(), lite(col, 0.2), { m, bevel: 0, lw: 1 });
        glow(g, (p) => p.P([0, -12, 2.6, -5, 0, -6.4, -2.6, -5]), col, { m, blur: 4, core: lite(col, 0.6) });
      }
      spark(g, 2, 18, 4.4, '#ffffff');
    },
    // 瞬断：一道横贯的细长斩光，身后拖着冲刺的残影线，斩痕上迸出几处断口
    katana(g, col) {
      const m = rot(-28, 1, 0, 0);
      line(g, (p) => p.M(-30, -7).L(-14, -7).M(-29, 6).L(-10, 6).M(-26, 13).L(-18, 13), rgba(lite(col, 0.4), 0.8), 1.6, m);
      glow(g, (p) => p.M(-24, 1.4).Q(0, -2.6, 28, 0).Q(0, 1.4, -24, 1.4).Z(), col, { m, blur: 10, core: col });
      solid(g, (p) => p.M(-24, 1.6).Q(0, -3.2, 28, 0).Q(0, 1.8, -24, 1.6).Z(), '#ffffff', { m, hi: 0, lo: 0.1, lw: 1.3, bevel: 0 });
      for (const [x, s] of [[-8, 7], [6, 9], [18, 6]]) {
        solid(g, (p) => p.P([x - 2, -s * 0.2, x + 1.8, -s, x + 2.4, -s * 0.15, x + 0.4, s * 0.9]), lite(col, 0.45), { m, hi: 0.7, lw: 1.4, bevel: 0 });
      }
      spark(g, 24, -12, 6.4, '#ffffff');
    },
    // 魂潮：左下一面小魂幡，四团魂火拖着弯尾从幡上涌向右上；幡脚一圈短促的「狂热」折线
    banner(g, col) {
      const m = rot(10, 0.86, -17, 7);
      // 幡
      tube(g, (p) => p.M(0, 24).L(0, -20), C.duskD, 2.6, { m });
      solid(g, (p) => p.M(1.2, -17).L(12, -17.4).C(12.6, -10, 10.8, -3, 12.4, 4).L(10.4, 1.8).L(9, 7).L(7.2, 2.6).L(5.4, 8.4).L(3.8, 3.6).L(2.2, 6.6).L(1.6, 2).C(0.8, -4, 2.2, -10, 1.2, -17).Z(), '#2d3038', { m, hi: 0.25, lo: 0.5, bevel: 1, lw: 1.8 });
      glow(g, (p) => p.M(3.4, -9).Q(6.6, -13, 9.8, -9).Q(6.6, -5.2, 3.4, -9).Z(), col, { m, stroke: 1.1, blur: 4, core: lite(col, 0.7) });
      tube(g, (p) => p.M(-1.8, -17.6).L(14, -18), C.duskD, 1.8, { m });
      // 魂火：头是发光的圆，尾巴是一条渐细的弯弧
      const wisp = (x0, y0, x1, y1, bend, r) => {
        const mx = (x0 + x1) / 2 - (y1 - y0) * bend, my = (y0 + y1) / 2 + (x1 - x0) * bend;
        const dx = x1 - mx, dy = y1 - my, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
        glow(g, (p) => p.M(x0, y0).Q(mx + nx * r * 0.5, my + ny * r * 0.5, x1 + nx * r, y1 + ny * r).L(x1 - nx * r, y1 - ny * r).Q(mx - nx * r * 0.5, my - ny * r * 0.5, x0, y0).Z(), col, { blur: 6, core: rgba(lite(col, 0.35), 0.75) });
        glow(g, (p) => p.E(x1, y1, r * 1.15), col, { blur: 8, core: lite(col, 0.75) });
        glow(g, (p) => p.E(x1 - r * 0.3, y1 - r * 0.3, r * 0.45), '#ffffff', { blur: 3, core: '#ffffff' });
      };
      wisp(-8, -8, 4, -22, 0.25, 3.2);
      wisp(-6, -3, 17, -15, 0.22, 3.6);
      wisp(-4, 2, 22, 0, 0.2, 3.1);
      wisp(-6, 6, 12, 14, -0.18, 2.6);
      // 狂热：幡脚两道短折线
      line(g, (p) => p.M(-27, 24).L(-24, 20).L(-21, 24).M(-12, 25).L(-9, 21).L(-6, 25), rgba(lite(col, 0.4), 0.85), 1.6);
      spark(g, 21, -21, 5, '#ffffff');
    },
  };
  // =====================================================================
  // 烬铸技：先画一圈余烬框（暗金红的描边、四角各一颗火星、底下一层余烬的光），再画招式本身
  // =====================================================================
  const EMB = '#ff9b3d';
  const ICE = '#7fd4ff';
  // 烬铸技的外框。pal 不给时是余烬橙；凛冬（冰弓凛羽）传 FRAME_ICE：同样的框，换成霜蓝，底边的火星换成飘落的冰晶
  const FRAME_EMB = { glow: EMB, core: '#ff8a30', hi: '#ffd7a0', lo: '#a8461a', corner: '#ffb066', mote: '#ffe2b8', ice: false };
  const FRAME_ICE = { glow: '#4aa8e8', core: '#3f9be0', hi: '#d4f0ff', lo: '#1f5a8a', corner: '#bfe8ff', mote: '#f0faff', ice: true };
  function emberFrame(g, pal) {
    const F = pal || FRAME_EMB;
    const sq = (p, r) => p.R(-r, -r, r * 2, r * 2, 7);
    glow(g, (p) => sq(p, 28.5), F.glow, { stroke: 2.2, blur: 8, core: rgba(F.core, 0.75) });
    line(g, (p) => sq(p, 28.5), rgba(F.hi, 0.85), 1.1);
    line(g, (p) => sq(p, 25.6), rgba(F.lo, 0.7), 0.8);
    for (const [x, y] of [[-28.5, -28.5], [28.5, -28.5], [-28.5, 28.5], [28.5, 28.5]]) {
      solid(g, (p) => p.P([x, y - 4.2, x + 4.2, y, x, y + 4.2, x - 4.2, y]), F.corner, { hi: 0.6, lo: 0.4, lw: 1.3, bevel: 0 });
    }
    // 底边往上飘的几颗火星（冰框：顶边往下飘的几粒小冰晶）
    if (F.ice) for (const [x, y, r] of [[-17, -24.5, 1.6], [-6, -26, 1.1], [8, -23.8, 1.4], [18, -25.6, 1.0]]) glow(g, (p) => p.P([x, y - r * 1.5, x + r, y, x, y + r * 1.5, x - r, y]), F.glow, { blur: 3, core: F.mote });
    else for (const [x, y, r] of [[-16, 24, 1.6], [-5, 26, 1.1], [9, 23.5, 1.4], [19, 25.5, 1.0]]) glow(g, (p) => p.E(x, y, r), F.glow, { blur: 4, core: F.mote });
  }
  const USKILL_DRAW = {
    // 灯海：一圈八盏小灯围着中间的空地，地上一道断续的光边
    lampsea(g, col) {
      emberFrame(g);
      line(g, (p) => p.E(0, 4, 19, 12), rgba(lite(col, 0.2), 0.9), 1.6, null, [3.4, 2.6]);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + Math.PI / 8;
        const x = Math.cos(a) * 18, y = 4 + Math.sin(a) * 11.5;
        miniLamp(g, x, y - 4, 0.58 + (Math.sin(a) + 1) * 0.08, col, false);
      }
      glow(g, (p) => p.E(0, 2, 4.2), col, { blur: 8, core: '#fff1c8' });
    },
    // 乱射：中间一把左轮，八道弹道朝四面八方甩出去，弹道尽头各一点火星
    wildfire(g, col) {
      emberFrame(g);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.2, r0 = 8, r1 = 22 + (i % 2) * 3;
        glow(g, (p) => p.M(Math.cos(a) * r0, Math.sin(a) * r0).L(Math.cos(a) * r1, Math.sin(a) * r1), col, { stroke: 1.6, blur: 4, core: lite(col, 0.5) });
        glow(g, (p) => p.E(Math.cos(a) * r1, Math.sin(a) * r1, 1.6), EMB, { blur: 4, core: '#fff0d0' });
      }
      const m = rot(30, 0.62, 0, 2);
      solid(g, (p) => p.R(-2.4, -22, 4.8, 17, 1), '#2e2628', { m, hi: 0.35, lw: 2.4 });
      solid(g, (p) => p.R(-6, -6, 12, 9, 2.4), '#2e2628', { m, hi: 0.4, lw: 2.4 });
      solid(g, (p) => p.M(-3.6, 3).L(2.4, 3).L(7, 17).Q(3.4, 19.4, 0.6, 17.6).Z(), '#4a2a1c', { m, bevel: 1.1, lw: 2.4 });
      for (const x of [-3, 0, 3]) glow(g, (p) => p.E(x, -2.6, 1), EMB, { m, blur: 3, core: '#ffd2a0' });
      glow(g, (p) => p.E(0, 0, 6), EMB, { blur: 10, core: rgba('#ffb066', 0.25) });
    },
    // 凛冬：三支寒冰箭扇形射出，脚下一排冰棱
    emberstorm(g, col) {
      emberFrame(g, FRAME_ICE);
      for (let i = 0; i < 5; i++) {
        const x = -16 + i * 8, h = 7 + (i % 2) * 5;
        const tr = (p) => p.M(x - 3, 24).L(x - 0.6, 24 - h).L(x + 0.6, 24 - h - 1).L(x + 3, 24).Z();
        glow(g, tr, ICE, { blur: 5, core: rgba('#dff4ff', 0.85) });
      }
      for (const [deg, x, y] of [[-20, -9, 4], [0, 0, 1], [20, 9, 4]]) {
        const m = rot(deg, 0.95, x, y);
        glow(g, (p) => p.M(-3, 8).Q(0, 22, 0, 26).Q(0, 22, 3, 8).Z(), ICE, { m, blur: 6, core: rgba('#dff4ff', 0.8) });
        arrowAt(g, m, col, { shaft: '#22303c', fletch: '#9fd8ff', blur: 6 });
      }
      spark(g, 0, -15, 6, '#ffffff');
    },
    // 千刃归烬：一柄倒插的太刀，四周六道交错的斩光，中心炸开一团白热的余烬
    ashcuts(g, col) {
      emberFrame(g);
      glow(g, (p) => p.E(0, 2, 12), EMB, { blur: 14, core: rgba('#ffb066', 0.55) });
      const cuts = [[-38, 25], [22, 24], [-75, 21], [70, 22], [5, 26], [-12, 19]];
      for (const [deg, len] of cuts) {
        const m = rot(deg, 1, 0, 2);
        glow(g, (p) => p.M(-len, 0.9).Q(0, -1.8, len, 0).Q(0, 1.6, -len, 0.9).Z(), col, { m, blur: 6, core: lite(col, 0.35) });
        solid(g, (p) => p.M(-len * 0.8, 0.5).Q(0, -1, len * 0.8, 0).Q(0, 0.9, -len * 0.8, 0.5).Z(), '#fff4e0', { m, hi: 0, lo: 0.1, lw: 0, bevel: 0 });
      }
      // 太刀：刃朝下斜插，刀镡与柄在右上
      const m = rot(-148, 1, 3, 0);
      glow(g, (p) => p.M(-1.8, 9).L(-2, -14).Q(-1.2, -21, 1.6, -24).Q(2.4, -16, 2, -6).L(1.8, 9).Z(), col, { m, blur: 6, core: col });
      solid(g, (p) => p.M(-1.8, 9).L(-2, -14).Q(-1.2, -21, 1.6, -24).Q(2.4, -16, 2, -6).L(1.8, 9).Z(), lite(col, 0.75), { m, hi: 0.7, lo: 0.2, lw: 1.7, bevel: 1 });
      solid(g, (p) => p.E(0, 10, 4.6, 1.6), '#5a3418', { m, hi: 0.5, lw: 1.5, bevel: 0.8 });
      tube(g, (p) => p.M(0, 12).L(0, 21), '#3a2418', 2.6, { m });
      spark(g, 0, 2, 7, '#ffffff');
      spark(g, 17, -17, 4.2, '#ffe2b8');
    },
    // 三相天灾：头顶一团暗云，底下三击——陨火（橙）、冰棱（蓝）、落雷（黄），地上一圈三色的法阵
    tristorm(g) {
      emberFrame(g);
      const F = '#ff7a2c', C = '#7fd4ff', L = '#ffe45e';
      const ky = 0.36, cy = 18;
      glow(g, (p) => p.E(0, cy, 21, 21 * ky), F, { stroke: 2.2, blur: 5, core: lite(F, 0.3) });
      glow(g, (p) => p.E(0, cy, 15.5, 15.5 * ky), C, { stroke: 1.8, blur: 5, core: lite(C, 0.3) });
      glow(g, (p) => p.E(0, cy, 10, 10 * ky), L, { stroke: 1.5, blur: 5, core: lite(L, 0.3) });
      // 云
      solid(g, (p) => p.M(-22, -10).C(-26, -18, -18, -24, -11, -21).C(-8, -29, 4, -29, 7, -22).C(13, -27, 23, -22, 21, -14).C(26, -11, 23, -5, 17, -6).L(-17, -6).C(-23, -5, -25, -8, -22, -10).Z(), '#3a3442', { hi: 0.35, lo: 0.5, lw: 1.8, bevel: 1.2 });
      line(g, (p) => p.M(-14, -12).C(-8, -16, -2, -15, 2, -12).M(5, -14).C(9, -17, 14, -16, 16, -12), rgba('#8f86a0', 0.7), 1.1);
      // 陨火（左）
      glow(g, (p) => p.M(-17, -4).L(-11, 9).L(-14, 10).Z(), F, { blur: 6, core: rgba(lite(F, 0.4), 0.8) });
      solid(g, (p) => p.P([-12, 9, -8, 7.5, -7, 12, -10.5, 14.5, -14, 12.5]), '#6a4a3a', { hi: 0.4, lw: 1.4, bevel: 0.8 });
      glow(g, (p) => p.E(-10.5, 11, 3), F, { blur: 6, core: lite(F, 0.5) });
      // 冰棱（中）
      solid(g, (p) => p.P([0, 15, -3, 2, 0, -6, 3, 2]), lite(C, 0.25), { hi: 0.8, lo: 0.3, lw: 1.5, bevel: 0.9 });
      glow(g, (p) => p.E(0, 15, 3), C, { blur: 6, core: '#e8faff' });
      // 落雷（右）
      glow(g, (p) => p.M(14, -6).L(10, 3).L(14, 3).L(10, 15).L(19, 1).L(15, 1).L(18, -6).Z(), L, { blur: 7, core: lite(L, 0.55) });
      solid(g, (p) => p.M(14, -6).L(10, 3).L(14, 3).L(10, 15).L(19, 1).L(15, 1).L(18, -6).Z(), lite(L, 0.4), { hi: 0.6, lo: 0.25, lw: 1.3, bevel: 0 });
      spark(g, 10, 15, 4, '#ffffff');
    },
    // 万魂降临：一面插在地上的魂幡，两侧三位英灵的魂影（盔顶 + 肩甲的剪影）从地里升起，头顶一道天光
    soulhost(g, col) {
      emberFrame(g);
      glow(g, (p) => p.P([-4, -27, 4, -27, 9, 22, -9, 22]), col, { blur: 10, core: rgba(lite(col, 0.4), 0.28) });
      const ghost = (x, y, k, warm) => {
        const tr = (p) => p.M(x, y - 11 * k).C(x + 5 * k, y - 11 * k, x + 5.5 * k, y - 6 * k, x + 4.5 * k, y - 3.5 * k).L(x + 9 * k, y - 1 * k).C(x + 10 * k, y + 4 * k, x + 7 * k, y + 10 * k, x + 5 * k, y + 14 * k)
          .L(x + 2 * k, y + 11 * k).L(x, y + 15 * k).L(x - 2 * k, y + 11 * k).L(x - 5 * k, y + 14 * k).C(x - 7 * k, y + 10 * k, x - 10 * k, y + 4 * k, x - 9 * k, y - 1 * k).L(x - 4.5 * k, y - 3.5 * k).C(x - 5.5 * k, y - 6 * k, x - 5 * k, y - 11 * k, x, y - 11 * k).Z();
        glow(g, tr, col, { blur: 7, core: rgba(lite(col, 0.3), 0.55) });
        line(g, tr, rgba(warm ? '#ffb066' : lite(col, 0.6), 0.9), 1.1);
        glow(g, (p) => p.M(x - 3 * k, y - 6.5 * k).L(x + 3 * k, y - 6.5 * k), warm ? '#ffb066' : '#e8fff8', { stroke: 1.2, blur: 3, core: '#ffffff' });
      };
      ghost(-17, 6, 0.95, false);
      ghost(17, 6, 0.95, true);
      ghost(0, 0, 1.15, false);
      // 幡：杆插在地上，幡布在杆头
      tube(g, (p) => p.M(-1, 26).L(-1, -24), C.duskD, 2.4);
      solid(g, (p) => p.M(0, -22).L(10, -22.4).C(10.6, -16, 9, -10, 10.4, -4).L(8.4, -6).L(7, -1.6).L(5.4, -5.4).L(3.8, -1).L(2.2, -4.6).L(0.6, -1.4).Z(), '#2d3038', { hi: 0.25, lo: 0.5, bevel: 1, lw: 1.6 });
      glow(g, (p) => p.E(5, -14, 2.4), EMB, { blur: 5, core: '#ffe2b8' });
      glow(g, (p) => p.E(-1, 25, 9, 2.6), col, { blur: 6, core: lite(col, 0.5) });
      spark(g, -1, -26, 5, '#ffffff');
    },
  };

  // =====================================================================
  // 武器普攻（右键）：按武器类型画，id 为 basic_<type>（空手 basic_fists）
  // =====================================================================
  const BASIC_DRAW = {
    // 机炮开火：三道并排的曳光弹扫向右上，枪口一团十字星焰，旁边一圈转动的弧线（转膛）
    gatling(g, col) {
      for (const [o, l] of [[-6, 0.8], [0, 1], [6, 0.75]]) {
        const m = rot(45, 1, o * 0.7, o * 0.7);
        glow(g, (p) => p.M(0, -8).L(0, -8 - 18 * l), col, { m, stroke: 2, blur: 4, core: lite(col, 0.55) });
        glow(g, (p) => p.E(0, -8 - 18 * l, 1.6), '#ffffff', { m, blur: 3, core: '#ffffff' });
      }
      glow(g, (p) => p.P([-8, 8, -5, 4.6, -1.6, 2, -5, 0.4, -8, -4, -11, 0.4, -14.4, 2, -11, 4.6]), col, { blur: 7, core: lite(col, 0.6) });
      line(g, (p) => { for (let k = 0; k <= 12; k++) { const a = 2.2 + (k / 12) * 2.6; p[k ? 'L' : 'M'](-14 + Math.cos(a) * 12, 14 + Math.sin(a) * 12); } return p; }, rgba(lite(col, 0.3), 0.8), 1.6);
      solid(g, (p) => p.R(-26, 11, 13, 8, 2), C.ironD, { m: rot(45, 1, -2, 2), bevel: 1, lw: 1.6 });
      spark(g, -8, 2, 6, '#ffffff');
    },
    // 喷枪开火：喷嘴往右上喷出一道越来越宽的火舌
    flamer(g, col) {
      const m = rot(45, 1, 0, 0);
      glow(g, (p) => p.M(0, 14).C(-6, 4, -14, -10, -10, -26).Q(0, -30, 10, -26).C(14, -10, 6, 4, 0, 14).Z(), col, { m, blur: 9, core: rgba(lite(col, 0.2), 0.85) });
      glow(g, (p) => p.M(0, 14).C(-3, 4, -7, -8, -5, -20).Q(0, -23, 5, -20).C(7, -8, 3, 4, 0, 14).Z(), '#ffd08a', { m, blur: 5, core: rgba('#fff0c8', 0.9) });
      solid(g, (p) => p.M(-3.4, 14).L(-5, 20).L(5, 20).L(3.4, 14).Z(), C.ironD, { m, bevel: 0.9, lw: 1.6 });
      tube(g, (p) => p.M(0, 20).L(0, 28), C.iron, 3.4, { m });
      spark(g, 8, -8, 4, '#ffffff');
    },
    // 左轮开火：一发拖着长焰的重弹，枪口一记爆焰，身后一圈六个弹巢
    revolver(g, col) {
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; solid(g, (p) => p.E(-14 + Math.cos(a) * 6.6, 14 + Math.sin(a) * 6.6, 2.4), '#3a2e2a', { bevel: 0, lw: 1.2 }); }
      glow(g, (p) => p.E(-14, 14, 2.2), EMB_C, { blur: 4, core: '#ffd2a0' });
      const m = rot(45, 1, 0, 0);
      glow(g, (p) => p.M(-2.2, 4).L(0, -24).L(2.2, 4).Z(), col, { m, blur: 7, core: lite(col, 0.5) });
      solid(g, (p) => p.M(-2.6, -18).Q(0, -27, 2.6, -18).L(2.6, -12).L(-2.6, -12).Z(), '#e8c070', { m, hi: 0.7, lw: 1.5, bevel: 0.8 });
      glow(g, (p) => p.P([0, 4, 4, 9, 9, 8, 5, 12, 6, 17, 0, 13, -6, 17, -5, 12, -9, 8, -4, 9]), '#ff9a40', { m, blur: 6, core: '#fff0c8' });
      spark(g, 10, -10, 5, '#ffffff');
    },
    // 猎弓射击：一支箭拐着弧线追向右上的靶环
    huntbow(g, col) {
      glow(g, (p) => p.E(16, -16, 8), col, { stroke: 1.6, blur: 4, core: lite(col, 0.4) });
      line(g, (p) => p.E(16, -16, 3.4), lite(col, 0.4), 1.2);
      line(g, (p) => p.M(-26, 20).Q(-14, -10, 6, -10), rgba(lite(col, 0.3), 0.85), 1.6, null, [3, 2.2]);
      arrowAt(g, rot(70, 0.95, 6, -11), col);
      spark(g, 16, -16, 4, '#ffffff');
    },
    // 鹰眼射击：一支长箭笔直飞向准星，准星中心一记暴击星芒
    eagle(g, col) {
      const tx = 15, ty = -15;
      glow(g, (p) => p.E(tx, ty, 8), col, { stroke: 1.4, blur: 4, core: lite(col, 0.4) });
      line(g, (p) => p.M(tx, ty - 12).L(tx, ty - 5).M(tx, ty + 5).L(tx, ty + 12).M(tx - 12, ty).L(tx - 5, ty).M(tx + 5, ty).L(tx + 12, ty), lite(col, 0.3), 1.4);
      arrowAt(g, rot(45, 1.1, -5, 5), '#ffd75e', { trail: 10, shaft: '#d8d0c0' });
      spark(g, tx, ty, 6.4, '#ffffff');
    },
    // 符文弓射击：箭身拖着火、冰、雷三色的尾迹
    runebow(g, col) {
      const m = rot(45, 1.1, 0, 0);
      const E = ['#ff7a2c', '#86d8ff', '#ffe45e'];
      E.forEach((c, i) => glow(g, (p) => p.M((i - 1) * 3.4, 12).Q((i - 1) * 6, 22, (i - 1) * 2.4, 28), c, { m, stroke: 2, blur: 4, core: lite(c, 0.4) }));
      arrowAt(g, m, col, { shaft: '#5a6680', fletch: '#c9d4e8' });
      glow(g, (p) => p.E(11.5, -11.5, 4), col, { blur: 8, core: '#efe2ff' });
      spark(g, 11.5, -11.5, 4, '#ffffff');
    },
    // 冰弓（凛羽）射击：一支寒冰箭，命中处迸出冰晶，跳向旁边两个点
    emberbow(g, col) {
      const m = rot(45, 1, -4, 4);
      glow(g, (p) => p.M(-3, 6).Q(0, 20, 0, 24).Q(0, 20, 3, 6).Z(), ICE, { m, blur: 6, core: rgba('#dff4ff', 0.8) });
      arrowAt(g, m, col, { shaft: '#22303c', fletch: '#9fd8ff' });
      const hx = 8, hy = -16;
      for (const [x, y] of [[22, -8], [16, 6]]) {
        line(g, (p) => p.M(hx, hy).Q((hx + x) / 2 + 4, (hy + y) / 2 - 6, x, y), rgba('#9fd8ff', 0.9), 1.4, null, [2, 2]);
        glow(g, (p) => p.M(x, y - 3).L(x + 2.2, y).L(x, y + 3).L(x - 2.2, y).Z(), ICE, { blur: 5, core: '#f0faff' });
      }
      spark(g, hx, hy, 6, '#ffffff');
    },
    // ---------- 近战 / 施法 / 召唤 / 空手的普攻（右键）----------
    // 刃「挥斩」：一前一后两道新月斩痕，终结的一记直刺从中间穿向右上
    blade(g, col) {
      const cres = (p, r0, r1, a0, a1, off) => {
        for (let i = 0; i <= 16; i++) { const a = a0 + ((a1 - a0) * i) / 16; p[i ? 'L' : 'M'](Math.cos(a) * r0, Math.sin(a) * r0); }
        for (let i = 16; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / 16; p.L(Math.cos(a) * r1 + off, Math.sin(a) * r1 + off); }
        return p.Z();
      };
      const m1 = rot(0, 0.82, -8, 8), m2 = rot(180, 0.62, 10, -4);
      glow(g, (p) => cres(p, 24, 19, -2.2, 0.55, 7.5), col, { m: m1, blur: 6, core: rgba(lite(col, 0.4), 0.8) });
      glow(g, (p) => cres(p, 24, 19, -2.2, 0.55, 7.5), col, { m: m2, blur: 6, core: rgba(lite(col, 0.4), 0.65) });
      const m = rot(45, 1, 0, 0);
      glow(g, (p) => p.M(-1.6, 22).L(0, -28).L(1.6, 22).Z(), col, { m, blur: 7, core: lite(col, 0.7) });
      spark(g, 19.5, -19.5, 6, '#ffffff');
    },
    // 双匕「连刺」：三道错开的短刺痕朝右上，尽头一个交叉的「×」
    daggers(g, col) {
      const m = rot(45, 1, 0, 0);
      for (const [o, y0, l] of [[-8, 8, 16], [0, 14, 20], [8, 6, 14]]) glow(g, (p) => p.M(o - 1.3, y0).L(o, y0 - l).L(o + 1.3, y0).Z(), col, { m, blur: 5, core: lite(col, 0.6) });
      const cx = 14, cy = -15;
      glow(g, (p) => p.M(cx - 9, cy - 9).L(cx + 9, cy + 9).M(cx + 9, cy - 9).L(cx - 9, cy + 9), col, { stroke: 2.6, blur: 6, core: lite(col, 0.7) });
      spark(g, cx, cy, 5, '#ffffff');
    },
    // 战锤「重击」：一道从上往下砸的粗弧，落在一条地线上，地面荡开两圈半环和几块碎石
    hammer(g, col) {
      glow(g, (p) => p.M(-20, -22).Q(6, -26, 4, 6).L(-1, 6).Q(0, -18, -20, -16).Z(), col, { blur: 7, core: rgba(lite(col, 0.45), 0.9) });
      line(g, (p) => p.M(-26, 12).L(26, 12), lite(col, 0.2), 2);
      for (const [r, a] of [[10, 0.95], [18, 0.6]]) line(g, (p) => { for (let k = 0; k <= 14; k++) { const t = Math.PI + (k / 14) * Math.PI; p[k ? 'L' : 'M'](2 + Math.cos(t) * r, 12 + Math.sin(t) * r * 0.45); } return p; }, rgba(lite(col, 0.3), a), 1.8);
      for (const [x, y, s] of [[-14, 4, 2.4], [17, 3, 2], [-6, -2, 1.6], [12, -4, 1.4]]) solid(g, (p) => p.P([x - s, y, x, y - s, x + s, y + s * 0.4, x - s * 0.3, y + s]), C.stone, { bevel: 0, lw: 1 });
      spark(g, 2, 9, 6, '#ffffff');
    },
    // 太刀「拔刀」：左下一截刀鞘，一道又长又细的横斩从鞘口拉向右上，后面拖着几条疾冲的速度线
    katana(g, col) {
      solid(g, (p) => p.R(-28, 15, 18, 5, 2), C.duskD, { m: rot(-20, 1, 0, 0), bevel: 0.6, lw: 1.4 });
      glow(g, (p) => p.M(-12, 14).Q(4, -2, 26, -20).Q(2, 2, -12, 17).Z(), col, { blur: 7, core: lite(col, 0.6) });
      for (const [y, l] of [[-6, 14], [2, 10], [10, 7]]) line(g, (p) => p.M(-26, y - 8).L(-26 + l, y - 8 - l * 0.4), rgba(lite(col, 0.3), 0.75), 1.4);
      spark(g, 24, -19, 5, '#ffffff');
    },
    // 空手「拳击」：一只握紧的拳头朝右上打出，拳面前一圈短促的冲击线
    fists(g, col) {
      const m = rot(-40, 1, -4, 4);
      solid(g, (p) => p.R(-10, -9, 20, 18, 6), lite(col, 0.1), { m, hi: 0.6, lo: 0.3, lw: 1.6 });
      line(g, (p) => p.M(-3.5, -9).L(-3.5, -3).M(2.5, -9).L(2.5, -3).M(-9, 2).L(-2, 2), dark(col, 0.45), 1.3, m);
      solid(g, (p) => p.R(-7, 9, 14, 9, 2), dark(col, 0.25), { m, bevel: 0.6, lw: 1.4 });
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 4 + (i - 2) * 0.42, r0 = 18, r1 = 26;
        glow(g, (p) => p.M(4 + Math.cos(a) * r0, -4 + Math.sin(a) * r0).L(4 + Math.cos(a) * r1, -4 + Math.sin(a) * r1), col, { stroke: 2, blur: 4, core: lite(col, 0.6) });
      }
      spark(g, 18, -18, 4, '#ffffff');
    },
    // 长杖「灵弹」：一颗拉长的亮核飞向右上，三粒光点绕着它，身后一条渐细的尾迹
    staff(g, col) {
      const m = rot(45, 1, 0, 0);
      glow(g, (p) => p.M(-4, -2).Q(0, 24, 0, 28).Q(0, 24, 4, -2).Z(), col, { m, blur: 6, core: rgba(lite(col, 0.3), 0.75) });
      glow(g, (p) => p.E(0, -8, 7, 9), col, { m, blur: 10, core: lite(col, 0.55) });
      for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU + 0.5; glow(g, (p) => p.E(Math.cos(a) * 13, -8 + Math.sin(a) * 13, 2.4), col, { m, blur: 4, core: '#ffffff' }); }
      spark(g, 5.7, -5.7, 4, '#ffffff');
    },
    // 短杖「疾咒」：一道折线咒光从左下劈到右上的目标点，再折向旁边的第二个点
    wand(g, col) {
      glow(g, (p) => p.M(-24, 22).L(-10, 8).L(-13, 3).L(4, -10).L(1, -14).L(14, -20), col, { stroke: 2.6, blur: 6, core: lite(col, 0.65) });
      line(g, (p) => p.M(14, -20).L(18, -6).L(16, -3).L(22, 8), rgba(lite(col, 0.4), 0.85), 1.6, null, [2.4, 1.8]);
      glow(g, (p) => p.E(14, -20, 3.6), col, { blur: 6, core: '#ffffff' });
      glow(g, (p) => p.E(22, 8, 2.6), col, { blur: 5, core: lite(col, 0.7) });
      spark(g, 14, -20, 6, '#ffffff');
    },
    // 提灯「点灯」：一团灯火沿弧线甩向右上，落点立着一盏小灯，脚下一圈断续的光边
    lantern(g, col) {
      line(g, (p) => p.M(-24, 20).Q(-14, -14, 6, -8), rgba(lite(col, 0.3), 0.8), 1.6, null, [3, 2.2]);
      glow(g, (p) => p.E(-10, -6, 3.6), col, { blur: 7, core: '#fff1c8' });
      line(g, (p) => p.E(14, 18, 13, 4.4), rgba(lite(col, 0.2), 0.85), 1.6, null, [3.2, 2.6]);
      miniLamp(g, 14, 6, 1.25, col, true);
    },
    // 魂幡「魂引」：一缕水滴形的魂灵拐着弧线扑向右上的靶点，靶点外两道折角（集火标记）
    banner(g, col) {
      line(g, (p) => p.M(-24, 22).Q(-22, -4, 0, -6), rgba(lite(col, 0.3), 0.8), 1.6, null, [3, 2.2]);
      const m = rot(-60, 1, 2, -6);
      glow(g, (p) => p.M(0, -9).C(7, -3, 7, 6, 0, 9).C(-7, 6, -7, -3, 0, -9).Z(), col, { m, blur: 9, core: lite(col, 0.45) });
      glow(g, (p) => p.E(0, -1, 2.6), '#ffffff', { m, blur: 3, core: '#ffffff' });
      const tx = 17, ty = -16;
      for (const [sx, sy] of [[-1, -1], [1, 1]]) line(g, (p) => p.M(tx + sx * 9, ty + sy * 4).L(tx + sx * 9, ty + sy * 9).L(tx + sx * 4, ty + sy * 9), lite(col, 0.4), 1.8);
      glow(g, (p) => p.E(tx, ty, 3), col, { blur: 5, core: lite(col, 0.6) });
    },
  };
  const EMB_C = '#ff9b3d';
  // 普攻卡在没拿远程武器时的空白图标：一枚弹壳和一支箭交叉
  function drawBasicBlank(g) {
    arrowAt(g, rot(45, 1.1, 0, 0), '#c8bca8', { shaft: '#7a6a58', fletch: '#a89c88' });
    solid(g, (p) => p.R(-3, -9, 6, 16, 2), '#b08a4a', { m: rot(-45, 1, 0, 0), hi: 0.5, lw: 1.6 });
  }

  // 武器技的技能 id → 武器类型（读 G.BASES.weapon 的 wskill 字段）
  function wskillType(id) {
    const ws = (G.BASES && G.BASES.weapon) || [];
    for (let i = 0; i < ws.length; i++) if (ws[i] && ws[i].wskill === id) return weaponType(i);
    const sk = G.SKILLS && G.SKILLS[id];
    if (sk && WSKILL_DRAW[sk.wtype]) return sk.wtype;
    if (sk && WSKILL_DRAW[sk.weapon]) return sk.weapon;
    return null;
  }

  // =====================================================================
  // 小符号：辅助宝石上的刻纹、异常状态
  // =====================================================================
  const GLYPH = {
    multi: (p) => p.M(-8.4, -1.6).L(3.4, -6.6).M(-8.4, 0).L(4.6, 0).M(-8.4, 1.6).L(3.4, 6.6).E(5.8, -7.4, 1.9).E(7.2, 0, 1.9).E(5.8, 7.4, 1.9),
    pierce: (p) => p.M(-9, 0).L(8, 0).M(4, -4).L(8.6, 0).L(4, 4).M(-2.4, -7).L(-2.4, 7),
    chain: (p) => p.M(-7.6, 5).L(-1.2, -5).L(7.2, 4.4).E(-7.6, 5.4, 1.8).E(-1.2, -5.6, 1.8).E(7.4, 4.8, 1.8),
    expanse: (p) => { p.E(0, 0, 3); for (let i = 0; i < 4; i++) { const a = i * (Math.PI / 2) + 0.42; p.M(Math.cos(a) * 8.4, Math.sin(a) * 8.4); for (let j = 1; j <= 5; j++) { const b = a + (j / 5) * 0.74; p.L(Math.cos(b) * 8.4, Math.sin(b) * 8.4); } } return p; },
    haste: (p) => p.M(-7.4, -6.4).L(-1, 0).L(-7.4, 6.4).M(0.6, -6.4).L(7, 0).L(0.6, 6.4),
    fire: (p) => p.M(0, -9).C(5.4, -3, 7, 1, 5.4, 5).C(3, 9.6, -3, 9.6, -5.4, 5).C(-7, 1, -2.6, -1, -2.6, -4.6).C(-1, -3, -0.6, -6, 0, -9).Z(),
    cold: (p) => { for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a); p.M(-c * 8.6, -s * 8.6).L(c * 8.6, s * 8.6); for (const k of [-1, 1]) { const x = c * 5.4 * k, y = s * 5.4 * k; p.M(x - s * 2.4 + c * 2 * k, y + c * 2.4 + s * 2 * k).L(x, y).L(x + s * 2.4 + c * 2 * k, y - c * 2.4 + s * 2 * k); } } return p; },
    light: (p) => p.M(2.6, -9.4).L(-4.4, 0.8).L(0.6, 0.8).L(-2.6, 9.4).L(5, -1.8).L(0, -1.8).Z(),
    brutal: (p) => p.M(-2.4, 9).L(2.6, -1).M(-4.6, -6.6).L(5.4, -1.6).L(7.4, -5.6).L(-2.6, -10.4).Z(),
    precise: (p) => p.E(0, 0, 4.6).M(0, -9.4).L(0, -6).M(0, 6).L(0, 9.4).M(-9.4, 0).L(-6, 0).M(6, 0).L(9.4, 0),
    leech: (p) => p.M(0, -9.4).C(5.6, -2, 7.4, 1.4, 5.6, 5.4).C(3, 9.4, -3, 9.4, -5.6, 5.4).C(-7.4, 1.4, -5.6, -2, 0, -9.4).Z().M(0, -0.6).L(0, 5.6).M(-3, 2.6).L(3, 2.6),
    echo: (p) => { for (let i = 0; i < 3; i++) { const r = 3.4 + i * 3.4, x = -6.4; p.M(x + Math.cos(-0.95) * r, Math.sin(-0.95) * r); for (let j = 1; j <= 8; j++) { const a = -0.95 + (j / 8) * 1.9; p.L(x + Math.cos(a) * r, Math.sin(a) * r); } } return p; },
    stagger: (p) => { for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU - Math.PI / 2, r = i % 2 ? 4 : 9.6; p[i ? 'L' : 'M'](Math.cos(a) * r, Math.sin(a) * r); } return p.Z(); },
    ailment: (p) => { for (const d of [[-5, -3, 1], [4.6, -5.6, 0.85], [1, 4.4, 1.1]]) { const x = d[0], y = d[1], k = d[2]; p.M(x, y - 4.4 * k).C(x + 3 * k, y - 0.6 * k, x + 3.4 * k, y + 1.4 * k, x + 2.4 * k, y + 2.8 * k).C(x + 1.2 * k, y + 4.4 * k, x - 1.2 * k, y + 4.4 * k, x - 2.4 * k, y + 2.8 * k).C(x - 3.4 * k, y + 1.4 * k, x - 3 * k, y - 0.6 * k, x, y - 4.4 * k).Z(); } return p; },
    // 绵延：一圈没合上的表盘（顺时针多绕出去一截、末端带箭头）加两根指针
    lasting: (p) => { const a0 = -Math.PI / 2 + 0.5, a1 = a0 + TAU * 0.86, r = 8.4; for (let i = 0; i <= 24; i++) { const a = a0 + (i / 24) * (a1 - a0); p[i ? 'L' : 'M'](Math.cos(a) * r, Math.sin(a) * r); } const ex = Math.cos(a1) * r, ey = Math.sin(a1) * r, tx = -Math.sin(a1), ty = Math.cos(a1); p.M(ex - tx * 3.2 + ex / r * 2.4, ey - ty * 3.2 + ey / r * 2.4).L(ex, ey).L(ex - tx * 3.2 - ex / r * 2.4, ey - ty * 3.2 - ey / r * 2.4); return p.M(0, 0).L(0, -5).M(0, 0).L(3.8, 2.2); },
    frugal: (p) => p.M(-6, -8.6).L(6, -8.6).L(0.8, 0).L(6, 8.6).L(-6, 8.6).L(-0.8, 0).Z().M(-7.4, -8.6).L(7.4, -8.6).M(-7.4, 8.6).L(7.4, 8.6),
    freeze: (p) => p.P([0, -9.4, 6.6, -4, 6.6, 4, 0, 9.4, -6.6, 4, -6.6, -4]).M(0, -9.4).L(0, 9.4).M(-6.6, -4).L(6.6, 4).M(6.6, -4).L(-6.6, 4),
    // 破障（enemy-resist）：一面从中间裂成两半、错开一点的盾（坚骨是整面盾里一根骨；贯穿是箭穿过一道线）
    breach: (p) => p.M(-1.4, -9.6).L(-8.4, -6.6).C(-8.4, 1.6, -5.2, 6.6, -1.4, 9.6).L(0.2, 4.2).L(-2.6, 0.8).L(-0.2, -3.6).Z()
      .M(1.4, -9.6).L(8.4, -6.6).C(8.4, 1.6, 5.2, 6.6, 1.4, 9.6).L(3, 4.2).L(0.2, 0.8).L(2.6, -3.6).Z(),
    // 仆从辅助：驭灵（骷髅）、坚骨（盾里一根骨）、群聚（三个人头）、狂怒（三道爪痕）
    m_dmg: (p) => p.M(-6.8, 3).C(-10.4, -1.6, -8.8, -9.6, 0, -9.6).C(8.8, -9.6, 10.4, -1.6, 6.8, 3).L(4.6, 4.6).L(4.6, 8.6).L(-4.6, 8.6).L(-4.6, 4.6).Z()
      .E(-3.4, -1.8, 2.1).E(3.4, -1.8, 2.1).M(-1.6, 5.4).L(-1.6, 8.4).M(1.6, 5.4).L(1.6, 8.4),
    m_life: (p) => p.M(0, -9.6).L(8, -6.6).C(8, 1.6, 4.8, 6.6, 0, 9.8).C(-4.8, 6.6, -8, 1.6, -8, -6.6).Z()
      .M(0, -3.2).L(0, 3.6).E(-1.5, -4.4, 1.5).E(1.5, -4.4, 1.5).E(-1.5, 4.8, 1.5).E(1.5, 4.8, 1.5),
    m_horde: (p) => p.E(0, -4.4, 2.8).E(-6.4, -1.6, 2.2).E(6.4, -1.6, 2.2)
      .M(-4.6, 8.4).Q(-4.6, 0.6, 0, 0.6).Q(4.6, 0.6, 4.6, 8.4)
      .M(-10.6, 7.8).Q(-10.4, 2, -6.4, 2).Q(-4.4, 2, -3.6, 3.2).M(3.6, 3.2).Q(4.4, 2, 6.4, 2).Q(10.4, 2, 10.6, 7.8),
    m_speed: (p) => p.M(-9, 5.4).Q(-6.4, -3.4, -1.6, -9.4).M(-4, 9.4).Q(-1, -0.4, 4.4, -7.4).M(1.8, 9.8).Q(5, 2.4, 9.6, -3.6),
    // 混沌注入：一个小圆加三道向心的弧（乱流石是一笔连续的螺旋，这里分成三段）
    chaos: (p) => { p.E(0, 0, 2.6); for (let k = 0; k < 3; k++) { const a0 = (k / 3) * TAU; for (let i = 0; i <= 6; i++) { const t = i / 6, a = a0 + t * 1.5, r = 9.4 - t * 4.6; p[i ? 'L' : 'M'](Math.cos(a) * r, Math.sin(a) * r); } } return p; },
    // ---------- 取舍型 / 改玩法的辅助（support-expand） ----------
    // 收束：四个往里收的尖角夹住中间一个小点（扩域是往外的弧）
    narrow: (p) => { p.E(0, 0, 2.2); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4, c = Math.cos(a), s = Math.sin(a); p.M(c * 9.4 - s * 3.4, s * 9.4 + c * 3.4).L(c * 5, s * 5).L(c * 9.4 + s * 3.4, s * 9.4 - c * 3.4); } return p; },
    // 远劲：一支细长的箭，尾后两道速度线
    farshot: (p) => p.M(-5, 0).L(9, 0).M(5.4, -3).L(9.4, 0).L(5.4, 3).M(-9.6, -4.4).L(-3.4, -4.4).M(-9.6, 4.4).L(-3.4, 4.4).M(-8, 0).L(-6.6, 0),
    // 盛环：内外两道圆环，外环上四个小点
    swell: (p) => p.E(0, 0, 3.6).E(0, 0, 7.8).E(0, -7.8, 1.3).E(7.8, 0, 1.3).E(0, 7.8, 1.3).E(-7.8, 0, 1.3),
    // 储能：一节电池，里面分成三格
    charge: (p) => p.R(-9, -5, 16, 10, 1.6).M(9.2, -2.4).L(9.2, 2.4).M(-3.6, -5).L(-3.6, 5).M(1.8, -5).L(1.8, 5),
    // 烈爆：中间一团，八道长短交替的爆芒
    blaze: (p) => { p.E(0, 0, 3.2); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, r0 = 5.2, r1 = i % 2 ? 7.6 : 9.8; p.M(Math.cos(a) * r0, Math.sin(a) * r0).L(Math.cos(a) * r1, Math.sin(a) * r1); } return p; },
    // 深寒：一道横梁下挂三根冰锥
    deepfreeze: (p) => p.M(-9.4, -7).L(9.4, -7).M(-8, -7).L(-5.6, 5).L(-3.2, -7).M(-2.4, -7).L(0, 9.4).L(2.4, -7).M(3.2, -7).L(5.6, 3).L(8, -7),
    // 雷涌：一道闪电在中段分出两股
    surge: (p) => p.M(-1, -9.4).L(2.4, -2.6).L(-2.6, -0.6).L(1, 9.4).M(-2.6, -0.6).L(-8.6, 5.4).M(2.4, -2.6).L(8.6, 3.2),
    // 流血（异常小签，skill-expand）：一滴
    bleed: (p) => p.M(0, -9.4).C(5.6, -2, 7.4, 1.4, 5.6, 5.4).C(3, 9.4, -3, 9.4, -5.6, 5.4).C(-7.4, 1.4, -5.6, -2, 0, -9.4).Z(),
    // 开刃（skill-expand）：一道带锯齿的刃口，下面一滴
    serrate: (p) => p.M(-9.4, -2).L(-6.8, -6).L(-4.6, -2.6).L(-2.2, -6.6).L(0, -3).L(2.4, -7).L(4.6, -3.4).L(7, -7.4).L(9.4, -3.6).L(9.4, -0.6).L(-9.4, 1.4).Z()
      .M(0, 3.4).C(2.2, 6, 2.4, 7.2, 1.6, 8.4).C(0.8, 9.4, -0.8, 9.4, -1.6, 8.4).C(-2.4, 7.2, -2.2, 6, 0, 3.4).Z(),
    // 分岔：一道从左来的弹道在中间分成两股，各带一个箭头
    fork: (p) => p.M(-9.4, 0).L(-1, 0).M(-1, 0).L(6.6, -6.4).M(-1, 0).L(6.6, 6.4).M(3, -7).L(7.4, -6.8).L(6.4, -2.6).M(3, 7).L(7.4, 6.8).L(6.4, 2.6),
    // 溅击：中间一个打击点，外面三道溅开的弧
    splash: (p) => { p.E(0, 0, 2.6); for (let i = 0; i < 3; i++) { const a0 = (i / 3) * TAU - Math.PI / 2 - 0.42; for (let j = 0; j <= 4; j++) { const a = a0 + (j / 4) * 0.84; p[j ? 'L' : 'M'](Math.cos(a) * 8.2, Math.sin(a) * 8.2); } } return p; },
    // 断命：一截见底的生命条，被一刀斜着斩断
    cull: (p) => p.R(-9.4, -3, 18.8, 6, 1.2).M(-9.4, 0).L(-5.4, 0).M(-3, -9).L(3, 9),
    // 化元：两道首尾相接的弧形箭头（一圈循环）
    convert: (p) => { for (let k = 0; k < 2; k++) { const a0 = k * Math.PI + 0.35; for (let j = 0; j <= 6; j++) { const a = a0 + (j / 6) * 2.3; p[j ? 'L' : 'M'](Math.cos(a) * 7.6, Math.sin(a) * 7.6); } const a = a0 + 2.3, c = Math.cos(a), s = Math.sin(a), x = c * 7.6, y = s * 7.6; p.M(x - s * 3 + c * 2.2, y + c * 3 + s * 2.2).L(x, y).L(x - s * 3 - c * 2.2, y + c * 3 - s * 2.2); } return p; },
    // 渊缚：一个空心圆，四道从外往里的短箭头
    bind: (p) => { p.E(0, 0, 3.4); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4, c = Math.cos(a), s = Math.sin(a); p.M(c * 9.6, s * 9.6).L(c * 5.6, s * 5.6).M(c * 5.6 - s * 1.8 + c * 1.8, s * 5.6 + c * 1.8 + s * 1.8).L(c * 5.6, s * 5.6).L(c * 5.6 + s * 1.8 + c * 1.8, s * 5.6 - c * 1.8 + s * 1.8); } return p; },
  };
  const GLYPH_FILL = { fire: 1, light: 1, stagger: 1, ailment: 1, frugal: 1, brutal: 1, serrate: 1, bleed: 1 }; // 这些符号画成实心
  const SUP_TINT = {
    multi: '#ffb066', pierce: '#b9c6dc', chain: '#ffe45e', expanse: '#7fe0c0', haste: '#7ed67a', fire: '#ff7a2c', cold: '#86d8ff', light: '#ffe45e',
    breach: '#5b7bff', // 破障（enemy-resist）
    brutal: '#e2705a', precise: '#ffd75e', leech: '#ff6a8a', echo: '#c7a6ff', stagger: '#f2e6b0', ailment: '#b6e05c', frugal: '#6fb2ff',
    m_dmg: '#3fe0c8', m_life: '#d2b47a', m_horde: '#e28ad6', m_speed: '#ff5a46', chaos: '#f03cb4', lasting: '#9be0e6',
    narrow: '#d9a441', farshot: '#9fc3ff', swell: '#b48cff', charge: '#5fe0e8', blaze: '#ff5a3c', deepfreeze: '#bfe8ff', surge: '#fff38a',
    serrate: '#d0645a', // 开刃（skill-expand）
    fork: '#ffa0d0', splash: '#e08a5a', cull: '#e05a7a', convert: '#8ee0a0',
  };
  // 仆从辅助宝石的 id 由数据那边定；按 id 认不出时按名字认，两边怎么起名都对得上
  const SUP_BY_NAME = { 驭灵: 'm_dmg', 坚骨: 'm_life', 群聚: 'm_horde', 狂怒: 'm_speed' };
  function supKey(id) {
    if (GLYPH[id]) return id;
    const sp = G.SUPPORTS && G.SUPPORTS[id];
    return (sp && SUP_BY_NAME[sp.name]) || id;
  }
  const AIL = { burn: ['fire', '#ff8a3c'], chill: ['cold', '#86d8ff'], freeze: ['freeze', '#d6f3ff'], shock: ['light', '#ffe45e'], stun: ['stagger', '#ffffff'], bind: ['bind', '#ff6ad2'], bleed: ['bleed', '#d0645a'] };

  function drawGlyph(g, name, col, m, w) {
    const tr = GLYPH[name];
    if (!tr) return;
    const fill = !!GLYPH_FILL[name];
    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.beginPath();
    tr(pen(g, m));
    g.lineWidth = (w || 2.3) + 2.6;
    g.strokeStyle = 'rgba(12,7,5,0.92)';
    g.stroke();
    g.shadowColor = col;
    g.shadowBlur = 3 * U;
    if (fill) {
      g.fillStyle = col;
      g.fill();
      g.shadowBlur = 0;
      g.lineWidth = 1;
      g.strokeStyle = col;
      g.stroke();
    } else {
      g.lineWidth = w || 2.3;
      g.strokeStyle = col;
      g.stroke();
    }
    g.restore();
  }

  // 辅助宝石：银托 + 按宝石染色的圆形刻面石 + 白色刻纹
  function drawSupport(g, id) {
    id = supKey(id);
    const col = SUP_TINT[id] || '#d8d8e0';
    const oct = [];
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + Math.PI / 8; oct.push(Math.cos(a) * 21.5, Math.sin(a) * 21.5); }
    glow(g, (p) => p.E(0, 0, 21), col, { blur: 6, core: col });
    solid(g, (p) => p.E(0, 0, 24.5), '#c9d0dc', { hi: 0.5, lo: 0.5, bevel: 1.6 });
    solid(g, (p) => p.E(0, 0, 20), dark(col, 0.42), { hi: 0.25, lo: 0.4, bevel: 2, lw: 1.9, shine: 0.3 });
    g.save();
    g.beginPath();
    pen(g).P(oct.map((v) => v * 0.6));
    g.fillStyle = rgba(col, 0.38);
    g.fill();
    g.restore();
    line(g, (p) => { for (let i = 0; i < 16; i += 2) p.M(oct[i] * 0.93, oct[i + 1] * 0.93).L(oct[i] * 0.6, oct[i + 1] * 0.6); }, rgba('#ffffff', 0.22), 0.9);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4; solid(g, (p) => p.E(Math.cos(a) * 22.6, Math.sin(a) * 22.6, 2.3), '#eef2f8', { bevel: 0, lw: 1.4 }); }
    drawGlyph(g, id, '#ffffff', rot(0, 1.16, 0, 0), 2.2);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.ellipse(-8.4, -11, 4.4, 2, -0.7, 0, TAU);
    g.fill();
  }

  // 无铭技能宝石：素银的六棱晶柱套两道银箍，正面一圈还没刻字的虚线印记
  function drawBlank(g) {
    const col = G.BLANK_GEM ? G.BLANK_GEM.crystal : '#dfe6f0';
    const body = [0, -27, 11, -16, 11, 12, 0, 24, -11, 12, -11, -16];
    glow(g, (p) => p.P(body), '#e9e2ff', { blur: 8, core: col });
    solid(g, (p) => p.P(body), col, { hi: 0.6, lo: 0.4, shine: 0.55 });
    // 左右两个侧面压暗一点，中间是正面
    g.save();
    g.beginPath();
    pen(g).P([0, -27, -11, -16, -11, 12, 0, 24, -4, 12, -4, -16]);
    g.fillStyle = 'rgba(40,46,70,0.18)';
    g.fill();
    g.beginPath();
    pen(g).P([0, -27, 11, -16, 11, 12, 0, 24, 4, 12, 4, -16]);
    g.fillStyle = 'rgba(40,46,70,0.32)';
    g.fill();
    g.restore();
    line(g, (p) => p.M(0, -27).L(-4, -16).L(-4, 12).L(0, 24).M(0, -27).L(4, -16).L(4, 12).L(0, 24), rgba('#ffffff', 0.55), 0.9);
    // 两道银箍
    // 两道银箍：带一点弧度，像是套在晶柱上
    for (const y of [-10, 8]) solid(g, (p) => p.M(-12.6, y - 2).Q(0, y + 1.4, 12.6, y - 2).L(12.6, y + 1.2).Q(0, y + 4.6, -12.6, y + 1.2).Z(), C.silver, { hi: 0.5, lo: 0.5, bevel: 0.9, lw: 1.6 });
    // 空着的印记：虚线小圆，透着一点珍珠色的光
    glow(g, (p) => p.E(0, -0.6, 2.2), '#e2ccff', { blur: 4, core: rgba('#f4ecff', 0.7) });
    line(g, (p) => p.E(0, -0.6, 3.6), rgba('#7b6fae', 0.95), 1.1, null, [1.5, 1.3]);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.ellipse(-6.4, -12 - 6, 1.6, 3.4, 0.25, 0, TAU);
    g.fill();
    spark(g, 13.5, -20, 5, '#efe6ff');
  }

  // =====================================================================
  // 生成与缓存
  // =====================================================================
  const cache = {}; // key → data URL
  const ruled = {}; // key → 已写进样式表
  let sheet = null;

  // 两张画布都用 CPU 画布（willReadFrequently）：toDataURL 不用等 GPU 把排着的 3D 帧画完再回读，
  // 软件渲染（SwiftShader）下一张图标从约半秒的等待降到十几毫秒；画法和结果不变（同 assets.js）
  const CTX = { willReadFrequently: true };
  function render(draw, shadow) {
    const a = document.createElement('canvas');
    a.width = a.height = PX;
    const g = a.getContext('2d', CTX);
    g.setTransform(U, 0, 0, U, PX / 2, PX / 2);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    draw(g);
    if (shadow === 0) return a.toDataURL('image/png');
    // 整体压一层投影，在花哨的底色上也立得住
    const b = document.createElement('canvas');
    b.width = b.height = PX;
    const h = b.getContext('2d', CTX);
    h.shadowColor = 'rgba(0,0,0,0.8)';
    h.shadowBlur = 3 * U;
    h.shadowOffsetY = 1.2 * U;
    h.drawImage(a, 0, 0);
    return b.toDataURL('image/png');
  }

  // 有自己图标的烬铸（物品图标键 it-uq-<id>）；别的烬铸照旧按「部位 + 基底 + 档次」取键
  const UQ_DRAW = {
    // 长明：第三阶的提灯，灯罩里的火更亮，旁边一点星芒
    changming(g) {
      lanternIcon(g, 2, true);
    },
    // 星蚀：暗银的杖身，杖头一圈镂空的托爪夹着一块近黑的星核，外圈品红的裂光
    xingshi(g) {
      const m = rot(45, 1.12, -2, 2);
      tube(g, (p) => p.M(0, 22).L(0, -10), '#5a5468', 3.8, { m });
      solid(g, (p) => p.R(-3, 15, 6, 3, 1), C.silver, { m, bevel: 1 });
      solid(g, (p) => p.R(-3.2, -11, 6.4, 3, 1), C.silver, { m, bevel: 1 });
      solid(g, (p) => p.P([-3, -10, -8, -18, -6, -25, -2.6, -19, 2.6, -19, 6, -25, 8, -18, 3, -10]), '#4a4458', { m, bevel: 1.2 });
      glow(g, (p) => p.E(0, -19, 6.6), CH.rim, { m, blur: 9, core: CH.rim });
      solid(g, (p) => p.E(0, -19, 5.2), CH.core, { m, hi: 0.1, lo: 0.2, bevel: 0.8, lw: 1.8 });
      glow(g, (p) => p.M(-5.6, -23).L(-2.2, -20.4).M(5.4, -15).L(2.4, -17.6).M(4.8, -24).L(2, -21), CH.hi, { m, stroke: 1.1, blur: 3, core: CH.hi });
      spark(g, 12.6, -17.6, 4.8, CH.hi);
    },
  };
  // =====================================================================
  // 渊契（物品图标键 it-rq-<id>）：同一套画法，多数在这个部位的基底剪影上叠机制的记号；部位缩放照 ITEM_SCALE
  // =====================================================================
  // 在 (x, y) 处按 s 倍、deg 度画一遍某个基底（复用上面的剪影）
  const under = (g, fn, x, y, s, deg) => {
    g.save();
    g.translate(x, y);
    if (deg) g.rotate((deg * Math.PI) / 180);
    g.scale(s, s);
    fn();
    g.restore();
  };
  const RQ_DRAW = {
    // 磐踵：厚重铁胫甲侧影，鞋底一圈往外裂开的地纹，三道橙白冲击弧
    panzhong(g) {
      for (const [r, a] of [[30, 0.45], [25, 0.7], [20, 0.95]]) glow(g, (p) => p.M(-r, 20).Q(0, 20 + r * 0.42, r, 20), '#ffc070', { stroke: 1.4, blur: 4, core: rgba('#fff0d0', a) });
      line(g, (p) => p.M(-27, 23).L(-21, 20.5).L(-17, 24).M(27, 23).L(21, 20.5).L(17, 24.5).M(-6, 27.5).L(-1, 24).L(4, 27.8), rgba('#ffb050', 0.95), 1.5);
      under(g, () => drawBoots(g, 1), 0, -3, 0.9);
      solid(g, (p) => p.M(-12.4, -12).L(4, -12.8).L(5, -6).L(-12.6, -5).Z(), C.ironD, { bevel: 1.2, lw: 1.8 });
      solid(g, (p) => p.R(-14, 14.5, 36, 5, 1.4), '#4a4650', { bevel: 1, lw: 1.8 });
      glow(g, (p) => p.E(-4, -16.5, 2), '#ffb050', { blur: 5, core: '#ffe2b0' });
    },
    // 怒潮：铁护手攥成拳，拳心卷起一道浪形白色旋流，指缝溢出三滴蓝白水沫
    nuchao(g) {
      under(g, () => drawGloves(g, 1), 0, 2, 0.92);
      solid(g, (p) => p.R(-10.6, -16, 20.4, 9, 3.4), C.ironD, { bevel: 1.2, lw: 1.9 }); // 握拳时蜷起的指节
      line(g, (p) => p.M(-5.6, -16).L(-5.6, -7.4).M(-0.6, -16).L(-0.6, -7.4).M(4.4, -16).L(4.4, -7.4), rgba('#000000', 0.45), 1.1);
      glow(g, (p) => p.M(-9, 2).C(-9, -8, 7, -9, 7, -1).C(7, 5, -1, 6, -1, 0.5).C(-1, -2.6, 3.6, -2.4, 3.4, 0.4), '#bfe4ff', { stroke: 2.4, blur: 6, core: '#f4fbff' });
      glow(g, (p) => p.M(-12, 4).Q(-6, 0, 0, 4).Q(6, 8, 12, 4), '#9fd0ff', { stroke: 1.5, blur: 4, core: rgba('#e8f6ff', 0.9) });
      for (const [x, y] of [[-8, -21], [-2.6, -22.5], [3, -21.6]]) glow(g, (p) => p.M(x, y - 3.4).Q(x + 2.2, y, x, y + 1.6).Q(x - 2.2, y, x, y - 3.4).Z(), '#9fd0ff', { blur: 4, core: '#eef8ff' });
    },
    // 断岳：宽腰带，带扣是一块裂成两半的山形铁片，裂缝透红光
    duanyue(g) {
      tube(g, (p) => p.M(-27, -4).Q(0, 10, 27, -4), C.leatherD, 12, { cap: 'butt' });
      line(g, (p) => p.M(-25, -8.6).Q(0, 5.6, 25, -8.6).M(-25, 0.6).Q(0, 14.4, 25, 0.6), rgba('#2a160a', 0.55), 0.9, null, [2.2, 2]);
      glow(g, (p) => p.M(0.4, -15).L(-1.6, -7).L(1.4, 0).L(-1, 8).L(0.6, 14), '#ff4a2a', { stroke: 2.6, blur: 8, core: '#ffb080' });
      solid(g, (p) => p.P([-1.4, -15.5, -4, -10, -8.5, -12.5, -13, -3, -14, 12, -1.4, 12, -3.4, 7.6, -0.6, 0, -3.2, -7]), C.ironD, { bevel: 1.4 });
      solid(g, (p) => p.P([1.8, -15.5, 6.4, -6, 9.4, -9, 14, 1, 14.6, 12, 2.2, 12, 4.2, 7.6, 1.6, 0, 4, -7.2]), C.iron, { bevel: 1.4 });
      line(g, (p) => p.M(-10.5, 2).L(-6.5, -2.6).M(8.6, 4).L(11.5, 0), rgba('#000000', 0.4), 1);
    },
    // 千目：头盔正面一圈七只竖眼，只有中间那只睁开，金色瞳孔
    qianmu(g) {
      drawHelm(g, 1);
      for (let i = -3; i <= 3; i++) {
        if (!i) continue;
        const x = i * 4.4, y = 4.6 + Math.abs(i) * 0.5 - 13;
        line(g, (p) => p.M(x, y - 2.6).Q(x + 1.2, y, x, y + 2.6), rgba('#1c232b', 0.85), 1.4);
      }
      solid(g, (p) => p.M(0, -14.5).Q(3.6, -8.6, 0, -2.6).Q(-3.6, -8.6, 0, -14.5).Z(), '#f4ecd8', { bevel: 0.8, lw: 1.6 });
      glow(g, (p) => p.E(0, -8.6, 1.6, 2.9), '#e9b949', { blur: 6, core: '#ffd75e' });
      g.save();
      g.beginPath();
      pen(g).E(-0.5, -9.8, 0.6);
      g.fillStyle = '#ffffff';
      g.fill();
      g.restore();
    },
    // 回旋：骨坠上缠一枚弯月回旋刃，刃尾拖一道折返的虚线弧
    huixuan(g) {
      drawAmulet(g, 0);
      line(g, (p) => p.M(17, 6).C(26, -4, 22, -20, 9, -18).C(1, -17, -1, -10, 3, -6), rgba('#e6dfd0', 0.85), 1.4, null, [2.4, 2.2]);
      solid(g, (p) => p.M(-12, 2).Q(0, -8, 14, 4).Q(2, -2, -8, 10).Q(-6, 5, -12, 2).Z(), C.steel, { bevel: 1.1, lw: 1.8 });
      glow(g, (p) => p.M(-9, 4.4).Q(1, -4, 11.6, 3.8), '#ffffff', { stroke: 0.9, blur: 3, core: '#ffffff' });
      spark(g, 14, 4, 4.2, '#ffffff');
    },
    // 陨织袍：深色长袍，下摆缀小星，胸口一颗拖尾陨星斜着划下
    zhuixing(g) {
      const robe = '#2e2a48', robeD = '#201c34';
      solid(g, (p) => p.M(-10, -21).Q(0, -14, 10, -21).L(19, -15).L(21, -3).L(15, -2).L(19, 25).L(-19, 25).L(-15, -2).L(-21, -3).L(-19, -15).Z(), robe, {});
      solid(g, (p) => p.M(-10, -21).Q(0, -14, 10, -21).L(6, -12).Q(0, -8, -6, -12).Z(), robeD, { bevel: 1, lw: 1.8 });
      line(g, (p) => p.M(0, -10).L(0, 25).M(-18, 19).Q(0, 23, 18, 19), rgba('#000000', 0.45), 1.2);
      for (const [x, y, r] of [[-13, 21.5, 2.4], [-5, 20.8, 1.8], [4.4, 21, 2.2], [12.6, 21.6, 1.8], [-9, 16, 1.4], [9, 16.4, 1.4]]) spark(g, x, y, r, '#ffe2a0');
      glow(g, (p) => p.M(12, -14).Q(4, -8, -3.4, 2).L(-1.4, 3.6).Q(6, -6, 13.4, -12.4).Z(), '#ff7a2c', { blur: 6, core: rgba('#ffc890', 0.85) });
      gem(g, -3.4, 3.6, 3.6, '#ff8a3c', 6, null, { glow: 7 });
      spark(g, -3.4, 3.6, 3.4, '#ffffff');
    },
    // 电桥：雷纹戒上方两颗小电珠，之间一道锯齿电弧，弧下两道平行细光
    dianqiao(g) {
      under(g, () => drawRing(g, 2), 0, 5, 0.86);
      line(g, (p) => p.M(-10, -15.4).L(10, -15.4).M(-9, -13.2).L(9, -13.2), rgba('#fff4b0', 0.8), 0.9);
      glow(g, (p) => p.M(-11, -22).L(-6, -19).L(-3, -25).L(1, -19.6).L(4, -25.4).L(7, -20).L(11, -22), '#ffe45e', { stroke: 1.7, blur: 6, core: '#fffbe0' });
      for (const x of [-12.5, 12.5]) {
        glow(g, (p) => p.E(x, -22, 3.2), '#ffe45e', { blur: 6, core: '#ffe45e' });
        solid(g, (p) => p.E(x, -22, 2.6), '#fff0a0', { hi: 0.6, lo: 0.3, bevel: 0.8, lw: 1.4 });
      }
    },
    // 异变：星芒坠中心一颗三色交卷的圆珠（橙、冰蓝、黄），外圈白色硬边
    yibian(g) {
      drawAmulet(g, 2);
      const cx = 0, cy = 10, r = 6.8;
      glow(g, (p) => p.E(cx, cy, r + 0.8), '#ffffff', { blur: 6, core: '#ffffff' });
      const cols = ['#ff7a2c', '#86d8ff', '#ffe45e'];
      for (let i = 0; i < 3; i++) {
        const a0 = (i / 3) * TAU - Math.PI / 2, a1 = a0 + TAU / 3;
        g.save();
        g.beginPath();
        g.moveTo(cx, cy);
        g.arc(cx, cy, r, a0, a1);
        // 交卷：每一瓣往下一瓣里卷进去一点
        g.quadraticCurveTo(cx + Math.cos(a1 - 0.6) * r * 0.5, cy + Math.sin(a1 - 0.6) * r * 0.5, cx, cy);
        g.fillStyle = cols[i];
        g.fill();
        g.restore();
      }
      line(g, (p) => p.E(cx, cy, r), '#ffffff', 1.6);
      line(g, (p) => p.E(cx, cy, r + 1.4), INK, 1.2);
      g.save();
      g.beginPath();
      pen(g).E(cx - 2.2, cy - 2.4, 1.2);
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.fill();
      g.restore();
    },
    // 骸王冠：骨冠，三根肋骨做冠尖，正中一只发青光的眼窝
    haiwang(g) {
      for (const [x, h, lean] of [[-11, 18, -0.35], [11, 18, 0.35], [0, 25, 0]]) {
        solid(g, (p) => p.M(x - 3, 2).Q(x - 3 + lean * 10, -h * 0.55, x + lean * 14, -h).Q(x + 3 + lean * 6, -h * 0.5, x + 3, 2).Z(), C.bone, { bevel: 1.1, lw: 1.9 });
        line(g, (p) => p.M(x - 1.4 + lean * 3, -h * 0.25).L(x + 1.4 + lean * 3, -h * 0.3).M(x - 1 + lean * 6, -h * 0.5).L(x + 1.2 + lean * 6, -h * 0.55), dark(C.bone, 0.45), 0.9);
      }
      solid(g, (p) => p.M(-19, 0).Q(0, -6, 19, 0).L(18, 14).Q(0, 9, -18, 14).Z(), C.bone, {});
      line(g, (p) => p.M(-17, 4.4).Q(0, -1, 17, 4.4), dark(C.bone, 0.4), 1);
      solid(g, (p) => p.M(0, 0.6).Q(5.6, 3, 4.6, 7.6).Q(0, 10.6, -4.6, 7.6).Q(-5.6, 3, 0, 0.6).Z(), '#1a1416', { hi: 0.1, lo: 0.2, bevel: 0.8, lw: 1.6 });
      glow(g, (p) => p.E(0, 5.4, 2.2), ALLY, { blur: 8, core: '#c4fff0' });
      for (const x of [-12, 12]) solid(g, (p) => p.E(x, 6.8, 1.6), dark(C.bone, 0.3), { bevel: 0, lw: 1.2 });
    },
    // 同殇甲：胸甲正中两只交扣的骨手，一道青色细线从胸口牵出甲外
    tongshang(g) {
      drawBody(g, 1);
      glow(g, (p) => p.M(1, 0).Q(14, -3, 20, 8).Q(24, 14, 28, 12), ALLY, { stroke: 1.2, blur: 5, core: '#c4fff0' });
      const hand = (sx) => {
        const m = [sx, 0, 0, 1, 0, 0];
        solid(g, (p) => p.M(-12, 6).Q(-9, -1, -3, -2).L(4, -5.5).Q(5.6, -5, 4.6, -3.4).L(0, 0).L(5, -1.6).Q(6.6, -1, 5.6, 0.6).L(0.6, 2.4).L(5, 2.6).Q(6, 3.6, 4.6, 4.6).L(-1, 5.2).Q(-6, 9, -12, 9).Z(), C.bone, { m, bevel: 0.9, lw: 1.6 });
      };
      hand(1);
      hand(-1);
      glow(g, (p) => p.E(0, 1.6, 1.8), ALLY, { blur: 5, core: '#c4fff0' });
    },
    // 招魂带：符文腰带，带扣挂一串三枚骨铃，铃下飘青色魂丝
    zhaohun(g) {
      drawBelt(g, 2);
      for (const [x, y] of [[-6, 13], [0, 15.5], [6, 13]]) {
        line(g, (p) => p.M(x, 6).L(x, y - 3), rgba('#2a2230', 0.9), 1.2);
        solid(g, (p) => p.M(x - 3.2, y + 2.4).Q(x - 3, y - 3.6, x, y - 3.8).Q(x + 3, y - 3.6, x + 3.2, y + 2.4).Z(), C.bone, { bevel: 0.8, lw: 1.5 });
        glow(g, (p) => p.M(x, y + 3).Q(x + 2.6, y + 7, x - 0.6, y + 10).Q(x - 2.4, y + 12.6, x + 0.6, y + 14.4), ALLY, { stroke: 1, blur: 4, core: rgba('#c4fff0', 0.9) });
      }
    },
    // 引力核：灵石戒的戒面是一颗近黑小球，三道品红轨道环绕，戒圈被拉弯
    yinli(g) {
      solid(g, (p) => p.M(-15, 7).C(-16, 22, 16, 22, 15, 7).C(14, 0, 6, -2, 0, -5).C(-6, -2, -14, 0, -15, 7).Z()
        .M(-9.6, 8).C(-10, 16, 10, 16, 9.6, 8).C(9, 3.6, 4, 2, 0, 0.4).C(-4, 2, -9, 3.6, -9.6, 8).Z(), C.stone, { rule: 'evenodd', bevel: 1.6 });
      for (const a of [-28, 30, 88]) line(g, (p) => p.E(0, 0, 13, 4.2), rgba(CH.rim, 0.95), 1.3, rot(a, 1, 0, -12));
      glow(g, (p) => p.E(0, -12, 6.6), CH.rim, { blur: 9, core: CH.rim });
      solid(g, (p) => p.E(0, -12, 5.6), CH.core, { hi: 0.1, lo: 0.2, bevel: 0.8, lw: 1.8 });
      g.save();
      g.beginPath();
      pen(g).E(-1.8, -14, 1);
      g.fillStyle = CH.hi;
      g.fill();
      g.restore();
    },
    // 渊缚链：护手攥一截黑铁链，链环里透品红光，链尾断开
    yuanfu(g) {
      under(g, () => drawGloves(g, 2), -3, 1, 0.9);
      const links = [[-22, 14], [-14, 9], [-6, 4], [10, -5], [17, -10], [23, -15.5]];
      links.forEach(([x, y], i) => {
        const m = rot(-32 + (i % 2 ? 60 : 0), 1, x, y);
        glow(g, (p) => p.E(0, 0, 3.2, 1.4), CH.rim, { m, blur: 5, core: CH.rim });
        solid(g, (p) => p.E(0, 0, 4.8, 3).E(0, 0, 3, 1.2), '#2a2630', { m, rule: 'evenodd', bevel: 1, lw: 1.6 });
      });
      // 断开的最后一环
      solid(g, (p) => p.M(26.5, -19).Q(30, -22, 28.6, -24.6).L(27, -23.4).Q(27.6, -21.6, 25.4, -20.2).Z(), '#2a2630', { bevel: 0.6, lw: 1.4 });
      spark(g, 27, -18, 3, CH.hi);
    },
    // 熔掌（烈印·巨像）：粗铁护手攥着，指节铁片裂开透橙光，指尖垂下两滴熔渣
    rongzhang(g) {
      under(g, () => drawGloves(g, 1), 0, 2, 0.92);
      solid(g, (p) => p.R(-10.6, -16, 20.4, 9, 3.4), C.ironD, { bevel: 1.2, lw: 1.9 });
      glow(g, (p) => p.M(-8, -15).L(-5.4, -11.6).L(-6.6, -8.4).M(1, -15.4).L(-0.6, -12).L(1.8, -8.2).M(7.4, -14.6).L(5.6, -11).L(6.8, -8.6), C.fire, { stroke: 1.5, blur: 5, core: '#ffd8a8' });
      line(g, (p) => p.M(-5.6, -16).L(-5.6, -7.4).M(-0.6, -16).L(-0.6, -7.4).M(4.4, -16).L(4.4, -7.4), rgba('#000000', 0.4), 1);
      for (const [x, y, r] of [[-6.6, -21.5, 2.2], [3.8, -23, 1.7]]) glow(g, (p) => p.M(x, y - r * 1.8).Q(x + r, y, x, y + r).Q(x - r, y, x, y - r * 1.8).Z(), C.fire, { blur: 5, core: '#ffc890' });
      solid(g, (p) => p.R(-12, 4, 24, 4, 1.2), '#4a4650', { bevel: 0.8, lw: 1.6 });
    },
    // 霜绡（烈印·霜织者）：冰蓝的织衫，衣面一层细细的经纬，胸口斜飞出三枚两头尖的冰梭
    shuangxiao(g) {
      const silk = '#5a86a8', silkD = '#3c5f7c';
      solid(g, (p) => p.M(-10, -21).Q(0, -15, 10, -21).L(19, -15).L(21, -3).L(15, -2).L(17, 24).L(-17, 24).L(-15, -2).L(-21, -3).L(-19, -15).Z(), silk, {});
      solid(g, (p) => p.M(-10, -21).Q(0, -15, 10, -21).L(6, -13).Q(0, -9, -6, -13).Z(), silkD, { bevel: 1, lw: 1.8 });
      const weave = (p) => {
        for (let x = -12; x <= 12; x += 4) p.M(x, -6).L(x, 22);
        for (let y = -2; y <= 20; y += 4) p.M(-14, y).L(14, y);
        return p;
      };
      line(g, weave, rgba('#cfeeff', 0.28), 0.7);
      line(g, (p) => p.M(0, -11).L(0, 24), rgba('#000000', 0.35), 1.1);
      for (const [x, y, a, sc] of [[8, -4, -38, 1], [15, -10, -38, 0.85], [20.5, -15.5, -38, 0.7]]) {
        const m = rot(a, sc, x, y);
        glow(g, (p) => p.M(-6, 0).L(0, -1.8).L(6, 0).L(0, 1.8).Z(), C.cold, { m, blur: 5, core: '#eaf8ff' });
        line(g, (p) => p.M(-6, 0).L(6, 0), rgba('#ffffff', 0.85), 0.8, m);
      }
    },
    // 司雷盔（烈印·监察者）：铁盔正面一道竖着的观察缝透出黄光，盔顶两侧各蹦出一小道锯齿电
    silei(g) {
      drawHelm(g, 2);
      solid(g, (p) => p.R(-2.2, -16, 4.4, 15, 1.6), '#1a1c22', { hi: 0.05, lo: 0.2, bevel: 0.6, lw: 1.5 });
      glow(g, (p) => p.M(0, -14.6).L(0, -2.4), C.light, { stroke: 1.8, blur: 6, core: '#fffbe0' });
      for (const s of [-1, 1]) glow(g, (p) => p.M(s * 13, -14).L(s * 16.5, -18.5).L(s * 14.6, -20).L(s * 19, -25.5), C.light, { stroke: 1.4, blur: 5, core: '#fffbe0' });
      spark(g, 0, -15.6, 2.8, '#ffffff');
    },
    // 渊轮（烈印·烬渊之主）：赤铜戒上方一只三格的小轮，轮缘品红；两格的余火亮着，一格还暗
    yuanlun(g) {
      under(g, () => drawRing(g, 0), 0, 6, 0.84);
      const cy = -13, R = 9.6;
      glow(g, (p) => p.E(0, cy, R + 0.6), CH.rim, { stroke: 1.4, blur: 6, core: CH.rim });
      solid(g, (p) => p.E(0, cy, R).E(0, cy, R - 3.4), '#2a2230', { rule: 'evenodd', bevel: 1, lw: 1.6 });
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * TAU) / 3, x = Math.cos(a) * (R - 1.7), y = cy + Math.sin(a) * (R - 1.7);
        line(g, (p) => p.M(Math.cos(a + Math.PI / 3) * (R - 3.4), cy + Math.sin(a + Math.PI / 3) * (R - 3.4)).L(Math.cos(a + Math.PI / 3) * R, cy + Math.sin(a + Math.PI / 3) * R), INK, 1.2);
        if (i < 2) glow(g, (p) => p.E(x, y, 1.5), C.ember, { blur: 5, core: '#ffd8a8' });
        else solid(g, (p) => p.E(x, y, 1.3), '#4a3a44', { bevel: 0, lw: 1 });
      }
      solid(g, (p) => p.E(0, cy, 2.6), CH.core, { hi: 0.1, lo: 0.2, bevel: 0.6, lw: 1.4 });
    },
    // 沉星（烈印·衔星巨兽）：厚靴踩着一颗小坠星，脚下三道往里收的弧（往回拽）
    chenxing(g) {
      for (const [r, a] of [[28, 0.45], [22, 0.7], [16, 0.95]]) {
        glow(g, (p) => p.M(-r, 18).Q(0, 18 + r * 0.38, r, 18), '#8ad0ff', { stroke: 1.3, blur: 4, core: rgba('#e4f6ff', a) });
        for (const s of [-1, 1]) line(g, (p) => p.M(s * r * 0.82, 18 + r * 0.06).L(s * (r * 0.82 - 2.4), 18 + r * 0.16 - 1.6).M(s * r * 0.82, 18 + r * 0.06).L(s * (r * 0.82 - 2.8), 18 + r * 0.02 + 1), rgba('#cfeeff', a), 1);
      }
      under(g, () => drawBoots(g, 2), 0, -4, 0.88);
      glow(g, (p) => p.E(0, 22, 4.4), '#ffe2a0', { blur: 8, core: '#fff4d8' });
      solid(g, (p) => p.P([0, 17.4, 1.4, 20.6, 4.6, 22, 1.4, 23.4, 0, 26.6, -1.4, 23.4, -4.6, 22, -1.4, 20.6]), '#ffe2a0', { bevel: 0.4, lw: 1.2 });
    },
    // 熄烛冠（巅峰，D5）：黑铁冠，冠上一圈熄灭的烛芯，只有一根冒着细细的灰烟，冠下的阴影里两点冷光
    xizhu(g) {
      solid(g, (p) => p.M(-20, 6).Q(0, 0, 20, 6).L(17, 22).Q(0, 17, -17, 22).Z(), '#141018', { hi: 0.08, lo: 0.2, bevel: 0.6, lw: 1.6 });
      for (const x of [-6, 6]) glow(g, (p) => p.E(x, 13.5, 1.8, 1.1), '#9fd8ff', { blur: 6, core: '#eef8ff' });
      const wax = [[-16, 9], [-8, 12], [0, 14], [8, 11], [16, 8]];
      for (const [x, h] of wax) {
        solid(g, (p) => p.R(x - 2.6, 1 - h, 5.2, h, 1), '#d8ccb4', { hi: 0.35, lo: 0.45, bevel: 0.8, lw: 1.5 });
        line(g, (p) => p.M(x, 1 - h).L(x + 0.4, -2 - h), '#1a1416', 1.3);
      }
      // 只有一根还冒着细烟（右数第二根），烛芯头上一粒将熄的余火
      line(g, (p) => p.M(8.4, -14).C(11, -18, 6, -21, 9, -25).C(12, -28, 8, -30, 10, -33), rgba('#b8b4c0', 0.75), 1.3, null, [2.4, 1.6]);
      glow(g, (p) => p.E(8.4, -13.4, 1.2), '#ff9a4a', { blur: 4, core: '#ffd8a8' });
      solid(g, (p) => p.M(-23, 0).Q(0, -6, 23, 0).L(22, 8).Q(0, 2, -22, 8).Z(), C.ironD, { bevel: 1.3, lw: 1.9 });
      for (const x of [-12, -4, 4, 12]) solid(g, (p) => p.M(x - 2, -2.6).L(x, -7.4).L(x + 2, -2.6).Z(), C.iron, { bevel: 0.5, lw: 1.3 });
      line(g, (p) => p.M(-21, 4.4).Q(0, -1.4, 21, 4.4), rgba('#000000', 0.45), 1);
    },
    // 双生坠（巅峰，D5）：两片背靠背的半月，一片暖金、一片冷青，接缝一道白光；顶上一个挂环
    shuangsheng(g) {
      tube(g, (p) => p.M(-9, -27).Q(0, -33, 9, -27), C.ironD, 1.8);
      solid(g, (p) => p.E(0, -20, 3.2).E(0, -20, 1.6), C.iron, { rule: 'evenodd', bevel: 0.6, lw: 1.4 });
      glow(g, (p) => p.M(0, -16).C(-7, -8, -7, 8, 0, 16).C(7, 8, 7, -8, 0, -16).Z(), '#ffffff', { stroke: 1.6, blur: 7, core: '#ffffff' });
      solid(g, (p) => p.M(-1.2, -17).C(-25, -17, -25, 17, -1.2, 17).C(-10, 9, -10, -9, -1.2, -17).Z(), '#e8b050', { hi: 0.4, bevel: 1.4, lw: 1.9 });
      solid(g, (p) => p.M(1.2, -17).C(25, -17, 25, 17, 1.2, 17).C(10, 9, 10, -9, 1.2, -17).Z(), '#4ac4d0', { hi: 0.4, bevel: 1.4, lw: 1.9 });
      line(g, (p) => p.M(-16, -6).Q(-18, 0, -16, 6), rgba('#fff2d0', 0.7), 1);
      line(g, (p) => p.M(16, -6).Q(18, 0, 16, 6), rgba('#e0fbff', 0.7), 1);
      spark(g, 0, 0, 4, '#ffffff');
    },
  };
  // =====================================================================
  // 烛芯（异兆一期，熄烛者的开启材料）：同一根矮蜡烛头，烛芯上一粒余火，各带一个记号
  //   印：蜡身箍一圈印环；隙：蜡身裂开一道紫缝；誓：缠一道打结的绳；匣：插在一个小铁匣里
  // =====================================================================
  function fragCandle(g, col, y0) {
    const WAX = '#e8dcc4';
    solid(g, (p) => p.M(-11, y0).Q(-12, 2, -10, -8).Q(-6, -12, 0, -11).Q(7, -12, 10, -8).Q(12, 2, 11, y0).Q(0, y0 + 4, -11, y0).Z(), WAX, { hi: 0.25, lo: 0.4 });
    // 顶上淌下来的两道蜡泪
    solid(g, (p) => p.M(-7, -10).Q(-8, -2, -6, 2).Q(-4, 3, -4, -2).Q(-4, -8, -3, -11).Z(), lite(WAX, 0.25), { hi: 0.4, lw: 1.4, bevel: 0.8 });
    solid(g, (p) => p.M(5, -11).Q(6, -6, 7, -4).Q(9, -3, 8.6, -7).Q(8, -10, 8, -11).Z(), lite(WAX, 0.25), { hi: 0.4, lw: 1.4, bevel: 0.8 });
    // 烛芯 + 余火
    line(g, (p) => p.M(0, -11).Q(1.4, -15, 0.2, -18), '#2a2018', 2.4);
    glow(g, (p) => p.M(0.2, -29).Q(5.5, -22, 3, -17.5).Q(0.2, -15.4, -2.6, -17.6).Q(-5, -22, 0.2, -29).Z(), col, { blur: 9, core: lite(col, 0.45) });
    glow(g, (p) => p.E(0.4, -19.6, 1.8, 2.6), '#ffffff', { blur: 3, core: '#fffbe8' });
  }
  const FRAG_DRAW = {
    seal(g, col) {
      fragCandle(g, col, 20);
      solid(g, (p) => p.M(-12, 3).Q(0, 7, 12, 3).L(12, 9).Q(0, 13, -12, 9).Z(), dark(col, 0.2), { hi: 0.35, bevel: 1, lw: 1.8 });
      gem(g, 0, 8, 3.2, col, 4, null, { glow: 3, lw: 1.2 });
    },
    rift(g, col) {
      fragCandle(g, col, 20);
      glow(g, (p) => p.M(1, -10).L(-3, -3).L(2, 3).L(-2, 10).L(1, 19), col, { stroke: 2.2, blur: 6, core: lite(col, 0.5) });
      line(g, (p) => p.M(1, -10).L(-3, -3).L(2, 3).L(-2, 10).L(1, 19), rgba('#20142e', 0.9), 0.9);
    },
    vow(g, col) {
      fragCandle(g, col, 20);
      tube(g, (p) => p.M(-12, 4).Q(0, 9, 12, 4), '#8a5a34', 3.2);
      tube(g, (p) => p.M(-1, 6.6).Q(-6, 13, -4, 19), '#8a5a34', 2.6);
      tube(g, (p) => p.M(1, 6.6).Q(5, 12, 7, 17), '#8a5a34', 2.6);
      solid(g, (p) => p.E(0, 6.4, 3, 2.6), dark(col, 0.1), { hi: 0.4, bevel: 0.8, lw: 1.6 });
    },
    box(g, col) {
      fragCandle(g, col, 8);
      solid(g, (p) => p.M(-17, 4).L(17, 4).L(15, 22).L(-15, 22).Z(), '#6a6470', { hi: 0.3, lo: 0.5 });
      solid(g, (p) => p.M(-18.5, 1.5).L(18.5, 1.5).L(18.5, 6.5).L(-18.5, 6.5).Z(), '#8a8490', { hi: 0.35, bevel: 1, lw: 1.8 });
      line(g, (p) => p.M(-8, 7).L(-7.4, 21).M(8, 7).L(7.4, 21), rgba('#1a1620', 0.7), 1.4);
      gem(g, 0, 14, 3.4, col, 4, null, { glow: 3, lw: 1.2 });
    },
  };
  // =====================================================================
  // 触屏按钮（touch-icons）：翻滚、背包、技能、天赋、地图、名牌、菜单、换方向、互动。
  // 按钮只有 44 px 上下，图标约 30 px：形状要粗、件要少，描边比装备图标粗一档；1× 屏也认得出。
  // 用到时才画（触屏模式打开时），不进 keys()：桌面和低画质的图标预热列表不变
  // =====================================================================
  const UI_LW = 2.9; // 描边
  const UI_BONE = '#eadcbc'; // 菜单、换方向这类「界面零件」用骨白
  // 一段圆弧的点：圆心 (cx, cy)、半径 r、角度 a0 → a1（弧度，画布 y 朝下）
  const arcPts = (cx, cy, r, a0, a1, n) => {
    const out = [];
    for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
    return out;
  };
  // 粗弧形箭头：沿圆弧由细到粗，末端一个三角箭头（翻滚用实心彗尾，换方向用等宽的管）
  function arcArrow(g, cx, cy, r, a0, a1, w0, w1, col, head) {
    const n = 22, dir = a1 > a0 ? 1 : -1, outer = [], inner = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = a0 + (a1 - a0) * t, w = w0 + (w1 - w0) * Math.pow(t, 0.7);
      outer.push([cx + Math.cos(a) * (r + w / 2), cy + Math.sin(a) * (r + w / 2)]);
      inner.push([cx + Math.cos(a) * (r - w / 2), cy + Math.sin(a) * (r - w / 2)]);
    }
    // 箭头：从弧的末端沿切线往前 head 长，底边比弧宽出一截
    const tx = -Math.sin(a1) * dir, ty = Math.cos(a1) * dir, rx = Math.cos(a1), ry = Math.sin(a1);
    const ex = cx + rx * r, ey = cy + ry * r, hw = w1 * 0.5 + head * 0.55;
    const tip = [ex + tx * head, ey + ty * head];
    solid(g, (p) => {
      p.M(outer[0][0], outer[0][1]);
      for (let i = 1; i <= n; i++) p.L(outer[i][0], outer[i][1]);
      p.L(ex + rx * hw, ey + ry * hw).L(tip[0], tip[1]).L(ex - rx * hw, ey - ry * hw);
      for (let i = n; i >= 0; i--) p.L(inner[i][0], inner[i][1]);
      return p.Z();
    }, col, { hi: 0.45, lo: 0.4, bevel: 1.6, lw: UI_LW });
  }
  // 状态栏（js/status.js）里没有现成技能图标的几种：祈坛的四种增益、余火、借势、减速、灼烧。用到时才画，不进 keys()
  const ST_DRAW = {
    // 疾风：三道卷起来的风
    gale(g) {
      const c = '#9fe7ff';
      tube(g, (p) => p.M(-25, -7).L(7, -7).C(19, -7, 19, -23, 7, -23).Q(0, -23, 1, -16), c, 5);
      tube(g, (p) => p.M(-25, 4).L(15, 4).C(28, 4, 28, 20, 15, 20).Q(8, 20, 9, 13), lite(c, 0.25), 5);
      tube(g, (p) => p.M(-19, 15).L(-5, 15).C(4, 15, 4, 25, -5, 25), dark(c, 0.15), 4.4);
    },
    // 坚壁：一面厚盾
    ward(g) {
      const c = '#e0a850';
      solid(g, (p) => p.M(0, -26).Q(12, -19, 23, -19).L(22, 0).Q(19, 17, 0, 27).Q(-19, 17, -22, 0).L(-23, -19).Q(-12, -19, 0, -26).Z(), c, { hi: 0.4, lo: 0.5, bevel: 2, lw: UI_LW });
      solid(g, (p) => p.M(0, -16).Q(7, -12, 14, -11).L(13, 0).Q(11, 10, 0, 17).Q(-11, 10, -13, 0).L(-14, -11).Q(-7, -12, 0, -16).Z(), dark(c, 0.45), { hi: 0.25, lo: 0.4, bevel: 1.4, lw: 2 });
      glow(g, (p) => p.M(0, -9).L(0, 10).M(-8, -1).L(8, -1), '#ffd28a', { stroke: 3.4, blur: 5, core: '#fff1d0' });
    },
    // 丰饶：一摞金币
    bounty(g) {
      const c = '#f0c040';
      for (const [x, y] of [[-9, 18], [-9, 10], [-9, 2], [12, 18], [12, 10]]) solid(g, (p) => p.E(x, y, 13, 6.4), c, { hi: 0.4, lo: 0.5, bevel: 1.2, lw: 2.4 });
      solid(g, (p) => p.E(6, -14, 11, 11), lite(c, 0.15), { hi: 0.5, lo: 0.4, bevel: 1.8, lw: UI_LW });
      solid(g, (p) => p.M(6, -20).L(11, -14).L(6, -8).L(1, -14).Z(), dark(c, 0.4), { hi: 0.2, lo: 0.3, bevel: 0.8, lw: 1.4 });
    },
    // 渊涌：一滴渊水，外面一圈转回来的箭头（冷却、消耗都少）
    surge(g) {
      const c = '#c48aff';
      arcArrow(g, 0, 1, 23, -Math.PI * 0.2, Math.PI * 1.32, 3, 6.5, c, 11);
      solid(g, (p) => p.M(0, -13).C(5, -4, 11, 2, 11, 8).C(11, 15, 6, 19, 0, 19).C(-6, 19, -11, 15, -11, 8).C(-11, 2, -5, -4, 0, -13).Z(), '#8f5ae0', { hi: 0.5, lo: 0.45, bevel: 1.8, lw: 2.6 });
      glow(g, (p) => p.E(-3.6, 8, 2), '#e6d0ff', { blur: 3, core: '#ffffff' });
    },
    // 余火：一块裂开发亮的炭，上面一小朵火
    ash(g) {
      solid(g, (p) => p.M(-24, 12).L(-15, 0).L(2, -3).L(18, 2).L(25, 14).L(14, 25).L(-14, 25).Z(), '#5a3c30', { hi: 0.35, lo: 0.5, bevel: 1.8, lw: UI_LW });
      glow(g, (p) => p.M(-16, 12).L(-6, 9).L(-2, 18).L(8, 12).L(17, 16), '#ff7a2c', { stroke: 3.4, blur: 6, core: '#ffd08a' });
      solid(g, (p) => p.M(0, -27).C(9, -18, 12, -12, 8, -5).Q(4, 1, -2, 0).Q(-10, -2, -9, -10).Q(-7, -15, -3, -17).Q(0, -21, 0, -27).Z(), '#ff8a3c', { hi: 0.5, lo: 0.3, bevel: 1.4, lw: 2.6 });
    },
    // 不倒（烬卫被动）：一柄插进裂地里立着的大剑，护手上一小朵没灭的火
    unbowed(g) {
      solid(g, (p) => p.M(-27, 17).L(-12, 13).L(-3, 18).L(7, 13).L(27, 17).L(23, 27).L(-23, 27).Z(), '#4a342c', { hi: 0.3, lo: 0.5, bevel: 1.4, lw: UI_LW });
      glow(g, (p) => p.M(-17, 20).L(-8, 18).L(-2, 23).M(5, 19).L(15, 21), '#ff7a2c', { stroke: 2.4, blur: 5, core: '#ffd08a' });
      solid(g, (p) => p.P([-5, -10, 5, -10, 5, 14, 0, 20, -5, 14]), C.steel, { hi: 0.6, lo: 0.4, bevel: 1.4, lw: UI_LW });
      solid(g, (p) => p.R(-14, -15, 28, 5.4, 1.8), C.gold, { hi: 0.5, lo: 0.4, bevel: 1.1, lw: 2.4 });
      solid(g, (p) => p.R(-3, -25, 6, 10, 1.2), C.leatherD, { hi: 0.4, lo: 0.4, bevel: 1, lw: 2.2 });
      solid(g, (p) => p.M(15, -29).C(21, -23, 23, -18, 20, -13).Q(17, -9, 13, -10).Q(8, -12, 9, -17).Q(10, -21, 13, -22).Q(13, -25, 15, -29).Z(), '#ff8a3c', { hi: 0.5, lo: 0.3, bevel: 1.2, lw: 2.2 });
    },
    // 炽身（烬卫被动）：一面铁肩甲，边上窜起三道火舌（满层余火时霸体）
    blaze(g) {
      for (const [x, h] of [[-15, 22], [0, 28], [15, 22]]) solid(g, (p) => p.M(x, -h).C(x + 8, -h + 9, x + 9, -h + 16, x + 6, -h + 22).L(x - 6, -h + 22).C(x - 9, -h + 16, x - 6, -h + 9, x, -h).Z(), '#ff8a3c', { hi: 0.5, lo: 0.3, bevel: 1.2, lw: 2.4 });
      solid(g, (p) => p.M(-24, -2).Q(0, -12, 24, -2).L(22, 12).Q(12, 26, 0, 27).Q(-12, 26, -22, 12).Z(), C.iron, { hi: 0.45, lo: 0.5, bevel: 1.8, lw: UI_LW });
      glow(g, (p) => p.M(-19, 1).Q(0, -7, 19, 1), '#ff9a40', { stroke: 2.4, blur: 5, core: '#ffd08a' });
      solid(g, (p) => p.E(0, 11, 4.2), C.gold, { hi: 0.5, lo: 0.4, bevel: 1, lw: 2.2 });
    },
    // 借势：准星套着一点亮光（下一击必暴）
    lean(g) {
      const c = '#9fdcb0';
      tube(g, (p) => p.E(0, 0, 16), c, 4.6);
      for (const [x, y] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) tube(g, (p) => p.M(x * 12, y * 12).L(x * 26, y * 26), lite(c, 0.2), 4.6);
      glow(g, (p) => p.M(0, -8).L(2.4, -2.4).L(8, 0).L(2.4, 2.4).L(0, 8).L(-2.4, 2.4).L(-8, 0).L(-2.4, -2.4).Z(), '#ffe9a0', { blur: 6, core: '#fffbe8' });
    },
    // 减速：陷在泥里的靴子
    slow(g) {
      solid(g, (p) => p.M(-13, -26).L(5, -26).L(5, -3).Q(8, 4, 19, 6).Q(24, 8, 23, 16).L(-13, 16).Z(), '#a8744a', { hi: 0.35, lo: 0.5, bevel: 2, lw: UI_LW });
      solid(g, (p) => p.M(-15, -27).L(7, -27).L(7, -19).L(-15, -19).Z(), '#c99a68', { hi: 0.4, lo: 0.4, bevel: 1.2, lw: 2.4 });
      solid(g, (p) => p.M(-28, 14).Q(-18, 8, -8, 13).Q(2, 18, 12, 12).Q(22, 8, 28, 14).L(26, 25).L(-26, 25).Z(), '#6a4d6e', { hi: 0.35, lo: 0.5, bevel: 1.6, lw: UI_LW });
    },
    // 灼烧：地缝里窜出来的火
    burn(g) {
      solid(g, (p) => p.M(1, -28).C(13, -17, 20, -6, 15, 6).Q(11, 16, 0, 16).Q(-14, 15, -15, 3).Q(-15, -6, -8, -12).Q(-7, -5, -3, -4).Q(-5, -17, 1, -28).Z(), '#f0562c', { hi: 0.4, lo: 0.4, bevel: 2, lw: UI_LW });
      solid(g, (p) => p.M(1, -10).C(8, -3, 9, 4, 6, 9).Q(3, 13, -1, 12).Q(-8, 11, -7, 3).Q(-4, -2, 1, -10).Z(), '#ffc24a', { hi: 0.5, lo: 0.2, bevel: 1.2, lw: 1.2 });
      solid(g, (p) => p.M(-27, 17).L(-12, 14).L(-3, 19).L(8, 14).L(27, 18).L(22, 26).L(-22, 26).Z(), '#4a342c', { hi: 0.3, lo: 0.5, bevel: 1.4, lw: UI_LW });
    },
    // 枪械超载：一圈烧红的热度表，中间劈下一道蓝白的电
    overload(g) {
      const c = '#ffb35a';
      tube(g, (p) => p.M(-17, 17).C(-29, 5, -26, -16, -10, -23).C(5, -29, 23, -20, 25, -3).C(26, 7, 22, 13, 17, 17), c, 6);
      solid(g, (p) => p.M(4, -27).L(-11, 2).L(-1, 2).L(-6, 27).L(12, -5).L(2, -5).L(9, -27).Z(), '#6ab8ff', { hi: 0.5, lo: 0.35, bevel: 1.4, lw: UI_LW });
      glow(g, (p) => p.M(5, -20).L(-5, 0).M(1, 6).L(-2, 18), '#bfe4ff', { stroke: 2.2, blur: 4, core: '#ffffff' });
    },
    // 憋火（炉匠被动）：烧满的热度表，下面五格层数，中间一朵压着的火
    vent(g) {
      const c = '#ff9a40';
      tube(g, (p) => p.M(-20, 8).C(-26, -10, -14, -25, 0, -25).C(14, -25, 26, -10, 20, 8), c, 5.4);
      for (let k = 0; k < 5; k++) solid(g, (p) => p.R(-23 + k * 9.6, 16, 7, 8, 1.2), k < 3 ? '#ffb35a' : '#6a4630', { hi: 0.4, lo: 0.45, bevel: 1, lw: 2 });
      solid(g, (p) => p.M(0, -17).C(7, -10, 9, -3, 6, 3).Q(3, 8, -1, 8).Q(-8, 7, -7, 0).Q(-6, -6, -2, -8).Q(-2, -12, 0, -17).Z(), '#ff7a2c', { hi: 0.5, lo: 0.3, bevel: 1.3, lw: 2.4 });
    },
    // 过热（憋火满层）：烧红的枪管，上面三道热浪
    overheat(g) {
      solid(g, (p) => p.R(-26, 6, 46, 13, 2.5), '#c8442a', { hi: 0.45, lo: 0.4, bevel: 1.6, lw: UI_LW });
      solid(g, (p) => p.R(18, 4, 8, 17, 1.5), '#5a3c30', { hi: 0.35, lo: 0.5, bevel: 1.2, lw: UI_LW });
      glow(g, (p) => p.M(-20, 12.5).L(12, 12.5), '#ffb35a', { stroke: 3, blur: 5, core: '#ffe0a0' });
      for (const x of [-15, -3, 9]) tube(g, (p) => p.M(x, 0).C(x - 5, -6, x + 5, -11, x, -17).C(x - 4, -21, x + 2, -24, x, -27), '#ff8a3c', 3.2);
    },
    // 万灯归魂：一盏六角提灯，笼里一团灯火，四周一圈小灯点
    lampult(g) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.39;
        glow(g, (p) => p.E(Math.sin(a) * 24, Math.cos(a) * 24, 2.6), '#4fe3c8', { blur: 4, core: '#c8fff2' });
      }
      tube(g, (p) => p.M(-5, -21).C(-5, -28, 5, -28, 5, -21), '#5a4a3a', 3);
      solid(g, (p) => p.M(-11, -15).L(0, -22).L(11, -15).Z(), '#5a4a3a', { hi: 0.35, lo: 0.45, bevel: 1.2, lw: UI_LW });
      solid(g, (p) => p.M(-10, -14).L(10, -14).L(10, 11).L(-10, 11).Z(), '#ffc860', { hi: 0.5, lo: 0.3, bevel: 1.4, lw: UI_LW });
      for (const x of [-10, 0, 10]) tube(g, (p) => p.M(x, -14).L(x, 11), '#4a3c30', 2.4);
      glow(g, (p) => p.M(0, -8).C(5, -3, 5, 3, 0, 6).C(-5, 3, -5, -3, 0, -8).Z(), '#fff0c0', { blur: 5, core: '#ffffff' });
      solid(g, (p) => p.M(-12, 11).L(12, 11).L(10, 16).L(-10, 16).Z(), '#6a5640', { hi: 0.35, lo: 0.45, bevel: 1.2, lw: UI_LW });
    },
    // 续烬（掌灯人被动）：一截还亮着的灯芯（烧短的蜡座 + 一朵小火），旁边一滴蓝色的魔力
    wick(g) {
      solid(g, (p) => p.M(-17, 6).L(5, 6).L(7, 25).L(-19, 25).Z(), '#d8c8a8', { hi: 0.45, lo: 0.5, bevel: 1.4, lw: UI_LW });
      solid(g, (p) => p.M(-21, 23).L(9, 23).L(11, 28).L(-23, 28).Z(), '#6a5640', { hi: 0.35, lo: 0.45, bevel: 1, lw: 2.2 });
      tube(g, (p) => p.M(-6, 6).Q(-5, 0, -7, -4), '#3a2e26', 2.6);
      solid(g, (p) => p.M(-7, -27).C(1, -19, 4, -12, 1, -6).Q(-2, -2, -7, -3).Q(-13, -4, -13, -11).Q(-12, -17, -9, -19).Q(-8, -23, -7, -27).Z(), '#ffb35a', { hi: 0.55, lo: 0.3, bevel: 1.2, lw: 2.4 });
      glow(g, (p) => p.E(-7, -10, 2.4), '#fff0c0', { blur: 4, core: '#ffffff' });
      solid(g, (p) => p.M(19, -6).C(23, 0, 27, 4, 27, 9).C(27, 14, 23, 17, 19, 17).C(15, 17, 11, 14, 11, 9).C(11, 4, 15, 0, 19, -6).Z(), '#5a8cff', { hi: 0.55, lo: 0.4, bevel: 1.3, lw: 2.4 });
    },
    // 共燃（掌灯人被动）：一朵小的灯火金的火，把火引到旁边一朵更大的魂火青的火上（一道细弧连着）
    coburn(g) {
      const fl = (p, x, y, k) => p.M(x, y - 22 * k).C(x + 9 * k, y - 12 * k, x + 12 * k, y - 4 * k, x + 8 * k, y + 4 * k).Q(x + 4 * k, y + 9 * k, x, y + 9 * k).Q(x - 9 * k, y + 8 * k, x - 9 * k, y).Q(x - 8 * k, y - 7 * k, x - 4 * k, y - 10 * k).Q(x - 3 * k, y - 15 * k, x, y - 22 * k).Z();
      solid(g, (p) => fl(p, -15, 13, 0.72), '#ffb35a', { hi: 0.55, lo: 0.3, bevel: 1.2, lw: 2.4 });
      glow(g, (p) => p.M(-10, 0).C(-4, -16, 4, -18, 8, -12), '#ffd08a', { stroke: 2.2, blur: 4, core: '#fff1d0' });
      solid(g, (p) => fl(p, 11, 11, 1.08), '#4fe3c8', { hi: 0.55, lo: 0.35, bevel: 1.4, lw: UI_LW });
      glow(g, (p) => p.E(11, 9, 3), '#c8fff2', { blur: 5, core: '#ffffff' });
    },
  };
  // 引星人（star-passives）：一颗四角的小星（星火 / 星轨 / 满天 / 引星都用）
  function starPt(g, x, y, k, col, m) {
    const q = (p) => p.P([x, y - 12 * k, x + 3.4 * k, y - 3.4 * k, x + 12 * k, y, x + 3.4 * k, y + 3.4 * k, x, y + 12 * k, x - 3.4 * k, y + 3.4 * k, x - 12 * k, y, x - 3.4 * k, y - 3.4 * k]);
    glow(g, q, col, { blur: 5 * k + 2, core: col });
    solid(g, q, lite(col, 0.35), { hi: 0.6, lo: 0.3, bevel: 0.8, lw: 2 });
  }
  ST_DRAW.starfire = (g) => {
    // 星火：一颗斜着落下的小坠星，身后四格刻度（数到第 4 次）
    const c = '#6fb2ff';
    for (let i = 0; i < 4; i++) solid(g, (p) => p.R(-26 + i * 9, 20, 6.4, 6.4, 1.4), i < 3 ? dark(c, 0.25) : lite(c, 0.2), { hi: 0.4, lo: 0.4, bevel: 0.8, lw: 1.8 });
    const tail = (p) => p.M(24, -27).C(18, -18, 10, -10, 2, -5).C(6, -12, 12, -20, 18, -29).Z();
    glow(g, tail, c, { blur: 6, core: c });
    solid(g, tail, lite(c, 0.25), { hi: 0.5, lo: 0.25, bevel: 0, lw: 1.6 });
    starPt(g, -2, -1, 1.05, '#d8ecff');
    spark(g, -2, -1, 4, '#ffffff');
  };
  // 职业被动 / 角色技（bugs-1215）：天赋页左边那一列、属性页的「职业」组、说明卡、技能栏的角色技圆钮用。键是「职业_被动 id」；
  // 已经有状态图标的（承灰的余火、借势、枪械超载、万灯归魂）直接用那一张（CP_ALIAS），这里只画没有的。
  // 「强化」（ult2）= 角色技那一张缩小挪到左上，右下角叠两道金色的上箭头
  const CP_ALIAS = { guard_ash: 'st-ash', guard_unbowed: 'st-unbowed', guard_blaze: 'st-blaze', hunt_lean: 'st-lean', forge_ult: 'st-overload', forge_vent: 'st-vent', lamp_ult: 'st-lampult', lamp_wick: 'st-wick', lamp_coburn: 'st-coburn', star_spark: 'st-starfire' };
  function cpBoost(g, base) {
    g.save();
    g.translate(-4, -4);
    g.scale(0.84, 0.84);
    base(g);
    g.restore();
    for (const y of [24, 15]) solid(g, (p) => p.P([12, y, 20.5, y - 8.5, 29, y, 29, y + 4.6, 20.5, y - 3.9, 12, y + 4.6]), C.gold, { hi: 0.55, lo: 0.4, bevel: 0.9, lw: 2.2 });
  }
  // 猎印：一枚菱形的印，里面一个朝下的箭头（夜猎的绿）
  function cpMark(g, x, y, k, col) {
    const m = rot(0, k, x, y);
    tube(g, (p) => p.P([0, -22, 20, 0, 0, 22, -20, 0]).Z(), col, 5, { m });
    solid(g, (p) => p.P([-9, -7, 9, -7, 0, 11]), lite(col, 0.2), { m, hi: 0.55, lo: 0.35, bevel: 1.2, lw: 2.3 });
    glow(g, (p) => p.E(0, -1.4, 2.4), '#eaffd8', { m, blur: 4, core: '#ffffff' });
  }
  const CP_DRAW = {
    // 破甲：一面裂成两半的铁盾，一根烧红的尖刺从裂缝里穿出来
    guard_pierce(g) {
      const c = '#e2705a';
      solid(g, (p) => p.M(-3, -25).L(-21, -18).L(-22, 2).Q(-18, 17, -4, 25).L(-7, 9).L(0, 0).L(-6, -10).Z(), C.iron, { hi: 0.4, lo: 0.5, bevel: 1.8, lw: UI_LW });
      solid(g, (p) => p.M(4, -25).L(22, -18).L(23, 2).Q(19, 17, 5, 25).L(2, 11).L(9, 1).L(3, -10).Z(), C.ironD, { hi: 0.4, lo: 0.5, bevel: 1.8, lw: UI_LW });
      const m = rot(-45, 1, 0, 0);
      glow(g, (p) => p.P([0, -34, 6, -12, 4.4, 30, -4.4, 30, -6, -12]), c, { m, blur: 6, core: c });
      solid(g, (p) => p.P([0, -34, 6, -12, 4.4, 30, -4.4, 30, -6, -12]), '#ff8a5a', { m, hi: 0.5, lo: 0.35, bevel: 1.4, lw: UI_LW });
    },
    // 焚心断：一柄刀尖朝左下劈落的大刀，右边一道从上往下扫过的烧红月牙，落点的地面裂开冒火
    guard_ult(g) {
      const c = '#e2705a';
      const arcP = (p, r0, r1) => {
        for (let i = 0; i <= 12; i++) { const a = -1.75 + (i / 12) * 2.9; p[i ? 'L' : 'M'](Math.cos(a) * r0, Math.sin(a) * r0); }
        for (let i = 12; i >= 0; i--) { const a = -1.75 + (i / 12) * 2.9, r = r1 - 6 * Math.sin((i / 12) * Math.PI); p.L(Math.cos(a) * r, Math.sin(a) * r); }
        return p.Z();
      };
      glow(g, (p) => arcP(p, 28, 22), '#ff6a3a', { blur: 8, core: '#ff8a4a' });
      solid(g, (p) => arcP(p, 28, 22), '#ff7a3c', { hi: 0.55, lo: 0.15, bevel: 1, lw: 2 });
      const m = rot(30, 1.1, -2, -1);
      solid(g, (p) => p.P([-5.4, -12, 5.4, -12, 5.4, 14, 0, 23, -5.4, 14]), C.steel, { m, hi: 0.6, lo: 0.4, bevel: 1.4, lw: UI_LW });
      solid(g, (p) => p.R(-11, -16, 22, 4.6, 1.6), C.gold, { m, hi: 0.5, lo: 0.4, bevel: 1, lw: 2.3 });
      solid(g, (p) => p.R(-2.6, -25, 5.2, 9, 1.2), C.leatherD, { m, hi: 0.4, lo: 0.4, bevel: 1, lw: 2.2 });
      solid(g, (p) => p.M(-28, 28).L(-20, 19).L(-11, 23).L(-3, 17).L(6, 28).Z(), '#4a2e26', { hi: 0.3, lo: 0.5, bevel: 1.2, lw: 2.4 });
      glow(g, (p) => p.M(-23, 25).L(-15, 22).L(-6, 25), '#ff8a3c', { stroke: 2.6, blur: 5, core: '#ffd08a' });
    },
    // 回炉（guard-passives）：一块铁砧，上面一团火，一道转回来的箭头绕着它（处决后余火回满）
    guard_reforge(g) {
      const c = '#ff8a4a';
      arcArrow(g, 0, -4, 24, Math.PI * 0.95, Math.PI * 2.25, 3, 7, c, 10);
      solid(g, (p) => p.M(-22, 8).L(20, 8).Q(22, 12, 14, 14).L(9, 14).L(12, 22).L(17, 27).L(-15, 27).L(-10, 22).L(-7, 14).L(-14, 14).Q(-21, 13, -22, 8).Z(), C.iron, { hi: 0.45, lo: 0.5, bevel: 1.6, lw: UI_LW });
      solid(g, (p) => p.M(1, -19).C(9, -11, 11, -5, 8, 1).Q(5, 5, 0, 5).Q(-7, 4, -7, -3).Q(-6, -8, -2, -10).Q(-1, -14, 1, -19).Z(), '#ff7a2c', { hi: 0.5, lo: 0.3, bevel: 1.3, lw: 2.4 });
      glow(g, (p) => p.E(0, -2, 2.4), '#ffd08a', { blur: 4, core: '#fff1d0' });
    },
    guard_ult2: (g) => cpBoost(g, (h) => CP_DRAW.guard_ult(h)),
    // 猎印
    hunt_mark(g) {
      cpMark(g, 0, 0, 1.12, '#7ed67a');
    },
    // 千影猎杀：之字形连闪的三把短刃，前两把是影子，最后一把亮着
    hunt_ult(g) {
      const c = '#7ed67a';
      line(g, (p) => p.M(-22, 22).L(-6, -4).L(6, 14).L(20, -14), rgba(lite(c, 0.35), 0.9), 2.6, null, [4, 3]);
      const blade = (p) => p.P([0, -16, 4.2, -9, 4.2, 6, -4.2, 6, -4.2, -9]).R(-8, 6, 16, 4, 1.4);
      for (const [x, y, a, k, al] of [[-19, 13, -35, 0.8, 0.55], [-3, -9, 35, 0.9, 0.8]]) {
        g.save();
        g.globalAlpha = al;
        solid(g, blade, mix(c, '#141226', 0.5), { m: rot(a, k, x, y), hi: 0.35, lo: 0.3, bevel: 0, lw: 1.8 });
        g.restore();
      }
      const m = rot(35, 1.15, 15, -6);
      glow(g, blade, c, { m, blur: 8, core: c });
      solid(g, blade, lite(c, 0.5), { m, hi: 0.7, lo: 0.3, bevel: 1.1, lw: 2.2 });
      spark(g, 25, -20, 5.4, '#ffffff');
    },
    // 远近：一支斜着飞出去的箭，身后一串量距离的刻度
    hunt_far(g) {
      const c = '#bfe8a0';
      for (let i = 0; i < 3; i++) tube(g, (p) => p.M(-26 + i * 8, 20 - i * 8).L(-20 + i * 8, 26 - i * 8), lite(c, 0.15), 3.2);
      const m = rot(45, 1.05, 3, -3);
      tube(g, (p) => p.M(0, 24).L(0, -14), C.wood, 4.6, { m });
      solid(g, (p) => p.P([0, -31, 8, -14, 0, -17, -8, -14]), C.steel, { m, hi: 0.55, lo: 0.4, bevel: 1.1, lw: 2.4 });
      solid(g, (p) => p.P([0, 12, 7, 17, 7, 27, 0, 22, -7, 27, -7, 17]), c, { m, hi: 0.5, lo: 0.4, bevel: 1, lw: 2.2 });
    },
    // 收割：一把绿色的弯镰，刃下滴下一滴蓝色的魔力
    hunt_harvest(g) {
      const c = '#7ed67a';
      tube(g, (p) => p.M(-20, 26).L(4, -6), C.wood, 4.4);
      solid(g, (p) => p.M(2, -4).C(-6, -20, 6, -30, 26, -24).C(12, -22, 6, -16, 10, -2).Z(), lite(c, 0.25), { hi: 0.6, lo: 0.35, bevel: 1.4, lw: UI_LW });
      glow(g, (p) => p.M(5, -12).C(4, -20, 12, -25, 22, -24), c, { stroke: 1.6, blur: 4, core: '#eaffd8' });
      solid(g, (p) => p.M(17, 4).C(21, 10, 25, 13, 25, 18).C(25, 23, 21, 26, 17, 26).C(13, 26, 9, 23, 9, 18).C(9, 13, 13, 10, 17, 4).Z(), '#5a8cff', { hi: 0.55, lo: 0.4, bevel: 1.4, lw: 2.4 });
    },
    // 群猎：三枚小猎印
    hunt_pack(g) {
      const c = '#7ed67a';
      cpMark(g, -13, 11, 0.6, dark(c, 0.15));
      cpMark(g, 14, 11, 0.6, dark(c, 0.15));
      cpMark(g, 0, -11, 0.72, c);
    },
    hunt_ult2: (g) => cpBoost(g, (h) => CP_DRAW.hunt_ult(h)),
    forge_ult2: (g) => cpBoost(g, (h) => ST_DRAW.overload(h)),
    // 稳膛（forge-passives）：正对着你的一束枪管（外圈一环、六个膛口），旁边一道转着的弧形箭头：放别的技能时枪管照转
    forge_steady(g) {
      const c = '#ffb35a';
      solid(g, (p) => p.E(-3, 3, 19), '#6a707c', { hi: 0.5, lo: 0.45, bevel: 1.8, lw: UI_LW });
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        solid(g, (p) => p.E(-3 + Math.sin(a) * 11, 3 + Math.cos(a) * 11, 4.2), '#1c1a26', { hi: 0.1, lo: 0.2, bevel: 0, lw: 1.6 });
      }
      solid(g, (p) => p.E(-3, 3, 3.4), c, { hi: 0.5, lo: 0.3, bevel: 0.8, lw: 1.6 });
      tube(g, (p) => p.M(-14, -24).C(2, -31, 20, -22, 25, -6), c, 4.4);
      solid(g, (p) => p.P([18, -6, 31, -8, 26, 6]), c, { hi: 0.5, lo: 0.35, bevel: 0.9, lw: 2.2 });
    },
    // 余热：一圈凉下去的热度表，底下还留着一段烧红的，表心一粒没灭的火星
    forge_residual(g) {
      tube(g, (p) => p.M(-17, 17).C(-29, 5, -26, -16, -10, -23).C(5, -29, 23, -20, 25, -3).C(26, 7, 22, 13, 17, 17), '#6a4630', 6);
      tube(g, (p) => p.M(-17, 17).C(-25, 9, -27, -2, -23, -11), '#ff9a40', 6);
      glow(g, (p) => p.M(0, -9).C(6, -3, 7, 3, 4, 8).Q(0, 12, -4, 8).Q(-7, 3, 0, -9).Z(), '#ff7a2c', { blur: 7, core: '#ffe0a0' });
      for (const [x, y] of [[9, -14], [-9, -16]]) tube(g, (p) => p.M(x, y).C(x - 3, y - 3, x + 3, y - 6, x, y - 9), '#c9a890', 2.2);
    },
    // 弹药匠：一个专门的槽（两头的卡口）里竖着一枚装填弹
    forge_armory(g) {
      const c = '#e0c8a0';
      tube(g, (p) => p.M(-14, -27).L(-24, -27).L(-24, 27).L(-14, 27), c, 4.4);
      tube(g, (p) => p.M(14, -27).L(24, -27).L(24, 27).L(14, 27), c, 4.4);
      solid(g, (p) => p.M(-8, -6).C(-8, -17, -3, -24, 0, -27).C(3, -24, 8, -17, 8, -6).Z(), '#ff9a40', { hi: 0.55, lo: 0.35, bevel: 1.3, lw: UI_LW });
      solid(g, (p) => p.R(-8, -6, 16, 24, 1.5), C.gold, { hi: 0.5, lo: 0.45, bevel: 1.5, lw: UI_LW });
      solid(g, (p) => p.R(-10, 18, 20, 6, 1.5), dark(C.gold, 0.25), { hi: 0.4, lo: 0.45, bevel: 1.1, lw: 2.4 });
    },
    // 熔流：一道烧红的铁水穿过两块挡着的铁板
    forge_flow(g) {
      for (const x of [-12, 9]) solid(g, (p) => p.P([x - 4, -25, x + 4, -27, x + 6, 25, x - 2, 27]), '#6a707c', { hi: 0.45, lo: 0.5, bevel: 1.4, lw: UI_LW });
      glow(g, (p) => p.M(-28, 4).C(-18, -6, -8, 8, 2, 0).C(8, -4, 14, -2, 18, 0), '#ff7a2c', { stroke: 5.4, blur: 7, core: '#ffe0a0' });
      solid(g, (p) => p.P([16, -10, 31, 0, 16, 10]), '#ffb35a', { hi: 0.55, lo: 0.3, bevel: 1.1, lw: 2.4 });
    },
    lamp_ult2: (g) => cpBoost(g, (h) => ST_DRAW.lampult(h)),
    // 灯下（lamp-passives）：一盏提灯悬在上面，地上一圈魂火青的虚线（灯光的范围），圈里两点召唤物的魂火
    lamp_lit(g) {
      line(g, (p) => p.E(0, 17, 26, 10), rgba('#4fe3c8', 0.95), 2.8, null, [5, 4]);
      for (const x of [-13, 13]) glow(g, (p) => p.E(x, 17, 3.2), '#4fe3c8', { blur: 4, core: '#c8fff2' });
      tube(g, (p) => p.M(-4, -27).C(-4, -32, 4, -32, 4, -27), '#5a4a3a', 2.6);
      solid(g, (p) => p.M(-9, -22).L(0, -27).L(9, -22).Z(), '#5a4a3a', { hi: 0.35, lo: 0.45, bevel: 1, lw: 2.4 });
      solid(g, (p) => p.R(-8, -22, 16, 19, 1), '#ffc860', { hi: 0.5, lo: 0.3, bevel: 1.2, lw: 2.6 });
      for (const x of [-8, 0, 8]) tube(g, (p) => p.M(x, -22).L(x, -3), '#4a3c30', 2);
      glow(g, (p) => p.M(0, -17).C(4, -13, 4, -9, 0, -7).C(-4, -9, -4, -13, 0, -17).Z(), '#fff0c0', { blur: 5, core: '#ffffff' });
      solid(g, (p) => p.M(-10, -3).L(10, -3).L(8, 1).L(-8, 1).Z(), '#6a5640', { hi: 0.35, lo: 0.45, bevel: 1, lw: 2.4 });
    },
    // 引魂：一缕魂火青的魂从左下的地缝里飘起，弯成一道弧，落到右上一枚发亮的十字（回生命）上
    lamp_soul(g) {
      const c = '#4fe3c8';
      solid(g, (p) => p.M(-28, 21).L(-16, 17).L(-8, 22).L(2, 18).L(4, 27).L(-26, 27).Z(), '#4a3c48', { hi: 0.3, lo: 0.5, bevel: 1.2, lw: 2.4 });
      line(g, (p) => p.M(-16, 18).C(-22, 2, -6, -12, 8, -10), rgba(lite(c, 0.3), 0.9), 2.4, null, [4, 3]);
      const tear = (p) => p.M(-15, 2).C(-20, -6, -16, -14, -9, -14).C(-3, -14, 0, -9, -2, -4).C(-4, 1, -10, 5, -15, 2).Z();
      glow(g, tear, c, { blur: 6, core: c });
      solid(g, tear, lite(c, 0.35), { hi: 0.6, lo: 0.3, bevel: 1, lw: 2.2 });
      solid(g, (p) => p.P([11, -24, 19, -24, 19, -16, 27, -16, 27, -8, 19, -8, 19, 0, 11, 0, 11, -8, 3, -8, 3, -16, 11, -16]), '#7ef0b0', { hi: 0.55, lo: 0.35, bevel: 1.2, lw: UI_LW });
    },
    // 长夜：一弯残月，下面一大一小两圈魂火青的虚线（灯下的范围扩大），中间一枚盾形（召唤物更耐打）
    lamp_night(g) {
      solid(g, (p) => p.M(4, -29).C(-12, -27, -16, -6, -2, -2).C(-14, -9, -10, -25, 4, -29).Z(), '#d8dcf0', { hi: 0.6, lo: 0.3, bevel: 1, lw: 2.2 });
      line(g, (p) => p.E(0, 16, 16, 6), rgba('#4fe3c8', 0.6), 2.2, null, [4, 4]);
      line(g, (p) => p.E(0, 16, 29, 12), rgba('#4fe3c8', 0.95), 2.8, null, [5, 4]);
      solid(g, (p) => p.M(0, 4).L(9, 7).C(9, 15, 6, 21, 0, 25).C(-6, 21, -9, 15, -9, 7).Z(), '#8a8494', { hi: 0.5, lo: 0.45, bevel: 1.4, lw: UI_LW });
      glow(g, (p) => p.E(0, 13, 2.4), '#4fe3c8', { blur: 4, core: '#c8fff2' });
    },
    // 天裂坠星：天上裂开一道发亮的缝，一颗带蓝尾的星从缝里坠下来
    star_ult(g) {
      const c = '#6fb2ff';
      glow(g, (p) => p.M(-28, -22).L(-16, -16).L(-8, -24).L(4, -15).L(14, -23).L(28, -17), c, { stroke: 2.6, blur: 7, core: '#e0f0ff' });
      const tail = (p) => p.M(14, -18).C(10, -6, 0, 4, -10, 9).C(-4, 0, 2, -8, 6, -20).Z();
      glow(g, tail, c, { blur: 8, core: c });
      solid(g, tail, lite(c, 0.25), { hi: 0.5, lo: 0.25, bevel: 0, lw: 1.8 });
      solid(g, (p) => p.P([-12, 1, -8, 9, 0, 12, -8, 15, -12, 24, -16, 15, -24, 12, -16, 9]), '#d8ecff', { hi: 0.6, lo: 0.35, bevel: 1.1, lw: 2.3 });
      spark(g, -12, 12, 5.4, '#ffffff');
      line(g, (p) => p.M(-28, 27).L(-18, 25).M(-6, 26).L(6, 27.4), rgba(c, 0.85), 1.6);
    },
    star_ult2: (g) => cpBoost(g, (h) => CP_DRAW.star_ult(h)),
    // 相激（star-passives）：琥珀和冰青两道元素从两边撞在一起，撞点炸开一圈
    star_clash(g) {
      const a = '#ffb050', b = '#9fe6ff';
      glow(g, (p) => p.M(-28, 18).C(-18, 10, -12, 4, -5, 1), a, { stroke: 5, blur: 6, core: lite(a, 0.3) });
      glow(g, (p) => p.M(28, 18).C(18, 10, 12, 4, 5, 1), b, { stroke: 5, blur: 6, core: lite(b, 0.3) });
      tube(g, (p) => { for (let i = 0; i <= 16; i++) { const t = (i / 16) * Math.PI * 2; p[i ? 'L' : 'M'](Math.sin(t) * 15, -4 + Math.cos(t) * 15); } return p; }, '#b9d8ff', 3);
      for (let k = 0; k < 6; k++) {
        const t = (k / 6) * Math.PI * 2 + 0.3, c = k & 1 ? a : b;
        tube(g, (p) => p.M(Math.sin(t) * 7, -4 + Math.cos(t) * 7).L(Math.sin(t) * 23, -4 + Math.cos(t) * 23), c, 2.6);
      }
      spark(g, 0, -4, 6, '#ffffff');
    },
    // 星轨：贴地一道虚线弧（星轨），一支法弹穿过去拐了个弯
    star_trail(g) {
      const c = '#6fb2ff';
      line(g, (p) => p.M(-26, 22).C(-10, 10, 10, 10, 26, 22), rgba(lite(c, 0.25), 0.95), 3, null, [4, 3]);
      for (const [x, y] of [[-16, 15], [0, 11.6], [16, 15]]) starPt(g, x, y, 0.42, '#d8ecff');
      tube(g, (p) => p.M(-24, -24).L(0, 4).L(22, -16), lite(c, 0.1), 3.6);
      solid(g, (p) => p.P([22, -16, 27, -26, 16, -22]), c, { hi: 0.5, lo: 0.35, bevel: 0.8, lw: 2 });
      glow(g, (p) => p.E(0, 4, 4.6), c, { blur: 6, core: '#e0f0ff' });
    },
    // 满天：三颗一起落下的小坠星
    star_sky(g) {
      const c = '#6fb2ff';
      for (const [x, y, k] of [[-14, -6, 0.62], [12, -16, 0.55], [6, 14, 0.8]]) {
        tube(g, (p) => p.M(x + 18 * k, y - 18 * k).L(x + 4 * k, y - 4 * k), rgba(c, 0.85), 3.4 * k + 1);
        starPt(g, x, y, k, '#d8ecff');
      }
    },
    // 引星：中间一颗星，四个方向的小箭头往里收
    star_pull(g) {
      const c = '#6fb2ff';
      starPt(g, 0, 0, 1.15, '#d8ecff');
      for (let k = 0; k < 4; k++) {
        const m = rot(45 + k * 90, 1, 0, 0);
        tube(g, (p) => p.M(0, -29).L(0, -19), c, 3.6, { m });
        solid(g, (p) => p.P([-5.4, -20, 5.4, -20, 0, -13]), lite(c, 0.2), { m, hi: 0.5, lo: 0.35, bevel: 0.8, lw: 2 });
      }
    },
  };
  const UI_DRAW = {
    // 翻滚：一道从左下跃起、落到右下的彗尾弧，尾后三道速度线
    roll(g) {
      const col = '#ffa253';
      for (const [y, x0, x1] of [[4, -27, -18], [11, -25.5, -14.5], [18, -27, -18]]) tube(g, (p) => p.M(x0, y).L(x1, y), lite(col, 0.25), 2.8);
      arcArrow(g, 2, 8, 18, Math.PI * 1.06, Math.PI * 1.93, 2.4, 10, col, 10.5);
      glow(g, (p) => p.E(-15.6, 4.6, 1.6), col, { blur: 4, core: '#fff1dc' });
    },
    // 背包：一只皮挎包，提手、盖子、金扣
    bag(g) {
      const L = '#c2804a';
      tube(g, (p) => p.M(-10, -9).C(-10, -25, 10, -25, 10, -9), C.leatherD, 4.2);
      solid(g, (p) => p.M(-19, -7).L(19, -7).Q(23, 8, 20, 21).Q(19, 25, 14, 25).L(-14, 25).Q(-19, 25, -20, 21).Q(-23, 8, -19, -7).Z(), L, { hi: 0.32, lo: 0.5, lw: UI_LW });
      solid(g, (p) => p.M(-20.5, -10).L(20.5, -10).Q(22, 2, 16, 9).Q(0, 14, -16, 9).Q(-22, 2, -20.5, -10).Z(), dark(L, 0.12), { hi: 0.4, lo: 0.45, bevel: 1.8, lw: UI_LW });
      line(g, (p) => p.M(-16, 5.4).Q(0, 10.6, 16, 5.4), rgba('#3a200e', 0.7), 1.3, null, [2.2, 1.8]);
      solid(g, (p) => p.R(-4.6, 5, 9.2, 9, 1.6), C.gold, { hi: 0.5, lo: 0.45, bevel: 1.1, lw: 2.2 });
      solid(g, (p) => p.R(-1.5, 7.6, 3, 3.8, 0.8), dark(C.gold, 0.55), { bevel: 0, lw: 0 });
    },
    // 技能：一颗刻面技能宝石
    skills(g) {
      gem(g, 0, 1, 23, '#79a6ff', 6, null, { glow: 6, lw: UI_LW });
      spark(g, 15, -18, 5.4, '#e4eeff');
    },
    // 天赋：三颗相连的节点，顶上一颗是核心
    tree(g) {
      for (const [x, y] of [[-16, 16], [16, 16]]) tube(g, (p) => p.M(x, y).L(0, -12), '#c79a52', 4.4);
      tube(g, (p) => p.M(-16, 16).L(16, 16), '#c79a52', 4.4);
      for (const [x, y] of [[-16, 16], [16, 16]]) {
        solid(g, (p) => p.E(x, y, 8.2), C.gold, { hi: 0.5, lo: 0.45, bevel: 1.4, lw: UI_LW });
        solid(g, (p) => p.E(x, y, 3.3), dark(C.gold, 0.45), { bevel: 0, lw: 0 });
      }
      glow(g, (p) => p.E(0, -13, 12), C.ember, { blur: 7, core: rgba(C.ember, 0.35) });
      gem(g, 0, -13, 14, C.ember, 4, null, { glow: 0, lw: UI_LW });
    },
    // 地图：折成三折的羊皮纸，一道虚线路线通到红叉
    map(g) {
      const P = '#e3cf9c';
      const pts = [[-23, -15], [-8, -20], [8, -15], [23, -20], [23, 15], [8, 20], [-8, 15], [-23, 20]];
      solid(g, (p) => p.P([].concat(...pts)), P, { hi: 0.3, lo: 0.35, lw: UI_LW });
      // 中间那折背光，压暗
      g.save();
      g.beginPath();
      pen(g).P([-8, -20, 8, -15, 8, 20, -8, 15]);
      g.fillStyle = 'rgba(70,40,15,0.26)';
      g.fill();
      g.restore();
      line(g, (p) => p.M(-8, -20).L(-8, 15).M(8, -15).L(8, 20), rgba('#5a3a1c', 0.85), 1.6);
      line(g, (p) => p.M(-17, 11).Q(-9, 1, -2, 4).Q(6, 7, 13, -7), '#a8301c', 2.6, null, [3.4, 2.8]);
      tube(g, (p) => p.M(10.4, -13.4).L(18.6, -5.2).M(18.6, -13.4).L(10.4, -5.2), '#d4422a', 3);
    },
    // 名牌：两块叠着的地面名牌（深底亮框），里面一行金字、一行蓝字
    labels(g) {
      const plate = (x, y, w, txt) => {
        solid(g, (p) => p.R(x, y, w, 13, 2.4), '#3b2a1c', { hi: 0.25, lo: 0.3, bevel: 0, lw: UI_LW });
        line(g, (p) => p.R(x + 1.6, y + 1.6, w - 3.2, 9.8, 1.4), '#d8b270', 1.5);
        tube(g, (p) => p.M(x + 6, y + 6.5).L(x + w - 6, y + 6.5), txt, 2.6, { ink: 'rgba(0,0,0,0)' });
      };
      plate(-24, -15, 40, '#ffd25e');
      plate(-14, 2, 38, '#8db8ff');
      solid(g, (p) => p.P([-2, 15, 4, 15, 1, 22]), '#3b2a1c', { bevel: 0, lw: 2.2 });
    },
    // 菜单：三道横杠
    menu(g) {
      for (const y of [-12, 0, 12]) tube(g, (p) => p.M(-16, y).L(16, y), UI_BONE, 5.4);
    },
    // 换方向：一道逆时针的弧形箭头
    rot(g) {
      arcArrow(g, 0, 2, 17.5, Math.PI * 0.16, Math.PI * -1.42, 6.4, 6.4, UI_BONE, 10);
    },
    // 互动（触屏的 F 键）：一只伸开的手
    hand(g) {
      const S = '#f2d3a6';
      tube(g, (p) => p.M(-10, 13).Q(-17, 7, -20, -1), S, 6.6);
      for (const [x, y] of [[-8.5, -16], [-2.8, -21], [3, -20], [8.6, -14]]) tube(g, (p) => p.M(x, 8).L(x, y), S, 5.2);
      solid(g, (p) => p.M(-12, 1).Q(0, -3, 12, 1).L(12, 13).Q(11, 24, 0, 24).Q(-11, 24, -12, 13).Z(), S, { hi: 0.3, lo: 0.35, lw: UI_LW });
      line(g, (p) => p.M(-5, 9).Q(0, 12, 6, 8), rgba('#8a5a34', 0.7), 1.3);
    },
  };

  function build(key) {
    const k = key.split('-');
    if (k[0] === 'fr') return G.FRAGS && G.FRAGS[k[1]] && FRAG_DRAW[k[1]] ? render((g) => { g.scale(1.1, 1.1); FRAG_DRAW[k[1]](g, G.FRAGS[k[1]].color); }) : null;
    if (k[0] === 'it' && k[1] === 'rq') {
      const R = G.RELICS && G.RELICS[k[2]];
      return R && RQ_DRAW[k[2]] ? render((g) => { const s = ITEM_SCALE[R.slot] || 1; g.scale(s, s); RQ_DRAW[k[2]](g); }) : null;
    }
    if (k[0] === 'it' && k[1] === 'uq') return UQ_DRAW[k[2]] ? render((g) => { g.scale(ITEM_SCALE.weapon, ITEM_SCALE.weapon); UQ_DRAW[k[2]](g); }) : null;
    if (k[0] === 'it') {
      const fn = ITEM_DRAW[k[1]];
      const s = ITEM_SCALE[k[1]] || 1;
      return fn ? render((g) => { g.scale(s, s); fn(g, +k[2] || 0, +k[3] || 0); }) : null;
    }
    if (k[0] === 'spark') return render((g) => { g.scale(1.1, 1.1); drawSpark(g); });
    if (k[0] === 'cur') {
      const c = G.CURRENCY[k[1]];
      return c && CUR_DRAW[k[1]] ? render((g) => { g.scale(1.1, 1.1); CUR_DRAW[k[1]](g, c.color); }) : null;
    }
    if (k[0] === 'sk') {
      const s = G.SKILLS[k[1]] || aliasSkill(k[1]);
      if (s && SKILL_DRAW[k[1]]) return render((g) => SKILL_DRAW[k[1]](g, s.color));
      if (s && USKILL_DRAW[k[1]]) return render((g) => USKILL_DRAW[k[1]](g, s.color));
      if (s && s.basic && BASIC_DRAW[s.rtype || s.btype]) return render((g) => BASIC_DRAW[s.rtype || s.btype](g, s.color));
      const wt = s ? wskillType(k[1]) : null;
      if (s && s.uskill && !USKILL_DRAW[k[1]] && WSKILL_DRAW[wt]) return render((g) => { emberFrame(g); g.scale(0.86, 0.86); WSKILL_DRAW[wt](g, s.color); });
      return wt && WSKILL_DRAW[wt] ? render((g) => WSKILL_DRAW[wt](g, s.color || WSKILL_COLOR[wt])) : null;
    }
    // 预览用：按武器类型直接画武器技（不依赖技能 id）
    if (k[0] === 'wsk') return WSKILL_DRAW[k[1]] ? render((g) => WSKILL_DRAW[k[1]](g, WSKILL_COLOR[k[1]])) : null;
    if (k[0] === 'sup') return G.SUPPORTS[k[1]] ? render((g) => drawSupport(g, k[1])) : null;
    if (k[0] === 'blank') return render((g) => { g.scale(1.08, 1.08); drawBlank(g); });
    if (k[0] === 'basicnone') return render((g) => drawBasicBlank(g));
    if (k[0] === 'ui') return UI_DRAW[k[1]] ? render((g) => { g.scale(1.1, 1.1); UI_DRAW[k[1]](g); }) : null;
    if (k[0] === 'st') return ST_DRAW[k[1]] ? render((g) => ST_DRAW[k[1]](g)) : null;
    if (k[0] === 'cp') return CP_DRAW[k[1]] ? render((g) => CP_DRAW[k[1]](g)) : null;
    if (k[0] === 'ail') {
      const a = AIL[k[1]];
      return a ? render((g) => drawGlyph(g, a[0], a[1], rot(0, 2.5, 0, 0), 1.9)) : null;
    }
    return null;
  }

  // 装填（imbue-merge）：一个技能、三种元素，图标按此刻的刻式用原来三个装填的（sk-molten / sk-wedge / sk-rime）。
  // 'sk-imbue' 换成当前元素的键，'sk-imbue.a' 指定刻式；图集、预热的键和合并之前一样
  const SK_ALIAS = { imbue: { o: 'molten', a: 'wedge', b: 'rime' } };
  const SK_ALIAS_V = { molten: ['imbue', 'o'], wedge: ['imbue', 'a'], rime: ['imbue', 'b'] }; // 反查：画图时取那种元素的颜色
  function alias(key) {
    if (key.charCodeAt(0) !== 115 || key.slice(0, 3) !== 'sk-') return key;
    const dot = key.indexOf('.'), id = dot < 0 ? key.slice(3) : key.slice(3, dot), A = SK_ALIAS[id];
    if (!A) return key;
    const sk = G.SKILLS[id], v = dot < 0 ? (sk && sk.variant) || 'o' : key.slice(dot + 1);
    return 'sk-' + (A[v] || A.o);
  }
  // 只取颜色（画法按老 id 找）：原来的数据 + 那种刻式改的颜色；不依赖拼好的刻式（图集生成脚本在 node 里跑，没有 G.applyVariants）
  const aliasSkill = (k) => {
    const a = SK_ALIAS_V[k], base = a && ((G.SKILL_BASE && G.SKILL_BASE[a[0]]) || G.SKILLS[a[0]]);
    if (!base) return null;
    const V = a[1] !== 'o' && G.VARIANTS && G.VARIANTS[a[0]] && G.VARIANTS[a[0]][a[1]];
    return V && V.set && V.set.color ? Object.assign({}, base, { color: V.set.color }) : base;
  };
  function url(key) {
    key = alias(key);
    if (!(key in cache)) cache[key] = build(key) || '';
    return cache[key];
  }

  // 保证 .ico-<key> 这条规则存在，返回类名
  function cls(key) {
    key = alias(key);
    if (PXI && PXI.on) return PXI.cls(key);
    if (!ruled[key]) {
      ruled[key] = true;
      if (!sheet) {
        const st = document.createElement('style');
        st.id = 'icon-rules';
        document.head.appendChild(st);
        sheet = st.sheet;
      }
      const u = url(key);
      if (u) sheet.insertRule('.ico-' + key + '{background-image:url(' + u + ') !important}', sheet.cssRules.length);
    }
    return 'ico-' + key;
  }

  // 物品 → 图标键：部位 + 基底 + 名称档次（由 baseName 在基底名单里的位置决定）
  function itemKey(item) {
    if (item.rarity === 3 && item.uq && UQ_DRAW[item.uq]) return 'it-uq-' + item.uq;
    if (item.rarity === 4 && item.rq && RQ_DRAW[item.rq]) return 'it-rq-' + item.rq;
    const bases = G.BASES[item.slot] || [];
    const bi = G.clamp(item.baseIdx | 0, 0, Math.max(0, bases.length - 1));
    const base = bases[bi];
    const tier = base ? Math.max(0, base.names.indexOf(item.baseName)) : 0;
    return 'it-' + item.slot + '-' + bi + '-' + tier;
  }

  const html = (key, extra) => '<i class="ico ' + cls(key) + (extra ? ' ' + extra : '') + '"></i>';

  // 全部图标键（联络表 / 测试用）
  function keys() {
    const out = [];
    for (const slot of G.SLOTS) {
      G.BASES[slot].forEach((b, bi) => b.names.forEach((n, ti) => out.push('it-' + slot + '-' + bi + '-' + ti)));
    }
    for (const id of Object.keys(UQ_DRAW)) out.push('it-uq-' + id);
    // 渊契只算拾到过的（低画质图标预热不为没见过的渊契多画画布，见设计稿的图标预热一节）；没拾到过的在图鉴里用基底的暗剪影
    for (const id of rqWarm()) out.push('it-rq-' + id);
    out.push('spark'); // 火星（forge-live）；旧通货的 8 个图标不再预热（forge-clean 再删画法）
    for (const id of Object.keys(G.SKILLS)) if (SK_ALIAS[id]) for (const v of ['o', 'a', 'b']) out.push('sk-' + SK_ALIAS[id][v]); else out.push('sk-' + id);
    for (const id of Object.keys(G.SUPPORTS)) out.push('sup-' + id);
    for (const id of Object.keys(AIL)) out.push('ail-' + id);
    out.push('blank');
    return out;
  }

  // 要预热的渊契：存档图鉴里拾到过的，加上这次会话里拾到的（warmRelic）
  const rqSeen = {};
  function rqWarm() {
    const f = G.codexView && G.save ? G.codexView().relic.found : (G.save && G.save.relic && G.save.relic.found) || {}; // 图鉴是所有角色合起来的
    return Object.keys(RQ_DRAW).filter((id) => f[id] || rqSeen[id]);
  }
  // 拾到一件渊契：它的图标从此进预热列表，并且马上画好（一张图标几毫秒）
  function warmRelic(id) {
    if (!RQ_DRAW[id]) return false;
    rqSeen[id] = true;
    cls('it-rq-' + id);
    return true;
  }

  // 预热：图标本来是第一次用到才画（两张 128 像素的画布 + 投影 + 转成 data URL，都是同步的），
  // 攒到第一次打开背包时会卡一下。启动后趁空闲分批画完：每一批只占几毫秒，不抢游戏的帧。
  let warming = false;
  function warm() {
    if (PXI && PXI.on) return PXI.warm(); // 像素风界面：图标都在一张图里，没有要画的
    if (warming) return;
    warming = true;
    const list = PXI ? keys().concat(PXI.late()) : keys();
    let i = 0;
    const idle = window.requestIdleCallback
      ? (fn) => window.requestIdleCallback(fn, { timeout: 80 })
      : (fn) => setTimeout(() => fn(null), 30);
    const slice = (deadline) => {
      const t0 = performance.now();
      while (i < list.length) {
        cls(list[i++]);
        // 至少画一个；之后看这一帧还有没有空。一直等不到空闲（超时触发）或没有 deadline 的环境，按 6 毫秒一批
        const idleNow = deadline && deadline.timeRemaining && !deadline.didTimeout;
        if (idleNow ? deadline.timeRemaining() < 4 : performance.now() - t0 > 6) break;
      }
      if (i < list.length) idle(slice);
    };
    idle(slice);
  }

  // ---------- 像素风界面的图标（ui-px-icons） ----------
  // 设置「像素画面」开着（html.ui-px）时，图标换成事先生成好的像素图：assets/ui/icons-px.png，一张图里八种格数（16–32 格），
  // 键的顺序和位置在 js/assets/ui-icons.js（tools/ui-px/icons.mjs 生成；改了这个文件里的图标要重跑，npm test 会查）。
  // 显示：.ico 自己当尺寸容器，::before 按格子大小挑一种格数（下面 rules() 里的 @container），每个图标像素正好是整数个屏幕像素，不缩放。
  // 图集里没有的键照旧用上面的画法。关着时下面一条规则都不生效，和没有这一段时一样。
  const PXI = (() => {
    const A = window.CA_UI_ICONS, de = document.documentElement;
    if (!A || !(window.CSS && CSS.supports && CSS.supports('container-type: size'))) return null; // 老浏览器没有尺寸容器：用原来的图标
    const at = {};
    A.keys.split(' ').forEach((k, i) => (at[k] = i + 1));
    const NS = Object.keys(A.at).map(Number).sort((a, b) => a - b), want = new Set(), extra = new Map(); // want：像素风下要过的键（关掉时要把原来的图标补画出来）；extra：图集里没有、照旧画的键 → 规则
    let st = null, img = null, okImg = false, sig = '', leave = 0;
    // 格子 D 个屏幕像素见方：图标像素先取界面像素那么大（P 个屏幕像素），格子太小、放不下 16 格时再小一号；格数取放得下的最大一种
    const pick = (D, P) => {
      let q = Math.max(P, Math.floor(D / NS[NS.length - 1]));
      while (q > 1 && Math.floor(D / q) < NS[0]) q--;
      return [NS.filter((n) => n <= D / q).pop() || NS[0], q];
    };
    // 宽 D（可以带小数）的格子用哪一档：一格图标放大到 2 个屏幕像素以上时，允许整张图比格子多出不到 1 px（每边半个像素，看不出来），
    // 不然 1440p 的背包格 65.5 px 差半个像素放不下 22 格，掉到 20 格，图标小一圈
    const fit = (D, P) => {
      const f = pick(Math.floor(D + 1), P);
      return f[1] > 1 ? f : pick(Math.floor(D + 0.25), P);
    };
    // 一半宽是多少 cqw：本来就是 50；界面缩放（body 的 zoom）下 WebKit 把容器单位多乘了一遍缩放，量出来除掉。
    // 量布局尺寸（offsetWidth），不量屏幕上的框：转屏时 body 带着 rotate(90deg)，getBoundingClientRect 量到的是转过去的框，
    // 1 px 高的子块宽成了 1，一半算成 5000 cqw，图标被挤出去上千像素（分片跑 844×340 撞到的，f61e2d2）。1000 px 的块：取整误差不到千分之一
    function half() {
      const a = document.createElement('div');
      a.style.cssText = 'position:absolute;left:0;top:0;width:1000px;height:10px;visibility:hidden;container-type:size';
      a.innerHTML = '<div style="width:50cqw;height:1px"></div>';
      document.body.appendChild(a);
      const w = a.offsetWidth, c = a.firstChild.offsetWidth;
      a.remove();
      return w > 0 && c > 0 ? +((25 * w) / c).toFixed(3) : 50;
    }
    function rules() {
      const u = G.uipx ? G.uipx.st : { P: 1, kd: 1 }, hf = half(), s = u.P + '|' + u.kd + '|' + hf;
      if (st && s === sig) return;
      sig = s;
      const px = (v) => +(v / u.kd).toFixed(5) + 'px';
      // 用 float 摆、不用定位：和原来的背景图一样画在文字底下，也不用管 .ico 自己是不是定位元素（float 的外边距不会和外面合并）
      const face = ([n, q]) => {
        const o = A.at[n], S = n * q, H = px(S / 2);
        return '{width:' + px(S) + ';height:' + px(S) + ';margin:calc(' + hf + 'cqh - ' + H + ') 0 0 calc(' + hf + 'cqw - ' + H + ');background-size:' + px(A.w * q) + ' ' + px(A.h * q) +
          ';background-position:calc(' + px(-o[0] * q) + ' - var(--ix)*' + px(S) + ') calc(' + px(-o[1] * q) + ' - var(--iy)*' + px(S) + ')}';
      };
      let css = '.ico{--ix:0;--iy:0;container:pxi/size}' +
        '.ico::before{content:"";float:left;background:url(' + A.src + ') no-repeat;image-rendering:pixelated}.ico::before' + face([NS[0], 1]);
      let last = '';
      for (let D = NS[0]; D <= 640; D++) {
        const f = pick(D, u.P), k = f.join();
        if (k === last) continue;
        last = k;
        const m = px(D - (f[1] > 1 ? 1 : 0.25)); // 和 fit 一致；界面缩放下格子常差零点几个像素，放宽一点
        css += '@container pxi (min-width:' + m + ') and (min-height:' + m + '){.ico::before' + face(f) + '}';
      }
      for (const k in at) css += '.ico-' + k + '{--ix:' + (at[k] % A.cols) + ';--iy:' + Math.floor(at[k] / A.cols) + '}';
      css += [...extra.values()].join('');
      if (!st) {
        st = document.createElement('style');
        st.id = 'icon-rules-px';
        document.head.appendChild(st);
      }
      st.textContent = css;
    }
    function load() {
      if (img) return;
      img = new Image();
      img.onload = () => (okImg = true);
      img.onerror = () => { API.dead = true; swap(false); warm(); }; // 图没取到：用原来的图标
      img.src = A.src;
    }
    function swap(on) {
      API.on = on;
      if (sheet) sheet.disabled = on;
      if (on) rules();
      if (st) st.disabled = !on;
    }
    // 关掉「像素画面」：页面上正用着的图标，原来的样子多半还没画过。先趁空闲一个一个画好（这期间照旧显示像素图标），再一次换过去，然后接着预热剩下的
    function off() {
      const id = ++leave;
      const miss = () => {
        const s = new Set();
        for (const e of document.querySelectorAll('.ico')) for (const c of e.classList) if (c.startsWith('ico-') && at[c.slice(4)] && !(c.slice(4) in cache)) s.add(c.slice(4));
        return s;
      };
      const step = () => {
        if (id !== leave) return;
        const t0 = performance.now();
        for (const k of miss()) {
          url(k);
          if (performance.now() - t0 > 6) return void setTimeout(step, 0);
        }
        swap(false);
        for (const e of document.querySelectorAll('.ico')) for (const c of e.classList) if (c.startsWith('ico-')) cls(c.slice(4)); // 画好了，这里登记成规则
        warming = false;
        warm();
      };
      setTimeout(step, 0);
    }
    const API = {
      on: false,
      dead: false,
      at,
      pick,
      fit,
      cls(key) {
        if (!at[key] && !extra.has(key)) { // 图集里没有：照旧画，规则写在像素这张表里
          const u = url(key), r = u ? '.ico-' + key + '{background-image:url(' + u + ') !important}' : '';
          extra.set(key, r);
          if (r) st.sheet.insertRule(r, st.sheet.cssRules.length);
        }
        want.add(key);
        return 'ico-' + key;
      },
      warm: load,
      ready: () => okImg,
      late: () => [...want],
    };
    const sync = () => {
      const on = de.classList.contains('ui-px') && !API.dead;
      if (on) {
        leave++;
        swap(true);
        load();
      } else if (API.on) off();
    };
    if (de.classList.contains('ui-px')) swap(true);
    window.addEventListener('uipx', sync);
    return API;
  })();

  G.icons = {
    url,
    cls,
    html,
    keys,
    warm,
    ready: () => (PXI && PXI.on ? PXI.ready() : keys().every((k) => k in cache)), // 是否全部画好了（测试用）
    itemKey,
    item: (item, extra) => html(itemKey(item), extra),
    slot: (slot, extra) => html('it-' + slot + '-0-0', extra), // 空装备栏的占位剪影
    cur: (id, extra) => html('cur-' + id, extra),
    spark: (extra) => html('spark', extra), // 火星
    sparkColor: SPARK_COL,
    skill: (id, extra, v) => html('sk-' + id + (v ? '.' + v : ''), extra), // v：指定刻式（装填三种元素的图标不同，见 alias）
    sup: (id, extra) => html('sup-' + id, extra),
    ail: (id, extra) => html('ail-' + id, extra),
    blank: (extra) => html('blank', extra), // 无铭技能宝石
    frag: (id, extra) => html('fr-' + id, extra), // 烛芯：用到时才画，不进 keys()（低画质的图标预热不多画）
    fragIcons: () => Object.keys(FRAG_DRAW).map((id) => 'fr-' + id), // 测试用
    ui: (id, extra) => html('ui-' + id, extra), // 触屏按钮图标：用到时才画，不进 keys()（不加重图标预热）
    uiIcons: () => Object.keys(UI_DRAW), // 测试用
    stIcons: () => Object.keys(ST_DRAW), // 状态图标（buff 条），像素图集要逐个收进去
    // 职业被动 / 角色技的图标键（bugs-1215）：没有画法的返回 ''（界面照旧写名字的第一个字）。用到时才画，不进 keys()（不加重图标预热）
    cpKey: (cls, id) => { const k = cls + '_' + id; return CP_ALIAS[k] || (CP_DRAW[k] ? 'cp-' + k : ''); },
    cpIcons: () => Object.keys(CP_DRAW), // 测试 / 像素图集用
    cpAll: () => Object.keys(CP_ALIAS).concat(Object.keys(CP_DRAW)), // 有图标的「职业_被动 id」（测试用）
    basicBlank: (extra) => html('basicnone', extra), // 武器普攻卡没拿远程武器时的空白图标
    wsk: (type, extra) => html('wsk-' + type, extra), // 按武器类型的武器技图标（技能数据还没有时的退路）
    weaponType, // 武器基底下标 → 'blade' | 'staff' | 'wand' | 'daggers' | 'hammer' | 'bow' | 'katana' | 'banner'
    wskColor: (type) => WSKILL_COLOR[type] || '#e6dfd0',
    supColor: (id) => SUP_TINT[supKey(id)] || '#d8d8e0',
    uqIcons: () => Object.keys(UQ_DRAW), // 有自己图标的烬铸（测试用）
    rqIcons: () => Object.keys(RQ_DRAW), // 有自己图标的渊契（测试用）
    rqWarm, // 此刻在预热列表里的渊契
    warmRelic,
    ally: ALLY,
    px: PXI, // 像素风界面的图集（null：浏览器不支持）
  };
})();
