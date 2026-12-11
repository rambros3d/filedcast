import { parseStudioCommand } from '../core/schemas';
import { decodeServerlessTicket, encodeServerlessTicket, sha256Hex } from '../core/ticketCodec';
import { saveChunk, updateChunkSyncStatus } from '../core/vaultDb';
import type {
  MediaSourceItem,
  PeerNode,
  PeerRole,
  RemoteSourceDescriptor,
  StoredChunk,
  StudioCommand,
  TransportKind,
} from '../core/types';
import type { StudioAudioBus } from './audioBus';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const FRAME_SLICE_BYTES = 48 * 1024; // 48KB safe WebRTC DataChannel frame size

interface IncomingTransfer {
  meta: Extract<StudioCommand, { type: 'chunk:meta' }>;
  frames: Map<number, Uint8Array>;
  receivedBytes: number;
  startedAt: number;
}

interface PeerConnectionBundle {
  peerId: string;
  pc: RTCPeerConnection;
  ctrlChannel: RTCDataChannel | null;
  syncChannel: RTCDataChannel | null;
  node: PeerNode;
  incomingTransfers: Map<string, IncomingTransfer>;
  transferCounter: number;
  pendingAcks: Map<string, { resolve: (ok: boolean) => void; startedAt: number; bytes: number }>;
  sendQueue: StoredChunk[];
  sending: boolean;
  // Tracks we are currently sending to this peer
  sourceSenders: Map<string, RTCRtpSender>; // sourceId -> video sender (Guest -> Host)
  audioSender: RTCRtpSender | null;
  programVideoSender: RTCRtpSender | null; // Host -> Guest Program Return video
  // Streams received from this peer
  remoteStreamsById: Map<string, MediaStream>;
  remoteDescriptors: RemoteSourceDescriptor[];
  remoteProgramStream: MediaStream;
  renegotiating: boolean;
}

export interface P2PMeshCallbacks {
  onPeersChanged: (peers: PeerNode[]) => void;
  onCommandReceived: (fromPeerId: string, cmd: StudioCommand) => void;
  onChunkReceivedByHost: (chunk: StoredChunk) => void;
  onLanSignalSend: (targetPeerId: string, payload: unknown) => void;
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 3000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, timeoutMs);
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

function encodeBinaryFrame(transferId: string, frameIndex: number, slice: Uint8Array): ArrayBuffer {
  const idBytes = new TextEncoder().encode(transferId);
  const headerLen = 2 + idBytes.byteLength + 4;
  const out = new Uint8Array(headerLen + slice.byteLength);
  const view = new DataView(out.buffer);
  view.setUint16(0, idBytes.byteLength, false);
  out.set(idBytes, 2);
  view.setUint32(2 + idBytes.byteLength, frameIndex, false);
  out.set(slice, headerLen);
  return out.buffer;
}

function decodeBinaryFrame(buf: ArrayBuffer): { transferId: string; frameIndex: number; slice: Uint8Array } {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const idLen = view.getUint16(0, false);
  const transferId = new TextDecoder().decode(bytes.subarray(2, 2 + idLen));
  const frameIndex = view.getUint32(2 + idLen, false);
  const slice = bytes.subarray(2 + idLen + 4);
  return { transferId, frameIndex, slice };
}

async function applySenderBitrateCap(sender: RTCRtpSender, maxBitrateBps: number): Promise<void> {
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxBitrate = maxBitrateBps;
    await sender.setParameters(params);
  } catch {
    // Some browsers restrict bitrate clamping before negotiation completes
  }
}

/**
 * Fieldcast v2 Host-Star Multi-Stream WebRTC Engine:
 * - Guest -> Host: sends all local cameras/screens (capped to lightweight preview bitrates
 *   while recording full 1080p HD + 48kHz WAV locally) + processed audio + `sources:sync` metadata.
 * - Host -> Guest: sends 1 single live 30fps Program Return video track (from ProgramCompositor)
 *   + dedicated Mix-Minus audio track (so every guest sees live scenes/PiPs/overlays with zero self-echo).
 * - Supports dynamic mid-call camera/screen add/remove via seamless `rtc:renegotiate` over DataChannel.
 * - Preserves Offline Zero-Server QR/SDP tickets and SHA-256 verified progressive ISO sync.
 */
