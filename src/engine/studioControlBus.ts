import type {
  DirectorActionPayload,
  DirectorActorType,
  DirectorPermissionScope,
  KnockRequest,
  MarkerCategory,
  MediaSourceItem,
  PeerNode,
  RecordingState,
  SoundPad,
  StreamChatPlatform,
  StudioMarker,
} from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';
import { useDirectorStore } from '../stores/useDirectorStore';
import { useEffectsStore } from '../stores/useEffectsStore';
import { useGovernanceStore } from '../stores/useGovernanceStore';
import { useStreamChatStore } from '../stores/useStreamChatStore';

export interface ControlBusActor {
  type: DirectorActorType;
  peerId: string;
  name: string;
}

export interface ControlBusRuntimeContext {
  hostPeerId: string;
  hostName: string;
  roomCode: string;
  roomTitle: string;
  allSources: MediaSourceItem[];
  peers: PeerNode[];
  knocks: KnockRequest[];
  markers: StudioMarker[];
  soundPads: SoundPad[];
  recordingState: RecordingState;
  isLiveRtmp: boolean;
  onAdmitKnock: (knock: KnockRequest) => void;
  onDeclineKnock: (knock: KnockRequest) => void;
  onDisconnectPeer: (peerId: string) => void;
  onSetPeerManager: (peerId: string, isManager: boolean) => void;
  onDropMarker: (category: MarkerCategory, label: string) => void;
  onTriggerPad: (pad: SoundPad) => void;
  onSendChat: (text: string) => void;
  onConnectStreamChat: (platform: StreamChatPlatform, target: string) => Promise<{ ok: boolean; error?: string }>;
  onDisconnectStreamChat: (platform: StreamChatPlatform) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onStartRtmp: () => void;
  onStopRtmp: () => void;
}

export interface ControlBusResult {
  ok: boolean;
  summary: string;
  error?: string;
  data?: Record<string, unknown>;
}

export function getActionScope(action: DirectorActionPayload): DirectorPermissionScope {
  switch (action.kind) {
    case 'scene:switch':
    case 'scene:create':
    case 'scene:delete':
    case 'scene:toggle_source':
    case 'scene:promote_hero':
    case 'scene:set_layout':
    case 'scene:set_pip_corner':
    case 'scene:toggle_auto_layout':
    case 'scene:update_slate':
    case 'transition:set':
    case 'overlay:toggle_lower_third':
    case 'overlay:add_lower_third':
    case 'overlay:remove_lower_third':
    case 'overlay:set_ticker':
    case 'overlay:set_show_bug':
    case 'effects:set_video':
    case 'effects:set_audio':
    case 'chat:toggle_scene_source':
      return 'production';

    case 'people:set_mute':
    case 'people:set_volume':
    case 'people:set_blank':
    case 'people:admit_knock':
    case 'people:decline_knock':
    case 'people:set_manager':
      return 'people';

    case 'interaction:drop_marker':
    case 'interaction:trigger_pad':
    case 'interaction:send_chat':
    case 'chat:connect_stream':
    case 'chat:disconnect_stream':
    case 'chat:pin_message':
      return 'interaction';

    case 'people:disconnect':
    case 'lifecycle:start_recording':
    case 'lifecycle:stop_recording':
    case 'lifecycle:start_rtmp':
    case 'lifecycle:stop_rtmp':
      return 'lifecycle';
  }
}

export function isValidDirectorAction(raw: unknown): raw is DirectorActionPayload {
  if (!raw || typeof raw !== 'object') return false;
  const kind = (raw as { kind?: unknown }).kind;
  return typeof kind === 'string' && kind.includes(':');
}

/**
 * Host-Authoritative StudioControlBus:
 * Single validated execution gate for Host UI, Remote Managers (P2P), and MCP Agents.
 * Enforces manager membership, per-scope RBAC toggles, global pause kill-switch,
 * Host-ownership protection, and writes every invocation to the auditable Activity Log.
 */
