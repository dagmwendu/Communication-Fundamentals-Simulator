import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAdvancedFourierSeries,
  findMaxOrderForNonzeroCount,
} from './fourierSeriesAdvanced';
import {
  evaluateAdvancedFourierTransform,
  evaluateFsVsFtPulseTrain,
  evaluateNumericalFftComparison,
  evaluateTransformPropertyDemo,
} from './fourierTransformAdvanced';
import {
  evaluateEulerCommsApplication,
  evaluateEulerTrajectory,
} from './eulerLab';

function approx(a: number, b: number, tol: number, label = ''): void {
  assert.ok(
    Math.abs(a - b) <= tol,
    `${label}: expected ${a} to be within ${tol} of ${b}`,
  );
}

describe('Advanced Fourier Series Engine', () => {
  it('computes exact coefficients and conjugate symmetry for square waves across amplitudes and DC offsets', () => {
    for (const amp of [1.0, 2.5]) {
      for (const dc of [0, 0.75]) {
        const res = evaluateAdvancedFourierSeries({
          signalType: 'square',
          amplitudeV: amp,
          dcOffsetV: dc,
          f0Hz: 120,
          maxOrderN: 9,
        });
        approx(res.c0, dc, 1e-3, 'DC coefficient');
        approx(res.rows[1].bn, (4 * amp) / Math.PI, 3e-3, 'Square b1');
        approx(res.rows[2].cnMag, 0, 1e-4, 'Square even harmonic n=2');
        approx(res.rows[3].bn, (4 * amp) / (3 * Math.PI), 3e-3, 'Square b3');
        approx(res.rows[1].oneSidedAmp, 2 * res.rows[1].cnMag, 1e-6, '1-sided vs 2-sided relation');

        // Two-sided conjugate symmetry c_{-n} = conj(c_n)
        const pos1 = res.twoSidedSpectrum.find((r) => r.n === 1)!;
        const neg1 = res.twoSidedSpectrum.find((r) => r.n === -1)!;
        approx(neg1.reCn, pos1.reCn, 1e-6, 'Conjugate real symmetry');
        approx(neg1.imCn, -pos1.imCn, 1e-6, 'Conjugate imag symmetry');
      }
    }
  });

  it('distinguishes maximum harmonic order N_max from nonzero harmonic term count K', () => {
    const baseCfg = {
      signalType: 'square' as const,
      amplitudeV: 1.0,
      dcOffsetV: 0,
      phaseOffsetDeg: 0,
      dutyCycle: 0.5,
      pulseWidthFrac: 0.5,
      pulsePosFrac: 0,
      symmetry: 'default' as const,
      maxOrderN: 15,
      clipLevelFrac: 0.65,
      riseFrac: 0.15,
      userHarmonics: [],
      f0Hz: 100,
    };
    const neededN = findMaxOrderForNonzeroCount(baseCfg, 8);
    assert.equal(neededN, 15, '8 nonzero odd harmonics of square wave require N_max = 15');

    const res = evaluateAdvancedFourierSeries({ ...baseCfg, maxOrderN: 15 });
    assert.equal(res.retainedNonzeroCount, 8);
    assert.equal(res.effectiveMaxOrderN, 15);
    assert.deepEqual(res.nonzeroOrders, [1, 3, 5, 7, 9, 11, 13, 15]);
  });

  it('computes triangle, sawtooth, and pulse-train coefficients accurately across duty cycles', () => {
    const tri = evaluateAdvancedFourierSeries({
      signalType: 'triangle',
      amplitudeV: 1.8,
      maxOrderN: 5,
    });
    approx(tri.rows[1].an, (8 * 1.8) / (Math.PI * Math.PI), 3e-3, 'Triangle a1');
    approx(tri.rows[3].an, (8 * 1.8) / (9 * Math.PI * Math.PI), 3e-3, 'Triangle a3');
    assert.ok(tri.gibbsOvershootPct < 0.5, 'Continuous triangle has no Gibbs overshoot');

    const saw = evaluateAdvancedFourierSeries({
      signalType: 'sawtooth',
      amplitudeV: 1.5,
      maxOrderN: 6,
    });
    approx(saw.rows[1].bn, (2 * 1.5) / Math.PI, 3e-3, 'Sawtooth b1');
    approx(saw.rows[2].bn, -(2 * 1.5) / (2 * Math.PI), 3e-3, 'Sawtooth b2');

    for (const d of [0.25, 0.4]) {
      const pulse = evaluateAdvancedFourierSeries({
        signalType: 'pulse-train',
        amplitudeV: 2.0,
        dutyCycle: d,
        maxOrderN: 6,
      });
      approx(pulse.c0, 2.0 * d, 2e-3, `Pulse DC for D=${d}`);
      const expectedC1 = 2.0 * d * (Math.sin(Math.PI * d) / (Math.PI * d));
      approx(pulse.rows[1].reCn, expectedC1, 2e-3, `Pulse c1 for D=${d}`);
    }
  });

  it('verifies Parseval convergence and non-fixed Gibbs overshoot variation with N', () => {
    const lowN = evaluateAdvancedFourierSeries({ signalType: 'square', maxOrderN: 3, sampleCount: 1024 });
    const midN = evaluateAdvancedFourierSeries({ signalType: 'square', maxOrderN: 9, sampleCount: 1024 });
    const highN = evaluateAdvancedFourierSeries({ signalType: 'square', maxOrderN: 31, sampleCount: 2048 });

    assert.ok(midN.capturedPct > lowN.capturedPct, 'Power captured increases with harmonic order');
    assert.ok(highN.capturedPct > midN.capturedPct, 'Power captured continues toward 100%');
    approx(highN.timeDomainPowerW, 1.0, 2e-3, 'Time-domain average power of ±1V square wave');
    approx(highN.partialFreqPowerW, highN.timeDomainPowerW * (highN.capturedPct / 100), 1e-3);

    // Gibbs overshoot is dynamically measured from partial sum and varies with N toward ~8.95%
    assert.notEqual(
      lowN.gibbsOvershootPct.toFixed(2),
      highN.gibbsOvershootPct.toFixed(2),
      'Gibbs overshoot must be measured dynamically, not hardcoded',
    );
    assert.ok(highN.gibbsOvershootPct > 7.5 && highN.gibbsOvershootPct < 10.5, 'Asymptotic Gibbs overshoot ~8.95%');
  });
});

