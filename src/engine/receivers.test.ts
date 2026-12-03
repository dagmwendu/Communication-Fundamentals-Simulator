import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAmReceiverChain,
  evaluateFmStereoReceiverChain,
  evaluateSuperheterodyneChain,
} from './receivers';
import { computeSamplePowerW } from './fundamentals';

describe('Receivers DSP engine', () => {
  it('Superheterodyne computes fLO, fImg, shifts wanted station to fIF, and leaks image when RF filter is wide', () => {
    const sharp = evaluateSuperheterodyneChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      messageAmpV: 1.0,
      tunedCarrierHz: 9000,
      injectionSide: 'high-side',
      rfSelectivity: 0.95,
      ifBandwidthHz: 1400,
      agcEnabled: true,
      noiseRmsV: 0.02,
    });

    assert.equal(sharp.stages.length, 6);
    assert.equal(sharp.loFreqHz, 13000);
    assert.equal(sharp.imageFreqHz, 17000);

    const wide = evaluateSuperheterodyneChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      messageAmpV: 1.0,
      tunedCarrierHz: 9000,
      injectionSide: 'high-side',
      rfSelectivity: 0.1,
      ifBandwidthHz: 1400,
      agcEnabled: true,
      noiseRmsV: 0.02,
    });

    assert.ok(
      sharp.imageRejectionDb > wide.imageRejectionDb + 12,
      `Expected sharp RF rejection (${sharp.imageRejectionDb.toFixed(1)} dB) >> wide (${wide.imageRejectionDb.toFixed(1)} dB)`,
    );
    assert.ok(wide.measuredImageLeakageRatio > 0.25, `Expected significant image leakage on wide RF filter, got ${wide.measuredImageLeakageRatio}`);
    assert.ok(sharp.outputSnrDb > wide.outputSnrDb + 5);

    const lowSide = evaluateSuperheterodyneChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      messageAmpV: 1.0,
      tunedCarrierHz: 14000,
      injectionSide: 'low-side',
      rfSelectivity: 0.9,
      ifBandwidthHz: 1400,
      agcEnabled: true,
      noiseRmsV: 0.02,
    });
    assert.equal(lowSide.loFreqHz, 10000);
    assert.equal(lowSide.imageFreqHz, 6000);
  });

  it('AM Broadcast Receiver runs 6-stage chain and AGC stabilizes output against RF fading', () => {
    const baseAgc = evaluateAmReceiverChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 224,
      messageAmpV: 1.0,
      dialFreqKhz: 990,
      modIndex: 0.65,
      rfInputLevelDb: 0,
      agcEnabled: true,
      interferenceLevel: 0.1,
      noiseRmsV: 0.02,
      ifBandwidthHz: 1400,
    });

    const fadedAgc = evaluateAmReceiverChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 224,
      messageAmpV: 1.0,
      dialFreqKhz: 990,
      modIndex: 0.65,
      rfInputLevelDb: -16,
      agcEnabled: true,
      interferenceLevel: 0.1,
      noiseRmsV: 0.02,
      ifBandwidthHz: 1400,
    });

    const fadedNoAgc = evaluateAmReceiverChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 224,
      messageAmpV: 1.0,
      dialFreqKhz: 990,
      modIndex: 0.65,
      rfInputLevelDb: -16,
      agcEnabled: false,
      interferenceLevel: 0.1,
      noiseRmsV: 0.02,
      ifBandwidthHz: 1400,
    });

    assert.equal(baseAgc.stages.length, 6);
    assert.equal(baseAgc.broadcastLoKhz, 1445);
    assert.equal(baseAgc.broadcastImageKhz, 1900);
    assert.ok(fadedAgc.agcGainDb > 12, `Expected AGC boost on -16 dB fade, got ${fadedAgc.agcGainDb}`);

    const rmsAgc = Math.sqrt(computeSamplePowerW(fadedAgc.recoveredSamples.slice(500, 3500)));
    const rmsNoAgc = Math.sqrt(computeSamplePowerW(fadedNoAgc.recoveredSamples.slice(500, 3500)));
    assert.ok(rmsAgc > rmsNoAgc * 3.5, `Expected AGC output (${rmsAgc.toFixed(3)}) >> non-AGC (${rmsNoAgc.toFixed(3)}) under -16 dB fade`);
  });

  it('FM Stereo Receiver produces 7 stages, 19 kHz pilot, 38 kHz DSB-SC, high separation, and stereo noise penalty vs mono', () => {
    const cleanStereo = evaluateFmStereoReceiverChain({
      stereoPreset: 'left-only',
      leftFreqHz: 950,
      rightFreqHz: 1900,
      leftAmpV: 1.0,
      rightAmpV: 1.0,
      dialFreqMhz: 98.5,
      ifBandwidthHz: 160000,
      stereoEnabled: true,
      deemphasisUs: 50,
      pilotPhaseErrorDeg: 0,
      noiseRmsV: 0.02,
    });

    assert.equal(cleanStereo.stages.length, 7);
    assert.ok(Math.abs(cleanStereo.broadcastLoMhz - 109.2) < 0.01);
    assert.ok(Math.abs(cleanStereo.broadcastImageMhz - 119.9) < 0.01);

    // Check 19 kHz pilot line (bin 80 at df = 237.5 Hz) and 38 kHz ± 950 Hz sidebands (bins 156 & 164)
    const pilotIdx = Math.round(19000 / 237.5);
    const lsb38Idx = Math.round((38000 - 950) / 237.5);
    const usb38Idx = Math.round((38000 + 950) / 237.5);
    assert.ok(cleanStereo.mpxMagV[pilotIdx] > 0.1, `Expected 19 kHz pilot line > 0.1 V, got ${cleanStereo.mpxMagV[pilotIdx]}`);
    assert.ok(cleanStereo.mpxMagV[lsb38Idx] > 0.12 && cleanStereo.mpxMagV[usb38Idx] > 0.12, 'Expected 38 kHz DSB-SC sidebands');

    assert.ok(
      cleanStereo.channelSeparationDb > 20,
      `Expected >20 dB stereo separation on left-only at 0 deg pilot error, got ${cleanStereo.channelSeparationDb.toFixed(1)} dB`,
    );

    const skewedStereo = evaluateFmStereoReceiverChain({
      stereoPreset: 'left-only',
      leftFreqHz: 950,
      rightFreqHz: 1900,
      leftAmpV: 1.0,
      rightAmpV: 1.0,
      dialFreqMhz: 98.5,
      ifBandwidthHz: 160000,
      stereoEnabled: true,
      deemphasisUs: 50,
      pilotPhaseErrorDeg: 50,
      noiseRmsV: 0.02,
    });
    assert.ok(skewedStereo.channelSeparationDb < cleanStereo.channelSeparationDb - 8);

    const noisyStereo = evaluateFmStereoReceiverChain({
      stereoPreset: 'stereo-tones',
      leftFreqHz: 950,
      rightFreqHz: 1900,
      leftAmpV: 1.0,
      rightAmpV: 1.0,
      dialFreqMhz: 98.5,
      ifBandwidthHz: 160000,
      stereoEnabled: true,
      deemphasisUs: 50,
      pilotPhaseErrorDeg: 0,
      noiseRmsV: 0.12,
    });
    assert.ok(
      noisyStereo.monoOutputSnrDb > noisyStereo.stereoOutputSnrDb + 5,
      `Expected mono SNR (${noisyStereo.monoOutputSnrDb.toFixed(1)} dB) to beat stereo (${noisyStereo.stereoOutputSnrDb.toFixed(1)} dB)`,
    );
  });
});
