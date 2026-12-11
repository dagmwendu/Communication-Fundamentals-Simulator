import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  evaluateFullChannelLinkBudget,
  explainParameterChange,
  INITIAL_CHANNEL_PARAMS,
} from './channelLinkBudget';

describe('Upgraded Channel and Link Budget engine', () => {
  it('verifies cable attenuation α = 0.05 dB/m × L = 100 m = 5.00 dB and frequency scaling', () => {
    const res100 = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      carrierFreqMhz: 100,
      txCableAttenDbPerM: 0.05,
      txCableLengthM: 100,
      rxCableAttenDbPerM: 0.05,
      rxCableLengthM: 100,
      cableFreqScalingEnabled: true,
    });
    assert.ok(Math.abs(res100.txCableLossDb - 5.0) < 1e-6);
    assert.ok(Math.abs(res100.rxCableLossDb - 5.0) < 1e-6);

    const res400 = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      carrierFreqMhz: 400,
      txCableAttenDbPerM: 0.05,
      txCableLengthM: 100,
      cableFreqScalingEnabled: true,
    });
    assert.ok(res400.txCableLossDb > res100.txCableLossDb);
  });

  it('verifies doubling distance increases FSPL by 6.02 dB and drops Pr by 6.02 dB', () => {
    const d1 = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      distanceKm: 5,
      multipathSeverity: 0,
    });
    const d2 = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      distanceKm: 10,
      multipathSeverity: 0,
    });

    assert.ok(Math.abs((d2.fsplExactDb - d1.fsplExactDb) - 6.0206) < 0.01);
    assert.ok(Math.abs((d1.rxPowerDbm - d2.rxPowerDbm) - 6.0206) < 0.01);
  });

  it('verifies +6 dBi antenna gain increases received power by exact 6 dB', () => {
    const base = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      txGainDbi: 4,
      multipathSeverity: 0,
    });
    const boosted = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      txGainDbi: 10,
      multipathSeverity: 0,
    });
    assert.ok(Math.abs((boosted.rxPowerDbm - base.rxPowerDbm) - 6.0) < 1e-6);
  });

  it('verifies 10x receiver bandwidth increases thermal noise power by exact 10 dB', () => {
    const bw100 = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      bandwidthKhz: 100,
    });
    const bw1000 = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      bandwidthKhz: 1000,
    });
    assert.ok(Math.abs((bw1000.thermalNoiseDbm - bw100.thermalNoiseDbm) - 10.0) < 1e-6);
  });

  it('verifies linear power addition of external interference degrades SINR', () => {
    const lowInt = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      interferenceEnabled: true,
      externalInterferenceDbm: -140,
      manmadeNoiseEnabled: false,
    });
    const highInt = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      interferenceEnabled: true,
      externalInterferenceDbm: -90,
      manmadeNoiseEnabled: false,
    });

    assert.ok(highInt.combinedNoisePlusInterferenceDbm > lowInt.combinedNoisePlusInterferenceDbm);
    assert.ok(highInt.sinrDb < lowInt.sinrDb - 10);
    assert.ok(Math.abs(highInt.combinedNoisePlusInterferenceDbm - (-90)) < 0.1);
  });

  it('verifies link margin status classification and exact waterfall balance', () => {
    const reliable = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      txPowerDbm: 40,
      distanceKm: 2,
      multipathSeverity: 0,
      rxSensitivityDbm: -95,
      requiredMarginDb: 10,
    });
    assert.equal(reliable.linkStatus, 'reliable');
    assert.ok(reliable.rxPowerDbm >= reliable.requiredPowerDbm);

    const marginal = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      txPowerDbm: 15,
      distanceKm: 40,
      multipathSeverity: 0,
      rxSensitivityDbm: -115,
      requiredMarginDb: 25,
    });
    assert.ok(marginal.linkStatus === 'marginal' || marginal.linkStatus === 'outage');

    const lastWaterfall = reliable.waterfallSteps[reliable.waterfallSteps.length - 1];
    assert.equal(lastWaterfall.id, 'pr');
    assert.ok(Math.abs(lastWaterfall.endDbm - reliable.rxPowerDbm) < 1e-6);
    const lastChain = reliable.chainNodes[reliable.chainNodes.length - 1];
    assert.ok(Math.abs(lastChain.powerDbm - reliable.rxPowerDbm) < 1e-6);
  });

  it('generates accurate dynamic numerical deltas in explainParameterChange', () => {
    const prev = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      txGainDbi: 6,
      multipathSeverity: 0,
    });
    const next = evaluateFullChannelLinkBudget({
      ...INITIAL_CHANNEL_PARAMS,
      txGainDbi: 12,
      multipathSeverity: 0,
    });
    const exp = explainParameterChange('txGainDbi', prev, next);
    assert.equal(exp.verdict, 'improved');
    assert.ok(Math.abs(exp.deltaRxPowerDb - 6.0) < 1e-6);
    assert.ok(Math.abs(exp.deltaMarginDb - 6.0) < 1e-6);
  });
});
