export type PeerRole = 'host' | 'guest';

export type RecordingState = 'idle' | 'countdown' | 'recording' | 'syncing';

export type MarkerCategory = 'Highlight' | 'Cut' | 'Chapter' | 'Note';

export type TrackKind = 'audio-wav' | 'video' | 'screen' | 'program';

export type SourceKind = 'camera' | 'screen';

export type TransportKind = 'lan-zeroconf' | 'invite-link' | 'qr-ticket' | 'iroh-quic';

export type MediaProtocol = 'webrtc' | 'iroh-live';

export type RuntimeMode = 'web' | 'tauri-native';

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
}

export type RtmpPlatform = 'YouTube' | 'Twitch' | 'Kick' | 'Custom';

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
    };
