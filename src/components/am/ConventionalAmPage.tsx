import { useEffect, useMemo, useState } from 'react';
import {
  evaluateConventionalAmChain,
  type AmSourceKind,
  type ConventionalAmModulatorMethod,
} from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { MathFormula } from '../MathBlock';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  PhasorPlot,
  SankeyFlowPlot,
  TheoryCurvePlot,
  TrapezoidLissajousPlot,
} from '../plots';
import { AmCarrierErrorsSection } from './conventional/AmCarrierErrorsSection';
import { AmDemodulationSection } from './conventional/AmDemodulationSection';
import { AmGenerationSection } from './conventional/AmGenerationSection';
import { SignalSourceCard } from './SignalSourceCard';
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

const MU_DEMO_PRESETS: Array<{
  mu: number;
  regime: string;
  summary: string;
}> = [
  { mu: 0.25, regime: 'Under-modulated', summary: 'Small sidebands (η = 3.0%); wide safety margin above zero-crossing.' },
  { mu: 0.64, regime: 'Under-modulated', summary: 'Typical broadcast index (η = 17.0%); clean positive envelope.' },
  { mu: 1.0, regime: 'Critical (μ = 1)', summary: 'Envelope touches zero cleanly; max distortionless tone efficiency 33.33%.' },
  { mu: 1.2, regime: 'Over-modulated', summary: 'Envelope crosses zero (phase flips 180°); passive diode detector fails!' },
];

