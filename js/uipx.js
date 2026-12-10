// ui-px（ui-pixel-study）：像素风界面的原型。只在网址带 ?uipx= 时由 index.html 加载，默认完全不加载；只碰界面，不碰模拟、存档、随机数。
//   ?uipx=a   像素边框 + 平色 + 硬投影 + 像素图标 / 宝珠 / 天赋盘，文字用原来的字体
//   ?uipx=b   a + 数字、键帽、短拉丁标签用自己生成的像素字体，伤害数字、大标题也是像素的
//   ?uipx=c   只换平色、直角、硬投影，没有像素边框和像素图标
//   ?uipx=lab 只加载、不打开（截图工具用，页面里 G.uipx.set('a'|'b'|'c'|null) 现场切）
//   &uipxt=2|3 一个界面像素在 1080p 下几个屏幕像素（默认 2；3 = 和 3D 画面的像素一样大）
// 一个界面像素永远是整数个屏幕像素：P = round(T × 界面缩放 × devicePixelRatio)，CSS 里用 var(--p)（换算回界面坐标的长度）。
// 界面缩放不是 1 时 body 改用 zoom（不用 transform: scale）：zoom 按屏幕像素排版，边框和贴图落在整像素上，不会糊
(function () {
  const G = window.G, de = document.documentElement, qs = new URLSearchParams(location.search);
  const T0 = Math.min(4, Math.max(1, +qs.get('uipxt') || 2));
  const st = { mode: null, P: 2, T: T0, k: 1, kd: 1 };
  const PAL = (G.px && G.px.palette) || [0x07060a, 0x120e16, 0x1c1722, 0x2a2430, 0x3a3340, 0x4e4654, 0x655c69, 0x82797f, 0xa39a98, 0xcfc6bb, 0x2a1a14, 0x40281c, 0x5c3a24, 0x7c5232, 0xa0703e, 0x5a1a12, 0x8c2a16, 0xc4441c, 0xe8702a, 0xf6a443, 0xffd37a, 0xfff1c8, 0x6e1420, 0xa82230, 0xe0404a, 0x14203a, 0x23385c, 0x3a5c8a, 0x6a94c4, 0xa8d0f0, 0x163428, 0x2a5a40, 0x4c8a5a, 0x2a6a6c, 0x58b0a8, 0x2c1840, 0x4a2a6c, 0x7a4ab0, 0xb08ae0, 0x6a3a48, 0xa8606e, 0xd898a0, 0x9a6a4e, 0xd4a07a, 0x6e7a24, 0xb0c03e, 0x5e4a52, 0x8c7472];
  const INK = 0x07060a;
  const cnv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const CTX = { willReadFrequently: true };
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function near(r, g, b) {
    let bi = 0, bd = 1e9;
    for (const p of PAL) { const x = r - (p >> 16), y = g - ((p >> 8) & 255), z = b - (p & 255), d = x * x * 0.3 + y * y * 0.55 + z * z * 0.15; if (d < bd) (bd = d), (bi = p); }
    return bi;
  }
  const put = (d, i, c, a) => { d[i] = c >> 16; d[i + 1] = (c >> 8) & 255; d[i + 2] = c & 255; d[i + 3] = a === undefined ? 255 : a; };
  const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s), a = m ? m[1].split(/[\s,/]+/).map(Number) : [0, 0, 0]; return s.startsWith('color(srgb') ? /srgb ([^)]+)/.exec(s)[1].split(/[\s/]+/).slice(0, 3).map((v) => Math.round(+v * 255)) : a; };

  // ---------- 样式表、尺寸 ----------
  let loaded = null;
  function load() {
    if (loaded) return loaded;
    return (loaded = Promise.all(['flat', 'art', 'font', ''].map((n) => new Promise((r) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'css/ui-px' + (n ? '-' + n : '') + '.css'; l.onload = l.onerror = r;
      document.head.appendChild(l);
    }))));
  }
  // 像素字体的几档（tools/ui-px/font.mjs 的 FACES）：细体给小字，粗体给大数字
  const THIN = [[7, ''], [8, ''], [9, ''], [11, '']], BOLD = [[8, 'b'], [10, 'b'], [12, 'b']], FACES = THIN.concat(BOLD);
  // 目标字号（界面 px）→ 哪一档、放大几倍：大写字高最接近原来（约 0.73 em）的，永远整数倍
  function face(fs) {
    const want = fs * 0.73 * st.kd;
    let best = null;
    // 放大 1.25–2 倍（1440p）时小字也用粗体：细体的一笔只有 1 个屏幕像素，太淡
    for (const [H, b] of fs >= 15 || (st.kd >= 1.25 && st.kd < 2) ? BOLD : THIN) for (let m = 1; m < 8; m++) { const e = Math.abs(H * m - want) + (m > 1 && m !== st.P ? 0.6 : 0); if (!best || e < best.e) best = { em: H + (b ? 5 : 4), f: 'CinderPx' + H + b, m, e }; }
    return best;
  }
  function metrics() {
    st.k = G.uiK || 1;
    st.kd = st.k * (window.devicePixelRatio || 1);
    st.P = Math.max(1, Math.round(st.T * st.kd));
    const s = de.style, d1 = Math.max(1, Math.round(st.kd)) / st.kd, p = st.P / st.kd, art = st.mode === 'a' || st.mode === 'b';
    s.setProperty('--p', p + 'px');
    s.setProperty('--bw', (art ? p : d1) + 0.004 + 'px');
    s.setProperty('--tp', d1 + 'px');
    s.setProperty('--sh', (art ? p : 2 * d1) + 'px');
    for (const fs of [10, 11, 12, 13, 15, 17, 19, 24]) { const f = face(fs); s.setProperty('--nf' + fs, "'" + f.f + "'"); s.setProperty('--ns' + fs, (f.em * f.m) / st.kd + 'px'); }
  }
  // 界面缩放：transform → zoom（同样的尺寸，按屏幕像素排版）
  const apply0 = G.uiScaleApply;
  G.uiScaleApply = function () {
    const k = apply0(), b = document.body;
    if (b) {
      if (st.mode && k !== 1) { b.style.transform = 'none'; b.style.zoom = k; } else b.style.zoom = '';
    }
    if (st.mode) { metrics(); refresh(true); }
    return k;
  };

  // ---------- 图标：128 px 的矢量图标 → N × N 的像素图标（面积平均、吸到色板、补一圈墨边），按大小缓存 ----------
  const src = {}, spr = {};
  function pixels(key) {
    if (src[key]) return src[key];
    return (src[key] = new Promise((res) => {
      const im = new Image();
      im.onload = () => { const c = cnv(128, 128), g = c.getContext('2d', CTX); g.drawImage(im, 0, 0, 128, 128); {
        const d = g.getImageData(0, 0, 128, 128).data, q = new Int32Array(16384), memo = {};
        for (let i = 0; i < 16384; i++) {
          if (d[i * 4 + 3] < 150 || (d[i * 4 + 3] < 235 && d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] < 40)) { q[i] = -1; continue; }
          const R = d[i * 4], Gg = d[i * 4 + 1], B = d[i * 4 + 2], k = ((R >> 3) << 10) | ((Gg >> 3) << 5) | (B >> 3);
          q[i] = k in memo ? memo[k] : (memo[k] = near(R, Gg, B));
        }
        // 图标四周留的空：裁到画面本身（正方形，留 4 格边），同样的格数能多画两成细节
        let x0 = 128, y0 = 128, x1 = 0, y1 = 0;
        for (let i = 0; i < 16384; i++) if (q[i] >= 0) { const x = i % 128, y = i >> 7; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        const L = Math.min(128, Math.max(x1 - x0, y1 - y0, 72) + 9), ox = Math.max(0, Math.min(128 - L, Math.round((x0 + x1 - L) / 2))), oy = Math.max(0, Math.min(128 - L, Math.round((y0 + y1 - L) / 2)));
        res({ q, L, ox, oy });
      } };
      im.onerror = () => res(null);
      im.src = G.icons.url(key);
    }));
  }
  function sprite(key, N) {
    const id = key + ':' + N;
    if (spr[id]) return spr[id];
    return (spr[id] = pixels(key).then((r) => {
      if (!r) return '';
      const { q: s, L, ox, oy } = r;
      const c = cnv(N, N), g = c.getContext('2d', CTX), im = g.createImageData(N, N), d = im.data, M = N - 2, on = new Uint8Array(N * N);
      // 一格里的源像素投票：哪个色板颜色最多就用哪个（亮的算多一点，细的高光不会被底色吃掉）。图标自带的投影（半透明的黑）不算数
      for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
        const x0 = ox + Math.floor((x * L) / M), x1 = Math.max(x0 + 1, ox + Math.floor(((x + 1) * L) / M)), y0 = oy + Math.floor((y * L) / M), y1 = Math.max(y0 + 1, oy + Math.floor(((y + 1) * L) / M));
        const v = {};
        let n = 0, a = 0, k = 0, bc = -1, bv = 0;
        for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
          const p = s[j * 128 + i];
          n++;
          if (p < 0) continue;
          if (p === INK || p === 0x120e16 || p === 0x2a1a14) { k++; continue; } // 描边：单独数
          a++;
          v[p] = (v[p] || 0) + 1 + (((p >> 8) & 255) / 255) * 0.5;
          if (v[p] > bv) (bv = v[p]), (bc = p);
        }
        const o = (y + 1) * N + x + 1;
        if (a / n < 0.3 || k > a * 1.4) { if (k / n > 0.45) { put(d, o * 4, INK); on[o] = 2; } continue; }
        put(d, o * 4, bc);
        on[o] = 1;
      }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = y * N + x; if (!on[o] && ((x && on[o - 1] === 1) || (x < N - 1 && on[o + 1] === 1) || (y && on[o - N] === 1) || (y < N - 1 && on[o + N] === 1))) put(d, o * 4, INK); }
      g.putImageData(im, 0, 0);
      return 'url(' + c.toDataURL() + ')';
    }));
  }
  function icon(e) {
    const m = /\bico-([\w-]+)/.exec(e.className), w = Math.min(e.clientWidth, e.clientHeight);
    if (!m || !w) return;
    const D = Math.round(w * st.kd);
    let q = st.P;
    while (q > 1 && D / q < 17) q--; // 小图标用小一点的像素，不然认不出
    const N = Math.min(48, Math.floor(D / q)), id = m[1] + ':' + N + ':' + q;
    if (e.__px === id) return;
    e.__px = id;
    sprite(m[1], N).then((u) => {
      if (e.__px !== id || !u) return;
      e.style.setProperty('background-image', u, 'important');
      e.style.setProperty('background-size', (N * q) / st.kd + 'px ' + (N * q) / st.kd + 'px', 'important');
    });
  }
  function icons() { for (const e of document.querySelectorAll('i.ico')) icon(e); }
  function iconsOff() { for (const e of document.querySelectorAll('i.ico')) if (e.__px) { e.__px = ''; e.style.removeProperty('background-image'); e.style.removeProperty('background-size'); } }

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
      if (y < wave) { const v = r / rr + (by - 0.5) * 0.25; put(d, i, v > 0.86 ? 0x07060a : v > 0.5 ? 0x120e16 : 0x1c1722); continue; }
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

  // ---------- 天赋盘：连线和节点画在一张低分辨率画布上，垫在 SVG 下面；SVG 的图形藏起来，只留文字和点击区 ----------
  let treeKey = '';
  function tree() {
    const svg = document.getElementById('tree-svg');
    if (!svg) { treeKey = ''; return; }
    const host = svg.parentNode, W = host.clientWidth, H = host.clientHeight, vb = svg.viewBox.baseVal, u = st.kd / st.P;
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
    for (const e of svg.querySelectorAll('.tdeco circle')) { const r = +e.getAttribute('r') * s * u, n = Math.round((r * 6.283) / 4); for (let i = 0; i < n; i++) dot(Math.round(X(0) + Math.cos((i / n) * 6.283) * r), Math.round(Y(0) + Math.sin((i / n) * 6.283) * r), 1, css(0x2a2430)); }
    const line = (x0, y0, x1, y1, t, col) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1; for (let i = 0; i <= n; i++) dot(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), t, col); };
    const E = [...svg.querySelectorAll('.te')].map((e) => ({ a: ['x1', 'y1', 'x2', 'y2'].map((k) => +e.getAttribute(k)), on: e.classList.contains('on'), near: e.classList.contains('near'), c: rgb(getComputedStyle(e).stroke) }));
    for (const e of E) line(X(e.a[0]), Y(e.a[1]), X(e.a[2]), Y(e.a[3]), e.on ? 4 : 3, css(INK));
    for (const e of E) line(X(e.a[0]), Y(e.a[1]), X(e.a[2]), Y(e.a[3]), e.on ? 2 : 1, e.on || e.near ? sn(...e.c) : css(0x4e4654));
    for (const n of svg.querySelectorAll('.tn')) {
      const t = n.transform.baseVal[0].matrix, x = X(t.e), y = Y(t.f), r = Math.max(2, Math.round(+n.dataset.r * s * u)), cl = n.classList, raw = getComputedStyle(n).getPropertyValue('--c').trim();
      const v = parseInt(raw.slice(1), 16) || 0xffb066, col = [(v >> 16) & 255, (v >> 8) & 255, v & 255], al = cl.contains('alloc') || cl.contains('start'), av = cl.contains('avail');
      const mid = sn(...col), lo = sn(...col.map((a) => a * 0.45)), hi = sn(...col.map((a) => a + (255 - a) * 0.5));
      const key = cl.contains('keystone'), big = cl.contains('notable') || cl.contains('start') || key;
      const e = key ? Math.round(r * 1.3) + 1 : r + 1;
      for (let j = -e; j <= e; j++) for (let i = -e; i <= e; i++) {
        const q = key ? Math.abs(i) + Math.abs(j) - Math.round(r * 1.3) + r : Math.hypot(i, j), lit = i + j < 0;
        if (q > r + 0.6) continue;
        g.fillStyle = q > r - 0.4 ? css(INK) : q > r - 1.4 ? (al ? (lit ? css(0xfff1c8) : hi) : av ? (lit ? hi : mid) : lit ? css(0x655c69) : css(0x3a3340)) : al ? (big && q < r * 0.42 ? css(0xfff1c8) : lit ? mid : lo) : big && q < r * 0.42 ? (av ? mid : css(0x4e4654)) : css(av ? 0x2a1a14 : 0x120e16);
        g.fillRect(x + i, y + j, 1, 1);
      }
    }
  }

  // ---------- 小地图的框：叠加层画的底图上面盖一圈九宫格 ----------
  let mm = null;
  function mmBox(on) {
    if (!mm && on) { mm = document.createElement('div'); mm.id = 'uipx-mm'; document.getElementById('hud').appendChild(mm); }
    if (mm) mm.style.display = on && !de.classList.contains('touch-ui') ? 'block' : 'none';
  }

  // ---------- 方向 B：大标题。用玩家系统里的中文字体写成小字、按阈值变成 1 位点阵再整数放大（不带任何字体文件） ----------
  const HEAD = [['#zone-name', 26], ['#panel .brand', 22], ['.pause-title', 26], ["#narr[data-k='area'] p:first-of-type", 30], ['#boss-name', 20], ['.icard .ic-name', 17], ['.tab', 17], ['.tab > span', 17], ['.sec-title', 15.5], ['.tc-name', 16.5], ['.m-head b', 17]];
  const hcache = {};
  function headImg(txt, col, H, bold) {
    const id = txt + col + H;
    if (hcache[id]) return hcache[id];
    const c0 = cnv(8, 8).getContext('2d', CTX), font = (bold ? '700 ' : '600 ') + H + "px 'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans SC','Noto Sans CJK SC',sans-serif";
    c0.font = font;
    const gap = Math.max(1, Math.round(H * 0.1)), ws = [...txt].map((ch) => Math.ceil(c0.measureText(ch).width)), W = ws.reduce((a, b) => a + b + gap, 0) + 2;
    const c = cnv(W, H + 4), g = c.getContext('2d', CTX);
    g.font = font; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff';
    let x = 1;
    [...txt].forEach((ch, i) => { g.fillText(ch, x, Math.round(H * 0.88) + 1); x += ws[i] + gap; });
    const im = g.getImageData(0, 0, W, H + 4), d = im.data, on = new Uint8Array(W * (H + 4)), v = rgb(col);
    for (let i = 0; i < on.length; i++) on[i] = d[i * 4 + 3] > 118 ? 1 : 0;
    const dark = v[0] + v[1] + v[2] < 200;
    for (let i = 0; i < on.length; i++) {
      const X = i % W;
      if (on[i]) put(d, i * 4, (v[0] << 16) | (v[1] << 8) | v[2]);
      else if (!dark && ((X && on[i - 1]) || (X < W - 1 && on[i + 1]) || on[i - W] || on[i + W])) put(d, i * 4, INK);
      else d[i * 4 + 3] = 0;
    }
    g.putImageData(im, 0, 0);
    return (hcache[id] = { u: c.toDataURL(), w: W, h: H + 4 });
  }
  function heads(on) {
    for (const [sel, fs] of HEAD) for (const e of document.querySelectorAll(sel)) {
      const tn = [...e.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim()) || (e.__hs && e.__hs.n), old = e.__hs;
      if (!on || !tn) { if (old) { old.s.remove(); old.n.nodeValue = old.t; e.__hs = null; } continue; }
      const txt = tn.nodeValue.trim() || (old && old.t) || '';
      if (!/[㐀-鿿]/.test(txt)) { if (old && tn.nodeValue.trim()) { old.s.remove(); e.__hs = null; } continue; }
      const cs = getComputedStyle(e), col = cs.color, want = (parseFloat(cs.fontSize) || fs) * st.kd; // 触屏的标题比桌面小，跟着算出来的字号走
      // 字高 ≥ 16 格才认得清：大标题用一个界面像素，放不下就用小一点的像素
      let m = st.P;
      while (m > 1 && want / m < 16) m--;
      const H = Math.max(12, Math.round(want / m)), key = txt + col + H + m;
      if (old && old.key === key && !tn.nodeValue.trim()) continue;
      const im = headImg(txt, col, H, true);
      const s = old ? old.s : document.createElement('i');
      s.className = 'uipx-h';
      s.setAttribute('aria-label', txt);
      s.style.cssText = 'width:' + (im.w * m) / st.kd + 'px;height:' + (im.h * m) / st.kd + 'px;background-image:url(' + im.u + ')';
      if (!old) e.insertBefore(s, tn);
      tn.nodeValue = '';
      e.__hs = { s, n: tn, t: txt, key };
    }
  }

  // ---------- 方向 B：叠加层上的伤害数字。包住 2D 上下文的 fillText / strokeText：只有数字的字改成贴点阵，其余照旧 ----------
  const NUM = /^[-+]?[\d,.]+[KMkm%万亿!]?$/, tc = {};
  let wrapped = false;
  function numSprite(t, H, b, col) {
    const id = t + H + b + col;
    if (tc[id]) return tc[id];
    const F = H + (b ? 5 : 4), font = F + "px 'CinderPx" + H + b + "'", m = cnv(8, 8).getContext('2d', CTX);
    m.font = font;
    const w = Math.ceil(m.measureText(t).width) + 2, c = cnv(w, F + 2), g = c.getContext('2d', CTX);
    g.font = font; g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
    g.fillText(t, 1, H + 1);
    const im = g.getImageData(0, 0, w, F + 2), d = im.data, on = d.length / 4, a = new Uint8Array(on);
    for (let i = 0; i < on; i++) a[i] = d[i * 4 + 3] > 127 ? 1 : 0;
    const v = /^#[0-9a-f]{6}$/i.test(col) ? parseInt(col.slice(1), 16) : 0xffffff;
    for (let i = 0; i < on; i++) { const X = i % w; let e = 0; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, 1], [-1, -1], [1, -1]]) if (X + dx >= 0 && X + dx < w && a[i + dx + dy * w]) e = 1; if (a[i]) put(d, i * 4, v); else if (e) put(d, i * 4, INK); else d[i * 4 + 3] = 0; }
    g.putImageData(im, 0, 0);
    if (Object.keys(tc).length > 400) for (const k in tc) delete tc[k];
    return (tc[id] = c);
  }
  function wrapNums() {
    if (wrapped) return;
    const cv = document.getElementById('overlay'), g = cv && cv.getContext('2d');
    if (!g) return;
    wrapped = true;
    const F0 = g.fillText.bind(g), S0 = g.strokeText.bind(g);
    const is = (t) => st.mode === 'b' && typeof t === 'string' && NUM.test(t) && /Trebuchet/.test(g.font);
    g.strokeText = (t, x, y, w) => { if (!is(t)) S0(...(w === undefined ? [t, x, y] : [t, x, y, w])); };
    g.fillText = (t, x, y, w) => {
      if (!is(t)) return F0(...(w === undefined ? [t, x, y] : [t, x, y, w]));
      const M = g.getTransform(), want = parseFloat(/([\d.]+)px/.exec(g.font)[1]) * 0.74 * M.d; // 屏幕像素里的数字高
      // 普通数字用细体 × 界面像素，大数字（暴击）用粗体；放大永远是整数倍
      let B = null;
      for (const [h, w] of want < 8 * st.P ? THIN.slice(0, 3) : BOLD.slice(1)) for (let k = 1; k < 9; k++) { const e = Math.abs(h * k - want) + (k < st.P ? 4 : 0); if (!B || e < B.e) B = { h, w, k, e }; }
      const m = B.k, c = numSprite(t, B.h, B.w, String(g.fillStyle));
      const cx = Math.round(x * M.a + M.e - (c.width * m) / 2), cy = Math.round(y * M.d + M.f - (c.height * m) / 2);
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.imageSmoothingEnabled = false;
      g.drawImage(c, cx, cy, c.width * m, c.height * m);
      g.restore();
    };
  }

  // ---------- 开关 ----------
  let mo = null, dirty = false, raf = 0;
  function refresh(all) {
    if (!st.mode || st.mode === 'c') return;
    if (all) { for (const o of orbs) o.key = ''; treeKey = ''; }
    icons();
    orbBuild();
    for (const o of orbs) orbDraw(o);
    tree();
    mmBox(true);
    heads(st.mode === 'b');
  }
  function loop() {
    raf = 0;
    if (!st.mode || st.mode === 'c') return;
    if (dirty) { dirty = false; mo.disconnect(); refresh(); watch(); }
    for (const o of orbs) orbDraw(o);
    raf = requestAnimationFrame(loop);
  }
  function watch() { mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'viewBox'], characterData: true }); }
  const API = (G.uipx = {
    st,
    get mode() { return st.mode; },
    async set(mode, T) {
      await load();
      if (T) st.T = T;
      if (mo) mo.disconnect();
      heads(false);
      st.mode = mode || null;
      const art = mode === 'a' || mode === 'b';
      de.classList.toggle('ui-px', !!mode);
      de.classList.toggle('ui-pxf', art);
      de.classList.toggle('ui-pxn', mode === 'b');
      if (mode === 'b') { await Promise.all(FACES.map(([h, b]) => document.fonts.load(h + (b ? 5 : 4) + "px 'CinderPx" + h + b + "'", '0A'))); wrapNums(); }
      G.uiScaleApply();
      if (!art) { iconsOff(); mmBox(false); const t = document.querySelector('.uipx-tree'); if (t) t.remove(); treeKey = ''; return; }
      for (const e of document.querySelectorAll('i.ico')) e.__px = '';
      mo = mo || new MutationObserver(() => { dirty = true; });
      refresh(true);
      watch();
      if (!raf) raf = requestAnimationFrame(loop);
    },
  });
  // 像素画面关着时：跟着「像素画面」设置走（关了就是原来的界面）；网址写死的方向照旧打开（看样子用）
  const m = qs.get('uipx');
  load().then(() => { if (/^[abc]$/.test(m || '')) API.set(m); });
})();
