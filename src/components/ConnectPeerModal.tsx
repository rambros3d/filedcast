import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Radio,
  QrCode,
  Copy,
  Check,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  Wifi,
  Link2,
  DoorOpen,
  Server,
  Shield,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Globe,
  Zap,
} from 'lucide-react';
import { getHostTransportSummary } from '../core/transportPolicy';
import type {
  LanAnnouncement,
  NetworkPosture,
  PeerRole,
  RuntimeCapabilities,
} from '../core/types';
import { isStaticHostWithoutRelay } from '../engine/roomSignaling';
import type { IrohSignalStatusSnapshot } from '../engine/irohWasmSignaling';
import { useGovernanceStore } from '../stores/useGovernanceStore';
import { useNetworkStore } from '../stores/useNetworkStore';

interface ConnectPeerModalProps {
  open: boolean;
  onClose: () => void;
  role: PeerRole;
  roomCode: string;
  runtime: RuntimeCapabilities;
  lanBeaconConnected: boolean;
  lanPeers: LanAnnouncement[];
  irohTicket: string | null;
  irohSignalStatus?: IrohSignalStatusSnapshot;
  onJoinLanPeer: (peer: LanAnnouncement) => Promise<void>;
  onKnockRoomCode: (code: string) => void;
  onKnockViaIrohTicket?: (ticket: string, roomCode?: string) => Promise<void>;
  onCreateOffer: () => Promise<{ tempPeerId: string; ticket: string }>;
  onAcceptOffer: (
    offerTicket: string
  ) => Promise<{ peerId: string; hostName: string; roomTitle: string; answerTicket: string }>;
  onCompleteAnswer: (tempPeerId: string, answerTicket: string) => Promise<{ peerName: string }>;
  onConnectIrohTicket?: (ticket: string) => Promise<void>;
  onRefreshIrohTicket?: () => Promise<string | null>;
  onApplyNetworkPosture?: (posture: NetworkPosture, customRelayUrl?: string) => Promise<void>;
  onToggleEmbeddedLanServer?: (enabled: boolean, port: number) => Promise<void>;
  onApplySignalingUrl?: (url: string) => void;
  onNotify: (msg: string) => void;
}

type ConnectTab = 'invite' | 'ticket';

