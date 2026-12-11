// 从 AI 生成的 take 做出游戏用的循环 / 短音乐：找拍、选循环起点、首尾折叠、加前后余量、归一化、编码 Opus + AAC、验证。
// 用法：node tools/music/build.mjs <cinder-ai-src/music> <outDir> <slot/take ...>   例：ash_explore/take01 sting_death/take03
//   每个 take 写 <outDir>/<slot>_<take>.{wav,ogg,m4a,json}。wav = 编码前的 float 母带（含前后余量）。
//   CC0 曲子：参数给一个规格 JSON 的路径（以 .json 结尾），见下面的 loadCc0()。规格和音频都放在仓库外面。
//   AI take 只想从某一段里取循环：<slot/take>@<起>-<止>（源文件秒数），比如 storm_explore/take04@80-144.3（前面有很长的铺垫和一段静音）。
// ffmpeg：$FFMPEG 或 PATH（见 lib.mjs），用到的版本打印在输出和 json 里。
// 文件布局：[循环最后 PRE 帧] + 循环 L 帧 + [循环开头 TAIL 帧]，loopStart = PRE、loopEnd = PRE + L（48 kHz 帧）。
//   编解码器在文件头尾多出来或少掉的几百个采样都落在循环外面；运行时再用 ref（loopStart 后面一段的指纹）对齐一次。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { ffmpegInfo, FF, SR, decode, writeWav, loudness, spectrum, onsetEnv, beatGrid, mono, fft, hann, stretch, truePeak, ENV_FPS } from './lib.mjs';
import { seamCheck } from './seam.mjs';

export const PRE = 12000, TAIL = 24000; // 0.25 s / 0.5 s
export const REF_N = 2048, ALIGN_R = 2048; // 指纹：loopStart 后头 1.5 s 里起音最尖的 2048 个采样（一阶差分）；运行时搜 ±2048
const TARGET_I = -17, TP_MAX = -1.5, CEIL_DB = -2.0, GR_MAX = 2.5; // 母带真峰值 −1.5（Opus / AAC 编完会冒 0.1–0.4 dB），限幅最多压 2.5 dB
// 编码后两种格式的真峰值都要 ≤ −1.0 dBTP（lib.mjs 的 truePeak，比 ffmpeg 摘要的一位小数准）；超了就把母带的真峰值上限设成母带实际真峰值减去超出的量再多 0.05 dB，重做归一化和编码（最多 4 次）
const CODEC_TP_MAX = -1.0;
// 槽位可以在 slots.json 里写 grMax（这个槽位的限幅最多压几 dB，默认 2.5）
const SLOTS = JSON.parse(fs.readFileSync(new URL('./slots.json', import.meta.url), 'utf8'));

// 50 ms 一帧：32 个对数频带 + 12 个音级（色度）
function features(x) {
  const N = 4096, hop = 2400, w = hann(N), re = new Float64Array(N), im = new Float64Array(N);
  const df = SR / N, nf = Math.floor((x.length - N) / hop);
  const edges = Array.from({ length: 33 }, (_, i) => 60 * Math.pow(8000 / 60, i / 32));
  const bands = [], chroma = [], rms = [];
  for (let f = 0; f < nf; f++) {
    const s = f * hop;
    let e = 0;
    for (let i = 0; i < N; i++) { re[i] = x[s + i] * w[i]; im[i] = 0; e += x[s + i] * x[s + i]; }
    fft(re, im);
    const b = new Float32Array(32), c = new Float32Array(12);
    for (let k = 2; k < N / 2; k++) {
      const fr = k * df, p = re[k] * re[k] + im[k] * im[k];
      if (fr >= 60 && fr < 8000) { let j = 0; while (edges[j + 1] <= fr) j++; b[j] += p; }
      if (fr >= 55 && fr < 2000) c[((Math.round(12 * Math.log2(fr / 440)) % 12) + 12 + 9) % 12] += p; // 0 = C
    }
    for (let j = 0; j < 32; j++) b[j] = Math.log10(b[j] + 1e-9);
    bands.push(b); chroma.push(c); rms.push(10 * Math.log10(e / N + 1e-12));
  }
  return { hop, bands, chroma, rms };
}
const cos = (a, b) => { let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; } return ab / Math.sqrt(aa * bb + 1e-20); };

