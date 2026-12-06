/* music-rec.js — 烬渊 录制音乐（AI 生成的循环，assets/music/），接在 G.music 上。
 * 第一块（CinderMusicRec）是纯函数，测试和工具页也用；第二块是游戏里的接线，只在 window.G 和 G.music 都在时生效。
 *
 * 和 score.js 同样的规矩：只读游戏状态、不写；不碰 Math.random；加载是异步的、快慢不定，所以模拟里什么都不能依赖它。
 *
 *   资源：assets/music/manifest.json 列出每首的文件名、节拍、循环点（48 kHz 帧）、电平和对齐指纹（tools/music/build.mjs 生成）。
 *     文件布局：[循环最后 0.25 s] + 循环 + [循环开头 0.5 s]，loopStart / loopEnd 指向中间那段；编解码器在头尾多出或少掉的采样落在循环外。
 *     格式：能放 Ogg Opus 就用 .ogg，否则 .m4a（老 iOS）；网址 ?musicfmt=ogg|m4a 强制一种（测试用）。
 *     解码后用指纹对齐一次（AAC 在不同解码器里头部裁剪不一样，实测这台 WebKit 比 Chrome 少 768 帧）。
 *   内存：高画质按 AudioContext 的采样率解码（48 kHz 立体声 float = 23 MB / 分钟）；中 / 低用 32 kHz 的 OfflineAudioContext 解码（15 MB / 分钟），
 *     播放时由源节点重采样。只留当前区的；首领曲等首领醒了、离得近才载，首领死了、换区就丢。
 *   同步（lockstep）：一区的探索 / 战斗 / 首领三首同调，战斗 / 首领的节拍正好是探索的 2 倍、长度是一半，从同一个 t0 一起放，
 *     换强度只是在下一拍（往下换在下一小节）挪增益：进来的 1 拍内升上去，出去的 1 拍内降下来。
 *   回退：这一区的探索曲还没载好、载不了、或者没有这一区的文件，就照旧放生成音乐（score.js）；载好后录制音乐 2 秒淡入，
 *     生成音乐那一路由 G.music 关掉（setParts，0.5 秒淡出）。环境音一直是生成的。
 *   设置：save.opts.musicSrc = 'gen' 时完全不用录制音乐（设置 → 声音 → 音乐来源）；没有这个键 = 录制。
 *   短音乐：打死首领 → 音乐 0.5 秒降下去，放 sting_bosskill，结束 2 秒后在小节线上回到探索；玩家倒下 → 1.5 秒淡出、放 sting_death，复活后回到探索。
 *     哪一区换别的短音乐写在清单里（zones.<区>.stings，比如坠星裂谷、余烛殿打死首领放 victory），短音乐要用到才载。
 *   区：音乐按大区（ash / frost / storm / abyss / rift / crown）分套，regionOf(区域 id) 把游戏里的区域换成大区；同一大区里的各块地方共用一套。
 *   缺槽位：清单里 zones.<区>.alias 写明用同区哪一首顶上（比如 boss → fight，同调同步，接着放战斗曲；2026-12-03 起六个大区都齐了，清单里没有 alias）；
 *     没写 alias 又缺的，按 首领 → 战斗 → 探索 往下退。补上缺的那首时，清单里加上它、删掉 alias 就行。
 *   标题画面 / 开场故事：放清单里的 title（只有一首探索曲）。等标题画面能点了（#title.ready）、有过一次按键（AudioContext 建好）才拉，
 *     不等区域素材、不占开机时的首屏和图标预热；进游戏时 2 秒淡出，换成这一区的。
 */
