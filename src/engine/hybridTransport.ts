import {
  negotiatePeerProtocol,
  type NodeTransportProfile,
  type TransportNegotiationResult,
} from '../core/transportPolicy';
import type {
  MediaSourceItem,
  PeerNode,
  PeerRole,
  RuntimeCapabilities,
  StoredChunk,
  StudioCommand,
  TransportKind,
} from '../core/types';
import type { StudioAudioBus } from './audioBus';
import { IrohLiveTransportAdapter } from './irohLiveTransport';
import { WebRtcTransportAdapter } from './mediaTransport';
import type { P2PMeshCallbacks } from './p2pMesh';

export interface HybridCoordinatorCallbacks extends P2PMeshCallbacks {
  onTransportNegotiated?: (peerName: string, result: TransportNegotiationResult) => void;
  onIrohTicketReady?: (ticket: string) => void;
}

/**
 * Dual-Stack Hybrid Transport Coordinator:
 * - Native Tauri 2 Host runs BOTH `IrohLiveTransportAdapter` (for Native Guests)
 *   and `WebRtcTransportAdapter` (auto-fallback for Browser Guests) simultaneously.
 * - Browser Host runs `WebRtcTransportAdapter` for all guests cleanly.
 * - Merges connected peers from both adapters into one unified `PeerNode[]` list.
 */
export class HybridTransportCoordinator {
  public readonly webrtc: WebRtcTransportAdapter;
  public readonly irohLive: IrohLiveTransportAdapter;
  private runtime: RuntimeCapabilities;
  private localRole: PeerRole;
  private callbacks: HybridCoordinatorCallbacks;

  constructor(
    localPeerId: string,
    localDisplayName: string,
    localRole: PeerRole,
    roomTitle: string,
    runtime: RuntimeCapabilities,
    audioBus: StudioAudioBus,
    callbacks: HybridCoordinatorCallbacks
  ) {
    this.runtime = runtime;
    this.localRole = localRole;
    this.callbacks = callbacks;

    this.webrtc = new WebRtcTransportAdapter(
      localPeerId,
      localDisplayName,
      localRole,
      roomTitle,
      audioBus,
      {
        ...callbacks,
        onPeersChanged: () => this.emitMergedPeers(),
      }
    );

    this.irohLive = new IrohLiveTransportAdapter(localPeerId, localRole, {
      onPeersChanged: () => this.emitMergedPeers(),
      onTicketReady: (ticket) => callbacks.onIrohTicketReady?.(ticket),
    });
  }

  public getLocalProfile(): NodeTransportProfile {
    return {
      runtimeMode: this.runtime.mode,
      supportedProtocols: this.runtime.supportedProtocols,
      irohTicket: this.irohLive.getLocalTicket() || undefined,
    };
  }

  public async ensureNativeHostTicket(roomCode: string): Promise<string | null> {
    if (!this.irohLive.isAvailable()) return null;
    return await this.irohLive.ensureHostSession(roomCode);
  }

  public updateIdentity(displayName: string, role: PeerRole, roomTitle: string): void {
    this.localRole = role;
    this.webrtc.updateIdentity(displayName, role, roomTitle);
    this.irohLive.updateIdentity(displayName, role, roomTitle);
  }

  public setProgramReturnStream(stream: MediaStream | null): void {
    this.webrtc.setProgramReturnStream(stream);
    this.irohLive.setProgramReturnStream(stream);
  }

  public setProgramReturnStreamProvider(provider: (() => MediaStream | null) | null): void {
    this.webrtc.setProgramReturnStreamProvider(provider);
  }

  public syncLocalSources(sources: MediaSourceItem[]): void {
    this.webrtc.syncLocalSources(sources);
    this.irohLive.syncLocalSources(sources);
  }

