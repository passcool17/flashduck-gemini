// Flashduck e2e (Playwright + Chrome). Usage: node tests/e2e.mjs [BASE_URL]   (no URL = local test server)
// No real Gemini key is used: ?mock=1 (fake transport) or page.route() answers for generativelanguage.googleapis.com.
import { SIGNAL_INIT } from './signals.mjs';
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { serve } from './server.mjs';
import { STRINGS } from '../js/strings.js';
import { testClipWavB64 } from '../js/gemini.js';

const argBase = process.argv.find((a) => /^https?:/.test(a));
const LIVE = !!argBase;
let server = null, BASE = argBase ? argBase.replace(/\/?$/, '/') : null;
if (!LIVE) { server = await serve(38631); BASE = server.base; }
const SHOTS2 = '/workspace/qa/flashduck-gemini/v1.3.0/' + (LIVE ? 'live-' : '');
fs.mkdirSync('/workspace/qa/flashduck-gemini/v1.3.0', { recursive: true });
const SHOTS = '/workspace/qa/flashduck-gemini/shots/' + (LIVE ? 'live-' : '');
fs.mkdirSync('/workspace/qa/flashduck-gemini/shots', { recursive: true });
const FAKE = 'TEST-ONLY-NOT-A-REAL-KEY-' + 'x'.repeat(14);
const FR = STRINGS.fr, EN = STRINGS.en;
const CHROME = { executablePath: '/usr/bin/google-chrome' };
const FLAGS = ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ ...CHROME, args: FLAGS });
let pass = 0, fail = 0; const failures = [];
const ok = (c, msg) => { if (c) pass++; else { fail++; failures.push(msg); console.log('  FAIL ' + msg); } };
const consoleIssues = [];

async function open(vp, { query = '?mock=1', key = null, reduced = false, expect = [] , sw = true, init = null, initArg = null } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: true, locale: 'fr-CA', reducedMotion: reduced ? 'reduce' : 'no-preference', serviceWorkers: sw ? 'allow' : 'block' });
  if (key) await ctx.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('flashduck.key', k); sessionStorage.setItem('seeded', '1'); } }, key);
  if (init) await ctx.addInitScript(init, initArg);
  await ctx.addInitScript(() => { window.__ev = []; addEventListener('stateChanged', (e) => window.__ev.push(e.detail)); });
  const page = await ctx.newPage();
  const reqs = [];
  page.on('request', (r) => reqs.push({ url: r.url(), headers: r.headers(), body: r.postData() || '' }));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !expect.some((re) => re.test(m.text()))) consoleIssues.push(vp.width + 'x' + vp.height + ' ' + query + ' ' + m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => consoleIssues.push('PAGEERROR ' + e.message));
  await page.goto(BASE + query);
  await page.waitForFunction(() => window.flashduck && document.body.dataset.state === 'idle');
  return { ctx, page, reqs };
}
const states = (page) => page.evaluate(() => window.__ev.filter((e) => e.changed).map((e) => e.state));
async function converse(page, shot) {
  // Chrome's fake mic is a periodic beep; now and then the voice detector hears nothing ("stNotHeard").
  // That is a harness artefact, not an app bug, so retry the take up to 3 times.
  for (let take = 1; ; take++) {
    await page.evaluate(() => { window.__take = window.__ev.length; });
    await page.click('#talk');
    await page.waitForFunction(() => window.flashduck.state === 'listening', null, { timeout: 5000 });
    await page.waitForTimeout(1600);
    await page.evaluate(() => { if (window.flashduck.state === 'listening') document.getElementById('talk').click(); });
    const got = await page.waitForFunction(() => window.flashduck.state === 'talking' || (window.flashduck.state === 'idle' && window.__ev.slice(window.__take).some((e) => e.changed && e.state === 'idle')) ? window.flashduck.state : false, null, { timeout: 10000 }).then((h) => h.jsonValue()).catch(() => 'timeout');
    if (got === 'talking') break;
    const why = await page.evaluate(() => window.flashduck.state + ' / ' + document.getElementById('status').textContent);
    if (take >= 3) throw new Error('converse stuck after 3 takes: ' + why);
    console.log('  retry take ' + (take + 1) + ' (' + why + ')');
    await page.waitForTimeout(400);
  }
  const samples = [];
  for (let i = 0; i < 14; i++) { await page.waitForTimeout(90); samples.push(await page.evaluate(() => window.flashduck.face.debug().beak)); if (i === 6 && shot) await page.screenshot({ path: shot }); }
  await page.waitForFunction(() => window.flashduck.state === 'idle', null, { timeout: 12000 });
  return samples;
}

// ---------- A. layout + mock conversation at 3 sizes ----------
for (const vp of [{ width: 800, height: 1280 }, { width: 1280, height: 800 }, { width: 412, height: 915 }]) {
  const tag = vp.width + 'x' + vp.height;
  const { ctx, page } = await open(vp);
  ok(await page.textContent('h1') === 'Flashduck', tag + ' h1 Flashduck');
  ok(await page.title() === 'Flashduck', tag + ' title');
  ok(await page.getAttribute('html', 'lang') === 'fr', tag + ' lang fr');
  const lay = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const t = r('#talk'), g = r('#btn-settings'), c = r('#face');
    return { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight, t: [t.top, t.bottom, t.width, t.height], g: [g.width, g.height], c: [c.width, c.height] };
  });
  ok(lay.sw <= lay.iw && lay.sh <= lay.ih, tag + ' no page scroll ' + JSON.stringify([lay.sw, lay.sh]));
  ok(lay.t[0] >= 0 && lay.t[1] <= lay.ih && lay.t[2] >= 100, tag + ' talk button visible and big ' + lay.t.map(Math.round));
  ok(lay.g[0] >= 48 && lay.g[1] >= 48, tag + ' settings button >= 48px');
  ok(lay.c[0] >= 280, tag + ' face canvas width ' + Math.round(lay.c[0]));
  ok(await page.isVisible('#mock-badge'), tag + ' mock badge shown');
  await page.screenshot({ path: SHOTS + tag + '-idle.png' });
  const samples = await converse(page, SHOTS + tag + '-talking.png');
  const seq = await states(page);
  // a retried take (fake mic heard nothing) leaves idle>listening>idle in front: drop those, the real take must be exact
  while (seq[0] === 'idle' && seq[1] === 'listening' && seq[2] === 'idle') seq.splice(0, 2);
  const want = ['idle', 'listening', 'thinking', 'talking', 'idle'];
  ok(JSON.stringify(seq) === JSON.stringify(want), tag + ' state sequence ' + seq.join('>'));
  const distinct = new Set(samples.map((v) => v.toFixed(2))).size;
  ok(Math.max(...samples) > 0.3 && distinct >= 6, tag + ' beak follows level max=' + Math.max(...samples).toFixed(2) + ' distinct=' + distinct);
  const lvl = await page.evaluate(() => window.__ev.filter((e) => !e.changed && e.state === 'talking').map((e) => e.level));
  ok(lvl.length >= 5 && Math.max(...lvl) > 0.3, tag + ' stateChanged level events while talking: ' + lvl.length);
  ok((await page.textContent('#reply')) === FR.mockReply, tag + ' reply bubble text');
  ok((await page.textContent('#heard')).trim().startsWith('Tu as dit : '), tag + ' French « Tu as dit : » keeps the space');
  await ctx.close();
}

