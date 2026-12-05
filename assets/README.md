# 外部素材（CC0，另有 AI 生成的件：一件布景、三只首领的外观、主角和十一种小怪的外观、十一只小首领的外观、拾烬客的外观、一批技能件和绊雷、武器和装备掉落、背景音乐）

地面和岩石的贴图从 2026-11-27（tex-rest）起全由我们自己的脚本生成，仓库里没有第三方贴图了。

| 目录 | 来源 | 许可证 |
| --- | --- | --- |
| `generated/` | `tools/gen-ground-textures.mjs` 按固定种子程序化生成的地面覆盖层（`g_cover_*`）和贴花图集（`g_decals`）；`tools/gen-paint-textures.mjs` 按固定种子画的平铺贴图（`p_mud` 龟裂焦土、`p_burn` 焦痕碎石、`p_rock` 棱面石头，第 0 区的路面 / 粗糙地面 / 虚空地面和岩石三向投影；`p_ice` 冰面、`p_snow` 带雪的冻泥、`p_frock` 层状岩，第 1 区的同样几处；`p_slab` 错缝的切石板、`p_grit` 砂砾地、`p_srock` 方正的层状岩块，第 2 区的同样几处；`p_basalt` 层状的玄武岩台面、`p_cinder` 积灰的熔渣壳、`p_drock` 柱状节理的暗岩，第 3 区（余烛殿沿用）的同样几处；`p_glass` 熔融琉璃板、`p_regol` 月岩碎屑地、`p_slate` 劈开的板岩，第 4 区的同样几处；种子写在 `tools/paint-tex.mjs` 每张图的 `seed` 里：p_mud 211、p_burn 307、p_rock 101、p_ice 401、p_snow 503、p_frock 607、p_slab 701、p_grit 809、p_srock 907、p_basalt 1103、p_cinder 1201、p_drock 1307、p_glass 1409、p_regol 1511、p_slate 1613），清单 `generated/manifest.json` 记着生成器、种子、原始像素和 JPEG 的 sha256 | 原创（我们自己画的，不是第三方素材） |
| `ca/` | 自产布景件：`art/` 下的 Blender 生成脚本按固定种子生成（`npm run build:art`，见 `docs/art-pipeline.md`），清单 `ca/manifest.json` 记着每件的生成器、参数、种子和 sha256；`ship` 为 true 的件打进 `js/assets/kit-<区>.js` | 原创（我们自己的脚本生成，不是第三方素材） |
| `music/` | AI 生成的音乐（2026-12-01 起：标题画面一首，六个大区各有探索 / 战斗 / 首领三首循环（雷鸣遗迹的首领曲 2026-12-03 补上，之前首领战接着放战斗曲），打死首领、倒下、胜利（坠星裂谷和余烛殿的首领）三段短音乐；见下面「AI 生成」）：ACE-Step 1.5 按我们写的文字描述生成，`tools/music/build.mjs` 剪成循环、统一到 −17 LUFS、编码成 Ogg Opus 和 AAC 两份，`js/music-rec.js` 播放；清单 `music/manifest.json`，来源记录 `music/provenance.json` / `music/PROVENANCE.md` | 组件许可证见下面「AI 生成」；输出不受限制 |
| `ai/` | AI 生成的布景件和武器（试点，2026-11-26 起；见下面「AI 生成」）：用户用文生图 → 图生 3D 生成源模型，`art/ai/importer.py`（武器走 `art/ai/weapon.py`）处理成游戏用的件，每件一个目录（来源记录 `provenance.json`，布景件另有反照率贴图） | 组件许可证见下面「AI 生成」；输出不受限制 |
| `ui/` | `mm-atlas.png`：小地图的像素图标图集（minimap-v2）。`tools/mm-atlas/gen.mjs` 在游戏页面里用游戏自己的构造函数建出每种怪 / 首领 / 道具，渲染后按脚本缩成像素图标（限色到像素色板、描边、王冠 / 六边形框；清单 `tools/mm-atlas/kinds.json`），同时写出 `js/assets/mm-atlas.js`。全是脚本生成的，不手画像素、不用 AI 画图；来源的模型各自的许可见本表其他行。新的怪 / 首领在清单里加一项再跑一遍（要开 Chrome），`tools/check-art.mjs` 会查图集和清单、`js/data.js` 对得上 | 自产 |
| `story/` | 开场故事的画格（`js/story.js` 放的时候才加载）：`tools/story/bake.mjs` 用游戏自己的引擎摆拍（角色、区域、首领都是游戏里现成的，用到的第三方模型就是上面这些 CC0 包），再加墨线 / 平涂分阶 / 网点烘成分层 webp，见 `tools/story/README.md` | 原创（游戏画面的渲染图，不是第三方素材） |
| `ui/worldmap.webp` | 世界地图的底图（第一次打开地图页才加载，关掉就放掉）：`tools/worldmap/bake.mjs` 用游戏自己的引擎给每个区域的每一片（15 个地点）建一张固定种子的布局、俯拍地形，每一片贴在自己的地点底下、按地图上区域底的位置拼起来，加土路、压暗、四周渐暗；同一份代码出同一张图 | 原创（游戏画面的渲染图，不是第三方素材） |
| `kaykit-dungeon-remastered/` | KayKit Dungeon Remastered 1.0，Kay Lousberg，https://kaylousberg.itch.io/kaykit-dungeon-remastered | CC0（`LICENSE.txt`）；2026-11-22（models-drop）起不再打进游戏，源文件和许可证留作记录 |
| `kaykit-halloween-bits/` | KayKit Halloween Bits 1.0，Kay Lousberg，https://kaylousberg.itch.io/halloween-bits | CC0（`LICENSE.txt`）；2026-11-22（models-drop）起不再打进游戏，源文件和许可证留作记录 |
| `kenney-nature-kit/` | Kenney Nature Kit 2.1，https://kenney.nl/assets/nature-kit | CC0（`License.txt`）；2026-11-22（models-drop）起不再打进游戏，源文件和许可证留作记录 |
| `quaternius-modular-men/` | Quaternius Ultimate Modular Men（Adventurer），https://quaternius.com/packs/ultimatemodularcharacters.html | CC0（`License_ModularMen.txt`） |
| `quaternius-animated-zombie/` | Quaternius Animated Zombie（Zombie），https://quaternius.com/packs/animatedzombie.html | CC0（包里没有许可证文件，按包页面的 CC0 记在 `License_AnimatedZombie.txt`） |
| `quaternius-animated-monster/` | Quaternius Animated Monster（Skeleton），https://quaternius.com/packs/animatedmonster.html | CC0（`License_AnimatedMonster.txt`） |
| `quaternius-easy-enemy/` | Quaternius Easy Enemy（Spider），https://quaternius.com/packs/easyenemy.html；ai3d-spitter 起喷吐者的网格换成 AI 生成的（见下面「AI 生成」），骨架和绑定姿态还从这里的 `Spider.glb` 取（`art/ai/char_rig.py` 读它）；anim-own 起不再用这里的动作 | CC0（`License_EasyEnemy.txt`） |

