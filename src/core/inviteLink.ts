import type { NetworkPosture } from './types';

export type DetectedNetworkKind =
  | 'lan'
  | 'iroh-wan'
  | 'custom-relay'
  | 'offline-offer'
  | 'offline-answer'
  | 'room-code';

export interface ParsedInviteInput {
  kind: DetectedNetworkKind;
  label: string;
  targetPosture?: NetworkPosture;
  roomCode: string | null;
  irohTicket: string | null;
  customRelayUrl: string | null;
  signalingUrl: string | null;
  managerToken: string | null;
  offlineTicket: string | null;
}

export interface BuildInviteUrlOptions {
  isDesktop: boolean;
  roomCode: string;
  networkPosture: NetworkPosture;
  lanServerHttpUrl?: string | null;
  customIrohRelayUrl?: string;
  customSignalingUrl?: string;
  irohTicket?: string | null;
  managerToken?: string | null;
}

export function isPrivateLanHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().trim();
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  const match172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function safeHostLabel(urlStr: string): string {
  try {
    return new URL(urlStr).host;
  } catch {
    return urlStr;
  }
}

export function buildShareableInviteUrl(opts: BuildInviteUrlOptions): string {
  const {
    isDesktop,
    roomCode,
    networkPosture,
    lanServerHttpUrl,
    customIrohRelayUrl,
    customSignalingUrl,
    irohTicket,
    managerToken,
  } = opts;

  let baseOriginPath = '';
  if (isDesktop) {
    if (lanServerHttpUrl) {
      baseOriginPath = lanServerHttpUrl.replace(/\/+$/, '') + '/';
    } else {
      return '';
    }
  } else if (typeof window !== 'undefined') {
    baseOriginPath = `${window.location.origin}${window.location.pathname}`;
  } else {
    return '';
  }

  let url: URL;
  try {
    url = new URL(baseOriginPath);
  } catch {
    return '';
  }

  const trimmedTicket = irohTicket?.trim() || '';
  const trimmedRelay = customIrohRelayUrl?.trim() || '';
  const trimmedWs = customSignalingUrl?.trim() || '';
  const isLanHost = isPrivateLanHostname(url.hostname);

  if (!isDesktop && trimmedTicket) {
    url.searchParams.set('iroh', trimmedTicket);
    url.searchParams.set('room', roomCode);
    if (networkPosture === 'custom-relay' && trimmedRelay) {
      url.searchParams.set('net', 'custom');
      url.searchParams.set('relay', trimmedRelay);
    } else {
      url.searchParams.set('net', 'iroh');
    }
  } else {
    url.searchParams.set('join', roomCode);
    if (isDesktop && isLanHost) {
      url.searchParams.set('net', 'lan');
      if (networkPosture !== 'lan-only' && trimmedTicket) {
        url.searchParams.set('iroh', trimmedTicket);
      }
      if (networkPosture === 'custom-relay' && trimmedRelay) {
        url.searchParams.set('relay', trimmedRelay);
      }
    } else if (networkPosture === 'custom-relay' && trimmedRelay) {
      url.searchParams.set('net', 'custom');
      url.searchParams.set('relay', trimmedRelay);
    } else if (trimmedWs) {
      url.searchParams.set('net', isPrivateLanHostname(safeHostLabel(trimmedWs).split(':')[0]) ? 'lan' : 'custom');
      url.searchParams.set('ws', trimmedWs);
    } else if (isLanHost) {
      url.searchParams.set('net', 'lan');
    }
  }

  if (managerToken?.trim()) {
    url.searchParams.set('mgr', managerToken.trim());
  }

  return url.toString();
}

