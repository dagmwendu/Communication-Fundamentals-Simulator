import { useMemo, useState } from 'react';
import {
  computeStageSpectrum,
  type ConventionalAmModulatorMethod,
  type ConventionalAmResult,
} from '../../../engine/amplitudeModulation';
import { SpectrumPlot, TheoryCurvePlot, TimePlot } from '../../plots';
import type { AmDiagramKind, AmInspectedNode, AmViewMode } from './amDiagramTypes';
import { AmNodeInspector } from './AmNodeInspector';
import { AmSchematicCanvas } from './AmSchematicCanvas';

export interface AmGenerationSectionProps {
  modulatorMethod: ConventionalAmModulatorMethod;
  onModulatorMethodChange: (method: ConventionalAmModulatorMethod) => void;
  simData: ConventionalAmResult;
  carrierHz: number;
  carrierAmpV: number;
  messageFreqHz: number;
  messageAmpV: number;
  modulationIndex: number;
  a1Coeff: number;
  a2Coeff: number;
  a3Coeff: number;
  diodeThresholdV: number;
  bpfWidthScale: number;
  rcTimeMs: number;
  loadResistanceOhm: number;
  attenuationDb: number;
  noiseRmsV: number;
}

const GEN_TABS: Array<{ id: ConventionalAmModulatorMethod; label: string; desc: string }> = [
  { id: 'square-law', label: 'Square-Law Modulator', desc: 'Nonlinear device vo = a1·vi + a2·vi² (+ optional cubic a3) followed by a tuned BPF at fc' },
  { id: 'switching', label: 'Switching Modulator', desc: 'Half-wave carrier-controlled series diode switch v2 = max(0, v1 − Vγ) + tuned BPF at fc' },
  { id: 'direct', label: 'Direct AM Generation', desc: 'Conceptual message-controlled carrier amplitude s(t) = Ac[1 + μ·m_n(t)]cos(2πfct)' },
];

