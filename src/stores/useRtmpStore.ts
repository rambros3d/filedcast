import { create } from 'zustand';
import type { RtmpPlatform, RtmpTarget } from '../core/types';

export const RTMP_PLATFORM_DEFAULTS: Record<RtmpPlatform, { label: string; rtmpUrl: string }> = {
  YouTube: { label: 'YouTube Live', rtmpUrl: 'rtmp://a.rtmp.youtube.com/live2' },
  Twitch: { label: 'Twitch Ingest', rtmpUrl: 'rtmp://live.twitch.tv/app' },
  Kick: { label: 'Kick Live', rtmpUrl: 'rtmps://fa723fc1b171.global-contribute.live-video.net/app' },
  Custom: { label: 'Custom RTMP', rtmpUrl: 'rtmp://localhost:1935/live' },
};

interface RtmpState {
  targets: RtmpTarget[];
  videoBitrateKbps: number;
  recordProgramMaster: boolean;
  isLive: boolean;
  ffmpegAvailable: boolean | null;
  bridgeStatusMessage: string | null;

  addTarget: (target: Omit<RtmpTarget, 'id' | 'status'>) => void;
  removeTarget: (id: string) => void;
  toggleTargetEnabled: (id: string) => void;
  setVideoBitrateKbps: (kbps: number) => void;
  setRecordProgramMaster: (v: boolean) => void;
  setLiveState: (isLive: boolean, message?: string | null) => void;
  setFfmpegAvailable: (available: boolean) => void;
}

export const useRtmpStore = create<RtmpState>((set) => ({
  targets: [],
  videoBitrateKbps: 4500,
  recordProgramMaster: true,
  isLive: false,
  ffmpegAvailable: null,
  bridgeStatusMessage: null,

  addTarget: (target) =>
    set((state) => ({
      targets: [
        ...state.targets,
        {
          ...target,
          id: `rtmp-${crypto.randomUUID().slice(0, 6)}`,
          status: 'idle',
        },
      ],
    })),

  removeTarget: (id) =>
    set((state) => ({
      targets: state.targets.filter((t) => t.id !== id),
    })),

  toggleTargetEnabled: (id) =>
    set((state) => ({
      targets: state.targets.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t)),
    })),

  setVideoBitrateKbps: (kbps) => set({ videoBitrateKbps: kbps }),
  setRecordProgramMaster: (v) => set({ recordProgramMaster: v }),
  setLiveState: (isLive, message = null) =>
    set((state) => ({
      isLive,
      bridgeStatusMessage: message,
      targets: state.targets.map((t) => ({
        ...t,
        status: isLive && t.enabled ? 'streaming' : 'idle',
      })),
    })),
  setFfmpegAvailable: (available) => set({ ffmpegAvailable: available }),
}));
