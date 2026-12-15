/**
 * Low-latency MediaRecorder <-> MediaSource (MSE) bridge for transporting live
 * audio/video streams over Rust Iroh QUIC unidirectional streams without WebRTC.
 *
 * - TX: Encodes a local MediaStream (Host Program Return or Guest Camera) into
 *   250ms WebM/VP8+Opus clusters and caches the initialization segment (seq 0)
 *   so newly connected peers can start decoding immediately.
 * - RX: Reassembles inbound clusters per `(peerId, sourceId)` in a hidden
 *   MediaSource `<video>` element and exposes its live `MediaStream` via
 *   `captureStream()` so it plugs directly into `ProgramStageCanvas`.
 */

export interface OutboundMediaSegment {
  sourceId: string;
  mimeType: string;
  isInit: boolean;
  seq: number;
  dataBase64: string;
}

interface PublisherHandle {
  sourceId: string;
  mimeType: string;
  recorder: MediaRecorder;
  initSegmentBase64: string | null;
  seq: number;
}

interface ReceiverHandle {
  key: string;
  mimeType: string;
  video: HTMLVideoElement;
  mediaSource: MediaSource;
  objectUrl: string;
  sourceBuffer: SourceBuffer | null;
  queue: Uint8Array[];
  streamEmitted: boolean;
  disposed: boolean;
  onStreamReady: (stream: MediaStream) => void;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function pickRecorderMimeType(stream: MediaStream): string {
  const hasVideo = stream.getVideoTracks().length > 0;
  const candidates = hasVideo
    ? [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8',
        'video/webm',
      ]
    : ['audio/webm;codecs=opus', 'audio/webm'];

  if (typeof MediaRecorder === 'undefined') {
    return candidates[0];
  }
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export class IrohMediaBridge {
  private publishers = new Map<string, PublisherHandle>();
  private receivers = new Map<string, ReceiverHandle>();

  public startPublishing(
    sourceId: string,
    stream: MediaStream,
    onSegment: (seg: OutboundMediaSegment) => void
  ): void {
    this.stopPublishing(sourceId);
    if (typeof MediaRecorder === 'undefined') return;
    if (stream.getTracks().length === 0) return;

    const mimeType = pickRecorderMimeType(stream);
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: stream.getVideoTracks().length > 0 ? 1_400_000 : undefined,
            audioBitsPerSecond: 96_000,
          })
        : new MediaRecorder(stream);
    } catch {
      return;
    }

    const handle: PublisherHandle = {
      sourceId,
      mimeType: recorder.mimeType || mimeType || 'video/webm;codecs=vp8,opus',
      recorder,
      initSegmentBase64: null,
      seq: 0,
    };

    recorder.ondataavailable = (ev) => {
      if (!ev.data || ev.data.size === 0) return;
      const currentSeq = handle.seq;
      handle.seq += 1;
      void ev.data.arrayBuffer().then((buf) => {
        const b64 = arrayBufferToBase64(buf);
        const isInit = currentSeq === 0;
        if (isInit) {
          handle.initSegmentBase64 = b64;
        }
        onSegment({
          sourceId,
          mimeType: handle.mimeType,
          isInit,
          seq: currentSeq,
          dataBase64: b64,
        });
      });
    };

