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

export function createDefaultVideoSettings(preset: VideoPresetId = 'meet-auto'): VideoEffectSettings {
  return {
    preset,
    ...VIDEO_PRESETS[preset].values,
    bypassRaw: false,
    applyToIso: false,
  };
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
    'local-cam-1': createDefaultVideoSettings('meet-auto'),
  },
  autoLightLiftBySourceId: {},
  audio: DEFAULT_AUDIO_EFFECTS,

  getVideoSettings: (sourceId) =>
    get().videoBySourceId[sourceId] || createDefaultVideoSettings('meet-auto'),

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
      const current = state.videoBySourceId[sourceId] || createDefaultVideoSettings('meet-auto');
      return {
        videoBySourceId: {
          ...state.videoBySourceId,
          [sourceId]: { ...current, ...patch },
        },
      };
    }),

  setAutoLightLift: (sourceId, liftPct) =>
    set((state) => ({
      autoLightLiftBySourceId: {
        ...state.autoLightLiftBySourceId,
        [sourceId]: liftPct,
      },
    })),

  updateAudioEffects: (patch) =>
    set((state) => ({
      audio: { ...state.audio, ...patch },
    })),

  resetAudioEffects: () => set({ audio: DEFAULT_AUDIO_EFFECTS }),
}));