- 贴图的格式：每套三张 JPEG，`albedo.jpg`、`normal.jpg`（OpenGL 法线）、`arh.jpg`（R 遮蔽 / G 粗糙度 / B 高度）。清单在 `tools/asset-sources.json`。原来下载照片贴图的 `tools/prep-textures.mjs` 已经用不上，tex-rest 时删掉了，要看的话在 git 历史里。
- 程序化贴图：`node tools/gen-ground-textures.mjs` 重新生成 `generated/` 下的贴图（像素在 `tools/ground-tex.mjs` 里只用 Node 按固定种子算，同样的代码出同样的像素；JPEG 编码借 playwright-core 的 Chrome），格式同上，但只出 `tools/asset-sources.json` 里 `kinds` 列的通道（贴花图集和覆盖层的法线游戏里不采样，不出）；贴花图集的 `arh.jpg` 的 G 通道是不透明度。每张图的生成函数、原始像素和 JPEG 的 sha256 记在 `generated/manifest.json`，`npm run check:art` 重新算像素核对（tex-t2）。
- 贴图的画质档（tex-t2）：`tools/asset-sources.json` 的贴图条目可以写 `lo: true`（低档用 `<id>/lo/` 下的小图）或 `skipLow: true`（低档整套不解码，游戏给透明占位图，比如低档不画的贴花图集 `g_decals`）。贴图预算在 `art/budgets.json` 的 `textures`，check-art 按每区、每档算显存。
- 画的平铺贴图：像素在 `tools/paint-tex.mjs`（只用 Node），`node tools/gen-paint-textures.mjs` 重新生成 `generated/p_*/`（512² 的 albedo / normal / arh，另有低档用的 256² `lo/albedo.jpg`、`lo/arh.jpg`，低档不传法线贴图）。JPEG 由清单里钉住的 Chrome 版本编码，版本不同会拒绝（换版本加 `--rebase`）；`node tools/gen-paint-textures.mjs --check` 只用 Node 重算像素、核对清单里的 sha256。2026-11-24（tex-t1）起第 0 区不再用照片贴图，只有第 0 区用过的 `mud_cracked_dry_03`、`burned_ground_01` 从 `polyhaven/` 删掉了（`dark_rock` 深渊还在用）。2026-11-26（tex-t3）起第 1 区也不再用照片贴图：`ambientcg/Ice002`、`Snow013` 只有第 1 区用过，删掉了；`Rock035` 雷鸣遗迹和坠星裂谷还在用（rock-grey 包），留着。2026-11-27（tex-rest）起第 2、3、4 区和余烛殿也不再用照片贴图：`polyhaven/`（dark_rock、dark_rock_02、monastery_stone_floor、rocky_trail、slate_floor、moon_01）和 `ambientcg/`（Rock035，还有从 zones-polish 起就没用的 Lava001）整个删掉了，连同许可证文件；rock-dark、rock-grey 两个包也不再打。
- 模型：原样从各素材包复制（KayKit 的 `.gltf.glb` 改名为 `.glb`）。KayKit / Kenney 这三个包从 2026-11-22 起不再打包（`tools/asset-sources.json` 里没有 `models` 包了，布景全是 `ca/` 自产件）。`ca/` 下的自产件是生成物，不要手改：改 `art/` 下的脚本或 `art/catalog.py` 再重新生成，`npm run check:art`（也是 test:func 的第一步）核对预算、命名、原点和清单。
- 角色动作：全部自制。游魂、烬骸仆从、喷吐者的待机 / 走 / 跑 / 受击 / 死亡 / 蓄力 / 喷吐由 `js/world.js` 的「自制动作」一节按各自骨架的关节位置现算（解析 IK + 写在代码里的关键姿势），不用外来的动作包（2026-11-27 起；以前的 Universal Animation Library 动作包已删掉）。
- 打包：`node tools/pack-assets.mjs` 把这里的文件转成 `js/assets/*.js`（base64），游戏从 `file://` 打开也能用。改了这里的文件要重新打包，生成的 JS 一起提交。
- 角色模型（Quaternius 2018–2020 的免费包，CC0；2025 年以后的 Quaternius 包是 QAL 许可，不用）：源文件原样放在 `quaternius-*/`（`.gltf` / `.fbx`），
  `node tools/convert-chars.mjs`（无头 Chrome + three r128 的 FBXLoader / GLTFLoader，`tools/vendor/` 里是转换用的 r128 原版文件）转成同目录下精简的 `.glb`
  （只留骨骼、蒙皮网格、要用的动作；Adventurer 的背包不转），再由 `pack-assets.mjs` 打进 `js/assets/chars.js`。游戏端在 `js/world.js` 的「C 模型」一节同步解析，
  把网格重新摆到程序化骨架的静止姿态、蒙皮到程序化关节上，原有动作照常驱动；`chars.js` 缺失或解析失败时用程序化角色。

