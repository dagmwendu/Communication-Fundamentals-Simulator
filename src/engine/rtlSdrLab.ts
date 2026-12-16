/**
 * Flexible RTL-SDR Laboratory — Pure DSP Engine
 *
 * Strictly TWO operating modes:
 *   1. 'live'     — Real physical RTL-SDR I/Q delivered via native local Python service (IQB2 binary WS)
 *   2. 'recorded' — Real GNU Radio float32 interleaved I/Q (.cfile) + honest metadata JSON
 *
 * Contains ZERO synthetic mode, ZERO fake stations, ZERO fabricated audio/waterfall data.
 */

export type SdrLabMode = 'live' | 'recorded';

export type LiveArchId =
  | 'staged-ddc'
  | 'freq-xlating-fir'
  | 'direct-centered'
  | 'rational-resampler'
  | 'wideband-monitor'
  | 'custom-chain';

export type FirWindowKind = 'hamming' | 'hann' | 'blackman' | 'rectangular';
export type DeemphasisKind = '50us' | '75us' | 'off';

export type CustomBlockKind =
  | 'dc_block'
  | 'nco_mix'
  | 'lpf_fir'
  | 'decimate'
  | 'freq_xlating_fir'
  | 'rational_resample'
  | 'gain';

export interface CustomBlockSpec {
  id: string;
  kind: CustomBlockKind;
  label: string;
  freqOffsetHz?: number;
  cutoffHz?: number;
  transitionHz?: number;
  window?: FirWindowKind;
  decimation?: number;
  interp?: number;
  gainDb?: number;
}

export interface LiveFrontEndConfig {
  archId: LiveArchId;
  centerFreqHz: number;
  sampleRateHz: number;
  gainDb: number;
  digitalOffsetHz: number;
  lpfCutoffHz: number;
  lpfTransitionHz: number;
  lpfWindow: FirWindowKind;
  decimation: number;
  rationalInterp: number;
  rationalDecim: number;
  enableDcBlock: boolean;
  customChain: CustomBlockSpec[];
}

export interface SavedLabProfile {
  id: string;
  name: string;
  updatedAtIso: string;
  frontEnd: LiveFrontEndConfig;
  wbfm: WbfmConfig;
}

export interface WbfmConfig {
  digitalCorrectionHz: number;
  enableDcBlock: boolean;
  enableExtraNarrowFilter: boolean;
  extraNarrowCutoffHz: number;
  audioLpfCutoffHz: number;
  audioLpfTransitionHz: number;
  audioGainDb: number;
  audioSampleRateHz: number;
  stereoMode: 'auto' | 'force-mono';
  deemphasis: DeemphasisKind;
  pilotSnrThresholdDb: number;
  pllLoopBwHz: number;
}

export const DEFAULT_CUSTOM_CHAIN: CustomBlockSpec[] = [
  { id: 'b1', kind: 'dc_block', label: 'DC Blocker' },
  { id: 'b2', kind: 'nco_mix', label: 'NCO + Mixer', freqOffsetHz: 0 },
  { id: 'b3', kind: 'lpf_fir', label: 'Complex LPF FIR', cutoffHz: 100_000, transitionHz: 30_000, window: 'hamming' },
  { id: 'b4', kind: 'decimate', label: 'Decimator', decimation: 10 },
];

export const DEFAULT_LIVE_CONFIG: LiveFrontEndConfig = {
  archId: 'staged-ddc',
  centerFreqHz: 102_100_000,
  sampleRateHz: 2_400_000,
  gainDb: 35,
  digitalOffsetHz: 0,
  lpfCutoffHz: 100_000,
  lpfTransitionHz: 30_000,
  lpfWindow: 'hamming',
  decimation: 10,
  rationalInterp: 1,
  rationalDecim: 10,
  enableDcBlock: true,
  customChain: DEFAULT_CUSTOM_CHAIN,
};

export const DEFAULT_WBFM_CONFIG: WbfmConfig = {
  digitalCorrectionHz: 0,
  enableDcBlock: true,
  enableExtraNarrowFilter: false,
  extraNarrowCutoffHz: 95_000,
  audioLpfCutoffHz: 15_000,
  audioLpfTransitionHz: 3_000,
  audioGainDb: 0,
  audioSampleRateHz: 48_000,
  stereoMode: 'auto',
  deemphasis: '50us',
  pilotSnrThresholdDb: 8,
  pllLoopBwHz: 45,
};

export interface LiveArchDescriptor {
  id: LiveArchId;
  name: string;
  shortName: string;
  summary: string;
  chainLabel: string;
  relativeCpu: string;
  bestFor: string;
}

export const LIVE_ARCHITECTURES: LiveArchDescriptor[] = [
  {
    id: 'staged-ddc',
    name: 'Staged Digital Downconverter',
    shortName: 'Staged DDC',
    summary: 'Explicit NCO, complex mixer, Hamming/windowed complex LPF FIR, and decimator stages.',
    chainLabel: 'NCO -> Mix -> Complex LPF -> Decimate',
    relativeCpu: 'High (full-rate FIR)',
    bestFor: 'Inspecting each textbook DDC stage independently.',
  },
  {
    id: 'freq-xlating-fir',
    name: 'Frequency-Translating FIR',
    shortName: 'Freq-Xlating FIR',
    summary: 'Fused complex-modulated FIR evaluated only at output indices (matches GNU Radio freq_xlating_fir_filter).',
    chainLabel: 'Fused Mix+FIR+Decimate',
    relativeCpu: 'Low (1/M rate)',
    bestFor: 'Efficient real-time single-station extraction from wideband I/Q.',
  },
  {
    id: 'direct-centered',
    name: 'Direct Centered Capture',
    shortName: 'Direct Centered',
    summary: 'Minimal fine-tune shift, direct anti-alias LPF, and integer decimation for on-frequency tuning.',
    chainLabel: 'Fine Tune -> LPF -> Decimate',
    relativeCpu: 'Medium',
    bestFor: 'Low-complexity centered reception (beware 0 Hz DC spike).',
  },
  {
    id: 'rational-resampler',
    name: 'Polyphase Rational Resampler',
    shortName: 'Rational L/M',
    summary: 'Anti-alias/anti-imaging FIR with polyphase L/M rational resampling to reach arbitrary FM rates.',
    chainLabel: 'Shift -> Anti-Alias FIR -> L/M Polyphase',
    relativeCpu: 'Low-Medium',
    bestFor: 'Non-integer sample-rate conversions (e.g., 1.024 MS/s -> 240 kS/s).',
  },
  {
    id: 'wideband-monitor',
    name: 'Wideband Monitor + Channel Tap',
    shortName: 'Wideband Tap',
    summary: 'Preserves full-band spectrum/waterfall for visual tuning while extracting one offset channel.',
    chainLabel: 'Full FFT Bus + Offset Tap -> LPF -> Decimate',
    relativeCpu: 'Medium-High',
    bestFor: 'Observing adjacent FM stations and picking an offset dynamically.',
  },
  {
    id: 'custom-chain',
    name: 'Custom Block Chain',
    shortName: 'Custom Chain',
    summary: 'User-ordered DSP pipeline with real-time sample-rate propagation and Nyquist validation.',
    chainLabel: 'User-defined blocks',
    relativeCpu: 'Depends on chain',
    bestFor: 'Experimenting with block order, aliasing, and filter placement.',
  },
];

// ---------------------------------------------------------------------------
// IQB2 Binary WebSocket Frame Decoder (40-byte little-endian header)
// ---------------------------------------------------------------------------

export const IQB2_MAGIC = 'IQB2';
export const IQB2_VERSION = 2;
export const IQB2_HEADER_BYTES = 40;
export const IQB2_FMT_UINT8_IQ = 1;
export const IQB2_FMT_COMPLEX_F32_LE = 2;

export const IQB2_FLAG_OVERFLOW = 1 << 0;
export const IQB2_FLAG_DIRECT_SAMPLING = 1 << 1;
export const IQB2_FLAG_CLIPPING = 1 << 2;
export const IQB2_FLAG_CONFIG_CHANGED = 1 << 3;

export interface Iqb2Frame {
  version: number;
  sampleFormat: number;
  seq: number;
  flags: number;
  overflow: boolean;
  directSampling: boolean;
  clipping: boolean;
  configChanged: boolean;
  centerFreqHz: number;
  sampleRateHz: number;
  chunkSamples: number;
  configId: number;
  droppedTotal: number;
  i: Float32Array;
  q: Float32Array;
}

export function uint8IqToComplexFloat32(bytes: Uint8Array): {
  i: Float32Array;
  q: Float32Array;
  clipCount: number;
} {
  const count = Math.floor(bytes.length / 2);
  const i = new Float32Array(count);
  const q = new Float32Array(count);
  let clipCount = 0;
  for (let n = 0; n < count; n++) {
    const bi = bytes[n * 2];
    const bq = bytes[n * 2 + 1];
    if (bi === 0 || bi === 255 || bq === 0 || bq === 255) clipCount++;
    i[n] = (bi - 127.5) / 127.5;
    q[n] = (bq - 127.5) / 127.5;
  }
  return { i, q, clipCount };
}

export function decodeIqb2BinaryFrame(buffer: ArrayBuffer): Iqb2Frame {
  if (buffer.byteLength < IQB2_HEADER_BYTES) {
    throw new Error(`IQB2 frame too short: ${buffer.byteLength} bytes (expected >= ${IQB2_HEADER_BYTES})`);
  }
  const view = new DataView(buffer);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );
  if (magic !== IQB2_MAGIC) {
    throw new Error(`Invalid IQB2 magic "${magic}"`);
  }
  const version = view.getUint16(4, true);
  if (version !== IQB2_VERSION) {
    throw new Error(`Unsupported IQB2 version ${version} (expected ${IQB2_VERSION})`);
  }
  const sampleFormat = view.getUint16(6, true);
  const seq = view.getUint32(8, true);
  const flags = view.getUint32(12, true);
  const centerLow = view.getUint32(16, true);
  const centerHigh = view.getUint32(20, true);
  const centerFreqHz = centerLow + centerHigh * 4_294_967_296;
  const sampleRateHz = view.getUint32(24, true);
  const chunkSamples = view.getUint32(28, true);
  const configId = view.getUint32(32, true);
  const droppedTotal = view.getUint32(36, true);

  const payloadBytes = buffer.byteLength - IQB2_HEADER_BYTES;
  let i: Float32Array;
  let q: Float32Array;

  if (sampleFormat === IQB2_FMT_UINT8_IQ) {
    const expected = chunkSamples * 2;
    if (payloadBytes < expected) {
      throw new Error(`IQB2 uint8 payload truncated: ${payloadBytes} < ${expected}`);
    }
    const raw = new Uint8Array(buffer, IQB2_HEADER_BYTES, expected);
    const converted = uint8IqToComplexFloat32(raw);
    i = converted.i;
    q = converted.q;
  } else if (sampleFormat === IQB2_FMT_COMPLEX_F32_LE) {
    const expected = chunkSamples * 8;
    if (payloadBytes < expected) {
      throw new Error(`IQB2 float32 payload truncated: ${payloadBytes} < ${expected}`);
    }
    i = new Float32Array(chunkSamples);
    q = new Float32Array(chunkSamples);
    for (let n = 0; n < chunkSamples; n++) {
      const off = IQB2_HEADER_BYTES + n * 8;
      i[n] = view.getFloat32(off, true);
      q[n] = view.getFloat32(off + 4, true);
    }
  } else {
    throw new Error(`Unsupported IQB2 sampleFormat ${sampleFormat}`);
  }

  return {
    version,
    sampleFormat,
    seq,
    flags,
    overflow: (flags & IQB2_FLAG_OVERFLOW) !== 0,
    directSampling: (flags & IQB2_FLAG_DIRECT_SAMPLING) !== 0,
    clipping: (flags & IQB2_FLAG_CLIPPING) !== 0,
    configChanged: (flags & IQB2_FLAG_CONFIG_CHANGED) !== 0,
    centerFreqHz,
    sampleRateHz,
    chunkSamples,
    configId,
    droppedTotal,
    i,
    q,
  };
}

// ---------------------------------------------------------------------------
// Recording Metadata & CFile Binary Validator
// ---------------------------------------------------------------------------

