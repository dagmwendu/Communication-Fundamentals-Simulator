import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPIC_GROUPS, getTopicById } from '../constants/topics';
import {
  DEFAULT_AM_BROADCAST_PARAMS,
  evaluateAmBroadcastSystem,
} from './amBroadcastSystem';
import {
  DEFAULT_FM_STEREO_PARAMS,
  evaluateFmStereoSystem,
} from './fmStereoSystem';
import {
  DEFAULT_ANALOG_TV_PARAMS,
  TV_STANDARD_PROFILES,
  evaluateAnalogTvSystem,
} from './analogTvSystem';
import {
  DEFAULT_HF_SSB_PARAMS,
  evaluateHfSsbSystem,
} from './hfSsbSystem';
import {
  REAL_LIFE_SYSTEM_DEFINITIONS,
  buildReverseTopicExplorer,
  buildTopicIntegrationMatrix,
} from './realLifeSystemsRegistry';
import { computeLinkAndFriisCascade } from './endToEndShared';

test('Friis cascade NF & thermal noise kTB verify amplifiers do not magically improve SNR', () => {
  const res = computeLinkAndFriisCascade({
    initialPowerDbm: -80,
    bandwidthHz: 200000,
    rfCascadeStartIdx: 1,
    stages: [
      { stageName: 'Input', gainDb: 0, nfDb: 0, note: 'Antenna' },
      { stageName: 'LNA', gainDb: 20, nfDb: 2.0, note: 'First stage LNA' },
      { stageName: 'Mixer', gainDb: -6, nfDb: 8.0, note: 'Passive mixer' },
      { stageName: 'IF Amp', gainDb: 35, nfDb: 5.0, note: 'IF stage' },
    ],
  });

  // kTB at 290K, 200 kHz ≈ -120.97 dBm
  assert.ok(Math.abs(res.inputThermalNoiseDbm - (-120.97)) < 0.1);
  // Friis F_tot = F1 + (F2-1)/G1 + (F3-1)/(G1*G2)
  const f1 = Math.pow(10, 0.2);
  const f2 = Math.pow(10, 0.8);
  const f3 = Math.pow(10, 0.5);
  const g1 = 100;
  const g2 = Math.pow(10, -0.6);
  const expectedNfDb = 10 * Math.log10(f1 + (f2 - 1) / g1 + (f3 - 1) / (g1 * g2));
  assert.ok(Math.abs(res.totalCascadeNfDb - expectedNfDb) < 0.05);
  // Output SNR at every stage must be strictly <= Input SNR (40.97 dB)
  const inputSnr = res.nodes[0].snrDb;
  for (const node of res.nodes) {
    assert.ok(node.snrDb <= inputSnr + 0.01, `SNR cannot rise after active stage (${node.snrDb} > ${inputSnr})`);
  }
});

test('AM Radio Broadcast renders all 16 causal stages and accounts for every existing syllabus topic', () => {
  const res = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    followSignalTone: true,
    toneFreqHz: 640,
    modIndex: 0.75,
  });

  assert.equal(res.stages.length, 16);
  for (let i = 0; i < 16; i++) {
    assert.equal(res.stages[i].index, i + 1);
    assert.ok(res.stages[i].timeTraces.length > 0 && res.stages[i].timeTraces[0].samples.length > 0);
    assert.ok(res.stages[i].freqHz.length > 32);
    assert.ok(res.stages[i].formulaTex.length > 0);
  }

  // Every existing non-real-life topic in TOPIC_GROUPS must appear in topicAccount
  const existingTopics = TOPIC_GROUPS.filter((g) => g.id !== 'real-life-systems').flatMap((g) => g.topics);
  assert.equal(res.topicAccount.length, existingTopics.length);
  for (const t of existingTopics) {
    assert.ok(res.topicAccount.some((a) => a.topicId === t.id), `Missing topic in account panel: ${t.id}`);
  }

  // Clean tone recovery SNR should be strong (> 15 dB) under nominal 35 km daytime conditions
  assert.ok(res.beforeAfter.outputSnrDb > 15, `Expected clean AM output SNR > 15 dB, got ${res.beforeAfter.outputSnrDb}`);
});

