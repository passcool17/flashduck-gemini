# Flashduck (Gemini)

Talk to Gemini by voice, on a tablet, with an animated robot-duck face. Made for Camille (13), to replace the kitchen Google Home for her.

- **Link:** https://passcool17.github.io/flashduck-gemini/
- **Test mode (no key, no Gemini):** https://passcool17.github.io/flashduck-gemini/?mock=1
- **English UI:** add `?lang=en` (French is the default).
- **Version:** 1.3.0 (Dec 29, 2026)
- **Frozen 1.2.0 (old face):** https://passcool17.github.io/flashduck-gemini-v120/
- **Status:** 1.3.0 published with the new robot face. Tested with fake Gemini answers only; a real conversation with a real key is **not tested yet**.

## What's new in 1.3.0
- **New robot face**, the same look as the Flashduck mini TV v0.3.1 ("plus robot"): glossy white shell with panel seams and screws, orange-ringed camera eye, hinged orange bill, small white feather tuft.
- **Idle:** the eye blinks with a mechanical shutter (dark shaded blade, orange seam line when closed).
- **Listening:** violet iris and a violet halo around the camera ring that follows the mic level.
- **Thinking:** cyan iris and halo, focused tilted shutter, slight head tilt.
- **Talking:** orange iris and halo; the lower bill swings open on its hinge with the voice.
- **Dance:** same hop, sway and bill tap, plus bouncing musical notes (still notes and no lean with reduced motion).
- The face now uses the free height of the screen. New app icons and share card (`og-card.png`) show the new face.
- Every other behaviour is unchanged (full screen, « Toujours prêt », Gemini, settings, French default with `?lang=en`).

## What's new in 1.2.0
- **Full screen button** (header, next to Settings): Fullscreen API, only from a tap; tap again, Esc or Android back to leave. Hidden when the browser has no Fullscreen API (iPhone Safari pages).
- **Manifest:** `display_override: ["fullscreen", "standalone"]`. An installed app opens full screen on Android; iOS and others fall back to standalone. An already installed app picks this up when Chrome refreshes the manifest, or after a reinstall.
- **« Toujours prêt » / "Always ready"** (Settings, OFF at every start): full screen + Screen Wake Lock, kept after conversations and while dancing. Header badge while on. The lock comes back by itself when the page is visible again. Full screen can only come back from a tap, so a « Touche pour réveiller le canard » overlay appears. Turning it off releases the lock. Battery note: « Ça prend plus de batterie : branche la tablette. » A message shows when the device has no Wake Lock or refuses it (power saver).
- **Mic privacy, stricter:** listening stops as soon as the page is hidden or closed (`visibilitychange`/`pagehide`). Hands-free never reopens the mic for a hidden page; when the page comes back it waits for a tap. Dance mode already stopped when hidden.
- **Background research:** see BACKGROUND.md. A PWA can't keep the mic with the screen off or the app hidden on Android.

## What's new in 1.1.3
- **Gemini busy (503/500/502/504) no longer stops the turn.** The same recorded WAV is re-sent (the child does not speak again): main model up to 3 retries (~1 s, 2.5 s, 5 s, ±20 % jitter), then the lighter model (1 + 1 retry). Status shows « Gemini est occupé, je réessaie… » with the duck thinking. No new try starts after ~20 s; each request still has its 30 s timeout.
- **429:** retried only when Google gives a short wait (Retry-After or `retryDelay` ≤ 6 s in the error body, since Retry-After is not readable cross-origin); otherwise the quota message at once: « Flashduck a beaucoup parlé aujourd’hui : la limite gratuite de Gemini est atteinte. Réessaie plus tard. »
- **Model chain:** chat `gemini-3.8-flash` → `gemini-3.5-flash-lite` (stable, free tier, audio in; source ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite). TTS `gemini-3.8-flash-lite-tts` (2 retries) → device voice (speechSynthesis fr-CA). `console.debug` says which model answered (never the key).
- **All busy:** kid message « Le canard est fatigué, Gemini a trop de monde. Réessaie dans une minute ! » with OK; the eye stays open.
- **Dance: speech rejection.** QA's loud speech WAV (150 Hz voice fundamental) gave 32 beats/16 s on 1.1.2; my lab speech had almost no energy under 170 Hz, so it never tested this. New check: bass flux must be ≥ 3× the low-mid flux (180–600 Hz, where voice harmonics sit). QA WAVs now: speech-loud 0, bass100-120bpm 31 (~120 BPM), bass60-90bpm 24 (90 BPM), music-120bpm 31 (~120 BPM), noiseburst 6, roomnoise/high3k/speech-220 0. Runner copy: `tests/beat-wav.mjs <wav>`.

