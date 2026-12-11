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
} from 'lucide-react';
import { getHostTransportSummary } from '../core/transportPolicy';
import type { LanAnnouncement, PeerRole, RuntimeCapabilities } from '../core/types';
import { isStaticHostWithoutRelay } from '../engine/roomSignaling';

interface ConnectPeerModalProps {
  open: boolean;
  onClose: () => void;
  role: PeerRole;
  roomCode: string;
  runtime: RuntimeCapabilities;
  lanBeaconConnected: boolean;
  lanPeers: LanAnnouncement[];
  onJoinLanPeer: (peer: LanAnnouncement) => Promise<void>;
  onKnockRoomCode: (code: string) => void;
  onCreateOffer: () => Promise<{ tempPeerId: string; ticket: string }>;
  onAcceptOffer: (
    offerTicket: string
  ) => Promise<{ peerId: string; hostName: string; roomTitle: string; answerTicket: string }>;
  onCompleteAnswer: (tempPeerId: string, answerTicket: string) => Promise<{ peerName: string }>;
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
  onJoinLanPeer,
  onKnockRoomCode,
  onCreateOffer,
  onAcceptOffer,
  onCompleteAnswer,
  onNotify,
}) => {
  const hostSummary = getHostTransportSummary(runtime.mode);
  const staticNoRelay = isStaticHostWithoutRelay();
  const isDesktop = runtime.mode === 'tauri-native';
  const [tab, setTab] = useState<ConnectTab>('invite');
  const [ticketRole, setTicketRole] = useState<'host' | 'guest'>(role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 1-Click Invite Link QR
  // In the desktop (Tauri) app the webview origin is tauri://localhost, which
  // is meaningless to share — point guests at the public web deployment instead.
  const inviteUrl =
    typeof window !== 'undefined'
      ? isDesktop
        ? `https://rambros3d.github.io/filedcast/?join=${encodeURIComponent(roomCode)}`
        : `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(roomCode)}`
      : `?join=${roomCode}`;
  const [inviteQrUrl, setInviteQrUrl] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');

  // Offline Zero-Server Ticket state
  const [pendingTempPeerId, setPendingTempPeerId] = useState<string | null>(null);
  const [offerTicket, setOfferTicket] = useState('');
  const [offerQrUrl, setOfferQrUrl] = useState('');
  const [incomingAnswerInput, setIncomingAnswerInput] = useState('');
  const [incomingOfferInput, setIncomingOfferInput] = useState('');
  const [answerTicket, setAnswerTicket] = useState('');
  const [answerQrUrl, setAnswerQrUrl] = useState('');

  const [copiedField, setCopiedField] = useState<'link' | 'offer' | 'answer' | null>(null);

  useEffect(() => {
    setTicketRole(role);
  }, [role]);

  useEffect(() => {
    if (!open || !inviteUrl) return;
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

  const copyText = async (value: string, field: 'link' | 'offer' | 'answer', msg: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      onNotify(msg);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setError('Clipboard permission blocked. Copy the value manually.');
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
      onNotify(`Auto-admitting ${peer.displayName} over LAN ZeroConf.`);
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
              Invite Guests & Connect Peers
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
              Share a 1-click invite link with Host Knock-to-Enter approval, or auto-admit LAN studios.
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
              <span>1-Click Invite & LAN ({lanPeers.length})</span>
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
              <span>Offline Ticket Fallback</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3.5 rounded-lg border border-[#E11D48]/50 bg-[#E11D48]/10 text-xs text-[#E11D48] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Host Transport Capability Strip */}
          <div className="p-3 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#101318] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold font-mono text-slate-900 dark:text-[#F2F4F8]">
                {hostSummary.headline}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-0.5 leading-snug">
                {hostSummary.detail}
              </p>
            </div>
            <span className="font-mono text-[11px] text-slate-600 dark:text-[#A0AAB8] shrink-0">
              {runtime.supportedProtocols.join(' + ').toUpperCase()}
            </span>
          </div>

          {staticNoRelay && (
            <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed">
              {isDesktop ? (
                <>
                  Desktop standalone mode: no signaling server is embedded in this app, so
                  1-click invite links and LAN auto-admit need a relay server (run the
                  Fieldcast bridge/server and configure <code className="font-mono">VITE_SIGNALING_URL</code>,
                  or use the <strong>Offline Ticket</strong> tab below — zero servers required).
                </>
              ) : (
                <>
                  Static GitHub Pages hosting detected (no WebSocket signaling relay configured).
                  Use <strong>Offline Ticket Fallback</strong> for cross-device internet P2P with zero
                  servers, or set <code className="font-mono">VITE_SIGNALING_URL</code> for 1-click
                  remote knock links.
                </>
              )}
            </div>
          )}

          {/* TAB 1: 1-CLICK INVITE LINK + KNOCK APPROVAL + AUTO-ADMIT LAN */}
          {tab === 'invite' && (
            <div className="space-y-5">
              {/* Shareable Invite Link Card */}
              <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-8 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                      1-Click Guest Invite Link
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#E11D48]">
                      ROOM {roomCode}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#8B95A5] leading-relaxed">
                    Send this link to any guest. They enter their name, attach cameras or screens,
                    and knock — you will get a live Admit notification in Studio with zero answer
                    tickets to paste.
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

              {/* Nearby on LAN (Auto-Admit) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8B95A5] font-mono">
                  <span className="flex items-center gap-1.5">
                    <Wifi
                      className={`w-3.5 h-3.5 ${lanBeaconConnected ? 'text-[#16A34A]' : 'text-[#D97706]'}`}
                    />
                    {lanBeaconConnected
                      ? 'Nearby on LAN (Auto-Admit ZeroConf active)'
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
                      No other LAN devices detected yet. Open the invite link in another tab or
                      on another device on your Wi-Fi to see auto-admit LAN pairing or remote knock approval.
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
                            {peer.source === 'ws-beacon' ? 'LAN Auto-Admit' : 'Local Tab'}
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

          {/* TAB 2: OFFLINE ZERO-SERVER TICKET & QR FALLBACK */}
          {tab === 'ticket' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-slate-600 dark:text-[#8B95A5]">
                  Air-gapped fallback: works over any chat app or QR scan with zero signaling servers.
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
                    Create Ticket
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
                    Accept Ticket
                  </button>
                </div>
              </div>

              {ticketRole === 'host' ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                        01. Generate Serverless Offer Ticket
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
          )}
        </div>
      </div>
    </div>
  );
};