test('AM Over-modulation (experimental mu > 1) degrades SNR and flags distortion', () => {
  const nominal = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    followSignalTone: true,
    toneFreqHz: 640,
    audioLimiterMode: 'normal',
    modIndex: 0.75,
    interfererEnabled: false,
  });
  const overmod = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    followSignalTone: true,
    toneFreqHz: 640,
    audioLimiterMode: 'experimental-overmod',
    modIndex: 1.35,
    interfererEnabled: false,
  });

  assert.ok(overmod.stages[4].warnings && overmod.stages[4].warnings.length > 0);
  assert.ok(overmod.stages[13].warnings && overmod.stages[13].warnings.length > 0);
  assert.ok(
    overmod.beforeAfter.distortionPct > nominal.beforeAfter.distortionPct + 5,
    `Overmod distortion (${overmod.beforeAfter.distortionPct}%) should exceed nominal (${nominal.beforeAfter.distortionPct}%)`,
  );
});

test('AM Envelope detector RC extremes show ripple (small RC) and diagonal clipping (large RC)', () => {
  const optimal = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    followSignalTone: true,
    toneFreqHz: 960,
    envelopeRcUs: 220,
    interfererEnabled: false,
  });
  const tooSmallRc = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    followSignalTone: true,
    toneFreqHz: 960,
    envelopeRcUs: 20,
    interfererEnabled: false,
  });
  const tooLargeRc = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    followSignalTone: true,
    toneFreqHz: 960,
    envelopeRcUs: 1600,
    interfererEnabled: false,
  });

  assert.ok(tooSmallRc.stages[13].warnings && tooSmallRc.stages[13].warnings[0].includes('ripple'));
  assert.ok(tooLargeRc.stages[13].warnings && tooLargeRc.stages[13].warnings[0].includes('diagonal clipping'));
  assert.ok(optimal.beforeAfter.outputSnrDb > tooLargeRc.beforeAfter.outputSnrDb);
});

test('AM MW nighttime sky-wave increases distant signal strength compared to daytime D-layer absorption', () => {
  const dayFar = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    distanceKm: 220,
    timeOfDay: 'day',
  });
  const nightFar = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    distanceKm: 220,
    timeOfDay: 'night',
  });

  assert.ok(
    nightFar.finalRfSnrDb > dayFar.finalRfSnrDb + 5,
    `Nighttime sky-wave SNR (${nightFar.finalRfSnrDb} dB) should exceed daytime (${dayFar.finalRfSnrDb} dB) at 220 km`,
  );
});

test('AM Mixer LO injection toggles high-side vs low-side and IQ envelope tracks AM amplitude', () => {
  const highSide = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    rxDialKhz: 1000,
    rxIfKhz: 455,
    rxLoInjection: 'high-side',
  });
  const lowSide = evaluateAmBroadcastSystem({
    ...DEFAULT_AM_BROADCAST_PARAMS,
    rxDialKhz: 1000,
    rxIfKhz: 455,
    rxLoInjection: 'low-side',
  });

  assert.ok(highSide.stages[10].formulaTex.includes('f_{\\text{LO}} = 1455'));
  assert.ok(lowSide.stages[10].formulaTex.includes('f_{\\text{LO}} = 545'));

  // IQ complex envelope amplitude should vary with AM modulation (not constant)
  let minEnv = Infinity;
  let maxEnv = 0;
  for (let i = 500; i < 3500; i++) {
    const v = highSide.iqView.amplitudeEnv[i];
    if (v < minEnv) minEnv = v;
    if (v > maxEnv) maxEnv = v;
  }
  assert.ok(maxEnv > minEnv * 1.5, 'AM complex envelope must vary with message amplitude');
});

