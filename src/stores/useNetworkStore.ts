import { create } from 'zustand';
import type {
  IrohEndpointStatusSnapshot,
  LanServerStatusSnapshot,
  MdnsStatusSnapshot,
  NativeCapabilitiesSnapshot,
  NetworkPosture,
} from '../core/types';
import { isTauriRuntime } from '../engine/runtimeBridge';

const STORAGE_KEY = 'fc_network_settings_v1';

interface PersistedNetworkPrefs {
  networkPosture: NetworkPosture;
  customIrohRelayUrl: string;
  lanOnlyIce: boolean;
  customIceServers: string[];
  customSignalingUrl: string;
  embeddedLanServerEnabled: boolean;
  embeddedLanPort: number;
  mdnsDiscoveryEnabled: boolean;
}

function defaultPrefs(): PersistedNetworkPrefs {
  const native = isTauriRuntime();
  return {
    networkPosture: 'lan-only',
    customIrohRelayUrl: '',
    lanOnlyIce: native,
    customIceServers: [],
    customSignalingUrl: '',
    embeddedLanServerEnabled: native,
    embeddedLanPort: 47832,
    mdnsDiscoveryEnabled: native,
  };
}

function loadPersistedPrefs(): PersistedNetworkPrefs {
  const base = defaultPrefs();
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<PersistedNetworkPrefs>;
    return {
      networkPosture:
        parsed.networkPosture === 'iroh-wan' || parsed.networkPosture === 'custom-relay'
          ? parsed.networkPosture
          : 'lan-only',
      customIrohRelayUrl:
        typeof parsed.customIrohRelayUrl === 'string' ? parsed.customIrohRelayUrl : '',
      lanOnlyIce:
        typeof parsed.lanOnlyIce === 'boolean' ? parsed.lanOnlyIce : base.lanOnlyIce,
      customIceServers: Array.isArray(parsed.customIceServers)
        ? parsed.customIceServers.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [],
      customSignalingUrl:
        typeof parsed.customSignalingUrl === 'string' ? parsed.customSignalingUrl : '',
      embeddedLanServerEnabled:
        typeof parsed.embeddedLanServerEnabled === 'boolean'
          ? parsed.embeddedLanServerEnabled
          : base.embeddedLanServerEnabled,
      embeddedLanPort:
        typeof parsed.embeddedLanPort === 'number' &&
        parsed.embeddedLanPort >= 1024 &&
        parsed.embeddedLanPort <= 65535
          ? Math.floor(parsed.embeddedLanPort)
          : base.embeddedLanPort,
      mdnsDiscoveryEnabled:
        typeof parsed.mdnsDiscoveryEnabled === 'boolean'
          ? parsed.mdnsDiscoveryEnabled
          : base.mdnsDiscoveryEnabled,
    };
  } catch {
    return base;
  }
}

