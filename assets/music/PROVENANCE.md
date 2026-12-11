# 录制音乐的来源记录

这里的音乐大多由 ACE-Step 1.5 根据我们写的文字描述生成（2026-12-01 用户批准 AI 生成音乐），另有 3 首是 OpenGameArt 上以 CC0 公开的曲子（2026-12-11 用户同意 AI 和 CC0 混用，见下面「CC0 曲子」），都由 `tools/music/build.mjs` 剪成循环、统一响度、编码。机器可读的同一份在 `provenance.json`，循环点和对齐指纹在 `manifest.json`。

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

## CC0 曲子

下面标「CC0」的几首来自 OpenGameArt，页面写明 CC0，上传者就是作者本人（2026-12-11 用户决定：页面快照和 sha256 存档、上传者是作曲者时，只有页面声明的 CC0 也算数）。页面快照在审核仓库 `licences/cc0-music/`，每首的页面原文、下载地址和 sha256 写在各自那一节；许可证文本在 `LICENSE-cc0-music.txt`。下载的原文件不进仓库，这里只放剪好的游戏文件。

合计 10.96 MB（Ogg Opus）/ 13.17 MB（AAC），按区懒加载，每区一套不到 2.2 MB；客户端只下它能放的那一种。缺槽位时按 manifest.json 里各区的 alias 用同区另一首顶上（现在六个大区都齐了，没有 alias）。

## 每一首

### `title_explore`

- 候选：`title_main/take01`（种子 10036，源文件 sha256 `52c19c84dd6665fddf1f8242920c511068ec9156cdf8806e41b779a7b414f9e4`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，70 BPM，D minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game title screen music, 70 BPM, 4/4 time, D dorian minor, ember-lit, solemn, quiet resolve, spacious, warm low plucked strings, soft sustained pad, distant frame drum, slow low horn swells, centred on the root note D, continuous, unbroken, steady, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 47.9768 s 起 16 小节（2633142 帧），首尾折叠 41143 帧；增益 4 dB，限幅 0 dB；-16.9 LUFS，真峰值 -1.7 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `ash_explore`

- 候选：`ash_explore/take01`（种子 4102，源文件 sha256 `3eb3ef124ad69069e67e03a75d400aaad71c76a89fdb88ee16568dea246d320c`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，70 BPM，D minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game exploration music, 70 BPM, 4/4 time, D dorian minor, dusty, warm, wandering, ember-glow, gentle oud-like and nylon-string plucked melody, soft hand frame drum pattern, low sustained drone underneath, continuous, unbroken, steady, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no vocals, no lead singer, original composition
- 处理：循环从 53.1531 s 起 16 小节（2633142 帧），首尾折叠 41143 帧；增益 2.6 dB，限幅 0 dB；-16.9 LUFS，真峰值 -1.9 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `ash_fight`

- 候选：`ash_fight/take02`（种子 4206，源文件 sha256 `53a27be75c1198790b71446fe45ebba77ecb614dadbca8ce388a44f8a8e13822`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，140 BPM，D minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game combat music, 140 BPM, 4/4 time, D dorian minor, driving, resolute, gritty, low string ostinato, toms and frame drum groove, oud-like plucked accents, low drone, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, steady, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no vocals, no lead singer, original composition
- 处理：循环从 51.4111 s 起 16 小节（1316571 帧），首尾折叠 20571 帧；增益 2.5 dB，限幅 1.48 dB；-16.8 LUFS，真峰值 -1.6 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `ash_boss`

- 候选：`ash_boss/take04`（种子 4367，源文件 sha256 `3176b4ce450b8d8a56d2cd033475a2ecc8f7bbd3b495a827f52bf7d8758d64b5`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，140 BPM，D minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game boss battle music, 140 BPM, 4/4 time, D dorian minor, centred firmly on the root note D with a constant low D drone, low register only, dark and warm, muffled heavy low end, deep cellos and double basses playing a continuous driving ostinato on D, low trombones and tubas, deep war drums and low toms on every beat, no high strings, no bright brass, no high percussion, darker and heavier than the regular fight music, steady relentless pulse that never stops, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 10.2725 s 起 16 小节（1316571 帧），首尾折叠 20571 帧；增益 5.87 dB，限幅 2.5 dB，母带真峰值压到 ≤ -1.79 dBTP（编码后两种格式都 ≤ −1 dBTP）；-17.4 LUFS，真峰值 -2 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `frost_explore`（CC0）

