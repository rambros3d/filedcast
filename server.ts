import { spawn, spawnSync, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import cookieParser from 'cookie-parser';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  YT_SESSION_COOKIE_NAME,
  YT_STATE_COOKIE_NAME,
  buildYoutubeAuthUrl,
  consumeOAuthState,
  createOAuthState,
  createYoutubeBroadcast,
  exchangeYoutubeCode,
  fetchYoutubeChannelProfile,
  getOrCreateSessionId,
  getRedirectUri,
  getSessionYoutubeAccount,
  isAllowedRequestOrigin,
  isYoutubeOAuthConfigured,
  listSessionYoutubeAccounts,
  listYoutubeBroadcasts,
  removeSessionYoutubeAccount,
  renderOAuthCallbackHtml,
  resolveYoutubeBroadcastIngest,
  upsertYoutubeAccountInSession,
} from './server/youtubeOAuth.ts';
import { fetchPublicYoutubeScheduledStreams } from './server/youtubePublicStreams.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

// Check once whether ffmpeg is installed on this host for local/Tauri RTMP pushing
const ffmpegCheck = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
const FFMPEG_AVAILABLE = ffmpegCheck.status === 0;

interface LanPeerAnnouncement {
  peerId: string;
  displayName: string;
  role: 'host' | 'guest';
  roomCode: string;
  roomTitle: string;
  qualityPreset: string;
  announcedAt: number;
  runtimeMode?: 'web' | 'tauri-native';
  supportedProtocols?: Array<'webrtc' | 'iroh-live'>;
  irohTicket?: string;
}

interface ActiveRoom {
  roomCode: string;
  hostPeerId: string;
  hostName: string;
  roomTitle: string;
  hostWs: WebSocket;
  hostRuntimeMode?: 'web' | 'tauri-native';
  hostSupportedProtocols?: Array<'webrtc' | 'iroh-live'>;
  hostIrohTicket?: string;
  admittedPeers: Set<string>;
}

const ProtocolSchema = z.enum(['webrtc', 'iroh-live']);
const RuntimeModeSchema = z.enum(['web', 'tauri-native']);

const SignalMsgSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('lan:announce'),
    peerId: z.string().min(3).max(64),
    displayName: z.string().min(1).max(64),
    role: z.enum(['host', 'guest']),
    roomCode: z.string().min(3).max(32),
    roomTitle: z.string().min(1).max(80),
    qualityPreset: z.string().max(64).optional(),
    runtimeMode: RuntimeModeSchema.optional(),
    supportedProtocols: z.array(ProtocolSchema).max(4).optional(),
    irohTicket: z.string().max(1024).optional(),
  }),
  z.object({
    type: z.literal('lan:unannounce'),
    peerId: z.string().min(3).max(64),
  }),
  z.object({ type: z.literal('lan:list') }),
  z.object({
    type: z.literal('lan:signal'),
    targetPeerId: z.string().min(3).max(64),
    fromPeerId: z.string().min(3).max(64),
    displayName: z.string().min(1).max(64).optional(),
    role: z.enum(['host', 'guest']).optional(),
    payload: z.unknown(),
  }),
  z.object({
    type: z.literal('room:register'),
    roomCode: z.string().min(3).max(32),
    hostPeerId: z.string().min(3).max(64),
    hostName: z.string().min(1).max(64),
    roomTitle: z.string().min(1).max(80),
    runtimeMode: RuntimeModeSchema.optional(),
    supportedProtocols: z.array(ProtocolSchema).max(4).optional(),
    irohTicket: z.string().max(1024).optional(),
  }),
  z.object({
    type: z.literal('room:knock'),
    roomCode: z.string().min(3).max(32),
    peerId: z.string().min(3).max(64),
    displayName: z.string().min(1).max(64),
    sourceSummary: z.string().max(120),
    via: z.enum(['invite-link', 'lan']),
    runtimeMode: RuntimeModeSchema.optional(),
    supportedProtocols: z.array(ProtocolSchema).max(4).optional(),
    irohTicket: z.string().max(1024).optional(),
    requestedManager: z.boolean().optional(),
    managerToken: z.string().max(128).optional(),
  }),
  z.object({
    type: z.literal('room:admit'),
    roomCode: z.string().min(3).max(32),
    guestPeerId: z.string().min(3).max(64),
  }),
  z.object({
    type: z.literal('room:decline'),
    roomCode: z.string().min(3).max(32),
    guestPeerId: z.string().min(3).max(64),
    reason: z.string().max(120).optional(),
  }),
]);

