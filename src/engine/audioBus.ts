import type { AudioEffectSettings, SoundPad } from '../core/types';
import { DEFAULT_AUDIO_EFFECTS } from '../stores/useEffectsStore';

export const DEFAULT_SOUND_PADS: SoundPad[] = [
  { id: 'pad-intro', label: 'Intro Sting', hotkey: '1', synthPreset: 'intro', volume: 0.75, durationSec: 1.4 },
  { id: 'pad-applause', label: 'Studio Applause', hotkey: '2', synthPreset: 'applause', volume: 0.65, durationSec: 1.8 },
  { id: 'pad-rimshot', label: 'Rimshot', hotkey: '3', synthPreset: 'rimshot', volume: 0.8, durationSec: 0.9 },
  { id: 'pad-whoosh', label: 'Transition Whoosh', hotkey: '4', synthPreset: 'whoosh', volume: 0.7, durationSec: 0.8 },
  { id: 'pad-bell', label: 'Chapter Bell', hotkey: '5', synthPreset: 'bell', volume: 0.7, durationSec: 1.2 },
  { id: 'pad-stinger', label: 'Outro Chord', hotkey: '6', synthPreset: 'stinger', volume: 0.75, durationSec: 1.5 },
];

interface RemoteAudioEntry {
  peerId: string;
  source: MediaStreamAudioSourceNode;
  /** Broadcast gain feeding Program Master and other guests' Mix-Minus buses */
  programGain: GainNode;
  /** Local Host headphone monitor gain (allows Solo cueing without disrupting live air) */
  monitorGain: GainNode;
  muted: boolean;
  volume: number;
}

/**
 * On-Device Web Audio Studio DSP & Host Mix-Minus Bus:
 *  - Local Mic DSP Chain: 80Hz High-Pass -> Adaptive Noise Gate -> Warmth + Voice Presence EQ -> Broadcast Compressor + Limiter
 *  - Raw XLR Bypass flattens all DSP for untouched studio recording
 *  - Host Mix-Minus Engine gives every Guest a dedicated audio return track containing (Host + Soundboard + Other Guests)
 *    with that Guest's own voice excluded so nobody ever hears self-echo!
 */
export class StudioAudioBus {
  private ctx: AudioContext | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private rawMicTap: GainNode | null = null;

  // On-device DSP nodes
  private highPass: BiquadFilterNode | null = null;
  private warmEq: BiquadFilterNode | null = null;
  private presenceEq: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private noiseGateGain: GainNode | null = null;
  private micMuteGain: GainNode | null = null;

  private padBus: GainNode | null = null;
  private mediaMonitorGain: GainNode | null = null;
  private mediaBroadcastGain: GainNode | null = null;
  private mediaElementSource: MediaElementAudioSourceNode | null = null;
  private attachedMediaEl: HTMLMediaElement | null = null;
  private analyser: AnalyserNode | null = null;
  private gateAnalyser: AnalyserNode | null = null;

  // Master broadcast bus (Host Mic + Soundboard + All Remote Guests -> Program Master / RTMP)
  private programMixDest: MediaStreamAudioDestinationNode | null = null;
  // Outbound local bus (Local Mic + Soundboard -> sent to Host when Guest, or mixed into Mix-Minus when Host)
  private outboundDest: MediaStreamAudioDestinationNode | null = null;

  private remoteInputs = new Map<string, RemoteAudioEntry>();
  private mixMinusDests = new Map<string, MediaStreamAudioDestinationNode>();
  private soloedPeerIds = new Set<string>();
  private pendingPeerMix = new Map<string, { muted: boolean; volume: number }>();

