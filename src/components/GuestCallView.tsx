import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  MessageSquare,
  Sparkles,
  PhoneOff,
  Send,
  Tv,
  Radio,
  DoorOpen,
  HardDrive,
  X,
} from 'lucide-react';
import { formatBytes, formatTimecodeUs } from '../core/timebase';
import type {
  ChatMessage,
  LanAnnouncement,
  MediaSourceItem,
  PeerNode,
  RecordingState,
} from '../core/types';
import { AudioMeterBar } from './AudioMeterBar';
import { EffectsPanel } from './EffectsPanel';
import { VideoTile } from './VideoTile';

type GuestDrawerTab = 'chat' | 'effects' | null;

interface GuestCallViewProps {
  roomTitle: string;
  roomCode: string;
  localSources: MediaSourceItem[];
  peers: PeerNode[];
  lanPeers: LanAnnouncement[];
  micMuted: boolean;
  cameraOff: boolean;
  recordingState: RecordingState;
  countdownSeconds: number;
  elapsedUs: number;
  localChunksSaved: number;
  localBytesSaved: number;
  chatMessages: ChatMessage[];
  getLocalAudioDb: () => number;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onAddScreenShare: () => void;
  onRemoveLocalSource: (sourceId: string) => void;
  onSendChat: (text: string) => void;
  onJoinLanPeer: (peer: LanAnnouncement) => Promise<void>;
  onOpenJoinModal: () => void;
  onLeaveCall: () => void;
}

