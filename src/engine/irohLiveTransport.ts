import { buildMoqProgramNamespace, buildMoqTrackNamespace } from '../core/transportPolicy';
import type {
  MediaProtocol,
  MediaSourceItem,
  PeerNode,
  PeerRole,
  StoredChunk,
  StudioCommand,
  TransportKind,
} from '../core/types';
import type { MediaTransportAdapter } from './mediaTransport';
import { invokeTauriCommand, isTauriRuntime } from './runtimeBridge';

export interface IrohHostSessionInfo {
  nodeId: string;
  ticket: string;
  programNamespace: string;
}

export interface IrohLiveCallbacks {
  onPeersChanged: (peers: PeerNode[]) => void;
  onTicketReady?: (ticket: string) => void;
}

/**
 * Native Tauri 2 `iroh-live` (QUIC + Media over QUIC + iroh-blobs) transport adapter.
 *
 * Bridges Studio track publishing, Program Return subscriptions, and BLAKE3 ISO chunk
 * syncing to the Rust core in `src-tauri/src/lib.rs` via `window.__TAURI_INTERNALS__`.
 * In a standard Web Browser, `isAvailable()` returns `false` and the Hybrid Coordinator
 * automatically routes all peers through `WebRtcTransportAdapter`.
 */
export class IrohLiveTransportAdapter implements MediaTransportAdapter {
  public readonly protocol: MediaProtocol = 'iroh-live';

  private localPeerId: string;
  private roomCode = 'STUDIO';
  private localRole: PeerRole;
  private localTicket: string | null = null;
  private peers = new Map<string, PeerNode>();
  private callbacks: IrohLiveCallbacks;

  constructor(localPeerId: string, localRole: PeerRole, callbacks: IrohLiveCallbacks) {
    this.localPeerId = localPeerId;
    this.localRole = localRole;
    this.callbacks = callbacks;
  }

  public isAvailable(): boolean {
    return isTauriRuntime();
  }

  public getLocalTicket(): string | null {
    return this.localTicket;
  }

  public async ensureHostSession(roomCode: string): Promise<string | null> {
    this.roomCode = roomCode;
    if (!this.isAvailable()) return null;
    try {
      const info = await invokeTauriCommand<IrohHostSessionInfo>('iroh_host_start', {
        roomCode,
        peerId: this.localPeerId,
        programNamespace: buildMoqProgramNamespace(roomCode),
      });
      if (info?.ticket) {
        this.localTicket = info.ticket;
        this.callbacks.onTicketReady?.(info.ticket);
        return info.ticket;
      }
    } catch {
      // Rust Iroh feature not enabled or failed — coordinator falls back to WebRTC
    }
    return null;
  }

  public updateIdentity(_displayName: string, role: PeerRole, _roomTitle: string): void {
    this.localRole = role;
  }

  public setProgramReturnStream(_stream: MediaStream | null): void {
    // Native Rust encoder publishes `fieldcast/<room>/program` directly over MoQ
  }

  public syncLocalSources(sources: MediaSourceItem[]): void {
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
  }

  public async connectPeer(
    peerId: string,
    displayName: string,
    role: PeerRole,
    _transport: TransportKind,
    options?: { irohTicket?: string; roomCode?: string }
  ): Promise<void> {
    if (!this.isAvailable()) {
      throw new Error('iroh-live transport requires the Native Tauri 2 runtime.');
    }
    if (!options?.irohTicket) {
      throw new Error('Missing Iroh NodeTicket for native QUIC handshake.');
    }
    if (options.roomCode) {
      this.roomCode = options.roomCode;
    }

    const res = await invokeTauriCommand<{ connected: boolean; peerNodeId?: string }>(
      'iroh_connect_ticket',
      {
        roomCode: this.roomCode,
        peerId,
        ticket: options.irohTicket,
        role: this.localRole,
      }
    );

    if (!res?.connected) {
      throw new Error('Native iroh-live endpoint declined or is in scaffold mode.');
    }

    const node: PeerNode = {
      peerId,
      displayName,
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
    this.peers.set(peerId, node);
    this.emitPeers();
  }

  public disconnectPeer(peerId: string): void {
    if (!this.peers.has(peerId)) return;
    this.peers.delete(peerId);
    this.emitPeers();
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
    void invokeTauriCommand('iroh_sync_iso_blob', {
      sessionId: chunk.sessionId,
      chunkKey: chunk.key,
      sha256: chunk.sha256,
      byteLength: chunk.byteLength,
    }).catch(() => {});
  }

  public getPeers(): PeerNode[] {
    return Array.from(this.peers.values());
  }

  private emitPeers(): void {
    this.callbacks.onPeersChanged(this.getPeers());
  }

  public dispose(): void {
    this.peers.clear();
    if (this.isAvailable()) {
      void invokeTauriCommand('iroh_stop_session', { roomCode: this.roomCode }).catch(() => {});
    }
  }
}
