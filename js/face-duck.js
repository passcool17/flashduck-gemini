// Flashduck face renderer: XGO-Duck front view (white head, orange ring + dark camera lens, LED, slot,
// orange lower beak that opens with the audio level). Eye behaviour (state colours, pupil size, gaze,
// lids, blink timings) follows the Flashduck eye firmware (flashduck_display.cc, StyleFor / UpdateEye).
// Pluggable: any renderer with the same interface can replace this file.
//   const face = createFace(canvas, { reducedMotion });  face.setState(s); face.setLevel(0..1); face.destroy();
// States: 'idle' | 'listening' | 'thinking' | 'talking'.

const C = {
  head: '#f4f3f1', headShade: '#d9d6d6', headEdge: '#bdb8b8',
  orange: '#f87604', orangeDark: '#da5302', orangeLight: '#ff9a3c',
  lens: '#070707', lensRim: '#2a2a2a', mouth: '#2b160a', slot: '#050506', dot: '#b4b1ba',
};
// Flashduck StyleFor() (idle lids set to 0 in 1.1.1: the 0.32 sleepy lid looked half closed on the phone): upper lid, lower lid, pupil scale, gaze x, gaze y, move min/max ms, blink min/max ms, iris colour.
const STYLE = {
  idle:      { up: 0.00, lo: 0.00, pupil: 1.00, gx: 9,  gy: 5, mv: [1400, 3400], bl: [3000, 6500], col: [0xff, 0xb0, 0x00] },
  listening: { up: 0.00, lo: 0.00, pupil: 1.35, gx: 3,  gy: 2, mv: [1500, 3000], bl: [5000, 9000], col: [0x9b, 0x7b, 0xff] },
  thinking:  { up: 0.08, lo: 0.02, pupil: 0.70, gx: 12, gy: 3, mv: [900, 1400],  bl: [3000, 6500], col: [0x2f, 0xd0, 0xff] },
  talking:   { up: 0.10, lo: 0.02, pupil: 1.15, gx: 11, gy: 5, mv: [400, 1000],  bl: [1600, 3000], col: [0xff, 0x5a, 0x2a] },
};
export const STATES = Object.keys(STYLE);
const BLINK_CLOSE = 80, BLINK_HOLD = 35, BLINK_OPEN = 170;
const rnd = (a, b) => a + Math.random() * (b - a);

const VIEW = { x: 34, y: 22, w: 332, h: 249 };
function roundedHead(ctx, x, y, w, h, rTop, rBot) {
  ctx.beginPath();
  ctx.moveTo(x + rBot, y + h);
  ctx.lineTo(x + w - rBot, y + h);
  ctx.quadraticCurveTo(x + w, y + h, x + w, y + h - rBot);
  ctx.lineTo(x + w, y + rTop * 0.9);
  ctx.bezierCurveTo(x + w, y + rTop * 0.2, x + w - rTop * 0.5, y, x + w - rTop * 1.4, y);
  ctx.lineTo(x + rTop * 1.4, y);
  ctx.bezierCurveTo(x + rTop * 0.5, y, x, y + rTop * 0.2, x, y + rTop * 0.9);
  ctx.lineTo(x, y + h - rBot);
  ctx.quadraticCurveTo(x, y + h, x + rBot, y + h);
  ctx.closePath();
}
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

