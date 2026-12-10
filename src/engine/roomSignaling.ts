import type {
  KnockRequest,
  LanAnnouncement,
  MediaProtocol,
  PeerRole,
  RuntimeMode,
} from '../core/types';

export interface LanSignalMessage {
  fromPeerId: string;
  displayName: string;
  role: PeerRole;
  payload: unknown;
}

export interface RoomAdmittedInfo {
  roomCode: string;
  hostPeerId: string;
  hostName: string;
  roomTitle: string;
  hostRuntimeMode?: RuntimeMode;
  hostSupportedProtocols?: MediaProtocol[];
  hostIrohTicket?: string;
}

export interface RoomSignalingCallbacks {
  onPeersUpdated: (peers: LanAnnouncement[]) => void;
  onSignalReceived: (signal: LanSignalMessage) => void;
  onBeaconStateChange: (connected: boolean) => void;
  onKnockReceived: (knock: KnockRequest) => void;
  onPeerAutoAdmitted: (info: {
    peerId: string;
    displayName: string;
    sourceSummary: string;
    runtimeMode?: RuntimeMode;
    supportedProtocols?: MediaProtocol[];
    irohTicket?: string;
  }) => void;
  onRoomWaiting: (info: { roomCode: string; hostName: string; roomTitle: string }) => void;
  onRoomAdmitted: (info: RoomAdmittedInfo) => void;
  onRoomDeclined: (info: { roomCode: string; reason: string }) => void;
  onRoomError: (info: { roomCode: string; message: string }) => void;
}

export function isStaticHostWithoutRelay(): boolean {
  if (typeof window === 'undefined') return false;
  const envUrl = (import.meta.env.VITE_SIGNALING_URL as string | undefined)?.trim();
  if (envUrl) return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.endsWith('.github.io') ||
    window.location.protocol === 'file:' ||
    window.location.protocol === 'tauri:'
  );
}

function parseProtocols(val: unknown): MediaProtocol[] | undefined {
  if (!Array.isArray(val)) return undefined;
  const valid = val.filter((v): v is MediaProtocol => v === 'webrtc' || v === 'iroh-live');
  return valid.length > 0 ? valid : undefined;
}

function parseRuntimeMode(val: unknown): RuntimeMode | undefined {
  return val === 'tauri-native' ? 'tauri-native' : val === 'web' ? 'web' : undefined;
}

/**
 * Unified Dual-Layer Signaling & Room Knock Service:
 * 1. Local LAN / Invite-Link WebSocket (`/ws/lan-beacon`) for multi-device discovery,
 *    room registration, remote Knock-to-Enter approval, LAN Auto-Admit, and SDP/ICE relay.
 * 2. Browser `BroadcastChannel` mirror so multiple tabs on the same machine can test
 *    LAN discovery AND remote Invite-Link Knock/Admit seamlessly even without a server.
 */
export class RoomSignalingService {
  private localPeerId: string;
  private callbacks: RoomSignalingCallbacks;
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private peersById = new Map<string, LanAnnouncement>();

  private currentAnnouncement: {
    displayName: string;
    role: PeerRole;
    roomCode: string;
    roomTitle: string;
    qualityPreset: string;
    runtimeMode?: RuntimeMode;
    supportedProtocols?: MediaProtocol[];
    irohTicket?: string;
  } | null = null;

  private hostedRoom: {
    roomCode: string;
    hostName: string;
    roomTitle: string;
    runtimeMode?: RuntimeMode;
    supportedProtocols?: MediaProtocol[];
    irohTicket?: string;
  } | null = null;

  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private bcHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private wsRetryCount = 0;
  private closed = false;

  constructor(localPeerId: string, callbacks: RoomSignalingCallbacks) {
    this.localPeerId = localPeerId;
    this.callbacks = callbacks;
  }

  public start(): void {
    this.closed = false;
    this.startBroadcastChannel();
    this.connectWebSocket();
  }

