// lang-en 漏翻扫描（test/i18n-leak.mjs）的登记表：英文画面上还允许出现的汉字。除了第一条（语言切换键），都是后面几列火车才翻的内容。
// 每条 { m: 字符串（全等）或正则, screens?: [只在这些画面], why: 归哪列火车 / 是什么 }；前缀 dom: / attr: / canvas: 是在哪儿看见的。
// 第 2、3 列火车翻完一块就删掉对应的几条（扫描会列出「登记了但没出现」的）；第 3 列火车结束时只剩第一条（docs/i18n.md）。
const BAG = ['bag'];
const SKS = ['skills', 'skills-pick', 'skills-sup', 'skills-learn', 'skills-basic', 'tip-variant', 'tip-support', 'tip-wskill', 'tree', 'tree-node', 'class-pick'];
export const ALLOW = [
  { m: 'dom:中文', why: '故意的：语言切换键上中文写成「中文」' },
  // 第 3 列火车：区域、主线、新手提示
  { m: /^dom:(灰烬荒原|熔岩原)$/, why: '列车 3：区域名 / 区域里的片名' },
  { m: /^dom:灰烬荒原 · /, screens: ['title-chars'], why: '列车 3：角色卡上的区域名' },
  { m: /^dom:主线 \d+\/\d+$/, why: '列车 3：主线追踪条' },
  // 异兆是随机刷的：哪次开局旁边有一个才会出现，扫描说「没出现」时别删这两条
  { m: /^dom:(守隙|缚匣|祈坛|试锋|拾烬客|残影|镜影|落烬|游荡者|坚守|疾风|坚壁|丰饶|渊涌)$/, why: '列车 3：异兆 / 祈坛名（走近时的互动提示）' },
  { m: /^dom:走近(即可获得一种增益|按 F 交易|崩开锁链（会惊醒匣卫）)$/, why: '列车 3：异兆的互动提示' },
  // 第 3 列火车·故事 / 帮助（lang-story）的帮助页里露出来的别家内容：帮助文字本身已翻，这几处是数据表里的名字和说明。各自那列合进 main 后删
  { m: /^dom:[^A-Za-z]*[㐀-鿿][^A-Za-z]*$/, screens: ['help-cur'], why: '列车 2·物品：通货名和说明（G.CURRENCY，en-items.js）' },
  { m: /^dom:.*(乱流石|渊契).*$/, screens: ['help-skill', 'help-enc'], why: '列车 2·物品：句子里的通货名（刻式价格）、G.RELIC_NAME' },
  { m: /^dom:.*(素印|浅印|深印|烬印) \d+%.*$/, screens: ['help-enc', 'help-zone'], why: '列车 3·地名：fragRates() 里的渊印名（lang-world）' },
  { m: /^dom:.*\((灰烬荒原|霜骨沼泽|雷鸣遗迹|烬渊深处|坠星裂谷)\).*$/, screens: ['help-zone'], why: '列车 3·地名：最后一个区域名（G.ZONES，lang-world）' },
  { m: /^dom:[^A-Za-z]*[㐀-鿿][^A-Za-z]*$/, screens: ['help-mm'], why: '列车 3·地名：小地图图例（mmicons.js LEGEND，lang-world）' },
  // 第 2 列火车：物品、通货、职业、武器
  { m: /^dom:(武器|头盔|胸甲|手套|鞋子|腰带|戒指|护符)$/, screens: BAG, why: '列车 2：装备栏位名' },
  { m: /^dom:(微光尘|增幅尘|点金石|冠冕石|升华石|乱流石|琢刻石|重铸石)$/, screens: BAG, why: '列车 2：通货名' },
  { m: /^dom:(背包|装备|通货|一键分解|分解|拖到物品上使用)$/, screens: BAG, why: '列车 2：背包页' },
  // 列车 2·物品（lang-items 的 en-items.js 管）在技能画面上露出来的：通货名、物品名、天赋盘上的属性写法（G.fmtStat）。两列都合进 main 后删
  { m: /^dom:.*乱流石.*$/, screens: SKS, why: '列车 2·物品：通货名（刻式切换价格）' },
  { m: /^dom:From \S*[㐀-鿿]\S* · /, screens: SKS, why: '列车 2·物品：普攻卡上的武器名' },
  { m: /^dom:[^A-Za-z]*[㐀-鿿][^A-Za-z]*$/, screens: ['tree', 'tree-node'], why: '列车 2·物品：天赋加成的属性写法（STAT_FMT）' },
];
