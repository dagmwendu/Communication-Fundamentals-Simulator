import {
  computeHilbertTransform,
  computeOneSidedSpectrum,
  fftRadix2,
  fillGaussianNoise,
} from './dsp';
import type { ToneComponent } from './types';

export type BandwidthDefinition = '3dB' | 'null-to-null' | '90pct' | '99pct';

export function computeChannelSnrLinear(
  signalPowerW: number,
  noisePsdWPerHz: number,
  bandwidthHz: number,
): number {
  const noisePower = Math.max(1e-18, noisePsdWPerHz * Math.max(1, bandwidthHz));
  return Math.max(0, signalPowerW / noisePower);
}

export function computeShannonCapacityBps(
  bandwidthHz: number,
  snrLinear: number,
): number {
  if (bandwidthHz <= 0 || snrLinear <= 0) return 0;
  return bandwidthHz * Math.log2(1 + snrLinear);
}

export function computePeriodicTonePower(
  dcOffsetV: number,
  tones: ToneComponent[],
): number {
  let p = dcOffsetV * dcOffsetV;
  for (const t of tones) {
    p += 0.5 * t.amplitudeV * t.amplitudeV;
  }
  return p;
}

export function computeSamplePowerW(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return sum / samples.length;
}

export function computeSampleEnergyJ(
  samples: Float32Array,
  sampleRateHz: number,
): number {
  if (samples.length === 0 || sampleRateHz <= 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return sum / sampleRateHz;
}

export function measureBandwidthFromSpectrum(
  freqHz: Float32Array | number[],
  magV: Float32Array | number[],
  def: BandwidthDefinition,
): number {
  const len = Math.min(freqHz.length, magV.length);
  if (len < 2) return 0;

  let peakMag = 0;
  let peakIdx = 0;
  let totalPow = 0;
  for (let i = 0; i < len; i++) {
    const m = Math.abs(magV[i]);
    totalPow += m * m;
    if (m > peakMag) {
      peakMag = m;
      peakIdx = i;
    }
  }
  if (peakMag <= 1e-12 || totalPow <= 1e-18) return 0;

  if (def === '3dB') {
    const thresh = peakMag * Math.SQRT1_2;
    let upperIdx = peakIdx;
    for (let i = peakIdx; i < len; i++) {
      if (Math.abs(magV[i]) >= thresh) upperIdx = i;
      else break;
    }
    return Math.max(freqHz[1] - freqHz[0], freqHz[upperIdx] - (peakIdx === 0 ? 0 : freqHz[0]));
  }

  if (def === 'null-to-null') {
    let minAfterPeak = peakMag;
    let nullIdx = len - 1;
    for (let i = peakIdx + 1; i < len; i++) {
      const m = Math.abs(magV[i]);
      if (m <= peakMag * 0.03) {
        nullIdx = i;
        break;
      }
      if (m < minAfterPeak) {
        minAfterPeak = m;
        nullIdx = i;
      }
    }
    return freqHz[nullIdx];
  }

  const targetFrac = def === '90pct' ? 0.9 : 0.99;
  const targetPow = totalPow * targetFrac;
  let cum = 0;
  for (let i = 0; i < len; i++) {
    const m = Math.abs(magV[i]);
    cum += m * m;
    if (cum >= targetPow) {
      return freqHz[i];
    }
  }
  return freqHz[len - 1];
}

// ---------- Fourier Series ----------

export type PeriodicSeriesWaveform = 'square' | 'triangle' | 'pulse';

export interface FourierHarmonic {
  n: number;
  mag: number; // one-sided harmonic amplitude 2|c_n| for n>=1, or |c_0| for n=0
  cnMag: number; // two-sided |c_n|
  phaseDeg: number;
}

export function computeFourierSeries(
  waveform: PeriodicSeriesWaveform,
  amplitudeV: number,
  dutyCycle: number,
  maxN: number,
): { c0: number; harmonics: FourierHarmonic[]; totalTheoryPowerW: number } {
  const harmonics: FourierHarmonic[] = [];
  const d = Math.min(0.95, Math.max(0.05, dutyCycle));

  if (waveform === 'square') {
    // Odd symmetry square wave in [-A, +A]: b_n = 4A / (pi n) for odd n -> c_n = -j 2A/(pi n)
    for (let n = 0; n <= maxN; n++) {
      if (n === 0 || n % 2 === 0) {
        harmonics.push({ n, mag: 0, cnMag: 0, phaseDeg: 0 });
      } else {
        const ampN = (4 * amplitudeV) / (Math.PI * n);
        harmonics.push({ n, mag: ampN, cnMag: ampN / 2, phaseDeg: -90 });
      }
    }
    return { c0: 0, harmonics, totalTheoryPowerW: amplitudeV * amplitudeV };
  }

  if (waveform === 'triangle') {
    // Symmetric triangle wave in [-A, +A]: a_n = 8A / (pi^2 n^2) for odd n (even function of cos)
    for (let n = 0; n <= maxN; n++) {
      if (n === 0 || n % 2 === 0) {
        harmonics.push({ n, mag: 0, cnMag: 0, phaseDeg: 0 });
      } else {
        const ampN = (8 * amplitudeV) / (Math.PI * Math.PI * n * n);
        const sign = ((n - 1) / 2) % 2 === 0 ? 0 : 180;
        harmonics.push({ n, mag: ampN, cnMag: ampN / 2, phaseDeg: sign });
      }
    }
    return { c0: 0, harmonics, totalTheoryPowerW: (amplitudeV * amplitudeV) / 3 };
  }

  // Unipolar pulse train [0, A] with duty cycle d centered at t=0 (even function)
  const c0 = amplitudeV * d;
  for (let n = 0; n <= maxN; n++) {
    if (n === 0) {
      harmonics.push({ n: 0, mag: c0, cnMag: c0, phaseDeg: 0 });
    } else {
      const cn = amplitudeV * d * (Math.sin(Math.PI * n * d) / (Math.PI * n * d));
      harmonics.push({
        n,
        mag: Math.abs(2 * cn),
        cnMag: Math.abs(cn),
        phaseDeg: cn >= 0 ? 0 : 180,
      });
    }
  }
  return { c0, harmonics, totalTheoryPowerW: amplitudeV * amplitudeV * d };
}

export function synthesizeFourierPartialSum(
  waveform: PeriodicSeriesWaveform,
  amplitudeV: number,
  dutyCycle: number,
  f0Hz: number,
  numHarmonics: number,
  sampleCount: number,
  cycles = 2,
): {
  timeAxisSec: Float32Array;
  idealSamples: Float32Array;
  partialSamples: Float32Array;
  harmonics: FourierHarmonic[];
  totalTheoryPowerW: number;
  partialPowerW: number;
  gibbsOvershootPct: number;
} {
  const { c0, harmonics, totalTheoryPowerW } = computeFourierSeries(
    waveform,
    amplitudeV,
    dutyCycle,
    numHarmonics,
  );
  const periodSec = 1 / Math.max(1, f0Hz);
  const durationSec = cycles * periodSec;
  const dt = durationSec / sampleCount;

  const timeAxisSec = new Float32Array(sampleCount);
  const idealSamples = new Float32Array(sampleCount);
  const partialSamples = new Float32Array(sampleCount);
  const d = Math.min(0.95, Math.max(0.05, dutyCycle));

  for (let i = 0; i < sampleCount; i++) {
    const t = i * dt;
    timeAxisSec[i] = t;

    // Ideal waveform
    const ph = ((t * f0Hz) % 1 + 1) % 1;
    if (waveform === 'square') {
      idealSamples[i] = ph < 0.5 ? amplitudeV : -amplitudeV;
    } else if (waveform === 'triangle') {
      idealSamples[i] =
        ph < 0.25
          ? 1 - 4 * ph
          : ph < 0.75
          ? -1 + 4 * (ph - 0.25)
          : 1 - 4 * (1 - ph);
      // Use cosine-aligned triangle wave: x(0)=+A, x(T/2)=-A
      const tri = ph < 0.5 ? 1 - 4 * ph : -1 + 4 * (ph - 0.5);
      idealSamples[i] = amplitudeV * tri;
    } else {
      // Centered pulse train of width d
      idealSamples[i] = ph < d / 2 || ph > 1 - d / 2 ? amplitudeV : 0;
    }

    // Partial sum
    let sum = c0;
    for (let k = 1; k < harmonics.length; k++) {
      const h = harmonics[k];
      if (h.mag === 0) continue;
      if (waveform === 'square') {
        sum += h.mag * Math.sin(2 * Math.PI * h.n * f0Hz * t);
      } else if (waveform === 'triangle') {
        const sign = h.phaseDeg === 0 ? 1 : -1;
        sum += sign * h.mag * Math.cos(2 * Math.PI * h.n * f0Hz * t);
      } else {
        const sign = h.phaseDeg === 0 ? 1 : -1;
        sum += sign * h.mag * Math.cos(2 * Math.PI * h.n * f0Hz * t);
      }
    }
    partialSamples[i] = sum;
  }

  let partialPowerW = c0 * c0;
  for (let k = 1; k < harmonics.length; k++) {
    partialPowerW += 2 * harmonics[k].cnMag * harmonics[k].cnMag;
  }

  // Peak Gibbs overshoot relative to jump step height
  let maxPartial = -Infinity;
  let minPartial = Infinity;
  for (let i = 0; i < sampleCount; i++) {
    if (partialSamples[i] > maxPartial) maxPartial = partialSamples[i];
    if (partialSamples[i] < minPartial) minPartial = partialSamples[i];
  }
  const stepHeight = waveform === 'pulse' ? amplitudeV : 2 * amplitudeV;
  const maxAllowed = amplitudeV;
  const overshootAbs = Math.max(0, maxPartial - maxAllowed);
  const gibbsOvershootPct =
    waveform === 'triangle' || stepHeight <= 0 ? 0 : (overshootAbs / stepHeight) * 100;

  return {
    timeAxisSec,
    idealSamples,
    partialSamples,
    harmonics,
    totalTheoryPowerW,
    partialPowerW,
    gibbsOvershootPct,
  };
}

// ---------- Fourier Transform & Bandwidth ----------

export type TransformPairKind = 'rect' | 'triangle' | 'gaussian' | 'exponential';

export function sincNormalized(x: number): number {
  if (Math.abs(x) < 1e-7) return 1;
  return Math.sin(Math.PI * x) / (Math.PI * x);
}

export function evaluateTransformPair(options: {
  kind: TransformPairKind;
  tauSec: number;
  shiftSec: number;
  scaleA: number;
  carrierHz: number;
  timeSpanSec: number;
  maxFreqHz: number;
  numPoints?: number;
}): {
  timeAxisSec: Float32Array;
  timeSamples: Float32Array;
  freqHz: Float32Array;
  magSpectrum: Float32Array;
  phaseDeg: Float32Array;
  totalEnergyJ: number;
  firstNullHz: number;
} {
  const {
    kind,
    tauSec,
    shiftSec,
    scaleA,
    carrierHz,
    timeSpanSec,
    maxFreqHz,
    numPoints = 512,
  } = options;

  const safeTau = Math.max(1e-4, tauSec);
  const safeA = Math.max(0.25, scaleA);

  const timeAxisSec = new Float32Array(numPoints);
  const timeSamples = new Float32Array(numPoints);
  for (let i = 0; i < numPoints; i++) {
    const t = -timeSpanSec / 2 + (timeSpanSec * i) / (numPoints - 1);
    timeAxisSec[i] = t;
    const u = safeA * (t - shiftSec);
    let base = 0;
    if (kind === 'rect') {
      base = Math.abs(u) <= safeTau / 2 ? 1 : 0;
    } else if (kind === 'triangle') {
      base = Math.abs(u) <= safeTau ? 1 - Math.abs(u) / safeTau : 0;
    } else if (kind === 'gaussian') {
      base = Math.exp(-Math.PI * (u / safeTau) * (u / safeTau));
    } else {
      base = u >= 0 ? Math.exp(-u / safeTau) : 0;
    }
    const mod = carrierHz > 0 ? Math.cos(2 * Math.PI * carrierHz * t) : 1;
    timeSamples[i] = base * mod;
  }

  const freqHz = new Float32Array(numPoints);
  const magSpectrum = new Float32Array(numPoints);
  const phaseDeg = new Float32Array(numPoints);

  const evalBaseComplex = (f: number): { re: number; im: number } => {
    const fScaled = f / safeA;
    if (kind === 'rect') {
      return { re: (safeTau / safeA) * sincNormalized(fScaled * safeTau), im: 0 };
    }
    if (kind === 'triangle') {
      const s = sincNormalized(fScaled * safeTau);
      return { re: (safeTau / safeA) * s * s, im: 0 };
    }
    if (kind === 'gaussian') {
      return {
        re: (safeTau / safeA) * Math.exp(-Math.PI * (fScaled * safeTau) * (fScaled * safeTau)),
        im: 0,
      };
    }
    // one-sided exponential e^(-t/tau) u(t) -> 1 / (1/tau + j 2 pi f)
    const alpha = 1 / safeTau;
    const w = 2 * Math.PI * fScaled;
    const denom = alpha * alpha + w * w;
    return {
      re: (alpha / denom) / safeA,
      im: (-w / denom) / safeA,
    };
  };

  for (let i = 0; i < numPoints; i++) {
    const f = -maxFreqHz + (2 * maxFreqHz * i) / (numPoints - 1);
    freqHz[i] = f;
    let re = 0;
    let im = 0;
    if (carrierHz > 0) {
      const pPlus = evalBaseComplex(f - carrierHz);
      const pMinus = evalBaseComplex(f + carrierHz);
      re = 0.5 * (pPlus.re + pMinus.re);
      im = 0.5 * (pPlus.im + pMinus.im);
    } else {
      const base = evalBaseComplex(f);
      re = base.re;
      im = base.im;
    }
    // Apply time shift e^{-j 2 pi f shiftSec}
    const angShift = -2 * Math.PI * f * shiftSec;
    const cs = Math.cos(angShift);
    const sn = Math.sin(angShift);
    const rotRe = re * cs - im * sn;
    const rotIm = re * sn + im * cs;

    magSpectrum[i] = Math.hypot(rotRe, rotIm);
    phaseDeg[i] = (Math.atan2(rotIm, rotRe) * 180) / Math.PI;
  }

  const dt = timeSpanSec / Math.max(1, numPoints - 1);
  let totalEnergyJ = 0;
  for (let i = 0; i < numPoints; i++) {
    totalEnergyJ += timeSamples[i] * timeSamples[i] * dt;
  }

  const firstNullHz = safeA / safeTau;
  return {
    timeAxisSec,
    timeSamples,
    freqHz,
    magSpectrum,
    phaseDeg,
    totalEnergyJ,
    firstNullHz,
  };
}

// ---------- Systems and Filters ----------

export type FilterKind = 'lowpass' | 'bandpass' | 'custom';

export interface FilterEvalPoint {
  mag: number;
  magDb: number;
  phaseRad: number;
  phaseDeg: number;
  groupDelayMs: number;
}

export function evaluateFilterAtFrequency(
  kind: FilterKind,
  fHz: number,
  cutoffHz: number,
  order: number,
  centerHz: number,
  ampTilt: number,
  phaseDistortion: number,
): FilterEvalPoint {
  const safeFc = Math.max(20, cutoffHz);
  const absF = Math.abs(fHz);
  let mag = 1;
  let basePhaseRad = -2 * Math.PI * fHz * 0.0008; // baseline linear delay 0.8 ms

  if (kind === 'lowpass') {
    const ratio = absF / safeFc;
    mag = 1 / Math.sqrt(1 + Math.pow(ratio, 2 * order));
    basePhaseRad -= order * Math.atan(ratio) * Math.sign(fHz || 1);
  } else if (kind === 'bandpass') {
    const bw = Math.max(40, safeFc);
    const dist = Math.abs(absF - centerHz) / (bw / 2);
    mag = 1 / Math.sqrt(1 + Math.pow(dist, 2 * order));
    basePhaseRad -= order * Math.atan((absF - centerHz) / (bw / 2)) * Math.sign(fHz || 1);
  } else {
    // Custom: tunable passband amplitude tilt + lowpass roll-off
    const ratio = absF / safeFc;
    const tiltFactor = Math.max(0.2, 1 + ampTilt * Math.min(1.5, absF / safeFc));
    mag = tiltFactor / Math.sqrt(1 + Math.pow(ratio, 2 * order));
  }

  // Add controllable nonlinear cubic phase distortion: -beta * (f/fc)^3
  const normF = fHz / safeFc;
  const nonlinearPhase = -phaseDistortion * Math.pow(normF, 3);
  const phaseRad = basePhaseRad + nonlinearPhase;

  return {
    mag,
    magDb: 20 * Math.log10(Math.max(mag, 1e-6)),
    phaseRad,
    phaseDeg: (((phaseRad * 180) / Math.PI + 180) % 360 + 360) % 360 - 180,
    groupDelayMs: 0, // computed by finite difference over frequency grid
  };
}

export function applyFrequencyDomainFilter(
  samples: Float32Array,
  sampleRateHz: number,
  transferFn: (freqHz: number) => { re: number; im: number },
): Float32Array {
  const n = samples.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  re.set(samples);
  fftRadix2(re, im, false);

  const half = n >> 1;
  const df = sampleRateHz / n;
  for (let k = 0; k < n; k++) {
    const f = k <= half ? k * df : (k - n) * df;
    const h = transferFn(f);
    const xr = re[k];
    const xi = im[k];
    re[k] = xr * h.re - xi * h.im;
    im[k] = xr * h.im + xi * h.re;
  }

  fftRadix2(re, im, true);
  return re;
}

// ---------- Hilbert Transform & Two-Sided Spectrum ----------

export function computeTwoSidedMagnitudeSpectrum(
  realSamples: Float32Array,
  imagSamples: Float32Array | null,
  sampleRateHz: number,
): { freqHz: Float32Array; magV: Float32Array } {
  const n = realSamples.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const twoPiOverNm1 = (2 * Math.PI) / Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos(twoPiOverNm1 * i));
    re[i] = realSamples[i] * w;
    im[i] = imagSamples ? imagSamples[i] * w : 0;
  }
  fftRadix2(re, im, false);

  const half = n >> 1;
  const df = sampleRateHz / n;
  const scale = 2 / n; // Hann coherent gain = 0.5 -> 1 / (0.5 * n)
  const freqHz = new Float32Array(n);
  const magV = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const shiftedIdx = (i + half) % n;
    const signedK = i - half;
    freqHz[i] = signedK * df;
    magV[i] = Math.hypot(re[shiftedIdx], im[shiftedIdx]) * scale;
  }

  return { freqHz, magV };
}

