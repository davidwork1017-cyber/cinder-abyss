// 浏览器里验证 build.mjs 的输出：Chrome 和 WebKit 各自解码 .ogg / .m4a（48 kHz 和 32 kHz 两种，32 kHz = 中 / 低画质），
// 用 js/music-rec.js 的 align / place 对齐，渲染 3 个循环（AudioBufferSourceNode.loop，和游戏里一样），
// 量接缝（相邻采样差、10 ms 高频能量，对比循环内部）和解码结果与母带的相关。
// 用法（起浏览器，走池）：cc-slot pool <名字> lab -- node tools/music/check.mjs <buildDir> <out.json> [chrome|webkit|both] [id...]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium, webkit } from 'playwright-core';
import { decode, mono } from './lib.mjs';

const [dir, outFile, which = 'both', ...only] = process.argv.slice(2);
const REPO = path.resolve(new URL('../..', import.meta.url).pathname);
const ids = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('check') && (!only.length || only.some((o) => f.startsWith(o)))).map((f) => f.replace('.json', '')).sort();
// 母带的参考：循环区（短音乐是整段）单声道每 8 个采样取一个
for (const id of ids) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, id + '.json')));
  const rf = path.join(dir, id + '.ref.f32');
  if (fs.existsSync(rf)) continue;
  const m = mono(decode(path.join(dir, id + '.wav')));
  const a = meta.loopEnd ? meta.loopStart : 0, b = meta.loopEnd || m.length;
  const r = new Float32Array(Math.floor((b - a) / 8));
  for (let i = 0; i < r.length; i++) r[i] = m[a + i * 8];
  fs.writeFileSync(rf, Buffer.from(r.buffer));
}
const PAGE = `<!doctype html><meta charset="utf-8"><title>music check</title><script src="/js/music-rec.js"></script><body>check</body>`;
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  let f = null;
  if (u === '/' || u === '/check.html') return res.writeHead(200, { 'content-type': 'text/html' }), res.end(PAGE);
  if (u.startsWith('/js/')) f = path.join(REPO, u);
  if (u.startsWith('/m/')) f = path.join(dir, u.slice(3));
  if (!f || !fs.existsSync(f)) return res.writeHead(404), res.end();
  res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + srv.address().port + '/check.html';

