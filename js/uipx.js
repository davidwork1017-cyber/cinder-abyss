// ui-px：像素风界面里要用画布画的几件（生命 / 魔力珠、天赋盘、脚下的弧线），和界面像素的尺寸。样式在 css/ui-px*.css，只在 html.ui-px 下生效。
// 开关跟着设置「像素画面」走（index.html 开头按 CA_LAB.px 给 html 加 ui-px；设置里拨开关时 ui.js 调 G.uipx.set）。关着时这里什么都不做，界面和没有这个文件时一样。只碰界面，不碰模拟、存档、随机数。
// 一个界面像素永远是整数个屏幕像素：P = round(2 × 界面缩放 × devicePixelRatio)，CSS 里用 var(--p)（换算回界面坐标的长度）：
//   --p 一个界面像素；--bw 细边（= --p）；--tp 一个屏幕像素（文字描边）；--sh 硬投影
// 别的模块要跟着开关 / 尺寸变（图标、数字）：window 上的 'uipx' 事件，读 G.uipx.on / G.uipx.st
(function () {
  const G = window.G, de = document.documentElement;
  const st = { P: 2, T: 2, k: 1, kd: 1 };
  const PAL = [0x07060a, 0x120e16, 0x1c1722, 0x2a2430, 0x3a3340, 0x4e4654, 0x655c69, 0x82797f, 0xa39a98, 0xcfc6bb, 0x2a1a14, 0x40281c, 0x5c3a24, 0x7c5232, 0xa0703e, 0x5a1a12, 0x8c2a16, 0xc4441c, 0xe8702a, 0xf6a443, 0xffd37a, 0xfff1c8, 0x6e1420, 0xa82230, 0xe0404a, 0x14203a, 0x23385c, 0x3a5c8a, 0x6a94c4, 0xa8d0f0, 0x163428, 0x2a5a40, 0x4c8a5a, 0x2a6a6c, 0x58b0a8, 0x2c1840, 0x4a2a6c, 0x7a4ab0, 0xb08ae0, 0x6a3a48, 0xa8606e, 0xd898a0, 0x9a6a4e, 0xd4a07a, 0x6e7a24, 0xb0c03e, 0x5e4a52, 0x8c7472]; // = js/pixel.js 的色板（那个文件在「像素画面」关着时不加载；tools/ui-px/gen.mjs --check 核对两边一样）
  const INK = 0x07060a;
  const cnv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const CTX = { willReadFrequently: true };
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  // warm：不落到 1–5 号那几档偏紫的深灰（界面的底是暖的褐色）
  function near(r, g, b, warm) {
    let bi = 0, bd = 1e9;
    for (let i = 0; i < PAL.length; i++) { if (warm && i && i < 6) continue; const p = PAL[i], x = r - (p >> 16), y = g - ((p >> 8) & 255), z = b - (p & 255), d = x * x * 0.3 + y * y * 0.55 + z * z * 0.15; if (d < bd) (bd = d), (bi = p); }
    return bi;
  }
  const put = (d, i, c, a) => { d[i] = c >> 16; d[i + 1] = (c >> 8) & 255; d[i + 2] = c & 255; d[i + 3] = a === undefined ? 255 : a; };
  const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s), a = m ? m[1].split(/[\s,/]+/).map(Number) : [0, 0, 0]; return s.startsWith('color(srgb') ? /srgb ([^)]+)/.exec(s)[1].split(/[\s/]+/).slice(0, 3).map((v) => Math.round(+v * 255)) : a; };


  // ---------- 尺寸 ----------
  function metrics() {
    st.k = G.uiK || 1;
    st.kd = st.k * (window.devicePixelRatio || 1);
    st.P = Math.max(1, Math.round(st.T * st.kd));
    const s = de.style, p = st.P / st.kd;
    s.setProperty('--p', p + 'px');
    s.setProperty('--bw', p + 0.004 + 'px');
    s.setProperty('--tp', Math.max(1, Math.round(st.kd)) / st.kd + 'px');
    s.setProperty('--sh', p + 'px');
  }

  // ---------- 生命 / 魔力珠：N × N 的画布，液面按格走，只在格数变了时重画 ----------
  const LIQ = { life: [0xe0404a, 0xa82230, 0x6e1420, 0x5a1a12], mana: [0x6a94c4, 0x3a5c8a, 0x23385c, 0x14203a] };
  const orbs = [];
  function orbBuild() {
    if (orbs.length) return;
    for (const id of ['life', 'mana']) {
      const el = document.querySelector('#hud .orb.' + id);
      if (!el) continue;
      const c = cnv(1, 1);
      c.className = 'uipx-orb';
      el.insertBefore(c, el.querySelector('.orb-res'));
      orbs.push({ id, el, c, fill: el.querySelector('.orb-fill'), key: '' });
    }
  }
  function orbDraw(o) {
    const w = o.el.clientWidth + 12; // 连外圈的铜环（原来是画在外面的 box-shadow）
    if (w < 40) return;
    const N = Math.round((w * st.kd) / st.P), m = /translateY\(([\d.]+)%/.exec(o.fill.style.transform), lv = m ? 1 - m[1] / 100 : 1, R = N / 2, rr = R - 4, surf = Math.round(R + rr - 2 * rr * lv), key = N + ':' + surf;
    if (o.key === key) return;
    o.key = key;
    o.c.width = o.c.height = N;
    o.c.style.width = o.c.style.height = (N * st.P) / st.kd + 'px';
    const g = o.c.getContext('2d', CTX), im = g.createImageData(N, N), d = im.data, L = LIQ[o.id];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = x + 0.5 - R, dy = y + 0.5 - R, r = Math.hypot(dx, dy), i = (y * N + x) * 4, by = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
      if (r > R) continue;
      const lit = (-dx - dy) / (r || 1); // 左上来光
      if (r > R - 1) { put(d, i, INK); continue; }
      if (r > R - 3) { put(d, i, r > R - 2 ? (lit > 0.75 ? 0xf6a443 : lit > -0.2 ? 0xa0703e : 0x7c5232) : lit > -0.2 ? 0x7c5232 : 0x40281c); continue; }
      if (r > R - 4) { put(d, i, INK); continue; }
      const wave = surf + Math.round(Math.sin(x * 0.42 + 1) * 0.8);
      if (y < wave) { const v = r / rr + (by - 0.5) * 0.25; put(d, i, v > 0.86 ? 0x07060a : v > 0.5 ? 0x07060a : 0x2a1a14); continue; }
      if (y === wave) { put(d, i, o.id === 'life' ? 0xf6a443 : 0xa8d0f0); continue; }
      // 液体：越往下、越靠边越暗，四档色之间用有序抖动过渡
      const v = ((y - wave) / (2 * rr)) * 1.5 + Math.pow(r / rr, 4) * 1.5 - lit * 0.32 * (r / rr) + 0.25;
      const t = Math.max(0, Math.min(2.999, v)), b = Math.floor(t);
      put(d, i, L[t - b > by ? Math.min(3, b + 1) : b]);
    }
    // 玻璃反光：左上一小段折线，两格宽
    const gl = [[-0.62, -0.34], [-0.55, -0.45], [-0.46, -0.55], [-0.35, -0.64]];
    for (const [a, b] of gl) { const x = Math.round(R + a * rr), y = Math.round(R + b * rr); for (const [i, j] of [[0, 0], [1, 0]]) put(d, ((y + j) * N + x + i) * 4, 0xcfc6bb); }
    const sx = Math.round(R - 0.24 * rr), sy = Math.round(R - 0.72 * rr);
    put(d, (sy * N + sx) * 4, 0xcfc6bb);
    g.putImageData(im, 0, 0);
  }

  // 天赋盘、世界地图的框会自己变大变小（提示行出来、转屏、选中地点后收窄）：盯着框的尺寸重画，不留旧尺寸的画布
  const hosts = { tree: null, map: null };
  function follow(k, host) {
    if (hosts[k] === host || !ro) return;
    if (hosts[k]) ro.unobserve(hosts[k]);
    ro.observe((hosts[k] = host));
  }

  // ---------- 天赋盘：连线和节点画在一张低分辨率画布上，垫在 SVG 下面；SVG 的图形藏起来，只留文字和点击区 ----------
  let treeKey = '';
  function tree() {
    const svg = document.getElementById('tree-svg');
    if (!svg) { treeKey = ''; return; }
    const host = svg.parentNode;
    follow('tree', host);
    const W = host.clientWidth, H = host.clientHeight, vb = svg.viewBox.baseVal, u = st.kd / st.P;
    let c = host.querySelector('.uipx-tree');
    const key = [vb.x, vb.y, vb.width, vb.height, W, H, st.P, svg.querySelectorAll('.alloc').length].join();
    if (c && key === treeKey) return;
    treeKey = key;
    if (!c) { c = cnv(1, 1); c.className = 'uipx-tree'; host.insertBefore(c, svg); }
    const w = Math.ceil(W * u), h = Math.ceil(H * u), s = Math.min(W / vb.width, H / vb.height), ox = (W - vb.width * s) / 2 - vb.x * s, oy = (H - vb.height * s) / 2 - vb.y * s;
    c.width = w; c.height = h;
    c.style.width = w / u + 'px'; c.style.height = h / u + 'px';
    const g = c.getContext('2d', CTX), X = (x) => Math.round((x * s + ox) * u), Y = (y) => Math.round((y * s + oy) * u), css = (n) => '#' + n.toString(16).padStart(6, '0'), sn = (r, gg, b) => css(near(r, gg, b));
    const dot = (x, y, t, col) => { g.fillStyle = col; g.fillRect(x - (t >> 1), y - (t >> 1), t, t); };
    // 底盘的刻度圈：隔几格一个点
    for (const e of svg.querySelectorAll('.tdeco circle')) { const r = +e.getAttribute('r') * s * u, n = Math.round((r * 6.283) / 4); for (let i = 0; i < n; i++) dot(Math.round(X(0) + Math.cos((i / n) * 6.283) * r), Math.round(Y(0) + Math.sin((i / n) * 6.283) * r), 1, css(0x2a1a14)); }
    const line = (x0, y0, x1, y1, t, col) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1; for (let i = 0; i <= n; i++) dot(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), t, col); };
    const E = [...svg.querySelectorAll('.te')].map((e) => ({ a: ['x1', 'y1', 'x2', 'y2'].map((k) => +e.getAttribute(k)), on: e.classList.contains('on'), near: e.classList.contains('near'), c: rgb(getComputedStyle(e).stroke) }));
    for (const e of E) line(X(e.a[0]), Y(e.a[1]), X(e.a[2]), Y(e.a[3]), e.on ? 4 : 3, css(INK));
    for (const e of E) line(X(e.a[0]), Y(e.a[1]), X(e.a[2]), Y(e.a[3]), e.on ? 2 : 1, e.on || e.near ? sn(...e.c) : css(0x5c3a24));
    for (const n of svg.querySelectorAll('.tn')) {
      const t = n.transform.baseVal[0].matrix, x = X(t.e), y = Y(t.f), r = Math.max(2, Math.round(+n.dataset.r * s * u)), cl = n.classList, raw = getComputedStyle(n).getPropertyValue('--c').trim();
      const v = parseInt(raw.slice(1), 16) || 0xffb066, col = [(v >> 16) & 255, (v >> 8) & 255, v & 255], al = cl.contains('alloc') || cl.contains('start'), av = cl.contains('avail');
      const mid = sn(...col), lo = sn(...col.map((a) => a * 0.45)), hi = sn(...col.map((a) => a + (255 - a) * 0.5));
      const key = cl.contains('keystone'), big = cl.contains('notable') || cl.contains('start') || key;
      const e = key ? Math.round(r * 1.3) + 1 : r + 1;
      for (let j = -e; j <= e; j++) for (let i = -e; i <= e; i++) {
        const q = key ? Math.abs(i) + Math.abs(j) - Math.round(r * 1.3) + r : Math.hypot(i, j), lit = i + j < 0;
        if (q > r + 0.6) continue;
        g.fillStyle = q > r - 0.4 ? css(INK) : q > r - 1.4 ? (al ? (lit ? css(0xfff1c8) : hi) : av ? (lit ? hi : mid) : lit ? css(0x7c5232) : css(0x40281c)) : al ? (big && q < r * 0.42 ? css(0xfff1c8) : lit ? mid : lo) : big && q < r * 0.42 ? (av ? mid : css(0x5c3a24)) : css(av ? 0x2a1a14 : INK);
        g.fillRect(x + i, y + j, 1, 1);
      }
    }
  }


  // ---------- 脚下的生命 / 魔力弧：同样的位置和弧度，画成格子 ----------
  const arc = { c: null, key: '' };
  const ARC_W = 104, ARC_H = 36; // 和 ui.js initWorldUi 里 svg 的 viewBox（-52 -6 104 36）一样
  function arcDraw() {
    const host = document.getElementById('parc'), L = host && host.querySelector('.pa-life'), M = host && host.querySelector('.pa-mana');
    if (!L || !M) return;
    const q = (e) => { const m = /^([\d.]+)/.exec(e.style.strokeDasharray); return m ? +m[1] : 100; };
    const lq = q(L), mq = q(M), u = st.kd / st.P, key = [lq, mq, u].join();
    if (arc.c && arc.key === key) return;
    arc.key = key;
    if (!arc.c) { arc.c = cnv(1, 1); arc.c.className = 'uipx-arc'; host.appendChild(arc.c); }
    const w = Math.ceil(ARC_W * u), h = Math.ceil(ARC_H * u), g = arc.c.getContext('2d', CTX), im = g.createImageData(w, h), d = im.data, N = 160;
    arc.c.width = w; arc.c.height = h;
    arc.c.style.width = w / u + 'px'; arc.c.style.height = h / u + 'px';
    // 三次贝塞尔：M±5,23 C±24,23 ±41,15 ±45,2（从中间往外）
    const at = (t) => { const a = 1 - t; return [5 * a * a * a + 72 * a * a * t + 123 * a * t * t + 45 * t * t * t, 23 * a * a * a + 69 * a * a * t + 45 * a * t * t + 2 * t * t * t]; };
    const pts = []; let len = 0;
    for (let i = 0; i <= N; i++) { const p = at(i / N); if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]); pts.push([p[0], p[1], len]); }
    const px = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) put(d, (y * w + x) * 4, c); };
    const th = Math.max(2, Math.round(4 * u)); // 条有几格厚
    for (const pass of [0, 1]) for (const [s, v, hi, lo] of [[-1, lq, 0xe0404a, 0xa82230], [1, mq, 0x6a94c4, 0x3a5c8a]]) for (const [x, y, l] of pts) {
      const X = Math.round((s * x + 52) * u - th / 2), Y = Math.round((y + 6) * u - th / 2), on = v > 0 && l <= (len * v) / 100 + 0.01;
      if (!pass) { for (let j = -1; j <= th; j++) for (let i = -1; i <= th; i++) px(X + i, Y + j, INK); continue; }
      for (let j = 0; j < th; j++) for (let i = 0; i < th; i++) if (on || !d[((Y + j) * w + X + i) * 4 + 3] || d[((Y + j) * w + X + i) * 4] < 8) px(X + i, Y + j, on ? (j === 0 ? hi : lo) : 0x2a1a14);
    }
    g.putImageData(im, 0, 0);
  }

  // ---------- 世界地图的底图：缩到一格一个界面像素，吸到色板（有序抖动），盖在原图上面 ----------
  const wm = { key: '', c: null };
  const lut = new Int32Array(32768).fill(-1);
  function wmap() {
    const im = document.querySelector('#panel-body .wm-bg');
    if (!im) return;
    if (!im.complete || !im.naturalWidth) { im.addEventListener('load', wmap, { once: true }); return; }
    const host = im.parentNode;
    follow('map', host);
    const W = host.clientWidth, H = host.clientHeight, u = st.kd / st.P, w = Math.ceil(W * u), h = Math.ceil(H * u), svg = host.querySelector('.wm-svg'), key = [im.getAttribute('src').length, w, h, svg.innerHTML].join();
    if (!w || !h) return;
    let c = host.querySelector('.uipx-wm');
    if (c && c === wm.c && key === wm.key) return;
    if (c) c.remove();
    if (!wm.c || wm.key !== key) {
      c = cnv(w, h);
      c.className = 'uipx-wm';
      const g = c.getContext('2d', CTX);
      g.drawImage(im, 0, 0, W * u, H * u);
      // 区域圈、路线、没开的终点：原来是 SVG（style.css 的 .wm-reg / .wm-path），这里画成格子，SVG 里的藏起来
      const sx = (W * u) / 100, sy = (H * u) / 100, at = (e, k) => +e.getAttribute(k), css = (c) => '#' + c.toString(16).padStart(6, '0');
      const ell = [...svg.querySelectorAll('ellipse')].map((e) => ({ x: at(e, 'cx') * sx, y: at(e, 'cy') * sy, a: at(e, 'rx') * sx, b: at(e, 'ry') * sy, fill: e.getAttribute('fill'), c: e.getAttribute('stroke'), lock: e.parentNode.classList.contains('locked'), pin: e.classList.contains('wm-pinlock') }));
      for (const e of ell) {
        g.globalAlpha = e.pin ? 0.6 : e.lock ? 0.62 : 0.22;
        g.fillStyle = e.pin || e.lock ? '#0c0908' : e.fill;
        g.beginPath();
        g.ellipse(e.x, e.y, e.a, e.b, 0, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
      const D = g.getImageData(0, 0, w, h), d = D.data;
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
        const t = (BAYER[(y & 3) * 4 + (x & 3)] - 7.5) * 1.5, q = (v) => Math.max(0, Math.min(31, (v + t) >> 3)), r = q(d[i]), a = q(d[i + 1]), b = q(d[i + 2]), k = (r << 10) | (a << 5) | b;
        put(d, i, lut[k] < 0 ? (lut[k] = near(r * 8 + 4, a * 8 + 4, b * 8 + 4, b - r < 3)) : lut[k]);
      }
      g.putImageData(D, 0, 0);
      const dot = (x, y, t, col) => { g.fillStyle = css(col); g.fillRect(Math.round(x - t / 2), Math.round(y - t / 2), t, t); };
      for (const pass of [0, 1]) for (const e of ell) {
        if (e.pin) continue;
        const n = Math.ceil((e.a + e.b) * 4), v = parseInt(e.c.slice(1), 16), col = e.lock ? 0x5c3a24 : near(((v >> 16) & 255) * 0.62, ((v >> 8) & 255) * 0.62, (v & 255) * 0.62);
        for (let i = 0; i < n; i++) { const q = (i / n) * 6.2832; dot(e.x + Math.cos(q) * e.a, e.y + Math.sin(q) * e.b, pass ? 1 : 3, pass ? col : INK); }
      }
      for (const e of svg.querySelectorAll('polyline')) {
        const P = e.getAttribute('points').split(' ').map((p) => p.split(',').map(Number)), lock = e.classList.contains('locked');
        let k = 0;
        for (let i = 1; i < P.length; i++) {
          const x0 = P[i - 1][0] * sx, y0 = P[i - 1][1] * sy, dx = P[i][0] * sx - x0, dy = P[i][1] * sy - y0, n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
          for (let j = 0; j < n; j++, k++) if (k % 5 < 3) { const x = x0 + (dx * j) / n, y = y0 + (dy * j) / n; dot(x, y + 1, 1, INK); dot(x, y, 1, lock ? 0x40281c : 0xa0703e); }
        }
      }
      wm.c = c;
      wm.key = key;
    }
    wm.c.style.width = w / u + 'px';
    wm.c.style.height = h / u + 'px';
    im.after(wm.c);
  }

  // ---------- 开关 ----------
  // 珠子、弧线看液面 / 弧长的 style，天赋盘看盘面重画和缩放；都在变的那一刻重画，没有每帧的活
  let mo = null, ro = null;
  function draw(all) {
    if (!API.on) return;
    if (all) { for (const o of orbs) o.key = ''; treeKey = arc.key = ''; }
    orbBuild();
    for (const o of orbs) orbDraw(o);
    arcDraw();
    tree();
    wmap();
  }
  function watch() {
    mo = new MutationObserver((L) => {
      let w = 0;
      for (const m of L) { const t = m.target; if (m.type === 'attributes' && m.attributeName === 'style') w |= t.className === 'orb-fill' ? 1 : 2; else w |= 4; }
      if (w & 1) for (const o of orbs) orbDraw(o);
      if (w & 2) arcDraw();
      if (w & 4) (tree(), wmap());
    });
    for (const s of ['#life-fill', '#mana-fill', '#parc .pa-life', '#parc .pa-mana']) { const e = document.querySelector(s); if (e) mo.observe(e, { attributes: true, attributeFilter: ['style'] }); }
    // 标题画面上 HUD 藏着、珠子没有尺寸：露出来的时候再画
    ro = new ResizeObserver((L) => {
      for (const o of orbs) orbDraw(o);
      if (L.some((e) => e.target === hosts.map)) wmap();
      if (L.some((e) => e.target === hosts.tree)) tree();
    });
    for (const o of orbs) ro.observe(o.el);
    const b = document.getElementById('panel-body');
    if (b) mo.observe(b, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'viewBox'] });
  }
  // 界面缩放 / 窗口尺寸变了（world.js 的 G.uiScaleApply 每次都调）
  let sig = '';
  G.onUiScale = () => {
    if (!API.on) return;
    const s = [G.uiK, window.devicePixelRatio, window.innerWidth, window.innerHeight, de.classList.contains('touch-ui')].join();
    if (s === sig) return;
    sig = s;
    metrics();
    draw(true);
    window.dispatchEvent(new Event('uipx'));
  };
  const API = (G.uipx = {
    st,
    get on() { return de.classList.contains('ui-px'); },
    set(on) {
      on = !!on;
      if (on === API.on && (!on || mo)) return on;
      de.classList.toggle('ui-px', on);
      if (mo) { mo.disconnect(); ro.disconnect(); mo = ro = null; }
      sig = '';
      if (on) {
        orbBuild();
        watch();
      } else {
        for (const o of orbs.splice(0)) o.c.remove();
        const t = document.querySelector('.uipx-tree');
        if (t) t.remove();
        if (wm.c) wm.c.remove();
        wm.c = null;
        hosts.map = hosts.tree = null;
        if (arc.c) arc.c.remove();
        arc.c = null;
        treeKey = '';
        for (const v of ['--p', '--bw', '--tp', '--sh']) de.style.removeProperty(v);
      }
      G.uiScaleApply(); // 开着时用 zoom、关着时用 transform（world.js）；开着时接着调 G.onUiScale
      if (!on) window.dispatchEvent(new Event('uipx'));
      return on;
    },
  });
  if (API.on) API.set(true);
})();