function persistPrefs(prefs: PersistedNetworkPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

export interface NetworkStoreState extends PersistedNetworkPrefs {
  nativeCaps: NativeCapabilitiesSnapshot | null;
  lanServerStatus: LanServerStatusSnapshot | null;
  irohStatus: IrohEndpointStatusSnapshot | null;
  mdnsStatus: MdnsStatusSnapshot | null;
  postureError: string | null;

  setNetworkPosture: (posture: NetworkPosture) => void;
  setCustomIrohRelayUrl: (url: string) => void;
  setLanOnlyIce: (enabled: boolean) => void;
  setCustomIceServers: (urls: string[]) => void;
  setCustomSignalingUrl: (url: string) => void;
  setEmbeddedLanServerEnabled: (enabled: boolean) => void;
  setEmbeddedLanPort: (port: number) => void;
  setMdnsDiscoveryEnabled: (enabled: boolean) => void;
  setNativeCaps: (caps: NativeCapabilitiesSnapshot | null) => void;
  setLanServerStatus: (status: LanServerStatusSnapshot | null) => void;
  setIrohStatus: (status: IrohEndpointStatusSnapshot | null) => void;
  setMdnsStatus: (status: MdnsStatusSnapshot | null) => void;
  setPostureError: (error: string | null) => void;
}

const initial = loadPersistedPrefs();

function snapshotPrefs(state: NetworkStoreState): PersistedNetworkPrefs {
  return {
    networkPosture: state.networkPosture,
    customIrohRelayUrl: state.customIrohRelayUrl,
    lanOnlyIce: state.lanOnlyIce,
    customIceServers: state.customIceServers,
    customSignalingUrl: state.customSignalingUrl,
    embeddedLanServerEnabled: state.embeddedLanServerEnabled,
    embeddedLanPort: state.embeddedLanPort,
    mdnsDiscoveryEnabled: state.mdnsDiscoveryEnabled,
  };
}

export const useNetworkStore = create<NetworkStoreState>((set, get) => ({
  ...initial,
  nativeCaps: null,
  lanServerStatus: null,
  irohStatus: null,
  mdnsStatus: null,
  postureError: null,

  setNetworkPosture: (networkPosture) => {
    set({ networkPosture, postureError: null });
    persistPrefs(snapshotPrefs(get()));
  },
  setCustomIrohRelayUrl: (customIrohRelayUrl) => {
    set({ customIrohRelayUrl: customIrohRelayUrl.trim(), postureError: null });
    persistPrefs(snapshotPrefs(get()));
  },
  setLanOnlyIce: (lanOnlyIce) => {
    set({ lanOnlyIce });
    persistPrefs(snapshotPrefs(get()));
  },
  setCustomIceServers: (customIceServers) => {
    set({
      customIceServers: customIceServers
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    });
    persistPrefs(snapshotPrefs(get()));
  },
  setCustomSignalingUrl: (customSignalingUrl) => {
    set({ customSignalingUrl: customSignalingUrl.trim() });
    persistPrefs(snapshotPrefs(get()));
  },
  setEmbeddedLanServerEnabled: (embeddedLanServerEnabled) => {
    set({ embeddedLanServerEnabled });
    persistPrefs(snapshotPrefs(get()));
  },
  setEmbeddedLanPort: (embeddedLanPort) => {
    const safePort =
      Number.isFinite(embeddedLanPort) && embeddedLanPort >= 1024 && embeddedLanPort <= 65535
        ? Math.floor(embeddedLanPort)
        : 47832;
    set({ embeddedLanPort: safePort });
    persistPrefs(snapshotPrefs(get()));
  },
  setMdnsDiscoveryEnabled: (mdnsDiscoveryEnabled) => {
    set({ mdnsDiscoveryEnabled });
    persistPrefs(snapshotPrefs(get()));
  },
  setNativeCaps: (nativeCaps) =>
    set({
      nativeCaps,
      lanServerStatus: nativeCaps?.lanServer ?? get().lanServerStatus,
      irohStatus: nativeCaps?.iroh ?? get().irohStatus,
      mdnsStatus: nativeCaps?.mdns ?? get().mdnsStatus,
    }),
  setLanServerStatus: (lanServerStatus) =>
    set((s) => ({
      lanServerStatus,
      nativeCaps:
        s.nativeCaps && lanServerStatus
          ? { ...s.nativeCaps, lanServer: lanServerStatus }
          : s.nativeCaps,
    })),
  setIrohStatus: (irohStatus) =>
    set((s) => ({
      irohStatus,
      nativeCaps:
        s.nativeCaps && irohStatus ? { ...s.nativeCaps, iroh: irohStatus } : s.nativeCaps,
    })),
  setMdnsStatus: (mdnsStatus) =>
    set((s) => ({
      mdnsStatus,
      nativeCaps:
        s.nativeCaps && mdnsStatus ? { ...s.nativeCaps, mdns: mdnsStatus } : s.nativeCaps,
    })),
  setPostureError: (postureError) => set({ postureError }),
}));

export function buildActiveRtcConfiguration(): RTCConfiguration {
  const { lanOnlyIce, customIceServers } = useNetworkStore.getState();

  if (lanOnlyIce) {
    return { iceServers: [] };
  }

  if (customIceServers.length > 0) {
    return {
      iceServers: customIceServers.map((url) => ({ urls: url })),
    };
  }

  // Only reached in Browser mode (or when Desktop user explicitly disabled LAN-Only ICE)
  return {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  };
}
