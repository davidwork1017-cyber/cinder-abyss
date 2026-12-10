// 战斗数据（play-stats）的解码和报告。说明见 docs/stats.md。
//   node tools/stats/report.mjs <文件>            玩家导出的文字（CINDER-STATS v1 …）或下载的 .json
//   pbpaste | node tools/stats/report.mjs         从标准输入读（聊天里粘出来的，中间有换行、前后有别的字都行）
//   --json                                        只解码，原样打出 JSON
//   --class <职业 id>  --tier <n>  --boss <首领 id>  只看这些
//   --since <2026-12-10 或 ISO 时刻>               只看这之后的记录
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// 文字 → { v, at, b, slots: [{ slot, cur, cls, level, d: { f: [首领战], a: [进区], t: 累计, lost } }] }。认不出、被截断就抛错
export function decode(text) {
  const s = String(text).trim();
  if (s[0] === '{') return check(JSON.parse(s));
  const m = /CINDER-STATS\s+v(\d+)\s+([zj])(\d+)\.([0-9a-z]+)\s+([\s\S]*)/.exec(s);
  if (!m) throw new Error('没找到 CINDER-STATS 开头，也不是 JSON');
  if (m[1] !== '1') throw new Error('不认识的版本 v' + m[1]);
  const n = +m[3], raw = m[5].replace(/[^A-Za-z0-9+/=]/g, ''), b64 = raw.slice(0, n); // 后面多出来的是 END 和聊天里别的字
  if (b64.length < n) throw new Error('文字不完整：应有 ' + n + ' 个字符，只有 ' + b64.length + '（粘贴时被截断了？改用「下载文件」）');
  let h = 2166136261;
  for (let i = 0; i < n; i++) h = Math.imul(h ^ b64.charCodeAt(i), 16777619);
  if ((h >>> 0).toString(36) !== m[4]) throw new Error('校验对不上：文字中间被改过或漏了一段');
  const by = Buffer.from(b64, 'base64');
  return check(JSON.parse((m[2] === 'z' ? zlib.inflateRawSync(by) : by).toString('utf8')));
}
function check(o) {
  if (!o || o.v !== 1 || !Array.isArray(o.slots)) throw new Error('不是战斗数据');
  return o;
}

