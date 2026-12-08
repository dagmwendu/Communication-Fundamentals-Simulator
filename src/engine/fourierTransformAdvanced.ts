import { fftRadix2 } from './dsp';
import { sincNormalized, type BandwidthDefinition } from './fundamentals';

export type CoreTransformSignal =
  | 'impulse'
  | 'dc'
  | 'cosine'
  | 'sine'
  | 'complex-exp'
  | 'rect'
  | 'triangle'
  | 'gaussian'
  | 'exponential'
  | 'sinc'
  | 'damped-sine'
  | 'shifted-rect';

export type ExtendedTransformSignal =
  | 'unit-step'
  | 'ramp'
  | 'signum'
  | 'double-pulse'
  | 'multi-pulse'
  | 'windowed-sine'
  | 'chirp'
  | 'raised-cosine'
  | 'gabor'
  | 'sum-signals';

export type TransformSignalType = CoreTransformSignal | ExtendedTransformSignal;

export type SpectrumMagDisplay = 'linear' | 'normalized' | 'dB' | 'real' | 'imag';
export type PhaseUnit = 'deg' | 'rad';
export type PhaseMode = 'wrapped' | 'unwrapped';
export type SpectrumSideMode = 'two-sided' | 'one-sided';
export type FftWindowKind = 'rect' | 'hann' | 'hamming' | 'blackman';

export interface TransformSignalConfig {
  signalType: TransformSignalType;
  amplitude: number;
  tauMs: number;
  t0Ms: number;
  polarity: 1 | -1;
  symmetry: number; // 0.1..0.9 for triangle
  causalMode: 'causal' | 'anticausal';
  dampingAlpha: number; // 1/s (e.g. 200..2500)
  carrierHz: number;
  phaseDeg: number;
  chirpF0Hz: number;
  chirpF1Hz: number;
  rolloffBeta: number; // 0..1 raised cosine
  pulseSpacingMs: number;
  pulseCount: number; // 2..5
  scaleA: number; // time-scale a
  modulateEnable: boolean;
  modulateCarrierHz: number;
  maxFreqHz: number;
  timeSpanMs: number;
}

export const DEFAULT_FT_CONFIG: TransformSignalConfig = {
  signalType: 'rect',
  amplitude: 1.0,
  tauMs: 2.0,
  t0Ms: 0.0,
  polarity: 1,
  symmetry: 0.5,
  causalMode: 'causal',
  dampingAlpha: 600,
  carrierHz: 900,
  phaseDeg: 0,
  chirpF0Hz: 250,
  chirpF1Hz: 1800,
  rolloffBeta: 0.5,
  pulseSpacingMs: 3.5,
  pulseCount: 3,
  scaleA: 1.0,
  modulateEnable: false,
  modulateCarrierHz: 1400,
  maxFreqHz: 3000,
  timeSpanMs: 16,
};

export interface TransformSignalCatalogEntry {
  id: TransformSignalType;
  name: string;
  timeExpr: string;
  freqExpr: string;
  isCore: boolean;
  isDistributional: boolean;
  distributionNote?: string;
}

export const TRANSFORM_SIGNAL_CATALOG: TransformSignalCatalogEntry[] = [
  { id: 'impulse', name: 'Unit impulse', timeExpr: 'A δ(t−t₀)', freqExpr: 'A e^(−j2πft₀)', isCore: true, isDistributional: true, distributionNote: 'Tempered distribution: plotted via narrow finite-width kernel in time; exact flat magnitude spectrum.' },
  { id: 'dc', name: 'Constant / DC', timeExpr: 'A', freqExpr: 'A δ(f)', isCore: true, isDistributional: true, distributionNote: 'Not L¹ integrable: FT is a Dirac delta Aδ(f) in the sense of distributions (finite-window numerical FFT produces sinc leakage).' },
  { id: 'cosine', name: 'Cosine', timeExpr: 'A cos(2πf₀t+φ)', freqExpr: '(A/2)[e^(jφ)δ(f−f₀)+e^(−jφ)δ(f+f₀)]', isCore: true, isDistributional: true, distributionNote: 'Infinite-energy power signal: analytical FT consists of two Dirac impulses at ±f₀.' },
  { id: 'sine', name: 'Sine', timeExpr: 'A sin(2πf₀t+φ)', freqExpr: '(A/2j)[e^(jφ)δ(f−f₀)−e^(−jφ)δ(f+f₀)]', isCore: true, isDistributional: true, distributionNote: 'Infinite-energy power signal: analytical FT has odd-conjugate Dirac impulses at ±f₀.' },
  { id: 'complex-exp', name: 'Complex exponential', timeExpr: 'A e^(j(2πf₀t+φ))', freqExpr: 'A e^(jφ) δ(f−f₀)', isCore: true, isDistributional: true, distributionNote: 'One-sided analytic distribution: energy lies solely at +f₀ (no negative-frequency image).' },
  { id: 'rect', name: 'Rectangular pulse', timeExpr: 'A rect((t−t₀)/τ)', freqExpr: 'Aτ sinc(fτ) e^(−j2πft₀)', isCore: true, isDistributional: false },
  { id: 'triangle', name: 'Triangular pulse', timeExpr: 'A Λ(t/τ)', freqExpr: 'Aτ sinc²(fτ)', isCore: true, isDistributional: false },
  { id: 'gaussian', name: 'Gaussian pulse', timeExpr: 'A e^(−π(t/τ)²)', freqExpr: 'Aτ e^(−π(fτ)²)', isCore: true, isDistributional: false },
  { id: 'exponential', name: 'Decaying exponential', timeExpr: 'A e^(−t/τ) u(t)', freqExpr: 'A / (1/τ + j2πf)', isCore: true, isDistributional: false },
  { id: 'sinc', name: 'Sinc signal', timeExpr: 'A sinc(t/τ)', freqExpr: 'Aτ rect(fτ)', isCore: true, isDistributional: false },
  { id: 'damped-sine', name: 'Damped sinusoid', timeExpr: 'A e^(−αt)sin(2πf_c t)u(t)', freqExpr: 'Damped Lorentzian ±f_c', isCore: true, isDistributional: false },
  { id: 'shifted-rect', name: 'Shifted rect pulse', timeExpr: 'A rect((t−t₀)/τ)', freqExpr: 'Aτ sinc(fτ) e^(−j2πft₀)', isCore: true, isDistributional: false },
  // More signal types
  { id: 'unit-step', name: 'Unit step', timeExpr: 'A u(t−t₀)', freqExpr: 'A[½δ(f) + 1/(j2πf)]', isCore: false, isDistributional: true, distributionNote: 'Contains DC singularity ½δ(f) plus principal-value 1/(j2πf) tail.' },
  { id: 'ramp', name: 'Windowed ramp', timeExpr: 'A (t/τ) rect(t/τ−½)', freqExpr: 'Finite-duration numeric FT', isCore: false, isDistributional: false, distributionNote: 'An unbounded ramp t·u(t) diverges; displayed here over [0, τ] so its FT exists classically.' },
  { id: 'signum', name: 'Signum function', timeExpr: 'A sgn(t)', freqExpr: 'A / (jπf)', isCore: false, isDistributional: true, distributionNote: 'Distributional FT: pure imaginary odd spectrum 1/(jπf) with a pole at f = 0.' },
  { id: 'double-pulse', name: 'Double pulse', timeExpr: 'p(t+Δ/2)+p(t−Δ/2)', freqExpr: '2Aτ sinc(fτ)cos(πfΔ)', isCore: false, isDistributional: false },
  { id: 'multi-pulse', name: 'Multi-pulse burst', timeExpr: 'Σₖ₌₁ᴹ rect((t−kΔ)/τ)', freqExpr: 'Finite pulse train burst', isCore: false, isDistributional: false },
  { id: 'windowed-sine', name: 'Windowed sinusoid', timeExpr: 'A rect(t/τ) cos(2πf_c t)', freqExpr: '½Aτ[sinc((f−f_c)τ)+sinc((f+f_c)τ)]', isCore: false, isDistributional: false },
  { id: 'chirp', name: 'Linear chirp', timeExpr: 'A rect(t/τ) cos(2π(f₀t+½kt²))', freqExpr: 'Broadband swept envelope', isCore: false, isDistributional: false },
  { id: 'raised-cosine', name: 'Raised-cosine pulse', timeExpr: '½(1+cos(πt/τ)) or RC', freqExpr: 'Low-sidelobe roll-off β', isCore: false, isDistributional: false },
  { id: 'gabor', name: 'Gaussian-mod sine', timeExpr: 'A e^(−π(t/τ)²)cos(2πf_c t)', freqExpr: 'Dual Gaussian ±f_c', isCore: false, isDistributional: false },
  { id: 'sum-signals', name: 'Sum of signals', timeExpr: 'rect(t/τ) + ½ tri(t/τ)', freqExpr: 'Linear superposition', isCore: false, isDistributional: false },
];

