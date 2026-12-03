import { useEffect, useMemo, useState } from 'react';
import {
  computeStageSpectrum,
  evaluateConventionalAmChain,
  type AmSourceKind,
  type ConventionalAmModulatorMethod,
} from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { MathFormula } from '../MathBlock';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  PhasorPlot,
  SankeyFlowPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TrapezoidLissajousPlot,
} from '../plots';
import { BlockFlowExplorer, type BlockFlowNode } from './BlockFlowExplorer';
import { SignalSourceCard } from './SignalSourceCard';
import { useChainAudio } from './useChainAudio';

const AM_USES_ROWS = [
  { service: 'MW Broadcast', band: '531–1602 kHz (530–1700 R2)', notes: '9 kHz or 10 kHz spacing' },
  { service: 'SW Broadcast', band: '≈ 2.3–26 MHz', notes: 'Sky-wave, long distance' },
  { service: 'Aviation VHF Voice', band: '118–137 MHz', notes: 'No capture effect: tower overrides safely' },
  { service: "Citizens' Band", band: '≈ 27 MHz', notes: 'AM and SSB' },
];

export function ConventionalAmPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [modulatorMethod, setModulatorMethod] =
    useState<ConventionalAmModulatorMethod>('square-law');
  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [messageFreqHz, setMessageFreqHz] = useState(140);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.8);
  const [carrierHz, setCarrierHz] = useState(3500);
  const [modulationIndex, setModulationIndex] = useState(0.65);
  const [a1Coeff, setA1Coeff] = useState(1.0);
  const [a2Coeff, setA2Coeff] = useState(0.32);
  const [a3Coeff, setA3Coeff] = useState(0.0);
  const [diodeThresholdV, setDiodeThresholdV] = useState(0.0);
  const [bpfWidthScale, setBpfWidthScale] = useState(1.3);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.03);
  const [rcTimeMs, setRcTimeMs] = useState(0.85);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const handleReset = () => {
    setModulatorMethod('square-law');
    setSourceKind('sinusoid');
    setMessageFreqHz(140);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.8);
    setCarrierHz(3500);
    setModulationIndex(0.65);
    setA1Coeff(1.0);
    setA2Coeff(0.32);
    setA3Coeff(0.0);
    setDiodeThresholdV(0.0);
    setBpfWidthScale(1.3);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.03);
    setRcTimeMs(0.85);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  const simData = useMemo(() => {
    return evaluateConventionalAmChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      modulationIndex,
      attenuationDb,
      noiseRmsV,
      rcTimeMs,
      modulatorMethod,
      a1Coeff,
      a2Coeff,
      a3Coeff,
      diodeThresholdV,
      bpfWidthScale,
      customAudioSamples: customAudio?.samples ?? null,
    });
  }, [
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    modulationIndex,
    attenuationDb,
    noiseRmsV,
    rcTimeMs,
    modulatorMethod,
    a1Coeff,
    a2Coeff,
    a3Coeff,
    diodeThresholdV,
    bpfWidthScale,
    customAudio,
  ]);

  const activeMu = simData.effectiveMu;
  const clippingSeverity =
    (activeMu > 1 ? activeMu - 1 : 0) + (simData.rcStatus !== 'optimal' ? 0.35 : 0);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    clippingSeverity,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const effCurve = useMemo(() => {
    const muAxis: number[] = [];
    const etaPct: number[] = [];
    for (let m = 0; m <= 1.2; m += 0.05) {
      muAxis.push(Number(m.toFixed(2)));
      etaPct.push(((m * m) / (2 + m * m)) * 100);
    }
    return { muAxis, etaPct };
  }, []);

  // Compute spectra for blocks that aren't already precomputed inside stages[]
  const blockSpectra = useMemo(() => {
    const sr = simData.sampleRateHz;
    return {
      carrierSpec: computeStageSpectrum(simData.carrierSamples, sr),
      summerSpec: computeStageSpectrum(simData.summerSamples, sr),
    };
  }, [simData.carrierSamples, simData.summerSamples, simData.sampleRateHz]);

  const msgStage = simData.stages[0];
  const modStage = simData.stages.find((s) => s.id === 'am-mod') ?? simData.stages[1];
  const chStage = simData.stages.find((s) => s.id === 'am-ch') ?? simData.stages[2];
  const rectStage = simData.stages.find((s) => s.id === 'am-rect') ?? simData.stages[3];
  const rcStage = simData.stages.find((s) => s.id === 'am-rc') ?? simData.stages[4];
  const outStage = simData.stages.find((s) => s.id === 'am-out') ?? simData.stages[5];

  const rfSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.0065));
  const envSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.036));
  const rectSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.02));

  const maxSpecFreqHz =
    modulatorMethod === 'switching' ? carrierHz * 3.25 : carrierHz * 2.25;

  const blocks: BlockFlowNode[] = useMemo(() => {
    const list: BlockFlowNode[] = [
      {
        id: 'am-inputs',
        section: 'modulator',
        diagramTitle: 'Block 1 · Sources',
        diagramSymbol: 'm(t) & Ac cos',
        outputWireLabel: 'm(t), c(t)',
        blockTitle: 'Source Message m(t) & Carrier Oscillator c(t)',
        ioSummary: `Baseband W ≈ ${simData.messageBwHz.toFixed(0)} Hz, Carrier fc = ${carrierHz} Hz`,
        explanation:
          'Before any circuit operates, we start with two separate signals: the slow information waveform m(t) near 0 Hz and the high-frequency sinusoidal carrier c(t) = Ac cos(2πfct).',
        liveEffectNote: `Message peak Am = ${messageAmpV.toFixed(2)} V at fm = ${messageFreqHz} Hz; Carrier peak Ac = ${carrierAmpV.toFixed(2)} V at fc = ${carrierHz} Hz.`,
        statusLabel: 'Two uncoupled inputs',
        statusTone: 'nominal',
        formulaTex: 'm(t),\\quad c(t)=A_c\\cos(2\\pi f_c t)',
        timeAxisSec: msgStage.timeAxisSec,
        timeTraces: [
          { label: 'Carrier c(t)', role: 'carrier', samples: simData.carrierSamples },
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples },
        ],
        rfSliceCount,
        basebandSliceCount: envSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Inputs: m(t) & Carrier c(t)',
        specPlotTitle: 'Input Spectra: |M(f)| & |C(f)|',
        freqHz: msgStage.freqHz,
        specTraces: [
          { label: '|M(f)| (baseband)', role: 'message', magValues: msgStage.magV },
          { label: '|C(f)| (spike at fc)', role: 'carrier', magValues: blockSpectra.carrierSpec.magV },
        ],
        specMaxFreqHz: maxSpecFreqHz,
      },
    ];

    if (modulatorMethod === 'square-law') {
      list.push(
        {
          id: 'am-adder',
          section: 'modulator',
          diagramTitle: 'Block 2 · Adder',
          diagramSymbol: 'vi = m(t) + c(t)',
          outputWireLabel: 'vi(t)',
          blockTitle: 'Linear Adder (Summer) Output vi(t)',
          ioSummary: 'Inputs: m(t), c(t) → Linear Sum → Output: vi(t)',
          explanation:
            'The summer simply adds m(t) and Ac cos(2πfct) linearly. Notice the carrier simply rides up and down on top of m(t) with constant amplitude—NO sidebands exist yet around fc!',
          liveEffectNote:
            'Spectrum shows baseband |M(f)| and carrier |C(f)| separated cleanly; no modulation products exist until the nonlinear block next.',
          statusLabel: 'Zero sidebands (linear sum)',
          statusTone: 'nominal',
          formulaTex: 'v_i(t) = m(t) + A_c\\cos(2\\pi f_c t)',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Added vi(t)', role: 'carrier', samples: simData.summerSamples },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Adder Output vi(t) = m + c',
          specPlotTitle: 'Adder Spectrum |Vi(f)|',
          freqHz: blockSpectra.summerSpec.freqHz,
          specTraces: [
            { label: '|Vi(f)| (no sidebands yet)', role: 'carrier', magValues: blockSpectra.summerSpec.magV },
          ],
          specMaxFreqHz: maxSpecFreqHz,
        },
        {
          id: 'am-nonlinear',
          section: 'modulator',
          diagramTitle: 'Block 3 · Nonlinear',
          diagramSymbol: 'vo = a1·vi + a2·vi²',
          outputWireLabel: 'vo(t)',
          blockTitle: 'Square-Law Nonlinear Device Output vo(t)',
          ioSummary: `Input: vi(t) → a1=${a1Coeff.toFixed(2)}, a2=${a2Coeff.toFixed(2)} → Output: vo(t)`,
          explanation:
            'Passing vi(t) through v_o = a1·v_i + a2·v_i² bends positive peaks upward more than negative peaks. Squaring generates the desired cross-term 2·a2·Ac·m(t)cos(ωct) PLUS unwanted baseband m²(t) (0..2W) and a 2fc harmonic.',
          liveEffectNote: simData.hasSpectralOverlap
            ? `SPECTRAL OVERLAP: fc (${carrierHz} Hz) ≤ 3W (${(3 * simData.messageBwHz).toFixed(0)} Hz)! Unwanted m²(t) collides with fc − W.`
            : `ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹ (μ = ${activeMu.toFixed(2)}). Clean gap between 2W (${(2 * simData.messageBwHz).toFixed(0)} Hz) and fc − W.`,
          statusLabel: simData.hasSpectralOverlap ? 'Overlap: fc ≤ 3W!' : `fc > 3W (ka=${simData.effectiveKa.toFixed(2)})`,
          statusTone: simData.hasSpectralOverlap ? 'warning' : 'nominal',
          formulaTex:
            'v_o = a_1 v_i + a_2 v_i^2 \\supset a_1 A_c\\!\\left[1+\\frac{2a_2}{a_1}m(t)\\right]\\!\\cos\\omega_c t',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Nonlinear vo(t)', role: 'modulated', samples: simData.nonlinearRawSamples },
            { label: 'Input vi(t)', role: 'theory', samples: simData.summerSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Nonlinear Output vo(t)',
          specPlotTitle: 'Pre-BPF |Vo(f)| (m², fc, 2fc)',
          freqHz: simData.nonlinearSpecFreqHz,
          specTraces: [
            { label: 'Pre-BPF |Vo(f)|', role: 'carrier', magValues: simData.nonlinearSpecMagV },
            { label: 'Wanted AM band', role: 'modulated', magValues: modStage.magV },
          ],
          specMaxFreqHz: maxSpecFreqHz,
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.bpfBandwidthHz / 2),
            carrierHz + simData.bpfBandwidthHz / 2,
          ],
          extraVisual: (
            <TheoryCurvePlot
              title="Device Transfer Curve: vo vs vi"
              xLabel="Input Voltage vi (V)"
              yLabel="Output Voltage vo (V)"
              xUnit="V"
              yUnit="V"
              series={[
                { label: 'vo(vi) = a1·vi + a2·vi² + a3·vi³', role: 'modulated', x: simData.nlTransferVi, y: simData.nlTransferVo },
              ]}
              xRange={[simData.nlTransferVi[0] ?? -3, simData.nlTransferVi[simData.nlTransferVi.length - 1] ?? 3]}
              yRange={[
                Math.min(...simData.nlTransferVo) - 0.5,
                Math.max(...simData.nlTransferVo) + 0.5,
              ]}
              height={195}
            />
          ),
        },
        {
          id: 'am-bpf',
          section: 'modulator',
          diagramTitle: 'Block 4 · BPF',
          diagramSymbol: `BPF @ ${carrierHz} Hz`,
          outputWireLabel: 's_AM(t)',
          blockTitle: 'Bandpass Filter (fc, width 2W) → Modulated AM s_AM(t)',
          ioSummary: `Input: vo(t) → Tuned BPF (BW = ${simData.bpfBandwidthHz.toFixed(0)} Hz) → Output: s_AM(t)`,
          explanation:
            'The bandpass filter centered at fc passes only [fc − W, fc + W], wiping out baseband m + m² and the 2fc harmonic to yield true conventional AM whose envelope tracks 1 + ka·m(t).',
          liveEffectNote:
            activeMu > 1
              ? `OVER-MODULATION (μ = ${activeMu.toFixed(2)} > 1): envelope pinches through zero and causes phase reversal!`
              : `BPF strips 0..2W and 2fc cleanly; envelope tracks μ = ${activeMu.toFixed(2)} (${simData.efficiencyPct.toFixed(1)}% sideband efficiency).`,
          statusLabel: activeMu > 1 ? `Over-modulated (μ=${activeMu.toFixed(2)})` : `Clean AM (μ=${activeMu.toFixed(2)})`,
          statusTone: activeMu > 1 ? 'warning' : 'nominal',
          formulaTex: 's_{\\text{AM}}(t) = a_1 A_c\\!\\left[1 + k_a m(t)\\right]\\cos(2\\pi f_c t)',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [{ label: 'AM s_AM(t)', role: 'modulated', samples: modStage.timeSamples }],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'BPF Output s_AM(t)',
          specPlotTitle: 'BPF Spectrum |S_AM(f)|',
          envelopeUpper: modStage.envelopeUpper,
          envelopeLower: modStage.envelopeLower,
          freqHz: modStage.freqHz,
          specTraces: [{ label: '|S_AM(f)|', role: 'modulated', magValues: modStage.magV }],
          specMinFreqHz: Math.max(0, carrierHz - 1800),
          specMaxFreqHz: carrierHz + 1800,
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.transmissionBwHz / 2),
            carrierHz + simData.transmissionBwHz / 2,
          ],
        },
      );
    } else if (modulatorMethod === 'switching') {
      list.push(
        {
          id: 'am-adder',
          section: 'modulator',
          diagramTitle: 'Block 2 · Adder',
          diagramSymbol: 'v1 = m(t) + Ac cos',
          outputWireLabel: 'v1(t)',
          blockTitle: 'Linear Summer Output v1(t) = Ac cos(2πfct) + m(t)',
          ioSummary: 'Inputs: m(t), c(t) → Linear Sum → Output: v1(t)',
          explanation:
            'Combines large carrier Ac cos(2πfct) with message m(t). When Ac ≫ |m(t)|, the carrier polarity alone controls when the diode turns ON and OFF.',
          liveEffectNote:
            carrierAmpV < messageAmpV * 1.4
              ? `Caution: Ac/|m| = ${(carrierAmpV / Math.max(0.05, messageAmpV)).toFixed(2)}× is small; raise Ac for ideal periodic switching.`
              : `Ac dominates (Ac/|m| = ${(carrierAmpV / Math.max(0.05, messageAmpV)).toFixed(2)}×) for crisp periodic switching p(t).`,
          statusLabel: carrierAmpV < messageAmpV * 1.4 ? 'Low Ac/|m| ratio' : 'Ac dominates polarity',
          statusTone: carrierAmpV < messageAmpV * 1.4 ? 'warning' : 'nominal',
          formulaTex: 'v_1(t) = A_c\\cos(2\\pi f_c t) + m(t),\\quad A_c \\gg |m(t)|',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Summer v1(t)', role: 'carrier', samples: simData.summerSamples },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Summer Output v1(t)',
          specPlotTitle: 'Summer Spectrum |V1(f)|',
          freqHz: blockSpectra.summerSpec.freqHz,
          specTraces: [
            { label: '|V1(f)|', role: 'carrier', magValues: blockSpectra.summerSpec.magV },
          ],
          specMaxFreqHz: maxSpecFreqHz,
        },
        {
          id: 'am-switch',
          section: 'modulator',
          diagramTitle: 'Block 3 · Diode',
          diagramSymbol: `Switch Vγ=${diodeThresholdV.toFixed(1)}V`,
          outputWireLabel: 'v2(t)',
          blockTitle: 'Diode Switching Stage Output v2(t) ≈ v1(t)·p(t)',
          ioSummary: `Input: v1(t) → Diode (Vγ = ${diodeThresholdV.toFixed(2)} V) → Output: v2(t)`,
          explanation:
            'The diode conducts whenever v1(t) ≥ Vγ, multiplying v1(t) by a periodic square wave p(t) whose Fourier series contains DC, fc, and odd harmonics 3fc, 5fc.',
          liveEffectNote: `ka = 4/(πAc) = ${simData.effectiveKa.toFixed(2)} V⁻¹ (μ = ${activeMu.toFixed(2)}). Pre-BPF spectrum displays baseband, fc, and 3fc odd harmonic.`,
          statusLabel: `Switching harmonics (fc, 3fc)`,
          statusTone: 'nominal',
          formulaTex: 'p(t)=\\frac{1}{2}+\\frac{2}{\\pi}\\sum_{n=1}^{\\infty}\\frac{(-1)^{n-1}}{2n-1}\\cos\\!\\big[2\\pi(2n-1)f_c t\\big]',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Diode out v2(t)', role: 'modulated', samples: simData.nonlinearRawSamples },
            { label: 'Switch p(t)', role: 'carrier', samples: simData.switchingPulseSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Diode Out v2(t) & Switch p(t)',
          specPlotTitle: 'Pre-BPF |V2(f)| (0, fc, 3fc)',
          freqHz: simData.nonlinearSpecFreqHz,
          specTraces: [
            { label: 'Pre-BPF |V2(f)|', role: 'carrier', magValues: simData.nonlinearSpecMagV },
            { label: 'Post-BPF AM', role: 'modulated', magValues: modStage.magV },
          ],
          specMaxFreqHz: maxSpecFreqHz,
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.bpfBandwidthHz / 2),
            carrierHz + simData.bpfBandwidthHz / 2,
          ],
          extraVisual: (
            <TheoryCurvePlot
              title={`Diode Characteristic: v2 vs v1 (Vγ=${diodeThresholdV.toFixed(2)} V)`}
              xLabel="Diode Input v1 (V)"
              yLabel="Diode Output v2 (V)"
              xUnit="V"
              yUnit="V"
              series={[
                { label: 'v2 = max(0, v1 − Vγ)', role: 'modulated', x: simData.nlTransferVi, y: simData.nlTransferVo },
              ]}
              xRange={[simData.nlTransferVi[0] ?? -3, simData.nlTransferVi[simData.nlTransferVi.length - 1] ?? 3]}
              yRange={[-0.2, Math.max(2, ...simData.nlTransferVo) + 0.3]}
              height={195}
            />
          ),
        },
        {
          id: 'am-bpf',
          section: 'modulator',
          diagramTitle: 'Block 4 · BPF',
          diagramSymbol: `BPF @ ${carrierHz} Hz`,
          outputWireLabel: 's_AM(t)',
          blockTitle: 'Bandpass Filter Output s_AM(t) = (Ac/2)[1 + (4/πAc)m(t)]cos(ωct)',
          ioSummary: `Input: v2(t) → Tuned BPF (BW = ${simData.bpfBandwidthHz.toFixed(0)} Hz) → Output: s_AM(t)`,
          explanation:
            'Extracts only the fundamental fc component [fc − W, fc + W], stripping DC, baseband m(t), and 3fc, 5fc odd switching harmonics.',
          liveEffectNote: `Output carrier amplitude = Ac/2 = ${(carrierAmpV * 0.5).toFixed(2)} V with effective μ = ${activeMu.toFixed(2)}.`,
          statusLabel: activeMu > 1 ? `Over-modulated (μ=${activeMu.toFixed(2)})` : `Clean AM (μ=${activeMu.toFixed(2)})`,
          statusTone: activeMu > 1 ? 'warning' : 'nominal',
          formulaTex: 'v_o|_{f_c} = \\frac{A_c}{2}\\!\\left[1 + \\frac{4}{\\pi A_c}m(t)\\right]\\cos\\omega_c t',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [{ label: 'AM s_AM(t)', role: 'modulated', samples: modStage.timeSamples }],
          rfSliceCount,
          basebandSliceCount: envSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'BPF Output s_AM(t)',
          specPlotTitle: 'BPF Spectrum |S_AM(f)|',
          envelopeUpper: modStage.envelopeUpper,
          envelopeLower: modStage.envelopeLower,
          freqHz: modStage.freqHz,
          specTraces: [{ label: '|S_AM(f)|', role: 'modulated', magValues: modStage.magV }],
          specMinFreqHz: Math.max(0, carrierHz - 1800),
          specMaxFreqHz: carrierHz + 1800,
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.transmissionBwHz / 2),
            carrierHz + simData.transmissionBwHz / 2,
          ],
        },
      );
    } else {
      list.push({
        id: 'am-bpf',
        section: 'modulator',
        diagramTitle: 'Block 2 · AM Mod',
        diagramSymbol: `μ=${modulationIndex.toFixed(2)} Mod`,
        outputWireLabel: 's_AM(t)',
        blockTitle: 'Direct Conventional AM Modulator s_AM(t)',
        ioSummary: `Inputs: m(t), c(t) → Ac[1 + μ m_n(t)]cos → Output: s_AM(t)`,
        explanation:
          'Shifts message into carrier amplitude envelope 1 + μ·m_norm(t), translating M(f) symmetrically into upper and lower sidebands around ±fc.',
        liveEffectNote:
          activeMu > 1
            ? `OVER-MODULATION (μ = ${modulationIndex.toFixed(2)} > 1): envelope dips below zero and flips carrier phase!`
            : `μ = ${modulationIndex.toFixed(2)} preserves positive envelope 1 + μ·m(t) > 0 for distortionless diode detection.`,
        statusLabel: activeMu > 1 ? 'Over-modulated (μ > 1)' : `μ = ${modulationIndex.toFixed(2)}`,
        statusTone: activeMu > 1 ? 'warning' : 'nominal',
        formulaTex: 's_{\\text{AM}}(t) = A_c\\!\\left[1 + k_a m(t)\\right]\\cos(2\\pi f_c t)',
        timeAxisSec: modStage.timeAxisSec,
        timeTraces: [{ label: 'AM s_AM(t)', role: 'modulated', samples: modStage.timeSamples }],
        rfSliceCount,
        basebandSliceCount: envSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Modulated s_AM(t) & Envelope',
        specPlotTitle: 'AM Spectrum |S_AM(f)|',
        envelopeUpper: modStage.envelopeUpper,
        envelopeLower: modStage.envelopeLower,
        freqHz: modStage.freqHz,
        specTraces: [{ label: '|S_AM(f)|', role: 'modulated', magValues: modStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - 1800),
        specMaxFreqHz: carrierHz + 1800,
        bandwidthBracketHz: [
          Math.max(0, carrierHz - simData.transmissionBwHz / 2),
          carrierHz + simData.transmissionBwHz / 2,
        ],
      });
    }

    // Channel + 3-stage Envelope Detector Demodulator Blocks
    list.push(
      {
        id: 'am-ch',
        section: 'channel',
        diagramTitle: 'Channel + Rx BPF',
        diagramSymbol: `-${attenuationDb.toFixed(0)}dB, σ=${noiseRmsV.toFixed(2)}`,
        outputWireLabel: 'r(t)',
        blockTitle: 'Channel Attenuation, Noise & Receiver Front-End BPF',
        ioSummary: `Input: s_AM(t) → −${attenuationDb.toFixed(1)} dB + n(t) → Output: r(t)`,
        explanation:
          'Models path loss α and additive white Gaussian noise before a receiver RF/IF bandpass filter (width 2W) rejects out-of-band noise.',
        liveEffectNote:
          noiseRmsV > 1e-6
            ? `Pre-detection CNR = ${simData.channelSnrDb.toFixed(1)} dB inside BT = ${simData.transmissionBwHz.toFixed(0)} Hz.`
            : 'Noise-free channel; signal attenuated by path loss.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{AM}}(t) + n_{\\text{BPF}}(t)',
        timeAxisSec: chStage.timeAxisSec,
        timeTraces: [{ label: 'Received r(t)', role: 'noise', samples: simData.rxRfSamples }],
        rfSliceCount,
        basebandSliceCount: envSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Rx BPF Output r(t)',
        specPlotTitle: 'Rx BPF Spectrum |R(f)|',
        freqHz: chStage.freqHz,
        specTraces: [{ label: '|R(f)|', role: 'noise', magValues: chStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - 1800),
        specMaxFreqHz: carrierHz + 1800,
      },
      {
        id: 'am-rect',
        section: 'demodulator',
        diagramTitle: 'Demod 1 · Diode',
        diagramSymbol: 'max(0, r(t))',
        outputWireLabel: 'v_rect(t)',
        blockTitle: 'Envelope Detector Part 1: Half-Wave Diode Rectifier',
        ioSummary: 'Input: r(t) → Forward/Reverse Bias Diode → Output: v_rect(t)',
        explanation:
          'The diode turns ON on positive RF half-cycles and OFF on negative half-cycles. This asymmetric clipping creates strong baseband energy near 0 Hz without any local oscillator!',
        liveEffectNote:
          'Spectrum now shows regenerated baseband peak near fm alongside rectified carrier & 2fc peaks.',
        statusLabel: 'No LO required (passive)',
        statusTone: 'nominal',
        formulaTex: 'v_{\\text{rect}}(t) = \\max\\!\\big(0,\\, r(t)\\big)',
        timeAxisSec: rectStage.timeAxisSec,
        timeTraces: [
          { label: 'Rectified v_rect(t)', role: 'carrier', samples: rectStage.timeSamples },
        ],
        rfSliceCount,
        basebandSliceCount: rectSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Diode Rectified v_rect(t)',
        specPlotTitle: 'Rectified |V_rect(f)|',
        freqHz: rectStage.freqHz,
        specTraces: [{ label: '|V_rect(f)|', role: 'carrier', magValues: rectStage.magV }],
        specMaxFreqHz: carrierHz * 2.2,
      },
      {
        id: 'am-rc',
        section: 'demodulator',
        diagramTitle: 'Demod 2 · RC Filter',
        diagramSymbol: `RC = ${rcTimeMs.toFixed(2)} ms`,
        outputWireLabel: 'v_RC(t)',
        blockTitle: 'Envelope Detector Part 2: RC Peak-Tracking Filter',
        ioSummary: `Input: v_rect(t) → RC Capacitor Charge/Discharge → Output: v_RC(t)`,
        explanation:
          'Capacitor charges swiftly to positive peaks of v_rect(t) and discharges exponentially through R between RF cycles. Tune RC inside 1/fc ≪ RC ≤ √(1−μ²)/(μ·2πfm).',
        liveEffectNote:
          simData.rcStatus === 'too-fast'
            ? `RC = ${rcTimeMs.toFixed(2)} ms < ${simData.rcMinMs.toFixed(2)} ms → TOO FAST: sawtooth carrier ripple appears!`
            : simData.rcStatus === 'diagonal-clipping'
            ? `RC = ${rcTimeMs.toFixed(2)} ms > ${simData.rcMaxMs.toFixed(2)} ms → TOO SLOW: diagonal clipping misses falling slopes!`
            : `RC = ${rcTimeMs.toFixed(2)} ms ∈ [${simData.rcMinMs.toFixed(2)}, ${simData.rcMaxMs.toFixed(2)}] ms → Optimal envelope tracking.`,
        statusLabel:
          simData.rcStatus === 'optimal'
            ? 'RC Optimal'
            : simData.rcStatus === 'too-fast'
            ? 'Carrier Ripple'
            : 'Diagonal Clipping',
        statusTone: simData.rcStatus === 'optimal' ? 'nominal' : 'warning',
        formulaTex: '\\frac{1}{f_c} \\ll RC \\le \\frac{\\sqrt{1 - \\mu^2}}{\\mu\\,2\\pi f_m}',
        timeAxisSec: rcStage.timeAxisSec,
        timeTraces: [
          { label: 'RC Output v_RC(t)', role: 'recovered', samples: rcStage.timeSamples },
          { label: 'Rectified v_rect(t)', role: 'theory', samples: rectStage.timeSamples, dashed: true },
        ],
        rfSliceCount: Math.min(rcStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.015)),
        basebandSliceCount: rectSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'RC Tracking vs Rectified',
        specPlotTitle: 'RC Spectrum |V_RC(f)|',
        freqHz: rcStage.freqHz,
        specTraces: [{ label: '|V_RC(f)|', role: 'recovered', magValues: rcStage.magV }],
        specMaxFreqHz: carrierHz * 1.4,
        extraVisual: (
          <TheoryCurvePlot
            title="RC Design Window: 1/fc ≪ RC ≤ max"
            xLabel="Modulation index μ"
            yLabel="RC Time Constant (ms)"
            xUnit=""
            yUnit="ms"
            series={[
              { label: 'Upper bound (no clip)', role: 'modulated', x: simData.rcCurveMu, y: simData.rcCurveMaxMs },
              { label: 'Lower bound (ripple)', role: 'carrier', x: simData.rcCurveMu, y: simData.rcCurveLowerMs, dashed: true },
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
      {
        id: 'am-out',
        section: 'demodulator',
        diagramTitle: 'Demod 3 · DC Block',
        diagramSymbol: 'Remove DC → m̂(t)',
        outputWireLabel: 'm̂(t)',
        blockTitle: 'DC-Blocking Capacitor → Final Recovered Audio m̂(t)',
        ioSummary: 'Input: v_RC(t) → Series DC-Block Cap → Output: m̂(t)',
        explanation:
          'Removes the steady carrier DC pedestal so only the zero-mean baseband waveform m̂(t) drives the speaker. Compare recovered m̂(t) directly against the transmitted message m(t).',
        liveEffectNote:
          activeMu > 1
            ? 'Over-modulation distortion visible: envelope fold-over cannot be repaired by the DC-blocking capacitor.'
            : `Audio SNR = ${noiseRmsV > 1e-6 ? `${simData.outputSnrDb.toFixed(1)} dB` : '∞'}.`,
        statusLabel: activeMu > 1 ? 'Envelope distorted (μ > 1)' : 'Faithful recovery',
        statusTone: activeMu > 1 ? 'warning' : 'nominal',
        formulaTex: '\\hat{m}(t) \\propto v_{\\text{RC}}(t) - \\overline{v_{\\text{RC}}}',
        timeAxisSec: outStage.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.recoveredSamples },
          { label: 'Original m(t)', role: 'theory', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount: envSliceCount,
        basebandSliceCount: envSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Final m̂(t) vs Original m(t)',
        specPlotTitle: 'Recovered Baseband |M̂(f)|',
        freqHz: outStage.freqHz,
        specTraces: [
          { label: '|M̂(f)|', role: 'recovered', magValues: outStage.magV },
          { label: '|M(f)| orig', role: 'message', magValues: msgStage.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, simData.messageBwHz * 3.5),
        extraVisual: (
          <OriginalVsRecoveredPlot
            title="AM"
            timeAxisSec={msgStage.timeAxisSec.slice(0, envSliceCount)}
            originalSamples={simData.messageSamples.slice(0, envSliceCount)}
            recoveredSamples={simData.recoveredSamples.slice(0, envSliceCount)}
            height={195}
          />
        ),
      },
    );

    return list;
  }, [
    simData,
    blockSpectra,
    msgStage,
    modStage,
    chStage,
    rectStage,
    rcStage,
    outStage,
    modulatorMethod,
    carrierHz,
    carrierAmpV,
    messageFreqHz,
    messageAmpV,
    a1Coeff,
    a2Coeff,
    diodeThresholdV,
    modulationIndex,
    attenuationDb,
    noiseRmsV,
    rcTimeMs,
    activeMu,
    rfSliceCount,
    envSliceCount,
    rectSliceCount,
    maxSpecFreqHz,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'bw',
      label: 'Transmission Bandwidth BT',
      measured: simData.transmissionBwHz.toFixed(0),
      formula: simData.transmissionBwHz.toFixed(0),
      unit: 'Hz',
      definition: 'BT = 2W around fc',
      matchesFormula: true,
    },
    {
      id: 'power',
      label: 'Total AM Power Pt',
      measured: simData.totalTxPowerW.toFixed(3),
      formula: simData.formulaTxPowerW.toFixed(3),
      unit: 'W',
      definition: 'Pc + Psb = (Ac_eff²/2)(1 + μ²Pm)',
      matchesFormula: Math.abs(simData.totalTxPowerW - simData.formulaTxPowerW) <= 0.14,
    },
    {
      id: 'snr',
      label: 'Envelope Detector Output SNR',
      measured: noiseRmsV > 1e-6 ? simData.outputSnrDb.toFixed(1) : '∞',
      formula: noiseRmsV > 1e-6 ? simData.channelSnrDb.toFixed(1) : '∞',
      unit: 'dB',
      definition: 'Post-detection baseband SNR vs pre-detection CNR in BT = 2W',
      matchesFormula: null,
    },
    {
      id: 'mu',
      label: 'Modulation Index μ',
      measured: simData.measuredMu.toFixed(3),
      formula: activeMu.toFixed(3),
      unit: '',
      definition:
        modulatorMethod === 'square-law'
          ? `ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹ → μ = ka·Am`
          : modulatorMethod === 'switching'
          ? `ka = 4/(πAc) = ${simData.effectiveKa.toFixed(2)} V⁻¹ → μ = ka·Am`
          : 'Trapezoid (Hmax − Hmin) / (Hmax + Hmin)',
      matchesFormula:
        activeMu <= 1.0 &&
        !simData.hasSpectralOverlap &&
        Math.abs(simData.measuredMu - activeMu) <= 0.1,
      toleranceNote:
        activeMu > 1
          ? 'Over-modulated (μ > 1)'
          : simData.hasSpectralOverlap
          ? 'Overlap fc ≤ 3W'
          : undefined,
    },
  ];

  const observations = [
    modulatorMethod === 'square-law'
      ? `Square-Law (ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹, μ = ${activeMu.toFixed(2)}): ${
          simData.hasSpectralOverlap
            ? `fc = ${carrierHz} Hz ≤ 3W (${(3 * simData.messageBwHz).toFixed(0)} Hz), so unwanted baseband a2·m²(t) leaks into the BPF passband!`
            : `fc = ${carrierHz} Hz > 3W allows the BPF (width ${simData.bpfBandwidthHz.toFixed(0)} Hz) to isolate AM from baseband m² and 2fc.`
        }`
      : modulatorMethod === 'switching'
      ? `Switching Modulator: diode conducts when v1(t) ≥ ${diodeThresholdV.toFixed(2)} V, giving ka = 4/(πAc) = ${simData.effectiveKa.toFixed(2)} V⁻¹ and output carrier Ac/2 = ${(carrierAmpV * 0.5).toFixed(2)} V.`
      : activeMu > 1
      ? `Over-modulation (μ = ${activeMu.toFixed(2)} > 1) causes envelope phase reversal and distorts diode detection.`
      : `Modulation index μ = ${activeMu.toFixed(2)} keeps 1 + ka·m(t) > 0 with ${simData.efficiencyPct.toFixed(1)}% sideband efficiency.`,
    simData.rcStatus === 'diagonal-clipping'
      ? `RC = ${rcTimeMs.toFixed(2)} ms > upper bound ${simData.rcMaxMs.toFixed(2)} ms: capacitor discharges too slowly, causing diagonal clipping.`
      : simData.rcStatus === 'too-fast'
      ? `RC = ${rcTimeMs.toFixed(2)} ms < lower bound ${simData.rcMinMs.toFixed(2)} ms: capacitor drops between RF peaks, leaving carrier ripple.`
      : `RC = ${rcTimeMs.toFixed(2)} ms sits cleanly inside [1/fc, √(1−μ²)/(μ·2πfm)] = [${simData.rcMinMs.toFixed(2)}, ${simData.rcMaxMs.toFixed(2)}] ms.`,
    `Carrier uses ${simData.carrierPowerW.toFixed(2)} W (${(100 - simData.efficiencyPct).toFixed(1)}%) while both sidebands share ${simData.sidebandPowerW.toFixed(2)} W (cap 33.3% for tone).`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 space-y-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:pr-1">
        <SignalSourceCard
          sourceKind={sourceKind}
          onSourceKindChange={setSourceKind}
          messageFreqHz={messageFreqHz}
          onMessageFreqChange={setMessageFreqHz}
          messageAmpV={messageAmpV}
          onMessageAmpChange={setMessageAmpV}
          playingTarget={playingTarget}
          onTogglePlay={togglePlay}
          onAudioFileLoaded={(samples, sampleRate, name) =>
            setCustomAudio({ samples, sampleRate, name })
          }
          audioFileName={customAudio?.name ?? null}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            Tunable Modulator &amp; Detector Controls
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              AM Generator Architecture
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'square-law', label: 'Square-Law' },
                  { id: 'switching', label: 'Switching' },
                  { id: 'direct', label: 'Direct AM' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModulatorMethod(opt.id)}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    modulatorMethod === opt.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {modulatorMethod === 'square-law' && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-[var(--text-primary)] flex justify-between">
                <span>Gen I: v_o = a1·v_i + a2·v_i²</span>
                <span className="font-mono text-[var(--accent-primary)]">
                  ka = {simData.effectiveKa.toFixed(2)} V⁻¹
                </span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Linear term a1</span>
                  <span className="font-mono tabular-nums">{a1Coeff.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={a1Coeff}
                  onChange={(e) => setA1Coeff(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Quadratic term a2</span>
                  <span className="font-mono tabular-nums">{a2Coeff.toFixed(2)} V⁻¹</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.65}
                  step={0.02}
                  value={a2Coeff}
                  onChange={(e) => setA2Coeff(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>3rd-order distortion a3</span>
                  <span className="font-mono tabular-nums">{a3Coeff.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.15}
                  step={0.01}
                  value={a3Coeff}
                  onChange={(e) => setA3Coeff(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <div className="grid grid-cols-3 gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSourceKind('sinusoid');
                    setMessageFreqHz(140);
                    setCarrierHz(3500);
                    setA1Coeff(1.0);
                    setA2Coeff(0.32);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Clean (fc&gt;3W)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceKind('triangle');
                    setMessageFreqHz(340);
                    setCarrierHz(1250);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Overlap (fc≤3W)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceKind('sinusoid');
                    setCarrierHz(3500);
                    setA1Coeff(1.0);
                    setA2Coeff(0.62);
                    setMessageAmpV(1.0);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Over-mod (μ&gt;1)
                </button>
              </div>
            </div>
          )}

          {modulatorMethod === 'switching' && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-[var(--text-primary)] flex justify-between">
                <span>Gen II: Diode Switch p(t)</span>
                <span className="font-mono text-[var(--accent-primary)]">
                  ka = 4/(πAc) = {simData.effectiveKa.toFixed(2)}
                </span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Diode knee Vγ</span>
                  <span className="font-mono tabular-nums">{diodeThresholdV.toFixed(2)} V</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.05}
                  value={diodeThresholdV}
                  onChange={(e) => setDiodeThresholdV(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <div className="text-[11px] font-mono flex justify-between text-[var(--text-muted)]">
                <span>Ac / |m| = {(carrierAmpV / Math.max(0.05, messageAmpV)).toFixed(2)}×</span>
                <span>μ = {activeMu.toFixed(2)}</span>
              </div>
            </div>
          )}

          {modulatorMethod === 'direct' && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Modulation index μ</span>
                <span className="font-mono tabular-nums font-medium">
                  {modulationIndex.toFixed(2)} {modulationIndex > 1 ? '(Over-mod)' : ''}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.5}
                step={0.05}
                value={modulationIndex}
                onChange={(e) => setModulationIndex(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
              <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={1000}
              max={6500}
              step={250}
              value={carrierHz}
              onChange={(e) => setCarrierHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier amplitude Ac</span>
              <span className="font-mono tabular-nums font-medium">{carrierAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={2.6}
              step={0.1}
              value={carrierAmpV}
              onChange={(e) => setCarrierAmpV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          {modulatorMethod !== 'direct' && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Tx BPF passband scale</span>
                <span className="font-mono tabular-nums font-medium">{bpfWidthScale.toFixed(1)}× (2W)</span>
              </div>
              <input
                type="range"
                min={0.9}
                max={2.4}
                step={0.1}
                value={bpfWidthScale}
                onChange={(e) => setBpfWidthScale(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Detector RC time constant</span>
              <span className="font-mono tabular-nums font-medium">{rcTimeMs.toFixed(2)} ms</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={5.0}
              step={0.05}
              value={rcTimeMs}
              onChange={(e) => setRcTimeMs(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[11px] font-mono text-[var(--text-muted)] flex justify-between">
              <span>Window: [{simData.rcMinMs.toFixed(2)}, {simData.rcMaxMs.toFixed(2)}] ms</span>
              <span
                className={
                  simData.rcStatus === 'optimal'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }
              >
                {simData.rcStatus === 'optimal'
                  ? 'Optimal'
                  : simData.rcStatus === 'too-fast'
                  ? 'Ripple'
                  : 'Diag. clip'}
              </span>
            </div>
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel attenuation</span>
              <span className="font-mono tabular-nums font-medium">{attenuationDb.toFixed(1)} dB</span>
            </div>
            <input
              type="range"
              min={0}
              max={15}
              step={0.5}
              value={attenuationDb}
              onChange={(e) => setAttenuationDb(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel noise σn</span>
              <span className="font-mono tabular-nums font-medium">{noiseRmsV.toFixed(3)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.2}
              step={0.01}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-5">
        <BlockFlowExplorer
          title={
            modulatorMethod === 'square-law'
              ? 'Conventional AM Block Pipeline: Square-Law Modulator → Envelope Detector'
              : modulatorMethod === 'switching'
              ? 'Conventional AM Block Pipeline: Diode Switching Modulator → Envelope Detector'
              : 'Conventional AM Block Pipeline: Direct AM → Envelope Detector'
          }
          subtitle="Follow the output waveform and spectrum at every wire in the modulator and demodulator—click any block in the schematic or tune sliders to inspect effects live."
          blocks={blocks}
          defaultSelectedId={modulatorMethod === 'direct' ? 'am-bpf' : 'am-nonlinear'}
        />

        {/* Supplementary Geometry, Power Budget & Practical Applications */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PhasorPlot
            title="AM Carrier & Sideband Phasor"
            vectors={[
              { label: 'Carrier Ac', role: 'carrier', amplitudeV: carrierAmpV, frequencyHz: 0, phaseRad: 0 },
              {
                label: 'USB (+fm)',
                role: 'modulated',
                amplitudeV: (activeMu * carrierAmpV) / 2,
                frequencyHz: messageFreqHz,
                phaseRad: 0,
              },
              {
                label: 'LSB (-fm)',
                role: 'message',
                amplitudeV: (activeMu * carrierAmpV) / 2,
                frequencyHz: -messageFreqHz,
                phaseRad: 0,
              },
            ]}
            maxRadiusV={carrierAmpV * (1 + Math.min(1.5, activeMu)) * 1.15}
            height={220}
          />
          <TrapezoidLissajousPlot
            title="AM Trapezoid Pattern"
            xSignal={simData.trapezoidX}
            ySignal={simData.trapezoidY}
            mode="trapezoid"
            rangeV={Math.max(2, carrierAmpV * (1 + Math.min(1.5, activeMu)) * 1.1)}
            height={220}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SankeyFlowPlot
            title="AM Power Flow"
            nodes={[
              { id: 'tx', label: 'Total AM', column: 0, powerW: simData.totalTxPowerW, role: 'modulated' },
              { id: 'car', label: 'Carrier', column: 1, powerW: simData.carrierPowerW, role: 'carrier' },
              { id: 'sb', label: 'Sidebands', column: 1, powerW: simData.sidebandPowerW, role: 'recovered' },
            ]}
            links={[
              { fromId: 'tx', toId: 'car', powerW: simData.carrierPowerW, role: 'carrier' },
              { fromId: 'tx', toId: 'sb', powerW: simData.sidebandPowerW, role: 'recovered' },
            ]}
            showLegend={false}
            height={215}
          />
          <TheoryCurvePlot
            title="Efficiency η (Max 33.3%)"
            xLabel="Modulation index μ"
            yLabel="Efficiency η (%)"
            xUnit=""
            yUnit="%"
            series={[
              { label: 'Tone efficiency η(μ)', role: 'theory', x: effCurve.muAxis, y: effCurve.etaPct, dashed: true },
            ]}
            xRange={[0, 1.2]}
            yRange={[0, 45]}
            kneeAnnotation={{
              x: Math.min(1.2, activeMu),
              y: simData.efficiencyPct,
              label: `η = ${simData.efficiencyPct.toFixed(1)}%`,
            }}
            height={215}
          />
        </div>

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Where Conventional AM Is Used (and Why)
            </h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                  <th className="py-1.5 pr-2 font-medium">Service</th>
                  <th className="py-1.5 pr-2 font-medium">Band</th>
                  <th className="py-1.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {AM_USES_ROWS.map((row) => (
                  <tr key={row.service}>
                    <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">{row.service}</td>
                    <td className="py-1.5 pr-2 font-mono text-[11px] text-[var(--text-secondary)]">{row.band}</td>
                    <td className="py-1.5 text-[11px] text-[var(--text-muted)]">{row.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2 text-xs">
            <h3 className="font-semibold text-[var(--text-primary)]">Trade-offs &amp; Safety Feature</h3>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              <strong className="text-[var(--text-primary)]">Advantages:</strong> Passive 3-part diode + RC envelope detection requires no local oscillator, making receivers rugged and inexpensive. Aviation keeps AM because there is <em>no capture effect</em> (simultaneous transmissions are both heard).
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              <strong className="text-[var(--text-primary)]">Disadvantages:</strong> Low power efficiency (≥ 66.7% power in carrier for a tone) and 2× redundant spectral bandwidth (2W).
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="Conventional AM"
      note="Trace every block output in Conventional AM: Generation I Square-Law (Sources → Adder → Nonlinear Device → BPF) and Generation II Diode Switching through the 3-stage Envelope Detector."
      formulas={[
        { label: 'Square-Law', tex: 'v_o=a_1 v_i+a_2 v_i^2,\\; k_a=\\frac{2a_2}{a_1},\\; f_c>3W' },
        { label: 'Switching', tex: 'v_o|_{f_c}=\\frac{A_c}{2}\\!\\left[1+\\frac{4}{\\pi A_c}m(t)\\right]\\cos\\omega_c t' },
        { label: 'RC Design', tex: '\\frac{1}{f_c}\\ll RC\\le\\frac{\\sqrt{1-\\mu^2}}{\\mu\\,2\\pi f_m}' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
