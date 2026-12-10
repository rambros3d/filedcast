import React, { useMemo, useState } from 'react';
import {
  Layers,
  Plus,
  Camera,
  Monitor,
  Sparkles,
  CornerDownRight,
  Star,
  SlidersHorizontal,
  Trash2,
  Clock,
} from 'lucide-react';
import { getTemplatesForComposition } from '../core/sceneLayouts';
import type { MediaSourceItem, PipCorner, WireframeRect } from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';

interface SceneBarProps {
  allSources: MediaSourceItem[];
}

const PIP_CORNERS: Array<{ id: PipCorner; label: string }> = [
  { id: 'tl', label: 'TL' },
  { id: 'tr', label: 'TR' },
  { id: 'bl', label: 'BL' },
  { id: 'br', label: 'BR' },
];

const TemplateWireframeSvg: React.FC<{ rects: WireframeRect[]; active: boolean }> = ({
  rects,
  active,
}) => (
  <svg
    viewBox="0 0 160 90"
    className="w-full aspect-video rounded bg-[#0A0C0F] border border-[#262B34] overflow-hidden"
    aria-hidden="true"
  >
    {rects.map((r, i) => {
      const x = r.x * 160;
      const y = r.y * 90;
      const w = Math.max(4, r.w * 160);
      const h = Math.max(4, r.h * 90);
      const fill = r.isPip
        ? active
          ? '#E11D48'
          : '#334155'
        : r.kind === 'screen'
          ? '#1E293B'
          : '#1C2027';
      const stroke = r.isPip
        ? '#FDA4AF'
        : r.kind === 'screen'
          ? '#38BDF8'
          : active
            ? '#E11D48'
            : '#475569';
      return (
        <rect
          key={i}
          x={x}
          y={y}
          width={w}
          height={h}
          rx={r.isPip ? 3 : 2}
          fill={fill}
          stroke={stroke}
          strokeWidth={r.isPip ? 1.5 : 1}
        />
      );
    })}
  </svg>
);