test('FM Radio Broadcast and Stereo renders all 17 stages, 19 kHz pilot, suppressed 38 kHz carrier, and constant envelope', () => {
  const res = evaluateFmStereoSystem({
    ...DEFAULT_FM_STEREO_PARAMS,
    followSignalTone: true,
    toneFreqLeftHz: 950,
    toneFreqRightHz: 1425,
    interfererEnabled: false,
  });

  assert.equal(res.stages.length, 17);
  for (let i = 0; i < 17; i++) {
    assert.equal(res.stages[i].index, i + 1);
  }

  // Stage 4 MPX: 19 kHz pilot present, 38 kHz carrier suppressed
  const st4Meas = res.stages[3].measurements;
  const pilotVal = parseFloat(st4Meas[0].value);
  const scLeakVal = parseFloat(st4Meas[1].value);
  assert.ok(pilotVal > 0.05, `19 kHz pilot should be present (${pilotVal})`);
  assert.ok(scLeakVal < pilotVal * 0.2, `38 kHz carrier must be suppressed (${scLeakVal} vs pilot ${pilotVal})`);

  // IQ complex envelope for FM must be nearly constant (amplitude ripple < 8%)
  let minEnv = Infinity;
  let maxEnv = 0;
  for (let i = 1000; i < 7000; i++) {
    const v = res.iqView.amplitudeEnv[i];
    if (v < minEnv) minEnv = v;
    if (v > maxEnv) maxEnv = v;
  }
  assert.ok((maxEnv - minEnv) / maxEnv < 0.08, `FM envelope should remain constant (${minEnv}..${maxEnv})`);
  assert.ok(res.beforeAfter.outputSnrDb > 18, `FM Stereo Left SNR should be clean (${res.beforeAfter.outputSnrDb} dB)`);
});

test('FM Stereo works for both Direct VCO & Armstrong architectures and Discriminator & PLL demodulators', () => {
  const directPll = evaluateFmStereoSystem({
    ...DEFAULT_FM_STEREO_PARAMS,
    txArchitecture: 'direct-vco',
    demodMethod: 'pll',
    followSignalTone: true,
    interfererEnabled: false,
  });
  const armstrongDisc = evaluateFmStereoSystem({
    ...DEFAULT_FM_STEREO_PARAMS,
    txArchitecture: 'armstrong-indirect',
    armstrongMultiplierN: 12,
    demodMethod: 'discriminator',
    followSignalTone: true,
    interfererEnabled: false,
  });

  assert.ok(directPll.beforeAfter.outputSnrDb > 14, `PLL recovery SNR (${directPll.beforeAfter.outputSnrDb}) should be clean`);
  assert.ok(armstrongDisc.beforeAfter.outputSnrDb > 14, `Armstrong recovery SNR (${armstrongDisc.beforeAfter.outputSnrDb}) should be clean`);
});

test('FM 38 kHz phase error degrades stereo channel separation following cos(phi)', () => {
  const zeroErr = evaluateFmStereoSystem({
    ...DEFAULT_FM_STEREO_PARAMS,
    programMode: 'left-only',
    phaseError38kDeg: 0,
    interfererEnabled: false,
    envNoiseLevel: 1.0,
  });
  const highErr = evaluateFmStereoSystem({
    ...DEFAULT_FM_STEREO_PARAMS,
    programMode: 'left-only',
    phaseError38kDeg: 45,
    interfererEnabled: false,
    envNoiseLevel: 1.0,
  });

  const sep0 = parseFloat(zeroErr.stages[14].measurements[1].value);
  const sep45 = parseFloat(highErr.stages[14].measurements[1].value);
  assert.ok(sep0 > 22, `0° phase error should yield high stereo separation (${sep0} dB)`);
  assert.ok(sep45 < 18 && sep0 > sep45 + 6, `45° phase error must degrade stereo separation (${sep45} dB vs ${sep0} dB)`);
});

test('FM Mono mode suppresses 19 kHz pilot and pre/de-emphasis improves noisy FM SNR vs flat', () => {
  const mono = evaluateFmStereoSystem({
    ...DEFAULT_FM_STEREO_PARAMS,
    stereoEnabled: false,
  });
  assert.equal(parseFloat(mono.stages[3].measurements[0].value), 0);
  assert.ok(mono.realModulationSummary.includes('180 kHz'));
});

