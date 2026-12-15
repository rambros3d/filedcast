import { create } from 'zustand';
import type {
  AgendaItemStatus,
  AgendaTopicItem,
  BroadcastTimerMode,
  CustomSourceKind,
  CustomSourcesSnapshot,
  MediaClipItem,
  SlideFitMode,
  SlideItem,
} from '../core/types';

const DEFAULT_AGENDA_ITEMS: AgendaTopicItem[] = [
  { id: 'ag-1', text: 'Welcome & Show Overview', status: 'active' },
  { id: 'ag-2', text: 'Live Demo & Deep Dive', status: 'upcoming' },
  { id: 'ag-3', text: 'Audience Q&A & Takeaways', status: 'upcoming' },
];

function safeRevokeUrl(url: string): void {
  if (url && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
}

interface CustomSourcesState {
  // 1. Local Video & B-Roll Player
  mediaEnabled: boolean;
  mediaClips: MediaClipItem[];
  activeMediaClipId: string | null;
  mediaPlaying: boolean;
  mediaLoop: boolean;
  mediaMuted: boolean;
  mediaVolume: number; // 0..1
  mediaMixToBroadcast: boolean;
  mediaAutoPlayOnStage: boolean;
  mediaCurrentTimeSec: number;
  mediaDurationSec: number;
  mediaSeekNonce: number;
  mediaSeekTargetSec: number | null;

  // 2. Image & PDF Slide Deck Source
  slidesEnabled: boolean;
  slides: SlideItem[];
  activeSlideIndex: number;
  slideFitMode: SlideFitMode;
  showSlideNumber: boolean;
  slidesImporting: boolean;
  slidesImportProgress: string | null;

  // 3. Live Agenda & Broadcast Timer Source
  agendaEnabled: boolean;
  agendaTitle: string;
  showAgendaList: boolean;
  showBroadcastTimer: boolean;
  agendaItems: AgendaTopicItem[];
  timerMode: BroadcastTimerMode;
  timerDurationSec: number;
  timerRemainingSec: number;
  timerElapsedSec: number;
  timerRunning: boolean;

  // Generic enable toggle
  setCustomSourceEnabled: (kind: CustomSourceKind, enabled: boolean) => void;

  // Media Player actions
  addMediaClips: (clips: MediaClipItem[]) => void;
  removeMediaClip: (clipId: string) => void;
  selectMediaClip: (clipId: string) => void;
  setMediaPlaying: (playing: boolean) => void;
  setMediaLoop: (loop: boolean) => void;
  setMediaMuted: (muted: boolean) => void;
  setMediaVolume: (volume: number) => void;
  setMediaMixToBroadcast: (mix: boolean) => void;
  setMediaAutoPlayOnStage: (autoPlay: boolean) => void;
  requestMediaSeek: (timeSec: number) => void;
  updateMediaPlaybackClock: (currentTimeSec: number, durationSec?: number) => void;
  updateClipDuration: (clipId: string, durationSec: number) => void;

  // Slide Deck actions
  addSlides: (incoming: SlideItem[]) => void;
  removeSlide: (slideId: string) => void;
  clearSlides: () => void;
  setActiveSlideIndex: (index: number) => void;
  stepSlide: (delta: 1 | -1) => void;
  setSlideFitMode: (mode: SlideFitMode) => void;
  setShowSlideNumber: (show: boolean) => void;
  setSlidesImporting: (importing: boolean, progress?: string | null) => void;

  // Agenda & Broadcast Timer actions
  setAgendaTitle: (title: string) => void;
  setShowAgendaList: (show: boolean) => void;
  setShowBroadcastTimer: (show: boolean) => void;
  setAgendaItems: (items: Array<{ id?: string; text: string; status?: AgendaItemStatus }>) => void;
  addAgendaItem: (text: string) => void;
  removeAgendaItem: (id: string) => void;
  setActiveAgendaItem: (id: string) => void;
  toggleAgendaItemDone: (id: string) => void;
  stepAgendaTopic: (delta: 1 | -1) => void;

  setTimerMode: (mode: BroadcastTimerMode) => void;
  setTimerDurationSec: (seconds: number) => void;
  setTimerRunning: (running: boolean) => void;
  resetTimer: () => void;
  tickTimer: () => void;

  // Snapshot builder & cleanup
  getSnapshot: () => CustomSourcesSnapshot;
  disposeAllMediaUrls: () => void;
}

export const useCustomSourcesStore = create<CustomSourcesState>((set, get) => ({
  // Media defaults
  mediaEnabled: false,
  mediaClips: [],
  activeMediaClipId: null,
  mediaPlaying: false,
  mediaLoop: true,
  mediaMuted: false,
  mediaVolume: 0.85,
  mediaMixToBroadcast: true,
  mediaAutoPlayOnStage: true,
  mediaCurrentTimeSec: 0,
  mediaDurationSec: 0,
  mediaSeekNonce: 0,
  mediaSeekTargetSec: null,

  // Slides defaults
  slidesEnabled: false,
  slides: [],
  activeSlideIndex: 0,
  slideFitMode: 'contain',
  showSlideNumber: true,
  slidesImporting: false,
  slidesImportProgress: null,

  // Agenda & Timer defaults
  agendaEnabled: false,
  agendaTitle: 'Live Show Agenda',
  showAgendaList: true,
  showBroadcastTimer: true,
  agendaItems: DEFAULT_AGENDA_ITEMS,
  timerMode: 'countdown',
  timerDurationSec: 300,
  timerRemainingSec: 300,
  timerElapsedSec: 0,
  timerRunning: false,

  setCustomSourceEnabled: (kind, enabled) => {
    if (kind === 'media') {
      set((s) => ({
        mediaEnabled: enabled,
        mediaPlaying: enabled ? (s.mediaAutoPlayOnStage && Boolean(s.activeMediaClipId) ? true : s.mediaPlaying) : false,
      }));
    } else if (kind === 'slides') {
      set({ slidesEnabled: enabled });
    } else {
      set({ agendaEnabled: enabled });
    }
  },

  addMediaClips: (clips) => {
    if (clips.length === 0) return;
    set((s) => {
      const merged = [...s.mediaClips, ...clips];
      const nextActive = s.activeMediaClipId || clips[0].id;
      const activeObj = merged.find((c) => c.id === nextActive);
      return {
        mediaClips: merged,
        activeMediaClipId: nextActive,
        mediaDurationSec: activeObj?.durationSec || s.mediaDurationSec,
      };
    });
  },

  removeMediaClip: (clipId) =>
    set((s) => {
      const target = s.mediaClips.find((c) => c.id === clipId);
      if (target) safeRevokeUrl(target.objectUrl);
      const remaining = s.mediaClips.filter((c) => c.id !== clipId);
      const wasActive = s.activeMediaClipId === clipId;
      const nextActive = wasActive ? remaining[0]?.id ?? null : s.activeMediaClipId;
      return {
        mediaClips: remaining,
        activeMediaClipId: nextActive,
        mediaPlaying: nextActive ? (wasActive ? false : s.mediaPlaying) : false,
        mediaCurrentTimeSec: wasActive ? 0 : s.mediaCurrentTimeSec,
        mediaDurationSec: wasActive
          ? remaining[0]?.durationSec ?? 0
          : s.mediaDurationSec,
      };
    }),

  selectMediaClip: (clipId) =>
    set((s) => {
      const found = s.mediaClips.find((c) => c.id === clipId);
      if (!found) return s;
      return {
        activeMediaClipId: found.id,
        mediaCurrentTimeSec: 0,
        mediaDurationSec: found.durationSec || 0,
        mediaSeekTargetSec: 0,
        mediaSeekNonce: s.mediaSeekNonce + 1,
      };
    }),

  setMediaPlaying: (mediaPlaying) => set({ mediaPlaying }),
  setMediaLoop: (mediaLoop) => set({ mediaLoop }),
  setMediaMuted: (mediaMuted) => set({ mediaMuted }),
  setMediaVolume: (volume) => set({ mediaVolume: Math.max(0, Math.min(1, volume)) }),
  setMediaMixToBroadcast: (mediaMixToBroadcast) => set({ mediaMixToBroadcast }),
  setMediaAutoPlayOnStage: (mediaAutoPlayOnStage) => set({ mediaAutoPlayOnStage }),

  requestMediaSeek: (timeSec) =>
    set((s) => {
      const clamped = Math.max(0, Math.min(s.mediaDurationSec || timeSec, timeSec));
      return {
        mediaCurrentTimeSec: clamped,
        mediaSeekTargetSec: clamped,
        mediaSeekNonce: s.mediaSeekNonce + 1,
      };
    }),

  updateMediaPlaybackClock: (currentTimeSec, durationSec) =>
    set((s) => ({
      mediaCurrentTimeSec: Number.isFinite(currentTimeSec) ? Math.max(0, currentTimeSec) : s.mediaCurrentTimeSec,
      mediaDurationSec:
        durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
          ? durationSec
          : s.mediaDurationSec,
    })),

  updateClipDuration: (clipId, durationSec) =>
    set((s) => ({
      mediaClips: s.mediaClips.map((c) => (c.id === clipId ? { ...c, durationSec } : c)),
      mediaDurationSec: s.activeMediaClipId === clipId ? durationSec : s.mediaDurationSec,
    })),

  addSlides: (incoming) => {
    if (incoming.length === 0) return;
    set((s) => ({
      slides: [...s.slides, ...incoming],
      activeSlideIndex: s.slides.length === 0 ? 0 : s.activeSlideIndex,
    }));
  },

  removeSlide: (slideId) =>
    set((s) => {
      const target = s.slides.find((sl) => sl.id === slideId);
      if (target) safeRevokeUrl(target.previewUrl);
      const next = s.slides.filter((sl) => sl.id !== slideId);
      const clampedIndex = Math.max(0, Math.min(next.length - 1, s.activeSlideIndex));
      return { slides: next, activeSlideIndex: clampedIndex };
    }),

  clearSlides: () =>
    set((s) => {
      for (const sl of s.slides) safeRevokeUrl(sl.previewUrl);
      return { slides: [], activeSlideIndex: 0 };
    }),

  setActiveSlideIndex: (index) =>
    set((s) => {
      if (s.slides.length === 0) return { activeSlideIndex: 0 };
      const clamped = Math.max(0, Math.min(s.slides.length - 1, Math.floor(index)));
      return { activeSlideIndex: clamped };
    }),

  stepSlide: (delta) =>
    set((s) => {
      if (s.slides.length === 0) return s;
      const next = Math.max(0, Math.min(s.slides.length - 1, s.activeSlideIndex + delta));
      return { activeSlideIndex: next };
    }),

  setSlideFitMode: (slideFitMode) => set({ slideFitMode }),
  setShowSlideNumber: (showSlideNumber) => set({ showSlideNumber }),
  setSlidesImporting: (slidesImporting, slidesImportProgress = null) =>
    set({ slidesImporting, slidesImportProgress }),

  setAgendaTitle: (agendaTitle) => set({ agendaTitle }),
  setShowAgendaList: (showAgendaList) => set({ showAgendaList }),
  setShowBroadcastTimer: (showBroadcastTimer) => set({ showBroadcastTimer }),

  setAgendaItems: (items) => {
    const clean: AgendaTopicItem[] = items
      .map((item, idx) => ({
        id: item.id?.trim() || `ag-${Date.now().toString(36)}-${idx}`,
        text: item.text.trim().slice(0, 120),
        status:
          item.status === 'active' || item.status === 'done' || item.status === 'upcoming'
            ? item.status
            : idx === 0
              ? 'active'
              : 'upcoming',
      }))
      .filter((item) => item.text.length > 0)
      .slice(0, 14);
    set({ agendaItems: clean });
  },

  addAgendaItem: (text) => {
    const trimmed = text.trim().slice(0, 120);
    if (!trimmed) return;
    set((s) => {
      const hasActive = s.agendaItems.some((it) => it.status === 'active');
      const next: AgendaTopicItem = {
        id: `ag-${crypto.randomUUID().slice(0, 8)}`,
        text: trimmed,
        status: hasActive ? 'upcoming' : 'active',
      };
      return { agendaItems: [...s.agendaItems, next].slice(0, 14) };
    });
  },

  removeAgendaItem: (id) =>
    set((s) => ({
      agendaItems: s.agendaItems.filter((it) => it.id !== id),
    })),

  setActiveAgendaItem: (id) =>
    set((s) => {
      const targetIdx = s.agendaItems.findIndex((it) => it.id === id);
      if (targetIdx < 0) return s;
      return {
        agendaItems: s.agendaItems.map((it, idx) => {
          if (idx === targetIdx) return { ...it, status: 'active' };
          if (it.status === 'active') return { ...it, status: idx < targetIdx ? 'done' : 'upcoming' };
          return it;
        }),
      };
    }),

  toggleAgendaItemDone: (id) =>
    set((s) => ({
      agendaItems: s.agendaItems.map((it) => {
        if (it.id !== id) return it;
        return { ...it, status: it.status === 'done' ? 'upcoming' : 'done' };
      }),
    })),

  stepAgendaTopic: (delta) =>
    set((s) => {
      if (s.agendaItems.length === 0) return s;
      const curIdx = s.agendaItems.findIndex((it) => it.status === 'active');
      let nextIdx: number;
      if (curIdx < 0) {
        nextIdx = delta > 0 ? 0 : s.agendaItems.length - 1;
      } else {
        nextIdx = Math.max(0, Math.min(s.agendaItems.length - 1, curIdx + delta));
      }
      return {
        agendaItems: s.agendaItems.map((it, idx) => {
          if (idx === nextIdx) return { ...it, status: 'active' };
          if (delta > 0 && idx < nextIdx) return { ...it, status: 'done' };
          if (delta < 0 && idx > nextIdx && it.status === 'active') {
            return { ...it, status: 'upcoming' };
          }
          if (it.status === 'active') return { ...it, status: 'upcoming' };
          return it;
        }),
      };
    }),

  setTimerMode: (timerMode) =>
    set((s) => ({
      timerMode,
      timerRunning: timerMode === 'clock' ? true : false,
      timerRemainingSec: timerMode === 'countdown' ? s.timerDurationSec : s.timerRemainingSec,
      timerElapsedSec: timerMode === 'stopwatch' ? 0 : s.timerElapsedSec,
    })),

  setTimerDurationSec: (seconds) => {
    const clamped = Math.max(10, Math.min(7200, Math.round(seconds)));
    set({
      timerDurationSec: clamped,
      timerRemainingSec: clamped,
    });
  },

  setTimerRunning: (timerRunning) => set({ timerRunning }),

  resetTimer: () =>
    set((s) => ({
      timerRunning: false,
      timerRemainingSec: s.timerDurationSec,
      timerElapsedSec: 0,
    })),

  tickTimer: () =>
    set((s) => {
      if (!s.timerRunning) return s;
      if (s.timerMode === 'countdown') {
        if (s.timerRemainingSec <= 0) {
          return { timerRunning: false, timerRemainingSec: 0 };
        }
        const next = s.timerRemainingSec - 1;
        return { timerRemainingSec: next, timerRunning: next > 0 };
      }
      if (s.timerMode === 'stopwatch') {
        return { timerElapsedSec: s.timerElapsedSec + 1 };
      }
      return s;
    }),

  getSnapshot: () => {
    const s = get();
    return {
      media: {
        enabled: s.mediaEnabled,
        clips: s.mediaClips.map((c) => ({
          id: c.id,
          name: c.name,
          durationSec: c.durationSec,
        })),
        activeClipId: s.activeMediaClipId,
        playing: s.mediaPlaying,
        loop: s.mediaLoop,
        muted: s.mediaMuted,
        volume: s.mediaVolume,
        mixAudioToBroadcast: s.mediaMixToBroadcast,
        autoPlayOnStage: s.mediaAutoPlayOnStage,
        currentTimeSec: s.mediaCurrentTimeSec,
        durationSec: s.mediaDurationSec,
      },
      slides: {
        enabled: s.slidesEnabled,
        slides: s.slides.map((sl) => ({
          id: sl.id,
          title: sl.title,
          sourceType: sl.sourceType,
        })),
        activeIndex: s.activeSlideIndex,
        fitMode: s.slideFitMode,
        showSlideNumber: s.showSlideNumber,
      },
      agenda: {
        enabled: s.agendaEnabled,
        title: s.agendaTitle,
        showAgenda: s.showAgendaList,
        showTimer: s.showBroadcastTimer,
        items: s.agendaItems,
        timerMode: s.timerMode,
        timerDurationSec: s.timerDurationSec,
        timerRemainingSec: s.timerRemainingSec,
        timerElapsedSec: s.timerElapsedSec,
        timerRunning: s.timerRunning,
      },
    };
  },

  disposeAllMediaUrls: () => {
    const s = get();
    for (const c of s.mediaClips) safeRevokeUrl(c.objectUrl);
    for (const sl of s.slides) safeRevokeUrl(sl.previewUrl);
  },
}));
