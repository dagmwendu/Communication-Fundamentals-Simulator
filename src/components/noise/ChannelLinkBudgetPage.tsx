import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Pause,
  Play,
  Radio,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  evaluateFullChannelLinkBudget,
  explainParameterChange,
  INITIAL_CHANNEL_PARAMS,
  type ChannelLinkBudgetParams,
  type ParameterChangeExplanation,
} from '../../engine/channelLinkBudget';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { MathFormula } from '../MathBlock';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BarChartPlot, LevelDiagramPlot, TheoryCurvePlot } from '../plots';
import { EnvironmentPropagationCanvas } from './linkBudget/EnvironmentPropagationCanvas';
import { FsplPropagationCanvas } from './linkBudget/FsplPropagationCanvas';
import { MultipathCanvas } from './linkBudget/MultipathCanvas';
import { NumericSliderControl } from './linkBudget/NumericSliderControl';
import { ScenarioComparisonWorkspace } from './linkBudget/ScenarioComparisonWorkspace';
import { SensitivityMarginMeter } from './linkBudget/SensitivityMarginMeter';
import { TransmissionChainDiagram } from './linkBudget/TransmissionChainDiagram';
import { WaterfallChartCanvas } from './linkBudget/WaterfallChartCanvas';

interface CollapsibleSubsectionProps {
  id: string;
  numberLabel: string;
  title: string;
  summaryText: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function CollapsibleSubsection({
  id,
  numberLabel,
  title,
  summaryText,
  open,
  onToggle,
  children,
}: CollapsibleSubsectionProps) {
  return (
    <section
      id={id}
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-left bg-[var(--bg-surface-muted)]/60 hover:bg-[var(--bg-surface-muted)] transition-colors border-b border-[var(--border-hairline)]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {open ? (
            <ChevronDown className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
          )}
          <span className="text-xs font-mono font-semibold text-[var(--accent-primary)]">
            {numberLabel}
          </span>
          <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
            {title}
          </h2>
        </div>
        <span className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
          {summaryText}
        </span>
      </button>
      {open && <div className="p-4 sm:p-5 space-y-4">{children}</div>}
    </section>
  );
}

type SectionId =
  | 'sec-overview'
  | 'sec-cables'
  | 'sec-fspl'
  | 'sec-env'
  | 'sec-multipath'
  | 'sec-interference'
  | 'sec-link-budget'
  | 'sec-noise'
  | 'sec-margin'
  | 'sec-compare';

const ALL_SECTION_IDS: SectionId[] = [
  'sec-overview',
  'sec-cables',
  'sec-fspl',
  'sec-env',
  'sec-multipath',
  'sec-interference',
  'sec-link-budget',
  'sec-noise',
  'sec-margin',
  'sec-compare',
];

export function ChannelLinkBudgetPage() {
  const applyLinkBudgetToChains = useSimulatorStore((s) => s.applyLinkBudgetToChains);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [params, setParams] = useState<ChannelLinkBudgetParams>({ ...INITIAL_CHANNEL_PARAMS });
  const [animateChannel, setAnimateChannel] = useState(false);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const [lastExplanation, setLastExplanation] = useState<ParameterChangeExplanation | null>(null);

  const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>({
    'sec-overview': true,
    'sec-cables': true,
    'sec-fspl': true,
    'sec-env': true,
    'sec-multipath': true,
    'sec-interference': true,
    'sec-link-budget': true,
    'sec-noise': true,
    'sec-margin': true,
    'sec-compare': true,
  });

  const data = useMemo(() => evaluateFullChannelLinkBudget(params), [params]);
  const prevEvalRef = useRef(data);

  // Live animation loop when student enables channel variation playback
  useEffect(() => {
    if (!animateChannel) return;
    let lastTs = performance.now();
    let rafId = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setParams((prev) => ({
        ...prev,
        multipathTimeSec: Number(((prev.multipathTimeSec + dt) % 4.0).toFixed(3)),
      }));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [animateChannel]);

  const updateParam = <K extends keyof ChannelLinkBudgetParams>(
    key: K,
    value: ChannelLinkBudgetParams[K],
  ) => {
    setParams((prev) => {
      if (prev[key] === value) return prev;
      const next = { ...prev, [key]: value };
      const prevEval = evaluateFullChannelLinkBudget(prev);
      const nextEval = evaluateFullChannelLinkBudget(next);
      prevEvalRef.current = nextEval;
      if (key !== 'multipathTimeSec' || !animateChannel) {
        setLastExplanation(explainParameterChange(key, prevEval, nextEval));
      }
      return next;
    });
  };

  const toggleSection = (id: SectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setAllSections = (open: boolean) => {
    const next = {} as Record<SectionId, boolean>;
    ALL_SECTION_IDS.forEach((id) => {
      next[id] = open;
    });
    setOpenSections(next);
  };

  const handleLoadParamsFromComparison = (loaded: ChannelLinkBudgetParams) => {
    const prevEval = data;
    const nextEval = evaluateFullChannelLinkBudget(loaded);
    setParams({ ...loaded });
    setLastExplanation({
      key: 'txPowerDbm',
      label: 'Loaded Scenario Configuration',
      unit: '',
      prevValueFormatted: `${prevEval.rxPowerDbm.toFixed(1)} dBm Pr`,
      newValueFormatted: `${nextEval.rxPowerDbm.toFixed(1)} dBm Pr`,
      physicalEffect: 'Loaded a saved comparison scenario configuration into the active simulator controls.',
      equationTex: 'P_r = P_t + G_t + G_r - L_{\\text{total}}',
      deltaRxPowerDb: nextEval.rxPowerDbm - prevEval.rxPowerDbm,
      deltaNoisePlusIntDb:
        nextEval.combinedNoisePlusInterferenceDbm - prevEval.combinedNoisePlusInterferenceDbm,
      deltaSnrDb: nextEval.snrDb - prevEval.snrDb,
      deltaSinrDb: nextEval.sinrDb - prevEval.sinrDb,
      deltaMarginDb: nextEval.linkMarginDb - prevEval.linkMarginDb,
      verdict:
        nextEval.sinrDb - prevEval.sinrDb > 0.01
          ? 'improved'
          : nextEval.sinrDb - prevEval.sinrDb < -0.01
          ? 'degraded'
          : 'neutral',
      summarySentence: `Loaded saved configuration: Pr changed by ${(
        nextEval.rxPowerDbm - prevEval.rxPowerDbm
      ).toFixed(2)} dB and SINR changed by ${(nextEval.sinrDb - prevEval.sinrDb).toFixed(2)} dB.`,
    });
  };

  const handleApply = () => {
    const label = `${params.distanceKm.toFixed(1)} km @ ${params.carrierFreqMhz} MHz (SINR ${data.sinrDb.toFixed(1)} dB)`;
    applyLinkBudgetToChains({
      attenuationDb: data.mappedChainAttenDb,
      noiseRmsV: data.mappedChainNoiseRmsV,
      linkSnrDb: data.sinrDb,
      summaryLabel: label,
    });
    setAppliedBanner(
      `Applied ${data.mappedChainAttenDb.toFixed(1)} dB attenuation & ${data.mappedChainNoiseRmsV.toFixed(
        4,
      )} V noise (preserving ${data.sinrDb.toFixed(1)} dB link SINR) to all demonstration chains.`,
    );
  };

  const resetPage = () => {
    setAnimateChannel(false);
    setParams({ ...INITIAL_CHANNEL_PARAMS });
    setLastExplanation(null);
    setAppliedBanner(null);
  };

  // Chart data memos
  const cableBreakdownBars = useMemo(
    () => [
      { label: 'TX Cbl', value: data.txCableLossDb, role: 'noise' as const },
      { label: 'TX Con', value: params.txConnectorLossDb, role: 'carrier' as const },
      { label: 'Mismatch', value: params.antennaMismatchLossDb, role: 'recovered' as const },
      { label: 'RX Cbl', value: data.rxCableLossDb, role: 'noise' as const },
      { label: 'RX Con', value: params.rxConnectorLossDb, role: 'carrier' as const },
    ],
    [
      data.txCableLossDb,
      data.rxCableLossDb,
      params.txConnectorLossDb,
      params.rxConnectorLossDb,
      params.antennaMismatchLossDb,
    ],
  );

  const envBreakdownBars = useMemo(
    () => [
      { label: 'Atm', value: params.atmosphericLossDb, role: 'message' as const },
      { label: 'Rain', value: params.rainLossDb, role: 'carrier' as const },
      { label: 'Foliage', value: params.vegetationLossDb, role: 'modulated' as const },
      { label: 'Building', value: params.buildingLossDb, role: 'recovered' as const },
      { label: 'Terrain', value: params.terrainLossDb, role: 'noise' as const },
    ],
    [
      params.atmosphericLossDb,
      params.rainLossDb,
      params.vegetationLossDb,
      params.buildingLossDb,
      params.terrainLossDb,
    ],
  );

  const interferenceBars = useMemo(
    () => [
      { label: 'Rx Pr', value: data.rxPowerDbm, role: 'modulated' as const },
      { label: 'Thermal N', value: data.thermalNoiseDbm, role: 'message' as const },
      {
        label: 'Manmade',
        value: params.manmadeNoiseEnabled ? params.manmadeNoiseDbm : -160,
        role: 'carrier' as const,
      },
      {
        label: 'Ext Int',
        value: params.interferenceEnabled ? data.interferenceInstantaneousDbm : -160,
        role: 'recovered' as const,
      },
      { label: 'Total N+I', value: data.combinedNoisePlusInterferenceDbm, role: 'noise' as const },
    ],
    [
      data.rxPowerDbm,
      data.thermalNoiseDbm,
      params.manmadeNoiseEnabled,
      params.manmadeNoiseDbm,
      params.interferenceEnabled,
      data.interferenceInstantaneousDbm,
      data.combinedNoisePlusInterferenceDbm,
    ],
  );

  const yMinLevel = Math.floor(
    (Math.min(
      ...data.waterfallStages.map((s) => s.signalDbm),
      ...data.waterfallStages.map((s) => s.noiseFloorDbm),
    ) -
      10) /
      10,
  ) * 10;
  const yMaxLevel = Math.ceil(
    (Math.max(...data.waterfallStages.map((s) => s.signalDbm)) + 12) / 10,
  ) * 10;

  const readouts: ReadoutItem[] = [
    {
      id: 'fspl',
      label: 'Free-Space Path Loss',
      measured: data.fsplExactDb.toFixed(2),
      formula: data.fsplPracticalDb.toFixed(2),
      unit: 'dB',
      definition: `λ = ${data.wavelengthM.toFixed(3)} m · +${data.doubleDistanceStepDb.toFixed(2)} dB per 2×R`,
      matchesFormula: Math.abs(data.fsplExactDb - data.fsplPracticalDb) < 0.05,
    },
    {
      id: 'prx',
      label: 'Received Power Pr',
      measured: data.rxPowerDbm.toFixed(2),
      formula: (params.txPowerDbm + params.txGainDbi + params.rxGainDbi - data.totalChannelLossDb).toFixed(2),
      unit: 'dBm',
      definition: `Static ${data.rxPowerStaticDbm.toFixed(2)} dBm · Total loss ${data.totalChannelLossDb.toFixed(2)} dB`,
      matchesFormula: true,
    },
    {
      id: 'noise-ni',
      label: 'Combined Noise+Int (N+I)',
      measured: data.combinedNoisePlusInterferenceDbm.toFixed(2),
      formula: data.thermalNoiseDbm.toFixed(2),
      unit: 'dBm',
      definition: `Thermal N = -174 + 10log10(B) + NF (${data.thermalNoiseDbm.toFixed(2)} dBm)`,
      matchesFormula: true,
    },
    {
      id: 'sinr-margin',
      label: 'Link SINR / Margin',
      measured: `${data.sinrDb.toFixed(2)} / ${data.linkMarginDb.toFixed(2)}`,
      formula: `${(data.rxPowerDbm - data.combinedNoisePlusInterferenceDbm).toFixed(2)} / ${(data.rxPowerDbm - params.rxSensitivityDbm).toFixed(2)}`,
      unit: 'dB',
      definition: `Required Pr ≥ ${data.requiredPowerDbm.toFixed(1)} dBm (${data.linkStatus.toUpperCase()})`,
      matchesFormula: true,
    },
  ];

  const observations = [
    `Largest attenuation contributor is ${data.largestLossItem.label} at ${data.largestLossItem.lossDb.toFixed(
      2,
    )} dB (${data.largestLossItem.sharePct.toFixed(1)}% of total positive path losses).`,
    `Coaxial feedlines & interfaces subtract ${data.totalCableAndConnectorLossDb.toFixed(
      2,
    )} dB (${data.txCableLossDb.toFixed(2)} dB TX + ${data.rxCableLossDb.toFixed(
      2,
    )} dB RX + ${data.totalConnectorAndMismatchLossDb.toFixed(2)} dB connectors/mismatch) at α_tx=${data.effectiveTxAlphaDbPerM.toFixed(
      3,
    )} dB/m.`,
    `Combining thermal noise (${data.thermalNoiseDbm.toFixed(
      1,
    )} dBm), manmade noise, and external interference in linear mW yields (N+I) = ${data.combinedNoisePlusInterferenceDbm.toFixed(
      2,
    )} dBm → SNR = ${data.snrDb.toFixed(2)} dB, SINR = ${data.sinrDb.toFixed(
      2,
    )} dB, Link Margin = ${data.linkMarginDb.toFixed(2)} dB.`,
  ];

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Channel and link budget"
      note="Explore how real RF channels attenuate and corrupt signals across feedline cables, free space, atmospheric/terrain obstacles, small-scale multipath fading, large-scale shadowing, and additive noise/interference. Adjust any parameter with sliders or numeric inputs, inspect the full link-budget waterfall, and build custom Scenario A vs Scenario B comparisons."
      formulas={[
        {
          label: 'Link Budget',
          tex: 'P_r = P_t + G_t + G_r - L_{\\text{total}}',
        },
        {
          label: 'FSPL',
          tex: '\\text{FSPL} = 32.44 + 20\\log_{10}(f_{\\text{MHz}}) + 20\\log_{10}(R_{\\text{km}})',
        },
        {
          label: 'Noise',
          tex: 'N = -174 + 10\\log_{10}(B_{\\text{Hz}}) + NF',
        },
      ]}
      visualsAndControls={
        <div className="space-y-4">
          {/* Quick Section Toolbar */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {[
                ['sec-overview', '1. Overview'],
                ['sec-cables', '2. Cables'],
                ['sec-fspl', '3. FSPL'],
                ['sec-env', '4. Env & Terrain'],
                ['sec-multipath', '5. Multipath'],
                ['sec-interference', '6. Interference'],
                ['sec-link-budget', '7. Waterfall'],
                ['sec-noise', '8. Noise/SINR'],
                ['sec-margin', '9. Margin'],
                ['sec-compare', '10. Compare A vs B'],
              ].map(([id, lbl]) => (
                <a
                  key={id}
                  href={`#${id}`}
                  onClick={() => setOpenSections((prev) => ({ ...prev, [id]: true }))}
                  className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors"
                >
                  {lbl}
                </a>
              ))}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setAllSections(true)}
                className="px-2.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
              >
                Expand all
              </button>
              <button
                type="button"
                onClick={() => setAllSections(false)}
                className="px-2.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
              >
                Collapse all
              </button>
            </div>
          </div>

          {/* 1. CHANNEL IMPAIRMENT OVERVIEW + DYNAMIC CAUSE-AND-EFFECT */}
          <CollapsibleSubsection
            id="sec-overview"
            numberLabel="01"
            title="Channel Impairment Overview & Cause-and-Effect"
            summaryText={`Pr = ${data.rxPowerDbm.toFixed(2)} dBm | SINR = ${data.sinrDb.toFixed(2)} dB | Margin = ${data.linkMarginDb.toFixed(2)} dB`}
            open={openSections['sec-overview']}
            onToggle={() => toggleSection('sec-overview')}
          >
            {/* 5 Category Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">A. Cables &amp; Connectors</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  −{data.totalCableAndConnectorLossDb.toFixed(2)} dB
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  TX {data.txCableLossDb.toFixed(1)} + RX {data.rxCableLossDb.toFixed(1)} + Intf{' '}
                  {data.totalConnectorAndMismatchLossDb.toFixed(1)} dB
                </div>
              </div>
              <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">B. Free-Space Path Loss</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  −{data.fsplExactDb.toFixed(2)} dB
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  {params.distanceKm.toFixed(1)} km @ {params.carrierFreqMhz.toFixed(0)} MHz
                </div>
              </div>
              <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">C. Atmospheric &amp; Terrain</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  −{data.environmentalLossDb.toFixed(2)} dB
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Atm, Rain, Foliage, Bldg, Terrain
                </div>
              </div>
              <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">D. Multipath &amp; Shadowing</div>
                <div className="mt-1 text-sm font-bold font-mono tabular-nums whitespace-nowrap text-[var(--text-primary)]">
                  −{params.shadowingLossDb.toFixed(1)} / {data.instantaneousMultipathGainDb >= 0 ? '+' : ''}
                  {data.instantaneousMultipathGainDb.toFixed(2)} dB
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  Shadowing (static) / MP(t) (fading)
                </div>
              </div>
              <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
                <div className="text-[11px] text-[var(--text-muted)]">E. Noise &amp; Interference</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {data.combinedNoisePlusInterferenceDbm.toFixed(2)} dBm
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  SINR {data.sinrDb.toFixed(2)} dB (SNR {data.snrDb.toFixed(2)} dB)
                </div>
              </div>
            </div>

            {/* Section 6 Requirement: Dynamic Cause-and-Effect Explanation */}
            <div className="rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--bg-surface-muted)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                    Understand the Effect of Parameter Changes
                  </h3>
                </div>
                {lastExplanation && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                      lastExplanation.verdict === 'improved'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : lastExplanation.verdict === 'degraded'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        : 'bg-slate-500/15 text-[var(--text-secondary)]'
                    }`}
                  >
                    {lastExplanation.verdict === 'improved' ? (
                      <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : lastExplanation.verdict === 'degraded' ? (
                      <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : null}
                    <span>
                      {lastExplanation.verdict === 'improved'
                        ? 'Link Improved'
                        : lastExplanation.verdict === 'degraded'
                        ? 'Link Degraded'
                        : 'Neutral / Diagnostic Shift'}
                    </span>
                  </span>
                )}
              </div>

              {!lastExplanation ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Adjust any slider or numeric control in the sections below. This panel automatically
                  tracks the exact numerical delta in received power (ΔPr), combined noise-plus-interference
                  (Δ(N+I)), SNR/SINR, and link margin, alongside the governing physical mechanism and equation.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs text-[var(--text-primary)] font-medium">
                    {lastExplanation.summarySentence}
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
                    <div className="lg:col-span-7 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 space-y-2">
                      <div>
                        <span className="font-semibold text-[var(--text-primary)]">Parameter Changed: </span>
                        <span className="font-mono text-[var(--accent-primary)]">
                          {lastExplanation.label}: {lastExplanation.prevValueFormatted} →{' '}
                          {lastExplanation.newValueFormatted}
                        </span>
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--text-primary)]">Physical Effect: </span>
                        <span className="text-[var(--text-secondary)]">{lastExplanation.physicalEffect}</span>
                      </div>
                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">Affected Equation:</span>
                        <span className="px-2 py-1 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
                          <MathFormula tex={lastExplanation.equationTex} />
                        </span>
                      </div>
                    </div>
                    <div className="lg:col-span-5 grid grid-cols-2 gap-2 font-mono tabular-nums">
                      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5">
                        <div className="text-[10px] font-sans text-[var(--text-muted)]">Δ Received Power (Pr)</div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {lastExplanation.deltaRxPowerDb >= 0 ? '+' : ''}
                          {lastExplanation.deltaRxPowerDb.toFixed(2)} dB
                        </div>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5">
                        <div className="text-[10px] font-sans text-[var(--text-muted)]">Δ Noise+Int (N+I)</div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {lastExplanation.deltaNoisePlusIntDb >= 0 ? '+' : ''}
                          {lastExplanation.deltaNoisePlusIntDb.toFixed(2)} dB
                        </div>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5">
                        <div className="text-[10px] font-sans text-[var(--text-muted)]">Δ SNR / Δ SINR</div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {lastExplanation.deltaSnrDb >= 0 ? '+' : ''}
                          {lastExplanation.deltaSnrDb.toFixed(2)} /{' '}
                          {lastExplanation.deltaSinrDb >= 0 ? '+' : ''}
                          {lastExplanation.deltaSinrDb.toFixed(2)} dB
                        </div>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5">
                        <div className="text-[10px] font-sans text-[var(--text-muted)]">Δ Link Margin</div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {lastExplanation.deltaMarginDb >= 0 ? '+' : ''}
                          {lastExplanation.deltaMarginDb.toFixed(2)} dB
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </CollapsibleSubsection>

          {/* 2. CABLE AND CONNECTOR ATTENUATION */}
          <CollapsibleSubsection
            id="sec-cables"
            numberLabel="02"
            title="Cable and Connector Attenuation"
            summaryText={`Total = −${data.totalCableAndConnectorLossDb.toFixed(2)} dB (α_tx = ${data.effectiveTxAlphaDbPerM.toFixed(3)} dB/m @ ${params.carrierFreqMhz.toFixed(0)} MHz)`}
            open={openSections['sec-cables']}
            onToggle={() => toggleSection('sec-cables')}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Controls */}
              <div className="lg:col-span-5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3">
                <div className="space-y-1.5 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Feedline &amp; Interface Controls
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Coaxial cable loss obeys <MathFormula tex="L_{\text{cable}}(\text{dB}) = \alpha(f) \times L" />.
                    As carrier frequency increases, <strong>skin effect</strong> concentrates current into a thinner
                    outer layer (<MathFormula tex="\propto \sqrt{f}" />) and <strong>dielectric loss</strong> grows
                    linearly (<MathFormula tex="\propto f" />), raising attenuation per meter.
                  </div>
                  <label className="flex items-center gap-2 pt-1 text-xs text-[var(--text-primary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={params.cableFreqScalingEnabled}
                      onChange={(e) => updateParam('cableFreqScalingEnabled', e.target.checked)}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span>Scale α with carrier frequency (ref 100 MHz: ×{data.cableFreqScaleFactor.toFixed(2)})</span>
                  </label>
                </div>

                <NumericSliderControl
                  label="TX cable attenuation (α_tx)"
                  subLabel={
                    params.cableFreqScalingEnabled
                      ? `eff ${data.effectiveTxAlphaDbPerM.toFixed(3)}`
                      : undefined
                  }
                  value={params.txCableAttenDbPerM}
                  min={0}
                  max={0.6}
                  step={0.01}
                  decimals={3}
                  unit="dB/m"
                  onChange={(v) => updateParam('txCableAttenDbPerM', v)}
                />

                <NumericSliderControl
                  label="RX cable attenuation (α_rx)"
                  subLabel={
                    params.cableFreqScalingEnabled
                      ? `eff ${data.effectiveRxAlphaDbPerM.toFixed(3)}`
                      : undefined
                  }
                  value={params.rxCableAttenDbPerM}
                  min={0}
                  max={0.6}
                  step={0.01}
                  decimals={3}
                  unit="dB/m"
                  onChange={(v) => updateParam('rxCableAttenDbPerM', v)}
                />

                <NumericSliderControl
                  label="TX cable length (L_tx)"
                  value={params.txCableLengthM}
                  min={0}
                  max={150}
                  step={1}
                  decimals={0}
                  unit="m"
                  onChange={(v) => updateParam('txCableLengthM', v)}
                />

                <NumericSliderControl
                  label="RX cable length (L_rx)"
                  value={params.rxCableLengthM}
                  min={0}
                  max={150}
                  step={1}
                  decimals={0}
                  unit="m"
                  onChange={(v) => updateParam('rxCableLengthM', v)}
                />

                <NumericSliderControl
                  label="TX connector loss"
                  value={params.txConnectorLossDb}
                  min={0}
                  max={6}
                  step={0.1}
                  decimals={2}
                  unit="dB"
                  onChange={(v) => updateParam('txConnectorLossDb', v)}
                />

                <NumericSliderControl
                  label="RX connector loss"
                  value={params.rxConnectorLossDb}
                  min={0}
                  max={6}
                  step={0.1}
                  decimals={2}
                  unit="dB"
                  onChange={(v) => updateParam('rxConnectorLossDb', v)}
                />

                <NumericSliderControl
                  label="Antenna impedance mismatch loss"
                  value={params.antennaMismatchLossDb}
                  min={0}
                  max={10}
                  step={0.1}
                  decimals={2}
                  unit="dB"
                  onChange={(v) => updateParam('antennaMismatchLossDb', v)}
                />

                {/* Stage Power & TX vs RX Cable Comparison Cards */}
                <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">TX Cable vs RX Cable</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.txCableLossDb.toFixed(2)} / {data.rxCableLossDb.toFixed(2)} dB
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Conn + Mismatch</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.totalConnectorAndMismatchLossDb.toFixed(2)} dB
                    </div>
                  </div>
                </div>
              </div>

              {/* Visualizations */}
              <div className="lg:col-span-7 space-y-4">
                <BarChartPlot
                  title="Total Cable, Connector & Mismatch Loss Breakdown"
                  xLabel="Feedline Element"
                  yLabel="Attenuation (dB)"
                  yUnit="dB"
                  bars={cableBreakdownBars}
                  height={230}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TheoryCurvePlot
                    title="Cable Attenuation α(f) vs Carrier Frequency"
                    xLabel="Frequency fc (MHz)"
                    yLabel="Attenuation α (dB/m)"
                    xUnit="MHz"
                    yUnit="dB/m"
                    xRange={[30, 3000]}
                    yRange={[
                      0,
                      Math.max(
                        0.2,
                        Math.ceil(
                          Math.max(...data.cableSweepTxAlphaDbPerM, ...data.cableSweepRxAlphaDbPerM) * 12,
                        ) / 10,
                      ),
                    ]}
                    series={[
                      {
                        label: 'TX α(f)',
                        role: 'message',
                        x: data.cableSweepFreqMhz,
                        y: data.cableSweepTxAlphaDbPerM,
                      },
                      {
                        label: 'RX α(f)',
                        role: 'recovered',
                        x: data.cableSweepFreqMhz,
                        y: data.cableSweepRxAlphaDbPerM,
                        dashed: true,
                      },
                    ]}
                    kneeAnnotation={{
                      x: Math.min(2950, Math.max(40, params.carrierFreqMhz)),
                      y: data.effectiveTxAlphaDbPerM,
                      label: `${params.carrierFreqMhz.toFixed(0)} MHz (${data.effectiveTxAlphaDbPerM.toFixed(3)} dB/m)`,
                    }}
                    height={235}
                  />
                  <TheoryCurvePlot
                    title="Received Power Pr vs Total Cable Length"
                    xLabel="Total Cable Length L_tx + L_rx (m)"
                    yLabel="Received Power Pr (dBm)"
                    xUnit="m"
                    yUnit="dBm"
                    xRange={[0, 200]}
                    yRange={[
                      Math.floor(Math.min(...data.rxPowerVsCableLenDbm, data.rxPowerDbm) / 10) * 10 - 10,
                      Math.ceil(Math.max(...data.rxPowerVsCableLenDbm, data.rxPowerDbm) / 10) * 10 + 10,
                    ]}
                    series={[
                      {
                        label: 'Pr(L_total)',
                        role: 'modulated',
                        x: data.cableSweepLenM,
                        y: data.rxPowerVsCableLenDbm,
                      },
                    ]}
                    kneeAnnotation={{
                      x: Math.min(195, params.txCableLengthM + params.rxCableLengthM),
                      y: data.rxPowerDbm,
                      label: `L=${(params.txCableLengthM + params.rxCableLengthM).toFixed(0)}m (${data.rxPowerDbm.toFixed(1)} dBm)`,
                    }}
                    height={235}
                  />
                </div>
              </div>
            </div>
          </CollapsibleSubsection>

          {/* 3. FREE-SPACE PATH LOSS */}
          <CollapsibleSubsection
            id="sec-fspl"
            numberLabel="03"
            title="Free-Space Path Loss & Antenna Gains"
            summaryText={`FSPL = ${data.fsplExactDb.toFixed(2)} dB | λ = ${data.wavelengthM.toFixed(3)} m | EIRP = ${data.eirpDbm.toFixed(1)} dBm`}
            open={openSections['sec-fspl']}
            onToggle={() => toggleSection('sec-fspl')}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Controls */}
              <div className="lg:col-span-5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="space-y-2 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Propagation Geometry &amp; Antennas
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] leading-relaxed space-y-1">
                    <div>
                      <MathFormula tex="\lambda = \frac{c}{f}" /> &nbsp;·&nbsp;{' '}
                      <MathFormula tex="\text{FSPL} = 20\log_{10}\!\left(\frac{4\pi R}{\lambda}\right)" />
                    </div>
                    <div>
                      Practical: <MathFormula tex="\text{FSPL} = 32.44 + 20\log_{10}(f_{\text{MHz}}) + 20\log_{10}(R_{\text{km}})" />
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Because power spreads spherically over <MathFormula tex="4\pi R^2" />, doubling distance
                      reduces power density by 4×, increasing FSPL by <MathFormula tex="20\log_{10}(2) \approx 6.02\text{ dB}" />.
                    </p>
                  </div>
                </div>

                <NumericSliderControl
                  label="Transmission distance (R)"
                  value={params.distanceKm}
                  min={0.2}
                  max={100}
                  step={0.2}
                  decimals={1}
                  unit="km"
                  onChange={(v) => updateParam('distanceKm', v)}
                  extraAction={
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => updateParam('distanceKm', Math.max(0.2, Number((params.distanceKm / 2).toFixed(2))))}
                        className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]"
                      >
                        ÷2
                      </button>
                      <button
                        type="button"
                        onClick={() => updateParam('distanceKm', Math.min(100, Number((params.distanceKm * 2).toFixed(2))))}
                        className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]"
                      >
                        ×2
                      </button>
                    </div>
                  }
                />

                <NumericSliderControl
                  label="Carrier frequency (fc)"
                  value={params.carrierFreqMhz}
                  min={30}
                  max={3000}
                  step={10}
                  decimals={0}
                  unit="MHz"
                  onChange={(v) => updateParam('carrierFreqMhz', v)}
                />

                <NumericSliderControl
                  label="TX antenna gain (Gt)"
                  value={params.txGainDbi}
                  min={0}
                  max={30}
                  step={0.5}
                  decimals={1}
                  unit="dBi"
                  onChange={(v) => updateParam('txGainDbi', v)}
                />

                <NumericSliderControl
                  label="RX antenna gain (Gr)"
                  value={params.rxGainDbi}
                  min={0}
                  max={30}
                  step={0.5}
                  decimals={1}
                  unit="dBi"
                  onChange={(v) => updateParam('rxGainDbi', v)}
                />

                <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Exact vs Practical FSPL</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.fsplExactDb.toFixed(2)} / {data.fsplPracticalDb.toFixed(2)} dB
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">At 2×R ({(params.distanceKm * 2).toFixed(1)} km)</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.fsplDoubleDistanceDb.toFixed(2)} dB (+{data.doubleDistanceStepDb.toFixed(2)})
                    </div>
                  </div>
                </div>
              </div>

              {/* Visualizations */}
              <div className="lg:col-span-7 space-y-4">
                <FsplPropagationCanvas
                  distanceKm={params.distanceKm}
                  carrierFreqMhz={params.carrierFreqMhz}
                  wavelengthM={data.wavelengthM}
                  txGainDbi={params.txGainDbi}
                  rxGainDbi={params.rxGainDbi}
                  fsplDb={data.fsplExactDb}
                  rxPowerDbm={data.rxPowerDbm}
                  noisePlusIntDbm={data.combinedNoisePlusInterferenceDbm}
                />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TheoryCurvePlot
                    title="FSPL vs Distance (km)"
                    xLabel="Distance R (km)"
                    yLabel="FSPL (dB)"
                    xUnit="km"
                    yUnit="dB"
                    xRange={[0, 100]}
                    yRange={[
                      Math.floor(Math.min(...data.fsplVsDistDb) / 10) * 10,
                      Math.ceil(Math.max(...data.fsplVsDistDb) / 10) * 10 + 5,
                    ]}
                    series={[
                      {
                        label: 'FSPL(R)',
                        role: 'recovered',
                        x: data.fsplSweepDistKm,
                        y: data.fsplVsDistDb,
                      },
                    ]}
                    kneeAnnotation={{
                      x: Math.min(96, Math.max(2, params.distanceKm)),
                      y: data.fsplExactDb,
                      label: `${params.distanceKm.toFixed(1)} km (${data.fsplExactDb.toFixed(1)} dB)`,
                    }}
                    height={225}
                  />
                  <TheoryCurvePlot
                    title="FSPL vs Frequency (MHz)"
                    xLabel="Carrier Frequency fc (MHz)"
                    yLabel="FSPL (dB)"
                    xUnit="MHz"
                    yUnit="dB"
                    xRange={[30, 3000]}
                    yRange={[
                      Math.floor(Math.min(...data.fsplVsFreqDb) / 10) * 10,
                      Math.ceil(Math.max(...data.fsplVsFreqDb) / 10) * 10 + 5,
                    ]}
                    series={[
                      {
                        label: 'FSPL(fc)',
                        role: 'carrier',
                        x: data.fsplSweepFreqMhz,
                        y: data.fsplVsFreqDb,
                      },
                    ]}
                    kneeAnnotation={{
                      x: Math.min(2950, Math.max(40, params.carrierFreqMhz)),
                      y: data.fsplExactDb,
                      label: `${params.carrierFreqMhz.toFixed(0)} MHz (${data.fsplExactDb.toFixed(1)} dB)`,
                    }}
                    height={225}
                  />
                </div>

                <TheoryCurvePlot
                  title="Received Power Pr vs Distance (with Combined N+I Floor)"
                  xLabel="Distance R (km)"
                  yLabel="Power Level (dBm)"
                  xUnit="km"
                  yUnit="dBm"
                  xRange={[0, 100]}
                  yRange={[
                    Math.floor(
                      Math.min(...data.rxPowerVsDistDbm, data.combinedNoisePlusInterferenceDbm) / 10,
                    ) *
                      10 -
                      10,
                    Math.ceil(
                      Math.max(...data.rxPowerVsDistDbm, data.combinedNoisePlusInterferenceDbm) / 10,
                    ) *
                      10 +
                      10,
                  ]}
                  series={[
                    {
                      label: 'Received Pr(R)',
                      role: 'modulated',
                      x: data.fsplSweepDistKm,
                      y: data.rxPowerVsDistDbm,
                    },
                    {
                      label: 'Combined (N+I)',
                      role: 'noise',
                      x: data.fsplSweepDistKm,
                      y: data.noisePlusIntVsDistDbm,
                      dashed: true,
                    },
                  ]}
                  kneeAnnotation={{
                    x: Math.min(96, Math.max(2, params.distanceKm)),
                    y: data.rxPowerDbm,
                    label: `R=${params.distanceKm.toFixed(1)}km (SINR ${data.sinrDb.toFixed(1)} dB)`,
                  }}
                  height={235}
                  testId="link-distance-curve"
                />
              </div>
            </div>
          </CollapsibleSubsection>

          {/* 4. ATMOSPHERIC AND TERRAIN EFFECTS */}
          <CollapsibleSubsection
            id="sec-env"
            numberLabel="04"
            title="Atmospheric and Terrain Effects"
            summaryText={`Environmental Total = −${data.environmentalLossDb.toFixed(2)} dB (Clear Pr ${data.rxPowerWithoutEnvDbm.toFixed(1)} → ${data.rxPowerWithEnvDbm.toFixed(1)} dBm)`}
            open={openSections['sec-env']}
            onToggle={() => toggleSection('sec-env')}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Controls */}
              <div className="lg:col-span-5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3">
                <div className="space-y-1 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Environmental Attenuation Factors
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    <strong>Model assumption:</strong> Each environmental impairment is modeled as an
                    independent, configurable additive dB loss (<MathFormula tex="L_{\text{env}} = \sum L_k" />)
                    representing specific physical mechanisms along the radio path without double-counting
                    large-scale shadowing.
                  </p>
                </div>

                <NumericSliderControl
                  label="Atmospheric absorption (O₂ / H₂O)"
                  value={params.atmosphericLossDb}
                  min={0}
                  max={15}
                  step={0.1}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('atmosphericLossDb', v)}
                />

                <NumericSliderControl
                  label="Rain attenuation (droplet scatter)"
                  value={params.rainLossDb}
                  min={0}
                  max={25}
                  step={0.5}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('rainLossDb', v)}
                />

                <NumericSliderControl
                  label="Vegetation / foliage loss"
                  value={params.vegetationLossDb}
                  min={0}
                  max={25}
                  step={0.5}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('vegetationLossDb', v)}
                />

                <NumericSliderControl
                  label="Building obstruction loss"
                  value={params.buildingLossDb}
                  min={0}
                  max={35}
                  step={0.5}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('buildingLossDb', v)}
                />

                <NumericSliderControl
                  label="Terrain diffraction loss"
                  value={params.terrainLossDb}
                  min={0}
                  max={30}
                  step={0.5}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('terrainLossDb', v)}
                />

                <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Total Env Attenuation</div>
                    <div className="font-semibold text-rose-700 dark:text-rose-400">
                      −{data.environmentalLossDb.toFixed(2)} dB
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Pr (No Env vs With Env)</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.rxPowerWithoutEnvDbm.toFixed(1)} → {data.rxPowerWithEnvDbm.toFixed(1)} dBm
                    </div>
                  </div>
                </div>
              </div>

              {/* Visualizations */}
              <div className="lg:col-span-7 space-y-4">
                <EnvironmentPropagationCanvas
                  atmosphericLossDb={params.atmosphericLossDb}
                  rainLossDb={params.rainLossDb}
                  vegetationLossDb={params.vegetationLossDb}
                  buildingLossDb={params.buildingLossDb}
                  terrainLossDb={params.terrainLossDb}
                  environmentalLossDb={data.environmentalLossDb}
                  rxPowerWithoutEnvDbm={data.rxPowerWithoutEnvDbm}
                  rxPowerWithEnvDbm={data.rxPowerWithEnvDbm}
                />
                <BarChartPlot
                  title="Environmental Attenuation Breakdown (dB)"
                  xLabel="Environmental Factor"
                  yLabel="Loss (dB)"
                  yUnit="dB"
                  bars={envBreakdownBars}
                  height={235}
                />
              </div>
            </div>
          </CollapsibleSubsection>

          {/* 5. MULTIPATH FADING AND SHADOWING */}
          <CollapsibleSubsection
            id="sec-multipath"
            numberLabel="05"
            title="Multipath Fading and Shadowing"
            summaryText={`Shadowing = −${params.shadowingLossDb.toFixed(1)} dB (static) | Multipath(t) = ${data.instantaneousMultipathGainDb >= 0 ? '+' : ''}${data.instantaneousMultipathGainDb.toFixed(2)} dB`}
            open={openSections['sec-multipath']}
            onToggle={() => toggleSection('sec-multipath')}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Controls */}
              <div className="lg:col-span-5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="space-y-1.5 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Large-Scale Shadowing vs Small-Scale Multipath
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    <strong>Shadowing</strong> is a slow, large-scale reduction in local mean power caused by hills or
                    large structures. <strong>Multipath fading</strong> arises from multiple delayed copies (Direct +
                    Ground + Building reflections) summing with time-varying phases:
                    <span className="block mt-1">
                      <MathFormula tex="E_{\text{rx}}(t) = E_0\left(1 + \rho_g e^{-j\phi_g(t)} + \rho_b e^{-j\phi_b(t)}\right)" />
                    </span>
                  </p>
                </div>

                <NumericSliderControl
                  label="Multipath fading severity"
                  subLabel={`ρg=${data.groundReflectionCoeff.toFixed(2)}, ρb=${data.buildingReflectionCoeff.toFixed(2)}`}
                  value={params.multipathSeverity}
                  min={0}
                  max={0.95}
                  step={0.05}
                  decimals={2}
                  unit=""
                  onChange={(v) => updateParam('multipathSeverity', v)}
                />

                <NumericSliderControl
                  label="Shadowing loss (large-scale)"
                  value={params.shadowingLossDb}
                  min={0}
                  max={25}
                  step={0.5}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('shadowingLossDb', v)}
                />

                <NumericSliderControl
                  label="Channel variation rate (f_D)"
                  value={params.channelVariationHz}
                  min={0.1}
                  max={5.0}
                  step={0.1}
                  decimals={1}
                  unit="Hz"
                  onChange={(v) => updateParam('channelVariationHz', v)}
                />

                <NumericSliderControl
                  label="Observation time (t)"
                  value={params.multipathTimeSec}
                  min={0}
                  max={4.0}
                  step={0.05}
                  decimals={2}
                  unit="s"
                  onChange={(v) => updateParam('multipathTimeSec', v)}
                  extraAction={
                    <button
                      type="button"
                      onClick={() => setAnimateChannel((a) => !a)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]"
                    >
                      {animateChannel ? (
                        <>
                          <Pause className="h-3 w-3" aria-hidden="true" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" aria-hidden="true" />
                          <span>Animate</span>
                        </>
                      )}
                    </button>
                  }
                />

                <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Constructive Peak</div>
                    <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                      +{data.multipathMaxConstructiveDb.toFixed(2)} dB ({data.rxPowerMaxPeakDbm.toFixed(1)} dBm)
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Worst Deep Fade</div>
                    <div className="font-semibold text-rose-700 dark:text-rose-400">
                      −{data.multipathMaxDeepFadeDb.toFixed(2)} dB ({data.rxPowerMinFadeDbm.toFixed(1)} dBm)
                    </div>
                  </div>
                </div>
              </div>

              {/* Visualizations */}
              <div className="lg:col-span-7 space-y-4">
                <MultipathCanvas
                  multipathSeverity={params.multipathSeverity}
                  shadowingLossDb={params.shadowingLossDb}
                  channelVariationHz={params.channelVariationHz}
                  multipathTimeSec={params.multipathTimeSec}
                />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TheoryCurvePlot
                    title="Received Signal Strength Pr(t) vs Time (Fading vs Shadowed Mean)"
                    xLabel="Time t (s)"
                    yLabel="Received Power (dBm)"
                    xUnit="s"
                    yUnit="dBm"
                    xRange={[0, 4]}
                    yRange={[
                      Math.floor(Math.min(...data.multipathRxPowerSeriesDbm, data.rxPowerStaticDbm) / 5) * 5 - 5,
                      Math.ceil(Math.max(...data.multipathRxPowerSeriesDbm, data.rxPowerStaticDbm) / 5) * 5 + 5,
                    ]}
                    series={[
                      {
                        label: 'Instantaneous Pr(t)',
                        role: 'modulated',
                        x: data.multipathTimeAxisSec,
                        y: data.multipathRxPowerSeriesDbm,
                      },
                      {
                        label: 'Shadowed Static Pr',
                        role: 'theory',
                        x: data.multipathTimeAxisSec,
                        y: data.multipathStaticSeriesDbm,
                        dashed: true,
                      },
                    ]}
                    kneeAnnotation={{
                      x: params.multipathTimeSec,
                      y: data.rxPowerDbm,
                      label: `t=${params.multipathTimeSec.toFixed(2)}s (${data.rxPowerDbm.toFixed(1)} dBm)`,
                    }}
                    height={235}
                  />

                  <TheoryCurvePlot
                    title="Superposition of Direct + Reflected Waves"
                    xLabel="Time t (s)"
                    yLabel="Normalized Amplitude"
                    xUnit="s"
                    yUnit="V"
                    xRange={[0, 4]}
                    yRange={[-2.2, 2.2]}
                    series={[
                      {
                        label: 'Combined Wave',
                        role: 'modulated',
                        x: data.multipathTimeAxisSec,
                        y: data.multipathCombinedWave,
                      },
                      {
                        label: 'Direct Ray',
                        role: 'message',
                        x: data.multipathTimeAxisSec,
                        y: data.multipathDirectWave,
                        dashed: true,
                      },
                      {
                        label: 'Ground Refl.',
                        role: 'carrier',
                        x: data.multipathTimeAxisSec,
                        y: data.multipathGroundWave,
                        dashed: true,
                      },
                      {
                        label: 'Building Refl.',
                        role: 'recovered',
                        x: data.multipathTimeAxisSec,
                        y: data.multipathBuildingWave,
                        dashed: true,
                      },
                    ]}
                    height={235}
                  />
                </div>
              </div>
            </div>
          </CollapsibleSubsection>

          {/* 6. INTERFERENCE AND MANMADE NOISE */}
          <CollapsibleSubsection
            id="sec-interference"
            numberLabel="06"
            title="Interference and Manmade Noise"
            summaryText={`Combined (N+I) = ${data.combinedNoisePlusInterferenceDbm.toFixed(2)} dBm | SNR = ${data.snrDb.toFixed(2)} dB → SINR = ${data.sinrDb.toFixed(2)} dB`}
            open={openSections['sec-interference']}
            onToggle={() => toggleSection('sec-interference')}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Controls */}
              <div className="lg:col-span-5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="space-y-1.5 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Attenuation vs Additive Noise &amp; Interference
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    <strong>Attenuation</strong> reduces desired signal power <MathFormula tex="P_r" />.{' '}
                    <strong>Noise &amp; interference</strong> add unwanted power in linear units (mW) to raise the
                    effective noise floor:
                    <span className="block mt-1">
                      <MathFormula tex="(N+I)_{\text{dBm}} = 10\log_{10}\!\left(10^{N_{\text{th}}/10} + 10^{N_{\text{mm}}/10} + 10^{I_{\text{ext}}/10}\right)" />
                    </span>
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={params.interferenceEnabled}
                      onChange={(e) => updateParam('interferenceEnabled', e.target.checked)}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span>Include external transmitter interference</span>
                  </label>
                  <NumericSliderControl
                    label="External interference power (I_ext)"
                    value={params.externalInterferenceDbm}
                    min={-150}
                    max={-40}
                    step={1}
                    decimals={1}
                    unit="dBm"
                    onChange={(v) => updateParam('externalInterferenceDbm', v)}
                  />
                </div>

                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={params.manmadeNoiseEnabled}
                      onChange={(e) => updateParam('manmadeNoiseEnabled', e.target.checked)}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span>Include manmade / electrical noise</span>
                  </label>
                  <NumericSliderControl
                    label="Manmade noise power (N_mm)"
                    value={params.manmadeNoiseDbm}
                    min={-150}
                    max={-50}
                    step={1}
                    decimals={1}
                    unit="dBm"
                    onChange={(v) => updateParam('manmadeNoiseDbm', v)}
                  />
                </div>

                <NumericSliderControl
                  label="Interference variation (ΔI)"
                  value={params.interferenceVariationDb}
                  min={0}
                  max={12}
                  step={0.5}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('interferenceVariationDb', v)}
                />

                <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Thermal N vs Total (N+I)</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.thermalNoiseDbm.toFixed(1)} → {data.combinedNoisePlusInterferenceDbm.toFixed(1)} dBm
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">SNR vs SINR</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.snrDb.toFixed(1)} / {data.sinrDb.toFixed(1)} dB
                    </div>
                  </div>
                </div>
              </div>

              {/* Visualizations */}
              <div className="lg:col-span-7 grid grid-cols-1 md:grid-cols-2 gap-4">
                <BarChartPlot
                  title="Signal vs Thermal, Manmade, External Int & Combined (N+I)"
                  xLabel="Power Component"
                  yLabel="Level (dBm)"
                  yUnit="dBm"
                  bars={interferenceBars}
                  height={275}
                />
                <TheoryCurvePlot
                  title="SNR & SINR vs External Interference Power"
                  xLabel="External Interference I_ext (dBm)"
                  yLabel="Quality Metric (dB)"
                  xUnit="dBm"
                  yUnit="dB"
                  xRange={[-150, -50]}
                  yRange={[
                    Math.floor(Math.min(...data.sinrVsIntDb, 0) / 10) * 10 - 10,
                    Math.ceil(Math.max(...data.snrFlatVsIntDb, ...data.sinrVsIntDb) / 10) * 10 + 10,
                  ]}
                  series={[
                    {
                      label: 'SINR(I_ext)',
                      role: 'recovered',
                      x: data.interferenceSweepDbm,
                      y: data.sinrVsIntDb,
                    },
                    {
                      label: 'Thermal SNR (no I)',
                      role: 'theory',
                      x: data.interferenceSweepDbm,
                      y: data.snrFlatVsIntDb,
                      dashed: true,
                    },
                  ]}
                  kneeAnnotation={
                    params.interferenceEnabled
                      ? {
                          x: Math.min(-52, Math.max(-148, params.externalInterferenceDbm)),
                          y: data.sinrDb,
                          label: `I=${params.externalInterferenceDbm.toFixed(0)}dBm (SINR ${data.sinrDb.toFixed(1)} dB)`,
                        }
                      : undefined
                  }
                  height={275}
                />
              </div>
            </div>
          </CollapsibleSubsection>

          {/* 7. COMPLETE POWER LINK BUDGET */}
          <CollapsibleSubsection
            id="sec-link-budget"
            numberLabel="07"
            title="Complete Power Link Budget & Waterfall"
            summaryText={`Pt ${params.txPowerDbm.toFixed(1)} dBm + Gains ${data.totalGainDb.toFixed(1)} dB − Losses ${data.totalChannelLossDb.toFixed(2)} dB = Pr ${data.rxPowerDbm.toFixed(2)} dBm`}
            open={openSections['sec-link-budget']}
            onToggle={() => toggleSection('sec-link-budget')}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* TX Power + Summary + Sync Action */}
              <div className="lg:col-span-4 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <NumericSliderControl
                  label="Transmit power (Pt)"
                  value={params.txPowerDbm}
                  min={0}
                  max={50}
                  step={0.5}
                  decimals={1}
                  unit="dBm"
                  onChange={(v) => updateParam('txPowerDbm', v)}
                />

                <div className="space-y-2 text-xs border-t border-[var(--border-hairline)] pt-3">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Total Antenna Gains (Gt + Gr)</span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      +{data.totalGainDb.toFixed(2)} dB
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Static Channel Losses</span>
                    <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                      −{data.staticChannelLossDb.toFixed(2)} dB
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Multipath Fading(t)</span>
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      {data.instantaneousMultipathGainDb >= 0 ? '+' : ''}
                      {data.instantaneousMultipathGainDb.toFixed(2)} dB
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[var(--border-hairline)] pt-1.5">
                    <span className="font-semibold text-[var(--text-primary)]">Total Channel Loss (Ltotal)</span>
                    <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                      {data.totalChannelLossDb.toFixed(2)} dB
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-semibold text-[var(--text-primary)]">Final Received Power (Pr)</span>
                    <span className="font-mono font-bold text-[var(--accent-primary)]">
                      {data.rxPowerDbm.toFixed(2)} dBm
                    </span>
                  </div>
                </div>

                <div className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 text-xs space-y-1">
                  <div className="text-[11px] text-[var(--text-muted)]">Largest Attenuation Contributor</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {data.largestLossItem.label}
                  </div>
                  <div className="font-mono text-[11px] text-rose-700 dark:text-rose-400">
                    {data.largestLossItem.lossDb.toFixed(2)} dB ({data.largestLossItem.sharePct.toFixed(1)}% of total losses)
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                  <button
                    type="button"
                    onClick={handleApply}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md bg-[var(--accent-primary)] text-white hover:opacity-95 transition-opacity"
                  >
                    <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Apply to demonstration chains</span>
                  </button>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] text-center">
                    Maps to {data.mappedChainAttenDb.toFixed(1)} dB atten &amp; {data.mappedChainNoiseRmsV.toFixed(4)} V noise
                  </div>
                  {(appliedBanner || linkChannelSync) && (
                    <div className="rounded-md bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{appliedBanner ?? `Synced: ${linkChannelSync?.summaryLabel}`}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Waterfall & Level Progression */}
              <div className="lg:col-span-8 space-y-4">
                <WaterfallChartCanvas
                  steps={data.waterfallSteps}
                  rxPowerDbm={data.rxPowerDbm}
                  combinedNoisePlusIntDbm={data.combinedNoisePlusInterferenceDbm}
                  rxSensitivityDbm={params.rxSensitivityDbm}
                  requiredPowerDbm={data.requiredPowerDbm}
                  testId="link-budget-waterfall"
                />
                <LevelDiagramPlot
                  title="Stage-by-Stage Signal Power vs Noise Floor Progression"
                  stages={data.waterfallStages}
                  yRangeDbm={[yMinLevel, yMaxLevel]}
                  height={265}
                />
              </div>
            </div>

            <TransmissionChainDiagram nodes={data.chainNodes} />
          </CollapsibleSubsection>

          {/* 8. RECEIVER NOISE FLOOR AND SNR/SINR */}
          <CollapsibleSubsection
            id="sec-noise"
            numberLabel="08"
            title="Receiver Noise Floor and SNR / SINR"
            summaryText={`N = ${data.thermalNoiseDbm.toFixed(2)} dBm | (N+I) = ${data.combinedNoisePlusInterferenceDbm.toFixed(2)} dBm | SINR = ${data.sinrDb.toFixed(2)} dB`}
            open={openSections['sec-noise']}
            onToggle={() => toggleSection('sec-noise')}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Controls */}
              <div className="lg:col-span-5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="space-y-1 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Thermal &amp; Receiver Front-End Noise
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    <MathFormula tex="N(\text{dBm}) = -174 + 10\log_{10}(B_{\text{Hz}}) + NF" />
                    <span className="block text-[11px] text-[var(--text-muted)] mt-1">
                      Increasing bandwidth by 10× raises thermal noise power by exactly +10.00 dB.
                    </span>
                  </div>
                </div>

                <NumericSliderControl
                  label="Receiver bandwidth (B)"
                  value={params.bandwidthKhz}
                  min={1}
                  max={5000}
                  step={10}
                  decimals={0}
                  unit="kHz"
                  onChange={(v) => updateParam('bandwidthKhz', v)}
                  extraAction={
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => updateParam('bandwidthKhz', Math.max(1, Number((params.bandwidthKhz / 10).toFixed(1))))}
                        className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]"
                      >
                        ÷10
                      </button>
                      <button
                        type="button"
                        onClick={() => updateParam('bandwidthKhz', Math.min(5000, Number((params.bandwidthKhz * 10).toFixed(1))))}
                        className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]"
                      >
                        ×10
                      </button>
                    </div>
                  }
                />

                <NumericSliderControl
                  label="Receiver noise figure (NF)"
                  value={params.rxNoiseFigureDb}
                  min={0.5}
                  max={15}
                  step={0.5}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('rxNoiseFigureDb', v)}
                />

                <NumericSliderControl
                  label="External interference (sync)"
                  value={params.externalInterferenceDbm}
                  min={-150}
                  max={-40}
                  step={1}
                  decimals={1}
                  unit="dBm"
                  onChange={(v) => updateParam('externalInterferenceDbm', v)}
                />

                <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Thermal N</div>
                    <div className="font-semibold text-[var(--text-primary)]">{data.thermalNoiseDbm.toFixed(2)} dBm</div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">Combined (N+I)</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.combinedNoisePlusInterferenceDbm.toFixed(2)} dBm
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">SNR = Pr − N</div>
                    <div className="font-semibold text-[var(--text-primary)]">{data.snrDb.toFixed(2)} dB</div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2 border border-[var(--border-hairline)]">
                    <div className="text-[10px] font-sans text-[var(--text-muted)]">SINR = Pr − (N+I)</div>
                    <div className="font-semibold text-[var(--accent-primary)]">{data.sinrDb.toFixed(2)} dB</div>
                  </div>
                </div>
              </div>

              {/* Plot */}
              <div className="lg:col-span-7">
                <TheoryCurvePlot
                  title="Receiver Noise Power vs Bandwidth (Thermal kTB, kTB+NF, and Combined N+I)"
                  xLabel="Bandwidth B (kHz)"
                  yLabel="Noise Power (dBm)"
                  xUnit="kHz"
                  yUnit="dBm"
                  xRange={[1, 5000]}
                  yRange={[
                    Math.floor(Math.min(...data.thermalNoiseVsBwDbm) / 10) * 10 - 5,
                    Math.ceil(Math.max(...data.combinedNoiseVsBwDbm, ...data.rxNoiseVsBwDbm) / 10) * 10 + 10,
                  ]}
                  series={[
                    {
                      label: 'Combined (N+I)',
                      role: 'noise',
                      x: data.bwSweepKhz,
                      y: data.combinedNoiseVsBwDbm,
                    },
                    {
                      label: 'Rx Thermal (kTB + NF)',
                      role: 'recovered',
                      x: data.bwSweepKhz,
                      y: data.rxNoiseVsBwDbm,
                    },
                    {
                      label: 'Ideal kTB (NF=0)',
                      role: 'theory',
                      x: data.bwSweepKhz,
                      y: data.thermalNoiseVsBwDbm,
                      dashed: true,
                    },
                  ]}
                  kneeAnnotation={{
                    x: Math.min(4900, Math.max(20, params.bandwidthKhz)),
                    y: data.thermalNoiseDbm,
                    label: `B=${params.bandwidthKhz.toFixed(0)}kHz (N=${data.thermalNoiseDbm.toFixed(1)} dBm)`,
                  }}
                  height={295}
                />
              </div>
            </div>
          </CollapsibleSubsection>

          {/* 9. RECEIVER SENSITIVITY AND LINK MARGIN */}
          <CollapsibleSubsection
            id="sec-margin"
            numberLabel="09"
            title="Receiver Sensitivity and Link Margin"
            summaryText={`Margin = ${data.linkMarginDb.toFixed(2)} dB (Required ${params.requiredMarginDb.toFixed(1)} dB) · ${data.linkStatus.toUpperCase()}`}
            open={openSections['sec-margin']}
            onToggle={() => toggleSection('sec-margin')}
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="space-y-1 pb-2 border-b border-[var(--border-hairline)]">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Sensitivity Threshold &amp; Fade Margin
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    <MathFormula tex="\text{Link Margin} = P_r - P_{\text{sens}}" /> &nbsp;·&nbsp; Required:{' '}
                    <MathFormula tex="P_r \ge P_{\text{sens}} + M" />
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                      When <MathFormula tex="P_r" /> falls below <MathFormula tex="P_{\text{sens}} + M" />,
                      unexpected rain fades, multipath nulls, or interference bursts can push the signal below
                      receiver sensitivity, causing packet loss, high bit-error rates, or complete link outage.
                    </p>
                  </div>
                </div>

                <NumericSliderControl
                  label="Receiver sensitivity (Psens)"
                  value={params.rxSensitivityDbm}
                  min={-130}
                  max={-50}
                  step={1}
                  decimals={1}
                  unit="dBm"
                  onChange={(v) => updateParam('rxSensitivityDbm', v)}
                />

                <NumericSliderControl
                  label="Required link margin (M)"
                  value={params.requiredMarginDb}
                  min={0}
                  max={30}
                  step={0.5}
                  decimals={1}
                  unit="dB"
                  onChange={(v) => updateParam('requiredMarginDb', v)}
                />

                {data.linkStatus !== 'reliable' && (
                  <div className="rounded bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>
                      Link margin is insufficient to meet <MathFormula tex="P_{\text{sens}} + M" />. Increase Pt,
                      antenna gains, or shorten distance/cable loss.
                    </span>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7">
                <SensitivityMarginMeter
                  rxPowerDbm={data.rxPowerDbm}
                  rxPowerStaticDbm={data.rxPowerStaticDbm}
                  rxPowerMinFadeDbm={data.rxPowerMinFadeDbm}
                  rxSensitivityDbm={params.rxSensitivityDbm}
                  requiredMarginDb={params.requiredMarginDb}
                  requiredPowerDbm={data.requiredPowerDbm}
                  linkMarginDb={data.linkMarginDb}
                  excessMarginDb={data.excessMarginDb}
                  linkStatus={data.linkStatus}
                  combinedNoisePlusIntDbm={data.combinedNoisePlusInterferenceDbm}
                />
              </div>
            </div>
          </CollapsibleSubsection>

          {/* 10. CUSTOM SCENARIO COMPARISON WORKSPACE */}
          <CollapsibleSubsection
            id="sec-compare"
            numberLabel="10"
            title="Custom Scenario Comparison Workspace (Scenario A vs Scenario B)"
            summaryText="Save custom reference & modified configurations · Single-factor & Multi-factor comparison"
            open={openSections['sec-compare']}
            onToggle={() => toggleSection('sec-compare')}
          >
            <ScenarioComparisonWorkspace
              currentParams={params}
              onLoadParamsToSimulator={handleLoadParamsFromComparison}
            />
          </CollapsibleSubsection>
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
