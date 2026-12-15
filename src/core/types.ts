export type PeerRole = 'host' | 'guest';

export type RecordingState = 'idle' | 'countdown' | 'recording' | 'syncing';

export type MarkerCategory = 'Highlight' | 'Cut' | 'Chapter' | 'Note';

export type TrackKind = 'audio-wav' | 'video' | 'screen' | 'program';

export type SourceKind = 'camera' | 'screen' | 'chat' | 'media' | 'slides' | 'agenda';

export type CustomSourceKind = 'media' | 'slides' | 'agenda';

export const CUSTOM_SOURCE_IDS: Record<CustomSourceKind, string> = {
  media: 'local-media-player',
  slides: 'local-slide-deck',
  agenda: 'local-agenda-board',
};

export type TransportKind = 'lan-zeroconf' | 'invite-link' | 'qr-ticket' | 'iroh-quic';

export type MediaProtocol = 'webrtc' | 'iroh-live';

export type RuntimeMode = 'web' | 'tauri-native';

export type ThemeMode = 'system' | 'light' | 'dark';

export type RoomCallMode = 'meeting' | 'streaming';

export interface RoomRosterEntry {
  peerId: string;
  displayName: string;
  role: PeerRole;
  isManager?: boolean;
  micMuted: boolean;
  cameraOff: boolean;
  cameraCount: number;
  screenCount: number;
  protocol?: MediaProtocol;
}

export type PipCorner = 'br' | 'bl' | 'tr' | 'tl';

export type SlateKind = 'starting-soon' | 'brb' | 'ending';

export type TransitionMode = 'cut' | 'fade';

export type QualityPresetId = '1080p-wav' | '720p-wav' | 'audio-only-wav';

export interface QualityPreset {
  id: QualityPresetId;
  label: string;
  description: string;
  videoWidth: number;
  videoHeight: number;
  frameRate: number;
  videoBitsPerSecond: number;
  audioSampleRate: number;
  videoEnabled: boolean;
}

export const QUALITY_PRESETS: Record<QualityPresetId, QualityPreset> = {
  '1080p-wav': {
    id: '1080p-wav',
    label: '1080p HD + 48kHz WAV',
    description: '1920x1080 @ 30fps (6 Mbps) + uncompressed 48kHz 16-bit PCM WAV',
    videoWidth: 1920,
    videoHeight: 1080,
    frameRate: 30,
    videoBitsPerSecond: 6_000_000,
    audioSampleRate: 48_000,
    videoEnabled: true,
  },
  '720p-wav': {
    id: '720p-wav',
    label: '720p HD + 48kHz WAV',
    description: '1280x720 @ 30fps (3.5 Mbps) + uncompressed 48kHz 16-bit PCM WAV',
    videoWidth: 1280,
    videoHeight: 720,
    frameRate: 30,
    videoBitsPerSecond: 3_500_000,
    audioSampleRate: 48_000,
    videoEnabled: true,
  },
  'audio-only-wav': {
    id: 'audio-only-wav',
    label: 'Audio-Only 48kHz WAV',
    description: 'Zero video overhead, pure studio 48kHz 16-bit PCM WAV master',
    videoWidth: 0,
    videoHeight: 0,
    frameRate: 0,
    videoBitsPerSecond: 0,
    audioSampleRate: 48_000,
    videoEnabled: false,
  },
};

export interface MediaSourceItem {
  sourceId: string;
  streamId: string;
  ownerPeerId: string;
  ownerName: string;
  ownerRole: PeerRole;
  kind: SourceKind;
  label: string;
  stream: MediaStream;
  rawStream?: MediaStream;
  isLocal: boolean;
  deviceId?: string;
  muted?: boolean;
  cameraOff?: boolean;
  videoBlanked?: boolean;
}

export interface RemoteSourceDescriptor {
  sourceId: string;
  streamId: string;
  kind: SourceKind;
  label: string;
}

