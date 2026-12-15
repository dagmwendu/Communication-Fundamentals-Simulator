import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import {
  DEFAULT_SUPERHET_LAB_PARAMS,
  DEMODULATOR_META_MAP,
  DEMODULATOR_ORDER,
  MODULATION_META_MAP,
  MODULATION_ORDER,
  evaluateSuperhetLab,
  isDemodulatorCompatible,
  type SuperhetDemodulatorId,
  type SuperhetLabParams,
  type SuperhetModulationType,
} from '../../engine/superhetLab';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import {
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  TheoryCurvePlot,
} from '../plots';
import { SignalChainSection } from '../am/SignalChainSection';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { IntroFrequencyMap } from './superhet/IntroFrequencyMap';
import { Superhet3DViewer } from './superhet/Superhet3DViewer';
import { ComponentInspectorPanel } from './superhet/ComponentInspectorPanel';
import { useSuperhetAudio } from './superhet/useSuperhetAudio';
import {
  COMPONENT_META_MAP,
  STAGE_TO_COMPONENT,
  type SuperhetComponentId,
} from './superhet/superhetTypes';

function MiniSlider({
  label,
  valueText,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <div className="flex justify-between text-xs gap-2">
        <span className="text-[var(--text-secondary)] truncate">{label}</span>
        <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] shrink-0">
          {valueText}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--accent-primary)] cursor-pointer"
      />
    </label>
  );
}

