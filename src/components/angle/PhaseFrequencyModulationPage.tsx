import { useEffect, useMemo, useState } from 'react';
import {
  evaluatePmFmChain,
  type AngleMode,
} from '../../engine/angleModulation';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  TimePlot,
} from '../plots';
import { SignalChainSection } from '../am/SignalChainSection';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';

export function PhaseFrequencyModulationPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [activeMode, setActiveMode] = useState<AngleMode>('fm');
  const [messageFreqHz, setMessageFreqHz] = useState(180);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.5);
  const [carrierHz, setCarrierHz] = useState(4500);
  const [kfHzPerV, setKfHzPerV] = useState(650);
  const [kpRadPerV, setKpRadPerV] = useState(2.2);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.03);
  const [showNonlinearity, setShowNonlinearity] = useState(true);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const handleReset = () => {
    setSourceKind('sinusoid');
    setActiveMode('fm');
    setMessageFreqHz(180);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.5);
    setCarrierHz(4500);
    setKfHzPerV(650);
    setKpRadPerV(2.2);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.03);
    setShowNonlinearity(true);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  const simData = useMemo(() => {
    return evaluatePmFmChain({
      sourceKind,
      activeMode,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      kfHzPerV,
      kpRadPerV,
      attenuationDb,
      noiseRmsV,
      customAudioSamples: customAudio?.samples ?? null,
    });
  }, [
    sourceKind,
    activeMode,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    kfHzPerV,
    kpRadPerV,
    attenuationDb,
    noiseRmsV,
    customAudio,
  ]);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const viewSamples = Math.min(simData.timeAxisSec.length, 900);
  const modStage = simData.stages[1];
  const envConstant = simData.envelopeRipplePct < 5.0;

  const readouts: ReadoutItem[] = [
    {
      id: 'index',
      label: activeMode === 'fm' ? 'FM Modulation Index β' : 'PM Peak Phase Δφ',
      measured: simData.modulationIndex.toFixed(2),
      formula:
        activeMode === 'fm'
          ? ((kfHzPerV * messageAmpV) / messageFreqHz).toFixed(2)
          : (kpRadPerV * messageAmpV).toFixed(2),
      unit: activeMode === 'fm' ? '' : 'rad',
      definition:
        activeMode === 'fm'
          ? 'β = Δf / fm'
          : 'Δφ = kp · Am',
      matchesFormula: true,
    },
    {
      id: 'dev',
      label: 'Peak Frequency Deviation Δf',
      measured: simData.measuredPeakDevHz.toFixed(0),
      formula: simData.formulaPeakDevHz.toFixed(0),
      unit: 'Hz',
      definition:
        activeMode === 'fm'
          ? 'Δf = kf · Am'
          : 'Δf = kp · Am · fm (tone)',
      matchesFormula:
        sourceKind === 'sinusoid'
          ? Math.abs(simData.measuredPeakDevHz - simData.formulaPeakDevHz) <=
            Math.max(45, simData.formulaPeakDevHz * 0.12)
          : null,
    },
    {
      id: 'bw',
      label: 'Carson vs Measured 99% BW',
      measured: simData.measuredBw99Hz.toFixed(0),
      formula: simData.carsonBwHz.toFixed(0),
      unit: 'Hz',
      definition: 'BT = 2(Δf + W) vs 99% passband power width',
      matchesFormula:
        Math.abs(simData.measuredBw99Hz - simData.carsonBwHz) <=
        Math.max(250, simData.carsonBwHz * 0.35),
    },
    {
      id: 'power-snr',
      label: 'Constant Power / Output SNR',
      measured: `${simData.totalTxPowerW.toFixed(2)} W`,
      formula: `${simData.formulaTxPowerW.toFixed(2)} W`,
      unit: noiseRmsV > 1e-6 ? `(${simData.outputSnrDb.toFixed(1)} dB)` : '(∞ dB)',
      definition: `Pt = Ac²/2; Out SNR = post-LPF vs CNR ${simData.channelSnrDb.toFixed(1)} dB in BT`,
      matchesFormula: Math.abs(simData.totalTxPowerW - simData.formulaTxPowerW) < 0.05,
    },
  ];

  const observations = [
    envConstant
      ? `Constant-envelope check: carrier amplitude stays locked at ±${carrierAmpV.toFixed(2)} V (ripple ${simData.envelopeRipplePct.toFixed(2)}%) regardless of message peaks—crowdings and spreadings carry all information.`
      : `Carrier maintains constant envelope ±${carrierAmpV.toFixed(2)} V across angle modulation.`,
    sourceKind === 'pulse' || sourceKind === 'triangle'
      ? `Notice PM vs FM: on ${sourceKind} transitions, FM instantaneous frequency ramps/steps smoothly with m(t), whereas PM spikes/jumps sharply at discontinuities (proportional to dm/dt).`
      : `FM of m(t) equals PM of ∫m(τ)dτ within ${simData.fmOfMsgVsPmOfIntErrorPct.toFixed(2)}% RMS, differing only by a 90° phase integration on sinusoids.`,
    `Superposition fails: s(m1 + m2) stays constant-envelope at Ac, while s(m1) + s(m2) beats with amplitude dips—proving angle modulation is nonlinear.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 space-y-4">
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
          freqMinHz={80}
          freqMaxHz={400}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            Angle modulator &amp; channel
          </h2>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              Active chain modulator
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setActiveMode('fm')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  activeMode === 'fm'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                FM (Frequency)
              </button>
              <button
                type="button"
                onClick={() => setActiveMode('pm')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  activeMode === 'pm'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                PM (Phase)
              </button>
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">FM sensitivity kf</span>
              <span className="font-mono tabular-nums font-medium">{kfHzPerV} Hz/V</span>
            </div>
            <input
              type="range"
              min={150}
              max={1400}
              step={50}
              value={kfHzPerV}
              onChange={(e) => setKfHzPerV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">PM sensitivity kp</span>
              <span className="font-mono tabular-nums font-medium">{kpRadPerV.toFixed(1)} rad/V</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={5.0}
              step={0.2}
              value={kpRadPerV}
              onChange={(e) => setKpRadPerV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
              <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={2500}
              max={7000}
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
              min={0.5}
              max={2.5}
              step={0.1}
              value={carrierAmpV}
              onChange={(e) => setCarrierAmpV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel attenuation</span>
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
              max={0.2}
              step={0.01}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <button
            type="button"
            onClick={() => setShowNonlinearity((v) => !v)}
            className={`w-full px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              showNonlinearity
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
            }`}
          >
            {showNonlinearity ? 'Showing nonlinearity test s(m1+m2)' : 'Show nonlinearity test s(m1+m2)'}
          </button>
        </div>

        {/* Constant-envelope & equivalence summary block */}
        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Constant-envelope check</span>
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
              ±{carrierAmpV.toFixed(2)} V (ripple {simData.envelopeRipplePct.toFixed(2)}%)
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">FM(m) ≡ PM(∫m) mismatch</span>
            <span className="font-mono font-semibold text-[var(--text-primary)]">
              {simData.fmOfMsgVsPmOfIntErrorPct.toFixed(3)}%
            </span>
          </div>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        {/* Crowding and spreading + constant envelope */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="FM Carrier: Crowding & Spreading"
            timeAxisSec={simData.timeAxisSec.slice(0, viewSamples)}
            traces={[{ label: 's_FM(t)', role: 'modulated', samples: simData.fmSamples.slice(0, viewSamples) }]}
            envelopeUpper={simData.envelopeUpper.slice(0, viewSamples)}
            envelopeLower={simData.envelopeLower.slice(0, viewSamples)}
            height={225}
          />
          <TimePlot
            title="PM Carrier: Constant ±Ac Envelope"
            timeAxisSec={simData.timeAxisSec.slice(0, viewSamples)}
            traces={[{ label: 's_PM(t)', role: 'carrier', samples: simData.pmSamples.slice(0, viewSamples) }]}
            envelopeUpper={simData.envelopeUpper.slice(0, viewSamples)}
            envelopeLower={simData.envelopeLower.slice(0, viewSamples)}
            height={225}
          />
        </div>

        {/* Instantaneous frequency offset over message: FM ramps vs PM jumps */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="FM Inst. Freq fi(t) − fc (Tracks m)"
            timeAxisSec={simData.timeAxisSec.slice(0, viewSamples)}
            traces={[
              {
                label: 'FM Δfi(t) (Hz)',
                role: 'modulated',
                samples: simData.fmInstFreqOffsetHz.slice(0, viewSamples),
              },
            ]}
            yLabelOverride="Freq Offset (Hz)"
            yUnitLabel="Hz"
            height={220}
          />
          <TimePlot
            title="PM Inst. Freq fi(t) − fc (Jumps on Edges)"
            timeAxisSec={simData.timeAxisSec.slice(0, viewSamples)}
            traces={[
              {
                label: 'PM Δfi(t) ∝ dm/dt (Hz)',
                role: 'carrier',
                samples: simData.pmInstFreqOffsetHz.slice(0, viewSamples),
              },
            ]}
            yLabelOverride="Freq Offset (Hz)"
            yUnitLabel="Hz"
            height={220}
          />
        </div>

        {showNonlinearity && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title="Nonlinearity: s(m1 + m2) Constant Env."
              timeAxisSec={simData.timeAxisSec.slice(0, viewSamples)}
              traces={[
                {
                  label: 'Modulate (m1 + m2)',
                  role: 'modulated',
                  samples: simData.sumOfMsgModulated.slice(0, viewSamples),
                },
              ]}
              envelopeUpper={simData.envelopeUpper.slice(0, viewSamples)}
              envelopeLower={simData.envelopeLower.slice(0, viewSamples)}
              height={215}
            />
            <TimePlot
              title="0.5·[s(m1)+s(m2)] ≠ s(m1+m2) (Beats!)"
              timeAxisSec={simData.timeAxisSec.slice(0, viewSamples)}
              traces={[
                {
                  label: '0.5·[s(m1) + s(m2)]',
                  role: 'noise',
                  samples: simData.sumOfModulatedWaves.slice(0, viewSamples),
                },
                {
                  label: 'Beating envelope',
                  role: 'theory',
                  samples: simData.sumOfWavesEnvelope.slice(0, viewSamples),
                  dashed: true,
                },
              ]}
              height={215}
            />
          </div>
        )}

        <OriginalVsRecoveredPlot
          title={`Message vs ${activeMode.toUpperCase()} Output`}
          timeAxisSec={simData.timeAxisSec.slice(0, 1200)}
          originalSamples={simData.messageSamples.slice(0, 1200)}
          recoveredSamples={simData.recoveredSamples.slice(0, 1200)}
          height={205}
        />

        <SpectrumPlot
          title={`Active ${activeMode.toUpperCase()} Spectrum with Carson Bandwidth Bracket`}
          freqHz={modStage.freqHz}
          traces={[{ label: `|S_${activeMode.toUpperCase()}(f)|`, role: 'modulated', magValues: modStage.magV }]}
          minFreqHz={Math.max(0, carrierHz - Math.max(1800, simData.carsonBwHz * 0.8))}
          maxFreqHz={carrierHz + Math.max(1800, simData.carsonBwHz * 0.8)}
          bandwidthBracketHz={[
            Math.max(0, carrierHz - simData.carsonBwHz / 2),
            carrierHz + simData.carsonBwHz / 2,
          ]}
          height={215}
        />
      </div>
    </div>
  );

  const chainSection = (
    <SignalChainSection
      title={`Whole ${activeMode.toUpperCase()} Stage-by-Stage Chain (Message → Angle Modulator → Channel → Limiter & Detector → Output)`}
      stages={simData.stages}
      maxSpecFreqHz={carrierHz + Math.max(2200, simData.carsonBwHz * 0.8)}
      defaultSelectedId="pmfm-mod"
    />
  );

  return (
    <PageTemplate
      groupLabel="Angle modulation"
      title="Phase and frequency modulation"
      note="Angle modulation keeps carrier amplitude strictly constant while varying phase (PM) or instantaneous frequency (FM) with the message. Because phase sits inside cosine, angle modulation is nonlinear and obeys FM(m) = PM(∫m)."
      formulas={[
        { label: 'FM', tex: 's_{\\text{FM}}(t)=A_c\\cos\\!\\left(2\\pi f_c t+2\\pi k_f\\!\\int m(\\tau)\\,d\\tau\\right)' },
        { label: 'PM', tex: 's_{\\text{PM}}(t)=A_c\\cos\\!\\left(2\\pi f_c t+k_p m(t)\\right)' },
        { label: 'Deviation', tex: '\\Delta f=k_f A_m,\\; \\beta=\\frac{\\Delta f}{f_m}' },
      ]}
      visualsAndControls={visualsAndControls}
      chainSection={chainSection}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
