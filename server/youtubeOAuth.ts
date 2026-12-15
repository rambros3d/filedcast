import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 2000;

export const YT_STATE_COOKIE_NAME = 'fc_yt_oauth_nonce';
export const YT_SESSION_COOKIE_NAME = 'fc_yt_oauth_session';

export type YoutubePrivacyStatus = 'public' | 'unlisted' | 'private';
export type YoutubeLatencyPreference = 'normal' | 'low' | 'ultraLow';

export interface StoredYoutubeAccount {
  id: string;
  channelId: string;
  channelTitle: string;
  channelHandle?: string;
  avatarUrl?: string;
  email?: string;
  accessToken: string;
  refreshToken?: string;
  tokenExpiresAt: number;
  connectedAt: number;
}

export interface PublicYoutubeAccount {
  id: string;
  channelId: string;
  channelTitle: string;
  channelHandle?: string;
  avatarUrl?: string;
  email?: string;
  connectedAt: number;
}

export interface YoutubeBroadcastSummary {
  id: string;
  accountId: string;
  source: 'youtube-api';
  title: string;
  description: string;
  privacyStatus: YoutubePrivacyStatus;
  scheduledStartTime: string | null;
  lifeCycleStatus: string;
  boundStreamId: string | null;
  latencyPreference: YoutubeLatencyPreference;
  rtmpUrl: string | null;
  maskedKey: string | null;
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface SessionEntry {
  accounts: Map<string, StoredYoutubeAccount>;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __fcYoutubePendingStates?: Map<string, PendingStateEntry>;
  __fcYoutubeSessions?: Map<string, SessionEntry>;
};

const pendingStates: Map<string, PendingStateEntry> = (globalStore.__fcYoutubePendingStates ??=
  new Map<string, PendingStateEntry>());
const sessions: Map<string, SessionEntry> = (globalStore.__fcYoutubeSessions ??=
  new Map<string, SessionEntry>());

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  // Allow loopback dev origin when APP_URL is not configured in local dev
  if (!process.env['APP_URL'] && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(originHeader)) {
    return true;
  }
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function isYoutubeOAuthConfigured(): boolean {
  return Boolean(
    process.env['YOUTUBE_CLIENT_ID']?.trim() && process.env['YOUTUBE_CLIENT_SECRET']?.trim()
  );
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

function pruneSessions(): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
}

export function toPublicYoutubeAccount(acc: StoredYoutubeAccount): PublicYoutubeAccount {
  return {
    id: acc.id,
    channelId: acc.channelId,
    channelTitle: acc.channelTitle,
    channelHandle: acc.channelHandle,
    avatarUrl: acc.avatarUrl,
    email: acc.email,
    connectedAt: acc.connectedAt,
  };
}

export function getOrCreateSessionId(existingSid: string | undefined): string {
  if (existingSid && sessions.has(existingSid)) {
    const entry = sessions.get(existingSid)!;
    if (entry.expiresAt > Date.now()) {
      entry.expiresAt = Date.now() + SESSION_TTL_MS;
      return existingSid;
    }
    sessions.delete(existingSid);
  }
  pruneSessions();
  const sid = crypto.randomBytes(32).toString('hex');
  sessions.set(sid, {
    accounts: new Map(),
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return sid;
}

export function upsertYoutubeAccountInSession(
  sessionId: string,
  account: StoredYoutubeAccount
): PublicYoutubeAccount {
  pruneSessions();
  let entry = sessions.get(sessionId);
  if (!entry || entry.expiresAt <= Date.now()) {
    entry = { accounts: new Map(), expiresAt: Date.now() + SESSION_TTL_MS };
    sessions.set(sessionId, entry);
  }
  const existing = entry.accounts.get(account.id);
  const merged: StoredYoutubeAccount = {
    ...account,
    refreshToken: account.refreshToken || existing?.refreshToken,
  };
  entry.accounts.set(merged.id, merged);
  entry.expiresAt = Date.now() + SESSION_TTL_MS;
  return toPublicYoutubeAccount(merged);
}

export function listSessionYoutubeAccounts(sessionId: string | undefined): PublicYoutubeAccount[] {
  if (!sessionId) return [];
  const entry = sessions.get(sessionId);
  if (!entry) return [];
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return [];
  }
  return Array.from(entry.accounts.values()).map(toPublicYoutubeAccount);
}

export function getSessionYoutubeAccount(
  sessionId: string | undefined,
  accountId: string
): StoredYoutubeAccount | null {
  if (!sessionId || !accountId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry.accounts.get(accountId) || null;
}

export function removeSessionYoutubeAccount(
  sessionId: string | undefined,
  accountId: string
): boolean {
  if (!sessionId || !accountId) return false;
  const entry = sessions.get(sessionId);
  if (!entry) return false;
  return entry.accounts.delete(accountId);
}

export function buildYoutubeAuthUrl(state: string): string {
  const clientId = process.env['YOUTUBE_CLIENT_ID']?.trim() || '';
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/userinfo.email',
    access_type: 'offline',
    prompt: 'select_account consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeYoutubeCode(code: string): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}> {
  const clientId = process.env['YOUTUBE_CLIENT_ID']?.trim() || '';
  const clientSecret = process.env['YOUTUBE_CLIENT_SECRET']?.trim() || '';

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: getRedirectUri('/auth/callback'),
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Google OAuth token exchange failed.');
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: Number(data.expires_in || 3600),
  };
}

export async function ensureFreshYoutubeAccessToken(
  account: StoredYoutubeAccount
): Promise<string> {
  if (account.tokenExpiresAt - 60_000 > Date.now()) {
    return account.accessToken;
  }
  if (!account.refreshToken) {
    return account.accessToken;
  }

  const clientId = process.env['YOUTUBE_CLIENT_ID']?.trim() || '';
  const clientSecret = process.env['YOUTUBE_CLIENT_SECRET']?.trim() || '';
  if (!clientId || !clientSecret) {
    return account.accessToken;
  }

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: account.refreshToken,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!resp.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || 'YouTube session expired. Please reconnect account.'
    );
  }

