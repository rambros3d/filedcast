# Fieldcast — High NVMe / I/O Usage on Startup: Investigation Report

- **Date:** 11 December 2026
- **App under test:** Fieldcast `v0.1.1` (installed RPM, `/usr/bin/fieldcast`, 12 MB)
- **Environment:** Fedora 43, GNOME on Wayland, NVIDIA GPU (`10de:25e2`)
  - `gtk3-3.24.52-1.fc43`, `webkit2gtk4.1-2.54.1-1.fc43`
  - Includes the v0.1.1 Linux workaround in `src-tauri/src/lib.rs`
    (`WEBKIT_DISABLE_DMABUF_RENDERER=1` default on Linux)
- **Report status:** Investigation only. No code fix was applied in this session
  (stopped by request). Recommended fixes are listed in §7.

---

## 1. Executive summary

Reported symptom: *"high NVMe usage as soon as the app starts"* — surprising for an
app that should be lightweight compared to OBS.

Findings, in one paragraph each:

1. **The app does not perform sustained writes to the NVMe drive.** Block-layer
   counters (`write_bytes` in `/proc/<pid>/io`) for every Fieldcast process stayed
   at ~0–49 KB for the entire observation window. There is no meaningful NVMe wear
   or write throughput caused by Fieldcast at idle/startup.

2. **There is a short startup read burst of ~82 MB** (binary + shared libraries +
   fonts), which then plateaus. This is normal for a WebKitGTK-based app and is
   the only real storage traffic involved.

3. **The real anomaly is in the WebKit web-content process**, which issued
   **1,426,517 write syscalls totalling 5.84 GB** (`wchar`) during the session,
   averaging ~4 KiB per write, with **0 bytes** reaching the block layer. Those
   writes go to non-storage destinations — almost certainly WebKit's shared-memory
   frame buffers (`/memfd:WebKitSharedMemory`) and/or IPC sockets — i.e. constant
   repaint/compositing traffic, not disk I/O. If the "NVMe usage" figure came from
   a monitor that counts `wchar` (bytes passed to `write()`), or from the startup
   read spike, this is the number being seen.

4. **Root cause of the continuous repaint/write traffic:** the frontend runs a
   `requestAnimationFrame` loop from the first render that calls
   `setAudioLevelDb(audioBus.getAudioLevelDb())` at 60 fps
   (`src/App.tsx:808-822`). With a live microphone/analyser
   (`src/engine/audioBus.ts:323-334`) the returned level is a jittering float, so
   React state changes ~60 times per second and re-renders the whole `App` tree
   (the level is passed down to three views). WebKit therefore repaints and
   re-composites continuously, even when idle and not recording.

5. Recording-related storage code (MediaRecorder → IndexedDB chunk vault) is
   **not** involved at startup/idle: it only starts from
   `handleStartRecording` (`src/App.tsx:897+`).

---

## 2. Methodology

All measurements were taken from the **installed release binary**
(`/usr/bin/fieldcast`, v0.1.1), not the local debug build, for reasons
documented in §8.

- Process tree captured with `pstree -p`.
- Per-process I/O sampled every 2 s from `/proc/<pid>/io` for the UI process and
  its direct children (WebKit network process, WebKit web process, `bwrap`/`glycin-svg`).
- CPU/thread counts from `ps` / `top -H`.
- Open file descriptors of the web process inspected via `/proc/<pid>/fd` and `fdinfo`.
- Code paths at startup audited in `src/` (intervals, `requestAnimationFrame`,
  storage writes).

### What the counters mean (important)

| Counter | Meaning |
|---|---|
| `rchar` / `wchar` | Total bytes passed to `read()`/`write()` syscalls — includes pipes, sockets, `/dev/null`, and shared memory (`memfd`). **Not** necessarily disk. |
| `read_bytes` / `write_bytes` | Bytes actually read from / written to the **block (storage) layer** — i.e. real NVMe traffic. |
| `syscr` / `syscw` | Number of read/write syscalls. |

A process can have huge `wchar` and zero `write_bytes` if it is writing to
sockets or shared memory. That distinction is the centre of this issue.

---

## 3. Evidence

### 3.1 Process tree at startup

```
fieldcast (UI process)
├── WebKitNetworkProcess
├── WebKitWebProcess          ← the anomaly is here
└── bwrap → bwrap → glycin-svg   (sandboxed SVG/icon loader, via glycin)
```

### 3.2 Startup storage reads (block layer, plateau after ~seconds)

| Process | `read_bytes` (final) | `write_bytes` |
|---|---|---|
| `fieldcast` (UI) | 27,291,648 (27.3 MB) | 4,096 |
| `WebKitNetworkProcess` | 1,306,624 (1.3 MB) | 49,152 |
| `WebKitWebProcess` | 53,641,216 (53.6 MB) | **0** |