const RtmpStartSchema = z.object({
  type: z.literal('rtmp:start'),
  targets: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        rtmpUrl: z
          .string()
          .refine((u) => u.startsWith('rtmp://') || u.startsWith('rtmps://'), {
            message: 'URL must start with rtmp:// or rtmps://',
          }),
        streamKey: z.string().min(1).max(256),
      })
    )
    .min(1)
    .max(8),
  videoBitrateKbps: z.number().int().min(1000).max(12000).default(4500),
});

const YoutubePollSchema = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  continuation: z.string().max(512).nullable().optional(),
  apiKey: z.string().max(128).nullable().optional(),
  liveChatId: z.string().max(256).nullable().optional(),
});

const CreateYoutubeBroadcastSchema = z.object({
  title: z.string().trim().min(1, 'Broadcast title is required').max(100),
  description: z.string().trim().max(5000).optional(),
  privacyStatus: z.enum(['public', 'unlisted', 'private']).default('unlisted'),
  scheduledStartTime: z.string().max(64).nullable().optional(),
  latencyPreference: z.enum(['normal', 'low', 'ultraLow']).default('low'),
});

const ResolveYoutubeIngestSchema = z.object({
  broadcastId: z.string().trim().max(128).nullable().optional(),
});

const PublicYoutubeScheduledSchema = z.object({
  channelHandle: z.string().trim().min(2, 'Enter a YouTube @handle or channel ID').max(120),
});

