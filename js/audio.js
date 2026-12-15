// Microphone recorder (WAV 16 kHz + level + simple voice detection), reply player with level, device voice fallback.
import { wavFromPcm16, bytesToB64, b64ToBytes } from './gemini.js';

let ctx = null;
export function audioCtx() {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export class MicError extends Error { constructor(kind) { super(kind); this.kind = kind; } }

// opts: onLevel(0..1), onAutoStop(reason) where reason = 'silence' | 'nospeech' | 'max'
export async function startRecorder({ onLevel, onAutoStop, maxMs = 15000, noSpeechMs = 7000, silenceMs = 1300 }) {
  if (!navigator.mediaDevices?.getUserMedia) throw new MicError('noMic');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  } catch (e) {
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') throw new MicError('micDenied');
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') throw new MicError('noMic');
    throw new MicError('audio');
  }
  const ac = audioCtx();
  try { await ac.audioWorklet.addModule('js/rec-worklet.js'); } catch { stream.getTracks().forEach((t) => t.stop()); throw new MicError('audio'); }
  const src = ac.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ac, 'flashduck-rec');
  const mute = ac.createGain(); mute.gain.value = 0;
  src.connect(node); node.connect(mute); mute.connect(ac.destination);
  const chunks = []; let total = 0;
  const t0 = performance.now(); let spoke = false, lastVoice = t0, noise = 0.01, level = 0, done = false;
  node.port.onmessage = (ev) => {
    if (done) return;
    const f = ev.data; chunks.push(f); total += f.length;
    let sum = 0; for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    const rms = Math.sqrt(sum / f.length);
    if (!spoke) noise = noise * 0.95 + rms * 0.05;
    const now = performance.now();
    if (rms > Math.max(0.02, noise * 3)) { if (now - t0 > 250) spoke = true; lastVoice = now; }
    const target = Math.min(1, rms * 6);
    level += (target - level) * (target > level ? 0.5 : 0.15);
    onLevel?.(level);
    if (now - t0 > maxMs) auto('max');
    else if (!spoke && now - t0 > noSpeechMs) auto('nospeech');
    else if (spoke && now - lastVoice > silenceMs) auto('silence');
  };
  function auto(reason) { if (!done) onAutoStop?.(reason); }
  function cleanup() {
    done = true; node.port.onmessage = null;
    try { src.disconnect(); node.disconnect(); mute.disconnect(); } catch { /* already */ }
    stream.getTracks().forEach((t) => t.stop());
  }
  return {
    get spoke() { return spoke; },
    cancel() { cleanup(); },
    stop() {
      cleanup();
      const ratio = ac.sampleRate / 16000, n = Math.floor(total / ratio), pcm = new Int16Array(n);
      const all = new Float32Array(total); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
      for (let i = 0; i < n; i++) {
        const a = Math.floor(i * ratio), b = Math.min(total, Math.floor((i + 1) * ratio));
        let s = 0; for (let j = a; j < b; j++) s += all[j];
        const v = Math.max(-1, Math.min(1, s / Math.max(1, b - a)));
        pcm[i] = Math.round(v * 32767);
      }
      return { b64: bytesToB64(new Uint8Array(wavFromPcm16(pcm, 16000))), seconds: n / 16000, spoke };
    },
  };
}

function pcmToBuffer(ac, bytes, rate) {
  const n = Math.floor(bytes.length / 2), dv = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
  const buf = ac.createBuffer(1, n, rate), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = dv.getInt16(i * 2, true) / 32768;
  return buf;
}

// Plays Gemini audio and reports its level. Returns {done: Promise, stop()}.
export async function playAudio({ b64, mimeType }, onLevel) {
  const ac = audioCtx();
  const bytes = b64ToBytes(b64);
  const isWav = /wav/i.test(mimeType) || (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46);
  let buffer;
  if (isWav) buffer = await ac.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  else buffer = pcmToBuffer(ac, bytes, Number((/rate=(\d+)/.exec(mimeType) || [])[1]) || 24000);
  const src = ac.createBufferSource(); src.buffer = buffer;
  const an = ac.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.2;
  src.connect(an); an.connect(ac.destination);
  const data = new Float32Array(an.fftSize);
  let raf = 0, level = 0, stopped = false;
  const tick = () => {
    an.getFloatTimeDomainData(data);
    let sum = 0; for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const target = Math.min(1, Math.sqrt(sum / data.length) * 4.5);
    level += (target - level) * (target > level ? 0.6 : 0.25);
    onLevel(level);
    raf = requestAnimationFrame(tick);
  };
  const done = new Promise((ok) => { src.onended = () => { cancelAnimationFrame(raf); onLevel(0); ok(); }; });
  src.start(); tick();
  return { done, stop() { if (!stopped) { stopped = true; try { src.stop(); } catch { /* ended */ } } } };
}

// Device voice (speechSynthesis): the real level is not readable, so the beak follows a syllable rhythm.
export function speakDevice(text, lang, onLevel) {
  const synth = window.speechSynthesis;
  if (!synth) return { done: Promise.resolve(), stop() {} };
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === 'en' ? 'en-CA' : 'fr-CA'; u.rate = 1.02; u.pitch = 1.15;
  const voices = synth.getVoices();
  const v = voices.find((x) => x.lang === u.lang) || voices.find((x) => x.lang.startsWith(u.lang.slice(0, 2)));
  if (v) u.voice = v;
  let timer = 0, level = 0, target = 0, next = 0;
  const run = () => {
    const now = performance.now();
    if (now > next) { target = Math.random() < 0.15 ? 0.05 : 0.25 + Math.random() * 0.75; next = now + 90 + Math.random() * 80; }
    level += (target - level) * 0.45; onLevel(level);
    timer = requestAnimationFrame(run);
  };
  let started = false;
  const done = new Promise((ok) => {
    let finished = false;
    const end = () => { if (finished) return; finished = true; cancelAnimationFrame(timer); clearTimeout(guard); onLevel(0); ok(); };
    u.onend = end; u.onerror = end;
    u.onstart = () => { started = true; next = 0; run(); };
    // Some devices never fire onstart (no voice installed): give up after 3 s, and never talk longer than 60 s.
    const guard = setTimeout(() => { if (!started) end(); }, 3000);
    setTimeout(end, 60000);
  });
  synth.cancel(); synth.speak(u);
  return { done, stop() { synth.cancel(); } };
}
