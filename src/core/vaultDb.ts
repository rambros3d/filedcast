import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { assembleWavBlob } from './wavEncoder';
import type { StoredChunk, StudioMarker, StudioSession, TrackKind, TrackSummary } from './types';

interface FieldcastVaultSchema extends DBSchema {
  sessions: {
    key: string;
    value: StudioSession;
    indexes: { createdAt: number };
  };
  chunks: {
    key: string;
    value: StoredChunk;
    indexes: { sessionId: string };
  };
  markers: {
    key: string;
    value: StudioMarker;
    indexes: { sessionId: string };
  };
}

const DB_NAME = 'FieldcastStudioVault_v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<FieldcastVaultSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<FieldcastVaultSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<FieldcastVaultSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('sessions')) {
          const s = db.createObjectStore('sessions', { keyPath: 'id' });
          s.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('chunks')) {
          const c = db.createObjectStore('chunks', { keyPath: 'key' });
          c.createIndex('sessionId', 'sessionId');
        }
        if (!db.objectStoreNames.contains('markers')) {
          const m = db.createObjectStore('markers', { keyPath: 'id' });
          m.createIndex('sessionId', 'sessionId');
        }
      },
    });
  }
  return dbPromise;
}

export async function saveSession(session: StudioSession): Promise<void> {
  const db = await getDb();
  await db.put('sessions', session);
}

export async function listSessions(): Promise<StudioSession[]> {
  const db = await getDb();
  const rows = await db.getAll('sessions');
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveChunk(chunk: StoredChunk): Promise<void> {
  const db = await getDb();
  await db.put('chunks', chunk);
}

export async function updateChunkSyncStatus(
  key: string,
  syncStatus: StoredChunk['syncStatus']
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('chunks', 'readwrite');
  const existing = await tx.store.get(key);
  if (existing) {
    existing.syncStatus = syncStatus;
    await tx.store.put(existing);
  }
  await tx.done;
}

export async function getSessionChunks(sessionId: string): Promise<StoredChunk[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('chunks', 'sessionId', sessionId);
  return rows.sort((a, b) => a.sequenceIndex - b.sequenceIndex);
}

export async function saveMarker(marker: StudioMarker): Promise<void> {
  const db = await getDb();
  await db.put('markers', marker);
}

export async function getSessionMarkers(sessionId: string): Promise<StudioMarker[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('markers', 'sessionId', sessionId);
  return rows.sort((a, b) => a.offsetUs - b.offsetUs);
}

export async function deleteSession(sessionId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['sessions', 'chunks', 'markers'], 'readwrite');
  await tx.objectStore('sessions').delete(sessionId);

  const chunkKeys = await tx.objectStore('chunks').index('sessionId').getAllKeys(sessionId);
  for (const k of chunkKeys) {
    await tx.objectStore('chunks').delete(k);
  }

  const markerKeys = await tx.objectStore('markers').index('sessionId').getAllKeys(sessionId);
  for (const k of markerKeys) {
    await tx.objectStore('markers').delete(k);
  }

  await tx.done;
}

export function summarizeSessionTracks(chunks: StoredChunk[]): TrackSummary[] {
  const map = new Map<string, TrackSummary>();
  for (const chunk of chunks) {
    const id = `${chunk.peerId}:${chunk.trackKind}`;
    const existing = map.get(id);
    if (!existing) {
      map.set(id, {
        peerId: chunk.peerId,
        peerName: chunk.peerName,
        trackKind: chunk.trackKind,
        chunkCount: 1,
        verifiedCount: chunk.syncStatus === 'verified' ? 1 : 0,
        totalBytes: chunk.byteLength,
        durationUs: chunk.durationUs,
        mimeType: chunk.mimeType,
        sampleRate: chunk.sampleRate,
        channels: chunk.channels,
      });
    } else {
      existing.chunkCount += 1;
      if (chunk.syncStatus === 'verified') existing.verifiedCount += 1;
      existing.totalBytes += chunk.byteLength;
      existing.durationUs += chunk.durationUs;
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    `${a.peerName}:${a.trackKind}`.localeCompare(`${b.peerName}:${b.trackKind}`)
  );
}

export async function assembleTrackBlob(
  sessionId: string,
  peerId: string,
  trackKind: TrackKind
): Promise<{ blob: Blob; filename: string } | null> {
  const all = await getSessionChunks(sessionId);
  const matching = all
    .filter((c) => c.peerId === peerId && c.trackKind === trackKind)
    .sort((a, b) => a.sequenceIndex - b.sequenceIndex);

  if (matching.length === 0) return null;

  const safeName = (matching[0].peerName || peerId)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  if (trackKind === 'audio-wav') {
    const sampleRate = matching[0].sampleRate || 48_000;
    const channels = matching[0].channels || 1;
    const blob = assembleWavBlob(
      matching.map((c) => c.data),
      sampleRate,
      channels
    );
    return {
      blob,
      filename: `${safeName}-${sessionId.slice(0, 8)}-48khz-lossless.wav`,
    };
  }

  const mime = matching[0].mimeType || 'video/webm';
  const ext = mime.includes('mp4') ? 'mp4' : 'webm';
  const suffix = trackKind === 'program' ? 'program-1080p' : trackKind;
  const blob = new Blob(
    matching.map((c) => c.data),
    { type: mime }
  );
  return {
    blob,
    filename: `${safeName}-${sessionId.slice(0, 8)}-${suffix}.${ext}`,
  };
}
