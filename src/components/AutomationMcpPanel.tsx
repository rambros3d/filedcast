import React, { useState } from 'react';
import {
  Terminal,
  Copy,
  Check,
  RefreshCw,
  Eye,
  EyeOff,
  ShieldAlert,
  PauseCircle,
  PlayCircle,
  Trash2,
} from 'lucide-react';
import type { DirectorPermissionScope } from '../core/types';
import { useGovernanceStore } from '../stores/useGovernanceStore';

const SCOPE_LABELS: Array<{
  scope: DirectorPermissionScope;
  title: string;
  desc: string;
  caution?: boolean;
}> = [
  {
    scope: 'production',
    title: 'Scenes, Overlays & Effects',
    desc: 'Switch scenes, edit layouts, lower-thirds, ticker, and video/audio effects.',
  },
  {
    scope: 'people',
    title: 'People & Waiting Room',
    desc: 'Mute guests, blank video, adjust stream gain, and admit or decline knocks.',
  },
  {
    scope: 'interaction',
    title: 'Markers, Pads & Live Chat',
    desc: 'Drop markers, trigger soundboard pads, chat, and spotlight Twitch/YouTube viewers.',
  },
  {
    scope: 'lifecycle',
    title: 'Recording, RTMP & Kick Peers',
    desc: 'Start/stop recording, go live on RTMP, and disconnect peers.',
    caution: true,
  },
];