  account.accessToken = data.access_token;
  account.tokenExpiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
  return account.accessToken;
}

export async function fetchYoutubeChannelProfile(accessToken: string): Promise<{
  channelId: string;
  channelTitle: string;
  channelHandle?: string;
  avatarUrl?: string;
  email?: string;
}> {
  const [channelResp, userResp] = await Promise.all([
    fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => null),
  ]);

  const channelJson = (await channelResp.json().catch(() => ({}))) as {
    items?: Array<{
      id?: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
      };
    }>;
    error?: { message?: string };
  };

  if (!channelResp.ok) {
    throw new Error(
      channelJson.error?.message ||
        'Could not load YouTube channel details. Ensure YouTube Data API v3 is enabled.'
    );
  }

  const userJson = userResp?.ok
    ? ((await userResp.json().catch(() => ({}))) as { email?: string; name?: string })
    : {};

  const ch = channelJson.items?.[0];
  if (!ch?.id) {
    throw new Error(
      'No YouTube channel found on this Google account. Create a YouTube channel first, then reconnect.'
    );
  }

  return {
    channelId: ch.id,
    channelTitle: ch.snippet?.title?.trim() || userJson.name || 'YouTube Channel',
    channelHandle: ch.snippet?.customUrl?.trim() || undefined,
    avatarUrl:
      ch.snippet?.thumbnails?.default?.url || ch.snippet?.thumbnails?.medium?.url || undefined,
    email: userJson.email,
  };
}

function maskStreamKey(key: string | undefined): string | null {
  if (!key || key.length < 4) return key ? '••••' : null;
  return `••••${key.slice(-4)}`;
}

function normalizePrivacy(raw: string | undefined): YoutubePrivacyStatus {
  if (raw === 'public' || raw === 'private' || raw === 'unlisted') return raw;
  return 'unlisted';
}

