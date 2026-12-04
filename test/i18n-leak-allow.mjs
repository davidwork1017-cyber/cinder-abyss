// lang-en 漏翻扫描（test/i18n-leak.mjs）的登记表：英文画面上还允许出现的汉字。除了第一条（语言切换键），都是后面几列火车才翻的内容。
// 每条 { m: 字符串（全等）或正则, screens?: [只在这些画面], why: 归哪列火车 / 是什么 }；前缀 dom: / attr: / canvas: 是在哪儿看见的。
// 第 2、3 列火车翻完一块就删掉对应的几条（扫描会列出「登记了但没出现」的）；第 3 列火车结束时只剩第一条（docs/i18n.md）。
const HELP = ['help', 'pause-controls'];
export const ALLOW = [
  { m: 'dom:中文', why: '故意的：语言切换键上中文写成「中文」' },
  // 第 3 列火车：区域、主线、新手提示
  { m: /^dom:(灰烬荒原|熔岩原)$/, why: '列车 3：区域名 / 区域里的片名' },
  { m: /^dom:灰烬荒原 · /, screens: ['title-chars'], why: '列车 3：角色卡上的区域名' },
  { m: /^dom:主线 \d+\/\d+$/, why: '列车 3：主线追踪条' },
  { m: /^dom:(可用：按|有|天赋点|打开天赋盘)$/, why: '列车 3：主线追踪条 / 新手提示（「有 N 点天赋点可用：按 P 打开天赋盘」）' },
  { m: /^dom:(操作|战斗|连击|技能|武器|装备|天赋|通货|异兆|小地图|区域|致谢|重新显示新手提示)$/, screens: HELP, why: '列车 3：帮助页话题' },
  { m: /^dom:已看过 \d+ \/ \d+ 条$/, screens: HELP, why: '列车 3：帮助页提示计数' },
  // 异兆是随机刷的：哪次开局旁边有一个才会出现，扫描说「没出现」时别删这两条
  { m: /^dom:(守隙|缚匣|祈坛|试锋|拾烬客|残影|镜影|落烬|游荡者|坚守|疾风|坚壁|丰饶|渊涌)$/, why: '列车 3：异兆 / 祈坛名（走近时的互动提示）' },
  { m: /^dom:走近(即可获得一种增益|按 F 交易|崩开锁链（会惊醒匣卫）)$/, why: '列车 3：异兆的互动提示' },
  // 第 2 列火车：物品、通货、职业、武器
  { m: /^dom:(猎弓|刃|战锤|太刀|双匕|长杖|短杖|魂幡|提灯|鹰眼长弓|追猎弓|符文弓|冰弓|机炮|喷枪|左轮)$/, screens: ['title'], why: '列车 2：「继续游戏」那行的武器类型' },
  // 物品画面（列车 2 lang-items）里嵌着的、别的火车的名字：lang-skills 合进来后这几条该消失（扫描会列出来），谁后合谁删
  { m: /^dom:(?:(?:Common|Magic|Rare|Emberforged|Abyss Pact) · (?:Weapon · )?)?(?:猎弓|刃|战锤|太刀|双匕|长杖|短杖|魂幡|提灯|鹰眼长弓|追猎弓|符文弓|冰弓|霜弓|机炮|喷枪|左轮)(?: · Lv \d+)?$/, screens: ['item-long', 'item-rare', 'item-unique', 'item-relic', 'trader', 'trader-gamble', 'trader-card', 'codex', 'stash', 'bag'], why: '列车 2 lang-skills：物品卡 / 货架 / 图鉴上的武器类型（WTYPE_NAME）' },
  { m: /^dom:Class: (?:烬卫|夜猎|引星人|掌灯人|炉匠)(?: · (?:烬卫|夜猎|引星人|掌灯人|炉匠))*(?: can't equip it)?$/, why: '列车 2 lang-skills：物品卡上的职业名' },
  { m: /^dom:(?:万矢|影刺|千刃归烬|瞬断|from [㐀-鿿]+ to [㐀-鿿]+|“[㐀-鿿]+” → “[㐀-鿿]+”|[㐀-鿿]+ DPS|Replaces this weapon type's Weapon Skill, [㐀-鿿]+)$/, screens: ['item-long', 'item-rare', 'item-unique', 'item-relic'], why: '列车 2 lang-skills：武器卡上的武器技 / 普攻名（SKILLS）' },
  { m: /^dom:(?:Skill|Assist) Gem · [㐀-鿿]+$/, screens: ['trader', 'trader-card'], why: '列车 2 lang-skills：货架上的技能 / 辅助宝石名' },
  { m: /^dom:· (?:[㐀-鿿]+ \(Cycle 1\+\)|Omen: [^;]+)(?: · shares drops and pity with [^;]+)?(?:; can also drop from [㐀-鿿]+ under a Searing Seal)?$/, screens: ['codex'], why: '列车 3：图鉴里的首领名（BOSSES）' },
  { m: /^dom:(背包里有装备：按|右键|或拖到装备栏穿上。|表示比身上的强)$/, screens: ['hud', 'death', 'touch-hint', 'savebar'], why: '列车 3：新手提示（背包里有更好的装备，物品画面放进去的）' },
  { m: /^dom:(烬卫|夜猎|引星人|掌灯人|炉匠) · Lv \d+$/, screens: ['title-chars'], why: '列车 2：角色卡上的职业名' },
];
