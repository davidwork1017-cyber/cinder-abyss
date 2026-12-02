// 小地图像素图标图集的生成器：node tools/mm-atlas/gen.mjs [--preview 预览.png]
// 要开 Chrome（在机器的 Chrome 池里跑：cc-slot pool <名字> shots -- node tools/mm-atlas/gen.mjs）。读 tools/mm-atlas/kinds.json，
// 在游戏页面里用游戏自己的构造函数建出每一种怪 / 首领 / 道具，渲染、缩成像素图标（tools/mm-atlas/page.js），输出：
//   assets/ui/mm-atlas.png        图集（提交进仓库）
//   js/assets/mm-atlas.js         window.CA_MM_ATLAS = { w, h, map, src }（src 是图集的 data URL，file:// 打开也能用）
// map：id → [x, y, w, h, ax, ay]，(ax, ay) 是图标里对准地图上那个点的位置。新的怪 / 首领只要在 kinds.json 里加一项再跑一遍。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const spec = JSON.parse(fs.readFileSync(path.join(root, 'tools/mm-atlas/kinds.json'), 'utf8'));
const PAGE = fs.readFileSync(path.join(root, 'tools/mm-atlas/page.js'), 'utf8');
const args = process.argv.slice(2);
const preview = args.includes('--preview') ? args[args.indexOf('--preview') + 1] : null;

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
  // 首领包（各区首领的模型）先要齐
  await p.evaluate(async () => {
    const packs = Object.keys(G.BOSSES).map((k) => 'boss-' + k).filter((k) => G.assets && G.assets.known && G.assets.known(k));
    if (packs.length) await G.assets.need(packs);
  });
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
fs.mkdirSync(path.join(root, 'assets/ui'), { recursive: true });
fs.writeFileSync(path.join(root, 'assets/ui/mm-atlas.png'), png);
const sha = crypto.createHash('sha256').update(png).digest('hex').slice(0, 16);
const js =
  '// 生成物，别手改：node tools/mm-atlas/gen.mjs（清单 tools/mm-atlas/kinds.json）。小地图的像素图标图集，map：id → [x, y, w, h, ax, ay]\n' +
  'window.CA_MM_ATLAS = ' + JSON.stringify({ w: res.w, h: res.h, sha, map: res.map }) + ';\n' +
  'window.CA_MM_ATLAS.src = "data:image/png;base64,' + png.toString('base64') + '";\n';
fs.writeFileSync(path.join(root, 'js/assets/mm-atlas.js'), js);
console.log('图集 ' + res.w + '×' + res.h + '，' + Object.keys(res.map).length + ' 个图标，PNG ' + png.length + ' 字节，sha ' + sha + '，生成 ' + (res.ms / 1000).toFixed(1) + ' 秒');
for (const n of res.notes) console.log('注意：' + n);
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