(function (root) {
  'use strict';
  const SR0 = 48000; // manifest 里的帧都按 48 kHz
  function i8(b64) {
    const s = root.atob(b64), q = new Int8Array(s.length);
    for (let i = 0; i < s.length; i++) q[i] = (s.charCodeAt(i) << 24) >> 24;
    return q;
  }
  // 对齐：x = 解码出来的单声道（采样率 rate），指纹 = 48 kHz 下 at48 起 N 帧的一阶差分（int8）。在 ±R48 里找归一化相关最大的偏移；
  // 和 0 偏移只差 0.002 以内时取 0（Opus 在各浏览器里是精确的，别被相邻的次峰拉偏）。和 tools/music/build.mjs 的 alignOffset 同一种算法。
  // 返回 { off（rate 下的帧）, off48, corr }
  function align(x, refB64, at48, rate, R48) {
    const q0 = i8(refB64), k = rate / SR0;
    let q = q0;
    if (k !== 1) {
      const n = Math.floor(q0.length * k);
      q = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = i / k, j = Math.floor(p), t = p - j;
        q[i] = q0[j] * (1 - t) + (q0[Math.min(q0.length - 1, j + 1)] || 0) * t;
      }
    }
    const at = Math.round(at48 * k), R = Math.ceil((R48 || 2048) * k);
    let qq = 0;
    for (let i = 0; i < q.length; i++) qq += q[i] * q[i];
    const corrAt = (d) => {
      const s = at + d;
      if (s < 1 || s + q.length > x.length) return -2;
      let xy = 0, xx = 0;
      for (let i = 0; i < q.length; i++) {
        const v = x[s + i] - x[s + i - 1];
        xy += v * q[i];
        xx += v * v;
      }
      return xy / Math.sqrt(xx * qq + 1e-20);
    };
    let best = -2, bo = 0;
    for (let d = -R; d <= R; d++) {
      const c = corrAt(d);
      if (c > best) (best = c), (bo = d);
    }
    const c0 = corrAt(0);
    if (bo !== 0 && c0 >= best - 0.002) (bo = 0), (best = c0);
    return { off: bo, off48: bo / k, corr: best };
  }
  // 解码出来的 AudioBuffer 的一段单声道（只取对齐要用的那一截，省内存）
  function monoSlice(buf, a, b) {
    a = Math.max(0, a | 0);
    b = Math.min(buf.length, b | 0);
    const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
    const m = new Float32Array(Math.max(0, b - a));
    for (let i = a; i < b; i++) m[i - a] = 0.5 * (L[i] + R[i]);
    return { m, a };
  }
  // 一首解码好的循环：对齐，算出这个 buffer 里的循环点（秒）
  function place(buf, meta) {
    const rate = buf.sampleRate, k = rate / SR0;
    const expect = Math.round(meta.frames * k);
    const out = { rate, len: buf.length, dFrames: buf.length - expect, off: 0, corr: null };
    if (meta.ref && Math.abs(out.dFrames) > 2) {
      const R48 = 2048, a = Math.floor((meta.refAt - R48 - 4) * k), b = Math.ceil((meta.refAt + meta.ref.length + R48 + 4) * k) + 8;
      const s = monoSlice(buf, a, b);
      const r = align(s.m, meta.ref, meta.refAt - a / k, rate, R48);
      out.off = r.off;
      out.corr = +r.corr.toFixed(4);
    }
    out.loopStart = (meta.loopStart * k + out.off) / rate;
    out.loopEnd = (meta.loopEnd * k + out.off) / rate;
    out.start = (0 + out.off) / rate; // 短音乐从这里开始放
    return out;
  }
  root.CinderMusicRec = { SR0, i8, align, monoSlice, place };
})(typeof window !== 'undefined' ? window : globalThis);

