import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Monitor,
  Camera,
  MicOff,
  VideoOff,
  Tv,
  Radio,
  MessageSquare,
  Film,
  Presentation,
  ListChecks,
} from 'lucide-react';
import { computeSceneGeometry } from '../core/sceneLayouts';
import type {
  BroadcastScene,
  LowerThirdItem,
  MediaSourceItem,
  PeerRole,
  StreamChatMessage,
  TransitionMode,
} from '../core/types';
import { AudioMeterBar } from './AudioMeterBar';

interface ProgramStageCanvasProps {
  localRole: PeerRole;
  roomTitle: string;
  activeScene: BroadcastScene;
  transitionMode: TransitionMode;
  allSources: MediaSourceItem[];
  localSources: MediaSourceItem[];
  hostProgramReturnStream: MediaStream | null;
  hostDisplayName?: string;
  activeLowerThird: LowerThirdItem | null;
  pinnedChatMessage?: StreamChatMessage | null;
  tickerEnabled: boolean;
  tickerText: string;
  showBugEnabled: boolean;
  isRecording: boolean;
  isLiveRtmp: boolean;
  getLocalAudioDb: () => number;
  micMuted: boolean;
  onToggleCamera?: () => void;
  onAddScreenShare?: () => void;
  onOpenSources?: () => void;
}