export interface ComputedSlotRect {
  sourceId: string;
  kind: SourceKind;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  zIndex: number; // 0 = base tile, 10 = floating PiP overlay
  fit: 'contain' | 'cover';
  isPip: boolean;
  pairedOwnerName?: string;
}

export interface WireframeRect {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: SourceKind;
  isPip?: boolean;
}

export interface SceneTemplateSpec {
  id: string;
  name: string;
  shortDesc: string;
  hasPip: boolean;
  ownerPaired: boolean;
  wireframe: WireframeRect[];
}

export interface BroadcastScene {
  id: string;
  name: string;
  isSlate: boolean;
  slateKind?: SlateKind;
  pinnedSourceIds: string[]; // Up to 8 ordered stream IDs
  layoutId: string;
  autoLayout: boolean;
  pipCorner: PipCorner;
  slateTitle?: string;
  slateSubtitle?: string;
  countdownSec?: number;
  slateBackgroundColor?: string;
  slateBackgroundImageUrl?: string;
  slateBackgroundImageName?: string;
}

export interface LowerThirdItem {
  id: string;
  name: string;
  title: string;
  accent: 'crimson' | 'emerald' | 'slate';
}

export type VideoPresetId = 'natural' | 'meet-auto' | 'low-light' | 'warm-studio' | 'crisp-desk';

export interface VideoEffectSettings {
  preset: VideoPresetId;
  autoLowLight: boolean;
  touchUp: 'off' | 'subtle' | 'studio';
  brightness: number; // -40..40
  contrast: number; // -30..40
  saturation: number; // -50..50
  warmth: number; // -30..30
  vignette: boolean;
  bypassRaw: boolean;
  applyToIso: boolean;
}

export interface AudioEffectSettings {
  noiseReduction: 'off' | 'standard' | 'strong';
  highPassEnabled: boolean;
  noiseGateThresholdDb: number; // -60..-25
  voiceClarityEq: boolean;
  autoLevelCompressor: boolean;
  rawBypass: boolean;
  applyToWavIso: boolean;
}

export interface KnockRequest {
  peerId: string;
  roomCode: string;
  displayName: string;
  sourceSummary: string;
  requestedAt: number;
  runtimeMode?: RuntimeMode;
  supportedProtocols?: MediaProtocol[];
  irohTicket?: string;
  requestedManager?: boolean;
  managerToken?: string;
}

export type StreamChatPlatform = 'twitch' | 'youtube';

export type StreamChatConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface StreamChatMessage {
  id: string;
  platform: StreamChatPlatform;
  channel: string;
  authorName: string;
  authorColor?: string;
  roleBadge?: 'broadcaster' | 'moderator' | 'vip' | 'subscriber' | 'member';
  text: string;
  timestamp: number;
}

export type SlideFitMode = 'contain' | 'cover';

export type AgendaItemStatus = 'upcoming' | 'active' | 'done';

export type BroadcastTimerMode = 'countdown' | 'stopwatch' | 'clock';

export interface MediaClipItem {
  id: string;
  name: string;
  objectUrl: string;
  durationSec: number;
  mimeType: string;
  sizeBytes: number;
}

export interface SlideItem {
  id: string;
  title: string;
  previewUrl: string;
  width: number;
  height: number;
  sourceType: 'image' | 'pdf';
}

export interface AgendaTopicItem {
  id: string;
  text: string;
  status: AgendaItemStatus;
}

export interface CustomSourcesSnapshot {
  media: {
    enabled: boolean;
    clips: Array<{ id: string; name: string; durationSec: number }>;
    activeClipId: string | null;
    playing: boolean;
    loop: boolean;
    muted: boolean;
    volume: number;
    mixAudioToBroadcast: boolean;
    autoPlayOnStage: boolean;
    currentTimeSec: number;
    durationSec: number;
  };
  slides: {
    enabled: boolean;
    slides: Array<{ id: string; title: string; sourceType: 'image' | 'pdf' }>;
    activeIndex: number;
    fitMode: SlideFitMode;
    showSlideNumber: boolean;
  };
  agenda: {
    enabled: boolean;
    title: string;
    showAgenda: boolean;
    showTimer: boolean;
    items: AgendaTopicItem[];
    timerMode: BroadcastTimerMode;
    timerDurationSec: number;
    timerRemainingSec: number;
    timerElapsedSec: number;
    timerRunning: boolean;
  };
}

