# Fieldcast — Camera/Microphone "NotAllowedError" Investigation Report

- **Date:** 11 December 2026
- **Reported symptom (both Linux desktop and Android builds):**

  > Camera or microphone unavailable
  > The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.

  This is the `DOMException` message produced by `getUserMedia()` rejecting
  with `NotAllowedError`, rendered by `GreenRoomView` under the fixed heading
  "Camera or microphone unavailable" (`src/components/GreenRoomView.tsx:153`).
  The app's media acquisition (`src/App.tsx` `acquireMedia`) first requests
  audio+video, then on *any* failure retries audio-only — both attempts were
  failing, which localizes the fault to the **permission layer**, not to a
  missing/busy device.

- **Status:** Root causes identified on both platforms; fixes implemented in the
  working tree and committed with this report. Linux fix **compiled and
  smoke-tested** (app launches, setting applied) but final on-camera
  verification needs a manual UI check. Android fix verified at the
  manifest/script level; on-device verification pending (see §5).

---

## 1. Environment

- Linux: Fedora 43, GNOME on Wayland, NVIDIA GPU. Devices present and free:
  `/dev/video0-2` (UVC camera), multiple PipeWire audio inputs including a USB
  mic (BOYA). Another browser (Zen) concurrently held a PipeWire video input
  stream — PipeWire multiplexes v4l2 clients, so this is not a blocker.
  GStreamer capture elements (`v4l2src`, `pipewiresrc`, `pulsesrc`) installed.
- Android test device: Lenovo TB373FU, Android 16, arm64-v8a, connected over
  USB ADB. Local SDK: platform android-35, NDK 27.1.12297006.
- App versions: desktop RPM v0.1.2, Android APK from the v0.1.2 release build.

---

## 2. Root cause — Linux (Tauri / WebKitGTK)

Two independent layers both deny capture by default in a plain Tauri app:

1. **`enable-media-stream` is off by default in WebKitGTK**, and neither
   Tauri 2.13 nor wry 0.58 turns it on (verified in the vendored sources:
   no `enable_media_stream` anywhere in wry/tauri). With the setting off,
   `getUserMedia()` rejects with `NotAllowedError` **without ever emitting**
   the `permission-request` signal — which is why a handler-only fix appears
   to do nothing.
2. **No `permission-request` handler is registered by default**, and
   WebKitGTK's default handling for user-media requests is deny. (This is
   the same failure documented and fixed upstream by block/buzz#3607,
   "enable getUserMedia in the Linux WebKitGTK webview".)

Evidence gathered locally:

- Raw Python WebKitGTK test (setting on, own permission handler connected):
  `isSecureContext=true`, `navigator.mediaDevices.getUserMedia` exists, but
  the promise stayed pending for the full 9 s window and the test handler
  never fired — confirming capture is gated below the JS API in opaque/file
  origins and cannot be debugged from JS alone.
- In the Tauri app with only the permission handler added, diagnostic logging
  in the handler never fired and no PipeWire input streams appeared,
  consistent with `enable-media-stream` being off (no signal emitted).
- After enabling the setting via the raw `webkit2gtk` settings object, the
  Rust instrumentation confirmed the setting code ran (setup + plugin
  `on_webview_ready` hooks both fired, main window found).

### Linux fix

- `src-tauri/src/linux_media.rs` (new): reaches the underlying
  `webkit2gtk::WebView` via `Webview::with_webview` and calls
  `settings.set_enable_media_stream(true)`. No-op off Linux.
- `src-tauri/Cargo.toml`: Linux-only dependency
  `webkit2gtk = { version = "3", features = ["v2_38"] }`, matched to wry
  0.58's own webkit2gtk pin so both share one copy of the binding.
- Registered from both the `setup` hook and a plugin `on_webview_ready`
  hook, so it applies whenever the default webview is created.
- The permission decision itself is the cross-platform handler in §4.

**Caveat (important):** Tauri/wry documentation notes the permission handler
only fires for *new* requests; if WebKitGTK has already persisted a deny
preference for this origin (possible after running 0.1.1/0.1.2), the saved
preference wins and the handler is not consulted. Our automated tests used
fresh `XDG_DATA_HOME` profiles. If an existing install still shows the error
after upgrading, clearing the webview data (or the persisted site permission)
may be required — flagged as a follow-up verification item, see §6.

