import { create } from 'zustand';
import type {
  RtmpPlatform,
  RtmpTarget,
  ScheduledBroadcast,
  StreamAccount,
  StreamLatencyPreference,
  StreamPrivacyStatus,
} from '../core/types';
import {
  createYoutubeAccountBroadcast,
  disconnectYoutubeOAuthAccount,
  fetchYoutubeAccountBroadcasts,
  fetchYoutubeOAuthStatus,
  fetchYoutubePublicScheduledStreams,
  resolveYoutubeAccountIngest,
  type YoutubeOAuthAccountSummary,
} from '../engine/youtubeAccountsClient';

const STORAGE_KEY_ACCOUNTS = 'fieldcast_stream_accounts_v2';
const STORAGE_KEY_LOCAL_BROADCASTS = 'fieldcast_local_broadcasts_v2';

export const RTMP_PLATFORM_DEFAULTS: Record<
  RtmpPlatform,
  { label: string; rtmpUrl: string; description: string }
> = {
  YouTube: {
    label: 'YouTube Live',
    rtmpUrl: 'rtmp://a.rtmp.youtube.com/live2',
    description: 'Connect via Google OAuth or paste a manual stream key',
  },
  Twitch: {
    label: 'Twitch',
    rtmpUrl: 'rtmp://live.twitch.tv/app',
    description: 'Stream directly to any Twitch ingest endpoint',
  },
  Kick: {
    label: 'Kick',
    rtmpUrl: 'rtmps://fa723fc1b171.global-contribute.live-video.net/app',
    description: 'Low-latency RTMPS ingest for Kick channels',
  },
  Custom: {
    label: 'Custom RTMP',
    rtmpUrl: 'rtmp://localhost:1935/live',
    description: 'Any RTMP or RTMPS server, Restream, or self-hosted relay',
  },
};

function loadPersistedManualAccounts(): StreamAccount[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ACCOUNTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is StreamAccount =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as StreamAccount).id === 'string' &&
          typeof (item as StreamAccount).label === 'string' &&
          (item as StreamAccount).authMode === 'manual'
      )
      .map((a) => ({
        ...a,
        status: 'idle' as const,
        errorMessage: undefined,
      }));
  } catch {
    return [];
  }
}

function savePersistedManualAccounts(accounts: StreamAccount[]): void {
  if (typeof window === 'undefined') return;
  try {
    const manuals = accounts
      .filter((a) => a.authMode === 'manual')
      .map((a) => ({ ...a, status: 'idle', errorMessage: undefined }));
    localStorage.setItem(STORAGE_KEY_ACCOUNTS, JSON.stringify(manuals));
  } catch {
    // ignore storage quota restrictions
  }
}

function loadPersistedLocalBroadcasts(): Record<string, ScheduledBroadcast[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LOCAL_BROADCASTS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, ScheduledBroadcast[]>;
  } catch {
    return {};
  }
}

function savePersistedLocalBroadcasts(map: Record<string, ScheduledBroadcast[]>): void {
  if (typeof window === 'undefined') return;
  try {
    const localOnly: Record<string, ScheduledBroadcast[]> = {};
    for (const [accId, list] of Object.entries(map)) {
      const locals = list.filter((b) => b.source === 'local');
      if (locals.length > 0) localOnly[accId] = locals;
    }
    localStorage.setItem(STORAGE_KEY_LOCAL_BROADCASTS, JSON.stringify(localOnly));
  } catch {
    // ignore storage quota restrictions
  }
}

function toLegacyTarget(account: StreamAccount, broadcasts: ScheduledBroadcast[]): RtmpTarget {
  const selected = account.selectedBroadcastId
    ? broadcasts.find((b) => b.id === account.selectedBroadcastId)
    : undefined;
  return {
    id: account.id,
    platform: account.platform,
    label: selected ? `${account.label} — ${selected.title}` : account.label,
    rtmpUrl: selected?.rtmpUrlOverride || account.rtmpUrl,
    streamKey: selected?.streamKeyOverride || account.streamKey,
    enabled: account.enabled,
    status: account.status,
    errorMessage: account.errorMessage,
  };
}

function deriveTargets(
  accounts: StreamAccount[],
  broadcastsByAccountId: Record<string, ScheduledBroadcast[]>
): RtmpTarget[] {
  return accounts.map((acc) => toLegacyTarget(acc, broadcastsByAccountId[acc.id] || []));
}

