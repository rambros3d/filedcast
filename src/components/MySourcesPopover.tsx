import React from 'react';
import { Camera, Monitor, Plus, Trash2, X } from 'lucide-react';
import type { MediaSourceItem } from '../core/types';

interface MySourcesPopoverProps {
  open: boolean;
  onClose: () => void;
  localSources: MediaSourceItem[];
  availableCameras: MediaDeviceInfo[];
  onAddExtraCamera: (deviceId: string, label: string) => void;
  onAddScreenShare: () => void;
  onRemoveSource: (sourceId: string) => void;
}

export const MySourcesPopover: React.FC<MySourcesPopoverProps> = ({
  open,
  onClose,
  localSources,
  availableCameras,
  onAddExtraCamera,
  onAddScreenShare,
  onRemoveSource,
}) => {
  if (!open) return null;

  const activeDeviceIds = new Set(localSources.map((s) => s.deviceId).filter(Boolean));
  const unusedCameras = availableCameras.filter((d) => !activeDeviceIds.has(d.deviceId));

  return (
    <div className="absolute bottom-14 left-0 z-40 w-80 rounded-lg border border-slate-300 dark:border-[#2C3340] bg-white dark:bg-[#14171C] shadow-2xl p-3.5 space-y-3">
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#262B34] pb-2">
        <div>
          <h4 className="text-xs font-semibold text-slate-900 dark:text-[#F2F4F8]">
            My Active Sources ({localSources.length})
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
            Attach multiple cameras & screen shares simultaneously
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sources menu"
          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Active Local Sources List */}
      <div className="space-y-1.5 max-h-48 overflow-y-auto">
        {localSources.map((src, idx) => (
          <div
            key={src.sourceId}
            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-200 dark:border-[#262B34] bg-slate-50 dark:bg-[#101318]"
          >
            <div className="flex items-center gap-2 min-w-0">
              {src.kind === 'screen' ? (
                <Monitor className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-[#E11D48] shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-900 dark:text-[#F2F4F8] truncate">
                  {src.label}
                </div>
                <div className="font-mono text-[10px] uppercase text-slate-500 dark:text-[#8B95A5]">
                  {src.kind === 'screen' ? 'SCR · Uncropped' : 'CAM · Local Effects'}
                </div>
              </div>
            </div>
            {idx > 0 && (
              <button
                type="button"
                onClick={() => onRemoveSource(src.sourceId)}
                aria-label={`Remove ${src.label}`}
                className="p-1 text-slate-400 hover:text-[#E11D48] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Add Actions */}
      <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#262B34]">
        <button
          type="button"
          onClick={() => {
            onAddScreenShare();
            onClose();
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] text-xs font-medium hover:opacity-90 cursor-pointer"
        >
          <Monitor className="w-3.5 h-3.5" />
          Add Screen / Window Share
        </button>

        {unusedCameras.length > 0 ? (
          <div className="space-y-1">
            <div className="text-[10px] font-mono uppercase text-slate-500 dark:text-[#8B95A5]">
              Add Additional Camera
            </div>
            {unusedCameras.map((cam, i) => (
              <button
                key={cam.deviceId}
                type="button"
                onClick={() => {
                  onAddExtraCamera(cam.deviceId, cam.label || `Camera ${localSources.length + 1}`);
                  onClose();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-[#262B34] hover:border-[#E11D48] text-left text-xs text-slate-700 dark:text-[#CBD5E1] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#E11D48] shrink-0" />
                <span className="truncate">{cam.label || `Camera ${i + 2}`}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-slate-500 dark:text-[#8B95A5]">
            Connect a second USB webcam or virtual camera to attach multiple angles simultaneously.
          </p>
        )}
      </div>
    </div>
  );
};
