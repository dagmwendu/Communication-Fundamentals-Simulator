import type {
  EngineBlockConfig,
  GraphEvaluationResult,
  SourceParams,
  StageMetrics,
  StageOutput,
} from './types';

/**
 * Deterministic seeded PRNG (Mulberry32) so noise and random draws
 * are reproducible across frames and tests.
 */
export function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Box-Muller standard normal generator using a seeded PRNG.
 */
export function fillGaussianNoise(
  out: Float32Array,
  rmsV: number,
  seed: number,
  frameOffset = 0,
): void {
  if (rmsV <= 0) {
    out.fill(0);
    return;
  }
  const rng = createSeededRng((seed ^ Math.imul(frameOffset + 1, 2654435761)) >>> 0);
  const len = out.length;
  for (let i = 0; i < len; i += 2) {
    const u1 = Math.max(1e-12, rng());
    const u2 = rng();
    const mag = rmsV * Math.sqrt(-2.0 * Math.log(u1));
    const angle = 2.0 * Math.PI * u2;
    out[i] = mag * Math.cos(angle);
    if (i + 1 < len) {
      out[i + 1] = mag * Math.sin(angle);
    }
  }
}

/**
 * Plans an alias-free sample rate in Hz given the highest active signal frequency.
 * Guarantees at least `oversampleFactor` samples per cycle and snaps to clean multiples.
 */
export function planSampleRateHz(
  maxSignalFreqHz: number,
  oversampleFactor = 20,
  minSampleRateHz = 8192,
): number {
  const safeMax = Math.max(1, maxSignalFreqHz);
  const target = Math.max(minSampleRateHz, safeMax * oversampleFactor);
  // Snap up to clean power-of-two multiple of 1024 Hz for crisp FFT bin spacing
  const base = 1024;
  let rate = base;
  while (rate < target) {
    rate *= 2;
  }
  return rate;
}

export function getMaxSourceFrequencyHz(params: SourceParams): number {
  if (params.waveform === 'sum-of-tones' && params.tones.length > 0) {
    let maxF = 1;
    for (const tone of params.tones) {
      if (tone.frequencyHz > maxF) maxF = tone.frequencyHz;
    }
    return maxF;
  }
  // Triangle & pulse include harmonics; plan headroom for 7th harmonic
  const harmonicMultiplier =
    params.waveform === 'triangle' || params.waveform === 'pulse' ? 7 : 1;
  return Math.max(1, params.frequencyHz * harmonicMultiplier);
}

/**
 * Fills `out` with the configured waveform starting at `t0Sec`.
 */
export function synthesizeSource(
  out: Float32Array,
  sampleRateHz: number,
  params: SourceParams,
  t0Sec = 0,
): void {
  const n = out.length;
  const dt = 1 / sampleRateHz;
  const f = Math.max(0.1, params.frequencyHz);
  const amp = params.amplitudeV;
  const dc = params.dcOffsetV || 0;

  if (params.waveform === 'sinusoid') {
    const omega = 2 * Math.PI * f;
    for (let i = 0; i < n; i++) {
      const t = t0Sec + i * dt;
      out[i] = dc + amp * Math.sin(omega * t);
    }
    return;
  }

  if (params.waveform === 'triangle') {
    const sym = Math.min(0.95, Math.max(0.05, params.symmetry || 0.5));
    for (let i = 0; i < n; i++) {
      const t = t0Sec + i * dt;
      const phase = ((t * f) % 1 + 1) % 1;
      const val =
        phase < sym
          ? -1 + (2 * phase) / sym
          : 1 - (2 * (phase - sym)) / (1 - sym);
      out[i] = dc + amp * val;
    }
    return;
  }

  if (params.waveform === 'pulse') {
    const duty = Math.min(0.95, Math.max(0.05, params.dutyCycle || 0.5));
    for (let i = 0; i < n; i++) {
      const t = t0Sec + i * dt;
      const phase = ((t * f) % 1 + 1) % 1;
      out[i] = dc + (phase < duty ? amp : -amp);
    }
    return;
  }

  // sum-of-tones
  const tones = params.tones.length > 0
    ? params.tones
    : [{ frequencyHz: f, amplitudeV: amp, phaseDeg: 0 }];

  for (let i = 0; i < n; i++) {
    const t = t0Sec + i * dt;
    let sum = dc;
    for (let k = 0; k < tones.length; k++) {
      const tone = tones[k];
      const rad = (tone.phaseDeg * Math.PI) / 180;
      sum += tone.amplitudeV * Math.sin(2 * Math.PI * tone.frequencyHz * t + rad);
    }
    out[i] = sum;
  }
}

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT.
 * `re` and `im` must have identical power-of-two length N.
 */
