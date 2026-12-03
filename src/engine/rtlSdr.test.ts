import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BUNDLED_CAPTURES,
  computeDipoleMetrics,
  computeVswrMetrics,
  demodulateIqToAudioChunk,
  evaluateRtlSdrChain,
  isCellularBandHz,
  parseIqCaptureBuffer,
} from './rtlSdr';

describe('RTL-SDR Real Signals engine', () => {
  it('enforces receive-only spectrum lock on cellular bands and never demodulates audio', () => {
    assert.equal(isCellularBandHz(945_000_000), true);
    assert.equal(isCellularBandHz(880_000_000), true);
    assert.equal(isCellularBandHz(98_100_000), false);
    assert.equal(isCellularBandHz(118_400_000), false);

    const cellRes = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'cellular-blade',
      centerFreqHz: 945_000_000,
      tuningOffsetHz: 0,
      sampleRateHz: 2_048_000,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.5,
      noiseLevel: 0.02,
    });
    assert.equal(cellRes.cellularLocked, true);
    assert.equal(cellRes.effectiveScheme, 'SPECTRUM_ONLY');
    assert.equal(cellRes.stages.length, 6);

    // Every demodulated & audio output sample must remain strictly zero on cellular bands
    let energy = 0;
    for (let i = 0; i < cellRes.audioOutSamples.length; i++) {
      energy += Math.abs(cellRes.audioOutSamples[i]) + Math.abs(cellRes.demodSamples[i]);
    }
    assert.equal(energy, 0, 'Cellular audio & demodulator buffers must be strictly zero');
  });

  it('computes half-wave dipole length and VSWR reflection/mismatch loss accurately', () => {
    const dip100 = computeDipoleMetrics(100);
    assert.ok(Math.abs(dip100.freeSpaceSideMeters - 0.75) < 1e-6);
    assert.ok(dip100.practicalSideMeters < dip100.freeSpaceSideMeters);

    const matched = computeVswrMetrics(1.0);
    assert.equal(matched.reflectionCoeff, 0);
    assert.equal(matched.mismatchLossDb, 0);

    const vswr3 = computeVswrMetrics(3.0);
    assert.ok(Math.abs(vswr3.reflectionCoeff - 0.5) < 1e-6);
    // -10*log10(1 - 0.25) = 1.249387 dB
    assert.ok(Math.abs(vswr3.mismatchLossDb - 1.2494) < 0.01);
  });

  it('never labels generated signals as live without hardware samples and compares antennas accurately', () => {
    assert.equal(BUNDLED_CAPTURES.length, 6);

    // If user selects live without USB hardware data, provenance must safely fall back to simulated
    const fallbackSim = evaluateRtlSdrChain({
      sourceMode: 'live',
      captureId: 'fm-dipole',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.8,
      noiseLevel: 0.02,
      liveIqInterleaved: null,
    });
    assert.equal(fallbackSim.provenance, 'simulated');

    const fmDipole = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'fm-dipole',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.8,
      noiseLevel: 0.02,
    });
    const fmBlade = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'fm-blade',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.8,
      noiseLevel: 0.02,
    });

    assert.equal(fmDipole.provenance, 'recorded');
    assert.equal(fmDipole.pilotDetected, true, 'FM broadcast capture should reveal 19 kHz stereo pilot');
    assert.ok(
      fmDipole.estimatedSnrDb > fmBlade.estimatedSnrDb + 8,
      `FM dipole SNR (${fmDipole.estimatedSnrDb.toFixed(1)}) should strongly exceed cellular blade SNR (${fmBlade.estimatedSnrDb.toFixed(1)}) at 98.1 MHz`,
    );

    const airband = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'airband-dipole',
      centerFreqHz: 118_400_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'AM',
      simModParam: 0.7,
      noiseLevel: 0.02,
    });
    assert.equal(airband.effectiveScheme, 'AM');
    assert.ok(airband.amModDepth > 0.3 && airband.amModDepth < 1.1, 'Airband AM modulation depth should be measurable');

    const noiseFloor = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'noise-floor',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.0,
      noiseLevel: 0.02,
    });
    assert.ok(noiseFloor.estimatedSnrDb < 4, 'No-antenna noise floor should report near-zero RF SNR');
  });

  it('decodes multi-frame .cu8 capture files, parses IQ WAV/cs16 files, and demodulates IQ audio safely', () => {
    const fmCu8 = new Uint8Array(fs.readFileSync('public/captures/fm-dipole.cu8'));
    const bladeCu8 = new Uint8Array(fs.readFileSync('public/captures/fm-blade.cu8'));
    const airCu8 = new Uint8Array(fs.readFileSync('public/captures/airband-dipole.cu8'));
    const cellCu8 = new Uint8Array(fs.readFileSync('public/captures/cellular-blade.cu8'));

    assert.equal(fmCu8.length, 131_072);

    const fmDipoleReal = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'fm-dipole',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.8,
      noiseLevel: 0.02,
      frameTick: 4,
      recordedIqInterleaved: fmCu8,
    });
    const fmBladeReal = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'fm-blade',
      centerFreqHz: 98_100_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.8,
      noiseLevel: 0.02,
      frameTick: 4,
      recordedIqInterleaved: bladeCu8,
    });
    assert.equal(fmDipoleReal.provenance, 'recorded');
    assert.ok(
      fmDipoleReal.estimatedSnrDb > fmBladeReal.estimatedSnrDb + 10,
      `Real .cu8 dipole SNR (${fmDipoleReal.estimatedSnrDb.toFixed(1)}) should strongly beat blade (${fmBladeReal.estimatedSnrDb.toFixed(1)})`,
    );

    // Real Airband PTT burst frame (frameTick 5 is active tower PTT)
    const airReal = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'airband-dipole',
      centerFreqHz: 118_400_000,
      tuningOffsetHz: 0,
      sampleRateHz: 1_024_000,
      gainDb: 28,
      scheme: 'AM',
      simModParam: 0.7,
      noiseLevel: 0.02,
      frameTick: 5,
      recordedIqInterleaved: airCu8,
    });
    assert.ok(airReal.estimatedSnrDb > 12, 'Active airband PTT burst in .cu8 should have strong SNR');

    // Demodulate FM IQ chunk to audio & ensure cellular chunk returns strict zeros
    const fmAudio = demodulateIqToAudioChunk(fmCu8.subarray(0, 32768), 1_024_000, 0, 'FM', false, 48_000);
    let fmEnergy = 0;
    for (let i = 0; i < fmAudio.length; i++) fmEnergy += Math.abs(fmAudio[i]);
    assert.ok(fmEnergy > 1.0, 'FM IQ chunk should demodulate to audible baseband energy');

    const cellAudio = demodulateIqToAudioChunk(cellCu8.subarray(0, 32768), 2_048_000, 0, 'SPECTRUM_ONLY', true, 48_000);
    let cellEnergy = 0;
    for (let i = 0; i < cellAudio.length; i++) cellEnergy += Math.abs(cellAudio[i]);
    assert.equal(cellEnergy, 0, 'Cellular IQ audio chunk must remain strictly zero');

    // Parse synthetic 2-ch 16-bit IQ WAV buffer
    const samples = 4096;
    const wavBuf = new ArrayBuffer(44 + samples * 4);
    const dv = new DataView(wavBuf);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    dv.setUint32(4, 36 + samples * 4, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, 2, true);
    dv.setUint32(24, 1_536_000, true);
    dv.setUint32(28, 1_536_000 * 4, true);
    dv.setUint16(32, 4, true);
    dv.setUint16(34, 16, true);
    writeStr(36, 'data');
    dv.setUint32(40, samples * 4, true);
    for (let k = 0; k < samples; k++) {
      dv.setInt16(44 + k * 4, Math.round(16000 * Math.cos(0.1 * k)), true);
      dv.setInt16(44 + k * 4 + 2, Math.round(16000 * Math.sin(0.1 * k)), true);
    }
    const parsedWav = parseIqCaptureBuffer(wavBuf, 'test_capture.wav');
    assert.equal(parsedWav.detectedSampleRateHz, 1_536_000);
    assert.equal(parsedWav.totalComplexSamples, samples);
    assert.equal(parsedWav.iqUint8.length, samples * 2);
  });
});

