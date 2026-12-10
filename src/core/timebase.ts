import type { StudioMarker, StudioSession } from './types';

/**
 * Exact-integer microsecond timebase utilities (drift-free across multi-hour sessions).
 */
export function nowUs(): number {
  return Math.round(performance.now() * 1000);
}

export function formatTimecodeUs(us: number, fps = 30): string {
  const clamped = Math.max(0, Math.floor(us));
  const totalSeconds = Math.floor(clamped / 1_000_000);
  const remUs = clamped % 1_000_000;
  const frames = Math.floor((remUs / 1_000_000) * fps);

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [
    String(hours).padStart(2, '0'),
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0'),
  ].join(':') + `.${String(frames).padStart(2, '0')}`;
}

export function formatClockUs(us: number): string {
  const clamped = Math.max(0, Math.floor(us));
  const totalSeconds = Math.floor(clamped / 1_000_000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : idx === 1 ? 1 : 2)} ${units[idx]}`;
}

export function formatBitrate(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 KB/s';
  if (bps < 1024 * 1024) {
    return `${(bps / 1024).toFixed(0)} KB/s`;
  }
  return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
}

export function exportMarkersCsv(markers: StudioMarker[]): string {
  const sorted = [...markers].sort((a, b) => a.offsetUs - b.offsetUs);
  const header = 'Timecode,OffsetSeconds,Category,Author,Label';
  const rows = sorted.map((m) => {
    const tc = formatTimecodeUs(m.offsetUs);
    const sec = (m.offsetUs / 1_000_000).toFixed(3);
    const escape = (s: string) => `"${s.replace(/"/g, '""')}"`;
    return [tc, sec, escape(m.category), escape(m.authorName), escape(m.label)].join(',');
  });
  return [header, ...rows].join('\n');
}

export function exportMarkersJson(session: StudioSession, markers: StudioMarker[]): string {
  const sorted = [...markers].sort((a, b) => a.offsetUs - b.offsetUs);
  return JSON.stringify(
    {
      schema: 'fieldcast.markers.v1',
      sessionId: session.id,
      sessionTitle: session.title,
      createdAt: new Date(session.createdAt).toISOString(),
      durationUs: session.durationUs,
      timebase: 'microseconds',
      markers: sorted.map((m) => ({
        id: m.id,
        offsetUs: m.offsetUs,
        timecode: formatTimecodeUs(m.offsetUs),
        category: m.category,
        author: m.authorName,
        label: m.label,
      })),
    },
    null,
    2
  );
}
