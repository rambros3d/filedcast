import { create } from 'zustand';
import type { ThemeMode } from '../core/types';

const STORAGE_KEY = 'fc_theme_mode_v1';

function loadThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'system';
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'system' || raw === 'light' || raw === 'dark') {
      return raw;
    }
  } catch {
    // ignore storage restrictions
  }
  return 'system';
}

function persistThemeMode(mode: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore storage restrictions
  }
}

export function getNextThemeMode(current: ThemeMode): ThemeMode {
  if (current === 'system') return 'light';
  if (current === 'light') return 'dark';
  return 'system';
}

export function resolveIsDark(mode: ThemeMode, systemPrefersDark: boolean): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return systemPrefersDark;
}

interface ThemeStoreState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  cycleMode: () => ThemeMode;
}

export const useThemeStore = create<ThemeStoreState>((set, get) => ({
  mode: loadThemeMode(),

  setMode: (mode) => {
    persistThemeMode(mode);
    set({ mode });
  },

  cycleMode: () => {
    const next = getNextThemeMode(get().mode);
    persistThemeMode(next);
    set({ mode: next });
    return next;
  },
}));
