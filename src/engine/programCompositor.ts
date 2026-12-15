import { computeSceneGeometry } from '../core/sceneLayouts';
import type {
  BroadcastScene,
  LowerThirdItem,
  MediaSourceItem,
  StreamChatMessage,
  TransitionMode,
} from '../core/types';

export interface ProgramCompositorState {
  scene: BroadcastScene;
  sources: MediaSourceItem[];
  roomTitle: string;
  isRecording: boolean;
  isLive: boolean;
  activeLowerThird: LowerThirdItem | null;
  pinnedChatMessage?: StreamChatMessage | null;
  tickerEnabled: boolean;
  tickerText: string;
  showBugEnabled: boolean;
  transitionMode: TransitionMode;
  slateCountdownRemainingSec: number;
}

/**
 * On-Demand Real-Time 30fps Program Broadcast Compositor:
 * Renders the active OBS-style scene (Owner-Paired Screen + Camera PiPs, Branded Slates,
 * Lower-Thirds, Scrolling Broadcast Ticker, Show Bug, and Cut/Fade transitions) onto an
 * offscreen canvas ONLY when an active consumer exists:
 *  1. Connected Guests needing the Host-Star Program Return Feed
 *  2. Local Program Master recording in the Vault
 *  3. Live RTMP Multistream Bridge
 *
 * When idle (Green Room or solo Studio with no recording/RTMP), the render loop stays
 * stopped and hidden video elements stay paused — 0 fps and 0 captureStream overhead.
 */
export class ProgramCompositor {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private prevSnapshot: HTMLCanvasElement;
  private prevCtx: CanvasRenderingContext2D;
  private videoEls = new Map<string, HTMLVideoElement>();
  private slateImageCache = new Map<string, HTMLImageElement>();
  private outputStream: MediaStream | null = null;
  private state: ProgramCompositorState | null = null;
  private lastSceneId: string | null = null;
  private fadeStartMs = 0;
  private tickerOffsetPx = 0;
  private timerId: ReturnType<typeof setInterval> | null = null;
  private active = false;

  constructor(width = 1280, height = 720) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;

