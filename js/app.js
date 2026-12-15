// Flashduck: talk with Gemini, a robot duck face that listens, thinks and talks.
import { T, LANG } from './strings.js';
import { createFace } from './face-duck.js';
import { realTransport, mockTransport, GeminiError, cleanKey } from './gemini.js';
import { startRecorder, playAudio, speakDevice, audioCtx, MicError } from './audio.js';
import { createDance } from './dance.js';

export const VERSION = '1.2.0';
const params = new URLSearchParams(location.search);
const MOCK = params.get('mock') === '1';
const K_KEY = 'flashduck.key', K_VOICE = 'flashduck.voice', K_KEEP = 'flashduck.keepHistory', K_HIST = 'flashduck.history', K_HF = 'flashduck.handsFree';
const $ = (id) => document.getElementById(id);
const buzz = () => navigator.vibrate?.(10);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- texts ----------
document.documentElement.lang = LANG;
document.title = T.appTitle;
for (const el of document.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];
for (const el of document.querySelectorAll('[data-t-label]')) el.setAttribute('aria-label', T[el.dataset.tLabel]);
$('version').textContent = T.version + ' ' + VERSION;
if (MOCK) $('mock-badge').hidden = false;

// ---------- face + state bus ----------
const face = createFace($('face'), { reducedMotion: reduced });
let state = '', level = 0, lastLevelEmit = 0;
// Phase 2 hook: window 'stateChanged' CustomEvent, detail = { state, level, changed, at }.
// changed=true on a state change; level-only updates (changed=false) at most 10 per second.
function emit(changed) {
  window.dispatchEvent(new CustomEvent('stateChanged', { detail: { state, level: Math.round(level * 100) / 100, changed, at: Date.now() } }));
}
function setState(s) {
  if (s === state) return;
  state = s; level = 0;
  face.setState(s); face.setLevel(0);
  document.body.dataset.state = s;
  const label = { idle: T.talk, listening: T.send, thinking: T.stop, talking: T.stop }[s];
  $('talk-label').textContent = label;
  $('talk').setAttribute('aria-pressed', s === 'idle' ? 'false' : 'true');
  $('talk-hint').textContent = { idle: T.talkHintIdle, listening: T.talkHintListening, thinking: T.talkHintThinking, talking: T.talkHintTalking }[s];
  setStatus({ idle: T.stIdle, listening: T.stListening, thinking: T.stThinking, talking: T.stTalking }[s]);
  if (s === 'idle') { scheduleWakeRelease(); resumeDanceSoon(); } else keepAwake();
  emit(true);
}
function setLevel(v) {
  level = v; face.setLevel(v);
  const now = performance.now();
  if (now - lastLevelEmit > 100) { lastLevelEmit = now; emit(false); }
}
window.flashduck = { get state() { return state; }, get level() { return level; }, face, VERSION, mock: MOCK };

// ---------- status, alerts, bubble ----------
function setStatus(t) { $('status').textContent = t; }
function showAlert(kind, code) {
  if (kind === 'offline' && !$('offline').hidden) { nudgeOffline(); return; }
  const withCode = (t) => (code ? t.replace('{code}', code) : T.errServerNoCode);
  const msg = { noKey: T.errNoKey, offline: T.errOffline, micDenied: T.errMicDenied, noMic: T.errNoMic, quota: T.errQuota, badKey: T.errBadKey, model: T.errModel, busy: T.errBusy, slow: T.errSlow, network: T.errNetwork, request: withCode(T.errRequest), server: withCode(T.errServer), audio: T.errAudio }[kind] || withCode(T.errServer);
  $('alert-text').textContent = msg;
  $('alert').dataset.kind = kind;
  $('alert').dataset.code = code || '';
  $('alert-settings').hidden = !(kind === 'noKey' || kind === 'badKey');
  $('alert').hidden = false;
}
// Offline banner already says it: make it pulse and re-announce it instead of a second copy.
function nudgeOffline() {
  hideAlert();
  const b = $('offline'), t = b.querySelector('span');
  b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge');
  b.dataset.nudged = String(Number(b.dataset.nudged || 0) + 1);
  t.textContent = ''; requestAnimationFrame(() => { t.textContent = T.errOffline; });
  buzz();
}
function hideAlert() { $('alert').hidden = true; }
$('alert-ok').addEventListener('click', () => { hideAlert(); buzz(); });
$('alert-settings').addEventListener('click', () => { hideAlert(); openSheet(); });
function showBubble(heard, reply) {
  const set = () => {
    $('heard').hidden = !heard; $('heard-text').textContent = heard || '';
    $('reply').textContent = reply || '';
    $('bubble').hidden = !reply && !heard;
  };
  if (document.startViewTransition && !reduced) document.startViewTransition(set); else set();
}

