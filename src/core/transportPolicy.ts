import type { MediaProtocol, RuntimeMode } from './types';

export interface NodeTransportProfile {
  runtimeMode: RuntimeMode;
  supportedProtocols: MediaProtocol[];
  irohTicket?: string;
}

export interface TransportNegotiationResult {
  protocol: MediaProtocol;
  mediaEngine: string;
  isoSyncEngine: string;
  reason: string;
  isFallback: boolean;
}

/**
 * Pure deterministic transport negotiation policy for Fieldcast Hybrid Dual-Stack:
 * - Native Tauri 2 Host + Native Tauri 2 Guest -> `iroh-live` (QUIC + MoQ + iroh-blobs)
 * - Native Tauri 2 Host + Browser Guest        -> `webrtc` (automatic zero-install fallback)
 * - Browser Host + Native Tauri 2 Guest        -> `webrtc` (browser host cannot open raw UDP QUIC)
 * - Browser Host + Browser Guest               -> `webrtc` (standard direct P2P)
 */
export function negotiatePeerProtocol(
  host: NodeTransportProfile,
  guest: NodeTransportProfile,
  requireTicket = false
): TransportNegotiationResult {
  const hostSupportsIroh =
    host.runtimeMode === 'tauri-native' && host.supportedProtocols.includes('iroh-live');
  const guestSupportsIroh =
    guest.runtimeMode === 'tauri-native' && guest.supportedProtocols.includes('iroh-live');

  if (hostSupportsIroh && guestSupportsIroh) {
    if (requireTicket && !host.irohTicket && !guest.irohTicket) {
      return {
        protocol: 'webrtc',
        mediaEngine: 'WebRTC SRTP (Host-Star Program Return)',
        isoSyncEngine: 'WebRTC DataChannel (SHA-256 chunks)',
        reason: 'Both peers are Native Tauri 2, falling back to WebRTC until Iroh ticket is ready',
        isFallback: true,
      };
    }

    return {
      protocol: 'iroh-live',
      mediaEngine: 'iroh-live (Media over QUIC independent tracks)',
      isoSyncEngine: 'iroh-blobs (BLAKE3 resumable QUIC sync)',
      reason: 'Native-to-Native QUIC P2P negotiated with zero SDP renegotiation',
      isFallback: false,
    };
  }

  if (!hostSupportsIroh && guestSupportsIroh) {
    return {
      protocol: 'webrtc',
      mediaEngine: 'WebRTC SRTP (Host-Star Program Return)',
      isoSyncEngine: 'WebRTC DataChannel (SHA-256 chunks)',
      reason: 'Browser Host supports WebRTC only; Native Guest auto-switched to WebRTC',
      isFallback: true,
    };
  }

  if (hostSupportsIroh && !guestSupportsIroh) {
    return {
      protocol: 'webrtc',
      mediaEngine: 'WebRTC SRTP (Host-Star Program Return)',
      isoSyncEngine: 'WebRTC DataChannel (SHA-256 chunks)',
      reason: 'Native Host auto-fallback to WebRTC for zero-install Browser Guest',
      isFallback: true,
    };
  }

  return {
    protocol: 'webrtc',
    mediaEngine: 'WebRTC SRTP (Host-Star Program Return)',
    isoSyncEngine: 'WebRTC DataChannel (SHA-256 chunks)',
    reason: 'Browser-to-Browser direct WebRTC P2P',
    isFallback: false,
  };
}

export function getHostTransportSummary(
  mode: RuntimeMode,
  nativeCaps?: { nativeQuicCompiled: boolean; lanServer?: { running: boolean } } | null,
  posture: 'lan-only' | 'iroh-wan' | 'custom-relay' = 'lan-only'
): {
  headline: string;
  detail: string;
  protocols: MediaProtocol[];
} {
  if (mode === 'tauri-native') {
    const quicReady = nativeCaps ? nativeCaps.nativeQuicCompiled : true;
    const lanNote = nativeCaps?.lanServer?.running
      ? ' Embedded LAN HTTP/WS server active for zero-install Wi-Fi browser guests.'
      : '';
    if (quicReady) {
      const postureNote =
        posture === 'iroh-wan'
          ? 'Iroh WAN relay enabled for 1-step cross-network invites (end-to-end encrypted, no Fieldcast servers).'
          : posture === 'custom-relay'
            ? 'Iroh configured with your custom self-hosted relay.'
            : 'Strict LAN-Only posture active (zero external relays, zero public STUN).';
      return {
        headline: 'Native Host: Dual-Stack Iroh QUIC + WebRTC',
        detail: `${postureNote}${lanNote}`,
        protocols: ['iroh-live', 'webrtc'],
      };
    }

    return {
      headline: 'Native Host: WebRTC Direct',
      detail: `Running direct WebRTC P2P.${lanNote}`,
      protocols: ['webrtc'],
    };
  }

  return {
    headline: 'Browser Host: WebRTC Only',
    detail:
      'Browser Hosts connect all Browser and Native guests over WebRTC. Install the Tauri 2 Desktop app for embedded LAN hosting and dual-stack Iroh QUIC.',
    protocols: ['webrtc'],
  };
}

export function formatProtocolLabel(protocol: MediaProtocol): string {
  return protocol === 'iroh-live' ? 'Iroh-Live MoQ' : 'WebRTC';
}

export function buildMoqTrackNamespace(
  roomCode: string,
  peerId: string,
  sourceId: string
): string {
  const cleanRoom = roomCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const cleanPeer = peerId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanSource = sourceId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return `fieldcast/${cleanRoom}/${cleanPeer}/${cleanSource}`;
}

export function buildMoqProgramNamespace(roomCode: string): string {
  const cleanRoom = roomCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  return `fieldcast/${cleanRoom}/program`;
}
