import { create } from 'zustand';

interface DirectorState {
  /** Per-stream blanking: keeps layout slot geometry intact while rendering blank black in Studio/Program/RTMP */
  blankedSourceIds: Record<string, boolean>;
  /** Host-controlled audio mute per remote peerId */
  mutedPeerIds: Record<string, boolean>;
  /** Host-controlled gain multiplier per remote peerId (0.0 .. 2.0, default 1.0 = 100%) */
  peerVolumes: Record<string, number>;
  /** Host-only headphone solo cueing set (never mutes live Program Master or Mix-Minus) */
  soloedPeerIds: Record<string, boolean>;

  toggleBlankSource: (sourceId: string) => void;
  setSourceBlanked: (sourceId: string, blanked: boolean) => void;
  togglePeerMuted: (peerId: string) => void;
  setPeerMuted: (peerId: string, muted: boolean) => void;
  setPeerVolume: (peerId: string, volume: number) => void;
  togglePeerSolo: (peerId: string) => void;
  clearAllSolo: () => void;
  clearPeerOverrides: (peerId: string, sourceIds?: string[]) => void;
  resetAll: () => void;
}

export const useDirectorStore = create<DirectorState>((set) => ({
  blankedSourceIds: {},
  mutedPeerIds: {},
  peerVolumes: {},
  soloedPeerIds: {},

  toggleBlankSource: (sourceId) =>
    set((state) => ({
      blankedSourceIds: {
        ...state.blankedSourceIds,
        [sourceId]: !state.blankedSourceIds[sourceId],
      },
    })),

  setSourceBlanked: (sourceId, blanked) =>
    set((state) => ({
      blankedSourceIds: {
        ...state.blankedSourceIds,
        [sourceId]: blanked,
      },
    })),

  togglePeerMuted: (peerId) =>
    set((state) => ({
      mutedPeerIds: {
        ...state.mutedPeerIds,
        [peerId]: !state.mutedPeerIds[peerId],
      },
    })),

  setPeerMuted: (peerId, muted) =>
    set((state) => ({
      mutedPeerIds: {
        ...state.mutedPeerIds,
        [peerId]: muted,
      },
    })),

  setPeerVolume: (peerId, volume) =>
    set((state) => ({
      peerVolumes: {
        ...state.peerVolumes,
        [peerId]: Math.max(0, Math.min(2, Math.round(volume * 100) / 100)),
      },
    })),

  togglePeerSolo: (peerId) =>
    set((state) => {
      const next = { ...state.soloedPeerIds };
      if (next[peerId]) {
        delete next[peerId];
      } else {
        next[peerId] = true;
      }
      return { soloedPeerIds: next };
    }),

  clearAllSolo: () => set({ soloedPeerIds: {} }),

  clearPeerOverrides: (peerId, sourceIds = []) =>
    set((state) => {
      const nextMuted = { ...state.mutedPeerIds };
      const nextVol = { ...state.peerVolumes };
      const nextSolo = { ...state.soloedPeerIds };
      const nextBlanked = { ...state.blankedSourceIds };
      delete nextMuted[peerId];
      delete nextVol[peerId];
      delete nextSolo[peerId];
      for (const sid of sourceIds) {
        delete nextBlanked[sid];
      }
      return {
        mutedPeerIds: nextMuted,
        peerVolumes: nextVol,
        soloedPeerIds: nextSolo,
        blankedSourceIds: nextBlanked,
      };
    }),

  resetAll: () =>
    set({
      blankedSourceIds: {},
      mutedPeerIds: {},
      peerVolumes: {},
      soloedPeerIds: {},
    }),
}));