export class P2PStudioMesh {
  private localPeerId: string;
  private localDisplayName: string;
  private localRole: PeerRole;
  private roomTitle: string;
  private audioBus: StudioAudioBus;
  private localSources: MediaSourceItem[] = [];
  private programReturnStream: MediaStream | null = null;
  private programReturnProvider: (() => MediaStream | null) | null = null;
  private callbacks: P2PMeshCallbacks;
  private bundles = new Map<string, PeerConnectionBundle>();

  constructor(
    localPeerId: string,
    localDisplayName: string,
    localRole: PeerRole,
    roomTitle: string,
    audioBus: StudioAudioBus,
    callbacks: P2PMeshCallbacks
  ) {
    this.localPeerId = localPeerId;
    this.localDisplayName = localDisplayName;
    this.localRole = localRole;
    this.roomTitle = roomTitle;
    this.audioBus = audioBus;
    this.callbacks = callbacks;
  }

  public updateIdentity(displayName: string, role: PeerRole, roomTitle: string): void {
    this.localDisplayName = displayName;
    this.localRole = role;
    this.roomTitle = roomTitle;
    this.broadcastCommand({
      type: 'peer:hello',
      peerId: this.localPeerId,
      displayName,
      role,
    });
    if (role === 'guest') {
      this.broadcastLocalSourceDescriptors();
    }
  }

  /**
   * Host sets the live Program Compositor MediaStream to transmit as the single return feed
   * to every connected Guest.
   */
  public setProgramReturnStreamProvider(provider: (() => MediaStream | null) | null): void {
    this.programReturnProvider = provider;
  }

  public setProgramReturnStream(stream: MediaStream | null): void {
    this.programReturnStream = stream;
    if (this.localRole !== 'host') return;
    const videoTrack = stream?.getVideoTracks()[0] || null;
    for (const bundle of this.bundles.values()) {
      if (bundle.programVideoSender && videoTrack) {
        void bundle.programVideoSender.replaceTrack(videoTrack);
      } else if (!bundle.programVideoSender && videoTrack && stream) {
        bundle.programVideoSender = bundle.pc.addTrack(videoTrack, stream);
        void applySenderBitrateCap(bundle.programVideoSender, 2_200_000);
        void this.renegotiateBundle(bundle);
      }
    }
  }

  /**
   * Syncs local multi-camera and multi-screen sources.
   * For Guests, dynamically adds/removes WebRTC video tracks to the Host and broadcasts `sources:sync`.
   */
  public syncLocalSources(sources: MediaSourceItem[]): void {
    this.localSources = sources;
    if (this.localRole !== 'guest') return;

    const currentIds = new Set(sources.map((s) => s.sourceId));
    for (const bundle of this.bundles.values()) {
      let needsRenegotiate = false;

      // Remove tracks for sources that were removed locally
      for (const [srcId, sender] of bundle.sourceSenders.entries()) {
        if (!currentIds.has(srcId)) {
          try {
            bundle.pc.removeTrack(sender);
          } catch {
            // ignore
          }
          bundle.sourceSenders.delete(srcId);
          needsRenegotiate = true;
        }
      }

      // Add or replace tracks for active local sources
      for (const src of sources) {
        const videoTrack = src.stream.getVideoTracks()[0];
        if (!videoTrack) continue;
        const existingSender = bundle.sourceSenders.get(src.sourceId);
        if (existingSender) {
          if (existingSender.track?.id !== videoTrack.id) {
            void existingSender.replaceTrack(videoTrack);
          }
        } else {
          const sender = bundle.pc.addTrack(videoTrack, src.stream);
          bundle.sourceSenders.set(src.sourceId, sender);
          void applySenderBitrateCap(sender, src.kind === 'screen' ? 1_400_000 : 750_000);
          needsRenegotiate = true;
        }
      }

      // Ensure outbound local audio track is attached
      const audioTrack = this.audioBus.getOutboundAudioTrack();
      if (audioTrack) {
        if (bundle.audioSender) {
          if (bundle.audioSender.track?.id !== audioTrack.id) {
            void bundle.audioSender.replaceTrack(audioTrack);
          }
        } else {
          bundle.audioSender = bundle.pc.addTrack(audioTrack, new MediaStream([audioTrack]));
          needsRenegotiate = true;
        }
      }

      this.sendLocalSourceDescriptorsToPeer(bundle.peerId);
      if (needsRenegotiate && bundle.ctrlChannel?.readyState === 'open') {
        void this.renegotiateBundle(bundle);
      }
    }
  }

