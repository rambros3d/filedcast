import type {
  ScheduledBroadcast,
  StreamLatencyPreference,
  StreamPrivacyStatus,
} from '../core/types';

export interface YoutubeOAuthAccountSummary {
  id: string;
  channelId: string;
  channelTitle: string;
  channelHandle?: string;
  avatarUrl?: string;
  email?: string;
  connectedAt: number;
}

export interface YoutubeOAuthStatusResponse {
  configured: boolean;
  redirectUri: string;
  accounts: YoutubeOAuthAccountSummary[];
}

function isStaticWebOnlyHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.endsWith('.github.io') ||
    window.location.protocol === 'file:' ||
    window.location.protocol === 'tauri:' ||
    host === 'tauri.localhost' ||
    '__TAURI_INTERNALS__' in window
  );
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return typeof window !== 'undefined' && origin === window.location.origin;
}

export async function fetchYoutubeOAuthStatus(): Promise<YoutubeOAuthStatusResponse> {
  if (isStaticWebOnlyHost()) {
    return {
      configured: false,
      redirectUri: '',
      accounts: [],
    };
  }
  try {
    const res = await fetch('/api/oauth/youtube/status', { credentials: 'include' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      return { configured: false, redirectUri: '', accounts: [] };
    }
    return (await res.json()) as YoutubeOAuthStatusResponse;
  } catch {
    return { configured: false, redirectUri: '', accounts: [] };
  }
}

export async function startYoutubeOAuthPopup(): Promise<{
  account: YoutubeOAuthAccountSummary | null;
  accounts: YoutubeOAuthAccountSummary[];
}> {
  if (isStaticWebOnlyHost()) {
    throw new Error(
      'YouTube OAuth requires the Fieldcast server runtime. Use Manual Stream Key in static/standalone mode.'
    );
  }

  const urlResp = await fetch('/api/oauth/youtube/url', { credentials: 'include' });
  const urlData = (await urlResp.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
  };
  if (!urlResp.ok || !urlData.url) {
    throw new Error(urlData.error || 'Could not start Google sign-in for YouTube.');
  }

  const popup = window.open(urlData.url, 'fieldcast_youtube_oauth', 'width=560,height=700');
  if (!popup) {
    throw new Error('Pop-up blocked. Allow pop-ups for this site and try connecting again.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let pollTimer: number | null = null;

    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (event.source !== popup) return;
      const data = event.data as {
        type?: string;
        provider?: string;
        account?: YoutubeOAuthAccountSummary | null;
        error?: string;
      };
      if (data?.type === 'OAUTH_AUTH_SUCCESS') {
        settled = true;
        cleanup();
        void fetchYoutubeOAuthStatus()
          .then((status) => resolve({ account: data.account || null, accounts: status.accounts }))
          .catch(() => resolve({ account: data.account || null, accounts: [] }));
      } else if (data?.type === 'OAUTH_AUTH_ERROR') {
        settled = true;
        cleanup();
        reject(new Error(data.error || 'YouTube sign-in failed.'));
      }
    };

    window.addEventListener('message', handleMessage);

    pollTimer = window.setInterval(async () => {
      if (!popup.closed || settled) return;
      settled = true;
      cleanup();
      try {
        const status = await fetchYoutubeOAuthStatus();
        resolve({ account: null, accounts: status.accounts });
      } catch {
        reject(new Error('YouTube sign-in window was closed before completing.'));
      }
    }, 500);
  });
}

