// 烘焙世界地图的底图：node tools/worldmap/bake.mjs [--out assets/ui/worldmap.webp] [--w 1600 --h 1000] [--q 0.8] [--debug 目录]
// 不是手画的，也不是 AI 生成的：每个区域用游戏自己的引擎建一张固定种子的布局，俯拍地形（藏掉角色、怪、粒子，关掉雾，补一盏平光），
// 再按世界地图上区域底的椭圆（G.ui.wmLayout，和 SVG 是同一份位置）拼到一张图上：软边遮罩、区域之间的荒地、沿连线的土路、
// 压暗去饱和（地点、名字、卡片要压得住）、四周渐暗到地图框的底色。同一份代码 + 同一个种子出同一张图。
// 会起 Chrome：必须经由 cc-slot pool 跑，例如
//   cc-slot pool <名字> shots -- node tools/worldmap/bake.mjs
import path from 'node:path';
import fs from 'node:fs';
import { open, arg, ROOT } from '../story/common.mjs';

const out = path.resolve(arg('out', path.join(ROOT, 'assets/ui/worldmap.webp')));
const OW = +arg('w', 1600), OH = +arg('h', 1000), Q = +arg('q', 0.8);
const dbg = arg('debug', '');
const CAP = 1024; // 每个区域俯拍的边长（像素）