  private getLocalSourceDescriptors(): RemoteSourceDescriptor[] {
    return this.localSources.map((s) => ({
      sourceId: s.sourceId,
      streamId: s.stream.id,
      kind: s.kind,
      label: s.label,
    }));
  }

  private sendLocalSourceDescriptorsToPeer(peerId: string): void {
    this.sendToPeer(peerId, {
      type: 'sources:sync',
      peerId: this.localPeerId,
      ownerName: this.localDisplayName,
      ownerRole: this.localRole,
      sources: this.getLocalSourceDescriptors(),
    });
  }

  private broadcastLocalSourceDescriptors(): void {
    for (const bundle of this.bundles.values()) {
      this.sendLocalSourceDescriptorsToPeer(bundle.peerId);
    }
  }

  private async renegotiateBundle(bundle: PeerConnectionBundle): Promise<void> {
    if (bundle.renegotiating || bundle.pc.signalingState !== 'stable') return;
    if (!bundle.ctrlChannel || bundle.ctrlChannel.readyState !== 'open') return;
    bundle.renegotiating = true;
    try {
      const offer = await bundle.pc.createOffer();
      await bundle.pc.setLocalDescription(offer);
      this.sendToPeer(bundle.peerId, {
        type: 'rtc:renegotiate',
        kind: 'offer',
        sdp: offer.sdp || '',
      });
    } catch {
      // ignore transient renegotiation race
    } finally {
      bundle.renegotiating = false;
    }
  }

  private rebuildRemoteSources(bundle: PeerConnectionBundle): void {
    if (this.localRole === 'guest') {
      // Guests receive Host's single Program Return feed (not individual raw sources)
      bundle.node.programReturnStream = bundle.remoteProgramStream;
      bundle.node.sources = [];
      return;
    }

    // Host builds typed MediaSourceItem[] from the Guest's remote streams + descriptors
    const matchedStreams = new Set<string>();
    const nextSources: MediaSourceItem[] = [];

    for (const desc of bundle.remoteDescriptors) {
      const stream = bundle.remoteStreamsById.get(desc.streamId);
      if (stream && stream.getVideoTracks().some((t) => t.readyState !== 'ended')) {
        matchedStreams.add(desc.streamId);
        nextSources.push({
          sourceId: `${bundle.peerId}:${desc.sourceId}`,
          streamId: desc.streamId,
          ownerPeerId: bundle.peerId,
          ownerName: bundle.node.displayName,
          ownerRole: bundle.node.role,
          kind: desc.kind,
          label: desc.label,
          stream,
          isLocal: false,
          muted: bundle.node.micMuted,
          cameraOff: desc.kind === 'camera' ? bundle.node.cameraOff : false,
        });
      }
    }

    // Fallback for video streams that arrived before `sources:sync`
    let fallbackIndex = 1;
    for (const [streamId, stream] of bundle.remoteStreamsById.entries()) {
      if (matchedStreams.has(streamId)) continue;
      const liveVideoTracks = stream.getVideoTracks().filter((t) => t.readyState !== 'ended');
      if (liveVideoTracks.length === 0) continue;
      nextSources.push({
        sourceId: `${bundle.peerId}:stream-${streamId.slice(0, 8)}`,
        streamId,
        ownerPeerId: bundle.peerId,
        ownerName: bundle.node.displayName,
        ownerRole: bundle.node.role,
        kind: fallbackIndex === 1 ? 'camera' : 'screen',
        label: fallbackIndex === 1 ? 'Primary Camera' : `Feed ${fallbackIndex}`,
        stream,
        isLocal: false,
        muted: bundle.node.micMuted,
        cameraOff: fallbackIndex === 1 ? bundle.node.cameraOff : false,
      });
      fallbackIndex += 1;
    }

    bundle.node.sources = nextSources;
  }

