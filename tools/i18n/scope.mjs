// lang-en 已翻完的范围：这些节里每条给玩家看的汉字字面量都必须包好（G.T / G.TF）并且英文表里有，i18n-check 的「漏包」按这里算。
// 一列火车翻完一块，就把那几节加进来（docs/i18n.md「交付前」）。'*' = 整个文件。
export const DONE = {
  'js/ui.js': [
    'menuSettings', 'setDelRow', 'setOffClsRow', 'setDevRow', 'touchSettings', 'SET_T', 'SET_TS', 'SET_N', 'SET_Q', 'SET_VOL', 'SET_MSRC',
    'renderMenu', 'MENU_ACT', 'MENU_VIEW', 'menuHelp', 'menuCredits', 'CREDITS', 'menuChars', 'charCard', 'saveLine', 'agoText', 'renderConfirm',
    'delFinalText', 'TABS', 'initHud', 'update', 'updateGauge', 'GAUGE_TXT', 'KEY_LABEL', 'TOUCH_TXT', 'TOUCH_PANEL', 'SLOT_TOUCH', 'altBox',
    'altFold', 'SAVE_BAR', 'levelToast', 'resetBtn', 'btStackRender', 'updateWorldUi', 'onPanelContext', 'helpBtn', 'coachBanner', 'setLangRow',
    'setPxRows', 'setMapRows', 'labNote', 'saveBar', 'charLabel', 'HELP_KEYS', 'HELP_TOUCH', 'helpKey', 'helpKeyCap',
    'initQuestHud', 'popHtml', 'sheetHtml', 'sheetHead', 'filterBtn', 'touchPanel', 'DEL_ALT', 'plateFor', 'feedOffCls', 'onPickup', 'lvlNote',
  ],
  'js/main.js': ['*'],
  'js/touch.js': ['*'],
  'js/mmicons.js': ['label'],
  // ui.js initQuestHud 只有一条「按住 Alt 查看详情」，和 altBox 同一个键
  'js/openmap.js': ['TXT', 'mzTick'],
  'js/world.js': ['showLoading', 'prefetchNext'],
  'js/game.js': ['killEnemy', 'useFlask', 'clickChest', 'uniqueDrop', 'lampDrop', 'pickup', 'salvage', 'salvageAllNormal', 'resultText', 'pinEnterDark', 'pinFail', 'pinKill', 'clickEnc',
    'addGauge', 'cullCheck', 'triggerAilment', 'triggerBind', 'triSpread', 'markBurst', 'relicSpread', 'relicMixFire', 'relicNoCast', 'voidImplode',
    'corpseBlast', 'deathDischarge', 'shatterCold', 'hurtPlayer', 'tryStartCast', 'updateChannel', 'flickerNoTarget', 'updateFlicker', 'bladePin',
    'blinkDecoy', 'blinkSwap', 'toggleAutoSummon', 'WS_FX', 'imbueSet', 'lendEnd', 'leapPin', 'stormCtx', 'castBlock'],
};