export const ConnectPeerModal: React.FC<ConnectPeerModalProps> = ({
  open,
  onClose,
  role,
  roomCode,
  runtime,
  lanBeaconConnected,
  lanPeers,
  irohTicket,
  irohSignalStatus,
  onJoinLanPeer,
  onKnockRoomCode,
  onKnockViaIrohTicket,
  onCreateOffer,
  onAcceptOffer,
  onCompleteAnswer,
  onConnectIrohTicket,
  onRefreshIrohTicket,
  onApplyNetworkPosture,
  onToggleEmbeddedLanServer,
  onApplySignalingUrl,
  onNotify,
}) => {
  const {
    networkPosture,
    customIrohRelayUrl,
    lanOnlyIce,
    customIceServers,
    customSignalingUrl,
    embeddedLanServerEnabled,
    embeddedLanPort,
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
  } = useNetworkStore();

  const isDesktop = runtime.mode === 'tauri-native';
  const hostSummary = getHostTransportSummary(runtime.mode, nativeCaps, networkPosture);
  const activeWsRelay =
    customSignalingUrl ||
    (lanServerStatus?.running ? lanServerStatus.localWsUrl : '') ||
    null;
  const staticNoRelay = isStaticHostWithoutRelay(activeWsRelay);

  const managerInviteToken = useGovernanceStore((s) => s.managerInviteToken);
  const rotateManagerInviteToken = useGovernanceStore((s) => s.rotateManagerInviteToken);

  const [tab, setTab] = useState<ConnectTab>('invite');
  const [inviteKind, setInviteKind] = useState<'guest' | 'manager'>('guest');
  const [ticketRole, setTicketRole] = useState<'host' | 'guest'>(role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdvancedNet, setShowAdvancedNet] = useState(false);

  // Local editable form drafts for network settings
  const [irohRelayDraft, setIrohRelayDraft] = useState(customIrohRelayUrl);
  const [signalingDraft, setSignalingDraft] = useState(customSignalingUrl);
  const [iceDraft, setIceDraft] = useState(customIceServers.join(', '));
  const [lanPortDraft, setLanPortDraft] = useState(String(embeddedLanPort));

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

  const browserIrohTicket = !isDesktop ? irohSignalStatus?.ticket || '' : '';
  const effectiveIrohTicket = isDesktop
    ? irohTicket || irohStatus?.ticket || ''
    : browserIrohTicket;

  // Desktop NEVER emits a hardcoded public GitHub Pages URL.
  // Browser deployments embed `?iroh=<TICKET>&room=<ROOM>` when Iroh WASM signaling is ready
  // so static GitHub Pages works 100% serverlessly with 1-click pairing -> WebRTC media.
  const baseInviteUrl =
    typeof window !== 'undefined'
      ? isDesktop
        ? lanServerStatus?.running && lanServerStatus.httpUrl
          ? `${lanServerStatus.httpUrl}/?join=${encodeURIComponent(roomCode)}`
          : ''
        : browserIrohTicket
          ? `${window.location.origin}${window.location.pathname}?iroh=${encodeURIComponent(
              browserIrohTicket
            )}&room=${encodeURIComponent(roomCode)}`
          : `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(roomCode)}`
      : '';

  const inviteUrl =
    baseInviteUrl && role === 'host' && inviteKind === 'manager' && managerInviteToken
      ? `${baseInviteUrl}&mgr=${encodeURIComponent(managerInviteToken)}`
      : baseInviteUrl;

  const [inviteQrUrl, setInviteQrUrl] = useState('');
  const [irohQrUrl, setIrohQrUrl] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [incomingIrohTicket, setIncomingIrohTicket] = useState('');

  // Offline Zero-Server WebRTC Ticket state
  const [pendingTempPeerId, setPendingTempPeerId] = useState<string | null>(null);
  const [offerTicket, setOfferTicket] = useState('');
  const [offerQrUrl, setOfferQrUrl] = useState('');
  const [incomingAnswerInput, setIncomingAnswerInput] = useState('');
  const [incomingOfferInput, setIncomingOfferInput] = useState('');
  const [answerTicket, setAnswerTicket] = useState('');
  const [answerQrUrl, setAnswerQrUrl] = useState('');

  const [copiedField, setCopiedField] = useState<
    'link' | 'iroh' | 'offer' | 'answer' | null
  >(null);

  useEffect(() => {
    setTicketRole(role);
  }, [role]);

  useEffect(() => {
    if (!open || !inviteUrl) {
      setInviteQrUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(inviteUrl, {
      width: 196,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0E1013', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setInviteQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setInviteQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, inviteUrl]);

  useEffect(() => {
    if (!open || !effectiveIrohTicket) {
      setIrohQrUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(effectiveIrohTicket, {
      width: 196,
      margin: 1,
      errorCorrectionLevel: 'L',
      color: { dark: '#0E1013', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setIrohQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setIrohQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, effectiveIrohTicket]);

  useEffect(() => {
    if (!offerTicket) {
      setOfferQrUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(offerTicket, {
      width: 200,
      margin: 1,
      errorCorrectionLevel: 'L',
      color: { dark: '#0E1013', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setOfferQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setOfferQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [offerTicket]);

  useEffect(() => {
    if (!answerTicket) {
      setAnswerQrUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(answerTicket, {
      width: 200,
      margin: 1,
      errorCorrectionLevel: 'L',
      color: { dark: '#0E1013', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setAnswerQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setAnswerQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [answerTicket]);

  if (!open) return null;

  const copyText = async (
    value: string,
    field: 'link' | 'iroh' | 'offer' | 'answer',
    msg: string
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      onNotify(msg);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setError('Clipboard permission blocked. Copy the value manually.');
    }
  };

  const handleSelectPosture = async (next: NetworkPosture) => {
    setError(null);
    if (next === 'custom-relay' && !irohRelayDraft.trim()) {
      setShowAdvancedNet(true);
      onNotify('Enter your self-hosted Iroh relay URL below and click Apply.');
      return;
    }
    setBusy(true);
    try {
      await onApplyNetworkPosture?.(next, irohRelayDraft.trim() || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch network posture.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCustomIrohRelay = async () => {
    const cleaned = irohRelayDraft.trim();
    if (!cleaned.startsWith('https://') && !cleaned.startsWith('http://')) {
      setError('Custom Iroh relay URL must start with https:// or http://.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setCustomIrohRelayUrl(cleaned);
      await onApplyNetworkPosture?.('custom-relay', cleaned);
      onNotify('Switched Iroh endpoint to custom self-hosted relay.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to bind custom Iroh relay.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLanServer = async () => {
    setError(null);
    setBusy(true);
    try {
      const parsedPort = Number(lanPortDraft) || 47832;
      setEmbeddedLanPort(parsedPort);
      await onToggleEmbeddedLanServer?.(!lanServerStatus?.running, parsedPort);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle embedded LAN server.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSignalingAndIce = () => {
    setError(null);
    const cleanedWs = signalingDraft.trim();
    if (
      cleanedWs &&
      !cleanedWs.startsWith('ws://') &&
      !cleanedWs.startsWith('wss://') &&
      !cleanedWs.startsWith('http://') &&
      !cleanedWs.startsWith('https://')
    ) {
      setError('Signaling relay URL must start with ws://, wss://, http://, or https://.');
      return;
    }
    setCustomSignalingUrl(cleanedWs);
    onApplySignalingUrl?.(cleanedWs);

    const parsedIce = iceDraft
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('stun:') || s.startsWith('turn:') || s.startsWith('turns:'));
    setCustomIceServers(parsedIce);
    onNotify('Network signaling and ICE preferences saved.');
  };

  const handleDialIrohTicket = async () => {
    const cleaned = incomingIrohTicket.trim();
    if (!cleaned) return;
    setError(null);
    setBusy(true);
    try {
      if (!isDesktop && onKnockViaIrohTicket) {
        await onKnockViaIrohTicket(cleaned);
      } else if (onConnectIrohTicket) {
        await onConnectIrohTicket(cleaned);
      } else if (onKnockViaIrohTicket) {
        await onKnockViaIrohTicket(cleaned);
      }
      setIncomingIrohTicket('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to Iroh EndpointTicket.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateOffer = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await onCreateOffer();
      setPendingTempPeerId(res.tempPeerId);
      setOfferTicket(res.ticket);
      setIncomingAnswerInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate offer ticket.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteAnswer = async () => {
    if (!pendingTempPeerId || !incomingAnswerInput.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const res = await onCompleteAnswer(pendingTempPeerId, incomingAnswerInput.trim());
      onNotify(`Direct P2P handshake completed with ${res.peerName}.`);
      setPendingTempPeerId(null);
      setOfferTicket('');
      setIncomingAnswerInput('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply answer ticket.');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptOffer = async () => {
    if (!incomingOfferInput.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const res = await onAcceptOffer(incomingOfferInput.trim());
      setAnswerTicket(res.answerTicket);
      onNotify(`Answer generated for ${res.hostName}. Send it back to complete P2P.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid invite ticket.');
    } finally {
      setBusy(false);
    }
  };

  const handleLanConnect = async (peer: LanAnnouncement) => {
    setError(null);
    setBusy(true);
    try {
      await onJoinLanPeer(peer);
      onNotify(`Connecting to ${peer.displayName} over LAN.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'LAN P2P negotiation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleKnockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    onKnockRoomCode(cleaned);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] overflow-hidden shadow-2xl">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#262B34] flex items-center justify-between gap-4">
          <div>
            <h2
              id="connect-modal-title"
              className="text-base font-bold text-slate-900 dark:text-[#F2F4F8]"
            >
              Invite Guests &amp; Connect Peers
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
              {isDesktop
                ? 'Host locally over LAN HTTP/mDNS, dial 1-step Iroh QUIC tickets over LAN/WAN, or pair offline.'
                : 'Share a 1-click invite link with Knock-to-Enter approval, auto-admit LAN studios, or pair offline.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connection dialog"
            className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E232B] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
            <button
              type="button"
              onClick={() => {
                setTab('invite');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'invite'
                  ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                  : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Local LAN &amp; Nearby ({lanPeers.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('ticket');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'ticket'
                  ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                  : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Iroh 1-Step &amp; Offline Tickets</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {(error || postureError) && (
            <div className="p-3.5 rounded-lg border border-[#E11D48]/50 bg-[#E11D48]/10 text-xs text-[#E11D48] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error || postureError}</span>
            </div>
          )}

          {/* Network Posture & Capability Strip */}
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#101318] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold font-mono text-slate-900 dark:text-[#F2F4F8]">
                  {hostSummary.headline}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-0.5 leading-snug">
                  {hostSummary.detail}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvancedNet((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-[11px] font-medium text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1E232B] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Network</span>
                {showAdvancedNet ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
            </div>

            {/* 3-Way Network Posture Control on Desktop/Android */}
            {isDesktop && (
              <div className="pt-2.5 border-t border-slate-200 dark:border-[#262B34] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-600 dark:text-[#94A3B8]">
                  <Shield className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>
                    Posture:{' '}
                    <strong className="text-slate-900 dark:text-[#F2F4F8]">
                      {networkPosture === 'lan-only'
                        ? 'LAN Only (Zero External)'
                        : networkPosture === 'iroh-wan'
                          ? 'Iroh WAN (Encrypted Relay)'
                          : 'Custom Self-Hosted Relay'}
                    </strong>
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-slate-200/70 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34] shrink-0">
                  {(
                    [
                      { id: 'lan-only', label: 'LAN Only' },
                      { id: 'iroh-wan', label: 'Iroh WAN' },
                      { id: 'custom-relay', label: 'Custom' },
                    ] as Array<{ id: NetworkPosture; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSelectPosture(opt.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap transition-colors cursor-pointer ${
                        networkPosture === opt.id
                          ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                          : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Collapsible Advanced Network & Strict ICE Controls */}
            {showAdvancedNet && (
              <div className="pt-3 border-t border-slate-200 dark:border-[#262B34] space-y-3 text-xs">
                {isDesktop && (
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-[#CBD5E1]">
                      Custom Self-Hosted Iroh Relay URL (for Custom Relay posture)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={irohRelayDraft}
                        onChange={(e) => setIrohRelayDraft(e.target.value)}
                        placeholder="https://relay.your-studio.example"
                        className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-[11px] rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-900 dark:text-[#F2F4F8]"
                      />
                      <button
                        type="button"
                        disabled={busy || !irohRelayDraft.trim()}
                        onClick={() => void handleSaveCustomIrohRelay()}
                        className="px-3 py-1.5 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-[11px] font-semibold whitespace-nowrap disabled:opacity-40 cursor-pointer"
                      >
                        Apply Relay
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-[#CBD5E1]">
                    Optional LAN / Custom WebSocket Signaling Relay URL
                  </label>
                  <input
                    type="text"
                    value={signalingDraft}
                    onChange={(e) => setSignalingDraft(e.target.value)}
                    placeholder="ws://192.168.1.20:47832/ws/lan-beacon"
                    className="w-full px-2.5 py-1.5 font-mono text-[11px] rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-900 dark:text-[#F2F4F8]"
                  />
                </div>

                <div className="flex items-start justify-between gap-3 pt-1">
                  <div>
                    <p className="text-[11px] font-medium text-slate-800 dark:text-[#F2F4F8]">
                      Strict LAN-Only WebRTC ICE (Zero Public STUN)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                      Sets <code className="font-mono">iceServers: []</code> so WebRTC never contacts Google STUN servers.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={lanOnlyIce}
                    onChange={(e) => setLanOnlyIce(e.target.checked)}
                    aria-label="Strict LAN-Only WebRTC ICE"
                    className="mt-1 h-4 w-4 accent-[#E11D48] cursor-pointer"
                  />
                </div>

                {!lanOnlyIce && (
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-[#CBD5E1]">
                      Custom STUN / TURN Servers (comma-separated, leave blank for browser default)
                    </label>
                    <input
                      type="text"
                      value={iceDraft}
                      onChange={(e) => setIceDraft(e.target.value)}
                      placeholder="stun:stun.your-network.local:3478"
                      className="w-full px-2.5 py-1.5 font-mono text-[11px] rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-900 dark:text-[#F2F4F8]"
                    />
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveSignalingAndIce}
                    className="px-3 py-1.5 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Save Network Settings
                  </button>
                </div>
              </div>
            )}
          </div>

          {!isDesktop && irohSignalStatus?.state === 'ready' && (
            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-900 dark:text-emerald-200 leading-relaxed">
              <strong>Serverless Browser Pairing Active:</strong> Iroh WASM connected via encrypted{' '}
              <span className="font-mono">{irohSignalStatus.relayUrl || 'public n0 relay'}</span>.
              Share the 1-click invite link below — once admitted, live video and audio stream
              directly over WebRTC.
            </div>
          )}

          {staticNoRelay && !isDesktop && irohSignalStatus?.state !== 'ready' && (
            <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
              {irohSignalStatus?.state === 'loading'
                ? 'Connecting in-browser Iroh WASM pairing node to the public n0 relay...'
                : irohSignalStatus?.error ||
                  'Static hosting detected (no WebSocket signaling relay configured). Use Iroh 1-Step or Offline Tickets for zero-server P2P.'}
            </div>
          )}

          {/* TAB 1: LOCAL LAN SERVER + NEARBY AUTO-DISCOVERY */}
          {tab === 'invite' && (
            <div className="space-y-5">
              {/* Desktop Embedded LAN Server Control + QR */}
              {isDesktop ? (
                <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <Server
                        className={`w-4 h-4 shrink-0 ${
                          lanServerStatus?.running ? 'text-[#16A34A]' : 'text-slate-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                          Embedded Local LAN Server · ROOM {roomCode}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                          {lanServerStatus?.running
                            ? `Hosting static app + /ws/lan-beacon on ${lanServerStatus.lanIp}:${lanServerStatus.port}`
                            : 'Start to invite any phone or browser on your local Wi-Fi with zero internet.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={1024}
                        max={65535}
                        value={lanPortDraft}
                        onChange={(e) => setLanPortDraft(e.target.value)}
                        disabled={lanServerStatus?.running}
                        aria-label="Embedded LAN server port"
                        className="w-20 px-2 py-1.5 font-mono text-xs rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] disabled:opacity-60"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleLanServer()}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                          lanServerStatus?.running
                            ? 'border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-800 dark:text-[#F2F4F8]'
                            : 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                        }`}
                      >
                        {lanServerStatus?.running
                          ? 'Stop Server'
                          : embeddedLanServerEnabled
                            ? 'Start Server'
                            : 'Enable Server'}
                      </button>
                    </div>
                  </div>

                  {inviteUrl ? (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-2 items-center border-t border-slate-200 dark:border-[#262B34]">
                      <div className="sm:col-span-8 space-y-2">
                        {role === 'host' && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-200/70 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                              <button
                                type="button"
                                onClick={() => setInviteKind('guest')}
                                className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                                  inviteKind === 'guest'
                                    ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                                    : 'text-slate-600 dark:text-[#8B95A5]'
                                }`}
                              >
                                Guest Invite
                              </button>
                              <button
                                type="button"
                                onClick={() => setInviteKind('manager')}
                                className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                                  inviteKind === 'manager'
                                    ? 'bg-[#E11D48] text-white'
                                    : 'text-slate-600 dark:text-[#8B95A5]'
                                }`}
                              >
                                Manager Invite
                              </button>
                            </div>
                            {inviteKind === 'manager' && (
                              <button
                                type="button"
                                onClick={() => {
                                  rotateManagerInviteToken();
                                  onNotify('Rotated Manager Invite secret token.');
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 hover:text-[#E11D48] cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Rotate Secret
                              </button>
                            )}
                          </div>
                        )}
                        <p className="text-xs text-slate-600 dark:text-[#8B95A5] leading-relaxed">
                          {inviteKind === 'manager' && role === 'host'
                            ? 'Co-Director invite link: grants scene switching, overlays, and People controls once admitted by Host.'
                            : 'Open this local LAN URL on any laptop, phone, or tablet on the same Wi-Fi. Guests join straight from their browser with zero cloud servers.'}
                        </p>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            readOnly
                            value={inviteUrl}
                            className="flex-1 min-w-0 px-2.5 py-2 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-800 dark:text-slate-200"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(
                                inviteUrl,
                                'link',
                                'Local LAN invite link copied to clipboard.'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedField === 'link' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedField === 'link' ? 'Copied' : 'Copy LAN URL'}</span>
                          </button>
                        </div>
                      </div>

                      {inviteQrUrl && (
                        <div className="sm:col-span-4 flex flex-col items-center p-2.5 rounded-lg bg-white border border-slate-200">
                          <img
                            src={inviteQrUrl}
                            alt="Local LAN Invite QR Code"
                            className="w-32 h-32 object-contain"
                          />
                          <span className="text-[10px] font-mono text-slate-600 mt-1">
                            Scan on Same Wi-Fi
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] pt-1">
                      Want to invite a remote guest over the internet with zero servers? Switch
                      Posture to <strong>Iroh WAN</strong> above and share your 1-step ticket in the{' '}
                      <strong>Iroh 1-Step &amp; Tickets</strong> tab.
                    </p>
                  )}
                </div>
              ) : (
                /* Browser Shareable Invite Link Card */
                <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-8 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                        {role === 'host' && inviteKind === 'manager'
                          ? '1-Click Manager Co-Director Invite'
                          : '1-Click Guest Invite Link'}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#E11D48]">
                        ROOM {roomCode}
                      </span>
                    </div>
                    {role === 'host' && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-200/70 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                          <button
                            type="button"
                            onClick={() => setInviteKind('guest')}
                            className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                              inviteKind === 'guest'
                                ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                                : 'text-slate-600 dark:text-[#8B95A5]'
                            }`}
                          >
                            Guest Invite
                          </button>
                          <button
                            type="button"
                            onClick={() => setInviteKind('manager')}
                            className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                              inviteKind === 'manager'
                                ? 'bg-[#E11D48] text-white'
                                : 'text-slate-600 dark:text-[#8B95A5]'
                            }`}
                          >
                            Manager Invite
                          </button>
                        </div>
                        {inviteKind === 'manager' && (
                          <button
                            type="button"
                            onClick={() => {
                              rotateManagerInviteToken();
                              onNotify('Rotated Manager Invite secret token.');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 hover:text-[#E11D48] cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Rotate Secret
                          </button>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-slate-600 dark:text-[#8B95A5] leading-relaxed">
                      {role === 'host' && inviteKind === 'manager'
                        ? 'Share with a trusted co-producer. They join with an encrypted Manager token and unlock Scene & People controls once you admit them.'
                        : 'Send this link to any guest on the same host or signaling relay. They enter their name, attach cameras or screens, and knock for admission.'}
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={inviteUrl}
                        className="flex-1 min-w-0 px-2.5 py-2 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-800 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(inviteUrl, 'link', '1-click invite link copied to clipboard.')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedField === 'link' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedField === 'link' ? 'Copied' : 'Copy Link'}</span>
                      </button>
                    </div>
                  </div>

                  {inviteQrUrl && (
                    <div className="sm:col-span-4 flex flex-col items-center p-2.5 rounded-lg bg-white border border-slate-200">
                      <img
                        src={inviteQrUrl}
                        alt="1-Click Studio Invite QR Code"
                        className="w-32 h-32 object-contain"
                      />
                      <span className="text-[10px] font-mono text-slate-600 mt-1">
                        Scan to Knock
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Join Another Host by Room Code */}
              <form
                onSubmit={handleKnockSubmit}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#101318] flex flex-col sm:flex-row sm:items-center gap-2.5"
              >
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor="fc-join-room-code"
                    className="block text-xs font-medium text-slate-900 dark:text-[#F2F4F8]"
                  >
                    Joining a Host&apos;s Studio?
                  </label>
                  <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                    Enter their room code to open the Guest Lobby and knock for admission.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    id="fc-join-room-code"
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="FC-1234"
                    className="w-28 px-2.5 py-1.5 font-mono text-xs uppercase rounded-md border border-slate-300 dark:border-[#262B34] bg-slate-50 dark:bg-[#14171C] text-slate-900 dark:text-[#F2F4F8]"
                  />
                  <button
                    type="submit"
                    disabled={!joinCodeInput.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <DoorOpen className="w-3.5 h-3.5" />
                    Knock
                  </button>
                </div>
              </form>

              {/* Nearby on LAN (mDNS-SD + WS Beacon + BroadcastChannel) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8B95A5] font-mono">
                  <span className="flex items-center gap-1.5">
                    <Wifi
                      className={`w-3.5 h-3.5 ${
                        lanBeaconConnected || mdnsStatus?.active
                          ? 'text-[#16A34A]'
                          : 'text-[#D97706]'
                      }`}
                    />
                    {mdnsStatus?.active && lanBeaconConnected
                      ? 'OS mDNS-SD + Local WS Beacon active'
                      : mdnsStatus?.active
                        ? 'OS mDNS-SD (_fieldcast._tcp) active'
                        : lanBeaconConnected
                          ? 'Nearby on LAN (WS Beacon active)'
                          : 'Local Tab BroadcastChannel active'}
                  </span>
                  <span className="flex items-center gap-1">
                    <Radio className="w-3 h-3" />
                    {lanPeers.length} online
                  </span>
                </div>

                {lanPeers.length === 0 ? (
                  <div className="py-6 px-5 text-center rounded-lg border border-dashed border-slate-200 dark:border-[#262B34]">
                    <p className="text-xs text-slate-500 dark:text-[#8B95A5] leading-relaxed">
                      No other LAN devices detected yet. Launch Fieldcast on another computer or
                      phone on the same Wi-Fi, or scan the Local LAN QR code above.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-[#262B34] rounded-lg border border-slate-200 dark:border-[#262B34] overflow-hidden">
                    {lanPeers.map((peer) => (
                      <div
                        key={peer.peerId}
                        className="p-3.5 bg-slate-50 dark:bg-[#191D24] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                            {peer.displayName}{' '}
                            <span className="font-normal text-slate-500 dark:text-[#8B95A5]">
                              · {peer.role === 'host' ? 'Host' : 'Guest'} · {peer.roomCode}
                            </span>
                          </p>
                          <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] mt-0.5 truncate">
                            {peer.roomTitle} ·{' '}
                            {peer.source === 'mdns-native'
                              ? `OS mDNS${peer.lanServerUrl ? ` · ${peer.lanServerUrl}` : ''}`
                              : peer.source === 'ws-beacon'
                                ? 'LAN WS Beacon'
                                : 'Local Tab'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleLanConnect(peer)}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                        >
                          <span>Auto-Admit</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: IROH 1-STEP QUIC TICKETS + OFFLINE WEBRTC FALLBACK */}
          {tab === 'ticket' && (
            <div className="space-y-5">
              {/* SECTION A: 1-STEP IROH PAIRING (NATIVE QUIC ON DESKTOP / WASM->WEBRTC IN BROWSER) */}
              {(isDesktop || irohSignalStatus?.state === 'ready' || Boolean(onKnockViaIrohTicket)) && (
                <div className="p-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isDesktop && networkPosture === 'lan-only' ? (
                        <Zap className="w-4 h-4 text-[#16A34A] shrink-0" />
                      ) : (
                        <Globe className="w-4 h-4 text-[#16A34A] shrink-0" />
                      )}
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                          {isDesktop
                            ? '1-Step Iroh QUIC Invite (Zero Answer Ticket)'
                            : '1-Step Serverless Browser Pairing (Iroh WASM -> WebRTC)'}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-[#8B95A5]">
                          {isDesktop
                            ? networkPosture === 'lan-only'
                              ? 'Direct LAN QUIC ticket. Switch Posture to Iroh WAN above for cross-network internet invites.'
                              : 'Includes encrypted relay + NAT hole-punching routes. Works with both Desktop and Browser guests.'
                            : irohSignalStatus?.state === 'ready'
                              ? 'Pairs over the encrypted public n0 Iroh relay with zero servers, then upgrades live video/audio to WebRTC.'
                              : irohSignalStatus?.error ||
                                'Compile the Iroh WASM module (built automatically on GitHub Pages) to enable 1-step serverless browser tickets.'}
                        </p>
                      </div>
                    </div>
                    {onRefreshIrohTicket && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRefreshIrohTicket()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-800 dark:text-[#F2F4F8] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                        <span>Refresh Ticket</span>
                      </button>
                    )}
                  </div>

                  {/* Host 1-Step Ticket Display */}
                  {effectiveIrohTicket && (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-1 items-start">
                      {irohQrUrl && (
                        <div className="sm:col-span-4 flex flex-col items-center p-2.5 rounded-lg bg-white border border-slate-200">
                          <img
                            src={irohQrUrl}
                            alt="Iroh EndpointTicket QR Code"
                            className="w-32 h-32 object-contain"
                          />
                          <span className="text-[10px] font-mono text-slate-600 mt-1">
                            1-Step Iroh QR
                          </span>
                        </div>
                      )}
                      <div
                        className={
                          irohQrUrl ? 'sm:col-span-8 space-y-2' : 'sm:col-span-12 space-y-2'
                        }
                      >
                        <textarea
                          readOnly
                          rows={3}
                          value={effectiveIrohTicket}
                          className="w-full p-2.5 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-800 dark:text-slate-200 resize-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              effectiveIrohTicket,
                              'iroh',
                              '1-step Iroh EndpointTicket copied.'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white cursor-pointer"
                        >
                          {copiedField === 'iroh' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {copiedField === 'iroh' ? 'Copied' : 'Copy 1-Step Iroh Ticket'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Guest 1-Step Dial Input */}
                  {(onConnectIrohTicket || onKnockViaIrohTicket) && (
                    <div className="pt-3 border-t border-emerald-500/20 space-y-2">
                      <label
                        htmlFor="fc-iroh-ticket-input"
                        className="block text-[11px] font-semibold text-slate-800 dark:text-[#F2F4F8]"
                      >
                        Dial a Remote Host&apos;s Iroh Ticket (1-Step Join)
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id="fc-iroh-ticket-input"
                          type="text"
                          value={incomingIrohTicket}
                          onChange={(e) => setIncomingIrohTicket(e.target.value)}
                          placeholder="Paste endpoint... Iroh ticket from Host"
                          className="flex-1 min-w-0 px-2.5 py-2 font-mono text-[11px] rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                        />
                        <button
                          type="button"
                          disabled={busy || !incomingIrohTicket.trim()}
                          onClick={() => void handleDialIrohTicket()}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] whitespace-nowrap disabled:opacity-40 cursor-pointer"
                        >
                          <span>{isDesktop ? 'Connect via Iroh' : 'Knock via Iroh'}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* SECTION B: AIR-GAPPED WEBRTC OFFER / ANSWER FALLBACK */}
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-600 dark:text-[#8B95A5]">
                    Serverless WebRTC fallback: works with any web browser over chat or QR scan with
                    zero signaling servers.
                  </p>
                  <div className="flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34] shrink-0">
                    <button
                      type="button"
                      onClick={() => setTicketRole('host')}
                      className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                        ticketRole === 'host'
                          ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                          : 'text-slate-500 dark:text-[#8B95A5]'
                      }`}
                    >
                      Create Offer
                    </button>
                    <button
                      type="button"
                      onClick={() => setTicketRole('guest')}
                      className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                        ticketRole === 'guest'
                          ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                          : 'text-slate-500 dark:text-[#8B95A5]'
                      }`}
                    >
                      Accept Offer
                    </button>
                  </div>
                </div>

                {ticketRole === 'host' ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                          01. Generate Serverless WebRTC Offer Ticket
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleGenerateOffer()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                          <span>{offerTicket ? 'Regenerate Offer' : 'Generate Offer'}</span>
                        </button>
                      </div>

                      {offerTicket && (
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-2 items-start">
                          {offerQrUrl && (
                            <div className="sm:col-span-5 flex flex-col items-center p-3 rounded-lg bg-white border border-slate-200">
                              <img
                                src={offerQrUrl}
                                alt="Serverless WebRTC Offer QR Code"
                                className="w-40 h-40 object-contain"
                              />
                              <span className="text-[11px] font-mono text-slate-600 mt-2">
                                Scan or Copy
                              </span>
                            </div>
                          )}
                          <div
                            className={
                              offerQrUrl ? 'sm:col-span-7 space-y-2' : 'sm:col-span-12 space-y-2'
                            }
                          >
                            <textarea
                              readOnly
                              rows={5}
                              value={offerTicket}
                              className="w-full p-2.5 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-800 dark:text-slate-200 resize-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(offerTicket, 'offer', 'Offer ticket copied.')
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-900 dark:text-[#F2F4F8] cursor-pointer"
                            >
                              {copiedField === 'offer' ? (
                                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedField === 'offer' ? 'Copied' : 'Copy Offer Ticket'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {offerTicket && (
                      <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] space-y-3">
                        <label
                          htmlFor="fc-answer-input"
                          className="block text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]"
                        >
                          02. Paste Guest&apos;s Answer Ticket (FC-ANSWER-...)
                        </label>
                        <textarea
                          id="fc-answer-input"
                          rows={3}
                          value={incomingAnswerInput}
                          onChange={(e) => setIncomingAnswerInput(e.target.value)}
                          placeholder="Paste FC-ANSWER-... sent back by your guest"
                          className="w-full p-2.5 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] resize-none"
                        />
                        <button
                          type="button"
                          disabled={busy || !incomingAnswerInput.trim()}
                          onClick={() => void handleCompleteAnswer()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white transition-colors disabled:opacity-40 cursor-pointer"
                        >
                          <span>Complete P2P Handshake</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] space-y-3">
                      <label
                        htmlFor="fc-offer-input"
                        className="block text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]"
                      >
                        01. Paste Host&apos;s Invite Ticket (FC-OFFER-...)
                      </label>
                      <textarea
                        id="fc-offer-input"
                        rows={3}
                        value={incomingOfferInput}
                        onChange={(e) => setIncomingOfferInput(e.target.value)}
                        placeholder="Paste FC-OFFER-... from the studio host"
                        className="w-full p-2.5 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] resize-none"
                      />
                      <button
                        type="button"
                        disabled={busy || !incomingOfferInput.trim()}
                        onClick={() => void handleAcceptOffer()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors disabled:opacity-40 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                        <span>Generate Answer Ticket</span>
                      </button>
                    </div>

                    {answerTicket && (
                      <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] space-y-3">
                        <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                          02. Send This Answer Ticket Back to the Host
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                          {answerQrUrl && (
                            <div className="sm:col-span-5 flex flex-col items-center p-3 rounded-lg bg-white border border-slate-200">
                              <img
                                src={answerQrUrl}
                                alt="Serverless WebRTC Answer QR Code"
                                className="w-40 h-40 object-contain"
                              />
                              <span className="text-[11px] font-mono text-slate-600 mt-2">
                                Show QR to Host
                              </span>
                            </div>
                          )}
                          <div
                            className={
                              answerQrUrl ? 'sm:col-span-7 space-y-2' : 'sm:col-span-12 space-y-2'
                            }
                          >
                            <textarea
                              readOnly
                              rows={5}
                              value={answerTicket}
                              className="w-full p-2.5 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#0E1013] text-slate-800 dark:text-slate-200 resize-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(answerTicket, 'answer', 'Answer ticket copied.')
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-900 dark:text-[#F2F4F8] cursor-pointer"
                            >
                              {copiedField === 'answer' ? (
                                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {copiedField === 'answer' ? 'Copied' : 'Copy Answer Ticket'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
