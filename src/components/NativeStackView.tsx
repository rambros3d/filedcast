import React, { useState } from 'react';
import { Copy, Check, Cpu, Layers, Terminal, GitBranch, ArrowRightLeft } from 'lucide-react';
import {
  buildMoqProgramNamespace,
  buildMoqTrackNamespace,
  formatProtocolLabel,
  negotiatePeerProtocol,
  type NodeTransportProfile,
} from '../core/transportPolicy';
import type { RuntimeCapabilities, RuntimeMode } from '../core/types';
import { useNetworkStore } from '../stores/useNetworkStore';

interface NativeStackViewProps {
  runtime: RuntimeCapabilities;
  commandLog: Array<{ ts: number; direction: 'out' | 'in' | 'local'; summary: string }>;
  onNotify: (msg: string) => void;
}

const TAURI_CARGO_SNIPPET = `[dependencies]
tauri = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["rt-multi-thread", "macros", "sync", "time", "net", "io-util"] }
axum = { version = "0.8", features = ["ws"] }   # Embedded LAN HTTP + /ws/lan-beacon server
local-ip-address = "0.6"                         # LAN interface IP detection
mdns-sd = "0.13"                                 # OS ZeroConf (_fieldcast._tcp.local.)
iroh = "1"                                       # Direct Ed25519 QUIC P2P + encrypted relay WAN
iroh-tickets = "1"                               # 1-step shareable EndpointTickets
base64 = "0.22"`;

const TAURI_IPC_SNIPPET = `// Tauri 2 IPC Bridge (src-tauri/src/lib.rs <-> src/engine/*)
invoke("get_native_capabilities")                                     -> NativeCapabilitiesSnapshot
invoke("lan_server_start",        { port })                           -> LanServerStatus
invoke("mdns_start",              { peerId, roomCode, lanPort, ... }) -> MdnsStatus
invoke("iroh_configure_endpoint", { posture, customRelayUrl })        -> IrohEndpointStatus
invoke("iroh_host_start",         { roomCode, peerId, ... })          -> { nodeId, ticket, posture }
invoke("iroh_connect_ticket",     { roomCode, peerId, ticket, role }) -> { connected, peerNodeId }
invoke("iroh_send_media_segment", { sourceId, mimeType, seq, ... })   -> bool
invoke("iroh_gossip_broadcast",   { roomCode, commandJson })          -> bool
invoke("iroh_sync_iso_blob",      { sessionId, chunkKey, sha256, ...})-> bool
invoke("reset_media_permissions")                                     -> bool (Linux WebKitGTK)`;

const RELEASE_COMMANDS = `# 1. GitHub Pages static web deploy (runs automatically on push to main)
BASE_PATH="/fieldcast/" npm run build

# 2. Trigger cross-platform native installers via GitHub Actions Release workflow
git tag v1.0.0
git push origin v1.0.0

# Artifacts built automatically in .github/workflows/release.yml:
#   Windows: .msi + .exe (NSIS)
#   macOS:   .dmg (Apple Silicon aarch64 + Intel x86_64)
#   Linux:   .deb + .rpm + .AppImage
#   Android: .apk + .aab`;

type ArchTab = 'hybrid-matrix' | 'tauri-wrap' | 'releases' | 'commands';

interface SimGuest {
  id: string;
  label: string;
  device: string;
  profile: NodeTransportProfile;
}

const SIM_GUESTS: SimGuest[] = [
  {
    id: 'guest-win',
    label: 'Alex (Co-Host)',
    device: 'Windows / Linux / macOS Tauri 2 App',
    profile: {
      runtimeMode: 'tauri-native',
      supportedProtocols: ['iroh-live', 'webrtc'],
      irohTicket: 'endpointaa...fieldcast',
    },
  },
  {
    id: 'guest-android',
    label: 'Priya (Mobile Cam)',
    device: 'Android Tauri 2 APK',
    profile: {
      runtimeMode: 'tauri-native',
      supportedProtocols: ['iroh-live', 'webrtc'],
      irohTicket: 'endpointbb...android',
    },
  },
  {
    id: 'guest-browser',
    label: 'Sam (Wi-Fi Browser Guest)',
    device: 'Chrome / Safari Web Browser (Zero Install via Embedded LAN Server)',
    profile: {
      runtimeMode: 'web',
      supportedProtocols: ['webrtc'],
    },
  },
];

