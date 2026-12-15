import { useMemo, useState } from 'react';
import {
  computeStageSpectrum,
  type ConventionalAmResult,
} from '../../../engine/amplitudeModulation';
import {
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../../plots';
import type {
  AmDemodulatorMethod,
  AmDiagramKind,
  AmInspectedNode,
  AmViewMode,
} from './amDiagramTypes';
import { AmNodeInspector } from './AmNodeInspector';
import { AmSchematicCanvas } from './AmSchematicCanvas';

export interface AmDemodulationSectionProps {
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
  rcTimeMs: number;
  loadResistanceOhm: number;
  attenuationDb: number;
  noiseRmsV: number;
}

const RX_TABS: Array<{ id: AmDemodulatorMethod; label: string; desc: string }> = [
  {
    id: 'envelope',
    label: 'Diode Envelope Detector',
    desc: 'Primary passive 3-stage AM receiver: diode rectifier D1 → RC peak tracker → DC-blocking capacitor Cb (no LO required)',
  },
  {
    id: 'coherent',
    label: 'Coherent Detector (Comparison)',
    desc: 'Synchronous reference receiver multiplying r(t) by 2cos(2πfct) → LPF + DC block (sensitive to LO phase & frequency errors)',
  },
];

export function AmDemodulationSection({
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
  rcTimeMs,
  loadResistanceOhm,
  attenuationDb,
  noiseRmsV,
}: AmDemodulationSectionProps) {
  const [rxMethod, setRxMethod] = useState<AmDemodulatorMethod>('envelope');
  const [viewMode, setViewMode] = useState<AmViewMode>('schematic');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const handleMethodChange = (method: AmDemodulatorMethod) => {
    setRxMethod(method);
    setSelectedNodeId(null);
  };

  const msgStage = simData.stages[0];
  const chStage = simData.stages.find((s) => s.id === 'am-ch') ?? simData.stages[2];
  const rectStage = simData.stages.find((s) => s.id === 'am-rect') ?? simData.stages[3];
  const rcStage = simData.stages.find((s) => s.id === 'am-rc') ?? simData.stages[4];
  const outStage = simData.stages.find((s) => s.id === 'am-out') ?? simData.stages[5];
  const sr = simData.sampleRateHz;
  const activeMu = simData.effectiveMu;
  const overMod = activeMu > 1;
  const rcWarn = simData.rcStatus !== 'optimal';

  const cohSpecs = useMemo(
    () => ({
      mixed: computeStageSpectrum(simData.coherentMixedSamples, sr),
      out: computeStageSpectrum(simData.coherentRecoveredSamples, sr),
      dcBlocked: computeStageSpectrum(simData.dcBlockedSamples, sr),
    }),
    [simData.coherentMixedSamples, simData.coherentRecoveredSamples, simData.dcBlockedSamples, sr],
  );

  const rfSlice = Math.min(msgStage.timeAxisSec.length, Math.round(sr * 0.008));
  const envSlice = Math.min(msgStage.timeAxisSec.length, Math.round(sr * 0.032));

  const nodes: Record<string, AmInspectedNode> = useMemo(() => {
    const map: Record<string, AmInspectedNode> = {
      'am-ch': {
        id: 'am-ch',
        shortTag: 'Rx Input r(t)',
        title: 'Channel & Front-End Rx BPF Output r(t)',
        purpose: 'Passes the received AM signal across [fc − W, fc + W] while rejecting out-of-band noise.',
        physicalOperation: `Applies path loss −${attenuationDb.toFixed(1)} dB, AWGN (σn = ${noiseRmsV.toFixed(3)} V), and Rx BPF of half-BW ${simData.rxBpfHalfBwHz.toFixed(0)} Hz.`,
        changeSummary: 'Signal amplitude scales down and in-band noise rides on the RF envelope entering the detector.',
        equationTex: 'r(t) = \\alpha\\, s_{\\text{AM}}(t) + n_{\\text{BPF}}(t)',
        activeParamsText: `α = −${attenuationDb.toFixed(1)} dB · σn = ${noiseRmsV.toFixed(3)} V · Pre-SNR = ${noiseRmsV > 1e-6 ? `${simData.channelSnrDb.toFixed(1)} dB` : '∞'}`,
        defaultTimeView: 'baseband',
        inputLabel: 'Transmitted s_AM(t)',
        outputLabel: 'Bandlimited received r(t)',
        inputTraces: [{ label: 's_AM(t)', role: 'modulated', samples: simData.modulatedSamples }],
        outputTraces: [{ label: 'r(t) after Rx BPF', role: 'noise', samples: simData.rxRfSamples }],
        outputFreqHz: chStage.freqHz,
        outputSpecTraces: [{ label: '|R(f)|', role: 'noise', magValues: chStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - Math.max(1600, simData.messageBwHz * 2.5)),
        specMaxFreqHz: carrierHz + Math.max(1600, simData.messageBwHz * 2.5),
        inputStats: [{ label: 'Tx Pt', value: `${simData.totalTxPowerW.toFixed(3)} W` }],
        outputStats: [{ label: 'Pre-SNR', value: noiseRmsV > 1e-6 ? `${simData.channelSnrDb.toFixed(1)} dB` : '∞' }],
        statusLabel: 'Rx BPF matched to 2W',
        statusTone: 'nominal',
      },
      'am-rect': {
        id: 'am-rect',
        shortTag: 'Diode D1',
        title: 'Stage 1: Half-Wave Diode Rectifier',
        purpose: 'Conducts near positive RF carrier half-cycles and blocks negative cycles without needing a local oscillator.',
        physicalOperation: 'Ideal diode applies v_rect(t) = max(0, r(t)), creating positive pulses whose peaks follow |envelope|.',
        changeSummary: overMod
          ? 'OVER-MODULATION FAILURE: because the diode tracks |envelope|, negative envelope regions fold upward into distortion.'
          : 'Regenerates baseband energy near 0..W alongside a DC pedestal and 2fc carrier harmonics.',
        equationTex: 'v_{\\text{rect}}(t) = \\max\\!\\big(0,\\, r(t)\\big)',
        activeParamsText: `fc=${carrierHz} Hz · μ=${activeMu.toFixed(2)} · Passive (no LO)`,
        defaultTimeView: 'rf',
        inputLabel: 'Received AM r(t)',
        outputLabel: 'Rectified pulses v_rect(t)',
        inputTraces: [{ label: 'r(t)', role: 'noise', samples: simData.rxRfSamples }],
        outputTraces: [{ label: 'v_rect(t)', role: 'carrier', samples: simData.rectifiedSamples }],
        inputFreqHz: chStage.freqHz,
        inputSpecTraces: [{ label: '|R(f)|', role: 'noise', magValues: chStage.magV }],
        outputFreqHz: rectStage.freqHz,
        outputSpecTraces: [{ label: '|V_rect(f)|', role: 'carrier', magValues: rectStage.magV }],
        specMaxFreqHz: Math.min(sr * 0.48, carrierHz * 2.2),
        inputStats: [{ label: 'r RMS', value: `${chStage.rmsV.toFixed(2)} V` }],
        outputStats: [{ label: 'v_rect RMS', value: `${rectStage.rmsV.toFixed(2)} V` }],
        statusLabel: overMod ? 'Envelope fold-over (μ > 1)' : 'Passive rectification',
        statusTone: overMod ? 'warning' : 'nominal',
      },
      'am-rc': {
        id: 'am-rc',
        shortTag: 'RC Filter',
        title: 'Stage 2: RC Peak-Tracking Envelope Filter',
        purpose: 'Bridges the gaps between rectified carrier peaks so the capacitor voltage follows the message envelope.',
        physicalOperation: `Charges rapidly through D1 when v_rect ≥ v_C and discharges exponentially through R1 with τ = RC = ${rcTimeMs.toFixed(2)} ms.`,
        changeSummary:
          simData.rcStatus === 'too-fast'
            ? `RC too small (< ${simData.rcMinMs.toFixed(2)} ms): capacitor droops between RF peaks, leaking sawtooth carrier ripple.`
            : simData.rcStatus === 'diagonal-clipping'
            ? `RC too large (> ${simData.rcMaxMs.toFixed(2)} ms): capacitor cannot discharge fast enough on steep falling slopes (diagonal clipping).`
            : `RC sits inside [${simData.rcMinMs.toFixed(2)}, ${simData.rcMaxMs.toFixed(2)}] ms — smooth peak tracking with low ripple.`,
        equationTex: '\\frac{1}{f_c} \\ll RC \\le \\frac{\\sqrt{1 - \\mu^2}}{\\mu\\, 2\\pi f_m}',
        derivationTex: '\\frac{1}{RC} \\ge \\frac{\\mu\\, 2\\pi f_m \\sin(2\\pi f_m t)}{1 + \\mu\\cos(2\\pi f_m t)} \\implies RC_{\\max} = \\frac{\\sqrt{1-\\mu^2}}{\\mu\\, 2\\pi f_m}',
        variableNotes: `1/fc = ${simData.rcPeriodMinMs.toFixed(2)} ms · Practical ripple floor ≈ 2.2/fc = ${simData.rcMinMs.toFixed(2)} ms · Sinusoidal max = ${simData.rcMaxMs.toFixed(2)} ms`,
        activeParamsText: `RC=${rcTimeMs.toFixed(2)} ms · Gain ratio=${simData.detectorGainRatio.toFixed(2)}× · Status=${simData.rcStatus}`,
        defaultTimeView: 'baseband',
        inputLabel: 'Rectified pulses v_rect(t)',
        outputLabel: 'RC envelope v_RC(t) (with DC pedestal)',
        inputTraces: [{ label: 'v_rect(t)', role: 'carrier', samples: simData.rectifiedSamples }],
        outputTraces: [
          { label: 'v_RC(t)', role: 'recovered', samples: simData.rcOutSamples },
          { label: 'v_rect(t)', role: 'theory', samples: simData.rectifiedSamples, dashed: true },
        ],
        inputFreqHz: rectStage.freqHz,
        inputSpecTraces: [{ label: '|V_rect(f)|', role: 'carrier', magValues: rectStage.magV }],
        outputFreqHz: rcStage.freqHz,
        outputSpecTraces: [{ label: '|V_RC(f)|', role: 'recovered', magValues: rcStage.magV }],
        specMaxFreqHz: Math.min(sr * 0.48, carrierHz * 1.4),
        inputStats: [{ label: '1/fc', value: `${simData.rcPeriodMinMs.toFixed(2)} ms` }],
        outputStats: [
          { label: 'RC', value: `${rcTimeMs.toFixed(2)} ms` },
          { label: 'Window', value: `[${simData.rcMinMs.toFixed(2)}, ${simData.rcMaxMs.toFixed(2)}]` },
        ],
        statusLabel:
          simData.rcStatus === 'optimal'
            ? 'RC Optimal'
            : simData.rcStatus === 'too-fast'
            ? 'Carrier ripple'
            : 'Diagonal clipping',
        statusTone: simData.rcStatus === 'optimal' ? 'nominal' : 'warning',
        extraVisual: (
          <TheoryCurvePlot
            title="Sinusoidal RC Design Window (1/fc ≪ RC ≤ RC_max)"
            xLabel="Modulation index μ"
            yLabel="RC Time Constant (ms)"
            xUnit=""
            yUnit="ms"
            series={[
              { label: 'Upper slope bound √(1−μ²)/(2πμfm)', role: 'modulated', x: simData.rcCurveMu, y: simData.rcCurveMaxMs },
              { label: 'Ripple floor (2.2/fc)', role: 'carrier', x: simData.rcCurveMu, y: simData.rcCurveLowerMs, dashed: true },
            ]}
            xRange={[0.1, 1.0]}
            yRange={[0, 6]}
            kneeAnnotation={{
              x: Math.min(0.98, Math.max(0.1, activeMu)),
              y: Math.min(5.8, rcTimeMs),
              label: `RC=${rcTimeMs.toFixed(2)} ms`,
            }}
            height={195}
          />
        ),
      },
      'am-out': {
        id: 'am-out',
        shortTag: 'DC Block → m̂(t)',
        title: 'Stage 3: DC-Blocking Capacitor & Recovered Message',
        purpose: 'Removes the steady DC carrier pedestal so only the zero-mean baseband signal m̂(t) drives the load.',
        physicalOperation: 'Series capacitor Cb subtracts mean(v_RC), followed by causal baseband smoothing across W.',
        changeSummary: 'DC spike at 0 Hz is stripped; waveform centers on 0 V to match m(t).',
        equationTex: '\\hat{m}(t) \\propto v_{\\text{RC}}(t) - \\overline{v_{\\text{RC}}}',
        activeParamsText: `RL=${loadResistanceOhm} Ω · SINAD=${simData.outputSinadDb.toFixed(1)} dB · Gain=${simData.detectorGainRatio.toFixed(2)}×`,
        defaultTimeView: 'baseband',
        inputLabel: 'Envelope with DC pedestal v_RC(t)',
        outputLabel: 'Zero-mean recovered message m̂(t)',
        inputTraces: [{ label: 'v_RC(t)', role: 'carrier', samples: simData.rcOutSamples }],
        outputTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.recoveredSamples },
          { label: 'Original m(t)', role: 'theory', samples: simData.messageSamples, dashed: true },
        ],
        inputFreqHz: rcStage.freqHz,
        inputSpecTraces: [{ label: '|V_RC(f)| (with DC)', role: 'carrier', magValues: rcStage.magV }],
        outputFreqHz: outStage.freqHz,
        outputSpecTraces: [
          { label: '|M̂(f)| recovered', role: 'recovered', magValues: outStage.magV },
          { label: '|M(f)| original', role: 'message', magValues: msgStage.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, simData.messageBwHz * 3.5),
        inputStats: [{ label: 'Input RMS', value: `${rcStage.rmsV.toFixed(2)} V` }],
        outputStats: [
          { label: 'SINAD', value: `${simData.outputSinadDb.toFixed(1)} dB` },
          { label: 'Out SNR', value: noiseRmsV > 1e-6 ? `${simData.outputSnrDb.toFixed(1)} dB` : '∞' },
        ],
        statusLabel: overMod ? 'Distorted (μ > 1)' : 'Faithful recovery',
        statusTone: overMod ? 'warning' : 'nominal',
        extraVisual: (
          <OriginalVsRecoveredPlot
            title="Original m(t) vs Envelope-Recovered m̂(t)"
            timeAxisSec={msgStage.timeAxisSec.slice(0, envSlice)}
            originalSamples={simData.messageSamples.slice(0, envSlice)}
            recoveredSamples={simData.recoveredSamples.slice(0, envSlice)}
            height={195}
          />
        ),
      },
      'coh-lo': {
        id: 'coh-lo',
        shortTag: 'Coherent LO',
        title: 'Synchronous Local Oscillator 2cos(2πfct)',
        purpose: 'Generates a phase- and frequency-locked carrier replica required for coherent detection.',
        physicalOperation: `Synthesizes local reference at fc = ${carrierHz} Hz aligned with the transmitter carrier.`,
        changeSummary: 'Unlike passive diode envelope detection, coherent detection requires carrier synchronization (see Section C below).',
        equationTex: 'c_{\\text{LO}}(t) = 2\\cos(2\\pi f_c t)',
        activeParamsText: `fc=${carrierHz} Hz · φ=0° · Δf=0 Hz (ideal sync)`,
        defaultTimeView: 'rf',
        inputLabel: 'Synchronization target fc',
        outputLabel: 'Local oscillator replica',
        inputTraces: [{ label: 'r(t)', role: 'noise', samples: simData.rxRfSamples }],
        outputTraces: [{ label: 'LO 2cos(ωct)', role: 'theory', samples: simData.carrierSamples }],
        specMaxFreqHz: carrierHz * 1.5,
        inputStats: [{ label: 'fc', value: `${carrierHz} Hz` }],
        outputStats: [{ label: 'Sync', value: 'Ideal lock' }],
      },
      'coh-mix': {
        id: 'coh-mix',
        shortTag: 'Product Mixer',
        title: 'Coherent Product Mixer r(t) × 2cos(2πfct)',
        purpose: 'Shifts the AM signal back down to baseband while creating a double-frequency term at 2fc.',
        physicalOperation: 'Multiplies r(t) by 2cos(2πfct), yielding α·Ac[1 + μ·m_n(t)] + α·Ac[1 + μ·m_n(t)]cos(4πfct).',
        changeSummary: 'Creates a baseband copy of the message plus carrier DC and an unwanted 2fc replica.',
        equationTex: 'v_m(t) = r(t)\\cdot 2\\cos(2\\pi f_c t) = \\alpha A_c[1+\\mu m_n(t)]\\,[1 + \\cos(4\\pi f_c t)]',
        activeParamsText: `fc=${carrierHz} Hz · 2fc=${carrierHz * 2} Hz`,
        defaultTimeView: 'rf',
        inputLabel: 'Received r(t)',
        outputLabel: 'Mixed output v_m(t) (baseband + 2fc)',
        inputTraces: [{ label: 'r(t)', role: 'noise', samples: simData.rxRfSamples }],
        outputTraces: [{ label: 'v_m(t)', role: 'carrier', samples: simData.coherentMixedSamples }],
        inputFreqHz: chStage.freqHz,
        inputSpecTraces: [{ label: '|R(f)|', role: 'noise', magValues: chStage.magV }],
        outputFreqHz: cohSpecs.mixed.freqHz,
        outputSpecTraces: [{ label: '|V_m(f)| (0 & 2fc)', role: 'carrier', magValues: cohSpecs.mixed.magV }],
        specMaxFreqHz: Math.min(sr * 0.48, carrierHz * 2.2),
        inputStats: [{ label: 'r RMS', value: `${chStage.rmsV.toFixed(2)} V` }],
        outputStats: [{ label: '2fc', value: `${carrierHz * 2} Hz` }],
      },
      'coh-out': {
        id: 'coh-out',
        shortTag: 'LPF + DC Block',
        title: 'Baseband LPF & DC Block → Coherent Output m̂_coh(t)',
        purpose: 'Removes the 2fc mixer product and the carrier DC term to recover the signed message m̂_coh(t).',
        physicalOperation: 'Low-pass filters out 2fc and subtracts the steady DC carrier pedestal.',
        changeSummary: 'Notice that synchronous detection can even track signed over-modulation (μ > 1) when phase-locked!',
        equationTex: '\\hat{m}_{\\text{coh}}(t) = \\text{LPF}\\!\\{v_m(t)\\} - \\overline{\\text{LPF}\\!\\{v_m\\}}',
        activeParamsText: `SINAD=${simData.coherentSinadDb.toFixed(1)} dB · Gain=${simData.coherentGainRatio.toFixed(2)}×`,
        defaultTimeView: 'baseband',
        inputLabel: 'Mixed v_m(t)',
        outputLabel: 'Recovered m̂_coh(t)',
        inputTraces: [{ label: 'v_m(t)', role: 'carrier', samples: simData.coherentMixedSamples }],
        outputTraces: [
          { label: 'm̂_coh(t)', role: 'recovered', samples: simData.coherentRecoveredSamples },
          { label: 'Original m(t)', role: 'theory', samples: simData.messageSamples, dashed: true },
        ],
        outputFreqHz: cohSpecs.out.freqHz,
        outputSpecTraces: [
          { label: '|M̂_coh(f)|', role: 'recovered', magValues: cohSpecs.out.magV },
          { label: '|M(f)| original', role: 'message', magValues: msgStage.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, simData.messageBwHz * 3.5),
        inputStats: [{ label: '2fc', value: 'Stripped' }],
        outputStats: [{ label: 'SINAD', value: `${simData.coherentSinadDb.toFixed(1)} dB` }],
        statusLabel: 'Requires synced LO',
        statusTone: 'nominal',
        extraVisual: (
          <OriginalVsRecoveredPlot
            title="Original m(t) vs Coherent-Recovered m̂_coh(t)"
            timeAxisSec={msgStage.timeAxisSec.slice(0, envSlice)}
            originalSamples={simData.messageSamples.slice(0, envSlice)}
            recoveredSamples={simData.coherentRecoveredSamples.slice(0, envSlice)}
            height={195}
          />
        ),
      },
    };
    return map;
  }, [simData, chStage, rectStage, rcStage, outStage, msgStage, cohSpecs, sr, carrierHz, rcTimeMs, loadResistanceOhm, attenuationDb, noiseRmsV, activeMu, overMod]);

  const diagramKind: AmDiagramKind = rxMethod === 'envelope' ? 'rx-envelope' : 'rx-coherent';
  const inspectedNode = selectedNodeId ? nodes[selectedNodeId] ?? null : null;

  return (
    <section
      id="am-demodulation-section"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4"
    >
      {/* Header & Demodulator Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION B · CONVENTIONAL AM DEMODULATION
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
            Receiver Detector Schematics &amp; Stage-by-Stage Recovery
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {RX_TABS.find((t) => t.id === rxMethod)?.desc}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
          {RX_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`am-rx-tab-${t.id}`}
              onClick={() => handleMethodChange(t.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                rxMethod === t.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3-Way View Toggle */}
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
              data-testid={`am-rx-view-${tab.id}`}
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
          {rxMethod === 'envelope' ? (
            <>
              RC = <span className={`font-semibold ${rcWarn ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{rcTimeMs.toFixed(2)} ms</span>
              {' · '}SINAD = <span className="text-[var(--text-primary)] font-semibold">{simData.outputSinadDb.toFixed(1)} dB</span>
            </>
          ) : (
            <>
              LO = <span className="text-[var(--text-primary)] font-semibold">{carrierHz} Hz (synced)</span>
              {' · '}SINAD = <span className="text-[var(--text-primary)] font-semibold">{simData.coherentSinadDb.toFixed(1)} dB</span>
            </>
          )}
        </div>
      </div>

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
      ) : rxMethod === 'envelope' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title="Diode Rectified v_rect(t)"
              timeAxisSec={msgStage.timeAxisSec.slice(0, rfSlice)}
              traces={[{ label: 'v_rect(t)', role: 'carrier', samples: simData.rectifiedSamples.slice(0, rfSlice) }]}
              height={195}
            />
            <TimePlot
              title={`RC Tracking v_RC(t) (τ = ${rcTimeMs.toFixed(2)} ms)`}
              timeAxisSec={msgStage.timeAxisSec.slice(0, envSlice)}
              traces={[
                { label: 'v_RC(t)', role: 'recovered', samples: simData.rcOutSamples.slice(0, envSlice) },
                { label: 'v_rect(t)', role: 'theory', samples: simData.rectifiedSamples.slice(0, envSlice), dashed: true },
              ]}
              height={195}
            />
          </div>
          <OriginalVsRecoveredPlot
            title="Original m(t) vs Envelope-Recovered m̂(t)"
            timeAxisSec={msgStage.timeAxisSec.slice(0, envSlice)}
            originalSamples={simData.messageSamples.slice(0, envSlice)}
            recoveredSamples={simData.recoveredSamples.slice(0, envSlice)}
            height={200}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SpectrumPlot
              title="Recovered Baseband Spectrum |M̂(f)|"
              freqHz={outStage.freqHz}
              traces={[
                { label: '|M̂(f)|', role: 'recovered', magValues: outStage.magV },
                { label: '|M(f)| original', role: 'message', magValues: msgStage.magV, dashed: true },
              ]}
              minFreqHz={0}
              maxFreqHz={Math.max(900, simData.messageBwHz * 3.5)}
              height={195}
            />
            <TheoryCurvePlot
              title="Sinusoidal RC Design Window"
              xLabel="Modulation index μ"
              yLabel="RC Time Constant (ms)"
              xUnit=""
              yUnit="ms"
              series={[
                { label: 'Upper bound √(1−μ²)/(2πμfm)', role: 'modulated', x: simData.rcCurveMu, y: simData.rcCurveMaxMs },
                { label: 'Ripple floor (2.2/fc)', role: 'carrier', x: simData.rcCurveMu, y: simData.rcCurveLowerMs, dashed: true },
              ]}
              xRange={[0.1, 1.0]}
              yRange={[0, 6]}
              kneeAnnotation={{
                x: Math.min(0.98, Math.max(0.1, activeMu)),
                y: Math.min(5.8, rcTimeMs),
                label: `RC=${rcTimeMs.toFixed(2)} ms`,
              }}
              height={195}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title="Product Mixer Output r(t)·2cos(2πfct)"
              timeAxisSec={msgStage.timeAxisSec.slice(0, rfSlice)}
              traces={[{ label: 'v_m(t)', role: 'carrier', samples: simData.coherentMixedSamples.slice(0, rfSlice) }]}
              height={195}
            />
            <SpectrumPlot
              title="Mixer Spectrum |V_m(f)| (Baseband + 2fc)"
              freqHz={cohSpecs.mixed.freqHz}
              traces={[{ label: '|V_m(f)|', role: 'carrier', magValues: cohSpecs.mixed.magV }]}
              minFreqHz={0}
              maxFreqHz={Math.min(sr * 0.48, carrierHz * 2.2)}
              height={195}
            />
          </div>
          <OriginalVsRecoveredPlot
            title="Original m(t) vs Coherent-Recovered m̂_coh(t)"
            timeAxisSec={msgStage.timeAxisSec.slice(0, envSlice)}
            originalSamples={simData.messageSamples.slice(0, envSlice)}
            recoveredSamples={simData.coherentRecoveredSamples.slice(0, envSlice)}
            height={200}
          />
        </div>
      )}

      {!inspectedNode && viewMode !== 'analysis' && (
        <div className="text-[11px] text-[var(--text-muted)] text-center py-1">
          Click any component (Diode D1, RC filter, DC-blocking capacitor Cb, or mixer) to inspect its live waveforms and spectra.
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
