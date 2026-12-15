// 自产素材检查（只用 Node，不需要 Blender）：assets/ca/manifest.json 里的每个 GLB 都要符合 docs/art-style.md 的规矩。
//   node tools/check-art.mjs        → 逐件打印，有问题以非 0 退出（每条问题都带件的 id）
// npm test 的第一步也会调用 checkArt()（test/smoke.mjs）；贴图的检查在 tools/check-textures.mjs（tex-t2），命令行和 test:func 的下一步都会跑。预算在 art/budgets.json，骨骼名表在 art/rig.json。
// 查的项目：文件在、和清单的 sha256 一致（防止改了生成器忘了提交生成物 / 清单）；三角形数在类别预算内；材质 / 贴图数；
// 只用共享调色板图集；高度在类别的合理范围（抓单位错）；原点在底面中心；没有未应用的节点变换；命名；必备的顶点属性；
// 带蒙皮的件骨骼名都在标准骨架表里（占位：表还是空的）；清单里的尺寸和 GLB 实测一致；打包进游戏的件确实在对应的包里。
// 首领（boss）：id = ca/boss_<kind>、文件 assets/ca/boss/<kind>.glb；骨骼和 art/rig.json 的 boss.kinds.<kind> 是同一组（导出器按层级排顺序）、不超过 40 根；
// 每个顶点最多 4 根骨骼、权重和为 1；每段动作带参数（extras 的 dur）；js/assets/boss-<kind>.js 里的就是从这份 GLB 打出来的（重新打包逐字节相同）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readGlb, stats, isIdentity, bakedMean, bakeGeo, packAi, packFc, packBoss, bossEntry, accessor, bossRows } from './glb.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

// JPEG 的宽高（SOF 段）；不是 JPEG 返回 null
function jpegSize(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + len;
  }
  return null;
}

