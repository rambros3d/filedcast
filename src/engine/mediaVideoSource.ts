export interface MediaVideoSourceCallbacks {
  onClockUpdate: (currentTimeSec: number, durationSec: number) => void;
  onDurationReady: (clipId: string, durationSec: number) => void;
  onEnded: () => void;
}

/**
 * Local Video & B-Roll Broadcast Source (`kind: 'media'`):
 * Decodes local MP4/WebM/MOV/OGG files inside an offscreen <video> element and composites
 * frames onto a 1280x720 matte broadcast canvas (`captureStream(30)`).
 * - Zero idle CPU when paused: paints a crisp hold frame once on load/seek/pause and stops rAF.
 * - Exposes the underlying <video> element so `StudioAudioBus` can route clip audio cleanly
 *   into Host headphones, Program Master / RTMP, and Guest Mix-Minus buses.
 */
export class LocalMediaVideoSource {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private callbacks: MediaVideoSourceCallbacks;
  private activeClipId: string | null = null;
  private activeClipName = '';
  private activeUrl = '';
  private rafId: number | null = null;
  private lastClockEmitMs = 0;
  private disposed = false;

  constructor(callbacks: MediaVideoSourceCallbacks, width = 1280, height = 720) {
    this.callbacks = callbacks;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;

    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    // Audio volume is managed via Web Audio GainNode when attached to StudioAudioBus;
    // keep video unmuted at 1.0 unless fallback-muted so MediaElementAudioSourceNode receives signal.
    video.muted = false;
    video.volume = 1;
    this.video = video;

    video.addEventListener('loadedmetadata', () => {
      if (this.disposed) return;
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      if (this.activeClipId && dur > 0) {
        this.callbacks.onDurationReady(this.activeClipId, dur);
      }
      this.paintFrame();
    });

    video.addEventListener('loadeddata', () => {
      if (!this.disposed) this.paintFrame();
    });

    video.addEventListener('seeked', () => {
      if (!this.disposed) this.paintFrame();
    });

    video.addEventListener('ended', () => {
      if (this.disposed) return;
      if (!video.loop) {
        this.stopRenderLoop();
        this.paintFrame();
        this.callbacks.onEnded();
      }
    });

    this.paintEmptyState();
  }

  public getVideoElement(): HTMLVideoElement {
    return this.video;
  }

  public getStream(): MediaStream {
    if (!this.stream) {
      this.stream = this.canvas.captureStream(30);
    }
    return this.stream;
  }

  public loadClip(clipId: string | null, name: string, objectUrl: string | null): void {
    if (this.disposed) return;
    if (!clipId || !objectUrl) {
      this.activeClipId = null;
      this.activeClipName = '';
      this.activeUrl = '';
      this.stopRenderLoop();
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
      this.paintEmptyState();
      return;
    }

    this.activeClipName = name;
    if (this.activeUrl === objectUrl && this.activeClipId === clipId) {
      return;
    }
    this.activeClipId = clipId;
    this.activeUrl = objectUrl;
    this.video.src = objectUrl;
    this.video.currentTime = 0;
    this.video.load();
    this.paintEmptyState();
  }

  public syncPlayback(opts: {
    playing: boolean;
    loop: boolean;
    seekTargetSec?: number | null;
    forceSeek?: boolean;
  }): void {
    if (this.disposed) return;
    this.video.loop = opts.loop;

    if (
      opts.forceSeek &&
      opts.seekTargetSec !== null &&
      opts.seekTargetSec !== undefined &&
      this.activeUrl
    ) {
      try {
        this.video.currentTime = Math.max(0, opts.seekTargetSec);
      } catch {
        // ignore seek before metadata
      }
      this.paintFrame();
    }

    if (!this.activeUrl) {
      this.stopRenderLoop();
      this.paintEmptyState();
      return;
    }

    if (opts.playing) {
      if (this.video.paused) {
        void this.video.play().catch(() => {
          // Autoplay may be blocked before user gesture
        });
      }
      this.startRenderLoop();
    } else {
      if (!this.video.paused) {
        this.video.pause();
      }
      this.stopRenderLoop();
      this.paintFrame();
    }
  }

  private startRenderLoop(): void {
    if (this.rafId !== null || this.disposed) return;
    const step = () => {
      if (this.disposed) return;
      this.paintFrame();
      const now = performance.now();
      if (now - this.lastClockEmitMs >= 250) {
        this.lastClockEmitMs = now;
        const dur = Number.isFinite(this.video.duration) ? this.video.duration : 0;
        this.callbacks.onClockUpdate(this.video.currentTime || 0, dur);
      }
      if (!this.video.paused && !this.video.ended) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  private stopRenderLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private paintEmptyState(): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const ctx = this.ctx;
    ctx.fillStyle = '#0F1217';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      this.activeClipName || 'Local Video & B-Roll Player',
      W / 2,
      H / 2 - 10
    );
    ctx.fillStyle = '#8B95A5';
    ctx.font = '400 16px "JetBrains Mono", monospace';
    ctx.fillText(
      this.activeUrl ? 'Loading video frame...' : 'Load an MP4 or WebM clip in the Sources tab',
      W / 2,
      H / 2 + 24
    );
    ctx.textAlign = 'left';
  }

  private paintFrame(): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const ctx = this.ctx;
    ctx.fillStyle = '#0B0D11';
    ctx.fillRect(0, 0, W, H);

    if (this.video.readyState < 2 || this.video.videoWidth === 0 || this.video.videoHeight === 0) {
      this.paintEmptyState();
      return;
    }

    // Crisp aspect-preserving letterbox fit so 16:9, 4:3, and vertical clips never distort
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    const scale = Math.min(W / vw, H / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const dx = (W - drawW) / 2;
    const dy = (H - drawH) / 2;
    ctx.drawImage(this.video, dx, dy, drawW, drawH);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopRenderLoop();
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
