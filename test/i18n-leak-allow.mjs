// lang-en 漏翻扫描（test/i18n-leak.mjs）的登记表：英文画面上还允许出现的汉字。除了第一条（语言切换键），都是后面几列火车才翻的内容。
// 每条 { m: 字符串（全等）或正则, screens?: [只在这些画面], why: 归哪列火车 / 是什么 }；前缀 dom: / attr: / canvas: 是在哪儿看见的。
// 第 2、3 列火车翻完一块就删掉对应的几条（扫描会列出「登记了但没出现」的）；第 3 列火车结束时只剩第一条（docs/i18n.md）。
const BAG = ['bag'];
const HELP = ['help', 'pause-controls', 'help-mm'];
const SKS = ['skills', 'skills-pick', 'skills-sup', 'skills-learn', 'skills-basic', 'tip-variant', 'tip-support', 'tip-wskill', 'tree', 'tree-node', 'class-pick'];
export const ALLOW = [
  { m: 'dom:中文', why: '故意的：语言切换键上中文写成「中文」' },
  // 第 3 列火车：区域、主线、新手提示
  { m: /^dom:(可用：按|有|天赋点|打开天赋盘|捡到|无铭技能宝石|：按|在技能页|任选一个技能|学会|得到|辅助宝石|拖进技能的辅助槽)$/, why: '列车 3·故事：新手提示（HINTS 归 lang-story）' },
  { m: 'dom:鼠标停在小地图的图标上，看它是什么。', screens: HELP, why: '列车 3·故事：帮助页「小地图」话题的正文（HELP_TOPICS 归 lang-story；里面的图例是 lang-world 的，已经翻了）' },
  { m: /^dom:(操作|战斗|连击|技能|武器|装备|天赋|通货|异兆|小地图|区域|致谢|重新显示新手提示)$/, screens: HELP, why: '列车 3：帮助页话题' },
  { m: /^dom:已看过 \d+ \/ \d+ 条$/, screens: HELP, why: '列车 3：帮助页提示计数' },
  // 第 2 列火车：物品、通货、职业、武器
  { m: /^dom:(武器|头盔|胸甲|手套|鞋子|腰带|戒指|护符)$/, screens: BAG, why: '列车 2：装备栏位名' },
  { m: /^dom:(微光尘|增幅尘|点金石|冠冕石|升华石|乱流石|琢刻石|重铸石)$/, screens: BAG, why: '列车 2：通货名' },
  { m: /^dom:(背包|装备|通货|一键分解|分解|拖到物品上使用)$/, screens: BAG, why: '列车 2：背包页' },
  // 列车 2·物品（lang-items 的 en-items.js 管）在技能画面上露出来的：通货名、物品名、天赋盘上的属性写法（G.fmtStat）。两列都合进 main 后删
  { m: /^dom:.*乱流石.*$/, screens: SKS, why: '列车 2·物品：通货名（刻式切换价格）' },
  { m: /^dom:From \S*[㐀-鿿]\S* · /, screens: SKS, why: '列车 2·物品：普攻卡上的武器名' },
  { m: /^dom:[^A-Za-z]*[㐀-鿿][^A-Za-z]*$/, screens: ['tree', 'tree-node'], why: '列车 2·物品：天赋加成的属性写法（STAT_FMT）' },
];
