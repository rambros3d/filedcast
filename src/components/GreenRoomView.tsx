import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  Volume2,
  Headphones,
  RefreshCw,
  ArrowRight,
  Sun,
  Moon,
  AlertTriangle,
  Radio,
  Sparkles,
  SlidersHorizontal,
  ChevronUp,
  Check,
  Video,
  UserCheck,
  DoorOpen,
  X,
} from 'lucide-react';
import {
  QUALITY_PRESETS,
  type LanAnnouncement,
  type MediaPermissionState,
  type MediaSourceItem,
  type PeerRole,
  type QualityPresetId,
  type RuntimeCapabilities,
} from '../core/types';
import type { IrohSignalStatusSnapshot } from '../engine/irohWasmSignaling';
import { AudioMeterBar } from './AudioMeterBar';
import { EffectsPanel } from './EffectsPanel';
import { VideoTile } from './VideoTile';

type DockPopover = 'mic' | 'camera' | 'preset' | 'setup' | null;

interface GreenRoomViewProps {
  displayName: string;
  setDisplayName: (v: string) => void;
  roomTitle: string;
  setRoomTitle: (v: string) => void;
  roomCode: string;
  role: PeerRole;
  rememberRoleChoice: boolean;
  onSwitchRole: (next: PeerRole) => void;
  onToggleRememberRole: (remember: boolean) => void;
  qualityPreset: QualityPresetId;
  setQualityPreset: (v: QualityPresetId) => void;
  rawStudioAudio: boolean;
  setRawStudioAudio: (v: boolean) => void;
  cameras: MediaDeviceInfo[];
  microphones: MediaDeviceInfo[];
  selectedCameraId: string;
  selectedMicId: string;
  onSelectCamera: (id: string) => void;
  onSelectMic: (id: string) => void;
  localStream: MediaStream | null;
  localCameras: MediaSourceItem[];
  mediaError: string | null;
  mediaPermissionState: MediaPermissionState;
  canResetMediaPermissions: boolean;
  micMuted: boolean;
  cameraOff: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onEnableMedia: () => void;
  onRetryDevices: () => void;
  onResetMediaPermissions: () => void;
  onTestSpeakers: () => void;
  getAudioLevelDb: () => number;
  darkMode: boolean;
  onToggleTheme: () => void;
  runtime: RuntimeCapabilities;
  irohSignalStatus: IrohSignalStatusSnapshot;
  lanPeers: LanAnnouncement[];
  onJoinLanPeer: (peer: LanAnnouncement) => Promise<void>;
  onGuestQuickJoin: (roomOrTicketInput: string) => Promise<void>;
  initialGuestTarget?: string;
  onOpenConnectModal: () => void;
  onEnterStudio: () => void;
}

