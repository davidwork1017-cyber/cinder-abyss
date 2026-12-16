// 烘焙选职业卡上的主角头像（hunter-model）：node tools/portrait/bake.mjs [--cls guard,hunt] [--w 240 --h 300] [--q 0.82] [--debug 目录]
// 不是手画的：用游戏自己的引擎和这个职业在游戏里的主角模型（高画质那一档，手里拿起手武器）拍一张半身像。
// 只画主角（场景里别的东西藏掉、不要雾、不走后期处理），黑底一张、白底一张，两张一减得到透明度，存成带透明通道的 WebP（assets/ui/portrait-<职业>.webp）。
// 重烘不是逐字节相同（姿势会差一点点），拍完看一眼再提交。只给有自己外观的职业拍（W.heroKits()：烬卫、夜猎、掌灯人、炉匠），别的职业的卡上没有头像。
// 会起 Chrome：必须经由 cc-slot pool 跑，例如
//   cc-slot pool <名字> shots -- node tools/portrait/bake.mjs
import path from 'node:path';
import fs from 'node:fs';
import { open, arg, ROOT } from '../story/common.mjs';

const OW = +arg('w', 240), OH = +arg('h', 300), Q = +arg('q', 0.82);
const dbg = arg('debug', '');
const want = arg('cls', '');
const CW = OW * 3, CH = OH * 3; // 拍的时候 3 倍大，再缩下来（边缘干净）

// 每个职业的拍法（没写的用缺省：起手武器、右前方）。a = 从主角正面往他左手边转多少（弧度），负数是右手边；fov / ty = 视角 / 看向的高度；dx = 画面里往左右挪；
// gun = 手里拿哪把；full = 这把枪用完整模型（手里平时用的是减面档，放大到半身像会糊成一团碎面）；clip / fr = 摆到这个动作的第几帧。
// bare = 空手（不拿武器）。
// 烬卫（guard-face）：刃垂在身侧往左前方伸，半身像里只露出画框左下角一截橙色护手、看不出是什么，换动作又会挪头和上身，所以空手拍，构图和别的职业一样
// 炉匠：机炮横在身前会占掉画面左下角（选中的卡左边 45% 又是淡出的），改成举着左轮，枪在右边、不挡脸
const SHOT = { forge: { a: -0.6, fov: 24.5, ty: 1.45, dx: -0.04, gun: 'revolver', full: true, clip: 'fire_revolver', fr: 8 }, guard: { bare: true } };