    try {
      recorder.start(250);
      this.publishers.set(sourceId, handle);
    } catch {
      // ignore if stream has no active tracks yet
    }
  }

  public replayInitSegments(onSegment: (seg: OutboundMediaSegment) => void): void {
    for (const pub of this.publishers.values()) {
      if (pub.initSegmentBase64) {
        onSegment({
          sourceId: pub.sourceId,
          mimeType: pub.mimeType,
          isInit: true,
          seq: 0,
          dataBase64: pub.initSegmentBase64,
        });
      }
    }
  }

  public stopPublishing(sourceId: string): void {
    const existing = this.publishers.get(sourceId);
    if (!existing) return;
    try {
      if (existing.recorder.state !== 'inactive') {
        existing.recorder.stop();
      }
    } catch {
      // ignore
    }
    this.publishers.delete(sourceId);
  }

  public feedInboundSegment(
    key: string,
    mimeType: string,
    isInit: boolean,
    dataBase64: string,
    onStreamReady: (stream: MediaStream) => void
  ): void {
    if (typeof window === 'undefined' || typeof MediaSource === 'undefined') return;
    const effectiveMime = mimeType || 'video/webm;codecs=vp8,opus';
    if (!MediaSource.isTypeSupported(effectiveMime)) return;

    let receiver = this.receivers.get(key);
    if (!receiver || (isInit && receiver.mimeType !== effectiveMime)) {
      this.disposeReceiver(key);
      const created = this.createReceiver(key, effectiveMime, onStreamReady);
      if (!created) return;
      receiver = created;
      this.receivers.set(key, receiver);
    }

    try {
      const bytes = base64ToUint8Array(dataBase64);
      if (receiver.queue.length > 24) {
        // Drop stale frames to keep live broadcast latency tight
        receiver.queue.splice(0, receiver.queue.length - 8);
      }
      receiver.queue.push(bytes);
      this.pumpReceiver(receiver);
    } catch {
      // ignore malformed base64 segment
    }
  }

  private createReceiver(
    key: string,
    mimeType: string,
    onStreamReady: (stream: MediaStream) => void
  ): ReceiverHandle | null {
    const mediaSource = new MediaSource();
    const objectUrl = URL.createObjectURL(mediaSource);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.setAttribute('data-iroh-receiver', key);
    video.style.position = 'fixed';
    video.style.width = '1px';
    video.style.height = '1px';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';
    video.style.left = '-9999px';
    video.style.top = '-9999px';
    if (document.body) {
      document.body.appendChild(video);
    }
    video.src = objectUrl;

    const handle: ReceiverHandle = {
      key,
      mimeType,
      video,
      mediaSource,
      objectUrl,
      sourceBuffer: null,
      queue: [],
      streamEmitted: false,
      disposed: false,
      onStreamReady,
    };

    mediaSource.addEventListener('sourceopen', () => {
      if (handle.disposed) return;
      try {
        const sb = mediaSource.addSourceBuffer(mimeType);
        sb.mode = 'sequence';
        handle.sourceBuffer = sb;
        sb.addEventListener('updateend', () => {
          this.keepNearLiveEdge(handle);
          this.pumpReceiver(handle);
        });
        this.pumpReceiver(handle);
      } catch {
        this.disposeReceiver(key);
      }
    });

    const emitStream = () => {
      if (handle.disposed || handle.streamEmitted) return;
      const capturable = video as HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      };
      const stream = capturable.captureStream?.() ?? capturable.mozCaptureStream?.() ?? null;
      if (stream && stream.getTracks().length > 0) {
        handle.streamEmitted = true;
        handle.onStreamReady(stream);
      }
    };
    video.onplaying = emitStream;
    video.oncanplay = emitStream;

    void video.play().catch(() => {});
    return handle;
  }

  private pumpReceiver(handle: ReceiverHandle): void {
    if (handle.disposed || !handle.sourceBuffer || handle.sourceBuffer.updating) return;
    if (handle.mediaSource.readyState !== 'open') return;
    const next = handle.queue.shift();
    if (!next) return;
    try {
      handle.sourceBuffer.appendBuffer(next as BufferSource);
      if (handle.video.paused) {
        void handle.video.play().catch(() => {});
      }
    } catch {
      // Recover on QuotaExceededError by clearing queue
      handle.queue.length = 0;
    }
  }

  private keepNearLiveEdge(handle: ReceiverHandle): void {
    if (handle.disposed || !handle.sourceBuffer) return;
    try {
      const buffered = handle.sourceBuffer.buffered;
      if (buffered.length > 0) {
        const end = buffered.end(buffered.length - 1);
        if (end - handle.video.currentTime > 1.2) {
          handle.video.currentTime = Math.max(0, end - 0.25);
        }
      }
    } catch {
      // ignore seek errors while loading
    }
  }

  public disposeReceiver(key: string): void {
    const existing = this.receivers.get(key);
    if (!existing) return;
    existing.disposed = true;
    existing.queue.length = 0;
    try {
      existing.video.pause();
      existing.video.removeAttribute('src');
      existing.video.load();
      existing.video.remove();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(existing.objectUrl);
    this.receivers.delete(key);
  }

  public disposeReceiversForPeer(peerId: string): void {
    for (const key of Array.from(this.receivers.keys())) {
      if (key.startsWith(`${peerId}:`)) {
        this.disposeReceiver(key);
      }
    }
  }

  public disposeAll(): void {
    for (const sourceId of Array.from(this.publishers.keys())) {
      this.stopPublishing(sourceId);
    }
    for (const key of Array.from(this.receivers.keys())) {
      this.disposeReceiver(key);
    }
  }
}
