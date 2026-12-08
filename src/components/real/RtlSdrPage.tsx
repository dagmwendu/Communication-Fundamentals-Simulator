import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Antenna,
  ArrowUpRight,
  Cpu,
  Lock,
  Pause,
  Radio,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Usb,
  Volume2,
  Waves,
} from 'lucide-react';
import { PageTemplate, type FormulaItem, type ReadoutItem } from '../PageTemplate';
import { BodePlot, SpectrumPlot, TimePlot, WaterfallPlot } from '../plots';
import {
  ANTENNA_PROFILES,
  computeDipoleMetrics,
  computeVswrMetrics,
  computeSyntheticAntennaAmplitudeFactor,
  evaluateRtlSdrChain,
  isCellularBandHz,
  R820T_GAIN_STEPS_DB,
  REGIONAL_FM_BANDS,
  SDR_THEORY_CONNECTIONS,
  snapToNearestDiscreteGain,
  SYNTHETIC_SCENARIOS,
  type AmDemodMethod,
  type AntennaProfile,
  type AntennaProfileId,
  type BasebandWaveformKind,
  type DeemphasisProfile,
  type FftLengthOption,
  type FftWindowType,
  type ProvenanceTag,
  type SdrSourceMode,
  type SyntheticScenarioId,
} from '../../engine/rtlSdr';
import {
  checkWebUsbPreflight,
  RtlSdrUsbSession,
  VALID_RTL_SAMPLE_RATES_HZ,
  type SdrDiagnosticError,
  type SdrHardwareCapabilities,
  type SdrHardwareState,
  type SdrTransportKind,
} from '../../engine/rtlSdrWebUsb';
import { RtlSdrBridgeClient } from '../../engine/rtlSdrBridge';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { SdrIqTrajectoryPlot } from './SdrIqTrajectoryPlot';
import { SdrStageChainSection } from './SdrStageChainSection';
import { useSdrAudio } from './useSdrAudio';

const FORMULAS: FormulaItem[] = [
  { label: 'FM arctan', tex: 'f_i[n] = \\frac{f_{s,\\text{dec}}}{2\\pi}\\arg\\!\\left(z[n]z^*[n-1]\\right)' },
  { label: 'Dipole', tex: '\\lambda = \\frac{c}{f},\\; L_{\\text{arm}} = k\\frac{\\lambda}{4}' },
  { label: 'VSWR', tex: '|\\Gamma| = \\frac{\\text{VSWR}-1}{\\text{VSWR}+1}' },
];

