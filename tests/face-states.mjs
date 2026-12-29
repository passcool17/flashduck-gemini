// Face check: every face state renders the robot duck and looks like its own state.
// Usage: node tests/face-states.mjs [BASE_URL] [--shots DIR]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { serve } from './server.mjs';
const live = process.argv.find((a) => /^https?:/.test(a));
const si = process.argv.indexOf('--shots');
const shots = si > 0 ? process.argv[si + 1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
let server = null, base = live;
if (!live) { server = await serve(38641); base = server.base; }
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto(base + '?mock=1&nosw');
await p.waitForFunction(() => window.flashduck);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL ' + m); } };
const loaded = await p.waitForFunction(() => window.flashduck.face.debug().loaded, null, { timeout: 8000 }).then(() => true).catch(() => false);
ok(loaded, 'face sprite loaded');
const sample = () => p.evaluate(() => {
  const c = document.getElementById('face'), g = c.getContext('2d'), d = window.flashduck.face.debug(), v = d.view;
  const img = g.getImageData(0, 0, c.width, c.height).data;
  let opaque = 0, white = 0, orange = 0;
  for (let i = 0; i < img.length; i += 16) {
    if (img[i + 3] < 200) continue; opaque++;
    const r = img[i], gg = img[i + 1], bb = img[i + 2];
    if (r > 200 && gg > 195 && bb > 190) white++;
    if (r > 180 && gg > 60 && gg < 170 && bb < 80) orange++;
  }
  const region = (x0, y0, x1, y1) => {
    let r = 0, gg = 0, bb = 0, n = 0, a = 0;
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) {
      const X = Math.round(v.ox + x * v.s), Y = Math.round(v.oy + y * v.s), i = (Y * c.width + X) * 4;
      r += img[i]; gg += img[i + 1]; bb += img[i + 2]; a += img[i + 3]; n++;
    }
    return { r: r / n, g: gg / n, b: bb / n, a: a / n };
  };
  return { d, opaque, white, orange, eye: region(82, 106, 106, 130), jaw: region(70, 205, 120, 222), tuft: region(115, 20, 145, 35), halo: region(126, 100, 132, 112) };
});
const face = (fn, arg) => p.evaluate(fn, arg);
const shot = async (n) => { if (shots) await p.locator('#face').screenshot({ path: shots + '/face-' + n + '.png' }); };
await face(() => window.flashduck.face.holdBlink(0));
await p.waitForTimeout(300);
const idle = await sample(); await shot('idle');
ok(idle.opaque > 2000 && idle.white > idle.opaque * 0.3 && idle.orange > idle.opaque * 0.05, 'idle: white shell + orange parts ' + JSON.stringify([idle.opaque, idle.white, idle.orange]));
ok(idle.tuft.a > 150, 'idle: feather tuft drawn');
ok(idle.jaw.a < 20, 'idle: bill closed');
ok(idle.d.halo === 0 && idle.d.lidUp < 0.02, 'idle: no halo, eye open');
await face(() => window.flashduck.face.holdBlink(1)); await p.waitForTimeout(80);
const blink = await sample(); await shot('blink');
ok(blink.eye.r < 90 && blink.eye.g < 90 && Math.abs(blink.eye.r - blink.eye.b) < 25, 'blink: dark shutter closed ' + JSON.stringify(blink.eye));
await face(() => window.flashduck.face.holdBlink(0));
const go = async (s, lvl = 0) => { await face(([s, lvl]) => { window.flashduck.face.setState(s); window.flashduck.face.setLevel(lvl); }, [s, lvl]); await p.waitForTimeout(1100); const r = await sample(); await shot(s); return r; };
const lis = await go('listening', 0.6);
ok(lis.d.state === 'listening' && lis.d.halo > 0.5 && lis.eye.b > lis.eye.g + 10, 'listening: violet iris + halo ' + JSON.stringify(lis.eye));
const thk = await go('thinking');
ok(thk.d.state === 'thinking' && thk.d.halo > 0.3 && thk.d.tilt > 0.3 && thk.d.lidUp > 0.12 && thk.eye.b > thk.eye.r + 10, 'thinking: cyan iris + tilted shutter ' + JSON.stringify(thk.eye));
const tlk = await go('talking', 0.9);
ok(tlk.d.state === 'talking' && tlk.d.beak > 0.8 && tlk.jaw.a > 120 && tlk.jaw.r > tlk.jaw.b + 60, 'talking: hinged bill open ' + JSON.stringify(tlk.jaw));
ok(tlk.d.halo > 0.5 && tlk.eye.r > tlk.eye.b + 20, 'talking: orange iris + halo');
await face(() => { const f = window.flashduck.face; f.setState('idle'); f.setLevel(0); f.setDance(true); f.setDanceLevel(0.8); });
let maxSway = 0, maxBeak = 0;
for (let i = 0; i < 4; i++) {
  await face(() => window.flashduck.face.beat(1));
  for (let j = 0; j < 5; j++) { await p.waitForTimeout(50); const q = await face(() => window.flashduck.face.debug()); maxSway = Math.max(maxSway, Math.abs(q.sway)); maxBeak = Math.max(maxBeak, q.beak); }
}
await face(() => window.flashduck.face.beat(1)); await p.waitForTimeout(50);
const dnc = await sample(); await shot('dance');
ok(dnc.d.dance && dnc.d.beats >= 5 && maxSway > 0.05 && maxBeak > 0.05, 'dance: sway + bill tap ' + maxSway.toFixed(2) + '/' + maxBeak.toFixed(2));
ok(errs.length === 0, 'console clean ' + errs.join(' | '));
await b.close(); server?.srv.close();
console.log('face-states ' + base + ' -> PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
