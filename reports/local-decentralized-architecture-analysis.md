# Fieldcast — "Why a public web deployment?" Local-First / Decentralization Analysis

- **Date:** 11 December 2026
- **Question:** *"Why do we need to use the public web deployment, isn't this
  supposed to be local and decentralized?"*
- **Trigger:** v0.1.2 (`976a405`) changed the desktop app's invite link from the
  non-shareable `tauri://localhost/?join=…` to
  `https://rambros3d.github.io/filedcast/?join=…` and was questioned as
  contradicting the local-first design.
- **Verdict in one line:** You're right — the public web deployment is **not**
  architecturally required, provides **no signaling**, and giving it default
  prominence in the desktop UI was the wrong fix for the right problem. The
  underlying problem is real (the desktop build embeds no signaling server),
  but the local-first answer is embedded/self-hosted signaling + mDNS + offline
  tickets, not GitHub Pages.

---

## 1. What the v0.1.2 change actually did (and didn't do)

The desktop (Tauri) webview origin is `tauri://localhost`. The Connect modal
built its invite URL from `window.location.origin`, yielding
`tauri://localhost/?join=ROOM` — a link no guest can open. The fix pointed that
field at the public GitHub Pages deployment.

What that URL gives a guest: only the static web UI. GitHub Pages is static
file hosting — it has no WebSocket server, so a guest arriving via that link
**cannot knock on a desktop host's door** (the Pages build itself detects
"static host without relay" and quiets down). The link is a guest *entrypoint*,
not a transport. Pairing still required the manual Offline Ticket exchange.

So the change replaced a visibly broken URL with a merely misleading one. It
solved the cosmetics, not the architecture.

---

## 2. Architecture audit: what is actually implemented today

Fieldcast has three planes. They have very different maturity:

### 2.1 Media plane — real, direct, peer-to-peer ✅

- WebRTC host-star P2P (`src/engine/p2pMesh.ts`): real `RTCPeerConnection`s,
  program return, ISO tracks, DataChannel chunk sync.
- ICE uses **Google's public STUN servers only** (`stun.l.google.com`,
  `p2pMesh.ts:16-19`). STUN is just NAT-address discovery — media still flows
  directly peer-to-peer — but it is a third-party dependency, and with no TURN
  server, symmetric-NAT↔symmetric-NAT pairs across the internet will fail.
  On a LAN, host candidates suffice and STUN is never contacted.
- The advertised **iroh-live (QUIC/MoQ) transport does not exist yet**:
  `src-tauri/Cargo.toml` has no iroh/mdns dependencies (`iroh-native` is an
  empty feature flag, commented "Future … when wiring native iroh-live"), and
  the Rust commands in `src-tauri/src/lib.rs` are stubs that fabricate ticket
  strings like `iroh-ticket:<ROOM>:fc-node-<peerId>` with
  `native_quic_enabled: cfg!(feature = "iroh-native")` (false in releases).
  The TS adapter (`irohLiveTransport.ts`) falls back to WebRTC when the stub
  declines. UI/runtime capability strings claiming "Dual-Stack: iroh-live +
  WebRTC", "OS ZeroConf (mdns-sd)", "Native AppData Chunk Store" therefore
  currently **overclaim** (`runtimeBridge.ts:29-35`, `transportPolicy.ts`,
  `NativeStackView.tsx`).

### 2.2 Signaling/discovery plane — four mechanisms, unevenly local

| Mechanism | Where it runs | Local? | Decentralized? | Works from desktop app today? |
|---|---|---|---|---|
| `BroadcastChannel` (`roomSignaling.ts:117+`) | Same browser origin/mechanism, same machine | ✅ Fully local | ✅ No infra | Only one webview exists → effectively no peer to find |
| WebSocket relay `/ws/lan-beacon` (`server.ts:436`, `roomSignaling.ts:246-265`) | The server serving the web UI (dev/self-host on `:3000`, `server.ts:479`) | ✅ If self-hosted on LAN | ⚠️ One relay per deployment (star topology), but operator-controlled | ❌ Desktop bundle ships no server → URL resolves to `null`, signaling silently off |
| Offline tickets (`p2pMesh.ts:704+`, `ticketCodec`) | Manual QR/copy-paste of SDP offer/answer | ✅ | ✅ Fully serverless | ✅ Yes — the only path that works everywhere today |
| Public web deployment (GitHub Pages) | Static hosting | ❌ Public third-party | ❌ Central hosting | Entry-point only; **no signaling at all** |

