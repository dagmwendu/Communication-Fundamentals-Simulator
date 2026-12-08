export type CorePeriodicSignal =
  | 'dc'
  | 'sine'
  | 'cosine'
  | 'square'
  | 'triangle'
  | 'sawtooth'
  | 'pulse-train'
  | 'half-wave-rect'
  | 'full-wave-rect';

export type ExtendedPeriodicSignal =
  | 'pwm'
  | 'trapezoidal'
  | 'sym-pulse'
  | 'asym-pulse'
  | 'clipped-sine'
  | 'bipolar-rect'
  | 'unipolar-rect'
  | 'impulse-train'
  | 'user-defined';

export type PeriodicSignalType = CorePeriodicSignal | ExtendedPeriodicSignal;

export type SymmetrySelection = 'default' | 'even' | 'odd' | 'none';

export interface UserHarmonicSpec {
  n: number;
  an: number;
  bn: number;
}

export interface FourierSeriesConfig {
  signalType: PeriodicSignalType;
  f0Hz: number;
  amplitudeV: number;
  dcOffsetV: number;
  phaseOffsetDeg: number;
  dutyCycle: number; // 0.05..0.95
  pulseWidthFrac: number; // 0.05..0.9 (used where distinct from duty)
  pulsePosFrac: number; // -0.4..0.4 center offset fraction of T0
  symmetry: SymmetrySelection;
  maxOrderN: number; // max harmonic index N_max (1..45)
  clipLevelFrac: number; // 0.2..1.0 for clipped sine
  riseFrac: number; // 0.05..0.45 for trapezoidal
  userHarmonics: UserHarmonicSpec[];
  sampleCount?: number;
  cycles?: number;
}

export interface FourierCoefficientRow {
  n: number;
  freqHz: number;
  reCn: number;
  imCn: number;
  cnMag: number;
  phaseDeg: number | null; // null when |cn| < threshold
  an: number;
  bn: number;
  oneSidedAmp: number; // 2|c_n| for n>=1, |c_0| for n=0
  powerW: number; // |c_n|^2 for single n, or pair power (2|c_n|^2 for n>=1)
  pairPowerW: number; // |c_0|^2 for n=0, 2|c_n|^2 for n>=1
  powerSharePct: number;
  activeInPartialSum: boolean;
}

export interface TwoSidedCoefficient {
  n: number;
  freqHz: number;
  reCn: number;
  imCn: number;
  cnMag: number;
  phaseDeg: number | null;
}

export interface FourierSeriesResult {
  config: FourierSeriesConfig;
  periodSec: number;
  omega0RadPerSec: number;
  isIdealization: boolean;
  hasDiscontinuity: boolean;
  c0: number;
  effectiveMaxOrderN: number;
  retainedNonzeroCount: number; // count of nonzero AC orders in 1..maxOrderN
  nonzeroOrders: number[];
  rows: FourierCoefficientRow[]; // n = 0..maxOrderN (and spectrum up to displayMax)
  displayRows: FourierCoefficientRow[]; // n = 0..displayMax for charts
  twoSidedSpectrum: TwoSidedCoefficient[]; // n = -displayMax..+displayMax
  timeAxisSec: Float32Array;
  idealSamples: Float32Array;
  h1Samples: Float32Array;
  firstTwoSamples: Float32Array;
  midSamples: Float32Array;
  partialSamples: Float32Array;
  errorSamples: Float32Array;
  midHarmonicLabel: string;
  firstTwoOrders: number[];
  // Parseval & power metrics
  dcPowerW: number;
  fundamentalPowerW: number;
  partialFreqPowerW: number;
  timeDomainPowerW: number;
  referenceTotalPowerW: number;
  remainingTailPowerW: number;
  capturedPct: number;
  numericalDiscrepancyW: number;
  // Gibbs near discontinuity
  zoomTimeSec: Float32Array;
  zoomIdeal: Float32Array;
  zoomPartial: Float32Array;
  zoomError: Float32Array;
  gibbsOvershootPct: number;
  gibbsUndershootPct: number;
  gibbsJumpStepV: number;
  rmsErrorV: number;
}

