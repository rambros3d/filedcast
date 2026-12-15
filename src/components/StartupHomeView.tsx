import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Globe,
  Radio,
  RefreshCw,
  Trash2,
  User,
  UserPlus,
  Wifi,
} from 'lucide-react';
import { parseInviteInput } from '../core/inviteLink';
import { generateFunRoomName } from '../core/roomNames';
import type { LanAnnouncement } from '../core/types';
import {
  useConnectionHistoryStore,
  type ConnectionHistoryEntry,
} from '../stores/useConnectionHistoryStore';

interface StartupHomeViewProps {
  displayName: string;
  setDisplayName: (v: string) => void;
  defaultRoomTitle: string;
  defaultRoomCode: string;
  lanPeers: LanAnnouncement[];
  onStartAsHost: (roomTitle: string, roomCode: string) => void;
  onStartAsGuest: (joinInput: string) => void;
  onRejoinHistoryEntry: (entry: ConnectionHistoryEntry) => void;
  onSelectLanPeer: (peer: LanAnnouncement) => void;
}

function formatRelativeTime(epochMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - epochMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(epochMs).toLocaleDateString();
}

function generateFreshRoomCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `FC-${num}`;
}

export const StartupHomeView: React.FC<StartupHomeViewProps> = ({
  displayName,
  setDisplayName,
  defaultRoomTitle,
  defaultRoomCode,
  lanPeers,
  onStartAsHost,
  onStartAsGuest,
  onRejoinHistoryEntry,
  onSelectLanPeer,
}) => {
  const [hostTitle, setHostTitle] = useState(
    () => defaultRoomTitle.trim() || generateFunRoomName()
  );
  const [hostCode, setHostCode] = useState(defaultRoomCode);
  const [guestInput, setGuestInput] = useState('');

  const history = useConnectionHistoryStore((s) => s.entries);
  const removeEntry = useConnectionHistoryStore((s) => s.removeEntry);
  const clearHistory = useConnectionHistoryStore((s) => s.clearHistory);

  const nearbyHosts = lanPeers.filter((p) => p.role === 'host');
  const detectedInvite = useMemo(() => parseInviteInput(guestInput), [guestInput]);

  const handleHostSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedTitle = hostTitle.trim() || generateFunRoomName();
    onStartAsHost(resolvedTitle, hostCode.trim().toUpperCase() || defaultRoomCode);
  };

  const handleGuestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStartAsGuest(guestInput.trim());
  };

  return (
    <div className="min-h-screen flex flex-col justify-center">
      <div className="w-full max-w-5xl mx-auto px-6 py-10 lg:py-14 space-y-8">
        {/* Clean Editorial Intro + Shared Display Name */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8] text-balance">
              Welcome to Fieldcast
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-[#8B95A5]">
              Start a studio or join with a link. You will check your camera and microphone in the Green Room next.
            </p>
          </div>

          <div className="w-full md:w-72 shrink-0">
            <label
              htmlFor="startup-display-name"
              className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1] mb-1.5"
            >
              Your Display Name
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 dark:text-[#6E7787] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="startup-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alex Rivera"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Two Clear Equal-Height Role Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {/* Card 1: Host a Studio */}
          <form
            onSubmit={handleHostSubmit}
            className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-6 flex flex-col justify-between gap-6"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg border border-[#E11D48]/30 bg-[#E11D48]/10 text-[#E11D48] flex items-center justify-center shrink-0">
                  <Radio className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    Host a Studio
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5]">
                    Direct scenes, record locally, invite guests, and stream live.
                  </p>
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <div>
                  <label
                    htmlFor="startup-host-title"
                    className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1] mb-1.5"
                  >
                    Show or Room Name
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="startup-host-title"
                      type="text"
                      value={hostTitle}
                      onChange={(e) => setHostTitle(e.target.value)}
                      placeholder="e.g. Cool Watermelon"
                      className="flex-1 min-w-0 px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                    />
                    <button
                      type="button"
                      onClick={() => setHostTitle((cur) => generateFunRoomName(cur))}
                      title="Generate random room name"
                      aria-label="Generate random room name"
                      className="px-3 py-2 rounded-md border border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8] transition-colors cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="startup-host-code"
                    className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1] mb-1.5"
                  >
                    Room Code
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="startup-host-code"
                      type="text"
                      value={hostCode}
                      onChange={(e) => setHostCode(e.target.value.toUpperCase())}
                      className="flex-1 min-w-0 px-3 py-2 text-sm font-mono tabular-nums rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                    />
                    <button
                      type="button"
                      onClick={() => setHostCode(generateFreshRoomCode())}
                      title="Generate new room code"
                      className="px-3 py-2 rounded-md border border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8] transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Start as Host</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* Card 2: Join a Studio */}
          <form
            onSubmit={handleGuestSubmit}
            className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-6 flex flex-col justify-between gap-6"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] flex items-center justify-center shrink-0">
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    Join as a Guest
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5]">
                    Paste any invite link, room code, or QR ticket — network mode auto-detects.
                  </p>
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <div>
                  <label
                    htmlFor="startup-guest-input"
                    className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1] mb-1.5"
                  >
                    Invite Link, Room Code, or Ticket
                  </label>
                  <input
                    id="startup-guest-input"
                    type="text"
                    value={guestInput}
                    onChange={(e) => setGuestInput(e.target.value)}
                    placeholder="e.g. FC-4821 or paste invite link"
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                  />
                  {detectedInvite ? (
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#16A34A] mt-1.5">
                      {detectedInvite.kind === 'lan' ? (
                        <Wifi className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Globe className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">Auto-detected: {detectedInvite.label}</span>
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-1.5">
                      Leave blank if you just want to check your camera and microphone first.
                    </p>
                  )}
                </div>

                {nearbyHosts.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-[#262B34] space-y-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#16A34A]">
                      <Wifi className="w-3.5 h-3.5" />
                      <span>Nearby studios on your Wi-Fi</span>
                    </span>
                    <div className="space-y-1">
                      {nearbyHosts.slice(0, 3).map((peer) => (
                        <button
                          key={peer.peerId}
                          type="button"
                          onClick={() => onSelectLanPeer(peer)}
                          className="w-full px-3 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] hover:border-[#E11D48] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8] truncate">
                              {peer.roomTitle || peer.displayName}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5] truncate">
                              {peer.displayName} · {peer.roomCode}
                            </p>
                          </div>
                          <span className="text-xs font-medium text-[#E11D48] shrink-0">Join</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
            >
              <span>Continue as Guest</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Recent Connections & Studios History */}
        <section className="space-y-3" aria-label="Recent connections">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-400 dark:text-[#6E7787]" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                Recent Connections
              </h2>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="text-xs text-slate-500 dark:text-[#8B95A5] hover:text-[#E11D48] transition-colors cursor-pointer"
              >
                Clear history
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="py-7 px-5 rounded-xl border border-dashed border-slate-200 dark:border-[#262B34] text-center">
              <p className="text-sm font-medium text-slate-800 dark:text-[#F2F4F8]">
                No recent studios yet
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-1">
                Studios you host and rooms you join will appear here for one-click reconnect.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] divide-y divide-slate-100 dark:divide-[#262B34]">
              {history.map((entry) => (
                <div
                  key={entry.id}
                  className="px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-medium text-slate-900 dark:text-[#F2F4F8] truncate">
                        {entry.roomTitle}
                      </span>
                      <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">·</span>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          entry.role === 'host'
                            ? 'text-[#E11D48]'
                            : 'text-slate-600 dark:text-[#A0AAB8]'
                        }`}
                      >
                        {entry.role === 'host' ? 'Host' : 'Guest'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                      <span className="font-mono tabular-nums">{entry.roomCode}</span>
                      {entry.hostName && entry.role === 'guest' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">Hosted by {entry.hostName}</span>
                        </>
                      )}
                      {entry.irohTicket && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Direct ticket saved</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatRelativeTime(entry.lastConnectedAt)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRejoinHistoryEntry(entry)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-slate-900 dark:text-[#F2F4F8] hover:border-[#E11D48] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span>{entry.role === 'host' ? 'Reopen Studio' : 'Rejoin Room'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeEntry(entry.id)}
                      aria-label={`Remove ${entry.roomTitle} from history`}
                      className="p-1.5 text-slate-400 hover:text-[#E11D48] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
