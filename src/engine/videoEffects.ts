import type { VideoEffectSettings } from '../core/types';
import { isVideoEffectActive } from '../stores/useEffectsStore';

/**
 * Per-Camera On-Device Video Enhancement Pipeline (Google Meet–style).
 * Runs 100% locally on each participant's own device before WebRTC encoding:
 *  - Auto Low-Light Luminance Analyzer (samples every 500ms, smoothly lifts dark scenes)
 *  - Subtle Touch-Up Softening (blended soft-focus pass for natural studio polish)
 *  - Brightness, Contrast, Saturation, Color Warmth & Optional Studio Vignette
 *  - Automatically pauses its 30fps canvas loop whenever paused, camera is off,
 *    page is hidden, or effects are bypassed/natural.
 */
export class VideoEffectPipeline {
  private sourceId: string;
  private video: HTMLVideoElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D;
  private outputStream: MediaStream;
  private settings: VideoEffectSettings;
  private onAutoLightUpdate?: (liftPct: number) => void;

  private running = false;
  private paused = false;
  private timerId: ReturnType<typeof setInterval> | null = null;
  private lastSampleAt = 0;
  private smoothedAutoLift = 0; // 0..32 brightness boost %
  private lastEmittedLift = 0;

  constructor(
    sourceId: string,
    rawStream: MediaStream,
    initialSettings: VideoEffectSettings,
    onAutoLightUpdate?: (liftPct: number) => void
  ) {
    this.sourceId = sourceId;
    this.settings = initialSettings;
    this.onAutoLightUpdate = onAutoLightUpdate;

    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.autoplay = true;
    this.video.srcObject = rawStream;
    void this.video.play().catch(() => {
      // Resolves on user gesture
    });

    const vTrack = rawStream.getVideoTracks()[0];
    const st = vTrack?.getSettings();
    const width = Math.min(1280, st?.width || 1280);
    const height = Math.min(720, st?.height || 720);

    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;

    // Tiny 32x18 canvas for ultra-cheap real-time luminance metering (<0.05ms)
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = 32;
    this.sampleCanvas.height = 18;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true })!;

    this.outputStream = this.canvas.captureStream(30);
    this.syncLoopState();
  }

  public getSourceId(): string {
    return this.sourceId;
  }

  public getProcessedStream(): MediaStream {
    return this.outputStream;
  }

  public setPaused(nextPaused: boolean): void {
    if (this.paused === nextPaused) return;
    this.paused = nextPaused;
    this.syncLoopState();
  }

  public updateSettings(next: VideoEffectSettings): void {
    this.settings = next;
    if (!next.autoLowLight || next.bypassRaw) {
      this.smoothedAutoLift = 0;
      this.emitAutoLightLift(0);
    }
    this.syncLoopState();
  }

  public setRawStream(rawStream: MediaStream): void {
    this.video.srcObject = rawStream;
    if (!this.paused && isVideoEffectActive(this.settings)) {
      void this.video.play().catch(() => {});
    }
    this.syncLoopState();
  }

  private emitAutoLightLift(liftPct: number): void {
    if (this.lastEmittedLift === liftPct) return;
    this.lastEmittedLift = liftPct;
    this.onAutoLightUpdate?.(liftPct);
  }

  private syncLoopState(): void {
    const shouldRun = !this.paused && isVideoEffectActive(this.settings);
    if (shouldRun && !this.running) {
      this.running = true;
      void this.video.play().catch(() => {});
      this.timerId = setInterval(() => this.renderFrame(), 33);
    } else if (!shouldRun && this.running) {
      this.running = false;
      if (this.timerId) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      this.video.pause();
    }
  }

  private measureAutoLowLight(): void {
    const now = performance.now();
    if (now - this.lastSampleAt < 500) return;
    this.lastSampleAt = now;

    if (!this.settings.autoLowLight || this.settings.bypassRaw) {
      if (this.smoothedAutoLift !== 0) {
        this.smoothedAutoLift = 0;
        this.emitAutoLightLift(0);
      }
      return;
    }

    try {
      this.sampleCtx.drawImage(this.video, 0, 0, 32, 18);
      const data = this.sampleCtx.getImageData(0, 0, 32, 18).data;
      let sumLuma = 0;
      const pixels = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        // Rec.709 perceived luminance
        sumLuma += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      }
      const avgLuma = sumLuma / pixels; // 0..255
      // Target comfortable studio mid-tone around luma 122
      const deficit = Math.max(0, 122 - avgLuma);
      const targetLift = Math.min(30, Math.round((deficit / 110) * 30));
      // Smoothly interpolate to avoid exposure pumping
      this.smoothedAutoLift = Math.round(this.smoothedAutoLift * 0.65 + targetLift * 0.35);
      this.emitAutoLightLift(this.smoothedAutoLift);
    } catch {
      // Ignore cross-origin / unready frame
    }
  }

  private renderFrame(): void {
    if (!this.running || this.video.readyState < 2) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    if (
      this.video.videoWidth > 0 &&
      this.video.videoHeight > 0 &&
      (this.canvas.width !== Math.min(1280, this.video.videoWidth) ||
        this.canvas.height !== Math.min(720, this.video.videoHeight))
    ) {
      const scale = Math.min(1, 1280 / this.video.videoWidth);
      this.canvas.width = Math.round(this.video.videoWidth * scale);
      this.canvas.height = Math.round(this.video.videoHeight * scale);
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const s = this.settings;

    this.measureAutoLowLight();

    this.ctx.save();

    if (s.bypassRaw) {
      this.ctx.filter = 'none';
      this.ctx.drawImage(this.video, 0, 0, w, h);
      this.ctx.restore();
      return;
    }

    const effectiveBrightness = 100 + s.brightness + this.smoothedAutoLift;
    const effectiveContrast = 100 + s.contrast + (this.smoothedAutoLift > 10 ? 4 : 0);
    const effectiveSaturation = 100 + s.saturation;
    const sepia = s.warmth > 0 ? Math.min(25, s.warmth * 0.6) : 0;
    const hueRotate = s.warmth < 0 ? s.warmth * 0.5 : 0;

    this.ctx.filter = `brightness(${effectiveBrightness}%) contrast(${effectiveContrast}%) saturate(${effectiveSaturation}%)${
      sepia > 0 ? ` sepia(${sepia}%)` : ''
    }${hueRotate !== 0 ? ` hue-rotate(${hueRotate}deg)` : ''}`;
    this.ctx.drawImage(this.video, 0, 0, w, h);

    // Subtle Meet-style Portrait Touch-Up (blended soft-focus glow preserves crisp edges)
    if (s.touchUp !== 'off') {
      const alpha = s.touchUp === 'studio' ? 0.24 : 0.13;
      this.ctx.globalAlpha = alpha;
      this.ctx.filter = `blur(${s.touchUp === 'studio' ? 2.4 : 1.3}px) brightness(${effectiveBrightness + 3}%)`;
      this.ctx.drawImage(this.video, 0, 0, w, h);
      this.ctx.globalAlpha = 1;
    }

    // Subtle cool tint for negative warmth
    if (s.warmth < -6) {
      this.ctx.filter = 'none';
      this.ctx.fillStyle = `rgba(96, 165, 250, ${Math.min(0.12, Math.abs(s.warmth) / 260)})`;
      this.ctx.fillRect(0, 0, w, h);
    }

    // Optional studio vignette framing
    if (s.vignette) {
      this.ctx.filter = 'none';
      const grad = this.ctx.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.72);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.34)');
      this.ctx.fillStyle = grad;
      this.ctx.fillRect(0, 0, w, h);
    }

    this.ctx.restore();
  }

  public dispose(): void {
    this.running = false;
    this.paused = true;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.outputStream.getTracks().forEach((t) => t.stop());
    this.video.pause();
    this.video.srcObject = null;
  }
}
