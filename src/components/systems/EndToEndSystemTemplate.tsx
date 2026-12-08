import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Layers,
  Pause,
  Play,
  Radio,
  RotateCcw,
  SkipBack,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import type {
  EndToEndStageData,
  EndToEndSystemResult,
  TypicalParamBadge,
} from '../../engine/endToEndShared';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { MathFormula } from '../MathBlock';
import {
  BarChartPlot,
  type BarDatum,
  IQPlot,
  LevelDiagramPlot,
  OriginalVsRecoveredPlot,
  PolarPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../plots';
import { ScanlinePlot } from '../whole/ScanlinePlot';
import { TvPictureComparisonPanel } from './TvPictureComparisonPanel';
import { useEndToEndAudio } from './useEndToEndAudio';

export interface EndToEndSystemTemplateProps {
  systemLabel: string;
  overview: string;
  realLifePurpose: string;
  whyModulationNeeded: string;
  typicalBadges: TypicalParamBadge[];
  regionalPresetSlot?: ReactNode;
  controlsSlot: ReactNode;
  followSignalTone: boolean;
  onToggleFollowSignal: (next: boolean) => void;
  onResetDefaults: () => void;
  result: EndToEndSystemResult;
  extraComparisonSlot?: ReactNode;
  extraComparisonMetrics?: Array<{ label: string; value: string; unit?: string }>;
}

const SECTION_STYLE: Record<EndToEndStageData['section'], { label: string; badgeClass: string }> = {
  source: {
    label: 'Source',
    badgeClass: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  },
  transmitter: {
    label: 'Transmitter',
    badgeClass: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  },
  channel: {
    label: 'Channel',
    badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  receiver: {
    label: 'Receiver',
    badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  destination: {
    label: 'Destination',
    badgeClass: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30',
  },
};

function buildSparklinePoints(
  arr: Float32Array,
  startIdx: number,
  count: number,
  width = 220,
  height = 54,
  symmetricZero = true,
): string {
  const end = Math.min(arr.length, startIdx + Math.max(8, count));
  const len = Math.max(2, end - startIdx);
  const outCount = Math.min(96, len);
  let minV = symmetricZero ? 0 : Infinity;
  let maxV = symmetricZero ? 0 : -Infinity;
  for (let k = 0; k < outCount; k++) {
    const idx = startIdx + Math.floor((k / (outCount - 1)) * (len - 1));
    const v = Number.isFinite(arr[idx]) ? arr[idx] : 0;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const span = Math.max(1e-6, maxV - minV);
  const pts: string[] = [];
  for (let k = 0; k < outCount; k++) {
    const idx = startIdx + Math.floor((k / (outCount - 1)) * (len - 1));
    const v = Number.isFinite(arr[idx]) ? arr[idx] : 0;
    const x = (k / (outCount - 1)) * width;
    const y = height - 4 - ((v - minV) / span) * (height - 8);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

function buildSpectrumSparkPoints(
  freqHz: Float32Array,
  magV: Float32Array,
  minHz: number,
  maxHz: number,
  width = 220,
  height = 54,
): string {
  const indices: number[] = [];
  let maxMag = 1e-6;
  for (let i = 0; i < freqHz.length; i++) {
    if (freqHz[i] >= minHz && freqHz[i] <= maxHz) {
      indices.push(i);
      if (magV[i] > maxMag) maxMag = magV[i];
    }
  }
  if (indices.length < 2) return `0,${height - 4} ${width},${height - 4}`;
  const outCount = Math.min(96, indices.length);
  const pts: string[] = [];
  for (let k = 0; k < outCount; k++) {
    const bin = indices[Math.floor((k / (outCount - 1)) * (indices.length - 1))];
    const v = Number.isFinite(magV[bin]) ? magV[bin] : 0;
    const x = (k / (outCount - 1)) * width;
    const y = height - 4 - (v / maxMag) * (height - 8);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

function StageExtraVisual({ stage }: { stage: EndToEndStageData }) {
  if (!stage.extraVisualKind || !stage.extraVisualData) return null;

  if (stage.extraVisualKind === 'polar-antenna') {
    const title = (stage.extraVisualData.title as string) ?? 'Antenna Radiation Pattern';
    const anglesRad = (stage.extraVisualData.anglesRad as number[]) ?? [];
    const radii = (stage.extraVisualData.radii as number[]) ?? [];
    return (
      <div className="mt-4">
        <PolarPlot
          title={title}
          anglesRad={anglesRad}
          radii={radii}
          maxRadius={1.0}
          unitLabel="norm"
          height={250}
          testId={`stage-${stage.index}-polar`}
        />
      </div>
    );
  }

  if (stage.extraVisualKind === 'agc-loop') {
    const tAxis = stage.extraVisualData.timeAxisSec as Float32Array;
    const controlVoltage = stage.extraVisualData.controlVoltage as Float32Array;
    const gainHistory = stage.extraVisualData.gainHistory as Float32Array;
    if (!tAxis || !controlVoltage || !gainHistory) return null;
    return (
      <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TimePlot
          title="AGC Feedback Control Voltage V_AGC(t)"
          timeAxisSec={tAxis}
          traces={[{ label: 'V_AGC (V)', role: 'theory', samples: controlVoltage }]}
          height={220}
          testId={`stage-${stage.index}-agc-v`}
        />
        <TimePlot
          title="AGC Variable IF Gain G_AGC(t)"
          timeAxisSec={tAxis}
          traces={[{ label: 'Gain G_AGC(t)', role: 'recovered', samples: gainHistory }]}
          yLabelOverride="Gain (×)"
          yUnitLabel="×"
          height={220}
          testId={`stage-${stage.index}-agc-g`}
        />
      </div>
    );
  }

  if (stage.extraVisualKind === 'bessel-bars') {
    const orders = (stage.extraVisualData.orders as number[]) ?? [];
    const mags = (stage.extraVisualData.mags as number[]) ?? [];
    const beta = (stage.extraVisualData.beta as number) ?? 1;
    const bars: BarDatum[] = orders.map((n, idx) => ({
      label: `J${n}`,
      value: mags[idx] ?? 0,
      role: n === 0 ? 'carrier' : 'modulated',
    }));
    return (
      <div className="mt-4">
        <BarChartPlot
          title={`Bessel Sideband Envelope |Jₙ(β)| (effective β_MPX ≈ ${beta.toFixed(2)})`}
          xLabel="Sideband Order n"
          yLabel="Amplitude |Jₙ(β)|"
          yUnit="norm"
          bars={bars}
          height={240}
          testId={`stage-${stage.index}-bessel`}
        />
      </div>
    );
  }

  if (stage.extraVisualKind === 'tv-frame-pair') {
    const mode = (stage.extraVisualData.mode as 'source' | 'compare') ?? 'compare';
    const originalFrame = stage.extraVisualData.originalFrame as Float32Array;
    const recoveredFrame = stage.extraVisualData.recoveredFrame as Float32Array;
    const diffFrame = stage.extraVisualData.diffFrame as Float32Array;
    const width = (stage.extraVisualData.width as number) ?? 96;
    const height = (stage.extraVisualData.height as number) ?? 60;
    const psnrDb = (stage.extraVisualData.psnrDb as number) ?? 0;
    if (!originalFrame || !recoveredFrame || !diffFrame) return null;
    return (
      <div className="mt-4">
        <TvPictureComparisonPanel
          mode={mode}
          originalFrame={originalFrame}
          recoveredFrame={recoveredFrame}
          diffFrame={diffFrame}
          width={width}
          height={height}
          psnrDb={psnrDb}
          testIdPrefix={`stage-${stage.index}-tv`}
        />
      </div>
    );
  }

  if (stage.extraVisualKind === 'tv-scanline') {
    const title = (stage.extraVisualData.title as string) ?? '1D Horizontal Scanline';
    const xAxisUs = stage.extraVisualData.xAxisUs as Float32Array;
    const idealLine = stage.extraVisualData.idealLine as Float32Array;
    const recoveredLine = stage.extraVisualData.recoveredLine as Float32Array | undefined;
    if (!xAxisUs || !idealLine) return null;
    const traces = recoveredLine
      ? [
          { label: 'Recovered Line (with snow/ghost)', role: 'recovered' as const, samples: recoveredLine },
          { label: 'Ideal Scanline Reference', role: 'message' as const, samples: idealLine, dashed: true },
        ]
      : [{ label: 'Composite Scanline + Sync', role: 'message' as const, samples: idealLine }];
    return (
      <div className="mt-4">
        <ScanlinePlot
          title={title}
          xAxisUs={xAxisUs}
          traces={traces}
          height={230}
          testId={`stage-${stage.index}-scanline`}
        />
      </div>
    );
  }

  if (stage.extraVisualKind === 'vsb-nyquist') {
    const offsetMhz = (stage.extraVisualData.offsetMhz as number[]) ?? [];
    const txResp = (stage.extraVisualData.txResp as number[]) ?? [];
    const rxResp = (stage.extraVisualData.rxResp as number[]) ?? [];
    const combinedResp = (stage.extraVisualData.combinedResp as number[]) ?? [];
    const nyquistSum = (stage.extraVisualData.nyquistSum as number[]) ?? [];
    if (offsetMhz.length === 0) return null;
    return (
      <div className="mt-4">
        <TheoryCurvePlot
          title="VSB Vestige Slope & Complementary Nyquist Condition: H_tot(+δ) + H_tot(−δ) = 1"
          xLabel="Frequency offset δ from Picture Carrier (MHz)"
          yLabel="Normalized Amplitude"
          xUnit="MHz"
          yUnit=""
          xRange={[offsetMhz[0] ?? -2, offsetMhz[offsetMhz.length - 1] ?? 6]}
          yRange={[0, 1.25]}
          series={[
            { label: 'TX VSB H_tx(δ)', role: 'carrier', x: offsetMhz, y: txResp, dashed: true },
            { label: 'RX Nyquist IF H_rx(δ)', role: 'modulated', x: offsetMhz, y: rxResp },
            { label: 'Combined H_tot(δ)', role: 'recovered', x: offsetMhz, y: combinedResp },
            { label: 'Nyquist Sum H(+δ)+H(−δ)', role: 'theory', x: offsetMhz, y: nyquistSum, dashed: true },
          ]}
          height={250}
          testId={`stage-${stage.index}-vsb-nyquist`}
        />
      </div>
    );
  }

  if (stage.extraVisualKind === 'crystal-filter') {
    const freqKhz = (stage.extraVisualData.freqKhz as number[]) ?? [];
    const respDb = (stage.extraVisualData.respDb as number[]) ?? [];
    if (freqKhz.length === 0) return null;
    return (
      <div className="mt-4">
        <TheoryCurvePlot
          title="Narrow SSB Crystal IF Filter Magnitude Response |H_xtal(f)|"
          xLabel="Simulation IF2 Frequency (kHz relative to 12 kHz carrier)"
          yLabel="Gain (dB)"
          xUnit="kHz"
          yUnit="dB"
          xRange={[freqKhz[0] ?? 7, freqKhz[freqKhz.length - 1] ?? 17]}
          yRange={[-62, 4]}
          series={[{ label: '|H_xtal(f)| (dB)', role: 'modulated', x: freqKhz, y: respDb }]}
          height={240}
          testId={`stage-${stage.index}-crystal`}
        />
      </div>
    );
  }

  return null;
}

export function EndToEndSystemTemplate({
  systemLabel,
  overview,
  realLifePurpose,
  whyModulationNeeded,
  typicalBadges,
  regionalPresetSlot,
  controlsSlot,
  followSignalTone,
  onToggleFollowSignal,
  onResetDefaults,
  result,
  extraComparisonSlot,
  extraComparisonMetrics = [],
}: EndToEndSystemTemplateProps) {
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);
  const routeFocusStage = useSimulatorStore((s) =>
    s.route.kind === 'topic' ? s.route.focusStage : undefined,
  );
  const stages = result.stages;

  const [activeStageIdx, setActiveStageIdx] = useState<number>(1);
  const [isPlayingJourney, setIsPlayingJourney] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 2>(1);
  const [showIqView, setShowIqView] = useState<boolean>(false);
  const [accountFilter, setAccountFilter] = useState<'all' | 'direct' | 'supporting' | 'other-system'>('all');

  const stageRefs = useRef<Record<number, HTMLElement | null>>({});

  // Jump straight to focusStage if navigated from "Where Every Topic Is Used"
  useEffect(() => {
    if (routeFocusStage && routeFocusStage >= 1 && routeFocusStage <= stages.length) {
      setIsPlayingJourney(false);
      setActiveStageIdx(routeFocusStage);
      window.setTimeout(() => {
        stageRefs.current[routeFocusStage]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    }
  }, [routeFocusStage, stages.length]);

  // Clamp active stage index if system switches between stage counts
  useEffect(() => {
    setActiveStageIdx((prev) => Math.max(1, Math.min(stages.length, prev)));
  }, [stages.length]);

  // Sequence playback timer
  useEffect(() => {
    if (!isPlayingJourney) return;
    const intervalMs = Math.round(1800 / playbackSpeed);
    const id = window.setInterval(() => {
      setActiveStageIdx((prev) => {
        if (prev >= stages.length) {
          setIsPlayingJourney(false);
          return prev;
        }
        const next = prev + 1;
        stageRefs.current[next]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return next;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isPlayingJourney, playbackSpeed, stages.length]);

  const jumpToStage = (idx: number) => {
    const clamped = Math.max(1, Math.min(stages.length, idx));
    setActiveStageIdx(clamped);
    window.setTimeout(() => {
      stageRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  };

  // Web Audio comparison player (mono for AM, true stereo L/R for FM)
  const audio = useEndToEndAudio({
    sampleRateHz: result.audioPlaybackSampleRateHz,
    originalLeft: result.originalAudioLeft,
    recoveredLeft: result.recoveredAudioLeft,
    originalRight: result.originalAudioRight,
    recoveredRight: result.recoveredAudioRight,
  });

  // Error trace & spectrum comparison derived cleanly from beforeAfter
  const filteredAccount = useMemo(() => {
    if (accountFilter === 'all') return result.topicAccount;
    return result.topicAccount.filter((e) => e.coverageKind === accountFilter);
  }, [accountFilter, result.topicAccount]);

  const accountCounts = useMemo(() => {
    let direct = 0;
    let supporting = 0;
    let other = 0;
    for (const item of result.topicAccount) {
      if (item.coverageKind === 'direct') direct++;
      else if (item.coverageKind === 'supporting') supporting++;
      else other++;
    }
    return { total: result.topicAccount.length, direct, supporting, other };
  }, [result.topicAccount]);

  const activeStage = stages.find((s) => s.index === activeStageIdx) ?? stages[0];

  return (
    <div className="max-w-7xl mx-auto py-6 pb-20 lg:pb-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* SECTION A — INTRODUCTION */}
      <section
        aria-label="System introduction"
        className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--accent-primary)]">
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Real-life communication systems · {systemLabel}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              {result.systemTitle}
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {overview}
            </p>
          </div>
          {regionalPresetSlot && (
            <div className="shrink-0">{regionalPresetSlot}</div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-1.5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Real-life engineering purpose
            </div>
            <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
              {realLifePurpose}
            </p>
          </div>
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-1.5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Why modulation is essential here
            </div>
            <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
              {whyModulationNeeded}
            </p>
          </div>
        </div>

        {/* TYPICAL Operating Parameters */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Broadcast operating parameters
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              Values marked TYPICAL reflect standard real-world defaults and remain adjustable below.
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {typicalBadges.map((b) => (
              <div
                key={b.label}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-3 py-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] text-[var(--text-muted)] truncate">{b.label}</span>
                  <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] border border-[var(--accent-primary)]/20">
                    TYPICAL
                  </span>
                </div>
                <div className="mt-1 text-xs sm:text-sm font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {b.value}
                </div>
                {b.note && (
                  <div className="mt-0.5 text-[10px] text-[var(--text-muted)] leading-tight">
                    {b.note}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION E — SYSTEM CONTROLS (Placed accessible right above journey or cleanly docked) */}
      <section
        aria-label="System parameters"
        className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              System Controls (Source · Transmitter · Channel · Receiver)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Adjust any parameter below to recompute all {stages.length} physical stages, link levels, and recovered audio in real time.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)]/40 transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset defaults</span>
          </button>
        </div>
        {controlsSlot}
      </section>

      {/* SECTION C + D — JOURNEY CONTROLS & FOLLOW THE SIGNAL SWITCH */}
      <section
        aria-label="Journey playback and follow the signal controls"
        className="sticky top-2 z-20 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 shadow-md space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="journey-play-pause"
              onClick={() => setIsPlayingJourney((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--accent-primary)] text-white hover:opacity-95 transition-opacity cursor-pointer"
            >
              {isPlayingJourney ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Play journey</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlayingJourney(false);
                jumpToStage(activeStageIdx - 1);
              }}
              disabled={activeStageIdx <= 1}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlayingJourney(false);
                jumpToStage(activeStageIdx + 1);
              }}
              disabled={activeStageIdx >= stages.length}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlayingJourney(false);
                jumpToStage(1);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restart</span>
            </button>

            <div className="inline-flex items-center gap-1 ml-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2 py-1 text-xs">
              <span className="text-[var(--text-muted)]">Speed:</span>
              {([0.5, 1, 2] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackSpeed(spd)}
                  className={`px-1.5 py-0.5 rounded font-mono text-[11px] cursor-pointer ${
                    playbackSpeed === spd
                      ? 'bg-[var(--accent-primary)] text-white font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {spd}×
                </button>
              ))}
            </div>
          </div>

          {/* SECTION D — FOLLOW THE SIGNAL SWITCH */}
          <label className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="follow-signal-toggle"
              checked={followSignalTone}
              onChange={(e) => onToggleFollowSignal(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent-primary)] cursor-pointer"
            />
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)] tracking-wide">
                FOLLOW THE SIGNAL
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">
                Inject single calibrated tone to trace spectral shift
              </div>
            </div>
          </label>
        </div>

        {/* Stage progress jump strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {stages.map((st) => {
            const isCurrent = st.index === activeStageIdx;
            const hasWarn = (st.warnings?.length ?? 0) > 0;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setIsPlayingJourney(false);
                  jumpToStage(st.index);
                }}
                title={`${st.index}. ${st.shortLabel}`}
                className={`shrink-0 px-2 py-1 rounded-md text-[11px] font-mono border transition-all cursor-pointer ${
                  isCurrent
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] font-semibold shadow-xs'
                    : hasWarn
                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:border-amber-500'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                {st.index}. {st.shortLabel}
              </button>
            );
          })}
        </div>

        {activeStage && (
          <div className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
            <span>
              <strong className="text-[var(--text-primary)]">
                Stage {activeStage.index}/{stages.length}: {activeStage.title}
              </strong>{' '}
              — {activeStage.purpose}
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {activeStage.inputSignalName} → {activeStage.outputSignalName}
            </span>
          </div>
        )}
      </section>

      {/* SECTION B — COMPLETE COMMUNICATION JOURNEY (STAGE BY STAGE) */}
      <section aria-label="Complete communication journey" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Complete Stage-by-Stage Signal Journey ({stages.length} Stages)</span>
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Click any stage card to expand full interactive time, frequency, and diagnostic plots.
          </span>
        </div>

        <div className="space-y-4">
          {stages.map((stage) => {
            const isActive = stage.index === activeStageIdx;
            const sec = SECTION_STYLE[stage.section];
            const winCount = stage.timeWindowSamples ?? Math.min(2000, stage.timeAxisSec.length);
            const sliceStart = Math.max(0, Math.floor(stage.timeAxisSec.length * 0.2));
            const winEnd = Math.min(stage.timeAxisSec.length, sliceStart + winCount);
            const primaryTrace = stage.timeTraces[0];
            const primarySpec = stage.specTraces[0];

            return (
              <article
                key={stage.id}
                ref={(el) => {
                  stageRefs.current[stage.index] = el;
                }}
                data-testid={`stage-card-${stage.index}`}
                className={`scroll-mt-44 rounded-xl border transition-all p-4 sm:p-5 space-y-4 ${
                  isActive
                    ? 'bg-[var(--bg-surface)] border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/20 shadow-sm'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/40'
                }`}
              >
                {/* Header row */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded border ${sec.badgeClass}`}
                      >
                        {sec.label}
                      </span>
                      <h3 className="text-base sm:text-lg font-semibold text-[var(--text-primary)]">
                        {stage.title}
                      </h3>
                    </div>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                      {stage.purpose}
                    </p>
                  </div>

                  <button
                    type="button"
                    data-testid={`inspect-stage-${stage.index}`}
                    onClick={() => {
                      setIsPlayingJourney(false);
                      setActiveStageIdx(stage.index);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
                      isActive
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/50'
                    }`}
                  >
                    {isActive ? 'Inspecting Full Plots' : 'Inspect Full Plots'}
                  </button>
                </div>

                {/* Signal Flow + Formula + Measurements */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                  <div className="lg:col-span-5 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 text-xs space-y-1.5">
                    <div>
                      <span className="text-[var(--text-muted)] font-medium">Input: </span>
                      <span className="text-[var(--text-primary)]">{stage.inputSignalName}</span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)] font-medium">Operation: </span>
                      <span className="text-[var(--text-secondary)]">{stage.operationPerformed}</span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)] font-medium">Output: </span>
                      <span className="text-[var(--text-primary)] font-medium">{stage.outputSignalName}</span>
                    </div>
                  </div>

                  <div className="lg:col-span-4 rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 flex items-center overflow-x-auto">
                    <div className="text-xs sm:text-sm text-[var(--text-primary)]">
                      <MathFormula tex={stage.formulaTex} />
                    </div>
                  </div>

                  <div className="lg:col-span-3 grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                    {stage.measurements.map((m) => (
                      <div
                        key={m.label}
                        className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5 flex items-baseline justify-between gap-2"
                      >
                        <span className="text-[11px] text-[var(--text-muted)] truncate">{m.label}</span>
                        <span className="text-xs font-mono font-semibold text-[var(--text-primary)] tabular-nums shrink-0">
                          {m.value} {m.unit ?? ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Warnings & Built-in Note */}
                {stage.warnings && stage.warnings.length > 0 && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-0.5">
                      {stage.warnings.map((w, wi) => (
                        <div key={wi}>{w}</div>
                      ))}
                    </div>
                  </div>
                )}

                {stage.builtInTheoryNote && (
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                    <span className="font-semibold text-[var(--text-primary)]">Built-in stage note: </span>
                    {stage.builtInTheoryNote}
                  </div>
                )}

                {/* Plots: Full Interactive on Active Stage, Lightweight Sparklines on Inactive Stages */}
                {isActive ? (
                  <div className="space-y-4 pt-1">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <TimePlot
                        title={stage.timePlotTitle ?? `${stage.shortLabel} — Time Waveform`}
                        timeAxisSec={stage.timeAxisSec.subarray(sliceStart, winEnd)}
                        traces={stage.timeTraces.map((tr) => ({
                          label: tr.label,
                          role: tr.role,
                          samples: tr.samples.subarray(sliceStart, winEnd),
                          dashed: tr.dashed,
                        }))}
                        envelopeUpper={stage.envelopeUpper?.subarray(sliceStart, winEnd)}
                        envelopeLower={stage.envelopeLower?.subarray(sliceStart, winEnd)}
                        height={250}
                        testId={`stage-${stage.index}-time`}
                      />
                      <SpectrumPlot
                        title={stage.specPlotTitle ?? `${stage.shortLabel} — Frequency Spectrum`}
                        freqHz={stage.freqHz}
                        traces={stage.specTraces.map((sp) => ({
                          label: sp.label,
                          role: sp.role,
                          magValues: sp.magValues,
                          dashed: sp.dashed,
                        }))}
                        minFreqHz={stage.specMinFreqHz ?? 0}
                        maxFreqHz={stage.specMaxFreqHz}
                        bandwidthBracketHz={stage.bandwidthBracketHz}
                        annotations={stage.specAnnotations}
                        height={250}
                        testId={`stage-${stage.index}-spec`}
                      />
                    </div>
                    <StageExtraVisual stage={stage} />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {primaryTrace && (
                      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                            {primaryTrace.label}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">Time domain preview</div>
                        </div>
                        <svg viewBox="0 0 220 54" className="w-40 h-11 shrink-0 text-[var(--accent-primary)]">
                          <polyline
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            points={buildSparklinePoints(primaryTrace.samples, sliceStart, winCount)}
                          />
                        </svg>
                      </div>
                    )}
                    {primarySpec && (
                      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                            {primarySpec.label}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Spectrum preview (0–{Math.round(stage.specMaxFreqHz / 1000)} kHz sim)
                          </div>
                        </div>
                        <svg viewBox="0 0 220 54" className="w-40 h-11 shrink-0 text-emerald-600 dark:text-emerald-400">
                          <polyline
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            points={buildSpectrumSparkPoints(
                              stage.freqHz,
                              primarySpec.magValues,
                              stage.specMinFreqHz ?? 0,
                              stage.specMaxFreqHz,
                            )}
                          />
                        </svg>
                      </div>
                    )}
                  </div>
                )}

                {/* Related Existing Course Topics */}
                {stage.relatedTopics.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      Course topics in this stage:
                    </span>
                    {stage.relatedTopics.map((rt) => (
                      <button
                        key={rt.topicId}
                        type="button"
                        onClick={() => navigateTopic(rt.topicId)}
                        title={rt.note}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
                      >
                        <span>{rt.topicId}</span>
                        <span className="text-[9px] uppercase font-mono text-[var(--text-muted)]">
                          ({rt.role})
                        </span>
                        <ExternalLink className="h-2.5 w-2.5 opacity-70" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* SECTION F — SIGNAL-LEVEL AND NOISE DIAGRAM */}
      <section
        aria-label="Signal-level and noise diagram"
        className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Signal-Level &amp; Noise Cascade Diagram (dBm &amp; Friis NF)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Tracks absolute signal power, thermal + external noise floor (kTB), and SNR at every stage from TX PA to IF amplifier.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              kTB: <strong>{result.inputThermalNoiseDbm.toFixed(1)} dBm</strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              Friis NF<sub>tot</sub>: <strong>{result.totalCascadeNfDb.toFixed(2)} dB</strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              IF Pre-Det SNR: <strong>{result.finalRfSnrDb.toFixed(1)} dB</strong>
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              Output Audio SNR: <strong>{result.demodOutputSnrDb.toFixed(1)} dB</strong>
            </span>
          </div>
        </div>

        <LevelDiagramPlot
          title="Signal Power vs Noise Floor Along Link (dBm)"
          stages={result.linkLevels}
          yRangeDbm={[-135, 90]}
          height={280}
          testId="system-level-diagram"
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2 pr-3 font-medium">Stage</th>
                <th className="py-2 px-3 font-medium">Gain / Loss</th>
                <th className="py-2 px-3 font-medium">Stage NF</th>
                <th className="py-2 px-3 font-medium">Signal (dBm)</th>
                <th className="py-2 px-3 font-medium">Noise Floor (dBm)</th>
                <th className="py-2 px-3 font-medium">SNR (dB)</th>
                <th className="py-2 pl-3 font-medium">Physical Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {result.linkLevels.map((node) => (
                <tr key={node.stageName}>
                  <td className="py-2 pr-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                    {node.stageName}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-[var(--text-secondary)]">
                    {node.gainOrLossDb >= 0 ? `+${node.gainOrLossDb.toFixed(1)}` : node.gainOrLossDb.toFixed(1)} dB
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-[var(--text-secondary)]">
                    {node.nfDb.toFixed(1)} dB
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-[var(--text-primary)] font-semibold">
                    {node.signalDbm.toFixed(1)}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-[var(--text-secondary)]">
                    {node.noiseFloorDbm.toFixed(1)}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-[var(--accent-primary)] font-semibold">
                    {node.snrDb.toFixed(1)}
                  </td>
                  <td className="py-2 pl-3 text-[var(--text-muted)]">{node.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
          {result.propagationModelNote}
        </p>
      </section>

      {/* SECTION G — BEFORE-AND-AFTER COMPARISON */}
      <section
        aria-label="Before and after comparison"
        className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Before-and-After Message Comparison &amp; Audio Playback
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Compares studio input m(t) against recovered speaker audio m̂(t), its error trace e(t), and its spectrum.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="play-original-audio"
              onClick={() => void audio.togglePlay('original')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                audio.playingTarget === 'original'
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/50'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{audio.playingTarget === 'original' ? 'Pause Original' : 'Play Original'}</span>
            </button>
            <button
              type="button"
              data-testid="play-recovered-audio"
              onClick={() => void audio.togglePlay('recovered')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                audio.playingTarget === 'recovered'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-emerald-500/50'
              }`}
            >
              <Waves className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{audio.playingTarget === 'recovered' ? 'Pause Recovered' : 'Play Recovered'}</span>
            </button>
            {audio.playingTarget && (
              <button
                type="button"
                onClick={audio.stop}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] cursor-pointer"
              >
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>

        {/* Optional Extra Visual Comparison (e.g. TV Picture Side-by-Side) */}
        {extraComparisonSlot && <div className="pt-1">{extraComparisonSlot}</div>}

        {/* Waveform Side-by-Side */}
        {(() => {
          const ba = result.beforeAfter;
          const n = ba.timeAxisSec.length;
          const s0 = Math.floor(n * 0.25);
          const s1 = Math.min(n, s0 + Math.min(2600, Math.floor(n * 0.35)));
          return (
            <div className="space-y-4">
              <OriginalVsRecoveredPlot
                title={ba.originalRight ? 'Left Channel L(t)' : 'Mono Audio m(t)'}
                timeAxisSec={ba.timeAxisSec.subarray(s0, s1)}
                originalSamples={ba.originalMono.subarray(s0, s1)}
                recoveredSamples={ba.recoveredMono.subarray(s0, s1)}
                height={230}
                testId="before-after-mono"
              />

              {ba.originalRight && ba.recoveredRight && (
                <OriginalVsRecoveredPlot
                  title="Right Channel R(t)"
                  timeAxisSec={ba.timeAxisSec.subarray(s0, s1)}
                  originalSamples={ba.originalRight.subarray(s0, s1)}
                  recoveredSamples={ba.recoveredRight.subarray(s0, s1)}
                  height={230}
                  testId="before-after-right"
                />
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <TimePlot
                  title="Recovery Error Trace e(t) = m̂_aligned(t) − m(t)"
                  timeAxisSec={ba.timeAxisSec.subarray(s0, s1)}
                  traces={[
                    { label: 'Error e_L(t)', role: 'noise', samples: ba.errorMono.subarray(s0, s1) },
                    ...(ba.errorRight
                      ? [{ label: 'Error e_R(t)', role: 'carrier' as const, samples: ba.errorRight.subarray(s0, s1), dashed: true }]
                      : []),
                  ]}
                  height={230}
                  testId="before-after-error"
                />
                <SpectrumPlot
                  title="Original vs Recovered Audio Spectrum"
                  freqHz={ba.freqHz}
                  traces={[
                    { label: '|M_orig(f)|', role: 'message', magValues: ba.origSpecV },
                    { label: '|M_rec(f)|', role: 'recovered', magValues: ba.recSpecV, dashed: true },
                  ]}
                  minFreqHz={0}
                  maxFreqHz={ba.specMaxFreqHz}
                  height={230}
                  testId="before-after-spectrum"
                />
              </div>
            </div>
          );
        })()}

        {/* Honest Alignment & SNR Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">Input SNR (RF RX)</div>
            <div className="mt-0.5 text-base font-mono font-semibold text-[var(--text-primary)] tabular-nums">
              {result.beforeAfter.inputSnrDb.toFixed(1)} dB
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">IF Pre-Det SNR</div>
            <div className="mt-0.5 text-base font-mono font-semibold text-[var(--text-primary)] tabular-nums">
              {result.beforeAfter.ifSnrDb.toFixed(1)} dB
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">Output Audio SNR</div>
            <div className="mt-0.5 text-base font-mono font-semibold text-[var(--accent-primary)] tabular-nums">
              {result.beforeAfter.outputSnrDb.toFixed(1)} dB
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">RMS Distortion</div>
            <div className="mt-0.5 text-base font-mono font-semibold text-[var(--text-primary)] tabular-nums">
              {result.beforeAfter.distortionPct.toFixed(1)} %
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">Gain / Lag</div>
            <div className="mt-0.5 text-xs font-mono font-semibold text-[var(--text-primary)] tabular-nums">
              {result.beforeAfter.measuredGainRatio.toFixed(2)}× / {result.beforeAfter.lagSamples} samp
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
            <div className="text-[11px] text-[var(--text-muted)]">Correlation ρ</div>
            <div className="mt-0.5 text-base font-mono font-semibold text-[var(--text-primary)] tabular-nums">
              {result.beforeAfter.correlation.toFixed(3)}
            </div>
          </div>
          {extraComparisonMetrics.map((m) => (
            <div
              key={m.label}
              className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3"
            >
              <div className="text-[11px] text-[var(--text-muted)]">{m.label}</div>
              <div className="mt-0.5 text-base font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                {m.value} {m.unit ?? ''}
              </div>
            </div>
          ))}
        </div>

        <p className="text-xs text-[var(--text-muted)]">{result.beforeAfter.explanationNote}</p>
      </section>

      {/* SECTION H — COMPLEX ENVELOPE / I-Q VIEW (OPTIONAL COLLAPSIBLE) */}
      <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-3">
        <button
          type="button"
          data-testid="toggle-iq-view"
          onClick={() => setShowIqView((v) => !v)}
          className="w-full flex items-center justify-between text-left cursor-pointer"
        >
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Complex Envelope &amp; I/Q Constellation View (Optional)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Inspect baseband complex envelope g(t) = I(t) + jQ(t) of the modulated RF wave.
            </p>
          </div>
          {showIqView ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
          )}
        </button>

        {showIqView && (
          <div className="pt-2 space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <IQPlot
                title="Baseband Complex Envelope Trajectory I(t) vs Q(t)"
                inPhase={result.iqView.iSamples.subarray(200, Math.min(result.iqView.iSamples.length, 3000))}
                quadrature={result.iqView.qSamples.subarray(200, Math.min(result.iqView.qSamples.length, 3000))}
                maxRangeV={result.iqView.maxRangeV}
                height={260}
                testId="complex-envelope-iq-plot"
              />
              <TimePlot
                title="In-Phase I(t), Quadrature Q(t), and Envelope |g(t)|"
                timeAxisSec={result.iqView.timeAxisSec.subarray(200, Math.min(result.iqView.timeAxisSec.length, 2200))}
                traces={[
                  {
                    label: '|g(t)|',
                    role: 'carrier',
                    samples: result.iqView.amplitudeEnv.subarray(200, Math.min(result.iqView.amplitudeEnv.length, 2200)),
                  },
                  {
                    label: 'I(t)',
                    role: 'modulated',
                    samples: result.iqView.iSamples.subarray(200, Math.min(result.iqView.iSamples.length, 2200)),
                  },
                  {
                    label: 'Q(t)',
                    role: 'recovered',
                    samples: result.iqView.qSamples.subarray(200, Math.min(result.iqView.qSamples.length, 2200)),
                    dashed: true,
                  },
                ]}
                height={260}
                testId="complex-envelope-time-plot"
              />
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{result.iqView.summaryNote}</p>
          </div>
        )}
      </section>

      {/* SECTION I — ACCOUNT PANEL — WHERE EVERY TOPIC APPEARS */}
      <section
        aria-label="Account panel where every topic appears"
        data-testid="topic-account-panel"
        className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)] uppercase tracking-wide">
              ACCOUNT PANEL — WHERE EVERY TOPIC APPEARS
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Every single existing course topic ({accountCounts.total} syllabus modules) mapped to its exact stage(s) or counterpart system.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: `All (${accountCounts.total})` },
                { id: 'direct', label: `Direct (${accountCounts.direct})` },
                { id: 'supporting', label: `Supporting (${accountCounts.supporting})` },
                { id: 'other-system', label: `Other Systems (${accountCounts.other})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAccountFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer transition-colors ${
                  accountFilter === tab.id
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredAccount.map((entry) => (
            <div
              key={entry.topicId}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 flex flex-col justify-between gap-2"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {entry.topicTitle}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">({entry.groupLabel})</span>
                  </div>
                  <span
                    className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${
                      entry.coverageKind === 'direct'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : entry.coverageKind === 'supporting'
                          ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                          : 'bg-zinc-500/10 text-[var(--text-muted)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {entry.coverageKind === 'other-system' ? 'Other system' : entry.coverageKind}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {entry.roleDescription}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-hairline)]">
                <div className="flex flex-wrap gap-1">
                  {entry.stageNumbers.length > 0 ? (
                    entry.stageNumbers.map((sNum) => (
                      <button
                        key={sNum}
                        type="button"
                        onClick={() => jumpToStage(sNum)}
                        className="px-2 py-0.5 rounded text-[11px] font-mono bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent-primary)] hover:border-[var(--accent-primary)] cursor-pointer"
                      >
                        Stage {sNum}
                      </button>
                    ))
                  ) : (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Used in: {entry.otherSystemLabel}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => navigateTopic(entry.topicId)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  <span>Open topic</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION J — FOOTER NAVIGATION */}
      <footer className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="footer-compare-schemes"
            onClick={() => navigateTopic('comparing-schemes')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
          >
            <span>Compare with Other Modulation Schemes</span>
            <ArrowRight className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="footer-see-real-signal"
            onClick={() => navigateTopic('rtl-sdr')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-[var(--accent-primary)] text-white hover:opacity-95 transition-opacity cursor-pointer"
          >
            <Radio className="h-4 w-4" aria-hidden="true" />
            <span>See This on a Real Signal</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset defaults</span>
        </button>
      </footer>
    </div>
  );
}
