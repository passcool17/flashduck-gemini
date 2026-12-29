// Flashduck face renderer: XGO-Duck front view (white head, orange ring + dark camera lens, LED, slot,
// orange lower beak that opens with the audio level). Eye behaviour (state colours, pupil size, gaze,
// lids, blink timings) follows the Flashduck eye firmware (flashduck_display.cc, StyleFor / UpdateEye).
// 1.3.0: the picture is the "plus robot" duck of the Flashduck mini TV v0.3.1 (style ref style-v0.3-plus-robot.jpg):
// glossy white shell with panel seams, orange-ringed camera eye with a mechanical shutter, hinged orange bill,
// white feather tuft. Shapes and logic copied from the mini TV renderer (duck_render.h); the old XGO-Duck
// LED, slot and side cheeks are replaced by that look, the state colour now shows in the iris and the ring halo.
// Pluggable: any renderer with the same interface can replace this file.
//   const face = createFace(canvas, { reducedMotion });  face.setState(s); face.setLevel(0..1); face.destroy();
// States: 'idle' | 'listening' | 'thinking' | 'talking'.

// Flashduck StyleFor() (idle lids set to 0 in 1.1.1: the 0.32 sleepy lid looked half closed on the phone): upper lid, lower lid, pupil scale, gaze x, gaze y, move min/max ms, blink min/max ms, iris colour.
// thinking up 0.18 + tilt 0.45: the mini TV's focused tilted shutter.
const STYLE = {
  idle:      { up: 0.00, lo: 0.00, tilt: 0.00, pupil: 1.00, gx: 9,  gy: 5, mv: [1400, 3400], bl: [3000, 6500], col: [0xff, 0xb0, 0x00] },
  listening: { up: 0.00, lo: 0.00, tilt: 0.00, pupil: 1.35, gx: 3,  gy: 2, mv: [1500, 3000], bl: [5000, 9000], col: [0x9b, 0x7b, 0xff] },
  thinking:  { up: 0.18, lo: 0.02, tilt: 0.45, pupil: 0.70, gx: 12, gy: 3, mv: [900, 1400],  bl: [3000, 6500], col: [0x2f, 0xd0, 0xff] },
  talking:   { up: 0.10, lo: 0.02, tilt: 0.00, pupil: 1.15, gx: 11, gy: 5, mv: [400, 1000],  bl: [1600, 3000], col: [0xff, 0x5a, 0x2a] },
};
const DANCE = { up: 0.05, lo: 0.05, pupil: 1.15 };
export const STATES = Object.keys(STYLE);
const BLINK_CLOSE = 80, BLINK_HOLD = 35, BLINK_OPEN = 170;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Sprite geometry in the mini TV's 240x240 sprite pixels (duck_render.h RB_*).
const EX = 93.5, EY = 115.5, LENS = 26, RING = 35.5;
const HX = 150, HY = 158, AMAX = -28, SPLIT = 164;
const SC = 232 / 332;                       // old face-duck units -> sprite pixels
const PIVX = 120, PIVY = (252 - 146.5) * SC + 120;
// Atlas face/robot-duck.webp, 3 texels per sprite pixel: [atlas x, atlas y, sprite x, sprite y, w, h].
const K = 3;
const PART = {
  base: [0, 0, 30, 4, 180, 206], nobill: [180, 0, 30, 4, 180, 206],
  open: [0, 208, 32, 146, 126, 88], closed: [128, 208, 32, 146, 126, 23],
  openUp: [128, 233, 32, 146, 126, 23], iris: [256, 208, 73, 95, 41, 41],
};
export const FACE_ASSET = 'face/robot-duck.webp';
// View box around the duck, open bill, hop and notes.
export const VIEW = { x: 20, y: -4, w: 200, h: 240 };