export interface BandwidthReport {
  definition: BandwidthDefinition;
  isBandpass: boolean;
  centerHz: number;
  oneSidedBHz: number; // B on [0, B] or half-width around fc
  twoSidedFullHz: number; // 2B on [-B, B] or [fc-B, fc+B]
  firstNullHz: number | null; // 1/tau_eff where defined
  nullToNullMainLobeHz: number | null; // 2/tau_eff across main lobe
  bw3dBOneSidedHz: number;
  bw90OneSidedHz: number;
  bw99OneSidedHz: number;
  bracketHz: [number, number];
  conventionNote: string;
}

export interface TransformEvaluationResult {
  config: TransformSignalConfig;
  meta: TransformSignalCatalogEntry;
  timeAxisSec: Float32Array;
  timeReal: Float32Array;
  timeImag: Float32Array;
  freqHz: Float32Array;
  reSpectrum: Float32Array;
  imSpectrum: Float32Array;
  magSpectrum: Float32Array;
  magNormalized: Float32Array;
  magDb: Float32Array;
  phaseWrappedDeg: number[]; // NaN where |X(f)| is at/near spectral null
  phaseUnwrappedDeg: number[]; // NaN across nulls
  phaseWrappedRad: number[];
  phaseUnwrappedRad: number[];
  peakFreqHz: number;
  peakMag: number;
  nullMarkersHz: number[];
  timeEnergyJ: number;
  freqEnergyJ: number;
  effectiveTauSec: number;
  bandwidth: BandwidthReport;
}

function evalComplexAtTime(cfg: TransformSignalConfig, t: number): { re: number; im: number } {
  const amp = cfg.amplitude * cfg.polarity;
  const tau = Math.max(1e-4, cfg.tauMs * 1e-3);
  const t0 = cfg.t0Ms * 1e-3;
  const a = Math.max(0.25, cfg.scaleA);
  const u = a * (t - t0);
  const phiRad = (cfg.phaseDeg * Math.PI) / 180;
  const fc = cfg.carrierHz;

  let re = 0;
  let im = 0;

  switch (cfg.signalType) {
    case 'impulse': {
      const w = Math.max(6e-5, tau * 0.04);
      re = Math.abs(u) <= w ? amp / (2 * w) : 0;
      break;
    }
    case 'dc':
      re = amp;
      break;
    case 'cosine':
      re = amp * Math.cos(2 * Math.PI * fc * u + phiRad);
      break;
    case 'sine':
      re = amp * Math.sin(2 * Math.PI * fc * u + phiRad);
      break;
    case 'complex-exp':
      re = amp * Math.cos(2 * Math.PI * fc * u + phiRad);
      im = amp * Math.sin(2 * Math.PI * fc * u + phiRad);
      break;
    case 'rect':
    case 'shifted-rect':
      re = Math.abs(u) <= tau / 2 ? amp : 0;
      break;
    case 'triangle': {
      const sym = Math.min(0.9, Math.max(0.1, cfg.symmetry));
      if (Math.abs(sym - 0.5) < 0.02) {
        re = Math.abs(u) <= tau ? amp * (1 - Math.abs(u) / tau) : 0;
      } else {
        const leftW = 2 * sym * tau;
        const rightW = 2 * (1 - sym) * tau;
        if (u >= -leftW && u <= 0) re = amp * (1 + u / leftW);
        else if (u > 0 && u <= rightW) re = amp * (1 - u / rightW);
      }
      break;
    }
    case 'gaussian':
      re = amp * Math.exp(-Math.PI * (u / tau) * (u / tau));
      break;
    case 'exponential':
      if (cfg.causalMode === 'anticausal') re = u <= 0 ? amp * Math.exp(u / tau) : 0;
      else re = u >= 0 ? amp * Math.exp(-u / tau) : 0;
      break;
    case 'sinc':
      re = amp * sincNormalized(u / tau);
      break;
    case 'damped-sine':
      re = u >= 0 ? amp * Math.exp(-cfg.dampingAlpha * u) * Math.sin(2 * Math.PI * fc * u + phiRad) : 0;
      break;
    case 'unit-step':
      re = u >= 0 ? amp : 0;
      break;
    case 'ramp':
      re = u >= 0 && u <= tau ? amp * (u / tau) : 0;
      break;
    case 'signum':
      re = u > 0 ? amp : u < 0 ? -amp : 0;
      break;
    case 'double-pulse': {
      const sep = cfg.pulseSpacingMs * 1e-3;
      re = Math.abs(u - sep / 2) <= tau / 2 || Math.abs(u + sep / 2) <= tau / 2 ? amp : 0;
      break;
    }
    case 'multi-pulse': {
      const count = Math.max(2, Math.min(5, Math.round(cfg.pulseCount)));
      const sep = Math.max(tau * 1.25, cfg.pulseSpacingMs * 1e-3);
      const start = -((count - 1) * sep) / 2;
      for (let k = 0; k < count; k++) {
        if (Math.abs(u - (start + k * sep)) <= tau / 2) {
          re = amp;
          break;
        }
      }
      break;
    }
    case 'windowed-sine':
      re = Math.abs(u) <= tau / 2 ? amp * Math.cos(2 * Math.PI * fc * u + phiRad) : 0;
      break;
    case 'chirp': {
      if (Math.abs(u) <= tau / 2) {
        const tLoc = u + tau / 2;
        const slope = (cfg.chirpF1Hz - cfg.chirpF0Hz) / tau;
        const ph = 2 * Math.PI * (cfg.chirpF0Hz * tLoc + 0.5 * slope * tLoc * tLoc) + phiRad;
        re = amp * Math.cos(ph);
      }
      break;
    }
    case 'raised-cosine': {
      const w = tau * (1 + cfg.rolloffBeta * 0.5);
      if (Math.abs(u) <= w) {
        re = 0.5 * amp * (1 + Math.cos((Math.PI * u) / w));
      }
      break;
    }
    case 'gabor':
      re = amp * Math.exp(-Math.PI * (u / tau) * (u / tau)) * Math.cos(2 * Math.PI * fc * u + phiRad);
      break;
    case 'sum-signals': {
      const p1 = Math.abs(u) <= tau / 2 ? amp : 0;
      const p2 = Math.abs(u) <= tau ? 0.5 * amp * (1 - Math.abs(u) / tau) : 0;
      re = p1 + p2;
      break;
    }
  }

  if (cfg.modulateEnable) {
    const mod = Math.cos(2 * Math.PI * cfg.modulateCarrierHz * t);
    re *= mod;
    im *= mod;
  }

  return { re, im };
}

