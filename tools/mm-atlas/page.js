// 小地图像素图标的生成器（页面里跑，tools/mm-atlas/gen.mjs 注入）：用游戏自己的构造函数建出每一种东西，单独渲染一张 3/4 视角的小图，
// 再缩成十几像素、限色、映射到像素色板、描一圈深色边 + 一圈表示阵营的色边，最后排成一张图集。全部脚本生成，不手画像素。
// window.__mmAtlas(spec) → { png（data URL）, w, h, map: { id: [x, y, w, h, ax, ay] }, notes }
(function () {
  'use strict';
  const PAL = [
    0x07060a, 0x120e16, 0x1c1722, 0x2a2430, 0x3a3340, 0x4e4654, 0x655c69, 0x82797f, 0xa39a98, 0xcfc6bb,
    0x2a1a14, 0x40281c, 0x5c3a24, 0x7c5232, 0xa0703e,
    0x5a1a12, 0x8c2a16, 0xc4441c, 0xe8702a, 0xf6a443, 0xffd37a, 0xfff1c8,
    0x6e1420, 0xa82230, 0xe0404a,
    0x14203a, 0x23385c, 0x3a5c8a, 0x6a94c4, 0xa8d0f0,
    0x163428, 0x2a5a40, 0x4c8a5a, 0x2a6a6c, 0x58b0a8,
    0x2c1840, 0x4a2a6c, 0x7a4ab0, 0xb08ae0,
    0x6a3a48, 0xa8606e, 0xd898a0,
    0x9a6a4e, 0xd4a07a,
    0x6e7a24, 0xb0c03e,
    0x5e4a52, 0x8c7472,
  ].map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
  const INK = [21, 13, 9];
  const RIM = { bronze: [92, 62, 40], white: [255, 246, 228], red: [224, 64, 74], gold: [255, 204, 77], green: [95, 224, 122], cyan: [95, 224, 240], purple: [176, 138, 224], grey: [184, 184, 184], smith: [242, 196, 138] }; // smith：铁匠（名牌同色，炭火的暖色）
  const DIMRIM = [110, 104, 112];
  const BACK = [28, 23, 34];
  const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  function hsv(c) {
    const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d > 1e-6) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, mx > 0 ? d / mx : 0, mx];
  }
  const hueD = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
  function palMap(c) {
    let best = 0, bd = 1e18;
    for (let i = 0; i < PAL.length; i++) {
      const p = PAL[i], d = 0.9 * (c[0] - p[0]) ** 2 + 1.77 * (c[1] - p[1]) ** 2 + 0.33 * (c[2] - p[2]) ** 2;
      if (d < bd) (bd = d), (best = i);
    }
    return PAL[best];
  }
  // 中位切分：把一组颜色分成 k 簇，返回每个颜色所在簇的平均色
  function medianCut(cols, k) {
    let boxes = [cols.map((c, i) => i)];
    while (boxes.length < k) {
      let bi = -1, bw = -1, ch = 0;
      boxes.forEach((b, i) => {
        if (b.length < 2) return;
        for (let c = 0; c < 3; c++) {
          let mn = 255, mx = 0;
          for (const j of b) (mn = Math.min(mn, cols[j][c])), (mx = Math.max(mx, cols[j][c]));
          if (mx - mn > bw) (bw = mx - mn), (bi = i), (ch = c);
        }
      });
      if (bi < 0 || bw < 6) break;
      const b = boxes[bi].slice().sort((x, y) => cols[x][ch] - cols[y][ch]);
      const m = b.length >> 1;
      boxes.splice(bi, 1, b.slice(0, m), b.slice(m));
    }
    const out = new Array(cols.length);
    for (const b of boxes) {
      const avg = [0, 0, 0];
      for (const j of b) for (let c = 0; c < 3; c++) avg[c] += cols[j][c] / b.length;
      for (const j of b) out[j] = avg;
    }
    return out;
  }
  function enhance(c, sat, con, gain) {
    const g = (c[0] + c[1] + c[2]) / 3;
    return c.map((v) => Math.max(0, Math.min(255, ((g + (v - g) * sat - 128) * con + 128) * gain)));
  }
  // 自动主色：模型上最饱和、够亮的那一种色相；色带取色板里同色相的三档
  function autoKey(cols) {
    const bins = new Array(12).fill(0);
    let tot = 0;
    for (const c of cols) {
      const [h, s, v] = hsv(c);
      tot++;
      if (s > 0.4 && v > 0.25) bins[Math.floor(h / 30) % 12] += s * v;
    }
    let bi = 0;
    for (let i = 1; i < 12; i++) if (bins[i] > bins[bi]) bi = i;
    if (bins[bi] < tot * 0.06) return null;
    const h0 = bi * 30 + 15;
    const cand = PAL.filter((p) => { const q = hsv(p); return q[1] > 0.3 && hueD(q[0], h0) < 32; }).sort((a, b) => lum(a) - lum(b));
    if (cand.length < 2) return null;
    return { h: h0, ramp: [cand[0], cand[Math.floor(cand.length / 2)], cand[cand.length - 1]] };
  }
  const keyOf = (ramp) => { const r = ramp.map(hex); return { h: hsv(r[1])[0], ramp: r, flame: false }; };

  // ---------- 定住：同一棵树每次生成的图集逐字节相同（tools/mm-atlas/README.md「确定性」） ----------
  // 每张小图的随机数从（来源, 仰角）起一路固定的序列：建模型时取的 Math.random（体型、配色、零件）和画面随机数 G.vr / vrand
  // （G.look 打开时转给 Math.random：建外观的待机相位、闪烁之类）都只看这一路，和之前渲过哪些、页面开了多久无关
  function seedRandom(key) {
    let a = 2166136261;
    for (let i = 0; i < key.length; i++) a = Math.imul(a ^ key.charCodeAt(i), 16777619) >>> 0;
    const R0 = Math.random;
    Math.random = function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    G.look(true);
    return () => {
      Math.random = R0;
      G.look(false);
    };
  }
  // 生成期间：要用的怪模型包先全部到齐（渲染里不再等包、不让出主线程），实时循环停住（requestAnimationFrame 先收着，生成完再还回去），
  // 画面时钟定在 10（W.debugTime：发光圈的呼吸、熔岩、火光闪烁的相位和页面开了多久无关）。返回「恢复」
  async function freeze(spec) {
    const W = G.world;
    const need = Object.keys(spec.mobs || {});
    for (const k in spec.minis || {}) if (k[0] !== '_' && G.MINI_BOSS[k]) need.push(G.MINI_BOSS[k].model || G.MINI_BOSS[k].base); // model：小首领自己的外观（mini-anim）
    for (const k in spec.events || {}) { const e = spec.events[k]; if (/^mob:/.test(e.src || '')) need.push(e.src.slice(4)); } // 异兆借用的怪（游荡者 = mob:husk）
    if (spec.props && spec.props.smith) need.push('smith'); // 铁匠（forge-wander）：mob-smith 包
    if (W.mobNeed && need.length) await W.mobNeed(need);
    const raf0 = window.requestAnimationFrame, held = [];
    window.requestAnimationFrame = (cb) => held.push(cb);
    // 已经排上的那一帧照常跑完（它再要下一帧时被收着），之后场景、灯光、镜头都不再变
    await new Promise((r) => raf0(() => raf0(r)));
    if (W.debugTime) W.debugTime(10);
    // 渲染地点固定在 SPOT（不在主角出生点：区域布局每次随机，卡通材质的笔触纹理按世界坐标取，阴影贴图按位置吸附）。
    // 跟着主角走的两盏灯一起搬过去：太阳（投影的方向光，目标点 + 固定偏移）和主角头顶的暖光；相对位置和游戏里一样
    const P = G.player, back = [], keep = (v) => back.push([v, v.clone()]);
    W.scene.traverse((x) => {
      if (!x.isLight) return;
      if (x.isDirectionalLight && x.castShadow) {
        const off = x.position.clone().sub(x.target.position);
        off.set(Math.round(off.x * 1e4) / 1e4, Math.round(off.y * 1e4) / 1e4, Math.round(off.z * 1e4) / 1e4);
        keep(x.position);
        keep(x.target.position);
        x.target.position.set(SPOT.x, 0, SPOT.z - 0.8);
        x.position.copy(x.target.position).add(off);
        x.target.updateMatrixWorld();
        x.updateMatrixWorld();
      } else if (x.isPointLight && Math.abs(x.position.x - P.x) < 1e-3 && Math.abs(x.position.z - P.z - 0.6) < 1e-3) {
        keep(x.position);
        x.position.set(SPOT.x, Math.round(x.position.y * 1e4) / 1e4, SPOT.z + 0.6);
        x.updateMatrixWorld();
      }
    });
    return () => {
      for (const [v, v0] of back) v.copy(v0);
      window.requestAnimationFrame = raf0;
      for (const cb of held.splice(0)) raf0(cb);
    };
  }
  const SPOT = { x: 0, z: 0 };
  let HERO_WEAPON = 0, YAW = {};

  // ---------- 渲染：一件东西 → RES² RGBA（sRGB，第一行在上） ----------
  let RT = null, CAM = null, BUF = null;
  // 每张小图只看自己：场景里所有灯的亮度 / 开关 / 位置渲染完都还原（传送门会把游戏的传送门紫光点亮，原来一直亮着，之后渲的商人、神龛都被照紫）
  function render(src, RES, opts) {
    const lights = [];
    G.world.scene.traverse((x) => { if (x.isLight) lights.push([x, x.intensity, x.visible, x.position.clone()]); });
    const done = seedRandom(src + '@' + opts.el);
    try {
      return renderRaw(src, RES, opts);
    } finally {
      done();
      for (const [x, i, v, p] of lights) {
        x.intensity = i;
        x.visible = v;
        x.position.copy(p);
        x.updateMatrixWorld();
      }
    }
  }
  function renderRaw(spec, RES, opts) {
    const W = G.world, T = THREE, R = W.renderer, sc = W.scene;
    if (!RT || RT.width !== RES) {
      RT = new T.WebGLRenderTarget(RES, RES);
      RT.texture.colorSpace = T.SRGBColorSpace;
      CAM = new T.PerspectiveCamera(16, 1, 0.1, 400);
      BUF = new Uint8Array(RES * RES * 4);
    }
    const gdir = new T.Vector3();
    W.camera.getWorldDirection(gdir);
    const X0 = SPOT.x, Z0 = SPOT.z;
    let objs = [], ent = null, cleanup = () => {};
    const [kind, key] = spec.split(':');
    // 主角：另建一个，不拿正在场上的 P.ent（那一个身上带着开局实时帧留下的动作状态，帧数每次不一样）。
    // 手里的武器按清单的 hero.weapon（武器底材序号）定：新开局的起始武器是随机的（铁刃 / 木杖 / 骨杖），不定的话图标跟着变。
    // W.makePlayer 按存档的 equip 挂武器，这里临时换一下、建完马上换回。副作用：刀光改跟这个新建的（生成页用完就关，不要紧）
    if (kind === 'player') {
      const sv = G.save, eq = sv && sv.equip;
      if (sv) sv.equip = Object.assign({}, eq, { weapon: HERO_WEAPON === null ? null : { baseIdx: HERO_WEAPON, rarity: 0 } });
      try {
        ent = W.makePlayer();
      } finally {
        if (sv) sv.equip = eq;
      }
    }
    else if (kind === 'mob') {
      ent = W.makeMob(key, 0xff8844, false);
    } else if (kind === 'mini') {
      const D = G.MINI_BOSS[key];
      // 区域配色（G.ZONES 的 mobPal，如烬渊深处的影焰鬼）：小首领 id 以区 id 开头，按那一区的配色建
      const zd = G.ZONES.find((z) => key.indexOf(z.id + '_') === 0), def = W.zone.def, keep = def.mobPal;
      def.mobPal = zd && zd.mobPal;
      ent = W.makeMob(D.model && W.hasMobLook && W.hasMobLook(D.model) ? D.model : D.base, 0xff8844, true); // 有自己的模型就画它（mini-anim）
      def.mobPal = keep;
    } else if (kind === 'boss') {
      const z = G.ZONES.find((zz) => zz.boss === key);
      ent = W.makeBoss(key, z ? z.accent : 0xff6a2a);
    } else if (kind === 'portal') {
      const g = W.makePortal(X0, Z0), o = g.group || g;
      objs.push(o);
      cleanup = () => o.parent && o.parent.remove(o);
    } else if (kind === 'npc' && key === 'smith') {
      // 铁匠（forge-wander）：W.smithMake 建（同游戏里路上碰到的那个），炭火贴片和脚下光圈不进画面
      const H = W.smithMake({ x: X0, z: Z0, face: 0 });
      ent = H.ent;
      cleanup = () => W.smithRemove(H);
    } else if (kind === 'enc') {
      const enc = { kind: key, id: key, st: 'go', site: { x: X0, z: Z0, ang: 0.5, face: 0, rune: { x: X0, z: Z0, ang: 0 } }, anchors: [0, 2.1, 4.2] };
      const H = W.encProp(enc);
      // 石碑的朝向在游戏里是随机的（画面随机数），清单可以写死一个（props.shrine.yaw，弧度），让刻符那一面朝镜头
      if (YAW[spec] !== undefined && H.stone) H.stone.rotation.y = YAW[spec];
      if (H.chain) H.chain.visible = false;
      if (H.pool) H.pool.visible = false;
      objs.push(...H.meshes);
      if (H.npc) ent = H.npc;
      cleanup = () => {
        for (const m of H.meshes) m.parent && m.parent.remove(m);
        if (H.npc) W.removeEnt(H.npc);
      };
    }
    if (ent) {
      W.setEnt(ent, X0, Z0, opts.face);
      ent.group.visible = true;
      ent.phase = 0; ent.clock = 0; ent.walk = 0; // 动作相位定死（newEnt 按画面随机数给，开局用掉多少不一定）：同一棵树每次生成的图集逐字节相同
      for (let i = 0; i < 30; i++) W.animEnt(ent, 1 / 60, false, i / 60);
      objs.push(ent.group);
    }
    // 地上的贴片（脚下光环、影子、光圈）不进画面，也不参与取景
    const hid = [], wp = new T.Vector3();
    for (const o of objs) {
      o.updateMatrixWorld(true);
      o.traverse((x) => {
        if (x.isMesh && x.visible && x.material && x.material.transparent && x.material.depthWrite === false && kind !== 'portal' && x.getWorldPosition(wp).y < 0.25) {
          hid.push(x);
          x.visible = false;
        }
      });
    }
    if (ent && ent.ring && ent.ring.visible) (hid.push(ent.ring), (ent.ring.visible = false));
    const box = new T.Box3();
    for (const o of objs)
      o.traverse((x) => {
        if (!x.isMesh || !x.visible || !x.geometry || x.isInstancedMesh) return;
        if (!x.geometry.boundingBox) x.geometry.computeBoundingBox();
        box.union(x.geometry.boundingBox.clone().applyMatrix4(x.matrixWorld));
      });
    if (ent && ent.rig) {
      const h = (ent.rig.height || 2) * (ent.k || 1) * ent.group.scale.y;
      box.max.y = Math.min(box.max.y, h * 1.15);
      box.min.y = Math.max(box.min.y, -0.05);
    }
    const ctr = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3());
    const rad = Math.max(size.x, size.y, size.z) * 0.55 + 0.05, dist = rad / Math.tan((CAM.fov * Math.PI) / 360);
    const el = (opts.el * Math.PI) / 180, hz = new T.Vector3(gdir.x, 0, gdir.z).normalize();
    const vd = hz.multiplyScalar(Math.cos(el)).add(new T.Vector3(0, -Math.sin(el), 0));
    CAM.position.copy(ctr).addScaledVector(vd, -dist);
    CAM.lookAt(ctr);
    CAM.near = dist * 0.3;
    CAM.far = dist * 3;
    CAM.updateProjectionMatrix();
    CAM.updateMatrixWorld();
    const saved = [];
    for (const o of objs) o.traverse((x) => (saved.push([x, x.layers.mask]), x.layers.enable(5)));
    sc.traverse((x) => { if (x.isLight) (saved.push([x, x.layers.mask]), x.layers.enable(5)); });
    CAM.layers.set(5);
    const bg = sc.background, fog = sc.fog, cc = R.getClearColor(new T.Color()), ca = R.getClearAlpha();
    sc.background = null;
    sc.fog = null;
    R.setRenderTarget(RT);
    R.setClearColor(0x000000, 0);
    R.clear(true, true, true);
    R.render(sc, CAM);
    R.readRenderTargetPixels(RT, 0, 0, RES, RES, BUF);
    R.setRenderTarget(null);
    R.setClearColor(cc, ca);
    sc.background = bg;
    sc.fog = fog;
    for (const [x, m] of saved) x.layers.mask = m;
    for (const x of hid) x.visible = true;
    if (ent && kind !== 'enc' && kind !== 'npc') W.removeEnt(ent);
    cleanup();
    const out = new Uint8ClampedArray(RES * RES * 4);
    for (let j = 0; j < RES; j++) out.set(BUF.subarray((RES - 1 - j) * RES * 4, (RES - j) * RES * 4), j * RES * 4);
    return out;
  }

  // ---------- 缩图：裁到外框、按面积缩成 n × n（预乘 alpha），返回颜色 + 遮罩 ----------
  function shrink(img, RES, n) {
    let x0 = RES, y0 = RES, x1 = -1, y1 = -1;
    for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) if (img[(j * RES + i) * 4 + 3] > 40) (x0 = Math.min(x0, i)), (x1 = Math.max(x1, i)), (y0 = Math.min(y0, j)), (y1 = Math.max(y1, j));
    if (x1 < 0) return null;
    const s = Math.max(x1 - x0 + 1, y1 - y0 + 1), cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
    const ox = cx - s / 2, oy = cy - s / 2, f = s / n;
    const acc = new Float64Array(n * n * 5);
    for (let j = Math.floor(oy); j < oy + s; j++)
      for (let i = Math.floor(ox); i < ox + s; i++) {
        const ti = Math.floor((i - ox) / f), tj = Math.floor((j - oy) / f);
        if (ti < 0 || tj < 0 || ti >= n || tj >= n) continue;
        const o = (tj * n + ti) * 5;
        acc[o + 4] += 1;
        if (i < 0 || j < 0 || i >= RES || j >= RES) continue;
        const k = (j * RES + i) * 4, a = img[k + 3] / 255;
        acc[o] += img[k] * a;
        acc[o + 1] += img[k + 1] * a;
        acc[o + 2] += img[k + 2] * a;
        acc[o + 3] += a;
      }
    const rgb = [], mask = new Uint8Array(n * n);
    for (let p = 0; p < n * n; p++) {
      const o = p * 5, a = acc[o + 3] / Math.max(1, acc[o + 4]);
      mask[p] = a > 0.42 ? 1 : 0;
      rgb.push(acc[o + 3] > 0 ? [acc[o] / acc[o + 3], acc[o + 1] / acc[o + 3], acc[o + 2] / acc[o + 3]] : [0, 0, 0]);
    }
    return { rgb, mask, n };
  }

  // ---------- 限色：先保住主色（keys），其余中位切分成 4 色，再映射到色板 ----------
  function colourise(sp, o) {
    const idx = [];
    for (let p = 0; p < sp.mask.length; p++) if (sp.mask[p]) idx.push(p);
    let cols = idx.map((p) => sp.rgb[p].slice());
    if (o.tint) {
      const t = hex(o.tint);
      cols = cols.map((c) => { const g = lum(c) / 255; return t.map((v) => v * (0.35 + g * 1.1)); });
    }
    if (o.gain) cols = cols.map((c) => c.map((v) => Math.min(255, v * o.gain)));
    const out = new Array(cols.length);
    const taken = new Uint8Array(cols.length);
    let keys = (o.keys || []).map(keyOf);
    if (!keys.length && o.auto !== false && !o.tint) {
      const k = autoKey(cols);
      if (k) keys = [k];
    }
    const minN = Math.max(3, Math.round(cols.length * (o.keyFrac || 0.12)));
    for (const k of keys) {
      // 打分：色相越近、越饱和越高；「火焰」主色按亮度挑
      const sc = cols.map((c, i) => {
        if (taken[i]) return -1;
        const [h, s, v] = hsv(c);
        if (o.flame) return v * v;
        return s > 0.12 && v > 0.12 ? (1 - hueD(h, k.h) / 180) ** 3 * s * (0.4 + v) : 0;
      });
      const near = [];
      cols.forEach((c, i) => { const [h, s, v] = hsv(c); if (!taken[i] && !o.flame && hueD(h, k.h) < 28 && s > 0.25 && v > 0.15) near.push(i); });
      let pick = near;
      if (pick.length < minN) {
        const order = sc.map((v, i) => [v, i]).filter((a) => a[0] > 0).sort((a, b) => b[0] - a[0]).map((a) => a[1]);
        for (const i of order) { if (pick.length >= minN) break; if (pick.indexOf(i) < 0) pick.push(i); }
      }
      if (o.flame) pick = pick.slice(0, Math.max(2, Math.round(cols.length * 0.07)));
      const L = pick.map((i) => lum(cols[i])).sort((a, b) => a - b);
      const t1 = L[Math.floor(L.length / 3)], t2 = L[Math.floor((L.length * 2) / 3)];
      for (const i of pick) {
        const l = lum(cols[i]);
        out[i] = k.ramp[l <= t1 ? 0 : l <= t2 ? 1 : 2];
        taken[i] = 1;
      }
    }
    const rest = [];
    cols.forEach((c, i) => { if (!taken[i]) rest.push(i); });
    if (rest.length) {
      const base = o.base ? o.base.map(hex) : null;
      if (base) {
        const L = rest.map((i) => lum(cols[i])).sort((a, b) => a - b);
        const t1 = L[Math.floor(L.length / 3)], t2 = L[Math.floor((L.length * 2) / 3)];
        for (const i of rest) { const l = lum(cols[i]); out[i] = base[l <= t1 ? 0 : l <= t2 ? 1 : 2]; }
      } else {
        const mc = medianCut(rest.map((i) => cols[i]), o.k || 4);
        // keyTint：其余的颜色按原亮度往主色偏一点（首领整身带上自己的色调，灰度里明暗不变）
        const kt = o.keyTint && keys.length ? o.keyTint : 0, km = kt ? keys[0].ramp[1] : null;
        rest.forEach((i, j) => {
          let c = enhance(mc[j], o.sat || 1.2, o.con || 1.12, 1.05);
          if (kt) {
            const f = lum(c) / Math.max(1, lum(km));
            c = c.map((v, q) => Math.min(255, v * (1 - kt) + km[q] * f * kt));
          }
          out[i] = palMap(c);
        });
      }
    }
    // mute：往灰里收、压暗一点（宝箱这类常见的东西放在精英下面一档）
    if (o.mute) for (let i = 0; i < out.length; i++) { const g = lum(out[i]); out[i] = palMap(out[i].map((v) => (g * o.mute + v * (1 - o.mute)) * 0.82)); }
    if (o.dim) for (let i = 0; i < out.length; i++) { const g = lum(out[i]); out[i] = palMap(out[i].map((v) => (g * 0.7 + v * 0.3) * 0.62)); }
    const rgb = new Array(sp.mask.length).fill(null);
    idx.forEach((p, j) => (rgb[p] = out[j]));
    return rgb;
  }

  // ---------- 脚本画的小图样（模型缩到 9 像素认不出来的异兆：守隙的裂隙环、试锋的交叉刃、落烬的烬晶） ----------
  function glyph(name, n) {
    const S = 8, c = document.createElement('canvas');
    c.width = c.height = n * S;
    const g = c.getContext('2d'), m = (n * S) / 2, u = S;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const layers = [];
    const layer = (col, fn) => { g.clearRect(0, 0, c.width, c.height); g.fillStyle = g.strokeStyle = '#fff'; fn(); layers.push([hex(col), g.getImageData(0, 0, c.width, c.height).data]); };
    if (name === 'guard') {
      layer('#7a4ab0', () => { g.lineWidth = 1.6 * u; g.beginPath(); g.arc(m, m, 3.3 * u, 0, Math.PI * 2); g.stroke(); });
      layer('#e6dcff', () => { g.lineWidth = 1.3 * u; g.beginPath(); g.moveTo(m - 2.4 * u, m + 2.6 * u); g.lineTo(m - 0.3 * u, m + 0.2 * u); g.lineTo(m + 0.4 * u, m + 0.6 * u); g.lineTo(m + 2.4 * u, m - 2.6 * u); g.stroke(); });
    } else if (name === 'trial') {
      layer('#cfc6bb', () => { g.lineWidth = 1.2 * u; g.beginPath(); g.moveTo(m - 3 * u, m - 3 * u); g.lineTo(m + 2 * u, m + 2 * u); g.moveTo(m + 3 * u, m - 3 * u); g.lineTo(m - 2 * u, m + 2 * u); g.stroke(); });
      layer('#e0404a', () => { g.lineWidth = 1.3 * u; g.beginPath(); g.moveTo(m + 1 * u, m + 3.2 * u); g.lineTo(m + 3.2 * u, m + 1 * u); g.moveTo(m - 1 * u, m + 3.2 * u); g.lineTo(m - 3.2 * u, m + 1 * u); g.stroke(); });
    } else if (name === 'ember') {
      layer('#c4441c', () => { g.beginPath(); g.moveTo(m, m - 3.6 * u); g.lineTo(m + 2.3 * u, m + 0.6 * u); g.lineTo(m, m + 3.4 * u); g.lineTo(m - 2.3 * u, m + 0.6 * u); g.closePath(); g.fill(); });
      layer('#f6a443', () => { g.beginPath(); g.moveTo(m, m - 2.2 * u); g.lineTo(m + 1.1 * u, m + 0.6 * u); g.lineTo(m, m + 2 * u); g.lineTo(m - 1.1 * u, m + 0.6 * u); g.closePath(); g.fill(); });
      layer('#ffd37a', () => { g.fillRect(m - 3.6 * u, m - 3.4 * u, 1.1 * u, 1.1 * u); g.fillRect(m + 2.6 * u, m - 2.6 * u, 1.1 * u, 1.1 * u); });
    }
    const rgb = new Array(n * n).fill(null), mask = new Uint8Array(n * n);
    for (const [col, d] of layers)
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          let a = 0;
          for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) a += d[((j * S + y) * n * S + i * S + x) * 4 + 3];
          if (a / (S * S * 255) > 0.45) (rgb[j * n + i] = col), (mask[j * n + i] = 1);
        }
    return { rgb, mask, n };
  }

  // ---------- 拼一块图标：轮廓式（剪影 + 深色边 + 阵营色边）或底板式（六边形 / 方块底 + 剪影），可带王冠 ----------
  function ring(M, N) {
    const r = new Uint8Array(N * N);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        if (M[j * N + i]) continue;
        for (let dy = -1; dy <= 1 && !r[j * N + i]; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const x = i + dx, y = j + dy;
            if (x >= 0 && y >= 0 && x < N && y < N && M[y * N + x]) { r[j * N + i] = 1; break; }
          }
      }
    return r;
  }
  function shapeMask(N, shape) {
    const S = 8, c = document.createElement('canvas');
    c.width = c.height = N * S;
    const g = c.getContext('2d'), m = (N * S) / 2, R = (N / 2 - 0.6) * S;
    g.fillStyle = '#fff';
    g.beginPath();
    if (shape === 'disc') g.arc(m, m, R, 0, Math.PI * 2);
    else if (shape === 'hex') for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + Math.PI / 6; i ? g.lineTo(m + R * Math.cos(a), m + R * Math.sin(a)) : g.moveTo(m + R * Math.cos(a), m + R * Math.sin(a)); }
    else { const r = R * 0.3, w = R, h = R * 0.86; g.roundRect(m - w, m - h, 2 * w, 2 * h, r); }
    g.closePath();
    g.fill();
    const d = g.getImageData(0, 0, c.width, c.height).data, M = new Uint8Array(N * N);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        let a = 0;
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) a += d[((j * S + y) * N * S + i * S + x) * 4 + 3];
        M[j * N + i] = a / (S * S * 255) > 0.43 ? 1 : 0;
      }
    return M;
  }
  // 返回 { w, h, px: Uint8ClampedArray RGBA, ax, ay }（ax / ay：图标中心 = 地图上那个点）
  function compose(sp, rgb, o) {
    const dim = !!o.dim, rimc = dim ? DIMRIM : RIM[o.rim];
    let N, body;
    const put = (b, p, c) => { b[p * 4] = c[0]; b[p * 4 + 1] = c[1]; b[p * 4 + 2] = c[2]; b[p * 4 + 3] = c.length > 3 ? c[3] : 255; };
    if (!o.frame) {
      const n = sp.n;
      N = n + 4;
      const M = new Uint8Array(N * N), C = new Array(N * N).fill(null);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (sp.mask[j * n + i]) (M[(j + 2) * N + i + 2] = 1), (C[(j + 2) * N + i + 2] = rgb[j * n + i]);
      const o1 = ring(M, N), M2 = M.map((v, i) => v | o1[i]), o2 = ring(M2, N);
      body = new Uint8ClampedArray(N * N * 4);
      for (let p = 0; p < N * N; p++) {
        if (o2[p]) put(body, p, rimc);
        if (o1[p]) put(body, p, INK);
        if (M[p]) put(body, p, C[p]);
      }
    } else {
      N = o.N;
      const B = shapeMask(N, o.frame), notB = B.map((v) => (v ? 0 : 1)), edge = ring(notB, N).map((v, i) => v & B[i]);
      body = new Uint8ClampedArray(N * N * 4);
      for (let p = 0; p < N * N; p++) if (B[p]) put(body, p, edge[p] ? rimc : BACK.concat(235));
      if (sp) {
        const n = sp.n, q = Math.floor((N - n) / 2), M = new Uint8Array(N * N), C = new Array(N * N).fill(null);
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (sp.mask[j * n + i]) (M[(j + q) * N + i + q] = 1), (C[(j + q) * N + i + q] = rgb[j * n + i]);
        const ol = ring(M, N);
        for (let p = 0; p < N * N; p++) {
          if (ol[p] && !edge[p]) put(body, p, INK);
          if (M[p]) put(body, p, C[p]);
        }
      }
    }
    let H = N, px = body, ay = N / 2;
    if (o.crown) {
      const top = 4, cw = o.crown === 3 ? 7 : o.crown === 2 ? 5 : 3, x0 = Math.floor((N - cw) / 2);
      H = N + top;
      px = new Uint8ClampedArray(N * H * 4);
      px.set(body, N * top * 4);
      let first = 0;
      outer: for (let j = 0; j < N; j++) for (let i = x0; i < x0 + cw; i++) if (body[(j * N + i) * 4 + 3]) { first = j; break outer; }
      const b0 = Math.max(2, top + first - 1), cm = new Uint8Array(N * H);
      for (let j = b0; j < b0 + 2; j++) for (let i = x0; i < x0 + cw; i++) cm[j * N + i] = 1;
      const teeth = o.crown === 3 ? [x0, x0 + 3, x0 + 6] : o.crown === 2 ? [x0, x0 + 4] : [x0 + 1];
      for (const x of teeth) for (let j = b0 - 2; j < b0; j++) cm[j * N + x] = 1;
      const ol = new Uint8Array(N * H);
      for (let j = 0; j < H; j++)
        for (let i = 0; i < N; i++) {
          if (cm[j * N + i]) continue;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = i + dx, y = j + dy; if (x >= 0 && y >= 0 && x < N && y < H && cm[y * N + x]) ol[j * N + i] = 1; }
        }
      for (let p = 0; p < N * H; p++) {
        if (ol[p] && !px[p * 4 + 3]) put(px, p, INK);
        if (cm[p]) put(px, p, RIM.gold);
      }
      let cut = 0;
      while (cut < H && ![...Array(N).keys()].some((i) => px[(cut * N + i) * 4 + 3])) cut++;
      px = px.slice(cut * N * 4);
      H -= cut;
      ay = H - N / 2;
    }
    return { w: N, h: H, px, ax: N / 2, ay };
  }
  function chevron(dirIdx, n) {
    const S = 8, c = document.createElement('canvas');
    c.width = c.height = n * S;
    const g = c.getContext('2d'), m = (n * S) / 2, a = -Math.PI / 2 + (dirIdx * Math.PI) / 4;
    const P = (f, s) => [m + (Math.cos(a) * f - Math.sin(a) * s) * S, m + (Math.sin(a) * f + Math.cos(a) * s) * S];
    g.fillStyle = '#fff';
    g.beginPath();
    [P(2.6, 0), P(-1.6, -2.6), P(-0.6, 0), P(-1.6, 2.6)].forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.closePath();
    g.fill();
    const d = g.getImageData(0, 0, c.width, c.height).data, mask = new Uint8Array(n * n), rgb = new Array(n * n).fill(null);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) s += d[((j * S + y) * n * S + i * S + x) * 4 + 3];
        if (s / (S * S * 255) > 0.4) (mask[j * n + i] = 1), (rgb[j * n + i] = RIM.gold);
      }
    const N = n + 2, px = new Uint8ClampedArray(N * N * 4), M = new Uint8Array(N * N);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) M[(j + 1) * N + i + 1] = mask[j * n + i];
    const ol = ring(M, N);
    for (let p = 0; p < N * N; p++) {
      const cc = M[p] ? RIM.gold : ol[p] ? INK : null;
      if (cc) (px[p * 4] = cc[0]), (px[p * 4 + 1] = cc[1]), (px[p * 4 + 2] = cc[2]), (px[p * 4 + 3] = 255);
    }
    return { w: N, h: N, px, ax: N / 2, ay: N / 2 };
  }

  // ---------- 主流程 ----------
  window.__mmAtlas = async function (spec) {
    const thaw = await freeze(spec);
    try {
      return build(spec);
    } finally {
      thaw();
    }
  };
  function build(spec) {
    const RES = spec.res || 128, tiles = {}, notes = [], cache = {};
    HERO_WEAPON = spec.hero.weapon !== undefined ? spec.hero.weapon : 0;
    YAW = {};
    if (spec.props && spec.props.shrine && spec.props.shrine.yaw !== undefined) YAW['enc:shrine'] = spec.props.shrine.yaw;
    const shot = (src, el) => {
      const k = src + '@' + el;
      if (!cache[k]) cache[k] = render(src, RES, { face: /^(player|mob|boss|mini|npc)/.test(src) || src === 'enc:trader' ? 0.6 : 0, el });
      return cache[k];
    };
    const make = (id, src, n, o) => {
      const img = shot(src, o.el || 32);
      const sp = shrink(img, RES, n);
      if (!sp) { notes.push(id + '：渲染是空的'); return; }
      let cnt = 0;
      for (const v of sp.mask) cnt += v;
      if (cnt < n) notes.push(id + '：只有 ' + cnt + ' 个像素');
      tiles[id] = compose(sp, colourise(sp, o), o);
    };
    // 你：全图唯一的圆框（暗底 + 1 px 白边），一眼就能找到；朝向小箭头在 world.js 里贴着圆框画
    make('hero', 'player', spec.hero.n, { rim: 'white', frame: 'disc', N: spec.hero.N || 15, gain: spec.hero.gain });
    for (let d = 0; d < 8; d++) tiles['chev_' + ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'][d]] = chevron(d, 9);
    for (const k in spec.mobs) {
      const o = spec.mobs[k];
      make('elite_' + k, 'mob:' + k, o.n || spec.elite.n, Object.assign({ rim: 'gold' }, spec.elite, o));
    }
    // 小首领（map-big）：一齿王冠；守关的（出口前那一只）两齿；打倒了变暗
    for (const k in spec.minis) {
      if (k[0] === '_') continue;
      const o = spec.minis[k], n = o.n || spec.minis._n || 12;
      for (const dim of [false, true]) {
        make('mini_' + k + (dim ? '_dim' : ''), 'mini:' + k, n, Object.assign({ rim: 'red', crown: 1, dim }, o));
        make('gate_' + k + (dim ? '_dim' : ''), 'mini:' + k, n, Object.assign({ rim: 'red', crown: 2, dim }, o));
      }
    }
    for (const k in spec.bosses) {
      const o = spec.bosses[k];
      make('boss_' + k, 'boss:' + k, o.n || spec.boss.n, Object.assign({ rim: 'red', crown: 3 }, spec.boss, o));
    }
    const PR = spec.props;
    // 宝箱：常见、一张图四五个，压低一档——暗铜色细边、小一号、颜色收灰（金边只留给精英）
    make('chest', 'enc:box', PR.chest.n, { rim: PR.chest.rim, mute: PR.chest.mute });
    make('chest_open', 'enc:box', PR.chest.n, { rim: PR.chest.rim, mute: PR.chest.mute, dim: true });
    make('portal', 'portal', PR.portal.n, { rim: 'purple', frame: 'sq', N: PR.portal.N, el: 40 });
    make('trader', 'enc:trader', PR.trader.n, { rim: 'green' });
    if (PR.smith) {
      // 路上的铁匠（forge-wander）：免费的那一次用掉以后变暗
      make('smith', 'npc:smith', PR.smith.n, { rim: 'smith' });
      make('smith_dim', 'npc:smith', PR.smith.n, { rim: 'smith', dim: true });
    }
    make('shrine', 'enc:shrine', PR.shrine.n, { rim: 'cyan' });
    make('shrine_dim', 'enc:shrine', PR.shrine.n, { rim: 'cyan', dim: true });
    const EV = spec.events, HEX = { rim: 'purple', frame: 'hex', N: 15 };
    for (const k in EV) {
      const e = EV[k];
      for (const dim of [false, true]) {
        const id = 'ev_' + k + (dim ? '_dim' : '');
        if (e.glyph) {
          const sp = glyph(e.glyph, 9);
          let rgb = sp.rgb;
          if (dim) rgb = rgb.map((c) => (c ? palMap(c.map((v) => (lum(c) * 0.7 + v * 0.3) * 0.62)) : c));
          tiles[id] = compose(sp, rgb, Object.assign({ dim }, HEX));
        } else if (e.src === 'bosses') {
          for (const b in spec.bosses) {
            const sp = shrink(shot('boss:' + b, 32), RES, 9);
            tiles['ev_echo_' + b + (dim ? '_dim' : '')] = compose(sp, colourise(sp, { tint: e.tint, dim }), Object.assign({ dim }, HEX));
          }
        } else {
          const src = e.src === 'chest' ? 'enc:box' : e.src;
          const sp = shrink(shot(src, 32), RES, 9);
          tiles[id] = compose(sp, colourise(sp, { tint: e.tint, dim }), Object.assign({ dim }, HEX));
        }
      }
    }
    tiles.ev_unseen = compose(null, null, { rim: 'grey', frame: 'hex', N: 12 });
    // 排版：按高度从高到低一行行排，宽 160
    const ids = Object.keys(tiles).sort((a, b) => tiles[b].h - tiles[a].h || a.localeCompare(b, 'en'));  // 排序规则写死 'en'：不随机器的语言设置变
    const WMAX = 160, map = {};
    let x = 0, y = 0, rowh = 0;
    for (const id of ids) {
      const t = tiles[id];
      if (x + t.w > WMAX) (x = 0), (y += rowh + 1), (rowh = 0);
      map[id] = [x, y, t.w, t.h, t.ax, t.ay];
      x += t.w + 1;
      rowh = Math.max(rowh, t.h);
    }
    const H = y + rowh, cv = document.createElement('canvas');
    cv.width = WMAX;
    cv.height = H;
    const g = cv.getContext('2d');
    for (const id of ids) {
      const t = tiles[id], [tx, ty] = map[id];
      g.putImageData(new ImageData(t.px, t.w, t.h), tx, ty);
    }
    return { png: cv.toDataURL('image/png'), w: WMAX, h: H, map, notes };
  }
})();
