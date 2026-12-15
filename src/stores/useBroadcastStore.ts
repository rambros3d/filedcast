import { create } from 'zustand';
import { getDefaultLayoutIdForSources, getTemplatesForComposition } from '../core/sceneLayouts';
import type {
  BroadcastScene,
  LowerThirdItem,
  MediaSourceItem,
  PipCorner,
  SlateKind,
  TransitionMode,
} from '../core/types';

interface BroadcastState {
  scenes: BroadcastScene[];
  activeSceneId: string;
  transitionMode: TransitionMode;
  lowerThirds: LowerThirdItem[];
  activeLowerThirdId: string | null;
  tickerEnabled: boolean;
  tickerText: string;
  showBugEnabled: boolean;

  setActiveScene: (id: string) => void;
  addLiveScene: (name: string, initialSourceIds: string[], allSources: MediaSourceItem[]) => void;
  addSlateScene: (kind: SlateKind, title: string, subtitle: string) => void;
  renameScene: (id: string, name: string) => void;
  deleteScene: (id: string) => void;
  toggleSourceInScene: (sceneId: string, sourceId: string, allSources: MediaSourceItem[]) => void;
  promoteSourceToHero: (sceneId: string, sourceId: string) => void;
  setSceneLayout: (sceneId: string, layoutId: string, autoLayout?: boolean) => void;
  setScenePipCorner: (sceneId: string, corner: PipCorner) => void;
  toggleAutoLayout: (sceneId: string, allSources: MediaSourceItem[]) => void;
  updateSlateConfig: (
    sceneId: string,
    patch: Partial<
      Pick<
        BroadcastScene,
        | 'slateTitle'
        | 'slateSubtitle'
        | 'countdownSec'
        | 'slateBackgroundColor'
        | 'slateBackgroundImageUrl'
        | 'slateBackgroundImageName'
      >
    >
  ) => void;
  disposeAllSlateUrls: () => void;
  reconcileSceneSources: (allSources: MediaSourceItem[]) => void;

  setTransitionMode: (mode: TransitionMode) => void;
  addLowerThird: (name: string, title: string, accent: LowerThirdItem['accent']) => void;
  removeLowerThird: (id: string) => void;
  toggleLowerThirdOnAir: (id: string) => void;
  setTickerEnabled: (v: boolean) => void;
  setTickerText: (v: string) => void;
  setShowBugEnabled: (v: boolean) => void;
}

const DEFAULT_SCENES: BroadcastScene[] = [
  {
    id: 'scene-starting',
    name: 'Starting Soon',
    isSlate: true,
    slateKind: 'starting-soon',
    pinnedSourceIds: [],
    layoutId: 'slate',
    autoLayout: true,
    pipCorner: 'br',
    slateTitle: 'Starting Soon',
    slateSubtitle: 'Grab a seat — live broadcast begins shortly',
    countdownSec: 300,
  },
  {
    id: 'scene-main',
    name: 'Main Stage',
    isSlate: false,
    pinnedSourceIds: [],
    layoutId: 'cam-1-full',
    autoLayout: true,
    pipCorner: 'br',
  },
  {
    id: 'scene-demo',
    name: 'Demo & Screens',
    isSlate: false,
    pinnedSourceIds: [],
    layoutId: 'mix-1s1c-pip',
    autoLayout: true,
    pipCorner: 'br',
  },
  {
    id: 'scene-brb',
    name: 'Be Right Back',
    isSlate: true,
    slateKind: 'brb',
    pinnedSourceIds: [],
    layoutId: 'slate',
    autoLayout: true,
    pipCorner: 'br',
    slateTitle: 'Be Right Back',
    slateSubtitle: 'Short studio intermission — stay tuned',
  },
  {
    id: 'scene-ending',
    name: 'Stream Ending',
    isSlate: true,
    slateKind: 'ending',
    pinnedSourceIds: [],
    layoutId: 'slate',
    autoLayout: true,
    pipCorner: 'br',
    slateTitle: 'Thanks for Watching',
    slateSubtitle: 'Recorded locally in 48kHz WAV with Fieldcast Studio',
  },
];

const DEFAULT_LOWER_THIRDS: LowerThirdItem[] = [
  { id: 'lt-1', name: 'Studio Host', title: 'Host · Fieldcast Live', accent: 'crimson' },
  { id: 'lt-2', name: 'Live Q&A Open', title: 'Drop questions in studio chat', accent: 'emerald' },
];