export function fftRadix2(re: Float32Array, im: Float32Array, inverse = false): void {
  const n = re.length;
  if (n <= 1 || (n & (n - 1)) !== 0) {
    throw new Error(`FFT size must be a power of 2, received ${n}`);
  }

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  const dir = inverse ? 1 : -1;
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const stepAngle = (dir * 2 * Math.PI) / size;
    const wStepRe = Math.cos(stepAngle);
    const wStepIm = Math.sin(stepAngle);

    for (let start = 0; start < n; start += size) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;
        const oRe = re[oddIdx] * wRe - im[oddIdx] * wIm;
        const oIm = re[oddIdx] * wIm + im[oddIdx] * wRe;

        re[oddIdx] = re[evenIdx] - oRe;
        im[oddIdx] = im[evenIdx] - oIm;
        re[evenIdx] += oRe;
        im[evenIdx] += oIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

/**
 * Computes one-sided amplitude spectrum (V) and dBFS using a Hann window
 * calibrated for accurate tone amplitude recovery.
 */
export function computeOneSidedSpectrum(
  samples: Float32Array,
  sampleRateHz: number,
  freqOut: Float32Array,
  magVOut: Float32Array,
  dbFsOut: Float32Array,
  workRe: Float32Array,
  workIm: Float32Array,
): void {
  const n = samples.length;
  // Apply Hann window with coherent gain normalization (0.5)
  const twoPiOverNm1 = (2 * Math.PI) / Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos(twoPiOverNm1 * i));
    workRe[i] = samples[i] * w;
    workIm[i] = 0;
  }

  fftRadix2(workRe, workIm, false);

  const bins = n >> 1;
  const df = sampleRateHz / n;
  // Coherent gain of Hann window is 0.5, single-sided doubles AC bins -> scale = 4 / n
  const acScale = 4 / n;
  const dcScale = 2 / n;

  for (let k = 0; k < bins; k++) {
    freqOut[k] = k * df;
    const re = workRe[k];
    const im = workIm[k];
    const mag = Math.hypot(re, im) * (k === 0 ? dcScale : acScale);
    magVOut[k] = mag;
    dbFsOut[k] = 20 * Math.log10(Math.max(mag, 1e-7));
  }
}

/**
 * Computes discrete Hilbert transform (quadrature signal) via frequency domain.
 */
export function computeHilbertTransform(
  samples: Float32Array,
  hilbertOut: Float32Array,
  workRe: Float32Array,
  workIm: Float32Array,
): void {
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    workRe[i] = samples[i];
    workIm[i] = 0;
  }
  fftRadix2(workRe, workIm, false);

  const half = n >> 1;
  // DC & Nyquist multiplied by 0; positive freqs by -j; negative freqs by +j
  workRe[0] = 0;
  workIm[0] = 0;
  if (half < n) {
    workRe[half] = 0;
    workIm[half] = 0;
  }
  for (let k = 1; k < half; k++) {
    // (a + jb)*(-j) = b - ja
    const re = workRe[k];
    const im = workIm[k];
    workRe[k] = im;
    workIm[k] = -re;
  }
  for (let k = half + 1; k < n; k++) {
    // (a + jb)*(+j) = -b + ja
    const re = workRe[k];
    const im = workIm[k];
    workRe[k] = -im;
    workIm[k] = re;
  }

  fftRadix2(workRe, workIm, true);
  for (let i = 0; i < n; i++) {
    hilbertOut[i] = workRe[i];
  }
}

export function measureStageMetrics(
  samples: Float32Array,
  freqHz: Float32Array,
  magV: Float32Array,
  noiseSamples: Float32Array | null,
): StageMetrics {
  const n = samples.length;
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i];
    sumSq += v * v;
    const absV = Math.abs(v);
    if (absV > peak) peak = absV;
  }
  const rmsV = Math.sqrt(sumSq / n);
  const powerW = sumSq / n; // 1-ohm normalized power
  // dBm referenced to 50 ohm load: P_50 = V_rms^2 / 50
  const power50W = powerW / 50;
  const powerDbm50Ohm = 10 * Math.log10(Math.max(power50W, 1e-15) * 1000);

  let dominantIdx = 1;
  let dominantMagV = 0;
  let totalSpecPower = 0;
  for (let k = 1; k < magV.length; k++) {
    const m = magV[k];
    totalSpecPower += m * m;
    if (m > dominantMagV) {
      dominantMagV = m;
      dominantIdx = k;
    }
  }
  const dominantFreqHz = freqHz[dominantIdx] ?? 0;

  // 99% occupied bandwidth
  let bandwidth99Hz = 0;
  if (totalSpecPower > 0) {
    let cum = 0;
    const target = totalSpecPower * 0.99;
    for (let k = 1; k < magV.length; k++) {
      cum += magV[k] * magV[k];
      if (cum >= target) {
        bandwidth99Hz = freqHz[k];
        break;
      }
    }
  }

  let snrDb: number | null = null;
  if (noiseSamples) {
    let noisePower = 0;
    let sigPower = 0;
    for (let i = 0; i < n; i++) {
      const nv = noiseSamples[i];
      const sv = samples[i] - nv;
      noisePower += nv * nv;
      sigPower += sv * sv;
    }
    if (noisePower > 1e-18) {
      snrDb = 10 * Math.log10(Math.max(sigPower, 1e-18) / noisePower);
    } else {
      snrDb = 120;
    }
  }

  return {
    rmsV,
    peakV: peak,
    powerW,
    powerDbm50Ohm,
    dominantFreqHz,
    dominantMagV,
    bandwidth99Hz,
    snrDb,
  };
}

