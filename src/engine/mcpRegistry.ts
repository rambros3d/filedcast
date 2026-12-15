import type {
  AgendaItemStatus,
  AudioEffectSettings,
  BroadcastTimerMode,
  CustomSourceKind,
  DirectorActionPayload,
  LowerThirdItem,
  MarkerCategory,
  PipCorner,
  SlideFitMode,
  StreamChatPlatform,
  TransitionMode,
  VideoEffectSettings,
  VideoPresetId,
} from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';
import { useCustomSourcesStore } from '../stores/useCustomSourcesStore';
import { useDirectorStore } from '../stores/useDirectorStore';
import { useEffectsStore } from '../stores/useEffectsStore';
import { useGovernanceStore } from '../stores/useGovernanceStore';
import { useStreamChatStore } from '../stores/useStreamChatStore';
import { invokeTauriCommand, isTauriRuntime, listenTauriEvent } from './runtimeBridge';
import {
  executeStudioControlAction,
  type ControlBusRuntimeContext,
} from './studioControlBus';

export interface McpJsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpJsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export const MCP_RESOURCES = [
  {
    uri: 'fieldcast://studio/state',
    name: 'Studio State',
    description: 'Live snapshot of room metadata, active scene, recording/RTMP state, and permissions.',
    mimeType: 'application/json',
  },
  {
    uri: 'fieldcast://studio/scenes',
    name: 'Broadcast Scenes',
    description: 'All scenes, pinned source IDs, layout templates, PiP corners, and slate settings.',
    mimeType: 'application/json',
  },
  {
    uri: 'fieldcast://studio/people',
    name: 'People & Streams',
    description: 'Connected peers, camera/screen/chat sources, mute/blank/gain overrides, managers, and waiting room queue.',
    mimeType: 'application/json',
  },
  {
    uri: 'fieldcast://studio/overlays',
    name: 'Overlays & Soundboard',
    description: 'Lower thirds, active lower third, ticker text, show bug, pinned chat spotlight, and soundboard pads.',
    mimeType: 'application/json',
  },
  {
    uri: 'fieldcast://studio/markers',
    name: 'Session Markers',
    description: 'Chronological timeline markers dropped in the active studio session.',
    mimeType: 'application/json',
  },
  {
    uri: 'fieldcast://studio/live_chat',
    name: 'Live Stream Chat',
    description: 'Recent Twitch and YouTube Live viewer chat messages and currently pinned on-air message.',
    mimeType: 'application/json',
  },
  {
    uri: 'fieldcast://studio/sources',
    name: 'Virtual Broadcast Sources',
    description: 'State of Local Video & B-Roll Player, Image/PDF Slide Deck, and Live Agenda & Broadcast Timer sources.',
    mimeType: 'application/json',
  },
];