// ---------- online / offline ----------
function renderNet() { $('offline').hidden = navigator.onLine !== false; }
addEventListener('online', renderNet); addEventListener('offline', renderNet); renderNet();

// ---------- wake lock ----------
let wake = null, wakeTimer = 0;
const wakeSupported = 'wakeLock' in navigator;
async function keepAwake() {
  clearTimeout(wakeTimer);
  if (wake) return true;
  if (!wakeSupported || document.hidden) return false;
  try { const w = await navigator.wakeLock.request('screen'); wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; }); return true; } catch { wake = null; return false; }
}
function scheduleWakeRelease() {
  clearTimeout(wakeTimer);
  wakeTimer = setTimeout(() => { if (state === 'idle' && !handsFree() && !dance.on && !alwaysReady()) releaseWake(); }, 30000);
}
function releaseWake() { clearTimeout(wakeTimer); const w = wake; wake = null; w?.release().catch(() => {}); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && state !== 'idle') keepAwake(); });

// ---------- conversation ----------
const transport = MOCK ? mockTransport(T) : realTransport();
let session = [], lastTurnAt = 0, rec = null, abort = null, player = null, run = 0;
const getKey = () => cleanKey(localStorage.getItem(K_KEY));
const handsFree = () => $('handsfree').checked;

async function startListening() {
  if (document.hidden) return;   // the mic is never opened for a hidden page
  hideAlert();
  if (navigator.onLine === false) { showAlert('offline'); return; }
  if (!getKey() && !MOCK) { showAlert('noKey'); return; }
  pauseDance();   // Talk needs the mic: the dance listener lets go of it first
  audioCtx();
  const my = ++run;
  try {
    rec = await startRecorder({
      onLevel: (v) => { if (state === 'listening' && my === run) setLevel(v); },
      onAutoStop: (why) => { if (my !== run || state !== 'listening') return; if (why === 'nospeech') cancelListening(true); else send(); },
    });
  } catch (e) {
    rec = null; setState('idle');
    showAlert(e instanceof MicError ? e.kind : 'audio'); return;
  }
  if (my !== run || document.hidden) { rec.cancel(); rec = null; if (my === run) { run++; setState('idle'); } return; }
  setState('listening');
}
function cancelListening(notHeard) {
  run++; rec?.cancel(); rec = null; setState('idle');
  if (notHeard) setStatus(T.stNotHeard);
}
async function send() {
  if (!rec) return;
  const r = rec; rec = null;
  const audio = r.stop();
  if (!audio.spoke || audio.seconds < 0.4) { run++; setState('idle'); setStatus(T.stNotHeard); return; }
  const my = ++run;
  setState('thinking');
  abort = new AbortController();
  if (Date.now() - lastTurnAt > 10 * 60 * 1000) session = [];
  let ans;
  try {
    ans = await transport.ask(getKey(), audio.b64, session.slice(-6), abort.signal, () => { if (my === run && state === 'thinking') setStatus(T.stRetrying); });
  } catch (e) {
    if (e.name === 'AbortError' || my !== run) return;
    setState('idle'); showAlert(e instanceof GeminiError ? e.kind : 'server', e?.status); return;
  }
  if (my !== run) return;
  const reply = ans.blocked ? T.blockedReply : ans.reply;
  const heard = ans.blocked ? '' : ans.heard;
  if (!ans.blocked) { session.push({ heard: heard || '…', reply }); lastTurnAt = Date.now(); saveHistory(heard, reply); }
  showBubble(heard, reply);
  await speak(reply, my);
  if (my !== run) return;
  setState('idle');
  if (handsFree() && !document.hidden) startListening();
}
async function speak(text, my) {
  const useDevice = localStorage.getItem(K_VOICE) === 'device';
  let clip = null;
  if (!useDevice) {
    try { clip = await transport.speak(getKey(), text, abort?.signal); } catch (e) { if (e.name === 'AbortError') return; clip = null; }
  }
  if (my !== run) return;
  setState('talking');
  try {
    player = clip ? await playAudio(clip, (v) => { if (my === run) setLevel(v); }) : null;
  } catch { player = null; }
  if (!player) player = speakDevice(text, LANG, (v) => { if (my === run) setLevel(v); });
  await player.done;
  player = null;
}
function stopAll() {
  run++; abort?.abort(); abort = null; player?.stop(); player = null; rec?.cancel(); rec = null;
  setState('idle');
}
$('talk').addEventListener('click', () => {
  buzz();
  if (state === 'idle') startListening();
  else if (state === 'listening') send();
  else stopAll();
});

