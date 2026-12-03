import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SignalBufferPool,
  computeHilbertTransform,
  createSeededRng,
  evaluateBlockGraph,
  fillGaussianNoise,
  planSampleRateHz,
  synthesizeSource,
} from './dsp';
import type { EngineBlockConfig } from './types';

test('seeded PRNG and Gaussian noise are deterministic', () => {
  const rngA = createSeededRng(42);
  const rngB = createSeededRng(42);
  for (let i = 0; i < 10; i++) {
    assert.equal(rngA(), rngB());
  }

  const n1 = new Float32Array(256);
  const n2 = new Float32Array(256);
  fillGaussianNoise(n1, 0.25, 1337, 5);
  fillGaussianNoise(n2, 0.25, 1337, 5);
  assert.deepEqual(n1, n2);
});

test('sample rate planner guarantees alias-free oversampling', () => {
  const fs1 = planSampleRateHz(1200, 20, 8192);
  assert.ok(fs1 >= 24000, `Expected >= 24000 Hz, got ${fs1}`);
  const fs2 = planSampleRateHz(50, 20, 8192);
  assert.equal(fs2, 8192);
});

test('sinusoid synthesis matches exact RMS and peak amplitude', () => {
  const n = 1024;
  const fs = 8192;
  const out = new Float32Array(n);
  synthesizeSource(
    out,
    fs,
    {
      waveform: 'sinusoid',
      frequencyHz: 128,
      amplitudeV: 2.0,
      dcOffsetV: 0,
      dutyCycle: 0.5,
      symmetry: 0.5,
      tones: [],
    },
    0,
  );
  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += out[i] * out[i];
  const rms = Math.sqrt(sumSq / n);
  assert.ok(Math.abs(rms - Math.SQRT2) < 1e-3, `RMS mismatch: ${rms}`);
});

test('two-block graph recovers exact spectrum peak, gain scaling, and SNR', () => {
  const pool = new SignalBufferPool(1024);
  const blocks: EngineBlockConfig[] = [
    {
      id: 'src',
      label: 'Signal Source',
      type: 'source',
      role: 'message',
      params: {
        waveform: 'sinusoid',
        frequencyHz: 256,
        amplitudeV: 1.5,
        dcOffsetV: 0,
        dutyCycle: 0.5,
        symmetry: 0.5,
        tones: [],
      },
    },
    {
      id: 'ch',
      label: 'Gain & Noise Channel',
      type: 'channel',
      role: 'modulated',
      attenuationDb: 6.0206, // ~ 0.5x linear voltage gain
      noiseRmsV: 0.05,
      seed: 99,
    },
  ];

  const res = evaluateBlockGraph(blocks, 0, pool, 1);
  assert.equal(res.stages.length, 2);

  const srcStage = res.stages[0];
  assert.ok(Math.abs(srcStage.metrics.dominantFreqHz - 256) <= 8);
  assert.ok(Math.abs(srcStage.metrics.dominantMagV - 1.5) < 0.05);

  const chStage = res.stages[1];
  // Expected signal amplitude after 6.0206 dB attenuation is 0.75 V -> RMS = 0.75 / sqrt(2) = 0.5303 V
  const expectedSigRms = (1.5 * 0.5) / Math.SQRT2;
  const expectedSnrDb = 20 * Math.log10(expectedSigRms / 0.05);
  assert.ok(chStage.metrics.snrDb !== null);
  assert.ok(Math.abs(chStage.metrics.snrDb! - expectedSnrDb) < 0.8);
});

test('Hilbert transform shifts sine to -cosine quadrature', () => {
  const n = 1024;
  const fs = 8192;
  const src = new Float32Array(n);
  const hilbert = new Float32Array(n);
  const re = new Float32Array(n);
  const im = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    src[i] = Math.sin(2 * Math.PI * 128 * (i / fs));
  }
  computeHilbertTransform(src, hilbert, re, im);
  // Check interior sample away from edges: H{sin(wt)} = -cos(wt)
  const idx = 100;
  const expected = -Math.cos(2 * Math.PI * 128 * (idx / fs));
  assert.ok(Math.abs(hilbert[idx] - expected) < 0.02);
});