export function extractComplexEnvelope(
  bandpassSamples: Float32Array,
  sampleRateHz: number,
  carrierHz: number,
): {
  hilbertSamples: Float32Array;
  envelopeV: Float32Array;
  instPhaseRad: Float32Array;
  basebandI: Float32Array;
  basebandQ: Float32Array;
} {
  const n = bandpassSamples.length;
  const hilbertSamples = new Float32Array(n);
  const workRe = new Float32Array(n);
  const workIm = new Float32Array(n);
  computeHilbertTransform(bandpassSamples, hilbertSamples, workRe, workIm);

  const envelopeV = new Float32Array(n);
  const instPhaseRad = new Float32Array(n);
  const basebandI = new Float32Array(n);
  const basebandQ = new Float32Array(n);

  const dt = 1 / sampleRateHz;
  let prevAngle = 0;
  let unwrapOffset = 0;

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const xr = bandpassSamples[i];
    const xi = hilbertSamples[i];
    envelopeV[i] = Math.hypot(xr, xi);

    // Multiply analytic signal x_+(t) by e^{-j 2 pi fc t} to recover complex envelope
    const ang = -2 * Math.PI * carrierHz * t;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const envI = xr * c - xi * s;
    const envQ = xr * s + xi * c;
    basebandI[i] = envI;
    basebandQ[i] = envQ;

    const rawPhase = Math.atan2(envQ, envI);
    if (i > 0) {
      let diff = rawPhase - prevAngle;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      unwrapOffset += diff;
    } else {
      unwrapOffset = rawPhase;
    }
    prevAngle = rawPhase;
    instPhaseRad[i] = unwrapOffset;
  }

  return { hilbertSamples, envelopeV, instPhaseRad, basebandI, basebandQ };
}