function resolveLayoutForPinned(
  pinnedIds: string[],
  currentLayoutId: string,
  autoLayout: boolean,
  allSources: MediaSourceItem[]
): string {
  const active = pinnedIds
    .map((id) => allSources.find((s) => s.sourceId === id))
    .filter((s): s is MediaSourceItem => Boolean(s));
  const cams = active.filter((s) => s.kind === 'camera').length;
  const scrs = active.filter((s) => s.kind !== 'camera').length;
  const valid = getTemplatesForComposition(cams, scrs);
  if (valid.length === 0) return currentLayoutId;
  if (!autoLayout && valid.some((t) => t.id === currentLayoutId)) {
    return currentLayoutId;
  }
  return getDefaultLayoutIdForSources(active);
}

export const useBroadcastStore = create<BroadcastState>((set) => ({
  scenes: DEFAULT_SCENES,
  activeSceneId: 'scene-main',
  transitionMode: 'fade',
  lowerThirds: DEFAULT_LOWER_THIRDS,
  activeLowerThirdId: null,
  tickerEnabled: false,
  tickerText: 'LIVE · Fieldcast Open-Source P2P Studio · Recording 48kHz Lossless WAV Locally',
  showBugEnabled: true,

  setActiveScene: (id) => set({ activeSceneId: id }),

  addLiveScene: (name, initialSourceIds, allSources) =>
    set((state) => {
      const id = `scene-${crypto.randomUUID().slice(0, 6)}`;
      const pinned = initialSourceIds.slice(0, 8);
      const layoutId = resolveLayoutForPinned(pinned, 'cam-1-full', true, allSources);
      const next: BroadcastScene = {
        id,
        name: name.trim() || `Scene ${state.scenes.length + 1}`,
        isSlate: false,
        pinnedSourceIds: pinned,
        layoutId,
        autoLayout: true,
        pipCorner: 'br',
      };
      return { scenes: [...state.scenes, next], activeSceneId: id };
    }),

  addSlateScene: (kind, title, subtitle) =>
    set((state) => {
      const id = `slate-${crypto.randomUUID().slice(0, 6)}`;
      const next: BroadcastScene = {
        id,
        name: title,
        isSlate: true,
        slateKind: kind,
        pinnedSourceIds: [],
        layoutId: 'slate',
        autoLayout: true,
        pipCorner: 'br',
        slateTitle: title,
        slateSubtitle: subtitle,
        countdownSec: kind === 'starting-soon' ? 300 : undefined,
      };
      return { scenes: [...state.scenes, next], activeSceneId: id };
    }),

  renameScene: (id, name) =>
    set((state) => ({
      scenes: state.scenes.map((s) => (s.id === id ? { ...s, name } : s)),
    })),

  deleteScene: (id) =>
    set((state) => {
      if (state.scenes.length <= 1) return state;
      const target = state.scenes.find((s) => s.id === id);
      if (target?.slateBackgroundImageUrl?.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(target.slateBackgroundImageUrl);
        } catch {
          // ignore
        }
      }
      const filtered = state.scenes.filter((s) => s.id !== id);
      const nextActive =
        state.activeSceneId === id ? filtered[0].id : state.activeSceneId;
      return { scenes: filtered, activeSceneId: nextActive };
    }),

  toggleSourceInScene: (sceneId, sourceId, allSources) =>
    set((state) => ({
      scenes: state.scenes.map((scene) => {
        if (scene.id !== sceneId || scene.isSlate) return scene;
        const exists = scene.pinnedSourceIds.includes(sourceId);
        let nextPinned: string[];
        if (exists) {
          nextPinned = scene.pinnedSourceIds.filter((id) => id !== sourceId);
        } else {
          if (scene.pinnedSourceIds.length >= 8) return scene;
          nextPinned = [...scene.pinnedSourceIds, sourceId];
        }
        const nextLayout = resolveLayoutForPinned(
          nextPinned,
          scene.layoutId,
          scene.autoLayout,
          allSources
        );
        return { ...scene, pinnedSourceIds: nextPinned, layoutId: nextLayout };
      }),
    })),

  promoteSourceToHero: (sceneId, sourceId) =>
    set((state) => ({
      scenes: state.scenes.map((scene) => {
        if (scene.id !== sceneId || !scene.pinnedSourceIds.includes(sourceId)) return scene;
        const rest = scene.pinnedSourceIds.filter((id) => id !== sourceId);
        return { ...scene, pinnedSourceIds: [sourceId, ...rest] };
      }),
    })),

  setSceneLayout: (sceneId, layoutId, autoLayout = false) =>
    set((state) => ({
      scenes: state.scenes.map((s) =>
        s.id === sceneId ? { ...s, layoutId, autoLayout } : s
      ),
    })),

  setScenePipCorner: (sceneId, corner) =>
    set((state) => ({
      scenes: state.scenes.map((s) => (s.id === sceneId ? { ...s, pipCorner: corner } : s)),
    })),

  toggleAutoLayout: (sceneId, allSources) =>
    set((state) => ({
      scenes: state.scenes.map((s) => {
        if (s.id !== sceneId) return s;
        const nextAuto = !s.autoLayout;
        return {
          ...s,
          autoLayout: nextAuto,
          layoutId: nextAuto
            ? resolveLayoutForPinned(s.pinnedSourceIds, s.layoutId, true, allSources)
            : s.layoutId,
        };
      }),
    })),

  updateSlateConfig: (sceneId, patch) =>
    set((state) => ({
      scenes: state.scenes.map((s) => {
        if (s.id !== sceneId) return s;
        if (
          'slateBackgroundImageUrl' in patch &&
          s.slateBackgroundImageUrl &&
          s.slateBackgroundImageUrl !== patch.slateBackgroundImageUrl &&
          s.slateBackgroundImageUrl.startsWith('blob:')
        ) {
          try {
            URL.revokeObjectURL(s.slateBackgroundImageUrl);
          } catch {
            // ignore
          }
        }
        return { ...s, ...patch };
      }),
    })),

  disposeAllSlateUrls: () => {
    const scenes = useBroadcastStore.getState().scenes;
    for (const s of scenes) {
      if (s.slateBackgroundImageUrl?.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(s.slateBackgroundImageUrl);
        } catch {
          // ignore
        }
      }
    }
  },

  reconcileSceneSources: (allSources) =>
    set((state) => {
      const validIds = new Set(allSources.map((s) => s.sourceId));
      return {
        scenes: state.scenes.map((scene) => {
          if (scene.isSlate) return scene;
          let pinned = scene.pinnedSourceIds.filter((id) => validIds.has(id));
          // Auto-seed Main Stage & Demo scenes when they are empty and sources appear
          if (pinned.length === 0 && allSources.length > 0) {
            if (scene.id === 'scene-main') {
              pinned = allSources.slice(0, 8).map((s) => s.sourceId);
            } else if (scene.id === 'scene-demo') {
              const screens = allSources.filter((s) => s.kind === 'screen');
              const cams = allSources.filter((s) => s.kind === 'camera');
              pinned = [...screens, ...cams].slice(0, 8).map((s) => s.sourceId);
            }
          }
          const nextLayout = resolveLayoutForPinned(
            pinned,
            scene.layoutId,
            scene.autoLayout,
            allSources
          );
          if (
            pinned.length === scene.pinnedSourceIds.length &&
            pinned.every((v, i) => v === scene.pinnedSourceIds[i]) &&
            nextLayout === scene.layoutId
          ) {
            return scene;
          }
          return { ...scene, pinnedSourceIds: pinned, layoutId: nextLayout };
        }),
      };
    }),

  setTransitionMode: (mode) => set({ transitionMode: mode }),

  addLowerThird: (name, title, accent) =>
    set((state) => {
      const item: LowerThirdItem = {
        id: `lt-${crypto.randomUUID().slice(0, 6)}`,
        name: name.trim() || 'Guest Speaker',
        title: title.trim() || 'Studio Guest',
        accent,
      };
      return { lowerThirds: [...state.lowerThirds, item] };
    }),

  removeLowerThird: (id) =>
    set((state) => ({
      lowerThirds: state.lowerThirds.filter((l) => l.id !== id),
      activeLowerThirdId: state.activeLowerThirdId === id ? null : state.activeLowerThirdId,
    })),

  toggleLowerThirdOnAir: (id) =>
    set((state) => ({
      activeLowerThirdId: state.activeLowerThirdId === id ? null : id,
    })),

  setTickerEnabled: (v) => set({ tickerEnabled: v }),
  setTickerText: (v) => set({ tickerText: v }),
  setShowBugEnabled: (v) => set({ showBugEnabled: v }),
}));