export async function executeStudioControlAction(
  ctx: ControlBusRuntimeContext,
  actor: ControlBusActor,
  action: DirectorActionPayload
): Promise<ControlBusResult> {
  const gov = useGovernanceStore.getState();
  const scope = getActionScope(action);

  // 1. Authorization & Permission Gate (Host bypasses remote restrictions)
  if (actor.type !== 'host') {
    if (gov.remoteControlPaused) {
      const error = 'Remote control is currently paused by the Host.';
      gov.appendActivity({
        actorType: actor.type,
        actorName: actor.name,
        scope,
        action: action.kind,
        summary: `Blocked ${action.kind} while paused`,
        status: 'denied',
        error,
      });
      return { ok: false, summary: error, error };
    }

    if (actor.type === 'manager' && !gov.managerPeerIds[actor.peerId]) {
      const error = 'Your Manager privileges are no longer active.';
      gov.appendActivity({
        actorType: actor.type,
        actorName: actor.name,
        scope,
        action: action.kind,
        summary: `Rejected unauthorized manager action ${action.kind}`,
        status: 'denied',
        error,
      });
      return { ok: false, summary: error, error };
    }

    const perms = actor.type === 'manager' ? gov.managerPermissions : gov.mcpPermissions;
    if (!perms[scope]) {
      const error = `Host has not enabled "${scope}" permissions for ${
        actor.type === 'manager' ? 'Managers' : 'MCP Agents'
      }.`;
      gov.appendActivity({
        actorType: actor.type,
        actorName: actor.name,
        scope,
        action: action.kind,
        summary: `Denied ${action.kind} (${scope} scope locked)`,
        status: 'denied',
        error,
      });
      return { ok: false, summary: error, error };
    }
  }

  // 2. Execute validated action on authoritative stores & engines
  try {
    const broadcast = useBroadcastStore.getState();
    const director = useDirectorStore.getState();
    const effects = useEffectsStore.getState();
    const streamChat = useStreamChatStore.getState();

    let summary = '';
    let data: Record<string, unknown> | undefined;

    switch (action.kind) {
      case 'scene:switch': {
        const target = broadcast.scenes.find(
          (s) =>
            s.id === action.sceneId ||
            s.name.toLowerCase() === action.sceneId.trim().toLowerCase()
        );
        if (!target) throw new Error(`Scene "${action.sceneId}" not found.`);
        broadcast.setActiveScene(target.id);
        summary = `Switched live scene to "${target.name}"`;
        data = { activeSceneId: target.id, name: target.name };
        break;
      }

      case 'scene:create': {
        const cleanName = action.name.trim().slice(0, 40);
        if (!cleanName) throw new Error('Scene name cannot be empty.');
        const initialIds =
          Array.isArray(action.initialSourceIds) && action.initialSourceIds.length > 0
            ? action.initialSourceIds.filter((id) =>
                ctx.allSources.some((s) => s.sourceId === id)
              )
            : ctx.allSources.slice(0, 4).map((s) => s.sourceId);
        broadcast.addLiveScene(cleanName, initialIds, ctx.allSources);
        const created = useBroadcastStore.getState().scenes.slice(-1)[0];
        summary = `Created scene "${cleanName}"`;
        data = created ? { sceneId: created.id, name: created.name } : undefined;
        break;
      }

      case 'scene:delete': {
        const target = broadcast.scenes.find((s) => s.id === action.sceneId);
        if (!target) throw new Error(`Scene "${action.sceneId}" not found.`);
        if (broadcast.scenes.length <= 1) throw new Error('Cannot delete the last remaining scene.');
        broadcast.deleteScene(target.id);
        summary = `Deleted scene "${target.name}"`;
        break;
      }

      case 'scene:toggle_source': {
        const exists = ctx.allSources.some((s) => s.sourceId === action.sourceId);
        if (!exists) throw new Error(`Source "${action.sourceId}" not found.`);
        broadcast.toggleSourceInScene(action.sceneId, action.sourceId, ctx.allSources);
        summary = `Toggled source ${action.sourceId} in scene`;
        break;
      }

      case 'scene:promote_hero': {
        broadcast.promoteSourceToHero(action.sceneId, action.sourceId);
        summary = `Promoted ${action.sourceId} to hero slot`;
        break;
      }

      case 'scene:set_layout': {
        broadcast.setSceneLayout(action.sceneId, action.layoutId, action.autoLayout ?? false);
        summary = `Set scene layout to ${action.layoutId}`;
        break;
      }

      case 'scene:set_pip_corner': {
        broadcast.setScenePipCorner(action.sceneId, action.corner);
        summary = `Moved PiP corner to ${action.corner.toUpperCase()}`;
        break;
      }

      case 'scene:toggle_auto_layout': {
        broadcast.toggleAutoLayout(action.sceneId, ctx.allSources);
        summary = 'Toggled scene Auto-Layout';
        break;
      }

      case 'scene:update_slate': {
        broadcast.updateSlateConfig(action.sceneId, action.patch);
        summary = `Updated slate settings for ${action.sceneId}`;
        break;
      }

      case 'transition:set': {
        broadcast.setTransitionMode(action.mode);
        summary = `Set scene transition to ${action.mode}`;
        break;
      }

      case 'overlay:toggle_lower_third': {
        const lt = broadcast.lowerThirds.find((l) => l.id === action.id);
        if (!lt) throw new Error(`Lower third "${action.id}" not found.`);
        broadcast.toggleLowerThirdOnAir(lt.id);
        const activeNow = useBroadcastStore.getState().activeLowerThirdId === lt.id;
        summary = activeNow ? `Showed lower third "${lt.name}"` : `Hid lower third "${lt.name}"`;
        data = { activeLowerThirdId: useBroadcastStore.getState().activeLowerThirdId };
        break;
      }

      case 'overlay:add_lower_third': {
        const name = action.name.trim().slice(0, 64);
        const title = action.title.trim().slice(0, 80);
        if (!name) throw new Error('Lower third name is required.');
        broadcast.addLowerThird(name, title, action.accent || 'crimson');
        const created = useBroadcastStore.getState().lowerThirds.slice(-1)[0];
        summary = `Added lower third "${name}"`;
        data = created ? { id: created.id } : undefined;
        break;
      }

      case 'overlay:remove_lower_third': {
        broadcast.removeLowerThird(action.id);
        summary = `Removed lower third ${action.id}`;
        break;
      }

      case 'overlay:set_ticker': {
        if (typeof action.text === 'string') {
          broadcast.setTickerText(action.text.slice(0, 240));
        }
        if (typeof action.enabled === 'boolean') {
          broadcast.setTickerEnabled(action.enabled);
        }
        summary =
          typeof action.enabled === 'boolean'
            ? `${action.enabled ? 'Enabled' : 'Disabled'} broadcast ticker`
            : 'Updated broadcast ticker text';
        break;
      }

      case 'overlay:set_show_bug': {
        broadcast.setShowBugEnabled(action.enabled);
        summary = `${action.enabled ? 'Enabled' : 'Disabled'} show bug overlay`;
        break;
      }

      case 'effects:set_video': {
        const targetSourceId = action.sourceId || 'local-cam-1';
        if (action.patch.preset) {
          effects.applyVideoPreset(targetSourceId, action.patch.preset);
        }
        const rest = { ...action.patch };
        delete rest.preset;
        if (Object.keys(rest).length > 0) {
          effects.updateVideoSettings(targetSourceId, rest);
        }
        summary = `Updated video configuration for ${targetSourceId}`;
        break;
      }

      case 'effects:set_audio': {
        effects.updateAudioEffects(action.patch);
        summary = 'Updated studio audio DSP configuration';
        break;
      }

      case 'people:set_mute': {
        if (action.peerId === ctx.hostPeerId && actor.type !== 'host') {
          throw new Error('Remote actors cannot mute-lock the Host.');
        }
        director.setPeerMuted(action.peerId, action.muted);
        const peer = ctx.peers.find((p) => p.peerId === action.peerId);
        summary = `${action.muted ? 'Muted' : 'Unmuted'} ${peer?.displayName || action.peerId}`;
        break;
      }

      case 'people:set_volume': {
        const vol = Math.max(0, Math.min(2, Number(action.volume)));
        director.setPeerVolume(action.peerId, vol);
        const peer = ctx.peers.find((p) => p.peerId === action.peerId);
        summary = `Set ${peer?.displayName || action.peerId} gain to ${Math.round(vol * 100)}%`;
        break;
      }

      case 'people:set_blank': {
        director.setSourceBlanked(action.sourceId, action.blanked);
        summary = `${action.blanked ? 'Blanked' : 'Restored'} video for ${action.sourceId}`;
        break;
      }

      case 'people:admit_knock': {
        const knock = ctx.knocks.find((k) => k.peerId === action.peerId);
        if (!knock) throw new Error(`No waiting guest found with ID "${action.peerId}".`);
        ctx.onAdmitKnock(knock);
        summary = `Admitted ${knock.displayName} from waiting room`;
        break;
      }

      case 'people:decline_knock': {
        const knock = ctx.knocks.find((k) => k.peerId === action.peerId);
        if (!knock) throw new Error(`No waiting guest found with ID "${action.peerId}".`);
        ctx.onDeclineKnock(knock);
        summary = `Declined ${knock.displayName} from waiting room`;
        break;
      }

      case 'people:set_manager': {
        if (actor.type === 'manager') {
          throw new Error('Only the Host or authorized local MCP agent can change Manager roles.');
        }
        if (action.peerId === ctx.hostPeerId) {
          throw new Error('Cannot change Manager role on the Host.');
        }
        const peer = ctx.peers.find((p) => p.peerId === action.peerId);
        if (!peer) throw new Error(`Connected peer "${action.peerId}" not found.`);
        ctx.onSetPeerManager(action.peerId, action.isManager);
        summary = action.isManager
          ? `Promoted ${peer.displayName} to Manager`
          : `Revoked Manager access from ${peer.displayName}`;
        break;
      }

      case 'people:disconnect': {
        if (action.peerId === ctx.hostPeerId) {
          throw new Error('Cannot disconnect the Host.');
        }
        const peer = ctx.peers.find((p) => p.peerId === action.peerId);
        if (!peer) throw new Error(`Connected peer "${action.peerId}" not found.`);
        ctx.onDisconnectPeer(action.peerId);
        summary = `Disconnected ${peer.displayName}`;
        break;
      }

      case 'interaction:drop_marker': {
        const label = action.label.trim().slice(0, 80) || 'Marker';
        ctx.onDropMarker(action.category, label);
        summary = `Dropped ${action.category} marker: "${label}"`;
        break;
      }

      case 'interaction:trigger_pad': {
        const pad = ctx.soundPads.find(
          (p) =>
            p.id === action.padId ||
            p.label.toLowerCase() === action.padId.trim().toLowerCase()
        );
        if (!pad) throw new Error(`Sound pad "${action.padId}" not found.`);
        ctx.onTriggerPad(pad);
        summary = `Triggered sound pad "${pad.label}"`;
        break;
      }

      case 'interaction:send_chat': {
        const text = action.text.trim().slice(0, 400);
        if (!text) throw new Error('Chat message cannot be empty.');
        ctx.onSendChat(text);
        summary = `Posted studio chat message`;
        break;
      }

      case 'chat:connect_stream': {
        const res = await ctx.onConnectStreamChat(action.platform, action.target);
        if (!res.ok) throw new Error(res.error || `Failed to connect ${action.platform} chat.`);
        summary = `Connected ${action.platform} live chat (${action.target})`;
        break;
      }

      case 'chat:disconnect_stream': {
        ctx.onDisconnectStreamChat(action.platform);
        summary = `Disconnected ${action.platform} live chat`;
        break;
      }

      case 'chat:pin_message': {
        if (!action.messageId) {
          streamChat.setPinnedMessage(null);
          summary = 'Cleared on-air viewer chat spotlight';
        } else {
          const pinned = streamChat.pinMessageById(action.messageId);
          if (!pinned) throw new Error(`Stream chat message "${action.messageId}" not found.`);
          summary = `Showed ${pinned.authorName}'s ${pinned.platform} message on air`;
          data = { pinnedMessageId: pinned.id, authorName: pinned.authorName };
        }
        break;
      }

      case 'chat:toggle_scene_source': {
        streamChat.setChatSceneSourceEnabled(action.enabled);
        summary = action.enabled
          ? 'Enabled Live Chat Box as a scene source'
          : 'Removed Live Chat Box scene source';
        break;
      }

      case 'lifecycle:start_recording': {
        ctx.onStartRecording();
        summary = 'Started synchronized studio recording';
        break;
      }

      case 'lifecycle:stop_recording': {
        ctx.onStopRecording();
        summary = 'Stopped studio recording';
        break;
      }

      case 'lifecycle:start_rtmp': {
        ctx.onStartRtmp();
        summary = 'Started RTMP multistream broadcast';
        break;
      }

      case 'lifecycle:stop_rtmp': {
        ctx.onStopRtmp();
        summary = 'Stopped RTMP broadcast';
        break;
      }
    }

    if (actor.type !== 'host') {
      gov.appendActivity({
        actorType: actor.type,
        actorName: actor.name,
        scope,
        action: action.kind,
        summary,
        status: 'ok',
      });
    }

    return { ok: true, summary, data };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Action execution failed.';
    if (actor.type !== 'host') {
      gov.appendActivity({
        actorType: actor.type,
        actorName: actor.name,
        scope,
        action: action.kind,
        summary: `Failed ${action.kind}`,
        status: 'error',
        error,
      });
    }
    return { ok: false, summary: error, error };
  }
}