interface RtmpState {
  accounts: StreamAccount[];
  broadcastsByAccountId: Record<string, ScheduledBroadcast[]>;
  broadcastLoadingByAccountId: Record<string, boolean>;
  broadcastLoadedOnceByAccountId: Record<string, boolean>;
  broadcastErrorByAccountId: Record<string, string | null>;
  youtubeOAuthConfigured: boolean;
  youtubeOAuthRedirectUri: string;
  /** Derived flat targets list for compatibility with legacy readers */
  targets: RtmpTarget[];
  videoBitrateKbps: number;
  recordProgramMaster: boolean;
  isLive: boolean;
  ffmpegAvailable: boolean | null;
  bridgeStatusMessage: string | null;

  // Account management
  addManualAccount: (input: {
    platform: RtmpPlatform;
    label: string;
    rtmpUrl: string;
    streamKey: string;
    channelHandle?: string;
    enabled?: boolean;
  }) => StreamAccount;
  updateManualAccount: (
    accountId: string,
    patch: Partial<Pick<StreamAccount, 'label' | 'rtmpUrl' | 'streamKey' | 'channelHandle'>>
  ) => void;
  removeAccount: (accountId: string) => Promise<void>;
  toggleAccountEnabled: (accountId: string) => void;
  selectBroadcastForAccount: (accountId: string, broadcastId: string | null) => void;

  // YouTube OAuth sync & broadcast actions
  syncYoutubeOAuthAccounts: () => Promise<void>;
  mergeYoutubeOAuthSummaries: (summaries: YoutubeOAuthAccountSummary[]) => void;
  loadBroadcastsForAccount: (accountId: string) => Promise<void>;
  createBroadcastForAccount: (
    accountId: string,
    input: {
      title: string;
      description?: string;
      privacyStatus: StreamPrivacyStatus;
      scheduledStartTime?: string | null;
      latencyPreference?: StreamLatencyPreference;
      streamKeyOverride?: string;
    }
  ) => Promise<ScheduledBroadcast>;
  removeLocalBroadcast: (accountId: string, broadcastId: string) => void;

  // Resolve armed accounts into concrete RTMP targets right before Go Live
  resolveArmedTargetsForBroadcast: () => Promise<RtmpTarget[]>;

  // Global broadcast settings
  setVideoBitrateKbps: (kbps: number) => void;
  setRecordProgramMaster: (v: boolean) => void;
  setLiveState: (isLive: boolean, message?: string | null) => void;
  setTargetError: (accountId: string, message: string) => void;
  setFfmpegAvailable: (available: boolean) => void;
}

const initialManualAccounts = loadPersistedManualAccounts();
const initialLocalBroadcasts = loadPersistedLocalBroadcasts();