// AI 生成的件（gen='ai'，ai3d-pilot）：来源记录 assets/ai/<slug>/provenance.json 齐全（提示词、种子、组件和许可证、源文件 sha256、处理参数）、
// 和清单记的源文件 sha256 一致；仓库里不放概念图、不写机器路径 / 用户名；albedo 外观的贴图登记在 tools/asset-sources.json（ai 类）、文件在、边长不超预算
const PRIVATE = [/[A-Za-z]:\\/, /\/home\//, /\/Users\//, /\\Users\\/, /@[a-z0-9-]+\.[a-z]{2,}/i];
function checkAi(a, bad) {
  const id = a.id, budgets = rd('art/budgets.json'), cat = budgets.categories[a.category] || {};
  const pf = a.source.provenance && path.join(root, a.source.provenance);
  if (!pf || !fs.existsSync(pf)) return bad(id, 'AI 件缺来源记录 ' + (a.source.provenance || '(清单没写 provenance)'));
  const txt = fs.readFileSync(pf, 'utf8');
  let P;
  try {
    P = JSON.parse(txt);
  } catch (e) {
    return bad(id, a.source.provenance + ' 不是合法 JSON');
  }
  const need = [['source.sha256', P.source && P.source.sha256], ['generation.prompt', P.generation && P.generation.prompt], ['generation.seed', P.generation && P.generation.seed], ['processing', P.processing], ['licence_audit', P.licence_audit]];
  for (const [k, v] of need) if (v === undefined || v === null || v === '') bad(id, a.source.provenance + ' 缺 ' + k);
  if (!Array.isArray(P.components) || !P.components.length || P.components.some((c) => !c.name || !c.licence || !c.rev)) bad(id, a.source.provenance + '：components 要列出每个组件的名字、版本、许可证');
  if (!/^[0-9a-f]{64}$/.test((P.source && P.source.sha256) || '')) bad(id, a.source.provenance + '：source.sha256 不是 64 位十六进制');
  else if (P.source.sha256 !== a.source.sourceSha256) bad(id, '清单记的源文件 sha256 和 ' + a.source.provenance + ' 不一致（重新 npm run build:art）');
  for (const re of PRIVATE) if (re.test(txt)) bad(id, a.source.provenance + ' 里有机器路径 / 用户名 / 邮箱一类的个人信息（' + re + '）');
  const dir = path.dirname(pf);
  for (const f of fs.readdirSync(dir, { recursive: true })) if (/concept|\.png$/i.test(String(f))) bad(id, 'assets/ai/ 下不放概念图 / PNG：' + f);
  if (a.mode === 'albedo') {
    const src = rd('tools/asset-sources.json'), t = src.textures[a.tex];
    if (!t) return bad(id, '反照率贴图 ' + a.tex + ' 不在 tools/asset-sources.json 的 textures 里');
    if (t.class !== 'ai' || JSON.stringify(t.kinds) !== '["albedo"]') bad(id, '贴图 ' + a.tex + ' 应为 ai 类、只有 albedo 一张');
    if (!Object.values(src.packs).some((p) => (p.textures || []).includes(a.tex))) bad(id, '贴图 ' + a.tex + ' 没有打进任何包');
    const f = path.join(root, 'assets', t.src, a.tex, 'albedo.jpg');
    if (!fs.existsSync(f)) bad(id, '缺反照率贴图 ' + path.relative(root, f));
    else {
      const b = fs.readFileSync(f), w = b[0] === 0xff ? jpegWidth(b) : 0;
      if (!(w > 0 && w <= (cat.texPx || 512))) bad(id, '反照率贴图边长 ' + w + '，上限 ' + (cat.texPx || 512));
    }
  }
}
// ai3d-skills：AI 技能件（js/assets/skill-pieces.js，art/ai/pieces.py 生成）：每件的三角形数在 art/budgets.json 的 pieces 预算内，
// 形状批里的件不超过槽位（slot），雷桩两段合计不超过 pylonTotal；逐面数组和面数对得上、数都是有限数、色阶在 0–1；
// 每件都能对上 art/ai/pieces.json 列的来源记录（字段齐全、没有个人信息、目录里不放 PNG / 概念图），清单里的件和来源记录的输出一一对应
const BIG_PIECES = ['bigLegs', 'bigBase', 'bigRim', 'bigHouse', 'bigFin', 'bigTrim', 'bigCoil', 'bigBarrel', 'bigMuzzle', 'bigGlow']; // 枪械超载的巨型炮台
const SHAPE_PIECES = ['crystal', 'icicle', 'ichip', 'cluster', 'pylon', 'pylonBase', 'turret', 'turretHead', 'turretLens', 'turretBarrel', 'fissure', 'fissureEnd', 'slab', 'slabLava', 'lchunk', 'lchunkLava', ...BIG_PIECES];
function checkPieces(bad) {
  const B = rd('art/budgets.json').pieces || {};
  const f = path.join(root, 'js/assets/skill-pieces.js');
  if (!fs.existsSync(f)) return bad('skill-pieces', '缺 js/assets/skill-pieces.js');
  const t = fs.readFileSync(f, 'utf8');
  let D;
  try {
    D = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  } catch (e) {
    return bad('skill-pieces', 'js/assets/skill-pieces.js 解析不了：' + e.message);
  }
  const want = {};
  for (const pr of rd('art/ai/pieces.json').provenance) {
    const pf = path.join(root, pr);
    if (!fs.existsSync(pf)) {
      bad('skill-pieces', '缺来源记录 ' + pr);
      continue;
    }
    const txt = fs.readFileSync(pf, 'utf8'), P = JSON.parse(txt);
    const need = [['source.sha256', P.source && P.source.sha256], ['generation.prompt', P.generation && P.generation.prompt], ['generation.seed', P.generation && P.generation.seed], ['processing.outputs', P.processing && P.processing.outputs], ['licence_audit', P.licence_audit]];
    for (const [k, v] of need) if (v === undefined || v === null || v === '') bad(P.id || pr, pr + ' 缺 ' + k);
    if (!Array.isArray(P.components) || !P.components.length || P.components.some((c) => !c.name || !c.licence || !c.rev)) bad(P.id || pr, pr + '：components 要列出每个组件的名字、版本、许可证');
    for (const re of PRIVATE) if (re.test(txt)) bad(P.id || pr, pr + ' 里有机器路径 / 用户名 / 邮箱一类的个人信息（' + re + '）');
    for (const g of fs.readdirSync(path.dirname(pf), { recursive: true })) if (/concept|\.png$|\.glb$/i.test(String(g))) bad(P.id || pr, 'assets/ai/ 下不放概念图 / PNG / 源 GLB：' + g);
    for (const o of (P.processing && P.processing.outputs) || []) {
      want[o.key] = P.id;
      if (o.split) want[o.split.below] = P.id;
      if (o.presplit && o.presplit.key) want[o.presplit.key] = P.id;
      if (o.presplit && o.presplit.upper_key) want[o.presplit.upper_key] = P.id;
      if (o.presplit && o.presplit.parts) for (const r of o.presplit.parts) if (r.key) want[r.key] = P.id;
    }
  }
  for (const k of Object.keys(want)) if (!D[k]) bad('skill-pieces', '来源记录里的输出 ' + k + ' 不在 js/assets/skill-pieces.js 里（重新跑 art/ai/pieces.py）');
  const tri = {};
  for (const [k, r] of Object.entries(D)) {
    const id = 'piece/' + k;
    if (!want[k]) bad(id, '没有来源记录（art/ai/pieces.json 列的来源记录里没有这个输出）');
    else if (r.src !== want[k]) bad(id, 'src ' + r.src + ' 和来源记录 ' + want[k] + ' 不一致');
    if (!Array.isArray(r.p) || r.p.length % 9 || r.p.some((x) => !Number.isFinite(x))) {
      bad(id, 'p 要是每面 9 个有限数');
      continue;
    }
    const n = r.p.length / 9, per = r.t || r.s || r.c;
    tri[k] = n;
    if (!per || per.length !== (r.c ? n * 3 : n)) bad(id, '逐面数组（t / s / c）的长度和面数 ' + n + ' 对不上');
    else if (per.some((x) => !Number.isFinite(x) || x < 0 || x > (r.s ? 2 : 1))) bad(id, '逐面数组有越界的数');
    if (B[k] === undefined) bad(id, 'art/budgets.json 的 pieces 里没有这一件的预算');
    else if (n > B[k]) bad(id, n + ' 个三角形，超过预算 ' + B[k]);
  }
  for (const k of SHAPE_PIECES) if (tri[k] > (B.slot || 150)) bad('piece/' + k, '形状批的件不能超过槽位 ' + (B.slot || 150) + ' 个三角形（现在 ' + tri[k] + '）');
  if ((tri.pylon || 0) + (tri.pylonBase || 0) > (B.pylonTotal || 150)) bad('piece/pylon', '雷桩两段合计 ' + ((tri.pylon || 0) + (tri.pylonBase || 0)) + ' 个三角形，超过 ' + (B.pylonTotal || 150));
  if ((tri.turret || 0) + (tri.turretHead || 0) + (tri.turretLens || 0) + (tri.turretBarrel || 0) > (B.turretTotal || 400)) bad('piece/turret', '炮台各段合计超过 ' + (B.turretTotal || 400));
  if (D.turret && !(D.turretBarrel && Array.isArray(D.turretBarrel.muzzle) && D.turretBarrel.muzzle.length === 3)) bad('piece/turretBarrel', '缺炮口位置 muzzle（游戏端从这里起射线）');
  const bt = BIG_PIECES.reduce((a, k) => a + (tri[k] || 0), 0);
  if (bt > (B.bigTotal || 1200)) bad('piece/big', '巨型炮台各段合计 ' + bt + ' 个三角形，超过 ' + (B.bigTotal || 1200));
  if (BIG_PIECES.some((k) => D[k]) && !(BIG_PIECES.every((k) => D[k]) && Array.isArray(D.bigMuzzle.muzzle) && D.bigMuzzle.muzzle.length === 3)) bad('piece/big', '巨型炮台的十段要齐，bigMuzzle 要有炮口位置 muzzle');
  return tri;
}
function jpegWidth(buf) {
  let i = 2;
  while (i + 9 < buf.length && buf[i] === 0xff) {
    const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return Math.max(buf.readUInt16BE(i + 5), buf.readUInt16BE(i + 7));
    i += 2 + len;
  }
  return 0;
}

export function checkArt() {
  const budgets = rd('art/budgets.json'), rig = rd('art/rig.json'), man = rd('assets/ca/manifest.json');
  const fails = [], rows = [];
  const bad = (id, msg) => fails.push(id + '：' + msg);
  const palFile = path.join(root, man.palette || 'assets/ca/palette.png');
  const palSha = fs.existsSync(palFile) ? crypto.createHash('sha256').update(fs.readFileSync(palFile)).digest('hex') : null;
  if (!palSha) bad('(清单)', '缺调色板图集 ' + man.palette);
  const ids = new Set();
  // 打包进游戏的件：kit-<区> 包里的 key（直接读生成的包文件，确认上线的就是清单里这一份）
  const packed = {};
  // 首领包：js/assets/boss-<kind>.js 里的 boss.<kind>
  // 减面版（tools/asset-sources.json 里首领包的 lo，ai3d-golem 起）和主模型在同一个包里
  const srcPacks = rd('tools/asset-sources.json').packs || {};
  const bossPackOf = (kind) => {
    const pn = Object.keys(srcPacks).find((n) => srcPacks[n].boss === kind || srcPacks[n].lo === kind) || 'boss-' + kind;
    const f = path.join(root, 'js/assets/' + pn + '.js');
    if (!fs.existsSync(f)) return null;
    const src = fs.readFileSync(f, 'utf8');
    return (JSON.parse(src.slice(src.indexOf('= {') + 2, src.lastIndexOf(';'))).boss || {})[kind] || null;
  };
  const packOf = (zone) => {
    if (packed[zone] !== undefined) return packed[zone];
    const f = path.join(root, 'js/assets/kit-' + zone + '.js');
    if (!fs.existsSync(f)) return (packed[zone] = null);
    const src = fs.readFileSync(f, 'utf8');
    return (packed[zone] = JSON.parse(src.slice(src.indexOf('= {') + 2, src.lastIndexOf(';'))).geo || {}); // 打包时预烘焙的几何体（tools/pack-assets.mjs）
  };
  for (const a of man.assets) {
    const id = a.id || '(无 id)';
    if (ids.has(id)) bad(id, 'id 重复');
    ids.add(id);
    // 命名：ca/<区>_<物件>[_变体]，小写字母 / 数字 / 下划线；文件 = assets/ca/<区>/<id 去掉 ca/>.glb
    const isBoss = a.category === 'boss', kind = isBoss ? id.replace(/^ca\/boss_/, '') : null;
    if (!/^ca\/[a-z]+_[a-z0-9]+(_[a-z0-9]+)*$/.test(id)) bad(id, 'id 不合命名规则 ca/<区>_<物件>[_变体]（小写、下划线）');
    else if (id.slice(3, 3 + a.zone.length + 1) !== a.zone + '_') bad(id, 'id 的区域前缀和 zone 字段（' + a.zone + '）不一致');
    if (isBoss && a.zone !== 'boss') bad(id, '首领的 zone 应为 boss');
    const want = isBoss ? 'assets/ca/boss/' + kind + '.glb' : 'assets/ca/' + a.zone + '/' + id.slice(3) + '.glb';
    if (a.file !== want) bad(id, '文件名应为 ' + want + '，清单里是 ' + a.file);
    const cat = budgets.categories[a.category];
    if (!cat) {
      bad(id, '未知类别 ' + a.category);
      continue;
    }
    const file = path.join(root, a.file);
    if (!fs.existsSync(file)) {
      bad(id, '文件不存在 ' + a.file);
      continue;
    }
    const buf = fs.readFileSync(file);
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    if (sha !== a.sha256) bad(id, 'GLB 和清单的 sha256 不一致（改了生成器没重新 npm run build:art，或者手改了文件）');
    let g, s;
    try {
      g = readGlb(buf);
      s = stats(g);
    } catch (e) {
      bad(id, 'GLB 读不了：' + e.message);
      continue;
    }
    const h = s.max[1] - s.min[1];
    const r = Math.max(-s.min[0], s.max[0], -s.min[2], s.max[2]);
    let lum = NaN;
    try {
      // 自己带反照率贴图的首领：烘焙亮度按调色板算不出来（贴图不解码），表里写「—」
      if (!(cat.albedo && (g.json.materials || []).some((m) => m.name === cat.albedo.material))) lum = bakedMean(g).lum;
    } catch (e) {
      bad(id, '算不出烘焙后的平均颜色：' + e.message);
    }
    rows.push({ id, cat: a.category, tris: s.tris, budget: cat.tris, h, r, mats: s.materials, tex: s.textures, ship: a.ship, lum });
    // 预算（AI 件 lod=lo 按 lodTris）
    const triCap = a.lod === 'lo' && cat.lodTris ? cat.lodTris : cat.tris;
    if (s.tris > triCap) bad(id, '三角形 ' + s.tris + ' 超过 ' + a.category + (a.lod === 'lo' ? ' 低画质档' : '') + ' 预算 ' + triCap);
    if (s.materials > cat.materials) bad(id, '材质 ' + s.materials + ' 个，上限 ' + cat.materials);
    if (s.textures > cat.textures || s.images > cat.textures) bad(id, '贴图 ' + Math.max(s.textures, s.images) + ' 张，上限 ' + cat.textures);
    // 只用共享调色板：材质名固定、图集和 assets/ca/palette.png 同一份字节
    // 例外：AI 布景件的 albedo 外观（ai3d-pilot）材质 ai_albedo、GLB 里不带图（见下面的 checkAi）；
    // 类别里写了 albedo 的首领（ai3d-golem）可以带一张自己的反照率贴图（JPEG、边长不超过 albedo.maxPx、材质名 albedo.material）
    const aiAlbedo = a.source && a.source.gen === 'ai' && a.mode === 'albedo';
    // AI 武器的 fc 外观（ai3d-weapons，art/ai/weapon.py）：材质 ai_fc、GLB 里不带图，颜色全在 COLOR_0（UV 全 0，不采样调色板）
    const aiFc = a.source && a.source.gen === 'ai' && a.mode === 'fc';
    const alb = cat.albedo, ownTex = !!(alb && (g.json.materials || []).some((m) => m.name === alb.material));
    const wantMat = aiAlbedo ? 'ai_albedo' : aiFc ? 'ai_fc' : ownTex ? alb.material : budgets.material;
    for (const m of g.json.materials || []) if (m.name !== wantMat) bad(id, '材质名 ' + m.name + '，应为' + (aiAlbedo ? ' ai_albedo（AI 件的反照率外观）' : aiFc ? ' ai_fc（AI 武器的逐面颜色）' : '共享的 ' + budgets.material + (alb ? ' 或 ' + alb.material : '')));
    if ((aiAlbedo || aiFc) && (g.json.images || []).length) bad(id, 'AI 件的 ' + a.mode + ' 外观 GLB 里不该带图（贴图走 tools/asset-sources.json 的 textures）');
    if (a.source && a.source.gen === 'ai') checkAi(a, bad);
    for (const im of g.json.images || []) {
      const bv = g.json.bufferViews[im.bufferView];
      const bytes = bv ? g.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength) : null;
      if (ownTex) {
        const sz = bytes ? jpegSize(bytes) : null;
        if (!sz) bad(id, '反照率贴图应是 JPEG（' + (im.name || '?') + '）');
        else if (Math.max(sz.w, sz.h) > (/_lo$/.test(id) && alb.lowMaxPx ? alb.lowMaxPx : alb.maxPx)) bad(id, '反照率贴图 ' + sz.w + '×' + sz.h + '，边长上限 ' + (/_lo$/.test(id) && alb.lowMaxPx ? alb.lowMaxPx : alb.maxPx) + (/_lo$/.test(id) ? '（低档减面版）' : ''));
        continue;
      }
      const ih = bytes ? crypto.createHash('sha256').update(bytes).digest('hex') : null;
      if (ih !== palSha) bad(id, '贴图不是共享调色板图集（' + (im.name || im.uri || '?') + '）');
    }
    // 单位 / 尺度：高度在类别的合理范围里（按厘米导出会大 100 倍）
    if (!(h >= cat.h[0] && h <= cat.h[1])) bad(id, '高度 ' + h.toFixed(3) + ' m 不在 ' + a.category + ' 的合理范围 ' + cat.h.join('–') + ' m（单位错了？）');
    // 原点在底面中心：最低点在地面附近（允许根 / 埋入部分到 -15% 高度），原点落在水平包围盒里且靠近中心
    if (cat.origin === 'grip') {
      // 武器（aiweapon）：原点在握把中心，不在底面。原点要落在件的包围盒里（单独成件的前段，比如机炮的枪管束，原点在握把那边，不查）
      if (!a.part || a.part === 'body')
        for (let q = 0; q < 3; q++) if (s.min[q] > 0 || s.max[q] < 0) bad(id, '原点（握把）不在包围盒里：第 ' + q + ' 轴 ' + s.min[q].toFixed(3) + '–' + s.max[q].toFixed(3));
    } else {
      if (s.min[1] > 0.02) bad(id, '最低点 y = ' + s.min[1].toFixed(3) + '，悬空：原点应在底面（y = 0 是地面）');
      if (s.min[1] < -(0.15 * h + 0.05)) bad(id, '最低点 y = ' + s.min[1].toFixed(3) + '，埋得太深（> 15% 高度）：原点不在底面？');
      const ext = Math.max(s.max[0] - s.min[0], s.max[2] - s.min[2]);
      const cx = (s.max[0] + s.min[0]) / 2, cz = (s.max[2] + s.min[2]) / 2;
      if (s.min[0] > 0 || s.max[0] < 0 || s.min[2] > 0 || s.max[2] < 0 || Math.hypot(cx, cz) > 0.35 * ext + 0.05)
        bad(id, '原点不在水平中心附近（包围盒中心 ' + cx.toFixed(2) + ', ' + cz.toFixed(2) + '，宽 ' + ext.toFixed(2) + '）');
    }
    // 没有未应用的变换：只有一个网格节点、本身和父级都是单位矩阵
    if (s.meshNodes.length !== 1) bad(id, '网格节点 ' + s.meshNodes.length + ' 个，应为 1 个');
    for (const n of s.meshNodes) {
      if (!isIdentity(n.world)) bad(id, '节点 ' + n.name + ' 带未应用的变换（位置 / 旋转 / 缩放要应用进顶点）');
      const nm = id.replace('/', '_');
      if (n.name !== nm) bad(id, '节点名 ' + n.name + '，应为 ' + nm);
    }
    // 顶点属性
    for (const k of budgets.requiredAttributes) if (!s.attrs.includes(k) && !(cat.rigged && k === 'COLOR_0')) bad(id, '缺顶点属性 ' + k); // 角色可以不带烘焙的顶点色
    // 首领：骨骼表、骨骼数、权重、动作参数、首领包
    if (isBoss) {
      const want = ((rig.boss || {}).kinds || {})[kind];
      if (!want) bad(id, 'art/rig.json 的 boss.kinds 里没有 ' + kind);
      else if (s.bones.slice().sort().join() !== want.slice().sort().join() || new Set(s.bones).size !== s.bones.length) bad(id, '骨骼和 art/rig.json 的 boss.kinds.' + kind + ' 不一致：' + s.bones.join(','));
      if (s.bones.length > (cat.bones || 40) || s.bones.length > (rig.boss.maxBones || 40)) bad(id, '骨骼 ' + s.bones.length + ' 根，上限 ' + (cat.bones || 40));
      const pat = new RegExp(rig.boss.pattern), hum = new Set(rig.boss.humanoid);
      for (const b of s.bones) if (!hum.has(b) && !pat.test(b)) bad(id, '骨骼名 ' + b + ' 不合首领的命名规则（' + rig.boss.grammar.slice(0, 40) + '…）');
      if (s.bones[0] !== 'pelvis') bad(id, '根骨骼应为 pelvis');
      const pr = g.json.meshes[0].primitives[0];
      if (pr.attributes.WEIGHTS_0 === undefined || pr.attributes.JOINTS_1 !== undefined) bad(id, '权重：要有 WEIGHTS_0，且每个顶点最多 ' + (cat.weights || 4) + ' 根骨骼（不许有 JOINTS_1）');
      else {
        let worst = 0;
        for (const w of accessor(g, pr.attributes.WEIGHTS_0)) worst = Math.max(worst, Math.abs(w[0] + w[1] + w[2] + w[3] - 1));
        if (worst > 2 / 255) bad(id, '有顶点的权重和不是 1（最多差 ' + worst.toFixed(4) + '）');
      }
      const anims = g.json.animations || [];
      for (const an of anims) if (!an.extras || !(an.extras.dur > 0)) bad(id, '动作 ' + an.name + ' 缺参数（extras.dur）');
      for (const need of ['idle', 'walk', 'broken', 'hit', 'death', 'mood']) if (!anims.some((x) => x.name === need)) bad(id, '缺动作 ' + need);
      a.bones = s.bones.length;
      if (a.ship) {
        const e = bossPackOf(kind);
        if (!e) bad(id, '上线的首领不在 js/assets/boss-' + kind + '.js 里（重新跑 node tools/pack-assets.mjs）');
        else if (e.sha !== a.sha256) bad(id, 'js/assets/boss-' + kind + '.js 不是从当前 GLB 打的包（重新打包）');
        else if (JSON.stringify(e) !== JSON.stringify(bossEntry(a.sha256, packBoss(g, bossRows(g))))) bad(id, 'js/assets/boss-' + kind + '.js 里的数组和重新打包的不一致（重新打包）');
      }
    }
    // 骨骼（占位）：带蒙皮的件只能是角色类，骨骼名都要在标准骨架表里（首领按上面 boss 的表查）
    if (s.bones.length && !isBoss) {
      if (!cat.rigged) bad(id, '带蒙皮，但类别 ' + a.category + ' 不是角色类');
      const std = new Set(rig.standard.bones || []);
      if (!std.size) bad(id, '带蒙皮，但标准骨架的骨骼名表（art/rig.json）还是空的');
      else for (const b of s.bones) if (!std.has(b)) bad(id, '骨骼 ' + b + ' 不在标准骨架 ' + rig.standard.name + ' 里');
    } else if (cat.rigged && !s.bones.length) bad(id, '角色类的件没有蒙皮');
    // 清单和实测一致
    if (a.tris !== s.tris) bad(id, '清单 tris ' + a.tris + ' ≠ 实测 ' + s.tris);
    if (Math.abs(a.h - h) > 0.002) bad(id, '清单高度 ' + a.h + ' ≠ 实测 ' + h.toFixed(3));
    if (!a.source || !a.source.script || a.source.seed === undefined) bad(id, '清单缺来源脚本 / 种子');
    // 上线的件确实打进了 kit-<区> 包、且就是这一份（首领见上面的首领包）
    if (a.ship && !isBoss) {
      const pk = packOf(a.zone);
      if (!pk || !pk[id]) bad(id, 'ship 的件不在 js/assets/kit-' + a.zone + '.js 里（重新跑 node tools/pack-assets.mjs）');
      else {
        // 包里是从这份 GLB 预烘焙的几何体：sha 和清单一致，重新烘焙一遍逐字节相同
        const e = pk[id], b64 = (f) => (f ? Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString('base64') : undefined);
        if (e.sha !== a.sha256) bad(id, 'js/assets/kit-' + a.zone + '.js 里的这件不是从当前 GLB 烘焙的（重新打包）');
        else if (aiAlbedo) {
          // AI 件的紧凑包（packAi）：重新打一遍逐字节相同、贴图 id 和清单一致
          const q = packAi(g);
          if (e.n !== q.n || e.p !== b64(q.p) || e.u !== b64(q.u) || e.c !== b64(q.c) || e.i !== b64(q.i) || e.t !== a.tex) bad(id, 'js/assets/kit-' + a.zone + '.js 里的 AI 件和重新打包的不一致（重新打包）');
        } else if (aiFc) {
          // AI 武器的紧凑包（packFc）：重新打一遍逐字节相同
          const q = packFc(g);
          if (e.n !== q.n || JSON.stringify(e.q) !== JSON.stringify(q.q) || e.p !== b64(q.p) || e.c !== b64(q.c) || e.g !== (q.g ? b64(q.g) : undefined) || e.i !== b64(q.i) || e.fc !== 2) bad(id, 'js/assets/kit-' + a.zone + '.js 里的 AI 武器和重新打包的不一致（重新打包）');
        } else {
          const b = bakeGeo(g);
          if (e.n !== b.count || e.p !== b64(b.pos) || e.nn !== b64(b.nor) || e.c !== b64(b.col) || e.g !== b64(b.glow) || e.u !== undefined || e.t !== undefined) bad(id, 'js/assets/kit-' + a.zone + '.js 里的几何体和重新烘焙的不一致（重新打包）');
        }
      }
    }
  }
  checkAiHero(budgets, bad);
  checkAiHeroClass(budgets, bad);
  checkAiSplash(bad);
  checkAiEnemies(budgets, bad);
  checkAiMobs(budgets, bad);
  checkPieces(bad);
  checkMmAtlas(bad);
  checkMiniBase(bad);
  checkUiPx(bad);
  checkRepoPrivacy(bad);
  return { fails, rows, count: man.assets.length };
}

