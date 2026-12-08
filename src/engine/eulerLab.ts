export type EulerMode =
  | 'const'
  | 'var-amp'
  | 'var-freq'
  | 'var-phase'
  | 'combined'
  | 'multi-phasor';

export type AmplitudeEnvelopeKind =
  | 'constant'
  | 'sine-env'
  | 'ramp'
  | 'exp-decay'
  | 'gaussian'
  | 'custom-am';

export type FreqProfileKind =
  | 'constant'
  | 'increasing'
  | 'decreasing'
  | 'linear-chirp'
  | 'fm-sine';

export type PhaseProfileKind =
  | 'initial'
  | 'const-offset'
  | 'pm-sine'
  | 'phase-reversal'
  | 'negative-freq';

export interface MultiPhasorTerm {
  amp: number;
  freqHz: number;
  phaseDeg: number;
}

export interface EulerConfig {
  mode: EulerMode;
  amplitude: number; // A (0.3..1.8)
  frequencyHz: number; // f (0.5..6 Hz on visualization timeline, or general Hz)
  phase0Deg: number; // initial phase
  constPhaseOffsetDeg: number; // extra constant phase shift in Mode D
  rotationDir: 1 | -1; // +1 CCW, -1 CW
  cycles: number; // visible cycles / time window T_span = cycles / max(0.5, |f|)
  envelopeKind: AmplitudeEnvelopeKind;
  envelopeDepth: number; // 0..1.3 (allows overmod preview)
  envelopeRateHz: number;
  freqProfile: FreqProfileKind;
  freqSpanHz: number; // sweep / deviation delta f
  phaseProfile: PhaseProfileKind;
  phaseSwingRad: number; // beta / kp for PM
  multiPhasors: MultiPhasorTerm[];
  numSamples?: number;
}

export const DEFAULT_MULTI_PHASORS: MultiPhasorTerm[] = [
  { amp: 0.9, freqHz: 1.0, phaseDeg: 0 },
  { amp: 0.45, freqHz: 2.0, phaseDeg: 45 },
  { amp: 0.25, freqHz: -3.0, phaseDeg: 0 },
];

export const DEFAULT_EULER_CONFIG: EulerConfig = {
  mode: 'const',
  amplitude: 1.0,
  frequencyHz: 1.5,
  phase0Deg: 0,
  constPhaseOffsetDeg: 45,
  rotationDir: 1,
  cycles: 3,
  envelopeKind: 'sine-env',
  envelopeDepth: 0.6,
  envelopeRateHz: 0.5,
  freqProfile: 'linear-chirp',
  freqSpanHz: 2.5,
  phaseProfile: 'pm-sine',
  phaseSwingRad: 1.8,
  multiPhasors: DEFAULT_MULTI_PHASORS,
  numSamples: 360,
};

export interface EulerTrajectoryResult {
  config: EulerConfig;
  durationSec: number;
  timeSec: Float32Array;
  ampT: Float32Array;
  phiRad: Float32Array; // Continuous unwrapped phase phi(t)
  argWrappedRad: Float32Array; // Wrapped angle in (-pi, pi]
  re: Float32Array; // A(t) cos(phi(t))
  im: Float32Array; // A(t) sin(phi(t))
  unitRe: Float32Array; // cos(phi(t)) (unit circle point)
  unitIm: Float32Array; // sin(phi(t))
  instFreqHz: Float32Array; // f_i(t) = (1 / 2pi) d phi / dt
  instOmegaRadPerSec: Float32Array; // omega_i(t) = d phi / dt
  // Per-phasor breakdown when mode === 'multi-phasor'
  phasorComponents: Array<{
    label: string;
    re: Float32Array;
    im: Float32Array;
  }>;
  maxRadius: number;
}

