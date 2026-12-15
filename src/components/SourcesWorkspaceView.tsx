import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Image as ImageIcon,
  ListChecks,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  Plus,
  Presentation,
  Radio,
  Repeat,
  RotateCcw,
  Trash2,
  Tv,
  Type,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BroadcastScene,
  BroadcastTimerMode,
  ChatMessage,
  CustomSourceKind,
  DirectorActionPayload,
  DirectorStateSnapshot,
  MediaClipItem,
  SlideFitMode,
  StreamChatMessage,
  StreamChatPlatform,
} from '../core/types';
import { importSlideFiles } from '../engine/slideDeckCanvasSource';
import { useBroadcastStore } from '../stores/useBroadcastStore';
import { useCustomSourcesStore } from '../stores/useCustomSourcesStore';
import { useStreamChatStore } from '../stores/useStreamChatStore';
import { OverlaysPanel } from './OverlaysPanel';
import { UnifiedLiveChatPanel } from './UnifiedLiveChatPanel';

export type SourcesCategory =
  | 'videos'
  | 'slides'
  | 'slates'
  | 'agenda'
  | 'banners'
  | 'chat';

interface SourcesWorkspaceViewProps {
  isManagerMode?: boolean;
  canControlSources: boolean;
  canManageStreamChat: boolean;
  roomTitle: string;
  initialCategory?: SourcesCategory;
  mediaSourceStream: MediaStream | null;
  slideDeckStream: MediaStream | null;
  agendaBoardStream: MediaStream | null;
  chatSceneStream: MediaStream | null;
  remoteDirectorSnapshot?: DirectorStateSnapshot | null;
  chatMessages: ChatMessage[];
  onSendStudioChat: (text: string) => void;
  onConnectStreamChat: (platform: StreamChatPlatform, target: string) => void;
  onDisconnectStreamChat: (platform: StreamChatPlatform) => void;
  onPinChatMessage: (message: StreamChatMessage | null) => void;
  onToggleChatSceneSource: (enabled: boolean) => void;
  onToggleCustomSource: (kind: CustomSourceKind, enabled: boolean) => void;
  onDispatchDirectorAction?: (action: DirectorActionPayload) => void;
  onOpenStudio: () => void;
  onNotify?: (msg: string) => void;
}

const SLATE_COLOR_PRESETS = [
  { label: 'Obsidian', hex: '#0F131A' },
  { label: 'Charcoal', hex: '#18181B' },
  { label: 'Midnight', hex: '#172554' },
  { label: 'Forest', hex: '#14532D' },
  { label: 'Plum', hex: '#3B0764' },
  { label: 'Crimson', hex: '#450A0A' },
];

const TIMER_PRESETS_SEC = [
  { label: '1m', sec: 60 },
  { label: '5m', sec: 300 },
  { label: '10m', sec: 600 },
  { label: '15m', sec: 900 },
];

const SLATE_COUNTDOWN_PRESETS = [
  { label: '1m', sec: 60 },
  { label: '3m', sec: 180 },
  { label: '5m', sec: 300 },
  { label: '10m', sec: 600 },
];

function formatClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}

const LiveStreamPreview: React.FC<{
  stream: MediaStream | null;
  label: string;
}> = ({ stream, label }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (stream) {
      el.srcObject = stream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      muted
      playsInline
      aria-label={label}
      className="w-full h-full object-contain bg-[#090B0E]"
    />
  );
};