export const GuestCallView: React.FC<GuestCallViewProps> = ({
  roomTitle,
  roomCode,
  localSources,
  peers,
  lanPeers,
  micMuted,
  cameraOff,
  recordingState,
  countdownSeconds,
  elapsedUs,
  localChunksSaved,
  localBytesSaved,
  chatMessages,
  getLocalAudioDb,
  onToggleMic,
  onToggleCamera,
  onAddScreenShare,
  onRemoveLocalSource,
  onSendChat,
  onJoinLanPeer,
  onOpenJoinModal,
  onLeaveCall,
}) => {
  const [drawerTab, setDrawerTab] = useState<GuestDrawerTab>(null);
  const [chatInput, setChatInput] = useState('');
  const programVideoRef = useRef<HTMLVideoElement | null>(null);

  const hostPeer = useMemo(
    () => peers.find((p) => p.role === 'host') || peers[0] || null,
    [peers]
  );
  const hostStream =
    hostPeer?.programReturnStream || hostPeer?.sources[0]?.stream || null;
  const hasReturnVideo = Boolean(hostStream && hostStream.getVideoTracks().length > 0);
  const localCameras = useMemo(
    () => localSources.filter((s) => s.kind === 'camera'),
    [localSources]
  );
  const activeScreenShare = useMemo(
    () => localSources.find((s) => s.kind === 'screen') || null,
    [localSources]
  );
  const nearbyHosts = useMemo(() => lanPeers.filter((p) => p.role === 'host'), [lanPeers]);

  useEffect(() => {
    const el = programVideoRef.current;
    if (!el) return;
    if (hostStream) {
      el.srcObject = hostStream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [hostStream]);

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat(chatInput.trim());
    setChatInput('');
  };

  const isRecording = recordingState === 'recording';
  const isCountdown = recordingState === 'countdown';

  return (
    <div className="flex flex-col h-[calc(100vh-52px)] md:h-screen overflow-hidden">
      {/* Compact Guest Call Sub-Header */}
      <div className="px-5 py-2.5 border-b border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 text-xs min-w-0">
          <span className="font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
            {hostPeer ? roomTitle || 'Live Studio Call' : 'Guest Call'}
          </span>
          <span className="text-slate-300 dark:text-[#394150]" aria-hidden="true">
            ·
          </span>
          <span className="font-mono text-slate-500 dark:text-[#8B95A5] whitespace-nowrap">
            {hostPeer
              ? `Directed by ${hostPeer.displayName} · ${
                  hostPeer.protocol === 'iroh-live' ? 'Iroh QUIC' : 'WebRTC'
                }`
              : `Room ${roomCode}`}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
          {isCountdown && (
            <span className="text-[#D97706] font-semibold">
              Recording in {countdownSeconds}s
            </span>
          )}
          {isRecording && (
            <span className="flex items-center gap-1.5 text-[#E11D48] font-semibold">
              <HardDrive className="w-3.5 h-3.5" />
              <span>REC {formatTimecodeUs(elapsedUs)}</span>
              <span className="text-slate-400 font-normal">
                · {localChunksSaved} ISO ({formatBytes(localBytesSaved)})
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Main Content: Program Return Stage + Optional Right Drawer */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 min-h-0 p-4 gap-3 overflow-y-auto">
          {!hostPeer ? (
            /* Not Yet Connected State */
            <div className="flex-1 flex items-center justify-center">
              <div className="w-full max-w-md p-6 rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] text-center space-y-4">
                <div className="w-11 h-11 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#1C2027] flex items-center justify-center mx-auto text-slate-500 dark:text-[#8B95A5]">
                  <Tv className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-[#F2F4F8]">
                    Not connected to a Host yet
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8B95A5] leading-relaxed">
                    Join a Host&apos;s room using their invite link, room code, or Iroh ticket to
                    receive the live Program Return feed and Mix-Minus audio here.
                  </p>
                </div>

                {nearbyHosts.length > 0 && (
                  <div className="text-left divide-y divide-slate-200 dark:divide-[#262B34] rounded-lg border border-slate-200 dark:border-[#262B34] overflow-hidden">
                    {nearbyHosts.slice(0, 3).map((h) => (
                      <button
                        key={h.peerId}
                        type="button"
                        onClick={() => void onJoinLanPeer(h)}
                        className="w-full px-3 py-2.5 bg-slate-50 dark:bg-[#111419] hover:bg-slate-100 dark:hover:bg-[#1C212A] flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                            {h.displayName} · {h.roomCode}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] truncate">
                            {h.roomTitle}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-[#16A34A] shrink-0">Join</span>
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={onOpenJoinModal}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors cursor-pointer"
                >
                  <DoorOpen className="w-4 h-4" />
                  <span>Join a Room</span>
                </button>
              </div>
            </div>
          ) : (
            /* Live Host Program Return Monitor */
            <div className="flex-1 min-h-0 flex items-center justify-center">
              <div className="relative w-full max-w-[1160px] aspect-video max-h-full rounded-xl overflow-hidden border border-slate-300 dark:border-[#262B34] bg-[#0B0D11]">
                <video
                  ref={programVideoRef}
                  autoPlay
                  playsInline
                  muted={false}
                  className={`w-full h-full object-contain ${
                    hasReturnVideo ? 'opacity-100' : 'opacity-0'
                  }`}
                />

                {!hasReturnVideo && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-[#101319] text-[#F2F4F8]">
                    <Tv className="w-8 h-8 text-[#8B95A5] mb-3" />
                    <p className="text-sm font-medium">Connected to {hostPeer.displayName}</p>
                    <p className="text-xs text-[#8B95A5] mt-1 max-w-md">
                      Waiting for the Host&apos;s Program Return video feed. Mix-Minus audio is
                      active and your local 48kHz WAV ISO records independently.
                    </p>
                  </div>
                )}

                <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-black/75 border border-white/10 font-mono text-[11px] text-white/90 flex items-center gap-2 pointer-events-none">
                  <Radio className="w-3 h-3 text-[#16A34A]" />
                  <span>PROGRAM RETURN</span>
                  <span className="text-white/40">·</span>
                  <span className="text-emerald-300">Mix-Minus Audio</span>
                </div>
              </div>
            </div>
          )}

          {/* Compact Self-View / Local Sources Strip */}
          {localSources.length > 0 && (
            <div className="shrink-0">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-[#8B95A5] mb-1.5">
                <span>My Local Sources ({localSources.length} active)</span>
                <span>Full HD + 48kHz WAV recorded locally</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {localSources.map((src) => {
                  const isPrimaryCam = src.kind === 'camera' && src.sourceId === 'local-cam-1';
                  return (
                    <div key={src.sourceId} className="relative aspect-video">
                      <VideoTile
                        name={src.label}
                        roleLabel={src.kind === 'screen' ? 'Screen' : 'Camera'}
                        stream={src.stream}
                        isLocal={src.kind === 'camera'}
                        micMuted={micMuted}
                        cameraOff={isPrimaryCam && cameraOff}
                        getAudioLevelDb={src.kind === 'camera' ? getLocalAudioDb : undefined}
                      />
                      {isPrimaryCam && (
                        <button
                          type="button"
                          onClick={() =>
                            setDrawerTab((cur) => (cur === 'effects' ? null : 'effects'))
                          }
                          title="Adjust camera appearance and audio"
                          aria-label="Adjust camera appearance and audio"
                          className={`absolute bottom-2 right-2 z-[5] w-7 h-7 rounded-md border flex items-center justify-center transition-colors cursor-pointer ${
                            drawerTab === 'effects'
                              ? 'border-[#E11D48] bg-[#E11D48] text-white'
                              : 'border-white/20 bg-[#0E1013]/80 backdrop-blur-md text-white hover:bg-[#0E1013]/95'
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Right Drawer: Studio Chat / My Effects */}
        {drawerTab && (
          <>
            <button
              type="button"
              aria-label="Close side drawer backdrop"
              onClick={() => setDrawerTab(null)}
              className="lg:hidden absolute inset-0 z-10 bg-black/45 cursor-default"
            />
            <aside className="absolute inset-y-0 right-0 z-20 w-[min(340px,100%)] lg:static lg:z-auto lg:w-[340px] h-full min-h-0 overflow-hidden border-l border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] shadow-2xl lg:shadow-none flex flex-col shrink-0">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-[#262B34] flex items-center justify-between gap-2 shrink-0">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34]">
                  <button
                    type="button"
                    onClick={() => setDrawerTab('chat')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      drawerTab === 'chat'
                        ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                        : 'text-slate-500 dark:text-[#8B95A5]'
                    }`}
                  >
                    Chat ({chatMessages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerTab('effects')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      drawerTab === 'effects'
                        ? 'bg-white dark:bg-[#1E232B] text-slate-900 dark:text-[#F2F4F8]'
                        : 'text-slate-500 dark:text-[#8B95A5]'
                    }`}
                  >
                    Appearance
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerTab(null)}
                  aria-label="Close side drawer"
                  className="p-1.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {drawerTab === 'effects' ? (
                <div className="flex-1 min-h-0 overflow-y-auto p-4">
                  <EffectsPanel localCameras={localCameras} />
                </div>
              ) : (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
                    {chatMessages.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-[#8B95A5] text-center py-8">
                        No studio messages yet. Messages sent here stay strictly peer-to-peer.
                      </p>
                    ) : (
                      chatMessages.map((msg) => (
                        <div key={msg.id} className="space-y-0.5">
                          <div className="flex items-baseline justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-900 dark:text-[#F2F4F8]">
                              {msg.senderName}
                              <span className="font-normal text-slate-400 ml-1">
                                · {msg.role === 'host' ? 'Host' : 'Guest'}
                              </span>
                            </span>
                            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {new Date(msg.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-[#CBD5E1] leading-relaxed">
                            {msg.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={handleChatSubmit}
                    className="p-3 border-t border-slate-200 dark:border-[#262B34] flex items-center gap-2 shrink-0"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Message studio..."
                      className="flex-1 min-w-0 px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!chatInput.trim()}
                      aria-label="Send chat message"
                      className="px-3 py-2 rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white disabled:opacity-40 shrink-0 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              )}
            </aside>
          </>
        )}
      </div>

      {/* Clean Bottom Guest Media Control Dock */}
      <div className="px-5 py-3 border-t border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="w-36 hidden sm:block">
          <AudioMeterBar getLevelDb={getLocalAudioDb} muted={micMuted} compact />
        </div>

        <div className="flex flex-wrap items-center gap-2 mx-auto sm:mx-0">
          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              micMuted
                ? 'border-[#E11D48] bg-[#E11D48] text-white hover:bg-[#BE123C]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{micMuted ? 'Muted' : 'Mic'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleCamera}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              cameraOff
                ? 'border-[#E11D48] bg-[#E11D48] text-white hover:bg-[#BE123C]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            {cameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
            <span>{cameraOff ? 'Cam Off' : 'Camera'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              activeScreenShare
                ? onRemoveLocalSource(activeScreenShare.sourceId)
                : onAddScreenShare()
            }
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              activeScreenShare
                ? 'border-[#16A34A] bg-[#16A34A]/15 text-[#16A34A]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            <Monitor className="w-4 h-4" />
            <span>{activeScreenShare ? 'Stop Share' : 'Share Screen'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerTab((cur) => (cur === 'effects' ? null : 'effects'))}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              drawerTab === 'effects'
                ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Appearance</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerTab((cur) => (cur === 'chat' ? null : 'chat'))}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              drawerTab === 'chat'
                ? 'border-[#E11D48] bg-[#E11D48]/10 text-[#E11D48]'
                : 'border-slate-200 dark:border-[#2C3340] bg-slate-50 dark:bg-[#1C2027] text-slate-900 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#252B35]'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>Chat ({chatMessages.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onLeaveCall}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors whitespace-nowrap cursor-pointer"
        >
          <PhoneOff className="w-3.5 h-3.5" />
          <span>Leave</span>
        </button>
      </div>
    </div>
  );
};