export const GreenRoomView: React.FC<GreenRoomViewProps> = ({
  displayName,
  setDisplayName,
  roomTitle,
  setRoomTitle,
  roomCode,
  role,
  rememberRoleChoice,
  onSwitchRole,
  onToggleRememberRole,
  qualityPreset,
  setQualityPreset,
  rawStudioAudio,
  setRawStudioAudio,
  cameras,
  microphones,
  selectedCameraId,
  selectedMicId,
  onSelectCamera,
  onSelectMic,
  localStream,
  localCameras,
  mediaError,
  mediaPermissionState,
  canResetMediaPermissions,
  micMuted,
  cameraOff,
  onToggleMic,
  onToggleCamera,
  onEnableMedia,
  onRetryDevices,
  onResetMediaPermissions,
  onTestSpeakers,
  getAudioLevelDb,
  darkMode,
  onToggleTheme,
  runtime,
  irohSignalStatus,
  lanPeers,
  onJoinLanPeer,
  onGuestQuickJoin,
  initialGuestTarget,
  onOpenConnectModal,
  onEnterStudio,
}) => {
  const [openPopover, setOpenPopover] = useState<DockPopover>(null);
  const [guestTargetInput, setGuestTargetInput] = useState(initialGuestTarget || '');
  const [joiningBusy, setJoiningBusy] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialGuestTarget !== undefined) {
      setGuestTargetInput(initialGuestTarget);
    }
  }, [initialGuestTarget]);

  const activePreset = QUALITY_PRESETS[qualityPreset];
  const nearbyHosts = lanPeers.filter((p) => p.role === 'host');

  // Close open dock popover on outside click or Escape
  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openPopover]);

  const togglePopover = (target: Exclude<DockPopover, null>) => {
    setOpenPopover((cur) => (cur === target ? null : target));
  };

  const handleGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = guestTargetInput.trim();
    if (!cleaned) {
      onOpenConnectModal();
      return;
    }
    setJoiningBusy(true);
    try {
      await onGuestQuickJoin(cleaned);
    } finally {
      setJoiningBusy(false);
    }
  };

  const shortPresetLabel =
    qualityPreset === '1080p-wav'
      ? '1080p'
      : qualityPreset === '720p-wav'
        ? '720p'
        : 'Audio';

  return (
    <div className="max-w-[1220px] mx-auto px-6 py-8 md:py-12">
      {/* Main Google Meet–Style 2-Column Stage + Role Action Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        {/* Left Column: 16:9 Live Preview + Google Meet–Style Hardware Icon Dock */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="relative aspect-video w-full rounded-xl overflow-hidden shadow-lg border border-slate-200 dark:border-[#262B34] bg-[#0B0D11]">
            <VideoTile
              name={displayName.trim() || (role === 'host' ? 'Studio Host' : 'Studio Guest')}
              roleLabel={role === 'host' ? 'Host' : 'Guest'}
              subtitle={`${activePreset.label}`}
              stream={localStream}
              isLocal
              micMuted={micMuted}
              cameraOff={cameraOff || !activePreset.videoEnabled}
              getAudioLevelDb={getAudioLevelDb}
              featured
            />

            {(mediaPermissionState === 'idle-prompt' ||
              mediaPermissionState === 'requesting') && (
              <div className="absolute inset-0 z-10 bg-[#0E1013]/85 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center gap-3">
                <div className="w-11 h-11 rounded-lg border border-white/15 bg-white/5 flex items-center justify-center text-[#F2F4F8]">
                  <Camera className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-sm">
                  <p className="text-sm font-semibold text-[#F2F4F8]">
                    Enable Camera &amp; Microphone
                  </p>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">
                    Click once to grant hardware access. Media stays on your device until you join
                    or invite peers.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={mediaPermissionState === 'requesting'}
                  onClick={onEnableMedia}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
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
          </div>

          {/* Media Permission Error / Fallback Banner */}
          {mediaError && (
            <div className="p-3.5 rounded-lg border border-[#D97706]/50 bg-[#D97706]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                <div>
                  <p className="font-semibold">
                    {mediaPermissionState === 'fallback-audio'
                      ? 'Audio-only fallback active'
                      : 'Camera or microphone unavailable'}
                  </p>
                  <p className="opacity-85 mt-0.5">{mediaError}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {mediaPermissionState === 'denied' && canResetMediaPermissions && (
                  <button
                    type="button"
                    onClick={onResetMediaPermissions}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#E11D48]/40 bg-[#E11D48]/10 text-[#E11D48] hover:bg-[#E11D48]/20 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Reset Media Permissions
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRetryDevices}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#D97706]/40 bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            </div>
          )}

          {/* Google Meet–Style Hardware & Studio Control Icon Dock Below Preview */}
          <div ref={dockRef} className="relative">
            {/* Anchored Popover Surface */}
            {openPopover && (
              <div
                role="dialog"
                aria-label="Hardware and studio settings"
                className="absolute bottom-full left-0 right-0 mb-2.5 z-30 rounded-xl border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#16191E] shadow-2xl p-4"
              >
                <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-slate-100 dark:border-[#262B34]">
                  <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    {openPopover === 'mic'
                      ? 'Microphone Input & Monitor'
                      : openPopover === 'camera'
                        ? 'Primary Camera Source'
                        : openPopover === 'preset'
                          ? 'Capture Preset & Raw Audio'
                          : 'Studio Effects & Appearance'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpenPopover(null)}
                    aria-label="Close popover"
                    className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {openPopover === 'mic' && (
                  <div className="space-y-3">
                    <div className="space-y-1 max-h-44 overflow-y-auto">
                      {microphones.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-[#8B95A5] py-2">
                          Default System Microphone
                        </p>
                      ) : (
                        microphones.map((d, idx) => {
                          const active = selectedMicId === d.deviceId || (!selectedMicId && idx === 0);
                          return (
                            <button
                              key={d.deviceId || idx}
                              type="button"
                              onClick={() => {
                                onSelectMic(d.deviceId);
                                setOpenPopover(null);
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-left text-xs transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#E11D48]/10 text-[#E11D48] font-medium'
                                  : 'text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1F242D]'
                              }`}
                            >
                              <span className="truncate">{d.label || `Microphone ${idx + 1}`}</span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </button>
                          );
                        })
                      )}
                    </div>
                    <div className="pt-2.5 border-t border-slate-100 dark:border-[#262B34] flex items-center justify-between gap-3">
                      <span className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5]">
                        Target peak: -12 dB to -6 dB
                      </span>
                      <button
                        type="button"
                        onClick={onTestSpeakers}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] text-xs font-medium text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1F242D] cursor-pointer whitespace-nowrap"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Test Headphones
                      </button>
                    </div>
                  </div>
                )}

                {openPopover === 'camera' && (
                  <div className="space-y-1 max-h-52 overflow-y-auto">
                    {!activePreset.videoEnabled ? (
                      <p className="text-xs text-slate-500 dark:text-[#8B95A5] py-2">
                        Camera disabled while Audio-Only capture preset is selected.
                      </p>
                    ) : cameras.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-[#8B95A5] py-2">
                        Default System Camera
                      </p>
                    ) : (
                      cameras.map((d, idx) => {
                        const active =
                          selectedCameraId === d.deviceId || (!selectedCameraId && idx === 0);
                        return (
                          <button
                            key={d.deviceId || idx}
                            type="button"
                            onClick={() => {
                              onSelectCamera(d.deviceId);
                              setOpenPopover(null);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-left text-xs transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#E11D48]/10 text-[#E11D48] font-medium'
                                : 'text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-[#1F242D]'
                            }`}
                          >
                            <span className="truncate">{d.label || `Camera ${idx + 1}`}</span>
                            {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {openPopover === 'preset' && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      {Object.values(QUALITY_PRESETS).map((preset) => {
                        const active = qualityPreset === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => setQualityPreset(preset.id)}
                            className={`w-full flex items-start justify-between gap-3 px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                              active
                                ? 'border-[#E11D48] bg-[#E11D48]/8'
                                : 'border-slate-200 dark:border-[#262B34] hover:border-slate-300 dark:hover:border-[#394150]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                                {preset.label}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5] mt-0.5">
                                {preset.description}
                              </p>
                            </div>
                            {active && <Check className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />}
                          </button>
                        );
                      })}
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-[#262B34] flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2">
                        <Headphones className="w-4 h-4 text-slate-500 dark:text-[#8B95A5] mt-0.5 shrink-0" />
                        <div>
                          <p className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8]">
                            Headphones Mode (Clean Capture)
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
                            Disables browser echo-cancellation for crisp 48kHz studio WAV.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rawStudioAudio}
                        onClick={() => setRawStudioAudio(!rawStudioAudio)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 ${
                          rawStudioAudio ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-[#2E3542]'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition duration-150 ${
                            rawStudioAudio ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                )}

                {openPopover === 'setup' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-[#262B34]">
                      <span className="text-xs text-slate-600 dark:text-[#8B95A5]">
                        Studio Appearance
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={onTestSpeakers}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] text-xs font-medium text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1F242D] cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          Test Audio
                        </button>
                        <button
                          type="button"
                          onClick={onToggleTheme}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] text-xs font-medium text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1F242D] cursor-pointer"
                        >
                          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                          <span>{darkMode ? 'Light' : 'Dark'}</span>
                        </button>
                      </div>
                    </div>
                    <div className="max-h-[340px] overflow-y-auto pr-1">
                      <EffectsPanel localCameras={localCameras} />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Compact Google Meet–Style Icon Control Bar */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Split Mic Button + Device Picker */}
                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#2C3340] overflow-hidden">
                    <button
                      type="button"
                      onClick={onToggleMic}
                      title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                      aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                      className={`inline-flex items-center justify-center h-10 px-3.5 transition-colors cursor-pointer ${
                        micMuted
                          ? 'bg-[#E11D48] text-white hover:bg-[#BE123C]'
                          : 'bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
                      }`}
                    >
                      {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePopover('mic')}
                      title="Select microphone input"
                      aria-label="Select microphone input"
                      aria-expanded={openPopover === 'mic'}
                      className={`inline-flex items-center justify-center h-10 px-2 border-l border-slate-200 dark:border-[#2C3340] transition-colors cursor-pointer ${
                        openPopover === 'mic'
                          ? 'bg-slate-200 dark:bg-[#2A313D] text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-[#1C2027] text-slate-500 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <ChevronUp
                        className={`w-3.5 h-3.5 transition-transform ${
                          openPopover === 'mic' ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {/* Split Camera Button + Device Picker */}
                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#2C3340] overflow-hidden">
                    <button
                      type="button"
                      onClick={onToggleCamera}
                      disabled={!activePreset.videoEnabled}
                      title={cameraOff ? 'Turn on camera' : 'Turn off camera'}
                      aria-label={cameraOff ? 'Turn on camera' : 'Turn off camera'}
                      className={`inline-flex items-center justify-center h-10 px-3.5 transition-colors disabled:opacity-40 cursor-pointer ${
                        cameraOff
                          ? 'bg-[#E11D48] text-white hover:bg-[#BE123C]'
                          : 'bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
                      }`}
                    >
                      {cameraOff ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePopover('camera')}
                      title="Select primary camera"
                      aria-label="Select primary camera"
                      aria-expanded={openPopover === 'camera'}
                      className={`inline-flex items-center justify-center h-10 px-2 border-l border-slate-200 dark:border-[#2C3340] transition-colors cursor-pointer ${
                        openPopover === 'camera'
                          ? 'bg-slate-200 dark:bg-[#2A313D] text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-[#1C2027] text-slate-500 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <ChevronUp
                        className={`w-3.5 h-3.5 transition-transform ${
                          openPopover === 'camera' ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {/* Capture Preset Icon Button */}
                  <button
                    type="button"
                    onClick={() => togglePopover('preset')}
                    aria-expanded={openPopover === 'preset'}
                    title="Local ISO capture preset and headphones mode"
                    className={`inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      openPopover === 'preset'
                        ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                        : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    <span className="font-mono">{shortPresetLabel}</span>
                  </button>

                  {/* Studio Setup & Effects Icon Button */}
                  <button
                    type="button"
                    onClick={() => togglePopover('setup')}
                    aria-expanded={openPopover === 'setup'}
                    title="Studio effects, test speakers, and appearance"
                    className={`inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      openPopover === 'setup'
                        ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                        : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-[#E11D48]" />
                    <span>Studio Setup</span>
                  </button>
                </div>

                {/* Quick Theme Toggle */}
                <button
                  type="button"
                  onClick={onToggleTheme}
                  title={darkMode ? 'Switch to Light Studio' : 'Switch to Dark Studio'}
                  aria-label={darkMode ? 'Switch to Light Studio' : 'Switch to Dark Studio'}
                  className="inline-flex items-center justify-center h-10 w-10 rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35] transition-colors shrink-0 cursor-pointer"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              </div>

              {/* Compact Integrated Live Microphone Level Bar */}
              <div className="pt-2 border-t border-slate-100 dark:border-[#262B34]">
                <AudioMeterBar getLevelDb={getAudioLevelDb} muted={micMuted} compact />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Calm Google Meet–Style Role Action Panel */}
        <div className="lg:col-span-5 flex flex-col justify-between p-6 md:p-7 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] gap-6">
          <div className="space-y-5">
            {/* Quiet Unboxed Context Line & Heading */}
            <div>
              <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] mb-1.5">
                {role === 'host'
                  ? `Host Studio · Room ${roomCode} · ${runtime.platformLabel}`
                  : `Guest Mode · ${runtime.platformLabel}${
                      lanPeers.length > 0 ? ` · ${lanPeers.length} nearby` : ''
                    }`}
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
                {role === 'host' ? 'Start your studio' : 'Ready to join?'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-1.5 leading-relaxed">
                {role === 'host'
                  ? 'Direct live scenes, manage guest streams in People, record 48kHz WAV locally, and share 1-click invites.'
                  : 'Connect to a host via room code, invite link, or Iroh ticket. Your local HD & 48kHz WAV records independently.'}
              </p>
            </div>

            {role === 'guest' ? (
              /* GUEST STARTUP FORM (DEFAULT) */
              <form onSubmit={(e) => void handleGuestSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="fc-display-name"
                    className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5"
                  >
                    Your Display Name
                  </label>
                  <input
                    id="fc-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="fc-guest-room-target"
                    className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5"
                  >
                    Room Code, Invite Link, or Iroh Ticket
                  </label>
                  <input
                    id="fc-guest-room-target"
                    type="text"
                    value={guestTargetInput}
                    onChange={(e) => setGuestTargetInput(e.target.value)}
                    placeholder="FC-1234 or paste Host invite link / ticket"
                    className="w-full px-3.5 py-2.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
                  />
                </div>

                {/* Nearby Discovered Host Studios (1-Click Join) */}
                {nearbyHosts.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-mono text-slate-500 dark:text-[#8B95A5] flex items-center gap-1.5">
                      <Radio className="w-3 h-3 text-[#16A34A]" />
                      <span>Nearby Host Studios</span>
                    </p>
                    <div className="divide-y divide-slate-200 dark:divide-[#262B34] rounded-lg border border-slate-200 dark:border-[#262B34] overflow-hidden">
                      {nearbyHosts.slice(0, 3).map((host) => (
                        <button
                          key={host.peerId}
                          type="button"
                          onClick={() => void onJoinLanPeer(host)}
                          className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#111419] hover:bg-slate-100 dark:hover:bg-[#1C212A] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                              {host.displayName} · {host.roomCode}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] truncate">
                              {host.roomTitle}
                            </p>
                          </div>
                          <span className="text-xs font-semibold text-[#16A34A] whitespace-nowrap shrink-0">
                            Join
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={joiningBusy}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
                  >
                    <DoorOpen className="w-4 h-4" />
                    <span>
                      {joiningBusy
                        ? 'Connecting...'
                        : guestTargetInput.trim()
                          ? 'Join Studio'
                          : 'Join a Room'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSwitchRole('host')}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#3E4757] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Video className="w-4 h-4 text-[#E11D48]" />
                    <span>Host a meeting</span>
                  </button>
                </div>
              </form>
            ) : (
              /* HOST STARTUP FORM */
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="fc-display-name"
                    className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5"
                  >
                    Host Display Name
                  </label>
                  <input
                    id="fc-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="fc-room-title"
                    className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5"
                  >
                    Episode / Room Name
                  </label>
                  <input
                    id="fc-room-title"
                    type="text"
                    value={roomTitle}
                    onChange={(e) => setRoomTitle(e.target.value)}
                    placeholder="Episode 42 — Open Audio"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
                  />
                </div>

                {runtime.mode === 'web' && irohSignalStatus.state === 'ready' && (
                  <p className="text-[11px] font-mono text-[#16A34A] flex items-center gap-1.5">
                    <Radio className="w-3 h-3 shrink-0" />
                    <span>Serverless Iroh WASM pairing active via n0 relay</span>
                  </p>
                )}

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onEnterStudio}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>Enter Studio</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onSwitchRole('guest')}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#3E4757] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4 text-slate-500 dark:text-[#8B95A5]" />
                    <span>Join as a guest</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Remember My Role Next Time Radio Choice */}
          <div className="pt-4 border-t border-slate-100 dark:border-[#262B34]">
            <label className="flex items-start gap-2.5 cursor-pointer select-none group">
              <input
                type="radio"
                name="fc-remember-role"
                checked={rememberRoleChoice}
                onChange={() => {}}
                onClick={() => onToggleRememberRole(!rememberRoleChoice)}
                className="mt-0.5 h-4 w-4 accent-[#E11D48] cursor-pointer"
              />
              <span className="text-xs text-slate-600 dark:text-[#8B95A5] leading-snug group-hover:text-slate-900 dark:group-hover:text-[#F2F4F8] transition-colors">
                <strong className="font-medium text-slate-800 dark:text-[#CBD5E1]">
                  Remember my choice next time
                </strong>{' '}
                — open directly as {role === 'host' ? 'Host' : 'Guest'} on startup (click again to
                reset).
              </span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
