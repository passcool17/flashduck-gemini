// Dance mode: the mic hears the music's beat, fully on the device.
// Nothing is recorded, stored or sent: the audio only goes into an AnalyserNode, and only numbers come out.

// Beat detector (pure, testable): spectral flux of the bass band against an adaptive threshold.
export function createBeatDetector({ binHz, lowHz = [30, 170], minGapMs = 280, histLen = 45, k = 1.4 } = {}) {
  const a = Math.max(1, Math.floor(lowHz[0] / binHz)), b = Math.max(a + 1, Math.ceil(lowHz[1] / binHz));
  let prev = null, lastBeat = -1e9, level = 0;
  const hist = [], gaps = [];
  return {
    update(freq, rms, t) {
      let e = 0, flux = 0;
      const cur = new Float32Array(b - a + 1);
      for (let i = a; i <= b; i++) {
        const v = (freq[i] || 0) / 255; cur[i - a] = v; e += v;
        if (prev) { const d = v - prev[i - a]; if (d > 0) flux += d; }
      }
      prev = cur; e /= cur.length; flux /= cur.length;
      hist.push(flux); if (hist.length > histLen) hist.shift();
      const mean = hist.reduce((s, x) => s + x, 0) / hist.length;
      const sd = Math.sqrt(hist.reduce((s, x) => s + (x - mean) ** 2, 0) / hist.length);
      level += (Math.min(1, rms * 3.5) - level) * 0.15;
      let beat = false;
      if (hist.length >= 12 && flux > mean + k * sd + 0.012 && e > 0.06 && t - lastBeat > minGapMs) {
        const gap = t - lastBeat;
        if (gap < 2000) { gaps.push(gap); if (gaps.length > 10) gaps.shift(); }
        lastBeat = t; beat = true;
      }
      return { beat, energy: e, flux, level, bpm: bpmFrom(gaps), sinceBeat: t - lastBeat };
    },
  };
}
// Median gap -> BPM, folded into 70..180 so half- and double-time hits land on the felt tempo.
export function bpmFrom(gaps) {
  if (gaps.length < 3) return 0;
  const s = [...gaps].sort((x, y) => x - y), med = s[s.length >> 1];
  let bpm = 60000 / med;
  while (bpm > 180) bpm /= 2;
  while (bpm < 70) bpm *= 2;
  return Math.round(bpm);
}

// Mic + analyser controller. start() must come from a user action (it asks for the mic).
export function createDance({ onFrame, onBeat }) {
  let stream = null, ac = null, raf = 0, on = false;
  async function start() {
    if (on) return;
    if (!navigator.mediaDevices?.getUserMedia) { const e = new Error('noMic'); e.kind = 'noMic'; throw e; }
    try {
      // Music, not speech: turn the voice processing off so the bass reaches the analyser.
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    } catch (err) {
      const e = new Error(err.name); e.kind = (err.name === 'NotAllowedError' || err.name === 'SecurityError') ? 'micDenied' : (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') ? 'noMic' : 'audio';
      throw e;
    }
    ac = new AudioContext();
    if (ac.state === 'suspended') await ac.resume().catch(() => {});
    const src = ac.createMediaStreamSource(stream);
    const an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0;
    src.connect(an);   // not connected to the speakers: nothing is played back
    const freq = new Uint8Array(an.frequencyBinCount), wave = new Float32Array(an.fftSize);
    const det = createBeatDetector({ binHz: ac.sampleRate / an.fftSize });
    on = true;
    const tick = () => {
      if (!on) return;
      an.getByteFrequencyData(freq); an.getFloatTimeDomainData(wave);
      let sq = 0; for (let i = 0; i < wave.length; i++) sq += wave[i] * wave[i];
      const r = det.update(freq, Math.sqrt(sq / wave.length), performance.now());
      onFrame?.(r); if (r.beat) onBeat?.(r);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    on = false; cancelAnimationFrame(raf);
    stream?.getTracks().forEach((t) => t.stop()); stream = null;
    ac?.close().catch(() => {}); ac = null;
  }
  return { start, stop, get on() { return on; } };
}
