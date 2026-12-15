import type { StreamChatMessage, StreamChatPlatform } from '../core/types';
import { invokeTauriCommand, isTauriRuntime } from './runtimeBridge';

const TWITCH_IRC_WS_URL = 'wss://irc-ws.chat.twitch.tv:443';
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extracts a clean lowercase Twitch channel login from a username or full twitch.tv URL.
 */
export function normalizeTwitchChannel(raw: string): string | null {
  const trimmed = raw.trim().replace(/^@/, '').replace(/^#/, '');
  if (!trimmed) return null;
  let candidate = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const segments = parsed.pathname.split('/').filter(Boolean);
      candidate = segments[0] || '';
    } catch {
      return null;
    }
  }
  const clean = candidate.toLowerCase().replace(/[^a-z0-9_]/g, '');
  return clean.length >= 2 && clean.length <= 25 ? clean : null;
}

/**
 * Extracts a strict 11-character YouTube Video ID from a watch URL, live URL, youtu.be link, or raw ID.
 */
export function extractYoutubeVideoId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (YOUTUBE_VIDEO_ID_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return YOUTUBE_VIDEO_ID_RE.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'studio.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && YOUTUBE_VIDEO_ID_RE.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const liveIdx = parts.findIndex((p) => p === 'live' || p === 'embed' || p === 'shorts');
      if (liveIdx >= 0 && parts[liveIdx + 1] && YOUTUBE_VIDEO_ID_RE.test(parts[liveIdx + 1])) {
        return parts[liveIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

function parseTwitchTags(rawTagBlock: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of rawTagBlock.split(';')) {
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq);
    const val = entry
      .slice(eq + 1)
      .replace(/\\s/g, ' ')
      .replace(/\\:/g, ';')
      .replace(/\\\\/g, '\\');
    out[key] = val;
  }
  return out;
}

function resolveTwitchRoleBadge(
  badgesRaw: string | undefined
): StreamChatMessage['roleBadge'] | undefined {
  if (!badgesRaw) return undefined;
  if (badgesRaw.includes('broadcaster/')) return 'broadcaster';
  if (badgesRaw.includes('moderator/')) return 'moderator';
  if (badgesRaw.includes('vip/')) return 'vip';
  if (badgesRaw.includes('subscriber/') || badgesRaw.includes('founder/')) return 'subscriber';
  return undefined;
}

function parseTwitchPrivmsg(line: string, channel: string): StreamChatMessage | null {
  let rest = line.trim();
  let tags: Record<string, string> = {};
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    if (sp < 0) return null;
    tags = parseTwitchTags(rest.slice(1, sp));
    rest = rest.slice(sp + 1).trim();
  }

  const match = rest.match(
    /^:([a-zA-Z0-9_]+)![a-zA-Z0-9_]+@[a-zA-Z0-9_]+\.tmi\.twitch\.tv\s+PRIVMSG\s+#([^\s]+)\s+:(.*)$/
  );
  if (!match) return null;

  const login = match[1];
  const rawText = match[3] || '';
  // Strip IRC ACTION wrapper (\u0001ACTION ...\u0001) into clean plain text
  const text = rawText.replace(/^\u0001ACTION\s+/i, '').replace(/\u0001$/, '').trim();
  if (!text) return null;

  const displayName = (tags['display-name'] || login).trim();
  const color = tags['color'] && /^#[0-9a-fA-F]{6}$/.test(tags['color']) ? tags['color'] : undefined;
  const tsRaw = Number(tags['tmi-sent-ts']);
  const timestamp = Number.isFinite(tsRaw) && tsRaw > 0 ? tsRaw : Date.now();
  const id = tags['id'] ? `tw-${tags['id']}` : `tw-${timestamp}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    platform: 'twitch',
    channel,
    authorName: displayName,
    authorColor: color,
    roleBadge: resolveTwitchRoleBadge(tags['badges']),
    text,
    timestamp,
  };
}

interface YoutubePollApiResponse {
  ok: boolean;
  mode?: 'public-poll' | 'official-api';
  channelTitle?: string;
  continuation?: string | null;
  liveChatId?: string | null;
  apiKey?: string | null;
  pollIntervalMs?: number;
  messages?: Array<{
    id: string;
    authorName: string;
    roleBadge?: StreamChatMessage['roleBadge'];
    text: string;
    timestamp: number;
  }>;
  error?: string;
}

export interface StreamChatEngineCallbacks {
  onMessages: (msgs: StreamChatMessage[]) => void;
  onTwitchStatus: (
    state: 'disconnected' | 'connecting' | 'connected' | 'error',
    channel?: string,
    error?: string | null
  ) => void;
  onYoutubeStatus: (
    state: 'disconnected' | 'connecting' | 'connected' | 'error',
    target?: string,
    error?: string | null,
    mode?: 'public-poll' | 'official-api' | null
  ) => void;
}

/**
 * Local-First Live Stream Chat Ingestion Engine:
 * - Twitch: Direct browser & desktop anonymous IRC WebSocket (`wss://irc-ws.chat.twitch.tv:443`)
 *   requiring zero login, zero API key, and zero cloud proxy.
 * - YouTube Live: Polls via the local Tauri Rust command (`youtube_poll_live_chat`) or local
 *   Node host route (`POST /api/chat/youtube/poll`), bypassing browser CORS cleanly and
 *   supporting optional server-side `YOUTUBE_API_KEY` Data API v3 polling.
 */
export class StreamChatEngine {
  private callbacks: StreamChatEngineCallbacks;
  private twitchWs: WebSocket | null = null;
  private twitchChannel = '';
  private twitchReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private twitchClosedByUser = true;

  private ytVideoId = '';
  private ytContinuation: string | null = null;
  private ytLiveChatId: string | null = null;
  private ytClientKey: string | null = null;
  private ytPollTimer: ReturnType<typeof setTimeout> | null = null;
  private ytRunning = false;
  private ytSessionToken = 0;

  constructor(callbacks: StreamChatEngineCallbacks) {
    this.callbacks = callbacks;
  }

  public connectTwitch(rawChannel: string): { ok: boolean; channel?: string; error?: string } {
    const channel = normalizeTwitchChannel(rawChannel);
    if (!channel) {
      const err = 'Enter a valid Twitch channel name or twitch.tv URL.';
      this.callbacks.onTwitchStatus('error', rawChannel.trim(), err);
      return { ok: false, error: err };
    }

    this.disconnectTwitch(false);
    this.twitchChannel = channel;
    this.twitchClosedByUser = false;
    this.callbacks.onTwitchStatus('connecting', channel, null);
    this.openTwitchSocket();
    return { ok: true, channel };
  }

  private openTwitchSocket(): void {
    if (this.twitchClosedByUser || !this.twitchChannel) return;
    try {
      const ws = new WebSocket(TWITCH_IRC_WS_URL);
      this.twitchWs = ws;
      const channel = this.twitchChannel;

      ws.onopen = () => {
        if (this.twitchWs !== ws) return;
        const anonId = Math.floor(10000 + Math.random() * 89999);
        ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
        ws.send('PASS SCHMOOPIIE');
        ws.send(`NICK justinfan${anonId}`);
        ws.send(`JOIN #${channel}`);
        this.callbacks.onTwitchStatus('connected', channel, null);
      };

      ws.onmessage = (event) => {
        if (this.twitchWs !== ws || typeof event.data !== 'string') return;
        const lines = event.data.split(/\r?\n/);
        const batch: StreamChatMessage[] = [];
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          if (line.startsWith('PING')) {
            const token = line.split(' ')[1] || ':tmi.twitch.tv';
            ws.send(`PONG ${token}`);
            continue;
          }
          if (line.includes(' PRIVMSG ')) {
            const parsed = parseTwitchPrivmsg(line, channel);
            if (parsed) batch.push(parsed);
          }
        }
        if (batch.length > 0) {
          this.callbacks.onMessages(batch);
        }
      };

      ws.onerror = () => {
        if (this.twitchWs !== ws || this.twitchClosedByUser) return;
        this.callbacks.onTwitchStatus('error', channel, 'Twitch chat WebSocket interrupted. Reconnecting...');
      };

      ws.onclose = () => {
        if (this.twitchWs === ws) {
          this.twitchWs = null;
        }
        if (!this.twitchClosedByUser && this.twitchChannel) {
          this.callbacks.onTwitchStatus('connecting', this.twitchChannel, null);
          this.twitchReconnectTimer = setTimeout(() => {
            this.openTwitchSocket();
          }, 3000);
        }
      };
    } catch (err) {
      this.callbacks.onTwitchStatus(
        'error',
        this.twitchChannel,
        err instanceof Error ? err.message : 'Failed to open Twitch chat WebSocket.'
      );
    }
  }

  public disconnectTwitch(emitStatus = true): void {
    this.twitchClosedByUser = true;
    if (this.twitchReconnectTimer) {
      clearTimeout(this.twitchReconnectTimer);
      this.twitchReconnectTimer = null;
    }
    if (this.twitchWs) {
      const ws = this.twitchWs;
      this.twitchWs = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.twitchChannel = '';
    if (emitStatus) {
      this.callbacks.onTwitchStatus('disconnected', '', null);
    }
  }

  public async connectYoutube(
    rawUrlOrId: string
  ): Promise<{ ok: boolean; videoId?: string; error?: string }> {
    const videoId = extractYoutubeVideoId(rawUrlOrId);
    if (!videoId) {
      const err = 'Enter a valid YouTube Live URL or 11-character Video ID.';
      this.callbacks.onYoutubeStatus('error', rawUrlOrId.trim(), err, null);
      return { ok: false, error: err };
    }

    this.disconnectYoutube(false);
    this.ytVideoId = videoId;
    this.ytContinuation = null;
    this.ytLiveChatId = null;
    this.ytClientKey = null;
    this.ytRunning = true;
    const token = ++this.ytSessionToken;

    this.callbacks.onYoutubeStatus('connecting', videoId, null, null);
    const firstOk = await this.pollYoutubeOnce(token);
    if (!firstOk) {
      return { ok: false, error: 'Could not connect to YouTube Live chat for this video.' };
    }
    return { ok: true, videoId };
  }

  private async pollYoutubeOnce(sessionToken: number): Promise<boolean> {
    if (!this.ytRunning || sessionToken !== this.ytSessionToken || !this.ytVideoId) {
      return false;
    }

    try {
      let data: YoutubePollApiResponse | null = null;
      if (isTauriRuntime()) {
        data = await invokeTauriCommand<YoutubePollApiResponse>('youtube_poll_live_chat', {
          videoId: this.ytVideoId,
          continuation: this.ytContinuation,
          apiKey: this.ytClientKey,
          liveChatId: this.ytLiveChatId,
        });
      } else {
        const res = await fetch('/api/chat/youtube/poll', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: this.ytVideoId,
            continuation: this.ytContinuation,
            apiKey: this.ytClientKey,
            liveChatId: this.ytLiveChatId,
          }),
        });
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          throw new Error(
            'YouTube Live polling requires the Fieldcast Desktop app or local Node host (static browser hosting blocks direct YouTube CORS). Twitch works directly in any browser.'
          );
        }
        data = (await res.json()) as YoutubePollApiResponse;
      }

      if (!this.ytRunning || sessionToken !== this.ytSessionToken) return false;

      if (!data || !data.ok) {
        const msg =
          data?.error ||
          'No active live chat found for this YouTube video (confirm the stream is live and chat is enabled).';
        this.callbacks.onYoutubeStatus('error', this.ytVideoId, msg, data?.mode || null);
        this.ytRunning = false;
        return false;
      }

      this.ytContinuation = data.continuation ?? this.ytContinuation;
      this.ytLiveChatId = data.liveChatId ?? this.ytLiveChatId;
      this.ytClientKey = data.apiKey ?? this.ytClientKey;
      this.callbacks.onYoutubeStatus(
        'connected',
        data.channelTitle ? `${data.channelTitle} (${this.ytVideoId})` : this.ytVideoId,
        null,
        data.mode || 'public-poll'
      );

      if (Array.isArray(data.messages) && data.messages.length > 0) {
        const normalized: StreamChatMessage[] = data.messages.map((m) => ({
          id: m.id,
          platform: 'youtube',
          channel: this.ytVideoId,
          authorName: m.authorName,
          roleBadge: m.roleBadge,
          text: m.text,
          timestamp: m.timestamp || Date.now(),
        }));
        this.callbacks.onMessages(normalized);
      }

      const nextDelay = Math.max(2500, Math.min(15000, Number(data.pollIntervalMs) || 3500));
      this.ytPollTimer = setTimeout(() => {
        void this.pollYoutubeOnce(sessionToken);
      }, nextDelay);
      return true;
    } catch (err) {
      if (!this.ytRunning || sessionToken !== this.ytSessionToken) return false;
      const errMsg =
        err instanceof Error
          ? err.message
          : 'YouTube Live chat requires Fieldcast Desktop or a local Node host.';
      this.callbacks.onYoutubeStatus('error', this.ytVideoId, errMsg, null);
      this.ytRunning = false;
      return false;
    }
  }

  public disconnectYoutube(emitStatus = true): void {
    this.ytRunning = false;
    this.ytSessionToken += 1;
    if (this.ytPollTimer) {
      clearTimeout(this.ytPollTimer);
      this.ytPollTimer = null;
    }
    this.ytVideoId = '';
    this.ytContinuation = null;
    this.ytLiveChatId = null;
    this.ytClientKey = null;
    if (emitStatus) {
      this.callbacks.onYoutubeStatus('disconnected', '', null, null);
    }
  }

  public disconnectPlatform(platform: StreamChatPlatform): void {
    if (platform === 'twitch') this.disconnectTwitch(true);
    else this.disconnectYoutube(true);
  }

  public dispose(): void {
    this.disconnectTwitch(false);
    this.disconnectYoutube(false);
  }
}
