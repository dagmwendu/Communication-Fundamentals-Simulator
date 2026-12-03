import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCw } from 'lucide-react';
import {
  computeStageSpectrum,
  evaluateDsbScChain,
  type AmSourceKind,
  type DsbModulatorType,
} from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  PhasorPlot,
  PolarPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../plots';
import { BlockFlowExplorer, type BlockFlowNode } from './BlockFlowExplorer';
import { SignalSourceCard } from './SignalSourceCard';
import { useChainAudio } from './useChainAudio';

const RF_BAND_OPTIONS = [
  { label: '1 MHz (AM)', freqHz: 1e6 },
  { label: '10 MHz (SW)', freqHz: 10e6 },
  { label: '100 MHz (VHF)', freqHz: 100e6 },
];

const PHASE_ERROR_TABLE = [
  { phi: '0°', cosPhi: '1.000', loss: '0 dB' },
  { phi: '20°', cosPhi: '0.940', loss: '−0.54 dB' },
  { phi: '60°', cosPhi: '0.500', loss: '−6.0 dB' },
  { phi: '90°', cosPhi: '0.000', loss: 'Quadrature null' },
];

export function DsbScPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [modulatorType, setModulatorType] = useState<DsbModulatorType>('balanced');
  const [balanceImbalancePct, setBalanceImbalancePct] = useState(0);
  const [squaringPhaseInvert, setSquaringPhaseInvert] = useState(false);
  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [messageFreqHz, setMessageFreqHz] = useState(140);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.5);
  const [carrierHz, setCarrierHz] = useState(3500);
  const [phaseErrorDeg, setPhaseErrorDeg] = useState(0);
  const [freqOffsetHz, setFreqOffsetHz] = useState(0);
  const [oscPpm, setOscPpm] = useState(10);
  const [rfBandIdx, setRfBandIdx] = useState(1);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.03);
  const [recoveryMode, setRecoveryMode] = useState<'both' | 'costas' | 'squaring'>('both');
  const [lockAnimating, setLockAnimating] = useState(false);
  const [lockProgress, setLockProgress] = useState(1.0);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const handleReset = () => {
    setModulatorType('balanced');
    setBalanceImbalancePct(0);
    setSquaringPhaseInvert(false);
    setSourceKind('sinusoid');
    setMessageFreqHz(140);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.5);
    setCarrierHz(3500);
    setPhaseErrorDeg(0);
    setFreqOffsetHz(0);
    setOscPpm(10);
    setRfBandIdx(1);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.03);
    setRecoveryMode('both');
    setLockAnimating(false);
    setLockProgress(1.0);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  useEffect(() => {
    if (!lockAnimating) return;
    const id = window.setInterval(() => {
      setLockProgress((prev) => {
        const next = prev + 0.035;
        if (next >= 1) {
          setLockAnimating(false);
          return 1;
        }
        return next;
      });
    }, 55);
    return () => window.clearInterval(id);
  }, [lockAnimating]);

  const rfCenterHz = RF_BAND_OPTIONS[rfBandIdx].freqHz;
  const oscDriftHz = rfCenterHz * oscPpm * 1e-6;

  const simData = useMemo(() => {
    return evaluateDsbScChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      phaseErrorDeg,
      freqOffsetHz,
      attenuationDb,
      noiseRmsV,
      modulatorType,
      balanceImbalancePct,
      squaringPhaseInvert,
      customAudioSamples: customAudio?.samples ?? null,
    });
  }, [
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    phaseErrorDeg,
    freqOffsetHz,
    attenuationDb,
    noiseRmsV,
    modulatorType,
    balanceImbalancePct,
    squaringPhaseInvert,
    customAudio,
  ]);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    phaseErrorDeg,
    freqOffsetHz,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const phaseGeometry = useMemo(() => {
    const anglesRad: number[] = [];
    const radii: number[] = [];
    for (let deg = 0; deg <= 360; deg += 4) {
      const r = (deg * Math.PI) / 180;
      anglesRad.push(r);
      radii.push(Math.abs(Math.cos(r)));
    }
    const degAxis: number[] = [];
    const cosCurve: number[] = [];
    for (let d = 0; d <= 180; d += 5) {
      degAxis.push(d);
      cosCurve.push(Math.cos((d * Math.PI) / 180));
    }
    return { anglesRad, radii, degAxis, cosCurve };
  }, []);

  const lockCurves = useMemo(() => {
    const count = Math.max(2, Math.round(lockProgress * simData.recoveryTimeMs.length));
    const t = simData.recoveryTimeMs.slice(0, count);
    const costas = simData.costasLoopPhaseErrDeg.slice(0, count);
    const squaring = simData.squaringLoopPhaseErrDeg.slice(0, count);
    const lastIdx = count - 1;
    const activeErrDeg =
      recoveryMode === 'squaring' ? squaring[lastIdx] : costas[lastIdx];
    return { t, costas, squaring, activeErrDeg };
  }, [lockProgress, simData, recoveryMode]);

  const intermediateSpecs = useMemo(() => {
    const sr = simData.sampleRateHz;
    return {
      carrierSpec: computeStageSpectrum(simData.carrierSamples, sr),
      branchPlusSpec: computeStageSpectrum(simData.txBranchPlusSamples, sr),
      preBpfRingSpec: computeStageSpectrum(simData.preBpfRingSamples, sr),
      loSpec: computeStageSpectrum(simData.loSamples, sr),
    };
  }, [
    simData.carrierSamples,
    simData.txBranchPlusSamples,
    simData.preBpfRingSamples,
    simData.loSamples,
    simData.sampleRateHz,
  ]);

  const msgStage = simData.stages[0];
  const modStage = simData.stages.find((s) => s.id === 'dsb-mod') ?? simData.stages[1];
  const chStage = simData.stages.find((s) => s.id === 'dsb-ch') ?? simData.stages[2];
  const mixStage = simData.stages.find((s) => s.id === 'dsb-mix') ?? simData.stages[3];
  const lpfStage = simData.stages.find((s) => s.id === 'dsb-lpf') ?? simData.stages[4];

  const cosScale = Math.cos((phaseErrorDeg * Math.PI) / 180);
  const rfSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.008));
  const fullSliceCount = msgStage.timeAxisSec.length;

  const blocks: BlockFlowNode[] = useMemo(() => {
    const list: BlockFlowNode[] = [
      {
        id: 'dsb-inputs',
        section: 'modulator',
        diagramTitle: 'Block 1 · Sources',
        diagramSymbol: 'm(t) & Ac cos',
        outputWireLabel: 'm(t), c(t)',
        blockTitle: 'Message Signal m(t) & Carrier Oscillator c(t)',
        ioSummary: `Zero-mean ${msgStage.subtitle} & Carrier fc = ${carrierHz} Hz`,
        explanation:
          'Unlike Conventional AM, NO DC offset is added to m(t). Every watt of modulator output goes straight into the upper and lower sidebands.',
        liveEffectNote: `Carrier fc = ${carrierHz} Hz, Ac = ${carrierAmpV.toFixed(2)} V; zero-crossings in m(t) will invert RF phase by 180°.`,
        statusLabel: 'Zero-DC message input',
        statusTone: 'nominal',
        formulaTex: 'm(t),\\quad c(t)=A_c\\cos(2\\pi f_c t)',
        timeAxisSec: msgStage.timeAxisSec,
        timeTraces: [
          { label: 'Carrier c(t)', role: 'carrier', samples: simData.carrierSamples },
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Inputs: m(t) & Carrier c(t)',
        specPlotTitle: 'Input Spectra: |M(f)| & |C(f)|',
        freqHz: msgStage.freqHz,
        specTraces: [
          { label: '|M(f)| (baseband)', role: 'message', magValues: msgStage.magV },
          { label: '|C(f)| (fc)', role: 'carrier', magValues: intermediateSpecs.carrierSpec.magV },
        ],
        specMaxFreqHz: carrierHz * 1.8,
      },
    ];

    if (modulatorType === 'balanced') {
      list.push(
        {
          id: 'dsb-branches',
          section: 'modulator',
          diagramTitle: 'Block 2 · AM± Arms',
          diagramSymbol: 's+(t) & s−(t)',
          outputWireLabel: 's+, s−',
          blockTitle: 'Balanced AM Branches: Upper s+(t) & Inverted s−(t)',
          ioSummary: 'Inputs: +m(t), −m(t), c(t) → Two AM Modulators → Outputs: s+(t), s−(t)',
          explanation:
            'Two identical AM modulators receive opposite messages +m(t) and −m(t). Notice each branch still carries a strong carrier spike at fc in its spectrum!',
          liveEffectNote:
            balanceImbalancePct > 0
              ? `Gain imbalance of ${balanceImbalancePct}% reduces lower branch s−(t) amplitude—carrier cancellation next will be imperfect!`
              : 'Perfect 0% branch imbalance guarantees equal carrier amplitude in s+(t) and s−(t).',
          statusLabel: balanceImbalancePct > 0 ? `${balanceImbalancePct}% arm mismatch` : 'Arms balanced',
          statusTone: balanceImbalancePct > 0 ? 'warning' : 'nominal',
          formulaTex: 's_+(t)=\\frac{A_c}{2}[1+m(t)]\\cos\\omega_c t,\\quad s_-(t)=\\frac{A_c}{2}[1-m(t)]\\cos\\omega_c t',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [
            { label: 'Upper AM s+(t)', role: 'theory', samples: simData.txBranchPlusSamples },
            { label: 'Lower AM s−(t)', role: 'carrier', samples: simData.txBranchMinusSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Balanced Arms: s+(t) & s−(t)',
          specPlotTitle: 'Branch |S+(f)| (Has fc)',
          freqHz: intermediateSpecs.branchPlusSpec.freqHz,
          specTraces: [
            { label: '|S+(f)| (carrier + sidebands)', role: 'carrier', magValues: intermediateSpecs.branchPlusSpec.magV },
          ],
          specMinFreqHz: Math.max(0, carrierHz - 1800),
          specMaxFreqHz: carrierHz + 1800,
        },
        {
          id: 'dsb-mod',
          section: 'modulator',
          diagramTitle: 'Block 3 · Subtract',
          diagramSymbol: 's+ − s−',
          outputWireLabel: 's_DSB(t)',
          blockTitle: 'Balanced Subtractor Output s_DSB(t) = s+(t) − s−(t)',
          ioSummary: 'Inputs: s+(t), s−(t) → Difference Node (−) → Output: s_DSB(t)',
          explanation:
            'Subtracting s−(t) from s+(t) cancels the carrier line at fc while reinforcing the double sidebands ±fm. Notice the 180° carrier phase reversal at every m(t) zero-crossing.',
          liveEffectNote:
            balanceImbalancePct > 0
              ? `Carrier leakage visible at ${carrierHz} Hz (${simData.carrierSuppressionDb.toFixed(1)} dB suppression).`
              : `Clean carrier null at ${carrierHz} Hz (${simData.carrierSuppressionDb.toFixed(1)} dB suppression); BT = ${simData.transmissionBwHz.toFixed(0)} Hz.`,
          statusLabel: balanceImbalancePct > 0 ? `Leak (${simData.carrierSuppressionDb.toFixed(0)} dB supp.)` : 'Carrier suppressed',
          statusTone: balanceImbalancePct > 0 ? 'warning' : 'nominal',
          formulaTex: 's_{\\text{DSB}}(t) = s_+(t) - s_-(t) = A_c m(t)\\cos(2\\pi f_c t)',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [
            { label: 'DSB-SC s(t)', role: 'modulated', samples: simData.modulatedSamples },
            { label: 'Envelope m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Balanced DSB-SC s(t)',
          specPlotTitle: 'DSB-SC Spectrum |S(f)|',
          freqHz: modStage.freqHz,
          specTraces: [{ label: '|S_DSB(f)|', role: 'modulated', magValues: modStage.magV }],
          specMinFreqHz: Math.max(0, carrierHz - 1800),
          specMaxFreqHz: carrierHz + 1800,
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.transmissionBwHz / 2),
            carrierHz + simData.transmissionBwHz / 2,
          ],
        },
      );
    } else if (modulatorType === 'ring') {
      list.push(
        {
          id: 'dsb-ring-raw',
          section: 'modulator',
          diagramTitle: 'Block 2 · Ring Bridge',
          diagramSymbol: 'm(t) · p_sq(t)',
          outputWireLabel: 'v_ring(t)',
          blockTitle: 'Diode Ring Switching Output v_ring(t) = m(t) · p_sq(t)',
          ioSummary: 'Inputs: m(t), ±1 Carrier Square Wave → Diode Bridge → Output: v_ring(t)',
          explanation:
            'The four-diode ring flips polarity ±1 at carrier rate fc, generating DSB-SC around fc PLUS odd switching harmonics at 3fc and 5fc before filtering.',
          liveEffectNote:
            balanceImbalancePct > 0
              ? `Diode bridge mismatch (${balanceImbalancePct}%) injects a leaked carrier component at fc.`
              : 'Symmetric switching cancels baseband m(t) and the fc carrier line, leaving sidebands at odd carrier harmonics.',
          statusLabel: 'Pre-BPF odd harmonics',
          statusTone: balanceImbalancePct > 0 ? 'warning' : 'nominal',
          formulaTex: 'v_{\\text{ring}}(t) = m(t)\\cdot\\text{sgn}(\\cos 2\\pi f_c t)',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [
            { label: 'Ring raw v_ring(t)', role: 'modulated', samples: simData.preBpfRingSamples },
            { label: 'Ring switch ±1', role: 'carrier', samples: simData.ringSwitchSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Ring Switch Raw Output',
          specPlotTitle: 'Pre-BPF Ring (fc, 3fc)',
          freqHz: intermediateSpecs.preBpfRingSpec.freqHz,
          specTraces: [
            { label: 'Pre-BPF |V_ring(f)|', role: 'carrier', magValues: intermediateSpecs.preBpfRingSpec.magV },
            { label: 'Post-BPF DSB-SC', role: 'modulated', magValues: modStage.magV },
          ],
          specMaxFreqHz: carrierHz * 3.25,
        },
        {
          id: 'dsb-mod',
          section: 'modulator',
          diagramTitle: 'Block 3 · BPF @ fc',
          diagramSymbol: `BPF (${carrierHz} Hz)`,
          outputWireLabel: 's_DSB(t)',
          blockTitle: 'Ring Bandpass Filter Output s_DSB(t)',
          ioSummary: 'Input: v_ring(t) → Bandpass Filter at fc → Output: s_DSB(t)',
          explanation:
            'Passes only the fundamental ±fc sidebands while rejecting 3fc and 5fc odd switching harmonics.',
          liveEffectNote: `Carrier suppression = ${simData.carrierSuppressionDb.toFixed(1)} dB; clean DSB-SC waveform ready for channel.`,
          statusLabel: balanceImbalancePct > 0 ? `Leak (${simData.carrierSuppressionDb.toFixed(0)} dB)` : 'Clean DSB-SC',
          statusTone: balanceImbalancePct > 0 ? 'warning' : 'nominal',
          formulaTex: 's_{\\text{DSB}}(t) = \\text{BPF}_{f_c}\\{v_{\\text{ring}}(t)\\} = \\frac{4}{\\pi}m(t)\\cos(2\\pi f_c t)',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [{ label: 'BPF DSB-SC s(t)', role: 'modulated', samples: simData.modulatedSamples }],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Post-BPF DSB-SC s(t)',
          specPlotTitle: 'DSB-SC Spectrum |S(f)|',
          freqHz: modStage.freqHz,
          specTraces: [{ label: '|S_DSB(f)|', role: 'modulated', magValues: modStage.magV }],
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
        id: 'dsb-mod',
        section: 'modulator',
        diagramTitle: 'Block 2 · Multiplier',
        diagramSymbol: 'm(t) × c(t)',
        outputWireLabel: 's_DSB(t)',
        blockTitle: 'Product Modulator Output s_DSB(t) = Ac m(t) cos(2πfct)',
        ioSummary: 'Inputs: m(t), c(t) → Analog Multiplier (×) → Output: s_DSB(t)',
        explanation:
          'Directly multiplies m(t) and Ac cos(2πfct), translating M(f) cleanly to fc ± fm with carrier phase inversions wherever m(t) changes sign.',
        liveEffectNote:
          balanceImbalancePct > 0
            ? `DC offset imbalance leaks carrier at fc (${simData.carrierSuppressionDb.toFixed(1)} dB suppression).`
            : `Zero carrier line at fc; 100% of power rests in the two sidebands.`,
        statusLabel: balanceImbalancePct > 0 ? `Leak (${simData.carrierSuppressionDb.toFixed(0)} dB)` : 'Carrier suppressed',
        statusTone: balanceImbalancePct > 0 ? 'warning' : 'nominal',
        formulaTex: 's_{\\text{DSB}}(t) = A_c m(t)\\cos(2\\pi f_c t)',
        timeAxisSec: modStage.timeAxisSec,
        timeTraces: [
          { label: 'DSB-SC s(t)', role: 'modulated', samples: simData.modulatedSamples },
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Product Modulator s(t)',
        specPlotTitle: 'DSB-SC Spectrum |S(f)|',
        freqHz: modStage.freqHz,
        specTraces: [{ label: '|S_DSB(f)|', role: 'modulated', magValues: modStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - 1800),
        specMaxFreqHz: carrierHz + 1800,
        bandwidthBracketHz: [
          Math.max(0, carrierHz - simData.transmissionBwHz / 2),
          carrierHz + simData.transmissionBwHz / 2,
        ],
      });
    }

    // Channel + Carrier Recovery + Coherent Mixer + LPF Output
    list.push(
      {
        id: 'dsb-ch',
        section: 'channel',
        diagramTitle: 'Channel + Rx BPF',
        diagramSymbol: `-${attenuationDb.toFixed(0)}dB + n(t)`,
        outputWireLabel: 'r(t)',
        blockTitle: 'Channel & Pre-Detection Bandpass Filter r(t)',
        ioSummary: `Input: s_DSB(t) → −${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(2)} V → Output: r(t)`,
        explanation:
          'Channel path loss and noise corrupt the transmitted wave. Because DSB-SC crosses zero whenever m(t) changes sign, envelope detection would rectify |m(t)|; coherent carrier recovery is required.',
        liveEffectNote:
          noiseRmsV > 1e-6
            ? `Channel CNR = ${simData.channelSnrDb.toFixed(1)} dB in BT = ${simData.transmissionBwHz.toFixed(0)} Hz.`
            : 'Noise-free channel.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{DSB}}(t) + n_{\\text{BPF}}(t)',
        timeAxisSec: chStage.timeAxisSec,
        timeTraces: [{ label: 'Received r(t)', role: 'noise', samples: simData.rxRfSamples }],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Received DSB-SC r(t)',
        specPlotTitle: 'Received Spectrum |R(f)|',
        freqHz: chStage.freqHz,
        specTraces: [{ label: '|R(f)|', role: 'noise', magValues: chStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - 1800),
        specMaxFreqHz: carrierHz + 1800,
      },
      {
        id: 'dsb-cr',
        section: 'demodulator',
        diagramTitle: 'Demod 1 · LO Sync',
        diagramSymbol: `Δφ=${phaseErrorDeg}°, Δf=${freqOffsetHz}Hz`,
        outputWireLabel: 'c_LO(t)',
        blockTitle: 'Carrier Recovery (Squaring & Costas Loops) → Local Oscillator c_LO(t)',
        ioSummary: `Input: r(t) → Carrier Recovery / Manual Error → Output: cos(2π(fc+Δf)t + Δφ)`,
        explanation:
          'Because DSB-SC suppresses the carrier, the receiver regenerates a synchronous LO via a Squaring Loop (squaring r²(t) creates a spectral spike at 2fc, then ÷2) or Costas I/Q Loop (drives discriminator I·Q ∝ sin 2φ → 0).',
        liveEffectNote: squaringPhaseInvert
          ? '180° squaring-loop ambiguity active: LO polarity is inverted!'
          : `LO phase error Δφ = ${phaseErrorDeg}°, frequency drift Δf = ${freqOffsetHz} Hz.`,
        statusLabel: squaringPhaseInvert
          ? '180° inverted LO'
          : Math.abs(freqOffsetHz) > 0
          ? `Drifting Δf=${freqOffsetHz} Hz`
          : `Δφ=${phaseErrorDeg}°`,
        statusTone: squaringPhaseInvert || Math.abs(freqOffsetHz) > 0 || phaseErrorDeg >= 45 ? 'warning' : 'nominal',
        formulaTex: 's^2(t) = \\frac{A_c^2 m^2(t)}{2}\\!\\left[1 + \\cos(4\\pi f_c t)\\right]',
        timeAxisSec: modStage.timeAxisSec,
        timeTraces: [
          { label: 'Local LO cos(·)', role: 'recovered', samples: simData.loSamples },
          { label: 'Tx Carrier (ref)', role: 'theory', samples: simData.carrierSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Tx Carrier vs Local LO',
        specPlotTitle: 'LO Spectrum |C_LO(f)|',
        freqHz: intermediateSpecs.loSpec.freqHz,
        specTraces: [{ label: '|C_LO(f)|', role: 'recovered', magValues: intermediateSpecs.loSpec.magV }],
        specMaxFreqHz: carrierHz * 1.8,
        extraVisual: (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Squaring Loop (s² → 2fc) &amp; Costas I/Q Lock Controls
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {(['both', 'costas', 'squaring'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setRecoveryMode(m)}
                    className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                      recoveryMode === m
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {m === 'both' ? 'Both' : m === 'costas' ? 'Costas' : 'Squaring'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    if (lockProgress >= 0.99) setLockProgress(0.05);
                    setLockAnimating((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                >
                  {lockAnimating ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  <span>{lockAnimating ? 'Pause' : 'Animate lock'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLockProgress(0.05);
                    setLockAnimating(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>Replay</span>
                </button>
              </div>
            </div>
            <SpectrumPlot
              title={`Squaring @ 2fc=${carrierHz * 2} Hz`}
              freqHz={simData.squarerSpecFreqHz}
              traces={[
                { label: '|S²(f)| (m² + 2fc)', role: 'carrier', magValues: simData.squarerSpecMagV },
              ]}
              minFreqHz={0}
              maxFreqHz={carrierHz * 2.35}
              height={190}
            />
          </div>
        ),
        secondaryVisual: (
          <div className="space-y-3">
            <TimePlot
              title="Costas I/Q & Discriminator"
              timeAxisSec={modStage.timeAxisSec}
              traces={[
                { label: 'I-arm (cos φ)', role: 'recovered', samples: simData.costasIArmSamples },
                { label: 'Q-arm (sin φ)', role: 'carrier', samples: simData.costasQArmSamples, dashed: true },
                { label: 'Discriminator I·Q', role: 'modulated', samples: simData.costasDiscriminatorSamples },
              ]}
              height={222}
            />
          </div>
        ),
      },
      {
        id: 'dsb-mix',
        section: 'demodulator',
        diagramTitle: 'Demod 2 · Mixer',
        diagramSymbol: 'r(t) × c_LO(t)',
        outputWireLabel: 'v_mix(t)',
        blockTitle: 'Coherent Product Mixer Output (Pre-LPF 0 Hz & 2fc)',
        ioSummary: 'Inputs: r(t), c_LO(t) → Product Mixer (×) → Output: v_mix(t)',
        explanation:
          'Multiplying DSB-SC by 2cos(2π(fc+Δf)t + φ) down-converts the sidebands to baseband 0 Hz AND creates an unwanted double-frequency image around 2fc.',
        liveEffectNote:
          `Pre-LPF spectrum visibly holds BOTH the wanted baseband at 0 Hz AND the unwanted 2fc term at ${carrierHz * 2} Hz before filtering.`,
        statusLabel: 'Baseband + 2fc image',
        statusTone: 'nominal',
        formulaTex: '2s(t)\\cos(2\\pi f_c t + \\phi) = A_c m(t)\\cos\\phi\\,[1 + \\cos(4\\pi f_c t)]',
        timeAxisSec: mixStage.timeAxisSec,
        timeTraces: [{ label: 'Mixer out v_mix(t)', role: 'carrier', samples: simData.mixedPreLpfSamples }],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Pre-LPF Mixer v_mix(t)',
        specPlotTitle: 'Mixer (0 Hz & 2fc)',
        freqHz: mixStage.freqHz,
        specTraces: [
          { label: 'Pre-LPF |V_mix(f)|', role: 'carrier', magValues: mixStage.magV },
          { label: 'Post-LPF |M̂(f)|', role: 'recovered', magValues: lpfStage.magV },
        ],
        specMaxFreqHz: carrierHz * 2.3,
      },
      {
        id: 'dsb-lpf',
        section: 'demodulator',
        diagramTitle: 'Demod 3 · LPF',
        diagramSymbol: 'LPF → m̂(t)',
        outputWireLabel: 'm̂(t)',
        blockTitle: 'Low-Pass Filter Output m̂(t) = m(t) cos(2πΔft + Δφ)',
        ioSummary: 'Input: v_mix(t) → Baseband LPF (rejects 2fc) → Output: m̂(t)',
        explanation:
          'The low-pass filter strips the 2fc component, leaving the synchronous baseband output scaled by cos(Δφ). Any Δf frequency offset turns cos(2πΔft) into a slow beating envelope!',
        liveEffectNote:
          Math.abs(phaseErrorDeg - 90) <= 5
            ? 'QUADRATURE NULL (Δφ ≈ 90°): cos(90°) = 0 vanishes the recovered signal!'
            : Math.abs(freqOffsetHz) > 0
            ? `BEATING FADING: Δf = ${freqOffsetHz} Hz flips output polarity ${simData.signFlipsPerSec} times/sec!`
            : `Output amplitude = cos(${phaseErrorDeg}°) = ${cosScale.toFixed(2)}× of original.`,
        statusLabel:
          Math.abs(phaseErrorDeg - 90) <= 5
            ? 'Quadrature null (90°)'
            : Math.abs(freqOffsetHz) > 0
            ? `${simData.signFlipsPerSec} flips/sec`
            : `Scale ${cosScale.toFixed(2)}×`,
        statusTone:
          Math.abs(phaseErrorDeg - 90) <= 5 || Math.abs(freqOffsetHz) > 0 ? 'warning' : 'nominal',
        formulaTex: '\\hat{m}(t) = \\text{LPF}\\{v_{\\text{mix}}(t)\\} = \\pm m(t)\\cos(2\\pi\\Delta f\\,t + \\Delta\\phi)',
        timeAxisSec: lpfStage.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.recoveredSamples },
          { label: 'Original m(t)', role: 'theory', samples: simData.messageSamples, dashed: true },
        ],
        envelopeUpper: simData.beatingEnvelopeUpper,
        envelopeLower: simData.beatingEnvelopeLower,
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Recovered m̂(t) vs Original',
        specPlotTitle: 'LPF Output |M̂(f)| (2fc gone)',
        freqHz: lpfStage.freqHz,
        specTraces: [
          { label: '|M̂(f)|', role: 'recovered', magValues: lpfStage.magV },
          { label: '|M(f)| orig', role: 'message', magValues: msgStage.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, simData.transmissionBwHz * 2),
        extraVisual: (
          <OriginalVsRecoveredPlot
            title="Coherent"
            timeAxisSec={modStage.timeAxisSec}
            originalSamples={simData.messageSamples}
            recoveredSamples={simData.recoveredSamples}
            height={195}
          />
        ),
      },
    );

    return list;
  }, [
    modulatorType,
    simData,
    intermediateSpecs,
    msgStage,
    modStage,
    chStage,
    mixStage,
    lpfStage,
    carrierHz,
    carrierAmpV,
    balanceImbalancePct,
    attenuationDb,
    noiseRmsV,
    phaseErrorDeg,
    freqOffsetHz,
    squaringPhaseInvert,
    cosScale,
    rfSliceCount,
    fullSliceCount,
    recoveryMode,
    lockAnimating,
    lockProgress,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'bw',
      label: 'Transmission Bandwidth BT',
      measured: simData.transmissionBwHz.toFixed(0),
      formula: simData.transmissionBwHz.toFixed(0),
      unit: 'Hz',
      definition: 'BT = 2W (upper + lower sidebands)',
      matchesFormula: true,
    },
    {
      id: 'supp',
      label: 'Carrier Suppression',
      measured: simData.carrierSuppressionDb.toFixed(1),
      formula: balanceImbalancePct === 0 ? '> 45.0' : '30–50 typical',
      unit: 'dB',
      definition: 'Sideband-to-carrier leakage ratio at fc',
      matchesFormula: balanceImbalancePct === 0 ? simData.carrierSuppressionDb > 40 : true,
    },
    {
      id: 'snr',
      label: 'Coherent Output SNR',
      measured: noiseRmsV > 1e-6 ? simData.outputSnrDb.toFixed(1) : '∞',
      formula: noiseRmsV > 1e-6 ? simData.channelSnrDb.toFixed(1) : '∞',
      unit: 'dB',
      definition: 'Post-LPF SNR (gains +3 dB at Δφ=0 vs CNR in 2W)',
      matchesFormula: null,
    },
    {
      id: 'phase-scale',
      label: 'Recovered Scale |cos(Δφ)|',
      measured:
        Math.abs(freqOffsetHz) > 0.5
          ? `${simData.measuredAmpRatio.toFixed(3)} (${simData.signFlipsPerSec}/s)`
          : simData.measuredAmpRatio.toFixed(3),
      formula: simData.formulaAmpRatio.toFixed(3),
      unit: '',
      definition: `cos(${phaseErrorDeg}°); ${simData.signFlipsPerSec} sign-flips/s at Δf=${freqOffsetHz} Hz`,
      matchesFormula:
        Math.abs(freqOffsetHz) < 0.5 &&
        Math.abs(simData.measuredAmpRatio - simData.formulaAmpRatio) <= 0.08,
      toleranceNote: Math.abs(freqOffsetHz) >= 0.5 ? 'Beating under Δf ≠ 0' : undefined,
    },
  ];

  const observations = [
    modulatorType === 'balanced'
      ? `Balanced Modulator subtracts s+(t) − s−(t) to cancel the carrier; ${balanceImbalancePct}% gain imbalance leaves ${simData.carrierSuppressionDb.toFixed(1)} dB carrier suppression.`
      : modulatorType === 'ring'
      ? `Diode Ring Modulator multiplies m(t) by square switching wave p_sq(t), then BPF at fc strips 3fc/5fc harmonics (${simData.carrierSuppressionDb.toFixed(1)} dB suppression).`
      : `Product Modulator directly translates M(f) to fc ± fm with ${simData.carrierSuppressionDb.toFixed(1)} dB carrier suppression.`,
    Math.abs(phaseErrorDeg - 90) <= 5
      ? `At Δφ = ${phaseErrorDeg}° (quadrature null), cos(Δφ) → 0 and the coherent output vanishes.`
      : Math.abs(freqOffsetHz) > 0.2
      ? `LO frequency offset Δf = ${freqOffsetHz} Hz creates beating cos(2π·${freqOffsetHz}·t) with ${simData.signFlipsPerSec} sign reversals every second—a ${oscPpm} ppm crystal at ${RF_BAND_OPTIONS[rfBandIdx].label} drifts ±${oscDriftHz.toFixed(1)} Hz!`
      : `Constant LO phase error Δφ = ${phaseErrorDeg}° scales recovered output cleanly by cos(${phaseErrorDeg}°) = ${cosScale.toFixed(2)} without adding distortion.`,
    squaringPhaseInvert
      ? 'Squaring-loop 180° phase ambiguity toggled ON: dividing 2fc by 2 locks with opposite carrier sign, inverting m̂(t).'
      : 'Squaring loop regenerates a 2fc carrier line from s²(t); Costas loop drives Q-arm × I-arm phase discriminator sin(2φ) → 0.',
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
            Tunable Modulator &amp; Coherent LO
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              Tx Modulator Architecture
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'balanced', label: 'Balanced' },
                  { id: 'ring', label: 'Diode Ring' },
                  { id: 'product', label: 'Product' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModulatorType(opt.id)}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    modulatorType === opt.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Branch / diode imbalance</span>
              <span className="font-mono tabular-nums font-medium">
                {balanceImbalancePct}% ({simData.carrierSuppressionDb.toFixed(0)} dB supp.)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={20}
              step={1}
              value={balanceImbalancePct}
              onChange={(e) => setBalanceImbalancePct(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">LO phase error Δφ</span>
              <span className="font-mono tabular-nums font-medium">
                {phaseErrorDeg}° (cos = {cosScale.toFixed(2)})
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={180}
              step={5}
              value={phaseErrorDeg}
              onChange={(e) => setPhaseErrorDeg(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">LO frequency offset Δf</span>
              <span className="font-mono tabular-nums font-medium">
                {freqOffsetHz >= 0 ? '+' : ''}
                {freqOffsetHz} Hz ({simData.signFlipsPerSec} flips/s)
              </span>
            </div>
            <input
              type="range"
              min={-25}
              max={25}
              step={1}
              value={freqOffsetHz}
              onChange={(e) => setFreqOffsetHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="flex items-center justify-between gap-2 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 cursor-pointer">
            <div>
              <span className="block text-xs font-medium text-[var(--text-primary)]">
                Squaring-loop 180° ambiguity
              </span>
              <span className="block text-[11px] text-[var(--text-muted)]">
                Invert recovered LO polarity (±π lock state)
              </span>
            </div>
            <input
              type="checkbox"
              checked={squaringPhaseInvert}
              onChange={(e) => setSquaringPhaseInvert(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent-primary)]"
            />
          </label>

          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="font-medium text-[var(--text-primary)]">
                Oscillator accuracy (ppm → Hz)
              </span>
              <span className="font-mono tabular-nums font-semibold text-[var(--accent-primary)]">
                ±{oscDriftHz.toFixed(1)} Hz
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {RF_BAND_OPTIONS.map((b, i) => (
                <button
                  key={b.label}
                  type="button"
                  onClick={() => setRfBandIdx(i)}
                  className={`px-1.5 py-1 text-[10px] font-medium rounded border transition-colors ${
                    rfBandIdx === i
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                <span>Crystal tolerance</span>
                <span className="font-mono tabular-nums">{oscPpm} ppm</span>
              </div>
              <input
                type="range"
                min={1}
                max={100}
                step={1}
                value={oscPpm}
                onChange={(e) => setOscPpm(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
            <button
              type="button"
              onClick={() => setFreqOffsetHz(Math.min(25, Math.max(1, Math.round(oscDriftHz))))}
              className="w-full px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] transition-colors"
            >
              Inject scaled drift (±{Math.min(25, Math.max(1, Math.round(oscDriftHz)))} Hz) as Δf
            </button>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
              <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={2500}
              max={6500}
              step={250}
              value={carrierHz}
              onChange={(e) => setCarrierHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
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
          title={`DSB-SC Block Pipeline: ${
            modulatorType === 'balanced'
              ? 'Balanced AM± Modulator'
              : modulatorType === 'ring'
              ? 'Diode Ring Switching Modulator'
              : 'Product Modulator'
          } → Coherent Detector`}
          subtitle="Inspect every block's time waveform and spectrum from m(t) & c(t) through balanced cancellation / ring switching, Squaring/Costas recovery, 2fc mixing, and LPF output."
          blocks={blocks}
          defaultSelectedId={modulatorType === 'balanced' ? 'dsb-branches' : 'dsb-mod'}
        />

        {/* Phase Sensitivity & PLL Convergence Reference */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PolarPlot
            title="Polar Gain |cos(Δφ)|"
            anglesRad={phaseGeometry.anglesRad}
            radii={phaseGeometry.radii}
            maxRadius={1}
            unitLabel="gain"
            height={215}
          />
          <TheoryCurvePlot
            title="Gain vs LO Phase Error Δφ"
            xLabel="LO Phase Error Δφ (deg)"
            yLabel="Amplitude Scale"
            xUnit="°"
            yUnit="×"
            series={[
              {
                label: 'cos(Δφ)',
                role: 'theory',
                x: phaseGeometry.degAxis,
                y: phaseGeometry.cosCurve,
                dashed: true,
              },
            ]}
            xRange={[0, 180]}
            yRange={[-1.1, 1.1]}
            kneeAnnotation={{
              x: phaseErrorDeg,
              y: cosScale,
              label: `${cosScale.toFixed(2)}× @ ${phaseErrorDeg}°`,
            }}
            height={215}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TheoryCurvePlot
            title="PLL Lock Trajectory"
            xLabel="Locking Time (ms)"
            yLabel="Residual Error (deg)"
            xUnit="ms"
            yUnit="°"
            series={[
              ...(recoveryMode === 'both' || recoveryMode === 'costas'
                ? [{ label: 'Costas loop', role: 'recovered' as const, x: lockCurves.t, y: lockCurves.costas }]
                : []),
              ...(recoveryMode === 'both' || recoveryMode === 'squaring'
                ? [{ label: 'Squaring loop', role: 'modulated' as const, x: lockCurves.t, y: lockCurves.squaring, dashed: true }]
                : []),
            ]}
            xRange={[0, 40]}
            yRange={[-15, Math.max(60, (phaseErrorDeg || 45) + 15)]}
            kneeAnnotation={{
              x: lockCurves.t[lockCurves.t.length - 1] ?? 0,
              y: lockCurves.activeErrDeg,
              label: `${lockCurves.activeErrDeg.toFixed(1)}°`,
            }}
            height={215}
          />
          <PhasorPlot
            title="Tx Carrier vs Recovering LO"
            vectors={[
              { label: 'Tx carrier (0°)', role: 'carrier', amplitudeV: 1.0, frequencyHz: 0, phaseRad: 0 },
              {
                label: `Recovered LO (${lockCurves.activeErrDeg.toFixed(1)}°)`,
                role: 'recovered',
                amplitudeV: 0.9,
                frequencyHz: freqOffsetHz * (1 - lockProgress),
                phaseRad: (lockCurves.activeErrDeg * Math.PI) / 180,
              },
            ]}
            maxRadiusV={1.25}
            height={215}
          />
        </div>

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              LO Phase Error Attenuation Reference
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Constant φ attenuates amplitude by cos φ without adding noise
            </span>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                <th className="py-1.5 px-2 font-medium">Phase Error φ</th>
                <th className="py-1.5 px-2 font-medium">Scale cos φ</th>
                <th className="py-1.5 px-2 font-medium">Amplitude Loss</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] font-mono">
              {PHASE_ERROR_TABLE.map((r) => (
                <tr key={r.phi}>
                  <td className="py-1.5 px-2 text-[var(--text-primary)]">{r.phi}</td>
                  <td className="py-1.5 px-2 text-[var(--text-secondary)]">{r.cosPhi}</td>
                  <td className="py-1.5 px-2 text-[var(--text-muted)]">{r.loss}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="DSB-SC"
      note="Trace every block output of DSB-SC modulation (Balanced AM+ minus AM−, Diode Ring Switching, or Product) and Synchronous Coherent Detection (Carrier Recovery → Mixer 0 Hz + 2fc → LPF)."
      formulas={[
        { label: 'Balanced / Ring', tex: 's(t)=s_+(t)-s_-(t)=A_c m(t)\\cos(2\\pi f_c t)' },
        { label: 'Squaring Line', tex: 's^2(t)=\\frac{A_c^2 m^2(t)}{2}[1+\\cos(4\\pi f_c t)]' },
        { label: 'Coherent Output', tex: 'y(t)=A_c m(t)\\cos(2\\pi\\Delta f\\,t+\\phi)' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