## AI 生成

2026-11-26 起用 AI 生成模型（用户批准）：先是一件静态布景（试点），之后熔渣巨像、雷霆监察者、衔星巨兽的外观也换成 AI 生成的模型，骨架、动作和招式都没动，只换了网格和贴图。2026-11-27 起技能放出来的实心小件（冰系、雷桩、熔光炮台）和绊雷也换成 AI 生成的模型，判定和数值都没动；2026-11-29 燎地改成熔岩浪时，缝的岩沿、翘起的地壳板和熔岩碎块也用 AI 生成的件；主角的外观也换成 AI 生成的模型，程序化骨架、动作、挂点和模拟都没动，Adventurer 留作退路。2026-11-26 用户还要求武器也试一试：先试点剑、长杖、战锤、机炮四种，通过审核以后所有武器种类和七种装备掉落都换上了（手里拿的和掉在地上的），处理见下面。游魂和烬骸仆从的外观随后也换了，骨骼集合和现网的 Zombie / Skeleton 一样，原来的模型留作退路。喷吐者的网格也换成 AI 生成的，贴在原来 Spider 的骨架上，骨架和动作没动。2026-12-01 起区域重做的七种新怪（余烬投手、溺骨者、渊铠卫、铜壳哨兵、冰壳蟾、雷鬣、熔岩蠕虫）也用 AI 生成的模型，行动都是现有的 AI 类型，模型按需加载。2026-12-02 起小首领也逐只换上自己的 AI 生成外观（只换外观，招式和数值走本体那种怪和小首领名册），模型同样按需加载。2026-12-02 异兆「拾烬客」也换成 AI 生成的外观（用户要求），互动、货架都没动。2026-12-05 起各大区的怪改成各区专属（用户要求大区之间怪物类型完全不同），先上雷枢石卫，数值照抄它顶替的那种怪。

