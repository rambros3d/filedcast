import React, { useEffect, useRef } from 'react';

interface AudioMeterBarProps {
  db?: number; // -60 to 0 (optional static fallback)
  getLevelDb?: () => number; // imperative getter to avoid React re-renders
  muted?: boolean;
  compact?: boolean;
}

const UNLIT_CLASS = 'flex-1 h-full rounded-[1px] bg-slate-200 dark:bg-[#262B34]';

function getLitClass(ratio: number): string {
  if (ratio > 0.9) return 'flex-1 h-full rounded-[1px] bg-[#E11D48]';
  if (ratio > 0.74) return 'flex-1 h-full rounded-[1px] bg-[#D97706]';
  return 'flex-1 h-full rounded-[1px] bg-[#16A34A]';
}

export const AudioMeterBar: React.FC<AudioMeterBarProps> = ({
  db = -60,
  getLevelDb,
  muted = false,
  compact = false,
}) => {
  const segments = compact ? 16 : 28;
  const meterRef = useRef<HTMLDivElement | null>(null);
  const readoutRef = useRef<HTMLSpanElement | null>(null);
  const segmentRefs = useRef<Array<HTMLDivElement | null>>([]);
  const lastActiveCountRef = useRef<number>(-1);
  const lastReadoutRef = useRef<string>('');
  const lastAriaDbRef = useRef<number | null>(null);

  useEffect(() => {
    lastActiveCountRef.current = -1;
    lastReadoutRef.current = '';
    lastAriaDbRef.current = null;

    const paint = (rawDb: number) => {
      const effectiveDb = muted ? -60 : Math.max(-60, Math.min(0, rawDb));
      const roundedDb = Math.round(effectiveDb);
      const pct = Math.round(((roundedDb + 60) / 60) * 100);
      const activeCount = Math.round((pct / 100) * segments);

      if (activeCount !== lastActiveCountRef.current) {
        const prevCount = lastActiveCountRef.current;
        if (prevCount < 0) {
          for (let idx = 0; idx < segments; idx++) {
            const el = segmentRefs.current[idx];
            if (!el) continue;
            el.className = idx < activeCount ? getLitClass((idx + 1) / segments) : UNLIT_CLASS;
          }
        } else {
          const start = Math.min(prevCount, activeCount);
          const end = Math.max(prevCount, activeCount);
          for (let idx = start; idx < end; idx++) {
            const el = segmentRefs.current[idx];
            if (!el) continue;
            el.className = idx < activeCount ? getLitClass((idx + 1) / segments) : UNLIT_CLASS;
          }
        }
        lastActiveCountRef.current = activeCount;
      }

      if (roundedDb !== lastAriaDbRef.current) {
        meterRef.current?.setAttribute('aria-valuenow', String(roundedDb));
        lastAriaDbRef.current = roundedDb;
      }

      if (!compact && readoutRef.current) {
        const nextText = muted ? 'MUTED' : roundedDb <= -59 ? '-inf dB' : `${roundedDb} dB`;
        if (nextText !== lastReadoutRef.current) {
          readoutRef.current.textContent = nextText;
          lastReadoutRef.current = nextText;
        }
      }
    };

    if (!getLevelDb) {
      paint(db);
      return;
    }

    if (muted) {
      paint(-60);
      return;
    }

    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      paint(getLevelDb());
    };

    tick();
    const timer = setInterval(tick, 75);
    const onVisibility = () => {
      if (!document.hidden) tick();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [db, getLevelDb, muted, compact, segments]);

  return (
    <div className="flex items-center gap-3 w-full">
      <div
        ref={meterRef}
        className={`flex-1 flex items-center gap-[2px] ${compact ? 'h-2' : 'h-3'}`}
        role="meter"
        aria-label="Microphone input level"
        aria-valuemin={-60}
        aria-valuemax={0}
        aria-valuenow={-60}
      >
        {Array.from({ length: segments }).map((_, idx) => (
          <div
            key={idx}
            ref={(el) => {
              segmentRefs.current[idx] = el;
            }}
            className={UNLIT_CLASS}
          />
        ))}
      </div>
      {!compact && (
        <span
          ref={readoutRef}
          className="font-mono text-xs tabular-nums text-slate-600 dark:text-[#8B95A5] w-16 text-right shrink-0"
        >
          {muted ? 'MUTED' : '-inf dB'}
        </span>
      )}
    </div>
  );
};