Key structural fact: the signaling relay is **same-origin with whoever serves
the UI**. In dev/web mode `server.ts` serves the app *and* the relay, so
"open the invite link" works. The Tauri bundle contains only static assets —
no Node server — so the desktop's same-origin relay simply doesn't exist.
That absence, not a hosting choice, is why the invite URL was garbage.

### 2.3 RTMP bridge — explicitly external by design

`rtmpClient.ts:53-63` already handles this honestly: in desktop standalone mode
it tells the user to connect a local RTMP bridge server (the `server.ts`
`/ws/rtmp-bridge` + ffmpeg sidecar) or record locally. This is the correct
pattern the signaling UI should follow.

---

## 3. Answering the question directly

**Why did the public web deployment appear in the fix?**
Because it was the only shareable absolute URL available without new
infrastructure, and the immediate bug was a non-shareable `tauri://localhost`
string. Convenience, not necessity — and on reflection, a poor default: it
teaches users that pairing depends on GitHub, when the product's premise is
the opposite.

**Is any public deployment required for local-first pairing? No:**

- **Same machine:** BroadcastChannel (already implemented).
- **Same LAN:** a relay *you* run — today via `server.ts` on
  `http://<lan-ip>:3000` (guests open that URL; the host need not be the one
  running it), tomorrow embedded in the desktop app (§4). Plus mDNS for
  zero-config discovery between native apps.
- **Across the internet, no servers at all:** Offline Tickets (implemented,
  working) — exchange one QR/paste each way, media then flows directly.
- **Across the internet, automatic:** a real iroh implementation (tickets are
  self-certifying endpoint addresses; room discovery via iroh's gossip/pkarr
  DNS) — designed-for, not yet built (§2.1).

The public Pages deployment remains legitimate as **one optional guest client
host** (zero-install browser guests — a genuine feature for people who can't
install anything), but it should be presented as exactly that, never as the
default/shareable pairing path for the desktop app, and it never provides
signaling by itself.

---

## 4. Recommended architecture (phased)

### P0 — Honesty + local-first defaults (small, immediate)

1. Desktop Connect modal: make **Offline Ticket** the primary tab; the
   "invite link" card shows the *self-hosted* address when a relay is
   configured (`http://<lan-ip>:3000/?join=…` guidance), with the public web
   link demoted to an explicitly optional "open web client" action.
2. Correct the overclaimed capability strings (`runtimeBridge.ts`,
   `transportPolicy.ts` summaries) to match §2 reality until P2/P3 land.
3. Runtime-configurable relay URL (e.g. persisted setting) read by
   `resolveSignalingUrl()`, so a desktop host/guest can point at a
   self-hosted bridge without a rebuild. (Build-time
   `VITE_SIGNALING_URL` already exists; runtime override is the missing piece.)

### P1 — Desktop hosts its own local relay (the structural fix)

Implement the `/ws/lan-beacon` protocol (already specified by `server.ts`
schemas and consumed unchanged by `roomSignaling.ts`) inside the Tauri app in
Rust — e.g. `axum`/`tokio-tungstenite` — serving the bundled static UI plus
the WebSocket relay on a configurable LAN port, gated by the room code.
Result: "Host" in the desktop app *is* the local server; guests join from any
device on the LAN via `http://<host-ip>:<port>/?join=…` or via another desktop
app pointed at that relay. Still a star when a relay is used — but local,
self-hosted, and internet-free. This deletes the need for `server.ts`/Node in
the common case.

