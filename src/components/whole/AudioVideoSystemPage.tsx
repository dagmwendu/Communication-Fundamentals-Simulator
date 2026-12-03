import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Film,
  Link2,
  Music,
  Pause,
  Play,
  Radio,
  Upload,
} from 'lucide-react';
import { PageTemplate, type FormulaItem, type ReadoutItem } from '../PageTemplate';
import { SignalChainSection } from '../am/SignalChainSection';
import { OriginalVsRecoveredPlot, TimePlot, WaterfallPlot } from '../plots';
import type { AmSourceKind, SidebandChoice } from '../../engine/amplitudeModulation';
import {
  FRAME_H,
  FRAME_W,
  MAX_VIDEO_CLIP_SEC,
  computeStreamingWaterfallSlice,
  evaluateAudioSystemChain,
  generateBuiltInTestFrame,
  simulateVideoScanFrame,
  validateVideoDurationSec,
  type WholeSystemScheme,
} from '../../engine/wholeSystem';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { ScanlinePlot } from './ScanlinePlot';
import { useDualAudioPlayer } from './useDualAudioPlayer';

type MediaMode = 'built-in' | 'audio-file' | 'video-clip';

const SCHEMES: WholeSystemScheme[] = ['AM', 'DSB-SC', 'SSB', 'VSB', 'FM'];

const SCHEME_FORMULAS: Record<WholeSystemScheme, FormulaItem[]> = {
  AM: [
    { label: 'AM', tex: 's(t) = A_c[1 + \\mu m_n(t)]\\cos(2\\pi f_c t)' },
    { label: 'BW', tex: 'B_T = 2W' },
  ],
  'DSB-SC': [
    { label: 'DSB-SC', tex: 's(t) = A_c m(t)\\cos(2\\pi f_c t)' },
    { label: 'Coherent', tex: '\\hat{m}(t) \\propto m(t)\\cos\\phi' },
  ],
  SSB: [
    { label: 'SSB', tex: 's(t) = \\frac{A_c}{2}[m(t)\\cos\\omega_c t \\mp \\hat{m}(t)\\sin\\omega_c t]' },
    { label: 'BW', tex: 'B_T = W' },
  ],
  VSB: [
    { label: 'VSB', tex: 'H(f_c - f) + H(f_c + f) = 1,\\; |f|\\le f_v' },
    { label: 'BW', tex: 'B_T = W + f_v' },
  ],
  FM: [
    { label: 'FM', tex: 's(t) = A_c\\cos\\!\\left(2\\pi f_c t + 2\\pi k_f\\!\\int m(\\tau)\\,d\\tau\\right)' },
    { label: 'Carson', tex: 'B_T \\approx 2(\\Delta f + W)' },
  ],
};

function drawLumaToCanvas(
  canvas: HTMLCanvasElement | null,
  luma: Uint8Array,
  activeScanRow: number,
  isPlaying: boolean,
  accentColor: string,
) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const offscreen =
    canvas.width === FRAME_W && canvas.height === FRAME_H
      ? canvas
      : null;
  if (!offscreen) return;

  const img = ctx.createImageData(FRAME_W, FRAME_H);
  for (let i = 0; i < FRAME_W * FRAME_H; i++) {
    const v = luma[i] ?? 0;
    const p = i * 4;
    img.data[p] = v;
    img.data[p + 1] = v;
    img.data[p + 2] = v;
    img.data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Highlight active 1D scanline row with a crisp 1px horizontal raster marker
  const row = Math.max(0, Math.min(FRAME_H - 1, activeScanRow));
  ctx.fillStyle = isPlaying ? accentColor : 'rgba(245, 158, 11, 0.85)';
  ctx.fillRect(0, row, FRAME_W, 1);
}