export const MCP_TOOLS = [
  {
    name: 'get_studio_state',
    description: 'Return the complete live Fieldcast studio state (scenes, sources, peers, waiting room, overlays, live chat, recording/RTMP).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'switch_scene',
    description: 'Switch the live broadcast Program scene by scene ID or scene name.',
    inputSchema: {
      type: 'object',
      properties: { sceneId: { type: 'string', description: 'Scene ID or exact scene name.' } },
      required: ['sceneId'],
    },
  },
  {
    name: 'create_scene',
    description: 'Create a new live broadcast scene with optional pinned source IDs.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        initialSourceIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['name'],
    },
  },
  {
    name: 'update_scene_layout',
    description: 'Change a scene layout template ID, autoLayout flag, or PiP corner (tl/tr/bl/br).',
    inputSchema: {
      type: 'object',
      properties: {
        sceneId: { type: 'string' },
        layoutId: { type: 'string' },
        autoLayout: { type: 'boolean' },
        pipCorner: { type: 'string', enum: ['tl', 'tr', 'bl', 'br'] },
      },
      required: ['sceneId'],
    },
  },
  {
    name: 'pin_source_to_scene',
    description: 'Toggle whether a camera, screen, or chat source is pinned in a scene.',
    inputSchema: {
      type: 'object',
      properties: {
        sceneId: { type: 'string' },
        sourceId: { type: 'string' },
      },
      required: ['sceneId', 'sourceId'],
    },
  },
  {
    name: 'promote_source_to_hero',
    description: 'Promote a pinned source to the primary hero slot of a scene.',
    inputSchema: {
      type: 'object',
      properties: {
        sceneId: { type: 'string' },
        sourceId: { type: 'string' },
      },
      required: ['sceneId', 'sourceId'],
    },
  },
  {
    name: 'set_transition_mode',
    description: 'Set scene transition style (cut or fade).',
    inputSchema: {
      type: 'object',
      properties: { mode: { type: 'string', enum: ['cut', 'fade'] } },
      required: ['mode'],
    },
  },
  {
    name: 'toggle_lower_third',
    description: 'Show or hide an existing lower third banner on air by ID.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'create_lower_third',
    description: 'Create a new lower third graphic with name, subtitle, and accent color.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        title: { type: 'string' },
        accent: { type: 'string', enum: ['crimson', 'emerald', 'slate'] },
      },
      required: ['name', 'title'],
    },
  },
  {
    name: 'set_ticker',
    description: 'Enable/disable or update the scrolling broadcast ticker banner.',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        text: { type: 'string' },
      },
    },
  },
  {
    name: 'set_show_bug',
    description: 'Toggle the top-right broadcast show bug overlay.',
    inputSchema: {
      type: 'object',
      properties: { enabled: { type: 'boolean' } },
      required: ['enabled'],
    },
  },
  {
    name: 'set_video_effects',
    description: 'Configure on-device video look preset, low-light lift, touch-up, brightness, contrast, saturation, warmth, or vignette.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: { type: 'string' },
        preset: { type: 'string', enum: ['natural', 'meet-auto', 'low-light', 'warm-studio', 'crisp-desk'] },
        autoLowLight: { type: 'boolean' },
        touchUp: { type: 'string', enum: ['off', 'subtle', 'studio'] },
        brightness: { type: 'number' },
        contrast: { type: 'number' },
        saturation: { type: 'number' },
        warmth: { type: 'number' },
        vignette: { type: 'boolean' },
        bypassRaw: { type: 'boolean' },
      },
    },
  },
  {
    name: 'set_audio_effects',
    description: 'Configure studio microphone DSP (noiseReduction, highPassEnabled, voiceClarityEq, autoLevelCompressor, rawBypass).',
    inputSchema: {
      type: 'object',
      properties: {
        noiseReduction: { type: 'string', enum: ['off', 'standard', 'strong'] },
        highPassEnabled: { type: 'boolean' },
        voiceClarityEq: { type: 'boolean' },
        autoLevelCompressor: { type: 'boolean' },
        rawBypass: { type: 'boolean' },
      },
    },
  },
  {
    name: 'mute_peer',
    description: 'Mute or unmute a connected guest peer in the Host audio mixer.',
    inputSchema: {
      type: 'object',
      properties: {
        peerId: { type: 'string' },
        muted: { type: 'boolean' },
      },
      required: ['peerId', 'muted'],
    },
  },
  {
    name: 'set_peer_volume',
    description: 'Adjust a connected guest audio gain multiplier from 0.0 (0%) to 2.0 (200%).',
    inputSchema: {
      type: 'object',
      properties: {
        peerId: { type: 'string' },
        volume: { type: 'number', minimum: 0, maximum: 2 },
      },
      required: ['peerId', 'volume'],
    },
  },
  {
    name: 'blank_source_video',
    description: 'Hide (blank to matte black without shifting layout geometry) or restore a video stream in Studio/Program/RTMP.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: { type: 'string' },
        blanked: { type: 'boolean' },
      },
      required: ['sourceId', 'blanked'],
    },
  },
  {
    name: 'admit_guest',
    description: 'Admit a waiting guest from the Waiting Room queue by peerId.',
    inputSchema: {
      type: 'object',
      properties: { peerId: { type: 'string' } },
      required: ['peerId'],
    },
  },
  {
    name: 'decline_guest',
    description: 'Decline a waiting guest from the Waiting Room queue by peerId.',
    inputSchema: {
      type: 'object',
      properties: { peerId: { type: 'string' } },
      required: ['peerId'],
    },
  },
  {
    name: 'set_peer_manager',
    description: 'Promote a connected guest to Manager (Co-Director) or revoke Manager access.',
    inputSchema: {
      type: 'object',
      properties: {
        peerId: { type: 'string' },
        isManager: { type: 'boolean' },
      },
      required: ['peerId', 'isManager'],
    },
  },
  {
    name: 'drop_marker',
    description: 'Drop a timestamped editorial marker (Highlight, Cut, Chapter, or Note) on the recording timeline.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['Highlight', 'Cut', 'Chapter', 'Note'] },
        label: { type: 'string' },
      },
      required: ['category', 'label'],
    },
  },
  {
    name: 'trigger_sound_pad',
    description: 'Play a studio soundboard pad by ID or label.',
    inputSchema: {
      type: 'object',
      properties: { padId: { type: 'string' } },
      required: ['padId'],
    },
  },
  {
    name: 'send_studio_chat',
    description: 'Post a P2P studio chat message visible to the Host and connected peers.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
  },
  {
    name: 'connect_stream_chat',
    description: 'Connect a live Twitch channel or YouTube Live video URL/ID as an audience chat source.',
    inputSchema: {
      type: 'object',
      properties: {
        platform: { type: 'string', enum: ['twitch', 'youtube'] },
        target: { type: 'string', description: 'Twitch channel name/URL or YouTube live URL/video ID.' },
      },
      required: ['platform', 'target'],
    },
  },
  {
    name: 'disconnect_stream_chat',
    description: 'Disconnect an active Twitch or YouTube live chat source.',
    inputSchema: {
      type: 'object',
      properties: { platform: { type: 'string', enum: ['twitch', 'youtube'] } },
      required: ['platform'],
    },
  },
  {
    name: 'pin_chat_message_on_air',
    description: 'Highlight a Twitch or YouTube viewer chat message on the live broadcast Program stage, or pass null/empty messageId to clear.',
    inputSchema: {
      type: 'object',
      properties: { messageId: { type: ['string', 'null'] } },
    },
  },
  {
    name: 'toggle_chat_scene_source',
    description: 'Enable or disable the Live Chat Box canvas tile so it can be pinned inside scenes.',
    inputSchema: {
      type: 'object',
      properties: { enabled: { type: 'boolean' } },
      required: ['enabled'],
    },
  },
  {
    name: 'start_recording',
    description: 'Start synchronized local 48kHz WAV + HD ISO recording across all connected peers (requires lifecycle scope).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'stop_recording',
    description: 'Stop active studio recording (requires lifecycle scope).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'start_rtmp_stream',
    description: 'Start live RTMP multistreaming to enabled destinations (requires lifecycle scope).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'stop_rtmp_stream',
    description: 'Stop live RTMP multistreaming (requires lifecycle scope).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'disconnect_peer',
    description: 'Disconnect a guest peer from the studio session (requires lifecycle scope).',
    inputSchema: {
      type: 'object',
      properties: { peerId: { type: 'string' } },
      required: ['peerId'],
    },
  },
  {
    name: 'toggle_custom_source',
    description: 'Enable or disable a virtual broadcast source on stage ("media" video player, "slides" deck, or "agenda" timer board).',
    inputSchema: {
      type: 'object',
      properties: {
        sourceKind: { type: 'string', enum: ['media', 'slides', 'agenda'] },
        enabled: { type: 'boolean' },
      },
      required: ['sourceKind', 'enabled'],
    },
  },
  {
    name: 'control_video_source',
    description: 'Control the Local Video & B-Roll Player (play, pause, restart, seek, loop, mute, volume, select clip).',
    inputSchema: {
      type: 'object',
      properties: {
        op: {
          type: 'string',
          enum: ['play', 'pause', 'restart', 'seek', 'set_loop', 'set_mute', 'set_volume', 'select_clip'],
        },
        clipId: { type: 'string', description: 'Clip ID or exact clip filename when op is select_clip.' },
        timeSec: { type: 'number', description: 'Target timestamp in seconds when op is seek.' },
        value: { description: 'Boolean (for loop/mute) or number 0..1 (for volume).' },
      },
      required: ['op'],
    },
  },
  {
    name: 'step_slide_deck',
    description: 'Advance, rewind, jump to a 0-based slide index, or change framing on the Image/PDF Slide Deck source.',
    inputSchema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['next', 'prev', 'goto', 'set_fit', 'set_show_number'] },
        index: { type: 'number', description: '0-based slide index when op is goto.' },
        fitMode: { type: 'string', enum: ['contain', 'cover'] },
        showNumber: { type: 'boolean' },
      },
      required: ['op'],
    },
  },
  {
    name: 'set_agenda_items',
    description: 'Replace the Live Agenda title, visibility toggles, and/or talking-point topic list.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        showAgenda: { type: 'boolean' },
        showTimer: { type: 'boolean' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              status: { type: 'string', enum: ['upcoming', 'active', 'done'] },
            },
            required: ['text'],
          },
        },
      },
    },
  },
  {
    name: 'set_active_agenda_item',
    description: 'Step to the next/previous topic, mark a topic active or done, or add/remove an agenda item.',
    inputSchema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['next', 'prev', 'set_active', 'toggle_done', 'add', 'remove'] },
        itemId: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['op'],
    },
  },
  {
    name: 'control_broadcast_timer',
    description: 'Start, pause, reset, change mode (countdown/stopwatch/clock), or set duration (seconds) of the Broadcast Timer.',
    inputSchema: {
      type: 'object',
      properties: {
        op: { type: 'string', enum: ['start', 'pause', 'reset', 'set_mode', 'set_duration'] },
        mode: { type: 'string', enum: ['countdown', 'stopwatch', 'clock'] },
        durationSec: { type: 'number' },
      },
      required: ['op'],
    },
  },
];

