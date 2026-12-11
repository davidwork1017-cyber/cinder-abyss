// 试听包：从 build.mjs 的输出（<buildDir>/<slot>_<take>.wav/.json）做小的 m4a 给人听。
// 用法：node tools/music/listen.mjs <buildDir> <outDir> <picks.json> [只做这些前缀的 take，逗号分隔]
//   picks.json = { "explore": "ash_explore_take01", "fight": "...", "boss": "...", "bosskill": "...", "death": "..." }（推荐的那一组）
// 产出：
//   previews/<id>.m4a          每个 take 一个循环（短音乐整段）
//   seams/<id>_seam.m4a        循环结尾 8 s → 接回开头 8 s（接缝在第 8 秒）
//   x3/<id>_x3.m4a             推荐的那几首连放 3 遍（两个接缝）
//   demo/lockstep.m4a          探索 → 战斗 → 首领 → 打死首领 → 回到探索，按游戏里的规则在拍点 / 小节线上切（和 js/music-rec.js 同样的斜坡）
//   demo/death.m4a             探索 → 战斗 → 倒下 → 复活回到探索
//   demo/switch.m4a            探索 ↔ 战斗 ↔ 首领来回切
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { FF, SR, decode, writeWav, ffmpegInfo } from './lib.mjs';

const [dir, out, picksFile, onlyArg] = process.argv.slice(2);
const only = onlyArg ? onlyArg.split(',') : null;
const picks = JSON.parse(fs.readFileSync(picksFile, 'utf8'));
for (const d of ['previews', 'seams', 'x3', 'demo']) fs.mkdirSync(path.join(out, d), { recursive: true });
const tmp = path.join(out, '.tmp.wav');
function m4a(chs, file, kbps = 128) {
  writeWav(tmp, chs);
  execFileSync(FF, ['-v', 'error', '-y', '-i', tmp, '-c:a', 'aac', '-b:a', kbps + 'k', '-movflags', '+faststart', file]);
  fs.unlinkSync(tmp);
}
const load = (id) => ({ meta: JSON.parse(fs.readFileSync(path.join(dir, id + '.json'))), chs: decode(path.join(dir, id + '.wav')) });
const loopOf = (t) => (t.meta.loopEnd ? t.chs.map((c) => c.subarray(t.meta.loopStart, t.meta.loopEnd)) : t.chs);
console.log('ffmpeg', ffmpegInfo().version);

// take 的 id：<slot>_takeNN（AI）或 <slot>_cc0_<名字>（CC0 规格做的）
const ids = fs.readdirSync(dir).filter((f) => /_(take\d+|cc0_[a-z0-9_]+)\.json$/.test(f) && (!only || only.some((p) => f.startsWith(p)))).map((f) => f.replace('.json', '')).sort();
for (const id of ids) {
  const t = load(id), L = loopOf(t);
  m4a(L, path.join(out, 'previews', id + '.m4a'), 112);
  if (t.meta.loopEnd) {
    const n = L[0].length, w = 8 * SR;
    m4a(L.map((c) => { const o = new Float32Array(2 * w); o.set(c.subarray(n - w), 0); o.set(c.subarray(0, w), w); return o; }), path.join(out, 'seams', id + '_seam.m4a'), 112);
    if (Object.values(picks).includes(id)) m4a(L.map((c) => { const o = new Float32Array(3 * n); for (let k = 0; k < 3; k++) o.set(c, k * n); return o; }), path.join(out, 'x3', id + '_x3.m4a'), 112);
  }
}

