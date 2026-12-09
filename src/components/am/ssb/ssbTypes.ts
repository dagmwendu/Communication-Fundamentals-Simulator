import { computeStageSpectrum } from '../../../engine/amplitudeModulation';
import type { SsbLabParams, SsbLabResult } from '../../../engine/ssbLab';
import type { SpectrumTrace } from '../../plots/SpectrumPlot';
import type { TimeSeriesTrace } from '../../plots/TimePlot';

export type SsbDiagramKind =
  | 'gen-filter-direct'
  | 'gen-filter-lowif'
  | 'gen-hilbert'
  | 'gen-weaver'
  | 'rx-coherent';

export interface SsbNodeStat {
  label: string;
  value: string;
}

export interface SsbInspectedNode {
  id: string;
  shortTag: string;
  title: string;
  purpose: string;
  physicalOperation: string;
  equationTex: string;
  adjustableParamsText: string;
  transformationExplanation: string;
  statusLabel?: string;
  statusTone?: 'nominal' | 'warning' | 'error';
  defaultTimeView: 'rf' | 'full';
  inputLabel: string;
  inputTraces: TimeSeriesTrace[];
  inputSpecTraces: SpectrumTrace[];
  inputStats: SsbNodeStat[];
  outputLabel: string;
  outputTraces: TimeSeriesTrace[];
  outputSpecTraces: SpectrumTrace[];
  outputStats?: SsbNodeStat[];
  specMinFreqHz?: number;
  specMaxFreqHz: number;
  extraKind?: 'filter-bpf' | 'hilbert-phase' | 'if-sharpness' | 'orig-vs-rec';
}

function peakV(vec: Float32Array): number {
  let p = 0;
  for (let i = 0; i < vec.length; i++) {
    const a = Math.abs(vec[i]);
    if (a > p) p = a;
  }
  return p;
}

function rmsV(vec: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  return Math.sqrt(sum / Math.max(1, vec.length));
}

export function getActiveTxDiagramKind(params: SsbLabParams): SsbDiagramKind {
  if (params.method === 'filter') {
    return params.filterTopology === 'low-if' ? 'gen-filter-lowif' : 'gen-filter-direct';
  }
  if (params.method === 'weaver') return 'gen-weaver';
  return 'gen-hilbert';
}

export function getDiagramNodeOrder(kind: SsbDiagramKind): string[] {
  switch (kind) {
    case 'gen-filter-direct':
      return ['tx-msg', 'tx-mod', 'tx-bpf'];
    case 'gen-filter-lowif':
      return ['tx-msg', 'tx-if-mod', 'tx-if-bpf', 'tx-upconv'];
    case 'gen-hilbert':
      return ['tx-msg', 'tx-hilbert', 'tx-iq-mixers', 'tx-combiner'];
    case 'gen-weaver':
      return ['tx-msg', 'tx-w-mix1', 'tx-w-lpf', 'tx-w-mix2', 'tx-w-comb'];
    case 'rx-coherent':
      return ['rx-ch', 'rx-bpf', 'rx-prod', 'rx-lpf'];
  }
}

