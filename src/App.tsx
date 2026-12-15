import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CUSTOM_SOURCE_IDS,
  QUALITY_PRESETS,
  type ChatMessage,
  type CustomSourceKind,
  type DirectorActionPayload,
  type DirectorSourceDescriptor,
  type DirectorStateSnapshot,
  type KnockRequest,
  type LanAnnouncement,
  type LanServerStatusSnapshot,
  type MarkerCategory,
  type MdnsPeerInfo,
  type MdnsStatusSnapshot,
  type MediaPermissionState,
  type MediaSourceItem,
  type NetworkPosture,
  type PeerNode,
  type PeerRole,
  type QualityPresetId,
  type RecordingState,
  type RoomCallMode,
  type RoomRosterEntry,
  type SoundPad,
  type StoredChunk,
  type StreamChatMessage,
  type StreamChatPlatform,
  type StudioCommand,
  type StudioMarker,
  type StudioSession,
} from './core/types';
import { parseCurrentWindowInvite, parseInviteInput } from './core/inviteLink';
import { generateFunRoomName } from './core/roomNames';
import { saveMarker, saveSession } from './core/vaultDb';
import { AgendaTimerCanvasSource } from './engine/agendaTimerCanvasSource';
import { DEFAULT_SOUND_PADS, StudioAudioBus } from './engine/audioBus';
import { DualTrackLocalRecorder } from './engine/localRecorder';
import { HybridTransportCoordinator } from './engine/hybridTransport';
import {
  IrohSignalBridge,
  type IrohSignalStatusSnapshot,
} from './engine/irohWasmSignaling';
import { LiveChatCanvasSource } from './engine/liveChatCanvasSource';
import { McpHostBridgeClient } from './engine/mcpRegistry';
import { LocalMediaVideoSource } from './engine/mediaVideoSource';
import { ProgramCompositor } from './engine/programCompositor';
import { RoomSignalingService } from './engine/roomSignaling';
import { RtmpBridgeClient } from './engine/rtmpClient';
import {
  fetchNativeCapabilities,
  getRuntimeCapabilities,
  invokeTauriCommand,
  isTauriRuntime,
  listenTauriEvent,
} from './engine/runtimeBridge';
import { SlideDeckCanvasSource } from './engine/slideDeckCanvasSource';
import { StreamChatEngine } from './engine/streamChatEngine';
import {
  executeStudioControlAction,
  isValidDirectorAction,
  type ControlBusRuntimeContext,
} from './engine/studioControlBus';
import { VideoEffectPipeline } from './engine/videoEffects';
import { useAccountStore } from './stores/useAccountStore';
import { useBroadcastStore } from './stores/useBroadcastStore';
import {
  useConnectionHistoryStore,
  type ConnectionHistoryEntry,
} from './stores/useConnectionHistoryStore';
import { useCustomSourcesStore } from './stores/useCustomSourcesStore';
import { useDirectorStore } from './stores/useDirectorStore';
import { createDefaultVideoSettings, isVideoEffectActive, useEffectsStore } from './stores/useEffectsStore';
import { useGovernanceStore } from './stores/useGovernanceStore';
import { useNetworkStore } from './stores/useNetworkStore';
import { useRtmpStore } from './stores/useRtmpStore';
import { useStreamChatStore } from './stores/useStreamChatStore';
import { resolveIsDark, useThemeStore } from './stores/useThemeStore';
import { AppSidebar, type SidebarViewId } from './components/AppSidebar';
import { CallsView } from './components/CallsView';
import { ConnectPeerModal } from './components/ConnectPeerModal';
import { FirstStartupOnboarding } from './components/FirstStartupOnboarding';
import { GreenRoomView } from './components/GreenRoomView';
import { GuestKnockScreen, type GuestKnockStatus } from './components/GuestKnockScreen';
import { PeopleDirectorView } from './components/PeopleDirectorView';
import { SettingsWorkspaceView, type SettingsCategory } from './components/SettingsWorkspaceView';
import { SourcesWorkspaceView, type SourcesCategory } from './components/SourcesWorkspaceView';
import { StartupHomeView } from './components/StartupHomeView';
import { StudioStageView } from './components/StudioStageView';

type AppView =
  | 'home'
  | 'greenroom'
  | 'studio'
  | 'sources'
  | 'people'
  | 'call'
  | 'settings'
  | 'guest-knock';

const ROLE_PREF_STORAGE_KEY = 'fc_default_role_pref';

function makeLocalPeerId(): string {
  const existing = sessionStorage.getItem('fieldcast_peer_id');
  if (existing) return existing;
  const fresh = `peer-${crypto.randomUUID().slice(0, 8)}`;
  sessionStorage.setItem('fieldcast_peer_id', fresh);
  return fresh;
}

function makeRoomCode(): string {
  const existing = sessionStorage.getItem('fieldcast_room_code');
  if (existing) return existing;
  const num = Math.floor(1000 + Math.random() * 9000);
  const code = `FC-${num}`;
  sessionStorage.setItem('fieldcast_room_code', code);
  return code;
}

function getSavedRolePref(): PeerRole | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = localStorage.getItem(ROLE_PREF_STORAGE_KEY);
    return val === 'host' || val === 'guest' ? val : null;
  } catch {
    return null;
  }
}

