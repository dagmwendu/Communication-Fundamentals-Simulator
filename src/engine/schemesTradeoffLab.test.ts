import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_TRADEOFF_PARAMS,
  INTERACTIVE_EXPERIMENTS,
  PRESET_DEFINITIONS,
  evaluateTradeoffLab,
  getPresetById,
  type TradeoffLabParams,
} from './schemesTradeoffLab';

function makeParams(patch: Partial<TradeoffLabParams> = {}): TradeoffLabParams {
  return {
    ...DEFAULT_TRADEOFF_PARAMS,
    ...patch,
    requirements: {
      ...DEFAULT_TRADEOFF_PARAMS.requirements,
      ...(patch.requirements ?? {}),
    },
    weights: {
      ...DEFAULT_TRADEOFF_PARAMS.weights,
      ...(patch.weights ?? {}),
    },
  };
}

describe('Comparing the Schemes 6-Scheme Trade-Off Laboratory DSP Engine', () => {
  it('1 & 2. Evaluates all 6 schemes with exact AM bandwidth/power and DSB-SC 100% sideband power', () => {
    const res = evaluateTradeoffLab(
      makeParams({
        messageKind: 'sinusoid',
        messageBwHz: 5000,
        messageToneHz: 1500,
        amModIndexMu: 0.8,
        txPowerWatts: 10,
        paMode: 'linear',
        availableChannelBwKhz: 100,
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        freqSelectiveTiltDb: 0,
        aciEnabled: false,
        loPhaseErrorDeg: 0,
        loFreqOffsetHz: 0,
      }),
    );

    assert.equal(res.schemes.length, 6);
    const am = res.schemes.find((s) => s.id === 'AM')!;
    const dsb = res.schemes.find((s) => s.id === 'DSB-SC')!;
    assert.ok(Math.abs(am.occupiedBwKhz - 10.0) < 0.1);
    assert.ok(Math.abs(dsb.occupiedBwKhz - 10.0) < 0.1);

    // Sinusoid AM info efficiency = mu^2 / (2 + mu^2) = 0.64 / 2.64 = 24.24%
    const expectedEta = (100 * 0.64) / 2.64;
    assert.ok(Math.abs(am.infoBearingPowerPct - expectedEta) < 1.5);
    assert.ok(Math.abs(dsb.infoBearingPowerPct - 100) < 0.5);
    assert.ok(Math.abs(am.txAvgPowerW - 10) < 0.2);
    assert.ok(Math.abs(dsb.txAvgPowerW - 10) < 0.2);
  });

  it('3 & 4. Verifies SSB single-sideband width W and VSB complementary condition H(fc+f)+H(fc-f) ≈ 1', () => {
    const res = evaluateTradeoffLab(
      makeParams({
        messageKind: 'multi-tone',
        messageBwHz: 8000,
        vsbVestigeFrac: 0.25,
        vsbResidualCarrier: 0,
        vsbSymmetryError: 0,
        ssbPracticalTransitionFrac: 0.02,
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        freqSelectiveTiltDb: 0,
        paMode: 'linear',
      }),
    );

    const ssb = res.schemes.find((s) => s.id === 'SSB-SC')!;
    const vsb = res.schemes.find((s) => s.id === 'VSB')!;
    assert.ok(Math.abs(ssb.occupiedBwKhz - 8.0) < 0.1);
    assert.ok(Math.abs(vsb.occupiedBwKhz - 10.0) < 0.1);
    assert.ok(ssb.measured99BwKhz < res.schemes.find((s) => s.id === 'DSB-SC')!.measured99BwKhz * 0.72);

    assert.ok(res.vsbFilter.maxComplementDeviation < 0.02);

    // Injecting complementary asymmetry breaks H(fc+f)+H(fc-f)=1 and reduces VSB fidelity
    const skewed = evaluateTradeoffLab(
      makeParams({
        messageKind: 'multi-tone',
        messageBwHz: 8000,
        vsbVestigeFrac: 0.25,
        vsbResidualCarrier: 0,
        vsbSymmetryError: 0.32,
        fadingDepthPct: 0,
        paMode: 'linear',
      }),
    );
    assert.ok(skewed.vsbFilter.maxComplementDeviation > 0.2);
    const vsbClean = res.schemes.find((s) => s.id === 'VSB')!;
    const vsbSkew = skewed.schemes.find((s) => s.id === 'VSB')!;
    assert.ok(vsbSkew.measuredOutputSnrDb < vsbClean.measuredOutputSnrDb);
  });

  it('5 & 6. Verifies FM Carson bandwidth and PM frequency deviation via actual derivative dm/dt', () => {
    const resLowF = evaluateTradeoffLab(
      makeParams({
        messageKind: 'sinusoid',
        messageBwHz: 6000,
        messageToneHz: 1500,
        messageAmpV: 1.0,
        fmKfHzPerV: 6000,
        pmKpRadPerV: 2.0,
        fmBandOption: 'wideband',
      }),
    );
    const resHighF = evaluateTradeoffLab(
      makeParams({
        messageKind: 'sinusoid',
        messageBwHz: 6000,
        messageToneHz: 4500,
        messageAmpV: 1.0,
        fmKfHzPerV: 6000,
        pmKpRadPerV: 2.0,
        fmBandOption: 'wideband',
      }),
    );

    const fmLow = resLowF.schemes.find((s) => s.id === 'FM')!;
    const fmHigh = resHighF.schemes.find((s) => s.id === 'FM')!;
    const pmLow = resLowF.schemes.find((s) => s.id === 'PM')!;
    const pmHigh = resHighF.schemes.find((s) => s.id === 'PM')!;

    // FM peak deviation stays kf*Am = 6 kHz; beta drops from 4.0 to 1.33
    assert.ok(Math.abs(fmLow.fmPeakDevKhz - 6.0) < 0.05);
    assert.ok(Math.abs(fmHigh.fmPeakDevKhz - 6.0) < 0.05);
    assert.ok(fmHigh.fmBeta < fmLow.fmBeta * 0.5);
    assert.ok(Math.abs(fmLow.occupiedBwKhz - 2 * (6 + 6)) < 0.1);

    // PM beta_p stays kp*Am = 2.0 rad; Δf_PM = βp * fm rises 3x from ~3 kHz to ~9 kHz
    assert.ok(Math.abs(pmLow.pmBetaRad - 2.0) < 0.05);
    assert.ok(Math.abs(pmHigh.pmBetaRad - 2.0) < 0.05);
    assert.ok(Math.abs(pmLow.pmPeakDevKhz - 3.0) < 0.3);
    assert.ok(Math.abs(pmHigh.pmPeakDevKhz - 9.0) < 0.8);
    assert.ok(pmHigh.occupiedBwKhz > pmLow.occupiedBwKhz + 8.0);
  });

  it('7, 8 & 9. Tests AM overmodulation, coherent LO phase error, and SSB frequency offset', () => {
    const clean = evaluateTradeoffLab(
      makeParams({
        messageKind: 'triangle',
        amModIndexMu: 0.8,
        inputSnrDb: 30,
        paMode: 'linear',
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        freqSelectiveTiltDb: 0,
        loPhaseErrorDeg: 0,
        loFreqOffsetHz: 0,
        availableChannelBwKhz: 100,
      }),
    );
    const overmod = evaluateTradeoffLab(
      makeParams({
        messageKind: 'triangle',
        amModIndexMu: 1.35,
        inputSnrDb: 30,
        paMode: 'linear',
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        freqSelectiveTiltDb: 0,
        loPhaseErrorDeg: 0,
        loFreqOffsetHz: 0,
        availableChannelBwKhz: 100,
      }),
    );
    const amClean = clean.schemes.find((s) => s.id === 'AM')!;
    const amOver = overmod.schemes.find((s) => s.id === 'AM')!;
    assert.equal(amOver.amOvermodulated, true);
    assert.ok(amOver.measuredOutputSnrDb < amClean.measuredOutputSnrDb - 6);

    const syncErr = evaluateTradeoffLab(
      makeParams({
        messageKind: 'triangle',
        inputSnrDb: 28,
        paMode: 'linear',
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        freqSelectiveTiltDb: 0,
        loPhaseErrorDeg: 50,
        loFreqOffsetHz: 60,
        availableChannelBwKhz: 200,
      }),
    );
    const dsbSync = syncErr.schemes.find((s) => s.id === 'DSB-SC')!;
    const ssbSync = syncErr.schemes.find((s) => s.id === 'SSB-SC')!;
    const fmSync = syncErr.schemes.find((s) => s.id === 'FM')!;
    const amSync = syncErr.schemes.find((s) => s.id === 'AM')!;
    assert.ok(dsbSync.measuredOutputSnrDb < 8);
    assert.ok(ssbSync.measuredOutputSnrDb < 8);
    assert.ok(fmSync.measuredOutputSnrDb > 25);
    assert.ok(amSync.measuredOutputSnrDb > 18);
  });

  it('10, 11, 12 & 13. Tests fairness normalization, equal-BW clamping, saturating PA, and noise basis consequences', () => {
    const narrowEqualBw = evaluateTradeoffLab(
      makeParams({
        messageKind: 'sinusoid',
        messageBwHz: 5000,
        messageToneHz: 1500,
        fmKfHzPerV: 25000,
        availableChannelBwKhz: 12,
        txNormMode: 'equal-bw',
        paMode: 'linear',
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
      }),
    );
    const fmNarrow = narrowEqualBw.schemes.find((s) => s.id === 'FM')!;
    // Under equal-bw 12 kHz for W=5 kHz, FM deviation caps at 1 kHz (BT <= 12 kHz)
    assert.ok(fmNarrow.fmPeakDevKhz <= 1.05);

    const equalAvg = evaluateTradeoffLab(
      makeParams({
        messageKind: 'sinusoid',
        txNormMode: 'equal-avg-power',
        noiseBasis: 'same-n0',
        paMode: 'linear',
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        availableChannelBwKhz: 200,
      }),
    );
    const equalPeak = evaluateTradeoffLab(
      makeParams({
        messageKind: 'sinusoid',
        txNormMode: 'equal-peak-amp',
        noiseBasis: 'same-n0',
        paMode: 'linear',
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        availableChannelBwKhz: 200,
      }),
    );
    const fmAvg = equalAvg.schemes.find((s) => s.id === 'FM')!;
    const fmPeak = equalPeak.schemes.find((s) => s.id === 'FM')!;
    const amAvg = equalAvg.schemes.find((s) => s.id === 'AM')!;
    const amPeak = equalPeak.schemes.find((s) => s.id === 'AM')!;
    // Under equal peak amplitude, constant-envelope FM gets higher average TX power than envelope-varying AM
    assert.ok(fmPeak.txAvgPowerW > amPeak.txAvgPowerW);
    assert.ok(Math.abs(fmAvg.txAvgPowerW - amAvg.txAvgPowerW) < 0.3);

    const sameN0 = evaluateTradeoffLab(
      makeParams({
        messageKind: 'multi-tone',
        txNormMode: 'equal-avg-power',
        noiseBasis: 'same-n0',
        paMode: 'linear',
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        availableChannelBwKhz: 200,
      }),
    );
    const sameNoisePwr = evaluateTradeoffLab(
      makeParams({
        messageKind: 'multi-tone',
        txNormMode: 'equal-avg-power',
        noiseBasis: 'same-noise-power',
        paMode: 'linear',
        fadingDepthPct: 0,
        ampNoisePct: 0,
        impulseNoisePct: 0,
        availableChannelBwKhz: 200,
      }),
    );
    // Same-noise-power isolates baseband modulation advantage without wider-RF-band noise penalty
    const fmSameN0 = sameN0.schemes.find((s) => s.id === 'FM')!;
    const fmSamePwr = sameNoisePwr.schemes.find((s) => s.id === 'FM')!;
    assert.ok(fmSamePwr.preDetectionCnrDb >= fmSameN0.preDetectionCnrDb);

    const satPa = evaluateTradeoffLab(
      makeParams({
        messageKind: 'multi-tone',
        paMode: 'saturating',
        paBackoffDb: 0,
        inputSnrDb: 30,
        fadingDepthPct: 0,
        availableChannelBwKhz: 200,
      }),
    );
    const fmSat = satPa.schemes.find((s) => s.id === 'FM')!;
    const pmSat = satPa.schemes.find((s) => s.id === 'PM')!;
    const amSat = satPa.schemes.find((s) => s.id === 'AM')!;
    assert.equal(fmSat.constantEnvelope, true);
    assert.equal(pmSat.constantEnvelope, true);
    assert.ok(fmSat.paClippingDistortionPct < 1.0);
    assert.ok(amSat.paClippingDistortionPct > 3.0);
  });

  it('14 & 15. Every application preset produces distinct tradeoffs and all 8 experiments mutate outputs consistently', () => {
    const winners = new Set<string>();
    for (const preset of PRESET_DEFINITIONS) {
      const res = evaluateTradeoffLab({
        useCase: preset.id,
        ...preset.params,
      });
      winners.add(res.bestCandidateId);
      assert.equal(res.schemes.length, 6);
    }

    // No single permanently best modulation scheme across all 7 presets!
    assert.ok(winners.size >= 4);

    // Check specific domain expectations
    const mwPreset = getPresetById('am-mw');
    const mwRes = evaluateTradeoffLab({ useCase: 'am-mw', ...mwPreset.params });
    assert.equal(mwRes.bestCandidateId, 'AM');

    const hfPreset = getPresetById('hf-voice');
    const hfRes = evaluateTradeoffLab({ useCase: 'hf-voice', ...hfPreset.params });
    assert.equal(hfRes.bestCandidateId, 'SSB-SC');

    const fmPreset = getPresetById('broadcast-music');
    const fmRes = evaluateTradeoffLab({ useCase: 'broadcast-music', ...fmPreset.params });
    assert.equal(fmRes.bestCandidateId, 'FM');

    const tvPreset = getPresetById('tv-video');
    const tvRes = evaluateTradeoffLab({ useCase: 'tv-video', ...tvPreset.params });
    assert.ok(['VSB', 'AM'].includes(tvRes.bestCandidateId));

    const dsbPreset = getPresetById('dsb-subcarrier');
    const dsbRes = evaluateTradeoffLab({ useCase: 'dsb-subcarrier', ...dsbPreset.params });
    assert.equal(dsbRes.schemes.find((s) => s.id === 'DSB-SC')!.requirementsMet, true);

    const pmPreset = getPresetById('pm-telemetry');
    const pmRes = evaluateTradeoffLab({ useCase: 'pm-telemetry', ...pmPreset.params });
    assert.ok(['PM', 'FM'].includes(pmRes.bestCandidateId));

    const emergencyPreset = getPresetById('emergency-2way');
    const emergencyRes = evaluateTradeoffLab({ useCase: 'emergency-2way', ...emergencyPreset.params });
    assert.ok(['FM', 'PM'].includes(emergencyRes.bestCandidateId));

    // Squeezing Broadcast FM channel BW from 200 kHz to 32 kHz flips FM to Bandwidth-Constrained!
    const squeezedFm = evaluateTradeoffLab({
      useCase: 'broadcast-music',
      ...fmPreset.params,
      availableChannelBwKhz: 32,
      requirements: { ...fmPreset.params.requirements, maxRfBandwidthKhz: 32 },
    });
    assert.equal(squeezedFm.schemes.find((s) => s.id === 'FM')!.exceedsChannelBw, true);
    assert.notEqual(squeezedFm.bestCandidateId, 'FM');

    // Priority weights change ranking without changing physical bandwidth/SNR measurements
    const wPowerFocus = evaluateTradeoffLab({
      useCase: 'am-mw',
      ...mwPreset.params,
      weights: { bandwidth: 10, power: 10, noise: 1, rxSimplicity: 1, fidelity: 1 },
      requirements: { ...mwPreset.params.requirements, syncAvailable: true, maxRxComplexity: 10 },
    });
    assert.notEqual(wPowerFocus.bestCandidateId, 'AM');
    assert.ok(
      Math.abs(
        wPowerFocus.schemes.find((s) => s.id === 'AM')!.occupiedBwKhz -
          mwRes.schemes.find((s) => s.id === 'AM')!.occupiedBwKhz,
      ) < 1e-6,
    );

    // Run all 8 interactive experiments without NaN/errors
    for (const exp of INTERACTIVE_EXPERIMENTS) {
      const nextParams = exp.applyPatch(DEFAULT_TRADEOFF_PARAMS);
      const expRes = evaluateTradeoffLab(nextParams);
      for (const s of expRes.schemes) {
        assert.ok(Number.isFinite(s.measuredOutputSnrDb));
        assert.ok(Number.isFinite(s.occupiedBwKhz));
        assert.ok(Number.isFinite(s.weightedScore));
      }
    }
  });
});