// 名字：在 vm 里跑一遍 js/data.js 取中文名；跑不了就用 id
function names() {
  const w = { CA_LANG: 'zh', location: { search: '' } };
  w.window = w;
  try {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8'), vm.createContext(w));
  } catch (e) {
    return { boss: (k) => k, skill: (k) => k, cls: (k) => k, area: (z, a) => z + (a ? '#' + (a + 1) : ''), weapon: (k) => k, mini: (k) => k, by: (k) => k };
  }
  const G = w.G;
  const SRC = { ult: '角色技', exec: '处决', bleed: '流血', blast: '爆燃 / 尸爆', arc: '感电电弧', soulfire: '魂火轮回', relic: '渊契（其它）', other: '其它' };
  const mini = (k) => (Object.values(G.MINI_BOSS).find((m) => m.model === k) || G.MOBS[k] || { name: k }).name || k;
  return {
    boss: (k) => (G.BOSSES[k] ? G.BOSSES[k].name : k),
    skill: (k) => SRC[k] || (G.SKILLS[k] ? G.SKILLS[k].name + (/^basic_/.test(k) ? '（普攻）' : '') : G.RELICS[k] ? G.RELICS[k].name + '（渊契）' : k),
    cls: (k) => (G.CLASSES[k] ? G.CLASSES[k].name : k === '-' ? '没有职业' : k),
    area(z, a) {
      const Z = G.ZONES.find((x) => x.id === z);
      if (!Z) return z === G.PINNACLE.id ? G.PINNACLE.name : z;
      const L = (G.OPEN_ZONES[z] || {}).areas || [];
      return Z.name + (L.length > 1 && L[a] && L[a].name ? ' · ' + L[a].name : a ? ' #' + (a + 1) : '');
    },
    weapon: (k) => G.WTYPE_LABEL[k] || k,
    mini,
    // 被谁打倒：首领 / 小怪的种类，mini:<底子>，env:<伤害类型>
    by: (k) => (/^env:/.test(k) ? '环境（' + (G.TYPE_NAME[k.slice(4)] || k.slice(4)) + '）' : /^mini:/.test(k) ? '小首领（' + mini(k.slice(5)) + '）' : (G.BOSSES[k] || G.MOBS[k] || { name: k }).name || k),
  };
}
// 记录里的版本「上线时刻/数值指纹」→ 提交：main 上这个时刻之前最近的一次合并（不在仓库里、没有 git 就只写时刻）
function commitOf(b) {
  const t = Date.parse(String(b).split('/')[0]);
  if (!(t > 0)) return '';
  for (const ref of ['origin/main', 'main'])
    try {
      return execFileSync('git', ['-C', ROOT, 'log', ref, '--first-parent', '-1', '--format=%h', '--before=' + new Date(t + 60000).toISOString()], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch (e) {}
  return '';
}

const sum = (l) => l.reduce((a, b) => a + b, 0);
const f1 = (v) => (Math.round(v * 10) / 10).toString();
function quant(list, q) {
  const l = list.slice().sort((a, b) => a - b), i = (l.length - 1) * q, k = Math.floor(i);
  return l.length ? l[k] + (l[Math.min(l.length - 1, k + 1)] - l[k]) * (i - k) : NaN;
}
const group = (list, key) => {
  const m = new Map();
  for (const x of list) {
    const k = key(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
};
const kilo = (v) => (v >= 1e6 ? f1(v / 1e6) + 'M' : v >= 1e4 ? f1(v / 1e3) + 'k' : String(Math.round(v)));
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) + '%' : '–');
const table = (head, rows) => ['| ' + head.join(' | ') + ' |', '|' + head.map(() => '---').join('|') + '|', ...rows.map((r) => '| ' + r.join(' | ') + ' |')].join('\n');

export function report(o, opt = {}) {
  const N = names(), out = [];
  const since = opt.since ? Date.parse(opt.since) / 1000 : 0;
  const keep = (x) => (!opt.cls || x.c === opt.cls) && (opt.tier === undefined || x.ti === opt.tier) && x.at >= since;
  const F = [], A = [];
  for (const s of o.slots) {
    for (const x of s.d.f) if (keep(x) && (!opt.boss || x.k === opt.boss)) F.push(x);
    for (const x of s.d.a) if (keep(x)) A.push(x);
  }
  F.sort((a, b) => a.at - b.at);
  A.sort((a, b) => a.at - b.at);
  out.push('# 战斗数据', '', '导出时间 ' + new Date(o.at * 1000).toISOString().slice(0, 16) + 'Z。首领战 ' + F.length + ' 场，进区 ' + A.length + ' 次。', '');
  out.push(table(['栏', '职业', '等级', '首领战', '进区', '满了丢掉的'], o.slots.map((s) => [s.slot + (s.cur ? '（在玩）' : ''), N.cls(s.cls), s.level, s.d.f.length, s.d.a.length, (s.d.lost || [0, 0]).join(' / ')])), '');
  const B = group(F.concat(A), (x) => x.b);
  if (B.size) {
    const day = (s) => new Date(s * 1000).toISOString().slice(0, 10);
    out.push(
      '## 游戏版本', '',
      table(
        ['上线时间（UTC）', 'main 提交', '数值指纹', '记录条数', '记录日期'],
        [...B].map(([b, l]) => {
          const [t, h] = String(b).split('/'), at = l.map((x) => x.at), d0 = day(Math.min(...at)), d1 = day(Math.max(...at));
          // 服务器没给 Last-Modified（本地打开的）：页面不知道自己什么时候上线，看记录日期
          return [t === '?' ? '不明（不是从线上打开的）' : t.replace('T', ' ').replace('Z', ''), commitOf(b) || '–', h || '–', l.length, d0 === d1 ? d0 : d0 + ' 到 ' + d1];
        })
      ),
      ''
    );
  }

  // ---------- 首领用时 ----------
  out.push('## 首领用时（从首领醒来到倒下，游戏秒）', '', '「实际」是含顿帧、慢动作的真实秒数。「残影」是异兆里的缩水版，单独一行。', '');
  const bk = (x) => [x.k, x.ec ? 1 : 0, x.ti, x.c].join('|');
  out.push(
    table(
      ['首领', '层级', '职业', '打赢 / 场次', '中位', '最快–最慢', '实际中位', '角色等级', '首领等级', '平均装等', '倒下'],
      [...group(F, bk)].sort((a, b) => a[1][0].ti - b[1][0].ti || a[1][0].lv - b[1][0].lv).map(([, l]) => {
        const w = l.filter((x) => x.o === 'kill'), t = w.map((x) => x.t), x = l[0];
        const rng = (f) => {
          const v = l.map(f), a = Math.min(...v), b = Math.max(...v);
          return a === b ? f1(a) : f1(a) + '–' + f1(b);
        };
        return [N.boss(x.k) + (x.ec ? '·残影' : ''), x.ti, N.cls(x.c), w.length + ' / ' + l.length, w.length ? f1(quant(t, 0.5)) : '–', w.length ? f1(Math.min(...t)) + '–' + f1(Math.max(...t)) : '–', w.length ? f1(quant(w.map((y) => y.r), 0.5)) : '–', rng((y) => y.L), rng((y) => y.lv), rng((y) => y.g.il), l.filter((y) => y.o === 'death').length];
      })
    ),
    ''
  );

  // ---------- 首领战逐场 ----------
  out.push('## 首领战逐场（最近 60 场）', '', '「挨打」是掉的血占生命上限的百分比，后面括号是最重一下。「破绽」是次数和总秒数。「转阶段」是剩多少血时、第几秒。', '');
  const OUT = { kill: '打赢', death: '倒下', leave: '走了', quit: '关页面' };
  out.push(
    table(
      ['时间', '首领', '层级', '职业 等级', '武器（装等）', '技能栏', '结果', '用时', '挨打', '药剂', '角色技', '破绽', '转阶段'],
      F.slice(-60).map((x) => [
        new Date(x.at * 1000).toISOString().slice(5, 16).replace('T', ' '), N.boss(x.k) + (x.ec ? '·残影' : '') + ' ' + x.lv, x.ti, N.cls(x.c) + ' ' + x.L, (x.g.w ? N.weapon(x.g.w[0]) : '空手') + '（' + f1(x.g.il) + '）',
        x.g.bar.map((q) => N.skill(q[0]) + (q[2] ? ':' + q[2] : '')).join('、'), OUT[x.o] + (x.o === 'kill' ? '' : ' 剩 ' + Math.round(x.h1 * 100) + '%') + (x.by ? '（' + N.by(x.by) + '）' : ''), f1(x.t),
        pct(x.tk[0], x.g.hp) + '（' + pct(x.tk[2], x.g.hp) + '）', x.fl.join(' / '), (x.sk.ult && x.sk.ult[0]) || 0, x.br[0] + ' 次 ' + f1(x.br[1]) + 's', (x.phases || []).map((p) => Math.round(p.at * 100) + '%@' + f1(p.t)).join(' ') || '–',
      ])
    ),
    ''
  );

  // ---------- 伤害占比 ----------
  const share = (title, rows, total, mins) =>
    out.push(title, '', table(['来源', '伤害', '占比', '出手', '出手 / 分', '出招时间占比', '命中'], rows.sort((a, b) => b[4] - a[4]).filter((r) => r[4] > 0 || r[1] > 0).map((r) => [N.skill(r[0]), kilo(r[4]), pct(r[4], total), r[1] || '–', r[1] && mins > 0 ? f1(r[1] / mins) : '–', r[2] ? pct(r[2] / 60, mins) : '–', r[3]])), '');
  const fold = (list, get) => {
    const m = {};
    for (const x of list) for (const id in x.sk) {
      const q = m[id] || (m[id] = [id, 0, 0, 0, 0]), v = get(x.sk[id]);
      for (let i = 0; i < 4; i++) q[i + 1] += v[i];
    }
    return Object.values(m);
  };
  out.push('## 每个首领：伤害从哪来', '', '首领战里对这个首领打掉的血，按来源。召唤物算在召唤它的技能上。', '');
  for (const [, l] of group(F, (x) => x.k + '|' + x.c)) {
    const rows = fold(l, (a) => a);
    share('### ' + N.boss(l[0].k) + ' · ' + N.cls(l[0].c) + '（' + l.length + ' 场）', rows, sum(rows.map((r) => r[4])), sum(l.map((x) => x.t)) / 60);
  }
  out.push('## 每个职业：清图时伤害从哪来', '', '各次进区加起来（含首领）。「出手 / 分」按待在区里的时间算，跑路也算在内。', '');
  for (const [c, l] of group(A, (x) => x.c)) {
    const rows = fold(l, (a) => [a[0], a[1], a[2] + a[3] + a[4], a[5] + a[6] + a[7]]);
    share('### ' + N.cls(c) + '（' + l.length + ' 次，' + f1(sum(l.map((x) => x.t)) / 60) + ' 分钟）', rows, sum(rows.map((r) => r[4])), sum(l.map((x) => x.t)) / 60);
  }
  // 累计：丢掉的旧记录也在里面
  if (!opt.boss && opt.tier === undefined && !since) {
    const T = {};
    for (const s of o.slots) for (const c in s.d.t) if (!opt.cls || opt.cls === c) for (const id in s.d.t[c]) {
      const q = (T[c] || (T[c] = {}))[id] || (T[c][id] = [0, 0, 0, 0]);
      s.d.t[c][id].forEach((v, i) => (q[i] += v));
    }
    out.push('## 累计（含满了以后丢掉的旧记录）', '');
    out.push(table(['职业', '伤害前几名', '出手最多'], Object.keys(T).map((c) => {
      const L = Object.entries(T[c]), D = sum(L.map((x) => x[1][3]));
      return [N.cls(c), L.slice().sort((a, b) => b[1][3] - a[1][3]).slice(0, 6).map((x) => N.skill(x[0]) + ' ' + pct(x[1][3], D)).join('、'), L.slice().sort((a, b) => b[1][0] - a[1][0]).filter((x) => x[1][0]).slice(0, 6).map((x) => N.skill(x[0]) + ' ' + x[1][0]).join('、')];
    })), '');
  }

  // ---------- 区域 ----------
  out.push('## 各区域', '', '用时是一次进区待的游戏秒数（中途走了的也算）。', '');
  out.push(
    table(
      ['区域', '层级', '职业', '次数', '中位用时', '最快–最慢', '平均击杀（小怪 / 精英 / 首领）', '倒下', '等级'],
      [...group(A, (x) => [x.z, x.a, x.ti, x.c].join('|'))].sort((a, b) => a[1][0].ti - b[1][0].ti || a[1][0].lv - b[1][0].lv).map(([, l]) => {
        const t = l.map((x) => x.t), x = l[0];
        return [N.area(x.z, x.a), x.ti, N.cls(x.c), l.length, f1(quant(t, 0.5)), f1(Math.min(...t)) + '–' + f1(Math.max(...t)), [0, 1, 2].map((i) => f1(sum(l.map((y) => y.k[i])) / l.length)).join(' / '), sum(l.map((y) => (y.d || []).length)), Math.min(...l.map((y) => y.L[0])) + '–' + Math.max(...l.map((y) => y.L[1]))];
      })
    ),
    ''
  );
  const M = A.flatMap((x) => (x.m || []).map((m) => ({ id: m[0], t: m[1], c: x.c, ti: x.ti })));
  if (M.length) out.push('### 小首领', '', table(['小首领', '层级', '职业', '次数', '中位用时（从它醒来）'], [...group(M, (m) => [m.id, m.ti, m.c].join('|')).values()].map((l) => [N.mini(l[0].id), l[0].ti, N.cls(l[0].c), l.length, f1(quant(l.map((m) => m.t), 0.5))])), '');
  const D = A.flatMap((x) => (x.d || []).map((d) => ({ by: d[1], z: x.z, a: x.a, ti: x.ti, c: x.c })));
  out.push('## 倒下 ' + D.length + ' 次', '');
  if (D.length) out.push(table(['被谁打倒', '哪里', '层级', '职业', '次数'], [...group(D, (d) => [d.by, d.z, d.a, d.ti, d.c].join('|')).values()].sort((a, b) => b.length - a.length).map((l) => [N.by(l[0].by), N.area(l[0].z, l[0].a), l[0].ti, N.cls(l[0].c), l.length])), '');
  return out.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const av = process.argv.slice(2), opt = {};
  let file = null, json = false;
  for (let i = 0; i < av.length; i++) {
    if (av[i] === '--json') json = true;
    else if (av[i] === '--class') opt.cls = av[++i];
    else if (av[i] === '--tier') opt.tier = +av[++i];
    else if (av[i] === '--boss') opt.boss = av[++i];
    else if (av[i] === '--since') opt.since = av[++i];
    else file = av[i];
  }
  try {
    const o = decode(fs.readFileSync(file || 0, 'utf8'));
    console.log(json ? JSON.stringify(o, null, 1) : report(o, opt));
  } catch (e) {
    console.error('读不了：' + e.message);
    process.exit(1);
  }
}
