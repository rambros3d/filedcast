import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  ListChecks,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Presentation,
  Repeat,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  BroadcastTimerMode,
  CustomSourceKind,
  CustomSourcesSnapshot,
  DirectorActionPayload,
  MediaClipItem,
  SlideFitMode,
} from '../core/types';
import { importSlideFiles } from '../engine/slideDeckCanvasSource';
import { useCustomSourcesStore } from '../stores/useCustomSourcesStore';

interface SourcesPanelProps {
  isManagerMode?: boolean;
  canControlSources: boolean;
  remoteCustomSources?: CustomSourcesSnapshot;
  onDispatchDirectorAction?: (action: DirectorActionPayload) => void;
  onToggleCustomSource: (kind: CustomSourceKind, enabled: boolean) => void;
  onNotify?: (msg: string) => void;
}

function formatClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}

const TIMER_PRESETS_SEC = [
  { label: '1m', sec: 60 },
  { label: '5m', sec: 300 },
  { label: '10m', sec: 600 },
  { label: '15m', sec: 900 },
];

export const SourcesPanel: React.FC<SourcesPanelProps> = ({
  isManagerMode = false,
  canControlSources,
  remoteCustomSources,
  onDispatchDirectorAction,
  onToggleCustomSource,
  onNotify,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<CustomSourceKind>('media');
  const [newTopicText, setNewTopicText] = useState('');
  const [customMinutes, setCustomMinutes] = useState('');
  const [liveClockStr, setLiveClockStr] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  // Local Host store selectors
  const localMediaEnabled = useCustomSourcesStore((s) => s.mediaEnabled);
  const localMediaClips = useCustomSourcesStore((s) => s.mediaClips);
  const localActiveClipId = useCustomSourcesStore((s) => s.activeMediaClipId);
  const localMediaPlaying = useCustomSourcesStore((s) => s.mediaPlaying);
  const localMediaLoop = useCustomSourcesStore((s) => s.mediaLoop);
  const localMediaMuted = useCustomSourcesStore((s) => s.mediaMuted);
  const localMediaVolume = useCustomSourcesStore((s) => s.mediaVolume);
  const localMediaMixToBroadcast = useCustomSourcesStore((s) => s.mediaMixToBroadcast);
  const localMediaAutoPlayOnStage = useCustomSourcesStore((s) => s.mediaAutoPlayOnStage);
  const localMediaCurrentTimeSec = useCustomSourcesStore((s) => s.mediaCurrentTimeSec);
  const localMediaDurationSec = useCustomSourcesStore((s) => s.mediaDurationSec);

  const localSlidesEnabled = useCustomSourcesStore((s) => s.slidesEnabled);
  const localSlides = useCustomSourcesStore((s) => s.slides);
  const localActiveSlideIndex = useCustomSourcesStore((s) => s.activeSlideIndex);
  const localSlideFitMode = useCustomSourcesStore((s) => s.slideFitMode);
  const localShowSlideNumber = useCustomSourcesStore((s) => s.showSlideNumber);
  const slidesImporting = useCustomSourcesStore((s) => s.slidesImporting);
  const slidesImportProgress = useCustomSourcesStore((s) => s.slidesImportProgress);

  const localAgendaEnabled = useCustomSourcesStore((s) => s.agendaEnabled);
  const localAgendaTitle = useCustomSourcesStore((s) => s.agendaTitle);
  const localShowAgenda = useCustomSourcesStore((s) => s.showAgendaList);
  const localShowTimer = useCustomSourcesStore((s) => s.showBroadcastTimer);
  const localAgendaItems = useCustomSourcesStore((s) => s.agendaItems);
  const localTimerMode = useCustomSourcesStore((s) => s.timerMode);
  const localTimerDurationSec = useCustomSourcesStore((s) => s.timerDurationSec);
  const localTimerRemainingSec = useCustomSourcesStore((s) => s.timerRemainingSec);
  const localTimerElapsedSec = useCustomSourcesStore((s) => s.timerElapsedSec);
  const localTimerRunning = useCustomSourcesStore((s) => s.timerRunning);

  // Resolved Host vs Remote Manager state
  const media = isManagerMode && remoteCustomSources
    ? remoteCustomSources.media
    : {
        enabled: localMediaEnabled,
        clips: localMediaClips.map((c) => ({
          id: c.id,
          name: c.name,
          durationSec: c.durationSec,
        })),
        activeClipId: localActiveClipId,
        playing: localMediaPlaying,
        loop: localMediaLoop,
        muted: localMediaMuted,
        volume: localMediaVolume,
        mixAudioToBroadcast: localMediaMixToBroadcast,
        autoPlayOnStage: localMediaAutoPlayOnStage,
        currentTimeSec: localMediaCurrentTimeSec,
        durationSec: localMediaDurationSec,
      };

  const slidesState = isManagerMode && remoteCustomSources
    ? remoteCustomSources.slides
    : {
        enabled: localSlidesEnabled,
        slides: localSlides.map((sl) => ({
          id: sl.id,
          title: sl.title,
          sourceType: sl.sourceType,
        })),
        activeIndex: localActiveSlideIndex,
        fitMode: localSlideFitMode,
        showSlideNumber: localShowSlideNumber,
      };

  const agenda = isManagerMode && remoteCustomSources
    ? remoteCustomSources.agenda
    : {
        enabled: localAgendaEnabled,
        title: localAgendaTitle,
        showAgenda: localShowAgenda,
        showTimer: localShowTimer,
        items: localAgendaItems,
        timerMode: localTimerMode,
        timerDurationSec: localTimerDurationSec,
        timerRemainingSec: localTimerRemainingSec,
        timerElapsedSec: localTimerElapsedSec,
        timerRunning: localTimerRunning,
      };

  const [titleDraft, setTitleDraft] = useState(agenda.title);
  useEffect(() => {
    setTitleDraft(agenda.title);
  }, [agenda.title]);

  // Lightweight 1 Hz preview clock strictly while Agenda sub-tab is open in Clock mode
  useEffect(() => {
    if (activeSubTab !== 'agenda' || agenda.timerMode !== 'clock') return;
    const tick = () =>
      setLiveClockStr(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeSubTab, agenda.timerMode]);

  const dispatchOrLocal = (
    action: DirectorActionPayload,
    localRun: () => void
  ) => {
    if (!canControlSources) return;
    if (isManagerMode) {
      onDispatchDirectorAction?.(action);
    } else {
      localRun();
    }
  };

  // Host-only video file upload
  const handleAddVideoFiles = (files: FileList | null) => {
    if (!files || files.length === 0 || isManagerMode) return;
    const items: MediaClipItem[] = [];
    for (const file of Array.from(files)) {
      const url = URL.createObjectURL(file);
      items.push({
        id: `clip-${crypto.randomUUID().slice(0, 8)}`,
        name: file.name.replace(/\.[^.]+$/, '').slice(0, 48),
        objectUrl: url,
        durationSec: 0,
        sizeBytes: file.size,
        mimeType: file.type || 'video/mp4',
      });
    }
    if (items.length === 0) return;
    useCustomSourcesStore.getState().addMediaClips(items);
    onNotify?.(`Added ${items.length} video clip${items.length === 1 ? '' : 's'} to queue.`);
  };

  // Host-only image/PDF slide deck import
  const handleImportSlides = async (files: FileList | null) => {
    if (!files || files.length === 0 || isManagerMode) return;
    const store = useCustomSourcesStore.getState();
    store.setSlidesImporting(true, 'Preparing slides...');
    try {
      const imported = await importSlideFiles(files, (progress) => {
        useCustomSourcesStore.getState().setSlidesImporting(true, progress);
      });
      if (imported.length === 0) {
        onNotify?.('No supported images or PDF pages found.');
      } else {
        useCustomSourcesStore.getState().addSlides(imported);
        onNotify?.(`Imported ${imported.length} slide${imported.length === 1 ? '' : 's'}.`);
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Could not import slide files.'
      );
    } finally {
      useCustomSourcesStore.getState().setSlidesImporting(false, null);
    }
  };

  const handleCommitTitle = () => {
    const clean = titleDraft.trim() || 'Live Show Agenda';
    if (clean === agenda.title) return;
    dispatchOrLocal(
      { kind: 'agenda:set_config', title: clean },
      () => useCustomSourcesStore.getState().setAgendaTitle(clean)
    );
  };

  const handleAddAgendaTopic = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTopicText.trim();
    if (!trimmed || !canControlSources) return;
    dispatchOrLocal(
      { kind: 'agenda:step_topic', op: 'add', text: trimmed },
      () => useCustomSourcesStore.getState().addAgendaItem(trimmed)
    );
    setNewTopicText('');
  };

  const handleApplyCustomMinutes = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = parseFloat(customMinutes);
    if (!Number.isFinite(mins) || mins <= 0 || !canControlSources) return;
    const sec = Math.max(10, Math.min(7200, Math.round(mins * 60)));
    dispatchOrLocal(
      { kind: 'timer:control', op: 'set_duration', durationSec: sec },
      () => useCustomSourcesStore.getState().setTimerDurationSec(sec)
    );
    setCustomMinutes('');
  };

  const timerDisplay =
    agenda.timerMode === 'countdown'
      ? formatClock(agenda.timerRemainingSec)
      : agenda.timerMode === 'stopwatch'
        ? formatClock(agenda.timerElapsedSec)
        : liveClockStr;

  const timerUrgencyClass =
    agenda.timerMode === 'countdown' && agenda.timerRemainingSec <= 30
      ? 'text-[#E11D48]'
      : agenda.timerMode === 'countdown' && agenda.timerRemainingSec <= 60
        ? 'text-[#D97706]'
        : 'text-slate-900 dark:text-[#F2F4F8]';

  const subTabs: Array<{
    id: CustomSourceKind;
    label: string;
    active: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: 'media',
      label: 'Video',
      active: media.enabled,
      icon: <Film className="w-3.5 h-3.5" />,
    },
    {
      id: 'slides',
      label: 'Slides',
      active: slidesState.enabled,
      icon: <Presentation className="w-3.5 h-3.5" />,
    },
    {
      id: 'agenda',
      label: 'Agenda',
      active: agenda.enabled,
      icon: <ListChecks className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Sub-Source Segmented Switcher */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
        {subTabs.map((t) => {
          const selected = activeSubTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveSubTab(t.id)}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                selected
                  ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                  : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.active && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#16A34A] shrink-0"
                  aria-label="Active on stage"
                />
              )}
            </button>
          );
        })}
      </div>

      {!canControlSources && (
        <p className="text-xs text-[#D97706] border border-[#D97706]/30 bg-[#D97706]/10 rounded-md px-3 py-2">
          Host has locked Production permissions for Remote Managers.
        </p>
      )}

      {/* 1. LOCAL VIDEO & B-ROLL PLAYER */}
      {activeSubTab === 'media' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#262B34]">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                Local Video & B-Roll
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                Play local MP4/WebM clips into scenes and broadcast mix.
              </p>
            </div>
            <button
              type="button"
              disabled={!canControlSources}
              onClick={() => onToggleCustomSource('media', !media.enabled)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer ${
                media.enabled
                  ? 'border-[#16A34A] bg-[#16A34A] text-white'
                  : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150]'
              }`}
            >
              {media.enabled ? 'On Stage' : 'Show in Scene'}
            </button>
          </div>

          {!isManagerMode ? (
            <label className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-md border border-dashed border-slate-300 dark:border-[#394150] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-[#E11D48] transition-colors cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Add Local Video Clips (MP4, WebM, MOV)</span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/ogg,video/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleAddVideoFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          ) : (
            <p className="text-xs text-slate-500 dark:text-[#8B95A5]">
              Video files load on Host. Playback, clip selection, and audio controls stay live here.
            </p>
          )}

          {/* Transport & Scrubber */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canControlSources || media.clips.length === 0}
                onClick={() =>
                  dispatchOrLocal(
                    { kind: 'media:control', op: media.playing ? 'pause' : 'play' },
                    () => useCustomSourcesStore.getState().setMediaPlaying(!media.playing)
                  )
                }
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                {media.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{media.playing ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                disabled={!canControlSources || media.clips.length === 0}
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
                title="Restart clip from 00:00"
                className="inline-flex items-center gap-1.5 py-2 px-3 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restart</span>
              </button>

              <button
                type="button"
                disabled={!canControlSources}
                onClick={() =>
                  dispatchOrLocal(
                    { kind: 'media:control', op: 'set_loop', value: !media.loop },
                    () => useCustomSourcesStore.getState().setMediaLoop(!media.loop)
                  )
                }
                title="Loop active clip"
                className={`inline-flex items-center gap-1 py-2 px-2.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                  media.loop
                    ? 'border-[#E11D48]/60 bg-[#E11D48]/10 text-[#E11D48]'
                    : 'border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5]'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>Loop</span>
              </button>
            </div>

            {/* Seek Scrubber */}
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={Math.max(1, Math.floor(media.durationSec || 0))}
                step={1}
                value={Math.min(
                  Math.max(0, Math.floor(media.currentTimeSec)),
                  Math.max(1, Math.floor(media.durationSec || 0))
                )}
                disabled={!canControlSources || media.durationSec <= 0}
                aria-label="Video playback position"
                onChange={(e) => {
                  const sec = Number(e.target.value);
                  dispatchOrLocal(
                    { kind: 'media:control', op: 'seek', timeSec: sec },
                    () => useCustomSourcesStore.getState().requestMediaSeek(sec)
                  );
                }}
                className="w-full accent-[#E11D48] disabled:opacity-40"
              />
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#8B95A5]">
                <span>{formatClock(media.currentTimeSec)}</span>
                <span>{formatClock(media.durationSec)}</span>
              </div>
            </div>

            {/* Volume & Audio Routing */}
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={!canControlSources}
                onClick={() =>
                  dispatchOrLocal(
                    { kind: 'media:control', op: 'set_mute', value: !media.muted },
                    () => useCustomSourcesStore.getState().setMediaMuted(!media.muted)
                  )
                }
                aria-label={media.muted ? 'Unmute video clip' : 'Mute video clip'}
                className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                  media.muted
                    ? 'border-[#E11D48]/60 bg-[#E11D48]/10 text-[#E11D48]'
                    : 'border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8]'
                }`}
              >
                {media.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={media.volume}
                disabled={!canControlSources}
                aria-label="Video clip volume"
                onChange={(e) => {
                  const vol = Number(e.target.value);
                  dispatchOrLocal(
                    { kind: 'media:control', op: 'set_volume', value: vol },
                    () => useCustomSourcesStore.getState().setMediaVolume(vol)
                  );
                }}
                className="flex-1 accent-[#E11D48]"
              />
              <span className="w-9 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#8B95A5]">
                {Math.round(media.volume * 100)}%
              </span>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-[#262B34]">
              <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
                <span>Mix Clip Audio to Program & Guests</span>
                <input
                  type="checkbox"
                  checked={media.mixAudioToBroadcast}
                  disabled={!canControlSources}
                  onChange={(e) =>
                    dispatchOrLocal(
                      { kind: 'media:control', op: 'set_broadcast_audio', value: e.target.checked },
                      () => useCustomSourcesStore.getState().setMediaMixToBroadcast(e.target.checked)
                    )
                  }
                  className="accent-[#E11D48] w-4 h-4"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
                <span>Auto-Play When Added to Stage</span>
                <input
                  type="checkbox"
                  checked={media.autoPlayOnStage}
                  disabled={!canControlSources}
                  onChange={(e) =>
                    dispatchOrLocal(
                      { kind: 'media:control', op: 'set_auto_play', value: e.target.checked },
                      () => useCustomSourcesStore.getState().setMediaAutoPlayOnStage(e.target.checked)
                    )
                  }
                  className="accent-[#E11D48] w-4 h-4"
                />
              </label>
            </div>
          </div>

          {/* Clip Queue */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#262B34] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-[#F2F4F8]">
                Clip Queue ({media.clips.length})
              </span>
            </div>
            {media.clips.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] py-4 text-center rounded-md border border-dashed border-slate-200 dark:border-[#262B34]">
                No video clips loaded yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#262B34] border-y border-slate-100 dark:border-[#262B34]">
                {media.clips.map((clip) => {
                  const selected = clip.id === media.activeClipId;
                  return (
                    <div
                      key={clip.id}
                      className={`py-2 flex items-center justify-between gap-2 ${
                        selected ? 'text-[#E11D48]' : 'text-slate-700 dark:text-[#CBD5E1]'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canControlSources}
                        onClick={() =>
                          dispatchOrLocal(
                            { kind: 'media:control', op: 'select_clip', clipId: clip.id },
                            () => useCustomSourcesStore.getState().selectMediaClip(clip.id)
                          )
                        }
                        className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className={`text-xs truncate ${selected ? 'font-semibold' : 'font-medium'}`}>
                          {clip.name}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#8B95A5] shrink-0">
                          {clip.durationSec > 0 ? formatClock(clip.durationSec) : '--:--'}
                        </span>
                      </button>
                      {!isManagerMode && (
                        <button
                          type="button"
                          onClick={() => useCustomSourcesStore.getState().removeMediaClip(clip.id)}
                          aria-label={`Remove ${clip.name}`}
                          className="p-1 text-slate-400 hover:text-[#E11D48] transition-colors shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. IMAGE & PDF SLIDE DECK SOURCE */}
      {activeSubTab === 'slides' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#262B34]">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                Slide Deck & Images
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                Present local PNG/JPG images or multi-page PDFs offline.
              </p>
            </div>
            <button
              type="button"
              disabled={!canControlSources}
              onClick={() => onToggleCustomSource('slides', !slidesState.enabled)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer ${
                slidesState.enabled
                  ? 'border-[#16A34A] bg-[#16A34A] text-white'
                  : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150]'
              }`}
            >
              {slidesState.enabled ? 'On Stage' : 'Show in Scene'}
            </button>
          </div>

          {!isManagerMode ? (
            <div className="space-y-2">
              <label className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-md border border-dashed border-slate-300 dark:border-[#394150] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-[#E11D48] transition-colors cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{slidesImporting ? slidesImportProgress || 'Importing...' : 'Import Images or PDF Deck'}</span>
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  multiple
                  disabled={slidesImporting}
                  className="hidden"
                  onChange={(e) => {
                    void handleImportSlides(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-[#8B95A5]">
              Slide decks import on Host. Advance, jump, and fit controls stay live here.
            </p>
          )}

          {/* Deck Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canControlSources || slidesState.slides.length === 0 || slidesState.activeIndex <= 0}
              onClick={() =>
                dispatchOrLocal(
                  { kind: 'slides:control', op: 'prev' },
                  () => useCustomSourcesStore.getState().stepSlide(-1)
                )
              }
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 px-3 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>

            <div className="px-3 py-2 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-[#F2F4F8] border border-slate-200 dark:border-[#262B34] rounded-md bg-slate-50 dark:bg-[#0E1013] whitespace-nowrap">
              {slidesState.slides.length > 0
                ? `${slidesState.activeIndex + 1} / ${slidesState.slides.length}`
                : '0 / 0'}
            </div>

            <button
              type="button"
              disabled={
                !canControlSources ||
                slidesState.slides.length === 0 ||
                slidesState.activeIndex >= slidesState.slides.length - 1
              }
              onClick={() =>
                dispatchOrLocal(
                  { kind: 'slides:control', op: 'next' },
                  () => useCustomSourcesStore.getState().stepSlide(1)
                )
              }
              className="flex-1 inline-flex items-center justify-center gap-1 py-2 px-3 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Display Options */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
              {(['contain', 'cover'] as SlideFitMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={!canControlSources}
                  onClick={() =>
                    dispatchOrLocal(
                      { kind: 'slides:control', op: 'set_fit', fitMode: mode },
                      () => useCustomSourcesStore.getState().setSlideFitMode(mode)
                    )
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    slidesState.fitMode === mode
                      ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8]'
                      : 'text-slate-500 dark:text-[#8B95A5]'
                  }`}
                >
                  {mode === 'contain' ? (
                    <Minimize2 className="w-3 h-3" />
                  ) : (
                    <Maximize2 className="w-3 h-3" />
                  )}
                  <span>{mode === 'contain' ? 'Fit' : 'Fill'}</span>
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={slidesState.showSlideNumber}
                disabled={!canControlSources}
                onChange={(e) =>
                  dispatchOrLocal(
                    { kind: 'slides:control', op: 'set_show_number', showNumber: e.target.checked },
                    () => useCustomSourcesStore.getState().setShowSlideNumber(e.target.checked)
                  )
                }
                className="accent-[#E11D48] w-3.5 h-3.5"
              />
              <span>Counter</span>
            </label>

            {!isManagerMode && localSlides.length > 0 && (
              <button
                type="button"
                onClick={() => useCustomSourcesStore.getState().clearSlides()}
                className="text-xs text-slate-500 hover:text-[#E11D48] transition-colors whitespace-nowrap cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {/* Slide Thumbnails (Host) or Clickable Index List (Manager) */}
          {slidesState.slides.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-[#8B95A5] py-5 text-center rounded-md border border-dashed border-slate-200 dark:border-[#262B34]">
              Import PNG/JPG slides or a PDF presentation to start.
            </p>
          ) : !isManagerMode ? (
            <div className="grid grid-cols-2 gap-2">
              {localSlides.map((slide, idx) => {
                const isActive = idx === slidesState.activeIndex;
                return (
                  <div
                    key={slide.id}
                    className={`rounded-md border overflow-hidden transition-colors ${
                      isActive
                        ? 'border-[#E11D48]'
                        : 'border-slate-200 dark:border-[#262B34]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => useCustomSourcesStore.getState().setActiveSlideIndex(idx)}
                      className="block w-full aspect-video bg-[#0B0D11] overflow-hidden cursor-pointer"
                    >
                      <img
                        src={slide.previewUrl}
                        alt={slide.title}
                        className="w-full h-full object-contain"
                      />
                    </button>
                    <div className="px-2 py-1.5 flex items-center justify-between gap-1 bg-slate-50 dark:bg-[#191D24]">
                      <span className="font-mono text-[10px] tabular-nums text-slate-600 dark:text-[#A0AAB8] truncate">
                        {idx + 1}. {slide.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => useCustomSourcesStore.getState().removeSlide(slide.id)}
                        aria-label={`Remove slide ${idx + 1}`}
                        className="p-0.5 text-slate-400 hover:text-[#E11D48] shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#262B34] border-y border-slate-100 dark:border-[#262B34]">
              {slidesState.slides.map((slide, idx) => {
                const isActive = idx === slidesState.activeIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    disabled={!canControlSources}
                    onClick={() =>
                      onDispatchDirectorAction?.({
                        kind: 'slides:control',
                        op: 'goto',
                        index: idx,
                      })
                    }
                    className={`w-full py-2 flex items-center justify-between gap-2 text-left text-xs cursor-pointer ${
                      isActive
                        ? 'text-[#E11D48] font-semibold'
                        : 'text-slate-700 dark:text-[#CBD5E1] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="truncate">
                      <span className="font-mono tabular-nums mr-1.5">{idx + 1}.</span>
                      {slide.title}
                    </span>
                    <span className="font-mono text-[10px] uppercase text-slate-400 shrink-0">
                      {slide.sourceType}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. LIVE AGENDA & BROADCAST TIMER */}
      {activeSubTab === 'agenda' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#262B34]">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                Agenda & Broadcast Timer
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                Live Run-of-Show checklist paired with countdown or clock.
              </p>
            </div>
            <button
              type="button"
              disabled={!canControlSources}
              onClick={() => onToggleCustomSource('agenda', !agenda.enabled)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer ${
                agenda.enabled
                  ? 'border-[#16A34A] bg-[#16A34A] text-white'
                  : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150]'
              }`}
            >
              {agenda.enabled ? 'On Stage' : 'Show in Scene'}
            </button>
          </div>

          {/* Board Title & Visibility */}
          <div className="space-y-2.5">
            <input
              type="text"
              value={titleDraft}
              disabled={!canControlSources}
              onChange={(e) => {
                setTitleDraft(e.target.value);
                if (!isManagerMode) {
                  useCustomSourcesStore.getState().setAgendaTitle(e.target.value);
                }
              }}
              onBlur={handleCommitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCommitTitle();
              }}
              placeholder="Board headline (e.g. Live Show Agenda)"
              className="w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
            />
            <div className="flex items-center gap-4 text-xs text-slate-700 dark:text-[#CBD5E1]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agenda.showTimer}
                  disabled={!canControlSources}
                  onChange={(e) =>
                    dispatchOrLocal(
                      { kind: 'agenda:set_config', showTimer: e.target.checked },
                      () => useCustomSourcesStore.getState().setShowBroadcastTimer(e.target.checked)
                    )
                  }
                  className="accent-[#E11D48] w-3.5 h-3.5"
                />
                <span>Show Timer</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agenda.showAgenda}
                  disabled={!canControlSources}
                  onChange={(e) =>
                    dispatchOrLocal(
                      { kind: 'agenda:set_config', showAgenda: e.target.checked },
                      () => useCustomSourcesStore.getState().setShowAgendaList(e.target.checked)
                    )
                  }
                  className="accent-[#E11D48] w-3.5 h-3.5"
                />
                <span>Show Agenda</span>
              </label>
            </div>
          </div>

          {/* Broadcast Timer Section */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#262B34] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-[#F2F4F8]">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                <span>Broadcast Timer</span>
              </span>
              <span className={`font-mono text-lg font-bold tabular-nums ${timerUrgencyClass}`}>
                {timerDisplay}
              </span>
            </div>

            {/* Timer Mode Selector */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
              {(['countdown', 'stopwatch', 'clock'] as BroadcastTimerMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={!canControlSources}
                  onClick={() =>
                    dispatchOrLocal(
                      { kind: 'timer:control', op: 'set_mode', mode },
                      () => useCustomSourcesStore.getState().setTimerMode(mode)
                    )
                  }
                  className={`py-1.5 text-[11px] font-medium rounded capitalize transition-colors whitespace-nowrap cursor-pointer ${
                    agenda.timerMode === mode
                      ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8]'
                      : 'text-slate-500 dark:text-[#8B95A5]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            {agenda.timerMode !== 'clock' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canControlSources}
                  onClick={() =>
                    dispatchOrLocal(
                      { kind: 'timer:control', op: agenda.timerRunning ? 'pause' : 'start' },
                      () => useCustomSourcesStore.getState().setTimerRunning(!agenda.timerRunning)
                    )
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  {agenda.timerRunning ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>{agenda.timerRunning ? 'Pause' : 'Start'}</span>
                </button>
                <button
                  type="button"
                  disabled={!canControlSources}
                  onClick={() =>
                    dispatchOrLocal(
                      { kind: 'timer:control', op: 'reset' },
                      () => useCustomSourcesStore.getState().resetTimer()
                    )
                  }
                  className="inline-flex items-center gap-1.5 py-2 px-3 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            )}

            {agenda.timerMode === 'countdown' && (
              <div className="flex items-center gap-1.5">
                {TIMER_PRESETS_SEC.map((p) => (
                  <button
                    key={p.sec}
                    type="button"
                    disabled={!canControlSources}
                    onClick={() =>
                      dispatchOrLocal(
                        { kind: 'timer:control', op: 'set_duration', durationSec: p.sec },
                        () => useCustomSourcesStore.getState().setTimerDurationSec(p.sec)
                      )
                    }
                    className={`px-2 py-1.5 font-mono text-[11px] rounded border transition-colors whitespace-nowrap cursor-pointer ${
                      agenda.timerDurationSec === p.sec
                        ? 'border-[#E11D48] text-[#E11D48] bg-[#E11D48]/10'
                        : 'border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
                <form onSubmit={handleApplyCustomMinutes} className="flex-1 flex gap-1 min-w-0">
                  <input
                    type="number"
                    min={0.5}
                    max={120}
                    step={0.5}
                    value={customMinutes}
                    disabled={!canControlSources}
                    onChange={(e) => setCustomMinutes(e.target.value)}
                    placeholder="Min"
                    className="w-full min-w-0 px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                  />
                  <button
                    type="submit"
                    disabled={!canControlSources || !customMinutes}
                    className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    Set
                  </button>
                </form>
              </div>
            )}
          </div>

          {/* Run-of-Show Agenda Checklist */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#262B34] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-[#F2F4F8]">
                Run-of-Show Topics ({agenda.items.length})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canControlSources || agenda.items.length === 0}
                  onClick={() =>
                    dispatchOrLocal(
                      { kind: 'agenda:step_topic', op: 'prev' },
                      () => useCustomSourcesStore.getState().stepAgendaTopic(-1)
                    )
                  }
                  className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <ChevronLeft className="w-3 h-3" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={!canControlSources || agenda.items.length === 0}
                  onClick={() =>
                    dispatchOrLocal(
                      { kind: 'agenda:step_topic', op: 'next' },
                      () => useCustomSourcesStore.getState().stepAgendaTopic(1)
                    )
                  }
                  className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-medium rounded bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            <form onSubmit={handleAddAgendaTopic} className="flex gap-1.5">
              <input
                type="text"
                value={newTopicText}
                disabled={!canControlSources}
                onChange={(e) => setNewTopicText(e.target.value)}
                placeholder="Add agenda talking point..."
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
              />
              <button
                type="submit"
                disabled={!canControlSources || !newTopicText.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>

            {agenda.items.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] py-4 text-center rounded-md border border-dashed border-slate-200 dark:border-[#262B34]">
                No agenda topics added yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#262B34] border-y border-slate-100 dark:border-[#262B34]">
                {agenda.items.map((item, idx) => {
                  const isActive = item.status === 'active';
                  const isDone = item.status === 'done';
                  return (
                    <div key={item.id} className="py-2 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!canControlSources}
                        onClick={() =>
                          dispatchOrLocal(
                            { kind: 'agenda:step_topic', op: 'toggle_done', itemId: item.id },
                            () => useCustomSourcesStore.getState().toggleAgendaItemDone(item.id)
                          )
                        }
                        title={isDone ? 'Mark upcoming' : 'Mark completed'}
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          isDone
                            ? 'bg-[#16A34A] text-white'
                            : isActive
                              ? 'bg-[#E11D48] text-white'
                              : 'border border-slate-300 dark:border-[#394150] text-slate-500 dark:text-[#8B95A5]'
                        }`}
                      >
                        {isDone ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <span className="font-mono text-[10px]">{idx + 1}</span>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={!canControlSources}
                        onClick={() =>
                          dispatchOrLocal(
                            { kind: 'agenda:step_topic', op: 'set_active', itemId: item.id },
                            () => useCustomSourcesStore.getState().setActiveAgendaItem(item.id)
                          )
                        }
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <span
                          className={`text-xs block truncate ${
                            isActive
                              ? 'font-semibold text-slate-900 dark:text-[#F2F4F8]'
                              : isDone
                                ? 'line-through text-slate-400 dark:text-[#6E7787]'
                                : 'text-slate-700 dark:text-[#CBD5E1]'
                          }`}
                        >
                          {item.text}
                        </span>
                      </button>

                      {isActive && (
                        <span className="font-mono text-[10px] font-semibold text-[#E11D48] shrink-0">
                          ON AIR
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={!canControlSources}
                        onClick={() =>
                          dispatchOrLocal(
                            { kind: 'agenda:step_topic', op: 'remove', itemId: item.id },
                            () => useCustomSourcesStore.getState().removeAgendaItem(item.id)
                          )
                        }
                        aria-label={`Remove topic ${item.text}`}
                        className="p-1 text-slate-400 hover:text-[#E11D48] shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
