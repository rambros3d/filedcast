import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Globe,
  HardDrive,
  Radio,
  RefreshCw,
  Server,
  Shield,
  User,
  Wifi,
} from 'lucide-react';
import { getHostTransportSummary } from '../core/transportPolicy';
import type { NetworkPosture, PeerRole, RuntimeCapabilities } from '../core/types';
import type { IrohSignalStatusSnapshot } from '../engine/irohWasmSignaling';
import { useGovernanceStore } from '../stores/useGovernanceStore';
import { useNetworkStore } from '../stores/useNetworkStore';
import { useRtmpStore } from '../stores/useRtmpStore';
import { AccountSettingsPanel } from './AccountSettingsPanel';
import { AutomationMcpPanel } from './AutomationMcpPanel';
import { RtmpPanel } from './RtmpPanel';
import { VaultView } from './VaultView';

export type SettingsCategory = 'account' | 'vault' | 'stream' | 'mcp' | 'network';

interface SettingsWorkspaceViewProps {
  role: PeerRole;
  canAccessStudio: boolean;
  initialCategory?: SettingsCategory;
  vaultRefreshToken: number;
  runtime: RuntimeCapabilities;
  irohTicket: string | null;
  irohSignalStatus: IrohSignalStatusSnapshot;
  lanBeaconConnected: boolean;
  onStartRtmp: () => void;
  onStopRtmp: () => void;
  onRefreshIrohTicket: () => Promise<string | null>;
  onApplyNetworkPosture: (posture: NetworkPosture, customRelayUrl?: string) => Promise<void>;
  onToggleEmbeddedLanServer: (enabled: boolean, port: number) => Promise<void>;
  onApplySignalingUrl: (url: string) => void;
  onBackToSession: () => void;
  onNotify: (msg: string) => void;
}

interface SettingsCategoryItem {
  id: SettingsCategory;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  hostOnly?: boolean;
  activeDot?: boolean;
}

