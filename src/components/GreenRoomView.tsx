import React, { useState } from 'react';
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
} from 'lucide-react';
import {
  QUALITY_PRESETS,
  type MediaPermissionState,
  type MediaSourceItem,
  type PeerRole,
  type QualityPresetId,
  type RuntimeCapabilities,
} from '../core/types';
import { AudioMeterBar } from './AudioMeterBar';
import { EffectsPanel } from './EffectsPanel';
import { VideoTile } from './VideoTile';

interface GreenRoomViewProps {
  displayName: string;
  setDisplayName: (v: string) => void;
  roomTitle: string;
  setRoomTitle: (v: string) => void;
  roomCode: string;
  role: PeerRole;
  setRole: (v: PeerRole) => void;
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
  lanPeersCount: number;
  onEnterStudio: () => void;
}

export const GreenRoomView: React.FC<GreenRoomViewProps> = ({
  displayName,
  setDisplayName,
  roomTitle,
  setRoomTitle,
  roomCode,
  role,
  setRole,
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
  lanPeersCount,
  onEnterStudio,
}) => {
  const [rightTab, setRightTab] = useState<'setup' | 'effects'>('setup');
  const activePreset = QUALITY_PRESETS[qualityPreset];

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8">
      {/* Page Title & Quiet Context Line */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-[#262B34]">
        <div>
          <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] mb-1.5">
            Pre-Flight Hardware Check · Room {roomCode} · {runtime.platformLabel}
          </p>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
            Studio Green Room
          </h1>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-[#8B95A5]">
          <span className="flex items-center gap-1.5 font-mono tabular-nums">
            <Radio className="w-3.5 h-3.5 text-[#16A34A]" />
            {lanPeersCount} nearby on LAN
          </span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] text-slate-700 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{darkMode ? 'Light Studio' : 'Dark Studio'}</span>
          </button>
        </div>
      </div>

      {/* Main Balanced 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mt-8 items-start">
        {/* Left Column: Live Enhanced Camera Preview & Audio Level Calibration */}
        <div className="lg:col-span-7 flex flex-col gap-5">
          <div className="relative aspect-video w-full">
            <VideoTile
              name={displayName.trim() || 'Studio Host'}
              roleLabel={role === 'host' ? 'Host' : 'Guest'}
              subtitle={`${activePreset.label} · On-Device Effects`}
              stream={localStream}
              isLocal
              micMuted={micMuted}
              cameraOff={cameraOff || !activePreset.videoEnabled}
              getAudioLevelDb={getAudioLevelDb}
              featured
            />

            {(mediaPermissionState === 'idle-prompt' ||
              mediaPermissionState === 'requesting') && (
              <div className="absolute inset-0 z-10 rounded-lg bg-[#0E1013]/85 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center gap-3">
                <div className="w-11 h-11 rounded-lg border border-white/15 bg-white/5 flex items-center justify-center text-[#F2F4F8]">
                  <Camera className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-sm">
                  <p className="text-sm font-semibold text-[#F2F4F8]">
                    Enable Camera &amp; Microphone
                  </p>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">
                    Click once to grant hardware access. Media stays local on your device unless
                    you connect a peer.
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

          {mediaError && (
            <div className="p-4 rounded-lg border border-[#D97706]/50 bg-[#D97706]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-sm text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                <div>
                  <p className="font-medium">
                    {mediaPermissionState === 'fallback-audio'
                      ? 'Audio-only fallback active'
                      : 'Camera or microphone unavailable'}
                  </p>
                  <p className="text-xs opacity-85 mt-0.5">{mediaError}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {mediaPermissionState === 'denied' && canResetMediaPermissions && (
                  <button
                    type="button"
                    onClick={onResetMediaPermissions}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#E11D48]/40 bg-[#E11D48]/10 text-[#E11D48] hover:bg-[#E11D48]/20 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Reset Media Permissions
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRetryDevices}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#D97706]/40 bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Access
                </button>
              </div>
            </div>
          )}

          {/* Hardware Transport & dBFS Meter Strip */}
          <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleMic}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    micMuted
                      ? 'border-[#E11D48]/50 bg-[#E11D48]/10 text-[#E11D48]'
                      : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150]'
                  }`}
                >
                  {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>{micMuted ? 'Mic Muted' : 'Mic Live'}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleCamera}
                  disabled={!activePreset.videoEnabled}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer ${
                    cameraOff
                      ? 'border-[#E11D48]/50 bg-[#E11D48]/10 text-[#E11D48]'
                      : 'border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150]'
                  }`}
                >
                  {cameraOff ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                  <span>{cameraOff ? 'Camera Off' : 'Camera Live'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onTestSpeakers}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8] hover:bg-slate-50 dark:hover:bg-[#1C2027] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                <span>Test Headphones</span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-[#262B34]">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8B95A5] mb-2">
                <span>Live Microphone Gain (Post-DSP)</span>
                <span className="font-mono">Target peak: -12 dB to -6 dB</span>
              </div>
              <AudioMeterBar getLevelDb={getAudioLevelDb} muted={micMuted} />
            </div>
          </div>
        </div>

        {/* Right Column: Setup / On-Device Effects Tabbed Card */}
        <div className="lg:col-span-5 flex flex-col justify-between p-6 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] gap-5">
          {/* Tab Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
            <button
              type="button"
              onClick={() => setRightTab('setup')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                rightTab === 'setup'
                  ? 'bg-white dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                  : 'text-slate-600 dark:text-[#8B95A5]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Studio Setup
            </button>
            <button
              type="button"
              onClick={() => setRightTab('effects')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                rightTab === 'effects'
                  ? 'bg-white dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                  : 'text-slate-600 dark:text-[#8B95A5]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#E11D48]" />
              Video & Audio Effects
            </button>
          </div>

          {rightTab === 'effects' ? (
            <div className="max-h-[520px] overflow-y-auto pr-1">
              <EffectsPanel localCameras={localCameras} />
            </div>
          ) : (
            <div className="space-y-5">
              {/* Role Segmented Selector */}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-2">
                  Session Role
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                  <button
                    type="button"
                    onClick={() => setRole('host')}
                    className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      role === 'host'
                        ? 'bg-white dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                        : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
                    }`}
                  >
                    Host Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('guest')}
                    className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      role === 'guest'
                        ? 'bg-white dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] shadow-xs'
                        : 'text-slate-600 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
                    }`}
                  >
                    Join as Guest
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-1.5">
                  {role === 'host'
                    ? 'Host switches live scenes, sends Program Return + Mix-Minus, and pushes RTMP.'
                    : 'Guest decodes 1 lightweight Program Return stream while recording full-HD local ISOs.'}
                </p>
              </div>

              {/* Name & Session Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="fc-display-name"
                    className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5"
                  >
                    Display Name
                  </label>
                  <input
                    id="fc-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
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
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
                  />
                </div>
              </div>

              {/* Device Selectors */}
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="fc-mic-select"
                    className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5"
                  >
                    Microphone Input
                  </label>
                  <select
                    id="fc-mic-select"
                    value={selectedMicId}
                    onChange={(e) => onSelectMic(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                  >
                    {microphones.length === 0 ? (
                      <option value="">Default System Microphone</option>
                    ) : (
                      microphones.map((d, idx) => (
                        <option key={d.deviceId || idx} value={d.deviceId}>
                          {d.label || `Microphone ${idx + 1}`}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="fc-cam-select"
                    className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5"
                  >
                    Primary Camera Source
                  </label>
                  <select
                    id="fc-cam-select"
                    value={selectedCameraId}
                    onChange={(e) => onSelectCamera(e.target.value)}
                    disabled={!activePreset.videoEnabled}
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] disabled:opacity-50"
                  >
                    {cameras.length === 0 ? (
                      <option value="">Default System Camera</option>
                    ) : (
                      cameras.map((d, idx) => (
                        <option key={d.deviceId || idx} value={d.deviceId}>
                          {d.label || `Camera ${idx + 1}`}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* Quality Preset */}
              <div>
                <label
                  htmlFor="fc-quality-select"
                  className="block text-xs font-medium text-slate-600 dark:text-[#8B95A5] mb-1.5"
                >
                  Local ISO Capture Preset
                </label>
                <select
                  id="fc-quality-select"
                  value={qualityPreset}
                  onChange={(e) => setQualityPreset(e.target.value as QualityPresetId)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
                >
                  {Object.values(QUALITY_PRESETS).map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-1 font-mono">
                  {activePreset.description}
                </p>
              </div>

              {/* Headphones / Raw Hardware Capture */}
              <div className="pt-3 border-t border-slate-100 dark:border-[#262B34] flex items-start justify-between gap-4">
                <div className="flex items-start gap-2.5">
                  <Headphones className="w-4 h-4 text-slate-600 dark:text-[#8B95A5] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-[#F2F4F8]">
                      Headphones Mode (Clean Browser Capture)
                    </p>
                    <p className="text-xs text-slate-500 dark:text-[#8B95A5] mt-0.5">
                      Disables browser echo-cancellation so Fieldcast&apos;s on-device DSP & 48kHz WAV stay crisp.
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

          <button
            type="button"
            onClick={onEnterStudio}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>Enter Live Studio</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