function readResourcePayload(uri: string, ctx: ControlBusRuntimeContext): unknown | null {
  const b = useBroadcastStore.getState();
  const d = useDirectorStore.getState();
  const e = useEffectsStore.getState();
  const g = useGovernanceStore.getState();
  const sc = useStreamChatStore.getState();

  const sources = ctx.allSources.map((s) => ({
    sourceId: s.sourceId,
    ownerPeerId: s.ownerPeerId,
    ownerName: s.ownerName,
    ownerRole: s.ownerRole,
    kind: s.kind,
    label: s.label,
    muted: Boolean(s.muted),
    cameraOff: Boolean(s.cameraOff),
    videoBlanked: Boolean(s.videoBlanked),
  }));

  if (uri === 'fieldcast://studio/state') {
    return {
      roomCode: ctx.roomCode,
      roomTitle: ctx.roomTitle,
      hostPeerId: ctx.hostPeerId,
      hostName: ctx.hostName,
      activeSceneId: b.activeSceneId,
      transitionMode: b.transitionMode,
      recordingState: ctx.recordingState,
      isLiveRtmp: ctx.isLiveRtmp,
      connectedPeersCount: ctx.peers.length,
      waitingRoomCount: ctx.knocks.length,
      sourcesCount: sources.length,
      chatSceneSourceEnabled: sc.chatSceneSourceEnabled,
      twitch: { channel: sc.twitchChannel, state: sc.twitchState },
      youtube: { target: sc.youtubeTarget, state: sc.youtubeState },
      pinnedChatMessage: sc.pinnedMessage,
      mcpPermissions: g.mcpPermissions,
      remoteControlPaused: g.remoteControlPaused,
      audioEffects: e.audio,
    };
  }
  if (uri === 'fieldcast://studio/scenes') {
    return {
      activeSceneId: b.activeSceneId,
      transitionMode: b.transitionMode,
      scenes: b.scenes,
    };
  }
  if (uri === 'fieldcast://studio/people') {
    return {
      host: { peerId: ctx.hostPeerId, displayName: ctx.hostName },
      peers: ctx.peers.map((p) => ({
        peerId: p.peerId,
        displayName: p.displayName,
        role: p.role,
        isManager: Boolean(g.managerPeerIds[p.peerId]),
        protocol: p.protocol,
        connectionState: p.connectionState,
        muted: Boolean(d.mutedPeerIds[p.peerId]),
        volume: d.peerVolumes[p.peerId] ?? 1,
      })),
      sources,
      waitingRoom: ctx.knocks,
    };
  }
  if (uri === 'fieldcast://studio/overlays') {
    return {
      lowerThirds: b.lowerThirds,
      activeLowerThirdId: b.activeLowerThirdId,
      tickerEnabled: b.tickerEnabled,
      tickerText: b.tickerText,
      showBugEnabled: b.showBugEnabled,
      pinnedChatMessage: sc.pinnedMessage,
      soundPads: ctx.soundPads.map((p) => ({ id: p.id, label: p.label, hotkey: p.hotkey })),
    };
  }
  if (uri === 'fieldcast://studio/markers') {
    return { markers: ctx.markers };
  }
  if (uri === 'fieldcast://studio/live_chat') {
    return {
      twitch: { channel: sc.twitchChannel, state: sc.twitchState, error: sc.twitchError },
      youtube: { target: sc.youtubeTarget, state: sc.youtubeState, error: sc.youtubeError },
      chatSceneSourceEnabled: sc.chatSceneSourceEnabled,
      pinnedMessage: sc.pinnedMessage,
      messages: sc.messages.slice(-60),
    };
  }
  if (uri === 'fieldcast://studio/sources') {
    return useCustomSourcesStore.getState().getSnapshot();
  }
  return null;
}