export type DirectorPermissionScope = 'production' | 'people' | 'interaction' | 'lifecycle';

export interface DirectorPermissions {
  production: boolean; // Scenes, layouts, overlays, video/audio effects
  people: boolean; // Mute, blank video, gain, waiting room admit/decline
  interaction: boolean; // Markers, soundboard pads, studio chat, viewer chat spotlights
  lifecycle: boolean; // Start/stop recording, RTMP live stream, disconnect peers
}

export type DirectorActorType = 'host' | 'manager' | 'mcp';

export interface DirectorActivityEntry {
  id: string;
  timestamp: number;
  actorType: DirectorActorType;
  actorName: string;
  scope: DirectorPermissionScope;
  action: string;
  summary: string;
  status: 'ok' | 'denied' | 'error';
  error?: string;
}

export interface DirectorSourceDescriptor {
  sourceId: string;
  ownerPeerId: string;
  ownerName: string;
  ownerRole: PeerRole;
  kind: SourceKind;
  label: string;
  isLocalToHost: boolean;
  muted: boolean;
  cameraOff: boolean;
  videoBlanked: boolean;
}

export type DirectorActionPayload =
  | { kind: 'scene:switch'; sceneId: string }
  | { kind: 'scene:create'; name: string; initialSourceIds?: string[] }
  | { kind: 'scene:delete'; sceneId: string }
  | { kind: 'scene:toggle_source'; sceneId: string; sourceId: string }
  | { kind: 'scene:promote_hero'; sceneId: string; sourceId: string }
  | { kind: 'scene:set_layout'; sceneId: string; layoutId: string; autoLayout?: boolean }
  | { kind: 'scene:set_pip_corner'; sceneId: string; corner: PipCorner }
  | { kind: 'scene:toggle_auto_layout'; sceneId: string }
  | {
      kind: 'scene:update_slate';
      sceneId: string;
      patch: Partial<
        Pick<
          BroadcastScene,
          'slateTitle' | 'slateSubtitle' | 'countdownSec' | 'slateBackgroundColor'
        >
      >;
    }
  | { kind: 'transition:set'; mode: TransitionMode }
  | { kind: 'overlay:toggle_lower_third'; id: string }
  | { kind: 'overlay:add_lower_third'; name: string; title: string; accent: LowerThirdItem['accent'] }
  | { kind: 'overlay:remove_lower_third'; id: string }
  | { kind: 'overlay:set_ticker'; enabled?: boolean; text?: string }
  | { kind: 'overlay:set_show_bug'; enabled: boolean }
  | { kind: 'effects:set_video'; sourceId?: string; patch: Partial<VideoEffectSettings> }
  | { kind: 'effects:set_audio'; patch: Partial<AudioEffectSettings> }
  | { kind: 'people:set_mute'; peerId: string; muted: boolean }
  | { kind: 'people:set_volume'; peerId: string; volume: number }
  | { kind: 'people:set_blank'; sourceId: string; blanked: boolean }
  | { kind: 'people:admit_knock'; peerId: string }
  | { kind: 'people:decline_knock'; peerId: string }
  | { kind: 'people:set_manager'; peerId: string; isManager: boolean }
  | { kind: 'people:disconnect'; peerId: string }
  | { kind: 'interaction:drop_marker'; category: MarkerCategory; label: string }
  | { kind: 'interaction:trigger_pad'; padId: string }
  | { kind: 'interaction:send_chat'; text: string }
  | { kind: 'chat:connect_stream'; platform: StreamChatPlatform; target: string }
  | { kind: 'chat:disconnect_stream'; platform: StreamChatPlatform }
  | { kind: 'chat:pin_message'; messageId: string | null }
  | { kind: 'chat:toggle_scene_source'; enabled: boolean }
  | { kind: 'source:toggle_custom'; sourceKind: CustomSourceKind; enabled: boolean }
  | {
      kind: 'media:control';
      op:
        | 'play'
        | 'pause'
        | 'restart'
        | 'seek'
        | 'set_loop'
        | 'set_mute'
        | 'set_volume'
        | 'select_clip'
        | 'set_auto_play'
        | 'set_broadcast_audio';
      clipId?: string;
      timeSec?: number;
      value?: boolean | number;
    }
  | {
      kind: 'slides:control';
      op: 'next' | 'prev' | 'goto' | 'set_fit' | 'set_show_number';
      index?: number;
      fitMode?: SlideFitMode;
      showNumber?: boolean;
    }
  | {
      kind: 'agenda:set_config';
      title?: string;
      showAgenda?: boolean;
      showTimer?: boolean;
      items?: Array<{ id?: string; text: string; status?: AgendaItemStatus }>;
    }
  | {
      kind: 'agenda:step_topic';
      op: 'next' | 'prev' | 'set_active' | 'toggle_done' | 'add' | 'remove';
      itemId?: string;
      text?: string;
    }
  | {
      kind: 'timer:control';
      op: 'start' | 'pause' | 'reset' | 'set_mode' | 'set_duration';
      mode?: BroadcastTimerMode;
      durationSec?: number;
    }
  | { kind: 'lifecycle:start_recording' }
  | { kind: 'lifecycle:stop_recording' }
  | { kind: 'lifecycle:start_rtmp' }
  | { kind: 'lifecycle:stop_rtmp' };