// 小地图像素图标（minimap-v2）：js/assets/mm-atlas.js 里的图就是 assets/ui/mm-atlas.png（逐字节、sha 对得上）、尺寸和 map 一致；
// js/data.js 里的每种怪（G.MOBS）、每个首领（G.BOSSES）都在 tools/mm-atlas/kinds.json 里、图集里有对应的图标（新怪忘了重新生成会在这里报）
export function checkMmAtlas(bad) {
  const id = '(小地图图集)', pf = path.join(root, 'assets/ui/mm-atlas.png'), jf = path.join(root, 'js/assets/mm-atlas.js');
  if (!fs.existsSync(pf) || !fs.existsSync(jf)) return bad(id, '缺 assets/ui/mm-atlas.png 或 js/assets/mm-atlas.js（node tools/mm-atlas/gen.mjs）');
  const png = fs.readFileSync(pf), js = fs.readFileSync(jf, 'utf8');
  const m = /window\.CA_MM_ATLAS = (\{.*\});\n/.exec(js), src = /\.src = "data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(js);
  if (!m || !src) return bad(id, 'js/assets/mm-atlas.js 的格式不对（重新生成）');
  const A = JSON.parse(m[1]);
  if (Buffer.from(src[1], 'base64').compare(png) !== 0) bad(id, 'js/assets/mm-atlas.js 里的图和 assets/ui/mm-atlas.png 不一样（重新生成）');
  if (A.sha !== crypto.createHash('sha256').update(png).digest('hex').slice(0, 16)) bad(id, 'sha 和图对不上');
  // 输入指纹（mm-atlas-det）：清单或 page.js 改过（包括合并了两边的 kinds.json）就要重新生成，生成器是确定性的，旧图标不会动
  const inHash = crypto.createHash('sha1').update(Buffer.concat(['tools/mm-atlas/kinds.json', 'tools/mm-atlas/page.js'].map((f) => fs.readFileSync(path.join(root, f))))).digest('hex').slice(0, 16);
  if (A.in !== inHash) bad(id, 'tools/mm-atlas/kinds.json 或 page.js 改过，图集没重新生成（cc-slot pool <名字> shots -- node tools/mm-atlas/gen.mjs）');
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  if (w !== A.w || h !== A.h) bad(id, '图是 ' + w + '×' + h + '，map 写的是 ' + A.w + '×' + A.h);
  for (const k in A.map) {
    const r = A.map[k];
    if (r[0] < 0 || r[1] < 0 || r[0] + r[2] > A.w || r[1] + r[3] > A.h) bad(id, k + ' 出了图集的边');
  }
  const spec = rd('tools/mm-atlas/kinds.json'), data = fs.readFileSync(path.join(root, 'js/data.js'), 'utf8');
  const keysOf = (name) => {
    const i = data.indexOf('G.' + name + ' = {'), j = data.indexOf('\n  };', i);
    return i < 0 ? [] : [...data.slice(i, j).matchAll(/^ {4}([a-z][a-z0-9_]*): \{/gm)].map((x) => x[1]);
  };
  for (const k of keysOf('MOBS')) {
    if (!spec.mobs[k]) bad(id, '怪 ' + k + ' 不在 tools/mm-atlas/kinds.json 的 mobs 里');
    else if (!A.map['elite_' + k]) bad(id, '图集里没有怪 ' + k + ' 的图标（重新生成）');
  }
  for (const k of keysOf('MINI_BOSS')) {
    if (!spec.minis || !spec.minis[k]) bad(id, '小首领 ' + k + ' 不在 tools/mm-atlas/kinds.json 的 minis 里');
    else for (const v of ['mini_', 'gate_']) for (const d of ['', '_dim']) if (!A.map[v + k + d]) bad(id, '图集里没有小首领的 ' + v + k + d + '（重新生成）');
  }
  for (const k of keysOf('BOSSES')) {
    if (!spec.bosses[k]) bad(id, '首领 ' + k + ' 不在 tools/mm-atlas/kinds.json 的 bosses 里');
    else if (!A.map['boss_' + k] || !A.map['ev_echo_' + k]) bad(id, '图集里没有首领 ' + k + ' 的图标（重新生成）');
  }
  const need = ['hero', 'chest', 'chest_open', 'portal', 'trader', 'smith', 'smith_dim', 'shrine', 'shrine_dim', 'ev_unseen'].concat(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].map((d) => 'chev_' + d));
  for (const k in spec.events) if (k !== 'echo') need.push('ev_' + k, 'ev_' + k + '_dim');
  for (const k of need) if (!A.map[k]) bad(id, '图集里缺 ' + k);
}