- 曲子：Crystal Glades (crystalglade_1.ogg)，作者 Tozan（https://opengameart.org/content/crystal-glades，页面日期 2019-07-23）
- 许可证：CC0 1.0 (stated on the OpenGameArt page)；页面原文「License(s): CC0」「Copyright/Attribution Notice: CC0 Attribution Optional」；2026-12-11 下载
- 下载文件：`crystalglade_1.ogg`（https://opengameart.org/sites/default/files/crystalglade_1.ogg），sha256 `81681729fb10d05715cb64850f4efc66cc7ce2ea44ae846be5cc9e479c77f9d3`；页面快照 cinder-ai-src `licences/cc0-music/pages/crystal-glades.html`（sha256 `9fcab6a947fb5a73bfd085a0cd2c73a8abbab1cdd199d695bde8eee46d691c23`，审核仓库 4e5325d）
- 处理：源文件 131–258 s 里取循环，起点在源文件 156.7143 s，16 小节长（2925714 帧，按槽位的名义节拍算；曲子本身没有稳定拍子），首尾折叠 45714 帧；高架滤波 5000 Hz -2 dB；增益 6.1 dB，限幅 0 dB；-17 LUFS，真峰值 -3.7 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `frost_fight`

- 候选：`frost_fight/take02`（种子 21006，源文件 sha256 `e66f67490b1cbda9078827100285aa5035ecaea8e3682991504d97cc4731e83c`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，126 BPM，E minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game combat music, 126 BPM, 4/4 time, E dorian minor, tense, brittle, pressing, pizzicato string ostinato on E, muted toms, glassy bell accents, centred on the root note E, steady, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 24.7666 s 起 16 小节（1462857 帧），首尾折叠 22857 帧；增益 4.4 dB，限幅 2.41 dB；-17 LUFS，真峰值 -1.6 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `frost_boss`

- 候选：`frost_boss/take01`（种子 22067，源文件 sha256 `144329a0755600e715494c7bd8750c1f7cfc306704dd932ed43db9158ea0f867`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，126 BPM，E minor (dorian)，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game boss battle music, 126 BPM, 4/4 time, E dorian minor, tense and pressing, centred firmly on the root note E with a constant low E drone, pizzicato and low string ostinato on E, deep low bell tolls, muted toms and deep drums on every beat, low register only, dark and warm, muffled heavy low end, no high strings, no bright brass, no high percussion, darker and heavier than the regular fight music, steady relentless pulse that never stops, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 45.6977 s 起 16 小节（1462857 帧），首尾折叠 22857 帧；增益 2 dB，限幅 0 dB；-17 LUFS，真峰值 -2.7 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `storm_explore`

- 候选：`storm_explore/take04`（种子 33006，源文件 sha256 `8d110f29d3ca03e43d0b99156f77d017289c68b3210d2edac76cf3f9a42e0166`，审核仓库 4e5325d）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，72 BPM，G phrygian dominant，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game exploration music, acoustic orchestral recording, live acoustic instruments only, 72 BPM, 4/4 time, G phrygian dominant, charged, ominous, brooding, low horns and low brass swells, soft tremolo cellos and basses, steady clockwork ticking played on an acoustic woodblock and the rim of a frame drum, soft low frame drum pulse, wordless low choir-like pad, centred on the root note G, continuous, unbroken, steady, no electronic sounds, no synthesizer, no synth pads, no drum machine, no lo-fi, no chiptune, no trip-hop, no vocal chops, no sampled voice, not playful, not quirky, not whimsical, not cartoonish, no marimba, no kalimba, no music box, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：只在源文件 80–144.3 s 里找，循环从 83.3632 s 起 16 小节（2560000 帧），首尾折叠 40000 帧；增益 5.6 dB，限幅 1.03 dB；-17 LUFS，真峰值 -2 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `storm_fight`

