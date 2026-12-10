# 第三方库的本地改动

`vendor/` 里的库原则上原样不改。改了的都记在这里。升级或替换这个库时，要把改动照样补上，再跑一遍下面写的检查。

## three.js r186：`vendor/three.bundle.js` 的 uuid 生成

- **在哪改**：不手改打包文件。`tools/build-three.mjs` 打包时（esbuild 的 onLoad 插件 `patchThree`）改 `node_modules/three/build/three.core.js` 里的 `generateUUID`：原来每个 uuid 取 4 次 `Math.random()`，改成用自带的 xorshift128（`_cinderRnd`，固定种子，生成器和种子都和 r128 时 `vendor/three.min.js` 里的 `ctR` 一样）。改动处带 `cinder-abyss 本地改动` 注释（压缩后注释没了，看 `build-three.mjs`）。要替换的原文（4 行 `Math.random() * 0xffffffff | 0`）和 `function generateUUID() {` 都必须恰好出现一次，否则打包直接失败；替换后 `generateUUID` 里还能找到 `Math.random(` 也失败。
- **为什么**：建区外观时，`Math.random` 被换成按布局取种子的布景随机序列（`js/world.js` 的 `withVisualRandom`）。three 每建一个贴图、材质、几何体或网格，都会从这个序列里取走 4 个数。可是建多少个对象并不固定：几何体和材质有缓存，第一次建区和素材后到时的原地重建取走的个数不同；布景件换成自产件或退回程序化外观，个数也不同；r138 起每张贴图还多一个 `TextureSource`（也有 uuid）。只要取走的个数一变，后面所有的布景（岩石、熔岩裂缝、炉址石板圈、贴花）都会整体挪位。uuid 只用来标识对象，不影响渲染顺序，换个来源不会改变画面。
- **r186 不再需要的旧办法**：第一次升级尝试（vf-three 分支）是把 `TextureSource.uuid` 改成第一次读才生成，让 r186 取随机数的次数和 r128 一样。现在 uuid 根本不碰 `Math.random`，`TextureSource` 多一个 uuid 也不会挪动布景序列，所以那处改动没有带过来，打包时只改 `generateUUID` 这一处。
- **怎么查**：
  - `node tools/check-three.mjs`（`npm test` 和 `npm run test:func` 先跑）：在 Node 里加载打包文件，建几个 three 对象、取几个 uuid，`Math.random` 被调到就失败。
  - `test/smoke.mjs` 里「确定性」那一步：页面里同样查一遍 0 次调用；再把同一个区按高、低、高原地重建三次，用 `G.world.dressHash()` 比较三次的布景指纹，必须逐位相同。（步骤名里还写着 r128 时的文件名 `vendor/three.min.js`：步骤名是这一步随机数的种子，没改。）
- **升级 three 时**：`npm install --save-dev --save-exact three@<新版本>`，`npm run build:three`。原文变了打包会失败，按新原文改 `patchThree`，保留这一节。

## three.js r186：打包入口里的设置（`tools/three-entry.mjs`）

three 加载后、游戏脚本之前，入口里改了几处默认行为（源码不动），都是为了和 r128 的画面、行为一致，`check-three` 会查：

- `ColorManagement.enabled = false`：游戏沿用 r128 的颜色写法（十六进制色按原值存、需要线性时自己 `convertSRGBToLinear()`）。
- `Material.prototype.forceSinglePass` 恒为 true：r150 起透明的双面材质要画两遍（先背面再正面），游戏里这类材质都是平面特效 / 贴花，两遍只多 draw。
- `Color.getHex / getHexString / getStyle` 按 r128 截断小数（r186 四舍五入并截到 0–255）：`mixHex`、`hexOf` 和画布贴图的颜色都经过它们，四舍五入会让很多颜色亮 1 级。
- `THREE.InstancedMesh` 换成一个子类，新建时实例矩阵全是 0（r128 的行为；r150 起是单位矩阵）：建好后到下一次 `W.update` 才写矩阵的网格（火盆火苗），中间那一帧不会在原点画出一排方片；摆放探针也能和 r128 逐位对上。

## three.js r186：后期目标标成 `isXRRenderTarget`（`js/world.js` 的 `displayRT`）

源码同样没动，但这里用到了 three 的内部约定，所以记下来：r153 起渲染到目标一律线性、不做色调映射；后期链（泛光、调色、暗角、SMAA / FXAA）要的是 r128 那种「目标里已经是显示空间」的画面，所以后期目标、预热目标都标成 `isXRRenderTarget`，three 对这种目标照屏幕处理（色调映射 + sRGB 编码）。three 源码注释说这个标记以后可能去掉（#23278）。去掉的话：给 `toneMapped: false` 的材质加一个 define，在 `tonemapping_fragment` / `colorspace_fragment` 里按 define 自己做（机械改）。`test/smoke.mjs`「画面：three r186」一步会查后期目标是不是 displayRT、高 / 低画质亮度是否相近。

## three.js r186：`js/world.js` 里按 r128 补回的渲染行为