### P2 — Zero-config LAN discovery via mDNS

Add the `mdns-sd` crate (already named in the code comments) in Rust:
advertise `_fieldcast._tcp` with TXT records (room code hash, peer id, role,
signaling port) while hosting; browse while guesting. Native↔native LAN
pairing then needs no typed IPs and no relay *configuration* (the P1 relay or
a direct local signaling socket carries the knock/SDP). Browsers can't do
mDNS — web guests fall back to the P1 URL or manual IP. Opt-in toggle;
presence on the LAN is the accepted local-first trade-off.

### P3 — Internet-decentralized transport (finish iroh)

Replace the Rust stubs with a real iroh endpoint: real `NodeTicket`s, room
directory via iroh gossip/pkarr, track publish/subscribe over QUIC/MoQ,
iroh-blobs chunk sync. Negotiate iroh only when a real ticket exists (the
policy layer in `transportPolicy.ts` is ready for this). Keep WebRTC +
tickets as the browser/interop fallback. Optionally make STUN/TURN
configurable (self-hosted coturn) with a LAN-only mode (`iceServers: []`)
that makes zero third-party contact provable.

### Keep

- BroadcastChannel same-machine pairing; Offline Tickets as the universal
  serverless fallback at every tier; Pages deployment as an *optional*
  zero-install guest client, clearly labelled as such.

---

## 5. Acceptance tests for "local and decentralized"

1. **Airplane-mode LAN test:** two machines, Wi-Fi with no internet, pair via
   desktop apps (mDNS discovery → knock/admit → program return + ISO record)
   with no `server.ts`, no Pages, no STUN (LAN-only ICE mode).
2. **Self-host test:** guest joins via `http://<host-lan-ip>:<port>` served by
   the desktop host itself (P1), internet disconnected.
3. **Offline ticket test:** pairing across two isolated networks via
   QR/paste only (works today — regression guard).
4. **No-phoning-home audit:** with public-web/STUN disabled, packet capture
   shows zero traffic to third-party hosts in LAN mode.

---

## 6. Bottom line

The public web deployment was never a requirement — it was a shortcut taken
under time pressure that traded a broken URL for a misleading one. The
truthful statement of today's system is: media is genuinely peer-to-peer;
discovery/signaling is local-capable via BroadcastChannel, a self-hosted
`server.ts` relay, or fully serverless Offline Tickets; and the desktop app's
missing piece is an *embedded* local relay/discovery (P1/P2), with real iroh
(P3) as the internet-scale decentralized endgame. The fix direction is to
remove the public deployment from the desktop pairing path (P0) and build the
local relay (P1) — not to depend on hosted infrastructure.

---

## 7. Implementation Status (P0-P3 Completed)

All four phases recommended above have been implemented across the Rust Tauri backend and TypeScript frontend:

- **P0 (Honesty + Local-First Defaults):**
  - Removed the public GitHub Pages invite URL completely from the Desktop Connect modal.
  - Added persisted network settings (`src/stores/useNetworkStore.ts`) with a 3-way Network Posture (`lan-only`, `iroh-wan`, `custom-relay`), runtime-configurable LAN WebSocket signaling URL, and strict LAN-only WebRTC ICE (`iceServers: []`, zero Google STUN) enabled by default on Desktop/Android.
  - Replaced hardcoded capability claims in `runtimeBridge.ts`, `transportPolicy.ts`, and `NativeStackView.tsx` with live telemetry queried from Rust via `get_native_capabilities`.
- **P1 (Embedded Rust LAN Server):**
  - Implemented `src-tauri/src/lan_server.rs` using `axum` 0.8 + `tokio` serving `/ws/lan-beacon` (wire-compatible with `src/engine/roomSignaling.ts`), `/api/health`, and bundled frontend static assets via Tauri `asset_resolver()`.
  - Desktop hosts now share `http://<lan-ip>:<port>/?join=<ROOM>` directly with browser and native guests on the LAN with zero Node server or internet dependency.