export interface RecordingMeta {
  recording?: {
    filename?: string;
    format?: string;
    iqOrdering?: string;
    endianness?: string;
    formatVerification?: string;
    centerFrequencyHz?: number;
    hardwareSampleRateHz?: number;
    fileSampleRateHz?: number;
    sampleRateSource?: string;
    rfGainDb?: number | null;
    ppm?: number | null;
    source?: string;
    captureSoftware?: string;
  };
  channelFilter?: {
    type?: string;
    inputSampleRateHz?: number;
    cutoffFrequencyHz?: number;
    cutoffDefinition?: string;
    transitionWidthHz?: number;
    window?: string;
    decimation?: number;
    gain?: number;
    outputSampleRateHz?: number;
    alreadyApplied?: boolean;
    tapCount?: number | null;
  };
  fileSink?: {
    position?: string;
    sampleRateHz?: number;
    filterAlreadyApplied?: boolean;
    decimationAlreadyApplied?: boolean;
    appendMode?: boolean;
    unbuffered?: boolean;
  };
  captureStatistics?: {
    fileSizeBytes?: number | null;
    complexSampleCount?: number | null;
    durationSeconds?: number | null;
    sha256?: string | null;
    [key: string]: number | string | null | undefined;
  };
  // Legacy flat aliases kept optional for backwards compatibility
  id?: string;
  title?: string;
  file?: string;
  centerFreqHz?: number;
  captureSampleRateHz?: number;
  recordedSampleRateHz?: number;
  sha256?: string | null;
  [key: string]: unknown;
}

export interface CFileStatistics {
  byteLength: number;
  complexSamples: number;
  durationSec: number;
  nonFiniteCount: number;
  iMin: number;
  iMax: number;
  iMean: number;
  qMin: number;
  qMax: number;
  qMean: number;
  dcMagnitude: number;
  iqRms: number;
  magMin: number;
  magP50: number;
  magP95: number;
  magP99: number;
  magMax: number;
  clippingCount: number;
  clippingPct: number;
  sha256Hex: string;
}

export interface CFileValidationResult {
  ok: boolean;
  error?: string;
  warnings: string[];
  stats?: CFileStatistics;
  i?: Float32Array;
  q?: Float32Array;
}

/**
 * Pure-JS SHA-256 so file integrity hashes work identically in Node.js,
 * HTTPS, and insecure HTTP localhost contexts.
 */
export function sha256HexSync(data: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));

  const len = data.length;
  const bitLenHi = Math.floor((len * 8) / 0x1_0000_0000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(off + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

function looksLikeHtmlFallback(bytes: Uint8Array, contentType?: string | null): boolean {
  const headLen = Math.min(bytes.length, 64);
  let head = '';
  let hasNull = false;
  for (let i = 0; i < headLen; i++) {
    const ch = bytes[i];
    if (ch === 0) {
      hasNull = true;
      break;
    }
    head += String.fromCharCode(ch);
  }
  if (!hasNull) {
    const trimmed = head.trimStart().toLowerCase();
    if (
      trimmed.startsWith('<!doctype html') ||
      trimmed.startsWith('<html') ||
      trimmed.startsWith('<head') ||
      trimmed.startsWith('<body') ||
      trimmed.startsWith('<!--')
    ) {
      return true;
    }
  }
  // Only trust Content-Type: text/html alone when payload is small or not clearly binary float32
  if (contentType && contentType.toLowerCase().includes('text/html') && !hasNull && bytes.length < 16_384) {
    return true;
  }
  return false;
}

export function validateAndParseCFile(
  buffer: ArrayBuffer,
  sampleRateHz: number,
  options?: { contentType?: string | null; expectedSha256?: string | null; computeHash?: boolean },
): CFileValidationResult {
  const warnings: string[] = [];
  const bytes = new Uint8Array(buffer);

  if (bytes.byteLength === 0) {
    return { ok: false, error: 'Recording file is empty (0 bytes).', warnings };
  }
  if (looksLikeHtmlFallback(bytes, options?.contentType)) {
    return {
      ok: false,
      error: 'Received HTML instead of binary I/Q data (SPA fallback — recording file is missing at that URL).',
      warnings,
    };
  }
  if (bytes.byteLength % 8 !== 0) {
    return {
      ok: false,
      error: `Invalid complex float32 byte length (${bytes.byteLength} bytes is not divisible by 8).`,
      warnings,
    };
  }
  if (!(sampleRateHz > 0) || !Number.isFinite(sampleRateHz)) {
    return { ok: false, error: `Invalid sample rate: ${sampleRateHz} Hz.`, warnings };
  }

  const complexSamples = bytes.byteLength / 8;
  const view = new DataView(buffer);
  const i = new Float32Array(complexSamples);
  const q = new Float32Array(complexSamples);

  let nonFiniteCount = 0;
  let iMin = Infinity, iMax = -Infinity, iSum = 0;
  let qMin = Infinity, qMax = -Infinity, qSum = 0;
  let powerSum = 0;
  let magMin = Infinity, magMax = -Infinity;
  let clippingCount = 0;

  // Reservoir-style strided sample for percentiles to keep memory/time fast on large files
  const maxPctSamples = Math.min(complexSamples, 16_384);
  const stride = Math.max(1, Math.floor(complexSamples / maxPctSamples));
  const magSample: number[] = [];

  for (let n = 0; n < complexSamples; n++) {
    const iv = view.getFloat32(n * 8, true);
    const qv = view.getFloat32(n * 8 + 4, true);
    i[n] = iv;
    q[n] = qv;
    if (!Number.isFinite(iv) || !Number.isFinite(qv)) {
      nonFiniteCount++;
      continue;
    }
    if (iv < iMin) iMin = iv;
    if (iv > iMax) iMax = iv;
    if (qv < qMin) qMin = qv;
    if (qv > qMax) qMax = qv;
    iSum += iv;
    qSum += qv;
    const p = iv * iv + qv * qv;
    powerSum += p;
    const m = Math.sqrt(p);
    if (m < magMin) magMin = m;
    if (m > magMax) magMax = m;
    if (Math.abs(iv) >= 0.999 || Math.abs(qv) >= 0.999) clippingCount++;
    if (n % stride === 0) magSample.push(m);
  }

  const finiteCount = complexSamples - nonFiniteCount;
  if (finiteCount === 0) {
    return { ok: false, error: 'All samples in recording are NaN or Infinity.', warnings };
  }
  if (nonFiniteCount > 0) {
    warnings.push(`${nonFiniteCount} non-finite sample(s) detected and excluded from statistics.`);
  }

  const iMean = iSum / finiteCount;
  const qMean = qSum / finiteCount;
  const dcMagnitude = Math.hypot(iMean, qMean);
  const iqRms = Math.sqrt(powerSum / finiteCount);
  const clippingPct = (clippingCount / finiteCount) * 100;

  if (magMax > 1.5) {
    warnings.push(`Peak magnitude ${magMax.toFixed(2)} exceeds normalized ±1.0 range (check GNU Radio scaling).`);
  }
  if (clippingPct > 0.5) {
    warnings.push(`Possible clipping: ${clippingPct.toFixed(2)}% of samples reach |I| or |Q| >= 0.999.`);
  }
  if (dcMagnitude > 0.05) {
    warnings.push(`Noticeable DC offset (${dcMagnitude.toFixed(4)}). Consider enabling DC blocker.`);
  }

  magSample.sort((a, b) => a - b);
  const pickPct = (p: number) =>
    magSample.length === 0 ? 0 : magSample[Math.min(magSample.length - 1, Math.floor(p * magSample.length))];

  const shouldHash = options?.computeHash !== false && bytes.byteLength <= 64 * 1024 * 1024;
  const sha256Hex = shouldHash ? sha256HexSync(bytes) : '(skipped > 64 MB)';

  if (
    options?.expectedSha256 &&
    shouldHash &&
    options.expectedSha256.toLowerCase() !== sha256Hex.toLowerCase()
  ) {
    warnings.push('Computed SHA-256 does not match metadata sha256 field.');
  }

  return {
    ok: true,
    warnings,
    i,
    q,
    stats: {
      byteLength: bytes.byteLength,
      complexSamples,
      durationSec: complexSamples / sampleRateHz,
      nonFiniteCount,
      iMin,
      iMax,
      iMean,
      qMin,
      qMax,
      qMean,
      dcMagnitude,
      iqRms,
      magMin,
      magP50: pickPct(0.5),
      magP95: pickPct(0.95),
      magP99: pickPct(0.99),
      magMax,
      clippingCount,
      clippingPct,
      sha256Hex,
    },
  };
}

// ---------------------------------------------------------------------------
// Common Complex-I/Q Interface
// ---------------------------------------------------------------------------

export interface NormalizedIqBuffer {
  source: SdrLabMode;
  i: Float32Array;
  q: Float32Array;
  sampleRateHz: number;
  centerFreqHz: number;
  alreadyChannelFiltered: boolean;
  alreadyDecimated: boolean;
  originalCaptureRateHz?: number;
  decimationApplied?: number;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Window Functions & Radix-2 FFT
// ---------------------------------------------------------------------------

export function buildWindow(length: number, kind: FirWindowKind): Float32Array {
  const w = new Float32Array(length);
  if (length <= 1) {
    w.fill(1);
    return w;
  }
  const nm1 = length - 1;
  for (let n = 0; n < length; n++) {
    const r = (2 * Math.PI * n) / nm1;
    if (kind === 'hamming') {
      w[n] = 0.54 - 0.46 * Math.cos(r);
    } else if (kind === 'hann') {
      w[n] = 0.5 - 0.5 * Math.cos(r);
    } else if (kind === 'blackman') {
      w[n] = 0.42 - 0.5 * Math.cos(r) + 0.08 * Math.cos(2 * r);
    } else {
      w[n] = 1.0;
    }
  }
  return w;
}

export function fftInPlace(re: Float32Array, im: Float32Array, inverse = false): void {
  const n = re.length;
  if (n <= 1 || (n & (n - 1)) !== 0) {
    throw new Error(`FFT size must be a power of 2 (got ${n})`);
  }
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

export interface SpectrumResult {
  freqHz: Float32Array;
  magDb: Float32Array;
  peakFreqHz: number;
  peakDb: number;
  noiseFloorDb: number;
}

export function computeComplexSpectrumDb(
  iSig: Float32Array,
  qSig: Float32Array,
  sampleRateHz: number,
  fftSize = 1024,
  windowKind: FirWindowKind = 'hann',
  centerOffsetHz = 0,
): SpectrumResult {
  const nFft = Math.max(64, 1 << Math.floor(Math.log2(Math.min(Math.max(64, fftSize), 8192))));
  const win = buildWindow(nFft, windowKind);
  let winSum = 0;
  for (let n = 0; n < nFft; n++) winSum += win[n];
  const scale = winSum > 0 ? 1 / winSum : 1;

  const re = new Float32Array(nFft);
  const im = new Float32Array(nFft);
  const start = Math.max(0, Math.floor((iSig.length - nFft) / 2));
  const copyLen = Math.min(nFft, iSig.length);
  for (let n = 0; n < copyLen; n++) {
    re[n] = iSig[start + n] * win[n];
    im[n] = qSig[start + n] * win[n];
  }
  fftInPlace(re, im, false);

  const freqHz = new Float32Array(nFft);
  const magDb = new Float32Array(nFft);
  const half = nFft >> 1;
  let peakDb = -200;
  let peakFreqHz = centerOffsetHz;
  const sorted: number[] = [];

  for (let k = 0; k < nFft; k++) {
    // fftshift
    const src = (k + half) % nFft;
    const mag = Math.hypot(re[src], im[src]) * scale;
    const db = Math.max(-130, 20 * Math.log10(Math.max(mag, 1e-7)));
    const f = ((k - half) / nFft) * sampleRateHz + centerOffsetHz;
    freqHz[k] = f;
    magDb[k] = db;
    if (db > peakDb) {
      peakDb = db;
      peakFreqHz = f;
    }
    if (k % 2 === 0) sorted.push(db);
  }
  sorted.sort((a, b) => a - b);
  const noiseFloorDb = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.25)] : -100;
  return { freqHz, magDb, peakFreqHz, peakDb, noiseFloorDb };
}

export function computeRealSpectrumDb(
  sig: Float32Array,
  sampleRateHz: number,
  fftSize = 2048,
  windowKind: FirWindowKind = 'hann',
): SpectrumResult {
  const nFft = Math.max(64, 1 << Math.floor(Math.log2(Math.min(Math.max(64, fftSize), 8192))));
  const win = buildWindow(nFft, windowKind);
  let winSum = 0;
  for (let n = 0; n < nFft; n++) winSum += win[n];
  const scale = winSum > 0 ? 2 / winSum : 1;

  const re = new Float32Array(nFft);
  const im = new Float32Array(nFft);
  const start = Math.max(0, Math.floor((sig.length - nFft) / 2));
  const copyLen = Math.min(nFft, sig.length);
  for (let n = 0; n < copyLen; n++) re[n] = sig[start + n] * win[n];
  fftInPlace(re, im, false);

  const bins = (nFft >> 1) + 1;
  const freqHz = new Float32Array(bins);
  const magDb = new Float32Array(bins);
  let peakDb = -200;
  let peakFreqHz = 0;
  const sorted: number[] = [];

  for (let k = 0; k < bins; k++) {
    const corr = k === 0 || k === bins - 1 ? 0.5 : 1.0;
    const mag = Math.hypot(re[k], im[k]) * scale * corr;
    const db = Math.max(-130, 20 * Math.log10(Math.max(mag, 1e-7)));
    freqHz[k] = (k / nFft) * sampleRateHz;
    magDb[k] = db;
    if (k > 0 && db > peakDb) {
      peakDb = db;
      peakFreqHz = freqHz[k];
    }
    if (k % 2 === 0) sorted.push(db);
  }
  sorted.sort((a, b) => a - b);
  const noiseFloorDb = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.25)] : -100;
  return { freqHz, magDb, peakFreqHz, peakDb, noiseFloorDb };
}

