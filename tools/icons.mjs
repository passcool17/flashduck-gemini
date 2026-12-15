// Renders icons/icon.svg and icons/maskable.svg to PNG with Chrome.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const dir = new URL('../icons/', import.meta.url).pathname;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage();
for (const [src, out, size] of [['icon.svg', 'icon-192.png', 192], ['icon.svg', 'icon-512.png', 512], ['maskable.svg', 'maskable-512.png', 512]]) {
  await p.setViewportSize({ width: size, height: size });
  const svg = fs.readFileSync(dir + src, 'utf8');
  await p.setContent('<style>html,body{margin:0;background:transparent}svg{display:block;width:' + size + 'px;height:' + size + 'px}</style>' + svg);
  await p.screenshot({ path: dir + out, omitBackground: true });
  console.log(out, fs.statSync(dir + out).size);
}
await b.close();
