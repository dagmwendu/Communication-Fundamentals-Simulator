import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SUPERHET_LAB_PARAMS,
  MODULATION_META_MAP,
  MODULATION_ORDER,
  evaluateSuperhetLab,
  isDemodulatorCompatible,
} from './superhetLab';
import { computeSamplePowerW } from './fundamentals';

describe('Superheterodyne Receiver Lab DSP engine', () => {
  it('1-5. Verifies high-side/low-side LO, actual IF, and physical image frequency including out-of-range flag', () => {
    const high = evaluateSuperhetLab({
      tunedCarrierHz: 9000,
      ifFreqHz: 4000,
      injectionSide: 'high-side',
      loManualOffsetHz: 0,
    });
    assert.equal(high.stages.length, 6);
    assert.equal(high.loFreqHz, 13000);
    assert.equal(high.imageFreqRawHz, 17000);
    assert.equal(high.mixerDiffFreqHz, 4000);
    assert.equal(high.mixerSumFreqHz, 22000);
    assert.equal(high.lowSideImageOutOfRange, false);
    assert.equal(high.sidebandInvertedAtIf, true);

    const lowValid = evaluateSuperhetLab({
      tunedCarrierHz: 14000,
      ifFreqHz: 4000,
      injectionSide: 'low-side',
      loManualOffsetHz: 0,
    });
    assert.equal(lowValid.loFreqHz, 10000);
    assert.equal(lowValid.imageFreqRawHz, 6000);
    assert.equal(lowValid.mixerDiffFreqHz, 4000);
    assert.equal(lowValid.lowSideImageOutOfRange, false);
    assert.equal(lowValid.sidebandInvertedAtIf, false);

    const lowInvalid = evaluateSuperhetLab({
      tunedCarrierHz: 7000,
      ifFreqHz: 4000,
      injectionSide: 'low-side',
      loManualOffsetHz: 0,
    });
    assert.equal(lowInvalid.imageFreqRawHz, -1000);
    assert.equal(lowInvalid.lowSideImageOutOfRange, true);
  });

  it('6-7. Verifies mixer produces real sum/difference peaks and LO error shifts signal off fixed IF', () => {
    const tuned = evaluateSuperhetLab({
      tunedCarrierHz: 9000,
      ifFreqHz: 4000,
      injectionSide: 'high-side',
      loManualOffsetHz: 0,
      rfSelectivity: 0.95,
      loLeakageEnabled: true,
    });
    const mixStage = tuned.stages[2];
    const df = tuned.sampleRateHz / 4096;
    const diffBin = Math.round(4000 / df);
    const sumBin = Math.round(22000 / df);
    const leakBin = Math.round(13000 / df);

    assert.ok(mixStage.magV[diffBin] > 0.4, 'Expected mixer difference peak at 4 kHz');
    assert.ok(mixStage.magV[sumBin] > 0.4, 'Expected mixer sum peak at 22 kHz');
    assert.ok(mixStage.magV[leakBin] > 0.2, 'Expected LO leakage line at 13 kHz');

    const tunedNoAgc = evaluateSuperhetLab({
      tunedCarrierHz: 9000,
      ifFreqHz: 4000,
      injectionSide: 'high-side',
      loManualOffsetHz: 0,
      rfSelectivity: 0.95,
      agcEnabled: false,
    });
    const detuned = evaluateSuperhetLab({
      tunedCarrierHz: 9000,
      ifFreqHz: 4000,
      injectionSide: 'high-side',
      loManualOffsetHz: 1100,
      ifBandwidthHz: 900,
      rfSelectivity: 0.95,
      agcEnabled: false,
    });
    assert.equal(detuned.ifLandingErrorHz, 1100);
    const pTuned = computeSamplePowerW(tunedNoAgc.ifFilteredSamples);
    const pDetuned = computeSamplePowerW(detuned.ifFilteredSamples);
    assert.ok(pTuned > pDetuned * 20, 'Expected mistuned LO to fall outside fixed IF filter with AGC off');

    const detunedAgc = evaluateSuperhetLab({
      tunedCarrierHz: 9000,
      ifFreqHz: 4000,
      injectionSide: 'high-side',
      loManualOffsetHz: 1100,
      ifBandwidthHz: 900,
      rfSelectivity: 0.95,
      agcEnabled: true,
    });
    assert.ok(detunedAgc.agcAppliedGainDb > 10, 'Expected AGC to boost weak off-IF signal');
  });

  it('8. Verifies RF preselector selectivity and mistuning trade-offs', () => {
    const wide = evaluateSuperhetLab({
      tunedCarrierHz: 9000,
      ifFreqHz: 4000,
      injectionSide: 'high-side',
      rfSelectivity: 0.1,
      imageAmpV: 1.2,
    });
    const sharp = evaluateSuperhetLab({
      tunedCarrierHz: 9000,
      ifFreqHz: 4000,
      injectionSide: 'high-side',
      rfSelectivity: 0.95,
      imageAmpV: 1.2,
    });
    assert.ok(sharp.imageRejectionDb > wide.imageRejectionDb + 12);
    assert.ok(wide.measuredImageLeakageRatio > 0.25);
    assert.ok(sharp.outputSnrDb > wide.outputSnrDb + 5);

    const mistunedRf = evaluateSuperhetLab({
      tunedCarrierHz: 9000,
      rfTuneOffsetHz: 4500,
      rfSelectivity: 0.95,
    });
    assert.ok(mistunedRf.wantedPassbandLossDb > 6);
  });

  it('9. Verifies AGC feedback loop compresses fades & bursts and outputs control voltage', () => {
    const agcOn = evaluateSuperhetLab({
      agcEnabled: true,
      agcFadeDepthDb: 18,
      agcBurstDb: 10,
      agcAttackMs: 3,
      agcReleaseMs: 12,
    });
    const agcOff = evaluateSuperhetLab({
      agcEnabled: false,
      agcFadeDepthDb: 18,
      agcBurstDb: 10,
    });

    const fadeIdx = agcOn.agcTimeMs.findIndex((t) => t >= 24);
    const burstIdx = agcOn.agcTimeMs.findIndex((t) => t >= 38);
    const spanOn = Math.abs(agcOn.agcIfWithGainV[burstIdx] - agcOn.agcIfWithGainV[fadeIdx]);
    const spanOff = Math.abs(agcOff.agcIfNoGainV[burstIdx] - agcOff.agcIfNoGainV[fadeIdx]);
    assert.ok(spanOn < spanOff * 0.4, `Expected settled AGC ON swing (${spanOn.toFixed(2)}) << OFF (${spanOff.toFixed(2)})`);
    assert.ok(agcOn.agcControlVoltageV.some((v) => v > 2.5));
    assert.ok(agcOn.agcControlVoltageV.some((v) => v < 1.5));
  });

  it('10. Verifies all 6 modulation types and their supported demodulators recover real baseband from IF output', () => {
    for (const mod of MODULATION_ORDER) {
      const meta = MODULATION_META_MAP[mod];
      assert.ok(meta.supportedDemodulators.length >= 1);
      for (const demod of meta.supportedDemodulators) {
        assert.equal(isDemodulatorCompatible(mod, demod), true);
        const res = evaluateSuperhetLab({
          ...DEFAULT_SUPERHET_LAB_PARAMS,
          modulationType: mod,
          demodulatorId: demod,
          ifBandwidthHz: meta.recommendedIfBwHz,
          rfSelectivity: 0.92,
          adjacentAmpV: 0,
          imageAmpV: 0,
          noiseRmsV: 0.005,
        });
        assert.equal(res.isCompatible, true);
        assert.equal(res.stages.length, 6);
        assert.ok(Number.isFinite(res.outputSnrDb), `${mod}/${demod} SNR must be finite`);
        assert.ok(
          Math.abs(res.outputCorrelation) > 0.65,
          `Expected ${mod}/${demod} strong correlation, got ${res.outputCorrelation.toFixed(2)}`,
        );
        assert.ok(res.learnMoreTopicId.length > 0);
      }
    }
  });

  it('11. Verifies incompatible demodulators produce distorted / degraded outputs instead of fake recovery', () => {
    const fmEnv = evaluateSuperhetLab({
      modulationType: 'fm',
      demodulatorId: 'envelope',
      ifBandwidthHz: 2600,
      rfSelectivity: 0.95,
      adjacentAmpV: 0,
      imageAmpV: 0,
      noiseRmsV: 0.005,
    });
    assert.equal(fmEnv.isCompatible, false);
    assert.ok(fmEnv.demodWarning !== null);
    assert.ok(
      computeSamplePowerW(fmEnv.recoveredSamples) < computeSamplePowerW(fmEnv.messageSamples) * 0.25,
      'Envelope detector on constant-envelope FM should yield near-zero recovered signal',
    );

    const dsbEnv = evaluateSuperhetLab({
      modulationType: 'dsb-sc',
      demodulatorId: 'envelope',
      ifBandwidthHz: 1400,
      rfSelectivity: 0.95,
      adjacentAmpV: 0,
      imageAmpV: 0,
      noiseRmsV: 0.005,
    });
    assert.equal(dsbEnv.isCompatible, false);
    assert.ok(
      Math.abs(dsbEnv.outputCorrelation) < 0.35,
      `Envelope detector on DSB-SC should distort (|r| < 0.35), got ${dsbEnv.outputCorrelation.toFixed(2)}`,
    );

    const dsbQuad = evaluateSuperhetLab({
      modulationType: 'dsb-sc',
      demodulatorId: 'coherent',
      detPhaseErrDeg: 90,
      ifBandwidthHz: 1400,
      rfSelectivity: 0.95,
      adjacentAmpV: 0,
      imageAmpV: 0,
      noiseRmsV: 0.005,
    });
    assert.ok(
      computeSamplePowerW(dsbQuad.recoveredSamples) < computeSamplePowerW(dsbQuad.messageSamples) * 0.08,
      'Coherent DSB-SC at 90 deg phase error should null out',
    );
  });

  it('12. Verifies IF bandwidth and noise propagate directly into recovered demodulator output', () => {
    const clean = evaluateSuperhetLab({
      ...DEFAULT_SUPERHET_LAB_PARAMS,
      rfSelectivity: 0.95,
      noiseRmsV: 0.005,
    });
    const noisy = evaluateSuperhetLab({
      ...DEFAULT_SUPERHET_LAB_PARAMS,
      rfSelectivity: 0.95,
      noiseRmsV: 0.8,
    });
    assert.ok(clean.outputSnrDb > noisy.outputSnrDb + 5);

    const triWide = evaluateSuperhetLab({
      sourceKind: 'triangle',
      messageFreqHz: 320,
      ifBandwidthHz: 2400,
      audioLpfCutoffHz: 2200,
      rfSelectivity: 0.95,
      adjacentAmpV: 0,
      imageAmpV: 0,
      noiseRmsV: 0.002,
    });
    const triNarrow = evaluateSuperhetLab({
      sourceKind: 'triangle',
      messageFreqHz: 320,
      ifBandwidthHz: 460,
      ifFilterOrder: 8,
      audioLpfCutoffHz: 2200,
      rfSelectivity: 0.95,
      adjacentAmpV: 0,
      imageAmpV: 0,
      noiseRmsV: 0.002,
    });
    assert.ok(triWide.outputSnrDb > triNarrow.outputSnrDb + 5);
  });
});