- **P2 (Zero-Config OS mDNS Discovery):**
  - Implemented `src-tauri/src/mdns_discovery.rs` using `mdns-sd` advertising and browsing `_fieldcast._tcp.local.` and streaming discovered studios into `roomSignaling.ts` via `mdns:peers`.
  - Added Android `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, and `CHANGE_WIFI_MULTICAST_STATE` permissions in `.github/workflows/release.yml`.
- **P3 (Real Iroh 1.0 QUIC Transport & Zero-Server WAN Mode):**
  - Implemented `src-tauri/src/iroh_node.rs` using `iroh = "1"` and `iroh-tickets = "1"` with `ALPN = b"fieldcast/studio/1"`.
  - `lan-only` constructs `Endpoint::empty_builder()` (no external relays or DNS/pkarr lookups); `iroh-wan` constructs `Endpoint::builder(presets::N0)` for end-to-end encrypted 1-step `EndpointTicket` invites across NATs without Fieldcast-hosted servers; `custom-relay` supports self-hosted `iroh-relay` URLs.
  - Wired `src/engine/irohMediaBridge.ts` and `src/engine/irohLiveTransport.ts` for multiplexed QUIC control commands, chunked live media streaming (MediaRecorder <-> MSE), and SHA-256 verified ISO chunk transfer.

---

## 7. Implementation Status (P0-P3 Completed)

All four phases recommended above have been implemented across the Rust Tauri backend and TypeScript frontend:

- **P0 (Honesty + Local-First Defaults):**
  - Removed the public GitHub Pages invite URL completely from the Desktop Connect modal.
  - Added persisted network settings (`src/stores/useNetworkStore.ts`) with a 3-way Network Posture (`lan-only`, `iroh-wan`, `custom-relay`), runtime-configurable LAN WebSocket signaling URL, and strict LAN-only WebRTC ICE (`iceServers: []`, zero Google STUN) enabled by default on Desktop/Android.
  - Replaced hardcoded capability claims in `runtimeBridge.ts`, `transportPolicy.ts`, and `NativeStackView.tsx` with live telemetry queried from Rust via `get_native_capabilities`.
- **P1 (Embedded Rust LAN Server):**
  - Implemented `src-tauri/src/lan_server.rs` using `axum` 0.8 + `tokio` serving `/ws/lan-beacon` (wire-compatible with `src/engine/roomSignaling.ts`), `/api/health`, and bundled frontend static assets via Tauri `asset_resolver()`.
  - Desktop hosts now share `http://<lan-ip>:<port>/?join=<ROOM>` directly with browser and native guests on the LAN with zero Node server or internet dependency.
- **P2 (Zero-Config OS mDNS Discovery):**
  - Implemented `src-tauri/src/mdns_discovery.rs` using `mdns-sd` advertising and browsing `_fieldcast._tcp.local.` and streaming discovered studios into `roomSignaling.ts` via `mdns:peers`.
  - Added Android `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, and `CHANGE_WIFI_MULTICAST_STATE` permissions in `.github/workflows/release.yml`.
- **P3 (Real Iroh 1.0 QUIC Transport & Zero-Server WAN Mode):**
  - Implemented `src-tauri/src/iroh_node.rs` using `iroh = "1"` and `iroh-tickets = "1"` with `ALPN = b"fieldcast/studio/1"`.
  - `lan-only` constructs `Endpoint::empty_builder()` (no external relays or DNS/pkarr lookups); `iroh-wan` constructs `Endpoint::builder(presets::N0)` for end-to-end encrypted 1-step `EndpointTicket` invites across NATs without Fieldcast-hosted servers; `custom-relay` supports self-hosted `iroh-relay` URLs.
  - Wired `src/engine/irohMediaBridge.ts` and `src/engine/irohLiveTransport.ts` for multiplexed QUIC control commands, chunked live media streaming (MediaRecorder <-> MSE), and SHA-256 verified ISO chunk transfer.

*End of report.*
