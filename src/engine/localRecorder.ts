import { sha256Hex } from '../core/ticketCodec';
import { float32ToPcm16 } from '../core/wavEncoder';
import { saveChunk } from '../core/vaultDb';
import { QUALITY_PRESETS, type QualityPresetId, type StoredChunk } from '../core/types';
import type { StudioAudioBus } from './audioBus';

export interface LocalRecorderOptions {
  sessionId: string;
  peerId: string;
  peerName: string;
  qualityPreset: QualityPresetId;
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
  programStream?: MediaStream | null;
  recordProgramMaster?: boolean;
  audioBus: StudioAudioBus;
  onChunkSaved: (chunk: StoredChunk) => void;
}

function pickSupportedVideoMime(withAudio = false): string {
  const candidates = withAudio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm;codecs=h264', 'video/webm', 'video/mp4'];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

/**
 * Multi-Track Crash-Safe Local Recorder:
 * - Captures true uncompressed 48kHz 16-bit PCM WAV chunks directly from Web Audio
 * - Captures high-bitrate HD camera ISO chunks via MediaRecorder (2-second timeslice)
 * - Captures optional screen-share ISO track in parallel
 * - Captures optional 1080p switched Program Master (video + mixed broadcast audio) on Host
 * - Persists every numbered chunk immediately into IndexedDB (`idb`) with SHA-256 verification
 */
export class DualTrackLocalRecorder {
  private opts: LocalRecorderOptions;
  private active = false;
  private startPerfMs = 0;

  // Audio PCM state
  private pcmNode: ScriptProcessorNode | null = null;
  private pcmSilentSink: GainNode | null = null;
  private pcmBuffer: Float32Array[] = [];
  private pcmSampleCount = 0;
  private pcmSeq = 0;
  private pcmChunkStartUs = 0;
  private sampleRate = 48_000;

  // Video MediaRecorder state
  private videoRecorder: MediaRecorder | null = null;
  private videoSeq = 0;
  private videoMime = 'video/webm';

  // Screen share MediaRecorder state
  private screenRecorder: MediaRecorder | null = null;
  private screenSeq = 0;

  // Program Master MediaRecorder state (Host optional switched output)
  private programRecorder: MediaRecorder | null = null;
  private programSeq = 0;

  private pendingWrites: Promise<void>[] = [];

  constructor(opts: LocalRecorderOptions) {
    this.opts = opts;
  }

  public start(): void {
    if (this.active) return;
    this.active = true;
    this.startPerfMs = performance.now();
    this.pcmSeq = 0;
    this.videoSeq = 0;
    this.screenSeq = 0;
    this.programSeq = 0;
    this.pcmChunkStartUs = 0;

    // 1. Start Lossless 48kHz 16-bit PCM WAV capture
    this.startPcmCapture();

    // 2. Start High-Bitrate HD Camera ISO chunked capture
    const preset = QUALITY_PRESETS[this.opts.qualityPreset];
    if (preset.videoEnabled && this.opts.cameraStream && this.opts.cameraStream.getVideoTracks().length > 0) {
      this.startVideoCapture(this.opts.cameraStream, preset.videoBitsPerSecond);
    }

    // 3. Start Screen Share ISO capture if currently sharing
    if (this.opts.screenStream && this.opts.screenStream.getVideoTracks().length > 0) {
      this.attachScreenStream(this.opts.screenStream);
    }

    // 4. Start 1080p Switched Program Master recording (Host only, if enabled)
    if (
      this.opts.recordProgramMaster &&
      this.opts.programStream &&
      this.opts.programStream.getVideoTracks().length > 0
    ) {
      this.startProgramMasterCapture(this.opts.programStream);
    }
  }

  private startProgramMasterCapture(programVideoStream: MediaStream): void {
    const tracks: MediaStreamTrack[] = [...programVideoStream.getVideoTracks()];
    const masterAudio = this.opts.audioBus.getProgramMasterAudioTrack();
    if (masterAudio) tracks.push(masterAudio);
    const combined = new MediaStream(tracks);
    const mime = pickSupportedVideoMime(Boolean(masterAudio));

    try {
      const rec = new MediaRecorder(combined, {
        mimeType: mime,
        videoBitsPerSecond: 6_000_000,
      });
      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        const seq = this.programSeq++;
        this.enqueueMediaBlobWrite(ev.data, 'program', seq, mime, seq * 2_000_000, 2_000_000);
      };
      rec.start(2000);
      this.programRecorder = rec;
    } catch {
      try {
        const rec = new MediaRecorder(combined);
        rec.ondataavailable = (ev) => {
          if (!ev.data || ev.data.size === 0) return;
          const seq = this.programSeq++;
          this.enqueueMediaBlobWrite(
            ev.data,
            'program',
            seq,
            ev.data.type || 'video/webm',
            seq * 2_000_000,
            2_000_000
          );
        };
        rec.start(2000);
        this.programRecorder = rec;
      } catch {
        // Program master capture unsupported
      }
    }
  }

  public attachScreenStream(stream: MediaStream | null): void {
    if (!this.active) return;
    if (this.screenRecorder && this.screenRecorder.state !== 'inactive') {
      try {
        this.screenRecorder.stop();
      } catch {
        // ignore
      }
      this.screenRecorder = null;
    }
    if (!stream || stream.getVideoTracks().length === 0) return;

    const videoOnly = new MediaStream(stream.getVideoTracks());
    const mime = pickSupportedVideoMime(false);
    try {
      const rec = new MediaRecorder(videoOnly, {
        mimeType: mime,
        videoBitsPerSecond: 4_000_000,
      });
      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        const seq = this.screenSeq++;
        const offsetUs = Math.max(0, Math.round((performance.now() - this.startPerfMs) * 1000) - 2_000_000);
        this.enqueueMediaBlobWrite(ev.data, 'screen', seq, mime, offsetUs, 2_000_000);
      };
      rec.start(2000);
      this.screenRecorder = rec;
    } catch {
      // Screen capture recorder unsupported
    }
  }

  private startPcmCapture(): void {
    const ctx = this.opts.audioBus.ensureContext();
    this.sampleRate = ctx.sampleRate || 48_000;
    const tap = this.opts.audioBus.getRecordingTapNode();

    const bufferSize = 4096;
    const processor = ctx.createScriptProcessor(bufferSize, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    const flushThresholdSamples = Math.round(this.sampleRate * 2);

    processor.onaudioprocess = (ev) => {
      if (!this.active) return;
      const input = ev.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.pcmBuffer.push(copy);
      this.pcmSampleCount += copy.length;

      if (this.pcmSampleCount >= flushThresholdSamples) {
        this.flushPcmChunk();
      }
    };

    tap.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);

    this.pcmNode = processor;
    this.pcmSilentSink = silentGain;
  }

  private flushPcmChunk(): void {
    if (this.pcmSampleCount === 0) return;
    const merged = new Float32Array(this.pcmSampleCount);
    let offset = 0;
    for (const part of this.pcmBuffer) {
      merged.set(part, offset);
      offset += part.length;
    }
    const sampleCount = this.pcmSampleCount;
    const seq = this.pcmSeq++;
    const offsetUs = this.pcmChunkStartUs;
    const durationUs = Math.round((sampleCount / this.sampleRate) * 1_000_000);
    this.pcmChunkStartUs += durationUs;
    this.pcmBuffer = [];
    this.pcmSampleCount = 0;

    const pcmBytes = float32ToPcm16(merged);
    const p = (async () => {
      const sha256 = await sha256Hex(pcmBytes);
      const chunk: StoredChunk = {
        key: `${this.opts.sessionId}:${this.opts.peerId}:audio-wav:${seq}`,
        sessionId: this.opts.sessionId,
        peerId: this.opts.peerId,
        peerName: this.opts.peerName,
        trackKind: 'audio-wav',
        sequenceIndex: seq,
        mimeType: 'audio/pcm;bits=16',
        sampleRate: this.sampleRate,
        channels: 1,
        offsetUs,
        durationUs,
        byteLength: pcmBytes.byteLength,
        sha256,
        data: pcmBytes,
        syncStatus: 'local',
        createdAt: Date.now(),
      };
      await saveChunk(chunk);
      this.opts.onChunkSaved(chunk);
    })();
    this.pendingWrites.push(p);
  }

  private startVideoCapture(stream: MediaStream, videoBitsPerSecond: number): void {
    const videoOnly = new MediaStream(stream.getVideoTracks());
    this.videoMime = pickSupportedVideoMime(false);

    try {
      const rec = new MediaRecorder(videoOnly, {
        mimeType: this.videoMime,
        videoBitsPerSecond,
      });

      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        const seq = this.videoSeq++;
        const offsetUs = seq * 2_000_000;
        this.enqueueMediaBlobWrite(ev.data, 'video', seq, this.videoMime, offsetUs, 2_000_000);
      };

      rec.start(2000);
      this.videoRecorder = rec;
    } catch {
      const rec = new MediaRecorder(videoOnly);
      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return;
        const seq = this.videoSeq++;
        this.enqueueMediaBlobWrite(ev.data, 'video', seq, ev.data.type || 'video/webm', seq * 2_000_000, 2_000_000);
      };
      rec.start(2000);
      this.videoRecorder = rec;
    }
  }

  private enqueueMediaBlobWrite(
    blob: Blob,
    trackKind: 'video' | 'screen' | 'program',
    seq: number,
    mimeType: string,
    offsetUs: number,
    durationUs: number
  ): void {
    const p = (async () => {
      const data = await blob.arrayBuffer();
      const sha256 = await sha256Hex(data);
      const chunk: StoredChunk = {
        key: `${this.opts.sessionId}:${this.opts.peerId}:${trackKind}:${seq}`,
        sessionId: this.opts.sessionId,
        peerId: this.opts.peerId,
        peerName: this.opts.peerName,
        trackKind,
        sequenceIndex: seq,
        mimeType,
        offsetUs,
        durationUs,
        byteLength: data.byteLength,
        sha256,
        data,
        syncStatus: 'local',
        createdAt: Date.now(),
      };
      await saveChunk(chunk);
      this.opts.onChunkSaved(chunk);
    })();
    this.pendingWrites.push(p);
  }

  public async stop(): Promise<number> {
    if (!this.active) return 0;
    this.active = false;
    const totalDurationUs = Math.round((performance.now() - this.startPerfMs) * 1000);

    this.flushPcmChunk();
    if (this.pcmNode) {
      try {
        this.pcmNode.disconnect();
      } catch {
        // ignore
      }
      this.pcmNode = null;
    }
    if (this.pcmSilentSink) {
      try {
        this.pcmSilentSink.disconnect();
      } catch {
        // ignore
      }
      this.pcmSilentSink = null;
    }

    const stopRecorder = (rec: MediaRecorder | null) =>
      new Promise<void>((resolve) => {
        if (!rec || rec.state === 'inactive') {
          resolve();
          return;
        }
        const timer = setTimeout(() => resolve(), 1500);
        rec.onstop = () => {
          clearTimeout(timer);
          resolve();
        };
        try {
          rec.stop();
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });

    await Promise.all([
      stopRecorder(this.videoRecorder),
      stopRecorder(this.screenRecorder),
      stopRecorder(this.programRecorder),
    ]);
    this.videoRecorder = null;
    this.screenRecorder = null;
    this.programRecorder = null;

    await Promise.allSettled(this.pendingWrites);
    this.pendingWrites = [];
    return totalDurationUs;
  }
}