export function parseInviteInput(rawInput: string): ParsedInviteInput | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // 1. Air-gapped WebRTC Offer / Answer tickets
  if (/^FC-OFFER-/i.test(trimmed)) {
    return {
      kind: 'offline-offer',
      label: 'Offline Offer Ticket · Ready to generate response',
      roomCode: null,
      irohTicket: null,
      customRelayUrl: null,
      signalingUrl: null,
      managerToken: null,
      offlineTicket: trimmed,
    };
  }
  if (/^FC-ANSWER-/i.test(trimmed)) {
    return {
      kind: 'offline-answer',
      label: 'Offline Answer Ticket · Ready to complete pairing',
      roomCode: null,
      irohTicket: null,
      customRelayUrl: null,
      signalingUrl: null,
      managerToken: null,
      offlineTicket: trimmed,
    };
  }

  // 2. Full Invite URL (http:// or https://)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const netParam = parsed.searchParams.get('net')?.trim().toLowerCase() || '';
      const irohParam = parsed.searchParams.get('iroh')?.trim() || null;
      const roomParam =
        (parsed.searchParams.get('join') || parsed.searchParams.get('room'))
          ?.trim()
          .toUpperCase() || null;
      const relayParam = parsed.searchParams.get('relay')?.trim() || null;
      const wsParam = parsed.searchParams.get('ws')?.trim() || null;
      const mgrParam = parsed.searchParams.get('mgr')?.trim() || null;
      const isLanHost = isPrivateLanHostname(parsed.hostname);

      const roleSuffix = mgrParam ? ' · Co-Director access' : '';

      // Explicit Custom Self-Hosted Relay
      if (netParam === 'custom' || relayParam) {
        const hostText = relayParam
          ? safeHostLabel(relayParam)
          : wsParam
            ? safeHostLabel(wsParam)
            : parsed.host;
        return {
          kind: 'custom-relay',
          label: `Custom Relay (${hostText})${roomParam ? ` · ${roomParam}` : ''}${roleSuffix}`,
          targetPosture: 'custom-relay',
          roomCode: roomParam,
          irohTicket: irohParam,
          customRelayUrl: relayParam,
          signalingUrl: wsParam,
          managerToken: mgrParam,
          offlineTicket: null,
        };
      }

      // Local Wi-Fi / LAN Studio URL
      if (netParam === 'lan' || (isLanHost && !irohParam)) {
        const derivedWs =
          wsParam ||
          `${parsed.protocol === 'https:' ? 'wss:' : 'ws:'}//${parsed.host}/ws/lan-beacon`;
        return {
          kind: 'lan',
          label: `Local Wi-Fi Studio (${parsed.host})${roomParam ? ` · ${roomParam}` : ''}${roleSuffix}`,
          targetPosture: 'lan-only',
          roomCode: roomParam,
          irohTicket: irohParam,
          customRelayUrl: null,
          signalingUrl: derivedWs,
          managerToken: mgrParam,
          offlineTicket: null,
        };
      }

      // Direct Internet P2P (Iroh)
      if (netParam === 'iroh' || irohParam) {
        return {
          kind: 'iroh-wan',
          label: `Direct Internet P2P${roomParam ? ` · ${roomParam}` : ''}${roleSuffix}`,
          targetPosture: 'iroh-wan',
          roomCode: roomParam || 'IROH',
          irohTicket: irohParam,
          customRelayUrl: null,
          signalingUrl: wsParam,
          managerToken: mgrParam,
          offlineTicket: null,
        };
      }

      // Custom WS signaling URL
      if (wsParam) {
        return {
          kind: 'custom-relay',
          label: `Signaling Relay (${safeHostLabel(wsParam)})${roomParam ? ` · ${roomParam}` : ''}${roleSuffix}`,
          roomCode: roomParam,
          irohTicket: null,
          customRelayUrl: null,
          signalingUrl: wsParam,
          managerToken: mgrParam,
          offlineTicket: null,
        };
      }

      // Standard Room Invite Link
      if (roomParam) {
        return {
          kind: 'room-code',
          label: `Studio Invite · Room ${roomParam}${roleSuffix}`,
          roomCode: roomParam,
          irohTicket: null,
          customRelayUrl: null,
          signalingUrl: null,
          managerToken: mgrParam,
          offlineTicket: null,
        };
      }
    } catch {
      // fall through to raw token inspection
    }
  }

  // 3. Raw 1-Step Iroh EndpointTicket (e.g. scanned directly from Iroh QR)
  if (/^endpoint/i.test(trimmed) || (trimmed.length > 36 && !trimmed.includes(' '))) {
    return {
      kind: 'iroh-wan',
      label: 'Direct Internet P2P Ticket (1-Step)',
      targetPosture: 'iroh-wan',
      roomCode: 'IROH',
      irohTicket: trimmed,
      customRelayUrl: null,
      signalingUrl: null,
      managerToken: null,
      offlineTicket: null,
    };
  }

  // 4. Plain Room Code (e.g. FC-4821)
  const upper = trimmed.toUpperCase();
  return {
    kind: 'room-code',
    label: `Room Code ${upper}`,
    roomCode: upper,
    irohTicket: null,
    customRelayUrl: null,
    signalingUrl: null,
    managerToken: null,
    offlineTicket: null,
  };
}

export function parseCurrentWindowInvite(): ParsedInviteInput | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const hasInviteParams =
    params.has('join') || params.has('room') || params.has('iroh') || params.has('net');
  if (!hasInviteParams) return null;
  return parseInviteInput(window.location.href);
}
