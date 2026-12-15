'use strict';
// 大招演出（ult-slice）：按 V 放角色技时，世界定格，镜头切到主角，印章和斜带划过画面，再拉回游戏视角。
// 只管画面：定格期间主循环不推进模拟（G.flowStep 问 G.cutin.hold()），角色技本身在 game.js 里按模拟时间结算，
// 所以「大招演出」三档（完整 / 简短 / 关）的战斗结果完全一样。所有动画都按主循环给的真实时间（frame(raw)）推进，不用 CSS 动画，
// 测试按步推进时画面和计时一致。随机数：这里一个都不取。
(function () {
  const G = window.G;
  const W = G.world;

  // 设置「大招演出」：存在 save.opts.cutin（'short' / 'off'；完整是默认，不写这个键，老存档一字不差）
  G.CUTIN_MODES = ['full', 'short', 'off'];
  G.cutinMode = function () {
    const m = G.save && G.save.opts && G.save.opts.cutin;
    return m === 'short' || m === 'off' ? m : 'full';
  };
  G.setCutinMode = function (m) {
    const o = G.save && G.save.opts;
    if (!o) return;
    if (m === 'short' || m === 'off') o.cutin = m;
    else delete o.cutin;
  };

  // 时间轴（秒，真实时间）。完整：0.1 秒内定格、调暗；镜头切到主角（低机位 3/4 侧前方，慢慢推近）；印章落下；
  // 1.35 秒起拉回游戏视角，1.8 秒放开模拟。简短：只定格 0.45 秒、印章一闪，不切镜头
  const TL = {
    // 有立绘：先是斜带 + 立绘 + 印章（底下压一层暗幕，挡住还在推近的 3D 镜头），斜带 0.86 秒起往右划走，露出 3D 主角的姿势
    fullArt: { dur: 1.8, shot: [0.08, 1.35], back: [1.35, 1.72], band: [0.06, 0.22, 0.86, 1.02], seal: [0.18, 0.36, 0.84, 1.0], cover: [0.03, 0.14, 0.86, 1.04], hud: [0, 0.12, 1.45, 1.75], grade: [0, 0.14, 1.3, 1.7] },
    full: { dur: 1.8, shot: [0.08, 1.35], back: [1.35, 1.72], band: [0.1, 0.3, 1.18, 1.4], seal: [0.3, 0.5, 1.2, 1.4], hud: [0, 0.12, 1.45, 1.75], grade: [0, 0.14, 1.3, 1.7] },
    short: { dur: 0.45, band: [0, 0.08, 0.32, 0.45], seal: [0.02, 0.12, 0.34, 0.45], hud: [0, 0.06, 0.34, 0.45], grade: [0, 0.06, 0.3, 0.45] },
  };
  G.CUTIN_TL = TL; // 测试读总长
  // 立绘（AI 2D 插画，用户的出图流程；来源记录在图旁边的 provenance.json）：职业 → 图片路径。
  // 只在完整演出里用；没载好（第一次、或载失败）就照没有立绘放，不等它
  G.CUTIN_ART = { guard: 'assets/ai/splash_ult_guard/ult-guard-04.webp', hunt: 'assets/ai/splash_ult_hunter/ult-hunter-02.webp', forge: 'assets/ai/splash_ult_forge/ult-forge-06.webp', star: 'assets/ai/splash_ult_star/ult-star-03.webp', lamp: 'assets/ai/splash_ult_lamp/ult-lamp-01.webp' };
  const artImg = {}; // 职业 → { img, ok }
  function prime(cls) {
    const src = G.CUTIN_ART[cls];
    if (!src || artImg[cls]) return;
    const a = (artImg[cls] = { img: new Image(), ok: false });
    a.img.decoding = 'async';
    a.img.src = src;
    a.img.decode().then(() => { a.ok = true; }, () => {});
  }

  const C = { on: false, mode: 'off', t: 0, cls: null, hex: '#e2705a', hx: 0, hz: 0, face: 0, el: null, parts: null, posed: false, rift: true };

  // 包络：[入开始, 入结束, 出开始, 出结束] → 0..1
  function env(t, a) {
    if (t <= a[0] || t >= a[3]) return 0;
    if (t < a[1]) return ease((t - a[0]) / (a[1] - a[0]));
    if (t > a[2]) return 1 - ease((t - a[2]) / (a[3] - a[2]));
    return 1;
  }
  const ease = (f) => f * f * (3 - 2 * f);

  function dom() {
    if (C.el) return C.el;
    const el = document.createElement('div');
    el.id = 'cutin';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML =
      '<div class="ci-grade"></div><div class="ci-cover"></div>' +
      '<div class="ci-band"><i class="ci-edge ci-e1"></i><i class="ci-edge ci-e2"></i><i class="ci-streak"></i><div class="ci-figclip"><img class="ci-fig" alt=""></div></div>' +
      '<div class="ci-seal"><div class="ci-mark"><i></i><b class="ci-cls"></b></div><div class="ci-name"></div><div class="ci-sub"></div></div>' +
      '<div class="ci-skip"></div>';
    document.body.appendChild(el);
    // 点一下 / 轻触跳过（演出放着时整层接住指针，不漏给画布当成施法）
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (C.on) G.cutin.skip();
    });
    C.el = el;
    C.parts = {
      grade: el.querySelector('.ci-grade'),
      band: el.querySelector('.ci-band'),
      cover: el.querySelector('.ci-cover'),
      fig: el.querySelector('.ci-fig'),
      seal: el.querySelector('.ci-seal'),
      cls: el.querySelector('.ci-cls'),
      name: el.querySelector('.ci-name'),
      sub: el.querySelector('.ci-sub'),
      skip: el.querySelector('.ci-skip'),
    };
    return el;
  }

  function paint() {
    const T = C.tl, p = C.parts, t = C.t;
    const b = env(t, T.band), s = env(t, T.seal), h = env(t, T.hud), g = env(t, T.grade);
    // 斜带：从左边划进来，停住，往右边划出去
    const inF = t < T.band[1] ? ease(Math.min(1, Math.max(0, (t - T.band[0]) / (T.band[1] - T.band[0])))) : 1;
    const outF = t > T.band[2] ? ease(Math.min(1, (t - T.band[2]) / (T.band[3] - T.band[2]))) : 0;
    p.band.style.transform = 'translate(-50%, -50%) rotate(-12deg) translateX(' + ((1 - inF) * -115 + outF * 115).toFixed(2) + '%)';
    p.band.style.opacity = b > 0 ? '1' : '0';
    // 印章：放大落下（1.5 → 1），停住，淡出
    const sIn = t < T.seal[1] ? ease(Math.min(1, Math.max(0, (t - T.seal[0]) / (T.seal[1] - T.seal[0])))) : 1;
    p.seal.style.opacity = s.toFixed(3);
    p.seal.style.transform = 'translate(-50%, -50%) scale(' + (1.5 - 0.5 * sIn).toFixed(3) + ')';
    p.grade.style.opacity = (g * (C.mode === 'full' ? 1 : 0.6)).toFixed(3);
    p.cover.style.opacity = T.cover ? env(t, T.cover).toFixed(3) : '0';
    document.documentElement.style.setProperty('--ci-hud', (1 - h).toFixed(3));
    p.skip.style.opacity = C.mode === 'full' ? (Math.min(1, t / 0.3) * (1 - env(t, [T.back[0], T.back[0] + 0.01, 9, 10]))).toFixed(3) : '0';
  }

  // 镜头：主角右前方的低机位（右手的刀在这一侧，看得见），看向胸口偏右一点：主角落在画面左三分之一、脸朝画面里，
  // 右边留给印章；慢慢推近一点。镜头离主角 3.6 → 3.1 米，FOV 38，头脚都在画里
  const shot = { px: 0, py: 0, pz: 0, lx: 0, ly: 0, lz: 0, fov: 38 };
  function shotAt(t) {
    return (SHOTS[C.cls] || shotGuard)(t);
  }
  function shotGuard(t) {
    shot.fov = 38;
    const T = TL.full;
    const f = Math.min(1, Math.max(0, (t - T.shot[0]) / (T.shot[1] - T.shot[0])));
    const side = 0.78 + 0.1 * f; // 从主角朝向往右手边偏的角度（弧度）
    const d = 3.6 - 0.5 * ease(f);
    const a = C.face - side;
    shot.px = C.hx + Math.sin(a) * d;
    shot.pz = C.hz + Math.cos(a) * d;
    shot.py = 0.75 + 0.1 * f;
    // 镜头的右方向（水平）：看向主角右边一点，主角就偏到画面左边
    const rx = Math.cos(a), rz = -Math.sin(a);
    shot.lx = C.hx + rx * 0.85;
    shot.lz = C.hz + rz * 0.85;
    shot.ly = 1.0;
    return shot;
  }
  // 夜猎（千影猎杀）：从主角左前方的低机位看伏低蓄势的主角（烬卫那一镜在右前方，方向相反），一边推近一边往正面绕一点；
  // 主角落在画面右边，左边留给斜带和名字。机位离地 0.65–0.75 米，不贴地（贴地会穿过脚下的光环）
  function shotHunt(t) {
    shot.fov = 40;
    const T = TL.full;
    const f = Math.min(1, Math.max(0, (t - T.shot[0]) / (T.shot[1] - T.shot[0])));
    const e = ease(f);
    const side = 0.95 - 0.2 * e; // 从主角朝向往左手边偏的角度（弧度）
    const d = 3.3 - 0.7 * e;
    const a = C.face + side;
    shot.px = C.hx + Math.sin(a) * d;
    shot.pz = C.hz + Math.cos(a) * d;
    shot.py = 0.65 + 0.1 * e;
    // 镜头的右方向（水平）：看向主角左边一点，主角就偏到画面右边
    const rx = Math.cos(a), rz = -Math.sin(a);
    shot.lx = C.hx - rx * 0.7;
    shot.lz = C.hz - rz * 0.7;
    shot.ly = 0.85;
    return shot;
  }
  // 炉匠（枪械超载）：从主角左前方的腰线高度看过去，枪口斜着朝画面左边伸过来，背后的排气管也在画里；主角落在画面右边
  function shotForge(t) {
    shot.fov = 40;
    const T = TL.full;
    const f = Math.min(1, Math.max(0, (t - T.shot[0]) / (T.shot[1] - T.shot[0])));
    const e = ease(f);
    const side = 0.85 - 0.12 * e; // 从主角朝向往左手边偏的角度（弧度）
    const d = 3.7 - 0.6 * e;
    const a = C.face + side;
    shot.px = C.hx + Math.sin(a) * d;
    shot.pz = C.hz + Math.cos(a) * d;
    shot.py = 0.9 + 0.1 * e;
    const rx = Math.cos(a), rz = -Math.sin(a);
    shot.lx = C.hx - rx * 0.75;
    shot.lz = C.hz - rz * 0.75;
    shot.ly = 1.05;
    return shot;
  }
  // 引星人（天裂坠星）：从主角左前方的低机位往上看，举起的左手和头顶那道天裂都在画面上半；主角落在画面右边，左边留给斜带。
  // 机位低（0.55 米）、看点高（1.4–1.5 米，举起的手和头顶的天裂进画），推近的同时再往上抬一点
  function shotStar(t) {
    shot.fov = 44;
    const T = TL.full;
    const f = Math.min(1, Math.max(0, (t - T.shot[0]) / (T.shot[1] - T.shot[0])));
    const e = ease(f);
    const side = 0.7 - 0.12 * e; // 从主角朝向往左手边偏的角度（弧度）
    const d = 5.0 - 0.5 * e;
    const a = C.face + side;
    shot.px = C.hx + Math.sin(a) * d;
    shot.pz = C.hz + Math.cos(a) * d;
    shot.py = 0.55 + 0.05 * e;
    const rx = Math.cos(a), rz = -Math.sin(a);
    shot.lx = C.hx - rx * 0.7;
    shot.lz = C.hz - rz * 0.7;
    shot.ly = 1.4 + 0.12 * e;
    return shot;
  }
  // 掌灯人（万灯归魂）：左前方偏低的机位往上看，举过头顶的左手和那团火在画面上方；慢慢推近一点、往侧面绕
  // （不从身后拍：她多半背靠着墙或布景，身后的机位容易钻进去）
  function shotLamp(t) {
    shot.fov = 42;
    const T = TL.full;
    const f = Math.min(1, Math.max(0, (t - T.shot[0]) / (T.shot[1] - T.shot[0])));
    const e = ease(f);
    const side = 1.0 - 0.18 * e; // 从主角朝向往左手边偏的角度（弧度）
    const d = 3.8 - 0.55 * e;
    const a = C.face + side;
    shot.px = C.hx + Math.sin(a) * d;
    shot.pz = C.hz + Math.cos(a) * d;
    shot.py = 0.7 + 0.1 * e;
    const rx = Math.cos(a), rz = -Math.sin(a);
    shot.lx = C.hx - rx * 0.7;
    shot.lz = C.hz - rz * 0.7;
    shot.ly = 1.4;
    return shot;
  }
  const SHOTS = { guard: shotGuard, hunt: shotHunt, forge: shotForge, star: shotStar, lamp: shotLamp };

  const ctl = {
    on: () => C.on,
    hold: () => C.on, // 定格：完整、简短都冻住模拟（关的时候根本不开）
    mode: () => C.mode,
    time: () => C.t,
    art: () => !!(C.el && C.el.classList.contains('art')), // 这一次放的有没有立绘（测试 / 实验用）
    prime,
    artReady: (cls) => !!(artImg[cls] && artImg[cls].ok),
    // game.js 的 startUlt 调：cls 职业，u 这次焚心断的状态（只读位置 / 朝向）
    start(cls, u) {
      const mode = G.cutinMode();
      if (mode === 'off' || C.on) return false;
      if (window.__noCutin) return false; // 测试（伤害折算这类按步推进的用例）可以整段关掉
      const P = G.player;
      dom();
      C.on = true;
      C.mode = mode;
      C.t = 0;
      C.cls = cls;
      const def = G.CLASSES[cls] || {};
      const U = G.ULT[cls] || {};
      C.hex = U.color || def.color || '#e2705a';
      C.hx = P.x;
      C.hz = P.z;
      C.face = u ? u.ang : P.face;
      const p = C.parts;
      C.el.style.setProperty('--ci-c', C.hex);
      p.cls.textContent = def.name || '';
      p.name.textContent = U.name || '';
      p.sub.textContent = G.T('角色技');
      p.skip.innerHTML = G.T('<kbd>空格</kbd>跳过');
      prime(cls);
      const a = mode === 'full' && artImg[cls] && artImg[cls].ok ? artImg[cls] : null;
      C.tl = a ? TL.fullArt : TL[mode];
      if (a && p.fig.src !== a.img.src) p.fig.src = a.img.src;
      C.el.className = 'on ci-' + mode + (a ? ' art' : '');
      document.documentElement.classList.add('cutin-on');
      C.posed = C.swept = false;
      if (mode === 'full' && W.play(P.ent, U.pose || 'ult_pose', { hold: true })) C.posed = true;
      C.rift = !(mode === 'full' && U.star && W.starCutRift); // 天裂坠星：特写里举起的左手上方一道天裂（姿势摆好后在 frame 里放）
      G.sfx('cutin');
      paint();
      return true;
    },
    frame(raw) {
      if (!C.on) return;
      C.t += raw;
      const T = C.tl;
      if (C.t >= T.dur) return end(false);
      const P = G.player;
      if (C.mode === 'full') {
        if (C.posed) W.cutinPose(P.ent, raw);
        if (!C.rift && C.t >= 0.15) {
          // 左手（handL 挂点，默认身体和 AI 主角都有）举起来以后取它的位置，天裂开在手上方 1.2 米；没有挂点时在头顶 3.1 米
          C.rift = true;
          const hs = P.ent && P.ent.rig && P.ent.rig.sockets.handL ? W.entSocket(P.ent, 'handL') : null;
          if (hs) W.starCutRift(hs.x, hs.z, hs.y + 1.2);
          else W.starCutRift(P.x, P.z);
        }
        const k = env(C.t, T.grade);
        if (!C.swept) {
          // 整段特写要走的机位先告诉画面：会挡住主角的敌人 / 摆件从第一帧就藏好，放完再放回（只算这一次）
          C.swept = true;
          W.cutinPath([T.shot[0], (T.shot[0] + T.back[0]) / 2, T.back[0]].map((t) => Object.assign({}, shotAt(t))));
        }
        if (C.t < T.back[0]) {
          const s = shotAt(C.t);
          W.cutinCam(s.px, s.py, s.pz, s.lx, s.ly, s.lz, s.fov);
          W.cutinLight(k, C.hex, C.hx, C.hz, s.px, s.pz);
        } else {
          const s = shotAt(T.back[0]);
          const f = Math.min(1, (C.t - T.back[0]) / (T.back[1] - T.back[0]));
          W.cutinBlend(s.px, s.py, s.pz, s.lx, s.ly, s.lz, s.fov, f);
          W.cutinLight(k, C.hex, C.hx, C.hz, s.px, s.pz);
        }
      }
      paint();
    },
    skip() {
      if (C.on) end(false);
    },
    abort() {
      if (C.on) end(true);
    },
  };

  function end(aborted) {
    C.on = false;
    W.cutinEnd();
    document.documentElement.classList.remove('cutin-on');
    document.documentElement.style.removeProperty('--ci-hud');
    if (C.el) C.el.className = '';
    const P = G.player;
    // 定格前已经开始的冲斩动作接着播（模拟里焚心断才刚开始）
    const U = G.ULT[C.cls] || {};
    if (C.posed && U.star) {
      if (!aborted) W.play(P.ent, 'ult_star_cast', { dur: 0.45, contact: 0.2, fade: 0.06 }); // 天裂坠星：举着的手往下一挥，星落下来
    } else if (C.posed && !aborted && P.ult) {
      if (U.hops) W.play(P.ent, 'ult_hunt_rise', { dur: 0.3, contact: Math.max(0.05, U.t.lead - P.ult.t), fade: 0.05 }); // 千影：从伏低蹬起来，接第一闪
      else if (U.lamp) W.play(P.ent, 'ult_lamp', { dur: Math.max(0.2, U.t.cast + 0.15 - P.ult.t), contact: 0.05, fade: 0.05 }); // 万灯归魂：举灯的那一下接着放完
      else W.play(P.ent, 'ult_dash', { dur: 0.5, contact: Math.max(0.05, (U.t || { dash: 0.28 }).dash - P.ult.t), fade: 0.05 });
    }
    else if (C.posed && U.over) W.stop(P.ent, 0.15); // 枪械超载：没有后续动作，直接放开姿势接着开火
    C.posed = false;
  }

  G.cutin = ctl;
})();