export interface SpectrogramMatrix {
  frames: number;
  bins: number;
  dataDb: Float32Array; // row-major [frame * bins + bin]
  freqsHz: Float32Array;
  timesSec: Float32Array;
  minDb: number;
  maxDb: number;
}

export function computeWaterfallFrames(
  iSig: Float32Array,
  qSig: Float32Array,
  sampleRateHz: number,
  fftSize = 512,
  overlap = 0.5,
  windowKind: FirWindowKind = 'hann',
  maxFrames = 140,
  centerOffsetHz = 0,
): SpectrogramMatrix {
  const nFft = Math.max(64, 1 << Math.floor(Math.log2(Math.min(Math.max(64, fftSize), 2048))));
  const hopBase = Math.max(16, Math.round(nFft * (1 - Math.min(0.85, Math.max(0, overlap)))));
  const availableFrames = iSig.length <= nFft ? 1 : 1 + Math.floor((iSig.length - nFft) / hopBase);
  const frames = Math.min(maxFrames, Math.max(1, availableFrames));
  const hop = frames === 1 ? 0 : Math.max(1, Math.floor((iSig.length - nFft) / (frames - 1)));

  const win = buildWindow(nFft, windowKind);
  let winSum = 0;
  for (let n = 0; n < nFft; n++) winSum += win[n];
  const scale = winSum > 0 ? 1 / winSum : 1;

  const dataDb = new Float32Array(frames * nFft);
  const freqsHz = new Float32Array(nFft);
  const timesSec = new Float32Array(frames);
  const half = nFft >> 1;
  for (let k = 0; k < nFft; k++) {
    freqsHz[k] = ((k - half) / nFft) * sampleRateHz + centerOffsetHz;
  }

  const re = new Float32Array(nFft);
  const im = new Float32Array(nFft);
  let minDb = 0;
  let maxDb = -130;

  for (let f = 0; f < frames; f++) {
    const start = f * hop;
    timesSec[f] = (start + half) / sampleRateHz;
    re.fill(0);
    im.fill(0);
    const len = Math.min(nFft, iSig.length - start);
    for (let n = 0; n < len; n++) {
      re[n] = iSig[start + n] * win[n];
      im[n] = qSig[start + n] * win[n];
    }
    fftInPlace(re, im, false);
    const rowOff = f * nFft;
    for (let k = 0; k < nFft; k++) {
      const src = (k + half) % nFft;
      const mag = Math.hypot(re[src], im[src]) * scale;
      const db = Math.max(-120, 20 * Math.log10(Math.max(mag, 1e-6)));
      dataDb[rowOff + k] = db;
      if (db < minDb) minDb = db;
      if (db > maxDb) maxDb = db;
    }
  }

  return { frames, bins: nFft, dataDb, freqsHz, timesSec, minDb, maxDb };
}

export function computeAudioSpectrogramFrames(
  audio: Float32Array,
  sampleRateHz: number,
  fftSize = 512,
  overlap = 0.5,
  maxFrames = 140,
  maxFreqHz = 20_000,
): SpectrogramMatrix {
  const nFft = Math.max(128, 1 << Math.floor(Math.log2(Math.min(Math.max(128, fftSize), 2048))));
  const hopBase = Math.max(32, Math.round(nFft * (1 - Math.min(0.85, Math.max(0, overlap)))));
  const available = audio.length <= nFft ? 1 : 1 + Math.floor((audio.length - nFft) / hopBase);
  const frames = Math.min(maxFrames, Math.max(1, available));
  const hop = frames === 1 ? 0 : Math.max(1, Math.floor((audio.length - nFft) / (frames - 1)));

  const halfBins = (nFft >> 1) + 1;
  const maxBin = Math.min(halfBins, Math.max(16, Math.ceil((Math.min(maxFreqHz, sampleRateHz / 2) / sampleRateHz) * nFft) + 1));

  const win = buildWindow(nFft, 'hann');
  let winSum = 0;
  for (let n = 0; n < nFft; n++) winSum += win[n];
  const scale = winSum > 0 ? 2 / winSum : 1;

  const dataDb = new Float32Array(frames * maxBin);
  const freqsHz = new Float32Array(maxBin);
  const timesSec = new Float32Array(frames);
  for (let k = 0; k < maxBin; k++) freqsHz[k] = (k / nFft) * sampleRateHz;

  const re = new Float32Array(nFft);
  const im = new Float32Array(nFft);
  let minDb = 0;
  let maxDb = -120;

  for (let f = 0; f < frames; f++) {
    const start = f * hop;
    timesSec[f] = (start + (nFft >> 1)) / sampleRateHz;
    re.fill(0);
    im.fill(0);
    const len = Math.min(nFft, audio.length - start);
    for (let n = 0; n < len; n++) re[n] = audio[start + n] * win[n];
    fftInPlace(re, im, false);
    const rowOff = f * maxBin;
    for (let k = 0; k < maxBin; k++) {
      const mag = Math.hypot(re[k], im[k]) * scale * (k === 0 ? 0.5 : 1);
      const db = Math.max(-110, 20 * Math.log10(Math.max(mag, 1e-6)));
      dataDb[rowOff + k] = db;
      if (db < minDb) minDb = db;
      if (db > maxDb) maxDb = db;
    }
  }

  return { frames, bins: maxBin, dataDb, freqsHz, timesSec, minDb, maxDb };
}

// ---------------------------------------------------------------------------
// FIR Filter Design (GNU Radio firdes.low_pass convention)
// ---------------------------------------------------------------------------

export interface FilterResponse {
  taps: Float32Array;
  tapCount: number;
  cutoffHz: number;
  transitionHz: number;
  window: FirWindowKind;
  sampleRateHz: number;
  freqHz: number[];
  magnitudeDb: number[];
  phaseDeg: number[];
  passbandEdgeHz: number;
  stopbandEdgeHz: number;
  passbandRippleDb: number;
  stopbandAttenDb: number;
  attenAtOutputNyquistDb: number | null;
  note: string;
}

function windowMaxAttenDb(kind: FirWindowKind): number {
  switch (kind) {
    case 'hamming':
      return 53;
    case 'hann':
      return 44;
    case 'blackman':
      return 74;
    case 'rectangular':
      return 21;
  }
}

/**
 * Windowed-sinc low-pass FIR matching GNU Radio `firdes.low_pass`:
 * `cutoffHz` is the CENTER of the transition band (passband ~ cutoff - tw/2, stopband ~ cutoff + tw/2).
 */
export function designWindowedSincLpf(
  sampleRateHz: number,
  cutoffHz: number,
  transitionHz: number,
  window: FirWindowKind = 'hamming',
  maxTaps = 511,
): Float32Array {
  const fs = Math.max(1, sampleRateHz);
  const fc = Math.min(fs * 0.48, Math.max(1, cutoffHz));
  const tw = Math.min(fs * 0.45, Math.max(fs / 2000, transitionHz));
  const atten = windowMaxAttenDb(window);
  let ntaps = Math.floor((atten * fs) / (22.0 * tw));
  ntaps = Math.max(11, Math.min(maxTaps, ntaps));
  if ((ntaps & 1) === 0) ntaps += 1;

  const taps = new Float32Array(ntaps);
  const win = buildWindow(ntaps, window);
  const M = (ntaps - 1) / 2;
  const fcNorm = fc / fs;
  let sum = 0;

  for (let n = 0; n < ntaps; n++) {
    const x = n - M;
    const h = x === 0 ? 2 * fcNorm : Math.sin(2 * Math.PI * fcNorm * x) / (Math.PI * x);
    const val = h * win[n];
    taps[n] = val;
    sum += val;
  }
  if (Math.abs(sum) > 1e-12) {
    for (let n = 0; n < ntaps; n++) taps[n] /= sum;
  }
  return taps;
}

export function designBandpassFir(
  sampleRateHz: number,
  lowHz: number,
  highHz: number,
  transitionHz: number,
  window: FirWindowKind = 'hamming',
  maxTaps = 255,
): Float32Array {
  const lpHigh = designWindowedSincLpf(sampleRateHz, highHz, transitionHz, window, maxTaps);
  const lpLow = designWindowedSincLpf(sampleRateHz, lowHz, transitionHz, window, lpHigh.length);
  const len = Math.max(lpHigh.length, lpLow.length);
  const out = new Float32Array(len);
  const oH = (len - lpHigh.length) >> 1;
  const oL = (len - lpLow.length) >> 1;
  for (let n = 0; n < lpHigh.length; n++) out[n + oH] += lpHigh[n];
  for (let n = 0; n < lpLow.length; n++) out[n + oL] -= lpLow[n];
  return out;
}

export function evaluateFirResponse(
  taps: Float32Array,
  sampleRateHz: number,
  cutoffHz: number,
  transitionHz: number,
  window: FirWindowKind,
  decimation = 1,
  numPoints = 256,
  note = '',
): FilterResponse {
  const maxPlotFreq = sampleRateHz / 2;
  const freqHz: number[] = [];
  const magnitudeDb: number[] = [];
  const phaseDeg: number[] = [];
  const passEdge = Math.max(0, cutoffHz - transitionHz / 2);
  const stopEdge = Math.min(maxPlotFreq, cutoffHz + transitionHz / 2);

  let passMinDb = 0;
  let passMaxDb = -200;
  let stopMaxDb = -200;

  for (let k = 0; k < numPoints; k++) {
    const f = (k / (numPoints - 1)) * maxPlotFreq;
    const w = (2 * Math.PI * f) / sampleRateHz;
    let re = 0;
    let im = 0;
    for (let n = 0; n < taps.length; n++) {
      re += taps[n] * Math.cos(w * n);
      im -= taps[n] * Math.sin(w * n);
    }
    const mag = Math.hypot(re, im);
    const db = Math.max(-100, 20 * Math.log10(Math.max(mag, 1e-5)));
    freqHz.push(f);
    magnitudeDb.push(db);
    phaseDeg.push((Math.atan2(im, re) * 180) / Math.PI);
    if (f <= passEdge) {
      if (db < passMinDb) passMinDb = db;
      if (db > passMaxDb) passMaxDb = db;
    } else if (f >= stopEdge) {
      if (db > stopMaxDb) stopMaxDb = db;
    }
  }

  let attenAtOutputNyquistDb: number | null = null;
  if (decimation > 1) {
    const fNyqOut = sampleRateHz / (2 * decimation);
    const w = (2 * Math.PI * fNyqOut) / sampleRateHz;
    let re = 0, im = 0;
    for (let n = 0; n < taps.length; n++) {
      re += taps[n] * Math.cos(w * n);
      im -= taps[n] * Math.sin(w * n);
    }
    attenAtOutputNyquistDb = Math.max(-100, 20 * Math.log10(Math.max(Math.hypot(re, im), 1e-5)));
  }

  return {
    taps,
    tapCount: taps.length,
    cutoffHz,
    transitionHz,
    window,
    sampleRateHz,
    freqHz,
    magnitudeDb,
    phaseDeg,
    passbandEdgeHz: passEdge,
    stopbandEdgeHz: stopEdge,
    passbandRippleDb: passMaxDb > passMinDb ? passMaxDb - passMinDb : 0,
    stopbandAttenDb: stopMaxDb > -200 ? -stopMaxDb : 0,
    attenAtOutputNyquistDb,
    note,
  };
}

