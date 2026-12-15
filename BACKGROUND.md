# Can Flashduck keep listening in the background? (research, Dec 15, 2026)

Asked by Pascal (09:42 Toronto): « mode qui fonctionne encore en arrière plan ». Research only, nothing built.

## Short answer
**No, not as a web app (PWA) on Android Chrome.** When the tab is hidden, the screen turns off or another app opens, Android counts Chrome as a background app. Background apps can't use the mic, and the page gets throttled or frozen. Flashduck 1.2.0 handles this with « Toujours prêt »: full screen plus the screen kept on. The duck works as long as the tablet stays on Flashduck with the screen on (plug it in).

## What the official docs say
| Fact | Source |
|---|---|
| Since Android 9, an app running in the background "cannot access the microphone or camera"; the fix is a foreground service. Applies to all apps, Chrome included. | developer.android.com/about/versions/pie/android-9.0-changes-all ("Limited access to sensors in background") |
| A microphone foreground service needs `FOREGROUND_SERVICE_MICROPHONE` + `RECORD_AUDIO`, and **can't be started while the app is already in the background** (while-in-use rule). | developer.android.com/develop/background-work/services/fgs/service-types (Microphone) |
| Screen Wake Lock: only for visible, active pages; the system releases it when the page is hidden or the battery is low, and it can refuse it (power saver). | developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API |
| Same for a page in Chrome or in a TWA: the mic is lost about 1 minute after going to the background. A Chrome team answer: add a native foreground service to the TWA wrapper app (android-browser-helper 2.2.0+), which may also cover Chrome. | github.com/GoogleChrome/android-browser-helper/issues/197 |
| Developers report that getUserMedia stops as soon as the screen locks, on Android Chrome, Samsung Internet and iOS Safari. | stackoverflow.com/questions/79810064 |
| Web Audio playback with the screen off gets muted ("AudioHardening background playback would be muted for com.android.chrome", Android 16) unless Chrome sees real media playing. The workaround is a silent-audio loop: a hack, not used. | github.com/bookorbit/bookorbit/issues/2124 |
| Play Console: limited distribution is **free for up to 50 devices**; full distribution is a **one-time US$25** fee. | support.google.com/android-developer-console/answer/16640817 |

## Options (none built; any purchase needs Pascal's order card)
| Option | What it gives | Cost | Effort | Privacy / risk |
|---|---|---|---|---|
| **A. Stay a PWA + « Toujours prêt » (done in 1.2.0)** | Works while the tablet shows Flashduck with the screen on. Mic stops when hidden. | $0 | done | Best: the mic never runs unseen. Uses battery, so plug the tablet in. |
| B. Android kiosk / screen pinning (Settings › Security › Pin app) + « Toujours prêt » | Keeps Camille on Flashduck, so it stays in front. Not true background. | $0 | 10 min of settings, no code | Good. The tablet is locked to one app until unpinned. |
| C. TWA (Bubblewrap) + a native foreground service (android-browser-helper) | Mic may keep working when minimized, with a notification. Officially only "should transitively apply to Chrome", so it is not guaranteed. The FGS must start while the app is visible. | $0 with limited distribution (≤ 50 devices, APK sideloaded), or US$25 for the Play Store | Medium: Android Studio/Gradle, signing key, asset links, Java/Kotlin service, test on the tablet | Persistent notification. Mic can run while hidden: needs a clear on/off switch for Camille. |
| D. Capacitor native wrapper + a foreground-service plugin (e.g. Capawesome, microphone type) + native mic/STT | Real background mic and audio, under app control. | $0 limited distribution / US$25 Play. Capawesome plugins may need a paid sponsorship: check before choosing. | High: native build, plugins, rework audio code, Android 14+ FGS rules, Play review if published | Highest risk: a kid's mic open in the background. Needs strong safeguards. |
| E. Silent-audio loop / other tricks | Can keep Chrome "playing" with the screen off, but the mic is still blocked by Android 9+. | $0 | small | A hack, fragile, against the "no hacks" rule. **Not recommended.** |

## Recommendation
Keep A, and add B (screen pinning) if Camille leaves the app. Only consider C if Pascal really needs listening with the screen off, knowing it may not work reliably and needs a native build on the tablet. D is a native-app project, not a PWA tweak.
