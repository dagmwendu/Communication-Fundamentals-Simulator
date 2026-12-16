import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Antenna, FileAudio2, Sliders } from 'lucide-react';
import { PageTemplate, type FormulaItem, type ReadoutItem } from '../PageTemplate';
import { SpectrumPlot } from '../plots';
import {
  DEFAULT_LIVE_CONFIG,
  DEFAULT_WBFM_CONFIG,
  type CFileStatistics,
  type DeemphasisKind,
  type FirWindowKind,
  type LiveFrontEndConfig,
  type LiveFrontEndResult,
  type RecordingMeta,
  type SavedLabProfile,
  type SdrLabMode,
  type SpectrogramMatrix,
  type WbfmConfig,
  type WbfmPipelineResult,
} from '../../engine/rtlSdrLab';
import {
  INITIAL_TELEMETRY,
  RtlSdrLabClient,
  describeLocalConnectionError,
  type ConfigureResponse,
  type LocalDeviceCapabilities,
  type LocalSdrDevice,
  type LocalServiceHealth,
  type StreamTelemetry,
} from '../../engine/rtlSdrLabClient';
import type { LabWorkerRequest, LabWorkerResponse } from '../../engine/rtlSdrLab.worker';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { HeatmapSpectrogramPlot } from './lab/HeatmapSpectrogramPlot';
import { LiveControlPanel } from './lab/LiveControlPanel';
import { RecordedInfoPanel, type EditableRecordingParams } from './lab/RecordedInfoPanel';
import { RecoveredAudioPlayer } from './lab/RecoveredAudioPlayer';
import { WbfmStageInspector } from './lab/WbfmStageInspector';

const PROFILES_STORAGE_KEY = 'rtl_sdr_lab_profiles_v1';
const FILE_PARAMS_STORAGE_KEY = 'rtl_sdr_lab_file_params_v1';
const RECORDING_META_URL = '/recordings/fm_102_1_iq.meta.json';
const RECORDING_CFILE_URL = '/recordings/fm_102_1_iq.cfile';

const DEFAULT_REC_PARAMS: EditableRecordingParams = {
  centerFreqHz: 102_100_000,
  captureSampleRateHz: 2_400_000,
  recordedSampleRateHz: 240_000,
  decimation: 10,
  gainDb: 35,
  ppm: null,
  lpfCutoffHz: 100_000,
  lpfTransitionHz: 30_000,
};

function paramsFromMeta(m: RecordingMeta | null): EditableRecordingParams {
  return {
    centerFreqHz: m?.recording?.centerFrequencyHz ?? m?.centerFreqHz ?? DEFAULT_REC_PARAMS.centerFreqHz,
    captureSampleRateHz:
      m?.recording?.hardwareSampleRateHz ?? m?.channelFilter?.inputSampleRateHz ?? m?.captureSampleRateHz ?? DEFAULT_REC_PARAMS.captureSampleRateHz,
    recordedSampleRateHz:
      m?.recording?.fileSampleRateHz ?? m?.fileSink?.sampleRateHz ?? m?.recordedSampleRateHz ?? DEFAULT_REC_PARAMS.recordedSampleRateHz,
    decimation: m?.channelFilter?.decimation ?? DEFAULT_REC_PARAMS.decimation,
    gainDb: m?.recording?.rfGainDb ?? DEFAULT_REC_PARAMS.gainDb,
    ppm: m?.recording?.ppm ?? null,
    lpfCutoffHz: m?.channelFilter?.cutoffFrequencyHz ?? DEFAULT_REC_PARAMS.lpfCutoffHz,
    lpfTransitionHz: m?.channelFilter?.transitionWidthHz ?? DEFAULT_REC_PARAMS.lpfTransitionHz,
  };
}

