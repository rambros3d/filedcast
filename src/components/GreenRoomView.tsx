import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CameraOff,
  Check,
  ChevronUp,
  DoorOpen,
  Globe,
  Headphones,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import { parseInviteInput } from '../core/inviteLink';
import {
  QUALITY_PRESETS,
  type LanAnnouncement,
  type MediaPermissionState,
  type MediaSourceItem,
  type PeerRole,
  type QualityPresetId,
} from '../core/types';
import { AudioMeterBar } from './AudioMeterBar';
import { EffectsPanel } from './EffectsPanel';
import { VideoTile } from './VideoTile';

type DockPopover = 'mic' | 'camera' | 'preset' | null;

interface GreenRoomViewProps {
  displayName: string;
  roomTitle: string;
  roomCode: string;
  role: PeerRole;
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
  lanPeers: LanAnnouncement[];
  onJoinLanPeer: (peer: LanAnnouncement) => Promise<void>;
  onGuestQuickJoin: (roomOrTicketInput: string) => Promise<void>;
  initialGuestTarget?: string;
  onOpenConnectModal: () => void;
  onBackToHome: () => void;
  onEnterStudio: () => void;
}

export const GreenRoomView: React.FC<GreenRoomViewProps> = ({
  displayName,
  roomTitle,
  roomCode,
  role,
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
  lanPeers,
  onJoinLanPeer,
  onGuestQuickJoin,
  initialGuestTarget,
  onOpenConnectModal,
  onBackToHome,
  onEnterStudio,
}) => {
  const [openPopover, setOpenPopover] = useState<DockPopover>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [guestTargetInput, setGuestTargetInput] = useState(initialGuestTarget || '');
  const [joiningBusy, setJoiningBusy] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialGuestTarget !== undefined) {
      setGuestTargetInput(initialGuestTarget);
    }
  }, [initialGuestTarget]);

  const activePreset = QUALITY_PRESETS[qualityPreset];
  const nearbyHosts = useMemo(() => lanPeers.filter((p) => p.role === 'host'), [lanPeers]);
  const detectedInvite = useMemo(() => parseInviteInput(guestTargetInput), [guestTargetInput]);

  useEffect(() => {
    if (!openPopover && !appearanceOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (openPopover && dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPopover(null);
        setAppearanceOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openPopover, appearanceOpen]);

  const togglePopover = (target: Exclude<DockPopover, null>) => {
    setOpenPopover((cur) => (cur === target ? null : target));
  };

  const handleGuestEnter = async () => {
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

  const resolvedDisplayName =
    displayName.trim() || (role === 'host' ? 'Studio Host' : 'Studio Guest');

  return (
    <div className="min-h-screen flex flex-col justify-center">
      <div className="w-full max-w-[880px] mx-auto px-6 py-8 md:py-10 flex flex-col gap-5">
        {/* Compact Context Bar (Room Identity & Return to Home) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8] truncate">
              {role === 'host' ? roomTitle || 'Fieldcast Studio' : 'Camera & Microphone Check'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>{resolvedDisplayName}</span>
              <span aria-hidden="true">·</span>
              <span>{role === 'host' ? 'Host' : 'Guest'}</span>
              {role === 'host' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{roomCode}</span>
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-xs font-medium text-slate-700 dark:text-[#CBD5E1] hover:border-slate-300 dark:hover:border-[#394150] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Change on Home</span>
          </button>
        </div>

        {/* Centered 16:9 Live Preview + Google Meet-Style Floating Appearance Button */}
        <div className="relative aspect-video w-full rounded-xl overflow-hidden shadow-lg border border-slate-200 dark:border-[#262B34] bg-[#0B0D11]">
          <VideoTile
            name={resolvedDisplayName}
            roleLabel={role === 'host' ? 'Host' : 'Guest'}
            subtitle={activePreset.label}
            stream={localStream}
            isLocal
            micMuted={micMuted}
            cameraOff={cameraOff || !activePreset.videoEnabled}
            getAudioLevelDb={getAudioLevelDb}
            featured
          />

          <button
            type="button"
            onClick={() => {
              setOpenPopover(null);
              setAppearanceOpen((v) => !v);
            }}
            aria-expanded={appearanceOpen}
            title="Adjust camera appearance and microphone audio"
            className={`absolute bottom-3 right-3 z-[5] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium shadow-lg transition-colors whitespace-nowrap cursor-pointer ${
              appearanceOpen
                ? 'border-[#E11D48] bg-[#E11D48] text-white'
                : 'border-white/20 bg-[#0E1013]/80 backdrop-blur-md text-white hover:bg-[#0E1013]/95 hover:border-white/35'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Appearance</span>
          </button>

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
                  Click once to grant hardware access. Media stays on your device until you enter
                  the studio or invite peers.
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
                  Reset Permissions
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

        {/* Compact Guest Join Target Bar (Shown Only for Guest Role) */}
        {role === 'guest' && (
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="greenroom-guest-target"
                  className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1] mb-1"
                >
                  Joining Room (Invite Link, Code, or Ticket)
                </label>
                <input
                  id="greenroom-guest-target"
                  type="text"
                  value={guestTargetInput}
                  onChange={(e) => setGuestTargetInput(e.target.value)}
                  placeholder="Paste invite link, FC-1234, or ticket"
                  className="w-full px-3 py-2 font-mono text-xs rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
                />
              </div>
            </div>

            {detectedInvite && (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#16A34A]">
                {detectedInvite.kind === 'lan' ? (
                  <Wifi className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">Auto-detected: {detectedInvite.label}</span>
              </p>
            )}

            {nearbyHosts.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-[#262B34] flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#16A34A]">
                  <Radio className="w-3 h-3" />
                  <span>Nearby on Wi-Fi:</span>
                </span>
                {nearbyHosts.slice(0, 3).map((host) => (
                  <button
                    key={host.peerId}
                    type="button"
                    onClick={() => void onJoinLanPeer(host)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] hover:border-[#E11D48] text-xs font-medium text-slate-900 dark:text-[#F2F4F8] transition-colors cursor-pointer"
                  >
                    <span className="truncate max-w-[160px]">{host.roomTitle || host.displayName}</span>
                    <span className="font-mono text-[11px] text-[#16A34A]">{host.roomCode}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Integrated Hardware Control Bar + Primary Enter Studio CTA */}
        <div ref={dockRef} className="relative">
          {openPopover && (
            <div
              role="dialog"
              aria-label="Hardware settings"
              className="absolute bottom-full left-0 right-0 mb-2.5 z-30 rounded-xl border border-slate-200 dark:border-[#2C3340] bg-white dark:bg-[#16191E] shadow-2xl p-4"
            >
              <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-slate-100 dark:border-[#262B34]">
                <span className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
                  {openPopover === 'mic'
                    ? 'Microphone Input & Monitor'
                    : openPopover === 'camera'
                      ? 'Primary Camera Source'
                      : 'Capture Preset & Headphones Mode'}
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
                        const active =
                          selectedMicId === d.deviceId || (!selectedMicId && idx === 0);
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
            </div>
          )}

          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Left: Mic, Camera, Quality, Test Audio */}
              <div className="flex flex-wrap items-center gap-2">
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

                <button
                  type="button"
                  onClick={onTestSpeakers}
                  title="Play headphone calibration chime"
                  className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-xs font-medium text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Test Audio</span>
                </button>
              </div>

              {/* Right: Single Primary Enter Studio / Join Studio CTA */}
              {role === 'host' ? (
                <button
                  type="button"
                  onClick={onEnterStudio}
                  className="inline-flex items-center justify-center gap-2 h-10 px-5 text-sm font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Enter Studio</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={joiningBusy}
                  onClick={() => void handleGuestEnter()}
                  className="inline-flex items-center justify-center gap-2 h-10 px-5 text-sm font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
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
              )}
            </div>

            {/* Integrated Live Microphone Level Bar */}
            <div className="pt-2 border-t border-slate-100 dark:border-[#262B34]">
              <AudioMeterBar getLevelDb={getAudioLevelDb} muted={micMuted} compact />
            </div>
          </div>
        </div>
      </div>

      {/* Google Meet-Style Slide-Over Appearance & Audio Drawer */}
      {appearanceOpen && (
        <>
          <button
            type="button"
            aria-label="Close appearance drawer"
            onClick={() => setAppearanceOpen(false)}
            className="fixed inset-0 z-30 bg-black/25 cursor-default"
          />
          <aside
            role="dialog"
            aria-label="Appearance and audio settings"
            className="fixed inset-y-0 right-0 z-40 w-[min(380px,100vw)] border-l border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] shadow-2xl flex flex-col"
          >
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-[#262B34] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[#E11D48] shrink-0" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                  Appearance &amp; Audio
                </h2>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onTestSpeakers}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] text-xs font-medium text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-50 dark:hover:bg-[#1C2027] whitespace-nowrap cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Test Audio</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAppearanceOpen(false)}
                  aria-label="Close appearance settings"
                  className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4">
              <EffectsPanel localCameras={localCameras} />
            </div>
          </aside>
        </>
      )}
    </div>
  );
};