export async function disconnectYoutubeOAuthAccount(
  accountId: string
): Promise<YoutubeOAuthAccountSummary[]> {
  if (isStaticWebOnlyHost()) return [];
  const res = await fetch(`/api/oauth/youtube/accounts/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as {
    accounts?: YoutubeOAuthAccountSummary[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to disconnect YouTube account.');
  }
  return data.accounts || [];
}

export async function fetchYoutubeAccountBroadcasts(
  accountId: string
): Promise<ScheduledBroadcast[]> {
  const res = await fetch(`/api/youtube/accounts/${encodeURIComponent(accountId)}/broadcasts`, {
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    broadcasts?: Array<{
      id: string;
      accountId: string;
      source: 'youtube-api';
      title: string;
      description: string;
      privacyStatus: StreamPrivacyStatus;
      scheduledStartTime: string | null;
      lifeCycleStatus: string;
      boundStreamId: string | null;
      latencyPreference: StreamLatencyPreference;
      rtmpUrl: string | null;
      maskedKey: string | null;
    }>;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to fetch scheduled YouTube live streams.');
  }
  return (data.broadcasts || []).map((b) => ({
    id: b.id,
    accountId: b.accountId,
    source: 'youtube-api',
    title: b.title,
    description: b.description,
    privacyStatus: b.privacyStatus,
    scheduledStartTime: b.scheduledStartTime,
    lifeCycleStatus: b.lifeCycleStatus,
    boundStreamId: b.boundStreamId,
    latencyPreference: b.latencyPreference,
    rtmpUrlOverride: b.rtmpUrl,
    maskedKey: b.maskedKey,
  }));
}

export async function createYoutubeAccountBroadcast(
  accountId: string,
  payload: {
    title: string;
    description?: string;
    privacyStatus: StreamPrivacyStatus;
    scheduledStartTime?: string | null;
    latencyPreference?: StreamLatencyPreference;
  }
): Promise<ScheduledBroadcast> {
  const res = await fetch(`/api/youtube/accounts/${encodeURIComponent(accountId)}/broadcasts`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    broadcast?: {
      id: string;
      accountId: string;
      source: 'youtube-api';
      title: string;
      description: string;
      privacyStatus: StreamPrivacyStatus;
      scheduledStartTime: string | null;
      lifeCycleStatus: string;
      boundStreamId: string | null;
      latencyPreference: StreamLatencyPreference;
      rtmpUrl: string | null;
      maskedKey: string | null;
    };
    error?: string;
  };
  if (!res.ok || !data.ok || !data.broadcast) {
    throw new Error(data.error || 'Failed to create YouTube live stream.');
  }
  const b = data.broadcast;
  return {
    id: b.id,
    accountId: b.accountId,
    source: 'youtube-api',
    title: b.title,
    description: b.description,
    privacyStatus: b.privacyStatus,
    scheduledStartTime: b.scheduledStartTime,
    lifeCycleStatus: b.lifeCycleStatus,
    boundStreamId: b.boundStreamId,
    latencyPreference: b.latencyPreference,
    rtmpUrlOverride: b.rtmpUrl,
    maskedKey: b.maskedKey,
  };
}

export async function resolveYoutubeAccountIngest(
  accountId: string,
  broadcastId: string | null
): Promise<{ rtmpUrl: string; streamKey: string; streamTitle?: string }> {
  const res = await fetch(`/api/youtube/accounts/${encodeURIComponent(accountId)}/resolve-ingest`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broadcastId }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    rtmpUrl?: string;
    streamKey?: string;
    streamTitle?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.rtmpUrl || !data.streamKey) {
    throw new Error(data.error || 'Failed to resolve YouTube RTMP stream key.');
  }
  return {
    rtmpUrl: data.rtmpUrl,
    streamKey: data.streamKey,
    streamTitle: data.streamTitle,
  };
}

export async function fetchYoutubePublicScheduledStreams(
  accountId: string,
  channelHandle: string
): Promise<{
  channelTitle?: string;
  channelHandle?: string;
  avatarUrl?: string;
  broadcasts: ScheduledBroadcast[];
}> {
  if (isStaticWebOnlyHost()) {
    throw new Error(
      'Public YouTube schedule lookup requires the Fieldcast server runtime. Add a saved stream preset manually instead.'
    );
  }
  const res = await fetch('/api/youtube/public-scheduled', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelHandle }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    channelTitle?: string;
    channelHandle?: string;
    avatarUrl?: string;
    broadcasts?: Array<{
      id: string;
      videoId: string;
      title: string;
      description: string;
      privacyStatus: 'public';
      scheduledStartTime: string | null;
      lifeCycleStatus: 'upcoming' | 'live';
    }>;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not load public upcoming streams for that channel.');
  }
  return {
    channelTitle: data.channelTitle,
    channelHandle: data.channelHandle,
    avatarUrl: data.avatarUrl,
    broadcasts: (data.broadcasts || []).map((b) => ({
      id: b.id,
      accountId,
      source: 'youtube-public',
      videoId: b.videoId,
      title: b.title,
      description: b.description,
      privacyStatus: 'public',
      scheduledStartTime: b.scheduledStartTime,
      lifeCycleStatus: b.lifeCycleStatus,
    })),
  };
}
