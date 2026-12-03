import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload, Volume2, VolumeX } from 'lucide-react';
import {
  evaluateFmStereoReceiverChain,
  type StereoProgramPreset,
} from '../../engine/receivers';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { SpectrumPlot, TheoryCurvePlot, TimePlot } from '../plots';
import { SignalChainSection } from '../am/SignalChainSection';

const DEFAULTS = {
  stereoPreset: 'stereo-tones' as StereoProgramPreset,
  leftFreqHz: 950,
  rightFreqHz: 1900,
  leftAmpV: 1.0,
  rightAmpV: 1.0,
  dialFreqMhz: 98.5,
  ifBandwidthHz: 145000,
  stereoEnabled: true,
  deemphasisUs: 75 as 0 | 50 | 75,
  pilotPhaseErrorDeg: 0,
  noiseRmsV: 0.04,
};

type AudioListenMode = 'stereo' | 'mono' | 'left' | 'right' | null;

const PRESET_OPTIONS: Array<{ id: StereoProgramPreset; label: string }> = [
  { id: 'stereo-tones', label: 'Stereo tones' },
  { id: 'left-only', label: 'Left only' },
  { id: 'right-only', label: 'Right only' },
  { id: 'out-of-phase', label: 'Out-of-phase (L = −R)' },
  { id: 'audio-chord', label: 'Chord / Audio' },
];

