import React, { useEffect, useState } from 'react';
import {
  Home,
  Layers,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Radio,
  Settings,
  SlidersHorizontal,
  Sun,
  UserPlus,
  Users,
} from 'lucide-react';
import type { PeerRole, ThemeMode } from '../core/types';
import { getInitials } from '../stores/useAccountStore';

export type SidebarViewId =
  | 'home'
  | 'greenroom'
  | 'studio'
  | 'sources'
  | 'people'
  | 'call'
  | 'settings';

interface AppSidebarProps {
  activeView: SidebarViewId;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate: (view: SidebarViewId) => void;
  meetingName: string;
  role: PeerRole;
  canAccessStudio: boolean;
  peopleCount: number;
  knocksCount: number;
  activeSourcesCount: number;
  isLiveOrRecording: boolean;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  onOpenConnectModal: () => void;
  accountName: string;
  accountProfilePic: string | null;
  accountTagline: string;
  onOpenAccountSettings: () => void;
}

interface NavItemConfig {
  id: SidebarViewId;
  label: string;
  meta?: string;
  alert?: boolean;
  icon: React.ReactNode;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  activeView,
  collapsed,
  onToggleCollapse,
  onNavigate,
  meetingName,
  role,
  canAccessStudio,
  peopleCount,
  knocksCount,
  activeSourcesCount,
  isLiveOrRecording,
  themeMode,
  onCycleTheme,
  onOpenConnectModal,
  accountName,
  accountProfilePic,
  accountTagline,
  onOpenAccountSettings,
}) => {
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    setAvatarError(false);
  }, [accountProfilePic]);
  const topItems: NavItemConfig[] = [
    { id: 'home', label: 'Home', icon: <Home className="w-[18px] h-[18px] shrink-0" /> },
    {
      id: 'greenroom',
      label: 'Green Room',
      icon: <SlidersHorizontal className="w-[18px] h-[18px] shrink-0" />,
    },
  ];

  // Reordered active session navigation:
  // Host / Co-Director: Calls -> People -> Sources -> Studio
  // Guest: Calls -> People
  const meetingItems: NavItemConfig[] = canAccessStudio
    ? [
        {
          id: 'call',
          label: 'Calls',
          icon: <PhoneCall className="w-[18px] h-[18px] shrink-0" />,
        },
        {
          id: 'people',
          label: 'People',
          meta:
            knocksCount > 0
              ? `${knocksCount} waiting`
              : peopleCount > 0
                ? String(peopleCount)
                : undefined,
          alert: knocksCount > 0,
          icon: <Users className="w-[18px] h-[18px] shrink-0" />,
        },
        {
          id: 'sources',
          label: 'Sources',
          meta: activeSourcesCount > 0 ? String(activeSourcesCount) : undefined,
          icon: <Layers className="w-[18px] h-[18px] shrink-0" />,
        },
        {
          id: 'studio',
          label: 'Studio',
          meta: isLiveOrRecording ? 'LIVE' : undefined,
          alert: isLiveOrRecording,
          icon: <Radio className="w-[18px] h-[18px] shrink-0" />,
        },
      ]
    : [
        {
          id: 'call',
          label: 'Calls',
          icon: <PhoneCall className="w-[18px] h-[18px] shrink-0" />,
        },
        {
          id: 'people',
          label: 'People',
          meta: peopleCount > 0 ? String(peopleCount) : undefined,
          icon: <Users className="w-[18px] h-[18px] shrink-0" />,
        },
      ];

  const themeLabel =
    themeMode === 'system'
      ? 'System Theme'
      : themeMode === 'light'
        ? 'Light Mode'
        : 'Dark Mode';
  const nextThemeHint =
    themeMode === 'system'
      ? 'Theme: System (click for Light)'
      : themeMode === 'light'
        ? 'Theme: Light (click for Dark)'
        : 'Theme: Dark (click for System)';
  const themeIcon =
    themeMode === 'system' ? (
      <Monitor className="w-4 h-4 shrink-0" />
    ) : themeMode === 'light' ? (
      <Sun className="w-4 h-4 shrink-0" />
    ) : (
      <Moon className="w-4 h-4 shrink-0" />
    );

  const systemItems: NavItemConfig[] = [
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-[18px] h-[18px] shrink-0" />,
    },
  ];

  const allNavItems: NavItemConfig[] = [...topItems, ...meetingItems, ...systemItems];
  const resolvedMeetingHeading = meetingName.trim() || 'Current Meeting';
  const primaryActionLabel = role === 'host' ? 'Invite Peers' : 'Join Room';

  const renderDesktopItem = (item: NavItemConfig) => {
    const active = activeView === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onNavigate(item.id)}
        title={collapsed ? item.label : undefined}
        aria-label={item.label}
        aria-current={active ? 'page' : undefined}
        className={`relative w-full h-10 rounded-md flex items-center transition-colors cursor-pointer whitespace-nowrap ${
          collapsed ? 'justify-center px-0' : 'justify-between px-3 gap-2.5'
        } ${
          active
            ? 'bg-slate-100 dark:bg-[#1C212A] text-slate-900 dark:text-[#F2F4F8] font-semibold'
            : 'text-slate-600 dark:text-[#8B95A5] hover:bg-slate-50 dark:hover:bg-[#171B22] hover:text-slate-900 dark:hover:text-[#F2F4F8]'
        }`}
      >
        <span className={`flex items-center gap-2.5 min-w-0 ${active ? 'text-[#E11D48]' : ''}`}>
          {item.icon}
          {!collapsed && (
            <span className="text-sm text-slate-900 dark:text-[#F2F4F8] truncate">
              {item.label}
            </span>
          )}
        </span>

        {!collapsed && item.meta && (
          <span
            className={`font-mono text-[11px] tabular-nums shrink-0 ${
              item.alert ? 'text-[#E11D48] font-semibold' : 'text-slate-400 dark:text-[#6E7787]'
            }`}
          >
            {item.meta}
          </span>
        )}

        {collapsed && item.alert && (
          <span
            className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-[#E11D48]"
            aria-hidden="true"
          />
        )}
      </button>
    );
  };

  return (
    <>
      {/* Desktop Collapsible Left Sidebar */}
      <aside
        aria-label="Primary sidebar navigation"
        className={`hidden md:flex flex-col h-screen sticky top-0 border-r border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] transition-[width] duration-150 shrink-0 z-30 ${
          collapsed ? 'w-[64px]' : 'w-[220px]'
        }`}
      >
        {/* Brand & Collapse Toggle */}
        <div
          className={`h-[56px] border-b border-slate-200 dark:border-[#262B34] flex items-center shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!collapsed && (
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8] whitespace-nowrap truncate cursor-pointer"
            >
              Fieldcast
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-9 h-9 rounded-md flex items-center justify-center text-slate-500 dark:text-[#8B95A5] hover:text-slate-900 dark:hover:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#1A1F27] transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Grouped Navigation Links */}
        <nav className="flex-1 py-3 px-2 overflow-y-auto" aria-label="Workspace navigation">
          {/* Group 1: App Workspace (Home + Green Room) */}
          <div className="space-y-1">{topItems.map(renderDesktopItem)}</div>

          {/* Group 2: Active Meeting Section (Headed by Meeting Name) */}
          <div
            className={
              collapsed
                ? 'mt-2.5 pt-2.5 border-t border-slate-200 dark:border-[#262B34] space-y-1'
                : 'mt-4 pt-3 border-t border-slate-100 dark:border-[#222730] space-y-1'
            }
            role="group"
            aria-label={resolvedMeetingHeading}
          >
            {!collapsed && (
              <p
                title={resolvedMeetingHeading}
                className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 dark:text-[#6E7787] truncate"
              >
                {resolvedMeetingHeading}
              </p>
            )}
            {meetingItems.map(renderDesktopItem)}
          </div>

          {/* Group 3: System (Settings) */}
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-[#262B34] space-y-1">
            {systemItems.map(renderDesktopItem)}
          </div>
        </nav>

        {/* Bottom Utility Stack: Account Profile + Invite Peers / Join Room + Light/Dark */}
        <div className="p-2 border-t border-slate-200 dark:border-[#262B34] space-y-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenAccountSettings}
            title={
              collapsed
                ? accountTagline
                  ? `${accountName || 'Account'} · ${accountTagline}`
                  : accountName || 'Account'
                : 'Edit account details'
            }
            aria-label="Open account settings"
            className={`w-full rounded-md flex items-center text-left transition-colors hover:bg-slate-50 dark:hover:bg-[#171B22] cursor-pointer ${
              collapsed ? 'justify-center p-1.5' : 'px-2.5 py-2 gap-2.5'
            }`}
          >
            <div className="w-8 h-8 rounded-full border border-slate-200 dark:border-[#2C3340] bg-slate-100 dark:bg-[#1C212A] overflow-hidden flex items-center justify-center shrink-0">
              {accountProfilePic && !avatarError ? (
                <img
                  src={accountProfilePic}
                  alt={accountName ? `${accountName} avatar` : 'Account avatar'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-xs font-bold text-slate-800 dark:text-[#F2F4F8] select-none">
                  {getInitials(accountName)}
                </span>
              )}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                  {accountName || 'Account'}
                </p>
                {accountTagline ? (
                  <p className="text-[11px] text-slate-500 dark:text-[#8B95A5] truncate">
                    {accountTagline}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-400 dark:text-[#6E7787] truncate">
                    Account settings
                  </p>
                )}
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenConnectModal}
            title={collapsed ? primaryActionLabel : undefined}
            aria-label={primaryActionLabel}
            className={`w-full h-10 rounded-md flex items-center justify-center gap-2 text-xs font-semibold bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer ${
              collapsed ? 'px-0' : 'px-3'
            }`}
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            {!collapsed && <span>{primaryActionLabel}</span>}
          </button>

          <button
            type="button"
            onClick={onCycleTheme}
            title={nextThemeHint}
            aria-label={nextThemeHint}
            className={`w-full h-9 rounded-md flex items-center text-xs font-medium text-slate-600 dark:text-[#8B95A5] hover:bg-slate-50 dark:hover:bg-[#171B22] hover:text-slate-900 dark:hover:text-[#F2F4F8] transition-colors whitespace-nowrap cursor-pointer ${
              collapsed ? 'justify-center px-0' : 'px-3 gap-2.5'
            }`}
          >
            {themeIcon}
            {!collapsed && <span>{themeLabel}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Compact Navigation Bar */}
      <header className="md:hidden h-[52px] border-b border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#12151A] px-3 flex items-center justify-between gap-2 sticky top-0 z-30 shrink-0">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Fieldcast
        </button>

        <nav className="flex items-center gap-1 overflow-x-auto" aria-label="Mobile navigation">
          {allNavItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                title={item.label}
                aria-label={item.label}
                className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-100 dark:bg-[#1C212A] text-[#E11D48]'
                    : 'text-slate-500 dark:text-[#8B95A5]'
                }`}
              >
                {item.icon}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onCycleTheme}
            title={nextThemeHint}
            aria-label={nextThemeHint}
            className="w-9 h-9 rounded-md flex items-center justify-center border border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5] shrink-0 cursor-pointer"
          >
            {themeIcon}
          </button>
          <button
            type="button"
            onClick={onOpenConnectModal}
            aria-label={primaryActionLabel}
            className="w-9 h-9 rounded-md flex items-center justify-center bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
          </button>
        </div>
      </header>
    </>
  );
};