Total startup reads ≈ **82 MB**, then flat. These are the ELF binary, WebKitGTK/
GTK shared libraries, fonts, and icon/SVG assets being paged in. Writes to disk
are effectively zero.

### 3.3 The web-process write anomaly

`WebKitWebProcess` `wchar` (bytes passed to `write()`/`writev()`), sampled every 2 s:

| Sample | `wchar` | Δ per 2 s | Rate |
|---|---|---|---|
| ~4 s | 2,132,832,352 | — | already 2.13 GB by first sample |
| ~6 s | 2,349,772,896 | 216,940,544 | ≈108 MB/s |
| ~8 s | 2,528,022,624 | 178,249,728 | ≈89 MB/s |
| ~10 s | 3,764,957,280 | 1,236,934,656 | ≈618 MB/s (burst) |
| ~12 s | 3,858,288,736 | 93,331,456 | ≈47 MB/s |
| ~14 s | 3,940,999,264 | 82,710,528 | ≈41 MB/s |
| ~16 s | 4,033,413,216 | 92,413,952 | ≈46 MB/s |
| ~18 s | 4,125,716,576 | 92,303,360 | ≈46 MB/s |
| ~20 s | 4,219,371,616 | 93,655,040 | ≈47 MB/s |
| ~22 s | 4,451,336,288 | 231,964,672 | ≈116 MB/s (burst) |

Later snapshot of the same process:

```
rchar:        1,027,837
wchar:    5,836,431,456      (5.84 GB)
syscr:          1,331
syscw:      1,426,517        (1.43M write syscalls → avg ≈4,091 bytes/write)
read_bytes: 53,641,216
write_bytes:          0
```

Key observations:

- Average write size ≈ **4 KiB** — page-sized chunks.
- `write_bytes = 0` throughout: none of this reaches storage.
- The peer processes do **not** show matching read growth
  (UI process `rchar` grew only ~200 KB over the same period; network process was flat),
  which rules out socket IPC as the main sink — bytes are being written into
  memory-mapped shared memory, whose readers don't increment `rchar`.
- The web process held three such buffers:
  `/memfd:WebKitSharedMemory (deleted)` (fds 18, 21, 22).
- `stdout`/`stderr` (fd 1/2 → log file) stayed at **0 bytes**, ruling out
  log-spam-to-file as the destination.
- CPU cost was modest in this run (UI ~1.7 % and web process ~2.9 % lifetime
  averages from `ps`), so this is primarily wasted memory-bandwidth / compositor
  wakeups and power, not pegged CPU. It still entirely defeats "idle".

### 3.4 Code-path audit (what runs at startup)

| Location | Behaviour | Role in this issue |
|---|---|---|
| `src/App.tsx:808-822` | `requestAnimationFrame` loop, **unconditional from mount**, calling `setAudioLevelDb(...)` every frame | **Primary suspect.** With live analyser input the value jitters → React re-render ~60×/s → constant WebKit repaint/composite → the 4 KiB shared-memory write stream. |
| `src/App.tsx:803-806` | `acquireMedia()` effect re-runs on mount/preset change | Starts the audio bus at startup, feeding the loop above. |
| `src/engine/audioBus.ts:323-334` | `getAudioLevelDb()` returns unquantised RMS float (or exactly `-60` in silence) | In a quiet room the value may sit at `-60` and React bails out; with any mic noise it varies every frame. |
| `src/engine/audioBus.ts:142-143` | Noise-gate ticker `setInterval(..., 33)` (~30 Hz) started in `ensureContext()` | Minor CPU; does not write to disk. Audit item only. |
| `src/engine/videoEffects.ts:91` | `setInterval(renderFrame, 33)` | Only when effects are started; audit item, not proven active at idle. |
| `src/components/ProgramStageCanvas.tsx:161-163` | 1 s countdown interval | Only for "starting soon" slates. Not a contributor. |
| `src/engine/localRecorder.ts`, `src/core/vaultDb.ts` | MediaRecorder chunks → IndexedDB | Only after user presses record. **Not** involved at startup. |

---

## 4. Root cause

**Two separate things are being conflated in the "high NVMe usage" report:**

1. **Real NVMe traffic is normal and brief** — ~82 MB of reads at startup
   (binary + WebKit/GTK libraries + fonts), ~0 writes. This shows up as a
   short spike in any disk-utilisation graph and is the only storage activity.

2. **The sustained "write" storm is not disk I/O at all.** The WebKit web
   process writes gigabytes of 4 KiB chunks to shared-memory frame buffers
   because the application repaints continuously at 60 fps, driven by the
   audio-meter `requestAnimationFrame` → React-state loop in
   `src/App.tsx:808-822`. Any monitoring tool that surfaces `wchar`
   (total `write()` bytes) as "disk writes", or that was sampled during the
   startup burst, will report alarming numbers "as soon as the app starts".