/**
 * Evaluates closed-form X(f) where exact formula applies, or high-density quadrature Fourier integral
 * on finite-duration pulses so arbitrary asymmetry, chirps, bursts, and composite signals are accurate.
 */
function evalAnalyticOrNumericSpectrum(
  cfg: TransformSignalConfig,
  freqs: Float32Array,
): { re: Float32Array; im: Float32Array; kernelWidthHz: number } {
  const N = freqs.length;
  const reOut = new Float32Array(N);
  const imOut = new Float32Array(N);

  const amp = cfg.amplitude * cfg.polarity;
  const tau = Math.max(1e-4, cfg.tauMs * 1e-3);
  const t0 = cfg.t0Ms * 1e-3;
  const a = Math.max(0.25, cfg.scaleA);
  const phiRad = (cfg.phaseDeg * Math.PI) / 180;
  const fc = cfg.carrierHz;
  const dfVis = (freqs[N - 1] - freqs[0]) / Math.max(1, N - 1);
  const kernelSigma = Math.max(25, dfVis * 1.4);

  const deltaApprox = (fDist: number) => Math.exp(-0.5 * (fDist / kernelSigma) * (fDist / kernelSigma));

  const evalUnmodulatedUnshifted = (f: number): { re: number; im: number } => {
    const fs = f / a;
    const scaleFactor = 1 / a;
    switch (cfg.signalType) {
      case 'impulse':
        return { re: amp * scaleFactor, im: 0 };
      case 'dc':
        return { re: amp * scaleFactor * deltaApprox(fs), im: 0 };
      case 'cosine': {
        const dp = deltaApprox(fs - fc);
        const dm = deltaApprox(fs + fc);
        return {
          re: 0.5 * amp * scaleFactor * (dp * Math.cos(phiRad) + dm * Math.cos(-phiRad)),
          im: 0.5 * amp * scaleFactor * (dp * Math.sin(phiRad) + dm * Math.sin(-phiRad)),
        };
      }
      case 'sine': {
        const dp = deltaApprox(fs - fc);
        const dm = deltaApprox(fs + fc);
        // (1/2j)(e^{jphi} dp - e^{-jphi} dm) = 0.5*(sin(phi)*dp + sin(phi)*dm) + j * 0.5*(-cos(phi)*dp + cos(phi)*dm)
        return {
          re: 0.5 * amp * scaleFactor * Math.sin(phiRad) * (dp + dm),
          im: 0.5 * amp * scaleFactor * Math.cos(phiRad) * (dm - dp),
        };
      }
      case 'complex-exp': {
        const dp = deltaApprox(fs - fc);
        return {
          re: amp * scaleFactor * dp * Math.cos(phiRad),
          im: amp * scaleFactor * dp * Math.sin(phiRad),
        };
      }
      case 'rect':
      case 'shifted-rect':
        return { re: amp * scaleFactor * tau * sincNormalized(fs * tau), im: 0 };
      case 'triangle':
        if (Math.abs(cfg.symmetry - 0.5) < 0.02) {
          const s = sincNormalized(fs * tau);
          return { re: amp * scaleFactor * tau * s * s, im: 0 };
        }
        return { re: NaN, im: NaN };
      case 'gaussian':
        return { re: amp * scaleFactor * tau * Math.exp(-Math.PI * (fs * tau) * (fs * tau)), im: 0 };
      case 'exponential': {
        const alpha = 1 / tau;
        const w = 2 * Math.PI * fs;
        const denom = alpha * alpha + w * w;
        const signIm = cfg.causalMode === 'anticausal' ? 1 : -1;
        return { re: (amp * scaleFactor * alpha) / denom, im: (signIm * amp * scaleFactor * w) / denom };
      }
      case 'sinc':
        return { re: Math.abs(fs * tau) <= 0.5 ? amp * scaleFactor * tau : 0, im: 0 };
      case 'damped-sine': {
        const al = Math.max(20, cfg.dampingAlpha);
        const wp = 2 * Math.PI * (fs - fc);
        const wm = 2 * Math.PI * (fs + fc);
        const dp = al * al + wp * wp;
        const dm = al * al + wm * wm;
        // term1 = e^{jphi}/(al + j wp), term2 = e^{-jphi}/(al + j wm), X = (A/2j)*(term1 - term2)
        const c = Math.cos(phiRad);
        const s = Math.sin(phiRad);
        const t1Re = (c * al + s * wp) / dp;
        const t1Im = (s * al - c * wp) / dp;
        const t2Re = (c * al - s * wm) / dm;
        const t2Im = (-s * al - c * wm) / dm;
        const dRe = t1Re - t2Re;
        const dIm = t1Im - t2Im;
        // divide by 2j => multiply by -j/2
        return { re: 0.5 * amp * scaleFactor * dIm, im: -0.5 * amp * scaleFactor * dRe };
      }
      case 'unit-step': {
        const w = 2 * Math.PI * fs;
        const reg = Math.abs(w) < 1e-4 ? 0 : -1 / w;
        return { re: 0.5 * amp * scaleFactor * deltaApprox(fs), im: amp * scaleFactor * reg };
      }
      case 'signum': {
        const w = Math.PI * fs;
        return { re: 0, im: Math.abs(w) < 1e-4 ? 0 : -(amp * scaleFactor) / w };
      }
      case 'double-pulse': {
        const sep = cfg.pulseSpacingMs * 1e-3;
        return {
          re: 2 * amp * scaleFactor * tau * sincNormalized(fs * tau) * Math.cos(Math.PI * fs * sep),
          im: 0,
        };
      }
      case 'windowed-sine': {
        const sp = sincNormalized((fs - fc) * tau);
        const sm = sincNormalized((fs + fc) * tau);
        return {
          re: 0.5 * amp * scaleFactor * tau * (sp * Math.cos(phiRad) + sm * Math.cos(-phiRad)),
          im: 0.5 * amp * scaleFactor * tau * (sp * Math.sin(phiRad) + sm * Math.sin(-phiRad)),
        };
      }
      case 'gabor': {
        const gp = Math.exp(-Math.PI * ((fs - fc) * tau) * ((fs - fc) * tau));
        const gm = Math.exp(-Math.PI * ((fs + fc) * tau) * ((fs + fc) * tau));
        return {
          re: 0.5 * amp * scaleFactor * tau * (gp * Math.cos(phiRad) + gm * Math.cos(-phiRad)),
          im: 0.5 * amp * scaleFactor * tau * (gp * Math.sin(phiRad) + gm * Math.sin(-phiRad)),
        };
      }
      case 'sum-signals': {
        const s = sincNormalized(fs * tau);
        return { re: amp * scaleFactor * tau * (s + 0.5 * s * s), im: 0 };
      }
      default:
        return { re: NaN, im: NaN };
    }
  };

  // Probe whether analytic branch handles active type
  const probe = evalUnmodulatedUnshifted(0);
  const useAnalytic = !Number.isNaN(probe.re);

  if (useAnalytic) {
    for (let i = 0; i < N; i++) {
      const f = freqs[i];
      let re = 0;
      let im = 0;
      if (cfg.modulateEnable) {
        const plus = evalUnmodulatedUnshifted(f - cfg.modulateCarrierHz);
        const minus = evalUnmodulatedUnshifted(f + cfg.modulateCarrierHz);
        re = 0.5 * (plus.re + minus.re);
        im = 0.5 * (plus.im + minus.im);
      } else {
        const b = evalUnmodulatedUnshifted(f);
        re = b.re;
        im = b.im;
      }
      // Apply e^{-j 2 pi f t0} time shift when t0 != 0
      // Note: if modulateEnable is true, cos(2 pi fc t) did NOT shift with x(t-t0) unless applied to x(t).
      // Applying time shift to baseband envelope then multiplying cos(2 pi fc t) -> 0.5[X_shifted(f-fc)+X_shifted(f+fc)]
      if (t0 !== 0) {
        if (cfg.modulateEnable) {
          const plus = evalUnmodulatedUnshifted(f - cfg.modulateCarrierHz);
          const minus = evalUnmodulatedUnshifted(f + cfg.modulateCarrierHz);
          const angP = -2 * Math.PI * (f - cfg.modulateCarrierHz) * t0;
          const angM = -2 * Math.PI * (f + cfg.modulateCarrierHz) * t0;
          const pRe = plus.re * Math.cos(angP) - plus.im * Math.sin(angP);
          const pIm = plus.re * Math.sin(angP) + plus.im * Math.cos(angP);
          const mRe = minus.re * Math.cos(angM) - minus.im * Math.sin(angM);
          const mIm = minus.re * Math.sin(angM) + minus.im * Math.cos(angM);
          re = 0.5 * (pRe + mRe);
          im = 0.5 * (pIm + mIm);
        } else {
          const ang = -2 * Math.PI * f * t0;
          const cs = Math.cos(ang);
          const sn = Math.sin(ang);
          const rRe = re * cs - im * sn;
          const rIm = re * sn + im * cs;
          re = rRe;
          im = rIm;
        }
      }
      reOut[i] = re;
      imOut[i] = im;
    }
    return { re: reOut, im: imOut, kernelWidthHz: kernelSigma };
  }

  // Numerical Fourier integral over dense time window for finite-support/arbitrary waveforms
  const spanSec = Math.max(0.02, cfg.timeSpanMs * 1e-3);
  const M = 1024;
  const dt = spanSec / M;
  const tSamples = new Float64Array(M);
  const xRe = new Float64Array(M);
  const xIm = new Float64Array(M);
  for (let m = 0; m < M; m++) {
    const t = -spanSec / 2 + (m + 0.5) * dt;
    tSamples[m] = t;
    const v = evalComplexAtTime(cfg, t);
    xRe[m] = v.re;
    xIm[m] = v.im;
  }

  for (let i = 0; i < N; i++) {
    const f = freqs[i];
    let sumRe = 0;
    let sumIm = 0;
    const twoPiF = 2 * Math.PI * f;
    for (let m = 0; m < M; m++) {
      const ang = -twoPiF * tSamples[m];
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      sumRe += (xRe[m] * c - xIm[m] * s) * dt;
      sumIm += (xRe[m] * s + xIm[m] * c) * dt;
    }
    reOut[i] = sumRe;
    imOut[i] = sumIm;
  }

  return { re: reOut, im: imOut, kernelWidthHz: kernelSigma };
}

