import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Eye,
  EyeOff,
  Headphones,
  UserMinus,
  UserPlus,
  Check,
  X,
  Volume2,
  Monitor,
  VideoOff,
  Users,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  MessageSquare,
  Film,
  Presentation,
  ListChecks,
  Lock,
  VolumeX,
  DoorOpen,
} from 'lucide-react';
import { formatBitrate } from '../core/timebase';
import type {
  DirectorActionPayload,
  DirectorPermissions,
  DirectorStateSnapshot,
  KnockRequest,
  MediaSourceItem,
  PeerNode,
  RoomRosterEntry,
} from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';
import { useDirectorStore } from '../stores/useDirectorStore';
import { useGovernanceStore } from '../stores/useGovernanceStore';
import { AudioMeterBar } from './AudioMeterBar';

type StreamFilter = 'all' | 'guests' | 'local';

interface PeopleDirectorViewProps {
  allSources: MediaSourceItem[];
  peers: PeerNode[];
  knocks: KnockRequest[];
  micMuted: boolean;
  getLocalAudioDb: () => number;
  onToggleLocalMic: () => void;
  onAdmitKnock: (knock: KnockRequest) => void;
  onDeclineKnock: (knock: KnockRequest) => void;
  onDisconnectPeer: (peerId: string) => void;
  onSetPeerManager?: (peerId: string, isManager: boolean) => void;
  onOpenInviteModal: () => void;
  isManagerMode?: boolean;
  isGuestReadOnly?: boolean;
  localPeerId?: string;
  localDisplayName?: string;
  localCameraOff?: boolean;
  roomRoster?: RoomRosterEntry[];
  managerPermissions?: DirectorPermissions;
  remoteDirectorSnapshot?: DirectorStateSnapshot | null;
  onDispatchDirectorAction?: (action: DirectorActionPayload) => void;
}