export const SourcesWorkspaceView: React.FC<SourcesWorkspaceViewProps> = ({
  isManagerMode = false,
  canControlSources,
  canManageStreamChat,
  roomTitle,
  initialCategory = 'videos',
  mediaSourceStream,
  slideDeckStream,
  agendaBoardStream,
  chatSceneStream,
  remoteDirectorSnapshot,
  chatMessages,
  onSendStudioChat,
  onConnectStreamChat,
  onDisconnectStreamChat,
  onPinChatMessage,
  onToggleChatSceneSource,
  onToggleCustomSource,
  onDispatchDirectorAction,
  onOpenStudio,
  onNotify,
}) => {
  const [category, setCategory] = useState<SourcesCategory>(initialCategory);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  // Custom sources store (Host local)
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

  // Broadcast store (Slates + Overlays)
  const localScenes = useBroadcastStore((s) => s.scenes);
  const localActiveSceneId = useBroadcastStore((s) => s.activeSceneId);
  const localLowerThirds = useBroadcastStore((s) => s.lowerThirds);
  const localActiveLowerThirdId = useBroadcastStore((s) => s.activeLowerThirdId);
  const localTickerEnabled = useBroadcastStore((s) => s.tickerEnabled);
  const localTickerText = useBroadcastStore((s) => s.tickerText);
  const localShowBugEnabled = useBroadcastStore((s) => s.showBugEnabled);

  // Stream chat store
  const localChatSceneEnabled = useStreamChatStore((s) => s.chatSceneSourceEnabled);

  // Resolve Host vs Remote Manager state
  const remoteCustom = remoteDirectorSnapshot?.customSources;

  const media =
    isManagerMode && remoteCustom
      ? remoteCustom.media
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

  const slidesState =
    isManagerMode && remoteCustom
      ? remoteCustom.slides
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

  const agenda =
    isManagerMode && remoteCustom
      ? remoteCustom.agenda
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

  const scenes = isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.scenes : localScenes;
  const activeSceneId =
    isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.activeSceneId : localActiveSceneId;
  const lowerThirds =
    isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.lowerThirds : localLowerThirds;
  const activeLowerThirdId =
    isManagerMode && remoteDirectorSnapshot
      ? remoteDirectorSnapshot.activeLowerThirdId
      : localActiveLowerThirdId;
  const tickerEnabled =
    isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.tickerEnabled : localTickerEnabled;
  const tickerText =
    isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.tickerText : localTickerText;
  const showBugEnabled =
    isManagerMode && remoteDirectorSnapshot ? remoteDirectorSnapshot.showBugEnabled : localShowBugEnabled;
  const chatSceneEnabled =
    isManagerMode && remoteDirectorSnapshot
      ? Boolean(remoteDirectorSnapshot.chatSceneSourceEnabled)
      : localChatSceneEnabled;

  // Slate editor selection
  const slateScenes = useMemo(() => scenes.filter((s) => s.isSlate), [scenes]);
  const [selectedSlateId, setSelectedSlateId] = useState<string>('');
  const [slateImgError, setSlateImgError] = useState<string | null>(null);

  const selectedSlate: BroadcastScene | undefined = useMemo(() => {
    const found = slateScenes.find((s) => s.id === selectedSlateId);
    if (found) return found;
    const activeSlate = slateScenes.find((s) => s.id === activeSceneId);
    return activeSlate || slateScenes[0];
  }, [slateScenes, selectedSlateId, activeSceneId]);

  useEffect(() => {
    if (selectedSlate && selectedSlate.id !== selectedSlateId) {
      setSelectedSlateId(selectedSlate.id);
    }
  }, [selectedSlate, selectedSlateId]);

  useEffect(() => {
    setSlateImgError(null);
  }, [selectedSlate?.slateBackgroundImageUrl, selectedSlate?.id]);

  // Agenda drafts & preview clock
  const [titleDraft, setTitleDraft] = useState(agenda.title);
  const [newTopicText, setNewTopicText] = useState('');
  const [customMinutes, setCustomMinutes] = useState('');
  const [liveClockStr, setLiveClockStr] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  useEffect(() => {
    setTitleDraft(agenda.title);
  }, [agenda.title]);

  useEffect(() => {
    if (category !== 'agenda' || agenda.timerMode !== 'clock') return;
    const tick = () =>
      setLiveClockStr(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [category, agenda.timerMode]);

  const dispatchOrLocal = (action: DirectorActionPayload, localRun: () => void) => {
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
      onNotify?.(err instanceof Error ? err.message : 'Could not import slide files.');
    } finally {
      useCustomSourcesStore.getState().setSlidesImporting(false, null);
    }
  };

  // Host-only slate background image upload
  const handleUploadSlateBg = (files: FileList | null) => {
    if (!files || files.length === 0 || !selectedSlate || isManagerMode) return;
    const file = files[0];
    const objectUrl = URL.createObjectURL(file);
    useBroadcastStore.getState().updateSlateConfig(selectedSlate.id, {
      slateBackgroundImageUrl: objectUrl,
      slateBackgroundImageName: file.name.slice(0, 48),
    });
    setSlateImgError(null);
    onNotify?.(`Background image set for ${selectedSlate.name}.`);
  };

  const handleSlatePatch = (
    patch: Partial<
      Pick<
        BroadcastScene,
        'slateTitle' | 'slateSubtitle' | 'countdownSec' | 'slateBackgroundColor'
      >
    >
  ) => {
    if (!selectedSlate || !canControlSources) return;
    dispatchOrLocal(
      { kind: 'scene:update_slate', sceneId: selectedSlate.id, patch },
      () => useBroadcastStore.getState().updateSlateConfig(selectedSlate.id, patch)
    );
  };

  const handleAddSlate = () => {
    if (!canControlSources || isManagerMode) return;
    useBroadcastStore
      .getState()
      .addSlateScene('brb', 'Custom Waiting Screen', 'We will be right back');
    const updated = useBroadcastStore.getState().scenes;
    const lastSlate = [...updated].reverse().find((s) => s.isSlate);
    if (lastSlate) setSelectedSlateId(lastSlate.id);
    onNotify?.('Added new waiting screen.');
  };

  const handleDeleteSlate = (sceneId: string) => {
    if (!canControlSources || slateScenes.length <= 1) return;
    dispatchOrLocal(
      { kind: 'scene:delete', sceneId },
      () => useBroadcastStore.getState().deleteScene(sceneId)
    );
  };

  const handleSwitchLiveToSlate = (sceneId: string) => {
    if (!canControlSources) return;
    dispatchOrLocal(
      { kind: 'scene:switch', sceneId },
      () => useBroadcastStore.getState().setActiveScene(sceneId)
    );
    onNotify?.('Waiting screen is now live on stage.');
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

  const activeSlateLive = scenes.some((s) => s.isSlate && s.id === activeSceneId);
  const activeLowerThird = lowerThirds.find((lt) => lt.id === activeLowerThirdId) || null;
  const activeLocalSlide = !isManagerMode ? localSlides[slidesState.activeIndex] || null : null;

  const timerDisplay =
    agenda.timerMode === 'countdown'
      ? formatClock(agenda.timerRemainingSec)
      : agenda.timerMode === 'stopwatch'
        ? formatClock(agenda.timerElapsedSec)
        : liveClockStr;

  const categories: Array<{
    id: SourcesCategory;
    label: string;
    subtitle: string;
    active: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: 'videos',
      label: 'Videos & B-Roll',
      subtitle: 'Intros, clips, and B-roll',
      active: media.enabled,
      icon: <Film className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'slides',
      label: 'Slides & PDFs',
      subtitle: 'Presentations and decks',
      active: slidesState.enabled,
      icon: <Presentation className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'slates',
      label: 'Waiting Screens',
      subtitle: 'Starting Soon, BRB, Ending',
      active: activeSlateLive,
      icon: <Tv className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'agenda',
      label: 'Agenda & Timer',
      subtitle: 'Topics and countdown',
      active: agenda.enabled,
      icon: <ListChecks className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'banners',
      label: 'Banners & Ticker',
      subtitle: 'Name tags and news bar',
      active: Boolean(activeLowerThirdId || tickerEnabled),
      icon: <Type className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'chat',
      label: 'Live Chat',
      subtitle: 'Twitch & YouTube on screen',
      active: chatSceneEnabled,
      icon: <MessageSquare className="w-4 h-4 shrink-0" />,
    },
  ];

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-52px)] md:h-screen overflow-hidden bg-slate-50 dark:bg-[#0E1013]">
      {/* Left Category Rail */}
      <aside className="w-full lg:w-[244px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#13161B] p-4 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="px-1">
            <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
              Sources
            </h1>
            <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5 leading-relaxed">
              Prepare clips, slides, waiting screens, and overlays for your show.
            </p>
          </div>

          <nav
            aria-label="Broadcast source categories"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1"
          >
            {categories.map((item) => {
              const selected = category === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCategory(item.id)}
                  className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-slate-900 dark:bg-[#222731] text-white dark:text-[#F2F4F8]'
                      : 'text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1B1F27]'
                  }`}
                >
                  <span
                    className={`mt-0.5 ${
                      selected ? 'text-[#E11D48]' : 'text-slate-500 dark:text-[#8B95A5]'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{item.label}</span>
                      {item.active && (
                        <span
                          className="w-2 h-2 rounded-full bg-[#16A34A] shrink-0"
                          title="Active on stage"
                        />
                      )}
                    </div>
                    <p
                      className={`text-[11px] truncate mt-0.5 ${
                        selected ? 'text-slate-300 dark:text-[#9AA4B4]' : 'text-slate-500 dark:text-[#8B95A5]'
                      }`}
                    >
                      {item.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={onOpenStudio}
          className="hidden lg:inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#191D24] text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] hover:border-[#E11D48] transition-colors whitespace-nowrap cursor-pointer"
        >
          <span>Back to Studio</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </aside>

      {/* Main Prep Canvas */}
      <div className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-5 md:p-7 space-y-6">
          {!canControlSources && (
            <div className="px-4 py-2.5 rounded-lg border border-[#D97706]/40 bg-[#D97706]/10 text-xs text-amber-900 dark:text-amber-200">
              Host has locked production controls for Remote Managers.
            </div>
          )}

          {/* 1. VIDEOS & B-ROLL */}
          {category === 'videos' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
                    Videos &amp; B-Roll
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                    Load local MP4, WebM, or MOV files to play on stage with optional broadcast audio mix.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canControlSources}
                    onClick={() => onToggleCustomSource('media', !media.enabled)}
                    className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-45 cursor-pointer ${
                      media.enabled
                        ? 'border-[#16A34A] bg-[#16A34A] text-white'
                        : 'border-[#E11D48] bg-[#E11D48] hover:bg-[#BE123C] text-white'
                    }`}
                  >
                    {media.enabled ? 'On Stage' : 'Show on Stage'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] whitespace-nowrap cursor-pointer"
                  >
                    <span>Open Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Live 16:9 Preview */}
              <div className="aspect-video w-full rounded-xl overflow-hidden border border-slate-200 dark:border-[#262B34] bg-[#0B0D11] relative">
                {mediaSourceStream && media.clips.length > 0 ? (
                  <LiveStreamPreview stream={mediaSourceStream} label="Video source preview" />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-3">
                    <div className="w-11 h-11 rounded-lg border border-white/10 bg-white/5 flex items-center justify-center text-[#94A3B8]">
                      <Film className="w-5 h-5" />
                    </div>
                    <div className="space-y-1 max-w-sm">
                      <p className="text-sm font-semibold text-[#F2F4F8]">
                        {media.clips.length === 0
                          ? 'No video clips loaded yet'
                          : 'Clip ready to play on stage'}
                      </p>
                      <p className="text-xs text-[#8B95A5]">
                        {isManagerMode
                          ? 'Video files load on Host. Playback and clip selection stay live here.'
                          : 'Add local video clips from your computer. Everything stays private and local.'}
                      </p>
                    </div>
                    {!isManagerMode && (
                      <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Add Local Video Clips</span>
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
                    )}
                  </div>
                )}
              </div>

              {/* Controls & Queue */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                <div className="xl:col-span-7 p-5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                      Playback &amp; Audio
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-[#8B95A5]">
                      {formatClock(media.currentTimeSec)} / {formatClock(media.durationSec)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!canControlSources || media.clips.length === 0}
                      onClick={() =>
                        dispatchOrLocal(
                          { kind: 'media:control', op: media.playing ? 'pause' : 'play' },
                          () => useCustomSourcesStore.getState().setMediaPlaying(!media.playing)
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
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
                      className="inline-flex items-center gap-1.5 py-2.5 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] disabled:opacity-40 whitespace-nowrap cursor-pointer"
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
                      className={`inline-flex items-center gap-1.5 py-2.5 px-3.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                        media.loop
                          ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                          : 'border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5]'
                      }`}
                    >
                      <Repeat className="w-3.5 h-3.5" />
                      <span>Loop</span>
                    </button>
                  </div>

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

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={!canControlSources}
                      onClick={() =>
                        dispatchOrLocal(
                          { kind: 'media:control', op: 'set_mute', value: !media.muted },
                          () => useCustomSourcesStore.getState().setMediaMuted(!media.muted)
                        )
                      }
                      aria-label={media.muted ? 'Unmute video' : 'Mute video'}
                      className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                        media.muted
                          ? 'border-[#E11D48]/60 bg-[#E11D48]/10 text-[#E11D48]'
                          : 'border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8]'
                      }`}
                    >
                      {media.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={media.volume}
                      disabled={!canControlSources}
                      aria-label="Video volume"
                      onChange={(e) => {
                        const vol = Number(e.target.value);
                        dispatchOrLocal(
                          { kind: 'media:control', op: 'set_volume', value: vol },
                          () => useCustomSourcesStore.getState().setMediaVolume(vol)
                        );
                      }}
                      className="flex-1 accent-[#E11D48]"
                    />
                    <span className="w-10 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-[#8B95A5]">
                      {Math.round(media.volume * 100)}%
                    </span>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-[#262B34] space-y-2.5">
                    <label className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
                      <span>Send clip audio to stream and guests</span>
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
                      <span>Auto-play when switched onto stage</span>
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

                <div className="xl:col-span-5 p-5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                      Clip Queue ({media.clips.length})
                    </h3>
                    {!isManagerMode && (
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-[#E11D48] whitespace-nowrap cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Add Clips</span>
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
                    )}
                  </div>

                  {media.clips.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-[#8B95A5] py-8 text-center rounded-lg border border-dashed border-slate-200 dark:border-[#262B34]">
                      No clips added yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#262B34] border-y border-slate-100 dark:border-[#262B34] max-h-72 overflow-y-auto">
                      {media.clips.map((clip) => {
                        const selected = clip.id === media.activeClipId;
                        return (
                          <div
                            key={clip.id}
                            className={`py-2.5 flex items-center justify-between gap-2 ${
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
            </div>
          )}

          {/* 2. SLIDES & PDFs */}
          {category === 'slides' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
                    Slides &amp; PDFs
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                    Import images or multi-page PDF decks offline and advance them smoothly while live.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canControlSources}
                    onClick={() => onToggleCustomSource('slides', !slidesState.enabled)}
                    className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-45 cursor-pointer ${
                      slidesState.enabled
                        ? 'border-[#16A34A] bg-[#16A34A] text-white'
                        : 'border-[#E11D48] bg-[#E11D48] hover:bg-[#BE123C] text-white'
                    }`}
                  >
                    {slidesState.enabled ? 'On Stage' : 'Show on Stage'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] whitespace-nowrap cursor-pointer"
                  >
                    <span>Open Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Active Slide 16:9 Preview */}
              <div className="aspect-video w-full rounded-xl overflow-hidden border border-slate-200 dark:border-[#262B34] bg-[#0B0D11] relative">
                {slidesState.enabled && slideDeckStream ? (
                  <LiveStreamPreview stream={slideDeckStream} label="Active slide preview" />
                ) : activeLocalSlide ? (
                  <div className="relative w-full h-full flex items-center justify-center bg-[#090B0E]">
                    <img
                      src={activeLocalSlide.previewUrl}
                      alt={activeLocalSlide.title}
                      className={`w-full h-full ${
                        slidesState.fitMode === 'cover' ? 'object-cover' : 'object-contain'
                      }`}
                    />
                    {slidesState.showSlideNumber && (
                      <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-black/75 border border-white/15 font-mono text-xs tabular-nums text-[#F2F4F8]">
                        {slidesState.activeIndex + 1} / {slidesState.slides.length}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-3">
                    <div className="w-11 h-11 rounded-lg border border-white/10 bg-white/5 flex items-center justify-center text-[#94A3B8]">
                      <Presentation className="w-5 h-5" />
                    </div>
                    <div className="space-y-1 max-w-sm">
                      <p className="text-sm font-semibold text-[#F2F4F8]">
                        {slidesState.slides.length === 0
                          ? 'No slides imported yet'
                          : `Slide ${slidesState.activeIndex + 1} of ${slidesState.slides.length} ready`}
                      </p>
                      <p className="text-xs text-[#8B95A5]">
                        {isManagerMode
                          ? 'Slide decks import on Host. Advance, jump, and fit controls stay live here.'
                          : 'Import PNG, JPG, WebP images, or a PDF presentation deck.'}
                      </p>
                    </div>
                    {!isManagerMode && (
                      <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {slidesImporting
                            ? slidesImportProgress || 'Importing...'
                            : 'Import Images or PDF'}
                        </span>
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
                    )}
                  </div>
                )}
              </div>

              {/* Deck Toolbar */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      !canControlSources || slidesState.slides.length === 0 || slidesState.activeIndex <= 0
                    }
                    onClick={() =>
                      dispatchOrLocal(
                        { kind: 'slides:control', op: 'prev' },
                        () => useCustomSourcesStore.getState().stepSlide(-1)
                      )
                    }
                    className="inline-flex items-center gap-1 py-2 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#262B34] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>

                  <span className="px-3 py-2 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-[#F2F4F8] border border-slate-200 dark:border-[#262B34] rounded-lg bg-slate-50 dark:bg-[#0E1013] whitespace-nowrap">
                    {slidesState.slides.length > 0
                      ? `${slidesState.activeIndex + 1} / ${slidesState.slides.length}`
                      : '0 / 0'}
                  </span>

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
                    className="inline-flex items-center gap-1 py-2 px-3.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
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
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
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
                          {
                            kind: 'slides:control',
                            op: 'set_show_number',
                            showNumber: e.target.checked,
                          },
                          () => useCustomSourcesStore.getState().setShowSlideNumber(e.target.checked)
                        )
                      }
                      className="accent-[#E11D48] w-3.5 h-3.5"
                    />
                    <span>Show Counter</span>
                  </label>

                  {!isManagerMode && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-[#E11D48] whitespace-nowrap cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{slidesImporting ? slidesImportProgress || 'Importing...' : 'Add Slides'}</span>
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
                  )}

                  {!isManagerMode && localSlides.length > 0 && (
                    <button
                      type="button"
                      onClick={() => useCustomSourcesStore.getState().clearSlides()}
                      className="text-xs text-slate-500 hover:text-[#E11D48] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Clear Deck
                    </button>
                  )}
                </div>
              </div>

              {/* Thumbnail Grid (Host) / Slide List (Manager) */}
              {slidesState.slides.length > 0 &&
                (!isManagerMode ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                    {localSlides.map((slide, idx) => {
                      const isActive = idx === slidesState.activeIndex;
                      return (
                        <div
                          key={slide.id}
                          className={`rounded-lg border overflow-hidden transition-colors bg-white dark:bg-[#16191E] ${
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
                          <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-[#CBD5E1] truncate">
                              {idx + 1}. {slide.title}
                            </span>
                            <button
                              type="button"
                              onClick={() => useCustomSourcesStore.getState().removeSlide(slide.id)}
                              aria-label={`Remove slide ${idx + 1}`}
                              className="p-0.5 text-slate-400 hover:text-[#E11D48] shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] divide-y divide-slate-100 dark:divide-[#262B34]">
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
                          className={`w-full py-2.5 flex items-center justify-between gap-2 text-left text-xs cursor-pointer ${
                            isActive
                              ? 'text-[#E11D48] font-semibold'
                              : 'text-slate-700 dark:text-[#CBD5E1] hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <span className="truncate">
                            <span className="font-mono tabular-nums mr-2">{idx + 1}.</span>
                            {slide.title}
                          </span>
                          <span className="font-mono text-[10px] uppercase text-slate-400 shrink-0">
                            {slide.sourceType}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
            </div>
          )}

          {/* 3. WAITING SCREENS (SLATES) */}
          {category === 'slates' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
                    Waiting Screens
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                    Customize Starting Soon, Be Right Back, and Stream Ending screens with your own message and background.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedSlate && (
                    <button
                      type="button"
                      disabled={!canControlSources}
                      onClick={() => handleSwitchLiveToSlate(selectedSlate.id)}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-45 cursor-pointer ${
                        activeSceneId === selectedSlate.id
                          ? 'border-[#16A34A] bg-[#16A34A] text-white'
                          : 'border-[#E11D48] bg-[#E11D48] hover:bg-[#BE123C] text-white'
                      }`}
                    >
                      {activeSceneId === selectedSlate.id ? 'Live on Stage' : 'Switch Live to Screen'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] whitespace-nowrap cursor-pointer"
                  >
                    <span>Open Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Slate Tabs */}
              <div className="flex flex-wrap items-center gap-2">
                {slateScenes.map((slate) => {
                  const isSelected = selectedSlate?.id === slate.id;
                  const isLive = activeSceneId === slate.id;
                  return (
                    <button
                      key={slate.id}
                      type="button"
                      onClick={() => setSelectedSlateId(slate.id)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48] font-semibold'
                          : 'border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] text-slate-700 dark:text-[#CBD5E1] hover:border-slate-300 dark:hover:border-[#394150]'
                      }`}
                    >
                      <span>{slate.name}</span>
                      {isLive && (
                        <span className="w-2 h-2 rounded-full bg-[#16A34A]" title="Live on stage" />
                      )}
                    </button>
                  );
                })}
                {!isManagerMode && (
                  <button
                    type="button"
                    disabled={!canControlSources}
                    onClick={handleAddSlate}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-[#394150] text-xs font-medium text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48] hover:text-[#E11D48] disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Screen</span>
                  </button>
                )}
              </div>

              {selectedSlate && (
                <>
                  {/* Live 16:9 Slate Preview */}
                  <div
                    className="aspect-video w-full rounded-xl overflow-hidden border border-slate-200 dark:border-[#262B34] relative flex flex-col items-center justify-center p-8 text-center"
                    style={{
                      backgroundColor: selectedSlate.slateBackgroundColor || '#0F131A',
                    }}
                  >
                    {selectedSlate.slateBackgroundImageUrl && !slateImgError && (
                      <>
                        <img
                          src={selectedSlate.slateBackgroundImageUrl}
                          alt="Waiting screen background"
                          onError={() => setSlateImgError('Could not load background image.')}
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/50 to-black/75" />
                      </>
                    )}
                    <div className="relative z-10 flex flex-col items-center max-w-2xl">
                      <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[#E11D48] font-semibold">
                        {selectedSlate.slateKind === 'starting-soon'
                          ? 'Starting Soon'
                          : selectedSlate.slateKind === 'brb'
                            ? 'Intermission'
                            : selectedSlate.slateKind === 'ending'
                              ? 'Off Air'
                              : 'Waiting Screen'}
                      </span>
                      <h3 className="text-2xl sm:text-4xl font-bold tracking-tight text-[#F2F4F8] mt-2">
                        {selectedSlate.slateTitle || selectedSlate.name}
                      </h3>
                      {selectedSlate.slateSubtitle && (
                        <p className="text-sm sm:text-base text-slate-300 mt-2.5">
                          {selectedSlate.slateSubtitle}
                        </p>
                      )}
                      {selectedSlate.slateKind === 'starting-soon' && (
                        <div className="mt-5 font-mono text-4xl sm:text-5xl font-bold tabular-nums tracking-tight text-white">
                          {formatClock(selectedSlate.countdownSec ?? 300)}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Slate Editor Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="p-5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                          Screen Text &amp; Countdown
                        </h3>
                        {slateScenes.length > 1 && (
                          <button
                            type="button"
                            disabled={!canControlSources}
                            onClick={() => handleDeleteSlate(selectedSlate.id)}
                            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-[#E11D48] disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5">
                          Headline
                        </label>
                        <input
                          type="text"
                          disabled={!canControlSources}
                          value={selectedSlate.slateTitle ?? ''}
                          onChange={(e) => handleSlatePatch({ slateTitle: e.target.value })}
                          placeholder="Stream Starting Soon"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5">
                          Subtitle
                        </label>
                        <input
                          type="text"
                          disabled={!canControlSources}
                          value={selectedSlate.slateSubtitle ?? ''}
                          onChange={(e) => handleSlatePatch({ slateSubtitle: e.target.value })}
                          placeholder="Grab a coffee — we are going live shortly"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                        />
                      </div>

                      {selectedSlate.slateKind === 'starting-soon' && (
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5">
                            Countdown Duration
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            {SLATE_COUNTDOWN_PRESETS.map((p) => (
                              <button
                                key={p.sec}
                                type="button"
                                disabled={!canControlSources}
                                onClick={() => handleSlatePatch({ countdownSec: p.sec })}
                                className={`px-3 py-1.5 font-mono text-xs rounded-md border transition-colors cursor-pointer ${
                                  (selectedSlate.countdownSec ?? 300) === p.sec
                                    ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                                    : 'border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5]'
                                }`}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="p-5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] space-y-5">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                        Background Appearance
                      </h3>

                      {/* Color Swatches + Picker */}
                      <div className="space-y-2.5">
                        <label className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5]">
                          Background Color
                        </label>
                        <div className="flex flex-wrap items-center gap-2.5">
                          {SLATE_COLOR_PRESETS.map((swatch) => {
                            const active =
                              (selectedSlate.slateBackgroundColor || '#0F131A').toLowerCase() ===
                              swatch.hex.toLowerCase();
                            return (
                              <button
                                key={swatch.hex}
                                type="button"
                                disabled={!canControlSources}
                                onClick={() =>
                                  handleSlatePatch({ slateBackgroundColor: swatch.hex })
                                }
                                title={swatch.label}
                                aria-label={`Background color ${swatch.label}`}
                                className={`w-8 h-8 rounded-lg border-2 transition-transform cursor-pointer disabled:opacity-45 ${
                                  active
                                    ? 'border-[#E11D48] scale-105'
                                    : 'border-slate-300 dark:border-[#394150]'
                                }`}
                                style={{ backgroundColor: swatch.hex }}
                              />
                            );
                          })}
                          <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-xs font-mono text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
                            <input
                              type="color"
                              disabled={!canControlSources}
                              value={selectedSlate.slateBackgroundColor || '#0F131A'}
                              onChange={(e) =>
                                handleSlatePatch({ slateBackgroundColor: e.target.value })
                              }
                              className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                            />
                            <span>
                              {(selectedSlate.slateBackgroundColor || '#0F131A').toUpperCase()}
                            </span>
                          </label>
                        </div>
                      </div>

                      {/* Background Image Upload */}
                      <div className="pt-4 border-t border-slate-100 dark:border-[#262B34] space-y-2.5">
                        <label className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5]">
                          Custom Background Image
                        </label>
                        {!isManagerMode ? (
                          <div className="space-y-2">
                            <label className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium rounded-lg border border-dashed border-slate-300 dark:border-[#394150] bg-slate-50 dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-[#E11D48] transition-colors cursor-pointer">
                              <ImageIcon className="w-4 h-4" />
                              <span>
                                {selectedSlate.slateBackgroundImageUrl
                                  ? 'Replace Background Image'
                                  : 'Upload Background Image (PNG, JPG, WebP)'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  handleUploadSlateBg(e.target.files);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            {selectedSlate.slateBackgroundImageUrl && (
                              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                                <span className="text-xs text-slate-700 dark:text-[#CBD5E1] truncate">
                                  {selectedSlate.slateBackgroundImageName || 'Custom image active'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    useBroadcastStore.getState().updateSlateConfig(selectedSlate.id, {
                                      slateBackgroundImageUrl: undefined,
                                      slateBackgroundImageName: undefined,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-[#E11D48] whitespace-nowrap cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>Remove</span>
                                </button>
                              </div>
                            )}
                            <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                              A subtle dark contrast veil is applied automatically so your headline and countdown stay legible.
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-[#8B95A5]">
                            Background images upload on Host. Headline, subtitle, color, and countdown controls stay live here.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 4. AGENDA & TIMER */}
          {category === 'agenda' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
                    Agenda &amp; Broadcast Timer
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                    Keep your show on pace with a live talking-points checklist and countdown clock.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canControlSources}
                    onClick={() => onToggleCustomSource('agenda', !agenda.enabled)}
                    className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-45 cursor-pointer ${
                      agenda.enabled
                        ? 'border-[#16A34A] bg-[#16A34A] text-white'
                        : 'border-[#E11D48] bg-[#E11D48] hover:bg-[#BE123C] text-white'
                    }`}
                  >
                    {agenda.enabled ? 'On Stage' : 'Show on Stage'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] whitespace-nowrap cursor-pointer"
                  >
                    <span>Open Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Live 16:9 Board Preview */}
              <div className="aspect-video w-full rounded-xl overflow-hidden border border-slate-200 dark:border-[#262B34] bg-[#0B0D11]">
                {agenda.enabled && agendaBoardStream ? (
                  <LiveStreamPreview stream={agendaBoardStream} label="Live agenda board preview" />
                ) : (
                  <div className="w-full h-full p-8 flex flex-col justify-between bg-[#0E1117] text-[#F2F4F8]">
                    <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                      <div>
                        <p className="font-mono text-[11px] uppercase tracking-wider text-[#E11D48] font-semibold">
                          Run of Show
                        </p>
                        <h3 className="text-xl sm:text-2xl font-bold mt-1">
                          {agenda.title || 'Live Show Agenda'}
                        </h3>
                      </div>
                      {agenda.showTimer && (
                        <div className="text-right">
                          <span className="font-mono text-2xl sm:text-4xl font-bold tabular-nums">
                            {timerDisplay}
                          </span>
                          <p className="text-[11px] font-mono uppercase text-[#8B95A5]">
                            {agenda.timerMode}
                          </p>
                        </div>
                      )}
                    </div>
                    {agenda.showAgenda ? (
                      <div className="flex-1 py-4 space-y-2 overflow-hidden">
                        {agenda.items.slice(0, 5).map((item, idx) => (
                          <div
                            key={item.id}
                            className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm ${
                              item.status === 'active'
                                ? 'bg-[#E11D48]/20 text-white font-semibold border border-[#E11D48]/50'
                                : item.status === 'done'
                                  ? 'text-slate-500 line-through'
                                  : 'text-slate-300'
                            }`}
                          >
                            <span className="font-mono text-xs tabular-nums opacity-70">
                              {idx + 1}.
                            </span>
                            <span className="truncate">{item.text}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex-1 flex items-center justify-center">
                        <span className="font-mono text-5xl sm:text-6xl font-bold tabular-nums">
                          {timerDisplay}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Editor Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Timer & Display */}
                <div className="p-5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] space-y-4">
                  <div className="space-y-2.5">
                    <label className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5]">
                      Board Headline
                    </label>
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
                      placeholder="Live Show Agenda"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                    />
                    <div className="flex items-center gap-5 text-xs text-slate-700 dark:text-[#CBD5E1] pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={agenda.showTimer}
                          disabled={!canControlSources}
                          onChange={(e) =>
                            dispatchOrLocal(
                              { kind: 'agenda:set_config', showTimer: e.target.checked },
                              () =>
                                useCustomSourcesStore.getState().setShowBroadcastTimer(e.target.checked)
                            )
                          }
                          className="accent-[#E11D48] w-4 h-4"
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
                              () =>
                                useCustomSourcesStore.getState().setShowAgendaList(e.target.checked)
                            )
                          }
                          className="accent-[#E11D48] w-4 h-4"
                        />
                        <span>Show Topics</span>
                      </label>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-[#262B34] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                        <Clock className="w-4 h-4 text-slate-500" />
                        <span>Broadcast Timer</span>
                      </span>
                      <span className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-[#F2F4F8]">
                        {timerDisplay}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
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
                          className={`py-1.5 text-xs font-medium rounded capitalize transition-colors cursor-pointer ${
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
                              () =>
                                useCustomSourcesStore
                                  .getState()
                                  .setTimerRunning(!agenda.timerRunning)
                            )
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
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
                          className="inline-flex items-center gap-1.5 py-2.5 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset</span>
                        </button>
                      </div>
                    )}

                    {agenda.timerMode === 'countdown' && (
                      <div className="flex flex-wrap items-center gap-2">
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
                            className={`px-2.5 py-1.5 font-mono text-xs rounded-md border transition-colors cursor-pointer ${
                              agenda.timerDurationSec === p.sec
                                ? 'border-[#E11D48] text-[#E11D48] bg-[#E11D48]/10'
                                : 'border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5]'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                        <form onSubmit={handleApplyCustomMinutes} className="flex-1 flex gap-1.5 min-w-[110px]">
                          <input
                            type="number"
                            min={0.5}
                            max={120}
                            step={0.5}
                            value={customMinutes}
                            disabled={!canControlSources}
                            onChange={(e) => setCustomMinutes(e.target.value)}
                            placeholder="Custom min"
                            className="w-full min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                          />
                          <button
                            type="submit"
                            disabled={!canControlSources || !customMinutes}
                            className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                          >
                            Set
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                </div>

                {/* Run-of-Show Checklist */}
                <div className="p-5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                      Topics ({agenda.items.length})
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!canControlSources || agenda.items.length === 0}
                        onClick={() =>
                          dispatchOrLocal(
                            { kind: 'agenda:step_topic', op: 'prev' },
                            () => useCustomSourcesStore.getState().stepAgendaTopic(-1)
                          )
                        }
                        className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#CBD5E1] disabled:opacity-40 cursor-pointer"
                      >
                        Prev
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
                        className="px-2.5 py-1 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] disabled:opacity-40 cursor-pointer"
                      >
                        Next Topic
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-[#262B34] border-y border-slate-100 dark:border-[#262B34] max-h-64 overflow-y-auto">
                    {agenda.items.map((item) => (
                      <div
                        key={item.id}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          disabled={!canControlSources}
                          onClick={() =>
                            dispatchOrLocal(
                              { kind: 'agenda:step_topic', op: 'toggle_done', itemId: item.id },
                              () => useCustomSourcesStore.getState().toggleAgendaItemDone(item.id)
                            )
                          }
                          aria-label={item.status === 'done' ? 'Mark incomplete' : 'Mark complete'}
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                            item.status === 'done'
                              ? 'border-[#16A34A] bg-[#16A34A] text-white'
                              : 'border-slate-300 dark:border-[#394150]'
                          }`}
                        >
                          {item.status === 'done' && <Check className="w-3 h-3" />}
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
                          className={`flex-1 min-w-0 text-left text-xs truncate cursor-pointer ${
                            item.status === 'active'
                              ? 'font-semibold text-[#E11D48]'
                              : item.status === 'done'
                                ? 'line-through text-slate-400 dark:text-[#64748B]'
                                : 'text-slate-700 dark:text-[#CBD5E1]'
                          }`}
                        >
                          {item.text}
                        </button>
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
                    ))}
                  </div>

                  <form onSubmit={handleAddAgendaTopic} className="flex gap-2">
                    <input
                      type="text"
                      value={newTopicText}
                      disabled={!canControlSources}
                      onChange={(e) => setNewTopicText(e.target.value)}
                      placeholder="Add talking point..."
                      className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                    />
                    <button
                      type="submit"
                      disabled={!canControlSources || !newTopicText.trim()}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {/* 5. BANNERS & TICKER */}
          {category === 'banners' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
                    Banners &amp; Ticker
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                    Create lower-third speaker name tags, scrolling news tickers, and corner show labels.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenStudio}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] whitespace-nowrap cursor-pointer"
                >
                  <span>Open Studio</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Live 16:9 Overlay Mockup Preview */}
              <div className="aspect-video w-full rounded-xl overflow-hidden border border-slate-200 dark:border-[#262B34] bg-[#0F131A] relative">
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-xs font-mono text-slate-500 uppercase tracking-widest">
                    Stage Overlay Preview
                  </span>
                </div>

                {/* Corner Show Bug */}
                {showBugEnabled && (
                  <div className="absolute top-4 right-4 px-3 py-1.5 rounded bg-black/75 border border-white/15 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#E11D48]" />
                    <span className="text-xs font-semibold text-white truncate max-w-[200px]">
                      {roomTitle || 'Fieldcast Studio'}
                    </span>
                  </div>
                )}

                {/* Active Lower-Third */}
                {activeLowerThird && (
                  <div
                    className={`absolute left-6 ${
                      tickerEnabled && tickerText.trim() ? 'bottom-14' : 'bottom-6'
                    } max-w-[75%] rounded-md bg-black/85 border border-white/15 px-4 py-2.5 flex items-center gap-3`}
                  >
                    <span
                      className={`w-1 self-stretch rounded-full shrink-0 ${
                        activeLowerThird.accent === 'emerald'
                          ? 'bg-[#16A34A]'
                          : activeLowerThird.accent === 'slate'
                            ? 'bg-slate-400'
                            : 'bg-[#E11D48]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {activeLowerThird.name}
                      </p>
                      {activeLowerThird.title && (
                        <p className="text-xs text-slate-300 truncate">{activeLowerThird.title}</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Broadcast Ticker */}
                {tickerEnabled && tickerText.trim() && (
                  <div className="absolute inset-x-0 bottom-0 h-9 bg-[#E11D48] text-white px-4 flex items-center gap-3 overflow-hidden">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/25 shrink-0">
                      Live
                    </span>
                    <p className="text-xs font-medium truncate">{tickerText}</p>
                  </div>
                )}
              </div>

              <div className="p-5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E]">
                <OverlaysPanel
                  isManagerMode={isManagerMode}
                  canEditProduction={canControlSources}
                  remoteLowerThirds={remoteDirectorSnapshot?.lowerThirds}
                  remoteActiveLowerThirdId={remoteDirectorSnapshot?.activeLowerThirdId}
                  remoteTickerEnabled={remoteDirectorSnapshot?.tickerEnabled}
                  remoteTickerText={remoteDirectorSnapshot?.tickerText}
                  remoteShowBugEnabled={remoteDirectorSnapshot?.showBugEnabled}
                  onDispatchDirectorAction={onDispatchDirectorAction}
                />
              </div>
            </div>
          )}

          {/* 6. LIVE CHAT */}
          {category === 'chat' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
                    Live Chat
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                    Connect Twitch or YouTube Live chat to show messages as a scene source or spotlight questions on air.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canManageStreamChat}
                    onClick={() => onToggleChatSceneSource(!chatSceneEnabled)}
                    className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap disabled:opacity-45 cursor-pointer ${
                      chatSceneEnabled
                        ? 'border-[#16A34A] bg-[#16A34A] text-white'
                        : 'border-[#E11D48] bg-[#E11D48] hover:bg-[#BE123C] text-white'
                    }`}
                  >
                    {chatSceneEnabled ? 'Chat Box On Stage' : 'Show Chat Box on Stage'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] whitespace-nowrap cursor-pointer"
                  >
                    <span>Open Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                <div className="xl:col-span-6 space-y-3">
                  <div className="aspect-video w-full rounded-xl overflow-hidden border border-slate-200 dark:border-[#262B34] bg-[#0B0D11]">
                    {chatSceneEnabled && chatSceneStream ? (
                      <LiveStreamPreview stream={chatSceneStream} label="Live chat box preview" />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2.5">
                        <Radio className="w-6 h-6 text-slate-500" />
                        <p className="text-sm font-semibold text-[#F2F4F8]">
                          Live Chat Box is off stage
                        </p>
                        <p className="text-xs text-[#8B95A5] max-w-xs">
                          Turn on Show Chat Box on Stage to render viewer comments as a dedicated video tile in your scenes.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="xl:col-span-6 p-4 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] h-[480px] flex flex-col">
                  <UnifiedLiveChatPanel
                    studioMessages={chatMessages}
                    onSendStudioChat={onSendStudioChat}
                    canManageStreamChat={canManageStreamChat}
                    canPinOnAir={canControlSources}
                    isManagerMode={isManagerMode}
                    remoteStreamChat={
                      remoteDirectorSnapshot
                        ? {
                            twitchChannel: remoteDirectorSnapshot.twitchChannel,
                            twitchState: remoteDirectorSnapshot.twitchState,
                            youtubeTarget: remoteDirectorSnapshot.youtubeTarget,
                            youtubeState: remoteDirectorSnapshot.youtubeState,
                            chatSceneSourceEnabled: remoteDirectorSnapshot.chatSceneSourceEnabled,
                            pinnedMessage: remoteDirectorSnapshot.pinnedChatMessage,
                            recentMessages: remoteDirectorSnapshot.streamMessages,
                          }
                        : undefined
                    }
                    onConnectStreamChat={onConnectStreamChat}
                    onDisconnectStreamChat={onDisconnectStreamChat}
                    onPinChatMessage={onPinChatMessage}
                    onToggleChatSceneSource={onToggleChatSceneSource}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
