import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Globe,
  QrCode,
  RefreshCw,
  Settings,
  Wifi,
  X,
} from 'lucide-react';
import { buildShareableInviteUrl, parseInviteInput } from '../core/inviteLink';
import type { LanAnnouncement, PeerRole, RuntimeCapabilities } from '../core/types';
import type { IrohSignalStatusSnapshot } from '../engine/irohWasmSignaling';
import { useGovernanceStore } from '../stores/useGovernanceStore';
import { useNetworkStore } from '../stores/useNetworkStore';

interface ConnectPeerModalProps {
  open: boolean;
  onClose: () => void;
  role: PeerRole;
  roomTitle: string;
  roomCode: string;
  runtime: RuntimeCapabilities;
  lanPeers: LanAnnouncement[];
  irohTicket: string | null;
  irohSignalStatus?: IrohSignalStatusSnapshot;
  onJoinLanPeer: (peer: LanAnnouncement) => Promise<void>;
  onSmartJoin: (rawInput: string) => Promise<void>;
  onCreateOffer: () => Promise<{ tempPeerId: string; ticket: string }>;
  onAcceptOffer: (
    offerTicket: string
  ) => Promise<{ peerId: string; hostName: string; roomTitle: string; answerTicket: string }>;
  onCompleteAnswer: (tempPeerId: string, answerTicket: string) => Promise<{ peerName: string }>;
  onRefreshIrohTicket?: () => Promise<string | null>;
  onOpenNetworkSettings: () => void;
  onNotify: (msg: string) => void;
}