export const SceneBar: React.FC<SceneBarProps> = ({ allSources }) => {
  const scenes = useBroadcastStore((s) => s.scenes);
  const activeSceneId = useBroadcastStore((s) => s.activeSceneId);
  const transitionMode = useBroadcastStore((s) => s.transitionMode);

  const setActiveScene = useBroadcastStore((s) => s.setActiveScene);
  const addLiveScene = useBroadcastStore((s) => s.addLiveScene);
  const deleteScene = useBroadcastStore((s) => s.deleteScene);
  const toggleSourceInScene = useBroadcastStore((s) => s.toggleSourceInScene);
  const promoteSourceToHero = useBroadcastStore((s) => s.promoteSourceToHero);
  const setSceneLayout = useBroadcastStore((s) => s.setSceneLayout);
  const setScenePipCorner = useBroadcastStore((s) => s.setScenePipCorner);
  const toggleAutoLayout = useBroadcastStore((s) => s.toggleAutoLayout);
  const updateSlateConfig = useBroadcastStore((s) => s.updateSlateConfig);
  const setTransitionMode = useBroadcastStore((s) => s.setTransitionMode);

  const [deckOpen, setDeckOpen] = useState(true);

  const activeScene = useMemo(
    () => scenes.find((s) => s.id === activeSceneId) || scenes[0],
    [scenes, activeSceneId]
  );

  const pinnedSources = useMemo(() => {
    if (!activeScene || activeScene.isSlate) return [];
    return activeScene.pinnedSourceIds
      .map((id) => allSources.find((s) => s.sourceId === id))
      .filter((s): s is MediaSourceItem => Boolean(s));
  }, [activeScene, allSources]);

  const camCount = pinnedSources.filter((s) => s.kind === 'camera').length;
  const scrCount = pinnedSources.filter((s) => s.kind === 'screen').length;

  const matchingTemplates = useMemo(() => {
    if (!activeScene || activeScene.isSlate) return [];
    return getTemplatesForComposition(camCount, scrCount, activeScene.pipCorner);
  }, [activeScene, camCount, scrCount]);

  const activeTemplate = matchingTemplates.find((t) => t.id === activeScene?.layoutId);
  const showPipControls = Boolean(activeTemplate?.hasPip);

  const handleAddScene = () => {
    const initialIds = allSources.slice(0, 8).map((s) => s.sourceId);
    addLiveScene(`Scene ${scenes.filter((s) => !s.isSlate).length + 1}`, initialIds, allSources);
    setDeckOpen(true);
  };

  if (!activeScene) return null;

  return (
    <div className="border-t border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C]">
      {/* Row 1: 1-Click Broadcast Scene Switcher Strip */}
      <div className="px-4 py-2 flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8B95A5] mr-1 flex items-center gap-1 shrink-0">
            <Layers className="w-3.5 h-3.5" />
            Scenes
          </span>
          {scenes.map((scene) => {
            const isActive = scene.id === activeScene.id;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => setActiveScene(scene.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors border cursor-pointer flex items-center gap-1.5 ${
                  isActive
                    ? 'border-[#E11D48] bg-[#E11D48] text-white'
                    : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#101318] text-slate-700 dark:text-[#CBD5E1] hover:border-slate-400 dark:hover:border-[#3A4252]'
                }`}
              >
                <span>{scene.name}</span>
                {!scene.isSlate && (
                  <span
                    className={`font-mono text-[10px] ${
                      isActive ? 'text-white/80' : 'text-slate-400 dark:text-[#64748B]'
                    }`}
                  >
                    {scene.pinnedSourceIds.length}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleAddScene}
            title="Add new live scene"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-dashed border-slate-300 dark:border-[#2C3340] text-xs text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white hover:border-slate-400 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Scene
          </button>
        </div>

        {/* Right Controls: Cut/Fade + Deck Collapse */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-100 dark:bg-[#0E1013] p-0.5 text-[11px]">
            {(['cut', 'fade'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setTransitionMode(mode)}
                className={`px-2 py-0.5 rounded capitalize font-medium cursor-pointer ${
                  transitionMode === mode
                    ? 'bg-white dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8]'
                    : 'text-slate-500 dark:text-[#8B95A5]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setDeckOpen((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer ${
              deckOpen
                ? 'border-slate-400 dark:border-[#3A4252] bg-slate-100 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8]'
                : 'border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Layout Deck
          </button>
        </div>
      </div>

      {/* Row 2: Active Scene Configurator (Source Pinning + Composition-Filtered Templates OR Slate Editor) */}
      {deckOpen && (
        <div className="px-4 py-3 border-t border-slate-200/80 dark:border-[#262B34] bg-slate-50/70 dark:bg-[#0F1217] space-y-3">
          {activeScene.isSlate ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-[#8B95A5] mb-1">
                  Slate Headline
                </label>
                <input
                  type="text"
                  value={activeScene.slateTitle || ''}
                  onChange={(e) =>
                    updateSlateConfig(activeScene.id, { slateTitle: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-xs text-slate-900 dark:text-[#F2F4F8]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-[#8B95A5] mb-1">
                  Subtitle Banner
                </label>
                <input
                  type="text"
                  value={activeScene.slateSubtitle || ''}
                  onChange={(e) =>
                    updateSlateConfig(activeScene.id, { slateSubtitle: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-xs text-slate-900 dark:text-[#F2F4F8]"
                />
              </div>
              {activeScene.slateKind === 'starting-soon' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-[#8B95A5] mb-1 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Countdown Timer (Seconds)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[60, 180, 300, 600].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => updateSlateConfig(activeScene.id, { countdownSec: sec })}
                        className={`px-2 py-1.5 rounded border font-mono text-[11px] cursor-pointer ${
                          activeScene.countdownSec === sec
                            ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                            : 'border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-600 dark:text-[#8B95A5]'
                        }`}
                      >
                        {sec / 60}m
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Source Pinning Bar (Distinguishes CAM vs SCR per User) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-mono uppercase text-slate-500 dark:text-[#8B95A5] mr-1">
                    Pinned ({pinnedSources.length}/8 · {camCount} CAM, {scrCount} SCR):
                  </span>
                  {allSources.length === 0 ? (
                    <span className="text-xs text-slate-500 dark:text-[#8B95A5]">
                      No active cameras or screens yet.
                    </span>
                  ) : (
                    allSources.map((src) => {
                      const isPinned = activeScene.pinnedSourceIds.includes(src.sourceId);
                      const isHero = activeScene.pinnedSourceIds[0] === src.sourceId;
                      return (
                        <div
                          key={src.sourceId}
                          className={`inline-flex items-center rounded-md border text-xs transition-colors ${
                            isPinned
                              ? src.kind === 'screen'
                                ? 'border-sky-500/60 bg-sky-500/10 text-slate-900 dark:text-[#F2F4F8]'
                                : 'border-[#E11D48]/60 bg-[#E11D48]/10 text-slate-900 dark:text-[#F2F4F8]'
                              : 'border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-500 dark:text-[#8B95A5]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleSourceInScene(activeScene.id, src.sourceId, allSources)}
                            className="inline-flex items-center gap-1.5 px-2 py-1 cursor-pointer"
                          >
                            {src.kind === 'screen' ? (
                              <Monitor className="w-3 h-3 text-sky-500 shrink-0" />
                            ) : (
                              <Camera className="w-3 h-3 text-[#E11D48] shrink-0" />
                            )}
                            <span className="font-mono text-[10px] uppercase opacity-75">
                              {src.kind === 'screen' ? 'SCR' : 'CAM'}
                            </span>
                            <span className="font-medium max-w-[140px] truncate">
                              {src.ownerName} · {src.label}
                            </span>
                          </button>
                          {isPinned && !isHero && pinnedSources.length > 1 && (
                            <button
                              type="button"
                              onClick={() => promoteSourceToHero(activeScene.id, src.sourceId)}
                              title="Promote to Hero slot"
                              className="px-1.5 py-1 border-l border-slate-200/70 dark:border-[#262B34] text-slate-400 hover:text-amber-500 cursor-pointer"
                            >
                              <Star className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Right Scene Settings: Auto-Layout + PiP Corner + Delete */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleAutoLayout(activeScene.id, allSources)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                      activeScene.autoLayout
                        ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5]'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    Auto-Layout {activeScene.autoLayout ? 'ON' : 'OFF'}
                  </button>

                  {showPipControls && (
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-slate-500 dark:text-[#8B95A5] flex items-center gap-0.5">
                        <CornerDownRight className="w-3 h-3" />
                        PiP:
                      </span>
                      <div className="flex items-center rounded border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-0.5">
                        {PIP_CORNERS.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setScenePipCorner(activeScene.id, c.id)}
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] cursor-pointer ${
                              activeScene.pipCorner === c.id
                                ? 'bg-[#E11D48] text-white'
                                : 'text-slate-500 dark:text-[#8B95A5]'
                            }`}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {scenes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteScene(activeScene.id)}
                      title="Delete this scene"
                      className="p-1 text-slate-400 hover:text-[#E11D48] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Composition-Filtered Template Picker (Strictly shows ONLY templates matching current C + S count!) */}
              {matchingTemplates.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2">
                  {matchingTemplates.map((tpl) => {
                    const isSelected = activeScene.layoutId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setSceneLayout(activeScene.id, tpl.id, false)}
                        className={`text-left p-2 rounded-md border transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[#E11D48] bg-[#E11D48]/10'
                            : 'border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] hover:border-slate-400 dark:hover:border-[#3A4252]'
                        }`}
                      >
                        <TemplateWireframeSvg rects={tpl.wireframe} active={isSelected} />
                        <div className="mt-1.5 text-[11px] font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                          {tpl.name}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-[#8B95A5] truncate">
                          {tpl.ownerPaired ? 'Owner-paired' : tpl.shortDesc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
