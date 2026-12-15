import { parseStudioCommand } from '../core/schemas';
import { sha256Hex } from '../core/ticketCodec';
import { buildMoqProgramNamespace, buildMoqTrackNamespace } from '../core/transportPolicy';
import { saveChunk, updateChunkSyncStatus } from '../core/vaultDb';
import type {
  IrohEndpointStatusSnapshot,
  MediaProtocol,
  MediaSourceItem,
  NetworkPosture,
  PeerNode,
  PeerRole,
  StoredChunk,
  StudioCommand,
  TransportKind,
} from '../core/types';
import {
  IrohMediaBridge,
  arrayBufferToBase64,
  base64ToUint8Array,
} from './irohMediaBridge';
import type { MediaTransportAdapter } from './mediaTransport';
import {
  invokeTauriCommand,
  isTauriRuntime,
  listenTauriEvent,
} from './runtimeBridge';

export interface IrohHostSessionInfo {
  nodeId: string;
  ticket: string;
  programNamespace: string;
  nativeQuicEnabled: boolean;
  posture: string;
}

export interface IrohLiveCallbacks {
  onPeersChanged: (peers: PeerNode[]) => void;
  onCommandReceived?: (fromPeerId: string, cmd: StudioCommand) => void;
  onChunkReceivedByHost?: (chunk: StoredChunk) => void;
  onTicketReady?: (ticket: string) => void;
  onStatusChanged?: (status: IrohEndpointStatusSnapshot) => void;
}

interface InboundPeerConnectedPayload {
  peerId: string;
  endpointId: string;
  displayName: string;
  role: string;
  roomCode: string;
}

interface InboundPeerDisconnectedPayload {
  peerId: string;
  endpointId: string;
}

interface InboundCommandPayload {
  fromPeerId: string;
  roomCode: string;
  commandJson: string;
}

interface InboundMediaPayload {
  fromPeerId: string;
  sourceId: string;
  mimeType: string;
  isInit: boolean;
  seq: number;
  dataBase64: string;
}

interface InboundIsoPayload {
  fromPeerId: string;
  sessionId: string;
  chunkKey: string;
  sha256: string;
  byteLength: number;
  dataBase64: string;
}

/**
 * Native Tauri 2 pure-Rust `iroh` 1.0 QUIC transport adapter.
 *
 * Bridges Studio Control commands, chunked live Media segments (via `IrohMediaBridge`),
 * and SHA-256 verified ISO chunks to `src-tauri/src/iroh_node.rs`.
 * Supports three explicit postures (`lan-only`, `iroh-wan`, `custom-relay`) and
 * 1-step EndpointTicket invites without any central Fieldcast signaling server.
 */
export class IrohLiveTransportAdapter implements MediaTransportAdapter {
  public readonly protocol: MediaProtocol = 'iroh-live';

  private localPeerId: string;
  private localDisplayName = 'Fieldcast Node';
  private roomCode = 'STUDIO';
  private localRole: PeerRole;
  private localTicket: string | null = null;
  private localEndpointId: string | null = null;
  private peers = new Map<string, PeerNode>();
  private endpointToPeerId = new Map<string, string>();
  private callbacks: IrohLiveCallbacks;
  private mediaBridge = new IrohMediaBridge();
  private programReturnStream: MediaStream | null = null;
  private localSources: MediaSourceItem[] = [];
  private unlisteners: Array<() => void> = [];
  private eventsWired = false;

  constructor(localPeerId: string, localRole: PeerRole, callbacks: IrohLiveCallbacks) {
    this.localPeerId = localPeerId;
    this.localRole = localRole;
    this.callbacks = callbacks;
    if (this.isAvailable()) {
      void this.wireNativeEventListeners();
    }
  }

  public isAvailable(): boolean {
    return isTauriRuntime();
  }

  public getLocalTicket(): string | null {
    return this.localTicket;
  }

  public getLocalEndpointId(): string | null {
    return this.localEndpointId;
  }