升级时逐张截图对比（每个区高 / 低、HUD、特写、混战）找出来的差异，都在游戏代码里补回，three 的源码不动。three 再升级时要逐条核对：

| 差异（r186 的做法） | 补回 | 位置 |
| --- | --- | --- |
| 灯光按物理单位，直射 / 半球光少乘 π，点光源平方反比衰减；漫反射乘 (1 - F) | 卡通光照片段里乘回 π、换回旧的衰减公式、去掉 (1 - F)；环境 BRDF 用解析近似 | `patchToonChunks`（每处替换要求原文恰好出现一次，否则 `console.error`） |
| 渲染到目标不做色调映射和 sRGB 编码 | 后期 / 预热 / FXAA 目标标成 `isXRRenderTarget`（见下一节） | `displayRT` |
| 删了 PCF 的「软」档，PCF 是 5 次抖动的圆盘取样 | 把 PCF 的取样换回 r128 PCFSoft 的 3×3 双线性 | `patchToonChunks`（`shadowmap_pars_fragment`） |
| 透明物体同一 renderOrder 里按包围球中心的深度排序 | `renderer.setTransparentSort` 按物体原点的深度排（地面贴花和积灰斑块 / 地面光晕的先后） | `W.init` |
| sRGB 贴图用硬件格式，先解码再过滤、在线性空间生成 mipmap | 深渊底、地面贴花的反照率不标 `SRGBColorSpace`，材质设 `DECODE_VIDEO_TEXTURE`，采样后再解码 | `deepMat`、`decalMeshOf` |
| UnrealBloomPass 的合成多乘了 alpha、亮度权重换成 Rec.709、模糊核换了、中间目标是半浮点 | 强度传 k²、高通用回 0.299 / 0.587 / 0.114、模糊核用回 r128 的、中间目标用回 8 位 | `initPost`、`applyZonePost` |
| 内置材质的 `vUv` 改名（`vMapUv` 等） | 注入代码里用新名字 | `vfxMolten` |

## three.js r186：编译闸（`js/world.js` 的 `installCompileGate`）

源码没动，但用到了 three 的内部约定，升级时要核对：

- **为什么**：有并行编译（`KHR_parallel_shader_compile`，PC 上的 Chrome / ANGLE 和 Safari 都有）时，r186 第一次画一个程序会同步查链接结果（`getUniforms()` → `getProgramParameter` / `getProgramInfoLog`），主线程等到驱动编完。PC（D3D11）上一个程序 50–160 ms，进首领区、第一次看见某种东西时卡的就是这个。
- **怎么做**：
  - 包一层 `renderer.renderBufferDirect`，只管区域的外观（`zoneGroup` 底下，`userData.gate = 'zone'`）：材质还没有程序（`properties.get(mat).currentProgram` 是 `undefined`），或者程序还没编完（`isReady()` 为假），就先不画。没有程序的物体记下来，这一帧画完后用 `renderer.compile` 把程序发出去。一个物体最多晚 250 ms，过了照原样当场等。
  - 跟玩法有关的从不跳过：角色、预警圈、弹道、掉落物（`userData.gate` 是 `ent` / `tele` / `proj` / `loot`），以及别的一切没标 `zone` 的。它们万一没编完，照原来那样当场等，次数记在 `W.compileGate().wait`。func「编译闸」一步用模拟的扩展查：打完一仗这些 draw 一次都没等过，区域外观连续跳过的帧数和时长都有上限。
  - 依赖的约定：`renderObject` 每次都经过渲染器实例上的 `renderBufferDirect`；阴影 pass 调它时 `scene` 传 `null`（不拦）。
  - `compile(root, camera, scene)` 的 `root` 不是真物体，只用到它的 `traverse` / `traverseVisible`（灯光从第三个参数 `scene` 取）。
- **没有扩展时**（软件渲染的 Chrome，也就是 devbox 上的测试和 bench）不装，渲染和原来一样。
- **阴影的深度程序**（hitch-depth）：阴影 pass 给每个投影的网格换深度材质画（`WebGLShadowMap.getDepthMaterial`：有 `customDepthMaterial` 用它，没有用共用的 `MeshDepthMaterial`，按本体材质设 side / map / alphaTest），`compile` / `compileAsync` 不编它们。`warmDepth` 照 `getDepthMaterial` 配好深度材质，挂到网格上 `compile` 一次再换回来。要和阴影 pass 的程序键一样，有两处：绑一个普通渲染目标（色彩空间、色调映射）；编的时候把 `scene.fog` 拿掉（阴影 pass 的 `scene` 是 null，three 换成没有雾的空场景，键里的 fog / fogExp2 两项不同就是另一个程序）。进区（`W.precompile`）、启动预热、首领模型预热、新建 / 换模型的实体（下一帧开头）都会编。
- **夜猎的印记**（hunt-fx-polish）：猎印和索命印的网格平时第一次打上印才建，程序会在战斗里现链接。闸开着、主角是夜猎时，`huntMarkWarm` 在第一帧就把网格建好（藏着），用 `compileAsync` 先编。func「编译闸」一步查打上第一个印时新链接的程序是 0 个。
- **wait 的口径**（hitch-depth）：只有这次 draw 里真的链接了新程序、或者照用一个还没编完的程序才记。新建的材质第一次画时也没有程序，但多半直接拿到缓存里同一个编好的程序，不等，不记。`wait.shadow` = 阴影 pass 里现链接的程序数。
- **已知的空子**：同一个材质换了一种程序变体（实例化 / 蒙皮不同、`needsUpdate`），而这个变体还没编过时，还是在 draw 里现编。three 判断「要不要换程序」的条件太多，闸里不照抄。
- **升级时查**：
  - `renderBufferDirect` 的签名和调用方式；
  - `WebGLProgram.isReady()`；
  - `compile` 只用 `traverse` / `traverseVisible`。
  - `getDepthMaterial` 的配法（`warmDepth` 照抄），阴影 pass 调 `renderBufferDirect` 时 `scene` 仍是 null（空场景、没有雾）。
  - 有扩展的浏览器（WebKit 跑 test:webkit 时闸是开着的）进区、进首领区以后程序数不涨、不卡。