export function FmBroadcastReceiverStereoPage() {
  const [stereoPreset, setStereoPreset] = useState<StereoProgramPreset>(DEFAULTS.stereoPreset);
  const [leftFreqHz, setLeftFreqHz] = useState(DEFAULTS.leftFreqHz);
  const [rightFreqHz, setRightFreqHz] = useState(DEFAULTS.rightFreqHz);
  const [dialFreqMhz, setDialFreqMhz] = useState(DEFAULTS.dialFreqMhz);
  const [ifBandwidthHz, setIfBandwidthHz] = useState(DEFAULTS.ifBandwidthHz);
  const [stereoEnabled, setStereoEnabled] = useState(DEFAULTS.stereoEnabled);
  const [deemphasisUs, setDeemphasisUs] = useState<0 | 50 | 75>(DEFAULTS.deemphasisUs);
  const [pilotPhaseErrorDeg, setPilotPhaseErrorDeg] = useState(DEFAULTS.pilotPhaseErrorDeg);
  const [noiseRmsV, setNoiseRmsV] = useState(DEFAULTS.noiseRmsV);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    name: string;
  } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Stereo Web Audio preview
  const [listenMode, setListenMode] = useState<AudioListenMode>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSrcRef = useRef<AudioBufferSourceNode | null>(null);

  const stopAudio = useCallback(() => {
    try {
      audioSrcRef.current?.stop();
    } catch {
      // ignore if already stopped
    }
    audioSrcRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setListenMode(null);
  }, []);

  useEffect(() => stopAudio, [stopAudio]);

  const simData = useMemo(
    () =>
      evaluateFmStereoReceiverChain({
        stereoPreset,
        leftFreqHz,
        rightFreqHz,
        leftAmpV: DEFAULTS.leftAmpV,
        rightAmpV: DEFAULTS.rightAmpV,
        dialFreqMhz,
        ifBandwidthHz,
        stereoEnabled,
        deemphasisUs,
        pilotPhaseErrorDeg,
        noiseRmsV,
        customAudioSamples: customAudio?.samples ?? null,
      }),
    [
      stereoPreset,
      leftFreqHz,
      rightFreqHz,
      dialFreqMhz,
      ifBandwidthHz,
      stereoEnabled,
      deemphasisUs,
      pilotPhaseErrorDeg,
      noiseRmsV,
      customAudio,
    ],
  );

  const toggleListen = (mode: Exclude<AudioListenMode, null>) => {
    if (listenMode === mode) {
      stopAudio();
      return;
    }
    stopAudio();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const sr = 48000;
      const durSec = 2.0;
      const frames = Math.floor(sr * durSec);
      const buf = ctx.createBuffer(2, frames, sr);
      const chL = buf.getChannelData(0);
      const chR = buf.getChannelData(1);

      // Model real recovered separation & extra stereo noise in audible playback
      const sepLin = stereoEnabled ? Math.cos((pilotPhaseErrorDeg * Math.PI) / 180) : 0;
      const sameWeight = stereoEnabled ? 0.5 * (1 + sepLin) : 0.5;
      const crossWeight = stereoEnabled ? 0.5 * (1 - sepLin) : 0.5;
      const monoNoiseScale = noiseRmsV * 0.16;
      const stereoNoiseScale = noiseRmsV * 0.72; // audible extra noise in stereo!

      for (let i = 0; i < frames; i++) {
        const t = i / sr;
        let rawL = 0;
        let rawR = 0;
        if (stereoPreset === 'left-only') {
          rawL = Math.cos(2 * Math.PI * leftFreqHz * t);
        } else if (stereoPreset === 'right-only') {
          rawR = Math.cos(2 * Math.PI * rightFreqHz * t);
        } else if (stereoPreset === 'out-of-phase') {
          rawL = Math.cos(2 * Math.PI * leftFreqHz * t);
          rawR = -rawL;
        } else if (stereoPreset === 'audio-chord') {
          rawL =
            0.65 * Math.cos(2 * Math.PI * leftFreqHz * t) +
            0.35 * Math.cos(2 * Math.PI * leftFreqHz * 1.5 * t);
          rawR =
            0.65 * Math.cos(2 * Math.PI * rightFreqHz * t) +
            0.35 * Math.cos(2 * Math.PI * rightFreqHz * 2.0 * t);
        } else {
          rawL = Math.cos(2 * Math.PI * leftFreqHz * t);
          rawR = Math.cos(2 * Math.PI * rightFreqHz * t);
        }

        const nM = (Math.random() * 2 - 1) * monoNoiseScale;
        const nS = (Math.random() * 2 - 1) * stereoNoiseScale;
        const recL = sameWeight * rawL + crossWeight * rawR + (stereoEnabled ? nS : nM);
        const recR = sameWeight * rawR + crossWeight * rawL + (stereoEnabled ? -nS : nM);
        const mono = 0.5 * (rawL + rawR) + nM;

        if (mode === 'mono') {
          chL[i] = mono * 0.22;
          chR[i] = mono * 0.22;
        } else if (mode === 'left') {
          chL[i] = recL * 0.22;
          chR[i] = recL * 0.22;
        } else if (mode === 'right') {
          chL[i] = recR * 0.22;
          chR[i] = recR * 0.22;
        } else {
          chL[i] = recL * 0.22;
          chR[i] = recR * 0.22;
        }
      }

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(ctx.destination);
      src.start();
      audioCtxRef.current = ctx;
      audioSrcRef.current = src;
      setListenMode(mode);
    } catch {
      stopAudio();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    try {
      const buf = await file.arrayBuffer();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(buf);
      const ch0 = decoded.getChannelData(0);
      const sliced = new Float32Array(ch0.slice(0, Math.min(ch0.length, decoded.sampleRate * 10)));
      await ctx.close();
      setCustomAudio({ samples: sliced, name: file.name });
      setStereoPreset('audio-chord');
    } catch {
      setUploadError('Could not decode audio file.');
    }
  };

  const handleReset = () => {
    stopAudio();
    setStereoPreset(DEFAULTS.stereoPreset);
    setLeftFreqHz(DEFAULTS.leftFreqHz);
    setRightFreqHz(DEFAULTS.rightFreqHz);
    setDialFreqMhz(DEFAULTS.dialFreqMhz);
    setIfBandwidthHz(DEFAULTS.ifBandwidthHz);
    setStereoEnabled(DEFAULTS.stereoEnabled);
    setDeemphasisUs(DEFAULTS.deemphasisUs);
    setPilotPhaseErrorDeg(DEFAULTS.pilotPhaseErrorDeg);
    setNoiseRmsV(DEFAULTS.noiseRmsV);
    setCustomAudio(null);
    setUploadError(null);
  };

  // Interior steady window (skipping FFT wraparound edges) for crisp Left/Right waveform plots
  const sliceStart = 500;
  const sliceEnd = 3400;
  const windowTime = useMemo(
    () => simData.timeAxisSec.slice(sliceStart, sliceEnd),
    [simData.timeAxisSec],
  );
  const leftTrueWin = useMemo(
    () => simData.leftTrue.slice(sliceStart, sliceEnd),
    [simData.leftTrue],
  );
  const leftRecWin = useMemo(
    () => simData.leftRecovered.slice(sliceStart, sliceEnd),
    [simData.leftRecovered],
  );
  const rightTrueWin = useMemo(
    () => simData.rightTrue.slice(sliceStart, sliceEnd),
    [simData.rightTrue],
  );
  const rightRecWin = useMemo(
    () => simData.rightRecovered.slice(sliceStart, sliceEnd),
    [simData.rightRecovered],
  );

  const formulaLoMhz = dialFreqMhz + 10.7;
  const formulaImgMhz = dialFreqMhz + 21.4;

  const readouts: ReadoutItem[] = [
    {
      id: 'fm-tuned-fc',
      label: 'Tuned Frequency (FM Dial)',
      measured: `${simData.dialFreqMhz.toFixed(1)}`,
      formula: `${dialFreqMhz.toFixed(1)} (LO ${formulaLoMhz.toFixed(1)})`,
      unit: 'MHz',
      definition: `High-side LO = fc + 10.7 MHz (sim RF ${(simData.simCarrierHz / 1000).toFixed(1)} kHz -> IF 85.5 kHz)`,
      matchesFormula: Math.abs(simData.broadcastLoMhz - formulaLoMhz) < 0.05,
    },
    {
      id: 'fm-image-freq',
      label: 'Image Frequency',
      measured: `${simData.broadcastImageMhz.toFixed(1)}`,
      formula: `${formulaImgMhz.toFixed(1)}`,
      unit: 'MHz',
      definition: 'f_img = fc + 2·10.7 MHz = fc + 21.4 MHz (outside 88–108 MHz FM band)',
      matchesFormula: Math.abs(simData.broadcastImageMhz - formulaImgMhz) < 0.05,
    },
    {
      id: 'fm-if-bw',
      label: 'Bandwidth at the IF',
      measured: `${(ifBandwidthHz / 1000).toFixed(0)} kHz`,
      formula: '150 kHz Carson',
      unit: '',
      definition: '10.7 MHz IF bandpass passes full 53 kHz MPX deviation sidebands',
      matchesFormula: ifBandwidthHz >= 115000,
      toleranceNote: 'Narrow IF (<115 kHz) clips 38 kHz L−R sidebands',
    },
    {
      id: 'fm-out-snr',
      label: 'Output SNR (Mono vs Stereo)',
      measured: `${simData.activeOutputSnrDb.toFixed(1)} dB`,
      formula: `Mono ${simData.monoOutputSnrDb.toFixed(1)} / Sep ${simData.channelSeparationDb.toFixed(1)}`,
      unit: 'dB',
      definition: `Stereo brings ~${simData.stereoNoisePenaltyDb.toFixed(1)} dB extra noise over mono; separation = ${simData.channelSeparationDb.toFixed(1)} dB`,
      matchesFormula: Math.abs(simData.channelSeparationDb - simData.formulaSeparationDb) < 5.5,
      toleranceNote: '23–53 kHz subcarrier sits in higher parabolic FM noise density',
    },
  ];

  const observations = [
    `The discriminator recovers the full FM stereo multiplex: L+R (0–15 kHz), the 19 kHz pilot tone for synchronization, and L−R DSB-SC centered at 38 kHz.`,
    stereoEnabled
      ? `At pilot phase error Δφ = ${pilotPhaseErrorDeg}°, recovered Left and Right achieve ${simData.channelSeparationDb.toFixed(1)} dB channel separation (drops sharply if Δφ drifts or IF is too narrow).`
      : `Mono mode outputs only L+R (0 dB stereo separation) and cuts out the noisy 23–53 kHz region, avoiding the ~${simData.stereoNoisePenaltyDb.toFixed(1)} dB stereo noise penalty.`,
    `Because discriminator noise rises linearly with frequency (f² in power), demodulating L−R at 23–53 kHz brings roughly ${simData.stereoNoisePenaltyDb.toFixed(1)} dB more noise than L+R mono; ${deemphasisUs > 0 ? `${deemphasisUs} µs de-emphasis` : 'flat bypass'} shapes the high-frequency hiss.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 space-y-4">
        {/* Stereo Program Source Card */}
        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Stereo program source (L &amp; R)
            </h2>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              <span>{customAudio ? 'Replace' : 'Audio file'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStereoPreset(opt.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  stereoPreset === opt.id
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {customAudio && (
            <div className="text-[11px] font-mono text-[var(--text-secondary)] truncate bg-[var(--bg-surface-muted)] px-2 py-1 rounded border border-[var(--border-hairline)]">
              Loaded: {customAudio.name}
            </div>
          )}
          {uploadError && (
            <div className="text-[11px] text-amber-600 dark:text-amber-400">{uploadError}</div>
          )}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Left tone fL</span>
              <span className="font-mono tabular-nums font-medium">{leftFreqHz} Hz</span>
            </div>
            <input
              type="range"
              min={475}
              max={3800}
              step={95}
              value={leftFreqHz}
              onChange={(e) => setLeftFreqHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Right tone fR</span>
              <span className="font-mono tabular-nums font-medium">{rightFreqHz} Hz</span>
            </div>
            <input
              type="range"
              min={475}
              max={3800}
              step={95}
              value={rightFreqHz}
              onChange={(e) => setRightFreqHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          {/* Audio Playback Controls */}
          <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
            <div className="text-[11px] text-[var(--text-muted)]">
              Audio monitor (hear stereo vs mono &amp; noise)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'stereo', label: 'Listen Stereo' },
                  { id: 'mono', label: 'Listen Mono' },
                  { id: 'left', label: 'Listen Left' },
                  { id: 'right', label: 'Listen Right' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleListen(item.id)}
                  className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    listenMode === item.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  {listenMode === item.id ? (
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* FM Stereo Receiver Card */}
        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              FM stereo receiver &amp; MPX decoder
            </h2>
            <span className="text-[11px] font-mono text-[var(--accent-primary)] shrink-0 whitespace-nowrap">
              IF = 10.7 MHz
            </span>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">FM tuning dial</span>
              <span className="font-mono tabular-nums font-medium">
                {dialFreqMhz.toFixed(1)} MHz
              </span>
            </div>
            <input
              type="range"
              min={88.1}
              max={107.9}
              step={0.2}
              value={dialFreqMhz}
              onChange={(e) => setDialFreqMhz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
              <span>LO: {formulaLoMhz.toFixed(1)} MHz</span>
              <span>Img: {formulaImgMhz.toFixed(1)} MHz</span>
            </div>
          </label>

          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">Decoder mode</span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setStereoEnabled(true)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                  stereoEnabled
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Stereo
              </button>
              <button
                type="button"
                onClick={() => setStereoEnabled(false)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                  !stereoEnabled
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Mono (L+R)
              </button>
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">IF filter bandwidth</span>
              <span className="font-mono tabular-nums font-medium">
                {(ifBandwidthHz / 1000).toFixed(0)} kHz
              </span>
            </div>
            <input
              type="range"
              min={90000}
              max={180000}
              step={5000}
              value={ifBandwidthHz}
              onChange={(e) => setIfBandwidthHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              De-emphasis time constant τ
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {([50, 75, 0] as const).map((tau) => (
                <button
                  key={tau}
                  type="button"
                  onClick={() => setDeemphasisUs(tau)}
                  className={`px-2 py-1 text-xs font-medium rounded-md border transition-colors ${
                    deemphasisUs === tau
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {tau === 0 ? 'Flat (0 µs)' : `${tau} µs`}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">19 kHz pilot phase error Δφ</span>
              <span className="font-mono tabular-nums font-medium">{pilotPhaseErrorDeg}°</span>
            </div>
            <input
              type="range"
              min={-60}
              max={60}
              step={2}
              value={pilotPhaseErrorDeg}
              onChange={(e) => setPilotPhaseErrorDeg(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel noise σn</span>
              <span className="font-mono tabular-nums font-medium">{noiseRmsV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.35}
              step={0.01}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        {/* FM Stereo Multiplex Spectrum */}
        <SpectrumPlot
          title="FM Stereo MPX Baseband (L+R, 19 kHz Pilot, 38 kHz L−R)"
          freqHz={simData.mpxFreqHz}
          traces={[
            { label: 'Recovered MPX spectrum', role: 'modulated', magValues: simData.mpxMagV },
          ]}
          minFreqHz={0}
          maxFreqHz={56000}
          annotations={[
            { x: 5500, y: 0.72, label: 'L+R (0–15k)' },
            { x: 19000, y: 0.25, label: '19 kHz Pilot' },
            { x: 32500, y: 0.42, label: '38 kHz (L−R)' },
          ]}
          height={230}
        />

        {/* Recovered Left & Right vs True */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title={`Left Channel L̂(t) (${stereoEnabled ? `Sep ${simData.channelSeparationDb.toFixed(1)} dB` : 'Mono'})`}
            timeAxisSec={windowTime}
            traces={[
              { label: 'Recovered L̂(t)', role: 'recovered', samples: leftRecWin },
              { label: 'True L(t)', role: 'message', samples: leftTrueWin, dashed: true },
            ]}
            yRangeV={[-1.6, 1.6]}
            height={215}
          />
          <TimePlot
            title={`Right Channel R̂(t) (${stereoEnabled ? `Sep ${simData.channelSeparationDb.toFixed(1)} dB` : 'Mono'})`}
            timeAxisSec={windowTime}
            traces={[
              { label: 'Recovered R̂(t)', role: 'carrier', samples: rightRecWin },
              { label: 'True R(t)', role: 'message', samples: rightTrueWin, dashed: true },
            ]}
            yRangeV={[-1.6, 1.6]}
            height={215}
          />
        </div>

        {/* Channel Separation & Stereo Noise Penalty Curves */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TheoryCurvePlot
            title="Channel Separation vs Phase"
            xLabel="Pilot Phase Error (deg)"
            yLabel="Separation (dB)"
            xUnit="°"
            yUnit="dB"
            series={[
              {
                label: 'Theoretical separation',
                role: 'theory',
                x: simData.phaseErrGridDeg,
                y: simData.separationCurveDb,
              },
            ]}
            xRange={[-60, 60]}
            yRange={[0, 58]}
            kneeAnnotation={{
              x: pilotPhaseErrorDeg,
              y: Math.min(45, simData.channelSeparationDb),
              label: `${simData.channelSeparationDb.toFixed(1)} dB @ ${pilotPhaseErrorDeg}°`,
            }}
            height={215}
          />

          <TheoryCurvePlot
            title="Mono vs Stereo Noise"
            xLabel="Channel Noise σn (V)"
            yLabel="Output SNR (dB)"
            xUnit="V"
            yUnit="dB"
            series={[
              {
                label: 'Mono (L+R only)',
                role: 'recovered',
                x: simData.noiseCurveRmsV,
                y: simData.monoSnrCurveDb,
              },
              {
                label: 'Stereo (~20 dB penalty)',
                role: 'noise',
                x: simData.noiseCurveRmsV,
                y: simData.stereoSnrCurveDb,
                dashed: true,
              },
            ]}
            xRange={[0, 0.5]}
            yRange={[0, 62]}
            kneeAnnotation={{
              x: Math.max(0.02, noiseRmsV),
              y: Math.min(60, Math.max(2, simData.activeOutputSnrDb)),
              label: `${stereoEnabled ? 'Stereo' : 'Mono'}: ${simData.activeOutputSnrDb.toFixed(1)} dB`,
            }}
            height={215}
          />
        </div>
      </div>
    </div>
  );

  const chainSection = (
    <SignalChainSection
      title="Whole FM Broadcast Stereo Chain (RF → Mixer + LO → IF → Limiter → Discriminator → De-emphasis → Audio)"
      stages={simData.stages}
      maxSpecFreqHz={260000}
      defaultSelectedId="fmrx-disc"
    />
  );

  return (
    <PageTemplate
      groupLabel="Receivers"
      title="FM broadcast receiver and stereo"
      note="An FM stereo receiver selects 10.7 MHz IF, strips amplitude noise with a hard limiter, demodulates the composite MPX baseband (L+R, 19 kHz pilot, 38 kHz L−R), and recovers L and R at the cost of extra high-frequency discriminator noise."
      formulas={[
        {
          label: 'Stereo MPX',
          tex: 'x_{\\text{MPX}}(t) = \\frac{L+R}{2} + A_p\\cos(2\\pi\\cdot 19\\text{k}t) + \\frac{L-R}{2}\\cos(2\\pi\\cdot 38\\text{k}t)',
        },
        {
          label: 'Matrix',
          tex: 'L = \\tfrac{1}{2}[(L+R)+(L-R)],\\quad R = \\tfrac{1}{2}[(L+R)-(L-R)]',
        },
        { label: 'Image', tex: 'f_{\\text{img}} = f_c + 2\\cdot 10.7\\text{ MHz}' },
      ]}
      visualsAndControls={visualsAndControls}
      chainSection={chainSection}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