  private async wireNativeEventListeners(): Promise<void> {
    if (this.eventsWired || !this.isAvailable()) return;
    this.eventsWired = true;

    const u1 = await listenTauriEvent<InboundPeerConnectedPayload>(
      'iroh:peer-connected',
      (payload) => {
        if (!payload?.peerId || payload.peerId === this.localPeerId) return;
        const role: PeerRole = payload.role === 'host' ? 'host' : 'guest';

        // Remove any synthetic `iroh-*` placeholder created by connectPeer() for this endpoint/role
        let placeholder: PeerNode | undefined;
        const mappedId = payload.endpointId
          ? this.endpointToPeerId.get(payload.endpointId)
          : undefined;
        if (mappedId && mappedId !== payload.peerId && mappedId.startsWith('iroh-')) {
          placeholder = this.peers.get(mappedId);
          this.peers.delete(mappedId);
        } else {
          for (const [id, p] of this.peers.entries()) {
            if (id.startsWith('iroh-') && id !== payload.peerId && p.role === role) {
              placeholder = p;
              this.peers.delete(id);
              break;
            }
          }
        }
        if (payload.endpointId) {
          this.endpointToPeerId.set(payload.endpointId, payload.peerId);
        }

        const existing = this.peers.get(payload.peerId) || placeholder;
        const node: PeerNode = existing
          ? {
              ...existing,
              peerId: payload.peerId,
              displayName: payload.displayName || existing.displayName,
              role,
              connectionState: 'connected',
            }
          : {
              peerId: payload.peerId,
              displayName: payload.displayName || 'Iroh Peer',
              role,
              transport: 'iroh-quic',
              protocol: 'iroh-live',
              connectionState: 'connected',
              micMuted: false,
              cameraOff: false,
              recording: false,
              audioLevelDb: -60,
              sources: [],
              programReturnStream: null,
              sync: {
                chunksTotal: 0,
                chunksVerified: 0,
                bytesTransferred: 0,
                bytesTotal: 0,
                throughputBps: 0,
                lastAckAt: Date.now(),
              },
            };
        this.peers.set(payload.peerId, node);
        this.emitPeers();

        // Announce our identity & ensure media stream is flowing to the newly joined peer
        this.broadcastCommand({
          type: 'peer:hello',
          peerId: this.localPeerId,
          displayName: this.localDisplayName,
          role: this.localRole,
        });
        this.ensureMediaPublishingActive();
        this.mediaBridge.replayInitSegments((seg) => {
          void invokeTauriCommand('iroh_send_media_segment', {
            sourceId: seg.sourceId,
            mimeType: seg.mimeType,
            isInit: seg.isInit,
            seq: seg.seq,
            dataBase64: seg.dataBase64,
          }).catch(() => {});
        });
      }
    );

    const u2 = await listenTauriEvent<InboundPeerDisconnectedPayload>(
      'iroh:peer-disconnected',
      (payload) => {
        if (!payload?.peerId) return;
        this.mediaBridge.disposeReceiversForPeer(payload.peerId);
        if (this.peers.delete(payload.peerId)) {
          this.emitPeers();
        }
        if (this.peers.size === 0) {
          this.mediaBridge.disposeAll();
        }
      }
    );

    const u3 = await listenTauriEvent<InboundCommandPayload>('iroh:command', (payload) => {
      if (!payload?.commandJson) return;
      const cmd = parseStudioCommand(payload.commandJson);
      if (!cmd) return;
      const peer = this.peers.get(payload.fromPeerId);
      if (peer) {
        if (cmd.type === 'peer:hello') {
          peer.displayName = cmd.displayName;
          peer.role = cmd.role;
          this.emitPeers();
          return;
        }
        if (cmd.type === 'peer:state') {
          peer.micMuted = cmd.micMuted;
          peer.cameraOff = cmd.cameraOff;
          peer.recording = cmd.recording;
          this.emitPeers();
          return;
        }
      }
      this.callbacks.onCommandReceived?.(payload.fromPeerId, cmd);
    });

    const u4 = await listenTauriEvent<InboundMediaPayload>('iroh:media-segment', (payload) => {
      if (!payload?.fromPeerId || !payload.dataBase64) return;
      const peer = this.peers.get(payload.fromPeerId);
      if (!peer) return;

      const receiverKey = `${payload.fromPeerId}:${payload.sourceId}`;
      this.mediaBridge.feedInboundSegment(
        receiverKey,
        payload.mimeType,
        payload.isInit,
        payload.dataBase64,
        (stream) => {
          const currentPeer = this.peers.get(payload.fromPeerId);
          if (!currentPeer) return;

          if (this.localRole === 'guest' || payload.sourceId === 'program') {
            currentPeer.programReturnStream = stream;
          } else {
            const sourceId = `${payload.fromPeerId}:${payload.sourceId}`;
            const kind = payload.sourceId.includes('screen') ? 'screen' : 'camera';
            const nextSource: MediaSourceItem = {
              sourceId,
              streamId: stream.id,
              ownerPeerId: currentPeer.peerId,
              ownerName: currentPeer.displayName,
              ownerRole: currentPeer.role,
              kind,
              label: kind === 'screen' ? 'Screen Share (Iroh)' : 'Primary Camera (Iroh)',
              stream,
              isLocal: false,
              muted: currentPeer.micMuted,
              cameraOff: currentPeer.cameraOff,
            };
            const others = currentPeer.sources.filter((s) => s.sourceId !== sourceId);
            currentPeer.sources = [...others, nextSource];
          }
          this.emitPeers();
        }
      );
    });

    const u5 = await listenTauriEvent<InboundIsoPayload>('iroh:iso-chunk', (payload) => {
      if (!payload?.dataBase64 || !payload.chunkKey) return;
      void this.handleInboundIsoChunk(payload);
    });

    this.unlisteners.push(u1, u2, u3, u4, u5);
  }

