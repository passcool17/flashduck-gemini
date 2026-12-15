// Captures the face canvas (idle + talking) for the side-by-side image.
import { chromium } from 'playwright-core';
import { serve } from './server.mjs';
const OUT = '/workspace/qa/flashduck-gemini/';
const { srv, base } = await serve(38634);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 800, height: 1280 } });
await p.goto(base + '?mock=1&nosw'); await p.waitForFunction(() => window.flashduck);
await p.waitForTimeout(1500);
await p.locator('#face').screenshot({ path: OUT + 'face-idle.png' });
await p.click('#talk'); await p.waitForFunction(() => window.flashduck.state === 'listening'); await p.waitForTimeout(1500);
await p.evaluate(() => { if (window.flashduck.state === 'listening') document.getElementById('talk').click(); });
await p.waitForFunction(() => window.flashduck.state === 'talking', null, { timeout: 8000 }).catch(async () => { console.log('DBG', await p.textContent('#status'), await p.textContent('#alert-text')); process.exit(2); });
await p.waitForFunction(() => window.flashduck.face.debug().beak > 0.6, null, { timeout: 5000 }).catch(() => {});
await p.locator('#face').screenshot({ path: OUT + 'face-talking.png' });
await b.close(); srv.close();
