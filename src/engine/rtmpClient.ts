import type { RtmpTarget } from '../core/types';

export interface RtmpClientCallbacks {
  onStatusChange: (isLive: boolean, statusText: string) => void;
  onFfmpegAvailability: (available: boolean) => void;
  onTargetError: (targetId: string, message: string) => void;
}

function pickBridgeMime(): string {
  const candidates = [
    'video/webm;codecs=h264,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

/**
 * Local RTMP Multistream Bridge Client:
 * Encodes the Host's 1080p Program Compositor stream + Program Master Audio bus
 * via MediaRecorder and pipes binary chunks over `/ws/rtmp-bridge` to parameterized ffmpeg.
 */
export class RtmpBridgeClient {
  private ws: WebSocket | null = null;
  private recorder: MediaRecorder | null = null;
  private callbacks: RtmpClientCallbacks;

  constructor(callbacks: RtmpClientCallbacks) {
    this.callbacks = callbacks;
  }

  private isTauriWebview(): boolean {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname.toLowerCase();
    return (
      window.location.protocol === 'tauri:' ||
      host === 'tauri.localhost' ||
      '__TAURI_INTERNALS__' in window
    );
  }

  private isStaticWebOnlyHost(): boolean {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname.toLowerCase();
    return host.endsWith('.github.io') || window.location.protocol === 'file:' || this.isTauriWebview();
  }

  public async probeBridge(): Promise<boolean> {
    if (this.isStaticWebOnlyHost()) {
      this.callbacks.onFfmpegAvailability(false);
      this.callbacks.onStatusChange(
        false,
        this.isTauriWebview()
          ? 'Desktop standalone mode: connect a local RTMP bridge server to stream externally, or record 1080p Program Master locally.'
          : 'Static GitHub Pages mode: download the Fieldcast Desktop app (Win/Mac/Linux) or run the local bridge for RTMP multistreaming.'
      );
      return false;
    }
    try {
      const res = await fetch('/api/rtmp/status');
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        this.callbacks.onFfmpegAvailability(false);
        return false;
      }
      const data = (await res.json()) as { ffmpegAvailable?: boolean };
      const available = Boolean(data.ffmpegAvailable);
      this.callbacks.onFfmpegAvailability(available);
      return available;
    } catch {
      this.callbacks.onFfmpegAvailability(false);
      return false;
    }
  }

  public start(
    programVideoStream: MediaStream,
    programAudioTrack: MediaStreamTrack | null,
    targets: RtmpTarget[],
    videoBitrateKbps: number
  ): void {
    this.stop();

    if (this.isStaticWebOnlyHost()) {
      this.callbacks.onStatusChange(
        false,
        'Browsers on static GitHub Pages cannot open raw RTMP sockets. Use the Native Desktop app or local server bridge.'
      );
      return;
    }

    const enabled = targets.filter((t) => t.enabled);
    if (enabled.length === 0) {
      this.callbacks.onStatusChange(false, 'Enable at least one RTMP destination first.');
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/rtmp-bridge`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    this.callbacks.onStatusChange(false, 'Connecting to local RTMP bridge...');

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'rtmp:start',
          targets: enabled.map((t) => ({
            id: t.id,
            rtmpUrl: t.rtmpUrl,
            streamKey: t.streamKey,
          })),
          videoBitrateKbps,
        })
      );
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        if (msg.type === 'rtmp:ready') {
          this.callbacks.onFfmpegAvailability(Boolean(msg.ffmpegAvailable));
        } else if (msg.type === 'rtmp:status') {
          if (msg.status === 'streaming') {
            this.callbacks.onStatusChange(
              true,
              `Streaming live to ${Number(msg.activeCount || enabled.length)} destination(s)`
            );
            this.startRecorder(programVideoStream, programAudioTrack, videoBitrateKbps);
          } else if (msg.status === 'bridge-missing-ffmpeg') {
            this.callbacks.onFfmpegAvailability(false);
            this.callbacks.onStatusChange(
              false,
              String(
                msg.message ||
                  'Local ffmpeg binary not installed. Record 1080p Program Master locally or run in Tauri 2.'
              )
            );
            this.stop();
          } else if (msg.status === 'idle') {
            this.callbacks.onStatusChange(false, 'Stream stopped');
          }
        } else if (msg.type === 'rtmp:target-error') {
          this.callbacks.onTargetError(
            String(msg.targetId || ''),
            String(msg.message || 'RTMP encoder error')
          );
        } else if (msg.type === 'rtmp:error') {
          this.callbacks.onStatusChange(false, String(msg.message || 'Invalid RTMP configuration.'));
          this.stop();
        }
      } catch {
        // ignore malformed bridge message
      }
    };

    ws.onerror = () => {
      this.callbacks.onStatusChange(false, 'RTMP bridge connection failed.');
    };

    ws.onclose = () => {
      this.stopRecorderOnly();
    };
  }

  private startRecorder(
    programVideoStream: MediaStream,
    programAudioTrack: MediaStreamTrack | null,
    videoBitrateKbps: number
  ): void {
    this.stopRecorderOnly();
    const tracks: MediaStreamTrack[] = [...programVideoStream.getVideoTracks()];
    if (programAudioTrack) tracks.push(programAudioTrack);
    const combined = new MediaStream(tracks);
    const mime = pickBridgeMime();

    try {
      const rec = new MediaRecorder(combined, {
        mimeType: mime,
        videoBitsPerSecond: videoBitrateKbps * 1000,
      });
      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          void ev.data.arrayBuffer().then((buf) => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.ws.send(buf);
            }
          });
        }
      };
      rec.start(500);
      this.recorder = rec;
    } catch {
      this.callbacks.onStatusChange(false, 'Browser MediaRecorder failed to encode RTMP stream.');
    }
  }

  private stopRecorderOnly(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
    this.recorder = null;
  }

  public stop(): void {
    this.stopRecorderOnly();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'rtmp:stop' }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