| 件 | 用在哪 | 来源记录 |
| --- | --- | --- |
| `ca/frost_waystone`（路标石：风化的石柱立在碎石和积雪的基座上） | 霜骨沼泽岸边，每区 3–6 块，低画质不显示 | `ai/frost_waystone/provenance.json` |
| `ai/spitter/spitter.glb`（喷吐者：八条腿的蜘蛛形小怪，冷橄榄绿的甲壳，腹背上四个发光囊） | 喷吐者的网格（`js/assets/chars.js` 的 spider），所有画质同一份 | `ai/spitter/provenance.json` |
| `ca/boss_golem`（熔渣巨像：玄武岩块拼成的巨像，胸口是拱形铁栅炉膛，肩上两根短烟囱）、`ca/boss_golem_lo`（低画质的减面版） | 第 0 区首领，`js/assets/boss-golem.js`；低画质用减面版 | `ca/boss/golem.provenance.json` |
| `ca/boss_warden`（雷霆监察者：悬浮的石柱，青铜领环上一只眼，两只石护手，三块护盾板绕着转）、`ca/boss_warden_lo`（低画质的减面版） | 雷鸣遗迹首领，`js/assets/boss-warden.js`；低画质用减面版 | `ca/boss/warden.provenance.json` |
| `ca/boss_behemoth`（衔星巨兽：石墨灰的四足巨兽，背上一排岩甲，两只青色晶角，嘴里含着一颗星）、`ca/boss_behemoth_lo`（低画质的减面版） | 坠星裂谷首领，`js/assets/boss-behemoth.js`；低画质用减面版 | `ca/boss/behemoth.provenance.json` |
| `ca/aiwpn_<种>`、`_lo`：剑、长杖、短杖、战锤、太刀、机炮（另有枪管束 `_barrel`）、左轮、焚炉喷枪、鹰眼长弓、追猎弓、符文弓、冰弓 | 手里（lo，烘进主角骨架）和掉落（高 / 中 hi、低 lo），默认开，`&aiwpn=0` 关掉 | `ai/wpn_<种>/provenance.json` |
| `ca/aiwpn_daggers`、`ca/aiwpn_lantern`、`ca/aiwpn_banner`（各带 `_lo`）：双匕、提灯、魂幡 | 只做掉落模型（手里照旧是脚本件；提灯的低画质掉落也是） | `ai/wpn_<种>/provenance.json` |
| `ca/aiwpn_helm`、`body`、`gloves`、`boots`、`belt`、`ring`、`amulet`（各带 `_lo`）：头盔、胸甲、手套、靴子、腰带、戒指、护身符 | 装备的掉落模型 | `ai/gear_<栏位>/provenance.json` |
| 技能件：冰晶、冰凌、冰碴、冰簇、雷桩（晶柱 + 底座）、冰棱（刻式件、投射物零件各一份，投射物另有低画质减面版） | 冰系技能（冰脊、坠凌、冰棱、冰爆、冰系命中和碎块、冰片 / 冰棱投射物）、雷桩；`js/assets/skill-pieces.js`，几十到一百多个三角形、一面一色、没有贴图 | `ai/skill-ice-spike`、`skill-ice-icicle`、`skill-ice-chunk`、`skill-ice-cluster`、`skill-ice-shard`、`skill-pylon` 下的 `provenance.json` |
| 技能件：熔光炮台（铁灰的炮座、三条腿和炮头 + 余烬色的炮管） | 熔光射线放下的炮台；`js/assets/skill-pieces.js`（炮座 150 + 炮头 150 + 炮管 99 个三角形、一面一色、没有贴图） | `ai/skill-turret/provenance.json` |
| 技能件：燎地的熔缝岩沿和收尖的尽头、翘起的地壳板（带被熔岩照亮的底面）、熔岩碎块（带裂纹的几面） | 燎地的熔岩浪（缝两边的岩沿、浪头两边顶出来的断板、崩出去的碎块；缝里的亮缝游戏里另画）；`js/assets/skill-pieces.js`（岩沿 150、尽头 150、地壳板 150 + 99、碎块 92 + 28 个三角形，一面一色、没有贴图）；用的是 fissure-seg-02、fissure-end-01、heave-slab-02、lava-chunk-02（同一批里缝最干净、尽头最平、底面橙色最完整、裂纹最清楚的那件） | `ai/skill-fissure`、`skill-fissure-end`、`skill-heave-slab`、`skill-lava-chunk` 下的 `provenance.json` |
| `ca/aitower_base`、`_lo`（雷塔的塔座：四道扶壁的暗铁底座、三道铜箍的立柱、顶上平的铜盘）；技能件 `towerCrystal`（双尖晶体）、`towerRing`（带符文钉的铜环） | 雷塔（链雷改成的召唤技能）：塔座在 `js/assets/kit-aitower.js`（高 / 中 3000、低 1200 个三角形，逐面颜色、没有贴图，放塔或技能栏上有雷塔时才加载）；晶体和浮环在 `js/assets/skill-pieces.js`（52 / 150 个三角形，一面一色），浮塔只用晶体和浮环。晶体自带的四爪座（`towerSocket`）减面后读成一圈白刺，导出了但不画 | `ai/storm_tower`、`ai/skill-tower-crystal`、`ai/skill-tower-ring` 下的 `provenance.json` |
| `ca/gear_mine`（绊雷：暗铁圆盘、往上张开的爪，中间一个灯窝） | 夜猎 / 炉匠的绊雷，`js/assets/kit-gear.js` | `ai/gear_mine/provenance.json` |
| 主角（银紫短发、青绿围巾、敞开的靛紫短袖夹克带两片到膝的后摆、米色衬衣、藏青长裤、棕靴）：`ai/hero/hero.glb`（高 / 中画质，10032 个三角形）、`ai/hero/hero_lo.glb`（低画质，7632） | 主角默认外观，打进 `js/assets/chars.js`（`aihero_hi` / `aihero_lo`）；包缺了、解析失败或套用出错时退回 Adventurer | `ai/hero/provenance.json` |
| 游魂（灰白的瘦削尸鬼：光头、深眼窝、肩上一块破布、腰间破布裙、赤脚）：`ai/enemy/husk.glb`（高 / 中画质，2400 个三角形）、`ai/enemy/husk_lo.glb`（低画质，2100） | 游魂默认外观，打进 `js/assets/chars.js`（`aihusk_hi` / `aihusk_lo`）；包缺了、解析失败或套用出错时退回 Zombie | `ai/enemy/provenance-husk.json` |
| 烬骸仆从（米白骨架、眼窝发橙光、锁骨一道横梁、深色破腰布、空手）：`ai/enemy/thrall.glb`（高 / 中画质，2400）、`ai/enemy/thrall_lo.glb`（低画质，1800） | 烬骸仆从默认外观，打进 `js/assets/chars.js`（`aithrall_hi` / `aithrall_lo`）；退路是 Skeleton | `ai/enemy/provenance-thrall.json` |
| `ca/aithrall_sword`、`ca/aithrall_shield`（各带 `_lo`）：烬骸仆从的豁口短剑（骨头握把、青铜护手）和小圆盾（黑铁盾面、骨质包边、皮扣） | 烬骸仆从手里（高 / 中画质 hi、低画质 lo），`js/assets/kit-aithrall.js`，index.html 同步引入；刃上一道光随元素变色，盾心是魂火誓印；骸弓那一种照旧是脚本件 | `ai/thrall_sword/provenance.json`、`ai/thrall_shield/provenance.json` |
| 区域重做的新怪（人形，借游魂的骨架和动作）：余烬投手（灰袍、鸟喙面具，背着一篓烧着的炭）`ai/emberthrower/`、溺骨者（泡胀发白的骷髅，挂水草和破网）`ai/drownbone/`、渊铠卫（黑铁甲武士，右手扶塔盾，甲缝里透暗火）`ai/abyssguard/`，各有 `<种>.glb`（高 / 中画质）和 `<种>_lo.glb`（低画质） | 各自的 `js/assets/mob-<种>.js`，这一种第一次要用时才加载（进有它的区、刷到它），不在启动包里 | `ai/<种>/provenance.json` |
| 区域重做的新怪（非人形）：铜壳哨兵（石座上的铜壳炮塔，两门短炮，顶上一颗雷晶）`ai/bronzesentry/`、冰壳蟾（灰绿的大蟾，背上一层冰壳）`ai/icetoad/`、雷鬣（瘦长的鬣兽，鬃毛是一排蓝色尖片）`ai/stormhyena/`、熔岩蠕虫（带甲环的黑色蠕虫，节缝里是熔岩）`ai/lavaworm/` | 同上，`js/assets/mob-<种>.js` 按需加载 | `ai/<种>/provenance.json` |
| 区域专属怪（region-roster，2026-12-05 起，每个大区的怪不再和别区共用外观或名字）：雷枢石卫（石块垒的高大人形机关，铜箍铆在石缝上，胸口一颗冷蓝雷晶、眼缝发光）`ai/stoneguard/`，借游魂的骨架和动作，权重按区域渐变（石块不需要软蒙皮），雷晶、眼缝和两道缝按 ai3d 的发光遮罩（`glow_mask.png`，只记 sha256）发光；`stoneguard.glb`（高 / 中画质）和 `stoneguard_lo.glb`（低画质） | `js/assets/mob-stoneguard.js`，按需加载（进雷鸣遗迹、刷到它），不在启动包里；顶替雷鸣遗迹原来换名的巨躯，数值照抄 | `ai/stoneguard/provenance.json` |
| 区域专属怪：影焰鬼（瘦长的影子人形，裹着烟灰紫 / 薰衣草灰的布条，光滑无脸的头上两只往后掠的余烬角、两条眼缝）`ai/shadeflame/`，借游魂的骨架和动作，权重按区域渐变，角和眼缝按 ai3d 的发光遮罩（`glow_mask.png`，只记 sha256）发光；`shadeflame.glb`（高 / 中画质）和 `shadeflame_lo.glb`（低画质） | `js/assets/mob-shadeflame.js`，按需加载（进烬渊深处、刷到它），不在启动包里；顶替烬渊原来换配色的隙影，数值照抄 | `ai/shadeflame/provenance.json` |
| 区域专属怪：晶壳巨蟹（宽而低的巨蟹，墨绿琉璃壳上六簇冰青晶体，两只大钳、四条腿，眼睛是壳沿上的小点）`ai/glasscrab/`，借沼母的骨架和动作（两只钳当前腿），脚本按到骨段的距离算权重，晶簇按 ai3d 的发光遮罩（`glow_mask.png`，只记 sha256）发光；`glasscrab.glb`（高 / 中画质）和 `glasscrab_lo.glb`（低画质） | `js/assets/mob-glasscrab.js`，按需加载（进坠星裂谷、刷到它），不在启动包里；顶替裂谷原来换名的巨躯（晶背巨躯），数值照抄 | `ai/glasscrab/provenance.json` |
| 区域专属怪：烛奴（象牙白的化蜡驼背老人，身上挂满凝住的蜡，肩上两簇烛火）`ai/waxthrall/`，借游魂的骨架和动作，权重按区域渐变，烛火按 ai3d 的发光遮罩（`glow_mask.png`，只记 sha256）发光，眼睛的暖金两点是游戏里补的（world.js 的 eye）；`waxthrall.glb`（高 / 中画质）和 `waxthrall_lo.glb`（低画质） | `js/assets/mob-waxthrall.js`，按需加载（熄烛者召唤时），不在启动包里；余烛殿的名册只有它，熄烛者召来的就是它，数值照抄游魂 | `ai/waxthrall/provenance.json` |
| 异兆「拾烬客」（trader-v2，npc-trader-02：沙色兜帽长袍、绿围巾和腰带、背包上捆着铺盖卷、右手拄一根挂方灯笼的弯杖）：`ai/trader/trader.glb`（高 / 中画质，3000 个三角形）、`ai/trader/trader_lo.glb`（低画质，1963）；借游魂的骨架和动作，弯杖连灯笼整件绑右手（按游戏里的站姿转正成竖直），背包和铺盖卷整件绑 `spine_03`，灯笼玻璃按 ai3d 的发光遮罩（`glow_mask.png`，只记 sha256）且够亮的面发光 | `js/assets/mob-trader.js`，区里掷出拾烬客时才加载，不在启动包里；没到时先借游魂外观加旧的兜帽，到了原地换 | `ai/trader/provenance.json` |
| 小首领（mini-anim，2026-12-02 起，每只一个外观，模拟仍按本体那种怪）：炉心督工（魁梧的炉工头，铁围裙胸口一格炉栅，右手拖长柄锻锤）`ai/mini_ash_smith/`、灰焰祭司（高瘦的灰袍祭司，骨白面具，右手顶着火盆的长杖）`ai/mini_ash_oath/`、溺骨船夫（破斗篷的摆渡亡灵，右手钩链长杆，腰间一盏冷青色灯笼）`ai/mini_frost_ferry/`（这三只借游魂的骨架和动作，UniRig 只算权重）、沼母（锈红甲壳的蟹形六足，背上一个冰茧）`ai/mini_frost_mother/`（脚本权重，自己的六足骨架和动作）、烬囊母虫（灰褐色的长身母虫，腹节前段六条细腿，背上一串发光的橙色烬囊）`ai/mini_ash_sac/`（脚本权重，借沼母的六足骨架和动作）、老冰蟾（石板绿的大蟾，背上一排冰刺、下巴挂冰须）`ai/mini_frost_toad/`、雷鬣头狼（炭黑的鬣兽，颈背一排青色晶刺）`ai/mini_storm_alpha/`（这两只脚本权重，借冰壳蟾 / 雷鬣的骨架和动作）、渊口看守（枪灰重甲、角盔、暗红腰布，甲缝里的余烬发光，右手一面塔盾）`ai/mini_abyss_warden/`（UniRig 只算权重，骨架和动作同游魂）、影焰祭（紫红兜帽长袍、没有腿、下摆收成破边的尖，胸口一团余烬）`ai/mini_abyss_flame/`（UniRig 只算权重，骨架和动作同游魂）、守枢人（石身铜箍的魁梧守卫，胸口一个蓝色圆口，左前臂铜套下挂钩和铁链）`ai/mini_storm_keeper/`（UniRig 只算权重，骨架和动作同游魂）、哨兵长（钟形的铜壳机关人，头盔上一道蓝色目镜，左臂一门短炮、下面挂钩）`ai/mini_storm_captain/`（每个顶点只绑一根骨骼，关节和动作同铜壳哨兵）、坠星猎手（紫灰的四足猎兽，一根独角、背上一簇晶刺，发光固定淡紫）`ai/mini_rift_hunter/`（脚本权重，借冲锋兽的动作）、碎镜隙影（镜片拼成的高瘦人形，紫色披风）`ai/mini_rift_mirror/`（UniRig 只算权重，骨架和动作同游魂）、晶背蛮王（原名晶背巨躯王；石灰色的巨躯，头埋在两肩之间、顶一圈晶冠，背脊和前臂的晶簇发青光）`ai/mini_rift_king/`（UniRig 只算权重，头 / 颈的权重在头部方框以外挪回上身，骨架和动作同游魂）、老蠕虫（铁灰甲节的巨蠕虫，甲缝透橙光，身子贴地盘着、头抬起）`ai/mini_abyss_worm/`（脚本权重，源网格盘成坡道，导入时按脚本压平；骨架和动作同熔岩蠕虫），各有 `<键>.glb`（高 / 中画质）和 `<键>_lo.glb`（低画质） | 各自的 `js/assets/mob-<键>.js`，进它那一区时才加载，不在启动包里；包没到时借本体那种怪的外观 | `ai/<键>/provenance.json` |

