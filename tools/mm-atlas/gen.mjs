// 小地图像素图标图集的生成器：node tools/mm-atlas/gen.mjs [--preview 预览.png] [--check] [--kinds 另一份清单.json]
// 要开 Chrome（在机器的 Chrome 池里跑：cc-slot pool <名字> shots -- node tools/mm-atlas/gen.mjs）。读 tools/mm-atlas/kinds.json，
// 在游戏页面里用游戏自己的构造函数建出每一种怪 / 首领 / 道具，渲染、缩成像素图标（tools/mm-atlas/page.js），输出：
//   assets/ui/mm-atlas.png        图集（提交进仓库）
//   js/assets/mm-atlas.js         window.CA_MM_ATLAS = { w, h, map, src }（src 是图集的 data URL，file:// 打开也能用）
// map：id → [x, y, w, h, ax, ay]，(ax, ay) 是图标里对准地图上那个点的位置。新的怪 / 首领只要在 kinds.json 里加一项再跑一遍。
// 确定性：同一棵树（同一台机器上的同一个 Chrome）连跑几次，png 和 js 逐字节相同，加一项只多出新图标、旧图标一个像素不动
//   （做法见 tools/mm-atlas/README.md）。--check：生成到临时目录，和仓库里的两个文件比 sha1，不一样就列出哪些图标变了、退出码 1，
//   仓库里的文件不动。要 Chrome，所以不进 npm test；改了 page.js / kinds.json 或合并了别的分支以后跑一次。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args0 = process.argv.slice(2);
// --kinds 文件：换一份清单（试加 / 试删一项时用，配 --check 看旧图标动没动）
const KINDS = fs.readFileSync(args0.includes('--kinds') ? path.resolve(args0[args0.indexOf('--kinds') + 1]) : path.join(root, 'tools/mm-atlas/kinds.json'));
const spec = JSON.parse(KINDS.toString('utf8'));
const PAGE_BUF = fs.readFileSync(path.join(root, 'tools/mm-atlas/page.js'));
const PAGE = PAGE_BUF.toString('utf8');
const args = process.argv.slice(2);
const preview = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : null;
const check = args.includes('--check');
const PNG_PATH = 'assets/ui/mm-atlas.png', JS_PATH = 'js/assets/mm-atlas.js';
const out = check ? fs.mkdtempSync(path.join(os.tmpdir(), 'mm-atlas-check-')) : root;
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
// 输入指纹：清单 + 页面脚本。写进 mm-atlas.js 的 in，tools/check-art.mjs 不开 Chrome 也能查出「改了清单 / page.js（或合并了两边的清单）却没重新生成」
const inHash = sha1(Buffer.concat([KINDS, PAGE_BUF])).slice(0, 16);

const { launchChrome, GAME_URL } = await import(path.join(root, 'test/harness.mjs'));
const browser = await launchChrome(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio']);
const errs = [];
let res;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { window.__skipTitle = true; });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(GAME_URL);
  await p.waitForFunction(() => window.G && G.state && G.state.zone && G.player && G.world && G.world.renderer && G.ui, null, { timeout: 180000 });
  await p.evaluate(() => { G.ui.close(); G.debug.god(true); G.debug.hold(true); });
  // 首领包（各区首领的模型）和所有按需加载的怪 / 小首领 / npc 包（mob-*，如拾烬客、小首领自己的外观）先要齐：
  // 按需包没到时 makeMob 先借别的骨架，到了再换，图标就看包和渲染谁先到（拾烬客的图标时新时旧）。资源索引里的 mob-* 一个不漏，
  // 再按包名走一遍 W.mobNeed（键 = 包名去掉 mob-），让它记下包已要过
  const lazy = await p.evaluate(async () => {
    const known = (k) => G.assets && G.assets.known && G.assets.known(k);
    const mobs = Object.keys((window.CA_ASSET_INDEX && CA_ASSET_INDEX.packs) || {}).filter((k) => /^mob-/.test(k) && known(k));
    const packs = Object.keys(G.BOSSES).map((k) => 'boss-' + k).filter(known).concat(mobs);
    const ok = packs.length ? await G.assets.need(packs) : true;
    if (G.world.mobNeed && mobs.length) await G.world.mobNeed(mobs.map((k) => k.slice(4)));
    return { packs: packs.length, mobs: mobs.length, ok };
  });
  if (!lazy.ok) throw new Error('mm-atlas：模型包没加载齐 ' + JSON.stringify(lazy));
  await p.addScriptTag({ content: PAGE });
  const t0 = Date.now();
  res = await p.evaluate((s) => window.__mmAtlas(s), spec);
  res.ms = Date.now() - t0;
} finally {
  await browser.close();
}
if (errs.length) {
  console.error('页面报错：\n' + errs.join('\n'));
  process.exit(1);
}
const png = Buffer.from(res.png.split(',')[1], 'base64');
const sha = crypto.createHash('sha256').update(png).digest('hex').slice(0, 16);
const js =
  '// 生成物，别手改：node tools/mm-atlas/gen.mjs（清单 tools/mm-atlas/kinds.json）。小地图的像素图标图集，map：id → [x, y, w, h, ax, ay]\n' +
  'window.CA_MM_ATLAS = ' + JSON.stringify({ w: res.w, h: res.h, sha, in: inHash, map: res.map }) + ';\n' +
  'window.CA_MM_ATLAS.src = "data:image/png;base64,' + png.toString('base64') + '";\n';
