// lang-en 已翻完的范围：这些节里每条给玩家看的汉字字面量都必须包好（G.T / G.TF）并且英文表里有，i18n-check 的「漏包」按这里算。
// 一列火车翻完一块，就把那几节加进来（docs/i18n.md「交付前」）。'*' = 整个文件。
export const DONE = {
  'js/ui.js': [
    'menuSettings', 'setDelRow', 'setOffClsRow', 'setDevRow', 'touchSettings', 'SET_T', 'SET_TS', 'SET_N', 'SET_Q', 'SET_VOL', 'SET_MSRC',
    'renderMenu', 'MENU_ACT', 'MENU_VIEW', 'menuHelp', 'menuCredits', 'CREDITS', 'menuChars', 'charCard', 'saveLine', 'agoText', 'renderConfirm',
    'delFinalText', 'TABS', 'initHud', 'update', 'updateGauge', 'GAUGE_TXT', 'KEY_LABEL', 'TOUCH_TXT', 'TOUCH_PANEL', 'SLOT_TOUCH', 'altBox',
    'altFold', 'SAVE_BAR', 'levelToast', 'resetBtn', 'btStackRender', 'updateWorldUi', 'onPanelContext', 'helpBtn', 'coachBanner', 'setLangRow',
    'setPxRows', 'setMapRows', 'setStatsRow', 'labNote', 'saveBar', 'charLabel', 'HELP_KEYS', 'HELP_TOUCH', 'helpKey', 'helpKeyCap',
    'initQuestHud', 'popHtml', 'sheetHtml', 'sheetHead', 'filterBtn', 'touchPanel', 'DEL_ALT', 'plateFor', 'feedOffCls', 'onPickup', 'lvlNote',
    // —— items (train 2) ——
    'verdict', 'VD_HEAD', 'verdictBlock', 'tierRange', 'maxTierFor', 'itemCard', 'lockText', 'weaponBlock', 'itemTip', 'bagCell', 'bulkCap', 'bulkKeep',
    'bulkPlan', 'bulkExpectHtml', 'bulkKeepText', 'bulkDisarm', 'statSheet', 'shareOf', 'codexHtml', 'relicCodexHtml', 'cardItem', 'openCard', 'closeCard',
    'itemSheet', 'craftGrid', 'craftList', 'placeCard', 'clickItem', 'eqCell', 'bagGrid', 'bulkState', 'bulkBtn', 'renderInv', 'stashCells', 'stashTake',
    'stashPut', 'renderStash', 'equipSel', 'toggleLock', 'dropToGround', 'askDrop', 'askChisel', 'useChisel', 'chiselBox', 'trdPrice', 'trdGot', 'trdWare',
    'gambleHtml', 'renderTrader', 'traderSheet', 'dropInfo', 'lootInfo', 'syncLabels', 'groundTipHtml', 'groundTip', 'unequipTo', 'renderChar', 'charStrip',
  ],
  'js/items.js': ['craftBlock', 'craft', 'smithBlock', 'smithOp'],
  'js/main.js': ['*'],
  'js/touch.js': ['*'],
  'js/mmicons.js': ['label'],
  'js/status.js': ['*'], // 状态栏（buff-bar）
  // ui.js initQuestHud 只有一条「按住 Alt 查看详情」，和 altBox 同一个键
  'js/openmap.js': ['TXT', 'mzTick'],
  'js/world.js': ['showLoading', 'prefetchNext'],
  'js/game.js': ['killEnemy', 'useFlask', 'clickChest', 'uniqueDrop', 'lampDrop', 'pickup', 'salvage', 'salvageAllNormal', 'resultText', 'pinEnterDark', 'pinFail', 'pinKill', 'clickEnc',
    'addGauge', 'cullCheck', 'triggerAilment', 'triggerBind', 'triSpread', 'markBurst', 'relicSpread', 'relicMixFire', 'relicNoCast', 'voidImplode',
    'corpseBlast', 'deathDischarge', 'shatterCold', 'hurtPlayer', 'tryStartCast', 'updateChannel', 'flickerNoTarget', 'updateFlicker', 'bladePin',
    'blinkDecoy', 'blinkSwap', 'toggleAutoSummon', 'WS_FX', 'imbueSet', 'lendEnd', 'leapPin', 'stormCtx', 'castBlock'],
};
// —— 铁匠（forge-core）——
for (const [f, secs] of Object.entries({
  'js/ui.js': ['SMITH_TXT', 'smRange', 'smBal', 'smCells', 'smOps', 'smPool', 'smPreview', 'smResult', 'smPay', 'smithSheet', 'renderSmith', 'tipHtml'],
})) DONE[f] = (DONE[f] || []).concat(secs);
// —— 火星 + 铁匠上线（forge-live）——
for (const [f, secs] of Object.entries({
  'js/ui.js': ['sparkChip', 'sparkRes', 'onSpark', 'smithMeet', 'trdPrice', 'trdGot', 'dupSpark', 'feedDup', 'questDone'],
  'js/game.js': ['smithPut', 'killSpark'],
})) DONE[f] = (DONE[f] || []).concat(secs);
// —— skills (train 2) ——
for (const [f, secs] of Object.entries({
  'js/ui.js': [
    'WTYPE_NAME', 'wTypeName', 'WGROW_TIP', 'uSkillSrc', 'ARM_INFO', 'KIND_NAME', 'MINION_NAME', 'updateMinionBar', 'TREE_LEGEND', 'uS', 'uM', 'scopeText',
    'reqText', 'unfitText', 'inheritNote', 'attackNote', 'basicTypeName', 'skName', 'basicCard', 'wskillSection', 'autoRow', 'skillCard', 'skRow', 'skListHtml',
    'learnHtml', 'blankBarHtml', 'barStripHtml', 'supCards', 'supRows', 'pickerHtml', 'skSheet', 'supSheet', 'renderSkills', 'renderTree', 'ptsNote',
    'tsumSheet', 'tnodeSheet', 'treeToggle', 'blankTip', 'variantRow', 'rqRow', 'VAR_FIELD', 'variantTip', 'clsName', 'clsCard', 'clsKeep', 'clsEffect',
    'clsAlt', 'menuClass', 'clsToast', 'clsTitle', 'minionPlate',
  ],
  'js/game.js': ['setVariant', 'classRecommend'],
  'js/minions.js': ['*'],
})) DONE[f] = (DONE[f] || []).concat(secs);
// —— 职业被动 / 角色技（ult-slice）——
for (const [f, secs] of Object.entries({
  'js/ui.js': ['buildUltHud', 'updateUltHud', 'ultFx', 'passiveTip', 'passiveRows', 'passiveToast', 'ultDeny', 'helpKeysCls', 'helpPassives', 'SET_CUTIN'],
  'js/ult.js': ['*'],
})) DONE[f] = (DONE[f] || []).concat(secs);
// —— story (train 3) ——
for (const [f, secs] of Object.entries({
  'js/story.js': ['build'],
  'js/ui.js': ['PAGE_HINTS', 'HINTS', 'HELP_TOPICS', 'renderHelp', 'helpBuildUp', 'helpEnc', 'helpWeapons', 'helpSummon', 'helpRanged', 'helpBasics', 'helpUSkills',
    'AIL_NAME', 'ailHtml', 'RES_CH', 'resChips', 'coachShow', 'coachBanner'],
  'js/enemies.js': ['snPhase', 'updateBoss', 'breakEnemy', 'wandererAi'],
  'js/openmap.js': ['miniAi'],
})) DONE[f] = (DONE[f] || []).concat(secs);