export function buildSsbNodeCatalog(
  lab: SsbLabResult,
  params: SsbLabParams,
): Record<string, SsbInspectedNode> {
  const sr = lab.sampleRateHz;
  const fc = params.carrierHz;
  const effFc = lab.weaverEffectiveCarrierHz;
  const sbLabel = params.sideband.toUpperCase();
  const baseMsgMaxHz = Math.max(1400, lab.messageBwHz * 2.2);
  const rfLow = Math.max(0, (params.method === 'weaver' ? effFc : fc) - Math.max(1500, lab.messageBwHz * 1.8));
  const rfHigh = (params.method === 'weaver' ? effFc : fc) + Math.max(1500, lab.messageBwHz * 1.8);

  // Lazy-ish computed intermediate spectra needed by specific inspector blocks
  const cSpec = { magV: lab.loMagV }; // placeholder overridden below for tx carrier
  void cSpec;
  const txCarrierSpec = computeStageSpectrum(lab.carrierSamples, sr);
  const dsbIfSpec = computeStageSpectrum(lab.dsbIfSamples, sr);
  const ifFiltSpec = computeStageSpectrum(lab.filterIfFilteredSamples, sr);
  const upLoSpec = computeStageSpectrum(lab.upConvLoSamples, sr);
  const phISpec = computeStageSpectrum(lab.phIBranchSamples, sr);
  const phQSpec = computeStageSpectrum(lab.phQBranchSamples, sr);
  const wMix1ISpec = computeStageSpectrum(lab.weaverMix1ISamples, sr);
  const wLpfISpec = computeStageSpectrum(lab.weaverLpfISamples, sr);
  const wLpfQSpec = computeStageSpectrum(lab.weaverLpfQSamples, sr);
  const wMix2ISpec = computeStageSpectrum(lab.weaverMix2ISamples, sr);
  const wMix2QSpec = computeStageSpectrum(lab.weaverMix2QSamples, sr);

  const txMsgNode: SsbInspectedNode = {
    id: 'tx-msg',
    shortTag: 'SOURCE & OSC',
    title: 'Baseband Message m(t) & Reference Carrier Oscillator',
    purpose: 'Supplies the real-valued baseband signal m(t) (bandwidth W) and carrier reference.',
    physicalOperation: 'Synthesizes clean baseband waveform and sinusoidal carrier at Ac cos(2πfc t).',
    equationTex: `m(t),\\quad c(t)=A_c\\cos(2\\pi f_c t),\\; W\\approx ${lab.messageBwHz.toFixed(0)}\\text{ Hz}`,
    adjustableParamsText: `Am = ${params.messageAmpV.toFixed(2)} V, fm = ${params.messageFreqHz} Hz, fc = ${fc} Hz, Ac = ${params.carrierAmpV.toFixed(2)} V`,
    transformationExplanation: 'Clean baseband signal occupies 0..W Hz before translation.',
    statusLabel: `W = ${lab.messageBwHz.toFixed(0)} Hz`,
    statusTone: 'nominal',
    defaultTimeView: 'full',
    inputLabel: 'Signal generator parameters',
    inputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
    inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.msgMagV }],
    inputStats: [
      { label: 'Peak |m|', value: `${peakV(lab.messageSamples).toFixed(2)} V` },
      { label: 'BW W', value: `${lab.messageBwHz.toFixed(0)} Hz` },
    ],
    outputLabel: 'm(t) & carrier c(t)',
    outputTraces: [
      { label: 'm(t)', role: 'message', samples: lab.messageSamples },
      { label: 'c(t)', role: 'carrier', samples: lab.carrierSamples, dashed: true },
    ],
    outputSpecTraces: [
      { label: '|M(f)|', role: 'message', magValues: lab.msgMagV },
      { label: '|C(f)|', role: 'carrier', magValues: txCarrierSpec.magV },
    ],
    inputStats_: undefined,
    specMinFreqHz: 0,
    specMaxFreqHz: Math.max(rfHigh, fc + 1400),
  } as SsbInspectedNode;

  const nodes: Record<string, SsbInspectedNode> = {
    'tx-msg': txMsgNode,

    // Gen I Direct
    'tx-mod': {
      id: 'tx-mod',
      shortTag: 'GEN I · PRODUCT MOD',
      title: 'Product Modulator → DSB-SC Intermediate Signal',
      purpose: 'Shifts M(f) to fc − W..fc + W while suppressing the discrete carrier line.',
      physicalOperation: 'Balanced multiplier forms s_DSB(t) = Ac · m(t) · cos(2πfc t) with both sidebands.',
      equationTex: 's_{\\text{DSB-SC}}(t) = A_c\\,m(t)\\cos(2\\pi f_c t)',
      adjustableParamsText: `fc = ${fc} Hz, Ac = ${params.carrierAmpV.toFixed(2)} V`,
      transformationExplanation: 'Creates symmetric LSB (fc−W..fc) and USB (fc..fc+W) totaling 2W bandwidth.',
      statusLabel: `DSB BW = ${(2 * lab.messageBwHz).toFixed(0)} Hz`,
      statusTone: 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'm(t) and carrier c(t)',
      inputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.msgMagV }],
      inputStats: [{ label: 'm RMS', value: `${rmsV(lab.messageSamples).toFixed(3)} V` }],
      outputLabel: 's_DSB-SC(t) (both sidebands)',
      outputTraces: [{ label: 's_DSB-SC(t)', role: 'carrier', samples: lab.dsbScSamples }],
      outputSpecTraces: [{ label: '|S_DSB(f)|', role: 'carrier', magValues: lab.dsbMagV }],
      inputStats_: undefined,
      specMinFreqHz: Math.max(0, fc - 1600),
      specMaxFreqHz: fc + 1600,
    } as SsbInspectedNode,

    'tx-bpf': {
      id: 'tx-bpf',
      shortTag: 'GEN I · SSB BPF',
      title: `Selectable ${sbLabel} Band-Pass Filter (Order ${params.filterOrder})`,
      purpose: `Passes ${sbLabel} and attenuates the unwanted opposite sideband across transition ΔB.`,
      physicalOperation: `Applies bandpass skirt around ${lab.filterEffectiveCenterHz.toFixed(0)} Hz with ${params.filterStopbandAttenDb} dB stopband floor.`,
      equationTex: `s_{\\text{${sbLabel}}}(t) = h_{\\text{BPF}}(t) * s_{\\text{DSB-SC}}(t)`,
      adjustableParamsText: `Width = ${params.filterPassbandWidthHz} Hz, Trans = ${params.filterTransitionBwHz} Hz, Order = ${params.filterOrder}, Stopband = ${params.filterStopbandAttenDb} dB`,
      transformationExplanation:
        lab.unwantedSuppressionDb < 20
          ? 'Poor filter transition/order leaves strong unwanted-sideband leakage!'
          : `Steep skirt achieves ${lab.unwantedSuppressionDb.toFixed(1)} dB unwanted-sideband rejection.`,
      statusLabel: `Rejection ${lab.unwantedSuppressionDb.toFixed(1)} dB`,
      statusTone: lab.unwantedSuppressionDb < 20 ? 'warning' : 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 's_DSB-SC(t) (2W spectrum)',
      inputTraces: [{ label: 's_DSB-SC(t)', role: 'carrier', samples: lab.dsbScSamples }],
      inputSpecTraces: [{ label: '|S_DSB(f)|', role: 'carrier', magValues: lab.dsbMagV }],
      inputStats: [{ label: 'DSB RMS', value: `${rmsV(lab.dsbScSamples).toFixed(3)} V` }],
      outputLabel: `Filtered ${sbLabel} s_SSB(t)`,
      outputTraces: [{ label: `s_${sbLabel}(t)`, role: 'modulated', samples: lab.filterOutSamples }],
      outputSpecTraces: [
        { label: `|S_${sbLabel}(f)|`, role: 'modulated', magValues: lab.activeSsbMagV },
        { label: '|S_DSB(f)|', role: 'carrier', magValues: lab.dsbMagV, dashed: true },
      ],
      specMinFreqHz: Math.max(0, fc - 1600),
      specMaxFreqHz: fc + 1600,
      extraKind: 'filter-bpf',
    },

    // Gen I Low-IF
    'tx-if-mod': {
      id: 'tx-if-mod',
      shortTag: 'LOW-IF · MOD 1',
      title: `Low-IF Product Modulator (f_IF = ${params.lowIfHz} Hz)`,
      purpose: 'Generates DSB-SC at a low intermediate frequency where steep filtering is feasible.',
      physicalOperation: 'Multiplies m(t) by Ac cos(2π f_IF t) to place sidebands at f_IF ± W.',
      equationTex: `s_{\\text{DSB,IF}}(t) = A_c\\,m(t)\\cos(2\\pi f_{\\text{IF}}t),\\; f_{\\text{IF}}=${params.lowIfHz}\\text{ Hz}`,
      adjustableParamsText: `f_IF = ${params.lowIfHz} Hz, Ac = ${params.carrierAmpV.toFixed(2)} V`,
      transformationExplanation: 'Low f_IF allows a fixed transition width (e.g. 600 Hz) to have a much larger Δf/f ratio.',
      statusLabel: `f_IF = ${params.lowIfHz} Hz`,
      statusTone: 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'Baseband m(t)',
      inputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.msgMagV }],
      inputStats: [{ label: 'W', value: `${lab.messageBwHz.toFixed(0)} Hz` }],
      outputLabel: 's_DSB,IF(t)',
      outputTraces: [{ label: 'DSB at IF', role: 'carrier', samples: lab.dsbIfSamples }],
      outputSpecTraces: [{ label: '|S_DSB,IF(f)|', role: 'carrier', magValues: dsbIfSpec.magV }],
      specMinFreqHz: 0,
      specMaxFreqHz: params.lowIfHz + 1500,
      extraKind: 'if-sharpness',
    },

    'tx-if-bpf': {
      id: 'tx-if-bpf',
      shortTag: 'LOW-IF · CRYSTAL BPF',
      title: `Crystal / Mechanical ${sbLabel} IF Filter`,
      purpose: 'Strips unwanted sideband cleanly at the low IF before frequency up-conversion.',
      physicalOperation: `Bandpass filters around f_IF ± W/2 with order ${params.filterOrder} and ${params.filterTransitionBwHz} Hz skirt.`,
      equationTex: `s_{\\text{SSB,IF}}(t) = \\text{BPF}_{\\text{IF}}\\{s_{\\text{DSB,IF}}(t)\\}`,
      adjustableParamsText: `f_IF = ${params.lowIfHz} Hz, Trans = ${params.filterTransitionBwHz} Hz, Order = ${params.filterOrder}`,
      transformationExplanation: `Achieves ${lab.unwantedSuppressionDb.toFixed(1)} dB IF sideband rejection.`,
      statusLabel: `${lab.unwantedSuppressionDb.toFixed(1)} dB supp.`,
      statusTone: lab.unwantedSuppressionDb < 20 ? 'warning' : 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 's_DSB,IF(t)',
      inputTraces: [{ label: 'DSB at IF', role: 'carrier', samples: lab.dsbIfSamples }],
      inputSpecTraces: [{ label: '|S_DSB,IF(f)|', role: 'carrier', magValues: dsbIfSpec.magV }],
      inputStats: [{ label: 'IF Center', value: `${params.lowIfHz} Hz` }],
      outputLabel: `Filtered ${sbLabel} at IF`,
      outputTraces: [{ label: 'SSB at IF', role: 'modulated', samples: lab.filterIfFilteredSamples }],
      outputSpecTraces: [{ label: '|S_SSB,IF(f)|', role: 'modulated', magValues: ifFiltSpec.magV }],
      specMinFreqHz: 0,
      specMaxFreqHz: params.lowIfHz + 1500,
    },

    'tx-upconv': {
      id: 'tx-upconv',
      shortTag: 'LOW-IF · UP-CONVERTER',
      title: 'Mixer / Up-Converter + RF Image BPF → Final fc',
      purpose: 'Translates clean IF SSB signal up to target RF carrier without steep RF filters.',
      physicalOperation: 'Multiplies IF SSB by 2 cos(2π f_up t) and selects sum band f_IF + f_up with wide RF filter.',
      equationTex: `f_c = f_{\\text{IF}} + f_{\\text{up}} = ${params.lowIfHz} + ${params.upConvAutoTrack ? Math.max(200, fc - params.lowIfHz) : params.upConvOscHz}\\text{ Hz}`,
      adjustableParamsText: `f_up = ${params.upConvAutoTrack ? Math.max(200, fc - params.lowIfHz) : params.upConvOscHz} Hz`,
      transformationExplanation: 'Image at f_up − f_IF is far separated (2·f_IF away), so a gentle RF filter removes it easily.',
      statusLabel: `RF SSB @ ${lab.filterEffectiveCenterHz.toFixed(0)} Hz`,
      statusTone: 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'SSB at IF + Up-Conv LO',
      inputTraces: [
        { label: 'IF SSB', role: 'modulated', samples: lab.filterIfFilteredSamples },
        { label: 'Up LO', role: 'carrier', samples: lab.upConvLoSamples, dashed: true },
      ],
      inputSpecTraces: [
        { label: '|S_SSB,IF(f)|', role: 'modulated', magValues: ifFiltSpec.magV },
        { label: '|LO_up(f)|', role: 'carrier', magValues: upLoSpec.magV },
      ],
      inputStats: [{ label: 'IF RMS', value: `${rmsV(lab.filterIfFilteredSamples).toFixed(3)} V` }],
      outputLabel: 'Final RF SSB s_SSB(t)',
      outputTraces: [{ label: `RF ${sbLabel}`, role: 'modulated', samples: lab.filterOutSamples }],
      outputSpecTraces: [{ label: `|S_${sbLabel}(f)|`, role: 'modulated', magValues: lab.activeSsbMagV }],
      specMinFreqHz: rfLow,
      specMaxFreqHz: Math.max(rfHigh, params.lowIfHz + 2000),
    },

    // Gen II Phase-Shift
    'tx-hilbert': {
      id: 'tx-hilbert',
      shortTag: 'GEN II · −90° HILBERT',
      title: `Wideband −90° Hilbert Phase Shifter (${params.hilbertMode === 'fir' ? `${params.hilbertFirTaps}-Tap FIR` : 'Ideal FFT'})`,
      purpose: 'Shifts every positive frequency component of m(t) by −90° (and −f by +90°).',
      physicalOperation: 'Applies H(f) = −j sgn(f) plus tunable phase perturbation δφ_H.',
      equationTex: `\\hat{m}(t) = \\mathcal{H}\\{m(t)\\},\\; H(f)=-j\\,\\text{sgn}(f)\\cdot e^{j\\delta\\phi_H}`,
      adjustableParamsText: `Mode = ${params.hilbertMode}, Taps = ${params.hilbertFirTaps}, δφ_H = ${params.hilbertPhaseErrorDeg}°`,
      transformationExplanation: 'Keeps |M̂(f)| = |M(f)| while placing m̂(t) in quadrature with m(t).',
      statusLabel:
        Math.abs(params.hilbertPhaseErrorDeg) > 1
          ? `Phase error ${params.hilbertPhaseErrorDeg}°`
          : 'All-pass |H|=1',
      statusTone: Math.abs(params.hilbertPhaseErrorDeg) > 1 ? 'warning' : 'nominal',
      defaultTimeView: 'full',
      inputLabel: 'Baseband m(t)',
      inputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.msgMagV }],
      inputStats: [{ label: 'm RMS', value: `${rmsV(lab.messageSamples).toFixed(3)} V` }],
      outputLabel: 'Hilbert transform m̂(t)',
      outputTraces: [
        { label: 'm̂(t)', role: 'carrier', samples: lab.hilbertUsedSamples },
        { label: 'm(t)', role: 'message', samples: lab.messageSamples, dashed: true },
      ],
      outputSpecTraces: [
        { label: '|M̂(f)|', role: 'carrier', magValues: lab.hilbMagV },
        { label: '|M(f)|', role: 'message', magValues: lab.msgMagV, dashed: true },
      ],
      specMinFreqHz: 0,
      specMaxFreqHz: baseMsgMaxHz,
      extraKind: 'hilbert-phase',
    },

    'tx-iq-mixers': {
      id: 'tx-iq-mixers',
      shortTag: 'GEN II · I/Q MODS',
      title: 'Balanced I & Q Product Modulators + 90° Carrier Shifter',
      purpose: 'Forms two balanced DSB-SC branches whose unwanted sidebands have opposite phase.',
      physicalOperation: 'Branch 1 computes gI·(Ac/2)·m·cos(ωct); Branch 2 computes gQ·(Ac/2)·m̂·sin(ωct + δθc).',
      equationTex: 'I(t)=\\frac{A_c}{2}g_I m\\cos\\omega_c t,\\quad Q(t)=\\frac{A_c}{2}g_Q\\hat{m}\\sin(\\omega_c t+\\delta\\theta_c)',
      adjustableParamsText: `gI = ${params.iChannelGain.toFixed(2)}, gQ = ${params.qChannelGain.toFixed(2)}, δθc = ${params.carrierQuadPhaseErrorDeg}°`,
      transformationExplanation: 'Individually I(t) and Q(t) still occupy 2W; imbalance spoils exact sideband matching.',
      statusLabel:
        Math.abs(params.iChannelGain - params.qChannelGain) > 0.02 || Math.abs(params.carrierQuadPhaseErrorDeg) > 1
          ? 'I/Q imbalanced'
          : 'I/Q matched',
      statusTone:
        Math.abs(params.iChannelGain - params.qChannelGain) > 0.02 || Math.abs(params.carrierQuadPhaseErrorDeg) > 1
          ? 'warning'
          : 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'm(t), m̂(t), cos, sin',
      inputTraces: [
        { label: 'm(t)', role: 'message', samples: lab.messageSamples },
        { label: 'm̂(t)', role: 'carrier', samples: lab.hilbertUsedSamples, dashed: true },
      ],
      inputSpecTraces: [{ label: '|M̂(f)|', role: 'carrier', magValues: lab.hilbMagV }],
      inputStats: [{ label: 'gQ/gI', value: (params.qChannelGain / Math.max(0.01, params.iChannelGain)).toFixed(2) }],
      outputLabel: 'I-arm & Q-arm DSB-SC waveforms',
      outputTraces: [
        { label: 'I(t)', role: 'theory', samples: lab.phIBranchSamples },
        { label: 'Q(t)', role: 'carrier', samples: lab.phQBranchSamples, dashed: true },
      ],
      outputSpecTraces: [
        { label: '|I(f)|', role: 'theory', magValues: phISpec.magV },
        { label: '|Q(f)|', role: 'carrier', magValues: phQSpec.magV, dashed: true },
      ],
      specMinFreqHz: rfLow,
      specMaxFreqHz: rfHigh,
    },

    'tx-combiner': {
      id: 'tx-combiner',
      shortTag: `GEN II · ${sbLabel} COMBINER`,
      title: `Summing/Subtracting Combiner (${params.sideband === 'usb' ? 'I − Q → USB' : 'I + Q → LSB'})`,
      purpose: 'Reinforces the wanted sideband and cancels the unwanted sideband by quadrature phase opposition.',
      physicalOperation: params.sideband === 'usb' ? 'Computes s_USB = I(t) − Q(t).' : 'Computes s_LSB = I(t) + Q(t).',
      equationTex:
        params.sideband === 'usb'
          ? 's_{\\text{USB}}(t)=I(t)-Q(t)'
          : 's_{\\text{LSB}}(t)=I(t)+Q(t)',
      adjustableParamsText: `Sideband = ${sbLabel}, Supp = ${lab.unwantedSuppressionDb.toFixed(1)} dB`,
      transformationExplanation:
        lab.unwantedSuppressionDb < 22
          ? 'I/Q phase or gain mismatch leaves residual unwanted sideband energy!'
          : 'Clean wideband cancellation without steep RF bandpass filters.',
      statusLabel: `Supp. ${lab.unwantedSuppressionDb.toFixed(1)} dB`,
      statusTone: lab.unwantedSuppressionDb < 22 ? 'warning' : 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'I(t) & Q(t) branches',
      inputTraces: [
        { label: 'I(t)', role: 'theory', samples: lab.phIBranchSamples },
        { label: 'Q(t)', role: 'carrier', samples: lab.phQBranchSamples, dashed: true },
      ],
      inputSpecTraces: [{ label: '|I(f)| (both SB)', role: 'theory', magValues: phISpec.magV }],
      inputStats: [{ label: 'I RMS', value: `${rmsV(lab.phIBranchSamples).toFixed(3)} V` }],
      outputLabel: `SSB ${sbLabel} output`,
      outputTraces: [{ label: `s_${sbLabel}(t)`, role: 'modulated', samples: lab.phOutSamples }],
      outputSpecTraces: [
        { label: `|S_${sbLabel}(f)|`, role: 'modulated', magValues: lab.activeSsbMagV },
        { label: 'Ideal Ref', role: 'theory', magValues: lab.phIdealRefMagV, dashed: true },
      ],
      specMinFreqHz: rfLow,
      specMaxFreqHz: rfHigh,
    },

    // Gen III Weaver
    'tx-w-mix1': {
      id: 'tx-w-mix1',
      shortTag: 'WEAVER · STAGE 1',
      title: `Weaver Stage-1 Quadrature Mixers (OSC 1 f1 = ${params.weaverF1Hz} Hz)`,
      purpose: 'Avoids a wideband −90° Hilbert shifter by folding the baseband message around f1 first.',
      physicalOperation: 'Multiplies m(t) by 2cos(2π f1 t) and −2sin(2π f1 t).',
      equationTex: `v_{I1}=2m\\cos(2\\pi f_1 t),\\quad v_{Q1}=-2m\\sin(2\\pi f_1 t)`,
      adjustableParamsText: `f1 = ${params.weaverF1Hz} Hz`,
      transformationExplanation: 'Shifts baseband tones to |f − f1| (wanted low-freq) and f + f1 (double-freq to LPF next).',
      statusLabel: `f1 = ${params.weaverF1Hz} Hz`,
      statusTone: 'nominal',
      defaultTimeView: 'full',
      inputLabel: 'Baseband m(t)',
      inputTraces: [{ label: 'm(t)', role: 'message', samples: lab.messageSamples }],
      inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: lab.msgMagV }],
      inputStats: [{ label: 'W', value: `${lab.messageBwHz.toFixed(0)} Hz` }],
      outputLabel: 'Stage-1 Quadrature Mixer I/Q',
      outputTraces: [
        { label: 'Mix1 I', role: 'theory', samples: lab.weaverMix1ISamples },
        { label: 'Mix1 Q', role: 'carrier', samples: lab.weaverMix1QSamples, dashed: true },
      ],
      outputSpecTraces: [{ label: '|Mix1 I(f)|', role: 'theory', magValues: wMix1ISpec.magV }],
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(1800, params.weaverF1Hz + lab.messageBwHz + 400),
    },

    'tx-w-lpf': {
      id: 'tx-w-lpf',
      shortTag: 'WEAVER · SYM LPFs',
      title: `Weaver Low-Pass Filters (fc_LPF = ${params.weaverLpfCutoffHz} Hz, Order ${params.weaverLpfOrder})`,
      purpose: 'Removes the f + f1 sum products, leaving only centered baseband difference terms.',
      physicalOperation: 'Identical steep LPFs process I and Q branches cleanly at baseband frequencies.',
      equationTex: `v_{I2},\\,v_{Q2} = \\text{LPF}_{${params.weaverLpfCutoffHz}\\text{ Hz}}\\{v_{I1},\\,v_{Q1}\\}`,
      adjustableParamsText: `LPF cutoff = ${params.weaverLpfCutoffHz} Hz, Order = ${params.weaverLpfOrder}`,
      transformationExplanation: 'Because filtering is at lowpass baseband, very tight channel selectivity is achieved easily.',
      statusLabel: `LPF ${params.weaverLpfCutoffHz} Hz`,
      statusTone: params.weaverLpfCutoffHz < Math.abs(lab.messageBwHz - params.weaverF1Hz) ? 'warning' : 'nominal',
      defaultTimeView: 'full',
      inputLabel: 'Stage-1 Mixer I/Q',
      inputTraces: [{ label: 'Mix1 I', role: 'theory', samples: lab.weaverMix1ISamples }],
      inputSpecTraces: [{ label: '|Mix1 I(f)|', role: 'theory', magValues: wMix1ISpec.magV }],
      inputStats: [{ label: 'f1', value: `${params.weaverF1Hz} Hz` }],
      outputLabel: 'Filtered I/Q Baseband',
      outputTraces: [
        { label: 'LPF I', role: 'theory', samples: lab.weaverLpfISamples },
        { label: 'LPF Q', role: 'carrier', samples: lab.weaverLpfQSamples, dashed: true },
      ],
      outputSpecTraces: [
        { label: '|LPF I(f)|', role: 'theory', magValues: wLpfISpec.magV },
        { label: '|LPF Q(f)|', role: 'carrier', magValues: wLpfQSpec.magV, dashed: true },
      ],
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(1200, params.weaverF1Hz + lab.messageBwHz),
    },

    'tx-w-mix2': {
      id: 'tx-w-mix2',
      shortTag: 'WEAVER · STAGE 2',
      title: `Weaver Stage-2 Up-Mixers (OSC 2 f2 = ${lab.weaverEffectiveF2Hz.toFixed(0)} Hz)`,
      purpose: 'Translates the folded LPF signals to the final RF band around fc.',
      physicalOperation: 'Multiplies LPF I/Q by cos(2π f2 t) and gQ sin(2π f2 t + δθ) where f2 = fc ± f1.',
      equationTex: `I_2=\\tfrac{A_c}{2}v_{I2}\\cos(2\\pi f_2 t),\\; Q_2=\\tfrac{A_c}{2}g_Q v_{Q2}\\sin(2\\pi f_2 t+\\delta\\theta)`,
      adjustableParamsText: `f2 = ${lab.weaverEffectiveF2Hz.toFixed(0)} Hz, ΔG = ${params.weaverIqGainImbalancePct}%, δθ = ${params.weaverQuadPhaseErrorDeg}°`,
      transformationExplanation: 'Stage-2 imbalance creates an in-band quadrature image mirrored across f2!',
      statusLabel: `f2 = ${lab.weaverEffectiveF2Hz.toFixed(0)} Hz`,
      statusTone:
        Math.abs(params.weaverIqGainImbalancePct) > 2 || Math.abs(params.weaverQuadPhaseErrorDeg) > 2
          ? 'warning'
          : 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'LPF I/Q',
      inputTraces: [
        { label: 'LPF I', role: 'theory', samples: lab.weaverLpfISamples },
        { label: 'LPF Q', role: 'carrier', samples: lab.weaverLpfQSamples, dashed: true },
      ],
      inputSpecTraces: [{ label: '|LPF I(f)|', role: 'theory', magValues: wLpfISpec.magV }],
      inputStats: [{ label: 'f2', value: `${lab.weaverEffectiveF2Hz.toFixed(0)} Hz` }],
      outputLabel: 'Stage-2 RF Mixer I2 & Q2',
      outputTraces: [
        { label: 'Mix2 I', role: 'theory', samples: lab.weaverMix2ISamples },
        { label: 'Mix2 Q', role: 'carrier', samples: lab.weaverMix2QSamples, dashed: true },
      ],
      outputSpecTraces: [
        { label: '|Mix2 I(f)|', role: 'theory', magValues: wMix2ISpec.magV },
        { label: '|Mix2 Q(f)|', role: 'carrier', magValues: wMix2QSpec.magV, dashed: true },
      ],
      specMinFreqHz: Math.max(0, effFc - 1800),
      specMaxFreqHz: effFc + 1800,
    },

    'tx-w-comb': {
      id: 'tx-w-comb',
      shortTag: `WEAVER · ${sbLabel} OUT`,
      title: `Weaver Combiner (${params.sideband === 'usb' ? 'I2 − Q2 → USB' : 'I2 + Q2 → LSB'})`,
      purpose: 'Cancels the folded in-band image and outputs pure SSB centered at fc.',
      physicalOperation:
        params.sideband === 'usb'
          ? 'Computes I2(t) − Q2(t) placing single-tone USB at f2 − f1 + fm = fc + fm.'
          : 'Computes I2(t) + Q2(t) placing single-tone LSB at f2 + f1 − fm = fc − fm.',
      equationTex: `s_{\\text{${sbLabel}}}(t) = I_2(t) ${params.sideband === 'usb' ? '-' : '+'} Q_2(t)`,
      adjustableParamsText: `eff fc = ${effFc.toFixed(0)} Hz, Supp = ${lab.unwantedSuppressionDb.toFixed(1)} dB`,
      transformationExplanation: 'Ideal Weaver yields pure SSB without Hilbert transformers or steep RF crystal filters.',
      statusLabel: `Supp. ${lab.unwantedSuppressionDb.toFixed(1)} dB`,
      statusTone: lab.unwantedSuppressionDb < 20 ? 'warning' : 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'Mix2 I2 & Q2',
      inputTraces: [
        { label: 'Mix2 I', role: 'theory', samples: lab.weaverMix2ISamples },
        { label: 'Mix2 Q', role: 'carrier', samples: lab.weaverMix2QSamples, dashed: true },
      ],
      inputSpecTraces: [{ label: '|Mix2 I(f)|', role: 'theory', magValues: wMix2ISpec.magV }],
      inputStats: [{ label: 'f2', value: `${lab.weaverEffectiveF2Hz.toFixed(0)} Hz` }],
      outputLabel: `Weaver SSB ${sbLabel}`,
      outputTraces: [{ label: `Weaver ${sbLabel}`, role: 'modulated', samples: lab.weaverOutSamples }],
      outputSpecTraces: [{ label: `|S_${sbLabel}(f)|`, role: 'modulated', magValues: lab.activeSsbMagV }],
      specMinFreqHz: Math.max(0, effFc - 1800),
      specMaxFreqHz: effFc + 1800,
    },

    // Receiver Coherent Pipeline
    'rx-ch': {
      id: 'rx-ch',
      shortTag: 'RX · CHANNEL',
      title: 'RF Channel (Attenuation + AWGN + Optional Interferer)',
      purpose: 'Simulates wireless path loss, additive white Gaussian noise, and optional adjacent/in-band tone.',
      physicalOperation: 'Scales TX SSB by α = 10^(−A/20) and adds AWGN n(t) plus optional interference tone.',
      equationTex: `r_{\\text{ch}}(t) = \\alpha\\,s_{\\text{SSB}}(t) + n(t)${params.interferenceEnabled ? '+A_i\\cos(2\\pi f_i t)' : ''}`,
      adjustableParamsText: `Atten = ${params.attenuationDb.toFixed(1)} dB, σn = ${params.noiseRmsV.toFixed(3)} V`,
      transformationExplanation: 'Noise across the full Nyquist band enters here; the Rx BPF next strips out-of-band noise.',
      statusLabel: `CNR ${lab.channelSnrDb.toFixed(1)} dB`,
      statusTone: lab.channelSnrDb < 14 ? 'warning' : 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'Transmitted s_SSB(t)',
      inputTraces: [{ label: 'TX SSB', role: 'modulated', samples: lab.activeSsbSamples }],
      inputSpecTraces: [{ label: '|S_SSB(f)|', role: 'modulated', magValues: lab.activeSsbMagV }],
      inputStats: [{ label: 'Pt', value: `${lab.txPowerW.toFixed(3)} W` }],
      outputLabel: 'Channel Output r_ch(t)',
      outputTraces: [{ label: 'r_ch(t)', role: 'noise', samples: lab.channelSamples }],
      outputSpecTraces: [{ label: '|R_ch(f)|', role: 'noise', magValues: lab.channelMagV }],
      specMinFreqHz: rfLow,
      specMaxFreqHz: rfHigh,
    },

    'rx-bpf': {
      id: 'rx-bpf',
      shortTag: 'RX · FRONT-END BPF',
      title: `Receiver Sideband Pre-Filter (BW = ${params.rxBpfBandwidthHz} Hz, Order ${params.rxBpfOrder})`,
      purpose: 'Rejects out-of-band noise and adjacent interference before product mixing.',
      physicalOperation: `Bandpass centered on the active ${sbLabel} band admits only width ≈ W.`,
      equationTex: `r(t) = h_{\\text{RxBPF}}(t) * r_{\\text{ch}}(t),\\; N_{\\text{SSB}}=N_0 W`,
      adjustableParamsText: `Rx BPF BW = ${params.rxBpfBandwidthHz} Hz, Order = ${params.rxBpfOrder}`,
      transformationExplanation: 'Halves admitted noise bandwidth (W vs DSB 2W), giving SSB the same baseband output SNR as DSB-SC.',
      statusLabel: `In-band CNR ${lab.channelSnrDb.toFixed(1)} dB`,
      statusTone: 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'Noisy Channel r_ch(t)',
      inputTraces: [{ label: 'r_ch(t)', role: 'noise', samples: lab.channelSamples }],
      inputSpecTraces: [{ label: '|R_ch(f)|', role: 'noise', magValues: lab.channelMagV }],
      inputStats: [{ label: 'σn', value: `${params.noiseRmsV.toFixed(3)} V` }],
      outputLabel: 'Band-limited RF r(t)',
      outputTraces: [{ label: 'Rx BPF Out', role: 'modulated', samples: lab.rxBpfSamples }],
      outputSpecTraces: [
        { label: '|R_BPF(f)|', role: 'modulated', magValues: lab.rxBpfMagV },
        { label: '|R_ch(f)|', role: 'noise', magValues: lab.channelMagV, dashed: true },
      ],
      specMinFreqHz: rfLow,
      specMaxFreqHz: rfHigh,
    },

    'rx-prod': {
      id: 'rx-prod',
      shortTag: 'RX · PRODUCT DETECTOR',
      title: `Coherent Product Detector + BFO (${lab.effectiveLoFreqHz.toFixed(0)} Hz, φ = ${params.loPhaseErrorDeg}°)`,
      purpose: 'Down-converts single-sideband RF cleanly back to baseband using an injected local oscillator.',
      physicalOperation: 'Multiplies r(t) by scaled BFO cos(2π(fc + Δf)t + φ), producing baseband + 2fc sum terms.',
      equationTex: `v_{\\text{mix}}(t) = r(t)\\cdot\\frac{4}{\\alpha A_c}\\cos(2\\pi(f_c+\\Delta f)t+\\phi)`,
      adjustableParamsText: `Δf = ${params.loFreqOffsetHz} Hz, φ = ${params.loPhaseErrorDeg}°`,
      transformationExplanation: 'Both phase error φ (waveform phase rotation) and Δf (additive frequency shift) appear here before the LPF.',
      statusLabel:
        Math.abs(params.loFreqOffsetHz) > 0
          ? `Δf = ${params.loFreqOffsetHz >= 0 ? '+' : ''}${params.loFreqOffsetHz} Hz`
          : `φ = ${params.loPhaseErrorDeg}°`,
      statusTone:
        Math.abs(params.loFreqOffsetHz) > 5 || Math.abs(params.loPhaseErrorDeg) > 15
          ? 'warning'
          : 'nominal',
      defaultTimeView: 'rf',
      inputLabel: 'r(t) & Local BFO',
      inputTraces: [
        { label: 'Rx BPF r(t)', role: 'modulated', samples: lab.rxBpfSamples },
        { label: 'BFO', role: 'carrier', samples: lab.loSamples, dashed: true },
      ],
      inputSpecTraces: [
        { label: '|R_BPF(f)|', role: 'modulated', magValues: lab.rxBpfMagV },
        { label: '|BFO(f)|', role: 'carrier', magValues: lab.loMagV },
      ],
      inputStats: [{ label: 'f_BFO', value: `${lab.effectiveLoFreqHz.toFixed(0)} Hz` }],
      outputLabel: 'Pre-LPF Product v_mix(t)',
      outputTraces: [{ label: 'v_mix(t)', role: 'carrier', samples: lab.mixedPreLpfSamples }],
      outputSpecTraces: [
        { label: '|V_mix(f)| (0 & 2fc)', role: 'carrier', magValues: lab.mixedPreLpfMagV },
        { label: 'Post-LPF |M̂(f)|', role: 'recovered', magValues: lab.recoveredMagV },
      ],
      specMinFreqHz: 0,
      specMaxFreqHz: (params.method === 'weaver' ? effFc : fc) * 2.25,
    },

    'rx-lpf': {
      id: 'rx-lpf',
      shortTag: 'RX · BASEBAND LPF',
      title: `Baseband Recovery LPF (Cutoff ${params.rxLpfCutoffHz} Hz) → m̂_rx(t)`,
      purpose: 'Rejects the 2fc sum component and delivers the recovered message to audio output.',
      physicalOperation: 'Applies steep baseband LPF leaving m(t)cosφ ± m̂(t)sinφ (shifted additively by ∓Δf).',
      equationTex: `\\hat{m}_{\\text{rx}}(t) = m(t)\\cos\\phi ${params.sideband === 'usb' ? '+' : '-'} \\hat{m}(t)\\sin\\phi`,
      adjustableParamsText: `LPF = ${params.rxLpfCutoffHz} Hz, Pitch shift = ${lab.pitchShiftHz >= 0 ? '+' : ''}${lab.pitchShiftHz} Hz`,
      transformationExplanation:
        Math.abs(params.loFreqOffsetHz) > 0
          ? `Additive shift translates tones by ${lab.pitchShiftHz >= 0 ? '+' : ''}${lab.pitchShiftHz} Hz (destroying harmonic integer ratios!).`
          : Math.abs(params.loPhaseErrorDeg) > 0
          ? `Phase error ${params.loPhaseErrorDeg}° rotates waveform toward ±Hilbert without nulling amplitude.`
          : 'Zero LO offset and φ = 0° cleanly recover original waveform m(t).',
      statusLabel: `Output SNR ${lab.outputSnrDb >= 90 ? '> 90' : lab.outputSnrDb.toFixed(1)} dB`,
      statusTone: lab.outputSnrDb < 14 || Math.abs(params.loFreqOffsetHz) > 5 ? 'warning' : 'nominal',
      defaultTimeView: 'full',
      inputLabel: 'Mixer Output v_mix(t)',
      inputTraces: [{ label: 'v_mix(t)', role: 'carrier', samples: lab.mixedPreLpfSamples }],
      inputSpecTraces: [{ label: '|V_mix(f)|', role: 'carrier', magValues: lab.mixedPreLpfMagV }],
      inputStats: [{ label: 'f_BFO', value: `${lab.effectiveLoFreqHz.toFixed(0)} Hz` }],
      outputLabel: 'Recovered m̂_rx(t)',
      outputTraces: [
        { label: 'Recovered m̂_rx(t)', role: 'recovered', samples: lab.recoveredSamples },
        { label: 'Original m(t)', role: 'message', samples: lab.messageSamples, dashed: true },
      ],
      outputSpecTraces: [
        { label: 'Recovered |M̂_rx(f)|', role: 'recovered', magValues: lab.recoveredMagV },
        { label: 'Original |M(f)|', role: 'message', magValues: lab.msgMagV, dashed: true },
      ],
      specMinFreqHz: 0,
      specMaxFreqHz: Math.max(3600, baseMsgMaxHz + Math.abs(params.loFreqOffsetHz) + 300),
      extraKind: 'orig-vs-rec',
    },
  };

  // Fix missing unused inputStats_ property cleanly
  delete (nodes['tx-msg'] as unknown as Record<string, unknown>).inputStats_;
  delete (nodes['tx-mod'] as unknown as Record<string, unknown>).inputStats_;
  return nodes;
}
