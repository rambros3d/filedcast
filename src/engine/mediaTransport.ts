import type {
  MediaProtocol,
  MediaSourceItem,
  PeerNode,
  PeerRole,
  StoredChunk,
  StudioCommand,
  TransportKind,
} from '../core/types';
import { P2PStudioMesh, type P2PMeshCallbacks } from './p2pMesh';
import type { StudioAudioBus } from './audioBus';

export interface MediaTransportAdapter {
  readonly protocol: MediaProtocol;
  isAvailable(): boolean;
  updateIdentity(displayName: string, role: PeerRole, roomTitle: string): void;
  setProgramReturnStream(stream: MediaStream | null): void;
  syncLocalSources(sources: MediaSourceItem[]): void;
  connectPeer(
    peerId: string,
    displayName: string,
    role: PeerRole,
    transport: TransportKind,
    options?: { irohTicket?: string; roomCode?: string }
  ): Promise<void>;
  disconnectPeer(peerId: string): void;
  broadcastCommand(cmd: StudioCommand): void;
  enqueueChunkForHostSync(chunk: StoredChunk): void;
  getPeers(): PeerNode[];
  dispose(): void;
}

/**
 * WebRTC MediaTransportAdapter wrapping Fieldcast's Host-Star P2PStudioMesh.
 * Active in every Web Browser AND inside Tauri 2 for zero-install Browser Guests.
 */
export class WebRtcTransportAdapter implements MediaTransportAdapter {
  public readonly protocol: MediaProtocol = 'webrtc';
  public readonly mesh: P2PStudioMesh;
  private latestPeers: PeerNode[] = [];

  constructor(
    localPeerId: string,
    localDisplayName: string,
    localRole: PeerRole,
    roomTitle: string,
    audioBus: StudioAudioBus,
    callbacks: P2PMeshCallbacks
  ) {
    this.mesh = new P2PStudioMesh(localPeerId, localDisplayName, localRole, roomTitle, audioBus, {
      ...callbacks,
      onPeersChanged: (peers) => {
        this.latestPeers = peers;
        callbacks.onPeersChanged(peers);
      },
    });
  }

  public isAvailable(): boolean {
    return typeof RTCPeerConnection !== 'undefined';
  }

  public updateIdentity(displayName: string, role: PeerRole, roomTitle: string): void {
    this.mesh.updateIdentity(displayName, role, roomTitle);
  }

  public setProgramReturnStream(stream: MediaStream | null): void {
    this.mesh.setProgramReturnStream(stream);
  }

  public setProgramReturnStreamProvider(provider: (() => MediaStream | null) | null): void {
    this.mesh.setProgramReturnStreamProvider(provider);
  }

  public syncLocalSources(sources: MediaSourceItem[]): void {
    this.mesh.syncLocalSources(sources);
  }

  public async connectPeer(
    peerId: string,
    displayName: string,
    role: PeerRole,
    transport: TransportKind
  ): Promise<void> {
    await this.mesh.connectViaSignal(peerId, displayName, role, transport);
  }

  public disconnectPeer(peerId: string): void {
    this.mesh.disconnectPeer(peerId);
  }

  public broadcastCommand(cmd: StudioCommand): void {
    this.mesh.broadcastCommand(cmd);
  }

  public enqueueChunkForHostSync(chunk: StoredChunk): void {
    this.mesh.enqueueChunkForHostSync(chunk);
  }

  public getPeers(): PeerNode[] {
    return this.latestPeers;
  }

  public dispose(): void {
    this.mesh.dispose();
  }
}