  private async handleInboundIsoChunk(payload: InboundIsoPayload): Promise<void> {
    try {
      const bytes = base64ToUint8Array(payload.dataBase64);
      const buf = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      ) as ArrayBuffer;
      const computed = await sha256Hex(buf);
      if (payload.sha256 && computed !== payload.sha256) {
        return;
      }

      const parts = payload.chunkKey.split(':');
      const trackKind = (parts[2] as StoredChunk['trackKind']) || 'audio-wav';
      const sequenceIndex = Number(parts[3] || 0);
      const peer = this.peers.get(payload.fromPeerId);

      const stored: StoredChunk = {
        key: payload.chunkKey,
        sessionId: payload.sessionId,
        peerId: payload.fromPeerId,
        peerName: peer?.displayName || 'Iroh Guest',
        trackKind,
        sequenceIndex,
        mimeType: trackKind === 'audio-wav' ? 'audio/wav' : 'video/webm',
        offsetUs: sequenceIndex * 2_000_000,
        durationUs: 2_000_000,
        byteLength: buf.byteLength,
        sha256: computed,
        data: buf,
        syncStatus: 'verified',
        createdAt: Date.now(),
      };
      await saveChunk(stored);
      if (peer) {
        peer.sync.chunksVerified += 1;
        peer.sync.chunksTotal = Math.max(peer.sync.chunksTotal, sequenceIndex + 1);
        peer.sync.bytesTransferred += buf.byteLength;
        peer.sync.bytesTotal = Math.max(peer.sync.bytesTotal, peer.sync.bytesTransferred);
        peer.sync.lastAckAt = Date.now();
        this.emitPeers();
      }
      this.callbacks.onChunkReceivedByHost?.(stored);
    } catch {
      // ignore corrupted inbound chunk
    }
  }

  public async configureEndpoint(
    posture: NetworkPosture,
    customRelayUrl?: string
  ): Promise<IrohEndpointStatusSnapshot | null> {
    if (!this.isAvailable()) return null;
    const status = await invokeTauriCommand<IrohEndpointStatusSnapshot>(
      'iroh_configure_endpoint',
      {
        posture,
        customRelayUrl: customRelayUrl || null,
      }
    );
    if (status) {
      this.localEndpointId = status.endpointId;
      if (status.ticket) {
        this.localTicket = status.ticket;
        this.callbacks.onTicketReady?.(status.ticket);
      }
      this.callbacks.onStatusChanged?.(status);
    }
    return status;
  }

  public async ensureHostSession(roomCode: string): Promise<string | null> {
    this.roomCode = roomCode;
    if (!this.isAvailable()) return null;
    try {
      const info = await invokeTauriCommand<IrohHostSessionInfo>('iroh_host_start', {
        roomCode,
        peerId: this.localPeerId,
        displayName: this.localDisplayName,
        programNamespace: buildMoqProgramNamespace(roomCode),
      });
      if (info?.ticket) {
        this.localTicket = info.ticket;
        this.localEndpointId = info.nodeId;
        this.callbacks.onTicketReady?.(info.ticket);
        return info.ticket;
      }
    } catch {
      // coordinator falls back cleanly to WebRTC
    }
    return null;
  }

  public updateIdentity(displayName: string, role: PeerRole, _roomTitle: string): void {
    this.localDisplayName = displayName;
    this.localRole = role;
    if (this.peers.size > 0) {
      this.broadcastCommand({
        type: 'peer:hello',
        peerId: this.localPeerId,
        displayName,
        role,
      });
    }
  }

  public setProgramReturnStream(stream: MediaStream | null): void {
    this.programReturnStream = stream;
    if (this.localRole === 'host' && this.peers.size > 0 && stream) {
      this.startPublishingStream('program', stream);
    }
  }

  public syncLocalSources(sources: MediaSourceItem[]): void {
    this.localSources = sources;
    if (!this.isAvailable() || this.peers.size === 0) return;

    const tracks = sources.map((src) => ({
      sourceId: src.sourceId,
      kind: src.kind,
      label: src.label,
      namespace: buildMoqTrackNamespace(this.roomCode, this.localPeerId, src.sourceId),
    }));
    void invokeTauriCommand('iroh_publish_tracks', {
      roomCode: this.roomCode,
      peerId: this.localPeerId,
      tracks,
    }).catch(() => {});

    if (this.localRole === 'guest') {
      const primary = sources[0];
      if (primary) {
        this.startPublishingStream(primary.sourceId, primary.stream);
      }
    }
  }

  private ensureMediaPublishingActive(): void {
    if (this.peers.size === 0) return;
    if (this.localRole === 'host' && this.programReturnStream) {
      this.startPublishingStream('program', this.programReturnStream);
    } else if (this.localRole === 'guest' && this.localSources[0]) {
      this.startPublishingStream(this.localSources[0].sourceId, this.localSources[0].stream);
    }
  }

  private startPublishingStream(sourceId: string, stream: MediaStream): void {
    this.mediaBridge.startPublishing(sourceId, stream, (seg) => {
      if (this.peers.size === 0) return;
      void invokeTauriCommand('iroh_send_media_segment', {
        sourceId: seg.sourceId,
        mimeType: seg.mimeType,
        isInit: seg.isInit,
        seq: seg.seq,
        dataBase64: seg.dataBase64,
      }).catch(() => {});
    });
  }

  public async connectPeer(
    peerId: string,
    displayName: string,
    role: PeerRole,
    _transport: TransportKind,
    options?: { irohTicket?: string; roomCode?: string }
  ): Promise<void> {
    if (!this.isAvailable()) {
      throw new Error('Iroh QUIC transport requires the Native Tauri 2 runtime.');
    }
    if (!options?.irohTicket) {
      throw new Error('Missing Iroh EndpointTicket for native QUIC handshake.');
    }
    if (options.roomCode) {
      this.roomCode = options.roomCode;
    }

    const res = await invokeTauriCommand<{
      connected: boolean;
      peerNodeId?: string;
      error?: string;
    }>('iroh_connect_ticket', {
      roomCode: this.roomCode,
      peerId: this.localPeerId,
      ticket: options.irohTicket.trim(),
      role: this.localRole,
      displayName: this.localDisplayName,
    });

    if (!res?.connected) {
      throw new Error(res?.error || 'Native Iroh QUIC endpoint could not reach peer.');
    }

    if (res.peerNodeId) {
      const realPeerId = this.endpointToPeerId.get(res.peerNodeId);
      if (realPeerId && this.peers.has(realPeerId)) {
        // `iroh:peer-connected` already registered the real peerId — no placeholder needed.
        this.emitPeers();
        this.ensureMediaPublishingActive();
        return;
      }
      this.endpointToPeerId.set(res.peerNodeId, peerId || `iroh-${res.peerNodeId.slice(-10)}`);
    }

    const resolvedPeerId = peerId || res.peerNodeId || `iroh-${Date.now()}`;
    const node: PeerNode = {
      peerId: resolvedPeerId,
      displayName: displayName || 'Iroh Host',
      role,
      transport: 'iroh-quic',
      protocol: 'iroh-live',
      connectionState: 'connected',
      micMuted: false,
      cameraOff: false,
      recording: false,
      audioLevelDb: -60,
      sources: [],
      programReturnStream: null,
      sync: {
        chunksTotal: 0,
        chunksVerified: 0,
        bytesTransferred: 0,
        bytesTotal: 0,
        throughputBps: 0,
        lastAckAt: Date.now(),
      },
    };
    this.peers.set(resolvedPeerId, node);
    this.emitPeers();
    this.ensureMediaPublishingActive();
  }

  public disconnectPeer(peerId: string): void {
    if (!this.peers.has(peerId)) return;
    this.mediaBridge.disposeReceiversForPeer(peerId);
    this.peers.delete(peerId);
    this.emitPeers();
    if (this.peers.size === 0) {
      this.mediaBridge.disposeAll();
    }
    if (this.isAvailable()) {
      void invokeTauriCommand('iroh_disconnect_peer', { peerId }).catch(() => {});
    }
  }

  public broadcastCommand(cmd: StudioCommand): void {
    if (!this.isAvailable() || this.peers.size === 0) return;
    void invokeTauriCommand('iroh_gossip_broadcast', {
      roomCode: this.roomCode,
      commandJson: JSON.stringify(cmd),
    }).catch(() => {});
  }

  public enqueueChunkForHostSync(chunk: StoredChunk): void {
    if (!this.isAvailable() || this.peers.size === 0) return;
    if (chunk.trackKind === 'program') return;
    const dataBase64 = arrayBufferToBase64(chunk.data);
    void updateChunkSyncStatus(chunk.key, 'transferring');
    void invokeTauriCommand<boolean>('iroh_sync_iso_blob', {
      sessionId: chunk.sessionId,
      chunkKey: chunk.key,
      sha256: chunk.sha256,
      byteLength: chunk.byteLength,
      dataBase64,
    })
      .then((ok) => {
        if (ok) {
          void updateChunkSyncStatus(chunk.key, 'verified');
          for (const p of this.peers.values()) {
            p.sync.chunksVerified += 1;
            p.sync.chunksTotal = Math.max(p.sync.chunksTotal, p.sync.chunksVerified);
            p.sync.bytesTransferred += chunk.byteLength;
            p.sync.bytesTotal = Math.max(p.sync.bytesTotal, p.sync.bytesTransferred);
            p.sync.lastAckAt = Date.now();
          }
          this.emitPeers();
        }
      })
      .catch(() => {});
  }

  public getPeers(): PeerNode[] {
    return Array.from(this.peers.values());
  }

  private emitPeers(): void {
    this.callbacks.onPeersChanged(this.getPeers());
  }

  public dispose(): void {
    this.mediaBridge.disposeAll();
    for (const unlisten of this.unlisteners) {
      try {
        unlisten();
      } catch {
        // ignore
      }
    }
    this.unlisteners = [];
    this.peers.clear();
    if (this.isAvailable()) {
      void invokeTauriCommand('iroh_stop_session', { roomCode: this.roomCode }).catch(() => {});
    }
  }
}