export default function App() {
  const localPeerId = useMemo(() => makeLocalPeerId(), []);
  const nativeCaps = useNetworkStore((s) => s.nativeCaps);
  const networkPosture = useNetworkStore((s) => s.networkPosture);
  const customIrohRelayUrl = useNetworkStore((s) => s.customIrohRelayUrl);
  const customSignalingUrl = useNetworkStore((s) => s.customSignalingUrl);
  const embeddedLanServerEnabled = useNetworkStore((s) => s.embeddedLanServerEnabled);
  const embeddedLanPort = useNetworkStore((s) => s.embeddedLanPort);
  const mdnsDiscoveryEnabled = useNetworkStore((s) => s.mdnsDiscoveryEnabled);
  const lanServerStatus = useNetworkStore((s) => s.lanServerStatus);
  const irohStatus = useNetworkStore((s) => s.irohStatus);
  const setNativeCaps = useNetworkStore((s) => s.setNativeCaps);
  const setLanServerStatus = useNetworkStore((s) => s.setLanServerStatus);
  const setIrohStatus = useNetworkStore((s) => s.setIrohStatus);
  const setMdnsStatus = useNetworkStore((s) => s.setMdnsStatus);
  const setNetworkPosture = useNetworkStore((s) => s.setNetworkPosture);
  const setEmbeddedLanServerEnabled = useNetworkStore((s) => s.setEmbeddedLanServerEnabled);
  const setPostureError = useNetworkStore((s) => s.setPostureError);

  const runtime = useMemo(
    () => getRuntimeCapabilities(nativeCaps, networkPosture),
    [nativeCaps, networkPosture]
  );
  const initialInvite = useMemo(() => parseCurrentWindowInvite(), []);
  const savedRolePref = useMemo(() => getSavedRolePref(), []);
  const hasInviteUrl = Boolean(initialInvite?.roomCode || initialInvite?.irohTicket);
  const initialRole: PeerRole = hasInviteUrl ? 'guest' : savedRolePref || 'guest';

  // Navigation, Sidebar & 3-State Theme (System default -> Light -> Dark)
  const [view, setView] = useState<AppView>(hasInviteUrl ? 'guest-knock' : 'home');
  const [lastSessionView, setLastSessionView] = useState<'call' | 'studio'>('call');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sourcesCategory, setSourcesCategory] = useState<SourcesCategory>('videos');
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategory>('account');
  const [greenRoomGuestTarget, setGreenRoomGuestTarget] = useState('');
  const themeMode = useThemeStore((s) => s.mode);
  const cycleThemeMode = useThemeStore((s) => s.cycleMode);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );
  const [roomCallMode, setRoomCallMode] = useState<RoomCallMode>('meeting');
  const [roomRoster, setRoomRoster] = useState<RoomRosterEntry[]>([]);
  const [connectOpen, setConnectOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [vaultRefreshToken, setVaultRefreshToken] = useState(0);

  // Auto-collapse left sidebar to icon rail in Studio; auto-expand elsewhere; track active session view
  useEffect(() => {
    if (view === 'studio') {
      setSidebarCollapsed(true);
      setLastSessionView('studio');
    } else if (view === 'call') {
      setSidebarCollapsed(false);
      setLastSessionView('call');
    } else if (view !== 'guest-knock') {
      setSidebarCollapsed(false);
    }
  }, [view]);

  // Local Account Profile & Studio Role Preferences
  const displayName = useAccountStore((s) => s.name);
  const accountProfilePic = useAccountStore((s) => s.profilePic);
  const accountTagline = useAccountStore((s) => s.tagline);
  const accountOnboarded = useAccountStore((s) => s.onboarded);
  const setDisplayName = useAccountStore((s) => s.setDisplayName);
  const completeOnboarding = useAccountStore((s) => s.completeOnboarding);

  const [roomCode, setRoomCode] = useState(() => initialInvite?.roomCode || makeRoomCode());
  const [roomTitle, setRoomTitle] = useState(() => generateFunRoomName());
  const [role, setRole] = useState<PeerRole>(initialRole);
  const [qualityPreset, setQualityPreset] = useState<QualityPresetId>('1080p-wav');
  const [rawStudioAudio, setRawStudioAudio] = useState(true);
  const [mixSoundboardIntoWav, setMixSoundboardIntoWav] = useState(false);

  // Knock-to-Enter State (Host queue + Guest waiting status + optional Iroh Host Ticket)
  const [knocks, setKnocks] = useState<KnockRequest[]>([]);
  const [knockStatus, setKnockStatus] = useState<GuestKnockStatus>('ready');
  const [knockMessage, setKnockMessage] = useState<string | null>(null);
  const [hostNameHint, setHostNameHint] = useState<string | null>(null);
  const [pendingIrohHostTicket, setPendingIrohHostTicket] = useState<string | null>(
    initialInvite?.irohTicket || null
  );
  const [pendingManagerToken, setPendingManagerToken] = useState<string | null>(
    initialInvite?.managerToken || null
  );
  const [chatSceneStream, setChatSceneStream] = useState<MediaStream | null>(null);
  const [mediaSourceStream, setMediaSourceStream] = useState<MediaStream | null>(null);
  const [slideDeckStream, setSlideDeckStream] = useState<MediaStream | null>(null);
  const [agendaBoardStream, setAgendaBoardStream] = useState<MediaStream | null>(null);

  // Hardware & Multi-Source Local Streams
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [selectedMicId, setSelectedMicId] = useState('');
  const [localSources, setLocalSources] = useState<MediaSourceItem[]>([]);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaPermissionState, setMediaPermissionState] =
    useState<MediaPermissionState>('idle-prompt');
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);

  // Live P2P & Discovery State
  const [lanBeaconConnected, setLanBeaconConnected] = useState(false);
  const [lanPeers, setLanPeers] = useState<LanAnnouncement[]>([]);
  const [irohTicket, setIrohTicket] = useState<string | null>(null);
  const [irohSignalStatus, setIrohSignalStatus] = useState<IrohSignalStatusSnapshot>(() => ({
    state: 'idle',
    mode: isTauriRuntime() ? 'tauri-native' : 'browser-wasm',
    endpointId: null,
    ticket: null,
    relayUrl: null,
    error: null,
  }));
  const [peers, setPeers] = useState<PeerNode[]>([]);

  // Recording, Markers, Soundboard & Chat State
  const [activeSession, setActiveSession] = useState<StudioSession | null>(null);
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const [elapsedUs, setElapsedUs] = useState(0);
  const [localChunksSaved, setLocalChunksSaved] = useState(0);
  const [localBytesSaved, setLocalBytesSaved] = useState(0);
  const [markers, setMarkers] = useState<StudioMarker[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [soundPads, setSoundPads] = useState<SoundPad[]>(DEFAULT_SOUND_PADS);
  const [activePadId, setActivePadId] = useState<string | null>(null);

  // Zustand Stores
  const scenes = useBroadcastStore((s) => s.scenes);
  const activeSceneId = useBroadcastStore((s) => s.activeSceneId);
  const transitionMode = useBroadcastStore((s) => s.transitionMode);
  const lowerThirds = useBroadcastStore((s) => s.lowerThirds);
  const activeLowerThirdId = useBroadcastStore((s) => s.activeLowerThirdId);
  const tickerEnabled = useBroadcastStore((s) => s.tickerEnabled);
  const tickerText = useBroadcastStore((s) => s.tickerText);
  const showBugEnabled = useBroadcastStore((s) => s.showBugEnabled);
  const reconcileSceneSources = useBroadcastStore((s) => s.reconcileSceneSources);

  const blankedSourceIds = useDirectorStore((s) => s.blankedSourceIds);
  const mutedPeerIds = useDirectorStore((s) => s.mutedPeerIds);
  const peerVolumes = useDirectorStore((s) => s.peerVolumes);
  const soloedPeerIds = useDirectorStore((s) => s.soloedPeerIds);

  const videoEffectsBySource = useEffectsStore((s) => s.videoBySourceId);
  const audioEffects = useEffectsStore((s) => s.audio);
  const setAutoLightLift = useEffectsStore((s) => s.setAutoLightLift);

  const rtmpAccounts = useRtmpStore((s) => s.accounts);
  const rtmpBitrateKbps = useRtmpStore((s) => s.videoBitrateKbps);
  const recordProgramMaster = useRtmpStore((s) => s.recordProgramMaster);
  const isLiveRtmp = useRtmpStore((s) => s.isLive);
  const setRtmpLiveState = useRtmpStore((s) => s.setLiveState);
  const setRtmpTargetError = useRtmpStore((s) => s.setTargetError);
  const setFfmpegAvailable = useRtmpStore((s) => s.setFfmpegAvailable);

  // Governance (Remote Managers & Local MCP Server) + Live Viewer Chat Stores
  const managerPeerIds = useGovernanceStore((s) => s.managerPeerIds);
  const managerPermissions = useGovernanceStore((s) => s.managerPermissions);
  const remoteControlPaused = useGovernanceStore((s) => s.remoteControlPaused);
  const mcpEnabled = useGovernanceStore((s) => s.mcpEnabled);
  const mcpToken = useGovernanceStore((s) => s.mcpToken);
  const isLocalManager = useGovernanceStore((s) => s.isLocalManager);
  const grantedManagerPermissions = useGovernanceStore((s) => s.grantedManagerPermissions);
  const remoteDirectorSnapshot = useGovernanceStore((s) => s.remoteDirectorSnapshot);

  const streamChatMessages = useStreamChatStore((s) => s.messages);
  const pinnedChatMessage = useStreamChatStore((s) => s.pinnedMessage);
  const chatSceneSourceEnabled = useStreamChatStore((s) => s.chatSceneSourceEnabled);
  const twitchChannel = useStreamChatStore((s) => s.twitchChannel);
  const twitchState = useStreamChatStore((s) => s.twitchState);
  const youtubeTarget = useStreamChatStore((s) => s.youtubeTarget);
  const youtubeState = useStreamChatStore((s) => s.youtubeState);

  // Custom Broadcast Sources (Local Video/B-Roll, Slide Deck, Live Agenda & Broadcast Timer)
  const mediaEnabled = useCustomSourcesStore((s) => s.mediaEnabled);
  const mediaClips = useCustomSourcesStore((s) => s.mediaClips);
  const activeMediaClipId = useCustomSourcesStore((s) => s.activeMediaClipId);
  const mediaPlaying = useCustomSourcesStore((s) => s.mediaPlaying);
  const mediaLoop = useCustomSourcesStore((s) => s.mediaLoop);
  const mediaMuted = useCustomSourcesStore((s) => s.mediaMuted);
  const mediaVolume = useCustomSourcesStore((s) => s.mediaVolume);
  const mediaMixToBroadcast = useCustomSourcesStore((s) => s.mediaMixToBroadcast);
  const mediaAutoPlayOnStage = useCustomSourcesStore((s) => s.mediaAutoPlayOnStage);
  const mediaSeekNonce = useCustomSourcesStore((s) => s.mediaSeekNonce);
  const mediaSeekTargetSec = useCustomSourcesStore((s) => s.mediaSeekTargetSec);

  const slidesEnabled = useCustomSourcesStore((s) => s.slidesEnabled);
  const slides = useCustomSourcesStore((s) => s.slides);
  const activeSlideIndex = useCustomSourcesStore((s) => s.activeSlideIndex);
  const slideFitMode = useCustomSourcesStore((s) => s.slideFitMode);
  const showSlideNumber = useCustomSourcesStore((s) => s.showSlideNumber);

  const agendaEnabled = useCustomSourcesStore((s) => s.agendaEnabled);
  const agendaTitle = useCustomSourcesStore((s) => s.agendaTitle);
  const showAgendaList = useCustomSourcesStore((s) => s.showAgendaList);
  const showBroadcastTimer = useCustomSourcesStore((s) => s.showBroadcastTimer);
  const agendaItems = useCustomSourcesStore((s) => s.agendaItems);
  const timerMode = useCustomSourcesStore((s) => s.timerMode);
  const timerDurationSec = useCustomSourcesStore((s) => s.timerDurationSec);
  const timerRemainingSec = useCustomSourcesStore((s) => s.timerRemainingSec);
  const timerElapsedSec = useCustomSourcesStore((s) => s.timerElapsedSec);
  const timerRunning = useCustomSourcesStore((s) => s.timerRunning);

  // Mutable Engine Refs
  const audioBusRef = useRef<StudioAudioBus | null>(null);
  const signalRef = useRef<RoomSignalingService | null>(null);
  const irohSignalRef = useRef<IrohSignalBridge | null>(null);
  const meshRef = useRef<HybridTransportCoordinator | null>(null);
  const compositorRef = useRef<ProgramCompositor | null>(null);
  const rtmpClientRef = useRef<RtmpBridgeClient | null>(null);
  const recorderRef = useRef<DualTrackLocalRecorder | null>(null);
  const streamChatEngineRef = useRef<StreamChatEngine | null>(null);
  const chatCanvasRef = useRef<LiveChatCanvasSource | null>(null);
  const mediaSourceRef = useRef<LocalMediaVideoSource | null>(null);
  const slideDeckCanvasRef = useRef<SlideDeckCanvasSource | null>(null);
  const agendaBoardCanvasRef = useRef<AgendaTimerCanvasSource | null>(null);
  const lastMediaSeekNonceRef = useRef(0);
  const prevCustomStreamsRef = useRef<{ media: boolean; slides: boolean; agenda: boolean }>({
    media: false,
    slides: false,
    agenda: false,
  });
  const mcpBridgeRef = useRef<McpHostBridgeClient | null>(null);
  const videoPipelinesRef = useRef<Map<string, VideoEffectPipeline>>(new Map());
  const primaryRawStreamRef = useRef<MediaStream | null>(null);
  const localSourcesRef = useRef<MediaSourceItem[]>([]);
  const recStartPerfRef = useRef<number>(0);
  const activeSessionRef = useRef<StudioSession | null>(null);
  const recordingStateRef = useRef<RecordingState>('idle');
  const displayNameRef = useRef(displayName);
  const roleRef = useRef(role);
  const pendingIrohHostTicketRef = useRef<string | null>(pendingIrohHostTicket);
  const pendingManagerTokenRef = useRef<string | null>(pendingManagerToken);
  const roomCallModeRef = useRef<RoomCallMode>(roomCallMode);
  const directorSnapshotVersionRef = useRef(0);
  const syncedManagersRef = useRef<Set<string>>(new Set());
  const getControlBusContextRef = useRef<() => ControlBusRuntimeContext>(() => {
    throw new Error('ControlBus not initialized');
  });
  const broadcastDirectorSnapshotRef = useRef<() => void>(() => {});
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  activeSessionRef.current = activeSession;
  recordingStateRef.current = recordingState;
  localSourcesRef.current = localSources;
  displayNameRef.current = displayName;
  roleRef.current = role;
  pendingIrohHostTicketRef.current = pendingIrohHostTicket;
  pendingManagerTokenRef.current = pendingManagerToken;
  roomCallModeRef.current = roomCallMode;

  const getAudioLevelDb = useCallback(
    () => audioBusRef.current?.getAudioLevelDb() ?? -60,
    []
  );

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3600);
  }, []);

  const logCommand = useCallback((_direction: 'out' | 'in' | 'local', _summary: string) => {
    // Kept as lightweight no-op hook after Native Stack tab removal
  }, []);

  // Startup Launcher callbacks — always route through Green Room for camera & mic check
  const handleStartAsHostFromHome = useCallback(
    (nextTitle: string, nextCode: string) => {
      const cleanTitle = nextTitle.trim() || 'Live Studio';
      const cleanCode = nextCode.trim().toUpperCase() || roomCode;
      setRole('host');
      useGovernanceStore.getState().resetRemoteManagerSession();
      setRoomTitle(cleanTitle);
      setRoomCode(cleanCode);
      try {
        sessionStorage.setItem('fieldcast_room_code', cleanCode);
      } catch {
        // ignore storage restrictions
      }
      useConnectionHistoryStore.getState().recordConnection({
        role: 'host',
        roomTitle: cleanTitle,
        roomCode: cleanCode,
      });
      setView('greenroom');
    },
    [roomCode]
  );

  const handleStartAsGuestFromHome = useCallback((joinInput: string) => {
    setRole('guest');
    useGovernanceStore.getState().resetRemoteManagerSession();
    setGreenRoomGuestTarget(joinInput.trim());
    setView('greenroom');
  }, []);

  const handleRejoinHistoryEntry = useCallback((entry: ConnectionHistoryEntry) => {
    if (entry.role === 'host') {
      setRole('host');
      useGovernanceStore.getState().resetRemoteManagerSession();
      setRoomTitle(entry.roomTitle);
      setRoomCode(entry.roomCode);
      try {
        sessionStorage.setItem('fieldcast_room_code', entry.roomCode);
      } catch {
        // ignore
      }
      setView('greenroom');
    } else {
      setRole('guest');
      useGovernanceStore.getState().resetRemoteManagerSession();
      setPendingManagerToken(entry.managerToken || null);
      pendingManagerTokenRef.current = entry.managerToken || null;
      setGreenRoomGuestTarget(entry.irohTicket || entry.roomCode);
      setView('greenroom');
    }
  }, []);

  const handleSelectLanPeerFromHome = useCallback((peer: LanAnnouncement) => {
    setRole('guest');
    useGovernanceStore.getState().resetRemoteManagerSession();
    setGreenRoomGuestTarget(peer.irohTicket || peer.roomCode);
    setView('greenroom');
  }, []);

  const handleDisconnectPeer = useCallback(
    (peerId: string) => {
      const target = peers.find((p) => p.peerId === peerId);
      const sourceIds = target ? target.sources.map((s) => s.sourceId) : [];
      meshRef.current?.disconnectPeer(peerId);
      useDirectorStore.getState().clearPeerOverrides(peerId, sourceIds);
      useGovernanceStore.getState().setPeerManager(peerId, false);
      syncedManagersRef.current.delete(peerId);
      notify(target ? `Disconnected ${target.displayName}.` : 'Disconnected peer.');
    },
    [notify, peers]
  );

  const handleLeaveCall = useCallback(() => {
    for (const p of peers) {
      meshRef.current?.disconnectPeer(p.peerId);
    }
    useDirectorStore.getState().resetAll();
    useGovernanceStore.getState().resetRemoteManagerSession();
    setPendingIrohHostTicket(null);
    setPendingManagerToken(null);
    setRoomCallMode('meeting');
    setRoomRoster([]);
    setView('greenroom');
    notify(roleRef.current === 'host' ? 'Ended the call and returned to Green Room.' : 'Left the call.');
  }, [notify, peers]);

  const handleChangeRoomCallMode = useCallback(
    (nextMode: RoomCallMode) => {
      if (roleRef.current !== 'host') return;
      setRoomCallMode(nextMode);
      roomCallModeRef.current = nextMode;
      meshRef.current?.broadcastCommand({
        type: 'room:call_mode',
        mode: nextMode,
        hostName: displayNameRef.current || 'Host',
      });
      notify(
        nextMode === 'streaming'
          ? 'Switched participants to Streaming Only (bandwidth saver).'
          : 'Switched participants back to Meeting View.'
      );
    },
    [notify]
  );

  // Combined allSources roster for Host Scene Switching & People Director Console
  const allSources = useMemo<MediaSourceItem[]>(() => {
    const localUpdated = localSources.map((s) => ({
      ...s,
      ownerName: displayName || 'You',
      ownerRole: role,
      muted: micMuted,
      cameraOff: s.kind === 'camera' && s.sourceId === 'local-cam-1' ? cameraOff : s.cameraOff,
      videoBlanked: Boolean(blankedSourceIds[s.sourceId]),
    }));
    const chatBoxSources: MediaSourceItem[] =
      role === 'host' && chatSceneSourceEnabled && chatSceneStream
        ? [
            {
              sourceId: 'local-chat-box',
              streamId: chatSceneStream.id,
              ownerPeerId: localPeerId,
              ownerName: displayName || 'Studio',
              ownerRole: 'host',
              kind: 'chat',
              label: 'Live Stream Chat',
              stream: chatSceneStream,
              isLocal: true,
              muted: true,
              cameraOff: false,
              videoBlanked: Boolean(blankedSourceIds['local-chat-box']),
            },
          ]
        : [];
    const customBroadcastSources: MediaSourceItem[] = [];
    if (role === 'host' && mediaEnabled && mediaSourceStream) {
      const activeClip = mediaClips.find((c) => c.id === activeMediaClipId);
      customBroadcastSources.push({
        sourceId: CUSTOM_SOURCE_IDS.media,
        streamId: mediaSourceStream.id,
        ownerPeerId: localPeerId,
        ownerName: displayName || 'Studio',
        ownerRole: 'host',
        kind: 'media',
        label: activeClip ? activeClip.name : 'Video Player',
        stream: mediaSourceStream,
        isLocal: true,
        muted: mediaMuted || !mediaMixToBroadcast,
        cameraOff: false,
        videoBlanked: Boolean(blankedSourceIds[CUSTOM_SOURCE_IDS.media]),
      });
    }
    if (role === 'host' && slidesEnabled && slideDeckStream) {
      customBroadcastSources.push({
        sourceId: CUSTOM_SOURCE_IDS.slides,
        streamId: slideDeckStream.id,
        ownerPeerId: localPeerId,
        ownerName: displayName || 'Studio',
        ownerRole: 'host',
        kind: 'slides',
        label: slides.length > 0 ? `Slides (${activeSlideIndex + 1}/${slides.length})` : 'Slide Deck',
        stream: slideDeckStream,
        isLocal: true,
        muted: true,
        cameraOff: false,
        videoBlanked: Boolean(blankedSourceIds[CUSTOM_SOURCE_IDS.slides]),
      });
    }
    if (role === 'host' && agendaEnabled && agendaBoardStream) {
      customBroadcastSources.push({
        sourceId: CUSTOM_SOURCE_IDS.agenda,
        streamId: agendaBoardStream.id,
        ownerPeerId: localPeerId,
        ownerName: displayName || 'Studio',
        ownerRole: 'host',
        kind: 'agenda',
        label: agendaTitle || 'Live Agenda',
        stream: agendaBoardStream,
        isLocal: true,
        muted: true,
        cameraOff: false,
        videoBlanked: Boolean(blankedSourceIds[CUSTOM_SOURCE_IDS.agenda]),
      });
    }
    const remoteSources = peers.flatMap((p) =>
      p.sources.map((s) => ({
        ...s,
        muted: Boolean(mutedPeerIds[s.ownerPeerId]) || Boolean(s.muted),
        videoBlanked: Boolean(blankedSourceIds[s.sourceId]),
      }))
    );
    return [...localUpdated, ...chatBoxSources, ...customBroadcastSources, ...remoteSources];
  }, [
    localSources,
    peers,
    displayName,
    role,
    micMuted,
    cameraOff,
    blankedSourceIds,
    mutedPeerIds,
    chatSceneSourceEnabled,
    chatSceneStream,
    mediaEnabled,
    mediaSourceStream,
    mediaClips,
    activeMediaClipId,
    mediaMuted,
    mediaMixToBroadcast,
    slidesEnabled,
    slideDeckStream,
    slides.length,
    activeSlideIndex,
    agendaEnabled,
    agendaBoardStream,
    agendaTitle,
    localPeerId,
  ]);

  const primaryLocalCam = useMemo(
    () => localSources.find((s) => s.sourceId === 'local-cam-1') || localSources.find((s) => s.kind === 'camera') || null,
    [localSources]
  );

  // Sync VDO.Ninja-style People Director audio overrides (Mute, 0-200% Volume, Host-Only Solo) into StudioAudioBus
  useEffect(() => {
    const bus = audioBusRef.current;
    if (!bus) return;
    const trackedPeerIds = new Set<string>([
      ...peers.map((p) => p.peerId),
      ...Object.keys(mutedPeerIds),
      ...Object.keys(peerVolumes),
    ]);
    for (const peerId of trackedPeerIds) {
      bus.setRemotePeerMix(peerId, {
        muted: Boolean(mutedPeerIds[peerId]),
        volume: peerVolumes[peerId] ?? 1,
      });
    }
    const soloList = Object.entries(soloedPeerIds)
      .filter(([, active]) => active)
      .map(([peerId]) => peerId);
    bus.setSoloPeerIds(soloList);
  }, [peers, mutedPeerIds, peerVolumes, soloedPeerIds]);

  // Live OS color-scheme listener + Tailwind v4 `.dark` class sync on <html>
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const shouldBeDark = resolveIsDark(themeMode, systemPrefersDark);
    root.classList.toggle('dark', shouldBeDark);
  }, [themeMode, systemPrefersDark]);

  // Host broadcasts lightweight room participant roster & active call mode to Guests
  useEffect(() => {
    if (role !== 'host' || peers.length === 0) return;
    const hostCameras = localSources.filter((s) => s.kind === 'camera').length;
    const hostScreens = localSources.filter((s) => s.kind === 'screen').length;
    const roster: RoomRosterEntry[] = [
      {
        peerId: localPeerId,
        displayName: displayName || 'Studio Host',
        role: 'host',
        micMuted,
        cameraOff,
        cameraCount: hostCameras,
        screenCount: hostScreens,
      },
      ...peers.map((p) => ({
        peerId: p.peerId,
        displayName: p.displayName,
        role: p.role,
        isManager: Boolean(managerPeerIds[p.peerId]),
        micMuted: Boolean(mutedPeerIds[p.peerId] || p.micMuted),
        cameraOff: Boolean(p.cameraOff),
        cameraCount: p.sources.filter((s) => s.kind === 'camera').length,
        screenCount: p.sources.filter((s) => s.kind === 'screen').length,
        protocol: p.protocol,
      })),
    ];
    meshRef.current?.broadcastCommand({ type: 'room:roster', participants: roster });
    meshRef.current?.broadcastCommand({
      type: 'room:call_mode',
      mode: roomCallMode,
      hostName: displayName || 'Host',
    });
  }, [
    role,
    peers,
    localSources,
    localPeerId,
    displayName,
    micMuted,
    cameraOff,
    managerPeerIds,
    mutedPeerIds,
    roomCallMode,
  ]);

  useEffect(() => {
    localStorage.setItem('fc_room', roomTitle);
  }, [roomTitle]);

  // Reconcile Broadcast Scene rosters whenever local or remote sources change
  useEffect(() => {
    reconcileSceneSources(allSources);
  }, [allSources, reconcileSceneSources]);

  // Sync Guest local sources into P2PStudioMesh (triggers dynamic multi-stream renegotiation if needed)
  useEffect(() => {
    meshRef.current?.syncLocalSources(localSources);
  }, [localSources]);

  // Sync on-device Audio DSP settings into StudioAudioBus
  useEffect(() => {
    audioBusRef.current?.applyEffects(audioEffects);
  }, [audioEffects]);

  // Lazily instantiate, update, pause, or bypass per-camera VideoEffectPipelines
  useEffect(() => {
    const streamUpdates = new Map<string, MediaStream>();

    for (const src of localSourcesRef.current) {
      if (src.kind !== 'camera' || !src.rawStream || src.rawStream.getVideoTracks().length === 0) {
        continue;
      }
      const cfg = videoEffectsBySource[src.sourceId] || createDefaultVideoSettings('natural');
      const needsPipeline = isVideoEffectActive(cfg);
      const existingPipe = videoPipelinesRef.current.get(src.sourceId);
      const isPaused = src.sourceId === 'local-cam-1' ? cameraOff : Boolean(src.cameraOff);

      if (needsPipeline) {
        let pipe = existingPipe;
        if (!pipe) {
          pipe = new VideoEffectPipeline(src.sourceId, src.rawStream, cfg, (liftPct) =>
            setAutoLightLift(src.sourceId, liftPct)
          );
          videoPipelinesRef.current.set(src.sourceId, pipe);
        } else {
          pipe.updateSettings(cfg);
        }
        pipe.setPaused(isPaused);
        const targetStream = pipe.getProcessedStream();
        if (src.stream !== targetStream) {
          streamUpdates.set(src.sourceId, targetStream);
        }
      } else {
        if (existingPipe) {
          existingPipe.dispose();
          videoPipelinesRef.current.delete(src.sourceId);
        }
        if (src.stream !== src.rawStream) {
          streamUpdates.set(src.sourceId, src.rawStream);
        }
      }
    }

    if (streamUpdates.size > 0) {
      setLocalSources((prev) =>
        prev.map((s) => {
          const next = streamUpdates.get(s.sourceId);
          return next ? { ...s, stream: next, streamId: next.id } : s;
        })
      );
    }
  }, [videoEffectsBySource, cameraOff, setAutoLightLift]);

  // Activate Host ProgramCompositor strictly on-demand (0 fps & 0 canvas work when idle)
  // In 'streaming' (Streaming Only) call mode, suppress outbound return video to Guests to save bandwidth
  // while keeping ProgramCompositor active for RTMP / Master Recording and Mix-Minus audio live.
  useEffect(() => {
    const compositor = compositorRef.current;
    if (!compositor) return;
    const sendReturnVideo = role === 'host' && peers.length > 0 && roomCallMode === 'meeting';
    const compositorNeeded =
      role === 'host' &&
      (sendReturnVideo ||
        isLiveRtmp ||
        (recordingState === 'recording' && recordProgramMaster));
    compositor.setActive(compositorNeeded);
    if (sendReturnVideo) {
      meshRef.current?.setProgramReturnStream(compositor.getStream());
    } else {
      meshRef.current?.setProgramReturnStream(null);
    }
  }, [role, peers.length, roomCallMode, isLiveRtmp, recordingState, recordProgramMaster]);

  // On-demand Live Chat Box Canvas Source (`kind: 'chat'`) for Scene Layouts
  useEffect(() => {
    if (role === 'host' && chatSceneSourceEnabled) {
      if (!chatCanvasRef.current) {
        chatCanvasRef.current = new LiveChatCanvasSource(640, 720);
      }
      setChatSceneStream(chatCanvasRef.current.getStream());
    } else {
      if (chatCanvasRef.current) {
        chatCanvasRef.current.dispose();
        chatCanvasRef.current = null;
      }
      setChatSceneStream(null);
    }
  }, [role, chatSceneSourceEnabled]);

  useEffect(() => {
    if (!chatCanvasRef.current) return;
    const parts: string[] = [];
    if (twitchState === 'connected' && twitchChannel) parts.push(`#${twitchChannel}`);
    if (youtubeState === 'connected' && youtubeTarget) parts.push('YouTube Live');
    const summary = parts.length > 0 ? parts.join(' · ') : 'Twitch & YouTube';
    chatCanvasRef.current.update(streamChatMessages, summary);
  }, [streamChatMessages, twitchState, twitchChannel, youtubeState, youtubeTarget, chatSceneStream]);

  // On-demand Local Video & B-Roll Player Source (`kind: 'media'`) + StudioAudioBus routing
  useEffect(() => {
    if (role === 'host' && mediaEnabled) {
      if (!mediaSourceRef.current) {
        const src = new LocalMediaVideoSource({
          onClockUpdate: (cur, dur) => {
            useCustomSourcesStore.getState().updateMediaPlaybackClock(cur, dur);
          },
          onDurationReady: (clipId, dur) => {
            useCustomSourcesStore.getState().updateClipDuration(clipId, dur);
          },
          onEnded: () => {
            useCustomSourcesStore.getState().setMediaPlaying(false);
          },
        });
        mediaSourceRef.current = src;
        audioBusRef.current?.attachMediaElement(src.getVideoElement());
      }
      setMediaSourceStream(mediaSourceRef.current.getStream());
    } else {
      if (mediaSourceRef.current) {
        mediaSourceRef.current.dispose();
        mediaSourceRef.current = null;
      }
      audioBusRef.current?.attachMediaElement(null);
      setMediaSourceStream(null);
    }
  }, [role, mediaEnabled]);

  useEffect(() => {
    const src = mediaSourceRef.current;
    if (!src) return;
    const clip = mediaClips.find((c) => c.id === activeMediaClipId) || null;
    src.loadClip(clip?.id ?? null, clip?.name ?? '', clip?.objectUrl ?? null);
  }, [mediaClips, activeMediaClipId, mediaSourceStream]);

  useEffect(() => {
    const src = mediaSourceRef.current;
    if (!src) return;
    const forceSeek = mediaSeekNonce !== lastMediaSeekNonceRef.current;
    lastMediaSeekNonceRef.current = mediaSeekNonce;
    src.syncPlayback({
      playing: mediaPlaying,
      loop: mediaLoop,
      seekTargetSec: mediaSeekTargetSec,
      forceSeek,
    });
  }, [mediaPlaying, mediaLoop, mediaSeekNonce, mediaSeekTargetSec, activeMediaClipId, mediaSourceStream]);

  useEffect(() => {
    audioBusRef.current?.setMediaPlaybackAudio({
      volume: mediaVolume,
      muted: mediaMuted,
      mixToBroadcast: mediaMixToBroadcast,
    });
  }, [mediaVolume, mediaMuted, mediaMixToBroadcast, mediaSourceStream]);

  // On-demand Image & PDF Slide Deck Source (`kind: 'slides'`)
  useEffect(() => {
    if (role === 'host' && slidesEnabled) {
      if (!slideDeckCanvasRef.current) {
        slideDeckCanvasRef.current = new SlideDeckCanvasSource(1280, 720);
      }
      setSlideDeckStream(slideDeckCanvasRef.current.getStream());
    } else {
      if (slideDeckCanvasRef.current) {
        slideDeckCanvasRef.current.dispose();
        slideDeckCanvasRef.current = null;
      }
      setSlideDeckStream(null);
    }
  }, [role, slidesEnabled]);

  useEffect(() => {
    slideDeckCanvasRef.current?.update(slides, activeSlideIndex, slideFitMode, showSlideNumber);
  }, [slides, activeSlideIndex, slideFitMode, showSlideNumber, slideDeckStream]);

  // On-demand Live Agenda & Broadcast Timer Source (`kind: 'agenda'`)
  useEffect(() => {
    if (role === 'host' && agendaEnabled) {
      if (!agendaBoardCanvasRef.current) {
        agendaBoardCanvasRef.current = new AgendaTimerCanvasSource(1280, 720);
      }
      setAgendaBoardStream(agendaBoardCanvasRef.current.getStream());
    } else {
      if (agendaBoardCanvasRef.current) {
        agendaBoardCanvasRef.current.dispose();
        agendaBoardCanvasRef.current = null;
      }
      setAgendaBoardStream(null);
    }
  }, [role, agendaEnabled]);

  useEffect(() => {
    agendaBoardCanvasRef.current?.paint({
      title: agendaTitle,
      showAgenda: showAgendaList,
      showTimer: showBroadcastTimer,
      items: agendaItems,
      timerMode,
      timerRemainingSec,
      timerElapsedSec,
      timerRunning,
    });
  }, [
    agendaTitle,
    showAgendaList,
    showBroadcastTimer,
    agendaItems,
    timerMode,
    timerRemainingSec,
    timerElapsedSec,
    timerRunning,
    agendaBoardStream,
  ]);

  // 1 Hz Broadcast Timer tick (only active while timer is running or Agenda Board is in live Clock mode)
  useEffect(() => {
    const needsTick =
      (timerRunning && timerMode !== 'clock') ||
      (role === 'host' && agendaEnabled && timerMode === 'clock');
    if (!needsTick) return;
    const id = setInterval(() => {
      const st = useCustomSourcesStore.getState();
      if (st.timerRunning && st.timerMode !== 'clock') {
        st.tickTimer();
      } else if (agendaBoardCanvasRef.current && st.timerMode === 'clock') {
        agendaBoardCanvasRef.current.paint({
          title: st.agendaTitle,
          showAgenda: st.showAgendaList,
          showTimer: st.showBroadcastTimer,
          items: st.agendaItems,
          timerMode: st.timerMode,
          timerRemainingSec: st.timerRemainingSec,
          timerElapsedSec: st.timerElapsedSec,
          timerRunning: st.timerRunning,
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [role, agendaEnabled, timerRunning, timerMode]);

  // Auto-pin newly enabled custom broadcast sources into the active non-slate scene once their stream mounts
  useEffect(() => {
    if (role !== 'host') return;
    const prev = prevCustomStreamsRef.current;
    const newlyMounted: string[] = [];
    const curMedia = Boolean(mediaSourceStream);
    const curSlides = Boolean(slideDeckStream);
    const curAgenda = Boolean(agendaBoardStream);
    if (curMedia && !prev.media) newlyMounted.push(CUSTOM_SOURCE_IDS.media);
    if (curSlides && !prev.slides) newlyMounted.push(CUSTOM_SOURCE_IDS.slides);
    if (curAgenda && !prev.agenda) newlyMounted.push(CUSTOM_SOURCE_IDS.agenda);
    prevCustomStreamsRef.current = { media: curMedia, slides: curSlides, agenda: curAgenda };

    if (newlyMounted.length === 0) return;
    const bState = useBroadcastStore.getState();
    const active = bState.scenes.find((s) => s.id === bState.activeSceneId);
    if (!active || active.isSlate) return;
    for (const sourceId of newlyMounted) {
      const latestScene = useBroadcastStore
        .getState()
        .scenes.find((s) => s.id === active.id);
      if (latestScene && !latestScene.pinnedSourceIds.includes(sourceId)) {
        useBroadcastStore.getState().toggleSourceInScene(active.id, sourceId, allSources);
      }
    }
  }, [role, mediaSourceStream, slideDeckStream, agendaBoardStream, allSources]);

  // Keep Host ProgramCompositor synced with active scene, sources, overlays, viewer spotlight, and recording/live state
  useEffect(() => {
    if (!compositorRef.current) return;
    const activeScene = scenes.find((s) => s.id === activeSceneId) || scenes[0];
    if (!activeScene) return;
    const activeLowerThird = lowerThirds.find((l) => l.id === activeLowerThirdId) || null;
    compositorRef.current.updateState({
      scene: activeScene,
      sources: allSources,
      roomTitle: roomTitle || 'Fieldcast Studio',
      isRecording: recordingState === 'recording',
      isLive: isLiveRtmp,
      activeLowerThird,
      pinnedChatMessage,
      tickerEnabled,
      tickerText,
      showBugEnabled,
      transitionMode,
      slateCountdownRemainingSec: activeScene.countdownSec || 300,
    });
  }, [
    scenes,
    activeSceneId,
    allSources,
    roomTitle,
    recordingState,
    isLiveRtmp,
    lowerThirds,
    activeLowerThirdId,
    pinnedChatMessage,
    tickerEnabled,
    tickerText,
    showBugEnabled,
    transitionMode,
  ]);

  // Acquire primary local camera + mic with 3-tier constraint fallback cascade
  // (48kHz raw -> video + relaxed audio for Android WebView -> relaxed audio-only)
  const acquireMedia = useCallback(
    async (camId = selectedCameraId, micId = selectedMicId) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaPermissionState('denied');
        setMediaError('Browser media capture API is unavailable in this context.');
        return;
      }
      setMediaError(null);
      setMediaPermissionState('requesting');
      const preset = QUALITY_PRESETS[qualityPreset];

      const audioConstraints: MediaTrackConstraints = {
        deviceId: micId ? { exact: micId } : undefined,
        sampleRate: { ideal: 48_000 },
        channelCount: { ideal: 1 },
        echoCancellation: !rawStudioAudio,
        noiseSuppression: !rawStudioAudio,
        autoGainControl: !rawStudioAudio,
      };

      const videoConstraints: boolean | MediaTrackConstraints = preset.videoEnabled
        ? {
            deviceId: camId ? { exact: camId } : undefined,
            width: { ideal: preset.videoWidth },
            height: { ideal: preset.videoHeight },
            frameRate: { ideal: preset.frameRate },
          }
        : false;

      try {
        if (primaryRawStreamRef.current) {
          primaryRawStreamRef.current.getTracks().forEach((t) => t.stop());
        }

        let rawStream: MediaStream;
        let usedAudioFallback = false;
        let usedRelaxedAudio = false;

        try {
          rawStream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: videoConstraints,
          });
        } catch (firstErr) {
          // Do not fall through if the user/OS explicitly denied permission.
          if (firstErr instanceof DOMException && firstErr.name === 'NotAllowedError') {
            throw firstErr;
          }

          // Tier 2 (Android WebView & strict hardware drivers): keep video, relax audio constraints.
          try {
            rawStream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: preset.videoEnabled
                ? camId
                  ? { deviceId: { ideal: camId } }
                  : true
                : false,
            });
            usedRelaxedAudio = true;
          } catch (secondErr) {
            if (secondErr instanceof DOMException && secondErr.name === 'NotAllowedError') {
              throw secondErr;
            }
            // Tier 3: audio-only relaxed capture.
            rawStream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: false,
            });
            usedAudioFallback = true;
          }
        }

        rawStream.getAudioTracks().forEach((t) => {
          t.enabled = !micMuted;
        });
        rawStream.getVideoTracks().forEach((t) => {
          t.enabled = !cameraOff;
        });

        primaryRawStreamRef.current = rawStream;

        if (!audioBusRef.current) {
          audioBusRef.current = new StudioAudioBus();
        }
        audioBusRef.current.attachMicrophone(rawStream);
        audioBusRef.current.setMicMuted(micMuted);
        audioBusRef.current.applyEffects(useEffectsStore.getState().audio);

        // Pass raw hardware camera straight through unless on-device video effects are active
        let processedStream: MediaStream = rawStream;
        const initSettings = useEffectsStore.getState().getVideoSettings('local-cam-1');
        const existingPipe = videoPipelinesRef.current.get('local-cam-1');
        if (rawStream.getVideoTracks().length > 0 && isVideoEffectActive(initSettings)) {
          if (existingPipe) {
            existingPipe.setRawStream(rawStream);
            existingPipe.updateSettings(initSettings);
            existingPipe.setPaused(cameraOff);
            processedStream = existingPipe.getProcessedStream();
          } else {
            const pipe = new VideoEffectPipeline(
              'local-cam-1',
              rawStream,
              initSettings,
              (liftPct) => setAutoLightLift('local-cam-1', liftPct)
            );
            pipe.setPaused(cameraOff);
            videoPipelinesRef.current.set('local-cam-1', pipe);
            processedStream = pipe.getProcessedStream();
          }
        } else if (existingPipe) {
          existingPipe.dispose();
          videoPipelinesRef.current.delete('local-cam-1');
        }

        const activeVidId = rawStream.getVideoTracks()[0]?.getSettings().deviceId || camId;
        const activeAudId = rawStream.getAudioTracks()[0]?.getSettings().deviceId || micId;

        const primarySource: MediaSourceItem = {
          sourceId: 'local-cam-1',
          streamId: processedStream.id,
          ownerPeerId: localPeerId,
          ownerName: displayNameRef.current || 'You',
          ownerRole: roleRef.current,
          kind: 'camera',
          label: 'Primary Camera',
          stream: processedStream,
          rawStream,
          isLocal: true,
          deviceId: activeVidId,
          muted: micMuted,
          cameraOff: cameraOff || !preset.videoEnabled || usedAudioFallback,
        };

        setLocalSources((prev) => {
          const extras = prev.filter((s) => s.sourceId !== 'local-cam-1');
          return [primarySource, ...extras];
        });

        try {
          localStorage.setItem('fc_media_granted', '1');
        } catch {
          // ignore storage restrictions
        }

        if (usedAudioFallback && preset.videoEnabled) {
          setMediaPermissionState('fallback-audio');
          setMediaError(
            'Camera unavailable or busy — running in relaxed audio-only studio mode.'
          );
        } else {
          setMediaPermissionState('granted');
          if (usedRelaxedAudio) {
            notify('Using OS-managed audio constraints for hardware compatibility.');
          }
        }

        const devices = await navigator.mediaDevices.enumerateDevices();
        setCameras(devices.filter((d) => d.kind === 'videoinput'));
        setMicrophones(devices.filter((d) => d.kind === 'audioinput'));

        if (activeVidId && !camId) setSelectedCameraId(activeVidId);
        if (activeAudId && !micId) setSelectedMicId(activeAudId);
      } catch (err) {
        const denied = err instanceof DOMException && err.name === 'NotAllowedError';
        setMediaPermissionState('denied');
        if (denied) {
          try {
            localStorage.removeItem('fc_media_granted');
          } catch {
            // ignore
          }
        }
        setMediaError(
          denied
            ? 'Permission denied: allow camera/microphone access for Fieldcast (system/browser settings), then retry.'
            : err instanceof Error
              ? err.message
              : 'Camera/microphone permission was denied. Check browser site permissions and retry.'
        );
      }
    },
    [
      qualityPreset,
      rawStudioAudio,
      selectedCameraId,
      selectedMicId,
      micMuted,
      cameraOff,
      localPeerId,
      setAutoLightLift,
      notify,
    ]
  );

  const handleResetMediaPermissions = useCallback(async () => {
    try {
      const reset = await invokeTauriCommand<boolean>('reset_media_permissions');
      if (reset) {
        notify('Cleared cached WebKitGTK media permission state. Retrying device access...');
      }
    } catch {
      // ignore if unavailable
    }
    await acquireMedia();
  }, [acquireMedia, notify]);

  // Add an additional local camera (Camera 2, overhead cam, etc.) with its own on-device VideoEffectPipeline
  const handleAddExtraCamera = useCallback(
    async (deviceId: string, label: string) => {
      try {
        const raw = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        const sourceId = `local-cam-${crypto.randomUUID().slice(0, 5)}`;
        const initSettings = useEffectsStore.getState().getVideoSettings(sourceId);
        let processed: MediaStream = raw;
        if (isVideoEffectActive(initSettings)) {
          const pipe = new VideoEffectPipeline(sourceId, raw, initSettings, (liftPct) =>
            setAutoLightLift(sourceId, liftPct)
          );
          videoPipelinesRef.current.set(sourceId, pipe);
          processed = pipe.getProcessedStream();
        }

        const item: MediaSourceItem = {
          sourceId,
          streamId: processed.id,
          ownerPeerId: localPeerId,
          ownerName: displayNameRef.current || 'You',
          ownerRole: roleRef.current,
          kind: 'camera',
          label: label.slice(0, 26),
          stream: processed,
          rawStream: raw,
          isLocal: true,
          deviceId,
        };
        setLocalSources((prev) => [...prev, item]);
        notify(`Attached extra camera: ${item.label}`);
      } catch {
        notify('Could not open secondary camera device.');
      }
    },
    [localPeerId, notify, setAutoLightLift]
  );

  // Add a Screen / Window Share source (supports multiple screens per user!)
  const handleAddScreenShare = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      notify('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: false,
      });
      const existingScreenCount = localSourcesRef.current.filter((s) => s.kind === 'screen').length;
      const sourceId = `local-scr-${crypto.randomUUID().slice(0, 5)}`;
      const label = `Screen ${existingScreenCount + 1}`;
      const track = screen.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          setLocalSources((prev) => prev.filter((s) => s.sourceId !== sourceId));
          recorderRef.current?.attachScreenStream(null);
        };
      }

      const item: MediaSourceItem = {
        sourceId,
        streamId: screen.id,
        ownerPeerId: localPeerId,
        ownerName: displayNameRef.current || 'You',
        ownerRole: roleRef.current,
        kind: 'screen',
        label,
        stream: screen,
        isLocal: true,
      };
      setLocalSources((prev) => [...prev, item]);
      recorderRef.current?.attachScreenStream(screen);
      notify(`${label} attached and ready for scenes.`);
    } catch {
      notify('Screen share cancelled.');
    }
  }, [localPeerId, notify]);

  const handleRemoveLocalSource = useCallback(
    (sourceId: string) => {
      const target = localSourcesRef.current.find((s) => s.sourceId === sourceId);
      if (!target || sourceId === 'local-cam-1') return;
      target.rawStream?.getTracks().forEach((t) => t.stop());
      target.stream.getTracks().forEach((t) => t.stop());
      const pipe = videoPipelinesRef.current.get(sourceId);
      if (pipe) {
        pipe.dispose();
        videoPipelinesRef.current.delete(sourceId);
      }
      setLocalSources((prev) => prev.filter((s) => s.sourceId !== sourceId));
      notify(`Removed ${target.label}.`);
    },
    [notify]
  );

  // Start Local ISO (+ optional 1080p Program Master on Host) Recording
  const beginLocalRecording = useCallback(
    async (sessionId: string, title: string, presetId: QualityPresetId) => {
      if (recordingStateRef.current === 'recording') return;
      if (!audioBusRef.current) {
        audioBusRef.current = new StudioAudioBus();
        audioBusRef.current.attachMicrophone(primaryRawStreamRef.current);
      }

      const newSession: StudioSession = {
        id: sessionId,
        title,
        hostPeerId:
          roleRef.current === 'host'
            ? localPeerId
            : peers.find((p) => p.role === 'host')?.peerId || localPeerId,
        hostName:
          roleRef.current === 'host'
            ? displayNameRef.current
            : peers.find((p) => p.role === 'host')?.displayName || displayNameRef.current,
        createdAt: Date.now(),
        qualityPreset: presetId,
        durationUs: 0,
        participants: [
          { peerId: localPeerId, displayName: displayNameRef.current, role: roleRef.current },
          ...peers.map((p) => ({ peerId: p.peerId, displayName: p.displayName, role: p.role })),
        ],
      };

      await saveSession(newSession);
      setActiveSession(newSession);
      activeSessionRef.current = newSession;
      setMarkers([]);
      setLocalChunksSaved(0);
      setLocalBytesSaved(0);
      setElapsedUs(0);
      recStartPerfRef.current = performance.now();
      setRecordingState('recording');

      // Respect user's Apply-Video-Effects-to-ISO preference
      const camEffectCfg = useEffectsStore.getState().getVideoSettings('local-cam-1');
      const primaryCam = localSourcesRef.current.find((s) => s.sourceId === 'local-cam-1');
      const isoCameraStream = camEffectCfg.applyToIso
        ? primaryCam?.stream || primaryRawStreamRef.current
        : primaryRawStreamRef.current;
      const firstScreen = localSourcesRef.current.find((s) => s.kind === 'screen')?.stream || null;

      const needProgramMaster =
        roleRef.current === 'host' && useRtmpStore.getState().recordProgramMaster;
      if (needProgramMaster && compositorRef.current) {
        compositorRef.current.setActive(true);
      }

      const recorder = new DualTrackLocalRecorder({
        sessionId,
        peerId: localPeerId,
        peerName: displayNameRef.current || 'Participant',
        qualityPreset: presetId,
        cameraStream: isoCameraStream,
        screenStream: firstScreen,
        programStream: needProgramMaster ? compositorRef.current?.getStream() || null : null,
        recordProgramMaster: needProgramMaster,
        audioBus: audioBusRef.current,
        onChunkSaved: (chunk: StoredChunk) => {
          setLocalChunksSaved((c) => c + 1);
          setLocalBytesSaved((b) => b + chunk.byteLength);
          if (meshRef.current && roleRef.current === 'guest') {
            meshRef.current.enqueueChunkForHostSync(chunk);
          }
        },
      });

      recorderRef.current = recorder;
      recorder.start();

      meshRef.current?.broadcastCommand({
        type: 'peer:state',
        peerId: localPeerId,
        micMuted,
        cameraOff,
        recording: true,
      });

      logCommand('local', `rec:start session=${sessionId.slice(0, 8)} preset=${presetId}`);
      notify('Local 48kHz WAV + HD ISO recording started.');
    },
    [cameraOff, localPeerId, logCommand, micMuted, notify, peers]
  );

  const finalizeLocalRecording = useCallback(async () => {
    if (!recorderRef.current) {
      setRecordingState('idle');
      return;
    }
    const durationUs = await recorderRef.current.stop();
    recorderRef.current = null;
    setRecordingState('idle');
    setElapsedUs(durationUs);

    if (activeSessionRef.current) {
      const updated: StudioSession = {
        ...activeSessionRef.current,
        endedAt: Date.now(),
        durationUs,
      };
      await saveSession(updated);
      setActiveSession(updated);
    }

    meshRef.current?.broadcastCommand({
      type: 'peer:state',
      peerId: localPeerId,
      micMuted,
      cameraOff,
      recording: false,
    });

    setVaultRefreshToken((t) => t + 1);
    logCommand('local', `rec:stop durationUs=${durationUs}`);
    notify('Recording saved cleanly to Local Vault.');
  }, [cameraOff, localPeerId, logCommand, micMuted, notify]);

  // Initialize Core Engines once (AudioBus, ProgramCompositor, P2PStudioMesh, RoomSignalingService, RtmpBridgeClient)
  useEffect(() => {
    const bus = new StudioAudioBus();
    audioBusRef.current = bus;

    const compositor = new ProgramCompositor(1280, 720);
    compositorRef.current = compositor;

    const mesh = new HybridTransportCoordinator(
      localPeerId,
      displayName,
      role,
      roomTitle,
      runtime,
      bus,
      {
        onPeersChanged: (nextPeers) => setPeers(nextPeers),
        onTransportNegotiated: (peerName, res) => {
          logCommand('local', `transport:negotiated peer=${peerName} proto=${res.protocol}`);
        },
        onIrohTicketReady: (ticket) => {
          setIrohTicket(ticket);
        },
        onIrohStatusChanged: (status) => {
          setIrohStatus(status);
        },
        onCommandReceived: (fromPeerId, cmd: StudioCommand) => {
          logCommand('in', cmd.type);
          if (cmd.type === 'rec:countdown') {
            setRecordingState('countdown');
            setCountdownSeconds(cmd.seconds);
          } else if (cmd.type === 'rec:start') {
            setCountdownSeconds(0);
            void beginLocalRecording(cmd.sessionId, cmd.sessionTitle, cmd.qualityPreset);
          } else if (cmd.type === 'rec:stop') {
            void finalizeLocalRecording();
          } else if (cmd.type === 'marker:add') {
            setMarkers((prev) => {
              if (prev.some((m) => m.id === cmd.marker.id)) return prev;
              return [...prev, cmd.marker].sort((a, b) => a.offsetUs - b.offsetUs);
            });
            void saveMarker(cmd.marker);
            notify(`${cmd.marker.authorName} dropped marker: ${cmd.marker.label}`);
          } else if (cmd.type === 'chat:send') {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === cmd.message.id)) return prev;
              return [...prev, cmd.message];
            });
          } else if (cmd.type === 'pad:trigger') {
            notify(`${cmd.senderName} played pad: ${cmd.label}`);
          } else if (cmd.type === 'director:action') {
            if (roleRef.current !== 'host') return;
            if (!isValidDirectorAction(cmd.action)) {
              meshRef.current?.broadcastCommand({
                type: 'director:action_ack',
                requestId: cmd.requestId,
                targetPeerId: fromPeerId,
                ok: false,
                summary: 'Invalid director action payload.',
                error: 'Invalid director action payload.',
              });
              return;
            }
            const ctx = getControlBusContextRef.current();
            const peerMatch = ctx.peers.find((p) => p.peerId === fromPeerId);
            const actorName = peerMatch?.displayName || cmd.senderName || 'Manager';
            void executeStudioControlAction(
              ctx,
              { type: 'manager', peerId: fromPeerId, name: actorName },
              cmd.action
            ).then((res) => {
              meshRef.current?.broadcastCommand({
                type: 'director:action_ack',
                requestId: cmd.requestId,
                targetPeerId: fromPeerId,
                ok: res.ok,
                summary: res.summary,
                error: res.error,
              });
              if (res.ok) {
                broadcastDirectorSnapshotRef.current();
              }
            });
          } else if (cmd.type === 'director:role_update') {
            if (roleRef.current !== 'guest' || cmd.targetPeerId !== localPeerId) return;
            useGovernanceStore.getState().setLocalManagerGrant(cmd.isManager, cmd.permissions);
            if (cmd.isManager) {
              notify(`${cmd.hostName} promoted you to Co-Director (Manager). Studio & Sources tabs unlocked.`);
            } else {
              notify(`${cmd.hostName} revoked Co-Director permissions.`);
              setView((curView) =>
                curView === 'studio' || curView === 'sources' ? 'call' : curView
              );
            }
          } else if (cmd.type === 'director:state_sync') {
            if (roleRef.current === 'guest') {
              useGovernanceStore.getState().setRemoteDirectorSnapshot(cmd.snapshot);
            }
          } else if (cmd.type === 'director:action_ack') {
            if (cmd.targetPeerId === localPeerId && !cmd.ok && cmd.error) {
              notify(cmd.error);
            }
          } else if (cmd.type === 'room:call_mode') {
            if (roleRef.current === 'guest') {
              setRoomCallMode((prev) => {
                if (prev !== cmd.mode) {
                  notify(
                    cmd.mode === 'streaming'
                      ? `${cmd.hostName} switched the room to Streaming Only (bandwidth saver).`
                      : `${cmd.hostName} switched the room to Meeting View.`
                  );
                }
                return cmd.mode;
              });
            }
          } else if (cmd.type === 'room:roster') {
            if (roleRef.current === 'guest') {
              setRoomRoster(cmd.participants);
            }
          }
        },
        onChunkReceivedByHost: (chunk: StoredChunk) => {
          setVaultRefreshToken((t) => t + 1);
          if (activeSessionRef.current && activeSessionRef.current.id === chunk.sessionId) {
            return;
          }
          void saveSession({
            id: chunk.sessionId,
            title: roomTitle || 'Synced P2P Session',
            hostPeerId: localPeerId,
            hostName: displayNameRef.current,
            createdAt: Date.now(),
            qualityPreset,
            durationUs: chunk.offsetUs + chunk.durationUs,
            participants: [{ peerId: chunk.peerId, displayName: chunk.peerName, role: 'guest' }],
          });
        },
        onLanSignalSend: (targetPeerId, payload) => {
          signalRef.current?.sendSignal(
            targetPeerId,
            displayNameRef.current,
            roleRef.current,
            payload
          );
        },
      }
    );
    mesh.setProgramReturnStreamProvider(() => {
      if (roomCallModeRef.current === 'streaming') return null;
      if (!compositorRef.current) return null;
      compositorRef.current.setActive(true);
      return compositorRef.current.getStream();
    });
    meshRef.current = mesh;

    const signaling = new RoomSignalingService(localPeerId, {
      onPeersUpdated: (list) => setLanPeers(list),
      onBeaconStateChange: (connected) => setLanBeaconConnected(connected),
      onSignalReceived: (sig) => {
        void mesh.handleLanSignal(sig.fromPeerId, sig.displayName, sig.role, sig.payload);
      },
      onKnockReceived: (knock) => {
        setKnocks((prev) =>
          prev.some((k) => k.peerId === knock.peerId) ? prev : [...prev, knock]
        );
        notify(
          knock.requestedManager
            ? `${knock.displayName} is knocking via Manager Invite.`
            : `${knock.displayName} is knocking to join Studio.`
        );
      },
      onPeerAutoAdmitted: (info) => {
        notify(`${info.displayName} auto-admitted over LAN (${info.sourceSummary}).`);
      },
      onRoomWaiting: (info) => {
        setKnockStatus('waiting');
        setHostNameHint(info.hostName);
        setRoomTitle(info.roomTitle);
        setKnockMessage(null);
      },
      onRoomAdmitted: (info) => {
        setKnockStatus('ready');
        setKnockMessage(null);
        setRoomTitle(info.roomTitle);
        setRole('guest');
        mesh.updateIdentity(displayNameRef.current || 'Guest', 'guest', info.roomTitle);
        mesh.syncLocalSources(localSourcesRef.current);
        void mesh.connectPeerHybrid(
          info.hostPeerId,
          info.hostName,
          'host',
          'invite-link',
          {
            runtimeMode: info.hostRuntimeMode,
            supportedProtocols: info.hostSupportedProtocols,
            irohTicket: info.hostIrohTicket,
          },
          info.roomCode
        );
        useConnectionHistoryStore.getState().recordConnection({
          role: 'guest',
          roomTitle: info.roomTitle || `Room ${info.roomCode}`,
          roomCode: info.roomCode,
          hostName: info.hostName,
          irohTicket: info.hostIrohTicket || pendingIrohHostTicketRef.current || undefined,
          managerToken: pendingManagerTokenRef.current || undefined,
        });
        setView('call');
        notify(`Connected to ${info.hostName}'s Studio.`);
      },
      onRoomDeclined: (info) => {
        setKnockStatus('declined');
        setKnockMessage(info.reason);
      },
      onRoomError: (info) => {
        setKnockStatus('error');
        setKnockMessage(info.message);
      },
    });
    signalRef.current = signaling;
    signaling.start(useNetworkStore.getState().customSignalingUrl || null);

    // Unified serverless Iroh signaling bridge (Browser WASM <-> Native Rust parity)
    const irohSignal = new IrohSignalBridge(localPeerId, {
      onSignal: (sig) => {
        signaling.handleIrohEnvelope(sig.fromPeerId, sig.roomCode, sig.envelope);
      },
      onStatus: (st) => {
        setIrohSignalStatus(st);
        if (!isTauriRuntime() && st.ticket) {
          setIrohTicket(st.ticket);
        }
      },
    });
    irohSignalRef.current = irohSignal;
    signaling.attachIrohBridge(irohSignal);
    void irohSignal.start(useNetworkStore.getState().customIrohRelayUrl || null);

    const rtmp = new RtmpBridgeClient({
      onStatusChange: (live, text) => setRtmpLiveState(live, text),
      onFfmpegAvailability: (avail) => setFfmpegAvailable(avail),
      onTargetError: (id, msg) => {
        if (id) setRtmpTargetError(id, msg);
        notify(msg);
      },
    });
    rtmpClientRef.current = rtmp;
    void rtmp.probeBridge();
    void useRtmpStore.getState().syncYoutubeOAuthAccounts();

    // Live Stream Chat Engine (Twitch direct IRC WebSocket + YouTube Live local poller)
    const streamChat = new StreamChatEngine({
      onMessages: (incoming) => {
        useStreamChatStore.getState().pushMessages(incoming);
      },
      onTwitchStatus: (st, channel, err) => {
        useStreamChatStore.getState().setTwitchStatus(st, channel, err ?? null);
      },
      onYoutubeStatus: (st, target, err, mode) => {
        useStreamChatStore.getState().setYoutubeStatus(st, target, err ?? null, mode);
      },
    });
    streamChatEngineRef.current = streamChat;

    // Local Streamable HTTP MCP Bridge (Host-only, disabled by default until toggled in Automation tab)
    const mcpBridge = new McpHostBridgeClient(() => getControlBusContextRef.current());
    mcpBridgeRef.current = mcpBridge;

    return () => {
      mcpBridge.dispose();
      streamChat.dispose();
      if (chatCanvasRef.current) {
        chatCanvasRef.current.dispose();
        chatCanvasRef.current = null;
      }
      if (mediaSourceRef.current) {
        mediaSourceRef.current.dispose();
        mediaSourceRef.current = null;
      }
      if (slideDeckCanvasRef.current) {
        slideDeckCanvasRef.current.dispose();
        slideDeckCanvasRef.current = null;
      }
      if (agendaBoardCanvasRef.current) {
        agendaBoardCanvasRef.current.dispose();
        agendaBoardCanvasRef.current = null;
      }
      useCustomSourcesStore.getState().disposeAllMediaUrls();
      useBroadcastStore.getState().disposeAllSlateUrls();
      rtmp.stop();
      void irohSignal.dispose();
      signaling.dispose();
      mesh.dispose();
      compositor.dispose();
      bus.dispose();
      for (const pipe of videoPipelinesRef.current.values()) {
        pipe.dispose();
      }
      videoPipelinesRef.current.clear();
      for (const src of localSourcesRef.current) {
        src.rawStream?.getTracks().forEach((t) => t.stop());
        src.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Keep identity, LAN announcement, and Host room registration synced
  useEffect(() => {
    const safeName = displayName || 'Studio User';
    const safeRoom = roomTitle || 'Fieldcast Studio';
    meshRef.current?.updateIdentity(safeName, role, safeRoom);

    const publishPresence = (resolvedTicket?: string) => {
      const profile = {
        runtimeMode: runtime.mode,
        supportedProtocols: runtime.supportedProtocols,
        irohTicket: resolvedTicket,
      };
      if (role === 'host') {
        signalRef.current?.registerRoom(roomCode, safeName, safeRoom, profile);
      }
      signalRef.current?.announce({
        displayName: safeName,
        role,
        roomCode,
        roomTitle: safeRoom,
        qualityPreset: QUALITY_PRESETS[qualityPreset].label,
        ...profile,
      });
    };

    if (role === 'host' && runtime.mode === 'tauri-native') {
      void meshRef.current?.ensureNativeHostTicket(roomCode).then((ticket) => {
        if (ticket) setIrohTicket(ticket);
        publishPresence(ticket || undefined);
      });
    } else {
      publishPresence(
        irohTicket ||
          irohSignalRef.current?.getStatus().ticket ||
          meshRef.current?.irohLive.getLocalTicket() ||
          undefined
      );
    }
  }, [displayName, role, roomCode, roomTitle, qualityPreset, runtime, irohTicket]);

  // Native Tauri 2 bootstrap: hydrate real capabilities, configure Iroh posture,
  // auto-start embedded Rust LAN server, and listen for native mDNS-SD peers.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    let unlistenMdns: (() => void) | null = null;

    const bootNative = async () => {
      const store = useNetworkStore.getState();

      // 1. Configure pure-Rust Iroh endpoint to saved posture (default: lan-only)
      try {
        const irohSt = await meshRef.current?.configureIrohPosture(
          store.networkPosture,
          store.customIrohRelayUrl || undefined
        );
        if (!cancelled && irohSt) {
          setIrohStatus(irohSt);
          if (irohSt.ticket) setIrohTicket(irohSt.ticket);
        }
      } catch (err) {
        if (!cancelled) {
          setPostureError(
            err instanceof Error ? err.message : 'Could not initialize Iroh QUIC endpoint.'
          );
        }
      }

      // 2. Auto-start embedded Rust LAN HTTP + WebSocket server if enabled
      if (store.embeddedLanServerEnabled) {
        try {
          const lanSt = await invokeTauriCommand<LanServerStatusSnapshot>('lan_server_start', {
            port: store.embeddedLanPort,
          });
          if (!cancelled && lanSt) {
            setLanServerStatus(lanSt);
            if (!store.customSignalingUrl && lanSt.localWsUrl) {
              signalRef.current?.setRelayUrl(lanSt.localWsUrl);
            }
          }
        } catch {
          // non-fatal if port unavailable
        }
      }

      // 3. Subscribe to OS mDNS-SD peer discovery events
      unlistenMdns = await listenTauriEvent<MdnsPeerInfo[]>('mdns:peers', (discovered) => {
        if (!cancelled && Array.isArray(discovered)) {
          signalRef.current?.mergeMdnsPeers(discovered);
        }
      });

      try {
        const existingPeers = await invokeTauriCommand<MdnsPeerInfo[]>('mdns_get_peers');
        if (!cancelled && Array.isArray(existingPeers) && existingPeers.length > 0) {
          signalRef.current?.mergeMdnsPeers(existingPeers);
        }
      } catch {
        // ignore
      }

      // 4. Hydrate complete truthful capability snapshot from Rust
      const caps = await fetchNativeCapabilities();
      if (!cancelled && caps) {
        setNativeCaps(caps);
      }
    };

    void bootNative();

    return () => {
      cancelled = true;
      unlistenMdns?.();
    };
  }, [setIrohStatus, setLanServerStatus, setNativeCaps, setPostureError]);

  // Keep native mDNS-SD advertisement synced with room identity & embedded LAN server port
  useEffect(() => {
    if (!isTauriRuntime() || !mdnsDiscoveryEnabled) return;
    let cancelled = false;
    void invokeTauriCommand<MdnsStatusSnapshot>('mdns_start', {
      peerId: localPeerId,
      displayName: displayName || 'Fieldcast Node',
      roomCode,
      role,
      studioTitle: roomTitle || 'Fieldcast Studio',
      lanPort: lanServerStatus?.running ? lanServerStatus.port : 0,
      irohEndpointId: irohStatus?.endpointId || null,
    })
      .then((st) => {
        if (!cancelled && st) setMdnsStatus(st);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    mdnsDiscoveryEnabled,
    localPeerId,
    displayName,
    roomCode,
    role,
    roomTitle,
    lanServerStatus?.running,
    lanServerStatus?.port,
    irohStatus?.endpointId,
    setMdnsStatus,
  ]);

  // Auto-acquire media on mount ONLY if permission is already known to be granted;
  // otherwise keep the explicit user-gesture button visible for WebKitGTK / Android WebView.
  useEffect(() => {
    let cancelled = false;
    const checkAndAutoAcquire = async () => {
      let alreadyGranted = false;
      try {
        if (navigator.permissions?.query) {
          const micPerm = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          if (micPerm.state === 'granted') {
            alreadyGranted = true;
          }
        }
      } catch {
        // Safari/WebKitGTK may not support permissions.query for microphone
      }
      if (!alreadyGranted) {
        try {
          alreadyGranted = localStorage.getItem('fc_media_granted') === '1';
        } catch {
          alreadyGranted = false;
        }
      }
      if (!cancelled && alreadyGranted) {
        await acquireMedia();
      }
    };
    void checkAndAutoAcquire();
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-acquire primary camera/mic when qualityPreset or rawStudioAudio changes (once granted)
  useEffect(() => {
    if (mediaPermissionState === 'granted' || mediaPermissionState === 'fallback-audio') {
      void acquireMedia();
    }
  }, [qualityPreset, rawStudioAudio]);

  const handleApplyNetworkPosture = useCallback(
    async (posture: NetworkPosture, customRelay?: string) => {
      setPostureError(null);
      setNetworkPosture(posture);
      if (!isTauriRuntime() || !meshRef.current) return;
      const status = await meshRef.current.configureIrohPosture(posture, customRelay);
      if (status) {
        setIrohStatus(status);
        if (status.ticket) setIrohTicket(status.ticket);
      }
      if (roleRef.current === 'host') {
        const freshTicket = await meshRef.current.ensureNativeHostTicket(roomCode);
        if (freshTicket) setIrohTicket(freshTicket);
      }
      const caps = await fetchNativeCapabilities();
      if (caps) setNativeCaps(caps);
      notify(
        posture === 'iroh-wan'
          ? 'Iroh WAN relay enabled. Your 1-step ticket now works across any network.'
          : posture === 'custom-relay'
            ? 'Iroh configured to use your custom self-hosted relay.'
            : 'Strict LAN-Only posture active (zero external relays).'
      );
    },
    [roomCode, notify, setIrohStatus, setNativeCaps, setNetworkPosture, setPostureError]
  );

  const handleToggleEmbeddedLanServer = useCallback(
    async (enabled: boolean, port: number) => {
      if (!isTauriRuntime()) return;
      setEmbeddedLanServerEnabled(enabled);
      const status = enabled
        ? await invokeTauriCommand<LanServerStatusSnapshot>('lan_server_start', { port })
        : await invokeTauriCommand<LanServerStatusSnapshot>('lan_server_stop');
      if (status) {
        setLanServerStatus(status);
        if (status.running && !useNetworkStore.getState().customSignalingUrl) {
          signalRef.current?.setRelayUrl(status.localWsUrl);
        } else if (!status.running && !useNetworkStore.getState().customSignalingUrl) {
          signalRef.current?.setRelayUrl(null);
        }
        notify(
          status.running
            ? `Embedded LAN Server listening on ${status.httpUrl}`
            : 'Embedded LAN Server stopped.'
        );
      }
      const caps = await fetchNativeCapabilities();
      if (caps) setNativeCaps(caps);
    },
    [notify, setEmbeddedLanServerEnabled, setLanServerStatus, setNativeCaps]
  );

  const handleApplySignalingUrl = useCallback(
    (url: string) => {
      const trimmed = url.trim();
      if (trimmed) {
        signalRef.current?.setRelayUrl(trimmed);
      } else if (lanServerStatus?.running && lanServerStatus.localWsUrl) {
        signalRef.current?.setRelayUrl(lanServerStatus.localWsUrl);
      } else {
        signalRef.current?.setRelayUrl(null);
      }
    },
    [lanServerStatus?.running, lanServerStatus?.localWsUrl]
  );

  // Auto-apply network posture / signaling relay detected from an invite URL on initial load
  const appliedInitialInviteNetRef = useRef(false);
  useEffect(() => {
    if (appliedInitialInviteNetRef.current || !initialInvite) return;
    appliedInitialInviteNetRef.current = true;
    const netStore = useNetworkStore.getState();
    if (
      initialInvite.customRelayUrl &&
      initialInvite.customRelayUrl !== netStore.customIrohRelayUrl
    ) {
      netStore.setCustomIrohRelayUrl(initialInvite.customRelayUrl);
    }
    if (
      initialInvite.signalingUrl &&
      initialInvite.signalingUrl !== netStore.customSignalingUrl
    ) {
      handleApplySignalingUrl(initialInvite.signalingUrl);
    }
    if (
      initialInvite.targetPosture &&
      (initialInvite.targetPosture !== netStore.networkPosture || initialInvite.customRelayUrl)
    ) {
      void handleApplyNetworkPosture(
        initialInvite.targetPosture,
        initialInvite.customRelayUrl || undefined
      );
    }
  }, [handleApplyNetworkPosture, handleApplySignalingUrl, initialInvite]);

  const handleRefreshIrohTicket = useCallback(async () => {
    if (!isTauriRuntime()) {
      const status = await irohSignalRef.current?.start(
        useNetworkStore.getState().customIrohRelayUrl || null
      );
      if (status?.ticket) {
        setIrohTicket(status.ticket);
        notify('Browser Iroh pairing ticket ready.');
        return status.ticket;
      }
      return null;
    }
    if (!meshRef.current) return null;
    const fresh = await meshRef.current.ensureNativeHostTicket(roomCode);
    if (fresh) {
      setIrohTicket(fresh);
      notify('Refreshed 1-step Iroh EndpointTicket.');
    }
    const caps = await fetchNativeCapabilities();
    if (caps) setNativeCaps(caps);
    return fresh;
  }, [notify, roomCode, setNativeCaps]);

  // 250ms Recording Clock (only active while recording — 0 idle wakeups)
  useEffect(() => {
    if (recordingState !== 'recording') return;
    const updateClock = () => {
      setElapsedUs(Math.max(0, Math.round((performance.now() - recStartPerfRef.current) * 1000)));
    };
    updateClock();
    const timer = setInterval(updateClock, 250);
    return () => clearInterval(timer);
  }, [recordingState]);

  const handleToggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    primaryRawStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    audioBusRef.current?.setMicMuted(next);
    meshRef.current?.broadcastCommand({
      type: 'peer:state',
      peerId: localPeerId,
      micMuted: next,
      cameraOff,
      recording: recordingState === 'recording',
    });
  };

  const handleToggleCamera = () => {
    const next = !cameraOff;
    setCameraOff(next);
    primaryRawStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    meshRef.current?.broadcastCommand({
      type: 'peer:state',
      peerId: localPeerId,
      micMuted,
      cameraOff: next,
      recording: recordingState === 'recording',
    });
  };

  // Host admits or declines a knocking Guest (honors validated Manager Invite token)
  const handleAdmitKnock = useCallback(
    (knock: KnockRequest) => {
      const gov = useGovernanceStore.getState();
      const validManagerKnock = Boolean(
        knock.requestedManager &&
          knock.managerToken &&
          knock.managerToken === gov.managerInviteToken
      );
      if (validManagerKnock) {
        gov.setPeerManager(knock.peerId, true);
      }
      signalRef.current?.admitGuest(knock.roomCode, knock.peerId);
      setKnocks((prev) => prev.filter((k) => k.peerId !== knock.peerId));
      notify(
        validManagerKnock
          ? `Admitted ${knock.displayName} as Co-Director (Manager).`
          : `Admitted ${knock.displayName} into Studio.`
      );
    },
    [notify]
  );

  const handleDeclineKnock = useCallback(
    (knock: KnockRequest) => {
      signalRef.current?.declineGuest(
        knock.roomCode,
        knock.peerId,
        'Host declined the join request.'
      );
      setKnocks((prev) => prev.filter((k) => k.peerId !== knock.peerId));
      notify(`Declined ${knock.displayName}.`);
    },
    [notify]
  );

  const buildLocalSourceSummary = useCallback(() => {
    const cams = localSourcesRef.current.filter((s) => s.kind === 'camera').length;
    const scrs = localSourcesRef.current.filter((s) => s.kind === 'screen').length;
    return `${cams} Camera${cams === 1 ? '' : 's'}${scrs > 0 ? ` + ${scrs} Screen${scrs === 1 ? '' : 's'}` : ''}`;
  }, []);

  // Guest knocks on a Host via serverless 1-step Iroh Ticket (Browser WASM <-> Desktop/Browser)
  const handleKnockViaIrohTicket = useCallback(
    async (ticket: string, optionalRoomCode?: string, optionalManagerToken?: string) => {
      const cleanedTicket = ticket.trim();
      if (!cleanedTicket) throw new Error('Paste a valid Iroh pairing ticket.');
      const resolvedCode = (optionalRoomCode || 'IROH').trim().toUpperCase();
      const resolvedMgrToken = optionalManagerToken ?? pendingManagerTokenRef.current ?? undefined;
      setRole('guest');
      setRoomCode(resolvedCode);
      setPendingIrohHostTicket(cleanedTicket);
      pendingIrohHostTicketRef.current = cleanedTicket;
      if (optionalManagerToken !== undefined) {
        setPendingManagerToken(optionalManagerToken || null);
        pendingManagerTokenRef.current = optionalManagerToken || null;
      }
      setKnockStatus('waiting');
      setKnockMessage(null);
      setView('guest-knock');

      // Ensure local Iroh bridge is started before dialing
      if (irohSignalRef.current && irohSignalRef.current.getStatus().state !== 'ready') {
        await irohSignalRef.current.start(useNetworkStore.getState().customIrohRelayUrl || null);
      }

      const myTicket =
        irohSignalRef.current?.getStatus().ticket ||
        meshRef.current?.irohLive.getLocalTicket() ||
        undefined;

      const sent = await signalRef.current?.knockRoomViaIroh(
        cleanedTicket,
        resolvedCode,
        displayNameRef.current.trim() || 'Studio Guest',
        buildLocalSourceSummary(),
        {
          runtimeMode: runtime.mode,
          supportedProtocols: runtime.supportedProtocols,
          irohTicket: myTicket,
          requestedManager: Boolean(resolvedMgrToken),
          managerToken: resolvedMgrToken,
        }
      );

      if (!sent) {
        const errText =
          irohSignalRef.current?.getStatus().error ||
          'Could not reach Host over Iroh relay. Ensure the WASM pairing module is loaded or try the Offline SDP Ticket tab.';
        setKnockStatus('error');
        setKnockMessage(errText);
        throw new Error(errText);
      }
      notify('Sent encrypted Iroh knock. Waiting for Host to admit you.');
    },
    [buildLocalSourceSummary, notify, runtime.mode, runtime.supportedProtocols]
  );

  // Guest clicks "Request to Join Studio" on Invite-Link / Iroh Lobby
  const handleRequestJoinRoom = () => {
    const summary = buildLocalSourceSummary();
    const myTicket =
      irohSignalRef.current?.getStatus().ticket ||
      meshRef.current?.irohLive.getLocalTicket() ||
      undefined;
    const mgrTok = pendingManagerTokenRef.current || undefined;

    if (pendingIrohHostTicketRef.current) {
      void handleKnockViaIrohTicket(pendingIrohHostTicketRef.current, roomCode, mgrTok).catch(
        () => {}
      );
      return;
    }

    setKnockStatus('waiting');
    setKnockMessage(null);
    signalRef.current?.knockRoom(roomCode, displayName.trim() || 'Guest', summary, 'invite-link', {
      runtimeMode: runtime.mode,
      supportedProtocols: runtime.supportedProtocols,
      irohTicket: myTicket,
      requestedManager: Boolean(mgrTok),
      managerToken: mgrTok,
    });
  };

  // Unified smart-join parser (auto-detects LAN URL, Iroh P2P link/ticket, Custom Relay, Offline Offer, or Room Code)
  const handleGuestQuickJoin = useCallback(
    async (rawInput: string) => {
      const parsed = parseInviteInput(rawInput);
      if (!parsed) return;

      const netStore = useNetworkStore.getState();
      let autoDetectedLabel: string | null = null;

      if (parsed.customRelayUrl && parsed.customRelayUrl !== netStore.customIrohRelayUrl) {
        netStore.setCustomIrohRelayUrl(parsed.customRelayUrl);
      }

      if (parsed.signalingUrl) {
        handleApplySignalingUrl(parsed.signalingUrl);
        autoDetectedLabel = parsed.label;
      }

      if (
        parsed.targetPosture &&
        (parsed.targetPosture !== netStore.networkPosture || parsed.customRelayUrl)
      ) {
        await handleApplyNetworkPosture(
          parsed.targetPosture,
          parsed.customRelayUrl || undefined
        );
        autoDetectedLabel = parsed.label;
      }

      if (autoDetectedLabel) {
        notify(`Auto-detected ${autoDetectedLabel}`);
      }

      if (parsed.kind === 'offline-offer' && parsed.offlineTicket) {
        if (!meshRef.current) throw new Error('P2P mesh unavailable');
        const res = await meshRef.current.acceptServerlessOffer(parsed.offlineTicket);
        setRoomTitle(res.roomTitle);
        setRole('guest');
        setConnectOpen(true);
        notify(`Accepted offline offer from ${res.hostName}. Share your answer ticket from Invite & Connect.`);
        return;
      }

      setPendingManagerToken(parsed.managerToken);
      pendingManagerTokenRef.current = parsed.managerToken;

      if (parsed.irohTicket) {
        await handleKnockViaIrohTicket(
          parsed.irohTicket,
          parsed.roomCode || 'IROH',
          parsed.managerToken || undefined
        );
        return;
      }

      const targetCode = parsed.roomCode || rawInput.trim().toUpperCase();
      setRole('guest');
      setPendingIrohHostTicket(null);
      setRoomCode(targetCode);
      setKnockStatus('ready');
      setKnockMessage(null);
      setView('guest-knock');
    },
    [handleApplyNetworkPosture, handleApplySignalingUrl, handleKnockViaIrohTicket, notify]
  );

  // Reusable LAN peer join handler (used by Green Room, Guest Call, and Connect Peer Modal)
  const handleJoinLanPeer = useCallback(
    async (peer: LanAnnouncement) => {
      if (!meshRef.current) return;
      if (peer.source === 'mdns-native' && peer.lanWsUrl) {
        signalRef.current?.setRelayUrl(peer.lanWsUrl);
        setRoomCode(peer.roomCode);
        setRole('guest');
        setTimeout(() => {
          signalRef.current?.knockRoom(
            peer.roomCode,
            displayNameRef.current || 'LAN Guest',
            buildLocalSourceSummary(),
            'lan',
            {
              runtimeMode: runtime.mode,
              supportedProtocols: runtime.supportedProtocols,
              irohTicket:
                irohSignalRef.current?.getStatus().ticket ||
                meshRef.current?.irohLive.getLocalTicket() ||
                undefined,
            }
          );
        }, 350);
        logCommand('out', `mdns:join peer=${peer.displayName} ws=${peer.lanWsUrl}`);
        return;
      }

      const negotiated = await meshRef.current.connectPeerHybrid(
        peer.peerId,
        peer.displayName,
        peer.role,
        'lan-zeroconf',
        {
          runtimeMode: peer.runtimeMode,
          supportedProtocols: peer.supportedProtocols,
          irohTicket: peer.irohTicket,
        },
        peer.roomCode
      );
      logCommand('out', `lan:auto-admit peer=${peer.displayName} proto=${negotiated.protocol}`);
      if (roleRef.current === 'guest') {
        useConnectionHistoryStore.getState().recordConnection({
          role: 'guest',
          roomTitle: peer.roomTitle || `Room ${peer.roomCode}`,
          roomCode: peer.roomCode,
          hostName: peer.displayName,
          irohTicket: peer.irohTicket,
        });
      }
      setView(roleRef.current === 'host' ? 'studio' : 'call');
    },
    [buildLocalSourceSummary, logCommand, runtime.mode, runtime.supportedProtocols]
  );

  const handleStartRtmp = () => {
    if (!compositorRef.current || !audioBusRef.current || !rtmpClientRef.current) return;
    setRtmpLiveState(false, 'Resolving armed stream destinations...');
    void useRtmpStore
      .getState()
      .resolveArmedTargetsForBroadcast()
      .then((resolvedTargets) => {
        if (!compositorRef.current || !audioBusRef.current || !rtmpClientRef.current) return;
        compositorRef.current.setActive(true);
        rtmpClientRef.current.start(
          compositorRef.current.getStream(),
          audioBusRef.current.getProgramMasterAudioTrack(),
          resolvedTargets,
          rtmpBitrateKbps
        );
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : 'Failed to prepare stream destinations.';
        setRtmpLiveState(false, msg);
        notify(msg);
      });
  };

  const handleStopRtmp = () => {
    rtmpClientRef.current?.stop();
    setRtmpLiveState(false, 'RTMP broadcast stopped.');
  };

  const handleStartRecording = () => {
    if (recordingState !== 'idle') return;
    const sessionId = `sess-${crypto.randomUUID().slice(0, 12)}`;
    const title = roomTitle.trim() || 'Fieldcast Recording';
    const startEpochMs = Date.now() + 3000;

    setRecordingState('countdown');
    setCountdownSeconds(3);
    meshRef.current?.broadcastCommand({
      type: 'rec:countdown',
      sessionId,
      sessionTitle: title,
      qualityPreset,
      startEpochMs,
      seconds: 3,
    });
    logCommand('out', `rec:countdown session=${sessionId.slice(0, 8)} 3s`);

    let remaining = 3;
    const timer = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setCountdownSeconds(remaining);
        meshRef.current?.broadcastCommand({
          type: 'rec:countdown',
          sessionId,
          sessionTitle: title,
          qualityPreset,
          startEpochMs,
          seconds: remaining,
        });
      } else {
        clearInterval(timer);
        setCountdownSeconds(0);
        meshRef.current?.broadcastCommand({
          type: 'rec:start',
          sessionId,
          sessionTitle: title,
          qualityPreset,
          startEpochMs: Date.now(),
        });
        logCommand('out', `rec:start session=${sessionId.slice(0, 8)}`);
        void beginLocalRecording(sessionId, title, qualityPreset);
      }
    }, 1000);
  };

  const handleStopRecording = () => {
    if (recordingState !== 'recording') return;
    const durationUs = Math.max(0, Math.round((performance.now() - recStartPerfRef.current) * 1000));
    if (activeSessionRef.current) {
      meshRef.current?.broadcastCommand({
        type: 'rec:stop',
        sessionId: activeSessionRef.current.id,
        durationUs,
      });
      logCommand('out', `rec:stop session=${activeSessionRef.current.id.slice(0, 8)}`);
    }
    void finalizeLocalRecording();
  };

  const handleDropMarker = useCallback(
    (category: MarkerCategory, label: string) => {
      const offsetUs =
        recordingStateRef.current === 'recording'
          ? Math.max(0, Math.round((performance.now() - recStartPerfRef.current) * 1000))
          : elapsedUs;
      const sessionId = activeSessionRef.current?.id || 'draft-session';
      const marker: StudioMarker = {
        id: `mk-${crypto.randomUUID().slice(0, 8)}`,
        sessionId,
        offsetUs,
        authorPeerId: localPeerId,
        authorName: displayName || 'Studio User',
        category,
        label,
        createdAt: Date.now(),
      };
      setMarkers((prev) => [...prev, marker].sort((a, b) => a.offsetUs - b.offsetUs));
      if (activeSessionRef.current) {
        void saveMarker(marker);
      }
      meshRef.current?.broadcastCommand({ type: 'marker:add', marker });
      logCommand('out', `marker:add ${category} "${label}"`);
      notify(`Dropped ${category} marker.`);
    },
    [displayName, elapsedUs, localPeerId, logCommand, notify]
  );

  const handleTriggerPad = useCallback(
    (pad: SoundPad) => {
      audioBusRef.current?.triggerPad(pad);
      setActivePadId(pad.id);
      setTimeout(() => {
        setActivePadId((cur) => (cur === pad.id ? null : cur));
      }, Math.min(1800, Math.round(pad.durationSec * 1000)));

      meshRef.current?.broadcastCommand({
        type: 'pad:trigger',
        padId: pad.id,
        label: pad.label,
        senderName: displayName || 'Studio User',
      });
      logCommand('out', `pad:trigger ${pad.id} (${pad.label})`);
    },
    [displayName, logCommand]
  );

  const handleUploadPadFile = async (padId: string, file: File) => {
    try {
      if (!audioBusRef.current) audioBusRef.current = new StudioAudioBus();
      const buffer = await audioBusRef.current.decodeCustomAudio(file);
      setSoundPads((prev) =>
        prev.map((p) =>
          p.id === padId
            ? {
                ...p,
                label: file.name.replace(/\.[^.]+$/, '').slice(0, 22),
                customBuffer: buffer,
                customFileName: file.name,
                durationSec: buffer.duration,
              }
            : p
        )
      );
      notify(`Loaded custom audio pad: ${file.name}`);
    } catch {
      notify('Could not decode audio file. Use standard WAV, MP3, or OGG.');
    }
  };

  const handleUpdatePadVolume = (padId: string, volume: number) => {
    setSoundPads((prev) => prev.map((p) => (p.id === padId ? { ...p, volume } : p)));
  };

  const handleSendChat = useCallback(
    (text: string) => {
      const message: ChatMessage = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        senderPeerId: localPeerId,
        senderName: displayName || 'Studio User',
        role,
        text,
        timestamp: Date.now(),
      };
      setChatMessages((prev) => [...prev, message]);
      meshRef.current?.broadcastCommand({ type: 'chat:send', message });
      logCommand('out', `chat:send (${text.slice(0, 28)})`);
    },
    [displayName, localPeerId, logCommand, role]
  );

  // Co-Director (Remote Manager) action dispatcher over P2P DataChannel
  const handleDispatchDirectorAction = useCallback((action: DirectorActionPayload) => {
    meshRef.current?.broadcastCommand({
      type: 'director:action',
      requestId: crypto.randomUUID().slice(0, 8),
      senderName: displayNameRef.current || 'Co-Director',
      action,
    });
  }, []);

  const isCoDirector = role === 'guest' && isLocalManager;
  const canAccessStudio = role === 'host' || isCoDirector;

  // Live Stream Chat Handlers (Twitch IRC + YouTube Live poller + On-Air Spotlight + Chat Scene Source)
  const handleConnectStreamChatDirect = useCallback(
    async (
      platform: StreamChatPlatform,
      target: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const engine = streamChatEngineRef.current;
      if (!engine) return { ok: false, error: 'Stream chat engine unavailable.' };
      if (platform === 'twitch') {
        const res = engine.connectTwitch(target);
        if (res.ok) notify(`Connected to Twitch chat #${res.channel}.`);
        else if (res.error) notify(res.error);
        return res;
      }
      const res = await engine.connectYoutube(target);
      if (res.ok) notify(`Connected to YouTube Live chat (${res.videoId}).`);
      else if (res.error) notify(res.error);
      return res;
    },
    [notify]
  );

  const handleDisconnectStreamChatDirect = useCallback(
    (platform: StreamChatPlatform) => {
      streamChatEngineRef.current?.disconnectPlatform(platform);
      notify(platform === 'twitch' ? 'Disconnected Twitch chat.' : 'Disconnected YouTube chat.');
    },
    [notify]
  );

  const handleConnectStreamChat = useCallback(
    (platform: StreamChatPlatform, target: string) => {
      if (isCoDirector) {
        handleDispatchDirectorAction({ kind: 'chat:connect_stream', platform, target });
        return;
      }
      void handleConnectStreamChatDirect(platform, target);
    },
    [isCoDirector, handleDispatchDirectorAction, handleConnectStreamChatDirect]
  );

  const handleDisconnectStreamChat = useCallback(
    (platform: StreamChatPlatform) => {
      if (isCoDirector) {
        handleDispatchDirectorAction({ kind: 'chat:disconnect_stream', platform });
        return;
      }
      handleDisconnectStreamChatDirect(platform);
    },
    [isCoDirector, handleDispatchDirectorAction, handleDisconnectStreamChatDirect]
  );

  const handlePinChatMessage = useCallback(
    (message: StreamChatMessage | null) => {
      if (isCoDirector) {
        handleDispatchDirectorAction({ kind: 'chat:pin_message', messageId: message?.id || null });
        return;
      }
      useStreamChatStore.getState().setPinnedMessage(message);
    },
    [isCoDirector, handleDispatchDirectorAction]
  );

  const handleToggleChatSceneSource = useCallback(
    (enabled: boolean) => {
      if (isCoDirector) {
        handleDispatchDirectorAction({ kind: 'chat:toggle_scene_source', enabled });
        return;
      }
      useStreamChatStore.getState().setChatSceneSourceEnabled(enabled);
      if (enabled) {
        const bState = useBroadcastStore.getState();
        const active = bState.scenes.find((s) => s.id === bState.activeSceneId);
        if (active && !active.isSlate && !active.pinnedSourceIds.includes('local-chat-box')) {
          bState.toggleSourceInScene(active.id, 'local-chat-box', allSources);
        }
        notify('Live Chat Box added as a broadcast scene source.');
      } else {
        notify('Live Chat Box scene source disabled.');
      }
    },
    [allSources, isCoDirector, handleDispatchDirectorAction, notify]
  );

  const handleToggleCustomSource = useCallback(
    (kind: CustomSourceKind, enabled: boolean) => {
      if (isCoDirector) {
        handleDispatchDirectorAction({ kind: 'source:toggle_custom', sourceKind: kind, enabled });
        return;
      }
      useCustomSourcesStore.getState().setCustomSourceEnabled(kind, enabled);
      const labels: Record<CustomSourceKind, string> = {
        media: 'Local Video Player',
        slides: 'Slide Deck',
        agenda: 'Live Agenda & Timer',
      };
      notify(
        enabled
          ? `${labels[kind]} added to active broadcast stage.`
          : `${labels[kind]} removed from stage.`
      );
    },
    [isCoDirector, handleDispatchDirectorAction, notify]
  );

  // Host builds & broadcasts synchronized DirectorStateSnapshot to active Remote Managers
  const buildDirectorSnapshot = useCallback((): DirectorStateSnapshot => {
    const b = useBroadcastStore.getState();
    const d = useDirectorStore.getState();
    const g = useGovernanceStore.getState();
    const c = useStreamChatStore.getState();
    const cs = useCustomSourcesStore.getState();
    const sourcesDesc: DirectorSourceDescriptor[] = allSources.map((s) => ({
      sourceId: s.sourceId,
      ownerPeerId: s.ownerPeerId,
      ownerName: s.ownerName,
      ownerRole: s.ownerRole,
      kind: s.kind,
      label: s.label,
      isLocalToHost: s.isLocal,
      muted: Boolean(s.muted),
      cameraOff: Boolean(s.cameraOff),
      videoBlanked: Boolean(s.videoBlanked),
    }));
    directorSnapshotVersionRef.current += 1;
    return {
      version: directorSnapshotVersionRef.current,
      hostPeerId: localPeerId,
      hostName: displayNameRef.current || 'Studio Host',
      roomCode,
      roomTitle,
      scenes: b.scenes,
      activeSceneId: b.activeSceneId,
      transitionMode: b.transitionMode,
      lowerThirds: b.lowerThirds,
      activeLowerThirdId: b.activeLowerThirdId,
      tickerEnabled: b.tickerEnabled,
      tickerText: b.tickerText,
      showBugEnabled: b.showBugEnabled,
      blankedSourceIds: d.blankedSourceIds,
      mutedPeerIds: d.mutedPeerIds,
      peerVolumes: d.peerVolumes,
      managerPeerIds: g.managerPeerIds,
      knocks,
      sources: sourcesDesc,
      streamMessages: c.messages.slice(-60),
      pinnedChatMessage: c.pinnedMessage,
      chatSceneSourceEnabled: c.chatSceneSourceEnabled,
      twitchChannel: c.twitchChannel,
      twitchState: c.twitchState,
      youtubeTarget: c.youtubeTarget,
      youtubeState: c.youtubeState,
      customSources: cs.getSnapshot(),
      recordingState,
      isLiveRtmp,
      remoteControlPaused: g.remoteControlPaused,
      managerPermissions: g.managerPermissions,
    };
  }, [allSources, isLiveRtmp, knocks, localPeerId, recordingState, roomCode, roomTitle]);

  const broadcastDirectorSnapshot = useCallback(() => {
    if (roleRef.current !== 'host') return;
    const activeManagers = Object.entries(useGovernanceStore.getState().managerPeerIds).filter(
      ([, active]) => active
    );
    if (activeManagers.length === 0) return;
    meshRef.current?.broadcastCommand({
      type: 'director:state_sync',
      snapshot: buildDirectorSnapshot(),
    });
  }, [buildDirectorSnapshot]);

  broadcastDirectorSnapshotRef.current = broadcastDirectorSnapshot;

  const handleSetPeerManager = useCallback(
    (peerId: string, isManager: boolean) => {
      if (roleRef.current !== 'host') return;
      const gov = useGovernanceStore.getState();
      gov.setPeerManager(peerId, isManager);
      const target = peers.find((p) => p.peerId === peerId);
      meshRef.current?.broadcastCommand({
        type: 'director:role_update',
        targetPeerId: peerId,
        isManager,
        permissions: gov.managerPermissions,
        hostName: displayNameRef.current || 'Studio Host',
      });
      if (isManager) {
        syncedManagersRef.current.add(peerId);
        broadcastDirectorSnapshot();
        notify(
          target
            ? `Promoted ${target.displayName} to Co-Director (Manager).`
            : 'Promoted peer to Co-Director.'
        );
      } else {
        syncedManagersRef.current.delete(peerId);
        notify(
          target
            ? `Revoked Co-Director permissions for ${target.displayName}.`
            : 'Revoked Co-Director permissions.'
        );
      }
    },
    [broadcastDirectorSnapshot, notify, peers]
  );

  // Keep fresh Host StudioControlBus runtime context available to MCP & Remote Managers
  getControlBusContextRef.current = (): ControlBusRuntimeContext => ({
    hostPeerId: localPeerId,
    hostName: displayName || 'Studio Host',
    roomCode,
    roomTitle,
    allSources,
    peers,
    knocks,
    markers,
    soundPads,
    recordingState,
    isLiveRtmp,
    onAdmitKnock: handleAdmitKnock,
    onDeclineKnock: handleDeclineKnock,
    onDisconnectPeer: handleDisconnectPeer,
    onSetPeerManager: handleSetPeerManager,
    onDropMarker: handleDropMarker,
    onTriggerPad: handleTriggerPad,
    onSendChat: handleSendChat,
    onConnectStreamChat: handleConnectStreamChatDirect,
    onDisconnectStreamChat: handleDisconnectStreamChatDirect,
    onStartRecording: handleStartRecording,
    onStopRecording: handleStopRecording,
    onStartRtmp: handleStartRtmp,
    onStopRtmp: handleStopRtmp,
  });

  // Sync Local Streamable HTTP MCP Server lifecycle (Host-only, opt-in)
  useEffect(() => {
    void mcpBridgeRef.current?.configure(
      role === 'host' && mcpEnabled,
      mcpToken,
      lanServerStatus?.running ? lanServerStatus.port : undefined
    );
  }, [role, mcpEnabled, mcpToken, lanServerStatus?.running, lanServerStatus?.port]);

  // Automatically deliver role_update + initial snapshot when a promoted/invite Manager connects over P2P
  useEffect(() => {
    if (role !== 'host') return;
    const connectedIds = new Set(
      peers.filter((p) => p.connectionState === 'connected').map((p) => p.peerId)
    );
    const gov = useGovernanceStore.getState();

    // Prune managers whose peers are no longer present in the room
    const presentIds = new Set(peers.map((p) => p.peerId));
    for (const peerId of Object.keys(managerPeerIds)) {
      if (managerPeerIds[peerId] && !presentIds.has(peerId)) {
        syncedManagersRef.current.delete(peerId);
      }
    }

    let deliveredAny = false;
    for (const peerId of connectedIds) {
      if (managerPeerIds[peerId] && !syncedManagersRef.current.has(peerId)) {
        syncedManagersRef.current.add(peerId);
        meshRef.current?.broadcastCommand({
          type: 'director:role_update',
          targetPeerId: peerId,
          isManager: true,
          permissions: gov.managerPermissions,
          hostName: displayName || 'Studio Host',
        });
        deliveredAny = true;
      }
    }
    if (deliveredAny) {
      broadcastDirectorSnapshot();
    }
  }, [peers, role, managerPeerIds, displayName, broadcastDirectorSnapshot]);

  // Broadcast live permission updates to active Managers whenever Host toggles permission scopes
  useEffect(() => {
    if (role !== 'host') return;
    const activeManagers = Object.entries(managerPeerIds).filter(([, active]) => active);
    if (activeManagers.length === 0) return;
    for (const [peerId] of activeManagers) {
      meshRef.current?.broadcastCommand({
        type: 'director:role_update',
        targetPeerId: peerId,
        isManager: true,
        permissions: managerPermissions,
        hostName: displayName || 'Studio Host',
      });
    }
  }, [role, managerPermissions, managerPeerIds, displayName]);

  // Debounced live DirectorStateSnapshot sync to Remote Managers whenever Host studio state changes
  useEffect(() => {
    if (role !== 'host') return;
    const hasManagers = Object.values(managerPeerIds).some(Boolean);
    if (!hasManagers) return;
    const timer = setTimeout(() => {
      broadcastDirectorSnapshot();
    }, 80);
    return () => clearTimeout(timer);
  }, [
    role,
    managerPeerIds,
    managerPermissions,
    remoteControlPaused,
    scenes,
    activeSceneId,
    transitionMode,
    lowerThirds,
    activeLowerThirdId,
    tickerEnabled,
    tickerText,
    showBugEnabled,
    blankedSourceIds,
    mutedPeerIds,
    peerVolumes,
    knocks,
    allSources,
    streamChatMessages,
    pinnedChatMessage,
    chatSceneSourceEnabled,
    twitchChannel,
    twitchState,
    youtubeTarget,
    youtubeState,
    mediaEnabled,
    mediaClips,
    activeMediaClipId,
    mediaPlaying,
    mediaLoop,
    mediaMuted,
    mediaVolume,
    mediaMixToBroadcast,
    mediaAutoPlayOnStage,
    slidesEnabled,
    slides,
    activeSlideIndex,
    slideFitMode,
    showSlideNumber,
    agendaEnabled,
    agendaTitle,
    showAgendaList,
    showBroadcastTimer,
    agendaItems,
    timerMode,
    timerDurationSec,
    timerRemainingSec,
    timerElapsedSec,
    timerRunning,
    recordingState,
    isLiveRtmp,
    broadcastDirectorSnapshot,
  ]);

  // Studio keyboard shortcuts (`M` for quick marker, `1`-`6` for soundboard pads)
  useEffect(() => {
    if (view !== 'studio' || !canAccessStudio) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        if (isCoDirector) {
          handleDispatchDirectorAction({
            kind: 'interaction:drop_marker',
            category: 'Highlight',
            label: 'Hotkey Marker',
          });
        } else {
          handleDropMarker('Highlight', 'Hotkey Marker');
        }
      } else if (e.key >= '1' && e.key <= '6') {
        const pad = soundPads.find((p) => p.hotkey === e.key);
        if (pad) {
          e.preventDefault();
          if (isCoDirector) {
            handleDispatchDirectorAction({ kind: 'interaction:trigger_pad', padId: pad.id });
          } else {
            handleTriggerPad(pad);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    view,
    canAccessStudio,
    isCoDirector,
    handleDispatchDirectorAction,
    handleDropMarker,
    handleTriggerPad,
    soundPads,
  ]);

  const effectivePeopleCount = !canAccessStudio
    ? roomRoster.length > 0
      ? roomRoster.length
      : peers.length + 1
    : isCoDirector
      ? remoteDirectorSnapshot?.sources.length ?? allSources.length
      : allSources.length;
  const effectiveKnocksCount = isCoDirector
    ? remoteDirectorSnapshot?.knocks.length ?? 0
    : knocks.length;

  const activeSourcesCount = isCoDirector
    ? Number(Boolean(remoteDirectorSnapshot?.customSources?.media.enabled)) +
      Number(Boolean(remoteDirectorSnapshot?.customSources?.slides.enabled)) +
      Number(Boolean(remoteDirectorSnapshot?.customSources?.agenda.enabled)) +
      Number(Boolean(remoteDirectorSnapshot?.chatSceneSourceEnabled))
    : Number(mediaEnabled) +
      Number(slidesEnabled) +
      Number(agendaEnabled) +
      Number(chatSceneSourceEnabled);

  const hasConfiguredRtmpTargets = useMemo(
    () =>
      rtmpAccounts.some(
        (acc) =>
          acc.enabled &&
          (acc.authMode === 'oauth' ||
            (acc.rtmpUrl.trim().length > 0 && acc.streamKey.trim().length > 0))
      ),
    [rtmpAccounts]
  );

  const handleSidebarNavigate = useCallback((nextView: SidebarViewId) => {
    setView(nextView);
  }, []);

  const handleCycleTheme = useCallback(() => {
    const next = cycleThemeMode();
    notify(
      next === 'system'
        ? 'Appearance: System theme.'
        : next === 'light'
          ? 'Appearance: Light mode.'
          : 'Appearance: Dark mode.'
    );
  }, [cycleThemeMode, notify]);

  const handleOpenSourcesCategory = useCallback((cat?: SourcesCategory) => {
    if (cat) setSourcesCategory(cat);
    setView('sources');
  }, []);

  const handleOpenSettingsCategory = useCallback((cat?: SettingsCategory) => {
    if (cat) setSettingsCategory(cat);
    setView('settings');
  }, []);

  if (!accountOnboarded) {
    return (
      <FirstStartupOnboarding
        initialName={displayName}
        onComplete={(chosenName) => {
          completeOnboarding(chosenName);
          notify(`Welcome, ${chosenName}.`);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0E1013] dark:text-[#F2F4F8]">
      {/* Collapsible Left Sidebar (Replaces Top Bar Completely; Auto-Collapses in Studio) */}
      {view !== 'guest-knock' && (
        <AppSidebar
          activeView={view}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onNavigate={handleSidebarNavigate}
          meetingName={roomTitle.trim() || roomCode}
          role={role}
          canAccessStudio={canAccessStudio}
          peopleCount={effectivePeopleCount}
          knocksCount={effectiveKnocksCount}
          activeSourcesCount={activeSourcesCount}
          isLiveOrRecording={recordingState === 'recording' || isLiveRtmp}
          themeMode={themeMode}
          onCycleTheme={handleCycleTheme}
          onOpenConnectModal={() => setConnectOpen(true)}
          accountName={displayName}
          accountProfilePic={accountProfilePic}
          accountTagline={accountTagline}
          onOpenAccountSettings={() => handleOpenSettingsCategory('account')}
        />
      )}

      {/* Main Active View */}
      <main className="flex-1 min-w-0 min-h-0">
        {view === 'home' && (
          <StartupHomeView
            displayName={displayName}
            setDisplayName={setDisplayName}
            defaultRoomTitle={roomTitle}
            defaultRoomCode={roomCode}
            lanPeers={lanPeers}
            onStartAsHost={handleStartAsHostFromHome}
            onStartAsGuest={handleStartAsGuestFromHome}
            onRejoinHistoryEntry={handleRejoinHistoryEntry}
            onSelectLanPeer={handleSelectLanPeerFromHome}
          />
        )}

        {view === 'guest-knock' && (
          <GuestKnockScreen
            roomCode={roomCode}
            displayName={displayName}
            onDisplayNameChange={setDisplayName}
            localSources={localSources}
            getLocalAudioDb={getAudioLevelDb}
            micMuted={micMuted}
            cameraOff={cameraOff}
            onToggleMic={handleToggleMic}
            onToggleCamera={handleToggleCamera}
            onAddScreenShare={() => void handleAddScreenShare()}
            knockStatus={knockStatus}
            knockMessage={knockMessage}
            hostNameHint={hostNameHint}
            mediaPermissionState={mediaPermissionState}
            mediaError={mediaError}
            canResetMediaPermissions={Boolean(nativeCaps?.canResetMediaPermissions)}
            onEnableMedia={() => void acquireMedia()}
            onResetMediaPermissions={() => void handleResetMediaPermissions()}
            onRequestJoin={handleRequestJoinRoom}
            onCancelInvite={() => {
              setPendingIrohHostTicket(null);
              setPendingManagerToken(null);
              setKnockStatus('ready');
              setKnockMessage(null);
              setRoomCode(makeRoomCode());
              setView('home');
              if (
                window.location.search.includes('join=') ||
                window.location.search.includes('iroh=') ||
                window.location.search.includes('room=') ||
                window.location.search.includes('mgr=') ||
                window.location.search.includes('net=') ||
                window.location.search.includes('relay=') ||
                window.location.search.includes('ws=')
              ) {
                window.history.replaceState({}, '', window.location.pathname);
              }
            }}
          />
        )}

        {view === 'greenroom' && (
          <GreenRoomView
            displayName={displayName}
            roomTitle={roomTitle}
            roomCode={roomCode}
            role={role}
            qualityPreset={qualityPreset}
            setQualityPreset={setQualityPreset}
            rawStudioAudio={rawStudioAudio}
            setRawStudioAudio={setRawStudioAudio}
            cameras={cameras}
            microphones={microphones}
            selectedCameraId={selectedCameraId}
            selectedMicId={selectedMicId}
            onSelectCamera={(id) => {
              setSelectedCameraId(id);
              void acquireMedia(id, selectedMicId);
            }}
            onSelectMic={(id) => {
              setSelectedMicId(id);
              void acquireMedia(selectedCameraId, id);
            }}
            localStream={primaryLocalCam?.stream || null}
            localCameras={localSources.filter((s) => s.kind === 'camera')}
            mediaError={mediaError}
            mediaPermissionState={mediaPermissionState}
            canResetMediaPermissions={Boolean(nativeCaps?.canResetMediaPermissions)}
            micMuted={micMuted}
            cameraOff={cameraOff}
            onToggleMic={handleToggleMic}
            onToggleCamera={handleToggleCamera}
            onEnableMedia={() => void acquireMedia()}
            onRetryDevices={() => void acquireMedia()}
            onResetMediaPermissions={() => void handleResetMediaPermissions()}
            onTestSpeakers={() => {
              audioBusRef.current?.playCalibrationChime();
              notify('Playing 440Hz / 880Hz headphone calibration chime.');
            }}
            getAudioLevelDb={getAudioLevelDb}
            lanPeers={lanPeers}
            onJoinLanPeer={handleJoinLanPeer}
            onGuestQuickJoin={handleGuestQuickJoin}
            initialGuestTarget={greenRoomGuestTarget}
            onOpenConnectModal={() => setConnectOpen(true)}
            onBackToHome={() => setView('home')}
            onEnterStudio={() => {
              if (role === 'host') {
                useConnectionHistoryStore.getState().recordConnection({
                  role: 'host',
                  roomTitle: roomTitle.trim() || 'Live Studio',
                  roomCode,
                });
              }
              setView('call');
            }}
          />
        )}

        {view === 'studio' && canAccessStudio && (
          <StudioStageView
            session={activeSession}
            displayName={displayName}
            roomTitle={roomTitle}
            roomCode={roomCode}
            role={role}
            isManagerMode={isCoDirector}
            managerPermissions={grantedManagerPermissions}
            remoteDirectorSnapshot={remoteDirectorSnapshot}
            onDispatchDirectorAction={handleDispatchDirectorAction}
            qualityPreset={qualityPreset}
            localSources={localSources}
            allSources={allSources}
            availableCameras={cameras}
            micMuted={micMuted}
            cameraOff={cameraOff}
            getAudioLevelDb={getAudioLevelDb}
            peers={peers}
            knocks={knocks}
            onAdmitKnock={handleAdmitKnock}
            onDeclineKnock={handleDeclineKnock}
            recordingState={recordingState}
            countdownSeconds={countdownSeconds}
            elapsedUs={elapsedUs}
            localChunksSaved={localChunksSaved}
            localBytesSaved={localBytesSaved}
            markers={markers}
            chatMessages={chatMessages}
            soundPads={soundPads}
            activePadId={activePadId}
            mixSoundboardIntoWav={mixSoundboardIntoWav}
            onToggleMixSoundboard={(v) => {
              setMixSoundboardIntoWav(v);
              audioBusRef.current?.setMixSoundboardIntoRecording(v);
            }}
            onToggleMic={handleToggleMic}
            onToggleCamera={handleToggleCamera}
            onAddExtraCamera={(id, lbl) => void handleAddExtraCamera(id, lbl)}
            onAddScreenShare={() => void handleAddScreenShare()}
            onRemoveLocalSource={handleRemoveLocalSource}
            onStartRecording={handleStartRecording}
            onStopRecording={handleStopRecording}
            onStartRtmp={handleStartRtmp}
            onStopRtmp={handleStopRtmp}
            hasConfiguredRtmpTargets={hasConfiguredRtmpTargets}
            onDropMarker={handleDropMarker}
            onTriggerPad={handleTriggerPad}
            onUploadPadFile={(padId, file) => void handleUploadPadFile(padId, file)}
            onUpdatePadVolume={handleUpdatePadVolume}
            onSendChat={handleSendChat}
            onConnectStreamChat={handleConnectStreamChat}
            onDisconnectStreamChat={handleDisconnectStreamChat}
            onPinChatMessage={handlePinChatMessage}
            onToggleChatSceneSource={handleToggleChatSceneSource}
            onOpenSources={handleOpenSourcesCategory}
            onNotify={notify}
            onOpenConnectModal={() => setConnectOpen(true)}
            onDisconnectPeer={handleDisconnectPeer}
            onOpenSettings={handleOpenSettingsCategory}
            callMode={roomCallMode}
            onChangeCallMode={role === 'host' ? handleChangeRoomCallMode : undefined}
          />
        )}

        {view === 'sources' && canAccessStudio && (
          <SourcesWorkspaceView
            isManagerMode={isCoDirector}
            canControlSources={
              role === 'host' || (isCoDirector && Boolean(grantedManagerPermissions.production))
            }
            canManageStreamChat={
              role === 'host' || (isCoDirector && Boolean(grantedManagerPermissions.interaction))
            }
            roomTitle={roomTitle}
            initialCategory={sourcesCategory}
            mediaSourceStream={mediaSourceStream}
            slideDeckStream={slideDeckStream}
            agendaBoardStream={agendaBoardStream}
            chatSceneStream={chatSceneStream}
            remoteDirectorSnapshot={remoteDirectorSnapshot}
            chatMessages={chatMessages}
            onSendStudioChat={handleSendChat}
            onConnectStreamChat={handleConnectStreamChat}
            onDisconnectStreamChat={handleDisconnectStreamChat}
            onPinChatMessage={handlePinChatMessage}
            onToggleChatSceneSource={handleToggleChatSceneSource}
            onToggleCustomSource={handleToggleCustomSource}
            onDispatchDirectorAction={handleDispatchDirectorAction}
            onOpenStudio={() => setView('studio')}
            onNotify={notify}
          />
        )}

        {view === 'people' && (
          <PeopleDirectorView
            allSources={allSources}
            peers={peers}
            knocks={knocks}
            micMuted={micMuted}
            getLocalAudioDb={getAudioLevelDb}
            onToggleLocalMic={handleToggleMic}
            onAdmitKnock={handleAdmitKnock}
            onDeclineKnock={handleDeclineKnock}
            onDisconnectPeer={handleDisconnectPeer}
            onSetPeerManager={role === 'host' ? handleSetPeerManager : undefined}
            onOpenInviteModal={() => setConnectOpen(true)}
            isManagerMode={isCoDirector}
            isGuestReadOnly={!canAccessStudio}
            localPeerId={localPeerId}
            localDisplayName={displayName}
            localCameraOff={cameraOff}
            roomRoster={roomRoster}
            managerPermissions={grantedManagerPermissions}
            remoteDirectorSnapshot={remoteDirectorSnapshot}
            onDispatchDirectorAction={handleDispatchDirectorAction}
          />
        )}

        {view === 'call' && (
          <CallsView
            role={role}
            displayName={displayName}
            localAvatarUrl={accountProfilePic}
            roomTitle={roomTitle}
            roomCode={roomCode}
            callMode={roomCallMode}
            onChangeCallMode={role === 'host' ? handleChangeRoomCallMode : undefined}
            allSources={allSources}
            localSources={localSources}
            peers={peers}
            lanPeers={lanPeers}
            knocks={knocks}
            onAdmitKnock={role === 'host' ? handleAdmitKnock : undefined}
            onDeclineKnock={role === 'host' ? handleDeclineKnock : undefined}
            micMuted={micMuted}
            cameraOff={cameraOff}
            recordingState={recordingState}
            countdownSeconds={countdownSeconds}
            elapsedUs={elapsedUs}
            localChunksSaved={localChunksSaved}
            localBytesSaved={localBytesSaved}
            isLiveRtmp={isLiveRtmp}
            chatMessages={chatMessages}
            getLocalAudioDb={getAudioLevelDb}
            onToggleMic={handleToggleMic}
            onToggleCamera={handleToggleCamera}
            onAddScreenShare={() => void handleAddScreenShare()}
            onRemoveLocalSource={handleRemoveLocalSource}
            onSendChat={handleSendChat}
            onJoinLanPeer={handleJoinLanPeer}
            onOpenConnectModal={() => setConnectOpen(true)}
            onLeaveCall={handleLeaveCall}
            onOpenStudio={canAccessStudio ? () => setView('studio') : undefined}
          />
        )}

        {view === 'settings' && (
          <SettingsWorkspaceView
            role={role}
            canAccessStudio={canAccessStudio}
            initialCategory={settingsCategory}
            vaultRefreshToken={vaultRefreshToken}
            runtime={runtime}
            irohTicket={irohTicket}
            irohSignalStatus={irohSignalStatus}
            lanBeaconConnected={lanBeaconConnected}
            onStartRtmp={handleStartRtmp}
            onStopRtmp={handleStopRtmp}
            onRefreshIrohTicket={handleRefreshIrohTicket}
            onApplyNetworkPosture={handleApplyNetworkPosture}
            onToggleEmbeddedLanServer={handleToggleEmbeddedLanServer}
            onApplySignalingUrl={handleApplySignalingUrl}
            onBackToSession={() => setView(canAccessStudio ? lastSessionView : 'call')}
            backLabel={canAccessStudio && lastSessionView === 'studio' ? 'Studio' : 'Calls'}
            onNotify={notify}
          />
        )}
      </main>

      {/* Streamlined Invite Guests & Connect Peers Modal (Link, QR, Nearby, Auto-Detect + Offline Disclosure) */}
      <ConnectPeerModal
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        role={role}
        roomTitle={roomTitle}
        roomCode={roomCode}
        runtime={runtime}
        lanPeers={lanPeers}
        irohTicket={irohTicket}
        irohSignalStatus={irohSignalStatus}
        onJoinLanPeer={handleJoinLanPeer}
        onSmartJoin={handleGuestQuickJoin}
        onCreateOffer={async () => {
          if (!meshRef.current) throw new Error('P2P mesh unavailable');
          const res = await meshRef.current.createServerlessOffer();
          logCommand('local', `ticket:offer generated (${res.ticket.length} chars)`);
          return res;
        }}
        onAcceptOffer={async (ticket) => {
          if (!meshRef.current) throw new Error('P2P mesh unavailable');
          const res = await meshRef.current.acceptServerlessOffer(ticket);
          logCommand('local', `ticket:answer generated for ${res.hostName}`);
          setRoomTitle(res.roomTitle);
          setView(roleRef.current === 'host' ? 'studio' : 'call');
          return res;
        }}
        onCompleteAnswer={async (tempPeerId, answerTicket) => {
          if (!meshRef.current) throw new Error('P2P mesh unavailable');
          const res = await meshRef.current.completeServerlessHandshake(tempPeerId, answerTicket);
          logCommand('local', `ticket:connected peer=${res.peerName}`);
          setView('studio');
          return res;
        }}
        onRefreshIrohTicket={handleRefreshIrohTicket}
        onOpenNetworkSettings={() => {
          setConnectOpen(false);
          handleOpenSettingsCategory('network');
        }}
        onNotify={notify}
      />

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-lg border border-slate-700 bg-[#14171C] text-[#F2F4F8] text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