export const AutomationMcpPanel: React.FC = () => {
  const mcpEnabled = useGovernanceStore((s) => s.mcpEnabled);
  const mcpToken = useGovernanceStore((s) => s.mcpToken);
  const mcpEndpointUrl = useGovernanceStore((s) => s.mcpEndpointUrl);
  const mcpBridgeConnected = useGovernanceStore((s) => s.mcpBridgeConnected);
  const mcpError = useGovernanceStore((s) => s.mcpError);
  const remoteControlPaused = useGovernanceStore((s) => s.remoteControlPaused);
  const mcpPermissions = useGovernanceStore((s) => s.mcpPermissions);
  const managerPermissions = useGovernanceStore((s) => s.managerPermissions);
  const managerPeerIds = useGovernanceStore((s) => s.managerPeerIds);
  const activityLog = useGovernanceStore((s) => s.activityLog);

  const setMcpEnabled = useGovernanceStore((s) => s.setMcpEnabled);
  const rotateMcpToken = useGovernanceStore((s) => s.rotateMcpToken);
  const setRemoteControlPaused = useGovernanceStore((s) => s.setRemoteControlPaused);
  const setMcpPermission = useGovernanceStore((s) => s.setMcpPermission);
  const setManagerPermission = useGovernanceStore((s) => s.setManagerPermission);
  const clearActivityLog = useGovernanceStore((s) => s.clearActivityLog);

  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    });
  };

  const claudeDesktopConfig = JSON.stringify(
    {
      mcpServers: {
        fieldcast: {
          command: 'node',
          args: ['scripts/fieldcast-mcp-stdio.mjs'],
          env: {
            FIELDCAST_MCP_URL: mcpEndpointUrl,
            FIELDCAST_MCP_TOKEN: mcpToken,
          },
        },
      },
    },
    null,
    2
  );

  const cursorHttpConfig = JSON.stringify(
    {
      mcpServers: {
        fieldcast: {
          url: mcpEndpointUrl,
          headers: {
            Authorization: `Bearer ${mcpToken}`,
          },
        },
      },
    },
    null,
    2
  );

  const maskedToken = `${mcpToken.slice(0, 8)}••••••••••••••••${mcpToken.slice(-4)}`;

  return (
    <div className="space-y-5">
      {/* Section 1: Local Streamable HTTP MCP Server */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#F2F4F8] flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-[#E11D48]" />
              Local MCP Server
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] mt-0.5">
              Loopback-only (`127.0.0.1`) Streamable HTTP + stdio bridge.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={mcpEnabled}
            onClick={() => setMcpEnabled(!mcpEnabled)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
              mcpEnabled ? 'bg-[#16A34A]' : 'bg-slate-300 dark:bg-[#2E3542]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                mcpEnabled ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Endpoint & Connection Status */}
        <div className="p-3 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#101318] space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
            <span className="text-slate-600 dark:text-[#CBD5E1] truncate">{mcpEndpointUrl}</span>
            <span
              className={`shrink-0 font-semibold ${
                !mcpEnabled
                  ? 'text-slate-400 dark:text-[#64748B]'
                  : mcpBridgeConnected
                    ? 'text-[#16A34A]'
                    : 'text-[#D97706]'
              }`}
            >
              {!mcpEnabled ? 'OFF' : mcpBridgeConnected ? 'READY' : 'OFFLINE'}
            </span>
          </div>

          {mcpError && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">{mcpError}</p>
          )}

          {/* Ephemeral Bearer Token */}
          <div className="pt-2 border-t border-slate-200/80 dark:border-[#262B34] space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#8B95A5]">
              <span>Session Bearer Token</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  title={showToken ? 'Hide token' : 'Reveal token'}
                  className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-[#1C2027] text-slate-500 dark:text-[#8B95A5] cursor-pointer"
                >
                  {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => copyText('token', mcpToken)}
                  title="Copy Bearer token"
                  className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-[#1C2027] text-slate-500 dark:text-[#8B95A5] cursor-pointer"
                >
                  {copiedKey === 'token' ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => rotateMcpToken()}
                  title="Rotate session token"
                  className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-[#1C2027] text-slate-500 dark:text-[#8B95A5] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="px-2 py-1.5 rounded bg-white dark:bg-[#0B0D11] border border-slate-200 dark:border-[#262B34] font-mono text-[11px] text-slate-700 dark:text-[#CBD5E1] truncate select-all">
              {showToken ? mcpToken : maskedToken}
            </div>
          </div>

          {/* 1-Click Client Config Snippets */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => copyText('claude', claudeDesktopConfig)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#2C3340] bg-white dark:bg-[#14171C] text-[11px] font-medium text-slate-700 dark:text-[#F2F4F8] hover:border-slate-400 whitespace-nowrap cursor-pointer"
            >
              {copiedKey === 'claude' ? (
                <Check className="w-3 h-3 text-[#16A34A]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>Claude Desktop JSON</span>
            </button>
            <button
              type="button"
              onClick={() => copyText('cursor', cursorHttpConfig)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#2C3340] bg-white dark:bg-[#14171C] text-[11px] font-medium text-slate-700 dark:text-[#F2F4F8] hover:border-slate-400 whitespace-nowrap cursor-pointer"
            >
              {copiedKey === 'cursor' ? (
                <Check className="w-3 h-3 text-[#16A34A]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>Cursor HTTP JSON</span>
            </button>
          </div>
        </div>
      </div>

      {/* Section 2: Global Emergency Pause Kill Switch */}
      <div className="pt-4 border-t border-slate-200 dark:border-[#262B34]">
        <button
          type="button"
          onClick={() => setRemoteControlPaused(!remoteControlPaused)}
          className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
            remoteControlPaused
              ? 'border-[#16A34A] bg-[#16A34A]/10 text-[#16A34A]'
              : 'border-[#E11D48]/60 bg-[#E11D48]/10 text-[#E11D48] hover:bg-[#E11D48]/15'
          }`}
        >
          {remoteControlPaused ? (
            <>
              <PlayCircle className="w-4 h-4" />
              <span>Resume Remote Control (MCP & Managers)</span>
            </>
          ) : (
            <>
              <PauseCircle className="w-4 h-4" />
              <span>Pause All Remote Control</span>
            </>
          )}
        </button>
      </div>

      {/* Section 3: Independent Scope Permission Matrices */}
      <div className="pt-4 border-t border-slate-200 dark:border-[#262B34] space-y-3">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-[#8B95A5]">
          <span>Permission Scopes</span>
          <span className="font-mono font-normal">
            {(() => {
              const count = Object.values(managerPeerIds).filter(Boolean).length;
              return `${count} active manager${count === 1 ? '' : 's'}`;
            })()}
          </span>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-[#262B34] overflow-hidden">
          <div className="grid grid-cols-[1fr_54px_62px] items-center px-3 py-2 bg-slate-50 dark:bg-[#101318] border-b border-slate-200 dark:border-[#262B34] text-[10px] font-mono uppercase text-slate-500 dark:text-[#8B95A5]">
            <span>Studio Capability</span>
            <span className="text-center">MCP</span>
            <span className="text-center">Mgrs</span>
          </div>
          <div className="divide-y divide-slate-200/80 dark:divide-[#262B34]">
            {SCOPE_LABELS.map((item) => (
              <div
                key={item.scope}
                className="grid grid-cols-[1fr_54px_62px] items-center px-3 py-2.5 gap-2 bg-white dark:bg-[#14171C]"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8] flex items-center gap-1">
                    <span className="truncate">{item.title}</span>
                    {item.caution && (
                      <ShieldAlert className="w-3 h-3 text-amber-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-[#8B95A5] leading-snug mt-0.5">
                    {item.desc}
                  </p>
                </div>
                <div className="flex justify-center">
                  <input
                    type="checkbox"
                    aria-label={`Allow MCP agents: ${item.title}`}
                    checked={mcpPermissions[item.scope]}
                    onChange={(e) => setMcpPermission(item.scope, e.target.checked)}
                    className="w-4 h-4 accent-[#E11D48] cursor-pointer"
                  />
                </div>
                <div className="flex justify-center">
                  <input
                    type="checkbox"
                    aria-label={`Allow Remote Managers: ${item.title}`}
                    checked={managerPermissions[item.scope]}
                    onChange={(e) => setManagerPermission(item.scope, e.target.checked)}
                    className="w-4 h-4 accent-[#E11D48] cursor-pointer"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Section 4: Live Director Activity Log */}
      <div className="pt-4 border-t border-slate-200 dark:border-[#262B34] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-[#F2F4F8]">
            Director Activity Log
          </span>
          {activityLog.length > 0 && (
            <button
              type="button"
              onClick={clearActivityLog}
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-[#E11D48] cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {activityLog.length === 0 ? (
          <div className="py-5 px-3 text-center rounded-lg border border-dashed border-slate-200 dark:border-[#262B34] text-xs text-slate-500 dark:text-[#8B95A5]">
            Remote Manager and MCP tool calls will appear here in real time.
          </div>
        ) : (
          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-[#262B34] border border-slate-200 dark:border-[#262B34] rounded-lg bg-slate-50/50 dark:bg-[#101318]">
            {activityLog.map((entry) => (
              <div key={entry.id} className="px-3 py-2 space-y-0.5">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                  <span className="text-slate-600 dark:text-[#CBD5E1] truncate">
                    {entry.actorType.toUpperCase()} · {entry.actorName}
                  </span>
                  <span className={entry.status === 'ok' ? 'text-[#16A34A]' : 'text-[#E11D48]'}>
                    {entry.status === 'ok' ? 'OK' : 'DENIED'} ·{' '}
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-[11px] text-slate-700 dark:text-[#CBD5E1] leading-snug">
                  {entry.summary}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
