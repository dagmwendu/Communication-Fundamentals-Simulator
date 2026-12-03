import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Antenna,
  Download,
  Lock,
  Pause,
  Radio,
  ShieldCheck,
  Upload,
  Usb,
  Volume2,
} from 'lucide-react';
import { PageTemplate, type FormulaItem, type ReadoutItem } from '../PageTemplate';
import { SignalChainSection } from '../am/SignalChainSection';
import { IQPlot, SpectrumPlot, TimePlot, WaterfallPlot } from '../plots';
import {
  BUNDLED_CAPTURES,
  computeDipoleMetrics,
  computeVswrMetrics,
  evaluateRtlSdrChain,
  isCellularBandHz,
  parseIqCaptureBuffer,
  type SdrCaptureId,
  type SdrSourceMode,
} from '../../engine/rtlSdr';
import { RtlSdrUsbSession, checkWebUsbSupport } from '../../engine/rtlSdrWebUsb';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { useSdrAudio } from './useSdrAudio';

const SAMPLE_RATE_OPTIONS = [
  { hz: 256_000, label: '0.256 MSPS' },
  { hz: 1_024_000, label: '1.024 MSPS' },
  { hz: 1_536_000, label: '1.536 MSPS' },
  { hz: 2_048_000, label: '2.048 MSPS' },
  { hz: 2_400_000, label: '2.400 MSPS' },
];

const FORMULAS: FormulaItem[] = [
  { label: 'FM arctan', tex: '\\Delta\\phi[n] = \\arg\\!\\left(z[n]\\,z^*[n-1]\\right)' },
  { label: 'Dipole', tex: 'L_{\\text{side}} \\approx \\frac{75}{f_{\\text{MHz}}}\\text{ m}' },
  { label: 'VSWR', tex: '|\\Gamma| = \\frac{\\text{VSWR}-1}{\\text{VSWR}+1}' },
];