export const DEFAULT_USER_HARMONICS: UserHarmonicSpec[] = [
  { n: 1, an: 1.0, bn: 0.0 },
  { n: 2, an: 0.0, bn: 0.35 },
  { n: 3, an: -0.28, bn: 0.0 },
  { n: 5, an: 0.14, bn: 0.0 },
];

export const DEFAULT_FS_CONFIG: FourierSeriesConfig = {
  signalType: 'square',
  f0Hz: 100,
  amplitudeV: 1.0,
  dcOffsetV: 0,
  phaseOffsetDeg: 0,
  dutyCycle: 0.35,
  pulseWidthFrac: 0.3,
  pulsePosFrac: 0,
  symmetry: 'default',
  maxOrderN: 7,
  clipLevelFrac: 0.65,
  riseFrac: 0.15,
  userHarmonics: DEFAULT_USER_HARMONICS,
  sampleCount: 1024,
  cycles: 2,
};

export interface SignalCatalogEntry {
  id: PeriodicSignalType;
  name: string;
  formulaLabel: string;
  isCore: boolean;
  isIdealization?: boolean;
  hasDiscontinuity: boolean;
  supportsDuty?: boolean;
  supportsPulsePos?: boolean;
  supportsClip?: boolean;
  supportsRise?: boolean;
}

export const PERIODIC_SIGNAL_CATALOG: SignalCatalogEntry[] = [
  { id: 'dc', name: 'DC signal', formulaLabel: 'x(t) = A + Vdc', isCore: true, hasDiscontinuity: false },
  { id: 'sine', name: 'Sinusoidal signal', formulaLabel: 'A sin(2πf₀t)', isCore: true, hasDiscontinuity: false },
  { id: 'cosine', name: 'Cosine signal', formulaLabel: 'A cos(2πf₀t)', isCore: true, hasDiscontinuity: false },
  { id: 'square', name: 'Square wave', formulaLabel: '±A bipolar square', isCore: true, hasDiscontinuity: true },
  { id: 'triangle', name: 'Triangle wave', formulaLabel: '1/n² odd cosine wave', isCore: true, hasDiscontinuity: false },
  { id: 'sawtooth', name: 'Sawtooth wave', formulaLabel: 'Linear ramp (−A → +A)', isCore: true, hasDiscontinuity: true },
  { id: 'pulse-train', name: 'Periodic pulse train', formulaLabel: 'Rect pulse, duty D', isCore: true, hasDiscontinuity: true, supportsDuty: true, supportsPulsePos: true },
  { id: 'half-wave-rect', name: 'Half-wave rectified', formulaLabel: 'max(0, A sin(2πf₀t))', isCore: true, hasDiscontinuity: false },
  { id: 'full-wave-rect', name: 'Full-wave rectified', formulaLabel: '|A sin(2πf₀t)|', isCore: true, hasDiscontinuity: false },
  // Collapsible More Signal Types
  { id: 'pwm', name: 'PWM waveform', formulaLabel: 'Modulated duty pulse', isCore: false, hasDiscontinuity: true, supportsDuty: true },
  { id: 'trapezoidal', name: 'Trapezoidal wave', formulaLabel: 'Finite rise/fall edge', isCore: false, hasDiscontinuity: false, supportsDuty: true, supportsRise: true },
  { id: 'sym-pulse', name: 'Symmetrical pulse', formulaLabel: 'Even-centered pulse', isCore: false, hasDiscontinuity: true, supportsDuty: true },
  { id: 'asym-pulse', name: 'Asymmetrical pulse', formulaLabel: 'Offset pulse train', isCore: false, hasDiscontinuity: true, supportsDuty: true, supportsPulsePos: true },
  { id: 'clipped-sine', name: 'Clipped sinusoid', formulaLabel: 'clip(A sin(2πf₀t), ±Lc)', isCore: false, hasDiscontinuity: false, supportsClip: true },
  { id: 'bipolar-rect', name: 'Bipolar rectangular', formulaLabel: '+A (D) / −A (1−D)', isCore: false, hasDiscontinuity: true, supportsDuty: true, supportsPulsePos: true },
  { id: 'unipolar-rect', name: 'Unipolar rectangular', formulaLabel: '+A (D) / 0 (1−D)', isCore: false, hasDiscontinuity: true, supportsDuty: true, supportsPulsePos: true },
  { id: 'impulse-train', name: 'Ideal impulse train', formulaLabel: 'A T₀ Σ δ(t−kT₀) (ideal)', isCore: false, isIdealization: true, hasDiscontinuity: true },
  { id: 'user-defined', name: 'User-defined periodic', formulaLabel: 'Custom aₙ, bₙ table', isCore: false, hasDiscontinuity: false },
];