// 下拍：按拍位（小节里第几拍）统计起音强度和和声变化（色度新颖度），两者归一化相加
function downbeat(env, F, g, bpb, beatS) {
  const score = new Float64Array(bpb), on = new Float64Array(bpb), nov = new Float64Array(bpb);
  const nBeats = Math.floor((env.length / ENV_FPS - g.phaseS) / beatS) - 1;
  const chromaAt = (t0, t1) => {
    const c = new Float32Array(12);
    for (let f = Math.floor((t0 * SR) / F.hop); f < Math.min(F.chroma.length, Math.floor((t1 * SR) / F.hop)); f++) for (let j = 0; j < 12; j++) c[j] += F.chroma[f][j];
    return c;
  };
  let prev = null;
  for (let k = 0; k < nBeats; k++) {
    const t = g.phaseS + k * beatS, p = k % bpb;
    const i = Math.round(t * ENV_FPS);
    for (let d = -2; d <= 2; d++) on[p] += env[i + d] || 0;
    const c = chromaAt(t, t + beatS);
    if (prev) nov[p] += 1 - cos(c, prev);
    prev = c;
  }
  const mOn = on.reduce((a, b) => a + b) / bpb, mNov = nov.reduce((a, b) => a + b) / bpb;
  for (let p = 0; p < bpb; p++) score[p] = on[p] / mOn + nov[p] / mNov;
  const db = score.indexOf(Math.max(...score));
  const rest = (score.reduce((a, b) => a + b) - score[db]) / (bpb - 1);
  return { pos: db, conf: score[db] / rest, on: Array.from(on, (v) => +(v / mOn).toFixed(2)), nov: Array.from(nov, (v) => +(v / mNov).toFixed(2)) };
}

// 指纹放在哪：loopStart 后 [0.05, 1.5] s 里一阶差分能量最大的 2048 帧窗（起音尖，相关峰窄，不会差几个采样）
function refPos(m, s0) {
  let best = -1, bp = s0 + 2400;
  for (let p = s0 + 2400; p + REF_N < s0 + 72000 && p + REF_N < m.length; p += 256) {
    let e = 0;
    for (let i = p + 1; i < p + REF_N; i++) { const d = m[i] - m[i - 1]; e += d * d; }
    if (e > best) (best = e), (bp = p);
  }
  return bp;
}
function ref(m, at) {
  const d = new Float32Array(REF_N);
  let mx = 0;
  for (let i = 0; i < REF_N; i++) { d[i] = m[at + i] - m[at + i - 1]; mx = Math.max(mx, Math.abs(d[i])); }
  const q = new Int8Array(REF_N);
  for (let i = 0; i < REF_N; i++) q[i] = Math.round((127 * d[i]) / (mx || 1));
  return Buffer.from(q.buffer).toString('base64');
}
// 和运行时（js/music-rec.js 的 align）同一种算法：一阶差分后在 at ± R 里找和指纹归一化相关最大的偏移；
// 和 0 偏移只差 0.002 以内时取 0（Opus 在两个浏览器里都是精确的，别被相邻的次峰拉偏）
export function alignOffset(m, refB64, at, R = ALIGN_R) {
  const qb = Buffer.from(refB64, 'base64'), q = new Int8Array(qb.buffer, qb.byteOffset, qb.length); // 小 Buffer 来自共享池，要带 byteOffset
  let qq = 0;
  for (let i = 0; i < q.length; i++) qq += q[i] * q[i];
  const corrAt = (d) => {
    const s = at + d;
    if (s < 1 || s + q.length > m.length) return -2;
    let xy = 0, xx = 0;
    for (let i = 0; i < q.length; i++) { const v = m[s + i] - m[s + i - 1]; xy += v * q[i]; xx += v * v; }
    return xy / Math.sqrt(xx * qq + 1e-20);
  };
  let best = -2, bo = 0;
  for (let d = -R; d <= R; d++) { const c = corrAt(d); if (c > best) (best = c), (bo = d); }
  const c0 = corrAt(0);
  if (bo !== 0 && c0 >= best - 0.002) (bo = 0), (best = c0);
  return { off: bo, corr: best };
}

