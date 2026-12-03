# tools/music：录制音乐（AI 生成的循环）的剪辑、验证和打包

游戏里的播放在 `js/music-rec.js`（`G.musicRec`，挂在 `js/score.js` 的 `G.music` 上），资源在 `assets/music/`。这里的脚本把审核仓库里的 AI 生成候选（48 kHz FLAC + 每个 take 一份 JSON）做成游戏用的文件。

ffmpeg 要 ≥ 5、带 libopus、aac、ebur128，用 `$FFMPEG` 指定路径（没设就找 PATH）；每个脚本都会把用到的 ffmpeg 和 libopus 版本打印出来，`build.mjs` 也写进每首的 JSON。

| 文件 | 作用 |
|---|---|
| `slots.json` | 每个槽位的名义参数：BPM、每小节几拍、小节数、48 kHz 下循环的精确帧数（探索 = 2 × 战斗 / 首领，三首能同步跑）；短音乐只有最长秒数 |
| `analyze.mjs` | 量每个 take：节拍（名义 BPM ±3 % 里找起音包络折叠最尖的）、拍子飘了多少、4 kHz 以上占比、频谱重心、响度、真峰值 |
| `build.mjs` | 剪循环并编码：节拍偏差 ≥ 0.02 % 先拉到名义节拍；按下拍找循环起点（候选按「开头和循环结束后那一段像不像」打分，取第一个接缝检查通过的）；循环结束后那一拍等功率折回开头；前后加余量（循环最后 0.25 s + 循环 + 循环开头 0.5 s）；环形限幅（最多 2.5 dB）后到 −17 LUFS、母带真峰值 ≤ −1.5 dBTP；编码 Ogg Opus 96k 和 AAC 128k，解码回来核对长度、对齐、响度和接缝 |
| `seam.mjs` | 接缝检查（Node）：相邻采样差、4 kHz 以上 10 ms 窗能量、谱通量，和循环内部的分布比；电平连续性和内部各条小节线比 |
| `check.mjs` | 浏览器里验证（起 Chrome 和 WebKit，走池）：两种格式在 48 / 32 kHz 下解码，用 `js/music-rec.js` 的 `align` / `place` 对齐，按游戏的方式循环 3 遍检查接缝，和母带比相关 |
| `listen.mjs` | 试听包：每个 take 一个循环、接缝前后 8 秒、推荐那几首连放 3 遍、按游戏规则切换的同步演示 |
| `capture.mjs` | 游戏里实录一段（新角色在灰烬荒原：逛 → 打两群怪 → 回到探索 → 打首领并打死），MediaRecorder 录游戏自己的混音；`--src gen` 录生成音乐做对照，`--sfx 0 --amb 0` 只录音乐 |
| `pack.mjs` | 把选定的 take 放进 `assets/music/`，写 `manifest.json`（循环点、对齐指纹、游戏内电平）、`provenance.json` 和 `PROVENANCE.md` |

## 一首新音乐怎么上

```bash
export FFMPEG=<ffmpeg 路径>
node tools/music/analyze.mjs <审核仓库>/music <out>/takes.json                 # 量
cc-slot batch <名字> build -- node tools/music/build.mjs <审核仓库>/music <build> frost_explore/take01 ...
cc-slot pool <名字> lab -- node tools/music/check.mjs <build> <build>/check.json both
node tools/music/listen.mjs <build> <试听目录> picks.json
node tools/music/pack.mjs <build> picks.json assets/music <审核仓库>/music <审核仓库提交号>
```

新的区先在 `slots.json` 里加上它的槽位（探索的帧数要是战斗的 2 倍，取偶数；拍号不是 4 的，比如坠星裂谷探索曲的 6/4，选两边都是整小节的长度：12 小节 = 战斗 18 小节的 2 倍）。`pack.mjs` 的 picks 按区写（现在用的在 storm-music 的笔记里，`picks-all.json`；后来补进审核仓库的 take 用 `"revs": { "<id>": "<提交号>" }` 记它自己的提交号）：

```json
{ "zones": { "title": { "explore": … }, "storm": { "explore": …, "fight": …, "boss": … },
             "rift": { "explore": …, "fight": …, "boss": …, "stings": { "bosskill": "victory" } } },
  "stings": { "bosskill": …, "death": …, "victory": … } }
```

- `title`：标题画面和开场故事放的，只有一首探索曲。
- `alias`：这一区缺的槽位用同区哪一首顶上，比如 `"alias": { "boss": "fight" }` 让首领战接着放战斗曲（雷鸣遗迹 2026-12-01 到 12-03 就是这样，之后补上了首领曲，现在没有区用 alias）。补上缺的那首时，picks 里加上它、删掉 `alias`，重新打包就行，代码不用改。没写 alias 又缺的，游戏里按 首领 → 战斗 → 探索 往下退；整区没有探索曲就放生成音乐。
- `stings`：这一区换别的短音乐（坠星裂谷、余烛殿打死首领放 `victory`）。短音乐用到才载。
- 游戏里按大区找这一套：`js/music-rec.js` 的 `regionOf(区域 id)`，地图改成「大区 → 几块地方」时只改这一个函数。
- `MUSIC_SKIP='<槽位>/<take>:<候选号>'` 让 `build.mjs` 跳过某个循环候选（比如母带和 Opus 的接缝过了、AAC 的差一点）。

## 几个要知道的

- 文件布局里的前后余量是给编解码器的：实测 MP3 头尾补的采样不裁（Chrome 多 815 帧、WebKit 多 1920 帧），所以不用 MP3；AAC 在这台 WebKit 里比 Chrome 少几百帧（少在结尾），Opus 两边都精确。游戏解码后长度差超过 2 帧就用指纹对齐一次。
- 中 / 低画质按 32 kHz 解码（`OfflineAudioContext`），内存省三分之一；循环点按采样率换算，可能有 1 个采样的偏差，接缝检查在 32 kHz 下也跑过。
- 游戏内电平：文件都是 −17 LUFS，`pack.mjs` 的 `GAIN_DB` 按实录（`capture.mjs`，同一套流程录制对生成）对齐到生成音乐的电平。
- 选 take 只看测量（没人听得到）：接缝、节拍、4 kHz 以上占比、频谱重心、响度起伏、8 秒窗的调性、孤立的咔哒声、谱通量突变、立体声塌缩；首领曲不能比选中的战斗曲亮；短音乐看和声走向和音高 / 重心的走向。每一轮的打分表在 music-ai 的笔记里（灰烬荒原 `scoring.md`，其余各区 `zones/<区>.md`）；雷鸣遗迹首领曲的那一轮在 storm-music 的笔记里（`storm-boss.md`，多量了拍子跟底鼓对得多齐、2–5 kHz 打击声频段占比）。