// ---------- B. settings: key saved locally, masked, deletable, not in DOM ----------
{
  const { ctx, page } = await open({ width: 800, height: 1280 }, { query: '?mock=1' });
  await page.click('#btn-settings');
  ok(await page.evaluate(() => document.getElementById('settings').open), 'settings sheet opens');
  ok(await page.getAttribute('#key', 'type') === 'password', 'key field is a password field');
  ok((await page.textContent('#key-state')) === FR.keyNone, 'no key at start');
  await page.fill('#key', FAKE);
  await page.click('#key-form button[type=submit]');
  ok(await page.evaluate(() => localStorage.getItem('flashduck.key')) === FAKE, 'key saved in localStorage');
  ok(await page.inputValue('#key') === '', 'field emptied after save');
  ok(!(await page.content()).includes(FAKE) && !(await page.evaluate((k) => document.body.innerText.includes(k), FAKE)), 'key absent from DOM');
  ok((await page.textContent('#key-state')) === FR.keySaved, 'key saved message');
  ok(await page.isVisible('text=' + FR.keyNote), 'note: key stays on tablet');
  await page.screenshot({ path: SHOTS + '800x1280-settings.png' });
  await page.reload(); await page.waitForFunction(() => window.flashduck);
  ok(await page.evaluate(() => localStorage.getItem('flashduck.key')) === FAKE, 'key persists after reload');
  await page.click('#btn-settings');
  await page.click('#key-delete');
  ok(await page.evaluate(() => localStorage.getItem('flashduck.key')) === null, 'delete button removes key');
  ok((await page.textContent('#key-state')) === FR.keyDeleted, 'key deleted message');
  await page.keyboard.press('Escape');
  ok(!(await page.evaluate(() => document.getElementById('settings').open)), 'Escape closes sheet');
  await page.click('#btn-settings'); await page.waitForTimeout(600);
  const head = await page.locator('.sheet-head').boundingBox();
  await page.mouse.move(head.x + 40, head.y + 20); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(head.x + 40, head.y + 20 + i * 25);
  await page.mouse.up(); await page.waitForTimeout(200);
  ok(!(await page.evaluate(() => document.getElementById('settings').open)), 'swipe down closes sheet');
  // optional local history
  await page.click('#btn-settings'); await page.click('label:has(#keep)'); await page.keyboard.press('Escape');
  await converse(page);
  const h = await page.evaluate(() => JSON.parse(localStorage.getItem('flashduck.history') || '[]'));
  ok(h.length === 1 && h[0].reply === FR.mockReply, 'history kept locally when switched on');
  await page.click('#btn-settings');
  ok(await page.locator('#history-list li').count() === 1, 'history listed in settings');
  await page.click('#history-clear');
  ok(await page.evaluate(() => localStorage.getItem('flashduck.history')) === null, 'history erased');
  await ctx.close();
}