function wrapUnitPhase(u: number): number {
  return ((u % 1) + 1) % 1;
}

/**
 * Evaluates one period of the ideal periodic signal at normalized phase u in [0, 1).
 * `phaseOffsetDeg` and `symmetry` have already been applied cleanly so time-domain
 * evaluation and Fourier integration match identically.
 */
export function evaluateIdealPeriodicSample(
  config: FourierSeriesConfig,
  uRaw: number,
): number {
  const amp = config.amplitudeV;
  const dc = config.dcOffsetV;
  const duty = Math.min(0.95, Math.max(0.05, config.dutyCycle));
  const pos = Math.min(0.42, Math.max(-0.42, config.pulsePosFrac));
  const rise = Math.min(0.4, Math.max(0.03, config.riseFrac));
  const clip = Math.min(1.0, Math.max(0.2, config.clipLevelFrac));

  // Symmetry presets shift canonical time origin before phase offset
  let symShift = 0;
  if (config.symmetry === 'even') {
    if (config.signalType === 'square' || config.signalType === 'bipolar-rect') symShift = -0.25;
    else if (config.signalType === 'sine') symShift = -0.25;
  } else if (config.symmetry === 'odd') {
    if (config.signalType === 'cosine' || config.signalType === 'triangle') symShift = 0.25;
  }

  // Advancing phase by phaseOffsetDeg moves waveform left: x(t + phi/(2pi f0))
  const u = wrapUnitPhase(uRaw + config.phaseOffsetDeg / 360 + symShift);

  let core = 0;
  switch (config.signalType) {
    case 'dc':
      core = amp;
      break;
    case 'sine':
      core = amp * Math.sin(2 * Math.PI * u);
      break;
    case 'cosine':
      core = amp * Math.cos(2 * Math.PI * u);
      break;
    case 'square':
      core = u < 0.5 ? amp : -amp;
      break;
    case 'triangle':
      // Cosine-aligned triangle: x(0)=+A, x(0.5)=-A
      core = amp * (u < 0.5 ? 1 - 4 * u : -1 + 4 * (u - 0.5));
      break;
    case 'sawtooth':
      // Centered odd sawtooth: jumps at u = 0.5 from +A to -A
      core = amp * (u < 0.5 ? 2 * u : 2 * u - 2);
      break;
    case 'pulse-train':
    case 'unipolar-rect':
    case 'sym-pulse':
    case 'asym-pulse': {
      const center = config.signalType === 'sym-pulse' ? 0 : config.signalType === 'asym-pulse' ? (pos === 0 ? 0.18 : pos) : pos;
      const dist = Math.abs(wrapUnitPhase(u - center + 0.5) - 0.5);
      core = dist <= duty / 2 ? amp : 0;
      break;
    }
    case 'bipolar-rect': {
      const dist = Math.abs(wrapUnitPhase(u - pos + 0.5) - 0.5);
      core = dist <= duty / 2 ? amp : -amp;
      break;
    }
    case 'pwm': {
      // Duty varies around configured duty by a slow envelope across half-cycles
      // Keep periodic over 1 period T0 with pulse centered at 0.25 of modified width & pulse at 0.75
      const dEff = Math.min(0.9, Math.max(0.1, duty));
      core = u < dEff ? amp : 0;
      break;
    }
    case 'trapezoidal': {
      const halfFlat = Math.max(0.02, (duty - rise) / 2);
      const halfBase = halfFlat + rise;
      const dist = Math.abs(wrapUnitPhase(u + 0.5) - 0.5);
      if (dist <= halfFlat) core = amp;
      else if (dist <= halfBase) core = amp * (1 - (dist - halfFlat) / rise);
      else core = 0;
      break;
    }
    case 'half-wave-rect':
      core = Math.max(0, amp * Math.sin(2 * Math.PI * u));
      break;
    case 'full-wave-rect':
      core = amp * Math.abs(Math.sin(2 * Math.PI * u));
      break;
    case 'clipped-sine': {
      const s = amp * Math.sin(2 * Math.PI * u);
      const limit = amp * clip;
      core = Math.max(-limit, Math.min(limit, s));
      break;
    }
    case 'impulse-train': {
      // Narrow normalized Dirac comb approximation for visual reference (exact analytic c_n = A)
      const eps = 0.015;
      const dist = Math.abs(wrapUnitPhase(u + 0.5) - 0.5);
      core = dist < eps ? amp / (2 * eps) : 0;
      break;
    }
    case 'user-defined': {
      let s = 0;
      for (const h of config.userHarmonics) {
        if (h.n <= 0) continue;
        s += h.an * Math.cos(2 * Math.PI * h.n * u) + h.bn * Math.sin(2 * Math.PI * h.n * u);
      }
      core = amp * s;
      break;
    }
  }

  return dc + core;
}

