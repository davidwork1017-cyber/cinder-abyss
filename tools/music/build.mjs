// 从 AI 生成的 take 做出游戏用的循环 / 短音乐：找拍、选循环起点、首尾折叠、加前后余量、归一化、编码 Opus + AAC、验证。
// 用法：node tools/music/build.mjs <cinder-ai-src/music> <outDir> <slot/take ...>   例：ash_explore/take01 sting_death/take03
//   每个 take 写 <outDir>/<slot>_<take>.{wav,ogg,m4a,json}。wav = 编码前的 float 母带（含前后余量）。
// ffmpeg：$FFMPEG 或 PATH（见 lib.mjs），用到的版本打印在输出和 json 里。
// 文件布局：[循环最后 PRE 帧] + 循环 L 帧 + [循环开头 TAIL 帧]，loopStart = PRE、loopEnd = PRE + L（48 kHz 帧）。
//   编解码器在文件头尾多出来或少掉的几百个采样都落在循环外面；运行时再用 ref（loopStart 后面一段的指纹）对齐一次。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ffmpegInfo, FF, SR, decode, writeWav, loudness, spectrum, onsetEnv, beatGrid, mono, fft, hann, stretch, ENV_FPS } from './lib.mjs';
import { seamCheck } from './seam.mjs';

export const PRE = 12000, TAIL = 24000; // 0.25 s / 0.5 s
export const REF_N = 2048, ALIGN_R = 2048; // 指纹：loopStart 后头 1.5 s 里起音最尖的 2048 个采样（一阶差分）；运行时搜 ±2048
const TARGET_I = -17, TP_MAX = -1.5, CEIL_DB = -2.0, GR_MAX = 2.5; // 母带真峰值 −1.5（Opus / AAC 编完会冒 0.1–0.4 dB），限幅最多压 2.5 dB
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
    const r = { bytes: fs.statSync(f).size, frames: d[0].length, dFrames: d[0].length - meta.frames, off: a.off, refCorr: +a.corr.toFixed(4), I: lu.I, TP: lu.TP };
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
function limit(chs, gainLin, ceilLin, circular) {
  const n = chs[0].length, W = 240;
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(chs[0][i]), Math.abs(chs[1][i])) * gainLin;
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
// 响度到 −17 LUFS、母带真峰值 ≤ −1.5 dBTP：先算增益，峰值超了就限幅（最多 GR_MAX），还不够就整体再降
function normalize(chs, circular, tmp) {
  const lu0 = loudness(chs, tmp);
  // 起点：−17 LUFS，但不超过「真峰值上限 + 最大限幅量」能给的增益（很尖的短音乐会落在 −17 以下，记在 json 里）
  let gain = Math.min(TARGET_I - lu0.I, TP_MAX - lu0.TP + GR_MAX), gr = 0;
  const orig = chs.map((c) => c.slice());
  for (let it = 0; it < 16; it++) {
    const work = orig.map((c) => c.slice());
    const peakOver = lu0.TP + gain - TP_MAX;
    gr = peakOver > 0 ? limit(work, Math.pow(10, gain / 20), Math.pow(10, CEIL_DB / 20), circular) : (work.forEach((c) => { const k = Math.pow(10, gain / 20); for (let i = 0; i < c.length; i++) c[i] *= k; }), 0);
    const lu = loudness(work, tmp);
    if (lu.TP <= TP_MAX && gr <= GR_MAX + 0.01) { work.forEach((c, j) => chs[j].set(c)); return { gainDb: +gain.toFixed(2), grDb: +gr.toFixed(2), in: lu0, out: lu, iter: it }; }
    gain -= lu.TP > TP_MAX ? lu.TP - TP_MAX + 0.1 : Math.max(0.2, gr - GR_MAX);
  }
  throw new Error('归一化 16 次没收敛');
}

