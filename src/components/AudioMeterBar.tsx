import React from 'react';

interface AudioMeterBarProps {
  db: number; // -60 to 0
  muted?: boolean;
  compact?: boolean;
}

export const AudioMeterBar: React.FC<AudioMeterBarProps> = ({
  db,
  muted = false,
  compact = false,
}) => {
  const effectiveDb = muted ? -60 : Math.max(-60, Math.min(0, db));
  const pct = Math.round(((effectiveDb + 60) / 60) * 100);
  const segments = compact ? 16 : 28;
  const activeCount = Math.round((pct / 100) * segments);

  return (
    <div className="flex items-center gap-3 w-full">
      <div
        className={`flex-1 flex items-center gap-[2px] ${compact ? 'h-2' : 'h-3'}`}
        role="meter"
        aria-label="Microphone input level"
        aria-valuemin={-60}
        aria-valuemax={0}
        aria-valuenow={Math.round(effectiveDb)}
      >
        {Array.from({ length: segments }).map((_, idx) => {
          const ratio = (idx + 1) / segments;
          const isLit = idx < activeCount;
          let colorClass = 'bg-slate-200 dark:bg-[#262B34]';
          if (isLit) {
            if (ratio > 0.9) colorClass = 'bg-[#E11D48]';
            else if (ratio > 0.74) colorClass = 'bg-[#D97706]';
            else colorClass = 'bg-[#16A34A]';
          }
          return (
            <div
              key={idx}
              className={`flex-1 h-full rounded-[1px] transition-colors duration-75 ${colorClass}`}
            />
          );
        })}
      </div>
      {!compact && (
        <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-[#8B95A5] w-16 text-right shrink-0">
          {muted ? 'MUTED' : effectiveDb <= -59 ? '-inf dB' : `${effectiveDb.toFixed(1)} dB`}
        </span>
      )}
    </div>
  );
};