- **生成流程**：ComfyUI 0.43.0，只用内置节点。Z-Image Turbo 文生图，TRELLIS.2 图生 3D，另外用到 BiRefNet、DINOv3、MoGe-2。巨像、巨兽、主角、游魂和烬骸仆从的蒙皮用 UniRig（只算权重，骨架是我们自己拟合的骨架）；监察者全刚性，不用自动蒙皮。提示词、种子、每个组件的版本都在各自的来源记录里。
- **处理**：
  - 布景件：`art/ai/importer.py`（`gen='ai'`）摆正、去碎块、减面到 `art/budgets.json` 的 `aiprop`，反照率贴图在 `ai/<件>/albedo.jpg`。雷塔的塔座走 `fc` 外观（来源记录里写 `face_colors`）：每个面在整理后的高模上按最近点插值源 UV 取色，不要贴图（源贴图的岛缝里填的是铜色，减面后跨岛的面会采成一块块铜锈色）。
  - 技能件：`art/ai/pieces.py` 按每件的坐标约定摆好，凸的件取凸包再合并棱面，别的减面，预算在 `art/budgets.json` 的 `pieces`（冰晶 / 冰凌 120、冰碴 / 冰簇 / 雷桩 150、炮台的炮座 150 + 炮头 150 + 炮管 99、冰棱 60、低画质冰棱 36）；颜色按面从反照率里取，烘成形状批的色阶、刻式件的明暗倍数或投射物的顶点色，不要贴图。绊雷走布景件的 `vc` 外观（三角形不超过原来的 508）。
  - 巨像：`art/ai/golem_rig.py`（`gen='golem_ai'`）把源模型对到巨像骨架上，减面到首领预算以内（高 7845、低 3837 个三角形），四肢和关节用 UniRig 的权重，头、烟囱、肩甲这些整块的地方按几何区域改成刚性，反照率贴图 512 带在 GLB 里，按游戏镜头的灰度调亮。
  - 监察者、巨兽：`art/ai/boss_rig.py`（`gen='boss_ai'`）。监察者按连通件分零件、全刚性（护手留左右两只，护盾板切下来摆三块，浮环多拷一道，眼匣往后仰，眼皮程序化），整体水平放大 1.1 倍让占地和原来的差不多；巨兽用 UniRig 的权重，脖子、腿根、背甲、星、头和角按区域纠正，沿身长拉长 1.15 倍。两只都减面到首领预算以内、反照率贴图 512，按游戏镜头的灰度调亮（暗部提、亮部压，身子和地面拉得开；巨兽的角另外压暗，监察者偏粉的青铜领环改成金色）。
  - 主角：`art/ai/hero_rig.py`（拟合在 `art/ai/hero_fit.py`）把 A 字站姿的源模型对到 53 根的标准人形骨架（UE / UAL 骨骼名），先做几处脚本修形（头放大 1.15、护膝压平），权重用 UniRig 算的再按区域改（头和头发、手掌、四指三节、拇指、护腕、后摆各有固定的规则），拳头烘进绑定姿态，减面到 `art/budgets.json` 的 `hero` 以内（高 10032、低 7632，低画质不比 Adventurer 的 8450 重）。颜色按角从反照率里取，再按定点改色把头发、围巾、衬衣、长裤调回游戏里主角的配色；脸上的暗条改回肤色，另贴两只小眼睛和细眉。导出时同色的角并成一个顶点，颜色存 8 位，没有贴图。`--ship` 把选定的一份复制到 `ai/hero/`。
  - 游魂、烬骸仆从：同一套 `hero_rig.py`，配置在 `art/ai/enemy/`（`g01.json`、`t06.json`）。骨骼集合换成现网模型的那一组（游魂 41 根、仆从 12 根，标准名，父子关系也一样），所以程序化关节和动作照旧；权重用 UniRig 的，手和锁骨按区域改；仆从的头缩到 0.88；游魂整体去饱和、往冷紫调，和米白的仆从分开。高画质 2400 个三角形，低画质不比原来的模型重（游魂 2100 对 Zombie 2116，仆从 1800 对 Skeleton 1810）。
  - 武器：`art/ai/weapon.py`（`gen='ai'`、外观 `fc`）逐面取色、发光区拆成单独的一层壳（按稀有度着色），不带贴图，见 `docs/art-pipeline.md`「AI 生成的武器」。烬骸仆从的剑和盾走同一条流程（`zone='aithrall'`），源模型上没有发光的部分，刃中线和盾心按位置补一层发光壳；低画质不比原来的脚本件重（剑 164、盾 339 个三角形，原来约 220 和 470）。
  - 喷吐者：`art/ai/char_rig.py` 把源模型贴到 Spider 原来的骨架上（骨架、绑定姿态不变；anim-own 起用 `--anims 0` 写，GLB 里不带动作，动作见「角色动作」）：身体按段刚性绑定，每条腿三段各自转过去、沿骨骼拉伸，后腿用中后腿的拷贝；颜色烘进每角的顶点色（甲壳换成冷橄榄绿，和原来的苔绿一样在暖色地面上靠色相分得开），腹背上的囊单独一块按元素色发光。这一件不走 `npm run build:art`，命令写在 `ai/spitter/provenance.json` 里。
  - 区域重做的七种新怪（monsters-ai）：配置在 `art/ai/enemy/`。三种人形（`e03`、`d01`、`a03`）走 `hero_rig.py`，骨骼集合同游魂，权重用 UniRig 的再按区域改；背篓 / 塔盾按包围盒切下来整块绑一根骨骼（背篓先加厚再按体素重建成闭合的壳，编织的细条减面后不会漏洞）；溺骨者沿法线鼓胀约 1.7 厘米、褪色成冷灰骨白，渊铠卫提亮、甲缝最暗的一圈改成暗火色的发光面。铜壳哨兵走 `art/ai/prop_rig.py`：切成底座、炮塔、两门炮、雷晶五块，各自整块绑一根骨骼，两门炮绕炮根转到朝前。冰壳蟾、雷鬣、熔岩蠕虫走 `art/ai/creature_rig.py`：骨架按网格拟合（蠕虫沿身体中线按弧长放骨链），权重按到骨段的距离算，不用 UniRig。都是一角一色、没有贴图，高画质不超过 3000 个三角形、低画质不超过 2000（`art/budgets.json` 的 `mob`）。
  - 布景件、巨像、监察者、巨兽和武器由 `npm run build:art` 调用，主角、游魂、仆从和新怪用 `hero_rig.py` / `prop_rig.py` / `creature_rig.py`、喷吐者用 `char_rig.py` 单独生成；源文件不在的机器上保留已提交的生成物。