export const NativeStackView: React.FC<NativeStackViewProps> = ({
  runtime,
  commandLog,
  onNotify,
}) => {
  const {
    networkPosture,
    lanOnlyIce,
    customIceServers,
    nativeCaps,
    lanServerStatus,
    irohStatus,
    mdnsStatus,
  } = useNetworkStore();

  const [tab, setTab] = useState<ArchTab>('hybrid-matrix');
  const [simHostMode, setSimHostMode] = useState<RuntimeMode>('tauri-native');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const simHostProfile: NodeTransportProfile =
    simHostMode === 'tauri-native'
      ? {
          runtimeMode: 'tauri-native',
          supportedProtocols: ['iroh-live', 'webrtc'],
          irohTicket: 'endpoint00...studio',
        }
      : {
          runtimeMode: 'web',
          supportedProtocols: ['webrtc'],
        };

  const handleCopy = async (key: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(key);
      onNotify('Copied native architecture snippet.');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotify('Clipboard copy blocked.');
    }
  };

  const icePolicyLabel = lanOnlyIce
    ? 'Strict LAN-Only (iceServers: [])'
    : customIceServers.length > 0
      ? `Custom STUN/TURN (${customIceServers.length})`
      : 'Browser Default STUN';

  const lanServerSummary = lanServerStatus?.running
    ? `${lanServerStatus.httpUrl} (${lanServerStatus.connectedClients} ws)`
    : runtime.mode === 'tauri-native'
      ? 'Stopped'
      : 'Web Runtime (N/A)';

  const irohSummary = irohStatus?.active
    ? `${String(irohStatus.posture).toUpperCase()} · ${irohStatus.endpointId?.slice(0, 12) || 'bound'}... (${irohStatus.connectedPeers} peers)`
    : runtime.mode === 'tauri-native'
      ? `Standby (${networkPosture})`
      : 'Browser Mode (WebRTC Only)';

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-[#262B34]">
        <div>
          <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] mb-1.5">
            Local-First Hybrid Stack · Tauri 2 + Iroh 1.0 QUIC + Embedded LAN Server + mDNS-SD
          </p>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
            Native Stack, Live Network Telemetry &amp; Releases
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#16191E] border border-slate-200 dark:border-[#262B34] self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setTab('hybrid-matrix')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'hybrid-matrix'
                ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                : 'text-slate-600 dark:text-[#8B95A5]'
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Hybrid Matrix</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('tauri-wrap')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'tauri-wrap'
                ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                : 'text-slate-600 dark:text-[#8B95A5]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Tauri 2 + Iroh 1.0</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('releases')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'releases'
                ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                : 'text-slate-600 dark:text-[#8B95A5]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>CI Releases &amp; Pages</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('commands')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'commands'
                ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                : 'text-slate-600 dark:text-[#8B95A5]'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Command Bus ({commandLog.length})</span>
          </button>
        </div>
      </div>

      {/* Truthful Live Runtime Telemetry Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Active Runtime',
            value: runtime.platformLabel,
            sub: nativeCaps ? `Platform: ${nativeCaps.platform.toUpperCase()}` : 'Browser Engine',
          },
          {
            label: 'Iroh QUIC Endpoint',
            value: irohSummary,
            sub: `WebRTC ICE: ${icePolicyLabel}`,
          },
          {
            label: 'Embedded LAN Server',
            value: lanServerSummary,
            sub: mdnsStatus?.active
              ? `mDNS Active (${mdnsStatus.peerCount} peers)`
              : mdnsStatus?.lastError
                ? mdnsStatus.lastError
                : 'mDNS Inactive',
          },
          {
            label: 'Local Track Vault',
            value: runtime.storageBackend,
            sub: runtime.audioCapture,
          },
        ].map((item) => (
          <div
            key={item.label}
            className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C]"
          >
            <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5]">{item.label}</p>
            <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] mt-1 break-words">
              {item.value}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5] mt-1 truncate">
              {item.sub}
            </p>
          </div>
        ))}
      </div>

      {/* TAB 1: INTERACTIVE HYBRID TRANSPORT MATRIX SIMULATOR */}
      {tab === 'hybrid-matrix' && (
        <div className="space-y-6">
          <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                  Interactive Host / Guest Transport Negotiation Simulator
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                  Toggle Host runtime to see how <code className="font-mono">HybridTransportCoordinator</code> routes Native and Browser guests in the same room.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34] shrink-0">
                <button
                  type="button"
                  onClick={() => setSimHostMode('tauri-native')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    simHostMode === 'tauri-native'
                      ? 'bg-[#E11D48] text-white'
                      : 'text-slate-600 dark:text-[#8B95A5]'
                  }`}
                >
                  Native Tauri 2 Host
                </button>
                <button
                  type="button"
                  onClick={() => setSimHostMode('web')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    simHostMode === 'web'
                      ? 'bg-[#E11D48] text-white'
                      : 'text-slate-600 dark:text-[#8B95A5]'
                  }`}
                >
                  Web Browser Host
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#262B34] text-slate-500 dark:text-[#8B95A5]">
                    <th className="py-2.5 pr-4 font-semibold">Connected Guest</th>
                    <th className="py-2.5 px-4 font-semibold">Negotiated Protocol</th>
                    <th className="py-2.5 px-4 font-semibold">Media &amp; ISO Sync Engine</th>
                    <th className="py-2.5 pl-4 font-semibold">Policy Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#262B34]">
                  {SIM_GUESTS.map((guest) => {
                    const res = negotiatePeerProtocol(simHostProfile, guest.profile);
                    return (
                      <tr key={guest.id}>
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-slate-900 dark:text-[#F2F4F8]">
                            {guest.label}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5]">
                            {guest.device}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold whitespace-nowrap">
                          <span
                            className={
                              res.protocol === 'iroh-live'
                                ? 'text-[#16A34A]'
                                : 'text-slate-800 dark:text-[#E2E8F0]'
                            }
                          >
                            {formatProtocolLabel(res.protocol)}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-800 dark:text-slate-200">{res.mediaEngine}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5]">
                            {res.isoSyncEngine}
                          </div>
                        </td>
                        <td className="py-3 pl-4 text-slate-600 dark:text-[#94A3B8]">
                          {res.reason}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-[#262B34] grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                <span className="text-slate-500 dark:text-[#8B95A5]">QUIC Guest Track Namespace: </span>
                <span className="text-slate-900 dark:text-[#F2F4F8]">
                  {buildMoqTrackNamespace('FC-4821', 'peer-alex', 'local-cam-1')}
                </span>
              </div>
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                <span className="text-slate-500 dark:text-[#8B95A5]">QUIC Host Program Return: </span>
                <span className="text-slate-900 dark:text-[#F2F4F8]">
                  {buildMoqProgramNamespace('FC-4821')}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TAURI 2 + IROH 1.0 CRATE & IPC CONTRACT */}
      {tab === 'tauri-wrap' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                01. Active Rust Native Crates (src-tauri/Cargo.toml)
              </h2>
              <button
                type="button"
                onClick={() => void handleCopy('cargo', TAURI_CARGO_SNIPPET)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1E232B] cursor-pointer"
              >
                {copiedKey === 'cargo' ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Copy</span>
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-[#8B95A5] leading-relaxed">
              Native builds compile with embedded <code className="font-mono">axum</code> LAN hosting,
              <code className="font-mono"> mdns-sd</code> discovery, and pure-Rust <code className="font-mono">iroh 1.0</code> QUIC enabled by default across Windows, macOS, Linux, and Android.
            </p>
            <pre className="p-4 rounded-md bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
              <code>{TAURI_CARGO_SNIPPET}</code>
            </pre>
          </div>

          <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                02. Tauri 2 IPC Command Contract
              </h2>
              <button
                type="button"
                onClick={() => void handleCopy('ipc', TAURI_IPC_SNIPPET)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1E232B] cursor-pointer"
              >
                {copiedKey === 'ipc' ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Copy</span>
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-[#8B95A5] leading-relaxed">
              The frontend queries live capabilities via <code className="font-mono">get_native_capabilities</code> and bridges QUIC streams, embedded LAN hosting, mDNS peers, and Linux media permission resets over these Tauri commands.
            </p>
            <pre className="p-4 rounded-md bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
              <code>{TAURI_IPC_SNIPPET}</code>
            </pre>
          </div>
        </div>
      )}

      {/* TAB 3: GITHUB ACTIONS RELEASES & GITHUB PAGES */}
      {tab === 'releases' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { platform: 'Windows', formats: '.msi · .exe (NSIS)', runner: 'windows-latest' },
              { platform: 'macOS', formats: '.dmg (ARM64 + x64)', runner: 'macos-latest' },
              { platform: 'Linux', formats: '.deb · .rpm · .AppImage', runner: 'ubuntu-22.04' },
              { platform: 'Android', formats: '.apk · .aab', runner: 'ubuntu-latest + NDK' },
              { platform: 'GitHub Pages', formats: 'Static SPA (BASE_PATH)', runner: 'deploy-pages@v4' },
            ].map((item) => (
              <div
                key={item.platform}
                className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    {item.platform}
                  </span>
                  <Layers className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <p className="text-xs font-mono text-[#16A34A]">{item.formats}</p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5]">
                  {item.runner}
                </p>
              </div>
            ))}
          </div>

          <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                Publishing Releases &amp; Enabling GitHub Pages
              </h2>
              <button
                type="button"
                onClick={() => void handleCopy('rel', RELEASE_COMMANDS)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1E232B] cursor-pointer"
              >
                {copiedKey === 'rel' ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>Copy</span>
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-[#8B95A5] leading-relaxed">
              Push any <code className="font-mono">v*</code> tag (or run the Release workflow manually) to publish Windows, macOS, Linux (DEB + RPM + AppImage), and Android (APK + AAB) installers.
            </p>
            <pre className="p-4 rounded-md bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
              <code>{RELEASE_COMMANDS}</code>
            </pre>
          </div>
        </div>
      )}

      {/* TAB 4: HEADLESS COMMAND BUS INSPECTOR */}
      {tab === 'commands' && (
        <div className="rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#262B34] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
              Live Serializable Headless Command Stream
            </h2>
            <span className="text-xs font-mono text-slate-500 dark:text-[#8B95A5]">
              Transport-agnostic Studio Command Bus
            </span>
          </div>
          {commandLog.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-[#8B95A5]">
              Trigger a studio action (Record, Drop Marker, Soundboard Pad, or P2P Handshake) to inspect real serialized commands dispatched across the core bus.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#262B34] max-h-[360px] overflow-y-auto font-mono text-xs">
              {commandLog.map((entry, idx) => (
                <div key={idx} className="px-5 py-2.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`uppercase text-[10px] font-semibold w-12 shrink-0 ${
                        entry.direction === 'out'
                          ? 'text-[#16A34A]'
                          : entry.direction === 'in'
                            ? 'text-[#D97706]'
                            : 'text-slate-500 dark:text-[#8B95A5]'
                      }`}
                    >
                      {entry.direction}
                    </span>
                    <span className="text-slate-800 dark:text-slate-200 truncate">
                      {entry.summary}
                    </span>
                  </div>
                  <span className="text-slate-400 tabular-nums shrink-0">
                    {new Date(entry.ts).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
