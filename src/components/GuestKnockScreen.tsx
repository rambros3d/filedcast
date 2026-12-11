import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Monitor,
  DoorOpen,
  Clock,
  AlertCircle,
  Sparkles,
  Plus,
  RefreshCw,
} from 'lucide-react';
import type { MediaPermissionState, MediaSourceItem } from '../core/types';
import { AudioMeterBar } from './AudioMeterBar';
import { EffectsPanel } from './EffectsPanel';

export type GuestKnockStatus = 'ready' | 'waiting' | 'declined' | 'error';

interface GuestKnockScreenProps {
  roomCode: string;
  displayName: string;
  onDisplayNameChange: (name: string) => void;
  localSources: MediaSourceItem[];
  getLocalAudioDb: () => number;
  micMuted: boolean;
  cameraOff: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onAddScreenShare: () => void;
  knockStatus: GuestKnockStatus;
  knockMessage: string | null;
  hostNameHint: string | null;
  mediaPermissionState: MediaPermissionState;
  mediaError: string | null;
  canResetMediaPermissions: boolean;
  onEnableMedia: () => void;
  onResetMediaPermissions: () => void;
  onRequestJoin: () => void;
  onCancelInvite: () => void;
}

export const GuestKnockScreen: React.FC<GuestKnockScreenProps> = ({
  roomCode,
  displayName,
  onDisplayNameChange,
  localSources,
  getLocalAudioDb,
  micMuted,
  cameraOff,
  onToggleMic,
  onToggleCamera,
  onAddScreenShare,
  knockStatus,
  knockMessage,
  hostNameHint,
  mediaPermissionState,
  mediaError,
  canResetMediaPermissions,
  onEnableMedia,
  onResetMediaPermissions,
  onRequestJoin,
  onCancelInvite,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [showEffects, setShowEffects] = useState(false);

  const primaryCam = localSources.find((s) => s.kind === 'camera') || null;
  const localCameras = localSources.filter((s) => s.kind === 'camera');
  const screenCount = localSources.filter((s) => s.kind === 'screen').length;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (primaryCam?.stream && !cameraOff) {
      el.srcObject = primaryCam.stream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [primaryCam, cameraOff]);

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-[#262B34] pb-4">
        <div>
          <div className="font-mono text-xs text-[#E11D48] uppercase tracking-wider">
            Invite Link · Room {roomCode}
          </div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-[#F2F4F8] mt-1">
            Studio Lobby Check
          </h1>
          <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-1">
            Set your display name, tune your on-device video/audio effects, and knock to enter.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancelInvite}
          className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-[#2C3340] text-xs font-medium text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          Host My Own Studio Instead
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Local Camera Preview */}
        <div className="lg:col-span-7 space-y-4">
          <div className="relative aspect-video rounded-lg overflow-hidden border border-slate-300 dark:border-[#262B34] bg-[#0E1013]">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover scale-x-[-1] ${
                primaryCam && !cameraOff ? 'opacity-100' : 'opacity-0'
              }`}
            />
            {(mediaPermissionState === 'idle-prompt' ||
              mediaPermissionState === 'requesting') && (
              <div className="absolute inset-0 z-10 bg-[#0E1013]/85 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center gap-3">
                <div className="w-10 h-10 rounded-lg border border-white/15 bg-white/5 flex items-center justify-center text-[#F2F4F8]">
                  <Camera className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-[#F2F4F8]">
                  Enable Camera &amp; Microphone
                </p>
                <p className="text-xs text-[#94A3B8] max-w-xs">
                  Click once to check your camera and microphone before knocking to join.
                </p>
                <button
                  type="button"
                  disabled={mediaPermissionState === 'requesting'}
                  onClick={onEnableMedia}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white whitespace-nowrap disabled:opacity-60 cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>
                    {mediaPermissionState === 'requesting'
                      ? 'Requesting Access...'
                      : 'Enable Camera & Microphone'}
                  </span>
                </button>
              </div>
            )}

            {(!primaryCam || cameraOff) &&
              mediaPermissionState !== 'idle-prompt' &&
              mediaPermissionState !== 'requesting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-[#8B95A5]">
                  <CameraOff className="w-8 h-8 mb-2" />
                  <span className="text-xs">Camera off · Audio ready</span>
                </div>
              )}
            <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleMic}
                  className={`p-2 rounded-md border text-xs cursor-pointer ${
                    micMuted
                      ? 'bg-[#E11D48] border-[#E11D48] text-white'
                      : 'bg-black/70 border-white/15 text-white hover:bg-black/85'
                  }`}
                >
                  {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onToggleCamera}
                  className={`p-2 rounded-md border text-xs cursor-pointer ${
                    cameraOff
                      ? 'bg-[#E11D48] border-[#E11D48] text-white'
                      : 'bg-black/70 border-white/15 text-white hover:bg-black/85'
                  }`}
                >
                  {cameraOff ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onAddScreenShare}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md bg-black/70 border border-white/15 text-xs text-white hover:bg-black/85 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <Monitor className="w-3.5 h-3.5" />
                  Pre-Attach Screen ({screenCount})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowEffects((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md border text-xs font-medium cursor-pointer ${
                  showEffects
                    ? 'bg-[#E11D48] border-[#E11D48] text-white'
                    : 'bg-black/70 border-white/15 text-white hover:bg-black/85'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Video &amp; Audio Effects
              </button>
            </div>
          </div>

          {mediaError && (
            <div className="p-3.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <span>{mediaError}</span>
              <div className="flex items-center gap-2 shrink-0">
                {mediaPermissionState === 'denied' && canResetMediaPermissions && (
                  <button
                    type="button"
                    onClick={onResetMediaPermissions}
                    className="px-2.5 py-1.5 rounded-md border border-[#E11D48]/40 bg-[#E11D48]/10 text-[#E11D48] font-medium whitespace-nowrap cursor-pointer"
                  >
                    Reset Permissions
                  </button>
                )}
                <button
                  type="button"
                  onClick={onEnableMedia}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-amber-500/40 bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] font-medium whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </button>
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C]">
            <div className="text-[11px] font-mono uppercase text-slate-500 dark:text-[#8B95A5] mb-2">
              Local Mic Input Level (On-Device DSP Active)
            </div>
            <AudioMeterBar getLevelDb={getLocalAudioDb} muted={micMuted} />
          </div>
        </div>

        {/* Right: Knock Card OR Effects Drawer */}
        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-5 space-y-4">
          {showEffects ? (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowEffects(false)}
                  className="text-xs font-medium text-[#E11D48] cursor-pointer"
                >
                  Back to Join Form
                </button>
              </div>
              <EffectsPanel localCameras={localCameras} compact />
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1] mb-1.5">
                  Your Display Name (shown to Host & on stage)
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => onDisplayNameChange(e.target.value)}
                  placeholder="Enter your name"
                  disabled={knockStatus === 'waiting'}
                  className="w-full px-3 py-2 rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#101318] text-sm text-slate-900 dark:text-[#F2F4F8]"
                />
              </div>

              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#101318] border border-slate-200 dark:border-[#262B34] text-xs space-y-1">
                <div className="font-medium text-slate-900 dark:text-[#F2F4F8]">
                  Sources Ready to Share
                </div>
                <div className="font-mono text-[11px] text-slate-500 dark:text-[#8B95A5]">
                  {localCameras.length} Camera{localCameras.length === 1 ? '' : 's'} · {screenCount}{' '}
                  Screen{screenCount === 1 ? '' : 's'} · 48kHz Local WAV ISO
                </div>
                <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] pt-1">
                  You will receive the Host&apos;s live switched Program Return feed with Mix-Minus
                  audio (zero echo, low CPU).
                </p>
              </div>

              {knockStatus === 'waiting' && (
                <div className="p-3.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      Waiting for {hostNameHint || 'Host'} to admit you...
                    </div>
                    <div className="mt-0.5 opacity-85">
                      The Host sees a notification with your name ({displayName}). You will enter
                      automatically as soon as they click Admit.
                    </div>
                  </div>
                </div>
              )}

              {(knockStatus === 'declined' || knockStatus === 'error') && knockMessage && (
                <div className="p-3.5 rounded-md border border-[#E11D48]/40 bg-[#E11D48]/10 text-xs text-[#E11D48] flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{knockMessage}</span>
                </div>
              )}

              <button
                type="button"
                onClick={onRequestJoin}
                disabled={!displayName.trim() || knockStatus === 'waiting'}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white text-sm font-semibold disabled:opacity-50 transition-colors cursor-pointer"
              >
                <DoorOpen className="w-4 h-4" />
                {knockStatus === 'waiting' ? 'Waiting for Host Approval...' : 'Request to Join Studio'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