- **许可证**：生成时用到的每个组件都读过许可证原文：
  - ComfyUI：GPL-3.0，只是工具，输出不受约束；
  - Z-Image Turbo、Qwen3-4B 文本编码器、VAE（和 FLUX.1-schnell 的 ae 逐字节相同）：Apache-2.0；
  - TRELLIS.2、BiRefNet、MoGe-2：MIT；
  - DINOv3：DINOv3 License；它带的 NAF 上采样器：Apache-2.0；
  - UniRig：代码和权重都是 MIT（里面带的 michelangelo 是 GPL-3.0，只在本地当工具跑）；训练数据 Articulation-XL2.0 是 CC-BY-4.0，对我们的输出没有义务。

  这些组件都不限制输出、不禁止商用，也不要求在输出上署名。nvdiffrast（只许研究或评估用途）不在这条流程里；Puppeteer 的蒙皮用到 NVIDIA PartField（只许非商业研究用途），不用。换生成流程、换权重或者商业发行之前，要重新审一遍。
- **音乐**（2026-12-01 起，用户批准只用 AI 生成音乐）：ACE-Step 1.5 turbo（ComfyUI 重新打包的一体权重，ComfyUI v0.43.0 内置节点），提示词只写乐器、情绪、速度、调和拍号，不提任何游戏、作曲家、乐队或歌曲，全是纯音乐。每个槽位生成几个候选放在审核仓库里，按接缝、节拍、亮度、调性和有没有怪声挑一个（合计 Ogg Opus 11.13 MB、AAC 13.16 MB，按区懒加载，每区一套不到 2.2 MB；雷鸣遗迹的首领曲 2026-12-03 从第二轮的 6 个候选里挑出，审核仓库 703e8b9）（`tools/music/analyze.mjs`、`build.mjs`、`check.mjs`），处理和每首的提示词、种子见 `music/PROVENANCE.md`。许可证：上游代码和模型说明 MIT，实际用的重新打包权重 Apache-2.0，内置语言模型的底座 Qwen3 Apache-2.0，ComfyUI GPL-3.0 只是工具；都不限制生成的音频、不禁止商用，游戏不分发模型。致谢页注明用了 AI 生成的音乐。源 FLAC 不进仓库。
- **凭据**：许可证审查表和每份许可证原文（第一行是来源和版本）在编排者的笔记 `notes/ai3d/` 里，不进仓库；每件的来源记录里记着结论。
- **不进仓库的东西**：源 GLB、概念图、UniRig 的权重 GLB（都只记 sha256）。仓库里只有处理后的游戏用件、反照率贴图和来源记录。
- **审核**：和脚本件 / 脚本首领一样看灰度、风格和预算（首领另看出手帧：挂点落在预警里；武器是 `art/budgets.json` 的 `aiweapon`），另外做一次相似度检查：不能像任何已有游戏的素材或 IP，提示词里也不提别的游戏或 IP。
- **武器和 DINOv3 §1.b.v**：这一条不许把 DINOv3 用于「与枪支或非法武器的开发或使用有关」的用途。用户 2026-11-26 定了：拿来做游戏美术不算禁止的用途，枪也可以做。商业发行前要重新审。武器的来源记录里有这一条（`licence_audit.dinov3_1bv`）。

