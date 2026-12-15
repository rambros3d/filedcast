import { create } from 'zustand';
import type {
  StreamChatConnectionState,
  StreamChatMessage,
  StreamChatPlatform,
} from '../core/types';

const MAX_STREAM_MESSAGES = 250;

interface StreamChatState {
  twitchChannel: string;
  twitchState: StreamChatConnectionState;
  twitchError: string | null;

  youtubeTarget: string;
  youtubeState: StreamChatConnectionState;
  youtubeMode: 'public-poll' | 'official-api' | null;
  youtubeError: string | null;

  messages: StreamChatMessage[];
  pinnedMessage: StreamChatMessage | null;
  chatSceneSourceEnabled: boolean;

  setTwitchStatus: (
    state: StreamChatConnectionState,
    channel?: string,
    error?: string | null
  ) => void;
  setYoutubeStatus: (
    state: StreamChatConnectionState,
    target?: string,
    error?: string | null,
    mode?: 'public-poll' | 'official-api' | null
  ) => void;
  pushMessages: (incoming: StreamChatMessage[]) => void;
  clearMessages: (platform?: StreamChatPlatform) => void;
  setPinnedMessage: (msg: StreamChatMessage | null) => void;
  pinMessageById: (id: string | null) => StreamChatMessage | null;
  setChatSceneSourceEnabled: (enabled: boolean) => void;
}

export const useStreamChatStore = create<StreamChatState>((set, get) => ({
  twitchChannel: '',
  twitchState: 'disconnected',
  twitchError: null,

  youtubeTarget: '',
  youtubeState: 'disconnected',
  youtubeMode: null,
  youtubeError: null,

  messages: [],
  pinnedMessage: null,
  chatSceneSourceEnabled: false,

  setTwitchStatus: (twitchState, channel, error = null) =>
    set((s) => ({
      twitchState,
      twitchChannel: channel !== undefined ? channel : s.twitchChannel,
      twitchError: error,
    })),

  setYoutubeStatus: (youtubeState, target, error = null, mode) =>
    set((s) => ({
      youtubeState,
      youtubeTarget: target !== undefined ? target : s.youtubeTarget,
      youtubeError: error,
      youtubeMode: mode !== undefined ? mode : s.youtubeMode,
    })),

  pushMessages: (incoming) => {
    if (incoming.length === 0) return;
    set((state) => {
      const seen = new Set(state.messages.map((m) => m.id));
      const fresh = incoming.filter((m) => !seen.has(m.id));
      if (fresh.length === 0) return state;
      const merged = [...state.messages, ...fresh];
      const trimmed =
        merged.length > MAX_STREAM_MESSAGES
          ? merged.slice(merged.length - MAX_STREAM_MESSAGES)
          : merged;
      return { messages: trimmed };
    });
  },

  clearMessages: (platform) =>
    set((state) => ({
      messages: platform ? state.messages.filter((m) => m.platform !== platform) : [],
      pinnedMessage:
        platform && state.pinnedMessage?.platform !== platform ? state.pinnedMessage : null,
    })),

  setPinnedMessage: (pinnedMessage) => set({ pinnedMessage }),

  pinMessageById: (id) => {
    if (!id) {
      set({ pinnedMessage: null });
      return null;
    }
    const found = get().messages.find((m) => m.id === id) || null;
    if (found) {
      set({ pinnedMessage: found });
    }
    return found;
  },

  setChatSceneSourceEnabled: (chatSceneSourceEnabled) => set({ chatSceneSourceEnabled }),
}));