function ProvenancePill({ tag }: { tag: ProvenanceTag | 'NOT CONNECTED' }) {
  const cls =
    tag === 'MEASURED'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
      : tag === 'ESTIMATED'
      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40'
      : tag === 'THEORETICAL'
      ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/40'
      : tag === 'NOT CONNECTED'
      ? 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/40'
      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40';
  return (
    <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border whitespace-nowrap ${cls}`}>
      {tag}
    </span>
  );
}

export function RtlSdrPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);

  // Two strict modes: LIVE RTL-SDR | SYNTHETIC SDR LAB
  const [sourceMode, setSourceMode] = useState<SdrSourceMode>('synthetic');
  const [transportKind, setTransportKind] = useState<SdrTransportKind>('webusb');

  // Hardware lifecycle state (11 states)
  const [hwState, setHwState] = useState<SdrHardwareState>('NOT CONNECTED');
  const [hwDetail, setHwDetail] = useState<string>('No RTL-SDR dongle connected.');
  const [hwError, setHwError] = useState<SdrDiagnosticError | null>(null);
  const [hwCaps, setHwCaps] = useState<SdrHardwareCapabilities | null>(null);
  const [liveIqPacket, setLiveIqPacket] = useState<Uint8Array | null>(null);
  const [lastLiveAtMs, setLastLiveAtMs] = useState<number>(0);
  const [liveStale, setLiveStale] = useState(false);
  const [bridgeUrl, setBridgeUrl] = useState('ws://127.0.0.1:8765');
  const [bridgeToken, setBridgeToken] = useState('');
  const [bridgeDrops, setBridgeDrops] = useState(0);
  const [bridgeOverflow, setBridgeOverflow] = useState(false);

  const usbSessionRef = useRef<RtlSdrUsbSession | null>(null);
  const bridgeClientRef = useRef<RtlSdrBridgeClient | null>(null);
  const liveAudioPushRef = useRef<((pkt: Uint8Array) => void) | null>(null);

  // RF Tuner & Demodulator Controls
  const [centerFreqMHz, setCenterFreqMHz] = useState(98.1);
  const [tuningOffsetKHz, setTuningOffsetKHz] = useState(0);
  const [sampleRateHz, setSampleRateHz] = useState(1_024_000);
  const [gainDb, setGainDb] = useState(28.0);
  const [autoAgc, setAutoAgc] = useState(false);
  const [ppmOffset, setPpmOffset] = useState(0);
  const [scheme, setScheme] = useState<'WBFM' | 'NFM' | 'AM'>('WBFM');
  const [nfmDeviationHz, setNfmDeviationHz] = useState(5_000);
  const [amDemodMethod, setAmDemodMethod] = useState<AmDemodMethod>('envelope');
  const [amSyncErrorHz, setAmSyncErrorHz] = useState(0);
  const [deemphasis, setDeemphasis] = useState<DeemphasisProfile>('50us');
  const [stereoDecodeMode, setStereoDecodeMode] = useState<'stereo' | 'mono'>('stereo');
  const [pilotPhaseErrorDeg, setPilotPhaseErrorDeg] = useState(0);
  const [squelchSnrDb, setSquelchSnrDb] = useState(2.0);
  const [audioGain, setAudioGain] = useState(1.0);

  // Spectrum & Waterfall Analyzer Controls
  const [fftLength, setFftLength] = useState<FftLengthOption>(4096);
  const [fftWindow, setFftWindow] = useState<FftWindowType>('hann');
  const [specDisplayUnit, setSpecDisplayUnit] = useState<'dBFS' | 'dBFS_Hz'>('dBFS');
  const [freqAxisMode, setFreqAxisMode] = useState<'relative' | 'absolute'>('relative');
  const [peakHoldEnabled, setPeakHoldEnabled] = useState(false);
  const [avgAlpha, setAvgAlpha] = useState<number>(1.0); // 1.0 = no averaging, 0.25 = smooth
  const [waterfallSpeedMs, setWaterfallSpeedMs] = useState<number>(110);
  const [waterfallDbMin, setWaterfallDbMin] = useState<number>(-90);
  const [waterfallDbMax, setWaterfallDbMax] = useState<number>(0);
  const [calOffsetInput, setCalOffsetInput] = useState<string>('');
  const [showComparePanel, setShowComparePanel] = useState(false);

  // Synthetic SDR Lab Controls
  const [scenarioId, setScenarioId] = useState<SyntheticScenarioId>('fm_stereo');
  const [simCarrierAmp, setSimCarrierAmp] = useState(0.72);
  const [simMsgFreqHz, setSimMsgFreqHz] = useState(440);
  const [simWaveform, setSimWaveform] = useState<BasebandWaveformKind>('sum_of_tones');
  const [simFmDevHz, setSimFmDevHz] = useState(75_000);
  const [simAmDepth, setSimAmDepth] = useState(0.7);
  const [simStereoPilot, setSimStereoPilot] = useState(true);
  const [simSnrDb, setSimSnrDb] = useState(32);
  const [simIntDb, setSimIntDb] = useState(-18);
  const [simIntSpacingKHz, setSimIntSpacingKHz] = useState(300);
  const [simDriftHz, setSimDriftHz] = useState(0);
  const [simMultipath, setSimMultipath] = useState(0);
  const [simImdDrive, setSimImdDrive] = useState(0);
  const [simAdcBits, setSimAdcBits] = useState(8);

  // Antenna Profile & Theoretical Calculators
  const [antennaProfileId, setAntennaProfileId] = useState<AntennaProfileId>('fm_dipole');
  const [customAntenna, setCustomAntenna] = useState<AntennaProfile>({
    ...ANTENNA_PROFILES[4],
  });
  const [dipoleFreqMHz, setDipoleFreqMHz] = useState(98.1);
  const [shorteningFactor, setShorteningFactor] = useState(0.95);
  const [vswrValue, setVswrValue] = useState(1.3);

  // Frame ticker for animated DSP & waterfall
  const [frameTick, setFrameTick] = useState(0);

  // Stateful Spectrum Peak Hold / Exponential Average buffers
  const peakHoldRef = useRef<Float32Array | null>(null);
  const avgSpecRef = useRef<Float32Array | null>(null);

  const webUsbPreflight = useMemo(() => checkWebUsbPreflight(), []);

  const calibrationOffsetDb = useMemo(() => {
    const trimmed = calOffsetInput.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }, [calOffsetInput]);

  const activeAntennaProfile = useMemo(() => {
    if (antennaProfileId === 'custom') return customAntenna;
    return ANTENNA_PROFILES.find((a) => a.id === antennaProfileId) ?? ANTENNA_PROFILES[0];
  }, [antennaProfileId, customAntenna]);

  const syntheticAntennaFactor = useMemo(
    () =>
      computeSyntheticAntennaAmplitudeFactor(
        activeAntennaProfile,
        centerFreqMHz * 1e6,
        vswrValue,
      ),
    [activeAntennaProfile, centerFreqMHz, vswrValue],
  );

  // Clear Peak Hold & Exponential Average when scale/span changes
  useEffect(() => {
    peakHoldRef.current = null;
    avgSpecRef.current = null;
  }, [centerFreqMHz, sampleRateHz, fftLength, fftWindow, sourceMode, specDisplayUnit, scenarioId]);

  // Animation / Waterfall timer
  useEffect(() => {
    const id = window.setInterval(() => {
      setFrameTick((t) => t + 1);
    }, waterfallSpeedMs);
    return () => window.clearInterval(id);
  }, [waterfallSpeedMs]);

  // Stale stream watchdog in LIVE mode
  useEffect(() => {
    if (sourceMode !== 'live' || hwState !== 'STREAMING LIVE I/Q') {
      setLiveStale(false);
      return;
    }
    const id = window.setInterval(() => {
      if (lastLiveAtMs > 0 && Date.now() - lastLiveAtMs > 1800) {
        setLiveStale(true);
        setHwState('STREAM INTERRUPTED');
        setHwDetail('No I/Q packets received for >1.8 s — displayed readings are STALE.');
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [sourceMode, hwState, lastLiveAtMs]);

  // Cleanup connections on unmount
  useEffect(() => {
    return () => {
      void usbSessionRef.current?.disconnect();
      bridgeClientRef.current?.disconnect();
    };
  }, []);

  // Push live retuning to connected WebUSB or Bridge transport
  useEffect(() => {
    if (sourceMode !== 'live') return;
    if (transportKind === 'webusb' && usbSessionRef.current?.isConnected) {
      usbSessionRef.current.queueConfigUpdate({
        centerFreqHz: Math.round(centerFreqMHz * 1e6),
        sampleRateHz,
        gainDb: autoAgc ? null : gainDb,
        ppm: ppmOffset,
      });
    } else if (transportKind === 'bridge' && bridgeClientRef.current?.isConnected) {
      bridgeClientRef.current.sendConfig({
        centerFreqHz: Math.round(centerFreqMHz * 1e6),
        sampleRateHz,
        gainDb: autoAgc ? null : gainDb,
        autoAgc,
        ppm: ppmOffset,
      });
    }
  }, [sourceMode, transportKind, centerFreqMHz, sampleRateHz, gainDb, autoAgc, ppmOffset]);

  const resetPage = () => {
    void usbSessionRef.current?.disconnect();
    bridgeClientRef.current?.disconnect();
    setHwState('NOT CONNECTED');
    setHwDetail('No RTL-SDR dongle connected.');
    setHwError(null);
    setHwCaps(null);
    setLiveIqPacket(null);
    setLiveStale(false);
    setSourceMode('synthetic');
    applySyntheticScenario('fm_stereo');
    setTuningOffsetKHz(0);
    setFftLength(4096);
    setFftWindow('hann');
    setSpecDisplayUnit('dBFS');
    setFreqAxisMode('relative');
    setPeakHoldEnabled(false);
    setAvgAlpha(1.0);
    setCalOffsetInput('');
    setDeemphasis('50us');
    setStereoDecodeMode('stereo');
    setPilotPhaseErrorDeg(0);
    setSquelchSnrDb(2.0);
    setAudioGain(1.0);
    setAntennaProfileId('fm_dipole');
    setShorteningFactor(0.95);
    setVswrValue(1.3);
  };

  useEffect(() => {
    if (resetCounter > 0) resetPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetCounter]);

  const applySyntheticScenario = (id: SyntheticScenarioId) => {
    const sc = SYNTHETIC_SCENARIOS.find((s) => s.id === id) ?? SYNTHETIC_SCENARIOS[0];
    setScenarioId(sc.id);
    setCenterFreqMHz(Number((sc.defaultCenterFreqHz / 1e6).toFixed(3)));
    setDipoleFreqMHz(Number((sc.defaultCenterFreqHz / 1e6).toFixed(2)));
    setSampleRateHz(sc.defaultSampleRateHz);
    setTuningOffsetKHz(0);
    if (sc.scheme !== 'SPECTRUM_ONLY') setScheme(sc.scheme);
    setSimFmDevHz(sc.defaultDevHz);
    setNfmDeviationHz(sc.scheme === 'NFM' ? sc.defaultDevHz : 5_000);
    setSimAmDepth(sc.defaultAmDepth);
    setSimMsgFreqHz(sc.defaultMessageFreqHz);
    setSimStereoPilot(sc.defaultStereoPilot);
    setSimSnrDb(sc.defaultSnrDb);
    setSimIntDb(sc.defaultInterferenceDb);
    setSimIntSpacingKHz(Math.round(sc.defaultInterferenceOffsetHz / 1000));
    setSimDriftHz(sc.defaultDriftHz);
    setSimMultipath(sc.defaultMultipathGain);
    setSimImdDrive(sc.defaultImdDrive);
  };

  const handleSelectSourceMode = (mode: SdrSourceMode) => {
    setSourceMode(mode);
    if (mode === 'live') {
      // Passive pre-flight inspection only — NEVER auto-triggers requestDevice()
      const pf = checkWebUsbPreflight();
      if (transportKind === 'webusb' && !usbSessionRef.current?.isConnected) {
        if (pf.diagnosticError) {
          const st: SdrHardwareState =
            pf.diagnosticError.code === 'USB_POLICY_BLOCKED' ? 'USB POLICY BLOCKED' : 'ERROR';
          setHwState(st);
          setHwDetail(pf.diagnosticError.headline);
          setHwError(pf.diagnosticError);
        } else {
          setHwState('NOT CONNECTED');
          setHwDetail('WebUSB available — click Connect RTL-SDR Hardware to choose dongle.');
          setHwError(null);
        }
      }
    }
  };

  const handleConnectHardware = async () => {
    setSourceMode('live');
    setHwError(null);

    if (transportKind === 'webusb') {
      if (usbSessionRef.current?.isConnected) {
        await usbSessionRef.current.disconnect();
        setHwState('DISCONNECTED');
        setHwDetail('RTL-SDR USB disconnected.');
        setLiveIqPacket(null);
        setHwCaps(null);
        return;
      }

      if (!usbSessionRef.current) usbSessionRef.current = new RtlSdrUsbSession();
      await usbSessionRef.current.connectAndStart(
        {
          centerFreqHz: Math.round(centerFreqMHz * 1e6),
          sampleRateHz,
          gainDb: autoAgc ? null : gainDb,
          ppm: ppmOffset,
        },
        {
          onStateChange: (st, detail) => {
            setHwState(st);
            if (detail) setHwDetail(detail);
          },
          onCapabilities: (caps) => {
            setHwCaps(caps);
          },
          onPacket: (pkt) => {
            setLiveIqPacket(pkt);
            setLastLiveAtMs(Date.now());
            setLiveStale(false);
            liveAudioPushRef.current?.(pkt);
          },
          onError: (diag, nextSt) => {
            setHwError(diag);
            setHwState(nextSt);
            setHwDetail(diag.headline);
            setLiveIqPacket(null);
          },
        },
      );
      return;
    }

    // Transport B: Local RTL-SDR Bridge (ws://127.0.0.1:8765)
    if (bridgeClientRef.current?.isConnected) {
      bridgeClientRef.current.disconnect();
      setHwState('DISCONNECTED');
      setHwDetail('Local RTL-SDR bridge disconnected.');
      setLiveIqPacket(null);
      setHwCaps(null);
      return;
    }

    if (!bridgeClientRef.current) bridgeClientRef.current = new RtlSdrBridgeClient();
    bridgeClientRef.current.connect(
      {
        wsUrl: bridgeUrl,
        token: bridgeToken,
        centerFreqHz: Math.round(centerFreqMHz * 1e6),
        sampleRateHz,
        gainDb: autoAgc ? null : gainDb,
        autoAgc,
        ppm: ppmOffset,
      },
      {
        onStateChange: (st, detail) => {
          setHwState(st);
          if (detail) setHwDetail(detail);
        },
        onCapabilities: (caps) => {
          setHwCaps(caps);
        },
        onPacket: (frame) => {
          setLiveIqPacket(frame.iqUint8);
          setBridgeDrops(frame.droppedTotal);
          setBridgeOverflow(frame.overflowOrDropped);
          setLastLiveAtMs(Date.now());
          setLiveStale(false);
          liveAudioPushRef.current?.(frame.iqUint8);
        },
        onError: (headline, detail) => {
          setHwError({
            code: 'LOCAL_BRIDGE_UNAVAILABLE',
            headline,
            explanation: detail,
            remediationSteps: [
              'In /rtl-sdr-bridge, run: python bridge_server.py --allow-origin <your-origin>',
              'Copy the printed pairing token into the Bridge Token field above.',
              'Confirm Windows WinUSB (Zadig) or Linux rtl-sdr udev setup is active.',
            ],
          });
          setLiveIqPacket(null);
        },
      },
    );
  };

  const syntheticGenConfig = useMemo(
    () => ({
      scenarioId,
      centerFreqHz: Math.round(centerFreqMHz * 1e6),
      sampleRateHz,
      gainDb: autoAgc ? 28 : gainDb,
      schemeOverride: isCellularBandHz(centerFreqMHz * 1e6) ? undefined : scheme,
      carrierAmplitude: simCarrierAmp,
      messageFreqHz: simMsgFreqHz,
      waveformKind: simWaveform,
      fmDevHz: scheme === 'NFM' ? nfmDeviationHz : simFmDevHz,
      amDepth: simAmDepth,
      stereoPilotEnabled: simStereoPilot,
      snrDb: simSnrDb,
      interferenceDb: simIntDb,
      interferenceSpacingHz: simIntSpacingKHz * 1000,
      driftHz: simDriftHz,
      multipathGain: simMultipath,
      imdDrive: simImdDrive,
      adcBitDepth: simAdcBits,
      antennaFactor: syntheticAntennaFactor,
    }),
    [
      scenarioId,
      centerFreqMHz,
      sampleRateHz,
      autoAgc,
      gainDb,
      scheme,
      simCarrierAmp,
      simMsgFreqHz,
      simWaveform,
      nfmDeviationHz,
      simFmDevHz,
      simAmDepth,
      simStereoPilot,
      simSnrDb,
      simIntDb,
      simIntSpacingKHz,
      simDriftHz,
      simMultipath,
      simImdDrive,
      simAdcBits,
      syntheticAntennaFactor,
    ],
  );

  // Main DSP Pipeline Evaluation
  const sdrResult = useMemo(
    () =>
      evaluateRtlSdrChain({
        sourceMode,
        centerFreqHz: Math.round(centerFreqMHz * 1e6),
        tuningOffsetHz: tuningOffsetKHz * 1000,
        sampleRateHz,
        gainDb: autoAgc ? 28 : gainDb,
        scheme,
        amDemodMethod,
        amSyncCarrierErrorHz: amSyncErrorHz,
        deemphasisProfile: deemphasis,
        stereoDecodeMode,
        pilotPhaseErrorDeg,
        squelchSnrDb,
        audioGain,
        nfmDeviationHz,
        fftLength,
        fftWindow,
        calibrationOffsetDb,
        liveIqInterleaved: sourceMode === 'live' ? liveIqPacket : null,
        syntheticParams: syntheticGenConfig,
        frameTick,
      }),
    [
      sourceMode,
      centerFreqMHz,
      tuningOffsetKHz,
      sampleRateHz,
      autoAgc,
      gainDb,
      scheme,
      amDemodMethod,
      amSyncErrorHz,
      deemphasis,
      stereoDecodeMode,
      pilotPhaseErrorDeg,
      squelchSnrDb,
      audioGain,
      nfmDeviationHz,
      fftLength,
      fftWindow,
      calibrationOffsetDb,
      liveIqPacket,
      syntheticGenConfig,
      frameTick,
    ],
  );

  // Optional parallel Synthetic evaluation ONLY for Side-by-Side Comparison when requested
  const comparisonSynthResult = useMemo(() => {
    if (!showComparePanel) return null;
    return evaluateRtlSdrChain({
      sourceMode: 'synthetic',
      centerFreqHz: Math.round(centerFreqMHz * 1e6),
      tuningOffsetHz: tuningOffsetKHz * 1000,
      sampleRateHz,
      gainDb: autoAgc ? 28 : gainDb,
      scheme,
      fftLength,
      fftWindow,
      syntheticParams: syntheticGenConfig,
      frameTick,
    });
  }, [
    showComparePanel,
    centerFreqMHz,
    tuningOffsetKHz,
    sampleRateHz,
    autoAgc,
    gainDb,
    scheme,
    fftLength,
    fftWindow,
    syntheticGenConfig,
    frameTick,
  ]);

  // Web Audio Sink
  const sdrAudio = useSdrAudio({
    sourceMode,
    liveHasData: sdrResult.hasLiveData,
    scheme: sdrResult.effectiveScheme,
    cellularLocked: sdrResult.cellularLocked,
    sampleRateHz: sdrResult.sampleRateHz,
    tuningOffsetHz: tuningOffsetKHz * 1000,
    deemphasisProfile: deemphasis,
    stereoMode: stereoDecodeMode,
    pilotPhaseErrorDeg,
    nfmDeviationHz,
    amDemodMethod,
    amSyncCarrierErrorHz: amSyncErrorHz,
    squelchMuted: !sdrResult.squelchOpen,
    audioGain,
    syntheticGenConfig,
  });
  liveAudioPushRef.current = sdrAudio.pushLiveIqPacket;

  // Apply optional calibration offset, PSD mode, Peak Hold & Exponential Smoothing to RF trace
  const displayedRfTraces = useMemo(() => {
    const baseSpec = specDisplayUnit === 'dBFS_Hz' ? sdrResult.rfPsdDbFsPerHz : sdrResult.rfMagDbFS;
    const calShift = calibrationOffsetDb ?? 0;
    const current = new Float32Array(baseSpec.length);
    for (let i = 0; i < baseSpec.length; i++) {
      current[i] = baseSpec[i] + calShift;
    }

    if (!avgSpecRef.current || avgSpecRef.current.length !== current.length || avgAlpha >= 0.99) {
      avgSpecRef.current = new Float32Array(current);
    } else {
      const prev = avgSpecRef.current;
      for (let i = 0; i < current.length; i++) {
        prev[i] = avgAlpha * current[i] + (1 - avgAlpha) * prev[i];
      }
    }
    const smoothed = new Float32Array(avgSpecRef.current);

    let peakHold: Float32Array | null = null;
    if (peakHoldEnabled) {
      if (!peakHoldRef.current || peakHoldRef.current.length !== smoothed.length) {
        peakHoldRef.current = new Float32Array(smoothed);
      } else {
        const ph = peakHoldRef.current;
        for (let i = 0; i < smoothed.length; i++) {
          if (smoothed[i] > ph[i]) ph[i] = smoothed[i];
        }
      }
      peakHold = new Float32Array(peakHoldRef.current);
    }

    return { smoothed, peakHold };
  }, [sdrResult.rfMagDbFS, sdrResult.rfPsdDbFsPerHz, specDisplayUnit, calibrationOffsetDb, avgAlpha, peakHoldEnabled]);

  const rfAxisDisplayedHz = useMemo(() => {
    if (freqAxisMode === 'relative') return sdrResult.rfOffsetHz;
    const out = new Float32Array(sdrResult.rfOffsetHz.length);
    const cf = Math.round(centerFreqMHz * 1e6);
    for (let i = 0; i < out.length; i++) out[i] = cf + sdrResult.rfOffsetHz[i];
    return out;
  }, [sdrResult.rfOffsetHz, freqAxisMode, centerFreqMHz]);

  const waterfallAxisHz = useMemo(() => {
    const n = sdrResult.rfOffsetHz.length;
    const half = sdrResult.sampleRateHz / 2;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = sdrResult.rfOffsetHz[i] + half;
    return out;
  }, [sdrResult.rfOffsetHz, sdrResult.sampleRateHz]);

  const decTimeAxisSec = useMemo(() => {
    const n = sdrResult.demodBeforeFilterSamples.length;
    const out = new Float32Array(n);
    const dt = 1 / Math.max(1, sdrResult.decimatedRateHz);
    for (let i = 0; i < n; i++) out[i] = i * dt;
    return out;
  }, [sdrResult.demodBeforeFilterSamples.length, sdrResult.decimatedRateHz]);

  const dipoleMetrics = useMemo(
    () => computeDipoleMetrics(dipoleFreqMHz, shorteningFactor),
    [dipoleFreqMHz, shorteningFactor],
  );
  const vswrMetrics = useMemo(() => computeVswrMetrics(vswrValue), [vswrValue]);

  const observations = useMemo(() => {
    if (sdrResult.cellularLocked) {
      return [
        `Cellular band (${(sdrResult.tunedFreqHz / 1e6).toFixed(3)} MHz) is strictly locked to Spectrum-Only mode: demodulation and audio output are disabled.`,
        `FFT Δf = ${sdrResult.windowMetrics.resolutionBwHz.toFixed(0)} Hz (${fftLength}-pt ${fftWindow}), ENBW = ${sdrResult.windowMetrics.enbwHz.toFixed(0)} Hz.`,
        sourceMode === 'live'
          ? sdrResult.hasLiveData
            ? `Streaming real hardware I/Q @ ${(sdrResult.sampleRateHz / 1e6).toFixed(3)} MSPS.`
            : 'No live I/Q hardware connected — spectrum plots are empty awaiting real dongle packets.'
          : 'Simulated cellular multi-carrier downlink active for classroom spectrum occupancy observation.',
      ];
    }

    const modeNote =
      sourceMode === 'live'
        ? sdrResult.hasLiveData
          ? `Live RTL-SDR hardware active (${transportKind === 'webusb' ? 'WebUSB' : 'Local Bridge'}) — ADC clipped: ${sdrResult.clippingPct.toFixed(2)}%.`
          : 'Live RTL-SDR mode standing by — connect hardware via WebUSB or Local RTL-SDR Bridge to populate real measurements.'
        : `Simulated ${scenarioId.replace(/_/g, ' ')} scenario (${simAdcBits}-bit quantized I/Q) — clearly simulated, never real RF.`;

    const demodNote =
      sdrResult.effectiveScheme === 'WBFM'
        ? sdrResult.pilotDetected
          ? `19.0 kHz stereo pilot detected (${sdrResult.pilotLevelDbFS.toFixed(1)} dBFS); 38 kHz L−R phase error = ${pilotPhaseErrorDeg.toFixed(0)}° (gain cos φ = ${sdrResult.stereoChannelGainFactor.toFixed(3)}).`
          : `WBFM active without 19 kHz pilot lock (Mono/Baseband); Carson BW = ${(sdrResult.carsonBwHz / 1e3).toFixed(0)} kHz.`
        : sdrResult.effectiveScheme === 'NFM'
        ? `Narrowband FM (±${(nfmDeviationHz / 1e3).toFixed(1)} kHz) filtered through ${sdrResult.firDesign.taps.length}-tap FIR @ ${(sdrResult.firDesign.cutoffHz / 1e3).toFixed(1)} kHz.`
        : `AM (${amDemodMethod}) depth μ ≈ ${(sdrResult.amModDepth * 100).toFixed(0)}%; FM de-emphasis automatically OFF.`;

    return [modeNote, demodNote, `Noise floor ≈ ${sdrResult.noiseFloorDbFS.toFixed(1)} dBFS, estimated in-band SNR ≈ ${sdrResult.estimatedSnrDb.toFixed(1)} dB.`];
  }, [
    sdrResult,
    sourceMode,
    transportKind,
    scenarioId,
    simAdcBits,
    fftLength,
    fftWindow,
    pilotPhaseErrorDeg,
    nfmDeviationHz,
    amDemodMethod,
  ]);

  const readouts: ReadoutItem[] = useMemo(() => {
    const items: ReadoutItem[] = [
      {
        id: 'noise-floor',
        label: `Noise floor (${sourceMode === 'live' ? (sdrResult.hasLiveData ? 'ESTIMATED' : 'OFFLINE') : 'SIMULATED'})`,
        measured:
          calibrationOffsetDb !== null
            ? `${(sdrResult.noiseFloorDbFS + calibrationOffsetDb).toFixed(1)} dBm`
            : `${sdrResult.noiseFloorDbFS.toFixed(1)} dBFS`,
        formula: sourceMode === 'synthetic' ? `SQNR ≈ ${(6.02 * simAdcBits + 1.76).toFixed(1)} dB` : 'Uncalibrated ADC ref',
        unit: '',
        definition: `Median out-of-band floor · ${fftWindow} ENBW ${sdrResult.windowMetrics.enbwBins.toFixed(2)} bins`,
        matchesFormula: null,
      },
      {
        id: 'bw',
        label: `Occupied BW (${sourceMode === 'live' ? 'MEASURED' : 'SIMULATED'})`,
        measured: (sdrResult.occupiedBwHz / 1e3).toFixed(1),
        formula: (sdrResult.carsonBwHz / 1e3).toFixed(1),
        unit: 'kHz',
        definition:
          sdrResult.effectiveScheme === 'AM'
            ? 'Double-sideband 2W'
            : sdrResult.effectiveScheme === 'SPECTRUM_ONLY'
            ? 'Wideband downlink span'
            : 'Theoretical Carson 2(Δf + W)',
        matchesFormula:
          sdrResult.cellularLocked ||
          !sdrResult.squelchOpen ||
          Math.abs(sdrResult.occupiedBwHz - sdrResult.carsonBwHz) / Math.max(1000, sdrResult.carsonBwHz) < 0.45,
        toleranceNote: '96% in-band power width',
      },
    ];

    if (sdrResult.effectiveScheme === 'AM') {
      items.push({
        id: 'am-depth',
        label: `AM depth μ (${sourceMode === 'live' ? 'MEASURED' : 'SIMULATED'})`,
        measured: (sdrResult.amModDepth * 100).toFixed(0),
        formula: sourceMode === 'synthetic' ? (simAmDepth * 100).toFixed(0) : 'Envelope (max−min)/(max+min)',
        unit: '%',
        definition: 'De-emphasis disabled automatically on AM',
        matchesFormula: sourceMode === 'synthetic' ? Math.abs(sdrResult.amModDepth - simAmDepth) < 0.22 : null,
      });
    } else if (sdrResult.effectiveScheme === 'SPECTRUM_ONLY') {
      items.push({
        id: 'policy-lock',
        label: 'Demodulator lock (THEORETICAL)',
        measured: 'LOCKED',
        formula: 'SPECTRUM_ONLY',
        unit: '',
        definition: 'Strict cellular receive-only protection',
        matchesFormula: true,
      });
    } else {
      items.push({
        id: 'fm-dev',
        label: `Peak Δf (${sourceMode === 'live' ? 'MEASURED' : 'SIMULATED'})`,
        measured: `${(sdrResult.peakDeviationHz / 1e3).toFixed(1)} kHz`,
        formula: `${(sdrResult.theoreticalDeviationHz / 1e3).toFixed(1)} kHz`,
        unit: '',
        definition: `19 kHz pilot: ${sdrResult.pilotDetected ? `${sdrResult.pilotLevelDbFS.toFixed(1)} dBFS` : 'Absent'}`,
        matchesFormula:
          sdrResult.theoreticalDeviationHz === 0 ||
          !sdrResult.squelchOpen ||
          Math.abs(sdrResult.peakDeviationHz - sdrResult.theoreticalDeviationHz) / Math.max(1000, sdrResult.theoreticalDeviationHz) < 0.45,
      });
    }

    items.push({
      id: 'snr',
      label: `Channel SNR (${sourceMode === 'live' ? 'ESTIMATED' : 'SIMULATED'})`,
      measured: sdrResult.estimatedSnrDb.toFixed(1),
      formula: sourceMode === 'synthetic' ? `${simSnrDb.toFixed(1)}` : '10 log10(Psig / Pnoise,BW)',
      unit: 'dB',
      definition: `Squelch ${sdrResult.squelchOpen ? 'OPEN' : 'MUTED'} (${squelchSnrDb.toFixed(1)} dB thr)`,
      matchesFormula: null,
    });

    return items;
  }, [sdrResult, sourceMode, calibrationOffsetDb, simAdcBits, fftWindow, simAmDepth, simSnrDb, squelchSnrDb]);

  const rfCenterHz = Math.round(centerFreqMHz * 1e6);
  const rfHalfSpan = sampleRateHz / 2;
  const specMinX = freqAxisMode === 'relative' ? -rfHalfSpan : rfCenterHz - rfHalfSpan;
  const specMaxX = freqAxisMode === 'relative' ? rfHalfSpan : rfCenterHz + rfHalfSpan;
  const tunedMarkerX = freqAxisMode === 'relative' ? tuningOffsetKHz * 1000 : rfCenterHz + tuningOffsetKHz * 1000;

  const yUnitDisplay: 'dBFS' = 'dBFS';
  const yLabelDisplay =
    calibrationOffsetDb !== null
      ? 'Calibrated RF Level (dBm)'
      : specDisplayUnit === 'dBFS_Hz'
      ? 'Power Spectral Density (dBFS/Hz)'
      : 'Magnitude (dBFS)';
  const yUnitText =
    calibrationOffsetDb !== null ? 'dBm' : specDisplayUnit === 'dBFS_Hz' ? 'dBFS/Hz' : 'dBFS';

  const discreteGains = hwCaps?.supportedGainsDb ?? R820T_GAIN_STEPS_DB;
  const isLiveStreaming = sourceMode === 'live' && hwState === 'STREAMING LIVE I/Q' && sdrResult.hasLiveData;

  return (
    <PageTemplate
      groupLabel="Real signals"
      title="RTL-SDR Hardware Receiver & Synthetic SDR Lab"
      note="Strictly receive-only RTL2832U software-defined radio workbench. Connect real hardware over WebUSB or the Local RTL-SDR Bridge, or explore authentic synthetic RF phenomena with full 9-stage DSP inspection. Cellular bands are spectrum-only."
      formulas={FORMULAS}
      visualsAndControls={
        <div className="space-y-5 min-w-0 max-w-full overflow-x-hidden">
          {/* TOP SOURCE MODE + HARDWARE / PROVENANCE BAR */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Two Honest Modes ONLY */}
              <div className="inline-flex flex-wrap max-w-full rounded-lg border border-[var(--border-hairline)] p-1 bg-[var(--bg-surface-muted)]">
                <button
                  type="button"
                  data-testid="source-mode-live"
                  onClick={() => handleSelectSourceMode('live')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    sourceMode === 'live'
                      ? 'bg-emerald-600 text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Usb className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>LIVE RTL-SDR</span>
                </button>
                <button
                  type="button"
                  data-testid="source-mode-synthetic"
                  onClick={() => handleSelectSourceMode('synthetic')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    sourceMode === 'synthetic'
                      ? 'bg-amber-600 text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Waves className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>SYNTHETIC SDR LAB</span>
                </button>
              </div>

              {/* Provenance Banner Tag */}
              {sourceMode === 'live' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="sdr-provenance-tag"
                    className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold tracking-wider border ${
                      isLiveStreaming
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : liveStale
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-slate-600 text-white border-slate-600'
                    }`}
                  >
                    {isLiveStreaming
                      ? `LIVE HARDWARE (${transportKind === 'webusb' ? 'WEBUSB' : 'BRIDGE'})`
                      : liveStale
                      ? 'LIVE STREAM INTERRUPTED — STALE'
                      : `HARDWARE STATE: ${hwState}`}
                  </span>
                </div>
              ) : (
                <span
                  data-testid="sdr-provenance-tag"
                  className="px-2.5 py-1 rounded text-[11px] font-mono font-bold tracking-wider border bg-amber-600 text-white border-amber-600"
                >
                  SIMULATED SIGNAL — NOT MEASURED FROM REAL RF HARDWARE
                </span>
              )}
            </div>

            {/* LIVE HARDWARE CONTROL & DIAGNOSTIC PANEL */}
            {sourceMode === 'live' && (
              <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-2">
                      <span>Hardware Transport Selection (Receive-Only)</span>
                      <span
                        data-testid="hw-state-badge"
                        className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono text-[10px] text-[var(--accent-primary)]"
                      >
                        {hwState}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{hwDetail}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="transport-webusb-btn"
                      onClick={() => setTransportKind('webusb')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                        transportKind === 'webusb'
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <Usb className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>A. Direct WebUSB</span>
                    </button>
                    <button
                      type="button"
                      data-testid="transport-bridge-btn"
                      onClick={() => setTransportKind('bridge')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                        transportKind === 'bridge'
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <Server className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>B. Local RTL-SDR Bridge</span>
                    </button>
                  </div>
                </div>

                {/* Transport A: Direct WebUSB Diagnostics & Pre-flight */}
                {transportKind === 'webusb' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block text-[10px]">Secure Context</span>
                        <span className={webUsbPreflight.isSecureContext ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                          {webUsbPreflight.isSecureContext ? 'HTTPS / localhost' : 'INSECURE'}
                        </span>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block text-[10px]">WebUSB API</span>
                        <span className={webUsbPreflight.hasUsbApi ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                          {webUsbPreflight.hasUsbApi ? 'Exposed' : 'Missing'}
                        </span>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block text-[10px]">Frame Context</span>
                        <span className={webUsbPreflight.isEmbeddedIframe ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
                          {webUsbPreflight.isEmbeddedIframe ? 'Embedded Iframe' : 'Standalone Tab'}
                        </span>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
                        <span className="text-[var(--text-muted)] block text-[10px]">Permissions Policy</span>
                        <span
                          className={
                            webUsbPreflight.policyAllowsUsb === false
                              ? 'text-rose-600 dark:text-rose-400 font-bold'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {webUsbPreflight.policyAllowsUsb === false
                            ? 'BLOCKED (usb)'
                            : webUsbPreflight.policyAllowsUsb === true
                            ? 'Allowed'
                            : 'Check on click'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="usb-connect-btn"
                        disabled={hwError?.code === 'USB_POLICY_BLOCKED' && !usbSessionRef.current?.isConnected}
                        onClick={() => void handleConnectHardware()}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded text-xs font-semibold border transition-colors ${
                          usbSessionRef.current?.isConnected
                            ? 'bg-rose-600 text-white border-rose-600'
                            : hwError?.code === 'USB_POLICY_BLOCKED'
                            ? 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-hairline)] cursor-not-allowed'
                            : 'bg-emerald-600 text-white border-emerald-600 hover:opacity-90'
                        }`}
                      >
                        <Usb className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {usbSessionRef.current?.isConnected
                            ? 'Disconnect WebUSB Dongle'
                            : 'Connect RTL-SDR Hardware (WebUSB)'}
                        </span>
                      </button>

                      {hwError?.code === 'USB_POLICY_BLOCKED' && (
                        <button
                          type="button"
                          onClick={() => setTransportKind('bridge')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded text-xs font-medium border border-[var(--accent-primary)] text-[var(--accent-primary)] hover:bg-[var(--bg-surface)]"
                        >
                          <Server className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Switch to Local RTL-SDR Bridge</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Transport B: Local RTL-SDR Bridge (ws://127.0.0.1:8765) */}
                {transportKind === 'bridge' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <label className="block">
                        <span className="text-[11px] text-[var(--text-muted)] block mb-1">Localhost WebSocket URL</span>
                        <input
                          type="text"
                          value={bridgeUrl}
                          onChange={(e) => setBridgeUrl(e.target.value)}
                          placeholder="ws://127.0.0.1:8765"
                          className="w-full rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] text-[var(--text-muted)] block mb-1">Session Pairing Token</span>
                        <input
                          type="password"
                          value={bridgeToken}
                          onChange={(e) => setBridgeToken(e.target.value)}
                          placeholder="Paste token printed by bridge_server.py"
                          className="w-full rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                        />
                      </label>
                      <div className="flex items-end">
                        <button
                          type="button"
                          data-testid="bridge-connect-btn"
                          onClick={() => void handleConnectHardware()}
                          className={`w-full py-1.5 px-3 rounded text-xs font-semibold border transition-colors ${
                            bridgeClientRef.current?.isConnected
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-emerald-600 text-white border-emerald-600 hover:opacity-90'
                          }`}
                        >
                          {bridgeClientRef.current?.isConnected ? 'Disconnect Local Bridge' : 'Connect Local RTL-SDR Bridge'}
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap gap-3">
                      <span>Run locally: <code className="font-mono px-1 py-0.5 rounded bg-[var(--bg-surface)]">cd rtl-sdr-bridge && python bridge_server.py</code></span>
                      {bridgeDrops > 0 && (
                        <span className="text-amber-600 dark:text-amber-400 font-mono">
                          Dropped frames: {bridgeDrops} {bridgeOverflow ? '(Consumer overflow)' : ''}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Classified Diagnostic Error Panel */}
                {hwError && (
                  <div
                    data-testid="usb-diagnostic-box"
                    className="rounded-md border border-rose-500/40 bg-rose-500/10 p-3.5 space-y-2 text-xs"
                  >
                    <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{hwError.headline}</span>
                    </div>
                    <p className="text-[var(--text-primary)] leading-relaxed">{hwError.explanation}</p>
                    <ul className="list-disc pl-5 space-y-1 text-[11px] text-[var(--text-secondary)]">
                      {hwError.remediationSteps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Hardware Capabilities Readout when connected */}
                {hwCaps && (
                  <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                    <div>
                      <span className="text-[var(--text-muted)] block text-[10px]">Hardware / Tuner</span>
                      <span className="text-[var(--text-primary)]">{hwCaps.tunerName}</span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)] block text-[10px]">USB ID</span>
                      <span className="text-[var(--text-primary)]">
                        {hwCaps.vendorId ? `0x${hwCaps.vendorId.toString(16)}:0x${(hwCaps.productId ?? 0).toString(16)}` : 'Native Bridge'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)] block text-[10px]">Actual Center / Rate</span>
                      <span className="text-[var(--text-primary)]">
                        {(hwCaps.actualCenterFreqHz / 1e6).toFixed(3)} MHz · {(hwCaps.actualSampleRateHz / 1e6).toFixed(3)} MSPS
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)] block text-[10px]">Gain / Sampling</span>
                      <span className="text-[var(--text-primary)]">
                        {hwCaps.autoAgcActive ? 'Auto AGC' : `${hwCaps.actualGainDb ?? gainDb} dB`} · {hwCaps.directSamplingActive ? 'Direct Q' : 'Tuner IF'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Honest Uncalibrated Disclaimer */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
              <span>
                {calibrationOffsetDb === null
                  ? 'Absolute RF input power is not calibrated. Measurements are relative to the ADC full-scale reference.'
                  : `Calibrated readout active: displaying dBFS + (${calibrationOffsetDb.toFixed(1)} dB) offset as approximate dBm.`}
              </span>
              <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                <span className="text-[var(--text-muted)]">Cal offset (dB):</span>
                <input
                  type="number"
                  step={0.5}
                  placeholder="none"
                  value={calOffsetInput}
                  onChange={(e) => setCalOffsetInput(e.target.value)}
                  className="w-20 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5 text-xs text-[var(--text-primary)]"
                />
              </label>
            </div>

            {sdrResult.adcClippingWarning && (
              <div className="flex items-center gap-2 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  <strong>ADC Saturation / Clipping ({sdrResult.clippingPct.toFixed(2)}%):</strong> 8-bit samples hit 0 or 255. Reduce RF Gain immediately to avoid intermodulation spurs!
                </span>
              </div>
            )}
          </div>

          {/* MAIN WORKBENCH: 8-COLUMN VISUALS + 4-COLUMN INSTRUMENT CONTROLS */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT 8 COLUMNS: SPECTRUM, WATERFALL, BASEBAND, DEMOD, MPX, DE-EMPHASIS */}
            <div className="lg:col-span-8 min-w-0 space-y-5">
              {/* SECTION C: RF SPECTRUM ANALYZER & WATERFALL */}
              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)] font-mono tabular-nums flex flex-wrap items-center gap-2">
                      <span>
                        Center {centerFreqMHz.toFixed(3)} MHz · Tuned {(sdrResult.tunedFreqHz / 1e6).toFixed(4)} MHz
                      </span>
                      <ProvenancePill
                        tag={
                          sourceMode === 'live'
                            ? sdrResult.hasLiveData
                              ? 'MEASURED'
                              : 'NOT CONNECTED'
                            : 'SIMULATED'
                        }
                      />
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono">
                      Fs = {(sampleRateHz / 1e6).toFixed(3)} MSPS → ÷{sdrResult.decimationFactor} Decimation → {(sdrResult.decimatedRateHz / 1e3).toFixed(1)} kSPS · Δf = {sdrResult.windowMetrics.resolutionBwHz.toFixed(0)} Hz · ENBW = {sdrResult.windowMetrics.enbwHz.toFixed(0)} Hz
                    </div>
                  </div>

                  {/* Audio Monitor + Clipping LED */}
                  <div className="flex items-center gap-2">
                    {sdrAudio.audioClipped && (
                      <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-mono">
                        AUDIO CLIP
                      </span>
                    )}
                    <button
                      type="button"
                      data-testid="sdr-listen-btn"
                      disabled={sdrResult.cellularLocked || (sourceMode === 'live' && !sdrResult.hasLiveData)}
                      onClick={() => void sdrAudio.toggleListen()}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors ${
                        sdrResult.cellularLocked
                          ? 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border-[var(--border-hairline)] cursor-not-allowed'
                          : sourceMode === 'live' && !sdrResult.hasLiveData
                          ? 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border-[var(--border-hairline)] cursor-not-allowed'
                          : sdrAudio.playing
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] hover:opacity-90'
                      }`}
                    >
                      {sdrResult.cellularLocked ? (
                        <>
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Cellular Audio Locked</span>
                        </>
                      ) : sourceMode === 'live' && !sdrResult.hasLiveData ? (
                        <>
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Awaiting Live I/Q</span>
                        </>
                      ) : sdrAudio.playing ? (
                        <>
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Stop Audio ({sdrAudio.audioRateHz / 1000} kHz)</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Listen ({stereoDecodeMode === 'stereo' && sdrResult.pilotDetected ? 'Stereo' : 'Mono'})</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {sdrResult.cellularLocked && (
                  <div
                    data-testid="cellular-policy-banner"
                    className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
                  >
                    <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <strong>Receive-only cellular policy:</strong> spectrum &amp; channel occupancy displayed only. Demodulation, decoding, and audio output remain strictly disabled.
                    </span>
                  </div>
                )}

                {sdrResult.directSamplingRequired && (
                  <div className="rounded border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-800 dark:text-sky-200">
                    <strong>Below 24 MHz (MF/HF):</strong> Physical RTL2832U R820T2 tuners stop near ~24 MHz. Hardware operation in 530–1700 kHz MW AM requires Q-branch direct sampling (Blog V3/V4) or an external HF upconverter.
                  </div>
                )}

                {/* Spectrum Analyzer Inline Settings */}
                <div className="flex flex-wrap items-center gap-2 text-[11px] bg-[var(--bg-surface-muted)] rounded p-2 border border-[var(--border-hairline)]">
                  <label className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">FFT:</span>
                    <select
                      value={fftLength}
                      onChange={(e) => setFftLength(Number(e.target.value) as FftLengthOption)}
                      className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono"
                    >
                      {[1024, 2048, 4096, 8192].map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">Window:</span>
                    <select
                      value={fftWindow}
                      onChange={(e) => setFftWindow(e.target.value as FftWindowType)}
                      className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono"
                    >
                      <option value="rectangular">Rectangular</option>
                      <option value="hann">Hann</option>
                      <option value="blackman">Blackman</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => setSpecDisplayUnit((u) => (u === 'dBFS' ? 'dBFS_Hz' : 'dBFS'))}
                    className="px-2 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono"
                  >
                    Scale: {specDisplayUnit === 'dBFS' ? 'dBFS/bin' : 'PSD dBFS/Hz'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFreqAxisMode((m) => (m === 'relative' ? 'absolute' : 'relative'))}
                    className="px-2 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono"
                  >
                    Axis: {freqAxisMode === 'relative' ? 'Relative Offset' : 'Absolute RF Hz'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeakHoldEnabled((v) => !v)}
                    className={`px-2 py-0.5 rounded border font-mono ${
                      peakHoldEnabled
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    Peak Hold {peakHoldEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAvgAlpha((a) => (a === 1.0 ? 0.25 : 1.0))}
                    className={`px-2 py-0.5 rounded border font-mono ${
                      avgAlpha < 1.0
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    Avg {avgAlpha < 1.0 ? 'Smooth' : 'Instant'}
                  </button>
                </div>

                {sourceMode === 'live' && !sdrResult.hasLiveData ? (
                  <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-8 text-center space-y-2">
                    <Radio className="h-7 w-7 mx-auto text-[var(--text-muted)]" aria-hidden="true" />
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      No Live RTL-SDR Samples Yet
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                      Live hardware mode never synthesizes or fabricates RF signals. Connect your RTL2832U dongle above via WebUSB or Local Bridge, or switch to <strong>SYNTHETIC SDR LAB</strong>.
                    </p>
                  </div>
                ) : (
                  <>
                    <SpectrumPlot
                      title={`RF Passband (${sourceMode === 'live' ? 'LIVE HARDWARE' : 'SIMULATED SIGNAL — NOT REAL RF'})`}
                      freqHz={rfAxisDisplayedHz}
                      traces={[
                        {
                          label: sourceMode === 'live' ? 'Live Hardware Spectrum' : 'Synthetic RF Spectrum',
                          role: sdrResult.cellularLocked ? 'noise' : 'modulated',
                          magValues: displayedRfTraces.smoothed,
                        },
                        ...(displayedRfTraces.peakHold
                          ? [
                              {
                                label: 'Peak Hold',
                                role: 'carrier' as const,
                                magValues: displayedRfTraces.peakHold,
                                dashed: true,
                              },
                            ]
                          : []),
                      ]}
                      yUnit={yUnitDisplay}
                      yLabelOverride={yLabelDisplay}
                      yUnitLabel={yUnitText}
                      minFreqHz={specMinX}
                      maxFreqHz={specMaxX}
                      bandwidthBracketHz={
                        sdrResult.occupiedBwHz > 0
                          ? [
                              tunedMarkerX - sdrResult.occupiedBwHz / 2,
                              tunedMarkerX + sdrResult.occupiedBwHz / 2,
                            ]
                          : undefined
                      }
                      annotations={[
                        {
                          x: tunedMarkerX,
                          y: -8,
                          label: `▼ Tuned (${tuningOffsetKHz >= 0 ? '+' : ''}${tuningOffsetKHz} kHz)`,
                        },
                      ]}
                      height={255}
                      testId="sdr-rf-spectrum"
                    />

                    {/* Waterfall speed & dynamic range controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                      <div className="flex items-center gap-2">
                        <span>Waterfall speed:</span>
                        {[
                          [65, 'Fast'],
                          [110, 'Med'],
                          [240, 'Slow'],
                        ].map(([ms, lbl]) => (
                          <button
                            key={ms}
                            type="button"
                            onClick={() => setWaterfallSpeedMs(Number(ms))}
                            className={`px-2 py-0.5 rounded border ${
                              waterfallSpeedMs === Number(ms)
                                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <span>Range dBFS:</span>
                        <input
                          type="number"
                          value={waterfallDbMin}
                          onChange={(e) => setWaterfallDbMin(Number(e.target.value))}
                          className="w-14 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-1 text-[var(--text-primary)]"
                        />
                        <span>to</span>
                        <input
                          type="number"
                          value={waterfallDbMax}
                          onChange={(e) => setWaterfallDbMax(Number(e.target.value))}
                          className="w-12 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-1 text-[var(--text-primary)]"
                        />
                      </div>
                    </div>

                    <WaterfallPlot
                      title={`RF Waterfall Spectrogram (${(sampleRateHz / 1e6).toFixed(2)} MHz instantaneous span)`}
                      freqHz={waterfallAxisHz}
                      spectrumDbFS={sdrResult.rfMagDbFS}
                      maxFreqHz={sampleRateHz}
                      dbRange={[waterfallDbMin, waterfallDbMax]}
                      historyRows={72}
                      height={195}
                      testId="sdr-rf-waterfall"
                    />
                  </>
                )}
              </div>

              {/* SECTION D: BASEBAND I/Q, DDC SHIFT, FIR FILTER, DEMODULATOR, MPX & DE-EMPHASIS */}
              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      Complex I/Q, DDC Translation, FIR Channel Filter &amp; Demodulator Plots
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Windowed-sinc linear-phase FIR anti-aliasing filter ({sdrResult.firDesign.taps.length} taps) executes before ÷{sdrResult.decimationFactor} decimation to {(sdrResult.decimatedRateHz / 1000).toFixed(1)} kSPS.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--accent-primary)]">
                    <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{sdrResult.effectiveScheme}</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <SdrIqTrajectoryPlot
                    title="Complex-Plane Trajectory (Normalized I/Q — Not Constellation)"
                    inPhase={sdrResult.iSamples}
                    quadrature={sdrResult.qSamples}
                    maxRangeFS={1.25}
                    height={230}
                    testId="sdr-iq-plot"
                  />

                  <SpectrumPlot
                    title="DDC Frequency Translation (Pre-Shift vs Post-NCO Baseband)"
                    freqHz={sdrResult.rfOffsetHz}
                    traces={[
                      {
                        label: 'Pre-DDC RF Spectrum',
                        role: 'carrier',
                        magValues: sdrResult.rfMagDbFS,
                        dashed: true,
                      },
                      {
                        label: 'Post-DDC Shifted to 0 Hz',
                        role: 'modulated',
                        magValues: sdrResult.ddcMagDbFS,
                      },
                    ]}
                    yUnit="dBFS"
                    minFreqHz={-rfHalfSpan}
                    maxFreqHz={rfHalfSpan}
                    height={230}
                    testId="sdr-ddc-plot"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <BodePlot
                    title={`Channel FIR Filter (fc=${(sdrResult.firDesign.cutoffHz / 1000).toFixed(1)} kHz, ${sdrResult.firDesign.taps.length} taps)`}
                    freqHz={sdrResult.firDesign.freqHz}
                    magnitudeDb={sdrResult.firDesign.magnitudeDb}
                    phaseDeg={sdrResult.firDesign.phaseDeg}
                    cutoffHz={sdrResult.firDesign.cutoffHz}
                    height={225}
                    testId="sdr-channel-fir-bode"
                  />

                  {sdrResult.cellularLocked ? (
                    <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-5 flex flex-col items-center justify-center text-center space-y-2 min-h-[225px]">
                      <Lock className="h-7 w-7 text-amber-500" aria-hidden="true" />
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        Cellular Demodulator &amp; MPX Locked
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] max-w-xs">
                        Strictly receive-only cellular bands expose RF spectrum only.
                      </p>
                    </div>
                  ) : (
                    <SpectrumPlot
                      title={
                        sdrResult.effectiveScheme === 'WBFM'
                          ? 'Demodulated FM MPX (L+R, 19 kHz Pilot, 38 kHz L−R, 57 kHz RDS Band)'
                          : sdrResult.effectiveScheme === 'NFM'
                          ? 'Demodulated NFM Voice Baseband Spectrum'
                          : 'Demodulated AM Audio Spectrum'
                      }
                      freqHz={sdrResult.mpxFreqHz}
                      traces={[
                        {
                          label: sdrResult.effectiveScheme === 'WBFM' ? 'FM MPX Spectrum' : 'Baseband',
                          role: 'recovered',
                          magValues: sdrResult.mpxMagDbFS,
                        },
                      ]}
                      yUnit="dBFS"
                      minFreqHz={0}
                      maxFreqHz={sdrResult.effectiveScheme === 'WBFM' ? 62_000 : 12_000}
                      annotations={
                        sdrResult.pilotDetected
                          ? [
                              {
                                x: 19_000,
                                y: Math.max(-42, sdrResult.pilotLevelDbFS + 4),
                                label: '19 kHz Pilot',
                              },
                              {
                                x: 38_000,
                                y: -22,
                                label: '38 kHz L−R',
                              },
                            ]
                          : []
                      }
                      height={225}
                      testId="sdr-mpx-spectrum"
                    />
                  )}
                </div>

                {!sdrResult.cellularLocked && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <TimePlot
                      title="Before vs After De-emphasis / Audio Filtering (Time)"
                      timeAxisSec={decTimeAxisSec}
                      traces={[
                        {
                          label: 'Raw Demodulator Output',
                          role: 'carrier',
                          samples: sdrResult.demodBeforeFilterSamples,
                          dashed: true,
                        },
                        {
                          label: `After Audio Filter (${sdrResult.deemphasisApplied})`,
                          role: 'recovered',
                          samples: sdrResult.audioAfterFilterSamples,
                        },
                      ]}
                      yLabelOverride="Normalized Audio (FS)"
                      yUnitLabel="FS"
                      height={200}
                      testId="sdr-deemph-time"
                    />

                    <SpectrumPlot
                      title="Before vs After De-emphasis / Audio Filter (Spectrum)"
                      freqHz={sdrResult.audioBeforeSpecFreqHz}
                      traces={[
                        {
                          label: 'Before De-emphasis',
                          role: 'noise',
                          magValues: sdrResult.audioBeforeSpecDbFS,
                          dashed: true,
                        },
                        {
                          label: `After (${sdrResult.deemphasisApplied})`,
                          role: 'recovered',
                          magValues: sdrResult.audioAfterSpecDbFS,
                        },
                      ]}
                      yUnit="dBFS"
                      minFreqHz={0}
                      maxFreqHz={16_000}
                      height={200}
                      testId="sdr-deemph-spec"
                    />
                  </div>
                )}
              </div>

              {/* SECTION F: INDEPENDENT SYNTHETIC VS LIVE SIDE-BY-SIDE COMPARISON */}
              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                      Synthetic vs Live Hardware Side-by-Side Comparison
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Inspect synthetic theory at {centerFreqMHz.toFixed(3)} MHz independently beside real hardware measurements — streams are NEVER mixed.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="toggle-compare-btn"
                    onClick={() => setShowComparePanel((v) => !v)}
                    className="px-3 py-1.5 rounded text-xs font-medium border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    {showComparePanel ? 'Hide Comparison' : 'Open Side-by-Side Comparison'}
                  </button>
                </div>

                {showComparePanel && comparisonSynthResult && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="rounded border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
                      <div className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-300">
                        SIMULATED SIGNAL — NOT MEASURED FROM REAL RF HARDWARE
                      </div>
                      <SpectrumPlot
                        title={`Synthetic (${comparisonSynthResult.effectiveScheme} · SNR ${comparisonSynthResult.estimatedSnrDb.toFixed(1)} dB)`}
                        freqHz={comparisonSynthResult.rfOffsetHz}
                        traces={[
                          {
                            label: 'Simulated RF',
                            role: 'modulated',
                            magValues: comparisonSynthResult.rfMagDbFS,
                          },
                        ]}
                        yUnit="dBFS"
                        minFreqHz={-rfHalfSpan}
                        maxFreqHz={rfHalfSpan}
                        height={190}
                      />
                    </div>
                    <div className="rounded border border-emerald-500/40 bg-emerald-500/5 p-3 space-y-2">
                      <div className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        LIVE HARDWARE STREAM ({hwState})
                      </div>
                      {sourceMode === 'live' && sdrResult.hasLiveData ? (
                        <SpectrumPlot
                          title={`Live Hardware (${sdrResult.effectiveScheme} · SNR ${sdrResult.estimatedSnrDb.toFixed(1)} dB)`}
                          freqHz={sdrResult.rfOffsetHz}
                          traces={[
                            {
                              label: 'Live Hardware RF',
                              role: 'carrier',
                              magValues: sdrResult.rfMagDbFS,
                            },
                          ]}
                          yUnit="dBFS"
                          minFreqHz={-rfHalfSpan}
                          maxFreqHz={rfHalfSpan}
                          height={190}
                        />
                      ) : (
                        <div className="h-[190px] flex items-center justify-center text-center text-xs text-[var(--text-secondary)] px-4 border border-dashed border-[var(--border-hairline)] rounded">
                          Connect a physical RTL-SDR via WebUSB or Local Bridge in LIVE RTL-SDR mode to populate real hardware spectrum here.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION G: ANTENNA PROFILE & THEORETICAL DIPOLE / VSWR CALCULATORS */}
              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                      <span>Manual Antenna Profile &amp; Theoretical Calculators</span>
                      <ProvenancePill tag="THEORETICAL" />
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      An RTL-SDR USB dongle cannot auto-detect physical antenna model, radiation pattern, or VSWR/impedance. Enter your antenna specs manually.
                    </p>
                  </div>
                </div>

                {/* Antenna Profile Selector & Manual Specs */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2.5 text-xs">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-[var(--text-primary)] block mb-1">
                        Selected Antenna Profile (User-Assumed)
                      </span>
                      <select
                        data-testid="antenna-profile-select"
                        value={antennaProfileId}
                        onChange={(e) => setAntennaProfileId(e.target.value as AntennaProfileId)}
                        className="w-full rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
                      >
                        {ANTENNA_PROFILES.map((ap) => (
                          <option key={ap.id} value={ap.id}>
                            {ap.name} ({ap.specRangeMHz[0]}–{ap.specRangeMHz[1]} MHz)
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                      <div>
                        <span className="text-[var(--text-muted)] block text-[10px]">Type</span>
                        <span className="text-[var(--text-primary)]">{activeAntennaProfile.antennaType}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block text-[10px]">Band</span>
                        <span className="text-[var(--text-primary)]">{activeAntennaProfile.intendedBand}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block text-[10px]">Gain / Imp</span>
                        <span className="text-[var(--text-primary)]">
                          {activeAntennaProfile.nominalGainDbi} dBi · {activeAntennaProfile.impedanceOhm} Ω
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--text-muted)] block text-[10px]">Feedline</span>
                        <span className="text-[var(--text-primary)]">
                          {activeAntennaProfile.feedlineCable} ({activeAntennaProfile.feedlineLengthM} m)
                        </span>
                      </div>
                    </div>
                    {antennaProfileId === 'custom' && (
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--border-hairline)] text-[11px]">
                        <label>
                          <span className="text-[var(--text-muted)] block">Gain (dBi)</span>
                          <input
                            type="number"
                            value={customAntenna.nominalGainDbi}
                            onChange={(e) =>
                              setCustomAntenna((prev) => ({ ...prev, nominalGainDbi: Number(e.target.value) }))
                            }
                            className="w-full rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5"
                          />
                        </label>
                        <label>
                          <span className="text-[var(--text-muted)] block">Efficiency (%)</span>
                          <input
                            type="number"
                            min={5}
                            max={100}
                            value={customAntenna.efficiencyPct}
                            onChange={(e) =>
                              setCustomAntenna((prev) => ({ ...prev, efficiencyPct: Number(e.target.value) }))
                            }
                            className="w-full rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5"
                          />
                        </label>
                      </div>
                    )}
                    <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                      {activeAntennaProfile.notes}
                    </p>
                  </div>

                  {/* Dipole Calculator */}
                  <div className="md:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        <Antenna className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                        <span>Half-Wave Dipole Calculator</span>
                      </span>
                    </div>
                    <label className="block text-[11px]">
                      <div className="flex justify-between mb-1">
                        <span className="text-[var(--text-muted)]">Freq (MHz)</span>
                        <span className="font-mono text-[var(--text-primary)]">{dipoleFreqMHz.toFixed(2)} MHz</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={1200}
                        step={0.5}
                        value={dipoleFreqMHz}
                        onChange={(e) => setDipoleFreqMHz(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="block text-[11px]">
                      <div className="flex justify-between mb-1">
                        <span className="text-[var(--text-muted)]">Shortening factor k</span>
                        <span className="font-mono text-[var(--text-primary)]">{shorteningFactor.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.85}
                        max={1.0}
                        step={0.01}
                        value={shorteningFactor}
                        onChange={(e) => setShorteningFactor(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <div className="text-[11px] font-mono tabular-nums space-y-0.5 pt-1 border-t border-[var(--border-hairline)]">
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">λ = c / f:</span>
                        <span>{dipoleMetrics.wavelengthMeters.toFixed(3)} m</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Total L = k·λ/2:</span>
                        <span className="text-[var(--accent-primary)] font-semibold">
                          {dipoleMetrics.practicalTotalMeters.toFixed(3)} m
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-muted)]">Each Arm L = k·λ/4:</span>
                        <span className="text-[var(--accent-primary)] font-semibold">
                          {dipoleMetrics.practicalArmMeters.toFixed(3)} m
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Theoretical VSWR Calculator */}
                  <div className="md:col-span-3 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2 text-xs">
                    <div className="font-semibold text-[var(--text-primary)]">
                      VSWR Calculator (Assumed)
                    </div>
                    <label className="block text-[11px]">
                      <div className="flex justify-between mb-1">
                        <span className="text-[var(--text-muted)]">Assumed VSWR</span>
                        <span className="font-mono text-[var(--text-primary)]">{vswrValue.toFixed(1)} : 1</span>
                      </div>
                      <input
                        type="range"
                        min={1.0}
                        max={10.0}
                        step={0.1}
                        value={vswrValue}
                        onChange={(e) => setVswrValue(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <div className="text-[11px] font-mono tabular-nums space-y-1 pt-1 border-t border-[var(--border-hairline)]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-muted)]">|Γ|:</span>
                        <span className="whitespace-nowrap">{vswrMetrics.reflectionCoeff.toFixed(3)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-muted)]">Return loss:</span>
                        <span className="whitespace-nowrap">{vswrMetrics.returnLossDb.toFixed(1)} dB</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-muted)]">Mismatch loss:</span>
                        <span className="text-amber-600 dark:text-amber-400 font-semibold whitespace-nowrap">
                          {vswrMetrics.mismatchLossDb.toFixed(2)} dB
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-muted)]">Delivered:</span>
                        <span className="whitespace-nowrap">{vswrMetrics.deliveredPowerPct.toFixed(1)}%</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT 4 COLUMNS: STICKY RECEIVER & SYNTHETIC LAB CONTROL DECK */}
            <div className="lg:col-span-4 min-w-0 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5 lg:sticky lg:top-4">
              {/* 1. Band Presets & Regional FM Grid */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1.5">
                  <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>1. Band Presets &amp; Regional Grid</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="preset-fm-btn"
                    onClick={() => {
                      if (sourceMode === 'synthetic') applySyntheticScenario('fm_stereo');
                      else {
                        setCenterFreqMHz(98.1);
                        setDipoleFreqMHz(98.1);
                        setSampleRateHz(1_024_000);
                        setScheme('WBFM');
                        setTuningOffsetKHz(0);
                      }
                    }}
                    className="py-1.5 px-2 rounded text-[11px] font-medium border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    FM Broadcast (98.1 MHz)
                  </button>
                  <button
                    type="button"
                    data-testid="preset-airband-btn"
                    onClick={() => {
                      if (sourceMode === 'synthetic') applySyntheticScenario('am_airband');
                      else {
                        setCenterFreqMHz(118.4);
                        setDipoleFreqMHz(118.4);
                        setSampleRateHz(1_024_000);
                        setScheme('AM');
                        setTuningOffsetKHz(0);
                      }
                    }}
                    className="py-1.5 px-2 rounded text-[11px] font-medium border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    Airband AM (118.4 MHz)
                  </button>
                  <button
                    type="button"
                    data-testid="preset-mw-btn"
                    onClick={() => {
                      if (sourceMode === 'synthetic') applySyntheticScenario('am_mw');
                      else {
                        setCenterFreqMHz(1.0);
                        setSampleRateHz(1_024_000);
                        setScheme('AM');
                        setTuningOffsetKHz(0);
                      }
                    }}
                    className="py-1.5 px-2 rounded text-[11px] font-medium border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    MW AM (1.0 MHz Direct)
                  </button>
                  <button
                    type="button"
                    data-testid="preset-cellular-btn"
                    onClick={() => {
                      if (sourceMode === 'synthetic') applySyntheticScenario('cellular_band');
                      else {
                        setCenterFreqMHz(945.0);
                        setDipoleFreqMHz(945.0);
                        setSampleRateHz(2_048_000);
                        setTuningOffsetKHz(0);
                      }
                    }}
                    className="py-1.5 px-2 rounded text-[11px] font-medium border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    Cellular (945 MHz Lock)
                  </button>
                </div>

                <label className="block text-[11px]">
                  <span className="text-[var(--text-muted)] block mb-1">Regional FM Grid &amp; De-emphasis</span>
                  <select
                    onChange={(e) => {
                      const reg = REGIONAL_FM_BANDS.find((r) => r.id === e.target.value);
                      if (reg) {
                        setDeemphasis(reg.defaultDeemphasis);
                        if (centerFreqMHz < reg.bandStartMHz || centerFreqMHz > reg.bandEndMHz) {
                          setCenterFreqMHz(Number(((reg.bandStartMHz + reg.bandEndMHz) / 2).toFixed(1)));
                        }
                      }
                    }}
                    className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                    defaultValue="eu_et_africa"
                  >
                    {REGIONAL_FM_BANDS.map((r) => (
                      <option key={r.id} value={r.id}>{r.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              {/* 2. RF Tuner & ADC Hardware Controls */}
              <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  2. RF Tuner, Sample Rate &amp; Gain
                </div>

                <label className="block text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="text-[var(--text-secondary)]">Center frequency (MHz)</span>
                    <span className="font-mono font-semibold text-[var(--text-primary)]">{centerFreqMHz.toFixed(3)} MHz</span>
                  </div>
                  <input
                    type="number"
                    min={0.5}
                    max={1766}
                    step={0.1}
                    value={centerFreqMHz}
                    onChange={(e) => setCenterFreqMHz(Math.max(0.5, Math.min(1766, Number(e.target.value) || 98.1)))}
                    className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)]"
                  />
                </label>

                <label className="block text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="text-[var(--text-secondary)]">Digital NCO offset</span>
                    <span className="font-mono text-[var(--text-primary)]">
                      {tuningOffsetKHz >= 0 ? '+' : ''}{tuningOffsetKHz} kHz
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-Math.round((sampleRateHz / 2000) * 0.85)}
                    max={Math.round((sampleRateHz / 2000) * 0.85)}
                    step={5}
                    value={tuningOffsetKHz}
                    onChange={(e) => setTuningOffsetKHz(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block text-xs">
                  <span className="text-[var(--text-secondary)] block mb-1">Valid RTL-SDR Sample Rate</span>
                  <select
                    value={sampleRateHz}
                    onChange={(e) => setSampleRateHz(Number(e.target.value))}
                    className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                  >
                    {VALID_RTL_SAMPLE_RATES_HZ.map((hz) => (
                      <option key={hz} value={hz}>{(hz / 1e6).toFixed(3)} MSPS</option>
                    ))}
                  </select>
                </label>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">R820T2 Gain (Discrete Steps)</span>
                    <button
                      type="button"
                      onClick={() => setAutoAgc((v) => !v)}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                        autoAgc
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {autoAgc ? 'Auto AGC ON' : `${gainDb.toFixed(1)} dB`}
                    </button>
                  </div>
                  {!autoAgc && (
                    <select
                      value={snapToNearestDiscreteGain(gainDb, discreteGains)}
                      onChange={(e) => setGainDb(Number(e.target.value))}
                      className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]"
                    >
                      {discreteGains.map((g) => (
                        <option key={g} value={g}>{g.toFixed(1)} dB</option>
                      ))}
                    </select>
                  )}
                </div>

                <label className="block text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="text-[var(--text-secondary)]">PPM crystal trim</span>
                    <span className="font-mono text-[var(--text-primary)]">{ppmOffset} ppm</span>
                  </div>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={1}
                    value={ppmOffset}
                    onChange={(e) => setPpmOffset(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>

              {/* 3. Demodulator, MPX Stereo, De-emphasis & Squelch */}
              <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
                <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  3. Demodulation, Stereo &amp; Audio Conditioning
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {(['WBFM', 'NFM', 'AM'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={sdrResult.cellularLocked}
                      onClick={() => setScheme(m)}
                      className={`py-1.5 rounded text-xs font-semibold border transition-colors ${
                        sdrResult.effectiveScheme === m
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                {sdrResult.effectiveScheme === 'WBFM' && (
                  <div className="space-y-2 rounded bg-[var(--bg-surface-muted)] p-2.5 border border-[var(--border-hairline)] text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-secondary)]">Stereo / Mono Switch</span>
                      <div className="inline-flex rounded border border-[var(--border-hairline)] overflow-hidden">
                        {(['stereo', 'mono'] as const).map((sm) => (
                          <button
                            key={sm}
                            type="button"
                            onClick={() => setStereoDecodeMode(sm)}
                            className={`px-2 py-0.5 text-[11px] font-mono ${
                              stereoDecodeMode === sm
                                ? 'bg-[var(--accent-primary)] text-white'
                                : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {sm.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="block text-[11px]">
                      <div className="flex justify-between mb-1">
                        <span className="text-[var(--text-muted)]">38 kHz Pilot Phase Error φ</span>
                        <span className="font-mono text-[var(--text-primary)]">{pilotPhaseErrorDeg}° (cos φ={Math.cos((pilotPhaseErrorDeg * Math.PI) / 180).toFixed(2)})</span>
                      </div>
                      <input
                        type="range"
                        min={-90}
                        max={90}
                        step={5}
                        value={pilotPhaseErrorDeg}
                        onChange={(e) => setPilotPhaseErrorDeg(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  </div>
                )}

                {sdrResult.effectiveScheme === 'NFM' && (
                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">NFM Deviation Δf</span>
                      <span className="font-mono text-[var(--text-primary)]">±{(nfmDeviationHz / 1000).toFixed(1)} kHz</span>
                    </div>
                    <input
                      type="range"
                      min={2500}
                      max={5000}
                      step={500}
                      value={nfmDeviationHz}
                      onChange={(e) => setNfmDeviationHz(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                )}

                {sdrResult.effectiveScheme === 'AM' && (
                  <div className="space-y-2 rounded bg-[var(--bg-surface-muted)] p-2.5 border border-[var(--border-hairline)] text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-secondary)]">AM Detector</span>
                      <select
                        value={amDemodMethod}
                        onChange={(e) => setAmDemodMethod(e.target.value as AmDemodMethod)}
                        className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2 py-0.5 text-[11px] font-mono"
                      >
                        <option value="envelope">Envelope |z[n]|</option>
                        <option value="synchronous">Synchronous Re(z·LO)</option>
                      </select>
                    </div>
                    {amDemodMethod === 'synchronous' && (
                      <label className="block text-[11px]">
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--text-muted)]">Carrier Sync Freq Error Δf</span>
                          <span className="font-mono text-[var(--text-primary)]">{amSyncErrorHz} Hz</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={250}
                          step={5}
                          value={amSyncErrorHz}
                          onChange={(e) => setAmSyncErrorHz(Number(e.target.value))}
                          className="w-full accent-[var(--accent-primary)]"
                        />
                      </label>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">FM De-emphasis</span>
                  <div className="inline-flex rounded border border-[var(--border-hairline)] overflow-hidden">
                    {(['50us', '75us', 'off'] as const).map((dp) => (
                      <button
                        key={dp}
                        type="button"
                        disabled={sdrResult.effectiveScheme === 'AM'}
                        onClick={() => setDeemphasis(dp)}
                        className={`px-2 py-0.5 text-[11px] font-mono ${
                          sdrResult.deemphasisApplied === dp
                            ? 'bg-[var(--accent-primary)] text-white'
                            : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {dp === 'off' ? 'OFF' : dp}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="block">
                    <div className="flex justify-between mb-1 text-[11px]">
                      <span className="text-[var(--text-muted)]">Squelch SNR</span>
                      <span className="font-mono">{squelchSnrDb.toFixed(0)} dB</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={25}
                      step={1}
                      value={squelchSnrDb}
                      onChange={(e) => setSquelchSnrDb(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                  <label className="block">
                    <div className="flex justify-between mb-1 text-[11px]">
                      <span className="text-[var(--text-muted)]">Audio Vol</span>
                      <span className="font-mono">{(audioGain * 100).toFixed(0)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1.8}
                      step={0.1}
                      value={audioGain}
                      onChange={(e) => setAudioGain(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>
              </div>

              {/* 4. SYNTHETIC SDR LAB SCENARIOS & SIGNAL SYNTHESIS */}
              {sourceMode === 'synthetic' && (
                <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
                  <div className="text-xs font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>4. Synthetic SDR Lab Scenarios</span>
                  </div>

                  <label className="block text-xs">
                    <span className="text-[var(--text-secondary)] block mb-1">Active RF Experiment Preset</span>
                    <select
                      data-testid="synthetic-scenario-select"
                      value={scenarioId}
                      onChange={(e) => applySyntheticScenario(e.target.value as SyntheticScenarioId)}
                      className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      {SYNTHETIC_SCENARIOS.map((sc) => (
                        <option key={sc.id} value={sc.id}>{sc.label}</option>
                      ))}
                    </select>
                  </label>

                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">Target RF SNR</span>
                      <span className="font-mono">{simSnrDb} dB</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      step={1}
                      value={simSnrDb}
                      onChange={(e) => setSimSnrDb(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>

                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">Carrier Amplitude / Overload</span>
                      <span className="font-mono">{simCarrierAmp.toFixed(2)} FS</span>
                    </div>
                    <input
                      type="range"
                      min={0.08}
                      max={1.5}
                      step={0.04}
                      value={simCarrierAmp}
                      onChange={(e) => setSimCarrierAmp(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className="block">
                      <span className="text-[11px] text-[var(--text-muted)] block mb-1">Baseband Waveform</span>
                      <select
                        value={simWaveform}
                        onChange={(e) => setSimWaveform(e.target.value as BasebandWaveformKind)}
                        className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-1.5 py-1 text-[11px]"
                      >
                        <option value="sinusoid">Sinusoid</option>
                        <option value="sum_of_tones">Sum of Tones</option>
                        <option value="speech_like">Speech-like</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-[var(--text-muted)] block mb-1">Tone Freq (Hz)</span>
                      <input
                        type="number"
                        min={150}
                        max={4000}
                        step={20}
                        value={simMsgFreqHz}
                        onChange={(e) => setSimMsgFreqHz(Math.max(150, Math.min(4000, Number(e.target.value) || 440)))}
                        className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2 py-1 font-mono text-[11px]"
                      />
                    </label>
                  </div>

                  {scheme === 'WBFM' && (
                    <label className="block text-xs">
                      <div className="flex justify-between mb-1">
                        <span className="text-[var(--text-secondary)]">FM Peak Deviation Δf</span>
                        <span className="font-mono">±{(simFmDevHz / 1000).toFixed(0)} kHz</span>
                      </div>
                      <input
                        type="range"
                        min={15_000}
                        max={95_000}
                        step={5_000}
                        value={simFmDevHz}
                        onChange={(e) => setSimFmDevHz(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  )}

                  {scheme === 'AM' && (
                    <label className="block text-xs">
                      <div className="flex justify-between mb-1">
                        <span className="text-[var(--text-secondary)]">AM Modulation Index μ</span>
                        <span className="font-mono">{(simAmDepth * 100).toFixed(0)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.1}
                        max={1.2}
                        step={0.05}
                        value={simAmDepth}
                        onChange={(e) => setSimAmDepth(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  )}

                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">ADC Resolution (Quantization Study)</span>
                      <span className="font-mono">{simAdcBits} bits (SQNR ≈ {(6.02 * simAdcBits + 1.76).toFixed(1)} dB)</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={12}
                      step={1}
                      value={simAdcBits}
                      onChange={(e) => setSimAdcBits(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <label className="block">
                      <div className="flex justify-between mb-0.5">
                        <span className="text-[var(--text-muted)]">Interfere dBc</span>
                        <span className="font-mono">{simIntDb}</span>
                      </div>
                      <input
                        type="range"
                        min={-50}
                        max={10}
                        step={2}
                        value={simIntDb}
                        onChange={(e) => setSimIntDb(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="block">
                      <div className="flex justify-between mb-0.5">
                        <span className="text-[var(--text-muted)]">Spacing kHz</span>
                        <span className="font-mono">{simIntSpacingKHz}</span>
                      </div>
                      <input
                        type="range"
                        min={-400}
                        max={400}
                        step={20}
                        value={simIntSpacingKHz}
                        onChange={(e) => setSimIntSpacingKHz(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <label className="block">
                      <span className="text-[var(--text-muted)] block">Drift Hz</span>
                      <input
                        type="number"
                        step={500}
                        value={simDriftHz}
                        onChange={(e) => setSimDriftHz(Number(e.target.value) || 0)}
                        className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[var(--text-muted)] block">Multipath</span>
                      <input
                        type="number"
                        min={0}
                        max={0.9}
                        step={0.1}
                        value={simMultipath}
                        onChange={(e) => setSimMultipath(Math.max(0, Math.min(0.9, Number(e.target.value) || 0)))}
                        className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[var(--text-muted)] block">IMD3 Drive</span>
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.1}
                        value={simImdDrive}
                        onChange={(e) => setSimImdDrive(Math.max(0, Math.min(1, Number(e.target.value) || 0)))}
                        className="w-full rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      }
      chainSection={
        <div className="space-y-6">
          <SdrStageChainSection
            stages={sdrResult.stages}
            firDesign={sdrResult.firDesign}
            sampleRateHz={sdrResult.sampleRateHz}
            decimatedRateHz={sdrResult.decimatedRateHz}
          />

          {/* SECTION H: COURSE SYLLABUS THEORY INTEGRATION */}
          <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Course Syllabus Connections — Where Every Communication Concept Appears in RTL-SDR
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Click any syllabus topic chip to inspect the dedicated theoretical module behind that RTL-SDR stage.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {SDR_THEORY_CONNECTIONS.map((card) => (
                <div
                  key={card.topicId}
                  className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 flex flex-col justify-between gap-2.5 text-xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">{card.whatConcept}</span>
                      <button
                        type="button"
                        onClick={() => navigateTopic(card.topicId)}
                        className="inline-flex items-center gap-0.5 shrink-0 px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--accent-primary)]/40 text-[var(--accent-primary)] text-[10px] font-medium hover:bg-[var(--accent-primary)] hover:text-white transition-colors"
                      >
                        <span>{card.topicTitle}</span>
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      <strong>Why:</strong> {card.whyUsed}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      <strong>Where:</strong> {card.whereInSdr}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      <strong>Observe:</strong> {card.whatObserved}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
