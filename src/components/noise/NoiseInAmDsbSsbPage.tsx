import { useEffect, useMemo, useState } from 'react';
import { Dices, Pause, Play } from 'lucide-react';
import {
  computeStageSpectrum,
  type AmSourceKind,
} from '../../engine/amplitudeModulation';
import {
  evaluateAmNoiseLab,
  type AmNoiseScheme,
  type AmPowerComparisonMode,
} from '../../engine/amNoiseLab';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BlockFlowExplorer, type BlockFlowNode } from '../am/BlockFlowExplorer';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';
import {
  OriginalVsRecoveredPlot,
  PhasorPlot,
  TimePlot,
} from '../plots';
import { AmComparisonCharts } from './am/AmComparisonCharts';

const SCHEME_OPTIONS: Array<{ id: AmNoiseScheme; label: string }> = [
  { id: 'am', label: 'AM Env' },
  { id: 'dsb', label: 'DSB-SC' },
  { id: 'ssb-usb', label: 'SSB USB' },
  { id: 'ssb-lsb', label: 'SSB LSB' },
  { id: 'vsb', label: 'VSB' },
];

export function NoiseInAmDsbSsbPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [activeScheme, setActiveScheme] = useState<AmNoiseScheme>('am');
  const [messageFreqHz, setMessageFreqHz] = useState(250);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [audioBandwidthHz, setAudioBandwidthHz] = useState(900);

  const [powerMode, setPowerMode] = useState<AmPowerComparisonMode>('equal-pt');
  const [txPowerRefW, setTxPowerRefW] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(Math.SQRT2);
  const [amModIndexMu, setAmModIndexMu] = useState(0.8);

  const [inputSnrDb, setInputSnrDb] = useState(22);
  const [awgnEnabled, setAwgnEnabled] = useState(true);
  const [noiseSeed, setNoiseSeed] = useState(404);
  const [sweepingGamma, setSweepingGamma] = useState(false);

  const [fadeDepthPct, setFadeDepthPct] = useState(0);
  const [ifBwMultiplier, setIfBwMultiplier] = useState(1.0);
  const [lpfCutoffMultiplier, setLpfCutoffMultiplier] = useState(1.15);
  const [rcTimeMs, setRcTimeMs] = useState(0.55);

  const [loPhaseErrorDeg, setLoPhaseErrorDeg] = useState(0);
  const [loFreqOffsetHz, setLoFreqOffsetHz] = useState(0);
  const [vsbVestigeFrac, setVsbVestigeFrac] = useState(0.25);
  const [vsbSymmetrySkew, setVsbSymmetrySkew] = useState(0);

  const [customAudioBuffer, setCustomAudioBuffer] = useState<Float32Array | null>(null);
  const [customSampleRate, setCustomSampleRate] = useState<number>(44100);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);

  const resetPage = () => {
    setSweepingGamma(false);
    setSourceKind('sinusoid');
    setActiveScheme('am');
    setMessageFreqHz(250);
    setMessageAmpV(1.0);
    setAudioBandwidthHz(900);
    setPowerMode('equal-pt');
    setTxPowerRefW(1.0);
    setCarrierAmpV(Math.SQRT2);
    setAmModIndexMu(0.8);
    setInputSnrDb(22);
    setAwgnEnabled(true);
    setNoiseSeed(404);
    setFadeDepthPct(0);
    setIfBwMultiplier(1.0);
    setLpfCutoffMultiplier(1.15);
    setRcTimeMs(0.55);
    setLoPhaseErrorDeg(0);
    setLoFreqOffsetHz(0);
    setVsbVestigeFrac(0.25);
    setVsbSymmetrySkew(0);
  };

  useEffect(() => {
    if (resetCounter > 0) resetPage();
  }, [resetCounter]);

  useEffect(() => {
    if (!sweepingGamma) return;
    const id = window.setInterval(() => {
      setInputSnrDb((prev) => (prev <= -2 ? 32 : prev - 2));
    }, 340);
    return () => window.clearInterval(id);
  }, [sweepingGamma]);

  const data = useMemo(
    () =>
      evaluateAmNoiseLab({
        sourceKind,
        activeScheme,
        messageFreqHz,
        messageAmpV,
        amModIndexMu,
        carrierAmpV,
        txPowerRefW,
        powerMode,
        inputSnrDb,
        awgnEnabled,
        noiseSeed,
        ifBwMultiplier,
        lpfCutoffMultiplier,
        rcTimeMs,
        loPhaseErrorDeg,
        loFreqOffsetHz,
        fadeDepthPct,
        vsbVestigeFrac,
        vsbSymmetrySkew,
        customAudioSamples: customAudioBuffer,
        customAudioSampleRateHz: customSampleRate,
        audioBandwidthHz,
      }),
    [
      sourceKind,
      activeScheme,
      messageFreqHz,
      messageAmpV,
      amModIndexMu,
      carrierAmpV,
      txPowerRefW,
      powerMode,
      inputSnrDb,
      awgnEnabled,
      noiseSeed,
      ifBwMultiplier,
      lpfCutoffMultiplier,
      rcTimeMs,
      loPhaseErrorDeg,
      loFreqOffsetHz,
      fadeDepthPct,
      vsbVestigeFrac,
      vsbSymmetrySkew,
      customAudioBuffer,
      customSampleRate,
      audioBandwidthHz,
    ],
  );

  const activeM = data.activeMetrics;
  const audioNoiseRmsV = awgnEnabled
    ? Number(
        Math.min(1.5, messageAmpV / Math.pow(10, Math.max(-8, activeM.postDetectionSnrDb) / 20)).toFixed(4),
      )
    : 0;
  const clipSeverity =
    activeScheme === 'am' && (data.isOvermodulated || data.isBelowAmThreshold || data.detectorStatus.code === 'diagonal-clipping')
      ? 0.85
      : fadeDepthPct >= 45
      ? 0.45
      : 0;

  const { playingTarget, togglePlay, stop } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb: fadeDepthPct * 0.08,
    noiseRmsV: audioNoiseRmsV,
    phaseErrorDeg: activeScheme === 'am' ? 0 : loPhaseErrorDeg,
    freqOffsetHz: activeScheme === 'dsb' ? loFreqOffsetHz : 0,
    pitchShiftHz: activeScheme === 'ssb-usb' || activeScheme === 'ssb-lsb' || activeScheme === 'vsb' ? loFreqOffsetHz : 0,
    clippingSeverity: clipSeverity,
    customAudioBuffer,
    customSampleRate,
  });

  const handleReset = () => {
    stop();
    resetPage();
  };

  const blockSpectra = useMemo(() => {
    const fs = data.chain.sampleRateHz;
    return {
      tx: computeStageSpectrum(data.chain.txSignal, fs),
      bandNoise: computeStageSpectrum(data.chain.ifBandNoise, fs),
      nc: computeStageSpectrum(data.chain.ncNoise, fs),
      rx: computeStageSpectrum(data.chain.ifFilteredRx, fs),
      preLpf: computeStageSpectrum(data.chain.detectorRectifiedOrMixed, fs),
      rec: computeStageSpectrum(data.activeRecovered, fs),
      msg: computeStageSpectrum(data.originalSamples, fs),
    };
  }, [data]);

  const rfSliceCount = Math.min(data.timeAxisSec.length, 240);
  const fullSliceCount = Math.min(data.timeAxisSec.length, 480);
  const fc = data.chain.carrierFreqHz;
  const bw = data.chain.messageBwHz;
  const noisePhasorAmp = awgnEnabled
    ? Math.min(1.65, 1.15 / Math.pow(10, Math.max(-4, activeM.preDetectionSnrDb) / 20))
    : 0;

  const blocks: BlockFlowNode[] = useMemo(() => {
    const schemeTitle = activeM.label;
    const isSsb = activeScheme === 'ssb-usb' || activeScheme === 'ssb-lsb';

    return [
      {
        id: 'am-noise-tx',
        section: 'modulator',
        diagramTitle: 'Block 1 · TX Out',
        diagramSymbol: `${schemeTitle}`,
        outputWireLabel: 's(t)',
        blockTitle: `${schemeTitle} Transmitted Waveform s(t) (${powerMode === 'equal-pt' ? `Equal PT=${txPowerRefW.toFixed(2)}W` : `Ac=${carrierAmpV.toFixed(2)}V`})`,
        ioSummary: `Baseband m(t) → ${schemeTitle} modulator → PT=${activeM.totalTxPowerW.toFixed(3)} W (Pc=${activeM.carrierPowerW.toFixed(3)} W, PSB=${activeM.sidebandPowerW.toFixed(3)} W)`,
        explanation:
          activeScheme === 'am'
            ? 'Conventional AM retains an unmodulated carrier spike Ac cos(ωct), devoting μ²/(2+μ²) of TX power to sidebands. When μ > 1, the envelope inverts across zero.'
            : activeScheme === 'dsb'
            ? 'DSB-SC suppresses the carrier completely so 100% of TX power rides in the symmetric USB + LSB sidebands of total width 2W.'
            : isSsb
            ? `SSB uses the Hilbert transform m̂(t) to cancel one sideband, packing 100% of TX power into ${activeScheme === 'ssb-usb' ? 'USB' : 'LSB'} (width W).`
            : 'VSB passes the primary sideband cleanly while shaping a gradual Nyquist vestige around fc so low-frequency components stay distortion-free.',
        liveEffectNote:
          activeScheme === 'am'
            ? data.isOvermodulated
              ? `Overmodulated (μ=${amModIndexMu.toFixed(2)} > 1): envelope pinches and flips sign before any noise hits the channel!`
              : `Carrier holds ${((activeM.carrierPowerW / Math.max(1e-6, activeM.totalTxPowerW)) * 100).toFixed(0)}% of PT → theoretical FoM = ${activeM.fomLinearTheory?.toFixed(3)}.`
            : `Zero carrier waste (${activeM.sidebandPowerW.toFixed(3)} W all in information sidebands; occupied BW ≈ ${Math.round(activeM.ifBwHz)} Hz).`,
        statusLabel: data.isOvermodulated ? `Overmodulated μ=${amModIndexMu.toFixed(2)}` : undefined,
        statusTone: data.isOvermodulated ? 'error' : 'nominal',
        formulaTex:
          activeScheme === 'am'
            ? 's_{\\text{AM}}(t)=A_c[1+\\mu m_n(t)]\\cos\\omega_c t,\\quad P_T=P_c\\!\\left(1+\\tfrac{\\mu^2}{2}\\right)'
            : activeScheme === 'dsb'
            ? 's_{\\text{DSB}}(t)=A_c m_n(t)\\cos\\omega_c t,\\quad P_T=\\tfrac{1}{2}A_c^2 P_m'
            : activeScheme === 'ssb-usb'
            ? 's_{\\text{USB}}(t)=\\tfrac{A_c}{2}[m_n(t)\\cos\\omega_c t-\\hat{m}_n(t)\\sin\\omega_c t]'
            : activeScheme === 'ssb-lsb'
            ? 's_{\\text{LSB}}(t)=\\tfrac{A_c}{2}[m_n(t)\\cos\\omega_c t+\\hat{m}_n(t)\\sin\\omega_c t]'
            : 'S_{\\text{VSB}}(f)=S_{\\text{DSB}}(f)\\cdot H_{\\text{VSB}}(f)',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'TX s(t)', role: 'modulated', samples: data.chain.txSignal },
          ...(activeScheme === 'am'
            ? [{ label: 'TX Env |Ac(1+μm)|', role: 'theory' as const, samples: data.chain.txEnvelope, dashed: true }]
            : []),
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'TX Waveform & Envelope',
        specPlotTitle: 'TX RF Spectrum |S(f)|',
        freqHz: blockSpectra.tx.freqHz,
        specTraces: [{ label: '|S(f)|', role: 'modulated', magValues: blockSpectra.tx.magV }],
        specMinFreqHz: Math.max(0, fc - bw * 3.0),
        specMaxFreqHz: fc + bw * 3.0,
        bandwidthBracketHz:
          activeScheme === 'ssb-usb'
            ? [fc, fc + bw]
            : activeScheme === 'ssb-lsb'
            ? [fc - bw, fc]
            : activeScheme === 'vsb'
            ? [fc - vsbVestigeFrac * bw, fc + bw]
            : [fc - bw, fc + bw],
      },
      {
        id: 'am-noise-ch',
        section: 'channel',
        diagramTitle: 'Block 2 · Channel',
        diagramSymbol: awgnEnabled ? `AWGN γ=${inputSnrDb}dB` : 'Noise OFF',
        outputWireLabel: 'r_ch(t)',
        blockTitle: 'Noisy Channel, Optional Slow Fading & Narrowband Noise (nc, nq)',
        ioSummary: `Two-sided N₀/2 = ${activeM.noisePsdN0WPerHz.toExponential(2)} W/Hz + ${fadeDepthPct}% fade → Bandpass noise n(t) = nc cos(ωct) − nq sin(ωct)`,
        explanation:
          'Channel noise is independent Gaussian AWGN whose two-sided PSD N₀/2 scales directly from γ. Narrowband IF noise splits evenly into in-phase nc(t) and quadrature nq(t).',
        liveEffectNote: awgnEnabled
          ? `Admitted IF noise power = ${activeM.ifNoisePowerMeasuredW.toExponential(2)} W (Theory N₀·BT = ${activeM.ifNoisePowerTheoryW.toExponential(2)} W) across BT=${Math.round(activeM.ifBwHz)} Hz.`
          : 'AWGN disabled: channel adds zero additive noise so pure detector/filter/overmodulation/LO effects can be isolated.',
        formulaTex: 'n(t)=n_I(t)\\cos\\omega_c t - n_Q(t)\\sin\\omega_c t,\\quad \\overline{n_I^2}=\\overline{n_Q^2}=N_0 B_T',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'In-phase nc(t)', role: 'noise', samples: data.chain.ncNoise },
          { label: 'Quadrature nq(t)', role: 'theory', samples: data.chain.nqNoise, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Bandpass Noise nc & nq',
        specPlotTitle: 'IF Band Noise |N(f)|',
        freqHz: blockSpectra.bandNoise.freqHz,
        specTraces: [
          { label: 'IF Noise |N(f)|', role: 'noise', magValues: blockSpectra.bandNoise.magV },
          { label: 'TX |S(f)|', role: 'theory', magValues: blockSpectra.tx.magV, dashed: true },
        ],
        specMinFreqHz: Math.max(0, fc - bw * 3.0),
        specMaxFreqHz: fc + bw * 3.0,
      },
      {
        id: 'am-noise-if',
        section: 'channel',
        diagramTitle: 'Block 3 · IF BPF',
        diagramSymbol: `Pre ${activeM.preDetectionSnrDb.toFixed(1)}dB`,
        outputWireLabel: 'r(t)',
        blockTitle: `Receiver IF Bandpass Filter (${ifBwMultiplier.toFixed(1)}× nominal BW = ${Math.round(activeM.ifBwHz)} Hz)`,
        ioSummary: `s(t)+n(t) filtered at BT → Pre-detection SNR = ${activeM.preDetectionSnrDb.toFixed(1)} dB (Theory ${activeM.preDetectionTheorySnrDb.toFixed(1)} dB)`,
        explanation:
          'Widening IF BPF admits more N₀·BT noise before detection; narrowing IF BPF below nominal (<1.0×) chops off sidebands and distorts m(t).',
        liveEffectNote:
          ifBwMultiplier < 0.95
            ? `IF filter narrowed to ${ifBwMultiplier.toFixed(1)}×: high-frequency message sidebands are trimmed inside the IF passband!`
            : activeScheme === 'am'
            ? `IF AM CNR = ${activeM.amCnrDb.toFixed(1)} dB (${data.isBelowAmThreshold ? 'below threshold knee!' : 'carrier dominates noise phasor'}).`
            : `Pre-detection SNR = ${activeM.preDetectionSnrDb.toFixed(1)} dB inside BT = ${Math.round(activeM.ifBwHz)} Hz.`,
        statusLabel: data.isBelowAmThreshold ? `Low CNR ${activeM.amCnrDb.toFixed(1)} dB` : undefined,
        statusTone: data.isBelowAmThreshold ? 'warning' : 'nominal',
        formulaTex:
          activeScheme === 'ssb-usb' || activeScheme === 'ssb-lsb'
            ? '\\text{SNR}_{\\text{pre,SSB}}=\\frac{P_R}{N_0 W}'
            : '\\text{SNR}_{\\text{pre}}=\\frac{P_R}{2 N_0 W}\\;(B_T=2W)',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Noisy IF r(t)', role: 'carrier', samples: data.chain.ifFilteredRx },
          { label: 'Noisy Env |r(t)|', role: 'noise', samples: data.chain.ifNoisyEnvelope, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'IF Out r(t) & Env',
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
        diagramTitle: activeScheme === 'am' ? 'Block 4 · Diode RC' : 'Block 4 · Coherent',
        diagramSymbol: activeScheme === 'am' ? `τ=${rcTimeMs.toFixed(2)}ms` : `φ=${loPhaseErrorDeg}° Δf=${loFreqOffsetHz}Hz`,
        outputWireLabel: 'y_det(t)',
        blockTitle:
          activeScheme === 'am'
            ? `AM Envelope Detector (4× Oversampled Rectifier + RC τ = ${rcTimeMs.toFixed(2)} ms)`
            : `Coherent Synchronous Product Detector (φ=${loPhaseErrorDeg}°, Δf=${loFreqOffsetHz} Hz)`,
        ioSummary:
          activeScheme === 'am'
            ? 'Half-wave diode + RC capacitor tracks envelope E(t) = √[(Ac(1+μm)+nc)² + nq²]'
            : `Multiplies r(t) by synced cos(2π(fc+Δf)t + φ) → baseband signal + 2fc image`,
        explanation:
          activeScheme === 'am'
            ? 'At high CNR, the envelope approximates Ac(1+μm)+nc. Below threshold, noise crosses zero so the diode rectifies Rayleigh noise and crushes signal gain. Excess RC τ causes diagonal clipping.'
            : isSsb
            ? 'For SSB, LO phase error φ projects BOTH cos(φ)·m(t) AND unwanted quadrature Hilbert distortion ±sin(φ)·m̂(t), altering non-sinusoidal shapes!'
            : 'For DSB-SC, LO phase error scales amplitude cleanly by cos(φ) (−∞ dB at 90°) without adding AWGN, while frequency drift Δf causes beats.',
        liveEffectNote: data.detectorStatus.detail,
        statusLabel: data.detectorStatus.label,
        statusTone: data.detectorStatus.tone,
        formulaTex:
          activeScheme === 'am'
            ? 'E(t)=\\sqrt{\\big(A_c[1+\\mu m]+n_I\\big)^2+n_Q^2}'
            : isSsb
            ? 'y_{\\text{SSB}}(t)=\\tfrac{A_c}{2}\\big[m\\cos\\phi \\mp \\hat{m}\\sin\\phi\\big]+n_{\\text{coh}}'
            : 'y_{\\text{DSB}}(t)=(A_c m+n_I)\\cos\\phi - n_Q\\sin\\phi',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          {
            label: activeScheme === 'am' ? 'RC Tracked Env' : 'Mixer Output',
            role: 'modulated',
            samples: data.chain.detectorRcOut,
          },
          ...(isSsb && Math.abs(loPhaseErrorDeg) > 2
            ? [{ label: 'SSB Quad Dist m̂·sinφ', role: 'noise' as const, samples: data.chain.ssbQuadErrorComponent, dashed: true }]
            : []),
        ],
        rfSliceCount,
        basebandSliceCount: activeScheme === 'am' ? fullSliceCount : rfSliceCount,
        defaultZoom: activeScheme === 'am' ? 'baseband' : 'rf',
        timePlotTitle: activeScheme === 'am' ? 'Diode + RC Envelope' : 'Mixer Out & Quad Term',
        specPlotTitle: 'Pre-LPF Spectrum',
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
        diagramSymbol: `SNR ${activeM.postDetectionSnrDb.toFixed(1)}dB`,
        outputWireLabel: 'm̂(t)',
        blockTitle: `Baseband LPF Output m̂(t) (Cutoff ${Math.round(data.chain.lpfCutoffHz)} Hz · SNR ${activeM.postDetectionSnrDb.toFixed(1)} dB)`,
        ioSummary: `Zero-phase LPF removes 2fc & high-freq noise → Aligned output m̂(t) vs m(t) & error e(t)`,
        explanation:
          'Final baseband LPF isolates [−W, W] and removes DC. Residual error e(t) combines additive noise inside [−W, W] plus any envelope/overmodulation/phase distortion.',
        liveEffectNote: `Post-det SNR = ${activeM.postDetectionSnrDb.toFixed(2)} dB (SINAD = ${activeM.outputSinadDb.toFixed(2)} dB${activeM.theoryPostSnrDb !== null ? ` vs Theory = ${activeM.theoryPostSnrDb.toFixed(2)} dB` : ''}).`,
        formulaTex:
          activeScheme === 'am'
            ? '\\text{SNR}_{\\text{post,AM}}=\\frac{\\mu^2 P_c}{2 N_0 W},\\quad F_{\\text{AM}}=\\frac{\\mu^2}{2+\\mu^2}'
            : activeScheme === 'dsb'
            ? '\\text{SNR}_{\\text{post,DSB}}=\\frac{P_R}{N_0 W}\\cos^2\\phi,\\quad F_{\\text{DSB}}=1'
            : '\\text{SNR}_{\\text{post,SSB}}=\\frac{P_R}{N_0 W}\\cos^2\\phi,\\quad F_{\\text{SSB}}=1',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: data.activeRecovered },
          { label: 'Original m(t)', role: 'message', samples: data.originalSamples, dashed: true },
          { label: 'Error e(t)', role: 'noise', samples: activeM.errorSamples },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'm̂(t) vs m(t) & Error',
        specPlotTitle: 'Baseband |M̂(f)| vs |M(f)|',
        freqHz: blockSpectra.rec.freqHz,
        specTraces: [
          { label: 'Recovered |M̂(f)|', role: 'recovered', magValues: blockSpectra.rec.magV },
          { label: 'Original |M(f)|', role: 'message', magValues: blockSpectra.msg.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.max(1100, bw * 2.4),
      },
    ];
  }, [
    activeM,
    activeScheme,
    amModIndexMu,
    awgnEnabled,
    blockSpectra,
    bw,
    carrierAmpV,
    data,
    fadeDepthPct,
    fc,
    fullSliceCount,
    ifBwMultiplier,
    inputSnrDb,
    loFreqOffsetHz,
    loPhaseErrorDeg,
    powerMode,
    rcTimeMs,
    rfSliceCount,
    txPowerRefW,
    vsbVestigeFrac,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'am-snr-post',
      label: `${activeM.label} Post-Detection SNR`,
      measured: activeM.postDetectionSnrDb.toFixed(2),
      formula: activeM.theoryPostSnrDb !== null ? activeM.theoryPostSnrDb.toFixed(2) : 'Filter-dep',
      unit: 'dB',
      definition: `Measured SINAD: ${activeM.outputSinadDb.toFixed(2)} dB · Noise P_n,out: ${activeM.outputNoisePowerW.toExponential(2)} W`,
      matchesFormula:
        activeM.theoryPostSnrDb !== null
          ? Math.abs(activeM.postDetectionSnrDb - activeM.theoryPostSnrDb) < 2.8
          : null,
      toleranceNote:
        data.detectorStatus.code !== 'linear' && data.detectorStatus.code !== 'coherent-locked'
          ? data.detectorStatus.label
          : undefined,
    },
    {
      id: 'am-pre-snr',
      label: 'Pre-Detection IF SNR & CNR',
      measured: `${activeM.preDetectionSnrDb.toFixed(2)} / ${activeM.amCnrDb.toFixed(1)}`,
      formula: activeM.preDetectionTheorySnrDb.toFixed(2),
      unit: 'dB',
      definition: `IF BW = ${Math.round(activeM.ifBwHz)} Hz (${ifBwMultiplier.toFixed(1)}×) · N₀ = ${activeM.noisePsdN0WPerHz.toExponential(1)} W/Hz`,
      matchesFormula: Math.abs(activeM.preDetectionSnrDb - activeM.preDetectionTheorySnrDb) < 2.0,
    },
    {
      id: 'am-fom',
      label: 'Figure of Merit F = SNR_post / γ',
      measured: `${activeM.fomLinearMeasured.toFixed(3)}× (${(10 * Math.log10(Math.max(1e-6, activeM.fomLinearMeasured))).toFixed(2)} dB)`,
      formula:
        activeM.fomLinearTheory !== null
          ? `${activeM.fomLinearTheory.toFixed(3)}× (${(10 * Math.log10(Math.max(1e-6, activeM.fomLinearTheory))).toFixed(2)} dB)`
          : 'No fixed formula (VSB)',
      unit: '',
      definition:
        activeScheme === 'am'
          ? `Slide 23: μ²/(2+μ²) = 1/3 (−4.77 dB) at μ=1`
          : activeScheme === 'vsb'
          ? 'Calculated directly from VSB filter integral'
          : 'Slide 25/27: Ideal coherent F = 1 (0 dB)',
      matchesFormula:
        activeM.fomLinearTheory !== null
          ? Math.abs(activeM.fomLinearMeasured - activeM.fomLinearTheory) < 0.25
          : null,
    },
    {
      id: 'am-power-dist',
      label: 'TX Power Split (Pc / PSB / PT)',
      measured: `${activeM.carrierPowerW.toFixed(2)} / ${activeM.sidebandPowerW.toFixed(2)} / ${activeM.totalTxPowerW.toFixed(2)}`,
      formula:
        activeScheme === 'am'
          ? `${(activeM.carrierPowerW).toFixed(2)} / ${(activeM.sidebandPowerW).toFixed(2)} / ${(activeM.carrierPowerW + activeM.sidebandPowerW).toFixed(2)}`
          : `0.00 / ${activeM.totalTxPowerW.toFixed(2)} / ${activeM.totalTxPowerW.toFixed(2)}`,
      unit: 'W',
      definition:
        activeScheme === 'am'
          ? `Pc = ${((activeM.carrierPowerW / Math.max(1e-6, activeM.totalTxPowerW)) * 100).toFixed(0)}% carrier, ${((activeM.sidebandPowerW / Math.max(1e-6, activeM.totalTxPowerW)) * 100).toFixed(0)}% sidebands`
          : 'Carrier suppressed: 100% of TX power carries message energy',
      matchesFormula: true,
    },
    {
      id: 'am-if-noise',
      label: 'Admitted IF Noise Power (N₀·BT)',
      measured: activeM.ifNoisePowerMeasuredW.toExponential(2),
      formula: activeM.ifNoisePowerTheoryW.toExponential(2),
      unit: 'W',
      definition: `Measured across steady window inside BT = ${Math.round(activeM.ifBwHz)} Hz`,
      matchesFormula:
        !awgnEnabled ||
        Math.abs(activeM.ifNoisePowerMeasuredW - activeM.ifNoisePowerTheoryW) /
          Math.max(1e-12, activeM.ifNoisePowerTheoryW) <
          0.35,
    },
    {
      id: 'am-det-status',
      label: 'Detector Status',
      measured: data.detectorStatus.label,
      formula: activeScheme === 'am' ? `Knee γ ≈ ${data.amThresholdKneeRefDb} dB` : 'Coherent Sync',
      unit: '',
      definition: data.detectorStatus.detail,
      matchesFormula: data.detectorStatus.tone === 'nominal',
    },
  ];

  const observations = [
    `Active comparison (${powerMode === 'equal-pt' ? 'Equal TX Power PT' : 'Same Carrier Ac'}): DSB-SC (${data.schemes.dsb.postDetectionSnrDb.toFixed(1)} dB) and SSB (${data.schemes['ssb-usb'].postDetectionSnrDb.toFixed(1)} dB) beat AM (${data.schemes.am.postDetectionSnrDb.toFixed(1)} dB) because AM devotes ${((data.schemes.am.carrierPowerW / Math.max(1e-6, data.schemes.am.totalTxPowerW)) * 100).toFixed(0)}% of PT to unmodulated carrier.`,
    activeScheme === 'am'
      ? data.isOvermodulated
        ? `Overmodulation active (μ = ${amModIndexMu.toFixed(2)} > 1): envelope folds across zero even without AWGN, capping output SINAD at ${activeM.outputSinadDb.toFixed(1)} dB.`
        : data.isBelowAmThreshold
        ? `Envelope detector crossed threshold (CNR = ${activeM.amCnrDb.toFixed(1)} dB, knee γ ≈ ${data.amThresholdKneeRefDb} dB): noise swaps phase and carrier capture suppresses desired signal.`
        : `Envelope tracking linearly above knee (γ = ${inputSnrDb} dB > ${data.amThresholdKneeRefDb} dB); widen IF BW (${ifBwMultiplier.toFixed(1)}×) or raise μ > 1 to observe noise & distortion independently.`
      : activeScheme === 'vsb'
      ? `VSB admits BT = ${Math.round(activeM.ifBwHz)} Hz (W + ${Math.round(vsbVestigeFrac * bw)} Hz vestige) with Nyquist fold sum ≈ ${data.vsbFoldSum[Math.floor(data.vsbFoldSum.length / 2)]?.toFixed(2) ?? '1.00'} around fc.`
      : `SSB occupies half the IF bandwidth of DSB-SC (${Math.round(data.schemes['ssb-usb'].ifBwHz)} Hz vs ${Math.round(data.schemes.dsb.ifBwHz)} Hz); at φ=${loPhaseErrorDeg}°, DSB loses cos²φ while SSB injects quadrature ±m̂(t)sinφ distortion.`,
  ];

  const sliceLen = Math.min(400, data.timeAxisSec.length);
  const statusBannerClass =
    data.detectorStatus.tone === 'error'
      ? 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
      : data.detectorStatus.tone === 'warning'
      ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300';

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Noise in AM, DSB-SC and SSB"
      note="Compare Conventional AM, DSB-SC, SSB (USB & LSB), and VSB through one continuous RF-to-baseband noise pipeline. Adjust equal-power vs same-carrier basis, μ (up to overmodulation), IF & LPF bandwidths, RC diode τ, LO φ/Δf, AWGN seed, and fading to inspect pre-detection SNR, post-detection SNR, output noise PSD, and envelope threshold breakdown."
      formulas={[
        {
          label: 'AM Power & FoM',
          tex: 'P_T=P_c\\!\\left(1+\\tfrac{\\mu^2}{2}\\right),\\; F_{\\text{AM}}=\\frac{\\mu^2}{2+\\mu^2}\\;(\\tfrac{1}{3}\\text{ at }\\mu=1)',
        },
        {
          label: 'Coherent DSB / SSB',
          tex: '\\text{SNR}_{\\text{pre}}=\\frac{P_R}{N_0 B_T},\\; \\text{SNR}_{\\text{post}}=\\frac{P_R}{N_0 W},\\; F_{\\text{DSB}}=F_{\\text{SSB}}=1',
        },
      ]}
      visualsAndControls={
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:pr-1">
              <SignalSourceCard
                sourceKind={sourceKind}
                onSourceKindChange={setSourceKind}
                messageFreqHz={messageFreqHz}
                onMessageFreqChange={setMessageFreqHz}
                messageAmpV={messageAmpV}
                onMessageAmpChange={setMessageAmpV}
                audioBandwidthHz={audioBandwidthHz}
                onAudioBandwidthChange={setAudioBandwidthHz}
                effectiveBandwidthHz={bw}
                playingTarget={playingTarget}
                onTogglePlay={togglePlay}
                onAudioFileLoaded={(samples, fs, name) => {
                  setCustomAudioBuffer(samples);
                  setCustomSampleRate(fs);
                  setAudioFileName(name);
                }}
                audioFileName={audioFileName}
                audioSampleRateHz={customSampleRate}
                freqMinHz={100}
                freqMaxHz={400}
              />

              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Noise &amp; Receiver Controls
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNoiseSeed((s) => (s * 73 + 19) % 9973)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                      title="Generate a new independent AWGN noise realization"
                    >
                      <Dices className="h-3 w-3" aria-hidden="true" />
                      <span>New noise</span>
                    </button>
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
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" aria-hidden="true" />
                          <span>Sweep γ</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-[var(--text-secondary)]">Modulation Scheme</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SCHEME_OPTIONS.map((s) => (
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

                <div className="space-y-1.5">
                  <span className="text-xs text-[var(--text-secondary)]">Reference Basis (SNR_ref)</span>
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

                {/* Quick Demonstrations */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setAwgnEnabled(true);
                      setInputSnrDb(26);
                      setAmModIndexMu(1.0);
                      setLoPhaseErrorDeg(0);
                      setFadeDepthPct(0);
                      setRcTimeMs(0.55);
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    Clean μ=1
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setActiveScheme('am');
                      setAwgnEnabled(true);
                      setAmModIndexMu(0.8);
                      setInputSnrDb(Math.round(data.amThresholdKneeRefDb));
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    AM Knee
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setActiveScheme('am');
                      setAwgnEnabled(true);
                      setInputSnrDb(2);
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    Threshold
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setActiveScheme('am');
                      setSourceKind('triangle');
                      setAwgnEnabled(false);
                      setAmModIndexMu(1.35);
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    Overmod 1.35
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      if (activeScheme === 'am') setActiveScheme('dsb');
                      setAwgnEnabled(true);
                      setLoPhaseErrorDeg(45);
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    LO φ=45°
                  </button>
                  <button
                    type="button"
                    onClick={() => setAwgnEnabled((v) => !v)}
                    className={`px-1.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                      awgnEnabled
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-600 text-white border-slate-600'
                    }`}
                  >
                    AWGN {awgnEnabled ? 'ON' : 'OFF'}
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

                {powerMode === 'equal-pt' ? (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--text-secondary)]">Reference TX Power PT</span>
                      <span className="font-mono tabular-nums font-medium">{txPowerRefW.toFixed(2)} W</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.1}
                      value={txPowerRefW}
                      onChange={(e) => setTxPowerRefW(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                ) : (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--text-secondary)]">Carrier Amplitude Ac</span>
                      <span className="font-mono tabular-nums font-medium">{carrierAmpV.toFixed(2)} V</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.4}
                      step={0.1}
                      value={Number(carrierAmpV.toFixed(2))}
                      onChange={(e) => setCarrierAmpV(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                )}

                {activeScheme === 'am' ? (
                  <>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[var(--text-secondary)]">
                          AM Index μ {amModIndexMu > 1 && <span className="text-red-600 font-semibold">(Overmod!)</span>}
                        </span>
                        <span className="font-mono tabular-nums font-medium">{amModIndexMu.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={1.5}
                        step={0.05}
                        value={amModIndexMu}
                        onChange={(e) => setAmModIndexMu(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[var(--text-secondary)]">Diode RC Time τ</span>
                        <span className="font-mono tabular-nums font-medium">{rcTimeMs.toFixed(2)} ms</span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={2.5}
                        step={0.05}
                        value={rcTimeMs}
                        onChange={(e) => setRcTimeMs(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[var(--text-secondary)]">Coherent LO Phase φ</span>
                        <span className="font-mono tabular-nums font-medium">{loPhaseErrorDeg}°</span>
                      </div>
                      <input
                        type="range"
                        min={-90}
                        max={90}
                        step={5}
                        value={loPhaseErrorDeg}
                        onChange={(e) => setLoPhaseErrorDeg(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[var(--text-secondary)]">LO Freq Offset Δf</span>
                        <span className="font-mono tabular-nums font-medium">{loFreqOffsetHz} Hz</span>
                      </div>
                      <input
                        type="range"
                        min={-25}
                        max={25}
                        step={1}
                        value={loFreqOffsetHz}
                        onChange={(e) => setLoFreqOffsetHz(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  </>
                )}

                {activeScheme === 'vsb' && (
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--border-hairline)]">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Vestige fv/W</span>
                        <span className="font-mono">{vsbVestigeFrac.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.15}
                        max={0.5}
                        step={0.05}
                        value={vsbVestigeFrac}
                        onChange={(e) => setVsbVestigeFrac(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Symmetry Skew</span>
                        <span className="font-mono">{vsbSymmetrySkew.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={-0.25}
                        max={0.25}
                        step={0.05}
                        value={vsbSymmetrySkew}
                        onChange={(e) => setVsbSymmetrySkew(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  </div>
                )}

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">IF BPF Width ({Math.round(activeM.ifBwHz)} Hz)</span>
                    <span className="font-mono tabular-nums font-medium">{ifBwMultiplier.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.5}
                    step={0.1}
                    value={ifBwMultiplier}
                    onChange={(e) => setIfBwMultiplier(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--text-secondary)]">LPF Cutoff</span>
                      <span className="font-mono">{lpfCutoffMultiplier.toFixed(2)}×W</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={2.4}
                      step={0.05}
                      value={lpfCutoffMultiplier}
                      onChange={(e) => setLpfCutoffMultiplier(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--text-secondary)]">Slow Fading</span>
                      <span className="font-mono">{fadeDepthPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={70}
                      step={5}
                      value={fadeDepthPct}
                      onChange={(e) => setFadeDepthPct(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>

                <div className="text-[11px] font-mono text-[var(--text-muted)] bg-[var(--bg-surface-muted)] px-2.5 py-1.5 rounded border border-[var(--border-hairline)] flex justify-between">
                  <span>Seed #{noiseSeed}</span>
                  <span>N₀ = {activeM.noisePsdN0WPerHz.toExponential(1)} W/Hz</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <div className={`text-xs font-medium px-3 py-2 rounded border ${statusBannerClass}`}>
                <span className="font-semibold">{data.detectorStatus.label}:</span> {data.detectorStatus.detail}
              </div>

              <AmComparisonCharts data={data} />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <PhasorPlot
                  title={`RF Signal + Noise Phasor`}
                  maxRadiusV={2.3}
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
                  height={240}
                  testId="am-noise-phasor"
                />

                <TimePlot
                  title={
                    activeScheme === 'am'
                      ? 'Noisy AM Envelope vs Clean Env'
                      : 'Coherent Receiver Output vs Error'
                  }
                  timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
                  traces={
                    activeScheme === 'am'
                      ? [
                          {
                            label: 'Noisy Env |r(t)|',
                            role: 'modulated',
                            samples: data.chain.ifNoisyEnvelope.slice(0, sliceLen),
                          },
                          {
                            label: 'Clean Env |s(t)|',
                            role: 'theory',
                            samples: data.chain.txEnvelope.slice(0, sliceLen),
                            dashed: true,
                          },
                        ]
                      : [
                          {
                            label: 'Error e(t)',
                            role: 'noise',
                            samples: activeM.errorSamples.slice(0, sliceLen),
                          },
                          ...(activeScheme !== 'dsb' && Math.abs(loPhaseErrorDeg) > 2
                            ? [
                                {
                                  label: 'Quad m̂·sinφ',
                                  role: 'carrier' as const,
                                  samples: data.chain.ssbQuadErrorComponent.slice(0, sliceLen),
                                  dashed: true,
                                },
                              ]
                            : []),
                        ]
                  }
                  height={240}
                  testId="am-noise-envelope-or-error"
                />
              </div>

              <OriginalVsRecoveredPlot
                title={`${activeM.label} Recovery at γ = ${inputSnrDb} dB (SINAD ${activeM.outputSinadDb.toFixed(1)} dB)`}
                timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
                originalSamples={data.originalSamples.slice(0, sliceLen)}
                recoveredSamples={data.activeRecovered.slice(0, sliceLen)}
                height={225}
                testId="am-family-orig-vs-rec"
              />
            </div>
          </div>

          <BlockFlowExplorer
            title={`Stage-by-Stage Noise Chain: ${activeM.label} (TX → Channel & Fade → IF BPF → Detector → Baseband LPF)`}
            subtitle="Inspect the actual signals, spectra, and noise power at every processing block of the active receiver."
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
