// 游戏里实录一段混音（音效 + 环境音 + 音乐，走游戏自己的整条链路），给人判断平衡。
// 实时跑：新角色进灰烬荒原，探索 → 打一群怪（按住左键追着最近的怪打；不开无敌，每 250 ms 回满血，挨打也算交战，和真玩一样）→ 清场回到探索 → 传到首领那儿打 → 打死首领 → 探索。
// 录音：页面加载前把 AudioNode.connect 包一层，接到实时 AudioContext 输出的同时也接进一个 MediaStreamDestination，MediaRecorder 录 Opus。
// 用法（起 Chrome，走池）：cc-slot pool <名字> lab -- node tools/music/capture.mjs <out.webm> [--src rec|gen] [--q low|high] [--sfx 0-100] [--amb 0-100]
//   --sfx 0 --amb 0：只录音乐（量各段电平用）
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2];
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const SRC = arg('--src', 'rec'), Q = arg('--q', null), SFX = arg('--sfx', null), AMB = arg('--amb', null);
const REPO = path.resolve(new URL('../..', import.meta.url).pathname);
const { launch, GAME_URL } = await import(path.join(REPO, 'test/harness.mjs'));
const { browser, page, errors } = await launch({ width: 1280, height: 720, url: 'about:blank' });
await page.addInitScript(() => {
  const orig = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...a) {
    const r = orig.call(this, dest, ...a);
    try {
      if (typeof AudioDestinationNode !== 'undefined' && dest instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const c = this.context;
        if (!c.__cap) (c.__cap = c.createMediaStreamDestination()), (window.__capCtx = c);
        orig.call(this, c.__cap);
      }
    } catch (e) {}
    return r;
  };
});
const bad = [];
page.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
await page.goto(GAME_URL);
await page.waitForFunction(() => window.G && G.state && G.state.zone && G.player && G.player.ent && G.debug && G.music, null, { timeout: 180000 });
await page.waitForTimeout(1500);
if (await page.evaluate(() => { const e = document.getElementById('intro'); return !!e && getComputedStyle(e).display !== 'none' && e.offsetParent !== null; })) await page.keyboard.press('Enter');
await page.evaluate(({ SRC, Q, SFX, AMB }) => {
  if (SFX !== null) G.save.opts.volSfx = +SFX;
  if (AMB !== null) G.save.opts.volAmb = +AMB;
  if (SRC === 'gen') G.save.opts.musicSrc = 'gen'; else delete G.save.opts.musicSrc;
  if (Q) G.save.opts.quality = Q;
  if (G.world.setQuality && Q) G.world.setQuality(Q);
  G.audio.apply();
}, { SRC, Q, SFX, AMB });
await page.keyboard.press('Shift'); // 第一次按键建 AudioContext
await page.mouse.click(640, 120);
// 开场的卡片 / 提示没关掉时模拟不走：按 Enter、点一下，直到模拟时间在走（最多 20 秒）
for (let i = 0; i < 20; i++) {
  const a = await page.evaluate(() => G.state.time);
  await page.waitForTimeout(800);
  const b = await page.evaluate(() => G.state.time);
  if (b > a) break;
  await page.keyboard.press('Enter');
  await page.mouse.click(640, 360);
  if (i === 19) throw new Error('模拟一直没走（有卡片挡着？）');
}
const topUp = setInterval(() => page.evaluate(() => { G.player.life = G.player.maxLife; }).catch(() => {}), 250);
const t0 = Date.now();
const st = async () => page.evaluate(() => { const P = G.player, S = G.state; return { m: G.music.state(), r: G.musicRec ? G.musicRec.state() : null, q: G.world.quality(), ctx: G.audio.ctx() && G.audio.ctx().state, p: { t: +S.time.toFixed(1), life: Math.round(P.life), dead: !!P.dead, since: [+(S.time - G.combat.dealt).toFixed(1), +(S.time - G.combat.taken).toFixed(1)], near: S.enemies.filter((e) => !e.dead).map((e) => +Math.hypot(e.x - P.x, e.z - P.z).toFixed(1)).sort((a, b) => a - b).slice(0, 3) } }; });
for (;;) {
  const s = await st();
  if (SRC === 'gen' ? s.m.active && s.m.live > 0 : s.r && s.r.owns && s.r.cur === 'explore') break;
  if (Date.now() - t0 > 90000) throw new Error('音乐没起来：' + JSON.stringify(s));
  await page.waitForTimeout(500);
}
await page.evaluate(() => {
  const c = window.__capCtx;
  window.__chunks = [];
  window.__rec = new MediaRecorder(c.__cap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 });
  window.__rec.ondataavailable = (e) => e.data.size && window.__chunks.push(e.data);
  window.__rec.start(1000);
  window.__recT0 = performance.now();
});
const marks = [];
const mark = async (what) => { const s = await st(); const t = await page.evaluate(() => (performance.now() - window.__recT0) / 1000); marks.push({ t: +t.toFixed(1), what, I: s.m.intensity, cur: s.r && s.r.cur, owns: s.r && s.r.owns, zone: s.m.zone, p: s.p }); console.log(marks[marks.length - 1]); };
// 追着最近的怪打：每 250 ms 把鼠标挪到它头上（按住左键）
let fighting = false;
async function fight(sec, wantBoss) {
  fighting = true;
  const end = Date.now() + sec * 1000;
  let down = false;
  while (Date.now() < end && fighting) {
    const p = await page.evaluate((wantBoss) => {
      const P = G.player;
      P.life = P.maxLife;
      let best = null, bd = 1e9;
      for (const e of G.state.enemies) {
        if (e.dead || (wantBoss && !e.isBoss)) continue;
        const d = Math.hypot(e.x - P.x, e.z - P.z);
        if (d < bd) (bd = d), (best = e);
      }
      if (!best) return null;
      const s = G.world.project(best.x, 1, best.z);
      return { x: s.x, y: s.y, d: bd };
    }, wantBoss);
    if (p && p.d < 30) {
      await page.mouse.move(Math.max(5, Math.min(1275, p.x)), Math.max(5, Math.min(715, p.y)));
      if (!down) await page.mouse.down(), (down = true);
    } else if (down) await page.mouse.up(), (down = false);
    await page.waitForTimeout(250);
  }
  if (down) await page.mouse.up();
}
const pack = () => page.evaluate(() => {
  const P = G.player, L = G.state.zone.level;
  const types = ['husk', 'husk', 'husk', 'husk', 'spitter', 'husk', 'brute', 'husk'];
  types.forEach((t, i) => { const a = (i / types.length) * Math.PI * 2; G.spawnMob(t, P.x + Math.cos(a) * 3.5, P.z + Math.sin(a) * 3.5, L, { awake: true }); });
});
await mark('explore');
await page.waitForTimeout(14000);
await mark('pack 1');
await pack();
await fight(16);
await mark('pack 2');
await pack();
await fight(16);
await page.evaluate(() => G.debug.killAll());
await mark('cleared');
await page.waitForTimeout(16000);
await mark('to boss');
await page.evaluate(() => { G.debug.killAll(); G.debug.tpBoss(); });
await fight(24, true);
await mark('boss low');
await page.evaluate(() => { const b = G.state.boss; if (b && !b.dead) b.hp = Math.min(b.hp, 1); });
await fight(8, true);
await mark('after boss');
await page.waitForTimeout(14000);
await mark('end');
clearInterval(topUp);
const b64 = await page.evaluate(async () => {
  await new Promise((r) => { window.__rec.onstop = r; window.__rec.stop(); });
  const ab = await new Blob(window.__chunks, { type: 'audio/webm' }).arrayBuffer();
  let s = '';
  const u = new Uint8Array(ab);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
});
fs.writeFileSync(out, Buffer.from(b64, 'base64'));
const fin = await st();
fs.writeFileSync(out.replace(/\.webm$/, '.json'), JSON.stringify({ src: SRC, quality: fin.q, marks, rec: fin.r, music: fin.m, errors, bad }, null, 1));
console.log('wrote', out, 'errors', errors.length, 'bad', bad.length, 'quality', fin.q);
await browser.close();