export function ConventionalAmPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [modulatorMethod, setModulatorMethod] =
    useState<ConventionalAmModulatorMethod>('square-law');
  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [messageFreqHz, setMessageFreqHz] = useState(140);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.8);
  const [carrierHz, setCarrierHz] = useState(3500);
  const [modulationIndex, setModulationIndex] = useState(0.64);
  const [a1Coeff, setA1Coeff] = useState(1.0);
  const [a2Coeff, setA2Coeff] = useState(0.32);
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
    setModulatorMethod('square-law');
    setSourceKind('sinusoid');
    setMessageFreqHz(140);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.8);
    setCarrierHz(3500);
    setModulationIndex(0.64);
    setA1Coeff(1.0);
    setA2Coeff(0.32);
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

  const applyMuDemoPreset = (targetMu: number) => {
    if (modulatorMethod === 'direct') {
      setModulationIndex(targetMu);
      return;
    }
    if (modulatorMethod === 'square-law') {
      setCubicMode(false);
      setA1Coeff(1.0);
      setMessageAmpV(1.0);
      // ka = 2*a2/a1, Am = 1.0 => a2 = targetMu / 2 fits cleanly in [0.05, 0.65]
      setA2Coeff(Number((targetMu / 2).toFixed(3)));
      return;
    }
    // Switching: for Vgamma = 0, mu = (4 / (pi * Ac)) * Am => adjust Am cleanly
    setDiodeThresholdV(0.0);
    const neededAm = (targetMu * Math.PI * carrierAmpV) / 4;
    if (neededAm <= 1.5 && neededAm >= 0.2) {
      setMessageAmpV(Number(neededAm.toFixed(2)));
    } else {
      // Switch to Direct AM if Ac makes Am fall outside [0.2, 1.5]
      setModulatorMethod('direct');
      setModulationIndex(targetMu);
    }
  };

  const simData = useMemo(() => {
    return evaluateConventionalAmChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      modulationIndex,
      attenuationDb,
      noiseRmsV,
      rcTimeMs,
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
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    modulationIndex,
    attenuationDb,
    noiseRmsV,
    rcTimeMs,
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

  const activeMu = simData.effectiveMu;
  const clippingSeverity =
    (activeMu > 1 ? activeMu - 1 : 0) + (simData.rcStatus !== 'optimal' ? 0.35 : 0);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    clippingSeverity,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const effCurve = useMemo(() => {
    const muAxis: number[] = [];
    const etaPct: number[] = [];
    for (let m = 0; m <= 1.2; m += 0.05) {
      muAxis.push(Number(m.toFixed(2)));
      etaPct.push(((m * m) / (2 + m * m)) * 100);
    }
    return { muAxis, etaPct };
  }, []);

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
        <SignalSourceCard
          sourceKind={sourceKind}
          onSourceKindChange={setSourceKind}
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
                  min={0.05}
                  max={0.65}
                  step={0.02}
                  value={a2Coeff}
                  onChange={(e) => setA2Coeff(Number(e.target.value))}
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
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Modulation index μ</span>
                <span className="font-mono tabular-nums font-medium">
                  {modulationIndex.toFixed(2)} {modulationIndex > 1 ? '(Over-mod)' : modulationIndex === 1 ? '(Critical)' : ''}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.5}
                step={0.05}
                value={modulationIndex}
                onChange={(e) => setModulationIndex(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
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
        {/* Part 1: Conventional AM Theory & Interactive Modulation Index Explorer */}
        <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Conventional AM Fundamentals &amp; Modulation Index Regimes
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                Conventional AM adds a full carrier to the message envelope so passive diode detection needs no local oscillator.
                For a cosine tone <span className="font-mono">m(t) = Am cos(2πfmt)</span>, modulation index <span className="font-mono">μ = ka Am</span> splits RF power into a carrier at <span className="font-mono">fc</span> and two symmetric sidebands at <span className="font-mono">fc ± fm</span> across <span className="font-mono">BT = 2W</span>.
              </p>
            </div>
            <div className="text-xs font-mono px-2.5 py-1 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] shrink-0">
              Active μ = {activeMu.toFixed(2)} ·{' '}
              <span className={activeMu > 1 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                {activeMu > 1 ? 'Over-modulated' : Math.abs(activeMu - 1) <= 0.03 ? 'Critical (μ = 1)' : 'Under-modulated'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
            <div className="rounded bg-[var(--bg-surface-muted)] px-3 py-2 overflow-x-auto">
              <MathFormula tex="s(t)=A_c\![1+k_a m(t)]\cos(2\pi f_c t),\quad \mu=k_a A_m" />
            </div>
            <div className="rounded bg-[var(--bg-surface-muted)] px-3 py-2 overflow-x-auto">
              <MathFormula tex="s(t)=A_c\cos(2\pi f_c t)+\frac{\mu A_c}{2}\cos\big(2\pi(f_c+f_m)t\big)+\frac{\mu A_c}{2}\cos\big(2\pi(f_c-f_m)t\big)" />
            </div>
          </div>

          {/* Interactive Modulation Index Preset Bar */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
              Interactive Modulation-Index Demonstration (click μ to inspect envelope &amp; detector behavior):
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MU_DEMO_PRESETS.map((preset) => {
                const isActive = Math.abs(activeMu - preset.mu) < 0.03;
                return (
                  <button
                    key={preset.mu}
                    type="button"
                    onClick={() => applyMuDemoPreset(preset.mu)}
                    className={`text-left rounded-md border p-2 transition-colors ${
                      isActive
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                    }`}
                  >
                    <div className="text-xs font-mono font-semibold">μ = {preset.mu.toFixed(2)}</div>
                    <div className={`text-[10px] font-medium ${isActive ? 'text-white/90' : 'text-[var(--text-secondary)]'}`}>
                      {preset.regime}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] bg-[var(--bg-surface-muted)]/60 rounded px-3 py-2 border border-[var(--border-hairline)]">
              {activeMu > 1 ? (
                <span>
                  <strong className="text-amber-700 dark:text-amber-400">Over-modulation (μ = {activeMu.toFixed(2)} &gt; 1):</strong>{' '}
                  1 + ka·m(t) turns negative, reversing carrier phase by 180°. Because a diode rectifier passes only |1 + ka·m(t)|, negative excursions fold upward and prevent faithful envelope detection.
                </span>
              ) : Math.abs(activeMu - 1) <= 0.03 ? (
                <span>
                  <strong className="text-[var(--text-primary)]">Critical Modulation (μ ≈ 1.00):</strong>{' '}
                  The envelope grazes 0 V without phase reversal, achieving maximum distortionless tone efficiency η = 33.33%.
                </span>
              ) : (
                <span>
                  <strong className="text-[var(--text-primary)]">Under-modulation (μ = {activeMu.toFixed(2)} &lt; 1):</strong>{' '}
                  The envelope stays strictly positive (min = {(acEff * (1 - activeMu)).toFixed(2)} V, max = {(acEff * (1 + activeMu)).toFixed(2)} V), allowing distortionless passive diode recovery.
                </span>
              )}
            </div>
          </div>

          <details className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]/50 px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none">
              Key Symbols, Physical Quantities &amp; Power / Spectral Breakdown (R = {simData.loadResistanceOhm} Ω)
            </summary>
            <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-[var(--text-secondary)] leading-relaxed">
              <div className="space-y-1">
                <div><strong className="text-[var(--text-primary)]">Carrier (fc = {carrierHz} Hz):</strong> Amplitude Ac_eff = {acEff.toFixed(2)} V; unmodulated RF reference carrying no information.</div>
                <div><strong className="text-[var(--text-primary)]">USB &amp; LSB (fc ± fm):</strong> Mirror sidebands carrying the actual message; peak {sbPeakV.toFixed(3)} V each for a single tone.</div>
                <div><strong className="text-[var(--text-primary)]">Sensitivity ka &amp; Index μ:</strong> ka ({simData.effectiveKa.toFixed(2)} V⁻¹) sets depth per volt; μ = ka·Am ({activeMu.toFixed(2)}) sets fractional envelope swing.</div>
                <div><strong className="text-[var(--text-primary)]">Bandwidth BT = 2W:</strong> Occupied RF span = {simData.transmissionBwHz.toFixed(0)} Hz; Rx/Tx BPF uses a {bpfWidthScale.toFixed(1)}× guard passband ({simData.bpfBandwidthHz.toFixed(0)} Hz).</div>
              </div>
              <div className="space-y-1 font-mono">
                <div>Pc = Ac_eff² / (2R) = {simData.carrierPowerW.toFixed(4)} W</div>
                <div>PUSB = μ²Pc / 4 = {simData.usbPowerW.toFixed(4)} W</div>
                <div>PLSB = μ²Pc / 4 = {simData.lsbPowerW.toFixed(4)} W</div>
                <div>PSB = PUSB + PLSB = {simData.sidebandPowerW.toFixed(4)} W</div>
                <div>Pt = Pc + PSB = {simData.formulaTxPowerW.toFixed(4)} W (meas: {simData.totalTxPowerW.toFixed(4)} W)</div>
                <div>η = PSB / Pt = {simData.efficiencyPct.toFixed(2)}% (tone formula: {simData.formulaEfficiencyPct.toFixed(2)}%)</div>
              </div>
            </div>
          </details>
        </section>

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

        <AmCarrierErrorsSection
          sourceKind={sourceKind}
          messageFreqHz={messageFreqHz}
          messageAmpV={messageAmpV}
          carrierAmpV={carrierAmpV}
          carrierHz={carrierHz}
          modulationIndex={modulationIndex}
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
            title="Efficiency η (Max 33.3%)"
            xLabel="Modulation index μ"
            yLabel="Efficiency η (%)"
            xUnit=""
            yUnit="%"
            series={[
              { label: 'Tone efficiency η(μ)', role: 'theory', x: effCurve.muAxis, y: effCurve.etaPct, dashed: true },
            ]}
            xRange={[0, 1.2]}
            yRange={[0, 58]}
            kneeAnnotation={{
              x: Math.min(1.2, activeMu),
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
      note="Explore Conventional AM theory, under/critical/over-modulation (μ = 0.25, 0.64, 1.0, 1.2), Generation I Square-Law (ideal & nonideal cubic), Generation II Diode Switching, and the 3-stage Envelope Detector."
      formulas={[
        { label: 'AM & Power', tex: 's(t)=A_c[1+k_a m(t)]\\cos\\omega_c t,\\; P_c=\\frac{A_c^2}{2R},\\; \\eta=\\frac{\\mu^2}{2+\\mu^2}' },
        { label: 'Square-Law', tex: 'v_o=a_1 v_i+a_2 v_i^2,\\; k_a=\\frac{2a_2}{a_1},\\; f_c>3W' },
        { label: 'Switching', tex: 'p(t)=D+\\sum_{n=1}^{\\infty}\\frac{2}{n\\pi}\\sin(n\\pi D)\\cos(2\\pi n f_c t)' },
        { label: 'RC Design', tex: '\\frac{1}{f_c}\\ll RC\\le\\frac{\\sqrt{1-\\mu^2}}{\\mu\\,2\\pi f_m}' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