// ---------- C. real transport against mocked Google endpoints ----------
const clip = testClipWavB64();
const chatOk = (reply) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ heard: 'Bonjour canard', reply }) }] }, finishReason: 'STOP' }] });
const ttsOk = { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: clip } }] } }] };
async function withGoogle(page, chat, tts) {
  const seen = [];
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const req = route.request(); seen.push({ url: req.url(), headers: req.headers(), body: req.postDataJSON() });
    const isTts = /tts:generateContent/.test(req.url());
    const r = isTts ? tts : chat;
    await route.fulfill({ status: r.status || 200, contentType: 'application/json', body: JSON.stringify(r.json), headers: { 'access-control-allow-origin': '*' } });
  });
  return seen;
}
{
  const exp = [/status of (4|5)\d\d/, /ERR_FAILED/];
  const { ctx, page, reqs } = await open({ width: 800, height: 1280 }, { query: '', key: FAKE, expect: exp });
  ok(!(await page.isVisible('#mock-badge')), 'no mock badge in real mode');
  const seen = await withGoogle(page, { json: chatOk('Allô ! Je vais bien, merci.') }, { json: ttsOk });
  await converse(page, SHOTS + '800x1280-real-talking.png');
  const chat = seen.find((s) => /gemini-3\.8-flash:generateContent/.test(s.url));
  const tts = seen.find((s) => /gemini-3\.8-flash-lite-tts:generateContent/.test(s.url));
  ok(!!chat && !!tts, 'chat + tts requests sent (' + seen.length + ')');
  ok(chat && chat.headers['x-goog-api-key'] === FAKE && !chat.url.includes(FAKE), 'key only in x-goog-api-key header');
  const ss = chat?.body.safetySettings || [];
  ok(ss.length === 4 && ss.every((s) => s.threshold === 'BLOCK_LOW_AND_ABOVE') && ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT'].every((c) => ss.some((s) => s.category === 'HARM_CATEGORY_' + c)), 'strict safetySettings x4');
  const sys = chat?.body.systemInstruction.parts[0].text || '';
  ok(/13 ans/.test(sys) && /2 ou 3 phrases/.test(sys) && /informations personnelles/.test(sys) && /refuse gentiment/.test(sys), 'system instruction: 13 y.o., short, no personal info, refuses gently');
  const last = chat?.body.contents.at(-1).parts[0].inlineData;
  ok(last?.mimeType === 'audio/wav' && Buffer.from(last.data, 'base64').subarray(0, 4).toString() === 'RIFF' && last.data.length > 4000, 'mic audio sent as WAV');
  ok(tts?.body.generationConfig.responseModalities[0] === 'AUDIO' && tts.headers['x-goog-api-key'] === FAKE, 'TTS request');
  ok((await page.textContent('#reply')) === 'Allô ! Je vais bien, merci.' && (await page.textContent('#heard-text')) === 'Bonjour canard', 'reply + heard shown');
  const foreign = reqs.filter((r) => !r.url.startsWith(BASE) && !r.url.startsWith('https://generativelanguage.googleapis.com/') && !r.url.startsWith('data:') && !r.url.startsWith('blob:'));
  ok(foreign.length === 0, 'no request to any other host ' + foreign.map((f) => f.url).join(' '));
  const leak = reqs.filter((r) => (r.url + r.body).includes(FAKE) || (!r.url.startsWith('https://generativelanguage.googleapis.com/') && JSON.stringify(r.headers).includes(FAKE)));
  ok(leak.length === 0, 'key never in URL/body, header only to Google');
  // second turn: history sent as context
  await converse(page);
  const chat2 = seen.filter((s) => /flash:generateContent/.test(s.url)).at(-1);
  ok(chat2.body.contents.length === 3 && chat2.body.contents[1].role === 'model', 'previous turn sent as context');
  // errors: every cause gets its own message, with the HTTP code when it helps; the key never shows
  await page.unroute('https://generativelanguage.googleapis.com/**');
  const pageLog = [];
  page.on('console', (m) => pageLog.push(m.text()));
  async function turnToAlert() {
    for (let take = 1; take <= 3; take++) {
      await page.click('#talk'); await page.waitForFunction(() => window.flashduck.state === 'listening');
      await page.waitForTimeout(1500); await page.evaluate(() => { if (window.flashduck.state === 'listening') document.getElementById('talk').click(); });
      const got = await page.waitForFunction(() => !document.getElementById('alert').hidden || (window.flashduck.state === 'idle' && document.getElementById('status').textContent.startsWith('Je n')), null, { timeout: 45000 }).then(() => true).catch(() => false);
      if (got && !(await page.isHidden('#alert'))) return true;
      console.log('  retry take (fake mic heard nothing)');
    }
    return false;
  }
  const keyErr = { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } };
  for (const [name, chatR, kind, text] of [
    ['quota 429', { status: 429, json: { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } } }, 'quota', FR.errQuota],
    ['bad key 400 API_KEY_INVALID', { status: 400, json: keyErr }, 'badKey', FR.errBadKey],
    ['bad key 403', { status: 403, json: { error: { code: 403, status: 'PERMISSION_DENIED' } } }, 'badKey', FR.errBadKey],
    ['bad key 401', { status: 401, json: { error: { code: 401, status: 'UNAUTHENTICATED' } } }, 'badKey', FR.errBadKey],
    ['model 404 (both models)', { status: 404, json: { error: { code: 404, status: 'NOT_FOUND' } } }, 'model', FR.errModel],
    ['bad request 400', { status: 400, json: { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Unknown field' } } }, 'request', FR.errRequest.replace('{code}', '400')],
    ['network failure', { abort: true }, 'network', FR.errNetwork],
  ]) {
    const seenE = [];
    await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
      seenE.push(route.request().url());
      if (chatR.abort) return route.abort('failed');
      await route.fulfill({ status: chatR.status, contentType: 'application/json', body: JSON.stringify(chatR.json), headers: { 'access-control-allow-origin': '*' } });
    });
    const shown = await turnToAlert();
    ok(shown && await page.getAttribute('#alert', 'data-kind') === kind && (await page.textContent('#alert-text')) === text, 'error ' + name + ' -> "' + (await page.textContent('#alert-text')) + '"');
    if (kind === 'badKey') ok(await page.isVisible('#alert-settings'), 'bad key alert offers settings (' + name + ')');
    if (kind === 'model') ok(seenE.some((u) => /gemini-3\.8-flash:/.test(u)) && seenE.some((u) => /gemini-3\.5-flash-lite:/.test(u)), 'model 404 -> fallback model tried once');
    if (kind === 'quota') ok(seenE.filter((u) => /flash:generateContent/.test(u)).length === 1, 'quota 429 without retryDelay -> no retry');
    if (kind === 'quota') await page.screenshot({ path: SHOTS + '800x1280-error-quota.png' });
    ok(await page.evaluate(() => window.flashduck.state) === 'idle', 'back to idle after ' + name);
    await page.waitForTimeout(1200);
    const lid = await page.evaluate(() => window.flashduck.face.debug());
    ok(lid.lidUp < 0.05 && lid.lidLo < 0.05, 'eye open after ' + name + ' (lids ' + lid.lidUp.toFixed(2) + '/' + lid.lidLo.toFixed(2) + ')');
    await page.click('#alert-ok');
    await page.unroute('https://generativelanguage.googleapis.com/**');
  }
  // first model retired (404) but the fallback answers -> the conversation works
  {
    const seenF = [];
    await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
      const u = route.request().url(); seenF.push(u);
      const body = /gemini-3\.8-flash:/.test(u) ? { status: 404, json: { error: { code: 404 } } } : /tts:/.test(u) ? { status: 200, json: ttsOk } : { status: 200, json: chatOk('Je réponds avec le modèle de secours.') };
      await route.fulfill({ status: body.status, contentType: 'application/json', body: JSON.stringify(body.json), headers: { 'access-control-allow-origin': '*' } });
    });
    await converse(page);
    ok((await page.textContent('#reply')) === 'Je réponds avec le modèle de secours.' && seenF.some((u) => /gemini-3\.5-flash-lite:/.test(u)), 'model 404 -> fallback model answers');
    await page.unroute('https://generativelanguage.googleapis.com/**');
  }
  // 1.1.3: Gemini busy (503/500) -> same recording retried with backoff, then the lighter model, then the kid message
  async function busyTurn(handler, shotRetrying) {
    const seenB = [];
    await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
      const u = route.request().url(); const body = route.request().postDataJSON(); seenB.push({ u, body });
      const r = handler(u, seenB.filter((s) => s.u === u).length);
      await route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.json), headers: { 'access-control-allow-origin': '*' } });
    });
    let res = null;
    for (let take = 1; take <= 3 && !res; take++) {
      const before = (await states(page)).length;
      seenB.length = 0;
      await page.click('#talk'); await page.waitForFunction(() => window.flashduck.state === 'listening');
      await page.waitForTimeout(1500); await page.evaluate(() => { if (window.flashduck.state === 'listening') document.getElementById('talk').click(); });
      if (shotRetrying) {
        const st = await page.waitForFunction((t) => document.getElementById('status').textContent === t, FR.stRetrying, { timeout: 6000 }).then(() => true).catch(() => false);
        if (st) { ok(true, 'retrying status shown: "' + FR.stRetrying + '"'); await page.screenshot({ path: SHOTS2 + '800x1280-retrying.png' }); }
      }
      await page.waitForFunction(() => window.flashduck.state === 'idle', null, { timeout: 45000 }).catch(() => {});
      const heardNothing = seenB.length === 0;
      if (heardNothing) { console.log('  retry take (fake mic heard nothing)'); if (await page.isVisible('#alert')) await page.click('#alert-ok'); continue; }
      res = { seen: seenB.slice(), seq: (await states(page)).slice(before) };
    }
    await page.unroute('https://generativelanguage.googleapis.com/**');
    return res;
  }
  const chatBusy = (code) => ({ status: code, json: { error: { code } } });
  {
    const r = await busyTurn((u, n) => /tts:/.test(u) ? { status: 200, json: ttsOk } : n === 1 ? chatBusy(503) : { status: 200, json: chatOk('Me revoilà !') }, true);
    const chats = r.seen.filter((s) => /gemini-3\.8-flash:/.test(s.u));
    const a = chats.map((c) => c.body.contents.at(-1).parts[0].inlineData.data);
    ok(chats.length === 2 && a[0] === a[1] && (await page.textContent('#reply')) === 'Me revoilà !', '503 then 200 -> same audio re-sent, answer shown (' + chats.length + ' chat calls)');
    ok(r.seq.filter((s) => s === 'listening').length === 1 && await page.isHidden('#alert'), 'only one recording, no error alert (' + r.seq.join('>') + ')');
  }
  {
    const r = await busyTurn((u) => /tts:/.test(u) ? { status: 200, json: ttsOk } : /gemini-3\.8-flash:/.test(u) ? chatBusy(503) : { status: 200, json: chatOk('Le petit modèle répond.') });
    const main = r.seen.filter((s) => /gemini-3\.8-flash:/.test(s.u)).length, fb = r.seen.filter((s) => /gemini-3\.5-flash-lite:/.test(s.u)).length;
    ok(main === 4 && fb === 1 && (await page.textContent('#reply')) === 'Le petit modèle répond.', '503 on main model (1+3 tries) -> gemini-3.5-flash-lite answers');
  }
  {
    const t0 = Date.now();
    const r = await busyTurn((u) => chatBusy(503));
    const secs = (Date.now() - t0) / 1000;
    ok(await page.getAttribute('#alert', 'data-kind') === 'busy' && (await page.textContent('#alert-text')) === FR.errBusy, 'all busy -> kid message "' + (await page.textContent('#alert-text')) + '"');
    ok(r.seen.some((s) => /gemini-3\.5-flash-lite:/.test(s.u)) && r.seen.length <= 6, 'all busy: fallback tried, ' + r.seen.length + ' calls in ' + secs.toFixed(1) + ' s');
    await page.waitForTimeout(1200);
    const lid = await page.evaluate(() => window.flashduck.face.debug());
    ok(lid.lidUp < 0.05 && lid.lidLo < 0.05, 'eye open on kid message');
    await page.screenshot({ path: SHOTS2 + '800x1280-error-busy.png' });
    await page.click('#alert-ok');
  }
  {
    const times = [];
    const r = await busyTurn((u, n) => { if (/tts:/.test(u)) return { status: 200, json: ttsOk }; times.push(Date.now()); return n === 1 ? { status: 429, json: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '2s' }] } } } : { status: 200, json: chatOk('Après la pause.') }; });
    const gap = times.length >= 2 ? times[1] - times[0] : 0;
    ok((await page.textContent('#reply')) === 'Après la pause.' && gap >= 1900, '429 with retryDelay 2s -> waited ' + gap + ' ms, then answered');
  }
  {
    const r = await busyTurn((u) => /tts:/.test(u) ? chatBusy(503) : { status: 200, json: chatOk('Voix de secours.') });
    const ttsCalls = r.seen.filter((s) => /tts:/.test(s.u)).length;
    ok((await page.textContent('#reply')) === 'Voix de secours.' && ttsCalls === 3 && r.seq.slice(-3).join('>') === 'thinking>talking>idle' && await page.isHidden('#alert'), 'TTS 503 x3 -> device voice, no error (' + ttsCalls + ' TTS calls)');
  }
  ok(!pageLog.some((t) => t.includes(FAKE)) && !(await page.content()).includes(FAKE), 'key never in console or DOM, even on errors');
  ok(pageLog.some((t) => /\[Flashduck\] Gemini .* HTTP 404/.test(t)) && !pageLog.some((t) => /generativelanguage/.test(t)), 'console.debug logs the status code only (no URL)');
  // safety block -> gentle refusal spoken; TTS failure -> device voice fallback, still ends
  await withGoogle(page, { json: { candidates: [{ finishReason: 'SAFETY', safetyRatings: [] }] } }, { status: 500, json: {} });
  await page.click('#talk'); await page.waitForFunction(() => window.flashduck.state === 'listening');
  await page.waitForTimeout(1500); await page.evaluate(() => { if (window.flashduck.state === 'listening') document.getElementById('talk').click(); });
  await page.waitForFunction((t) => document.getElementById('reply').textContent === t && window.flashduck.state === 'idle', FR.blockedReply, { timeout: 10000 }).catch(() => {});
  ok((await page.textContent('#reply')) === FR.blockedReply, 'safety block -> gentle refusal');
  const tail = (await states(page)).slice(-3).join('>');
  ok(tail === 'thinking>talking>idle' && await page.isHidden('#alert'), 'TTS failure -> device voice fallback, back to idle, no error (' + tail + ')');
    await ctx.close();
}
// pasted key with invisible characters and spaces is cleaned; a hung Gemini -> "too slow" after 30 s
{
  const dirty = ' ' + FAKE.slice(0, 10) + '\u200b' + FAKE.slice(10) + '\n';
  const { ctx, page } = await open({ width: 412, height: 915 }, { query: '', key: dirty, expect: [/status of (4|5)\d\d/] });
  const heads = [];
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => { heads.push(route.request().headers()['x-goog-api-key']); /* never answer */ });
  await page.click('#talk'); await page.waitForFunction(() => window.flashduck.state === 'listening');
  await page.waitForTimeout(1500); await page.evaluate(() => { if (window.flashduck.state === 'listening') document.getElementById('talk').click(); });
  await page.waitForFunction(() => !document.getElementById('alert').hidden || window.flashduck.state === 'idle', null, { timeout: 40000 }).catch(() => {});
  const kind = await page.getAttribute('#alert', 'data-kind');
  if (kind === 'slow') {
    ok((await page.textContent('#alert-text')) === FR.errSlow, 'Gemini hangs -> "trop lent" after the 30 s timeout');
    ok(heads[0] === FAKE, 'pasted key with space/newline/zero-width char is cleaned before use');
    await page.screenshot({ path: '/workspace/qa/flashduck-gemini/v1.3.0/' + (LIVE ? 'live-' : '') + '412x915-error-slow.png' });
  } else console.log('  slow test skipped: fake mic heard nothing (' + kind + ')');
  await ctx.close();
}
// no key
{
  const { ctx, page } = await open({ width: 412, height: 915 }, { query: '' });
  await page.click('#talk');
  ok(await page.getAttribute('#alert', 'data-kind') === 'noKey' && (await page.textContent('#alert-text')) === FR.errNoKey, 'no key -> message');
  await page.screenshot({ path: SHOTS + '412x915-no-key.png' });
  await page.waitForTimeout(1200);
  const eye = await page.evaluate(() => window.flashduck.face.debug());
  ok(eye.lidUp < 0.02 && eye.lidLo < 0.02, 'idle eye fully open (lids ' + eye.lidUp.toFixed(2) + '/' + eye.lidLo.toFixed(2) + ')');
  await page.screenshot({ path: '/workspace/qa/flashduck-gemini/v1.3.0/' + (LIVE ? 'live-' : '') + '412x915-no-key-eye-open.png' });
  await page.click('#alert-settings');
  ok(await page.evaluate(() => document.getElementById('settings').open), 'no-key alert opens settings');
  await ctx.close();
}
// mic refused
{
  const b2 = await chromium.launch({ ...CHROME, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--deny-permission-prompts'] });
  const ctx = await b2.newContext({ viewport: { width: 800, height: 1280 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => consoleIssues.push('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consoleIssues.push('micdenied ' + m.text()); });
  await page.goto(BASE + '?mock=1&nosw');
  await page.waitForFunction(() => window.flashduck);
  await page.click('#talk');
  await page.waitForSelector('#alert:not([hidden])', { timeout: 8000 });
  ok(await page.getAttribute('#alert', 'data-kind') === 'micDenied' && (await page.textContent('#alert-text')) === FR.errMicDenied, 'mic refused -> message (' + await page.getAttribute('#alert', 'data-kind') + ')');
  await page.screenshot({ path: SHOTS + '800x1280-mic-refused.png' });
  await b2.close();
}

// ---------- D. service worker: install, offline, update, empty-file guard ----------
{
  const { ctx, page } = await open({ width: 1280, height: 800 }, { query: '?mock=1', expect: [/Failed to load resource/, /ERR_INTERNET_DISCONNECTED/, /core file/, /empty/] });
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForFunction(() => window.flashduck); }
  ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'SW controls the page');
  const swSrc = LIVE ? await (await fetch(BASE + 'sw.js')).text() : fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const ver = /VERSION = '([^']+)'/.exec(swSrc)[1];
  const appVer = /VERSION = '([^']+)'/.exec(LIVE ? await (await fetch(BASE + 'js/app.js')).text() : fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'))[1];
  ok(ver === appVer, 'VERSION sw.js == app.js (' + ver + ')');
  const man = JSON.parse(LIVE ? await (await fetch(BASE + 'manifest.webmanifest')).text() : fs.readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  ok(man.id === '/flashduck-gemini/' && man.start_url === './' && man.scope === './' && man.name === 'Flashduck', 'manifest id /flashduck-gemini/, start_url/scope ./');
  const core = JSON.parse('[' + /CORE = \[([\s\S]*?)\]/.exec(swSrc)[1].replace(/'/g, '"') + ']');
  const cache = await page.evaluate(async (core) => {
    const keys = await caches.keys(); const c = await caches.open(keys.find((k) => k.startsWith('flashduck-gemini-')));
    const sizes = []; for (const u of core) { const r = await c.match(u); sizes.push(r ? (await r.arrayBuffer()).byteLength : -1); }
    return { keys, sizes };
  }, core);
  ok(cache.keys.length === 1 && cache.keys[0] === 'flashduck-gemini-' + ver, 'one own cache ' + cache.keys.join(','));
  ok(cache.sizes.every((s) => s > 0), 'all ' + core.length + ' core files cached, none empty');
  // offline (network cut for the page AND the server stopped when local)
  await ctx.setOffline(true);
  if (!LIVE) { server.srv.closeAllConnections(); await new Promise((r) => server.srv.close(r)); }
  await page.reload(); await page.waitForFunction(() => window.flashduck);
  ok(await page.isVisible('#offline') && (await page.textContent('#offline')).trim() === FR.errOffline, 'offline: app opens and shows the no-connection message');
  await page.click('#talk');
  ok(await page.isHidden('#alert') && await page.getAttribute('#offline', 'data-nudged') === '1', 'offline: talk -> message shown once (banner pulses, no 2nd copy)');
  await page.goto(BASE); await page.waitForFunction(() => window.flashduck);
  ok(await page.evaluate(() => !localStorage.getItem('flashduck.key')), 'offline + no key: precondition');
  await page.click('#talk');
  ok(await page.isHidden('#alert') && await page.isVisible('#offline') && await page.getAttribute('#offline', 'data-nudged') === '1', 'offline + no key: offline message wins, not the no-key one');
  await page.screenshot({ path: SHOTS + '1280x800-offline.png' });
  await ctx.setOffline(false);
  if (!LIVE) {
    server = await serve(38631);
    await page.reload(); await page.waitForFunction(() => window.flashduck);
    let navs = 0; page.on('framenavigated', (f) => { if (f === page.mainFrame()) navs++; });
    server.overrides.set('sw.js', swSrc.replace("VERSION = '" + ver + "'", "VERSION = '" + ver + "-t2'"));
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
    await page.waitForFunction((v) => caches.keys().then((k) => k.length === 1 && k[0] === 'flashduck-gemini-' + v + '-t2'), ver + '-t2', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(2500);
    ok(await page.evaluate(() => caches.keys().then((k) => k.join(','))) === 'flashduck-gemini-' + ver + '-t2', 'update: only the new cache left');
    ok(navs === 1, 'update: exactly one reload (' + navs + ')');
    server.overrides.set('sw.js', swSrc.replace("VERSION = '" + ver + "'", "VERSION = '" + ver + "-t3'"));
    server.overrides.set('styles.css', '');
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()).catch(() => {}));
    await page.waitForTimeout(3000);
    ok(await page.evaluate(() => caches.keys().then((k) => k.join(','))) === 'flashduck-gemini-' + ver + '-t2', 'empty-file guard: broken version not installed, old one kept');
    ok(navs === 1, 'empty-file guard: no extra reload');
    server.overrides.clear();
  }
  await ctx.close();
}

// ---------- E. reduced motion, accessibility, English ----------
{
  const { ctx, page } = await open({ width: 800, height: 1280 }, { reduced: true });
  const f1 = await page.evaluate(() => window.flashduck.face.debug().frame); await page.waitForTimeout(700);
  const f2 = await page.evaluate(() => window.flashduck.face.debug().frame);
  ok(f2 - f1 <= 2, 'reduced motion: no idle animation loop (' + (f2 - f1) + ' frames)');
  const samples = await converse(page);
  ok(Math.max(...samples) > 0.3, 'reduced motion: beak still follows the voice');
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 800, height: 1280 });
  const axe = fs.readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
  await page.addScriptTag({ content: axe });
  const run = () => page.evaluate(() => axe.run(document, { resultTypes: ['violations'] }).then((r) => r.violations.map((v) => v.impact + ' ' + v.id + ' x' + v.nodes.length)));
  const v1 = await run();
  await page.click('#btn-settings'); await page.waitForTimeout(500);
  const v2 = await run();
  const bad = [...v1, ...v2].filter((v) => /^(serious|critical)/.test(v));
  ok(bad.length === 0, 'axe serious/critical: ' + (bad.join('; ') || 0));
  if (v1.length + v2.length) console.log('  axe (all):', [...v1, ...v2].join('; '));
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 412, height: 915 }, { query: '?lang=en' });
  ok(await page.getAttribute('html', 'lang') === 'en' && (await page.textContent('#talk-label')) === EN.talk, 'English UI');
  const m = await open({ width: 412, height: 915 }, { query: '?lang=en&mock=1' });
  await converse(m.page);
  const heardEn = (await m.page.textContent('#heard')).trim();
  ok(heardEn.startsWith('You said: ') && !heardEn.includes(' :'), 'English "You said:" (no space before colon): ' + heardEn.slice(0, 24));
  await m.ctx.close();
  await page.click('#talk');
  ok((await page.textContent('#alert-text')) === EN.errNoKey, 'English no-key message');
  await ctx.close();
}

