import type { RuntimeCapabilities } from '../core/types';

interface TauriInternalsWindow extends Window {
  __TAURI_INTERNALS__?: {
    invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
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

export function getRuntimeCapabilities(): RuntimeCapabilities {
  if (isTauriRuntime()) {
    return {
      mode: 'tauri-native',
      platformLabel: 'Tauri 2 Native Runtime (Rust Core)',
      p2pTransport: 'Dual-Stack: iroh-live (QUIC/MoQ) + WebRTC Fallback',
      discoveryEngine: 'OS ZeroConf (mdns-sd) + Iroh Node Tickets',
      storageBackend: 'Native AppData Chunk Store + iroh-blobs Sync',
      audioCapture: '48kHz PCM WAV + Hardware AEC',
      videoCapture: 'Hardware-Accelerated Local ISO Capture',
      supportedProtocols: ['iroh-live', 'webrtc'],
      hostDualStack: true,
    };
  }

  return {
    mode: 'web',
    platformLabel: 'Local-First Web Runtime (Tauri 2 Ready)',
    p2pTransport: 'Direct WebRTC Media + Binary DataChannel Sync',
    discoveryEngine: 'LAN ZeroConf Beacon + Serverless QR/SDP Tickets',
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

export function downloadTextFile(content: string, filename: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  downloadBlob(blob, filename);
}
