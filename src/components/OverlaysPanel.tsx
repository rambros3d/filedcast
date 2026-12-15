import React, { useState } from 'react';
import { Type, Plus, Trash2, Radio, Tv, Lock } from 'lucide-react';
import type { DirectorActionPayload, LowerThirdItem } from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';

interface OverlaysPanelProps {
  isManagerMode?: boolean;
  canEditProduction?: boolean;
  remoteLowerThirds?: LowerThirdItem[];
  remoteActiveLowerThirdId?: string | null;
  remoteTickerEnabled?: boolean;
  remoteTickerText?: string;
  remoteShowBugEnabled?: boolean;
  onDispatchDirectorAction?: (action: DirectorActionPayload) => void;
}

export const OverlaysPanel: React.FC<OverlaysPanelProps> = ({
  isManagerMode = false,
  canEditProduction = true,
  remoteLowerThirds,
  remoteActiveLowerThirdId,
  remoteTickerEnabled,
  remoteTickerText,
  remoteShowBugEnabled,
  onDispatchDirectorAction,
}) => {
  const localLowerThirds = useBroadcastStore((s) => s.lowerThirds);
  const localActiveLowerThirdId = useBroadcastStore((s) => s.activeLowerThirdId);
  const localTickerEnabled = useBroadcastStore((s) => s.tickerEnabled);
  const localTickerText = useBroadcastStore((s) => s.tickerText);
  const localShowBugEnabled = useBroadcastStore((s) => s.showBugEnabled);

  const addLowerThird = useBroadcastStore((s) => s.addLowerThird);
  const removeLowerThird = useBroadcastStore((s) => s.removeLowerThird);
  const toggleLowerThirdOnAir = useBroadcastStore((s) => s.toggleLowerThirdOnAir);
  const setTickerEnabled = useBroadcastStore((s) => s.setTickerEnabled);
  const setTickerText = useBroadcastStore((s) => s.setTickerText);
  const setShowBugEnabled = useBroadcastStore((s) => s.setShowBugEnabled);

  const lowerThirds = isManagerMode ? (remoteLowerThirds ?? []) : localLowerThirds;
  const activeLowerThirdId = isManagerMode ? (remoteActiveLowerThirdId ?? null) : localActiveLowerThirdId;
  const tickerEnabled = isManagerMode ? Boolean(remoteTickerEnabled) : localTickerEnabled;
  const tickerText = isManagerMode ? (remoteTickerText ?? '') : localTickerText;
  const showBugEnabled = isManagerMode ? Boolean(remoteShowBugEnabled) : localShowBugEnabled;

  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [accent, setAccent] = useState<LowerThirdItem['accent']>('crimson');
  const [draftTicker, setDraftTicker] = useState<string | null>(null);

  const locked = isManagerMode && !canEditProduction;

  const handleToggleLowerThird = (id: string) => {
    if (locked) return;
    if (isManagerMode) {
      onDispatchDirectorAction?.({ kind: 'overlay:toggle_lower_third', id });
    } else {
      toggleLowerThirdOnAir(id);
    }
  };

  const handleRemoveLowerThird = (id: string) => {
    if (locked) return;
    if (isManagerMode) {
      onDispatchDirectorAction?.({ kind: 'overlay:remove_lower_third', id });
    } else {
      removeLowerThird(id);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (locked || !name.trim()) return;
    if (isManagerMode) {
      onDispatchDirectorAction?.({
        kind: 'overlay:add_lower_third',
        name: name.trim(),
        title: title.trim(),
        accent,
      });
    } else {
      addLowerThird(name, title, accent);
    }
    setName('');
    setTitle('');
  };

  const handleToggleTicker = (enabled: boolean) => {
    if (locked) return;
    if (isManagerMode) {
      onDispatchDirectorAction?.({ kind: 'overlay:set_ticker', enabled });
    } else {
      setTickerEnabled(enabled);
    }
  };

  const handleTickerChange = (value: string) => {
    if (locked) return;
    if (isManagerMode) {
      setDraftTicker(value);
      onDispatchDirectorAction?.({ kind: 'overlay:set_ticker', text: value });
    } else {
      setTickerText(value);
    }
  };

  const handleToggleBug = (enabled: boolean) => {
    if (locked) return;
    if (isManagerMode) {
      onDispatchDirectorAction?.({ kind: 'overlay:set_show_bug', enabled });
    } else {
      setShowBugEnabled(enabled);
    }
  };

  return (
    <div className="space-y-5">
      {locked && (
        <div className="p-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>Host has restricted scene & overlay controls for Managers.</span>
        </div>
      )}

      {/* Lower-Third Name Banners */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#F2F4F8] flex items-center gap-1.5">
            <Type className="w-3.5 h-3.5 text-[#E11D48]" />
            Lower-Third Banners
          </h3>
          <span className="font-mono text-[11px] text-slate-500 dark:text-[#8B95A5]">
            {activeLowerThirdId ? '1 ON AIR' : 'OFF AIR'}
          </span>
        </div>

        <div className="space-y-2">
          {lowerThirds.map((item) => {
            const isOnAir = activeLowerThirdId === item.id;
            return (
              <div
                key={item.id}
                className={`p-2.5 rounded-md border transition-colors ${
                  isOnAir
                    ? 'border-[#E11D48] bg-[#E11D48]/10'
                    : 'border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#101318]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-[#8B95A5] truncate">
                      {item.title}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => handleToggleLowerThird(item.id)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors disabled:opacity-40 cursor-pointer ${
                        isOnAir
                          ? 'bg-[#E11D48] text-white'
                          : 'border border-slate-300 dark:border-[#2C3340] text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48]'
                      }`}
                    >
                      {isOnAir ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => handleRemoveLowerThird(item.id)}
                      aria-label={`Remove ${item.name}`}
                      className="p-1 rounded text-slate-400 hover:text-[#E11D48] disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Banner Form */}
        <form onSubmit={handleAdd} className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#262B34]">
          <input
            type="text"
            disabled={locked}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Speaker name (e.g., Maya Chen)"
            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] text-xs text-slate-900 dark:text-[#F2F4F8] placeholder:text-slate-400 disabled:opacity-50"
          />
          <input
            type="text"
            disabled={locked}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title or handle (e.g., Core Engineer)"
            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] text-xs text-slate-900 dark:text-[#F2F4F8] placeholder:text-slate-400 disabled:opacity-50"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(['crimson', 'emerald', 'slate'] as const).map((color) => (
                <button
                  key={color}
                  type="button"
                  disabled={locked}
                  onClick={() => setAccent(color)}
                  aria-label={`Accent ${color}`}
                  className={`w-5 h-5 rounded-full border-2 cursor-pointer disabled:opacity-40 ${
                    color === 'crimson'
                      ? 'bg-[#E11D48]'
                      : color === 'emerald'
                        ? 'bg-[#16A34A]'
                        : 'bg-slate-500'
                  } ${accent === color ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'}`}
                />
              ))}
            </div>
            <button
              type="submit"
              disabled={locked || !name.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Banner
            </button>
          </div>
        </form>
      </div>

      {/* Broadcast Ticker */}
      <div className="pt-4 border-t border-slate-200 dark:border-[#262B34] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800 dark:text-[#E2E8F0] flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-slate-500" />
            Broadcast Ticker
          </span>
          <input
            type="checkbox"
            disabled={locked}
            checked={tickerEnabled}
            onChange={(e) => handleToggleTicker(e.target.checked)}
            aria-label="Enable broadcast ticker"
            className="w-4 h-4 accent-[#E11D48] cursor-pointer disabled:opacity-40"
          />
        </div>
        <textarea
          rows={2}
          disabled={locked}
          value={isManagerMode && draftTicker !== null ? draftTicker : tickerText}
          onChange={(e) => handleTickerChange(e.target.value)}
          onBlur={() => setDraftTicker(null)}
          placeholder="Scrolling news bar text..."
          className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] text-xs text-slate-900 dark:text-[#F2F4F8] resize-none disabled:opacity-50"
        />
      </div>

      {/* Show Bug */}
      <div className="pt-3 border-t border-slate-200 dark:border-[#262B34]">
        <label className="flex items-center justify-between text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer">
          <span className="flex items-center gap-1.5 font-medium">
            <Tv className="w-3.5 h-3.5 text-slate-500" />
            Show Corner Broadcast Bug
          </span>
          <input
            type="checkbox"
            disabled={locked}
            checked={showBugEnabled}
            onChange={(e) => handleToggleBug(e.target.checked)}
            className="w-4 h-4 accent-[#E11D48] disabled:opacity-40"
          />
        </label>
      </div>
    </div>
  );
};
