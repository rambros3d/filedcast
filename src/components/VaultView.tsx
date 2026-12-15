import React, { useEffect, useState } from 'react';
import {
  Download,
  Play,
  Trash2,
  HardDrive,
  FileAudio,
  FileVideo,
  Monitor,
  Flag,
  Search,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import {
  assembleTrackBlob,
  deleteSession,
  getSessionChunks,
  getSessionMarkers,
  listSessions,
  summarizeSessionTracks,
} from '../core/vaultDb';
import {
  exportMarkersCsv,
  exportMarkersJson,
  formatBytes,
  formatClockUs,
  formatTimecodeUs,
} from '../core/timebase';
import { downloadBlob, downloadTextFile } from '../engine/runtimeBridge';
import type { StudioMarker, StudioSession, TrackKind, TrackSummary } from '../core/types';

interface VaultViewProps {
  onGoToStudio: () => void;
  onNotify: (msg: string) => void;
  refreshToken: number;
  embedded?: boolean;
}

export const VaultView: React.FC<VaultViewProps> = ({
  onGoToStudio,
  onNotify,
  refreshToken,
  embedded = false,
}) => {
  const [sessions, setSessions] = useState<StudioSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [markers, setMarkers] = useState<StudioMarker[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewKind, setPreviewKind] = useState<TrackKind | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string>('');

  const loadAllSessions = async () => {
    setLoading(true);
    try {
      const rows = await listSessions();
      setSessions(rows);
      if (rows.length > 0 && (!selectedId || !rows.some((r) => r.id === selectedId))) {
        setSelectedId(rows[0].id);
      } else if (rows.length === 0) {
        setSelectedId(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAllSessions();
  }, [refreshToken]);

  useEffect(() => {
    if (!selectedId) {
      setTracks([]);
      setMarkers([]);
      return;
    }
    let cancelled = false;
    void Promise.all([getSessionChunks(selectedId), getSessionMarkers(selectedId)]).then(
      ([chunks, mk]) => {
        if (cancelled) return;
        setTracks(summarizeSessionTracks(chunks));
        setMarkers(mk);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [selectedId, refreshToken]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const filteredSessions = sessions.filter((s) =>
    `${s.title} ${s.hostName}`.toLowerCase().includes(search.trim().toLowerCase())
  );

  const selectedSession = sessions.find((s) => s.id === selectedId) || null;

  const handlePreviewTrack = async (track: TrackSummary) => {
    if (!selectedId) return;
    const result = await assembleTrackBlob(selectedId, track.peerId, track.trackKind);
    if (!result) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(result.blob);
    setPreviewUrl(url);
    setPreviewKind(track.trackKind);
    setPreviewLabel(
      `${track.peerName} · ${
        track.trackKind === 'audio-wav'
          ? '48kHz Lossless WAV'
          : track.trackKind === 'program'
            ? '1080p Program Master'
            : track.trackKind === 'screen'
              ? 'Screen ISO'
              : 'HD Video'
      }`
    );
  };

  const handleDownloadTrack = async (track: TrackSummary) => {
    if (!selectedId) return;
    const result = await assembleTrackBlob(selectedId, track.peerId, track.trackKind);
    if (!result) return;
    downloadBlob(result.blob, result.filename);
    onNotify(`Exported ${result.filename} (${formatBytes(result.blob.size)}).`);
  };

  const handleDeleteSession = async (id: string) => {
    await deleteSession(id);
    setConfirmDeleteId(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    onNotify('Session removed from local IndexedDB vault.');
    await loadAllSessions();
  };

  const totalSessionBytes = tracks.reduce((acc, t) => acc + t.totalBytes, 0);

  return (
    <div className={embedded ? '' : 'max-w-[1280px] mx-auto px-6 py-8'}>
      {/* Header / Filter Bar */}
      {embedded ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#262B34]">
          <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5]">
            Local Crash-Safe IndexedDB Vault · {sessions.length}{' '}
            {sessions.length === 1 ? 'session' : 'sessions'}
          </p>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter sessions..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] text-slate-900 dark:text-[#F2F4F8]"
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-[#262B34]">
          <div>
            <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] mb-1.5">
              Local Crash-Safe IndexedDB Vault · 100% On-Device Ownership
            </p>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F2F4F8]">
              Recorded Sessions & ISO Tracks
            </h1>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter sessions..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#16191E] text-slate-900 dark:text-[#F2F4F8]"
            />
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-8">
          <div className="lg:col-span-4 space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-100/60 dark:bg-[#16191E]"
              />
            ))}
          </div>
          <div className="lg:col-span-8 h-64 rounded-lg border border-slate-200 dark:border-[#262B34] bg-slate-100/60 dark:bg-[#16191E]" />
        </div>
      ) : sessions.length === 0 ? (
        <div className="mt-10 py-16 px-6 text-center rounded-xl border border-dashed border-slate-300 dark:border-[#262B34] bg-white dark:bg-[#14171C]">
          <HardDrive className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#F2F4F8]">
            Your local recording vault is empty
          </h2>
          <p className="text-sm text-slate-500 dark:text-[#8B95A5] max-w-md mx-auto mt-1.5">
            Record a session in the Studio (solo or with P2P peers). Every 2-second lossless 48kHz WAV chunk and HD video segment is written straight here for instant preview and export.
          </p>
          <button
            type="button"
            onClick={onGoToStudio}
            className="mt-6 inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-[#E11D48] hover:bg-[#BE123C] text-white transition-colors"
          >
            <span>Open Live Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-8 items-start">
          {/* Left: Session List */}
          <div className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] divide-y divide-slate-200 dark:divide-[#262B34] overflow-hidden">
            {filteredSessions.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-[#8B95A5]">
                No sessions match "{search}".
              </div>
            ) : (
              filteredSessions.map((s) => {
                const isActive = s.id === selectedId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(s.id);
                      setConfirmDeleteId(null);
                    }}
                    className={`w-full text-left p-4 transition-colors ${
                      isActive
                        ? 'bg-slate-100 dark:bg-[#1E232B]'
                        : 'hover:bg-slate-50 dark:hover:bg-[#191D24]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] truncate">
                        {s.title}
                      </p>
                      <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-[#8B95A5] shrink-0">
                        {formatClockUs(s.durationUs)}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-[#8B95A5] mt-1">
                      {new Date(s.createdAt).toLocaleDateString()} ·{' '}
                      {new Date(s.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
                      {s.hostName}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {/* Right: Session Track Inspector & Media Preview */}
          <div className="lg:col-span-8 space-y-6">
            {selectedSession && (
              <>
                {/* Session Summary Header */}
                <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-[#F2F4F8]">
                      {selectedSession.title}
                    </h2>
                    <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] mt-1">
                      Duration {formatTimecodeUs(selectedSession.durationUs)} · {tracks.length} ISO track{tracks.length === 1 ? '' : 's'} ·{' '}
                      {formatBytes(totalSessionBytes)} stored · {markers.length} marker{markers.length === 1 ? '' : 's'}
                    </p>
                  </div>

                  {confirmDeleteId === selectedSession.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDeleteSession(selectedSession.id)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#E11D48] text-white hover:bg-[#BE123C]"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-700 dark:text-[#F2F4F8]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedSession.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-600 dark:text-[#8B95A5] hover:text-[#E11D48] hover:border-[#E11D48]/50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Session</span>
                    </button>
                  )}
                </div>

                {/* Live Track Preview Player */}
                {previewUrl && (
                  <div className="p-4 rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900 dark:text-[#F2F4F8]">
                        Track Preview: {previewLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          URL.revokeObjectURL(previewUrl);
                          setPreviewUrl(null);
                        }}
                        className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      >
                        Close Player
                      </button>
                    </div>
                    {previewKind === 'audio-wav' ? (
                      <audio controls src={previewUrl} className="w-full" />
                    ) : (
                      <video
                        controls
                        src={previewUrl}
                        className="w-full max-h-[340px] rounded-md bg-black"
                      />
                    )}
                  </div>
                )}

                {/* Individual ISO Tracks Table */}
                <div className="rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#262B34] flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8]">
                      Individual Participant ISO Tracks
                    </h3>
                    <span className="text-xs font-mono text-slate-500 dark:text-[#8B95A5]">
                      SHA-256 Chunk Verified
                    </span>
                  </div>

                  {tracks.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-[#8B95A5]">
                      No media chunks saved for this session.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-[#262B34]">
                      {tracks.map((track) => {
                        const isWav = track.trackKind === 'audio-wav';
                        const isScreen = track.trackKind === 'screen';
                        const isProgram = track.trackKind === 'program';
                        return (
                          <div
                            key={`${track.peerId}:${track.trackKind}`}
                            className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-[#191D24] transition-colors"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="mt-0.5 text-slate-500 dark:text-[#8B95A5]">
                                {isWav ? (
                                  <FileAudio className="w-4 h-4" />
                                ) : isScreen ? (
                                  <Monitor className="w-4 h-4" />
                                ) : (
                                  <FileVideo className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-900 dark:text-[#F2F4F8] truncate">
                                  {track.peerName} ·{' '}
                                  {isWav
                                    ? `${Math.round((track.sampleRate || 48000) / 1000)}kHz 16-bit PCM WAV`
                                    : isProgram
                                    ? '1080p Switched Program Master'
                                    : isScreen
                                    ? 'Screen Share ISO'
                                    : 'HD Camera ISO Track'}
                                </p>
                                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-[#8B95A5] mt-0.5 flex items-center gap-1.5">
                                  <span>{track.chunkCount} chunks</span>
                                  <span>·</span>
                                  <span>{formatBytes(track.totalBytes)}</span>
                                  {track.verifiedCount > 0 && (
                                    <>
                                      <span>·</span>
                                      <span className="text-[#16A34A] inline-flex items-center gap-1">
                                        <CheckCircle2 className="w-3 h-3" />
                                        {track.verifiedCount}/{track.chunkCount} P2P verified
                                      </span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handlePreviewTrack(track)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-[#262B34] text-slate-800 dark:text-[#F2F4F8] hover:bg-slate-100 dark:hover:bg-[#242A34] whitespace-nowrap cursor-pointer"
                              >
                                <Play className="w-3.5 h-3.5" />
                                <span>Preview</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadTrack(track)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-[#F2F4F8] text-white dark:text-[#0E1013] hover:opacity-90 whitespace-nowrap cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>
                                  {isWav ? 'Download .WAV' : isProgram ? 'Download Program' : 'Download Video'}
                                </span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Session Markers Export Card */}
                <div className="rounded-lg border border-slate-200 dark:border-[#262B34] bg-white dark:bg-[#14171C] overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#262B34] flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F2F4F8] flex items-center gap-2">
                      <Flag className="w-4 h-4 text-slate-500" />
                      <span>Timestamp Markers ({markers.length})</span>
                    </h3>
                    {markers.length > 0 && (
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            downloadTextFile(
                              exportMarkersCsv(markers),
                              `${selectedSession.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-markers.csv`,
                              'text/csv'
                            )
                          }
                          className="font-medium text-slate-700 dark:text-[#F2F4F8] hover:text-[#E11D48]"
                        >
                          Export CSV (DaVinci / Premiere)
                        </button>
                        <span className="text-slate-300 dark:text-[#394150]">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            downloadTextFile(
                              exportMarkersJson(selectedSession, markers),
                              `${selectedSession.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-markers.json`,
                              'application/json'
                            )
                          }
                          className="font-medium text-slate-700 dark:text-[#F2F4F8] hover:text-[#E11D48]"
                        >
                          Export JSON
                        </button>
                      </div>
                    )}
                  </div>

                  {markers.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500 dark:text-[#8B95A5]">
                      No timestamp markers were dropped during this recording.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#262B34]">
                      {markers.map((m) => (
                        <div key={m.id} className="px-5 py-2.5 flex items-center justify-between gap-4 text-xs">
                          <div className="min-w-0">
                            <span className="font-medium text-slate-900 dark:text-[#F2F4F8]">{m.label}</span>
                            <span className="text-slate-500 dark:text-[#8B95A5] ml-2">
                              {m.category} · {m.authorName}
                            </span>
                          </div>
                          <span className="font-mono tabular-nums text-[#E11D48] shrink-0">
                            {formatTimecodeUs(m.offsetUs)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