function encode(wav, base) {
  execFileSync(FF, ['-v', 'error', '-y', '-i', wav, '-c:a', 'libopus', '-b:a', '96k', '-vbr', 'on', '-application', 'audio', '-map_metadata', '-1', base + '.ogg']);
  execFileSync(FF, ['-v', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-map_metadata', '-1', base + '.m4a']);
}

function verifyEncoded(base, meta, master) {
  const out = {};
  for (const ext of ['ogg', 'm4a']) {
    const f = base + '.' + ext;
    const d = decode(f);
    const m = mono(d);
    const a = alignOffset(m, meta.ref, meta.refAt);
    const lu = loudness(f);
    const r = { bytes: fs.statSync(f).size, frames: d[0].length, dFrames: d[0].length - meta.frames, off: a.off, refCorr: +a.corr.toFixed(4), I: lu.I, TP: lu.TP, tpOwn: +truePeak(d).db.toFixed(2) };
    // 和母带比（对齐后），循环区域的相关
    const s0 = meta.loopStart + a.off;
    if (meta.loopEnd) {
      let xy = 0, xx = 0, yy = 0;
      for (let i = 0; i < meta.loopEnd - meta.loopStart; i += 7) { const x = m[s0 + i] || 0, y = master[meta.loopStart + i]; xy += x * y; xx += x * x; yy += y * y; }
      r.masterCorr = +(xy / Math.sqrt(xx * yy)).toFixed(4);
      r.seam = seamCheck(d.map((c) => c.subarray(s0, s0 + meta.loopEnd - meta.loopStart)), meta.loopEnd - meta.loopStart, SR, meta.bars);
    }
    out[ext] = r;
  }
  return out;
}


// 前瞻限幅（环形：循环首尾当成接在一起，接缝不受影响）。增益 = 需要的衰减先做 2W 的滑动最小、再做 W 的滑动平均，
// 峰值处一定压够、包络平滑（W = 5 ms，约 200 Hz 以下不会被调制得太明显）。返回最大压缩量（dB）
// tpPer：每个采样位置的 4 倍过采样峰（truePeak(..., true)），给了就按真峰值压，不给就按采样峰值压（原来的做法）
function limit(chs, gainLin, ceilLin, circular, tpPer = null) {
  const n = chs[0].length, W = 240;
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (tpPer ? tpPer[i] : Math.max(Math.abs(chs[0][i]), Math.abs(chs[1][i]))) * gainLin;
    need[i] = p > ceilLin ? ceilLin / p : 1;
  }
  const at = (a, i) => (circular ? a[((i % n) + n) % n] : a[Math.max(0, Math.min(n - 1, i))]);
  // 滑动最小（单调队列）
  const mn = new Float32Array(n), q = [];
  for (let i = -W; i < n + W; i++) {
    const v = at(need, i);
    while (q.length && q[q.length - 1][1] >= v) q.pop();
    q.push([i, v]);
    while (q[0][0] < i - 2 * W) q.shift();
    const c = i - W;
    if (c >= 0 && c < n) mn[c] = q[0][1];
  }
  const g = new Float32Array(n);
  let acc = 0;
  for (let i = -W; i < W; i++) acc += at(mn, i);
  let maxGr = 1;
  for (let i = 0; i < n; i++) {
    g[i] = acc / (2 * W);
    if (g[i] < maxGr) maxGr = g[i];
    acc += at(mn, i + W) - at(mn, i - W);
  }
  for (const ch of chs) for (let i = 0; i < n; i++) ch[i] *= g[i] * gainLin;
  return -20 * Math.log10(maxGr);
}
// 响度到 −17 LUFS、母带真峰值 ≤ −1.5 dBTP：先算增益，峰值超了就限幅（最多 grMax），还不够就整体再降
// o.tpMax / o.grMax 覆盖默认值；o.tp = true 时限幅器按真峰值（4 倍过采样）检测。按采样峰值检测时，高频多的曲子真峰值会比采样峰值高
// 0.5 dB 以上，限幅器压到 −2 dBFS 了真峰值还超，循环只好整体降增益，最后限幅器根本没动（坠星裂谷战斗曲 −21.4 LUFS 就是这样）。
function normalize(chs, circular, tmp, o = {}) {
  const tpMax = o.tpMax != null ? o.tpMax : TP_MAX, grMax = o.grMax != null ? o.grMax : GR_MAX, ceilDb = CEIL_DB + (tpMax - TP_MAX);
  // 给了 tpMax / tp（新做法）时真峰值用 truePeak 量（精确到 0.01 dB）；默认路径保持原样，老曲子重做出来逐字节一样
  const precise = o.tpMax != null || !!o.tp;
  const measure = (c) => { const lu = loudness(c, tmp); if (precise) lu.TP = truePeak(c, false, circular).db; return lu; };
  const lu0 = measure(chs);
  const tpPer = o.tp ? truePeak(chs, true, circular).per : null;
  // 起点：−17 LUFS，但不超过「真峰值上限 + 最大限幅量」能给的增益（很尖的短音乐会落在 −17 以下，记在 json 里）
  let gain = Math.min(TARGET_I - lu0.I, tpMax - lu0.TP + grMax), gr = 0;
  const orig = chs.map((c) => c.slice());
  for (let it = 0; it < 16; it++) {
    const work = orig.map((c) => c.slice());
    const peakOver = lu0.TP + gain - tpMax;
    gr = peakOver > 0 ? limit(work, Math.pow(10, gain / 20), Math.pow(10, ceilDb / 20), circular, tpPer) : (work.forEach((c) => { const k = Math.pow(10, gain / 20); for (let i = 0; i < c.length; i++) c[i] *= k; }), 0);
    const lu = measure(work);
    if (lu.TP <= tpMax && gr <= grMax + 0.01) {
      work.forEach((c, j) => chs[j].set(c));
      const r = { gainDb: +gain.toFixed(2), grDb: +gr.toFixed(2), in: lu0, out: lu, iter: it };
      if (o.tp) r.detector = 'truePeak';
      if (o.tpMax != null) r.tpMax = +tpMax.toFixed(2);
      if (o.grMax != null) r.grMax = grMax;
      return r;
    }
    gain -= lu.TP > tpMax ? lu.TP - tpMax + 0.1 : Math.max(0.2, gr - grMax);
  }
  throw new Error('归一化 16 次没收敛');
}
// 限幅压了多少、压的时间占比（看会不会听得出「抽」）：增益曲线 = 处理后 / 处理前（只在处理前够响的采样上算）
function grStats(before, after, gainDb) {
  const k = Math.pow(10, gainDb / 20), n = before[0].length, hist = { over1: 0, over2: 0, over3: 0 };
  let cnt = 0, sum = 0;
  for (let i = 0; i < n; i += 4) {
    const b = Math.max(Math.abs(before[0][i]), Math.abs(before[1][i])) * k;
    if (b < 0.05) continue;
    const a = Math.max(Math.abs(after[0][i]), Math.abs(after[1][i]));
    const gr = Math.max(0, 20 * Math.log10(b / (a || 1e-9)));
    cnt++; sum += gr;
    if (gr > 1) hist.over1++;
    if (gr > 2) hist.over2++;
    if (gr > 3) hist.over3++;
  }
  return { meanDb: +(sum / (cnt || 1)).toFixed(3), pctOver1Db: +((100 * hist.over1) / (cnt || 1)).toFixed(2), pctOver2Db: +((100 * hist.over2) / (cnt || 1)).toFixed(2), pctOver3Db: +((100 * hist.over3) / (cnt || 1)).toFixed(2) };
}

// CC0 源的规格（JSON，放在仓库外面）：
// { "slot": "frost_explore", "take": "cc0_crystal_glades",
//   "source": { "path": "<下载的文件>", "sha256": "<下载文件的 sha256，不对就停>", "title", "author", "page", "download_url", "licence", "snapshot": {...}, "retrieved" },
//   "window": [起, 止]（源文件里的秒数，循环只从这一段里取；短音乐不用）,
//   "semitones": -1（可选，重采样移调：asetrate + soxr，长度跟着变，没有时间拉伸）,
//   "shelf": { "f": 5000, "g": -2, "w": 0.6 }（可选，ffmpeg highshelf，Q 宽度）,
//   "beatless": true（没有稳定拍子：不找拍、不拉速度，循环起点按 1 拍一个候选在 window 里排，打分和接缝检查跟 AI 的一样）,
//   "candStepBeats": 0.25（可选，beatless 时候选起点的间隔，单位拍，默认 1）,
//   "skip": [76, 77]（可选，跳过这些候选号，和 MUSIC_SKIP 一样；试出来的跳过名单写在这里，重做时选到同一个起点）,
//   "sting": { "startS": 0, "endS": 7.6, "fadeS": 0.15 }（短音乐：在源文件的哪里截、结尾淡出多长；没写的按自动规则） }
const sha256File = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function loadCc0(specFile) {
  const sp = JSON.parse(fs.readFileSync(specFile, 'utf8'));
  const got = sha256File(sp.source.path);
  if (got !== sp.source.sha256) throw new Error(specFile + '：源文件 sha256 不对（' + got + '）');
  const st = sp.semitones || 0, ratio = Math.pow(2, st / 12);
  const af = ['aresample=' + SR + ':resampler=soxr'];
  if (st) af.push('asetrate=' + (SR * ratio).toFixed(6), 'aresample=' + SR + ':resampler=soxr');
  if (sp.shelf) af.push('highshelf=f=' + sp.shelf.f + ':g=' + sp.shelf.g + ':t=q:w=' + (sp.shelf.w || 0.6));
  const chs = decode(sp.source.path, SR, af.join(','));
  const { path: _p, ...src } = sp.source; // 机器上的路径不写进 json
  // file = 上游的文件名（下载地址的最后一段），不是本机存的名字
  const file = sp.source.download_url ? decodeURIComponent(sp.source.download_url.split('/').pop()) : path.basename(sp.source.path);
  return { sp, chs, af: af.join(','), timeScale: 1 / ratio, src: { kind: 'cc0', file, ...src, sha256: got } };
}

export function buildTake(src, outDir, id) {
  let slot, take, chs, meta, cc = null, winS = null;
  if (id.endsWith('.json')) {
    cc = loadCc0(id);
    slot = cc.sp.slot; take = cc.sp.take;
    if (cc.sp.window) winS = cc.sp.window.map((t) => t * cc.timeScale);
    chs = cc.chs;
    meta = { slot, take, seed: null, src: cc.src, cc0: { window: cc.sp.window || null, semitones: cc.sp.semitones || 0, shelf: cc.sp.shelf || null, beatless: !!cc.sp.beatless, sting: cc.sp.sting || null, filter: cc.af }, ffmpeg: ffmpegInfo(), sr: SR };
  } else {
    const [id0, w] = id.split('@');
    [slot, take] = id0.split('/');
    if (w) winS = w.split('-').map(Number);
    const takeMeta = JSON.parse(fs.readFileSync(path.join(src, slot, take + '.json'), 'utf8'));
    chs = decode(path.join(src, slot, take + '.flac'));
    meta = { slot, take, seed: takeMeta.seed, src: { file: slot + '/' + take + '.flac', sha256: takeMeta.file_sha256 }, ffmpeg: ffmpegInfo(), sr: SR };
    if (winS) meta.window = winS;
  }
  const S = SLOTS[slot];
  if (!S) throw new Error('slots.json 里没有 ' + slot);
  const base = path.join(outDir, slot + '_' + take);
  // 循环只从 window（源文件秒数，移调 / 拉速度后按长度换算）里取
  let win = winS ? winS.map((t) => Math.round(t * SR)) : null;
  const skipKey = slot + '/' + take;
  let layout;
  if (!S.sting && cc && cc.sp.beatless) {
    // 没有稳定拍子的铺底：不找拍；候选起点从 window 开头起每拍一个，和 AI 的一样按「开头和循环结束后那一段像不像」打分，取第一个接缝检查通过的
    const L = S.frames, beatS = 60 / S.bpm, barS = beatS * S.beatsPerBar;
    const x = mono(chs), n = win ? Math.min(win[1], x.length) : x.length;
    const F = features(x);
    const X = Math.round(beatS * SR);
    const winF = Math.round(((beatS + 2 * barS) * SR) / F.hop);
    const cands = [];
    for (let k = 0; ; k++) {
      const s = (win ? win[0] : 0) + Math.round(k * (cc.sp.candStepBeats || 1) * beatS * SR);
      if (s + L + X + Math.round(2 * barS * SR) > n) break;
      const f0 = Math.round(s / F.hop), f1 = Math.round((s + L) / F.hop);
      if (f1 + winF > F.bands.length) break;
      let cb = 0, cc2 = 0, dl = 0;
      for (let j = 0; j < winF; j++) { cb += cos(F.bands[f0 + j], F.bands[f1 + j]); cc2 += cos(F.chroma[f0 + j], F.chroma[f1 + j]); dl += Math.abs(F.rms[f0 + j] - F.rms[f1 + j]); }
      cb /= winF; cc2 /= winF; dl /= winF;
      cands.push({ k, s, score: +(0.5 * cb + 0.5 * cc2 - 0.05 * dl).toFixed(4), bands: +cb.toFixed(3), chroma: +cc2.toFixed(3), dDb: +dl.toFixed(2) });
    }
    if (!cands.length) throw new Error(id + '：window 太短，放不下 ' + (L / SR).toFixed(1) + ' s 的循环');
    cands.sort((a, b) => b.score - a.score);
    const foldAt = (c) => chs.map((ch) => {
      const o = ch.slice(c.s, c.s + L);
      for (let i = 0; i < X; i++) { const a = (Math.PI / 2) * (i / X); o[i] = ch[c.s + i] * Math.sin(a) + ch[c.s + L + i] * Math.cos(a); }
      return o;
    });
    let c = cands[0], loop = null;
    const tried = [];
    const skip = new Set(String(process.env.MUSIC_SKIP || '').split(',').filter((x) => x.startsWith(skipKey + ':')).map((x) => +x.split(':')[1]).concat(cc.sp.skip || []));
    for (const c1 of cands.filter((x) => !skip.has(x.k)).slice(0, 10)) {
      const lp = foldAt(c1), sc = seamCheck(lp, L, SR, S.bars);
      tried.push({ k: c1.k, score: c1.score, ok: sc.ok });
      if (sc.ok) { c = c1; loop = lp; break; }
    }
    if (!loop) loop = foldAt(c);
    meta.tempo = { beatless: true };
    meta.loop = { startS: +(c.s / SR).toFixed(4), srcStartS: +(c.s / SR / cc.timeScale).toFixed(4), bars: S.bars, frames: L, fold: X, cand: c, rank: cands.indexOf(c) + 1, tried, nCands: cands.length };
    layout = loop;
    meta.loopStart = PRE; meta.loopEnd = PRE + L; meta.bars = S.bars; meta.bpm = S.bpm; meta.beatsPerBar = S.beatsPerBar; meta.zone = S.zone; meta.state = S.state;
  } else if (!S.sting) {
    const L = S.frames, beatS = 60 / S.bpm, barS = beatS * S.beatsPerBar;
    let env = onsetEnv(mono(chs));
    let g = beatGrid(env, S.bpm);
    meta.tempo = { measured: +g.bpm.toFixed(3), errPct: +g.errPct.toFixed(3), wobbleMs: Math.round(g.wobbleMs) };
    if (Math.abs(g.errPct) >= 0.02) {
      // 拉到名义节拍（音高跟着变 errPct %，0.1 % ≈ 1.7 音分）
      const ratio = g.bpm / S.bpm;
      chs = stretch(chs, ratio);
      env = onsetEnv(mono(chs));
      g = beatGrid(env, S.bpm);
      meta.tempo.stretched = true;
      meta.tempo.after = +g.bpm.toFixed(3);
      if (win) win = winS.map((t) => Math.round(t * ratio * SR));
    }
    const x = mono(chs), n = x.length;
    const F = features(x);
    const db = downbeat(env, F, g, S.beatsPerBar, beatS);
    meta.downbeat = db;
    const first = g.phaseS + db.pos * beatS; // 第一个下拍（秒）
    const X = Math.round(beatS * SR); // 折叠长度：1 拍
    const winF = Math.round(((beatS + 2 * barS) * SR) / F.hop);
    const cands = [];
    for (let k = 1; ; k++) {
      const s = Math.round((first + k * barS) * SR);
      if (win && s < win[0]) continue;
      if (s + L + X + Math.round(2 * barS * SR) > (win ? Math.min(win[1], n) : n)) break;
      const f0 = Math.round(s / F.hop), f1 = Math.round((s + L) / F.hop);
      if (f1 + winF > F.bands.length) break; // 特征帧在文件尾少一个 FFT 窗
      let cb = 0, cc = 0, dl = 0;
      for (let j = 0; j < winF; j++) { cb += cos(F.bands[f0 + j], F.bands[f1 + j]); cc += cos(F.chroma[f0 + j], F.chroma[f1 + j]); dl += Math.abs(F.rms[f0 + j] - F.rms[f1 + j]); }
      cb /= winF; cc /= winF; dl /= winF;
      cands.push({ k, s, score: +(0.5 * cb + 0.5 * cc - 0.05 * dl).toFixed(4), bands: +cb.toFixed(3), chroma: +cc.toFixed(3), dDb: +dl.toFixed(2) });
    }
    if (!cands.length) throw new Error(id + '：太短，放不下 ' + (L / SR).toFixed(1) + ' s 的循环');
    cands.sort((a, b) => b.score - a.score);
    // 折叠：循环开头 X 帧 = 原来的开头淡入 + 循环结束后接着的那段淡出（等功率），这样尾音和混响带进开头
    const foldAt = (c) => chs.map((ch) => {
      const o = ch.slice(c.s, c.s + L);
      for (let i = 0; i < X; i++) {
        const a = (Math.PI / 2) * (i / X);
        o[i] = ch[c.s + i] * Math.sin(a) + ch[c.s + L + i] * Math.cos(a);
      }
      return o;
    });
    // 按得分从高到低试，取第一个接缝检查通过的（最多 10 个）；都不过就用得分最高的，json 里 seamMaster.ok = false
    let c = cands[0], loop = null, tried = [];
    // MUSIC_SKIP='<slot>/<take>:<k>,…'：跳过某个候选（比如母带和 Opus 的接缝过了、AAC 的差一点），用下一个
    const skip = new Set(String(process.env.MUSIC_SKIP || '').split(',').filter((x) => x.startsWith(skipKey + ':')).map((x) => +x.split(':')[1]));
    for (const cc of cands.filter((x) => !skip.has(x.k)).slice(0, 10)) {
      const lp = foldAt(cc), sc = seamCheck(lp, L, SR, S.bars);
      tried.push({ k: cc.k, score: cc.score, ok: sc.ok });
      if (sc.ok) { c = cc; loop = lp; break; }
    }
    if (!loop) loop = foldAt(c);
    meta.loop = { startS: +(c.s / SR).toFixed(4), bars: S.bars, frames: L, fold: X, cand: c, rank: cands.indexOf(c) + 1, tried, nCands: cands.length };
    layout = loop.map((o) => { const y = new Float32Array(PRE + L + TAIL); y.set(o.subarray(L - PRE), 0); y.set(o, PRE); y.set(o.subarray(0, TAIL), PRE + L); return y; });
    meta.loopStart = PRE; meta.loopEnd = PRE + L; meta.bars = S.bars; meta.bpm = S.bpm; meta.beatsPerBar = S.beatsPerBar; meta.zone = S.zone; meta.state = S.state;
  } else {
    // 短音乐：去掉开头不到 −60 dB 的部分，结尾在比最响的 50 ms 低 50 dB 的地方（或 maxS）结束，最后 150 ms 余弦淡出
    const x = mono(chs), w = 2400, r = [];
    for (let s = 0; s + w <= x.length; s += w) { let e = 0; for (let i = s; i < s + w; i++) e += x[i] * x[i]; r.push(10 * Math.log10(e / w + 1e-12)); }
    const pk = Math.max(...r);
    let a = r.findIndex((v) => v > pk - 60);
    let b = r.length - 1;
    while (b > a && r[b] < pk - 50) b--;
    const st = (cc && cc.sp.sting) || {};
    const s0 = st.startS != null ? Math.round(st.startS * SR) : Math.max(0, a * w - 240);
    const e0 = Math.min(x.length, st.endS != null ? Math.round(st.endS * SR) : (b + 1) * w, s0 + Math.round(S.maxS * SR));
    const fade = Math.min(st.fadeS != null ? Math.round(st.fadeS * SR) : 7200, e0 - s0);
    layout = chs.map((ch) => { const o = ch.slice(s0, e0); for (let i = 0; i < fade; i++) o[o.length - 1 - i] *= Math.sin((Math.PI / 2) * (i / fade)); return o; });
    meta.cut = { startS: +(s0 / SR).toFixed(3), endS: +(e0 / SR).toFixed(3), lenS: +((e0 - s0) / SR).toFixed(3) };
    meta.loopStart = 0; meta.loopEnd = 0;
  }
  // 响度：循环（环形）或短音乐到 −17 LUFS，见 normalize()；循环的前后余量在归一化之后重新从循环里抄
  const pre = meta.loopEnd ? layout.map((y) => (y.length === S.frames ? y : y.slice(meta.loopStart, meta.loopEnd))) : layout;
  const nOpt = {};
  if (S.grMax != null) nOpt.grMax = S.grMax;
  for (let pass = 0; pass < 5; pass++) {
    let out = pre.map((c) => c.slice());
    let norm = normalize(out, !!meta.loopEnd, outDir, nOpt);
    // 按采样峰值限幅后还差 1 LU 以上（真峰值卡住了），改按真峰值检测再做一次，响的那个留下
    if (norm.out.I < TARGET_I - 1 && !nOpt.tp) {
      const o2 = pre.map((c) => c.slice()), n2 = normalize(o2, !!meta.loopEnd, outDir, { ...nOpt, tp: true });
      if (n2.out.I > norm.out.I + 0.2) (out = o2), (norm = n2), (nOpt.tp = true);
    }
    meta.norm = norm;
    if (norm.grDb > 0) meta.norm.grStats = grStats(pre, out, norm.gainDb);
    if (meta.loopEnd) {
      const L = meta.loopEnd - meta.loopStart;
      layout = out.map((o) => { const y = new Float32Array(PRE + L + TAIL); y.set(o.subarray(L - PRE), 0); y.set(o, PRE); y.set(o.subarray(0, TAIL), PRE + L); return y; });
      meta.seamMaster = seamCheck(out, L, SR, S.bars);
    } else layout = out;
    meta.gainDb = meta.norm.gainDb;
    meta.frames = layout[0].length;
    meta.master = { ...loudness(layout, outDir), ...spectrum(layout) };
    meta.master.hf4k = +meta.master.hf4k.toFixed(2); meta.master.centroid = Math.round(meta.master.centroid);
    meta.master.tpOwn = +truePeak(layout).db.toFixed(2);
    const m = mono(layout);
    meta.refAt = refPos(m, meta.loopStart);
    meta.ref = ref(m, meta.refAt);
    writeWav(base + '.wav', layout);
    encode(base + '.wav', base);
    meta.encoded = verifyEncoded(base, meta, m);
    const worst = Math.max(meta.encoded.ogg.tpOwn, meta.encoded.m4a.tpOwn);
    if (worst <= CODEC_TP_MAX) break;
    // 编码后真峰值超了 −1.0：母带上限 = 这次母带的实际真峰值再往下压超出的量 + 0.05 dB，重来
    nOpt.tpMax = +(Math.min(meta.master.tpOwn, nOpt.tpMax != null ? nOpt.tpMax : TP_MAX) - (worst - CODEC_TP_MAX) - 0.05).toFixed(2);
    meta.codecTpRetries = (meta.codecTpRetries || []).concat([{ worstDbtp: worst, newMasterTpMax: nOpt.tpMax }]);
    if (pass === 4) throw new Error(id + '：编码后真峰值压不到 ' + CODEC_TP_MAX + ' dBTP');
  }
  fs.writeFileSync(base + '.json', JSON.stringify(meta, null, 1));
  return meta;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const [src, outDir, ...ids] = process.argv.slice(2);
  fs.mkdirSync(outDir, { recursive: true });
  const info = ffmpegInfo();
  console.log('ffmpeg ' + info.version + ' · ' + info.libopus + ' · ' + info.path);
  for (const id of ids) {
    const t = Date.now();
    let M;
    try {
      M = buildTake(src, outDir, id);
    } catch (e) {
      console.log(id + ' · FAILED · ' + (e && e.message));
      continue;
    }
    const e = M.encoded;
    const sm = M.seamMaster ? ' · seam ' + (M.seamMaster.ok ? 'ok' : 'FAIL') + ' ' + JSON.stringify(M.seamMaster) : '';
    console.log(id + ' · ' + (M.loop ? 'start ' + M.loop.startS + 's score ' + M.loop.cand.score + (M.downbeat ? ' db pos ' + M.downbeat.pos + ' conf ' + M.downbeat.conf.toFixed(2) : ' (src ' + M.loop.srcStartS + ' s, beatless, rank ' + M.loop.rank + '/' + M.loop.nCands + ')') : 'cut ' + JSON.stringify(M.cut)) + ' · gain ' + M.gainDb + ' dB GR ' + M.norm.grDb + ' dB · I ' + M.master.I + ' TP ' + M.master.TP + sm);
    for (const x of ['ogg', 'm4a']) console.log('   ' + x + ' ' + JSON.stringify(e[x]));
    console.log('   ' + ((Date.now() - t) / 1000).toFixed(1) + ' s');
  }
}