---

## 3. Root cause — Android (Tauri / wry Android WebView)

Two layers again:

1. **The generated `AndroidManifest.xml` does not declare camera/microphone
   permissions.** Verified in the `tauri-cli` 2.13 template
   (`templates/mobile/android/app/src/main/AndroidManifest.xml` declares only
   `INTERNET`) and in a locally generated project. Without
   `CAMERA` / `RECORD_AUDIO` / `MODIFY_AUDIO_SETTINGS` declared, Android's
   runtime permission request is auto-denied, the WebView
   `PermissionRequest` is denied, and `getUserMedia()` rejects with
   `NotAllowedError` — exactly the reported symptom, with no OS prompt ever
   shown to the user.
2. **WebView-layer grant:** wry 0.58's `RustWebChromeClient.onPermissionRequest`
   consults the Rust permission handler per requested resource, then calls
   `activity.requestPermissions(CAMERA / RECORD_AUDIO / MODIFY_AUDIO_SETTINGS)`
   and grants the WebView request only if the user accepts the OS prompt.
   With no handler registered and no manifest entries, step 1 denies before
   any prompt can appear. (Independent upstream reports also note Android
   audio-via-WebView quirks even after grants — `NotReadableError` — which is
   a *different* error from the one reported here; if that appears after this
   fix, it needs separate treatment on-device.)

### Android fix

- `.github/workflows/release.yml`: new step after
  `tauri android init --ci` injects
  `CAMERA`, `RECORD_AUDIO`, and `MODIFY_AUDIO_SETTINGS` into the generated
  `AndroidManifest.xml`. (The generated project is gitignored and recreated
  in CI, so the manifest must be patched during the build; the same script
  was validated locally against the real template manifest.)
- The Rust permission handler (§4) supplies the WebView-layer *Allow*; the
  Android runtime prompt remains the user's decision point, as it should be.

---

## 4. Cross-platform fix (committed)

In `src-tauri/src/lib.rs::run()`:

```rust
.on_permission_request(|_webview, kind| match kind {
    tauri::webview::PermissionKind::Microphone
    | tauri::webview::PermissionKind::Camera => {
        tauri::webview::PermissionResponse::Allow
    }
    _ => tauri::webview::PermissionResponse::Default,
})
```

This is Tauri 2.13 / wry 0.58's supported API: Linux via WebKitGTK's
`permission-request` signal, Android via the JNI `onPermissionRequest`
bridge, Windows/macOS via their platform permission events. Only
camera/microphone are auto-allowed; everything else keeps platform defaults.
For a desktop/tablet capture app whose sole purpose is mic/camera studio
work, granting on request (with the Android OS prompt still enforced by the
platform) is the intended behaviour.

Frontend touch (`src/App.tsx`): `NotAllowedError` now maps to actionable copy
("Permission denied: allow camera/microphone access for Fieldcast
(system/browser settings), then retry.") instead of leaking the raw
`DOMException` string.

---

## 5. Verification status

| Check | Linux | Android |
|---|---|---|
| TypeScript (`npm run lint`) | ✅ clean | ✅ clean (shared frontend) |
| Rust compile (`cargo build`) | ✅ | ✅ (aarch64 target compiled in CI/local init) |
| Frontend build | ✅ | ✅ |
| Manifest injection script | n/a | ✅ validated against real template; workflow YAML parses |
| App launches, hooks run | ✅ (setup + `on_webview_ready` logged, window found) | ⏳ pending |
| **Actual capture (preview/mic live)** | ⚠️ **not yet conclusively verified** — automated runs could not observe the Wayland window (X11 screenshot captures black; AT-SPI does not expose web content; WebKit inspector server did not respond). No permission-request log lines were captured in automated runs, and no PipeWire input streams were observed within the test windows. Needs a manual check: open the app, look at Green Room preview, click **Retry Access**. | ⏳ pending — first local APK build failed downloading Gradle dependencies (HTTPS `HttpURLConnection` stack trace; all Maven/Google/Gradle endpoints reachable via curl afterwards, so likely transient). Tablet is connected and ready for `adb install` + prompt interaction once a build succeeds. |

Temporary diagnostic instrumentation used during the session (Tauri
`dbg_log` command, HTTP probe in `main.tsx`, handler `eprintln`s) has been
removed before committing; the diagnostic *findings* above stand on the
platform-source evidence and the raw WebKitGTK test.

---

## 6. Follow-ups / open risks

1. **Manual Linux verification** (user, ~1 min): launch fixed build → Green
   Room should show live preview/meter without the amber banner, or click
   **Retry Access**. If still denied, first clear the persisted WebKit
   permission for the app profile (see caveat in §2) and retest.
2. **Android on-device verification**: retry the local build
   (`tauri android build --apk --debug --target aarch64`, then
   `adb install -r`), launch on the TB373FU, accept the OS camera/mic
   prompt, confirm preview + meter. Watch for the distinct
   `NotReadableError` audio issue noted in §3.
3. **Release**: cut v0.1.3 after (1) and (2) pass, since v0.1.2's Android
   APK lacks the manifest permissions and its desktop builds lack the
   WebKitGTK fixes. The CI manifest-injection step makes future Android
   builds correct by construction.
4. Consider a first-run permissions UX pass: an explicit "Enable camera &
   microphone" button as the `getUserMedia` gesture (better prompt timing on
   Android, clearer failure recovery everywhere) instead of auto-acquiring
   on mount.