/**
 * Computes wrapped & unwrapped phase arrays masking out spectral nulls where
 * |X(f)| < nullThresholdFrac * peakMag so phase lines cleanly break at zeros.
 */
export function computeNullMaskedPhases(
  reSpectrum: Float32Array,
  imSpectrum: Float32Array,
  magSpectrum: Float32Array,
  nullThresholdFrac = 2e-3,
): {
  phaseWrappedDeg: number[];
  phaseUnwrappedDeg: number[];
  phaseWrappedRad: number[];
  phaseUnwrappedRad: number[];
  peakMag: number;
} {
  let peakMag = 0;
  for (let i = 0; i < magSpectrum.length; i++) {
    if (magSpectrum[i] > peakMag) peakMag = magSpectrum[i];
  }
  const thresh = Math.max(1e-9, peakMag * nullThresholdFrac);
  const N = magSpectrum.length;
  const phaseWrappedRad = new Array<number>(N);
  const phaseUnwrappedRad = new Array<number>(N);
  const phaseWrappedDeg = new Array<number>(N);
  const phaseUnwrappedDeg = new Array<number>(N);

  let hasPrev = false;
  let prevRaw = 0;
  let prevUnwrap = 0;

  for (let i = 0; i < N; i++) {
    if (magSpectrum[i] < thresh) {
      phaseWrappedRad[i] = Number.NaN;
      phaseUnwrappedRad[i] = Number.NaN;
      phaseWrappedDeg[i] = Number.NaN;
      phaseUnwrappedDeg[i] = Number.NaN;
      hasPrev = false;
      continue;
    }
    const raw = Math.atan2(imSpectrum[i], reSpectrum[i]);
    phaseWrappedRad[i] = raw;
    phaseWrappedDeg[i] = (raw * 180) / Math.PI;
    if (!hasPrev) {
      prevUnwrap = raw;
      hasPrev = true;
    } else {
      let diff = raw - prevRaw;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      prevUnwrap += diff;
    }
    prevRaw = raw;
    phaseUnwrappedRad[i] = prevUnwrap;
    phaseUnwrappedDeg[i] = (prevUnwrap * 180) / Math.PI;
  }

  return {
    phaseWrappedDeg,
    phaseUnwrappedDeg,
    phaseWrappedRad,
    phaseUnwrappedRad,
    peakMag,
  };
}

