import { create } from 'zustand';

export interface AccountProfile {
  name: string;
  profilePic: string | null;
  tagline: string;
  onboarded: boolean;
}

const STORAGE_KEY = 'fc_account_profile_v1';
const LEGACY_NAME_KEY = 'fc_name';
const LEGACY_DEFAULT_NAMES = new Set(['Studio Host', 'Studio Guest']);

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeProfilePic(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Allow only safe client-generated raster data URLs
  if (
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed) &&
    trimmed.length <= 350_000
  ) {
    return trimmed;
  }
  return null;
}

function loadInitialProfile(): AccountProfile {
  if (typeof window === 'undefined') {
    return { name: '', profilePic: null, tagline: '', onboarded: false };
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AccountProfile>;
      const name = sanitizeString(parsed.name, 60);
      const tagline = sanitizeString(parsed.tagline, 100);
      const profilePic = sanitizeProfilePic(parsed.profilePic);
      const onboarded = Boolean(parsed.onboarded) && name.length > 0;
      return { name, profilePic, tagline, onboarded };
    }
  } catch {
    // Fall through to legacy migration / fresh onboarding
  }

  // First run after account feature: prefill non-default legacy name if any, but prompt once on startup
  try {
    const legacyName = sanitizeString(localStorage.getItem(LEGACY_NAME_KEY), 60);
    const usableLegacy =
      legacyName && !LEGACY_DEFAULT_NAMES.has(legacyName) ? legacyName : '';
    return {
      name: usableLegacy,
      profilePic: null,
      tagline: '',
      onboarded: false,
    };
  } catch {
    return { name: '', profilePic: null, tagline: '', onboarded: false };
  }
}

function persistProfile(profile: AccountProfile): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    if (profile.name.trim()) {
      localStorage.setItem(LEGACY_NAME_KEY, profile.name.trim());
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

interface AccountStoreState extends AccountProfile {
  completeOnboarding: (name: string) => void;
  setDisplayName: (name: string) => void;
  updateAccount: (updates: {
    name: string;
    profilePic: string | null;
    tagline: string;
  }) => void;
}

const initial = loadInitialProfile();

export const useAccountStore = create<AccountStoreState>((set, get) => ({
  name: initial.name,
  profilePic: initial.profilePic,
  tagline: initial.tagline,
  onboarded: initial.onboarded,

  completeOnboarding: (rawName) => {
    const name = sanitizeString(rawName, 60);
    if (!name) return;
    const next: AccountProfile = {
      name,
      profilePic: get().profilePic,
      tagline: get().tagline,
      onboarded: true,
    };
    persistProfile(next);
    set(next);
  },

  setDisplayName: (rawName) => {
    const nextName = rawName.slice(0, 60);
    const state = get();
    const next: AccountProfile = {
      name: nextName,
      profilePic: state.profilePic,
      tagline: state.tagline,
      onboarded: state.onboarded,
    };
    if (nextName.trim()) {
      persistProfile({ ...next, name: nextName.trim() });
    }
    set({ name: nextName });
  },

  updateAccount: ({ name: rawName, profilePic: rawPic, tagline: rawTagline }) => {
    const name = sanitizeString(rawName, 60);
    if (!name) return;
    const next: AccountProfile = {
      name,
      profilePic: sanitizeProfilePic(rawPic),
      tagline: sanitizeString(rawTagline, 100),
      onboarded: true,
    };
    persistProfile(next);
    set(next);
  },
}));
