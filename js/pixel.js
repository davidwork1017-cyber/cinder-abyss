// style-pixel：像素风 + 暗色地牢的画面实验（只在网址带 ?px= 时由 index.html 加载，默认完全不加载）。
// 只改画面：模拟、存档、随机序列都不碰（闪烁用时间的值噪声，不取随机数）。灯光的强度只在画这一帧时改、画完马上恢复。
//
// 管线：场景 → 低分辨率目标（最近邻、不抗锯齿、带深度）→ 低分辨率处理一道（描边 / 调色 / 暗角 / 调色板 + 有序抖动）
//      → 放大到画布（锐利放大：像素内部是平的，像素之间只过渡 1 个屏幕像素）。HUD 和血条叠加层仍是原生分辨率。
// 镜头：游戏镜头只平移、不转，所以把镜头位置吸附到低分辨率像素的网格上，静止的东西在焦平面上不会游动。
//      平滑像素镜头（px-stable）：吸附剩下的不到一格在放大时按屏幕像素平移回去，画面平滑地滑、纹素不重新栅格化；抖动格跟着吸附后的格号走，贴着地面。
//
// 网址参数（都可选）：
//   px=a|b|c|d|1      预设（1 = a）
//   pxh=320|400|480   低分辨率目标的高（像素）
//   pxpal=0|1         调色板量化（自己的 48 色暗色地牢色板）
//   pxdith=0..1       有序抖动强度（4×4 Bayer）
//   pxol=0|1|2        描边：0 无、1 角色 / 敌人、2 角色 + 场景深度边
//   pxdark=0|1        暗色地牢光照（压暗环境、火盆点光、主角周围的光）
//   pxfog=0..1        视野暗角（以主角为中心）
//   pxcon=对比度 pxsat=饱和度 pxsnap=0|1（镜头吸附） pxsmooth=0|1（平滑像素镜头：吸附剩下的零头在放大时平移回去，触屏不开）
//   pxtel=0|1         敌方预警圈另画一层、不进调色板（边保持清楚、填充保持半透明）
//   pxstep=0|12       角色动画按每秒几帧取样（只改画面：画的时候换成上一个取样点的骨骼，模拟照常）
//   pxdir=0|8|16      角色朝向量化成几个方向（只在画的时候改 group.rotation.y，画完恢复）
//   pxpdir=0|8|16     主角自己的朝向量化（默认 0 = 不量化、360° 连续转：端枪瞄准时上身直指准星，gun-aim-turn）
//   没有 px= 时（?proto=1、设置 → 实验 →「像素画面」）取预设 d
// 页面里：G.px.set({ h: 400, pal: 1, ... }) 现场改，G.px.cfg 当前配置，G.px.stats 最近一帧的 draw / 三角面数
(function () {
  const W = G.world, T = THREE;
  const qs = new URLSearchParams(location.search);
  const PRESET = {
    // A：低分辨率、全彩、原来的光照（只看「像素化」本身）
    a: { h: 400, pal: 0, dith: 0, ol: 0, dark: 0, fog: 0, con: 1.05, sat: 1.05, tel: 1, step: 0, dir: 0 },
    // B：调色板 + 抖动、火光照明（暗）
    b: { h: 320, pal: 1, dith: 0.6, ol: 1, dark: 1, fog: 0.75, con: 1.05, sat: 1.0, tel: 1, step: 0, dir: 0 },
    // C：低分辨率 + 描边、高对比（暗，不量化）
    c: { h: 400, pal: 0, dith: 0, ol: 2, dark: 1, fog: 0.55, con: 1.18, sat: 1.1, tel: 1, step: 0, dir: 0 },
    // 抖动 0.15（px-stable，原来 0.3）：透视镜头下只有焦平面贴着像素网格，更近 / 更远的地面每帧相对网格漂零点几格，抖动越强颜色来回跳得越多；0.15 渐变照样是抖动过渡，走动闪烁少四成
    // D：折中（?proto=1 用这一套）：360 高、调色板（轻抖动）、角色描边 + 场景深度边、暗色光照、视野暗角、预警圈不量化、动画 12 帧 / 秒、朝向 8 方向
    d: { h: 360, pal: 1, dith: 0.15, ol: 2, dark: 1, fog: 0.65, con: 1.1, sat: 1.05, tel: 1, step: 12, dir: 8, pdir: 0 },
  };
  let pid = (qs.get('px') || 'd').toLowerCase(); // 网址没给 px= 时（?proto=1、设置里的「像素画面」）用 d；px=1 = a
  if (!PRESET[pid]) pid = 'a';
  const cfg = Object.assign({ id: pid, snap: 1, smooth: 1 }, PRESET[pid]);
  const num = (k, key) => {
    if (qs.has(k) && qs.get(k) !== '' && isFinite(+qs.get(k))) cfg[key] = +qs.get(k);
  };
  num('pxh', 'h'); num('pxpal', 'pal'); num('pxdith', 'dith'); num('pxol', 'ol'); num('pxdark', 'dark');
  num('pxfog', 'fog'); num('pxcon', 'con'); num('pxsat', 'sat'); num('pxsnap', 'snap'); num('pxsmooth', 'smooth');
  num('pxtel', 'tel'); num('pxstep', 'step'); num('pxdir', 'dir'); num('pxpdir', 'pdir'); num('pxtorch', 'torch');

  // ----- 色板：自己定的 48 色暗色地牢色板（冷紫灰的石头、暖褐的土、火 / 余烬、敌对的血红、冷色魔法、毒绿 / 青、奥术紫、腐肉粉、皮肤、黄绿） -----
  const PAL = [
    0x07060a, 0x120e16, 0x1c1722, 0x2a2430, 0x3a3340, 0x4e4654, 0x655c69, 0x82797f, 0xa39a98, 0xcfc6bb, // 石头 / 骨白
    0x2a1a14, 0x40281c, 0x5c3a24, 0x7c5232, 0xa0703e, // 土 / 木
    0x5a1a12, 0x8c2a16, 0xc4441c, 0xe8702a, 0xf6a443, 0xffd37a, 0xfff1c8, // 余烬 / 火（近白只给最亮的火芯）
    0x6e1420, 0xa82230, 0xe0404a, // 敌对红
    0x14203a, 0x23385c, 0x3a5c8a, 0x6a94c4, 0xa8d0f0, // 冷色 / 冰 / 法术
    0x163428, 0x2a5a40, 0x4c8a5a, 0x2a6a6c, 0x58b0a8, // 毒绿 / 青
    0x2c1840, 0x4a2a6c, 0x7a4ab0, 0xb08ae0, // 奥术紫
    0x6a3a48, 0xa8606e, 0xd898a0, // 腐肉 / 粉（游魂这类敌人的本色不丢）
    0x9a6a4e, 0xd4a07a, // 皮肤
    0x6e7a24, 0xb0c03e, // 黄绿（喷吐者这类敌人）
    0x5e4a52, 0x8c7472, // 暖灰紫（受火光照的石地，过渡不跳色）
  ];
  const palV = PAL.map((h) => new T.Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255));
  // 色板查表（1024 × 32 的贴图）：每个 32 级的颜色格存加权距离最近的色板颜色。原来着色器里逐个比 48 色，软件渲染下这个着色器第一次编译要一秒多，
  // 压在进区的关键路径上（进区就绪 +1.3 秒）；查表只取一次贴图
  function palLut() {
    const d = new Uint8Array(1024 * 32 * 4);
    for (let g = 0; g < 32; g++)
      for (let b = 0; b < 32; b++)
        for (let r = 0; r < 32; r++) {
          const cr = r / 31, cg = g / 31, cb = b / 31;
          let best = 1e9, bi = 0;
          for (let k = 0; k < palV.length; k++) {
            const p = palV[k], er = cr - p.x, eg = cg - p.y, eb = cb - p.z, dd = er * er * 0.3 + eg * eg * 0.55 + eb * eb * 0.15;
            if (dd < best) (best = dd), (bi = k);
          }
          const o = (g * 1024 + b * 32 + r) * 4, h = PAL[bi];
          d[o] = (h >> 16) & 255;
          d[o + 1] = (h >> 8) & 255;
          d[o + 2] = h & 255;
          d[o + 3] = 255;
        }
    const t = new T.DataTexture(d, 1024, 32, T.RGBAFormat, T.UnsignedByteType);
    t.minFilter = t.magFilter = T.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  }

  // ----- 低分辨率处理：描边 → 调色 → 视野暗角 → 调色板 + 抖动（输入输出都是显示空间 sRGB） -----
  const procMat = new T.ShaderMaterial({
    uniforms: {
      tCol: { value: null }, tAll: { value: null }, uTel: { value: 0 }, tDep: { value: null }, uSrc: { value: new T.Vector2(1, 1) },
      uNear: { value: 2 }, uFar: { value: 240 }, uOl: { value: 0 }, tLut: { value: palLut() }, uPalOn: { value: 0 }, uDith: { value: 0 },
      uCon: { value: 1 }, uSat: { value: 1 }, uFog: { value: 0 }, uHero: { value: new T.Vector2(0.5, 0.5) }, uAsp: { value: 1.6 }, uDOff: { value: new T.Vector2(0, 0) },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tCol, tAll, tDep, tLut; uniform vec2 uSrc, uHero, uDOff; uniform float uNear, uFar, uOl, uPalOn, uDith, uCon, uSat, uFog, uAsp, uTel;',
      'varying vec2 vUv;',
      'float lin(float d){ return uNear * uFar / (uFar - d * (uFar - uNear)); }',
      // 4×4 Bayer（位交错公式）：0..1
      'float bayer2(vec2 a){ a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }',
      'float bayer(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }',
      // 一个邻居：角色外面一圈 1 像素（eC）；场景深度边（eW，邻居明显在前面）。展开成 4 次调用、不用循环和局部数组（软件渲染下循环 + 数组下标让这个着色器编译慢一秒）
      'void nb(vec2 uv, float d, float notC, inout float eC, inout float eW){',
      '  vec4 n = texture2D(tCol, uv); float dn = lin(texture2D(tDep, uv).r);',
      '  eC = max(eC, step(0.5, uOl) * notC * step(n.a, 0.4999) * step(dn, d));',
      '  eW = max(eW, step(1.5, uOl) * notC * step(0.5, n.a) * step(0.025 * dn + 0.12, d - dn));',
      '}',
      'void main(){',
      '  vec2 px = 1.0 / uSrc;',
      '  vec4 s = texture2D(tCol, vUv); vec3 c = s.rgb; float isC = step(s.a, 0.5);', // alpha < 0.5 = 角色像素（world.js 的 AO_MARK）
      '  float d = lin(texture2D(tDep, vUv).r);',
      '  float edgeC = 0.0, edgeW = 0.0, notC = 1.0 - isC;',
      '  nb(vUv + vec2(px.x, 0.0), d, notC, edgeC, edgeW);',
      '  nb(vUv - vec2(px.x, 0.0), d, notC, edgeC, edgeW);',
      '  nb(vUv + vec2(0.0, px.y), d, notC, edgeC, edgeW);',
      '  nb(vUv - vec2(0.0, px.y), d, notC, edgeC, edgeW);',
      // 亮的像素（火、预警圈、技能芯）不压：它们要在暗处跳出来
      '  float br = smoothstep(0.55, 0.85, max(c.r, max(c.g, c.b)));',
      '  c = (c - 0.5) * uCon + 0.5;',
      '  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));',
      '  c = mix(vec3(l), c, uSat);',
      // 视野暗角：以主角为中心的椭圆，外圈压到 25%；角色像素和亮像素少压一些
      '  if (uFog > 0.0) {',
      '    vec2 q = (vUv - uHero) * vec2(uAsp, 1.0);',
      '    float f = smoothstep(0.28, 0.95, length(q));',
      '    float keep = max(br, isC * 0.6);',
      '    c *= mix(1.0, 0.22, f * uFog * (1.0 - keep));',
      '  }',
      '  c = mix(c, c * 0.45, edgeW);',
      '  c = mix(c, vec3(0.03, 0.02, 0.045), edgeC);',
      '  c = clamp(c, 0.0, 1.0);',
      '  if (uPalOn > 0.5) {',
      '    c += (bayer(gl_FragCoord.xy + uDOff) - 0.5) * uDith * 0.14;', // 抖动格跟着吸附后的镜头走（uDOff = 镜头在像素网格上的整数格号 mod 4）：走动时抖动贴着地面，不在屏幕上游
      // 查表：32 级 × 32 级 × 32 级，每格存最近的色板颜色（palLut）；蓝通道是第几块，红通道是块里的横坐标，绿通道是纵坐标
      '    vec3 q = floor(clamp(c, 0.0, 1.0) * 31.0 + 0.5);',
      '    c = texture2D(tLut, vec2((q.b * 32.0 + q.r + 0.5) / 1024.0, (q.g + 0.5) / 32.0)).rgb;',
      '  }',
      // 预警圈层：tAll = 场景 + 敌方预警圈，tCol = 不带预警圈的场景；差值原样叠回（不量化、不压暗角）：红边清楚，填充仍是半透明的一层
      '  if (uTel > 0.5) c = clamp(c + texture2D(tAll, vUv).rgb - s.rgb, 0.0, 1.0);',
      '  gl_FragColor = vec4(c, 1.0);',
      '}',
    ].join('\n'),
    depthTest: false, depthWrite: false,
  });
  // ----- 放大到画布：锐利放大（像素内部取同一个纹素，边界上过渡 1 个屏幕像素，非整数倍也不会一列宽一列窄） -----
  // 平滑像素镜头：低分辨率目标四周多画 MARGIN 格，镜头吸附到像素网格后剩下的不到一格（uOrg 的小数部分）在这里按屏幕像素平移回去：
  // 纹素贴着世界不动（不再每帧重新栅格化成不同的锯齿），画面照样平滑地滑
  //   t = 画布像素 × uScl + uOrg：画布像素 → 低分辨率目标的纹素坐标（uScl = 每个画布像素几格，uOrg = 画布左下角在目标里的位置）
  const upMat = new T.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uSrc: { value: new T.Vector2(1, 1) }, uScl: { value: new T.Vector2(1, 1) }, uOrg: { value: new T.Vector2(0, 0) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: [
      'uniform sampler2D tSrc; uniform vec2 uSrc, uScl, uOrg;',
      'void main(){',
      // b = 最近的纹素边界；离边界不到半个画布像素的才在两格之间插值，其余取纹素中心（像素内部是平的）
      '  vec2 t = gl_FragCoord.xy * uScl + uOrg; vec2 b = floor(t + 0.5); vec2 d = clamp((t - b) / uScl, -0.5, 0.5);',
      '  gl_FragColor = vec4(texture2D(tSrc, (b + d) / uSrc).rgb, 1.0);',
      '}',
    ].join('\n'),
    depthTest: false, depthWrite: false,
  });
  const qCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), procMat);
  quad.frustumCulled = false;
  const qScene = new T.Scene();
  qScene.add(quad);
  const copyMat = new T.ShaderMaterial({
    uniforms: { tSrc: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D tSrc; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tSrc, vUv); }',
    depthTest: false, depthWrite: false, blending: T.NoBlending,
  });
  // 敌方预警圈另画的那一层：画的时候把预警圈的网格挪进这个场景（自己的灯光状态，主场景的着色器不因此换程序），画完挪回去
  const teleScene = new T.Scene();
  const mk0 = W.makeTelegraph;
  W.makeTelegraph = function (spec, friendly) {
    const h = mk0.apply(this, arguments);
    if (h && h.mesh && !friendly) h.mesh.userData.pxTele = 1;
    return h;
  };

  let rtA = null, rtB = null, rtS = null, rw = 0, rh = 0, lw0 = 1, lh0 = 1;
  const MARGIN = 2; // 平滑镜头：目标四周多画几格（吸附后的镜头最多差半格，放大时平移回去，边上不露空）
  // 低分辨率目标 = 画布的绘图缓冲（pxCanvas 把画布的像素比设成 设备像素比 / m）：浏览器按整数倍 m 用最近邻（CSS image-rendering: pixelated）放大到屏幕，
  // 画布本身不放大，不额外占内存（原来放大到 2 倍目标，手机上多占几十 MB）
  const _bs = new T.Vector2();
  // 一套目标：画场景的 A（带深度）、低分辨率处理的输出 B、A 的原样拷贝 S
  function mkSet(w, h) {
    const A = W._px.displayRT(new T.WebGLRenderTarget(w, h, { minFilter: T.NearestFilter, magFilter: T.NearestFilter, format: T.RGBAFormat, type: T.UnsignedByteType }));
    A.depthTexture = new T.DepthTexture(w, h);
    const B = new T.WebGLRenderTarget(w, h, { minFilter: T.LinearFilter, magFilter: T.LinearFilter, format: T.RGBAFormat, type: T.UnsignedByteType, depthBuffer: false }); // check-three: ok（低分辨率处理的输出：着色器写的已经是显示空间，只给放大那一步读，不画场景）
    const S = new T.WebGLRenderTarget(w, h, { minFilter: T.NearestFilter, magFilter: T.NearestFilter, format: T.RGBAFormat, type: T.UnsignedByteType, depthBuffer: false }); // check-three: ok（rtA 的原样拷贝，不画场景）
    S.texture.internalFormat = 'RGBA8';
    return { A, B, S, w, h };
  }
  const freeSet = (o) => (o.A.dispose(), o.B.dispose(), o.S.dispose());
  // lo：平时的低分辨率目标；hi：角色技演出特写那一段（W.cutinRaw，hero-closeup）按画布原分辨率画的一套，演出开始时建、特写一结束就释放
  let lo = null, hi = null;
  function useSet(o) {
    rtA = o.A;
    rtB = o.B;
    rtS = o.S;
    rw = o.w;
    rh = o.h;
  }
  function targets(raw) {
    const sz = W.renderer.getDrawingBufferSize(_bs);
    if (raw) {
      lw0 = Math.max(1, sz.x);
      lh0 = Math.max(1, sz.y);
      const w = Math.ceil(lw0 - 1e-6), h = Math.ceil(lh0 - 1e-6);
      if (!hi || hi.w !== w || hi.h !== h) {
        if (hi) freeSet(hi);
        hi = mkSet(w, h);
      }
      return useSet(hi);
    }
    if (hi) (freeSet(hi), (hi = null));
    // 名义上的低分辨率画面 = 画布 ÷ pxK（可以不是整数）；目标再加四周 MARGIN 格（pxK = 1 时画布本身就是像素画，不加）
    lw0 = Math.max(1, sz.x / pxK);
    lh0 = Math.max(1, sz.y / pxK);
    const mg = pxK > 1 ? MARGIN : 0;
    const h = Math.ceil(lh0 - 1e-6) + 2 * mg, w = Math.ceil(lw0 - 1e-6) + 2 * mg;
    if (!lo || lo.w !== w || lo.h !== h) {
      if (lo) freeSet(lo);
      lo = mkSet(w, h);
    }
    useSet(lo);
  }

  // ----- 暗色地牢光照：火盆点光（固定 4 盏，换区不重编着色器）、主角的暖光、压暗的环境 / 主光 / 雾 -----
  const torches = [];
  // 火盆点光几盏（实验参数 pxtorch=0..4）。默认 0：4 盏点光让每个受光的着色器多算 4 盏灯，软件渲染下进区编译慢 0.4 秒左右；
  // 暗处的火盆改靠不受光的暖光晕（world.js 的 fires.glow，暗色画面里调亮）+ 地面烘好的暖光池 + 主角的暖光
  const NT = () => Math.max(0, Math.min(4, cfg.torch === undefined ? 0 : Math.round(cfg.torch)));
  const GLOW_K = 1.9; // 暗色画面里火盆光晕的不透明度倍数（封顶 1）
  const DARK = { hemi: 0.3, sun: 0.42, fill: 0.55, exp: 0.92, lampI: 5.5, lampD: 13, torchI: 7, torchD: 11, fog: 0x060509, fogK: 0.85 };
  const _c = new T.Color(), _v = new T.Vector3(), _r = new T.Vector3(), _u = new T.Vector3(), _p = new T.Vector3();
  // 火盆点光：第一次画暗色画面时才建、加进场景；像素画面关掉（G.px.enable(false)）时拿出场景，场景里的灯和没加载 pixel.js 时一样。
  // 闪烁用时间的值噪声（按灯的序号错开相位），不取随机数：默认开着时也不动画面随机数（G.vr）的序列
  function ensureTorches() {
    if (!torches.length)
      for (let i = 0; i < NT(); i++) {
        const L = new T.PointLight(0xff9a48, 0, DARK.torchD, 2);
        L.userData = { ph: i * 2.17 + 0.4, fl: 1 };
        torches.push(L);
      }
    for (const L of torches) if (L.parent !== W.scene) W.scene.add(L);
  }
  // W.init 里 world.js 给 W._px 赋值时场景已经建好、着色器还没预热：这时就把火盆点光加进场景，预热编出来的着色器已经带上它们，第一帧不用再编一遍
  let pxH = null;
  Object.defineProperty(W, '_px', {
    configurable: true,
    get: () => pxH,
    set(v) {
      pxH = v;
      if (W.scene && W.pxRender && cfg.dark > 0 && NT()) ensureTorches();
    },
  });
  function dropTorches() {
    for (const L of torches) if (L.parent) L.parent.remove(L);
  }
  const hash1 = (x) => { const v = Math.sin(x * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  function vnoise(x) {
    const i = Math.floor(x), f = x - i, k = f * f * (3 - 2 * f);
    return hash1(i) * (1 - k) + hash1(i + 1) * k;
  }
  function placeTorches(on, dt) {
    const F = W._px.fires(), P = G.player, list = (on && F && F.list) || [];
    const near = list.map((f) => ({ f, d: (f.x - P.x) * (f.x - P.x) + (f.z - P.z) * (f.z - P.z) })).filter((o) => o.d < 22 * 22).sort((a, b) => a.d - b.d);
    for (let i = 0; i < torches.length; i++) {
      const L = torches[i], o = near[i];
      if (!o) {
        L.intensity = 0;
        continue;
      }
      // 闪烁：时间的值噪声（低通），加一点慢的正弦
      const u = L.userData, t = performance.now() * 0.001;
      u.fl += (0.75 + vnoise(t * 9 + u.ph * 13) * 0.5 - u.fl) * Math.min(1, dt * 14);
      L.position.set(o.f.x, (o.f.y || 0) + 1.1, o.f.z);
      L.intensity = DARK.torchI * u.fl * (0.9 + 0.1 * Math.sin(t * 5.3 + u.ph));
      L.distance = DARK.torchD;
    }
  }

  let lastT = 0, lastSim = -1, vt = 0, tMove = 0;
  const st = { draws: 0, tris: 0, ms: 0, tele: 0, ents: 0 };
  const ents = [], teles = [];
  // 动画步进：每个实体记一份「上一个取样点」的骨骼和身体变换；新动作开始（ent.clip 换了）立刻取样，读招不晚
  function holdEnt(e, key) {
    let h = e._pxH;
    if (!h || h.b.length !== e.bones.length) h = e._pxH = { k: -1, clip: null, b: new Float32Array(e.bones.length), p: new T.Vector3(), q: new T.Quaternion(), s: new T.Vector3(), lp: new T.Vector3(), lq: new T.Quaternion(), ls: new T.Vector3() };
    if (h.k !== key || h.clip !== e.clip) {
      h.k = key;
      h.clip = e.clip;
      h.b.set(e.bones);
      h.p.copy(e.body.position);
      h.q.copy(e.body.quaternion);
      h.s.copy(e.body.scale);
      h.ry = e.group.rotation.y;
      h.lead = e.leadA || 0;
    }
    h.lp.copy(e.body.position);
    h.lq.copy(e.body.quaternion);
    h.ls.copy(e.body.scale);
    e.uBones.value = h.b;
    e.body.position.copy(h.p);
    e.body.quaternion.copy(h.q);
    e.body.scale.copy(h.s);
  }
  function unholdEnt(e) {
    const h = e._pxH;
    e.uBones.value = e.bones;
    if (!h) return;
    e.body.position.copy(h.lp);
    e.body.quaternion.copy(h.lq);
    e.body.scale.copy(h.ls);
  }
  // 画布的像素比：设备像素的行数 ÷ 整数 m（m 取最接近 cfg.h 行的那个），画布就是像素画本身，浏览器整数倍最近邻放大，像素是整齐的方块。
  // 1280×720 桌面：640×360、放大 2 倍；iPhone 横屏 874×402 @3x：874×402、放大 3 倍。像素画面关掉时（G.px.enable(false)）由 W.resize 换回游戏自己的像素比
  let pxM = 1, pxK = 1;
  // 平滑像素镜头要在画布上做不到一格的平移，画布按设备像素画（pxK = pxM：每格 pxM × pxM 个设备像素，由放大那一步画出方块）。
  // 触屏（手机，内存紧）还是让画布就是像素画本身（pxK = 1），镜头照旧整格吸附
  const coarse = (() => {
    try {
      return !!(window.matchMedia && matchMedia('(pointer: coarse)').matches) && !(window.matchMedia && matchMedia('(any-pointer: fine)').matches);
    } catch (e) {
      return false;
    }
  })();
  function pxCanvas() {
    const R = W.renderer;
    if (!R || !W._px) return;
    const cv = R.domElement;
    if (!W.pxRender) {
      if (cv.style.imageRendering) cv.style.imageRendering = '';
      return;
    }
    const v = W._px.view(), dpr = window.devicePixelRatio || 1;
    pxM = Math.max(1, Math.round((v.vh * dpr) / Math.max(90, cfg.h)));
    pxK = cfg.smooth && !coarse ? pxM : 1;
    const want = (dpr / pxM) * pxK;
    if (Math.abs(R.getPixelRatio() - want) > 1e-4) R.setPixelRatio(want);
    if (cv.style.imageRendering !== 'pixelated') {
      cv.style.imageRendering = 'pixelated';
      if (cv.style.imageRendering !== 'pixelated') cv.style.imageRendering = 'crisp-edges';
    }
  }
  const rs0 = W.resize;
  W.resize = function () {
    const r = rs0.apply(this, arguments);
    pxCanvas();
    return r;
  };
  const RAW = { pal: 0, dith: 0, ol: 1, fog: 0, step: 0, dir: 0, snap: 0 }, rawCfg = {};
  function pxRender() {
    const R = W.renderer, S = W.scene, cam = W.camera, H = W._px, v = H.view();
    pxCanvas();
    // 角色技演出的特写（hero-closeup）：原分辨率、不量化、不抖动、不描场景边、不压暗角，动画和朝向不按像素画步进，镜头不吸附；调色、暗色光照照旧
    const raw = !!(W.cutinRaw && W.cutinRaw());
    const c = raw ? Object.assign(rawCfg, cfg, RAW) : cfg;
    targets(raw);
    const now = performance.now(), dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0.016;
    lastT = now;
    // 画面时钟：模拟在走就跟模拟时间（逐帧截图可复现）；模拟停了半秒以上（菜单、暂停）才跟真实时间，同一步里多画几次不算时间
    const simT = G.state && G.state.time;
    const dSim = lastSim >= 0 && typeof simT === 'number' ? simT - lastSim : -1;
    if (dSim > 0 && dSim < 0.5) (vt += dSim), (tMove = now);
    else if (dSim !== 0 || now - tMove > 500) vt += dt;
    lastSim = typeof simT === 'number' ? simT : -1;
    // 存一份会改的值，画完恢复
    const s0 = { hemi: H.hemi.intensity, sun: H.sun.intensity, fill: H.fill.intensity, li: H.lamp.intensity, ld: H.lamp.distance, exp: R.toneMappingExposure, fog: S.fog.color.getHex(), bg: S.background.getHex(), ps: H.pScale.value, ao: H.aoMark.value };
    const p0 = cam.position.clone();
    const dark = c.dark > 0;
    if (dark) {
      H.hemi.intensity *= DARK.hemi;
      H.sun.intensity *= DARK.sun;
      H.fill.intensity *= DARK.fill;
      H.lamp.intensity = DARK.lampI;
      H.lamp.distance = Math.min(H.lamp.distance, 16) * (DARK.lampD / 16);
      R.toneMappingExposure *= DARK.exp;
      _c.setHex(s0.fog).lerp(_c.clone().setHex(DARK.fog), DARK.fogK);
      S.fog.color.copy(_c);
      S.background.copy(_c);
    }
    if (dark && NT()) ensureTorches();
    placeTorches(dark, dt);
    // 火盆光晕：不受光的加色贴片，暗色画面里调亮（画完恢复）
    const Fx = H.fires(), glow = Fx && Fx.glow && Fx.glow.material, g0 = glow ? glow.opacity : 0;
    if (glow && dark) glow.opacity = Math.min(1, g0 * GLOW_K);
    // 粒子按世界单位换算像素：换成低分辨率目标的高
    H.pScale.value = s0.ps * (lh0 / Math.max(1, v.vh * v.glDpr));
    H.aoMark.value = 1; // 角色像素在 alpha 里记 0（描边用）
    // 实体（角色 / 敌人）和敌方预警圈
    ents.length = teles.length = 0;
    for (const o of S.children) {
      const ud = o.userData;
      if (ud.pxEnt && !ud.pxEnt.removed) ents.push(ud.pxEnt);
      else if (ud.pxTele && o.visible && c.tel) teles.push(o);
    }
    const key = c.step > 0 ? Math.floor(vt * c.step) : 0;
    const dq = c.dir > 0 ? (Math.PI * 2) / c.dir : 0, pq = c.pdir > 0 ? (Math.PI * 2) / c.pdir : 0, pe = G.player && G.player.ent;
    for (const e of ents) {
      const r = (e._pxR = e.group.rotation.y);
      let y = r;
      if (c.step > 0 && !e.dying) {
        holdEnt(e, key);
        // 上身补角（拉弓 / 端枪瞄准）是骨骼里的：朝向跟着骨骼一起取样，不然取样之间身子照常转、补角停着，枪口来回甩
        if (e._pxH.lead) y = e._pxH.ry;
      }
      const q = e === pe ? pq : dq;
      if (q) y = Math.round(y / q) * q;
      e.group.rotation.y = y;
    }
    for (const m of teles) S.remove(m);
    // 镜头吸附到低分辨率像素网格（焦平面上 1 像素多少米）。ea / eb：真实镜头比吸附后的偏了几格（-0.5..0.5），平滑镜头在放大时平移回去；
    // ia / ib：吸附后在网格上的整数格号，抖动格跟着它走
    let ea = 0, eb = 0, ia = 0, ib = 0;
    const pm = cam.projectionMatrix, e0 = pm.elements[0], e5 = pm.elements[5], e8 = pm.elements[8], e9 = pm.elements[9];
    if (c.snap) {
      cam.updateMatrixWorld();
      _r.set(1, 0, 0).applyQuaternion(cam.quaternion);
      _u.set(0, 1, 0).applyQuaternion(cam.quaternion);
      const P = G.player;
      const D = _p.set(P.x, 1, P.z).sub(cam.position).dot(_v.set(0, 0, -1).applyQuaternion(cam.quaternion));
      const m = (2 * D) / e5 / lh0;
      const a = cam.position.dot(_r), b = cam.position.dot(_u);
      ia = Math.round(a / m);
      ib = Math.round(b / m);
      if (pxK > 1) (ea = a / m - ia), (eb = b / m - ib);
      cam.position.addScaledVector(_r, ia * m - a).addScaledVector(_u, ib * m - b);
      cam.updateMatrixWorld();
    }
    // 目标比名义画面四周多 MARGIN 格：视锥按同样的比例放大（每格的大小不变）
    pm.elements[0] = e0 * (lw0 / rw);
    pm.elements[5] = e5 * (lh0 / rh);
    pm.elements[8] = e8 * (lw0 / rw);
    pm.elements[9] = e9 * (lh0 / rh);
    cam.projectionMatrixInverse.copy(pm).invert();
    // 主角在画面里的位置（视野暗角的中心）
    _p.set(G.player.x, 1, G.player.z).project(cam);
    R.setRenderTarget(rtA);
    R.render(S, cam);
    st.draws = R.info.render.calls;
    st.tris = R.info.render.triangles;
    st.tele = teles.length;
    st.ents = ents.length;
    // 预警圈层：先把不带预警圈的场景存一份，再把预警圈画进 rtA（深度测试用 rtA 的深度，角色挡得住）
    if (teles.length) {
      copyMat.uniforms.tSrc.value = rtA.texture;
      quad.material = copyMat;
      R.setRenderTarget(rtS);
      R.render(qScene, qCam);
      for (const m of teles) teleScene.add(m);
      const ac = R.autoClear, su = R.shadowMap.autoUpdate;
      R.autoClear = false;
      R.shadowMap.autoUpdate = false;
      R.setRenderTarget(rtA);
      R.render(teleScene, cam);
      R.autoClear = ac;
      R.shadowMap.autoUpdate = su;
      for (const m of teles) S.add(m);
    }
    // 恢复
    for (const e of ents) {
      if (c.step > 0) unholdEnt(e);
      e.group.rotation.y = e._pxR;
    }
    cam.position.copy(p0);
    cam.updateMatrixWorld();
    pm.elements[0] = e0;
    pm.elements[5] = e5;
    pm.elements[8] = e8;
    pm.elements[9] = e9;
    cam.projectionMatrixInverse.copy(pm).invert();
    H.hemi.intensity = s0.hemi;
    H.sun.intensity = s0.sun;
    H.fill.intensity = s0.fill;
    H.lamp.intensity = s0.li;
    H.lamp.distance = s0.ld;
    R.toneMappingExposure = s0.exp;
    S.fog.color.setHex(s0.fog);
    S.background.setHex(s0.bg);
    H.pScale.value = s0.ps;
    H.aoMark.value = s0.ao;
    if (glow) glow.opacity = g0;
    for (const L of torches) L.intensity = 0; // 火盆点光只在这一帧亮（关掉 px 时原来的画面不受影响）
    // 低分辨率处理
    const u = procMat.uniforms;
    u.tCol.value = teles.length ? rtS.texture : rtA.texture;
    u.tAll.value = rtA.texture;
    u.uTel.value = teles.length ? 1 : 0;
    u.tDep.value = rtA.depthTexture;
    u.uSrc.value.set(rw, rh);
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    u.uOl.value = c.ol;
    u.uPalOn.value = c.pal;
    u.uDith.value = c.dith;
    u.uCon.value = c.con;
    u.uSat.value = c.sat;
    u.uFog.value = c.fog;
    u.uHero.value.set(_p.x * 0.5 + 0.5, _p.y * 0.5 + 0.5);
    u.uAsp.value = rw / rh;
    u.uDOff.value.set(((ia % 4) + 4) % 4, ((ib % 4) + 4) % 4);
    quad.material = procMat;
    R.setRenderTarget(rtB);
    R.render(qScene, qCam);
    // 放大到画布
    R.setRenderTarget(null);
    const sz = R.getDrawingBufferSize(_v2), uu = upMat.uniforms;
    uu.tSrc.value = rtB.texture;
    uu.uSrc.value.set(rw, rh);
    uu.uScl.value.set(lw0 / sz.x, lh0 / sz.y);
    uu.uOrg.value.set((rw - lw0) / 2 + ea, (rh - lh0) / 2 + eb);
    quad.material = upMat;
    R.render(qScene, qCam);
    st.ms = performance.now() - now;
  };
  W.pxRender = pxRender;
  // 像素管线自己的三个着色器（低分辨率处理、放大、拷贝）在 W.init 末尾各画一次 4×4 编好：这时首区的素材包还在路上（main.js 的 preloadZone 并行等），
  // 编译不压在进区就绪的关键路径上。原来留到进区后的第一帧现编，软件渲染下第一帧多一秒左右
  const init0 = W.init;
  W.init = function () {
    const r = init0.apply(this, arguments);
    try {
      const R = W.renderer, rt = (o) => new T.WebGLRenderTarget(4, 4, Object.assign({ format: T.RGBAFormat, type: T.UnsignedByteType }, o)); // check-three: ok（预热用的小目标；画场景的那一张下一行用 displayRT 包）
      const a = W._px.displayRT(rt({ minFilter: T.NearestFilter, magFilter: T.NearestFilter }));
      a.depthTexture = new T.DepthTexture(4, 4);
      const b = rt({ minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false }); // check-three: ok（预热用，不画场景）
      const c = rt({ minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthBuffer: false }); // check-three: ok（预热用，不画场景）
      c.texture.internalFormat = 'RGBA8';
      const u = procMat.uniforms;
      R.setRenderTarget(a);
      R.clear();
      u.tCol.value = u.tAll.value = a.texture;
      u.tDep.value = a.depthTexture;
      quad.material = copyMat;
      copyMat.uniforms.tSrc.value = a.texture;
      R.setRenderTarget(c);
      R.render(qScene, qCam);
      quad.material = procMat;
      R.setRenderTarget(b);
      R.render(qScene, qCam);
      quad.material = upMat;
      upMat.uniforms.tSrc.value = b.texture;
      R.setRenderTarget(null);
      R.render(qScene, qCam);
      R.getContext().finish();
      for (const t of [a, b, c]) t.dispose();
      u.tCol.value = u.tAll.value = u.tDep.value = copyMat.uniforms.tSrc.value = upMat.uniforms.tSrc.value = null;
    } catch (e) {
      if (window.console) console.warn('[像素画面] 着色器预热失败（第一帧再编）', e);
    }
    return r;
  };
  const _v2 = new T.Vector2();
  G.px = {
    cfg,
    stats: st,
    dark: DARK,
    palette: PAL,
    size: () => [rw, rh],
    scale: () => pxM, // 浏览器把画布放大几倍（整数）
    set(o) {
      Object.assign(cfg, o || {});
      return Object.assign({}, cfg);
    },
    // 实验工具用：整条像素管线开 / 关（关掉时画布像素比回到游戏自己的值）
    enable(on) {
      W.pxRender = on ? pxRender : null;
      if (!on) dropTorches();
      W.resize();
      return !!W.pxRender;
    },
    preset(id) {
      if (!PRESET[id]) return null;
      Object.assign(cfg, PRESET[id], { id });
      return Object.assign({}, cfg);
    },
  };
})();
