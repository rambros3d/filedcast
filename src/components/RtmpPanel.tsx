import React, { useState } from 'react';
import { Radio, Plus, Trash2, Eye, EyeOff, AlertTriangle, HardDrive } from 'lucide-react';
import { RtmpTargetInputSchema } from '../core/schemas';
import type { RtmpPlatform } from '../core/types';
import { RTMP_PLATFORM_DEFAULTS, useRtmpStore } from '../stores/useRtmpStore';

interface RtmpPanelProps {
  onStartStream: () => void;
  onStopStream: () => void;
}

const PLATFORMS: RtmpPlatform[] = ['YouTube', 'Twitch', 'Kick', 'Custom'];

export const RtmpPanel: React.FC<RtmpPanelProps> = ({ onStartStream, onStopStream }) => {
  const targets = useRtmpStore((s) => s.targets);
  const videoBitrateKbps = useRtmpStore((s) => s.videoBitrateKbps);
  const recordProgramMaster = useRtmpStore((s) => s.recordProgramMaster);
  const isLive = useRtmpStore((s) => s.isLive);
  const ffmpegAvailable = useRtmpStore((s) => s.ffmpegAvailable);
  const bridgeStatusMessage = useRtmpStore((s) => s.bridgeStatusMessage);

  const addTarget = useRtmpStore((s) => s.addTarget);
  const removeTarget = useRtmpStore((s) => s.removeTarget);
  const toggleTargetEnabled = useRtmpStore((s) => s.toggleTargetEnabled);
  const setVideoBitrateKbps = useRtmpStore((s) => s.setVideoBitrateKbps);
  const setRecordProgramMaster = useRtmpStore((s) => s.setRecordProgramMaster);

  const [platform, setPlatform] = useState<RtmpPlatform>('YouTube');
  const [label, setLabel] = useState(RTMP_PLATFORM_DEFAULTS.YouTube.label);
  const [rtmpUrl, setRtmpUrl] = useState(RTMP_PLATFORM_DEFAULTS.YouTube.rtmpUrl);
  const [streamKey, setStreamKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handlePlatformSelect = (next: RtmpPlatform) => {
    setPlatform(next);
    setLabel(RTMP_PLATFORM_DEFAULTS[next].label);
    setRtmpUrl(RTMP_PLATFORM_DEFAULTS[next].rtmpUrl);
    setFormError(null);
  };

  const handleAddTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = RtmpTargetInputSchema.safeParse({
      platform,
      label,
      rtmpUrl,
      streamKey,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'Check RTMP URL and stream key.');
      return;
    }
    addTarget({
      ...parsed.data,
      enabled: true,
    });
    setStreamKey('');
    setFormError(null);
  };

  const enabledCount = targets.filter((t) => t.enabled).length;

  return (
    <div className="space-y-4">
      {/* Live Stream Control Header */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#F2F4F8] flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-[#E11D48]" />
            RTMP Multistream
          </h3>
          <span className="font-mono text-[11px] text-slate-500 dark:text-[#8B95A5]">
            {isLive ? 'ON AIR' : ffmpegAvailable ? 'FFMPEG READY' : 'BRIDGE STANDBY'}
          </span>
        </div>

        <button
          type="button"
          onClick={isLive ? onStopStream : onStartStream}
          disabled={!isLive && enabledCount === 0}
          className={`w-full py-2 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
            isLive
              ? 'bg-slate-900 dark:bg-[#262B34] text-white hover:bg-slate-800'
              : 'bg-[#E11D48] hover:bg-[#BE123C] text-white'
          }`}
        >
          {isLive
            ? 'End RTMP Broadcast'
            : `Go Live to ${enabledCount} Destination${enabledCount === 1 ? '' : 's'}`}
        </button>

        {bridgeStatusMessage && (
          <div className="p-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{bridgeStatusMessage}</span>
          </div>
        )}
      </div>

      {/* Program Master Vault Recording Toggle */}
      <div className="p-2.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#101318] space-y-2">
        <label className="flex items-center justify-between gap-2 text-xs text-slate-800 dark:text-[#E2E8F0] cursor-pointer">
          <span className="flex items-center gap-1.5 font-medium">
            <HardDrive className="w-3.5 h-3.5 text-slate-500" />
            Record 1080p Program Master
          </span>
          <input
            type="checkbox"
            checked={recordProgramMaster}
            onChange={(e) => setRecordProgramMaster(e.target.checked)}
            className="w-4 h-4 accent-[#E11D48]"
          />
        </label>
        <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] leading-snug">
          Saves the live switched scene + overlays + mix into Vault alongside separate lossless ISOs.
        </p>

        <div className="pt-1 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-600 dark:text-[#8B95A5]">RTMP Video Bitrate</span>
          <select
            value={videoBitrateKbps}
            onChange={(e) => setVideoBitrateKbps(Number(e.target.value))}
            disabled={isLive}
            className="px-2 py-1 rounded border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] font-mono text-[11px] text-slate-900 dark:text-[#F2F4F8]"
          >
            <option value={2500}>2,500 kbps (720p)</option>
            <option value={4500}>4,500 kbps (1080p30)</option>
            <option value={6000}>6,000 kbps (High 1080p)</option>
          </select>
        </div>
      </div>

      {/* Active Destinations */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8B95A5]">
          Destinations ({targets.length})
        </div>
        {targets.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-[#8B95A5] py-2">
            Add YouTube, Twitch, Kick, or Custom RTMP endpoints below. Keys stay local in memory.
          </p>
        ) : (
          <div className="space-y-1.5">
            {targets.map((t) => (
              <div
                key={t.id}
                className="p-2.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#101318] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8] truncate">
                    {t.label}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5] truncate">
                    {t.rtmpUrl} · ••••{t.streamKey.slice(-4)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    type="checkbox"
                    checked={t.enabled}
                    disabled={isLive}
                    onChange={() => toggleTargetEnabled(t.id)}
                    aria-label={`Enable ${t.label}`}
                    className="w-4 h-4 accent-[#E11D48] cursor-pointer"
                  />
                  <button
                    type="button"
                    disabled={isLive}
                    onClick={() => removeTarget(t.id)}
                    aria-label={`Remove ${t.label}`}
                    className="p-1 text-slate-400 hover:text-[#E11D48] disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add Destination Form */}
      <form onSubmit={handleAddTarget} className="space-y-2 pt-3 border-t border-slate-200 dark:border-[#262B34]">
        <div className="grid grid-cols-4 gap-1 p-0.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-100 dark:bg-[#0E1013]">
          {PLATFORMS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => handlePlatformSelect(p)}
              className={`py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                platform === p
                  ? 'bg-white dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                  : 'text-slate-600 dark:text-[#8B95A5]'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Destination label"
          className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] text-xs text-slate-900 dark:text-[#F2F4F8]"
        />
        <input
          type="text"
          value={rtmpUrl}
          onChange={(e) => setRtmpUrl(e.target.value)}
          placeholder="rtmp://..."
          className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] font-mono text-[11px] text-slate-900 dark:text-[#F2F4F8]"
        />
        <div className="relative">
          <input
            type={showKey ? 'text' : 'password'}
            value={streamKey}
            onChange={(e) => setStreamKey(e.target.value)}
            placeholder="Paste stream key (masked)"
            autoComplete="off"
            className="w-full pl-2.5 pr-8 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] font-mono text-[11px] text-slate-900 dark:text-[#F2F4F8]"
          />
          <button
            type="button"
            onClick={() => setShowKey((s) => !s)}
            aria-label={showKey ? 'Hide stream key' : 'Show stream key'}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        </div>

        {formError && <p className="text-[11px] text-[#E11D48]">{formError}</p>}

        <button
          type="submit"
          className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-md border border-slate-300 dark:border-[#2C3340] bg-white dark:bg-[#14171C] text-xs font-medium text-slate-800 dark:text-[#F2F4F8] hover:border-slate-500 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add RTMP Target
        </button>
      </form>
    </div>
  );
};
