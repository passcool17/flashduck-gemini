import { chromium } from 'playwright-core';
import { serve } from './server.mjs';
const { srv, base } = await serve(38632);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
for (const [w, h] of [[800, 1280], [1280, 800], [412, 915]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true });
  const p = await ctx.newPage();
  p.on('console', (m) => console.log('console', m.type(), m.text()));
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto(base + '?mock=1&nosw');
  await p.waitForTimeout(800);
  await p.screenshot({ path: '/workspace/qa/flashduck-gemini/shots/look-' + w + 'x' + h + '.png' });
  await ctx.close();
}
await b.close(); srv.close();