// 像素风界面（ui-px-base / ui-px-icons）：css/ui-px-flat.css 是从 css/style.css 生成的，css/ui-px-art.css 是脚本画的，assets/ui/icons-px.png 是从 js/icons.js 重画的；改了 style.css / 图标 / 生成脚本忘了重跑会在这里报，报错里写着要跑哪条命令
export function checkUiPx(bad) {
  for (const f of ['tools/ui-px/flatten.mjs', 'tools/ui-px/gen.mjs', 'tools/ui-px/icons.mjs']) {
    try {
      execFileSync(process.execPath, [path.join(root, f), '--check'], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      bad('(像素风界面)', String(e.stderr || e.message).trim().split('\n').pop() || '重跑 node ' + f);
    }
  }
}

// 小首领的 base（mini-anim）：每只 G.MINI_BOSS 的 base 必须在它那一区（id 前缀）的怪物表 G.ZONES[].mobs 里。
// 不在表里时 openmap.js 的 mzSpawn 退回表里第一种：灰焰祭司（base 喷吐者）就这样在灰烬荒原悄悄变成了游魂
export function checkMiniBase(bad) {
  const id = '(小首领 base)', data = fs.readFileSync(path.join(root, 'js/data.js'), 'utf8');
  const zm = {};
  for (const m of data.matchAll(/^ {6}id: '([a-z]+)',[^\n]*\n(?:[^\n]*\n){0,4}? {6}mobs: \[([^\]]*)\]/gm)) zm[m[1]] = [...m[2].matchAll(/'([a-z]+)'/g)].map((x) => x[1]);
  const i = data.indexOf('G.MINI_BOSS = {'), j = data.indexOf('\n  };', i);
  if (i < 0) return bad(id, 'js/data.js 里找不到 G.MINI_BOSS');
  let n = 0;
  for (const m of data.slice(i, j).matchAll(/^ {4}([a-z][a-z0-9_]*): \{\n {6}name: '[^']*', base: '([a-z]+)'/gm)) {
    n++;
    const reg = m[1].split('_')[0], mobs = zm[reg];
    if (!mobs) bad(id, m[1] + '：找不到区域 ' + reg + ' 的怪物表');
    else if (mobs.indexOf(m[2]) < 0) bad(id, m[1] + ' 的 base ' + m[2] + ' 不在 ' + reg + ' 的怪物表（' + mobs.join(' / ') + '）里');
  }
  if (!n) bad(id, 'G.MINI_BOSS 一只都没解析出来（格式变了？）');
}

// 仓库卫生（main-scrub，2026-11-27）：git 跟踪的文件里不许有 Python 字节码（.pyc / __pycache__，里面带着生成时的绝对路径），
// 也不许有任何文件（文本、二进制、符号链接的目标都算）含机器上的绝对家目录路径。
// 正则拆成几段拼出来，这份文件自己的源码就不会被它匹配到。
const SL = '/';
const HOME_RX = new RegExp('(' + SL + 'ho' + 'me' + SL + '[^' + SL + '\\s"\'`]+' + SL + '|' + SL + 'da' + 'ta00' + SL + ')');
// 公司内部标识（lock-registry，2026-12-08）：内部 npm 镜像的主机名曾写进 package-lock.json 的 resolved。主机、域名、npm scope、正文里都不许出现。
// 前面必须是 base64 字母表以外的字符（. - @ : 空白 引号 等）或文件开头，这样内联在 js/assets 里的 base64 模型、贴图不会碰巧撞上；
// 整个公司名不管前面是什么都算。不分大小写。同样拆开拼，这份文件自己不会被匹配到。
const CORP_RX = new RegExp('(?:^|[^A-Za-z0-9+' + SL + '])(by' + 'ted)|(by' + 'te' + 'dance)', 'i');
export function corpHit(txt) {
  const m = CORP_RX.exec(txt);
  return m ? m.index + m[0].length - (m[1] || m[2]).length : -1; // 命中词本身的位置（不算前面那个分隔字符）
}
export function checkRepoPrivacy(bad) {
  let files;
  try {
    files = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 64 << 20 }).toString('utf8').split('\0').filter(Boolean);
  } catch (e) {
    return bad('(仓库)', '列不出 git 跟踪的文件（git ls-files 失败），没法做隐私检查：' + String(e && e.message ? e.message : e).split('\n')[0]);
  }
  for (const f of files) {
    if (/\.pyc$/i.test(f) || /(^|\/)__pycache__(\/|$)/.test(f)) bad(f, '跟踪了 Python 字节码（.pyc / __pycache__），删掉并让 .gitignore 管住');
    const abs = path.join(root, f);
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch (e) {
      continue; // 工作区里删了还没提交：不是这次要查的内容
    }
    const txt = st.isSymbolicLink() ? fs.readlinkSync(abs) : st.isFile() ? fs.readFileSync(abs).toString('latin1') : '';
    const m = HOME_RX.exec(txt);
    if (m) bad(f, '含机器上的绝对路径（第 ' + m.index + ' 个字节起），仓库里不许写家目录路径');
    const c = corpHit(txt);
    if (c >= 0) bad(f, '含公司内部主机名 / 标识（第 ' + c + ' 个字节起），公开仓库里不许出现（npm 依赖的 resolved 用 https://registry.npmjs.org/）');
  }
}