// 同步演示：和游戏一样，三首从 t0 一起跑（战斗 / 首领循环是探索的一半），只动增益
function demo(file, events, dur) {
  const T = { explore: load(picks.explore), fight: load(picks.fight), boss: load(picks.boss || picks.fight) }; // 没有首领曲：游戏里首领战接着放战斗曲
  const S = { bosskill: load(picks.bosskill), death: load(picks.death) };
  const n = Math.round(dur * SR), mix = [new Float32Array(n), new Float32Array(n)];
  const bpm = T.explore.meta.bpm, beat = 60 / bpm, bar = beat * T.explore.meta.beatsPerBar;
  const nextGrid = (t, step) => Math.ceil(t / step - 1e-9) * step;
  // 增益包络：每首一串 [t, v] 拐点（线性）
  const env = { explore: [[0, 0], [2, 1]], fight: [[0, 0]], boss: [[0, 0]] };
  const set = (k, a, b, v) => { const e = env[k]; const last = e[e.length - 1]; e.push([a, valAt(e, a)], [b, v]); void last; };
  function valAt(e, t) { let v = e[0][1]; for (let i = 0; i < e.length; i++) { if (e[i][0] <= t) v = e[i][1]; if (i + 1 < e.length && e[i][0] <= t && e[i + 1][0] > t) return e[i][1] + ((e[i + 1][1] - e[i][1]) * (t - e[i][0])) / (e[i + 1][0] - e[i][0]); } return v; }
  const stings = [];
  const log = [];
  let cur = 'explore';
  for (const ev of events) {
    if (ev.to) {
      const down = { explore: 0, fight: 1, boss: 2 }[ev.to] < { explore: 0, fight: 1, boss: 2 }[cur || 'explore'] || cur === null;
      const at = nextGrid(ev.t + 0.05, down ? bar : beat);
      for (const k in env) set(k, at, at + beat, k === ev.to ? 1 : 0);
      log.push((ev.t.toFixed(1) + ' s 请求 ' + ev.to + ' → ' + at.toFixed(2) + ' s 切（' + (down ? '小节线' : '拍点') + '）'));
      cur = ev.to;
    }
    if (ev.sting) {
      const fade = ev.sting === 'death' ? 1.5 : 0.5;
      for (const k in env) set(k, ev.t, ev.t + fade, 0);
      stings.push([ev.t + 0.3, ev.sting]);
      log.push(ev.t.toFixed(1) + ' s ' + ev.sting + '：音乐 ' + fade + ' s 降下去，' + (ev.t + 0.3).toFixed(2) + ' s 放短音乐');
      cur = null;
    }
  }
  for (const k in T) {
    const L = loopOf(T[k]), m = L[0].length, e = env[k];
    for (let i = 0; i < n; i++) {
      if ((i & 63) === 0) var g = valAt(e, i / SR);
      if (g === 0) continue;
      const j = i % m;
      mix[0][i] += L[0][j] * g; mix[1][i] += L[1][j] * g;
    }
  }
  for (const [t, k] of stings) {
    const s = S[k].chs, a = Math.round(t * SR);
    for (let i = 0; i < s[0].length && a + i < n; i++) { mix[0][a + i] += s[0][i]; mix[1][a + i] += s[1][i]; }
  }
  const fo = 3 * SR;
  for (let i = 0; i < fo; i++) { const g = i / fo; mix[0][n - 1 - i] *= g; mix[1][n - 1 - i] *= g; }
  m4a(mix, file, 128);
  return log;
}
const logA = demo(path.join(out, 'demo', 'lockstep.m4a'), [{ t: 18, to: 'fight' }, { t: 40, to: 'boss' }, { t: 62, sting: 'bosskill' }, { t: 62 + 0.3 + (picks.stingLen || 5.2) + 2, to: 'explore' }], 84);
const logB = demo(path.join(out, 'demo', 'death.m4a'), [{ t: 16, to: 'fight' }, { t: 34, sting: 'death' }, { t: 44, to: 'explore' }], 62);
// 来回切：探索 ↔ 战斗 ↔ 首领（往上在拍点、往下在小节线）
const logC = demo(path.join(out, 'demo', 'switch.m4a'), [{ t: 14, to: 'fight' }, { t: 28, to: 'explore' }, { t: 42, to: 'fight' }, { t: 54, to: 'boss' }, { t: 70, to: 'fight' }, { t: 84, to: 'explore' }], 100);
fs.writeFileSync(path.join(out, 'demo', 'timeline.txt'), 'lockstep.m4a\n' + logA.join('\n') + '\n\ndeath.m4a\n' + logB.join('\n') + '\n\nswitch.m4a\n' + logC.join('\n') + '\n');
console.log(logA.join('\n') + '\n' + logB.join('\n') + '\n' + logC.join('\n'));