function loadFileParamsMap(): Record<string, EditableRecordingParams> {
  try {
    const raw = localStorage.getItem(FILE_PARAMS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveFileParamsEntry(key: string, params: EditableRecordingParams): void {
  try {
    const map = loadFileParamsMap();
    map[key] = params;
    localStorage.setItem(FILE_PARAMS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

const FORMULAS: FormulaItem[] = [
  { label: 'FM Discriminator', tex: 'f_i[n] = \\frac{f_s}{2\\pi}\\arg\\!\\left(x[n]x^*[n-1]\\right)' },
  { label: 'De-emphasis', tex: 'H(s) = \\frac{1}{1+s\\tau}' },
  { label: 'Stereo Subcarrier', tex: 'c_{38}[n] = \\sin\\!\\left(2\\theta_{19}[n]\\right)' },
];

function loadSavedProfiles(): SavedLabProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistProfiles(profiles: SavedLabProfile[]): void {
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // ignore storage quota errors
  }
}

export function RtlSdrPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  // Strictly TWO operating modes — NO synthetic mode, NO WebUSB fallback
  const [mode, setMode] = useState<SdrLabMode>('recorded');

  // Shared WBFM controls
  const [wbfmCfg, setWbfmCfg] = useState<WbfmConfig>(DEFAULT_WBFM_CONFIG);
  const [selectedStageId, setSelectedStageId] = useState<string>('channel_filter');

  // Spectrum / Waterfall display controls
  const [freqAxisMode, setFreqAxisMode] = useState<'relative' | 'absolute'>('relative');
  const [wfFftSize, setWfFftSize] = useState<number>(512);
  const [wfOverlap, setWfOverlap] = useState<number>(0.5);
  const [wfWindow, setWfWindow] = useState<FirWindowKind>('hann');
  const [wfMinDb, setWfMinDb] = useState<number>(-95);
  const [wfMaxDb, setWfMaxDb] = useState<number>(-15);

  // Live mode state (native local Python service on 127.0.0.1)
  const [serviceUrl, setServiceUrl] = useState('http://127.0.0.1:8765');
  const [serviceToken, setServiceToken] = useState('');
  const [health, setHealth] = useState<LocalServiceHealth | null>(null);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [devices, setDevices] = useState<LocalSdrDevice[]>([]);
  const [selectedDeviceIndex, setSelectedDeviceIndex] = useState<number | null>(null);
  const [capabilities, setCapabilities] = useState<LocalDeviceCapabilities | null>(null);
  const [lastConfigure, setLastConfigure] = useState<ConfigureResponse | null>(null);
  const [telemetry, setTelemetry] = useState<StreamTelemetry>(INITIAL_TELEMETRY);
  const [liveCfg, setLiveCfg] = useState<LiveFrontEndConfig>(DEFAULT_LIVE_CONFIG);
  const [liveFrontEnd, setLiveFrontEnd] = useState<LiveFrontEndResult | null>(null);
  const [profiles, setProfiles] = useState<SavedLabProfile[]>(() => loadSavedProfiles());

  // Recorded mode state
  const [meta, setMeta] = useState<RecordingMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [isLoadingRec, setIsLoadingRec] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileWarnings, setFileWarnings] = useState<string[]>([]);
  const [fileStats, setFileStats] = useState<CFileStatistics | null>(null);
  const [loadedSourceLabel, setLoadedSourceLabel] = useState<string>('fm_102_1_iq.cfile');
  const [loadedFileKey, setLoadedFileKey] = useState<string>('fm_102_1_iq.cfile');
  const [isLocalUpload, setIsLocalUpload] = useState(false);
  const [recParams, setRecParams] = useState<EditableRecordingParams>(DEFAULT_REC_PARAMS);
  const recIqRef = useRef<{ i: Float32Array; q: Float32Array; fs: number; centerHz: number; capFs: number; decim: number } | null>(null);

  // Shared DSP results (mode-scoped so Live and Recorded never contaminate each other)
  const [wbfmResult, setWbfmResult] = useState<WbfmPipelineResult | null>(null);
  const [rfWaterfall, setRfWaterfall] = useState<SpectrogramMatrix | null>(null);
  const [audioSpectrogram, setAudioSpectrogram] = useState<SpectrogramMatrix | null>(null);

  // Real Web Audio playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [playTimeSec, setPlayTimeSec] = useState(0);
  const [volume, setVolume] = useState(0.75);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const playStartCtxTimeRef = useRef<number>(0);
  const playOffsetRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  // Dedicated Worker & Local Client refs
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const clientRef = useRef<RtlSdrLabClient | null>(null);
  const liveCfgRef = useRef<LiveFrontEndConfig>(liveCfg);
  const wbfmCfgRef = useRef<WbfmConfig>(wbfmCfg);
  const wfParamsRef = useRef({ wfFftSize, wfOverlap, wfWindow });
  const workerBusyRef = useRef(false);

  useEffect(() => { liveCfgRef.current = liveCfg; }, [liveCfg]);
  useEffect(() => { wbfmCfgRef.current = wbfmCfg; }, [wbfmCfg]);
  useEffect(() => { wfParamsRef.current = { wfFftSize, wfOverlap, wfWindow }; }, [wfFftSize, wfOverlap, wfWindow]);

  if (!clientRef.current) {
    clientRef.current = new RtlSdrLabClient(serviceUrl, serviceToken);
  }
  useEffect(() => {
    clientRef.current?.setConfig(serviceUrl, serviceToken);
  }, [serviceUrl, serviceToken]);

  const stopAudio = useCallback((resetOffset = true) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // ignore already stopped
      }
      sourceNodeRef.current = null;
    }
    setIsPlaying(false);
    if (resetOffset) {
      playOffsetRef.current = 0;
      setPlayTimeSec(0);
    }
  }, []);

  const postToWorker = useCallback((msg: LabWorkerRequest) => {
    workerRef.current?.postMessage(msg);
  }, []);

  // Initialize DSP Web Worker
  useEffect(() => {
    const worker = new Worker(new URL('../../engine/rtlSdrLab.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;

    worker.onmessage = (ev: MessageEvent<LabWorkerResponse>) => {
      workerBusyRef.current = false;
      const msg = ev.data;
      if (msg.type === 'error') {
        setFileError(msg.message);
        return;
      }
      if (msg.type === 'cfile_result') {
        if (!msg.validation.ok) {
          setFileError(msg.validation.error ?? 'Recording validation failed.');
          setFileWarnings(msg.validation.warnings);
          setFileStats(null);
          setWbfmResult(null);
          setRfWaterfall(null);
          setAudioSpectrogram(null);
          recIqRef.current = null;
          return;
        }
        setFileError(null);
        setFileWarnings(msg.validation.warnings);
        if (msg.validation.stats) setFileStats(msg.validation.stats);
        if (msg.i && msg.q && msg.iqSampleRateHz) {
          recIqRef.current = {
            i: msg.i,
            q: msg.q,
            fs: msg.iqSampleRateHz,
            centerHz: msg.iqCenterFreqHz ?? 102_100_000,
            capFs: 2_400_000,
            decim: 10,
          };
        }
        if (msg.wbfm) setWbfmResult(msg.wbfm);
        if (msg.rfWaterfall) setRfWaterfall(msg.rfWaterfall);
        if (msg.audioSpectrogram) setAudioSpectrogram(msg.audioSpectrogram);
      } else if (msg.type === 'live_result') {
        setLiveFrontEnd(msg.frontEnd);
        setWbfmResult(msg.wbfm);
        setRfWaterfall(msg.rfWaterfall);
        setAudioSpectrogram(msg.audioSpectrogram);
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  // Load Recorded metadata + binary .cfile (honestly rejecting missing files / HTML fallback!)
  const fetchRecordedAsset = useCallback(async () => {
    setIsLoadingRec(true);
    setMetaError(null);
    setFileError(null);
    setFileWarnings([]);
    stopAudio(true);

    let loadedMeta: RecordingMeta | null = null;
    try {
      const mResp = await fetch(RECORDING_META_URL, { cache: 'no-store' });
      if (!mResp.ok) throw new Error(`HTTP ${mResp.status} fetching ${RECORDING_META_URL}`);
      const mCt = mResp.headers.get('content-type') ?? '';
      if (mCt.includes('text/html')) throw new Error('Metadata URL returned HTML instead of JSON.');
      loadedMeta = (await mResp.json()) as RecordingMeta;
      setMeta(loadedMeta);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : String(err));
    }

    try {
      const cResp = await fetch(RECORDING_CFILE_URL, { cache: 'no-store' });
      if (!cResp.ok) {
        throw new Error(`Recording binary not found at ${RECORDING_CFILE_URL} (HTTP ${cResp.status}).`);
      }
      const ct = cResp.headers.get('content-type');
      const buf = await cResp.arrayBuffer();
      const metaDefaults = paramsFromMeta(loadedMeta);
      const fileKey = loadedMeta?.recording?.filename ?? loadedMeta?.file ?? 'fm_102_1_iq.cfile';
      const savedMap = loadFileParamsMap();
      const activeParams = savedMap[fileKey] ?? metaDefaults;
      setIsLocalUpload(false);
      setLoadedFileKey(fileKey);
      setLoadedSourceLabel(fileKey);
      setRecParams(activeParams);

      postToWorker({
        type: 'validate_and_process_cfile',
        requestId: ++reqIdRef.current,
        buffer: buf,
        contentType: ct,
        recordedSampleRateHz: activeParams.recordedSampleRateHz,
        centerFreqHz: activeParams.centerFreqHz,
        originalCaptureRateHz: activeParams.captureSampleRateHz,
        decimationApplied: activeParams.decimation,
        expectedSha256: loadedMeta?.captureStatistics?.sha256 ?? loadedMeta?.sha256 ?? null,
        wbfm: wbfmCfgRef.current,
        waterfallFftSize: wfParamsRef.current.wfFftSize,
        waterfallOverlap: wfParamsRef.current.wfOverlap,
        waterfallWindow: wfParamsRef.current.wfWindow,
      });
    } catch (err) {
      setFileStats(null);
      setWbfmResult(null);
      setRfWaterfall(null);
      setAudioSpectrogram(null);
      recIqRef.current = null;
      setFileError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoadingRec(false);
    }
  }, [postToWorker, stopAudio]);

  // Open a user-selected real local .cfile into the exact same validator & shared WBFM chain
  const handleSelectLocalFile = useCallback(
    async (file: File) => {
      stopAudio(true);
      setIsLoadingRec(true);
      setFileError(null);
      try {
        const buf = await file.arrayBuffer();
        const fileKey = `${file.name}:${file.size}`;
        const savedMap = loadFileParamsMap();
        const activeParams = savedMap[fileKey] ?? paramsFromMeta(meta);
        setIsLocalUpload(true);
        setLoadedFileKey(fileKey);
        setLoadedSourceLabel(file.name);
        setRecParams(activeParams);
        postToWorker({
          type: 'validate_and_process_cfile',
          requestId: ++reqIdRef.current,
          buffer: buf,
          contentType: file.type || 'application/octet-stream',
          recordedSampleRateHz: activeParams.recordedSampleRateHz,
          centerFreqHz: activeParams.centerFreqHz,
          originalCaptureRateHz: activeParams.captureSampleRateHz,
          decimationApplied: activeParams.decimation,
          expectedSha256: null,
          wbfm: wbfmCfgRef.current,
          waterfallFftSize: wfParamsRef.current.wfFftSize,
          waterfallOverlap: wfParamsRef.current.wfOverlap,
          waterfallWindow: wfParamsRef.current.wfWindow,
        });
      } catch (err) {
        setFileError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoadingRec(false);
      }
    },
    [meta, postToWorker, stopAudio],
  );

  // Auto-fetch Recorded asset when entering Recorded mode
  useEffect(() => {
    if (mode === 'recorded') {
      clientRef.current?.closeStreamSocket();
      setLiveFrontEnd(null);
      setTelemetry(INITIAL_TELEMETRY);
      void fetchRecordedAsset();
    } else {
      stopAudio(true);
      setWbfmResult(null);
      setRfWaterfall(null);
      setAudioSpectrogram(null);
    }
    return () => {
      clientRef.current?.closeStreamSocket();
    };
  }, [mode, fetchRecordedAsset, stopAudio]);

  // Reprocess Recorded IQ when WBFM, waterfall, or editable per-file capture params change
  useEffect(() => {
    if (mode !== 'recorded' || !recIqRef.current) return;
    const { i, q } = recIqRef.current;
    recIqRef.current.fs = recParams.recordedSampleRateHz;
    recIqRef.current.centerHz = recParams.centerFreqHz;
    recIqRef.current.capFs = recParams.captureSampleRateHz;
    recIqRef.current.decim = recParams.decimation;
    postToWorker({
      type: 'reprocess_iq',
      requestId: ++reqIdRef.current,
      source: 'recorded',
      i,
      q,
      sampleRateHz: recParams.recordedSampleRateHz,
      centerFreqHz: recParams.centerFreqHz,
      originalCaptureRateHz: recParams.captureSampleRateHz,
      decimationApplied: recParams.decimation,
      wbfm: wbfmCfg,
      waterfallFftSize: wfFftSize,
      waterfallOverlap: wfOverlap,
      waterfallWindow: wfWindow,
    });
  }, [mode, recParams, wbfmCfg, wfFftSize, wfOverlap, wfWindow, postToWorker]);

  const handleRecParamsChange = useCallback(
    (next: EditableRecordingParams) => {
      setRecParams(next);
      saveFileParamsEntry(loadedFileKey, next);
    },
    [loadedFileKey],
  );

  const handleResetRecParams = useCallback(() => {
    const defaults = paramsFromMeta(meta);
    setRecParams(defaults);
    try {
      const map = loadFileParamsMap();
      delete map[loadedFileKey];
      localStorage.setItem(FILE_PARAMS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  }, [meta, loadedFileKey]);

  // Local Python service handlers
  const handleCheckService = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    setIsConnecting(true);
    setServiceError(null);
    try {
      const h = await client.health();
      setHealth(h);
      const list = await client.listDevices();
      setDevices(list);
      if (list.length > 0) {
        const idx = h.selectedDeviceIndex ?? list[0].index;
        setSelectedDeviceIndex(idx);
        const caps = await client.getCapabilities(idx);
        setCapabilities(caps);
      } else {
        setSelectedDeviceIndex(null);
        setCapabilities(null);
        setServiceError('Local service is running, but no physical RTL-SDR dongle was detected on USB.');
      }
    } catch (err) {
      setHealth(null);
      setDevices([]);
      setSelectedDeviceIndex(null);
      setCapabilities(null);
      setServiceError(describeLocalConnectionError(err, serviceUrl));
    } finally {
      setIsConnecting(false);
    }
  }, [serviceUrl]);

  const handleSelectDevice = useCallback(async (idx: number) => {
    const client = clientRef.current;
    if (!client) return;
    setServiceError(null);
    try {
      await client.selectDevice(idx);
      setSelectedDeviceIndex(idx);
      const caps = await client.getCapabilities(idx);
      setCapabilities(caps);
    } catch (err) {
      setServiceError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleApplyConfig = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    setServiceError(null);
    try {
      const res = await client.configure({
        centerFreqHz: liveCfg.centerFreqHz,
        sampleRateHz: liveCfg.sampleRateHz,
        gainDb: liveCfg.gainDb,
        autoGain: false,
        ppm: 0,
      });
      setLastConfigure(res);
    } catch (err) {
      setServiceError(err instanceof Error ? err.message : String(err));
    }
  }, [liveCfg]);

  const handleStartStream = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    setServiceError(null);
    try {
      await client.configure({
        centerFreqHz: liveCfg.centerFreqHz,
        sampleRateHz: liveCfg.sampleRateHz,
        gainDb: liveCfg.gainDb,
        autoGain: false,
        ppm: 0,
      });
      await client.startStream();
      client.openStreamSocket({
        onFrame: (buf, tel) => {
          setTelemetry(tel);
          if (!workerBusyRef.current) {
            workerBusyRef.current = true;
            postToWorker({
              type: 'process_live_frame',
              requestId: ++reqIdRef.current,
              buffer: buf,
              frontEnd: liveCfgRef.current,
              wbfm: wbfmCfgRef.current,
              waterfallFftSize: wfParamsRef.current.wfFftSize,
              waterfallOverlap: wfParamsRef.current.wfOverlap,
              waterfallWindow: wfParamsRef.current.wfWindow,
            });
          }
        },
        onStatus: (tel) => setTelemetry(tel),
        onError: (msg, tel) => {
          setTelemetry(tel);
          setServiceError(msg);
        },
      });
    } catch (err) {
      setServiceError(err instanceof Error ? err.message : String(err));
    }
  }, [liveCfg, postToWorker]);

  const handleStopStream = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    client.closeStreamSocket();
    try {
      await client.stopStream();
    } catch {
      // ignore stop errors when disconnecting
    }
  }, []);

  // Web Audio Playback handlers (real decoded L/R only)
  const startPlaybackAt = useCallback(
    (offsetSec: number) => {
      const audio = wbfmResult?.audio;
      if (!audio || audio.left.length === 0) return;
      stopAudio(false);
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') void ctx.resume();

      const buffer = ctx.createBuffer(2, audio.left.length, audio.sampleRateHz);
      buffer.copyToChannel(new Float32Array(audio.left), 0);
      buffer.copyToChannel(new Float32Array(audio.right), 1);

      const gain = ctx.createGain();
      gain.gain.value = volume;
      gain.connect(ctx.destination);
      gainNodeRef.current = gain;

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(gain);
      const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, audio.durationSec - 0.01)));
      playStartCtxTimeRef.current = ctx.currentTime;
      playOffsetRef.current = safeOffset;
      src.start(0, safeOffset);
      sourceNodeRef.current = src;
      setIsPlaying(true);

      const tick = () => {
        const elapsed = ctx.currentTime - playStartCtxTimeRef.current + playOffsetRef.current;
        if (elapsed >= audio.durationSec) {
          stopAudio(true);
          return;
        }
        setPlayTimeSec(elapsed);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [wbfmResult, volume, stopAudio],
  );

  useEffect(() => {
    if (gainNodeRef.current) gainNodeRef.current.gain.value = volume;
  }, [volume]);

  useEffect(() => {
    return () => {
      stopAudio(true);
      clientRef.current?.closeStreamSocket();
      audioCtxRef.current?.close().catch(() => undefined);
    };
  }, [stopAudio]);

  // Saved profiles (localStorage)
  const handleSaveProfile = (name: string) => {
    const next: SavedLabProfile[] = [
      ...profiles,
      { id: `prof_${Date.now()}`, name, updatedAtIso: new Date().toISOString(), frontEnd: liveCfg, wbfm: wbfmCfg },
    ];
    setProfiles(next);
    persistProfiles(next);
  };
  const handleLoadProfile = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    setLiveCfg(p.frontEnd);
    setWbfmCfg(p.wbfm);
  };
  const handleDuplicateProfile = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    const next = [...profiles, { ...p, id: `prof_${Date.now()}`, name: `${p.name} (Copy)`, updatedAtIso: new Date().toISOString() }];
    setProfiles(next);
    persistProfiles(next);
  };
  const handleDeleteProfile = (id: string) => {
    const next = profiles.filter((x) => x.id !== id);
    setProfiles(next);
    persistProfiles(next);
  };

  // Global reset listener
  const handleResetPage = useCallback(() => {
    stopAudio(true);
    setLiveCfg(DEFAULT_LIVE_CONFIG);
    setWbfmCfg(DEFAULT_WBFM_CONFIG);
    setWfFftSize(512);
    setWfOverlap(0.5);
    setWfWindow('hann');
    setWfMinDb(-95);
    setWfMaxDb(-15);
    setSelectedStageId('channel_filter');
  }, [stopAudio]);

  const prevResetRef = useRef(resetCounter);
  useEffect(() => {
    if (resetCounter !== prevResetRef.current) {
      prevResetRef.current = resetCounter;
      handleResetPage();
    }
  }, [resetCounter, handleResetPage]);

  // Display RF Spectrum derived from whichever mode holds real data
  const rfCenterHz = mode === 'live' ? liveCfg.centerFreqHz : recParams.centerFreqHz;

  const rfSpectrum = useMemo(() => {
    if (mode === 'live' && liveFrontEnd) return liveFrontEnd.inputSpectrum;
    const st = wbfmResult?.stages.find((s) => s.id === 'iq_input');
    return st?.spectrum ?? null;
  }, [mode, liveFrontEnd, wbfmResult]);

  const rfSpectrumDisplayFreq = useMemo(() => {
    if (!rfSpectrum) return null;
    if (freqAxisMode === 'relative') return rfSpectrum.freqHz;
    const abs = new Float32Array(rfSpectrum.freqHz.length);
    for (let i = 0; i < abs.length; i++) abs[i] = rfCenterHz + rfSpectrum.freqHz[i];
    return abs;
  }, [rfSpectrum, freqAxisMode, rfCenterHz]);

  const observations = useMemo(() => {
    const lines: string[] = [];
    if (mode === 'recorded') {
      lines.push('Recorded mode strictly bypasses the capture Hamming LPF and ×10 decimation so no double filtering occurs.');
      if (!fileStats) {
        lines.push('No genuine fm_102_1_iq.cfile is currently loaded; no synthetic audio or waterfall is fabricated.');
      } else {
        lines.push(
          `Loaded ${fileStats.complexSamples.toLocaleString()} real complex samples (${fileStats.durationSec.toFixed(2)} s) through the shared 10-stage WBFM receiver.`,
        );
      }
    } else {
      lines.push('Live mode uses native Python hardware control on 127.0.0.1 with binary IQB2 WebSocket streaming (no WebUSB).');
      lines.push(`Active front-end architecture: ${liveCfg.archId} targeting ${(liveCfg.centerFreqHz / 1e6).toFixed(3)} MHz @ ${(liveCfg.sampleRateHz / 1e6).toFixed(3)} MS/s.`);
    }
    if (wbfmResult) {
      lines.push(
        `19 kHz pilot SNR = ${wbfmResult.pilotTelemetry.pilotSnrDb.toFixed(1)} dB (${wbfmResult.pilotTelemetry.outputMode.toUpperCase()} output, de-emphasis = ${wbfmCfg.deemphasis}).`,
      );
    }
    return lines;
  }, [mode, fileStats, liveCfg, wbfmResult, wbfmCfg.deemphasis]);

  const readouts = useMemo<ReadoutItem[]>(() => {
    const activeFs = wbfmResult?.inputSampleRateHz ?? null;
    return [
      {
        id: 'mode',
        label: 'Operating Mode',
        measured: mode === 'live' ? 'LIVE RTL-SDR' : 'RECORDED .CFILE',
        formula: '2 real modes',
        unit: '',
        matchesFormula: true,
      },
      {
        id: 'fs_baseband',
        label: 'WBFM Input Rate',
        measured: activeFs !== null ? (activeFs / 1e3).toFixed(1) : '—',
        formula: '240.0',
        unit: 'kS/s',
        matchesFormula: activeFs !== null ? Math.abs(activeFs - 240_000) < 10_000 : null,
      },
      {
        id: 'peak_dev',
        label: 'Peak FM Deviation',
        measured: wbfmResult ? (wbfmResult.discriminator.peakDeviationHz / 1e3).toFixed(1) : '—',
        formula: '<= 75.0',
        unit: 'kHz',
        matchesFormula: wbfmResult ? wbfmResult.discriminator.peakDeviationHz <= 120_000 : null,
      },
      {
        id: 'pilot_snr',
        label: '19 kHz Pilot SNR',
        measured: wbfmResult ? wbfmResult.pilotTelemetry.pilotSnrDb.toFixed(1) : '—',
        formula: `>= ${wbfmCfg.pilotSnrThresholdDb}`,
        unit: 'dB',
        matchesFormula: wbfmResult ? wbfmResult.pilotTelemetry.pilotDetected : null,
      },
      {
        id: 'audio_rms',
        label: 'Audio RMS Level',
        measured: wbfmResult ? wbfmResult.audio.rmsDbFs.toFixed(1) : '—',
        formula: 'real decoded',
        unit: 'dBFS',
        matchesFormula: wbfmResult ? Number.isFinite(wbfmResult.audio.rmsDbFs) : null,
      },
    ];
  }, [mode, wbfmResult, wbfmCfg.pilotSnrThresholdDb]);

  return (
    <PageTemplate
      groupLabel="Real-World Communication Systems"
      title="Flexible RTL-SDR Laboratory"
      note="Switch strictly between genuine live RTL-SDR hardware (via local Python service on 127.0.0.1) and recorded GNU Radio complex float32 FM I/Q. Both sources share one adaptive 10-stage WBFM receiver with 19 kHz PLL stereo decoding, 50/75 μs de-emphasis, RF waterfall, and audio spectrogram — zero synthetic fallback."
      formulas={FORMULAS}
      observations={observations}
      readouts={readouts}
      onResetPage={handleResetPage}
      visualsAndControls={
        <div className="space-y-5">
          {/* EXACTLY TWO OPERATING MODES */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="RTL-SDR operating mode">
              <button
                type="button"
                role="tab"
                data-testid="mode-tab-live"
                aria-selected={mode === 'live'}
                onClick={() => setMode('live')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                  mode === 'live'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Antenna className="w-4 h-4" /> LIVE RTL-SDR
              </button>
              <button
                type="button"
                role="tab"
                data-testid="mode-tab-recorded"
                aria-selected={mode === 'recorded'}
                onClick={() => setMode('recorded')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                  mode === 'recorded'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                <FileAudio2 className="w-4 h-4" /> RECORDED GNU RADIO FM I/Q
              </button>
            </div>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              2 real modes only · Shared WBFM DSP Worker
            </span>
          </div>

          {/* Mode-Specific Control Panel */}
          {mode === 'live' ? (
            <LiveControlPanel
              serviceUrl={serviceUrl}
              onServiceUrlChange={setServiceUrl}
              token={serviceToken}
              onTokenChange={setServiceToken}
              health={health}
              serviceError={serviceError}
              isConnecting={isConnecting}
              devices={devices}
              selectedDeviceIndex={selectedDeviceIndex}
              capabilities={capabilities}
              lastConfigure={lastConfigure}
              telemetry={telemetry}
              config={liveCfg}
              onConfigChange={setLiveCfg}
              frontEndResult={liveFrontEnd}
              profiles={profiles}
              onSaveProfile={handleSaveProfile}
              onLoadProfile={handleLoadProfile}
              onDuplicateProfile={handleDuplicateProfile}
              onDeleteProfile={handleDeleteProfile}
              onResetDefault={() => setLiveCfg(DEFAULT_LIVE_CONFIG)}
              onCheckService={handleCheckService}
              onSelectDevice={handleSelectDevice}
              onApplyConfig={handleApplyConfig}
              onStartStream={handleStartStream}
              onStopStream={handleStopStream}
            />
          ) : (
            <RecordedInfoPanel
              meta={meta}
              metaError={metaError}
              isLoading={isLoadingRec}
              fileError={fileError}
              fileWarnings={fileWarnings}
              fileStats={fileStats}
              loadedSourceLabel={loadedSourceLabel}
              isLocalUpload={isLocalUpload}
              params={recParams}
              onParamsChange={handleRecParamsChange}
              onResetParams={handleResetRecParams}
              onRetryFetch={() => void fetchRecordedAsset()}
              onSelectLocalFile={(f) => void handleSelectLocalFile(f)}
            />
          )}

          {/* Shared WBFM Receiver Controls */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[var(--accent-primary)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Shared WBFM Demodulator Settings
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">De-emphasis</span>
                <select
                  value={wbfmCfg.deemphasis}
                  onChange={(e) => setWbfmCfg({ ...wbfmCfg, deemphasis: e.target.value as DeemphasisKind })}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                >
                  <option value="50us">50 μs (Ethiopia / Europe / Africa / Asia)</option>
                  <option value="75us">75 μs (North America)</option>
                  <option value="off">Off (Bypassed)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Stereo Mode</span>
                <select
                  value={wbfmCfg.stereoMode}
                  onChange={(e) => setWbfmCfg({ ...wbfmCfg, stereoMode: e.target.value as 'auto' | 'force-mono' })}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                >
                  <option value="auto">Auto (19 kHz PLL)</option>
                  <option value="force-mono">Force Mono (L+R)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">
                  Audio LPF ({(wbfmCfg.audioLpfCutoffHz / 1e3).toFixed(1)} kHz)
                </span>
                <input
                  type="range"
                  min={6_000}
                  max={16_000}
                  step={500}
                  value={wbfmCfg.audioLpfCutoffHz}
                  onChange={(e) => setWbfmCfg({ ...wbfmCfg, audioLpfCutoffHz: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)] mt-2"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">
                  Audio Gain ({wbfmCfg.audioGainDb.toFixed(1)} dB)
                </span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={wbfmCfg.audioGainDb}
                  onChange={(e) => setWbfmCfg({ ...wbfmCfg, audioGainDb: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)] mt-2"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">
                  Fine Freq Correction ({wbfmCfg.digitalCorrectionHz.toFixed(0)} Hz)
                </span>
                <input
                  type="range"
                  min={-25_000}
                  max={25_000}
                  step={100}
                  value={wbfmCfg.digitalCorrectionHz}
                  onChange={(e) => setWbfmCfg({ ...wbfmCfg, digitalCorrectionHz: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)] mt-2"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">
                  Pilot SNR Thresh ({wbfmCfg.pilotSnrThresholdDb} dB)
                </span>
                <input
                  type="range"
                  min={3}
                  max={20}
                  step={1}
                  value={wbfmCfg.pilotSnrThresholdDb}
                  onChange={(e) => setWbfmCfg({ ...wbfmCfg, pilotSnrThresholdDb: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)] mt-2"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Waterfall FFT / Window</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={wfFftSize}
                    onChange={(e) => setWfFftSize(Number(e.target.value))}
                    className="px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                  >
                    <option value={256}>256</option>
                    <option value={512}>512</option>
                    <option value={1024}>1024</option>
                  </select>
                  <select
                    value={wfWindow}
                    onChange={(e) => setWfWindow(e.target.value as FirWindowKind)}
                    className="px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                  >
                    <option value="hann">Hann</option>
                    <option value="hamming">Hamming</option>
                    <option value="blackman">Blackman</option>
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">dB Range ({wfMinDb}..{wfMaxDb})</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    value={wfMinDb}
                    onChange={(e) => setWfMinDb(Math.min(wfMaxDb - 10, Number(e.target.value)))}
                    className="px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                  />
                  <input
                    type="number"
                    value={wfMaxDb}
                    onChange={(e) => setWfMaxDb(Math.max(wfMinDb + 10, Number(e.target.value)))}
                    className="px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                  />
                </div>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs pt-1 text-[var(--text-secondary)]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wbfmCfg.enableDcBlock}
                  onChange={(e) => setWbfmCfg({ ...wbfmCfg, enableDcBlock: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
                DC Blocker
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wbfmCfg.enableExtraNarrowFilter}
                  onChange={(e) => setWbfmCfg({ ...wbfmCfg, enableExtraNarrowFilter: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
                Optional Post-Capture Refinement LPF
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={freqAxisMode === 'absolute'}
                  onChange={(e) => setFreqAxisMode(e.target.checked ? 'absolute' : 'relative')}
                  className="accent-[var(--accent-primary)]"
                />
                Absolute RF Frequency Axis
              </label>
            </div>
          </div>

          {/* Recovered Audio Player */}
          <RecoveredAudioPlayer
            audio={wbfmResult?.audio ?? null}
            isPlaying={isPlaying}
            currentTimeSec={playTimeSec}
            volume={volume}
            onVolumeChange={setVolume}
            onPlay={() => startPlaybackAt(playOffsetRef.current)}
            onPause={() => {
              if (audioCtxRef.current) {
                playOffsetRef.current = audioCtxRef.current.currentTime - playStartCtxTimeRef.current + playOffsetRef.current;
              }
              stopAudio(false);
            }}
            onStop={() => stopAudio(true)}
            onReplay={() => startPlaybackAt(0)}
            sourceLabel={mode === 'live' ? `live_${(liveCfg.centerFreqHz / 1e6).toFixed(1)}mhz` : loadedSourceLabel}
          />

          {/* RF Spectrum + RF Waterfall + Audio Spectrogram */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {rfSpectrum && rfSpectrumDisplayFreq ? (
              <SpectrumPlot
                title={`RF Baseband Spectrum (${freqAxisMode === 'absolute' ? 'Absolute RF' : 'Relative Offset'})`}
                freqHz={rfSpectrumDisplayFreq}
                traces={[{ label: mode === 'live' ? 'Live I/Q' : 'Recorded I/Q', role: 'modulated', magValues: rfSpectrum.magDb }]}
                yUnit="dBFS"
                minFreqHz={rfSpectrumDisplayFreq[0]}
                maxFreqHz={rfSpectrumDisplayFreq[rfSpectrumDisplayFreq.length - 1]}
                height={240}
                testId="lab-rf-spectrum"
              />
            ) : (
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 flex items-center justify-center min-h-[240px] text-xs text-[var(--text-muted)] text-center">
                RF Spectrum awaits genuine complex I/Q data ({mode === 'live' ? 'connect rtl_sdr_local' : 'load .cfile recording'}).
              </div>
            )}

            <HeatmapSpectrogramPlot
              title="RF Waterfall (STFT Time × Frequency)"
              matrix={rfWaterfall}
              emptyMessage={mode === 'live' ? 'No live I/Q frames yet.' : 'Load fm_102_1_iq.cfile to render waterfall.'}
              xLabel={freqAxisMode === 'absolute' ? 'RF Frequency' : 'Baseband Offset'}
              freqOffsetHz={freqAxisMode === 'absolute' ? rfCenterHz : 0}
              freqScale={freqAxisMode === 'absolute' ? 1e6 : 1e3}
              freqUnit={freqAxisMode === 'absolute' ? 'MHz' : 'kHz'}
              minDb={wfMinDb}
              maxDb={wfMaxDb}
              height={240}
              testId="lab-rf-waterfall"
            />
          </div>

          <HeatmapSpectrogramPlot
            title="Recovered Audio Spectrogram (Synced with Playback Cursor)"
            matrix={audioSpectrogram}
            emptyMessage="No recovered audio yet. Demodulate genuine I/Q to view audio spectrogram."
            xLabel="Audio Frequency"
            freqOffsetHz={0}
            freqScale={1e3}
            freqUnit="kHz"
            minDb={-95}
            maxDb={-10}
            playbackTimeSec={isPlaying || playTimeSec > 0 ? playTimeSec : null}
            height={220}
            testId="lab-audio-spectrogram"
          />
        </div>
      }
      chainSection={
        <WbfmStageInspector
          pipeline={wbfmResult}
          selectedStageId={selectedStageId}
          onSelectStage={setSelectedStageId}
          sourceMode={mode}
        />
      }
    />
  );
}
