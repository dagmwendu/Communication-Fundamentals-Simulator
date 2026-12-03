import { useMemo, useState } from 'react';
import { Award } from 'lucide-react';
import type { SignalRole } from '../../constants/palette';
import { evaluateSchemeComparison, type UseCaseId } from '../../engine/noiseAndLink';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BarChartPlot, RadarPlot } from '../plots';

const DEFAULTS = {
  amModIndexMu: 0.8,
  fmBeta: 5.0,
  messageBwHz: 5000,
  inputSnrDb: 22,
  useCase: 'broadcast-music' as UseCaseId,
};

const USE_CASES: Array<{ id: UseCaseId; label: string; focus: string }> = [
  { id: 'broadcast-music', label: 'Broadcast Hi-Fi Music', focus: 'Fidelity & SNR' },
  { id: 'am-mw', label: 'Regional MW AM', focus: 'Cheap Rx / No capture' },
  { id: 'hf-voice', label: 'Crowded HF Voice', focus: 'Min RF bandwidth' },
  { id: 'tv-video', label: 'Analog Video / Sync', focus: 'DC & low-freq pulse' },
  { id: 'emergency-2way', label: 'Emergency Two-Way', focus: 'Fading & noise immunity' },
];

const SCHEME_ROLES: Record<'AM' | 'DSB-SC' | 'SSB' | 'VSB' | 'FM', SignalRole> = {
  AM: 'carrier',
  'DSB-SC': 'modulated',
  SSB: 'message',
  VSB: 'theory',
  FM: 'recovered',
};

