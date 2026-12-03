import { useEffect, useMemo, useState } from 'react';
import {
  computeStageSpectrum,
  evaluateSsbChain,
  type AmSourceKind,
  type SidebandChoice,
  type SsbMethod,
} from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  TheoryCurvePlot,
} from '../plots';
import { BlockFlowExplorer, type BlockFlowNode } from './BlockFlowExplorer';
import { SignalSourceCard } from './SignalSourceCard';
import { useChainAudio } from './useChainAudio';

export function SsbPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('audio-chord');
  const [messageFreqHz, setMessageFreqHz] = useState(240);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.5);
  const [carrierHz, setCarrierHz] = useState(4500);
  const [method, setMethod] = useState<SsbMethod>('hilbert');
  const [sideband, setSideband] = useState<SidebandChoice>('usb');
  const [filterOrder, setFilterOrder] = useState(4);
  const [quadPhaseErrorDeg, setQuadPhaseErrorDeg] = useState(0);
  const [iqGainMismatchPct, setIqGainMismatchPct] = useState(0);
  const [loPhaseErrorDeg, setLoPhaseErrorDeg] = useState(0);
  const [loFreqOffsetHz, setLoFreqOffsetHz] = useState(0);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.03);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const handleReset = () => {
    setSourceKind('audio-chord');
    setMessageFreqHz(240);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.5);
    setCarrierHz(4500);
    setMethod('hilbert');
    setSideband('usb');
    setFilterOrder(4);
    setQuadPhaseErrorDeg(0);
    setIqGainMismatchPct(0);
    setLoPhaseErrorDeg(0);
    setLoFreqOffsetHz(0);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.03);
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
    return evaluateSsbChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      method,
      sideband,
      filterOrder,
      loFreqOffsetHz,
      attenuationDb,
      noiseRmsV,
      quadPhaseErrorDeg,
      iqGainMismatchPct,
      loPhaseErrorDeg,
      customAudioSamples: customAudio?.samples ?? null,
    });
  }, [
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    method,
    sideband,
    filterOrder,
    loFreqOffsetHz,
    attenuationDb,
    noiseRmsV,
    quadPhaseErrorDeg,
    iqGainMismatchPct,
    loPhaseErrorDeg,
    customAudio,
  ]);

  const pitchShiftHz = sideband === 'usb' ? -loFreqOffsetHz : loFreqOffsetHz;

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    pitchShiftHz,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  // Log-log IF sharpness curve: log10(600 / fc) vs log10(fc)
  const ifSharpnessCurve = useMemo(() => {
    const logF = simData.ifSharpnessFreqHz.map((f) => Math.log10(f));
    const logRatio = simData.ifSharpnessRatio.map((r) => Math.log10(r));
    return { logF, logRatio };
  }, [simData.ifSharpnessFreqHz, simData.ifSharpnessRatio]);

  // Hilbert Ideal phase response recap: phase ±90°
  const hilbertIdealCurve = useMemo(() => {
    const fAxis = [-3, -2, -1, -0.15, 0.15, 1, 2, 3];
    const phase = [90, 90, 90, 90, -90, -90, -90, -90];
    return { fAxis, phase };
  }, []);

  // Intermediate spectra for blocks not already computed in simData.stages
  const intermediateSpecs = useMemo(() => {
    const sr = simData.sampleRateHz;
    return {
      carrierSpec: computeStageSpectrum(simData.carrierSamples, sr),
      iBranchSpec: computeStageSpectrum(simData.iBranchSamples, sr),
      qBranchSpec: computeStageSpectrum(simData.qBranchSamples, sr),
      hilbSpec: computeStageSpectrum(simData.hilbertPartnerSamples, sr),
    };
  }, [
    simData.carrierSamples,
    simData.iBranchSamples,
    simData.qBranchSamples,
    simData.hilbertPartnerSamples,
    simData.sampleRateHz,
  ]);

  const msgStage = simData.stages.find((s) => s.id === 'ssb-msg') ?? simData.stages[0];
  const modStage = simData.stages.find((s) => s.id === 'ssb-mod') ?? simData.stages[2];
  const chStage = simData.stages.find((s) => s.id === 'ssb-ch') ?? simData.stages[3];
  const mixStage = simData.stages.find((s) => s.id === 'ssb-mix') ?? simData.stages[4];
  const outStage = simData.stages.find((s) => s.id === 'ssb-out') ?? simData.stages[5];

  const stackedMaxHz = carrierHz + 1600;
  const activeFilterDb =
    method === 'hilbert'
      ? simData.unwantedSuppressionDb
      : simData.sharpnessCurveDb[Math.max(0, Math.min(7, filterOrder - 1))] ??
        simData.unwantedSuppressionDb;

  const f1Shifted = Math.max(50, 1000 + pitchShiftHz);
  const f2Shifted = Math.max(50, 3000 + pitchShiftHz);

  const rfSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.0065));
  const fullSliceCount = Math.min(msgStage.timeAxisSec.length, 1200);
  const activeSsbSamples = sideband === 'usb' ? simData.usbSamples : simData.lsbSamples;

  const blocks: BlockFlowNode[] = useMemo(() => {
    const list: BlockFlowNode[] = [
      {
        id: 'ssb-inputs',
        section: 'modulator',
        diagramTitle: 'Block 1 · Sources',
        diagramSymbol: method === 'hilbert' ? 'm, cos, sin' : 'm(t) & Ac cos',
        outputWireLabel: method === 'hilbert' ? 'm, cI, cQ' : 'm(t), c(t)',
        blockTitle:
          method === 'hilbert'
            ? 'Baseband Input m(t) & Quadrature Carriers cI(t), cQ(t)'
            : 'Baseband Input m(t) & Carrier Oscillator c(t)',
        ioSummary: `Baseband W ≈ ${simData.transmissionBwHz.toFixed(0)} Hz, Carrier fc = ${carrierHz} Hz`,
        explanation:
          method === 'hilbert'
            ? 'Phase-Shift SSB starts with message m(t) and two quadrature carriers shifted by 90°: cI(t) = Ac cos(2πfct) and cQ(t) = Ac sin(2πfct + δθ).'
            : 'Filtering SSB starts with message m(t) near 0 Hz and a single sinusoidal carrier c(t) = Ac cos(2πfct) for the first product modulator.',
        liveEffectNote: `Carrier fc = ${carrierHz} Hz, Ac = ${carrierAmpV.toFixed(2)} V; message bandwidth W ≈ ${simData.transmissionBwHz.toFixed(0)} Hz.`,
        statusLabel: 'Baseband & carrier ready',
        statusTone: 'nominal',
        formulaTex:
          method === 'hilbert'
            ? 'm(t),\\quad c_I=A_c\\cos\\omega_c t,\\; c_Q=A_c\\sin(\\omega_c t+\\delta\\theta)'
            : 'm(t),\\quad c(t)=A_c\\cos(2\\pi f_c t)',
        timeAxisSec: msgStage.timeAxisSec,
        timeTraces: [
          { label: 'Carrier cI(t)', role: 'carrier', samples: simData.carrierSamples },
          ...(method === 'hilbert'
            ? [{ label: 'Quad cQ(t)', role: 'theory' as const, samples: simData.carrierQuadSamples, dashed: true }]
            : []),
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: method === 'hilbert' ? 'Inputs: m(t), cI, cQ' : 'Inputs: m(t) & c(t)',
        specPlotTitle: 'Input Spectra: |M|, |C|',
        freqHz: msgStage.freqHz,
        specTraces: [
          { label: '|M(f)| (baseband)', role: 'message', magValues: msgStage.magV },
          { label: '|C(f)| (fc)', role: 'carrier', magValues: intermediateSpecs.carrierSpec.magV },
        ],
        specMaxFreqHz: carrierHz + 1600,
      },
    ];

    if (method === 'hilbert') {
      const iqImpaired = Math.abs(quadPhaseErrorDeg) > 1 || iqGainMismatchPct > 1;
      list.push(
        {
          id: 'ssb-hilb',
          section: 'modulator',
          diagramTitle: 'Block 2 · −90° Hilbert',
          diagramSymbol: 'H(f)=−j sgn(f)',
          outputWireLabel: 'm̂(t)',
          blockTitle: 'Hilbert Transform Phase Shifter (−90°) → m̂(t)',
          ioSummary: 'Input: m(t) → All-pass −90° Phase Network → Output: m̂(t)',
          explanation:
            'Rotates every positive frequency component of m(t) by −90° and negative frequencies by +90° while keeping |H(f)| = 1. A cosine tone turns into a sine tone with identical power.',
          liveEffectNote:
            'Compare |M̂(f)| vs |M(f)|: magnitudes are identical, only the 90° time-domain phase shifts!',
          statusLabel: 'All-pass |H(f)| = 1',
          statusTone: 'nominal',
          formulaTex: '\\hat{m}(t) = \\mathcal{H}\\{m(t)\\},\\quad H(f) = -j\\,\\text{sgn}(f)',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'Hilbert m̂(t)', role: 'carrier', samples: simData.hilbertPartnerSamples },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount: fullSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: 'Hilbert m̂(t) vs m(t)',
          specPlotTitle: 'Spectrum |M̂(f)| vs |M(f)|',
          freqHz: intermediateSpecs.hilbSpec.freqHz,
          specTraces: [
            { label: '|M̂(f)|', role: 'carrier', magValues: intermediateSpecs.hilbSpec.magV },
            { label: '|M(f)|', role: 'message', magValues: msgStage.magV, dashed: true },
          ],
          specMaxFreqHz: Math.max(1000, simData.transmissionBwHz * 2.2),
          extraVisual: (
            <TheoryCurvePlot
              title="Hilbert Phase −90° sgn(f)"
              xLabel="Normalized Frequency f / W"
              yLabel="Phase Shift (deg)"
              xUnit=""
              yUnit="°"
              series={[
                { label: 'Phase −90° sgn(f)', role: 'modulated', x: hilbertIdealCurve.fAxis, y: hilbertIdealCurve.phase },
              ]}
              xRange={[-3, 3]}
              yRange={[-120, 120]}
              kneeAnnotation={{
                x: 1.5,
                y: -90,
                label: '−90° (f > 0), |H|=1',
              }}
              height={195}
            />
          ),
        },
        {
          id: 'ssb-iq-arms',
          section: 'modulator',
          diagramTitle: 'Block 3 · I/Q Mixers',
          diagramSymbol: 'I & Q Arms',
          outputWireLabel: 'I(t), Q(t)',
          blockTitle: 'In-Phase I(t) & Quadrature Q(t) Product Arms',
          ioSummary: 'Inputs: m·cI and m̂·cQ → Two Balanced Multipliers → Outputs: I(t), Q(t)',
          explanation:
            'Each arm individually produces a full double-sideband signal (both USB and LSB!). The Q-arm carries a 90° phase flip between upper and lower sidebands so summing cancels one sideband next.',
          liveEffectNote: iqImpaired
            ? `Imbalance active (δθ = ${quadPhaseErrorDeg}°, ΔG = ${iqGainMismatchPct}%): Q-arm no longer matches I-arm amplitude/phase cleanly.`
            : 'Perfect 0° error & 0% gain mismatch: I(t) and Q(t) have equal sideband magnitudes ready for exact cancellation.',
          statusLabel: iqImpaired ? `I/Q error (δθ=${quadPhaseErrorDeg}°, ΔG=${iqGainMismatchPct}%)` : 'I/Q matched',
          statusTone: iqImpaired ? 'warning' : 'nominal',
          formulaTex: 'I(t)=\\frac{A_c}{2}m(t)\\cos\\omega_c t,\\quad Q(t)=\\frac{A_c}{2}(1+\\Delta G)\\hat{m}(t)\\sin(\\omega_c t+\\delta\\theta)',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'In-Phase I(t)', role: 'theory', samples: simData.iBranchSamples },
            { label: 'Quadrature Q(t)', role: 'carrier', samples: simData.qBranchSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'I(t) & Q(t) Arm Signals',
          specPlotTitle: 'I/Q Arm Spectra |I|, |Q|',
          freqHz: intermediateSpecs.iBranchSpec.freqHz,
          specTraces: [
            { label: '|I(f)| (both SB)', role: 'theory', magValues: intermediateSpecs.iBranchSpec.magV },
            { label: '|Q(f)| (both SB)', role: 'carrier', magValues: intermediateSpecs.qBranchSpec.magV, dashed: true },
          ],
          specMinFreqHz: Math.max(0, carrierHz - 1600),
          specMaxFreqHz: carrierHz + 1600,
        },
        {
          id: 'ssb-mod',
          section: 'modulator',
          diagramTitle: sideband === 'usb' ? 'Block 4 · Sum (−)' : 'Block 4 · Sum (+)',
          diagramSymbol: sideband === 'usb' ? 'I(t) − Q(t)' : 'I(t) + Q(t)',
          outputWireLabel: 's_SSB(t)',
          blockTitle: `Summing Node (${sideband === 'usb' ? 'I − Q → USB' : 'I + Q → LSB'}) Output s_SSB(t)`,
          ioSummary: `Inputs: I(t), Q(t) → ${sideband === 'usb' ? 'Subtractor (−)' : 'Adder (+)'} → Output: s_SSB(t)`,
          explanation:
            sideband === 'usb'
              ? 'Subtracting Q(t) from I(t) reinforces the upper sideband (fc to fc+W) and cancels the lower sideband without needing steep crystal filters.'
              : 'Adding Q(t) to I(t) reinforces the lower sideband (fc−W to fc) and cancels the upper sideband without needing steep crystal filters.',
          liveEffectNote: iqImpaired
            ? `Unwanted sideband suppression degraded to ${simData.unwantedSuppressionDb.toFixed(1)} dB—watch the leaked residual sideband peak!`
            : `Achieved ${simData.unwantedSuppressionDb.toFixed(1)} dB unwanted-sideband cancellation; BT = ${simData.transmissionBwHz.toFixed(0)} Hz.`,
          statusLabel: `Supp. ${simData.unwantedSuppressionDb.toFixed(1)} dB`,
          statusTone: iqImpaired ? 'warning' : 'nominal',
          formulaTex:
            sideband === 'usb'
              ? 's_{\\text{USB}}(t)=I(t)-Q(t)=\\frac{A_c}{2}[m(t)\\cos\\omega_c t-\\hat{m}(t)\\sin\\omega_c t]'
              : 's_{\\text{LSB}}(t)=I(t)+Q(t)=\\frac{A_c}{2}[m(t)\\cos\\omega_c t+\\hat{m}(t)\\sin\\omega_c t]',
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [
            { label: `SSB ${sideband.toUpperCase()} s(t)`, role: 'modulated', samples: activeSsbSamples },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: `SSB Output s_${sideband.toUpperCase()}(t)`,
          specPlotTitle: 'SSB Spectrum |S_SSB(f)|',
          freqHz: modStage.freqHz,
          specTraces: [{ label: `|S_${sideband.toUpperCase()}(f)|`, role: 'modulated', magValues: modStage.magV }],
          specMinFreqHz: Math.max(0, carrierHz - 1600),
          specMaxFreqHz: carrierHz + 1600,
          bandwidthBracketHz:
            sideband === 'usb'
              ? [carrierHz, carrierHz + simData.transmissionBwHz]
              : [Math.max(0, carrierHz - simData.transmissionBwHz), carrierHz],
        },
      );
    } else {
      list.push(
        {
          id: 'ssb-dsb',
          section: 'modulator',
          diagramTitle: 'Block 2 · Product',
          diagramSymbol: 'm(t) × c(t)',
          outputWireLabel: 's_DSB(t)',
          blockTitle: 'First-Stage Product Modulator Output s_DSB(t)',
          ioSummary: 'Inputs: m(t), c(t) → Multiplier (×) → Output: DSB-SC (fc ± W)',
          explanation:
            'Generates standard DSB-SC with both upper and lower sidebands around fc (usually at an intermediate frequency like 455 kHz where filter transition sharpness 600 Hz / fc is practical).',
          liveEffectNote:
            'Both sidebands are present symmetrically around fc before the sharp sideband bandpass filter carves out one side.',
          statusLabel: 'Both sidebands (2W)',
          statusTone: 'nominal',
          formulaTex: 's_{\\text{DSB}}(t) = A_c m(t)\\cos(2\\pi f_c t)',
          timeAxisSec: msgStage.timeAxisSec,
          timeTraces: [
            { label: 'DSB-SC Pre-Filter', role: 'carrier', samples: simData.dsbReferenceSamples },
            { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'rf',
          timePlotTitle: 'Pre-BPF DSB-SC s_DSB(t)',
          specPlotTitle: 'DSB-SC Spectrum |S_DSB|',
          freqHz: simData.stackedFreqHz,
          specTraces: [{ label: '|S_DSB(f)| (fc ± W)', role: 'carrier', magValues: simData.dsbMagV }],
          specMinFreqHz: Math.max(0, carrierHz - 1600),
          specMaxFreqHz: carrierHz + 1600,
          bandwidthBracketHz: [
            Math.max(0, carrierHz - simData.transmissionBwHz),
            carrierHz + simData.transmissionBwHz,
          ],
          extraVisual: (
            <TheoryCurvePlot
              title="IF Width log10(600/fc)"
              xLabel="log10(Carrier / IF Frequency fc in Hz)"
              yLabel="log10(600 / fc)"
              xUnit=""
              yUnit=""
              series={[
                {
                  label: '600 Hz transition / fc',
                  role: 'carrier',
                  x: ifSharpnessCurve.logF,
                  y: ifSharpnessCurve.logRatio,
                },
              ]}
              xRange={[4, 8]}
              yRange={[-5.5, -1]}
              kneeAnnotation={{
                x: Math.log10(4.55e5),
                y: Math.log10(600 / 4.55e5),
                label: '455 kHz IF (20× easier)',
              }}
              height={195}
            />
          ),
        },
        {
          id: 'ssb-mod',
          section: 'modulator',
          diagramTitle: `Block 3 · BPF (${sideband.toUpperCase()})`,
          diagramSymbol: `Order N=${filterOrder}`,
          outputWireLabel: 's_SSB(t)',
          blockTitle: `Sharp Sideband Bandpass Filter (Order N = ${filterOrder}) → s_SSB(t)`,
          ioSummary: `Input: s_DSB(t) → ${sideband.toUpperCase()} Butterworth BPF (N=${filterOrder}) → Output: s_SSB(t)`,
          explanation:
            'Steep bandpass filter rejects the unwanted opposite sideband at the carrier edge and passes only the selected sideband.',
          liveEffectNote: `Order N = ${filterOrder} yields ${simData.unwantedSuppressionDb.toFixed(1)} dB rejection; increase N to steepen the filter skirt and suppress residual leakage.`,
          statusLabel: `N=${filterOrder} (${simData.unwantedSuppressionDb.toFixed(1)} dB)`,
          statusTone: filterOrder <= 2 ? 'warning' : 'nominal',
          formulaTex: `s_{\\text{SSB}}(t) = \\text{BPF}_{\\text{${sideband.toUpperCase()}}}\\{s_{\\text{DSB}}(t)\\}`,
          timeAxisSec: modStage.timeAxisSec,
          timeTraces: [
            { label: `SSB ${sideband.toUpperCase()} s(t)`, role: 'modulated', samples: activeSsbSamples },
            { label: 'Pre-BPF DSB-SC', role: 'theory', samples: simData.dsbReferenceSamples, dashed: true },
          ],
          rfSliceCount,
          basebandSliceCount: fullSliceCount,
          defaultZoom: 'baseband',
          timePlotTitle: `Filtered ${sideband.toUpperCase()} s_SSB(t)`,
          specPlotTitle: 'SSB vs DSB-SC Spectrum',
          freqHz: modStage.freqHz,
          specTraces: [
            { label: `|S_${sideband.toUpperCase()}(f)|`, role: 'modulated', magValues: modStage.magV },
            { label: '|S_DSB(f)|', role: 'theory', magValues: simData.dsbMagV, dashed: true },
          ],
          specMinFreqHz: Math.max(0, carrierHz - 1600),
          specMaxFreqHz: carrierHz + 1600,
          bandwidthBracketHz:
            sideband === 'usb'
              ? [carrierHz, carrierHz + simData.transmissionBwHz]
              : [Math.max(0, carrierHz - simData.transmissionBwHz), carrierHz],
          extraVisual: (
            <TheoryCurvePlot
              title="Rejection vs Order N"
              xLabel="Sideband Filter Order N"
              yLabel="Rejection (dB)"
              xUnit=""
              yUnit="dB"
              series={[
                {
                  label: 'Butterworth rejection',
                  role: 'modulated',
                  x: simData.sharpnessCurveOrders,
                  y: simData.sharpnessCurveDb,
                  dashed: true,
                },
              ]}
              xRange={[1, 8]}
              yRange={[0, 70]}
              kneeAnnotation={{
                x: filterOrder,
                y: activeFilterDb,
                label: `Order ${filterOrder}: ${simData.unwantedSuppressionDb.toFixed(1)} dB`,
              }}
              height={195}
            />
          ),
        },
      );
    }

    // Channel & Coherent SSB Demodulator
    list.push(
      {
        id: 'ssb-ch',
        section: 'channel',
        diagramTitle: 'Channel + Rx BPF',
        diagramSymbol: `-${attenuationDb.toFixed(0)}dB + n(t)`,
        outputWireLabel: 'r(t)',
        blockTitle: 'Channel & Half-Bandwidth Rx Sideband Filter r(t)',
        ioSummary: `Input: s_SSB(t) → −${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(2)} V → Output: r(t)`,
        explanation:
          'Receiver bandpass filter admits only the single transmitted sideband of width W, halving admitted noise power compared to DSB-SC.',
        liveEffectNote:
          noiseRmsV > 1e-6
            ? `Pre-detection SSB CNR = ${simData.channelSnrDb.toFixed(1)} dB in BT = ${simData.transmissionBwHz.toFixed(0)} Hz.`
            : 'Noise-free channel.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{SSB}}(t) + n_W(t),\\quad N_{\\text{SSB}}=N_0 W',
        timeAxisSec: chStage.timeAxisSec,
        timeTraces: [{ label: 'Received SSB r(t)', role: 'noise', samples: simData.rxRfSamples }],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Received SSB r(t)',
        specPlotTitle: 'Received Spectrum |R(f)|',
        freqHz: chStage.freqHz,
        specTraces: [{ label: '|R(f)|', role: 'noise', magValues: chStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - 1600),
        specMaxFreqHz: carrierHz + 1600,
      },
      {
        id: 'ssb-mix',
        section: 'demodulator',
        diagramTitle: 'Demod 1 · Mixer',
        diagramSymbol: `r×cos(ωc+Δω+θ)`,
        outputWireLabel: 'v_mix(t)',
        blockTitle: 'Coherent Product Mixer Output v_mix(t) (Baseband & 2fc)',
        ioSummary: `Inputs: r(t), LO (θ=${loPhaseErrorDeg}°, Δf=${loFreqOffsetHz} Hz) → Mixer (×) → Output: v_mix(t)`,
        explanation:
          'Multiplies received SSB by locally regenerated 4cos(2π(fc+Δf)t + θ), down-converting the single sideband to baseband (with phase rotation θ and frequency shift ±Δf) plus a 2fc sum term.',
        liveEffectNote: `Pre-LPF spectrum contains BOTH the baseband term around 0 Hz AND the unwanted 2fc term near ${carrierHz * 2} Hz.`,
        statusLabel:
          Math.abs(loFreqOffsetHz) > 5
            ? `LO offset Δf=${loFreqOffsetHz} Hz`
            : `LO θ=${loPhaseErrorDeg}°`,
        statusTone: Math.abs(loFreqOffsetHz) > 5 || Math.abs(loPhaseErrorDeg) > 15 ? 'warning' : 'nominal',
        formulaTex:
          'x(t)\\cos(\\omega_c t+\\theta)=\\frac{A_c}{2}[m(t)\\cos\\theta\\pm\\hat{m}(t)\\sin\\theta]+(2f_c\\text{ terms})',
        timeAxisSec: mixStage.timeAxisSec,
        timeTraces: [
          { label: 'Mixer out v_mix(t)', role: 'carrier', samples: simData.mixedPreLpfSamples },
          { label: 'Local LO', role: 'theory', samples: simData.loSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Pre-LPF Mixer v_mix(t)',
        specPlotTitle: 'Mixer (0 Hz & 2fc)',
        freqHz: mixStage.freqHz,
        specTraces: [
          { label: 'Pre-LPF |V_mix(f)|', role: 'carrier', magValues: mixStage.magV },
          { label: 'Post-LPF |M̂(f)|', role: 'recovered', magValues: outStage.magV },
        ],
        specMaxFreqHz: carrierHz * 2.3,
      },
      {
        id: 'ssb-out',
        section: 'demodulator',
        diagramTitle: 'Demod 2 · LPF',
        diagramSymbol: 'LPF → m̂(t)',
        outputWireLabel: 'm̂(t)',
        blockTitle: 'Low-Pass Filter Output m̂(t) = m(t)cosθ ± m̂(t)sinθ',
        ioSummary: 'Input: v_mix(t) → Baseband LPF (strips 2fc) → Output: m̂(t)',
        explanation:
          'Strips the 2fc image. Unlike DSB-SC, θ = 90° does NOT null SSB—it converts m(t) cleanly into ±m̂(t) (phase distortion, still intelligible for speech!). A nonzero Δf shifts every harmonic additively.',
        liveEffectNote:
          Math.abs(loFreqOffsetHz) > 5
            ? `Additive shift ${pitchShiftHz >= 0 ? '+' : ''}${pitchShiftHz} Hz translates all tones equally, shifting a 1:3 harmonic ratio to 1:${simData.harmonicRatioRx.toFixed(2)}!`
            : Math.abs(loPhaseErrorDeg) > 5
            ? `Constant phase error θ = ${loPhaseErrorDeg}° rotates waveform toward m̂(t) without amplitude nulling.`
            : 'Zero Δf and θ = 0° yield exact coherent recovery.',
        statusLabel:
          Math.abs(loFreqOffsetHz) > 5
            ? `Pitch ${pitchShiftHz >= 0 ? '+' : ''}${pitchShiftHz} Hz`
            : `Phase θ=${loPhaseErrorDeg}°`,
        statusTone: Math.abs(loFreqOffsetHz) > 5 || Math.abs(loPhaseErrorDeg) > 15 ? 'warning' : 'nominal',
        formulaTex: '\\hat{m}(t) = m(t)\\cos\\theta \\pm \\hat{m}(t)\\sin\\theta',
        timeAxisSec: outStage.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.recoveredSamples },
          { label: 'Original m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Recovered m̂(t) vs m(t)',
        specPlotTitle: 'LO Pitch Shift |M̂(f)|',
        freqHz: outStage.freqHz,
        specTraces: [
          { label: 'Recovered |M̂(f)|', role: 'recovered', magValues: outStage.magV },
          { label: 'Original |M(f)|', role: 'message', magValues: msgStage.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, simData.transmissionBwHz * 1.6 + Math.abs(loFreqOffsetHz)),
        extraVisual: (
          <OriginalVsRecoveredPlot
            title="SSB"
            timeAxisSec={msgStage.timeAxisSec.slice(0, fullSliceCount)}
            originalSamples={simData.messageSamples.slice(0, fullSliceCount)}
            recoveredSamples={simData.recoveredSamples.slice(0, fullSliceCount)}
            height={210}
          />
        ),
      },
    );

    return list;
  }, [
    method,
    sideband,
    simData,
    intermediateSpecs,
    msgStage,
    modStage,
    chStage,
    mixStage,
    outStage,
    carrierHz,
    carrierAmpV,
    quadPhaseErrorDeg,
    iqGainMismatchPct,
    filterOrder,
    activeFilterDb,
    ifSharpnessCurve,
    hilbertIdealCurve,
    attenuationDb,
    noiseRmsV,
    loPhaseErrorDeg,
    loFreqOffsetHz,
    pitchShiftHz,
    f1Shifted,
    f2Shifted,
    rfSliceCount,
    fullSliceCount,
    activeSsbSamples,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'bw',
      label: 'Transmission Bandwidth BT',
      measured: simData.transmissionBwHz.toFixed(0),
      formula: simData.transmissionBwHz.toFixed(0),
      unit: 'Hz',
      definition: 'BT = W (half of DSB-SC 2W)',
      matchesFormula: true,
    },
    {
      id: 'power',
      label: 'Transmitted SSB Power',
      measured: simData.totalTxPowerW.toFixed(3),
      formula: simData.formulaTxPowerW.toFixed(3),
      unit: 'W',
      definition: 'Pt = (Ac²/4)·Pm (single sideband)',
      matchesFormula:
        Math.abs(simData.totalTxPowerW - simData.formulaTxPowerW) <= 0.14,
    },
    {
      id: 'harmonic',
      label: 'LO Harmonic Pitch Ratio',
      measured: `1 : ${simData.harmonicRatioRx.toFixed(2)}`,
      formula: '1 : 3.00',
      unit: '',
      definition: `Additive shift ${pitchShiftHz >= 0 ? '+' : ''}${pitchShiftHz} Hz maps 1:3 tones to ${f1Shifted}:${f2Shifted} Hz`,
      matchesFormula: Math.abs(loFreqOffsetHz) === 0,
      toleranceNote: Math.abs(loFreqOffsetHz) > 0 ? 'Additive pitch shift!' : undefined,
    },
    {
      id: 'suppression',
      label: 'Unwanted Sideband Rejection',
      measured: simData.unwantedSuppressionDb.toFixed(1),
      formula:
        method === 'hilbert'
          ? quadPhaseErrorDeg === 0 && iqGainMismatchPct === 0
            ? '> 30.0'
            : 'Impaired I/Q'
          : activeFilterDb.toFixed(1),
      unit: 'dB',
      definition:
        method === 'hilbert'
          ? `Quadrature cancellation (δθ=${quadPhaseErrorDeg}°, ΔG=${iqGainMismatchPct}%)`
          : `Butterworth order N = ${filterOrder} skirt rejection`,
      matchesFormula:
        method === 'hilbert'
          ? quadPhaseErrorDeg !== 0 || iqGainMismatchPct !== 0 || simData.unwantedSuppressionDb > 24
          : Math.abs(simData.unwantedSuppressionDb - activeFilterDb) < 12,
    },
  ];

  const observations = [
    `Keeping only ${sideband.toUpperCase()} halves RF bandwidth to BT = ${simData.transmissionBwHz.toFixed(0)} Hz${
      sourceKind === 'sinusoid' ? '—for a single tone, USB is a pure constant-envelope sinusoid at fc + fm!' : '.'
    }`,
    method === 'hilbert'
      ? Math.abs(quadPhaseErrorDeg) > 1 || iqGainMismatchPct > 1
        ? `Phase-Shift I/Q error (δθ = ${quadPhaseErrorDeg}°, gain mismatch ${iqGainMismatchPct}%) drops unwanted-sideband cancellation to ${simData.unwantedSuppressionDb.toFixed(1)} dB.`
        : `Phase-Shift (Hilbert) modulation achieves ${simData.unwantedSuppressionDb.toFixed(1)} dB cancellation using quadrature I/Q arms without steep crystal filters.`
      : `Filtering Method (N = ${filterOrder}) gives ${simData.unwantedSuppressionDb.toFixed(1)} dB rejection; filtering at 455 kHz IF needs ~20× gentler Q (1.3×10⁻³) than directly at 9 MHz RF (6.7×10⁻⁵).`,
    Math.abs(loFreqOffsetHz) > 5
      ? `LO offset Δf = ${loFreqOffsetHz >= 0 ? '+' : ''}${loFreqOffsetHz} Hz shifts tones additively (1000/3000 Hz → ${f1Shifted}/${f2Shifted} Hz, breaking the 1:3 ratio to 1:${simData.harmonicRatioRx.toFixed(2)}).`
      : Math.abs(loPhaseErrorDeg) > 5
      ? `LO phase error θ = ${loPhaseErrorDeg}° produces m(t)cosθ ± m̂(t)sinθ: waveform shape rotates toward the Hilbert transform without sideband leakage or quadrature nulling!`
      : 'At θ = 0° and Δf = 0 Hz, coherent SSB recovery reproduces m(t) with zero phase distortion and exact harmonic ratios.',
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
          freqMinHz={120}
          freqMaxHz={420}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            SSB Synthesis, I/Q Balance &amp; LO
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              Generation Architecture
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setMethod('hilbert')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  method === 'hilbert'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Gen II: Phase-Shift
              </button>
              <button
                type="button"
                onClick={() => setMethod('filter')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  method === 'filter'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Gen I: Filtering
              </button>
            </div>
          </div>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              Transmitted sideband
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setSideband('usb')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  sideband === 'usb'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Upper (USB)
              </button>
              <button
                type="button"
                onClick={() => setSideband('lsb')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  sideband === 'lsb'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Lower (LSB)
              </button>
            </div>
          </div>

          {/* Quick educational presets */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setQuadPhaseErrorDeg(0);
                setIqGainMismatchPct(0);
                setLoPhaseErrorDeg(0);
                setLoFreqOffsetHz(0);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Ideal Sync
            </button>
            <button
              type="button"
              onClick={() => {
                setMethod('hilbert');
                setQuadPhaseErrorDeg(14);
                setIqGainMismatchPct(12);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              I/Q Leak
            </button>
            <button
              type="button"
              onClick={() => {
                setLoPhaseErrorDeg(90);
                setLoFreqOffsetHz(60);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              LO Drift
            </button>
          </div>

          {method === 'hilbert' ? (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-[var(--text-primary)] flex justify-between">
                <span>90° Quadrature Balance</span>
                <span className="font-mono text-[var(--accent-primary)] tabular-nums">
                  {simData.unwantedSuppressionDb.toFixed(1)} dB supp.
                </span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>90° shifter phase error δθ</span>
                  <span className="font-mono tabular-nums">
                    {quadPhaseErrorDeg >= 0 ? '+' : ''}{quadPhaseErrorDeg}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-25}
                  max={25}
                  step={1}
                  value={quadPhaseErrorDeg}
                  onChange={(e) => setQuadPhaseErrorDeg(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>I/Q branch gain mismatch</span>
                  <span className="font-mono tabular-nums">{iqGainMismatchPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={1}
                  value={iqGainMismatchPct}
                  onChange={(e) => setIqGainMismatchPct(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          ) : (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Filter sharpness order N</span>
                <span className="font-mono tabular-nums font-medium">Order {filterOrder}</span>
              </div>
              <input
                type="range"
                min={1}
                max={8}
                step={1}
                value={filterOrder}
                onChange={(e) => setFilterOrder(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Rx LO phase error θ (rotates m → m̂)</span>
              <span className="font-mono tabular-nums font-medium">
                {loPhaseErrorDeg >= 0 ? '+' : ''}{loPhaseErrorDeg}°
              </span>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={10}
              value={loPhaseErrorDeg}
              onChange={(e) => setLoPhaseErrorDeg(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">LO frequency offset Δf</span>
              <span className="font-mono tabular-nums font-medium">
                {loFreqOffsetHz >= 0 ? '+' : ''}
                {loFreqOffsetHz} Hz
              </span>
            </div>
            <input
              type="range"
              min={-150}
              max={150}
              step={10}
              value={loFreqOffsetHz}
              onChange={(e) => setLoFreqOffsetHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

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
              <span className="text-[var(--text-secondary)]">Carrier amplitude Ac</span>
              <span className="font-mono tabular-nums font-medium">{carrierAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.8}
              max={2.5}
              step={0.1}
              value={carrierAmpV}
              onChange={(e) => setCarrierAmpV(Number(e.target.value))}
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
          title={`SSB Block Pipeline: ${
            method === 'hilbert' ? 'Gen II Phase-Shift (Hilbert I/Q)' : 'Gen I Sideband Filtering'
          } (${sideband.toUpperCase()}) → Coherent Detector`}
          subtitle="Click any block in the schematic or scroll down to inspect every block's time-domain waveform, spectrum, Hilbert phase network, I/Q cancellation, 2fc mixer output, and recovered audio."
          blocks={blocks}
          defaultSelectedId="ssb-mod"
        />

        {/* Stacked spectra aligned on one frequency axis */}
        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Spectra Stacked on One Frequency Axis (0 to {stackedMaxHz} Hz)
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Baseband W vs DSB-SC 2W vs USB and LSB (W)
            </span>
          </div>
          <SpectrumPlot
            title="1. Message |M(f)|"
            freqHz={simData.stackedFreqHz}
            traces={[{ label: 'Message', role: 'message', magValues: simData.msgMagV }]}
            minFreqHz={0}
            maxFreqHz={stackedMaxHz}
            bandwidthBracketHz={[0, simData.transmissionBwHz]}
            height={130}
          />
          <SpectrumPlot
            title="2. DSB-SC (fc ± W)"
            freqHz={simData.stackedFreqHz}
            traces={[{ label: 'DSB-SC', role: 'carrier', magValues: simData.dsbMagV }]}
            minFreqHz={0}
            maxFreqHz={stackedMaxHz}
            bandwidthBracketHz={[
              Math.max(0, carrierHz - simData.transmissionBwHz),
              carrierHz + simData.transmissionBwHz,
            ]}
            height={130}
          />
          <SpectrumPlot
            title="3. SSB USB (fc to fc+W)"
            freqHz={simData.stackedFreqHz}
            traces={[{ label: 'SSB USB', role: 'modulated', magValues: simData.usbMagV }]}
            minFreqHz={0}
            maxFreqHz={stackedMaxHz}
            bandwidthBracketHz={[carrierHz, carrierHz + simData.transmissionBwHz]}
            height={130}
          />
          <SpectrumPlot
            title="4. SSB LSB (fc−W to fc)"
            freqHz={simData.stackedFreqHz}
            traces={[{ label: 'SSB LSB', role: 'recovered', magValues: simData.lsbMagV }]}
            minFreqHz={0}
            maxFreqHz={stackedMaxHz}
            bandwidthBracketHz={[Math.max(0, carrierHz - simData.transmissionBwHz), carrierHz]}
            height={130}
          />
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="SSB"
      note="Inspect every block output of Single-Sideband modulation—Generation I (DSB-SC → Sharp BPF) and Generation II (Hilbert −90° → I/Q Product Arms → ± Summing Node)—followed by coherent detection with LO phase rotation θ and frequency offset Δf."
      formulas={[
        { label: 'Hilbert Transform', tex: 'H(f)=-j\\,\\text{sgn}(f),\\; B_T=W' },
        {
          label: 'Phase-Shift SSB',
          tex: 's_{\\text{SSB}}(t)=\\frac{A_c}{2}[m(t)\\cos\\omega_c t\\mp\\hat{m}(t)\\sin\\omega_c t]',
        },
        {
          label: 'LO Phase Error',
          tex: '\\text{LPF}\\{2s\\cos(\\omega_c t+\\theta)\\}=\\frac{A_c}{2}[m(t)\\cos\\theta\\pm\\hat{m}(t)\\sin\\theta]',
        },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
