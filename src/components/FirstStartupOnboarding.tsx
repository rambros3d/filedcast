import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { getInitials } from '../stores/useAccountStore';

interface FirstStartupOnboardingProps {
  initialName?: string;
  onComplete: (displayName: string) => void;
}

export const FirstStartupOnboarding: React.FC<FirstStartupOnboardingProps> = ({
  initialName = '',
  onComplete,
}) => {
  const [nameDraft, setNameDraft] = useState(initialName);
  const [error, setError] = useState<string | null>(null);

  const trimmed = nameDraft.trim();
  const initials = getInitials(trimmed);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) {
      setError('Please enter a display name to continue.');
      return;
    }
    setError(null);
    onComplete(trimmed);
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center px-6 py-12 bg-[#F7F8FA] dark:bg-[#0E1013] text-[#0F172A] dark:text-[#F2F4F8]">
      <div className="w-full max-w-md space-y-8">
        <div className="space-y-2 text-center">
          <p className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
            Fieldcast
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8] text-balance">
            What should we call you?
          </h1>
          <p className="text-sm text-slate-600 dark:text-[#8B95A5]">
            Enter your display name for rooms, stage overlays, and chat. You can add a profile photo
            and tagline anytime in Settings.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-6 space-y-5"
        >
          <div className="flex items-center gap-4">
            <div
              aria-hidden="true"
              className="w-14 h-14 rounded-full border border-slate-200 dark:border-[#2C3340] bg-slate-100 dark:bg-[#1C212A] flex items-center justify-center shrink-0 font-display text-base font-bold text-slate-800 dark:text-[#F2F4F8] select-none"
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                {trimmed || 'Your Display Name'}
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8B95A5] truncate">
                Shown to hosts, guests, and on stage
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="first-startup-name"
              className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1]"
            >
              Display Name
            </label>
            <input
              id="first-startup-name"
              type="text"
              autoFocus
              maxLength={60}
              value={nameDraft}
              onChange={(e) => {
                setNameDraft(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Alex Rivera"
              className="w-full px-3.5 py-2.5 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] placeholder:text-slate-400 dark:placeholder:text-[#6E7787] focus:border-[#E11D48] focus:outline-none"
            />
            {error && (
              <p role="alert" className="text-xs text-[#E11D48]">
                {error}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={!trimmed}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
          >
            <span>Continue</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
