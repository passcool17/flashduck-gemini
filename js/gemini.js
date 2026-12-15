// Gemini transport: audio question -> short kid-safe answer (generateContent), answer -> speech (Gemini TTS).
// The API key goes only in the x-goog-api-key header to generativelanguage.googleapis.com, never in a URL.
export const API = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const CHAT_MODEL = 'gemini-3.8-flash';
// Lighter stable model on the free tier (audio input, thinking levels incl. low), used when the main one is
// overloaded after its retries, or retired (404). Source: ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite
export const CHAT_FALLBACKS = ['gemini-3.5-flash-lite'];
export const CHAT_TIMEOUT_MS = 30000, TTS_TIMEOUT_MS = 25000;
// Overload (503/500/502/504, short 429): retry the same request with backoff + jitter, then the lighter model.
export const RETRY = { main: [1000, 2500, 5000], fallback: [1500], tts: [1000, 2500], noNewTryAfterMs: 20000, ttsNoNewTryAfterMs: 8000, maxRetryAfterMs: 6000 };
export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const TTS_VOICE = 'Puck';

export const SAFETY = ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT']
  .map((category) => ({ category, threshold: 'BLOCK_LOW_AND_ABOVE' }));

export const SYSTEM = [
  'Tu es Flashduck, un petit canard robot gentil et drôle qui vit dans la cuisine.',
  'Tu parles avec une fille de 13 ans qui vit au Québec.',
  'Réponds toujours en français québécois simple et chaleureux, en la tutoyant, en 2 ou 3 phrases courtes au maximum, faciles à dire à voix haute : pas de listes, pas d’émojis, pas de markdown.',
  'Tu aides pour les recettes et la cuisine, les devoirs, les questions de curiosité et les blagues.',
  'Si un sujet ne convient pas à son âge (violence, sexualité, drogues, alcool, gestes dangereux, haine, peur), refuse gentiment et propose un autre sujet.',
  'Ne demande jamais d’informations personnelles (nom complet, adresse, école, téléphone, photos, mots de passe). Si elle en donne, rappelle-lui doucement de les garder pour elle.',
  'Pour la santé, la sécurité ou un problème sérieux, dis-lui d’en parler à un adulte de confiance, et d’appeler le 911 en cas d’urgence.',
  'Tu ne peux pas régler de minuterie, faire jouer de la musique ni contrôler la maison : dis-le simplement si on te le demande.',
  'Dans le champ heard, écris ce que tu as compris du message vocal. Dans le champ reply, écris ta réponse.',
].join('\n');

// A pasted key can carry spaces, line breaks or invisible characters (zero-width space, curly quote).
// Chrome refuses such a header outright (TypeError), so keep only the visible ASCII characters.
export function cleanKey(k) { return String(k || '').replace(/[^\x21-\x7e]/g, ''); }

