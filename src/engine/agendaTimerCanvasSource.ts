import type { AgendaTopicItem, BroadcastTimerMode } from '../core/types';

export interface AgendaTimerRenderState {
  title: string;
  showAgenda: boolean;
  showTimer: boolean;
  items: AgendaTopicItem[];
  timerMode: BroadcastTimerMode;
  timerRemainingSec: number;
  timerElapsedSec: number;
  timerRunning: boolean;
}

function formatClockSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatLocalClock(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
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
        let clipped = [current, ...words.slice(i + 1)].join(' ');
        while (clipped.length > 4 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped.length < [current, ...words.slice(i + 1)].join(' ').length ? `${clipped}…` : clipped);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

/**
 * On-Demand Live Agenda & Broadcast Timer Source (`kind: 'agenda'`):
 * Renders a crisp broadcast Run-of-Show topic tracker + Countdown/Stopwatch/Clock onto a
 * matte charcoal 1280x720 canvas (`captureStream(4)`).
 * Zero idle CPU: only repaints on state updates or 1 Hz timer ticks.
 */
export class AgendaTimerCanvasSource {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private stream: MediaStream | null = null;

  constructor(width = 1280, height = 720) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    this.paint({
      title: 'Live Show Agenda',
      showAgenda: true,
      showTimer: true,
      items: [],
      timerMode: 'countdown',
      timerRemainingSec: 300,
      timerElapsedSec: 0,
      timerRunning: false,
    });
  }

  public getStream(): MediaStream {
    if (!this.stream) {
      this.stream = this.canvas.captureStream(4);
    }
    return this.stream;
  }

  public paint(state: AgendaTimerRenderState): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const ctx = this.ctx;

    // Matte broadcast charcoal field matching Fieldcast Program Stage
    ctx.fillStyle = '#0F1217';
    ctx.fillRect(0, 0, W, H);

    // Subtle top structural header band
    const padX = 56;
    const headerH = 92;
    ctx.fillStyle = '#141820';
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = '#262B34';
    ctx.fillRect(0, headerH - 1, W, 1);

    ctx.fillStyle = '#F2F4F8';
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(state.title || 'Live Show Agenda', padX, 58, W - padX * 2 - 220);

    const completedCount = state.items.filter((it) => it.status === 'done').length;
    const metaLabel = state.showAgenda && state.items.length > 0
      ? `${completedCount} / ${state.items.length} COMPLETED`
      : state.timerMode.toUpperCase();
    ctx.fillStyle = '#8B95A5';
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(metaLabel, W - padX, 56);
    ctx.textAlign = 'left';

    // Determine timer text & semantic color
    const timerText =
      state.timerMode === 'countdown'
        ? formatClockSeconds(state.timerRemainingSec)
        : state.timerMode === 'stopwatch'
          ? formatClockSeconds(state.timerElapsedSec)
          : formatLocalClock();

    const timerCaption =
      state.timerMode === 'countdown'
        ? state.timerRemainingSec === 0
          ? 'TIME UP'
          : state.timerRunning
            ? 'COUNTDOWN · LIVE'
            : 'COUNTDOWN · PAUSED'
        : state.timerMode === 'stopwatch'
          ? state.timerRunning
            ? 'ELAPSED · LIVE'
            : 'ELAPSED · PAUSED'
          : 'STUDIO CLOCK';

    const timerColor =
      state.timerMode === 'countdown' && state.timerRemainingSec <= 30
        ? '#FB7185'
        : state.timerMode === 'countdown' && state.timerRemainingSec <= 60
          ? '#FBBF24'
          : '#F2F4F8';

    // Mode A: Timer-Only centered hero layout
    if (state.showTimer && !state.showAgenda) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8B95A5';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText(timerCaption, W / 2, H / 2 - 74);

      ctx.fillStyle = timerColor;
      ctx.font = '700 144px "JetBrains Mono", monospace';
      ctx.fillText(timerText, W / 2, H / 2 + 64);
      ctx.textAlign = 'left';
      return;
    }

    // Mode B: Split (Timer on left, Agenda on right) or Full-Width Agenda
    const contentTop = headerH + 40;
    const contentH = H - contentTop - 44;

    let agendaX = padX;
    let agendaW = W - padX * 2;

    if (state.showTimer) {
      const timerPanelW = 410;
      // Clean flat structural panel with hairline border
      ctx.fillStyle = '#151922';
      ctx.beginPath();
      ctx.roundRect(padX, contentTop, timerPanelW, contentH, 12);
      ctx.fill();
      ctx.strokeStyle = '#262B34';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      const cx = padX + timerPanelW / 2;
      ctx.fillStyle = '#8B95A5';
      ctx.font = '600 15px "JetBrains Mono", monospace';
      ctx.fillText(timerCaption, cx, contentTop + contentH / 2 - 58);

      ctx.fillStyle = timerColor;
      ctx.font = '700 84px "JetBrains Mono", monospace';
      ctx.fillText(timerText, cx, contentTop + contentH / 2 + 34, timerPanelW - 36);

      // Show active topic summary under clock if present
      const activeItem = state.items.find((it) => it.status === 'active');
      if (activeItem) {
        ctx.fillStyle = '#E11D48';
        ctx.font = '600 13px "JetBrains Mono", monospace';
        ctx.fillText('NOW COVERING', cx, contentTop + contentH - 86);
        ctx.fillStyle = '#E2E8F0';
        ctx.font = '600 19px "Plus Jakarta Sans", sans-serif';
        const activeLines = wrapText(ctx, activeItem.text, timerPanelW - 56, 2);
        activeLines.forEach((line, idx) => {
          ctx.fillText(line, cx, contentTop + contentH - 56 + idx * 26);
        });
      }
      ctx.textAlign = 'left';

      agendaX = padX + timerPanelW + 36;
      agendaW = W - agendaX - padX;
    }

    if (!state.showAgenda) return;

    // Render Run-of-Show Agenda Topic List
    if (state.items.length === 0) {
      ctx.fillStyle = '#64748B';
      ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('No agenda topics added yet.', agendaX, contentTop + 60);
      ctx.fillStyle = '#475569';
      ctx.font = '400 15px "JetBrains Mono", monospace';
      ctx.fillText('Add talking points in the Studio Sources tab', agendaX, contentTop + 94);
      return;
    }

    const visibleItems = state.items.slice(0, 8);
    const rowGap = 14;
    const rowH = Math.min(72, Math.floor((contentH - rowGap * (visibleItems.length - 1)) / visibleItems.length));

    visibleItems.forEach((item, idx) => {
      const y = contentTop + idx * (rowH + rowGap);
      const isActive = item.status === 'active';
      const isDone = item.status === 'done';

      ctx.fillStyle = isActive ? '#1C141A' : '#151922';
      ctx.beginPath();
      ctx.roundRect(agendaX, y, agendaW, rowH, 10);
      ctx.fill();
      ctx.strokeStyle = isActive ? '#E11D48' : '#262B34';
      ctx.lineWidth = isActive ? 2 : 1;
      ctx.stroke();

      // Index / status marker circle (clean geometric marker)
      const badgeX = agendaX + 26;
      const badgeY = y + rowH / 2;
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 13, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? '#E11D48' : isDone ? '#16A34A' : '#1E2430';
      ctx.fill();

      ctx.fillStyle = isActive || isDone ? '#FFFFFF' : '#94A3B8';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(isDone ? '✓' : String(idx + 1), badgeX, badgeY + 4.5);
      ctx.textAlign = 'left';

      // Topic copy
      ctx.fillStyle = isActive ? '#FFFFFF' : isDone ? '#64748B' : '#CBD5E1';
      ctx.font = isActive
        ? '600 22px "Plus Jakarta Sans", sans-serif'
        : '500 20px "Plus Jakarta Sans", sans-serif';
      const textX = agendaX + 54;
      const textMaxW = agendaW - 148;
      ctx.fillText(item.text, textX, y + rowH / 2 + 7, textMaxW);

      // Right-aligned crisp state label
      ctx.font = '600 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = isActive ? '#FB7185' : isDone ? '#34D399' : '#64748B';
      ctx.fillText(
        isActive ? 'ON AIR' : isDone ? 'DONE' : 'NEXT',
        agendaX + agendaW - 18,
        y + rowH / 2 + 4
      );
      ctx.textAlign = 'left';
    });
  }

  public dispose(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