async function inPage(meta, id) {
  const pct = (a, p) => { const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
  const CR = window.CinderMusicRec;
  const ref = new Float32Array(await (await fetch('/m/' + id + '.ref.f32')).arrayBuffer());
  const out = {};
  for (const ext of ['ogg', 'm4a']) {
    const ab = await (await fetch('/m/' + id + '.' + ext)).arrayBuffer();
    for (const sr of [48000, 32000]) {
      const key = ext + '@' + sr / 1000;
      try {
        const buf = await new OfflineAudioContext(2, 1, sr).decodeAudioData(ab.slice(0));
        const k = sr / 48000;
        const pos = CR.place(buf, meta);
        // 不管长度对不对都强制对齐一次，看偏移
        const R48 = 2048, a = Math.floor((meta.refAt - R48 - 4) * k), b = Math.ceil((meta.refAt + 2048 + R48 + 4) * k) + 8;
        const s = CR.monoSlice(buf, a, b);
        const al = CR.align(s.m, meta.ref, meta.refAt - a / k, sr, R48);
        const r = { len: buf.length, dFrames: pos.dFrames, placeOff: pos.off, alignOff: al.off, alignCorr: +al.corr.toFixed(4) };
        // 和母带相关（48 kHz 解码才比；按 align 的偏移）
        if (sr === 48000) {
          const L = buf.getChannelData(0), Rr = buf.getChannelData(1), s0 = (meta.loopEnd ? meta.loopStart : 0) + al.off;
          let xy = 0, xx = 0, yy = 0;
          for (let i = 0; i < ref.length; i++) { const x = 0.5 * (L[s0 + i * 8] + Rr[s0 + i * 8]) || 0, y = ref[i]; xy += x * y; xx += x * x; yy += y * y; }
          r.masterCorr = +(xy / Math.sqrt(xx * yy)).toFixed(4);
        }
        if (meta.loopEnd) {
          // 用 place 的结果（游戏里就是这么用的）渲染 3 个循环，48 kHz
          const Ls = pos.loopEnd - pos.loopStart, n = Math.round(3 * Ls * 48000);
          const oc = new OfflineAudioContext(2, n, 48000);
          const src = oc.createBufferSource();
          src.buffer = buf; src.loop = true; src.loopStart = pos.loopStart; src.loopEnd = pos.loopEnd;
          src.connect(oc.destination);
          src.start(0, pos.loopStart);
          const ren = await oc.startRendering();
          const c0 = ren.getChannelData(0), c1 = ren.getChannelData(1);
          const st = new Float32Array(n);
          for (let i = 1; i < n; i++) st[i] = Math.max(Math.abs(c0[i] - c0[i - 1]), Math.abs(c1[i] - c1[i - 1]));
          const Lf = Math.round(Ls * 48000), seams = [Lf, 2 * Lf];
          const body = pct(st.subarray(8, Lf - 8), 99.9);
          let seam = 0;
          for (const p of seams) for (let i = p - 3; i <= p + 3; i++) seam = Math.max(seam, st[i]);
          const w = 480, hfB = [];
          let hfS = 0;
          for (let s = 2; s + w <= n; s += w / 2) {
            let e = 0;
            for (let i = s; i < s + w; i++) { const d0 = c0[i] - 2 * c0[i - 1] + c0[i - 2], d1 = c1[i] - 2 * c1[i - 1] + c1[i - 2]; e += d0 * d0 + d1 * d1; }
            const cross = seams.some((p) => s <= p && s + w > p);
            if (cross) hfS = Math.max(hfS, e); else if (s + w < Lf) hfB.push(e);
          }
          r.seamStep = +seam.toFixed(4); r.bodyStep = +body.toFixed(4); r.seamHf = +(hfS / pct(hfB, 99)).toFixed(2);
          // 48 kHz 解码：渲染结果应该和解码数据逐采样一致（循环点是整数帧）
          if (sr === 48000) {
            const d0 = buf.getChannelData(0), ls = Math.round(pos.loopStart * 48000);
            let mx = 0;
            for (let i = 0; i < n; i += 3) mx = Math.max(mx, Math.abs(c0[i] - d0[ls + (i % Lf)]));
            r.renderVsDecode = +mx.toExponential(2);
          }
          r.ok = r.seamStep <= r.bodyStep && r.seamHf <= 1;
        }
        out[key] = r;
      } catch (e) {
        out[key] = { err: String((e && e.message) || e) };
      }
    }
  }
  return out;
}

const res = { at: new Date().toISOString(), ids, browsers: {} };
for (const B of which === 'both' ? ['chrome', 'webkit'] : [which]) {
  const br = B === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true });
  const page = await br.newPage();
  await page.goto(url);
  res.browsers[B] = { ua: await page.evaluate(() => navigator.userAgent), files: {} };
  for (const id of ids) {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, id + '.json')));
    const rr = await page.evaluate(({ m, i, f }) => (0, eval)('(' + f + ')')(m, i), { m: meta, i: id, f: inPage.toString() });
    res.browsers[B].files[id] = rr;
    const line = Object.entries(rr).map(([k, v]) => k + ' ' + (v.err ? 'ERR ' + v.err : 'd' + v.dFrames + ' off ' + v.placeOff + '/' + v.alignOff + ' c' + v.alignCorr + (v.masterCorr != null ? ' mc' + v.masterCorr : '') + (v.seamStep != null ? ' seam ' + (v.ok ? 'ok' : 'FAIL') + ' ' + v.seamStep + '/' + v.bodyStep + ' hf' + v.seamHf : '') + (v.renderVsDecode != null ? ' rvd' + v.renderVsDecode : ''))).join(' | ');
    console.log(B, id, line);
  }
  await br.close();
}
srv.close();
fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