  /**
   * Connects to a peer by automatically negotiating the optimal transport protocol
   * (`iroh-live` for Native↔Native, automatic `webrtc` fallback for any Browser participant).
   */
  public async connectPeerHybrid(
    peerId: string,
    displayName: string,
    remoteRole: PeerRole,
    discoveryTransport: TransportKind,
    remoteProfile?: Partial<NodeTransportProfile>,
    roomCode?: string
  ): Promise<TransportNegotiationResult> {
    const localProfile = this.getLocalProfile();
    const peerProfile: NodeTransportProfile = {
      runtimeMode: remoteProfile?.runtimeMode || 'web',
      supportedProtocols: remoteProfile?.supportedProtocols || ['webrtc'],
      irohTicket: remoteProfile?.irohTicket,
    };

    const hostProfile = this.localRole === 'host' ? localProfile : peerProfile;
    const guestProfile = this.localRole === 'host' ? peerProfile : localProfile;
    const negotiated = negotiatePeerProtocol(hostProfile, guestProfile, true);

    if (negotiated.protocol === 'iroh-live' && this.irohLive.isAvailable()) {
      try {
        await this.irohLive.connectPeer(peerId, displayName, remoteRole, 'iroh-quic', {
          irohTicket: peerProfile.irohTicket || localProfile.irohTicket,
          roomCode,
        });
        this.callbacks.onTransportNegotiated?.(displayName, negotiated);
        return negotiated;
      } catch {
        // Resilient automatic fallback to WebRTC if native QUIC handshake fails
        const fallbackResult: TransportNegotiationResult = {
          protocol: 'webrtc',
          mediaEngine: 'WebRTC SRTP (Host-Star Program Return)',
          isoSyncEngine: 'WebRTC DataChannel (SHA-256 chunks)',
          reason: 'Native iroh-live endpoint unavailable; auto-fallback to WebRTC succeeded',
          isFallback: true,
        };
        await this.webrtc.connectPeer(peerId, displayName, remoteRole, discoveryTransport);
        this.callbacks.onTransportNegotiated?.(displayName, fallbackResult);
        return fallbackResult;
      }
    }

    await this.webrtc.connectPeer(peerId, displayName, remoteRole, discoveryTransport);
    this.callbacks.onTransportNegotiated?.(displayName, negotiated);
    return negotiated;
  }

  public async handleLanSignal(
    fromPeerId: string,
    displayName: string,
    role: PeerRole,
    payload: unknown
  ): Promise<void> {
    await this.webrtc.mesh.handleLanSignal(fromPeerId, displayName, role, payload);
  }

  public createServerlessOffer(): Promise<{ tempPeerId: string; ticket: string }> {
    return this.webrtc.mesh.createServerlessOffer();
  }

  public acceptServerlessOffer(
    ticket: string
  ): Promise<{ peerId: string; hostName: string; roomTitle: string; answerTicket: string }> {
    return this.webrtc.mesh.acceptServerlessOffer(ticket);
  }

  public completeServerlessHandshake(
    tempPeerId: string,
    answerTicket: string
  ): Promise<{ peerName: string }> {
    return this.webrtc.mesh.completeServerlessHandshake(tempPeerId, answerTicket);
  }

  public disconnectPeer(peerId: string): void {
    this.webrtc.disconnectPeer(peerId);
    this.irohLive.disconnectPeer(peerId);
  }

  public broadcastCommand(cmd: StudioCommand): void {
    this.webrtc.broadcastCommand(cmd);
    this.irohLive.broadcastCommand(cmd);
  }

  public enqueueChunkForHostSync(chunk: StoredChunk): void {
    this.webrtc.enqueueChunkForHostSync(chunk);
    this.irohLive.enqueueChunkForHostSync(chunk);
  }

  private emitMergedPeers(): void {
    const byId = new Map<string, PeerNode>();
    for (const p of this.webrtc.getPeers()) byId.set(p.peerId, p);
    for (const p of this.irohLive.getPeers()) byId.set(p.peerId, p);
    this.callbacks.onPeersChanged(Array.from(byId.values()));
  }

  public dispose(): void {
    this.webrtc.dispose();
    this.irohLive.dispose();
  }
}
