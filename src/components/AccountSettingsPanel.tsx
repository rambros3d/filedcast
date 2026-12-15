import React, { useEffect, useRef, useState } from 'react';
import { Camera, Trash2, Upload } from 'lucide-react';
import { getInitials, useAccountStore } from '../stores/useAccountStore';

interface AccountSettingsPanelProps {
  onNotify: (msg: string) => void;
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB raw file limit before client crop/resize
const AVATAR_SIZE = 256;

async function processAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a PNG, JPG, WebP, or GIF image.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image is too large. Please pick a file under 8 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is unavailable in this browser.');

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const side = Math.min(srcW, srcH);
    const sx = (srcW - side) / 2;
    const sy = (srcH - side) / 2;

    ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

    const webp = canvas.toDataURL('image/webp', 0.86);
    if (webp.startsWith('data:image/webp')) {
      return webp;
    }
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const AccountSettingsPanel: React.FC<AccountSettingsPanelProps> = ({ onNotify }) => {
  const savedName = useAccountStore((s) => s.name);
  const savedProfilePic = useAccountStore((s) => s.profilePic);
  const savedTagline = useAccountStore((s) => s.tagline);
  const updateAccount = useAccountStore((s) => s.updateAccount);

  const [nameDraft, setNameDraft] = useState(savedName);
  const [taglineDraft, setTaglineDraft] = useState(savedTagline);
  const [profilePicDraft, setProfilePicDraft] = useState<string | null>(savedProfilePic);
  const [imgBroken, setImgBroken] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNameDraft(savedName);
    setTaglineDraft(savedTagline);
    setProfilePicDraft(savedProfilePic);
    setImgBroken(false);
  }, [savedName, savedTagline, savedProfilePic]);

  const trimmedName = nameDraft.trim();
  const trimmedTagline = taglineDraft.trim();
  const isDirty =
    trimmedName !== savedName.trim() ||
    trimmedTagline !== savedTagline.trim() ||
    profilePicDraft !== savedProfilePic;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const dataUrl = await processAvatarFile(file);
      setProfilePicDraft(dataUrl);
      setImgBroken(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile picture.');
    } finally {
      setUploading(false);
    }
  };

  const handleDiscard = () => {
    setNameDraft(savedName);
    setTaglineDraft(savedTagline);
    setProfilePicDraft(savedProfilePic);
    setImgBroken(false);
    setError(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName) {
      setError('Display name cannot be empty.');
      return;
    }
    setError(null);
    updateAccount({
      name: trimmedName,
      profilePic: profilePicDraft,
      tagline: trimmedTagline,
    });
    onNotify('Account details saved.');
  };

  return (
    <form
      onSubmit={handleSave}
      className="rounded-xl border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] p-6 space-y-6"
    >
      {/* Live Profile Preview + Photo Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 pb-6 border-b border-slate-200 dark:border-[#262B34]">
        <div className="flex items-center gap-4 min-w-0">
          <div className="relative w-20 h-20 rounded-full border border-slate-200 dark:border-[#2C3340] bg-slate-100 dark:bg-[#1C212A] overflow-hidden flex items-center justify-center shrink-0">
            {profilePicDraft && !imgBroken ? (
              <img
                src={profilePicDraft}
                alt={trimmedName ? `${trimmedName} profile picture` : 'Profile picture'}
                referrerPolicy="no-referrer"
                onError={() => setImgBroken(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-display text-xl font-bold text-slate-800 dark:text-[#F2F4F8] select-none">
                {getInitials(trimmedName || savedName)}
              </span>
            )}
          </div>

          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
              {trimmedName || 'Unnamed User'}
            </h3>
            {trimmedTagline ? (
              <p className="text-xs text-slate-600 dark:text-[#A0AAB8] truncate">
                {trimmedTagline}
              </p>
            ) : (
              <p className="text-xs text-slate-400 dark:text-[#6E7787]">
                No tagline added
              </p>
            )}
            <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
              Profile photo (optional) · Center-cropped square, stored locally
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
            aria-label="Upload profile picture"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#191D24] text-xs font-medium text-slate-800 dark:text-[#F2F4F8] hover:border-slate-300 dark:hover:border-[#394150] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            {profilePicDraft ? (
              <Camera className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Upload className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {uploading
                ? 'Processing...'
                : profilePicDraft
                  ? 'Change Photo'
                  : 'Upload Photo'}
            </span>
          </button>

          {profilePicDraft && (
            <button
              type="button"
              onClick={() => {
                setProfilePicDraft(null);
                setImgBroken(false);
              }}
              aria-label="Remove profile picture"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 dark:border-[#262B34] text-xs font-medium text-slate-600 dark:text-[#8B95A5] hover:text-[#E11D48] hover:border-[#E11D48]/40 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-[#E11D48]/40 bg-[#E11D48]/10 text-xs text-[#E11D48]"
        >
          {error}
        </div>
      )}

      {/* Account Detail Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="account-display-name"
              className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1]"
            >
              Name
            </label>
            <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-[#6E7787]">
              {nameDraft.length}/60
            </span>
          </div>
          <input
            id="account-display-name"
            type="text"
            maxLength={60}
            value={nameDraft}
            onChange={(e) => {
              setNameDraft(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Alex Rivera"
            className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
          />
          <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
            Used as your display name in studios, guest calls, and stage labels.
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="account-tagline"
              className="block text-xs font-medium text-slate-700 dark:text-[#CBD5E1]"
            >
              Tagline <span className="font-normal text-slate-400 dark:text-[#6E7787]">(Optional)</span>
            </label>
            <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-[#6E7787]">
              {taglineDraft.length}/100
            </span>
          </div>
          <input
            id="account-tagline"
            type="text"
            maxLength={100}
            value={taglineDraft}
            onChange={(e) => setTaglineDraft(e.target.value)}
            placeholder="e.g. Live Producer · Tech & Audio Host"
            className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#0E1013] text-slate-900 dark:text-[#F2F4F8] focus:border-[#E11D48] focus:outline-none"
          />
          <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
            Short bio, role, or handle shown alongside your profile.
          </p>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-100 dark:border-[#262B34]">
        {isDirty && (
          <button
            type="button"
            onClick={handleDiscard}
            className="px-4 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#CBD5E1] hover:bg-slate-50 dark:hover:bg-[#191D24] transition-colors whitespace-nowrap cursor-pointer"
          >
            Discard
          </button>
        )}
        <button
          type="submit"
          disabled={!isDirty || !trimmedName || uploading}
          className="px-4 py-2 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
        >
          Save Account Details
        </button>
      </div>
    </form>
  );
};