const StageSlotVideo: React.FC<{
  source: MediaSourceItem;
  fit: 'contain' | 'cover';
  isPip: boolean;
  pairedOwnerName?: string;
  getLocalAudioDb: () => number;
  micMuted: boolean;
}> = ({ source, fit, isPip, pairedOwnerName, getLocalAudioDb, micMuted }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasLiveVideo = Boolean(
    source.stream &&
      !source.cameraOff &&
      source.stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (source.stream) {
      el.srcObject = source.stream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [source.stream, source.cameraOff]);

  const initials =
    source.ownerName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'FC';

  if (source.videoBlanked) {
    return (
      <div
        aria-label={`${source.ownerName} stream blanked`}
        className={`relative w-full h-full overflow-hidden rounded-lg bg-[#0B0D11] ${
          isPip ? 'border border-[#262B34]' : 'border border-[#1E232C]'
        }`}
      />
    );
  }

  return (
    <div
      className={`relative w-full h-full overflow-hidden rounded-lg bg-[#0D1015] ${
        isPip
          ? 'ring-2 ring-white/25 shadow-2xl border border-[#E11D48]/60'
          : 'border border-[#262B34]'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted // Audio is routed through StudioAudioBus so stage video elements stay muted (zero echo!)
        className={`w-full h-full ${
          fit === 'contain' ? 'object-contain bg-[#080A0D]' : 'object-cover'
        } ${source.isLocal && source.kind === 'camera' ? 'scale-x-[-1]' : ''} ${
          hasLiveVideo ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {!hasLiveVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#14171D] text-[#F2F4F8] p-3">
          <div
            className={`${
              isPip ? 'w-9 h-9 text-xs' : 'w-14 h-14 text-lg'
            } rounded-full border border-[#2C3340] bg-[#1C2027] flex items-center justify-center font-display font-semibold`}
          >
            {source.kind === 'screen' ? (
              <Monitor className="w-5 h-5 text-[#8B95A5]" />
            ) : source.kind === 'chat' ? (
              <MessageSquare className="w-5 h-5 text-[#8B95A5]" />
            ) : source.kind === 'media' ? (
              <Film className="w-5 h-5 text-[#8B95A5]" />
            ) : source.kind === 'slides' ? (
              <Presentation className="w-5 h-5 text-[#8B95A5]" />
            ) : source.kind === 'agenda' ? (
              <ListChecks className="w-5 h-5 text-[#8B95A5]" />
            ) : (
              initials
            )}
          </div>
          {!isPip && (
            <p className="text-xs text-[#8B95A5] flex items-center gap-1">
              <VideoOff className="w-3.5 h-3.5" />
              <span>
                {source.kind === 'screen'
                  ? 'Screen paused'
                  : source.kind === 'chat'
                    ? 'Chat feed idle'
                    : source.kind === 'media'
                      ? 'Video idle'
                      : source.kind === 'slides'
                        ? 'Slide deck idle'
                        : source.kind === 'agenda'
                          ? 'Agenda board idle'
                          : 'Camera off'}
              </span>
            </p>
          )}
        </div>
      )}

      {/* Subtle Nameplate */}
      <div
        className={`absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent ${
          isPip ? 'px-2 pt-4 pb-1.5' : 'px-3 pt-6 pb-2'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono text-[9px] uppercase text-white/65 shrink-0">
              {source.kind === 'screen'
                ? 'SCR'
                : source.kind === 'chat'
                  ? 'CHAT'
                  : source.kind === 'media'
                    ? 'VID'
                    : source.kind === 'slides'
                      ? 'SLIDES'
                      : source.kind === 'agenda'
                        ? 'AGENDA'
                        : 'CAM'}
            </span>
            <span className="text-white/40 text-[10px]" aria-hidden="true">·</span>
            <span className={`${isPip ? 'text-[11px]' : 'text-xs'} font-medium text-white truncate`}>
              {source.kind === 'chat' ||
              source.kind === 'media' ||
              source.kind === 'slides' ||
              source.kind === 'agenda'
                ? source.label
                : pairedOwnerName && isPip
                  ? source.ownerName
                  : `${source.ownerName} · ${source.label}`}
            </span>
          </div>
          {((source.isLocal && micMuted) || (!source.isLocal && source.muted)) && (
            <MicOff className="w-3 h-3 text-[#FB7185] shrink-0" />
          )}
        </div>
        {source.isLocal && source.kind === 'camera' && !isPip && (
          <div className="mt-1">
            <AudioMeterBar getLevelDb={getLocalAudioDb} muted={micMuted} compact />
          </div>
        )}
      </div>
    </div>
  );
};

export const ProgramStageCanvas: React.FC<ProgramStageCanvasProps> = ({
  localRole,
  roomTitle,
  activeScene,
  transitionMode,
  allSources,
  localSources,
  hostProgramReturnStream,
  hostDisplayName,
  activeLowerThird,
  pinnedChatMessage,
  tickerEnabled,
  tickerText,
  showBugEnabled,
  isRecording,
  isLiveRtmp,
  getLocalAudioDb,
  micMuted,
  onToggleCamera,
  onAddScreenShare,
  onOpenSources,
}) => {
  const guestReturnVideoRef = useRef<HTMLVideoElement | null>(null);
  const [countdownLeft, setCountdownLeft] = useState(activeScene.countdownSec || 300);
  const [fadeKey, setFadeKey] = useState(activeScene.id);
  const [slateImgError, setSlateImgError] = useState(false);

  useEffect(() => {
    setSlateImgError(false);
  }, [activeScene.slateBackgroundImageUrl, activeScene.id]);

  // Sync countdown timer when Starting Soon slate activates
  useEffect(() => {
    setFadeKey(activeScene.id);
    if (activeScene.isSlate && activeScene.slateKind === 'starting-soon') {
      setCountdownLeft(activeScene.countdownSec || 300);
      const timer = setInterval(() => {
        setCountdownLeft((c) => Math.max(0, c - 1));
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [activeScene.id, activeScene.isSlate, activeScene.slateKind, activeScene.countdownSec]);

  // Attach Host Program Return Feed stream for Guest view (unmuted so Guest hears Mix-Minus audio!)
  useEffect(() => {
    if (localRole !== 'guest') return;
    const el = guestReturnVideoRef.current;
    if (!el) return;
    if (hostProgramReturnStream) {
      el.srcObject = hostProgramReturnStream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [localRole, hostProgramReturnStream]);

  const pinnedSources = useMemo(() => {
    if (activeScene.isSlate) return [];
    const list = activeScene.pinnedSourceIds
      .map((id) => allSources.find((s) => s.sourceId === id))
      .filter((s): s is MediaSourceItem => Boolean(s));
    return list.length > 0 ? list : allSources.slice(0, 8);
  }, [activeScene, allSources]);

  const computedSlots = useMemo(() => {
    if (activeScene.isSlate) return [];
    return computeSceneGeometry(pinnedSources, activeScene.layoutId, activeScene.pipCorner);
  }, [activeScene, pinnedSources]);

  const formatMmSs = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // --- GUEST MODE: Single Host Program Return Feed + Compact Local Sources Strip ---
  if (localRole === 'guest') {
    const hasReturnVideo = Boolean(
      hostProgramReturnStream && hostProgramReturnStream.getVideoTracks().length > 0
    );

    return (
      <div className="flex-1 flex flex-col gap-3 min-h-0">
        {/* Live Program Return Monitor (1 single decoded stream = ultra-low Guest CPU/GPU!) */}
        <div className="flex-1 min-h-0 flex items-center justify-center">
          <div className="relative w-full max-w-[1160px] aspect-video max-h-full rounded-lg overflow-hidden border border-slate-300 dark:border-[#262B34] bg-[#0B0D11]">
            <video
              ref={guestReturnVideoRef}
              autoPlay
              playsInline
              muted={false}
              className={`w-full h-full object-contain ${hasReturnVideo ? 'opacity-100' : 'opacity-0'}`}
            />

            {!hasReturnVideo && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-[#101319] text-[#F2F4F8]">
                <Tv className="w-8 h-8 text-[#8B95A5] mb-3" />
                <p className="text-sm font-medium">Waiting for Host Program Return Feed</p>
                <p className="text-xs text-[#8B95A5] mt-1 max-w-md">
                  You will see the live switched show, overlays, and Owner-Paired PiPs here while
                  decoding only 1 lightweight stream. Your local 1080p HD + 48kHz WAV records independently.
                </p>
              </div>
            )}

            <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-black/75 border border-white/10 font-mono text-[11px] text-white/90 flex items-center gap-2">
              <Radio className="w-3 h-3 text-emerald-400" />
              <span>PROGRAM RETURN</span>
              {hostDisplayName && (
                <>
                  <span className="text-white/40">·</span>
                  <span className="text-white/75">Directed by {hostDisplayName}</span>
                </>
              )}
              <span className="text-white/40">·</span>
              <span className="text-emerald-300">Mix-Minus Audio</span>
            </div>
          </div>
        </div>

        {/* Compact Bottom Strip: My Local Sources */}
        <div className="shrink-0">
          <div className="text-[11px] font-mono uppercase text-slate-500 dark:text-[#8B95A5] mb-1.5 flex items-center justify-between">
            <span>My Local Sources ({localSources.length} active · Full HD ISO Local)</span>
            <span>Preview bandwidth capped · Full 48kHz WAV local</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 h-28">
            {localSources.map((src) => (
              <StageSlotVideo
                key={src.sourceId}
                source={src}
                fit={src.kind !== 'camera' ? 'contain' : 'cover'}
                isPip={false}
                getLocalAudioDb={getLocalAudioDb}
                micMuted={micMuted}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // --- HOST MODE: Interactive 16:9 Program Stage ---
  return (
    <div className="flex-1 min-h-0 flex items-center justify-center">
      <div
        key={transitionMode === 'fade' ? fadeKey : 'cut-stage'}
        className={`relative w-full max-w-[1220px] aspect-video max-h-full rounded-lg overflow-hidden border bg-[#0B0D11] ${
          isRecording || isLiveRtmp
            ? 'border-[#E11D48]/70'
            : 'border-slate-300 dark:border-[#262B34]'
        } ${transitionMode === 'fade' ? 'transition-opacity duration-300' : ''}`}
      >
        {activeScene.isSlate ? (
          /* Customizable Branded Waiting / Intermission Slate Surface */
          <div
            className="absolute inset-0 flex flex-col justify-between p-10 text-[#F2F4F8]"
            style={{ backgroundColor: activeScene.slateBackgroundColor || '#0F131A' }}
          >
            {activeScene.slateBackgroundImageUrl && !slateImgError ? (
              <>
                <img
                  src={activeScene.slateBackgroundImageUrl}
                  alt={activeScene.slateTitle || activeScene.name}
                  referrerPolicy="no-referrer"
                  onError={() => setSlateImgError(true)}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-br from-black/80 via-black/50 to-black/75 pointer-events-none"
                  aria-hidden="true"
                />
              </>
            ) : (
              <div
                className="absolute inset-0 bg-gradient-to-br from-white/[0.03] via-transparent to-black/35 pointer-events-none"
                aria-hidden="true"
              />
            )}

            <div className="relative z-10 flex items-center justify-between">
              <div className="font-mono text-xs uppercase tracking-[0.2em] text-[#FB7185]">
                {activeScene.slateKind === 'starting-soon'
                  ? 'LIVE BROADCAST STARTING SOON'
                  : activeScene.slateKind === 'brb'
                    ? 'STUDIO INTERMISSION'
                    : 'BROADCAST CONCLUDED'}
              </div>
              <div className="font-mono text-xs text-white/75">{roomTitle}</div>
            </div>

            <div className="relative z-10 space-y-3 max-w-2xl">
              <h2 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight text-white">
                {activeScene.slateTitle || activeScene.name}
              </h2>
              <p className="text-base sm:text-lg text-white/80">
                {activeScene.slateSubtitle || 'Fieldcast Studio Live'}
              </p>
              {activeScene.slateKind === 'starting-soon' && (
                <div className="pt-4 font-mono text-5xl sm:text-6xl font-semibold tabular-nums text-white">
                  {formatMmSs(countdownLeft)}
                </div>
              )}
            </div>

            <div className="relative z-10 flex items-center justify-between text-xs font-mono text-white/60 border-t border-white/15 pt-4">
              <span>FIELDCAST STUDIO</span>
              <span>LOCAL HD & 48kHz MASTER</span>
            </div>
          </div>
        ) : computedSlots.length === 0 ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-[#8B95A5]">
            <Camera className="w-8 h-8 mb-3 opacity-60" />
            <p className="text-sm font-semibold text-[#F2F4F8]">
              Nothing on stage in {activeScene.name} yet
            </p>
            <p className="text-xs mt-1 max-w-sm">
              Add your camera, share your screen, or bring in videos, slides, and agendas from Sources.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {onToggleCamera && (
                <button
                  type="button"
                  onClick={onToggleCamera}
                  className="px-3.5 py-2 text-xs font-medium rounded-md bg-white text-[#0E1013] hover:opacity-90 whitespace-nowrap cursor-pointer"
                >
                  Toggle Camera
                </button>
              )}
              {onAddScreenShare && (
                <button
                  type="button"
                  onClick={onAddScreenShare}
                  className="px-3.5 py-2 text-xs font-medium rounded-md border border-white/20 text-white hover:bg-white/10 whitespace-nowrap cursor-pointer"
                >
                  Share Screen
                </button>
              )}
              {onOpenSources && (
                <button
                  type="button"
                  onClick={onOpenSources}
                  className="px-3.5 py-2 text-xs font-medium rounded-md border border-white/20 text-white hover:bg-white/10 whitespace-nowrap cursor-pointer"
                >
                  Open Sources
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Computed Multi-Layer Camera + Screen Slots */
          computedSlots.map((slot) => {
            const source = pinnedSources.find((s) => s.sourceId === slot.sourceId);
            if (!source) return null;
            return (
              <div
                key={slot.sourceId}
                style={{
                  position: 'absolute',
                  left: `${slot.x * 100}%`,
                  top: `${slot.y * 100}%`,
                  width: `${slot.w * 100}%`,
                  height: `${slot.h * 100}%`,
                  zIndex: slot.zIndex,
                }}
                className="transition-all duration-200 ease-out"
              >
                <StageSlotVideo
                  source={source}
                  fit={slot.fit}
                  isPip={slot.isPip}
                  pairedOwnerName={slot.pairedOwnerName}
                  getLocalAudioDb={getLocalAudioDb}
                  micMuted={micMuted}
                />
              </div>
            );
          })
        )}

        {/* Corner Broadcast Bug Overlay */}
        {showBugEnabled && (
          <div className="absolute top-3 right-3 z-20 px-2.5 py-1 rounded bg-black/75 border border-white/15 font-mono text-[10px] tracking-wider text-white flex items-center gap-2 pointer-events-none">
            <span className="font-semibold">FIELDCAST</span>
            {(isLiveRtmp || isRecording) && (
              <>
                <span className="text-white/40">·</span>
                <span className="text-[#FB7185] font-semibold">
                  {isLiveRtmp ? 'LIVE' : 'REC'}
                </span>
              </>
            )}
          </div>
        )}

        {/* Active Lower-Third Name Banner */}
        {activeLowerThird && (
          <div
            className="absolute left-5 z-20 max-w-md pointer-events-none"
            style={{ bottom: tickerEnabled ? '46px' : '18px' }}
          >
            <div className="flex items-stretch rounded-md overflow-hidden bg-[#0E1117]/92 border border-white/15 shadow-xl backdrop-blur-sm">
              <div
                className={`w-1.5 shrink-0 ${
                  activeLowerThird.accent === 'crimson'
                    ? 'bg-[#E11D48]'
                    : activeLowerThird.accent === 'emerald'
                      ? 'bg-[#16A34A]'
                      : 'bg-slate-400'
                }`}
              />
              <div className="px-3.5 py-2">
                <div className="font-display text-sm font-semibold text-white leading-tight">
                  {activeLowerThird.name}
                </div>
                {activeLowerThird.title && (
                  <div className="text-xs text-[#CBD5E1] mt-0.5">{activeLowerThird.title}</div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Pinned Viewer Chat Spotlight Card */}
        {pinnedChatMessage && (
          <div
            className={`absolute z-20 max-w-lg pointer-events-none ${
              activeLowerThird ? 'right-5' : 'left-5'
            }`}
            style={{ bottom: tickerEnabled ? '46px' : '18px' }}
          >
            <div className="flex items-stretch rounded-md overflow-hidden bg-[#0B0D11]/94 border border-white/15 shadow-2xl backdrop-blur-sm">
              <div
                className={`w-1.5 shrink-0 ${
                  pinnedChatMessage.platform === 'twitch' ? 'bg-[#9146FF]' : 'bg-[#E11D48]'
                }`}
              />
              <div className="px-3.5 py-2.5 min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] leading-tight">
                  <span
                    className={`font-mono font-semibold uppercase tracking-wider ${
                      pinnedChatMessage.platform === 'twitch' ? 'text-[#C084FC]' : 'text-[#FB7185]'
                    }`}
                  >
                    {pinnedChatMessage.platform === 'twitch' ? 'TWITCH' : 'YOUTUBE'}
                  </span>
                  <span className="text-white/35" aria-hidden="true">·</span>
                  <span className="font-display font-semibold text-white truncate">
                    {pinnedChatMessage.authorName}
                  </span>
                  {pinnedChatMessage.roleBadge && (
                    <>
                      <span className="text-white/35" aria-hidden="true">·</span>
                      <span className="font-mono text-[10px] text-[#94A3B8]">
                        {pinnedChatMessage.roleBadge}
                      </span>
                    </>
                  )}
                </div>
                <p className="text-sm text-[#E2E8F0] mt-1 leading-snug break-words line-clamp-3">
                  {pinnedChatMessage.text}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Scrolling Broadcast Ticker */}
        {tickerEnabled && tickerText.trim() && (
          <div className="absolute bottom-0 inset-x-0 z-20 h-8 bg-[#0B0E14]/92 border-t border-white/15 flex items-center overflow-hidden pointer-events-none">
            <div className="px-3 h-full bg-[#E11D48] text-white font-mono text-[10px] font-semibold tracking-wider flex items-center shrink-0">
              LIVE
            </div>
            <div className="px-4 text-xs text-[#E2E8F0] whitespace-nowrap truncate">
              {tickerText}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