// ---------- hands-free ----------
$('handsfree').checked = localStorage.getItem(K_HF) === '1';
$('handsfree').addEventListener('change', () => { localStorage.setItem(K_HF, handsFree() ? '1' : '0'); buzz(); });

// ---------- dance mode (phase 2, option A0) ----------
// The mic only feeds an AnalyserNode on this device to find the beat. Nothing is recorded, stored or sent.
// Always OFF at start, so the mic is only asked for after a tap on the switch.
let danceStarting = false, lastDanceText = 0, danceLast = null;
const dance = createDance({
  onFrame: (r) => {
    danceLast = r;
    face.setDanceLevel(r.level);
    const now = performance.now();
    if (state !== 'idle' || now - lastDanceText < 1000) return;
    lastDanceText = now;
    setStatus(r.sinceBeat < 2500 ? (r.bpm ? T.stDanceBpm.replace('{bpm}', r.bpm) : T.stDanceGo) : T.stDanceWait);
  },
  onBeat: (r) => { if (state === 'idle') face.beat(Math.min(1, 0.4 + r.level)); },
});
const danceWanted = () => $('dance').checked;
async function startDance() {
  if (dance.on || danceStarting || state !== 'idle' || document.hidden) return;
  danceStarting = true;
  try { await dance.start(); } catch (e) {
    danceStarting = false; $('dance').checked = false; face.setDance(false); showAlert(e.kind || 'audio'); return;
  }
  danceStarting = false;
  if (state !== 'idle' || !danceWanted() || document.hidden) { dance.stop(); return; }
  face.setDance(true); lastDanceText = 0; setStatus(T.stDanceWait); keepAwake();
}
function pauseDance() { if (dance.on) dance.stop(); face.setDance(false); }
function resumeDanceSoon() {
  // after a conversation: back to dancing, unless hands-free already started listening again
  setTimeout(() => { if (danceWanted() && state === 'idle' && !rec) startDance(); }, 700);
}
$('dance').checked = false;
$('dance').addEventListener('change', () => {
  buzz(); hideAlert();
  if (danceWanted()) startDance();
  else { pauseDance(); if (state === 'idle') { setStatus(T.stIdle); scheduleWakeRelease(); } }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseDance();
  else if (danceWanted() && state === 'idle') startDance();
});
// pagehide also fires when the tab is closed or put in the back/forward cache, sometimes without visibilitychange
addEventListener('pagehide', pauseDance);
addEventListener('pageshow', (e) => { if (e.persisted && danceWanted() && state === 'idle' && !document.hidden) startDance(); });
window.flashduck.dance = { get last() { return danceLast; }, get on() { return dance.on; }, get wanted() { return danceWanted(); } };

// ---------- local history (optional) ----------
function saveHistory(heard, reply) {
  if (localStorage.getItem(K_KEEP) !== '1') return;
  const h = JSON.parse(localStorage.getItem(K_HIST) || '[]');
  h.push({ at: Date.now(), heard, reply });
  localStorage.setItem(K_HIST, JSON.stringify(h.slice(-50)));
}
function renderHistory() {
  const list = $('history-list'); list.replaceChildren();
  const h = JSON.parse(localStorage.getItem(K_HIST) || '[]');
  $('history-empty').hidden = h.length > 0;
  for (const t of h.slice().reverse()) {
    const li = document.createElement('li');
    const a = document.createElement('p'); a.className = 'h-you'; a.textContent = T.you + ' : ' + (t.heard || '…');
    const b = document.createElement('p'); b.className = 'h-duck'; b.textContent = T.duck + ' : ' + t.reply;
    li.append(a, b); list.append(li);
  }
}

// ---------- settings sheet ----------
const sheet = $('settings');
function renderKey(msg) {
  const has = !!getKey();
  $('key').value = '';
  $('key').placeholder = has ? T.keyPlaceholderSaved : T.keyPlaceholder;
  $('key-state').textContent = msg || (has ? T.keySaved : T.keyNone);
  $('key-delete').disabled = !has;
}
function openSheet() {
  renderKey(); renderHistory();
  $('voice').value = localStorage.getItem(K_VOICE) === 'device' ? 'device' : 'gemini';
  $('keep').checked = localStorage.getItem(K_KEEP) === '1';
  sheet.showModal();
}
function closeSheet() { $('key').value = ''; sheet.close(); }
$('btn-settings').addEventListener('click', () => { buzz(); openSheet(); });
$('sheet-close').addEventListener('click', closeSheet);
sheet.addEventListener('close', () => { $('key').value = ''; sheet.querySelector('.sheet-panel').style.transform = ''; });
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
$('key-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = cleanKey($('key').value);
  if (!v) { renderKey(T.keyEmpty); return; }
  localStorage.setItem(K_KEY, v); buzz(); renderKey(T.keySaved); hideAlert();
});
$('key-delete').addEventListener('click', () => { localStorage.removeItem(K_KEY); buzz(); renderKey(T.keyDeleted); });
$('voice').addEventListener('change', () => { localStorage.setItem(K_VOICE, $('voice').value); buzz(); });
$('keep').addEventListener('change', () => { localStorage.setItem(K_KEEP, $('keep').checked ? '1' : '0'); buzz(); });
$('history-clear').addEventListener('click', () => { localStorage.removeItem(K_HIST); buzz(); renderHistory(); $('history-empty').textContent = T.historyCleared; });