// —— world (train 3) ——
for (const [f, secs] of Object.entries({
  'js/ui.js': [
    'ZONE_GLYPH', 'ZONE_ORD', 'zoneTip', 'zoneMeta', 'zoneBoss', 'zoneLock', 'zoneEnter', 'worldMapHtml', 'wmFit', 'areaCard', 'zoneSheet', 'renderMap',
    'SEAL_DESC', 'sealRewardText', 'sealTip', 'sealCardHtml', 'sealPickHtml', 'PIN_PHASE', 'curList', 'questView', 'updateQuestHud', 'questDone',
    'updatePinHud', 'pinNodeHtml', 'updateEncHud', 'fragTip', 'fragRates', 'fragLine', 'ARROW_TXT', 'ENC_PROMPT', 'ui',
  ],
  'js/game.js': ['sealName', 'TOTEM_DEF', 'SHARD_DEF', 'finish', 'ENC_RUN', 'encSpawnTotems', 'encSpawnClone', 'encOnKill', 'updateEncounters', 'lightPinnacle'],
  'js/enemies.js': ['mobName', 'spawnMob', 'spawnBoss', 'snThralls'],
  'js/openmap.js': ['miniWin'],
  'js/mmicons.js': ['LEGEND'],
  // WANDERER 不整节登记：名字的单字表 names 按下标取字，英文走 rules.wanderer 的音节，不进英文表（G.wandererName）
  'js/data.js': ['wandererName'],
})) DONE[f] = (DONE[f] || []).concat(secs);