function isLoopbackIp(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function timingSafeTokenEquals(a: string, b: string): boolean {
  if (!a || !b) return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function extractYoutubeTextRuns(runs: unknown): string {
  if (!Array.isArray(runs)) return '';
  return runs
    .map((r) => {
      if (!r || typeof r !== 'object') return '';
      const rec = r as Record<string, unknown>;
      if (typeof rec.text === 'string') return rec.text;
      const emoji = rec.emoji as { shortcuts?: string[] } | undefined;
      if (emoji?.shortcuts && emoji.shortcuts.length > 0) return emoji.shortcuts[0];
      return '';
    })
    .join('')
    .trim();
}

async function pollYoutubeLiveChat(params: {
  videoId: string;
  continuation?: string | null;
  apiKey?: string | null;
  liveChatId?: string | null;
}) {
  const officialApiKey = (process.env.YOUTUBE_API_KEY || '').trim();

  // Path A: Official YouTube Data API v3 when server-side YOUTUBE_API_KEY is configured
  if (officialApiKey) {
    let liveChatId = params.liveChatId || null;
    let channelTitle: string | undefined;

    if (!liveChatId) {
      const videoUrl = `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails,snippet&id=${encodeURIComponent(
        params.videoId
      )}&key=${encodeURIComponent(officialApiKey)}`;
      const vRes = await fetch(videoUrl);
      const vJson = (await vRes.json()) as {
        items?: Array<{
          snippet?: { channelTitle?: string };
          liveStreamingDetails?: { activeLiveChatId?: string };
        }>;
        error?: { message?: string };
      };
      if (!vRes.ok) {
        return {
          ok: false,
          mode: 'official-api' as const,
          error: vJson.error?.message || 'YouTube Data API rejected the video lookup.',
        };
      }
      const item = vJson.items?.[0];
      liveChatId = item?.liveStreamingDetails?.activeLiveChatId || null;
      channelTitle = item?.snippet?.channelTitle;
      if (!liveChatId) {
        return {
          ok: false,
          mode: 'official-api' as const,
          error: 'This YouTube video does not have an active live chat right now.',
        };
      }
    }

    const msgUrl = `https://www.googleapis.com/youtube/v3/liveChat/messages?part=snippet,authorDetails&liveChatId=${encodeURIComponent(
      liveChatId
    )}&key=${encodeURIComponent(officialApiKey)}${
      params.continuation ? `&pageToken=${encodeURIComponent(params.continuation)}` : ''
    }`;
    const mRes = await fetch(msgUrl);
    const mJson = (await mRes.json()) as {
      nextPageToken?: string;
      pollingIntervalMillis?: number;
      items?: Array<{
        id?: string;
        snippet?: { displayMessage?: string; publishedAt?: string };
        authorDetails?: {
          displayName?: string;
          isChatOwner?: boolean;
          isChatModerator?: boolean;
          isChatSponsor?: boolean;
        };
      }>;
      error?: { message?: string };
    };
    if (!mRes.ok) {
      return {
        ok: false,
        mode: 'official-api' as const,
        error: mJson.error?.message || 'Failed to poll YouTube Live Chat messages.',
      };
    }

    const messages = (mJson.items || [])
      .map((item) => {
        const text = item.snippet?.displayMessage?.trim() || '';
        if (!text) return null;
        const badge = item.authorDetails?.isChatOwner
          ? 'broadcaster'
          : item.authorDetails?.isChatModerator
            ? 'moderator'
            : item.authorDetails?.isChatSponsor
              ? 'member'
              : undefined;
        return {
          id: `yt-${item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`}`,
          authorName: item.authorDetails?.displayName || 'YouTube Viewer',
          roleBadge: badge,
          text,
          timestamp: item.snippet?.publishedAt ? Date.parse(item.snippet.publishedAt) : Date.now(),
        };
      })
      .filter((m): m is NonNullable<typeof m> => Boolean(m));

    return {
      ok: true,
      mode: 'official-api' as const,
      channelTitle,
      liveChatId,
      continuation: mJson.nextPageToken || params.continuation || null,
      pollIntervalMs: Math.max(2500, Number(mJson.pollingIntervalMillis) || 4000),
      messages,
    };
  }

  // Path B: Zero-key public live-chat continuation polling directly to youtube.com
  let continuation = params.continuation || null;
  let clientKey = params.apiKey || null;
  let channelTitle: string | undefined;

  if (!continuation || !clientKey) {
    const watchRes = await fetch(
      `https://www.youtube.com/watch?v=${encodeURIComponent(params.videoId)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      }
    );
    if (!watchRes.ok) {
      return {
        ok: false,
        mode: 'public-poll' as const,
        error: `YouTube returned HTTP ${watchRes.status} for video ${params.videoId}.`,
      };
    }
    const html = await watchRes.text();
    const keyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
    const contMatch =
      html.match(/"liveChatRenderer"[\s\S]{0,600}?"continuation":"([^"]+)"/) ||
      html.match(/"subMenuItems"[\s\S]{0,800}?"continuation":"([^"]+)"/);
    const authorMatch = html.match(/"ownerChannelName":"([^"]+)"/);
    clientKey = keyMatch?.[1] || null;
    continuation = contMatch?.[1] || null;
    channelTitle = authorMatch?.[1];

    if (!clientKey || !continuation) {
      return {
        ok: false,
        mode: 'public-poll' as const,
        error:
          'No active public live chat continuation found for this video. Confirm the broadcast is live (or configure YOUTUBE_API_KEY on your local host).',
      };
    }
  }

  const chatRes = await fetch(
    `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(clientKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20250101.00.00',
          },
        },
        continuation,
      }),
    }
  );
  if (!chatRes.ok) {
    return {
      ok: false,
      mode: 'public-poll' as const,
      error: `YouTube live chat endpoint returned HTTP ${chatRes.status}.`,
    };
  }

  const payload = (await chatRes.json()) as {
    continuationContents?: {
      liveChatContinuation?: {
        continuations?: Array<{
          invalidationContinuationData?: { continuation?: string; timeoutMs?: number };
          timedContinuationData?: { continuation?: string; timeoutMs?: number };
        }>;
        actions?: Array<{
          addChatItemAction?: {
            item?: {
              liveChatTextMessageRenderer?: {
                id?: string;
                timestampUsec?: string;
                authorName?: { simpleText?: string };
                message?: { runs?: unknown[] };
                authorBadges?: Array<{
                  liveChatAuthorBadgeRenderer?: { tooltip?: string };
                }>;
              };
            };
          };
        }>;
      };
    };
  };

  const lc = payload.continuationContents?.liveChatContinuation;
  const nextContObj = lc?.continuations?.[0];
  const nextContinuation =
    nextContObj?.invalidationContinuationData?.continuation ||
    nextContObj?.timedContinuationData?.continuation ||
    continuation;
  const pollIntervalMs = Math.max(
    2500,
    Math.min(
      12000,
      Number(
        nextContObj?.invalidationContinuationData?.timeoutMs ||
          nextContObj?.timedContinuationData?.timeoutMs ||
          3500
      )
    )
  );

  const messages = (lc?.actions || [])
    .map((act) => {
      const r = act.addChatItemAction?.item?.liveChatTextMessageRenderer;
      if (!r) return null;
      const text = extractYoutubeTextRuns(r.message?.runs);
      if (!text) return null;
      const tooltips = (r.authorBadges || [])
        .map((b) => (b.liveChatAuthorBadgeRenderer?.tooltip || '').toLowerCase())
        .join(' ');
      const roleBadge = tooltips.includes('owner')
        ? 'broadcaster'
        : tooltips.includes('moderator')
          ? 'moderator'
          : tooltips.includes('member')
            ? 'member'
            : undefined;
      const tsUsec = Number(r.timestampUsec);
      return {
        id: `yt-${r.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`}`,
        authorName: r.authorName?.simpleText || 'YouTube Viewer',
        roleBadge,
        text,
        timestamp: Number.isFinite(tsUsec) && tsUsec > 0 ? Math.floor(tsUsec / 1000) : Date.now(),
      };
    })
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  return {
    ok: true,
    mode: 'public-poll' as const,
    channelTitle,
    continuation: nextContinuation,
    apiKey: clientKey,
    pollIntervalMs,
    messages,
  };
}

