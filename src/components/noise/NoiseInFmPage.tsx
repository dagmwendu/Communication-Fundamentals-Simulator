import { useEffect, useMemo, useState } from 'react';
import { Dices, Pause, Play } from 'lucide-react';
import {
  computeStageSpectrum,
  type AmSourceKind,
} from '../../engine/amplitudeModulation';
import {
  evaluateFmPmNoiseLab,
  type AngleModMode,
  type FmPmNoiseLabConfig,
  type PmDetectorKind,
} from '../../engine/fmPmNoiseLab';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BlockFlowExplorer, type BlockFlowNode } from '../am/BlockFlowExplorer';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';
import {
  IQPlot,
  OriginalVsRecoveredPlot,
  PhasorPlot,
  TimePlot,
} from '../plots';
import { FmPmComparisonPanels } from './fm/FmPmComparisonPanels';

type PresetId =
  | 'quiet'
  | 'slide30-d2'
  | 'normal'
  | 'near-knee'
  | 'below-threshold'
  | 'am-fade'
  | 'cycle-slip';

export function NoiseInFmPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [angleMode, setAngleMode] = useState<AngleModMode>('fm');
  const [messageFreqHz, setMessageFreqHz] = useState(200);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [audioBandwidthHz, setAudioBandwidthHz] = useState(1000);

  // FM controls
  const [fmPeakDevHz, setFmPeakDevHz] = useState(400); // D = 2 -> Slide 30 F_FM = 6!
  // PM controls
  const [pmSensitivityKp, setPmSensitivityKp] = useState(2.2);
  const [pmDetectorType, setPmDetectorType] = useState<PmDetectorKind>('unwrapped');
  const [pllBandwidthHz, setPllBandwidthHz] = useState(650);

  // RF, Noise & Receiver
  const [carrierAmpV, setCarrierAmpV] = useState(Math.SQRT2);
  const [gammaDb, setGammaDb] = useState(24);
  const [awgnEnabled, setAwgnEnabled] = useState(true);
  const [noiseSeed, setNoiseSeed] = useState(701);
  const [fadeDepthPct, setFadeDepthPct] = useState(0);
  const [ifBwMultiplier, setIfBwMultiplier] = useState(1.0);
  const [limiterEnabled, setLimiterEnabled] = useState(true);
  const [limiterThresholdV, setLimiterThresholdV] = useState(0.25);
  const [lpfCutoffMultiplier, setLpfCutoffMultiplier] = useState(1.1);

  const [sweepingGamma, setSweepingGamma] = useState(false);
  const [sweepingAc, setSweepingAc] = useState(false);

  const [customAudioBuffer, setCustomAudioBuffer] = useState<Float32Array | null>(null);
  const [customSampleRate, setCustomSampleRate] = useState<number>(44100);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);

  const resetPage = () => {
    setSweepingGamma(false);
    setSweepingAc(false);
    setSourceKind('sinusoid');
    setAngleMode('fm');
    setMessageFreqHz(200);
    setMessageAmpV(1.0);
    setAudioBandwidthHz(1000);
    setFmPeakDevHz(400);
    setPmSensitivityKp(2.2);
    setPmDetectorType('unwrapped');
    setPllBandwidthHz(650);
    setCarrierAmpV(Math.SQRT2);
    setGammaDb(24);
    setAwgnEnabled(true);
    setNoiseSeed(701);
    setFadeDepthPct(0);
    setIfBwMultiplier(1.0);
    setLimiterEnabled(true);
    setLimiterThresholdV(0.25);
    setLpfCutoffMultiplier(1.1);
  };

  useEffect(() => {
    if (resetCounter > 0) resetPage();
  }, [resetCounter]);

  useEffect(() => {
    if (!sweepingGamma) return;
    const id = window.setInterval(() => {
      setGammaDb((prev) => (prev <= 1 ? 34 : prev - 2));
    }, 360);
    return () => window.clearInterval(id);
  }, [sweepingGamma]);

  useEffect(() => {
    if (!sweepingAc) return;
    const id = window.setInterval(() => {
      setCarrierAmpV((prev) => (prev >= 2.35 ? 0.6 : Number((prev + 0.15).toFixed(2))));
    }, 360);
    return () => window.clearInterval(id);
  }, [sweepingAc]);

  const config: FmPmNoiseLabConfig = useMemo(
    () => ({
      sourceKind,
      angleMode,
      messageFreqHz,
      messageAmpV,
      fmPeakDevHz,
      pmSensitivityKp,
      pmDetectorType,
      pllBandwidthHz,
      carrierAmpV,
      gammaDb,
      awgnEnabled,
      noiseSeed,
      fadeDepthPct,
      ifBwMultiplier,
      limiterEnabled,
      limiterThresholdV,
      lpfCutoffMultiplier,
      customAudioSamples: customAudioBuffer,
      customAudioSampleRateHz: customSampleRate,
      audioBandwidthHz,
    }),
    [
      sourceKind,
      angleMode,
      messageFreqHz,
      messageAmpV,
      fmPeakDevHz,
      pmSensitivityKp,
      pmDetectorType,
      pllBandwidthHz,
      carrierAmpV,
      gammaDb,
      awgnEnabled,
      noiseSeed,
      fadeDepthPct,
      ifBwMultiplier,
      limiterEnabled,
      limiterThresholdV,
      lpfCutoffMultiplier,
      customAudioBuffer,
      customSampleRate,
      audioBandwidthHz,
    ],
  );

  const data = useMemo(() => evaluateFmPmNoiseLab(config), [config]);

  const applyPreset = (id: PresetId) => {
    setSweepingGamma(false);
    setSweepingAc(false);
    setAwgnEnabled(true);
    if (id === 'quiet') {
      setGammaDb(32);
      setFadeDepthPct(0);
      setLimiterEnabled(true);
      setFmPeakDevHz(800);
      setPmSensitivityKp(2.8);
    } else if (id === 'slide30-d2') {
      setAngleMode('fm');
      setSourceKind('sinusoid');
      setMessageFreqHz(200);
      setFmPeakDevHz(400);
      setGammaDb(26);
      setFadeDepthPct(0);
      setLimiterEnabled(true);
    } else if (id === 'normal') {
      setGammaDb(22);
      setFadeDepthPct(15);
      setLimiterEnabled(true);
    } else if (id === 'near-knee') {
      setGammaDb(Math.round(data.measuredThresholdKneeGammaDb));
      setFadeDepthPct(0);
      setLimiterEnabled(true);
    } else if (id === 'below-threshold') {
      setGammaDb(Math.max(2, Math.round(data.measuredThresholdKneeGammaDb) - 7));
      setFadeDepthPct(0);
      setLimiterEnabled(true);
    } else if (id === 'am-fade') {
      setGammaDb(24);
      setFadeDepthPct(55);
      setLimiterEnabled(true);
    } else if (id === 'cycle-slip') {
      setFmPeakDevHz(800);
      setGammaDb(2);
      setFadeDepthPct(20);
      setLimiterEnabled(true);
    }
  };

  // Real audio chain injection using measured clickCount & un-limited AM leakage
  const clickRatePerSec =
    data.clickCount > 0 ? Math.min(220, data.clickCount * 28) : 0;
  const amLeakNoise = !limiterEnabled ? (fadeDepthPct / 100) * 0.48 : 0;
  const audioNoiseRmsV = awgnEnabled
    ? Number(
        Math.min(
          1.5,
          messageAmpV / Math.pow(10, Math.max(-6, data.measuredOutputSnrDb) / 20) + amLeakNoise,
        ).toFixed(4),
      )
    : amLeakNoise;

  const { playingTarget, togglePlay, stop } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb: !limiterEnabled ? fadeDepthPct * 0.08 : 0,
    noiseRmsV: audioNoiseRmsV,
    fmClickRatePerSec: clickRatePerSec,
    clippingSeverity: !limiterEnabled && fadeDepthPct >= 20 ? 0.65 : 0,
    customAudioBuffer,
    customSampleRate,
  });

  const handleReset = () => {
    stop();
    resetPage();
  };

  const zeroCrossTimeSec = useMemo(() => {
    const ms = data.zeroCrossings.timeMs;
    const out = new Float32Array(ms.length);
    for (let i = 0; i < ms.length; i++) out[i] = ms[i] / 1000;
    return out;
  }, [data.zeroCrossings.timeMs]);

  const blockSpectra = useMemo(() => {
    const fs = data.chain.sampleRateHz;
    return {
      tx: computeStageSpectrum(data.chain.txSignal, fs),
      rx: computeStageSpectrum(data.chain.channelRx, fs),
      ifBpf: computeStageSpectrum(data.chain.ifBpfOut, fs),
      limiter: computeStageSpectrum(data.chain.limiterOut, fs),
      zonal: computeStageSpectrum(data.chain.postLimiterOut, fs),
      discPre: computeStageSpectrum(data.chain.discPreLpfOut, fs),
      out: computeStageSpectrum(data.chain.postLpfRecovered, fs),
      msg: computeStageSpectrum(data.originalSamples, fs),
    };
  }, [data]);

  const fc = data.chain.carrierFreqHz;
  const rfSliceCount = Math.min(data.timeAxisSec.length, 320);
  const fullSliceCount = Math.min(data.timeAxisSec.length, 900);
  const ifSpecMinHz = Math.max(0, fc - Math.max(2400, data.ifBwHz * 0.9));
  const ifSpecMaxHz = Math.min(data.chain.sampleRateHz * 0.48, fc + Math.max(2400, data.ifBwHz * 0.9));

  const noisePhasorAmp = awgnEnabled
    ? Math.min(carrierAmpV * 1.35, carrierAmpV / Math.pow(10, Math.max(-4, data.preDetectionCnrDb) / 20))
    : 0;

  const isFm = angleMode === 'fm';

  const blocks: BlockFlowNode[] = useMemo(() => {
    return [
      {
        id: 'fm-noise-tx',
        section: 'modulator',
        diagramTitle: '1 · TX Wave',
        diagramSymbol: `${angleMode.toUpperCase()} ±${carrierAmpV.toFixed(1)}V`,
        outputWireLabel: 's(t)',
        blockTitle: `Constant-Envelope ${angleMode.toUpperCase()} Transmitted Signal s(t)`,
        ioSummary: isFm
          ? `m(t) → Phase integral 2πΔf∫m dt → Δf=${Math.round(data.effectivePeakDevHz)} Hz, D=${data.devRatioD.toFixed(2)}, β_FM=${data.fmBeta.toFixed(2)}`
          : `m(t) → Instantaneous phase kp·m(t) (βp=${data.pmBetaRad.toFixed(2)} rad, Δf_PM=${Math.round(data.effectivePeakDevHz)} Hz from dm/dt)`,
        explanation:
          'Message variations shift zero-crossing timing and instantaneous phase while leaving carrier envelope strictly flat at ±Ac.',
        liveEffectNote: isFm
          ? `Instantaneous freq swings fc ± ${Math.round(data.effectivePeakDevHz)} Hz; Carson BW BT = ${Math.round(data.carsonBwHz)} Hz.`
          : `PM phase dev βp = ${data.pmBetaRad.toFixed(2)} rad stays invariant w.r.t. fm, while Δf_PM scales directly with fm!`,
        formulaTex: isFm
          ? 's_{\\text{FM}}(t)=A_c\\cos\\!\\left(2\\pi f_c t + 2\\pi k_f\\!\\int_0^t m(\\tau)\\,d\\tau\\right)'
          : 's_{\\text{PM}}(t)=A_c\\cos\\!\\big(2\\pi f_c t + k_p m(t)\\big),\\; f_i(t)=f_c+\\frac{k_p}{2\\pi}\\frac{dm}{dt}',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'TX Signal s(t)', role: 'modulated', samples: data.chain.txSignal },
          { label: 'Const Env ±Ac', role: 'theory', samples: data.chain.txEnvelope, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Constant-Envelope TX',
        specPlotTitle: 'TX Bessel Sidebands',
        freqHz: blockSpectra.tx.freqHz,
        specTraces: [{ label: '|S(f)|', role: 'modulated', magValues: blockSpectra.tx.magV }],
        specMinFreqHz: ifSpecMinHz,
        specMaxFreqHz: ifSpecMaxHz,
        bandwidthBracketHz: [fc - data.carsonBwHz / 2, fc + data.carsonBwHz / 2],
        extraVisual: (
          <TimePlot
            title={isFm ? 'TX Inst Freq Dev (Hz)' : 'PM Phase & Derivative'}
            timeAxisSec={data.timeAxisSec.slice(0, fullSliceCount)}
            traces={[
              {
                label: 'Inst Freq Dev (Hz)',
                role: 'modulated',
                samples: data.chain.txInstFreqDevHz.slice(0, fullSliceCount),
              },
            ]}
            height={190}
          />
        ),
      },
      {
        id: 'fm-noise-ch',
        section: 'channel',
        diagramTitle: '2 · Channel',
        diagramSymbol: awgnEnabled ? `Fade ${fadeDepthPct}%` : 'AWGN OFF',
        outputWireLabel: 'r(t)',
        blockTitle: `Noisy Channel & Slow Amplitude Fading r(t) = g(t)·s(t) + n(t)`,
        ioSummary: `AWGN (γ=${gammaDb} dB, Seed #${noiseSeed}) + ${fadeDepthPct}% slow multiplicative fade → Wideband r(t)`,
        explanation:
          'Additive Gaussian noise disturbs both envelope and zero-crossings, while channel fading pulls signal amplitude down (lowering instantaneous CNR during fade troughs).',
        liveEffectNote: `Channel attenuation drop + additive noise yields wideband N₀ = ${data.noisePsdN0WPerHz.toExponential(2)} W/Hz.`,
        formulaTex: 'r(t)=g_{\\text{fade}}(t)\\,s(t)+n_w(t)',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Channel Rx r(t)', role: 'noise', samples: data.chain.channelRx },
          { label: 'Rx Envelope |r|', role: 'carrier', samples: data.chain.channelRxEnvelope, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Noisy Rx & Envelope',
        specPlotTitle: 'Wideband Rx |R(f)|',
        freqHz: blockSpectra.rx.freqHz,
        specTraces: [
          { label: '|R(f)|', role: 'noise', magValues: blockSpectra.rx.magV },
          { label: 'Clean |S(f)|', role: 'theory', magValues: blockSpectra.tx.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.min(data.chain.sampleRateHz * 0.45, fc * 3.4),
      },
      {
        id: 'fm-noise-if',
        section: 'channel',
        diagramTitle: '3 · Carson IF',
        diagramSymbol: `CNR ${data.preDetectionCnrDb.toFixed(1)}dB`,
        outputWireLabel: 'v_IF(t)',
        blockTitle: `Carson IF Bandpass Filter (${ifBwMultiplier.toFixed(1)}× Carson BT = ${Math.round(data.ifBwHz)} Hz)`,
        ioSummary: `Rejects ${data.rejectedNoisePowerW.toExponential(2)} W out-of-band noise → Admits ${data.ifNoisePowerMeasuredW.toExponential(2)} W inside IF passband`,
        explanation:
          'IF BPF caps wideband noise to BT = 2(Δf + W)·mult. Too narrow (<0.9×) slices FM sidebands; too wide (>1.5×) pulls extra noise into the limiter & triggers threshold earlier.',
        liveEffectNote: `Zero-crossing jitter = ${data.zeroCrossings.jitterRmsUs.toFixed(2)} μs RMS (${data.zeroCrossings.spuriousCount} spurious crossings).`,
        statusLabel: data.isBelowThreshold
          ? `Low IF CNR (${data.preDetectionCnrDb.toFixed(1)} dB)`
          : `IF CNR ${data.preDetectionCnrDb.toFixed(1)} dB`,
        statusTone: data.isBelowThreshold ? 'warning' : 'nominal',
        formulaTex: 'B_T\\approx 2(\\Delta f+W)=2(D+1)W,\\quad \\text{CNR}_{\\text{IF}}=\\frac{A_c^2/2}{N_0 B_T}',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'IF BPF Out', role: 'carrier', samples: data.chain.ifBpfOut },
          { label: 'Clean TX', role: 'theory', samples: data.chain.txSignal, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Carson IF Out v_IF(t)',
        specPlotTitle: 'Carson Band |V_IF(f)|',
        freqHz: blockSpectra.ifBpf.freqHz,
        specTraces: [
          { label: '|V_IF(f)|', role: 'carrier', magValues: blockSpectra.ifBpf.magV },
          { label: 'Clean |S(f)|', role: 'theory', magValues: blockSpectra.tx.magV, dashed: true },
        ],
        specMinFreqHz: ifSpecMinHz,
        specMaxFreqHz: ifSpecMaxHz,
        bandwidthBracketHz: [fc - data.ifBwHz / 2, fc + data.ifBwHz / 2],
        extraVisual: (
          <TimePlot
            title={`Zero-Crossing Jitter (${data.zeroCrossings.jitterRmsUs.toFixed(1)} μs)`}
            timeAxisSec={zeroCrossTimeSec}
            traces={[
              { label: 'Clean TX', role: 'theory', samples: data.zeroCrossings.cleanWave, dashed: true },
              { label: 'Noisy IF', role: 'carrier', samples: data.zeroCrossings.noisyWave },
            ]}
            height={190}
          />
        ),
      },
      {
        id: 'fm-noise-lim',
        section: 'demodulator',
        diagramTitle: '4 · Limiter',
        diagramSymbol: limiterEnabled ? `tanh ±${carrierAmpV.toFixed(1)}V` : 'BYPASSED',
        outputWireLabel: 'v_lim(t)',
        blockTitle: limiterEnabled
          ? `4× Oversampled Soft/Hard Limiter (V_th=${limiterThresholdV.toFixed(2)} V)`
          : 'Hard Limiter Bypassed (Amplitude Variations Leak Downstream!)',
        ioSummary: limiterEnabled
          ? `Clips envelope flat ±Ac → strips AM fading & envelope noise, spawns odd harmonics 3fc (15 kHz) & 5fc (25 kHz)`
          : 'Limiter OFF: channel fading and amplitude noise stay inside v_lim(t)',
        explanation:
          'A hard limiter scrubs amplitude fluctuations cleanly while keeping zero-crossings intact—provided the carrier remains stronger than noise. It cannot erase phase jitter or recover deep fades below noise.',
        liveEffectNote: limiterEnabled
          ? `3fc harmonic (15 kHz) is clearly visible in spectrum! Zonal BPF in Stage 5 strips 3fc & 5fc cleanly.`
          : `Bypassed: turn Limiter ON with Fade Depth > 30% to watch envelope fading disappear.`,
        statusLabel: limiterEnabled ? 'Active (3fc spawned)' : 'BYPASSED',
        statusTone: limiterEnabled ? 'nominal' : 'error',
        formulaTex: limiterEnabled
          ? 'v_{\\text{lim}}(t)=A_c\\tanh\\!\\left(\\frac{v_{\\text{IF}}(t)}{V_{\\text{th}}}\\right)'
          : 'v_{\\text{lim}}(t)=v_{\\text{IF}}(t)',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          {
            label: limiterEnabled ? 'Limited v_lim(t)' : 'Unclipped IF',
            role: 'carrier',
            samples: data.chain.limiterOut,
          },
          { label: 'IF Input', role: 'noise', samples: data.chain.ifBpfOut, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: limiterEnabled ? 'Hard Clipped ±Ac' : 'Bypassed IF Signal',
        specPlotTitle: 'Clipper (fc, 3fc, 5fc)',
        freqHz: blockSpectra.limiter.freqHz,
        specTraces: [
          { label: '|V_lim(f)|', role: 'carrier', magValues: blockSpectra.limiter.magV },
          { label: '|V_IF(f)|', role: 'theory', magValues: blockSpectra.ifBpf.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.min(data.chain.sampleRateHz * 0.48, fc * 5.4),
      },
      {
        id: 'fm-noise-zonal',
        section: 'demodulator',
        diagramTitle: '5 · Zonal BPF',
        diagramSymbol: `σφ=${data.phasorData.phaseJitterDegRms.toFixed(1)}°`,
        outputWireLabel: 's_lim(t)',
        blockTitle: 'Post-Limiter Zonal Fundamental BPF & I/Q Phasor Cloud',
        ioSummary: `Passes carrier ± IF band → Suppresses 3fc & 5fc harmonics → Constant-amplitude FM/PM feeding detector`,
        explanation:
          'Strips out limiter-generated odd harmonics (3fc, 5fc) so the discriminator sees a clean single-carrier constant-envelope wave carrying only residual phase noise θ_n(t).',
        liveEffectNote: `Phase RMS jitter = ${data.phasorData.phaseJitterDegRms.toFixed(1)}° (${data.isBelowThreshold ? 'phasor approaches origin → cycle slips!' : 'tight phase arc'}).`,
        formulaTex: 's_{\\text{lim}}(t)=A_c\\cos\\!\\big(2\\pi f_c t+\\phi_s(t)+\\theta_n(t)\\big)',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Zonal BPF Out', role: 'modulated', samples: data.chain.postLimiterOut },
          { label: 'Post-Lim Env', role: 'theory', samples: data.chain.postLimiterEnvelope, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Zonal Fundamental & Env',
        specPlotTitle: 'Clean Band (3fc Stripped)',
        freqHz: blockSpectra.zonal.freqHz,
        specTraces: [
          { label: '|S_lim(f)|', role: 'modulated', magValues: blockSpectra.zonal.magV },
          { label: 'Pre-Zonal |V_lim|', role: 'noise', magValues: blockSpectra.limiter.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.min(data.chain.sampleRateHz * 0.48, fc * 3.6),
        extraVisual: (
          <IQPlot
            title={`I/Q Phasor Cloud (σφ=${data.phasorData.phaseJitterDegRms.toFixed(1)}°)`}
            inPhase={data.phasorData.iNoisy}
            quadrature={data.phasorData.qNoisy}
            role={data.isBelowThreshold ? 'noise' : 'modulated'}
            maxRangeV={Math.max(2.0, carrierAmpV * 1.45)}
            height={190}
          />
        ),
      },
      {
        id: 'fm-noise-disc',
        section: 'demodulator',
        diagramTitle: isFm ? '6 · dφ/dt' : `6 · ${pmDetectorType === 'pll' ? 'PLL' : 'PD'}`,
        diagramSymbol: `${data.clickCount} clicks`,
        outputWireLabel: 'y_det(t)',
        blockTitle: isFm
          ? 'FM Frequency Discriminator (dφ/dt → Parabolic f² PSD & 2π Clicks)'
          : `PM ${pmDetectorType === 'pll' ? `Closed-Loop Type-II PLL (BW=${pllBandwidthHz} Hz)` : 'Unwrapped Phase Detector'} (Flat Phase Noise)`,
        ioSummary: isFm
          ? `Differentiates unwrapped phase φ[n]−φ[n−1] → Detected ${data.clickCount} real ±2π phase slips`
          : `Tracks unwrapped instantaneous phase θ(t)/kp → Flat PSD shaped by ${pmDetectorType === 'pll' ? `|H_PLL(f)|²` : 'unity PD'}`,
        explanation: isFm
          ? 'Differentiating phase noise turns flat N₀/(2PR) into parabolic f² noise PSD! At low CNR, sudden 2π encirclements differentiate into sharp positive/negative click impulses.'
          : 'A phase detector does NOT differentiate phase error, keeping noise PSD approximately flat (shaped cleanly by the closed-loop PLL when active).',
        liveEffectNote: `Measured PSD slope inside audio LPF: ${data.psdSlopeDbPerOct.toFixed(1)} dB/oct (${isFm ? 'ideal f² = +6.0 dB/oct' : 'ideal flat PD = 0.0 dB/oct'}).`,
        statusLabel: data.clickCount > 0 ? `${data.clickCount} 2π slips` : '0 phase slips',
        statusTone: data.clickCount > 0 ? 'error' : 'nominal',
        formulaTex: isFm
          ? 'S_{n,\\text{FM}}(f)=\\frac{N_0 f^2}{2 P_R}\\;\\implies\\; P_n=\\frac{N_0 W^3}{3 P_R}'
          : 'S_{n,\\text{PM}}(f)=|H_{\\text{PLL}}(f)|^2\\frac{N_0}{2 P_R}\\;\\implies\\; \\text{SNR}_{\\text{PM}}=\\frac{k_p^2 P_m P_R}{N_0 W}',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Pre-LPF Output', role: 'modulated', samples: data.chain.discPreLpfOut },
          { label: 'Phase Err (rad)', role: 'noise', samples: data.chain.unwrappedPhaseErrorRad },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Pre-LPF Out & Phase Err',
        specPlotTitle: 'Pre-LPF Spectrum (0..4W)',
        freqHz: blockSpectra.discPre.freqHz,
        specTraces: [{ label: '|Y_disc(f)|', role: 'modulated', magValues: blockSpectra.discPre.magV }],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.max(1200, data.basebandBwHz * 3.8),
      },
      {
        id: 'fm-noise-lpf',
        section: 'demodulator',
        diagramTitle: '7 · Audio LPF',
        diagramSymbol: `${Math.round(data.chain.lpfCutoffHz)} Hz`,
        outputWireLabel: 'v_LPF(t)',
        blockTitle: `Baseband Audio LPF (Cutoff ${Math.round(data.chain.lpfCutoffHz)} Hz = ${lpfCutoffMultiplier.toFixed(2)}×W)`,
        ioSummary: `Clips excess f² high-frequency noise above W=${Math.round(data.basebandBwHz)} Hz`,
        explanation:
          'Integrating parabolic f² noise from −W to +W drops noise power rapidly if W stays tight—but lowering LPF cutoff below 0.9×W distorts high message frequencies.',
        liveEffectNote: `Output noise power inside LPF = ${data.outputNoisePowerW.toExponential(2)} W (RMS error ${data.rmsErrorV.toFixed(3)} V).`,
        formulaTex: '\\hat{m}(t)=\\text{LPF}_W\\!\\left\\{y_{\\text{det}}(t)\\right\\}',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Filtered Out', role: 'recovered', samples: data.chain.postLpfRecovered },
          { label: 'Pre-LPF Noisy', role: 'noise', samples: data.chain.discPreLpfOut, dashed: true },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'LPF Cuts Hi-Freq Noise',
        specPlotTitle: 'Post-LPF vs Pre-LPF',
        freqHz: blockSpectra.out.freqHz,
        specTraces: [
          { label: 'Post-LPF', role: 'recovered', magValues: blockSpectra.out.magV },
          { label: 'Pre-LPF', role: 'noise', magValues: blockSpectra.discPre.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.max(1000, data.basebandBwHz * 3.0),
      },
      {
        id: 'fm-noise-out',
        section: 'demodulator',
        diagramTitle: '8 · Final Out',
        diagramSymbol: `SNR ${data.measuredOutputSnrDb.toFixed(1)}dB`,
        outputWireLabel: 'm̂(t)',
        blockTitle: `Final Recovered Message m̂(t) vs m(t) (SNR ${data.measuredOutputSnrDb.toFixed(1)} dB · SINAD ${data.measuredOutputSinadDb.toFixed(1)} dB)`,
        ioSummary: `Peak err ${data.peakErrorV.toFixed(3)} V · RMS err ${data.rmsErrorV.toFixed(3)} V · ${data.clickCount} 2π slips`,
        explanation:
          'Final comparison of original m(t), recovered m̂(t), and sample-wise error e(t) inside the steady evaluation window.',
        liveEffectNote: `Measured SNR = ${data.measuredOutputSnrDb.toFixed(2)} dB (Theory = ${data.theoryOutputSnrDb?.toFixed(2) ?? 'N/A'} dB).`,
        formulaTex: isFm
          ? '\\text{SNR}_{o,\\text{FM}}=3 D^2 P_m \\gamma,\\; F_{\\text{FM}}=3 D^2 P_m'
          : '\\text{SNR}_{o,\\text{PM}}=k_p^2 P_m \\frac{P_R}{N_0 W}',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: data.chain.postLpfRecovered },
          { label: 'Original m(t)', role: 'message', samples: data.originalSamples, dashed: true },
          { label: 'Error e(t)', role: 'noise', samples: data.chain.recoveryError },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Final m̂(t) vs m(t)',
        specPlotTitle: 'Final |M̂(f)| vs |M(f)|',
        freqHz: blockSpectra.out.freqHz,
        specTraces: [
          { label: '|M̂(f)|', role: 'recovered', magValues: blockSpectra.out.magV },
          { label: '|M(f)|', role: 'message', magValues: blockSpectra.msg.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.max(950, data.basebandBwHz * 2.4),
      },
    ];
  }, [
    angleMode,
    awgnEnabled,
    blockSpectra,
    carrierAmpV,
    data,
    fadeDepthPct,
    fc,
    fullSliceCount,
    gammaDb,
    ifBwMultiplier,
    ifSpecMaxHz,
    ifSpecMinHz,
    isFm,
    limiterEnabled,
    limiterThresholdV,
    lpfCutoffMultiplier,
    noiseSeed,
    pllBandwidthHz,
    pmDetectorType,
    rfSliceCount,
    zeroCrossTimeSec,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'fm-if-cnr',
      label: 'IF Pre-Detection CNR & BT',
      measured: `${data.preDetectionCnrDb.toFixed(2)} dB`,
      formula: `${Math.round(data.ifBwHz)} Hz`,
      unit: '',
      definition: `Carson BT = ${Math.round(data.carsonBwHz)} Hz · IF Noise = ${data.ifNoisePowerMeasuredW.toExponential(2)} W`,
      matchesFormula: !data.isBelowThreshold,
      toleranceNote: data.isBelowThreshold ? 'Below threshold CNR!' : undefined,
    },
    {
      id: 'fm-dev-beta',
      label: isFm ? 'Peak Dev Δf & Ratio D' : 'PM Sensitivity kp & Dev βp',
      measured: isFm
        ? `${Math.round(data.effectivePeakDevHz)} Hz (D=${data.devRatioD.toFixed(2)})`
        : `${data.pmBetaRad.toFixed(2)} rad (Δf_eff=${Math.round(data.effectivePeakDevHz)} Hz)`,
      formula: isFm ? `β_FM = ${data.fmBeta.toFixed(2)}` : `kp·Am = ${(pmSensitivityKp * messageAmpV).toFixed(2)} rad`,
      unit: '',
      definition: isFm
        ? `Bandwidth ratio BT/W = ${(data.ifBwHz / Math.max(1, data.basebandBwHz)).toFixed(1)}×`
        : 'βp = kp·Am stays invariant when fm varies; Δf_PM scales with fm',
      matchesFormula: true,
    },
    {
      id: 'fm-snr',
      label: `${angleMode.toUpperCase()} Output SNR & SINAD`,
      measured: `${data.measuredOutputSnrDb.toFixed(2)} / ${data.measuredOutputSinadDb.toFixed(2)}`,
      formula: data.theoryOutputSnrDb !== null ? data.theoryOutputSnrDb.toFixed(2) : 'N/A',
      unit: 'dB',
      definition: `Ac = ${carrierAmpV.toFixed(2)} V · Limiter ${limiterEnabled ? 'ON (±Ac)' : 'BYPASSED'} · PSD slope ${data.psdSlopeDbPerOct.toFixed(1)} dB/oct`,
      matchesFormula:
        data.theoryOutputSnrDb !== null
          ? Math.abs(data.measuredOutputSnrDb - data.theoryOutputSnrDb) < 3.5
          : null,
      toleranceNote: !limiterEnabled && fadeDepthPct > 15
        ? 'AM fade leaking (Limiter OFF)'
        : data.isBelowThreshold
        ? 'Threshold clicks'
        : undefined,
    },
    {
      id: 'fm-fom-knee',
      label: isFm ? 'FM Figure of Merit & Knee' : 'Measured Threshold Knee',
      measured: isFm
        ? `F=${data.fomLinearMeasured.toFixed(2)}× (Knee ${data.measuredThresholdKneeGammaDb} dB)`
        : `Knee γ≈${data.measuredThresholdKneeGammaDb} dB`,
      formula: isFm
        ? `Theory F=${data.fomLinearTheory?.toFixed(2) ?? '—'} (${data.fomLinearTheory ? `${(10 * Math.log10(data.fomLinearTheory)).toFixed(2)} dB` : ''})`
        : `No D² FoM for PM (use SNR_PM)`,
      unit: '',
      definition: `Knee measured where ΔSNR > 3 dB below high-CNR line (IF CNR ≈ ${data.measuredThresholdKneeIfCnrDb.toFixed(1)} dB)`,
      matchesFormula: !data.isBelowThreshold,
    },
    {
      id: 'fm-slips',
      label: 'Phase Jitter RMS & 2π Cycle Slips',
      measured: `${data.phaseErrRmsDeg.toFixed(1)}° / ${data.clickCount} slips`,
      formula: data.isBelowThreshold ? '> 0 slips' : '0 slips',
      unit: '',
      definition: `Zero-crossing jitter = ${data.zeroCrossings.jitterRmsUs.toFixed(2)} μs · Peak err = ${data.peakErrorV.toFixed(3)} V`,
      matchesFormula: data.clickCount === 0,
    },
  ];

  const observations = [
    isFm
      ? `FM differentiates phase noise (f² PSD, measured slope ${data.psdSlopeDbPerOct.toFixed(1)} dB/oct vs +6 dB/oct ideal): at D = ${data.devRatioD.toFixed(2)}, theoretical FoM is ${data.fomLinearTheory?.toFixed(2)}× (${data.fomLinearTheory ? `${(10 * Math.log10(data.fomLinearTheory)).toFixed(2)} dB` : '—'}).`
      : `PM keeps βp = kp·Am = ${data.pmBetaRad.toFixed(2)} rad constant even as fm changes, while effective frequency deviation Δf_PM = ${Math.round(data.effectivePeakDevHz)} Hz tracks dm/dt and noise PSD stays flatter (${data.psdSlopeDbPerOct.toFixed(1)} dB/oct, shaped by ${pmDetectorType === 'pll' ? `PLL BW ${pllBandwidthHz} Hz` : 'unity PD'}).`,
    limiterEnabled
      ? `Hard Limiter clamps peaks to ±${carrierAmpV.toFixed(2)} V (generating 3fc & 5fc cleaned by Zonal BPF), eliminating ${fadeDepthPct}% AM fading distortion—though it cannot erase phase jitter or threshold clicks.`
      : `Limiter BYPASSED: ${fadeDepthPct}% channel fading leaks straight into demodulation, cutting output SNR to ${data.measuredOutputSnrDb.toFixed(1)} dB.`,
    data.clickCount > 0
      ? `Threshold crossed (γ = ${gammaDb} dB ≤ knee ${data.measuredThresholdKneeGammaDb} dB): ${data.clickCount} genuine 2π cycle slips detected (${data.phaseErrRmsDeg.toFixed(1)}° RMS), spiking discriminator output and crackling in audio.`
      : `Above measured threshold knee (γ ≈ ${data.measuredThresholdKneeGammaDb} dB): 0 cycle slips. Click Below Threshold or Cycle-Slip preset to trigger real 2π phase encirclements.`,
  ];

  const sliceLen = Math.min(800, data.timeAxisSec.length);

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Noise in FM"
      note="Compare Frequency Modulation (FM) and Phase Modulation (PM) inside one physical 8-stage noise chain: TX → Channel Fading + AWGN → Carson IF BPF → 4× Oversampled Hard Limiter → Zonal BPF → Discriminator / Phase Detector & Closed-Loop PLL → Baseband LPF → Output."
      formulas={[
        {
          label: 'FM Output SNR & FoM',
          tex: 'S_{n,\\text{FM}}(f)=\\frac{N_0 f^2}{2 P_R},\\quad \\text{SNR}_{o,\\text{FM}}=\\frac{3 P_R (\\Delta f)^2}{2 N_0 W^3},\\quad F_{\\text{FM}}\\approx\\frac{3}{2}D^2',
        },
        {
          label: 'PM Signal & Loop Model',
          tex: '\\Delta f_{\\text{PM}}=k_p A_m f_m,\\; S_{n,\\text{PM}}(f)=|H_{\\text{PLL}}(f)|^2\\frac{N_0}{2 P_R},\\; \\text{SNR}_{o,\\text{PM}}=\\frac{k_p^2 P_m P_R}{N_0 W}',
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
                effectiveBandwidthHz={data.basebandBwHz}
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
                freqMaxHz={450}
              />

              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    FM/PM Noise &amp; Limiter
                  </h2>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setNoiseSeed((s) => (s * 73 + 29) % 9973)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                      title="Generate a fresh independent noise realization"
                    >
                      <Dices className="h-3 w-3" aria-hidden="true" />
                      <span>New noise</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSweepingAc(false);
                        if (!sweepingGamma && gammaDb <= 3) setGammaDb(34);
                        setSweepingGamma((v) => !v);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                        sweepingGamma
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]'
                      }`}
                    >
                      {sweepingGamma ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      <span>{sweepingGamma ? 'Stop γ' : 'Sweep γ'}</span>
                    </button>
                  </div>
                </div>

                {/* Angle Mode Selector: FM vs PM inside Noise in FM */}
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'fm', label: 'FM (f² Noise)' },
                      { id: 'pm', label: 'PM (Flat / PLL)' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAngleMode(m.id)}
                      className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                        angleMode === m.id
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* Hard Limiter & AWGN toggles */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLimiterEnabled(true)}
                    className={`px-1.5 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                      limiterEnabled
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    Limiter ON
                  </button>
                  <button
                    type="button"
                    onClick={() => setLimiterEnabled(false)}
                    className={`px-1.5 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                      !limiterEnabled
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    Bypass Lim
                  </button>
                  <button
                    type="button"
                    onClick={() => setAwgnEnabled((v) => !v)}
                    className={`px-1.5 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                      awgnEnabled
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-600 text-white border-slate-600'
                    }`}
                  >
                    AWGN {awgnEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                {/* 7 Demonstration Presets */}
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'quiet', label: 'Quiet' },
                      { id: 'slide30-d2', label: 'D=2 Sl.30' },
                      { id: 'normal', label: 'Normal' },
                      { id: 'near-knee', label: 'Near Knee' },
                      { id: 'below-threshold', label: 'Threshold' },
                      { id: 'am-fade', label: 'AM Fade' },
                      { id: 'cycle-slip', label: '2π Slips' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] truncate"
                    >
                      {p.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setSweepingAc((v) => !v);
                    }}
                    className={`px-1.5 py-1 text-[10px] font-medium rounded border truncate ${
                      sweepingAc
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {sweepingAc ? 'Stop Ac' : 'Anim Ac'}
                  </button>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Input Reference SNR γ</span>
                    <span className="font-mono tabular-nums font-medium">{gammaDb.toFixed(0)} dB</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={36}
                    step={1}
                    value={gammaDb}
                    onChange={(e) => {
                      setSweepingGamma(false);
                      setGammaDb(Number(e.target.value));
                    }}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                {isFm ? (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Peak Deviation Δf (D={data.devRatioD.toFixed(2)})
                      </span>
                      <span className="font-mono tabular-nums font-medium">{fmPeakDevHz} Hz</span>
                    </div>
                    <input
                      type="range"
                      min={150}
                      max={2000}
                      step={50}
                      value={fmPeakDevHz}
                      onChange={(e) => setFmPeakDevHz(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                ) : (
                  <div className="space-y-2.5 pt-1 border-t border-[var(--border-hairline)]">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[var(--text-secondary)]">
                          Phase Sensitivity kp (βp={data.pmBetaRad.toFixed(2)} rad)
                        </span>
                        <span className="font-mono tabular-nums font-medium">{pmSensitivityKp.toFixed(2)} rad/V</span>
                      </div>
                      <input
                        type="range"
                        min={0.4}
                        max={4.0}
                        step={0.1}
                        value={pmSensitivityKp}
                        onChange={(e) => setPmSensitivityKp(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'unwrapped', label: 'Unwrapped PD' },
                          { id: 'pll', label: '2nd-Order PLL' },
                        ] as const
                      ).map((pd) => (
                        <button
                          key={pd.id}
                          type="button"
                          onClick={() => setPmDetectorType(pd.id)}
                          className={`px-2 py-1 text-[11px] font-medium rounded border ${
                            pmDetectorType === pd.id
                              ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--accent-primary)]'
                              : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                          }`}
                        >
                          {pd.label}
                        </button>
                      ))}
                    </div>

                    {pmDetectorType === 'pll' && (
                      <label className="block space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-[var(--text-secondary)]">PLL Loop Bandwidth</span>
                          <span className="font-mono tabular-nums font-medium">{pllBandwidthHz} Hz</span>
                        </div>
                        <input
                          type="range"
                          min={150}
                          max={1800}
                          step={50}
                          value={pllBandwidthHz}
                          onChange={(e) => setPllBandwidthHz(Number(e.target.value))}
                          className="w-full accent-[var(--accent-primary)]"
                        />
                      </label>
                    )}
                  </div>
                )}

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Carrier Amplitude Ac (N₀/Ac² noise)</span>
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

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--text-secondary)]">IF BW Mult</span>
                      <span className="font-mono">{ifBwMultiplier.toFixed(1)}×</span>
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
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--text-secondary)]">Fade Depth</span>
                      <span className="font-mono">{fadeDepthPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={65}
                      step={5}
                      value={fadeDepthPct}
                      onChange={(e) => setFadeDepthPct(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-[var(--text-secondary)]">Audio LPF</span>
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
                      <span className="text-[var(--text-secondary)]">Limiter V_th</span>
                      <span className="font-mono">{limiterThresholdV.toFixed(2)} V</span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={0.8}
                      step={0.05}
                      value={limiterThresholdV}
                      onChange={(e) => setLimiterThresholdV(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>

                <div className="text-[11px] font-mono text-[var(--text-muted)] bg-[var(--bg-surface-muted)] px-2.5 py-2 rounded border border-[var(--border-hairline)] flex justify-between">
                  <span>IF CNR: {data.preDetectionCnrDb.toFixed(1)} dB</span>
                  <span>2π Slips: {data.clickCount}</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <div
                className={`text-xs font-medium px-3 py-2 rounded border ${
                  !limiterEnabled && fadeDepthPct >= 20
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
                    : data.isBelowThreshold || data.clickCount > 0
                    ? 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <span className="font-semibold">
                  {data.clickCount > 0
                    ? `Below Threshold (${data.clickCount} real 2π cycle slips): `
                    : !limiterEnabled && fadeDepthPct >= 20
                    ? `Hard Limiter Bypassed (${fadeDepthPct}% AM fade leaking): `
                    : data.isBelowThreshold
                    ? `Near / Below Threshold Knee (IF CNR ${data.preDetectionCnrDb.toFixed(1)} dB): `
                    : `Linear Above Threshold (IF CNR ${data.preDetectionCnrDb.toFixed(1)} dB): `}
                </span>
                {data.clickCount > 0
                  ? 'Carrier + noise phasor encircled origin, generating ±2π phase jumps that spike discriminator output.'
                  : !limiterEnabled && fadeDepthPct >= 20
                  ? 'Enable the Hard Limiter to clip envelope ripple back to flat ±Ac.'
                  : isFm
                  ? `Parabolic f² noise shaped inside W=${Math.round(data.basebandBwHz)} Hz; FoM ≈ ${(data.fomLinearTheory ?? 0).toFixed(2)}×.`
                  : `PM βp = ${data.pmBetaRad.toFixed(2)} rad stays fixed while Δf_PM = ${Math.round(data.effectivePeakDevHz)} Hz scales with dm/dt.`}
              </div>

              <FmPmComparisonPanels data={data} />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <PhasorPlot
                  title={`Carrier + Noise Phasor (σφ=${data.phasorData.phaseJitterDegRms.toFixed(1)}°)`}
                  maxRadiusV={Math.max(2.2, carrierAmpV + 1.1)}
                  animate={true}
                  vectors={[
                    {
                      label: `Carrier Ac (${carrierAmpV.toFixed(1)}V)`,
                      role: 'carrier',
                      amplitudeV: carrierAmpV,
                      frequencyHz: 110,
                      phaseRad: 0,
                    },
                    {
                      label: 'In-phase nc',
                      role: 'noise',
                      amplitudeV: noisePhasorAmp * 0.72,
                      frequencyHz: 185,
                      phaseRad: 0.45,
                    },
                    {
                      label: 'Quad nq',
                      role: 'modulated',
                      amplitudeV: noisePhasorAmp * 0.72,
                      frequencyHz: -160,
                      phaseRad: Math.PI / 2,
                    },
                  ]}
                  height={240}
                  testId="fm-noise-phasor"
                />

                <IQPlot
                  title={`Complex Baseband I/Q Trajectory`}
                  inPhase={data.phasorData.iNoisy}
                  quadrature={data.phasorData.qNoisy}
                  role={data.isBelowThreshold ? 'noise' : 'modulated'}
                  maxRangeV={Math.max(2.0, carrierAmpV * 1.45)}
                  height={240}
                  testId="fm-phasor-iq-card"
                />
              </div>

              <OriginalVsRecoveredPlot
                title={`${angleMode.toUpperCase()} Recovery (SNR ${data.measuredOutputSnrDb.toFixed(1)} dB · ${data.clickCount} Slips)`}
                timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
                originalSamples={data.originalSamples.slice(0, sliceLen)}
                recoveredSamples={data.chain.postLpfRecovered.slice(0, sliceLen)}
                height={225}
                testId="fm-clicks-orig-vs-rec"
              />
            </div>
          </div>

          <BlockFlowExplorer
            title={`Stage-by-Stage 8-Block ${angleMode.toUpperCase()} Pipeline (TX → Channel & Fade → Carson IF → Limiter → Zonal BPF → Disc/PD → LPF → Output)`}
            subtitle="Click any block to inspect the real waveforms, odd 3fc/5fc limiter harmonics, I/Q phase jitter, 2π cycle slips, and final message recovery."
            blocks={blocks}
            defaultSelectedId="fm-noise-disc"
          />
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
