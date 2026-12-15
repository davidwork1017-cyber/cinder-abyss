'use strict';
// 小地图图标（minimap-v2）：像素图标图集（js/assets/mm-atlas.js，tools/mm-atlas/gen.mjs 从游戏里的模型生成）+ 图集没好时顶上的矢量图形。
// 规矩：图标 1 个像素 = 1 个 CSS 像素，按设备像素对齐、不做平滑，所以 1 / 2 / 3 倍屏都清楚；触屏的小地图缩小时只挪位置，图标不跟着缩。
// 分类看外框（剪影 + 色边 = 活物 / 人物；六边形 = 异兆；方框 = 传送门），是谁看剪影，敌我看色边（红 = 敌、金 = 精英 / 你、绿 = 商人、青 = 祈坛），王冠 = 首领。
// G.mmIcons：
//   load()                    开始解码图集（第一次画小地图时调；不进开机 / 进区的路径）
//   sprite(g, id, x, y, dpr)  在 (x, y)（CSS 像素）画一个图集图标，返回 false = 图集还没好或没有这个 id（调用方画 glyph）
//   glyph(g, kind, x, y, a)   矢量图形（kind 见 GLYPH）
//   chevron(g, x, y, face, dpr, r)  你的朝向：图标外面 r 处一个金色小箭头（8 个方向）
//   label(id)                 图标的名字（图例、悬停 / 长按提示用）
//   legendHtml()              帮助里「小地图」一页的图例
(function () {
  const G = window.G;
  const A = window.CA_MM_ATLAS || null;
  const TAU = Math.PI * 2;
  let img = null, ok = false, failed = false;
  function load() {
    if (img || !A) return;
    img = new Image();
    img.onload = () => { ok = true; };
    img.onerror = () => { failed = true; };
    img.src = A.src;
  }
  // clip（可选）：{ x0, y0, x1, y1 } 画面坐标的框，图标贴着框边时把源矩形裁掉出框的那一截（不用 g.clip，便宜）
  function sprite(g, id, x, y, dpr, clip) {
    if (!ok) {
      if (!img) load();
      return false;
    }
    const a = A.map[id];
    if (!a) return false;
    let sx = a[0], sy = a[1], w = a[2], h = a[3];
    let dx = Math.round((x - a[4]) * dpr) / dpr, dy = Math.round((y - a[5]) * dpr) / dpr;
    if (clip) {
      const l = Math.max(0, Math.ceil(clip.x0 - dx)), t = Math.max(0, Math.ceil(clip.y0 - dy));
      const r = Math.max(0, Math.ceil(dx + w - clip.x1)), b = Math.max(0, Math.ceil(dy + h - clip.y1));
      if (l + r >= w || t + b >= h) return true; // 整个在框外：算画过了（不画矢量的）
      sx += l;
      sy += t;
      dx += l;
      dy += t;
      w -= l + r;
      h -= t + b;
    }
    const sm = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(img, sx, sy, w, h, dx, dy, w, h);
    g.imageSmoothingEnabled = sm;
    return true;
  }
  // 8 个方向：face 是世界里的朝向（sin(face), cos(face)) = (x, z)；小地图上 +x 向右、+z 向下
  const DIRS = ['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw'];
  function chevron(g, x, y, face, dpr, r, clip) {
    const o = ((Math.round((Math.atan2(Math.sin(face), Math.cos(face)) / TAU) * 8) % 8) + 8) % 8, ang = (o / 8) * TAU;
    const cx = x + Math.sin(ang) * r, cy = y + Math.cos(ang) * r;
    if (sprite(g, 'chev_' + DIRS[o], cx, cy, dpr, clip)) return;
    glyph(g, 'player', x, y, { face });
  }

  // ---------- 矢量图形（图集没好时，或者没有对应的像素图标）----------
  const INK = 'rgba(14,9,7,0.92)';
  function poly(g, pts, x, y) {
    g.beginPath();
    g.moveTo(x + pts[0], y + pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(x + pts[i], y + pts[i + 1]);
    g.closePath();
  }
  function inkFill(g, fill, lw) {
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.lineWidth = lw || 2.5;
    g.stroke();
    g.fillStyle = fill;
    g.fill();
  }
  function hexP(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6;
      if (i) g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      else g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.closePath();
  }
  const EV_COL = { guard: '#b48cff', box: '#ffd75e', wanderer: '#ff9a3c', trial: '#ff5a4a', echo: '#ff9a9a', ember: '#ff8a3c' };
  const GLYPH = {
    player(g, x, y, a) {
      const f = (a && a.face) || 0, s = Math.sin(f), c = Math.cos(f);
      const P = (fx, fy) => [x + s * fy + c * fx, y + c * fy - s * fx];
      const p = [P(0, 7.5), P(-5.5, -5), P(0, -2.2), P(5.5, -5)];
      g.beginPath();
      p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
      g.closePath();
      g.lineJoin = 'round';
      g.strokeStyle = INK;
      g.lineWidth = 3.5;
      g.stroke();
      g.strokeStyle = '#ffc95e';
      g.lineWidth = 1.6;
      g.stroke();
      g.fillStyle = '#fff4dc';
      g.fill();
    },
    boss(g, x, y) {
      poly(g, [0, -5, 7, 2, 0, 9, -7, 2], x, y - 1);
      inkFill(g, '#e0404a');
      poly(g, [-5, -4, -5, -10, -2.5, -7, 0, -11, 2.5, -7, 5, -10, 5, -4], x, y - 1);
      inkFill(g, '#ffcc4d', 2);
    },
    mini(g, x, y, a) {
      poly(g, [0, -3.5, 5, 1.5, 0, 6.5, -5, 1.5], x, y);
      inkFill(g, a && a.dim ? '#6a5e5e' : '#e0404a');
      poly(g, [-3.5, -2.8, -3.5, -7, 0, -4.8, 3.5, -7, 3.5, -2.8], x, y);
      inkFill(g, '#ffcc4d', 2);
    },
    elite(g, x, y) {
      g.beginPath();
      g.arc(x, y, 5, 0, TAU);
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = '#ffc04a';
      g.lineWidth = 1.4;
      g.stroke();
      g.beginPath();
      g.arc(x, y, 2.4, 0, TAU);
      inkFill(g, '#ff7a50', 1.5);
    },
    chest(g, x, y, a) {
      const open = a && a.dim;
      g.beginPath();
      g.roundRect(x - 4.5, y - 3.5, 9, 7, 1.5);
      inkFill(g, open ? '#5e5448' : '#9a7a56');
      g.fillStyle = open ? '#3e362e' : '#5c3a24';
      g.fillRect(x - 4, y - 0.8, 8, 1.2);
      g.fillRect(x - 0.7, y - 1.3, 1.4, 2.6);
    },
    portal(g, x, y) {
      g.beginPath();
      g.ellipse(x, y, 5, 6.5, 0, 0, TAU);
      g.strokeStyle = INK;
      g.lineWidth = 4.5;
      g.stroke();
      g.strokeStyle = '#b9a4ff';
      g.lineWidth = 2.2;
      g.stroke();
      g.fillStyle = '#e6dcff';
      g.fillRect(x - 1, y - 1, 2, 2);
    },
    shrine(g, x, y, a) {
      poly(g, [-2.5, 6, -1.6, -2, 1.6, -2, 2.5, 6], x, y);
      inkFill(g, '#9fb4c0', 2);
      g.beginPath();
      g.arc(x, y - 4.8, 2.6, 0, TAU);
      inkFill(g, a && a.dim ? '#6a8890' : '#5fe0f0', 2);
    },
    trader(g, x, y) {
      g.beginPath();
      g.arc(x, y - 3.6, 2.6, 0, TAU);
      g.moveTo(x - 4.5, y + 5.5);
      g.lineTo(x - 3, y - 0.5);
      g.lineTo(x + 3, y - 0.5);
      g.lineTo(x + 4.5, y + 5.5);
      g.closePath();
      inkFill(g, '#5fe07a', 2.2);
    },
    // 路上的铁匠（forge-wander）：同拾烬客的人形，炭火的暖色
    smith(g, x, y, a) {
      g.beginPath();
      g.arc(x, y - 3.6, 2.6, 0, TAU);
      g.moveTo(x - 4.5, y + 5.5);
      g.lineTo(x - 3, y - 0.5);
      g.lineTo(x + 3, y - 0.5);
      g.lineTo(x + 4.5, y + 5.5);
      g.closePath();
      inkFill(g, a && a.dim ? '#8a7a6a' : '#f2c48a', 2.2);
    },
    event(g, x, y, a) {
      const kind = a && a.kind, dim = a && a.dim;
      hexP(g, x, y, 6.5);
      inkFill(g, dim ? '#4a4450' : '#2c2236', 2.5);
      hexP(g, x, y, 6.5);
      g.strokeStyle = dim ? '#8a8090' : '#c8a0ff';
      g.lineWidth = 1.2;
      g.stroke();
      g.fillStyle = g.strokeStyle = dim ? '#9a90a0' : EV_COL[kind] || '#ddd';
      g.lineWidth = 1.6;
      if (kind === 'guard') {
        g.beginPath();
        g.moveTo(x - 2.8, y + 2.8);
        g.lineTo(x + 2.8, y - 2.8);
        g.stroke();
      } else if (kind === 'box') g.fillRect(x - 2.5, y - 2, 5, 4);
      else if (kind === 'wanderer') {
        poly(g, [0, -3.2, 3, 2.4, -3, 2.4], x, y);
        g.fill();
      } else if (kind === 'trial') {
        g.beginPath();
        g.moveTo(x - 2.5, y + 2.5);
        g.lineTo(x + 2.5, y - 2.5);
        g.moveTo(x - 2.5, y - 2.5);
        g.lineTo(x + 2.5, y + 2.5);
        g.stroke();
      } else if (kind === 'echo') {
        poly(g, [0, -3, 3, 0, 0, 3, -3, 0], x, y);
        g.stroke();
      } else if (kind === 'ember') {
        g.beginPath();
        g.arc(x, y, 1.8, 0, TAU);
        g.fill();
      } else g.fillRect(x - 1, y - 1, 2, 2);
    },
    unseen(g, x, y) {
      hexP(g, x, y, 5.5);
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = '#b8b8b8';
      g.lineWidth = 1.4;
      g.stroke();
    },
  };
  function glyph(g, kind, x, y, a) {
    const f = GLYPH[kind];
    if (f) f(g, x, y, a);
  }

  // ---------- 名字 ----------
  function label(id) {
    if (!id) return '';
    if (id === 'hero') return G.T('你');
    let m = /^elite_(.+)$/.exec(id);
    if (m) return G.TF('精英 · {name}', { name: (G.MOBS[m[1]] && G.MOBS[m[1]].name) || '' });
    if ((m = /^(mini|gate)_(.+?)(_dim)?$/.exec(id))) {
      const D = G.MINI_BOSS && G.MINI_BOSS[m[2]];
      const v = { name: D ? D.name : '' };
      if (m[1] === 'gate') return m[3] ? G.TF('守关 · {name} · 已打倒', v) : G.TF('守关 · {name}', v);
      return m[3] ? G.TF('小首领 · {name} · 已打倒', v) : G.TF('小首领 · {name}', v);
    }
    if ((m = /^boss_(.+)$/.exec(id))) return G.TF('首领 · {name}', { name: (G.BOSSES[m[1]] && G.BOSSES[m[1]].name) || '' });
    if ((m = /^ev_echo_/.exec(id))) return G.TF('异兆 · {name}', { name: G.ENCOUNTERS.echo.name });
    if (id === 'ev_unseen') return G.T('异兆 · 还没走近');
    if ((m = /^ev_([a-z]+)/.exec(id))) return G.TF('异兆 · {name}', { name: (G.ENCOUNTERS[m[1]] && G.ENCOUNTERS[m[1]].name) || '' });
    return { chest: G.T('宝箱'), chest_open: G.T('宝箱 · 开过了'), portal: G.T('传送门'), trader: G.TF('{name} · 买卖', { name: G.ENCOUNTERS.trader.name }), smith: G.TF('{name} · 免费改一次', { name: G.ENCOUNTERS.smith.name }), smith_dim: G.TF('{name} · 免费的用过了', { name: G.ENCOUNTERS.smith.name }), shrine: G.ENCOUNTERS.shrine.name, shrine_dim: G.TF('{name} · 用过了', { name: G.ENCOUNTERS.shrine.name }) }[id] || '';
  }

  // ---------- 图例（帮助里的「小地图」一页）----------
  let cssDone = false;
  function css() {
    if (cssDone || !A) return;
    cssDone = true;
    const s = document.createElement('style');
    s.textContent = '.mm-ico{display:inline-block;vertical-align:middle;background-image:url(' + A.src + ');background-repeat:no-repeat;image-rendering:pixelated;background-size:' + A.w * 2 + 'px ' + A.h * 2 + 'px}';
    document.head.appendChild(s);
  }
  function icoHtml(id) {
    const a = A && A.map[id];
    if (!a) return '<i class="mm-ico"></i>';
    css();
    return '<i class="mm-ico" style="width:' + a[2] * 2 + 'px;height:' + a[3] * 2 + 'px;background-position:-' + a[0] * 2 + 'px -' + a[1] * 2 + 'px"></i>';
  }
  const LEGEND = [
    ['hero', G.T('你：白边圆框，伸出来的金色小箭头指着你面朝的方向')],
    ['boss_golem', G.T('首领：带三齿王冠，每个首领各是自己的样子')],
    ['gate_ash_smith', G.T('小首领：一齿王冠；出口前守关的两齿，打倒了变暗')],
    ['elite_husk', G.T('精英：金边（金边只表示精英）')],
    ['dot', G.T('小怪：红点，只显示你附近的')],
    ['chest', G.T('宝箱：暗铜色细边的小箱子，开过的变暗')],
    ['portal', G.T('传送门')],
    ['trader', G.T('拾烬客：买卖装备')],
    ['smith', G.T('铁匠：免费改一次装备')], // 认识铁匠以后才列（legendHtml）
    ['shrine', G.T('祈坛：碰一下拿一段增益')],
    ['ev_box', G.T('异兆：紫色六边形，里面是这件事的样子')],
    ['ev_unseen', G.T('灰色六边形：还没走近的异兆')],
    ['quest', G.T('主线：金圈；目标在框外时，框边有金色三角指过去')],
  ];
  function legendHtml() {
    return (
      '<div class="mm-legend">' +
      LEGEND.filter((r) => r[0] !== 'smith' || (G.smith && G.smith.met())).map((r) => {
        const ico = r[0] === 'dot' ? '<i class="mm-dot"></i>' : r[0] === 'quest' ? '<i class="mm-qring"></i>' : icoHtml(r[0]);
        return '<div class="mm-row"><span class="mm-ic">' + ico + '</span><span>' + r[1] + '</span></div>';
      }).join('') +
      '</div>'
    );
  }

  G.mmIcons = { load, ready: () => ok, failed: () => failed, has: (id) => !!(A && A.map[id]), sprite, chevron, glyph, label, legendHtml, atlas: () => A };
})();