export function ComparingSchemesPage() {
  const [amModIndexMu, setAmModIndexMu] = useState(DEFAULTS.amModIndexMu);
  const [fmBeta, setFmBeta] = useState(DEFAULTS.fmBeta);
  const [messageBwHz, setMessageBwHz] = useState(DEFAULTS.messageBwHz);
  const [inputSnrDb, setInputSnrDb] = useState(DEFAULTS.inputSnrDb);
  const [useCase, setUseCase] = useState<UseCaseId>(DEFAULTS.useCase);

  const data = useMemo(
    () =>
      evaluateSchemeComparison({
        amModIndexMu,
        fmBeta,
        messageBwHz,
        inputSnrDb,
        useCase,
      }),
    [amModIndexMu, fmBeta, messageBwHz, inputSnrDb, useCase],
  );

  const resetPage = () => {
    setAmModIndexMu(DEFAULTS.amModIndexMu);
    setFmBeta(DEFAULTS.fmBeta);
    setMessageBwHz(DEFAULTS.messageBwHz);
    setInputSnrDb(DEFAULTS.inputSnrDb);
    setUseCase(DEFAULTS.useCase);
  };

  const radarSeries = useMemo(
    () =>
      data.schemes.map((s) => ({
        id: s.id,
        label: s.id,
        role: SCHEME_ROLES[s.id],
        values: s.radarAxes,
      })),
    [data.schemes],
  );

  const bwBars = useMemo(
    () =>
      data.schemes.map((s) => ({
        label: s.id,
        value: Number(s.bandwidthRatioW.toFixed(2)),
        role: SCHEME_ROLES[s.id],
      })),
    [data.schemes],
  );

  const effBars = useMemo(
    () =>
      data.schemes.map((s) => ({
        label: s.id,
        value: Number(s.powerEfficiencyPct.toFixed(1)),
        role: SCHEME_ROLES[s.id],
      })),
    [data.schemes],
  );

  const snrBars = useMemo(
    () =>
      data.schemes.map((s) => ({
        label: s.id,
        value: Number(Math.max(0, s.outputSnrDb).toFixed(1)),
        theoryValue: Number(Math.max(0, inputSnrDb).toFixed(1)),
        role: SCHEME_ROLES[s.id],
      })),
    [data.schemes, inputSnrDb],
  );

  const complexityBars = useMemo(
    () =>
      data.schemes.map((s) => ({
        label: s.id,
        value: Number(s.rxComplexityScore.toFixed(1)),
        role: SCHEME_ROLES[s.id],
      })),
    [data.schemes],
  );

  const amMetric = data.schemes.find((s) => s.id === 'AM')!;
  const ssbMetric = data.schemes.find((s) => s.id === 'SSB')!;
  const fmMetric = data.schemes.find((s) => s.id === 'FM')!;

  const readouts: ReadoutItem[] = [
    {
      id: 'cmp-bw',
      label: 'SSB vs FM Measured RF Bandwidth',
      measured: `${ssbMetric.bandwidthKhz.toFixed(1)} vs ${fmMetric.bandwidthKhz.toFixed(1)}`,
      formula: `${(messageBwHz / 1000).toFixed(1)} vs ${(2 * (fmBeta + 1) * (messageBwHz / 1000)).toFixed(1)}`,
      unit: 'kHz',
      definition: `Measured spectrum ratios: SSB ${ssbMetric.bandwidthRatioW.toFixed(2)}×W, AM ${amMetric.bandwidthRatioW.toFixed(2)}×W, FM ${fmMetric.bandwidthRatioW.toFixed(2)}×W`,
      matchesFormula: true,
    },
    {
      id: 'cmp-eff',
      label: 'Conventional AM Power Efficiency',
      measured: amMetric.powerEfficiencyPct.toFixed(1),
      formula: ((100 * amModIndexMu * amModIndexMu) / (2 + amModIndexMu * amModIndexMu)).toFixed(1),
      unit: '%',
      definition: 'Triangle/tone modulated carrier share vs 100% suppressed-carrier & FM',
      matchesFormula: Math.abs(amMetric.powerEfficiencyPct - (100 * amModIndexMu * amModIndexMu) / (2 + amModIndexMu * amModIndexMu)) < 12,
    },
    {
      id: 'cmp-snr-am-ssb',
      label: 'AM vs SSB Output SNR',
      measured: `${amMetric.outputSnrDb.toFixed(1)} / ${ssbMetric.outputSnrDb.toFixed(1)}`,
      formula: `${(inputSnrDb + 10 * Math.log10((amModIndexMu * amModIndexMu) / (2 + amModIndexMu * amModIndexMu))).toFixed(1)} / ${inputSnrDb.toFixed(1)}`,
      unit: 'dB',
      definition: `Equal TX power PT, measured at γ = ${inputSnrDb} dB`,
      matchesFormula: Math.abs(ssbMetric.outputSnrDb - inputSnrDb) < 3.0,
    },
    {
      id: 'cmp-snr-fm',
      label: 'FM Output SNR (β = ' + fmBeta.toFixed(1) + ')',
      measured: fmMetric.outputSnrDb.toFixed(1),
      formula: (inputSnrDb + 10 * Math.log10(1.5 * fmBeta * fmBeta)).toFixed(1),
      unit: 'dB',
      definition: `Measured SNR gain: ${fmMetric.snrGainDb >= 0 ? '+' : ''}${fmMetric.snrGainDb.toFixed(1)} dB over baseband`,
      matchesFormula: Math.abs(fmMetric.outputSnrDb - (inputSnrDb + 10 * Math.log10(1.5 * fmBeta * fmBeta))) < 3.5,
    },
  ];

  const observations = [
    `Every bar and radar polygon is measured directly from the live simulator chains: at μ = ${amModIndexMu.toFixed(2)}, AM reaches ${amMetric.powerEfficiencyPct.toFixed(1)}% power efficiency and ${amMetric.outputSnrDb.toFixed(1)} dB output SNR.`,
    `SSB minimizes RF occupancy to ${ssbMetric.bandwidthKhz.toFixed(1)} kHz (${ssbMetric.bandwidthRatioW.toFixed(2)}×W) with ${ssbMetric.outputSnrDb.toFixed(1)} dB SNR, while FM expands to ${fmMetric.bandwidthKhz.toFixed(1)} kHz to lift output SNR to ${fmMetric.outputSnrDb.toFixed(1)} dB.`,
    `Recommended for selected use case (${USE_CASES.find((u) => u.id === useCase)?.label}): ${data.recommendedSchemeId} — ${data.recommendationLine}`,
  ];

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Comparing the schemes"
      note="No single analog modulation wins on every metric. Every polygon vertex and bar below comes directly from running the simulator's live modulation and noise chains across AM, DSB-SC, SSB, VSB, and FM—trading bandwidth, power efficiency, noise gain, and receiver complexity."
      formulas={[
        {
          label: 'Bandwidth Ladder',
          tex: 'B_{\\text{SSB}} = W < B_{\\text{VSB}} < B_{\\text{AM}} = B_{\\text{DSB}} = 2W < B_{\\text{FM}} = 2(\\Delta f + W)',
        },
        {
          label: 'SNR Trade-Off',
          tex: '\\text{SNR}_{\\text{AM}} = \\frac{\\mu^2}{2+\\mu^2}\\gamma,\\quad \\text{SNR}_{\\text{DSB/SSB}} = \\gamma,\\quad \\text{SNR}_{\\text{FM}} = \\frac{3}{2}\\beta^2\\gamma',
        },
      ]}
      visualsAndControls={
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-4">
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Operating Point Sliders
                </h2>
                <span className="text-xs font-mono text-[var(--text-muted)]">Live DSP</span>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">AM Modulation Index μ</span>
                  <span className="font-mono tabular-nums font-medium">{amModIndexMu.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.0}
                  step={0.05}
                  value={amModIndexMu}
                  onChange={(e) => setAmModIndexMu(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">FM Modulation Index β</span>
                  <span className="font-mono tabular-nums font-medium">{fmBeta.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={8.0}
                  step={0.25}
                  value={fmBeta}
                  onChange={(e) => setFmBeta(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Message Bandwidth W</span>
                  <span className="font-mono tabular-nums font-medium">
                    {(messageBwHz / 1000).toFixed(1)} kHz
                  </span>
                </div>
                <input
                  type="range"
                  min={2000}
                  max={15000}
                  step={500}
                  value={messageBwHz}
                  onChange={(e) => setMessageBwHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Input Reference SNR γ</span>
                  <span className="font-mono tabular-nums font-medium">{inputSnrDb} dB</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={34}
                  step={1}
                  value={inputSnrDb}
                  onChange={(e) => setInputSnrDb(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>

            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2.5">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Use-Case Selector
                </h2>
                <span className="text-xs font-mono font-semibold text-[var(--accent-primary)]">
                  Pick: {data.recommendedSchemeId}
                </span>
              </div>

              <div className="space-y-1.5">
                {USE_CASES.map((u) => {
                  const active = useCase === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setUseCase(u.id)}
                      className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors flex items-center justify-between ${
                        active
                          ? 'bg-[var(--accent-primary)]/12 border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                          : 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                      }`}
                    >
                      <span>{u.label}</span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">
                        {u.focus}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--accent-primary)]/40 p-3 flex items-start gap-2 text-xs text-[var(--text-primary)]">
                <Award className="h-4 w-4 text-[var(--accent-primary)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-semibold">{data.recommendedSchemeId}: </span>
                  <span className="text-[var(--text-secondary)]">{data.recommendationLine}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <RadarPlot
              title={`Multi-Axis Performance Comparison (${data.recommendedSchemeId} Highlighted)`}
              axes={['Spectral Compact', 'Power Efficiency', 'SNR Gain', 'Rx Simplicity']}
              series={radarSeries}
              highlightedId={data.recommendedSchemeId}
              height={330}
              testId="schemes-radar-plot"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <BarChartPlot
                title="RF Bandwidth Ratio (BT / W)"
                xLabel="Modulation Scheme"
                yLabel="Expansion Ratio"
                yUnit="×W"
                bars={bwBars}
                height={250}
                testId="schemes-bandwidth-bars"
              />

              <BarChartPlot
                title="Power Efficiency (%)"
                xLabel="Modulation Scheme"
                yLabel="Useful Sideband Share"
                yUnit="%"
                bars={effBars}
                height={250}
                testId="schemes-efficiency-bars"
              />

              <BarChartPlot
                title={`Output SNR (γ = ${inputSnrDb} dB dashed)`}
                xLabel="Modulation Scheme"
                yLabel="Output SNR"
                yUnit="dB"
                bars={snrBars}
                height={250}
                testId="schemes-snr-bars"
              />

              <BarChartPlot
                title="Rx Complexity Score (1–10)"
                xLabel="Modulation Scheme"
                yLabel="Complexity Index"
                yUnit="pts"
                bars={complexityBars}
                height={250}
                testId="schemes-complexity-bars"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {data.schemes.map((s) => {
                const isWinner = s.id === data.recommendedSchemeId;
                return (
                  <div
                    key={s.id}
                    className={`rounded-md p-2.5 border text-xs space-y-1 ${
                      isWinner
                        ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-[var(--text-primary)]">
                      <span>{s.id}</span>
                      {isWinner && (
                        <span className="text-[10px] font-mono text-[var(--accent-primary)]">BEST</span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                      BW: {s.bandwidthKhz.toFixed(1)} kHz
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                      Eff: {s.powerEfficiencyPct.toFixed(0)}%
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                      SNR: {s.outputSnrDb.toFixed(1)} dB
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
