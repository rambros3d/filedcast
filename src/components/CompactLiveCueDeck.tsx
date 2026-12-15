import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Layers,
  ListChecks,
  Pause,
  Play,
  Presentation,
  Radio,
  RotateCcw,
  Type,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  DirectorActionPayload,
  DirectorStateSnapshot,
} from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';
import { useCustomSourcesStore } from '../stores/useCustomSourcesStore';
import type { SourcesCategory } from './SourcesWorkspaceView';

interface CompactLiveCueDeckProps {
  isManagerMode?: boolean;
  canControl: boolean;
  remoteDirectorSnapshot?: DirectorStateSnapshot | null;
  onDispatchDirectorAction?: (action: DirectorActionPayload) => void;
  onOpenSources: (category?: SourcesCategory) => void;
}

function formatShortClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const CompactLiveCueDeck: React.FC<CompactLiveCueDeckProps> = ({
  isManagerMode = false,
  canControl,
  remoteDirectorSnapshot,
  onDispatchDirectorAction,
  onOpenSources,
}) => {
  // Local Host state
  const localMediaEnabled = useCustomSourcesStore((s) => s.mediaEnabled);
  const localMediaClips = useCustomSourcesStore((s) => s.mediaClips);
  const localMediaPlaying = useCustomSourcesStore((s) => s.mediaPlaying);
  const localMediaMuted = useCustomSourcesStore((s) => s.mediaMuted);
  const localMediaCurrentTimeSec = useCustomSourcesStore((s) => s.mediaCurrentTimeSec);
  const localMediaDurationSec = useCustomSourcesStore((s) => s.mediaDurationSec);

  const localSlidesEnabled = useCustomSourcesStore((s) => s.slidesEnabled);
  const localSlides = useCustomSourcesStore((s) => s.slides);
  const localActiveSlideIndex = useCustomSourcesStore((s) => s.activeSlideIndex);

  const localAgendaEnabled = useCustomSourcesStore((s) => s.agendaEnabled);
  const localAgendaItems = useCustomSourcesStore((s) => s.agendaItems);
  const localTimerMode = useCustomSourcesStore((s) => s.timerMode);
  const localTimerRemainingSec = useCustomSourcesStore((s) => s.timerRemainingSec);
  const localTimerElapsedSec = useCustomSourcesStore((s) => s.timerElapsedSec);
  const localTimerRunning = useCustomSourcesStore((s) => s.timerRunning);

  const localLowerThirds = useBroadcastStore((s) => s.lowerThirds);
  const localActiveLowerThirdId = useBroadcastStore((s) => s.activeLowerThirdId);
  const localTickerEnabled = useBroadcastStore((s) => s.tickerEnabled);
  const localTickerText = useBroadcastStore((s) => s.tickerText);

  const remoteCustom = remoteDirectorSnapshot?.customSources;

  const mediaEnabled = isManagerMode && remoteCustom ? remoteCustom.media.enabled : localMediaEnabled;
  const mediaCount = isManagerMode && remoteCustom ? remoteCustom.media.clips.length : localMediaClips.length;
  const mediaPlaying = isManagerMode && remoteCustom ? remoteCustom.media.playing : localMediaPlaying;
  const mediaMuted = isManagerMode && remoteCustom ? remoteCustom.media.muted : localMediaMuted;
  const mediaCurrent = isManagerMode && remoteCustom ? remoteCustom.media.currentTimeSec : localMediaCurrentTimeSec;
  const mediaDuration = isManagerMode && remoteCustom ? remoteCustom.media.durationSec : localMediaDurationSec;

  const slidesEnabled = isManagerMode && remoteCustom ? remoteCustom.slides.enabled : localSlidesEnabled;
  const slidesCount = isManagerMode && remoteCustom ? remoteCustom.slides.slides.length : localSlides.length;
  const activeSlideIndex = isManagerMode && remoteCustom ? remoteCustom.slides.activeIndex : localActiveSlideIndex;

  const agendaEnabled = isManagerMode && remoteCustom ? remoteCustom.agenda.enabled : localAgendaEnabled;
  const agendaItems = isManagerMode && remoteCustom ? remoteCustom.agenda.items : localAgendaItems;
  const timerMode = isManagerMode && remoteCustom ? remoteCustom.agenda.timerMode : localTimerMode;
  const timerRemaining = isManagerMode && remoteCustom ? remoteCustom.agenda.timerRemainingSec : localTimerRemainingSec;
  const timerElapsed = isManagerMode && remoteCustom ? remoteCustom.agenda.timerElapsedSec : localTimerElapsedSec;
  const timerRunning = isManagerMode && remoteCustom ? remoteCustom.agenda.timerRunning : localTimerRunning;

  const lowerThirds = isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.lowerThirds : localLowerThirds;
  const activeLowerThirdId =
    isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.activeLowerThirdId : localActiveLowerThirdId;
  const tickerEnabled =
    isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.tickerEnabled : localTickerEnabled;
  const tickerText =
    isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.tickerText : localTickerText;

  const showVideoCue = mediaCount > 0 || mediaEnabled;
  const showSlidesCue = slidesCount > 0 || slidesEnabled;
  const showAgendaCue = agendaEnabled || timerRunning;
  const showOverlayCue = Boolean(activeLowerThirdId || tickerEnabled);

  // Stay completely hidden when no media, slides, agenda/timer, or active overlay cue is live/loaded
  if (!showVideoCue && !showSlidesCue && !showAgendaCue && !showOverlayCue) {
    return null;
  }

  const dispatchOrLocal = (action: DirectorActionPayload, localRun: () => void) => {
    if (!canControl) return;
    if (isManagerMode) {
      onDispatchDirectorAction?.(action);
    } else {
      localRun();
    }
  };

  const primaryLowerThird =
    lowerThirds.find((l) => l.id === activeLowerThirdId) || lowerThirds[0] || null;

  return (
    <div className="px-4 py-2 border-t border-slate-200 dark:border-[#262B34] bg-slate-50/90 dark:bg-[#101318] flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div className="flex flex-wrap items-center gap-3 min-w-0">
        {/* Video Cue */}
        {showVideoCue && (
          <div className="inline-flex items-center gap-1.5 pr-3 border-r border-slate-200 dark:border-[#262B34]">
            <button
              type="button"
              onClick={() => onOpenSources('videos')}
              title="Open Videos in Sources"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-[#A0AAB8] hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <Film className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>Video</span>
            </button>
            <button
              type="button"
              disabled={!canControl || mediaCount === 0}
              onClick={() =>
                dispatchOrLocal(
                  { kind: 'media:control', op: mediaPlaying ? 'pause' : 'play' },
                  () => useCustomSourcesStore.getState().setMediaPlaying(!mediaPlaying)
                )
              }
              aria-label={mediaPlaying ? 'Pause video clip' : 'Play video clip'}
              className="p-1.5 rounded border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-[#E11D48] disabled:opacity-40 cursor-pointer"
            >
              {mediaPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </button>
            <button
              type="button"
              disabled={!canControl || mediaCount === 0}
              onClick={() =>
                dispatchOrLocal(
                  { kind: 'media:control', op: 'restart' },
                  () => {
                    const s = useCustomSourcesStore.getState();
                    s.requestMediaSeek(0);
                    s.setMediaPlaying(true);
                  }
                )
              }
              aria-label="Restart video clip"
              className="p-1.5 rounded border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48] disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
            <button
              type="button"
              disabled={!canControl}
              onClick={() =>
                dispatchOrLocal(
                  { kind: 'media:control', op: 'set_mute', value: !mediaMuted },
                  () => useCustomSourcesStore.getState().setMediaMuted(!mediaMuted)
                )
              }
              aria-label={mediaMuted ? 'Unmute video clip' : 'Mute video clip'}
              className={`p-1.5 rounded border transition-colors cursor-pointer ${
                mediaMuted
                  ? 'border-[#E11D48]/60 bg-[#E11D48]/10 text-[#E11D48]'
                  : 'border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-700 dark:text-[#CBD5E1]'
              }`}
            >
              {mediaMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
            </button>
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#8B95A5]">
              {formatShortClock(mediaCurrent)}/{formatShortClock(mediaDuration)}
            </span>
          </div>
        )}

        {/* Slides Cue */}
        {showSlidesCue && (
          <div className="inline-flex items-center gap-1.5 pr-3 border-r border-slate-200 dark:border-[#262B34]">
            <button
              type="button"
              onClick={() => onOpenSources('slides')}
              title="Open Slides in Sources"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-[#A0AAB8] hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <Presentation className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>Slides</span>
            </button>
            <button
              type="button"
              disabled={!canControl || slidesCount === 0 || activeSlideIndex <= 0}
              onClick={() =>
                dispatchOrLocal(
                  { kind: 'slides:control', op: 'prev' },
                  () => useCustomSourcesStore.getState().stepSlide(-1)
                )
              }
              aria-label="Previous slide"
              className="p-1.5 rounded border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-800 dark:text-[#F2F4F8] px-1">
              {slidesCount > 0 ? `${activeSlideIndex + 1}/${slidesCount}` : '0/0'}
            </span>
            <button
              type="button"
              disabled={!canControl || slidesCount === 0 || activeSlideIndex >= slidesCount - 1}
              onClick={() =>
                dispatchOrLocal(
                  { kind: 'slides:control', op: 'next' },
                  () => useCustomSourcesStore.getState().stepSlide(1)
                )
              }
              aria-label="Next slide"
              className="p-1.5 rounded border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Agenda & Timer Cue */}
        {showAgendaCue && (
          <div className="inline-flex items-center gap-1.5 pr-3 border-r border-slate-200 dark:border-[#262B34]">
            <button
              type="button"
              onClick={() => onOpenSources('agenda')}
              title="Open Agenda & Timer in Sources"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-[#A0AAB8] hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-[#16A34A]" />
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-[#F2F4F8]">
                {timerMode === 'countdown'
                  ? formatShortClock(timerRemaining)
                  : formatShortClock(timerElapsed)}
              </span>
            </button>
            {timerMode !== 'clock' && (
              <button
                type="button"
                disabled={!canControl}
                onClick={() =>
                  dispatchOrLocal(
                    { kind: 'timer:control', op: timerRunning ? 'pause' : 'start' },
                    () => useCustomSourcesStore.getState().setTimerRunning(!timerRunning)
                  )
                }
                aria-label={timerRunning ? 'Pause timer' : 'Start timer'}
                className="p-1.5 rounded border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] disabled:opacity-40 cursor-pointer"
              >
                {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
            )}
            {agendaItems.length > 0 && (
              <button
                type="button"
                disabled={!canControl}
                onClick={() =>
                  dispatchOrLocal(
                    { kind: 'agenda:step_topic', op: 'next' },
                    () => useCustomSourcesStore.getState().stepAgendaTopic(1)
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48] disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <ListChecks className="w-3 h-3" />
                <span>Next Topic</span>
              </button>
            )}
          </div>
        )}

        {/* Active Banner / Ticker Quick Toggle */}
        {showOverlayCue && (
          <div className="inline-flex items-center gap-1.5">
            {primaryLowerThird && (
              <button
                type="button"
                disabled={!canControl}
                onClick={() =>
                  dispatchOrLocal(
                    { kind: 'overlay:toggle_lower_third', id: primaryLowerThird.id },
                    () => useBroadcastStore.getState().toggleLowerThirdOnAir(primaryLowerThird.id)
                  )
                }
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                  activeLowerThirdId
                    ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                    : 'border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-700 dark:text-[#CBD5E1]'
                }`}
              >
                <Type className="w-3 h-3" />
                <span>{activeLowerThirdId ? 'Hide Banner' : 'Show Banner'}</span>
              </button>
            )}
            {tickerText.trim() && (
              <button
                type="button"
                disabled={!canControl}
                onClick={() =>
                  dispatchOrLocal(
                    { kind: 'overlay:set_ticker', enabled: !tickerEnabled },
                    () => useBroadcastStore.getState().setTickerEnabled(!tickerEnabled)
                  )
                }
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                  tickerEnabled
                    ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                    : 'border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#191D24] text-slate-700 dark:text-[#CBD5E1]'
                }`}
              >
                <Radio className="w-3 h-3" />
                <span>{tickerEnabled ? 'Hide Ticker' : 'Ticker'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => onOpenSources()}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
      >
        <Layers className="w-3.5 h-3.5" />
        <span>Sources</span>
      </button>
    </div>
  );
};