  private timeData = new Float32Array(1024);
  private gateData = new Float32Array(512);
  private effects: AudioEffectSettings = DEFAULT_AUDIO_EFFECTS;
  private mixSoundboardIntoRecording = false;
  private micMuted = false;
  private lastGateTarget: number | null = null;
  private gateTimer: ReturnType<typeof setInterval> | null = null;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 48_000 });
      this.ctx = ctx;

      this.rawMicTap = ctx.createGain();
      this.rawMicTap.gain.value = 1;

      this.highPass = ctx.createBiquadFilter();
      this.highPass.type = 'highpass';
      this.highPass.frequency.value = 80;
      this.highPass.Q.value = 0.707;

      this.warmEq = ctx.createBiquadFilter();
      this.warmEq.type = 'peaking';
      this.warmEq.frequency.value = 180;
      this.warmEq.Q.value = 1.0;
      this.warmEq.gain.value = 1.5;

      this.presenceEq = ctx.createBiquadFilter();
      this.presenceEq.type = 'peaking';
      this.presenceEq.frequency.value = 3200;
      this.presenceEq.Q.value = 1.1;
      this.presenceEq.gain.value = 2.5;

      this.compressor = ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -18;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3.5;
      this.compressor.attack.value = 0.008;
      this.compressor.release.value = 0.14;

      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1.5;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.002;
      this.limiter.release.value = 0.06;

      this.gateAnalyser = ctx.createAnalyser();
      this.gateAnalyser.fftSize = 512;
      this.gateData = new Float32Array(this.gateAnalyser.fftSize);

      this.noiseGateGain = ctx.createGain();
      this.noiseGateGain.gain.value = 1;

      this.micMuteGain = ctx.createGain();
      this.micMuteGain.gain.value = 1;

      this.padBus = ctx.createGain();
      this.padBus.gain.value = 0.85;

      this.mediaMonitorGain = ctx.createGain();
      this.mediaMonitorGain.gain.value = 0.85;

      this.mediaBroadcastGain = ctx.createGain();
      this.mediaBroadcastGain.gain.value = 0.85;

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.72;
      this.timeData = new Float32Array(this.analyser.fftSize);

      this.outboundDest = ctx.createMediaStreamDestination();
      this.programMixDest = ctx.createMediaStreamDestination();

      // Wire DSP chain: rawMicTap -> highPass -> gateAnalyser -> noiseGateGain -> warmEq -> presenceEq -> compressor -> limiter -> micMuteGain
      this.rawMicTap.connect(this.highPass);
      this.highPass.connect(this.gateAnalyser);
      this.highPass.connect(this.noiseGateGain);
      this.noiseGateGain.connect(this.warmEq);
      this.warmEq.connect(this.presenceEq);
      this.presenceEq.connect(this.compressor);
      this.compressor.connect(this.limiter);
      this.limiter.connect(this.micMuteGain);

      this.micMuteGain.connect(this.analyser);
      this.micMuteGain.connect(this.outboundDest);
      this.micMuteGain.connect(this.programMixDest);

      // Soundboard routes to local speakers, outbound call bus, and master program bus
      this.padBus.connect(ctx.destination);
      this.padBus.connect(this.outboundDest);
      this.padBus.connect(this.programMixDest);

      // Local Video & B-Roll media audio bus routes cleanly to monitor + broadcast master + mix-minus
      this.mediaMonitorGain.connect(ctx.destination);
      this.mediaBroadcastGain.connect(this.outboundDest);
      this.mediaBroadcastGain.connect(this.programMixDest);

      this.applyEffects(this.effects);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private syncNoiseGateTimer(): void {
    const shouldRun = Boolean(
      this.ctx &&
        this.micSource &&
        !this.micMuted &&
        !this.effects.rawBypass &&
        this.effects.noiseReduction !== 'off'
    );

    if (shouldRun) {
      if (!this.gateTimer) {
        // Adaptive smooth noise gate ticker (30Hz) — only active while mic is live and gate is enabled
        this.gateTimer = setInterval(() => this.stepNoiseGate(), 33);
      }
      return;
    }

    if (this.gateTimer) {
      clearInterval(this.gateTimer);
      this.gateTimer = null;
    }
    if (this.ctx && this.noiseGateGain && this.lastGateTarget !== 1) {
      this.noiseGateGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.02);
      this.lastGateTarget = 1;
    }
  }

  private stepNoiseGate(): void {
    if (!this.ctx || !this.gateAnalyser || !this.noiseGateGain) return;
    if (this.micMuted || !this.micSource || this.effects.rawBypass || this.effects.noiseReduction === 'off') {
      this.syncNoiseGateTimer();
      return;
    }

    this.gateAnalyser.getFloatTimeDomainData(this.gateData);
    let sumSq = 0;
    for (let i = 0; i < this.gateData.length; i++) {
      sumSq += this.gateData[i] * this.gateData[i];
    }
    const rms = Math.sqrt(sumSq / this.gateData.length);
    const db = rms < 0.0001 ? -80 : 20 * Math.log10(rms);

    const threshold =
      this.effects.noiseReduction === 'strong'
        ? Math.max(-44, this.effects.noiseGateThresholdDb + 6)
        : this.effects.noiseGateThresholdDb;

    const floorGain = this.effects.noiseReduction === 'strong' ? 0.04 : 0.18;
    const target = db >= threshold ? 1 : floorGain;
    if (target === this.lastGateTarget) return;

    const tc = target === 1 ? 0.012 : 0.14; // fast open, smooth gentle close
    this.noiseGateGain.gain.setTargetAtTime(target, this.ctx.currentTime, tc);
    this.lastGateTarget = target;
  }

  public applyEffects(next: AudioEffectSettings): void {
    this.effects = next;
    if (!this.ctx || !this.highPass || !this.warmEq || !this.presenceEq || !this.compressor) return;
    const now = this.ctx.currentTime;

    if (next.rawBypass) {
      this.highPass.frequency.setTargetAtTime(10, now, 0.02);
      this.warmEq.gain.setTargetAtTime(0, now, 0.02);
      this.presenceEq.gain.setTargetAtTime(0, now, 0.02);
      this.compressor.ratio.setTargetAtTime(1, now, 0.02);
      this.compressor.threshold.setTargetAtTime(0, now, 0.02);
      this.syncNoiseGateTimer();
      return;
    }

    this.highPass.frequency.setTargetAtTime(next.highPassEnabled ? 85 : 10, now, 0.02);
    this.warmEq.gain.setTargetAtTime(next.voiceClarityEq ? 1.6 : 0, now, 0.02);
    this.presenceEq.gain.setTargetAtTime(next.voiceClarityEq ? 2.6 : 0, now, 0.02);
    this.compressor.ratio.setTargetAtTime(next.autoLevelCompressor ? 3.5 : 1, now, 0.02);
    this.compressor.threshold.setTargetAtTime(next.autoLevelCompressor ? -18 : 0, now, 0.02);
    this.syncNoiseGateTimer();
  }

  public attachMicrophone(stream: MediaStream | null): void {
    const ctx = this.ensureContext();
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }

    if (!stream || stream.getAudioTracks().length === 0) {
      this.syncNoiseGateTimer();
      return;
    }
    const audioOnly = new MediaStream(stream.getAudioTracks());
    this.micSource = ctx.createMediaStreamSource(audioOnly);
    this.micSource.connect(this.rawMicTap!);
    this.syncNoiseGateTimer();
  }

  public setMicMuted(muted: boolean): void {
    this.micMuted = muted;
    if (this.micMuteGain && this.ctx) {
      this.micMuteGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.015);
    }
    this.syncNoiseGateTimer();
  }

  public setMixSoundboardIntoRecording(mix: boolean): void {
    this.mixSoundboardIntoRecording = mix;
  }

  /**
   * Attaches the Local Video & B-Roll <video> element into StudioAudioBus so clip audio mixes
   * cleanly into Host speakers, Program Master / RTMP, and every Guest's Mix-Minus return bus.
   */
  public attachMediaElement(el: HTMLMediaElement | null): void {
    if (!el) {
      if (this.mediaElementSource) {
        try {
          this.mediaElementSource.disconnect();
        } catch {
          // ignore
        }
        this.mediaElementSource = null;
      }
      this.attachedMediaEl = null;
      return;
    }

    if (this.attachedMediaEl === el && this.mediaElementSource) {
      this.ensureContext();
      return;
    }

    const ctx = this.ensureContext();
    if (this.mediaElementSource) {
      try {
        this.mediaElementSource.disconnect();
      } catch {
        // ignore
      }
      this.mediaElementSource = null;
    }

    try {
      const source = ctx.createMediaElementSource(el);
      if (this.mediaMonitorGain) source.connect(this.mediaMonitorGain);
      if (this.mediaBroadcastGain) source.connect(this.mediaBroadcastGain);
      this.mediaElementSource = source;
      this.attachedMediaEl = el;
    } catch {
      // Fallback if element was already bound to another context
    }
  }

  public setMediaPlaybackAudio(opts: {
    volume: number;
    muted: boolean;
    mixToBroadcast: boolean;
  }): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const clampedVol = Math.max(0, Math.min(1, opts.volume));
    const monitorGain = opts.muted ? 0 : clampedVol;
    const broadcastGain = opts.muted || !opts.mixToBroadcast ? 0 : clampedVol;
    this.mediaMonitorGain?.gain.setTargetAtTime(monitorGain, now, 0.015);
    this.mediaBroadcastGain?.gain.setTargetAtTime(broadcastGain, now, 0.015);
  }

  public getOutboundAudioTrack(): MediaStreamTrack | null {
    this.ensureContext();
    return this.outboundDest?.stream.getAudioTracks()[0] || null;
  }

  /**
   * Returns mixed broadcast master audio (Host + Soundboard + all connected Guests)
   * used for 1080p Program Master Recording and RTMP Multistream output.
   */
  public getProgramMasterAudioTrack(): MediaStreamTrack | null {
    this.ensureContext();
    return this.programMixDest?.stream.getAudioTracks()[0] || null;
  }

  /**
   * Registers a connected Guest's audio stream into the Host's Program Master,
   * Host headphone monitor (with Solo cueing support), and every OTHER guest's Mix-Minus bus.
   */
  public registerRemotePeerAudio(peerId: string, stream: MediaStream): void {
    const ctx = this.ensureContext();
    this.unregisterRemotePeerAudio(peerId);
    if (stream.getAudioTracks().length === 0) return;

    const audioOnly = new MediaStream(stream.getAudioTracks());
    const source = ctx.createMediaStreamSource(audioOnly);
    const programGain = ctx.createGain();
    const monitorGain = ctx.createGain();

    const preset = this.pendingPeerMix.get(peerId);
    const muted = preset?.muted ?? false;
    const volume = preset?.volume ?? 1;

    source.connect(programGain);
    source.connect(monitorGain);

    // Route monitorGain to Host's local speakers/headphones
    monitorGain.connect(ctx.destination);

    // Route programGain to Program Master & RTMP
    if (this.programMixDest) {
      programGain.connect(this.programMixDest);
    }

    // Route programGain into every OTHER guest's mix-minus bus (excluding self!)
    for (const [otherPeerId, dest] of this.mixMinusDests.entries()) {
      if (otherPeerId !== peerId) {
        programGain.connect(dest);
      }
    }

    const entry: RemoteAudioEntry = {
      peerId,
      source,
      programGain,
      monitorGain,
      muted,
      volume,
    };
    this.remoteInputs.set(peerId, entry);
    this.applyRemoteEntryGains(entry);
  }

  public setRemotePeerMix(peerId: string, mix: { muted: boolean; volume: number }): void {
    const clampedVol = Math.max(0, Math.min(2, mix.volume));
    this.pendingPeerMix.set(peerId, { muted: mix.muted, volume: clampedVol });
    const entry = this.remoteInputs.get(peerId);
    if (!entry) return;
    entry.muted = mix.muted;
    entry.volume = clampedVol;
    this.applyRemoteEntryGains(entry);
  }

  public setSoloPeerIds(peerIds: string[]): void {
    this.soloedPeerIds = new Set(peerIds);
    for (const entry of this.remoteInputs.values()) {
      this.applyRemoteEntryGains(entry);
    }
  }

  private applyRemoteEntryGains(entry: RemoteAudioEntry): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const broadcastLevel = entry.muted ? 0 : entry.volume;
    entry.programGain.gain.setTargetAtTime(broadcastLevel, now, 0.015);

    const hasSolo = this.soloedPeerIds.size > 0;
    const monitorLevel = hasSolo
      ? this.soloedPeerIds.has(entry.peerId)
        ? Math.max(0.25, entry.volume)
        : 0
      : broadcastLevel;
    entry.monitorGain.gain.setTargetAtTime(monitorLevel, now, 0.015);
  }

  public unregisterRemotePeerAudio(peerId: string): void {
    const existing = this.remoteInputs.get(peerId);
    if (existing) {
      try {
        existing.source.disconnect();
        existing.programGain.disconnect();
        existing.monitorGain.disconnect();
      } catch {
        // ignore
      }
      this.remoteInputs.delete(peerId);
    }
    this.mixMinusDests.delete(peerId);
  }

  /**
   * Returns a dedicated Mix-Minus audio track for a specific Guest
   * (Host Mic + Soundboard + All OTHER Guests, excluding `forPeerId` to prevent echo).
   */
  public getMixMinusTrackForPeer(forPeerId: string): MediaStreamTrack | null {
    const ctx = this.ensureContext();
    let dest = this.mixMinusDests.get(forPeerId);
    if (!dest) {
      dest = ctx.createMediaStreamDestination();
      if (this.micMuteGain) this.micMuteGain.connect(dest);
      if (this.padBus) this.padBus.connect(dest);
      if (this.mediaBroadcastGain) this.mediaBroadcastGain.connect(dest);
      for (const [otherId, entry] of this.remoteInputs.entries()) {
        if (otherId !== forPeerId) {
          entry.programGain.connect(dest);
        }
      }
      this.mixMinusDests.set(forPeerId, dest);
    }
    return dest.stream.getAudioTracks()[0] || null;
  }

  /**
   * Returns the AudioNode to tap for local 48kHz lossless PCM WAV recording.
   * Respects `applyToWavIso` (raw untouched mic vs. enhanced DSP voice) and optional soundboard mix.
   */
  public getRecordingTapNode(): AudioNode {
    const ctx = this.ensureContext();
    const voiceSource = this.effects.applyToWavIso ? this.micMuteGain! : this.rawMicTap!;
    if (this.mixSoundboardIntoRecording) {
      const merger = ctx.createGain();
      voiceSource.connect(merger);
      this.padBus?.connect(merger);
      return merger;
    }
    return voiceSource;
  }

  public getAudioLevelDb(): number {
    if (!this.analyser) return -60;
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sumSq = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      sumSq += this.timeData[i] * this.timeData[i];
    }
    const rms = Math.sqrt(sumSq / this.timeData.length);
    if (rms < 0.0005) return -60;
    const db = 20 * Math.log10(rms);
    return Math.max(-60, Math.min(0, db));
  }

  public playCalibrationChime(): void {
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const notes = [440, 659.25, 880];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.0001, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.38);
    });
  }

  public async decodeCustomAudio(file: File): Promise<AudioBuffer> {
    const ctx = this.ensureContext();
    const arr = await file.arrayBuffer();
    return ctx.decodeAudioData(arr);
  }

  public triggerPad(pad: SoundPad): void {
    const ctx = this.ensureContext();
    const dest = this.padBus || ctx.destination;
    const now = ctx.currentTime;

    if (pad.customBuffer) {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = pad.customBuffer;
      gain.gain.value = pad.volume;
      src.connect(gain);
      gain.connect(dest);
      src.start(now);
      return;
    }

    const masterGain = ctx.createGain();
    masterGain.gain.value = pad.volume * 0.35;
    masterGain.connect(dest);

    switch (pad.synthPreset) {
      case 'intro': {
        [293.66, 349.23, 440.0, 523.25, 659.25].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.06);
          g.gain.setValueAtTime(0.001, now + idx * 0.06);
          g.gain.exponentialRampToValueAtTime(0.28, now + idx * 0.06 + 0.05);
          g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(now + idx * 0.06);
          osc.stop(now + 1.4);
        });
        break;
      }
      case 'applause': {
        const length = Math.floor(ctx.sampleRate * 1.8);
        const buf = ctx.createBuffer(1, length, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < length; i++) {
          const env = Math.sin((i / length) * Math.PI);
          const clapMod = 0.65 + 0.35 * Math.sin(i / 480);
          ch[i] = (Math.random() * 2 - 1) * env * clapMod;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1400;
        bp.Q.value = 0.9;
        noise.connect(bp);
        bp.connect(masterGain);
        noise.start(now);
        break;
      }
      case 'rimshot': {
        const kick = (time: number, fStart: number, fEnd: number) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.frequency.setValueAtTime(fStart, time);
          osc.frequency.exponentialRampToValueAtTime(fEnd, time + 0.12);
          g.gain.setValueAtTime(0.7, time);
          g.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(time);
          osc.stop(time + 0.15);
        };
        kick(now, 175, 65);
        kick(now + 0.18, 130, 52);
        const len = Math.floor(ctx.sampleRate * 0.45);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.12));
        }
        const hat = ctx.createBufferSource();
        hat.buffer = buf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 5500;
        hat.connect(hp);
        hp.connect(masterGain);
        hat.start(now + 0.34);
        break;
      }
      case 'whoosh': {
        const len = Math.floor(ctx.sampleRate * 0.8);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          d[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(220, now);
        filter.frequency.exponentialRampToValueAtTime(2400, now + 0.4);
        filter.frequency.exponentialRampToValueAtTime(280, now + 0.8);
        filter.Q.value = 2.4;
        src.connect(filter);
        filter.connect(masterGain);
        src.start(now);
        break;
      }
      case 'bell': {
        [1046.5, 2093.0, 3135.96].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);
          g.gain.setValueAtTime(0.45 / (idx + 1), now);
          g.gain.exponentialRampToValueAtTime(0.0005, now + 1.15);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(now);
          osc.stop(now + 1.2);
        });
        break;
      }
      default: {
        [196.0, 246.94, 293.66, 369.99, 493.88].forEach((freq) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          g.gain.setValueAtTime(0.001, now);
          g.gain.exponentialRampToValueAtTime(0.22, now + 0.08);
          g.gain.exponentialRampToValueAtTime(0.0008, now + 1.45);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(now);
          osc.stop(now + 1.5);
        });
      }
    }
  }

  public dispose(): void {
    if (this.gateTimer) {
      clearInterval(this.gateTimer);
      this.gateTimer = null;
    }
    this.micSource = null;
    if (this.mediaElementSource) {
      try {
        this.mediaElementSource.disconnect();
      } catch {
        // ignore
      }
      this.mediaElementSource = null;
    }
    this.attachedMediaEl = null;
    this.lastGateTarget = null;
    for (const id of Array.from(this.remoteInputs.keys())) {
      this.unregisterRemotePeerAudio(id);
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