describe('Advanced Fourier Transform & Bandwidth Engine', () => {
  it('validates rect pulse spectrum, first positive null 1/tau, and full two-sided width 2/tau', () => {
    for (const tauMs of [2.0, 1.0]) {
      const res = evaluateAdvancedFourierTransform(
        { signalType: 'rect', amplitude: 1.5, tauMs, t0Ms: 0, scaleA: 1 },
        'null-to-null',
      );
      const mid = Math.floor(res.freqHz.length / 2);
      approx(res.freqHz[mid], 0, 1e-6);
      approx(res.magSpectrum[mid], 1.5 * tauMs * 1e-3, 1e-5, 'DC value A*tau');

      const expectedFirstNull = 1000 / tauMs; // e.g. 500 Hz for 2 ms
      approx(res.bandwidth.firstNullHz!, expectedFirstNull, 1e-3, 'First positive null 1/tau');
      approx(res.bandwidth.oneSidedBHz, expectedFirstNull, 1e-3, 'One-sided B');
      approx(res.bandwidth.nullToNullMainLobeHz!, 2 * expectedFirstNull, 1e-3, 'Full null-to-null 2/tau');
    }
  });

  it('validates triangle, gaussian, exponential, and sinc transform pairs + null-masked linear shifted phase', () => {
    const tri = evaluateAdvancedFourierTransform({ signalType: 'triangle', tauMs: 2.0 });
    const mid = Math.floor(tri.freqHz.length / 2);
    approx(tri.magSpectrum[mid], 0.002, 1e-5, 'Triangle DC value tau');

    const gauss = evaluateAdvancedFourierTransform({ signalType: 'gaussian', tauMs: 2.0 });
    // At f = 1/tau = 500 Hz, |X(f)| = tau * e^{-pi}
    const idx500 = gauss.freqHz.findIndex((f) => Math.abs(f - 500) < 12);
    approx(gauss.magSpectrum[idx500], 0.002 * Math.exp(-Math.PI), 1e-4, 'Gaussian at 1/tau');

    const expSig = evaluateAdvancedFourierTransform({ signalType: 'exponential', tauMs: 2.0 }, '3dB');
    // 3 dB cutoff of 1/(1/tau + j2pi f) is 1/(2pi tau) ≈ 79.58 Hz
    approx(expSig.bandwidth.bw3dBOneSidedHz, 1000 / (2 * Math.PI * 2.0), 15, 'Exponential 3 dB BW');

    const sincSig = evaluateAdvancedFourierTransform({ signalType: 'sinc', tauMs: 2.0 });
    // FT of sinc(t/tau) is tau*rect(f*tau): nonzero for |f| <= 250 Hz, zero outside
    const idx100 = sincSig.freqHz.findIndex((f) => Math.abs(f - 100) < 12);
    const idx400 = sincSig.freqHz.findIndex((f) => Math.abs(f - 400) < 12);
    approx(sincSig.magSpectrum[idx100], 0.002, 1e-5, 'Sinc passband flat height');
    approx(sincSig.magSpectrum[idx400], 0, 1e-6, 'Sinc stopband zero');

    // Time-shifted rect: linear phase within main lobe and NaN right at first null f = 500 Hz
    const shifted = evaluateAdvancedFourierTransform({
      signalType: 'shifted-rect',
      tauMs: 2.0,
      t0Ms: 1.5,
    });
    const idxNull500 = shifted.freqHz.findIndex((f) => Math.abs(f - 500) < 1e-3);
    assert.ok(idxNull500 >= 0);
    assert.ok(Number.isNaN(shifted.phaseWrappedDeg[idxNull500]), 'Phase at exact spectral null must be NaN');

    const idx200 = shifted.freqHz.findIndex((f) => Math.abs(f - 200) < 12);
    const f200 = shifted.freqHz[idx200];
    const expectedPhaseDeg = (((-360 * f200 * 0.0015) % 360) + 540) % 360 - 180;
    approx(shifted.phaseWrappedDeg[idx200], expectedPhaseDeg, 2.0, 'Linear shift phase -2pi f t0');
  });

  it('verifies scaling, modulation, Parseval energy theorem, FFT comparison, and FS-vs-FT period scaling', () => {
    const scaleDemo = evaluateTransformPropertyDemo('time-scale', 2.0, 2.0);
    // Peak compresses by 1/a = 0.5
    const mid = Math.floor(scaleDemo.freqHz.length / 2);
    approx(scaleDemo.outMag[mid], 0.5 * scaleDemo.origMag[mid], 1e-5, 'Scaling 1/|a| peak');

    const modDemo = evaluateTransformPropertyDemo('modulation', 1400, 1.5);
    const idxCarrier = modDemo.freqHz.findIndex((f) => Math.abs(f - 1400) < 16);
    approx(modDemo.outMag[idxCarrier], 0.5 * modDemo.origMag[mid], 2e-4, 'Modulation copies at ±fc');

    const parsevalDemo = evaluateTransformPropertyDemo('parseval', 2.0, 2.0);
    approx(parsevalDemo.timeEnergyJ, parsevalDemo.freqEnergyJ, 5e-5, 'Parseval finite-energy integral equivalence');

    const fftComp = evaluateNumericalFftComparison(
      {
        signalType: 'gaussian',
        amplitude: 1.0,
        tauMs: 2.0,
        t0Ms: 0,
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
        scaleA: 1,
        modulateEnable: false,
        modulateCarrierHz: 1400,
        maxFreqHz: 3000,
        timeSpanMs: 16,
      },
      16384,
      1024,
      'hann',
    );
    const fftDc = Math.floor(fftComp.fftN / 2);
    approx(fftComp.fftScaledMag[fftDc], fftComp.analyticMag[fftDc], 5e-5, 'Windowed FFT matches analytic peak');

    const fsFtShort = evaluateFsVsFtPulseTrain(1.0, 4.0);
    const fsFtLong = evaluateFsVsFtPulseTrain(1.0, 12.0);
    assert.ok(fsFtLong.f0Hz < fsFtShort.f0Hz, 'Increasing repetition period decreases line spacing f0');
    assert.ok(fsFtLong.lineFreqsHz.length > fsFtShort.lineFreqsHz.length, 'Increasing period increases spectral line density');
  });
});

