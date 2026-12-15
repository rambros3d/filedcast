import React, { useEffect, useRef } from 'react';
import { MicOff, VideoOff, Monitor, HardDrive } from 'lucide-react';
import { AudioMeterBar } from './AudioMeterBar';

interface VideoTileProps {
  name: string;
  roleLabel: string;
  subtitle?: string;
  stream: MediaStream | null;
  isLocal?: boolean;
  isScreen?: boolean;
  micMuted?: boolean;
  cameraOff?: boolean;
  recording?: boolean;
  audioLevelDb?: number;
  getAudioLevelDb?: () => number;
  connectionLabel?: string;
  syncSummary?: string;
  featured?: boolean;
  mutePlayback?: boolean;
  avatarUrl?: string | null;
}

export const VideoTile: React.FC<VideoTileProps> = ({
  name,
  roleLabel,
  subtitle,
  stream,
  isLocal = false,
  isScreen = false,
  micMuted = false,
  cameraOff = false,
  recording = false,
  audioLevelDb = -60,
  getAudioLevelDb,
  connectionLabel,
  syncSummary,
  featured = false,
  mutePlayback = false,
  avatarUrl = null,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasLiveVideo = Boolean(
    stream &&
      !cameraOff &&
      stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (stream) {
      el.srcObject = stream;
      void el.play().catch(() => {
        // Autoplay policy will resolve on user gesture
      });
    } else {
      el.srcObject = null;
    }
  }, [stream, cameraOff]);

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'FC';

  return (
    <div
      className={`relative w-full h-full min-h-[220px] overflow-hidden rounded-lg border bg-[#12151A] transition-colors duration-150 ${
        recording
          ? 'border-[#E11D48]/70'
          : 'border-slate-300 dark:border-[#262B34]'
      } ${featured ? 'min-h-[340px]' : ''}`}
    >
      {/* Video Surface */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal || isScreen || mutePlayback}
        className={`w-full h-full ${isScreen ? 'object-contain bg-[#0A0C0F]' : 'object-cover'} ${
          isLocal && !isScreen ? 'scale-x-[-1]' : ''
        } ${hasLiveVideo ? 'opacity-100' : 'opacity-0'}`}
      />

      {/* Camera-Off / Audio-Only Fallback Surface */}
      {!hasLiveVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#14171D] text-[#F2F4F8] p-6">
          <div className="w-16 h-16 rounded-full border border-[#2C3340] bg-[#1C2027] overflow-hidden flex items-center justify-center font-display text-xl font-semibold tracking-tight text-[#F2F4F8]">
            {isScreen ? (
              <Monitor className="w-7 h-7 text-[#8B95A5]" />
            ) : avatarUrl ? (
              <img
                src={avatarUrl}
                alt={`${name} avatar`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              initials
            )}
          </div>
          <div className="text-center">
            <p className="text-sm font-medium text-[#F2F4F8]">{name}</p>
            <p className="text-xs text-[#8B95A5] mt-0.5 flex items-center justify-center gap-1.5">
              <VideoOff className="w-3.5 h-3.5" />
              <span>{isScreen ? 'Screen feed ended' : 'Camera off · Audio active'}</span>
            </p>
          </div>
        </div>
      )}

      {/* Top Overlay Telemetry (Measured Scrim, Zero Pills) */}
      <div className="absolute top-0 inset-x-0 px-3.5 py-2.5 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-4 text-xs text-white/90">
        <div className="flex items-center gap-2 min-w-0 font-mono tabular-nums">
          {recording && (
            <span className="text-[#FB7185] font-semibold tracking-wide shrink-0">
              REC ISO
            </span>
          )}
          {recording && <span className="text-white/40" aria-hidden="true">·</span>}
          <span className="truncate text-white/80">
            {subtitle || (isLocal ? 'Local 48kHz WAV' : 'P2P Stream')}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
          {syncSummary && (
            <span className="text-amber-300 flex items-center gap-1">
              <HardDrive className="w-3 h-3" />
              {syncSummary}
            </span>
          )}
          {connectionLabel && (
            <span className="text-emerald-400">{connectionLabel}</span>
          )}
        </div>
      </div>

      {/* Bottom Nameplate & Live Audio Meter (Measured Scrim) */}
      <div className="absolute bottom-0 inset-x-0 px-3.5 pt-8 pb-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
        <div className="flex items-center justify-between gap-3 mb-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-medium text-white truncate">{name}</span>
            <span className="text-white/40 text-xs" aria-hidden="true">·</span>
            <span className="text-xs text-white/75 whitespace-nowrap shrink-0">{roleLabel}</span>
          </div>
          {micMuted && (
            <span className="flex items-center gap-1 text-xs font-medium text-[#FB7185] shrink-0">
              <MicOff className="w-3.5 h-3.5" />
              Muted
            </span>
          )}
        </div>
        {!isScreen && (
          <AudioMeterBar db={audioLevelDb} getLevelDb={getAudioLevelDb} muted={micMuted} compact />
        )}
      </div>
    </div>
  );
};
