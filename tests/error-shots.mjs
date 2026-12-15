// 412x915 screenshots of error sheets (mocked Google answers, fake key). Usage: node tests/error-shots.mjs [liveURL]
import { chromium } from 'playwright-core';
import { serve } from './server.mjs';
const live = process.argv[2];
let srv, base; if (live) base = live; else ({ srv, base } = await serve(38661));
const OUT = '/workspace/qa/flashduck-gemini/v1.1.3/' + (live ? 'live-' : '');
const FAKE = 'TEST-ONLY-NOT-A-REAL-KEY-' + 'x'.repeat(14);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
for (const [name, resp] of [['badkey', { status: 400, json: { error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } } }], ['busy503', { status: 503, json: { error: { code: 503 } } }], ['network', { abort: true }]]) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript((k) => localStorage.setItem('flashduck.key', k), FAKE);
  const p = await ctx.newPage();
  await p.route('https://generativelanguage.googleapis.com/**', (r) => resp.abort ? r.abort('failed') : r.fulfill({ status: resp.status, contentType: 'application/json', body: JSON.stringify(resp.json), headers: { 'access-control-allow-origin': '*' } }));
  await p.goto(base); await p.waitForFunction(() => window.flashduck);
  let text = '';
  for (let take = 0; take < 3 && !text; take++) {
    await p.click('#talk'); await p.waitForFunction(() => window.flashduck.state === 'listening'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (window.flashduck.state === 'listening') document.getElementById('talk').click(); });
    if (name === 'busy503' && await p.waitForFunction(() => /essaie/.test(document.getElementById('status').textContent), null, { timeout: 6000 }).then(() => true).catch(() => false)) {
      await p.screenshot({ path: OUT + '412x915-retrying.png' }); console.log('retrying ->', await p.textContent('#status'));
    }
    await p.waitForSelector('#alert:not([hidden])', { timeout: 30000 }).catch(() => {});
    if (await p.isVisible('#alert')) text = await p.textContent('#alert-text');
  }
  await p.waitForTimeout(1300);
  await p.screenshot({ path: OUT + '412x915-error-' + name + '.png' });
  const html = await p.content();
  console.log(name, '->', text, '| key in DOM:', html.includes(FAKE), '| lidUp', (await p.evaluate(() => window.flashduck.face.debug().lidUp)).toFixed(3));
  await ctx.close();
}
await b.close(); srv?.close();