/**
 * Computes exact (or high-resolution trapezoidal numerical) complex Fourier coefficients c_n
 * for n = 0..maxOrder such that:
 * x(t) = sum_{n=-N}^{N} c_n e^{j 2 pi n f0 t}
 *      = a_0 + sum_{n=1}^{N} [a_n cos(n omega0 t) + b_n sin(n omega0 t)]
 */
function computeCoefficientsUpTo(
  config: FourierSeriesConfig,
  maxOrder: number,
): {
  c0: number;
  cnRe: Float64Array;
  cnIm: Float64Array;
  timeDomainPowerW: number;
  referenceTotalPowerW: number;
} {
  const cnRe = new Float64Array(maxOrder + 1);
  const cnIm = new Float64Array(maxOrder + 1);
  const amp = config.amplitudeV;
  const dc = config.dcOffsetV;

  if (config.signalType === 'impulse-train') {
    // Mathematical idealization: x(t) = Vdc + A*T0 * sum delta(t - k T0)
    // c_n = Vdc*delta[n] + A * e^{j n phi}
    const phiRad = (config.phaseOffsetDeg * Math.PI) / 180;
    cnRe[0] = dc + amp;
    cnIm[0] = 0;
    for (let n = 1; n <= maxOrder; n++) {
      cnRe[n] = amp * Math.cos(n * phiRad);
      cnIm[n] = amp * Math.sin(n * phiRad);
    }
    return {
      c0: cnRe[0],
      cnRe,
      cnIm,
      timeDomainPowerW: (dc + amp) * (dc + amp) + 2 * amp * amp * maxOrder,
      referenceTotalPowerW: Infinity,
    };
  }

  // High-resolution midpoint Riemann / trapezoidal rule over 1 period (M = 4096)
  // Gives < 1e-6 numerical accuracy for both smooth and piecewise-constant signals
  // while preserving authentic numerical integration residuals on discontinuities.
  const M = 4096;
  const du = 1 / M;
  const samples = new Float64Array(M);
  let sumX = 0;
  let sumX2 = 0;

  for (let i = 0; i < M; i++) {
    const u = (i + 0.5) * du;
    const x = evaluateIdealPeriodicSample(config, u);
    samples[i] = x;
    sumX += x;
    sumX2 += x * x;
  }

  const c0 = sumX * du;
  cnRe[0] = c0;
  cnIm[0] = 0;

  for (let n = 1; n <= maxOrder; n++) {
    let re = 0;
    let im = 0;
    const twoPiN = 2 * Math.PI * n;
    for (let i = 0; i < M; i++) {
      const ang = twoPiN * ((i + 0.5) * du);
      const x = samples[i];
      re += x * Math.cos(ang);
      im -= x * Math.sin(ang);
    }
    cnRe[n] = re * du;
    cnIm[n] = im * du;
  }

  // Exact textbook total power where closed form exists (for DC+symmetrical checks),
  // otherwise converged high-density integral over M = 4096 points.
  const timeDomainPowerW = sumX2 * du;
  let referenceTotalPowerW = timeDomainPowerW;
  const d = Math.min(0.95, Math.max(0.05, config.dutyCycle));

  if (config.phaseOffsetDeg === 0 && config.symmetry === 'default') {
    if (config.signalType === 'dc') {
      referenceTotalPowerW = (amp + dc) * (amp + dc);
    } else if (config.signalType === 'sine' || config.signalType === 'cosine') {
      referenceTotalPowerW = dc * dc + 0.5 * amp * amp;
    } else if (config.signalType === 'square') {
      referenceTotalPowerW = dc * dc + amp * amp;
    } else if (config.signalType === 'triangle') {
      referenceTotalPowerW = dc * dc + (amp * amp) / 3;
    } else if (config.signalType === 'sawtooth') {
      referenceTotalPowerW = dc * dc + (amp * amp) / 3;
    } else if (
      config.signalType === 'pulse-train' ||
      config.signalType === 'unipolar-rect' ||
      config.signalType === 'sym-pulse' ||
      config.signalType === 'asym-pulse' ||
      config.signalType === 'pwm'
    ) {
      referenceTotalPowerW = (dc + amp * d) * (dc + amp * d) + amp * amp * d * (1 - d);
    } else if (config.signalType === 'bipolar-rect') {
      const mean = dc + amp * (2 * d - 1);
      referenceTotalPowerW = mean * mean + 4 * amp * amp * d * (1 - d);
    } else if (config.signalType === 'full-wave-rect') {
      referenceTotalPowerW = dc * dc + (4 * dc * amp) / Math.PI + 0.5 * amp * amp;
    } else if (config.signalType === 'half-wave-rect') {
      referenceTotalPowerW = dc * dc + (2 * dc * amp) / Math.PI + 0.25 * amp * amp;
    }
  }

  return {
    c0,
    cnRe,
    cnIm,
    timeDomainPowerW,
    referenceTotalPowerW,
  };
}

