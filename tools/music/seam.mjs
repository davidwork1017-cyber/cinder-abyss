// 循环接缝检查（Node 版；浏览器里的同一套量法在 tools/music/check.html）。
// 把循环首尾接起来，量接缝处的 4 个值，和循环内部（不含接缝）的分布比：
//   step  相邻采样差 |x[n] − x[n−1]|（两声道取大），接缝 ±2 个采样里的最大值 vs 内部 p99.9
//   hf    4 kHz 以上（二阶差分近似高通）10 ms 窗能量，跨接缝的那个窗 vs 内部 p99
//   flux  23 ms 帧的谱通量，跨接缝那一帧 vs 内部 p99
//   lvl   接缝前后各 400 ms 的 RMS 电平差（dB），和内部每条小节线上的同一个量比（循环从下拍开始，小节线 = L / bars 的整数倍）：
//         |lvl − 中位数| ≤ max(1.5, 各小节线 |值 − 中位数| 的 p95)。音乐本身在小节线上就会跳（停顿后的重拍），要比的是接缝和平常的小节线像不像
import { fft, hann } from './lib.mjs';

const pct = (a, p) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

export function seamCheck(chs, L, sr = 48000, bars = 0) {
  // y = 循环 + 循环开头 1 秒（接缝在 L）
  const W = Math.min(sr, L >> 2);
  const y = chs.map((x) => { const o = new Float32Array(L + W); o.set(x.subarray(0, L)); o.set(x.subarray(0, W), L); return o; });
  const n = L + W;
  // step
  const st = new Float32Array(n);
  for (let i = 1; i < n; i++) st[i] = Math.max(Math.abs(y[0][i] - y[0][i - 1]), Math.abs(y[1][i] - y[1][i - 1]));
  const bodyStep = pct(st.subarray(1, L - 2), 99.9);
  let seamStep = 0;
  for (let i = L - 2; i <= L + 2; i++) seamStep = Math.max(seamStep, st[i]);
  // hf：二阶差分（≈ 高通，在 48 kHz 下 4 kHz 处约 −20 dB、往上一路升）的 10 ms 窗能量
  const w10 = Math.round(sr * 0.01), hfw = [];
  let hfSeam = 0;
  for (let s = 2; s + w10 <= n; s += w10 >> 1) {
    let e = 0;
    for (let i = s; i < s + w10; i++) for (let c = 0; c < 2; c++) { const d = y[c][i] - 2 * y[c][i - 1] + y[c][i - 2]; e += d * d; }
    if (s <= L && s + w10 > L) hfSeam = Math.max(hfSeam, e);
    else if (s + w10 <= L) hfw.push(e);
  }
  const hfBody = pct(hfw, 99);
  // flux：1024 点帧、512 跳
  const N = 1024, hop = 512, win = hann(N), re = new Float64Array(N), im = new Float64Array(N);
  let prev = null, fluxSeam = 0;
  const fl = [];
  for (let s = 0; s + N <= n; s += hop) {
    for (let i = 0; i < N; i++) { re[i] = (y[0][s + i] + y[1][s + i]) * 0.5 * win[i]; im[i] = 0; }
    fft(re, im);
    const mag = new Float32Array(N / 2);
    for (let k = 0; k < N / 2; k++) mag[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
    if (prev) {
      let f = 0;
      for (let k = 0; k < N / 2; k++) { const d = mag[k] - prev[k]; if (d > 0) f += d; }
      if (s <= L && s + N > L) fluxSeam = Math.max(fluxSeam, f);
      else if (s + N <= L) fl.push(f);
    }
    prev = mag;
  }
  const fluxBody = pct(fl, 99);
  // lvl
  const w4 = Math.round(sr * 0.4);
  const rms = (a, b) => { let e = 0; for (let i = a; i < b; i++) e += y[0][i] * y[0][i] + y[1][i] * y[1][i]; return 10 * Math.log10(e / (2 * (b - a)) + 1e-12); };
  const lvl = rms(L, L + w4) - rms(L - w4, L);
  const bl = [];
  for (let b = 1; b < bars; b++) { const p = Math.round((b * L) / bars); if (p - w4 >= 0 && p + w4 <= L) bl.push(rms(p, p + w4) - rms(p - w4, p)); }
  const med = bl.length ? pct(bl, 50) : 0;
  const lvlBody = bl.length ? pct(bl.map((v) => Math.abs(v - med)), 95) : 0;
  const r = {
    step: +seamStep.toFixed(4), stepBody: +bodyStep.toFixed(4),
    hf: +(hfSeam / hfBody).toFixed(2), flux: +(fluxSeam / fluxBody).toFixed(2), lvlDb: +lvl.toFixed(2), lvlMed: +med.toFixed(2), lvlBody: +lvlBody.toFixed(2),
  };
  r.ok = r.step <= r.stepBody && r.hf <= 1 && r.flux <= 1 && Math.abs(r.lvlDb - r.lvlMed) <= Math.max(1.5, r.lvlBody);
  return r;
}