// 数据表（data.js 末尾 G.i18n.walk 按英文表整表换的静态数据）：这些节里的整句不用包进 G.T，但每条都要在英文表里（'原文'，
// 或存档名那种只在显示时查的 '原文@@上下文'）；运行时拼出来的句子（relicDescs、mechDesc……）照样包 G.TF。i18n-check 按这里查「缺词」。
// 两列火车各写各的那几行，合并时互不碰。
export const WALKED = {
  'js/data.js': [
    // —— items (train 2) ——
    'BASES', 'AFFIXES', 'RARE_A', 'RARE_B', 'RARE_B_OLD', 'BOW_OLD_NAMES', 'EMBERBOW_OLD_NAMES', 'UNIQUES', 'RELICS', 'RELIC_ENC_NAME', 'CURRENCY',
    'SLOT_NAME', 'RARITY_NAME', 'RELIC_NAME', 'TYPE_NAME', 'STAT_FMT', 'FRAGS',
    'relicDescs', 'UNIQUES.jinduan.mechDesc', 'UNIQUES.jinduan.mechAlt', 'UNIQUES.sanxiang.mechDesc', 'UNIQUES.sanxiang.mechAlt', 'UNIQUES.wanhun.mechDesc',
    'UNIQUES.wanhun.mechAlt', 'UNIQUES.rongxin.mechDesc', 'UNIQUES.jinyu.mechDesc', 'UNIQUES.xingshi.mechDesc', 'UNIQUES.xingshi.mechAlt', 'UNIQUES.changming.mechDesc',
    'UNIQUES.changming.mechAlt',
    // —— skills (train 2) ——
    // —— world (train 3) ——
    'ZONES', 'OPEN_ZONES', 'MINI_BOSS', 'QUEST', 'STORY', 'PINNACLE', 'MOBS', 'BOSSES', 'SEAL_MODS', 'SEAL_TINT', 'SEAL', 'ENCOUNTERS', 'SHRINE_BUFFS', 'FRAGS', 'RELIC_ENC_NAME',
    'SKILLS', 'VARIANTS', 'VARIANT_O', 'VARIANT_NAME', 'VARIANT_NAME.c', 'SUPPORTS', 'CLASSES', 'TAG_NAME', 'WTYPE_LABEL', 'wTypeLabel', 'NEED_NAME', 'GAUGE_NAME',
    'CLASS_PASSIVES', 'ULT', // 职业被动 / 角色技（ult-slice）
    'BLANK_GEM', // 无铭宝石 + buildTree（天赋盘的节点名都在这一节里）
  ],
  // —— story (train 3) ——
  'js/story.js': ['PANELS'], // 开场故事的字幕：story.js 显示时 G.T(原文)，停留时间按中文字数算
};
