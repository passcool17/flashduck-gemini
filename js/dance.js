// Dance mode: the mic hears the music's beat, fully on the device.
// Nothing is recorded, stored or sent: the audio only goes into an AnalyserNode, and only numbers come out.

// Beat detector (pure, testable). Input: the analyser's spectrum in dB (getFloatFrequencyData).
// A beat = a sudden rise of bass energy (30-170 Hz spectral flux) that
//  1) beats the recent average by k standard deviations (adaptive threshold),
//  2) is loud enough: bass peak above an absolute floor and well above the room's own noise floor (gate),
//  3) is mostly bass: bass flux clearly larger than mid flux (300-5000 Hz), so claps and clicks don't count,
//     and larger than the low-mid flux (180-600 Hz), where a voice's harmonics sit (a kick has almost nothing there).
export function createBeatDetector({ binHz, lowHz = [30, 140], midHz = [300, 5000], minGapMs = 280, histLen = 45, k = 1.4,
  absFloorDb = -58, aboveFloorDb = 12, bassOverMid = 2, lowMidHz = [180, 600], bassOverLowMid = 3 } = {}) {
  const a = Math.max(1, Math.floor(lowHz[0] / binHz)), b = Math.max(a + 1, Math.ceil(lowHz[1] / binHz));
  const ma = Math.floor(midHz[0] / binHz), mb = Math.ceil(midHz[1] / binHz);
  const la = Math.floor(lowMidHz[0] / binHz), lb = Math.ceil(lowMidHz[1] / binHz);
  let prevB = null, prevM = null, prevL = null, lastBeat = -1e9, level = 0, floorDb = -100;
  const hist = [], gaps = [];
  const mag = (db) => (Number.isFinite(db) ? Math.pow(10, db / 20) : 0);
  return {
    update(spec, rms, t) {
      const curB = new Float32Array(b - a + 1), curM = new Float32Array(mb - ma + 1);
      let peakDb = -200, fluxB = 0, fluxM = 0;
      for (let i = a; i <= b; i++) { const d = spec[i]; if (d > peakDb) peakDb = d; const m = mag(d); curB[i - a] = m; if (prevB) { const x = m - prevB[i - a]; if (x > 0) fluxB += x; } }
      for (let i = ma; i <= mb; i++) { const m = mag(spec[i]); curM[i - ma] = m; if (prevM) { const x = m - prevM[i - ma]; if (x > 0) fluxM += x; } }
      const curL = new Float32Array(lb - la + 1); let fluxL = 0;
      for (let i = la; i <= lb; i++) { const m = mag(spec[i]); curL[i - la] = m; if (prevL) { const x = m - prevL[i - la]; if (x > 0) fluxL += x; } }
      prevB = curB; prevM = curM; prevL = curL; fluxL /= curL.length;
      fluxB /= curB.length; fluxM /= curM.length;
      // room noise floor of the bass peak: follows quickly down, slowly up
      floorDb += (peakDb - floorDb) * (peakDb < floorDb ? 0.2 : 0.004);
      hist.push(fluxB); if (hist.length > histLen) hist.shift();
      const mean = hist.reduce((s, x) => s + x, 0) / hist.length;
      const sd = Math.sqrt(hist.reduce((s, x) => s + (x - mean) ** 2, 0) / hist.length);
      level += (Math.min(1, rms * 3.5) - level) * 0.15;
      const loud = peakDb > absFloorDb && peakDb > floorDb + aboveFloorDb;
      const bassy = fluxB > bassOverMid * fluxM && fluxB > bassOverLowMid * fluxL;
      let beat = false;
      if (hist.length >= 12 && fluxB > mean + k * sd && loud && bassy && t - lastBeat > minGapMs) {
        const gap = t - lastBeat;
        if (gap < 2000) { gaps.push(gap); if (gaps.length > 10) gaps.shift(); }
        lastBeat = t; beat = true;
      }
      return { beat, energy: peakDb, flux: fluxB, fluxLowMid: fluxL, fluxMid: fluxM, floorDb, level, bpm: bpmFrom(gaps), sinceBeat: t - lastBeat };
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
    const freq = new Float32Array(an.frequencyBinCount), wave = new Float32Array(an.fftSize);
    const det = createBeatDetector({ binHz: ac.sampleRate / an.fftSize });
    on = true;
    const tick = () => {
      if (!on) return;
      an.getFloatFrequencyData(freq); an.getFloatTimeDomainData(wave);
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