// 角色技演出的立绘（AI 2D 插画，ult-slice）：assets/ai/splash_*/ 每个目录一张 WebP + provenance.json。sha256 / 字节数 / 尺寸和来源记录一致、
// 不超过 300 KB、目录里不放概念图 / PNG / src；js/ult.js 的 G.CUTIN_ART 引用的文件都在
function checkAiSplash(bad) {
  const base = path.join(root, 'assets/ai');
  for (const d of fs.readdirSync(base).filter((n) => n.startsWith('splash_'))) {
    const dir = path.join(base, d), id = 'ai/' + d, pf = path.join(dir, 'provenance.json');
    if (!fs.existsSync(pf)) { bad(id, '没有 provenance.json'); continue; }
    const prov = JSON.parse(fs.readFileSync(pf, 'utf8'));
    for (const n of fs.readdirSync(dir)) if (n !== 'provenance.json' && !/\.webp$/.test(n)) bad(id, '立绘目录只放 WebP 和来源记录：' + n);
    const f = prov.file || {}, fp = path.join(dir, f.path || '');
    if (!f.path || !fs.existsSync(fp)) { bad(id, '来源记录里的文件不在：' + f.path); continue; }
    const buf = fs.readFileSync(fp);
    if (crypto.createHash('sha256').update(buf).digest('hex') !== f.sha256 || buf.length !== f.bytes) bad(id, 'sha256 / 字节数和 provenance.json 不一致');
    if (buf.length > 300 * 1024) bad(id, 'WebP ' + buf.length + ' 字节，超过 300 KB');
    // VP8X 头：画布宽高（24 位，减 1）
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP' || buf.toString('ascii', 12, 16) !== 'VP8X') bad(id, '不是带透明通道的 WebP（VP8X）');
    else {
      const w = buf.readUIntLE(24, 3) + 1, h = buf.readUIntLE(27, 3) + 1;
      if (!f.size || f.size[0] !== w || f.size[1] !== h) bad(id, '尺寸 ' + w + '×' + h + ' 和来源记录不一致');
    }
    for (const k of ['prompt_used', 'pipeline', 'licences', 'originality', 'resemblance_check']) if (!prov[k]) bad(id, '来源记录缺 ' + k);
  }
  const ult = fs.readFileSync(path.join(root, 'js/ult.js'), 'utf8');
  for (const m of ult.matchAll(/'(assets\/ai\/splash_[^']+)'/g)) if (!fs.existsSync(path.join(root, m[1]))) bad('js/ult.js', 'G.CUTIN_ART 引用的文件不在：' + m[1]);
}

