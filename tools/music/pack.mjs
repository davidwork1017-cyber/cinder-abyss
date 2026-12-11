// 把选定的 take（build.mjs 的输出）放进 assets/music/ 并写 manifest.json（js/music-rec.js 读它）。
// 用法：node tools/music/pack.mjs <buildDir> <picks.json> <assets/music 目录> <cinder-ai-src/music> [审核仓库的提交号]
//   另写 provenance.json（每首的提示词、种子、模型、参数、源文件 sha256、剪辑参数）和 PROVENANCE.md（给人看的同一份）
//   picks.json = { "explore": "ash_explore_take01", "fight": ..., "boss": ..., "bosskill": "sting_bosskill_take01", "death": ... }
//   或者按区：{ "zones": { "ash": { "explore": id, "fight": id, "boss": id } }, "stings": { "bosskill": id, "death": id } }
//   "revs": { "<id>": "<提交号>" } 给后来补进审核仓库的 take 记它自己的提交号（没写的用命令行上的提交号）
//   值写 "keep"：这一首不重做，assets/music 里现有的文件一个字节都不动，manifest / provenance 里它那一条照抄旧的
//     （Ogg 每次编码的流序列号是随机的，重新打包会让没改的曲子也变字节，所以只换几首时其余的都写 keep）
//   CC0 的曲子（build.mjs 用规格 JSON 做的，json 里 src.kind = "cc0"）在 provenance 里记 kind: "cc0"、标题、作者、页面、许可证、
//     下载文件的 sha256、页面快照（审核仓库 licences/cc0-music/）和处理参数；AI 的记 kind: "ai"
// 游戏里的电平：文件都是 −17 LUFS，GAIN_DB 把它们放到生成音乐引擎输出的电平（探索 −23 LUFS，见 tools/score/README.md），
//   于是同一个 OUT.music、同一条总线下，录制音乐和生成音乐一样响（探索比密集战斗音效低 12 LU 以上）。
import fs from 'node:fs';
import path from 'node:path';