export const ConnectPeerModal: React.FC<ConnectPeerModalProps> = ({
  open,
  onClose,
  role,
  roomTitle,
  roomCode,
  runtime,
  lanPeers,
  irohTicket,
  irohSignalStatus,
  onJoinLanPeer,
  onSmartJoin,
  onCreateOffer,
  onAcceptOffer,
  onCompleteAnswer,
  onRefreshIrohTicket,
  onOpenNetworkSettings,
  onNotify,
}) => {
  const networkPosture = useNetworkStore((s) => s.networkPosture);
  const customIrohRelayUrl = useNetworkStore((s) => s.customIrohRelayUrl);
  const customSignalingUrl = useNetworkStore((s) => s.customSignalingUrl);
  const lanServerStatus = useNetworkStore((s) => s.lanServerStatus);
  const irohStatus = useNetworkStore((s) => s.irohStatus);
  const postureError = useNetworkStore((s) => s.postureError);

  const managerInviteToken = useGovernanceStore((s) => s.managerInviteToken);
  const rotateManagerInviteToken = useGovernanceStore((s) => s.rotateManagerInviteToken);

  const isDesktop = runtime.mode === 'tauri-native';
  const effectiveIrohTicket = isDesktop
    ? irohTicket || irohStatus?.ticket || ''
    : irohSignalStatus?.ticket || '';

  const [inviteKind, setInviteKind] = useState<'guest' | 'manager'>('guest');
  const [joinInput, setJoinInput] = useState('');
  const [showOfflinePairing, setShowOfflinePairing] = useState(false);
  const [offlineMode, setOfflineMode] = useState<'host' | 'guest'>(role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'link' | 'code' | 'iroh' | 'offer' | 'answer' | null>(null);

  // QR Data URLs
  const [inviteQrUrl, setInviteQrUrl] = useState('');
  const [irohQrUrl, setIrohQrUrl] = useState('');
  const [offerQrUrl, setOfferQrUrl] = useState('');
  const [answerQrUrl, setAnswerQrUrl] = useState('');

  // Air-gapped WebRTC fallback state
  const [pendingTempPeerId, setPendingTempPeerId] = useState<string | null>(null);
  const [offerTicket, setOfferTicket] = useState('');
  const [incomingAnswerInput, setIncomingAnswerInput] = useState('');
  const [incomingOfferInput, setIncomingOfferInput] = useState('');
  const [answerTicket, setAnswerTicket] = useState('');

  useEffect(() => {
    setOfflineMode(role);
  }, [role]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const inviteUrl = useMemo(
    () =>
      buildShareableInviteUrl({
        isDesktop,
        roomCode,
        networkPosture,
        lanServerHttpUrl: lanServerStatus?.running ? lanServerStatus.httpUrl : null,
        customIrohRelayUrl,
        customSignalingUrl,
        irohTicket: effectiveIrohTicket,
        managerToken: role === 'host' && inviteKind === 'manager' ? managerInviteToken : null,
      }),
    [
      isDesktop,
      roomCode,
      networkPosture,
      lanServerStatus?.running,
      lanServerStatus?.httpUrl,
      customIrohRelayUrl,
      customSignalingUrl,
      effectiveIrohTicket,
      role,
      inviteKind,
      managerInviteToken,
    ]
  );

  // QR encodes the auto-detected invite URL, or falls back to the 1-step Iroh ticket when Desktop LAN server is off
  const primaryQrPayload = inviteUrl || effectiveIrohTicket;
  const detectedJoin = useMemo(() => parseInviteInput(joinInput), [joinInput]);

  useEffect(() => {
    if (!open || !primaryQrPayload) {
      setInviteQrUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(primaryQrPayload, {
      width: 176,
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
  }, [open, primaryQrPayload]);

  useEffect(() => {
    if (!open || !showOfflinePairing || !effectiveIrohTicket) {
      setIrohQrUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(effectiveIrohTicket, {
      width: 168,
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
  }, [open, showOfflinePairing, effectiveIrohTicket]);

  useEffect(() => {
    if (!offerTicket) {
      setOfferQrUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(offerTicket, {
      width: 168,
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
      width: 168,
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
    field: 'link' | 'code' | 'iroh' | 'offer' | 'answer',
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

  const handleSmartJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = joinInput.trim();
    if (!trimmed) return;
    setError(null);

    const parsed = parseInviteInput(trimmed);
    if (parsed?.kind === 'offline-offer' && parsed.offlineTicket) {
      setShowOfflinePairing(true);
      setOfflineMode('guest');
      setIncomingOfferInput(parsed.offlineTicket);
      setBusy(true);
      try {
        const res = await onAcceptOffer(parsed.offlineTicket);
        setAnswerTicket(res.answerTicket);
        setJoinInput('');
        onNotify(`Offline response created for ${res.hostName}. Share it back to finish pairing.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid offline offer ticket.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (parsed?.kind === 'offline-answer' && parsed.offlineTicket) {
      if (pendingTempPeerId) {
        setBusy(true);
        try {
          const res = await onCompleteAnswer(pendingTempPeerId, parsed.offlineTicket);
          onNotify(`Direct P2P connection established with ${res.peerName}.`);
          setPendingTempPeerId(null);
          setOfferTicket('');
          setIncomingAnswerInput('');
          setJoinInput('');
          onClose();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to apply answer ticket.');
        } finally {
          setBusy(false);
        }
      } else {
        setShowOfflinePairing(true);
        setOfflineMode('host');
        setIncomingAnswerInput(parsed.offlineTicket);
        setError('Generate an Offer Ticket first before applying a guest Answer Ticket.');
      }
      return;
    }

    setBusy(true);
    try {
      await onSmartJoin(trimmed);
      setJoinInput('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect using this invite.');
    } finally {
      setBusy(false);
    }
  };

  const handleLanConnect = async (peer: LanAnnouncement) => {
    setError(null);
    setBusy(true);
    try {
      await onJoinLanPeer(peer);
      onNotify(`Connecting to ${peer.displayName} over Wi-Fi.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Local Wi-Fi connection failed.');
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
      setError(err instanceof Error ? err.message : 'Failed to generate offline offer.');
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
      onNotify(`Answer generated for ${res.hostName}. Send it back to complete pairing.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid offline offer ticket.');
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

  const connectionModeLabel = isDesktop
    ? networkPosture === 'lan-only'
      ? 'Local Wi-Fi'
      : networkPosture === 'custom-relay'
        ? 'Custom Relay'
        : 'Direct Internet P2P'
    : effectiveIrohTicket
      ? 'Direct Internet P2P'
      : customSignalingUrl
        ? 'Custom Signaling Relay'
        : 'Local Wi-Fi / Room Signaling';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
    >
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] overflow-hidden shadow-2xl">
        {/* Clean Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#262B34] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="connect-modal-title"
              className="text-base font-bold text-slate-900 dark:text-[#F2F4F8] truncate"
            >
              {role === 'host'
                ? `Invite to ${roomTitle || 'Studio'}`
                : 'Join a Studio Room'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
              {role === 'host'
                ? 'Share your link or QR code — guests auto-detect your network type.'
                : 'Paste any invite link, room code, or ticket — network mode auto-detects.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite dialog"
            className="p-2 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E232B] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {(error || postureError) && (
            <div className="p-3 rounded-lg border border-[#E11D48]/40 bg-[#E11D48]/10 text-xs text-[#E11D48] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error || postureError}</span>
            </div>
          )}

          {/* HOST SHARE SECTION: Link + QR + Room Code */}
          {role === 'host' && (
            <div className="space-y-4">
              {/* Guest vs Co-Director Switcher + Room Code Copy */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                  <button
                    type="button"
                    onClick={() => setInviteKind('guest')}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      inviteKind === 'guest'
                        ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                        : 'text-slate-600 dark:text-[#8B95A5]'
                    }`}
                  >
                    Guest Link
                  </button>
                  <button
                    type="button"
                    onClick={() => setInviteKind('manager')}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      inviteKind === 'manager'
                        ? 'bg-[#E11D48] text-white'
                        : 'text-slate-600 dark:text-[#8B95A5]'
                    }`}
                  >
                    Co-Director Link
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {inviteKind === 'manager' && (
                    <button
                      type="button"
                      onClick={() => {
                        rotateManagerInviteToken();
                        onNotify('Rotated Co-Director invite secret.');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#E11D48] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Rotate Secret</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(roomCode, 'code', `Room code ${roomCode} copied.`)
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-xs font-mono tabular-nums text-slate-800 dark:text-[#F2F4F8] hover:border-[#E11D48] transition-colors cursor-pointer"
                  >
                    <span>{roomCode}</span>
                    {copiedField === 'code' ? (
                      <Check className="w-3 h-3 text-[#16A34A]" />
                    ) : (
                      <Copy className="w-3 h-3 text-slate-400" />
                    )}
                  </button>
                </div>
              </div>

              {/* Invite Link + QR Code */}
              {inviteUrl || effectiveIrohTicket ? (
                <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-stretch">
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-3 w-full">
                    <div className="space-y-2">
                      <p className="text-xs text-slate-600 dark:text-[#8B95A5] leading-relaxed">
                        {inviteKind === 'manager'
                          ? 'Grants scene switching and guest management once you admit them.'
                          : inviteUrl
                            ? 'Send this link or scan the QR code. The guest automatically matches your network.'
                            : 'Share this 1-step P2P ticket or QR code. Guests can paste or scan it to join directly.'}
                      </p>
                      <input
                        type="text"
                        readOnly
                        value={inviteUrl || effectiveIrohTicket}
                        className="w-full px-3 py-2 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-800 dark:text-slate-200"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          inviteUrl || effectiveIrohTicket,
                          inviteUrl ? 'link' : 'iroh',
                          inviteUrl
                            ? 'Invite link copied to clipboard.'
                            : '1-step P2P ticket copied to clipboard.'
                        )
                      }
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {copiedField === 'link' || copiedField === 'iroh' ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>
                        {copiedField === 'link' || copiedField === 'iroh'
                          ? 'Copied'
                          : inviteUrl
                            ? 'Copy Invite Link'
                            : 'Copy P2P Ticket'}
                      </span>
                    </button>
                  </div>

                  {inviteQrUrl && (
                    <div className="p-2.5 rounded-lg bg-white border border-slate-200 flex flex-col items-center justify-center shrink-0">
                      <img
                        src={inviteQrUrl}
                        alt="Studio Invite QR Code"
                        className="w-28 h-28 object-contain"
                      />
                      <span className="text-[10px] font-mono text-slate-600 mt-1">
                        Scan to Join
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-lg border border-dashed border-slate-200 dark:border-[#262B34] text-center space-y-2.5">
                  <p className="text-xs text-slate-600 dark:text-[#8B95A5]">
                    Start the local LAN server or enable Direct Internet P2P in Network Settings to
                    generate a 1-click invite link.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenNetworkSettings}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-slate-900 dark:text-[#F2F4F8] hover:border-[#E11D48] cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Open Network Settings</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* SMART JOIN INPUT (Prominent for Guest, Compact for Host) */}
          <form
            onSubmit={(e) => void handleSmartJoinSubmit(e)}
            className={`space-y-2 ${
              role === 'host' ? 'pt-4 border-t border-slate-100 dark:border-[#262B34]' : ''
            }`}
          >
            <label
              htmlFor="connect-smart-join"
              className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1]"
            >
              {role === 'host' ? 'Or Join Another Studio' : 'Invite Link, Room Code, or Ticket'}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="connect-smart-join"
                type="text"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value)}
                placeholder="Paste link, FC-4821, or QR ticket"
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !joinInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Join</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {detectedJoin && (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#16A34A]">
                {detectedJoin.kind === 'lan' ? (
                  <Wifi className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">Auto-detected: {detectedJoin.label}</span>
              </p>
            )}
          </form>

          {/* NEARBY ON WI-FI */}
          <div className="pt-4 border-t border-slate-100 dark:border-[#262B34] space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-[#CBD5E1] inline-flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-[#16A34A]" />
                <span>Nearby on Wi-Fi</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#8B95A5]">
                {lanPeers.length} online
              </span>
            </div>

            {lanPeers.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#8B95A5]">
                No other Fieldcast devices detected on your local network yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#262B34] rounded-lg border border-slate-200 dark:border-[#262B34] overflow-hidden">
                {lanPeers.map((peer) => (
                  <div
                    key={peer.peerId}
                    className="px-3.5 py-2.5 bg-slate-50 dark:bg-[#191D24] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                        {peer.displayName}{' '}
                        <span className="font-normal text-slate-500 dark:text-[#8B95A5]">
                          · {peer.role === 'host' ? 'Host' : 'Guest'}
                        </span>
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5] truncate">
                        {peer.roomTitle} · {peer.roomCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleLanConnect(peer)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Connect</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* COLLAPSED ADVANCED: OFFLINE & DIRECT PAIRING */}
          <div className="pt-3 border-t border-slate-100 dark:border-[#262B34]">
            <button
              type="button"
              onClick={() => setShowOfflinePairing((v) => !v)}
              aria-expanded={showOfflinePairing}
              className="w-full flex items-center justify-between py-1 text-xs font-medium text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <QrCode className="w-3.5 h-3.5" />
                <span>Offline &amp; Direct Pairing Tickets</span>
              </span>
              {showOfflinePairing ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>

            {showOfflinePairing && (
              <div className="mt-3 space-y-4 pt-3 border-t border-slate-100 dark:border-[#262B34]">
                {/* Raw 1-Step Iroh Ticket */}
                {effectiveIrohTicket && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                        1-Step P2P Endpoint Ticket
                      </span>
                      {onRefreshIrohTicket && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onRefreshIrohTicket()}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        >
                          <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                          <span>Refresh</span>
                        </button>
                      )}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-3 items-start">
                      {irohQrUrl && (
                        <img
                          src={irohQrUrl}
                          alt="1-Step P2P QR Code"
                          className="w-24 h-24 rounded border border-slate-200 bg-white p-1 shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0 space-y-2 w-full">
                        <textarea
                          readOnly
                          rows={2}
                          value={effectiveIrohTicket}
                          className="w-full p-2 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-800 dark:text-slate-200 resize-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              effectiveIrohTicket,
                              'iroh',
                              '1-step P2P ticket copied.'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#191D24] text-slate-900 dark:text-[#F2F4F8] cursor-pointer"
                        >
                          {copiedField === 'iroh' ? (
                            <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedField === 'iroh' ? 'Copied' : 'Copy Ticket'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Air-Gapped 2-Step WebRTC Offer / Answer */}
                <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-[#262B34]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                      Air-Gapped Manual Handshake
                    </span>
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                      <button
                        type="button"
                        onClick={() => setOfflineMode('host')}
                        className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                          offlineMode === 'host'
                            ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                            : 'text-slate-500 dark:text-[#8B95A5]'
                        }`}
                      >
                        Create Offer
                      </button>
                      <button
                        type="button"
                        onClick={() => setOfflineMode('guest')}
                        className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                          offlineMode === 'guest'
                            ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                            : 'text-slate-500 dark:text-[#8B95A5]'
                        }`}
                      >
                        Accept Offer
                      </button>
                    </div>
                  </div>

                  {offlineMode === 'host' ? (
                    <div className="space-y-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleGenerateOffer()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                        <span>{offerTicket ? 'Regenerate Offer' : 'Generate Offer Ticket'}</span>
                      </button>

                      {offerTicket && (
                        <div className="space-y-3">
                          <div className="flex flex-col sm:flex-row gap-3 items-start">
                            {offerQrUrl && (
                              <img
                                src={offerQrUrl}
                                alt="Offline Offer QR Code"
                                className="w-24 h-24 rounded border border-slate-200 bg-white p-1 shrink-0"
                              />
                            )}
                            <div className="flex-1 min-w-0 space-y-2 w-full">
                              <textarea
                                readOnly
                                rows={3}
                                value={offerTicket}
                                className="w-full p-2 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-800 dark:text-slate-200 resize-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  void copyText(offerTicket, 'offer', 'Offer ticket copied.')
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#191D24] text-slate-900 dark:text-[#F2F4F8] cursor-pointer"
                              >
                                {copiedField === 'offer' ? (
                                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>{copiedField === 'offer' ? 'Copied' : 'Copy Offer'}</span>
                              </button>
                            </div>
                          </div>

                          <div className="space-y-2">
                            <textarea
                              rows={2}
                              value={incomingAnswerInput}
                              onChange={(e) => setIncomingAnswerInput(e.target.value)}
                              placeholder="Paste FC-ANSWER-... sent back by your guest"
                              className="w-full p-2 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] resize-none"
                            />
                            <button
                              type="button"
                              disabled={busy || !incomingAnswerInput.trim()}
                              onClick={() => void handleCompleteAnswer()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white disabled:opacity-40 cursor-pointer"
                            >
                              <span>Complete Handshake</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <textarea
                        rows={2}
                        value={incomingOfferInput}
                        onChange={(e) => setIncomingOfferInput(e.target.value)}
                        placeholder="Paste FC-OFFER-... from the Host"
                        className="w-full p-2 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] resize-none"
                      />
                      <button
                        type="button"
                        disabled={busy || !incomingOfferInput.trim()}
                        onClick={() => void handleAcceptOffer()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white disabled:opacity-40 cursor-pointer"
                      >
                        <span>Generate Answer Ticket</span>
                      </button>

                      {answerTicket && (
                        <div className="flex flex-col sm:flex-row gap-3 items-start pt-2">
                          {answerQrUrl && (
                            <img
                              src={answerQrUrl}
                              alt="Offline Answer QR Code"
                              className="w-24 h-24 rounded border border-slate-200 bg-white p-1 shrink-0"
                            />
                          )}
                          <div className="flex-1 min-w-0 space-y-2 w-full">
                            <textarea
                              readOnly
                              rows={3}
                              value={answerTicket}
                              className="w-full p-2 font-mono text-[11px] rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-800 dark:text-slate-200 resize-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(answerTicket, 'answer', 'Answer ticket copied.')
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#191D24] text-slate-900 dark:text-[#F2F4F8] cursor-pointer"
                            >
                              {copiedField === 'answer' ? (
                                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedField === 'answer' ? 'Copied' : 'Copy Answer'}</span>
                            </button>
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

        {/* Quiet Network Footer Linking to Settings -> Network */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#101318] flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-500 dark:text-[#8B95A5] truncate">
            Mode:{' '}
            <strong className="font-medium text-slate-800 dark:text-[#CBD5E1]">
              {connectionModeLabel}
            </strong>
          </span>
          <button
            type="button"
            onClick={onOpenNetworkSettings}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-[#CBD5E1] hover:text-[#E11D48] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Network Settings</span>
          </button>
        </div>
      </div>
    </div>
  );
};
