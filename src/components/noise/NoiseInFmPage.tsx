import { useEffect, useMemo, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import {
  computeStageSpectrum,
  type AmSourceKind,
} from '../../engine/amplitudeModulation';
import { evaluateFmNoise, type AngleNoiseMode } from '../../engine/noiseAndLink';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BlockFlowExplorer, type BlockFlowNode } from '../am/BlockFlowExplorer';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';
import {
  IQPlot,
  OriginalVsRecoveredPlot,
  PhasorPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../plots';

export function NoiseInFmPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [angleMode, setAngleMode] = useState<AngleNoiseMode>('fm');
  const [messageFreqHz, setMessageFreqHz] = useState(200);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [peakDevHz, setPeakDevHz] = useState(1000);
  const [carrierAmpV, setCarrierAmpV] = useState(Math.SQRT2);
  const [gammaDb, setGammaDb] = useState(24);
  const [limiterEnabled, setLimiterEnabled] = useState(true);
  const [amInterferencePct, setAmInterferencePct] = useState(20);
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
    setPeakDevHz(1000);
    setCarrierAmpV(Math.SQRT2);
    setGammaDb(24);
    setLimiterEnabled(true);
    setAmInterferencePct(20);
  };

  useEffect(() => {
    if (resetCounter > 0) resetPage();
  }, [resetCounter]);

  useEffect(() => {
    if (!sweepingGamma) return;
    const id = window.setInterval(() => {
      setGammaDb((prev) => (prev <= 2 ? 32 : prev - 2));
    }, 340);
    return () => window.clearInterval(id);
  }, [sweepingGamma]);

  useEffect(() => {
    if (!sweepingAc) return;
    const id = window.setInterval(() => {
      setCarrierAmpV((prev) => (prev >= 2.35 ? 0.6 : Number((prev + 0.15).toFixed(2))));
    }, 340);
    return () => window.clearInterval(id);
  }, [sweepingAc]);

  const data = useMemo(
    () =>
      evaluateFmNoise({
        sourceKind,
        messageFreqHz,
        peakDevHz,
        gammaDb,
        angleMode,
        carrierAmpV,
        limiterEnabled,
        amInterferencePct,
      }),
    [
      sourceKind,
      messageFreqHz,
      peakDevHz,
      gammaDb,
      angleMode,
      carrierAmpV,
      limiterEnabled,
      amInterferencePct,
    ],
  );

  // Inject genuine FM threshold clicks & un-limited AM leakage into audio playback!
  const clickRatePerSec = data.isBelowThreshold
    ? Math.min(
        180,
        Math.max(
          12,
          data.clickCount * 3 + Math.round((data.measuredThresholdKneeGammaDb - gammaDb + 2) * 8),
        ),
      )
    : 0;
  const amLeakNoise = !limiterEnabled ? (amInterferencePct / 100) * 0.45 : 0;
  const audioNoiseRmsV = Number(
    Math.min(
      1.5,
      messageAmpV / Math.pow(10, Math.max(-4, data.measuredOutputSnrDb) / 20) + amLeakNoise,
    ).toFixed(4),
  );

  const { playingTarget, togglePlay, stop } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb: 0,
    noiseRmsV: audioNoiseRmsV,
    fmClickRatePerSec: clickRatePerSec,
    clippingSeverity: !limiterEnabled && amInterferencePct > 15 ? 0.65 : 0,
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

  // Lazy per-block spectra for the complete 7-stage FM/PM noise chain
  const blockSpectra = useMemo(() => {
    const fs = data.chain.sampleRateHz;
    return {
      tx: computeStageSpectrum(data.chain.txAngleWave, fs),
      rx: computeStageSpectrum(data.chain.noisyChannelRx, fs),
      ifBpf: computeStageSpectrum(data.chain.ifBpfOut, fs),
      clipped: computeStageSpectrum(
        limiterEnabled ? data.chain.hardClipped : data.chain.ifBpfOut,
        fs,
      ),
      limBpf: computeStageSpectrum(
        limiterEnabled ? data.chain.limiterZonalBpfOut : data.chain.ifBpfOut,
        fs,
      ),
      discPre: computeStageSpectrum(data.chain.discPreLpfOut, fs),
      out: computeStageSpectrum(data.chain.postLpfRecovered, fs),
      msg: computeStageSpectrum(data.chain.message, fs),
    };
  }, [data, limiterEnabled]);

  const fc = data.chain.carrierFreqHz;
  const rfSliceCount = Math.min(data.timeAxisSec.length, 260);
  const fullSliceCount = Math.min(data.timeAxisSec.length, 640);
  const ifSpecMinHz = Math.max(0, fc - Math.max(2400, data.carsonBwHz * 0.85));
  const ifSpecMaxHz = Math.min(data.chain.sampleRateHz * 0.48, fc + Math.max(2400, data.carsonBwHz * 0.85));

  const noisePhasorAmp = Math.min(
    1.65,
    data.carrierAmpV / Math.pow(10, Math.max(-4, data.ifCnrDb) / 20),
  );

  const blocks: BlockFlowNode[] = useMemo(() => {
    const limFrontWave = limiterEnabled ? data.chain.hardClipped : data.chain.ifBpfOut;
    const bpfFrontWave = limiterEnabled ? data.chain.limiterZonalBpfOut : data.chain.ifBpfOut;

    return [
      {
        id: 'fm-noise-tx',
        section: 'modulator',
        diagramTitle: 'Block 1 · TX Wave',
        diagramSymbol: `${angleMode.toUpperCase()} Ac=${carrierAmpV.toFixed(1)}V`,
        outputWireLabel: 's(t)',
        blockTitle: `Constant-Envelope ${angleMode.toUpperCase()} Transmitted Wave s(t)`,
        ioSummary:
          angleMode === 'fm'
            ? `Message m(t) → Phase integral 2πΔf∫m dt → Constant envelope Ac = ${carrierAmpV.toFixed(2)} V`
            : `Message m(t) → Direct phase βp·m(t) (βp=${data.beta.toFixed(2)}) → Constant envelope Ac = ${carrierAmpV.toFixed(2)} V`,
        explanation:
          'Message information rides strictly inside instantaneous phase & zero-crossing timing—envelope amplitude stays locked flat at ±Ac.',
        liveEffectNote: `Carrier amplitude Ac = ${carrierAmpV.toFixed(2)} V enters output PSD as 1/Ac²: doubling Ac cuts output noise power by 4× (+6 dB SNR)!`,
        formulaTex:
          angleMode === 'fm'
            ? 's_{\\text{FM}}(t)=A_c\\cos\\!\\left(2\\pi f_c t + 2\\pi k_f\\!\\int_0^t m(\\tau)\\,d\\tau\\right)'
            : 's_{\\text{PM}}(t)=A_c\\cos\\!\\big(2\\pi f_c t + k_p m(t)\\big)',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [{ label: 'TX Angle s(t)', role: 'modulated', samples: data.chain.txAngleWave }],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Constant-Amp TX s(t)',
        specPlotTitle: 'TX Bessel Sidebands',
        freqHz: blockSpectra.tx.freqHz,
        specTraces: [{ label: '|S(f)|', role: 'modulated', magValues: blockSpectra.tx.magV }],
        specMinFreqHz: ifSpecMinHz,
        specMaxFreqHz: ifSpecMaxHz,
        bandwidthBracketHz: [fc - data.carsonBwHz / 2, fc + data.carsonBwHz / 2],
      },
      {
        id: 'fm-noise-ch',
        section: 'channel',
        diagramTitle: 'Block 2 · Ch + AM',
        diagramSymbol: `AM ${amInterferencePct}% + n`,
        outputWireLabel: 'r(t)',
        blockTitle: 'Noisy Channel & Envelope Fading r(t) = s(t)[1+m_AM(t)] + n(t)',
        ioSummary: `Wideband AWGN (γ=${gammaDb} dB) + ${amInterferencePct}% AM amplitude interference`,
        explanation:
          'Multipath fading and additive channel noise distort the envelope amplitude and nudge zero-crossing times before the IF filter.',
        liveEffectNote:
          amInterferencePct > 5
            ? `Envelope carries ${amInterferencePct}% unwanted AM ripple on top of noisy RF peaks.`
            : 'White noise blurs the envelope; raise AM ripple % to test why FM receivers require a Hard Limiter.',
        formulaTex: 'r(t)=A_c[1+m_{\\text{AM}}(t)]\\cos\\big(2\\pi f_c t + \\phi(t)\\big)+n_w(t)',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Channel Rx r(t)', role: 'noise', samples: data.chain.noisyChannelRx },
          { label: 'Clean TX s(t)', role: 'theory', samples: data.chain.txAngleWave, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Noisy Channel r(t)',
        specPlotTitle: 'Wideband Rx |R(f)|',
        freqHz: blockSpectra.rx.freqHz,
        specTraces: [
          { label: '|R(f)|', role: 'noise', magValues: blockSpectra.rx.magV },
          { label: 'Clean |S(f)|', role: 'theory', magValues: blockSpectra.tx.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.min(data.chain.sampleRateHz * 0.45, fc * 2.2),
      },
      {
        id: 'fm-noise-if',
        section: 'channel',
        diagramTitle: 'Block 3 · IF BPF',
        diagramSymbol: `CNR ${data.ifCnrDb.toFixed(1)} dB`,
        outputWireLabel: 'v_IF(t)',
        blockTitle: `Carson IF Bandpass Filter Output (BT = ${Math.round(data.carsonBwHz)} Hz)`,
        ioSummary: `Passes fc ± BT/2 → Out-of-band noise rejected; IF CNR = ${data.ifCnrDb.toFixed(
          1,
        )} dB`,
        explanation:
          'Limits channel noise to Carson bandwidth BT. Zero-crossing instants now jitter by ±n_q / (2π f_c A_c), and extra crossings appear when noise drops CNR near threshold.',
        liveEffectNote: `Measured RF zero-crossing RMS jitter = ${data.zeroCrossings.jitterRmsUs.toFixed(
          2,
        )} μs (${data.zeroCrossings.spuriousCount} spurious crossings in window).`,
        statusLabel:
          data.isBelowThreshold
            ? `Low IF CNR (${data.ifCnrDb.toFixed(1)} dB)`
            : `IF CNR ${data.ifCnrDb.toFixed(1)} dB`,
        statusTone: data.isBelowThreshold ? 'warning' : 'nominal',
        formulaTex: '\\text{CNR}_{\\text{IF}} = \\frac{A_c^2 / 2}{N_0 B_T},\\quad B_T = 2(\\Delta f + W)',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'IF BPF Out', role: 'carrier', samples: data.chain.ifBpfOut },
          { label: 'Clean TX', role: 'theory', samples: data.chain.txAngleWave, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'IF Filter Output',
        specPlotTitle: 'Carson Band |V_IF(f)|',
        freqHz: blockSpectra.ifBpf.freqHz,
        specTraces: [
          { label: '|V_IF(f)|', role: 'carrier', magValues: blockSpectra.ifBpf.magV },
          { label: 'Clean |S(f)|', role: 'theory', magValues: blockSpectra.tx.magV, dashed: true },
        ],
        specMinFreqHz: ifSpecMinHz,
        specMaxFreqHz: ifSpecMaxHz,
        extraVisual: (
          <TimePlot
            title={`Zero-Crossing Jitter (${data.zeroCrossings.jitterRmsUs.toFixed(1)} μs RMS)`}
            timeAxisSec={zeroCrossTimeSec}
            traces={[
              { label: 'Clean Zero-Crossings', role: 'theory', samples: data.zeroCrossings.cleanWave, dashed: true },
              { label: 'Noisy IF Wave', role: 'carrier', samples: data.zeroCrossings.noisyWave },
            ]}
            height={195}
          />
        ),
      },
      {
        id: 'fm-noise-lim',
        section: 'demodulator',
        diagramTitle: 'Block 4 · Limiter',
        diagramSymbol: limiterEnabled ? 'Hard ±Ac' : 'BYPASSED',
        outputWireLabel: 'v_lim(t)',
        blockTitle: limiterEnabled
          ? 'Hard Limiter ±Ac (Strips AM Noise, Keeps Zero Crossings)'
          : 'Hard Limiter Bypassed (AM Noise Leaks Into Discriminator!)',
        ioSummary: limiterEnabled
          ? `Hard-clips IF wave flat to ±${carrierAmpV.toFixed(2)} V → Preserves FM zero crossings, creates 3fc (${fc * 3} Hz)`
          : 'Limiter OFF: amplitude fluctuations & AM interference pass straight to detector',
        explanation:
          'A hard limiter slices amplitude to constant square peaks so amplitude noise and AM fading vanish, while keeping every zero-crossing instant untouched.',
        liveEffectNote: limiterEnabled
          ? `Notice the odd 3fc harmonic peak at ${(fc * 3).toLocaleString()} Hz in the spectrum while all AM ripple disappears.`
          : 'AM interference is unstripped and will corrupt the discriminator envelope directly!',
        statusLabel: limiterEnabled ? 'AM stripped (3fc)' : 'Limiter BYPASSED!',
        statusTone: limiterEnabled ? 'nominal' : 'error',
        formulaTex: limiterEnabled
          ? 'v_{\\text{lim}}(t) = A_c\\,\\text{sgn}\\big(v_{\\text{IF}}(t)\\big) \\implies \\text{zero crossings intact}'
          : 'v_{\\text{lim}}(t) = v_{\\text{IF}}(t)\\quad (\\text{AM interference unclipped})',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          {
            label: limiterEnabled ? 'Hard-Clipped ±Ac' : 'Unclipped IF',
            role: 'carrier',
            samples: limFrontWave,
          },
          { label: 'IF Input', role: 'noise', samples: data.chain.ifBpfOut, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: limiterEnabled ? 'Hard Clipper ±Ac' : 'Bypassed IF Wave',
        specPlotTitle: 'Clipper (fc & 3fc)',
        freqHz: blockSpectra.clipped.freqHz,
        specTraces: [
          {
            label: limiterEnabled ? '|Clipped| (fc + 3fc)' : 'Bypassed |V_IF|',
            role: 'carrier',
            magValues: blockSpectra.clipped.magV,
          },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.min(data.chain.sampleRateHz * 0.48, fc * 3.25),
      },
      {
        id: 'fm-noise-zonal',
        section: 'demodulator',
        diagramTitle: 'Block 5 · Zonal BPF',
        diagramSymbol: 'Const-Amp + IQ',
        outputWireLabel: 's_lim(t)',
        blockTitle: 'Limiter Zonal BPF & Sampled Complex I/Q Phasor Cloud',
        ioSummary: `Removes 3fc harmonics → Constant-amplitude FM wave feeding discriminator`,
        explanation:
          'Rejects 3fc, 5fc clipping harmonics. Plotting the baseband I/Q trajectory shows phase noise jitter σφ around the unit circle—and origin loop-arounds when γ falls below threshold!',
        liveEffectNote: `Measured phase jitter = ${data.phasorData.phaseJitterDegRms.toFixed(
          1,
        )}° RMS (${data.isBelowThreshold ? 'phasor approaches origin → clicks!' : 'clean phase arc'}).`,
        formulaTex: 's_{\\text{lim}}(t) = A_c\\cos\\!\\big(\\omega_c t + \\phi(t) + \\theta_n(t)\\big),\\quad \\theta_n \\approx \\frac{n_q}{A_c}',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Zonal BPF Out', role: 'modulated', samples: bpfFrontWave },
          { label: 'Noisy IF In', role: 'noise', samples: data.chain.ifBpfOut, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: rfSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Constant-Amp Wave',
        specPlotTitle: 'Clean Band |S_lim(f)|',
        freqHz: blockSpectra.limBpf.freqHz,
        specTraces: [
          { label: '|S_lim(f)|', role: 'modulated', magValues: blockSpectra.limBpf.magV },
        ],
        specMinFreqHz: ifSpecMinHz,
        specMaxFreqHz: ifSpecMaxHz,
        extraVisual: (
          <IQPlot
            title={`Noisy I/Q Phasor Cloud (σφ = ${data.phasorData.phaseJitterDegRms.toFixed(1)}°)`}
            inPhase={data.phasorData.iNoisy}
            quadrature={data.phasorData.qNoisy}
            role={data.isBelowThreshold ? 'noise' : 'modulated'}
            maxRangeV={2.0}
            height={200}
          />
        ),
      },
      {
        id: 'fm-noise-disc',
        section: 'demodulator',
        diagramTitle: angleMode === 'fm' ? 'Block 6 · dφ/dt' : 'Block 6 · Phase φ',
        diagramSymbol: `${data.clickCount} clicks`,
        outputWireLabel: 'y_disc(t)',
        blockTitle:
          angleMode === 'fm'
            ? 'FM Frequency Discriminator Pre-LPF (dθ/dt → f² Noise & 2π Clicks)'
            : 'PM Phase Detector Pre-LPF (θ(t) → Flat Broadband Noise)',
        ioSummary:
          angleMode === 'fm'
            ? `Differentiates instantaneous phase (1/2π) dθ/dt → Detects ${data.clickCount} phase-slip spikes`
            : `Unwraps instantaneous phase θ(t)/kp → Flat pre-LPF noise`,
        explanation:
          angleMode === 'fm'
            ? 'Because instantaneous frequency equals dθ/dt, differentiation multiplies flat PM noise nq/Ac by j2πf—tilting noise amplitude linearly with f and noise PSD quadratically as f²!'
            : 'Phase detection does NOT differentiate phase noise, keeping its output PSD flat (N₀/Ac²) across frequency rather than rising as f².',
        liveEffectNote:
          data.isBelowThreshold
            ? `Below threshold knee (${data.measuredThresholdKneeGammaDb} dB): sharp 2π click impulses dominate the raw discriminator trace!`
            : `Look at the Pre-LPF spectrum up to 4W: high-frequency noise rises as f² before the audio LPF clips off everything above W=${Math.round(
                data.basebandBwHz,
              )} Hz.`,
        statusLabel:
          data.clickCount > 0 ? `${data.clickCount} 2π clicks` : '0 clicks (clean lock)',
        statusTone: data.clickCount > 0 ? 'error' : 'nominal',
        formulaTex:
          angleMode === 'fm'
            ? 'n_o(t) = \\frac{1}{2\\pi k_f}\\frac{d}{dt}\\!\\left(\\frac{n_q(t)}{A_c}\\right) \\implies S_{n_o}(f) = \\frac{N_0 f^2}{A_c^2}'
            : 'n_o(t) = \\frac{1}{k_p}\\frac{n_q(t)}{A_c} \\implies S_{n_o}(f) = \\frac{N_0}{A_c^2}',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Pre-LPF Disc Out', role: 'modulated', samples: data.chain.discPreLpfOut },
          { label: 'Message m(t)', role: 'theory', samples: data.chain.message, dashed: true },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Pre-LPF Output & Clicks',
        specPlotTitle: 'Pre-LPF (0..4W Shape)',
        freqHz: blockSpectra.discPre.freqHz,
        specTraces: [
          { label: '|Y_disc(f)|', role: 'modulated', magValues: blockSpectra.discPre.magV },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.max(1200, data.basebandBwHz * 3.8),
      },
      {
        id: 'fm-noise-lpf',
        section: 'demodulator',
        diagramTitle: 'Block 7 · Audio LPF',
        diagramSymbol: `SNR ${data.measuredOutputSnrDb.toFixed(1)} dB`,
        outputWireLabel: 'm̂(t)',
        blockTitle: `Baseband LPF Output m̂(t) (SNR = ${data.measuredOutputSnrDb.toFixed(
          1,
        )} dB · FoM = ${data.fomLinearMeasured.toFixed(1)}×)`,
        ioSummary: `Cuts out-of-band noise above W = ${Math.round(
          data.basebandBwHz,
        )} Hz → Final recovered message`,
        explanation:
          'Integrating parabolic f² noise from 0 to W yields N₀W³/(3Ac²), producing the cubic SNR improvement (3/2)β² (or 3D²) over baseband.',
        liveEffectNote: `Measured FoM = ${data.fomLinearMeasured.toFixed(
          2,
        )} vs Theory = ${data.fomLinearTheory.toFixed(2)} (${
          data.theorySnrGainDb >= 0 ? '+' : ''
        }${data.theorySnrGainDb.toFixed(1)} dB gain).`,
        formulaTex:
          angleMode === 'fm'
            ? '\\text{SNR}_{o,\\text{FM}} = 3 D^2 \\overline{m_n^2}\\,\\gamma \\xrightarrow{\\text{tone}} \\frac{3}{2}\\beta^2\\gamma'
            : '\\text{SNR}_{o,\\text{PM}} = \\beta_p^2 \\overline{m_n^2}\\,\\gamma \\xrightarrow{\\text{tone}} \\frac{1}{2}\\beta_p^2\\gamma',
        timeAxisSec: data.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: data.chain.postLpfRecovered },
          { label: 'Original m(t)', role: 'message', samples: data.chain.message, dashed: true },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Recovered Output m̂(t)',
        specPlotTitle: 'Audio |M̂(f)| vs m(t)',
        freqHz: blockSpectra.out.freqHz,
        specTraces: [
          { label: '|M̂(f)|', role: 'recovered', magValues: blockSpectra.out.magV },
          { label: '|M(f)|', role: 'message', magValues: blockSpectra.msg.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: Math.max(900, data.basebandBwHz * 2.4),
        extraVisual: (
          <SpectrumPlot
            title={angleMode === 'fm' ? 'Parabolic Noise PSD (∝ f²)' : 'Flat PM Noise PSD (∝ 1)'}
            freqHz={data.noiseSpecFreqHz}
            traces={[
              { label: 'Measured Noise PSD', role: 'noise', magValues: data.measuredNoiseSpecMagV },
              {
                label: 'f² Parabola Theory',
                role: 'theory',
                magValues: data.parabolaTheoryMagV,
                dashed: true,
              },
              {
                label: 'Flat PM Ref',
                role: 'carrier',
                magValues: data.flatTheoryMagV,
                dashed: true,
              },
            ]}
            yLabelOverride="Noise Power Density"
            yUnitLabel="V²"
            maxFreqHz={Math.max(450, data.basebandBwHz * 1.3)}
            height={200}
          />
        ),
      },
    ];
  }, [
    angleMode,
    carrierAmpV,
    amInterferencePct,
    gammaDb,
    limiterEnabled,
    data,
    blockSpectra,
    zeroCrossTimeSec,
    rfSliceCount,
    fullSliceCount,
    ifSpecMinHz,
    ifSpecMaxHz,
    fc,
  ]);

  const maxYCurve = Math.ceil(Math.max(...data.sweepTheorySnrDb, 55) / 10) * 10;
  const minYCurve = Math.floor(Math.min(...data.sweepMeasuredSnrDb, -10) / 10) * 10;
  const kneeSnrY =
    data.sweepMeasuredSnrDb[data.sweepGammaDb.indexOf(data.measuredThresholdKneeGammaDb)] ??
    data.measuredThresholdKneeGammaDb + data.theorySnrGainDb - 2;

  const maxFomY = Math.ceil(Math.max(...data.fomVsDTheory, 20) * 1.15);

  const readouts: ReadoutItem[] = [
    {
      id: 'fm-beta',
      label: `Modulation Index ${angleMode === 'fm' ? 'β = Δf/fm' : 'βp'}`,
      measured: data.beta.toFixed(2),
      formula: (peakDevHz / Math.max(1, messageFreqHz)).toFixed(2),
      unit: 'rad',
      definition: `D = ${data.devRatioD.toFixed(2)} · Carson BT = ${Math.round(data.carsonBwHz)} Hz`,
      matchesFormula: true,
    },
    {
      id: 'fm-snr',
      label: `${angleMode.toUpperCase()} Output SNR (Ac = ${carrierAmpV.toFixed(2)}V)`,
      measured: data.measuredOutputSnrDb.toFixed(2),
      formula: data.theoryOutputSnrDb.toFixed(2),
      unit: 'dB',
      definition:
        angleMode === 'fm'
          ? `3D²·Pm·γ + Ac gain (+${data.theorySnrGainDb.toFixed(1)} dB)`
          : `βp²·Pm·γ + Ac gain (+${data.theorySnrGainDb.toFixed(1)} dB)`,
      matchesFormula: Math.abs(data.measuredOutputSnrDb - data.theoryOutputSnrDb) < 3.5,
      toleranceNote: !limiterEnabled && amInterferencePct > 10 ? 'AM leakage (Limiter OFF)' : data.isBelowThreshold ? 'Threshold clicks' : undefined,
    },
    {
      id: 'fm-knee',
      label: 'Measured Threshold Knee γ',
      measured: data.measuredThresholdKneeGammaDb.toFixed(1),
      formula: `IF CNR ≈ ${data.measuredThresholdKneeIfCnrDb.toFixed(1)}`,
      unit: 'dB',
      definition: 'Dynamically measured from discriminator SNR sweep',
      matchesFormula: true,
    },
    {
      id: 'fm-clicks',
      label: 'Clicks & Zero-Crossing Jitter',
      measured: `${data.clickCount} / ${data.zeroCrossings.jitterRmsUs.toFixed(1)} μs`,
      formula: data.isBelowThreshold ? '> 0 clicks' : '0 clicks',
      unit: '',
      definition: `Limiter ${limiterEnabled ? 'ON (±Ac)' : 'BYPASSED'} · σφ=${data.phasorData.phaseJitterDegRms.toFixed(1)}°`,
      matchesFormula: limiterEnabled ? (data.isBelowThreshold ? data.clickCount >= 0 : data.clickCount === 0) : null,
    },
  ];

  const observations = [
    angleMode === 'fm'
      ? `FM differentiates phase noise (dθ/dt), turning flat noise into a rising f² parabolic PSD up to W = ${Math.round(data.basebandBwHz)} Hz and yielding +${data.theorySnrGainDb.toFixed(1)} dB SNR gain (FoM = ${data.fomLinearTheory.toFixed(1)}).`
      : `Switching to PM skips frequency differentiation, flattening output noise PSD across 0–${Math.round(data.basebandBwHz)} Hz (FoM = ${data.fomLinearTheory.toFixed(1)}).`,
    limiterEnabled
      ? `Hard Limiter clamps peaks to ±${carrierAmpV.toFixed(2)} V (spawning 3fc removed by Zonal BPF), rejecting ${amInterferencePct}% AM interference completely; doubling Ac cuts N₀/Ac² noise by −6 dB.`
      : `Bypassing the Hard Limiter lets ${amInterferencePct}% AM fading leak straight into the detector, dropping output SNR to ${data.measuredOutputSnrDb.toFixed(1)} dB!`,
    data.isBelowThreshold
      ? `Threshold crossed (γ = ${gammaDb} dB ≤ knee ${data.measuredThresholdKneeGammaDb} dB): phasor jitter hits ${data.phasorData.phaseJitterDegRms.toFixed(1)}° (${data.zeroCrossings.jitterRmsUs.toFixed(1)} μs zero-crossing jitter) and ${data.clickCount} 2π spikes crackle in audio.`
      : `Above measured knee (${data.measuredThresholdKneeGammaDb} dB); press Sweep γ or lower γ to watch zero-crossing jitter and 2π clicks erupt.`,
  ];

  const sliceLen = Math.min(480, data.timeAxisSec.length);

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Noise in FM"
      note="Trace FM and PM noise block by block from noisy channel & AM fading through Carson IF BPF, Hard Limiter (±Ac), Zonal BPF, and Discriminator/Phase Detector. Tune γ, Δf, carrier amplitude Ac, Limiter ON/OFF, or flip FM ↔ PM to observe parabolic f² vs flat noise and 2π threshold clicks."
      formulas={[
        {
          label: 'Pre & Post SNR (FM / PM)',
          tex: '\\text{SNR}_{\\text{pre}}=\\frac{A_c^2}{2 N_0 B_T},\\quad \\text{SNR}_{o,\\text{FM}}=\\frac{3 k_f^2 P_m A_c^2}{2 W^3 N_0},\\quad \\text{SNR}_{o,\\text{PM}}=\\frac{k_p^2 P_m A_c^2}{2 W N_0}',
        },
        {
          label: 'FOM & Noise PSD',
          tex: '\\text{FOM}_{\\text{FM}}=3D^2 P_m\\;(\\tfrac{3}{2}\\beta^2\\text{ tone}),\\quad \\text{FOM}_{\\text{PM}}=k_p^2 P_m,\\quad S_{n_o,\\text{FM}}(f)=\\frac{N_0 f^2}{A_c^2}',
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
                playingTarget={playingTarget}
                onTogglePlay={togglePlay}
                onAudioFileLoaded={(samples, fs, name) => {
                  setCustomAudioBuffer(samples);
                  setCustomSampleRate(fs);
                  setAudioFileName(name);
                }}
                audioFileName={audioFileName}
                freqMinHz={120}
                freqMaxHz={340}
              />

              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    FM/PM Noise &amp; Limiter Controls
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSweepingAc(false);
                        if (!sweepingGamma && gammaDb <= 4) setGammaDb(32);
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
                          <span>Stop γ</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" aria-hidden="true" />
                          <span>Sweep γ</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSweepingGamma(false);
                        setSweepingAc((v) => !v);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                        sweepingAc
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                      }`}
                    >
                      {sweepingAc ? (
                        <>
                          <Pause className="h-3 w-3" aria-hidden="true" />
                          <span>Stop Ac</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" aria-hidden="true" />
                          <span>Animate Ac</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Angle Mode FM vs PM */}
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'fm', label: 'FM (f² Noise)' },
                      { id: 'pm', label: 'PM (Flat Noise)' },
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

                {/* Hard Limiter Toggle */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setLimiterEnabled(true)}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      limiterEnabled
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    Limiter ON (±Ac)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLimiterEnabled(false)}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      !limiterEnabled
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    Bypass Limiter
                  </button>
                </div>

                {/* Quick Presets */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setGammaDb(28);
                      setPeakDevHz(1000);
                      setLimiterEnabled(true);
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    Quiet FM
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setGammaDb(data.measuredThresholdKneeGammaDb);
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    At Knee
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSweepingGamma(false);
                      setGammaDb(Math.max(4, data.measuredThresholdKneeGammaDb - 8));
                    }}
                    className="px-1.5 py-1 text-[11px] font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
                  >
                    Click Noise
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

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">
                      Peak Deviation Δf (β={data.beta.toFixed(2)})
                    </span>
                    <span className="font-mono tabular-nums font-medium">{peakDevHz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={150}
                    max={2000}
                    step={50}
                    value={peakDevHz}
                    onChange={(e) => setPeakDevHz(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Carrier Amplitude Ac (1/Ac² noise)</span>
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

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Channel AM Interference</span>
                    <span className="font-mono tabular-nums font-medium">{amInterferencePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={5}
                    value={amInterferencePct}
                    onChange={(e) => setAmInterferencePct(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <div className="text-[11px] font-mono text-[var(--text-muted)] bg-[var(--bg-surface-muted)] px-2.5 py-2 rounded border border-[var(--border-hairline)]">
                  IF CNR: {data.ifCnrDb.toFixed(1)} dB · Clicks: {data.clickCount} · σφ: {data.phasorData.phaseJitterDegRms.toFixed(1)}°
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <TheoryCurvePlot
                title={`${angleMode.toUpperCase()} Output SNR vs Input SNR γ (Measured Knee Marked)`}
                xLabel="Reference Input SNR γ (dB)"
                yLabel="Output SNR (dB)"
                xUnit="dB"
                yUnit="dB"
                xRange={[0, 36]}
                yRange={[minYCurve, maxYCurve]}
                series={[
                  {
                    label: `Measured ${angleMode.toUpperCase()} (β=${data.beta.toFixed(1)}, Ac=${carrierAmpV.toFixed(1)}V)`,
                    role: 'modulated',
                    x: data.sweepGammaDb,
                    y: data.sweepMeasuredSnrDb,
                  },
                  {
                    label: angleMode === 'fm' ? 'Theory (3/2)β²γ' : 'Theory (1/2)βp²γ',
                    role: 'theory',
                    x: data.sweepGammaDb,
                    y: data.sweepTheorySnrDb,
                    dashed: true,
                  },
                ]}
                kneeAnnotation={{
                  x: data.measuredThresholdKneeGammaDb,
                  y: kneeSnrY,
                  label: `Knee γ=${data.measuredThresholdKneeGammaDb} dB (CNR_IF=${data.measuredThresholdKneeIfCnrDb.toFixed(1)} dB)`,
                }}
                height={290}
                testId="fm-threshold-knee-curve"
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <SpectrumPlot
                  title={angleMode === 'fm' ? 'Parabolic Noise PSD (∝ f²)' : 'Flat PM Noise PSD (∝ 1)'}
                  freqHz={data.noiseSpecFreqHz}
                  traces={[
                    {
                      label: 'Measured Noise PSD',
                      role: 'noise',
                      magValues: data.measuredNoiseSpecMagV,
                    },
                    {
                      label: 'Theory ∝ f² Parabola',
                      role: 'theory',
                      magValues: data.parabolaTheoryMagV,
                      dashed: true,
                    },
                    {
                      label: 'Flat PM Ref',
                      role: 'carrier',
                      magValues: data.flatTheoryMagV,
                      dashed: true,
                    },
                  ]}
                  yLabelOverride="Noise Power Density"
                  yUnitLabel="V²"
                  maxFreqHz={Math.max(450, data.basebandBwHz * 1.35)}
                  height={255}
                  testId="fm-parabolic-noise-spectrum"
                />

                <TheoryCurvePlot
                  title="FoM vs Deviation Ratio D"
                  xLabel="Deviation Ratio D = Δf / W"
                  yLabel="F (linear scale)"
                  xUnit=""
                  yUnit="×"
                  xRange={[0, 3.25]}
                  yRange={[0, maxFomY]}
                  series={[
                    {
                      label: `Measured ${angleMode.toUpperCase()} F`,
                      role: 'recovered',
                      x: data.fomVsDAxis,
                      y: data.fomVsDMeasured,
                    },
                    {
                      label: angleMode === 'fm' ? 'Ideal FM F = 3D²·Pm' : 'Ideal PM F = D²·Pm',
                      role: 'theory',
                      x: data.fomVsDAxis,
                      y: data.fomVsDTheory,
                      dashed: true,
                    },
                    {
                      label: 'Baseband Ref (F = 1)',
                      role: 'noise',
                      x: data.fomVsDAxis,
                      y: data.fomBasebandRef,
                      dashed: true,
                    },
                  ]}
                  kneeAnnotation={{
                    x: Math.min(3.2, Math.max(0, data.devRatioD)),
                    y: Math.min(maxFomY * 0.92, data.fomLinearTheory),
                    label: `D=${data.devRatioD.toFixed(1)}, F=${data.fomLinearTheory.toFixed(1)}`,
                  }}
                  height={255}
                  testId="fm-fom-vs-d"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <PhasorPlot
                  title={`Carrier + Noise Phasor (${data.phasorData.phaseJitterDegRms.toFixed(1)}°)`}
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
                      label: 'Noise nc',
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
                  height={245}
                  testId="fm-noise-phasor"
                />

                <TimePlot
                  title={`RF Zero-Crossings (${data.zeroCrossings.jitterRmsUs.toFixed(1)} μs)`}
                  timeAxisSec={zeroCrossTimeSec}
                  traces={[
                    {
                      label: 'Clean TX',
                      role: 'theory',
                      samples: data.zeroCrossings.cleanWave,
                      dashed: true,
                    },
                    {
                      label: 'Noisy IF',
                      role: 'carrier',
                      samples: data.zeroCrossings.noisyWave,
                    },
                  ]}
                  height={245}
                  testId="fm-zero-crossings"
                />
              </div>

              <OriginalVsRecoveredPlot
                title={`${angleMode.toUpperCase()} Output ${
                  !limiterEnabled && amInterferencePct > 10
                    ? '(AM Fading Leaking — Limiter Bypassed!)'
                    : data.isBelowThreshold
                    ? '(2π Threshold Clicks Active!)'
                    : '(Clean Recovery)'
                }`}
                timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
                originalSamples={data.originalSamples.slice(0, sliceLen)}
                recoveredSamples={data.recoveredSamples.slice(0, sliceLen)}
                height={220}
                testId="fm-clicks-orig-vs-rec"
              />
            </div>
          </div>

          <BlockFlowExplorer
            title={`Stage-by-Stage ${angleMode.toUpperCase()} Noise Chain (TX → Channel & AM Fade → Carson IF BPF → Hard Limiter → Zonal BPF → Discriminator → LPF)`}
            subtitle="Inspect time waveforms, spectra, 3fc limiter harmonics, I/Q phase jitter, and 2π click impulses at every block."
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