export function evaluateBandwidthMetrics(
  freqHz: Float32Array,
  magSpectrum: Float32Array,
  cfg: TransformSignalConfig,
  definition: BandwidthDefinition,
): BandwidthReport {
  const N = freqHz.length;
  const effectiveTauSec = Math.max(1e-4, cfg.tauMs * 1e-3) / Math.max(0.25, cfg.scaleA);
  const isBandpass =
    cfg.modulateEnable ||
    cfg.signalType === 'cosine' ||
    cfg.signalType === 'sine' ||
    cfg.signalType === 'complex-exp' ||
    cfg.signalType === 'windowed-sine' ||
    cfg.signalType === 'gabor' ||
    cfg.signalType === 'damped-sine';

  const centerHz = cfg.modulateEnable
    ? cfg.modulateCarrierHz
    : isBandpass
    ? cfg.carrierHz
    : 0;

  // Measure exclusively in positive-frequency half centered around centerHz (for bandpass) or f=0 (for baseband)
  const searchMinHz = centerHz === 0 ? 0 : Math.max(0, centerHz - cfg.maxFreqHz * 0.45);
  const searchMaxHz = centerHz === 0 ? cfg.maxFreqHz : Math.min(cfg.maxFreqHz, centerHz + cfg.maxFreqHz * 0.45);

  let peakIdx = 0;
  let peakMag = 0;
  let posEnergy = 0;
  for (let i = 0; i < N; i++) {
    const f = freqHz[i];
    if (f < searchMinHz || f > searchMaxHz) continue;
    const m = magSpectrum[i];
    posEnergy += m * m;
    if (m > peakMag) {
      peakMag = m;
      peakIdx = i;
    }
  }
  const fPeak = freqHz[peakIdx] ?? centerHz;
  const df = N > 1 ? Math.abs(freqHz[1] - freqHz[0]) : 1;

  // 3 dB half-width around fPeak
  const thresh3dB = peakMag * Math.SQRT1_2;
  let upper3Idx = peakIdx;
  for (let i = peakIdx; i < N && freqHz[i] <= searchMaxHz; i++) {
    if (magSpectrum[i] >= thresh3dB) upper3Idx = i;
    else break;
  }
  const bw3dBOneSidedHz = Math.max(df, freqHz[upper3Idx] - fPeak);

  // First positive null relative to peak
  const hasAnalyticalNull =
    cfg.signalType === 'rect' ||
    cfg.signalType === 'shifted-rect' ||
    cfg.signalType === 'triangle' ||
    cfg.signalType === 'windowed-sine' ||
    cfg.signalType === 'sum-signals';
  let firstNullHz: number | null = null;
  let nullHalfWidthHz = bw3dBOneSidedHz * 2;
  if (hasAnalyticalNull && (cfg.signalType !== 'triangle' || Math.abs(cfg.symmetry - 0.5) < 0.05)) {
    nullHalfWidthHz = 1 / effectiveTauSec;
    firstNullHz = centerHz === 0 ? nullHalfWidthHz : centerHz + nullHalfWidthHz;
  } else {
    // Search numerical minimum drop below 3% of peak
    for (let i = peakIdx + 1; i < N && freqHz[i] <= searchMaxHz; i++) {
      if (magSpectrum[i] <= peakMag * 0.03) {
        nullHalfWidthHz = freqHz[i] - fPeak;
        firstNullHz = freqHz[i];
        break;
      }
    }
  }

  // Energy containment around fPeak symmetrically: [fPeak - B, fPeak + B] on two-sided axis for baseband,
  // or symmetric half-width around centerHz on positive axis for bandpass!
  const calcEnergyHalfWidth = (frac: number): number => {
    if (posEnergy <= 1e-18) return 0;
    if (centerHz === 0) {
      let cum = 0;
      const target = posEnergy * frac;
      for (let i = peakIdx; i < N; i++) {
        cum += magSpectrum[i] * magSpectrum[i];
        if (cum >= target) return Math.max(df, freqHz[i]);
      }
      return searchMaxHz;
    } else {
      // Expand outward symmetrically from peakIdx
      let lo = peakIdx;
      let hi = peakIdx;
      let cum = magSpectrum[peakIdx] * magSpectrum[peakIdx];
      const target = posEnergy * frac;
      while (cum < target && (lo > 0 || hi < N - 1)) {
        const nextHi = hi + 1 < N && freqHz[hi + 1] <= searchMaxHz ? hi + 1 : -1;
        const nextLo = lo - 1 >= 0 && freqHz[lo - 1] >= searchMinHz ? lo - 1 : -1;
        if (nextHi === -1 && nextLo === -1) break;
        if (nextHi !== -1) {
          cum += magSpectrum[nextHi] * magSpectrum[nextHi];
          hi = nextHi;
        }
        if (nextLo !== -1) {
          cum += magSpectrum[nextLo] * magSpectrum[nextLo];
          lo = nextLo;
        }
      }
      return Math.max(df, 0.5 * (freqHz[hi] - freqHz[lo]));
    }
  };

  const bw90OneSidedHz = calcEnergyHalfWidth(0.9);
  const bw99OneSidedHz = calcEnergyHalfWidth(0.99);

  // Selected definition mapping
  let oneSidedBHz = nullHalfWidthHz;
  if (definition === '3dB') oneSidedBHz = bw3dBOneSidedHz;
  else if (definition === '90pct') oneSidedBHz = bw90OneSidedHz;
  else if (definition === '99pct') oneSidedBHz = bw99OneSidedHz;

  const twoSidedFullHz = 2 * oneSidedBHz;
  const nullToNullMainLobeHz = firstNullHz !== null ? 2 * nullHalfWidthHz : null;
  const bracketHz: [number, number] =
    centerHz === 0
      ? [0, Math.min(cfg.maxFreqHz, oneSidedBHz)]
      : [
          Math.max(-cfg.maxFreqHz, centerHz - oneSidedBHz),
          Math.min(cfg.maxFreqHz, centerHz + oneSidedBHz),
        ];

  const conventionNote =
    centerHz === 0
      ? definition === 'null-to-null'
        ? `Baseband one-sided half-width B = ${oneSidedBHz.toFixed(0)} Hz (first null on +f); full two-sided main-lobe width [-B, +B] = ${twoSidedFullHz.toFixed(0)} Hz.`
        : `Baseband one-sided interval [0, B] gives B = ${oneSidedBHz.toFixed(0)} Hz; full two-sided [-B, +B] = ${twoSidedFullHz.toFixed(0)} Hz.`
      : `Passband centered at fc = ${centerHz.toFixed(0)} Hz: half-width Δf = ${oneSidedBHz.toFixed(0)} Hz; full positive-frequency occupied width 2Δf = ${twoSidedFullHz.toFixed(0)} Hz.`;

  return {
    definition,
    isBandpass: centerHz > 0,
    centerHz,
    oneSidedBHz,
    twoSidedFullHz,
    firstNullHz,
    nullToNullMainLobeHz,
    bw3dBOneSidedHz,
    bw90OneSidedHz,
    bw99OneSidedHz,
    bracketHz,
    conventionNote,
  };
}

export function evaluateAdvancedFourierTransform(
  rawConfig: Partial<TransformSignalConfig>,
  bwDef: BandwidthDefinition = 'null-to-null',
  numPoints = 601,
): TransformEvaluationResult {
  const config: TransformSignalConfig = { ...DEFAULT_FT_CONFIG, ...rawConfig };
  const meta =
    TRANSFORM_SIGNAL_CATALOG.find((m) => m.id === config.signalType) ??
    TRANSFORM_SIGNAL_CATALOG[0];

  const spanSec = Math.max(0.004, config.timeSpanMs * 1e-3);
  const timeAxisSec = new Float32Array(numPoints);
  const timeReal = new Float32Array(numPoints);
  const timeImag = new Float32Array(numPoints);
  const dt = spanSec / (numPoints - 1);

  let timeEnergyJ = 0;
  for (let i = 0; i < numPoints; i++) {
    const t = -spanSec / 2 + i * dt;
    timeAxisSec[i] = t;
    const v = evalComplexAtTime(config, t);
    timeReal[i] = v.re;
    timeImag[i] = v.im;
    timeEnergyJ += (v.re * v.re + v.im * v.im) * dt;
  }

  const maxF = Math.max(500, config.maxFreqHz);
  const freqHz = new Float32Array(numPoints);
  for (let i = 0; i < numPoints; i++) {
    freqHz[i] = -maxF + (2 * maxF * i) / (numPoints - 1);
  }
  const df = (2 * maxF) / (numPoints - 1);

  const { re: reSpectrum, im: imSpectrum } = evalAnalyticOrNumericSpectrum(config, freqHz);
  const magSpectrum = new Float32Array(numPoints);
  let peakMag = 0;
  let peakIdx = Math.floor(numPoints / 2);
  let freqEnergyJ = 0;

  for (let i = 0; i < numPoints; i++) {
    const mag = Math.hypot(reSpectrum[i], imSpectrum[i]);
    magSpectrum[i] = mag;
    freqEnergyJ += mag * mag * df;
    if (mag > peakMag) {
      peakMag = mag;
      peakIdx = i;
    }
  }

  const magNormalized = new Float32Array(numPoints);
  const magDb = new Float32Array(numPoints);
  const normBase = Math.max(1e-12, peakMag);
  for (let i = 0; i < numPoints; i++) {
    const r = magSpectrum[i] / normBase;
    magNormalized[i] = r;
    magDb[i] = 20 * Math.log10(Math.max(1e-4, r));
  }

  const phases = computeNullMaskedPhases(reSpectrum, imSpectrum, magSpectrum);
  const bandwidth = evaluateBandwidthMetrics(freqHz, magSpectrum, config, bwDef);

  const nullMarkersHz: number[] = [];
  if (bandwidth.firstNullHz !== null && !bandwidth.isBandpass) {
    nullMarkersHz.push(bandwidth.firstNullHz, -bandwidth.firstNullHz);
  }

  return {
    config,
    meta,
    timeAxisSec,
    timeReal,
    timeImag,
    freqHz,
    reSpectrum,
    imSpectrum,
    magSpectrum,
    magNormalized,
    magDb,
    phaseWrappedDeg: phases.phaseWrappedDeg,
    phaseUnwrappedDeg: phases.phaseUnwrappedDeg,
    phaseWrappedRad: phases.phaseWrappedRad,
    phaseUnwrappedRad: phases.phaseUnwrappedRad,
    peakFreqHz: freqHz[peakIdx],
    peakMag,
    nullMarkersHz,
    timeEnergyJ,
    freqEnergyJ,
    effectiveTauSec: Math.max(1e-4, config.tauMs * 1e-3) / Math.max(0.25, config.scaleA),
    bandwidth,
  };
}