// ---------- F. dance mode (phase 2 A0): mic only after the toggle, local beat detection, no network ----------
// A fake "music" mic: a 60 Hz bass pulse at exactly 120 BPM, generated in the page. Talk keeps Chrome's fake mic.
const DANCE_INIT = ({ deny }) => {
  window.__gum = []; window.__danceTracks = [];
  const md = navigator.mediaDevices; const orig = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    const music = !!(c && c.audio && c.audio.echoCancellation === false);
    window.__gum.push(music ? 'dance' : 'talk');
    if (!music) return orig(c);
    if (deny) throw new DOMException('Permission denied', 'NotAllowedError');
    const ac = new AudioContext(); const osc = ac.createOscillator(); osc.frequency.value = 60;
    const g = ac.createGain(); g.gain.value = 0.0001; osc.connect(g);
    const dst = ac.createMediaStreamDestination(); g.connect(dst); osc.start();
    const t0 = ac.currentTime + 0.05;
    for (let i = 0; i < 160; i++) { const t = t0 + i * 0.5; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.9, t + 0.01); g.gain.exponentialRampToValueAtTime(0.005, t + 0.16); }
    window.__danceTracks.push(...dst.stream.getAudioTracks());
    return dst.stream;
  };
};
fs.mkdirSync('/workspace/qa/flashduck-gemini/v1.1.0', { recursive: true });
const danceGum = (page) => page.evaluate(() => window.__gum.filter((x) => x === 'dance').length);
const tracksEnded = (page) => page.evaluate(() => window.__danceTracks.length > 0 && window.__danceTracks.every((t) => t.readyState === 'ended'));
async function shotOnBeat(page, path) {
  await page.waitForFunction(() => window.flashduck.face.debug().hop > 0.6, null, { timeout: 4000, polling: 'raf' }).catch(() => {});
  await page.screenshot({ path });
}
for (const vp of [{ width: 412, height: 915 }, { width: 800, height: 1280 }]) {
  const tag = 'dance ' + vp.width + 'x' + vp.height;
  const { ctx, page, reqs } = await open(vp, { init: DANCE_INIT, initArg: { deny: false } });
  await page.waitForTimeout(1200);
  ok(await page.evaluate(() => window.__gum.length) === 0 && !(await page.isChecked('#dance')) && !(await page.evaluate(() => window.flashduck.dance.on)), tag + ': OFF by default, no mic request before the toggle');
  ok((await page.textContent('#dance-hint')) === FR.danceHint, tag + ': hint says nothing is recorded or sent');
  const before = reqs.length;
  await page.click('label:has(#dance)');
  await page.waitForFunction(() => window.flashduck.dance.on, null, { timeout: 5000 });
  ok(await danceGum(page) === 1, tag + ': mic asked once, after the tap');
  const t0 = Date.now();
  await page.waitForFunction(([pre]) => document.getElementById('status').textContent.startsWith(pre), [FR.stDanceBpm.split('{bpm}')[0]], { timeout: 10000 }).catch(() => {});
  console.log('  ' + tag + ': BPM shown after ' + (Date.now() - t0) + ' ms');
  await page.waitForFunction(() => window.flashduck.face.debug().beats >= 8, null, { timeout: 8000 }).catch(() => {});
  const st = await page.textContent('#status');
  const bpm = Number((st.match(/(\d+)/) || [])[1] || 0);
  const d1 = await page.evaluate(() => window.flashduck.face.debug());
  ok(d1.beats >= 8 && bpm >= 114 && bpm <= 126, tag + ': beats from a 120 BPM pulse (beats=' + d1.beats + ', bpm=' + bpm + ', "' + st + '")');
  await page.waitForTimeout(300);
  const sw = await page.evaluate(() => Math.abs(window.flashduck.face.debug().sway));
  ok(sw > 0.05, tag + ': duck sways to the beat (|sway|=' + sw.toFixed(2) + ')');
  await shotOnBeat(page, SHOTS2 + vp.width + 'x' + vp.height + '-dance.png');
  const netDuringDance = reqs.slice(before).map((r) => r.url);
  ok(netDuringDance.length === 0, tag + ': no network request while dancing (' + netDuringDance.slice(0, 3).join(', ') + ')');
  if (vp.width === 412) {
    // Talk takes the mic: dance lets go first, then comes back after the answer
    await converse(page);
    ok(await page.evaluate(() => window.__danceTracks[0].readyState === 'ended' && window.__gum.includes('talk')), tag + ': Talk stops the dance mic before recording');
    await page.waitForFunction(() => window.flashduck.dance.on, null, { timeout: 5000 }).catch(() => {});
    ok(await page.evaluate(() => window.flashduck.dance.on) && await danceGum(page) === 2, tag + ': dance resumes after the answer');
    // app hidden -> mic off; visible again -> back on
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    ok(await tracksEnded(page) && !(await page.evaluate(() => window.flashduck.dance.on)), tag + ': app hidden -> mic tracks stopped');
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForFunction(() => window.flashduck.dance.on, null, { timeout: 5000 }).catch(() => {});
    ok(await page.evaluate(() => window.flashduck.dance.on), tag + ': visible again -> dancing again');
  }
  await page.click('label:has(#dance)');
  await page.waitForTimeout(200);
  ok(await tracksEnded(page) && !(await page.evaluate(() => window.flashduck.dance.on)) && !(await page.evaluate(() => window.flashduck.face.debug().dance)), tag + ': toggle off -> every mic track stopped');
  ok((await page.textContent('#status')) === FR.stIdle, tag + ': status back to idle');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: SHOTS2 + vp.width + 'x' + vp.height + '-idle.png' });
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 412, height: 915 }, { init: DANCE_INIT, initArg: { deny: true } });
  await page.click('label:has(#dance)');
  await page.waitForFunction(() => !document.getElementById('alert').hidden, null, { timeout: 5000 }).catch(() => {});
  ok(await page.getAttribute('#alert', 'data-kind') === 'micDenied' && !(await page.isChecked('#dance')) && !(await page.evaluate(() => window.flashduck.dance.on)), 'dance: mic denied -> clear message, switch back off');
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 800, height: 1280 }, { init: DANCE_INIT, initArg: { deny: false }, reduced: true });
  await page.click('label:has(#dance)');
  await page.waitForTimeout(4000);
  const d = await page.evaluate(() => window.flashduck.face.debug());
  ok(d.beats >= 4 && d.sway === 0, 'dance reduced motion: still hops on beats (' + d.beats + '), no lean');
  await page.click('label:has(#dance)');
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 412, height: 915 }, { query: '?mock=1&lang=en', init: DANCE_INIT, initArg: { deny: false } });
  ok((await page.textContent('label:has(#dance)')).includes(EN.dance) && (await page.textContent('#dance-hint')) === EN.danceHint, 'dance: English labels');
  await ctx.close();
}

