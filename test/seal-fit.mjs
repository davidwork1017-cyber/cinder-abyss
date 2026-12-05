// 择印面板一屏放下、不用滚（combo-ui，2026-11-29）。用户在旋转横屏的 iPhone 上：「看不全，下面还有内容」「能下滑看到，但是不应该需要下滑」。
// sealWorst 和 sealFitProbe 都在页面里跑（page.evaluate）。

// 文字最多的那张卡所在的 区域 / sealSeq（地图页上能进的区域、seq 0..n-1；按词缀名 + 说明的字数，烈印另加「可掉」那一行）。
// 地图页开着、层级已选好时调用；选好后把 G.save.sealSeq 设成它（择印面板按 sealSeq 掷印）。
// 能进的区域 = 世界地图上这个区域的第 1 片地点在、而且没关着（.wm-node[data-key="z:0"]:not(.shut)）：调用的步骤就是点它再按「进入」。
// 一个都没找到时 len = -1、zi = seq = 0：调用的步骤要断言 len > 0（以前的选择器是老地图页的 .zone.zc，换成世界地图以后一个都对不上，
// 一直静悄悄地量第 0 区 seq 0，没再量到文字最多的那张卡）
export function sealWorst([tier, n]) {
  // 烈印卡的「可掉」一行（seal-droptext）：「可掉：」+ 这个区域首领烈印组的名字、中间「 · 」、没拾到的后面一个「未拾到」签
  const lieLen = (z) => {
    const pool = (G.RELIC_DROP && G.RELIC_DROP.seal.pool[G.ZONES[z].boss]) || [];
    return pool.length ? 3 + pool.reduce((a, id) => a + G.T(G.RELICS[id].name, 'relic').length + 3, 0) + 3 : 0;
  };
  let best = -1, zi = 0, seq = 0, zones = 0;
  for (let z = 0; z < G.ZONES.length; z++) {
    if (!G.ZONES[z] || !document.querySelector('.wm-node[data-key="' + z + ':0"]:not(.shut)')) continue;
    zones++;
    for (let s = 0; s < n; s++)
      for (const seal of G.rollSeals(z, tier, s)) {
        const len = seal.mods.reduce((a, m) => a + G.sealModName(m).length + String(G.sealModDesc(m)).replace(/<[^>]+>/g, '').length + 4, 0) + (seal.W >= G.SEAL.lieW ? lieLen(z) : 0);
        if (len > best) {
          best = len;
          zi = z;
          seq = s;
        }
      }
  }
  G.save.sealSeq = seq;
  return { zi, seq, len: best, zones };
}

// 面板的打开动画（panel-in：translateY(8px) scale(0.99)，0.16 s）走完了没有：量之前等它（机器忙时 WebKit 一秒只画几帧，动画会拖长）
// WebKit 在机器忙时会把动画停在第一帧（translateY 8 px）一秒左右，这时量到的卡片底比放好时低约 4 px（844×390 上曾报「卡片底 391 超出可见区 390」）：
// 除了没有在播的动画，还要面板的 transform / opacity 已经是终态，并且择印面板的位置连续两次轮询一样
export function panelSettled() {
  const pw = document.getElementById('panel-win');
  if (!pw || pw.getAnimations().some((a) => a.playState === 'running' || a.playState === 'pending')) return false;
  const cs = getComputedStyle(pw);
  if (cs.transform !== 'none' || cs.opacity !== '1') return false;
  const r = (pw.querySelector('.seal-pick') || pw).getBoundingClientRect(), k = [r.left, r.top, r.right, r.bottom].join(',');
  const same = window.__panelSettleK === k;
  window.__panelSettleK = k;
  return same;
}