// ---------- 9 Interactive Property Demonstrations ----------

export type TransformPropertyId =
  | 'time-shift'
  | 'time-scale'
  | 'freq-shift'
  | 'modulation'
  | 'differentiation'
  | 'integration'
  | 'convolution'
  | 'multiplication'
  | 'parseval';

export interface PropertyDemoResult {
  id: TransformPropertyId;
  title: string;
  formulaTex: string;
  timeAxisSec: Float32Array;
  origTime: Float32Array;
  outTime: Float32Array;
  outTimeImag?: Float32Array;
  freqHz: Float32Array;
  origMag: Float32Array;
  outMag: Float32Array;
  origPhaseDeg: number[];
  outPhaseDeg: number[];
  timeEnergyJ: number;
  freqEnergyJ: number;
  explanation: string;
}

export function evaluateTransformPropertyDemo(
  id: TransformPropertyId,
  paramValue: number,
  tauMs = 2.0,
): PropertyDemoResult {
  const N = 401;
  const spanSec = 0.016;
  const maxF = 3000;
  const tau = Math.max(0.5, tauMs) * 1e-3;
  const timeAxisSec = new Float32Array(N);
  const origTime = new Float32Array(N);
  const outTime = new Float32Array(N);
  const outTimeImag = new Float32Array(N);
  const freqHz = new Float32Array(N);
  const origMag = new Float32Array(N);
  const outMag = new Float32Array(N);
  const origRe = new Float32Array(N);
  const origIm = new Float32Array(N);
  const outRe = new Float32Array(N);
  const outIm = new Float32Array(N);

  const dt = spanSec / (N - 1);
  const df = (2 * maxF) / (N - 1);
  for (let i = 0; i < N; i++) {
    timeAxisSec[i] = -spanSec / 2 + i * dt;
    freqHz[i] = -maxF + i * df;
  }

  let hasImag = false;
  let title = '';
  let formulaTex = '';
  let explanation = '';

  const gaussPulse = (t: number, widthSec: number) => Math.exp(-Math.PI * (t / widthSec) * (t / widthSec));
  const gaussSpec = (f: number, widthSec: number) => widthSec * Math.exp(-Math.PI * (f * widthSec) * (f * widthSec));

  if (id === 'time-shift') {
    const t0Sec = paramValue * 1e-3;
    title = 'Time shifting';
    formulaTex = 'x(t - t_0) \\leftrightarrow X(f)e^{-j2\\pi f t_0}';
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      origTime[i] = Math.abs(t) <= tau / 2 ? 1 : 0;
      outTime[i] = Math.abs(t - t0Sec) <= tau / 2 ? 1 : 0;
      const f = freqHz[i];
      const base = tau * sincNormalized(f * tau);
      origRe[i] = base;
      origIm[i] = 0;
      const ang = -2 * Math.PI * f * t0Sec;
      outRe[i] = base * Math.cos(ang);
      outIm[i] = base * Math.sin(ang);
    }
    explanation = `Delaying the pulse by t₀ = ${paramValue.toFixed(1)} ms leaves |X(f)| completely unchanged while tilting the phase linearly with slope −2πt₀.`;
  } else if (id === 'time-scale') {
    const a = Math.max(0.4, paramValue);
    title = 'Time scaling';
    formulaTex = 'x(at) \\leftrightarrow \\frac{1}{|a|}X\\left(\\frac{f}{a}\\right)';
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      origTime[i] = Math.abs(t) <= tau / 2 ? 1 : 0;
      outTime[i] = Math.abs(a * t) <= tau / 2 ? 1 : 0;
      const f = freqHz[i];
      origRe[i] = tau * sincNormalized(f * tau);
      outRe[i] = (tau / a) * sincNormalized((f / a) * tau);
    }
    explanation = a >= 1
      ? `Compressing time by a = ${a.toFixed(2)} narrows pulse duration to ${(tauMs / a).toFixed(2)} ms and expands its first spectral null outward to ${(a * 1000 / tauMs).toFixed(0)} Hz while lowering peak amplitude by 1/a.`
      : `Expanding time by a = ${a.toFixed(2)} stretches duration to ${(tauMs / a).toFixed(2)} ms and compresses spectral energy inward toward DC.`;
  } else if (id === 'freq-shift') {
    hasImag = true;
    const f0 = paramValue;
    title = 'Frequency shifting';
    formulaTex = 'x(t)e^{j2\\pi f_0 t} \\leftrightarrow X(f - f_0)';
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      const g = gaussPulse(t, tau);
      origTime[i] = g;
      outTime[i] = g * Math.cos(2 * Math.PI * f0 * t);
      outTimeImag[i] = g * Math.sin(2 * Math.PI * f0 * t);
      const f = freqHz[i];
      origRe[i] = gaussSpec(f, tau);
      outRe[i] = gaussSpec(f - f0, tau);
    }
    explanation = `Multiplying by complex exponential e^(+j2π·${f0.toFixed(0)}t) shifts the entire spectrum to a single copy centered at +${f0.toFixed(0)} Hz (no negative-frequency mirror).`;
  } else if (id === 'modulation') {
    const fc = paramValue;
    title = 'Cosine modulation';
    formulaTex = 'x(t)\\cos(2\\pi f_c t) \\leftrightarrow \\tfrac{1}{2}[X(f-f_c)+X(f+f_c)]';
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      const g = gaussPulse(t, tau);
      origTime[i] = g;
      outTime[i] = g * Math.cos(2 * Math.PI * fc * t);
      const f = freqHz[i];
      origRe[i] = gaussSpec(f, tau);
      outRe[i] = 0.5 * (gaussSpec(f - fc, tau) + gaussSpec(f + fc, tau));
    }
    explanation = `Multiplying by real cos(2π·${fc.toFixed(0)}t) creates two half-amplitude spectral copies at +${fc.toFixed(0)} Hz and −${fc.toFixed(0)} Hz.`;
  } else if (id === 'differentiation') {
    const widthScale = Math.max(0.5, paramValue);
    const w = tau / widthScale;
    title = 'Time differentiation';
    formulaTex = '\\frac{dx(t)}{dt} \\leftrightarrow j2\\pi f X(f)';
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      origTime[i] = gaussPulse(t, w);
      // Scale derivative by 1/1000 only visually? Wait—keep exact units (V/s divided by 1000 -> V/ms in both time and freq for readability? No! keep true mathematical j2pi f X(f) / 1000 if noted, or exact normalized time/freq! Keeping exact true j2pi f X(f) matches equations identically!)
      // Wait: normalize output magnitude ratio visually by 1/(2pi * 1000) OR plot exact dx/dt? If dx/dt ~ 500 V/s and x ~ 1 V, let's plot normalized (dx/dt) / (1000 s^-1) and (j 2 pi f X(f)) / 1000? Better: exact d(gaussian)/d(t_ms) = exact time in ms scaling or keep exact dx/dt in V/s alongside its exact FT = j2pi f X(f)! Let's compute exact dx/dt and exact j2pi f X(f)!
      const d = (-2 * Math.PI * t / (w * w)) * gaussPulse(t, w);
      outTime[i] = d * 1e-3; // expressed per ms (matching mV·s -> V·ms/ms)
      const f = freqHz[i];
      const xf = gaussSpec(f, w);
      origRe[i] = xf;
      outIm[i] = 2 * Math.PI * f * xf * 1e-3; // scaled by 1 ms = 1e-3 s identically in both domains!
    }
    explanation = 'Multiplying X(f) by j2πf nulls DC (X(0) → 0) and amplifies higher frequencies proportionally, highlighting rapid slopes in time.';
  } else if (id === 'integration') {
    const dcBias = paramValue; // 0 to 0.5
    title = 'Time integration & DC condition';
    formulaTex = '\\int_{-\\infty}^{t} x(\\tau)\\,d\\tau \\leftrightarrow \\frac{X(f)}{j2\\pi f} + \\frac{1}{2}X(0)\\delta(f)';
    // Odd zero-mean bipolar doublet so integral returns to 0 unless dcBias > 0!
    let accum = 0;
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      const oddBase = t >= -tau && t < 0 ? 1 : t > 0 && t <= tau ? -1 : 0;
      const x = oddBase + (Math.abs(t) <= tau ? dcBias : 0);
      origTime[i] = x;
      accum += x * dt;
      outTime[i] = accum * 1000; // in mV·s
      const f = freqHz[i];
      // Analytic FT of odd doublet: (1 - cos(2pi f tau))/(j pi f) -> wait: int_{-tau}^0 e^{-j2pi f t}dt - int_0^{tau} = (e^{j2pi f tau} - 1)/(j2pi f) - (1 - e^{-j2pi f tau})/(j2pi f) = (2 cos(2pi f tau) - 2)/(j2pi f) = j * (1 - cos(2pi f tau))/(pi f)
      // Wait: 1/(j) = -j -> so (2(cos-1))/(j 2 pi f) = +j (1 - cos(2pi f tau)) / (pi f) = j 2 sin^2(pi f tau)/(pi f). And dcBias rect over 2tau -> dcBias * 2 tau sinc(2 f tau).
      const absF = Math.abs(f);
      const xOddIm = absF < 1e-3 ? 0 : (2 * Math.sin(Math.PI * f * tau) ** 2) / (Math.PI * f);
      const xBiasRe = dcBias * 2 * tau * sincNormalized(2 * f * tau);
      origRe[i] = xBiasRe;
      origIm[i] = xOddIm;
      // Divide by j2pi f: (a + jb)/(j w) = (b - ja)/w
      const w = 2 * Math.PI * f;
      if (absF < 20) {
        // Near f = 0, odd part limit is tau^2, DC bias produces 1/(j w) pole + delta(f)
        outRe[i] = tau * tau * 1000;
        outIm[i] = Math.abs(dcBias) > 1e-3 ? (-xBiasRe / Math.max(40, Math.abs(w))) * Math.sign(f || 1) * 1000 : 0;
      } else {
        outRe[i] = (xOddIm / w) * 1000;
        outIm[i] = (-xBiasRe / w) * 1000;
      }
    }
    explanation = dcBias > 0.02
      ? `Because X(0) ≠ 0 (area = ${(dcBias * 2 * tauMs).toFixed(2)} V·ms), the running integral settles at a nonzero final step, introducing ½X(0)δ(f) + 1/(j2πf) singularity near DC.`
      : 'With zero net area (X(0) = 0), the integral returns cleanly to zero and dividing by j2πf attenuates high frequencies (low-pass smoothing).';
  } else if (id === 'convolution') {
    const hTau = Math.max(0.5, paramValue) * 1e-3;
    title = 'Convolution theorem';
    formulaTex = 'x(t) * h(t) \\leftrightarrow X(f) H(f)';
    const xArr = new Float32Array(N);
    const hArr = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      xArr[i] = Math.abs(t) <= tau / 2 ? 1 : 0;
      hArr[i] = Math.abs(t) <= hTau / 2 ? 1 : 0;
      origTime[i] = xArr[i];
      const f = freqHz[i];
      const xf = tau * sincNormalized(f * tau);
      const hf = hTau * sincNormalized(f * hTau);
      origRe[i] = xf;
      outRe[i] = xf * hf * 1000; // scaled mV·s²
    }
    // Exact continuous-time discrete approximation of convolution
    const mid = Math.floor(N / 2);
    for (let i = 0; i < N; i++) {
      let sum = 0;
      for (let k = 0; k < N; k++) {
        const j = i - k + mid;
        if (j >= 0 && j < N) sum += xArr[k] * hArr[j] * dt;
      }
      outTime[i] = sum * 1000;
    }
    explanation = `Convolving rect(t/${tauMs.toFixed(1)}ms) with rect(t/${paramValue.toFixed(1)}ms) yields a smooth trapezoidal/triangular pulse whose spectrum is the product X(f)·H(f).`;
  } else if (id === 'multiplication') {
    const fc = paramValue;
    title = 'Multiplication theorem';
    formulaTex = 'x(t) h(t) \\leftrightarrow X(f) * H(f)';
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      const rect = Math.abs(t) <= tau / 2 ? 1 : 0;
      const mod = Math.cos(2 * Math.PI * fc * t);
      origTime[i] = rect;
      outTime[i] = rect * mod;
      const f = freqHz[i];
      origRe[i] = tau * sincNormalized(f * tau);
      outRe[i] = 0.5 * tau * (sincNormalized((f - fc) * tau) + sincNormalized((f + fc) * tau));
    }
    explanation = `Windowing a carrier cos(2π·${fc.toFixed(0)}t) by a rectangular time gate convolves its ±${fc.toFixed(0)} Hz Dirac lines with τ sinc(fτ), broadening spectral lines into sinc lobes.`;
  } else {
    // Parseval's finite-energy theorem
    const w = Math.max(0.5, paramValue) * 1e-3;
    title = "Parseval / Rayleigh energy theorem";
    formulaTex = 'E = \\int_{-\\infty}^{\\infty} |x(t)|^2 dt = \\int_{-\\infty}^{\\infty} |X(f)|^2 df';
    for (let i = 0; i < N; i++) {
      const t = timeAxisSec[i];
      const g = gaussPulse(t, w);
      origTime[i] = g;
      outTime[i] = g * g; // instantaneous power |x(t)|^2
      const f = freqHz[i];
      const xf = gaussSpec(f, w);
      origRe[i] = xf;
      outRe[i] = xf * xf * 1000; // ESD |X(f)|^2
    }
    explanation = `For finite-energy aperiodic pulses, total signal energy E = ∫|x(t)|²dt equals integrated spectral energy density ∫|X(f)|²df (unlike periodic signals, which have finite average power).`;
  }

  let timeEnergyJ = 0;
  let freqEnergyJ = 0;
  for (let i = 0; i < N; i++) {
    origMag[i] = Math.hypot(origRe[i], origIm[i]);
    outMag[i] = Math.hypot(outRe[i], outIm[i]);
    if (id === 'parseval') {
      timeEnergyJ += origTime[i] * origTime[i] * dt;
      freqEnergyJ += origMag[i] * origMag[i] * df;
    } else {
      timeEnergyJ += (outTime[i] * outTime[i] + outTimeImag[i] * outTimeImag[i]) * dt;
      freqEnergyJ += outMag[i] * outMag[i] * df;
    }
  }

  const pOrig = computeNullMaskedPhases(origRe, origIm, origMag);
  const pOut = computeNullMaskedPhases(outRe, outIm, outMag);

  return {
    id,
    title,
    formulaTex,
    timeAxisSec,
    origTime,
    outTime,
    outTimeImag: hasImag ? outTimeImag : undefined,
    freqHz,
    origMag,
    outMag,
    origPhaseDeg: pOrig.phaseWrappedDeg,
    outPhaseDeg: pOut.phaseWrappedDeg,
    timeEnergyJ,
    freqEnergyJ,
    explanation,
  };
}

