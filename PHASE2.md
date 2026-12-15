# Flashduck: Phase 2 plan (plan only, nothing built, registered or bought)

Written Dec 14, 2026 for Flashduck 1.0.2. This is a plan only. Nothing from it is built, registered or bought.
**Costs below that are not $0 need an order card approved by Pascal.**

## Starting point
- The app is a static PWA on GitHub Pages (HTTPS). The Gemini key stays on the phone.
- The duck's face already listens to one state bus: `stateChanged` (`idle | listening | thinking | talking`, plus `level` 0-1).
  A new `dancing` state (beat → head bob + beak) plugs in there, so nothing else has to change.
- Hardware we know: Pascal's mini PC (Ubuntu, Ryzen 7), the Google Home named "Cuisine", his S20 FE.

---

## a) Music dance: the duck dances while the "Cuisine" speaker plays music

### Option A0: listen with the phone's mic (no server), $0
**DONE in 1.1.0 (Dec 15, 2026, Pascal's go 08:02).** See the README "What's new in 1.1.0". Tested with a generated 120 BPM bass pulse; not yet with real music on a real tablet.
The app hears the music in the room and finds the beat with an AnalyserNode (bass energy + onset detection, local only, no network).
- Pros: no mini PC, no network setup, works with any speaker.
- Cons:
  - The mic must stay on while dancing (Android shows the mic dot).
  - Kitchen noise can fool it.
  - It doesn't know the song title.
- Effort: about half a day, plus a test in the kitchen.
- **The cheapest first step.**

### Option A1: mini PC home server with pychromecast, $0 (software only)
How it works:
1. A small Python service on the mini PC, run by systemd:
   - `pychromecast.get_listed_chromecasts(friendly_names=["Cuisine"])`, then `cast.wait()`.
   - `cast.media_controller.register_status_listener(listener)`. Its `new_media_status(status)` gives `player_state` (PLAYING / PAUSED / IDLE / BUFFERING), `title`, `artist`, `current_time` and `duration`.
2. Optional tempo: look up the BPM of title + artist with the GetSongBPM API.
   - It's free, but needs an API key and a mandatory backlink to getsongbpm.com.
   - Without BPM, use a default 110 BPM bob, or combine with A0 (the mic gives the real beat, pychromecast gives play/pause + title).
3. The service pushes `{playing, title, artist, bpm, position}` to the app over a WebSocket, and the app switches to `dancing`.

The hard part: the app is on HTTPS (GitHub Pages), so the browser blocks a plain `ws://192.168.x.x` connection (mixed content). Chrome 142+ also asks a "Local Network Access" permission before a public site talks to the LAN. Ways around it:

| Option | How | Cost | Trade-off |
|---|---|---|---|
| **A1-T Tailscale (recommended)** | Mini PC + phone (+ tablet) on Tailscale. `tailscale cert` gives the mini PC a real HTTPS certificate (`minipc.<tailnet>.ts.net`). The app opens `wss://minipc.<tailnet>.ts.net/duck`. | $0 (Personal plan: free, up to 6 users) | The Tailscale app must be on and connected on the phone/tablet. Machine names go into the public certificate log, so use a plain name like "minipc". |
| A1-S App served by the mini PC | The mini PC serves the app itself over HTTPS (Tailscale cert or Caddy), so the WebSocket is same-origin. | $0 | A second copy of the app to keep in sync. Without a valid cert, the mic (getUserMedia) is refused, because plain http on the LAN isn't a secure context. |
| A1-C Own local certificate | Self-signed CA installed on the phone, then `wss://192.168.x.x`. | $0 | Fiddly on Android; each device needs the CA; certificate warnings if it's wrong. Not recommended. |
| A1-P Plain http polling | `fetch('http://192.168.x.x:8765/state', {targetAddressSpace: 'local'})` with Chrome's Local Network Access permission. | $0 | Needs Chrome 142+ on Android, and the Local Network Access prompt; **not verified** for WebSocket, polling only. Test before relying on it. |

Steps for A1-T, about 1 to 1.5 days in total:
1. Install Tailscale on the mini PC and the phone, and enable HTTPS certificates (Pascal signs in to his own Tailscale account; no card needed for the free plan).
2. Python service: pychromecast listener → WebSocket server (`websockets`), plus a systemd unit and auto-restart.
3. App: add a "Home server" field in the settings (stored locally, like the key), a `dancing` state in `face-duck.js` (head bob on beat, eye squint, beak taps), and a fallback to A0 when the server is unreachable.
4. Tests: a mock server in the e2e suite; then a real test on the S20 FE with Spotify / YouTube Music casting to "Cuisine".

To check on the real speaker:
- Some music apps don't fill in title or player state on Cast. Spotify Connect, for example, can report less than YouTube Music.
- Test what "Cuisine" actually reports before promising titles.

---

## b) Flashduck's voice on the Google Home "Cuisine"

| Option | What it does | Cost | Notes |
|---|---|---|---|
| **B1 Default Media Receiver via pychromecast (recommended)** | The app sends the reply audio (WAV) to the mini PC over the same wss link. The mini PC serves it on the LAN and calls `media_controller.play_media(url, "audio/wav")` on "Cuisine". | **$0**, no registration | Google: "If you use the Default Media Receiver, you do not have to register your application." It plays the audio only (no duck on screen) and interrupts music already playing on "Cuisine". Adds about 1-2 s of delay. Needs option A1 (the mini PC) first. |
| B2 Remote Playback API from Chrome Android | Point an `<audio>` element at the reply and call `audio.remote.prompt()` to cast it. | $0, no server | **Not verified** on the S20 FE. Pascal has to pick "Cuisine" in a prompt each time; there's no automatic routing. Worth a quick test. |
| B3 Custom Web Receiver (the duck's face on a Cast screen) | Our own receiver page running on the Cast device. | **US$5 one-time, non-refundable Google Cast developer registration fee. Needs Pascal's order card. NOT registered.** | Only useful if "Cuisine" has a screen (Nest Hub). An audio-only Google Home can't show a face, so B1 gives the same result for $0. **First check: which model is "Cuisine"?** |

Sources:
- Fee: [Cast Developer Help, Developer Registration](https://support.google.com/cast-developer/answer/4512496?hl=en): "There is a one-time, non-refundable $5 registration fee charged for a Google Cast Developer account."
- Default Media Receiver needs no registration: [Google Cast, Registration](https://developers.google.com/cast/docs/registration).

---

## c) Mini TV face: later
- Needs a 2nd Freenove board. **Not bought; needs Pascal's order card.**
- Firmware goes in its own new, copied folder (for example `/workspace/flashduck-tv/`), fed by the same mini PC WebSocket.
- Keep the separation rule: no code or files from the other robot face projects.
- No work until the board exists and Pascal gives a go.

---

## Summary of costs
| Item | Cost | Needs order card |
|---|---|---|
| A0 mic dance | $0 | no |
| A1 mini PC + pychromecast + Tailscale | $0 (software) | no (Pascal signs in to Tailscale himself) |
| GetSongBPM tempo (optional) | $0, backlink required | no |
| B1 voice on "Cuisine" (Default Media Receiver) | $0 | no |
| B2 Remote Playback test | $0 | no |
| B3 Custom Cast receiver | **US$5 one-time** | **yes** |
| c) 2nd Freenove board | price to check when he decides | **yes** |

## Suggested order
1. A0, the mic dance, in the app alone.
2. Find out what "Cuisine" is (speaker or Nest Hub).
3. A1-T + B1 on the mini PC.
4. Only then think about B3 or the mini TV.
