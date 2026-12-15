import React, { useMemo, useState } from 'react';
import {
  DoorOpen,
  HardDrive,
  LayoutGrid,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  PhoneOff,
  Pin,
  PinOff,
  Radio,
  Send,
  Sparkles,
  UserPlus,
  Video,
  VideoOff,
  Wifi,
  X,
} from 'lucide-react';
import { formatBytes, formatTimecodeUs } from '../core/timebase';
import type {
  ChatMessage,
  KnockRequest,
  LanAnnouncement,
  MediaSourceItem,
  PeerNode,
  PeerRole,
  RecordingState,
  RoomCallMode,
} from '../core/types';
import { AudioMeterBar } from './AudioMeterBar';
import { EffectsPanel } from './EffectsPanel';
import { KnockBanner } from './KnockBanner';
import { VideoTile } from './VideoTile';

type CallsDrawerTab = 'chat' | 'effects' | null;

interface CallTileItem {
  id: string;
  name: string;
  roleLabel: string;
  subtitle: string;
  stream: MediaStream | null;
  isLocal: boolean;
  isScreen: boolean;
  micMuted: boolean;
  cameraOff: boolean;
  recording: boolean;
  connectionLabel?: string;
  avatarUrl?: string | null;
  getAudioLevelDb?: () => number;
}

interface CallsViewProps {
  role: PeerRole;
  displayName: string;
  localAvatarUrl: string | null;
  roomTitle: string;
  roomCode: string;
  callMode: RoomCallMode;
  onChangeCallMode?: (mode: RoomCallMode) => void;
  allSources: MediaSourceItem[];
  localSources: MediaSourceItem[];
  peers: PeerNode[];
  lanPeers: LanAnnouncement[];
  knocks: KnockRequest[];
  onAdmitKnock?: (knock: KnockRequest) => void;
  onDeclineKnock?: (knock: KnockRequest) => void;
  micMuted: boolean;
  cameraOff: boolean;
  recordingState: RecordingState;
  countdownSeconds: number;
  elapsedUs: number;
  localChunksSaved: number;
  localBytesSaved: number;
  isLiveRtmp: boolean;
  chatMessages: ChatMessage[];
  getLocalAudioDb: () => number;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onAddScreenShare: () => void;
  onRemoveLocalSource: (sourceId: string) => void;
  onSendChat: (text: string) => void;
  onJoinLanPeer: (peer: LanAnnouncement) => Promise<void>;
  onOpenConnectModal: () => void;
  onLeaveCall: () => void;
  onOpenStudio?: () => void;
}

function getGridClassForCount(count: number): string {
  if (count <= 1) return 'grid-cols-1 max-w-[1060px] mx-auto w-full';
  if (count === 2) return 'grid-cols-1 md:grid-cols-2 max-w-[1360px] mx-auto w-full';
  if (count <= 4) return 'grid-cols-1 sm:grid-cols-2 max-w-[1360px] mx-auto w-full';
  if (count <= 6) return 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 w-full';
  return 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4 w-full';
}