// swipe down to close the sheet
(() => {
  const panel = sheet.querySelector('.sheet-panel'), grip = sheet.querySelector('.sheet-head');
  let y0 = null, dy = 0;
  grip.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; y0 = e.clientY; dy = 0; grip.setPointerCapture(e.pointerId); panel.style.transition = 'none'; });
  grip.addEventListener('pointermove', (e) => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); panel.style.transform = 'translateY(' + dy + 'px)'; });
  const end = () => { if (y0 === null) return; y0 = null; panel.style.transition = ''; if (dy > 90) { buzz(); closeSheet(); } else panel.style.transform = ''; };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
})();

setState('idle');

// ---------- full screen + « Toujours prêt » (1.2.0) ----------
// Full screen needs a tap (user activation), so it is only ever asked from a click.
// The mic rule does not change: it stops as soon as the page is hidden (see visibilitychange below).
const fsSupported = !!(document.fullscreenEnabled && document.documentElement.requestFullscreen);
const isFs = () => !!document.fullscreenElement;
const fsBtn = $('btn-fs');
fsBtn.hidden = !fsSupported;   // iPhone Safari has no Fullscreen API for pages: no button
function renderFs() {
  const on = isFs();
  fsBtn.dataset.on = on ? '1' : '0';
  fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  fsBtn.setAttribute('aria-label', on ? T.fullscreenOff : T.fullscreenOn);
  if (on) hideResume();
}
async function enterFs() {
  if (!fsSupported) return false;
  if (isFs()) return true;
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); return true; } catch { return false; }
}
async function exitFs() { if (isFs()) { try { await document.exitFullscreen(); } catch { /* already out */ } } }
fsBtn.addEventListener('click', () => { buzz(); if (isFs()) exitFs(); else enterFs(); });
document.addEventListener('fullscreenchange', renderFs);
renderFs();

const alwaysReady = () => $('always').checked;
let resumeListen = false;
$('always').checked = false;   // always OFF at start: full screen and the screen lock need a tap
function setAlwaysNote(t) { $('always-note').textContent = t; $('always-note').hidden = !t; }
setAlwaysNote('');
function showResume() { $('resume').hidden = false; }
function hideResume() { $('resume').hidden = true; }
async function lockScreen() {
  if (!wakeSupported) { setAlwaysNote(T.wakeUnsupported); return false; }
  const ok = await keepAwake();
  setAlwaysNote(ok ? '' : T.wakeFailed);
  return ok;
}
async function enterAlwaysReady() {
  hideResume();
  await enterFs();
  await lockScreen();
  $('ready-badge').hidden = !alwaysReady();
}
$('always').addEventListener('change', async () => {
  buzz();
  if (alwaysReady()) { await enterAlwaysReady(); return; }
  $('ready-badge').hidden = true; hideResume(); setAlwaysNote(''); resumeListen = false;
  if (state === 'idle' && !handsFree() && !dance.on) releaseWake();
});
$('resume').addEventListener('click', async () => {
  buzz(); hideResume();
  await enterAlwaysReady();
  if (resumeListen && handsFree() && state === 'idle') startListening();
  resumeListen = false;
});
addEventListener('pagehide', () => { if (state === 'listening') cancelListening(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('resume').hidden) hideResume(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // never keep the mic when the page is hidden (screen off, other app, other tab)
    if (state === 'listening') { resumeListen = handsFree(); cancelListening(false); }
    return;
  }
  if (!alwaysReady()) { resumeListen = false; return; }
  lockScreen().then((ok) => {
    // full screen is lost when the page was hidden and can only come back from a tap
    if ((fsSupported && !isFs()) || (wakeSupported && !ok) || resumeListen) showResume();
  });
});
window.flashduck.ready = {
  get wake() { return !!wake; }, get fs() { return isFs(); }, get fsSupported() { return fsSupported; },
  get on() { return alwaysReady(); }, get resumeShown() { return !$('resume').hidden; },
};

// ---------- service worker: one reload when a new version takes over ----------
if ('serviceWorker' in navigator && !params.has('nosw')) {
  const had = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
