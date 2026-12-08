import { computeStageSpectrum } from '../../../engine/amplitudeModulation';
import type { DsbLabParams, DsbLabResult } from '../../../engine/dsbScLab';
import type { SignalRole } from '../../../constants/palette';

export interface NodeTraceData {
  label: string;
  role: SignalRole;
  samples: Float32Array;
  dashed?: boolean;
}

export interface NodeSpecTraceData {
  label: string;
  role: SignalRole;
  magValues: Float32Array;
  dashed?: boolean;
}

export interface NodeStatItem {
  label: string;
  value: string;
}

export interface DsbInspectedNode {
  id: string;
  category: 'tx' | 'channel' | 'rx';
  title: string;
  shortTag: string;
  purpose: string;
  equationTex: string;
  physicalOperation: string;
  adjustableParamsText: string;
  transformationExplanation: string;
  statusLabel?: string;
  statusTone?: 'nominal' | 'warning' | 'error';

  // Input data (for INPUT tab/column)
  inputLabel: string;
  inputTraces: NodeTraceData[];
  inputSpecTraces: NodeSpecTraceData[];
  inputStats: NodeStatItem[];

  // Output data (for OUTPUT tab/column)
  outputLabel: string;
  outputTraces: NodeTraceData[];
  outputSpecTraces: NodeSpecTraceData[];
  outputStats: NodeStatItem[];

  defaultTimeView: 'rf' | 'full';
  specMinFreqHz?: number;
  specMaxFreqHz: number;
  bandwidthBracketHz?: [number, number];
}

function statsOf(samples: Float32Array): { rmsV: number; peakV: number; dcV: number } {
  let sumSq = 0;
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sum += v;
    sumSq += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  const n = Math.max(1, samples.length);
  return {
    rmsV: Math.sqrt(sumSq / n),
    peakV: peak,
    dcV: sum / n,
  };
}

