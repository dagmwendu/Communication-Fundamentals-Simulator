import { useCallback, useEffect, useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import {
  DEFAULT_SSB_LAB_PARAMS,
  evaluateSsbLab,
  type SsbLabParams,
} from '../../engine/ssbLab';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { SignalSourceCard } from './SignalSourceCard';
import { SsbComparisonSection } from './ssb/SsbComparisonSection';
import { SsbConceptIntro } from './ssb/SsbConceptIntro';
import { SsbDemodulationSection } from './ssb/SsbDemodulationSection';
import { SsbGenerationSection } from './ssb/SsbGenerationSection';
import { buildSsbNodeCatalog } from './ssb/ssbTypes';
import { useSsbAudio } from './ssb/useSsbAudio';

type SsbSectionTab = 'all' | 'concept' | 'generation' | 'demodulation' | 'comparison';

const SECTION_TABS: Array<{ id: SsbSectionTab; label: string }> = [
  { id: 'all', label: 'All Sections (1–4)' },
  { id: 'concept', label: '1 · SSB Concept' },
  { id: 'generation', label: '2 · SSB Generation' },
  { id: 'demodulation', label: '3 · SSB Demodulation' },
  { id: 'comparison', label: '4 · Method Comparison & Performance' },
];

export function SsbPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [activeTab, setActiveTab] = useState<SsbSectionTab>('all');
  const [params, setParams] = useState<SsbLabParams>(() => ({
    ...DEFAULT_SSB_LAB_PARAMS,
    attenuationDb: linkChannelSync?.attenuationDb ?? DEFAULT_SSB_LAB_PARAMS.attenuationDb,
    noiseRmsV: linkChannelSync?.noiseRmsV ?? DEFAULT_SSB_LAB_PARAMS.noiseRmsV,
  }));
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const updateParams = useCallback((patch: Partial<SsbLabParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleReset = useCallback(() => {
    setParams({ ...DEFAULT_SSB_LAB_PARAMS });
    setActiveTab('all');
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

  const effectiveParams: SsbLabParams = useMemo(
    () => ({
      ...params,
      customAudioSamples: customAudio?.samples ?? null,
      customAudioSampleRateHz: customAudio?.sampleRate,
    }),
    [params, customAudio],
  );

  const lab = useMemo(() => evaluateSsbLab(effectiveParams), [effectiveParams]);
  const nodeCatalog = useMemo(() => buildSsbNodeCatalog(lab, effectiveParams), [lab, effectiveParams]);

  // Real DSP-buffer audio monitoring (plays genuine noise, interference, LO offset, phase rotation, BPF response)
  const { playingTarget, togglePlay } = useSsbAudio({
    sampleRateHz: lab.sampleRateHz,
    messageSamples: lab.messageSamples,
    recoveredSamples: lab.recoveredSamples,
  });

  const activeFilterDb = useMemo(() => {
    const sbSign = params.sideband === 'usb' ? -1 : 1;
    void sbSign;
    return lab.unwantedSuppressionDb;
  }, [lab.unwantedSuppressionDb, params.sideband]);

  const f1Shifted = Math.max(30, 1000 + lab.pitchShiftHz);
  const f2Shifted = Math.max(30, 3000 + lab.pitchShiftHz);

  const readouts: ReadoutItem[] = [
    {
      id: 'bw',
      label: 'Transmission Bandwidth BT',
      measured: lab.ssbBandwidthHz.toFixed(0),
      formula: lab.messageBwHz.toFixed(0),
      unit: 'Hz',
      definition: `BT = W (half of DSB-SC 2W = ${lab.dsbBandwidthHz.toFixed(0)} Hz)`,
      matchesFormula: true,
    },
    {
      id: 'power',
      label: 'Transmitted SSB Power',
      measured: lab.txPowerW.toFixed(3),
      formula: lab.formulaSsbPowerW.toFixed(3),
      unit: 'W',
      definition: `Pt = (Ac²/4)·Pm (half of DSB-SC ${lab.formulaDsbPowerW.toFixed(3)} W)`,
      matchesFormula: Math.abs(lab.txPowerW - lab.formulaSsbPowerW) <= Math.max(0.08, lab.formulaSsbPowerW * 0.2),
    },
    {
      id: 'harmonic',
      label: 'LO Harmonic Pitch Ratio',
      measured: `1 : ${lab.harmonicRatioRx.toFixed(2)}`,
      formula: '1 : 3.00',
      unit: '',
      definition: `Additive shift ${lab.pitchShiftHz >= 0 ? '+' : ''}${lab.pitchShiftHz} Hz maps 1:3 tones to ${f1Shifted}:${f2Shifted} Hz`,
      matchesFormula: Math.abs(params.loFreqOffsetHz) === 0,
      toleranceNote: Math.abs(params.loFreqOffsetHz) > 0 ? 'Additive pitch shift!' : undefined,
    },
    {
      id: 'suppression',
      label: 'Unwanted Sideband Rejection',
      measured: activeFilterDb.toFixed(1),
      formula:
        params.method === 'filter'
          ? `Order ${params.filterOrder}`
          : params.method === 'weaver'
          ? 'Weaver I/Q'
          : params.hilbertPhaseErrorDeg === 0 &&
            params.carrierQuadPhaseErrorDeg === 0 &&
            params.iChannelGain === params.qChannelGain
          ? '> 35.0'
          : 'Impaired I/Q',
      unit: 'dB',
      definition:
        params.method === 'filter'
          ? `SSB BPF (ΔB=${params.filterTransitionBwHz} Hz, ${params.filterTopology})`
          : params.method === 'weaver'
          ? `Weaver 2-stage (f1=${params.weaverF1Hz} Hz, ΔG=${params.weaverIqGainImbalancePct}%)`
          : `Hilbert −90° + I/Q (δφ_H=${params.hilbertPhaseErrorDeg}°, δθ_c=${params.carrierQuadPhaseErrorDeg}°)`,
      matchesFormula: null,
    },
  ];

  const observations = [
    `Keeping only ${params.sideband.toUpperCase()} halves RF bandwidth to BT = ${lab.ssbBandwidthHz.toFixed(0)} Hz (vs 2W = ${lab.dsbBandwidthHz.toFixed(0)} Hz in DSB-SC) and halves required TX power (${lab.txPowerW.toFixed(3)} W vs ${lab.formulaDsbPowerW.toFixed(3)} W).`,
    params.method === 'filter'
      ? `Gen I Filtering (${params.filterTopology === 'low-if' ? 'Low-IF + Up-Converter' : 'Direct BPF'}, Order ${params.filterOrder}, ΔB = ${params.filterTransitionBwHz} Hz) achieves ${lab.unwantedSuppressionDb.toFixed(1)} dB unwanted-sideband rejection.`
      : params.method === 'weaver'
      ? `Gen III Weaver (f1 = ${params.weaverF1Hz} Hz, LPF = ${params.weaverLpfCutoffHz} Hz, f2 = ${lab.weaverEffectiveF2Hz.toFixed(0)} Hz) places ${params.sideband.toUpperCase()} at fc without a wideband Hilbert shifter (${lab.unwantedSuppressionDb.toFixed(1)} dB suppression).`
      : `Gen II Phase-Shift (${params.hilbertMode === 'fir' ? `${params.hilbertFirTaps}-tap FIR` : 'Ideal FFT'} Hilbert) achieves ${lab.unwantedSuppressionDb.toFixed(1)} dB cancellation without steep RF filters.`,
    Math.abs(params.loFreqOffsetHz) > 5
      ? `Coherent BFO offset Δf = ${params.loFreqOffsetHz >= 0 ? '+' : ''}${params.loFreqOffsetHz} Hz shifts every tone additively by ${lab.pitchShiftHz >= 0 ? '+' : ''}${lab.pitchShiftHz} Hz (1000/3000 Hz → ${f1Shifted}/${f2Shifted} Hz, harmonic ratio 1:${lab.harmonicRatioRx.toFixed(2)}).`
      : Math.abs(params.loPhaseErrorDeg) > 5
      ? `Coherent BFO phase error φ = ${params.loPhaseErrorDeg}° rotates recovered audio via m(t)cosφ ± m̂(t)sinφ without nulling at 90°.`
      : 'At Δf = 0 Hz and φ = 0°, coherent product detection cleanly recovers m(t) with preserved harmonic ratios.',
  ];

  // Adapt SignalSourceCard AmSourceKind cleanly while allowing harmonic-pair preset
  const cardSourceKind: AmSourceKind =
    params.sourceKind === 'harmonic-pair' ? 'audio-chord' : params.sourceKind;

  const visualsAndControls = (
    <div className="space-y-5">
      {/* Learning Section Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {SECTION_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                activeTab === tab.id
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="text-[11px] font-mono text-[var(--text-muted)] px-2">
          Active TX: <span className="text-[var(--text-primary)] font-semibold">{params.method.toUpperCase()}</span> ·{' '}
          <span className="text-[var(--accent-primary)] font-semibold">{params.sideband.toUpperCase()}</span> ·{' '}
          Rx: <span className="text-[var(--text-primary)] font-semibold">Coherent BFO</span>
        </div>
      </div>

      {/* Main Responsive Layout: Persistent Source & Quick Experiments Sidebar + Active Sections */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <aside className="xl:col-span-3 space-y-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:pr-1">
          <SignalSourceCard
            sourceKind={cardSourceKind}
            onSourceKindChange={(kind) => updateParams({ sourceKind: kind })}
            messageFreqHz={params.messageFreqHz}
            onMessageFreqChange={(hz) => updateParams({ messageFreqHz: hz })}
            messageAmpV={params.messageAmpV}
            onMessageAmpChange={(v) => updateParams({ messageAmpV: v })}
            playingTarget={playingTarget}
            onTogglePlay={togglePlay}
            onAudioFileLoaded={(samples, sampleRate, name) => {
              setCustomAudio({ samples, sampleRate, name });
              updateParams({ sourceKind: 'audio-file', customAudioSamples: samples, customAudioSampleRateHz: sampleRate });
            }}
            audioFileName={customAudio?.name ?? null}
            audioSampleRateHz={customAudio?.sampleRate ?? null}
            audioBandwidthHz={params.audioBandwidthHz ?? 1400}
            onAudioBandwidthChange={(hz) => updateParams({ audioBandwidthHz: hz })}
            effectiveBandwidthHz={lab.messageBwHz}
            freqMinHz={120}
            freqMaxHz={420}
          />

          {/* Quick SSB Experiment Presets & Harmonic Pair Source Toggle */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>Course Source &amp; Scenario Presets</span>
            </div>

            <button
              type="button"
              onClick={() =>
                updateParams({
                  sourceKind: 'harmonic-pair',
                  carrierHz: 6000,
                  filterPassbandWidthHz: 3300,
                  rxBpfBandwidthHz: 3300,
                  rxLpfCutoffHz: 3400,
                  weaverF1Hz: 1600,
                  weaverLpfCutoffHz: 1600,
                })
              }
              className={`w-full px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                params.sourceKind === 'harmonic-pair'
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
              }`}
            >
              Harmonic Pair (1000 Hz + 3000 Hz)
            </button>

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  updateParams({
                    hilbertPhaseErrorDeg: 0,
                    carrierQuadPhaseErrorDeg: 0,
                    iChannelGain: 1.0,
                    qChannelGain: 1.0,
                    weaverIqGainImbalancePct: 0,
                    weaverQuadPhaseErrorDeg: 0,
                    loPhaseErrorDeg: 0,
                    loFreqOffsetHz: 0,
                    noiseRmsV: 0.02,
                    interferenceEnabled: false,
                  })
                }
                className="px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Ideal Sync
              </button>
              <button
                type="button"
                onClick={() =>
                  updateParams({
                    method: 'hilbert',
                    hilbertPhaseErrorDeg: 14,
                    carrierQuadPhaseErrorDeg: -10,
                    qChannelGain: 1.15,
                  })
                }
                className="px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                I/Q Leak
              </button>
              <button
                type="button"
                onClick={() =>
                  updateParams({
                    method: 'filter',
                    filterTopology: 'direct',
                    filterTransitionBwHz: 680,
                    filterOrder: 1,
                    filterStopbandAttenDb: 28,
                  })
                }
                className="px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Poor BPF Skirt
              </button>
              <button
                type="button"
                onClick={() =>
                  updateParams({
                    method: 'hilbert',
                    hilbertPhaseErrorDeg: 0,
                    carrierQuadPhaseErrorDeg: 0,
                    iChannelGain: 1.0,
                    qChannelGain: 1.0,
                    sourceKind: 'harmonic-pair',
                    carrierHz: 6000,
                    filterPassbandWidthHz: 3300,
                    rxBpfBandwidthHz: 3300,
                    rxLpfCutoffHz: 3400,
                    weaverF1Hz: 1600,
                    weaverLpfCutoffHz: 1600,
                    loFreqOffsetHz: 50,
                    loPhaseErrorDeg: 0,
                    noiseRmsV: 0,
                    attenuationDb: 0,
                  })
                }
                className="px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Δf = +50 Hz Shift
              </button>
            </div>
          </div>
        </aside>

        <div className="xl:col-span-9 space-y-5">
          {(activeTab === 'all' || activeTab === 'concept') && (
            <SsbConceptIntro params={effectiveParams} lab={lab} onUpdate={updateParams} />
          )}

          {(activeTab === 'all' || activeTab === 'generation') && (
            <SsbGenerationSection
              params={effectiveParams}
              lab={lab}
              nodeCatalog={nodeCatalog}
              onUpdate={updateParams}
            />
          )}

          {(activeTab === 'all' || activeTab === 'demodulation') && (
            <SsbDemodulationSection
              params={effectiveParams}
              lab={lab}
              nodeCatalog={nodeCatalog}
              onUpdate={updateParams}
              playingTarget={playingTarget}
              onTogglePlay={togglePlay}
            />
          )}

          {(activeTab === 'all' || activeTab === 'comparison') && (
            <SsbComparisonSection params={effectiveParams} lab={lab} />
          )}
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="Single Sideband Suppressed Carrier (SSB-SC)"
      note="Interactive SSB-SC laboratory covering bandwidth halving (2W → W), all three transmitter architectures (Filtering + Low-IF, Phase-Shift Hilbert I/Q, and Weaver 2-Stage Quadrature), Coherent BFO demodulation with phase rotation & additive pitch shifts, and cross-method performance analysis."
      formulas={[
        { label: 'Hilbert Transform', tex: 'H(f)=-j\\,\\text{sgn}(f),\\; B_T=W' },
        {
          label: 'SSB-SC Signal',
          tex: 's_{\\text{SSB}}(t)=\\frac{A_c}{2}[m(t)\\cos\\omega_c t\\mp\\hat{m}(t)\\sin\\omega_c t]',
        },
        {
          label: 'Coherent Output',
          tex: '\\hat{m}_{\\text{rx}}(t)=m(t)\\cos\\phi\\pm\\hat{m}(t)\\sin\\phi',
        },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