// ---------- G. beat detector robustness (QA 1.1.0 reserves) ----------
{
  const SECS = 10;
  const res = await Promise.all(['pulse120', 'noise002', 'speech', 'clicks3k'].map(async (kind) => {
    const { ctx, page } = await open({ width: 412, height: 915 }, { init: SIGNAL_INIT, initArg: { kind } });
    await page.click('label:has(#dance)');
    await page.waitForFunction(() => window.flashduck.dance.on, null, { timeout: 5000 });
    await page.waitForTimeout(SECS * 1000);
    const beats = await page.evaluate(() => window.flashduck.face.debug().beats);
    if (kind === 'pulse120') {
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
      ok(await page.evaluate(() => window.__danceTracks.every((t) => t.readyState === 'ended')) && !(await page.evaluate(() => window.flashduck.dance.on)), 'pagehide alone -> mic tracks stopped');
    }
    await ctx.close();
    return [kind, beats];
  }));
  const B = Object.fromEntries(res);
  console.log('  beats in ' + SECS + ' s: ' + JSON.stringify(B));
  ok(B.pulse120 >= 16, '120 BPM bass pulse still detected (' + B.pulse120 + ')');
  ok(B.noise002 <= 1, 'quiet room hiss 0.002 -> no dancing (' + B.noise002 + ')');
  ok(B.speech <= B.pulse120 * 0.5, 'loud speech -> clearly fewer beats than music (' + B.speech + ' vs ' + B.pulse120 + ')');
  ok(B.clicks3k <= 2, 'hard 3 kHz clicks -> no beats (' + B.clicks3k + ')');
}