let atlasPromise = null;
function loadAtlas() {
  if (!atlasPromise) {
    const img = new Image();
    img.decoding = 'async';
    img.src = new URL('../' + FACE_ASSET, import.meta.url).href;
    atlasPromise = img.decode().then(() => img);
  }
  return atlasPromise;
}
function part(g, img, p) {
  const [ax, ay, x, y, w, h] = p;
  g.drawImage(img, ax * K, ay * K, w * K, h * K, x - 0.5, y - 0.5, w, h);
}
function offscreen(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// Pre-rendered shutter blades (shaded dark plastic, brighter band near the edge, darker at the sides).
function blade(upper) {
  const S = 4, W = LENS * 2 + 8, H = upper ? 120 : 60;
  const c = offscreen(W * S, H * S), g = c.getContext('2d');
  const im = g.createImageData(c.width, c.height), d = im.data;
  for (let j = 0; j < c.height; j++) {
    const sd = upper ? H - (j + 0.5) / S : (j + 0.5) / S;   // depth from the blade edge
    for (let i = 0; i < c.width; i++) {
      const ex = (i + 0.5) / S - W / 2;
      let r, gg, b;
      if (upper) {
        const curve = 1 - 0.75 * Math.min(1, sd / (2 * LENS));
        const band = Math.exp(-((sd - 4.5) ** 2) / 5);
        const cxn = Math.max(-1.2, Math.min(1.2, ex / LENS)), cyl = 1 - 0.35 * cxn * cxn;
        r = (52 * curve + 78 * band) * cyl; gg = (51 * curve + 76 * band) * cyl; b = (56 * curve + 78 * band) * cyl;
        const oc = clamp01(1 - Math.abs(sd - 0.7) / 1.1);
        r += (236 - r) * oc; gg += (120 - gg) * oc; b += (20 - b) * oc;
      } else {
        const band = Math.exp(-((sd - 3) ** 2) / 5);
        r = 40 + 30 * band; gg = 39 + 29 * band; b = 43 + 30 * band;
      }
      const o = (j * c.width + i) * 4;
      d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  return { c, W, H };
}
let blades = null;

export function createFace(canvas, { reducedMotion = false } = {}) {
  const ctx = canvas.getContext('2d');
  let state = 'idle', target = { ...STYLE.idle }, cur = { ...STYLE.idle, col: [...STYLE.idle.col] };
  let levelIn = 0, beak = 0, raf = 0, frame = 0, alive = true;
  let gx = 0, gy = 0, tx = 0, ty = 0, nextMove = 0, nextBlink = performance.now() + 2000, blinkAt = -1, dbl = false, scanRight = false;
  let dpr = 1, cw = 0, ch = 0;
  // dance mode: hop = beat impulse (decays), sway = side-to-side lean, alternating on each beat
  let danceOn = false, hop = 0, sway = 0, swaySide = 1, danceLvl = 0, lastBeatAt = 0, beats = 0, hopTimer = 0;
  let atlas = null, halo = 0, tilt = 0, heldBlink = null, lastBlink = 0, view = { s: 1, ox: 0, oy: 0 };
  if (!blades) blades = { up: blade(true), lo: blade(false) };
  const tintC = offscreen(41 * K, 41 * K), tintG = tintC.getContext('2d');
  let tintKey = '';

  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    cw = Math.max(1, Math.round(r.width * dpr)); ch = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    if (reducedMotion) draw(performance.now());
  }

  function setState(s) {
    if (!STYLE[s] || s === state) return;
    state = s; target = STYLE[s];
    const now = performance.now();
    nextMove = now + 250; tx = 0; ty = 0;
    nextBlink = now + rnd(target.bl[0], target.bl[1]);
    if (reducedMotion) { cur = { ...target, col: [...target.col] }; draw(now); }
  }
  function setDance(v) { danceOn = !!v; hop = 0; sway = 0; if (reducedMotion) draw(performance.now()); }
  function setDanceLevel(v) { danceLvl = Math.max(0, Math.min(1, Number(v) || 0)); }
  function beat(strength = 1) {
    if (!danceOn) return;
    lastBeatAt = performance.now(); beats++; swaySide = -swaySide;
    hop = Math.min(1, 0.6 + 0.4 * strength);
    if (reducedMotion) { draw(lastBeatAt); clearTimeout(hopTimer); hopTimer = setTimeout(() => { hop = 0; draw(performance.now()); }, 140); }
  }
  function setLevel(v) { levelIn = Math.max(0, Math.min(1, Number(v) || 0)); if (reducedMotion) draw(performance.now()); }

  function update(now) {
    const k = 0.08;
    const tg = danceOn && state === 'idle' ? { ...target, ...DANCE } : target;
    for (const p of ['up', 'lo', 'tilt', 'pupil', 'gx', 'gy']) cur[p] += (tg[p] - cur[p]) * k;
    for (let i = 0; i < 3; i++) cur.col[i] += (target.col[i] - cur.col[i]) * k;
    if (state === 'thinking') {
      if (now >= nextMove) { scanRight = !scanRight; tx = (scanRight ? 1 : -1) * cur.gx; ty = 0; nextMove = now + 800 + Math.random() * 500; }
    } else if (state === 'listening') {
      if (now >= nextMove) { tx = Math.round(rnd(-2, 2)); ty = Math.round(rnd(-1, 1)); nextMove = now + 1500 + Math.random() * 2000; }
    } else if (now >= nextMove) {
      const mx = Math.max(1, Math.trunc(cur.gx)), my = Math.max(1, Math.trunc(cur.gy));
      if (Math.random() >= 0.18) { tx = Math.round(rnd(-mx, mx)); ty = Math.round(rnd(-my, my)); } else { tx = 0; ty = 0; }
      nextMove = now + rnd(target.mv[0], target.mv[1]);
    }
    gx += (tx - gx) * 0.16; gy += (ty - gy) * 0.16;
    let blink = 0;
    if (blinkAt < 0 && now >= nextBlink) { blinkAt = now; dbl = Math.random() < 0.12; nextBlink = now + rnd(target.bl[0], target.bl[1]); }
    if (blinkAt >= 0) {
      const e = now - blinkAt; let f = 0;
      if (e < BLINK_CLOSE) f = e / BLINK_CLOSE;
      else if (e < BLINK_CLOSE + BLINK_HOLD) f = 1;
      else if (e < BLINK_CLOSE + BLINK_HOLD + BLINK_OPEN) f = 1 - (e - BLINK_CLOSE - BLINK_HOLD) / BLINK_OPEN;
      else { blinkAt = -1; if (dbl) { dbl = false; nextBlink = now + 180; } }
      blink = f * f * (3 - 2 * f);
    }
    return blink;
  }

  function drawBill(t) {
    if (t <= 0.03) { part(ctx, atlas, PART.base); return; }
    part(ctx, atlas, PART.nobill);
    // lower jaw + mouth cavity: the open-bill layer turned back around the hinge
    const ang = AMAX * (1 - t) * Math.PI / 180;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, SPLIT - 2, 240, 100); ctx.clip();
    ctx.translate(HX, HY); ctx.rotate(-ang); ctx.translate(-HX, -HY);
    ctx.beginPath(); ctx.rect(0, SPLIT - 6, 240, 100); ctx.clip();
    part(ctx, atlas, PART.open);
    ctx.restore();
    // upper bill (soft lower edge): closed shape blends into the open one
    ctx.globalAlpha = clamp01(1 - (t - 0.3) / 0.5);
    if (ctx.globalAlpha > 0) part(ctx, atlas, PART.closed);
    ctx.globalAlpha = clamp01(t * 1.6); part(ctx, atlas, PART.openUp); ctx.globalAlpha = 1;
  }

  function drawEye(blink, rgb, col, pulse) {
    const ox = gx * 0.22, oy = gy * 0.22;
    const pupil = Math.max(0.75, Math.min(1.3, cur.pupil));
    const [ir, ig, ib] = rgb;
    const tinted = !(ir > 230 && ig > 140 && ig < 210 && ib < 40);
    ctx.save();
    ctx.beginPath(); ctx.arc(EX, EY, LENS, 0, Math.PI * 2); ctx.clip();
    ctx.save();
    ctx.translate(EX + ox, EY + oy); ctx.scale(pupil, pupil); ctx.translate(-EX, -EY);
    ctx.beginPath(); ctx.arc(EX, EY, LENS - 1.5, 0, Math.PI * 2); ctx.clip();
    const [ax, ay, bx, by] = PART.base, lx = 66, ly = 88, ls = 56;
    ctx.drawImage(atlas, (ax + lx - bx) * K, (ay + ly - by) * K, ls * K, ls * K, lx - 0.5, ly - 0.5, ls, ls);
    const glow = clamp01((pulse - 0.35) / 0.65);
    if (tinted || glow > 0.02) {
      if (tintKey !== col) {
        tintKey = col;
        const [ix, iy, , , w, h] = PART.iris;
        tintG.globalCompositeOperation = 'copy';
        tintG.drawImage(atlas, ix * K, iy * K, w * K, h * K, 0, 0, w * K, h * K);
        tintG.globalCompositeOperation = 'source-in';
        tintG.fillStyle = col; tintG.fillRect(0, 0, w * K, h * K);
      }
      const [, , x, y, w, h] = PART.iris;
      if (tinted) ctx.drawImage(tintC, x - 0.5, y - 0.5, w, h);
      // iris glow follows the pulse (was the LED glow)
      if (glow > 0.02) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.3 * glow;
        ctx.drawImage(tintC, x - 0.5, y - 0.5, w, h);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
    }
    ctx.restore();

    // mechanical eyelid shutter: dark shaded blades, orange seam line
    const up = Math.min(0.8, cur.up), lo = Math.min(0.6, cur.lo);
    const closeUp = up + (1 - up) * blink, closeLo = lo + (1 - lo) * blink * 0.15;
    const top = EY - LENS + 2 * LENS * closeUp, bot = EY + LENS - 2 * LENS * closeLo;
    if (closeLo > 0.005) { const b = blades.lo; ctx.drawImage(b.c, EX - b.W / 2, bot, b.W, b.H); }
    if (closeUp > 0.005) {
      const b = blades.up;
      ctx.save();
      ctx.transform(1, cur.tilt * 1.7, 0, 1, EX, top);
      ctx.drawImage(b.c, -b.W / 2, -b.H, b.W, b.H);
      ctx.restore();
      if (blink > 0.85 && up < 0.3) {
        const k = clamp01((blink - 0.85) / 0.15);
        ctx.globalAlpha = k; ctx.fillStyle = 'rgb(16,15,17)'; ctx.fillRect(EX - LENS, EY - 0.2, LENS * 2, 2.4);
        ctx.globalAlpha = k * 0.8; ctx.fillStyle = 'rgb(200,100,20)'; ctx.fillRect(EX - LENS, EY + 2.2, LENS * 2, 1.2);
        ctx.globalAlpha = 1;
      }
    }
    if (closeUp > 0.005 || closeLo > 0.005) {
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(10,10,12,0.35)';
      ctx.beginPath(); ctx.arc(EX, EY, LENS - 1, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  function drawHalo(rgb) {
    if (halo <= 0.01) return;
    const c = (a) => 'rgba(' + rgb.join(',') + ',' + a.toFixed(3) + ')';
    const R0 = RING - 4, R1 = RING + 11, span = R1 - R0;
    const g = ctx.createRadialGradient(EX, EY, R0, EX, EY, R1);
    g.addColorStop(0, c(0));
    g.addColorStop(3.9 / span, c(0.45 * halo));
    for (const f of [0, 0.25, 0.5, 0.75, 1]) g.addColorStop((4 + 11 * f) / span, c((1 - f) ** 2 * 0.85 * halo));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(EX, EY, R1, 0, Math.PI * 2); ctx.arc(EX, EY, R0, 0, Math.PI * 2, true); ctx.fill();
  }

  function drawNotes(t) {
    ctx.fillStyle = ctx.strokeStyle = 'rgb(255,190,60)';
    ctx.lineCap = ctx.lineJoin = 'round';
    for (let n = 0; n < 3; n++) {
      let ph = t * 0.55 + n * 0.333; ph -= Math.floor(ph);
      let cx, cy;
      if (n === 1) { cx = 194 + 4 * ph; cy = 50 - 30 * ph; }
      else if (n === 0) { cx = 44 - 5 * ph; cy = 44 - 25 * ph; }
      else { cx = 160 + 6 * ph; cy = 30 - 19 * ph; }
      cx += 2 * Math.sin(ph * 9 + n); cy -= Math.abs(Math.sin(ph * 12.566)) * 2;
      const a = ph < 0.12 ? ph / 0.12 : ph > 0.72 ? (1 - ph) / 0.28 : 1;
      const s = 9.5 + (n === 1 ? 1.5 : 0);
      ctx.globalAlpha = a;
      ctx.beginPath(); ctx.ellipse(cx - 0.35 * s, cy + 0.62 * s, 0.46 * s, 0.34 * s, -0.4, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 0.23 * s;
      ctx.beginPath();
      ctx.moveTo(cx + 0.08 * s, cy + 0.55 * s); ctx.lineTo(cx + 0.08 * s, cy - 0.95 * s);
      ctx.lineTo(cx + 0.55 * s, cy - 0.62 * s); ctx.lineTo(cx + 0.62 * s, cy - 0.18 * s); ctx.lineTo(cx + 0.40 * s, cy + 0.08 * s);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function draw(now) {
    let blink = reducedMotion ? 0 : update(now);
    if (heldBlink !== null) blink = heldBlink;
    lastBlink = blink;
    const dancing = danceOn && state === 'idle';
    let rot = 0, dBob = 0;
    if (dancing) {
      const since = now - lastBeatAt;
      if (reducedMotion) { dBob = -hop * 2; }   // gentle: a small hop on the beat, no lean
      else {
        hop *= 0.86;
        const amp = 0.45 + 0.55 * danceLvl;
        const lean = since < 2000 ? swaySide * amp : Math.sin(now / 700) * 0.35;   // no beat for 2 s: slow idle sway
        sway += (lean - sway) * 0.18;
        rot = sway * 3 * Math.PI / 180;
        dBob = -hop * (4 + 4 * danceLvl);
      }
    }
    if (!reducedMotion) {   // thinking: the mini TV's head tilt
      tilt += ((state === 'thinking' ? 0.8 : 0) - tilt) * 0.06;
      rot += tilt * 4.5 * Math.PI / 180;
    }
    const want = state === 'talking' ? levelIn : (dancing ? hop * 0.45 : 0);
    beak += (want - beak) * (reducedMotion ? 1 : (want > beak ? 0.55 : 0.3));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (!atlas) return;
    const s = Math.min(cw / VIEW.w, ch / VIEW.h);
    view = { s, ox: (cw - VIEW.w * s) / 2 - VIEW.x * s, oy: (ch - VIEW.h * s) / 2 - VIEW.y * s };
    ctx.setTransform(s, 0, 0, s, view.ox, view.oy);
    ctx.imageSmoothingQuality = 'medium';
    const bob = dBob + (reducedMotion ? 0 : (state === 'talking' ? -beak * 2 : danceOn ? 0 : Math.sin(now / 1400) * 1.2));
    if (rot) { ctx.translate(PIVX, PIVY); ctx.rotate(rot); ctx.translate(-PIVX, -PIVY); }
    const rgb = cur.col.map((c) => Math.round(c)), col = 'rgb(' + rgb.join(',') + ')';
    let pulse = 0.35;
    halo = 0;
    if (state === 'listening') { halo = 0.55 + 0.45 * levelIn; pulse = 0.45 + 0.55 * levelIn; }
    else if (state === 'talking') { halo = 0.35 + 0.65 * beak; pulse = 0.35 + 0.6 * beak; }
    else if (state === 'thinking') {
      halo = reducedMotion ? 0.6 : 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(now / 420));
      pulse = reducedMotion ? 0.35 : 0.5 + 0.5 * Math.sin(now / 250);
    } else if (dancing) pulse = 0.35 + 0.65 * hop;
    ctx.save();
    ctx.translate(0, bob * SC);
    drawBill(clamp01(beak));
    drawEye(blink, rgb, col, pulse);
    drawHalo(rgb);
    ctx.restore();
    if (dancing) drawNotes(reducedMotion ? 0.55 : now / 1000);
    frame++;
  }

  function loop(now) { if (!alive) return; draw(now); raf = requestAnimationFrame(loop); }
  resize();
  const ready = loadAtlas().then((img) => { atlas = img; if (alive && reducedMotion) draw(performance.now()); });
  ready.catch(() => {});
  if (reducedMotion) draw(performance.now()); else raf = requestAnimationFrame(loop);
  const onVis = () => { if (reducedMotion) return; cancelAnimationFrame(raf); if (!document.hidden && alive) raf = requestAnimationFrame(loop); };
  document.addEventListener('visibilitychange', onVis);

  return {
    setState, setLevel, setDance, setDanceLevel, beat, ready,
    // test hook: hold the shutter at 0..1 (null releases it)
    holdBlink(v) { heldBlink = v; if (reducedMotion) draw(performance.now()); },
    debug: () => ({ state, beak, frame, level: levelIn, dance: danceOn, beats, hop, sway, lidUp: cur.up, lidLo: cur.lo, blinking: blinkAt >= 0,
      loaded: !!atlas, blink: lastBlink, halo, tilt: cur.tilt, col: cur.col.map(Math.round), view: { ...view } }),
    destroy() { alive = false; cancelAnimationFrame(raf); clearTimeout(hopTimer); ro.disconnect(); document.removeEventListener('visibilitychange', onVis); },
  };
}