## What's new in 1.1.2
- Dance bass band narrowed to 30-140 Hz (voices with a low pitch leaked into 140-170 Hz). Beat lab 16 s: speech 6-7 beats (was 38 in 1.1.0), music 31 at 118 BPM.
- Same fixes as 1.1.1 below; bumped so phones that already took 1.1.1 get the new detector.

## What's new in 1.1.1
- Clear Gemini errors (the old catch-all « Gemini ne répond pas » is gone): key missing, key refused (400 API_KEY_INVALID / 401 / 403), model not found (404), quota (429), too slow (30 s timeout), can't reach Gemini (network), « Erreur Gemini (code N) » otherwise, « Gemini a refusé la demande (code 400) » for a bad request. Only the status code goes to console.debug, never the key or URL.
- If the chat model id is retired (404), the app tries gemini-3.6-flash once.
- A pasted key is cleaned (spaces, line breaks, invisible characters): Chrome refuses a header with a zero-width space, which used to show as « Gemini ne répond pas ».
- Removed the deprecated temperature setting from the chat request.
- Idle eye fully open (the 32 % upper lid of the firmware's idle style looked like a half-closed eye on the phone).
- Dance mode ignores room hiss (absolute + adaptive noise-floor gate), voices and clicks (bass flux must be 2x the 300-5000 Hz flux); the mic also stops on pagehide.
- New tests/beat-lab.mjs (16 s per signal) and e2e checks for each error code, eye open, noise/speech/clicks, pagehide.

## What's new in 1.1.0: Dance mode (phase 2, option A0)
- New "Dance mode" switch (OFF at every start). The mic is asked for only when you turn it on.
- The duck hops, sways and taps its beak on each beat; bigger moves when the music is louder; slow sway when no beat is heard for 2 s. Reduced motion: small hop only, no lean.
- Beat detection is 100% on the device (Web Audio AnalyserNode). Nothing is recorded, stored or sent, and dance mode makes no network request.
- The mic is released when you turn it off, when the app goes to the background, and while you Talk (dancing comes back after the answer). Mic blocked: clear message, switch goes back off.
- How it works: each frame, the bass band (30-170 Hz) is compared with the previous frame (spectral flux); a beat is a jump above the recent average + 1.4 standard deviations, at most one per 280 ms. The tempo is the median gap between the last beats, folded into 70-180 BPM.

## What's new in 1.0.2
- Lower beak: the side cheeks are part of the jaw and pivot on the hinge screw, so no dark gap at the sides when the beak is wide open.
- Bigger duck everywhere (the drawing is framed tighter); tablet portrait (800x1280) gets a full-width duck, bigger text and a bigger Talk button.
- Phase 2 plan (music dance, voice on the Google Home "Cuisine", mini TV): see PHASE2.md. Nothing built or bought.

## What's new in 1.0.1
- Manifest id is now "/flashduck-gemini/" (was "./", which resolved to the site root and could merge with other installs on passcool17.github.io).
- Offline is checked before the key: offline always shows the no-connection message, and only once (the banner pulses instead of a second copy).
- Lower beak: orange side cheeks with the hinge screw, as on the XGO-Duck photos.
- English: "You said:" (French keeps « Tu as dit : »).

## Features (v1)
- Big **Parler** button: tap to talk, tap again to send (it also sends by itself after ~1.3 s of silence). Tap while it thinks or talks to stop.
- **Mains libres** switch: listens again after each answer.
- Face states: idle, listening, thinking, talking. The beak opens with the loudness of the reply (Web Audio AnalyserNode).
- Kid-safe: strict Gemini safety filters (BLOCK_LOW_AND_ABOVE on harassment, hate, sexual, dangerous) + a system instruction (friendly, Quebec French, 2–3 sentences, gently refuses unsuitable topics, never asks for personal info). A blocked answer becomes a gentle "let's talk about something else".
- Settings (bottom sheet, swipe down to close): Gemini key (password field, stored only in this browser's localStorage, Delete button), voice (Gemini voice or tablet voice), optional local conversation history with an Erase button (off by default).
- Clear messages: no key, no connection, microphone blocked, no microphone, free quota reached, key not valid, Gemini not answering.
- Installable PWA (Android tablet, phone, iPhone). Opens offline and says "Pas de connexion, Flashduck a besoin d'Internet pour parler."
- Screen kept on during a conversation (Wake Lock), released 30 s after it ends.

## Voice mode (why)
Mic → WAV 16 kHz → `generateContent` on **gemini-3.8-flash** (audio in, JSON `{heard, reply}`, thinking "low") → speech with **gemini-3.8-flash-lite-tts** (voice "Puck"), played through Web Audio so the beak follows the real level. If TTS fails (quota), the tablet voice (speechSynthesis fr-CA) reads the answer and the beak follows a syllable rhythm.
The Live API (native audio over WebSocket) was not used: its setup message has no `safetySettings`, and Google says client-side Live calls should use ephemeral tokens from a server. Web Speech recognition was not used because a second microphone grab (for the level) conflicts on Android and it is Google-Chrome-only.
Models are free-tier per ai.google.dev/gemini-api/docs/pricing (Dec 14, 2026); free-tier data may be used by Google to improve its products.

## Get a free Gemini key (Pascal)
1. On the tablet or a computer, open https://aistudio.google.com/apikey and sign in with your Google account.
2. Tap **Create API key** (accept the terms; no card needed for the free tier). Copy the key.
3. In Flashduck on Camille's tablet: tap the settings button (top right) → paste the key in **Clé API Gemini** → **Enregistrer la clé**.
4. Allow the microphone when Chrome asks. Tap **Parler**.
Never send the key in a chat or an email. **Supprimer la clé** removes it from the tablet.

## Face renderer (pluggable)
`js/face-duck.js` exports `createFace(canvas, { reducedMotion })` → `{ setState(state), setLevel(0..1), destroy() }`. Replace this one file to change the character.
Look (1.3.0): robot duck from the Flashduck mini TV v0.3.1 style reference (`style-v0.3-plus-robot.jpg`). Sprite layers (shell, shell without bill, open bill, iris mask) are copied into `face/robot-duck.webp`; the bill hinge, shutter, iris tint, halo and notes are copied from the mini TV renderer. Earlier versions drew the XGO-Duck front view (MakerWorld model 3357821). Eye behaviour (state colours, pupil size, gaze, lids, blink timings) still follows the Flashduck eye firmware (github.com/passcool17/Flashduck, `flashduck_display.cc`): idle amber #FFB000, listening violet #9B7BFF, thinking cyan #2FD0FF, talking orange #FF5A2A.

## Event hook for phase 2
```js
window.addEventListener('stateChanged', (e) => {
  const { state, level, changed, at } = e.detail;   // state: idle|listening|thinking|talking, level 0..1
});
```
`changed: true` on each state change; level-only updates (`changed: false`) at most 10 per second while listening or talking. `window.flashduck.state` / `.level` give the current values.

## Not in v1 (feasibility notes, no code)
- **Reply audio on the Google Home "Cuisine" (10.0.0.188):** a web page cannot cast to a Google Home without the Cast SDK, which needs a registered Cast receiver app and only works from Chrome with a cast session the user starts; the audio would be the TTS clip served from a URL. Possible but needs a Cast developer registration and a hosted audio URL; the tablet speaker is simpler.
- **Face dancing to Google Home music:** the page cannot read the Google Home's playback state from the browser (no local Cast state API for web pages). Would need a small home server (e.g. pychromecast) that pushes the state to the tablet.
- **Wi-Fi push to a 2nd mini TV (Freenove FNK0112H):** browsers cannot send UDP. Needs a small relay on the home network (WebSocket in, UDP out) and a **separate copied firmware folder** for this duck face (not the existing mini-TV firmware). The `stateChanged` hook above is ready for it.

## Files
- `index.html`, `styles.css`, `manifest.webmanifest`, `sw.js` (cache `flashduck-gemini-<version>`, install fails if a core file is empty, one reload when a new version takes over)
- `js/app.js` (state machine, UI), `js/gemini.js` (requests, safety, mock transport), `js/audio.js` + `js/rec-worklet.js` (mic, player), `js/face-duck.js` (face, sprites in `face/robot-duck.webp`), `js/strings.js` (EN + FR)
- `BACKGROUND.md` (can a PWA listen in the background? options, costs)
- `tests/e2e.mjs` (Playwright: 800x1280, 1280x800, 412x915), `tests/face-states.mjs` (each face state renders), `tests/server.mjs`, `tools/icons.mjs`

## Tests
`npm install` then `node tests/face-states.mjs` and `node tests/e2e.mjs` (local) or `node tests/e2e.mjs https://passcool17.github.io/flashduck-gemini/` (live). No real key is used: `?mock=1` or routed fake Google answers.

## Next steps
- Testeur QA check of 1.3.0, then a look on the real S20 FE and Camille's tablet (smoothness, sharpness).
- A sharper source picture of the robot duck would help on big tablets (the reference duck is about 200 px wide).
- Pascal: create the free key and try a real conversation on Camille's tablet (latency, voice quality, Quebec French).
- Kitchen timers by voice (the main Google Home use), if Pascal wants.
- Phase 2: relay + copied mini-TV firmware for the duck face.

## Release
Bump `VERSION` in `sw.js` and `js/app.js` together.
