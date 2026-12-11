import type {
  NativeCapabilitiesSnapshot,
  NetworkPosture,
  RuntimeCapabilities,
} from '../core/types';

interface TauriInternalsWindow extends Window {
  __TAURI_INTERNALS__?: {
    invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    transformCallback?: (callback: (payload: unknown) => void, once?: boolean) => number;
  };
}

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as TauriInternalsWindow).__TAURI_INTERNALS__);
}

export async function invokeTauriCommand<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T | null> {
  if (typeof window === 'undefined') return null;
  const invoke = (window as TauriInternalsWindow).__TAURI_INTERNALS__?.invoke;
  if (!invoke) return null;
  return (await invoke(cmd, args)) as T;
}

/**
 * Subscribe to a native Tauri 2 event emitted via `AppHandle::emit(...)`
 * without requiring an extra `@tauri-apps/api` bundle dependency.
 * Returns an async cleanup function; no-ops safely in Web mode.
 */
export async function listenTauriEvent<T>(
  event: string,
  handler: (payload: T) => void
): Promise<() => void> {
  if (typeof window === 'undefined') return () => {};
  const internals = (window as TauriInternalsWindow).__TAURI_INTERNALS__;
  if (!internals?.invoke || !internals.transformCallback) {
    return () => {};
  }

  const callbackId = internals.transformCallback((rawEvent: unknown) => {
    const wrapped = rawEvent as { payload?: T };
    if (wrapped && 'payload' in wrapped) {
      handler(wrapped.payload as T);
    }
  });

  try {
    const eventId = (await internals.invoke('plugin:event|listen', {
      event,
      target: { kind: 'Any' },
      handler: callbackId,
    })) as number;

    return () => {
      void internals
        .invoke?.('plugin:event|unlisten', { event, eventId })
        .catch(() => {});
    };
  } catch {
    return () => {};
  }
}

export async function fetchNativeCapabilities(): Promise<NativeCapabilitiesSnapshot | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invokeTauriCommand<NativeCapabilitiesSnapshot>('get_native_capabilities');
  } catch {
    return null;
  }
}

export function getRuntimeCapabilities(
  nativeCaps?: NativeCapabilitiesSnapshot | null,
  posture: NetworkPosture = 'lan-only'
): RuntimeCapabilities {
  if (isTauriRuntime()) {
    const irohReady = nativeCaps ? nativeCaps.nativeQuicCompiled : true;
    const lanActive = nativeCaps?.lanServer.running ?? false;
    const mdnsActive = nativeCaps?.mdns.active ?? false;

    const postureLabel =
      posture === 'iroh-wan'
        ? 'Iroh WAN (Encrypted Relay + Hole-Punch)'
        : posture === 'custom-relay'
          ? 'Iroh Custom Relay'
          : 'LAN-Only Direct (Zero Relays)';

    const discoveryParts: string[] = [];
    if (mdnsActive) discoveryParts.push('OS mDNS-SD (_fieldcast._tcp)');
    if (lanActive && nativeCaps?.lanServer.httpUrl) {
      discoveryParts.push(`Embedded LAN Host (${nativeCaps.lanServer.httpUrl})`);
    }
    discoveryParts.push('Iroh EndpointTickets');
    if (discoveryParts.length === 1) {
      discoveryParts.push('Offline QR/SDP Tickets');
    }

    const platformTag = nativeCaps?.platform
      ? nativeCaps.platform.toUpperCase()
      : 'DESKTOP';

    return {
      mode: 'tauri-native',
      platformLabel: `Tauri 2 Native Runtime (${platformTag} Rust Core)`,
      p2pTransport: irohReady
        ? `Dual-Stack: Iroh QUIC (${postureLabel}) + WebRTC`
        : 'WebRTC Direct P2P (LAN-Only ICE)',
      discoveryEngine: discoveryParts.join(' · '),
      storageBackend: 'IndexedDB Crash-Safe Vault (2s Flush) + SHA-256 ISO Sync',
      audioCapture: '48kHz 16-bit PCM WAV (Web Audio Tap)',
      videoCapture: 'Chunked HD MediaRecorder (VP8/VP9 WebM)',
      supportedProtocols: irohReady ? ['iroh-live', 'webrtc'] : ['webrtc'],
      hostDualStack: irohReady,
    };
  }

  return {
    mode: 'web',
    platformLabel: 'Local-First Web Runtime (Browser)',
    p2pTransport: 'Direct WebRTC Media + Binary DataChannel Sync',
    discoveryEngine: 'LAN Beacon / BroadcastChannel + Serverless QR/SDP Tickets',
    storageBackend: 'IndexedDB Crash-Safe Chunk Vault (2s Flush)',
    audioCapture: '48kHz 16-bit Lossless PCM WAV (Web Audio Tap)',
    videoCapture: 'Chunked HD MediaRecorder (VP9 / WebM)',
    supportedProtocols: ['webrtc'],
    hostDualStack: false,
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 500);
}

export function downloadTextFile(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  downloadBlob(blob, filename);
}