// 同一件事，但在页面里自己等，不靠 waitForFunction 的 rAF 轮询：
// 上面那个判断要连着两帧都量到同一个位置才算停，而 waitForFunction 默认一帧轮一次；机器忙时 WebKit 一帧能到好几秒，
// 10 秒里轮不到两次，面板其实早就停好了也会报「动画没走完」（2026-12-04 在满载的整轮 webkit 里真的报过一次，单独跑这一步从来不报）。
// 这里改成等动画自己的 finished：动画真跑完才往下走，再跨一帧确认终态和位置不再变。超时时把还在播的动画和终态打出来。
export async function panelSettle(ms) {
  const limit = ms || 10000;
  const t0 = Date.now();
  const pw = document.getElementById('panel-win');
  if (!pw) return { ok: false, why: '没有 #panel-win' };
  const playing = () => pw.getAnimations().filter((a) => a.playState === 'running' || a.playState === 'pending');
  const key = () => {
    const r = (pw.querySelector('.seal-pick') || pw).getBoundingClientRect();
    return [r.left, r.top, r.right, r.bottom].join(',');
  };
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const left = () => limit - (Date.now() - t0);
  while (left() > 0) {
    const anims = playing();
    if (anims.length) {
      await Promise.race([
        Promise.all(anims.map((a) => a.finished.catch(() => {}))),
        new Promise((r) => setTimeout(r, Math.max(0, left()))),
      ]);
      if (left() <= 0) break;
    }
    const k1 = key();
    await frame();
    const cs = getComputedStyle(pw);
    if (playing().length || cs.transform !== 'none' || cs.opacity !== '1') continue;
    if (key() === k1) return { ok: true, ms: Date.now() - t0 };
  }
  const cs = getComputedStyle(pw);
  const a = pw
    .getAnimations()
    .map((x) => (x.animationName || x.transitionProperty || '?') + ':' + x.playState + '@' + Math.round(x.currentTime || 0) + 'ms');
  return { ok: false, why: '动画 [' + a.join(' ') + '] transform ' + cs.transform + ' opacity ' + cs.opacity };
}

// 打开着的择印面板：
//   - 印这一排（.sp-cards）和外层（.sp-box）都不用滚（scrollHeight ≤ clientHeight + 1）；
//   - 每张卡里每一项（词缀、加成、危险度条、烛芯、可掉）都在卡片框里，卡片整个在可见区里（面板盒子和画面高以内）；
//   - 面板里的字 ≥ 11 px，没有用省略号截掉的字（text-overflow: ellipsis 且 scrollWidth > clientWidth）
export function sealFitProbe() {
  const F = (r) => (window.G && G.rectToFrame ? G.rectToFrame(r) : r);
  const box = (e) => {
    const r = F(e.getBoundingClientRect());
    return { l: r.left, t: r.top, r: r.right, b: r.bottom };
  };
  const R = (b) => [b.l, b.t, b.r, b.b].map(Math.round).join(',');
  const bad = [];
  const sp = document.querySelector('.seal-pick');
  if (!sp) return { bad: ['择印面板没打开'], info: '' };
  const cards = sp.querySelector('.sp-cards'), boxEl = sp.querySelector('.sp-box');
  for (const [n, e] of [['印这一排', cards], ['面板', boxEl]])
    if (e.scrollHeight > e.clientHeight + 1) bad.push(n + '要滚：内容 ' + e.scrollHeight + ' > 高 ' + e.clientHeight);
  const pw = box(document.getElementById('panel-win'));
  const vh = window.G && G.viewH ? G.viewH() : innerHeight;
  const bottom = Math.min(pw.b, vh, box(sp).b);
  const info = [];
  for (const c of sp.querySelectorAll('.seal-card')) {
    const nm = c.querySelector('.sk-name').textContent;
    const cb = box(c);
    if (cb.b > bottom + 0.5) bad.push(nm + ' 卡片底 ' + Math.round(cb.b) + ' 超出可见区 ' + Math.round(bottom));
    const items = c.querySelectorAll('.sk-name, .sk-none, .sk-mod, .sk-rw, .sk-danger, .sk-frag, .sk-drop, .sk-lie');
    let last = cb.t;
    for (const it of items) {
      if (!it.getClientRects().length) continue;
      const b = box(it);
      last = Math.max(last, b.b);
      if (b.b > cb.b + 0.5 || b.r > cb.r + 0.5 || b.l < cb.l - 0.5 || b.t < cb.t - 0.5) bad.push(nm + ' 的 ' + it.className.split(' ')[0] + ' [' + R(b) + '] 伸出卡片 [' + R(cb) + ']');
    }
    if (c.scrollHeight > c.clientHeight + 1) bad.push(nm + ' 卡片里的内容比卡片高：' + c.scrollHeight + ' > ' + c.clientHeight);
    info.push(nm + ' ' + c.querySelectorAll('.sk-mod').length + ' 条 ' + Math.round(last - cb.t) + '/' + Math.round(cb.b - cb.t));
  }
  for (const e of sp.querySelectorAll('*')) {
    if (!e.getClientRects().length) continue;
    const txt = Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!txt) continue;
    const cs = getComputedStyle(e);
    if (parseFloat(cs.fontSize) < 10.95) bad.push('字号 ' + cs.fontSize + '：' + e.textContent.trim().slice(0, 10));
    if (cs.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) bad.push('被省略号截掉：' + e.textContent.trim().slice(0, 12));
  }
  return { bad, info: info.join('，') + ' · 可见区底 ' + Math.round(bottom) };
}
