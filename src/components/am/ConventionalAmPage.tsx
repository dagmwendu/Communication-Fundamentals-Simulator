import { useEffect, useMemo, useState } from 'react';
import type { ConventionalAmModulatorMethod } from '../../engine/amplitudeModulation';
import {
  evaluateCoherentPhaseSweep,
  evaluateConventionalAmLab,
  evaluateModulationIndexSweep,
  type ConventionalAmWaveform,
  type PulsePolarity,
} from '../../engine/conventionalAmLab';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  PhasorPlot,
  SankeyFlowPlot,
  TheoryCurvePlot,
  TrapezoidLissajousPlot,
} from '../plots';
import { AmCarrierErrorsSection } from './conventional/AmCarrierErrorsSection';
import { AmDemodulationSection } from './conventional/AmDemodulationSection';
import { AmDetectorComparisonSection } from './conventional/AmDetectorComparisonSection';
import { AmGenerationSection } from './conventional/AmGenerationSection';
import { AmModulationExplorerSection } from './conventional/AmModulationExplorerSection';
import { AmPowerEfficiencySection } from './conventional/AmPowerEfficiencySection';
import { ConventionalAmSourceCard } from './conventional/ConventionalAmSourceCard';
import { useChainAudio } from './useChainAudio';

const AM_USES_ROWS = [
  { service: 'MW Broadcast', band: '531–1602 kHz (530–1700 R2)', notes: '9 kHz or 10 kHz spacing; simple diode receivers' },
  { service: 'SW Broadcast', band: '≈ 2.3–26 MHz', notes: 'Ionospheric sky-wave, long distance' },
  {
    service: 'Aviation VHF Voice',
    band: '118–137 MHz',
    notes: 'No strong capture effect (weaker signal is not silenced—audible heterodyne warns of simultaneous keying, though overlapping speech still interferes)',
  },
  { service: "Citizens' Band", band: '≈ 27 MHz', notes: 'AM and SSB' },
];

