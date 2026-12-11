// tools/music 的公共部分：ffmpeg 解码 / 编码、响度、频谱、节拍网格。纯 Node，不依赖 npm 包。
// ffmpeg 从 $FFMPEG 取（没设就用 PATH 里的 ffmpeg），要求 ≥ 5、带 libopus、aac、ebur128；版本会打印到输出里。
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';

export const SR = 48000;
export const FF = process.env.FFMPEG || 'ffmpeg';

let ffInfo = null;
export function ffmpegInfo() {
  if (ffInfo) return ffInfo;
  const r = spawnSync(FF, ['-hide_banner', '-version'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('找不到 ffmpeg（$FFMPEG 或 PATH）：' + FF);
  const ver = (/ffmpeg version (\S+)/.exec(r.stdout) || [])[1] || '?';
  const enc = spawnSync(FF, ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout;
  const fil = spawnSync(FF, ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout;
  const major = parseInt(String(ver).replace(/^n/, ''), 10);
  const miss = [];
  if (!(major >= 5)) miss.push('版本 ≥ 5');
  if (!/\blibopus\b/.test(enc)) miss.push('libopus');
  if (!/^\s*A\S*\s+aac\s/m.test(enc)) miss.push('aac');
  if (!/\bebur128\b/.test(fil)) miss.push('ebur128');
  if (miss.length) throw new Error('ffmpeg ' + ver + ' 缺：' + miss.join('、'));
  // libopus 的版本：opus_get_version_string() 返回的字符串编进了二进制（git 构建会是 "libopus unknown"，这时看构建方记录的提交）
  let opus = '?';
  try {
    const bin = FF.includes('/') ? FF : execFileSync('bash', ['-c', 'command -v ' + FF], { encoding: 'utf8' }).trim();
    const m = /libopus (?!Opus)[\w.\-]+/.exec(fs.readFileSync(bin).toString('latin1'));
    if (m) opus = m[0];
  } catch (e) { /* 读不到就留 ? */ }
  ffInfo = { path: FF, version: ver, libopus: opus };
  return ffInfo;
}

// 解码成 48 kHz 立体声 float32（任何 ffmpeg 读得了的格式）；af = 可选的 ffmpeg 滤镜链（CC0 源的重采样移调、高架滤波用）
export function decode(file, sr = SR, af = null) {
  const buf = execFileSync(FF, ['-v', 'error', '-i', file, ...(af ? ['-af', af] : []), '-f', 'f32le', '-ac', '2', '-ar', String(sr), '-'], { maxBuffer: 1 << 30 });
  const n = buf.length / 8;
  const f = new Float32Array(buf.buffer, buf.byteOffset, n * 2);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; R[i] = f[2 * i + 1]; }
  return [L, R];
}

export function writeWav(file, chs, sr = SR) {
  const nc = chs.length, n = chs[0].length;
  const b = Buffer.alloc(44 + n * nc * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * nc * 4, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(nc, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * nc * 4, 28); b.writeUInt16LE(nc * 4, 32); b.writeUInt16LE(32, 34);
  b.write('data', 36); b.writeUInt32LE(n * nc * 4, 40);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) { b.writeFloatLE(chs[c][i], o); o += 4; }
  fs.writeFileSync(file, b);
}

// BS.1770：ffmpeg ebur128（积分响度、LRA、真峰值）。输入可以是文件，也可以是 [L, R]（写一个临时 WAV）
export function loudness(src, tmpDir) {
  let file = src;
  if (typeof src !== 'string') {
    file = (tmpDir || '/tmp') + '/lufs-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.wav';
    writeWav(file, src);
  }
  const r = spawnSync(FF, ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  if (file !== src) fs.unlinkSync(file);
  const s = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
  const num = (re) => { const m = re.exec(s); return m ? (m[1] === '-inf' ? -Infinity : +m[1]) : NaN; };
  return { I: num(/I:\s+(-?[\d.]+|-inf) LUFS/), LRA: num(/LRA:\s+([\d.]+) LU/), TP: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/) };
}

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < h; j++) {
        const p = i + j, q = p + h;
        const vr = re[q] * cr - im[q] * ci, vi = re[q] * ci + im[q] * cr;
        re[q] = re[p] - vr; im[q] = im[p] - vi; re[p] += vr; im[p] += vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
const hannCache = {};
export function hann(n) {
  if (hannCache[n]) return hannCache[n];
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return (hannCache[n] = w);
}
export const mono = ([L, R]) => { const m = new Float32Array(L.length); for (let i = 0; i < L.length; i++) m[i] = 0.5 * (L[i] + R[i]); return m; };

// Welch PSD（Hann，nperseg，50 % 重叠），和 ai3d 的 harsh.py 同一种量法
export function welch(x, nper = 4096) {
  const w = hann(nper), psd = new Float64Array(nper / 2 + 1), re = new Float64Array(nper), im = new Float64Array(nper);
  let segs = 0;
  for (let s = 0; s + nper <= x.length; s += nper / 2) {
    for (let i = 0; i < nper; i++) { re[i] = x[s + i] * w[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k <= nper / 2; k++) psd[k] += re[k] * re[k] + im[k] * im[k];
    segs++;
  }
  return psd;
}
// 4 kHz 以上能量占比（%）和频谱重心（Hz）
export function spectrum(chs, sr = SR) {
  const psd = welch(mono(chs));
  const df = sr / 4096;
  let tot = 0, hi = 0, cen = 0;
  for (let k = 1; k < psd.length; k++) { tot += psd[k]; cen += psd[k] * k * df; if (k * df >= 4000) hi += psd[k]; }
  return { hf4k: (100 * hi) / tot, centroid: cen / tot };
}

// 起音强度包络：100 帧 / 秒，log 频谱正向差分（谱通量），去掉 1 秒滑动平均后半波整流
export const ENV_FPS = 100;
export function onsetEnv(x, sr = SR) {
  const N = 2048, hop = sr / ENV_FPS, w = hann(N), nb = N / 2;
  const frames = Math.floor((x.length - N) / hop);
  const env = new Float32Array(frames), prev = new Float32Array(nb), re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    const s = f * hop;
    for (let i = 0; i < N; i++) { re[i] = x[s + i] * w[i]; im[i] = 0; }
    fft(re, im);
    let e = 0;
    for (let k = 1; k < nb; k++) {
      const m = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const d = m - prev[k];
      if (d > 0 && f > 0) e += d;
      prev[k] = m;
    }
    env[f] = e;
  }
  const out = new Float32Array(frames), W = ENV_FPS;
  let acc = 0;
  for (let i = 0; i < frames; i++) {
    acc += env[i];
    if (i >= W) acc -= env[i - W];
    const avg = acc / Math.min(i + 1, W);
    out[i] = Math.max(0, env[i] - avg);
  }
  return out;
}

// 按拍周期 P（帧）折叠包络，返回相位直方图（nb 格）
function fold(env, P, nb, from = 0, to = env.length) {
  const h = new Float64Array(nb);
  for (let i = from; i < to; i++) {
    const ph = (i % P) / P;
    h[Math.floor(ph * nb) % nb] += env[i];
  }
  return h;
}
function peakOf(h) {
  // 3 格平滑后的最大值 / 平均
  const nb = h.length;
  let best = -1, bi = 0, mean = 0;
  for (let i = 0; i < nb; i++) mean += h[i];
  mean /= nb;
  for (let i = 0; i < nb; i++) {
    const v = h[(i - 1 + nb) % nb] * 0.5 + h[i] + h[(i + 1) % nb] * 0.5;
    if (v > best) (best = v), (bi = i);
  }
  // 圆周加权平均细化相位
  let sx = 0, sy = 0;
  for (let d = -2; d <= 2; d++) {
    const i = (bi + d + nb) % nb, a = ((bi + d + 0.5) / nb) * 2 * Math.PI;
    sx += Math.cos(a) * h[i]; sy += Math.sin(a) * h[i];
  }
  let ph = Math.atan2(sy, sx) / (2 * Math.PI);
  if (ph < 0) ph += 1;
  return { score: best / (2 * mean || 1), phase: ph };
}

// 全局节拍：名义 BPM ±3 % 里找折叠最尖的那个；再按 8 拍一窗看每窗相位偏离全局网格多少（ms）
export function beatGrid(env, nominal) {
  let best = null;
  for (let bpm = nominal * 0.97; bpm <= nominal * 1.03; bpm += nominal * 0.0002) {
    const P = (60 * ENV_FPS) / bpm;
    const r = peakOf(fold(env, P, 48));
    if (!best || r.score > best.score) best = { bpm, score: r.score, phase: r.phase };
  }
  const P = (60 * ENV_FPS) / best.bpm;
  const dev = [];
  const win = Math.round(8 * P);
  for (let s = 0; s + win <= env.length; s += Math.round(4 * P)) {
    const r = peakOf(fold(env, P, 48, s, s + win));
    let d = r.phase - best.phase;
    if (d > 0.5) d -= 1;
    if (d < -0.5) d += 1;
    dev.push({ t: s / ENV_FPS, ms: (d * P * 1000) / ENV_FPS, score: r.score });
  }
  const ms = dev.map((d) => d.ms);
  // 拍内哪一拍最重（下拍）：按小节（4 拍）折叠，看 4 个拍位的能量
  const bar = fold(env, 4 * P, 4 * 48);
  const beatE = [0, 1, 2, 3].map((b) => {
    const i = Math.round(((b + best.phase) / 4) * 4 * 48) % (4 * 48);
    let e = 0;
    for (let d = -2; d <= 2; d++) e += bar[(i + d + 4 * 48) % (4 * 48)];
    return e;
  });
  const db = beatE.indexOf(Math.max(...beatE));
  const others = beatE.filter((_, i) => i !== db).reduce((a, b) => a + b, 0) / 3;
  return {
    bpm: best.bpm, errPct: (100 * (best.bpm - nominal)) / nominal, sharp: best.score,
    phaseS: (best.phase * P) / ENV_FPS, // 第一拍的位置（秒）
    wobbleMs: ms.length ? Math.max(...ms) - Math.min(...ms) : 0, devMs: ms,
    downbeat: db, downbeatS: ((best.phase + db) * P) / ENV_FPS, downbeatConf: others ? beatE[db] / others : 0,
  };
}

// 长度改成 ratio 倍（重采样，音高跟着变；三次 Hermite 插值）
export function stretch(chs, ratio) {
  const n = Math.round(chs[0].length * ratio);
  return chs.map((x) => {
    const y = new Float32Array(n), m = x.length;
    for (let i = 0; i < n; i++) {
      const p = i / ratio, j = Math.floor(p), t = p - j;
      const a = x[Math.max(0, j - 1)], b = x[Math.min(m - 1, j)], c = x[Math.min(m - 1, j + 1)], d = x[Math.min(m - 1, j + 2)];
      const c1 = 0.5 * (c - a), c2 = a - 2.5 * b + 2 * c - 0.5 * d, c3 = 0.5 * (d - a) + 1.5 * (b - c);
      y[i] = ((c3 * t + c2) * t + c1) * t + b;
    }
    return y;
  });
}

// 真峰值（dBTP）：4 倍过采样（48 抽头加窗 sinc 多相插值，和 BS.1770-4 附录 2 同一思路），取原采样和 3 个插值点里绝对值最大的。
// ffmpeg ebur128 的摘要只打一位小数，判 −1.0 dBTP 这种线要用这里的数。返回 { db, lin }；perSample = true 时另给每个采样位置的过采样峰（限幅器用）
const TP_TAPS = 48, TP_UP = 4;
let tpKern = null;
function tpKernel() {
  if (tpKern) return tpKern;
  tpKern = [];
  for (let ph = 1; ph < TP_UP; ph++) {
    const k = new Float64Array(TP_TAPS), frac = ph / TP_UP;
    for (let j = 0; j < TP_TAPS; j++) {
      const t = j - TP_TAPS / 2 + 1 - frac; // 采样 i + j − 23 相对插值点的距离
      const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const w = 0.5 + 0.5 * Math.cos((Math.PI * t) / (TP_TAPS / 2 + 1)); // Hann 窗
      k[j] = sinc * w;
    }
    tpKern.push(k);
  }
  return tpKern;
}
export function truePeak(chs, perSample = false, circular = false) {
  const K = tpKernel(), n = chs[0].length, H = TP_TAPS / 2 - 1;
  const per = perSample ? new Float32Array(n) : null;
  let mx = 0;
  for (const x of chs) {
    const at = circular ? (i) => x[((i % n) + n) % n] : (i) => (i < 0 || i >= n ? 0 : x[i]);
    for (let i = 0; i < n; i++) {
      let p = Math.abs(x[i]);
      for (const k of K) {
        let s = 0;
        if (i - H >= 0 && i - H + TP_TAPS <= n) for (let j = 0; j < TP_TAPS; j++) s += x[i - H + j] * k[j];
        else for (let j = 0; j < TP_TAPS; j++) s += at(i - H + j) * k[j];
        if (Math.abs(s) > p) p = Math.abs(s);
      }
      if (per && p > per[i]) per[i] = p;
      if (p > mx) mx = p;
    }
  }
  return { db: 20 * Math.log10(mx + 1e-12), lin: mx, per };
}