    this.prevSnapshot = document.createElement('canvas');
    this.prevSnapshot.width = width;
    this.prevSnapshot.height = height;
    this.prevCtx = this.prevSnapshot.getContext('2d', { alpha: false })!;
  }

  public isActive(): boolean {
    return this.active;
  }

  /**
   * Lazily starts or stops the 30fps canvas draw loop and hidden video playback.
   * Keeps idle CPU, GPU, and WebKit shared-memory traffic at zero until needed.
   */
  public setActive(nextActive: boolean): void {
    if (this.active === nextActive) return;
    this.active = nextActive;

    if (nextActive) {
      if (!this.outputStream) {
        this.outputStream = this.canvas.captureStream(30);
      }
      if (this.state) {
        this.syncVideoElements(this.state.sources);
      }
      this.draw();
      if (!this.timerId) {
        this.timerId = setInterval(() => this.draw(), 33);
      }
    } else {
      if (this.timerId) {
        clearInterval(this.timerId);
        this.timerId = null;
      }
      // Pause and detach hidden video decoders while compositor is idle
      for (const el of this.videoEls.values()) {
        el.pause();
        el.srcObject = null;
      }
      this.videoEls.clear();
    }
  }

  public getStream(): MediaStream {
    if (!this.outputStream) {
      this.outputStream = this.canvas.captureStream(30);
    }
    return this.outputStream;
  }

  public updateState(next: ProgramCompositorState): void {
    if (
      this.active &&
      this.lastSceneId &&
      this.lastSceneId !== next.scene.id &&
      next.transitionMode === 'fade'
    ) {
      // Snapshot current frame for 300ms smooth crossfade
      this.prevCtx.drawImage(this.canvas, 0, 0);
      this.fadeStartMs = performance.now();
    }
    this.lastSceneId = next.scene.id;
    this.state = next;
    if (this.active) {
      this.syncVideoElements(next.sources);
    }
  }

  private syncVideoElements(sources: MediaSourceItem[]): void {
    const activeIds = new Set(sources.map((s) => s.sourceId));
    for (const [id, el] of this.videoEls.entries()) {
      if (!activeIds.has(id)) {
        el.pause();
        el.srcObject = null;
        this.videoEls.delete(id);
      }
    }

    for (const src of sources) {
      let el = this.videoEls.get(src.sourceId);
      if (!el) {
        el = document.createElement('video');
        el.muted = true;
        el.playsInline = true;
        el.autoplay = true;
        this.videoEls.set(src.sourceId, el);
      }
      if (el.srcObject !== src.stream) {
        el.srcObject = src.stream;
        void el.play().catch(() => {});
      }
    }
  }

  private draw(): void {
    if (!this.active) return;
    const st = this.state;
    // Skip painting when tab/window is hidden unless actively recording or streaming RTMP
    if (
      typeof document !== 'undefined' &&
      document.hidden &&
      !st?.isRecording &&
      !st?.isLive
    ) {
      return;
    }

    const W = this.canvas.width;
    const H = this.canvas.height;
    const ctx = this.ctx;

    // Matte broadcast charcoal canvas
    ctx.fillStyle = '#0E1013';
    ctx.fillRect(0, 0, W, H);

    if (!st) return;

    if (st.scene.isSlate) {
      this.drawSlate(ctx, W, H, st);
    } else {
      this.drawLiveScene(ctx, W, H, st);
    }

    // Overlays
    if (st.showBugEnabled) {
      this.drawShowBug(ctx, W, st);
    }
    if (st.activeLowerThird) {
      this.drawLowerThird(ctx, W, H, st.activeLowerThird, st.tickerEnabled);
    }
    if (st.pinnedChatMessage) {
      this.drawPinnedChatOverlay(
        ctx,
        W,
        H,
        st.pinnedChatMessage,
        st.tickerEnabled,
        Boolean(st.activeLowerThird)
      );
    }
    if (st.tickerEnabled && st.tickerText.trim()) {
      this.drawTicker(ctx, W, H, st.tickerText);
    }

    // 300ms crossfade blend from previous scene snapshot
    if (this.fadeStartMs > 0) {
      const elapsed = performance.now() - this.fadeStartMs;
      if (elapsed < 300) {
        const prevAlpha = 1 - elapsed / 300;
        ctx.save();
        ctx.globalAlpha = prevAlpha;
        ctx.drawImage(this.prevSnapshot, 0, 0);
        ctx.restore();
      } else {
        this.fadeStartMs = 0;
      }
    }
  }

  private drawLiveScene(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    st: ProgramCompositorState
  ): void {
    const pinnedSources = st.scene.pinnedSourceIds
      .map((id) => st.sources.find((s) => s.sourceId === id))
      .filter((s): s is MediaSourceItem => Boolean(s));

    if (pinnedSources.length === 0) {
      ctx.fillStyle = '#8B95A5';
      ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Pin one or more streams to this scene', W / 2, H / 2);
      ctx.textAlign = 'left';
      return;
    }

    const rects = computeSceneGeometry(
      pinnedSources,
      st.scene.layoutId,
      st.scene.pipCorner
    ).sort((a, b) => a.zIndex - b.zIndex);

    for (const r of rects) {
      const src = pinnedSources.find((s) => s.sourceId === r.sourceId);
      if (!src) continue;
      const x = Math.round(r.x * W);
      const y = Math.round(r.y * H);
      const w = Math.round(r.w * W);
      const h = Math.round(r.h * H);

      ctx.save();
      ctx.beginPath();
      const radius = r.isPip ? 10 : 8;
      ctx.roundRect(x, y, w, h, radius);
      ctx.clip();

      if (src.videoBlanked) {
        ctx.fillStyle = '#0B0D11';
        ctx.fillRect(x, y, w, h);
        ctx.restore();
        continue;
      }

      ctx.fillStyle = '#14171D';
      ctx.fillRect(x, y, w, h);

      const vid = this.videoEls.get(src.sourceId);
      const hasFrame =
        vid &&
        vid.readyState >= 2 &&
        vid.videoWidth > 0 &&
        !src.cameraOff &&
        src.stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);

      if (hasFrame && vid) {
        const vw = vid.videoWidth;
        const vh = vid.videoHeight;
        const scale =
          r.fit === 'contain' ? Math.min(w / vw, h / vh) : Math.max(w / vw, h / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        const dx = x + (w - dw) / 2;
        const dy = y + (h - dh) / 2;

        if (src.isLocal && src.kind === 'camera') {
          ctx.translate(x + w, y);
          ctx.scale(-1, 1);
          ctx.drawImage(vid, (w - dw) / 2, (h - dh) / 2, dw, dh);
        } else {
          ctx.drawImage(vid, dx, dy, dw, dh);
        }
      } else {
        // Clean monogram fallback
        ctx.fillStyle = '#1E232B';
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2 - 8, Math.min(w, h) * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#F2F4F8';
        ctx.font = `600 ${Math.max(14, Math.round(Math.min(w, h) * 0.1))}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(src.ownerName.slice(0, 2).toUpperCase(), x + w / 2, y + h / 2);
        ctx.textAlign = 'left';
      }

      // Subtle nameplate scrim on bottom
      const scrimH = Math.min(44, h * 0.24);
      const grad = ctx.createLinearGradient(x, y + h - scrimH, x, y + h);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.78)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y + h - scrimH, w, scrimH);

      ctx.fillStyle = '#F2F4F8';
      ctx.font = `500 ${r.isPip ? 13 : 15}px "Public Sans", sans-serif`;
      const tag =
        src.kind === 'chat'
          ? 'LIVE CHAT'
          : src.kind === 'media'
            ? src.label
            : src.kind === 'slides'
              ? src.label
              : src.kind === 'agenda'
                ? src.label
                : src.kind === 'screen'
                  ? `${src.ownerName} · ${src.label}`
                  : src.ownerName;
      ctx.fillText(tag, x + 12, y + h - 10, w - 24);

      ctx.restore();

      // Crisp border (stronger frame on floating PiP overlays)
      ctx.strokeStyle = r.isPip ? 'rgba(242, 244, 248, 0.45)' : 'rgba(38, 43, 52, 0.9)';
      ctx.lineWidth = r.isPip ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r.isPip ? 10 : 8);
      ctx.stroke();
    }
  }

  private getCachedSlateImage(url: string): HTMLImageElement | null {
    const existing = this.slateImageCache.get(url);
    if (existing) {
      return existing.complete && existing.naturalWidth > 0 ? existing : null;
    }
    const img = new Image();
    img.src = url;
    this.slateImageCache.set(url, img);
    return null;
  }

  private drawSlate(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    st: ProgramCompositorState
  ): void {
    ctx.fillStyle = st.scene.slateBackgroundColor || '#0F131A';
    ctx.fillRect(0, 0, W, H);

    const bgUrl = st.scene.slateBackgroundImageUrl;
    const bgImg = bgUrl ? this.getCachedSlateImage(bgUrl) : null;
    if (bgImg) {
      const iw = bgImg.naturalWidth;
      const ih = bgImg.naturalHeight;
      const scale = Math.max(W / iw, H / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.drawImage(bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);

      const scrim = ctx.createLinearGradient(0, 0, W, H);
      scrim.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
      scrim.addColorStop(0.5, 'rgba(0, 0, 0, 0.5)');
      scrim.addColorStop(1, 'rgba(0, 0, 0, 0.75)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, W, H);
    } else {
      // Subtle studio grid backdrop on solid matte color slates
      ctx.strokeStyle = 'rgba(255,255,255,0.035)';
      ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y < H; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    }

    const accent =
      st.scene.slateKind === 'starting-soon'
        ? '#E11D48'
        : st.scene.slateKind === 'brb'
        ? '#D97706'
        : '#16A34A';

    ctx.fillStyle = accent;
    ctx.fillRect(W * 0.08, H * 0.34, 48, 4);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText(st.roomTitle.toUpperCase(), W * 0.08, H * 0.31);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 62px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(st.scene.slateTitle || st.scene.name, W * 0.08, H * 0.46, W * 0.84);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.font = '400 24px "Public Sans", sans-serif';
    ctx.fillText(st.scene.slateSubtitle || '', W * 0.08, H * 0.54, W * 0.84);

    if (st.scene.slateKind === 'starting-soon') {
      const rem = Math.max(0, Math.floor(st.slateCountdownRemainingSec));
      const mm = String(Math.floor(rem / 60)).padStart(2, '0');
      const ss = String(rem % 60).padStart(2, '0');
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 72px "JetBrains Mono", monospace';
      ctx.fillText(`${mm}:${ss}`, W * 0.08, H * 0.72);
    }
  }

  private drawShowBug(ctx: CanvasRenderingContext2D, W: number, st: ProgramCompositorState): void {
    const label = st.isLive ? `LIVE · ${st.roomTitle}` : st.isRecording ? `REC · ${st.roomTitle}` : st.roomTitle;
    ctx.font = '600 14px "JetBrains Mono", monospace';
    const textW = ctx.measureText(label).width;
    const boxW = textW + 28;
    const x = W - boxW - 24;
    const y = 20;

    ctx.fillStyle = 'rgba(14, 16, 19, 0.82)';
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, 32, 6);
    ctx.fill();
    ctx.strokeStyle = st.isLive || st.isRecording ? 'rgba(225, 29, 72, 0.7)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = st.isLive || st.isRecording ? '#FB7185' : '#F2F4F8';
    ctx.fillText(label, x + 14, y + 21);
  }

  private drawLowerThird(
    ctx: CanvasRenderingContext2D,
    _W: number,
    H: number,
    item: LowerThirdItem,
    hasTicker: boolean
  ): void {
    const x = 36;
    const y = H - (hasTicker ? 132 : 96);
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    const nameW = ctx.measureText(item.name).width;
    ctx.font = '400 15px "Public Sans", sans-serif';
    const titleW = ctx.measureText(item.title).width;
    const boxW = Math.max(240, Math.max(nameW, titleW) + 52);
    const boxH = 68;

    ctx.fillStyle = 'rgba(14, 16, 19, 0.9)';
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, 6);
    ctx.fill();

    const accent =
      item.accent === 'crimson' ? '#E11D48' : item.accent === 'emerald' ? '#16A34A' : '#64748B';
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, 5, boxH);

    ctx.fillStyle = '#F2F4F8';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(item.name, x + 20, y + 31);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '400 15px "Public Sans", sans-serif';
    ctx.fillText(item.title, x + 20, y + 54);
  }

  private drawPinnedChatOverlay(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    msg: StreamChatMessage,
    hasTicker: boolean,
    hasLowerThird: boolean
  ): void {
    const maxW = Math.min(620, W - 72);
    const padX = 22;
    const textMaxW = maxW - padX * 2 - 8;

    ctx.font = '500 18px "Public Sans", sans-serif';
    const words = msg.text.trim().split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= textMaxW) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length >= 3) break;
      }
    }
    if (current && lines.length < 3) lines.push(current);
    if (lines.length === 0) lines.push('');

    const headerH = 30;
    const lineH = 24;
    const boxH = headerH + lines.length * lineH + 22;
    const x = hasLowerThird ? W - maxW - 36 : 36;
    const y = H - boxH - (hasTicker ? 54 : 26);

    ctx.save();
    ctx.fillStyle = 'rgba(11, 13, 17, 0.94)';
    ctx.beginPath();
    ctx.roundRect(x, y, maxW, boxH, 8);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const accent = msg.platform === 'twitch' ? '#9146FF' : '#E11D48';
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, 5, boxH);

    // Header: PLATFORM · AUTHOR [· ROLE]
    const platformLabel = msg.platform === 'twitch' ? 'TWITCH' : 'YOUTUBE';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillStyle = msg.platform === 'twitch' ? '#C084FC' : '#FB7185';
    ctx.fillText(platformLabel, x + padX, y + 24);
    const platW = ctx.measureText(platformLabel).width;

    ctx.font = '600 15px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#F2F4F8';
    const authorHeader = msg.roleBadge ? ` · ${msg.authorName} (${msg.roleBadge})` : ` · ${msg.authorName}`;
    ctx.fillText(authorHeader, x + padX + platW + 4, y + 24, textMaxW - platW - 8);

    // Body lines
    ctx.font = '500 18px "Public Sans", sans-serif';
    ctx.fillStyle = '#E2E8F0';
    lines.forEach((line, idx) => {
      ctx.fillText(line, x + padX, y + headerH + 18 + idx * lineH, textMaxW);
    });
    ctx.restore();
  }

  private drawTicker(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    text: string
  ): void {
    const barH = 38;
    const y = H - barH;
    ctx.fillStyle = 'rgba(14, 16, 19, 0.92)';
    ctx.fillRect(0, y, W, barH);
    ctx.fillStyle = '#262B34';
    ctx.fillRect(0, y, W, 1);

    ctx.font = '500 15px "JetBrains Mono", monospace';
    const fullText = `${text}    ·    ${text}    ·    `;
    const textW = ctx.measureText(`${text}    ·    `).width;
    this.tickerOffsetPx = (this.tickerOffsetPx + 1.6) % Math.max(1, textW);

    ctx.fillStyle = '#F2F4F8';
    ctx.fillText(fullText, -this.tickerOffsetPx, y + 24);
  }

  public dispose(): void {
    this.setActive(false);
    this.slateImageCache.clear();
    this.outputStream?.getTracks().forEach((t) => t.stop());
    this.outputStream = null;
  }
}
