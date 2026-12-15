import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Plus,
  Radio,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { ScheduledBroadcastInputSchema } from '../core/schemas';
import type {
  ScheduledBroadcast,
  StreamAccount,
  StreamLatencyPreference,
  StreamPrivacyStatus,
} from '../core/types';
import { useRtmpStore } from '../stores/useRtmpStore';

interface StudioStreamPanelProps {
  roomTitle: string;
  effectiveLiveRtmp: boolean;
  canControlLifecycle: boolean;
  onGoLive: () => void;
  onOpenStreamSettings: () => void;
  onNotify?: (msg: string) => void;
}

function formatScheduledLabel(iso: string | null): string {
  if (!iso) return 'Start anytime';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatPrivacyLabel(privacy: StreamPrivacyStatus): string {
  if (privacy === 'public') return 'Public';
  if (privacy === 'private') return 'Private';
  return 'Unlisted';
}

export const StudioStreamPanel: React.FC<StudioStreamPanelProps> = ({
  roomTitle,
  effectiveLiveRtmp,
  canControlLifecycle,
  onGoLive,
  onOpenStreamSettings,
  onNotify,
}) => {
  const accounts = useRtmpStore((s) => s.accounts);
  const broadcastsByAccountId = useRtmpStore((s) => s.broadcastsByAccountId);
  const broadcastLoadingByAccountId = useRtmpStore((s) => s.broadcastLoadingByAccountId);
  const broadcastLoadedOnceByAccountId = useRtmpStore((s) => s.broadcastLoadedOnceByAccountId);
  const broadcastErrorByAccountId = useRtmpStore((s) => s.broadcastErrorByAccountId);
  const videoBitrateKbps = useRtmpStore((s) => s.videoBitrateKbps);
  const bridgeStatusMessage = useRtmpStore((s) => s.bridgeStatusMessage);

  const toggleAccountEnabled = useRtmpStore((s) => s.toggleAccountEnabled);
  const selectBroadcastForAccount = useRtmpStore((s) => s.selectBroadcastForAccount);
  const syncYoutubeOAuthAccounts = useRtmpStore((s) => s.syncYoutubeOAuthAccounts);
  const loadBroadcastsForAccount = useRtmpStore((s) => s.loadBroadcastsForAccount);
  const createBroadcastForAccount = useRtmpStore((s) => s.createBroadcastForAccount);
  const removeLocalBroadcast = useRtmpStore((s) => s.removeLocalBroadcast);

  // Track which account currently has the inline "Create New Stream" form open
  const [creatingForAccountId, setCreatingForAccountId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPrivacy, setNewPrivacy] = useState<StreamPrivacyStatus>('unlisted');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [newStartTime, setNewStartTime] = useState('');
  const [newLatency, setNewLatency] = useState<StreamLatencyPreference>('low');
  const [newKeyOverride, setNewKeyOverride] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);

  const loadedOAuthIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    void syncYoutubeOAuthAccounts();
  }, [syncYoutubeOAuthAccounts]);

  // Auto-fetch scheduled broadcasts for armed YouTube OAuth or manual handle-linked YouTube accounts
  useEffect(() => {
    for (const acc of accounts) {
      const canAutoLoad =
        acc.enabled &&
        (acc.authMode === 'oauth' ||
          (acc.platform === 'YouTube' && Boolean(acc.channelHandle?.trim())));
      const loadKey = `${acc.id}:${acc.channelHandle || ''}`;
      if (canAutoLoad && !loadedOAuthIdsRef.current.has(loadKey)) {
        loadedOAuthIdsRef.current.add(loadKey);
        void loadBroadcastsForAccount(acc.id);
      }
    }
  }, [accounts, loadBroadcastsForAccount]);

  const armedAccounts = accounts.filter((a) => a.enabled);

  const openCreateForm = (acc: StreamAccount) => {
    setCreatingForAccountId(acc.id);
    setNewTitle(roomTitle.trim() || `${acc.label} Live`);
    setNewDescription('');
    setNewPrivacy('unlisted');
    setScheduleMode('now');
    setNewStartTime('');
    setNewLatency('low');
    setNewKeyOverride('');
    setCreateError(null);
  };

  const closeCreateForm = () => {
    setCreatingForAccountId(null);
    setCreateError(null);
    setCreateBusy(false);
  };

  const handleBroadcastDropdownChange = (acc: StreamAccount, value: string) => {
    if (value === '__create_new__') {
      openCreateForm(acc);
      return;
    }
    if (creatingForAccountId === acc.id) {
      closeCreateForm();
    }
    selectBroadcastForAccount(acc.id, value === '' ? null : value);
  };

  const handleCreateSubmit = async (acc: StreamAccount, e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const isoStart =
      scheduleMode === 'later' && newStartTime.trim()
        ? new Date(newStartTime).toISOString()
        : null;

    const parsed = ScheduledBroadcastInputSchema.safeParse({
      title: newTitle,
      description: newDescription,
      privacyStatus: newPrivacy,
      scheduledStartTime: isoStart,
      latencyPreference: newLatency,
      streamKeyOverride: newKeyOverride,
    });
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message || 'Check stream title and details.');
      return;
    }

    setCreateBusy(true);
    try {
      const created = await createBroadcastForAccount(acc.id, {
        title: parsed.data.title,
        description: parsed.data.description,
        privacyStatus: parsed.data.privacyStatus,
        scheduledStartTime: parsed.data.scheduledStartTime || null,
        latencyPreference: parsed.data.latencyPreference,
        streamKeyOverride: parsed.data.streamKeyOverride,
      });
      onNotify?.(
        acc.authMode === 'oauth'
          ? `Created YouTube live stream "${created.title}" on ${acc.label}.`
          : `Saved stream "${created.title}" under ${acc.label}.`
      );
      closeCreateForm();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create stream.');
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <div className="pb-5 border-b border-slate-200 dark:border-[#262B34] space-y-3.5">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {effectiveLiveRtmp && (
            <span className="w-2 h-2 rounded-full bg-[#E11D48] shrink-0" aria-hidden="true" />
          )}
          <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
            {effectiveLiveRtmp ? 'Live Broadcast Active' : 'Broadcast Destinations'}
          </h3>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#8B95A5] shrink-0">
          {videoBitrateKbps.toLocaleString()} kbps
        </span>
      </div>

      {bridgeStatusMessage && (
        <p className="text-xs text-slate-600 dark:text-[#8B95A5] leading-snug">
          {bridgeStatusMessage}
        </p>
      )}

      {/* Empty State vs Inline Account & Broadcast Selector */}
      {accounts.length === 0 ? (
        <div className="p-4 rounded-lg border border-dashed border-slate-200 dark:border-[#262B34] space-y-2.5 text-center">
          <p className="text-xs text-slate-500 dark:text-[#8B95A5] leading-relaxed">
            No stream accounts added yet. Add YouTube, Twitch, Kick, or Custom RTMP accounts in
            Settings to select broadcasts here.
          </p>
          <button
            type="button"
            onClick={onOpenStreamSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-semibold hover:opacity-90 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Stream Account</span>
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-[#262B34] rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50/70 dark:bg-[#191D24]">
          {accounts.map((acc) => {
            const broadcasts: ScheduledBroadcast[] = broadcastsByAccountId[acc.id] || [];
            const remoteBroadcasts = broadcasts.filter((b) => b.source !== 'local');
            const localBroadcasts = broadcasts.filter((b) => b.source === 'local');
            const canFetchRemote =
              acc.authMode === 'oauth' ||
              (acc.platform === 'YouTube' && Boolean(acc.channelHandle?.trim()));
            const isLoading = Boolean(broadcastLoadingByAccountId[acc.id]);
            const loadedOnce = Boolean(broadcastLoadedOnceByAccountId[acc.id]);
            const loadError = broadcastErrorByAccountId[acc.id];
            const selectedBroadcast = acc.selectedBroadcastId
              ? broadcasts.find((b) => b.id === acc.selectedBroadcastId) || null
              : null;
            const isCreatingHere = creatingForAccountId === acc.id;

            return (
              <div key={acc.id} className="p-3 space-y-2.5">
                {/* Account Toggle Header */}
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={acc.enabled}
                      disabled={effectiveLiveRtmp}
                      onChange={() => toggleAccountEnabled(acc.id)}
                      className="w-4 h-4 accent-[#E11D48] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                        {acc.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#8B95A5] truncate">
                        {acc.platform === 'Custom' ? 'Custom RTMP' : acc.platform} ·{' '}
                        {acc.authMode === 'oauth' ? 'OAuth' : 'Manual Key'}
                        {acc.channelHandle ? ` · ${acc.channelHandle}` : ''}
                      </div>
                    </div>
                  </label>

                  <span
                    className={`font-mono text-[11px] shrink-0 ${
                      acc.status === 'error'
                        ? 'text-[#E11D48]'
                        : effectiveLiveRtmp && acc.enabled
                          ? 'text-[#E11D48]'
                          : acc.enabled
                            ? 'text-[#16A34A]'
                            : 'text-slate-400 dark:text-[#6E7787]'
                    }`}
                  >
                    {acc.status === 'error'
                      ? 'Error'
                      : effectiveLiveRtmp && acc.enabled
                        ? 'Live'
                        : acc.enabled
                          ? 'Armed'
                          : 'Off'}
                  </span>
                </div>

                {/* Inline OBS-Style Broadcast Picker (visible when account is armed) */}
                {acc.enabled && (
                  <div className="pl-6 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <select
                        value={isCreatingHere ? '__create_new__' : acc.selectedBroadcastId || ''}
                        disabled={effectiveLiveRtmp || isLoading}
                        onChange={(e) => handleBroadcastDropdownChange(acc, e.target.value)}
                        aria-label={`Select stream for ${acc.label}`}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] text-xs text-slate-900 dark:text-[#F2F4F8] focus:outline-none focus:border-slate-500"
                      >
                        <option value="">
                          {acc.authMode === 'oauth'
                            ? 'Default Channel Stream Key'
                            : 'Default Account Stream Key'}
                        </option>
                        {remoteBroadcasts.length > 0 && (
                          <optgroup
                            label={
                              acc.authMode === 'oauth'
                                ? 'Scheduled YouTube Live Streams'
                                : 'Public Upcoming on YouTube'
                            }
                          >
                            {remoteBroadcasts.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.title}
                                {b.scheduledStartTime
                                  ? ` (${formatScheduledLabel(b.scheduledStartTime)})`
                                  : b.lifeCycleStatus === 'live'
                                    ? ' (Live Now)'
                                    : ''}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {localBroadcasts.length > 0 && (
                          <optgroup label="Saved Local Streams">
                            {localBroadcasts.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.title}
                                {b.scheduledStartTime
                                  ? ` (${formatScheduledLabel(b.scheduledStartTime)})`
                                  : ''}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <option value="__create_new__">+ Create New Stream...</option>
                      </select>

                      {canFetchRemote && (
                        <button
                          type="button"
                          disabled={isLoading || effectiveLiveRtmp}
                          onClick={() => void loadBroadcastsForAccount(acc.id)}
                          title={
                            acc.authMode === 'oauth'
                              ? 'Reload scheduled broadcasts from YouTube'
                              : 'Reload public upcoming streams from YouTube'
                          }
                          aria-label={`Reload broadcasts for ${acc.label}`}
                          className="p-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] text-slate-500 hover:text-slate-900 dark:hover:text-[#F2F4F8] disabled:opacity-40 shrink-0 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                        </button>
                      )}

                      {!isCreatingHere && (
                        <button
                          type="button"
                          disabled={effectiveLiveRtmp}
                          onClick={() => openCreateForm(acc)}
                          title="Create new live stream"
                          aria-label={`Create new stream for ${acc.label}`}
                          className="p-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] text-slate-500 hover:text-slate-900 dark:hover:text-[#F2F4F8] disabled:opacity-40 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Loading / Error / Empty Public Schedule State */}
                    {isLoading && (
                      <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                        {acc.authMode === 'oauth'
                          ? 'Loading scheduled YouTube broadcasts...'
                          : `Checking public upcoming streams for ${acc.channelHandle}...`}
                      </p>
                    )}

                    {!isLoading &&
                      !loadError &&
                      loadedOnce &&
                      acc.authMode === 'manual' &&
                      acc.platform === 'YouTube' &&
                      Boolean(acc.channelHandle?.trim()) &&
                      remoteBroadcasts.length === 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                          No public upcoming streams found for {acc.channelHandle}. Only public
                          scheduled streams appear without Google OAuth.
                        </p>
                      )}

                    {loadError && (
                      <div className="flex items-start justify-between gap-2 text-[11px] text-[#E11D48]">
                        <span className="flex items-start gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{loadError}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void loadBroadcastsForAccount(acc.id)}
                          className="underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Retry
                        </button>
                      </div>
                    )}

                    {/* Selected Scheduled Broadcast Metadata */}
                    {!isCreatingHere && selectedBroadcast && (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#8B95A5]">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                          <Calendar className="w-3 h-3 shrink-0" />
                          <span className="tabular-nums">
                            {formatScheduledLabel(selectedBroadcast.scheduledStartTime)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatPrivacyLabel(selectedBroadcast.privacyStatus)}</span>
                          {selectedBroadcast.maskedKey && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {selectedBroadcast.maskedKey}
                              </span>
                            </>
                          )}
                        </div>
                        {selectedBroadcast.source === 'local' && !effectiveLiveRtmp && (
                          <button
                            type="button"
                            onClick={() => removeLocalBroadcast(acc.id, selectedBroadcast.id)}
                            title="Delete saved stream preset"
                            aria-label={`Delete ${selectedBroadcast.title}`}
                            className="p-0.5 text-slate-400 hover:text-[#E11D48] shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Inline OBS-Style "Create New Broadcast" Form */}
                    {isCreatingHere && (
                      <form
                        onSubmit={(e) => void handleCreateSubmit(acc, e)}
                        className="pt-2.5 border-t border-slate-200 dark:border-[#2C3340] space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-900 dark:text-[#F2F4F8]">
                            {acc.authMode === 'oauth'
                              ? 'New YouTube Live Broadcast'
                              : 'New Scheduled Stream'}
                          </span>
                          <button
                            type="button"
                            onClick={closeCreateForm}
                            aria-label="Cancel creating stream"
                            className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-[#F2F4F8] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <input
                          type="text"
                          value={newTitle}
                          onChange={(e) => setNewTitle(e.target.value)}
                          placeholder="Broadcast title"
                          className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] text-xs text-slate-900 dark:text-[#F2F4F8]"
                        />

                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={newPrivacy}
                            onChange={(e) => setNewPrivacy(e.target.value as StreamPrivacyStatus)}
                            aria-label="Broadcast privacy"
                            className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] text-xs text-slate-900 dark:text-[#F2F4F8]"
                          >
                            <option value="public">Public</option>
                            <option value="unlisted">Unlisted</option>
                            <option value="private">Private</option>
                          </select>

                          <select
                            value={scheduleMode}
                            onChange={(e) => setScheduleMode(e.target.value as 'now' | 'later')}
                            aria-label="Schedule timing"
                            className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] text-xs text-slate-900 dark:text-[#F2F4F8]"
                          >
                            <option value="now">Start Now</option>
                            <option value="later">Schedule Later</option>
                          </select>
                        </div>

                        {scheduleMode === 'later' && (
                          <input
                            type="datetime-local"
                            value={newStartTime}
                            onChange={(e) => setNewStartTime(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] font-mono text-xs text-slate-900 dark:text-[#F2F4F8]"
                          />
                        )}

                        {acc.authMode === 'oauth' ? (
                          <div className="space-y-2">
                            <select
                              value={newLatency}
                              onChange={(e) =>
                                setNewLatency(e.target.value as StreamLatencyPreference)
                              }
                              aria-label="YouTube stream latency"
                              className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] text-xs text-slate-900 dark:text-[#F2F4F8]"
                            >
                              <option value="normal">Normal Latency</option>
                              <option value="low">Low Latency</option>
                              <option value="ultraLow">Ultra-Low Latency</option>
                            </select>
                            <input
                              type="text"
                              value={newDescription}
                              onChange={(e) => setNewDescription(e.target.value)}
                              placeholder="Optional description"
                              className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] text-xs text-slate-900 dark:text-[#F2F4F8]"
                            />
                          </div>
                        ) : (
                          <input
                            type="password"
                            value={newKeyOverride}
                            onChange={(e) => setNewKeyOverride(e.target.value)}
                            placeholder="Optional stream key override (blank = account key)"
                            autoComplete="off"
                            className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#12151A] font-mono text-xs text-slate-900 dark:text-[#F2F4F8]"
                          />
                        )}

                        {createError && <p className="text-[11px] text-[#E11D48]">{createError}</p>}

                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={createBusy}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {createBusy
                                ? 'Creating...'
                                : acc.authMode === 'oauth'
                                  ? 'Create Broadcast'
                                  : 'Save Stream'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={closeCreateForm}
                            className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    {acc.errorMessage && (
                      <p className="text-[11px] text-[#E11D48]">{acc.errorMessage}</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Primary Action Bar */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!canControlLifecycle || (!effectiveLiveRtmp && armedAccounts.length === 0)}
          onClick={onGoLive}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
            effectiveLiveRtmp
              ? 'bg-[#E11D48] hover:bg-[#BE123C] text-white'
              : 'bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          <span>
            {effectiveLiveRtmp
              ? 'End Live'
              : armedAccounts.length > 0
                ? `Go Live (${armedAccounts.length})`
                : 'Go Live'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenStreamSettings}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#191D24] text-slate-800 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>Accounts</span>
        </button>
      </div>
    </div>
  );
};
