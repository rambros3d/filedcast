import React, { useMemo, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Circle,
  Square,
  Flag,
  Volume2,
  Upload,
  Download,
  UserPlus,
  HardDrive,
  CheckCircle2,
  WifiOff,
  Trash2,
  PlusSquare,
  Monitor,
  Camera,
} from 'lucide-react';
import {
  exportMarkersCsv,
  exportMarkersJson,
  formatBitrate,
  formatBytes,
  formatTimecodeUs,
} from '../core/timebase';
import { downloadTextFile } from '../engine/runtimeBridge';
import type {
  ChatMessage,
  CustomSourceKind,
  DirectorActionPayload,
  DirectorPermissions,
  DirectorStateSnapshot,
  KnockRequest,
  MarkerCategory,
  MediaSourceItem,
  PeerNode,
  PeerRole,
  QualityPresetId,
  RecordingState,
  SoundPad,
  StreamChatMessage,
  StreamChatPlatform,
  StudioMarker,
  StudioSession,
} from '../core/types';
import { QUALITY_PRESETS } from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';
import { useCustomSourcesStore } from '../stores/useCustomSourcesStore';
import { useRtmpStore } from '../stores/useRtmpStore';
import { useStreamChatStore } from '../stores/useStreamChatStore';
import { AutomationMcpPanel } from './AutomationMcpPanel';
import { EffectsPanel } from './EffectsPanel';
import { KnockBanner } from './KnockBanner';
import { MySourcesPopover } from './MySourcesPopover';
import { OverlaysPanel } from './OverlaysPanel';
import { ProgramStageCanvas } from './ProgramStageCanvas';
import { RtmpPanel } from './RtmpPanel';
import { SceneBar } from './SceneBar';
import { SourcesPanel } from './SourcesPanel';
import { UnifiedLiveChatPanel } from './UnifiedLiveChatPanel';

type ConsoleTab =
  | 'peers'
  | 'sources'
  | 'effects'
  | 'overlays'
  | 'rtmp'
  | 'markers'
  | 'soundboard'
  | 'chat'
  | 'automation';

interface StudioStageViewProps {
  session: StudioSession | null;
  displayName: string;
  roomTitle: string;
  roomCode: string;
  role: PeerRole;
  isManagerMode?: boolean;
  managerPermissions?: DirectorPermissions;
  remoteDirectorSnapshot?: DirectorStateSnapshot | null;
  onDispatchDirectorAction?: (action: DirectorActionPayload) => void;
  qualityPreset: QualityPresetId;
  localSources: MediaSourceItem[];
  allSources: MediaSourceItem[];
  availableCameras: MediaDeviceInfo[];
  micMuted: boolean;
  cameraOff: boolean;
  getAudioLevelDb: () => number;
  peers: PeerNode[];
  knocks: KnockRequest[];
  onAdmitKnock: (knock: KnockRequest) => void;
  onDeclineKnock: (knock: KnockRequest) => void;
  recordingState: RecordingState;
  countdownSeconds: number;
  elapsedUs: number;
  localChunksSaved: number;
  localBytesSaved: number;
  markers: StudioMarker[];
  chatMessages: ChatMessage[];
  soundPads: SoundPad[];
  activePadId: string | null;
  mixSoundboardIntoWav: boolean;
  onToggleMixSoundboard: (v: boolean) => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onAddExtraCamera: (deviceId: string, label: string) => void;
  onAddScreenShare: () => void;
  onRemoveLocalSource: (sourceId: string) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onStartRtmp: () => void;
  onStopRtmp: () => void;
  onDropMarker: (category: MarkerCategory, label: string) => void;
  onTriggerPad: (pad: SoundPad) => void;
  onUploadPadFile: (padId: string, file: File) => void;
  onUpdatePadVolume: (padId: string, volume: number) => void;
  onSendChat: (text: string) => void;
  onConnectStreamChat: (platform: StreamChatPlatform, target: string) => void;
  onDisconnectStreamChat: (platform: StreamChatPlatform) => void;
  onPinChatMessage: (message: StreamChatMessage | null) => void;
  onToggleChatSceneSource: (enabled: boolean) => void;
  onToggleCustomSource: (kind: CustomSourceKind, enabled: boolean) => void;
  onNotify?: (msg: string) => void;
  onOpenConnectModal: () => void;
  onDisconnectPeer: (peerId: string) => void;
  onOpenVault: () => void;
}