export interface DirectorStateSnapshot {
  version: number;
  hostPeerId: string;
  hostName: string;
  roomCode: string;
  roomTitle: string;
  scenes: BroadcastScene[];
  activeSceneId: string;
  transitionMode: TransitionMode;
  lowerThirds: LowerThirdItem[];
  activeLowerThirdId: string | null;
  tickerEnabled: boolean;
  tickerText: string;
  showBugEnabled: boolean;
  blankedSourceIds: Record<string, boolean>;
  mutedPeerIds: Record<string, boolean>;
  peerVolumes: Record<string, number>;
  managerPeerIds: Record<string, boolean>;
  knocks: KnockRequest[];
  sources: DirectorSourceDescriptor[];
  streamMessages: StreamChatMessage[];
  pinnedChatMessage: StreamChatMessage | null;
  chatSceneSourceEnabled: boolean;
  twitchChannel: string;
  twitchState: StreamChatConnectionState;
  youtubeTarget: string;
  youtubeState: StreamChatConnectionState;
  customSources: CustomSourcesSnapshot;
  recordingState: RecordingState;
  isLiveRtmp: boolean;
  remoteControlPaused: boolean;
  managerPermissions: DirectorPermissions;
}

export type RtmpPlatform = 'YouTube' | 'Twitch' | 'Kick' | 'Custom';

export type StreamAccountAuthMode = 'oauth' | 'manual';

export type StreamPrivacyStatus = 'public' | 'unlisted' | 'private';

export type StreamLatencyPreference = 'normal' | 'low' | 'ultraLow';

export interface StreamAccount {
  id: string;
  platform: RtmpPlatform;
  authMode: StreamAccountAuthMode;
  label: string;
  channelId?: string;
  channelHandle?: string;
  avatarUrl?: string;
  email?: string;
  rtmpUrl: string;
  /** Manual accounts store their stream key locally; OAuth accounts resolve ingest keys on the server. */
  streamKey: string;
  enabled: boolean;
  /** Null means "Default / Reusable Stream Key"; otherwise points to a ScheduledBroadcast ID. */
  selectedBroadcastId: string | null;
  status: 'idle' | 'streaming' | 'error';
  errorMessage?: string;
  createdAt: number;
}

