# 录制音乐的来源记录

这里的音乐由 ACE-Step 1.5 根据我们写的文字描述生成（2026-12-01 用户批准 AI 生成音乐），再由 `tools/music/build.mjs` 剪成循环、统一响度、编码。机器可读的同一份在 `provenance.json`，循环点和对齐指纹在 `manifest.json`。

提示词只写乐器、情绪、速度、调和拍号，不提任何游戏、作曲家、乐队或歌曲；全是纯音乐（歌词 `[Instrumental]`）。源 FLAC 和每个候选都在审核仓库里，不进这个仓库。

## 组件和许可证

| 组件 | 许可证 | 版本 |
| --- | --- | --- |
| ACE-Step 1.5（上游代码） | MIT | `github.com/ACE-Music/ACE-Step-1.5 @ ca1e85fe9430179831e6bc6be790c332190a3866` |
| ACE-Step 1.5（上游模型说明） | MIT | `huggingface.co/ACE-Music/Ace-Step1.5 @ 19671f406d603126926c1b7e2adc169acbcade22` |
| ACE-Step 1.5 turbo AIO（ComfyUI 重新打包，实际用的权重） | Apache-2.0 | `huggingface.co/Comfy-Org/ACE-Step-1.5 @ 371bb1680f8c88d8c1083f6ffb6330d3d55bff76` |
| Qwen3-1.7B（内置的 5Hz 语言模型的底座） | Apache-2.0 | `huggingface.co/Qwen/Qwen3-1.7B @ 70d244cc86ccca08cf5af4e1e306ecf908b1ad5e` |
| ComfyUI v0.43.0（只是工具） | GPL-3.0 | `v0.43.0` |

这些组件都不限制生成的音频、不禁止商用。游戏只用生成的音频，不分发模型。

## 每一首

### `ash_explore`

- 候选：`ash_explore/take01`（种子 4102，源文件 sha256 `3eb3ef124ad69069e67e03a75d400aaad71c76a89fdb88ee16568dea246d320c`，审核仓库 54f2375）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，70 BPM，D minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game exploration music, 70 BPM, 4/4 time, D dorian minor, dusty, warm, wandering, ember-glow, gentle oud-like and nylon-string plucked melody, soft hand frame drum pattern, low sustained drone underneath, continuous, unbroken, steady, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no vocals, no lead singer, original composition
- 处理：循环从 53.1531 s 起 16 小节（2633142 帧），首尾折叠 41143 帧；增益 2.6 dB，限幅 0 dB；-16.9 LUFS，真峰值 -1.9 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `ash_fight`

- 候选：`ash_fight/take02`（种子 4206，源文件 sha256 `53a27be75c1198790b71446fe45ebba77ecb614dadbca8ce388a44f8a8e13822`，审核仓库 54f2375）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，140 BPM，D minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game combat music, 140 BPM, 4/4 time, D dorian minor, driving, resolute, gritty, low string ostinato, toms and frame drum groove, oud-like plucked accents, low drone, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, steady, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no vocals, no lead singer, original composition
- 处理：循环从 51.4111 s 起 16 小节（1316571 帧），首尾折叠 20571 帧；增益 2.5 dB，限幅 1.48 dB；-16.8 LUFS，真峰值 -1.6 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `ash_boss`

- 候选：`ash_boss/take04`（种子 4367，源文件 sha256 `3176b4ce450b8d8a56d2cd033475a2ecc8f7bbd3b495a827f52bf7d8758d64b5`，审核仓库 54f2375）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，140 BPM，D minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game boss battle music, 140 BPM, 4/4 time, D dorian minor, centred firmly on the root note D with a constant low D drone, low register only, dark and warm, muffled heavy low end, deep cellos and double basses playing a continuous driving ostinato on D, low trombones and tubas, deep war drums and low toms on every beat, no high strings, no bright brass, no high percussion, darker and heavier than the regular fight music, steady relentless pulse that never stops, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 10.2725 s 起 16 小节（1316571 帧），首尾折叠 20571 帧；增益 6.1 dB，限幅 2.44 dB；-17.2 LUFS，真峰值 -1.7 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `sting_bosskill`

- 候选：`sting_bosskill/take01`（种子 4401，源文件 sha256 `819534d6de0e933272841eef85ea11f8b813b9c35258f1461e460a1a0a558d43`，审核仓库 54f2375）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，70 BPM，D (open fifth D-A)，4/4；保存前固定 -6 dB
- 提示词：instrumental short triumphant musical sting for a dark fantasy game, about 5 seconds of music, rising swell of low brass and strings with a frame drum hit, resolving on an open fifth chord of D and A, then natural decay ring-out to silence, 70 BPM, 4/4 time, D, no vocals, original composition
- 处理：短音乐，取 0–5.15 s；增益 4.7 dB，限幅 0 dB；-17 LUFS，真峰值 -5.1 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `sting_death`

- 候选：`sting_death/take03`（种子 4502，源文件 sha256 `182bd4364d29e37a19c19479ca2d74e5de1477b79ac871c09b9958d57b00330a`，审核仓库 54f2375）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，70 BPM，D minor，4/4；保存前固定 -6 dB
- 提示词：instrumental short dark musical sting for a dark fantasy game, about 3 to 4 seconds of music, low descending phrase of low strings and low horn, falling, mournful and dark, then natural decay ring-out to silence, 70 BPM, 4/4 time, D minor, no vocals, original composition
- 处理：短音乐，取 0–6.5 s；增益 12.8 dB，限幅 2.5 dB；-20.4 LUFS，真峰值 -2 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130