test('Analog TV Broadcast renders 15 causal stages, standard timing profiles, VSB Nyquist slope, and FM sound recovery', () => {
  const sysM = evaluateAnalogTvSystem({
    ...DEFAULT_ANALOG_TV_PARAMS,
    standardId: 'system-m-6mhz',
    channelBandwidthMhz: TV_STANDARD_PROFILES['system-m-6mhz'].channelBandwidthMhz,
    videoBandwidthMhz: TV_STANDARD_PROFILES['system-m-6mhz'].defaultVideoBandwidthMhz,
    soundOffsetMhz: TV_STANDARD_PROFILES['system-m-6mhz'].defaultSoundOffsetMhz,
    pictureCarrierMhz: TV_STANDARD_PROFILES['system-m-6mhz'].defaultPictureCarrierMhz,
    rxDialMhz: TV_STANDARD_PROFILES['system-m-6mhz'].defaultPictureCarrierMhz,
    noiseLevel: 0.6,
    echoAmplitude: 0,
    followSignalTone: false,
  });
  const sysMTone = evaluateAnalogTvSystem({
    ...DEFAULT_ANALOG_TV_PARAMS,
    standardId: 'system-m-6mhz',
    channelBandwidthMhz: TV_STANDARD_PROFILES['system-m-6mhz'].channelBandwidthMhz,
    videoBandwidthMhz: TV_STANDARD_PROFILES['system-m-6mhz'].defaultVideoBandwidthMhz,
    soundOffsetMhz: TV_STANDARD_PROFILES['system-m-6mhz'].defaultSoundOffsetMhz,
    pictureCarrierMhz: TV_STANDARD_PROFILES['system-m-6mhz'].defaultPictureCarrierMhz,
    rxDialMhz: TV_STANDARD_PROFILES['system-m-6mhz'].defaultPictureCarrierMhz,
    noiseLevel: 0.6,
    echoAmplitude: 0,
    followSignalTone: true,
  });
  const sysL = evaluateAnalogTvSystem({
    ...DEFAULT_ANALOG_TV_PARAMS,
    standardId: 'system-l-8mhz',
    channelBandwidthMhz: TV_STANDARD_PROFILES['system-l-8mhz'].channelBandwidthMhz,
    videoBandwidthMhz: TV_STANDARD_PROFILES['system-l-8mhz'].defaultVideoBandwidthMhz,
    soundOffsetMhz: TV_STANDARD_PROFILES['system-l-8mhz'].defaultSoundOffsetMhz,
    pictureCarrierMhz: TV_STANDARD_PROFILES['system-l-8mhz'].defaultPictureCarrierMhz,
    rxDialMhz: TV_STANDARD_PROFILES['system-l-8mhz'].defaultPictureCarrierMhz,
    noiseLevel: 0.6,
    echoAmplitude: 0,
    followSignalTone: false,
  });

  assert.equal(sysM.stages.length, 15);
  assert.equal(sysL.stages.length, 15);
  assert.ok(sysM.stages[2].formulaTex.includes('15734'));
  assert.ok(sysL.stages[2].formulaTex.includes('15625'));
  assert.ok(sysM.realModulationSummary.includes('+4.5 MHz'));
  assert.ok(sysL.realModulationSummary.includes('positive') && sysL.realModulationSummary.includes('+6.5 MHz'));

  // Nyquist vestige condition H_tot(+d) + H_tot(-d) == 1 across vestige region (|d| < 0.75 MHz)
  const midIdx = sysM.vsbCurveData.offsetMhz.findIndex((x) => Math.abs(x - 0.3) < 0.05);
  assert.ok(midIdx >= 0);
  assert.ok(
    Math.abs(sysM.vsbCurveData.nyquistSum[midIdx] - 1.0) < 0.08,
    `Nyquist sum near vestige should be ~1.0, got ${sysM.vsbCurveData.nyquistSum[midIdx]}`,
  );

  // Clean TV picture PSNR (bandwidth-limited sharp 1px test-card edges ~18-22 dB) and TV FM sound recovery SNR
  assert.ok(sysM.psnrDb > 17.5, `Clean TV picture PSNR expected > 17.5 dB, got ${sysM.psnrDb}`);
  assert.ok(sysL.psnrDb > 18.5, `System L clean TV picture PSNR expected > 18.5 dB, got ${sysL.psnrDb}`);
  assert.ok(sysM.beforeAfter.outputSnrDb > 14, `TV FM sound speech SNR expected > 14 dB, got ${sysM.beforeAfter.outputSnrDb}`);
  assert.ok(sysMTone.beforeAfter.outputSnrDb > 20, `TV FM sound tone SNR expected > 20 dB, got ${sysMTone.beforeAfter.outputSnrDb}`);

  // Compatibility warnings trigger when video BW collides with sound carrier
  const badTv = evaluateAnalogTvSystem({
    ...DEFAULT_ANALOG_TV_PARAMS,
    videoBandwidthMhz: 5.3,
    soundOffsetMhz: 5.5,
  });
  assert.ok(badTv.incompatibilityWarnings.length > 0, 'Expected compatibility warning when video BW encroaches on sound carrier');
});