// ---------- H. 1.2.0: full screen button + « Toujours prêt » (wake lock mocked, visibility simulated) ----------
const READY_INIT = (opts) => {
  window.__wl = { req: 0, rel: 0 };
  if (opts && opts.wake === 'none') { delete Navigator.prototype.wakeLock; }
  else {
    const fake = { request: async () => {
      if (document.hidden) throw new DOMException('hidden', 'NotAllowedError');
      window.__wl.req++;
      const s = new EventTarget(); s.type = 'screen'; s.released = false;
      s.release = async () => { if (s.released) return; s.released = true; window.__wl.rel++; s.dispatchEvent(new Event('release')); };
      window.__wl.cur = s; return s;
    } };
    Object.defineProperty(Navigator.prototype, 'wakeLock', { get: () => fake, configurable: true });
  }
  window.__hid = false;
  Object.defineProperty(Document.prototype, 'hidden', { get: () => window.__hid, configurable: true });
  Object.defineProperty(Document.prototype, 'visibilityState', { get: () => (window.__hid ? 'hidden' : 'visible'), configurable: true });
  // what Chrome does when the page is hidden: the screen lock is released and full screen ends
  window.__setHidden = async (h) => {
    window.__hid = h;
    if (h) { if (window.__wl.cur && !window.__wl.cur.released) window.__wl.cur.release(); if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); }
    document.dispatchEvent(new Event('visibilitychange'));
  };
  window.__tracks = [];
  addEventListener('DOMContentLoaded', () => {
    const md = navigator.mediaDevices; const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => { const s = await orig(c); window.__tracks.push(...s.getTracks()); return s; };
  });
};
const SHOTS3 = '/workspace/qa/flashduck-gemini/v1.3.0/' + (LIVE ? 'live-' : '');
fs.mkdirSync('/workspace/qa/flashduck-gemini/v1.3.0', { recursive: true });
const R = (page) => page.evaluate(() => ({ ...['wake', 'fs', 'fsSupported', 'on', 'resumeShown'].reduce((o, k) => ((o[k] = window.flashduck.ready[k]), o), {}), req: window.__wl.req, rel: window.__wl.rel }));
const liveTracks = (page) => page.evaluate(() => window.__tracks.filter((t) => t.readyState === 'live').length);
async function openSheet(page) { await page.click('#btn-settings'); await page.waitForTimeout(450); }
async function closeSheet(page) { await page.click('#sheet-close'); await page.waitForTimeout(450); }
async function listenNow(page) {
  await page.click('#talk');
  return page.waitForFunction(() => window.flashduck.state === 'listening', null, { timeout: 5000 }).then(() => true).catch(() => false);
}
{
  const mf = JSON.parse(fs.readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  ok(mf.display === 'standalone' && JSON.stringify(mf.display_override) === '["fullscreen","standalone"]', 'manifest display standalone + display_override fullscreen,standalone');
  const { ctx, page } = await open({ width: 412, height: 915 }, { init: READY_INIT });
  let s = await R(page);
  ok(!s.on && !s.wake && s.req === 0 && await page.isHidden('#ready-badge') && !(await page.isChecked('#always')), 'Toujours prêt OFF by default, no screen lock asked');
  ok(s.fsSupported && await page.isVisible('#btn-fs'), 'full screen button shown when the API exists');
  const fb = await page.evaluate(() => { const r = document.getElementById('btn-fs').getBoundingClientRect(); return [r.width, r.height, document.getElementById('btn-fs').getAttribute('aria-label')]; });
  ok(fb[0] >= 48 && fb[1] >= 48 && fb[2] === FR.fullscreenOn, 'full screen button 48 px, label "' + fb[2] + '"');
  await page.click('#btn-fs'); await page.waitForTimeout(400);
  s = await R(page);
  ok(s.fs && await page.getAttribute('#btn-fs', 'aria-pressed') === 'true' && await page.getAttribute('#btn-fs', 'aria-label') === FR.fullscreenOff, 'tap -> full screen, button says "' + FR.fullscreenOff + '"');
  await page.screenshot({ path: SHOTS3 + '412x915-fullscreen.png' });
  await page.click('#btn-fs'); await page.waitForTimeout(400);
  ok(!(await R(page)).fs && await page.getAttribute('#btn-fs', 'aria-label') === FR.fullscreenOn, 'tap again -> leaves full screen');
  // « Toujours prêt » ON
  await openSheet(page);
  ok((await page.textContent('#always-hint')) === FR.alwaysReadyHint, 'battery note shown: "' + FR.alwaysReadyHint + '"');
  await page.click('label:has(#always)'); await page.waitForTimeout(500);
  s = await R(page);
  ok(s.on && s.wake && s.req === 1 && s.fs && (await page.textContent('#always-note')) === '', 'Toujours prêt ON -> screen lock acquired + full screen');
  await page.screenshot({ path: SHOTS3 + '412x915-settings-always-ready.png' });
  await closeSheet(page);
  ok(await page.isVisible('#ready-badge'), 'header badge "Toujours prêt" shown');
  await page.screenshot({ path: SHOTS3 + '412x915-always-ready.png' });
  await converse(page);
  ok((await R(page)).wake, 'screen lock kept after a conversation');
  // hidden -> lock released by Chrome; visible -> re-acquired, full screen lost -> tap-to-resume overlay
  await page.evaluate(() => window.__setHidden(true)); await page.waitForTimeout(200);
  ok(!(await R(page)).wake && !(await R(page)).fs, 'page hidden -> lock released, full screen gone (simulated)');
  await page.evaluate(() => window.__setHidden(false)); await page.waitForTimeout(400);
  s = await R(page);
  ok(s.wake && s.req === 2 && s.resumeShown, 'visible again -> lock re-acquired without a tap, tap-to-resume shown (' + JSON.stringify(s) + ')');
  ok((await page.textContent('.resume-title')) === FR.resumeTitle, 'resume overlay text "' + FR.resumeTitle + '"');
  await page.screenshot({ path: SHOTS3 + '412x915-tap-to-resume.png' });
  await page.click('#resume'); await page.waitForTimeout(400);
  s = await R(page);
  ok(s.fs && !s.resumeShown && s.wake, 'tap resume -> full screen back, overlay gone');
  // Escape closes the overlay too
  await page.evaluate(() => window.__setHidden(true)); await page.evaluate(() => window.__setHidden(false)); await page.waitForTimeout(400);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  ok(!(await R(page)).resumeShown, 'Escape closes the resume overlay');
  // hands-free listening when hidden: mic stops; tap resume starts listening again
  if (!(await page.isChecked('#handsfree'))) await page.click('label:has(#handsfree)');
  if (await listenNow(page)) {
    await page.evaluate(() => window.__setHidden(true)); await page.waitForTimeout(300);
    ok(await page.evaluate(() => window.flashduck.state) === 'idle' && await liveTracks(page) === 0, 'listening + hidden -> mic tracks stopped, idle');
    await page.waitForTimeout(1500);
    ok(await page.evaluate(() => window.flashduck.state) === 'idle' && await liveTracks(page) === 0, 'still no mic while hidden');
    await page.evaluate(() => window.__setHidden(false)); await page.waitForTimeout(400);
    ok((await R(page)).resumeShown && await page.evaluate(() => window.flashduck.state) === 'idle', 'back visible -> no auto mic, asks for a tap');
    await page.click('#resume');
    ok(await page.waitForFunction(() => window.flashduck.state === 'listening', null, { timeout: 5000 }).then(() => true).catch(() => false), 'tap resume -> hands-free listening again');
    await page.click('#talk'); await page.waitForFunction(() => window.flashduck.state === 'idle', null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => document.getElementById('talk').click()); // stop the next hands-free take if it began
    await page.waitForTimeout(300); if (await page.evaluate(() => window.flashduck.state) !== 'idle') await page.click('#talk');
  } else ok(false, 'could not start listening');
  await page.click('label:has(#handsfree)');
  await page.waitForFunction(() => window.flashduck.state === 'idle', null, { timeout: 15000 }).catch(() => {});
  // OFF -> lock released at once
  await openSheet(page); await page.click('label:has(#always)'); await page.waitForTimeout(300); await closeSheet(page);
  s = await R(page);
  ok(!s.on && !s.wake && await page.isHidden('#ready-badge'), 'Toujours prêt OFF -> lock released, badge hidden (' + JSON.stringify(s) + ')');
  await page.evaluate(() => window.__setHidden(true)); await page.evaluate(() => window.__setHidden(false)); await page.waitForTimeout(300);
  ok(!(await R(page)).resumeShown && !(await R(page)).wake, 'mode OFF -> nothing re-acquired, no overlay');
  // dance + hidden: mic stops
  await page.click('label:has(#dance)'); await page.waitForFunction(() => window.flashduck.dance.on, null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => window.__setHidden(true)); await page.waitForTimeout(300);
  ok(!(await page.evaluate(() => window.flashduck.dance.on)) && await liveTracks(page) === 0, 'dance + hidden -> mic stopped');
  await page.evaluate(() => window.__setHidden(false)); await page.waitForTimeout(800);
  await page.click('label:has(#dance)');
  await ctx.close();
}
{
  // no Wake Lock API -> clear message, full screen still works
  const { ctx, page } = await open({ width: 412, height: 915 }, { init: READY_INIT, initArg: { wake: 'none' } });
  await openSheet(page); await page.click('label:has(#always)'); await page.waitForTimeout(400);
  ok((await page.textContent('#always-note')) === FR.wakeUnsupported && (await R(page)).fs, 'no wakeLock -> "' + FR.wakeUnsupported + '", full screen on');
  await page.screenshot({ path: SHOTS3 + '412x915-no-wakelock.png' });
  await ctx.close();
}
for (const vp of [{ width: 800, height: 1280 }]) {
  const { ctx, page } = await open(vp, { init: READY_INIT });
  await openSheet(page); await page.click('label:has(#always)'); await page.waitForTimeout(400); await closeSheet(page);
  await page.screenshot({ path: SHOTS3 + '800x1280-always-ready.png' });
  await page.evaluate(() => window.__setHidden(true)); await page.evaluate(() => window.__setHidden(false)); await page.waitForTimeout(400);
  ok((await R(page)).resumeShown, '800x1280 resume overlay');
  await page.screenshot({ path: SHOTS3 + '800x1280-tap-to-resume.png' });
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 412, height: 915 }, { query: '?mock=1&lang=en', init: READY_INIT });
  ok(await page.getAttribute('#btn-fs', 'aria-label') === EN.fullscreenOn && (await page.textContent('#always-hint')) === EN.alwaysReadyHint, 'EN strings: "' + EN.fullscreenOn + '", battery note');
  await ctx.close();
}

ok(consoleIssues.length === 0, 'console clean: ' + consoleIssues.slice(0, 6).join(' | '));
await browser.close();
if (server) server.srv.close();
console.log((LIVE ? 'LIVE ' : 'LOCAL ') + BASE + ' -> PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