/**
 * Reusable preallocated buffer pool for zero-GC 60fps block-graph evaluation.
 */
export class SignalBufferPool {
  readonly fftSize: number;
  readonly bins: number;
  readonly timeAxisSec: Float32Array;
  readonly workRe: Float32Array;
  readonly workIm: Float32Array;
  readonly noiseScratch: Float32Array;
  private stageBuffers: Map<
    string,
    {
      timeSamples: Float32Array;
      hilbertSamples: Float32Array;
      spectrumFreqHz: Float32Array;
      spectrumMagV: Float32Array;
      spectrumDbFS: Float32Array;
    }
  > = new Map();

  constructor(fftSize = 1024) {
    this.fftSize = fftSize;
    this.bins = fftSize >> 1;
    this.timeAxisSec = new Float32Array(fftSize);
    this.workRe = new Float32Array(fftSize);
    this.workIm = new Float32Array(fftSize);
    this.noiseScratch = new Float32Array(fftSize);
  }

  getStageBuffers(blockId: string) {
    let entry = this.stageBuffers.get(blockId);
    if (!entry) {
      entry = {
        timeSamples: new Float32Array(this.fftSize),
        hilbertSamples: new Float32Array(this.fftSize),
        spectrumFreqHz: new Float32Array(this.bins),
        spectrumMagV: new Float32Array(this.bins),
        spectrumDbFS: new Float32Array(this.bins),
      };
      this.stageBuffers.set(blockId, entry);
    }
    return entry;
  }
}

/**
 * Evaluates a linear chain of blocks, exposing every stage's output for plotting.
 */
export function evaluateBlockGraph(
  blocks: EngineBlockConfig[],
  simTimeSec: number,
  pool: SignalBufferPool,
  frameCounter = 0,
): GraphEvaluationResult {
  const n = pool.fftSize;

  // Determine alias-free sample rate from all sources
  let maxFreqHz = 100;
  for (const b of blocks) {
    if (b.type === 'source') {
      const f = getMaxSourceFrequencyHz(b.params);
      if (f > maxFreqHz) maxFreqHz = f;
    }
  }
  const sampleRateHz = planSampleRateHz(maxFreqHz, 20, 8192);
  const dt = 1 / sampleRateHz;
  for (let i = 0; i < n; i++) {
    pool.timeAxisSec[i] = i * dt;
  }

  const stages: StageOutput[] = [];
  let prevSamples: Float32Array | null = null;

  for (const block of blocks) {
    const bufs = pool.getStageBuffers(block.id);
    let activeNoise: Float32Array | null = null;

    if (block.type === 'source') {
      synthesizeSource(bufs.timeSamples, sampleRateHz, block.params, simTimeSec);
    } else if (block.type === 'gain') {
      const src = prevSamples ?? bufs.timeSamples;
      const g = block.gainLinear;
      // Optional integer sample delay approximation for phase shift at dominant freq
      for (let i = 0; i < n; i++) {
        bufs.timeSamples[i] = src[i] * g;
      }
    } else if (block.type === 'channel') {
      const src = prevSamples ?? bufs.timeSamples;
      const attenLinear = Math.pow(10, -block.attenuationDb / 20);
      fillGaussianNoise(pool.noiseScratch, block.noiseRmsV, block.seed, frameCounter);
      for (let i = 0; i < n; i++) {
        bufs.timeSamples[i] = src[i] * attenLinear + pool.noiseScratch[i];
      }
      activeNoise = pool.noiseScratch;
    }

    computeOneSidedSpectrum(
      bufs.timeSamples,
      sampleRateHz,
      bufs.spectrumFreqHz,
      bufs.spectrumMagV,
      bufs.spectrumDbFS,
      pool.workRe,
      pool.workIm,
    );

    computeHilbertTransform(
      bufs.timeSamples,
      bufs.hilbertSamples,
      pool.workRe,
      pool.workIm,
    );

    const metrics = measureStageMetrics(
      bufs.timeSamples,
      bufs.spectrumFreqHz,
      bufs.spectrumMagV,
      activeNoise,
    );

    stages.push({
      blockId: block.id,
      label: block.label,
      role: block.role,
      sampleRateHz,
      // Clone views or copy so postMessage / state snapshots remain immutable
      timeSamples: new Float32Array(bufs.timeSamples),
      hilbertSamples: new Float32Array(bufs.hilbertSamples),
      timeAxisSec: new Float32Array(pool.timeAxisSec),
      spectrumFreqHz: new Float32Array(bufs.spectrumFreqHz),
      spectrumMagV: new Float32Array(bufs.spectrumMagV),
      spectrumDbFS: new Float32Array(bufs.spectrumDbFS),
      metrics,
    });

    prevSamples = bufs.timeSamples;
  }

  return {
    stages,
    sampleRateHz,
    fftSize: n,
    simTimeSec,
  };
}
