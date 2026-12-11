import { useMemo, useState } from 'react';
import { ArrowRight, BookmarkPlus, RefreshCw, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { getPlotPalette } from '../../../constants/palette';
import {
  evaluateFullChannelLinkBudget,
  PARAMETER_METADATA,
  type ChannelLinkBudgetEvaluation,
  type ChannelLinkBudgetParams,
} from '../../../engine/channelLinkBudget';
import { PlotFrame } from '../../plots/PlotFrame';
import { TheoryCurvePlot } from '../../plots';
import { drawCartesianFrame, drawLegend, drawMarkersAndCrosshair } from '../../plots/plotCanvasUtils';
import { NumericSliderControl } from './NumericSliderControl';

export interface ScenarioComparisonWorkspaceProps {
  currentParams: ChannelLinkBudgetParams;
  onLoadParamsToSimulator: (params: ChannelLinkBudgetParams) => void;
}

type ComparisonMode = 'single-factor' | 'multi-factor';

interface SingleFactorSpec {
  key: keyof ChannelLinkBudgetParams;
  min: number;
  max: number;
  step: number;
  decimals: number;
}

const SINGLE_FACTOR_SPECS: SingleFactorSpec[] = [
  { key: 'distanceKm', min: 0.2, max: 100, step: 0.2, decimals: 1 },
  { key: 'carrierFreqMhz', min: 30, max: 3000, step: 10, decimals: 0 },
  { key: 'txCableLengthM', min: 0, max: 150, step: 1, decimals: 0 },
  { key: 'rxCableLengthM', min: 0, max: 150, step: 1, decimals: 0 },
  { key: 'txCableAttenDbPerM', min: 0, max: 0.6, step: 0.01, decimals: 3 },
  { key: 'rxCableAttenDbPerM', min: 0, max: 0.6, step: 0.01, decimals: 3 },
  { key: 'txPowerDbm', min: 0, max: 50, step: 0.5, decimals: 1 },
  { key: 'txGainDbi', min: 0, max: 30, step: 0.5, decimals: 1 },
  { key: 'rxGainDbi', min: 0, max: 30, step: 0.5, decimals: 1 },
  { key: 'rainLossDb', min: 0, max: 25, step: 0.5, decimals: 1 },
  { key: 'buildingLossDb', min: 0, max: 35, step: 0.5, decimals: 1 },
  { key: 'vegetationLossDb', min: 0, max: 25, step: 0.5, decimals: 1 },
  { key: 'terrainLossDb', min: 0, max: 30, step: 0.5, decimals: 1 },
  { key: 'atmosphericLossDb', min: 0, max: 15, step: 0.1, decimals: 1 },
  { key: 'multipathSeverity', min: 0, max: 0.95, step: 0.05, decimals: 2 },
  { key: 'shadowingLossDb', min: 0, max: 25, step: 0.5, decimals: 1 },
  { key: 'externalInterferenceDbm', min: -150, max: -40, step: 1, decimals: 1 },
  { key: 'manmadeNoiseDbm', min: -150, max: -50, step: 1, decimals: 1 },
  { key: 'bandwidthKhz', min: 1, max: 5000, step: 10, decimals: 0 },
  { key: 'rxNoiseFigureDb', min: 0.5, max: 15, step: 0.5, decimals: 1 },
  { key: 'rxSensitivityDbm', min: -130, max: -50, step: 1, decimals: 1 },
];

function DualScenarioBarChart({
  evalA,
  evalB,
}: {
  evalA: ChannelLinkBudgetEvaluation;
  evalB: ChannelLinkBudgetEvaluation;
}) {
  const categories = useMemo(
    () => [
      { label: 'Cables', a: evalA.totalCableAndConnectorLossDb, b: evalB.totalCableAndConnectorLossDb },
      { label: 'FSPL', a: evalA.fsplExactDb, b: evalB.fsplExactDb },
      { label: 'Env', a: evalA.environmentalLossDb, b: evalB.environmentalLossDb },
      { label: 'Shadow', a: evalA.params.shadowingLossDb, b: evalB.params.shadowingLossDb },
      { label: 'Total L', a: evalA.totalChannelLossDb, b: evalB.totalChannelLossDb },
      { label: 'SINR', a: evalA.sinrDb, b: evalB.sinrDb },
      { label: 'Margin', a: evalA.linkMarginDb, b: evalB.linkMarginDb },
    ],
    [evalA, evalB],
  );

  const { yMin, yMax } = useMemo(() => {
    const vals = categories.flatMap((c) => [c.a, c.b, 0]);
    return {
      yMin: Math.floor((Math.min(...vals) - 5) / 10) * 10,
      yMax: Math.ceil((Math.max(...vals) + 10) / 10) * 10,
    };
  }, [categories]);

  return (
    <PlotFrame
      title="Scenario A vs Scenario B: Losses, SINR & Link Margin (dB)"
      xLabel="Metric"
      yLabel="Value (dB)"
      xUnit="cat"
      yUnit="dB"
      height={270}
      showLegend={true}
      animate={false}
      defaultViewport={{
        xMin: -0.6,
        xMax: categories.length - 0.4,
        yMin,
        yMax,
      }}
      renderCanvas={({ ctx2d, width, height: h, margin, viewport, markers, hover, theme, showLegend: leg }) => {
        const palette = getPlotPalette(theme);
        const { plotW, plotH, toPx, toPy } = drawCartesianFrame(
          ctx2d,
          width,
          h,
          margin,
          viewport,
          palette,
          'Metric',
          'Value (dB)',
          'Scenario A vs Scenario B',
          { hideXTicks: true },
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        const groupW = plotW / Math.max(1, categories.length);
        const barW = Math.max(8, Math.min(20, groupW * 0.32));
        const baseY = toPy(0);

        categories.forEach((cat, idx) => {
          const cx = toPx(idx);
          const ya = toPy(cat.a);
          const yb = toPy(cat.b);

          ctx2d.fillStyle = palette.message;
          ctx2d.fillRect(cx - barW - 1.5, Math.min(ya, baseY), barW, Math.max(1.5, Math.abs(baseY - ya)));

          ctx2d.fillStyle = palette.recovered;
          ctx2d.fillRect(cx + 1.5, Math.min(yb, baseY), barW, Math.max(1.5, Math.abs(baseY - yb)));
        });

        ctx2d.restore();

        ctx2d.fillStyle = palette.mutedText;
        ctx2d.font = '500 10px "IBM Plex Mono", monospace';
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'top';
        categories.forEach((cat, idx) => {
          ctx2d.fillText(cat.label, toPx(idx), margin.top + plotH + 6);
        });

        if (leg) {
          drawLegend(
            ctx2d,
            [
              { label: 'Scenario A (Ref)', color: palette.message },
              { label: 'Scenario B (Mod)', color: palette.recovered },
            ],
            margin.left + plotW - 8,
            margin.top + 8,
            palette,
          );
        }

        drawMarkersAndCrosshair(
          ctx2d,
          margin,
          plotW,
          plotH,
          toPx,
          toPy,
          markers,
          hover,
          'cat',
          'dB',
          palette,
        );
      }}
    />
  );
}

export function ScenarioComparisonWorkspace({
  currentParams,
  onLoadParamsToSimulator,
}: ScenarioComparisonWorkspaceProps) {
  const [scenarioA, setScenarioA] = useState<ChannelLinkBudgetParams | null>(null);
  const [scenarioB, setScenarioB] = useState<ChannelLinkBudgetParams | null>(null);
  const [mode, setMode] = useState<ComparisonMode>('single-factor');
  const [singleFactorKey, setSingleFactorKey] = useState<keyof ChannelLinkBudgetParams>('distanceKm');
  const [singleFactorValue, setSingleFactorValue] = useState<number>(currentParams.distanceKm);

  const handleSaveA = () => {
    const snap = { ...currentParams };
    setScenarioA(snap);
    const val = snap[singleFactorKey];
    if (typeof val === 'number') setSingleFactorValue(val);
  };

  const handleSaveB = () => {
    setScenarioB({ ...currentParams });
  };

  const handleSelectSingleFactor = (key: keyof ChannelLinkBudgetParams) => {
    setSingleFactorKey(key);
    const base = scenarioA ?? currentParams;
    const val = base[key];
    if (typeof val === 'number') {
      setSingleFactorValue(val);
    }
  };

  const effectiveBParams: ChannelLinkBudgetParams | null = useMemo(() => {
    if (mode === 'single-factor') {
      if (!scenarioA) return null;
      return {
        ...scenarioA,
        [singleFactorKey]: singleFactorValue,
      };
    }
    return scenarioB;
  }, [mode, scenarioA, scenarioB, singleFactorKey, singleFactorValue]);

  const evalA = useMemo(
    () => (scenarioA ? evaluateFullChannelLinkBudget(scenarioA) : null),
    [scenarioA],
  );
  const evalB = useMemo(
    () => (effectiveBParams ? evaluateFullChannelLinkBudget(effectiveBParams) : null),
    [effectiveBParams],
  );

  const changedInputs = useMemo(() => {
    if (!scenarioA || !effectiveBParams) return [];
    const keys = Object.keys(PARAMETER_METADATA) as Array<keyof ChannelLinkBudgetParams>;
    return keys
      .filter((k) => {
        const a = scenarioA[k];
        const b = effectiveBParams[k];
        if (typeof a === 'number' && typeof b === 'number') {
          return Math.abs(a - b) > 1e-6;
        }
        return a !== b;
      })
      .map((k) => ({
        key: k,
        label: PARAMETER_METADATA[k].label,
        valA: PARAMETER_METADATA[k].format(scenarioA[k]),
        valB: PARAMETER_METADATA[k].format(effectiveBParams[k]),
      }));
  }, [scenarioA, effectiveBParams]);

  const singleSpec =
    SINGLE_FACTOR_SPECS.find((s) => s.key === singleFactorKey) ?? SINGLE_FACTOR_SPECS[0];

  const comparisonRows = useMemo(() => {
    if (!evalA || !evalB) return [];
    const fmt = (v: number, unit: string) => `${v.toFixed(2)} ${unit}`;
    const delta = (a: number, b: number, unit: string) => {
      const d = b - a;
      return `${d >= 0 ? '+' : ''}${d.toFixed(2)} ${unit}`;
    };
    return [
      {
        label: 'Cable & Connector Loss',
        a: fmt(evalA.totalCableAndConnectorLossDb, 'dB'),
        b: fmt(evalB.totalCableAndConnectorLossDb, 'dB'),
        diff: delta(evalA.totalCableAndConnectorLossDb, evalB.totalCableAndConnectorLossDb, 'dB'),
        better: evalB.totalCableAndConnectorLossDb < evalA.totalCableAndConnectorLossDb,
        worse: evalB.totalCableAndConnectorLossDb > evalA.totalCableAndConnectorLossDb,
      },
      {
        label: 'Free-Space Path Loss',
        a: fmt(evalA.fsplExactDb, 'dB'),
        b: fmt(evalB.fsplExactDb, 'dB'),
        diff: delta(evalA.fsplExactDb, evalB.fsplExactDb, 'dB'),
        better: evalB.fsplExactDb < evalA.fsplExactDb,
        worse: evalB.fsplExactDb > evalA.fsplExactDb,
      },
      {
        label: 'Environmental Losses',
        a: fmt(evalA.environmentalLossDb, 'dB'),
        b: fmt(evalB.environmentalLossDb, 'dB'),
        diff: delta(evalA.environmentalLossDb, evalB.environmentalLossDb, 'dB'),
        better: evalB.environmentalLossDb < evalA.environmentalLossDb,
        worse: evalB.environmentalLossDb > evalA.environmentalLossDb,
      },
      {
        label: 'Multipath Fading Loss(t)',
        a: fmt(evalA.instantaneousMultipathLossDb, 'dB'),
        b: fmt(evalB.instantaneousMultipathLossDb, 'dB'),
        diff: delta(evalA.instantaneousMultipathLossDb, evalB.instantaneousMultipathLossDb, 'dB'),
        better: evalB.instantaneousMultipathLossDb < evalA.instantaneousMultipathLossDb,
        worse: evalB.instantaneousMultipathLossDb > evalA.instantaneousMultipathLossDb,
      },
      {
        label: 'Shadowing Loss',
        a: fmt(evalA.params.shadowingLossDb, 'dB'),
        b: fmt(evalB.params.shadowingLossDb, 'dB'),
        diff: delta(evalA.params.shadowingLossDb, evalB.params.shadowingLossDb, 'dB'),
        better: evalB.params.shadowingLossDb < evalA.params.shadowingLossDb,
        worse: evalB.params.shadowingLossDb > evalA.params.shadowingLossDb,
      },
      {
        label: 'External + Manmade N+I',
        a: fmt(evalA.combinedNoisePlusInterferenceDbm, 'dBm'),
        b: fmt(evalB.combinedNoisePlusInterferenceDbm, 'dBm'),
        diff: delta(evalA.combinedNoisePlusInterferenceDbm, evalB.combinedNoisePlusInterferenceDbm, 'dB'),
        better: evalB.combinedNoisePlusInterferenceDbm < evalA.combinedNoisePlusInterferenceDbm,
        worse: evalB.combinedNoisePlusInterferenceDbm > evalA.combinedNoisePlusInterferenceDbm,
      },
      {
        label: 'Total Channel Loss',
        a: fmt(evalA.totalChannelLossDb, 'dB'),
        b: fmt(evalB.totalChannelLossDb, 'dB'),
        diff: delta(evalA.totalChannelLossDb, evalB.totalChannelLossDb, 'dB'),
        better: evalB.totalChannelLossDb < evalA.totalChannelLossDb,
        worse: evalB.totalChannelLossDb > evalA.totalChannelLossDb,
      },
      {
        label: 'Received Power (Pr)',
        a: fmt(evalA.rxPowerDbm, 'dBm'),
        b: fmt(evalB.rxPowerDbm, 'dBm'),
        diff: delta(evalA.rxPowerDbm, evalB.rxPowerDbm, 'dB'),
        better: evalB.rxPowerDbm > evalA.rxPowerDbm,
        worse: evalB.rxPowerDbm < evalA.rxPowerDbm,
      },
      {
        label: 'Thermal Noise Floor (N)',
        a: fmt(evalA.thermalNoiseDbm, 'dBm'),
        b: fmt(evalB.thermalNoiseDbm, 'dBm'),
        diff: delta(evalA.thermalNoiseDbm, evalB.thermalNoiseDbm, 'dB'),
        better: evalB.thermalNoiseDbm < evalA.thermalNoiseDbm,
        worse: evalB.thermalNoiseDbm > evalA.thermalNoiseDbm,
      },
      {
        label: 'Pre-Detection SNR',
        a: fmt(evalA.snrDb, 'dB'),
        b: fmt(evalB.snrDb, 'dB'),
        diff: delta(evalA.snrDb, evalB.snrDb, 'dB'),
        better: evalB.snrDb > evalA.snrDb,
        worse: evalB.snrDb < evalA.snrDb,
      },
      {
        label: 'Pre-Detection SINR',
        a: fmt(evalA.sinrDb, 'dB'),
        b: fmt(evalB.sinrDb, 'dB'),
        diff: delta(evalA.sinrDb, evalB.sinrDb, 'dB'),
        better: evalB.sinrDb > evalA.sinrDb,
        worse: evalB.sinrDb < evalA.sinrDb,
      },
      {
        label: 'Link Margin (Pr − Psens)',
        a: fmt(evalA.linkMarginDb, 'dB'),
        b: fmt(evalB.linkMarginDb, 'dB'),
        diff: delta(evalA.linkMarginDb, evalB.linkMarginDb, 'dB'),
        better: evalB.linkMarginDb > evalA.linkMarginDb,
        worse: evalB.linkMarginDb < evalA.linkMarginDb,
      },
    ];
  }, [evalA, evalB]);

  const stageIndices = useMemo(
    () => (evalA ? evalA.chainNodes.map((_, i) => i) : []),
    [evalA],
  );
  const stagePowersA = useMemo(
    () => (evalA ? evalA.chainNodes.map((n) => n.powerDbm) : []),
    [evalA],
  );
  const stagePowersB = useMemo(
    () => (evalB ? evalB.chainNodes.map((n) => n.powerDbm) : []),
    [evalB],
  );

  return (
    <div className="space-y-4">
      {/* Mode Switcher & Scenario Snapshot Controls */}
      <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wide">
              Comparison Mode
            </h4>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Build your own reference and modified channel conditions using the simulator controls—no fixed presets.
            </p>
          </div>
          <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setMode('single-factor')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                mode === 'single-factor'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Mode 1: Single-Factor
            </button>
            <button
              type="button"
              onClick={() => setMode('multi-factor')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                mode === 'multi-factor'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Mode 2: Multiple-Factor
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Scenario A Card */}
          <div className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Scenario A: Reference Condition
              </span>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                {evalA ? `Pr = ${evalA.rxPowerDbm.toFixed(1)} dBm` : 'Not saved yet'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSaveA}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[var(--accent-primary)] text-white hover:opacity-95"
              >
                {scenarioA ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Update Scenario A</span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Current as Scenario A</span>
                  </>
                )}
              </button>
              {scenarioA && (
                <>
                  <button
                    type="button"
                    onClick={() => onLoadParamsToSimulator(scenarioA)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    Load A to Sliders
                  </button>
                  <button
                    type="button"
                    onClick={() => setScenarioA(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Reset A</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Scenario B Card */}
          <div className="rounded-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Scenario B: Modified Condition
              </span>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                {evalB ? `Pr = ${evalB.rxPowerDbm.toFixed(1)} dBm` : 'Not configured'}
              </span>
            </div>

            {mode === 'multi-factor' ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSaveB}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[var(--accent-primary)] text-white hover:opacity-95"
                >
                  {scenarioB ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Update Scenario B</span>
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Save Current as Scenario B</span>
                    </>
                  )}
                </button>
                {scenarioB && (
                  <>
                    <button
                      type="button"
                      onClick={() => onLoadParamsToSimulator(scenarioB)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                    >
                      Load B to Sliders
                    </button>
                    <button
                      type="button"
                      onClick={() => setScenarioB(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)]"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Reset B</span>
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
                  <select
                    value={singleFactorKey}
                    onChange={(e) =>
                      handleSelectSingleFactor(e.target.value as keyof ChannelLinkBudgetParams)
                    }
                    aria-label="Select single parameter to compare"
                    className="flex-1 px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)]"
                  >
                    {SINGLE_FACTOR_SPECS.map((spec) => (
                      <option key={spec.key} value={spec.key}>
                        {PARAMETER_METADATA[spec.key].label}
                      </option>
                    ))}
                  </select>
                </div>
                {scenarioA ? (
                  <NumericSliderControl
                    label={`Scenario B ${PARAMETER_METADATA[singleFactorKey].label}`}
                    value={singleFactorValue}
                    min={singleSpec.min}
                    max={singleSpec.max}
                    step={singleSpec.step}
                    decimals={singleSpec.decimals}
                    unit={PARAMETER_METADATA[singleFactorKey].unit}
                    onChange={setSingleFactorValue}
                  />
                ) : (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Save Scenario A first so all other parameters stay locked identically while you isolate one factor.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Empty guidance if A or B missing */}
      {(!evalA || !evalB) && (
        <div className="rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-center space-y-1.5">
          <div className="text-sm font-medium text-[var(--text-primary)]">
            {!evalA
              ? 'Save Scenario A from your current slider settings to start a custom comparison'
              : 'Now adjust any parameters in the simulator above and click "Save Current as Scenario B"'}
          </div>
          <p className="text-xs text-[var(--text-secondary)] max-w-xl mx-auto">
            {mode === 'single-factor'
              ? 'In Single-Factor mode, saving Scenario A immediately lets you vary one parameter at a time for Scenario B while holding all other parameters fixed.'
              : 'In Multiple-Factor mode, save any two custom parameter configurations as Scenario A and Scenario B to inspect their combined impact.'}
          </p>
        </div>
      )}

      {/* Full Comparison View */}
      {evalA && evalB && (
        <div className="space-y-4">
          {/* Changed Parameters Highlight Strip */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                Parameters Changed Between Scenario A and Scenario B ({changedInputs.length})
              </h4>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                {mode === 'single-factor' ? 'Single-Factor Isolation' : 'Multi-Factor Combination'}
              </span>
            </div>
            {changedInputs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Scenario A and Scenario B currently have identical parameters. Adjust{' '}
                {mode === 'single-factor'
                  ? 'the isolated Scenario B parameter slider above'
                  : 'the simulator controls and click Update Scenario B'}{' '}
                to observe numerical and graphical differences.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {changedInputs.map((item) => (
                  <div
                    key={item.key}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--accent-primary)]/40 bg-[var(--bg-surface-muted)] text-xs font-mono"
                  >
                    <span className="font-sans font-medium text-[var(--text-primary)]">
                      {item.label}:
                    </span>
                    <span className="text-[var(--text-muted)]">{item.valA}</span>
                    <ArrowRight className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span className="font-semibold text-[var(--text-primary)]">{item.valB}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Factor Contribution Summary */}
            {changedInputs.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded bg-[var(--bg-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--text-muted)]">Δ Cable &amp; Conn. Loss</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {(evalB.totalCableAndConnectorLossDb - evalA.totalCableAndConnectorLossDb) >= 0 ? '+' : ''}
                    {(evalB.totalCableAndConnectorLossDb - evalA.totalCableAndConnectorLossDb).toFixed(2)} dB
                  </div>
                </div>
                <div className="rounded bg-[var(--bg-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--text-muted)]">Δ FSPL + Env + Shadow</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {((evalB.fsplExactDb + evalB.environmentalLossDb + evalB.params.shadowingLossDb) -
                      (evalA.fsplExactDb + evalA.environmentalLossDb + evalA.params.shadowingLossDb)) >= 0
                      ? '+'
                      : ''}
                    {(
                      evalB.fsplExactDb +
                      evalB.environmentalLossDb +
                      evalB.params.shadowingLossDb -
                      (evalA.fsplExactDb + evalA.environmentalLossDb + evalA.params.shadowingLossDb)
                    ).toFixed(2)}{' '}
                    dB
                  </div>
                </div>
                <div className="rounded bg-[var(--bg-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--text-muted)]">Δ Received Power (Pr)</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {(evalB.rxPowerDbm - evalA.rxPowerDbm) >= 0 ? '+' : ''}
                    {(evalB.rxPowerDbm - evalA.rxPowerDbm).toFixed(2)} dB
                  </div>
                </div>
                <div className="rounded bg-[var(--bg-surface-muted)] p-2">
                  <div className="text-[11px] text-[var(--text-muted)]">Δ SINR / Link Margin</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {(evalB.sinrDb - evalA.sinrDb) >= 0 ? '+' : ''}
                    {(evalB.sinrDb - evalA.sinrDb).toFixed(2)} dB /{' '}
                    {(evalB.linkMarginDb - evalA.linkMarginDb) >= 0 ? '+' : ''}
                    {(evalB.linkMarginDb - evalA.linkMarginDb).toFixed(2)} dB
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Side-by-Side Numerical Comparison Table */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between">
              <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                Side-by-Side Calculated Link Metrics
              </h4>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">Δ = Scenario B − Scenario A</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Metric</th>
                    <th className="text-right px-4 py-2 font-medium">Scenario A (Reference)</th>
                    <th className="text-right px-4 py-2 font-medium">Scenario B (Modified)</th>
                    <th className="text-right px-4 py-2 font-medium">Numerical Difference (Δ)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {comparisonRows.map((row) => (
                    <tr key={row.label} className="hover:bg-[var(--bg-surface-muted)]/50">
                      <td className="px-4 py-2 font-medium text-[var(--text-primary)]">{row.label}</td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        {row.a}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-[var(--text-primary)] font-semibold">
                        {row.b}
                      </td>
                      <td
                        className={`px-4 py-2 text-right font-mono tabular-nums font-semibold ${
                          row.better
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : row.worse
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {row.diff}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Overlaid Comparison Graphs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TheoryCurvePlot
              title="Overlaid Received Power Pr vs Distance (Scenario A vs B)"
              xLabel="Distance R (km)"
              yLabel="Power Level (dBm)"
              xUnit="km"
              yUnit="dBm"
              xRange={[0, 100]}
              yRange={[
                Math.floor(
                  Math.min(
                    ...evalA.rxPowerVsDistDbm,
                    ...evalB.rxPowerVsDistDbm,
                    evalA.combinedNoisePlusInterferenceDbm,
                    evalB.combinedNoisePlusInterferenceDbm,
                  ) / 10,
                ) *
                  10 -
                  10,
                Math.ceil(
                  Math.max(...evalA.rxPowerVsDistDbm, ...evalB.rxPowerVsDistDbm) / 10,
                ) *
                  10 +
                  10,
              ]}
              series={[
                {
                  label: 'Scenario A Pr(R)',
                  role: 'message',
                  x: evalA.fsplSweepDistKm,
                  y: evalA.rxPowerVsDistDbm,
                },
                {
                  label: 'Scenario B Pr(R)',
                  role: 'recovered',
                  x: evalB.fsplSweepDistKm,
                  y: evalB.rxPowerVsDistDbm,
                },
                {
                  label: 'Scenario A (N+I)',
                  role: 'theory',
                  x: evalA.fsplSweepDistKm,
                  y: evalA.noisePlusIntVsDistDbm,
                  dashed: true,
                },
                {
                  label: 'Scenario B (N+I)',
                  role: 'noise',
                  x: evalB.fsplSweepDistKm,
                  y: evalB.noisePlusIntVsDistDbm,
                  dashed: true,
                },
              ]}
              height={270}
            />

            <TheoryCurvePlot
              title="Overlaid Stage-by-Stage Power Flow (TX → RX)"
              xLabel="Chain Stage Index (0=TX, 8=RX)"
              yLabel="Stage Power (dBm)"
              xUnit="stage"
              yUnit="dBm"
              xRange={[0, 8]}
              yRange={[
                Math.floor(Math.min(...stagePowersA, ...stagePowersB) / 10) * 10 - 10,
                Math.ceil(Math.max(...stagePowersA, ...stagePowersB) / 10) * 10 + 10,
              ]}
              series={[
                {
                  label: 'Scenario A Stage Power',
                  role: 'message',
                  x: stageIndices,
                  y: stagePowersA,
                },
                {
                  label: 'Scenario B Stage Power',
                  role: 'recovered',
                  x: stageIndices,
                  y: stagePowersB,
                },
              ]}
              height={270}
            />
          </div>

          <DualScenarioBarChart evalA={evalA} evalB={evalB} />
        </div>
      )}
    </div>
  );
}