export function buildTake(src, outDir, id) {
  const [slot, take] = id.split('/');
  const S = SLOTS[slot];
  if (!S) throw new Error('slots.json 里没有 ' + slot);
  const takeMeta = JSON.parse(fs.readFileSync(path.join(src, slot, take + '.json'), 'utf8'));
  let chs = decode(path.join(src, slot, take + '.flac'));
  const base = path.join(outDir, slot + '_' + take);
  const meta = { slot, take, seed: takeMeta.seed, src: { file: slot + '/' + take + '.flac', sha256: takeMeta.file_sha256 }, ffmpeg: ffmpegInfo(), sr: SR };
  let layout;
  if (!S.sting) {
    const L = S.frames, beatS = 60 / S.bpm, barS = beatS * S.beatsPerBar;
    let env = onsetEnv(mono(chs));
    let g = beatGrid(env, S.bpm);
    meta.tempo = { measured: +g.bpm.toFixed(3), errPct: +g.errPct.toFixed(3), wobbleMs: Math.round(g.wobbleMs) };
    if (Math.abs(g.errPct) >= 0.02) {
      // 拉到名义节拍（音高跟着变 errPct %，0.1 % ≈ 1.7 音分）
      chs = stretch(chs, g.bpm / S.bpm);
      env = onsetEnv(mono(chs));
      g = beatGrid(env, S.bpm);
      meta.tempo.stretched = true;
      meta.tempo.after = +g.bpm.toFixed(3);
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
      if (s + L + X + Math.round(2 * barS * SR) > n) break;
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
    const skip = new Set(String(process.env.MUSIC_SKIP || '').split(',').filter((x) => x.startsWith(id + ':')).map((x) => +x.split(':')[1]));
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
    const s0 = Math.max(0, a * w - 240), e0 = Math.min(x.length, (b + 1) * w, s0 + Math.round(S.maxS * SR));
    const fade = Math.min(7200, e0 - s0);
    layout = chs.map((ch) => { const o = ch.slice(s0, e0); for (let i = 0; i < fade; i++) o[o.length - 1 - i] *= Math.sin((Math.PI / 2) * (i / fade)); return o; });
    meta.cut = { startS: +(s0 / SR).toFixed(3), endS: +(e0 / SR).toFixed(3), lenS: +((e0 - s0) / SR).toFixed(3) };
    meta.loopStart = 0; meta.loopEnd = 0;
  }
  // 响度：循环（环形）或短音乐到 −17 LUFS，见 normalize()；循环的前后余量在归一化之后重新从循环里抄
  if (meta.loopEnd) {
    const L = meta.loopEnd - meta.loopStart;
    const loop = layout.map((y) => y.slice(meta.loopStart, meta.loopEnd));
    meta.norm = normalize(loop, true, outDir);
    layout = loop.map((o) => { const y = new Float32Array(PRE + L + TAIL); y.set(o.subarray(L - PRE), 0); y.set(o, PRE); y.set(o.subarray(0, TAIL), PRE + L); return y; });
    meta.seamMaster = seamCheck(loop, L, SR, S.bars);
  } else meta.norm = normalize(layout, false, outDir);
  meta.gainDb = meta.norm.gainDb;
  meta.frames = layout[0].length;
  meta.master = { ...loudness(layout, outDir), ...spectrum(layout) };
  meta.master.hf4k = +meta.master.hf4k.toFixed(2); meta.master.centroid = Math.round(meta.master.centroid);
  const m = mono(layout);
  meta.refAt = refPos(m, meta.loopStart);
  meta.ref = ref(m, meta.refAt);
  writeWav(base + '.wav', layout);
  encode(base + '.wav', base);
  meta.encoded = verifyEncoded(base, meta, m);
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
    console.log(id + ' · ' + (M.loop ? 'start ' + M.loop.startS + 's score ' + M.loop.cand.score + ' db pos ' + M.downbeat.pos + ' conf ' + M.downbeat.conf.toFixed(2) : 'cut ' + JSON.stringify(M.cut)) + ' · gain ' + M.gainDb + ' dB GR ' + M.norm.grDb + ' dB · I ' + M.master.I + ' TP ' + M.master.TP + sm);
    for (const x of ['ogg', 'm4a']) console.log('   ' + x + ' ' + JSON.stringify(e[x]));
    console.log('   ' + ((Date.now() - t) / 1000).toFixed(1) + ' s');
  }
}