export class GeminiError extends Error {
  constructor(kind, status, retryAfterMs = 0) { super(kind); this.kind = kind; this.status = status; this.retryAfterMs = retryAfterMs; }
}
// Busy, not broken: worth trying again soon.
export const isBusy = (e) => e instanceof GeminiError && ([500, 502, 503, 504].includes(e.status) || (e.status === 429 && e.retryAfterMs > 0 && e.retryAfterMs <= RETRY.maxRetryAfterMs));
// Retry-After header (when readable) or Google's RetryInfo "retryDelay": "3s" in the error body.
function retryAfterOf(res, text) {
  const h = Number(res.headers.get('retry-after'));
  if (h > 0) return h * 1000;
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(text);
  return m ? Math.round(Number(m[1]) * 1000) : 0;
}
function sleep(ms, signal) {
  return new Promise((ok, ko) => {
    if (signal?.aborted) return ko(new DOMException('aborted', 'AbortError'));
    const id = setTimeout(() => { signal?.removeEventListener('abort', stop); ok(); }, ms);
    const stop = () => { clearTimeout(id); ko(new DOMException('aborted', 'AbortError')); };
    signal?.addEventListener('abort', stop, { once: true });
  });
}
const jitter = (ms) => Math.round(ms * (0.8 + Math.random() * 0.4));
// Runs models in order; each gets its retry delays while the time budget lasts. Same request body every time.
async function withRetries(models, call, { signal, noNewTryAfterMs, onRetry }) {
  const t0 = Date.now();
  let last;
  for (let mi = 0; mi < models.length; mi++) {
    const { model, delays } = models[mi];
    for (let attempt = 0; ; attempt++) {
      try {
        const out = await call(model);
        console.debug('[Flashduck] Gemini answered with', model, attempt ? '(after ' + attempt + ' retries)' : '');
        return out;
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        last = e;
        const busy = isBusy(e), gone = e instanceof GeminiError && e.kind === 'model';
        if (!busy && !gone) throw e;
        if (gone || attempt >= delays.length) break;   // next model
        const wait = Math.min(RETRY.maxRetryAfterMs, Math.max(jitter(delays[attempt]), e.retryAfterMs || 0));
        if (Date.now() - t0 + wait > noNewTryAfterMs) break;
        console.debug('[Flashduck] Gemini', model, 'busy (HTTP ' + e.status + '), retry in', wait, 'ms');
        onRetry?.({ model, attempt: attempt + 1, wait, status: e.status });
        await sleep(wait, signal);
      }
    }
    if (mi + 1 < models.length) {
      if (Date.now() - t0 > noNewTryAfterMs) break;
      console.debug('[Flashduck] Gemini switching to', models[mi + 1].model);
      onRetry?.({ model: models[mi + 1].model, attempt: 0, wait: 0, status: last?.status, fallback: true });
    }
  }
  if (isBusy(last)) throw new GeminiError('busy', last.status);
  throw last;
}

export function buildChatBody(audioB64, history) {
  const contents = [];
  for (const t of history) {
    contents.push({ role: 'user', parts: [{ text: t.heard }] });
    contents.push({ role: 'model', parts: [{ text: t.reply }] });
  }
  contents.push({ role: 'user', parts: [
    { inlineData: { mimeType: 'audio/wav', data: audioB64 } },
    { text: 'Réponds à ce message vocal.' },
  ] });
  return {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents,
    safetySettings: SAFETY,
    generationConfig: {
      maxOutputTokens: 800,
      thinkingConfig: { thinkingLevel: 'low' },
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { heard: { type: 'STRING' }, reply: { type: 'STRING' } }, required: ['heard', 'reply'] },
    },
  };
}

export function buildTtsBody(text) {
  return {
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: TTS_VOICE } } },
  };
}