export function AudioVideoSystemPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);
  const theme = useSimulatorStore((s) => s.theme);

  // Source controls
  const [mediaMode, setMediaMode] = useState<MediaMode>('built-in');
  const [builtInWave, setBuiltInWave] = useState<'audio-chord' | 'sinusoid' | 'triangle' | 'pulse'>('audio-chord');
  const [messageFreqHz, setMessageFreqHz] = useState(260);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [customAudioBuffer, setCustomAudioBuffer] = useState<Float32Array | null>(null);
  const [customAudioSampleRate, setCustomAudioSampleRate] = useState<number>(44100);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Video file controls (up to 30 s)
  const [videoFileName, setVideoFileName] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);

  // Scheme & modulation parameters
  const [scheme, setScheme] = useState<WholeSystemScheme>('AM');
  const [carrierHz, setCarrierHz] = useState(5000);
  const [amModIndex, setAmModIndex] = useState(0.75);
  const [dsbPhaseErrDeg, setDsbPhaseErrDeg] = useState(0);
  const [ssbSideband, setSsbSideband] = useState<SidebandChoice>('usb');
  const [ssbLoOffsetHz, setSsbLoOffsetHz] = useState(0);
  const [vsbVestigeFrac, setVsbVestigeFrac] = useState(0.25);
  const [vsbSymmetrySkew, setVsbSymmetrySkew] = useState(0);
  const [fmBeta, setFmBeta] = useState(2.6);

  // Channel controls
  const [attenuationDb, setAttenuationDb] = useState(2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(0.03);
  const [channelBwPct, setChannelBwPct] = useState(92);

  // Video playback & scan state
  const [videoOrigPlaying, setVideoOrigPlaying] = useState(true);
  const [videoRecPlaying, setVideoRecPlaying] = useState(true);
  const [videoSyncEnabled, setVideoSyncEnabled] = useState(true);
  const [frameTick, setFrameTick] = useState(0);
  const [activeScanRow, setActiveScanRow] = useState(24);
  const frozenOrigLumaRef = useRef<Uint8Array>(generateBuiltInTestFrame(0));
  const frozenRecLumaRef = useRef<Uint8Array | null>(null);

  // Audio waterfall animation counter
  const [waterfallOffset, setWaterfallOffset] = useState(0);

  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const resetPage = () => {
    setMediaMode('built-in');
    setBuiltInWave('audio-chord');
    setMessageFreqHz(260);
    setAudioFileName(null);
    setCustomAudioBuffer(null);
    setAudioError(null);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    setVideoFileName(null);
    setVideoDurationSec(null);
    setVideoError(null);
    setScheme('AM');
    setCarrierHz(5000);
    setAmModIndex(0.75);
    setDsbPhaseErrDeg(0);
    setSsbSideband('usb');
    setSsbLoOffsetHz(0);
    setVsbVestigeFrac(0.25);
    setVsbSymmetrySkew(0);
    setFmBeta(2.6);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.03);
    setChannelBwPct(92);
    setVideoOrigPlaying(true);
    setVideoRecPlaying(true);
    setVideoSyncEnabled(true);
  };

  useEffect(() => {
    if (resetCounter > 0) resetPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetCounter]);

  // Apply link budget defaults if triggered from Channel & Link Budget page
  const lastLinkVersionRef = useRef<number>(0);
  useEffect(() => {
    if (linkChannelSync && linkChannelSync.version !== lastLinkVersionRef.current) {
      lastLinkVersionRef.current = linkChannelSync.version;
      setAttenuationDb(Math.min(24, Math.max(0, Number(linkChannelSync.attenuationDb.toFixed(1)))));
      setNoiseRmsV(Math.min(0.45, Math.max(0, Number(linkChannelSync.noiseRmsV.toFixed(3)))));
    }
  }, [linkChannelSync]);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const effectiveSourceKind: AmSourceKind =
    mediaMode === 'audio-file' && customAudioBuffer ? 'audio-file' : builtInWave;

  const audioResult = useMemo(
    () =>
      evaluateAudioSystemChain({
        scheme,
        sourceKind: effectiveSourceKind,
        messageFreqHz,
        messageAmpV: 1.0,
        carrierHz,
        amModIndex,
        dsbPhaseErrDeg,
        ssbSideband,
        ssbLoOffsetHz,
        vsbVestigeFrac,
        vsbSymmetrySkew,
        fmBeta,
        attenuationDb,
        noiseRmsV,
        channelBwFactor: channelBwPct / 100,
        customAudioSamples: effectiveSourceKind === 'audio-file' ? customAudioBuffer : null,
      }),
    [
      scheme,
      effectiveSourceKind,
      messageFreqHz,
      carrierHz,
      amModIndex,
      dsbPhaseErrDeg,
      ssbSideband,
      ssbLoOffsetHz,
      vsbVestigeFrac,
      vsbSymmetrySkew,
      fmBeta,
      attenuationDb,
      noiseRmsV,
      channelBwPct,
      customAudioBuffer,
    ],
  );

  // Dual audio player (independent & synchronized)
  const dualAudio = useDualAudioPlayer({
    scheme,
    sourceKind: effectiveSourceKind,
    messageFreqHz,
    messageAmpV: 1.0,
    amModIndex,
    dsbPhaseErrDeg,
    ssbLoOffsetHz,
    vsbSymmetrySkew,
    fmBeta,
    attenuationDb,
    noiseRmsV,
    channelBwFactor: channelBwPct / 100,
    customAudioBuffer: effectiveSourceKind === 'audio-file' ? customAudioBuffer : null,
    customSampleRate: customAudioSampleRate,
  });

  // Real-time 15 fps video & waterfall ticker
  useEffect(() => {
    const id = window.setInterval(() => {
      setWaterfallOffset((prev) => prev + (dualAudio.origPlaying || dualAudio.recPlaying ? 128 : 48));
      setActiveScanRow((row) => (row + 5) % FRAME_H);
      if (videoOrigPlaying || videoRecPlaying) {
        setFrameTick((t) => t + 1);
      }
    }, 67); // ~15 fps real time
    return () => window.clearInterval(id);
  }, [dualAudio.origPlaying, dualAudio.recPlaying, videoOrigPlaying, videoRecPlaying]);

  // Sync HTML5 video play/pause with Original Video Play/Pause button when a video clip is loaded
  useEffect(() => {
    const v = videoElRef.current;
    if (!v || mediaMode !== 'video-clip' || !videoUrl) return;
    if (videoOrigPlaying) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [videoOrigPlaying, mediaMode, videoUrl]);

  // Extract current Original luminance frame (from live <video> clip or animated test pattern)
  const currentOrigLuma = useMemo(() => {
    if (!videoOrigPlaying) return frozenOrigLumaRef.current;
    let nextLuma: Uint8Array | null = null;
    if (mediaMode === 'video-clip' && videoUrl && videoElRef.current && videoElRef.current.readyState >= 2) {
      if (!samplerCanvasRef.current) {
        const sc = document.createElement('canvas');
        sc.width = FRAME_W;
        sc.height = FRAME_H;
        samplerCanvasRef.current = sc;
      }
      const sc = samplerCanvasRef.current;
      const sctx = sc.getContext('2d');
      if (sctx) {
        sctx.drawImage(videoElRef.current, 0, 0, FRAME_W, FRAME_H);
        const rgba = sctx.getImageData(0, 0, FRAME_W, FRAME_H).data;
        const luma = new Uint8Array(FRAME_W * FRAME_H);
        for (let i = 0; i < FRAME_W * FRAME_H; i++) {
          const p = i * 4;
          luma[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
        }
        nextLuma = luma;
      }
    }
    if (!nextLuma) {
      nextLuma = generateBuiltInTestFrame(frameTick);
    }
    frozenOrigLumaRef.current = nextLuma;
    return nextLuma;
  }, [videoOrigPlaying, mediaMode, videoUrl, frameTick]);

  // Simulate 1D scanline video modulation, channel & recovery
  const videoResult = useMemo(
    () =>
      simulateVideoScanFrame(
        currentOrigLuma,
        {
          scheme,
          amModIndex,
          dsbPhaseErrDeg,
          ssbLoOffsetHz,
          vsbSymmetrySkew,
          fmBeta,
          attenuationDb,
          noiseRmsV,
          channelBwFactor: channelBwPct / 100,
          carrierCycleScale: carrierHz / 5000,
        },
        activeScanRow,
        1400 + frameTick * 17,
      ),
    [
      currentOrigLuma,
      scheme,
      amModIndex,
      dsbPhaseErrDeg,
      ssbLoOffsetHz,
      vsbSymmetrySkew,
      fmBeta,
      attenuationDb,
      noiseRmsV,
      channelBwPct,
      carrierHz,
      activeScanRow,
      frameTick,
    ],
  );

  if (videoRecPlaying || !frozenRecLumaRef.current) {
    frozenRecLumaRef.current = videoResult.recoveredLuma;
  }

  const displayedRecLuma = videoRecPlaying
    ? videoResult.recoveredLuma
    : (frozenRecLumaRef.current ?? videoResult.recoveredLuma);

  // Paint side-by-side 96x64 canvases
  useEffect(() => {
    const scanColor = theme === 'dark' ? '#38BDF8' : '#0284C7';
    drawLumaToCanvas(origCanvasRef.current, currentOrigLuma, activeScanRow, videoOrigPlaying, scanColor);
    drawLumaToCanvas(recCanvasRef.current, displayedRecLuma, activeScanRow, videoRecPlaying, '#F59E0B');
  }, [currentOrigLuma, displayedRecLuma, activeScanRow, videoOrigPlaying, videoRecPlaying, theme]);

  // Live Waterfall slice of transmitted modulated signal
  const waterfallSlice = useMemo(
    () => computeStreamingWaterfallSlice(audioResult.modulatedSamples, audioResult.sampleRateHz, waterfallOffset, 1024),
    [audioResult.modulatedSamples, audioResult.sampleRateHz, waterfallOffset],
  );

  // Handlers for Audio Upload
  const handleAudioUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioError(null);
    try {
      const buf = await file.arrayBuffer();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(buf);
      const ch0 = decoded.getChannelData(0);
      const maxSamples = Math.min(ch0.length, decoded.sampleRate * 30);
      const copy = new Float32Array(maxSamples);
      copy.set(ch0.subarray(0, maxSamples));
      setCustomAudioBuffer(copy);
      setCustomAudioSampleRate(decoded.sampleRate);
      setAudioFileName(file.name);
      setMediaMode('audio-file');
      void ctx.close();
    } catch {
      setAudioError('Could not decode audio file. Please try WAV, MP3, OGG, or M4A.');
    }
  };

  // Handler for Video Clip Upload (strictly <= 30 s)
  const handleVideoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoError(null);
    const candidateUrl = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = candidateUrl;
    probe.onloadedmetadata = () => {
      const check = validateVideoDurationSec(probe.duration);
      if (!check.valid) {
        URL.revokeObjectURL(candidateUrl);
        setVideoError(check.reason ?? 'Video clip exceeds the 30 s limit.');
        e.target.value = '';
        return;
      }
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      setVideoUrl(candidateUrl);
      setVideoFileName(file.name);
      setVideoDurationSec(probe.duration);
      setMediaMode('video-clip');
      setVideoOrigPlaying(true);
      setVideoRecPlaying(true);
    };
    probe.onerror = () => {
      URL.revokeObjectURL(candidateUrl);
      setVideoError('Could not read video metadata. Please upload a browser-playable MP4 or WebM clip.');
      e.target.value = '';
    };
  };

  const toggleVideoOriginal = () => {
    if (videoSyncEnabled) {
      const next = !(videoOrigPlaying && videoRecPlaying);
      setVideoOrigPlaying(next);
      setVideoRecPlaying(next);
      return;
    }
    setVideoOrigPlaying((v) => !v);
  };

  const toggleVideoRecovered = () => {
    if (videoSyncEnabled) {
      const next = !(videoOrigPlaying && videoRecPlaying);
      setVideoOrigPlaying(next);
      setVideoRecPlaying(next);
      return;
    }
    setVideoRecPlaying((v) => !v);
  };

  const toggleVideoSync = () => {
    setVideoSyncEnabled((prev) => {
      const next = !prev;
      if (next && (videoOrigPlaying || videoRecPlaying)) {
        setVideoOrigPlaying(true);
        setVideoRecPlaying(true);
      }
      return next;
    });
  };

  const observations = useMemo(() => {
    const bwKHz = (audioResult.formulaBwHz / 1000).toFixed(2);
    const lineErrNote =
      noiseRmsV > 0.14
        ? `At ${noiseRmsV.toFixed(2)} V noise, ${
            scheme === 'FM'
              ? 'FM threshold impulse streaks tear bright/dark pixels across scanlines.'
              : 'channel snow lowers PSNR and jitters horizontal sync pulse locking.'
          }`
        : channelBwPct < 55
        ? `Tightening channel bandwidth to ${channelBwPct}% softens vertical resolution gratings and rounds horizontal sync edges.`
        : `Both audio (${audioResult.outputSnrDb.toFixed(1)} dB SNR) and 1D scanline video (${videoResult.psnrDb.toFixed(1)} dB PSNR) track the source cleanly.`;

    const schemeNote =
      scheme === 'AM'
        ? amModIndex > 1.0
          ? `AM overmodulation (μ = ${amModIndex.toFixed(2)} > 1) flips negative envelopes upward, inverting bright staircase bars and distorting audio.`
          : `Envelope-detected AM (μ = ${amModIndex.toFixed(2)}) occupies 2W = ${bwKHz} kHz with carrier power preserving the DC video pedestal.`
        : scheme === 'DSB-SC'
        ? dsbPhaseErrDeg > 15
          ? `LO phase offset φ = ${dsbPhaseErrDeg}° scales recovered amplitude by cos(${dsbPhaseErrDeg}°) = ${Math.cos((dsbPhaseErrDeg * Math.PI) / 180).toFixed(2)}.`
          : `DSB-SC suppresses the carrier to save power while spanning 2W = ${bwKHz} kHz; coherent detection scales by cos(${dsbPhaseErrDeg}°).`
        : scheme === 'SSB'
        ? `${ssbSideband.toUpperCase()} trims occupied RF bandwidth to ${bwKHz} kHz; Δf = ${ssbLoOffsetHz} Hz shifts audio pitch and shades video lines.`
        : scheme === 'VSB'
        ? `VSB transmits ${bwKHz} kHz while keeping video DC pedestals intact, making it ideal for analog television.`
        : `FM expands RF bandwidth to ${bwKHz} kHz (β = ${fmBeta.toFixed(1)}) for constant-envelope transmission and noise quietening above threshold.`;

    return [
      schemeNote,
      lineErrNote,
      `Audio error trace e(t) = m̂(t) − m(t) measures ${audioResult.rmsErrorV.toFixed(3)} V RMS (${audioResult.nrmsePct.toFixed(1)}% NRMSE) across ${audioResult.stages.length} stages.`,
    ];
  }, [audioResult, scheme, amModIndex, dsbPhaseErrDeg, ssbSideband, ssbLoOffsetHz, fmBeta, noiseRmsV, channelBwPct, videoResult.psnrDb]);

  const readouts: ReadoutItem[] = useMemo(() => {
    const bwDiffRel =
      Math.abs(audioResult.measuredBwHz - audioResult.formulaBwHz) /
      Math.max(100, audioResult.formulaBwHz);
    const snrDiff = Math.abs(audioResult.outputSnrDb - audioResult.formulaOutputSnrDb);

    return [
      {
        id: 'bw',
        label: 'Occupied RF bandwidth',
        measured: (audioResult.measuredBwHz / 1000).toFixed(2),
        formula: (audioResult.formulaBwHz / 1000).toFixed(2),
        unit: 'kHz',
        definition: `98.5% passband power around fc = ${(carrierHz / 1000).toFixed(1)} kHz`,
        matchesFormula: bwDiffRel < 0.35,
        toleranceNote: channelBwPct < 80 ? 'Narrowed by channel filter' : 'Includes windowing roll-off',
      },
      {
        id: 'power',
        label: 'TX / RX signal power',
        measured: `${audioResult.txPowerW.toFixed(3)} / ${audioResult.rxPowerW.toFixed(3)}`,
        formula: `${audioResult.txPowerW.toFixed(3)} · 10^(-${attenuationDb.toFixed(1)}/10)`,
        unit: 'W',
        definition: `1 Ω reference · ${attenuationDb.toFixed(1)} dB path loss`,
        matchesFormula: true,
      },
      {
        id: 'snr',
        label: 'Audio output SNR',
        measured: audioResult.outputSnrDb >= 95 ? '> 95' : audioResult.outputSnrDb.toFixed(1),
        formula: audioResult.formulaOutputSnrDb >= 95 ? '> 95' : audioResult.formulaOutputSnrDb.toFixed(1),
        unit: 'dB',
        definition: `Channel SNR: ${audioResult.channelSnrDb.toFixed(1)} dB`,
        matchesFormula: noiseRmsV <= 1e-4 || snrDiff < 6.0,
        toleranceNote: channelBwPct < 75 ? 'Includes filter/distortion loss' : 'Finite-window estimate',
      },
      {
        id: 'video-psnr',
        label: 'Video recovered PSNR',
        measured: videoResult.psnrDb.toFixed(1),
        formula: '10 log10(255^2 / MSE)',
        unit: 'dB',
        definition: `NRMSE ${videoResult.nrmsePct.toFixed(1)}% · Sync lock ${videoResult.syncLockPct.toFixed(0)}%`,
        matchesFormula: null,
      },
    ];
  }, [audioResult, carrierHz, attenuationDb, noiseRmsV, channelBwPct, videoResult]);

  const maxWaterfallFreqHz = Math.min(audioResult.sampleRateHz / 2, carrierHz * 1.9);

  return (
    <PageTemplate
      groupLabel="Whole system"
      title="Audio and video through the system"
      note="Pass real audio, built-in test signals, or up-to-30 s video clips line by line through AM, DSB-SC, SSB, VSB, or FM, then hear and inspect every stage from transmitter to picture recovery."
      formulas={SCHEME_FORMULAS[scheme]}
      visualsAndControls={
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* MAIN INTERACTIVE STAGE (8 columns) */}
          <div className="lg:col-span-8 space-y-5">
            {/* A. AUDIO THROUGH THE SYSTEM */}
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Audio through the {scheme} system
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Play Original or Recovered independently, or lock them in Sync to A/B compare noise, distortion, and pitch shifts.
                  </p>
                </div>

                {/* Independent & Synchronized Audio Playback Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="audio-orig-toggle"
                    onClick={() => void dualAudio.toggleOriginal()}
                    aria-pressed={dualAudio.origPlaying}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      dualAudio.origPlaying
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {dualAudio.origPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pause original</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Play original</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="audio-rec-toggle"
                    onClick={() => void dualAudio.toggleRecovered()}
                    aria-pressed={dualAudio.recPlaying}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      dualAudio.recPlaying
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {dualAudio.recPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pause recovered</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Play recovered</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="audio-sync-toggle"
                    onClick={dualAudio.toggleSync}
                    aria-pressed={dualAudio.syncEnabled}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      dualAudio.syncEnabled
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{dualAudio.syncEnabled ? 'Synced' : 'Sync audio'}</span>
                  </button>

                  {dualAudio.origPlaying && dualAudio.recPlaying && (
                    <button
                      type="button"
                      onClick={() =>
                        dualAudio.setMonitorMode(
                          dualAudio.monitorMode === 'stereo-split' ? 'summed' : 'stereo-split',
                        )
                      }
                      className="px-2 py-1.5 text-[11px] font-mono rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                    >
                      {dualAudio.monitorMode === 'stereo-split' ? 'L:Orig / R:Rec' : 'Mono mix'}
                    </button>
                  )}
                </div>
              </div>

              {/* Side-by-side Original and Recovered waveforms */}
              <OriginalVsRecoveredPlot
                title="Audio"
                timeAxisSec={audioResult.timeAxisSec}
                originalSamples={audioResult.originalSamples}
                recoveredSamples={audioResult.recoveredSamples}
                height={205}
                testId="whole-orig-vs-rec-plot"
              />

              {/* Error trace + Live RF Waterfall */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <TimePlot
                    title="Error trace e(t) = m̂(t) − m(t)"
                    timeAxisSec={audioResult.timeAxisSec}
                    traces={[
                      {
                        label: `e(t) · RMS ${audioResult.rmsErrorV.toFixed(3)} V (${audioResult.nrmsePct.toFixed(1)}%)`,
                        role: 'noise',
                        samples: audioResult.errorSamples,
                      },
                    ]}
                    height={215}
                    testId="whole-error-trace-plot"
                  />
                </div>

                <WaterfallPlot
                  title={`Transmitted ${scheme} RF waterfall`}
                  freqHz={waterfallSlice.freqHz}
                  spectrumDbFS={waterfallSlice.spectrumDbFS}
                  maxFreqHz={maxWaterfallFreqHz}
                  historyRows={72}
                  height={215}
                  testId="whole-rf-waterfall"
                />
              </div>
            </div>

            {/* B. VIDEO THROUGH THE SYSTEM */}
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Video line-scan transmission ({FRAME_W}×{FRAME_H} @ 15 fps)
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Each frame scans row by row into a 1D composite signal with −0.4 V sync pulses, modulates onto {scheme}, and rebuilds line by line.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="video-orig-toggle"
                    onClick={toggleVideoOriginal}
                    aria-pressed={videoOrigPlaying}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      videoOrigPlaying
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {videoOrigPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pause original</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Play original</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="video-rec-toggle"
                    onClick={toggleVideoRecovered}
                    aria-pressed={videoRecPlaying}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      videoRecPlaying
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {videoRecPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pause recovered</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Play recovered</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="video-sync-toggle"
                    onClick={toggleVideoSync}
                    aria-pressed={videoSyncEnabled}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      videoSyncEnabled
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{videoSyncEnabled ? 'Synced' : 'Sync video'}</span>
                  </button>
                </div>
              </div>

              {/* Small quality readout bar */}
              <div
                data-testid="video-quality-readout"
                className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono tabular-nums"
              >
                <span className="text-[var(--text-primary)]">
                  Scan row {activeScanRow + 1}/{FRAME_H} · {mediaMode === 'video-clip' && videoFileName ? videoFileName : 'Animated test card'}
                </span>
                <span className="text-[var(--accent-primary)] font-semibold">
                  PSNR: {videoResult.psnrDb.toFixed(1)} dB · NRMSE: {videoResult.nrmsePct.toFixed(1)}% · Sync lock: {videoResult.syncLockPct.toFixed(0)}%
                </span>
              </div>

              {/* Hidden HTML5 video element used to sample frames from user-uploaded <=30s clips */}
              <video
                ref={videoElRef}
                src={videoUrl ?? undefined}
                loop
                muted
                playsInline
                className="hidden"
              />

              {/* Side-by-Side Original and Recovered Pictures */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">Original frame</span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {videoOrigPlaying ? '● SCANNING' : '❚❚ PAUSED'}
                    </span>
                  </div>
                  <canvas
                    ref={origCanvasRef}
                    width={FRAME_W}
                    height={FRAME_H}
                    data-testid="video-orig-canvas"
                    className="w-full aspect-[3/2] rounded border border-[var(--border-hairline)] bg-slate-950 [image-rendering:pixelated]"
                  />
                </div>

                <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Recovered frame ({scheme})
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {videoRecPlaying ? '● REBUILDING' : '❚❚ PAUSED'}
                    </span>
                  </div>
                  <canvas
                    ref={recCanvasRef}
                    width={FRAME_W}
                    height={FRAME_H}
                    data-testid="video-rec-canvas"
                    className="w-full aspect-[3/2] rounded border border-[var(--border-hairline)] bg-slate-950 [image-rendering:pixelated]"
                  />
                </div>
              </div>

              {/* 1D Scanline Signal Pipeline Waveforms */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <ScanlinePlot
                  title={`1D line scan (Row ${activeScanRow + 1})`}
                  xAxisUs={videoResult.scanlineAxisUs}
                  traces={[
                    { label: 'Original 1D scanline', role: 'message', samples: videoResult.origLineWaveV, dashed: true },
                    { label: 'Recovered 1D scanline', role: 'recovered', samples: videoResult.recLineWaveV },
                  ]}
                  yRangeV={[-0.65, 1.35]}
                  highlightSyncRegions
                  height={205}
                  testId="video-scanline-baseband-plot"
                />

                <ScanlinePlot
                  title={`Modulated ${scheme} line signal`}
                  xAxisUs={videoResult.scanlineAxisUs}
                  traces={[
                    { label: `${scheme} RF line s(t)`, role: 'modulated', samples: videoResult.modLineWaveV },
                  ]}
                  yRangeV={[-2.2, 2.2]}
                  highlightSyncRegions={false}
                  height={205}
                  testId="video-scanline-rf-plot"
                />
              </div>
            </div>
          </div>

          {/* RIGHT CONTROL DECK (4 columns) */}
          <div className="lg:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5 lg:sticky lg:top-4">
            {/* 1. Source selection */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                1. Media source
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setMediaMode('built-in')}
                  className={`flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                    mediaMode === 'built-in'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Test signal</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMediaMode('audio-file')}
                  className={`flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                    mediaMode === 'audio-file'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Music className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Audio file</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMediaMode('video-clip')}
                  className={`flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                    mediaMode === 'video-clip'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Film className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Video ≤30s</span>
                </button>
              </div>

              {mediaMode === 'built-in' && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['audio-chord', 'Audio chord'],
                        ['sinusoid', 'Sinusoid'],
                        ['triangle', 'Triangle'],
                        ['pulse', 'Pulse wave'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setBuiltInWave(id)}
                        className={`px-2 py-1 text-xs rounded border text-left transition-colors ${
                          builtInWave === id
                            ? 'border-[var(--accent-primary)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-medium'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">Audio tone frequency</span>
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">{messageFreqHz} Hz</span>
                    </div>
                    <input
                      type="range"
                      min={140}
                      max={600}
                      step={10}
                      value={messageFreqHz}
                      onChange={(e) => setMessageFreqHz(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>
              )}

              {mediaMode === 'audio-file' && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] cursor-pointer text-xs text-[var(--text-primary)]">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{audioFileName ? 'Replace audio file' : 'Upload audio (WAV/MP3)'}</span>
                    <input type="file" accept="audio/*" onChange={handleAudioUpload} className="hidden" />
                  </label>
                  {audioFileName && (
                    <div className="text-[11px] font-mono text-[var(--text-secondary)] truncate">
                      Loaded: {audioFileName} ({(customAudioSampleRate / 1000).toFixed(1)} kHz)
                    </div>
                  )}
                  {audioError && (
                    <div className="flex items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{audioError}</span>
                    </div>
                  )}
                </div>
              )}

              {mediaMode === 'video-clip' && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] cursor-pointer text-xs text-[var(--text-primary)]">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{videoFileName ? 'Replace video clip' : `Upload video (≤ ${MAX_VIDEO_CLIP_SEC} s)`}</span>
                    <input
                      data-testid="video-file-input"
                      type="file"
                      accept="video/*"
                      onChange={handleVideoUpload}
                      className="hidden"
                    />
                  </label>
                  {videoFileName && videoDurationSec !== null && (
                    <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 truncate">
                      Active clip: {videoFileName} ({videoDurationSec.toFixed(1)} s)
                    </div>
                  )}
                  {videoError && (
                    <div
                      role="alert"
                      data-testid="video-duration-error"
                      className="flex items-start gap-1.5 rounded border border-rose-500/40 bg-rose-500/10 p-2 text-xs text-rose-700 dark:text-rose-300"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{videoError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 2. Modulation Scheme */}
            <div className="space-y-2 pt-3 border-t border-[var(--border-hairline)]">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                2. Modulation scheme
              </div>
              <div className="grid grid-cols-5 gap-1">
                {SCHEMES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    data-testid={`scheme-btn-${s}`}
                    onClick={() => setScheme(s)}
                    aria-pressed={scheme === s}
                    className={`py-1.5 px-1 rounded text-[11px] font-semibold border transition-colors ${
                      scheme === s
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Carrier & Modulation Parameters */}
            <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                3. Carrier &amp; modulation parameters
              </div>

              <label className="block text-xs">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {(carrierHz / 1000).toFixed(1)} kHz
                  </span>
                </div>
                <input
                  type="range"
                  min={3000}
                  max={8500}
                  step={250}
                  value={carrierHz}
                  onChange={(e) => setCarrierHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              {scheme === 'AM' && (
                <label className="block text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="text-[var(--text-secondary)]">Modulation index μ</span>
                    <span
                      className={`font-mono tabular-nums ${
                        amModIndex > 1.0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {amModIndex.toFixed(2)} {amModIndex > 1.0 ? '(Overmodulated)' : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.6}
                    step={0.05}
                    value={amModIndex}
                    onChange={(e) => setAmModIndex(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}

              {scheme === 'DSB-SC' && (
                <label className="block text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="text-[var(--text-secondary)]">LO phase error φ</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">{dsbPhaseErrDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={85}
                    step={5}
                    value={dsbPhaseErrDeg}
                    onChange={(e) => setDsbPhaseErrDeg(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}

              {scheme === 'SSB' && (
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    {(['usb', 'lsb'] as const).map((sb) => (
                      <button
                        key={sb}
                        type="button"
                        onClick={() => setSsbSideband(sb)}
                        className={`flex-1 py-1 text-xs font-medium rounded border uppercase ${
                          ssbSideband === sb
                            ? 'border-[var(--accent-primary)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)]'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {sb}
                      </button>
                    ))}
                  </div>
                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">LO freq offset Δf</span>
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        {ssbLoOffsetHz >= 0 ? `+${ssbLoOffsetHz}` : ssbLoOffsetHz} Hz
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={2}
                      value={ssbLoOffsetHz}
                      onChange={(e) => setSsbLoOffsetHz(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>
              )}

              {scheme === 'VSB' && (
                <div className="space-y-2.5">
                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">Vestige width fv/W</span>
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        {Math.round(vsbVestigeFrac * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={0.35}
                      step={0.05}
                      value={vsbVestigeFrac}
                      onChange={(e) => setVsbVestigeFrac(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">Filter symmetry skew</span>
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        {vsbSymmetrySkew.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-0.5}
                      max={0.5}
                      step={0.05}
                      value={vsbSymmetrySkew}
                      onChange={(e) => setVsbSymmetrySkew(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>
              )}

              {scheme === 'FM' && (
                <label className="block text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="text-[var(--text-secondary)]">Modulation index β</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">{fmBeta.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={8.0}
                    step={0.2}
                    value={fmBeta}
                    onChange={(e) => setFmBeta(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}
            </div>

            {/* 4. Channel Controls */}
            <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  4. Channel &amp; bandwidth
                </span>
                {linkChannelSync && (
                  <span className="text-[10px] font-mono text-[var(--accent-primary)]">
                    Link synced
                  </span>
                )}
              </div>

              <label className="block text-xs">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-secondary)]">Channel attenuation</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {attenuationDb.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={0.5}
                  value={attenuationDb}
                  onChange={(e) => setAttenuationDb(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block text-xs">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-secondary)]">Channel noise RMS</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {noiseRmsV.toFixed(3)} V ({audioResult.channelSnrDb.toFixed(1)} dB)
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.45}
                  step={0.01}
                  value={noiseRmsV}
                  onChange={(e) => setNoiseRmsV(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block text-xs">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-secondary)]">Channel bandwidth</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">{channelBwPct}%</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={100}
                  step={2}
                  value={channelBwPct}
                  onChange={(e) => setChannelBwPct(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          </div>
        </div>
      }
      chainSection={
        <SignalChainSection
          title={`Stage-by-stage ${scheme} chain (Time & Spectrum at every node)`}
          stages={audioResult.stages}
          maxSpecFreqHz={maxWaterfallFreqHz}
          defaultShowAllStages={false}
        />
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