- 候选：`storm_fight/take02`（种子 31005，源文件 sha256 `2b1368c17b46636d6ef42e049796e445ff4dae60eb46f3ff61c2d36dd2c57ef9`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，144 BPM，G phrygian dominant，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game combat music, 144 BPM, 4/4 time, G phrygian dominant, relentless, grand, crackling, driving tremolo strings, low horns, mechanical ticking percussion and toms, centred on the root note G, steady, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 41.653 s 起 16 小节（1280000 帧），首尾折叠 20000 帧；增益 7.8 dB，限幅 0.69 dB；-17 LUFS，真峰值 -1.7 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `storm_boss`

- 候选：`storm_boss/take02`（种子 32141，源文件 sha256 `ae8a2bf53022e3c3e9e51f00876ecce2046ddc26fedfd1711ff17f842ce6af58`，审核仓库 703e8b9）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，144 BPM，G phrygian dominant，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game boss battle music, 144 BPM, 4/4 time, G phrygian dominant, grand and relentless, driving steady four-on-the-floor low drums, tight rhythm, locked tempo, string-led, a strong tight kick drum and a low taiko pulse on every beat, driving low string ostinato in steady eighth notes on G, cellos and basses, low brass accents, centred firmly on the root note G with a constant low G drone, low register only, dark and warm, muffled heavy low end, no high strings, no bright brass, no high percussion, darker and heavier than the regular fight music, steady relentless pulse that never stops, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 37.4786 s 起 16 小节（1280000 帧），首尾折叠 20000 帧；增益 2.6 dB，限幅 0 dB；-16.9 LUFS，真峰值 -2.8 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `abyss_explore`（CC0）

- 曲子：The Deeper Caverns (the_deeper_caverns.flac)，作者 Tsorthan Grove（https://opengameart.org/content/the-deeper-caverns，页面日期 2021-12-12）
- 许可证：CC0 1.0 (stated on the OpenGameArt page)；页面原文「License(s): CC0」「Copyright/Attribution Notice: CC0 / Public Domain. No Rights Reserved. Free to use, no attribution required.」；2026-12-11 下载
- 下载文件：`the_deeper_caverns.flac`（https://opengameart.org/sites/default/files/the_deeper_caverns.flac），sha256 `895d2d438e0063ca688bbc6b3639c214d8e4a55e22b4b7b8b2a572bc7c947950`；页面快照 cinder-ai-src `licences/cc0-music/pages/the-deeper-caverns.html`（sha256 `a1a1a6fa812e0cfbd35eb6625cd6252e10628a9de8cb6f5c2b5c5293dc8a0493`，审核仓库 4e5325d）
- 处理：源文件 90–187 s 里取循环，起点在源文件 102.9783 s，16 小节长（3072000 帧，按槽位的名义节拍算；曲子本身没有稳定拍子），首尾折叠 48000 帧；重采样移调 -1 半音（ffmpeg asetrate + aresample (soxr)，长度跟着变）；增益 8.4 dB，限幅 0 dB；-17 LUFS，真峰值 -3.1 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `abyss_fight`

- 候选：`abyss_fight/take02`（种子 41012，源文件 sha256 `2895c204a263f6b9f607101f5a5ce66d0b5bccc10af987f0979d1ccd9e6d1fff`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，120 BPM，C# phrygian，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game combat music, 120 BPM, 4/4 time, C sharp phrygian, heavy, grinding, dread, low grinding string ostinato on C sharp, deep pulse, low bells, heavy drums, centred on the root note C sharp, steady, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 49.9158 s 起 16 小节（1536000 帧），首尾折叠 24000 帧；增益 0.6 dB，限幅 0 dB；-16.9 LUFS，真峰值 -2.5 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `abyss_boss`

