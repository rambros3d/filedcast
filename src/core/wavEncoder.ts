/**
 * Lossless 48kHz 16-bit Signed Little-Endian PCM WAV Encoder.
 * Captures raw PCM samples directly from the Web Audio graph, completely bypassing
 * lossy WebRTC / Opus voice compression for Riverside-grade local audio masters.
 */

export function float32ToPcm16(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(i * 2, int16, true);
  }
  return buffer;
}

export function buildWavHeader(
  pcmDataByteLength: number,
  sampleRate = 48_000,
  numChannels = 1,
  bitsPerSample = 16
): ArrayBuffer {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmDataByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM format chunk size
  view.setUint16(20, 1, true); // AudioFormat 1 = uncompressed PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmDataByteLength, true);

  return header;
}

export function assembleWavBlob(
  pcmChunks: ArrayBuffer[],
  sampleRate = 48_000,
  numChannels = 1
): Blob {
  const totalBytes = pcmChunks.reduce((acc, buf) => acc + buf.byteLength, 0);
  const header = buildWavHeader(totalBytes, sampleRate, numChannels, 16);
  return new Blob([header, ...pcmChunks], { type: 'audio/wav' });
}
