// 量每个 take：节拍误差和稳定度、4 kHz 以上占比、频谱重心、响度 / 真峰值、按名义长度能不能同步（lockstep）。
// 用法：node tools/music/analyze.mjs <cinder-ai-src/music> <out.json> [slot...]
import fs from 'node:fs';
import path from 'node:path';
import { ffmpegInfo, decode, loudness, spectrum, onsetEnv, beatGrid, mono, SR } from './lib.mjs';

const [src, out, ...only] = process.argv.slice(2);
const info = ffmpegInfo();
console.log('ffmpeg', info.version, '·', info.libopus, '·', info.path);
const res = { ffmpeg: info, takes: [] };
for (const slot of fs.readdirSync(src).sort()) {
  if (only.length && !only.includes(slot)) continue;
  const dir = path.join(src, slot);
  if (!fs.statSync(dir).isDirectory() || !/^(ash|frost|storm|abyss|rift|crown|title|sting)_/.test(slot)) continue;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.flac')).sort()) {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, f.replace('.flac', '.json')), 'utf8'));
    const chs = decode(path.join(dir, f));
    const len = chs[0].length / SR;
    const sp = spectrum(chs);
    const lu = loudness(path.join(dir, f));
    const r = { slot, take: f.replace('.flac', ''), seed: meta.seed, len: +len.toFixed(2), bpmNominal: meta.bpm || null, ...lu, hf4k: +sp.hf4k.toFixed(2), centroid: Math.round(sp.centroid), aiHf: meta.hf_above_4k_pct };
    if (meta.bpm && !slot.startsWith('sting')) {
      const g = beatGrid(onsetEnv(mono(chs)), meta.bpm);
      Object.assign(r, { bpm: +g.bpm.toFixed(3), errPct: +g.errPct.toFixed(3), sharp: +g.sharp.toFixed(2), wobbleMs: Math.round(g.wobbleMs), downbeatS: +g.downbeatS.toFixed(3), downbeatConf: +g.downbeatConf.toFixed(2), devMs: g.devMs.map((x) => Math.round(x)) });
    }
    res.takes.push(r);
    console.log([r.slot, r.take, 'len ' + r.len, 'I ' + r.I, 'TP ' + r.TP, 'LRA ' + r.LRA, 'hf ' + r.hf4k + '% (ai ' + r.aiHf + ')', 'cen ' + r.centroid, r.bpm ? 'bpm ' + r.bpm + ' (' + r.errPct + '%) sharp ' + r.sharp + ' wobble ' + r.wobbleMs + 'ms db ' + r.downbeatS + 's conf ' + r.downbeatConf : ''].join(' · '));
  }
}
fs.writeFileSync(out, JSON.stringify(res, null, 1));