import crypto from 'node:crypto';
const [dir, picksFile, outDir, srcDir, srcRev] = process.argv.slice(2);
const prov = [];
let P = JSON.parse(fs.readFileSync(picksFile, 'utf8'));
// keep 用的旧清单（在覆盖之前读）
const readOld = (f) => { try { return JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8')); } catch (e) { return null; } };
const OLD_MAN = readOld('manifest.json'), OLD_PROV = readOld('provenance.json');
if (!P.zones) P = { zones: { ash: { explore: P.explore, fight: P.fight, boss: P.boss } }, stings: { bosskill: P.bosskill, death: P.death } };
// 2026-12-01 实录（同一套流程、带音效，录制对生成）：探索 +1.1、战斗 +2.0、首领 +1.1 LU，按生成音乐的电平往回收；首领比战斗高 0.5 LU（规则 ≤ 1）
const GAIN_DB = { explore: -7, fight: -8, boss: -7.5, sting: -6 };
fs.mkdirSync(outDir, { recursive: true });
const man = { v: 1, sr: 48000, note: '由 tools/music/pack.mjs 生成；循环点、指纹见 tools/music/build.mjs', tracks: {}, zones: {}, stings: {} };
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function keep(name) {
  const tr = OLD_MAN && OLD_MAN.tracks[name], pv = OLD_PROV && OLD_PROV.tracks.find((x) => x.track === name);
  if (!tr || !pv) throw new Error('keep ' + name + '：旧的 manifest / provenance 里没有这一首');
  for (const f in pv.files) if (sha(path.join(outDir, f)) !== pv.files[f]) throw new Error('keep ' + name + '：' + f + ' 和旧的 provenance 记的 sha256 不一样');
  prov.push(pv.kind ? pv : { track: pv.track, kind: 'ai', ...pv });
  man.tracks[name] = tr;
}
function add(name, id, kind) {
  if (id === 'keep') return keep(name);
  const m = JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8'));
  for (const ext of ['ogg', 'm4a']) fs.copyFileSync(path.join(dir, id + '.' + ext), path.join(outDir, name + '.' + ext));
  const files = Object.fromEntries(['ogg', 'm4a'].map((e) => [name + '.' + e, sha(path.join(outDir, name + '.' + e))]));
  const done = {
    tool: 'tools/music/build.mjs', ffmpeg: m.ffmpeg && m.ffmpeg.version, libopus: m.ffmpeg && m.ffmpeg.libopus,
    tempo: m.tempo || null, loop: m.loop ? { start_s: m.loop.startS, bars: m.loop.bars, frames: m.loop.frames, fold_frames: m.loop.fold } : null, cut: m.cut || null,
    gain_db: m.norm.gainDb, limiter_db: m.norm.grDb, lufs: m.master.I, true_peak_dbtp: m.master.TP, hf_above_4k_pct: m.master.hf4k,
    encode: { ogg: 'libopus 96k VBR', m4a: 'aac 128k' },
  };
  if (m.window) done.source_window_s = m.window;
  if (m.norm.detector) done.limiter_detector = m.norm.detector;
  if (m.norm.grMax != null) done.limiter_max_db = m.norm.grMax;
  if (m.norm.tpMax != null) done.master_tp_max_dbtp = m.norm.tpMax;
  if (m.encoded) done.encoded_true_peak_dbtp = { ogg: m.encoded.ogg.tpOwn, m4a: m.encoded.m4a.tpOwn };
  if (m.src && m.src.kind === 'cc0') {
    const c = m.cc0;
    if (m.loop && m.loop.srcStartS != null) done.loop.source_start_s = m.loop.srcStartS;
    Object.assign(done, { source_window_s: c.window, resample_semitones: c.semitones, resampler: c.semitones ? 'ffmpeg asetrate + aresample (soxr)' : null, high_shelf: c.shelf, beatless: c.beatless, sting_cut: c.sting, ffmpeg_filter: c.filter });
    const s0 = m.src;
    prov.push({
      track: name, kind: 'cc0', files,
      source: { title: s0.title, author: s0.author, page: s0.page, download_url: s0.download_url, file: s0.file, sha256: s0.sha256, licence: s0.licence, page_licence_line: s0.page_licence_line, page_attribution_line: s0.page_attribution_line, page_date: s0.page_date, retrieved: s0.retrieved, snapshot: s0.snapshot },
      processing: done,
    });
  } else {
  const t = srcDir ? JSON.parse(fs.readFileSync(path.join(srcDir, m.slot, m.take + '.json'), 'utf8')) : {};
  prov.push({
    track: name, kind: 'ai', files,
    source: { take: m.slot + '/' + m.take, sha256: t.file_sha256 || m.src.sha256, review_repo_rev: (P.revs && P.revs[id]) || srcRev || null },
    generation: { model: t.model, checkpoint: t.checkpoint, checkpoint_source: t.checkpoint_source, checkpoint_sha256: t.checkpoint_sha256, workflow: t.workflow, prompt: t.prompt, lyrics: t.lyrics, seed: t.seed, steps: t.steps, cfg: t.cfg, sampler: t.sampler, scheduler: t.scheduler, model_sampling: t.model_sampling, text_encoder_settings: t.text_encoder_settings, duration_requested_s: t.duration_requested_s, bpm: t.bpm, key: t.key, meter: t.meter, date: t.date, gain_db_before_save: t.processing && t.processing.gain_db_before_save },
    processing: done,
  });
  }
  man.tracks[name] = {
    file: name, frames: m.frames, loopStart: m.loopStart, loopEnd: m.loopEnd, bpm: m.bpm || null, beatsPerBar: m.beatsPerBar || null, bars: m.bars || null,
    refAt: m.refAt, ref: m.ref, gainDb: GAIN_DB[kind], lufs: m.master.I, tp: m.master.TP, hf4k: m.master.hf4k, take: m.src && m.src.kind === 'cc0' ? 'cc0/' + m.src.file : m.slot + '/' + m.take, seed: m.seed,
  };
}
for (const z in P.zones) {
  man.zones[z] = {};
  for (const k of ['explore', 'fight', 'boss']) if (P.zones[z][k]) add(z + '_' + k, P.zones[z][k], k), (man.zones[z][k] = z + '_' + k);
  // alias：这一区缺的槽位用同区的哪一首顶上（比如 storm 的 boss → fight），以后有了首领曲直接加上 boss、删掉 alias，代码不用改
  if (P.zones[z].alias) man.zones[z].alias = P.zones[z].alias;
  // stings：这一区的短音乐换成别的（比如坠星裂谷、余烛殿打死首领放 victory）
  if (P.zones[z].stings) man.zones[z].stings = P.zones[z].stings;
}
for (const s in P.stings) add('sting_' + s, P.stings[s], 'sting'), (man.stings[s] = 'sting_' + s);
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(man, null, 1) + '\n');
const LIC = [
  { name: 'ACE-Step 1.5（上游代码）', licence: 'MIT', rev: 'github.com/ACE-Music/ACE-Step-1.5 @ ca1e85fe9430179831e6bc6be790c332190a3866' },
  { name: 'ACE-Step 1.5（上游模型说明）', licence: 'MIT', rev: 'huggingface.co/ACE-Music/Ace-Step1.5 @ 19671f406d603126926c1b7e2adc169acbcade22' },
  { name: 'ACE-Step 1.5 turbo AIO（ComfyUI 重新打包，实际用的权重）', licence: 'Apache-2.0', rev: 'huggingface.co/Comfy-Org/ACE-Step-1.5 @ 371bb1680f8c88d8c1083f6ffb6330d3d55bff76' },
  { name: 'Qwen3-1.7B（内置的 5Hz 语言模型的底座）', licence: 'Apache-2.0', rev: 'huggingface.co/Qwen/Qwen3-1.7B @ 70d244cc86ccca08cf5af4e1e306ecf908b1ad5e' },
  { name: 'ComfyUI v0.43.0（只是工具）', licence: 'GPL-3.0', rev: 'v0.43.0' },
];
const tot = { ogg: 0, m4a: 0 };
for (const p of prov) for (const f in p.files) tot[f.endsWith('.ogg') ? 'ogg' : 'm4a'] += fs.statSync(path.join(outDir, f)).size;
const totMB = { ogg: +(tot.ogg / 1e6).toFixed(2), m4a: +(tot.m4a / 1e6).toFixed(2) };
const nCc0 = prov.filter((p) => p.kind === 'cc0').length;
fs.writeFileSync(path.join(outDir, 'provenance.json'), JSON.stringify({ kind: nCc0 ? 'ai-music+cc0' : 'ai-music', components: LIC, licence_audit: '组件许可证都不限制生成的音频、不禁止商用；游戏只分发生成的音频，不分发模型。致谢页注明用了 AI 生成的音乐。' + (nCc0 ? 'kind 为 cc0 的几首是 OpenGameArt 上作者本人以 CC0 1.0 公开的曲子（页面写明 CC0，快照和 sha256 在审核仓库 licences/cc0-music/），许可证文本见 LICENSE-cc0-music.txt；致谢页列出作者。' : ''), total_mb: totMB, tracks: prov }, null, 1) + '\n');
const md = ['# 录制音乐的来源记录', '', '这里的音乐大多由 ACE-Step 1.5 根据我们写的文字描述生成（2026-12-01 用户批准 AI 生成音乐），' + (nCc0 ? '另有 ' + nCc0 + ' 首是 OpenGameArt 上以 CC0 公开的曲子（2026-12-11 用户同意 AI 和 CC0 混用，见下面「CC0 曲子」），' : '') + '都由 `tools/music/build.mjs` 剪成循环、统一响度、编码。机器可读的同一份在 `provenance.json`，循环点和对齐指纹在 `manifest.json`。', '',
  '提示词只写乐器、情绪、速度、调和拍号，不提任何游戏、作曲家、乐队或歌曲；全是纯音乐（歌词 `[Instrumental]`）。源 FLAC 和每个候选都在审核仓库里，不进这个仓库。', '',
  '## 组件和许可证', '', '| 组件 | 许可证 | 版本 |', '| --- | --- | --- |', ...LIC.map((c) => '| ' + c.name + ' | ' + c.licence + ' | `' + c.rev + '` |'), '',
  '这些组件都不限制生成的音频、不禁止商用。游戏只用生成的音频，不分发模型。', '',
  ...(nCc0 ? ['## CC0 曲子', '', '下面标「CC0」的几首来自 OpenGameArt，页面写明 CC0，上传者就是作者本人（2026-12-11 用户决定：页面快照和 sha256 存档、上传者是作曲者时，只有页面声明的 CC0 也算数）。页面快照在审核仓库 `licences/cc0-music/`，每首的页面原文、下载地址和 sha256 写在各自那一节；许可证文本在 `LICENSE-cc0-music.txt`。下载的原文件不进仓库，这里只放剪好的游戏文件。', ''] : []),
  '合计 ' + totMB.ogg + ' MB（Ogg Opus）/ ' + totMB.m4a + ' MB（AAC），按区懒加载，每区一套不到 2.2 MB；客户端只下它能放的那一种。缺槽位时按 manifest.json 里各区的 alias 用同区另一首顶上（现在六个大区都齐了，没有 alias）。', '', '## 每一首', ''];
for (const p of prov) {
  const g = p.generation, q = p.processing;
  if (p.kind === 'cc0') {
    const c = p.source;
    md.push('### `' + p.track + '`（CC0）', '', '- 曲子：' + c.title + '，作者 ' + c.author + '（' + c.page + '，页面日期 ' + c.page_date + '）',
      '- 许可证：' + c.licence + '；页面原文「' + c.page_licence_line + '」「' + c.page_attribution_line + '」；' + c.retrieved + ' 下载',
      '- 下载文件：`' + c.file + '`（' + c.download_url + '），sha256 `' + c.sha256 + '`；页面快照 ' + c.snapshot.repo + ' `' + c.snapshot.path + '`（sha256 `' + c.snapshot.sha256 + '`，审核仓库 ' + c.snapshot.review_repo_rev + '）',
      '- 处理：' + (q.loop ? '源文件 ' + q.source_window_s.join('–') + ' s 里取循环，起点在源文件 ' + q.loop.source_start_s + ' s，' + q.loop.bars + ' 小节长（' + q.loop.frames + ' 帧，按槽位的名义节拍算；曲子本身没有稳定拍子），首尾折叠 ' + q.loop.fold_frames + ' 帧' : '短音乐，取源文件 ' + q.cut.startS + '–' + q.cut.endS + ' s，结尾 ' + (q.sting_cut && q.sting_cut.fadeS) + ' s 淡出') +
        (q.resample_semitones ? '；重采样移调 ' + q.resample_semitones + ' 半音（' + q.resampler + '，长度跟着变）' : '') + (q.high_shelf ? '；高架滤波 ' + q.high_shelf.f + ' Hz ' + q.high_shelf.g + ' dB' : '') +
        '；增益 ' + q.gain_db + ' dB，限幅 ' + q.limiter_db + ' dB；' + q.lufs + ' LUFS，真峰值 ' + q.true_peak_dbtp + ' dBTP；ffmpeg ' + q.ffmpeg,
      '');
    continue;
  }
  md.push('### `' + p.track + '`', '', '- 候选：`' + p.source.take + '`（种子 ' + g.seed + '，源文件 sha256 `' + p.source.sha256 + '`' + (p.source.review_repo_rev ? '，审核仓库 ' + p.source.review_repo_rev : '') + '）',
    '- 生成：' + g.model + '，' + g.steps + ' 步，cfg ' + g.cfg + '，' + g.sampler + ' / ' + g.scheduler + '，' + g.bpm + ' BPM，' + g.key + '，' + g.meter + '；保存前固定 ' + g.gain_db_before_save + ' dB',
    '- 提示词：' + g.prompt,
    '- 处理：' + (q.source_window_s ? '只在源文件 ' + q.source_window_s.join('–') + ' s 里找，' : '') + (q.loop ? '循环从 ' + q.loop.start_s + ' s 起 ' + q.loop.bars + ' 小节（' + q.loop.frames + ' 帧），首尾折叠 ' + q.loop.fold_frames + ' 帧' : '短音乐，取 ' + q.cut.startS + '–' + q.cut.endS + ' s') + '；增益 ' + q.gain_db + ' dB，限幅 ' + q.limiter_db + ' dB' + (q.limiter_detector ? '（按真峰值检测，最多 ' + (q.limiter_max_db != null ? q.limiter_max_db : 2.5) + ' dB）' : '') + (q.master_tp_max_dbtp != null ? '，母带真峰值压到 ≤ ' + q.master_tp_max_dbtp + ' dBTP（编码后两种格式都 ≤ −1 dBTP）' : '') + '；' + q.lufs + ' LUFS，真峰值 ' + q.true_peak_dbtp + ' dBTP；ffmpeg ' + q.ffmpeg,
    '');
}
fs.writeFileSync(path.join(outDir, 'PROVENANCE.md'), md.join('\n'));
console.log(Object.keys(man.tracks).join(' '), '→', outDir);