## n8ao 2.1.0（环境光遮蔽，打在 `vendor/three.bundle.js` 里）

- **来源和许可证**：npm `n8ao@2.1.0`（作者 N8python，https://github.com/N8python/n8ao），tarball 的 integrity 是 `sha512-b/L5N7QiwNqI4nE3larcZ5PVkUiy5zHjYC5u7nMC9z3w3t2eGkiSDAUcQlcDar2ZQ9W4ZiiHpcZ3QX1tf1Vsbw==`。包里的 `LICENSE` 文件是 **CC0 1.0 Universal**，`package.json` 的 license 字段写的是 ISC，两个都允许商用和改动；按我们的规矩以下载包里的许可证文件为准，记作 CC0 1.0。原文随打包复制到 `vendor/LICENSE-n8ao.txt`（`tools/build-three.mjs` 每次打包都拷一遍）。版本钉在 `package.json`（精确版本）。
- **只用 `N8AOPostPass`**：它只读深度，不重画场景。同一个包里的 `N8AOPass` 会自己把整个场景再画一遍，画进它自己的线性目标，色调映射就丢了，不用。three 自带的 `GTAOPass` 也比较过（同一帧、同样只读深度），开销多 25% 左右、效果更弱，没用，也没打进包。
- **`postprocessing` 替身**：`N8AOPostPass` 继承的是 pmndrs `postprocessing` 库的 `Pass`。我们用 three 自己的 EffectComposer，不装那个库：打包时 esbuild 把 `postprocessing` 指到 `tools/postprocessing-shim.mjs`，是我们自己写的、二十来行的 `Pass` 替身，只有 `N8AOPostPass` 用到的几个字段，不含那个库的任何代码。`.npmrc` 里 `legacy-peer-deps=true`，npm 也不会把它当 peer 依赖装进来。
- **游戏里怎么接**（`js/world.js` 的 `makeAOPass`、`applyAO`）：
  - 后期链的 RenderPass 后面插一道适配 three `Pass` 的小壳，调 `N8AOPostPass` 的 `setDepthTexture` / `render`；深度来自两张后期目标上挂的 `DepthTexture`。
  - 只用它算 AO 贴图，它自己的合成和最后一道拷贝不跑（两道全分辨率的 pass，软件渲染下是开销的大头）；AO 贴图交给调色 pass（`GradeShader` 的 `tAO` / `uAOk`）乘到画面上，亮的像素（特效、熔岩芯，最大分量 0.62–0.92 之间渐变）不乘。
  - 角色不吃 AO：开着 AO 时角色材质在后期目标的 alpha 里写 0（`injectLit`，`uAOMark`），n8ao 的 AO 着色器读到就当没有遮蔽。
  - 改 n8ao 着色器只有一处（AO 着色器里算出遮蔽之后加一句判断角色像素），在 `configureAOPass` 之后补上，要求原文恰好出现一次，不然 `console.error`（测试会失败）。n8ao 升级时按新原文改这里。
  - 参数在画质表 `QUALITY.high.ao` / `QUALITY.mid.ao`（半分辨率、8 次采样、半径 0.7 米、强度 1.6）；低画质不走 AO，逐像素和没有 AO 时一样。`window.CA_AO_OFF = 1`（页面加载前设）关掉 AO，做 A/B 用。
- **确定性**：n8ao 不取 `Math.random`（蓝噪声是包里自带的贴图）；不开 `accumulate` 时每帧噪声的相位固定（`frame` 恒为 0），着色器里的 `time` 没有用到。`check-three` 在 Node 里建一个 `N8AOPostPass`、改配置，查 0 次 `Math.random`；smoke「画面：环境光遮蔽」一步比较开 / 关 AO 时渲染三帧取随机数的次数，必须一样。

## 历史：three.js r128 的 `vendor/three.min.js`

r128 的 `three.min.js` 有同样的 uuid 改动（压缩代码里的 `ct` / `ctR`）。升级到 r186 后它挪到了 `tools/vendor/r128/`，只给离线工具 `tools/convert-chars.mjs` 用（FBXLoader 还是 r128 版），游戏不加载。