/**
 * Reconstructs the reported GNU Radio capture LPF (2.4 MS/s, fc = 100 kHz center of transition,
 * tw = 30 kHz, Hamming window, decimation 10 -> 240 kS/s).
 * Note: exact tap count in the original .grc file is NOT confirmed because the .grc is absent.
 */
export function reconstructGnuRadioCaptureLpf(
  captureFs = 2_400_000,
  cutoffHz = 100_000,
  transitionHz = 30_000,
  decimation = 10,
): FilterResponse {
  const taps = designWindowedSincLpf(captureFs, cutoffHz, transitionHz, 'hamming', 511);
  return evaluateFirResponse(
    taps,
    captureFs,
    cutoffHz,
    transitionHz,
    'hamming',
    decimation,
    256,
    `Reconstructed from GNU Radio firdes.low_pass convention (cutoff = transition center). Actual .grc tap count is unavailable in this workspace; reconstructed count = ${taps.length} taps.`,
  );
}

// ---------------------------------------------------------------------------
// Core DSP Primitives (Real-Valued & Complex)
// ---------------------------------------------------------------------------

function applyDcBlockComplex(iIn: Float32Array, qIn: Float32Array): { i: Float32Array; q: Float32Array } {
  const n = iIn.length;
  const i = new Float32Array(n);
  const q = new Float32Array(n);
  let meanI = 0, meanQ = 0;
  for (let k = 0; k < n; k++) {
    meanI += iIn[k];
    meanQ += qIn[k];
  }
  meanI /= Math.max(1, n);
  meanQ /= Math.max(1, n);
  for (let k = 0; k < n; k++) {
    i[k] = iIn[k] - meanI;
    q[k] = qIn[k] - meanQ;
  }
  return { i, q };
}

function mixComplex(
  iIn: Float32Array,
  qIn: Float32Array,
  sampleRateHz: number,
  shiftHz: number,
): { i: Float32Array; q: Float32Array } {
  if (Math.abs(shiftHz) < 1e-6) return { i: new Float32Array(iIn), q: new Float32Array(qIn) };
  const n = iIn.length;
  const iOut = new Float32Array(n);
  const qOut = new Float32Array(n);
  const w = (-2 * Math.PI * shiftHz) / sampleRateHz;
  for (let k = 0; k < n; k++) {
    const c = Math.cos(w * k);
    const s = Math.sin(w * k);
    iOut[k] = iIn[k] * c - qIn[k] * s;
    qOut[k] = iIn[k] * s + qIn[k] * c;
  }
  return { i: iOut, q: qOut };
}

function convolveComplexFir(
  iIn: Float32Array,
  qIn: Float32Array,
  taps: Float32Array,
  decimation = 1,
): { i: Float32Array; q: Float32Array } {
  const M = Math.max(1, Math.floor(decimation));
  const len = iIn.length;
  const tLen = taps.length;
  const outLen = Math.max(1, Math.floor(len / M));
  const iOut = new Float32Array(outLen);
  const qOut = new Float32Array(outLen);
  const half = tLen >> 1;

  for (let m = 0; m < outLen; m++) {
    const n = m * M;
    let si = 0;
    let sq = 0;
    for (let k = 0; k < tLen; k++) {
      const idx = n - half + k;
      if (idx >= 0 && idx < len) {
        const h = taps[k];
        si += iIn[idx] * h;
        sq += qIn[idx] * h;
      }
    }
    iOut[m] = si;
    qOut[m] = sq;
  }
  return { i: iOut, q: qOut };
}

/**
 * Fused Frequency-Translating FIR + Decimation (matches GNU Radio freq_xlating_fir_filter).
 * Modulates the real prototype LPF by exp(-j 2*pi*f_off*k / Fs) and evaluates only at output indices.
 */
function runFreqXlatingFir(
  iIn: Float32Array,
  qIn: Float32Array,
  taps: Float32Array,
  sampleRateHz: number,
  offsetHz: number,
  decimation: number,
): { i: Float32Array; q: Float32Array } {
  const M = Math.max(1, Math.floor(decimation));
  const len = iIn.length;
  const tLen = taps.length;
  const half = tLen >> 1;
  const outLen = Math.max(1, Math.floor(len / M));
  const iOut = new Float32Array(outLen);
  const qOut = new Float32Array(outLen);
  const w = (-2 * Math.PI * offsetHz) / sampleRateHz;

  // Complex-rotated prototype taps
  const hRe = new Float32Array(tLen);
  const hIm = new Float32Array(tLen);
  for (let k = 0; k < tLen; k++) {
    const ang = w * (k - half);
    hRe[k] = taps[k] * Math.cos(ang);
    hIm[k] = taps[k] * Math.sin(ang);
  }

  for (let m = 0; m < outLen; m++) {
    const n = m * M;
    let si = 0;
    let sq = 0;
    for (let k = 0; k < tLen; k++) {
      const idx = n - half + k;
      if (idx >= 0 && idx < len) {
        const xr = iIn[idx];
        const xi = qIn[idx];
        si += xr * hRe[k] - xi * hIm[k];
        sq += xr * hIm[k] + xi * hRe[k];
      }
    }
    // Phase-correct carrier rotation at output sample index n
    const c = Math.cos(w * n);
    const s = Math.sin(w * n);
    iOut[m] = si * c - sq * s;
    qOut[m] = si * s + sq * c;
  }
  return { i: iOut, q: qOut };
}

/**
 * Polyphase rational resampler (L/M) with anti-aliasing/anti-imaging FIR prototype.
 */
function runRationalResamplerComplex(
  iIn: Float32Array,
  qIn: Float32Array,
  interp: number,
  decim: number,
  window: FirWindowKind = 'hamming',
): { i: Float32Array; q: Float32Array; taps: Float32Array } {
  const L = Math.max(1, Math.min(32, Math.floor(interp)));
  const M = Math.max(1, Math.min(64, Math.floor(decim)));
  const cutoffNorm = 0.45 / Math.max(L, M);
  const taps = designWindowedSincLpf(1.0, cutoffNorm, cutoffNorm * 0.35, window, Math.min(255, 17 * Math.max(L, M) | 1));
  const len = iIn.length;
  const outLen = Math.max(1, Math.floor((len * L) / M));
  const iOut = new Float32Array(outLen);
  const qOut = new Float32Array(outLen);
  const half = taps.length >> 1;

  for (let m = 0; m < outLen; m++) {
    const upIdx = m * M;
    const phase = upIdx % L;
    const baseIn = Math.floor(upIdx / L);
    let si = 0;
    let sq = 0;
    for (let k = phase; k < taps.length; k += L) {
      const inIdx = baseIn - Math.floor((k - half) / L);
      if (inIdx >= 0 && inIdx < len) {
        const h = taps[k] * L;
        si += iIn[inIdx] * h;
        sq += qIn[inIdx] * h;
      }
    }
    iOut[m] = si;
    qOut[m] = sq;
  }
  return { i: iOut, q: qOut, taps };
}

export function convolveRealFir(sig: Float32Array, taps: Float32Array): Float32Array {
  const len = sig.length;
  const tLen = taps.length;
  const half = tLen >> 1;
  const out = new Float32Array(len);
  for (let n = 0; n < len; n++) {
    let s = 0;
    for (let k = 0; k < tLen; k++) {
      const idx = n - half + k;
      if (idx >= 0 && idx < len) s += sig[idx] * taps[k];
    }
    out[n] = s;
  }
  return out;
}

