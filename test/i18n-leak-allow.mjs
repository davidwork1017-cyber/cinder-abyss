// lang-en 漏翻扫描（test/i18n-leak.mjs）的登记表：英文画面上还允许出现的汉字。除了第一条（语言切换键），都是后面几列火车才翻的内容。
// 每条 { m: 字符串（全等）或正则, screens?: [只在这些画面], why: 归哪列火车 / 是什么 }；前缀 dom: / attr: / canvas: 是在哪儿看见的。
// 第 2、3 列火车翻完一块就删掉对应的几条（扫描会列出「登记了但没出现」的）；第 3 列火车结束时只剩第一条（docs/i18n.md）。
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
  { m: /^dom:.*(素印|浅印|深印|烬印) \d+%.*$/, screens: ['help-enc', 'help-zone'], why: '列车 3·地名：fragRates() 里的渊印名（lang-world）' },
  { m: /^dom:.*\((灰烬荒原|霜骨沼泽|雷鸣遗迹|烬渊深处|坠星裂谷)\).*$/, screens: ['help-zone'], why: '列车 3·地名：最后一个区域名（G.ZONES，lang-world）' },
  // 图鉴列表滚到下面才看得见的（i18n-leak 的 scroll）：烬铸行里的首领名，烈印 / 巅峰两种写法
  { m: /^dom:· [㐀-鿿]+ (?:under a Searing Seal|\(pinnacle, first kill guaranteed\))$/, screens: ['codex'], why: '列车 3·地名：图鉴里的首领名（BOSSES，lang-world）' },
  // 物品画面（列车 2 lang-items）里嵌着的、列车 3 的名字
  { m: /^dom:· (?:[㐀-鿿]+ \(Cycle 1\+\)|Omen: [^;]+)(?: · shares drops and pity with [^;]+)?(?:; can also drop from [㐀-鿿]+ under a Searing Seal)?$/, screens: ['codex'], why: '列车 3：图鉴里的首领名（BOSSES）' },
];
