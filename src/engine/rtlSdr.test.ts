import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANTENNA_PROFILES,
  buildSyntheticRfIq,
  computeComplexWindowedSpectrum,
  computeDipoleMetrics,
  computeVswrMetrics,
  demodulateIqToStereoAudio,
  designWindowedSincLowpass,
  evaluateRtlSdrChain,
  isCellularBandHz,
  SPEED_OF_LIGHT_MPS,
} from './rtlSdr';
import {
  checkWebUsbPreflight,
  classifyUsbError,
  isValidRtlSampleRateHz,
  snapToNearestDiscreteGain,
} from './rtlSdrWebUsb';
import { decodeBridgeBinaryFrame } from './rtlSdrBridge';

describe('RTL-SDR Real Hardware & Synthetic SDR Lab Engine', () => {
  it('enforces receive-only spectrum lock on cellular bands and produces strictly zero demod/audio', () => {
    assert.equal(isCellularBandHz(945_000_000), true);
    assert.equal(isCellularBandHz(880_000_000), true);
    assert.equal(isCellularBandHz(98_100_000), false);
    assert.equal(isCellularBandHz(118_400_000), false);

    const res = evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: 945_000_000,
      tuningOffsetHz: 0,
      sampleRateHz: 2_048_000,
      gainDb: 28,
      scheme: 'WBFM',
      syntheticParams: {
        scenarioId: 'cellular_band',
        centerFreqHz: 945_000_000,
        sampleRateHz: 2_048_000,
        gainDb: 28,
        carrierAmplitude: 0.7,
        messageFreqHz: 440,
        waveformKind: 'sinusoid',
        fmDevHz: 75_000,
        amDepth: 0.65,
        stereoPilotEnabled: false,
        snrDb: 25,
        interferenceDb: -8,
        interferenceSpacingHz: 550_000,
        driftHz: 0,
        multipathGain: 0,
        imdDrive: 0,
        adcBitDepth: 8,
        antennaFactor: 1.0,
      },
    });

    assert.equal(res.cellularLocked, true);
    assert.equal(res.effectiveScheme, 'SPECTRUM_ONLY');
    assert.equal(res.stages.length, 9);
    assert.equal(res.squelchOpen, false);

    let energy = 0;
    for (let i = 0; i < res.audioAfterFilterSamples.length; i++) {
      energy +=
        Math.abs(res.demodBeforeFilterSamples[i]) +
        Math.abs(res.audioAfterFilterSamples[i]) +
        Math.abs(res.audioLeftSamples[i]) +
        Math.abs(res.audioRightSamples[i]);
    }
    assert.equal(energy, 0, 'Cellular demodulator and audio buffers must remain strictly zero');

    const synthCell = buildSyntheticRfIq({
      scenarioId: 'cellular_band',
      centerFreqHz: 945_000_000,
      sampleRateHz: 2_048_000,
      gainDb: 28,
      carrierAmplitude: 0.65,
      messageFreqHz: 440,
      waveformKind: 'sinusoid',
      fmDevHz: 75_000,
      amDepth: 0.65,
      stereoPilotEnabled: false,
      snrDb: 25,
      interferenceDb: -8,
      interferenceSpacingHz: 550_000,
      driftHz: 0,
      multipathGain: 0,
      imdDrive: 0,
      adcBitDepth: 8,
      antennaFactor: 1.0,
      frameTick: 1,
      numComplexSamples: 8192,
    });
    const audio = demodulateIqToStereoAudio(
      synthCell.iqUint8,
      2_048_000,
      0,
      'SPECTRUM_ONLY',
      true,
    );
    let audioSum = 0;
    for (let i = 0; i < audio.left.length; i++) {
      audioSum += Math.abs(audio.left[i]) + Math.abs(audio.right[i]);
    }
    assert.equal(audioSum, 0);
  });

  it('never fakes Live hardware data when liveIqInterleaved is absent', () => {
    const res = evaluateRtlSdrChain({
      sourceMode: 'live',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'WBFM',
      liveIqInterleaved: null,
    });
    assert.equal(res.sourceMode, 'live');
    assert.equal(res.hasLiveData, false);
    assert.equal(res.estimatedSnrDb, 0);
    assert.equal(res.occupiedBwHz, 0);
  });

  it('computes exact wavelength, total L=λ/2 and arm L=λ/4 dipole lengths, and VSWR physics', () => {
    const fMHz = 100;
    const expectedLambda = SPEED_OF_LIGHT_MPS / (fMHz * 1e6);
    const dip = computeDipoleMetrics(fMHz, 0.95);
    assert.ok(Math.abs(dip.wavelengthMeters - expectedLambda) < 1e-6);
    assert.ok(Math.abs(dip.freeSpaceTotalMeters - expectedLambda / 2) < 1e-6);
    assert.ok(Math.abs(dip.freeSpaceArmMeters - expectedLambda / 4) < 1e-6);
    assert.ok(Math.abs(dip.practicalTotalMeters - (expectedLambda / 2) * 0.95) < 1e-6);
    assert.ok(Math.abs(dip.practicalArmMeters - (expectedLambda / 4) * 0.95) < 1e-6);

    const matched = computeVswrMetrics(1.0);
    assert.equal(matched.reflectionCoeff, 0);
    assert.equal(matched.mismatchLossDb, 0);

    const vswr3 = computeVswrMetrics(3.0);
    assert.ok(Math.abs(vswr3.reflectionCoeff - 0.5) < 1e-6);
    assert.ok(Math.abs(vswr3.mismatchLossDb - 1.249387) < 0.005);
    assert.ok(Math.abs(vswr3.deliveredPowerPct - 75.0) < 0.1);
    assert.ok(ANTENNA_PROFILES.length >= 4);
  });

  it('verifies WBFM mono discriminator deviation, Carson bandwidth, and stereo 19 kHz pilot + 38 kHz L−R phase error', () => {
    const monoRes = evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: 99_500_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'WBFM',
      syntheticParams: {
        scenarioId: 'fm_mono',
        centerFreqHz: 99_500_000,
        sampleRateHz: 1_024_000,
        gainDb: 28,
        carrierAmplitude: 0.72,
        messageFreqHz: 600,
        waveformKind: 'sinusoid',
        fmDevHz: 75_000,
        amDepth: 0.65,
        stereoPilotEnabled: false,
        snrDb: 34,
        interferenceDb: -60,
        interferenceSpacingHz: 350_000,
        driftHz: 0,
        multipathGain: 0,
        imdDrive: 0,
        adcBitDepth: 8,
        antennaFactor: 1.0,
      },
      frameTick: 2,
    });
    assert.equal(monoRes.pilotDetected, false);
    assert.ok(monoRes.peakDeviationHz > 45_000 && monoRes.peakDeviationHz < 105_000);
    assert.ok(monoRes.carsonBwHz >= 170_000);
    assert.ok(monoRes.occupiedBwHz > 90_000, `Expected wideband occupied BW, got ${monoRes.occupiedBwHz}`);

    const stereo0Deg = evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'WBFM',
      stereoDecodeMode: 'stereo',
      pilotPhaseErrorDeg: 0,
      syntheticParams: {
        scenarioId: 'fm_stereo',
        centerFreqHz: 98_100_000,
        sampleRateHz: 1_024_000,
        gainDb: 28,
        carrierAmplitude: 0.72,
        messageFreqHz: 440,
        waveformKind: 'sum_of_tones',
        fmDevHz: 75_000,
        amDepth: 0.65,
        stereoPilotEnabled: true,
        snrDb: 36,
        interferenceDb: -60,
        interferenceSpacingHz: 350_000,
        driftHz: 0,
        multipathGain: 0,
        imdDrive: 0,
        adcBitDepth: 8,
        antennaFactor: 1.0,
      },
      frameTick: 3,
    });
    assert.equal(stereo0Deg.pilotDetected, true, '19 kHz stereo pilot must be detected natively in decimated MPX');
    assert.ok(stereo0Deg.decimatedRateHz >= 240_000, 'WBFM decimated rate must preserve full 0–57 kHz MPX');
    assert.ok(Math.abs(stereo0Deg.stereoChannelGainFactor - 1.0) < 1e-5);

    const stereo90Deg = evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'WBFM',
      stereoDecodeMode: 'stereo',
      pilotPhaseErrorDeg: 90,
      syntheticParams: {
        scenarioId: 'fm_stereo',
        centerFreqHz: 98_100_000,
        sampleRateHz: 1_024_000,
        gainDb: 28,
        carrierAmplitude: 0.72,
        messageFreqHz: 440,
        waveformKind: 'sum_of_tones',
        fmDevHz: 75_000,
        amDepth: 0.65,
        stereoPilotEnabled: true,
        snrDb: 36,
        interferenceDb: -60,
        interferenceSpacingHz: 350_000,
        driftHz: 0,
        multipathGain: 0,
        imdDrive: 0,
        adcBitDepth: 8,
        antennaFactor: 1.0,
      },
      frameTick: 3,
    });
    assert.ok(Math.abs(stereo90Deg.stereoChannelGainFactor) < 1e-4, '90° coherent phase error must null L−R separation');
  });

  it('verifies NFM, AM envelope vs synchronous frequency error, and no de-emphasis on AM', () => {
    const nfmRes = evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: 145_500_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'NFM',
      nfmDeviationHz: 5_000,
      syntheticParams: {
        scenarioId: 'nfm',
        centerFreqHz: 145_500_000,
        sampleRateHz: 1_024_000,
        gainDb: 28,
        carrierAmplitude: 0.7,
        messageFreqHz: 780,
        waveformKind: 'sinusoid',
        fmDevHz: 5_000,
        amDepth: 0.65,
        stereoPilotEnabled: false,
        snrDb: 30,
        interferenceDb: -60,
        interferenceSpacingHz: 50_000,
        driftHz: 0,
        multipathGain: 0,
        imdDrive: 0,
        adcBitDepth: 8,
        antennaFactor: 1.0,
      },
      frameTick: 1,
    });
    assert.equal(nfmRes.effectiveScheme, 'NFM');
    assert.ok(nfmRes.peakDeviationHz > 2_000 && nfmRes.peakDeviationHz < 10_000);
    assert.ok(nfmRes.occupiedBwHz < 40_000, 'NFM occupied BW should remain narrow');

    const amEnv = evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: 118_400_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'AM',
      amDemodMethod: 'envelope',
      deemphasisProfile: '75us', // requested, but engine MUST disable de-emphasis on AM!
      syntheticParams: {
        scenarioId: 'am_airband',
        centerFreqHz: 118_400_000,
        sampleRateHz: 1_024_000,
        gainDb: 28,
        carrierAmplitude: 0.7,
        messageFreqHz: 620,
        waveformKind: 'sinusoid',
        fmDevHz: 5_000,
        amDepth: 0.68,
        stereoPilotEnabled: false,
        snrDb: 30,
        interferenceDb: -60,
        interferenceSpacingHz: -220_000,
        driftHz: 0,
        multipathGain: 0,
        imdDrive: 0,
        adcBitDepth: 8,
        antennaFactor: 1.0,
      },
      frameTick: 2,
    });
    assert.equal(amEnv.effectiveScheme, 'AM');
    assert.equal(amEnv.deemphasisApplied, 'off', 'De-emphasis must NEVER be applied to AM demodulation');
    assert.ok(amEnv.amModDepth > 0.45 && amEnv.amModDepth < 0.95, `Measured AM depth=${amEnv.amModDepth}`);
  });

  it('verifies DDC NCO frequency translation, FIR anti-aliasing filter, FFT window ENBW & noise-only baseline', () => {
    // 1. FIR anti-aliasing design
    const fir = designWindowedSincLowpass(1_024_000, 100_000, 49);
    assert.equal(fir.taps.length, 49);
    assert.equal(fir.groupDelaySamples, 24);
    const dcIdx = 0;
    const stopIdx = fir.magnitudeDb.length - 1;
    assert.ok(fir.magnitudeDb[dcIdx] > -0.5, 'FIR passband DC gain must be ~0 dB');
    assert.ok(fir.magnitudeDb[stopIdx] < -35, 'FIR stopband must attenuate >35 dB');

    // 2. DDC NCO tunes an off-center carrier at +250 kHz back to 0 Hz
    const offRes = evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 260_000,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'WBFM',
      syntheticParams: {
        scenarioId: 'adjacent_channel',
        centerFreqHz: 98_100_000,
        sampleRateHz: 1_024_000,
        gainDb: 28,
        carrierAmplitude: 0.5,
        messageFreqHz: 440,
        waveformKind: 'sinusoid',
        fmDevHz: 45_000,
        amDepth: 0.65,
        stereoPilotEnabled: false,
        snrDb: 30,
        interferenceDb: 3,
        interferenceSpacingHz: 260_000,
        driftHz: 0,
        multipathGain: 0,
        imdDrive: 0,
        adcBitDepth: 8,
        antennaFactor: 1.0,
      },
      frameTick: 1,
    });
    assert.equal(offRes.tunedFreqHz, 98_360_000);
    assert.ok(offRes.estimatedSnrDb > 8, 'Tuning NCO onto adjacent station at +260 kHz must yield strong SNR');

    // 3. Noise-only baseline
    const noiseRes = evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'WBFM',
      syntheticParams: {
        scenarioId: 'noise_only',
        centerFreqHz: 98_100_000,
        sampleRateHz: 1_024_000,
        gainDb: 28,
        carrierAmplitude: 0,
        messageFreqHz: 440,
        waveformKind: 'sinusoid',
        fmDevHz: 75_000,
        amDepth: 0.65,
        stereoPilotEnabled: false,
        snrDb: 0,
        interferenceDb: -60,
        interferenceSpacingHz: 300_000,
        driftHz: 0,
        multipathGain: 0,
        imdDrive: 0,
        adcBitDepth: 8,
        antennaFactor: 1.0,
      },
      frameTick: 4,
    });
    assert.ok(noiseRes.estimatedSnrDb < 3.5, 'Noise-only baseline should report near-zero SNR');
    assert.ok(noiseRes.noiseFloorDbFS < -30);

    // 4. Windowed complex FFT scaling: unit complex sinusoid peaks near 0 dBFS & Blackman ENBW > Rect ENBW
    const n = 2048;
    const re = new Float32Array(n);
    const im = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const ang = (2 * Math.PI * 128 * k) / n;
      re[k] = Math.cos(ang);
      im[k] = Math.sin(ang);
    }
    const specRect = computeComplexWindowedSpectrum(re, im, 1_024_000, n, 'rectangular');
    const specBlack = computeComplexWindowedSpectrum(re, im, 1_024_000, n, 'blackman');
    assert.ok(Math.max(...specRect.magDbFS) > -0.2);
    assert.ok(specBlack.windowMetrics.enbwBins > specRect.windowMetrics.enbwBins);
  });

  it('validates WebUSB Permissions-Policy classification, all error classes, gains/sample rates, and Bridge binary framing', () => {
    const policyPreflight = checkWebUsbPreflight({
      hasWindow: true,
      isSecureContext: true,
      hasUsb: true,
      isEmbeddedIframe: true,
      policyAllowsUsb: false,
    });
    assert.equal(policyPreflight.supported, false);
    assert.equal(policyPreflight.diagnosticError?.code, 'USB_POLICY_BLOCKED');
    assert.equal(policyPreflight.diagnosticError?.headline, 'USB ACCESS BLOCKED BY THE HOST ENVIRONMENT');

    const caughtPolicy = classifyUsbError(
      new Error('SecurityError: Failed to execute requestDevice on USB: Access to the feature "usb" is disallowed by permissions policy.'),
      { phase: 'requestDevice', isEmbeddedIframe: true },
    );
    assert.equal(caughtPolicy.code, 'USB_POLICY_BLOCKED');
    assert.equal(caughtPolicy.headline, 'USB ACCESS BLOCKED BY THE HOST ENVIRONMENT');

    const claimedErr = classifyUsbError(new Error('Unable to claim interface 0: access denied'), { phase: 'open' });
    assert.equal(claimedErr.code, 'INTERFACE_CLAIMED');

    assert.equal(isValidRtlSampleRateHz(1_024_000), true);
    assert.equal(isValidRtlSampleRateHz(500_000), false);
    assert.equal(snapToNearestDiscreteGain(27.5), 28.0);

    // Pack and decode IQB1 binary bridge frame (28 byte header + 4 bytes payload)
    const frameBuf = new ArrayBuffer(32);
    const dv = new DataView(frameBuf);
    dv.setUint8(0, 'I'.charCodeAt(0));
    dv.setUint8(1, 'Q'.charCodeAt(0));
    dv.setUint8(2, 'B'.charCodeAt(0));
    dv.setUint8(3, '1'.charCodeAt(0));
    dv.setUint32(4, 42, true);
    dv.setUint32(8, 0b101, true); // overflow + clipping
    dv.setUint32(12, 98_100_000, true);
    dv.setUint32(16, 0, true);
    dv.setUint32(20, 1_024_000, true);
    dv.setUint32(24, 3, true);
    dv.setUint8(28, 128);
    dv.setUint8(29, 255);
    dv.setUint8(30, 0);
    dv.setUint8(31, 127);

    const decoded = decodeBridgeBinaryFrame(frameBuf);
    assert.equal(decoded.seq, 42);
    assert.equal(decoded.overflowOrDropped, true);
    assert.equal(decoded.clippingFlag, true);
    assert.equal(decoded.directSamplingActive, false);
    assert.equal(decoded.centerFreqHz, 98_100_000);
    assert.equal(decoded.sampleRateHz, 1_024_000);
    assert.equal(decoded.droppedTotal, 3);
    assert.deepEqual(Array.from(decoded.iqUint8), [128, 255, 0, 127]);
  });
});
