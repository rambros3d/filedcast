import React, { useMemo, useState } from 'react';
import { Send, Tv, Radio, X, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import type {
  ChatMessage,
  StreamChatConnectionState,
  StreamChatMessage,
  StreamChatPlatform,
} from '../core/types';
import { useStreamChatStore } from '../stores/useStreamChatStore';

type ChatFilter = 'all' | 'studio' | 'twitch' | 'youtube';

interface UnifiedLiveChatPanelProps {
  studioMessages: ChatMessage[];
  onSendStudioChat: (text: string) => void;
  canManageStreamChat: boolean;
  canPinOnAir: boolean;
  isManagerMode?: boolean;
  remoteStreamChat?: {
    twitchChannel: string;
    twitchState: StreamChatConnectionState;
    youtubeTarget: string;
    youtubeState: StreamChatConnectionState;
    chatSceneSourceEnabled: boolean;
    pinnedMessage: StreamChatMessage | null;
    recentMessages: StreamChatMessage[];
  };
  onConnectStreamChat: (platform: StreamChatPlatform, target: string) => void;
  onDisconnectStreamChat: (platform: StreamChatPlatform) => void;
  onPinChatMessage: (message: StreamChatMessage | null) => void;
  onToggleChatSceneSource: (enabled: boolean) => void;
}

type TimelineItem =
  | { kind: 'studio'; id: string; timestamp: number; msg: ChatMessage }
  | { kind: 'stream'; id: string; timestamp: number; msg: StreamChatMessage };

export const UnifiedLiveChatPanel: React.FC<UnifiedLiveChatPanelProps> = ({
  studioMessages,
  onSendStudioChat,
  canManageStreamChat,
  canPinOnAir,
  isManagerMode = false,
  remoteStreamChat,
  onConnectStreamChat,
  onDisconnectStreamChat,
  onPinChatMessage,
  onToggleChatSceneSource,
}) => {
  const localTwitchChannel = useStreamChatStore((s) => s.twitchChannel);
  const localTwitchState = useStreamChatStore((s) => s.twitchState);
  const localTwitchError = useStreamChatStore((s) => s.twitchError);
  const localYoutubeTarget = useStreamChatStore((s) => s.youtubeTarget);
  const localYoutubeState = useStreamChatStore((s) => s.youtubeState);
  const localYoutubeError = useStreamChatStore((s) => s.youtubeError);
  const localMessages = useStreamChatStore((s) => s.messages);
  const localPinned = useStreamChatStore((s) => s.pinnedMessage);
  const localSceneEnabled = useStreamChatStore((s) => s.chatSceneSourceEnabled);

  const twitchChannel = isManagerMode ? (remoteStreamChat?.twitchChannel || '') : localTwitchChannel;
  const twitchState = isManagerMode ? (remoteStreamChat?.twitchState || 'disconnected') : localTwitchState;
  const youtubeTarget = isManagerMode ? (remoteStreamChat?.youtubeTarget || '') : localYoutubeTarget;
  const youtubeState = isManagerMode ? (remoteStreamChat?.youtubeState || 'disconnected') : localYoutubeState;
  const streamMessages = isManagerMode ? (remoteStreamChat?.recentMessages || []) : localMessages;
  const pinnedMessage = isManagerMode ? (remoteStreamChat?.pinnedMessage || null) : localPinned;
  const chatSceneSourceEnabled = isManagerMode
    ? Boolean(remoteStreamChat?.chatSceneSourceEnabled)
    : localSceneEnabled;

  const [filter, setFilter] = useState<ChatFilter>('all');
  const [sourcesOpen, setSourcesOpen] = useState(
    twitchState === 'disconnected' && youtubeState === 'disconnected'
  );
  const [twitchInput, setTwitchInput] = useState(twitchChannel);
  const [youtubeInput, setYoutubeInput] = useState(youtubeTarget);
  const [chatInput, setChatInput] = useState('');

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];
    if (filter === 'all' || filter === 'studio') {
      for (const m of studioMessages) {
        items.push({ kind: 'studio', id: `st-${m.id}`, timestamp: m.timestamp, msg: m });
      }
    }
    if (filter === 'all' || filter === 'twitch' || filter === 'youtube') {
      for (const m of streamMessages) {
        if (filter === 'twitch' && m.platform !== 'twitch') continue;
        if (filter === 'youtube' && m.platform !== 'youtube') continue;
        items.push({ kind: 'stream', id: `sc-${m.id}`, timestamp: m.timestamp, msg: m });
      }
    }
    return items.sort((a, b) => a.timestamp - b.timestamp).slice(-120);
  }, [studioMessages, streamMessages, filter]);

  const handleStudioSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendStudioChat(chatInput.trim());
    setChatInput('');
  };

  const handleConnectTwitch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!twitchInput.trim()) return;
    onConnectStreamChat('twitch', twitchInput.trim());
  };

  const handleConnectYoutube = (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeInput.trim()) return;
    onConnectStreamChat('youtube', youtubeInput.trim());
  };

  const connectedSummary = [
    twitchState === 'connected' ? `Twitch #${twitchChannel}` : null,
    youtubeState === 'connected' ? 'YouTube Live' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="flex flex-col h-full min-h-[280px] gap-2.5">
      {/* Collapsible Stream Chat Sources Configurator */}
      {canManageStreamChat && (
        <div className="rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#101318] overflow-hidden shrink-0">
          <button
            type="button"
            onClick={() => setSourcesOpen((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-800 dark:text-[#F2F4F8] flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[#E11D48] shrink-0" />
                <span>Stream Chat Sources</span>
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-[#8B95A5] truncate mt-0.5">
                {connectedSummary || 'Connect Twitch or YouTube Live chat'}
              </div>
            </div>
            {sourcesOpen ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
          </button>

          {sourcesOpen && (
            <div className="px-3 pb-3 pt-1 border-t border-slate-200/80 dark:border-[#262B34] space-y-2.5">
              {/* Twitch Row */}
              <form onSubmit={handleConnectTwitch} className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-violet-600 dark:text-[#C084FC] font-semibold">TWITCH IRC</span>
                  <span className="text-slate-500 dark:text-[#8B95A5] uppercase">{twitchState}</span>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={twitchInput}
                    onChange={(e) => setTwitchInput(e.target.value)}
                    placeholder="Channel name (e.g. twitch)"
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#0B0D11] text-slate-900 dark:text-[#F2F4F8]"
                  />
                  {twitchState === 'connected' || twitchState === 'connecting' ? (
                    <button
                      type="button"
                      onClick={() => onDisconnectStreamChat('twitch')}
                      className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#2C3340] text-xs font-medium text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48] whitespace-nowrap cursor-pointer"
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-medium hover:opacity-90 whitespace-nowrap cursor-pointer"
                    >
                      Connect
                    </button>
                  )}
                </div>
                {!isManagerMode && localTwitchError && (
                  <p className="text-[10px] text-amber-700 dark:text-amber-300">{localTwitchError}</p>
                )}
              </form>

              {/* YouTube Row */}
              <form onSubmit={handleConnectYoutube} className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-[#E11D48] dark:text-[#FB7185] font-semibold">YOUTUBE LIVE</span>
                  <span className="text-slate-500 dark:text-[#8B95A5] uppercase">{youtubeState}</span>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={youtubeInput}
                    onChange={(e) => setYoutubeInput(e.target.value)}
                    placeholder="Live URL or 11-char video ID"
                    className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#0B0D11] text-slate-900 dark:text-[#F2F4F8]"
                  />
                  {youtubeState === 'connected' || youtubeState === 'connecting' ? (
                    <button
                      type="button"
                      onClick={() => onDisconnectStreamChat('youtube')}
                      className="px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#2C3340] text-xs font-medium text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48] whitespace-nowrap cursor-pointer"
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-medium hover:opacity-90 whitespace-nowrap cursor-pointer"
                    >
                      Connect
                    </button>
                  )}
                </div>
                {!isManagerMode && localYoutubeError && (
                  <p className="text-[10px] text-amber-700 dark:text-amber-300 leading-snug">
                    {localYoutubeError}
                  </p>
                )}
              </form>

              {/* Live Chat Box Scene Source Toggle */}
              <div className="pt-2 border-t border-slate-200/80 dark:border-[#262B34] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-800 dark:text-[#F2F4F8] flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-violet-400" />
                    <span>Live Chat Box Scene Source</span>
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-[#8B95A5]">
                    Exposes live chat as a pin-able tile in Scene Bar.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={chatSceneSourceEnabled}
                  onClick={() => onToggleChatSceneSource(!chatSceneSourceEnabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    chatSceneSourceEnabled ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-[#2E3542]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                      chatSceneSourceEnabled ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active On-Air Spotlight Bar */}
      {pinnedMessage && (
        <div className="px-3 py-2 rounded-md border border-[#E11D48]/60 bg-[#E11D48]/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase text-[#E11D48] font-semibold">
              ON AIR · {pinnedMessage.platform.toUpperCase()} · {pinnedMessage.authorName}
            </div>
            <p className="text-xs text-slate-900 dark:text-[#F2F4F8] truncate mt-0.5">
              {pinnedMessage.text}
            </p>
          </div>
          {canPinOnAir && (
            <button
              type="button"
              onClick={() => onPinChatMessage(null)}
              title="Clear viewer message from stage"
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#E11D48] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Hide</span>
            </button>
          )}
        </div>
      )}

      {/* Source Filter Strip */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0E1013] border border-slate-200 dark:border-[#262B34] shrink-0">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'studio', label: 'Studio' },
            { id: 'twitch', label: 'Twitch' },
            { id: 'youtube', label: 'YouTube' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
              filter === tab.id
                ? 'bg-white dark:bg-[#242A34] text-slate-900 dark:text-[#F2F4F8]'
                : 'text-slate-500 dark:text-[#8B95A5]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Unified Chat Feed */}
      <div className="flex-1 space-y-2.5 overflow-y-auto pr-1 min-h-0">
        {timeline.length === 0 ? (
          <div className="py-7 px-4 text-center rounded-lg border border-dashed border-slate-200 dark:border-[#262B34]">
            <p className="text-xs font-medium text-slate-800 dark:text-[#F2F4F8]">
              {filter === 'studio'
                ? 'No P2P studio messages yet'
                : filter === 'twitch' || filter === 'youtube'
                  ? `No ${filter === 'twitch' ? 'Twitch' : 'YouTube'} viewer messages yet`
                  : 'Unified Studio & Live Stream Chat'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-1">
              Studio notes travel over encrypted P2P channels. Connect Twitch or YouTube above to
              spotlight viewer questions on air.
            </p>
          </div>
        ) : (
          timeline.map((item) => {
            if (item.kind === 'studio') {
              const msg = item.msg;
              return (
                <div key={item.id} className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#8B95A5]">
                    <span className="font-medium text-slate-800 dark:text-[#F2F4F8] truncate">
                      {msg.senderName} · {msg.role === 'host' ? 'Host' : 'Studio'}
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-[#191D24] px-3 py-2 rounded-md border border-slate-200/70 dark:border-[#262B34] break-words">
                    {msg.text}
                  </p>
                </div>
              );
            }

            const msg = item.msg;
            const isOnAir = pinnedMessage?.id === msg.id;
            return (
              <div
                key={item.id}
                className={`p-2.5 rounded-md border transition-colors ${
                  isOnAir
                    ? 'border-[#E11D48] bg-[#E11D48]/10'
                    : 'border-slate-200/80 dark:border-[#262B34] bg-white dark:bg-[#151921]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`font-mono text-[10px] font-semibold uppercase shrink-0 ${
                        msg.platform === 'twitch'
                          ? 'text-violet-600 dark:text-[#C084FC]'
                          : 'text-[#E11D48] dark:text-[#FB7185]'
                      }`}
                    >
                      {msg.platform === 'twitch' ? 'TWITCH' : 'YT'}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                      {msg.authorName}
                    </span>
                    {msg.roleBadge && (
                      <span className="font-mono text-[10px] text-slate-500 dark:text-[#8B95A5] shrink-0">
                        ({msg.roleBadge})
                      </span>
                    )}
                  </div>
                  {canPinOnAir && (
                    <button
                      type="button"
                      onClick={() => onPinChatMessage(isOnAir ? null : msg)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        isOnAir
                          ? 'bg-[#E11D48] text-white'
                          : 'border border-slate-300 dark:border-[#2C3340] text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48]'
                      }`}
                    >
                      <Tv className="w-2.5 h-2.5" />
                      <span>{isOnAir ? 'On Air' : 'Show'}</span>
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-700 dark:text-[#E2E8F0] mt-1 leading-snug break-words">
                  {msg.text}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Studio P2P Chat Input */}
      <form
        onSubmit={handleStudioSend}
        className="flex gap-2 pt-2 border-t border-slate-100 dark:border-[#262B34] shrink-0"
      >
        <input
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          placeholder="Send private P2P studio note..."
          className="flex-1 min-w-0 px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8]"
        />
        <button
          type="submit"
          aria-label="Send message"
          className="px-3 py-2 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 shrink-0 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};
