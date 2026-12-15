// Beat lab: feeds generated signals to Dance mode as the "mic" and counts beats over N seconds.
// Usage: node tests/beat-lab.mjs [baseURL] [seconds]   (local server when no URL)
import { chromium } from 'playwright-core';
import { serve } from './server.mjs';
import { SIGNAL_INIT } from './signals.mjs';
const argBase = process.argv[2] && process.argv[2].startsWith('http') ? process.argv[2] : null;
const SECS = Number(process.argv[argBase ? 3 : 2] || 16);
let srv, base;
if (argBase) base = argBase; else ({ srv, base } = await serve(38651));

const KINDS = ['pulse120', 'pulse90', 'music', 'noise002', 'noise01', 'speech', 'clicks3k'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'] });
const out = await Promise.all(KINDS.map(async (kind) => {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 } });
  await ctx.addInitScript(SIGNAL_INIT, { kind });
  const p = await ctx.newPage();
  await p.goto(base + '?mock=1&nosw'); await p.waitForFunction(() => window.flashduck);
  await p.click('label:has(#dance)');
  await p.waitForFunction(() => window.flashduck.dance.on, null, { timeout: 5000 });
  await p.waitForTimeout(SECS * 1000);
  const r = await p.evaluate(() => ({ beats: window.flashduck.face.debug().beats, status: document.getElementById('status').textContent }));
  await ctx.close();
  return { kind, ...r, bpm: Number((r.status.match(/(\d+)/) || [])[1] || 0) };
}));
await b.close(); srv?.close();
for (const o of out) console.log(o.kind.padEnd(9), 'beats=' + String(o.beats).padStart(3), 'bpm=' + o.bpm);
console.log('JSON ' + JSON.stringify(out.map(({ kind, beats, bpm }) => ({ kind, beats, bpm }))));