// ---------- Random Signals & Gaussian Tail Q(z) ----------

export function gaussianPdf(x: number, mean = 0, sigma = 1): number {
  const s = Math.max(1e-6, sigma);
  const z = (x - mean) / s;
  return (1 / (Math.sqrt(2 * Math.PI) * s)) * Math.exp(-0.5 * z * z);
}

/**
 * Standard normal Q-function Q(z) = P(Z > z) via Abramowitz & Stegun 7.1.26 erfc approximation.
 */
export function qFunction(z: number): number {
  if (z < 0) return 1 - qFunction(-z);
  const x = z / Math.SQRT2;
  const p = 0.3275911;
  const t = 1 / (1 + p * x);
  const poly =
    t * (0.254829592 +
      t * (-0.284496736 +
        t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erfc = poly * Math.exp(-x * x);
  return 0.5 * erfc;
}

export function generateWhiteAndFilteredNoise(
  sampleCount: number,
  sampleRateHz: number,
  sigmaV: number,
  bandwidthHz: number,
  seed: number,
): {
  timeAxisSec: Float32Array;
  whiteNoise: Float32Array;
  filteredNoise: Float32Array;
  freqHz: Float32Array;
  whiteMagV: Float32Array;
  filteredMagV: Float32Array;
  theoryOutSigmaV: number;
} {
  const whiteNoise = new Float32Array(sampleCount);
  fillGaussianNoise(whiteNoise, sigmaV, seed, 0);

  const filteredNoise = applyFrequencyDomainFilter(whiteNoise, sampleRateHz, (f) => {
    // 4th-order Butterworth lowpass magnitude-squared response
    const ratio = Math.abs(f) / Math.max(50, bandwidthHz);
    const mag = 1 / Math.sqrt(1 + Math.pow(ratio, 8));
    return { re: mag, im: 0 };
  });

  const timeAxisSec = new Float32Array(sampleCount);
  const dt = 1 / sampleRateHz;
  for (let i = 0; i < sampleCount; i++) timeAxisSec[i] = i * dt;

  const bins = sampleCount >> 1;
  const freqHz = new Float32Array(bins);
  const whiteMagV = new Float32Array(bins);
  const filteredMagV = new Float32Array(bins);
  const dbScratch = new Float32Array(bins);
  const workRe = new Float32Array(sampleCount);
  const workIm = new Float32Array(sampleCount);

  computeOneSidedSpectrum(whiteNoise, sampleRateHz, freqHz, whiteMagV, dbScratch, workRe, workIm);
  computeOneSidedSpectrum(filteredNoise, sampleRateHz, freqHz, filteredMagV, dbScratch, workRe, workIm);

  // Equivalent noise bandwidth of 4th-order Butterworth is ~1.026 * f_c; two-sided fraction = 2*ENBW / Fs
  const enbwHz = 1.026 * Math.min(sampleRateHz / 2, Math.max(50, bandwidthHz));
  const noiseFraction = Math.min(1, (2 * enbwHz) / sampleRateHz);
  const theoryOutSigmaV = sigmaV * Math.sqrt(noiseFraction);

  return {
    timeAxisSec,
    whiteNoise,
    filteredNoise,
    freqHz,
    whiteMagV,
    filteredMagV,
    theoryOutSigmaV,
  };
}