describe('Euler Identity & Complex Exponential Lab Engine', () => {
  it('matches Re=A cos(phi), Im=A sin(phi), |z|=A, and reverses rotation for negative frequency', () => {
    const res = evaluateEulerTrajectory({
      mode: 'const',
      amplitude: 1.4,
      frequencyHz: 2.0,
      phase0Deg: 30,
      rotationDir: 1,
      cycles: 2,
    });
    for (let i = 0; i < res.timeSec.length; i++) {
      const mag = Math.hypot(res.re[i], res.im[i]);
      approx(mag, 1.4, 1e-4, 'Constant amplitude radius');
      approx(res.re[i], res.ampT[i] * Math.cos(res.phiRad[i]), 1e-4);
      approx(res.im[i], res.ampT[i] * Math.sin(res.phiRad[i]), 1e-4);
      approx(res.instFreqHz[i], 2.0, 1e-4);
    }

    const neg = evaluateEulerTrajectory({
      mode: 'var-phase',
      phaseProfile: 'negative-freq',
      amplitude: 1.0,
      frequencyHz: 2.0,
      cycles: 1,
    });
    assert.ok(neg.phiRad[10] < neg.phiRad[0], 'Negative frequency rotates clockwise (decreasing angle)');
    assert.ok(neg.instFreqHz[0] < 0);
  });

  it('models variable amplitude, chirp velocity, multi-phasor sum, and 3D/Comms modulation trajectories', () => {
    const varAmp = evaluateEulerTrajectory({
      mode: 'var-amp',
      envelopeKind: 'exp-decay',
      amplitude: 1.5,
      cycles: 2,
    });
    assert.ok(varAmp.ampT[varAmp.ampT.length - 1] < varAmp.ampT[0] * 0.25, 'Exponential envelope shrinks radius');

    const chirp = evaluateEulerTrajectory({
      mode: 'var-freq',
      freqProfile: 'linear-chirp',
      frequencyHz: 1.5,
      freqSpanHz: 3.0,
      cycles: 2,
    });
    assert.ok(chirp.instFreqHz[chirp.instFreqHz.length - 1] > chirp.instFreqHz[0], 'Chirp increases angular speed');

    const multi = evaluateEulerTrajectory({
      mode: 'multi-phasor',
      multiPhasors: [
        { amp: 1.0, freqHz: 1.0, phaseDeg: 0 },
        { amp: 0.5, freqHz: -1.0, phaseDeg: 0 },
      ],
    });
    // Sum of two components equals total re/im at every step
    for (let i = 0; i < multi.timeSec.length; i += 20) {
      approx(multi.re[i], multi.phasorComponents[0].re[i] + multi.phasorComponents[1].re[i], 1e-5);
      approx(multi.im[i], multi.phasorComponents[0].im[i] + multi.phasorComponents[1].im[i], 1e-5);
    }

    // Overmodulated AM triggers phase reversal while FM preserves constant envelope radius
    const amOver = evaluateEulerCommsApplication({ appId: 'am', amplitudeAc: 1.2, modIndex: 1.4 });
    assert.equal(amOver.hasPhaseReversal, true, 'Overmodulated AM detects signed zero crossing / phase reversal');

    const dsb = evaluateEulerCommsApplication({ appId: 'dsb-sc', amplitudeAc: 1.0, modIndex: 1.0 });
    assert.equal(dsb.hasPhaseReversal, true, 'DSB-SC exhibits carrier phase reversal across message zeros');

    const fm = evaluateEulerCommsApplication({ appId: 'fm', amplitudeAc: 1.3, modIndex: 0.9 });
    for (let i = 0; i < fm.envMag.length; i += 25) {
      approx(fm.envMag[i], 1.3, 1e-4, 'FM maintains strictly constant complex-envelope radius');
    }
  });
});