export function buildDsbNodeCatalog(
  lab: DsbLabResult,
  params: DsbLabParams,
): Record<string, DsbInspectedNode> {
  const fs = lab.sampleRateHz;
  const specInvMsg = computeStageSpectrum(lab.invertedMessageSamples, fs).magV;
  const specBranchPlus = computeStageSpectrum(lab.txBranchPlusSamples, fs).magV;
  const specBranchMinus = computeStageSpectrum(lab.txBranchMinusSamples, fs).magV;
  const specSwitch = computeStageSpectrum(lab.ringSwitchSamples, fs).magV;
  const specSqBpf = lab.squaringLoop.bpf2fcSpecMagV;
  const specLimiter = computeStageSpectrum(lab.squaringLoop.limiterOut, fs).magV;
  const specDiv2 = computeStageSpectrum(lab.squaringLoop.dividedOut, fs).magV;
  const specCostasMixedI = computeStageSpectrum(lab.costasLoop.mixedI, fs).magV;
  const specCostasMixedQ = computeStageSpectrum(lab.costasLoop.mixedQ, fs).magV;
  const specCostasLpfI = computeStageSpectrum(lab.costasLoop.lpfI, fs).magV;
  const specCostasLpfQ = computeStageSpectrum(lab.costasLoop.lpfQ, fs).magV;
  const specCostasDisc = computeStageSpectrum(lab.costasLoop.discriminator, fs).magV;
  const specCostasCtrl = computeStageSpectrum(lab.costasLoop.vcoControlV, fs).magV;
  const specCostasVco = computeStageSpectrum(lab.costasLoop.recoveredCarrier, fs).magV;

  const mStats = statsOf(lab.messageSamples);
  const cStats = statsOf(lab.carrierSamples);
  const txStats = statsOf(lab.txOutputSamples);
  const rxStats = statsOf(lab.rxFilteredSamples);
  const mixStats = statsOf(lab.activeMixedPreLpfSamples);
  const recStats = statsOf(lab.activeRecoveredSamples);

  const fc = params.carrierHz;
  const maxBaseSpec = Math.max(1000, lab.effectiveMsgBwHz * 3.5);
  const carrierViewMin = Math.max(0, fc - Math.max(1500, lab.effectiveMsgBwHz * 2.5));
  const carrierViewMax = fc + Math.max(1500, lab.effectiveMsgBwHz * 2.5);

  const txWarn = lab.metrics.carrierSuppressionDbc < 35;

  const nodes: Record<string, DsbInspectedNode> = {
    // ======================== PRODUCT MODULATOR ========================
    'prod-msg': {
      id: 'prod-msg',
      category: 'tx',
      title: 'Baseband Message Input m(t)',
      shortTag: 'm(t)',
      purpose: 'Supplies the zero-mean information signal to be translated to the carrier band.',
      equationTex: 'm(t) = A_m\\cos(2\\pi f_m t + \\theta_m) + V_{\\text{DC}}',
      physicalOperation:
        'Unlike conventional AM, zero DC offset is required for pure suppressed-carrier modulation. Any residual DC offset enters the multiplier and leaks carrier power at fc.',
      adjustableParamsText: `fm = ${params.messageFreqHz} Hz, Am = ${params.messageAmpV.toFixed(2)} V, DC offset = ${params.dcOffsetV.toFixed(2)} V`,
      transformationExplanation: 'Source synthesizes the time-domain message waveform and baseband spectrum M(f).',
      inputLabel: 'Source Generator',
      inputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.messageSpecMagV }],
      inputStats: [
        { label: 'RMS', value: `${mStats.rmsV.toFixed(3)} V` },
        { label: 'Bandwidth W', value: `${lab.effectiveMsgBwHz.toFixed(0)} Hz` },
      ],
      outputLabel: 'm(t) to Multiplier',
      outputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
      outputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.messageSpecMagV }],
      outputStats: [
        { label: 'Peak', value: `${mStats.peakV.toFixed(3)} V` },
        { label: 'DC mean', value: `${mStats.dcV.toFixed(3)} V` },
      ],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: maxBaseSpec,
    },
    'prod-car': {
      id: 'prod-car',
      category: 'tx',
      title: 'RF Carrier Oscillator c(t)',
      shortTag: 'c(t)',
      purpose: 'Generates the unmodulated sinusoidal reference wave Ac cos(2πfct).',
      equationTex: 'c(t) = A_c\\cos(2\\pi f_c t)',
      physicalOperation:
        'Provides the high-frequency cosine that shifts M(f) to ±fc. Its amplitude Ac sets the RF scale.',
      adjustableParamsText: `fc = ${fc} Hz, Ac = ${params.carrierAmpV.toFixed(2)} V`,
      transformationExplanation: 'Pure sinusoidal oscillation produces a single narrow line at fc.',
      inputLabel: 'Oscillator Parameter Ref',
      inputTraces: [{ label: 'c(t)', role: 'carrier', samples: lab.carrierSamples }],
      inputSpecTraces: [{ label: '|C(f)|', role: 'carrier', magValues: lab.carrierSpecMagV }],
      inputStats: [
        { label: 'fc', value: `${fc} Hz` },
        { label: 'Ac', value: `${params.carrierAmpV.toFixed(2)} V` },
      ],
      outputLabel: 'Carrier c(t)',
      outputTraces: [{ label: 'c(t)', role: 'carrier', samples: lab.carrierSamples }],
      outputSpecTraces: [{ label: '|C(f)|', role: 'carrier', magValues: lab.carrierSpecMagV }],
      outputStats: [
        { label: 'RMS', value: `${cStats.rmsV.toFixed(3)} V` },
        { label: 'Peak', value: `${cStats.peakV.toFixed(3)} V` },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: carrierViewMin,
      specMaxFreqHz: carrierViewMax,
    },
    'prod-mult': {
      id: 'prod-mult',
      category: 'tx',
      title: 'Analog Multiplier (Product Modulator)',
      shortTag: '× Mult',
      purpose: 'Forms the direct time-domain product s(t) = g_out[Ac km (m(t) + leak) cos(2πfct) + NL].',
      equationTex: 's(t) = g_{\\text{out}}\\left[A_c k_m (m(t)+v_{\\text{leak}})\\cos(2\\pi f_c t) + a_2 v^2 + a_3 v^3\\right]',
      physicalOperation:
        'Time-domain multiplication convolves M(f) with ½[δ(f−fc)+δ(f+fc)], shifting baseband spectrum to fc ± fm while canceling the fc carrier when leak = 0 and DC = 0.',
      adjustableParamsText: `km = ${params.modSensitivityKm.toFixed(2)}, leak = ${params.productCarrierLeakageV.toFixed(2)} V, a2 = ${params.productNonlinearityA2.toFixed(2)}, a3 = ${params.productNonlinearityA3.toFixed(2)}`,
      transformationExplanation:
        'Notice how every zero-crossing of m(t) reverses the RF carrier phase by 180°. Leakage puts a spike back at fc; nonlinearity creates 2fc/3fc harmonics.',
      statusLabel: txWarn ? `Leakage (${lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc)` : 'Carrier suppressed',
      statusTone: txWarn ? 'warning' : 'nominal',
      inputLabel: 'Multiplier Inputs: m(t) & c(t)',
      inputTraces: [
        { label: 'm(t)', role: 'message', samples: lab.messageSamples },
        { label: 'c(t)', role: 'carrier', samples: lab.carrierSamples, dashed: true },
      ],
      inputSpecTraces: [
        { label: '|M(f)|', role: 'message', magValues: lab.messageSpecMagV },
        { label: '|C(f)|', role: 'carrier', magValues: lab.carrierSpecMagV },
      ],
      inputStats: [
        { label: 'm RMS', value: `${mStats.rmsV.toFixed(3)} V` },
        { label: 'c RMS', value: `${cStats.rmsV.toFixed(3)} V` },
      ],
      outputLabel: 'DSB-SC Output s(t)',
      outputTraces: [
        { label: 'DSB-SC s(t)', role: 'modulated', samples: lab.txOutputSamples },
        { label: 'm(t) scaled', role: 'message', samples: lab.messageSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|S_DSB(f)|', role: 'modulated', magValues: lab.txOutputSpecMagV }],
      outputStats: [
        { label: 'Supp.', value: `${lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc` },
        { label: 'TX Power', value: `${lab.metrics.totalTxPowerW.toFixed(3)} W` },
      ],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(fc * 2.4, fc + 2500),
      bandwidthBracketHz: [Math.max(0, fc - lab.effectiveMsgBwHz), fc + lab.effectiveMsgBwHz],
    },

    // ======================== BALANCED AM MODULATOR ========================
    'bal-msg': {
      id: 'bal-msg',
      category: 'tx',
      title: 'Message Splitter & Branch Phase',
      shortTag: '+m(t)',
      purpose: 'Splits the incoming message m(t) cleanly into the upper (+m) and inverted (−m) branches.',
      equationTex: 'm_+(t) = m(t),\\quad m_-(t) = -(1-\\delta_m)\\,m(t)',
      physicalOperation:
        'Differential drive feeds +m(t) to the upper AM modulator and −m(t) to the lower AM modulator so sidebands add constructively upon subtraction.',
      adjustableParamsText: `Inversion error = ${params.messageInversionErrorPct.toFixed(1)}%`,
      transformationExplanation: 'Exact inversion flips sign everywhere without altering spectral magnitudes.',
      inputLabel: 'Original m(t)',
      inputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.messageSpecMagV }],
      inputStats: [{ label: 'RMS', value: `${mStats.rmsV.toFixed(3)} V` }],
      outputLabel: 'Positive & Inverted Paths',
      outputTraces: [
        { label: '+m(t)', role: 'message', samples: lab.messageSamples },
        { label: '−m(t)', role: 'carrier', samples: lab.invertedMessageSamples, dashed: true },
      ],
      outputSpecTraces: [
        { label: '|M+(f)|', role: 'message', magValues: lab.messageSpecMagV },
        { label: '|M−(f)|', role: 'carrier', magValues: specInvMsg, dashed: true },
      ],
      outputStats: [{ label: 'Inv error', value: `${params.messageInversionErrorPct.toFixed(1)}%` }],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: maxBaseSpec,
    },
    'bal-inv': {
      id: 'bal-inv',
      category: 'tx',
      title: 'Sign Inverter (−1) for Lower Branch',
      shortTag: '−m(t)',
      purpose: 'Produces −m(t) so upper and lower AM envelopes vary in opposite phase.',
      equationTex: 'm_-(t) = -(1-\\delta_m)\\,m(t)',
      physicalOperation:
        'Inverting m(t) reverses the sign of the lower sidebands while leaving the lower carrier term +Ab cos(2πfct) positive—enabling carrier cancellation.',
      adjustableParamsText: `Message inversion error = ${params.messageInversionErrorPct.toFixed(1)}%`,
      transformationExplanation: 'Polarity flipped cleanly in time domain; any error δm creates asymmetric sideband cancellation.',
      inputLabel: 'Input +m(t)',
      inputTraces: [{ label: '+m(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.messageSpecMagV }],
      inputStats: [{ label: 'Peak', value: `${mStats.peakV.toFixed(3)} V` }],
      outputLabel: 'Inverted −m(t)',
      outputTraces: [
        { label: '−m(t)', role: 'carrier', samples: lab.invertedMessageSamples },
        { label: '+m(t)', role: 'theory', samples: lab.messageSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|M−(f)|', role: 'carrier', magValues: specInvMsg }],
      outputStats: [{ label: 'Peak', value: `${statsOf(lab.invertedMessageSamples).peakV.toFixed(3)} V` }],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: maxBaseSpec,
    },
    'bal-car': {
      id: 'bal-car',
      category: 'tx',
      title: 'Shared Carrier Oscillator Split',
      shortTag: 'c(t) Split',
      purpose: 'Feeds identical carrier phase cos(2πfct) to both parallel AM modulators.',
      equationTex: 'c_\\pm(t) = (1\\pm \\tfrac{\\delta_c}{2})\\cos(2\\pi f_c t + \\Delta\\theta_\\pm)',
      physicalOperation:
        'A carrier transformer or RF splitter distributes the carrier to upper and lower modulators. Amplitude or phase mismatch prevents full cancellation at the subtractor.',
      adjustableParamsText: `Split imb = ${params.carrierDistImbalancePct.toFixed(1)}%, Rel phase = ${params.branchRelPhaseDeg.toFixed(1)}°`,
      transformationExplanation: 'Upper and lower carrier drives remain pure fc tones unless phase/amplitude balance drifts.',
      inputLabel: 'Master Carrier Oscillator',
      inputTraces: [{ label: 'c(t)', role: 'carrier', samples: lab.carrierSamples }],
      inputSpecTraces: [{ label: '|C(f)|', role: 'carrier', magValues: lab.carrierSpecMagV }],
      inputStats: [{ label: 'fc', value: `${fc} Hz` }],
      outputLabel: 'Upper & Lower Carrier Drives',
      outputTraces: [
        { label: 'Upper c+(t)', role: 'carrier', samples: lab.txBranchUpperCarrierSamples },
        { label: 'Lower c−(t)', role: 'theory', samples: lab.txBranchLowerCarrierSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|C(f)|', role: 'carrier', magValues: lab.carrierSpecMagV }],
      outputStats: [
        { label: 'Dist imb', value: `${params.carrierDistImbalancePct.toFixed(1)}%` },
        { label: 'Δθ', value: `${params.branchRelPhaseDeg.toFixed(1)}°` },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: carrierViewMin,
      specMaxFreqHz: carrierViewMax,
    },
    'bal-up': {
      id: 'bal-up',
      category: 'tx',
      title: 'Upper Branch: AM Modulator (+m)',
      shortTag: 'AM (+m)',
      purpose: 'Generates full conventional AM with positive modulation s+(t) = Ab[1 + kb m(t)]cos(ωct).',
      equationTex: 's_+(t) = g_+ A_b\\left[1 + k_b m(t)\\right]\\cos(2\\pi f_c t)',
      physicalOperation:
        'Notice that THIS branch alone still contains a strong discrete carrier line at fc alongside the two sidebands!',
      adjustableParamsText: `Upper gain g+ = ${params.upperBranchGain.toFixed(2)}, Ab = ${(0.5 * params.carrierAmpV * params.branchGain).toFixed(2)} V`,
      transformationExplanation: 'Produces positive-polarity conventional AM centered at fc.',
      inputLabel: '+m(t) & Upper Carrier',
      inputTraces: [{ label: '+m(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.messageSpecMagV }],
      inputStats: [{ label: 'km = kb', value: `${params.modSensitivityKm.toFixed(2)}` }],
      outputLabel: 'Upper AM Output s+(t)',
      outputTraces: [{ label: 's+(t)', role: 'theory', samples: lab.txBranchPlusSamples }],
      outputSpecTraces: [{ label: '|S+(f)| (has fc!)', role: 'theory', magValues: specBranchPlus }],
      outputStats: [
        { label: 'RMS', value: `${statsOf(lab.txBranchPlusSamples).rmsV.toFixed(3)} V` },
        { label: 'Carrier at fc', value: 'Present' },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: carrierViewMin,
      specMaxFreqHz: carrierViewMax,
    },
    'bal-lo': {
      id: 'bal-lo',
      category: 'tx',
      title: 'Lower Branch: AM Modulator (−m)',
      shortTag: 'AM (−m)',
      purpose: 'Generates full conventional AM with inverted modulation s−(t) = Ab[1 − kb m(t)]cos(ωct).',
      equationTex: 's_-(t) = g_- A_b\\left[1 - k_b m(t)\\right]\\cos(2\\pi f_c t + \\Delta\\theta)',
      physicalOperation:
        'Has the same positive carrier term +Ab cos(ωct) as the upper branch, but opposite sideband sign −Ab kb m(t) cos(ωct).',
      adjustableParamsText: `Lower gain g− = ${params.lowerBranchGain.toFixed(2)}, Rel phase = ${params.branchRelPhaseDeg.toFixed(1)}°`,
      transformationExplanation: 'Envelopes peak where s+(t) dips, setting up exact carrier cancellation.',
      inputLabel: '−m(t) & Lower Carrier',
      inputTraces: [{ label: '−m(t)', role: 'carrier', samples: lab.invertedMessageSamples }],
      inputSpecTraces: [{ label: '|M−(f)|', role: 'carrier', magValues: specInvMsg }],
      inputStats: [{ label: 'Lower g−', value: `${params.lowerBranchGain.toFixed(2)}×` }],
      outputLabel: 'Lower AM Output s−(t)',
      outputTraces: [{ label: 's−(t)', role: 'carrier', samples: lab.txBranchMinusSamples }],
      outputSpecTraces: [{ label: '|S−(f)| (has fc!)', role: 'carrier', magValues: specBranchMinus }],
      outputStats: [
        { label: 'RMS', value: `${statsOf(lab.txBranchMinusSamples).rmsV.toFixed(3)} V` },
        { label: 'Carrier at fc', value: 'Present' },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: carrierViewMin,
      specMaxFreqHz: carrierViewMax,
    },
    'bal-sub': {
      id: 'bal-sub',
      category: 'tx',
      title: 'Difference Subtractor: s+(t) − s−(t) → DSB-SC',
      shortTag: 'Subtractor (−)',
      purpose: 'Cancels the common carrier term and adds both branch sidebands coherently.',
      equationTex: 's_{\\text{DSB}}(t) = s_+(t) - s_-(t) = 2A_b k_b m(t)\\cos(2\\pi f_c t)',
      physicalOperation:
        'When g+ = g− and Δθ = 0, Ab cos(ωct) − Ab cos(ωct) = 0 cancels the carrier completely while m(t) − (−m(t)) = 2m(t) doubles the desired sideband signal.',
      adjustableParamsText: `g+=${params.upperBranchGain.toFixed(2)}, g−=${params.lowerBranchGain.toFixed(2)}, Δθ=${params.branchRelPhaseDeg}°`,
      transformationExplanation: 'Residual mismatch between s+ and s− leaves a narrow carrier leak spike at fc.',
      statusLabel: txWarn ? `Leak (${lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc)` : 'Carrier balanced & nulled',
      statusTone: txWarn ? 'warning' : 'nominal',
      inputLabel: 'Upper s+(t) & Lower s−(t)',
      inputTraces: [
        { label: 's+(t)', role: 'theory', samples: lab.txBranchPlusSamples },
        { label: 's−(t)', role: 'carrier', samples: lab.txBranchMinusSamples, dashed: true },
      ],
      inputSpecTraces: [
        { label: '|S+(f)|', role: 'theory', magValues: specBranchPlus },
        { label: '|S−(f)|', role: 'carrier', magValues: specBranchMinus, dashed: true },
      ],
      inputStats: [
        { label: 's+ RMS', value: `${statsOf(lab.txBranchPlusSamples).rmsV.toFixed(3)} V` },
        { label: 's− RMS', value: `${statsOf(lab.txBranchMinusSamples).rmsV.toFixed(3)} V` },
      ],
      outputLabel: 'Balanced DSB-SC Output s(t)',
      outputTraces: [
        { label: 's_DSB(t)', role: 'modulated', samples: lab.txOutputSamples },
        { label: 'm(t)', role: 'message', samples: lab.messageSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|S_DSB(f)|', role: 'modulated', magValues: lab.txOutputSpecMagV }],
      outputStats: [
        { label: 'Suppression', value: `${lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc` },
        { label: 'TX Power', value: `${lab.metrics.totalTxPowerW.toFixed(3)} W` },
      ],
      defaultTimeView: 'full',
      specMinFreqHz: carrierViewMin,
      specMaxFreqHz: carrierViewMax,
      bandwidthBracketHz: [Math.max(0, fc - lab.effectiveMsgBwHz), fc + lab.effectiveMsgBwHz],
    },

    // ======================== DIODE RING MODULATOR ========================
    'ring-t1': {
      id: 'ring-t1',
      category: 'tx',
      title: 'Input Transformer T1 & Message Drive m(t)',
      shortTag: 'T1 Input',
      purpose: 'Couples balanced ±m(t)/2 currents onto the four-diode ring center taps.',
      equationTex: 'i_{\\text{in}}(t) \\propto m(t) + \\delta_{\\text{xf}} m_{\\text{leak}}(t)',
      physicalOperation:
        'Center-tap symmetry ensures carrier current cancels in the input winding so m(t) does not contaminate the carrier drive and vice versa.',
      adjustableParamsText: `Transformer imbalance = ${params.transformerImbalancePct.toFixed(1)}%`,
      transformationExplanation: 'Ideal transformer balance feeds balanced message drive without baseband bleedthrough.',
      inputLabel: 'Baseband m(t)',
      inputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.messageSpecMagV }],
      inputStats: [{ label: 'RMS', value: `${mStats.rmsV.toFixed(3)} V` }],
      outputLabel: 'Differential Winding to Bridge',
      outputTraces: [
        { label: '+m(t)', role: 'message', samples: lab.messageSamples },
        { label: '−m(t)', role: 'theory', samples: lab.invertedMessageSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.messageSpecMagV }],
      outputStats: [{ label: 'XF Imb', value: `${params.transformerImbalancePct.toFixed(1)}%` }],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: maxBaseSpec,
    },
    'ring-bridge': {
      id: 'ring-bridge',
      category: 'tx',
      title: 'Four-Diode Ring Bridge (D1–D4) & Switching q(t)',
      shortTag: 'D1–D4 Ring',
      purpose: 'Switches polarity ±1 at the carrier rate, acting as a square-wave multiplier v_ring(t) ≈ m(t)q(t).',
      equationTex: 'v_{\\text{ring}}(t) \\approx \\frac{\\pi}{4}A_c k_m\\,m(t)\\,q(t),\\quad q(t) = \\frac{4}{\\pi}\\sum_{k=1,3,5}\\frac{(-1)^{\\frac{k-1}{2}}}{k}\\cos(2\\pi k f_c t)',
      physicalOperation:
        'Labeled simplified diode switching model: strong carrier drive > Vth alternates diode pairs (D1,D3 vs D2,D4) each half-cycle, flipping signal polarity and creating odd carrier harmonics at fc, 3fc, 5fc.',
      adjustableParamsText: `Drive = ${params.carrierDriveAmpV.toFixed(2)} V, Vth = ${params.diodeThresholdV.toFixed(2)} V, Mismatch = ${params.diodeMismatchPct.toFixed(1)}%`,
      transformationExplanation:
        'Time waveform flips at fc; spectrum contains sidebands around fc AND strong unwanted 3fc and 5fc switching replicas.',
      statusLabel:
        params.carrierDriveAmpV <= params.diodeThresholdV
          ? 'Under-driven (Vdrive ≤ Vth)'
          : txWarn
          ? 'Bridge mismatch leak'
          : 'Pre-BPF harmonics active',
      statusTone: params.carrierDriveAmpV <= params.diodeThresholdV || txWarn ? 'warning' : 'nominal',
      inputLabel: 'Message m(t) & Switching Wave q(t)',
      inputTraces: [
        { label: 'Switch q(t)', role: 'carrier', samples: lab.ringSwitchSamples },
        { label: 'm(t)', role: 'message', samples: lab.messageSamples, dashed: true },
      ],
      inputSpecTraces: [{ label: '|Q(f)| (fc,3fc,5fc)', role: 'carrier', magValues: specSwitch }],
      inputStats: [
        { label: 'Drive', value: `${params.carrierDriveAmpV.toFixed(2)} V` },
        { label: 'Vth', value: `${params.diodeThresholdV.toFixed(2)} V` },
      ],
      outputLabel: 'Raw Bridge Output v_ring(t) (Before BPF)',
      outputTraces: [
        { label: 'v_ring(t)', role: 'modulated', samples: lab.ringRawSamples },
        { label: 'q(t)', role: 'carrier', samples: lab.ringSwitchSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|V_ring(f)| (fc, 3fc, 5fc)', role: 'modulated', magValues: lab.ringRawSpecMagV }],
      outputStats: [
        { label: 'Pre-BPF RMS', value: `${statsOf(lab.ringRawSamples).rmsV.toFixed(3)} V` },
        { label: '3fc Peak', value: `${Math.round(3 * fc)} Hz` },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.min(fs * 0.48, fc * 5.4),
    },
    'ring-bpf': {
      id: 'ring-bpf',
      category: 'tx',
      title: 'Output Transformer T2 + Bandpass Filter @ fc',
      shortTag: 'BPF @ fc',
      purpose: 'Extracts the fundamental fc ± fm DSB-SC band while rejecting 3fc, 5fc odd harmonics and baseband leak.',
      equationTex: 's_{\\text{DSB}}(t) = \\text{BPF}_{f_c}\\left\\{v_{\\text{ring}}(t)\\right\\} = A_c k_m m(t)\\cos(2\\pi f_c t)',
      physicalOperation:
        'A 4th-order bandpass filter centered at fc passes the fundamental modulated product and strips high-order ring switching harmonics.',
      adjustableParamsText: `Ring BPF BW = ${params.ringBpfBandwidthHz} Hz around fc = ${fc} Hz`,
      transformationExplanation: 'Transforms harsh rectangular ring bursts into a smooth sinusoidal-carrier DSB-SC waveform.',
      statusLabel: txWarn ? `Carrier leak (${lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc)` : 'Harmonics stripped',
      statusTone: txWarn ? 'warning' : 'nominal',
      inputLabel: 'Raw Ring v_ring(t) (with 3fc)',
      inputTraces: [{ label: 'v_ring(t)', role: 'carrier', samples: lab.ringRawSamples }],
      inputSpecTraces: [{ label: 'Pre-BPF |V_ring(f)|', role: 'carrier', magValues: lab.ringRawSpecMagV }],
      inputStats: [{ label: 'Pre-BPF RMS', value: `${statsOf(lab.ringRawSamples).rmsV.toFixed(3)} V` }],
      outputLabel: 'Filtered DSB-SC Output s(t)',
      outputTraces: [
        { label: 's_DSB(t)', role: 'modulated', samples: lab.txOutputSamples },
        { label: 'm(t)', role: 'message', samples: lab.messageSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: 'Post-BPF |S_DSB(f)|', role: 'modulated', magValues: lab.txOutputSpecMagV }],
      outputStats: [
        { label: 'Suppression', value: `${lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc` },
        { label: 'TX Power', value: `${lab.metrics.totalTxPowerW.toFixed(3)} W` },
      ],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.min(fs * 0.48, fc * 3.6),
      bandwidthBracketHz: [Math.max(0, fc - lab.effectiveMsgBwHz), fc + lab.effectiveMsgBwHz],
    },

    // ======================== CHANNEL & RX BPF ========================
    'ch-bpf': {
      id: 'ch-bpf',
      category: 'channel',
      title: 'Channel (Atten + AWGN + Interferer) → Receiver BPF',
      shortTag: 'Ch + Rx BPF',
      purpose: 'Applies path loss, AWGN, adjacent interferer, and pre-detection bandpass selection.',
      equationTex: 'r(t) = \\text{BPF}_{f_{\\text{rx}},B}\\left\\{\\alpha s_{\\text{DSB}}(t) + n(t) + A_i\\cos(2\\pi f_i t)\\right\\}',
      physicalOperation:
        'Wideband noise and out-of-band interferers enter the receiver front end; the Rx BPF preserves the 2W DSB-SC sidebands while rejecting out-of-band interference.',
      adjustableParamsText: `Atten=${params.attenuationDb.toFixed(1)} dB, σn=${params.noiseRmsV.toFixed(3)} V, Int=${params.interfererAmpV.toFixed(2)} V @ ${params.interfererFreqHz} Hz, Rx BPF=${params.rxBpfBandwidthHz} Hz @ ${params.rxBpfCenterHz} Hz`,
      transformationExplanation: 'Improves Predetection SNR by removing noise/interference outside the DSB-SC passband.',
      statusLabel: `Predetection SNR ${lab.predetectionSnrDb.toFixed(1)} dB`,
      statusTone: lab.predetectionSnrDb < 8 ? 'warning' : 'nominal',
      inputLabel: 'Noisy Unfiltered Channel Signal',
      inputTraces: [{ label: 'Channel (pre-BPF)', role: 'noise', samples: lab.channelNoisySamples }],
      inputSpecTraces: [{ label: 'Pre-BPF |R_raw(f)|', role: 'noise', magValues: lab.channelPreBpfSpecMagV }],
      inputStats: [
        { label: 'Attenuation', value: `${params.attenuationDb.toFixed(1)} dB` },
        { label: 'PSD N0', value: `${lab.noiseSpectralDensityV2PerHz.toExponential(2)} V²/Hz` },
      ],
      outputLabel: 'Filtered Received DSB-SC r(t)',
      outputTraces: [{ label: 'r(t) post-BPF', role: 'modulated', samples: lab.rxFilteredSamples }],
      outputSpecTraces: [{ label: '|R(f)| post-BPF', role: 'modulated', magValues: lab.rxFilteredSpecMagV }],
      outputStats: [
        { label: 'Predetect SNR', value: `${lab.predetectionSnrDb.toFixed(1)} dB` },
        { label: 'r(t) RMS', value: `${rxStats.rmsV.toFixed(3)} V` },
      ],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(fc * 2.2, params.interfererFreqHz + 600),
    },

    // ======================== COHERENT PRODUCT DETECTOR ========================
    'coh-lo': {
      id: 'coh-lo',
      category: 'rx',
      title: 'Local Oscillator LO(t)',
      shortTag: 'LO(t)',
      purpose: 'Generates LO(t) = A_LO cos(2π(fc + Δf)t + φ) for synchronous down-conversion.',
      equationTex: '\\text{LO}(t) = A_{\\text{LO}}\\cos\\left(2\\pi (f_c + \\Delta f)t + \\phi(t)\\right)',
      physicalOperation:
        'At A_LO = 2, multiplication yields factor (A_c k_m A_LO / 2) = A_c k_m. Phase error φ scales by cos φ; frequency offset Δf modulates amplitude by cos(2πΔft + φ).',
      adjustableParamsText: `A_LO=${params.loAmpV.toFixed(2)} V, Δφ=${params.loPhaseErrorDeg}°, Δf=${params.loFreqOffsetHz} Hz`,
      transformationExplanation: 'Pure LO line shifts received sidebands back to baseband and to 2fc.',
      inputLabel: 'Tx Carrier (Reference)',
      inputTraces: [{ label: 'Tx Carrier', role: 'theory', samples: lab.carrierSamples }],
      inputSpecTraces: [{ label: '|C(f)|', role: 'theory', magValues: lab.carrierSpecMagV }],
      inputStats: [{ label: 'Tx fc', value: `${fc} Hz` }],
      outputLabel: 'Receiver Local Oscillator LO(t)',
      outputTraces: [
        { label: 'LO(t)', role: 'recovered', samples: lab.coherentLoSamples },
        { label: 'Tx c(t)', role: 'theory', samples: lab.carrierSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|LO(f)|', role: 'recovered', magValues: lab.activeLoSpecMagV }],
      outputStats: [
        { label: 'A_LO', value: `${params.loAmpV.toFixed(2)} V` },
        { label: 'Δf / Δφ', value: `${params.loFreqOffsetHz} Hz / ${params.loPhaseErrorDeg}°` },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: carrierViewMin,
      specMaxFreqHz: carrierViewMax,
    },
    'coh-mult': {
      id: 'coh-mult',
      category: 'rx',
      title: 'Product Detector Mixer (Raw Pre-LPF)',
      shortTag: 'r(t) × LO',
      purpose: 'Multiplies received r(t) by LO(t), producing baseband m(t) AND a 2fc sum term.',
      equationTex: 'v_{\\text{mix}}(t) = r(t)\\cdot A_{\\text{LO}}\\cos(\\omega_{\\text{LO}} t + \\phi)',
      physicalOperation:
        'The pre-LPF spectrum visibly shows BOTH desired baseband at 0 Hz and unwanted double-frequency image at 2fc.',
      adjustableParamsText: `A_LO=${params.loAmpV.toFixed(2)} V, Δφ=${params.loPhaseErrorDeg}°, Δf=${params.loFreqOffsetHz} Hz`,
      transformationExplanation: 'Sum and difference frequencies split spectrum into baseband + 2fc.',
      inputLabel: 'Received DSB-SC r(t)',
      inputTraces: [{ label: 'r(t)', role: 'modulated', samples: lab.rxFilteredSamples }],
      inputSpecTraces: [{ label: '|R(f)|', role: 'modulated', magValues: lab.rxFilteredSpecMagV }],
      inputStats: [{ label: 'r RMS', value: `${rxStats.rmsV.toFixed(3)} V` }],
      outputLabel: 'Raw Product v_mix(t) (Before LPF)',
      outputTraces: [{ label: 'v_mix(t)', role: 'carrier', samples: lab.activeMixedPreLpfSamples }],
      outputSpecTraces: [{ label: 'Pre-LPF |V_mix(f)|', role: 'carrier', magValues: lab.activeMixedPreLpfSpecMagV }],
      outputStats: [
        { label: 'Mix RMS', value: `${mixStats.rmsV.toFixed(3)} V` },
        { label: '2fc Term', value: `${2 * fc} Hz` },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: 0,
      specMaxFreqHz: fc * 2.4,
    },
    'coh-lpf': {
      id: 'coh-lpf',
      category: 'rx',
      title: 'Baseband Lowpass Filter + Gain',
      shortTag: 'LPF + Gain',
      purpose: 'Removes the 2fc image component and delivers scaled baseband message m̂(t).',
      equationTex: 'y_{\\text{LPF}}(t) = \\frac{A_c k_m A_{\\text{LO}}}{2}\\alpha\\,m(t)\\cos(2\\pi\\Delta f\\,t + \\phi)',
      physicalOperation:
        'Causal Butterworth LPF attenuates everything above cutoff while adding a well-defined group delay τg compensated before computing recovery NRMSE.',
      adjustableParamsText: `Cutoff=${params.lpfCutoffHz} Hz, Order=${params.lpfOrder}, Gain=${params.outputGain.toFixed(2)}×, DC block=${params.dcRemoval ? 'ON' : 'OFF'}`,
      transformationExplanation: '2fc RF ripple disappears, leaving clean baseband message scaled by cos(φ).',
      statusLabel:
        Math.abs(params.loPhaseErrorDeg - 90) <= 5
          ? 'Quadrature null (cos 90°=0)'
          : `${lab.metrics.gainNormalizedNrmsePct.toFixed(1)}% shape error`,
      statusTone:
        Math.abs(params.loPhaseErrorDeg - 90) <= 5 || lab.metrics.gainNormalizedNrmsePct > 25
          ? 'warning'
          : 'nominal',
      inputLabel: 'Raw Mixer Output v_mix(t)',
      inputTraces: [{ label: 'v_mix(t)', role: 'carrier', samples: lab.activeMixedPreLpfSamples }],
      inputSpecTraces: [{ label: 'Pre-LPF |V_mix(f)|', role: 'carrier', magValues: lab.activeMixedPreLpfSpecMagV }],
      inputStats: [{ label: 'Mix RMS', value: `${mixStats.rmsV.toFixed(3)} V` }],
      outputLabel: 'Recovered Baseband m̂(t)',
      outputTraces: [
        { label: 'Recovered m̂(t)', role: 'recovered', samples: lab.activeRecoveredSamples },
        { label: 'Aligned m(t)', role: 'theory', samples: lab.activeAlignedRefSamples, dashed: true },
      ],
      outputSpecTraces: [
        { label: '|M̂(f)|', role: 'recovered', magValues: lab.activeRecoveredSpecMagV },
        { label: '|M(f)| orig', role: 'message', magValues: lab.messageSpecMagV, dashed: true },
      ],
      outputStats: [
        { label: 'Rec RMS', value: `${recStats.rmsV.toFixed(3)} V` },
        { label: 'Post SNR', value: `${lab.metrics.postdetectionSnrDb.toFixed(1)} dB` },
      ],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(1200, params.lpfCutoffHz * 2.2),
    },

    // ======================== SQUARING LOOP (SLIDE 55) ========================
    'sq-square': {
      id: 'sq-square',
      category: 'rx',
      title: 'Square-Law Device (·)²',
      shortTag: '(·)² Squarer',
      purpose: 'Rectifies away bipolar sign inversions of m(t) to generate a discrete spectral tone at 2fc.',
      equationTex: 's^2(t) = \\frac{A_c^2 k_m^2 m^2(t)}{2}\\left[1 + \\cos(4\\pi f_c t)\\right]',
      physicalOperation:
        'Since m²(t) ≥ 0 has nonzero average power E[m²] > 0, squaring produces a coherent carrier component at 2fc along with sidebands at 2fc ± 2fm and baseband m².',
      adjustableParamsText: `Squarer input gain = ${params.squarerInputGain.toFixed(2)}×, E[m²] = ${lab.squaringLoop.meanSquareMessage.toFixed(3)} V²`,
      transformationExplanation: 'Transforms suppressed-carrier DSB-SC spectrum into baseband energy plus a strong 2fc tone.',
      inputLabel: 'Received DSB-SC r(t)',
      inputTraces: [{ label: 'r(t)', role: 'modulated', samples: lab.squaringLoop.squarerIn }],
      inputSpecTraces: [{ label: '|R(f)|', role: 'modulated', magValues: lab.rxFilteredSpecMagV }],
      inputStats: [{ label: 'r RMS', value: `${statsOf(lab.squaringLoop.squarerIn).rmsV.toFixed(3)} V` }],
      outputLabel: 'Squared Output r²(t)',
      outputTraces: [{ label: 'r²(t)', role: 'carrier', samples: lab.squaringLoop.squarerOut }],
      outputSpecTraces: [{ label: '|R²(f)| (m² & 2fc)', role: 'carrier', magValues: lab.squaringLoop.squarerSpecMagV }],
      outputStats: [
        { label: 'E[m²]', value: `${lab.squaringLoop.meanSquareMessage.toFixed(3)} V²` },
        { label: '2fc Peak', value: `${2 * fc} Hz` },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.min(fs * 0.48, fc * 2.4),
    },
    'sq-bpf': {
      id: 'sq-bpf',
      category: 'rx',
      title: 'Bandpass Filter Centered at 2fc',
      shortTag: 'BPF @ 2fc',
      purpose: 'Isolates the regenerated 2fc carrier tone while rejecting baseband m²(t) and 2fc±2fm modulation skirts.',
      equationTex: 'v_{2f_c}(t) = \\text{BPF}_{2f_c}\\!\\left\\{r^2(t)\\right\\}',
      physicalOperation:
        'A narrowband filter tuned to 2fc removes squaring cross-products and reduces noise before frequency division.',
      adjustableParamsText: `2fc BW=${params.sqBpfBandwidthHz} Hz, Tuning offset=${params.sqBpfOffsetHz} Hz`,
      transformationExplanation: 'Extracts a nearly constant-frequency carrier at 2fc whenever E[m²] > 0 and SNR permits.',
      statusLabel: `2fc SNR ${lab.squaringLoop.tone2fcSnrDb.toFixed(1)} dB`,
      statusTone: lab.squaringLoop.status === 'failed' ? 'error' : lab.squaringLoop.status === 'degraded' ? 'warning' : 'nominal',
      inputLabel: 'Squared Signal r²(t)',
      inputTraces: [{ label: 'r²(t)', role: 'carrier', samples: lab.squaringLoop.squarerOut }],
      inputSpecTraces: [{ label: '|R²(f)|', role: 'carrier', magValues: lab.squaringLoop.squarerSpecMagV }],
      inputStats: [{ label: 'r² RMS', value: `${statsOf(lab.squaringLoop.squarerOut).rmsV.toFixed(3)} V²` }],
      outputLabel: 'Selected 2fc Component',
      outputTraces: [{ label: 'v_2fc(t)', role: 'modulated', samples: lab.squaringLoop.bpf2fcOut }],
      outputSpecTraces: [{ label: '|V_2fc(f)|', role: 'modulated', magValues: specSqBpf }],
      outputStats: [
        { label: '2fc SNR', value: `${lab.squaringLoop.tone2fcSnrDb.toFixed(1)} dB` },
        { label: 'Target', value: `${2 * fc + params.sqBpfOffsetHz} Hz` },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: Math.max(0, 2 * fc - 1500),
      specMaxFreqHz: Math.min(fs * 0.48, 2 * fc + 1500),
    },
    'sq-lim': {
      id: 'sq-lim',
      category: 'rx',
      title: 'Amplitude Limiter',
      shortTag: 'Limiter',
      purpose: 'Removes slow AM modulation fluctuations left on the 2fc component.',
      equationTex: 'v_{\\text{lim}}(t) = \\tanh\\!\\left(\\frac{v_{2f_c}(t)}{V_{\\text{lim}}}\\right)',
      physicalOperation:
        'Clips positive and negative peaks at constant level so zero-crossings drive the divide-by-two flip-flop cleanly.',
      adjustableParamsText: `Limiter threshold = ${params.limiterThresholdV.toFixed(2)} V`,
      transformationExplanation: 'Flattens envelope amplitude variations while preserving zero-crossing phase.',
      inputLabel: 'Filtered 2fc Signal',
      inputTraces: [{ label: 'v_2fc(t)', role: 'modulated', samples: lab.squaringLoop.bpf2fcOut }],
      inputSpecTraces: [{ label: '|V_2fc(f)|', role: 'modulated', magValues: specSqBpf }],
      inputStats: [{ label: '2fc RMS', value: `${statsOf(lab.squaringLoop.bpf2fcOut).rmsV.toFixed(3)} V` }],
      outputLabel: 'Limited 2fc Drive',
      outputTraces: [{ label: 'v_lim(t)', role: 'carrier', samples: lab.squaringLoop.limiterOut }],
      outputSpecTraces: [{ label: '|V_lim(f)|', role: 'carrier', magValues: specLimiter }],
      outputStats: [{ label: 'Lim RMS', value: `${statsOf(lab.squaringLoop.limiterOut).rmsV.toFixed(3)} V` }],
      defaultTimeView: 'rf',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.min(fs * 0.48, 2 * fc + 1500),
    },
    'sq-div2': {
      id: 'sq-div2',
      category: 'rx',
      title: 'Frequency Divider (÷2) → Recovered Carrier fc',
      shortTag: '÷2 → fc',
      purpose: 'Halves frequency 2fc → fc to regenerate the synchronous local carrier (with ±180° ambiguity).',
      equationTex: 'c_{\\text{rec}}(t) = \\pm A_{\\text{LO}}\\cos\\!\\left(\\frac{\\theta_{2f_c}(t)}{2}\\right)',
      physicalOperation:
        'A toggle flip-flop / phase divider halves instantaneous phase. Initial state can settle at 0° OR 180°, flipping m̂(t) sign when 180° inverted.',
      adjustableParamsText: `180° phase ambiguity state = ${params.divideByTwoPhaseInvert ? '180° Inverted' : '0° In-Phase'}`,
      transformationExplanation: 'Restores clean fc line from 2fc drive, feeding the coherent product mixer.',
      statusLabel: lab.squaringLoop.statusReason,
      statusTone: lab.squaringLoop.status === 'failed' ? 'error' : lab.squaringLoop.status === 'degraded' ? 'warning' : 'nominal',
      inputLabel: 'Limited 2fc Drive',
      inputTraces: [{ label: 'v_lim(t)', role: 'carrier', samples: lab.squaringLoop.limiterOut }],
      inputSpecTraces: [{ label: '|V_lim(f)|', role: 'carrier', magValues: specLimiter }],
      inputStats: [{ label: '2fc', value: `${2 * fc} Hz` }],
      outputLabel: 'Divided Wave & Recovered fc Carrier',
      outputTraces: [
        { label: 'Recovered LO(t)', role: 'recovered', samples: lab.squaringLoop.recoveredCarrier },
        { label: 'Divided ±1', role: 'theory', samples: lab.squaringLoop.dividedOut, dashed: true },
      ],
      outputSpecTraces: [
        { label: '|C_rec(f)|', role: 'recovered', magValues: lab.squaringLoop.recoveredCarrierSpecMagV },
        { label: '|Div2(f)|', role: 'theory', magValues: specDiv2, dashed: true },
      ],
      outputStats: [
        { label: 'Phase jitter', value: `${lab.squaringLoop.phaseJitterRmsDeg.toFixed(1)}°` },
        { label: 'Status', value: lab.squaringLoop.status.toUpperCase() },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.min(fs * 0.48, fc * 2.2),
    },

    // ======================== COSTAS LOOP (SLIDE 56) ========================
    'cos-mix-i': {
      id: 'cos-mix-i',
      category: 'rx',
      title: 'I-Channel Product Detector',
      shortTag: 'I-Mixer',
      purpose: 'Mixes received DSB-SC with the in-phase VCO cosine cos(θvco).',
      equationTex: 'v_I(t) = r(t)\\cdot A_{\\text{LO}}\\cos(\\theta_{\\text{VCO}}(t))',
      physicalOperation:
        'Generates baseband I-component proportional to m(t)cos(φe) plus a 2fc product rejected by the I-arm LPF.',
      adjustableParamsText: `VCO free=${params.costasFreeRunningFreqHz} Hz, A_LO=${params.loAmpV} V`,
      transformationExplanation: 'Down-converts received signal into in-phase branch before lowpass filtering.',
      inputLabel: 'r(t) & I-Channel LO',
      inputTraces: [
        { label: 'r(t)', role: 'modulated', samples: lab.rxFilteredSamples },
        { label: 'I-LO', role: 'recovered', samples: lab.costasLoop.loI, dashed: true },
      ],
      inputSpecTraces: [{ label: '|R(f)|', role: 'modulated', magValues: lab.rxFilteredSpecMagV }],
      inputStats: [{ label: 'r RMS', value: `${rxStats.rmsV.toFixed(3)} V` }],
      outputLabel: 'I-Mixer Output v_I(t)',
      outputTraces: [{ label: 'v_I(t)', role: 'recovered', samples: lab.costasLoop.mixedI }],
      outputSpecTraces: [{ label: '|V_I(f)|', role: 'recovered', magValues: specCostasMixedI }],
      outputStats: [{ label: 'v_I RMS', value: `${statsOf(lab.costasLoop.mixedI).rmsV.toFixed(3)} V` }],
      defaultTimeView: 'rf',
      specMinFreqHz: 0,
      specMaxFreqHz: fc * 2.3,
    },
    'cos-lpf-i': {
      id: 'cos-lpf-i',
      category: 'rx',
      title: 'I-Arm Lowpass Filter → In-Phase Output I(t) & Recovered m̂(t)',
      shortTag: 'I-LPF → m̂(t)',
      purpose: 'Recovers baseband message m̂(t) ≈ K m(t)cos(φe) and feeds phase discriminator.',
      equationTex: 'I(t) = \\text{LPF}\\{v_I(t)\\} \\approx K\\,m(t)\\cos(\\phi_e(t))',
      physicalOperation:
        'As Costas loop locks (φe → 0° or 180°), |cos φe| → 1 so full message amplitude emerges cleanly on the I branch.',
      adjustableParamsText: `Arm LPF cutoff=${params.lpfCutoffHz} Hz, Lock: ${lab.costasLoop.lockLabel}`,
      transformationExplanation: 'Amplitude grows during acquisition until phase error collapses to 0° (or ±180°).',
      statusLabel: lab.costasLoop.lockLabel,
      statusTone:
        lab.costasLoop.lockStatus === 'locked-0'
          ? 'nominal'
          : lab.costasLoop.lockStatus === 'locked-180' || lab.costasLoop.lockStatus === 'acquiring'
          ? 'warning'
          : 'error',
      inputLabel: 'I-Mixer Output v_I(t)',
      inputTraces: [{ label: 'v_I(t)', role: 'carrier', samples: lab.costasLoop.mixedI }],
      inputSpecTraces: [{ label: '|V_I(f)|', role: 'carrier', magValues: specCostasMixedI }],
      inputStats: [{ label: 'Pre-LPF', value: `${statsOf(lab.costasLoop.mixedI).rmsV.toFixed(3)} V` }],
      outputLabel: 'I-Arm LPF Output I(t) / m̂(t)',
      outputTraces: [
        { label: 'I-arm (recovered)', role: 'recovered', samples: lab.costasLoop.lpfI },
        { label: 'Ref m(t)', role: 'theory', samples: lab.activeAlignedRefSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|I(f)|', role: 'recovered', magValues: specCostasLpfI }],
      outputStats: [
        { label: 'Final φe', value: `${lab.costasLoop.finalPhaseErrDeg.toFixed(1)}°` },
        { label: 'Final Δf', value: `${lab.costasLoop.finalFreqErrHz.toFixed(2)} Hz` },
      ],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(1200, params.lpfCutoffHz * 2.2),
    },
    'cos-mix-q': {
      id: 'cos-mix-q',
      category: 'rx',
      title: 'Q-Channel Product Detector (90° Shifted LO)',
      shortTag: 'Q-Mixer',
      purpose: 'Mixes received DSB-SC with the quadrature (−sin θvco) VCO arm to measure phase error.',
      equationTex: 'v_Q(t) = r(t)\\cdot \\left(-A_{\\text{LO}}\\sin\\theta_{\\text{VCO}}(t)\\right)',
      physicalOperation:
        'Orthogonal 90° LO extracts sine of phase error; polarity vanishes when locked.',
      adjustableParamsText: `Quadrature −90° shift, A_LO=${params.loAmpV} V`,
      transformationExplanation: 'Provides quadrature error signal before lowpass filtering.',
      inputLabel: 'r(t) & Q-Channel (−90°) LO',
      inputTraces: [
        { label: 'r(t)', role: 'modulated', samples: lab.rxFilteredSamples },
        { label: 'Q-LO (−90°)', role: 'carrier', samples: lab.costasLoop.loQ, dashed: true },
      ],
      inputSpecTraces: [{ label: '|R(f)|', role: 'modulated', magValues: lab.rxFilteredSpecMagV }],
      inputStats: [{ label: 'r RMS', value: `${rxStats.rmsV.toFixed(3)} V` }],
      outputLabel: 'Q-Mixer Output v_Q(t)',
      outputTraces: [{ label: 'v_Q(t)', role: 'carrier', samples: lab.costasLoop.mixedQ }],
      outputSpecTraces: [{ label: '|V_Q(f)|', role: 'carrier', magValues: specCostasMixedQ }],
      outputStats: [{ label: 'v_Q RMS', value: `${statsOf(lab.costasLoop.mixedQ).rmsV.toFixed(3)} V` }],
      defaultTimeView: 'rf',
      specMinFreqHz: 0,
      specMaxFreqHz: fc * 2.3,
    },
    'cos-lpf-q': {
      id: 'cos-lpf-q',
      category: 'rx',
      title: 'Q-Arm Lowpass Filter → Quadrature Output Q(t)',
      shortTag: 'Q-LPF',
      purpose: 'Extracts Q(t) ≈ K m(t) sin(φe), which vanishes cleanly when locked.',
      equationTex: 'Q(t) = \\text{LPF}\\{v_Q(t)\\} \\approx K\\,m(t)\\sin(\\phi_e(t))',
      physicalOperation:
        'When φe → 0° or 180°, sin(φe) → 0, collapsing Q(t) to zero while I(t) reaches full scale.',
      adjustableParamsText: `Arm LPF cutoff=${params.lpfCutoffHz} Hz`,
      transformationExplanation: 'High amplitude during unlocked pull-in; collapses toward zero once phase lock completes.',
      inputLabel: 'Q-Mixer Output v_Q(t)',
      inputTraces: [{ label: 'v_Q(t)', role: 'carrier', samples: lab.costasLoop.mixedQ }],
      inputSpecTraces: [{ label: '|V_Q(f)|', role: 'carrier', magValues: specCostasMixedQ }],
      inputStats: [{ label: 'Pre-LPF', value: `${statsOf(lab.costasLoop.mixedQ).rmsV.toFixed(3)} V` }],
      outputLabel: 'Q-Arm LPF Output Q(t)',
      outputTraces: [{ label: 'Q(t) → 0 at lock', role: 'carrier', samples: lab.costasLoop.lpfQ }],
      outputSpecTraces: [{ label: '|Q(f)|', role: 'carrier', magValues: specCostasLpfQ }],
      outputStats: [{ label: 'Q RMS', value: `${statsOf(lab.costasLoop.lpfQ).rmsV.toFixed(3)} V` }],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(1200, params.lpfCutoffHz * 2.2),
    },
    'cos-disc': {
      id: 'cos-disc',
      category: 'rx',
      title: 'Costas Phase Discriminator (I × Q)',
      shortTag: 'Disc I·Q',
      purpose: 'Cancels the bipolar sign flips of m(t) by forming I(t)·Q(t) ∝ m²(t) sin(2φe).',
      equationTex: 'e(t) = K_d\\,I(t)Q(t) \\propto K_d m^2(t)\\sin(2\\phi_e)',
      physicalOperation:
        'Multiplying I and Q squares m(t), making error sign depend ONLY on sin(2φe). Equilibria 0° and 180° have positive slope +2 (stable), while ±90° has slope −2 (unstable).',
      adjustableParamsText: `Kd = ${params.costasPhaseDetectorGain.toFixed(2)}`,
      transformationExplanation: 'Nonzero polarity steers the loop filter until sin(2φe) → 0.',
      inputLabel: 'Arm Outputs I(t) & Q(t)',
      inputTraces: [
        { label: 'I(t)', role: 'recovered', samples: lab.costasLoop.lpfI },
        { label: 'Q(t)', role: 'carrier', samples: lab.costasLoop.lpfQ, dashed: true },
      ],
      inputSpecTraces: [
        { label: '|I(f)|', role: 'recovered', magValues: specCostasLpfI },
        { label: '|Q(f)|', role: 'carrier', magValues: specCostasLpfQ, dashed: true },
      ],
      inputStats: [
        { label: 'I RMS', value: `${statsOf(lab.costasLoop.lpfI).rmsV.toFixed(3)} V` },
        { label: 'Q RMS', value: `${statsOf(lab.costasLoop.lpfQ).rmsV.toFixed(3)} V` },
      ],
      outputLabel: 'Phase Discriminator e(t)',
      outputTraces: [{ label: 'e(t) = Kd·I·Q', role: 'modulated', samples: lab.costasLoop.discriminator }],
      outputSpecTraces: [{ label: '|E(f)|', role: 'modulated', magValues: specCostasDisc }],
      outputStats: [{ label: 'e_final mean', value: `${statsOf(lab.costasLoop.discriminator.subarray(Math.floor(lab.sampleCount * 0.8))).dcV.toFixed(4)} V` }],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(900, params.messageFreqHz * 4),
    },
    'cos-loop': {
      id: 'cos-loop',
      category: 'rx',
      title: '2nd-Order PI Loop Filter → VCO Control',
      shortTag: 'Loop Filter',
      purpose: 'Integrates phase error to hold steady-state frequency tracking with zero steady phase lag.',
      equationTex: 'v_{\\text{ctrl}}(t) = K_p e(t) + K_i \\int_0^t e(\\tau)\\,d\\tau',
      physicalOperation:
        'A proportional-integral (PI) Type-2 loop filter sets natural bandwidth BW and damping ζ, integrating until VCO matches any constant carrier frequency offset Δf.',
      adjustableParamsText: `Loop BW=${params.costasLoopBwHz} Hz, Damping ζ=${params.costasDampingZeta.toFixed(2)}`,
      transformationExplanation: 'Filter output converges to the exact VCO control voltage Δf / Kv needed to sustain lock.',
      inputLabel: 'Discriminator e(t)',
      inputTraces: [{ label: 'e(t)', role: 'modulated', samples: lab.costasLoop.discriminator }],
      inputSpecTraces: [{ label: '|E(f)|', role: 'modulated', magValues: specCostasDisc }],
      inputStats: [{ label: 'Loop BW', value: `${params.costasLoopBwHz} Hz` }],
      outputLabel: 'VCO Control Voltage v_ctrl(t)',
      outputTraces: [{ label: 'v_ctrl(t) (V)', role: 'theory', samples: lab.costasLoop.vcoControlV }],
      outputSpecTraces: [{ label: '|V_ctrl(f)|', role: 'theory', magValues: specCostasCtrl }],
      outputStats: [
        { label: 'ζ', value: `${params.costasDampingZeta.toFixed(2)}` },
        { label: 'Settling', value: lab.costasLoop.settlingTimeMs !== null ? `${lab.costasLoop.settlingTimeMs.toFixed(1)} ms` : 'Not locked' },
      ],
      defaultTimeView: 'full',
      specMinFreqHz: 0,
      specMaxFreqHz: 600,
    },
    'cos-vco': {
      id: 'cos-vco',
      category: 'rx',
      title: 'Voltage-Controlled Oscillator (VCO) & ±90° Splitter',
      shortTag: 'VCO (0°/90°)',
      purpose: 'Generates coherent I (0°) and Q (−90°) feedback carriers at f_free + Kv v_ctrl(t).',
      equationTex: 'f_{\\text{VCO}}(t) = f_{\\text{free}} + K_v\\,v_{\\text{ctrl}}(t)',
      physicalOperation:
        'Steered by the loop filter until its frequency and phase track the suppressed incoming carrier, feeding both I and Q product detectors.',
      adjustableParamsText: `f_free=${(fc - params.costasInitFreqErrHz).toFixed(0)} Hz, Kv=${params.costasVcoSensitivityHzPerV} Hz/V`,
      transformationExplanation: 'Closes the feedback loop so phase error φe converges to 0° or 180°.',
      statusLabel: lab.costasLoop.lockLabel,
      statusTone: lab.costasLoop.lockStatus === 'locked-0' ? 'nominal' : lab.costasLoop.lockStatus === 'unlocked' ? 'error' : 'warning',
      inputLabel: 'VCO Instantaneous Frequency f_vco(t)',
      inputTraces: [{ label: 'v_ctrl(t)', role: 'theory', samples: lab.costasLoop.vcoControlV }],
      inputSpecTraces: [{ label: '|V_ctrl(f)|', role: 'theory', magValues: specCostasCtrl }],
      inputStats: [
        { label: 'Kv', value: `${params.costasVcoSensitivityHzPerV} Hz/V` },
        { label: 'f_free', value: `${(fc - params.costasInitFreqErrHz).toFixed(0)} Hz` },
      ],
      outputLabel: 'Closed-Loop I & Q LO Feedback',
      outputTraces: [
        { label: 'I-LO (cos)', role: 'recovered', samples: lab.costasLoop.loI },
        { label: 'Q-LO (−sin)', role: 'carrier', samples: lab.costasLoop.loQ, dashed: true },
      ],
      outputSpecTraces: [{ label: '|VCO(f)|', role: 'recovered', magValues: specCostasVco }],
      outputStats: [
        { label: 'Final Δf', value: `${lab.costasLoop.finalFreqErrHz.toFixed(2)} Hz` },
        { label: 'Final φe', value: `${lab.costasLoop.finalPhaseErrDeg.toFixed(1)}°` },
      ],
      defaultTimeView: 'rf',
      specMinFreqHz: carrierViewMin,
      specMaxFreqHz: carrierViewMax,
    },
  };

  return nodes;
}