// ---------------------------------------------------------------- 游戏接线
(function () {
  const G = typeof window !== 'undefined' ? window.G : null;
  if (!G || !G.audio || !window.CinderMusicRec) return;
  const CR = window.CinderMusicRec;
  const q = (typeof location !== 'undefined' && location.search) || '';
  const fmtQ = /[?&]musicfmt=(ogg|m4a)\b/.exec(q);
  let BASE = 'assets/music/'; // 测试可以改（G.musicRec.debug({ base })），验证文件拉不到时退回生成音乐
  const LITE_SR = 32000;
  const BOSS_NEAR = 45; // 米：首领醒着且在这个距离内就开始载首领曲
  const GATE_DELAY = 1000; // ms：区域素材都到、图标预热完之后再等这么久才开始拉音乐文件
  const IN_FADE = 2.0, ZONE_FADE = 2.0;
  const TITLE_DELAY = 500; // ms：标题画面能点了以后再等这么久
  // 游戏里的区域 id → 音乐的大区 id。现在区域就是大区；地图改成「大区 → 几块地方」以后在这里换成查表（只此一处）
  function regionOf(zoneId) {
    return zoneId;
  }

  const R = {
    ctx: null, out: null, man: null, manP: null, manErr: null, fmt: null, Z: null, old: [], lite: null,
    want: 0, cur: null, holdUntil: 0, dead: false, err: null, loads: 0, decodeMs: [], switches: [], stings: 0, owns: false,
  };
  const now = () => R.ctx.currentTime;
  const src = () => (G.save && G.save.opts && G.save.opts.musicSrc === 'gen' ? 'gen' : 'rec');
  function pickFmt() {
    if (fmtQ) return fmtQ[1];
    try {
      const a = document.createElement('audio');
      return a.canPlayType && a.canPlayType('audio/ogg; codecs=opus') ? 'ogg' : 'm4a';
    } catch (e) {
      return 'm4a';
    }
  }
  function note(e) {
    const m = String((e && e.message) || e);
    if (!R.err) R.err = m; // 只记第一条，不重试
    return m;
  }
  function manifest() {
    if (R.man || R.manErr) return R.man;
    if (!R.manP && typeof fetch === 'function') {
      R.manP = fetch(BASE + 'manifest.json')
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('manifest HTTP ' + r.status))))
        .then((j) => (R.man = j))
        .catch((e) => (R.manErr = note(e)));
    }
    return null;
  }
  // 区域就绪的门：素材包都到了、开机图标预热完了（不和区域加载、预热抢主线程和网络），再等 GATE_DELAY
  let gateAt = 0;
  // 标题画面的门：标题画面能点了（或者在放开场故事），再等 TITLE_DELAY；不看区域素材和图标预热
  function titleGateOpen() {
    const T = typeof document !== 'undefined' && document.getElementById('title');
    const ok = (G.ui && G.ui.storyOn && G.ui.storyOn()) || (T && T.classList.contains('ready'));
    const t = performance.now();
    if (!ok) return (gateAt = 0), false;
    if (!gateAt) gateAt = t + TITLE_DELAY;
    return t >= gateAt;
  }
  function gateOpen() {
    const W = G.world;
    const busy = (W && W.assetsPending && W.assetsPending()) || (G.icons && G.icons.ready && !G.icons.ready());
    const t = performance.now();
    if (busy) return (gateAt = 0), false;
    if (!gateAt) gateAt = t + GATE_DELAY;
    return t >= gateAt;
  }
  function decode(ab) {
    // 中 / 低：32 kHz 解码省三分之一内存；老 Safari 只有回调式的 decodeAudioData
    let c = R.ctx;
    if (R.lite) {
      try {
        const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        c = new OAC(2, 1, LITE_SR);
      } catch (e) {
        c = R.ctx;
      }
    }
    return new Promise((res, rej) => {
      const p = c.decodeAudioData(ab, res, rej);
      if (p && p.then) p.then(res, rej);
    });
  }
  function load(tr, fmt) {
    tr.state = 'loading';
    const t0 = performance.now();
    R.loads++;
    return fetch(BASE + tr.meta.file + '.' + fmt)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(tr.meta.file + '.' + fmt + ' HTTP ' + r.status))))
      .then(decode)
      .then((buf) => {
        if (tr.dropped) return;
        tr.buf = buf;
        tr.pos = CR.place(buf, tr.meta);
        tr.fmt = fmt;
        tr.state = 'ready';
        R.decodeMs.push(Math.round(performance.now() - t0));
      })
      .catch((e) => {
        if (tr.dropped) return;
        if (fmt === 'ogg' && !fmtQ) return load(tr, 'm4a'); // Opus 解不了（老设备说能放、实际不行）：换 AAC 再试一次
        tr.state = 'err';
        tr.err = note(e);
      });
  }
  function track(name) {
    const meta = R.man && R.man.tracks && R.man.tracks[name];
    return meta ? { name, meta, state: 'idle', buf: null, pos: null, src: null, g: null, lvl: Math.pow(10, (meta.gainDb || 0) / 20) } : null;
  }
  function newZone(id) {
    const zm = R.man.zones && R.man.zones[id];
    if (!zm) return { id, none: true };
    const Z = { id, t0: 0, playing: false, tr: {}, alias: zm.alias || {}, stings: zm.stings || {} };
    for (const k of ['explore', 'fight', 'boss']) if (zm[k]) Z.tr[k] = track(zm[k]);
    return Z;
  }
  function stopTrack(tr, at) {
    if (!tr || !tr.src) return;
    try {
      tr.src.stop(at);
    } catch (e) {
      /* 已经停了 */
    }
    const s = tr.src, g = tr.g;
    tr.src = null;
    setTimeout(() => {
      try {
        s.disconnect();
        g.disconnect();
      } catch (e) {}
    }, Math.max(0, (at - now()) * 1000) + 200);
  }
  function dropZone(Z, fade) {
    if (!Z || Z.none) return;
    const t = now();
    for (const k in Z.tr) {
      const tr = Z.tr[k];
      if (!tr) continue;
      tr.dropped = true;
      if (tr.g) (tr.g.gain.cancelScheduledValues(t), tr.g.gain.setValueAtTime(tr.g.gain.value, t), tr.g.gain.linearRampToValueAtTime(0, t + fade));
      stopTrack(tr, t + fade + 0.05);
      tr.buf = null; // 引用放掉，GC 收走解码数据
    }
    Z.playing = false;
  }
  const loopLen = (tr) => tr.pos.loopEnd - tr.pos.loopStart;
  // 把一首接进同步：t0 时从 loopStart 开始；晚加入的按 (t − t0) mod 循环长度 接上
  function startTrack(Z, tr, t, gain) {
    const s = R.ctx.createBufferSource();
    s.buffer = tr.buf;
    s.loop = true;
    s.loopStart = tr.pos.loopStart;
    s.loopEnd = tr.pos.loopEnd;
    const g = R.ctx.createGain();
    g.gain.value = gain;
    s.connect(g);
    g.connect(R.out);
    const L = loopLen(tr);
    const ph = (((t - Z.t0) % L) + L) % L;
    s.start(t, tr.pos.loopStart + ph);
    tr.src = s;
    tr.g = g;
  }
  // 强度 → 用哪一首：先要这一档的，没有就看清单里的 alias，再按 首领 → 战斗 → 探索 往下退（没载好的也往下退）。R.via 记下为什么
  function pick(Z, I) {
    const ok = (k) => Z.tr[k] && Z.tr[k].state === 'ready';
    const want = I >= 2 ? 'boss' : I >= 1 ? 'fight' : 'explore';
    const a = Z.alias[want];
    if (ok(want)) return (R.via = want), want;
    if (a && ok(a)) return (R.via = want + '→' + a + ' (alias)'), a;
    for (const k of want === 'boss' ? ['fight', 'explore'] : ['explore']) if (ok(k)) return (R.via = want + '→' + k + (Z.tr[want] ? ' (not loaded)' : ' (missing)')), k;
    return (R.via = 'explore'), 'explore';
  }
  // 下一个拍点 / 小节线（按探索曲的网格；战斗 / 首领的拍正好是它的一半，所以也落在它们的拍上）
  function nextGrid(Z, t, bars) {
    const m = Z.tr.explore.meta, beat = 60 / m.bpm, step = bars ? beat * m.beatsPerBar : beat;
    return Z.t0 + Math.ceil((t - Z.t0) / step - 1e-6) * step;
  }
  function rampTo(tr, v, a, b) {
    const p = tr.g.gain;
    p.cancelScheduledValues(a);
    p.setValueAtTime(p.value, a); // 从当前值起（中途改主意也不跳）
    p.linearRampToValueAtTime(v, b);
  }
  // 换到 k：进来的 1 拍内升到电平，其余 1 拍内降到 0
  function switchTo(Z, k, down, why) {
    const t = now() + 0.05;
    const at = nextGrid(Z, t, down);
    const beat = 60 / Z.tr.explore.meta.bpm;
    for (const n in Z.tr) {
      const tr = Z.tr[n];
      if (!tr || !tr.g) continue;
      rampTo(tr, n === k ? tr.lvl : 0, at, at + beat);
    }
    R.cur = k;
    R.switches.push({ at: +at.toFixed(3), to: k, why, beatPhase: +(((at - Z.t0) / beat) % 1).toFixed(4) });
    if (R.switches.length > 40) R.switches.shift();
  }
  function silenceAll(Z, fade) {
    const t = now();
    for (const n in Z.tr) {
      const tr = Z.tr[n];
      if (tr && tr.g) rampTo(tr, 0, t, t + fade);
    }
    R.cur = null;
  }
  // 这一区的这个短音乐用清单里哪一首（zones.<区>.stings 可以换）
  const stingOf = (Z, name) => (Z && Z.stings[name]) || name;
  function sting(name) {
    const S = R.stingBuf && R.stingBuf[name];
    R.lastSting = name;
    if (!S || S.state !== 'ready') return 0;
    const s = R.ctx.createBufferSource(), g = R.ctx.createGain();
    s.buffer = S.buf;
    g.gain.value = S.lvl;
    s.connect(g);
    g.connect(R.out);
    const t = now() + 0.3;
    s.start(t, S.pos.start);
    R.stings++;
    s.onended = () => {
      try {
        s.disconnect();
        g.disconnect();
      } catch (e) {}
    };
    return t + (S.buf.duration - S.pos.start);
  }
  // 这一区要用的短音乐（打死首领、倒下）没载过就载；载过的留着（几秒长，不大）
  function loadStings(Z) {
    if (!R.man || !R.man.stings) return;
    R.stingBuf = R.stingBuf || {};
    for (const k of [stingOf(Z, 'bosskill'), stingOf(Z, 'death')]) {
      if (R.stingBuf[k] || !R.man.stings[k]) continue;
      const tr = track(R.man.stings[k]);
      if (tr) (R.stingBuf[k] = tr), load(tr, R.fmt);
    }
  }
  function bossNear() {
    const b = G.state && G.state.boss, P = G.player;
    if (!b || b.dead || !(b.hp > 0) || !b.awake || !P) return false;
    const dx = b.x - P.x, dz = b.z - P.z;
    return dx * dx + dz * dz < BOSS_NEAR * BOSS_NEAR;
  }

  // 每 200 ms 由 G.music 的 step() 调一次（只在 G.music 活着时）。返回 true = 这一刻由录制音乐出声，生成音乐那一路关掉
  // info: { id（区域）, I（强度）, menu（标题 / 开场故事）, musicOn（音乐音量 > 0）, lite, ev（'bosskill' 或 null） }
  function step(info) {
    if (!R.ctx) return false;
    if (src() !== 'rec' || !info.musicOn || (!info.id && !info.menu)) {
      if (R.Z) dropZone(R.Z, 0.5), (R.Z = null);
      return (R.owns = false);
    }
    const title = !!info.menu;
    const id = title ? 'title' : regionOf(info.id);
    if (title) info = Object.assign({}, info, { I: 0, ev: null });
    if (!R.fmt) R.fmt = pickFmt();
    if (!manifest()) {
      if (R.Z) dropZone(R.Z, 0.5), (R.Z = null); // 清单拉不到（或换了资源目录还没拉到）：不留在响的旧源
      return (R.owns = false);
    }
    if (R.lite !== info.lite) {
      // 换了画质档：按新的采样率重新解码（旧的 2 秒淡出）
      if (R.Z) dropZone(R.Z, ZONE_FADE), (R.Z = null);
      R.lite = info.lite;
    }
    if (!R.Z || R.Z.id !== id) {
      if (R.Z) dropZone(R.Z, ZONE_FADE);
      R.Z = newZone(id);
      R.cur = null;
      R.holdUntil = 0;
      gateAt = 0;
    }
    const Z = R.Z;
    if (Z.none) return (R.owns = false);
    // 载：门开了先载探索，再载战斗；首领曲在首领醒着、离得近（或已经在打首领）时载；短音乐跟着第一区
    if (title ? titleGateOpen() : gateOpen()) {
      const ex = Z.tr.explore;
      if (ex && ex.state === 'idle') load(ex, R.fmt);
      else if (ex && ex.state === 'ready' && !title) {
        if (Z.tr.fight && Z.tr.fight.state === 'idle') load(Z.tr.fight, R.fmt);
        if (Z.tr.boss && Z.tr.boss.state === 'idle' && (info.I >= 2 || bossNear())) load(Z.tr.boss, R.fmt);
        loadStings(Z);
      }
    }
    const ex = Z.tr.explore;
    if (!ex || ex.state === 'err') return (R.owns = false);
    if (ex.state !== 'ready') return (R.owns = false);
    const t = now();
    if (!Z.playing) {
      // 开始：所有载好的一起从 t0 起；探索 2 秒淡入
      Z.t0 = t + 0.15;
      Z.playing = true;
      for (const k in Z.tr) {
        const tr = Z.tr[k];
        if (tr && tr.state === 'ready') startTrack(Z, tr, Z.t0, 0);
      }
      R.cur = null;
    }
    // 后载好的加入同步（音量 0）
    for (const k in Z.tr) {
      const tr = Z.tr[k];
      if (tr && tr.state === 'ready' && !tr.src) startTrack(Z, tr, t + 0.1, 0);
    }
    // 首领曲用完就丢（首领死了 / 不在了），下次醒了再载
    const bt = Z.tr.boss;
    if (bt && bt.state === 'ready' && R.cur !== 'boss' && info.I < 2 && !bossNear() && (!G.state.boss || G.state.boss.dead)) {
      stopTrack(bt, t + 0.1);
      bt.buf = null;
      bt.pos = null;
      bt.state = 'idle';
    }
    // 事件：打死首领 / 倒下 / 复活
    const dead = !title && !!(G.player && G.player.dead);
    if (info.ev === 'bosskill') {
      silenceAll(Z, 0.5);
      const end = sting(stingOf(Z, 'bosskill'));
      R.holdUntil = Math.max(t + 1, end + 2);
    }
    if (dead && !R.dead) {
      silenceAll(Z, 1.5);
      sting(stingOf(Z, 'death'));
      R.holdUntil = Infinity;
    }
    if (!dead && R.dead) R.holdUntil = t; // 复活：马上回到探索（下一小节）
    R.dead = dead;
    if (t < R.holdUntil) return (R.owns = true);
    // 强度
    const k = pick(Z, info.I);
    if (R.cur === null) {
      // 刚开始 / 刚从短音乐回来：第一次用 2 秒淡入，之后在小节线上 1 拍升上来
      if (!Z.started) {
        const tr = Z.tr[k];
        rampTo(tr, tr.lvl, Z.t0, Z.t0 + IN_FADE);
        R.cur = k;
        Z.started = true;
        R.switches.push({ at: +Z.t0.toFixed(3), to: k, why: 'start', beatPhase: 0 });
      } else switchTo(Z, k, true, 'back');
    } else if (k !== R.cur) {
      const rank = { explore: 0, fight: 1, boss: 2 };
      switchTo(Z, k, rank[k] < rank[R.cur], 'I' + info.I);
    }
    return (R.owns = true);
  }
  function pause() {
    if (!R.Z || R.Z.none) return;
    const Z = R.Z, t = R.ctx ? now() : 0;
    for (const k in Z.tr) if (Z.tr[k]) stopTrack(Z.tr[k], t);
    Z.playing = false;
    Z.started = false;
    R.cur = null;
  }

  G.musicRec = {
    // G.music（score.js）调：AudioContext 建好时接上输出
    init(ctx, out) {
      // 又调一次（G.audio 重建了 context，webkit-crash）：旧 context 上的源先停掉，这一区从新的 t0 接上（解码好的缓冲照用）
      if (R.ctx && R.ctx !== ctx) pause();
      R.ctx = ctx;
      R.out = ctx.createGain();
      R.out.connect(out);
    },
    step,
    pause, // AudioContext 停 / 标签页切到后台 / 静音：停掉所有源（解码数据留着），恢复时从新的 t0 接上
    owns: () => R.owns,
    regionOf,
    // 测试用：base 换资源目录；strip 从已载的清单里拿掉某区的一个槽位和它的 alias（验证缺槽位时往下退）。都要等下一次换区才生效
    debug(o) {
      if (o && typeof o.base === 'string') (BASE = o.base), (R.man = null), (R.manP = null), (R.manErr = null), (R.err = null), (R.stingBuf = null);
      if (o && o.strip && R.man && R.man.zones[o.strip.zone]) {
        const zm = R.man.zones[o.strip.zone];
        delete zm[o.strip.slot];
        if (zm.alias) delete zm.alias[o.strip.slot];
      }
      return { base: BASE };
    },
    state() {
      const Z = R.Z, tr = {};
      if (Z && Z.tr)
        for (const k in Z.tr) {
          const x = Z.tr[k];
          if (x) tr[k] = { name: x.name, state: x.state, fmt: x.fmt || null, rate: x.buf ? x.buf.sampleRate : null, len: x.buf ? x.buf.length : null, pos: x.pos, playing: !!x.src, gain: x.g ? +x.g.gain.value.toFixed(4) : null, err: x.err || null };
        }
      const st = {};
      let bytes = 0;
      const sz = (b) => (b ? b.length * b.numberOfChannels * 4 : 0);
      if (Z && Z.tr) for (const k in Z.tr) if (Z.tr[k]) bytes += sz(Z.tr[k].buf);
      for (const k in R.stingBuf || {}) (st[k] = { state: R.stingBuf[k].state, pos: R.stingBuf[k].pos }), (bytes += sz(R.stingBuf[k].buf));
      return {
        src: src(), fmt: R.fmt, lite: R.lite, manifest: !!R.man, zone: Z ? Z.id : null, none: !!(Z && Z.none), playing: !!(Z && Z.playing), owns: R.owns,
        cur: R.cur, via: R.via || null, alias: Z && Z.alias ? Object.assign({}, Z.alias) : null, t0: Z ? Z.t0 : null, tracks: tr, stings: st, stingCount: R.stings, lastSting: R.lastSting || null,
        decodedMB: +(bytes / 1048576).toFixed(1), err: R.err, loads: R.loads, decodeMs: R.decodeMs.slice(), switches: R.switches.slice(),
      };
    },
  };
})();