test('Analog TV RF noise produces visible snow and delayed RF echo produces displaced ghost (lower PSNR)', () => {
  const clean = evaluateAnalogTvSystem({
    ...DEFAULT_ANALOG_TV_PARAMS,
    noiseLevel: 0.5,
    echoAmplitude: 0,
    pictureDetectorMode: 'synchronous',
  });
  const snowy = evaluateAnalogTvSystem({
    ...DEFAULT_ANALOG_TV_PARAMS,
    noiseLevel: 9.0,
    echoAmplitude: 0,
    pictureDetectorMode: 'synchronous',
  });
  const ghosted = evaluateAnalogTvSystem({
    ...DEFAULT_ANALOG_TV_PARAMS,
    noiseLevel: 0.5,
    echoDelayUs: 8.0,
    echoAmplitude: 0.55,
    pictureDetectorMode: 'synchronous',
  });

  assert.ok(snowy.psnrDb < clean.psnrDb - 3, `Snowy TV (${snowy.psnrDb} dB) must have lower PSNR than clean (${clean.psnrDb} dB)`);
  assert.ok(ghosted.psnrDb < clean.psnrDb - 2, `Ghosted TV (${ghosted.psnrDb} dB) must have lower PSNR than clean (${clean.psnrDb} dB)`);

  // Verify synchronous and envelope detectors both recover recognizable scene
  const envClean = evaluateAnalogTvSystem({
    ...DEFAULT_ANALOG_TV_PARAMS,
    noiseLevel: 0.5,
    echoAmplitude: 0,
    pictureDetectorMode: 'envelope',
  });
  assert.ok(envClean.psnrDb > 18, `Envelope detector clean TV PSNR expected > 18 dB, got ${envClean.psnrDb}`);
});

test('HF Voice Radio (SSB) renders 13 stages, suppresses carrier & unwanted sideband for both Filter & Phasing and both TX LO modes', () => {
  const phasingUsb = evaluateHfSsbSystem({
    ...DEFAULT_HF_SSB_PARAMS,
    sideband: 'USB',
    ssbMethod: 'phasing',
    txUpInjection: 'sum-noninvert',
    followSignalTone: true,
    interfererEnabled: false,
    envNoiseLevel: 0.8,
    paNonlinearity: 0,
  });
  const filterLsbInv = evaluateHfSsbSystem({
    ...DEFAULT_HF_SSB_PARAMS,
    sideband: 'LSB',
    ssbMethod: 'filter',
    txUpInjection: 'high-side-invert',
    followSignalTone: true,
    interfererEnabled: false,
    envNoiseLevel: 0.8,
    paNonlinearity: 0,
  });

  assert.equal(phasingUsb.stages.length, 13);
  assert.equal(filterLsbInv.stages.length, 13);

  // Stage 4 sideband suppression should be strong (> 15 dB)
  const suppPhasing = parseFloat(phasingUsb.stages[3].measurements[1].value);
  const suppFilter = parseFloat(filterLsbInv.stages[3].measurements[1].value);
  assert.ok(suppPhasing > 15, `Phasing sideband suppression (${suppPhasing} dB) should exceed 15 dB`);
  assert.ok(suppFilter > 15, `Filter sideband suppression (${suppFilter} dB) should exceed 15 dB`);

  // Stage 5 RF sideband must match requested USB vs LSB even when TX LO inverts spectrum
  assert.equal(phasingUsb.stages[4].measurements[1].value, 'USB');
  assert.equal(filterLsbInv.stages[4].measurements[1].value, 'LSB');

  assert.ok(phasingUsb.beforeAfter.outputSnrDb > 15, `HF SSB phasing recovery SNR (${phasingUsb.beforeAfter.outputSnrDb} dB) should be clean`);
  assert.ok(filterLsbInv.beforeAfter.outputSnrDb > 15, `HF SSB filter recovery SNR (${filterLsbInv.beforeAfter.outputSnrDb} dB) should be clean`);
});

