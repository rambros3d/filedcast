import { spawn, spawnSync, type ChildProcess } from 'child_process';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';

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
    .max(4),
  videoBitrateKbps: z.number().int().min(1000).max(12000).default(4500),
});

function safeSend(ws: WebSocket | undefined, data: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

async function startServer() {
  const app = express();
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
    } else {
      socket.destroy();
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      beaconPeers: announcements.size,
      activeRooms: rooms.size,
      ffmpegAvailable: FFMPEG_AVAILABLE,
    });
  });

  app.get('/api/rtmp/status', (_req, res) => {
    res.json({
      ffmpegAvailable: FFMPEG_AVAILABLE,
      bridgeEndpoint: '/ws/rtmp-bridge',
    });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
