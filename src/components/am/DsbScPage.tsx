import { useCallback, useEffect, useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import {
  DEFAULT_DSB_LAB_PARAMS,
  evaluateDsbScLab,
  type DsbLabParams,
} from '../../engine/dsbScLab';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { SignalSourceCard } from './SignalSourceCard';
import { DsbChannelSection } from './dsb/DsbChannelSection';
import { DsbComparisonSection } from './dsb/DsbComparisonSection';
import { DsbDemodulationLab } from './dsb/DsbDemodulationLab';
import { DsbGenerationLab } from './dsb/DsbGenerationLab';
import { DsbIntroSection } from './dsb/DsbIntroSection';
import { buildDsbNodeCatalog } from './dsb/dsbTypes';
import { useChainAudio } from './useChainAudio';

type SectionFilter = 'all' | 'a' | 'b' | 'c' | 'd' | 'e';

const SECTION_TABS: Array<{ id: SectionFilter; label: string }> = [
  { id: 'all', label: 'All Sections (A–E)' },
  { id: 'a', label: 'A · Intro' },
  { id: 'b', label: 'B · Generation' },
  { id: 'c', label: 'C · Channel & Rx BPF' },
  { id: 'd', label: 'D · Demodulation' },
  { id: 'e', label: 'E · Analysis & Failure' },
];

export function DsbScPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [sectionFilter, setSectionFilter] = useState<SectionFilter>('all');
  const [params, setParams] = useState<DsbLabParams>(() => ({
    ...DEFAULT_DSB_LAB_PARAMS,
    attenuationDb: linkChannelSync?.attenuationDb ?? DEFAULT_DSB_LAB_PARAMS.attenuationDb,
    noiseRmsV: linkChannelSync?.noiseRmsV ?? DEFAULT_DSB_LAB_PARAMS.noiseRmsV,
  }));
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const updateParams = useCallback((patch: Partial<DsbLabParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleReset = useCallback(() => {
    setParams({ ...DEFAULT_DSB_LAB_PARAMS });
    setSectionFilter('all');
  }, []);

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter, handleReset]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setParams((prev) => ({
      ...prev,
      attenuationDb: linkChannelSync.attenuationDb,
      noiseRmsV: linkChannelSync.noiseRmsV,
    }));
  }, [linkChannelSync]);

  const effectiveParams: DsbLabParams = useMemo(
    () => ({
      ...params,
      customAudioSamples: customAudio?.samples ?? null,
      customAudioSampleRateHz: customAudio?.sampleRate,
    }),
    [params, customAudio],
  );

  const lab = useMemo(() => evaluateDsbScLab(effectiveParams), [effectiveParams]);
  const nodeCatalog = useMemo(() => buildDsbNodeCatalog(lab, effectiveParams), [lab, effectiveParams]);

  // Wire audio monitor to active demodulator real LO phase & frequency behavior
  const audioPhaseErrorDeg =
    params.demodMethod === 'coherent'
      ? params.loPhaseErrorDeg - params.channelPhaseDisturbDeg
      : params.demodMethod === 'squaring'
      ? params.divideByTwoPhaseInvert
        ? 180
        : lab.squaringLoop.status === 'failed'
        ? 90
        : 0
      : lab.costasLoop.is180Inverted
      ? 180
      : lab.costasLoop.lockStatus === 'unlocked'
      ? 75
      : lab.costasLoop.finalPhaseErrDeg;

  const audioFreqOffsetHz =
    params.demodMethod === 'coherent'
      ? params.loFreqOffsetHz - params.channelFreqOffsetHz
      : params.demodMethod === 'costas' && lab.costasLoop.lockStatus === 'unlocked'
      ? lab.costasLoop.finalFreqErrHz
      : 0;

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind: params.sourceKind,
    messageFreqHz: params.messageFreqHz,
    messageAmpV: params.messageAmpV,
    attenuationDb: params.attenuationDb,
    noiseRmsV: params.noiseRmsV,
    phaseErrorDeg: audioPhaseErrorDeg,
    freqOffsetHz: audioFreqOffsetHz,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const m = lab.metrics;
  const activeMethodStatusShort = m.carrierRecoveryStatus;

  const readouts: ReadoutItem[] = [
    {
      id: 'dsb-bw',
      label: 'Transmission Bandwidth BT',
      measured: m.transmissionBwHz.toFixed(0),
      formula: (2 * lab.effectiveMsgBwHz).toFixed(0),
      unit: 'Hz',
      definition: 'BT = 2W (upper + lower sidebands)',
      matchesFormula: true,
    },
    {
      id: 'dsb-supp',
      label: 'Carrier Suppression',
      measured: m.carrierSuppressionDbc.toFixed(1),
      formula: m.carrierSuppressionDbc >= 45 ? '> 45.0' : 'Finite leak',
      unit: 'dBc',
      definition: 'Carrier leakage at fc relative to sideband power',
      matchesFormula: null,
    },
    {
      id: 'dsb-ptx',
      label: 'Total Transmitted Power',
      measured: m.totalTxPowerW.toFixed(3),
      formula: m.theoreticalTxPowerW.toFixed(3),
      unit: 'W',
      definition: 'PT = ½ Ac² km² g² E[m²(t)] (1 Ω load)',
      matchesFormula:
        Math.abs(m.totalTxPowerW - m.theoreticalTxPowerW) <=
        Math.max(0.05, m.theoreticalTxPowerW * 0.12),
    },
    {
      id: 'dsb-prx',
      label: 'Received Signal Power',
      measured: m.rxSignalPowerW.toFixed(4),
      formula: (m.totalTxPowerW * Math.pow(10, -params.attenuationDb / 10)).toFixed(4),
      unit: 'W',
      definition: `After −${params.attenuationDb.toFixed(1)} dB path loss & Rx BPF`,
      matchesFormula: null,
    },
    {
      id: 'dsb-presnr',
      label: 'Predetection SNR',
      measured: Number.isFinite(m.predetectionSnrDb) && params.noiseRmsV > 1e-6 ? m.predetectionSnrDb.toFixed(1) : '∞',
      formula: params.noiseRmsV > 1e-6 ? m.predetectionSnrDb.toFixed(1) : '∞',
      unit: 'dB',
      definition: 'Sideband power / in-band noise power at Rx BPF output',
      matchesFormula: null,
    },
    {
      id: 'dsb-postsnr',
      label: 'Postdetection SNR',
      measured: params.noiseRmsV > 1e-6 ? m.postdetectionSnrDb.toFixed(1) : '∞',
      formula: params.noiseRmsV > 1e-6 ? m.theoreticalPostSnrDb.toFixed(1) : '∞',
      unit: 'dB',
      definition: 'Recovered signal-to-noise power after LPF',
      matchesFormula: null,
    },
    {
      id: 'dsb-err',
      label: 'Recovery Error (Gain-Exact)',
      measured: `${m.gainNormalizedNrmsePct.toFixed(1)}% / ${m.gainExactNrmsePct.toFixed(1)}%`,
      formula: '< 8.0% (ideal)',
      unit: '',
      definition: `Shape NRMSE / Exact-Gain NRMSE (τ_LPF=${(lab.lpfDelaySec * 1000).toFixed(2)} ms aligned)`,
      matchesFormula: m.gainNormalizedNrmsePct <= 10,
      toleranceNote: m.gainNormalizedNrmsePct > 10 ? 'Check phase/freq error, noise, or lock' : undefined,
    },
    {
      id: 'dsb-gain',
      label: 'Recovered Gain & Status',
      measured: `${m.recoveredGainRatio.toFixed(2)}×`,
      formula: `${m.expectedNominalGainRatio.toFixed(2)}×`,
      unit: '',
      definition: `LO Δf=${m.loFreqErrorHz.toFixed(1)} Hz · φ=${m.loPhaseErrorDeg.toFixed(1)}° · ${activeMethodStatusShort}`,
      matchesFormula: Math.abs(m.recoveredGainRatio - m.expectedNominalGainRatio) <= 0.15,
      toleranceNote: activeMethodStatusShort,
    },
  ];

  const observations: string[] = [
    params.modulatorType === 'balanced'
      ? `Balanced Modulator subtracts s+(t) − s−(t) from two parallel AM arms to cancel the carrier (${m.carrierSuppressionDbc.toFixed(1)} dBc suppression; arm gain/phase mismatch leaks fc).`
      : params.modulatorType === 'ring'
      ? `Diode Ring Modulator switches ±1 at fc (producing fc, 3fc, 5fc harmonics before the ${params.ringBpfBandwidthHz} Hz post-ring BPF strips odd harmonics, achieving ${m.carrierSuppressionDbc.toFixed(1)} dBc suppression).`
      : `Product Modulator forms s(t) = Ac km m(t) cos(2πfct) with ${m.carrierSuppressionDbc.toFixed(1)} dBc carrier suppression and ${lab.complexEnvelope.zeroCrossingTimesSec.length} phase reversals in the trace window.`,
    params.demodMethod === 'coherent'
      ? Math.abs((params.loPhaseErrorDeg - params.channelPhaseDisturbDeg) - 90) <= 5
        ? 'Quadrature null active: Δφ ≈ 90° drives cos(Δφ) → 0, silencing the coherent output.'
        : Math.abs(params.loFreqOffsetHz - params.channelFreqOffsetHz) > 0.2
        ? `Asynchronous LO drift (Δf = ${(params.loFreqOffsetHz - params.channelFreqOffsetHz).toFixed(1)} Hz) imposes beating cos(2πΔft) with ${lab.signFlipsPerSec.toFixed(0)} sign reversals/sec.`
        : `Coherent detector mixes r(t) × A_LO cos(·) creating baseband 0 Hz + 2fc image (removed by order-${params.lpfOrder} LPF at ${params.lpfCutoffHz} Hz); Predetection SNR = ${m.predetectionSnrDb.toFixed(1)} dB → Postdetection SNR = ${m.postdetectionSnrDb.toFixed(1)} dB.`
      : params.demodMethod === 'squaring'
      ? `Squaring loop (${lab.squaringLoop.status.toUpperCase()}): E[m²(t)] = ${lab.squaringLoop.meanSquareMessage.toFixed(3)} V² yields a 2fc tone (${lab.squaringLoop.tone2fcSnrDb.toFixed(1)} dB SNR); ÷2 can lock at either 0° or 180°.`
      : `Costas I/Q loop (${lab.costasLoop.lockLabel}): closed-loop feedback drives discriminator I·Q ∝ m²(t)sin(2φe) → 0, converging to φe = ${lab.costasLoop.finalPhaseErrDeg.toFixed(1)}° (equilibria 0° or 180°; ±90° is unstable).`,
    `Envelope detector failure: positive envelope tracking follows |m(t)| (${lab.envelopeFailure.envelopeNrmsePct.toFixed(1)}% error vs ${lab.envelopeFailure.coherentNrmsePct.toFixed(1)}% coherent), destroying all negative signal polarity.`,
  ];

  const visualsAndControls = (
    <div className="space-y-5">
      {/* Top Laboratory Bar: Section Filter + Quick Status Telemetry */}
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
          {SECTION_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSectionFilter(tab.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors ${
                sectionFilter === tab.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
          <span>
            TX: <span className="font-semibold text-[var(--text-primary)]">{params.modulatorType.toUpperCase()}</span>
          </span>
          <span>
            Supp: <span className="font-semibold text-[var(--accent-primary)]">{m.carrierSuppressionDbc.toFixed(1)} dBc</span>
          </span>
          <span>
            Pre-SNR: <span className="font-semibold text-[var(--text-primary)]">{m.predetectionSnrDb.toFixed(1)} dB</span>
          </span>
          <span>
            RX: <span className="font-semibold text-[var(--text-primary)]">{activeMethodStatusShort}</span>
          </span>
        </div>
      </div>

      {/* Top Shared Row: Signal Source + Conditioning Controls (4 cols) + Section A Intro (8 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-4 space-y-3.5">
          <SignalSourceCard
            sourceKind={params.sourceKind}
            onSourceKindChange={(kind: AmSourceKind) => updateParams({ sourceKind: kind })}
            messageFreqHz={params.messageFreqHz}
            onMessageFreqChange={(hz) => updateParams({ messageFreqHz: hz })}
            messageAmpV={params.messageAmpV}
            onMessageAmpChange={(v) => updateParams({ messageAmpV: v })}
            playingTarget={playingTarget}
            onTogglePlay={togglePlay}
            onAudioFileLoaded={(samples, sampleRate, name) => {
              setCustomAudio({ samples, sampleRate, name });
              updateParams({ sourceKind: 'audio-file' });
            }}
            audioFileName={customAudio?.name ?? null}
            audioSampleRateHz={customAudio?.sampleRate ?? null}
            audioBandwidthHz={params.messageBandwidthHz}
            onAudioBandwidthChange={(hz) => updateParams({ messageBandwidthHz: hz })}
            effectiveBandwidthHz={lab.effectiveMsgBwHz}
            freqMinHz={60}
            freqMaxHz={450}
          />

          {/* Additional Message Source Conditioning (Part 13: DC Offset, Phase, Bandwidth) */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Source Conditioning &amp; DC Bias
                </span>
              </div>
              {Math.abs(params.dcOffsetV) > 0.01 && (
                <button
                  type="button"
                  onClick={() => updateParams({ dcOffsetV: 0 })}
                  className="text-[10px] font-medium text-[var(--accent-primary)] hover:underline"
                >
                  Zero DC
                </button>
              )}
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Message DC offset</span>
                <span className="font-mono tabular-nums font-medium">
                  {params.dcOffsetV >= 0 ? '+' : ''}
                  {params.dcOffsetV.toFixed(2)} V
                </span>
              </div>
              <input
                type="range"
                min={-0.4}
                max={0.4}
                step={0.02}
                value={params.dcOffsetV}
                onChange={(e) => updateParams({ dcOffsetV: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Message phase θ_m</span>
                <span className="font-mono tabular-nums font-medium">{params.messagePhaseDeg}°</span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={15}
                value={params.messagePhaseDeg}
                onChange={(e) => updateParams({ messagePhaseDeg: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            {params.sourceKind !== 'sinusoid' && params.sourceKind !== 'audio-file' && (
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Signal bandwidth W</span>
                  <span className="font-mono tabular-nums font-medium">{params.messageBandwidthHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={250}
                  max={1200}
                  step={50}
                  value={params.messageBandwidthHz}
                  onChange={(e) => updateParams({ messageBandwidthHz: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            )}
          </div>
        </div>

        {/* Section A sits prominently alongside Source Card when viewing All or Intro */}
        <div className="xl:col-span-8">
          {(sectionFilter === 'all' || sectionFilter === 'a') && (
            <DsbIntroSection params={effectiveParams} lab={lab} onUpdate={updateParams} />
          )}
          {sectionFilter !== 'all' && sectionFilter !== 'a' && (
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-3">
              <div className="text-xs font-mono font-semibold text-[var(--accent-primary)]">
                ACTIVE LABORATORY OVERVIEW
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Focused view active ({SECTION_TABS.find((t) => t.id === sectionFilter)?.label}). All sections share the same real-time DSP engine and audio monitor; switch back to{' '}
                <button
                  type="button"
                  onClick={() => setSectionFilter('all')}
                  className="font-semibold text-[var(--accent-primary)] underline"
                >
                  All Sections (A–E)
                </button>{' '}
                at any time to inspect the entire chain end-to-end.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Section B: DSB-SC Generation Laboratory */}
      {(sectionFilter === 'all' || sectionFilter === 'b') && (
        <DsbGenerationLab
          params={effectiveParams}
          lab={lab}
          nodeCatalog={nodeCatalog}
          onUpdate={updateParams}
        />
      )}

      {/* Section C: Transmission Channel & Receiver Front-End Preparation */}
      {(sectionFilter === 'all' || sectionFilter === 'c') && (
        <DsbChannelSection params={effectiveParams} lab={lab} onUpdate={updateParams} />
      )}

      {/* Section D: Demodulation & Carrier Recovery Laboratory */}
      {(sectionFilter === 'all' || sectionFilter === 'd') && (
        <DsbDemodulationLab
          params={effectiveParams}
          lab={lab}
          nodeCatalog={nodeCatalog}
          onUpdate={updateParams}
        />
      )}

      {/* Section E: Spectral Analysis, Phase Reversal, Method Comparison & Envelope Failure */}
      {(sectionFilter === 'all' || sectionFilter === 'e') && (
        <DsbComparisonSection params={effectiveParams} lab={lab} onUpdate={updateParams} />
      )}
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="DSB-SC"
      note="Double-Sideband Suppressed-Carrier laboratory separating TX modulation (Product, Balanced AM±, Diode Ring), Channel + Rx BPF preparation, and Receiver coherent demodulation & carrier recovery (Manual LO, Squaring Loop 2fc→÷2, and Costas I/Q Loop)."
      formulas={[
        { label: 'DSB-SC', tex: 's(t) = A_c k_m m(t)\\cos(2\\pi f_c t)' },
        { label: 'Coherent', tex: '\\hat{m}(t) \\propto m(t)\\cos(2\\pi\\Delta f\\,t + \\Delta\\phi)' },
        { label: 'BW', tex: 'B_T = 2W' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