export const SettingsWorkspaceView: React.FC<SettingsWorkspaceViewProps> = ({
  role,
  canAccessStudio,
  initialCategory = 'account',
  vaultRefreshToken,
  runtime,
  irohTicket,
  irohSignalStatus,
  lanBeaconConnected,
  onStartRtmp,
  onStopRtmp,
  onRefreshIrohTicket,
  onApplyNetworkPosture,
  onToggleEmbeddedLanServer,
  onApplySignalingUrl,
  onBackToSession,
  onNotify,
}) => {
  const isHost = role === 'host';
  const [category, setCategory] = useState<SettingsCategory>(initialCategory);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  // Guard host-only tabs if user switches to Guest role
  useEffect(() => {
    if (!isHost && (category === 'stream' || category === 'mcp')) {
      setCategory('account');
    }
  }, [isHost, category]);

  const isLiveRtmp = useRtmpStore((s) => s.isLive);
  const mcpEnabled = useGovernanceStore((s) => s.mcpEnabled);

  const {
    networkPosture,
    customIrohRelayUrl,
    lanOnlyIce,
    customIceServers,
    customSignalingUrl,
    embeddedLanPort,
    mdnsDiscoveryEnabled,
    nativeCaps,
    lanServerStatus,
    irohStatus,
    mdnsStatus,
    postureError,
    setLanOnlyIce,
    setCustomIceServers,
    setCustomIrohRelayUrl,
    setCustomSignalingUrl,
    setEmbeddedLanPort,
    setMdnsDiscoveryEnabled,
  } = useNetworkStore();

  const [irohRelayDraft, setIrohRelayDraft] = useState(customIrohRelayUrl);
  const [signalingDraft, setSignalingDraft] = useState(customSignalingUrl);
  const [iceDraft, setIceDraft] = useState(customIceServers.join(', '));
  const [lanPortDraft, setLanPortDraft] = useState(String(embeddedLanPort));
  const [networkBusy, setNetworkBusy] = useState(false);
  const [networkError, setNetworkError] = useState<string | null>(null);

  useEffect(() => {
    setIrohRelayDraft(customIrohRelayUrl);
  }, [customIrohRelayUrl]);

  useEffect(() => {
    setSignalingDraft(customSignalingUrl);
  }, [customSignalingUrl]);

  useEffect(() => {
    setIceDraft(customIceServers.join(', '));
  }, [customIceServers]);

  useEffect(() => {
    setLanPortDraft(String(embeddedLanPort));
  }, [embeddedLanPort]);

  const isDesktop = runtime.mode === 'tauri-native';
  const hostSummary = getHostTransportSummary(runtime.mode, nativeCaps, networkPosture);
  const effectiveTicket = isDesktop
    ? irohTicket || irohStatus?.ticket || ''
    : irohSignalStatus.ticket || '';

  const allCategories: SettingsCategoryItem[] = [
    {
      id: 'account',
      label: 'Account',
      subtitle: 'Name, profile photo & tagline',
      icon: <User className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'vault',
      label: 'Vault',
      subtitle: 'Local recordings & exports',
      icon: <HardDrive className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'stream',
      label: 'Stream Keys',
      subtitle: 'Accounts, channels & bitrate',
      icon: <Radio className="w-4 h-4 shrink-0" />,
      hostOnly: true,
      activeDot: isLiveRtmp,
    },
    {
      id: 'mcp',
      label: 'MCP Automation',
      subtitle: 'Local agents & Co-Director',
      icon: <Bot className="w-4 h-4 shrink-0" />,
      hostOnly: true,
      activeDot: mcpEnabled,
    },
    {
      id: 'network',
      label: 'Network',
      subtitle: 'P2P posture & LAN relay',
      icon: <Globe className="w-4 h-4 shrink-0" />,
    },
  ];
  const categories = allCategories.filter((item) => isHost || !item.hostOnly);

  const activeCategoryMeta = categories.find((c) => c.id === category) || categories[0];

  const handleSelectPosture = async (next: NetworkPosture) => {
    setNetworkError(null);
    if (next === 'custom-relay' && !irohRelayDraft.trim()) {
      onNotify('Enter your self-hosted Iroh relay URL below and click Apply.');
      return;
    }
    setNetworkBusy(true);
    try {
      await onApplyNetworkPosture(next, irohRelayDraft.trim() || undefined);
    } catch (err) {
      setNetworkError(err instanceof Error ? err.message : 'Failed to switch network posture.');
    } finally {
      setNetworkBusy(false);
    }
  };

  const handleSaveCustomIrohRelay = async () => {
    const cleaned = irohRelayDraft.trim();
    if (!cleaned.startsWith('https://') && !cleaned.startsWith('http://')) {
      setNetworkError('Custom Iroh relay URL must start with https:// or http://.');
      return;
    }
    setNetworkError(null);
    setNetworkBusy(true);
    try {
      setCustomIrohRelayUrl(cleaned);
      await onApplyNetworkPosture('custom-relay', cleaned);
      onNotify('Switched Iroh endpoint to custom self-hosted relay.');
    } catch (err) {
      setNetworkError(err instanceof Error ? err.message : 'Failed to apply custom relay URL.');
    } finally {
      setNetworkBusy(false);
    }
  };

  const handleSaveSignalingAndIce = (e: React.FormEvent) => {
    e.preventDefault();
    setNetworkError(null);
    const cleanedWs = signalingDraft.trim();
    if (
      cleanedWs &&
      !cleanedWs.startsWith('ws://') &&
      !cleanedWs.startsWith('wss://') &&
      !cleanedWs.startsWith('http://') &&
      !cleanedWs.startsWith('https://')
    ) {
      setNetworkError('Signaling URL must start with ws://, wss://, http://, or https://.');
      return;
    }
    setCustomSignalingUrl(cleanedWs);
    onApplySignalingUrl(cleanedWs);

    const parsedIce = iceDraft
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('stun:') || s.startsWith('turn:') || s.startsWith('turns:'));
    setCustomIceServers(parsedIce);
    onNotify('Signaling and ICE network preferences saved.');
  };

  const handleToggleLanServer = async () => {
    setNetworkError(null);
    setNetworkBusy(true);
    try {
      const parsedPort = Number(lanPortDraft) || 47832;
      setEmbeddedLanPort(parsedPort);
      await onToggleEmbeddedLanServer(!lanServerStatus?.running, parsedPort);
    } catch (err) {
      setNetworkError(err instanceof Error ? err.message : 'Failed to toggle embedded LAN server.');
    } finally {
      setNetworkBusy(false);
    }
  };

  const handleRefreshTicket = async () => {
    setNetworkBusy(true);
    try {
      await onRefreshIrohTicket();
      onNotify('Refreshed P2P endpoint pairing ticket.');
    } catch (err) {
      setNetworkError(err instanceof Error ? err.message : 'Failed to refresh Iroh ticket.');
    } finally {
      setNetworkBusy(false);
    }
  };

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-52px)] md:h-screen overflow-hidden bg-[#F7F8FA] dark:bg-[#0E1013]">
      {/* Left Settings Category Rail */}
      <aside className="w-full lg:w-[244px] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] flex flex-col shrink-0">
        <div className="px-4 py-4 border-b border-slate-200 dark:border-[#262B34] shrink-0">
          <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
            Settings
          </h1>
          <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
            Account, recordings, streams, and network.
          </p>
        </div>

        <nav
          className="p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-y-auto flex-1"
          aria-label="Settings sections"
        >
          {categories.map((item) => {
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-100 dark:bg-[#1C212A] text-slate-900 dark:text-[#F2F4F8]'
                    : 'text-slate-600 dark:text-[#8B95A5] hover:bg-slate-50 dark:hover:bg-[#171B22] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={active ? 'text-[#E11D48]' : ''}>{item.icon}</span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{item.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-[#6E7787] hidden lg:block truncate">
                      {item.subtitle}
                    </p>
                  </div>
                </div>
                {item.activeDot && (
                  <span
                    className="w-2 h-2 rounded-full bg-[#16A34A] shrink-0"
                    title="Active"
                    aria-label="Active"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block p-3 border-t border-slate-200 dark:border-[#262B34] shrink-0">
          <button
            type="button"
            onClick={onBackToSession}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-xs font-medium text-slate-800 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{canAccessStudio ? 'Back to Studio' : 'Back to Call'}</span>
          </button>
        </div>
      </aside>

      {/* Right Scrollable Settings Canvas */}
      <div className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-6 py-6 lg:py-8 space-y-6">
          {/* Consistent Section Header */}
          <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-[#262B34]">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
                {activeCategoryMeta.label}
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-1">
                {category === 'account'
                  ? 'Manage your display name, optional profile picture, and tagline stored locally on this device.'
                  : category === 'vault'
                    ? 'Review, play back, and export lossless local WAV audio, HD video, and timestamp markers.'
                    : category === 'stream'
                      ? 'Add YouTube, Twitch, Kick, or Custom RTMP accounts (including multiple channels per platform) and configure output bitrate.'
                      : category === 'mcp'
                        ? 'Connect local AI coding or production agents via MCP and manage Co-Director permissions.'
                        : 'Choose strict LAN-only operation or serverless P2P WAN relay transport.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onBackToSession}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-xs font-medium text-slate-800 dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{canAccessStudio ? 'Studio' : 'Call'}</span>
            </button>
          </div>

          {/* SECTION 0: ACCOUNT */}
          {category === 'account' && <AccountSettingsPanel onNotify={onNotify} />}

          {/* SECTION 1: VAULT */}
          {category === 'vault' && (
            <VaultView
              embedded
              onGoToStudio={onBackToSession}
              onNotify={onNotify}
              refreshToken={vaultRefreshToken}
            />
          )}

          {/* SECTION 2: STREAM KEYS (HOST ONLY) */}
          {category === 'stream' && isHost && (
            <div className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-6">
              <RtmpPanel
                onStartStream={onStartRtmp}
                onStopStream={onStopRtmp}
                onNotify={onNotify}
              />
            </div>
          )}

          {/* SECTION 3: MCP AUTOMATION (HOST ONLY) */}
          {category === 'mcp' && isHost && (
            <div className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-6">
              <AutomationMcpPanel />
            </div>
          )}

          {/* SECTION 4: NETWORK & P2P TRANSPORT */}
          {category === 'network' && (
            <div className="space-y-6">
              {(networkError || postureError) && (
                <div className="p-3.5 rounded-lg border border-[#E11D48]/40 bg-[#E11D48]/10 text-xs text-[#E11D48]">
                  {networkError || postureError}
                </div>
              )}

              {/* Live Transport Summary Strip */}
              <div className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Wifi className="w-4 h-4 text-[#16A34A] shrink-0" />
                    <span className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                      {hostSummary.headline}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5]">
                    {runtime.platformLabel} ·{' '}
                    {lanBeaconConnected ? 'LAN signaling connected' : 'Direct P2P / offline ready'}
                    {effectiveTicket ? ' · Iroh pairing ticket active' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={networkBusy}
                  onClick={() => void handleRefreshTicket()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-xs font-medium text-slate-800 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${networkBusy ? 'animate-spin' : ''}`} />
                  <span>Refresh P2P Ticket</span>
                </button>
              </div>

              {/* Network Posture Selector */}
              <div className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-slate-500 dark:text-[#8B95A5]" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    Transport Privacy Posture
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {(
                    [
                      {
                        id: 'lan-only' as NetworkPosture,
                        title: 'Strict LAN-Only',
                        desc: 'Zero public relays. Media and signaling stay inside your Wi-Fi or local network.',
                      },
                      {
                        id: 'iroh-wan' as NetworkPosture,
                        title: 'Iroh WAN P2P',
                        desc: 'Serverless QUIC hole-punching via n0 relay for remote guests across networks.',
                      },
                      {
                        id: 'custom-relay' as NetworkPosture,
                        title: 'Custom Relay',
                        desc: 'Route NAT traversal through your own self-hosted Iroh relay server.',
                      },
                    ] as const
                  ).map((option) => {
                    const active = networkPosture === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        disabled={networkBusy}
                        onClick={() => void handleSelectPosture(option.id)}
                        className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                          active
                            ? 'border-[#E11D48] bg-[#E11D48]/8'
                            : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] hover:border-slate-300 dark:hover:border-[#394150]'
                        }`}
                      >
                        <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                          {option.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-1 leading-relaxed">
                          {option.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Iroh Relay URL */}
                <div className="pt-2 border-t border-slate-100 dark:border-[#262B34] space-y-2">
                  <label
                    htmlFor="settings-custom-iroh-relay"
                    className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1]"
                  >
                    Self-Hosted Iroh Relay URL
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="settings-custom-iroh-relay"
                      type="url"
                      value={irohRelayDraft}
                      onChange={(e) => setIrohRelayDraft(e.target.value)}
                      placeholder="https://relay.example.com"
                      className="flex-1 min-w-0 px-3 py-2 text-xs font-mono rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                    />
                    <button
                      type="button"
                      disabled={networkBusy || !irohRelayDraft.trim()}
                      onClick={() => void handleSaveCustomIrohRelay()}
                      className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                    >
                      Apply Relay
                    </button>
                  </div>
                </div>
              </div>

              {/* Signaling & WebRTC ICE Settings */}
              <form
                onSubmit={handleSaveSignalingAndIce}
                className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-5 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-slate-500 dark:text-[#8B95A5]" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    Signaling &amp; WebRTC ICE
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="settings-signaling-url"
                      className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1] mb-1.5"
                    >
                      Custom Signaling WebSocket URL (Optional)
                    </label>
                    <input
                      id="settings-signaling-url"
                      type="text"
                      value={signalingDraft}
                      onChange={(e) => setSignalingDraft(e.target.value)}
                      placeholder="wss://signal.example.com/ws"
                      className="w-full px-3 py-2 text-xs font-mono rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="settings-ice-servers"
                      className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1] mb-1.5"
                    >
                      Custom STUN / TURN Servers (Comma-Separated)
                    </label>
                    <input
                      id="settings-ice-servers"
                      type="text"
                      value={iceDraft}
                      onChange={(e) => setIceDraft(e.target.value)}
                      placeholder="stun:stun.example.com:3478"
                      className="w-full px-3 py-2 text-xs font-mono rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#262B34]">
                  <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={lanOnlyIce}
                      onChange={(e) => setLanOnlyIce(e.target.checked)}
                      className="w-4 h-4 accent-[#E11D48] cursor-pointer"
                    />
                    <span>Strict LAN-only ICE (disable public Google STUN lookups)</span>
                  </label>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Save Network Preferences
                  </button>
                </div>
              </form>

              {/* Desktop Native LAN Server & mDNS Controls */}
              {isDesktop && (
                <div className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                        Desktop Embedded LAN Server &amp; mDNS Discovery
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                        {lanServerStatus?.running && lanServerStatus.httpUrl
                          ? `Serving local invite portal at ${lanServerStatus.httpUrl}`
                          : 'Host an on-device LAN invite server for phones and laptops on your Wi-Fi.'}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-mono ${
                        lanServerStatus?.running ? 'text-[#16A34A]' : 'text-slate-400'
                      }`}
                    >
                      {lanServerStatus?.running ? 'Running' : 'Stopped'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor="settings-lan-port"
                        className="text-xs text-slate-600 dark:text-[#8B95A5]"
                      >
                        Port
                      </label>
                      <input
                        id="settings-lan-port"
                        type="number"
                        min={1024}
                        max={65535}
                        value={lanPortDraft}
                        onChange={(e) => setLanPortDraft(e.target.value)}
                        className="w-24 px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={networkBusy}
                      onClick={() => void handleToggleLanServer()}
                      className="px-3.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-slate-900 dark:text-[#F2F4F8] hover:border-[#E11D48] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {lanServerStatus?.running ? 'Stop LAN Server' : 'Start LAN Server'}
                    </button>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-[#262B34] flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8]">
                        Local Wi-Fi Auto-Discovery (mDNS)
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                        {mdnsStatus?.active
                          ? `Active · ${mdnsStatus.peerCount} nearby devices found`
                          : 'Broadcast and discover nearby Fieldcast studios on your local network.'}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={mdnsDiscoveryEnabled}
                      onChange={(e) => {
                        setMdnsDiscoveryEnabled(e.target.checked);
                        onNotify(
                          e.target.checked
                            ? 'Local mDNS studio discovery enabled.'
                            : 'Local mDNS studio discovery disabled.'
                        );
                      }}
                      aria-label="Enable local Wi-Fi mDNS discovery"
                      className="w-4 h-4 accent-[#E11D48] cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