  private startBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.bc = new BroadcastChannel('fieldcast-studio-signal-v2');
      this.bc.onmessage = (ev) => {
        const msg = ev.data as Record<string, unknown>;
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'bc:announce' && msg.peerId && msg.peerId !== this.localPeerId) {
          this.peersById.set(String(msg.peerId), {
            peerId: String(msg.peerId),
            displayName: String(msg.displayName || 'Peer'),
            role: msg.role === 'host' ? 'host' : 'guest',
            roomCode: String(msg.roomCode || 'STUDIO'),
            roomTitle: String(msg.roomTitle || 'Fieldcast Studio'),
            qualityPreset: String(msg.qualityPreset || '1080p + 48kHz WAV'),
            announcedAt: Date.now(),
            source: 'broadcast-channel',
            runtimeMode: parseRuntimeMode(msg.runtimeMode),
            supportedProtocols: parseProtocols(msg.supportedProtocols),
            irohTicket: typeof msg.irohTicket === 'string' ? msg.irohTicket : undefined,
          });
          this.emitPeers();
        } else if (msg.type === 'bc:unannounce' && msg.peerId) {
          this.peersById.delete(String(msg.peerId));
          this.emitPeers();
        } else if (msg.type === 'bc:probe' && this.currentAnnouncement) {
          this.broadcastChannelAnnounce();
        } else if (msg.type === 'bc:signal' && msg.targetPeerId === this.localPeerId) {
          this.callbacks.onSignalReceived({
            fromPeerId: String(msg.fromPeerId),
            displayName: String(msg.displayName || 'Peer'),
            role: msg.role === 'host' ? 'host' : 'guest',
            payload: msg.payload,
          });
        } else if (msg.type === 'bc:knock' && this.hostedRoom) {
          const code = String(msg.roomCode || '').toUpperCase();
          if (code === this.hostedRoom.roomCode && msg.peerId !== this.localPeerId) {
            const guestPeerId = String(msg.peerId);
            const displayName = String(msg.displayName || 'Guest');
            const sourceSummary = String(msg.sourceSummary || '1 Camera');
            const guestRuntimeMode = parseRuntimeMode(msg.runtimeMode);
            const guestProtocols = parseProtocols(msg.supportedProtocols);
            const guestTicket = typeof msg.irohTicket === 'string' ? msg.irohTicket : undefined;
            if (msg.via === 'lan') {
              this.bc?.postMessage({
                type: 'bc:admitted',
                targetPeerId: guestPeerId,
                roomCode: code,
                hostPeerId: this.localPeerId,
                hostName: this.hostedRoom.hostName,
                roomTitle: this.hostedRoom.roomTitle,
                hostRuntimeMode: this.hostedRoom.runtimeMode,
                hostSupportedProtocols: this.hostedRoom.supportedProtocols,
                hostIrohTicket: this.hostedRoom.irohTicket,
              });
              this.callbacks.onPeerAutoAdmitted({
                peerId: guestPeerId,
                displayName,
                sourceSummary,
                runtimeMode: guestRuntimeMode,
                supportedProtocols: guestProtocols,
                irohTicket: guestTicket,
              });
            } else {
              this.bc?.postMessage({
                type: 'bc:waiting',
                targetPeerId: guestPeerId,
                roomCode: code,
                hostName: this.hostedRoom.hostName,
                roomTitle: this.hostedRoom.roomTitle,
              });
              this.callbacks.onKnockReceived({
                peerId: guestPeerId,
                roomCode: code,
                displayName,
                sourceSummary,
                requestedAt: Date.now(),
                runtimeMode: guestRuntimeMode,
                supportedProtocols: guestProtocols,
                irohTicket: guestTicket,
              });
            }
          }
        } else if (msg.type === 'bc:waiting' && msg.targetPeerId === this.localPeerId) {
          this.callbacks.onRoomWaiting({
            roomCode: String(msg.roomCode || ''),
            hostName: String(msg.hostName || 'Host'),
            roomTitle: String(msg.roomTitle || 'Fieldcast Studio'),
          });
        } else if (msg.type === 'bc:admitted' && msg.targetPeerId === this.localPeerId) {
          this.callbacks.onRoomAdmitted({
            roomCode: String(msg.roomCode || ''),
            hostPeerId: String(msg.hostPeerId || ''),
            hostName: String(msg.hostName || 'Host'),
            roomTitle: String(msg.roomTitle || 'Fieldcast Studio'),
            hostRuntimeMode: parseRuntimeMode(msg.hostRuntimeMode),
            hostSupportedProtocols: parseProtocols(msg.hostSupportedProtocols),
            hostIrohTicket: typeof msg.hostIrohTicket === 'string' ? msg.hostIrohTicket : undefined,
          });
        } else if (msg.type === 'bc:declined' && msg.targetPeerId === this.localPeerId) {
          this.callbacks.onRoomDeclined({
            roomCode: String(msg.roomCode || ''),
            reason: String(msg.reason || 'Host declined the join request.'),
          });
        }
      };

      this.bc.postMessage({ type: 'bc:probe', peerId: this.localPeerId });

      this.bcHeartbeatTimer = setInterval(() => {
        if (this.currentAnnouncement) {
          this.broadcastChannelAnnounce();
        }
        const cutoff = Date.now() - 12_000;
        let pruned = false;
        for (const [id, peer] of this.peersById.entries()) {
          if (peer.source === 'broadcast-channel' && peer.announcedAt < cutoff) {
            this.peersById.delete(id);
            pruned = true;
          }
        }
        if (pruned) this.emitPeers();
      }, 4000);
    } catch {
      // BroadcastChannel unavailable
    }
  }

  private resolveSignalingUrl(): string | null {
    if (typeof window === 'undefined') return null;
    const envRelay = (import.meta.env.VITE_SIGNALING_URL as string | undefined)?.trim();
    if (envRelay) return envRelay;
    if (isStaticHostWithoutRelay()) return null;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/lan-beacon`;
  }

  private connectWebSocket(): void {
    if (this.closed || typeof window === 'undefined') return;
    const wsUrl = this.resolveSignalingUrl();
    if (!wsUrl) {
      // Static GitHub Pages without external relay: stay quiet on BroadcastChannel + Offline QR/SDP
      this.callbacks.onBeaconStateChange(false);
      return;
    }

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.wsRetryCount = 0;
        this.callbacks.onBeaconStateChange(true);
        if (this.hostedRoom) {
          this.sendWs({
            type: 'room:register',
            roomCode: this.hostedRoom.roomCode,
            hostPeerId: this.localPeerId,
            hostName: this.hostedRoom.hostName,
            roomTitle: this.hostedRoom.roomTitle,
            runtimeMode: this.hostedRoom.runtimeMode,
            supportedProtocols: this.hostedRoom.supportedProtocols,
            irohTicket: this.hostedRoom.irohTicket,
          });
        }
        if (this.currentAnnouncement) {
          this.sendWs({
            type: 'lan:announce',
            peerId: this.localPeerId,
            ...this.currentAnnouncement,
          });
        } else {
          this.sendWs({ type: 'lan:list' });
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          if (msg.type === 'lan:peers' && Array.isArray(msg.peers)) {
            for (const [id, p] of this.peersById.entries()) {
              if (p.source === 'ws-beacon') {
                this.peersById.delete(id);
              }
            }
            for (const raw of msg.peers as Array<Record<string, unknown>>) {
              const id = String(raw.peerId || '');
              if (!id || id === this.localPeerId) continue;
              this.peersById.set(id, {
                peerId: id,
                displayName: String(raw.displayName || 'Peer'),
                role: raw.role === 'host' ? 'host' : 'guest',
                roomCode: String(raw.roomCode || 'STUDIO'),
                roomTitle: String(raw.roomTitle || 'Fieldcast Studio'),
                qualityPreset: String(raw.qualityPreset || '1080p + 48kHz WAV'),
                announcedAt: Number(raw.announcedAt || Date.now()),
                source: 'ws-beacon',
                runtimeMode: parseRuntimeMode(raw.runtimeMode),
                supportedProtocols: parseProtocols(raw.supportedProtocols),
                irohTicket: typeof raw.irohTicket === 'string' ? raw.irohTicket : undefined,
              });
            }
            this.emitPeers();
          } else if (msg.type === 'lan:signal' && msg.fromPeerId) {
            this.callbacks.onSignalReceived({
              fromPeerId: String(msg.fromPeerId),
              displayName: String(msg.displayName || 'Peer'),
              role: msg.role === 'host' ? 'host' : 'guest',
              payload: msg.payload,
            });
          } else if (msg.type === 'room:knock' && msg.peerId) {
            this.callbacks.onKnockReceived({
              peerId: String(msg.peerId),
              roomCode: String(msg.roomCode || ''),
              displayName: String(msg.displayName || 'Guest'),
              sourceSummary: String(msg.sourceSummary || '1 Camera'),
              requestedAt: Number(msg.requestedAt || Date.now()),
              runtimeMode: parseRuntimeMode(msg.runtimeMode),
              supportedProtocols: parseProtocols(msg.supportedProtocols),
              irohTicket: typeof msg.irohTicket === 'string' ? msg.irohTicket : undefined,
            });
          } else if (msg.type === 'room:peer-auto-admitted' && msg.peerId) {
            this.callbacks.onPeerAutoAdmitted({
              peerId: String(msg.peerId),
              displayName: String(msg.displayName || 'LAN Peer'),
              sourceSummary: String(msg.sourceSummary || '1 Camera'),
              runtimeMode: parseRuntimeMode(msg.runtimeMode),
              supportedProtocols: parseProtocols(msg.supportedProtocols),
              irohTicket: typeof msg.irohTicket === 'string' ? msg.irohTicket : undefined,
            });
          } else if (msg.type === 'room:waiting') {
            this.callbacks.onRoomWaiting({
              roomCode: String(msg.roomCode || ''),
              hostName: String(msg.hostName || 'Host'),
              roomTitle: String(msg.roomTitle || 'Fieldcast Studio'),
            });
          } else if (msg.type === 'room:admitted') {
            this.callbacks.onRoomAdmitted({
              roomCode: String(msg.roomCode || ''),
              hostPeerId: String(msg.hostPeerId || ''),
              hostName: String(msg.hostName || 'Host'),
              roomTitle: String(msg.roomTitle || 'Fieldcast Studio'),
              hostRuntimeMode: parseRuntimeMode(msg.hostRuntimeMode),
              hostSupportedProtocols: parseProtocols(msg.hostSupportedProtocols),
              hostIrohTicket: typeof msg.hostIrohTicket === 'string' ? msg.hostIrohTicket : undefined,
            });
          } else if (msg.type === 'room:declined') {
            this.callbacks.onRoomDeclined({
              roomCode: String(msg.roomCode || ''),
              reason: String(msg.reason || 'Host declined the join request.'),
            });
          } else if (msg.type === 'room:error') {
            this.callbacks.onRoomError({
              roomCode: String(msg.roomCode || ''),
              message: String(msg.message || 'Room unavailable.'),
            });
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        this.callbacks.onBeaconStateChange(false);
        this.ws = null;
        if (!this.closed && this.wsRetryCount < 5) {
          this.wsRetryCount += 1;
          this.reconnectTimer = setTimeout(() => this.connectWebSocket(), 3500 * this.wsRetryCount);
        }
      };

      ws.onerror = () => {
        // handled by onclose
      };
    } catch {
      this.callbacks.onBeaconStateChange(false);
    }
  }

  private sendWs(data: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  private broadcastChannelAnnounce(): void {
    if (!this.bc || !this.currentAnnouncement) return;
    this.bc.postMessage({
      type: 'bc:announce',
      peerId: this.localPeerId,
      ...this.currentAnnouncement,
    });
  }

  public registerRoom(
    roomCode: string,
    hostName: string,
    roomTitle: string,
    profile?: { runtimeMode?: RuntimeMode; supportedProtocols?: MediaProtocol[]; irohTicket?: string }
  ): void {
    const normalized = roomCode.trim().toUpperCase();
    this.hostedRoom = {
      roomCode: normalized,
      hostName,
      roomTitle,
      runtimeMode: profile?.runtimeMode,
      supportedProtocols: profile?.supportedProtocols,
      irohTicket: profile?.irohTicket,
    };
    this.sendWs({
      type: 'room:register',
      roomCode: normalized,
      hostPeerId: this.localPeerId,
      hostName,
      roomTitle,
      runtimeMode: profile?.runtimeMode,
      supportedProtocols: profile?.supportedProtocols,
      irohTicket: profile?.irohTicket,
    });
  }

  public knockRoom(
    roomCode: string,
    displayName: string,
    sourceSummary: string,
    via: 'invite-link' | 'lan',
    profile?: { runtimeMode?: RuntimeMode; supportedProtocols?: MediaProtocol[]; irohTicket?: string }
  ): void {
    const normalized = roomCode.trim().toUpperCase();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendWs({
        type: 'room:knock',
        roomCode: normalized,
        peerId: this.localPeerId,
        displayName,
        sourceSummary,
        via,
        runtimeMode: profile?.runtimeMode,
        supportedProtocols: profile?.supportedProtocols,
        irohTicket: profile?.irohTicket,
      });
    } else if (this.bc) {
      this.bc.postMessage({
        type: 'bc:knock',
        roomCode: normalized,
        peerId: this.localPeerId,
        displayName,
        sourceSummary,
        via,
        runtimeMode: profile?.runtimeMode,
        supportedProtocols: profile?.supportedProtocols,
        irohTicket: profile?.irohTicket,
      });
    }
  }

  public admitGuest(roomCode: string, guestPeerId: string): void {
    const normalized = roomCode.trim().toUpperCase();
    this.sendWs({
      type: 'room:admit',
      roomCode: normalized,
      guestPeerId,
    });
    if (this.bc && this.hostedRoom) {
      this.bc.postMessage({
        type: 'bc:admitted',
        targetPeerId: guestPeerId,
        roomCode: normalized,
        hostPeerId: this.localPeerId,
        hostName: this.hostedRoom.hostName,
        roomTitle: this.hostedRoom.roomTitle,
        hostRuntimeMode: this.hostedRoom.runtimeMode,
        hostSupportedProtocols: this.hostedRoom.supportedProtocols,
        hostIrohTicket: this.hostedRoom.irohTicket,
      });
    }
  }

  public declineGuest(roomCode: string, guestPeerId: string, reason?: string): void {
    const normalized = roomCode.trim().toUpperCase();
    this.sendWs({
      type: 'room:decline',
      roomCode: normalized,
      guestPeerId,
      reason,
    });
    if (this.bc) {
      this.bc.postMessage({
        type: 'bc:declined',
        targetPeerId: guestPeerId,
        roomCode: normalized,
        reason: reason || 'Host declined the join request.',
      });
    }
  }

  public announce(info: {
    displayName: string;
    role: PeerRole;
    roomCode: string;
    roomTitle: string;
    qualityPreset: string;
    runtimeMode?: RuntimeMode;
    supportedProtocols?: MediaProtocol[];
    irohTicket?: string;
  }): void {
    this.currentAnnouncement = info;
    this.broadcastChannelAnnounce();
    this.sendWs({
      type: 'lan:announce',
      peerId: this.localPeerId,
      ...info,
    });
  }

  public unannounce(): void {
    this.currentAnnouncement = null;
    if (this.bc) {
      this.bc.postMessage({ type: 'bc:unannounce', peerId: this.localPeerId });
    }
    this.sendWs({ type: 'lan:unannounce', peerId: this.localPeerId });
  }

  public sendSignal(
    targetPeerId: string,
    displayName: string,
    role: PeerRole,
    payload: unknown
  ): void {
    const peer = this.peersById.get(targetPeerId);
    if (peer?.source === 'broadcast-channel' && this.bc && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
      this.bc.postMessage({
        type: 'bc:signal',
        targetPeerId,
        fromPeerId: this.localPeerId,
        displayName,
        role,
        payload,
      });
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendWs({
        type: 'lan:signal',
        targetPeerId,
        fromPeerId: this.localPeerId,
        displayName,
        role,
        payload,
      });
    } else if (this.bc) {
      this.bc.postMessage({
        type: 'bc:signal',
        targetPeerId,
        fromPeerId: this.localPeerId,
        displayName,
        role,
        payload,
      });
    }
  }

  private emitPeers(): void {
    const list = Array.from(this.peersById.values()).sort((a, b) => b.announcedAt - a.announcedAt);
    this.callbacks.onPeersUpdated(list);
  }

  public dispose(): void {
    this.closed = true;
    this.unannounce();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.bcHeartbeatTimer) clearInterval(this.bcHeartbeatTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
  }
}