export function SuperheterodyneReceiverPage() {
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);
  const [params, setParams] = useState<SuperhetLabParams>({
    ...DEFAULT_SUPERHET_LAB_PARAMS,
  });
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  // Two-way synchronized selection between 3D model and 6-stage signal chain
  const [selectedComponent, setSelectedComponent] =
    useState<SuperhetComponentId>('mixer');
  const [showAllDemods, setShowAllDemods] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // AGC fade/burst animation state
  const [agcAnimating, setAgcAnimating] = useState(false);
  const [agcProgress, setAgcProgress] = useState(1);

  useEffect(() => {
    if (!agcAnimating) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dtSec = Math.min(0.05, (now - last) / 1000);
      last = now;
      setAgcProgress((prev) => {
        const next = prev + dtSec * 0.28;
        if (next >= 1) {
          setAgcAnimating(false);
          return 1;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [agcAnimating]);

  const updateParam = <K extends keyof SuperhetLabParams>(
    key: K,
    value: SuperhetLabParams[K],
  ) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  const handleModulationChange = (mod: SuperhetModulationType) => {
    const meta = MODULATION_META_MAP[mod];
    setParams((prev) => ({
      ...prev,
      modulationType: mod,
      demodulatorId: meta.defaultDemodulator,
      ifBandwidthHz: meta.recommendedIfBwHz,
    }));
    setSelectedComponent('detector');
  };

  const handleDemodulatorChange = (demod: SuperhetDemodulatorId) => {
    setParams((prev) => ({ ...prev, demodulatorId: demod }));
    setSelectedComponent('detector');
  };

  const simData = useMemo(
    () =>
      evaluateSuperhetLab({
        ...params,
        customAudioSamples: customAudio?.samples ?? null,
      }),
    [params, customAudio],
  );

  // Real DSP audio playback: Original = messageSamples, Recovered = actual demodulator output
  const { playingTarget, togglePlay, stop } = useSuperhetAudio({
    originalSamples: simData.messageSamples,
    recoveredSamples: simData.recoveredSamples,
    sampleRateHz: simData.sampleRateHz,
  });

  const handleReset = () => {
    stop();
    setParams({ ...DEFAULT_SUPERHET_LAB_PARAMS });
    setCustomAudio(null);
    setShowAllDemods(false);
    setSelectedComponent('mixer');
    setAgcAnimating(false);
    setAgcProgress(1);
  };

  const handleStageSelect = (stageId: string) => {
    const mapped = STAGE_TO_COMPONENT[stageId];
    if (mapped) setSelectedComponent(mapped);
  };

  const syncedChainStageId =
    COMPONENT_META_MAP[selectedComponent].stageId ?? 'sh-mix';

  const antStage = simData.stages[0];
  const rfStage = simData.stages[1];
  const mixStage = simData.stages[2];
  const ifStage = simData.stages[3];

  const modMeta = MODULATION_META_MAP[params.modulationType];
  const visibleDemods = showAllDemods
    ? DEMODULATOR_ORDER
    : modMeta.supportedDemodulators;

  const scaledRfFilter = useMemo(() => {
    const out = new Float32Array(simData.rfFilterCurveMag.length);
    for (let i = 0; i < out.length; i++) out[i] = simData.rfFilterCurveMag[i] * 1.15;
    return out;
  }, [simData.rfFilterCurveMag]);

  const agcSlice = useMemo(() => {
    const end = Math.max(4, Math.round(simData.agcTimeMs.length * agcProgress));
    return {
      t: simData.agcTimeMs.slice(0, end),
      rf: simData.agcRfEnvelopeV.slice(0, end),
      ctrl: simData.agcControlVoltageV.slice(0, end),
      withAgc: simData.agcIfWithGainV.slice(0, end),
      noAgc: simData.agcIfNoGainV.slice(0, end),
      curGainDb: simData.agcGainDb[Math.max(0, end - 1)] ?? 0,
    };
  }, [simData, agcProgress]);

  const imgLeakPct = Math.min(100, simData.measuredImageLeakageRatio * 100);
  const formulaLoHz =
    params.injectionSide === 'high-side'
      ? params.tunedCarrierHz + simData.ifFreqHz
      : Math.max(500, params.tunedCarrierHz - simData.ifFreqHz);
  const formulaImgHz =
    params.injectionSide === 'high-side'
      ? params.tunedCarrierHz + 2 * simData.ifFreqHz
      : params.tunedCarrierHz - 2 * simData.ifFreqHz;

  const readouts = [
    {
      id: 'tuned-fc',
      label: 'Tuned Station fS (LO)',
      measured: `${simData.displayFcText} (LO ${simData.displayLoText})`,
      formula: `${params.tunedCarrierHz} (LO ${formulaLoHz}) Hz`,
      definition: `${params.injectionSide === 'high-side' ? 'High-side' : 'Low-side'} LO shifts fS to fixed fIF = ${simData.displayIfText}`,
      matchesFormula: simData.loFreqHz === formulaLoHz + params.loManualOffsetHz,
    },
    {
      id: 'image-freq',
      label: 'Image Frequency / Rejection',
      measured: simData.lowSideImageOutOfRange
        ? `Out of range (${simData.imageFreqRawHz} Hz)`
        : `${simData.displayImageText} (${simData.imageRejectionDb.toFixed(1)} dB)`,
      formula: `${formulaImgHz} Hz (${simData.formulaImageRejectionDb.toFixed(1)} dB)`,
      definition: `f_img = fS ${params.injectionSide === 'high-side' ? '+' : '−'} 2·fIF; ${imgLeakPct.toFixed(0)}% image at IF`,
      matchesFormula:
        simData.lowSideImageOutOfRange ||
        Math.abs(simData.imageRejectionDb - simData.formulaImageRejectionDb) < 3.5,
    },
    {
      id: 'if-bw',
      label: 'Fixed IF Bandwidth / Error',
      measured: `${params.ifBandwidthHz} Hz (${simData.ifLandingErrorHz >= 0 ? '+' : ''}${simData.ifLandingErrorHz} Hz err)`,
      formula: `${params.ifBandwidthHz} Hz`,
      definition: `${params.ifFilterOrder}th-order IF filter centered at ${simData.ifCenterActualHz} Hz`,
      matchesFormula: Math.abs(simData.ifLandingErrorHz) < 10,
    },
    {
      id: 'out-snr',
      label: 'Output SNR / Correlation',
      measured: `${simData.outputSnrDb.toFixed(1)} dB (r = ${simData.outputCorrelation.toFixed(2)})`,
      formula: `IF SNR ${simData.ifSnrDb.toFixed(1)} dB`,
      definition: `${modMeta.shortLabel} → ${simData.activeDemodShortLabel}`,
      matchesFormula: simData.isCompatible && simData.outputCorrelation > 0.65,
    },
  ];

  const observations = [
    `Tuning to fS = ${params.tunedCarrierHz} Hz places the LO at ${simData.loFreqHz} Hz (${params.injectionSide}), translating the wanted ${modMeta.label} signal to |fS − fLO| = ${simData.mixerDiffFreqHz} Hz.`,
    simData.lowSideImageOutOfRange
      ? `Low-side image (${simData.imageFreqRawHz} Hz) falls below 0 Hz for this station/IF combination—raise fS above 2·fIF or switch to high-side injection.`
      : `RF preselector achieves ${simData.imageRejectionDb.toFixed(1)} dB image rejection before mixing (${simData.wantedPassbandLossDb.toFixed(1)} dB wanted passband loss).`,
    simData.isCompatible
      ? `Active demodulator (${simData.activeDemodLabel}) runs directly on the filtered IF signal and achieves r = ${simData.outputCorrelation.toFixed(2)} recovery.`
      : `${simData.demodWarning ?? 'Active demodulator is incompatible with the incoming signal.'}`,
  ];

  return (
    <div className="space-y-5 pb-12 max-w-[1440px] mx-auto">
      {/* 1. Concise Intro, Clickable Essential Formulas & Live Frequency Plan */}
      <IntroFrequencyMap simData={simData} injectionSide={params.injectionSide} />

      {/* 2. Interactive 3D Superheterodyne Receiver Model */}
      <Superhet3DViewer
        selectedComponent={selectedComponent}
        onSelectComponent={setSelectedComponent}
        agcEnabled={params.agcEnabled}
        loFreqHz={simData.loFreqHz}
        ifFreqHz={simData.ifFreqHz}
        tunedCarrierHz={params.tunedCarrierHz}
        injectionSide={params.injectionSide}
        demodVisualKind={simData.demodVisualKind}
        demodShortLabel={simData.activeDemodShortLabel}
        demodCompatible={simData.isCompatible}
      />

      {/* 3. Incoming Signal & Selectable Demodulator Architecture */}
      <div
        data-testid="superhet-demod-selector"
        className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Incoming Modulation &amp; Demodulator Subsystem
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Antenna → RF Preselector → Mixer + LO → IF Filter / Amp → Selectable Demodulator → Audio
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => updateParam('realisticAmPreset', !params.realisticAmPreset)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                params.realisticAmPreset
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {params.realisticAmPreset ? 'MW AM Display (kHz)' : 'Educational Display (Hz)'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Incoming Modulation Type */}
          <div className="lg:col-span-5 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Incoming Signal Type
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MODULATION_ORDER.map((mod) => {
                const active = params.modulationType === mod;
                return (
                  <button
                    key={mod}
                    type="button"
                    data-testid={`superhet-mod-${mod}`}
                    onClick={() => handleModulationChange(mod)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                    }`}
                  >
                    {MODULATION_META_MAP[mod].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Supported Demodulator Options */}
          <div className="lg:col-span-7 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Demodulator After IF Filter
              </span>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAllDemods}
                    onChange={(e) => setShowAllDemods(e.target.checked)}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>Show all (test mismatch)</span>
                </label>
                <button
                  type="button"
                  onClick={() => navigateTopic(simData.learnMoreTopicId)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  <span>Learn more: {simData.learnMoreTopicTitle}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {visibleDemods.map((demod) => {
                const dMeta = DEMODULATOR_META_MAP[demod];
                const active = params.demodulatorId === demod;
                const matched = isDemodulatorCompatible(params.modulationType, demod);
                return (
                  <button
                    key={demod}
                    type="button"
                    data-testid={`superhet-demod-${demod}`}
                    onClick={() => handleDemodulatorChange(demod)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? matched
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-amber-600 text-white border-amber-600'
                        : matched
                        ? 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/70'
                    }`}
                  >
                    {dMeta.label}
                    {!matched && ' (mismatch)'}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Synchronized Component Inspection Panel (real DSP outputs) */}
      <ComponentInspectorPanel
        selectedComponent={selectedComponent}
        params={params}
        simData={simData}
      />

      {/* 5. Receiver Operating Parameters + Key Live Analysis Plots */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-4 space-y-4">
          <SignalSourceCard
            sourceKind={params.sourceKind}
            onSourceKindChange={(v) => updateParam('sourceKind', v)}
            messageFreqHz={params.messageFreqHz}
            onMessageFreqChange={(v) => updateParam('messageFreqHz', v)}
            messageAmpV={params.messageAmpV}
            onMessageAmpChange={(v) => updateParam('messageAmpV', v)}
            playingTarget={playingTarget}
            onTogglePlay={togglePlay}
            onAudioFileLoaded={(samples, sampleRate, name) =>
              setCustomAudio({ samples, sampleRate, name })
            }
            audioFileName={customAudio?.name ?? null}
            freqMinHz={120}
            freqMaxHz={440}
          />

          {/* Core Operating Parameters */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Receiver Operating Parameters
              </h2>
              <span className="text-[11px] font-mono text-[var(--accent-primary)] shrink-0">
                fIF = {(simData.ifFreqHz / 1000).toFixed(1)} kHz
              </span>
            </div>

            <MiniSlider
              label="Desired RF station (fS)"
              valueText={`${params.tunedCarrierHz} Hz`}
              min={6500}
              max={15000}
              step={500}
              value={params.tunedCarrierHz}
              onChange={(v) => updateParam('tunedCarrierHz', v)}
            />
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)] -mt-2">
              <span>fLO: {simData.loFreqHz} Hz</span>
              <span>
                f_img: {simData.lowSideImageOutOfRange ? `${simData.imageFreqRawHz} Hz (<0)` : `${simData.imageFreqHz} Hz`}
              </span>
            </div>

            <div>
              <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
                LO injection side
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateParam('injectionSide', 'high-side')}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    params.injectionSide === 'high-side'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  High-side (fS + fIF)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateParam('injectionSide', 'low-side');
                    if (params.tunedCarrierHz < 9500) updateParam('tunedCarrierHz', 14000);
                  }}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    params.injectionSide === 'low-side'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  Low-side (fS − fIF)
                </button>
              </div>
            </div>

            <MiniSlider
              label="RF preselector selectivity"
              valueText={`${params.rfSelectivity < 0.45 ? 'Wide' : params.rfSelectivity > 0.75 ? 'Sharp' : 'Med'} (${(simData.rfFilterBandwidthHz / 1000).toFixed(1)}k)`}
              min={0.1}
              max={1.0}
              step={0.05}
              value={params.rfSelectivity}
              onChange={(v) => updateParam('rfSelectivity', v)}
            />
            <MiniSlider
              label="IF center frequency (fIF)"
              valueText={`${params.ifFreqHz} Hz`}
              min={2500}
              max={5500}
              step={250}
              value={params.ifFreqHz}
              onChange={(v) => updateParam('ifFreqHz', v)}
            />
            <MiniSlider
              label="IF filter bandwidth"
              valueText={`${params.ifBandwidthHz} Hz`}
              min={400}
              max={3600}
              step={100}
              value={params.ifBandwidthHz}
              onChange={(v) => updateParam('ifBandwidthHz', v)}
            />
            <MiniSlider
              label="Channel noise σn"
              valueText={`${params.noiseRmsV.toFixed(3)} V`}
              min={0}
              max={0.18}
              step={0.005}
              value={params.noiseRmsV}
              onChange={(v) => updateParam('noiseRmsV', v)}
            />

            {/* Context-sensitive modulation / demodulator controls */}
            {params.modulationType === 'am' && (
              <MiniSlider
                label="AM modulation index μ"
                valueText={params.amModIndex.toFixed(2)}
                min={0.2}
                max={1.4}
                step={0.05}
                value={params.amModIndex}
                onChange={(v) => updateParam('amModIndex', v)}
              />
            )}
            {params.modulationType === 'ssb-sc' && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">SSB sideband</span>
                <div className="inline-flex rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-0.5">
                  {(['usb', 'lsb'] as const).map((sb) => (
                    <button
                      key={sb}
                      type="button"
                      onClick={() => updateParam('ssbSideband', sb)}
                      className={`px-2 py-0.5 rounded font-medium uppercase ${
                        params.ssbSideband === sb
                          ? 'bg-[var(--accent-primary)] text-white'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {sb}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {params.modulationType === 'vsb' && (
              <MiniSlider
                label="VSB vestige fraction"
                valueText={`${Math.round(params.vsbVestigeFrac * 100)}%`}
                min={0.1}
                max={0.45}
                step={0.05}
                value={params.vsbVestigeFrac}
                onChange={(v) => updateParam('vsbVestigeFrac', v)}
              />
            )}
            {params.modulationType === 'fm' && (
              <MiniSlider
                label="FM peak deviation Δf"
                valueText={`${params.fmPeakDevHz} Hz`}
                min={200}
                max={1100}
                step={50}
                value={params.fmPeakDevHz}
                onChange={(v) => updateParam('fmPeakDevHz', v)}
              />
            )}
            {params.modulationType === 'pm' && (
              <MiniSlider
                label="PM modulation index kp"
                valueText={`${params.pmModIndexRad.toFixed(1)} rad`}
                min={0.4}
                max={3.0}
                step={0.1}
                value={params.pmModIndexRad}
                onChange={(v) => updateParam('pmModIndexRad', v)}
              />
            )}

            {(params.demodulatorId === 'coherent' || params.demodulatorId === 'squaring') && (
              <>
                <MiniSlider
                  label="Detector LO phase error φ"
                  valueText={`${params.detPhaseErrDeg}°`}
                  min={-180}
                  max={180}
                  step={5}
                  value={params.detPhaseErrDeg}
                  onChange={(v) => updateParam('detPhaseErrDeg', v)}
                />
                {params.demodulatorId === 'coherent' && (
                  <MiniSlider
                    label="Detector LO freq error Δf"
                    valueText={`${params.detFreqErrHz >= 0 ? '+' : ''}${params.detFreqErrHz} Hz`}
                    min={-250}
                    max={250}
                    step={10}
                    value={params.detFreqErrHz}
                    onChange={(v) => updateParam('detFreqErrHz', v)}
                  />
                )}
              </>
            )}

            {(params.demodulatorId === 'pll' || params.demodulatorId === 'costas') && (
              <MiniSlider
                label="Loop bandwidth"
                valueText={`${params.pllBandwidthHz} Hz`}
                min={150}
                max={1400}
                step={50}
                value={params.pllBandwidthHz}
                onChange={(v) => updateParam('pllBandwidthHz', v)}
              />
            )}

            {(params.demodulatorId === 'discriminator' ||
              params.demodulatorId === 'slope' ||
              params.demodulatorId === 'pll' ||
              params.demodulatorId === 'pm-diff-int') && (
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={params.fmLimiterEnabled}
                  onChange={(e) => updateParam('fmLimiterEnabled', e.target.checked)}
                  className="accent-[var(--accent-primary)]"
                />
                <span>Hard amplitude limiter before detector</span>
              </label>
            )}

            <div className="flex items-center justify-between pt-0.5">
              <span className="text-xs text-[var(--text-secondary)]">
                Automatic gain control (AGC)
              </span>
              <button
                type="button"
                onClick={() => updateParam('agcEnabled', !params.agcEnabled)}
                className={`px-3 py-1 text-xs font-medium rounded-md border transition-colors ${
                  params.agcEnabled
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {params.agcEnabled ? 'AGC ON' : 'AGC OFF'}
              </button>
            </div>
          </div>

          {/* Collapsible Deep Stage Tuning */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              aria-expanded={advancedOpen}
              className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-surface-muted)]/60 hover:bg-[var(--bg-surface-muted)]"
            >
              <span>Additional Stage Parameters</span>
              {advancedOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            {advancedOpen && (
              <div className="p-4 space-y-3 border-t border-[var(--border-hairline)] text-xs">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Antenna &amp; Stations
                </div>
                <MiniSlider label="Wanted amp" valueText={`${params.wantedAmpV.toFixed(2)} V`} min={0.2} max={1.8} step={0.05} value={params.wantedAmpV} onChange={(v) => updateParam('wantedAmpV', v)} />
                <MiniSlider label="Adjacent amp" valueText={`${params.adjacentAmpV.toFixed(2)} V`} min={0} max={1.5} step={0.05} value={params.adjacentAmpV} onChange={(v) => updateParam('adjacentAmpV', v)} />
                <MiniSlider label="Image station amp" valueText={`${params.imageAmpV.toFixed(2)} V`} min={0} max={1.6} step={0.05} value={params.imageAmpV} onChange={(v) => updateParam('imageAmpV', v)} />
                <MiniSlider label="Station separation" valueText={`${params.stationSepHz} Hz`} min={1400} max={4500} step={100} value={params.stationSepHz} onChange={(v) => updateParam('stationSepHz', v)} />
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={params.rfFadingEnabled} onChange={(e) => updateParam('rfFadingEnabled', e.target.checked)} className="accent-[var(--accent-primary)]" />
                  <span>Enable RF envelope fading</span>
                </label>

                <div className="pt-2 border-t border-[var(--border-hairline)] text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Preselector, LO &amp; Mixer
                </div>
                <MiniSlider label="RF tune offset" valueText={`${params.rfTuneOffsetHz >= 0 ? '+' : ''}${params.rfTuneOffsetHz} Hz`} min={-4500} max={4500} step={150} value={params.rfTuneOffsetHz} onChange={(v) => updateParam('rfTuneOffsetHz', v)} />
                <MiniSlider label="RF ripple" valueText={`${params.rfPassbandRippleDb.toFixed(1)} dB`} min={0} max={3} step={0.2} value={params.rfPassbandRippleDb} onChange={(v) => updateParam('rfPassbandRippleDb', v)} />
                <MiniSlider label="LO frequency offset" valueText={`${params.loManualOffsetHz >= 0 ? '+' : ''}${params.loManualOffsetHz} Hz`} min={-1500} max={1500} step={50} value={params.loManualOffsetHz} onChange={(v) => updateParam('loManualOffsetHz', v)} />
                <MiniSlider label="LO amplitude" valueText={`${params.loAmpV.toFixed(2)} V`} min={0.3} max={2.0} step={0.05} value={params.loAmpV} onChange={(v) => updateParam('loAmpV', v)} />
                <MiniSlider label="Mixer gain" valueText={`${params.mixerConversionGain.toFixed(2)}×`} min={0.4} max={2.0} step={0.05} value={params.mixerConversionGain} onChange={(v) => updateParam('mixerConversionGain', v)} />
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={params.loLeakageEnabled} onChange={(e) => updateParam('loLeakageEnabled', e.target.checked)} className="accent-[var(--accent-primary)]" />
                  <span>Imperfect mixer / LO leakage</span>
                </label>

                <div className="pt-2 border-t border-[var(--border-hairline)] text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  IF Strip, AGC &amp; Detector
                </div>
                <MiniSlider label="IF center offset" valueText={`${params.ifCenterOffsetHz >= 0 ? '+' : ''}${params.ifCenterOffsetHz} Hz`} min={-1500} max={1500} step={50} value={params.ifCenterOffsetHz} onChange={(v) => updateParam('ifCenterOffsetHz', v)} />
                <MiniSlider label="IF amp gain" valueText={`${params.ifGainDb >= 0 ? '+' : ''}${params.ifGainDb} dB`} min={-6} max={12} step={1} value={params.ifGainDb} onChange={(v) => updateParam('ifGainDb', v)} />
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={params.ifCompressionEnabled} onChange={(e) => updateParam('ifCompressionEnabled', e.target.checked)} className="accent-[var(--accent-primary)]" />
                  <span>IF soft gain compression</span>
                </label>
                <MiniSlider label="AGC fade depth" valueText={`−${params.agcFadeDepthDb} dB`} min={0} max={24} step={1} value={params.agcFadeDepthDb} onChange={(v) => updateParam('agcFadeDepthDb', v)} />
                <MiniSlider label="AGC burst strength" valueText={`+${params.agcBurstDb} dB`} min={0} max={12} step={0.5} value={params.agcBurstDb} onChange={(v) => updateParam('agcBurstDb', v)} />
                <MiniSlider label="AGC attack" valueText={`${params.agcAttackMs} ms`} min={1} max={20} step={1} value={params.agcAttackMs} onChange={(v) => updateParam('agcAttackMs', v)} />
                <MiniSlider label="AGC release" valueText={`${params.agcReleaseMs} ms`} min={4} max={45} step={1} value={params.agcReleaseMs} onChange={(v) => updateParam('agcReleaseMs', v)} />
                <MiniSlider label="Envelope RC scale" valueText={`×${params.detectorTimeConstScale.toFixed(2)}`} min={0.25} max={4.0} step={0.15} value={params.detectorTimeConstScale} onChange={(v) => updateParam('detectorTimeConstScale', v)} />
                <MiniSlider label="Audio LPF cutoff" valueText={`${params.audioLpfCutoffHz} Hz`} min={250} max={2500} step={50} value={params.audioLpfCutoffHz} onChange={(v) => updateParam('audioLpfCutoffHz', v)} />
                <MiniSlider label="Audio output gain" valueText={`${params.audioOutputGain.toFixed(2)}×`} min={0.4} max={2.0} step={0.05} value={params.audioOutputGain} onChange={(v) => updateParam('audioOutputGain', v)} />
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={params.detectorNonidealEnabled} onChange={(e) => updateParam('detectorNonidealEnabled', e.target.checked)} className="accent-[var(--accent-primary)]" />
                  <span>Detector diode threshold drop</span>
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Preserved Key Spectrum & AGC Analysis Plots */}
        <div className="xl:col-span-8 space-y-4">
          <SpectrumPlot
            title="RF Band, Sliding LO & Image Leakage"
            freqHz={antStage.freqHz}
            traces={[
              { label: 'Antenna band', role: 'carrier', magValues: antStage.magV },
              { label: 'After RF filter', role: 'modulated', magValues: rfStage.magV },
              { label: 'RF passband shape', role: 'theory', magValues: scaledRfFilter, dashed: true },
            ]}
            minFreqHz={0}
            maxFreqHz={26000}
            bandwidthBracketHz={[
              Math.max(0, simData.rfCenterHz - simData.rfFilterBandwidthHz / 2),
              Math.min(26000, simData.rfCenterHz + simData.rfFilterBandwidthHz / 2),
            ]}
            annotations={[
              { x: params.tunedCarrierHz, y: 1.0, label: `fS=${(params.tunedCarrierHz / 1000).toFixed(1)}k` },
              { x: simData.loFreqHz, y: 0.45, label: `fLO=${(simData.loFreqHz / 1000).toFixed(1)}k` },
              ...(!simData.lowSideImageOutOfRange
                ? [{ x: simData.imageFreqHz, y: 0.92, label: `IMG=${(simData.imageFreqHz / 1000).toFixed(1)}k` }]
                : []),
            ]}
            height={235}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SpectrumPlot
              title="Mixer Output at Fixed fIF"
              freqHz={mixStage.freqHz}
              traces={[
                { label: 'Mixer products', role: 'carrier', magValues: mixStage.magV },
                { label: 'Sharp IF output', role: 'modulated', magValues: ifStage.magV },
              ]}
              minFreqHz={0}
              maxFreqHz={16000}
              bandwidthBracketHz={[
                Math.max(0, simData.ifCenterActualHz - params.ifBandwidthHz / 2),
                simData.ifCenterActualHz + params.ifBandwidthHz / 2,
              ]}
              annotations={[
                { x: simData.ifCenterActualHz, y: 0.85, label: `fIF=${(simData.ifCenterActualHz / 1000).toFixed(1)}k` },
              ]}
              height={225}
            />

            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  AGC Fade &amp; Burst Stabilization
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (agcProgress >= 0.99) setAgcProgress(0.06);
                      setAgcAnimating((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    {agcAnimating ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    <span>{agcAnimating ? 'Pause' : 'Animate'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAgcProgress(0.06);
                      setAgcAnimating(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    <RotateCw className="h-3 w-3" />
                    <span>Replay</span>
                  </button>
                </div>
              </div>
              <TheoryCurvePlot
                title="AGC IF Level vs Input"
                xLabel="Time (ms)"
                yLabel="Envelope (V)"
                xUnit="ms"
                yUnit="V"
                series={[
                  { label: 'AGC IF output', role: 'recovered', x: agcSlice.t, y: agcSlice.withAgc },
                  { label: 'Without AGC', role: 'noise', x: agcSlice.t, y: agcSlice.noAgc, dashed: true },
                ]}
                xRange={[0, 50]}
                yRange={[
                  0,
                  Math.ceil(
                    (Math.max(2.6, ...simData.agcRfEnvelopeV, ...simData.agcIfWithGainV) + 0.3) * 2,
                  ) / 2,
                ]}
                kneeAnnotation={{
                  x: agcSlice.t[Math.max(0, agcSlice.t.length - 1)] ?? 0,
                  y: agcSlice.withAgc[Math.max(0, agcSlice.withAgc.length - 1)] ?? 1,
                  label: `Gain ${agcSlice.curGainDb >= 0 ? '+' : ''}${agcSlice.curGainDb.toFixed(1)} dB`,
                }}
                height={185}
              />
            </div>
          </div>

          <OriginalVsRecoveredPlot
            title={`Original vs Recovered Audio (${simData.activeDemodShortLabel} Output)`}
            timeAxisSec={simData.timeAxisSec.slice(0, 1400)}
            originalSamples={simData.messageSamples.slice(0, 1400)}
            recoveredSamples={simData.recoveredSamples.slice(0, 1400)}
            height={200}
          />
        </div>
      </div>

      {/* 6. Synchronized 6-Stage Signal Chain */}
      <SignalChainSection
        title="Whole Superheterodyne Chain (Antenna → RF Preselector → Mixer + LO → IF Filter → Demodulator → Audio)"
        stages={simData.stages}
        maxSpecFreqHz={24000}
        defaultSelectedId="sh-mix"
        selectedId={syncedChainStageId}
        onSelectStage={handleStageSelect}
      />

      {/* 7. Key Observations & Numerical Readouts */}
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">What to notice</h2>
        <ul className="space-y-1.5 text-xs sm:text-sm text-[var(--text-secondary)]">
          {observations.map((obs, idx) => (
            <li key={idx} className="flex gap-2">
              <span className="font-mono text-xs text-[var(--accent-primary)] shrink-0 mt-0.5">
                {idx + 1}.
              </span>
              <span>{obs}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {readouts.map((r) => (
          <div
            key={r.id}
            className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3.5 space-y-1"
          >
            <div className="text-[11px] font-medium text-[var(--text-muted)]">{r.label}</div>
            <div className="text-sm font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {r.measured}
            </div>
            <div className="text-[11px] font-mono text-[var(--text-secondary)]">
              Formula: {r.formula}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)]">{r.definition}</div>
            {r.matchesFormula && (
              <div className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400 pt-0.5">
                <CheckCircle2 className="h-3 w-3" />
                <span>Matches formula</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