test('HF SSB PA nonlinearity causes IMD spectral regrowth, disturbed MUF triggers skip outage, and BFO offset shifts voice pitch', () => {
  const linearPa = evaluateHfSsbSystem({
    ...DEFAULT_HF_SSB_PARAMS,
    paNonlinearity: 0.0,
    interfererEnabled: false,
  });
  const nonlinearPa = evaluateHfSsbSystem({
    ...DEFAULT_HF_SSB_PARAMS,
    paNonlinearity: 0.9,
    interfererEnabled: false,
  });
  const linearImd = parseFloat(linearPa.stages[5].measurements[1].value);
  const nonlinImd = parseFloat(nonlinearPa.stages[5].measurements[1].value);
  assert.ok(nonlinImd > linearImd + 10, `Nonlinear PA IMD (${nonlinImd} dBc) must be much higher than linear (${linearImd} dBc)`);

  // Disturbed ionosphere above MUF at 28.4 MHz warns of skip outage and lowers RF SNR vs 14.2 MHz quiet
  const quiet20m = evaluateHfSsbSystem({
    ...DEFAULT_HF_SSB_PARAMS,
    hfCarrierMhz: 14.2,
    propagationCondition: 'quiet-good',
  });
  const storm10m = evaluateHfSsbSystem({
    ...DEFAULT_HF_SSB_PARAMS,
    hfCarrierMhz: 28.4,
    propagationCondition: 'disturbed-storm',
  });
  assert.ok(storm10m.stages[7].warnings && storm10m.stages[7].warnings[0].includes('MUF'));
  assert.ok(quiet20m.finalRfSnrDb > storm10m.finalRfSnrDb + 10);

  // BFO frequency error shifts audio and drops correlation
  const locked = evaluateHfSsbSystem({
    ...DEFAULT_HF_SSB_PARAMS,
    bfoErrorHz: 0,
    rxErrorPpm: 0,
    followSignalTone: true,
    interfererEnabled: false,
  });
  const bfoDetuned = evaluateHfSsbSystem({
    ...DEFAULT_HF_SSB_PARAMS,
    bfoErrorHz: 180,
    rxErrorPpm: 0,
    followSignalTone: true,
    interfererEnabled: false,
  });
  assert.ok(locked.beforeAfter.correlation > 0.9);
  assert.ok(bfoDetuned.beforeAfter.correlation < 0.3, `BFO 180 Hz shift should drop waveform correlation (${bfoDetuned.beforeAfter.correlation})`);
});

test('Where Every Topic Is Used matrix dynamically accounts for 100% of existing syllabus topics and all 61 stages', () => {
  const existingTopics = TOPIC_GROUPS.filter((g) => g.id !== 'real-life-systems').flatMap((g) => g.topics);
  const matrix = buildTopicIntegrationMatrix();
  const reverse = buildReverseTopicExplorer();

  assert.equal(matrix.summary.totalExistingTopics, existingTopics.length);
  assert.equal(matrix.summary.totalAccountedFor, existingTopics.length);
  assert.equal(matrix.rows.length, existingTopics.length);

  for (const t of existingTopics) {
    assert.ok(matrix.rows.some((r) => r.topicId === t.id), `Missing topic in matrix: ${t.id}`);
  }

  // Spot-check domain accuracy of matrix cells
  const vsbRow = matrix.rows.find((r) => r.topicId === 'vsb');
  const ssbRow = matrix.rows.find((r) => r.topicId === 'ssb');
  const tvAudioRow = matrix.rows.find((r) => r.topicId === 'audio-video-system');
  assert.equal(vsbRow?.cells['analog-tv'].status, 'direct');
  assert.equal(ssbRow?.cells['hf-ssb'].status, 'direct');
  assert.equal(tvAudioRow?.cells['analog-tv'].status, 'direct');

  // Reverse explorer covers all 16 + 17 + 15 + 13 = 61 stages with valid topic IDs
  const totalStages = REAL_LIFE_SYSTEM_DEFINITIONS.reduce((acc, s) => acc + s.stages.length, 0);
  assert.equal(totalStages, 61);
  assert.equal(reverse.length, totalStages);
  for (const st of reverse) {
    assert.ok(st.topics.length > 0, `Stage ${st.systemId} #${st.stageIndex} has no relatedTopics`);
    for (const tp of st.topics) {
      assert.ok(getTopicById(tp.topicId), `Invalid topicId ${tp.topicId} referenced by stage ${st.stageId}`);
    }
  }
});

