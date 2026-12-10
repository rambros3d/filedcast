import React, { useEffect, useState } from 'react';
import { Sliders, Sun, Volume2, RotateCcw, Eye, Sparkles } from 'lucide-react';
import type { MediaSourceItem, VideoPresetId } from '../core/types';
import { VIDEO_PRESETS, useEffectsStore } from '../stores/useEffectsStore';

interface EffectsPanelProps {
  localCameras: MediaSourceItem[];
  compact?: boolean;
}

const PRESET_ORDER: VideoPresetId[] = [
  'meet-auto',
  'low-light',
  'warm-studio',
  'crisp-desk',
  'natural',
];

export const EffectsPanel: React.FC<EffectsPanelProps> = ({ localCameras, compact = false }) => {
  const [selectedSourceId, setSelectedSourceId] = useState<string>(
    localCameras[0]?.sourceId || 'local-cam-1'
  );

  useEffect(() => {
    if (localCameras.length > 0 && !localCameras.some((c) => c.sourceId === selectedSourceId)) {
      setSelectedSourceId(localCameras[0].sourceId);
    }
  }, [localCameras, selectedSourceId]);

  const videoBySourceId = useEffectsStore((s) => s.videoBySourceId);
  const autoLightLiftBySourceId = useEffectsStore((s) => s.autoLightLiftBySourceId);
  const audio = useEffectsStore((s) => s.audio);
  const applyVideoPreset = useEffectsStore((s) => s.applyVideoPreset);
  const updateVideoSettings = useEffectsStore((s) => s.updateVideoSettings);
  const updateAudioEffects = useEffectsStore((s) => s.updateAudioEffects);
  const resetAudioEffects = useEffectsStore((s) => s.resetAudioEffects);

  const settings = videoBySourceId[selectedSourceId] || {
    preset: 'meet-auto' as VideoPresetId,
    ...VIDEO_PRESETS['meet-auto'].values,
    bypassRaw: false,
    applyToIso: false,
  };
  const liveLiftPct = autoLightLiftBySourceId[selectedSourceId] || 0;

  return (
    <div className="space-y-5">
      {/* Header Explanation */}
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-200 dark:border-[#262B34]">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#F2F4F8] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#E11D48]" />
            On-Device Enhancement
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-0.5 leading-snug">
            Processed 100% locally on your device before transmission. Zero Host CPU overhead.
          </p>
        </div>
      </div>

      {/* SECTION 1: LOCAL CAMERA ENHANCEMENT */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-[#E2E8F0] flex items-center gap-1.5">
            <Sun className="w-3.5 h-3.5 text-slate-500" />
            Camera Enhancement
          </span>
          <button
            type="button"
            onClick={() => updateVideoSettings(selectedSourceId, { bypassRaw: !settings.bypassRaw })}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
              settings.bypassRaw
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                : 'border-slate-300 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Eye className="w-3 h-3" />
            {settings.bypassRaw ? 'Viewing Raw' : 'Compare Raw'}
          </button>
        </div>

        {/* Multi-Camera Selector (shown when user has >1 local camera) */}
        {localCameras.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {localCameras.map((cam) => (
              <button
                key={cam.sourceId}
                type="button"
                onClick={() => setSelectedSourceId(cam.sourceId)}
                className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                  cam.sourceId === selectedSourceId
                    ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                    : 'border-slate-300 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5]'
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>
        )}

        {/* 1-Click Meet-Style Presets */}
        <div className={`grid gap-1.5 ${compact ? 'grid-cols-2' : 'grid-cols-2'}`}>
          {PRESET_ORDER.map((presetId) => {
            const p = VIDEO_PRESETS[presetId];
            const active = settings.preset === presetId && !settings.bypassRaw;
            return (
              <button
                key={presetId}
                type="button"
                onClick={() => applyVideoPreset(selectedSourceId, presetId)}
                className={`text-left px-2.5 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                  active
                    ? 'border-[#E11D48] bg-[#E11D48]/10 text-slate-900 dark:text-[#F2F4F8]'
                    : 'border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#101318] text-slate-700 dark:text-[#CBD5E1] hover:border-slate-400 dark:hover:border-[#3A4252]'
                }`}
              >
                <div className="font-medium truncate">{p.label}</div>
              </button>
            );
          })}
        </div>

        {/* Auto Low-Light Toggle + Live Telemetry */}
        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#101318]">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8]">
              Auto Low-Light Boost
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#8B95A5]">
              {settings.autoLowLight && !settings.bypassRaw
                ? liveLiftPct > 0
                  ? `Active · +${liveLiftPct}% luminance lift`
                  : 'Monitoring ambient room light'
                : 'Disabled'}
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoLowLight}
            onChange={(e) =>
              updateVideoSettings(selectedSourceId, {
                autoLowLight: e.target.checked,
                bypassRaw: false,
              })
            }
            aria-label="Auto low-light boost"
            className="w-4 h-4 accent-[#E11D48] cursor-pointer"
          />
        </div>

        {/* Touch-Up Mode */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-700 dark:text-[#CBD5E1]">Portrait Touch-Up</span>
            <span className="font-mono text-slate-500 dark:text-[#8B95A5] uppercase">
              {settings.touchUp}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-100 dark:bg-[#0E1013]">
            {(['off', 'subtle', 'studio'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() =>
                  updateVideoSettings(selectedSourceId, { touchUp: mode, bypassRaw: false })
                }
                className={`py-1 rounded text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                  settings.touchUp === mode
                    ? 'bg-white dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                    : 'text-slate-600 dark:text-[#8B95A5]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* Fine-Tune Sliders */}
        <div className="space-y-2.5 pt-1">
          {(
            [
              { key: 'brightness', label: 'Brightness', min: -40, max: 40 },
              { key: 'contrast', label: 'Contrast', min: -30, max: 40 },
              { key: 'saturation', label: 'Saturation', min: -50, max: 50 },
              { key: 'warmth', label: 'Warmth', min: -30, max: 30 },
            ] as const
          ).map((slider) => {
            const val = settings[slider.key];
            return (
              <div key={slider.key} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-700 dark:text-[#CBD5E1]">{slider.label}</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-[#8B95A5]">
                    {val > 0 ? `+${val}` : val}
                  </span>
                </div>
                <input
                  type="range"
                  min={slider.min}
                  max={slider.max}
                  value={val}
                  onChange={(e) =>
                    updateVideoSettings(selectedSourceId, {
                      [slider.key]: Number(e.target.value),
                      bypassRaw: false,
                    })
                  }
                  className="w-full h-1.5 rounded-lg appearance-none bg-slate-200 dark:bg-[#262B34] accent-[#E11D48] cursor-pointer"
                />
              </div>
            );
          })}
        </div>

        {/* Vignette & ISO Baking */}
        <div className="space-y-1.5 pt-1">
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
            <span>Subtle Studio Vignette</span>
            <input
              type="checkbox"
              checked={settings.vignette}
              onChange={(e) =>
                updateVideoSettings(selectedSourceId, { vignette: e.target.checked, bypassRaw: false })
              }
              className="w-4 h-4 accent-[#E11D48]"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
            <span>Apply Video Look to Local ISO</span>
            <input
              type="checkbox"
              checked={settings.applyToIso}
              onChange={(e) =>
                updateVideoSettings(selectedSourceId, { applyToIso: e.target.checked })
              }
              className="w-4 h-4 accent-[#E11D48]"
            />
          </label>
        </div>
      </div>

      {/* SECTION 2: LOCAL AUDIO DSP CHAIN */}
      <div className="pt-4 border-t border-slate-200 dark:border-[#262B34] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800 dark:text-[#E2E8F0] flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-slate-500" />
            Local Voice DSP
          </span>
          <button
            type="button"
            onClick={resetAudioEffects}
            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>

        {/* Background Noise Reduction */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-700 dark:text-[#CBD5E1]">
              Background Noise Reduction
            </span>
            <span className="font-mono text-slate-500 dark:text-[#8B95A5] uppercase">
              {audio.rawBypass ? 'BYPASSED' : audio.noiseReduction}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-100 dark:bg-[#0E1013]">
            {(['off', 'standard', 'strong'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => updateAudioEffects({ noiseReduction: lvl, rawBypass: false })}
                className={`py-1 rounded text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                  audio.noiseReduction === lvl && !audio.rawBypass
                    ? 'bg-white dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                    : 'text-slate-600 dark:text-[#8B95A5]'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {/* Noise Gate Threshold */}
        {audio.noiseReduction !== 'off' && !audio.rawBypass && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-700 dark:text-[#CBD5E1] flex items-center gap-1">
                <Sliders className="w-3 h-3 text-slate-400" />
                Noise Gate Threshold
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-[#8B95A5]">
                {audio.noiseGateThresholdDb} dBFS
              </span>
            </div>
            <input
              type="range"
              min={-60}
              max={-25}
              value={audio.noiseGateThresholdDb}
              onChange={(e) =>
                updateAudioEffects({ noiseGateThresholdDb: Number(e.target.value) })
              }
              className="w-full h-1.5 rounded-lg appearance-none bg-slate-200 dark:bg-[#262B34] accent-[#E11D48] cursor-pointer"
            />
          </div>
        )}

        {/* Audio DSP Switches */}
        <div className="space-y-2">
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
            <span>80Hz High-Pass Rumble Filter</span>
            <input
              type="checkbox"
              checked={audio.highPassEnabled && !audio.rawBypass}
              onChange={(e) =>
                updateAudioEffects({ highPassEnabled: e.target.checked, rawBypass: false })
              }
              className="w-4 h-4 accent-[#E11D48]"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
            <span>Studio Voice Clarity EQ</span>
            <input
              type="checkbox"
              checked={audio.voiceClarityEq && !audio.rawBypass}
              onChange={(e) =>
                updateAudioEffects({ voiceClarityEq: e.target.checked, rawBypass: false })
              }
              className="w-4 h-4 accent-[#E11D48]"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
            <span>Auto-Leveler & Limiter</span>
            <input
              type="checkbox"
              checked={audio.autoLevelCompressor && !audio.rawBypass}
              onChange={(e) =>
                updateAudioEffects({ autoLevelCompressor: e.target.checked, rawBypass: false })
              }
              className="w-4 h-4 accent-[#E11D48]"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer pt-1 border-t border-slate-200/70 dark:border-[#262B34]">
            <span>Raw XLR Bypass (Disable DSP)</span>
            <input
              type="checkbox"
              checked={audio.rawBypass}
              onChange={(e) => updateAudioEffects({ rawBypass: e.target.checked })}
              className="w-4 h-4 accent-amber-500"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
            <span>Bake Audio DSP into 48kHz WAV ISO</span>
            <input
              type="checkbox"
              checked={audio.applyToWavIso}
              onChange={(e) => updateAudioEffects({ applyToWavIso: e.target.checked })}
              className="w-4 h-4 accent-[#E11D48]"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
