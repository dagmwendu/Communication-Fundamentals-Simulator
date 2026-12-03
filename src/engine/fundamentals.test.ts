import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeChannelSnrLinear,
  computeFourierSeries,
  computePeriodicTonePower,
  computeShannonCapacityBps,
  evaluateTransformPair,
  extractComplexEnvelope,
  gaussianPdf,
  generateWhiteAndFilteredNoise,
  qFunction,
  synthesizeFourierPartialSum,
} from './fundamentals';

test('Shannon channel capacity and SNR formulas match exact values', () => {
  const snr = computeChannelSnrLinear(1.0, 1e-4, 1000); // Ps=1 W, N0*B=0.1 W -> SNR=10
  assert.ok(Math.abs(snr - 10) < 1e-9);
  const cap = computeShannonCapacityBps(1000, 15); // 1000 * log2(16) = 4000 bps
  assert.ok(Math.abs(cap - 4000) < 1e-6);
});

test('periodic tone power adds DC^2 and half amplitude squared', () => {
  const p = computePeriodicTonePower(0.5, [
    { frequencyHz: 100, amplitudeV: 2.0, phaseDeg: 0 },
    { frequencyHz: 300, amplitudeV: 1.0, phaseDeg: 45 },
  ]);
  // 0.25 + 0.5*4 + 0.5*1 = 2.75 W
  assert.ok(Math.abs(p - 2.75) < 1e-9);
});

test('Fourier series square wave Parseval power and Gibbs overshoot behave accurately', () => {
  const fs = computeFourierSeries('square', 1.0, 0.5, 25);
  assert.equal(fs.totalTheoryPowerW, 1.0);
  const syn = synthesizeFourierPartialSum('square', 1.0, 0.5, 100, 25, 1024, 1);
  // 25 harmonics captures >97% of square wave power, Gibbs overshoot ~8-9.5%
  assert.ok(syn.partialPowerW / syn.totalTheoryPowerW > 0.96);
  assert.ok(syn.gibbsOvershootPct > 6 && syn.gibbsOvershootPct < 11);
});

test('Rectangular pulse transform places first sinc null at 1/tau', () => {
  const res = evaluateTransformPair({
    kind: 'rect',
    tauSec: 0.002, // 2 ms -> first null at 500 Hz
    shiftSec: 0,
    scaleA: 1,
    carrierHz: 0,
    timeSpanSec: 0.01,
    maxFreqHz: 1000,
    numPoints: 401,
  });
  assert.ok(Math.abs(res.firstNullHz - 500) < 1e-6);
  // Check f = 500 Hz bin is near zero
  const idx500 = res.freqHz.findIndex((f) => Math.abs(f - 500) < 1e-3);
  assert.ok(idx500 >= 0);
  assert.ok(res.magSpectrum[idx500] < 1e-5);
});

test('Complex envelope extraction recovers AM envelope accurately', () => {
  const n = 1024;
  const fs = 8192;
  const fc = 1000;
  const fm = 100;
  const sig = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    sig[i] = (1 + 0.5 * Math.cos(2 * Math.PI * fm * t)) * Math.cos(2 * Math.PI * fc * t);
  }
  const { envelopeV } = extractComplexEnvelope(sig, fs, fc);
  // Check interior sample away from boundary
  const idx = 256;
  const t = idx / fs;
  const expectedEnv = 1 + 0.5 * Math.cos(2 * Math.PI * fm * t);
  assert.ok(Math.abs(envelopeV[idx] - expectedEnv) < 0.03);
});

test('Q-function and filtered Gaussian noise RMS match theory', () => {
  assert.ok(Math.abs(qFunction(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(qFunction(1.96) - 0.025) < 0.001);
  assert.ok(Math.abs(gaussianPdf(0, 0, 1) - 1 / Math.sqrt(2 * Math.PI)) < 1e-6);

  const noise = generateWhiteAndFilteredNoise(4096, 8192, 1.0, 1024, 55);
  let sumSq = 0;
  for (let i = 0; i < noise.filteredNoise.length; i++) {
    sumSq += noise.filteredNoise[i] * noise.filteredNoise[i];
  }
  const measuredSigma = Math.sqrt(sumSq / noise.filteredNoise.length);
  assert.ok(Math.abs(measuredSigma - noise.theoryOutSigmaV) < 0.06);
});
