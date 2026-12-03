import { useEffect, useMemo, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { SignalAudioEngine, type AudioListenTarget } from '../../engine/audioEngine';
import { fillGaussianNoise, planSampleRateHz, synthesizeSource } from '../../engine/dsp';
import {
  applyFrequencyDomainFilter,
  computeChannelSnrLinear,
  computeSamplePowerW,
  computeShannonCapacityBps,
  measureBandwidthFromSpectrum,
  type BandwidthDefinition,
} from '../../engine/fundamentals';
import type { EngineBlockConfig, SignalWaveform } from '../../engine/types';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { OriginalVsRecoveredPlot, SpectrumPlot, TheoryCurvePlot } from '../plots';
import { computeOneSidedSpectrum } from '../../engine/dsp';

interface ChainBlockInfo {
  id: string;
  label: string;
  explanation: string;
  role: SignalRole;
}

const CHAIN_BLOCKS: ChainBlockInfo[] = [
  {
    id: 'source',
    label: 'Source',
    explanation: 'Generates the physical information (voice, sensor, or test waveform) to communicate.',
    role: 'message',
  },
  {
    id: 'transducer',
    label: 'Input Transducer',
    explanation: 'Converts physical sound or motion into an electrical baseband message voltage m(t).',
    role: 'message',
  },
  {
    id: 'transmitter',
    label: 'Transmitter',
    explanation: 'Amplifies and conditions m(t) to launch power Pt matched to the transmission medium.',
    role: 'carrier',
  },
  {
    id: 'channel',
    label: 'Channel',
    explanation: 'Imposes bandwidth limit B, path attenuation, and additive thermal noise N0 B.',
    role: 'noise',
  },
  {
    id: 'receiver',
    label: 'Receiver',
    explanation: 'Filters out-of-band noise and restores signal level to recover m̂(t).',
    role: 'recovered',
  },
  {
    id: 'destination',
    label: 'Destination',
    explanation: 'Converts the recovered electrical signal back for the end listener or display.',
    role: 'recovered',
  },
];

function LinkThumbnail({
  samples,
  role,
  animatePhase,
}: {
  samples: Float32Array;
  role: SignalRole;
  animatePhase: number;
}) {
  const theme = useSimulatorStore((s) => s.theme);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const palette = getPlotPalette(theme);
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const len = samples.length;
    let peak = 0.25;
    for (let i = 0; i < len; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }

    ctx.strokeStyle = palette[role];
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const viewCount = Math.min(len, 180);
    const offset = Math.floor(animatePhase) % Math.max(1, len - viewCount);
    for (let i = 0; i < viewCount; i++) {
      const x = (i / (viewCount - 1)) * w;
      const y = h / 2 - (samples[(offset + i) % len] / (peak * 1.2)) * (h * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, [samples, role, theme, animatePhase]);

  return (
    <canvas
      ref={canvasRef}
      width={88}
      height={34}
      className="w-20 h-8 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] shrink-0"
    />
  );
}

export function CommunicationSystemPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [waveform, setWaveform] = useState<SignalWaveform>('sum-of-tones');
  const [freqHz, setFreqHz] = useState(250);
  const [bandwidthHz, setBandwidthHz] = useState(1200);
  const [txPowerW, setTxPowerW] = useState(2.0);
  const [noisePsdMilliW, setNoisePsdMilliW] = useState(0.25); // mW / Hz
  const [bwDef, setBwDef] = useState<BandwidthDefinition>('99pct');
  const [selectedBlockId, setSelectedBlockId] = useState<string>('channel');
  const [animStep, setAnimStep] = useState(0);

  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioTarget, setAudioTarget] = useState<AudioListenTarget>('processed');
  const audioRef = useRef<SignalAudioEngine | null>(null);

  const handleReset = () => {
    setWaveform('sum-of-tones');
    setFreqHz(250);
    setBandwidthHz(1200);
    setTxPowerW(2.0);
    setNoisePsdMilliW(0.25);
    setBwDef('99pct');
    setSelectedBlockId('channel');
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (now - last > 33) {
        setAnimStep((s) => (s + 2) % 512);
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const simData = useMemo(() => {
    const n = 1024;
    const sampleRateHz = planSampleRateHz(Math.max(freqHz * 3, bandwidthHz * 2), 8, 8192);
    const timeAxisSec = new Float32Array(n);
    for (let i = 0; i < n; i++) timeAxisSec[i] = i / sampleRateHz;

    // 1. Source / Transducer baseband message normalized to unit RMS
    const rawMsg = new Float32Array(n);
    synthesizeSource(
      rawMsg,
      sampleRateHz,
      {
        waveform,
        frequencyHz: freqHz,
        amplitudeV: 1.0,
        dcOffsetV: 0,
        dutyCycle: 0.4,
        symmetry: 0.5,
        tones: [
          { frequencyHz: freqHz, amplitudeV: 0.85, phaseDeg: 0 },
          { frequencyHz: freqHz * 2.2, amplitudeV: 0.45, phaseDeg: 25 },
        ],
      },
      0,
    );
    const rawPower = Math.max(1e-6, computeSamplePowerW(rawMsg));
    const normScale = Math.sqrt(1 / rawPower);
    const messageSamples = new Float32Array(n);
    for (let i = 0; i < n; i++) messageSamples[i] = rawMsg[i] * normScale;

    // 2. Transmitter scales to sqrt(txPowerW)
    const txGain = Math.sqrt(txPowerW);
    const txSamples = new Float32Array(n);
    for (let i = 0; i < n; i++) txSamples[i] = messageSamples[i] * txGain;

    // 3. Channel applies bandwidth filter B and adds white noise N0*B
    const filteredTx = applyFrequencyDomainFilter(txSamples, sampleRateHz, (f) => {
      const r = Math.abs(f) / Math.max(100, bandwidthHz);
      const mag = 1 / Math.sqrt(1 + Math.pow(r, 8));
      return { re: mag, im: 0 };
    });

    const n0WPerHz = noisePsdMilliW * 1e-3;
    // Scale noise variance over full Nyquist band so in-band power = N0 * B
    const fullBandNoiseRms = Math.sqrt(Math.max(1e-12, n0WPerHz * (sampleRateHz / 2)));
    const whiteNoise = new Float32Array(n);
    fillGaussianNoise(whiteNoise, fullBandNoiseRms, 404, 1);

    const channelOut = new Float32Array(n);
    for (let i = 0; i < n; i++) channelOut[i] = filteredTx[i] + whiteNoise[i];

    // 4. Receiver band-limits to B and normalizes amplitude back to message scale
    const rxFiltered = applyFrequencyDomainFilter(channelOut, sampleRateHz, (f) => {
      const r = Math.abs(f) / Math.max(100, bandwidthHz);
      const mag = 1 / Math.sqrt(1 + Math.pow(r, 8));
      return { re: mag, im: 0 };
    });
    const rxNoiseOnly = applyFrequencyDomainFilter(whiteNoise, sampleRateHz, (f) => {
      const r = Math.abs(f) / Math.max(100, bandwidthHz);
      const mag = 1 / Math.sqrt(1 + Math.pow(r, 8));
      return { re: mag, im: 0 };
    });

    const recoveredSamples = new Float32Array(n);
    for (let i = 0; i < n; i++) recoveredSamples[i] = rxFiltered[i] / txGain;

    // Spectra
    const bins = n >> 1;
    const specFreq = new Float32Array(bins);
    const msgMag = new Float32Array(bins);
    const recMag = new Float32Array(bins);
    const dbScratch = new Float32Array(bins);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeOneSidedSpectrum(messageSamples, sampleRateHz, specFreq, msgMag, dbScratch, wRe, wIm);
    computeOneSidedSpectrum(recoveredSamples, sampleRateHz, specFreq, recMag, dbScratch, wRe, wIm);

    const sigPassPower = computeSamplePowerW(filteredTx);
    const noiseInBandPower = Math.max(1e-12, computeSamplePowerW(rxNoiseOnly));
    const measuredSnrLin = sigPassPower / noiseInBandPower;
    const measuredSnrDb = 10 * Math.log10(measuredSnrLin);

    const theorySnrLin = computeChannelSnrLinear(txPowerW, n0WPerHz, bandwidthHz);
    const theorySnrDb = 10 * Math.log10(Math.max(1e-12, theorySnrLin));
    const capacityKbps = computeShannonCapacityBps(bandwidthHz, theorySnrLin) / 1000;
    const measuredCapacityKbps = computeShannonCapacityBps(bandwidthHz, measuredSnrLin) / 1000;
    const occupiedBwHz = measureBandwidthFromSpectrum(specFreq, recMag, bwDef);

    // Capacity vs Bandwidth curve
    const bwAxis: number[] = [];
    const capCurveKbps: number[] = [];
    const asympCapKbps: number[] = [];
    const cInfKbps = (txPowerW / (Math.max(1e-9, n0WPerHz) * Math.LN2)) / 1000;
    for (let b = 100; b <= 5000; b += 150) {
      bwAxis.push(b);
      const s = computeChannelSnrLinear(txPowerW, n0WPerHz, b);
      capCurveKbps.push(computeShannonCapacityBps(b, s) / 1000);
      asympCapKbps.push(cInfKbps);
    }

    return {
      sampleRateHz,
      timeAxisSec,
      messageSamples,
      txSamples,
      channelOut,
      recoveredSamples,
      specFreq,
      msgMag,
      recMag,
      measuredSnrDb,
      theorySnrDb,
      capacityKbps,
      measuredCapacityKbps,
      occupiedBwHz,
      bwAxis,
      capCurveKbps,
      asympCapKbps,
      cInfKbps,
    };
  }, [waveform, freqHz, bandwidthHz, txPowerW, noisePsdMilliW, bwDef]);

  // Audio playback
  const audioBlocks = useMemo<EngineBlockConfig[]>(() => {
    const n0WPerHz = noisePsdMilliW * 1e-3;
    const noiseRms = Math.sqrt(Math.max(0, n0WPerHz * bandwidthHz));
    const attenDb = Math.max(0, 10 * Math.log10(2 / Math.max(0.05, txPowerW)));
    return [
      {
        id: 'comm-src',
        label: 'Source',
        type: 'source',
        role: 'message',
        params: {
          waveform,
          frequencyHz: freqHz,
          amplitudeV: 0.9,
          dcOffsetV: 0,
          dutyCycle: 0.4,
          symmetry: 0.5,
          tones: [
            { frequencyHz: freqHz, amplitudeV: 0.7, phaseDeg: 0 },
            { frequencyHz: freqHz * 2.2, amplitudeV: 0.35, phaseDeg: 25 },
          ],
        },
      },
      {
        id: 'comm-ch',
        label: 'Channel',
        type: 'channel',
        role: 'recovered',
        attenuationDb: attenDb,
        noiseRmsV: noiseRms * 0.25,
        seed: 404,
      },
    ];
  }, [waveform, freqHz, txPowerW, noisePsdMilliW, bandwidthHz]);

  useEffect(() => {
    const engine = new SignalAudioEngine();
    audioRef.current = engine;
    return () => {
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    audioRef.current?.configure(audioBlocks, audioTarget, 0.25);
  }, [audioBlocks, audioTarget]);

  const toggleAudio = async (target: AudioListenTarget) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audioPlaying && audioTarget === target) {
      audio.pause();
      setAudioPlaying(false);
    } else {
      setAudioTarget(target);
      audio.configure(audioBlocks, target, 0.25);
      const ok = await audio.play();
      setAudioPlaying(ok);
    }
  };

  const selectedBlock = CHAIN_BLOCKS.find((b) => b.id === selectedBlockId) ?? CHAIN_BLOCKS[3];
  const blockSamplesMap: Record<string, Float32Array> = {
    source: simData.messageSamples,
    transducer: simData.messageSamples,
    transmitter: simData.txSamples,
    channel: simData.channelOut,
    receiver: simData.recoveredSamples,
    destination: simData.recoveredSamples,
  };

  const readouts: ReadoutItem[] = [
    {
      id: 'snr',
      label: 'In-band Channel SNR',
      measured: simData.measuredSnrDb.toFixed(1),
      formula: simData.theorySnrDb.toFixed(1),
      unit: 'dB',
      definition: `Ps / (N0 · B) over B = ${bandwidthHz} Hz`,
      matchesFormula: Math.abs(simData.measuredSnrDb - simData.theorySnrDb) <= 1.5,
      toleranceNote: 'Bandlimiting trims harmonic power',
    },
    {
      id: 'capacity',
      label: 'Shannon Channel Limit C',
      measured: simData.measuredCapacityKbps.toFixed(2),
      formula: simData.capacityKbps.toFixed(2),
      unit: 'kbps',
      definition: 'C = B log2(1 + SNR)',
      matchesFormula:
        Math.abs(simData.measuredCapacityKbps - simData.capacityKbps) <=
        Math.max(0.25, simData.capacityKbps * 0.08),
      toleranceNote: 'Follows measured in-band SNR',
    },
    {
      id: 'bw',
      label: `Recovered Signal BW (${bwDef})`,
      measured: simData.occupiedBwHz.toFixed(0),
      formula: Math.min(bandwidthHz, freqHz * 2.2).toFixed(0),
      unit: 'Hz',
      definition: 'Controlled by channel filter cutoff',
      matchesFormula: null,
    },
    {
      id: 'tx-power',
      label: 'Transmit Power Pt',
      measured: computeSamplePowerW(simData.txSamples).toFixed(2),
      formula: txPowerW.toFixed(2),
      unit: 'W',
      definition: 'Normalized 1 Ω load average power',
      matchesFormula: Math.abs(computeSamplePowerW(simData.txSamples) - txPowerW) < 0.05,
    },
  ];

  const observations = [
    freqHz * 2.2 > bandwidthHz
      ? `Channel bandwidth (${bandwidthHz} Hz) clips the upper message harmonic at ${Math.round(freqHz * 2.2)} Hz, distorting the recovered waveform.`
      : `Channel bandwidth (${bandwidthHz} Hz) passes the message spectrum cleanly, preserving waveform shape.`,
    `At fixed transmit power Pt = ${txPowerW.toFixed(1)} W and N0 = ${noisePsdMilliW.toFixed(2)} mW/Hz, widening B lowers SNR but approaches the Shannon limit of ${simData.cInfKbps.toFixed(1)} kbps.`,
    `Increasing transmit power lifts SNR directly above the noise floor N0·B = ${(noisePsdMilliW * 1e-3 * bandwidthHz).toFixed(3)} W.`,
  ];

  const visualsAndControls = (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Controls */}
        <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            System trade-off sliders
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">Source signal</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(['sum-of-tones', 'sinusoid', 'triangle', 'pulse'] as SignalWaveform[]).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWaveform(w)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    waveform === w
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {w === 'sum-of-tones' ? 'Two tones' : w.charAt(0).toUpperCase() + w.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Message frequency f0</span>
              <span className="font-mono tabular-nums font-medium">{freqHz} Hz</span>
            </div>
            <input
              type="range"
              min={100}
              max={900}
              step={25}
              value={freqHz}
              onChange={(e) => setFreqHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel bandwidth B</span>
              <span className="font-mono tabular-nums font-medium">{bandwidthHz} Hz</span>
            </div>
            <input
              type="range"
              min={200}
              max={4000}
              step={50}
              value={bandwidthHz}
              onChange={(e) => setBandwidthHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Transmit power Pt</span>
              <span className="font-mono tabular-nums font-medium">{txPowerW.toFixed(1)} W</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={8.0}
              step={0.2}
              value={txPowerW}
              onChange={(e) => setTxPowerW(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Noise density N0</span>
              <span className="font-mono tabular-nums font-medium">{noisePsdMilliW.toFixed(2)} mW/Hz</span>
            </div>
            <input
              type="range"
              min={0.02}
              max={1.2}
              step={0.02}
              value={noisePsdMilliW}
              onChange={(e) => setNoisePsdMilliW(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">Bandwidth definition</span>
            <div className="grid grid-cols-4 gap-1">
              {(['3dB', 'null-to-null', '90pct', '99pct'] as BandwidthDefinition[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setBwDef(d)}
                  className={`px-1.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                    bwDef === d
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {d === 'null-to-null' ? 'Null' : d === '90pct' ? '90%' : d === '99pct' ? '99%' : '3 dB'}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => toggleAudio('original')}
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
              <span>Play original</span>
            </button>
            <button
              type="button"
              onClick={() => toggleAudio('processed')}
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
              <span>Play recovered</span>
            </button>
          </div>
        </div>

        {/* Plots */}
        <div className="xl:col-span-8 space-y-4">
          <OriginalVsRecoveredPlot
            title="Message Recovery Through Band-Limited Noisy Channel"
            timeAxisSec={simData.timeAxisSec}
            originalSamples={simData.messageSamples}
            recoveredSamples={simData.recoveredSamples}
            height={235}
          />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SpectrumPlot
              title="Original vs Recovered Spectrum"
              freqHz={simData.specFreq}
              traces={[
                { label: 'Original |M(f)|', role: 'message', magValues: simData.msgMag },
                { label: 'Recovered |M̂(f)|', role: 'recovered', magValues: simData.recMag },
              ]}
              maxFreqHz={4500}
              bandwidthBracketHz={[0, simData.occupiedBwHz]}
              height={240}
            />
            <TheoryCurvePlot
              title="Shannon Capacity Limit C vs Bandwidth B"
              xLabel="Bandwidth B (Hz)"
              yLabel="Capacity C (kbps)"
              xUnit="Hz"
              yUnit="kbps"
              series={[
                { label: 'C = B log2(1 + Pt / N0B)', role: 'modulated', x: simData.bwAxis, y: simData.capCurveKbps },
                { label: 'Power-limited ceiling', role: 'theory', x: simData.bwAxis, y: simData.asympCapKbps, dashed: true },
              ]}
              xRange={[100, 5000]}
              yRange={[0, Math.ceil(simData.cInfKbps * 1.25)]}
              kneeAnnotation={{
                x: bandwidthHz,
                y: simData.capacityKbps,
                label: `Operating: ${simData.capacityKbps.toFixed(1)} kbps`,
              }}
              height={240}
            />
          </div>
        </div>
      </div>
    </div>
  );

  const chainSection = (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Animated analog communication chain (click any block)
        </h2>
        <span className="text-xs text-[var(--text-muted)]">
          Live waveform thumbnails on every link
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 overflow-x-auto pb-1">
        {CHAIN_BLOCKS.map((blk, idx) => {
          const active = blk.id === selectedBlockId;
          return (
            <div key={blk.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedBlockId(blk.id)}
                className={`px-3.5 py-2.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] shadow-sm'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/50'
                }`}
              >
                {blk.label}
              </button>
              {idx < CHAIN_BLOCKS.length - 1 && (
                <LinkThumbnail
                  samples={blockSamplesMap[blk.id]}
                  role={blk.role}
                  animatePhase={animStep}
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-4 py-3 text-sm text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]">{selectedBlock.label}: </span>
        {selectedBlock.explanation}
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="The communication system"
      note="A source and transducer produce a message, a transmitter launches it over a noisy, band-limited channel, and a receiver restores it at the destination. Bandwidth, transmit power, and noise jointly bound capacity and recovered quality."
      formulas={[
        { label: 'SNR', tex: '\\mathrm{SNR} = \\frac{P_s}{N_0 B}' },
        { label: 'Capacity', tex: 'C = B \\log_2(1 + \\mathrm{SNR})' },
      ]}
      visualsAndControls={visualsAndControls}
      chainSection={chainSection}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
