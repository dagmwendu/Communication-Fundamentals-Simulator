import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Film,
  Link2,
  Mic,
  MicOff,
  Music,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PageTemplate, type FormulaItem, type ReadoutItem } from '../PageTemplate';
import { SignalChainSection } from '../am/SignalChainSection';
import { OriginalVsRecoveredPlot, TimePlot, WaterfallPlot } from '../plots';
import type { AmSourceKind, SidebandChoice } from '../../engine/amplitudeModulation';
import {
  FRAME_H,
  FRAME_W,
  MAX_VIDEO_CLIP_SEC,
  computeAspectFitRect,
  computeStreamingWaterfallSlice,
  evaluateAudioSystemChain,
  generateBuiltInTestFrame,
  normalizeAudioPeak,
  simulateVideoScanFrame,
  validateVideoDurationSec,
  type WholeSystemScheme,
} from '../../engine/wholeSystem';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { ScanlinePlot } from './ScanlinePlot';
import { useDualAudioPlayer } from './useDualAudioPlayer';

type AudioSourceMode = 'human-voice' | 'audio-file' | 'live-mic' | 'built-in';
type VideoSourceMode = 'sample-video' | 'test-card' | 'uploaded-video';

const DEFAULT_VOICE_WAV_URL = '/audio/human_voice_sample.wav';
const DEFAULT_VOICE_LABEL = 'NASA human voice (HWHAP Ep. 412)';
const DEFAULT_SAMPLE_VIDEO_URL = '/video/nasa_dsoc_sample.mp4';
const DEFAULT_SAMPLE_VIDEO_LABEL = 'NASA DSOC Optical Comms (with speech)';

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

/** Pure PCM-16/PCM-8 WAV decoder so bundled sample loads cleanly before any user gesture. */
function decodeWavBufferSync(arrayBuffer: ArrayBuffer): { samples: Float32Array; sampleRate: number } | null {
  if (arrayBuffer.byteLength < 44) return null;
  const view = new DataView(arrayBuffer);
  const tag = (off: number) =>
    String.fromCharCode(
      view.getUint8(off),
      view.getUint8(off + 1),
      view.getUint8(off + 2),
      view.getUint8(off + 3),
    );
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 22050;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= arrayBuffer.byteLength) {
    const id = tag(offset);
    const sz = view.getUint32(offset + 4, true);
    if (id === 'fmt ' && sz >= 16) {
      audioFormat = view.getUint16(offset + 8, true);
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (id === 'data') {
      dataStart = offset + 8;
      dataSize = Math.min(sz, arrayBuffer.byteLength - dataStart);
      break;
    }
    offset += 8 + sz + (sz % 2);
  }

  if (dataStart < 0 || audioFormat !== 1 || bitsPerSample !== 16 || numChannels < 1) {
    return null;
  }

  const frameSize = numChannels * 2;
  const frameCount = Math.floor(dataSize / frameSize);
  if (frameCount <= 0) return null;
  const mono = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let acc = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      acc += view.getInt16(dataStart + i * frameSize + ch * 2, true) / 32768;
    }
    mono[i] = acc / numChannels;
  }
  return { samples: mono, sampleRate };
}

function formatTimeSec(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
}

function drawLumaToCanvas(
  canvas: HTMLCanvasElement | null,
  luma: Uint8Array,
  activeScanRow: number,
  isPlaying: boolean,
  accentColor: string,
) {
  if (!canvas || canvas.width !== FRAME_W || canvas.height !== FRAME_H) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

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

  const row = Math.max(0, Math.min(FRAME_H - 1, activeScanRow));
  ctx.fillStyle = isPlaying ? accentColor : 'rgba(245, 158, 11, 0.85)';
  ctx.fillRect(0, row, FRAME_W, 1);
}