export function evaluateEulerTrajectory(rawConfig: Partial<EulerConfig>): EulerTrajectoryResult {
  const config: EulerConfig = { ...DEFAULT_EULER_CONFIG, ...rawConfig };
  const N = config.numSamples ?? 360;
  const baseFreq = Math.max(0.25, Math.abs(config.frequencyHz));
  const durationSec = Math.max(0.5, config.cycles / baseFreq);

  const timeSec = new Float32Array(N);
  const ampT = new Float32Array(N);
  const phiRad = new Float32Array(N);
  const argWrappedRad = new Float32Array(N);
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const unitRe = new Float32Array(N);
  const unitIm = new Float32Array(N);
  const instFreqHz = new Float32Array(N);
  const instOmegaRadPerSec = new Float32Array(N);

  const phi0Rad = (config.phase0Deg * Math.PI) / 180;
  const extraPhaseRad = (config.constPhaseOffsetDeg * Math.PI) / 180;

  if (config.mode === 'multi-phasor') {
    const terms = config.multiPhasors.length > 0 ? config.multiPhasors : DEFAULT_MULTI_PHASORS;
    const phasorComponents = terms.map((term, idx) => ({
      label: `z_${idx + 1}(t) (${term.freqHz >= 0 ? '+' : ''}${term.freqHz.toFixed(1)} Hz)`,
      re: new Float32Array(N),
      im: new Float32Array(N),
    }));

    let maxRadius = 1.0;
    let prevAng = 0;
    let accumPhi = 0;

    for (let i = 0; i < N; i++) {
      const t = (durationSec * i) / (N - 1);
      timeSec[i] = t;
      let sumRe = 0;
      let sumIm = 0;
      terms.forEach((term, k) => {
        const ang = 2 * Math.PI * term.freqHz * t + (term.phaseDeg * Math.PI) / 180;
        const cRe = term.amp * Math.cos(ang);
        const cIm = term.amp * Math.sin(ang);
        phasorComponents[k].re[i] = cRe;
        phasorComponents[k].im[i] = cIm;
        sumRe += cRe;
        sumIm += cIm;
      });
      re[i] = sumRe;
      im[i] = sumIm;
      const mag = Math.hypot(sumRe, sumIm);
      ampT[i] = mag;
      if (mag > maxRadius) maxRadius = mag;

      const raw = Math.atan2(sumIm, sumRe);
      argWrappedRad[i] = raw;
      if (i === 0) {
        accumPhi = raw;
      } else {
        let diff = raw - prevAng;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        accumPhi += diff;
      }
      prevAng = raw;
      phiRad[i] = accumPhi;
      unitRe[i] = mag > 1e-6 ? sumRe / mag : 1;
      unitIm[i] = mag > 1e-6 ? sumIm / mag : 0;
    }

    const dt = durationSec / Math.max(1, N - 1);
    for (let i = 0; i < N; i++) {
      const dPhi =
        i === 0
          ? phiRad[1] - phiRad[0]
          : i === N - 1
          ? phiRad[N - 1] - phiRad[N - 2]
          : 0.5 * (phiRad[i + 1] - phiRad[i - 1]);
      const omega = dPhi / (i === 0 || i === N - 1 ? dt : dt);
      instOmegaRadPerSec[i] = omega;
      instFreqHz[i] = omega / (2 * Math.PI);
    }

    return {
      config,
      durationSec,
      timeSec,
      ampT,
      phiRad,
      argWrappedRad,
      re,
      im,
      unitRe,
      unitIm,
      instFreqHz,
      instOmegaRadPerSec,
      phasorComponents,
      maxRadius: Math.max(1.2, maxRadius * 1.1),
    };
  }

  let maxRadius = 1.1;

  for (let i = 0; i < N; i++) {
    const t = (durationSec * i) / (N - 1);
    const u = t / durationSec; // 0..1
    timeSec[i] = t;

    // 1. Amplitude envelope A(t)
    let a = config.amplitude;
    if (config.mode === 'var-amp' || config.mode === 'combined') {
      const depth = config.envelopeDepth;
      const fm = Math.max(0.15, config.envelopeRateHz);
      if (config.envelopeKind === 'constant') {
        a = config.amplitude;
      } else if (config.envelopeKind === 'sine-env') {
        a = config.amplitude * Math.abs(Math.sin(2 * Math.PI * fm * t + 0.3));
      } else if (config.envelopeKind === 'ramp') {
        a = config.amplitude * (0.2 + 0.8 * u);
      } else if (config.envelopeKind === 'exp-decay') {
        a = config.amplitude * Math.exp(-2.2 * u);
      } else if (config.envelopeKind === 'gaussian') {
        const z = (u - 0.5) / 0.22;
        a = config.amplitude * Math.exp(-0.5 * z * z);
      } else {
        // custom-am: signed envelope 1 + m cos(2 pi fm t)
        a = config.amplitude * (1 + depth * Math.cos(2 * Math.PI * fm * t));
      }
    }

    // 2. Phase phi(t) and instantaneous frequency f_i(t)
    let dir = config.rotationDir;
    let fInst = dir * baseFreq;
    let phi = phi0Rad + 2 * Math.PI * dir * baseFreq * t;

    if (config.mode === 'var-freq' || config.mode === 'combined') {
      const span = config.freqSpanHz;
      if (config.freqProfile === 'constant') {
        fInst = dir * baseFreq;
        phi = phi0Rad + 2 * Math.PI * fInst * t;
      } else if (config.freqProfile === 'increasing' || config.freqProfile === 'linear-chirp') {
        const fStart = Math.max(0.2, baseFreq - 0.4 * span);
        const fEnd = baseFreq + span;
        const slope = (fEnd - fStart) / durationSec;
        fInst = dir * (fStart + slope * t);
        phi = phi0Rad + dir * 2 * Math.PI * (fStart * t + 0.5 * slope * t * t);
      } else if (config.freqProfile === 'decreasing') {
        const fStart = baseFreq + span;
        const fEnd = Math.max(0.2, baseFreq - 0.5 * span);
        const slope = (fEnd - fStart) / durationSec;
        fInst = dir * (fStart + slope * t);
        phi = phi0Rad + dir * 2 * Math.PI * (fStart * t + 0.5 * slope * t * t);
      } else {
        // fm-sine: f_i(t) = f_c + df * cos(2 pi fm t) -> phi(t) = 2pi fc t + (df/fm) sin(2pi fm t)
        const fm = Math.max(0.2, config.envelopeRateHz);
        const df = span;
        fInst = dir * (baseFreq + df * Math.cos(2 * Math.PI * fm * t));
        phi = phi0Rad + dir * (2 * Math.PI * baseFreq * t + (df / fm) * Math.sin(2 * Math.PI * fm * t));
      }
    } else if (config.mode === 'var-phase') {
      const fm = Math.max(0.2, config.envelopeRateHz);
      if (config.phaseProfile === 'initial') {
        phi = phi0Rad + 2 * Math.PI * dir * baseFreq * t;
        fInst = dir * baseFreq;
      } else if (config.phaseProfile === 'const-offset') {
        phi = phi0Rad + extraPhaseRad + 2 * Math.PI * dir * baseFreq * t;
        fInst = dir * baseFreq;
      } else if (config.phaseProfile === 'pm-sine') {
        const kp = config.phaseSwingRad;
        phi = phi0Rad + 2 * Math.PI * dir * baseFreq * t + kp * Math.sin(2 * Math.PI * fm * t);
        fInst = dir * baseFreq + kp * fm * Math.cos(2 * Math.PI * fm * t);
      } else if (config.phaseProfile === 'phase-reversal') {
        // Instantaneous 180-deg (pi rad) phase flip halfway through interval
        const flip = u >= 0.5 ? Math.PI : 0;
        phi = phi0Rad + 2 * Math.PI * dir * baseFreq * t + flip;
        fInst = dir * baseFreq;
      } else {
        // negative-freq: rotates clockwise (-f)
        dir = -1;
        fInst = -baseFreq;
        phi = phi0Rad - 2 * Math.PI * baseFreq * t;
      }
    }

    // Note: if custom-am went negative (overmodulation), signed a < 0 equals |a| with +pi flip!
    const signedRe = a * Math.cos(phi);
    const signedIm = a * Math.sin(phi);
    const mag = Math.abs(a);

    ampT[i] = mag;
    if (mag > maxRadius) maxRadius = mag;
    phiRad[i] = a < 0 ? phi + Math.PI : phi;
    argWrappedRad[i] = Math.atan2(signedIm, signedRe);
    re[i] = signedRe;
    im[i] = signedIm;
    unitRe[i] = Math.cos(phi);
    unitIm[i] = Math.sin(phi);
    instFreqHz[i] = fInst;
    instOmegaRadPerSec[i] = 2 * Math.PI * fInst;
  }

  return {
    config,
    durationSec,
    timeSec,
    ampT,
    phiRad,
    argWrappedRad,
    re,
    im,
    unitRe,
    unitIm,
    instFreqHz,
    instOmegaRadPerSec,
    phasorComponents: [],
    maxRadius: Math.max(1.15, maxRadius * 1.1),
  };
}