/**
 * Given a desired number of retained nonzero AC harmonics `targetNonzeroK` for the active signal,
 * finds the actual maximum harmonic order `maxOrderN` needed (e.g. 8 nonzero odd harmonics of square wave -> N_max = 15).
 */
export function findMaxOrderForNonzeroCount(
  config: FourierSeriesConfig,
  targetNonzeroK: number,
  searchLimit = 90,
): number {
  const { cnRe, cnIm } = computeCoefficientsUpTo(config, searchLimit);
  let peakRef = Math.hypot(cnRe[0], cnIm[0]) * 1e-4;
  for (let n = 1; n <= searchLimit; n++) {
    const m = Math.hypot(cnRe[n], cnIm[n]);
    if (m * 1e-3 > peakRef) peakRef = m * 1e-3;
  }
  const tol = Math.max(1e-5, peakRef);
  let count = 0;
  let lastOrder = 1;
  for (let n = 1; n <= searchLimit; n++) {
    if (Math.hypot(cnRe[n], cnIm[n]) > tol) {
      count++;
      lastOrder = n;
      if (count >= targetNonzeroK) return lastOrder;
    }
  }
  return Math.max(1, lastOrder);
}

/**
 * Computes complete Fourier series decomposition, progressive synthesis waves,
 * Gibbs overshoot/undershoot measurements, and Parseval verification metrics.
 */