- 候选：`abyss_boss/take04`（种子 45002，源文件 sha256 `9d9516705b0c3ccdce701727852c7ffcd246198a84ed9cec99fa966999830c32`，审核仓库 4e5325d）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，120 BPM，C# phrygian，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game boss battle music, acoustic orchestral recording, live acoustic instruments only, 120 BPM, 4/4 time, C sharp phrygian, heavy dread, centred firmly on the root note C sharp with a constant low string drone, dissonant low brass, wordless low choir-like pad, grinding low cello and double bass ostinato, deep taiko drums on every beat, low register only, dark and warm, muffled heavy low end, no high strings, no bright brass, no high percussion, darker and heavier than the regular fight music, steady relentless pulse that never stops, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no electronic sounds, no synthesizer, no synth pads, no drum machine, no lo-fi, no chiptune, no trip-hop, no vocal chops, no sampled voice, not playful, not quirky, not whimsical, not cartoonish, no marimba, no kalimba, no music box, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 45.4563 s 起 16 小节（1536000 帧），首尾折叠 24000 帧；增益 1.1 dB，限幅 0 dB；-17.1 LUFS，真峰值 -3.6 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `rift_explore`

- 候选：`rift_explore/take02`（种子 50031，源文件 sha256 `848866274e01497a7fd18c9c05b8956908e0649c2f0f54475616b3f1c57a0a8c`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，70 BPM，F lydian, 6/8，6/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game exploration music, 70 BPM, 6/8 time, F lydian, weightless, starlit, uneasy underneath, harp and crystal-like plucks, airy pads, soft shimmering bells, centred on the root note F, continuous, unbroken, steady, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 20.5433 s 起 12 小节（2962286 帧），首尾折叠 41143 帧；增益 3.3 dB，限幅 0 dB；-17 LUFS，真峰值 -1.9 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `rift_fight`

- 候选：`rift_fight/take01`（种子 51003，源文件 sha256 `2811efeb819fcdcdb3fc7566c4e6d86bd999fdeb90c8cb44c2991f1ed5716aab`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，140 BPM，F minor，4/4；保存前固定 -9 dB
- 提示词：instrumental dark fantasy game combat music, 140 BPM, 4/4 time, F minor, urgent, cosmic, darker not brighter, string ostinato on F, frame drums, airy pad underneath, centred on the root note F, steady, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 29.1469 s 起 18 小节（1481143 帧），首尾折叠 20571 帧；增益 6.7 dB，限幅 4.8 dB（按真峰值检测，最多 5 dB）；-17.1 LUFS，真峰值 -2 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `rift_boss`

- 候选：`rift_boss/take03`（种子 52119，源文件 sha256 `f07a4e1c2bbcee814f390e128ec4df90d5640935b2acc90d4be1a1eeaac4689f`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，140 BPM，F minor，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game boss battle music, 140 BPM, 4/4 time, F minor, urgent and cosmic, centred firmly on the root note F with a constant low F drone, low string ostinato on F, wordless low choir-like pad, deep frame drums, low register only, dark and warm, muffled heavy low end, no high strings, no bright brass, no high percussion, darker and heavier than the regular fight music, steady relentless pulse that never stops, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, a constant low drone on the root note under everything, the root note is the home note throughout, steady driving rhythm in every bar with no breaks, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 47.1509 s 起 18 小节（1481143 帧），首尾折叠 20571 帧；增益 1.7 dB，限幅 0 dB；-16.9 LUFS，真峰值 -6 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `crown_explore`

- 候选：`crown_explore/take01`（种子 60001，源文件 sha256 `cae17d913b3ae85a39cdbdc74cc0c344a171f5310de099c4d32602de1969d554`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，66 BPM，B harmonic minor，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game exploration music, 66 BPM, 4/4 time, B harmonic minor, ceremonial, solemn, candle-lit, organ-like sustained pad, wordless low choir hum, low strings, centred on the root note B, continuous, unbroken, steady, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 61.8241 s 起 16 小节（2792728 帧），首尾折叠 43636 帧；增益 1.2 dB，限幅 0 dB；-17 LUFS，真峰值 -4.1 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `crown_fight`

- 候选：`crown_fight/take03`（种子 61011，源文件 sha256 `7a3dddcb8789e2d3e279363517fcda3541985e29c2f6da3c4adde6451e527cae`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，132 BPM，B harmonic minor，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game combat music, 132 BPM, 4/4 time, B harmonic minor, defiant, driving, low string ostinato on B, taiko-like drums, organ-like pad underneath, centred on the root note B, steady, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 46.3448 s 起 16 小节（1396364 帧），首尾折叠 21818 帧；增益 -0.4 dB，限幅 0 dB；-17 LUFS，真峰值 -5.3 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `crown_boss`

