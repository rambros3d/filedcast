import { create } from 'zustand';
import type { PeerRole } from '../core/types';

export interface ConnectionHistoryEntry {
  id: string;
  role: PeerRole;
  roomCode: string;
  roomTitle: string;
  hostName?: string;
  irohTicket?: string;
  managerToken?: string;
  lastConnectedAt: number;
}

const STORAGE_KEY = 'fc_connection_history_v1';
const MAX_ENTRIES = 12;

function loadHistory(): ConnectionHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ConnectionHistoryEntry =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          (item.role === 'host' || item.role === 'guest') &&
          typeof item.roomCode === 'string' &&
          typeof item.roomTitle === 'string' &&
          typeof item.lastConnectedAt === 'number'
      )
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

function persistHistory(entries: ConnectionHistoryEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // ignore storage quota errors
  }
}

interface ConnectionHistoryState {
  entries: ConnectionHistoryEntry[];
  recordConnection: (input: {
    role: PeerRole;
    roomCode: string;
    roomTitle: string;
    hostName?: string;
    irohTicket?: string | null;
    managerToken?: string | null;
  }) => void;
  removeEntry: (id: string) => void;
  clearHistory: () => void;
}

export const useConnectionHistoryStore = create<ConnectionHistoryState>((set) => ({
  entries: loadHistory(),

  recordConnection: (input) => {
    const cleanCode = input.roomCode.trim().toUpperCase();
    if (!cleanCode) return;
    const cleanTitle = input.roomTitle.trim() || (input.role === 'host' ? 'My Studio' : `Room ${cleanCode}`);
    const cleanTicket = input.irohTicket?.trim() || undefined;
    const cleanMgr = input.managerToken?.trim() || undefined;
    const dedupId = `${input.role}:${cleanCode}:${cleanTicket ? cleanTicket.slice(0, 18) : 'code'}`;

    set((state) => {
      const existing = state.entries.find((e) => e.id === dedupId);
      const nextEntry: ConnectionHistoryEntry = {
        id: dedupId,
        role: input.role,
        roomCode: cleanCode,
        roomTitle: cleanTitle || existing?.roomTitle || cleanCode,
        hostName: input.hostName?.trim() || existing?.hostName,
        irohTicket: cleanTicket ?? existing?.irohTicket,
        managerToken: cleanMgr ?? existing?.managerToken,
        lastConnectedAt: Date.now(),
      };
      const filtered = state.entries.filter((e) => e.id !== dedupId);
      const next = [nextEntry, ...filtered].slice(0, MAX_ENTRIES);
      persistHistory(next);
      return { entries: next };
    });
  },

  removeEntry: (id) =>
    set((state) => {
      const next = state.entries.filter((e) => e.id !== id);
      persistHistory(next);
      return { entries: next };
    }),

  clearHistory: () => {
    persistHistory([]);
    set({ entries: [] });
  },
}));
