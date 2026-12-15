import { z } from 'zod';
import type { StudioCommand } from './types';

export const RtmpUrlSchema = z
  .string()
  .trim()
  .refine((u) => u.startsWith('rtmp://') || u.startsWith('rtmps://'), {
    message: 'RTMP server URL must start with rtmp:// or rtmps://',
  });

export const RtmpTargetInputSchema = z.object({
  platform: z.enum(['YouTube', 'Twitch', 'Kick', 'Custom']),
  label: z.string().trim().min(1, 'Account name is required').max(64),
  rtmpUrl: RtmpUrlSchema,
  streamKey: z.string().trim().min(4, 'Stream key must be at least 4 characters').max(256),
  channelHandle: z.string().trim().max(120).optional().default(''),
});

export const ScheduledBroadcastInputSchema = z.object({
  title: z.string().trim().min(1, 'Stream title is required').max(100),
  description: z.string().trim().max(500).optional().default(''),
  privacyStatus: z.enum(['public', 'unlisted', 'private']).default('unlisted'),
  scheduledStartTime: z.string().trim().max(64).nullable().optional(),
  latencyPreference: z.enum(['normal', 'low', 'ultraLow']).default('low'),
  streamKeyOverride: z.string().trim().max(256).optional().default(''),
});

const RemoteSourceDescriptorSchema = z.object({
  sourceId: z.string().min(1).max(80),
  streamId: z.string().min(1).max(120),
  kind: z.enum(['camera', 'screen']),
  label: z.string().min(1).max(64),
});

export const StudioCommandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('peer:hello'),
    peerId: z.string().min(1),
    displayName: z.string().min(1).max(64),
    role: z.enum(['host', 'guest']),
  }),
  z.object({
    type: z.literal('peer:state'),
    peerId: z.string().min(1),
    micMuted: z.boolean(),
    cameraOff: z.boolean(),
    recording: z.boolean(),
  }),
  z.object({
    type: z.literal('sources:sync'),
    peerId: z.string().min(1),
    ownerName: z.string().min(1).max(64),
    ownerRole: z.enum(['host', 'guest']),
    sources: z.array(RemoteSourceDescriptorSchema).max(8),
  }),
  z.object({
    type: z.literal('rtc:renegotiate'),
    kind: z.enum(['offer', 'answer']),
    sdp: z.string().min(10),
  }),
  z.object({
    type: z.literal('rec:countdown'),
    sessionId: z.string().min(1),
    sessionTitle: z.string(),
    qualityPreset: z.enum(['1080p-wav', '720p-wav', 'audio-only-wav']),
    startEpochMs: z.number(),
    seconds: z.number().int().min(0).max(10),
  }),
  z.object({
    type: z.literal('rec:start'),
    sessionId: z.string().min(1),
    sessionTitle: z.string(),
    qualityPreset: z.enum(['1080p-wav', '720p-wav', 'audio-only-wav']),
    startEpochMs: z.number(),
  }),
  z.object({
    type: z.literal('rec:stop'),
    sessionId: z.string().min(1),
    durationUs: z.number(),
  }),
  z.object({
    type: z.literal('marker:add'),
    marker: z.object({
      id: z.string(),
      sessionId: z.string(),
      offsetUs: z.number(),
      authorPeerId: z.string(),
      authorName: z.string(),
      category: z.enum(['Highlight', 'Cut', 'Chapter', 'Note']),
      label: z.string(),
      createdAt: z.number(),
    }),
  }),
  z.object({
    type: z.literal('chat:send'),
    message: z.object({
      id: z.string(),
      senderPeerId: z.string(),
      senderName: z.string(),
      role: z.enum(['host', 'guest']),
      text: z.string().max(1000),
      timestamp: z.number(),
    }),
  }),
  z.object({
    type: z.literal('pad:trigger'),
    padId: z.string(),
    label: z.string(),
    senderName: z.string(),
  }),
  z.object({
    type: z.literal('chunk:meta'),
    transferId: z.string(),
    sessionId: z.string(),
    peerId: z.string(),
    peerName: z.string(),
    trackKind: z.enum(['audio-wav', 'video', 'screen', 'program']),
    sequenceIndex: z.number().int().nonnegative(),
    mimeType: z.string(),
    sampleRate: z.number().optional(),
    channels: z.number().optional(),
    offsetUs: z.number(),
    durationUs: z.number(),
    byteLength: z.number().int().nonnegative(),
    totalFrames: z.number().int().positive(),
    sha256: z.string().min(8),
  }),
  z.object({
    type: z.literal('chunk:ack'),
    transferId: z.string(),
    key: z.string(),
    sha256: z.string(),
    ok: z.boolean(),
    error: z.string().optional(),
  }),
  z.object({
    type: z.literal('room:call_mode'),
    mode: z.enum(['meeting', 'streaming']),
    hostName: z.string().max(64),
  }),
  z.object({
    type: z.literal('room:roster'),
    participants: z
      .array(
        z.object({
          peerId: z.string().min(1).max(80),
          displayName: z.string().min(1).max(64),
          role: z.enum(['host', 'guest']),
          isManager: z.boolean().optional(),
          micMuted: z.boolean(),
          cameraOff: z.boolean(),
          cameraCount: z.number().int().min(0).max(8),
          screenCount: z.number().int().min(0).max(8),
          protocol: z.enum(['webrtc', 'iroh-live']).optional(),
        })
      )
      .max(32),
  }),
]);

export function parseStudioCommand(raw: string): StudioCommand | null {
  try {
    const json = JSON.parse(raw);
    const parsed = StudioCommandSchema.safeParse(json);
    return parsed.success ? (parsed.data as StudioCommand) : null;
  } catch {
    return null;
  }
}