export function RtlSdrPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  // Source & hardware connection
  const [sourceMode, setSourceMode] = useState<SdrSourceMode>('recorded');
  const [captureId, setCaptureId] = useState<SdrCaptureId>('fm-dipole');
  const [usbStatus, setUsbStatus] = useState<string>('No RTL-SDR dongle connected');
  const [usbConnected, setUsbConnected] = useState(false);
  const [usbError, setUsbError] = useState<string | null>(null);
  const [liveIqPacket, setLiveIqPacket] = useState<Uint8Array | null>(null);
  const usbSessionRef = useRef<RtlSdrUsbSession | null>(null);
  const liveSnapChunksRef = useRef<Uint8Array[]>([]);
  const [liveRecCount, setLiveRecCount] = useState(0);
  const isRecordingSnapRef = useRef(false);
  const [recordingSnap, setRecordingSnap] = useState(false);
  const liveAudioPushRef = useRef<((pkt: Uint8Array) => void) | null>(null);

  // Loaded .cu8 capture cache + optional user-imported capture file
  const [captureCache, setCaptureCache] = useState<Partial<Record<SdrCaptureId, Uint8Array>>>({});
  const [customCapture, setCustomCapture] = useState<{
    filename: string;
    formatLabel: string;
    iqUint8: Uint8Array;
    totalComplexSamples: number;
  } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Tuner & demodulator controls
  const [centerFreqMHz, setCenterFreqMHz] = useState(98.1);
  const [tuningOffsetKHz, setTuningOffsetKHz] = useState(0);
  const [sampleRateHz, setSampleRateHz] = useState(1_024_000);
  const [gainDb, setGainDb] = useState(28);
  const [autoAgc, setAutoAgc] = useState(false);
  const [ppmOffset, setPpmOffset] = useState(0);
  const [simScheme, setSimScheme] = useState<'FM' | 'AM'>('FM');
  const [simModParam, setSimModParam] = useState(1.8);
  const [simNoiseLevel, setSimNoiseLevel] = useState(0.03);

  // Antenna calculators & recorded comparison
  const [dipoleFreqMHz, setDipoleFreqMHz] = useState(98.1);
  const [vswrValue, setVswrValue] = useState(1.5);
  const [antennaCompareBand, setAntennaCompareBand] = useState<'fm' | 'cellular'>('fm');

  // Animation ticker for live waterfall & animated demodulator
  const [frameTick, setFrameTick] = useState(0);

  const webUsbCap = useMemo(() => checkWebUsbSupport(), []);

  const resetPage = () => {
    void usbSessionRef.current?.disconnect();
    setUsbConnected(false);
    setLiveIqPacket(null);
    setUsbError(null);
    setUsbStatus('No RTL-SDR dongle connected');
    setRecordingSnap(false);
    isRecordingSnapRef.current = false;
    liveSnapChunksRef.current = [];
    setLiveRecCount(0);
    setCustomCapture(null);
    setFileError(null);
    setSourceMode('recorded');
    setCaptureId('fm-dipole');
    setCenterFreqMHz(98.1);
    setTuningOffsetKHz(0);
    setSampleRateHz(1_024_000);
    setGainDb(28);
    setAutoAgc(false);
    setPpmOffset(0);
    setSimScheme('FM');
    setSimModParam(1.8);
    setSimNoiseLevel(0.03);
    setDipoleFreqMHz(98.1);
    setVswrValue(1.5);
    setAntennaCompareBand('fm');
  };

  useEffect(() => {
    if (resetCounter > 0) resetPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetCounter]);

  useEffect(() => {
    return () => {
      void usbSessionRef.current?.disconnect();
    };
  }, []);

  const fetchedCapsRef = useRef<Set<SdrCaptureId>>(new Set());

  // Load real binary .cu8 capture files for active selection & two-antenna overlay
  useEffect(() => {
    let cancelled = false;
    const neededIds: SdrCaptureId[] = [
      captureId,
      'fm-dipole',
      'fm-blade',
      'cellular-blade',
      'cellular-dipole',
      'noise-floor',
    ];
    for (const id of neededIds) {
      if (fetchedCapsRef.current.has(id)) continue;
      const spec = BUNDLED_CAPTURES.find((c) => c.id === id);
      if (!spec) continue;
      fetchedCapsRef.current.add(id);
      void fetch(spec.capturePath)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => {
          if (!buf || cancelled) {
            if (!buf) fetchedCapsRef.current.delete(id);
            return;
          }
          const bytes = new Uint8Array(buf);
          setCaptureCache((prev) => (prev[id] ? prev : { ...prev, [id]: bytes }));
        })
        .catch(() => {
          fetchedCapsRef.current.delete(id);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [captureId]);

  // Queue real-time hardware retuning whenever connected & sliders move
  useEffect(() => {
    if (!usbConnected || !usbSessionRef.current) return;
    usbSessionRef.current.queueConfigUpdate({
      centerFreqHz: Math.round(centerFreqMHz * 1e6),
      sampleRateHz,
      gainDb: autoAgc ? null : gainDb,
      ppm: ppmOffset,
    });
  }, [usbConnected, centerFreqMHz, sampleRateHz, gainDb, autoAgc, ppmOffset]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setFrameTick((t) => t + 1);
    }, 110);
    return () => window.clearInterval(id);
  }, []);

  const activeCapture = useMemo(
    () => BUNDLED_CAPTURES.find((c) => c.id === captureId) ?? BUNDLED_CAPTURES[0],
    [captureId],
  );

  // Sync center frequency and rate cleanly when user picks a bundled capture
  const selectRecordedCapture = (id: SdrCaptureId) => {
    const cap = BUNDLED_CAPTURES.find((c) => c.id === id);
    setCustomCapture(null);
    setFileError(null);
    setSourceMode('recorded');
    setCaptureId(id);
    setTuningOffsetKHz(0);
    if (cap) {
      setCenterFreqMHz(Number((cap.centerFreqHz / 1e6).toFixed(3)));
      setSampleRateHz(cap.sampleRateHz);
      setDipoleFreqMHz(Number((cap.centerFreqHz / 1e6).toFixed(1)));
      if (cap.comparisonGroup === 'fm' || cap.comparisonGroup === 'cellular') {
        setAntennaCompareBand(cap.comparisonGroup);
      }
    }
  };

  const applyPreset = (preset: 'fm' | 'airband' | 'cellular' | 'noise') => {
    setTuningOffsetKHz(0);
    if (preset === 'fm') {
      if (sourceMode === 'recorded' && !customCapture) selectRecordedCapture('fm-dipole');
      else {
        setCenterFreqMHz(98.1);
        setSampleRateHz(1_024_000);
        setSimScheme('FM');
      }
      setDipoleFreqMHz(98.1);
      setAntennaCompareBand('fm');
    } else if (preset === 'airband') {
      if (sourceMode === 'recorded' && !customCapture) selectRecordedCapture('airband-dipole');
      else {
        setCenterFreqMHz(118.4);
        setSampleRateHz(1_024_000);
        setSimScheme('AM');
      }
      setDipoleFreqMHz(118.4);
    } else if (preset === 'cellular') {
      if (sourceMode === 'recorded' && !customCapture) selectRecordedCapture('cellular-blade');
      else {
        setCenterFreqMHz(945.0);
        setSampleRateHz(2_048_000);
      }
      setDipoleFreqMHz(945.0);
      setAntennaCompareBand('cellular');
    } else {
      selectRecordedCapture('noise-floor');
    }
  };

  const handleConnectUsb = async () => {
    setUsbError(null);
    if (usbConnected) {
      await usbSessionRef.current?.disconnect();
      setUsbConnected(false);
      setLiveIqPacket(null);
      setRecordingSnap(false);
      isRecordingSnapRef.current = false;
      setUsbStatus('RTL-SDR disconnected');
      setSourceMode('recorded');
      return;
    }

    if (!usbSessionRef.current) {
      usbSessionRef.current = new RtlSdrUsbSession();
    }
    try {
      const info = await usbSessionRef.current.connectAndConfigure(
        Math.round(centerFreqMHz * 1e6),
        sampleRateHz,
        autoAgc ? null : gainDb,
        ppmOffset,
      );
      setUsbConnected(true);
      setUsbStatus(
        `Connected: ${info.deviceLabel} @ ${(info.actualCenterFreqHz / 1e6).toFixed(3)} MHz (${(info.actualSampleRateHz / 1e6).toFixed(3)} MSPS)`,
      );
      setSourceMode('live');
      usbSessionRef.current.startLoop(
        (pkt) => {
          setLiveIqPacket(pkt);
          liveAudioPushRef.current?.(pkt);
          if (isRecordingSnapRef.current) {
            liveSnapChunksRef.current.push(pkt.slice());
            setLiveRecCount(liveSnapChunksRef.current.length);
            if (liveSnapChunksRef.current.length >= 32) {
              isRecordingSnapRef.current = false;
              setRecordingSnap(false);
              const totalLen = liveSnapChunksRef.current.reduce((s, a) => s + a.length, 0);
              const merged = new Uint8Array(totalLen);
              let off = 0;
              for (const chunk of liveSnapChunksRef.current) {
                merged.set(chunk, off);
                off += chunk.length;
              }
              const blob = new Blob([merged], { type: 'application/octet-stream' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `rtlsdr_${centerFreqMHz.toFixed(1)}MHz_${Math.round(sampleRateHz / 1000)}kSPS.cu8`;
              a.click();
              URL.revokeObjectURL(url);
              liveSnapChunksRef.current = [];
            }
          }
        },
        (actualFreqHz, actualRateHz) => {
          setUsbStatus(
            `Live hardware @ ${(actualFreqHz / 1e6).toFixed(3)} MHz (${(actualRateHz / 1e6).toFixed(3)} MSPS)`,
          );
        },
        (errMsg) => {
          setUsbError(errMsg);
          setUsbConnected(false);
          setLiveIqPacket(null);
          setRecordingSnap(false);
          isRecordingSnapRef.current = false;
          setSourceMode('recorded');
        },
      );
    } catch (err) {
      setUsbError(
        err instanceof Error
          ? err.message
          : 'No RTL-SDR hardware connected. Falling back to bundled recorded captures.',
      );
      setUsbConnected(false);
      setLiveIqPacket(null);
    }
  };

  const handleImportIqFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileError(null);
    try {
      // Cap at 32 MB for instant browser decoding
      const slice = file.size > 32 * 1024 * 1024 ? file.slice(0, 32 * 1024 * 1024) : file;
      const buf = await slice.arrayBuffer();
      const parsed = parseIqCaptureBuffer(buf, file.name);
      if (parsed.totalComplexSamples < 2048) {
        setFileError('Capture file is too short (needs at least 2048 complex I/Q samples).');
        return;
      }
      setCustomCapture({
        filename: file.name,
        formatLabel: parsed.formatLabel,
        iqUint8: parsed.iqUint8,
        totalComplexSamples: parsed.totalComplexSamples,
      });
      if (parsed.detectedSampleRateHz && parsed.detectedSampleRateHz >= 200_000) {
        setSampleRateHz(parsed.detectedSampleRateHz);
      }
      setTuningOffsetKHz(0);
      setSourceMode('recorded');
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not decode IQ capture file.');
    }
  };

  const toggleSaveLiveCu8 = () => {
    if (!usbConnected) return;
    if (recordingSnap) {
      isRecordingSnapRef.current = false;
      setRecordingSnap(false);
      liveSnapChunksRef.current = [];
      setLiveRecCount(0);
    } else {
      liveSnapChunksRef.current = [];
      setLiveRecCount(0);
      isRecordingSnapRef.current = true;
      setRecordingSnap(true);
    }
  };

  const activeRecordedBytes =
    customCapture?.iqUint8 ?? captureCache[captureId] ?? null;

  const sdrResult = useMemo(
    () =>
      evaluateRtlSdrChain({
        sourceMode,
        captureId,
        centerFreqHz: centerFreqMHz * 1e6,
        tuningOffsetHz: tuningOffsetKHz * 1000,
        sampleRateHz,
        gainDb,
        scheme: simScheme,
        simModParam,
        noiseLevel: simNoiseLevel,
        frameTick,
        liveIqInterleaved: liveIqPacket,
        recordedIqInterleaved: activeRecordedBytes,
        customRecordedMode: customCapture !== null,
      }),
    [
      sourceMode,
      captureId,
      centerFreqMHz,
      tuningOffsetKHz,
      sampleRateHz,
      gainDb,
      simScheme,
      simModParam,
      simNoiseLevel,
      frameTick,
      liveIqPacket,
      activeRecordedBytes,
      customCapture,
    ],
  );

  // Shifted positive frequency axis [0 .. fs] for aligned WebGL Waterfall display
  const waterfallAxisHz = useMemo(() => {
    const n = sdrResult.rfOffsetHz.length;
    const half = sdrResult.sampleRateHz / 2;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = sdrResult.rfOffsetHz[i] + half;
    return out;
  }, [sdrResult.rfOffsetHz, sdrResult.sampleRateHz]);

  // Recorded antenna overlay comparison (Dipole vs Cellular Blade + Noise Floor on same band)
  const antennaOverlay = useMemo(() => {
    const targetBandRate = antennaCompareBand === 'fm' ? 1_024_000 : 2_048_000;
    const dipoleCap: SdrCaptureId = antennaCompareBand === 'fm' ? 'fm-dipole' : 'cellular-dipole';
    const bladeCap: SdrCaptureId = antennaCompareBand === 'fm' ? 'fm-blade' : 'cellular-blade';

    const dipRes = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: dipoleCap,
      centerFreqHz: antennaCompareBand === 'fm' ? 98.1e6 : 945e6,
      tuningOffsetHz: 0,
      sampleRateHz: targetBandRate,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.8,
      noiseLevel: 0.025,
      recordedIqInterleaved: captureCache[dipoleCap] ?? null,
    });
    const bladeRes = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: bladeCap,
      centerFreqHz: antennaCompareBand === 'fm' ? 98.1e6 : 945e6,
      tuningOffsetHz: 0,
      sampleRateHz: targetBandRate,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.8,
      noiseLevel: 0.025,
      recordedIqInterleaved: captureCache[bladeCap] ?? null,
    });
    const floorRes = evaluateRtlSdrChain({
      sourceMode: 'recorded',
      captureId: 'noise-floor',
      centerFreqHz: 98.1e6,
      tuningOffsetHz: 0,
      sampleRateHz: targetBandRate,
      gainDb: 28,
      scheme: 'FM',
      simModParam: 1.0,
      noiseLevel: 0.025,
      recordedIqInterleaved: captureCache['noise-floor'] ?? null,
    });

    return { dipRes, bladeRes, floorRes, targetBandRate };
  }, [antennaCompareBand, captureCache]);

  // Audio playback
  const sdrAudio = useSdrAudio({
    scheme: sdrResult.effectiveScheme,
    cellularLocked: sdrResult.cellularLocked,
    snrDb: sdrResult.estimatedSnrDb,
    tuningOffsetHz: tuningOffsetKHz * 1000,
    sampleRateHz: sdrResult.sampleRateHz,
    hasCarrier:
      !(sourceMode === 'recorded' && !customCapture && captureId === 'noise-floor') &&
      sdrResult.estimatedSnrDb > 2.0,
    isLiveHardware: sdrResult.provenance === 'live',
    recordedIqBuffer: sdrResult.provenance === 'recorded' ? activeRecordedBytes : null,
  });
  liveAudioPushRef.current = sdrAudio.pushLiveIqPacket;

  // Antenna metrics
  const dipoleMetrics = useMemo(() => computeDipoleMetrics(dipoleFreqMHz), [dipoleFreqMHz]);
  const vswrMetrics = useMemo(() => computeVswrMetrics(vswrValue), [vswrValue]);

  const decTimeAxisSec = useMemo(() => {
    const n = sdrResult.demodSamples.length;
    const out = new Float32Array(n);
    const dt = 1 / Math.max(1, sdrResult.decimatedRateHz);
    for (let i = 0; i < n; i++) out[i] = i * dt;
    return out;
  }, [sdrResult.demodSamples.length, sdrResult.decimatedRateHz]);

  const observations = useMemo(() => {
    if (sdrResult.cellularLocked) {
      return [
        `Cellular downlink band (${(sdrResult.tunedFreqHz / 1e6).toFixed(2)} MHz) is locked to Spectrum-Only mode: demodulator and audio remain disabled for receive-only compliance.`,
        `At 945 MHz, the wideband cellular blade captures ${antennaOverlay.bladeRes.estimatedSnrDb.toFixed(1)} dB SNR versus ${antennaOverlay.dipRes.estimatedSnrDb.toFixed(1)} dB on the mismatched FM dipole.`,
        `Digitized I/Q stream runs at ${(sdrResult.sampleRateHz / 1e6).toFixed(2)} MSPS and decimates by ÷${sdrResult.decimationFactor} before spectral estimation.`,
      ];
    }
    const pilotLine =
      sdrResult.effectiveScheme === 'FM'
        ? sdrResult.pilotDetected
          ? `FM MPX spectrum clearly exposes the 19.0 kHz stereo pilot (${sdrResult.pilotLevelDbc.toFixed(1)} dBFS) between baseband L+R and 38 kHz L−R.`
          : 'No 19 kHz stereo pilot detected above noise floor — output defaults to mono/noise.'
        : `AM envelope √(I² + Q²) recovers speech-band audio with ${ (sdrResult.amModDepth * 100).toFixed(0) }% modulation depth.`;

    const antDiff = antennaOverlay.dipRes.estimatedSnrDb - antennaOverlay.bladeRes.estimatedSnrDb;
    return [
      pilotLine,
      `Tuned at ${(sdrResult.tunedFreqHz / 1e6).toFixed(3)} MHz (${sdrResult.provenance.toUpperCase()}): occupied RF bandwidth is ${(sdrResult.occupiedBwHz / 1e3).toFixed(1)} kHz (Estimated SNR ${sdrResult.estimatedSnrDb.toFixed(1)} dB).`,
      `Same-band antenna comparison shows the ${antennaCompareBand === 'fm' ? 'FM dipole leads the blade by ' + antDiff.toFixed(1) + ' dB at 98.1 MHz' : 'cellular blade leads the FM dipole by ' + (-antDiff).toFixed(1) + ' dB at 945 MHz'}.`,
    ];
  }, [sdrResult, antennaOverlay, antennaCompareBand]);

  const readouts: ReadoutItem[] = useMemo(() => {
    const items: ReadoutItem[] = [
      {
        id: 'bw',
        label: 'Occupied bandwidth',
        measured: (sdrResult.occupiedBwHz / 1e3).toFixed(1),
        formula: (sdrResult.carsonBwHz / 1e3).toFixed(1),
        unit: 'kHz',
        definition:
          sdrResult.effectiveScheme === 'FM'
            ? 'Carson 2(Δf + fm)'
            : sdrResult.effectiveScheme === 'AM'
            ? 'AM passband 2W'
            : 'Wideband downlink envelope',
        matchesFormula:
          sdrResult.cellularLocked ||
          Math.abs(sdrResult.occupiedBwHz - sdrResult.carsonBwHz) / Math.max(1000, sdrResult.carsonBwHz) < 0.45,
        toleranceNote: 'Windowed 96% power width',
      },
    ];

    if (sdrResult.effectiveScheme === 'FM') {
      items.push({
        id: 'fm-dev',
        label: 'FM peak deviation / β',
        measured: `${(sdrResult.peakDeviationHz / 1e3).toFixed(1)} kHz (β=${sdrResult.fmModIndex.toFixed(2)})`,
        formula: `${(sdrResult.formulaDeviationHz / 1e3).toFixed(1)} kHz (β=${sdrResult.formulaFmModIndex.toFixed(2)})`,
        unit: '',
        definition: 'Arctangent phase derivative Δφ·fs/(2π)',
        matchesFormula:
          sdrResult.formulaDeviationHz === 0 ||
          Math.abs(sdrResult.peakDeviationHz - sdrResult.formulaDeviationHz) / Math.max(1000, sdrResult.formulaDeviationHz) < 0.4,
        toleranceNote: 'Includes pilot + adjacent noise',
      });
      items.push({
        id: 'pilot',
        label: '19 kHz stereo pilot',
        measured: sdrResult.pilotDetected ? `${sdrResult.pilotLevelDbc.toFixed(1)} dBFS` : 'Not detected',
        formula: '19.00 kHz',
        unit: '',
        definition: sdrResult.pilotDetected ? `Detected near ${(sdrResult.pilotFreqHz / 1000).toFixed(1)} kHz` : 'Noise floor / mono',
        matchesFormula: sdrResult.pilotDetected ? true : null,
      });
    } else if (sdrResult.effectiveScheme === 'AM') {
      items.push({
        id: 'am-depth',
        label: 'AM modulation depth μ',
        measured: `${(sdrResult.amModDepth * 100).toFixed(0)}% (${sdrResult.amModDepth.toFixed(2)})`,
        formula: `${(sdrResult.formulaAmModDepth * 100).toFixed(0)}% (${sdrResult.formulaAmModDepth.toFixed(2)})`,
        unit: '',
        definition: '(Vmax − Vmin) / (Vmax + Vmin)',
        matchesFormula: Math.abs(sdrResult.amModDepth - sdrResult.formulaAmModDepth) < 0.25,
      });
    } else {
      items.push({
        id: 'cell-policy',
        label: 'Demodulator status',
        measured: 'LOCKED (Spectrum Only)',
        formula: 'Receive-only policy',
        unit: '',
        definition: 'Cellular bands never decoded or demodulated',
        matchesFormula: true,
      });
    }

    items.push({
      id: 'snr',
      label: 'Estimated RF SNR',
      measured: sdrResult.estimatedSnrDb.toFixed(1),
      formula: '10 log10(Psig / Pnoise,BW)',
      unit: 'dB',
      definition: `In-band signal vs median floor @ ${(sdrResult.sampleRateHz / 1e6).toFixed(2)} MSPS`,
      matchesFormula: null,
    });

    return items;
  }, [sdrResult]);

  const provenanceBadgeStyle =
    sdrResult.provenance === 'live'
      ? 'bg-emerald-600 text-white border-emerald-600'
      : sdrResult.provenance === 'recorded'
      ? 'bg-sky-600 text-white border-sky-600'
      : 'bg-amber-600 text-white border-amber-600';

  const provenanceText =
    sdrResult.provenance === 'live'
      ? 'LIVE HARDWARE'
      : sdrResult.provenance === 'recorded'
      ? 'RECORDED CAPTURE'
      : 'SIMULATED SIGNAL';

  const rfCenterMHz = sdrResult.centerFreqHz / 1e6;
  const rfSpanHalfHz = sdrResult.sampleRateHz / 2;

  return (
    <PageTemplate
      groupLabel="Real signals"
      title="RTL-SDR real-signal receiver"
      note="Walk a real hardware RTL-SDR dongle, bundled team captures, or a clearly labeled simulated signal through I/Q decimation, digital tuning, and analog demodulation. Strictly receive-only: cellular bands display spectrum only."
      formulas={FORMULAS}
      visualsAndControls={
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT STAGE (8 columns) */}
          <div className="lg:col-span-8 space-y-5">
            {/* A. RF Spectrum + Live Tuning Marker + Waterfall */}
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    data-testid="sdr-provenance-tag"
                    className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold tracking-wider border ${provenanceBadgeStyle}`}
                  >
                    {provenanceText}
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)] font-mono tabular-nums">
                      Center {rfCenterMHz.toFixed(3)} MHz · Tuned {(sdrResult.tunedFreqHz / 1e6).toFixed(3)} MHz
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono">
                      ADC {(sdrResult.sampleRateHz / 1e6).toFixed(3)} MSPS → ÷{sdrResult.decimationFactor} I/Q Decimation → {(sdrResult.decimatedRateHz / 1e3).toFixed(0)} kSPS
                    </div>
                  </div>
                </div>

                {/* Listen Button (disabled cleanly on cellular bands) */}
                <button
                  type="button"
                  data-testid="sdr-listen-btn"
                  disabled={sdrResult.cellularLocked}
                  onClick={() => void sdrAudio.toggleListen()}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors ${
                    sdrResult.cellularLocked
                      ? 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border-[var(--border-hairline)] cursor-not-allowed'
                      : sdrAudio.playing
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] hover:opacity-90'
                  }`}
                >
                  {sdrResult.cellularLocked ? (
                    <>
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cellular audio locked</span>
                    </>
                  ) : sdrAudio.playing ? (
                    <>
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Pause audio</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Listen</span>
                    </>
                  )}
                </button>
              </div>

              {sdrResult.cellularLocked && (
                <div
                  data-testid="cellular-policy-banner"
                  className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
                >
                  <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Receive-only cellular policy:</strong> spectrum &amp; channel occupancy displayed only. Demodulation, decoding, and audio monitoring are strictly disabled.
                  </span>
                </div>
              )}

              <SpectrumPlot
                title={`RF passband around ${rfCenterMHz.toFixed(2)} MHz (Offset Hz)`}
                freqHz={sdrResult.rfOffsetHz}
                traces={[
                  {
                    label: `${provenanceText} (${(sdrResult.sampleRateHz / 1e6).toFixed(2)} MSPS)`,
                    role: sdrResult.cellularLocked ? 'noise' : 'modulated',
                    magValues: sdrResult.rfMagDbFS,
                  },
                ]}
                yUnit="dBFS"
                minFreqHz={-rfSpanHalfHz}
                maxFreqHz={rfSpanHalfHz}
                bandwidthBracketHz={[
                  tuningOffsetKHz * 1000 - sdrResult.occupiedBwHz / 2,
                  tuningOffsetKHz * 1000 + sdrResult.occupiedBwHz / 2,
                ]}
                annotations={[
                  {
                    x: tuningOffsetKHz * 1000,
                    y: -8,
                    label: `▼ Tuned (${tuningOffsetKHz >= 0 ? '+' : ''}${tuningOffsetKHz} kHz)`,
                  },
                ]}
                showLegend={false}
                height={240}
                testId="sdr-rf-spectrum"
              />

              <WaterfallPlot
                title={`Live RF waterfall (${(sdrResult.sampleRateHz / 1e6).toFixed(2)} MHz span · Center at ${(sdrResult.sampleRateHz / 2000).toFixed(0)} kHz)`}
                freqHz={waterfallAxisHz}
                spectrumDbFS={sdrResult.rfMagDbFS}
                maxFreqHz={sdrResult.sampleRateHz}
                dbRange={[-85, 0]}
                historyRows={68}
                height={200}
                testId="sdr-rf-waterfall"
              />
            </div>

            {/* B. Digital I/Q + Animated Demodulator & MPX/Audio Spectrum */}
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Baseband I/Q samples &amp; animated {sdrResult.effectiveScheme === 'FM' ? 'arctangent discriminator' : sdrResult.effectiveScheme === 'AM' ? 'AM envelope detector' : 'spectrum monitor'}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    I[n] and Q[n] after ÷{sdrResult.decimationFactor} decimation feed the digital demodulator.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--accent-primary)]">
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{(sdrResult.decimatedRateHz / 1000).toFixed(0)} kSPS I/Q</span>
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <IQPlot
                  title={`Complex I/Q trajectory (÷${sdrResult.decimationFactor} decimated)`}
                  inPhase={sdrResult.iSamples}
                  quadrature={sdrResult.qSamples}
                  maxRangeV={1.4}
                  height={225}
                  testId="sdr-iq-plot"
                />

                {sdrResult.cellularLocked ? (
                  <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-5 flex flex-col items-center justify-center text-center space-y-2 min-h-[225px]">
                    <Lock className="h-7 w-7 text-amber-500" aria-hidden="true" />
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Cellular demodulator disabled
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] max-w-xs">
                      Receive-only coursework policy restricts cellular frequencies to RF spectrum &amp; power bandwidth observation only.
                    </p>
                  </div>
                ) : (
                  <SpectrumPlot
                    title={
                      sdrResult.effectiveScheme === 'FM'
                        ? 'Demodulated FM MPX (19 kHz pilot + L−R)'
                        : 'Demodulated AM voice spectrum'
                    }
                    freqHz={sdrResult.audioFreqHz}
                    traces={[
                      {
                        label: sdrResult.effectiveScheme === 'FM' ? 'MPX spectrum' : 'AM baseband',
                        role: 'recovered',
                        magValues: sdrResult.audioMagDbFS,
                      },
                    ]}
                    yUnit="dBFS"
                    minFreqHz={0}
                    maxFreqHz={sdrResult.effectiveScheme === 'FM' ? 56_000 : 8_000}
                    annotations={
                      sdrResult.pilotDetected
                        ? [
                            {
                              x: 19_000,
                              y: Math.max(-45, sdrResult.pilotLevelDbc + 4),
                              label: '19 kHz pilot',
                            },
                          ]
                        : []
                    }
                    showLegend={false}
                    height={225}
                    testId="sdr-mpx-spectrum"
                  />
                )}
              </div>

              {!sdrResult.cellularLocked && (
                <TimePlot
                  title={
                    sdrResult.effectiveScheme === 'FM'
                      ? 'Animated FM arctangent discriminator output Δφ[n]'
                      : 'Animated AM envelope detector output √(I² + Q²)'
                  }
                  timeAxisSec={decTimeAxisSec}
                  traces={[
                    {
                      label: sdrResult.effectiveScheme === 'FM' ? 'Instantaneous deviation' : 'Envelope output',
                      role: 'recovered',
                      samples: sdrResult.demodSamples,
                    },
                    {
                      label: 'Smoothed audio',
                      role: 'message',
                      samples: sdrResult.audioOutSamples,
                      dashed: true,
                    },
                  ]}
                  height={185}
                  testId="sdr-demod-time"
                />
              )}
            </div>

            {/* C. Antenna Comparison Overlay + Short Antenna Engineering Cards */}
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Antenna notes &amp; two-antenna recorded comparison
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Overlay the exact same band recorded with the tuned FM dipole versus the cellular blade antenna.
                  </p>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="compare-band-fm"
                    onClick={() => setAntennaCompareBand('fm')}
                    className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                      antennaCompareBand === 'fm'
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    98.1 MHz FM band
                  </button>
                  <button
                    type="button"
                    data-testid="compare-band-cellular"
                    onClick={() => setAntennaCompareBand('cellular')}
                    className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                      antennaCompareBand === 'cellular'
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    945 MHz Cellular band
                  </button>
                </div>
              </div>

              <SpectrumPlot
                title={
                  antennaCompareBand === 'fm'
                    ? 'Recorded overlay @ 98.1 MHz: Tuned Dipole vs Cellular Blade'
                    : 'Recorded overlay @ 945 MHz: Cellular Blade vs FM Dipole'
                }
                freqHz={antennaOverlay.dipRes.rfOffsetHz}
                traces={[
                  {
                    label: `Tuned FM Dipole (${antennaOverlay.dipRes.estimatedSnrDb.toFixed(1)} dB SNR)`,
                    role: 'carrier',
                    magValues: antennaOverlay.dipRes.rfMagDbFS,
                  },
                  {
                    label: `Cellular Blade (${antennaOverlay.bladeRes.estimatedSnrDb.toFixed(1)} dB SNR)`,
                    role: 'modulated',
                    magValues: antennaOverlay.bladeRes.rfMagDbFS,
                  },
                  {
                    label: 'No-antenna noise floor',
                    role: 'noise',
                    magValues: antennaOverlay.floorRes.rfMagDbFS,
                    dashed: true,
                  },
                ]}
                yUnit="dBFS"
                minFreqHz={-antennaOverlay.targetBandRate / 2}
                maxFreqHz={antennaOverlay.targetBandRate / 2}
                height={225}
                testId="sdr-antenna-overlay"
              />

              {/* 3 Short Interactive Antenna Notes */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* 1. Dipole Length Calculator */}
                <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Antenna className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>Dipole length calculator</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    Free-space quarter wave per side ≈ 75 / f<sub>MHz</sub> m (~5% shorter in practice due to wire thickness &amp; end effect).
                  </p>
                  <label className="block text-[11px]">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-muted)]">Design freq</span>
                      <span className="font-mono text-[var(--text-primary)]">{dipoleFreqMHz.toFixed(1)} MHz</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={1000}
                      step={0.5}
                      value={dipoleFreqMHz}
                      onChange={(e) => setDipoleFreqMHz(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                  <div className="text-[11px] font-mono tabular-nums space-y-0.5 pt-1 border-t border-[var(--border-hairline)]">
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">Free space/side:</span>
                      <span className="text-[var(--text-primary)]">{dipoleMetrics.freeSpaceSideMeters.toFixed(3)} m</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">Practical/side:</span>
                      <span className="text-[var(--accent-primary)] font-semibold">{dipoleMetrics.practicalSideMeters.toFixed(3)} m</span>
                    </div>
                  </div>
                </div>

                {/* 2. Cellular Blade Antenna Note */}
                <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Radio className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>Cellular blade antenna</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    Wideband planar/sleeve monopole matched across ~700–2700 MHz LTE &amp; GSM bands. Electrically tiny (~λ/25) at 98 MHz FM broadcast, causing heavy reactance and ~15–18 dB weaker FM reception.
                  </p>
                  <div className="text-[11px] font-mono tabular-nums pt-1 border-t border-[var(--border-hairline)] text-[var(--text-muted)]">
                    Best: 700–2600 MHz · Poor: &lt;150 MHz
                  </div>
                </div>

                {/* 3. VSWR Mismatch Loss Calculator */}
                <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                    <span>VSWR mismatch loss</span>
                  </div>
                  <label className="block text-[11px]">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-muted)]">Antenna VSWR</span>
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
                  <div className="text-[11px] font-mono tabular-nums space-y-0.5 pt-1 border-t border-[var(--border-hairline)]">
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">|Γ| = (S−1)/(S+1):</span>
                      <span className="text-[var(--text-primary)]">{vswrMetrics.reflectionCoeff.toFixed(3)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">Mismatch loss:</span>
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        {vswrMetrics.mismatchLossDb.toFixed(2)} dB
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--text-muted)]">Delivered power:</span>
                      <span className="text-[var(--text-primary)]">{vswrMetrics.transmittedPowerPct.toFixed(1)}%</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT CONTROL DECK (4 columns) */}
          <div className="lg:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5 lg:sticky lg:top-4">
            {/* 1. Source Selection */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                1. Signal source
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['live', 'Live RTL-SDR'],
                    ['recorded', 'Recorded'],
                    ['simulated', 'Simulated'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`source-mode-${mode}`}
                    onClick={() => {
                      if (mode === 'live' && !usbConnected) {
                        setSourceMode('live');
                      } else {
                        setSourceMode(mode);
                      }
                    }}
                    className={`py-1.5 px-1.5 rounded text-[11px] font-medium border transition-colors ${
                      sourceMode === mode
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {sourceMode === 'live' && (
                <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      <Usb className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                      <span>WebUSB RTL2832U + R820T2</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {usbConnected ? 'STREAMING' : 'STANDBY'}
                    </span>
                  </div>

                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      data-testid="usb-connect-btn"
                      onClick={() => void handleConnectUsb()}
                      className={`flex-1 py-1.5 px-3 rounded text-xs font-medium border transition-colors ${
                        usbConnected
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      }`}
                    >
                      {usbConnected ? 'Disconnect RTL-SDR' : 'Connect RTL-SDR dongle'}
                    </button>
                    {usbConnected && (
                      <button
                        type="button"
                        data-testid="usb-record-cu8-btn"
                        onClick={toggleSaveLiveCu8}
                        title="Record ~262 KB .cu8 capture directly from connected dongle"
                        className={`px-2.5 py-1.5 rounded text-xs font-medium border inline-flex items-center gap-1 transition-colors ${
                          recordingSnap
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                        }`}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{recordingSnap ? `${liveRecCount}/32` : '.cu8'}</span>
                      </button>
                    )}
                  </div>

                  <div className="text-[11px] text-[var(--text-secondary)]">{usbStatus}</div>

                  {/* Live hardware demodulator selector & crystal PPM / Auto-AGC */}
                  <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--text-secondary)]">Demodulator</span>
                      <div className="flex gap-1">
                        {(['FM', 'AM'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            disabled={isCellularBandHz(centerFreqMHz * 1e6)}
                            onClick={() => setSimScheme(m)}
                            className={`px-2.5 py-0.5 text-[11px] font-medium rounded border ${
                              simScheme === m
                                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="flex items-center justify-between text-[11px] cursor-pointer">
                      <span className="text-[var(--text-secondary)]">Hardware tuner AGC</span>
                      <input
                        type="checkbox"
                        checked={autoAgc}
                        onChange={(e) => setAutoAgc(e.target.checked)}
                        className="accent-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="block text-[11px]">
                      <div className="flex justify-between mb-0.5">
                        <span className="text-[var(--text-secondary)]">Crystal trim (PPM)</span>
                        <span className="font-mono tabular-nums text-[var(--text-primary)]">
                          {ppmOffset >= 0 ? `+${ppmOffset}` : ppmOffset} ppm
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-80}
                        max={80}
                        step={1}
                        value={ppmOffset}
                        onChange={(e) => setPpmOffset(Number(e.target.value))}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  </div>

                  {!webUsbCap.supported && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-300">
                      {webUsbCap.reason}
                    </div>
                  )}

                  {usbError && (
                    <div className="text-[11px] text-rose-600 dark:text-rose-400 leading-relaxed">
                      {usbError}
                    </div>
                  )}

                  {!usbConnected && (
                    <div className="pt-2 border-t border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)] space-y-1">
                      <div className="font-semibold text-[var(--text-secondary)]">
                        Hardware setup (Windows / Linux / Chrome / Edge):
                      </div>
                      <p>
                        1. Open over <strong>HTTPS</strong> in desktop <strong>Chrome or Edge</strong>.
                      </p>
                      <p>
                        2. <strong>Windows:</strong> run <strong>Zadig</strong> → Options → List All Devices → replace <em>Bulk-In, Interface (Interface 0)</em> with <strong>WinUSB</strong>.
                      </p>
                      <p>
                        3. <strong>Linux:</strong> unload kernel TV driver (<code className="font-mono">sudo rmmod dvb_usb_rtl28xxu</code>) so WebUSB can claim Interface 0.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {sourceMode === 'recorded' && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-1.5">
                    {BUNDLED_CAPTURES.map((cap) => (
                      <button
                        key={cap.id}
                        type="button"
                        data-testid={`capture-btn-${cap.id}`}
                        onClick={() => selectRecordedCapture(cap.id)}
                        className={`px-2 py-1.5 text-[11px] rounded border text-left transition-colors ${
                          !customCapture && captureId === cap.id
                            ? 'border-[var(--accent-primary)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-semibold'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                        }`}
                      >
                        {cap.shortLabel}
                      </button>
                    ))}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".cu8,.u8,.cs8,.s8,.cs16,.sc16,.iq,.cf32,.fc32,.raw,.wav,.bin"
                    onChange={(e) => void handleImportIqFile(e)}
                    className="hidden"
                  />
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      data-testid="import-iq-file-btn"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 py-1.5 px-2.5 text-[11px] font-medium rounded border border-dashed border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] inline-flex items-center justify-center gap-1.5"
                    >
                      <Upload className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                      <span>Import real .cu8 / .iq / .wav file</span>
                    </button>
                    {customCapture && (
                      <button
                        type="button"
                        onClick={() => selectRecordedCapture(captureId)}
                        className="px-2.5 py-1.5 text-[11px] rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                      >
                        Bundled
                      </button>
                    )}
                  </div>
                  {fileError && (
                    <div className="text-[11px] text-rose-600 dark:text-rose-400">{fileError}</div>
                  )}

                  {customCapture ? (
                    <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5 text-[11px] text-[var(--text-secondary)] space-y-2">
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">{customCapture.filename}</div>
                        <div className="font-mono text-[10px] text-[var(--text-muted)]">
                          {customCapture.formatLabel} · {customCapture.totalComplexSamples.toLocaleString()} samples
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Demodulator:</span>
                        <div className="flex gap-1">
                          {(['FM', 'AM'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              disabled={isCellularBandHz(centerFreqMHz * 1e6)}
                              onClick={() => setSimScheme(m)}
                              className={`px-2 py-0.5 text-[10px] font-medium rounded border ${
                                simScheme === m
                                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                  : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5 text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      <div className="font-semibold text-[var(--text-primary)] mb-0.5">{activeCapture.title}</div>
                      {activeCapture.description}
                      <div className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                        {captureCache[captureId]
                          ? `Streaming uint8 .cu8 (${Math.floor(captureCache[captureId]!.length / 2).toLocaleString()} IQ pairs · 32 frames)`
                          : 'Loading .cu8 capture...'}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {sourceMode === 'simulated' && (
                <div className="space-y-2.5 pt-1 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
                  <div className="flex gap-1.5">
                    {(['FM', 'AM'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={isCellularBandHz(centerFreqMHz * 1e6)}
                        onClick={() => setSimScheme(m)}
                        className={`flex-1 py-1 text-xs font-medium rounded border ${
                          simScheme === m
                            ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">
                        {simScheme === 'FM' ? 'FM deviation scale' : 'AM mod depth μ'}
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        {simScheme === 'FM' ? `${(simModParam * 35).toFixed(0)} kHz` : simModParam.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={simScheme === 'FM' ? 2.4 : 1.1}
                      step={0.05}
                      value={simModParam}
                      onChange={(e) => setSimModParam(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                  <label className="block text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="text-[var(--text-secondary)]">Simulated noise floor</span>
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        {simNoiseLevel.toFixed(3)} V
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.005}
                      max={0.25}
                      step={0.005}
                      value={simNoiseLevel}
                      onChange={(e) => setSimNoiseLevel(Number(e.target.value))}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* 2. Quick Band Presets */}
            <div className="space-y-2 pt-3 border-t border-[var(--border-hairline)]">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                2. Band presets
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="preset-fm-btn"
                  onClick={() => applyPreset('fm')}
                  className="px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                >
                  FM broadcast
                </button>
                <button
                  type="button"
                  data-testid="preset-airband-btn"
                  onClick={() => applyPreset('airband')}
                  className="px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                >
                  Airband AM
                </button>
                <button
                  type="button"
                  data-testid="preset-cellular-btn"
                  onClick={() => applyPreset('cellular')}
                  className="px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                >
                  Cellular spectrum
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('noise')}
                  className="px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                >
                  Noise floor
                </button>
              </div>
            </div>

            {/* 3. Tuner, Sample Rate & Gain */}
            <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
              <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                3. Tuner &amp; sampler controls
              </div>

              <label className="block text-xs">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-secondary)]">Center frequency</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {rfCenterMHz.toFixed(2)} MHz
                  </span>
                </div>
                <input
                  type="range"
                  min={88}
                  max={960}
                  step={0.1}
                  disabled={sourceMode === 'recorded' && customCapture === null}
                  value={centerFreqMHz}
                  onChange={(e) => setCenterFreqMHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)] disabled:opacity-50"
                />
                {sourceMode === 'recorded' && customCapture === null && (
                  <span className="text-[10px] text-[var(--text-muted)]">
                    Locked to selected capture center; slide tuning marker below or import your own .cu8 / switch to Simulated/Live.
                  </span>
                )}
              </label>

              <label className="block text-xs">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-secondary)]">Tuning marker offset</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {tuningOffsetKHz >= 0 ? `+${tuningOffsetKHz}` : tuningOffsetKHz} kHz
                  </span>
                </div>
                <input
                  type="range"
                  min={-Math.round(sampleRateHz / 2500)}
                  max={Math.round(sampleRateHz / 2500)}
                  step={10}
                  value={tuningOffsetKHz}
                  onChange={(e) => setTuningOffsetKHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block text-xs">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--text-secondary)]">RF gain</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {gainDb.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={49.6}
                  step={0.8}
                  value={gainDb}
                  onChange={(e) => setGainDb(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Sample rate (ADC)</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {(sampleRateHz / 1e6).toFixed(3)} MSPS
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {SAMPLE_RATE_OPTIONS.map((opt) => (
                    <button
                      key={opt.hz}
                      type="button"
                      onClick={() => setSampleRateHz(opt.hz)}
                      className={`py-1 px-1 text-[10px] font-mono rounded border transition-colors ${
                        sampleRateHz === opt.hz
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                      }`}
                    >
                      {opt.label.replace(' MSPS', 'M')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      }
      chainSection={
        <SignalChainSection
          title="Stage-by-stage RTL-SDR receiver chain (Time & Frequency at every node)"
          stages={sdrResult.stages}
          maxSpecFreqHz={Math.min(sdrResult.sampleRateHz / 2, 120_000)}
          defaultSelectedId="sdr-iq"
          defaultShowAllStages={false}
        />
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