fs.mkdirSync(path.join(out, 'assets/ui'), { recursive: true });
fs.mkdirSync(path.join(out, 'js/assets'), { recursive: true });
fs.writeFileSync(path.join(out, PNG_PATH), png);
fs.writeFileSync(path.join(out, JS_PATH), js);
console.log('图集 ' + res.w + '×' + res.h + '，' + Object.keys(res.map).length + ' 个图标，PNG ' + png.length + ' 字节，sha ' + sha + '，生成 ' + (res.ms / 1000).toFixed(1) + ' 秒');
console.log('sha1 png ' + sha1(png) + ' js ' + sha1(js) + (check ? '（生成在 ' + out + '）' : ''));
for (const n of res.notes) console.log('注意：' + n);
let checkFail = false;
if (check) {
  const old = {};
  for (const f of [PNG_PATH, JS_PATH]) old[f] = fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f)) : null;
  const same = old[PNG_PATH] && old[JS_PATH] && sha1(old[PNG_PATH]) === sha1(png) && sha1(old[JS_PATH]) === sha1(js);
  if (same) console.log('--check：一致（png、js 都和仓库里的逐字节相同）');
  else {
    checkFail = true;
    console.log('--check：不一致。仓库里 png ' + (old[PNG_PATH] ? sha1(old[PNG_PATH]) : '（没有）') + ' js ' + (old[JS_PATH] ? sha1(old[JS_PATH]) : '（没有）'));
    for (const l of iconDiff(old[PNG_PATH], old[JS_PATH], png, res.map)) console.log('  ' + l);
  }
}
if (preview) {
  // 6 倍预览（最近邻放大，深色底）：页面里画省得引第三方库
  const b2 = await launchChrome(['--mute-audio']);
  try {
    const p = await b2.newPage();
    const url = await p.evaluate(async (src) => {
      const im = new Image();
      im.src = src;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = im.width * 6;
      c.height = im.height * 6;
      const g = c.getContext('2d');
      g.fillStyle = '#3c3632';
      g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingEnabled = false;
      g.drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    }, res.png);
    fs.writeFileSync(preview, Buffer.from(url.split(',')[1], 'base64'));
  } finally {
    await b2.close();
  }
}
if (checkFail) process.exit(1);

// 解一张 8 位、不隔行的 PNG（Chrome canvas 出的就是这种），返回 { w, h, px: RGBA }；--check 逐图标比较用
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      w = d.readUInt32BE(0);
      h = d.readUInt32BE(4);
      ct = d[9];
      if (d[8] !== 8 || d[12] !== 0 || (ct !== 6 && ct !== 2)) throw new Error('只解 8 位 RGB / RGBA、不隔行的 PNG');
    } else if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), st = w * bpp, cur = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], src = raw.subarray(y * (st + 1) + 1, (y + 1) * (st + 1)), o = y * st;
    for (let i = 0; i < st; i++) {
      const a = i >= bpp ? cur[o + i - bpp] : 0, b = y ? cur[o - st + i] : 0, c = i >= bpp && y ? cur[o - st + i - bpp] : 0;
      let v = src[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[o + i] = v & 255;
    }
  }
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let k = 0; k < 3; k++) px[i * 4 + k] = cur[i * bpp + k];
    px[i * 4 + 3] = bpp === 4 ? cur[i * 4 + 3] : 255;
  }
  return { w, h, px };
}
// 新旧两张图集逐图标比较：位置 / 尺寸变了的、像素变了的（不透明像素里有几个不同）、新加的、没了的
function iconDiff(oldPng, oldJs, newPng, newMap) {
  if (!oldPng || !oldJs) return ['仓库里没有旧图集，全部算新加'];
  const m = oldJs.toString('utf8').match(/window\.CA_MM_ATLAS = (\{.*\});/);
  if (!m) return ['旧的 mm-atlas.js 读不出 map'];
  const oldMap = JSON.parse(m[1]).map, A = decodePng(oldPng), B = decodePng(newPng), lines = [];
  let changed = 0;
  for (const id of Object.keys(newMap).sort()) {
    const o = oldMap[id], n = newMap[id];
    if (!o) {
      lines.push('新加 ' + id);
      continue;
    }
    if (o[2] !== n[2] || o[3] !== n[3] || o[4] !== n[4] || o[5] !== n[5]) {
      lines.push('尺寸 / 锚点变了 ' + id + '：' + o.slice(2).join(',') + ' → ' + n.slice(2).join(','));
      changed++;
      continue;
    }
    let diff = 0, opq = 0;
    for (let y = 0; y < n[3]; y++)
      for (let x = 0; x < n[2]; x++) {
        const ia = ((o[1] + y) * A.w + o[0] + x) * 4, ib = ((n[1] + y) * B.w + n[0] + x) * 4;
        if (A.px[ia + 3] || B.px[ib + 3]) opq++;
        if (A.px.compare(B.px, ib, ib + 4, ia, ia + 4) !== 0) diff++;
      }
    if (diff) {
      lines.push('像素变了 ' + id + '：' + diff + ' / ' + opq + '（' + ((100 * diff) / Math.max(1, opq)).toFixed(1) + '%）');
      changed++;
    }
  }
  for (const id of Object.keys(oldMap).sort()) if (!newMap[id]) lines.push('没了 ' + id);
  lines.push(changed + ' 个旧图标变了' + (Object.keys(oldMap).some((id) => newMap[id] && (oldMap[id][0] !== newMap[id][0] || oldMap[id][1] !== newMap[id][1])) ? '（排版位置也有挪动，只是 map 里的坐标，不算变）' : ''));
  return lines;
}