const DirectorMonitorThumb: React.FC<{
  source: MediaSourceItem;
  isBlanked: boolean;
  onStage: boolean;
}> = ({ source, isBlanked, onStage }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasLiveVideo = Boolean(
    source.stream &&
      !source.cameraOff &&
      source.stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (source.stream) {
      el.srcObject = source.stream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [source.stream, source.cameraOff]);

  const initials =
    source.ownerName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'FC';

  return (
    <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-[#0B0D11] border border-slate-200 dark:border-[#262B34]">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full ${
          source.kind !== 'camera'
            ? 'object-contain bg-[#080A0D]'
            : 'object-cover'
        } ${source.isLocal && source.kind === 'camera' ? 'scale-x-[-1]' : ''} ${
          hasLiveVideo ? (isBlanked ? 'opacity-40' : 'opacity-100') : 'opacity-0'
        } transition-opacity duration-150`}
      />

      {!hasLiveVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#14171D] text-[#F2F4F8]">
          <div className="w-11 h-11 rounded-full border border-[#2C3340] bg-[#1C2027] flex items-center justify-center font-display text-sm font-semibold">
            {source.kind === 'screen' ? (
              <Monitor className="w-4 h-4 text-[#8B95A5]" />
            ) : source.kind === 'chat' ? (
              <MessageSquare className="w-4 h-4 text-[#8B95A5]" />
            ) : source.kind === 'media' ? (
              <Film className="w-4 h-4 text-[#8B95A5]" />
            ) : source.kind === 'slides' ? (
              <Presentation className="w-4 h-4 text-[#8B95A5]" />
            ) : source.kind === 'agenda' ? (
              <ListChecks className="w-4 h-4 text-[#8B95A5]" />
            ) : (
              initials
            )}
          </div>
          <span className="text-[11px] text-[#8B95A5] flex items-center gap-1">
            <VideoOff className="w-3 h-3" />
            {source.kind === 'screen'
              ? 'Screen paused'
              : source.kind === 'chat'
                ? 'Live chat canvas'
                : source.kind === 'media'
                  ? 'Video source idle'
                  : source.kind === 'slides'
                    ? 'Slide deck idle'
                    : source.kind === 'agenda'
                      ? 'Agenda board idle'
                      : 'Camera off'}
          </span>
        </div>
      )}

      {/* Top Scrim Metadata Overlay */}
      <div className="absolute top-0 inset-x-0 p-2.5 bg-gradient-to-b from-black/75 via-black/30 to-transparent flex items-center justify-between gap-2 pointer-events-none">
        <span className="font-mono text-[10px] text-white/90">
          {source.kind === 'screen'
            ? 'SCREEN'
            : source.kind === 'chat'
              ? 'CHAT'
              : source.kind === 'media'
                ? 'VIDEO'
                : source.kind === 'slides'
                  ? 'SLIDES'
                  : source.kind === 'agenda'
                    ? 'AGENDA'
                    : 'CAMERA'}
          {onStage ? ' · ON STAGE' : ' · BACKSTAGE'}
        </span>
        {isBlanked && (
          <span className="px-2 py-0.5 rounded bg-[#D97706] text-[#0E1013] font-mono text-[10px] font-semibold">
            BLANKED IN STUDIO
          </span>
        )}
      </div>
    </div>
  );
};

export const PeopleDirectorView: React.FC<PeopleDirectorViewProps> = ({
  allSources,
  peers,
  knocks,
  micMuted,
  getLocalAudioDb,
  onToggleLocalMic,
  onAdmitKnock,
  onDeclineKnock,
  onDisconnectPeer,
  onSetPeerManager,
  onOpenInviteModal,
  isManagerMode = false,
  isGuestReadOnly = false,
  localPeerId = '',
  localDisplayName = 'You',
  localCameraOff = false,
  roomRoster = [],
  managerPermissions,
  remoteDirectorSnapshot,
  onDispatchDirectorAction,
}) => {
  const [filter, setFilter] = useState<StreamFilter>('all');

  const scenes = useBroadcastStore((s) => s.scenes);
  const activeSceneId = useBroadcastStore((s) => s.activeSceneId);

  const blankedSourceIds = useDirectorStore((s) => s.blankedSourceIds);
  const mutedPeerIds = useDirectorStore((s) => s.mutedPeerIds);
  const peerVolumes = useDirectorStore((s) => s.peerVolumes);
  const soloedPeerIds = useDirectorStore((s) => s.soloedPeerIds);
  const toggleBlankSource = useDirectorStore((s) => s.toggleBlankSource);
  const togglePeerMuted = useDirectorStore((s) => s.togglePeerMuted);
  const setPeerVolume = useDirectorStore((s) => s.setPeerVolume);
  const togglePeerSolo = useDirectorStore((s) => s.togglePeerSolo);
  const clearAllSolo = useDirectorStore((s) => s.clearAllSolo);

  const managerPeerIds = useGovernanceStore((s) => s.managerPeerIds);

  const activeScene = useMemo(
    () => scenes.find((s) => s.id === activeSceneId) || scenes[0],
    [scenes, activeSceneId]
  );

  const peerById = useMemo(() => {
    const map = new Map<string, PeerNode>();
    for (const p of peers) map.set(p.peerId, p);
    return map;
  }, [peers]);

  const soloedNames = useMemo(() => {
    return Object.entries(soloedPeerIds)
      .filter(([, active]) => active)
      .map(([id]) => peerById.get(id)?.displayName || 'Guest');
  }, [soloedPeerIds, peerById]);

  const filteredSources = useMemo(() => {
    if (filter === 'guests') return allSources.filter((s) => !s.isLocal);
    if (filter === 'local') return allSources.filter((s) => s.isLocal);
    return allSources;
  }, [allSources, filter]);

  const guestSourceCount = allSources.filter((s) => !s.isLocal).length;
  const localSourceCount = allSources.filter((s) => s.isLocal).length;

  // --- REGULAR GUEST READ-ONLY PEOPLE ROSTER WITH LOCAL LISTENING VOLUME ---
  if (isGuestReadOnly) {
    const localCameras = allSources.filter((s) => s.isLocal && s.kind === 'camera').length;
    const localScreens = allSources.filter((s) => s.isLocal && s.kind === 'screen').length;

    const effectiveRoster: RoomRosterEntry[] =
      roomRoster.length > 0
        ? roomRoster
        : [
            {
              peerId: localPeerId || 'local',
              displayName: localDisplayName || 'You',
              role: 'guest',
              micMuted,
              cameraOff: localCameraOff,
              cameraCount: localCameras,
              screenCount: localScreens,
            },
            ...peers.map((p) => ({
              peerId: p.peerId,
              displayName: p.displayName,
              role: p.role,
              micMuted: Boolean(p.micMuted),
              cameraOff: Boolean(p.cameraOff),
              cameraCount: p.sources.filter((s) => s.kind === 'camera').length,
              screenCount: p.sources.filter((s) => s.kind === 'screen').length,
              protocol: p.protocol,
            })),
          ];

    const hostPeer = peers.find((p) => p.role === 'host') || peers[0] || null;
    const connectedAudioPeers = peers.filter((p) => p.connectionState === 'connected');

    return (
      <div className="max-w-5xl mx-auto px-6 py-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-[#262B34]">
          <div>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] mb-1">
              Participant Roster · {effectiveRoster.length}{' '}
              {effectiveRoster.length === 1 ? 'Person' : 'People'}
              {hostPeer ? ` · Connected to ${hostPeer.displayName}` : ' · Not connected'}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
              People
            </h1>
          </div>

          {!hostPeer && (
            <button
              type="button"
              onClick={onOpenInviteModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <DoorOpen className="w-3.5 h-3.5" />
              <span>Join a Room</span>
            </button>
          )}
        </div>

        {/* Local Listening Volume Controls (Headphones Only) */}
        {connectedAudioPeers.length > 0 && (
          <section
            aria-label="Local listening volume controls"
            className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                  Local Listening Audio
                </h2>
                <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                  Adjust room audio level in your own headphones. Other participants are never affected.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5]">
                Mix-Minus Return
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-[#262B34]">
              {connectedAudioPeers.map((peer) => {
                const isLocallyMuted = Boolean(mutedPeerIds[peer.peerId]);
                const vol = peerVolumes[peer.peerId] ?? 1;
                const volPct = Math.round(vol * 100);
                return (
                  <div
                    key={peer.peerId}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                        {peer.displayName} ({peer.role === 'host' ? 'Room Audio' : 'Peer'})
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5]">
                        {peer.protocol === 'iroh-live' ? 'Iroh QUIC' : 'WebRTC'}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 sm:w-72 shrink-0">
                      <button
                        type="button"
                        onClick={() => togglePeerMuted(peer.peerId)}
                        title={
                          isLocallyMuted
                            ? `Unmute ${peer.displayName} locally`
                            : `Mute ${peer.displayName} in your headphones`
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                          isLocallyMuted
                            ? 'border-[#E11D48] bg-[#E11D48] text-white'
                            : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-800 dark:text-[#F2F4F8]'
                        }`}
                      >
                        {isLocallyMuted ? (
                          <VolumeX className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        <span>{isLocallyMuted ? 'Muted' : 'Audio'}</span>
                      </button>

                      <input
                        type="range"
                        min={0}
                        max={200}
                        step={5}
                        value={volPct}
                        aria-label={`Local listening volume for ${peer.displayName}`}
                        onChange={(e) => setPeerVolume(peer.peerId, Number(e.target.value) / 100)}
                        className="flex-1 h-1.5 accent-[#E11D48] cursor-pointer"
                      />

                      <span className="w-11 text-right text-xs font-mono tabular-nums text-slate-600 dark:text-[#94A3B8]">
                        {isLocallyMuted ? '0%' : `${volPct}%`}
                      </span>

                      {volPct !== 100 && (
                        <button
                          type="button"
                          onClick={() => setPeerVolume(peer.peerId, 1)}
                          title="Reset volume to 100%"
                          aria-label="Reset local volume to 100%"
                          className="text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Read-Only Session Roster */}
        <section aria-label="Session participants" className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
            In This Call ({effectiveRoster.length})
          </h2>

          <div className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] divide-y divide-slate-100 dark:divide-[#262B34] overflow-hidden">
            {effectiveRoster.map((person) => {
              const isMe = person.peerId === localPeerId || person.peerId === 'local';
              const initials =
                person.displayName
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((w) => w[0]?.toUpperCase() || '')
                  .join('') || '?';
              const roleText =
                person.role === 'host'
                  ? 'Host'
                  : person.isManager
                    ? 'Manager'
                    : 'Guest';
              const isMutedNow = isMe ? micMuted : person.micMuted;
              const isCamOffNow = isMe ? localCameraOff : person.cameraOff;

              return (
                <div
                  key={person.peerId}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full border border-slate-200 dark:border-[#2C3340] bg-slate-100 dark:bg-[#1C212A] flex items-center justify-center font-display text-xs font-bold text-slate-800 dark:text-[#F2F4F8] shrink-0 select-none">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                          {person.displayName}
                          {isMe ? ' (You)' : ''}
                        </span>
                        <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`text-xs font-medium shrink-0 ${
                            person.role === 'host'
                              ? 'text-[#E11D48]'
                              : person.isManager
                                ? 'text-[#16A34A]'
                                : 'text-slate-500 dark:text-[#8B95A5]'
                          }`}
                        >
                          {roleText}
                        </span>
                      </div>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] truncate mt-0.5">
                        {isCamOffNow ? 'Camera off' : `${Math.max(1, person.cameraCount)} Camera`}
                        {person.screenCount > 0 ? ` · ${person.screenCount} Screen` : ''}
                        {person.protocol
                          ? ` · ${person.protocol === 'iroh-live' ? 'Iroh QUIC' : 'WebRTC'}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {isMe ? (
                      <>
                        <div className="w-24 hidden sm:block">
                          <AudioMeterBar getLevelDb={getLocalAudioDb} muted={micMuted} compact />
                        </div>
                        <button
                          type="button"
                          onClick={onToggleLocalMic}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap cursor-pointer ${
                            micMuted
                              ? 'border-[#E11D48] bg-[#E11D48] text-white'
                              : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-800 dark:text-[#F2F4F8]'
                          }`}
                        >
                          {micMuted ? (
                            <MicOff className="w-3.5 h-3.5" />
                          ) : (
                            <Mic className="w-3.5 h-3.5" />
                          )}
                          <span>{micMuted ? 'Muted' : 'Mic On'}</span>
                        </button>
                      </>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          isMutedNow
                            ? 'text-[#E11D48]'
                            : 'text-slate-500 dark:text-[#8B95A5]'
                        }`}
                      >
                        {isMutedNow ? (
                          <MicOff className="w-3.5 h-3.5" />
                        ) : (
                          <Mic className="w-3.5 h-3.5 text-[#16A34A]" />
                        )}
                        <span>{isMutedNow ? 'Muted' : 'Mic On'}</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // --- MANAGER CO-DIRECTOR PEOPLE VIEW (Driven by Host's Authoritative Snapshot) ---
  if (isManagerMode) {
    const remoteSources = remoteDirectorSnapshot?.sources ?? [];
    const remoteKnocks = remoteDirectorSnapshot?.knocks ?? [];
    const remoteMuted = remoteDirectorSnapshot?.mutedPeerIds ?? {};
    const remoteBlanked = remoteDirectorSnapshot?.blankedSourceIds ?? {};
    const remoteVolumes = remoteDirectorSnapshot?.peerVolumes ?? {};
    const remoteManagers = new Set(
      Object.entries(remoteDirectorSnapshot?.managerPeerIds ?? {})
        .filter(([, active]) => active)
        .map(([peerId]) => peerId)
    );
    const remoteActiveScene = remoteDirectorSnapshot?.scenes.find(
      (s) => s.id === remoteDirectorSnapshot.activeSceneId
    );
    const canPeople = Boolean(managerPermissions?.people);
    const canLifecycle = Boolean(managerPermissions?.lifecycle);

    return (
      <div className="max-w-[1360px] mx-auto px-6 py-7 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-[#262B34]">
          <div>
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] mb-1">
              Co-Director Console · {remoteSources.length} Studio Stream
              {remoteSources.length === 1 ? '' : 's'}
              {remoteKnocks.length > 0 ? ` · ${remoteKnocks.length} Waiting` : ''}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
              People &amp; Streams
            </h1>
          </div>
          {!canPeople && (
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-600 dark:text-amber-300">
              <Lock className="w-3.5 h-3.5" />
              <span>People controls paused by Host</span>
            </div>
          )}
        </div>

        {/* Waiting Room Queue (Synced from Host) */}
        {remoteKnocks.length > 0 && (
          <section aria-label="Waiting room admission queue" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                Waiting Room ({remoteKnocks.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-[#8B95A5]">
                Admit or decline guests requesting to join the Host studio
              </span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-[#262B34] rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] overflow-hidden">
              {remoteKnocks.map((knock) => (
                <div
                  key={knock.peerId}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                      {knock.displayName}
                    </p>
                    <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] mt-0.5">
                      {knock.sourceSummary} · Room {knock.roomCode}
                      {knock.requestedManager ? ' · Manager Invite' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!canPeople}
                      onClick={() =>
                        onDispatchDirectorAction?.({ kind: 'people:admit_knock', peerId: knock.peerId })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Admit
                    </button>
                    <button
                      type="button"
                      disabled={!canPeople}
                      onClick={() =>
                        onDispatchDirectorAction?.({ kind: 'people:decline_knock', peerId: knock.peerId })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2C3340] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1F242D] transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Remote Roster Cards */}
        {remoteSources.length === 0 ? (
          <div className="py-12 px-6 rounded-xl border border-dashed border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-center text-xs text-slate-500 dark:text-[#8B95A5]">
            Waiting for Host studio state snapshot...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {remoteSources.map((src) => {
              const isHostOwned = src.ownerRole === 'host';
              const isMgr = remoteManagers.has(src.ownerPeerId);
              const isMuted = Boolean(remoteMuted[src.ownerPeerId] ?? src.muted);
              const isBlanked = Boolean(remoteBlanked[src.sourceId] ?? src.videoBlanked);
              const vol = remoteVolumes[src.ownerPeerId] ?? 1;
              const volPct = Math.round(vol * 100);
              const onStage = Boolean(
                remoteActiveScene &&
                  !remoteActiveScene.isSlate &&
                  remoteActiveScene.pinnedSourceIds.includes(src.sourceId)
              );

              return (
                <article
                  key={src.sourceId}
                  className="p-4 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] flex flex-col gap-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                        {src.ownerName}
                      </h3>
                      <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] truncate mt-0.5">
                        {src.kind.toUpperCase()} · {src.label} · {onStage ? 'ON STAGE' : 'BACKSTAGE'}
                      </p>
                    </div>
                    <span className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] shrink-0">
                      {isHostOwned ? 'Host' : isMgr ? 'Manager' : 'Guest'}
                    </span>
                  </div>

                  {!isHostOwned && src.kind !== 'chat' && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-[#94A3B8]">
                        <span className="flex items-center gap-1.5">
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Audio Gain</span>
                        </span>
                        <span className={isMuted ? 'text-[#E11D48] font-semibold' : ''}>
                          {isMuted ? 'MUTED' : `${volPct}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        disabled={!canPeople}
                        min={0}
                        max={200}
                        step={5}
                        value={volPct}
                        aria-label={`Volume for ${src.ownerName}`}
                        onChange={(e) =>
                          onDispatchDirectorAction?.({
                            kind: 'people:set_volume',
                            peerId: src.ownerPeerId,
                            volume: Number(e.target.value) / 100,
                          })
                        }
                        className="w-full h-1.5 accent-[#E11D48] cursor-pointer disabled:opacity-40"
                      />
                    </div>
                  )}

                  <div className="pt-2.5 border-t border-slate-100 dark:border-[#262B34] flex flex-wrap items-center gap-2">
                    {!isHostOwned && src.kind !== 'chat' && (
                      <button
                        type="button"
                        disabled={!canPeople}
                        onClick={() =>
                          onDispatchDirectorAction?.({
                            kind: 'people:set_mute',
                            peerId: src.ownerPeerId,
                            muted: !isMuted,
                          })
                        }
                        className={`flex-1 min-w-[76px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                          isMuted
                            ? 'border-[#E11D48] bg-[#E11D48] text-white hover:bg-[#BE123C]'
                            : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-800 dark:text-[#F2F4F8]'
                        }`}
                      >
                        {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        <span>{isMuted ? 'Muted' : 'Mute'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!canPeople}
                      onClick={() =>
                        onDispatchDirectorAction?.({
                          kind: 'people:set_blank',
                          sourceId: src.sourceId,
                          blanked: !isBlanked,
                        })
                      }
                      className={`flex-1 min-w-[82px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                        isBlanked
                          ? 'border-[#D97706] bg-[#D97706] text-white hover:bg-[#B45309]'
                          : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-800 dark:text-[#F2F4F8]'
                      }`}
                    >
                      {isBlanked ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{isBlanked ? 'Blanked' : 'Hide'}</span>
                    </button>

                    {!isHostOwned && src.kind !== 'chat' && (
                      <button
                        type="button"
                        disabled={!canLifecycle}
                        onClick={() =>
                          onDispatchDirectorAction?.({
                            kind: 'people:disconnect',
                            peerId: src.ownerPeerId,
                          })
                        }
                        title={
                          canLifecycle
                            ? `Disconnect ${src.ownerName}`
                            : 'Host has locked disconnecting peers for Managers'
                        }
                        className="inline-flex items-center justify-center p-2 rounded-md border border-slate-200 dark:border-[#2C3340] text-slate-500 hover:text-[#E11D48] hover:border-[#E11D48]/50 hover:bg-[#E11D48]/10 transition-colors shrink-0 disabled:opacity-35 cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // --- HOST DIRECTOR PEOPLE VIEW ---
  return (
    <div className="max-w-[1360px] mx-auto px-6 py-7 space-y-6">
      {/* Header & Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-[#262B34]">
        <div>
          <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] mb-1">
            Director Console · {allSources.length} Active Stream{allSources.length === 1 ? '' : 's'}{' '}
            · {peers.length} Guest{peers.length === 1 ? '' : 's'} Connected
            {(() => {
              const mgrCount = Object.values(managerPeerIds).filter(Boolean).length;
              return mgrCount > 0 ? ` · ${mgrCount} Manager${mgrCount === 1 ? '' : 's'}` : '';
            })()}
            {knocks.length > 0 ? ` · ${knocks.length} Waiting` : ''}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
            People &amp; Streams
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented Filter */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#14171C] border border-slate-200 dark:border-[#262B34]">
            {(
              [
                { id: 'all', label: `All (${allSources.length})` },
                { id: 'guests', label: `Guests (${guestSourceCount})` },
                { id: 'local', label: `My Sources (${localSourceCount})` },
              ] as Array<{ id: StreamFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                  filter === opt.id
                    ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                    : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenInviteModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite Peer</span>
          </button>
        </div>
      </div>

      {/* Host Solo Headphone Monitoring Banner */}
      {soloedNames.length > 0 && (
        <div className="px-4 py-3 rounded-lg border border-[#D97706]/50 bg-[#D97706]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <Headphones className="w-4 h-4 text-[#D97706] shrink-0" />
            <span>
              <strong>Solo monitoring active:</strong> Listening only to{' '}
              <strong>{soloedNames.join(', ')}</strong> in your headphones. Live Program Master and
              guest Mix-Minus feeds remain unaffected.
            </span>
          </div>
          <button
            type="button"
            onClick={clearAllSolo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Clear Solo
          </button>
        </div>
      )}

      {/* Waiting Room Admission Queue */}
      {knocks.length > 0 && (
        <section aria-label="Waiting room admission queue" className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
              Waiting Room ({knocks.length})
            </h2>
            <span className="text-xs text-slate-500 dark:text-[#8B95A5]">
              Approve guests before their audio or video joins the studio
            </span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-[#262B34] rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] overflow-hidden">
            {knocks.map((knock) => (
              <div
                key={knock.peerId}
                className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                    {knock.displayName}
                  </p>
                  <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] mt-0.5">
                    {knock.sourceSummary} · Room {knock.roomCode}
                    {knock.requestedManager ? ' · Requesting Manager Role' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAdmitKnock(knock)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {knock.requestedManager ? 'Admit Manager' : 'Admit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeclineKnock(knock)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2C3340] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1F242D] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Director Per-Stream Control Grid */}
      {filteredSources.length === 0 ? (
        <div className="py-16 px-6 rounded-xl border border-dashed border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-center space-y-3">
          <div className="w-11 h-11 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#1C2027] flex items-center justify-center mx-auto text-slate-500 dark:text-[#8B95A5]">
            <Users className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
              {filter === 'guests' ? 'No guests connected yet' : 'No active video streams'}
            </p>
            <p className="text-xs text-slate-500 dark:text-[#8B95A5] leading-relaxed">
              Share your Guest or Manager invite link to bring remote speakers and co-directors into
              the studio.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenInviteModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Invite Peer
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredSources.map((src) => {
            const peer = !src.isLocal ? peerById.get(src.ownerPeerId) || null : null;
            const isManager = !src.isLocal && Boolean(managerPeerIds[src.ownerPeerId]);
            const isBlanked = Boolean(blankedSourceIds[src.sourceId]);
            const isHostMuted = src.isLocal
              ? micMuted
              : Boolean(mutedPeerIds[src.ownerPeerId]);
            const isGuestSelfMuted = Boolean(!src.isLocal && peer?.micMuted);
            const isSoloed = Boolean(!src.isLocal && soloedPeerIds[src.ownerPeerId]);
            const volume = src.isLocal ? 1 : (peerVolumes[src.ownerPeerId] ?? 1);
            const volumePct = Math.round(volume * 100);
            const onStage = Boolean(
              activeScene &&
                !activeScene.isSlate &&
                activeScene.pinnedSourceIds.includes(src.sourceId)
            );

            return (
              <article
                key={src.sourceId}
                className="p-4 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] flex flex-col gap-3.5"
              >
                <DirectorMonitorThumb source={src} isBlanked={isBlanked} onStage={onStage} />

                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                      {src.kind === 'chat' ||
                      src.kind === 'media' ||
                      src.kind === 'slides' ||
                      src.kind === 'agenda'
                        ? src.label
                        : src.ownerName}
                    </h3>
                    <span
                      className={`text-xs font-mono shrink-0 ${
                        isManager ? 'text-[#16A34A] font-semibold' : 'text-slate-500 dark:text-[#8B95A5]'
                      }`}
                    >
                      {src.kind === 'chat'
                        ? 'Live Chat'
                        : src.kind === 'media'
                          ? 'Video Clip'
                          : src.kind === 'slides'
                            ? 'Slide Deck'
                            : src.kind === 'agenda'
                              ? 'Agenda'
                              : src.isLocal
                                ? 'Host (You)'
                                : isManager
                                  ? 'Manager'
                                  : 'Guest'}
                    </span>
                  </div>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] truncate">
                    {src.label}
                    {peer
                      ? ` · ${peer.protocol === 'iroh-live' ? 'Iroh QUIC' : 'WebRTC'}${
                          peer.sync.throughputBps > 0
                            ? ` · ${formatBitrate(peer.sync.throughputBps)}`
                            : ''
                        }`
                      : src.kind === 'chat' ||
                          src.kind === 'media' ||
                          src.kind === 'slides' ||
                          src.kind === 'agenda'
                        ? ' · Virtual Studio Source'
                        : ' · Local Hardware'}
                    {isGuestSelfMuted ? ' · Self-Muted' : ''}
                  </p>
                </div>

                {src.isLocal && src.kind === 'camera' && (
                  <AudioMeterBar getLevelDb={getLocalAudioDb} muted={micMuted} compact />
                )}

                {!src.isLocal && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-[#94A3B8]">
                      <span className="flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Audio Gain</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className={isHostMuted ? 'text-[#E11D48] font-semibold' : ''}>
                          {isHostMuted ? 'MUTED' : `${volumePct}%`}
                        </span>
                        {volumePct !== 100 && (
                          <button
                            type="button"
                            onClick={() => setPeerVolume(src.ownerPeerId, 1)}
                            title="Reset volume to 100%"
                            className="text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      step={5}
                      value={volumePct}
                      aria-label={`Volume for ${src.ownerName}`}
                      onChange={(e) => setPeerVolume(src.ownerPeerId, Number(e.target.value) / 100)}
                      className="w-full h-1.5 accent-[#E11D48] cursor-pointer"
                    />
                  </div>
                )}

                <div className="pt-2.5 border-t border-slate-100 dark:border-[#262B34] flex flex-wrap items-center gap-2">
                  {src.kind !== 'chat' && (
                    <button
                      type="button"
                      onClick={() =>
                        src.isLocal ? onToggleLocalMic() : togglePeerMuted(src.ownerPeerId)
                      }
                      title={isHostMuted ? 'Unmute audio' : 'Mute audio in Studio & Broadcast'}
                      className={`flex-1 min-w-[76px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        isHostMuted
                          ? 'border-[#E11D48] bg-[#E11D48] text-white hover:bg-[#BE123C]'
                          : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
                      }`}
                    >
                      {isHostMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{isHostMuted ? 'Muted' : 'Mute'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => toggleBlankSource(src.sourceId)}
                    title="Makes this stream blank in Studio without removing or shifting its layout slot"
                    className={`flex-1 min-w-[82px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      isBlanked
                        ? 'border-[#D97706] bg-[#D97706] text-white hover:bg-[#B45309]'
                        : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
                    }`}
                  >
                    {isBlanked ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{isBlanked ? 'Blanked' : 'Hide'}</span>
                  </button>

                  {!src.isLocal && (
                    <button
                      type="button"
                      onClick={() => togglePeerSolo(src.ownerPeerId)}
                      title="Solo in Host headphones only (does not mute live broadcast)"
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        isSoloed
                          ? 'border-[#D97706] bg-[#D97706]/15 text-[#D97706]'
                          : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#252B35]'
                      }`}
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      <span>Solo</span>
                    </button>
                  )}

                  {!src.isLocal && onSetPeerManager && (
                    <button
                      type="button"
                      onClick={() => onSetPeerManager(src.ownerPeerId, !isManager)}
                      title={
                        isManager
                          ? `Revoke Manager Co-Director role from ${src.ownerName}`
                          : `Promote ${src.ownerName} to Manager Co-Director`
                      }
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        isManager
                          ? 'border-[#16A34A]/60 bg-[#16A34A]/15 text-[#16A34A] hover:bg-[#16A34A]/20'
                          : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-700 dark:text-[#CBD5E1] hover:border-[#16A34A]/50'
                      }`}
                    >
                      {isManager ? (
                        <ShieldOff className="w-3.5 h-3.5" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      <span>{isManager ? 'Revoke Mgr' : 'Make Mgr'}</span>
                    </button>
                  )}

                  {!src.isLocal && (
                    <button
                      type="button"
                      onClick={() => onDisconnectPeer(src.ownerPeerId)}
                      title={`Disconnect ${src.ownerName}`}
                      aria-label={`Disconnect ${src.ownerName}`}
                      className="inline-flex items-center justify-center p-2 rounded-md border border-slate-200 dark:border-[#2C3340] text-slate-500 hover:text-[#E11D48] hover:border-[#E11D48]/50 hover:bg-[#E11D48]/10 transition-colors shrink-0 cursor-pointer"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
