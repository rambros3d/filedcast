export interface PublicScheduledBroadcastItem {
  id: string;
  videoId: string;
  title: string;
  description: string;
  privacyStatus: 'public';
  scheduledStartTime: string | null;
  lifeCycleStatus: 'upcoming' | 'live';
}

export interface PublicScheduledStreamsResult {
  ok: boolean;
  channelTitle?: string;
  channelHandle?: string;
  avatarUrl?: string;
  broadcasts: PublicScheduledBroadcastItem[];
  error?: string;
}

type ParsedChannelRef =
  | { kind: 'handle'; handle: string }
  | { kind: 'channelId'; channelId: string };

export function parseYoutubeChannelReference(rawInput: string): ParsedChannelRef | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Accept full youtube.com URLs safely by parsing hostname + path only
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const host = url.hostname.toLowerCase();
      if (host !== 'youtube.com' && host !== 'www.youtube.com' && host !== 'm.youtube.com') {
        return null;
      }
      const segments = url.pathname.split('/').filter(Boolean);
      const first = segments[0] || '';
      if (first.startsWith('@')) {
        const clean = first.slice(1);
        if (/^[A-Za-z0-9._-]{3,60}$/.test(clean)) {
          return { kind: 'handle', handle: `@${clean}` };
        }
      }
      if (first === 'channel' && segments[1] && /^UC[A-Za-z0-9_-]{22}$/.test(segments[1])) {
        return { kind: 'channelId', channelId: segments[1] };
      }
      return null;
    } catch {
      return null;
    }
  }

  // Raw UC... channel ID
  if (/^UC[A-Za-z0-9_-]{22}$/.test(trimmed)) {
    return { kind: 'channelId', channelId: trimmed };
  }

  // @handle or bare handle
  const withoutAt = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (/^[A-Za-z0-9._-]{3,60}$/.test(withoutAt)) {
    return { kind: 'handle', handle: `@${withoutAt}` };
  }

  return null;
}

function extractTextFromRuns(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const rec = node as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof rec.simpleText === 'string') return rec.simpleText.trim();
  if (Array.isArray(rec.runs)) {
    return rec.runs
      .map((r) => (typeof r?.text === 'string' ? r.text : ''))
      .join('')
      .trim();
  }
  return '';
}

function extractBalancedJson(source: string, startIndex: number): string | null {
  if (source[startIndex] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(startIndex, i + 1);
      }
    }
  }
  return null;
}

function extractYtInitialData(html: string): Record<string, unknown> | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const jsonStart = html.indexOf('{', idx + marker.length);
    if (jsonStart === -1) continue;
    const rawJson = extractBalancedJson(html, jsonStart);
    if (!rawJson) continue;
    try {
      return JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      continue;
    }
  }
  return null;
}

function collectVideoRenderers(node: unknown, out: Array<Record<string, unknown>>, depth = 0): void {
  if (depth > 18 || !node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out, depth + 1);
    }
    return;
  }
  const rec = node as Record<string, unknown>;
  if (rec.videoRenderer && typeof rec.videoRenderer === 'object') {
    out.push(rec.videoRenderer as Record<string, unknown>);
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') {
      collectVideoRenderers(val, out, depth + 1);
    }
  }
}

async function fetchViaOfficialApi(
  ref: ParsedChannelRef,
  apiKey: string
): Promise<PublicScheduledStreamsResult> {
  const channelQuery =
    ref.kind === 'handle'
      ? `forHandle=${encodeURIComponent(ref.handle.replace(/^@/, ''))}`
      : `id=${encodeURIComponent(ref.channelId)}`;

  const chResp = await fetch(
    `https://www.googleapis.com/youtube/v3/channels?part=id,snippet&${channelQuery}&key=${encodeURIComponent(
      apiKey
    )}`,
    { signal: AbortSignal.timeout(8000) }
  );
  const chJson = (await chResp.json().catch(() => ({}))) as {
    items?: Array<{
      id?: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string } };
      };
    }>;
    error?: { message?: string };
  };
  if (!chResp.ok) {
    return {
      ok: false,
      broadcasts: [],
      error: chJson.error?.message || 'YouTube API channel lookup failed.',
    };
  }
  const ch = chJson.items?.[0];
  if (!ch?.id) {
    return { ok: false, broadcasts: [], error: 'YouTube channel not found for that handle.' };
  }

  const [upcomingRes, liveRes] = await Promise.all([
    fetch(
      `https://www.googleapis.com/youtube/v3/search?part=id,snippet&channelId=${encodeURIComponent(
        ch.id
      )}&eventType=upcoming&type=video&maxResults=15&key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(8000) }
    ),
    fetch(
      `https://www.googleapis.com/youtube/v3/search?part=id,snippet&channelId=${encodeURIComponent(
        ch.id
      )}&eventType=live&type=video&maxResults=5&key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(8000) }
    ),
  ]);

  const upcomingJson = upcomingRes.ok
    ? ((await upcomingRes.json().catch(() => ({}))) as {
        items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string; description?: string } }>;
      })
    : { items: [] };
  const liveJson = liveRes.ok
    ? ((await liveRes.json().catch(() => ({}))) as {
        items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string; description?: string } }>;
      })
    : { items: [] };

  const videoIds = Array.from(
    new Set(
      [...(liveJson.items || []), ...(upcomingJson.items || [])]
        .map((i) => i.id?.videoId)
        .filter((id): id is string => Boolean(id))
    )
  );

  const broadcasts: PublicScheduledBroadcastItem[] = [];
  if (videoIds.length > 0) {
    const vResp = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,liveStreamingDetails&id=${encodeURIComponent(
        videoIds.join(',')
      )}&key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (vResp.ok) {
      const vJson = (await vResp.json().catch(() => ({}))) as {
        items?: Array<{
          id?: string;
          snippet?: { title?: string; description?: string; liveBroadcastContent?: string };
          liveStreamingDetails?: { scheduledStartTime?: string; actualStartTime?: string };
        }>;
      };
      for (const item of vJson.items || []) {
        if (!item.id) continue;
        const isLive =
          item.snippet?.liveBroadcastContent === 'live' ||
          Boolean(item.liveStreamingDetails?.actualStartTime);
        broadcasts.push({
          id: `yt-pub-${item.id}`,
          videoId: item.id,
          title: item.snippet?.title || 'Scheduled Live Stream',
          description: item.snippet?.description || '',
          privacyStatus: 'public',
          scheduledStartTime: item.liveStreamingDetails?.scheduledStartTime || null,
          lifeCycleStatus: isLive ? 'live' : 'upcoming',
        });
      }
    }
  }

  return {
    ok: true,
    channelTitle: ch.snippet?.title,
    channelHandle: ch.snippet?.customUrl || (ref.kind === 'handle' ? ref.handle : undefined),
    avatarUrl: ch.snippet?.thumbnails?.default?.url,
    broadcasts,
  };
}

