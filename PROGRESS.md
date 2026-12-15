# PROGRESS — Flashduck (Gemini)

Go: Pascal Dec 14 2026 21:09 (app), 21:11 (character = XGO-Duck), 21:15 (fully separate project), 21:21 (name Flashduck, repo passcool17/flashduck-gemini). Bot: APP · Web mobile.

## Exit criterion (written before coding, PRIORITES v3.8)
- node tests/e2e.mjs on the local server = 0 FAIL at 800x1280, 1280x800, 412x915; 0 console errors/warnings; axe 0 serious/critical.
- Live: every file in sw.js CORE has sha256(live) == sha256(git HEAD) and size > 0; e2e on the live URL = 0 FAIL.
- Fix loops stop after 5 tries or ~30 min, then report what blocks.

## Decisions
- Voice: mic -> WAV 16 kHz -> generateContent gemini-3.8-flash (JSON heard/reply, safety BLOCK_LOW_AND_ABOVE x4, thinking low) -> TTS gemini-3.8-flash-lite-tts (Puck) via AnalyserNode; fallback speechSynthesis fr-CA. Live API rejected: no safetySettings in its setup; client-side needs ephemeral tokens.
- Face: XGO-Duck photos (MakerWorld 3357821) + Flashduck eye firmware behaviour. References: /workspace/qa/flashduck-gemini/references/, side-by-side: /workspace/qa/flashduck-gemini/cote-a-cote.png

## Steps
- [x] Sources studied, references downloaded
- [x] Code, EN strings then FR
- [x] Local e2e 91/91 PASS
- [x] README, side-by-side
- [x] Repo passcool17/flashduck-gemini, commit 79cab0c, Pages run 49448297405 success
- [x] Live sha256 15/15, live e2e 87/87 PASS
- [x] db.py add-project flashduck-gemini + check.py (0 fail)
- [ ] Testeur QA pass (handoff)

## 1.0.1 (Dec 14, 2026, ~21:55 Toronto)
- QA reserve fixes: manifest id "/flashduck-gemini/"; offline checked before key; offline message shown once (banner pulses); lower-beak orange side cheeks with hinge screw; EN "You said:".
- Local e2e: PASS 98 / FAIL 0 (one earlier run timed out once in the reduced-motion conversation; rerun clean).

## 1.0.2 (Dec 14, 2026, ~22:50 Toronto)
- Cheeks follow the jaw (no side gap wide open); tighter view box (duck ~1.2x bigger); tablet portrait layout.
- New tests/shots.mjs: idle + talking wide open at 412x915, 800x1280, 1280x800, 1440x900, pixel check that the cheeks cover the side gap, no h-scroll, nothing cut, targets >= 44 px.
- PHASE2.md plan written (no build, no registration, no purchase).

## 1.1.0 (Dec 15, 2026, Toronto morning)
- Dance mode (phase 2 A0): js/dance.js (local beat detector + mic controller), face hop/sway/beak on beats, switch OFF by default, mic only after the tap, released on off / hidden / Talk.
- e2e section F: fake 120 BPM bass pulse injected as the dance mic; checks no mic before toggle, beats + BPM, sway, no network while dancing, Talk pauses and resumes, hidden stops tracks, toggle off stops tracks, denied message, reduced motion, English labels.

## 1.1.1 (Dec 15, 2026, Toronto morning)
- Pascal's phone bug: catch-all "Gemini ne répond pas" replaced by one message per cause; key cleaning; 30 s / 25 s timeouts; 404 fallback model; temperature removed.
- Idle eye open (idle lids 0).
- QA 1.1.0 reserves: noise gate + bass/mid flux ratio (beat lab 16 s: pulse120 29-31, pulse90 22-24, music 28-31, noise 0.002 0, noise 0.01 0, speech 38 -> 10-12, 3 kHz clicks 29 -> 0); pagehide stops the mic.
- 1.1.2: bass band 30-140 Hz (speech 6-7 beats / 16 s), version bump so 1.1.1 caches update.

## 1.1.3 (Dec 15, 2026, ~09:20 Toronto)
- Source: Pascal 09:06 (S20 showed « Erreur Gemini (code 503) ») via Chef de cabinet. Retry/backoff + gemini-3.5-flash-lite fallback + TTS device-voice fallback + kid message.
- Speech-rejection loop (exit: speech-loud ≤ 8 beats/16 s, kicks kept; max 5 tries / 30 min). Try 1 low-mid ratio 1.5: speech 26. Try 2 ratio 3: speech 0, bass100 31, bass60-90 24, music 31. Stopped at try 2.

## 1.2.0 (Dec 15, 2026, ~10:30 Toronto)
- Source: Pascal 09:42 « mode qui fonctionne encore en arrière plan et mode plein ecran » via Chef de cabinet.
- Exit criterion (written first): e2e section H green (fullscreen toggle, wake lock acquire/release/re-acquire mocked, OFF by default, mic stops on hidden) + all old tests green; max 5 tries / 30 min. Fix loop: try 1 failed (button squeezed below 48 px by the header badge -> flex: none), try 2 green.
- Background: research only, see BACKGROUND.md.