// ---------- Analytical vs Numerical FFT + Windowing ----------

export interface FftComparisonResult {
  fsHz: number;
  fftN: number;
  obsDurationMs: number;
  dfHz: number;
  nyquistHz: number;
  windowKind: FftWindowKind;
  freqHz: Float32Array;
  fftScaledMag: Float32Array; // Uncalibrated dt-scaled windowed DFT amplitude |X_num(f)|
  analyticMag: Float32Array;
  leakageNote: string;
}

export function applyWindowValue(kind: FftWindowKind, idx: number, N: number): number {
  const denom = Math.max(1, N - 1);
  if (kind === 'rect') return 1;
  if (kind === 'hann') return 0.5 * (1 - Math.cos((2 * Math.PI * idx) / denom));
  if (kind === 'hamming') return 0.54 - 0.46 * Math.cos((2 * Math.PI * idx) / denom);
  // Blackman
  const p = (2 * Math.PI * idx) / denom;
  return 0.42 - 0.5 * Math.cos(p) + 0.08 * Math.cos(2 * p);
}

export function getWindowCoherentGain(kind: FftWindowKind): number {
  if (kind === 'rect') return 1.0;
  if (kind === 'hann') return 0.5;
  if (kind === 'hamming') return 0.54;
  return 0.42;
}