function normalizeLatency(raw: string | undefined): YoutubeLatencyPreference {
  if (raw === 'low' || raw === 'ultraLow' || raw === 'normal') return raw;
  return 'low';
}

interface RawYoutubeBroadcastItem {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    scheduledStartTime?: string;
  };
  status?: {
    privacyStatus?: string;
    lifeCycleStatus?: string;
  };
  contentDetails?: {
    boundStreamId?: string;
    latencyPreference?: string;
  };
}

interface RawYoutubeStreamItem {
  id?: string;
  cdn?: {
    ingestionInfo?: {
      ingestionAddress?: string;
      streamName?: string;
    };
  };
}

export async function listYoutubeBroadcasts(
  account: StoredYoutubeAccount
): Promise<YoutubeBroadcastSummary[]> {
  const token = await ensureFreshYoutubeAccessToken(account);
  const headers = { Authorization: `Bearer ${token}` };

  const [upcomingResp, activeResp] = await Promise.all([
    fetch(
      'https://www.googleapis.com/youtube/v3/liveBroadcasts?part=id,snippet,status,contentDetails&broadcastStatus=upcoming&maxResults=25',
      { headers }
    ),
    fetch(
      'https://www.googleapis.com/youtube/v3/liveBroadcasts?part=id,snippet,status,contentDetails&broadcastStatus=active&maxResults=10',
      { headers }
    ),
  ]);

  const upcomingJson = (await upcomingResp.json().catch(() => ({}))) as {
    items?: RawYoutubeBroadcastItem[];
    error?: { message?: string };
  };
  if (!upcomingResp.ok) {
    throw new Error(
      upcomingJson.error?.message || 'Failed to load scheduled YouTube broadcasts.'
    );
  }

  const activeJson = activeResp.ok
    ? ((await activeResp.json().catch(() => ({}))) as { items?: RawYoutubeBroadcastItem[] })
    : { items: [] };

  const byId = new Map<string, RawYoutubeBroadcastItem>();
  for (const item of [...(activeJson.items || []), ...(upcomingJson.items || [])]) {
    if (item.id && !byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }

  const broadcasts = Array.from(byId.values());
  const streamIds = Array.from(
    new Set(
      broadcasts
        .map((b) => b.contentDetails?.boundStreamId)
        .filter((id): id is string => Boolean(id))
    )
  );

  const streamMap = new Map<string, { rtmpUrl: string | null; maskedKey: string | null }>();
  if (streamIds.length > 0) {
    const sResp = await fetch(
      `https://www.googleapis.com/youtube/v3/liveStreams?part=id,cdn&id=${encodeURIComponent(
        streamIds.join(',')
      )}`,
      { headers }
    );
    if (sResp.ok) {
      const sJson = (await sResp.json().catch(() => ({}))) as {
        items?: RawYoutubeStreamItem[];
      };
      for (const s of sJson.items || []) {
        if (!s.id) continue;
        streamMap.set(s.id, {
          rtmpUrl: s.cdn?.ingestionInfo?.ingestionAddress || null,
          maskedKey: maskStreamKey(s.cdn?.ingestionInfo?.streamName),
        });
      }
    }
  }

  return broadcasts.map((b) => {
    const boundId = b.contentDetails?.boundStreamId || null;
    const streamMeta = boundId ? streamMap.get(boundId) : undefined;
    return {
      id: b.id || '',
      accountId: account.id,
      source: 'youtube-api' as const,
      title: b.snippet?.title || 'Untitled Broadcast',
      description: b.snippet?.description || '',
      privacyStatus: normalizePrivacy(b.status?.privacyStatus),
      scheduledStartTime: b.snippet?.scheduledStartTime || null,
      lifeCycleStatus: b.status?.lifeCycleStatus || 'ready',
      boundStreamId: boundId,
      latencyPreference: normalizeLatency(b.contentDetails?.latencyPreference),
      rtmpUrl: streamMeta?.rtmpUrl || 'rtmp://a.rtmp.youtube.com/live2',
      maskedKey: streamMeta?.maskedKey || null,
    };
  });
}

export async function createYoutubeBroadcast(
  account: StoredYoutubeAccount,
  input: {
    title: string;
    description?: string;
    privacyStatus: YoutubePrivacyStatus;
    scheduledStartTime?: string | null;
    latencyPreference?: YoutubeLatencyPreference;
  }
): Promise<YoutubeBroadcastSummary> {
  const token = await ensureFreshYoutubeAccessToken(account);
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  const startIso =
    input.scheduledStartTime && !Number.isNaN(Date.parse(input.scheduledStartTime))
      ? new Date(input.scheduledStartTime).toISOString()
      : new Date(Date.now() + 60_000).toISOString();

  // 1. Create liveBroadcast
  const bResp = await fetch(
    'https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        snippet: {
          title: input.title.trim(),
          description: (input.description || '').trim(),
          scheduledStartTime: startIso,
        },
        status: {
          privacyStatus: input.privacyStatus,
          selfDeclaredMadeForKids: false,
        },
        contentDetails: {
          enableAutoStart: true,
          enableAutoStop: false,
          latencyPreference: input.latencyPreference || 'low',
        },
      }),
    }
  );

  const bJson = (await bResp.json().catch(() => ({}))) as RawYoutubeBroadcastItem & {
    error?: { message?: string };
  };
  if (!bResp.ok || !bJson.id) {
    throw new Error(
      bJson.error?.message ||
        'Failed to create YouTube broadcast. Confirm Live Streaming is enabled on this channel.'
    );
  }

  // 2. Create a bound liveStream with RTMP ingestion
  const sResp = await fetch(
    'https://www.googleapis.com/youtube/v3/liveStreams?part=snippet,cdn,contentDetails',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        snippet: {
          title: `${input.title.trim()} (Fieldcast)`,
        },
        cdn: {
          frameRate: 'variable',
          ingestionType: 'rtmp',
          resolution: 'variable',
        },
      }),
    }
  );

  const sJson = (await sResp.json().catch(() => ({}))) as RawYoutubeStreamItem & {
    error?: { message?: string };
  };
  if (!sResp.ok || !sJson.id) {
    throw new Error(sJson.error?.message || 'Broadcast created, but failed to allocate RTMP stream.');
  }

  // 3. Bind stream to broadcast
  const bindResp = await fetch(
    `https://www.googleapis.com/youtube/v3/liveBroadcasts/bind?id=${encodeURIComponent(
      bJson.id
    )}&part=id,snippet,status,contentDetails&streamId=${encodeURIComponent(sJson.id)}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!bindResp.ok) {
    const bindErr = (await bindResp.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(bindErr.error?.message || 'Failed to bind YouTube RTMP stream to broadcast.');
  }

  return {
    id: bJson.id,
    accountId: account.id,
    source: 'youtube-api',
    title: bJson.snippet?.title || input.title.trim(),
    description: bJson.snippet?.description || (input.description || '').trim(),
    privacyStatus: normalizePrivacy(bJson.status?.privacyStatus || input.privacyStatus),
    scheduledStartTime: bJson.snippet?.scheduledStartTime || startIso,
    lifeCycleStatus: bJson.status?.lifeCycleStatus || 'ready',
    boundStreamId: sJson.id,
    latencyPreference: normalizeLatency(
      bJson.contentDetails?.latencyPreference || input.latencyPreference
    ),
    rtmpUrl: sJson.cdn?.ingestionInfo?.ingestionAddress || 'rtmp://a.rtmp.youtube.com/live2',
    maskedKey: maskStreamKey(sJson.cdn?.ingestionInfo?.streamName),
  };
}

export async function resolveYoutubeBroadcastIngest(
  account: StoredYoutubeAccount,
  broadcastId?: string | null
): Promise<{ rtmpUrl: string; streamKey: string; streamTitle?: string }> {
  const token = await ensureFreshYoutubeAccessToken(account);
  const headers = { Authorization: `Bearer ${token}` };

  let targetStreamId: string | null = null;
  let streamTitle: string | undefined;

  if (broadcastId) {
    const bResp = await fetch(
      `https://www.googleapis.com/youtube/v3/liveBroadcasts?part=id,snippet,contentDetails&id=${encodeURIComponent(
        broadcastId
      )}`,
      { headers }
    );
    const bJson = (await bResp.json().catch(() => ({}))) as {
      items?: RawYoutubeBroadcastItem[];
      error?: { message?: string };
    };
    if (!bResp.ok) {
      throw new Error(bJson.error?.message || 'Could not look up selected YouTube broadcast.');
    }
    const item = bJson.items?.[0];
    if (!item) {
      throw new Error('Selected YouTube broadcast no longer exists.');
    }
    streamTitle = item.snippet?.title;
    targetStreamId = item.contentDetails?.boundStreamId || null;

    // If broadcast has no bound stream yet, bind the user's reusable stream or create one
    if (!targetStreamId) {
      const sResp = await fetch(
        'https://www.googleapis.com/youtube/v3/liveStreams?part=snippet,cdn,contentDetails',
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            snippet: { title: `${streamTitle || 'Fieldcast'} Stream` },
            cdn: { frameRate: 'variable', ingestionType: 'rtmp', resolution: 'variable' },
          }),
        }
      );
      const sJson = (await sResp.json().catch(() => ({}))) as RawYoutubeStreamItem & {
        error?: { message?: string };
      };
      if (!sResp.ok || !sJson.id || !sJson.cdn?.ingestionInfo?.streamName) {
        throw new Error(sJson.error?.message || 'Failed to create RTMP stream for broadcast.');
      }
      await fetch(
        `https://www.googleapis.com/youtube/v3/liveBroadcasts/bind?id=${encodeURIComponent(
          broadcastId
        )}&part=id&streamId=${encodeURIComponent(sJson.id)}`,
        { method: 'POST', headers }
      );
      return {
        rtmpUrl: sJson.cdn.ingestionInfo.ingestionAddress || 'rtmp://a.rtmp.youtube.com/live2',
        streamKey: sJson.cdn.ingestionInfo.streamName,
        streamTitle,
      };
    }
  }

  const streamQueryUrl = targetStreamId
    ? `https://www.googleapis.com/youtube/v3/liveStreams?part=id,cdn&id=${encodeURIComponent(
        targetStreamId
      )}`
    : 'https://www.googleapis.com/youtube/v3/liveStreams?part=id,cdn&mine=true&maxResults=10';

  const sResp = await fetch(streamQueryUrl, { headers });
  const sJson = (await sResp.json().catch(() => ({}))) as {
    items?: RawYoutubeStreamItem[];
    error?: { message?: string };
  };
  if (!sResp.ok) {
    throw new Error(sJson.error?.message || 'Failed to resolve YouTube RTMP stream key.');
  }

  const streamItem = (sJson.items || []).find((s) => Boolean(s.cdn?.ingestionInfo?.streamName));
  if (!streamItem?.cdn?.ingestionInfo?.streamName) {
    throw new Error(
      'No reusable RTMP stream key found on this YouTube channel. Create or select a scheduled broadcast first.'
    );
  }

  return {
    rtmpUrl: streamItem.cdn.ingestionInfo.ingestionAddress || 'rtmp://a.rtmp.youtube.com/live2',
    streamKey: streamItem.cdn.ingestionInfo.streamName,
    streamTitle,
  };
}

export function renderOAuthCallbackHtml(
  success: boolean,
  options?: { account?: PublicYoutubeAccount; errorMessage?: string }
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: 'youtube', account: options?.account || null }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: 'youtube',
        error: options?.errorMessage || 'Authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'YouTube account connected. This window will close automatically.'
    : 'YouTube connection failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>YouTube Connection</title></head>
  <body style="font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