export function ConventionalAmPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [modulatorMethod, setModulatorMethod] =
    useState<ConventionalAmModulatorMethod>('direct');
  const [sourceKind, setSourceKind] = useState<ConventionalAmWaveform>('sinusoid');
  const [pulseDutyCycle, setPulseDutyCycle] = useState(0.35);
  const [pulsePolarity, setPulsePolarity] = useState<PulsePolarity>('bipolar');
  const [messageFreqHz, setMessageFreqHz] = useState(140);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.8);
  const [carrierHz, setCarrierHz] = useState(3500);
  const [modulationIndex, setModulationIndex] = useState(1.0);
  const [coherentPhaseErrorDeg, setCoherentPhaseErrorDeg] = useState(0);
  const [a1Coeff, setA1Coeff] = useState(1.0);
  const [a2Coeff, setA2Coeff] = useState(0.5);
  const [cubicMode, setCubicMode] = useState(false);
  const [a3Coeff, setA3Coeff] = useState(0.08);
  const [diodeThresholdV, setDiodeThresholdV] = useState(0.0);
  const [bpfWidthScale, setBpfWidthScale] = useState(1.5);
  const [loadResistanceOhm, setLoadResistanceOhm] = useState(1.0);
  const [audioBandwidthHz, setAudioBandwidthHz] = useState(900);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.03);
  const [rcTimeMs, setRcTimeMs] = useState(0.85);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const activeA3 = modulatorMethod === 'square-law' && cubicMode ? a3Coeff : 0;

  const handleReset = () => {
    setModulatorMethod('direct');
    setSourceKind('sinusoid');
    setPulseDutyCycle(0.35);
    setPulsePolarity('bipolar');
    setMessageFreqHz(140);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.8);
    setCarrierHz(3500);
    setModulationIndex(1.0);
    setCoherentPhaseErrorDeg(0);
    setA1Coeff(1.0);
    setA2Coeff(0.5);
    setCubicMode(false);
    setA3Coeff(0.08);
    setDiodeThresholdV(0.0);
    setBpfWidthScale(1.5);
    setLoadResistanceOhm(1.0);
    setAudioBandwidthHz(900);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.03);
    setRcTimeMs(0.85);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  const handleModulationIndexChange = (rawMu: number) => {
    const targetMu = Math.max(0, Math.min(2, Number(rawMu.toFixed(2))));
    setModulationIndex(targetMu);
    if (modulatorMethod === 'direct') {
      return;
    }
    if (modulatorMethod === 'square-law') {
      setCubicMode(false);
      setA1Coeff(1.0);
      setMessageAmpV(1.0);
      // ka = 2*a2/a1, Am = 1.0 => a2 = targetMu / 2 in [0, 1.0]
      setA2Coeff(Number((targetMu / 2).toFixed(3)));
      return;
    }
    // Switching: for Vgamma = 0, mu = (4 / (pi * Ac)) * Am
    setDiodeThresholdV(0.0);
    const neededAm = (targetMu * Math.PI * carrierAmpV) / 4;
    if (targetMu > 0 && neededAm <= 1.5 && neededAm >= 0.2) {
      setMessageAmpV(Number(neededAm.toFixed(2)));
    } else {
      setModulatorMethod('direct');
    }
  };

  const labData = useMemo(() => {
    return evaluateConventionalAmLab({
      waveform: sourceKind,
      pulseDutyCycle,
      pulsePolarity,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      modulationIndex,
      attenuationDb,
      noiseRmsV,
      rcTimeMs,
      coherentPhaseErrorDeg,
      modulatorMethod,
      a1Coeff,
      a2Coeff,
      a3Coeff: activeA3,
      diodeThresholdV,
      bpfWidthScale,
      loadResistanceOhm,
      customAudioSamples: customAudio?.samples ?? null,
      customAudioSampleRateHz: customAudio?.sampleRate,
      audioBandwidthHz,
    });
  }, [
    sourceKind,
    pulseDutyCycle,
    pulsePolarity,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    modulationIndex,
    attenuationDb,
    noiseRmsV,
    rcTimeMs,
    coherentPhaseErrorDeg,
    modulatorMethod,
    a1Coeff,
    a2Coeff,
    activeA3,
    diodeThresholdV,
    bpfWidthScale,
    loadResistanceOhm,
    customAudio,
    audioBandwidthHz,
  ]);

  const simData = labData.chain;
  const activeMu = simData.effectiveMu;
  const clippingSeverity =
    (activeMu > 1 ? activeMu - 1 : 0) + (simData.rcStatus !== 'optimal' ? 0.35 : 0);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind: sourceKind === 'square' ? 'pulse' : sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    clippingSeverity,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const modSweep = useMemo(
    () =>
      evaluateModulationIndexSweep({
        waveform: sourceKind,
        pulseDutyCycle,
        pulsePolarity,
        messageFreqHz,
        messageAmpV,
        carrierAmpV: simData.effectiveCarrierAmp,
        carrierHz,
        rcTimeMs,
        loadResistanceOhm,
        coherentPhaseErrorDeg,
      }),
    [
      sourceKind,
      pulseDutyCycle,
      pulsePolarity,
      messageFreqHz,
      messageAmpV,
      simData.effectiveCarrierAmp,
      carrierHz,
      rcTimeMs,
      loadResistanceOhm,
      coherentPhaseErrorDeg,
    ],
  );

  const phaseSweep = useMemo(
    () =>
      evaluateCoherentPhaseSweep({
        waveform: sourceKind,
        pulseDutyCycle,
        pulsePolarity,
        messageFreqHz,
        messageAmpV,
        carrierAmpV: simData.effectiveCarrierAmp,
        carrierHz,
        modulationIndex: activeMu,
        rcTimeMs,
      }),
    [
      sourceKind,
      pulseDutyCycle,
      pulsePolarity,
      messageFreqHz,
      messageAmpV,
      simData.effectiveCarrierAmp,
      carrierHz,
      activeMu,
      rcTimeMs,
    ],
  );

  const acEff = simData.effectiveCarrierAmp;
  const sbPeakV = (activeMu * acEff) / 2;

  const readouts: ReadoutItem[] = [
    {
      id: 'bw',
      label: 'AM Transmission BW (BT = 2W)',
      measured: simData.transmissionBwHz.toFixed(0),
      formula: simData.transmissionBwHz.toFixed(0),
      unit: 'Hz',
      definition: `Occupied [fc − W, fc + W]; BPF -3 dB width = ${simData.bpfBandwidthHz.toFixed(0)} Hz (${bpfWidthScale.toFixed(1)}× guard)`,
      matchesFormula: true,
    },
    {
      id: 'power',
      label: `Total AM Power Pt (R = ${simData.loadResistanceOhm} Ω)`,
      measured: simData.totalTxPowerW.toFixed(4),
      formula: simData.formulaTxPowerW.toFixed(4),
      unit: 'W',
      definition: `Pc=${simData.carrierPowerW.toFixed(3)} W, PUSB=${simData.usbPowerW.toFixed(4)} W, PLSB=${simData.lsbPowerW.toFixed(4)} W`,
      matchesFormula: Math.abs(simData.totalTxPowerW - simData.formulaTxPowerW) <= Math.max(0.05, simData.formulaTxPowerW * 0.1),
    },
    {
      id: 'pre-snr',
      label: 'Pre-Detection Input SNR (BT = 2W)',
      measured: noiseRmsV > 1e-6 ? simData.channelSnrDb.toFixed(1) : '∞',
      formula: noiseRmsV > 1e-6 ? simData.formulaChannelSnrDb.toFixed(1) : '∞',
      unit: 'dB',
      definition: `Si / Ni inside Rx BPF (2W = ${simData.transmissionBwHz.toFixed(0)} Hz); CNR = ${noiseRmsV > 1e-6 ? `${simData.preCnrDb.toFixed(1)} dB` : '∞'}`,
      matchesFormula: noiseRmsV > 1e-6 ? Math.abs(simData.channelSnrDb - simData.formulaChannelSnrDb) <= 2.0 : null,
    },
    {
      id: 'post-snr',
      label: 'Post-Detection Output SNR (W)',
      measured:
        noiseRmsV > 1e-6
          ? simData.outputSnrDb.toFixed(1)
          : `${simData.outputSinadDb.toFixed(1)} SINAD`,
      formula: noiseRmsV > 1e-6 ? simData.formulaOutputSnrDb.toFixed(1) : '∞ (linear)',
      unit: 'dB',
      definition:
        activeMu > 1
          ? `Over-modulated SINAD = ${simData.outputSinadDb.toFixed(1)} dB (envelope folding distortion!)`
          : `Baseband noise SNR in W = ${simData.messageBwHz.toFixed(0)} Hz vs 2·FoM·SNR_i`,
      matchesFormula:
        noiseRmsV > 1e-6 && activeMu <= 1 && simData.rcStatus === 'optimal'
          ? Math.abs(simData.outputSnrDb - simData.formulaOutputSnrDb) <= 2.5
          : null,
      toleranceNote:
        activeMu > 1
          ? 'Over-mod distortion'
          : simData.preCnrDb < 11 && noiseRmsV > 1e-6
          ? 'Below AM threshold'
          : undefined,
    },
    {
      id: 'mu',
      label: 'Modulation Index μ',
      measured: simData.measuredMu.toFixed(3),
      formula: activeMu.toFixed(3),
      unit: '',
      definition:
        activeMu > 1
          ? `Signed μ = ${simData.measuredMu.toFixed(2)} (rectified trapezoid saturates at ${simData.trapezoidEnvelopeMu.toFixed(2)})`
          : modulatorMethod === 'square-law'
          ? simData.isCubicActive
            ? 'Cubic compression/expansion modifies effective carrier & ka'
            : `ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹ → μ = ka·Am`
          : modulatorMethod === 'switching'
          ? `Duty D=${(simData.switchingDutyCycle * 100).toFixed(0)}% → ka = ${simData.effectiveKa.toFixed(2)} V⁻¹`
          : 'Trapezoid (Hmax − Hmin) / (Hmax + Hmin)',
      matchesFormula:
        activeMu <= 1.0 &&
        !simData.hasSpectralOverlap &&
        Math.abs(simData.measuredMu - activeMu) <= 0.1,
      toleranceNote:
        activeMu > 1
          ? 'Over-modulated (μ > 1)'
          : simData.hasSpectralOverlap
          ? `Overlap fc ≤ ${simData.isCubicActive ? '5W' : '3W'}`
          : undefined,
    },
  ];

  const observations = [
    modulatorMethod === 'square-law'
      ? simData.isCubicActive
        ? `Nonideal Cubic Square-Law (a3 = ${activeA3.toFixed(2)}): carrier shifts to ${acEff.toFixed(2)} V, creating in-band fc±2fm IMD (${simData.cubicImd2fmAmpV.toFixed(3)} V) and 3fc harmonic (${simData.cubicThirdHarmonicAmpV.toFixed(3)} V). Ideal ka = 2a2/a1 no longer holds strictly.`
        : `Ideal Square-Law (a3 = 0, ka = 2a2/a1 = ${simData.effectiveKa.toFixed(2)} V⁻¹, μ = ${activeMu.toFixed(2)}): ${
            simData.hasSpectralOverlap
              ? `fc = ${carrierHz} Hz ≤ 3W (${(3 * simData.messageBwHz).toFixed(0)} Hz), so unwanted baseband a2·m²(t) overlaps the lower sideband!`
              : `fc = ${carrierHz} Hz > 3W keeps baseband m² (0..2W) cleanly separated from [fc − W, fc + W].`
          }`
      : modulatorMethod === 'switching'
      ? `Switching Modulator (Vγ = ${diodeThresholdV.toFixed(2)} V, D = ${(simData.switchingDutyCycle * 100).toFixed(1)}%): effective carrier = ${acEff.toFixed(2)} V (${(carrierAmpV * 0.5).toFixed(2)} V at Vγ=0), ka = ${simData.effectiveKa.toFixed(2)} V⁻¹, Fourier a1 = ${simData.switchingFourierCoeffs.a1.toFixed(3)}.`
      : activeMu > 1
      ? `Over-modulation (μ = ${activeMu.toFixed(2)} > 1) causes envelope phase inversion (180°) and folds negative excursions upward in diode detection.`
      : `Modulation index μ = ${activeMu.toFixed(2)} keeps 1 + ka·m(t) ≥ 0 with η = ${simData.efficiencyPct.toFixed(1)}% sideband efficiency.`,
    simData.rcStatus === 'diagonal-clipping'
      ? `RC = ${rcTimeMs.toFixed(2)} ms > sinusoidal upper bound ${simData.rcMaxMs.toFixed(2)} ms: capacitor lags falling slopes (diagonal clipping).`
      : simData.rcStatus === 'too-fast'
      ? `RC = ${rcTimeMs.toFixed(2)} ms < ripple floor ${simData.rcMinMs.toFixed(2)} ms (1/fc = ${simData.rcPeriodMinMs.toFixed(2)} ms): carrier ripple leaks through and detector gain drops to ${simData.detectorGainRatio.toFixed(2)}×.`
      : `RC = ${rcTimeMs.toFixed(2)} ms sits inside [2.2/fc, √(1−μ²)/(μ·2πfm)] = [${simData.rcMinMs.toFixed(2)}, ${simData.rcMaxMs.toFixed(2)}] ms (1/fc = ${simData.rcPeriodMinMs.toFixed(2)} ms).`,
    `At R = ${simData.loadResistanceOhm} Ω: Carrier Pc = ${simData.carrierPowerW.toFixed(3)} W, USB = ${simData.usbPowerW.toFixed(4)} W, LSB = ${simData.lsbPowerW.toFixed(4)} W, Total Pt = ${simData.totalTxPowerW.toFixed(3)} W (tone η max = 33.33% at μ = 1).`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 space-y-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:pr-1">
        <ConventionalAmSourceCard
          waveform={sourceKind}
          onWaveformChange={setSourceKind}
          pulseDutyCycle={pulseDutyCycle}
          onPulseDutyCycleChange={setPulseDutyCycle}
          pulsePolarity={pulsePolarity}
          onPulsePolarityChange={setPulsePolarity}
          messageFreqHz={messageFreqHz}
          onMessageFreqChange={setMessageFreqHz}
          messageAmpV={messageAmpV}
          onMessageAmpChange={setMessageAmpV}
          playingTarget={playingTarget}
          onTogglePlay={togglePlay}
          onAudioFileLoaded={(samples, sampleRate, name) =>
            setCustomAudio({ samples, sampleRate, name })
          }
          audioFileName={customAudio?.name ?? null}
          audioSampleRateHz={customAudio?.sampleRate ?? null}
          audioBandwidthHz={audioBandwidthHz}
          onAudioBandwidthChange={setAudioBandwidthHz}
          effectiveBandwidthHz={simData.messageBwHz}
          moments={labData.momentsFormula}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            Tunable Modulator &amp; Detector Controls
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              AM Generator Architecture
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'square-law', label: 'Square-Law' },
                  { id: 'switching', label: 'Switching' },
                  { id: 'direct', label: 'Direct AM' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModulatorMethod(opt.id)}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    modulatorMethod === opt.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {modulatorMethod === 'square-law' && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--text-primary)]">
                  {cubicMode ? 'Nonideal Cubic (a3 ≠ 0)' : 'Ideal Square-Law (a3 = 0)'}
                </span>
                <div className="flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setCubicMode(false)}
                    className={`px-1.5 py-0.5 text-[10px] font-medium rounded ${
                      !cubicMode
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Ideal
                  </button>
                  <button
                    type="button"
                    onClick={() => setCubicMode(true)}
                    className={`px-1.5 py-0.5 text-[10px] font-medium rounded ${
                      cubicMode
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Cubic a3
                  </button>
                </div>
              </div>
              <div className="text-[11px] font-mono text-[var(--accent-primary)] flex justify-between">
                <span>ka = {simData.effectiveKa.toFixed(2)} V⁻¹</span>
                <span>μ = {activeMu.toFixed(2)}</span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Linear term a1</span>
                  <span className="font-mono tabular-nums">{a1Coeff.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={a1Coeff}
                  onChange={(e) => setA1Coeff(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Quadratic term a2</span>
                  <span className="font-mono tabular-nums">{a2Coeff.toFixed(2)} V⁻¹</span>
                </div>
                <input
                  type="range"
                  min={0.0}
                  max={1.05}
                  step={0.01}
                  value={a2Coeff}
                  onChange={(e) => {
                    const nextA2 = Number(e.target.value);
                    setA2Coeff(nextA2);
                    if (!cubicMode && a1Coeff > 0) {
                      setModulationIndex(
                        Math.max(0, Math.min(2, Number((((2 * nextA2) / a1Coeff) * messageAmpV).toFixed(2)))),
                      );
                    }
                  }}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              {cubicMode && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Cubic distortion a3</span>
                    <span className="font-mono tabular-nums">{a3Coeff.toFixed(2)} V⁻²</span>
                  </div>
                  <input
                    type="range"
                    min={-0.15}
                    max={0.15}
                    step={0.01}
                    value={a3Coeff}
                    onChange={(e) => setA3Coeff(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}
              <div className="grid grid-cols-3 gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setCubicMode(false);
                    setSourceKind('sinusoid');
                    setMessageFreqHz(140);
                    setCarrierHz(3500);
                    setA1Coeff(1.0);
                    setA2Coeff(0.32);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Clean (fc&gt;3W)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCubicMode(false);
                    setSourceKind('triangle');
                    setMessageFreqHz(340);
                    setCarrierHz(1250);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Overlap (fc≤3W)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCubicMode(false);
                    setSourceKind('sinusoid');
                    setCarrierHz(3500);
                    setA1Coeff(1.0);
                    setA2Coeff(0.6);
                    setMessageAmpV(1.0);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Over-mod (μ&gt;1)
                </button>
              </div>
            </div>
          )}

          {modulatorMethod === 'switching' && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-[var(--text-primary)] flex justify-between">
                <span>Gen II: Diode Switch p(t)</span>
                <span className="font-mono text-[var(--accent-primary)]">
                  ka = {simData.effectiveKa.toFixed(2)} V⁻¹
                </span>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Diode threshold Vγ</span>
                  <span className="font-mono tabular-nums">{diodeThresholdV.toFixed(2)} V</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.05}
                  value={diodeThresholdV}
                  onChange={(e) => setDiodeThresholdV(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <div className="text-[10px] font-mono grid grid-cols-2 gap-1 text-[var(--text-muted)]">
                <span>Duty D = {(simData.switchingDutyCycle * 100).toFixed(1)}%</span>
                <span>Ac_eff = {acEff.toFixed(2)} V</span>
                <span>a0={simData.switchingFourierCoeffs.a0.toFixed(2)}, a1={simData.switchingFourierCoeffs.a1.toFixed(2)}</span>
                <span>a3={simData.switchingFourierCoeffs.a3.toFixed(2)}, μ={activeMu.toFixed(2)}</span>
              </div>
            </div>
          )}

          {modulatorMethod === 'direct' && (
            <div className="space-y-1.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">Modulation index μ</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={2}
                    step={0.01}
                    value={Number(modulationIndex.toFixed(2))}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) handleModulationIndexChange(v);
                    }}
                    className="w-16 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono tabular-nums text-[11px]"
                  />
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.01}
                value={modulationIndex}
                onChange={(e) => handleModulationIndexChange(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
              <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
                <span>0.00</span>
                <span className="text-[var(--text-primary)] font-semibold">{labData.regime.label}</span>
                <span>2.00</span>
              </div>
            </div>
          )}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
              <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={1000}
              max={6500}
              step={250}
              value={carrierHz}
              onChange={(e) => setCarrierHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier amplitude Ac</span>
              <span className="font-mono tabular-nums font-medium">{carrierAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={2.6}
              step={0.1}
              value={carrierAmpV}
              onChange={(e) => setCarrierAmpV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          {modulatorMethod !== 'direct' && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Tx BPF -3 dB guard scale</span>
                <span className="font-mono tabular-nums font-medium">
                  {bpfWidthScale.toFixed(1)}× (2W) = {simData.bpfBandwidthHz.toFixed(0)} Hz
                </span>
              </div>
              <input
                type="range"
                min={1.0}
                max={2.4}
                step={0.1}
                value={bpfWidthScale}
                onChange={(e) => setBpfWidthScale(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Load resistance R</span>
              <span className="font-mono tabular-nums font-medium">{loadResistanceOhm} Ω</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[1, 10, 50, 75].map((rVal) => (
                <button
                  key={rVal}
                  type="button"
                  onClick={() => setLoadResistanceOhm(rVal)}
                  className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors ${
                    loadResistanceOhm === rVal
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {rVal} Ω
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Detector RC time constant</span>
              <span className="font-mono tabular-nums font-medium">{rcTimeMs.toFixed(2)} ms</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={5.0}
              step={0.05}
              value={rcTimeMs}
              onChange={(e) => setRcTimeMs(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[11px] font-mono text-[var(--text-muted)] flex justify-between">
              {activeMu > 1 ? (
                <>
                  <span>1/fc={simData.rcPeriodMinMs.toFixed(2)} ms | Envelope &lt; 0</span>
                  <span className="text-amber-600 dark:text-amber-400">Over-mod (μ &gt; 1)</span>
                </>
              ) : (
                <>
                  <span>
                    1/fc={simData.rcPeriodMinMs.toFixed(2)} | [{simData.rcMinMs.toFixed(2)},{' '}
                    {simData.rcMaxMs.toFixed(2)}] ms
                  </span>
                  <span
                    className={
                      simData.rcStatus === 'optimal'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {simData.rcStatus === 'optimal'
                      ? 'Optimal'
                      : simData.rcStatus === 'too-fast'
                      ? 'Ripple'
                      : 'Diag. clip'}
                  </span>
                </>
              )}
            </div>
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel attenuation α</span>
              <span className="font-mono tabular-nums font-medium">{attenuationDb.toFixed(1)} dB</span>
            </div>
            <input
              type="range"
              min={0}
              max={15}
              step={0.5}
              value={attenuationDb}
              onChange={(e) => setAttenuationDb(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel noise σn</span>
              <span className="font-mono tabular-nums font-medium">{noiseRmsV.toFixed(3)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.02}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-5">
        {/* Part 1: Continuous Modulation Index Explorer (mu in [0, 2]) */}
        <AmModulationExplorerSection
          labData={labData}
          modulationIndex={activeMu}
          onModulationIndexChange={handleModulationIndexChange}
          carrierHz={carrierHz}
          carrierAmpV={carrierAmpV}
          messageFreqHz={messageFreqHz}
          messageAmpV={messageAmpV}
        />

        <AmGenerationSection
          modulatorMethod={modulatorMethod}
          onModulatorMethodChange={setModulatorMethod}
          simData={simData}
          carrierHz={carrierHz}
          carrierAmpV={carrierAmpV}
          messageFreqHz={messageFreqHz}
          messageAmpV={messageAmpV}
          modulationIndex={modulationIndex}
          a1Coeff={a1Coeff}
          a2Coeff={a2Coeff}
          a3Coeff={activeA3}
          diodeThresholdV={diodeThresholdV}
          bpfWidthScale={bpfWidthScale}
          rcTimeMs={rcTimeMs}
          loadResistanceOhm={loadResistanceOhm}
          attenuationDb={attenuationDb}
          noiseRmsV={noiseRmsV}
        />

        <AmDemodulationSection
          simData={simData}
          carrierHz={carrierHz}
          carrierAmpV={carrierAmpV}
          messageFreqHz={messageFreqHz}
          messageAmpV={messageAmpV}
          modulationIndex={modulationIndex}
          a1Coeff={a1Coeff}
          a2Coeff={a2Coeff}
          a3Coeff={activeA3}
          diodeThresholdV={diodeThresholdV}
          rcTimeMs={rcTimeMs}
          loadResistanceOhm={loadResistanceOhm}
          attenuationDb={attenuationDb}
          noiseRmsV={noiseRmsV}
        />

        <AmDetectorComparisonSection
          labData={labData}
          phaseSweep={phaseSweep}
          coherentPhaseErrorDeg={coherentPhaseErrorDeg}
          onCoherentPhaseErrorChange={setCoherentPhaseErrorDeg}
          carrierHz={carrierHz}
          messageFreqHz={messageFreqHz}
          rcTimeMs={rcTimeMs}
          noiseRmsV={noiseRmsV}
        />

        <AmPowerEfficiencySection
          labData={labData}
          modSweep={modSweep}
          waveform={sourceKind}
          pulseDutyCycle={pulseDutyCycle}
          pulsePolarity={pulsePolarity}
          loadResistanceOhm={loadResistanceOhm}
          onLoadResistanceChange={setLoadResistanceOhm}
        />

        <AmCarrierErrorsSection
          sourceKind={sourceKind}
          pulseDutyCycle={pulseDutyCycle}
          pulsePolarity={pulsePolarity}
          messageFreqHz={messageFreqHz}
          messageAmpV={messageAmpV}
          carrierAmpV={carrierAmpV}
          carrierHz={carrierHz}
          modulationIndex={activeMu}
          rcTimeMs={rcTimeMs}
          customAudioSamples={customAudio?.samples ?? null}
          customAudioSampleRateHz={customAudio?.sampleRate}
          audioBandwidthHz={audioBandwidthHz}
        />

        {/* Supplementary Geometry, Power Budget & Practical Applications */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PhasorPlot
            title="AM Carrier & Sideband Phasor"
            vectors={[
              { label: 'Carrier Ac_eff', role: 'carrier', amplitudeV: acEff, frequencyHz: 0, phaseRad: 0 },
              {
                label: 'USB (+fm)',
                role: 'modulated',
                amplitudeV: sbPeakV,
                frequencyHz: messageFreqHz,
                phaseRad: 0,
              },
              {
                label: 'LSB (-fm)',
                role: 'message',
                amplitudeV: sbPeakV,
                frequencyHz: -messageFreqHz,
                phaseRad: 0,
              },
            ]}
            maxRadiusV={acEff * (1 + Math.min(1.5, activeMu)) * 1.15}
            height={220}
          />
          <TrapezoidLissajousPlot
            title="AM Trapezoid Pattern"
            xSignal={simData.trapezoidX}
            ySignal={simData.trapezoidY}
            mode="trapezoid"
            rangeV={Math.max(2, acEff * (1 + Math.min(1.5, activeMu)) * 1.1)}
            height={220}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SankeyFlowPlot
            title={`AM Power Flow (R = ${simData.loadResistanceOhm} Ω)`}
            nodes={[
              { id: 'tx', label: 'Total Pt', column: 0, powerW: simData.totalTxPowerW, role: 'modulated' },
              { id: 'car', label: 'Carrier Pc', column: 1, powerW: simData.carrierPowerW, role: 'carrier' },
              { id: 'usb', label: 'USB PUSB', column: 1, powerW: simData.usbPowerW, role: 'recovered' },
              { id: 'lsb', label: 'LSB PLSB', column: 1, powerW: simData.lsbPowerW, role: 'message' },
            ]}
            links={[
              { fromId: 'tx', toId: 'car', powerW: simData.carrierPowerW, role: 'carrier' },
              { fromId: 'tx', toId: 'usb', powerW: simData.usbPowerW, role: 'recovered' },
              { fromId: 'tx', toId: 'lsb', powerW: simData.lsbPowerW, role: 'message' },
            ]}
            showLegend={false}
            height={215}
          />
          <TheoryCurvePlot
            title="Efficiency η (μ ∈ [0, 2])"
            xLabel="Modulation index μ"
            yLabel="Efficiency η (%)"
            xUnit=""
            yUnit="%"
            series={[
              { label: 'Sinusoid η(μ)', role: 'theory', x: modSweep.muAxis, y: modSweep.etaSinusoidPct },
              { label: 'Square η(μ)', role: 'carrier', x: modSweep.muAxis, y: modSweep.etaSquarePct, dashed: true },
              { label: 'Triangle η(μ)', role: 'message', x: modSweep.muAxis, y: modSweep.etaTrianglePct, dashed: true },
            ]}
            xRange={[0, 2]}
            yRange={[0, 88]}
            kneeAnnotation={{
              x: Math.min(2, activeMu),
              y: simData.efficiencyPct,
              label: `η = ${simData.efficiencyPct.toFixed(1)}%`,
            }}
            height={215}
          />
        </div>

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Where Conventional AM Is Used (and Why)
            </h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                  <th className="py-1.5 pr-2 font-medium">Service</th>
                  <th className="py-1.5 pr-2 font-medium">Band</th>
                  <th className="py-1.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {AM_USES_ROWS.map((row) => (
                  <tr key={row.service}>
                    <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">{row.service}</td>
                    <td className="py-1.5 pr-2 font-mono text-[11px] text-[var(--text-secondary)]">{row.band}</td>
                    <td className="py-1.5 text-[11px] text-[var(--text-muted)]">{row.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2 text-xs">
            <h3 className="font-semibold text-[var(--text-primary)]">Trade-offs &amp; Aviation Note</h3>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              <strong className="text-[var(--text-primary)]">Advantages:</strong> Passive 3-part diode + RC envelope detection requires no local oscillator, keeping receivers rugged and low-cost. Unlike FM, AM has a much weaker capture effect—so a stronger station does not completely silence a weaker one; instead both produce an audible beat/heterodyne alerting pilots to simultaneous transmissions (though overlapping transmissions still interfere and degrade intelligibility).
            </p>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              <strong className="text-[var(--text-primary)]">Disadvantages:</strong> Low power efficiency (≥ 66.7% of power stays in the unmodulated carrier for a tone) and 2× redundant spectral bandwidth (BT = 2W).
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="Conventional AM"
      note="Explore Conventional AM across continuous modulation index μ ∈ [0, 2], Sinusoid/Square/Triangle/Pulse waveforms, Generation I Square-Law, Generation II Diode Switching, Envelope vs. Coherent detection (phase error φ), and FFT-verified power & efficiency."
      formulas={[
        { label: 'AM & Power', tex: 's(t)=A_c[1+\\mu m(t)]\\cos\\omega_c t,\\; P_c=\\frac{A_c^2}{2R},\\; \\eta=\\frac{P_{\\text{sb}}}{P_t}' },
        { label: 'Coherent φ', tex: 'v_{\\text{LPF}}(t)=\\frac{A_c}{2}[1+\\mu m(t)]\\cos\\varphi' },
        { label: 'Square-Law', tex: 'v_o=a_1 v_i+a_2 v_i^2,\\; k_a=\\frac{2a_2}{a_1},\\; f_c>3W' },
        { label: 'RC Design', tex: '\\frac{1}{f_c}\\ll RC\\le\\frac{\\sqrt{1-\\mu^2}}{\\mu\\,2\\pi f_m}' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
