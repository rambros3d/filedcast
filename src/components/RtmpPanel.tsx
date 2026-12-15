import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Edit3,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { RtmpTargetInputSchema } from '../core/schemas';
import type { RtmpPlatform, StreamAccount } from '../core/types';
import { startYoutubeOAuthPopup } from '../engine/youtubeAccountsClient';
import { RTMP_PLATFORM_DEFAULTS, useRtmpStore } from '../stores/useRtmpStore';

interface RtmpPanelProps {
  onStartStream: () => void;
  onStopStream: () => void;
  onNotify?: (msg: string) => void;
}

const PLATFORMS: RtmpPlatform[] = ['YouTube', 'Twitch', 'Kick', 'Custom'];

type ComposerStep = 'closed' | 'choose-platform' | 'configure';
type YoutubeConnectMethod = 'oauth' | 'manual';

export const RtmpPanel: React.FC<RtmpPanelProps> = ({
  onStartStream,
  onStopStream,
  onNotify,
}) => {
  const accounts = useRtmpStore((s) => s.accounts);
  const broadcastsByAccountId = useRtmpStore((s) => s.broadcastsByAccountId);
  const broadcastLoadingByAccountId = useRtmpStore((s) => s.broadcastLoadingByAccountId);
  const youtubeOAuthConfigured = useRtmpStore((s) => s.youtubeOAuthConfigured);
  const youtubeOAuthRedirectUri = useRtmpStore((s) => s.youtubeOAuthRedirectUri);
  const videoBitrateKbps = useRtmpStore((s) => s.videoBitrateKbps);
  const recordProgramMaster = useRtmpStore((s) => s.recordProgramMaster);
  const isLive = useRtmpStore((s) => s.isLive);
  const ffmpegAvailable = useRtmpStore((s) => s.ffmpegAvailable);
  const bridgeStatusMessage = useRtmpStore((s) => s.bridgeStatusMessage);

  const addManualAccount = useRtmpStore((s) => s.addManualAccount);
  const updateManualAccount = useRtmpStore((s) => s.updateManualAccount);
  const removeAccount = useRtmpStore((s) => s.removeAccount);
  const toggleAccountEnabled = useRtmpStore((s) => s.toggleAccountEnabled);
  const syncYoutubeOAuthAccounts = useRtmpStore((s) => s.syncYoutubeOAuthAccounts);
  const mergeYoutubeOAuthSummaries = useRtmpStore((s) => s.mergeYoutubeOAuthSummaries);
  const loadBroadcastsForAccount = useRtmpStore((s) => s.loadBroadcastsForAccount);
  const setVideoBitrateKbps = useRtmpStore((s) => s.setVideoBitrateKbps);
  const setRecordProgramMaster = useRtmpStore((s) => s.setRecordProgramMaster);

  // Two-step Add Account composer state (empty by default)
  const [composerStep, setComposerStep] = useState<ComposerStep>('closed');
  const [selectedPlatform, setSelectedPlatform] = useState<RtmpPlatform>('YouTube');
  const [youtubeMethod, setYoutubeMethod] = useState<YoutubeConnectMethod>('oauth');
  const [label, setLabel] = useState('');
  const [rtmpUrl, setRtmpUrl] = useState('');
  const [streamKey, setStreamKey] = useState('');
  const [channelHandle, setChannelHandle] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);

  // Inline edit & delete confirmation state
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editRtmpUrl, setEditRtmpUrl] = useState('');
  const [editStreamKey, setEditStreamKey] = useState('');
  const [editChannelHandle, setEditChannelHandle] = useState('');
  const [editShowKey, setEditShowKey] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    void syncYoutubeOAuthAccounts();
  }, [syncYoutubeOAuthAccounts]);

  const armedCount = accounts.filter((a) => a.enabled).length;

  const suggestAccountLabel = (platform: RtmpPlatform): string => {
    const existingSamePlatform = accounts.filter((a) => a.platform === platform).length;
    const base = RTMP_PLATFORM_DEFAULTS[platform].label;
    return existingSamePlatform === 0 ? base : `${base} ${existingSamePlatform + 1}`;
  };

  const openAddComposer = () => {
    setFormError(null);
    setStreamKey('');
    setChannelHandle('');
    setShowKey(false);
    setEditingAccountId(null);
    setConfirmDeleteId(null);
    setComposerStep('choose-platform');
  };

  const handleChoosePlatform = (platform: RtmpPlatform) => {
    setSelectedPlatform(platform);
    setLabel(suggestAccountLabel(platform));
    setRtmpUrl(RTMP_PLATFORM_DEFAULTS[platform].rtmpUrl);
    setStreamKey('');
    setChannelHandle('');
    setShowKey(false);
    setFormError(null);
    if (platform === 'YouTube') {
      setYoutubeMethod(youtubeOAuthConfigured ? 'oauth' : 'manual');
    }
    setComposerStep('configure');
  };

  const handleCloseComposer = () => {
    setComposerStep('closed');
    setFormError(null);
    setStreamKey('');
    setChannelHandle('');
    setOauthBusy(false);
  };

  const handleConnectYoutubeOAuth = async () => {
    setFormError(null);
    setOauthBusy(true);
    try {
      const result = await startYoutubeOAuthPopup();
      if (result.accounts.length > 0) {
        mergeYoutubeOAuthSummaries(result.accounts);
      } else {
        await syncYoutubeOAuthAccounts();
      }
      if (result.account) {
        void loadBroadcastsForAccount(result.account.id);
        onNotify?.(`Connected YouTube channel "${result.account.channelTitle}".`);
        setComposerStep('closed');
      } else {
        const latest = useRtmpStore.getState().accounts.filter((a) => a.authMode === 'oauth');
        if (latest.length > 0) {
          void loadBroadcastsForAccount(latest[0].id);
          onNotify?.('YouTube channel connected.');
          setComposerStep('closed');
        }
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to connect YouTube account.');
    } finally {
      setOauthBusy(false);
    }
  };

  const handleSaveManualAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = RtmpTargetInputSchema.safeParse({
      platform: selectedPlatform,
      label,
      rtmpUrl,
      streamKey,
      channelHandle: selectedPlatform === 'YouTube' ? channelHandle : '',
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'Check account name, RTMP URL, and stream key.');
      return;
    }
    const created = addManualAccount({
      platform: parsed.data.platform,
      label: parsed.data.label,
      rtmpUrl: parsed.data.rtmpUrl,
      streamKey: parsed.data.streamKey,
      channelHandle: parsed.data.channelHandle || undefined,
      enabled: true,
    });
    if (created.platform === 'YouTube' && created.channelHandle) {
      void loadBroadcastsForAccount(created.id);
    }
    onNotify?.(`Added ${parsed.data.platform} account "${parsed.data.label}".`);
    handleCloseComposer();
  };

  const startEditing = (acc: StreamAccount) => {
    setEditingAccountId(acc.id);
    setEditLabel(acc.label);
    setEditRtmpUrl(acc.rtmpUrl);
    setEditStreamKey(acc.streamKey);
    setEditChannelHandle(acc.channelHandle || '');
    setEditShowKey(false);
    setEditError(null);
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = (acc: StreamAccount, e: React.FormEvent) => {
    e.preventDefault();
    const parsed = RtmpTargetInputSchema.safeParse({
      platform: acc.platform,
      label: editLabel,
      rtmpUrl: editRtmpUrl,
      streamKey: editStreamKey,
      channelHandle: acc.platform === 'YouTube' ? editChannelHandle : '',
    });
    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message || 'Check account details.');
      return;
    }
    updateManualAccount(acc.id, {
      label: parsed.data.label,
      rtmpUrl: parsed.data.rtmpUrl,
      streamKey: parsed.data.streamKey,
      channelHandle: acc.platform === 'YouTube' ? parsed.data.channelHandle : undefined,
    });
    if (acc.platform === 'YouTube' && parsed.data.channelHandle) {
      void loadBroadcastsForAccount(acc.id);
    }
    setEditingAccountId(null);
    setEditError(null);
    onNotify?.(`Updated "${parsed.data.label}".`);
  };

  const handleConfirmRemove = async (acc: StreamAccount) => {
    await removeAccount(acc.id);
    setConfirmDeleteId(null);
    onNotify?.(`Removed "${acc.label}".`);
  };

  const callbackUrlDisplay =
    youtubeOAuthRedirectUri ||
    (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback');

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
        <div className="space-y-0.5 min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
            Connected Stream Accounts
          </h3>
          <p className="text-xs text-slate-500 dark:text-[#8B95A5] tabular-nums">
            {accounts.length === 0
              ? 'No accounts added yet'
              : `${accounts.length} account${accounts.length === 1 ? '' : 's'} · ${armedCount} selected for multistream`}
          </p>
        </div>

        <button
          type="button"
          disabled={isLive}
          onClick={openAddComposer}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-semibold hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer transition-opacity"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Account</span>
        </button>
      </div>

      {/* Two-Step Add Account Composer (Platform First -> Configure) */}
      {composerStep !== 'closed' && (
        <div className="rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50/70 dark:bg-[#101318] p-4 space-y-4">
          {composerStep === 'choose-platform' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    Step 1 of 2 — Choose Platform
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-0.5">
                    Add as many accounts per platform as you need, including multiple YouTube channels.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCloseComposer}
                  aria-label="Cancel adding account"
                  className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-[#F2F4F8] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {PLATFORMS.map((p) => {
                  const meta = RTMP_PLATFORM_DEFAULTS[p];
                  const existingCount = accounts.filter((a) => a.platform === p).length;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleChoosePlatform(p)}
                      className="p-3.5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] hover:border-slate-400 dark:hover:border-[#4B5565] text-left transition-colors cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                          {p === 'Custom' ? 'Custom RTMP' : p}
                        </span>
                        {existingCount > 0 && (
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#8B95A5]">
                            {existingCount} added
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] leading-snug">
                        {meta.description}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 dark:text-[#6E7787] truncate pt-0.5">
                        {meta.rtmpUrl}
                      </p>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {composerStep === 'configure' && (
            <>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-[#262B34]">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setFormError(null);
                      setComposerStep('choose-platform');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Platforms</span>
                  </button>
                  <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">
                    /
                  </span>
                  <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                    Configure {selectedPlatform === 'Custom' ? 'Custom RTMP' : selectedPlatform} Account
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCloseComposer}
                  aria-label="Close account setup"
                  className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-[#F2F4F8] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* YouTube Mode Switcher: Google OAuth vs Manual Stream Key */}
              {selectedPlatform === 'YouTube' && (
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#191D24] w-fit">
                  <button
                    type="button"
                    onClick={() => {
                      setYoutubeMethod('oauth');
                      setFormError(null);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      youtubeMethod === 'oauth'
                        ? 'bg-white dark:bg-[#12151A] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                        : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
                    }`}
                  >
                    Connect with Google
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setYoutubeMethod('manual');
                      setFormError(null);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      youtubeMethod === 'manual'
                        ? 'bg-white dark:bg-[#12151A] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                        : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
                    }`}
                  >
                    Manual Stream Key
                  </button>
                </div>
              )}

              {/* Path A: YouTube Google OAuth */}
              {selectedPlatform === 'YouTube' && youtubeMethod === 'oauth' ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 dark:text-[#A0A8B8] leading-relaxed">
                    Sign in with Google to link a YouTube channel, load scheduled YouTube Live broadcasts,
                    and create new broadcasts directly from Studio. You can repeat this to connect multiple
                    YouTube channels at once.
                  </p>

                  {!youtubeOAuthConfigured && (
                    <div className="p-3 rounded-md border border-amber-500/30 bg-amber-500/10 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="space-y-1 min-w-0">
                          <p className="font-medium">
                            Google OAuth credentials are not configured on this server yet.
                          </p>
                          <p className="text-[11px] opacity-90 leading-relaxed">
                            Add <span className="font-mono">YOUTUBE_CLIENT_ID</span> and{' '}
                            <span className="font-mono">YOUTUBE_CLIENT_SECRET</span> in AI Studio Secrets with
                            callback <span className="font-mono break-all">{callbackUrlDisplay}</span>, or
                            switch to Manual Stream Key below to start immediately.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {formError && <p className="text-xs text-[#E11D48]">{formError}</p>}

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={oauthBusy}
                      onClick={() => void handleConnectYoutubeOAuth()}
                      className="inline-flex items-center gap-2.5 px-4 py-2 rounded-md border border-slate-300 dark:border-[#394150] bg-white dark:bg-[#14171C] hover:bg-slate-50 dark:hover:bg-[#1C212A] text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] disabled:opacity-50 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                      <span>{oauthBusy ? 'Waiting for Google sign-in...' : 'Connect YouTube Channel'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setYoutubeMethod('manual');
                        setFormError(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Use Manual Stream Key Instead</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Path B: Manual RTMP Configuration (YouTube Manual, Twitch, Kick, Custom) */
                <form onSubmit={handleSaveManualAccount} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-[#A0A8B8]">
                        Account Name
                      </label>
                      <input
                        type="text"
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        placeholder={`e.g. Main ${selectedPlatform} Channel`}
                        className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-xs text-slate-900 dark:text-[#F2F4F8] focus:outline-none focus:border-slate-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-[#A0A8B8]">
                        RTMP Server URL
                      </label>
                      <input
                        type="text"
                        value={rtmpUrl}
                        onChange={(e) => setRtmpUrl(e.target.value)}
                        placeholder="rtmp://..."
                        className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] font-mono text-xs text-slate-900 dark:text-[#F2F4F8] focus:outline-none focus:border-slate-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-[#A0A8B8]">
                      Default Stream Key
                    </label>
                    <div className="relative">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={streamKey}
                        onChange={(e) => setStreamKey(e.target.value)}
                        placeholder="Paste stream key (saved locally on this device)"
                        autoComplete="off"
                        className="w-full pl-3 pr-9 py-2 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] font-mono text-xs text-slate-900 dark:text-[#F2F4F8] focus:outline-none focus:border-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((s) => !s)}
                        aria-label={showKey ? 'Hide stream key' : 'Show stream key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-[#F2F4F8] cursor-pointer"
                      >
                        {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {selectedPlatform === 'YouTube' && (
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-[#A0A8B8]">
                        YouTube Channel Handle (Optional)
                      </label>
                      <input
                        type="text"
                        value={channelHandle}
                        onChange={(e) => setChannelHandle(e.target.value)}
                        placeholder="@yourchannel or https://youtube.com/@yourchannel"
                        className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] font-mono text-xs text-slate-900 dark:text-[#F2F4F8] focus:outline-none focus:border-slate-500"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                        Optional — lets Studio fetch public upcoming scheduled streams without Google OAuth.
                      </p>
                    </div>
                  )}

                  {formError && <p className="text-xs text-[#E11D48]">{formError}</p>}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Save Account</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCloseComposer}
                      className="px-3 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-xs font-medium text-slate-700 dark:text-[#A0A8B8] hover:text-slate-900 dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      )}

      {/* Configured Accounts List (Empty By Default) */}
      {accounts.length === 0 && composerStep === 'closed' ? (
        <div className="py-10 px-6 rounded-lg border border-dashed border-slate-200 dark:border-[#262B34] text-center space-y-3">
          <div className="w-10 h-10 mx-auto rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] flex items-center justify-center text-slate-500 dark:text-[#8B95A5]">
            <Radio className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-sm mx-auto">
            <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
              No stream accounts configured
            </p>
            <p className="text-xs text-slate-500 dark:text-[#8B95A5] leading-relaxed">
              Add YouTube, Twitch, Kick, or Custom RTMP accounts here. You can connect multiple
              accounts on the same platform and choose broadcasts inside Studio.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddComposer}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-semibold hover:opacity-90 whitespace-nowrap cursor-pointer transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Your First Account</span>
          </button>
        </div>
      ) : accounts.length > 0 ? (
        <div className="divide-y divide-slate-200 dark:divide-[#262B34] rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#101318]">
          {accounts.map((acc) => {
            const isEditing = editingAccountId === acc.id;
            const isConfirmingDelete = confirmDeleteId === acc.id;
            const accountBroadcasts = broadcastsByAccountId[acc.id] || [];
            const selectedBroadcast = acc.selectedBroadcastId
              ? accountBroadcasts.find((b) => b.id === acc.selectedBroadcastId)
              : null;
            const isRefreshing = Boolean(broadcastLoadingByAccountId[acc.id]);

            return (
              <div key={acc.id} className="p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={acc.enabled}
                      disabled={isLive}
                      onChange={() => toggleAccountEnabled(acc.id)}
                      aria-label={`Select ${acc.label} for multistream`}
                      className="mt-1 w-4 h-4 accent-[#E11D48] cursor-pointer shrink-0"
                    />

                    {acc.avatarUrl ? (
                      <img
                        src={acc.avatarUrl}
                        alt={acc.label}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-[#262B34] shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-[#A0A8B8] shrink-0">
                        {acc.platform.slice(0, 2).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                        {acc.label}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-[#8B95A5]">
                        <span>{acc.platform === 'Custom' ? 'Custom RTMP' : acc.platform}</span>
                        <span aria-hidden="true">·</span>
                        <span>{acc.authMode === 'oauth' ? 'Google OAuth' : 'Manual Key'}</span>
                        {acc.channelHandle && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{acc.channelHandle}</span>
                          </>
                        )}
                        {acc.authMode === 'manual' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono truncate max-w-[220px]">{acc.rtmpUrl}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              ••••{acc.streamKey.slice(-4)}
                            </span>
                          </>
                        )}
                      </div>
                      {selectedBroadcast && (
                        <p className="text-[11px] text-slate-600 dark:text-[#A0A8B8] truncate">
                          Selected stream: {selectedBroadcast.title}
                        </p>
                      )}
                      {acc.errorMessage && (
                        <p className="text-[11px] text-[#E11D48]">{acc.errorMessage}</p>
                      )}
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleConfirmRemove(acc)}
                          className="px-2.5 py-1 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded-md border border-slate-200 dark:border-[#262B34] text-[11px] text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        {(acc.authMode === 'oauth' ||
                          (acc.platform === 'YouTube' && Boolean(acc.channelHandle?.trim()))) && (
                          <button
                            type="button"
                            disabled={isRefreshing}
                            onClick={() => void loadBroadcastsForAccount(acc.id)}
                            title={
                              acc.authMode === 'oauth'
                                ? 'Refresh scheduled YouTube streams'
                                : 'Refresh public upcoming YouTube streams'
                            }
                            aria-label={`Refresh streams for ${acc.label}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-[#F2F4F8] disabled:opacity-40 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                            />
                          </button>
                        )}
                        {acc.authMode === 'manual' && (
                          <button
                            type="button"
                            disabled={isLive}
                            onClick={() =>
                              isEditing ? setEditingAccountId(null) : startEditing(acc)
                            }
                            title="Edit account"
                            aria-label={`Edit ${acc.label}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-[#F2F4F8] disabled:opacity-40 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isLive}
                          onClick={() => setConfirmDeleteId(acc.id)}
                          title="Remove account"
                          aria-label={`Remove ${acc.label}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-[#E11D48] disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Inline Manual Account Editor */}
                {isEditing && acc.authMode === 'manual' && (
                  <form
                    onSubmit={(e) => handleSaveEdit(acc, e)}
                    className="pt-3 border-t border-slate-200 dark:border-[#262B34] space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        placeholder="Account name"
                        className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-xs text-slate-900 dark:text-[#F2F4F8]"
                      />
                      <input
                        type="text"
                        value={editRtmpUrl}
                        onChange={(e) => setEditRtmpUrl(e.target.value)}
                        placeholder="rtmp://..."
                        className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] font-mono text-xs text-slate-900 dark:text-[#F2F4F8]"
                      />
                    </div>
                    <div className="relative">
                      <input
                        type={editShowKey ? 'text' : 'password'}
                        value={editStreamKey}
                        onChange={(e) => setEditStreamKey(e.target.value)}
                        placeholder="Stream key"
                        autoComplete="off"
                        className="w-full pl-2.5 pr-8 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] font-mono text-xs text-slate-900 dark:text-[#F2F4F8]"
                      />
                      <button
                        type="button"
                        onClick={() => setEditShowKey((s) => !s)}
                        aria-label={editShowKey ? 'Hide key' : 'Show key'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {editShowKey ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    {acc.platform === 'YouTube' && (
                      <input
                        type="text"
                        value={editChannelHandle}
                        onChange={(e) => setEditChannelHandle(e.target.value)}
                        placeholder="YouTube @handle (optional — loads public upcoming streams)"
                        className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C] font-mono text-xs text-slate-900 dark:text-[#F2F4F8]"
                      />
                    )}
                    {editError && <p className="text-[11px] text-[#E11D48]">{editError}</p>}
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Save Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingAccountId(null)}
                        className="px-3 py-1.5 rounded-md text-xs text-slate-500 hover:text-slate-800 dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Global Broadcast Output Settings */}
      <div className="pt-5 border-t border-slate-200 dark:border-[#262B34] space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
            Broadcast Output & Recording
          </h4>
          <span className="font-mono text-[11px] text-slate-500 dark:text-[#8B95A5]">
            {isLive ? 'On Air' : ffmpegAvailable ? 'FFmpeg Ready' : 'Bridge Standby'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-[#E2E8F0]">
              RTMP Video Bitrate
            </label>
            <select
              value={videoBitrateKbps}
              onChange={(e) => setVideoBitrateKbps(Number(e.target.value))}
              disabled={isLive}
              className="w-full px-3 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#101318] font-mono text-xs tabular-nums text-slate-900 dark:text-[#F2F4F8]"
            >
              <option value={2500}>2,500 kbps (720p)</option>
              <option value={4500}>4,500 kbps (1080p30)</option>
              <option value={6000}>6,000 kbps (High 1080p)</option>
              <option value={8000}>8,000 kbps (Studio 1080p60)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-800 dark:text-[#E2E8F0] cursor-pointer">
              <span className="flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-slate-500" />
                Record 1080p Program Master
              </span>
              <input
                type="checkbox"
                checked={recordProgramMaster}
                onChange={(e) => setRecordProgramMaster(e.target.checked)}
                className="w-4 h-4 accent-[#E11D48] cursor-pointer"
              />
            </label>
            <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] leading-snug">
              Saves the switched program feed and overlays into Vault alongside lossless ISOs.
            </p>
          </div>
        </div>

        {bridgeStatusMessage && (
          <div className="p-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{bridgeStatusMessage}</span>
          </div>
        )}

        {accounts.length > 0 && (
          <div className="pt-1 flex items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
              Pick or create scheduled live streams per account inside Studio → Stream.
            </p>
            <button
              type="button"
              onClick={isLive ? onStopStream : onStartStream}
              disabled={!isLive && armedCount === 0}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                isLive
                  ? 'bg-slate-900 dark:bg-[#262B34] text-white hover:bg-slate-800'
                  : 'bg-[#E11D48] hover:bg-[#BE123C] text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>
                {isLive
                  ? 'End Live'
                  : `Go Live (${armedCount} Account${armedCount === 1 ? '' : 's'})`}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
