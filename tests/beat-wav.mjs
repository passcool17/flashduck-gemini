// Copy of Testeur QA's runner (qa-1.1.2/run/beat.mjs): feeds a WAV through Chrome's fake mic and counts beats for 16 s.
// Usage: BASE=<url> node tests/beat-wav.mjs <file.wav>   (WAVs in /workspace/qa/flashduck-gemini/qa-1.1.0/audio/)

import { chromium } from 'playwright-core';
import fs from 'node:fs';

const Q = '/tmp/fd-beat-';
const AUD = '/workspace/qa/flashduck-gemini/qa-1.1.0/audio/';
const BASE = process.env.BASE || 'http://localhost:38671/';
const wav = process.argv[2];
const out = {}; const consoleLog = []; const net = [];
const INIT = () => {
  const q = window.__qa = { gum: [], tracks: [], connects: [] };
  const md = navigator.mediaDevices; const orig = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    const e = { c: JSON.stringify(c), ok: null }; q.gum.push(e);
    try { const s = await orig(c); e.ok = true; for (const t of s.getTracks()) q.tracks.push({ t, kind: (c && c.audio && c.audio.echoCancellation === false) ? 'dance' : 'talk' }); return s; }
    catch (err) { e.ok = false; e.err = err.name; throw err; }
  };
  const conn = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (d, ...r) { q.connects.push(this.constructor.name + '->' + (d && d.constructor ? d.constructor.name : typeof d)); return conn.call(this, d, ...r); };
};
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + AUD + wav, '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, locale: 'fr-CA' });
await ctx.addInitScript(INIT);
const page = await ctx.newPage();
page.on('request', (r) => net.push(r.url()));
page.on('pageerror', (e) => consoleLog.push(wav + ' PAGEERROR ' + e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consoleLog.push(wav + ' ' + m.type() + ' ' + m.text()); });
await page.goto(BASE + '?mock=1'); await page.waitForFunction(() => window.flashduck); await page.waitForTimeout(800);
out.version = await page.evaluate(() => window.flashduck.VERSION);
await page.waitForTimeout(2200);
out.before = { checked: await page.isChecked('#dance'), gum: await page.evaluate(() => window.__qa.gum.length), lid: await page.evaluate(() => { const d = window.flashduck.face.debug(); return [d.lidUp, d.lidLo, d.blinking]; }) };
const n0 = net.length;
await page.click('label:has(#dance)');
await page.waitForFunction(() => window.flashduck.dance.on, null, { timeout: 8000 }).catch(() => {});
out.gumAfterOn = await page.evaluate(() => window.__qa.gum.length);
out.connects = await page.evaluate(() => window.__qa.connects);
const t0 = Date.now(); let prev = 0; const statuses = new Set();
while (Date.now() - t0 < 16000) { const d = await page.evaluate(() => window.flashduck.face.debug()); prev = Math.max(prev, d.beats); statuses.add(await page.textContent('#status')); await page.waitForTimeout(40); }
out.beats = prev; out.statuses = [...statuses];
out.netWhileDancing = net.slice(n0);
if (process.argv[3] === 'pagehide') {
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  await page.waitForTimeout(400);
  out.pagehide = { on: await page.evaluate(() => window.flashduck.dance.on), tracks: await page.evaluate(() => window.__qa.tracks.map((x) => x.kind + ':' + x.t.readyState)), checked: await page.isChecked('#dance') };
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.waitForTimeout(1500);
  out.pageshow = { on: await page.evaluate(() => window.flashduck.dance.on), tracks: await page.evaluate(() => window.__qa.tracks.map((x) => x.kind + ':' + x.t.readyState)), gum: await page.evaluate(() => window.__qa.gum.length) };
}
await page.click('label:has(#dance)'); await page.waitForTimeout(300);
out.off = { tracks: await page.evaluate(() => window.__qa.tracks.map((x) => x.kind + ':' + x.t.readyState)), on: await page.evaluate(() => window.flashduck.dance.on) };
await b.close();
console.log(wav.padEnd(26), 'v' + out.version, 'beats=' + out.beats, out.statuses.filter((x) => /\d/.test(x)).slice(-2).join(' / ').slice(0, 90), consoleLog.length ? 'CONSOLE ' + consoleLog.length : '');