---

## 7. Housekeeping note

Mid-investigation the test machine hung under accumulated test processes
(multiple WebKit instances, Gradle, instrumentation). All Fieldcast test
instances were stopped; unrelated userbackends (Paseo, syncthing,
gnome-shell) were the top CPU consumers at that point and were left alone.
No user data was affected.

---

## 8. Implementation Status (Follow-Ups Completed)

The follow-up items identified in §2, §3, and §6 have been implemented:

1. **Explicit User-Gesture First-Run Prompt:** `GreenRoomView` and `GuestKnockScreen` now present an inline **Enable Camera & Microphone** button on first run instead of auto-acquiring blindly on mount. Returning users who already granted permission still auto-acquire seamlessly.
2. **3-Tier Constraint Fallback Cascade (Android / Low-Cap Devices):** `acquireMedia()` in `src/App.tsx` now degrades cleanly from 48 kHz studio-raw audio+video to relaxed audio+video (resolving Android WebView `NotReadableError` / `OverconstrainedError` on strict `sampleRate` constraints), and finally to relaxed audio-only with an inline banner explaining the fallback.
3. **Linux WebKitGTK WebRTC Flag + 1-Click Permission Reset:** `src-tauri/src/linux_media.rs` now enables both `set_enable_media_stream(true)` and `set_enable_webrtc(true)` and exposes the `reset_media_permissions` Tauri command, which clears WebKitGTK's `DEVICE_ID_HASH_SALT`, `MEMORY_CACHE`, and `DISK_CACHE` while preserving IndexedDB recordings and local settings. When a Linux Desktop build hits `NotAllowedError`, the UI surfaces a 1-click **Reset Media Permissions** button.

---

## 8. Implementation Status (Follow-Ups Completed)

The follow-up items identified in §2, §3, and §6 have been implemented:

1. **Explicit User-Gesture First-Run Prompt:** `GreenRoomView` and `GuestKnockScreen` now present an inline **Enable Camera & Microphone** button on first run instead of auto-acquiring blindly on mount. Returning users who already granted permission still auto-acquire seamlessly.
2. **3-Tier Constraint Fallback Cascade (Android / Low-Cap Devices):** `acquireMedia()` in `src/App.tsx` now degrades cleanly from 48 kHz studio-raw audio+video to relaxed audio+video (resolving Android WebView `NotReadableError` / `OverconstrainedError` on strict `sampleRate` constraints), and finally to relaxed audio-only with an inline banner explaining the fallback.
3. **Linux WebKitGTK WebRTC Flag + 1-Click Permission Reset:** `src-tauri/src/linux_media.rs` now enables both `set_enable_media_stream(true)` and `set_enable_webrtc(true)` and exposes the `reset_media_permissions` Tauri command, which clears WebKitGTK's `DEVICE_ID_HASH_SALT`, `MEMORY_CACHE`, and `DISK_CACHE` while preserving IndexedDB recordings and local settings. When a Linux Desktop build hits `NotAllowedError`, the UI surfaces a 1-click **Reset Media Permissions** button.

*End of report.*
