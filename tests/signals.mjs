// Generated test signals used as the Dance mode "mic" (beat lab + e2e).
export const SIGNAL_INIT = ({ kind }) => {
  window.__gum = []; window.__danceTracks = [];
  const md = navigator.mediaDevices; const orig = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    const music = !!(c && c.audio && c.audio.echoCancellation === false);
    window.__gum.push(music ? 'dance' : 'talk');
    if (!music) return orig(c);
    const ac = new AudioContext(); const dst = ac.createMediaStreamDestination(); const t0 = ac.currentTime + 0.05; const N = 160;
    const noiseBuf = (secs, amp) => { const b = ac.createBuffer(1, ac.sampleRate * secs, ac.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * amp; return b; };
    const loopNoise = (amp, out) => { const s = ac.createBufferSource(); s.buffer = noiseBuf(2, amp); s.loop = true; s.connect(out); s.start(); return s; };
    const kick = (period, gainPeak = 0.9) => {
      const o = ac.createOscillator(); o.frequency.value = 60; const g = ac.createGain(); g.gain.value = 0.0001; o.connect(g); g.connect(dst); o.start();
      for (let i = 0; i < N; i++) { const t = t0 + i * period; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gainPeak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.005, t + 0.16); }
    };
    if (kind === 'pulse120') kick(0.5);
    if (kind === 'pulse90') kick(60 / 90);
    if (kind === 'noise002') loopNoise(0.002, dst);
    if (kind === 'noise01') loopNoise(0.01, dst);
    if (kind === 'speech') {
      // loud syllables, about 4.5 per second, irregular: voiced buzz 220 Hz + breath noise through a formant band, sharp onsets, no deep bass
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 220;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
      const g = ac.createGain(); g.gain.value = 0.0001; o.connect(bp); loopNoise(0.3, bp); bp.connect(g); g.connect(dst); o.start();
      let t = t0;
      for (let i = 0; i < N * 2; i++) { const len = 0.12 + Math.random() * 0.1; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.7, t + 0.012); g.gain.setValueAtTime(0.6, t + len * 0.7); g.gain.exponentialRampToValueAtTime(0.002, t + len); o.frequency.setValueAtTime(180 + Math.random() * 90, t); t += len + 0.05 + Math.random() * 0.12; }
    }
    if (kind === 'clicks3k') {
      const o = ac.createOscillator(); o.frequency.value = 3000; const g = ac.createGain(); g.gain.value = 0; o.connect(g); g.connect(dst); o.start();
      for (let i = 0; i < N; i++) { const t = t0 + i * 0.5; g.gain.setValueAtTime(0.6, t); g.gain.setValueAtTime(0, t + 0.08); }
    }
    if (kind === 'music') {
      // kick on 1-2-3-4 at 118 BPM + off-beat hi-hat + a sustained chord pad
      kick(60 / 118, 0.8);
      const hh = ac.createGain(); hh.gain.value = 0.0001; const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000; loopNoise(0.5, hp); hp.connect(hh); hh.connect(dst);
      for (let i = 0; i < N; i++) { const t = t0 + i * (60 / 118) + 30 / 118; hh.gain.setValueAtTime(0.0001, t); hh.gain.linearRampToValueAtTime(0.5, t + 0.003); hh.gain.exponentialRampToValueAtTime(0.002, t + 0.06); }
      const pad = ac.createGain(); pad.gain.value = 0.08; pad.connect(dst);
      for (const f of [261.6, 329.6, 392]) { const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(pad); o.start(); }
    }
    window.__danceTracks.push(...dst.stream.getAudioTracks());
    return dst.stream;
  };
};