function resampleLinear(sig: Float32Array, inRateHz: number, outRateHz: number): Float32Array {
  if (Math.abs(inRateHz - outRateHz) < 1) return new Float32Array(sig);
  const outLen = Math.max(1, Math.round((sig.length * outRateHz) / inRateHz));
  const out = new Float32Array(outLen);
  const ratio = inRateHz / outRateHz;
  for (let n = 0; n < outLen; n++) {
    const pos = n * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = sig[Math.min(sig.length - 1, idx)];
    const b = sig[Math.min(sig.length - 1, idx + 1)];
    out[n] = a + (b - a) * frac;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Custom Chain Validation
// ---------------------------------------------------------------------------

export interface ChainValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  predictedOutputRateHz: number;
  stageRates: Array<{ id: string; label: string; rateInHz: number; rateOutHz: number }>;
}

export function validateCustomChain(inputRateHz: number, blocks: CustomBlockSpec[]): ChainValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const stageRates: Array<{ id: string; label: string; rateInHz: number; rateOutHz: number }> = [];

  if (blocks.length === 0) {
    return {
      valid: false,
      errors: ['Custom chain must contain at least one DSP block.'],
      warnings,
      predictedOutputRateHz: inputRateHz,
      stageRates,
    };
  }

  let rate = inputRateHz;
  let sawLpfBeforeDecim = false;

  for (const b of blocks) {
    const rateIn = rate;
    if (b.kind === 'lpf_fir') {
      const fc = b.cutoffHz ?? 100_000;
      const tw = b.transitionHz ?? 30_000;
      if (fc <= 0 || fc >= rate / 2) {
        errors.push(`Block "${b.label}": cutoff (${(fc / 1e3).toFixed(1)} kHz) must be between 0 and Nyquist (${(rate / 2e3).toFixed(1)} kHz).`);
      }
      if (tw <= 0 || tw >= rate / 2) {
        errors.push(`Block "${b.label}": transition width must be > 0 and < Nyquist.`);
      }
      sawLpfBeforeDecim = true;
    } else if (b.kind === 'decimate') {
      const m = Math.floor(b.decimation ?? 1);
      if (m < 1 || m > 64) {
        errors.push(`Block "${b.label}": decimation factor must be an integer between 1 and 64.`);
      } else {
        if (m > 1 && !sawLpfBeforeDecim) {
          warnings.push(`Block "${b.label}": decimating by ${m} without a preceding LPF risks severe aliasing.`);
        }
        rate = rate / m;
        sawLpfBeforeDecim = false;
      }
    } else if (b.kind === 'freq_xlating_fir') {
      const m = Math.max(1, Math.floor(b.decimation ?? 1));
      const fc = b.cutoffHz ?? 100_000;
      if (fc <= 0 || fc >= rate / 2) {
        errors.push(`Block "${b.label}": cutoff must be between 0 and Nyquist (${(rate / 2e3).toFixed(1)} kHz).`);
      }
      if (m < 1 || m > 64) {
        errors.push(`Block "${b.label}": decimation must be between 1 and 64.`);
      } else {
        rate = rate / m;
      }
    } else if (b.kind === 'rational_resample') {
      const L = Math.floor(b.interp ?? 1);
      const M = Math.floor(b.decimation ?? 1);
      if (L < 1 || L > 32 || M < 1 || M > 64) {
        errors.push(`Block "${b.label}": rational L/M factors must satisfy 1<=L<=32, 1<=M<=64.`);
      } else {
        rate = (rate * L) / M;
      }
    }
    stageRates.push({ id: b.id, label: b.label, rateInHz: rateIn, rateOutHz: rate });
  }

  if (rate < 100_000) {
    warnings.push(`Output rate (${(rate / 1e3).toFixed(1)} kS/s) is below 100 kS/s; stereo 38 kHz / RDS 57 kHz decoding will be disabled.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    predictedOutputRateHz: rate,
    stageRates,
  };
}

// ---------------------------------------------------------------------------
// Live Front-End Architecture Runner (All 6 Architectures)
// ---------------------------------------------------------------------------

export interface FrontEndStageSummary {
  id: string;
  label: string;
  rateInHz: number;
  rateOutHz: number;
  formula: string;
  detail: string;
}

export interface LiveFrontEndResult {
  archId: LiveArchId;
  iq: NormalizedIqBuffer;
  inputSpectrum: SpectrumResult;
  outputSpectrum: SpectrumResult;
  filterResponse: FilterResponse | null;
  stages: FrontEndStageSummary[];
  validationErrors: string[];
  estimatedMacsPerOutSample: number;
}

export function runLiveFrontEnd(
  rawI: Float32Array,
  rawQ: Float32Array,
  inputRateHz: number,
  cfg: LiveFrontEndConfig,
): LiveFrontEndResult {
  const warnings: string[] = [];
  const validationErrors: string[] = [];
  const stages: FrontEndStageSummary[] = [];

  const inputSpectrum = computeComplexSpectrumDb(rawI, rawQ, inputRateHz, 1024, 'hann', 0);

  let curI = rawI;
  let curQ = rawQ;
  let curRate = inputRateHz;
  let filterResponse: FilterResponse | null = null;
  let estimatedMacsPerOutSample = 1;
  let decimationApplied = 1;

  if (cfg.enableDcBlock && cfg.archId !== 'custom-chain') {
    const dc = applyDcBlockComplex(curI, curQ);
    curI = dc.i;
    curQ = dc.q;
    stages.push({
      id: 'dc_block',
      label: 'DC Blocker',
      rateInHz: curRate,
      rateOutHz: curRate,
      formula: 'y[n] = x[n] - mean(x)',
      detail: 'Removes zero-IF local oscillator DC leakage spike.',
    });
  }

  const lpfFc = Math.min(curRate * 0.45, Math.max(5_000, cfg.lpfCutoffHz));
  const lpfTw = Math.min(curRate * 0.4, Math.max(2_000, cfg.lpfTransitionHz));
  const M = Math.max(1, Math.min(64, Math.floor(cfg.decimation)));

  if (cfg.archId === 'staged-ddc') {
    const mixed = mixComplex(curI, curQ, curRate, cfg.digitalOffsetHz);
    stages.push({
      id: 'nco_mix',
      label: 'NCO + Complex Mixer',
      rateInHz: curRate,
      rateOutHz: curRate,
      formula: 'y[n] = x[n] e^{-j2π f_off n / Fs}',
      detail: `Digital offset ${(cfg.digitalOffsetHz / 1e3).toFixed(1)} kHz shifted to baseband 0 Hz.`,
    });
    const taps = designWindowedSincLpf(curRate, lpfFc, lpfTw, cfg.lpfWindow, 255);
    filterResponse = evaluateFirResponse(taps, curRate, lpfFc, lpfTw, cfg.lpfWindow, M, 200, 'Staged DDC Complex LPF');
    const filtered = convolveComplexFir(mixed.i, mixed.q, taps, 1);
    stages.push({
      id: 'lpf_fir',
      label: 'Complex LPF FIR',
      rateInHz: curRate,
      rateOutHz: curRate,
      formula: 'y[n] = Σ h[k] x[n-k]',
      detail: `${taps.length} taps (${cfg.lpfWindow}), cutoff ${(lpfFc / 1e3).toFixed(1)} kHz, tw ${(lpfTw / 1e3).toFixed(1)} kHz.`,
    });
    const outLen = Math.max(1, Math.floor(filtered.i.length / M));
    const dI = new Float32Array(outLen);
    const dQ = new Float32Array(outLen);
    for (let m = 0; m < outLen; m++) {
      dI[m] = filtered.i[m * M];
      dQ[m] = filtered.q[m * M];
    }
    const prevRate = curRate;
    curI = dI;
    curQ = dQ;
    curRate = curRate / M;
    decimationApplied = M;
    estimatedMacsPerOutSample = taps.length * M * 2;
    stages.push({
      id: 'decimate',
      label: `Decimator (÷${M})`,
      rateInHz: prevRate,
      rateOutHz: curRate,
      formula: 'y[m] = x[m·M]',
      detail: `${(prevRate / 1e3).toFixed(1)} kS/s -> ${(curRate / 1e3).toFixed(1)} kS/s.`,
    });
  } else if (cfg.archId === 'freq-xlating-fir') {
    const taps = designWindowedSincLpf(curRate, lpfFc, lpfTw, cfg.lpfWindow, 255);
    filterResponse = evaluateFirResponse(taps, curRate, lpfFc, lpfTw, cfg.lpfWindow, M, 200, 'Fused Frequency-Translating FIR');
    const prevRate = curRate;
    const out = runFreqXlatingFir(curI, curQ, taps, curRate, cfg.digitalOffsetHz, M);
    curI = out.i;
    curQ = out.q;
    curRate = curRate / M;
    decimationApplied = M;
    estimatedMacsPerOutSample = taps.length * 4;
    stages.push({
      id: 'freq_xlating_fir',
      label: `Freq-Xlating FIR (÷${M})`,
      rateInHz: prevRate,
      rateOutHz: curRate,
      formula: 'y[m] = e^{-jωmM} Σ (h[k]e^{-jωk}) x[mM-k]',
      detail: `Fused offset ${(cfg.digitalOffsetHz / 1e3).toFixed(1)} kHz + ${taps.length}-tap ${cfg.lpfWindow} LPF + ÷${M}.`,
    });
  } else if (cfg.archId === 'direct-centered') {
    if (Math.abs(cfg.digitalOffsetHz) > 0) {
      const fine = mixComplex(curI, curQ, curRate, cfg.digitalOffsetHz);
      curI = fine.i;
      curQ = fine.q;
    }
    const taps = designWindowedSincLpf(curRate, lpfFc, lpfTw, cfg.lpfWindow, 255);
    filterResponse = evaluateFirResponse(taps, curRate, lpfFc, lpfTw, cfg.lpfWindow, M, 200, 'Direct Centered Anti-Alias LPF');
    const prevRate = curRate;
    const out = convolveComplexFir(curI, curQ, taps, M);
    curI = out.i;
    curQ = out.q;
    curRate = curRate / M;
    decimationApplied = M;
    estimatedMacsPerOutSample = taps.length * 2;
    stages.push({
      id: 'direct_lpf_decim',
      label: `Direct LPF + Decim (÷${M})`,
      rateInHz: prevRate,
      rateOutHz: curRate,
      formula: 'y[m] = Σ h[k] x[mM-k]',
      detail: `Minimal centered path (${taps.length} taps). Watch 0 Hz DC spike if DC block is off.`,
    });
    if (!cfg.enableDcBlock && Math.abs(cfg.digitalOffsetHz) < 5_000) {
      warnings.push('Direct centered tuning without DC blocker exposes LO leakage near 0 Hz.');
    }
  } else if (cfg.archId === 'rational-resampler') {
    const L = Math.max(1, Math.min(32, Math.floor(cfg.rationalInterp)));
    const D = Math.max(1, Math.min(64, Math.floor(cfg.rationalDecim)));
    const mixed = mixComplex(curI, curQ, curRate, cfg.digitalOffsetHz);
    const prevRate = curRate;
    const res = runRationalResamplerComplex(mixed.i, mixed.q, L, D, cfg.lpfWindow);
    filterResponse = evaluateFirResponse(
      res.taps,
      prevRate * L,
      (0.45 / Math.max(L, D)) * prevRate * L,
      (0.15 / Math.max(L, D)) * prevRate * L,
      cfg.lpfWindow,
      1,
      200,
      `Polyphase Rational Prototype (L=${L}, M=${D})`,
    );
    curI = res.i;
    curQ = res.q;
    curRate = (prevRate * L) / D;
    decimationApplied = D / L;
    estimatedMacsPerOutSample = Math.ceil((res.taps.length / L) * 2);
    stages.push({
      id: 'rational_resample',
      label: `Rational Resampler (${L}/${D})`,
      rateInHz: prevRate,
      rateOutHz: curRate,
      formula: 'Fs_out = Fs_in · (L / M)',
      detail: `Polyphase anti-alias/anti-imaging FIR (${res.taps.length} taps).`,
    });
  } else if (cfg.archId === 'wideband-monitor') {
    stages.push({
      id: 'wideband_fft',
      label: 'Wideband Monitor Bus',
      rateInHz: curRate,
      rateOutHz: curRate,
      formula: 'X[k] = FFT{w[n]·x[n]}',
      detail: `Full ${(curRate / 1e6).toFixed(2)} MHz spectrum preserved while tapping ${(cfg.digitalOffsetHz / 1e3).toFixed(1)} kHz.`,
    });
    const taps = designWindowedSincLpf(curRate, lpfFc, lpfTw, cfg.lpfWindow, 255);
    filterResponse = evaluateFirResponse(taps, curRate, lpfFc, lpfTw, cfg.lpfWindow, M, 200, 'Wideband Channel-Tap LPF');
    const prevRate = curRate;
    const out = runFreqXlatingFir(curI, curQ, taps, curRate, cfg.digitalOffsetHz, M);
    curI = out.i;
    curQ = out.q;
    curRate = curRate / M;
    decimationApplied = M;
    estimatedMacsPerOutSample = taps.length * 4;
    stages.push({
      id: 'channel_tap',
      label: `Channel Tap (÷${M})`,
      rateInHz: prevRate,
      rateOutHz: curRate,
      formula: 'y[m] = tap(offset) -> LPF -> ÷M',
      detail: `Station at ${((cfg.centerFreqHz + cfg.digitalOffsetHz) / 1e6).toFixed(3)} MHz extracted.`,
    });
  } else {
    // custom-chain
    const check = validateCustomChain(curRate, cfg.customChain);
    validationErrors.push(...check.errors);
    warnings.push(...check.warnings);
    if (check.valid) {
      let totalMacs = 0;
      for (const b of cfg.customChain) {
        const rateIn = curRate;
        if (b.kind === 'dc_block') {
          const dc = applyDcBlockComplex(curI, curQ);
          curI = dc.i; curQ = dc.q;
          totalMacs += 2;
          stages.push({ id: b.id, label: b.label, rateInHz: rateIn, rateOutHz: curRate, formula: 'y = x - mean(x)', detail: 'DC offset removed.' });
        } else if (b.kind === 'nco_mix') {
          const off = b.freqOffsetHz ?? 0;
          const mx = mixComplex(curI, curQ, curRate, off);
          curI = mx.i; curQ = mx.q;
          totalMacs += 4;
          stages.push({ id: b.id, label: b.label, rateInHz: rateIn, rateOutHz: curRate, formula: 'x·e^{-jωn}', detail: `Shift ${(off / 1e3).toFixed(1)} kHz.` });
        } else if (b.kind === 'lpf_fir') {
          const fc = b.cutoffHz ?? 100_000;
          const tw = b.transitionHz ?? 30_000;
          const win = b.window ?? 'hamming';
          const taps = designWindowedSincLpf(curRate, fc, tw, win, 255);
          filterResponse = evaluateFirResponse(taps, curRate, fc, tw, win, 1, 200, `Custom LPF (${b.label})`);
          const fOut = convolveComplexFir(curI, curQ, taps, 1);
          curI = fOut.i; curQ = fOut.q;
          totalMacs += taps.length * 2;
          stages.push({ id: b.id, label: b.label, rateInHz: rateIn, rateOutHz: curRate, formula: 'Σ h[k]x[n-k]', detail: `${taps.length} taps (${win}), fc=${(fc / 1e3).toFixed(1)} kHz.` });
        } else if (b.kind === 'decimate') {
          const dm = Math.max(1, Math.floor(b.decimation ?? 1));
          const outLen = Math.max(1, Math.floor(curI.length / dm));
          const nI = new Float32Array(outLen);
          const nQ = new Float32Array(outLen);
          for (let k = 0; k < outLen; k++) { nI[k] = curI[k * dm]; nQ[k] = curQ[k * dm]; }
          curI = nI; curQ = nQ; curRate /= dm; decimationApplied *= dm;
          stages.push({ id: b.id, label: b.label, rateInHz: rateIn, rateOutHz: curRate, formula: 'x[m·M]', detail: `Decimated ÷${dm}.` });
        } else if (b.kind === 'freq_xlating_fir') {
          const dm = Math.max(1, Math.floor(b.decimation ?? 1));
          const fc = b.cutoffHz ?? 100_000;
          const tw = b.transitionHz ?? 30_000;
          const win = b.window ?? 'hamming';
          const taps = designWindowedSincLpf(curRate, fc, tw, win, 255);
          filterResponse = evaluateFirResponse(taps, curRate, fc, tw, win, dm, 200, `Custom Xlating FIR (${b.label})`);
          const fx = runFreqXlatingFir(curI, curQ, taps, curRate, b.freqOffsetHz ?? 0, dm);
          curI = fx.i; curQ = fx.q; curRate /= dm; decimationApplied *= dm;
          totalMacs += taps.length * 4;
          stages.push({ id: b.id, label: b.label, rateInHz: rateIn, rateOutHz: curRate, formula: 'Fused mix+FIR+÷M', detail: `${taps.length} taps, ÷${dm}.` });
        } else if (b.kind === 'rational_resample') {
          const L = Math.max(1, Math.floor(b.interp ?? 1));
          const D = Math.max(1, Math.floor(b.decimation ?? 1));
          const rr = runRationalResamplerComplex(curI, curQ, L, D, b.window ?? 'hamming');
          curI = rr.i; curQ = rr.q; curRate = (curRate * L) / D; decimationApplied *= D / L;
          totalMacs += Math.ceil((rr.taps.length / L) * 2);
          stages.push({ id: b.id, label: b.label, rateInHz: rateIn, rateOutHz: curRate, formula: `L/M = ${L}/${D}`, detail: 'Polyphase rational resample.' });
        } else if (b.kind === 'gain') {
          const lin = Math.pow(10, (b.gainDb ?? 0) / 20);
          const nI = new Float32Array(curI.length);
          const nQ = new Float32Array(curQ.length);
          for (let k = 0; k < curI.length; k++) { nI[k] = curI[k] * lin; nQ[k] = curQ[k] * lin; }
          curI = nI; curQ = nQ;
          stages.push({ id: b.id, label: b.label, rateInHz: rateIn, rateOutHz: curRate, formula: 'y = g·x', detail: `Gain ${(b.gainDb ?? 0).toFixed(1)} dB.` });
        }
      }
      estimatedMacsPerOutSample = Math.max(1, totalMacs);
    }
  }

  if (curRate < 100_000) {
    warnings.push(`Baseband rate ${(curRate / 1e3).toFixed(1)} kS/s is below 100 kS/s; FM stereo (38 kHz) & RDS (57 kHz) cannot be resolved.`);
  }

  const outputSpectrum = computeComplexSpectrumDb(curI, curQ, curRate, 1024, 'hann', 0);

  return {
    archId: cfg.archId,
    iq: {
      source: 'live',
      i: curI,
      q: curQ,
      sampleRateHz: curRate,
      centerFreqHz: cfg.centerFreqHz + cfg.digitalOffsetHz,
      alreadyChannelFiltered: true,
      alreadyDecimated: decimationApplied !== 1,
      originalCaptureRateHz: inputRateHz,
      decimationApplied,
      warnings,
    },
    inputSpectrum,
    outputSpectrum,
    filterResponse,
    stages,
    validationErrors,
    estimatedMacsPerOutSample,
  };
}

// ---------------------------------------------------------------------------
// Shared 10-Stage WBFM Receiver (REUSED IDENTICALLY BY BOTH MODES)
// ---------------------------------------------------------------------------

export interface StereoPllTelemetry {
  stereoCapable: boolean;
  pilotDetected: boolean;
  pilotSnrDb: number;
  pilotFreqHz: number;
  pllLocked: boolean;
  pllFreqErrorHz: number;
  pllMeanAbsPhaseErrRad: number;
  lockConfidence: number; // 0..1
  outputMode: 'stereo' | 'mono';
  fallbackReason: string | null;
}

export interface RdsCheckTelemetry {
  bandCapable: boolean;
  rdsEnergyDb: number | null;
  referenceFloorDb: number | null;
  snrDb: number | null;
  present: boolean;
  note: string;
}

export interface WbfmStageEntry {
  id: string;
  order: number;
  title: string;
  status: 'active' | 'bypassed' | 'disabled' | 'unavailable';
  statusLabel: string;
  formula: string;
  purpose: string;
  sampleRateInHz: number | null;
  sampleRateOutHz: number | null;
  metrics: Array<{ label: string; value: string }>;
  timeAxisSec?: Float32Array;
  timeTraces?: Array<{ label: string; samples: Float32Array }>;
  spectrum?: SpectrumResult;
  spectrumMaxFreqHz?: number;
  bodeResponse?: { freqHz: number[]; magDb: number[]; cutoffHz?: number };
}

export interface WbfmPipelineResult {
  inputSampleRateHz: number;
  durationSec: number;
  iqSamples: number;
  discriminator: {
    fInstHz: Float32Array;
    peakDeviationHz: number;
    rmsDeviationHz: number;
    phaseWrapCount: number;
    lowMagCount: number;
  };
  mpxSpectrum: SpectrumResult;
  pilotTelemetry: StereoPllTelemetry;
  rdsTelemetry: RdsCheckTelemetry;
  deemphasisResponse: { freqHz: number[]; magDb: number[]; cornerHz: number };
  audio: {
    left: Float32Array;
    right: Float32Array;
    mono: Float32Array;
    sampleRateHz: number;
    durationSec: number;
    rmsDbFs: number;
    peakAbs: number;
    clippedSamples: number;
    isStereo: boolean;
  };
  stages: WbfmStageEntry[];
  warnings: string[];
}

function applyDeemphasisIir(sig: Float32Array, sampleRateHz: number, tauSec: number): Float32Array {
  if (tauSec <= 0) return new Float32Array(sig);
  // Bilinear transform of H(s) = 1 / (1 + s * tau)
  const k = 2 * sampleRateHz * tauSec;
  const b0 = 1 / (1 + k);
  const b1 = b0;
  const a1 = (1 - k) / (1 + k);
  const out = new Float32Array(sig.length);
  let xPrev = 0;
  let yPrev = 0;
  for (let n = 0; n < sig.length; n++) {
    const x = sig[n];
    const y = b0 * x + b1 * xPrev - a1 * yPrev;
    out[n] = y;
    xPrev = x;
    yPrev = y;
  }
  return out;
}

export function computeDeemphasisResponse(kind: DeemphasisKind, maxFreqHz = 20_000): {
  freqHz: number[];
  magDb: number[];
  cornerHz: number;
} {
  const tau = kind === '50us' ? 50e-6 : kind === '75us' ? 75e-6 : 0;
  const cornerHz = tau > 0 ? 1 / (2 * Math.PI * tau) : 0;
  const freqHz: number[] = [];
  const magDb: number[] = [];
  const pts = 180;
  for (let i = 0; i < pts; i++) {
    const f = (i / (pts - 1)) * maxFreqHz;
    const w = 2 * Math.PI * f;
    const mag = tau > 0 ? 1 / Math.sqrt(1 + (w * tau) ** 2) : 1;
    freqHz.push(f);
    magDb.push(Math.max(-36, 20 * Math.log10(Math.max(mag, 1e-4))));
  }
  return { freqHz, magDb, cornerHz };
}

function bandEnergyDb(spec: SpectrumResult, fLow: number, fHigh: number): number {
  let sum = 0;
  let count = 0;
  for (let k = 0; k < spec.freqHz.length; k++) {
    const f = spec.freqHz[k];
    if (f >= fLow && f <= fHigh) {
      sum += Math.pow(10, spec.magDb[k] / 10);
      count++;
    }
  }
  if (count === 0) return -130;
  return 10 * Math.log10(Math.max(sum / count, 1e-13));
}

function bandPeakDb(spec: SpectrumResult, fLow: number, fHigh: number): { peakDb: number; peakHz: number } {
  let peakDb = -130;
  let peakHz = (fLow + fHigh) / 2;
  for (let k = 0; k < spec.freqHz.length; k++) {
    const f = spec.freqHz[k];
    if (f >= fLow && f <= fHigh && spec.magDb[k] > peakDb) {
      peakDb = spec.magDb[k];
      peakHz = f;
    }
  }
  return { peakDb, peakHz };
}

function makeSliceTimeAxis(len: number, sampleRateHz: number): Float32Array {
  const t = new Float32Array(len);
  for (let n = 0; n < len; n++) t[n] = n / sampleRateHz;
  return t;
}

/**
 * Real 2nd-order PLL tracking the 19 kHz FM stereo pilot tone and synthesizing a
 * coherent 38 kHz local carrier for DSB-SC (L-R) demodulation.
 */
function runStereoPilotPll(
  mpx: Float32Array,
  sampleRateHz: number,
  pilotInitHz: number,
  loopBwHz: number,
  pilotSnrDb: number,
  pilotThresholdDb: number,
  stereoMode: 'auto' | 'force-mono',
): {
  lMinusR: Float32Array;
  pilotCarrier: Float32Array;
  telemetry: StereoPllTelemetry;
} {
  const len = mpx.length;
  if (sampleRateHz < 100_000) {
    return {
      lMinusR: new Float32Array(len),
      pilotCarrier: new Float32Array(len),
      telemetry: {
        stereoCapable: false,
        pilotDetected: false,
        pilotSnrDb,
        pilotFreqHz: 19_000,
        pllLocked: false,
        pllFreqErrorHz: 0,
        pllMeanAbsPhaseErrRad: Math.PI,
        lockConfidence: 0,
        outputMode: 'mono',
        fallbackReason: `Sample rate (${(sampleRateHz / 1e3).toFixed(1)} kS/s) is below 100 kS/s required for 38 kHz L-R sidebands.`,
      },
    };
  }

  const pilotDetected = pilotSnrDb >= pilotThresholdDb;

  // High-Q biquad bandpass resonator centered at 19 kHz (0 deg phase shift exactly at f0!)
  const f0 = 19_000;
  const w0 = (2 * Math.PI * f0) / sampleRateHz;
  const Q = 20;
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w0)) / a0;
  const a2 = (1 - alpha) / a0;
  const pilotBand = new Float32Array(len);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let n = 0; n < len; n++) {
    const x0 = mpx[n];
    const y0 = b0 * x0 + b2 * x2 - a1 * y1 - a2 * y2;
    pilotBand[n] = y0;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = y0;
  }

  // Normalize amplitude for consistent loop gain
  const normStart = Math.floor(len * 0.15);
  let pSq = 0;
  for (let n = normStart; n < len; n++) pSq += pilotBand[n] * pilotBand[n];
  const pRms = Math.sqrt(pSq / Math.max(1, len - normStart));
  const invNorm = pRms > 1e-6 ? 1 / (pRms * Math.SQRT2) : 0;

  // 2nd-order PI PLL coefficients
  const wn = (2 * Math.PI * Math.max(15, Math.min(180, loopBwHz))) / sampleRateHz;
  const zeta = 0.707;
  const kp = 2 * zeta * wn;
  const ki = wn * wn;

  let phase = 0;
  let freqRad = (2 * Math.PI * pilotInitHz) / sampleRateHz;
  const baseFreqRad = (2 * Math.PI * 19_000) / sampleRateHz;

  const pilotCarrier = new Float32Array(len);
  const lMinusRRaw = new Float32Array(len);
  const startMeasure = Math.floor(len * 0.45);
  let errSum = 0;
  let errCount = 0;
  let inPhaseSum = 0;

  for (let n = 0; n < len; n++) {
    const refSin = Math.sin(phase);
    const refCos = Math.cos(phase);
    pilotCarrier[n] = refCos;

    // For pilot cos(theta_p): cos(theta_p) * (-sin(phase)) ~= 0.5 * sin(theta_p - phase)
    const pSample = pilotBand[n] * invNorm;
    const err = -pSample * refSin;
    const inPhase = pSample * refCos;
    if (n >= startMeasure) {
      errSum += err;
      inPhaseSum += inPhase;
      errCount++;
    }

    // PI update with gentle frequency clamp (±150 Hz around 19 kHz)
    freqRad += ki * err;
    const maxDelta = (2 * Math.PI * 150) / sampleRateHz;
    if (freqRad > baseFreqRad + maxDelta) freqRad = baseFreqRad + maxDelta;
    if (freqRad < baseFreqRad - maxDelta) freqRad = baseFreqRad - maxDelta;
    phase += freqRad + kp * err;

    // Coherent 38 kHz double-frequency reference sin(2*phase) (sync for sin L-R)
    const sub38 = 2 * refSin * refCos;
    lMinusRRaw[n] = mpx[n] * sub38 * 2.0;
  }

  const meanErr = errCount > 0 ? errSum / errCount : 0;
  const meanInPhase = errCount > 0 ? inPhaseSum / errCount : 0;
  const meanAbsErr = errCount > 0 ? Math.abs(Math.atan2(meanErr, Math.abs(meanInPhase) + 1e-4)) : Math.PI;
  const meanCorr = Math.abs(meanInPhase);
  // Ideal cos(theta)*cos(theta) mean = 0.5, so scale by 2.0
  const lockConfidence = pilotDetected
    ? Math.max(0, Math.min(1, meanCorr * 2.0 * Math.max(0, 1 - meanAbsErr / 1.4)))
    : 0;
  const pllLocked = pilotDetected && lockConfidence >= 0.45;
  const pllFreqErrorHz = ((freqRad - baseFreqRad) * sampleRateHz) / (2 * Math.PI);

  let outputMode: 'stereo' | 'mono' = 'mono';
  let fallbackReason: string | null = null;
  if (stereoMode === 'force-mono') {
    fallbackReason = 'Mono selected by user.';
  } else if (!pilotDetected) {
    fallbackReason = `19 kHz pilot SNR (${pilotSnrDb.toFixed(1)} dB) is below threshold (${pilotThresholdDb.toFixed(1)} dB).`;
  } else if (!pllLocked) {
    fallbackReason = `19 kHz PLL lock confidence (${(lockConfidence * 100).toFixed(0)}%) too low — falling back to mono.`;
  } else {
    outputMode = 'stereo';
  }

  return {
    lMinusR: lMinusRRaw,
    pilotCarrier,
    telemetry: {
      stereoCapable: true,
      pilotDetected,
      pilotSnrDb,
      pilotFreqHz: 19_000 + pllFreqErrorHz,
      pllLocked,
      pllFreqErrorHz,
      pllMeanAbsPhaseErrRad: meanAbsErr,
      lockConfidence,
      outputMode,
      fallbackReason,
    },
  };
}

/**
 * Shared 10-Stage WBFM Receiver. Both LIVE and RECORDED modes feed the exact same function.
 */
export function runSharedWbfmReceiver(iq: NormalizedIqBuffer, cfg: WbfmConfig): WbfmPipelineResult {
  const warnings = [...iq.warnings];
  const fsIn = iq.sampleRateHz;
  const len = iq.i.length;

  // Stage 1: Input stats
  let iSum = 0, qSum = 0, pSum = 0, clipIn = 0;
  for (let n = 0; n < len; n++) {
    iSum += iq.i[n];
    qSum += iq.q[n];
    pSum += iq.i[n] * iq.i[n] + iq.q[n] * iq.q[n];
    if (Math.abs(iq.i[n]) >= 0.999 || Math.abs(iq.q[n]) >= 0.999) clipIn++;
  }
  const inputRmsDb = 20 * Math.log10(Math.max(Math.sqrt(pSum / Math.max(1, len)), 1e-6));
  const inputDcMag = Math.hypot(iSum / Math.max(1, len), qSum / Math.max(1, len));
  const inputSpec = computeComplexSpectrumDb(iq.i, iq.q, fsIn, 1024, 'hann', 0);

  // Stage 2: Digital Frequency Correction + Optional DC Block
  let workI = iq.i;
  let workQ = iq.q;
  if (cfg.enableDcBlock) {
    const dc = applyDcBlockComplex(workI, workQ);
    workI = dc.i;
    workQ = dc.q;
  }
  if (Math.abs(cfg.digitalCorrectionHz) >= 1) {
    const mx = mixComplex(workI, workQ, fsIn, cfg.digitalCorrectionHz);
    workI = mx.i;
    workQ = mx.q;
  }
  const corrSpec = computeComplexSpectrumDb(workI, workQ, fsIn, 1024, 'hann', 0);

  // Stage 3: Source-Aware Channel Filter / Decimation
  // CRITICAL: In Recorded mode we NEVER re-apply capture LPF or decimation x10!
  let chFilterStatus: 'active' | 'bypassed' = iq.alreadyChannelFiltered ? 'bypassed' : 'active';
  let chFilterLabel = iq.alreadyChannelFiltered
    ? 'BYPASSED — completed during capture'
    : 'Applied in live front-end';
  let chFilterNote = iq.alreadyChannelFiltered
    ? `Already filtered & decimated ×${iq.decimationApplied ?? 10} before file sink (${(iq.originalCaptureRateHz ?? 2_400_000) / 1e6} MS/s -> ${(fsIn / 1e3).toFixed(1)} kS/s).`
    : `Live baseband at ${(fsIn / 1e3).toFixed(1)} kS/s.`;
  let chBode: { freqHz: number[]; magDb: number[]; cutoffHz?: number } | undefined;

  if (cfg.enableExtraNarrowFilter) {
    const fcNarrow = Math.min(fsIn * 0.45, Math.max(30_000, cfg.extraNarrowCutoffHz));
    const tapsN = designWindowedSincLpf(fsIn, fcNarrow, 12_000, 'hamming', 129);
    const outN = convolveComplexFir(workI, workQ, tapsN, 1);
    workI = outN.i;
    workQ = outN.q;
    const resp = evaluateFirResponse(tapsN, fsIn, fcNarrow, 12_000, 'hamming', 1, 160);
    chBode = { freqHz: resp.freqHz, magDb: resp.magnitudeDb, cutoffHz: fcNarrow };
    chFilterStatus = 'active';
    chFilterLabel = `Post-capture refinement LPF (${(fcNarrow / 1e3).toFixed(0)} kHz)`;
    chFilterNote += ` Optional narrow refinement LPF applied at ${(fcNarrow / 1e3).toFixed(0)} kHz (no extra decimation).`;
  }

  // Stage 4: Polar / Arc FM Discriminator — f_inst = Fs * arg(x[n]*conj(x[n-1])) / (2*pi)
  const fInstHz = new Float32Array(len);
  const scaleHz = fsIn / (2 * Math.PI);
  let lowMagCount = 0;
  let phaseWrapCount = 0;
  let devSqSum = 0;
  let devPeak = 0;
  let prevDelta = 0;
  const lowMagThreshSq = 1e-10;

  for (let n = 1; n < len; n++) {
    const re = workI[n] * workI[n - 1] + workQ[n] * workQ[n - 1];
    const im = workQ[n] * workI[n - 1] - workI[n] * workQ[n - 1];
    if (re * re + im * im < lowMagThreshSq) {
      lowMagCount++;
      fInstHz[n] = 0;
      continue;
    }
    const delta = Math.atan2(im, re);
    if (Math.abs(delta - prevDelta) > Math.PI * 1.1) phaseWrapCount++;
    prevDelta = delta;
    const hz = delta * scaleHz;
    fInstHz[n] = hz;
    devSqSum += hz * hz;
    if (Math.abs(hz) > devPeak) devPeak = Math.abs(hz);
  }
  const rmsDeviationHz = Math.sqrt(devSqSum / Math.max(1, len - 1));

  // Normalize MPX for WBFM ±75 kHz reference deviation
  const mpxNorm = new Float32Array(len);
  const inv75k = 1 / 75_000;
  for (let n = 0; n < len; n++) mpxNorm[n] = fInstHz[n] * inv75k;

  // Stage 5: FM Multiplex Spectrum & Pilot/RDS Measurements
  const mpxSpectrum = computeRealSpectrumDb(mpxNorm, fsIn, 2048, 'hann');
  const pilotBandPeak = bandPeakDb(mpxSpectrum, 18_700, 19_300);
  const pilotFloorLeft = bandEnergyDb(mpxSpectrum, 16_800, 18_000);
  const pilotFloorRight = bandEnergyDb(mpxSpectrum, 20_000, 21_200);
  const pilotFloor = Math.max(pilotFloorLeft, pilotFloorRight);
  const pilotSnrDb = pilotBandPeak.peakDb - pilotFloor;

  // Stage 6: Real 19 kHz PLL + Coherent 38 kHz L-R Demod
  const pllRes = runStereoPilotPll(
    mpxNorm,
    fsIn,
    pilotBandPeak.peakHz,
    cfg.pllLoopBwHz,
    pilotSnrDb,
    cfg.pilotSnrThresholdDb,
    cfg.stereoMode,
  );
  if (pllRes.telemetry.fallbackReason && cfg.stereoMode === 'auto') {
    warnings.push(pllRes.telemetry.fallbackReason);
  }

  // Stage 7: Optional 57 kHz RDS Band Energy Check ONLY (no fake RDS decoding!)
  const rdsCapable = fsIn >= 122_000;
  let rdsTelemetry: RdsCheckTelemetry;
  if (!rdsCapable) {
    rdsTelemetry = {
      bandCapable: false,
      rdsEnergyDb: null,
      referenceFloorDb: null,
      snrDb: null,
      present: false,
      note: `57 kHz RDS band unavailable at ${(fsIn / 1e3).toFixed(1)} kS/s (requires >= 122 kS/s).`,
    };
  } else {
    const rdsEnergy = bandEnergyDb(mpxSpectrum, 55_000, 59_000);
    const refFloor = Math.min(bandEnergyDb(mpxSpectrum, 51_000, 53_500), bandEnergyDb(mpxSpectrum, 60_500, 63_000));
    const rdsSnr = rdsEnergy - refFloor;
    rdsTelemetry = {
      bandCapable: true,
      rdsEnergyDb: rdsEnergy,
      referenceFloorDb: refFloor,
      snrDb: rdsSnr,
      present: rdsSnr >= 5,
      note: 'Spectral energy check only around 57 kHz. Full RDS frame/text decoding is not implemented.',
    };
  }

  // Stage 8: Audio LPF + Stereo Matrix
  const audioFc = Math.min(Math.min(16_000, fsIn * 0.42), Math.max(4_000, cfg.audioLpfCutoffHz));
  const audioTw = Math.min(8_000, Math.max(1_000, cfg.audioLpfTransitionHz));
  const audioTaps = designWindowedSincLpf(fsIn, audioFc, audioTw, 'hamming', 129);
  const audioFilterResp = evaluateFirResponse(audioTaps, fsIn, audioFc, audioTw, 'hamming', 1, 160);
  const lPlusR = convolveRealFir(mpxNorm, audioTaps);
  const lMinusR = pllRes.telemetry.outputMode === 'stereo'
    ? convolveRealFir(pllRes.lMinusR, audioTaps)
    : new Float32Array(len);

  // Stage 9: De-emphasis (50 us / 75 us / off)
  const tauSec = cfg.deemphasis === '50us' ? 50e-6 : cfg.deemphasis === '75us' ? 75e-6 : 0;
  const deemphasisResponse = computeDeemphasisResponse(cfg.deemphasis, 20_000);
  const deLpR = applyDeemphasisIir(lPlusR, fsIn, tauSec);
  const deLmR = pllRes.telemetry.outputMode === 'stereo' ? applyDeemphasisIir(lMinusR, fsIn, tauSec) : lMinusR;

  // Stage 10: Stereo Matrix + Resample to audioSampleRateHz + Audio Gain
  const audioRate = Math.max(16_000, Math.min(96_000, Math.round(cfg.audioSampleRateHz)));
  const gainLin = Math.pow(10, cfg.audioGainDb / 20);
  const rawL = new Float32Array(len);
  const rawR = new Float32Array(len);
  const rawMono = new Float32Array(len);

  for (let n = 0; n < len; n++) {
    rawMono[n] = deLpR[n] * gainLin;
    if (pllRes.telemetry.outputMode === 'stereo') {
      rawL[n] = (deLpR[n] + deLmR[n]) * gainLin;
      rawR[n] = (deLpR[n] - deLmR[n]) * gainLin;
    } else {
      rawL[n] = rawMono[n];
      rawR[n] = rawMono[n];
    }
  }

  const audioL = resampleLinear(rawL, fsIn, audioRate);
  const audioR = resampleLinear(rawR, fsIn, audioRate);
  const audioMono = resampleLinear(rawMono, fsIn, audioRate);

  let audioSq = 0;
  let audioPeak = 0;
  let clippedSamples = 0;
  for (let n = 0; n < audioL.length; n++) {
    const lv = audioL[n];
    const rv = audioR[n];
    audioSq += 0.5 * (lv * lv + rv * rv);
    const pk = Math.max(Math.abs(lv), Math.abs(rv));
    if (pk > audioPeak) audioPeak = pk;
    if (Math.abs(lv) > 0.999) { clippedSamples++; audioL[n] = Math.sign(lv) * 0.999; }
    if (Math.abs(rv) > 0.999) { clippedSamples++; audioR[n] = Math.sign(rv) * 0.999; }
    if (Math.abs(audioMono[n]) > 0.999) audioMono[n] = Math.sign(audioMono[n]) * 0.999;
  }
  const audioRmsDbFs = 20 * Math.log10(Math.max(Math.sqrt(audioSq / Math.max(1, audioL.length)), 1e-6));
  const audioSpec = computeRealSpectrumDb(audioMono, audioRate, 1024, 'hann');

  // Representative short time slices (keep UI plots crisp & fast)
  const iqPreviewLen = Math.min(len, 240);
  const iqTimeAxis = makeSliceTimeAxis(iqPreviewLen, fsIn);
  const audPreviewLen = Math.min(audioL.length, 320);
  const audTimeAxis = makeSliceTimeAxis(audPreviewLen, audioRate);
  const mpxPreviewLen = Math.min(len, 320);
  const mpxTimeAxis = makeSliceTimeAxis(mpxPreviewLen, fsIn);

  const fInstKhzSlice = new Float32Array(mpxPreviewLen);
  for (let n = 0; n < mpxPreviewLen; n++) fInstKhzSlice[n] = fInstHz[n] / 1e3;

  const stages: WbfmStageEntry[] = [
    {
      id: 'iq_input',
      order: 1,
      title: 'Complex I/Q Input',
      status: 'active',
      statusLabel: iq.source === 'recorded' ? 'RECORDED .CFILE' : 'LIVE RTL-SDR',
      formula: 'x[n] = I[n] + jQ[n]',
      purpose: 'Common complex-baseband interface shared identically by Live and Recorded modes.',
      sampleRateInHz: fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'Samples', value: len.toLocaleString() },
        { label: 'RMS Power', value: `${inputRmsDb.toFixed(1)} dBFS` },
        { label: 'DC |mean|', value: inputDcMag.toFixed(4) },
        { label: 'Clipped', value: `${clipIn}` },
      ],
      timeAxisSec: iqTimeAxis,
      timeTraces: [
        { label: 'I[n]', samples: iq.i.subarray(0, iqPreviewLen) },
        { label: 'Q[n]', samples: iq.q.subarray(0, iqPreviewLen) },
      ],
      spectrum: inputSpec,
      spectrumMaxFreqHz: fsIn / 2,
    },
    {
      id: 'freq_correction',
      order: 2,
      title: 'Digital Freq Correction',
      status: 'active',
      statusLabel: Math.abs(cfg.digitalCorrectionHz) >= 1 || cfg.enableDcBlock ? 'ACTIVE' : 'PASS-THROUGH',
      formula: 'y[n] = (x[n]-μ)e^{-j2π f_corr n / Fs}',
      purpose: 'Fine-centers the station and optionally removes residual DC offset.',
      sampleRateInHz: fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'Correction', value: `${cfg.digitalCorrectionHz.toFixed(0)} Hz` },
        { label: 'DC Block', value: cfg.enableDcBlock ? 'ON' : 'OFF' },
        { label: 'Peak Freq', value: `${(corrSpec.peakFreqHz / 1e3).toFixed(1)} kHz` },
      ],
      timeAxisSec: iqTimeAxis,
      timeTraces: [
        { label: 'I_corr', samples: workI.subarray(0, iqPreviewLen) },
        { label: 'Q_corr', samples: workQ.subarray(0, iqPreviewLen) },
      ],
      spectrum: corrSpec,
      spectrumMaxFreqHz: fsIn / 2,
    },
    {
      id: 'channel_filter',
      order: 3,
      title: 'Channel Filter / Decim',
      status: chFilterStatus,
      statusLabel: chFilterLabel,
      formula: 'y[m] = Σ h[k] x[mM-k]',
      purpose: chFilterNote,
      sampleRateInHz: iq.originalCaptureRateHz ?? fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'State', value: chFilterStatus.toUpperCase() },
        { label: 'Decimation', value: `×${iq.decimationApplied ?? 1}` },
        { label: 'Out Rate', value: `${(fsIn / 1e3).toFixed(1)} kS/s` },
      ],
      bodeResponse: chBode,
    },
    {
      id: 'fm_discriminator',
      order: 4,
      title: 'FM Arc Discriminator',
      status: 'active',
      statusLabel: 'ACTIVE',
      formula: 'f_i[n] = (Fs/2π)·arg(x[n]x*[n-1])',
      purpose: 'Extracts instantaneous frequency deviation directly from adjacent complex sample phase difference.',
      sampleRateInHz: fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'Peak Δf', value: `${(devPeak / 1e3).toFixed(1)} kHz` },
        { label: 'RMS Δf', value: `${(rmsDeviationHz / 1e3).toFixed(1)} kHz` },
        { label: 'Low-mag', value: `${lowMagCount}` },
        { label: 'Wraps', value: `${phaseWrapCount}` },
      ],
      timeAxisSec: mpxTimeAxis,
      timeTraces: [{ label: 'f_inst (kHz)', samples: fInstKhzSlice }],
    },
    {
      id: 'mpx_analysis',
      order: 5,
      title: 'FM Multiplex (MPX)',
      status: 'active',
      statusLabel: 'ACTIVE',
      formula: 'm(t) = (L+R) + A_p cos(2π·19k·t) + (L-R)sin(2π·38k·t)',
      purpose: 'Inspects baseband mono L+R (0–15 kHz), 19 kHz stereo pilot, 38 kHz L−R DSB-SC, and 57 kHz RDS band.',
      sampleRateInHz: fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'Pilot 19 kHz', value: `${pilotSnrDb.toFixed(1)} dB SNR` },
        { label: 'Pilot Peak', value: `${(pilotBandPeak.peakHz / 1e3).toFixed(2)} kHz` },
        { label: 'MPX Peak', value: `${(mpxSpectrum.peakFreqHz / 1e3).toFixed(1)} kHz` },
      ],
      spectrum: mpxSpectrum,
      spectrumMaxFreqHz: Math.min(fsIn / 2, 75_000),
    },
    {
      id: 'stereo_pll',
      order: 6,
      title: '19 kHz PLL & 38 kHz Stereo',
      status: pllRes.telemetry.outputMode === 'stereo' ? 'active' : 'disabled',
      statusLabel: pllRes.telemetry.outputMode === 'stereo' ? 'STEREO LOCKED' : 'MONO FALLBACK',
      formula: 'c_38[n] = sin(2θ_19[n])',
      purpose: pllRes.telemetry.fallbackReason ?? 'Coherent 2nd-order PLL tracks 19 kHz pilot to demodulate 38 kHz L−R sidebands.',
      sampleRateInHz: fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'Pilot SNR', value: `${pllRes.telemetry.pilotSnrDb.toFixed(1)} dB` },
        { label: 'PLL Err', value: `${pllRes.telemetry.pllFreqErrorHz.toFixed(2)} Hz` },
        { label: 'Confidence', value: `${(pllRes.telemetry.lockConfidence * 100).toFixed(0)}%` },
        { label: 'Mode', value: pllRes.telemetry.outputMode.toUpperCase() },
      ],
      timeAxisSec: mpxTimeAxis,
      timeTraces: [
        { label: 'Pilot Ref', samples: pllRes.pilotCarrier.subarray(0, mpxPreviewLen) },
        { label: 'L-R raw', samples: pllRes.lMinusR.subarray(0, mpxPreviewLen) },
      ],
    },
    {
      id: 'rds_check',
      order: 7,
      title: '57 kHz RDS Check',
      status: rdsTelemetry.bandCapable ? 'active' : 'unavailable',
      statusLabel: rdsTelemetry.bandCapable ? (rdsTelemetry.present ? 'ENERGY DETECTED' : 'NO RDS PEAK') : 'RATE TOO LOW',
      formula: 'SNR_57k = E[55..59 kHz] / E_adj',
      purpose: rdsTelemetry.note,
      sampleRateInHz: fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'Band Check', value: rdsTelemetry.bandCapable ? 'ENABLED' : 'N/A' },
        { label: '57 kHz SNR', value: rdsTelemetry.snrDb !== null ? `${rdsTelemetry.snrDb.toFixed(1)} dB` : 'N/A' },
        { label: 'RDS Text', value: 'Not decoded' },
      ],
    },
    {
      id: 'audio_lpf',
      order: 8,
      title: 'Audio LPF & Matrix',
      status: 'active',
      statusLabel: 'ACTIVE',
      formula: 'L = (L+R)+(L-R), R = (L+R)-(L-R)',
      purpose: 'Removes ultrasonic multiplex components above audio cutoff and combines stereo channels.',
      sampleRateInHz: fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'Cutoff', value: `${(audioFc / 1e3).toFixed(1)} kHz` },
        { label: 'Taps', value: `${audioTaps.length}` },
        { label: 'Output', value: pllRes.telemetry.outputMode.toUpperCase() },
      ],
      bodeResponse: { freqHz: audioFilterResp.freqHz.filter((f) => f <= 25_000), magDb: audioFilterResp.magnitudeDb.slice(0, audioFilterResp.freqHz.filter((f) => f <= 25_000).length), cutoffHz: audioFc },
    },
    {
      id: 'deemphasis',
      order: 9,
      title: `De-emphasis (${cfg.deemphasis})`,
      status: cfg.deemphasis === 'off' ? 'bypassed' : 'active',
      statusLabel: cfg.deemphasis === 'off' ? 'BYPASSED' : `${cfg.deemphasis} (-3 dB @ ${deemphasisResponse.cornerHz.toFixed(0)} Hz)`,
      formula: 'H(s) = 1 / (1 + sτ)',
      purpose: 'Matches transmitter pre-emphasis curve (50 μs Europe/Asia/India, 75 μs North America) to suppress high-frequency FM noise.',
      sampleRateInHz: fsIn,
      sampleRateOutHz: fsIn,
      metrics: [
        { label: 'Constant τ', value: cfg.deemphasis },
        { label: '-3 dB Corner', value: deemphasisResponse.cornerHz > 0 ? `${deemphasisResponse.cornerHz.toFixed(0)} Hz` : 'Flat' },
      ],
      bodeResponse: {
        freqHz: deemphasisResponse.freqHz,
        magDb: deemphasisResponse.magDb,
        cutoffHz: deemphasisResponse.cornerHz > 0 ? deemphasisResponse.cornerHz : undefined,
      },
    },
    {
      id: 'audio_output',
      order: 10,
      title: 'Recovered Audio Output',
      status: 'active',
      statusLabel: `${(audioRate / 1e3).toFixed(1)} kHz ${pllRes.telemetry.outputMode.toUpperCase()}`,
      formula: 'a[k] = resample(deemph(m), Fs_audio)',
      purpose: 'Final genuine recovered audio ready for Web Audio playback, spectrogram view, and 16-bit PCM WAV export.',
      sampleRateInHz: fsIn,
      sampleRateOutHz: audioRate,
      metrics: [
        { label: 'Audio Rate', value: `${(audioRate / 1e3).toFixed(1)} kHz` },
        { label: 'RMS', value: `${audioRmsDbFs.toFixed(1)} dBFS` },
        { label: 'Peak', value: audioPeak.toFixed(2) },
        { label: 'Clips', value: `${clippedSamples}` },
      ],
      timeAxisSec: audTimeAxis,
      timeTraces: [
        { label: 'Left', samples: audioL.subarray(0, audPreviewLen) },
        { label: 'Right', samples: audioR.subarray(0, audPreviewLen) },
      ],
      spectrum: audioSpec,
      spectrumMaxFreqHz: Math.min(20_000, audioRate / 2),
    },
  ];

  return {
    inputSampleRateHz: fsIn,
    durationSec: len / fsIn,
    iqSamples: len,
    discriminator: {
      fInstHz,
      peakDeviationHz: devPeak,
      rmsDeviationHz,
      phaseWrapCount,
      lowMagCount,
    },
    mpxSpectrum,
    pilotTelemetry: pllRes.telemetry,
    rdsTelemetry,
    deemphasisResponse,
    audio: {
      left: audioL,
      right: audioR,
      mono: audioMono,
      sampleRateHz: audioRate,
      durationSec: audioL.length / audioRate,
      rmsDbFs: audioRmsDbFs,
      peakAbs: audioPeak,
      clippedSamples,
      isStereo: pllRes.telemetry.outputMode === 'stereo',
    },
    stages,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 16-bit PCM Stereo WAV Encoder
// ---------------------------------------------------------------------------

export function encodeStereoWav16(
  left: Float32Array,
  right: Float32Array,
  sampleRateHz: number,
): ArrayBuffer {
  const numFrames = Math.min(left.length, right.length);
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataBytes = numFrames * numChannels * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  const writeAscii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, Math.round(sampleRateHz), true);
  view.setUint32(28, Math.round(sampleRateHz) * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let off = 44;
  for (let n = 0; n < numFrames; n++) {
    const l = Math.max(-1, Math.min(1, left[n]));
    const r = Math.max(-1, Math.min(1, right[n]));
    view.setInt16(off, l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff), true);
    view.setInt16(off + 2, r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff), true);
    off += 4;
  }
  return buf;
}