  private createBundle(
    peerId: string,
    displayName: string,
    role: PeerRole,
    transport: TransportKind,
    isInitiator: boolean
  ): PeerConnectionBundle {
    const existing = this.bundles.get(peerId);
    if (existing) {
      this.audioBus.unregisterRemotePeerAudio(peerId);
      existing.pc.close();
      this.bundles.delete(peerId);
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const remoteProgramStream = new MediaStream();

    const bundle: PeerConnectionBundle = {
      peerId,
      pc,
      ctrlChannel: null,
      syncChannel: null,
      node: {
        peerId,
        displayName,
        role,
        transport,
        protocol: 'webrtc',
        connectionState: 'connecting',
        micMuted: false,
        cameraOff: false,
        recording: false,
        audioLevelDb: -60,
        sources: [],
        programReturnStream: this.localRole === 'guest' ? remoteProgramStream : null,
        sync: {
          chunksTotal: 0,
          chunksVerified: 0,
          bytesTransferred: 0,
          bytesTotal: 0,
          throughputBps: 0,
          lastAckAt: 0,
        },
      },
      incomingTransfers: new Map(),
      transferCounter: 0,
      pendingAcks: new Map(),
      sendQueue: [],
      sending: false,
      sourceSenders: new Map(),
      audioSender: null,
      programVideoSender: null,
      remoteStreamsById: new Map(),
      remoteDescriptors: [],
      remoteProgramStream,
      renegotiating: false,
    };

    // Attach initial tracks according to Host-Star role
    if (this.localRole === 'host') {
      // Host sends 1 single live Program Return video stream + per-guest Mix-Minus audio
      const activeReturnStream = this.programReturnStream ?? this.programReturnProvider?.() ?? null;
      const progVideoTrack = activeReturnStream?.getVideoTracks()[0];
      const mixMinusAudioTrack = this.audioBus.getMixMinusTrackForPeer(peerId);
      const returnContainer = new MediaStream();
      if (progVideoTrack) {
        returnContainer.addTrack(progVideoTrack);
        bundle.programVideoSender = pc.addTrack(progVideoTrack, returnContainer);
        void applySenderBitrateCap(bundle.programVideoSender, 2_200_000);
      }
      if (mixMinusAudioTrack) {
        returnContainer.addTrack(mixMinusAudioTrack);
        bundle.audioSender = pc.addTrack(mixMinusAudioTrack, returnContainer);
      }
    } else {
      // Guest sends all local cameras/screens (preview bitrate capped) + local processed audio
      for (const src of this.localSources) {
        const vt = src.stream.getVideoTracks()[0];
        if (vt) {
          const sender = pc.addTrack(vt, src.stream);
          bundle.sourceSenders.set(src.sourceId, sender);
          void applySenderBitrateCap(sender, src.kind === 'screen' ? 1_400_000 : 750_000);
        }
      }
      const audioTrack = this.audioBus.getOutboundAudioTrack();
      if (audioTrack) {
        bundle.audioSender = pc.addTrack(audioTrack, new MediaStream([audioTrack]));
      }
    }

    pc.ontrack = (ev) => {
      const track = ev.track;
      const incomingStream = ev.streams[0] || new MediaStream([track]);

      if (this.localRole === 'guest') {
        // Guest receives Host's single Program Return Feed (video + mix-minus audio)
        if (!bundle.remoteProgramStream.getTracks().some((t) => t.id === track.id)) {
          bundle.remoteProgramStream.addTrack(track);
        }
        bundle.node.programReturnStream = bundle.remoteProgramStream;
        this.emitPeers();
        return;
      }

      // Host receives Guest's audio + one or more video streams (multi-cam + screens)
      if (track.kind === 'audio') {
        const audioStream = new MediaStream([track]);
        this.audioBus.registerRemotePeerAudio(bundle.peerId, audioStream);
      } else if (track.kind === 'video') {
        const existingStream = bundle.remoteStreamsById.get(incomingStream.id);
        if (existingStream) {
          if (!existingStream.getTracks().some((t) => t.id === track.id)) {
            existingStream.addTrack(track);
          }
        } else {
          bundle.remoteStreamsById.set(incomingStream.id, incomingStream);
        }
        track.onended = () => {
          this.rebuildRemoteSources(bundle);
          this.emitPeers();
        };
        this.rebuildRemoteSources(bundle);
      }
      this.emitPeers();
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') bundle.node.connectionState = 'connected';
      else if (st === 'connecting' || st === 'new') bundle.node.connectionState = 'connecting';
      else if (st === 'failed') bundle.node.connectionState = 'failed';
      else {
        bundle.node.connectionState = 'disconnected';
        if (this.localRole === 'host') {
          this.audioBus.unregisterRemotePeerAudio(bundle.peerId);
        }
      }
      this.emitPeers();
    };

    if (isInitiator) {
      const ctrl = pc.createDataChannel('fieldcast-ctrl', { ordered: true });
      const sync = pc.createDataChannel('fieldcast-sync', { ordered: true });
      this.wireCtrlChannel(bundle, ctrl);
      this.wireSyncChannel(bundle, sync);
    } else {
      pc.ondatachannel = (ev) => {
        if (ev.channel.label === 'fieldcast-ctrl') {
          this.wireCtrlChannel(bundle, ev.channel);
        } else if (ev.channel.label === 'fieldcast-sync') {
          this.wireSyncChannel(bundle, ev.channel);
        }
      };
    }

    this.bundles.set(peerId, bundle);
    this.emitPeers();
    return bundle;
  }

  private wireCtrlChannel(bundle: PeerConnectionBundle, ch: RTCDataChannel): void {
    bundle.ctrlChannel = ch;
    ch.onopen = () => {
      this.sendToPeer(bundle.peerId, {
        type: 'peer:hello',
        peerId: this.localPeerId,
        displayName: this.localDisplayName,
        role: this.localRole,
      });
      if (this.localRole === 'guest') {
        this.sendLocalSourceDescriptorsToPeer(bundle.peerId);
      }
      this.emitPeers();
    };
    ch.onmessage = (ev) => {
      const cmd = parseStudioCommand(String(ev.data));
      if (!cmd) return;
      this.handleIncomingCommand(bundle, cmd);
    };
  }

  private wireSyncChannel(bundle: PeerConnectionBundle, ch: RTCDataChannel): void {
    bundle.syncChannel = ch;
    ch.binaryType = 'arraybuffer';
    ch.bufferedAmountLowThreshold = 128 * 1024;
    ch.onopen = () => {
      void this.drainSendQueue(bundle);
    };
    ch.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        void this.handleIncomingBinaryFrame(bundle, ev.data);
      }
    };
  }

  private handleIncomingCommand(bundle: PeerConnectionBundle, cmd: StudioCommand): void {
    if (cmd.type === 'peer:hello') {
      bundle.node.displayName = cmd.displayName;
      bundle.node.role = cmd.role;
      this.rebuildRemoteSources(bundle);
      this.emitPeers();
      return;
    }
    if (cmd.type === 'peer:state') {
      bundle.node.micMuted = cmd.micMuted;
      bundle.node.cameraOff = cmd.cameraOff;
      bundle.node.recording = cmd.recording;
      this.rebuildRemoteSources(bundle);
      this.emitPeers();
      return;
    }
    if (cmd.type === 'sources:sync') {
      bundle.node.displayName = cmd.ownerName;
      bundle.node.role = cmd.ownerRole;
      bundle.remoteDescriptors = cmd.sources;
      this.rebuildRemoteSources(bundle);
      this.emitPeers();
      return;
    }
    if (cmd.type === 'rtc:renegotiate') {
      void this.handleRenegotiateCommand(bundle, cmd);
      return;
    }
    if (cmd.type === 'chunk:meta') {
      bundle.incomingTransfers.set(cmd.transferId, {
        meta: cmd,
        frames: new Map(),
        receivedBytes: 0,
        startedAt: performance.now(),
      });
      bundle.node.sync.chunksTotal = Math.max(bundle.node.sync.chunksTotal, cmd.sequenceIndex + 1);
      bundle.node.sync.bytesTotal += cmd.byteLength;
      this.emitPeers();
      return;
    }
    if (cmd.type === 'chunk:ack') {
      const pending = bundle.pendingAcks.get(cmd.transferId);
      if (pending) {
        bundle.pendingAcks.delete(cmd.transferId);
        const elapsedSec = Math.max(0.05, (performance.now() - pending.startedAt) / 1000);
        if (cmd.ok) {
          bundle.node.sync.chunksVerified += 1;
          bundle.node.sync.bytesTransferred += pending.bytes;
          bundle.node.sync.throughputBps = Math.round(pending.bytes / elapsedSec);
          bundle.node.sync.lastAckAt = Date.now();
          void updateChunkSyncStatus(cmd.key, 'verified');
          this.emitPeers();
        }
        pending.resolve(cmd.ok);
      }
      return;
    }

    this.callbacks.onCommandReceived(bundle.peerId, cmd);
  }

  private async handleRenegotiateCommand(
    bundle: PeerConnectionBundle,
    cmd: Extract<StudioCommand, { type: 'rtc:renegotiate' }>
  ): Promise<void> {
    try {
      if (cmd.kind === 'offer') {
        await bundle.pc.setRemoteDescription({ type: 'offer', sdp: cmd.sdp });
        const answer = await bundle.pc.createAnswer();
        await bundle.pc.setLocalDescription(answer);
        this.sendToPeer(bundle.peerId, {
          type: 'rtc:renegotiate',
          kind: 'answer',
          sdp: answer.sdp || '',
        });
      } else if (cmd.kind === 'answer' && bundle.pc.signalingState === 'have-local-offer') {
        await bundle.pc.setRemoteDescription({ type: 'answer', sdp: cmd.sdp });
      }
    } catch {
      // ignore transient glare
    }
  }

  private async handleIncomingBinaryFrame(bundle: PeerConnectionBundle, buf: ArrayBuffer): Promise<void> {
    const { transferId, frameIndex, slice } = decodeBinaryFrame(buf);
    const transfer = bundle.incomingTransfers.get(transferId);
    if (!transfer) return;

    transfer.frames.set(frameIndex, slice);
    transfer.receivedBytes += slice.byteLength;

    if (transfer.frames.size < transfer.meta.totalFrames) return;

    const merged = new Uint8Array(transfer.meta.byteLength);
    let offset = 0;
    for (let i = 0; i < transfer.meta.totalFrames; i++) {
      const part = transfer.frames.get(i);
      if (!part) return;
      merged.set(part, offset);
      offset += part.byteLength;
    }
    bundle.incomingTransfers.delete(transferId);

    const computedSha = await sha256Hex(merged.buffer);
    const key = `${transfer.meta.sessionId}:${transfer.meta.peerId}:${transfer.meta.trackKind}:${transfer.meta.sequenceIndex}`;

    if (computedSha !== transfer.meta.sha256) {
      this.sendToPeer(bundle.peerId, {
        type: 'chunk:ack',
        transferId,
        key,
        sha256: computedSha,
        ok: false,
        error: 'SHA-256 checksum mismatch',
      });
      return;
    }

    const stored: StoredChunk = {
      key,
      sessionId: transfer.meta.sessionId,
      peerId: transfer.meta.peerId,
      peerName: transfer.meta.peerName,
      trackKind: transfer.meta.trackKind,
      sequenceIndex: transfer.meta.sequenceIndex,
      mimeType: transfer.meta.mimeType,
      sampleRate: transfer.meta.sampleRate,
      channels: transfer.meta.channels,
      offsetUs: transfer.meta.offsetUs,
      durationUs: transfer.meta.durationUs,
      byteLength: transfer.meta.byteLength,
      sha256: computedSha,
      data: merged.buffer,
      syncStatus: 'verified',
      createdAt: Date.now(),
    };

    await saveChunk(stored);

    const elapsedSec = Math.max(0.05, (performance.now() - transfer.startedAt) / 1000);
    bundle.node.sync.chunksVerified += 1;
    bundle.node.sync.bytesTransferred += stored.byteLength;
    bundle.node.sync.throughputBps = Math.round(stored.byteLength / elapsedSec);
    bundle.node.sync.lastAckAt = Date.now();
    this.emitPeers();

    this.sendToPeer(bundle.peerId, {
      type: 'chunk:ack',
      transferId,
      key,
      sha256: computedSha,
      ok: true,
    });

    this.callbacks.onChunkReceivedByHost(stored);
  }

  // --- Offline Zero-Server QR / Ticket Fallback ---
  public async createServerlessOffer(): Promise<{ tempPeerId: string; ticket: string }> {
    const tempPeerId = `ticket-${crypto.randomUUID().slice(0, 8)}`;
    const bundle = this.createBundle(tempPeerId, 'Pending Guest', 'guest', 'qr-ticket', true);

    const offer = await bundle.pc.createOffer();
    await bundle.pc.setLocalDescription(offer);
    await waitForIceGathering(bundle.pc);

    const sdp = bundle.pc.localDescription?.sdp || offer.sdp || '';
    const ticket = encodeServerlessTicket({
      v: 1,
      kind: 'offer',
      peerId: this.localPeerId,
      name: this.localDisplayName,
      role: this.localRole,
      room: this.roomTitle,
      sdp,
    });

    return { tempPeerId, ticket };
  }

  public async acceptServerlessOffer(
    offerTicket: string
  ): Promise<{ peerId: string; hostName: string; roomTitle: string; answerTicket: string }> {
    const parsed = decodeServerlessTicket(offerTicket);
    if (parsed.kind !== 'offer') {
      throw new Error('Expected an FC-OFFER ticket from the Host.');
    }

    const bundle = this.createBundle(parsed.peerId, parsed.name, parsed.role, 'qr-ticket', false);
    await bundle.pc.setRemoteDescription({ type: 'offer', sdp: parsed.sdp });
    const answer = await bundle.pc.createAnswer();
    await bundle.pc.setLocalDescription(answer);
    await waitForIceGathering(bundle.pc);

    const answerSdp = bundle.pc.localDescription?.sdp || answer.sdp || '';
    const answerTicket = encodeServerlessTicket({
      v: 1,
      kind: 'answer',
      peerId: this.localPeerId,
      name: this.localDisplayName,
      role: this.localRole,
      room: parsed.room,
      sdp: answerSdp,
    });

    return {
      peerId: parsed.peerId,
      hostName: parsed.name,
      roomTitle: parsed.room,
      answerTicket,
    };
  }

  public async completeServerlessHandshake(
    tempPeerId: string,
    answerTicket: string
  ): Promise<{ peerName: string }> {
    const parsed = decodeServerlessTicket(answerTicket);
    if (parsed.kind !== 'answer') {
      throw new Error('Expected an FC-ANSWER ticket from the Guest.');
    }

    const bundle = this.bundles.get(tempPeerId);
    if (!bundle) {
      throw new Error('No pending invite offer found. Generate a new invite ticket first.');
    }

    await bundle.pc.setRemoteDescription({ type: 'answer', sdp: parsed.sdp });
    this.bundles.delete(tempPeerId);
    bundle.peerId = parsed.peerId;
    bundle.node.peerId = parsed.peerId;
    bundle.node.displayName = parsed.name;
    bundle.node.role = parsed.role;
    this.bundles.set(parsed.peerId, bundle);
    this.emitPeers();

    return { peerName: parsed.name };
  }

  // --- 1-Click Invite Link & ZeroConf LAN Negotiation ---
  public async connectViaSignal(
    targetPeerId: string,
    targetName: string,
    targetRole: PeerRole,
    transport: TransportKind = 'invite-link'
  ): Promise<void> {
    const bundle = this.createBundle(targetPeerId, targetName, targetRole, transport, true);
    bundle.pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.callbacks.onLanSignalSend(targetPeerId, {
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    const offer = await bundle.pc.createOffer();
    await bundle.pc.setLocalDescription(offer);
    this.callbacks.onLanSignalSend(targetPeerId, {
      kind: 'offer',
      sdp: offer.sdp,
      transport,
    });
  }

  public async handleLanSignal(
    fromPeerId: string,
    displayName: string,
    role: PeerRole,
    payload: unknown
  ): Promise<void> {
    const msg = payload as {
      kind?: string;
      sdp?: string;
      candidate?: RTCIceCandidateInit;
      transport?: TransportKind;
    };
    if (!msg || typeof msg.kind !== 'string') return;

    if (msg.kind === 'offer' && msg.sdp) {
      const bundle = this.createBundle(
        fromPeerId,
        displayName,
        role,
        msg.transport || 'invite-link',
        false
      );
      bundle.pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.callbacks.onLanSignalSend(fromPeerId, {
            kind: 'ice',
            candidate: ev.candidate.toJSON(),
          });
        }
      };
      await bundle.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
      const answer = await bundle.pc.createAnswer();
      await bundle.pc.setLocalDescription(answer);
      this.callbacks.onLanSignalSend(fromPeerId, {
        kind: 'answer',
        sdp: answer.sdp,
      });
    } else if (msg.kind === 'answer' && msg.sdp) {
      const bundle = this.bundles.get(fromPeerId);
      if (bundle) {
        await bundle.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
      }
    } else if (msg.kind === 'ice' && msg.candidate) {
      const bundle = this.bundles.get(fromPeerId);
      if (bundle) {
        try {
          await bundle.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          // ignore late/duplicate ICE candidate
        }
      }
    }
  }

  public sendToPeer(peerId: string, cmd: StudioCommand): void {
    const bundle = this.bundles.get(peerId);
    if (bundle?.ctrlChannel && bundle.ctrlChannel.readyState === 'open') {
      bundle.ctrlChannel.send(JSON.stringify(cmd));
    }
  }

  public broadcastCommand(cmd: StudioCommand): void {
    for (const bundle of this.bundles.values()) {
      if (bundle.ctrlChannel && bundle.ctrlChannel.readyState === 'open') {
        bundle.ctrlChannel.send(JSON.stringify(cmd));
      }
    }
  }

  public enqueueChunkForHostSync(chunk: StoredChunk): void {
    if (chunk.trackKind === 'program') return; // Program master stays on Host
    for (const bundle of this.bundles.values()) {
      if (bundle.node.role === 'host' || this.localRole === 'guest') {
        bundle.sendQueue.push(chunk);
        bundle.node.sync.chunksTotal += 1;
        bundle.node.sync.bytesTotal += chunk.byteLength;
        this.emitPeers();
        void this.drainSendQueue(bundle);
      }
    }
  }

  private async drainSendQueue(bundle: PeerConnectionBundle): Promise<void> {
    if (bundle.sending) return;
    if (!bundle.syncChannel || bundle.syncChannel.readyState !== 'open') return;
    if (!bundle.ctrlChannel || bundle.ctrlChannel.readyState !== 'open') return;

    bundle.sending = true;
    try {
      while (bundle.sendQueue.length > 0) {
        if (!bundle.syncChannel || bundle.syncChannel.readyState !== 'open') break;
        const chunk = bundle.sendQueue.shift()!;
        const transferId = `t${++bundle.transferCounter}`;
        const bytes = new Uint8Array(chunk.data);
        const totalFrames = Math.max(1, Math.ceil(bytes.byteLength / FRAME_SLICE_BYTES));

        await updateChunkSyncStatus(chunk.key, 'transferring');

        this.sendToPeer(bundle.peerId, {
          type: 'chunk:meta',
          transferId,
          sessionId: chunk.sessionId,
          peerId: chunk.peerId,
          peerName: chunk.peerName,
          trackKind: chunk.trackKind,
          sequenceIndex: chunk.sequenceIndex,
          mimeType: chunk.mimeType,
          sampleRate: chunk.sampleRate,
          channels: chunk.channels,
          offsetUs: chunk.offsetUs,
          durationUs: chunk.durationUs,
          byteLength: chunk.byteLength,
          totalFrames,
          sha256: chunk.sha256,
        });

        const ackPromise = new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => {
            bundle.pendingAcks.delete(transferId);
            resolve(false);
          }, 15_000);
          bundle.pendingAcks.set(transferId, {
            resolve: (ok) => {
              clearTimeout(timer);
              resolve(ok);
            },
            startedAt: performance.now(),
            bytes: chunk.byteLength,
          });
        });

        for (let i = 0; i < totalFrames; i++) {
          const start = i * FRAME_SLICE_BYTES;
          const end = Math.min(bytes.byteLength, start + FRAME_SLICE_BYTES);
          const slice = bytes.subarray(start, end);
          const frame = encodeBinaryFrame(transferId, i, slice);

          while (bundle.syncChannel.bufferedAmount > 512 * 1024) {
            await new Promise<void>((r) => {
              if (!bundle.syncChannel) {
                r();
                return;
              }
              bundle.syncChannel.onbufferedamountlow = () => r();
              setTimeout(r, 80);
            });
          }
          bundle.syncChannel.send(frame);
        }

        const ackOk = await ackPromise;
        if (!ackOk && bundle.syncChannel.readyState === 'open') {
          bundle.sendQueue.unshift(chunk);
          break;
        }
      }
    } finally {
      bundle.sending = false;
    }
  }

  public disconnectPeer(peerId: string): void {
    const bundle = this.bundles.get(peerId);
    if (bundle) {
      if (this.localRole === 'host') {
        this.audioBus.unregisterRemotePeerAudio(peerId);
      }
      bundle.pc.close();
      this.bundles.delete(peerId);
      this.emitPeers();
    }
  }

  public getPeers(): PeerNode[] {
    return Array.from(this.bundles.values()).map((b) => ({
      ...b.node,
      sources: [...b.node.sources],
      sync: { ...b.node.sync },
    }));
  }

  private emitPeers(): void {
    this.callbacks.onPeersChanged(this.getPeers());
  }

  public dispose(): void {
    for (const bundle of this.bundles.values()) {
      if (this.localRole === 'host') {
        this.audioBus.unregisterRemotePeerAudio(bundle.peerId);
      }
      bundle.pc.close();
    }
    this.bundles.clear();
  }
}