// AI 生成的主角（ai3d-hero）：assets/ai/hero/hero.glb（高 / 中）、hero_lo.glb（低）。和来源记录里的 sha256 一致；三角形在 hero 预算内，
// 低档不比 Adventurer 重；材质 / 贴图数、高度；带蒙皮、骨骼是同一组 UE / UAL 名、每个顶点最多 4 根骨骼且权重和为 1；
// js/assets/chars.js 里的 aihero_hi / aihero_lo 就是这两份文件（重新打包逐字节相同）
function checkAiHero(budgets, bad) {
  const dir = path.join(root, 'assets/ai/hero');
  if (!fs.existsSync(path.join(dir, 'provenance.json'))) return;
  const cat = budgets.categories.hero, prov = JSON.parse(fs.readFileSync(path.join(dir, 'provenance.json'), 'utf8'));
  const charsSrc = fs.readFileSync(path.join(root, 'js/assets/chars.js'), 'utf8');
  const chars = JSON.parse(charsSrc.slice(charsSrc.indexOf('= {') + 2, charsSrc.lastIndexOf(';')));
  const adv = stats(readGlb(path.join(root, 'assets/quaternius-modular-men/Adventurer.glb')));
  let bones0 = null;
  for (const [fn, key] of [['hero.glb', 'aihero_hi'], ['hero_lo.glb', 'aihero_lo']]) {
    const id = 'ai/hero/' + fn, f = path.join(dir, fn);
    if (!fs.existsSync(f)) { bad(id, '文件不在'); continue; }
    const buf = fs.readFileSync(f), sha = crypto.createHash('sha256').update(buf).digest('hex');
    if (!prov.outputs || prov.outputs[fn] !== sha) bad(id, 'sha256 和 provenance.json 记的不一致（重新生成以后要一起更新来源记录）');
    if (!chars.models || chars.models[key] !== buf.toString('base64')) bad(id, 'js/assets/chars.js 里的 ' + key + ' 不是这份文件（重新跑 node tools/pack-assets.mjs）');
    const g = readGlb(buf), s = stats(g), h = s.max[1] - s.min[1];
    if (s.tris > cat.tris) bad(id, '三角形 ' + s.tris + ' 超过 hero 预算 ' + cat.tris);
    if (key === 'aihero_lo' && s.tris > adv.tris) bad(id, '低档 ' + s.tris + ' 个三角形，比 Adventurer（' + adv.tris + '）重');
    if (s.materials > cat.materials) bad(id, '材质 ' + s.materials + ' 个，超过 ' + cat.materials);
    if (s.textures > cat.textures) bad(id, '贴图 ' + s.textures + ' 张，超过 ' + cat.textures);
    if (h < cat.h[0] || h > cat.h[1]) bad(id, '高度 ' + h.toFixed(3) + ' 不在 ' + cat.h.join('–'));
    if (!s.bones.length) bad(id, '没有蒙皮');
    const bs = s.bones.slice().sort().join(',');
    if (bones0 === null) bones0 = bs;
    else if (bs !== bones0) bad(id, '高 / 低两档的骨骼不是同一组');
    heroSkinChecks(id, g, s, bad);
  }
}
// 主角模型共用的检查：world.js 的 playerAI 要用的骨骼都在、每个顶点 ≤ 4 根骨骼且权重和为 1、一角一色
function heroSkinChecks(id, g, s, bad) {
  for (const need of ['pelvis', 'spine_02', 'spine_03', 'neck_01', 'Head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'middle_01_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'middle_01_r', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'])
    if (s.bones.indexOf(need) < 0) bad(id, '缺骨骼 ' + need + '（world.js 的 playerAI 要用）');
  for (const pr of g.json.meshes[0].primitives) {
    const W = accessor(g, pr.attributes.WEIGHTS_0);
    let over = 0, sum = 0;
    for (const w of W) {
      if (w.filter((x) => x > 0).length > 4) over++;
      if (Math.abs(w.reduce((a, b) => a + b, 0) - 1) > 0.006) sum++;
    }
    if (over) bad(id, over + ' 个顶点超过 4 根骨骼');
    if (sum) bad(id, sum + ' 个顶点权重和不是 1');
    if (pr.attributes.COLOR_0 === undefined) bad(id, '没有 COLOR_0（一角一色）');
  }
}

// 职业主角的外观（hunter-model）：tools/asset-sources.json 里的 hero-<职业>-hi / -lo 包（按需加载，mobs 表里一个模型），文件在 assets/ai/hero-<职业>/。
// sha256 和来源记录一致、包里就是这份文件、启动的 chars 包里没有它、hero 预算，而且每一档都不比烬卫（assets/ai/hero 的同一档）重、低档不比 Adventurer 重；
// 骨骼集合和烬卫完全一样（world.js 的 playerAI 照用）；高 / 低两个包都在；来源记录里有该有的字段、没有机器路径
const HERO_PACK_RE = /^hero-([a-z]+)-(hi|lo)$/;
function checkAiHeroClass(budgets, bad) {
  const src = JSON.parse(fs.readFileSync(path.join(root, 'tools/asset-sources.json'), 'utf8'));
  const cat = budgets.categories.hero, charsSrc = fs.readFileSync(path.join(root, 'js/assets/chars.js'), 'utf8');
  const g0 = path.join(root, 'assets/ai/hero');
  if (!fs.existsSync(path.join(g0, 'hero.glb'))) return;
  const guard = { hi: stats(readGlb(path.join(g0, 'hero.glb'))), lo: stats(readGlb(path.join(g0, 'hero_lo.glb'))) };
  const gBones = guard.hi.bones.slice().sort().join(',');
  const adv = stats(readGlb(path.join(root, 'assets/quaternius-modular-men/Adventurer.glb')));
  const seen = {};
  for (const [pack, pk] of Object.entries(src.packs)) {
    const m = HERO_PACK_RE.exec(pack);
    if (!m) continue;
    const cls = m[1], q = m[2], id0 = 'ai/hero-' + cls;
    (seen[cls] || (seen[cls] = [])).push(q);
    const entries = Object.entries(pk.mobs || {});
    if (entries.length !== 1 || entries[0][0] !== 'aihero_' + cls + '_' + q) { bad(id0, pack + ' 的 mobs 表应该只有 aihero_' + cls + '_' + q); continue; }
    const pf = path.join(root, 'assets/ai/hero-' + cls, 'provenance.json');
    if (!fs.existsSync(pf)) { bad(id0, '没有来源记录 provenance.json'); continue; }
    const provTxt = fs.readFileSync(pf, 'utf8'), prov = JSON.parse(provTxt);
    if (/\/home\/|\/Users\/|[A-Z]:\\/.test(provTxt)) bad(id0, '来源记录里有机器路径');
    for (const k of ['source', 'generation', 'licences', 'skinning', 'processing', 'resemblance']) if (!prov[k]) bad(id0, '来源记录缺 ' + k);
    const packFile = path.join(root, 'js/assets', pack + '.js');
    if (!fs.existsSync(packFile)) { bad(id0, '没有 js/assets/' + pack + '.js（跑 node tools/pack-assets.mjs）'); continue; }
    const ps = fs.readFileSync(packFile, 'utf8'), data = JSON.parse(ps.slice(ps.indexOf('= {') + 2, ps.lastIndexOf(';')));
    const [key, rel] = entries[0], fn = path.basename(rel), id = 'ai/hero-' + cls + '/' + fn, f = path.join(root, 'assets', rel);
    if (!fs.existsSync(f)) { bad(id, '文件不在'); continue; }
    const buf = fs.readFileSync(f), sha = crypto.createHash('sha256').update(buf).digest('hex');
    if (!prov.outputs || prov.outputs[fn] !== sha) bad(id, 'sha256 和 provenance.json 记的不一致（重新生成以后要一起更新来源记录）');
    if (!data.mobs || data.mobs[key] !== buf.toString('base64')) bad(id, 'js/assets/' + pack + '.js 里的 ' + key + ' 不是这份文件（重新跑 node tools/pack-assets.mjs）');
    if (charsSrc.indexOf('"' + key + '"') >= 0) bad(id, key + ' 在启动的 chars 包里（职业主角的模型要按需加载）');
    const g = readGlb(buf), s = stats(g), h = s.max[1] - s.min[1];
    if (s.tris > cat.tris) bad(id, '三角形 ' + s.tris + ' 超过 hero 预算 ' + cat.tris);
    if (s.tris > guard[q].tris) bad(id, '三角形 ' + s.tris + ' 比烬卫同一档（' + guard[q].tris + '）重');
    if (q === 'lo' && s.tris > adv.tris) bad(id, '低档 ' + s.tris + ' 个三角形，比 Adventurer（' + adv.tris + '）重');
    if (s.materials > cat.materials) bad(id, '材质 ' + s.materials + ' 个，超过 ' + cat.materials);
    if (s.textures > cat.textures) bad(id, '贴图 ' + s.textures + ' 张，超过 ' + cat.textures);
    if (h < cat.h[0] || h > cat.h[1]) bad(id, '高度 ' + h.toFixed(3) + ' 不在 ' + cat.h.join('–'));
    if (!s.bones.length) bad(id, '没有蒙皮');
    else if (s.bones.slice().sort().join(',') !== gBones) bad(id, '骨骼集合和烬卫的模型不一样（world.js 的 playerAI 照用烬卫的那一套）');
    heroSkinChecks(id, g, s, bad);
  }
  for (const cls in seen) if (seen[cls].length !== 2) bad('ai/hero-' + cls, '高 / 低两档的包要都有（hero-' + cls + '-hi / -lo）');
  // 选职业卡上的半身像（tools/portrait/bake.mjs）：烬卫和每个有自己外观的职业各一张、带透明通道的 WebP、不超过 40 KB；js/ui.js 的 CLS_PIC 和它对上
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8'), pm = /const CLS_PIC = \{([^}]*)\}/.exec(ui);
  const pics = pm ? [...pm[1].matchAll(/([a-z]+):/g)].map((x) => x[1]).sort().join(',') : '';
  const want = ['guard'].concat(Object.keys(seen)).sort();
  if (pics !== want.join(',')) bad('js/ui.js', 'CLS_PIC（' + pics + '）应正好是有外观的职业（' + want.join(',') + '）');
  for (const cls of want) {
    const id = 'ui/portrait-' + cls + '.webp', f = path.join(root, 'assets', id);
    if (!fs.existsSync(f)) { bad(id, '没有半身像（node tools/portrait/bake.mjs）'); continue; }
    const buf = fs.readFileSync(f);
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP' || buf.toString('ascii', 12, 16) !== 'VP8X' || !(buf[20] & 0x10)) bad(id, '不是带透明通道的 WebP');
    if (buf.length > 40 * 1024) bad(id, (buf.length / 1024).toFixed(1) + ' KB，超过 40 KB');
  }
}

// AI 生成的游魂 / 烬骸仆从（ai3d-enemies，art/ai/hero_rig.py 按 art/ai/enemy/*.json 生成）：assets/ai/enemy/ 下高 / 低两档 + 来源记录。
// sha256 和来源记录一致、chars.js 里就是这几份文件、enemy 预算、低档不比现网的 Quaternius 模型重、
// 骨骼集合和现网模型（按 STD_ALIAS 换成标准名以后）完全一样（world.js 的 AI_ENEMY 靠这个沿用程序化关节和动作）、每个顶点 ≤ 4 根骨骼且和为 1、一角一色
const AI_ENEMY_BONES = {
  husk: ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'head_leaf'].concat(...['l', 'r'].map((s) => ['clavicle', 'upperarm', 'lowerarm', 'hand'].map((b) => b + '_' + s)
    .concat(...['thumb', 'index'].map((f) => [1, 2, 3, 4].map((k) => f + '_0' + k + '_' + s)), ['thigh', 'calf', 'foot', 'ball', 'ball_leaf'].map((b) => b + '_' + s)))),
  thrall: ['pelvis', 'spine_03', 'neck_01', 'Head', 'thigh_l', 'calf_l', 'thigh_r', 'calf_r', 'upperarm_l', 'lowerarm_l', 'upperarm_r', 'lowerarm_r'],
};
function checkAiEnemies(budgets, bad) {
  const dir = path.join(root, 'assets/ai/enemy');
  if (!fs.existsSync(dir)) return;
  const cat = budgets.categories.enemy;
  const charsSrc = fs.readFileSync(path.join(root, 'js/assets/chars.js'), 'utf8');
  const chars = JSON.parse(charsSrc.slice(charsSrc.indexOf('= {') + 2, charsSrc.lastIndexOf(';')));
  const live = { husk: 'quaternius-animated-zombie/Zombie.glb', thrall: 'quaternius-animated-monster/Skeleton.glb' };
  for (const kind of ['husk', 'thrall']) {
    const pf = path.join(dir, 'provenance-' + kind + '.json');
    if (!fs.existsSync(pf)) { bad('ai/enemy/' + kind, '没有来源记录 provenance-' + kind + '.json'); continue; }
    const prov = JSON.parse(fs.readFileSync(pf, 'utf8'));
    const old = stats(readGlb(path.join(root, 'assets', live[kind])));
    const want = AI_ENEMY_BONES[kind].slice().sort().join(',');
    for (const [fn, key] of [[kind + '.glb', 'ai' + kind + '_hi'], [kind + '_lo.glb', 'ai' + kind + '_lo']]) {
      const id = 'ai/enemy/' + fn, f = path.join(dir, fn);
      if (!fs.existsSync(f)) { bad(id, '文件不在'); continue; }
      const buf = fs.readFileSync(f), sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (!prov.outputs || prov.outputs[fn] !== sha) bad(id, 'sha256 和 provenance-' + kind + '.json 记的不一致（重新生成以后要一起更新来源记录）');
      if (!chars.models || chars.models[key] !== buf.toString('base64')) bad(id, 'js/assets/chars.js 里的 ' + key + ' 不是这份文件（重新跑 node tools/pack-assets.mjs）');
      const g = readGlb(buf), s = stats(g), h = s.max[1] - s.min[1];
      if (s.tris > cat.tris) bad(id, '三角形 ' + s.tris + ' 超过 enemy 预算 ' + cat.tris);
      if (key.endsWith('_lo') && s.tris > old.tris) bad(id, '低档 ' + s.tris + ' 个三角形，比现网模型（' + old.tris + '）重');
      if (s.materials > cat.materials) bad(id, '材质 ' + s.materials + ' 个，超过 ' + cat.materials);
      if (s.textures > cat.textures) bad(id, '贴图 ' + s.textures + ' 张，超过 ' + cat.textures);
      if (h < cat.h[0] || h > cat.h[1]) bad(id, '高度 ' + h.toFixed(3) + ' 不在 ' + cat.h.join('–'));
      if (s.bones.slice().sort().join(',') !== want) bad(id, '骨骼集合和现网模型不一样（world.js 的 AI_ENEMY 要求同一组标准名）');
      for (const pr of g.json.meshes[0].primitives) {
        const W = accessor(g, pr.attributes.WEIGHTS_0);
        let over = 0, sum = 0;
        for (const w of W) {
          if (w.filter((x) => x > 0).length > 4) over++;
          if (Math.abs(w.reduce((a, b) => a + b, 0) - 1) > 0.006) sum++;
        }
        if (over) bad(id, over + ' 个顶点超过 4 根骨骼');
        if (sum) bad(id, sum + ' 个顶点权重和不是 1');
        if (pr.attributes.COLOR_0 === undefined) bad(id, '没有 COLOR_0（一角一色）');
      }
    }
  }
}

// 区域重做的新怪（monsters-ai）：tools/asset-sources.json 里带 mobs 的 mob-<种> 包，每种 assets/ai/<种>/ 下高 / 低两档 + provenance.json。
// sha256 和来源记录一致、js/assets/mob-<种>.js 里就是这几份文件、启动的 chars 包里没有它们（按需加载）、budgets.json 的 mob 预算（高 / 低档的三角形上限）、
// 人形的骨骼集合和游魂一样（world.js 借游魂的程序化关节和动作）、每个顶点 ≤ 4 根骨骼且和为 1、一角一色、来源记录里没有机器路径
// 网格的拓扑（位置焊接以后）：开口边（只属于一个三角形的边）、非流形边（三个以上三角形共用）、带符号的体积（> 0 = 法线朝外）
function meshTopo(g) {
  const key = new Map(), F = [];
  let vol = 0;
  for (const pr of g.json.meshes[0].primitives) {
    const P = accessor(g, pr.attributes.POSITION), I = accessor(g, pr.indices).map((x) => x[0]);
    const id = P.map((p) => {
      const k = p.map((x) => Math.round(x * 1e5)).join(',');
      if (!key.has(k)) key.set(k, key.size);
      return key.get(k);
    });
    for (let t = 0; t < I.length; t += 3) {
      const a = P[I[t]], b = P[I[t + 1]], c = P[I[t + 2]];
      vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      F.push([id[I[t]], id[I[t + 1]], id[I[t + 2]]]);
    }
  }
  const E = new Map();
  for (const f of F) for (let k = 0; k < 3; k++) {
    const u = f[k], v = f[(k + 1) % 3];
    if (u === v) continue;
    const kk = u < v ? u + ',' + v : v + ',' + u;
    E.set(kk, (E.get(kk) || 0) + 1);
  }
  let boundary = 0, nonmanifold = 0;
  for (const c of E.values()) {
    if (c === 1) boundary++;
    else if (c > 2) nonmanifold++;
  }
  return { boundary, nonmanifold, edges: E.size, volume: vol };
}

function checkAiMobs(budgets, bad) {
  const src = JSON.parse(fs.readFileSync(path.join(root, 'tools/asset-sources.json'), 'utf8'));
  const cat = budgets.categories.mob;
  const charsSrc = fs.readFileSync(path.join(root, 'js/assets/chars.js'), 'utf8');
  for (const [pack, pk] of Object.entries(src.packs)) {
    if (!pk.mobs || HERO_PACK_RE.test(pack)) continue; // 职业主角的包（hero-<职业>-hi / -lo）见 checkAiHeroClass
    const kind = pack.replace(/^mob-/, '');
    const id0 = 'ai/' + kind;
    if (!cat) { bad(id0, 'art/budgets.json 没有 mob 预算'); return; }
    const pf = path.join(root, 'assets/ai', kind, 'provenance.json');
    if (!fs.existsSync(pf)) { bad(id0, '没有来源记录 provenance.json'); continue; }
    const provTxt = fs.readFileSync(pf, 'utf8'), prov = JSON.parse(provTxt);
    if (/\/home\/|\/Users\/|[A-Z]:\\/.test(provTxt)) bad(id0, '来源记录里有机器路径');
    const packFile = path.join(root, 'js/assets', pack + '.js');
    if (!fs.existsSync(packFile)) { bad(id0, '没有 js/assets/' + pack + '.js（跑 node tools/pack-assets.mjs）'); continue; }
    const ps = fs.readFileSync(packFile, 'utf8'), data = JSON.parse(ps.slice(ps.indexOf('= {') + 2, ps.lastIndexOf(';')));
    let bones0 = null;
    for (const [key, rel] of Object.entries(pk.mobs)) {
      const fn = path.basename(rel), id = 'ai/' + kind + '/' + fn, f = path.join(root, 'assets', rel), lo = key.endsWith('_lo');
      if (!fs.existsSync(f)) { bad(id, '文件不在'); continue; }
      const buf = fs.readFileSync(f), sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (!prov.outputs || prov.outputs[fn] !== sha) bad(id, 'sha256 和 provenance.json 记的不一致（重新生成以后要一起更新来源记录）');
      if (!data.mobs || data.mobs[key] !== buf.toString('base64')) bad(id, 'js/assets/' + pack + '.js 里的 ' + key + ' 不是这份文件（重新跑 node tools/pack-assets.mjs）');
      if (charsSrc.indexOf('"' + key + '"') >= 0) bad(id, key + ' 在启动的 chars 包里（新怪的模型要按需加载）');
      const g = readGlb(buf), s = stats(g), h = s.max[1] - s.min[1];
      const lim = lo ? cat.tris_lo : cat.tris;
      if (s.tris > lim) bad(id, '三角形 ' + s.tris + ' 超过 mob 预算 ' + lim + (lo ? '（低档）' : ''));
      if (s.materials > cat.materials) bad(id, '材质 ' + s.materials + ' 个，超过 ' + cat.materials);
      if (s.textures > cat.textures) bad(id, '贴图 ' + s.textures + ' 张，超过 ' + cat.textures);
      if (h < cat.h[0] || h > cat.h[1]) bad(id, '高度 ' + h.toFixed(3) + ' 不在 ' + cat.h.join('–'));
      if (!s.bones.length) bad(id, '没有蒙皮');
      const bs = s.bones.slice().sort().join(',');
      if (bones0 === null) bones0 = bs;
      else if (bs !== bones0) bad(id, '高 / 低两档的骨骼不是同一组');
      // 拓扑：法线朝外（体积 > 0）、开口边和非流形边在预算内（mob.open_max 是占全部边的比例）；budgets 的 mob.double 里登记过的种（单层的布：兜帽、袖口、破下摆）
      // 游戏里用双面材质，开口边不限，但体积照样要 > 0
      const tp = meshTopo(g), dbl = (cat.double || {})[kind];
      if (!(tp.volume > 0)) bad(id, '带符号的体积 ' + tp.volume.toFixed(4) + ' ≤ 0（法线朝里）');
      if (!dbl && tp.boundary > cat.open_max * tp.edges) bad(id, '开口边 ' + tp.boundary + ' 条，超过全部边（' + tp.edges + '）的 ' + (cat.open_max * 100).toFixed(1) + '%（切件的开口要补上，或登记成双面材质）');
      if (tp.nonmanifold > cat.nonmanifold_max) bad(id, '非流形边 ' + tp.nonmanifold + ' 条，超过 ' + cat.nonmanifold_max);
      if (s.bones.indexOf('clavicle_l') >= 0 && bs !== AI_ENEMY_BONES.husk.slice().sort().join(',')) bad(id, '人形新怪的骨骼集合和游魂不一样（world.js 借游魂的骨架）');
      for (const pr of g.json.meshes[0].primitives) {
        const W = accessor(g, pr.attributes.WEIGHTS_0);
        let over = 0, sum = 0;
        for (const w of W) {
          if (w.filter((x) => x > 0).length > 4) over++;
          if (Math.abs(w.reduce((a, b) => a + b, 0) - 1) > 0.006) sum++;
        }
        if (over) bad(id, over + ' 个顶点超过 4 根骨骼');
        if (sum) bad(id, sum + ' 个顶点权重和不是 1');
        if (pr.attributes.COLOR_0 === undefined) bad(id, '没有 COLOR_0（一角一色）');
      }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { fails, rows } = checkArt();
  // tex-t2：贴图（程序化贴图的像素清单、尺寸、值域、频率、每区每档的显存，见 tools/check-textures.mjs）
  const { checkTextures } = await import('./check-textures.mjs');
  const tx = await checkTextures();
  for (const z of tx.zones) console.log('贴图显存 ' + z.zone.padEnd(6), '高 ' + z.mb.high.toFixed(1), '中 ' + z.mb.mid.toFixed(1), '低 ' + z.mb.low.toFixed(1) + ' MB' + (z.legacy ? '（legacy 封顶）' : ''));
  fails.push(...tx.fails);
  for (const r of rows)
    console.log(r.id.padEnd(22), (r.cat + (r.ship ? '' : '*')).padEnd(9), String(r.tris).padStart(5) + ' / ' + String(r.budget).padEnd(6), 'h ' + r.h.toFixed(2).padStart(5), 'r ' + r.r.toFixed(2).padStart(5), 'mat ' + r.mats, 'tex ' + r.tex, '亮度 ' + (Number.isNaN(r.lum) ? '—（贴图）' : r.lum.toFixed(3)));
  console.log('（* = 备选件，没打进游戏；亮度 = 烘焙后的面积加权平均线性亮度，口径见 docs/art-style.md 的调色板一节）');
  if (fails.length) {
    for (const f of fails) console.error('check-art FAIL ' + f);
    process.exit(1);
  }
  console.log('check-art ok：' + rows.length + ' 件，贴图 ' + tx.rows.length + ' 套');
}