function safeSend(ws: WebSocket | undefined, data: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());
  const server = http.createServer(app);

  // 1. Unified LAN ZeroConf Beacon + Invite Room Knock/Admit Signaling Server
  const wssSignal = new WebSocketServer({ noServer: true });
  const socketsByPeerId = new Map<string, WebSocket>();
  const announcements = new Map<string, LanPeerAnnouncement>();
  const rooms = new Map<string, ActiveRoom>();

  function broadcastPeerList() {
    const peers = Array.from(announcements.values());
    const msg = JSON.stringify({ type: 'lan:peers', peers });
    for (const ws of wssSignal.clients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(msg);
    }
  }

  wssSignal.on('connection', (ws) => {
    let boundPeerId: string | null = null;
    let hostedRoomCode: string | null = null;

    safeSend(ws, { type: 'lan:peers', peers: Array.from(announcements.values()) });

    ws.on('message', (raw) => {
      try {
        const parsed = SignalMsgSchema.safeParse(JSON.parse(raw.toString()));
        if (!parsed.success) return;
        const msg = parsed.data;

        if (msg.type === 'lan:announce') {
          boundPeerId = msg.peerId;
          socketsByPeerId.set(msg.peerId, ws);
          announcements.set(msg.peerId, {
            peerId: msg.peerId,
            displayName: msg.displayName,
            role: msg.role,
            roomCode: msg.roomCode,
            roomTitle: msg.roomTitle,
            qualityPreset: msg.qualityPreset || '1080p + 48kHz WAV',
            announcedAt: Date.now(),
            runtimeMode: msg.runtimeMode,
            supportedProtocols: msg.supportedProtocols,
            irohTicket: msg.irohTicket,
          });
          broadcastPeerList();
        } else if (msg.type === 'lan:unannounce') {
          announcements.delete(msg.peerId);
          socketsByPeerId.delete(msg.peerId);
          broadcastPeerList();
        } else if (msg.type === 'lan:list') {
          safeSend(ws, { type: 'lan:peers', peers: Array.from(announcements.values()) });
        } else if (msg.type === 'room:register') {
          boundPeerId = msg.hostPeerId;
          hostedRoomCode = msg.roomCode.toUpperCase();
          socketsByPeerId.set(msg.hostPeerId, ws);
          const existing = rooms.get(hostedRoomCode);
          rooms.set(hostedRoomCode, {
            roomCode: hostedRoomCode,
            hostPeerId: msg.hostPeerId,
            hostName: msg.hostName,
            roomTitle: msg.roomTitle,
            hostWs: ws,
            hostRuntimeMode: msg.runtimeMode,
            hostSupportedProtocols: msg.supportedProtocols,
            hostIrohTicket: msg.irohTicket,
            admittedPeers: existing?.admittedPeers || new Set<string>(),
          });
        } else if (msg.type === 'room:knock') {
          boundPeerId = msg.peerId;
          socketsByPeerId.set(msg.peerId, ws);
          const code = msg.roomCode.toUpperCase();
          const room = rooms.get(code);
          if (!room) {
            safeSend(ws, {
              type: 'room:error',
              roomCode: code,
              message: `Room ${code} is not currently online. Ask the Host to open Fieldcast Studio.`,
            });
            return;
          }

          // Auto-admit LAN peers; require explicit Host Admit for remote invite links
          if (msg.via === 'lan') {
            room.admittedPeers.add(msg.peerId);
            safeSend(ws, {
              type: 'room:admitted',
              roomCode: code,
              hostPeerId: room.hostPeerId,
              hostName: room.hostName,
              roomTitle: room.roomTitle,
              hostRuntimeMode: room.hostRuntimeMode,
              hostSupportedProtocols: room.hostSupportedProtocols,
              hostIrohTicket: room.hostIrohTicket,
            });
            safeSend(room.hostWs, {
              type: 'room:peer-auto-admitted',
              roomCode: code,
              peerId: msg.peerId,
              displayName: msg.displayName,
              sourceSummary: msg.sourceSummary,
              runtimeMode: msg.runtimeMode,
              supportedProtocols: msg.supportedProtocols,
              irohTicket: msg.irohTicket,
            });
          } else {
            safeSend(ws, {
              type: 'room:waiting',
              roomCode: code,
              hostName: room.hostName,
              roomTitle: room.roomTitle,
            });
            safeSend(room.hostWs, {
              type: 'room:knock',
              roomCode: code,
              peerId: msg.peerId,
              displayName: msg.displayName,
              sourceSummary: msg.sourceSummary,
              requestedAt: Date.now(),
              runtimeMode: msg.runtimeMode,
              supportedProtocols: msg.supportedProtocols,
              irohTicket: msg.irohTicket,
              requestedManager: msg.requestedManager,
              managerToken: msg.managerToken,
            });
          }
        } else if (msg.type === 'room:admit') {
          const code = msg.roomCode.toUpperCase();
          const room = rooms.get(code);
          if (!room || room.hostWs !== ws) return;
          room.admittedPeers.add(msg.guestPeerId);
          const guestWs = socketsByPeerId.get(msg.guestPeerId);
          safeSend(guestWs, {
            type: 'room:admitted',
            roomCode: code,
            hostPeerId: room.hostPeerId,
            hostName: room.hostName,
            roomTitle: room.roomTitle,
            hostRuntimeMode: room.hostRuntimeMode,
            hostSupportedProtocols: room.hostSupportedProtocols,
            hostIrohTicket: room.hostIrohTicket,
          });
        } else if (msg.type === 'room:decline') {
          const code = msg.roomCode.toUpperCase();
          const room = rooms.get(code);
          if (!room || room.hostWs !== ws) return;
          const guestWs = socketsByPeerId.get(msg.guestPeerId);
          safeSend(guestWs, {
            type: 'room:declined',
            roomCode: code,
            reason: msg.reason || 'Host declined the join request.',
          });
        } else if (msg.type === 'lan:signal') {
          const target = socketsByPeerId.get(msg.targetPeerId);
          safeSend(target, {
            type: 'lan:signal',
            fromPeerId: msg.fromPeerId,
            displayName: msg.displayName,
            role: msg.role,
            payload: msg.payload,
          });
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      if (boundPeerId) {
        if (socketsByPeerId.get(boundPeerId) === ws) {
          socketsByPeerId.delete(boundPeerId);
        }
        announcements.delete(boundPeerId);
        broadcastPeerList();
      }
      if (hostedRoomCode) {
        const room = rooms.get(hostedRoomCode);
        if (room && room.hostWs === ws) {
          rooms.delete(hostedRoomCode);
        }
      }
    });
  });

  // 2. Local Safe RTMP Multistream Bridge (/ws/rtmp-bridge)
  // Receives WebM/H.264 encoded MediaRecorder chunks from the 1080p Program Compositor
  // and pipes them to parameterized ffmpeg (shell: false) when available locally.
  const wssRtmp = new WebSocketServer({ noServer: true });

  wssRtmp.on('connection', (ws) => {
    const ffmpegProcs: ChildProcess[] = [];

    const stopAll = () => {
      while (ffmpegProcs.length > 0) {
        const p = ffmpegProcs.pop();
        try {
          p?.stdin?.end();
          p?.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
    };

    safeSend(ws, { type: 'rtmp:ready', ffmpegAvailable: FFMPEG_AVAILABLE });

    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        try {
          const raw = JSON.parse(data.toString());
          if (raw?.type === 'rtmp:stop') {
            stopAll();
            safeSend(ws, { type: 'rtmp:status', status: 'idle' });
            return;
          }
          const parsed = RtmpStartSchema.safeParse(raw);
          if (!parsed.success) {
            safeSend(ws, {
              type: 'rtmp:error',
              message: 'Invalid RTMP destination URL or stream key.',
            });
            return;
          }
          stopAll();
          if (!FFMPEG_AVAILABLE) {
            safeSend(ws, {
              type: 'rtmp:status',
              status: 'bridge-missing-ffmpeg',
              message:
                'Local ffmpeg binary not detected in this hosted container. Install ffmpeg locally or run Fieldcast in Tauri 2 to push live RTMP.',
            });
            return;
          }

          for (const target of parsed.data.targets) {
            const fullUrl = target.rtmpUrl.endsWith('/')
              ? `${target.rtmpUrl}${target.streamKey}`
              : `${target.rtmpUrl}/${target.streamKey}`;
            // Strict argument array, shell: false (zero shell injection; never log streamKey)
            const proc = spawn(
              'ffmpeg',
              [
                '-hide_banner',
                '-loglevel',
                'error',
                '-i',
                'pipe:0',
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                '-b:v',
                `${parsed.data.videoBitrateKbps}k`,
                '-maxrate',
                `${parsed.data.videoBitrateKbps}k`,
                '-bufsize',
                `${parsed.data.videoBitrateKbps * 2}k`,
                '-pix_fmt',
                'yuv420p',
                '-g',
                '60',
                '-c:a',
                'aac',
                '-b:a',
                '160k',
                '-ar',
                '48000',
                '-f',
                'flv',
                fullUrl,
              ],
              { shell: false }
            );
            proc.on('error', () => {
              safeSend(ws, {
                type: 'rtmp:target-error',
                targetId: target.id,
                message: 'FFmpeg RTMP encoder failed to start.',
              });
            });
            ffmpegProcs.push(proc);
          }

          safeSend(ws, {
            type: 'rtmp:status',
            status: 'streaming',
            activeCount: ffmpegProcs.length,
          });
        } catch {
          // ignore malformed control message
        }
      } else {
        // Pipe binary encoded Program chunks into every active ffmpeg stdin
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        for (const proc of ffmpegProcs) {
          if (proc.stdin && !proc.stdin.destroyed && proc.stdin.writable) {
            proc.stdin.write(buf);
          }
        }
      }
    });

    ws.on('close', stopAll);
  });

  // 3. Local Streamable HTTP MCP Bridge (/ws/mcp-bridge <-> POST /mcp)
  // Bridges loopback MCP JSON-RPC 2.0 requests from AI agents directly into the active Host studio tab.
  const wssMcp = new WebSocketServer({ noServer: true });
  let mcpHostWs: WebSocket | null = null;
  let mcpEnabled = false;
  let mcpBearerToken = '';
  const pendingMcpCalls = new Map<
    string,
    { resolve: (val: unknown) => void; timer: ReturnType<typeof setTimeout> }
  >();

  wssMcp.on('connection', (ws) => {
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          enabled?: boolean;
          token?: string;
          requestId?: string;
          response?: unknown;
        };
        if (msg.type === 'mcp:register') {
          mcpHostWs = ws;
          mcpEnabled = Boolean(msg.enabled);
          mcpBearerToken = typeof msg.token === 'string' ? msg.token : '';
        } else if (msg.type === 'mcp:response' && msg.requestId) {
          const pending = pendingMcpCalls.get(msg.requestId);
          if (pending) {
            clearTimeout(pending.timer);
            pendingMcpCalls.delete(msg.requestId);
            pending.resolve(msg.response ?? null);
          }
        }
      } catch {
        // ignore malformed MCP bridge frames
      }
    });

    ws.on('close', () => {
      if (mcpHostWs === ws) {
        mcpHostWs = null;
        mcpEnabled = false;
        mcpBearerToken = '';
        for (const [id, pending] of pendingMcpCalls.entries()) {
          clearTimeout(pending.timer);
          pending.resolve({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32000, message: 'Host Studio disconnected from MCP bridge.' },
          });
          pendingMcpCalls.delete(id);
        }
      }
    });
  });

  server.on('upgrade', (request, socket, head) => {
    const url = request.url || '';
    if (url.startsWith('/ws/lan-beacon')) {
      wssSignal.handleUpgrade(request, socket, head, (ws) => {
        wssSignal.emit('connection', ws, request);
      });
    } else if (url.startsWith('/ws/rtmp-bridge')) {
      wssRtmp.handleUpgrade(request, socket, head, (ws) => {
        wssRtmp.emit('connection', ws, request);
      });
    } else if (url.startsWith('/ws/mcp-bridge')) {
      wssMcp.handleUpgrade(request, socket, head, (ws) => {
        wssMcp.emit('connection', ws, request);
      });
    } else if (!isProd && url.startsWith('/__vite_hmr')) {
      // Handled by Vite's attached WebSocket upgrade listener
      return;
    } else {
      socket.destroy();
    }
  });

  // Built-in Streamable HTTP MCP Endpoint (Loopback-only + Constant-Time Bearer Auth + No Wildcard CORS)
  app.post('/mcp', async (req, res) => {
    if (!isLoopbackIp(req.socket.remoteAddress)) {
      res.status(403).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'MCP endpoint accepts loopback (127.0.0.1) connections only.' },
      });
      return;
    }

    // Reject cross-origin browser requests to prevent DNS rebinding / CSRF
    const origin = req.headers.origin;
    if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      res.status(403).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32002, message: 'Cross-origin MCP requests are blocked.' },
      });
      return;
    }

    if (!mcpEnabled || !mcpHostWs || mcpHostWs.readyState !== WebSocket.OPEN) {
      res.status(503).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: {
          code: -32003,
          message: 'Fieldcast MCP server is disabled or no Host studio is active.',
        },
      });
      return;
    }

    const authHeader = String(req.headers.authorization || '');
    const suppliedToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!timingSafeTokenEquals(suppliedToken, mcpBearerToken)) {
      res.status(401).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: { code: -32004, message: 'Invalid or missing MCP Bearer token.' },
      });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.method !== 'string') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' },
      });
      return;
    }

    // Echo optional Mcp-Session-Id for compatibility with 2025 Streamable HTTP clients
    const sessionId =
      typeof req.headers['mcp-session-id'] === 'string'
        ? req.headers['mcp-session-id']
        : body.method === 'initialize'
          ? `fc-${crypto.randomUUID()}`
          : null;
    if (sessionId) {
      res.setHeader('Mcp-Session-Id', sessionId);
    }

    const requestId = `mcp-${crypto.randomUUID()}`;
    const reply = await new Promise<unknown>((resolve) => {
      const timer = setTimeout(() => {
        pendingMcpCalls.delete(requestId);
        resolve({
          jsonrpc: '2.0',
          id: body.id ?? null,
          error: { code: -32005, message: 'Timed out waiting for Host studio response.' },
        });
      }, 12_000);
      pendingMcpCalls.set(requestId, { resolve, timer });
      safeSend(mcpHostWs!, { type: 'mcp:request', requestId, payload: body });
    });

    if (reply === null) {
      res.status(202).end();
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.status(200).json(reply);
  });

  // Safe local YouTube Live Chat polling endpoint (strict 11-char videoId validation; zero SSRF)
  app.post('/api/chat/youtube/poll', async (req, res) => {
    const parsed = YoutubePollSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'Provide a valid 11-character YouTube Video ID.',
      });
      return;
    }
    try {
      const result = await pollYoutubeLiveChat(parsed.data);
      res.status(200).json(result);
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to poll YouTube Live chat.',
      });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      beaconPeers: announcements.size,
      activeRooms: rooms.size,
      ffmpegAvailable: FFMPEG_AVAILABLE,
      mcpEnabled,
    });
  });

  app.get('/api/rtmp/status', (_req, res) => {
    res.json({
      ffmpegAvailable: FFMPEG_AVAILABLE,
      bridgeEndpoint: '/ws/rtmp-bridge',
    });
  });

  // 4. Multi-Account YouTube OAuth 2.0 & Live Broadcast API Proxy
  const ytSessionCookieOpts = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/',
  };

  const ytStateCookieOpts = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/callback',
  };

  app.get('/api/oauth/youtube/status', (req, res) => {
    const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
    res.json({
      configured: isYoutubeOAuthConfigured(),
      redirectUri: getRedirectUri('/auth/callback'),
      accounts: listSessionYoutubeAccounts(sid),
    });
  });

  app.get('/api/oauth/youtube/url', (_req, res) => {
    if (!isYoutubeOAuthConfigured()) {
      res.status(503).json({
        error:
          'YouTube OAuth is not configured yet. Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in Settings > Secrets, or use a manual YouTube stream key.',
        redirectUri: getRedirectUri('/auth/callback'),
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(YT_STATE_COOKIE_NAME, nonce, {
      ...ytStateCookieOpts,
      maxAge: 10 * 60 * 1000,
    });
    res.json({ url: buildYoutubeAuthUrl(state) });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const errorParam = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[YT_STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(YT_STATE_COOKIE_NAME, ytStateCookieOpts);

    if (errorParam || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(false, {
            errorMessage: errorParam || 'Invalid or expired OAuth state. Please try connecting again.',
          })
        );
      return;
    }

    try {
      const tokens = await exchangeYoutubeCode(code);
      const profile = await fetchYoutubeChannelProfile(tokens.accessToken);
      const existingSid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
      const sessionId = getOrCreateSessionId(existingSid);

      const publicAccount = upsertYoutubeAccountInSession(sessionId, {
        id: `yt-oauth-${profile.channelId}`,
        channelId: profile.channelId,
        channelTitle: profile.channelTitle,
        channelHandle: profile.channelHandle,
        avatarUrl: profile.avatarUrl,
        email: profile.email,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: Date.now() + tokens.expiresIn * 1000,
        connectedAt: Date.now(),
      });

      res.cookie(YT_SESSION_COOKIE_NAME, sessionId, {
        ...ytSessionCookieOpts,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.status(200).type('html').send(renderOAuthCallbackHtml(true, { account: publicAccount }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect YouTube account.';
      // Never return 502/503/504 from /auth/callback (proxy warmup interception)
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, { errorMessage: msg }));
    }
  });

  app.delete('/api/oauth/youtube/accounts/:accountId', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ ok: false, error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
    const accountId = String(req.params.accountId || '').trim();
    removeSessionYoutubeAccount(sid, accountId);
    res.json({ ok: true, accounts: listSessionYoutubeAccounts(sid) });
  });

  app.get('/api/youtube/accounts/:accountId/broadcasts', async (req, res) => {
    const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
    const accountId = String(req.params.accountId || '').trim();
    const account = getSessionYoutubeAccount(sid, accountId);
    if (!account) {
      res.status(401).json({
        ok: false,
        error: 'YouTube account session not found or expired. Reconnect this account in Settings.',
      });
      return;
    }
    try {
      const broadcasts = await listYoutubeBroadcasts(account);
      res.json({ ok: true, broadcasts });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load scheduled YouTube broadcasts.',
      });
    }
  });

  app.post('/api/youtube/accounts/:accountId/broadcasts', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ ok: false, error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
    const accountId = String(req.params.accountId || '').trim();
    const account = getSessionYoutubeAccount(sid, accountId);
    if (!account) {
      res.status(401).json({
        ok: false,
        error: 'YouTube account session not found or expired. Reconnect this account in Settings.',
      });
      return;
    }
    const parsed = CreateYoutubeBroadcastSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Check broadcast title and schedule settings.',
      });
      return;
    }
    try {
      const broadcast = await createYoutubeBroadcast(account, parsed.data);
      res.status(201).json({ ok: true, broadcast });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to create YouTube broadcast.',
      });
    }
  });

  app.post('/api/youtube/accounts/:accountId/resolve-ingest', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ ok: false, error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
    const accountId = String(req.params.accountId || '').trim();
    const account = getSessionYoutubeAccount(sid, accountId);
    if (!account) {
      res.status(401).json({
        ok: false,
        error: 'YouTube account session not found or expired. Reconnect this account in Settings.',
      });
      return;
    }
    const parsed = ResolveYoutubeIngestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid broadcast identifier.' });
      return;
    }
    try {
      const resolved = await resolveYoutubeBroadcastIngest(account, parsed.data.broadcastId);
      res.json({ ok: true, ...resolved });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to resolve YouTube stream ingest.',
      });
    }
  });

  app.post('/api/youtube/public-scheduled', async (req, res) => {
    const parsed = PublicYoutubeScheduledSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        broadcasts: [],
        error: parsed.error.issues[0]?.message || 'Provide a valid YouTube @handle.',
      });
      return;
    }
    try {
      const result = await fetchPublicYoutubeScheduledStreams(parsed.data.channelHandle);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        broadcasts: [],
        error:
          err instanceof Error
            ? err.message
            : 'Failed to load public upcoming YouTube streams.',
      });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {
          server,
          path: '/__vite_hmr',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Fieldcast Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Fieldcast server:', err);
  process.exit(1);
});
