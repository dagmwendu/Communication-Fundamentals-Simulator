import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, GripVertical } from 'lucide-react';
import {
  evaluateThermalNoiseFigure,
  type RfCascadeStageConfig,
  type RfStageKind,
} from '../../engine/noiseAndLink';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BarChartPlot, LevelDiagramPlot, SpectrumPlot, TheoryCurvePlot } from '../plots';

const DEFAULT_STAGES: RfCascadeStageConfig[] = [
  { id: 'lna', name: 'LNA', gainDb: 18, nfDb: 1.5 },
  { id: 'filter', name: 'RF Filter', gainDb: -2.5, nfDb: 2.5 },
  { id: 'mixer', name: 'Mixer', gainDb: -6.0, nfDb: 7.0 },
  { id: 'if-amp', name: 'IF Amp', gainDb: 24, nfDb: 4.5 },
];

export function ThermalNoiseFigurePage() {
  const [bandwidthKhz, setBandwidthKhz] = useState(200);
  const [temperatureK, setTemperatureK] = useState(290);
  const [requiredSnrDb, setRequiredSnrDb] = useState(10);
  const [stages, setStages] = useState<RfCascadeStageConfig[]>(DEFAULT_STAGES);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [selectedStageId, setSelectedStageId] = useState<RfStageKind>('lna');

  const data = useMemo(
    () =>
      evaluateThermalNoiseFigure({
        bandwidthHz: bandwidthKhz * 1000,
        temperatureK,
        requiredSnrDb,
        stages,
      }),
    [bandwidthKhz, temperatureK, requiredSnrDb, stages],
  );

  const reorderStage = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= stages.length) return;
    setStages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const updateStageParam = (id: RfStageKind, patch: Partial<RfCascadeStageConfig>) => {
    setStages((prev) => prev.map((st) => (st.id === id ? { ...st, ...patch } : st)));
  };

  const applyPreset = (order: RfStageKind[]) => {
    setStages((prev) =>
      order
        .map((id) => prev.find((p) => p.id === id) ?? DEFAULT_STAGES.find((d) => d.id === id)!)
        .filter(Boolean),
    );
  };

  const selectedStage = stages.find((s) => s.id === selectedStageId) ?? stages[0];

  const allLevels = data.levelDiagramStages.flatMap((s) => [s.signalDbm, s.noiseFloorDbm]);
  const yMinLevel = Math.floor((Math.min(...allLevels) - 10) / 10) * 10;
  const yMaxLevel = Math.ceil((Math.max(...allLevels) + 12) / 10) * 10;

  const contribBars = data.stageBreakdown.map((st) => ({
    label: st.name,
    value: Number(st.contributionPct.toFixed(1)),
    role: (st.id === data.dominantStageId ? 'noise' : 'carrier') as 'noise' | 'carrier',
  }));

  const resetPage = () => {
    setBandwidthKhz(200);
    setTemperatureK(290);
    setRequiredSnrDb(10);
    setStages(DEFAULT_STAGES);
    setSelectedStageId('lna');
  };

  const readouts: ReadoutItem[] = [
    {
      id: 'ktb',
      label: 'Thermal Noise Power N = kTB',
      measured: data.thermalNoiseDbm.toFixed(2),
      formula: (10 * Math.log10(1.380649e-23 * temperatureK * bandwidthKhz * 1e6)).toFixed(2),
      unit: 'dBm',
      definition: `At T = ${temperatureK} K across B = ${bandwidthKhz} kHz`,
      matchesFormula: true,
    },
    {
      id: 'nf-total',
      label: 'Cascade Noise Figure NF',
      measured: data.totalNoiseFigureDb.toFixed(2),
      formula: (10 * Math.log10(data.totalNoiseFactorLinear)).toFixed(2),
      unit: 'dB',
      definition: `Friis cascade F = ${data.totalNoiseFactorLinear.toFixed(2)} (${data.dominantStageName} dominates ${data.dominantSharePct.toFixed(0)}%)`,
      matchesFormula: true,
    },
    {
      id: 'te',
      label: 'Equivalent Noise Temp Te',
      measured: data.equivalentNoiseTempK.toFixed(0),
      formula: (290 * (data.totalNoiseFactorLinear - 1)).toFixed(0),
      unit: 'K',
      definition: 'Te = T0 (F_total − 1)',
      matchesFormula: true,
    },
    {
      id: 'sensitivity',
      label: 'Receiver Sensitivity Smin',
      measured: data.sensitivityDbm.toFixed(2),
      formula: (data.thermalNoiseDbm + data.totalNoiseFigureDb + requiredSnrDb).toFixed(2),
      unit: 'dBm',
      definition: `Minimum input for ${requiredSnrDb} dB output SNR`,
      matchesFormula: true,
    },
  ];

  const observations = [
    `Doubling bandwidth from ${bandwidthKhz} kHz adds +3.0 dB of thermal noise kTB; lowering temperature from 290 K to 77 K cuts thermal noise by 5.8 dB.`,
    `${data.dominantStageName} currently dominates total noise (${data.dominantSharePct.toFixed(1)}% of added noise power), yielding cascade NF = ${data.totalNoiseFigureDb.toFixed(2)} dB.`,
    stages[0]?.id === 'lna'
      ? `With the low-noise high-gain LNA first (+${stages[0].gainDb} dB), downstream mixer and IF noise are divided by ${Math.pow(10, stages[0].gainDb / 10).toFixed(1)}×.`
      : `Because ${stages[0]?.name} precedes the LNA, early attenuation amplifies downstream noise and degrades receiver sensitivity to ${data.sensitivityDbm.toFixed(1)} dBm.`,
  ];

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Thermal noise and noise figure"
      note="Thermal agitation in every conductor produces flat white noise power N = kTB. When receiver blocks are cascaded, Friis' formula weights each stage's added noise by all preceding gains—so dragging a lossy filter or mixer ahead of the LNA sharply degrades sensitivity."
      formulas={[
        { label: 'Thermal Noise', tex: 'N = k_B T B,\\quad NF = 10\\log_{10}(F)' },
        { label: 'Friis Cascade', tex: 'F_{\\text{tot}} = F_1 + \\frac{F_2 - 1}{G_1} + \\frac{F_3 - 1}{G_1 G_2} + \\cdots' },
      ]}
      visualsAndControls={
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Controls Column */}
          <div className="lg:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5 lg:sticky lg:top-4">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] border-b border-[var(--border-hairline)] pb-2">
              Thermal &amp; Stage Controls
            </h2>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset(['lna', 'filter', 'mixer', 'if-amp'])}
                className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
              >
                LNA First
              </button>
              <button
                type="button"
                onClick={() => applyPreset(['filter', 'lna', 'mixer', 'if-amp'])}
                className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
              >
                Filter First
              </button>
              <button
                type="button"
                onClick={() => applyPreset(['mixer', 'filter', 'lna', 'if-amp'])}
                className="px-2 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]"
              >
                Mixer First
              </button>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Bandwidth B</span>
                <span className="font-mono tabular-nums font-medium">{bandwidthKhz} kHz</span>
              </div>
              <input
                type="range"
                min={5}
                max={500}
                step={5}
                value={bandwidthKhz}
                onChange={(e) => setBandwidthKhz(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Physical Temperature T</span>
                <span className="font-mono tabular-nums font-medium">{temperatureK} K</span>
              </div>
              <input
                type="range"
                min={77}
                max={450}
                step={5}
                value={temperatureK}
                onChange={(e) => setTemperatureK(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Required SNR for Sensitivity</span>
                <span className="font-mono tabular-nums font-medium">{requiredSnrDb} dB</span>
              </div>
              <input
                type="range"
                min={3}
                max={25}
                step={1}
                value={requiredSnrDb}
                onChange={(e) => setRequiredSnrDb(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            {/* Selected stage Gain & NF tuning */}
            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">
                  Tune Selected Stage: {selectedStage.name}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {stages.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStageId(st.id)}
                    className={`px-1.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                      selectedStageId === st.id
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {st.name}
                  </button>
                ))}
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">{selectedStage.name} Gain</span>
                  <span className="font-mono tabular-nums font-medium">
                    {selectedStage.gainDb >= 0 ? `+${selectedStage.gainDb.toFixed(1)}` : selectedStage.gainDb.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-10}
                  max={30}
                  step={0.5}
                  value={selectedStage.gainDb}
                  onChange={(e) => updateStageParam(selectedStage.id, { gainDb: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">{selectedStage.name} Noise Figure</span>
                  <span className="font-mono tabular-nums font-medium">{selectedStage.nfDb.toFixed(1)} dB</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={14}
                  step={0.5}
                  value={selectedStage.nfDb}
                  onChange={(e) => updateStageParam(selectedStage.id, { nfDb: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          </div>

          {/* Visuals Column */}
          <div className="lg:col-span-8 space-y-4">
            {/* Drag-and-Drop Cascade Organizer */}
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Drag-and-Drop Receiver Cascade (Left → Right)
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Drag any stage card or use the arrows to reorder. Highlighted stage dominates total NF.
                  </p>
                </div>
                <div className="text-xs font-mono font-semibold text-[var(--accent-primary)]">
                  Dominant: {data.dominantStageName} ({data.dominantSharePct.toFixed(0)}%)
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {data.stageBreakdown.map((st, idx) => {
                  const isDom = st.id === data.dominantStageId;
                  return (
                    <div
                      key={st.id}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIndex !== null) reorderStage(dragIndex, idx);
                        setDragIndex(null);
                      }}
                      onClick={() => setSelectedStageId(st.id)}
                      className={`cursor-grab active:cursor-grabbing rounded-md p-3 border transition-colors select-none ${
                        isDom
                          ? 'border-amber-500 bg-amber-500/10'
                          : selectedStageId === st.id
                          ? 'border-[var(--accent-primary)] bg-[var(--bg-surface-muted)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5 font-semibold text-xs text-[var(--text-primary)]">
                          <GripVertical className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                          <span>
                            {idx + 1}. {st.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            aria-label={`Move ${st.name} left`}
                            disabled={idx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              reorderStage(idx, idx - 1);
                            }}
                            className="p-0.5 rounded hover:bg-[var(--bg-surface)] disabled:opacity-30"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${st.name} right`}
                            disabled={idx === data.stageBreakdown.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              reorderStage(idx, idx + 1);
                            }}
                            className="p-0.5 rounded hover:bg-[var(--bg-surface)] disabled:opacity-30"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                        <span>G: {st.gainDb >= 0 ? `+${st.gainDb}` : st.gainDb} dB</span>
                        <span>NF: {st.nfDb.toFixed(1)} dB</span>
                      </div>
                      <div className="mt-1.5 text-[11px] font-mono tabular-nums text-[var(--text-primary)]">
                        Cumul. NF: {st.cumulativeNfDb.toFixed(2)} dB
                      </div>
                      <div
                        className={`mt-1 text-[11px] font-medium ${
                          isDom ? 'text-amber-700 dark:text-amber-400' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {isDom ? `Dominant (${st.contributionPct.toFixed(0)}%)` : `Added share: ${st.contributionPct.toFixed(0)}%`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <LevelDiagramPlot
                title="Cascade Level Diagram"
                stages={data.levelDiagramStages}
                yRangeDbm={[yMinLevel, yMaxLevel]}
                height={270}
                testId="friis-level-diagram"
              />

              <SpectrumPlot
                title={`Before vs After RF Spectrum (+${data.totalNoiseFigureDb.toFixed(1)} dB)`}
                freqHz={data.specFreqHz}
                traces={[
                  { label: 'Before RX (Thermal)', role: 'carrier', magValues: data.beforeSpecDb },
                  { label: 'After Cascade (+NF)', role: 'noise', magValues: data.afterSpecDb },
                ]}
                yUnit="dBFS"
                yLabelOverride="Relative Level (dB)"
                yUnitLabel="dB"
                maxFreqHz={8000}
                height={270}
                testId="nf-before-after-spectrum"
              />

              <TheoryCurvePlot
                title="Thermal Noise N = kTB vs B"
                xLabel="Bandwidth B (kHz)"
                yLabel="Noise Power (dBm)"
                xUnit="kHz"
                yUnit="dBm"
                xRange={[1, 500]}
                yRange={[-145, -105]}
                series={[
                  {
                    label: `At T=${temperatureK} K`,
                    role: 'modulated',
                    x: data.bwAxisKhz,
                    y: data.noiseVsBwCurrentDbm,
                  },
                  {
                    label: 'Ref 290 K',
                    role: 'theory',
                    x: data.bwAxisKhz,
                    y: data.noiseVsBwRef290Dbm,
                    dashed: true,
                  },
                ]}
                kneeAnnotation={{
                  x: bandwidthKhz,
                  y: data.thermalNoiseDbm,
                  label: `${data.thermalNoiseDbm.toFixed(1)} dBm`,
                }}
                height={255}
                testId="thermal-vs-bw"
              />

              <TheoryCurvePlot
                title="Thermal Noise N = kTB vs T"
                xLabel="Temperature T (K)"
                yLabel="Noise Power (dBm)"
                xUnit="K"
                yUnit="dBm"
                xRange={[77, 500]}
                yRange={[-145, -105]}
                series={[
                  {
                    label: `At B=${bandwidthKhz} kHz`,
                    role: 'carrier',
                    x: data.tempAxisK,
                    y: data.noiseVsTempDbm,
                  },
                ]}
                kneeAnnotation={{
                  x: temperatureK,
                  y: data.thermalNoiseDbm,
                  label: `${temperatureK}K`,
                }}
                height={255}
                testId="thermal-vs-temp"
              />
            </div>

            <BarChartPlot
              title="Friis Noise Contribution Share per Stage (%)"
              xLabel="Cascade Stage"
              yLabel="Added Share (%)"
              yUnit="%"
              bars={contribBars}
              height={235}
              testId="friis-share-bars"
            />
          </div>
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