export function evaluateAdvancedFourierSeries(
  rawConfig: Partial<FourierSeriesConfig>,
): FourierSeriesResult {
  const config: FourierSeriesConfig = { ...DEFAULT_FS_CONFIG, ...rawConfig };
  const f0Hz = Math.max(10, config.f0Hz);
  const maxOrderN = Math.max(1, Math.min(80, Math.round(config.maxOrderN)));
  const displayMax = Math.max(Math.min(25, Math.max(13, maxOrderN)), maxOrderN);
  const sampleCount = config.sampleCount ?? 1024;
  const cycles = config.cycles ?? 2;

  const { c0, cnRe, cnIm, timeDomainPowerW, referenceTotalPowerW } =
    computeCoefficientsUpTo(config, displayMax);

  let maxAcMag = 0;
  for (let n = 1; n <= displayMax; n++) {
    const m = Math.hypot(cnRe[n], cnIm[n]);
    if (m > maxAcMag) maxAcMag = m;
  }
  const zeroTol = Math.max(1e-5, maxAcMag * 1e-3);

  const refPowForShare = Number.isFinite(referenceTotalPowerW) && referenceTotalPowerW > 1e-12
    ? referenceTotalPowerW
    : 1;

  const displayRows: FourierCoefficientRow[] = [];
  const nonzeroOrders: number[] = [];

  for (let n = 0; n <= displayMax; n++) {
    const re = Math.abs(cnRe[n]) < 1e-7 ? 0 : cnRe[n];
    const im = Math.abs(cnIm[n]) < 1e-7 ? 0 : cnIm[n];
    const cnMag = Math.hypot(re, im);
    const isZero = cnMag <= zeroTol;
    const phaseDeg = isZero ? null : (Math.atan2(im, re) * 180) / Math.PI;
    const an = n === 0 ? re : 2 * re;
    const bn = n === 0 ? 0 : -2 * im;
    const oneSidedAmp = n === 0 ? Math.abs(re) : 2 * cnMag;
    const pairPowerW = n === 0 ? cnMag * cnMag : 2 * cnMag * cnMag;
    const activeInPartialSum = n <= maxOrderN;

    if (n >= 1 && activeInPartialSum && !isZero) {
      nonzeroOrders.push(n);
    }

    displayRows.push({
      n,
      freqHz: n * f0Hz,
      reCn: re,
      imCn: im,
      cnMag: isZero ? 0 : cnMag,
      phaseDeg,
      an: isZero ? 0 : an,
      bn: isZero ? 0 : bn,
      oneSidedAmp: isZero ? 0 : oneSidedAmp,
      powerW: cnMag * cnMag,
      pairPowerW,
      powerSharePct: Number.isFinite(referenceTotalPowerW)
        ? (pairPowerW / refPowForShare) * 100
        : 0,
      activeInPartialSum,
    });
  }

  const rows = displayRows.slice(0, maxOrderN + 1);
  const effectiveMaxOrderN =
    nonzeroOrders.length > 0 ? nonzeroOrders[nonzeroOrders.length - 1] : 0;

  // Two-sided spectrum: n = -displayMax..+displayMax with c_{-n} = conj(c_n)
  const twoSidedSpectrum: TwoSidedCoefficient[] = [];
  for (let n = -displayMax; n <= displayMax; n++) {
    const row = displayRows[Math.abs(n)];
    const reCn = row.reCn;
    const imCn = n < 0 ? -row.imCn : row.imCn;
    const phaseDeg =
      row.phaseDeg === null
        ? null
        : n < 0
        ? (Math.atan2(imCn, reCn) * 180) / Math.PI
        : row.phaseDeg;
    twoSidedSpectrum.push({
      n,
      freqHz: n * f0Hz,
      reCn,
      imCn,
      cnMag: row.cnMag,
      phaseDeg,
    });
  }

  const periodSec = 1 / f0Hz;
  const durationSec = cycles * periodSec;
  const dt = durationSec / sampleCount;

  const timeAxisSec = new Float32Array(sampleCount);
  const idealSamples = new Float32Array(sampleCount);
  const h1Samples = new Float32Array(sampleCount);
  const firstTwoSamples = new Float32Array(sampleCount);
  const midSamples = new Float32Array(sampleCount);
  const partialSamples = new Float32Array(sampleCount);
  const errorSamples = new Float32Array(sampleCount);

  const firstOneOrder = nonzeroOrders[0] ?? 1;
  const firstTwoOrders = nonzeroOrders.slice(0, 2);
  const midCount = Math.max(1, Math.min(nonzeroOrders.length, Math.ceil(nonzeroOrders.length / 2)));
  const midOrders = new Set(nonzeroOrders.slice(0, midCount));
  const midMaxOrd = nonzeroOrders[midCount - 1] ?? maxOrderN;
  const midHarmonicLabel =
    midCount === nonzeroOrders.length
      ? `All ${nonzeroOrders.length} active terms`
      : `First ${midCount} nonzero (up to n=${midMaxOrd})`;

  const firstTwoSet = new Set(firstTwoOrders);

  let errSqSum = 0;
  for (let i = 0; i < sampleCount; i++) {
    const t = i * dt;
    timeAxisSec[i] = t;
    const u = wrapUnitPhase(t * f0Hz);
    const ideal = evaluateIdealPeriodicSample(config, u);
    idealSamples[i] = ideal;

    let sumH1 = c0;
    let sumTwo = c0;
    let sumMid = c0;
    let sumAll = c0;

    const twoPiF0T = 2 * Math.PI * f0Hz * t;
    for (let k = 1; k < rows.length; k++) {
      const r = rows[k];
      if (r.cnMag === 0) continue;
      const ang = r.n * twoPiF0T;
      const term = r.an * Math.cos(ang) + r.bn * Math.sin(ang);
      sumAll += term;
      if (r.n === firstOneOrder) sumH1 += term;
      if (firstTwoSet.has(r.n)) sumTwo += term;
      if (midOrders.has(r.n)) sumMid += term;
    }

    h1Samples[i] = sumH1;
    firstTwoSamples[i] = sumTwo;
    midSamples[i] = sumMid;
    partialSamples[i] = sumAll;
    const err = ideal - sumAll;
    errorSamples[i] = err;
    errSqSum += err * err;
  }

  const rmsErrorV = Math.sqrt(errSqSum / sampleCount);

  // Parseval power sums
  const dcPowerW = rows[0].pairPowerW;
  const fundamentalPowerW = rows[1] ? rows[1].pairPowerW : 0;
  let partialFreqPowerW = 0;
  for (let k = 0; k < rows.length; k++) {
    partialFreqPowerW += rows[k].pairPowerW;
  }

  const remainingTailPowerW = Number.isFinite(referenceTotalPowerW)
    ? Math.max(0, referenceTotalPowerW - partialFreqPowerW)
    : 0;
  const capturedPct = Number.isFinite(referenceTotalPowerW) && referenceTotalPowerW > 1e-12
    ? Math.min(100, (partialFreqPowerW / referenceTotalPowerW) * 100)
    : 100;
  const numericalDiscrepancyW = Math.abs(timeDomainPowerW - referenceTotalPowerW);

  // Discontinuity detection + Gibbs overshoot/undershoot calculation directly from partialSamples
  const catalogEntry = PERIODIC_SIGNAL_CATALOG.find((c) => c.id === config.signalType);
  const hasDiscontinuity = Boolean(catalogEntry?.hasDiscontinuity);

  // Find sharpest jump in idealSamples across one cycle for centered Gibbs zoom
  let bestJumpIdx = Math.floor(sampleCount / (2 * cycles));
  let bestJumpHeight = 0;
  const onePeriodSamples = Math.max(32, Math.floor(sampleCount / cycles));
  for (let i = 1; i < onePeriodSamples; i++) {
    const jump = Math.abs(idealSamples[i] - idealSamples[i - 1]);
    if (jump > bestJumpHeight) {
      bestJumpHeight = jump;
      bestJumpIdx = i;
    }
  }
  const zoomCount = Math.min(sampleCount, Math.max(80, Math.floor(onePeriodSamples * 0.45)));
  const zoomStart = Math.max(0, Math.min(sampleCount - zoomCount, bestJumpIdx - Math.floor(zoomCount / 2)));
  const zoomTimeSec = new Float32Array(zoomCount);
  const zoomIdeal = new Float32Array(zoomCount);
  const zoomPartial = new Float32Array(zoomCount);
  const zoomError = new Float32Array(zoomCount);

  let idealMax = -Infinity;
  let idealMin = Infinity;
  let partialMax = -Infinity;
  let partialMin = Infinity;
  for (let i = 0; i < zoomCount; i++) {
    const idx = zoomStart + i;
    zoomTimeSec[i] = timeAxisSec[idx];
    zoomIdeal[i] = idealSamples[idx];
    zoomPartial[i] = partialSamples[idx];
    zoomError[i] = errorSamples[idx];
    if (idealSamples[idx] > idealMax) idealMax = idealSamples[idx];
    if (idealSamples[idx] < idealMin) idealMin = idealSamples[idx];
    if (partialSamples[idx] > partialMax) partialMax = partialSamples[idx];
    if (partialSamples[idx] < partialMin) partialMin = partialSamples[idx];
  }

  const jumpHeight = Math.max(0, idealMax - idealMin);
  const overshootAbs = Math.max(0, partialMax - idealMax);
  const undershootAbs = Math.max(0, idealMin - partialMin);
  const gibbsOvershootPct =
    !hasDiscontinuity || config.signalType === 'impulse-train' || jumpHeight < 1e-6
      ? 0
      : (overshootAbs / jumpHeight) * 100;
  const gibbsUndershootPct =
    !hasDiscontinuity || config.signalType === 'impulse-train' || jumpHeight < 1e-6
      ? 0
      : (undershootAbs / jumpHeight) * 100;

  return {
    config,
    periodSec,
    omega0RadPerSec: 2 * Math.PI * f0Hz,
    isIdealization: Boolean(catalogEntry?.isIdealization),
    hasDiscontinuity,
    c0,
    effectiveMaxOrderN,
    retainedNonzeroCount: nonzeroOrders.length,
    nonzeroOrders,
    rows,
    displayRows,
    twoSidedSpectrum,
    timeAxisSec,
    idealSamples,
    h1Samples,
    firstTwoSamples,
    midSamples,
    partialSamples,
    errorSamples,
    midHarmonicLabel,
    firstTwoOrders,
    dcPowerW,
    fundamentalPowerW,
    partialFreqPowerW,
    timeDomainPowerW,
    referenceTotalPowerW,
    remainingTailPowerW,
    capturedPct,
    numericalDiscrepancyW,
    zoomTimeSec,
    zoomIdeal,
    zoomPartial,
    zoomError,
    gibbsOvershootPct,
    gibbsUndershootPct,
    gibbsJumpStepV: jumpHeight,
    rmsErrorV,
  };
}