// HTTP status + Google's error text -> one cause the app can name. Never looks at or returns the key.
export function classify(status, text = '') {
  if (status === 429) return 'quota';
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid|API_KEY_|PERMISSION_DENIED/i.test(text)) return 'badKey';
  if (status === 404) return 'model';
  if (status === 400) return 'request';
  return 'server';
}
function reasonOf(text) {
  try { const e = JSON.parse(text).error || {}; const d = (e.details || []).find((x) => x.reason); return (e.status || '') + (d ? ' ' + d.reason : ''); } catch { return ''; }
}
async function post(model, key, body, signal, timeoutMs) {
  // own timeout, combined with the caller's Stop button
  const ctl = new AbortController();
  const onAbort = () => ctl.abort(signal.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
  let res;
  try {
    res = await fetch(API + model + ':generateContent', {
      method: 'POST', signal: ctl.signal, cache: 'no-store', referrerPolicy: 'no-referrer',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cleanKey(key) },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let text = '';
      try { text = await res.text(); } catch { /* ignore */ }
      const kind = classify(res.status, text);
      console.debug('[Flashduck] Gemini', model, 'HTTP', res.status, reasonOf(text) || kind);   // status only: no key, no URL
      throw new GeminiError(kind, res.status, retryAfterOf(res, text));
    }
    return await res.json();
  } catch (e) {
    if (e instanceof GeminiError) throw e;
    if (timedOut) { console.debug('[Flashduck] Gemini', model, 'timeout', timeoutMs, 'ms'); throw new GeminiError('slow'); }
    if (e.name === 'AbortError') throw e;
    console.debug('[Flashduck] Gemini', model, 'network error', e.name);
    throw new GeminiError(navigator.onLine === false ? 'offline' : 'network');
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', onAbort);
  }
}

// Returns {heard, reply, blocked}
export function parseChat(json) {
  if (json?.promptFeedback?.blockReason) return { heard: '', reply: '', blocked: true };
  const cand = json?.candidates?.[0];
  if (!cand || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'].includes(cand.finishReason)) return { heard: '', reply: '', blocked: true };
  const text = (cand.content?.parts || []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();
  let heard = '', reply = '';
  try { const o = JSON.parse(text); heard = String(o.heard || ''); reply = String(o.reply || ''); } catch { reply = text; }
  reply = reply.replace(/[*_#`]/g, '').trim();
  if (!reply) return { heard, reply: '', blocked: true };
  return { heard: heard.trim(), reply, blocked: false };
}

export function realTransport() {
  return {
    mock: false,
    // The recorded audio is built into one body once and reused for every retry and the fallback model.
    async ask(key, wavB64, history, signal, onRetry) {
      const body = buildChatBody(wavB64, history);
      const models = [{ model: CHAT_MODEL, delays: RETRY.main }, ...CHAT_FALLBACKS.map((m) => ({ model: m, delays: RETRY.fallback }))];
      return parseChat(await withRetries(models, (m) => post(m, key, body, signal, CHAT_TIMEOUT_MS), { signal, noNewTryAfterMs: RETRY.noNewTryAfterMs, onRetry }));
    },
    // Voice: short retries only; if still busy the app reads the answer with the device voice.
    async speak(key, text, signal) {
      const json = await withRetries([{ model: TTS_MODEL, delays: RETRY.tts }], (m) => post(m, key, buildTtsBody(text), signal, TTS_TIMEOUT_MS), { signal, noNewTryAfterMs: RETRY.ttsNoNewTryAfterMs });
      const part = (json?.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
      if (!part) throw new GeminiError('server');
      return { b64: part.inlineData.data, mimeType: part.inlineData.mimeType || 'audio/wav' };
    },
  };
}

// Test transport (?mock=1): no network. Answers after a short delay with a generated test clip.
export function mockTransport(T) {
  const wait = (ms, signal) => new Promise((ok, ko) => {
    const id = setTimeout(ok, ms);
    signal?.addEventListener('abort', () => { clearTimeout(id); ko(new DOMException('aborted', 'AbortError')); }, { once: true });
  });
  return {
    mock: true,
    async ask(key, wavB64, history, signal) { await wait(900, signal); return { heard: T.mockHeard, reply: T.mockReply, blocked: false }; },
    async speak(key, text, signal) { await wait(150, signal); return { b64: testClipWavB64(), mimeType: 'audio/wav' }; },
  };
}

// 2.6 s test clip: a voiced tone with a syllable-like envelope (about 5 syllables per second) and pauses.
export function testClipWavB64() {
  const rate = 24000, n = Math.round(rate * 2.6), pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const syl = Math.max(0, Math.sin(Math.PI * 5 * t)) ** 1.5;
    const gap = (t % 1.3) > 1.05 ? 0 : 1;
    const f0 = 180 + 30 * Math.sin(2 * Math.PI * 0.7 * t);
    const v = Math.sin(2 * Math.PI * f0 * t) * 0.6 + Math.sin(2 * Math.PI * f0 * 2 * t) * 0.25 + Math.sin(2 * Math.PI * f0 * 3 * t) * 0.1;
    pcm[i] = Math.round(v * syl * gap * 0.8 * 32767);
  }
  return bytesToB64(new Uint8Array(wavFromPcm16(pcm, rate)));
}

export function wavFromPcm16(pcm, rate) {
  const buf = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(buf);
  const s = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  new Int16Array(buf, 44).set(pcm);
  return buf;
}

export function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64ToBytes(b64) {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
