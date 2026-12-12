'use strict';
// 启动、输入、主循环、调试接口
(function () {
  const G = window.G;
  const W = G.world;

  // keys 以 KeyboardEvent.code 为键（KeyW / ArrowUp / Space ...），与键盘布局无关
  // tap：技能栏 5 个输入（左键 / 右键 / Q / E / R 武器技）的按键缓冲（秒），轻点一下也能在下一次可施法时放出来
  const input = (G.input = {
    keys: {},
    mouse: { x: window.innerWidth / 2, y: window.innerHeight / 2, wx: 0, wz: 0, b: [false, false, false] },
    tap: [0, 0, 0, 0, 0],
    tapDodge: 0, // 翻滚的输入缓冲：按下时滚不了（冷却、处决途中）就记下，能滚了立刻滚
    tapExec: 0, // 处决的输入缓冲
    tapUlt: 0, // 角色技（V）的输入缓冲（ult-slice）
    alt: false, // 按住 Alt：展开地面掉落的名牌（界面层读取）
    move: null, // 触屏模拟摇杆的移动向量 { x, z, k }（单位向量 + 幅度 0–1，js/touch.js 写；桌面永远是 null，移动照旧按 WASD 算）
    aim: null, // 触屏的瞄准落点 { x, z }（js/touch.js 写；桌面永远是 null，准星落点照旧按鼠标算）
  });
  // 动作途中按下的输入会缓冲到「能出手」的那一刻：时长由 G.bufferTime 按手上的动作还剩多久来定
  const MOUSE_SLOT = { 0: 0, 2: 1 }; // 鼠标键 → 技能栏格子
  // C：属性（UI-R B1）；B：铁匠（forge-live，跟铁匠说过话以后才打得开，见 G.smith.met）
  const PANEL_KEYS = { KeyI: 'inv', KeyC: 'char', KeyG: 'skills', KeyP: 'tree', KeyM: 'map', KeyH: 'help', KeyB: 'smith' };
  const NO_SCROLL = { Space: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Tab: 1 };

  // keepAlt：面板开着时每帧都清一次输入，但 Alt 要留着（浮窗里「按住 Alt 查看详情」读它）
  function clearInput(keepAlt) {
    for (const k in input.keys) input.keys[k] = false;
    input.mouse.b[0] = input.mouse.b[1] = input.mouse.b[2] = false;
    input.tap[0] = input.tap[1] = input.tap[2] = input.tap[3] = input.tap[4] = 0;
    input.tapDodge = input.tapExec = input.tapUlt = 0;
    input.move = null;
    if (keepAlt !== true) input.alt = false;
  }

  // 按下技能栏的一格（0 左键 / 1 右键 / 2 Q / 3 E / 4 R）。召唤技能的格子：按一下切换它的「自动召唤」，
  // 按住 Shift 再按才是在准星处手动召唤一次（走正常的施放与缓冲）；其他技能照常记进缓冲
  function pressSlot(slot, shift) {
    const id = slot < 4 ? G.save.bar[slot] : null;
    const sk = id ? G.SKILLS[id] : null;
    // 变灰（职业 / 武器用不了）的召唤宝石不切开关，照常进缓冲：施放那里说明原因
    if (sk && sk.kind === 'summon' && G.save.skills[id] && !shift && !(G.save.cls && G.castBlock(id))) {
      G.toggleAutoSummon(id);
      return;
    }
    input.tap[slot] = G.bufferTime('cast');
  }
  G.pressSlot = pressSlot;

  function refreshMouseWorld() {
    if (input.aim) {
      input.mouse.wx = input.aim.x;
      input.mouse.wz = input.aim.z;
      return;
    }
    const g = W.screenToGround(input.mouse.x, input.mouse.y);
    input.mouse.wx = g.x;
    input.mouse.wz = g.z;
  }

  // 按下一个游戏键之后的动作（翻滚缓冲、药瓶、F、Q / E / R）：键盘和触屏（js/touch.js）共用这一份。
  // 调用方负责守卫（面板开着、开场故事放着时不调）；按住的状态（input.keys）由调用方自己记
  function press(code, o) {
    const shift = !!(o && o.shift);
    if (code === 'Space') {
      // 能滚就立刻滚（挥砍的起手和收招都可以这样取消）；滚不了就先记下
      if (!G.dodge() && !G.player.dead) input.tapDodge = G.bufferTime('dodge');
    } else if (code === 'Digit1' || code === 'Numpad1') G.useFlask('life');
    else if (code === 'Digit2' || code === 'Numpad2') G.useFlask('mana');
    else if (code === 'KeyF') {
      // 够得着露出破绽的敌人就处决，否则拾取
      if (!G.tryExecute()) G.pickupNearest();
    }
    else if (code === 'KeyQ') pressSlot(2, shift);
    else if (code === 'KeyE') pressSlot(3, shift);
    else if (code === 'KeyR') pressSlot(4, shift); // 武器技
    else if (code === 'KeyV') G.ultPress(); // 角色技（烬魄满时）
  }
  G.press = press;

  // 点在画面上的 (x, y)：掉落名牌 → 拾取，没打开的宝箱 → 打开（远了提示走近），异兆的互动点 → 互动；点中了返回 true（这一下不再施法）。
  // 鼠标左键和触屏的轻点都走这里
  function canvasTap(x, y) {
    input.mouse.x = x;
    input.mouse.y = y;
    refreshMouseWorld();
    // 点在掉落名牌上：拾取，而不是施法
    const loot = W.lootLabelAt(x, y);
    if (loot) {
      G.pickup(loot);
      return true;
    }
    // 点在没打开的宝箱上：打开（远了提示走近），也不施法（zones-polish）
    const chest = G.chestAt(input.mouse.wx, input.mouse.wz);
    if (chest) {
      G.clickChest(chest);
      return true;
    }
    // 点在异兆的互动点上（缚匣、拾烬客、烬核；祈坛走近自动激活）：同宝箱
    const enc = G.encAt(input.mouse.wx, input.mouse.wz);
    if (enc) {
      G.clickEnc(enc);
      return true;
    }
    // 点在安静的游魂上（story-pack）：听它说话
    const soul = G.soulAt && G.soulAt(input.mouse.wx, input.mouse.wz);
    if (soul) {
      G.soulTalk(soul);
      return true;
    }
    return false;
  }
  G.canvasTap = canvasTap;

  function bindInput() {
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey) return; // 浏览器快捷键照常工作
      if (G.ui.storyOn()) return; // 开场故事放着：按键归它（js/story.js 自己接）
      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        e.preventDefault(); // 不让 Alt 把焦点交给浏览器菜单
        input.alt = true; // 面板开着也记下：浮窗详情要用；名牌只在面板关着时展开（ui.js 的 syncLabels 自己判断）
        return;
      }
      if (e.altKey) e.preventDefault(); // 按住 Alt 看名牌时，移动 / 技能键照常生效，不触发浏览器的 Alt 组合键
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const code = e.code;
      if (NO_SCROLL[code]) e.preventDefault();

      // 大招演出放着（不到 2.5 秒）：空格 / Esc / V / 回车跳过，别的键（面板键也算）不进游戏、不缓冲成翻滚和技能
      if (G.cutin && G.cutin.on() && !G.ui.isOpen()) {
        if (!e.repeat && (code === 'Space' || code === 'Escape' || code === 'KeyV' || code === 'Enter')) G.cutin.skip();
        return;
      }
      if (PANEL_KEYS[code]) {
        if (!e.repeat) G.ui.toggle(PANEL_KEYS[code]);
        return;
      }
      if (code === 'Escape') {
        if (G.ui.isOpen()) G.ui.close();
        else if (!e.repeat) G.ui.pause(); // 没有面板开着：打开暂停菜单
        return;
      }
      if (G.ui.isOpen()) return; // 面板打开时不接受游戏输入

      input.keys[code] = true;
      if (e.repeat) return;
      press(code, { shift: e.shiftKey });
    });

    window.addEventListener('keyup', (e) => {
      input.keys[e.code] = false;
      if (e.code === 'AltLeft' || e.code === 'AltRight') {
        e.preventDefault();
        input.alt = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      const p = G.toView(e.clientX, e.clientY); // 世界坐标（3D 画面的屏幕像素）：旋转横屏时换到转过的画面里，界面缩放不管它（见 world.js 开头）
      input.mouse.x = p.x;
      input.mouse.y = p.y;
    });

    // 只有落在画布上的按下才算游戏输入（HUD 上真正的按钮会自己接住事件）
    window.addEventListener('mousedown', (e) => {
      const t = e.target;
      const onCanvas = !t || t === document.body || t === document.documentElement || t.tagName === 'CANVAS' || G.status.over(t); // 状态栏的格子只看说明，按下去照样是朝那儿出手
      if (!onCanvas || G.ui.isOpen()) return;
      e.preventDefault();
      const p = G.toView(e.clientX, e.clientY);
      input.mouse.x = p.x;
      input.mouse.y = p.y;
      refreshMouseWorld();
      if (e.button === 0 && canvasTap(p.x, p.y)) return;
      if (e.button >= 0 && e.button <= 2) input.mouse.b[e.button] = true;
      const slot = MOUSE_SLOT[e.button];
      if (slot !== undefined) pressSlot(slot, e.shiftKey);
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button >= 0 && e.button <= 2) input.mouse.b[e.button] = false;
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', clearInput);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearInput();
    });
    window.addEventListener('beforeunload', () => G.persist());
    // 手机切到后台、关标签页不一定触发 beforeunload（iOS）：pagehide / 切走时也存一次。
    // G.persist 自己守着多存档的规矩：另一个标签页写过这一栏（stale）、角色删了、标题画面还没开新游戏时都不写
    window.addEventListener('pagehide', () => G.persist());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) G.persist();
    });
    bindContextLoss();
  }

  // ---------- WebGL 上下文丢失 ----------
  // 手机切后台、显存吃紧时浏览器会收回画布的上下文。先存档，存成功了等上下文回来就重载页面（重建后期链和 AO 的渲染目标比重载风险大）；
  // 存不进去就不重载，留着提示，不拿进度冒险
  const ctxLost = { on: false, saved: false };
  G.reloadPage = () => location.reload(); // 测试会换掉它，看「先存档、再重载」的顺序
  function lostNote(txt) {
    let n = document.getElementById('ctx-lost');
    if (!n) {
      n = document.createElement('div');
      n.id = 'ctx-lost';
      document.body.appendChild(n);
    }
    n.textContent = txt;
    n.classList.add('on');
  }
  function bindContextLoss() {
    const cv = document.getElementById('gl');
    if (!cv) return;
    cv.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // 不 preventDefault 的话浏览器不会再还回来
      if (ctxLost.on) return;
      ctxLost.on = true;
      clearInput();
      ctxLost.saved = !!G.persist();
      lostNote(ctxLost.saved ? G.T('画面丢失，正在恢复…') : G.T('画面丢失，存档没写进去，先不刷新。请稍后手动刷新页面'));
    });
    cv.addEventListener('webglcontextrestored', () => {
      if (!ctxLost.on) return;
      if (ctxLost.saved) G.reloadPage();
    });
  }
  G.ctxLost = () => ctxLost.on;

  // ---------- 模拟一步 ----------
  let saveT = 0;
  // raw 是真实时间；顿帧 / 慢动作把它缩成游戏时间 dt 后再推进各系统（定格的那几帧只更新镜头和飘字）
  function sim(raw) {
    G.fxStep(); // 画面随机数：这一步自己的一路（data.js）
    const dt = raw * G.flowStep(raw); // 大招演出定格时为 0（G.cutin.hold，见 game.js 的 G.flowStep）
    if (dt > 0) {
      G.state.time += dt;
      G.updatePlayer(dt, raw * G.flow.act);
      G.updateEnemies(dt);
      G.updateProjectiles(dt);
      G.updateTelegraphs(dt);
      W.terrainTick(dt); // 区域的定时机关（ZONE_TERRAIN[id].tick）
      G.updateLoot(dt);
      G.updateTimers(dt);
      G.updateEncounters(dt); // 异兆：懒生成、波次、计时
      G.updateSoul(dt); // 安静的游魂（story-pack）：走近才建外观，听完散去（不取随机数）
      G.updateSmithNpc(dt); // 铁匠的第一次见面（forge-live）：说完话打开铁匠页
      G.updateQuest(dt); // 主线：第 1 步「走到首领场地门口」每 0.5 秒查一次（只读）
    }
    W.update(dt, raw);
    if (G.cutin && G.cutin.on()) {
      G.cutin.frame(raw); // 演出按真实时间走：镜头、姿势、印章；定格期间不自动存档
      return;
    }
    if (G.pstats.on) G.pstats.tick(dt, raw);
    saveT += raw;
    if (saveT >= 10) {
      saveT = 0;
      G.persist();
    }
  }
  G.tick = sim;

  let last = 0;
  // 调试：暂停实时模拟（仍然渲染），让测试脚本用 step 精确推进。window.__simHold（只有测试会设，见 test/harness.mjs）：页面一打开就暂停，
  // 实时循环一帧模拟都不跑，同一个种子重载几次起点都一样
  let held = !!window.__simHold;
  function frame(now) {
    requestAnimationFrame(frame); // 先排下一帧：某一帧抛错时错误照常上报，循环不会悄悄停掉
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    // 触屏的竖屏遮罩、画面丢失时也停住模拟（G.touch.blocked 只有 js/touch.js 在触屏模式下会设）
    const open = G.ui.isOpen() || ctxLost.on || !!(G.touch && G.touch.blocked);
    G.state.paused = open;
    if (open) {
      clearInput(true); // 面板关掉后不会带着按住的键继续跑（Alt 除外）
      if (G.ui.titleOn()) G.ui.titleFrame(dt); // 标题画面：模拟照样不推进，只让区域的火光、飘尘动起来，镜头缓慢漂移
    } else {
      refreshMouseWorld();
      if (!held) sim(dt);
    }
    // 开场故事盖满屏幕的时候不画 3D（软件渲染的机器上省下整帧的开销；故事收尾淡出时照常画）
    if (!(G.story && G.story.opaque())) W.render();
    if (!G.ui.titleOn()) G.ui.update(); // 标题画面盖着 HUD，不用每帧刷新
  }

  // 标题画面开着、而且本地原本没有存档时，先不写存档：只是打开页面又关掉，下次不会凭空多出一个「继续游戏」。
  // 点了「新游戏」才放开（G.holdSave(false)）
  let holdSave = false;
  const persistRaw = G.persist;
  G.persist = () => (holdSave ? false : persistRaw());
  G.holdSave = (on) => {
    holdSave = !!on;
    return holdSave;
  };
  G.saveHeld = () => holdSave; // 测试用：现在是不是先不写存档（改了存档的步骤结尾按它放回）

  function boot() {
    const hadSave = G.hasSave();
    // 标题画面：index.html 开头已经按 ?play / window.__skipTitle / 一次性标记定好了（html 上有没有 title-on）
    const title = document.documentElement.classList.contains('title-on');
    try {
      window.sessionStorage.removeItem(G.PLAY_ONCE_KEY); // 「新游戏」重载后的一次性标记：用过就清掉
    } catch (err) {
      /* 存储不可用就算了 */
    }
    holdSave = title && !hadSave;
    const save = G.loadSave();
    // 首个区域的 CC0 素材包先开始下载（和下面的初始化同时进行），最多等 2.5 秒；等的时候盖一层「正在载入场景…」
    const t0 = performance.now();
    const pre = W.preloadZone(save.lastZone, 2500);
    // hunter-model：有自己模型的职业（夜猎）同时要它的模型包，开场等它（从开始要算最多 2.5 秒，初始化完了至少再等 1 秒）；没有职业 / 烬卫的存档是 null，和原来一样
    const heroP = W.heroPreload();
    try {
      W.init();
    } catch (err) {
      // 建不了 WebGL2 上下文（老浏览器、显卡被禁用）：说清楚，不留一个报错的空白页
      lostNote(G.T('画面开不了：这个浏览器不支持 WebGL2。请换用较新版本的 Chrome 或 Safari'));
      return;
    }
    G.ui.init();
    // 老角色还没有职业（class-d2）：换角色重载后跳过了标题画面，也要先盖上标题画面选职业（测试的 __skipTitle、?play 不选）
    // 标题画面本来就开着时不自动弹：点「继续游戏」时再选（见 ui.js 的 continue）
    const needPick = !title && !!(G.needClassPick && G.needClassPick());
    if (title || needPick) G.ui.showTitle(false);
    G.player.ent = W.makePlayer();
    G.computeStats();
    G.player.life = G.player.maxLife;
    G.player.mana = G.player.maxMana;
    // 先等首个区域的 CC0 素材包（失败或超时就先用程序化外观进场，右上角提示「正在载入场景…」，素材到了再换上）
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      if (heroP) W.heroBoot(); // 包到了：第一帧以前换成职业模型（看不到换的过程）；没到：先用烬卫的，到了再换
      bindInput();
      // 余烛殿（D5）：存档里挂着正在打的熄烛者就回余烛殿（首领满血，魂灯数照存档）；否则渊印：这一次进区的印接着用（区域 / 层级对不上就是素印）
      if (save.run && save.run.pin) G.enterPinnacle(save.run.pin.tier, 'resume');
      else G.enterZone(save.lastZone, save.tier, 'resume', save.lastArea); // 分片的区域：回上次那一片的入口
      W.update(0); // 首次运行会先停在开场卡片：先把镜头和灯光摆到玩家身上
      if (!save.seenHelp) {
        // 开场卡片讲的是操作，所有角色共用一份「看过」（G.helpSeenGlobal）：别的角色看过，新角色只放开场故事、不再弹卡片
        const helpSeen = !!(G.helpSeenGlobal && G.helpSeenGlobal());
        const intro = () => {
          save.seenHelp = true;
          G.persist();
          if (!helpSeen) G.ui.showIntro();
        };
        // 开场故事：新角色第一次进游戏先放一遍，放完 / 跳过再弹开场卡片。老存档早就看过开场卡片（seenHelp），不会放；
        // 测试的 window.__skipTitle、地址带 ?play 也不放（测试要看故事时另设 window.__story）
        const story = !save.seenStory && (!window.__skipTitle || window.__story) && !/[?&]play\b/.test(location.search);
        const first = () => {
          if (!story) return intro();
          G.ui.playStory(() => {
            G.save.seenStory = true;
            intro();
          });
        };
        if (G.ui.titleOn()) G.ui.afterTitle(first); // 开场卡片等离开标题画面再弹
        else first();
      }
      if (G.ui.titleOn()) G.ui.titleReady(); // 区域建好了：「继续游戏」「新游戏」可以点了
      if (needPick && G.ui.titleOn()) G.ui.openClass('pick');
      G.ui.loadingOff(); // 换角色 / 新建后的「正在载入角色…」到这里揭开
      last = performance.now();
      requestAnimationFrame(frame);
    };
    if (heroP) {
      const left = Math.max(1000, 2500 - (performance.now() - t0)); // 表在这里才起：上面同步的初始化期间包的加载事件排不上
      Promise.all([pre.catch(() => false), Promise.race([heroP, new Promise((r) => setTimeout(() => r(false), left))])]).then(start, start);
    }
    else pre.then(start, start);
  }

  G.PLAY_ONCE_KEY = 'cinder-abyss-play-once'; // 和 index.html 开头的判断用同一个键

  // ---------- 自动化测试用的调试接口 ----------
  const refreshUi = () => {
    if (G.ui.isOpen()) G.ui.refresh();
  };

  G.debug = {
    // 界面语言（lang-en）：'en' / 'zh' 记在这台设备上并重新载入；null 删掉记录（回到默认）并重新载入；不带参数返回现在的语言和漏翻的条数
    lang(v) {
      if (v === undefined) return { lang: G.lang, ui: G.i18n.ui, miss: G.i18n.miss.size };
      if (v === null) {
        try {
          localStorage.removeItem('cinder-abyss-lang');
        } catch (e) {}
        G.persist();
        location.replace(location.pathname + location.search.replace(/([?&])lang=(en|zh)\b&?/, '$1').replace(/[?&]$/, '') + location.hash);
        return true;
      }
      return G.setLang(v);
    },
    // 暂停 / 恢复实时循环里的模拟（渲染与 HUD 照常），返回当前状态
    hold(on) {
      held = on === undefined ? true : !!on;
      if (held) clearInput();
      return held;
    },
    // 远程武器的量表直接设成 v（缺省填满）：kind 'heat' / 'focus'，缺省取手里远程武器的那一种
    gauge(v, kind) {
      const rw = G.rangedWeapon();
      const k = kind || (rw ? rw.gauge.kind : 'heat');
      G.player.gauge[k] = G.clamp(v === undefined ? G.RANGED.max : v, 0, G.RANGED.max);
      return G.player.gauge[k];
    },
    // 同步推进模拟（1/60 秒一步，不渲染）
    step(seconds) {
      const n = Math.max(1, Math.round((seconds || 0) * 60));
      for (let i = 0; i < n; i++) sim(1 / 60);
      return G.state.time;
    },
    // monsters-ai：刷一只区域重做的新怪（余烬投手 emberthrower / 溺骨者 drownbone / 渊铠卫 abyssguard / 铜壳哨兵 bronzesentry），先等它的模型包到，
    // 返回 Promise（刷出来的敌人）。不给坐标时刷在主角前方 6 米。区域怪表接上以前，实验室和测试用它
    newMob(kind, x, z, opts) {
      if (!G.MOBS[kind]) return Promise.resolve(null);
      return G.world.mobNeed([kind]).then(() => {
        const P = G.player;
        const px = x === undefined ? P.x + Math.sin(P.face || 0) * 6 : x, pz = z === undefined ? P.z + Math.cos(P.face || 0) * 6 : z;
        return G.spawnMob(kind, px, pz, (opts && opts.level) || G.state.zone.level || 1, Object.assign({ awake: true }, opts || {}));
      });
    },
    god(on) {
      G.player.god = on === undefined ? true : !!on;
      return G.player.god;
    },
    // 火星（forge-live）：give('spark', n)，n 可以是负数（不低于 0）；旧通货的 id 不再认（save.cur 只留给旧版本）。
    // 技能点（skillpt-live）：give('skpt', n) 让没花的点数多 n（学的比点数多的老存档先补齐差额；n 为负时从另给的点里扣，不低于 0），返回此刻没花的点数
    give(id, n) {
      if (id === 'skpt') {
        const k = n === undefined ? 1 : Math.round(n), p = G.skillPoints();
        G.save.skPt = G.clamp((G.save.skPt || 0) + k + (k > 0 ? Math.max(0, p.used - p.total) : 0), 0, 200);
        refreshUi();
        return G.skillPoints().free;
      }
      if (id !== 'spark') return false;
      G.save.spark = Math.max(0, Math.round((G.save.spark || 0) + (n === undefined ? 1 : n)));
      refreshUi();
      return G.save.spark;
    },
    // baseIdx（可选）：指定基底（武器 0..13 = 刃 / 长杖 / 短杖 / 双匕 / 战锤 / 鹰眼长弓 / 太刀 / 魂幡 / 转膛机炮 / 焚炉喷枪 / 追猎弓 / 符文弓 / 烬铸左轮 / 冰弓）；ilvl（可选）：指定物品等级
    // 烬铸武器：rarity 传 3，slot 传烬铸 id（jinduan / sanxiang / wanhun / rongxin / jinyu；不认识时按 baseIdx 找，再不行随机一把），
    // baseIdx 位置可以改传完美度（0..1，每条词缀行都取区间里这个位置）
    giveItem(rarity, slot, baseIdx, ilvl) {
      if (G.save.bag.length >= G.BAG_SIZE) return null;
      if (!(ilvl > 0)) ilvl = G.state.zone ? G.state.zone.level : G.save.level;
      if (rarity === 3) {
        let id = G.UNIQUES[slot] ? slot : G.UNIQUE_IDS.find((u) => G.UNIQUES[u].base === baseIdx);
        if (!id) id = G.pick(G.UNIQUE_IDS);
        const q = typeof baseIdx === 'number' && baseIdx >= 0 && baseIdx <= 1 && G.UNIQUES[slot] ? baseIdx : undefined;
        const u = G.rollUnique(id, Math.max(1, ilvl), q);
        G.save.bag.push(u);
        G.noteUnique(u);
        refreshUi();
        return u;
      }
      // 渊契：rarity 传 4，slot 传渊契 id（不认识时随机一件普通渊契），baseIdx 位置同样可以改传完美度
      if (rarity === 4) {
        const id = G.RELICS[slot] ? slot : G.pick(G.RELIC_IDS);
        const q = typeof baseIdx === 'number' && baseIdx >= 0 && baseIdx <= 1 && G.RELICS[slot] ? baseIdx : undefined;
        const r = G.rollRelic(id, Math.max(1, ilvl), q);
        G.save.bag.push(r);
        G.noteRelic(r);
        if (G.icons && G.icons.warmRelic) G.icons.warmRelic(id);
        refreshUi();
        return r;
      }
      const item = G.rollItem(Math.max(1, ilvl), rarity || 0, slot, baseIdx);
      G.save.bag.push(item);
      refreshUi();
      return item;
    },
    learnAll() {
      const save = G.save;
      for (const id of G.GEM_SKILLS) { // 武器技跟着武器走，不用学
        if (!save.skills[id]) save.skills[id] = G.gemFloor ? G.gemFloor() : 1;
        if (!Array.isArray(save.sockets[id])) save.sockets[id] = [null, null, null];
        if (save.bar.indexOf(id) < 0) {
          const free = G.freeBarSlot ? G.freeBarSlot() : save.bar.indexOf(null);
          if (free >= 0) save.bar[free] = id;
        }
      }
      for (const id of Object.keys(G.SUPPORTS)) {
        if (save.supports.indexOf(id) < 0) save.supports.push(id);
      }
      G.computeStats();
      G.persist();
      refreshUi();
      return true;
    },
    // 测试 / 平衡工具：on = true 时已学技能的等级读存档里记的数（改版前的口径，按「宝石 N 级」量数值用），false 时按游戏规则取成长下限（G.skillLvl）
    // 测试：on = true 时装备等级要求整个不算（量别的东西的老步骤给低等级角色穿高等级装备时用；见 G.lvlFree）
    lvlFree(on) {
      if (G.lvlFree === !!on) return G.lvlFree;
      G.lvlFree = !!on;
      if (G.computeStats) G.computeStats();
      return G.lvlFree;
    },
    pinGems(on) {
      if (G.gemPin === !!on) return G.gemPin; // 没变就什么都不动（测试每一步开头都调一次）
      G.gemPin = !!on;
      if (G.applyVariants) G.applyVariants();
      if (G.computeStats) G.computeStats();
      return G.gemPin;
    },
    setLevel(n) {
      const P = G.player;
      G.save.level = G.clamp(Math.floor(n) || 1, 1, G.MAX_LEVEL);
      G.save.xp = 0;
      if (G.syncGemLevels) G.syncGemLevels();
      G.computeStats();
      P.life = P.maxLife;
      P.mana = P.maxMana;
      G.persist();
      refreshUi();
      return G.save.level;
    },
    killAll() {
      let n = 0;
      for (const e of G.state.enemies.slice()) {
        if (e.dead || e.isBoss) continue;
        G.killEnemy(e);
        n++;
      }
      return n;
    },
    tpBoss() {
      const P = G.player;
      // map-big：分片的区域里这一片没有首领（出口地图）时，先去首领那一片（同一次进区的印）
      if (!G.state.boss && G.state.zone && G.state.zone.spec && G.state.zone.spec.exit) G.enterZone(G.state.zoneIdx, G.state.tier, 'resume', 'boss');
      const zone = G.state.zone;
      const bp = zone.bossPos;
      // 站在竞技场内离中心 7 的位置（zone.arena.tp：场地中心朝门；legacy 是朝起点一侧），足以唤醒首领
      let x = zone.arena.tp.x;
      let z = zone.arena.tp.z;
      if (!W.walkable(x, z, 0.6)) {
        x = bp.x;
        z = bp.z + 7;
      }
      P.x = x;
      P.z = z;
      P.cast = null;
      P.roll.t = 0;
      P.face = Math.atan2(bp.x - x, bp.z - z);
      P.drawFace = P.face;
      W.setEnt(P.ent, P.x, P.z, P.face);
      return { x, z };
    },
    // 固定之后进区用的布局种子（传 null 恢复每次随机）；返回当前固定的种子
    zoneSeed(n) {
      return W.pinZoneSeed(n);
    },
    // 异兆：在当前区域按给的种类重新放（找不到点位的跳过），返回 G.state.enc
    enc(kinds) {
      return G.rollEncounters(G.state.zone, G.state.tier, kinds || G.ENC_IDS.slice());
    },
    // 当前区域布局的摘要：种子、房间、连接、关键路径、怪群槽位、宝箱、首领场地、网格大小
    layout() {
      return W.layoutInfo();
    },
    // 在 (x, z) 放一个宝箱（缺省：玩家前方 3 m），返回它；走过去就会打开
    chest(x, z) {
      const P = G.player, zone = G.state.zone;
      if (x === undefined) {
        x = P.x + Math.sin(P.face) * 3;
        z = P.z + Math.cos(P.face) * 3;
      }
      const c = { x, z, room: W.roomAt(x, z), ang: 0, open: false };
      zone.chests.push(c);
      W.refreshChests();
      return c;
    },
    // 传送到第 i 个房间的 core 中心（core 整块可走）
    tpRoom(i) {
      const P = G.player;
      const rm = G.state.zone.rooms[i | 0];
      if (!rm) return null;
      P.x = rm.core.x;
      P.z = rm.core.z;
      P.cast = null;
      P.roll.t = 0;
      W.setEnt(P.ent, P.x, P.z, P.face);
      return { x: P.x, z: P.z, kind: rm.kind };
    },
    summary() {
      const P = G.player;
      const s = G.state;
      const save = G.save;
      const r2 = (v) => Math.round(v * 100) / 100;
      let alive = 0, awake = 0, elites = 0, nearest = null, nd = Infinity;
      for (const e of s.enemies) {
        if (e.dead) continue;
        alive++;
        if (e.awake) awake++;
        if (e.elite) elites++;
        const d = Math.hypot(e.x - P.x, e.z - P.z);
        if (d < nd) {
          nd = d;
          nearest = { type: e.type, name: e.name, x: r2(e.x), z: r2(e.z), hp: r2(e.hp), maxHp: r2(e.maxHp), dist: r2(d), isBoss: !!e.isBoss, elite: !!e.elite };
        }
      }
      const b = s.boss;
      return {
        time: r2(s.time),
        paused: !!s.paused,
        zone: s.zone ? { idx: s.zoneIdx, id: s.zone.def.id, name: s.zone.def.name, level: s.zone.level, tier: s.tier } : null,
        player: {
          x: r2(P.x), z: r2(P.z), face: r2(P.face), life: r2(P.life), maxLife: P.maxLife, mana: r2(P.mana), maxMana: P.maxMana,
          level: save.level, xp: r2(save.xp), dead: P.dead, casting: P.cast ? P.cast.id : null, rolling: P.roll.t > 0,
          comboStep: P.combo.step, chain: P.chain.n, executing: !!P.exec,
          flask: { life: r2(P.flask.life), mana: r2(P.flask.mana) }, god: P.god,
        },
        enemies: { total: s.enemies.length, alive, awake, elites, nearest },
        boss: b ? { kind: b.bossKind, name: b.name, x: r2(b.x), z: r2(b.z), hp: r2(b.hp), maxHp: r2(b.maxHp), awake: !!b.awake, dead: !!b.dead, poise: r2(b.poise), poiseMax: r2(b.poiseMax), broken: r2(b.brokenT) } : null,
        flow: { stop: r2(G.flow.stop), slow: r2(G.flow.slow), k: r2(G.flow.k) },
        stats: Object.assign({}, s.stats),
        loot: {
          count: s.loot.length,
          list: s.loot.map((l) => ({ kind: l.kind, label: l.label, x: r2(l.x), z: r2(l.z) })),
        },
        projectiles: s.projectiles.length,
        telegraphs: s.telegraphs.length,
        timers: s.timers.length,
        portal: s.portal ? { x: r2(s.portal.x), z: r2(s.portal.z), to: s.portal.to ? s.portal.to.zone + ':' + s.portal.to.area : null } : null,
        bag: save.bag.length,
        spark: save.spark || 0,
        cur: Object.assign({}, save.cur), // 旧通货：只读，留一个版本（forge-clean 去掉）
        skills: Object.assign({}, save.skills),
        supports: save.supports.slice(),
        bar: save.bar.slice(),
        weaponSkill: G.weaponSkill(),
        ranged: G.rangedWeapon(),
        basic: G.weaponBasic ? G.weaponBasic() : null, // 右键此刻的武器普攻
        rbuff: G.player.rbuff ? { id: G.player.rbuff.id, t: r2(G.player.rbuff.t) } : null,
        rstate: G.player.rstate ? { id: G.player.rstate.id, t: r2(G.player.rstate.t) } : null,
        weapon: save.equip.weapon ? G.weaponStats(G.liveWeapon()) : null,
        passives: G.passivePoints(),
      };
    },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
