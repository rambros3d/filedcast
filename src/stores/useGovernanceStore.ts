import { create } from 'zustand';
import type {
  DirectorActivityEntry,
  DirectorPermissionScope,
  DirectorPermissions,
  DirectorStateSnapshot,
} from '../core/types';

const MAX_ACTIVITY_ENTRIES = 100;

function generateRandomSecret(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const DEFAULT_DIRECTOR_PERMISSIONS: DirectorPermissions = {
  production: true,
  people: true,
  interaction: true,
  lifecycle: false,
};

interface GovernanceState {
  // Host-authoritative Manager & MCP governance
  managerPeerIds: Record<string, boolean>;
  managerInviteToken: string;
  remoteControlPaused: boolean;
  managerPermissions: DirectorPermissions;
  mcpPermissions: DirectorPermissions;

  // Local MCP Server state (in-memory secret token, disabled until Host opts in)
  mcpEnabled: boolean;
  mcpToken: string;
  mcpEndpointUrl: string;
  mcpBridgeConnected: boolean;
  mcpError: string | null;

  // Auditable chronological activity log (Managers + MCP Agents)
  activityLog: DirectorActivityEntry[];

  // Client-side state when THIS peer is a Guest promoted to Manager (Co-Director)
  isLocalManager: boolean;
  grantedManagerPermissions: DirectorPermissions;
  remoteDirectorSnapshot: DirectorStateSnapshot | null;

  // Host Governance Actions
  setPeerManager: (peerId: string, isManager: boolean) => void;
  rotateManagerInviteToken: () => string;
  setRemoteControlPaused: (paused: boolean) => void;
  setManagerPermission: (scope: DirectorPermissionScope, enabled: boolean) => void;
  setMcpPermission: (scope: DirectorPermissionScope, enabled: boolean) => void;
  setMcpEnabled: (enabled: boolean) => void;
  rotateMcpToken: () => string;
  setMcpStatus: (patch: {
    endpointUrl?: string;
    bridgeConnected?: boolean;
    error?: string | null;
  }) => void;
  appendActivity: (entry: Omit<DirectorActivityEntry, 'id' | 'timestamp'>) => void;
  clearActivityLog: () => void;

  // Client-side Manager (Co-Director) Sync Actions
  setLocalManagerGrant: (isManager: boolean, permissions?: DirectorPermissions) => void;
  setRemoteDirectorSnapshot: (snapshot: DirectorStateSnapshot | null) => void;
  resetRemoteManagerSession: () => void;
}

export const useGovernanceStore = create<GovernanceState>((set) => ({
  managerPeerIds: {},
  managerInviteToken: generateRandomSecret(12),
  remoteControlPaused: false,
  managerPermissions: { ...DEFAULT_DIRECTOR_PERMISSIONS },
  mcpPermissions: { ...DEFAULT_DIRECTOR_PERMISSIONS },

  mcpEnabled: false,
  mcpToken: generateRandomSecret(16),
  mcpEndpointUrl: 'http://127.0.0.1:3000/mcp',
  mcpBridgeConnected: false,
  mcpError: null,

  activityLog: [],

  isLocalManager: false,
  grantedManagerPermissions: { ...DEFAULT_DIRECTOR_PERMISSIONS },
  remoteDirectorSnapshot: null,

  setPeerManager: (peerId, isManager) =>
    set((state) => {
      const next = { ...state.managerPeerIds };
      if (isManager) next[peerId] = true;
      else delete next[peerId];
      return { managerPeerIds: next };
    }),

  rotateManagerInviteToken: () => {
    const fresh = generateRandomSecret(12);
    set({ managerInviteToken: fresh });
    return fresh;
  },

  setRemoteControlPaused: (remoteControlPaused) => set({ remoteControlPaused }),

  setManagerPermission: (scope, enabled) =>
    set((state) => ({
      managerPermissions: { ...state.managerPermissions, [scope]: enabled },
    })),

  setMcpPermission: (scope, enabled) =>
    set((state) => ({
      mcpPermissions: { ...state.mcpPermissions, [scope]: enabled },
    })),

  setMcpEnabled: (mcpEnabled) => set({ mcpEnabled }),

  rotateMcpToken: () => {
    const fresh = generateRandomSecret(16);
    set({ mcpToken: fresh });
    return fresh;
  },

  setMcpStatus: (patch) =>
    set((state) => ({
      mcpEndpointUrl: patch.endpointUrl !== undefined ? patch.endpointUrl : state.mcpEndpointUrl,
      mcpBridgeConnected:
        patch.bridgeConnected !== undefined ? patch.bridgeConnected : state.mcpBridgeConnected,
      mcpError: patch.error !== undefined ? patch.error : state.mcpError,
    })),

  appendActivity: (entry) =>
    set((state) => {
      const full: DirectorActivityEntry = {
        ...entry,
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
      };
      return {
        activityLog: [full, ...state.activityLog].slice(0, MAX_ACTIVITY_ENTRIES),
      };
    }),

  clearActivityLog: () => set({ activityLog: [] }),

  setLocalManagerGrant: (isLocalManager, permissions) =>
    set((state) => ({
      isLocalManager,
      grantedManagerPermissions: permissions || state.grantedManagerPermissions,
      remoteDirectorSnapshot: isLocalManager ? state.remoteDirectorSnapshot : null,
    })),

  setRemoteDirectorSnapshot: (remoteDirectorSnapshot) =>
    set((state) => ({
      remoteDirectorSnapshot,
      grantedManagerPermissions:
        remoteDirectorSnapshot?.managerPermissions || state.grantedManagerPermissions,
    })),

  resetRemoteManagerSession: () =>
    set({
      isLocalManager: false,
      grantedManagerPermissions: { ...DEFAULT_DIRECTOR_PERMISSIONS },
      remoteDirectorSnapshot: null,
    }),
}));
