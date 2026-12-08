import { useEffect, useMemo, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import {
  computeStageSpectrum,
  type AmSourceKind,
} from '../../engine/amplitudeModulation';
import {
  evaluateAmFamilyNoise,
  type AmFamilyScheme,
  type AmPowerComparisonMode,
} from '../../engine/noiseAndLink';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BlockFlowExplorer, type BlockFlowNode } from '../am/BlockFlowExplorer';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';
import {
  BarChartPlot,
  OriginalVsRecoveredPlot,
  PhasorPlot,
  TheoryCurvePlot,
} from '../plots';

export function NoiseInAmDsbSsbPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [activeScheme, setActiveScheme] = useState<AmFamilyScheme>('am');
  const [messageFreqHz, setMessageFreqHz] = useState(200);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [amModIndexMu, setAmModIndexMu] = useState(0.75);
  const [inputSnrDb, setInputSnrDb] = useState(20);
  const [loPhaseErrorDeg, setLoPhaseErrorDeg] = useState(0);
  const [ifBwMultiplier, setIfBwMultiplier] = useState(1.0);
  const [powerMode, setPowerMode] = useState<AmPowerComparisonMode>('equal-pt');
  const [sweepingGamma, setSweepingGamma] = useState(false);
  const [customAudioBuffer, setCustomAudioBuffer] = useState<Float32Array | null>(null);
  const [customSampleRate, setCustomSampleRate] = useState<number>(44100);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);

  const resetPage = () => {
    setSweepingGamma(false);
    setSourceKind('sinusoid');
    setActiveScheme('am');
    setMessageFreqHz(200);
    setMessageAmpV(1.0);
    setAmModIndexMu(0.75);
    setInputSnrDb(20);
    setLoPhaseErrorDeg(0);
    setIfBwMultiplier(1.0);
    setPowerMode('equal-pt');
  };

  useEffect(() => {
    if (resetCounter > 0) resetPage();
  }, [resetCounter]);

  useEffect(() => {
    if (!sweepingGamma) return;
    const id = window.setInterval(() => {
      setInputSnrDb((prev) => (prev <= -2 ? 32 : prev - 2));
    }, 320);
    return () => window.clearInterval(id);
  }, [sweepingGamma]);

  const data = useMemo(
    () =>
      evaluateAmFamilyNoise({
        sourceKind,
        activeScheme,
        messageFreqHz,
        messageAmpV,
        amModIndexMu,
        inputSnrDb,
        loPhaseErrorDeg,
        ifBwMultiplier,
        powerMode,
      }),
    [
      sourceKind,
      activeScheme,
      messageFreqHz,
      messageAmpV,
      amModIndexMu,
      inputSnrDb,
      loPhaseErrorDeg,
      ifBwMultiplier,
      powerMode,
    ],
  );

  const activeMeasuredSnrDb =
    activeScheme === 'am'
      ? data.amMeasuredSnrDb
      : activeScheme === 'dsb'
      ? data.dsbMeasuredSnrDb
      : data.ssbMeasuredSnrDb;
  const audioNoiseRmsV = Number(
    Math.min(1.5, messageAmpV / Math.pow(10, Math.max(-6, activeMeasuredSnrDb) / 20)).toFixed(4),
  );

  const { playingTarget, togglePlay, stop } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb: 0,
    noiseRmsV: audioNoiseRmsV,
    phaseErrorDeg: activeScheme === 'am' ? 0 : loPhaseErrorDeg,
    clippingSeverity: activeScheme === 'am' && data.isBelowAmThreshold ? 0.85 : 0,
    customAudioBuffer,
    customSampleRate,
  });

  const handleReset = () => {
    stop();
    resetPage();
  };

  // Lazy per-block spectra for the complete AM / DSB-SC / SSB noise chain
  const blockSpectra = useMemo(() => {
    const fs = data.chain.sampleRateHz;
    return {
      tx: computeStageSpectrum(data.chain.txSignal, fs),
      bandNoise: computeStageSpectrum(data.chain.bandNoiseSignal, fs),
      nc: computeStageSpectrum(data.chain.ncNoise, fs),
      rx: computeStageSpectrum(data.chain.rxSignal, fs),
      preLpf: computeStageSpectrum(data.chain.detectorPreLpf, fs),
      rec: computeStageSpectrum(data.activeRecovered, fs),
      msg: computeStageSpectrum(data.originalSamples, fs),
    };
  }, [data]);

  const rfSliceCount = Math.min(data.timeAxisSec.length, 240);
  const fullSliceCount = Math.min(data.timeAxisSec.length, 480);
  const fc = data.chain.carrierFreqHz;
  const bw = data.chain.bwHz;

  const noisePhasorAmp = Math.min(
    1.55,
    1.1 / Math.pow(10, Math.max(-4, data.ifPreMeasuredSnrDb) / 20),
  );
  const phiRad = (loPhaseErrorDeg * Math.PI) / 180;

  const blocks: BlockFlowNode[] = useMemo(() => {
    const schemeTitle =
      activeScheme === 'am' ? 'Conventional AM' : activeScheme === 'dsb' ? 'DSB-SC' : 'SSB (USB)';
    const schemeSymbol =
      activeScheme === 'am' ? 'AM (μ)' : activeScheme === 'dsb' ? 'DSB-SC' : 'SSB';

    return [
      {
        id: 'am-noise-tx',
        section: 'modulator',
        diagramTitle: 'Block 1 · TX Out',
        diagramSymbol: `${schemeSymbol} PT=1W`,
        outputWireLabel: 's(t)',
        blockTitle: `Equal-Power Transmitted ${schemeTitle} Signal s(t) (Normalized PT = 1.0 W)`,
        ioSummary: `Baseband m(t) → Normalized to PT = 1 W so γ = PT/(N₀W) compares AM, DSB-SC & SSB fairly`,
        explanation:
          activeScheme === 'am'
            ? 'AM retains a strong unmodulated carrier spike Ac cos(ωct), leaving only μ²/(2+μ²) of power in information sidebands.'
            : activeScheme === 'dsb'
            ? 'DSB-SC places 100% of PT into upper & lower sidebands with zero wasted carrier.'
            : 'SSB packs 100% of PT into one single sideband of width W instead of 2W.',
        liveEffectNote:
          activeScheme === 'am'
            ? `Carrier consumes ${((1 / (1 + 0.5 * amModIndexMu * amModIndexMu)) * 100).toFixed(
                0,
              )}% of PT at μ = ${amModIndexMu.toFixed(2)}, capping linear FoM at ${data.amFoM.toFixed(3)}.`
            : '100% of TX power carries message energy → Figure of Merit = 1.000 (0 dB penalty).',
        formulaTex:
          activeScheme === 'am'
            ? 's_{\\text{AM}}(t)=A_c[1+\\mu m_n(t)]\\cos\\omega_c t,\\quad \\text{FoM}=\\frac{\\mu^2}{2+\\mu^2}'
            : activeScheme === 'dsb'
            ? 's_{\\text{DSB}}(t)=A_c\\,m_n(t)\\cos\\omega_c t,\\quad \\text{FoM}=1'
            : 's_{\\text{SSB}}(t)=\\tfrac{A_c}{2}[m_n(t)\\cos\\omega_c t - \\hat{m}_n(t)\\sin\\omega_c t]',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [{ label: `TX s(t)`, role: 'modulated', samples: data.chain.txSignal }],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'TX Waveform s(t)',
        specPlotTitle: 'TX Spectrum |S(f)|',
        freqHz: blockSpectra.tx.freqHz,
        specTraces: [{ label: '|S(f)|', role: 'modulated', magValues: blockSpectra.tx.magV }],
        specMinFreqHz: Math.max(0, fc - bw * 2.8),
        specMaxFreqHz: fc + bw * 2.8,
        bandwidthBracketHz:
          activeScheme === 'ssb' ? [fc, fc + bw] : [fc - bw, fc + bw],
      },
      {
        id: 'am-noise-band',
        section: 'channel',
        diagramTitle: 'Block 2 · RF Noise',
        diagramSymbol: `BT=${Math.round(data.chain.ifBwHz)} Hz`,
        outputWireLabel: 'n(t)',
        blockTitle: 'Narrowband Channel Noise n(t) = nc(t)cos(ωct) − nq(t)sin(ωct)',
        ioSummary: `AWGN (N₀/2) passed through ${ifBwMultiplier.toFixed(1)}× IF BPF (BT = ${Math.round(
          data.chain.ifBwHz,
        )} Hz) → Quadrature components nc, nq`,
        explanation:
          'Noise inside the receiver IF passband decomposes into in-phase nc(t) (parallel to carrier) and quadrature nq(t) (90° apart). Both carry equal variance N₀BT.',
        liveEffectNote: `Widening IF BPF to ${ifBwMultiplier.toFixed(
          1,
        )}× raises admitted RF noise by ${(10 * Math.log10(ifBwMultiplier)).toFixed(1)} dB without affecting post-LPF coherent DSB/SSB!`,
        formulaTex: 'n(t) = n_c(t)\\cos\\omega_c t - n_q(t)\\sin\\omega_c t,\\quad \\overline{n_c^2}=\\overline{n_q^2}=N_0 B_T',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'In-phase nc(t)', role: 'noise', samples: data.chain.ncNoise },
          { label: 'Quadrature nq(t)', role: 'theory', samples: data.chain.nqNoise, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Baseband nc(t) & nq(t)',
        specPlotTitle: 'IF Band Noise |N(f)|',
        freqHz: blockSpectra.bandNoise.freqHz,
        specTraces: [
          { label: 'RF Band Noise |N(f)|', role: 'noise', magValues: blockSpectra.bandNoise.magV },
          { label: 'TX |S(f)|', role: 'theory', magValues: blockSpectra.tx.magV, dashed: true },
        ],
        specMinFreqHz: Math.max(0, fc - bw * 3.0),
        specMaxFreqHz: fc + bw * 3.0,
      },
      {
        id: 'am-noise-if',
        section: 'channel',
        diagramTitle: 'Block 3 · IF BPF',
        diagramSymbol: `CNR ${data.ifPreMeasuredSnrDb.toFixed(1)} dB`,
        outputWireLabel: 'r(t)',
        blockTitle: 'Receiver IF Bandpass Filter Output r(t) = s(t) + n(t) (SNR_pre at BT)',
        ioSummary: `s(t) + n(t) inside BT → Pre-detection SNR_pre = ${data.ifPreMeasuredSnrDb.toFixed(
          1,
        )} dB (Theory: ${data.ifPreTheorySnrDb.toFixed(1)} dB)`,
        explanation:
          'At the RF/IF BPF output (BT), signal and noise combine. Unlike DSB-SC (BT = 2W), SSB admits half the bandwidth (BT = W) with zero noise folding across fc.',
        liveEffectNote:
          activeScheme === 'am' && data.isBelowAmThreshold
            ? `Pre-detection AM CNR = ${data.amCnrDb.toFixed(1)} dB is below threshold: carrier no longer dominates noise phasor!`
            : activeScheme === 'ssb'
            ? `No folding penalty: SSB admits W (${Math.round(bw)} Hz) instead of 2W, keeping SNR_pre = ${data.ifPreMeasuredSnrDb.toFixed(1)} dB.`
            : `Pre-detection SNR_pre = ${data.ifPreMeasuredSnrDb.toFixed(1)} dB inside BT = ${Math.round(data.chain.ifBwHz)} Hz.`,
        statusLabel:
          activeScheme === 'am' && data.isBelowAmThreshold
            ? `Low CNR (${data.amCnrDb.toFixed(1)} dB)`
            : `SNR_pre ${data.ifPreMeasuredSnrDb.toFixed(1)} dB`,
        statusTone: activeScheme === 'am' && data.isBelowAmThreshold ? 'warning' : 'nominal',
        formulaTex:
          activeScheme === 'am'
            ? '\\text{SNR}_{\\text{pre,AM}} = \\frac{A_c^2(1+k_a^2 P_m)}{2 N_0 B_T}'
            : activeScheme === 'dsb'
            ? '\\text{SNR}_{\\text{pre,DSB}} = \\frac{A_c^2 P_m}{2 N_0 B_T}'
            : '\\text{SNR}_{\\text{pre,SSB}} = \\frac{A_c^2 P_m}{4 N_0 B_T}',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Noisy IF r(t)', role: 'carrier', samples: data.chain.rxSignal },
          { label: 'Clean TX s(t)', role: 'theory', samples: data.chain.txSignal, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'IF Filter Output r(t)',
        specPlotTitle: 'IF Spectrum |R(f)|',
        freqHz: blockSpectra.rx.freqHz,
        specTraces: [
          { label: '|R(f)| = |S+N|', role: 'carrier', magValues: blockSpectra.rx.magV },
          { label: 'Clean |S(f)|', role: 'theory', magValues: blockSpectra.tx.magV, dashed: true },
        ],
        specMinFreqHz: Math.max(0, fc - bw * 3.0),
        specMaxFreqHz: fc + bw * 3.0,
      },
      {
        id: 'am-noise-det',
        section: 'demodulator',
        diagramTitle: activeScheme === 'am' ? 'Block 4 · Diode' : 'Block 4 · Mixer',
        diagramSymbol: activeScheme === 'am' ? 'Rectifier |r|' : `LO φ=${loPhaseErrorDeg}°`,
        outputWireLabel: 'y_det(t)',
        blockTitle:
          activeScheme === 'am'
            ? 'AM Envelope Diode Rectifier (Non-Coherent Detection)'
            : `Coherent Product Detector (LO Phase Offset φ = ${loPhaseErrorDeg}°)`,
        ioSummary:
          activeScheme === 'am'
            ? 'Half-wave rectifies r(t) → Extracts √[(Ac(1+μm)+nc)² + nq²]'
            : `Multiplies r(t)·2cos(ωct + ${loPhaseErrorDeg}°) → Baseband + 2fc (${fc * 2} Hz)`,
        explanation:
          activeScheme === 'am'
            ? 'Above threshold, Ac dominates nc and the envelope stays linear. Below threshold, noise crosses zero and the diode rectifies pure noise envelope √(nc²+nq²)!'
            : 'Multiplying by cos(ωct + φ) attenuates desired message amplitude by cos(φ), while uncorrelated noise nc, nq passes at full variance!',
        liveEffectNote:
          activeScheme === 'am'
            ? `LO phase offset has zero effect on non-coherent AM envelope (unlike coherent DSB/SSB).`
            : Math.abs(loPhaseErrorDeg) > 5
            ? `φ = ${loPhaseErrorDeg}° cuts recovered signal by cos(${loPhaseErrorDeg}°)=${Math.cos(
                phiRad,
              ).toFixed(2)}, costing ${Math.abs(data.phaseErrorLossDb).toFixed(1)} dB SNR!`
            : 'Zero LO phase offset (φ = 0°): product detector passes m(t) without cos²φ loss while rejecting nq(t).',
        statusLabel:
          activeScheme !== 'am' && Math.abs(loPhaseErrorDeg) > 10
            ? `φ loss ${data.phaseErrorLossDb.toFixed(1)} dB`
            : activeScheme === 'am' && data.isBelowAmThreshold
            ? 'Diode captures noise!'
            : 'Detector nominal',
        statusTone:
          (activeScheme !== 'am' && Math.abs(loPhaseErrorDeg) > 10) ||
          (activeScheme === 'am' && data.isBelowAmThreshold)
            ? 'warning'
            : 'nominal',
        formulaTex:
          activeScheme === 'am'
            ? 'E(t) = \\sqrt{\\big(A_c[1+\\mu m_n]+n_c\\big)^2 + n_q^2} \\approx A_c[1+\\mu m_n]+n_c\\;(\\text{high CNR})'
            : 'y(t) = \\big(A_c m_n + n_c\\big)\\cos\\phi - n_q\\sin\\phi + [2f_c\\text{ terms}]',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          {
            label: activeScheme === 'am' ? 'Rectified Diode' : 'Mixer Out (BB + 2fc)',
            role: 'modulated',
            samples: data.chain.detectorPreLpf,
          },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: activeScheme === 'am' ? 'Rectified Signal' : 'Product Mixer Out',
        specPlotTitle: 'Pre-LPF (0 Hz & 2fc)',
        freqHz: blockSpectra.preLpf.freqHz,
        specTraces: [
          { label: 'Pre-LPF', role: 'modulated', magValues: blockSpectra.preLpf.magV },
          { label: 'Post-LPF', role: 'recovered', magValues: blockSpectra.rec.magV },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.min(data.chain.sampleRateHz * 0.48, fc * 2 + bw * 2.2),
      },
      {
        id: 'am-noise-out',
        section: 'demodulator',
        diagramTitle: 'Block 5 · LPF Out',
        diagramSymbol: `SNR ${activeMeasuredSnrDb.toFixed(1)} dB`,
        outputWireLabel: 'm̂(t)',
        blockTitle: `Baseband LPF + DC Block Output m̂(t) (Measured SNR = ${activeMeasuredSnrDb.toFixed(
          1,
        )} dB)`,
        ioSummary: `Strips 2fc & excess noise above W=${Math.round(bw)} Hz → Final recovered m̂(t)`,
        explanation:
          'Final low-pass filter cuts out-of-band noise above W. For coherent DSB/SSB with φ=0°, output SNR equals γ exactly regardless of IF width; for AM, carrier power penalty lowers SNR by FoM and threshold destroys weak signals.',
        liveEffectNote: `Measured SNR = ${activeMeasuredSnrDb.toFixed(2)} dB vs Formula = ${(
          activeScheme === 'am'
            ? data.amTheorySnrDb
            : activeScheme === 'dsb'
            ? data.dsbTheorySnrDb
            : data.ssbTheorySnrDb
        ).toFixed(2)} dB.`,
        formulaTex:
          activeScheme === 'am'
            ? '\\text{SNR}_{\\text{post,AM}} = \\frac{A_c^2 k_a^2 P_m}{2 N_0 W},\\quad F = \\frac{k_a^2 P_m}{1 + k_a^2 P_m}'
            : activeScheme === 'dsb'
            ? '\\text{SNR}_{\\text{post,DSB}} = \\frac{A_c^2 P_m}{2 N_0 W}\\cos^2\\phi,\\quad F = 1'
            : '\\text{SNR}_{\\text{post,SSB}} = \\frac{A_c^2 P_m}{4 N_0 W}\\cos^2\\phi,\\quad F = 1',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: data.activeRecovered },
          { label: 'Original m(t)', role: 'message', samples: data.originalSamples, dashed: true },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Final Output m̂(t)',
        specPlotTitle: 'Output |M̂(f)| vs Noise',
        freqHz: blockSpectra.rec.freqHz,
        specTraces: [
          { label: 'Recovered |M̂(f)|', role: 'recovered', magValues: blockSpectra.rec.magV },
          { label: 'Original |M(f)|', role: 'message', magValues: blockSpectra.msg.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.max(1100, bw * 2.2),
      },
    ];
  }, [
    activeScheme,
    amModIndexMu,
    data,
    blockSpectra,
    rfSliceCount,
    fullSliceCount,
    fc,
    bw,
    ifBwMultiplier,
    inputSnrDb,
    loPhaseErrorDeg,
    phiRad,
    activeMeasuredSnrDb,
  ]);

  const barComparison = [
    {
      label: 'AM Env',
      value: Number(Math.max(-10, data.amMeasuredSnrDb).toFixed(1)),
      theoryValue: Number(data.amTheorySnrDb.toFixed(1)),
      role: 'modulated' as const,
    },
    {
      label: 'DSB-SC',
      value: Number(Math.max(-10, data.dsbMeasuredSnrDb).toFixed(1)),
      theoryValue: Number(data.dsbTheorySnrDb.toFixed(1)),
      role: 'carrier' as const,
    },
    {
      label: 'SSB',
      value: Number(Math.max(-10, data.ssbMeasuredSnrDb).toFixed(1)),
      theoryValue: Number(data.ssbTheorySnrDb.toFixed(1)),
      role: 'recovered' as const,
    },
  ];

  const readouts: ReadoutItem[] = [
    {
      id: 'am-fom',
      label: 'AM Figure of Merit F = SNR_post / SNR_ref',
      measured: `${(10 * Math.log10(data.amFoM)).toFixed(2)} dB`,
      formula: `${(10 * Math.log10((amModIndexMu * amModIndexMu) / (2 + amModIndexMu * amModIndexMu))).toFixed(2)}`,
      unit: `(${data.amFoM.toFixed(3)}×)`,
      definition: 'ka²Pm / (1 + ka²Pm); max tone F = 1/3 (−4.77 dB) at μ = 1 (DSB/SSB F = 1)',
      matchesFormula: sourceKind === 'sinusoid',
    },
    {
      id: 'if-pre-snr',
      label: 'Pre-Detection SNR_pre (at IF BPF BT)',
      measured: data.ifPreMeasuredSnrDb.toFixed(2),
      formula: data.ifPreTheorySnrDb.toFixed(2),
      unit: 'dB',
      definition: `Measured at IF BPF (${Math.round(data.chain.ifBwHz)} Hz = ${ifBwMultiplier.toFixed(1)}× nominal)`,
      matchesFormula: Math.abs(data.ifPreMeasuredSnrDb - data.ifPreTheorySnrDb) < 1.8,
    },
    {
      id: 'am-snr',
      label: 'AM Post-Detection SNR_post (at W)',
      measured: data.amMeasuredSnrDb.toFixed(2),
      formula: data.amTheorySnrDb.toFixed(2),
      unit: 'dB',
      definition: `CNR_IF = ${data.amCnrDb.toFixed(1)} dB (${data.isBelowAmThreshold ? 'BELOW knee!' : 'linear'})`,
      matchesFormula: Math.abs(data.amMeasuredSnrDb - data.amTheorySnrDb) < 2.2,
      toleranceNote: data.isBelowAmThreshold ? 'Envelope threshold breakdown' : undefined,
    },
    {
      id: 'dsb-snr',
      label: 'DSB-SC / SSB SNR_post (at W)',
      measured: `${data.dsbMeasuredSnrDb.toFixed(1)} / ${data.ssbMeasuredSnrDb.toFixed(1)}`,
      formula: `${data.dsbTheorySnrDb.toFixed(1)} / ${data.ssbTheorySnrDb.toFixed(1)}`,
      unit: 'dB',
      definition: `Coherent F = 1 (cos²φ loss = ${data.phaseErrorLossDb.toFixed(1)} dB at φ = ${loPhaseErrorDeg}°)`,
      matchesFormula: Math.abs(data.dsbMeasuredSnrDb - data.dsbTheorySnrDb) < 2.2,
    },
  ];

  const observations = [
    `At equal TX power PT, DSB-SC (${data.dsbMeasuredSnrDb.toFixed(1)} dB) and SSB (${data.ssbMeasuredSnrDb.toFixed(1)} dB) outperform Conventional AM (${data.amMeasuredSnrDb.toFixed(1)} dB), while widening IF BPF (${ifBwMultiplier.toFixed(1)}×) lowers pre-detection SNR without hurting coherent output.`,
    Math.abs(loPhaseErrorDeg) >= 5
      ? `LO phase offset φ = ${loPhaseErrorDeg}° imposes a ${Math.abs(data.phaseErrorLossDb).toFixed(1)} dB cos²φ penalty on DSB-SC/SSB (matching dashed curve), while non-coherent AM stays unaffected.`
      : `At modulation index μ = ${amModIndexMu.toFixed(2)}, AM wastes ${((1 / (1 + 0.5 * amModIndexMu * amModIndexMu)) * 100).toFixed(0)}% of PT on carrier, capping FoM at ${data.amFoM.toFixed(3)}.`,
    data.isBelowAmThreshold
      ? `Below AM threshold knee (γ ≈ ${data.amThresholdKneeRefDb} dB, CNR = ${data.amCnrDb.toFixed(1)} dB): diode tracks √(nc² + nq²) noise spikes instead of message.`
      : `Operating in linear regime above the AM knee (γ ≈ ${data.amThresholdKneeRefDb} dB); press Sweep γ to watch AM drop steeply below theory.`,
  ];

  const sliceLen = Math.min(360, data.timeAxisSec.length);

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Noise in AM, DSB-SC and SSB"
      note="Compare equal-power TX schemes stage by stage from RF bandpass noise (nc, nq) through pre-detection IF SNR and diode/synchronous detection. Tune IF bandwidth, LO phase offset φ, μ, or sweep γ to watch carrier power waste, cos²φ loss, and AM threshold breakdown."
      formulas={[
        {
          label: 'Pre & Post SNR',
          tex: '\\text{SNR}_{\\text{pre}}\\;(B_T),\\quad \\text{SNR}_{\\text{post}}\\;(W),\\quad F = \\frac{\\text{SNR}_{\\text{post}}}{\\text{SNR}_{\\text{ref}}}',
        },
        {
          label: 'AM vs DSB / SSB',
          tex: 'F_{\\text{AM}} = \\frac{k_a^2 P_m}{1 + k_a^2 P_m} = \\frac{\\mu^2}{2+\\mu^2},\\quad F_{\\text{DSB}} = F_{\\text{SSB}} = 1',
        },
      ]}
      visualsAndControls={
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-4">
              <SignalSourceCard
                sourceKind={sourceKind}
                onSourceKindChange={setSourceKind}
                messageFreqHz={messageFreqHz}
                onMessageFreqChange={setMessageFreqHz}
                messageAmpV={messageAmpV}
                onMessageAmpChange={setMessageAmpV}
                playingTarget={playingTarget}
                onTogglePlay={togglePlay}
                onAudioFileLoaded={(samples, fs, name) => {
                  setCustomAudioBuffer(samples);
                  setCustomSampleRate(fs);
                  setAudioFileName(name);
                }}
                audioFileName={audioFileName}
                freqMinHz={100}
                freqMaxHz={360}
              />

              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Noise &amp; Receiver Controls
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      if (!sweepingGamma && inputSnrDb <= 0) setInputSnrDb(32);
                      setSweepingGamma((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                      sweepingGamma
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {sweepingGamma ? (
                      <>
                        <Pause className="h-3 w-3" aria-hidden="true" />
                        <span>Stop sweep</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>Sweep γ</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[var(--text-secondary)]">Active Chain &amp; Audio Scheme</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'am', label: 'AM Env' },
                        { id: 'dsb', label: 'DSB-SC' },
                        { id: 'ssb', label: 'SSB' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setActiveScheme(s.id)}
                        className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                          activeScheme === s.id
                            ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                            : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">Reference Basis (F = SNR_post / SNR_ref)</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'equal-pt', label: 'Equal TX Power PT' },
                        { id: 'equal-ac', label: 'Same Carrier Ac' },
                      ] as const
                    ).map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPowerMode(pm.id)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                          powerMode === pm.id
                            ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--accent-primary)]'
                            : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                        }`}
                      >
                        {pm.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setInputSnrDb(26);
                    }}
                    className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    Clean (26 dB)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setInputSnrDb(Math.round(data.amThresholdKneeRefDb));
                    }}
                    className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    AM Knee
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setInputSnrDb(2);
                    }}
                    className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    Threshold
                  </button>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Input Reference SNR γ</span>
                    <span className="font-mono tabular-nums font-medium">{inputSnrDb.toFixed(1)} dB</span>
                  </div>
                  <input
                    type="range"
                    min={-2}
                    max={34}
                    step={1}
                    value={inputSnrDb}
                    onChange={(e) => {
                      setSweepingGamma(false);
                      setInputSnrDb(Number(e.target.value));
                    }}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">AM Modulation Index μ</span>
                    <span className="font-mono tabular-nums font-medium">{amModIndexMu.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={1.0}
                    step={0.05}
                    value={amModIndexMu}
                    onChange={(e) => setAmModIndexMu(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Coherent LO Phase Error φ</span>
                    <span className="font-mono tabular-nums font-medium">{loPhaseErrorDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={-75}
                    max={75}
                    step={5}
                    value={loPhaseErrorDeg}
                    onChange={(e) => setLoPhaseErrorDeg(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">IF BPF Width Multiplier</span>
                    <span className="font-mono tabular-nums font-medium">{ifBwMultiplier.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={2.5}
                    step={0.1}
                    value={ifBwMultiplier}
                    onChange={(e) => setIfBwMultiplier(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <TheoryCurvePlot
                title="Output SNR vs Input SNR γ (Simulated Solid vs Dashed Theory)"
                xLabel="Reference Input SNR γ (dB)"
                yLabel="Output SNR (dB)"
                xUnit="dB"
                yUnit="dB"
                xRange={[-2, 34]}
                yRange={[-14, 38]}
                series={[
                  {
                    label: powerMode === 'equal-pt' ? 'Theory DSB/SSB (F=1)' : 'Theory DSB (Ac)',
                    role: 'theory',
                    x: data.sweepInputSnrDb,
                    y: data.sweepTheoryRefDb,
                    dashed: true,
                  },
                  ...(powerMode === 'equal-ac'
                    ? [
                        {
                          label: 'Theory SSB (Ac/2)',
                          role: 'recovered' as const,
                          x: data.sweepInputSnrDb,
                          y: data.sweepTheoryRefDb.map((v) => v - 3.0103),
                          dashed: true,
                        },
                      ]
                    : []),
                  ...(Math.abs(loPhaseErrorDeg) > 0
                    ? [
                        {
                          label: `Theory Coherent (φ=${loPhaseErrorDeg}°)`,
                          role: 'noise' as const,
                          x: data.sweepInputSnrDb,
                          y: data.sweepCoherentTheoryDb,
                          dashed: true,
                        },
                      ]
                    : []),
                  {
                    label: `Theory AM (μ=${amModIndexMu.toFixed(2)})`,
                    role: 'noise',
                    x: data.sweepInputSnrDb,
                    y: data.sweepAmTheoryDb,
                    dashed: true,
                  },
                  {
                    label: 'DSB-SC (Sim)',
                    role: 'carrier',
                    x: data.sweepInputSnrDb,
                    y: data.sweepDsbMeasuredDb,
                  },
                  {
                    label: 'SSB (Sim)',
                    role: 'recovered',
                    x: data.sweepInputSnrDb,
                    y: data.sweepSsbMeasuredDb,
                  },
                  {
                    label: 'AM Envelope (Sim)',
                    role: 'modulated',
                    x: data.sweepInputSnrDb,
                    y: data.sweepAmMeasuredDb,
                  },
                ]}
                kneeAnnotation={{
                  x: data.amThresholdKneeRefDb,
                  y: data.amThresholdKneeRefDb + 10 * Math.log10(data.amFoM),
                  label: `AM Knee γ≈${data.amThresholdKneeRefDb} dB`,
                }}
                height={300}
                testId="am-family-snr-curves"
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <BarChartPlot
                  title={`Output SNR at γ = ${inputSnrDb} dB`}
                  xLabel="Modulation Scheme"
                  yLabel="Output SNR (dB)"
                  yUnit="dB"
                  bars={barComparison}
                  height={255}
                  testId="am-family-snr-bars"
                />

                <PhasorPlot
                  title="Signal + Noise Phasor"
                  maxRadiusV={2.2}
                  animate={true}
                  vectors={[
                    {
                      label: activeScheme === 'am' ? 'Carrier Ac' : 'Ref Carrier',
                      role: 'carrier',
                      amplitudeV: 1.15,
                      frequencyHz: 110,
                      phaseRad: 0,
                    },
                    {
                      label: 'In-phase nc',
                      role: 'noise',
                      amplitudeV: noisePhasorAmp * 0.72,
                      frequencyHz: 165,
                      phaseRad: 0.4,
                    },
                    {
                      label: 'Quad nq',
                      role: 'modulated',
                      amplitudeV: noisePhasorAmp * 0.72,
                      frequencyHz: -145,
                      phaseRad: Math.PI / 2,
                    },
                  ]}
                  height={255}
                  testId="am-noise-phasor"
                />
              </div>

              <div
                className={`text-xs font-medium px-3 py-2 rounded border ${
                  activeScheme === 'am' && data.isBelowAmThreshold
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {activeScheme === 'am'
                  ? data.isBelowAmThreshold
                    ? `Below AM Threshold (IF CNR = ${data.amCnrDb.toFixed(1)} dB): noise vector swaps phase and diode rectifies noise envelope √(nc² + nq²).`
                    : `Above AM Threshold (IF CNR = ${data.amCnrDb.toFixed(1)} dB): carrier Ac keeps phasor positive and envelope tracks linear FoM.`
                  : `Coherent ${activeScheme.toUpperCase()} @ φ = ${loPhaseErrorDeg}°: synchronous projection rejects nq cleanly and attenuates signal by cos(${loPhaseErrorDeg}°) = ${Math.cos(
                      phiRad,
                    ).toFixed(2)}.`}
              </div>

              <OriginalVsRecoveredPlot
                title={`${activeScheme.toUpperCase()} Recovery at γ = ${inputSnrDb} dB`}
                timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
                originalSamples={data.originalSamples.slice(0, sliceLen)}
                recoveredSamples={data.activeRecovered.slice(0, sliceLen)}
                height={220}
                testId="am-family-orig-vs-rec"
              />
            </div>
          </div>

          <BlockFlowExplorer
            title={`Stage-by-Stage Noise Chain: ${activeScheme.toUpperCase()} (TX → RF Noise nc/nq → IF BPF → Detector → LPF)`}
            subtitle="Inspect the signal and spectrum at every stage of the noisy AM, DSB-SC, or SSB receiver as γ, μ, φ, and IF bandwidth change."
            blocks={blocks}
            defaultSelectedId="am-noise-det"
          />
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