export const CallsView: React.FC<CallsViewProps> = ({
  role,
  displayName,
  localAvatarUrl,
  roomTitle,
  roomCode,
  callMode,
  onChangeCallMode,
  allSources,
  localSources,
  peers,
  lanPeers,
  knocks,
  onAdmitKnock,
  onDeclineKnock,
  micMuted,
  cameraOff,
  recordingState,
  countdownSeconds,
  elapsedUs,
  localChunksSaved,
  localBytesSaved,
  isLiveRtmp,
  chatMessages,
  getLocalAudioDb,
  onToggleMic,
  onToggleCamera,
  onAddScreenShare,
  onRemoveLocalSource,
  onSendChat,
  onJoinLanPeer,
  onOpenConnectModal,
  onLeaveCall,
  onOpenStudio,
}) => {
  const [drawerTab, setDrawerTab] = useState<CallsDrawerTab>(null);
  const [pinnedTileId, setPinnedTileId] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState('');

  const isHost = role === 'host';
  const isRecording = recordingState === 'recording';
  const isCountdown = recordingState === 'countdown';
  const isStreamingOnly = callMode === 'streaming';

  const hostPeer = useMemo(
    () => peers.find((p) => p.role === 'host') || peers[0] || null,
    [peers]
  );

  const localCameras = useMemo(
    () => localSources.filter((s) => s.kind === 'camera'),
    [localSources]
  );

  const activeScreenShare = useMemo(
    () => localSources.find((s) => s.kind === 'screen') || null,
    [localSources]
  );

  const nearbyHosts = useMemo(() => lanPeers.filter((p) => p.role === 'host'), [lanPeers]);

  const peerById = useMemo(() => {
    const map = new Map<string, PeerNode>();
    for (const p of peers) map.set(p.peerId, p);
    return map;
  }, [peers]);

  // Build Google Meet–style participant tiles (strictly people's cameras & screens — never Studio custom sources)
  const tiles = useMemo<CallTileItem[]>(() => {
    const list: CallTileItem[] = [];

    if (isHost) {
      const peopleSources = allSources.filter(
        (s) => s.kind === 'camera' || s.kind === 'screen'
      );

      for (const src of peopleSources) {
        const peer = !src.isLocal ? peerById.get(src.ownerPeerId) : null;
        const isPrimaryLocalCam = src.isLocal && src.sourceId === 'local-cam-1';
        list.push({
          id: src.sourceId,
          name: src.isLocal ? displayName || 'You' : src.ownerName,
          roleLabel:
            src.kind === 'screen'
              ? src.isLocal
                ? 'Your Screen'
                : 'Shared Screen'
              : src.isLocal
                ? 'Host (You)'
                : 'Guest',
          subtitle: src.isLocal
            ? src.label
            : `${src.label}${peer ? ` · ${peer.protocol === 'iroh-live' ? 'Iroh QUIC' : 'WebRTC'}` : ''}`,
          stream: src.stream,
          isLocal: src.isLocal,
          isScreen: src.kind === 'screen',
          micMuted: src.isLocal ? micMuted : Boolean(src.muted || peer?.micMuted),
          cameraOff: isPrimaryLocalCam ? cameraOff : Boolean(src.cameraOff),
          recording: isRecording,
          connectionLabel: peer?.connectionState === 'connected' ? 'Connected' : undefined,
          avatarUrl: src.isLocal ? localAvatarUrl : null,
          getAudioLevelDb: src.isLocal && src.kind === 'camera' ? getLocalAudioDb : undefined,
        });
      }

      if (list.length === 0) {
        list.push({
          id: 'local-placeholder',
          name: displayName || 'You',
          roleLabel: 'Host (You)',
          subtitle: 'Camera not started',
          stream: null,
          isLocal: true,
          isScreen: false,
          micMuted,
          cameraOff: true,
          recording: isRecording,
          avatarUrl: localAvatarUrl,
          getAudioLevelDb: getLocalAudioDb,
        });
      }
      return list;
    }

    // Guest view:
    // - In Streaming-Only mode (Host-controlled bandwidth saver): show ONLY Guest's own camera & local sources
    // - In Meeting View mode: show Host/Room video feed tile + Guest's own camera & local sources
    if (!isStreamingOnly && hostPeer) {
      const hostStream =
        hostPeer.programReturnStream || hostPeer.sources[0]?.stream || null;
      list.push({
        id: `remote-host-${hostPeer.peerId}`,
        name: hostPeer.displayName || 'Studio Host',
        roleLabel: 'Host',
        subtitle:
          hostPeer.protocol === 'iroh-live'
            ? 'Room Feed · Iroh QUIC'
            : 'Room Feed · WebRTC',
        stream: hostStream,
        isLocal: false,
        isScreen: false,
        micMuted: Boolean(hostPeer.micMuted),
        cameraOff: !hostStream || hostStream.getVideoTracks().length === 0,
        recording: isRecording,
        connectionLabel: hostPeer.connectionState === 'connected' ? 'Connected' : undefined,
      });
    }

    const localPeopleSources = localSources.filter(
      (s) => s.kind === 'camera' || s.kind === 'screen'
    );
    for (const src of localPeopleSources) {
      const isPrimaryCam = src.sourceId === 'local-cam-1';
      list.push({
        id: src.sourceId,
        name: displayName || 'You',
        roleLabel: src.kind === 'screen' ? 'Your Screen' : 'You',
        subtitle: src.label,
        stream: src.stream,
        isLocal: true,
        isScreen: src.kind === 'screen',
        micMuted,
        cameraOff: isPrimaryCam ? cameraOff : Boolean(src.cameraOff),
        recording: isRecording,
        avatarUrl: localAvatarUrl,
        getAudioLevelDb: src.kind === 'camera' ? getLocalAudioDb : undefined,
      });
    }

    if (list.length === 0) {
      list.push({
        id: 'local-guest-placeholder',
        name: displayName || 'You',
        roleLabel: 'You',
        subtitle: 'Camera not started',
        stream: null,
        isLocal: true,
        isScreen: false,
        micMuted,
        cameraOff: true,
        recording: isRecording,
        avatarUrl: localAvatarUrl,
        getAudioLevelDb: getLocalAudioDb,
      });
    }

    return list;
  }, [
    isHost,
    allSources,
    peerById,
    displayName,
    micMuted,
    cameraOff,
    isRecording,
    localAvatarUrl,
    getLocalAudioDb,
    isStreamingOnly,
    hostPeer,
    localSources,
  ]);

  const effectivePinnedId = useMemo(
    () => (pinnedTileId && tiles.some((t) => t.id === pinnedTileId) ? pinnedTileId : null),
    [pinnedTileId, tiles]
  );

  const pinnedTile = effectivePinnedId
    ? tiles.find((t) => t.id === effectivePinnedId) || null
    : null;
  const unpinnedTiles = effectivePinnedId
    ? tiles.filter((t) => t.id !== effectivePinnedId)
    : tiles;

  const participantCount = peers.length + 1;

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatInput.trim());
    setChatInput('');
  };

  const renderTileCard = (tile: CallTileItem, featured = false) => {
    const isPinned = effectivePinnedId === tile.id;
    const canPin = tiles.length > 1;
    return (
      <div
        key={tile.id}
        className={`group relative w-full ${
          featured ? 'h-full min-h-[320px]' : 'aspect-video'
        }`}
      >
        <VideoTile
          name={tile.name}
          roleLabel={tile.roleLabel}
          subtitle={tile.subtitle}
          stream={tile.stream}
          isLocal={tile.isLocal}
          isScreen={tile.isScreen}
          micMuted={tile.micMuted}
          cameraOff={tile.cameraOff}
          recording={tile.recording}
          connectionLabel={tile.connectionLabel}
          avatarUrl={tile.avatarUrl}
          getAudioLevelDb={tile.getAudioLevelDb}
          featured={featured}
          mutePlayback
        />

        {canPin && (
          <button
            type="button"
            onClick={() => setPinnedTileId((cur) => (cur === tile.id ? null : tile.id))}
            title={isPinned ? 'Unpin tile' : `Pin ${tile.name}`}
            aria-label={isPinned ? `Unpin ${tile.name}` : `Pin ${tile.name}`}
            className={`absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-opacity cursor-pointer ${
              isPinned
                ? 'border-[#E11D48] bg-[#E11D48] text-white opacity-100'
                : 'border-white/20 bg-black/70 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
            }`}
          >
            {isPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
            <span>{isPinned ? 'Unpin' : 'Pin'}</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-[calc(100vh-52px)] md:h-screen overflow-hidden bg-[#F7F8FA] dark:bg-[#0E1013]">
      {/* Host Knock-to-Enter Banner */}
      {isHost && onAdmitKnock && onDeclineKnock && (
        <KnockBanner knocks={knocks} onAdmit={onAdmitKnock} onDecline={onDeclineKnock} />
      )}

      {/* Clean Calls Header */}
      <div className="px-5 py-2.5 border-b border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 text-xs min-w-0">
          <span className="font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
            {roomTitle || 'Fieldcast Call'}
          </span>
          <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">
            ·
          </span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] whitespace-nowrap">
            {roomCode}
          </span>
          <span className="text-slate-300 dark:text-[#394150] hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="text-slate-500 dark:text-[#8B95A5] hidden sm:inline whitespace-nowrap tabular-nums">
            {participantCount} {participantCount === 1 ? 'person' : 'people'}
          </span>
          {isLiveRtmp && (
            <>
              <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono font-semibold text-[#E11D48] whitespace-nowrap">
                LIVE
              </span>
            </>
          )}
          {isCountdown && (
            <>
              <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono font-semibold text-[#D97706] tabular-nums whitespace-nowrap">
                REC in {countdownSeconds}s
              </span>
            </>
          )}
          {isRecording && (
            <>
              <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#E11D48] tabular-nums whitespace-nowrap">
                <HardDrive className="w-3.5 h-3.5" />
                <span>{formatTimecodeUs(elapsedUs)}</span>
                <span className="text-slate-400 font-normal hidden md:inline">
                  ({localChunksSaved} ISO · {formatBytes(localBytesSaved)})
                </span>
              </span>
            </>
          )}
        </div>

        {/* Right Header Controls: Host Call Mode Switcher (Meeting View vs Streaming Only) */}
        <div className="flex items-center gap-2.5 shrink-0">
          {isHost && onChangeCallMode ? (
            <div
              role="group"
              aria-label="Participant call view mode"
              className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]"
            >
              <button
                type="button"
                onClick={() => onChangeCallMode('meeting')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  callMode === 'meeting'
                    ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                    : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span>Meeting View</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeCallMode('streaming')}
                title="Pause remote video return to participants to save bandwidth during live streams"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  callMode === 'streaming'
                    ? 'bg-[#E11D48] text-white'
                    : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Radio className="w-3.5 h-3.5 shrink-0" />
                <span>Streaming Only</span>
              </button>
            </div>
          ) : (
            <span className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] whitespace-nowrap">
              {isStreamingOnly ? 'Streaming Only · Bandwidth Saver' : 'Meeting View'}
            </span>
          )}

          {isHost && onOpenStudio && (
            <button
              type="button"
              onClick={onOpenStudio}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-xs font-medium text-slate-800 dark:text-[#F2F4F8] hover:border-[#E11D48] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Radio className="w-3.5 h-3.5 text-[#E11D48]" />
              <span>Open Studio</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content: Meet Grid + Optional Right Drawer */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 min-h-0 p-4 sm:p-5 gap-4 overflow-y-auto">
          {/* Bandwidth-Saver Notice Banner when Streaming Only is active */}
          {isStreamingOnly && (
            <div className="px-4 py-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200 min-w-0">
                <Radio className="w-4 h-4 text-[#D97706] shrink-0" />
                <span>
                  {isHost
                    ? 'Streaming Only active — outbound return video to participants is paused to save bandwidth. Guests see only their own camera and local sources while Mix-Minus audio stays connected.'
                    : 'Streaming Only mode enabled by Host — showing only your camera and local sources to save bandwidth. Room audio remains connected.'}
                </span>
              </div>
              {isHost && onChangeCallMode && (
                <button
                  type="button"
                  onClick={() => onChangeCallMode('meeting')}
                  className="px-3 py-1 rounded-md border border-amber-600/40 bg-white dark:bg-[#14171C] text-xs font-medium text-slate-900 dark:text-[#F2F4F8] hover:border-amber-500 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Switch to Meeting View
                </button>
              )}
            </div>
          )}

          {/* Guest Not-Yet-Connected Quick Join Strip */}
          {!isHost && !hostPeer && (
            <div className="px-4 py-3 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                  Not connected to a Host room yet
                </p>
                <p className="text-xs text-slate-500 dark:text-[#8B95A5]">
                  Join with an invite link, room code, or QR ticket to enter the call.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {nearbyHosts.slice(0, 2).map((h) => (
                  <button
                    key={h.peerId}
                    type="button"
                    onClick={() => void onJoinLanPeer(h)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#16A34A]/40 bg-[#16A34A]/10 text-xs font-medium text-[#16A34A] hover:bg-[#16A34A]/15 whitespace-nowrap cursor-pointer"
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    <span>Join {h.displayName}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onOpenConnectModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <DoorOpen className="w-3.5 h-3.5" />
                  <span>Join a Room</span>
                </button>
              </div>
            </div>
          )}

          {/* Responsive Google Meet Video Grid OR Pinned Spotlight Layout */}
          <div className="flex-1 min-h-0 flex flex-col justify-center">
            {pinnedTile ? (
              <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3">
                <div className="flex-1 min-w-0 min-h-[280px] flex">
                  {renderTileCard(pinnedTile, true)}
                </div>
                {unpinnedTiles.length > 0 && (
                  <div className="lg:w-64 xl:w-72 shrink-0 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-2.5 lg:overflow-y-auto content-start">
                    {unpinnedTiles.map((tile) => renderTileCard(tile, false))}
                  </div>
                )}
              </div>
            ) : (
              <div className={`grid gap-3.5 items-center ${getGridClassForCount(tiles.length)}`}>
                {tiles.map((tile) => renderTileCard(tile, tiles.length === 1))}
              </div>
            )}
          </div>
        </div>

        {/* Collapsible Right Drawer: Peer-to-Peer Chat / Appearance & Audio Effects */}
        {drawerTab && (
          <>
            <button
              type="button"
              aria-label="Close side drawer backdrop"
              onClick={() => setDrawerTab(null)}
              className="lg:hidden absolute inset-0 z-10 bg-black/45 cursor-default"
            />
            <aside className="absolute inset-y-0 right-0 z-20 w-[min(340px,100%)] lg:static lg:z-auto lg:w-[340px] h-full min-h-0 overflow-hidden border-l border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] shadow-2xl lg:shadow-none flex flex-col shrink-0">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-[#262B34] flex items-center justify-between gap-2 shrink-0">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                  <button
                    type="button"
                    onClick={() => setDrawerTab('chat')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      drawerTab === 'chat'
                        ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                        : 'text-slate-500 dark:text-[#8B95A5]'
                    }`}
                  >
                    Chat ({chatMessages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerTab('effects')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      drawerTab === 'effects'
                        ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                        : 'text-slate-500 dark:text-[#8B95A5]'
                    }`}
                  >
                    Appearance
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerTab(null)}
                  aria-label="Close side drawer"
                  className="p-1.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {drawerTab === 'effects' ? (
                <div className="flex-1 min-h-0 overflow-y-auto p-4">
                  <EffectsPanel localCameras={localCameras} />
                </div>
              ) : (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
                    {chatMessages.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-[#8B95A5] text-center py-8">
                        No call messages yet. Messages sent here stay strictly peer-to-peer.
                      </p>
                    ) : (
                      chatMessages.map((msg) => (
                        <div key={msg.id} className="space-y-0.5">
                          <div className="flex items-baseline justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-900 dark:text-[#F2F4F8]">
                              {msg.senderName}
                              <span className="font-normal text-slate-400 ml-1">
                                · {msg.role === 'host' ? 'Host' : 'Guest'}
                              </span>
                            </span>
                            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {new Date(msg.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-[#CBD5E1] leading-relaxed">
                            {msg.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={handleChatSubmit}
                    className="p-3 border-t border-slate-200 dark:border-[#262B34] flex items-center gap-2 shrink-0"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Send a message..."
                      className="flex-1 min-w-0 px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!chatInput.trim()}
                      aria-label="Send chat message"
                      className="px-3 py-2 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white disabled:opacity-40 shrink-0 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              )}
            </aside>
          </>
        )}
      </div>

      {/* Google Meet–Style Bottom Control Dock */}
      <div className="px-5 py-3 border-t border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="w-36 hidden md:block">
          <AudioMeterBar getLevelDb={getLocalAudioDb} muted={micMuted} compact />
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 mx-auto md:mx-0">
          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              micMuted
                ? 'border-[#E11D48] bg-[#E11D48] text-white hover:bg-[#BE123C]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{micMuted ? 'Muted' : 'Mic'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleCamera}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              cameraOff
                ? 'border-[#E11D48] bg-[#E11D48] text-white hover:bg-[#BE123C]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            {cameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
            <span>{cameraOff ? 'Cam Off' : 'Camera'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              activeScreenShare
                ? onRemoveLocalSource(activeScreenShare.sourceId)
                : onAddScreenShare()
            }
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              activeScreenShare
                ? 'border-[#16A34A] bg-[#16A34A]/15 text-[#16A34A]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            <Monitor className="w-4 h-4" />
            <span>{activeScreenShare ? 'Stop Share' : 'Share Screen'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerTab((cur) => (cur === 'effects' ? null : 'effects'))}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              drawerTab === 'effects'
                ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Appearance</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerTab((cur) => (cur === 'chat' ? null : 'chat'))}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              drawerTab === 'chat'
                ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>Chat ({chatMessages.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isHost && (
            <button
              type="button"
              onClick={onOpenConnectModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35] transition-colors whitespace-nowrap cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Invite</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLeaveCall}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>
        </div>
      </div>
    </div>
  );
};