- 候选：`crown_boss/take02`（种子 62031，源文件 sha256 `328baed00786a143d3a9a39d060db9d45659fd26ec9a6a55fb2973f5b3dfa200`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，132 BPM，B harmonic minor，4/4；保存前固定 -6 dB
- 提示词：instrumental dark fantasy game boss battle music, 132 BPM, 4/4 time, B harmonic minor, final fury, centred firmly on the root note B with a constant low B drone, wordless low choir swells, low brass, low strings on B, taiko-like deep drums, low register only, dark and warm, muffled heavy low end, no high strings, no bright brass, no high percussion, darker and heavier than the regular fight music, steady relentless pulse that never stops, mid-focused mix that leaves room for sound effects, no cymbal wash, no bright hi-hats, not dense, no intro build, no fade in, no fade out, no ending, no pauses, no silence, no breaks, no stops, no vocals, no lead singer, original composition
- 处理：循环从 48.1887 s 起 16 小节（1396364 帧），首尾折叠 21818 帧；增益 2.1 dB，限幅 0 dB；-16.9 LUFS，真峰值 -4.1 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `sting_bosskill`

- 候选：`sting_bosskill/take01`（种子 4401，源文件 sha256 `819534d6de0e933272841eef85ea11f8b813b9c35258f1461e460a1a0a558d43`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，70 BPM，D (open fifth D-A)，4/4；保存前固定 -6 dB
- 提示词：instrumental short triumphant musical sting for a dark fantasy game, about 5 seconds of music, rising swell of low brass and strings with a frame drum hit, resolving on an open fifth chord of D and A, then natural decay ring-out to silence, 70 BPM, 4/4 time, D, no vocals, original composition
- 处理：短音乐，取 0–5.15 s；增益 4.7 dB，限幅 0 dB；-17 LUFS，真峰值 -5.1 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `sting_death`（CC0）

- 曲子：Game Over Dark Short Music Clips (gameoverstrangesounding.wav)，作者 Robin Lamb（https://opengameart.org/content/game-over-dark-short-music-clips，页面日期 2022-12-31）
- 许可证：CC0 1.0 (stated on the OpenGameArt page)；页面原文「License(s): CC0」「Copyright/Attribution Notice: Robin Lamb」；2026-12-11 下载
- 下载文件：`gameoverstrangesounding.wav`（https://opengameart.org/sites/default/files/gameoverstrangesounding.wav），sha256 `65592d858a0dee281c0546c4314fbc9674335c7105c2c37a0ac7ebffd15b3eb9`；页面快照 cinder-ai-src `licences/cc0-music/pages/game-over-dark-short-music-clips.html`（sha256 `933f408177cd928cafeb0f6edd09adeb6662cb30c2b47416b9ac4be025d79173`，审核仓库 4e5325d）
- 处理：短音乐，取源文件 0–7.6 s，结尾 0.15 s 淡出；增益 10.4 dB，限幅 0 dB；-17 LUFS，真峰值 -3.6 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130

### `sting_victory`

- 候选：`sting_victory/take06`（种子 70005，源文件 sha256 `3b8333b221edb5176f51f64041d49c1e6ad35b72c0f01d9e6fd7e221c8014bd3`，审核仓库 db4a345）
- 生成：ACE-Step 1.5 turbo (AIO, ComfyUI repack)，8 步，cfg 1，euler / simple，70 BPM，D，4/4；保存前固定 -6 dB
- 提示词：instrumental short victory musical theme for a dark fantasy game, about 8 to 10 seconds of music, warm triumphant but solemn, low brass and strings rising, frame drum, resolving on a D chord, then natural decay ring-out to silence, 70 BPM, 4/4 time, D, no vocals, original composition
- 处理：短音乐，取 0–10.3 s；增益 2.8 dB，限幅 0 dB；-17 LUFS，真峰值 -2.5 dBTP；ffmpeg n8.1.3-1018-g945159fc5b-20261130