export interface ScheduledBroadcast {
  id: string;
  accountId: string;
  source: 'youtube-api' | 'youtube-public' | 'local';
  videoId?: string;
  title: string;
  description: string;
  privacyStatus: StreamPrivacyStatus;
  scheduledStartTime: string | null;
  lifeCycleStatus: string;
  boundStreamId?: string | null;
  latencyPreference?: StreamLatencyPreference;
  rtmpUrlOverride?: string | null;
  streamKeyOverride?: string | null;
  maskedKey?: string | null;
}

export interface RtmpTarget {
  id: string;
  platform: RtmpPlatform;
  label: string;
  rtmpUrl: string;
  streamKey: string;
  enabled: boolean;
  status: 'idle' | 'streaming' | 'error';
  errorMessage?: string;
}

export interface StudioSession {
  id: string;
  title: string;
  hostPeerId: string;
  hostName: string;
  createdAt: number;
  endedAt?: number;
  qualityPreset: QualityPresetId;
  durationUs: number; // Exact integer microseconds
  participants: Array<{
    peerId: string;
    displayName: string;
    role: PeerRole;
  }>;
}

export interface StoredChunk {
  key: string; // `${sessionId}:${peerId}:${trackKind}:${sequenceIndex}`
  sessionId: string;
  peerId: string;
  peerName: string;
  trackKind: TrackKind;
  sequenceIndex: number;
  mimeType: string;
  sampleRate?: number;
  channels?: number;
  offsetUs: number; // Exact integer microsecond start offset
  durationUs: number;
  byteLength: number;
  sha256: string;
  data: ArrayBuffer;
  syncStatus: 'local' | 'transferring' | 'verified';
  createdAt: number;
}

export interface StudioMarker {
  id: string;
  sessionId: string;
  offsetUs: number;
  authorPeerId: string;
  authorName: string;
  category: MarkerCategory;
  label: string;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  senderPeerId: string;
  senderName: string;
  role: PeerRole;
  text: string;
  timestamp: number;
}

export interface SoundPad {
  id: string;
  label: string;
  hotkey: string;
  synthPreset?: 'intro' | 'applause' | 'rimshot' | 'whoosh' | 'bell' | 'stinger';
  customBuffer?: AudioBuffer;
  customFileName?: string;
  volume: number;
  durationSec: number;
}

export interface PeerSyncStats {
  chunksTotal: number;
  chunksVerified: number;
  bytesTransferred: number;
  bytesTotal: number;
  throughputBps: number;
  lastAckAt: number;
}

export interface PeerNode {
  peerId: string;
  displayName: string;
  role: PeerRole;
  transport: TransportKind;
  protocol: MediaProtocol;
  connectionState: 'connecting' | 'connected' | 'disconnected' | 'failed';
  micMuted: boolean;
  cameraOff: boolean;
  recording: boolean;
  audioLevelDb: number;
  sources: MediaSourceItem[];
  programReturnStream: MediaStream | null;
  sync: PeerSyncStats;
}

export type NetworkPosture = 'lan-only' | 'iroh-wan' | 'custom-relay';

export type MediaPermissionState =
  | 'idle-prompt'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'fallback-audio';

export interface LanServerStatusSnapshot {
  running: boolean;
  port: number;
  lanIp: string;
  httpUrl: string;
  wsUrl: string;
  localWsUrl: string;
  connectedClients: number;
  activeRooms: number;
}

export interface MdnsStatusSnapshot {
  active: boolean;
  advertised: boolean;
  serviceType: string;
  peerCount: number;
  lastError: string | null;
}

export interface MdnsPeerInfo {
  fullname: string;
  peerId: string;
  displayName: string;
  roomCode: string;
  role: string;
  studioTitle: string;
  ip: string;
  port: number;
  wsUrl: string;
  httpUrl: string;
  irohEndpointId: string | null;
  lastSeen: number;
}

export interface IrohEndpointStatusSnapshot {
  active: boolean;
  posture: NetworkPosture | string;
  relayUrl: string | null;
  endpointId: string | null;
  ticket: string | null;
  connectedPeers: number;
  nativeQuicEnabled: boolean;
}

