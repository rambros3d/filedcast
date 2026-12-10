import React, { useState } from 'react';
import { Type, Plus, Trash2, Radio, Tv } from 'lucide-react';
import type { LowerThirdItem } from '../core/types';
import { useBroadcastStore } from '../stores/useBroadcastStore';

export const OverlaysPanel: React.FC = () => {
  const lowerThirds = useBroadcastStore((s) => s.lowerThirds);
  const activeLowerThirdId = useBroadcastStore((s) => s.activeLowerThirdId);
  const tickerEnabled = useBroadcastStore((s) => s.tickerEnabled);
  const tickerText = useBroadcastStore((s) => s.tickerText);
  const showBugEnabled = useBroadcastStore((s) => s.showBugEnabled);

  const addLowerThird = useBroadcastStore((s) => s.addLowerThird);
  const removeLowerThird = useBroadcastStore((s) => s.removeLowerThird);
  const toggleLowerThirdOnAir = useBroadcastStore((s) => s.toggleLowerThirdOnAir);
  const setTickerEnabled = useBroadcastStore((s) => s.setTickerEnabled);
  const setTickerText = useBroadcastStore((s) => s.setTickerText);
  const setShowBugEnabled = useBroadcastStore((s) => s.setShowBugEnabled);

  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [accent, setAccent] = useState<LowerThirdItem['accent']>('crimson');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    addLowerThird(name, title, accent);
    setName('');
    setTitle('');
  };

  return (
    <div className="space-y-5">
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
                      onClick={() => toggleLowerThirdOnAir(item.id)}
                      className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                        isOnAir
                          ? 'bg-[#E11D48] text-white'
                          : 'border border-slate-300 dark:border-[#2C3340] text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48]'
                      }`}
                    >
                      {isOnAir ? 'Hide' : 'Show'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeLowerThird(item.id)}
                      aria-label={`Remove ${item.name}`}
                      className="p-1 rounded text-slate-400 hover:text-[#E11D48] cursor-pointer"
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
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Speaker name (e.g., Maya Chen)"
            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] text-xs text-slate-900 dark:text-[#F2F4F8] placeholder:text-slate-400"
          />
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title or handle (e.g., Core Engineer)"
            className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] text-xs text-slate-900 dark:text-[#F2F4F8] placeholder:text-slate-400"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(['crimson', 'emerald', 'slate'] as const).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setAccent(color)}
                  aria-label={`Accent ${color}`}
                  className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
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
              disabled={!name.trim()}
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
            checked={tickerEnabled}
            onChange={(e) => setTickerEnabled(e.target.checked)}
            aria-label="Enable broadcast ticker"
            className="w-4 h-4 accent-[#E11D48] cursor-pointer"
          />
        </div>
        <textarea
          rows={2}
          value={tickerText}
          onChange={(e) => setTickerText(e.target.value)}
          placeholder="Scrolling news bar text..."
          className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] text-xs text-slate-900 dark:text-[#F2F4F8] resize-none"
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
            checked={showBugEnabled}
            onChange={(e) => setShowBugEnabled(e.target.checked)}
            className="w-4 h-4 accent-[#E11D48]"
          />
        </label>
      </div>
    </div>
  );
};