export const useRtmpStore = create<RtmpState>((set, get) => ({
  accounts: initialManualAccounts,
  broadcastsByAccountId: initialLocalBroadcasts,
  broadcastLoadingByAccountId: {},
  broadcastLoadedOnceByAccountId: {},
  broadcastErrorByAccountId: {},
  youtubeOAuthConfigured: false,
  youtubeOAuthRedirectUri: '',
  targets: deriveTargets(initialManualAccounts, initialLocalBroadcasts),
  videoBitrateKbps: 4500,
  recordProgramMaster: true,
  isLive: false,
  ffmpegAvailable: null,
  bridgeStatusMessage: null,

  addManualAccount: (input) => {
    const cleanHandle = input.channelHandle?.trim() || undefined;
    const newAccount: StreamAccount = {
      id: `acc-${crypto.randomUUID().slice(0, 8)}`,
      platform: input.platform,
      authMode: 'manual',
      label: input.label.trim(),
      channelHandle: cleanHandle,
      rtmpUrl: input.rtmpUrl.trim(),
      streamKey: input.streamKey.trim(),
      enabled: input.enabled ?? true,
      selectedBroadcastId: null,
      status: 'idle',
      createdAt: Date.now(),
    };
    set((state) => {
      const nextAccounts = [...state.accounts, newAccount];
      savePersistedManualAccounts(nextAccounts);
      return {
        accounts: nextAccounts,
        targets: deriveTargets(nextAccounts, state.broadcastsByAccountId),
      };
    });
    return newAccount;
  },

  updateManualAccount: (accountId, patch) => {
    set((state) => {
      const normalizedPatch = {
        ...patch,
        ...(patch.channelHandle !== undefined
          ? { channelHandle: patch.channelHandle.trim() || undefined }
          : {}),
      };
      const nextAccounts = state.accounts.map((acc) =>
        acc.id === accountId && acc.authMode === 'manual' ? { ...acc, ...normalizedPatch } : acc
      );
      savePersistedManualAccounts(nextAccounts);
      return {
        accounts: nextAccounts,
        targets: deriveTargets(nextAccounts, state.broadcastsByAccountId),
      };
    });
  },

  removeAccount: async (accountId) => {
    const existing = get().accounts.find((a) => a.id === accountId);
    if (existing?.authMode === 'oauth') {
      try {
        await disconnectYoutubeOAuthAccount(accountId);
      } catch {
        // Still remove from client state even if server session expired
      }
    }
    set((state) => {
      const nextAccounts = state.accounts.filter((a) => a.id !== accountId);
      const nextBroadcasts = { ...state.broadcastsByAccountId };
      delete nextBroadcasts[accountId];
      savePersistedManualAccounts(nextAccounts);
      savePersistedLocalBroadcasts(nextBroadcasts);
      return {
        accounts: nextAccounts,
        broadcastsByAccountId: nextBroadcasts,
        targets: deriveTargets(nextAccounts, nextBroadcasts),
      };
    });
  },

  toggleAccountEnabled: (accountId) => {
    set((state) => {
      const nextAccounts = state.accounts.map((a) =>
        a.id === accountId ? { ...a, enabled: !a.enabled } : a
      );
      savePersistedManualAccounts(nextAccounts);
      return {
        accounts: nextAccounts,
        targets: deriveTargets(nextAccounts, state.broadcastsByAccountId),
      };
    });
  },

  selectBroadcastForAccount: (accountId, broadcastId) => {
    set((state) => {
      const nextAccounts = state.accounts.map((a) =>
        a.id === accountId ? { ...a, selectedBroadcastId: broadcastId } : a
      );
      savePersistedManualAccounts(nextAccounts);
      return {
        accounts: nextAccounts,
        targets: deriveTargets(nextAccounts, state.broadcastsByAccountId),
      };
    });
  },

  mergeYoutubeOAuthSummaries: (summaries) => {
    set((state) => {
      const existingById = new Map(state.accounts.map((a) => [a.id, a]));
      const manualAccounts = state.accounts.filter((a) => a.authMode !== 'oauth');

      const oauthAccounts: StreamAccount[] = summaries.map((s) => {
        const prev = existingById.get(s.id);
        return {
          id: s.id,
          platform: 'YouTube',
          authMode: 'oauth',
          label: s.channelTitle,
          channelId: s.channelId,
          channelHandle: s.channelHandle,
          avatarUrl: s.avatarUrl,
          email: s.email,
          rtmpUrl: RTMP_PLATFORM_DEFAULTS.YouTube.rtmpUrl,
          streamKey: '',
          enabled: prev ? prev.enabled : true,
          selectedBroadcastId: prev ? prev.selectedBroadcastId : null,
          status: prev ? prev.status : 'idle',
          errorMessage: prev?.errorMessage,
          createdAt: prev ? prev.createdAt : s.connectedAt,
        };
      });

      const nextAccounts = [...oauthAccounts, ...manualAccounts];
      return {
        accounts: nextAccounts,
        targets: deriveTargets(nextAccounts, state.broadcastsByAccountId),
      };
    });
  },

  syncYoutubeOAuthAccounts: async () => {
    const status = await fetchYoutubeOAuthStatus();
    set({
      youtubeOAuthConfigured: status.configured,
      youtubeOAuthRedirectUri: status.redirectUri,
    });
    get().mergeYoutubeOAuthSummaries(status.accounts);
  },

  loadBroadcastsForAccount: async (accountId) => {
    const account = get().accounts.find((a) => a.id === accountId);
    if (!account) return;

    const canFetchOAuth = account.authMode === 'oauth';
    const canFetchPublicHandle =
      account.authMode === 'manual' &&
      account.platform === 'YouTube' &&
      Boolean(account.channelHandle?.trim());

    if (!canFetchOAuth && !canFetchPublicHandle) return;

    set((state) => ({
      broadcastLoadingByAccountId: { ...state.broadcastLoadingByAccountId, [accountId]: true },
      broadcastErrorByAccountId: { ...state.broadcastErrorByAccountId, [accountId]: null },
    }));

    try {
      if (canFetchOAuth) {
        const broadcasts = await fetchYoutubeAccountBroadcasts(accountId);
        set((state) => {
          const nextMap = { ...state.broadcastsByAccountId, [accountId]: broadcasts };
          const currentAcc = state.accounts.find((a) => a.id === accountId);
          const validSelected =
            currentAcc?.selectedBroadcastId &&
            broadcasts.some((b) => b.id === currentAcc.selectedBroadcastId)
              ? currentAcc.selectedBroadcastId
              : null;
          const nextAccounts = state.accounts.map((a) =>
            a.id === accountId ? { ...a, selectedBroadcastId: validSelected } : a
          );
          return {
            accounts: nextAccounts,
            broadcastsByAccountId: nextMap,
            broadcastLoadingByAccountId: {
              ...state.broadcastLoadingByAccountId,
              [accountId]: false,
            },
            broadcastLoadedOnceByAccountId: {
              ...state.broadcastLoadedOnceByAccountId,
              [accountId]: true,
            },
            targets: deriveTargets(nextAccounts, nextMap),
          };
        });
      } else if (canFetchPublicHandle && account.channelHandle) {
        const result = await fetchYoutubePublicScheduledStreams(accountId, account.channelHandle);
        set((state) => {
          const existingLocals = (state.broadcastsByAccountId[accountId] || []).filter(
            (b) => b.source === 'local'
          );
          const merged = [...result.broadcasts, ...existingLocals];
          const nextMap = { ...state.broadcastsByAccountId, [accountId]: merged };
          const currentAcc = state.accounts.find((a) => a.id === accountId);
          const validSelected =
            currentAcc?.selectedBroadcastId &&
            merged.some((b) => b.id === currentAcc.selectedBroadcastId)
              ? currentAcc.selectedBroadcastId
              : null;
          const nextAccounts = state.accounts.map((a) =>
            a.id === accountId
              ? {
                  ...a,
                  selectedBroadcastId: validSelected,
                  channelHandle: result.channelHandle || a.channelHandle,
                  avatarUrl: a.avatarUrl || result.avatarUrl,
                }
              : a
          );
          savePersistedManualAccounts(nextAccounts);
          return {
            accounts: nextAccounts,
            broadcastsByAccountId: nextMap,
            broadcastLoadingByAccountId: {
              ...state.broadcastLoadingByAccountId,
              [accountId]: false,
            },
            broadcastLoadedOnceByAccountId: {
              ...state.broadcastLoadedOnceByAccountId,
              [accountId]: true,
            },
            targets: deriveTargets(nextAccounts, nextMap),
          };
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load YouTube broadcasts.';
      set((state) => ({
        broadcastLoadingByAccountId: { ...state.broadcastLoadingByAccountId, [accountId]: false },
        broadcastLoadedOnceByAccountId: {
          ...state.broadcastLoadedOnceByAccountId,
          [accountId]: true,
        },
        broadcastErrorByAccountId: { ...state.broadcastErrorByAccountId, [accountId]: msg },
      }));
    }
  },

  createBroadcastForAccount: async (accountId, input) => {
    const account = get().accounts.find((a) => a.id === accountId);
    if (!account) {
      throw new Error('Selected stream account no longer exists.');
    }

    if (account.authMode === 'oauth') {
      set((state) => ({
        broadcastLoadingByAccountId: { ...state.broadcastLoadingByAccountId, [accountId]: true },
        broadcastErrorByAccountId: { ...state.broadcastErrorByAccountId, [accountId]: null },
      }));
      try {
        const created = await createYoutubeAccountBroadcast(accountId, {
          title: input.title,
          description: input.description,
          privacyStatus: input.privacyStatus,
          scheduledStartTime: input.scheduledStartTime,
          latencyPreference: input.latencyPreference,
        });
        set((state) => {
          const prev = state.broadcastsByAccountId[accountId] || [];
          const nextMap = { ...state.broadcastsByAccountId, [accountId]: [created, ...prev] };
          const nextAccounts = state.accounts.map((a) =>
            a.id === accountId ? { ...a, enabled: true, selectedBroadcastId: created.id } : a
          );
          return {
            accounts: nextAccounts,
            broadcastsByAccountId: nextMap,
            broadcastLoadingByAccountId: {
              ...state.broadcastLoadingByAccountId,
              [accountId]: false,
            },
            targets: deriveTargets(nextAccounts, nextMap),
          };
        });
        return created;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create YouTube broadcast.';
        set((state) => ({
          broadcastLoadingByAccountId: {
            ...state.broadcastLoadingByAccountId,
            [accountId]: false,
          },
          broadcastErrorByAccountId: { ...state.broadcastErrorByAccountId, [accountId]: msg },
        }));
        throw err;
      }
    }

    // Local scheduled stream preset for Manual RTMP accounts
    const overrideKey = input.streamKeyOverride?.trim() || '';
    const created: ScheduledBroadcast = {
      id: `local-${crypto.randomUUID().slice(0, 8)}`,
      accountId,
      source: 'local',
      title: input.title.trim(),
      description: (input.description || '').trim(),
      privacyStatus: input.privacyStatus,
      scheduledStartTime: input.scheduledStartTime || null,
      lifeCycleStatus: 'local',
      streamKeyOverride: overrideKey || null,
      maskedKey: overrideKey ? `••••${overrideKey.slice(-4)}` : null,
    };

    set((state) => {
      const prev = state.broadcastsByAccountId[accountId] || [];
      const nextMap = { ...state.broadcastsByAccountId, [accountId]: [created, ...prev] };
      const nextAccounts = state.accounts.map((a) =>
        a.id === accountId ? { ...a, enabled: true, selectedBroadcastId: created.id } : a
      );
      savePersistedManualAccounts(nextAccounts);
      savePersistedLocalBroadcasts(nextMap);
      return {
        accounts: nextAccounts,
        broadcastsByAccountId: nextMap,
        targets: deriveTargets(nextAccounts, nextMap),
      };
    });
    return created;
  },

  removeLocalBroadcast: (accountId, broadcastId) => {
    set((state) => {
      const prev = state.broadcastsByAccountId[accountId] || [];
      const filtered = prev.filter((b) => b.id !== broadcastId);
      const nextMap = { ...state.broadcastsByAccountId, [accountId]: filtered };
      const nextAccounts = state.accounts.map((a) =>
        a.id === accountId && a.selectedBroadcastId === broadcastId
          ? { ...a, selectedBroadcastId: null }
          : a
      );
      savePersistedManualAccounts(nextAccounts);
      savePersistedLocalBroadcasts(nextMap);
      return {
        accounts: nextAccounts,
        broadcastsByAccountId: nextMap,
        targets: deriveTargets(nextAccounts, nextMap),
      };
    });
  },

  resolveArmedTargetsForBroadcast: async () => {
    const state = get();
    const armed = state.accounts.filter((a) => a.enabled);
    if (armed.length === 0) {
      throw new Error('Select at least one stream account before going live.');
    }

    const resolvedTargets: RtmpTarget[] = [];
    for (const acc of armed) {
      const broadcasts = state.broadcastsByAccountId[acc.id] || [];
      const selected = acc.selectedBroadcastId
        ? broadcasts.find((b) => b.id === acc.selectedBroadcastId)
        : undefined;

      if (acc.authMode === 'oauth') {
        const ingest = await resolveYoutubeAccountIngest(acc.id, acc.selectedBroadcastId);
        resolvedTargets.push({
          id: acc.id,
          platform: acc.platform,
          label: selected ? `${acc.label} — ${selected.title}` : acc.label,
          rtmpUrl: ingest.rtmpUrl,
          streamKey: ingest.streamKey,
          enabled: true,
          status: 'idle',
        });
      } else {
        const effectiveUrl = (selected?.rtmpUrlOverride || acc.rtmpUrl).trim();
        const effectiveKey = (selected?.streamKeyOverride || acc.streamKey).trim();
        if (!effectiveUrl || !effectiveKey) {
          throw new Error(`Account "${acc.label}" is missing an RTMP URL or stream key.`);
        }
        resolvedTargets.push({
          id: acc.id,
          platform: acc.platform,
          label: selected ? `${acc.label} — ${selected.title}` : acc.label,
          rtmpUrl: effectiveUrl,
          streamKey: effectiveKey,
          enabled: true,
          status: 'idle',
        });
      }
    }

    return resolvedTargets;
  },

  setVideoBitrateKbps: (kbps) => set({ videoBitrateKbps: kbps }),
  setRecordProgramMaster: (v) => set({ recordProgramMaster: v }),

  setLiveState: (isLive, message = null) =>
    set((state) => {
      const nextAccounts = state.accounts.map((a) => ({
        ...a,
        status: isLive && a.enabled ? ('streaming' as const) : ('idle' as const),
        errorMessage: isLive ? undefined : a.errorMessage,
      }));
      return {
        isLive,
        bridgeStatusMessage: message,
        accounts: nextAccounts,
        targets: deriveTargets(nextAccounts, state.broadcastsByAccountId),
      };
    }),

  setTargetError: (accountId, message) =>
    set((state) => {
      const nextAccounts = state.accounts.map((a) =>
        a.id === accountId ? { ...a, status: 'error' as const, errorMessage: message } : a
      );
      return {
        accounts: nextAccounts,
        targets: deriveTargets(nextAccounts, state.broadcastsByAccountId),
      };
    }),

  setFfmpegAvailable: (available) => set({ ffmpegAvailable: available }),
}));