function mapToolToDirectorAction(
  name: string,
  args: Record<string, unknown>
): DirectorActionPayload | null {
  switch (name) {
    case 'switch_scene':
      return { kind: 'scene:switch', sceneId: String(args.sceneId || '') };
    case 'create_scene':
      return {
        kind: 'scene:create',
        name: String(args.name || ''),
        initialSourceIds: Array.isArray(args.initialSourceIds)
          ? args.initialSourceIds.map(String)
          : undefined,
      };
    case 'pin_source_to_scene':
      return {
        kind: 'scene:toggle_source',
        sceneId: String(args.sceneId || ''),
        sourceId: String(args.sourceId || ''),
      };
    case 'promote_source_to_hero':
      return {
        kind: 'scene:promote_hero',
        sceneId: String(args.sceneId || ''),
        sourceId: String(args.sourceId || ''),
      };
    case 'set_transition_mode':
      return {
        kind: 'transition:set',
        mode: (args.mode === 'cut' ? 'cut' : 'fade') as TransitionMode,
      };
    case 'toggle_lower_third':
      return { kind: 'overlay:toggle_lower_third', id: String(args.id || '') };
    case 'create_lower_third':
      return {
        kind: 'overlay:add_lower_third',
        name: String(args.name || ''),
        title: String(args.title || ''),
        accent: (
          args.accent === 'emerald' || args.accent === 'slate' ? args.accent : 'crimson'
        ) as LowerThirdItem['accent'],
      };
    case 'set_ticker':
      return {
        kind: 'overlay:set_ticker',
        enabled: typeof args.enabled === 'boolean' ? args.enabled : undefined,
        text: typeof args.text === 'string' ? args.text : undefined,
      };
    case 'set_show_bug':
      return { kind: 'overlay:set_show_bug', enabled: Boolean(args.enabled) };
    case 'set_video_effects': {
      const patch: Partial<VideoEffectSettings> = {};
      if (typeof args.preset === 'string') patch.preset = args.preset as VideoPresetId;
      if (typeof args.autoLowLight === 'boolean') patch.autoLowLight = args.autoLowLight;
      if (args.touchUp === 'off' || args.touchUp === 'subtle' || args.touchUp === 'studio') {
        patch.touchUp = args.touchUp;
      }
      if (typeof args.brightness === 'number') patch.brightness = args.brightness;
      if (typeof args.contrast === 'number') patch.contrast = args.contrast;
      if (typeof args.saturation === 'number') patch.saturation = args.saturation;
      if (typeof args.warmth === 'number') patch.warmth = args.warmth;
      if (typeof args.vignette === 'boolean') patch.vignette = args.vignette;
      if (typeof args.bypassRaw === 'boolean') patch.bypassRaw = args.bypassRaw;
      return {
        kind: 'effects:set_video',
        sourceId: typeof args.sourceId === 'string' ? args.sourceId : undefined,
        patch,
      };
    }
    case 'set_audio_effects': {
      const patch: Partial<AudioEffectSettings> = {};
      if (
        args.noiseReduction === 'off' ||
        args.noiseReduction === 'standard' ||
        args.noiseReduction === 'strong'
      ) {
        patch.noiseReduction = args.noiseReduction;
      }
      if (typeof args.highPassEnabled === 'boolean') patch.highPassEnabled = args.highPassEnabled;
      if (typeof args.voiceClarityEq === 'boolean') patch.voiceClarityEq = args.voiceClarityEq;
      if (typeof args.autoLevelCompressor === 'boolean') {
        patch.autoLevelCompressor = args.autoLevelCompressor;
      }
      if (typeof args.rawBypass === 'boolean') patch.rawBypass = args.rawBypass;
      return { kind: 'effects:set_audio', patch };
    }
    case 'mute_peer':
      return { kind: 'people:set_mute', peerId: String(args.peerId || ''), muted: Boolean(args.muted) };
    case 'set_peer_volume':
      return {
        kind: 'people:set_volume',
        peerId: String(args.peerId || ''),
        volume: Number(args.volume ?? 1),
      };
    case 'blank_source_video':
      return {
        kind: 'people:set_blank',
        sourceId: String(args.sourceId || ''),
        blanked: Boolean(args.blanked),
      };
    case 'admit_guest':
      return { kind: 'people:admit_knock', peerId: String(args.peerId || '') };
    case 'decline_guest':
      return { kind: 'people:decline_knock', peerId: String(args.peerId || '') };
    case 'set_peer_manager':
      return {
        kind: 'people:set_manager',
        peerId: String(args.peerId || ''),
        isManager: Boolean(args.isManager),
      };
    case 'drop_marker':
      return {
        kind: 'interaction:drop_marker',
        category: (
          args.category === 'Cut' ||
          args.category === 'Chapter' ||
          args.category === 'Note'
            ? args.category
            : 'Highlight'
        ) as MarkerCategory,
        label: String(args.label || 'MCP Marker'),
      };
    case 'trigger_sound_pad':
      return { kind: 'interaction:trigger_pad', padId: String(args.padId || '') };
    case 'send_studio_chat':
      return { kind: 'interaction:send_chat', text: String(args.text || '') };
    case 'connect_stream_chat':
      return {
        kind: 'chat:connect_stream',
        platform: (args.platform === 'youtube' ? 'youtube' : 'twitch') as StreamChatPlatform,
        target: String(args.target || ''),
      };
    case 'disconnect_stream_chat':
      return {
        kind: 'chat:disconnect_stream',
        platform: (args.platform === 'youtube' ? 'youtube' : 'twitch') as StreamChatPlatform,
      };
    case 'pin_chat_message_on_air':
      return {
        kind: 'chat:pin_message',
        messageId:
          typeof args.messageId === 'string' && args.messageId.trim()
            ? args.messageId.trim()
            : null,
      };
    case 'toggle_chat_scene_source':
      return { kind: 'chat:toggle_scene_source', enabled: Boolean(args.enabled) };
    case 'start_recording':
      return { kind: 'lifecycle:start_recording' };
    case 'stop_recording':
      return { kind: 'lifecycle:stop_recording' };
    case 'start_rtmp_stream':
      return { kind: 'lifecycle:start_rtmp' };
    case 'stop_rtmp_stream':
      return { kind: 'lifecycle:stop_rtmp' };
    case 'disconnect_peer':
      return { kind: 'people:disconnect', peerId: String(args.peerId || '') };
    case 'toggle_custom_source': {
      const sk =
        args.sourceKind === 'media' || args.sourceKind === 'slides' || args.sourceKind === 'agenda'
          ? (args.sourceKind as CustomSourceKind)
          : 'agenda';
      return { kind: 'source:toggle_custom', sourceKind: sk, enabled: Boolean(args.enabled) };
    }
    case 'control_video_source':
      return {
        kind: 'media:control',
        op: String(args.op || 'play') as Extract<DirectorActionPayload, { kind: 'media:control' }>['op'],
        clipId: typeof args.clipId === 'string' ? args.clipId : undefined,
        timeSec: typeof args.timeSec === 'number' ? args.timeSec : undefined,
        value:
          typeof args.value === 'boolean' || typeof args.value === 'number'
            ? args.value
            : undefined,
      };
    case 'step_slide_deck':
      return {
        kind: 'slides:control',
        op: String(args.op || 'next') as Extract<DirectorActionPayload, { kind: 'slides:control' }>['op'],
        index: typeof args.index === 'number' ? args.index : undefined,
        fitMode: (args.fitMode === 'cover' ? 'cover' : 'contain') as SlideFitMode,
        showNumber: typeof args.showNumber === 'boolean' ? args.showNumber : undefined,
      };
    case 'set_agenda_items':
      return {
        kind: 'agenda:set_config',
        title: typeof args.title === 'string' ? args.title : undefined,
        showAgenda: typeof args.showAgenda === 'boolean' ? args.showAgenda : undefined,
        showTimer: typeof args.showTimer === 'boolean' ? args.showTimer : undefined,
        items: Array.isArray(args.items)
          ? (args.items as Array<{ text?: unknown; status?: unknown }>).map((it) => ({
              text: String(it?.text || ''),
              status:
                it?.status === 'active' || it?.status === 'done' || it?.status === 'upcoming'
                  ? (it.status as AgendaItemStatus)
                  : undefined,
            }))
          : undefined,
      };
    case 'set_active_agenda_item':
      return {
        kind: 'agenda:step_topic',
        op: String(args.op || 'next') as Extract<DirectorActionPayload, { kind: 'agenda:step_topic' }>['op'],
        itemId: typeof args.itemId === 'string' ? args.itemId : undefined,
        text: typeof args.text === 'string' ? args.text : undefined,
      };
    case 'control_broadcast_timer':
      return {
        kind: 'timer:control',
        op: String(args.op || 'start') as Extract<DirectorActionPayload, { kind: 'timer:control' }>['op'],
        mode:
          args.mode === 'stopwatch' || args.mode === 'clock' || args.mode === 'countdown'
            ? (args.mode as BroadcastTimerMode)
            : undefined,
        durationSec: typeof args.durationSec === 'number' ? args.durationSec : undefined,
      };
    default:
      return null;
  }
}

