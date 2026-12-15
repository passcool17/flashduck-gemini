// Screenshots idle + talking (beak wide open) and layout checks at 4 sizes. Usage: node tests/shots.mjs [liveURL]
import { chromium } from 'playwright-core';
import { serve } from './server.mjs';
const live = process.argv[2];
let srv, base;
if (live) base = live; else ({ srv, base } = await serve(38633));
const OUT = '/workspace/qa/flashduck-gemini/v1.2.0/' + (live ? 'live-' : '');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
let fails = 0;
for (const [w, h] of [[412, 915], [800, 1280], [1280, 800], [1440, 900]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(base + '?mock=1&nosw');
  await p.waitForFunction(() => window.flashduck);
  await p.waitForTimeout(700);
  await p.screenshot({ path: OUT + w + 'x' + h + '-idle.png' });
  await p.click('#talk');
  await p.waitForFunction(() => window.flashduck.state === 'listening');
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.flashduck.state === 'listening') document.getElementById('talk').click(); });
  await p.waitForFunction(() => window.flashduck.state === 'talking', null, { timeout: 10000 });
  await p.waitForFunction(() => window.flashduck.face.debug().beak > 0.85, null, { timeout: 8000, polling: 'raf' }).catch(() => {});
  const { beak, sides } = await p.evaluate(() => {
    // Pixel check: with the beak open, the side strip between the upper beak and the jaw must be cheek orange, not a dark gap.
    const c = document.getElementById('face'), g = c.getContext('2d'), beak = window.flashduck.face.debug().beak;
    const s = Math.min(c.width / 332, c.height / 249), ox = (c.width - 332 * s) / 2 - 34 * s, oy = (c.height - 249 * s) / 2 - 22 * s;
    const y = 36 + 162 + beak * 34 / 2;
    const sides = [56, 344].map((x) => { const d = g.getImageData(Math.round(ox + x * s), Math.round(oy + y * s), 1, 1).data; return d[0] > 170 && d[1] > 60 && d[1] < 190 && d[2] < 90; });
    return { beak, sides };
  });
  await p.screenshot({ path: OUT + w + 'x' + h + '-talking-open.png' });
  const m = await p.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const vis = (s) => { const e = document.querySelector(s); return e && !e.hidden && e.offsetParent !== null; };
    const cut = ['#face', '#talk', '#btn-settings', '#bubble', '#handsfree'].filter((s) => document.querySelector(s) && vis(s)).filter((s) => { const q = r(s); return q.top < 0 || q.left < 0 || q.bottom > innerHeight + 0.5 || q.right > innerWidth + 0.5; });
    const small = ['#talk', '#btn-settings'].filter((s) => { const q = r(s); return q.width < 44 || q.height < 44; });
    const sw = document.querySelector('label.switch') || document.querySelector('#handsfree')?.closest('label');
    const swr = sw?.getBoundingClientRect();
    return { hscroll: document.documentElement.scrollWidth > innerWidth, cut, small, sw: swr ? Math.round(swr.height) : null, face: Math.round(r('#face').width) + 'x' + Math.round(r('#face').height) };
  });
  const ok = sides.every(Boolean) && !m.hscroll && !m.cut.length && !m.small.length && !errs.length;
  if (!ok) fails++;
  console.log((ok ? 'OK  ' : 'BAD ') + w + 'x' + h, 'beak@shot=' + beak.toFixed(2), 'cheeks cover gap=' + sides, JSON.stringify(m), errs.slice(0, 2).join(' | '));
  await ctx.close();
}
await b.close(); srv?.close();
console.log('shots fails=' + fails);
process.exit(fails ? 1 : 0);
