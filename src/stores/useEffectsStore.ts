import { create } from 'zustand';
import type { AudioEffectSettings, VideoEffectSettings, VideoPresetId } from '../core/types';

export const VIDEO_PRESETS: Record<
  VideoPresetId,
  {
    label: string;
    description: string;
    values: Omit<VideoEffectSettings, 'preset' | 'bypassRaw' | 'applyToIso'>;
  }
> = {
  natural: {
    label: 'Natural (Off)',
    description: 'Untouched camera sensor image',
    values: {
      autoLowLight: false,
      touchUp: 'off',
      brightness: 0,
      contrast: 0,
      saturation: 0,
      warmth: 0,
      vignette: false,
    },
  },
  'meet-auto': {
    label: 'Meet Auto Enhance',
    description: 'Auto low-light boost, subtle touch-up & balanced contrast',
    values: {
      autoLowLight: true,
      touchUp: 'subtle',
      brightness: 4,
      contrast: 8,
      saturation: 6,
      warmth: 4,
      vignette: false,
    },
  },
  'low-light': {
    label: 'Low-Light Rescue',
    description: 'Aggressive shadow lift for dim rooms',
    values: {
      autoLowLight: true,
      touchUp: 'subtle',
      brightness: 14,
      contrast: 10,
      saturation: 4,
      warmth: 6,
      vignette: false,
    },
  },
  'warm-studio': {
    label: 'Warm Studio',
    description: 'Broadcast warmth, studio smoothing & gentle vignette',
    values: {
      autoLowLight: true,
      touchUp: 'studio',
      brightness: 5,
      contrast: 12,
      saturation: 8,
      warmth: 14,
      vignette: true,
    },
  },
  'crisp-desk': {
    label: 'Crisp Desk / Overhead',
    description: 'High clarity & neutral white balance for hardware or whiteboards',
    values: {
      autoLowLight: false,
      touchUp: 'off',
      brightness: 4,
      contrast: 16,
      saturation: 10,
      warmth: -4,
      vignette: false,
    },
  },
};

export function createDefaultVideoSettings(preset: VideoPresetId = 'natural'): VideoEffectSettings {
  return {
    preset,
    ...VIDEO_PRESETS[preset].values,
    bypassRaw: preset === 'natural',
    applyToIso: false,
  };
}

export function isVideoEffectActive(s: VideoEffectSettings): boolean {
  if (s.bypassRaw) return false;
  return (
    s.autoLowLight ||
    s.touchUp !== 'off' ||
    s.brightness !== 0 ||
    s.contrast !== 0 ||
    s.saturation !== 0 ||
    s.warmth !== 0 ||
    s.vignette
  );
}

export const DEFAULT_AUDIO_EFFECTS: AudioEffectSettings = {
  noiseReduction: 'standard',
  highPassEnabled: true,
  noiseGateThresholdDb: -48,
  voiceClarityEq: true,
  autoLevelCompressor: true,
  rawBypass: false,
  applyToWavIso: false,
};

interface EffectsState {
  videoBySourceId: Record<string, VideoEffectSettings>;
  autoLightLiftBySourceId: Record<string, number>;
  audio: AudioEffectSettings;

  getVideoSettings: (sourceId: string) => VideoEffectSettings;
  applyVideoPreset: (sourceId: string, preset: VideoPresetId) => void;
  updateVideoSettings: (sourceId: string, patch: Partial<VideoEffectSettings>) => void;
  setAutoLightLift: (sourceId: string, liftPct: number) => void;
  updateAudioEffects: (patch: Partial<AudioEffectSettings>) => void;
  resetAudioEffects: () => void;
}

export const useEffectsStore = create<EffectsState>((set, get) => ({
  videoBySourceId: {
    'local-cam-1': createDefaultVideoSettings('natural'),
  },
  autoLightLiftBySourceId: {},
  audio: DEFAULT_AUDIO_EFFECTS,

  getVideoSettings: (sourceId) =>
    get().videoBySourceId[sourceId] || createDefaultVideoSettings('natural'),

  applyVideoPreset: (sourceId, preset) =>
    set((state) => {
      const current = state.videoBySourceId[sourceId] || createDefaultVideoSettings(preset);
      return {
        videoBySourceId: {
          ...state.videoBySourceId,
          [sourceId]: {
            ...current,
            preset,
            ...VIDEO_PRESETS[preset].values,
            bypassRaw: preset === 'natural',
          },
        },
      };
    }),

  updateVideoSettings: (sourceId, patch) =>
    set((state) => {
      const current = state.videoBySourceId[sourceId] || createDefaultVideoSettings('natural');
      const merged = { ...current, ...patch };
      // If user moves any slider/toggle while previously in natural bypass, un-bypass automatically
      const explicitBypass = typeof patch.bypassRaw === 'boolean';
      const nextBypass = explicitBypass
        ? merged.bypassRaw
        : isVideoEffectActive({ ...merged, bypassRaw: false })
        ? false
        : merged.bypassRaw;
      return {
        videoBySourceId: {
          ...state.videoBySourceId,
          [sourceId]: { ...merged, bypassRaw: nextBypass },
        },
      };
    }),

  setAutoLightLift: (sourceId, liftPct) =>
    set((state) => {
      if (state.autoLightLiftBySourceId[sourceId] === liftPct) {
        return state;
      }
      return {
        autoLightLiftBySourceId: {
          ...state.autoLightLiftBySourceId,
          [sourceId]: liftPct,
        },
      };
    }),

  updateAudioEffects: (patch) =>
    set((state) => ({
      audio: { ...state.audio, ...patch },
    })),

  resetAudioEffects: () => set({ audio: DEFAULT_AUDIO_EFFECTS }),
}));
