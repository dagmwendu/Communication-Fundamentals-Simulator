import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX, ArrowRight } from 'lucide-react';
import { SignalAudioEngine, type AudioListenTarget } from '../engine/audioEngine';
import type { EngineBlockConfig, GraphEvaluationResult, SignalWaveform } from '../engine/types';
import { SignalEngineClient } from '../engine/workerClient';
import { useSimulatorStore } from '../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from './PageTemplate';
import { PhasorPlot, SpectrumPlot, TimePlot, WaterfallPlot } from './plots';

const WAVEFORM_OPTIONS: Array<{ value: SignalWaveform; label: string }> = [
  { value: 'sinusoid', label: 'Sinusoid' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'sum-of-tones', label: 'Sum of tones' },
];

export function EngineDemoPage() {
  const params = useSimulatorStore((s) => s.engineDemo);
  const updateParams = useSimulatorStore((s) => s.updateEngineDemo);
  const resetPage = useSimulatorStore((s) => s.resetEngineDemo);

  const clientRef = useRef<SignalEngineClient | null>(null);
  const audioRef = useRef<SignalAudioEngine | null>(null);

  const [graphResult, setGraphResult] = useState<GraphEvaluationResult | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioTarget, setAudioTarget] = useState<AudioListenTarget>('processed');

  const blocks = useMemo<EngineBlockConfig[]>(() => {
    return [
      {
        id: 'source-stage',
        label: '1. Signal Source',
        type: 'source',
        role: 'message',
        params: {
          waveform: params.waveform,
          frequencyHz: params.frequencyHz,
          amplitudeV: params.amplitudeV,
          dcOffsetV: 0,
          dutyCycle: params.dutyCycle,
          symmetry: 0.5,
          tones: [
            { frequencyHz: params.frequencyHz, amplitudeV: params.amplitudeV * 0.7, phaseDeg: 0 },
            { frequencyHz: params.frequencyHz * 2, amplitudeV: params.amplitudeV * 0.35, phaseDeg: 30 },
          ],
        },
      },
      {
        id: 'channel-stage',
        label: '2. Attenuating & Noisy Channel',
        type: 'channel',
        role: 'modulated',
        attenuationDb: params.attenuationDb,
        noiseRmsV: params.noiseRmsV,
        seed: params.seed,
      },
    ];
  }, [params]);

  // Initialize worker client & audio engine once
  useEffect(() => {
    const client = new SignalEngineClient();
    const audio = new SignalAudioEngine();
    clientRef.current = client;
    audioRef.current = audio;

    const unsub = client.subscribe((res) => {
      setGraphResult(res);
    });

    return () => {
      unsub();
      client.dispose();
      audio.dispose();
      clientRef.current = null;
      audioRef.current = null;
    };
  }, []);

  // Push updated block-graph configuration whenever sliders or streaming state change
  useEffect(() => {
    clientRef.current?.configure(blocks, params.isStreaming);
    audioRef.current?.configure(blocks, audioTarget, 0.25);
  }, [blocks, params.isStreaming, audioTarget]);

  const handleToggleAudio = async (target: AudioListenTarget) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audioPlaying && audioTarget === target) {
      audio.pause();
      setAudioPlaying(false);
    } else {
      setAudioTarget(target);
      audio.configure(blocks, target, 0.25);
      const ok = await audio.play();
      setAudioPlaying(ok);
    }
  };

  const stage1 = graphResult?.stages[0];
  const stage2 = graphResult?.stages[1];

  // Theoretical analytical calculations (in V, W, Hz, dB)
  const attenLinear = Math.pow(10, -params.attenuationDb / 20);
  const theoreticalSourceRms =
    params.waveform === 'sinusoid'
      ? params.amplitudeV / Math.SQRT2
      : params.waveform === 'triangle'
      ? params.amplitudeV / Math.sqrt(3)
      : params.waveform === 'pulse'
      ? params.amplitudeV
      : Math.hypot(params.amplitudeV * 0.7, params.amplitudeV * 0.35) / Math.SQRT2;

  const theoreticalSignalOutRms = theoreticalSourceRms * attenLinear;
  const theoreticalTotalOutRms = Math.hypot(theoreticalSignalOutRms, params.noiseRmsV);
  const theoreticalSnrDb =
    params.noiseRmsV > 1e-6
      ? 20 * Math.log10(theoreticalSignalOutRms / params.noiseRmsV)
      : 120;

  const measuredSourceRms = stage1?.metrics.rmsV ?? 0;
  const measuredOutRms = stage2?.metrics.rmsV ?? 0;
  const measuredOutPeakFreq = stage2?.metrics.dominantFreqHz ?? 0;
  const measuredSnrDb = stage2?.metrics.snrDb ?? null;

  const rmsMatches =
    stage2 !== undefined &&
    Math.abs(measuredOutRms - theoreticalTotalOutRms) <= Math.max(0.03, theoreticalTotalOutRms * 0.05);
  const freqMatches =
    stage1 !== undefined &&
    Math.abs(stage1.metrics.dominantFreqHz - params.frequencyHz) <=
      (graphResult ? graphResult.sampleRateHz / graphResult.fftSize : 12);
  const snrMatches =
    measuredSnrDb !== null &&
    (params.noiseRmsV < 0.005 || Math.abs(measuredSnrDb - theoreticalSnrDb) <= 1.2);

  const readouts: ReadoutItem[] = [
    {
      id: 'source-freq',
      label: 'Dominant source frequency',
      measured: measuredOutPeakFreq.toFixed(1),
      formula: params.frequencyHz.toFixed(1),
      unit: 'Hz',
      definition: 'Peak FFT bin of source / channel output',
      matchesFormula: freqMatches,
    },
    {
      id: 'source-rms',
      label: 'Source RMS voltage',
      measured: measuredSourceRms.toFixed(3),
      formula: theoreticalSourceRms.toFixed(3),
      unit: 'V',
      definition: 'Normalized 1 Ω load power P = Vrms²',
      matchesFormula:
        stage1 !== undefined &&
        Math.abs(measuredSourceRms - theoreticalSourceRms) <= Math.max(0.02, theoreticalSourceRms * 0.04),
    },
    {
      id: 'channel-rms',
      label: 'Channel output RMS',
      measured: measuredOutRms.toFixed(3),
      formula: theoreticalTotalOutRms.toFixed(3),
      unit: 'V',
      definition: `After ${params.attenuationDb.toFixed(1)} dB attenuation + noise`,
      matchesFormula: rmsMatches,
      toleranceNote: 'Noise variance shifts finite frame',
    },
    {
      id: 'channel-snr',
      label: 'Channel output SNR',
      measured: measuredSnrDb !== null ? measuredSnrDb.toFixed(1) : '—',
      formula: params.noiseRmsV > 1e-6 ? theoreticalSnrDb.toFixed(1) : '∞',
      unit: 'dB',
      definition: 'Signal power Ps / noise power Pn across full band',
      matchesFormula: snrMatches,
      toleranceNote: 'Low sample SNR variance',
    },
  ];

  const observations = [
    `Raising frequency to ${params.frequencyHz} Hz shifts the spectral line rightward while the planner locks sample rate to ${graphResult?.sampleRateHz ?? 8192} Hz so no aliasing occurs.`,
    `Channel attenuation of ${params.attenuationDb.toFixed(1)} dB scales output amplitude by ${attenLinear.toFixed(3)}×, lowering signal power by ${(20 * Math.log10(1 / attenLinear)).toFixed(1)} dB.`,
    params.noiseRmsV > 0.005
      ? `White Gaussian noise (${params.noiseRmsV.toFixed(3)} V rms) raises the spectral floor across all frequencies, yielding ${measuredSnrDb?.toFixed(1) ?? '—'} dB SNR.`
      : 'Noise is zero; the channel spectrum remains clean down to the window sidelobe floor.',
  ];

  const emptyVec = useMemo(() => new Float32Array(1024), []);

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* Parameter & Audio Deck */}
      <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Signal & channel parameters
          </h2>
          <button
            type="button"
            onClick={() => updateParams({ isStreaming: !params.isStreaming })}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
          >
            {params.isStreaming ? (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Stream</span>
              </>
            )}
          </button>
        </div>

        {/* Waveform selector */}
        <div>
          <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Waveform
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {WAVEFORM_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => updateParams({ waveform: opt.value })}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  params.waveform === opt.value
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Sliders */}
        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Frequency</span>
            <span className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
              {params.frequencyHz} Hz
            </span>
          </div>
          <input
            type="range"
            min={50}
            max={1000}
            step={10}
            value={params.frequencyHz}
            onChange={(e) => updateParams({ frequencyHz: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Source amplitude</span>
            <span className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
              {params.amplitudeV.toFixed(2)} V
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={2.0}
            step={0.05}
            value={params.amplitudeV}
            onChange={(e) => updateParams({ amplitudeV: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        {params.waveform === 'pulse' && (
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Pulse duty cycle</span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
                {Math.round(params.dutyCycle * 100)} %
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={params.dutyCycle}
              onChange={(e) => updateParams({ dutyCycle: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        )}

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Channel attenuation</span>
            <span className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
              {params.attenuationDb.toFixed(1)} dB
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={20}
            step={0.5}
            value={params.attenuationDb}
            onChange={(e) => updateParams({ attenuationDb: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Channel noise RMS</span>
            <span className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
              {params.noiseRmsV.toFixed(3)} V
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={0.25}
            step={0.005}
            value={params.noiseRmsV}
            onChange={(e) => updateParams({ noiseRmsV: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        {/* Audio Playback Path */}
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            Audio monitor
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleToggleAudio('original')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors ${
                audioPlaying && audioTarget === 'original'
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
              }`}
            >
              {audioPlaying && audioTarget === 'original' ? (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Original</span>
            </button>
            <button
              type="button"
              onClick={() => handleToggleAudio('processed')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors ${
                audioPlaying && audioTarget === 'processed'
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
              }`}
            >
              {audioPlaying && audioTarget === 'processed' ? (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Channel out</span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Plots */}
      <div className="xl:col-span-8 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="Live Time Waveform (Source vs Channel)"
            timeAxisSec={stage1?.timeAxisSec ?? emptyVec}
            traces={[
              {
                label: 'Source m(t)',
                role: 'message',
                samples: stage1?.timeSamples ?? emptyVec,
              },
              {
                label: 'Channel out s(t)',
                role: 'modulated',
                samples: stage2?.timeSamples ?? emptyVec,
              },
            ]}
            yRangeV={[-2.4, 2.4]}
            testId="demo-time-plot"
          />
          <SpectrumPlot
            title="Live Amplitude Spectrum (Hz)"
            freqHz={stage1?.spectrumFreqHz ?? emptyVec}
            traces={[
              {
                label: 'Source |M(f)|',
                role: 'message',
                magValues: stage1?.spectrumMagV ?? emptyVec,
              },
              {
                label: 'Channel out |S(f)|',
                role: 'modulated',
                magValues: stage2?.spectrumMagV ?? emptyVec,
              },
            ]}
            maxFreqHz={Math.max(1500, params.frequencyHz * 3)}
            bandwidthBracketHz={[0, stage2?.metrics.bandwidth99Hz ?? params.frequencyHz]}
            annotations={[
              {
                x: params.frequencyHz,
                y: stage1?.metrics.dominantMagV ?? params.amplitudeV,
                label: `f0 = ${params.frequencyHz} Hz`,
              },
            ]}
            testId="demo-spectrum-plot"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PhasorPlot
            title="Rotating Signal Phasor"
            vectors={[
              {
                label: 'Source phasor',
                role: 'message',
                amplitudeV: params.amplitudeV,
                frequencyHz: params.frequencyHz,
                phaseRad: 0,
              },
              {
                label: 'Attenuated phasor',
                role: 'modulated',
                amplitudeV: params.amplitudeV * attenLinear,
                frequencyHz: params.frequencyHz,
                phaseRad: -0.35,
              },
            ]}
            maxRadiusV={2.2}
            animate={params.isStreaming}
            testId="demo-phasor-plot"
          />
          <WaterfallPlot
            title="WebGL Spectrogram Waterfall"
            freqHz={stage2?.spectrumFreqHz ?? emptyVec}
            spectrumDbFS={stage2?.spectrumDbFS ?? emptyVec}
            maxFreqHz={Math.max(1500, params.frequencyHz * 3)}
            testId="demo-waterfall-plot"
          />
        </div>
      </div>
    </div>
  );

  const chainSection = (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Stage-by-stage block chain
        </h2>
        <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
          Sample rate: {graphResult?.sampleRateHz ?? 8192} Hz
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {graphResult?.stages.map((st, idx) => (
          <div
            key={st.blockId}
            className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <span>{st.label}</span>
                {idx === 0 && (
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                )}
              </div>
              <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                {st.metrics.rmsV.toFixed(3)} V rms · {st.metrics.powerDbm50Ohm.toFixed(1)} dBm
              </span>
            </div>
            <TimePlot
              title={`${st.label} — Time`}
              timeAxisSec={st.timeAxisSec}
              traces={[{ label: st.label, role: st.role, samples: st.timeSamples }]}
              height={190}
              showLegend={false}
            />
            <SpectrumPlot
              title={`${st.label} — Spectrum`}
              freqHz={st.spectrumFreqHz}
              traces={[{ label: st.label, role: st.role, magValues: st.spectrumMagV }]}
              maxFreqHz={Math.max(1500, params.frequencyHz * 3)}
              height={190}
              showLegend={false}
            />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Signal engine sandbox"
      title="Live two-block signal streaming demo"
      note="A Web Worker block-graph streams a continuous signal source through an attenuating, noisy channel at 60 fps. Adjust parameters to watch time waveforms, spectra, and stage metrics update immediately."
      formulas={[
        { label: 'Source', tex: 'x(t) = A \\sin(2\\pi f_0 t)' },
        { label: 'Channel', tex: 'y(t) = 10^{-\\alpha/20} x(t) + n(t)' },
        { label: 'SNR', tex: '\\mathrm{SNR}_{\\mathrm{dB}} = 10\\log_{10}\\!\\left(\\frac{P_s}{P_n}\\right)' },
      ]}
      visualsAndControls={visualsAndControls}
      chainSection={chainSection}
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
