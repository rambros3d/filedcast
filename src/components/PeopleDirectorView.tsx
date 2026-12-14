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
} from 'lucide-react';
import { formatBitrate } from '../core/timebase';
import type { KnockRequest, MediaSourceItem, PeerNode } from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';
import { useDirectorStore } from '../stores/useDirectorStore';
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
  onOpenInviteModal: () => void;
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
          source.kind === 'screen' ? 'object-contain bg-[#080A0D]' : 'object-cover'
        } ${source.isLocal && source.kind === 'camera' ? 'scale-x-[-1]' : ''} ${
          hasLiveVideo ? (isBlanked ? 'opacity-40' : 'opacity-100') : 'opacity-0'
        } transition-opacity duration-150`}
      />

      {!hasLiveVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#14171D] text-[#F2F4F8]">
          <div className="w-11 h-11 rounded-full border border-[#2C3340] bg-[#1C2027] flex items-center justify-center font-display text-sm font-semibold">
            {source.kind === 'screen' ? <Monitor className="w-4 h-4 text-[#8B95A5]" /> : initials}
          </div>
          <span className="text-[11px] text-[#8B95A5] flex items-center gap-1">
            <VideoOff className="w-3 h-3" />
            {source.kind === 'screen' ? 'Screen paused' : 'Camera off'}
          </span>
        </div>
      )}

      {/* Top Scrim Metadata Overlay */}
      <div className="absolute top-0 inset-x-0 p-2.5 bg-gradient-to-b from-black/75 via-black/30 to-transparent flex items-center justify-between gap-2 pointer-events-none">
        <span className="font-mono text-[10px] text-white/90">
          {source.kind === 'screen' ? 'SCREEN' : 'CAMERA'}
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
  onOpenInviteModal,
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

  return (
    <div className="max-w-[1360px] mx-auto px-6 py-7 space-y-6">
      {/* Header & Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-[#262B34]">
        <div>
          <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] mb-1">
            Director Console · {allSources.length} Active Stream{allSources.length === 1 ? '' : 's'}{' '}
            · {peers.length} Guest{peers.length === 1 ? '' : 's'} Connected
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
            <span>Invite Guest</span>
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
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAdmitKnock(knock)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Admit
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

      {/* Director Per-Stream Control Grid (VDO.Ninja-Style) */}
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
              Share your invite link or Iroh ticket to bring remote speakers into the studio. Every
              guest camera and screen share appears here with individual mute, blanking, volume, and
              solo controls.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenInviteModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Invite Guest
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredSources.map((src) => {
            const peer = !src.isLocal ? peerById.get(src.ownerPeerId) || null : null;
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
                {/* Live Monitor Preview (stays visible to Host even when Blanked in Studio) */}
                <DirectorMonitorThumb source={src} isBlanked={isBlanked} onStage={onStage} />

                {/* Clean Unboxed Stream Metadata */}
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                      {src.ownerName}
                    </h3>
                    <span className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] shrink-0">
                      {src.isLocal ? 'Host (You)' : 'Guest'}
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
                      : ' · Local Hardware'}
                    {isGuestSelfMuted ? ' · Self-Muted' : ''}
                  </p>
                </div>

                {/* Live Mic Meter for Host's own primary camera */}
                {src.isLocal && src.kind === 'camera' && (
                  <AudioMeterBar getLevelDb={getLocalAudioDb} muted={micMuted} compact />
                )}

                {/* Per-Stream Volume Gain Slider (0% - 200%, Remote Guests) */}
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

                {/* VDO.Ninja-Style Direct Action Row */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-[#262B34] flex flex-wrap items-center gap-2">
                  {/* Mute Audio */}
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

                  {/* Hide / Blank Video in Studio (Non-Reflowing) */}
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

                  {/* Solo Headphone Monitoring (Remote Guests) */}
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

                  {/* Disconnect Remote Guest */}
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
