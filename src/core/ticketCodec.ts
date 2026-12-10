import { zlibSync, unzlibSync, strToU8, strFromU8 } from 'fflate';
import type { PeerRole } from './types';

export interface ServerlessTicketPayload {
  v: 1;
  kind: 'offer' | 'answer';
  peerId: string;
  name: string;
  role: PeerRole;
  room: string;
  sdp: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Minifies WebRTC SDP by removing non-essential bandwidth/debug lines while
 * preserving ICE credentials, fingerprints, media lines, and host/srflx candidates.
 */
function compactSdp(sdp: string): string {
  return sdp
    .split(/\r?\n/)
    .filter((line) => {
      if (!line.trim()) return false;
      if (line.startsWith('a=extmap-allow-mixed')) return false;
      return true;
    })
    .join('\r\n') + '\r\n';
}

export function encodeServerlessTicket(payload: ServerlessTicketPayload): string {
  const compact: ServerlessTicketPayload = {
    ...payload,
    sdp: compactSdp(payload.sdp),
  };
  const json = JSON.stringify(compact);
  const compressed = zlibSync(strToU8(json), { level: 9 });
  const prefix = payload.kind === 'offer' ? 'FC-OFFER-' : 'FC-ANSWER-';
  return prefix + bytesToBase64Url(compressed);
}

export function decodeServerlessTicket(raw: string): ServerlessTicketPayload {
  const trimmed = raw.trim().replace(/\s+/g, '');
  let body = trimmed;
  if (trimmed.startsWith('FC-OFFER-')) {
    body = trimmed.slice('FC-OFFER-'.length);
  } else if (trimmed.startsWith('FC-ANSWER-')) {
    body = trimmed.slice('FC-ANSWER-'.length);
  } else {
    throw new Error('Ticket must start with FC-OFFER- or FC-ANSWER-');
  }

  const compressed = base64UrlToBytes(body);
  const json = strFromU8(unzlibSync(compressed));
  const parsed = JSON.parse(json) as ServerlessTicketPayload;

  if (!parsed || parsed.v !== 1 || !parsed.sdp || !parsed.peerId) {
    throw new Error('Invalid or corrupted Fieldcast invite ticket.');
  }
  return parsed;
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic FNV-1a hex if subtle crypto is unavailable in insecure context
  const bytes = new Uint8Array(buffer);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i];
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}