Confidence: the counter evidence (huge `wchar`/`syscw`, zero `write_bytes`,
flat peer `rchar`, `WebKitSharedMemory` memfds, 0-byte log file) is conclusive
that the traffic is **not** NVMe writes and is **not** logging. The specific
destination fd of each write was not captured (see §6); the shared-memory /
compositing explanation is strongly supported but the final per-fd confirmation
is listed as follow-up work.

Why this matters despite zero disk writes: a supposedly lightweight,
OBS-class tool should be able to sit idle at ~0 % CPU with no compositor
traffic. Currently it keeps the web process, the compositor path, and the GPU
path busy forever, wasting power and memory bandwidth, and it pollutes any
I/O monitoring with gigabytes of phantom "writes".

---

## 5. Comparison with OBS

Not measured in this session (no OBS install/benchmark was performed; the
Flatpak commands mentioned during the session were not executed). For context
only: OBS is a native Qt application with no WebKit web-process/compositor
split, so this specific failure mode (browser-engine repaint loop writing to
shared memory) does not exist there. A fair A/B would compare idle CPU and
`/proc/<pid>/io` deltas over 60 s for both apps; the acceptance targets in §7
are phrased so such a comparison can be run.

---

## 6. Limitations / open questions

- `strace -p` on the running web process is blocked
  (`kernel.yama.ptrace_scope = 1` → `Operation not permitted`), and a
  follow-the-forks `strace -f` launch was interrupted before producing output.
  Confirming the exact destination fd per write remains open; it does not
  affect the "not NVMe" conclusion, which rests on `write_bytes`.
- Measurements are from one machine (Fedora 43, NVIDIA + Wayland, warm page
  cache). On a cold cache the ~82 MB startup read will appear larger/slower
  faults will dominate; the `wchar` repaint behaviour is GPU/driver-independent
  in principle but rates may vary.
- Whether the meter loop produces traffic in a *silent* room depends on mic
  noise crossing the `-60 dB` floor in `getAudioLevelDb()`.

---

## 7. Recommended fixes (not yet implemented)

Priority order:

1. **Stop driving React state at 60 fps for the audio meter** (`src/App.tsx:808-822`).
   Options, best first:
   - Update the meter imperatively (ref → style/canvas) so no re-render occurs; or
   - Move the level into a leaf component that subscribes locally and throttles
     itself to 10–15 Hz; and/or quantise to 1 dB and skip unchanged values;
   - Pause the loop entirely when `document.hidden` or when no audio bus exists.
2. **Split the recording clock** out of the same rAF loop: a 250 ms interval (or a
   ref-updated text node) is enough for an elapsed-time readout.
3. **Audit the 33 ms interval timers** (`audioBus.ts:143`, `videoEffects.ts:91`):
   start them only while their feature is active, and stop them when idle.
4. **Re-measure after the fix** with the sampling loop below. Acceptance criteria
   for an idle minute (app open, not recording):
   - Web-process `wchar` delta < 10 MB over 60 s (vs. multiple GB today),
   - `write_bytes` ≈ 0, combined CPU < ~1 %,
   - audio meter and recording clock still animate correctly.
5. **Optional startup trims:** code-split rarely used views, inline critical SVG
   icons (avoid the `glycin-svg` loader path at first paint), and subset fonts —
   these reduce the ~82 MB startup read burst but are secondary.

### Reproduction / verification snippet

```bash
/usr/bin/fieldcast &  PID=$!
sleep 3
for i in $(seq 1 10); do
  for p in $PID $(pgrep -P $PID); do
    awk -v p=$p -v c="$(cat /proc/$p/comm)" \
      '/^(rchar|wchar|read_bytes|write_bytes):/{printf "%s=%s ",$1,$2} END{print "pid="p" "c}' \
      /proc/$p/io
  done
  sleep 2
done
```

Watch `wchar` (the repaint stream) vs `write_bytes` (real NVMe writes).

---

## 8. Methodology correction (disclosure)

An earlier automated sample reported `syscr = 16,932,864` for the main process.
That number was an artefact: the sampling `awk` pattern mapped `/proc/<pid>/io`
fields onto the wrong labels, so the value printed as "syscr" was actually
`read_bytes` (16.9 MB). Correctly-labelled re-measurements (§3) show ~2.3 k read
syscalls and no such anomaly. That figure is retracted and should not be quoted.

Also note: earlier runs used the local debug binary
(`src-tauri/target/debug/fieldcast`, 202 MB) built against a placeholder
`dist/index.html`. Those runs do not exercise the real UI and were discarded;
all conclusions above are from the installed v0.1.1 RPM binary.

---

*End of report.*