// ---------- Communication Systems Connection (Modes A - G) ----------

export type EulerCommsAppId =
  | 'carrier'
  | 'am'
  | 'dsb-sc'
  | 'fm'
  | 'pm'
  | 'iq-hilbert'
  | 'freq-translation';

export interface EulerCommsAppConfig {
  appId: EulerCommsAppId;
  carrierHz: number;
  messageHz: number;
  modIndex: number; // mu for AM (0.2..1.5), beta/kp for FM/PM, Q ratio for I/Q
  amplitudeAc: number;
}

export const DEFAULT_EULER_COMMS_CONFIG: EulerCommsAppConfig = {
  appId: 'am',
  carrierHz: 18, // normalized slow cycle ratio for clear simultaneous phasor + RF visualization
  messageHz: 1.5,
  modIndex: 0.7,
  amplitudeAc: 1.0,
};

export interface EulerCommsAppResult {
  config: EulerCommsAppConfig;
  durationSec: number;
  timeSec: Float32Array;
  messageT: Float32Array;
  envI: Float32Array;
  envQ: Float32Array;
  envMag: Float32Array;
  envPhaseRad: Float32Array;
  rfSignal: Float32Array;
  instFreqHz: Float32Array;
  hasPhaseReversal: boolean;
  phaseReversalSamples: number;
  summary: string;
  keyInsight: string;
}