export async function fetchPublicYoutubeScheduledStreams(
  rawChannelRef: string
): Promise<PublicScheduledStreamsResult> {
  const parsed = parseYoutubeChannelReference(rawChannelRef);
  if (!parsed) {
    return {
      ok: false,
      broadcasts: [],
      error: 'Enter a valid YouTube @handle (e.g. @yourchannel) or channel ID (UC...).',
    };
  }

  const officialApiKey = (process.env['YOUTUBE_API_KEY'] || '').trim();
  if (officialApiKey) {
    try {
      const apiResult = await fetchViaOfficialApi(parsed, officialApiKey);
      if (apiResult.ok) return apiResult;
    } catch {
      // Fall through to zero-key public channel page lookup
    }
  }

  // Strictly construct URL on hardcoded www.youtube.com host (zero SSRF)
  const targetUrl =
    parsed.kind === 'handle'
      ? `https://www.youtube.com/${encodeURIComponent(parsed.handle)}/streams`
      : `https://www.youtube.com/channel/${encodeURIComponent(parsed.channelId)}/streams`;

  const resp = await fetch(targetUrl, {
    headers: {
      'Accept-Language': 'en-US,en;q=0.9',
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (resp.status === 404) {
    return {
      ok: false,
      broadcasts: [],
      error: `YouTube channel "${parsed.kind === 'handle' ? parsed.handle : parsed.channelId}" was not found.`,
    };
  }

  if (!resp.ok) {
    return {
      ok: false,
      broadcasts: [],
      error: `Could not load public streams page from YouTube (HTTP ${resp.status}).`,
    };
  }

  const html = await resp.text();
  const initialData = extractYtInitialData(html);
  if (!initialData) {
    return {
      ok: false,
      broadcasts: [],
      error: 'Could not read public streams list from YouTube right now.',
    };
  }

  const metadata = (initialData.metadata as {
    channelMetadataRenderer?: {
      title?: string;
      vanityChannelUrl?: string;
      avatar?: { thumbnails?: Array<{ url?: string }> };
    };
  })?.channelMetadataRenderer;

  const channelTitle = metadata?.title?.trim() || undefined;
  const avatarUrl = metadata?.avatar?.thumbnails?.[0]?.url || undefined;

  const videoRenderers: Array<Record<string, unknown>> = [];
  collectVideoRenderers(initialData, videoRenderers);

  const seenIds = new Set<string>();
  const broadcasts: PublicScheduledBroadcastItem[] = [];

  for (const vr of videoRenderers) {
    const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
    if (!videoId || seenIds.has(videoId)) continue;

    const upcomingData = vr.upcomingEventData as { startTime?: string } | undefined;
    const overlays = Array.isArray(vr.thumbnailOverlays) ? vr.thumbnailOverlays : [];
    const overlayStyle = overlays
      .map(
        (o) =>
          (o as { thumbnailOverlayTimeStatusRenderer?: { style?: string } })
            ?.thumbnailOverlayTimeStatusRenderer?.style
      )
      .find(Boolean);

    const badges = Array.isArray(vr.badges) ? vr.badges : [];
    const badgeLabels = badges
      .map(
        (b) =>
          (b as { metadataBadgeRenderer?: { label?: string; style?: string } })
            ?.metadataBadgeRenderer?.label ||
          (b as { metadataBadgeRenderer?: { style?: string } })?.metadataBadgeRenderer?.style ||
          ''
      )
      .join(' ')
      .toUpperCase();

    const isUpcoming =
      Boolean(upcomingData?.startTime) ||
      overlayStyle === 'UPCOMING' ||
      badgeLabels.includes('UPCOMING');
    const isLive =
      overlayStyle === 'LIVE' ||
      badgeLabels.includes('LIVE_NOW') ||
      badgeLabels === 'LIVE';

    if (!isUpcoming && !isLive) continue;

    seenIds.add(videoId);
    const startSec = Number(upcomingData?.startTime);
    const scheduledStartTime =
      Number.isFinite(startSec) && startSec > 0 ? new Date(startSec * 1000).toISOString() : null;

    broadcasts.push({
      id: `yt-pub-${videoId}`,
      videoId,
      title: extractTextFromRuns(vr.title) || 'Scheduled Live Stream',
      description: extractTextFromRuns(vr.descriptionSnippet) || '',
      privacyStatus: 'public',
      scheduledStartTime,
      lifeCycleStatus: isLive ? 'live' : 'upcoming',
    });
  }

  return {
    ok: true,
    channelTitle,
    channelHandle: parsed.kind === 'handle' ? parsed.handle : undefined,
    avatarUrl,
    broadcasts,
  };
}