export async function handleMcpJsonRpcRequest(
  req: McpJsonRpcRequest,
  ctx: ControlBusRuntimeContext
): Promise<McpJsonRpcResponse | null> {
  const id = req.id !== undefined ? req.id : null;
  const method = req.method;
  const params = (req.params || {}) as Record<string, unknown>;

  // JSON-RPC notifications (no id) require no response payload
  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return null;
  }

  if (method === 'initialize') {
    const requestedVersion =
      typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26';
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: requestedVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: {
          name: 'fieldcast-studio-mcp',
          version: '1.0.0',
        },
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'resources/list') {
    return { jsonrpc: '2.0', id, result: { resources: MCP_RESOURCES } };
  }

  if (method === 'resources/read') {
    const uri = String(params.uri || '');
    const payload = readResourcePayload(uri, ctx);
    if (!payload) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown resource URI: ${uri}` },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      },
    };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
  }

  if (method === 'tools/call') {
    const toolName = String(params.name || '');
    const args = ((params.arguments || {}) as Record<string, unknown>);

    if (toolName === 'get_studio_state') {
      const fullState = {
        studio: readResourcePayload('fieldcast://studio/state', ctx),
        scenes: readResourcePayload('fieldcast://studio/scenes', ctx),
        people: readResourcePayload('fieldcast://studio/people', ctx),
        overlays: readResourcePayload('fieldcast://studio/overlays', ctx),
        liveChat: readResourcePayload('fieldcast://studio/live_chat', ctx),
        customSources: readResourcePayload('fieldcast://studio/sources', ctx),
      };
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(fullState, null, 2) }],
          isError: false,
        },
      };
    }

    // Compound layout update tool
    if (toolName === 'update_scene_layout') {
      const sceneId = String(args.sceneId || '');
      const results: string[] = [];
      if (typeof args.layoutId === 'string') {
        const r = await executeStudioControlAction(
          ctx,
          { type: 'mcp', peerId: 'mcp-agent', name: 'MCP Agent' },
          {
            kind: 'scene:set_layout',
            sceneId,
            layoutId: args.layoutId,
            autoLayout: typeof args.autoLayout === 'boolean' ? args.autoLayout : false,
          }
        );
        if (!r.ok) {
          return {
            jsonrpc: '2.0',
            id,
            result: { content: [{ type: 'text', text: r.error || r.summary }], isError: true },
          };
        }
        results.push(r.summary);
      }
      if (args.pipCorner === 'tl' || args.pipCorner === 'tr' || args.pipCorner === 'bl' || args.pipCorner === 'br') {
        const r = await executeStudioControlAction(
          ctx,
          { type: 'mcp', peerId: 'mcp-agent', name: 'MCP Agent' },
          { kind: 'scene:set_pip_corner', sceneId, corner: args.pipCorner as PipCorner }
        );
        if (!r.ok) {
          return {
            jsonrpc: '2.0',
            id,
            result: { content: [{ type: 'text', text: r.error || r.summary }], isError: true },
          };
        }
        results.push(r.summary);
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: results.join('; ') || 'No layout changes applied.' }],
          isError: false,
        },
      };
    }

    const action = mapToolToDirectorAction(toolName, args);
    if (!action) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown MCP tool: ${toolName}` },
      };
    }

    const res = await executeStudioControlAction(
      ctx,
      { type: 'mcp', peerId: 'mcp-agent', name: 'MCP Agent' },
      action
    );
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { ok: res.ok, summary: res.summary, ...(res.data || {}), ...(res.error ? { error: res.error } : {}) },
              null,
              2
            ),
          },
        ],
        isError: !res.ok,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Unsupported MCP method: ${method}` },
  };
}

/**
 * Connects the active Host runtime to the local Streamable HTTP MCP transport:
 * - On Tauri Desktop: configures the embedded Rust Axum `/mcp` endpoint and answers `mcp:request` events.
 * - On Web/Node Host: connects `/ws/mcp-bridge` to the local Express server to answer `POST /mcp` requests.
 */
export class McpHostBridgeClient {
  private ws: WebSocket | null = null;
  private nativeUnlisten: (() => void) | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private getContext: () => ControlBusRuntimeContext;
  private enabled = false;
  private token = '';
  private disposed = false;

  constructor(getContext: () => ControlBusRuntimeContext) {
    this.getContext = getContext;
  }

  public async configure(enabled: boolean, token: string, lanPort?: number): Promise<void> {
    this.enabled = enabled;
    this.token = token;
    const gov = useGovernanceStore.getState();

    if (isTauriRuntime()) {
      const endpointPort = lanPort && lanPort > 0 ? lanPort : 47832;
      const endpointUrl = `http://127.0.0.1:${endpointPort}/mcp`;
      try {
        await invokeTauriCommand('mcp_configure', { enabled, token });
        gov.setMcpStatus({ endpointUrl, bridgeConnected: enabled, error: null });
        if (enabled && !this.nativeUnlisten) {
          this.nativeUnlisten = await listenTauriEvent<{
            requestId: string;
            payload: McpJsonRpcRequest;
          }>('mcp:request', async (evt) => {
            if (!evt?.requestId || !evt.payload) return;
            const reply = await handleMcpJsonRpcRequest(evt.payload, this.getContext());
            await invokeTauriCommand('mcp_respond', {
              requestId: evt.requestId,
              response: reply,
            });
          });
        } else if (!enabled && this.nativeUnlisten) {
          this.nativeUnlisten();
          this.nativeUnlisten = null;
        }
      } catch (err) {
        gov.setMcpStatus({
          endpointUrl,
          bridgeConnected: false,
          error:
            err instanceof Error
              ? err.message
              : 'Start the Embedded LAN Server to activate Desktop MCP.',
        });
      }
      return;
    }

    // Web / Node Host mode
    const origin =
      typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? window.location.origin
        : 'http://127.0.0.1:3000';
    const localEndpoint = origin.includes('localhost') || origin.includes('127.0.0.1')
      ? `${origin}/mcp`
      : `http://127.0.0.1:3000/mcp`;

    if (!enabled) {
      this.closeWs();
      gov.setMcpStatus({ endpointUrl: localEndpoint, bridgeConnected: false, error: null });
      return;
    }

    gov.setMcpStatus({ endpointUrl: localEndpoint, error: null });
    this.connectNodeBridge();
  }

  private connectNodeBridge(): void {
    if (this.disposed || !this.enabled || typeof window === 'undefined') return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'mcp:register', enabled: this.enabled, token: this.token }));
      return;
    }
    this.closeWs();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/mcp-bridge`;

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        ws.send(JSON.stringify({ type: 'mcp:register', enabled: this.enabled, token: this.token }));
        useGovernanceStore.getState().setMcpStatus({ bridgeConnected: true, error: null });
      };

      ws.onmessage = async (event) => {
        if (this.ws !== ws || typeof event.data !== 'string') return;
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            requestId?: string;
            payload?: McpJsonRpcRequest;
          };
          if (msg.type === 'mcp:request' && msg.requestId && msg.payload) {
            const reply = await handleMcpJsonRpcRequest(msg.payload, this.getContext());
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'mcp:response',
                  requestId: msg.requestId,
                  response: reply,
                })
              );
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
        useGovernanceStore.getState().setMcpStatus({ bridgeConnected: false });
        if (!this.disposed && this.enabled) {
          this.reconnectTimer = setTimeout(() => this.connectNodeBridge(), 4000);
        }
      };

      ws.onerror = () => {
        useGovernanceStore.getState().setMcpStatus({
          bridgeConnected: false,
          error:
            'Local MCP HTTP endpoint requires the Fieldcast Desktop app or local Node host (not available on static-only hosting).',
        });
      };
    } catch {
      useGovernanceStore.getState().setMcpStatus({
        bridgeConnected: false,
        error: 'Could not connect to local MCP bridge.',
      });
    }
  }

  private closeWs(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'mcp:register', enabled: false, token: '' }));
        }
        ws.close();
      } catch {
        // ignore
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.closeWs();
    if (this.nativeUnlisten) {
      this.nativeUnlisten();
      this.nativeUnlisten = null;
    }
  }
}