export function AudioVideoSystemPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);
  const theme = useSimulatorStore((s) => s.theme);

  // Separate Audio section source controls — genuine human speech (not the RTL-SDR FM clip)
  const [audioMode, setAudioMode] = useState<AudioSourceMode>('human-voice');
  const [builtInWave, setBuiltInWave] = useState<'audio-chord' | 'sinusoid' | 'triangle' | 'pulse'>('audio-chord');
  const [messageFreqHz, setMessageFreqHz] = useState(260);

  // Bundled human voice sample state
  const [voiceBuffer, setVoiceBuffer] = useState<Float32Array | null>(null);
  const [voiceSampleRate, setVoiceSampleRate] = useState<number>(22050);
  const [voiceStatus, setVoiceStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  // Uploaded audio file state
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [customAudioBuffer, setCustomAudioBuffer] = useState<Float32Array | null>(null);
  const [customAudioSampleRate, setCustomAudioSampleRate] = useState<number>(44100);
  const [audioError, setAudioError] = useState<string | null>(null);

  // Separate Video section source controls (built-in sample video with audio, test card, or uploaded <=30s clip)
  const [videoMode, setVideoMode] = useState<VideoSourceMode>('sample-video');
  const [uploadedVideoFileName, setUploadedVideoFileName] = useState<string | null>(null);
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(12.0);
  const [videoCurrentSec, setVideoCurrentSec] = useState<number>(0);
  const [videoResolution, setVideoResolution] = useState<{ w: number; h: number } | null>({ w: 320, h: 180 });
  const [videoReady, setVideoReady] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoAudioEnabled, setVideoAudioEnabled] = useState<boolean>(false);

  const activeVideoUrl =
    videoMode === 'sample-video'
      ? DEFAULT_SAMPLE_VIDEO_URL
      : videoMode === 'uploaded-video'
      ? uploadedVideoUrl
      : null;

  const activeVideoLabel =
    videoMode === 'sample-video'
      ? DEFAULT_SAMPLE_VIDEO_LABEL
      : videoMode === 'uploaded-video' && uploadedVideoFileName
      ? uploadedVideoFileName
      : 'Animated test card';

  // Live playback cursor & level meter (sampled gently at ~6 Hz for plots/progress)
  const [audioCursorSec, setAudioCursorSec] = useState(0);
  const [audioLevelPct, setAudioLevelPct] = useState(0);
  const [micSnapBuffer, setMicSnapBuffer] = useState<Float32Array | null>(null);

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

  // Channel controls (low default noise so real voice/audio sounds crisp immediately)
  const [attenuationDb, setAttenuationDb] = useState(1.5);
  const [noiseRmsV, setNoiseRmsV] = useState(0.015);
  const [channelBwPct, setChannelBwPct] = useState(96);

  // Video playback & scan state
  const [videoOrigPlaying, setVideoOrigPlaying] = useState(true);
  const [videoRecPlaying, setVideoRecPlaying] = useState(true);
  const [videoSyncEnabled, setVideoSyncEnabled] = useState(true);
  const [autoSweepScan, setAutoSweepScan] = useState(true);
  const [frameTick, setFrameTick] = useState(0);
  const [activeScanRow, setActiveScanRow] = useState(24);
  const [currentOrigLuma, setCurrentOrigLuma] = useState<Uint8Array>(() => generateBuiltInTestFrame(0));
  const frozenRecLumaRef = useRef<Uint8Array | null>(null);

  // Audio waterfall animation counter
  const [waterfallOffset, setWaterfallOffset] = useState(0);

  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Load bundled human voice WAV on mount (independent from RTL-SDR FM clip and Video section)
  useEffect(() => {
    let cancelled = false;
    async function loadVoiceSample() {
      setVoiceStatus('loading');
      try {
        const res = await fetch(DEFAULT_VOICE_WAV_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const wav = decodeWavBufferSync(buf);
        if (wav && wav.samples.length > 0) {
          if (!cancelled) {
            setVoiceBuffer(normalizeAudioPeak(wav.samples, 0.92));
            setVoiceSampleRate(wav.sampleRate);
            setVoiceStatus('ready');
          }
          return;
        }
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const decoded = await ctx.decodeAudioData(buf);
          const ch0 = decoded.getChannelData(0);
          const copy = new Float32Array(ch0.length);
          copy.set(ch0);
          void ctx.close();
          if (!cancelled) {
            setVoiceBuffer(normalizeAudioPeak(copy, 0.92));
            setVoiceSampleRate(decoded.sampleRate);
            setVoiceStatus('ready');
          }
          return;
        }
        throw new Error('Unsupported WAV format');
      } catch {
        if (!cancelled) setVoiceStatus('error');
      }
    }
    void loadVoiceSample();
    return () => {
      cancelled = true;
    };
  }, []);

  // Audio section buffer strictly follows the Audio section selector
  const activeAudioBuffer = useMemo<Float32Array | null>(() => {
    if (audioMode === 'live-mic') return micSnapBuffer;
    if (audioMode === 'audio-file') return customAudioBuffer;
    if (audioMode === 'human-voice') return voiceBuffer;
    return null;
  }, [audioMode, micSnapBuffer, customAudioBuffer, voiceBuffer]);

  const activeAudioSampleRate = useMemo<number>(() => {
    if (audioMode === 'live-mic') return 48000;
    if (audioMode === 'audio-file') return customAudioSampleRate;
    if (audioMode === 'human-voice') return voiceSampleRate;
    return 44100;
  }, [audioMode, customAudioSampleRate, voiceSampleRate]);

  const effectiveSourceKind: AmSourceKind =
    activeAudioBuffer && activeAudioBuffer.length > 0 ? 'audio-file' : builtInWave;

  const activeAudioLabel = useMemo(() => {
    if (audioMode === 'live-mic') return 'Live microphone input';
    if (audioMode === 'audio-file' && audioFileName) return audioFileName;
    if (audioMode === 'human-voice' && voiceBuffer) return DEFAULT_VOICE_LABEL;
    return `Test ${builtInWave} (${messageFreqHz} Hz)`;
  }, [audioMode, audioFileName, voiceBuffer, builtInWave, messageFreqHz]);

  const activeAudioDurationSec = useMemo(() => {
    if (!activeAudioBuffer || audioMode === 'live-mic' || activeAudioSampleRate <= 0) return 0;
    return activeAudioBuffer.length / activeAudioSampleRate;
  }, [activeAudioBuffer, activeAudioSampleRate, audioMode]);

  // Dual audio player (independent, synchronized, and live microphone)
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
    customAudioBuffer: activeAudioBuffer,
    customSampleRate: activeAudioSampleRate,
    useMicInput: audioMode === 'live-mic',
  });

  // Stop mic cleanly when leaving live-mic mode
  useEffect(() => {
    if (audioMode !== 'live-mic' && dualAudio.micActive) {
      dualAudio.stopMic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioMode]);

  const resetPage = () => {
    dualAudio.stopMic();
    dualAudio.pauseAll();
    dualAudio.seekToSec(0);
    setAudioCursorSec(0);
    setAudioMode('human-voice');
    setBuiltInWave('audio-chord');
    setMessageFreqHz(260);
    setAudioFileName(null);
    setCustomAudioBuffer(null);
    setAudioError(null);
    if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
    setUploadedVideoUrl(null);
    setUploadedVideoFileName(null);
    setVideoMode('sample-video');
    setVideoDurationSec(12.0);
    setVideoCurrentSec(0);
    setVideoResolution({ w: 320, h: 180 });
    setVideoReady(false);
    setVideoError(null);
    setVideoAudioEnabled(false);
    setScheme('AM');
    setCarrierHz(5000);
    setAmModIndex(0.75);
    setDsbPhaseErrDeg(0);
    setSsbSideband('usb');
    setSsbLoOffsetHz(0);
    setVsbVestigeFrac(0.25);
    setVsbSymmetrySkew(0);
    setFmBeta(2.6);
    setAttenuationDb(1.5);
    setNoiseRmsV(0.015);
    setChannelBwPct(96);
    setVideoOrigPlaying(true);
    setVideoRecPlaying(true);
    setVideoSyncEnabled(true);
    setAutoSweepScan(true);
    setActiveScanRow(24);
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
      if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
    };
  }, [uploadedVideoUrl]);

  // Quantize audioCursorSec to ~80ms steps so plots update smoothly without thrashing memo
  const plotCursorSec =
    effectiveSourceKind === 'audio-file' && audioMode !== 'live-mic'
      ? Math.floor(audioCursorSec * 8) / 8
      : undefined;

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
        customAudioSamples: effectiveSourceKind === 'audio-file' ? activeAudioBuffer : null,
        customAudioSampleRateHz: activeAudioSampleRate,
        audioCursorSec: plotCursorSec,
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
      activeAudioBuffer,
      activeAudioSampleRate,
      plotCursorSec,
    ],
  );

  // Real-time 15 fps video & waterfall ticker + smooth scanline sweep
  useEffect(() => {
    let subTick = 0;
    const id = window.setInterval(() => {
      subTick++;
      setWaterfallOffset((prev) => prev + (dualAudio.origPlaying || dualAudio.recPlaying ? 128 : 48));
      if (autoSweepScan) {
        setActiveScanRow((row) => (row + 1) % FRAME_H);
      }
      if (videoOrigPlaying || videoRecPlaying) {
        setFrameTick((t) => t + 1);
      }
      // Update audio playback position, level meter, and live mic snapshot at ~5 Hz
      if (subTick % 3 === 0) {
        setAudioLevelPct(Math.round(Math.min(100, dualAudio.getLevelPeak() * 115)));
        if (dualAudio.origPlaying || dualAudio.recPlaying) {
          setAudioCursorSec(dualAudio.getPlaybackPositionSec());
        }
        if (audioMode === 'live-mic' && dualAudio.micActive) {
          setMicSnapBuffer(dualAudio.getMicSnapshot(4096));
        }
      }
    }, 67);
    return () => window.clearInterval(id);
  }, [
    autoSweepScan,
    dualAudio,
    dualAudio.origPlaying,
    dualAudio.recPlaying,
    dualAudio.micActive,
    audioMode,
    videoOrigPlaying,
    videoRecPlaying,
  ]);

  // Sync HTML5 video play/pause & mute state with the Video section controls
  useEffect(() => {
    const v = videoElRef.current;
    if (!v || !activeVideoUrl) return;
    v.muted = !videoAudioEnabled;
    if (videoOrigPlaying && videoReady) {
      void v.play().catch(() => {});
    } else if (!videoOrigPlaying) {
      v.pause();
    }
  }, [videoOrigPlaying, activeVideoUrl, videoReady, videoAudioEnabled]);

  // Extract current Original luminance frame cleanly in an effect (pure render, aspect-ratio preserved)
  useEffect(() => {
    if (!videoOrigPlaying) return;
    const v = videoElRef.current;
    if (activeVideoUrl && v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
      if (!samplerCanvasRef.current) {
        const sc = document.createElement('canvas');
        sc.width = FRAME_W;
        sc.height = FRAME_H;
        samplerCanvasRef.current = sc;
      }
      const sc = samplerCanvasRef.current;
      const sctx = sc.getContext('2d', { willReadFrequently: true });
      if (sctx) {
        sctx.fillStyle = '#000000';
        sctx.fillRect(0, 0, FRAME_W, FRAME_H);
        const fit = computeAspectFitRect(v.videoWidth, v.videoHeight, FRAME_W, FRAME_H);
        sctx.drawImage(v, fit.dx, fit.dy, fit.dw, fit.dh);
        const rgba = sctx.getImageData(0, 0, FRAME_W, FRAME_H).data;
        const luma = new Uint8Array(FRAME_W * FRAME_H);
        for (let i = 0; i < FRAME_W * FRAME_H; i++) {
          const p = i * 4;
          luma[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
        }
        setCurrentOrigLuma(luma);
        setVideoCurrentSec(v.currentTime);
        return;
      }
    }
    setCurrentOrigLuma(generateBuiltInTestFrame(frameTick));
  }, [videoOrigPlaying, activeVideoUrl, frameTick]);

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

  useEffect(() => {
    if (videoRecPlaying || !frozenRecLumaRef.current) {
      frozenRecLumaRef.current = videoResult.recoveredLuma;
    }
  }, [videoRecPlaying, videoResult.recoveredLuma]);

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
      const wav = decodeWavBufferSync(buf);
      if (wav && wav.samples.length > 0) {
        const maxSamples = Math.min(wav.samples.length, wav.sampleRate * 60);
        const sliced = wav.samples.subarray(0, maxSamples);
        setCustomAudioBuffer(normalizeAudioPeak(sliced, 0.92));
        setCustomAudioSampleRate(wav.sampleRate);
        setAudioFileName(file.name);
        setAudioCursorSec(0);
        dualAudio.seekToSec(0);
        setAudioMode('audio-file');
        return;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(buf);
      const ch0 = decoded.getChannelData(0);
      const maxSamples = Math.min(ch0.length, decoded.sampleRate * 60);
      const copy = new Float32Array(maxSamples);
      copy.set(ch0.subarray(0, maxSamples));
      void ctx.close();
      setCustomAudioBuffer(normalizeAudioPeak(copy, 0.92));
      setCustomAudioSampleRate(decoded.sampleRate);
      setAudioFileName(file.name);
      setAudioCursorSec(0);
      dualAudio.seekToSec(0);
      setAudioMode('audio-file');
    } catch {
      setAudioError('Could not decode audio file. Please try WAV, MP3, OGG, or M4A.');
    } finally {
      e.target.value = '';
    }
  };

  // Handler for Video Clip Upload (strictly <= 30 s) — stays strictly inside Video section
  const handleVideoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoError(null);
    setVideoReady(false);

    const candidateUrl = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = candidateUrl;
    probe.onloadedmetadata = () => {
      const check = validateVideoDurationSec(probe.duration);
      if (!check.valid) {
        URL.revokeObjectURL(candidateUrl);
        setVideoError(check.reason ?? 'Video clip exceeds the 30 s limit.');
        return;
      }
      if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
      setUploadedVideoUrl(candidateUrl);
      setUploadedVideoFileName(file.name);
      setVideoDurationSec(probe.duration);
      setVideoCurrentSec(0);
      setVideoResolution(
        probe.videoWidth > 0 && probe.videoHeight > 0
          ? { w: probe.videoWidth, h: probe.videoHeight }
          : null,
      );
      setVideoMode('uploaded-video');
      setVideoOrigPlaying(true);
      setVideoRecPlaying(true);
    };
    probe.onerror = () => {
      URL.revokeObjectURL(candidateUrl);
      setVideoError('Could not read video metadata. Please upload a browser-playable MP4 or WebM clip.');
    };
    e.target.value = '';
  };

  const handleRestartAudio = () => {
    dualAudio.seekToSec(0);
    setAudioCursorSec(0);
  };

  const handleRestartVideo = () => {
    const v = videoElRef.current;
    if (v && activeVideoUrl) {
      v.currentTime = 0;
      setVideoCurrentSec(0);
      if (videoOrigPlaying) void v.play().catch(() => {});
    } else {
      setFrameTick(0);
    }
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
        ? `${ssbSideband.toUpperCase()} trims occupied RF bandwidth to ${bwKHz} kHz; Hilbert LO shift Δf = ${ssbLoOffsetHz} Hz shifts real audio pitch and shades video lines.`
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
      note="Two separate interactive laboratories: pass human voice, uploaded audio, or live microphone through AM, DSB-SC, SSB, VSB, or FM — and separately pass real video with embedded speech (or a test card / ≤30 s upload) line by line through the same modulation schemes."
      formulas={SCHEME_FORMULAS[scheme]}
      visualsAndControls={
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* MAIN INTERACTIVE STAGE (8 columns) */}
          <div className="lg:col-span-8 space-y-5 min-w-0">
            {/* A. AUDIO THROUGH THE SYSTEM */}
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Audio through the {scheme} system
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    Source: {activeAudioLabel}
                    {activeAudioDurationSec > 0 ? ` · ${(activeAudioSampleRate / 1000).toFixed(1)} kHz · ${activeAudioDurationSec.toFixed(1)} s` : ''}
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

                  {activeAudioDurationSec > 0 && (
                    <button
                      type="button"
                      onClick={handleRestartAudio}
                      title="Restart audio from beginning"
                      aria-label="Restart audio from beginning"
                      className="p-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}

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

              {/* Audio playback scrubber & level meter for real audio files / broadcast clip */}
              {activeAudioDurationSec > 0 && (
                <div className="flex flex-wrap items-center gap-3 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2">
                  <span className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] whitespace-nowrap shrink-0">
                    {formatTimeSec(audioCursorSec)} / {formatTimeSec(activeAudioDurationSec)}
                  </span>
                  <input
                    type="range"
                    aria-label="Audio playback position"
                    data-testid="audio-progress-scrubber"
                    min={0}
                    max={Math.max(0.1, activeAudioDurationSec)}
                    step={0.05}
                    value={Math.min(activeAudioDurationSec, audioCursorSec)}
                    onChange={(e) => {
                      const sec = Number(e.target.value);
                      dualAudio.seekToSec(sec);
                      setAudioCursorSec(sec);
                    }}
                    className="flex-1 min-w-[120px] accent-[var(--accent-primary)]"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Volume2 className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    <div className="w-16 h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-100"
                        style={{ width: `${audioLevelPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {dualAudio.audioCtxError && (
                <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{dualAudio.audioCtxError}</span>
                </div>
              )}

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

                  <button
                    type="button"
                    onClick={handleRestartVideo}
                    title="Restart video from frame 0"
                    aria-label="Restart video from frame 0"
                    className="p-1.5 rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  {activeVideoUrl && (
                    <button
                      type="button"
                      data-testid="video-audio-toggle"
                      onClick={() => {
                        const next = !videoAudioEnabled;
                        setVideoAudioEnabled(next);
                        const v = videoElRef.current;
                        if (v) {
                          v.muted = !next;
                          if (next && videoOrigPlaying) {
                            void v.play().catch(() => {});
                          }
                        }
                      }}
                      aria-pressed={videoAudioEnabled}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                        videoAudioEnabled
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                      }`}
                    >
                      {videoAudioEnabled ? (
                        <>
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Video audio on</span>
                        </>
                      ) : (
                        <>
                          <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Hear video audio</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Separate Video Source Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="video-source-sample"
                  onClick={() => {
                    setVideoMode('sample-video');
                    setVideoDurationSec(12.0);
                    setVideoResolution({ w: 320, h: 180 });
                    setVideoCurrentSec(0);
                    setVideoReady(false);
                    setVideoError(null);
                  }}
                  aria-pressed={videoMode === 'sample-video'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                    videoMode === 'sample-video'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Film className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sample video (with speech)</span>
                </button>
                <button
                  type="button"
                  data-testid="video-source-card"
                  onClick={() => {
                    setVideoMode('test-card');
                    setVideoAudioEnabled(false);
                    setVideoError(null);
                  }}
                  aria-pressed={videoMode === 'test-card'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                    videoMode === 'test-card'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Test card</span>
                </button>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] cursor-pointer text-[var(--text-primary)]">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{uploadedVideoFileName ? 'Replace video' : `Upload video ≤${MAX_VIDEO_CLIP_SEC}s`}</span>
                  <input
                    data-testid="video-file-input"
                    type="file"
                    accept="video/*"
                    onChange={handleVideoUpload}
                    className="hidden"
                  />
                </label>
              </div>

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

              {/* Quality readout + scanline lock bar */}
              <div
                data-testid="video-quality-readout"
                className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 text-xs font-mono tabular-nums"
              >
                <span className="text-[var(--text-primary)] truncate">
                  Row {activeScanRow + 1}/{FRAME_H} · {activeVideoLabel}
                  {activeVideoUrl && videoDurationSec
                    ? ` (${formatTimeSec(videoCurrentSec)} / ${formatTimeSec(videoDurationSec)})`
                    : ''}
                  {activeVideoUrl && videoResolution ? ` · ${videoResolution.w}×${videoResolution.h}` : ''}
                </span>
                <span className="text-[var(--accent-primary)] font-semibold">
                  PSNR: {videoResult.psnrDb.toFixed(1)} dB · NRMSE: {videoResult.nrmsePct.toFixed(1)}% · Sync: {videoResult.syncLockPct.toFixed(0)}%
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setAutoSweepScan((v) => !v)}
                  aria-pressed={autoSweepScan}
                  className={`px-2.5 py-1 rounded border font-medium transition-colors ${
                    autoSweepScan
                      ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--bg-surface-muted)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  {autoSweepScan ? 'Auto-sweep: On' : 'Scan row locked'}
                </button>
                <label className="flex items-center gap-2 flex-1 min-w-[160px]">
                  <span className="text-[var(--text-secondary)] shrink-0">Inspect row</span>
                  <input
                    type="range"
                    min={0}
                    max={FRAME_H - 1}
                    value={activeScanRow}
                    onChange={(e) => {
                      setAutoSweepScan(false);
                      setActiveScanRow(Number(e.target.value));
                    }}
                    className="flex-1 accent-[var(--accent-primary)]"
                  />
                  <span className="font-mono tabular-nums text-[var(--text-primary)] w-7 text-right">
                    {activeScanRow + 1}
                  </span>
                </label>
              </div>

              {/* Visually-hidden (NOT display:none) HTML5 video element so browsers actively decode every frame */}
              <video
                ref={videoElRef}
                src={activeVideoUrl ?? undefined}
                loop
                muted={!videoAudioEnabled}
                playsInline
                preload="auto"
                onCanPlay={() => {
                  setVideoReady(true);
                  const v = videoElRef.current;
                  if (v && activeVideoUrl && videoOrigPlaying) {
                    void v.play().catch(() => {});
                  }
                }}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (Number.isFinite(v.duration) && v.duration > 0) {
                    setVideoDurationSec(v.duration);
                  }
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    setVideoResolution({ w: v.videoWidth, h: v.videoHeight });
                  }
                }}
                onError={() => {
                  if (activeVideoUrl) {
                    setVideoError('Browser could not decode this video clip format. Try H.264 MP4 or VP8/VP9 WebM.');
                  }
                }}
                className="fixed top-0 left-0 w-px h-px opacity-0 pointer-events-none"
                aria-hidden="true"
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
          <div className="lg:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5 lg:sticky lg:top-4 min-w-0">
            {/* 1. Audio source selection (Video has its own separate selector below) */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                1. Audio source
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="source-human-voice"
                  onClick={() => setAudioMode('human-voice')}
                  aria-pressed={audioMode === 'human-voice'}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md border text-[11px] font-medium transition-colors ${
                    audioMode === 'human-voice'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Human voice</span>
                </button>
                <button
                  type="button"
                  data-testid="source-audio-file"
                  onClick={() => setAudioMode('audio-file')}
                  aria-pressed={audioMode === 'audio-file'}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md border text-[11px] font-medium transition-colors ${
                    audioMode === 'audio-file'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Music className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Audio file</span>
                </button>
                <button
                  type="button"
                  data-testid="source-live-mic"
                  onClick={() => setAudioMode('live-mic')}
                  aria-pressed={audioMode === 'live-mic'}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors ${
                    audioMode === 'live-mic'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Live mic</span>
                </button>
                <button
                  type="button"
                  data-testid="source-built-in"
                  onClick={() => setAudioMode('built-in')}
                  aria-pressed={audioMode === 'built-in'}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors ${
                    audioMode === 'built-in'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Test tone</span>
                </button>
              </div>

              {audioMode === 'human-voice' && (
                <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5 text-xs space-y-1">
                  <div className="font-medium text-[var(--text-primary)]">{DEFAULT_VOICE_LABEL}</div>
                  {voiceStatus === 'loading' && (
                    <div className="text-[11px] text-[var(--text-muted)]">Loading human voice sample…</div>
                  )}
                  {voiceStatus === 'ready' && voiceBuffer && (
                    <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                      Ready · {(voiceBuffer.length / voiceSampleRate).toFixed(1)} s · {(voiceSampleRate / 1000).toFixed(1)} kHz mono
                    </div>
                  )}
                  {voiceStatus === 'error' && (
                    <div className="text-[11px] text-rose-600 dark:text-rose-400">
                      Could not load bundled human voice clip. Upload an audio file or switch to Test tone.
                    </div>
                  )}
                </div>
              )}

              {audioMode === 'live-mic' && (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    data-testid="live-mic-toggle"
                    onClick={() => {
                      if (dualAudio.micActive) dualAudio.stopMic();
                      else void dualAudio.startMic();
                    }}
                    className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md border text-xs font-medium transition-colors ${
                      dualAudio.micActive
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'border-[var(--accent-primary)] text-[var(--accent-primary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {dualAudio.micActive ? (
                      <>
                        <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Stop live microphone</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Enable live microphone</span>
                      </>
                    )}
                  </button>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Use headphones when monitoring live voice to avoid speaker feedback.
                  </p>
                  {dualAudio.micError && (
                    <div
                      role="alert"
                      data-testid="live-mic-error"
                      className="flex items-start gap-1.5 rounded border border-rose-500/40 bg-rose-500/10 p-2 text-xs text-rose-700 dark:text-rose-300"
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{dualAudio.micError}</span>
                    </div>
                  )}
                </div>
              )}

              {audioMode === 'built-in' && (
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

              {audioMode === 'audio-file' && (
                <div className="space-y-2 pt-1">
                  <label className="flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] cursor-pointer text-xs text-[var(--text-primary)]">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{audioFileName ? 'Replace audio file' : 'Upload audio (WAV/MP3/M4A)'}</span>
                    <input
                      data-testid="audio-file-input"
                      type="file"
                      accept="audio/*"
                      onChange={handleAudioUpload}
                      className="hidden"
                    />
                  </label>
                  {audioFileName && (
                    <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 truncate">
                      Loaded: {audioFileName} ({(customAudioSampleRate / 1000).toFixed(1)} kHz)
                    </div>
                  )}
                  {audioError && (
                    <div role="alert" className="flex items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{audioError}</span>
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