const S = await open({ width: CW, height: CH, quality: 'high', dpr: 1 });
try {
  // 主角的模型（和画质档）是建骨架的时候定的：存成高画质、重新载入一次，主角就是高画质那一档
  await S.ev(() => {
    G.save.opts.quality = 'high';
    G.persist();
    G.holdSave(true);
  });
  // 武器的完整模型在开局建好以后就放掉了（dropGeo）：烘焙时留着，SHOT 里写了 full 的要用
  await S.page.route('**/js/assets.js*', async (r) => {
    const x = await r.fetch();
    await r.fulfill({ response: x, body: (await x.text()) + '\n;G.assets.dropGeo = () => {};\n' });
  });
  await S.page.reload();
  await S.page.waitForFunction(() => window.G && G.debug && G.state && G.state.zone && G.player && G.player.ent && !G.world.assetsPending(), null, { timeout: 180000 });
  await S.page.keyboard.press('Enter');
  const kits = await S.ev(() => G.world.heroKits());
  const list = want ? want.split(',').filter((c) => kits.includes(c)) : kits;
  for (const cls of list) {
    const res = await S.ev(async ([cls, CW, CH, OW, OH, Q, dbg, sh]) => {
      const W = G.world, P = G.player, T = THREE, R = W.renderer, sc = W.scene;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      G.debug.god(true);
      G.debug.hold(true);
      if (!(await W.heroNeed(cls))) return { err: cls + ' 的模型包没加载成' };
      const geo0 = G.assets.geo, lo = 'ca/aiwpn_' + sh.gun + '_lo';
      if (sh.full) G.assets.geo = (k) => geo0(k === lo ? lo.slice(0, -3) : k);
      W.setPlayerClass(cls);
      G.assets.geo = geo0;
      if (W.heroInfo().rigCls !== cls) return { err: cls + ' 的外观没换上：' + JSON.stringify(W.heroInfo()) };
      // 手里拿这个职业的起手武器（或者 SHOT 里写的那把；普通品质：没有稀有度光环）
      const C = G.CLASSES[cls], bi = G.BASES.weapon.findIndex((b) => b.type === (sh.gun || C.start.type));
      W.setPlayerGear(sh.bare ? {} : { weapon: { slot: 'weapon', baseIdx: bi, rarity: 0 } });
      W.stop(P.ent, 0);
      // 模拟也要走（G.tick）：收起没拿的武器、弦上的箭、左手的匕首是按模拟时间摆姿势时做的，只走 W.update 会全露在外面
      for (let i = 0; i < 30; i++) { G.tick(1 / 60); W.update(1 / 60); }
      if (sh.clip) {
        W.play(P.ent, sh.clip);
        for (let i = 0; i < sh.fr; i++) { G.tick(1 / 60); W.update(1 / 60); }
      }
      await wait(50);
      // 半身像：从主角的右前方、胸口高度往里看（主角面朝 group 的 +z）
      const g = P.ent.group, yw = g.rotation.y, a = yw + (sh.a === undefined ? 0.42 : sh.a), x = g.position.x, z = g.position.z, y0 = g.position.y;
      const cam = new T.PerspectiveCamera(sh.fov || 22, CW / CH, 0.1, 40);
      cam.position.set(x + Math.sin(a) * 3.1, y0 + 1.62, z + Math.cos(a) * 3.1);
      cam.lookAt(x + Math.cos(a) * (sh.dx || 0), y0 + (sh.ty || 1.42), z - Math.sin(a) * (sh.dx || 0));
      cam.updateMatrixWorld();
      // 只留主角和灯
      const hid = [];
      for (const o of sc.children) if (o !== g && !o.isLight && o.visible) { o.visible = false; hid.push(o); }
      const bg0 = sc.background, fog0 = sc.fog, cc = R.getClearColor(new T.Color()), ca = R.getClearAlpha();
      sc.background = null;
      sc.fog = null;
      // 直接 readPixels 读绘图缓冲（同一个任务里马上读，还没换掉），不经 2D 画布：高画质下角色材质把不透明像素的 alpha 记成 0
      // （injectLit 的 uAOMark，给 AO 认角色用），drawImage 会把这些像素当全透明、颜色读成黑的。透明度只按黑底 / 白底两张的差算，不看 GL 的 alpha
      const gl = R.getContext();
      const grab = (hex) => {
        R.setRenderTarget(null);
        R.setClearColor(hex, 1);
        R.render(sc, cam);
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, raw = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        const img = new ImageData(w, h), row = w * 4;
        for (let y = 0; y < h; y++) img.data.set(raw.subarray((h - 1 - y) * row, (h - y) * row), y * row); // GL 的行从下往上
        return img;
      };
      let B, Wt;
      try {
        B = grab(0x000000);
        Wt = grab(0xffffff);
      } finally {
        for (const o of hid) o.visible = true;
        sc.background = bg0;
        sc.fog = fog0;
        R.setClearColor(cc, ca);
      }
      // 黑底 b、白底 w：透明度 a = 1 − (w − b)，颜色 = b / a
      const n = B.width * B.height, out = new ImageData(B.width, B.height);
      let cov = 0;
      for (let i = 0; i < n; i++) {
        const k = i * 4;
        const d = (Wt.data[k] - B.data[k] + Wt.data[k + 1] - B.data[k + 1] + Wt.data[k + 2] - B.data[k + 2]) / 3;
        const al = Math.max(0, Math.min(255, 255 - d));
        out.data[k + 3] = al;
        if (al > 0) for (let j = 0; j < 3; j++) out.data[k + j] = Math.min(255, Math.round((B.data[k + j] * 255) / al));
        cov += al / 255;
      }
      const big = document.createElement('canvas');
      big.width = B.width;
      big.height = B.height;
      big.getContext('2d').putImageData(out, 0, 0);
      const cv = document.createElement('canvas');
      cv.width = OW;
      cv.height = OH;
      const cx = cv.getContext('2d');
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(big, 0, 0, OW, OH);
      W.setPlayerGear(G.save.equip);
      W.setPlayerClass();
      return { webp: cv.toDataURL('image/webp', Q), png: dbg ? cv.toDataURL('image/png') : null, cov: +(cov / n).toFixed(3), info: { w: B.width, h: B.height } };
    }, [cls, CW, CH, OW, OH, Q, !!dbg, SHOT[cls] || {}]);
    if (res.err) throw new Error(res.err);
    const buf = Buffer.from(res.webp.split(',')[1], 'base64');
    const out = path.join(ROOT, 'assets/ui/portrait-' + cls + '.webp');
    fs.writeFileSync(out, buf);
    console.log(path.relative(ROOT, out), OW + '×' + OH, (buf.length / 1024).toFixed(1) + ' KB', '覆盖 ' + res.cov, res.info.w + '×' + res.info.h);
    if (dbg) {
      fs.mkdirSync(dbg, { recursive: true });
      fs.writeFileSync(path.join(dbg, 'portrait-' + cls + '.png'), Buffer.from(res.png.split(',')[1], 'base64'));
    }
  }
  if (S.errors.length) throw new Error('页面报错：' + S.errors.join(' | '));
} finally {
  await S.close();
}
