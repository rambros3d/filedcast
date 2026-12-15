import type { StreamChatMessage } from '../core/types';

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) {
        const remaining = [current, ...words.slice(i + 1)].join(' ');
        let clipped = remaining;
        while (clipped.length > 4 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped === remaining ? clipped : `${clipped}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

/**
 * On-demand Offscreen Live Chat Scene Source (`kind: 'chat'`):
 * Renders incoming Twitch & YouTube viewer messages onto a crisp broadcast-ready canvas
 * and exposes a standard MediaStream via `captureStream(8)` so it slots seamlessly into
 * Fieldcast's Scene Layouts, ProgramCompositor, Guest Program Return, and RTMP output.
 * Zero idle CPU/GPU cost: only repaints when messages or header status change.
 */
export class LiveChatCanvasSource {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private stream: MediaStream | null = null;
  private lastMessages: StreamChatMessage[] = [];
  private headerSubtitle = 'Twitch & YouTube';

  constructor(width = 640, height = 720) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    this.paint();
  }

  public getStream(): MediaStream {
    if (!this.stream) {
      this.stream = this.canvas.captureStream(8);
    }
    return this.stream;
  }

  public update(messages: StreamChatMessage[], subtitle: string): void {
    this.lastMessages = messages.slice(-18);
    this.headerSubtitle = subtitle || 'Twitch & YouTube';
    this.paint();
  }

  private paint(): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const ctx = this.ctx;

    // Matte broadcast charcoal surface matching Fieldcast stage
    ctx.fillStyle = '#0F1217';
    ctx.fillRect(0, 0, W, H);

    // Header bar
    const headerH = 56;
    ctx.fillStyle = '#151922';
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = '#262B34';
    ctx.fillRect(0, headerH - 1, W, 1);

    ctx.fillStyle = '#F2F4F8';
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Live Stream Chat', 22, 34);

    ctx.fillStyle = '#8B95A5';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(this.headerSubtitle, W - 22, 34);
    ctx.textAlign = 'left';

    if (this.lastMessages.length === 0) {
      ctx.fillStyle = '#64748B';
      ctx.font = '500 16px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for live viewer messages...', W / 2, H / 2 - 6);
      ctx.fillStyle = '#475569';
      ctx.font = '400 13px "JetBrains Mono", monospace';
      ctx.fillText('Connect Twitch or YouTube in Studio Chat', W / 2, H / 2 + 22);
      ctx.textAlign = 'left';
      return;
    }

    // Measure & draw messages bottom-up so newest always sits cleanly above the lower margin
    const padX = 22;
    const maxW = W - padX * 2;
    let cursorY = H - 22;

    for (let i = this.lastMessages.length - 1; i >= 0; i--) {
      const msg = this.lastMessages[i];
      ctx.font = '400 16px "Public Sans", sans-serif';
      const lines = wrapLines(ctx, msg.text, maxW - 18, 3);
      const cardH = 34 + lines.length * 22 + 12;

      if (cursorY - cardH < headerH + 14) break;
      const topY = cursorY - cardH;

      // Clean subtle row container
      ctx.fillStyle = '#161B24';
      ctx.beginPath();
      ctx.roundRect(padX, topY, maxW, cardH, 8);
      ctx.fill();
      ctx.strokeStyle = '#262D3A';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Platform label + Author name + Timestamp
      const platformLabel = msg.platform === 'twitch' ? 'TWITCH' : 'YOUTUBE';
      const platformColor = msg.platform === 'twitch' ? '#A78BFA' : '#FB7185';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillStyle = platformColor;
      ctx.fillText(platformLabel, padX + 12, topY + 21);

      const platW = ctx.measureText(platformLabel).width;
      ctx.fillStyle = '#475569';
      ctx.fillText('·', padX + 12 + platW + 6, topY + 21);

      ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = msg.authorColor || '#F2F4F8';
      const authorLabel = msg.roleBadge
        ? `${msg.authorName} (${msg.roleBadge})`
        : msg.authorName;
      ctx.fillText(authorLabel, padX + 12 + platW + 18, topY + 21, maxW - platW - 110);

      const timeStr = new Date(msg.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      ctx.font = '400 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'right';
      ctx.fillText(timeStr, padX + maxW - 12, topY + 21);
      ctx.textAlign = 'left';

      // Message text lines (strictly canvas fillText — zero HTML injection!)
      ctx.font = '400 16px "Public Sans", sans-serif';
      ctx.fillStyle = '#E2E8F0';
      lines.forEach((line, idx) => {
        ctx.fillText(line, padX + 12, topY + 44 + idx * 22);
      });

      cursorY = topY - 10;
    }
  }

  public dispose(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