const MARKER_CATEGORIES: MarkerCategory[] = ['Highlight', 'Cut', 'Chapter', 'Note'];

export const StudioStageView: React.FC<StudioStageViewProps> = ({
  session,
  displayName,
  roomTitle,
  roomCode,
  role,
  isManagerMode = false,
  managerPermissions,
  remoteDirectorSnapshot,
  onDispatchDirectorAction,
  qualityPreset,
  localSources,
  allSources,
  availableCameras,
  micMuted,
  cameraOff,
  getAudioLevelDb,
  peers,
  knocks,
  onAdmitKnock,
  onDeclineKnock,
  recordingState,
  countdownSeconds,
  elapsedUs,
  localChunksSaved,
  localBytesSaved,
  markers,
  chatMessages,
  soundPads,
  activePadId,
  mixSoundboardIntoWav,
  onToggleMixSoundboard,
  onToggleMic,
  onToggleCamera,
  onAddExtraCamera,
  onAddScreenShare,
  onRemoveLocalSource,
  onStartRecording,
  onStopRecording,
  onStartRtmp,
  onStopRtmp,
  onDropMarker,
  onTriggerPad,
  onUploadPadFile,
  onUpdatePadVolume,
  onSendChat,
  onConnectStreamChat,
  onDisconnectStreamChat,
  onPinChatMessage,
  onToggleChatSceneSource,
  onToggleCustomSource,
  onNotify,
  onOpenConnectModal,
  onDisconnectPeer,
  onOpenVault,
}) => {
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('peers');
  const [sourcesMenuOpen, setSourcesMenuOpen] = useState(false);
  const [markerCategory, setMarkerCategory] = useState<MarkerCategory>('Highlight');
  const [markerText, setMarkerText] = useState('');

  // Broadcast Store selectors
  const scenes = useBroadcastStore((s) => s.scenes);
  const activeSceneId = useBroadcastStore((s) => s.activeSceneId);
  const transitionMode = useBroadcastStore((s) => s.transitionMode);
  const lowerThirds = useBroadcastStore((s) => s.lowerThirds);
  const activeLowerThirdId = useBroadcastStore((s) => s.activeLowerThirdId);
  const tickerEnabled = useBroadcastStore((s) => s.tickerEnabled);
  const tickerText = useBroadcastStore((s) => s.tickerText);
  const showBugEnabled = useBroadcastStore((s) => s.showBugEnabled);

  const localPinnedChatMessage = useStreamChatStore((s) => s.pinnedMessage);
  const localStreamChatCount = useStreamChatStore((s) => s.messages.length);
  const localMediaEnabled = useCustomSourcesStore((s) => s.mediaEnabled);
  const localSlidesEnabled = useCustomSourcesStore((s) => s.slidesEnabled);
  const localAgendaEnabled = useCustomSourcesStore((s) => s.agendaEnabled);
  const isLiveRtmp = useRtmpStore((s) => s.isLive);

  const activeScene = useMemo(
    () => scenes.find((s) => s.id === activeSceneId) || scenes[0],
    [scenes, activeSceneId]
  );
  const activeLowerThird = useMemo(
    () => lowerThirds.find((l) => l.id === activeLowerThirdId) || null,
    [lowerThirds, activeLowerThirdId]
  );

  const localCameras = useMemo(
    () => localSources.filter((s) => s.kind === 'camera'),
    [localSources]
  );

  const hostPeer = useMemo(() => peers.find((p) => p.role === 'host') || peers[0] || null, [peers]);

  const effectiveRecordingState = isManagerMode
    ? (remoteDirectorSnapshot?.recordingState ?? recordingState)
    : recordingState;
  const effectiveLiveRtmp = isManagerMode
    ? Boolean(remoteDirectorSnapshot?.isLiveRtmp)
    : isLiveRtmp;
  const isRecording = effectiveRecordingState === 'recording';
  const isCountdown = effectiveRecordingState === 'countdown';
  const preset = QUALITY_PRESETS[qualityPreset];
  const connectedPeersCount = peers.filter((p) => p.connectionState === 'connected').length;

  const canDirectorProduction = role === 'host' || (isManagerMode && Boolean(managerPermissions?.production));
  const canDirectorInteraction = role === 'host' || (isManagerMode && Boolean(managerPermissions?.interaction));
  const canDirectorLifecycle = role === 'host' || (isManagerMode && Boolean(managerPermissions?.lifecycle));
  const totalChatCount =
    chatMessages.length +
    (isManagerMode ? (remoteDirectorSnapshot?.streamMessages.length ?? 0) : localStreamChatCount);
  const activeCustomSourcesCount = isManagerMode
    ? Number(Boolean(remoteDirectorSnapshot?.customSources?.media.enabled)) +
      Number(Boolean(remoteDirectorSnapshot?.customSources?.slides.enabled)) +
      Number(Boolean(remoteDirectorSnapshot?.customSources?.agenda.enabled))
    : Number(localMediaEnabled) + Number(localSlidesEnabled) + Number(localAgendaEnabled);

  const consoleTabs: Array<{ id: ConsoleTab; label: string }> =
    role === 'host'
      ? [
          { id: 'peers', label: `Peers (${peers.length})` },
          {
            id: 'sources',
            label: activeCustomSourcesCount > 0 ? `Sources (${activeCustomSourcesCount})` : 'Sources',
          },
          { id: 'effects', label: 'Effects' },
          { id: 'overlays', label: 'Overlays' },
          { id: 'rtmp', label: isLiveRtmp ? 'RTMP*' : 'RTMP' },
          { id: 'markers', label: `Marks (${markers.length})` },
          { id: 'soundboard', label: 'Pads' },
          { id: 'chat', label: `Chat (${totalChatCount})` },
          { id: 'automation', label: 'Automation' },
        ]
      : isManagerMode
        ? [
            { id: 'peers', label: `Sync (${peers.length})` },
            {
              id: 'sources',
              label: activeCustomSourcesCount > 0 ? `Sources (${activeCustomSourcesCount})` : 'Sources',
            },
            { id: 'overlays', label: 'Overlays' },
            { id: 'effects', label: 'Effects' },
            { id: 'markers', label: `Marks (${markers.length})` },
            { id: 'soundboard', label: 'Pads' },
            { id: 'chat', label: `Chat (${totalChatCount})` },
          ]
        : [
            { id: 'peers', label: `Sync (${peers.length})` },
            { id: 'effects', label: 'Effects' },
            { id: 'markers', label: `Marks (${markers.length})` },
            { id: 'soundboard', label: 'Pads' },
            { id: 'chat', label: `Chat (${chatMessages.length})` },
          ];

  const handleMarkerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onDropMarker(markerCategory, markerText.trim() || `${markerCategory} point`);
    setMarkerText('');
  };

  const handleExportMarkersCsv = () => {
    if (markers.length === 0) return;
    downloadTextFile(
      exportMarkersCsv(markers),
      `${(roomTitle || 'fieldcast').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-markers.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleExportMarkersJson = () => {
    if (markers.length === 0 || !session) return;
    downloadTextFile(
      exportMarkersJson(session, markers),
      `${(roomTitle || 'fieldcast').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-markers.json`,
      'application/json;charset=utf-8'
    );
  };

  return (
    <div className="flex flex-col h-[calc(100vh-57px)] overflow-hidden">
      {/* Live Host Knock-to-Enter Admission Banner */}
      {role === 'host' && (
        <KnockBanner knocks={knocks} onAdmit={onAdmitKnock} onDecline={onDeclineKnock} />
      )}

      {/* Main Studio Body: Program Stage + SceneBar + Docked Console */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left: Broadcast Stage Viewport + OBS Scene Switcher */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          <div className="flex-1 flex flex-col min-w-0 min-h-0 p-4 gap-3 overflow-y-auto">
            {/* Compact Studio Sub-Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#262B34] shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm">
                  <h2 className="font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                    {roomTitle || 'Fieldcast Studio'}
                  </h2>
                  <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">/</span>
                  <span className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] whitespace-nowrap">
                    {role === 'host'
                      ? `Host Director · Room ${roomCode}`
                      : isManagerMode
                        ? `Co-Director (Manager) · Room ${roomCode}`
                        : 'Guest Node · Program Return'}
                  </span>
                </div>
                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] mt-0.5">
                  {connectedPeersCount} peer{connectedPeersCount === 1 ? '' : 's'} connected
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  {allSources.length} total stream{allSources.length === 1 ? '' : 's'}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  Vault: {localChunksSaved} chunks ({formatBytes(localBytesSaved)})
                </p>
              </div>

              <div className="font-mono text-[11px] text-slate-500 dark:text-[#8B95A5] shrink-0">
                {preset.label}
              </div>
            </div>

            {/* Synchronized 3-2-1 Countdown Overlay Bar */}
            {isCountdown && (
              <div className="px-4 py-2.5 rounded-lg border border-[#E11D48]/60 bg-[#E11D48]/10 flex items-center justify-between shrink-0">
                <span className="text-xs sm:text-sm font-medium text-[#E11D48]">
                  Synchronized recording starting across all connected peers
                </span>
                <span className="font-mono text-xl font-bold tabular-nums text-[#E11D48]">
                  00:0{countdownSeconds}
                </span>
              </div>
            )}

            {/* Live Program Stage Canvas (Host Owner-Paired Scene OR Guest/Manager Program Return) */}
            {activeScene && (
              <ProgramStageCanvas
                localRole={role}
                roomTitle={roomTitle || 'Fieldcast Studio'}
                activeScene={activeScene}
                transitionMode={transitionMode}
                allSources={allSources}
                localSources={localSources}
                hostProgramReturnStream={hostPeer?.programReturnStream || null}
                hostDisplayName={hostPeer?.displayName}
                activeLowerThird={activeLowerThird}
                pinnedChatMessage={role === 'host' ? localPinnedChatMessage : null}
                tickerEnabled={tickerEnabled}
                tickerText={tickerText}
                showBugEnabled={showBugEnabled}
                isRecording={isRecording}
                isLiveRtmp={effectiveLiveRtmp}
                getLocalAudioDb={getAudioLevelDb}
                micMuted={micMuted}
              />
            )}
          </div>

          {/* Host or Manager Co-Director Scene Switcher & Layout Deck */}
          {(role === 'host' || isManagerMode) && (
            <SceneBar
              allSources={allSources}
              isManagerMode={isManagerMode}
              canEditProduction={canDirectorProduction}
              remoteScenes={remoteDirectorSnapshot?.scenes}
              remoteActiveSceneId={remoteDirectorSnapshot?.activeSceneId}
              remoteTransitionMode={remoteDirectorSnapshot?.transitionMode}
              remoteSources={remoteDirectorSnapshot?.sources}
              onDispatchDirectorAction={onDispatchDirectorAction}
            />
          )}
        </div>

        {/* Right: Docked Studio Control Console */}
        <aside className="w-full lg:w-[372px] xl:w-[392px] border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] flex flex-col min-h-[260px] lg:min-h-0 shrink-0">
          {/* Console Tab Switcher */}
          <div className="flex items-center gap-1 p-2 border-b border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#101317] overflow-x-auto shrink-0">
            {consoleTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setConsoleTab(tab.id)}
                className={`py-1.5 px-2.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  consoleTab === tab.id
                    ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                    : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto p-4">
            {/* TAB 1: PEERS & PROGRESSIVE P2P SYNC */}
            {consoleTab === 'peers' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    Participants & Track Sync
                  </h3>
                  <button
                    type="button"
                    onClick={onOpenConnectModal}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Invite</span>
                  </button>
                </div>

                {/* Local Node Status Row */}
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-[#F2F4F8] truncate">
                      {displayName || 'You'} ({role === 'host' ? 'Host' : 'Guest'})
                    </span>
                    <span className="text-xs font-mono text-[#16A34A] shrink-0">LOCAL ISO</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {localSources.map((s) => (
                      <span
                        key={s.sourceId}
                        className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-600 dark:text-[#A0AAB8]"
                      >
                        {s.kind === 'screen' ? (
                          <Monitor className="w-3 h-3 text-sky-500" />
                        ) : (
                          <Camera className="w-3 h-3 text-[#E11D48]" />
                        )}
                        {s.label}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5]">
                    {localChunksSaved} chunks persisted · {formatBytes(localBytesSaved)} in Vault
                  </p>
                  {localChunksSaved > 0 && recordingState === 'idle' && (
                    <button
                      type="button"
                      onClick={onOpenVault}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E11D48] hover:underline cursor-pointer"
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      Inspect & Export Tracks in Vault
                    </button>
                  )}
                </div>

                {/* Remote Peers */}
                {peers.length === 0 ? (
                  <div className="py-7 px-4 text-center rounded-lg border border-dashed border-slate-200 dark:border-[#262B34]">
                    <p className="text-sm font-medium text-slate-800 dark:text-[#F2F4F8]">
                      Solo Recording & Streaming Ready
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-1.5 leading-relaxed">
                      Share your 1-click invite link for guests to knock and join, or auto-admit LAN peers.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenConnectModal}
                      className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Share Invite Link
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {peers.map((peer) => {
                      const pct =
                        peer.sync.chunksTotal > 0
                          ? Math.min(
                              100,
                              Math.round((peer.sync.chunksVerified / peer.sync.chunksTotal) * 100)
                            )
                          : 0;
                      const isConnected = peer.connectionState === 'connected';
                      return (
                        <div
                          key={peer.peerId}
                          className="p-3.5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#191D24] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-[#F2F4F8] truncate">
                                {peer.displayName}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-[#8B95A5] font-mono">
                                {peer.role === 'host' ? 'Host' : 'Guest'} ·{' '}
                                {peer.protocol === 'iroh-live' ? 'Iroh-Live MoQ' : 'WebRTC'} ·{' '}
                                {peer.transport === 'iroh-quic'
                                  ? 'QUIC Direct'
                                  : peer.transport === 'lan-zeroconf'
                                    ? 'LAN Auto'
                                    : peer.transport === 'invite-link'
                                      ? 'Invite Link'
                                      : 'QR Ticket'}
                                {peer.sources.length > 0 && ` · ${peer.sources.length} feeds`}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-xs font-mono flex items-center gap-1 ${
                                  isConnected ? 'text-[#16A34A]' : 'text-[#D97706]'
                                }`}
                              >
                                {isConnected ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <WifiOff className="w-3.5 h-3.5" />
                                )}
                                {peer.connectionState.toUpperCase()}
                              </span>
                              <button
                                type="button"
                                onClick={() => onDisconnectPeer(peer.peerId)}
                                title="Disconnect peer"
                                className="p-1 text-slate-400 hover:text-[#E11D48] transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Progressive P2P Chunk Sync Progress */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#8B95A5]">
                              <span>
                                Verified: {peer.sync.chunksVerified}/{peer.sync.chunksTotal} chunks
                              </span>
                              <span>
                                {peer.sync.throughputBps > 0
                                  ? formatBitrate(peer.sync.throughputBps)
                                  : formatBytes(peer.sync.bytesTransferred)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#0E1013] overflow-hidden">
                              <div
                                className={`h-full transition-all duration-200 ${
                                  pct === 100 && peer.sync.chunksTotal > 0
                                    ? 'bg-[#16A34A]'
                                    : 'bg-[#D97706]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: CUSTOM BROADCAST SOURCES (VIDEO, SLIDES, AGENDA/TIMER) */}
            {consoleTab === 'sources' && (role === 'host' || isManagerMode) && (
              <SourcesPanel
                isManagerMode={isManagerMode}
                canControlSources={canDirectorProduction}
                remoteCustomSources={remoteDirectorSnapshot?.customSources}
                onDispatchDirectorAction={onDispatchDirectorAction}
                onToggleCustomSource={onToggleCustomSource}
                onNotify={onNotify}
              />
            )}

            {/* TAB 3: ON-DEVICE GOOGLE MEET-STYLE VIDEO & AUDIO EFFECTS */}
            {consoleTab === 'effects' && <EffectsPanel localCameras={localCameras} />}

            {/* TAB 3: BROADCAST OVERLAYS (HOST & MANAGER CO-DIRECTOR) */}
            {consoleTab === 'overlays' && (role === 'host' || isManagerMode) && (
              <OverlaysPanel
                isManagerMode={isManagerMode}
                canEditProduction={canDirectorProduction}
                remoteLowerThirds={remoteDirectorSnapshot?.lowerThirds}
                remoteActiveLowerThirdId={remoteDirectorSnapshot?.activeLowerThirdId}
                remoteTickerEnabled={remoteDirectorSnapshot?.tickerEnabled}
                remoteTickerText={remoteDirectorSnapshot?.tickerText}
                remoteShowBugEnabled={remoteDirectorSnapshot?.showBugEnabled}
                onDispatchDirectorAction={onDispatchDirectorAction}
              />
            )}

            {/* TAB 4: RTMP MULTISTREAM (HOST) */}
            {consoleTab === 'rtmp' && role === 'host' && (
              <RtmpPanel onStartStream={onStartRtmp} onStopStream={onStopRtmp} />
            )}

            {/* TAB 8: AUTOMATION & MCP SERVER (HOST) */}
            {consoleTab === 'automation' && role === 'host' && <AutomationMcpPanel />}

            {/* TAB 5: LIVE TIMESTAMP MARKERS */}
            {consoleTab === 'markers' && (
              <div className="space-y-4">
                <form onSubmit={handleMarkerSubmit} className="space-y-2.5">
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                    {MARKER_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setMarkerCategory(cat)}
                        className={`py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                          markerCategory === cat
                            ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8]'
                            : 'text-slate-500 dark:text-[#8B95A5]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={markerText}
                      onChange={(e) => setMarkerText(e.target.value)}
                      placeholder="Marker note (shortcut: M)"
                      className="flex-1 min-w-0 px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Mark
                    </button>
                  </div>
                </form>

                {markers.length > 0 && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs font-mono text-slate-500 dark:text-[#8B95A5]">
                      Synced across peers
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportMarkersCsv}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-[#F2F4F8] hover:text-[#E11D48] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        CSV
                      </button>
                      <span className="text-slate-300 dark:text-[#394150]">·</span>
                      <button
                        type="button"
                        onClick={handleExportMarkersJson}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-[#F2F4F8] hover:text-[#E11D48] cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        JSON
                      </button>
                    </div>
                  </div>
                )}

                {markers.length === 0 ? (
                  <div className="py-8 px-4 text-center rounded-lg border border-dashed border-slate-200 dark:border-[#262B34]">
                    <p className="text-sm font-medium text-slate-800 dark:text-[#F2F4F8]">
                      No markers dropped yet
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-1">
                      Press{' '}
                      <kbd className="font-mono px-1 py-0.5 rounded border border-slate-300 dark:border-[#394150]">
                        M
                      </kbd>{' '}
                      while recording to tag highlights, cuts, or chapters.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#262B34] border-t border-slate-100 dark:border-[#262B34]">
                    {markers.map((m) => (
                      <div key={m.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8] truncate">
                            {m.label}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-0.5">
                            {m.category} · {m.authorName}
                          </p>
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[#E11D48] shrink-0">
                          {formatTimecodeUs(m.offsetUs)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 6: LIVE STUDIO SOUNDBOARD */}
            {consoleTab === 'soundboard' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-[#262B34]">
                  <div>
                    <p className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8]">
                      Mix Pads into Local WAV
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                      Off keeps voice isolated; pads always stream live in Program mix.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={mixSoundboardIntoWav}
                    onClick={() => onToggleMixSoundboard(!mixSoundboardIntoWav)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      mixSoundboardIntoWav ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-[#2E3542]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                        mixSoundboardIntoWav ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {soundPads.map((pad) => {
                    const isPlaying = activePadId === pad.id;
                    return (
                      <div
                        key={pad.id}
                        className={`p-3 rounded-lg border transition-colors ${
                          isPlaying
                            ? 'border-[#E11D48] bg-[#E11D48]/10'
                            : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onTriggerPad(pad)}
                          className="w-full text-left group cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <Volume2
                              className={`w-4 h-4 ${
                                isPlaying
                                  ? 'text-[#E11D48]'
                                  : 'text-slate-500 dark:text-[#8B95A5] group-hover:text-slate-900 dark:group-hover:text-white'
                              }`}
                            />
                            <span className="font-mono text-[11px] text-slate-400 dark:text-[#6E7787]">
                              KEY {pad.hotkey}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                            {pad.label}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5] truncate mt-0.5">
                            {pad.customFileName || `${pad.durationSec.toFixed(1)}s synth`}
                          </p>
                        </button>

                        <div className="mt-2.5 pt-2 border-t border-slate-200/70 dark:border-[#262B34] flex items-center justify-between gap-2">
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={pad.volume}
                            aria-label={`${pad.label} volume`}
                            onChange={(e) => onUpdatePadVolume(pad.id, Number(e.target.value))}
                            className="w-20 accent-[#E11D48]"
                          />
                          <label
                            className="cursor-pointer text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            title="Load custom WAV/MP3"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <input
                              type="file"
                              accept="audio/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) onUploadPadFile(pad.id, file);
                                e.target.value = '';
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 7: UNIFIED STUDIO + TWITCH + YOUTUBE LIVE CHAT */}
            {consoleTab === 'chat' && (
              <UnifiedLiveChatPanel
                studioMessages={chatMessages}
                onSendStudioChat={onSendChat}
                canManageStreamChat={role === 'host' || (isManagerMode && canDirectorInteraction)}
                canPinOnAir={role === 'host' || (isManagerMode && canDirectorInteraction)}
                isManagerMode={isManagerMode}
                remoteStreamChat={
                  remoteDirectorSnapshot
                    ? {
                        twitchChannel: remoteDirectorSnapshot.twitchChannel,
                        twitchState: remoteDirectorSnapshot.twitchState,
                        youtubeTarget: remoteDirectorSnapshot.youtubeTarget,
                        youtubeState: remoteDirectorSnapshot.youtubeState,
                        chatSceneSourceEnabled: remoteDirectorSnapshot.chatSceneSourceEnabled,
                        pinnedMessage: remoteDirectorSnapshot.pinnedChatMessage,
                        recentMessages: remoteDirectorSnapshot.streamMessages,
                      }
                    : undefined
                }
                onConnectStreamChat={onConnectStreamChat}
                onDisconnectStreamChat={onDisconnectStreamChat}
                onPinChatMessage={onPinChatMessage}
                onToggleChatSceneSource={onToggleChatSceneSource}
              />
            )}
          </div>
        </aside>
      </div>

      {/* Anchored Bottom Studio Transport Deck */}
      <footer className="border-t border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        {/* Left: Hardware & Multi-Source Toggles */}
        <div className="relative flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              micMuted
                ? 'border-[#E11D48]/60 bg-[#E11D48]/10 text-[#E11D48]'
                : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#1A1F27] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150]'
            }`}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span className="hidden sm:inline">{micMuted ? 'Unmute' : 'Mute'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleCamera}
            disabled={!preset.videoEnabled}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer ${
              cameraOff
                ? 'border-[#E11D48]/60 bg-[#E11D48]/10 text-[#E11D48]'
                : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#1A1F27] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150]'
            }`}
          >
            {cameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
            <span className="hidden sm:inline">{cameraOff ? 'Cam Off' : 'Camera'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSourcesMenuOpen((v) => !v)}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              sourcesMenuOpen || localSources.length > 1
                ? 'border-[#16A34A]/60 bg-[#16A34A]/10 text-[#16A34A]'
                : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#1A1F27] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150]'
            }`}
          >
            <PlusSquare className="w-4 h-4" />
            <span>My Sources ({localSources.length})</span>
          </button>

          <MySourcesPopover
            open={sourcesMenuOpen}
            onClose={() => setSourcesMenuOpen(false)}
            localSources={localSources}
            availableCameras={availableCameras}
            onAddExtraCamera={onAddExtraCamera}
            onAddScreenShare={onAddScreenShare}
            onRemoveSource={onRemoveLocalSource}
          />
        </div>

        {/* Center: Primary Broadcast Record Transport + Exact Timecode */}
        <div className="flex items-center gap-3">
          <div className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-[#F2F4F8] tracking-wider">
            {formatTimecodeUs(elapsedUs)}
          </div>

          {!isRecording ? (
            <button
              type="button"
              disabled={isCountdown || !canDirectorLifecycle}
              title={
                !canDirectorLifecycle
                  ? 'Host has locked recording lifecycle for Managers'
                  : undefined
              }
              onClick={() =>
                isManagerMode
                  ? onDispatchDirectorAction?.({ kind: 'lifecycle:start_recording' })
                  : onStartRecording()
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              <Circle className="w-3.5 h-3.5 fill-current" />
              <span>{isCountdown ? `Starting (${countdownSeconds})` : 'Record ISO'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!canDirectorLifecycle}
              onClick={() =>
                isManagerMode
                  ? onDispatchDirectorAction?.({ kind: 'lifecycle:stop_recording' })
                  : onStopRecording()
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop Recording</span>
            </button>
          )}
        </div>

        {/* Right: Quick Marker Action */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onDropMarker('Highlight', 'Quick Highlight')}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#1A1F27] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Flag className="w-4 h-4" />
            <span className="hidden sm:inline">Drop Marker (M)</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