export function createFace(canvas, { reducedMotion = false } = {}) {
  const ctx = canvas.getContext('2d');
  let state = 'idle', target = { ...STYLE.idle }, cur = { ...STYLE.idle, col: [...STYLE.idle.col] };
  let levelIn = 0, beak = 0, raf = 0, frame = 0, alive = true;
  let gx = 0, gy = 0, tx = 0, ty = 0, nextMove = 0, nextBlink = performance.now() + 2000, blinkAt = -1, dbl = false, scanRight = false;
  let dpr = 1, cw = 0, ch = 0;
  // dance mode: hop = beat impulse (decays), sway = side-to-side lean, alternating on each beat
  let danceOn = false, hop = 0, sway = 0, swaySide = 1, danceLvl = 0, lastBeatAt = 0, beats = 0, hopTimer = 0;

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
    for (const p of ['up', 'lo', 'pupil', 'gx', 'gy']) cur[p] += (target[p] - cur[p]) * k;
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

  function draw(now) {
    const blink = reducedMotion ? 0 : update(now);
    let rot = 0, dBob = 0;
    if (danceOn && state === 'idle') {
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
    const want = state === 'talking' ? levelIn : (danceOn && state === 'idle' ? hop * 0.45 : 0);
    beak += (want - beak) * (reducedMotion ? 1 : (want > beak ? 0.55 : 0.3));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    // View box tight around the duck (head, cheeks, jaw wide open) so it fills the canvas: 332x249, 4:3.
    const s = Math.min(cw / VIEW.w, ch / VIEW.h);
    ctx.setTransform(s, 0, 0, s, (cw - VIEW.w * s) / 2 - VIEW.x * s, (ch - VIEW.h * s) / 2 - VIEW.y * s);
    const bob = dBob + (reducedMotion ? 0 : (state === 'talking' ? -beak * 2 : danceOn ? 0 : Math.sin(now / 1400) * 1.2));
    if (rot) { ctx.translate(200, 252); ctx.rotate(rot); ctx.translate(-200, -252); }
    const open = beak * 34;
    const HX = 50, HY = 36 + bob, HW = 300, HH = 162;
    const col = 'rgb(' + cur.col.map((c) => Math.round(c)).join(',') + ')';

    // lower beak (behind the head): orange jaw that drops with the level, dark mouth in the gap
    const jawY = HY + HH - 10 + open;
    ctx.fillStyle = C.mouth; rrect(ctx, HX + 22, HY + HH - 16, HW - 44, open + 18, 10); ctx.fill();
    const jg = ctx.createLinearGradient(0, jawY, 0, jawY + 40);
    jg.addColorStop(0, C.orangeLight); jg.addColorStop(0.35, C.orange); jg.addColorStop(1, C.orangeDark);
    ctx.fillStyle = jg; rrect(ctx, HX + 6, jawY, HW - 12, 38, [6, 6, 18, 18]); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; rrect(ctx, HX + 6, jawY + 30, HW - 12, 8, [0, 0, 18, 18]); ctx.fill();

    // head shell
    const hg = ctx.createLinearGradient(0, HY, 0, HY + HH);
    hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.55, C.head); hg.addColorStop(1, C.headShade);
    roundedHead(ctx, HX, HY, HW, HH, 78, 10); ctx.fillStyle = hg; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = C.headEdge; ctx.stroke();
    // orange trim along the bottom of the head (upper beak edge)
    ctx.fillStyle = C.orange; rrect(ctx, HX, HY + HH - 12, HW, 12, [0, 0, 10, 10]); ctx.fill();
    ctx.fillStyle = C.orangeDark; ctx.fillRect(HX + 8, HY + HH - 12, HW - 16, 2);

    // side cheeks of the lower beak (XGO-Duck photos): orange lobes on both sides of the head with the hinge screw.
    // They are part of the lower jaw and pivot on that screw: the top stays at the hinge, the lower part follows
    // the jaw down, so no gap opens at the sides when the beak is wide open.
    for (const side of [-1, 1]) {
      const edge = side < 0 ? HX - 3 : HX + HW + 3, inner = edge - side * 24, top = HY + HH - 64, base = jawY + 26;
      const cg = ctx.createLinearGradient(edge, 0, inner, 0);
      cg.addColorStop(0, C.orangeDark); cg.addColorStop(0.55, C.orange); cg.addColorStop(1, C.orangeLight);
      ctx.beginPath();
      ctx.moveTo(edge, base);
      ctx.lineTo(edge, top + 18);
      ctx.bezierCurveTo(edge, top - 2, inner + side * 2, top - 2, inner, top + 20);
      ctx.bezierCurveTo(inner - side * 3, top + 34, inner - side * 1, base - 14, inner + side * 6, base);
      ctx.closePath();
      ctx.fillStyle = cg; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(120,40,0,0.45)'; ctx.stroke();
      const sx = edge - side * 10, sy = top + 26;
      ctx.fillStyle = C.orangeDark; ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2a1408'; ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2); ctx.fill();
    }

    // speaker dots (right side)
    ctx.fillStyle = C.dot;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) { ctx.beginPath(); ctx.arc(312 + c * 7, HY + 70 + r * 7, 1.6, 0, Math.PI * 2); ctx.fill(); }

    // LED (left): state colour, pulses with the mic level while listening, slow pulse while thinking
    const ledX = 106, ledY = HY + 92;
    const pulse = state === 'listening' ? levelIn : state === 'thinking' && !reducedMotion ? 0.5 + 0.5 * Math.sin(now / 250) : 0.35;
    const glow = ctx.createRadialGradient(ledX, ledY, 2, ledX, ledY, 18 + pulse * 10);
    glow.addColorStop(0, col); glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 0.35 + pulse * 0.5; ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(ledX, ledY, 28, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = '#d9d4cc'; ctx.beginPath(); ctx.arc(ledX, ledY, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(ledX, ledY, 5.5, 0, Math.PI * 2); ctx.fill();

    // slot (right of the ring)
    ctx.fillStyle = '#e4e1de'; rrect(ctx, 234, HY + 85, 38, 18, 9); ctx.fill();
    ctx.fillStyle = C.slot; rrect(ctx, 237, HY + 88, 32, 12, 6); ctx.fill();

    // orange ring + lens (the eye)
    const ex = 167, ey = HY + 94, RO = 44, RI = 29;
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.beginPath(); ctx.arc(ex + 1.5, ey + 3, RO + 1, 0, Math.PI * 2); ctx.fill();
    const rg = ctx.createRadialGradient(ex - 14, ey - 16, 6, ex, ey, RO);
    rg.addColorStop(0, C.orangeLight); rg.addColorStop(0.6, C.orange); rg.addColorStop(1, C.orangeDark);
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(ex, ey, RO, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(ex, ey, RI, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = C.lens; ctx.fillRect(ex - RI, ey - RI, RI * 2, RI * 2);
    const sc = RI / 48;   // Flashduck eye is 96 px wide
    const ix = ex + gx * sc * 1.6, iy = ey + gy * sc * 1.6;
    const irisR = 27 * sc * 1.25;
    const ig = ctx.createRadialGradient(ix, iy, irisR * 0.2, ix, iy, irisR);
    ig.addColorStop(0, 'rgba(0,0,0,0)'); ig.addColorStop(0.55, col); ig.addColorStop(1, 'rgba(0,0,0,0.9)');
    ctx.globalAlpha = 0.75; ctx.fillStyle = ig; ctx.beginPath(); ctx.arc(ix, iy, irisR, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    const pr = 13 * sc * 1.25 * Math.max(0.75, Math.min(1.3, cur.pupil));
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(ix, iy, pr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(ix - irisR * 0.42, iy - irisR * 0.45, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.arc(ex + 9, ey + 11, 4, 0, Math.PI * 2); ctx.fill();
    // lids (Flashduck ApplyLids): shell-coloured, top base + blink, bottom base + 15 % of blink
    const up = Math.min(0.8, cur.up), lo = Math.min(0.6, cur.lo);
    const topH = RI * 2 * (up + (1 - up) * blink), botH = RI * 2 * (lo + (1 - lo) * blink * 0.15);
    ctx.fillStyle = C.head;
    if (topH > 0.5) ctx.fillRect(ex - RI, ey - RI, RI * 2, topH);
    if (botH > 0.5) ctx.fillRect(ex - RI, ey + RI - botH, RI * 2, botH);
    ctx.restore();
    ctx.lineWidth = 2.5; ctx.strokeStyle = C.lensRim; ctx.beginPath(); ctx.arc(ex, ey, RI, 0, Math.PI * 2); ctx.stroke();
    frame++;
  }

  function loop(now) { if (!alive) return; draw(now); raf = requestAnimationFrame(loop); }
  resize();
  if (reducedMotion) draw(performance.now()); else raf = requestAnimationFrame(loop);
  const onVis = () => { if (reducedMotion) return; cancelAnimationFrame(raf); if (!document.hidden && alive) raf = requestAnimationFrame(loop); };
  document.addEventListener('visibilitychange', onVis);

  return {
    setState, setLevel, setDance, setDanceLevel, beat,
    debug: () => ({ state, beak, frame, level: levelIn, dance: danceOn, beats, hop, sway, lidUp: cur.up, lidLo: cur.lo, blinking: blinkAt >= 0 }),
    destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', onVis); },
  };
}
