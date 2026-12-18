import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyModulationIndex,
  evaluateCoherentPhaseSweep,
  evaluateConventionalAmLab,
  evaluateModulationIndexSweep,
  synthesizeConventionalAmMessage,
} from './conventionalAmLab';

describe('Conventional AM Modulation Index, Detection, Phase Error & Power Lab', () => {
  it('1. Operating condition classification across mu in [0, 2]', () => {
    assert.equal(classifyModulationIndex(0).id, 'unmodulated');
    assert.equal(classifyModulationIndex(0.25).id, 'undermodulation');
    assert.equal(classifyModulationIndex(0.64).id, 'undermodulation');
    assert.equal(classifyModulationIndex(0.99).id, 'undermodulation');
    assert.equal(classifyModulationIndex(1.0).id, 'critical');
    assert.equal(classifyModulationIndex(1.01).id, 'overmodulation');
    assert.equal(classifyModulationIndex(1.2).id, 'overmodulation');
    assert.equal(classifyModulationIndex(2.0).id, 'overmodulation');
  });

  it('2. Waveform normalization and exact statistical moments for sinusoid, square, triangle, and pulses', () => {
    const fs = 32768;
    const n = 4096;
    const fm = 128; // exact 16 integer cycles in 4096/32768 = 0.125 s

    const sine = synthesizeConventionalAmMessage({
      waveform: 'sinusoid',
      sampleCount: n,
      sampleRateHz: fs,
      messageFreqHz: fm,
      messageAmpV: 1.5,
    });
    assert.ok(Math.abs(sine.momentsMeasured.mean) < 1e-4);
    assert.ok(Math.abs(sine.momentsMeasured.meanSquare - 0.5) < 1e-3);
    assert.ok(Math.abs(sine.momentsFormula.meanSquare - 0.5) < 1e-9);

    const square = synthesizeConventionalAmMessage({
      waveform: 'square',
      sampleCount: n,
      sampleRateHz: fs,
      messageFreqHz: fm,
      messageAmpV: 1.5,
    });
    assert.ok(Math.abs(square.momentsMeasured.mean) < 1e-4);
    assert.ok(Math.abs(square.momentsMeasured.rms - 1.0) < 1e-3);
    assert.ok(Math.abs(square.momentsMeasured.variance - 1.0) < 1e-3);
    assert.equal(square.momentsFormula.meanSquare, 1);

    const tri = synthesizeConventionalAmMessage({
      waveform: 'triangle',
      sampleCount: n,
      sampleRateHz: fs,
      messageFreqHz: fm,
      messageAmpV: 1.5,
    });
    assert.ok(Math.abs(tri.momentsMeasured.mean) < 1e-4);
    assert.ok(Math.abs(tri.momentsMeasured.meanSquare - 1 / 3) < 2e-3);
    assert.ok(Math.abs(tri.momentsFormula.meanSquare - 1 / 3) < 1e-9);

    // Asymmetric bipolar pulse (D = 0.25): mean = 2D - 1 = -0.5, meanSquare = 1, variance = 0.75
    const biPulse = synthesizeConventionalAmMessage({
      waveform: 'pulse',
      pulseDutyCycle: 0.25,
      pulsePolarity: 'bipolar',
      sampleCount: n,
      sampleRateHz: fs,
      messageFreqHz: fm,
      messageAmpV: 1.0,
    });
    assert.ok(Math.abs(biPulse.momentsMeasured.mean - -0.5) < 1e-3);
    assert.ok(Math.abs(biPulse.momentsMeasured.meanSquare - 1.0) < 1e-3);
    assert.ok(Math.abs(biPulse.momentsMeasured.variance - 0.75) < 1e-3);

    // Unipolar pulse (D = 0.25): mean = 0.25, meanSquare = 0.25, variance = 0.1875
    const uniPulse = synthesizeConventionalAmMessage({
      waveform: 'pulse',
      pulseDutyCycle: 0.25,
      pulsePolarity: 'unipolar',
      sampleCount: n,
      sampleRateHz: fs,
      messageFreqHz: fm,
      messageAmpV: 1.0,
    });
    assert.ok(Math.abs(uniPulse.momentsMeasured.mean - 0.25) < 1e-3);
    assert.ok(Math.abs(uniPulse.momentsMeasured.meanSquare - 0.25) < 1e-3);
    assert.ok(Math.abs(uniPulse.momentsMeasured.variance - 0.1875) < 1e-3);
  });

  it('3. Modulation index mu = 0 yields unmodulated carrier, zero sideband power, and zero recovered envelope message', () => {
    const res = evaluateConventionalAmLab({
      waveform: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
    });
    assert.equal(res.regime.id, 'unmodulated');
    assert.equal(res.power.sidebandPowerW, 0);
    assert.equal(res.power.efficiencyPct, 0);
    assert.ok(Math.abs(res.power.totalPowerW - 2.0) < 1e-6);
    assert.ok(Math.abs(res.envelopeMaxV - 2.0) < 1e-4);
    assert.ok(Math.abs(res.envelopeMinSignedV - 2.0) < 1e-4);
    assert.equal(res.envelopeMetrics.isUnmodulated, true);
    assert.equal(res.envelopeMetrics.idealRecoveredAmpV, 0);
  });

  it('4. Sinusoidal AM at mu = 0.25, 0.64, 1.00, 1.20, 1.60, 2.00: exact envelope extrema, zero crossings & distortion', () => {
    const ac = 1.8;
    const mus = [0.25, 0.64, 1.0, 1.2, 1.6, 2.0];
    const results = mus.map((mu) =>
      evaluateConventionalAmLab({
        waveform: 'sinusoid',
        messageFreqHz: 128,
        messageAmpV: 1.0,
        carrierAmpV: ac,
        carrierHz: 3500,
        modulationIndex: mu,
        attenuationDb: 0,
        noiseRmsV: 0,
        rcTimeMs: 0.85,
      }),
    );

    for (let i = 0; i < mus.length; i++) {
      const mu = mus[i];
      const r = results[i];
      assert.ok(Math.abs(r.envelopeMaxV - ac * (1 + mu)) < 1e-3, `mu=${mu} max=${r.envelopeMaxV}`);
      assert.ok(Math.abs(r.envelopeMinSignedV - ac * (1 - mu)) < 1e-3, `mu=${mu} min=${r.envelopeMinSignedV}`);
      if (mu <= 1.0) {
        assert.equal(r.envelopeMetrics.hasInversionDistortion, false);
        assert.ok(r.envelopeMetrics.idealCorrelation > 0.999);
        assert.ok(r.envelopeMetrics.idealNmse < 1e-4);
        assert.ok(
          r.envelopeMetrics.rcCorrelation > (mu < 1.0 ? 0.98 : 0.93),
          `mu=${mu} rcCorrelation=${r.envelopeMetrics.rcCorrelation}`,
        );
      } else {
        assert.equal(r.envelopeMetrics.hasInversionDistortion, true);
        assert.ok(r.zeroCrossingTimesSec.length > 0, `Expected zero crossings for mu=${mu}`);
        assert.ok(r.envelopeMetrics.idealDistortionPct > 5, `Expected distortion at mu=${mu}, got ${r.envelopeMetrics.idealDistortionPct}`);
        assert.ok(r.envelopeMetrics.rcNmse > 0.01);
        // Coherent detector remains linear even when mu > 1!
        assert.ok(r.coherentMetrics.correlation > 0.998, `Coherent corr failed at mu=${mu}: ${r.coherentMetrics.correlation}`);
        assert.ok(r.coherentMetrics.nmseToScaledRef < 1e-3);
      }
    }
    // Severe overmodulation (mu = 2.0) has much worse envelope NMSE than mu = 1.2
    assert.ok(results[5].envelopeMetrics.idealNmse > results[3].envelopeMetrics.idealNmse);
  });

  it('5. Coherent detector phase error phi = 0, 30, 60, 90, 180 deg matches exact cos(phi) and null behavior', () => {
    const ac = 2.0;
    const mu = 1.25; // Test inside overmodulation too to prove coherent linearity!
    const expectedAmpAt0 = 0.5 * ac * mu; // (Ac * mu) / 2

    const checkPhi = (phi: number) =>
      evaluateConventionalAmLab({
        waveform: 'sinusoid',
        messageFreqHz: 128,
        messageAmpV: 1.0,
        carrierAmpV: ac,
        carrierHz: 3500,
        modulationIndex: mu,
        attenuationDb: 0,
        noiseRmsV: 0,
        rcTimeMs: 0.85,
        coherentPhaseErrorDeg: phi,
      });

    const p0 = checkPhi(0);
    assert.ok(Math.abs(p0.coherentMetrics.cosPhi - 1) < 1e-4);
    assert.ok(Math.abs(p0.coherentMetrics.measuredRecoveredAmpV - expectedAmpAt0) < 0.02);
    assert.ok(p0.coherentMetrics.correlation > 0.999);

    const p30 = checkPhi(30);
    assert.ok(Math.abs(p30.coherentMetrics.absCosPhi - Math.cos(Math.PI / 6)) < 1e-4);
    assert.ok(Math.abs(p30.coherentMetrics.measuredRecoveredAmpV - expectedAmpAt0 * Math.cos(Math.PI / 6)) < 0.02);
    assert.ok(p30.coherentMetrics.correlation > 0.999);

    const p60 = checkPhi(60);
    assert.ok(Math.abs(p60.coherentMetrics.absCosPhi - 0.5) < 1e-4);
    assert.ok(Math.abs(p60.coherentMetrics.measuredRecoveredAmpV - expectedAmpAt0 * 0.5) < 0.02);
    assert.ok(Math.abs(p60.coherentMetrics.amplitudeLossPct - 50) < 0.1);

    const p90 = checkPhi(90);
    assert.equal(p90.coherentMetrics.isQuadratureNull, true);
    assert.ok(p90.coherentMetrics.measuredRecoveredAmpV < 0.01, `Expected null at 90°, got ${p90.coherentMetrics.measuredRecoveredAmpV}`);
    assert.ok(Math.abs(p90.coherentMetrics.amplitudeLossPct - 100) < 0.1);

    const p180 = checkPhi(180);
    assert.equal(p180.coherentMetrics.isPhaseInverted, true);
    assert.ok(Math.abs(p180.coherentMetrics.measuredRecoveredAmpV - expectedAmpAt0) < 0.02);
    assert.ok(p180.coherentMetrics.correlation < -0.999, `Expected correlation -1 at 180°, got ${p180.coherentMetrics.correlation}`);

    const phaseSweep = evaluateCoherentPhaseSweep({
      waveform: 'sinusoid',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: ac,
      carrierHz: 3500,
      modulationIndex: 0.8,
      rcTimeMs: 0.85,
    });
    // Check sampled ratios match cos(phi) across [-180, -90, 0, 30, 60, 90, 180]
    phaseSweep.sampledCheckPhiDeg.forEach((deg, idx) => {
      const theory = Math.cos((deg * Math.PI) / 180);
      assert.ok(
        Math.abs(phaseSweep.sampledMeasuredSignedRatio[idx] - theory) < 0.02,
        `phi=${deg}: measured=${phaseSweep.sampledMeasuredSignedRatio[idx]}, theory=${theory}`,
      );
    });
  });

  it('6. Exact power equations, FFT conservation (Pc, PUSB, PLSB, Pt), and efficiency for Sinusoid, Square, Triangle', () => {
    const ac = 2.0; // Pc = 2^2 / 2 = 2.0 W at R = 1 Ohm
    const mu = 1.0;

    const sinRes = evaluateConventionalAmLab({
      waveform: 'sinusoid',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: ac,
      carrierHz: 3500,
      modulationIndex: mu,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      loadResistanceOhm: 1,
    });
    // Sinusoid mu=1: Pc = 2 W, Psb = 1 W, PUSB = PLSB = 0.5 W, Pt = 3 W, eta = 33.333%
    assert.ok(Math.abs(sinRes.power.carrierPowerW - 2.0) < 1e-6);
    assert.ok(Math.abs(sinRes.power.sidebandPowerW - 1.0) < 1e-6);
    assert.ok(Math.abs(sinRes.power.usbPowerW - 0.5) < 1e-6);
    assert.ok(Math.abs(sinRes.power.lsbPowerW - 0.5) < 1e-6);
    assert.ok(Math.abs(sinRes.power.totalPowerW - 3.0) < 1e-6);
    assert.ok(Math.abs(sinRes.power.efficiencyPct - 100 / 3) < 1e-4);
    assert.ok(Math.abs(sinRes.power.timeDomainTotalPowerW - 3.0) < 0.01);
    assert.ok(Math.abs(sinRes.power.fftCarrierPowerW - 2.0) < 0.03);
    assert.ok(Math.abs(sinRes.power.fftUsbPowerW - 0.5) < 0.02);
    assert.ok(Math.abs(sinRes.power.fftLsbPowerW - 0.5) < 0.02);
    assert.ok(Math.abs(sinRes.power.fftTotalPowerW - 3.0) < 0.04);

    const sqRes = evaluateConventionalAmLab({
      waveform: 'square',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: ac,
      carrierHz: 3500,
      modulationIndex: mu,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      loadResistanceOhm: 1,
    });
    // Square mu=1: Pc = 2 W, Psb = 2 W, PUSB = PLSB = 1 W, Pt = 4 W, eta = 50.00%
    assert.ok(Math.abs(sqRes.power.sidebandPowerW - 2.0) < 1e-6);
    assert.ok(Math.abs(sqRes.power.totalPowerW - 4.0) < 1e-6);
    assert.ok(Math.abs(sqRes.power.efficiencyPct - 50.0) < 1e-4);
    assert.ok(Math.abs(sqRes.power.timeDomainTotalPowerW - 4.0) < 0.02);
    assert.ok(Math.abs(sqRes.power.fftCarrierPowerW - 2.0) < 0.03);
    assert.ok(Math.abs(sqRes.power.fftSidebandPowerW - 2.0) < 0.08);
    assert.ok(Math.abs(sqRes.power.fftUsbPowerW - sqRes.power.fftLsbPowerW) < 0.05);

    const triRes = evaluateConventionalAmLab({
      waveform: 'triangle',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: ac,
      carrierHz: 3500,
      modulationIndex: mu,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      loadResistanceOhm: 1,
    });
    // Triangle mu=1: Pc = 2 W, Psb = 2/3 W, Pt = 8/3 W, eta = 25.00%
    assert.ok(Math.abs(triRes.power.sidebandPowerW - 2 / 3) < 1e-5);
    assert.ok(Math.abs(triRes.power.totalPowerW - 8 / 3) < 1e-5);
    assert.ok(Math.abs(triRes.power.efficiencyPct - 25.0) < 1e-4);
    assert.ok(Math.abs(triRes.power.timeDomainTotalPowerW - 8 / 3) < 0.02);
    assert.ok(Math.abs(triRes.power.fftTotalPowerW - 8 / 3) < 0.04);
  });

  it('7. Nonzero-mean pulse power follows Pt = Pc[1 + 2*mu*m_bar + mu^2*E[m^2]] and Psb = mu^2*sigma^2*Pc', () => {
    const ac = 2.0; // Pc = 2 W
    const mu = 0.8;
    const duty = 0.25;
    // Unipolar pulse: m_bar = 0.25, E[m^2] = 0.25, var = 0.1875
    const uni = evaluateConventionalAmLab({
      waveform: 'pulse',
      pulseDutyCycle: duty,
      pulsePolarity: 'unipolar',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: ac,
      carrierHz: 3500,
      modulationIndex: mu,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      loadResistanceOhm: 1,
    });
    const expectedPt = 2 * (1 + 2 * mu * 0.25 + mu * mu * 0.25); // 2 * (1 + 0.4 + 0.16) = 3.12 W
    const expectedPsb = 2 * mu * mu * 0.1875; // 2 * 0.64 * 0.1875 = 0.24 W
    const expectedPcShifted = 2 * (1 + mu * 0.25) ** 2; // 2 * 1.44 = 2.88 W
    assert.equal(uni.power.zeroMeanFormulaValid, false);
    assert.ok(Math.abs(uni.power.totalPowerW - expectedPt) < 1e-6);
    assert.ok(Math.abs(uni.power.sidebandPowerW - expectedPsb) < 1e-6);
    assert.ok(Math.abs(uni.power.effectiveCarrierPowerW - expectedPcShifted) < 1e-6);
    assert.ok(Math.abs(uni.power.timeDomainTotalPowerW - expectedPt) < 0.02);
    assert.ok(Math.abs(uni.power.fftCarrierPowerW - expectedPcShifted) < 0.04);
    assert.ok(Math.abs(uni.power.fftSidebandPowerW - expectedPsb) < 0.02);
    // Unipolar envelope min = Ac = 2.0 V, max = Ac*(1+mu) = 3.6 V
    assert.ok(Math.abs(uni.envelopeMinSignedV - 2.0) < 1e-3);
    assert.ok(Math.abs(uni.envelopeMaxV - 3.6) < 1e-3);
  });

  it('8. Modulation index sweep (mu in [0, 2]) verifies efficiency landmarks and detector divergence above mu = 1', () => {
    const sweep = evaluateModulationIndexSweep({
      waveform: 'sinusoid',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      rcTimeMs: 0.85,
      loadResistanceOhm: 1.0,
      coherentPhaseErrorDeg: 0,
    });

    assert.equal(sweep.muAxis.length, 41);
    const idx1 = sweep.muAxis.indexOf(1);
    const idx2 = sweep.muAxis.indexOf(2);
    const idx15 = sweep.muAxis.indexOf(1.5);
    assert.ok(idx1 > 0 && idx2 > idx1 && idx15 > idx1);

    assert.ok(Math.abs(sweep.etaSinusoidPct[idx1] - 100 / 3) < 1e-6);
    assert.ok(Math.abs(sweep.etaSquarePct[idx1] - 50) < 1e-6);
    assert.ok(Math.abs(sweep.etaTrianglePct[idx1] - 25) < 1e-6);

    assert.ok(Math.abs(sweep.etaSinusoidPct[idx2] - 200 / 3) < 1e-6);
    assert.ok(Math.abs(sweep.etaSquarePct[idx2] - 80) < 1e-6);
    assert.ok(Math.abs(sweep.etaTrianglePct[idx2] - (400 / 7)) < 1e-6);

    // Above mu=1, envelope detector distortion jumps while coherent stays ~0% distortion and corr ~1
    assert.ok(sweep.envDistortionPct[idx15] > 25);
    assert.ok(sweep.cohDistortionPct[idx15] < 1);
    assert.ok(sweep.cohCorrelation[idx15] > 0.999);
    assert.ok(sweep.envCorrelation[idx2] < 0.9);
    assert.ok(sweep.envDistortionPct[idx2] > 45);
  });

  it('9. Load resistance R scales all power terms by 1/R while efficiency stays invariant', () => {
    const r1 = evaluateConventionalAmLab({
      waveform: 'square',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 0.75,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      loadResistanceOhm: 1,
    });
    const r50 = evaluateConventionalAmLab({
      waveform: 'square',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 0.75,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      loadResistanceOhm: 50,
    });
    assert.ok(Math.abs(r50.power.totalPowerW * 50 - r1.power.totalPowerW) < 1e-5);
    assert.ok(Math.abs(r50.power.fftTotalPowerW * 50 - r1.power.fftTotalPowerW) < 1e-4);
    assert.ok(Math.abs(r50.power.efficiencyPct - r1.power.efficiencyPct) < 1e-6);
  });

  it('10. Overmodulated Square & Triangle preserve linearity in Coherent detector; AWGN SNR tracks cos^2(phi)', () => {
    for (const waveform of ['square', 'triangle'] as const) {
      const over = evaluateConventionalAmLab({
        waveform,
        messageFreqHz: 128,
        messageAmpV: 1.0,
        carrierAmpV: 1.8,
        carrierHz: 3500,
        modulationIndex: 1.5,
        attenuationDb: 0,
        noiseRmsV: 0,
        rcTimeMs: 0.85,
        coherentPhaseErrorDeg: 0,
      });
      assert.equal(over.envelopeMetrics.hasInversionDistortion, true);
      assert.ok(over.envelopeMetrics.idealDistortionPct > 15, `${waveform} should distort in envelope detection`);
      assert.ok(over.coherentMetrics.correlation > 0.98, `${waveform} coherent corr=${over.coherentMetrics.correlation}`);
    }

    const snr0 = evaluateConventionalAmLab({
      waveform: 'sinusoid',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 1.0,
      attenuationDb: 0,
      noiseRmsV: 0.15,
      rcTimeMs: 0.85,
      coherentPhaseErrorDeg: 0,
    }).coherentMetrics.outputSnrDb;

    const snr60 = evaluateConventionalAmLab({
      waveform: 'sinusoid',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 1.0,
      attenuationDb: 0,
      noiseRmsV: 0.15,
      rcTimeMs: 0.85,
      coherentPhaseErrorDeg: 60,
    }).coherentMetrics.outputSnrDb;

    const snr90 = evaluateConventionalAmLab({
      waveform: 'sinusoid',
      messageFreqHz: 128,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 1.0,
      attenuationDb: 0,
      noiseRmsV: 0.15,
      rcTimeMs: 0.85,
      coherentPhaseErrorDeg: 90,
    }).coherentMetrics.outputSnrDb;

    const deltaDb = snr0 - snr60;
    assert.ok(deltaDb > 2.5 && deltaDb < 9.5, `Expected cos^2(60 deg) ~6 dB SNR drop, got ${deltaDb.toFixed(2)} dB`);
    assert.ok(snr90 < -30, `Expected quadrature null SNR < -30 dB at phi=90 deg, got ${snr90.toFixed(2)} dB`);
  });
});