const S = await open({ width: CAP, height: CAP, quality: 'high', dpr: 1 });
try {
  await S.hud(false);
  const zones = await S.ev(() => G.ZONES.map((z) => z.id));
  // 每个区域贴片的宽高比（区域底的椭圆在 OW×OH 的图上）：俯拍框一样的比例，框住地形最满的那一块
  const asp = await S.ev(([OW, OH]) => Object.fromEntries(G.ui.wmLayout().regions.map((R) => [R.id, (R.rx * OW) / (R.ry * OH)])), [OW, OH]);
  asp.pin = (0.085 * OW) / (0.12 * OH);
  const caps = {};
  // 每个区域（+ 余烛殿）俯拍一张：布局种子固定，镜头正上方往下看（窄视角近似正交），框住整个区域
  for (let i = 0; i <= zones.length; i++) {
    const id = i < zones.length ? zones[i] : 'pin';
    const r = await S.ev(async ([i, id, CAP, aspect]) => {
      const St = G.state, P = G.player, W = G.world, T = THREE;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      if (id === 'pin') G.enterPinnacle(1);
      else { G.debug.zoneSeed(7); G.enterZone(i, 0); G.debug.zoneSeed(null); }
      for (let k = 0; k < 160 && W.assetsPending(); k++) await wait(500);
      const b = St.zone.bounds || {};
      const x0 = b.minX ?? b.x0 ?? b[0] ?? -50, x1 = b.maxX ?? b.x1 ?? b[2] ?? 50, z0 = b.minZ ?? b.z0 ?? b[1] ?? -50, z1 = b.maxZ ?? b.z1 ?? b[3] ?? 50;
      // 框：宽 SW 米、高 SW / aspect；在区域里按 6 米一格挪，取能走的地面最多的位置（俯拍出来是满满的地形，不是一张带黑底的平面图）
      const SW = id === 'pin' ? 60 : 92, SH = SW / aspect;
      let cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, best = -1;
      for (let x = x0 + SW / 2; x <= x1 - SW / 2 + 0.1; x += 6) for (let z = z0 + SH / 2; z <= z1 - SH / 2 + 0.1; z += 6) {
        let n = 0;
        for (let a = 0; a < 16; a++) for (let b = 0; b < 8; b++) if (W.walkable(x - SW / 2 + ((a + 0.5) * SW) / 16, z - SH / 2 + ((b + 0.5) * SH) / 8, 0)) n++;
        const f = n / 128 - Math.hypot(x - (x0 + x1) / 2, z - (z0 + z1) / 2) * 0.0005;
        if (f > best) (best = f), (cx = x), (cz = z);
      }
      // 灰烬荒原：框住熔岩河的过河点（熔岩不能走，只按能走的地面挑会躲开它；这一区要看得到熔岩的裂缝）
      const prefer = { ash: ['ford', 'bridge', 'ruin'] }[id];
      const pf = prefer && (St.zone.feats || []).filter((f) => prefer.includes(f.kind)).sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))[0];
      if (pf) (cx = pf.x), (cz = pf.z);
      // 主角挪到区域中间（远处的实例按镜头焦点剔除），镜头跟过去一次
      TT.tp(cx, cz);
      W.update(0);
      const hid = [];
      const hide = (o) => { if (o && o.visible) { o.visible = false; hid.push(o); } };
      const keep = new Set();
      for (const e of [P].concat(St.enemies, St.minions || [])) if (e && e.ent) for (const k of ['root', 'mesh', 'group']) if (e.ent[k]) keep.add(e.ent[k]);
      for (const o of keep) hide(o);
      if (P.ent && P.ent.isObject3D) hide(P.ent);
      W.scene.traverse((o) => { if (o.isPoints || o.isSprite) hide(o); });
      const fog = W.scene.fog, fn = fog && fog.near, ff = fog && fog.far;
      if (fog) { fog.near = 1e5; fog.far = 2e5; }
      const hemi = new T.HemisphereLight(0xfff4e6, 0x403028, 1.7), sun = new T.DirectionalLight(0xffffff, 1.3);
      sun.position.set(cx - 60, 100, cz + 40); sun.target.position.set(cx, 0, cz);
      W.scene.add(hemi, sun, sun.target);
      const cam = W.camera, p0 = cam.position.clone(), q0 = cam.quaternion.clone(), fov0 = cam.fov, far0 = cam.far, near0 = cam.near;
      const H = 600, span = SW;
      cam.position.set(cx, H, cz + 0.001); cam.up.set(0, 0, -1); cam.lookAt(cx, 0, cz);
      cam.fov = (2 * Math.atan(span / 2 / H) * 180) / Math.PI; cam.near = 10; cam.far = 3000;
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      if (W.debugTime) W.debugTime(10);
      W.render();
      const cv = W.renderer.domElement, c2 = document.createElement('canvas');
      c2.width = CAP; c2.height = CAP;
      c2.getContext('2d').drawImage(cv, 0, 0, cv.width, cv.height, 0, 0, CAP, CAP);
      (window.__wmCaps = window.__wmCaps || {})[id] = c2;
      cam.up.set(0, 1, 0); cam.position.copy(p0); cam.quaternion.copy(q0); cam.fov = fov0; cam.far = far0; cam.near = near0; cam.updateProjectionMatrix();
      W.scene.remove(hemi, sun, sun.target);
      if (fog) { fog.near = fn; fog.far = ff; }
      for (const o of hid) o.visible = true;
      return { id, span: Math.round(span), at: [Math.round(cx), Math.round(cz)], fill: +best.toFixed(2) };
    }, [i, id, CAP, asp[id]]);
    caps[id] = r;
    console.log('拍好', JSON.stringify(r));
  }

  // 拼图：全在页面里的 2D canvas 上做（固定种子的小随机数，不用 Math.random）
  const res = await S.ev(([OW, OH, Q, dbg]) => {
    const L = G.ui.wmLayout(), caps = window.__wmCaps;
    let h = 0x5eed1234;
    const rnd = () => { h = (h + 0x6d2b79f5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const cv = document.createElement('canvas');
    cv.width = OW; cv.height = OH;
    const x = cv.getContext('2d');
    const PX = (p) => [(p[0] / 100) * OW, (p[1] / 100) * OH];
    // 底色：和地图框 CSS 的底一样
    const bg = x.createRadialGradient(OW * 0.45, OH * 0.4, 0, OW * 0.45, OH * 0.4, Math.max(OW, OH) * 0.75);
    bg.addColorStop(0, '#2a201c'); bg.addColorStop(1, '#120d0c');
    x.fillStyle = bg; x.fillRect(0, 0, OW, OH);
    // 软边贴片：把一张俯拍按 cover 铺进椭圆框，用径向渐变当遮罩（中间实、往外淡掉）
    const patch = (src, cx, cy, rx, ry, alpha, inner, filter) => {
      const w = Math.ceil(rx * 2), hh = Math.ceil(ry * 2), t = document.createElement('canvas');
      t.width = w; t.height = hh;
      const g = t.getContext('2d');
      const s = Math.max(w / src.width, hh / src.height), sw = w / s, sh = hh / s;
      if (filter) g.filter = filter;
      g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, w, hh);
      g.filter = 'none';
      g.globalCompositeOperation = 'destination-in';
      g.save(); g.translate(w / 2, hh / 2); g.scale(1, hh / w);
      const m = g.createRadialGradient(0, 0, 0, 0, 0, w / 2);
      m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(inner, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = m; g.fillRect(-w / 2, -w / 2, w, w);
      g.restore();
      x.globalAlpha = alpha;
      x.drawImage(t, cx - w / 2, cy - hh / 2);
      x.globalAlpha = 1;
    };
    // 区域之间的荒地：两边区域的地形压暗去饱和，大一圈、很淡地铺开
    for (const R of L.regions) {
      const c = caps[R.id]; if (!c) continue;
      const [cx, cy] = PX([R.cx, R.cy]);
      patch(c, cx, cy, (R.rx / 100) * OW * 2.1, (R.ry / 100) * OH * 2.1, 0.4, 0.25, 'saturate(0.35) brightness(0.55)');
    }
    // 区域本身：椭圆大 1.3 倍，边缘软
    for (const R of L.regions) {
      const c = caps[R.id]; if (!c) continue;
      const [cx, cy] = PX([R.cx, R.cy]);
      patch(c, cx, cy, (R.rx / 100) * OW * 1.3, (R.ry / 100) * OH * 1.3, 1, 0.55, 'none');
    }
    if (caps.pin) { const [cx, cy] = PX(L.pin); patch(caps.pin, cx, cy, OW * 0.085, OH * 0.12, 1, 0.5, 'none'); }
    // 土路：沿世界地图的连线（上一区最后一片 → 下一区第 1 片，区里一片接一片），几道抖动的淡土色描边 + 碎石点
    const line = [];
    for (const R of L.regions) for (const p of R.all) line.push(PX(p));
    line.push(PX(L.pin));
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (let pass = 0; pass < 4; pass++) {
      x.beginPath();
      for (let k = 0; k < line.length - 1; k++) {
        const [ax, ay] = line[k], [bx, by] = line[k + 1], n = 12;
        for (let j = 0; j <= n; j++) {
          const t = j / n, px = ax + (bx - ax) * t + (rnd() - 0.5) * 5, py = ay + (by - ay) * t + (rnd() - 0.5) * 5;
          if (k === 0 && j === 0) x.moveTo(px, py); else x.lineTo(px, py);
        }
      }
      x.strokeStyle = pass < 2 ? 'rgba(20,14,10,0.35)' : 'rgba(150,124,92,0.28)';
      x.lineWidth = pass < 2 ? 22 - pass * 4 : 10 - (pass - 2) * 4;
      x.stroke();
    }
    for (let k = 0; k < line.length - 1; k++) {
      const [ax, ay] = line[k], [bx, by] = line[k + 1], d = Math.hypot(bx - ax, by - ay);
      for (let j = 0; j < d / 9; j++) {
        const t = rnd(), px = ax + (bx - ax) * t + (rnd() - 0.5) * 26, py = ay + (by - ay) * t + (rnd() - 0.5) * 26;
        x.fillStyle = 'rgba(' + (90 + rnd() * 40 | 0) + ',' + (78 + rnd() * 30 | 0) + ',' + (62 + rnd() * 20 | 0) + ',0.5)';
        x.fillRect(px, py, 1.5 + rnd() * 2.5, 1.5 + rnd() * 2);
      }
    }
    // 调值：去饱和 40%，亮度压到地点 / 名字之下（亮部按柔和的肩部压，熔岩的高光不抢地点）
    const im = x.getImageData(0, 0, OW, OH), d = im.data;
    const lin = (v) => v / 255;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      let r = lin(d[i]), g = lin(d[i + 1]), b = lin(d[i + 2]);
      const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = Y + (r - Y) * 0.6; g = Y + (g - Y) * 0.6; b = Y + (b - Y) * 0.6;
      const k = 0.85, sh = (v) => { v *= k; return v > 0.42 ? 0.42 + (v - 0.42) * 0.3 : v; };
      r = sh(r); g = sh(g); b = sh(b);
      d[i] = Math.max(0, Math.min(255, Math.round(r * 255))); d[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255))); d[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    x.putImageData(im, 0, 0);
    // 四周渐暗到地图框的底色
    const v = x.createRadialGradient(OW / 2, OH / 2, Math.min(OW, OH) * 0.38, OW / 2, OH / 2, Math.hypot(OW, OH) * 0.55);
    v.addColorStop(0, 'rgba(18,13,12,0)'); v.addColorStop(1, 'rgba(18,13,12,1)');
    x.fillStyle = v; x.fillRect(0, 0, OW, OH);
    const webp = cv.toDataURL('image/webp', Q);
    const caps2 = dbg ? Object.fromEntries(Object.entries(caps).map(([k, c]) => [k, c.toDataURL('image/png')])) : null;
    return { webp, mean: sum / (OW * OH), caps: caps2 };
  }, [OW, OH, Q, dbg]);
  const buf = Buffer.from(res.webp.split(',')[1], 'base64');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  console.log('写好', path.relative(ROOT, out), buf.length, '字节', OW + '×' + OH, '平均亮度', res.mean.toFixed(3));
  if (dbg) {
    fs.mkdirSync(dbg, { recursive: true });
    for (const [k, u] of Object.entries(res.caps)) fs.writeFileSync(path.join(dbg, 'cap-' + k + '.png'), Buffer.from(u.split(',')[1], 'base64'));
  }
  if (S.errors && S.errors.length) console.log('页面报错', S.errors.slice(0, 5).join('\n'));
} finally {
  await S.close();
}