export function evaluateEulerCommsApplication(
  raw: Partial<EulerCommsAppConfig>,
  N = 512,
): EulerCommsAppResult {
  const config: EulerCommsAppConfig = { ...DEFAULT_EULER_COMMS_CONFIG, ...raw };
  const Ac = Math.max(0.2, config.amplitudeAc);
  const fm = Math.max(0.5, config.messageHz);
  const fc = Math.max(fm * 3, config.carrierHz);
  const durationSec = 2 / fm; // 2 message cycles

  const timeSec = new Float32Array(N);
  const messageT = new Float32Array(N);
  const envI = new Float32Array(N);
  const envQ = new Float32Array(N);
  const envMag = new Float32Array(N);
  const envPhaseRad = new Float32Array(N);
  const rfSignal = new Float32Array(N);
  const instFreqHz = new Float32Array(N);

  let phaseReversalSamples = 0;

  for (let i = 0; i < N; i++) {
    const t = (durationSec * i) / (N - 1);
    timeSec[i] = t;
    const m = Math.cos(2 * Math.PI * fm * t);
    messageT[i] = m;

    let iVal = Ac;
    let qVal = 0;
    let fInst = fc;

    if (config.appId === 'carrier') {
      iVal = Ac;
      qVal = 0;
      fInst = fc;
    } else if (config.appId === 'am') {
      const signed = Ac * (1 + config.modIndex * m);
      iVal = signed;
      qVal = 0;
      if (signed < 0) phaseReversalSamples++;
    } else if (config.appId === 'dsb-sc') {
      const signed = Ac * config.modIndex * m;
      iVal = signed;
      qVal = 0;
      if (signed < 0) phaseReversalSamples++;
    } else if (config.appId === 'fm') {
      const beta = Math.max(0.2, config.modIndex * 3.0);
      const phiEnv = beta * Math.sin(2 * Math.PI * fm * t);
      iVal = Ac * Math.cos(phiEnv);
      qVal = Ac * Math.sin(phiEnv);
      fInst = fc + beta * fm * m;
    } else if (config.appId === 'pm') {
      const kp = Math.max(0.2, config.modIndex * 2.5);
      const phiEnv = kp * m;
      iVal = Ac * Math.cos(phiEnv);
      qVal = Ac * Math.sin(phiEnv);
      fInst = fc - kp * fm * Math.sin(2 * Math.PI * fm * t);
    } else if (config.appId === 'iq-hilbert') {
      // Single-sideband / asymmetric complex envelope controlled by modIndex Q balance
      const qScale = config.modIndex;
      iVal = Ac * Math.cos(2 * Math.PI * fm * t);
      qVal = Ac * qScale * Math.sin(2 * Math.PI * fm * t);
      fInst = fc + fm * qScale;
    } else {
      // freq-translation: cos(2pi fc t) = 0.5 e^{+j2pi fc t} + 0.5 e^{-j2pi fc t}
      // Show baseband modulated signal and counter-rotating components in I/Q
      iVal = Ac * (0.6 + 0.4 * m);
      qVal = 0;
    }

    envI[i] = iVal;
    envQ[i] = qVal;
    envMag[i] = Math.hypot(iVal, qVal);
    envPhaseRad[i] = Math.atan2(qVal, iVal);
    instFreqHz[i] = fInst;

    const c = Math.cos(2 * Math.PI * fc * t);
    const s = Math.sin(2 * Math.PI * fc * t);
    rfSignal[i] = iVal * c - qVal * s;
  }

  const hasPhaseReversal = phaseReversalSamples > 0;
  let summary = '';
  let keyInsight = '';

  switch (config.appId) {
    case 'carrier':
      summary = 'Unmodulated RF carrier c(t) = Re{ Ac e^(j2πfct) }';
      keyInsight = 'Complex envelope stays fixed at (Ac, 0) while the RF phasor rotates steadily at f_c, projecting a pure cosine onto the real axis.';
      break;
    case 'am':
      summary = `Conventional AM u_AM(t) = Ac[1 + μ m(t)], μ = ${config.modIndex.toFixed(2)}`;
      keyInsight = config.modIndex > 1
        ? `Overmodulation (μ = ${config.modIndex.toFixed(2)} > 1): signed envelope crosses below zero (${phaseReversalSamples} samples), jumping phase by 180° (π rad) so a rectified envelope |u(t)| distorts!`
        : `Under/critical AM (μ ≤ 1): complex envelope moves purely along the positive Real axis without crossing zero, so |x̃(t)| equals 1 + μm(t).`;
      break;
    case 'dsb-sc':
      summary = 'DSB-SC suppressed-carrier x̃(t) = Ac m(t)';
      keyInsight = 'At every message zero crossing, the complex envelope reverses sign through the origin (180° carrier phase reversal). An envelope detector rectifies |m(t)|, so coherent synchronous detection is mandatory.';
      break;
    case 'fm':
      summary = 'Frequency Modulation x̃(t) = Ac e^(j 2π kf ∫ m(τ)dτ)';
      keyInsight = 'Envelope radius |x̃(t)| = Ac stays strictly constant on the circle while angular velocity dφ/dt varies directly with the message m(t).';
      break;
    case 'pm':
      summary = 'Phase Modulation x̃(t) = Ac e^(j kp m(t))';
      keyInsight = 'Magnitude stays fixed on the circle just like FM, but the angular position θ(t) tracks m(t) directly rather than its time integral.';
      break;
    case 'iq-hilbert':
      summary = 'Analytic / I-Q Envelope x̃(t) = I(t) + j Q(t)';
      keyInsight = 'When Q(t) = ±x̂(t) (Hilbert partner, index = ±1), the complex envelope traces a pure circle, suppressing one RF sideband (SSB generation)!';
      break;
    case 'freq-translation':
      summary = 'Frequency Translation x(t)cos(2πfct) = ½ x(t)[e^(j2πfct) + e^(-j2πfct)]';
      keyInsight = 'Euler’s identity splits real cosine mixing into two opposite-rotating complex phasors at +f_c and −f_c, explaining the dual spectral copies ½[X(f−f_c)+X(f+f_c)].';
      break;
  }

  return {
    config,
    durationSec,
    timeSec,
    messageT,
    envI,
    envQ,
    envMag,
    envPhaseRad,
    rfSignal,
    instFreqHz,
    hasPhaseReversal,
    phaseReversalSamples,
    summary,
    keyInsight,
  };
}