export interface NativeCapabilitiesSnapshot {
  platform: 'linux' | 'macos' | 'windows' | 'android' | 'unknown';
  nativeQuicCompiled: boolean;
  iroh: IrohEndpointStatusSnapshot;
  lanServer: LanServerStatusSnapshot;
  mdns: MdnsStatusSnapshot;
  canResetMediaPermissions: boolean;
}

export interface LanAnnouncement {
  peerId: string;
  displayName: string;
  role: PeerRole;
  roomCode: string;
  roomTitle: string;
  qualityPreset: string;
  announcedAt: number;
  source: 'ws-beacon' | 'broadcast-channel' | 'mdns-native';
  runtimeMode?: RuntimeMode;
  supportedProtocols?: MediaProtocol[];
  irohTicket?: string;
  lanServerUrl?: string;
  lanWsUrl?: string;
  irohEndpointId?: string;
}

export interface RuntimeCapabilities {
  mode: RuntimeMode;
  platformLabel: string;
  p2pTransport: string;
  discoveryEngine: string;
  storageBackend: string;
  audioCapture: string;
  videoCapture: string;
  supportedProtocols: MediaProtocol[];
  hostDualStack: boolean;
}

export interface TrackSummary {
  peerId: string;
  peerName: string;
  trackKind: TrackKind;
  chunkCount: number;
  verifiedCount: number;
  totalBytes: number;
  durationUs: number;
  mimeType: string;
  sampleRate?: number;
  channels?: number;
}

export type StudioCommand =
  | { type: 'peer:hello'; peerId: string; displayName: string; role: PeerRole }
  | {
      type: 'peer:state';
      peerId: string;
      micMuted: boolean;
      cameraOff: boolean;
      recording: boolean;
    }
  | {
      type: 'sources:sync';
      peerId: string;
      ownerName: string;
      ownerRole: PeerRole;
      sources: RemoteSourceDescriptor[];
    }
  | {
      type: 'rtc:renegotiate';
      kind: 'offer' | 'answer';
      sdp: string;
    }
  | {
      type: 'rec:countdown';
      sessionId: string;
      sessionTitle: string;
      qualityPreset: QualityPresetId;
      startEpochMs: number;
      seconds: number;
    }
  | {
      type: 'rec:start';
      sessionId: string;
      sessionTitle: string;
      qualityPreset: QualityPresetId;
      startEpochMs: number;
    }
  | { type: 'rec:stop'; sessionId: string; durationUs: number }
  | { type: 'marker:add'; marker: StudioMarker }
  | { type: 'chat:send'; message: ChatMessage }
  | { type: 'pad:trigger'; padId: string; label: string; senderName: string }
  | {
      type: 'chunk:meta';
      transferId: string;
      sessionId: string;
      peerId: string;
      peerName: string;
      trackKind: TrackKind;
      sequenceIndex: number;
      mimeType: string;
      sampleRate?: number;
      channels?: number;
      offsetUs: number;
      durationUs: number;
      byteLength: number;
      totalFrames: number;
      sha256: string;
    }
  | {
      type: 'chunk:ack';
      transferId: string;
      key: string;
      sha256: string;
      ok: boolean;
      error?: string;
    }
  | {
      type: 'director:role_update';
      targetPeerId: string;
      isManager: boolean;
      permissions: DirectorPermissions;
      hostName: string;
    }
  | {
      type: 'director:state_sync';
      snapshot: DirectorStateSnapshot;
    }
  | {
      type: 'director:action';
      requestId: string;
      senderName: string;
      action: DirectorActionPayload;
    }
  | {
      type: 'director:action_ack';
      requestId: string;
      targetPeerId: string;
      ok: boolean;
      summary: string;
      error?: string;
    }
  | {
      type: 'room:call_mode';
      mode: RoomCallMode;
      hostName: string;
    }
  | {
      type: 'room:roster';
      participants: RoomRosterEntry[];
    };
