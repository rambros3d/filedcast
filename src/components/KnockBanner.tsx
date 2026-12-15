import React from 'react';
import { UserCheck, UserX, BellRing } from 'lucide-react';
import type { KnockRequest } from '../core/types';

interface KnockBannerProps {
  knocks: KnockRequest[];
  onAdmit: (knock: KnockRequest) => void;
  onDecline: (knock: KnockRequest) => void;
}

export const KnockBanner: React.FC<KnockBannerProps> = ({ knocks, onAdmit, onDecline }) => {
  if (knocks.length === 0) return null;

  return (
    <div
      className="px-4 py-2.5 border-b border-amber-500/30 bg-amber-500/10 dark:bg-amber-500/10 flex flex-wrap items-center justify-between gap-3"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <BellRing className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8] flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>
              {knocks[0].displayName} wants to join Studio
              {knocks[0].requestedManager ? ' as Manager' : ''}
            </span>
            <span className="text-slate-400 dark:text-[#556070]" aria-hidden="true">·</span>
            <span className="font-mono font-normal text-[11px] text-slate-600 dark:text-[#A0AAB8]">
              {knocks[0].sourceSummary}
            </span>
            <span className="text-slate-400 dark:text-[#556070]" aria-hidden="true">·</span>
            <span className="font-mono font-normal text-[11px] text-slate-600 dark:text-[#A0AAB8]">
              {knocks[0].runtimeMode === 'tauri-native' ? 'Native (Iroh-Live / WebRTC)' : 'Browser (WebRTC)'}
            </span>
            {knocks.length > 1 && (
              <>
                <span className="text-slate-400 dark:text-[#556070]" aria-hidden="true">·</span>
                <span className="font-mono font-normal text-[11px] text-amber-700 dark:text-amber-300">
                  +{knocks.length - 1} waiting
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onDecline(knocks[0])}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-[#2C3340] bg-white dark:bg-[#14171C] text-xs font-medium text-slate-700 dark:text-[#CBD5E1] hover:border-[#E11D48] hover:text-[#E11D48] transition-colors cursor-pointer"
        >
          <UserX className="w-3.5 h-3.5" />
          Decline
        </button>
        <button
          type="button"
          onClick={() => onAdmit(knocks[0])}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <UserCheck className="w-3.5 h-3.5" />
          {knocks[0].requestedManager ? 'Admit Manager' : 'Admit Guest'}
        </button>
      </div>
    </div>
  );
};