export function evaluateNumericalFftComparison(
  cfg: TransformSignalConfig,
  fsHz: number,
  fftN: number,
  windowKind: FftWindowKind,
): FftComparisonResult {
  const safeN = Math.max(256, Math.min(4096, 1 << Math.round(Math.log2(fftN))));
  const safeFs = Math.max(4096, fsHz);
  const dt = 1 / safeFs;
  const obsDurationSec = safeN * dt;
  const dfHz = safeFs / safeN;
  const nyquistHz = safeFs / 2;

  const re = new Float32Array(safeN);
  const im = new Float32Array(safeN);
  for (let i = 0; i < safeN; i++) {
    const t = -obsDurationSec / 2 + i * dt;
    const v = evalComplexAtTime(cfg, t);
    const w = applyWindowValue(windowKind, i, safeN);
    re[i] = v.re * w;
    im[i] = v.im * w;
  }

  fftRadix2(re, im, false);

  const half = safeN >> 1;
  const freqHz = new Float32Array(safeN);
  const fftScaledMag = new Float32Array(safeN);
  for (let i = 0; i < safeN; i++) {
    const shiftedIdx = (i + half) % safeN;
    freqHz[i] = (i - half) * dfHz;
    // Uncalibrated dt-weighted DFT approximation of windowed integral ∫ x(t)w(t)e^{-j2πft} dt
    fftScaledMag[i] = Math.hypot(re[shiftedIdx], im[shiftedIdx]) * dt;
  }

  const analytic = evalAnalyticOrNumericSpectrum(cfg, freqHz);
  const analyticMag = new Float32Array(safeN);
  for (let i = 0; i < safeN; i++) {
    analyticMag[i] = Math.hypot(analytic.re[i], analytic.im[i]);
  }

  const leakageNote =
    windowKind === 'rect'
      ? `Rectangular window preserves sharpest main lobe (Δf = ${dfHz.toFixed(1)} Hz), but non-periodic truncation creates −13 dB spectral sidelobe leakage.`
      : `${windowKind.charAt(0).toUpperCase() + windowKind.slice(1)} tapering suppresses sidelobe leakage by >30 dB at the cost of widening the main lobe.`;

  return {
    fsHz: safeFs,
    fftN: safeN,
    obsDurationMs: obsDurationSec * 1000,
    dfHz,
    nyquistHz,
    windowKind,
    freqHz,
    fftScaledMag,
    analyticMag,
    leakageNote,
  };
}

// ---------- Fourier Series vs Fourier Transform Comparison ----------

export interface FsVsFtResult {
  tauMs: number;
  periodT0Ms: number;
  f0Hz: number;
  timeAxisSec: Float32Array;
  pulseTrainSamples: Float32Array;
  singlePulseSamples: Float32Array;
  freqHz: Float32Array;
  pulseEnvelopeScaled: Float32Array; // (1/T0) |X_pulse(f)| matching |c_n|
  lineFreqsHz: number[];
  lineMagsCn: number[]; // |c_n| = (tau/T0) |sinc(n f0 tau)|
}

export function evaluateFsVsFtPulseTrain(
  tauMs: number,
  periodT0Ms: number,
  maxFreqHz = 2500,
): FsVsFtResult {
  const safeTauMs = Math.max(0.4, Math.min(4.0, tauMs));
  const safeT0Ms = Math.max(safeTauMs * 1.3, periodT0Ms);
  const tauSec = safeTauMs * 1e-3;
  const t0Sec = safeT0Ms * 1e-3;
  const f0Hz = 1 / t0Sec;

  // Time span covering -25 ms .. +25 ms
  const numTime = 512;
  const spanSec = 0.05;
  const timeAxisSec = new Float32Array(numTime);
  const pulseTrainSamples = new Float32Array(numTime);
  const singlePulseSamples = new Float32Array(numTime);

  for (let i = 0; i < numTime; i++) {
    const t = -spanSec / 2 + (spanSec * i) / (numTime - 1);
    timeAxisSec[i] = t;
    singlePulseSamples[i] = Math.abs(t) <= tauSec / 2 ? 1 : 0;
    const modPhase = ((t / t0Sec) % 1 + 1) % 1;
    const dist = Math.min(modPhase, 1 - modPhase) * t0Sec;
    pulseTrainSamples[i] = dist <= tauSec / 2 ? 1 : 0;
  }

  const numFreq = 401;
  const freqHz = new Float32Array(numFreq);
  const pulseEnvelopeScaled = new Float32Array(numFreq);
  for (let i = 0; i < numFreq; i++) {
    const f = -maxFreqHz + (2 * maxFreqHz * i) / (numFreq - 1);
    freqHz[i] = f;
    pulseEnvelopeScaled[i] = (tauSec / t0Sec) * Math.abs(sincNormalized(f * tauSec));
  }

  const maxLineN = Math.floor(maxFreqHz / f0Hz);
  const lineFreqsHz: number[] = [];
  const lineMagsCn: number[] = [];
  for (let n = -maxLineN; n <= maxLineN; n++) {
    const fn = n * f0Hz;
    lineFreqsHz.push(fn);
    lineMagsCn.push((tauSec / t0Sec) * Math.abs(sincNormalized(fn * tauSec)));
  }

  return {
    tauMs: safeTauMs,
    periodT0Ms: safeT0Ms,
    f0Hz,
    timeAxisSec,
    pulseTrainSamples,
    singlePulseSamples,
    freqHz,
    pulseEnvelopeScaled,
    lineFreqsHz,
    lineMagsCn,
  };
}