export function AmGenerationSection({
  modulatorMethod,
  onModulatorMethodChange,
  simData,
  carrierHz,
  carrierAmpV,
  messageFreqHz,
  messageAmpV,
  modulationIndex,
  a1Coeff,
  a2Coeff,
  a3Coeff,
  diodeThresholdV,
  bpfWidthScale,
  rcTimeMs,
  loadResistanceOhm,
  attenuationDb,
  noiseRmsV,
}: AmGenerationSectionProps) {
  const [viewMode, setViewMode] = useState<AmViewMode>('schematic');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const handleMethodChange = (method: ConventionalAmModulatorMethod) => {
    onModulatorMethodChange(method);
    setSelectedNodeId(null);
  };

  const msgStage = simData.stages[0];
  const modStage = simData.stages.find((s) => s.id === 'am-mod') ?? simData.stages[1];
  const sr = simData.sampleRateHz;
  const acEff = simData.effectiveCarrierAmp;
  const activeMu = simData.effectiveMu;
  const sbPeakV = (activeMu * acEff) / 2;

  const extraSpecs = useMemo(
    () => ({
      carrierSpec: computeStageSpectrum(simData.carrierSamples, sr),
      summerSpec: computeStageSpectrum(simData.summerSamples, sr),
    }),
    [simData.carrierSamples, simData.summerSamples, sr],
  );

  const maxPreBpfFreq =
    modulatorMethod === 'switching'
      ? Math.min(sr * 0.48, carrierHz * 5.25)
      : simData.isCubicActive
      ? Math.min(sr * 0.48, carrierHz * 3.35)
      : Math.min(sr * 0.48, carrierHz * 2.35);

  const scaledTxBpf = useMemo(() => {
    let peak = 0.2;
    for (let i = 0; i < simData.nonlinearSpecMagV.length; i++) {
      if (simData.nonlinearSpecMagV[i] > peak) peak = simData.nonlinearSpecMagV[i];
    }
    const out = new Float32Array(simData.txBpfMagResponse.length);
    for (let i = 0; i < out.length; i++) out[i] = simData.txBpfMagResponse[i] * peak * 0.92;
    return out;
  }, [simData.txBpfMagResponse, simData.nonlinearSpecMagV]);

  const nodes: Record<string, AmInspectedNode> = useMemo(() => {
    const map: Record<string, AmInspectedNode> = {
      'am-inputs': {
        id: 'am-inputs',
        shortTag: 'Sources',
        title: 'Baseband Message m(t) & Carrier Oscillator c(t)',
        purpose: 'Supplies the low-frequency information signal m(t) and the unmodulated RF carrier c(t) = Ac cos(2πfct).',
        physicalOperation: 'Two independent signal generators with no mixing or nonlinearity yet.',
        changeSummary: `Baseband energy stays in [0, ${simData.messageBwHz.toFixed(0)} Hz] while c(t) is a single line at fc = ${carrierHz} Hz.`,
        equationTex: 'm(t),\\quad c(t) = A_c\\cos(2\\pi f_c t)',
        variableNotes: `W = ${simData.messageBwHz.toFixed(0)} Hz · fc = ${carrierHz} Hz · Ac = ${carrierAmpV.toFixed(2)} V · Am = ${messageAmpV.toFixed(2)} V`,
        activeParamsText: `fm=${messageFreqHz} Hz · Am=${messageAmpV.toFixed(2)} V · fc=${carrierHz} Hz · Ac=${carrierAmpV.toFixed(2)} V`,
        defaultTimeView: 'rf',
        inputLabel: 'Generator settings',
        outputLabel: 'Uncoupled m(t) and c(t)',
        inputTraces: [{ label: 'Message m(t)', role: 'message', samples: simData.messageSamples }],
        outputTraces: [
          { label: 'Carrier c(t)', role: 'carrier', samples: simData.carrierSamples },
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples },
        ],
        inputFreqHz: msgStage.freqHz,
        inputSpecTraces: [{ label: '|M(f)|', role: 'message', magValues: msgStage.magV }],
        outputFreqHz: msgStage.freqHz,
        outputSpecTraces: [
          { label: '|M(f)| baseband', role: 'message', magValues: msgStage.magV },
          { label: '|C(f)| at fc', role: 'carrier', magValues: extraSpecs.carrierSpec.magV },
        ],
        specMaxFreqHz: Math.max(carrierHz * 1.4, carrierHz + simData.messageBwHz * 1.5),
        inputStats: [{ label: 'W', value: `${simData.messageBwHz.toFixed(0)} Hz` }, { label: 'Am', value: `${messageAmpV.toFixed(2)} V` }],
        outputStats: [{ label: 'fc', value: `${carrierHz} Hz` }, { label: 'fc/W', value: `${(carrierHz / Math.max(1, simData.messageBwHz)).toFixed(1)}×` }],
        statusLabel: simData.hasSpectralOverlap ? 'Low fc/W ratio' : 'Clean separation',
        statusTone: simData.hasSpectralOverlap ? 'warning' : 'nominal',
      },
      'am-adder': {
        id: 'am-adder',
        shortTag: 'Summer',
        title: modulatorMethod === 'switching' ? 'Resistive Summer v1(t) = Ac cos + m(t)' : 'Resistive Summer vi(t) = m(t) + Ac cos(2πfct)',
        purpose: 'Linearly adds the message and carrier before entering the nonlinear or switching device.',
        physicalOperation: 'Superposition creates vertical carrier shift without generating any new frequencies.',
        changeSummary: 'No AM sidebands exist yet; the spectrum contains only |M(f)| and the carrier spike at fc.',
        equationTex: modulatorMethod === 'switching' ? 'v_1(t) = A_c\\cos(2\\pi f_c t) + m(t)' : 'v_i(t) = m(t) + A_c\\cos(2\\pi f_c t)',
        activeParamsText: `Ac=${carrierAmpV.toFixed(2)} V · Am=${messageAmpV.toFixed(2)} V · Ac/|m|=${(carrierAmpV / Math.max(0.05, messageAmpV)).toFixed(2)}×`,
        defaultTimeView: 'rf',
        inputLabel: 'Separate m(t) and c(t)',
        outputLabel: 'Linear sum before nonlinearity',
        inputTraces: [
          { label: 'Carrier c(t)', role: 'carrier', samples: simData.carrierSamples },
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples },
        ],
        outputTraces: [
          { label: modulatorMethod === 'switching' ? 'v1(t) = m + c' : 'vi(t) = m + c', role: 'carrier', samples: simData.summerSamples },
          { label: 'm(t)', role: 'message', samples: simData.messageSamples, dashed: true },
        ],
        outputFreqHz: extraSpecs.summerSpec.freqHz,
        outputSpecTraces: [{ label: '|V_sum(f)| (no sidebands)', role: 'carrier', magValues: extraSpecs.summerSpec.magV }],
        specMaxFreqHz: Math.max(carrierHz * 1.4, carrierHz + simData.messageBwHz * 1.5),
        inputStats: [{ label: 'm peak', value: `${messageAmpV.toFixed(2)} V` }, { label: 'c peak', value: `${carrierAmpV.toFixed(2)} V` }],
        outputStats: [{ label: 'Sidebands', value: '0 (linear)' }],
        statusLabel: modulatorMethod === 'switching' && carrierAmpV < messageAmpV * 1.4 ? 'Low Ac/|m| ratio' : 'Linear sum',
        statusTone: modulatorMethod === 'switching' && carrierAmpV < messageAmpV * 1.4 ? 'warning' : 'nominal',
      },
      'am-nonlinear': {
        id: 'am-nonlinear',
        shortTag: simData.isCubicActive ? 'Cubic NL' : 'Square-Law',
        title: simData.isCubicActive ? 'Nonideal Cubic Nonlinear Device' : 'Square-Law Nonlinear Device',
        purpose: 'Applies a nonlinear transfer curve so the cross-term 2·a2·Ac·m(t)cos(2πfct) creates AM sidebands.',
        physicalOperation: simData.isCubicActive
          ? 'Computes vo = a1·vi + a2·vi² + a3·vi³, adding cubic gain shift, fc ± 2fm IMD, and 3fc harmonic.'
          : 'Computes vo = a1·vi + a2·vi², generating DC, baseband m + m², wanted AM around fc, and 2fc.',
        changeSummary: 'Unwanted baseband (0..2W) and harmonic terms (2fc, plus 3fc if a3≠0) appear alongside the AM band and are NOT removed until the BPF.',
        equationTex: simData.isCubicActive
          ? 'v_o(t) = a_1 v_i + a_2 v_i^2 + a_3 v_i^3'
          : 'v_o(t) = a_1 v_i(t) + a_2 v_i^2(t)',
        derivationTex: simData.isCubicActive
          ? 'a_3(m+A_c\\cos\\omega_c t)^3 \\supset (\\tfrac{3}{4}a_3 A_c^3 + 3a_3 A_c m^2)\\cos\\omega_c t + \\tfrac{1}{4}a_3 A_c^3\\cos 3\\omega_c t'
          : 'v_o = a_1 m + a_1 A_c\\cos\\omega_c t + a_2 m^2 + 2a_2 A_c m\\cos\\omega_c t + \\tfrac{a_2 A_c^2}{2}(1+\\cos 2\\omega_c t)',
        variableNotes: `ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹ (ideal) · Overlap threshold: fc > ${simData.isCubicActive ? '5W' : '3W'}`,
        activeParamsText: `a1=${a1Coeff.toFixed(2)} · a2=${a2Coeff.toFixed(2)}${simData.isCubicActive ? ` · a3=${a3Coeff.toFixed(2)}` : ''} · μ=${activeMu.toFixed(2)}`,
        defaultTimeView: 'rf',
        inputLabel: 'Summer output vi(t)',
        outputLabel: 'Raw nonlinear output vo(t) (pre-BPF)',
        inputTraces: [{ label: 'vi(t)', role: 'carrier', samples: simData.summerSamples }],
        outputTraces: [
          { label: 'vo(t) pre-BPF', role: 'modulated', samples: simData.nonlinearRawSamples },
          { label: 'vi(t)', role: 'theory', samples: simData.summerSamples, dashed: true },
        ],
        inputFreqHz: extraSpecs.summerSpec.freqHz,
        inputSpecTraces: [{ label: '|Vi(f)|', role: 'carrier', magValues: extraSpecs.summerSpec.magV }],
        outputFreqHz: simData.nonlinearSpecFreqHz,
        outputSpecTraces: [
          { label: 'Pre-BPF |Vo(f)|', role: 'carrier', magValues: simData.nonlinearSpecMagV },
          { label: '|H_BPF(f)| scaled', role: 'theory', magValues: scaledTxBpf, dashed: true },
        ],
        specMaxFreqHz: maxPreBpfFreq,
        bandwidthBracketHz: [Math.max(0, carrierHz - simData.bpfBandwidthHz / 2), carrierHz + simData.bpfBandwidthHz / 2],
        inputStats: [{ label: 'vi RMS', value: `${Math.sqrt(simData.summerSamples.reduce((s, v) => s + v * v, 0) / simData.summerSamples.length).toFixed(2)} V` }],
        outputStats: [{ label: 'ka', value: `${simData.effectiveKa.toFixed(2)} V⁻¹` }, { label: 'μ', value: activeMu.toFixed(2) }],
        statusLabel: simData.hasSpectralOverlap ? 'Spectral overlap (fc ≤ 3W/5W)' : simData.isCubicActive ? 'Cubic IMD + 3fc active' : 'Clean separation',
        statusTone: simData.hasSpectralOverlap || simData.isCubicActive ? 'warning' : 'nominal',
        extraVisual: (
          <TheoryCurvePlot
            title="Nonlinear Device Transfer Characteristic: vo vs vi"
            xLabel="Input vi (V)"
            yLabel="Output vo (V)"
            xUnit="V"
            yUnit="V"
            series={[
              {
                label: simData.isCubicActive ? 'vo = a1·vi + a2·vi² + a3·vi³' : 'vo = a1·vi + a2·vi²',
                role: 'modulated',
                x: simData.nlTransferVi,
                y: simData.nlTransferVo,
              },
            ]}
            xRange={[simData.nlTransferVi[0] ?? -3, simData.nlTransferVi[simData.nlTransferVi.length - 1] ?? 3]}
            yRange={[Math.min(...simData.nlTransferVo) - 0.5, Math.max(...simData.nlTransferVo) + 0.5]}
            height={190}
          />
        ),
      },
      'am-switch': {
        id: 'am-switch',
        shortTag: 'Diode Switch',
        title: 'Half-Wave Diode Switching Stage',
        purpose: 'Uses the large carrier to turn a series diode ON/OFF periodically, multiplying v1(t) − Vγ by a pulse train p(t).',
        physicalOperation: `Conducts when v1(t) ≥ Vγ (${diodeThresholdV.toFixed(2)} V), producing duty cycle D = ${(simData.switchingDutyCycle * 100).toFixed(1)}%.`,
        changeSummary: 'Clips negative half-cycles to 0 V and generates spectral clusters around DC, fc, 2fc (when Vγ > 0), 3fc, and 5fc.',
        equationTex: 'v_2(t) = \\max\\!\\big(0,\\, v_1(t) - V_\\gamma\\big) \\approx (v_1 - V_\\gamma)\\,p(t)',
        derivationTex: 'p(t) = D + \\sum_{n=1}^{\\infty}\\frac{2}{n\\pi}\\sin(n\\pi D)\\cos(2\\pi n f_c t),\\quad D=\\frac{\\arccos(V_\\gamma/A_c)}{\\pi}',
        variableNotes: `a0=${simData.switchingFourierCoeffs.a0.toFixed(2)}, a1=${simData.switchingFourierCoeffs.a1.toFixed(3)}, a2=${simData.switchingFourierCoeffs.a2.toFixed(3)}, a3=${simData.switchingFourierCoeffs.a3.toFixed(3)}`,
        activeParamsText: `Vγ=${diodeThresholdV.toFixed(2)} V · D=${(simData.switchingDutyCycle * 100).toFixed(1)}% · ka=${simData.effectiveKa.toFixed(2)} V⁻¹`,
        defaultTimeView: 'rf',
        inputLabel: 'Summer output v1(t)',
        outputLabel: 'Switched diode output v2(t) & gate p(t)',
        inputTraces: [{ label: 'v1(t)', role: 'carrier', samples: simData.summerSamples }],
        outputTraces: [
          { label: 'v2(t) diode out', role: 'modulated', samples: simData.nonlinearRawSamples },
          { label: 'Gate p(t)', role: 'carrier', samples: simData.switchingPulseSamples, dashed: true },
        ],
        inputFreqHz: extraSpecs.summerSpec.freqHz,
        inputSpecTraces: [{ label: '|V1(f)|', role: 'carrier', magValues: extraSpecs.summerSpec.magV }],
        outputFreqHz: simData.nonlinearSpecFreqHz,
        outputSpecTraces: [
          { label: 'Pre-BPF |V2(f)|', role: 'carrier', magValues: simData.nonlinearSpecMagV },
          { label: '|H_BPF(f)| scaled', role: 'theory', magValues: scaledTxBpf, dashed: true },
        ],
        specMaxFreqHz: maxPreBpfFreq,
        bandwidthBracketHz: [Math.max(0, carrierHz - simData.bpfBandwidthHz / 2), carrierHz + simData.bpfBandwidthHz / 2],
        inputStats: [{ label: 'Ac/|m|', value: `${(carrierAmpV / Math.max(0.05, messageAmpV)).toFixed(2)}×` }],
        outputStats: [{ label: 'Duty D', value: `${(simData.switchingDutyCycle * 100).toFixed(1)}%` }, { label: 'a1', value: simData.switchingFourierCoeffs.a1.toFixed(3) }],
        statusLabel: 'Half-wave switch (not ring)',
        statusTone: 'nominal',
        extraVisual: (
          <TheoryCurvePlot
            title={`Series Diode Characteristic (Vγ = ${diodeThresholdV.toFixed(2)} V)`}
            xLabel="Input v1 (V)"
            yLabel="Output v2 (V)"
            xUnit="V"
            yUnit="V"
            series={[{ label: 'v2 = max(0, v1 − Vγ)', role: 'modulated', x: simData.nlTransferVi, y: simData.nlTransferVo }]}
            xRange={[simData.nlTransferVi[0] ?? -3, simData.nlTransferVi[simData.nlTransferVi.length - 1] ?? 3]}
            yRange={[-0.2, Math.max(2, ...simData.nlTransferVo) + 0.3]}
            height={190}
          />
        ),
      },
      'am-bpf': {
        id: 'am-bpf',
        shortTag: modulatorMethod === 'direct' ? 'Direct AM' : 'TX BPF',
        title:
          modulatorMethod === 'direct'
            ? 'Direct Conventional AM Modulator s_AM(t)'
            : `Bandpass Filter @ ${carrierHz} Hz → s_AM(t)`,
        purpose:
          modulatorMethod === 'direct'
            ? 'Directly modulates carrier amplitude by 1 + μ·m_n(t) to produce pure conventional AM.'
            : 'Passes only the AM band [fc − W, fc + W] and rejects DC, baseband, and higher harmonics.',
        physicalOperation:
          modulatorMethod === 'direct'
            ? `Scales normalized message by μ = ${modulationIndex.toFixed(2)}, adds +1 carrier pedestal, and multiplies by Ac cos(2πfct).`
            : `4th-order Butterworth BPF at fc = ${carrierHz} Hz with -3 dB width ${simData.bpfBandwidthHz.toFixed(0)} Hz (${bpfWidthScale.toFixed(1)}× guard over 2W).`,
        changeSummary:
          activeMu > 1
            ? `Over-modulation (μ = ${activeMu.toFixed(2)} > 1): algebraic envelope crosses zero and reverses carrier phase by 180°.`
            : `Clean symmetric envelope ±Ac_eff[1 + ka·m(t)] with carrier ${acEff.toFixed(2)} V and sidebands ${sbPeakV.toFixed(3)} V each.`,
        equationTex: 's_{\\text{AM}}(t) = A_{c,\\text{eff}}\\left[1 + \\mu m_n(t)\\right]\\cos(2\\pi f_c t)',
        variableNotes: `Occupied BT = 2W = ${simData.transmissionBwHz.toFixed(0)} Hz · Efficiency η = ${simData.efficiencyPct.toFixed(1)}%`,
        activeParamsText: `fc=${carrierHz} Hz · Ac_eff=${acEff.toFixed(2)} V · μ=${activeMu.toFixed(2)} · BT=${simData.transmissionBwHz.toFixed(0)} Hz`,
        defaultTimeView: 'baseband',
        inputLabel: modulatorMethod === 'direct' ? 'Message m(t) & carrier c(t)' : 'Pre-BPF broadband waveform',
        outputLabel: 'Transmitted Conventional AM s_AM(t)',
        inputTraces:
          modulatorMethod === 'direct'
            ? [{ label: 'm(t)', role: 'message', samples: simData.messageSamples }]
            : [{ label: 'Pre-BPF', role: 'carrier', samples: simData.nonlinearRawSamples }],
        outputTraces: [{ label: 's_AM(t)', role: 'modulated', samples: modStage.timeSamples }],
        envelopeUpper: modStage.envelopeUpper,
        envelopeLower: modStage.envelopeLower,
        inputFreqHz: modulatorMethod === 'direct' ? msgStage.freqHz : simData.nonlinearSpecFreqHz,
        inputSpecTraces:
          modulatorMethod === 'direct'
            ? [{ label: '|M(f)|', role: 'message', magValues: msgStage.magV }]
            : [
                { label: 'Pre-BPF', role: 'carrier', magValues: simData.nonlinearSpecMagV },
                { label: '|H_BPF(f)|', role: 'theory', magValues: scaledTxBpf, dashed: true },
              ],
        outputFreqHz: modStage.freqHz,
        outputSpecTraces: [{ label: '|S_AM(f)|', role: 'modulated', magValues: modStage.magV }],
        specMinFreqHz: modulatorMethod === 'direct' ? Math.max(0, carrierHz - Math.max(800, simData.messageBwHz * 3)) : 0,
        specMaxFreqHz:
          modulatorMethod === 'direct'
            ? carrierHz + Math.max(800, simData.messageBwHz * 3)
            : maxPreBpfFreq,
        bandwidthBracketHz: [Math.max(0, carrierHz - simData.transmissionBwHz / 2), carrierHz + simData.transmissionBwHz / 2],
        specAnnotations: [{ x: carrierHz, y: acEff * 0.85, label: `fc=${carrierHz} Hz` }],
        inputStats: [{ label: 'BT = 2W', value: `${simData.transmissionBwHz.toFixed(0)} Hz` }],
        outputStats: [
          { label: 'Ac_eff', value: `${acEff.toFixed(2)} V` },
          { label: 'η', value: `${simData.efficiencyPct.toFixed(1)}%` },
          { label: 'Pt', value: `${simData.totalTxPowerW.toFixed(3)} W` },
        ],
        statusLabel: activeMu > 1 ? `Over-modulated (μ=${activeMu.toFixed(2)})` : `Clean AM (μ=${activeMu.toFixed(2)})`,
        statusTone: activeMu > 1 ? 'warning' : 'nominal',
      },
    };
    return map;
  }, [
    simData,
    modulatorMethod,
    carrierHz,
    carrierAmpV,
    messageFreqHz,
    messageAmpV,
    modulationIndex,
    a1Coeff,
    a2Coeff,
    a3Coeff,
    diodeThresholdV,
    bpfWidthScale,
    msgStage,
    modStage,
    extraSpecs,
    scaledTxBpf,
    maxPreBpfFreq,
    acEff,
    activeMu,
    sbPeakV,
  ]);

  const diagramKind: AmDiagramKind =
    modulatorMethod === 'square-law'
      ? 'tx-square-law'
      : modulatorMethod === 'switching'
      ? 'tx-switching'
      : 'tx-direct';

  const rfSlice = Math.min(msgStage.timeAxisSec.length, Math.round(sr * 0.0065));
  const envSlice = Math.min(msgStage.timeAxisSec.length, Math.round(sr * 0.032));
  const activeTabInfo = GEN_TABS.find((t) => t.id === modulatorMethod);
  const inspectedNode = selectedNodeId ? nodes[selectedNodeId] ?? null : null;

  return (
    <section
      id="am-generation-section"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4"
    >
      {/* Section Header & Architecture Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION A · CONVENTIONAL AM GENERATION
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
            Transmitter Modulator Schematics &amp; Signal Analysis
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">{activeTabInfo?.desc}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
          {GEN_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`am-gen-tab-${t.id}`}
              onClick={() => handleMethodChange(t.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                modulatorMethod === t.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3-Way View Toggle Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
          {(
            [
              { id: 'schematic', label: 'Circuit Schematic' },
              { id: 'functional', label: 'Functional Block Diagram' },
              { id: 'analysis', label: 'Signal Analysis' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-testid={`am-gen-view-${tab.id}`}
              onClick={() => setViewMode(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                viewMode === tab.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
          μ = <span className="text-[var(--text-primary)] font-semibold">{activeMu.toFixed(2)}</span>
          {' · '}BT = <span className="text-[var(--text-primary)] font-semibold">{simData.transmissionBwHz.toFixed(0)} Hz</span>
          {' · '}η = <span className="text-[var(--text-primary)] font-semibold">{simData.efficiencyPct.toFixed(1)}%</span>
        </div>
      </div>

      {/* Main View Canvas */}
      {viewMode !== 'analysis' ? (
        <AmSchematicCanvas
          kind={diagramKind}
          viewMode={viewMode}
          selectedNodeId={selectedNodeId}
          onSelectNode={(id) => setSelectedNodeId((prev) => (prev === id ? null : id))}
          simData={simData}
          carrierHz={carrierHz}
          carrierAmpV={carrierAmpV}
          messageFreqHz={messageFreqHz}
          messageAmpV={messageAmpV}
          modulationIndex={modulationIndex}
          a1Coeff={a1Coeff}
          a2Coeff={a2Coeff}
          a3Coeff={a3Coeff}
          diodeThresholdV={diodeThresholdV}
          rcTimeMs={rcTimeMs}
          loadResistanceOhm={loadResistanceOhm}
          attenuationDb={attenuationDb}
          noiseRmsV={noiseRmsV}
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title={
                modulatorMethod === 'square-law'
                  ? 'Nonlinear Output vo(t) vs Input vi(t)'
                  : modulatorMethod === 'switching'
                  ? 'Switched Diode v2(t) & Gate p(t)'
                  : 'Message m(t) & Carrier c(t)'
              }
              timeAxisSec={msgStage.timeAxisSec.slice(0, rfSlice)}
              traces={
                modulatorMethod === 'direct'
                  ? [
                      { label: 'Carrier c(t)', role: 'carrier', samples: simData.carrierSamples.slice(0, rfSlice) },
                      { label: 'Message m(t)', role: 'message', samples: simData.messageSamples.slice(0, rfSlice) },
                    ]
                  : modulatorMethod === 'switching'
                  ? [
                      { label: 'v2(t) diode out', role: 'modulated', samples: simData.nonlinearRawSamples.slice(0, rfSlice) },
                      { label: 'Gate p(t)', role: 'carrier', samples: simData.switchingPulseSamples.slice(0, rfSlice), dashed: true },
                    ]
                  : [
                      { label: 'vo(t) nonlinear', role: 'modulated', samples: simData.nonlinearRawSamples.slice(0, rfSlice) },
                      { label: 'vi(t) = m + c', role: 'theory', samples: simData.summerSamples.slice(0, rfSlice), dashed: true },
                    ]
              }
              height={200}
            />
            <TimePlot
              title="Transmitted AM Output s_AM(t) & Envelope"
              timeAxisSec={modStage.timeAxisSec.slice(0, envSlice)}
              traces={[{ label: 's_AM(t)', role: 'modulated', samples: modStage.timeSamples.slice(0, envSlice) }]}
              envelopeUpper={modStage.envelopeUpper?.slice(0, envSlice)}
              envelopeLower={modStage.envelopeLower?.slice(0, envSlice)}
              height={200}
            />
            <SpectrumPlot
              title={
                modulatorMethod === 'direct'
                  ? 'AM Output Spectrum |S_AM(f)| (BT = 2W)'
                  : 'Pre-BPF Spectrum & Filter Response |H_BPF(f)|'
              }
              freqHz={modulatorMethod === 'direct' ? modStage.freqHz : simData.nonlinearSpecFreqHz}
              traces={
                modulatorMethod === 'direct'
                  ? [{ label: '|S_AM(f)|', role: 'modulated', magValues: modStage.magV }]
                  : [
                      { label: 'Pre-BPF spectrum', role: 'carrier', magValues: simData.nonlinearSpecMagV },
                      { label: 'Post-BPF AM', role: 'modulated', magValues: modStage.magV },
                      { label: '|H_BPF(f)|', role: 'theory', magValues: scaledTxBpf, dashed: true },
                    ]
              }
              minFreqHz={modulatorMethod === 'direct' ? Math.max(0, carrierHz - Math.max(800, simData.messageBwHz * 3)) : 0}
              maxFreqHz={modulatorMethod === 'direct' ? carrierHz + Math.max(800, simData.messageBwHz * 3) : maxPreBpfFreq}
              bandwidthBracketHz={[Math.max(0, carrierHz - simData.transmissionBwHz / 2), carrierHz + simData.transmissionBwHz / 2]}
              height={200}
            />
            {modulatorMethod !== 'direct' ? (
              <TheoryCurvePlot
                title={
                  modulatorMethod === 'switching'
                    ? `Diode Characteristic (Vγ = ${diodeThresholdV.toFixed(2)} V)`
                    : 'Nonlinear Device Transfer Curve: vo vs vi'
                }
                xLabel="Input Voltage (V)"
                yLabel="Output Voltage (V)"
                xUnit="V"
                yUnit="V"
                series={[
                  {
                    label:
                      modulatorMethod === 'switching'
                        ? 'v2 = max(0, v1 − Vγ)'
                        : simData.isCubicActive
                        ? 'a1·vi + a2·vi² + a3·vi³'
                        : 'a1·vi + a2·vi²',
                    role: 'modulated',
                    x: simData.nlTransferVi,
                    y: simData.nlTransferVo,
                  },
                ]}
                xRange={[simData.nlTransferVi[0] ?? -3, simData.nlTransferVi[simData.nlTransferVi.length - 1] ?? 3]}
                yRange={[Math.min(-0.2, ...simData.nlTransferVo) - 0.3, Math.max(1.5, ...simData.nlTransferVo) + 0.4]}
                height={200}
              />
            ) : (
              <SpectrumPlot
                title="Baseband Input Spectrum |M(f)|"
                freqHz={msgStage.freqHz}
                traces={[{ label: '|M(f)|', role: 'message', magValues: msgStage.magV }]}
                minFreqHz={0}
                maxFreqHz={Math.max(900, simData.messageBwHz * 3)}
                height={200}
              />
            )}
          </div>
        </div>
      )}

      {/* Hint when collapsed, or Collapsible Inspector when a block is clicked */}
      {!inspectedNode && viewMode !== 'analysis' && (
        <div className="text-[11px] text-[var(--text-muted)] text-center py-1">
          Click any component, diode, filter, or block in the diagram above to open its input/output signal analysis.
        </div>
      )}
      {inspectedNode && (
        <AmNodeInspector
          node={inspectedNode}
          timeAxisSec={msgStage.timeAxisSec}
          sampleRateHz={sr}
          onClose={() => setSelectedNodeId(null)}
        />
      )}
    </section>
  );
}
