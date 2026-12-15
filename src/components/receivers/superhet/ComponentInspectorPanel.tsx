import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { MathFormula } from '../../MathBlock';
import {
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../../plots';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import {
  MODULATION_META_MAP,
  type SuperhetLabParams,
  type SuperhetLabResult,
} from '../../../engine/superhetLab';
import {
  COMPONENT_META_MAP,
  type SuperhetComponentId,
} from './superhetTypes';

interface ComponentInspectorPanelProps {
  selectedComponent: SuperhetComponentId;
  params: SuperhetLabParams;
  simData: SuperhetLabResult;
}

export function ComponentInspectorPanel({
  selectedComponent,
  params,
  simData,
}: ComponentInspectorPanelProps) {
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);
  const meta = COMPONENT_META_MAP[selectedComponent];
  const [mixerView, setMixerView] = useState<'all' | 'if-focus' | 'sum-focus'>('all');

  const antStage = simData.stages[0];
  const rfStage = simData.stages[1];
  const mixStage = simData.stages[2];
  const ifStage = simData.stages[3];
  const audStage = simData.stages[5];

  const isDemodSelected = selectedComponent === 'detector';
  const displayTitle = isDemodSelected ? simData.activeDemodLabel : meta.title;
  const displayPurpose = isDemodSelected ? simData.activeDemodPurpose : meta.purpose;
  const displayFormula = isDemodSelected ? simData.activeDemodFormulaTex : meta.formulaTex;

  const scaledRfFilter = useMemo(() => {
    const out = new Float32Array(simData.rfFilterCurveMag.length);
    for (let i = 0; i < out.length; i++) out[i] = simData.rfFilterCurveMag[i] * 1.15;
    return out;
  }, [simData.rfFilterCurveMag]);

  const scaledIfFilter = useMemo(() => {
    const out = new Float32Array(simData.ifFilterCurveMag.length);
    for (let i = 0; i < out.length; i++) out[i] = simData.ifFilterCurveMag[i] * 1.15;
    return out;
  }, [simData.ifFilterCurveMag]);

  const activeParamsList = useMemo(() => {
    switch (selectedComponent) {
      case 'antenna':
        return [
          `Mod: ${MODULATION_META_MAP[params.modulationType].shortLabel}`,
          `Stations: ${simData.stations.length}`,
          `Wanted: ${params.wantedAmpV.toFixed(2)} V`,
          `Image: ${params.imageAmpV.toFixed(2)} V`,
          `Noise σn: ${params.noiseRmsV.toFixed(3)} V`,
        ];
      case 'rf-preselector':
        return [
          `Center: ${(simData.rfCenterHz / 1000).toFixed(2)} kHz`,
          `BW: ${(simData.rfFilterBandwidthHz / 1000).toFixed(1)} kHz`,
          `Order: ${params.rfFilterOrder}`,
          `Image Rej: ${simData.imageRejectionDb.toFixed(1)} dB`,
        ];
      case 'local-oscillator':
        return [
          `Injection: ${params.injectionSide}`,
          `fLO: ${(simData.loFreqHz / 1000).toFixed(2)} kHz`,
          `Offset: ${params.loManualOffsetHz >= 0 ? '+' : ''}${params.loManualOffsetHz} Hz`,
          `Amp: ${params.loAmpV.toFixed(2)} V`,
        ];
      case 'mixer':
        return [
          `Gain: ${params.mixerConversionGain.toFixed(2)}×`,
          `fDiff: ${(simData.mixerDiffFreqHz / 1000).toFixed(2)} kHz`,
          `fSum: ${(simData.mixerSumFreqHz / 1000).toFixed(2)} kHz`,
          `LO Leak: ${params.loLeakageEnabled ? 'ON' : 'OFF'}`,
        ];
      case 'if-filter':
        return [
          `Center: ${(simData.ifCenterActualHz / 1000).toFixed(2)} kHz`,
          `BW: ${params.ifBandwidthHz} Hz`,
          `Order: ${params.ifFilterOrder}`,
          `IF Gain: ${params.ifGainDb >= 0 ? '+' : ''}${params.ifGainDb} dB`,
          `AGC: ${simData.agcAppliedGainDb >= 0 ? '+' : ''}${simData.agcAppliedGainDb.toFixed(1)} dB`,
        ];
      case 'detector': {
        const list = [
          `Signal: ${MODULATION_META_MAP[params.modulationType].shortLabel}`,
          `Output SNR: ${simData.outputSnrDb.toFixed(1)} dB`,
          `Corr r: ${simData.outputCorrelation.toFixed(2)}`,
        ];
        if (params.demodulatorId === 'envelope') {
          list.push(`RC ×${params.detectorTimeConstScale.toFixed(2)}`);
          list.push(`Ripple: ${simData.detectorRipplePct.toFixed(1)}%`);
        } else if (params.demodulatorId === 'coherent') {
          list.push(`φ: ${params.detPhaseErrDeg}°`);
          list.push(`Δf: ${params.detFreqErrHz} Hz`);
        } else if (params.demodulatorId === 'squaring' && simData.squarerPeakHz !== null) {
          list.push(`2·fIF lock: ${simData.squarerPeakHz} Hz`);
        } else if (params.demodulatorId === 'pll' || params.demodulatorId === 'costas') {
          list.push(`Loop BW: ${params.pllBandwidthHz} Hz`);
          if (simData.pllFinalPhaseErrDeg !== null) {
            list.push(`Err: ${simData.pllFinalPhaseErrDeg.toFixed(1)}°`);
          }
        } else {
          list.push(`Limiter: ${params.fmLimiterEnabled ? 'ON' : 'OFF'}`);
        }
        return list;
      }
      case 'audio-amp':
        return [
          `Audio LPF: ${params.audioLpfCutoffHz} Hz`,
          `Gain: ${params.audioOutputGain.toFixed(2)}×`,
          `Output SNR: ${simData.outputSnrDb.toFixed(1)} dB`,
        ];
      case 'agc-path':
        return [
          `State: ${params.agcEnabled ? 'ON' : 'OFF'}`,
          `Attack / Rel: ${params.agcAttackMs} / ${params.agcReleaseMs} ms`,
          `Target: ${params.agcTargetV.toFixed(2)} V`,
          `Fade / Burst: −${params.agcFadeDepthDb} / +${params.agcBurstDb} dB`,
        ];
    }
  }, [selectedComponent, params, simData]);

  const timeSliceEnd = 1024;
  const tShort = simData.timeAxisSec.slice(0, timeSliceEnd);

  return (
    <div
      data-testid="superhet-inspector-panel"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4"
    >
      {/* Compact Header */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pb-3 border-b border-[var(--border-hairline)] items-center">
        <div className="lg:col-span-7 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ backgroundColor: meta.roleColorHex }}
            />
            <h2 className="text-base font-bold text-[var(--text-primary)]">{displayTitle}</h2>
            {meta.isBranch && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] text-[var(--text-muted)]">
                {meta.id === 'agc-path' ? 'Feedback Control Path' : 'Separate Oscillator Branch'}
              </span>
            )}
            {isDemodSelected && (
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                  simData.isCompatible
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-400 dark:border-amber-700'
                }`}
              >
                {simData.isCompatible ? 'Matched to IF signal' : 'Incompatible pairing'}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)]">{displayPurpose}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
            <span>
              <strong className="text-[var(--text-secondary)]">In:</strong> {meta.inputs.join(' · ')}
            </span>
            <span>
              <strong className="text-[var(--text-secondary)]">Out:</strong> {meta.outputDesc}
            </span>
          </div>
          {isDemodSelected && (
            <div className="pt-1">
              <button
                type="button"
                data-testid="superhet-learn-more-link"
                onClick={() => navigateTopic(simData.learnMoreTopicId)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                <span>Learn more about this demodulator → {simData.learnMoreTopicTitle}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-2">
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 text-xs overflow-x-auto">
            <MathFormula tex={displayFormula} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {activeParamsList.map((txt) => (
              <span
                key={txt}
                className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
              >
                {txt}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Component-specific real DSP plots */}
      {selectedComponent === 'antenna' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="Antenna Composite RF Signal (Time)"
            timeAxisSec={tShort}
            traces={[{ label: 'v_ant(t)', role: 'carrier', samples: antStage.timeSamples.slice(0, timeSliceEnd) }]}
            height={235}
          />
          <SpectrumPlot
            title="Antenna Received RF Band Spectrum"
            freqHz={antStage.freqHz}
            traces={[{ label: 'Antenna band', role: 'carrier', magValues: antStage.magV }]}
            minFreqHz={0}
            maxFreqHz={26000}
            annotations={[
              { x: simData.wantedCarrierHz, y: params.wantedAmpV, label: `fS=${(simData.wantedCarrierHz / 1000).toFixed(1)}k` },
              ...(!simData.lowSideImageOutOfRange
                ? [{ x: simData.imageFreqHz, y: params.imageAmpV, label: `IMG=${(simData.imageFreqHz / 1000).toFixed(1)}k` }]
                : []),
            ]}
            height={235}
          />
        </div>
      )}

      {selectedComponent === 'rf-preselector' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="RF Input vs Preselector Filtered Output"
            timeAxisSec={tShort}
            traces={[
              { label: 'Antenna input', role: 'carrier', samples: antStage.timeSamples.slice(0, timeSliceEnd) },
              { label: 'RF filtered', role: 'modulated', samples: rfStage.timeSamples.slice(0, timeSliceEnd) },
            ]}
            height={235}
          />
          <SpectrumPlot
            title="RF Preselector Response & Image Rejection"
            freqHz={rfStage.freqHz}
            traces={[
              { label: 'Input spectrum', role: 'carrier', magValues: antStage.magV },
              { label: 'After RF filter', role: 'modulated', magValues: rfStage.magV },
              { label: '|H_RF(f)|', role: 'theory', magValues: scaledRfFilter, dashed: true },
            ]}
            minFreqHz={0}
            maxFreqHz={26000}
            bandwidthBracketHz={[
              Math.max(0, simData.rfCenterHz - simData.rfFilterBandwidthHz / 2),
              Math.min(26000, simData.rfCenterHz + simData.rfFilterBandwidthHz / 2),
            ]}
            annotations={[
              { x: simData.rfCenterHz, y: 1.0, label: `Tuned ${(simData.rfCenterHz / 1000).toFixed(1)}k` },
              ...(!simData.lowSideImageOutOfRange
                ? [{ x: simData.imageFreqHz, y: 0.85, label: `IMG −${simData.imageRejectionDb.toFixed(0)} dB` }]
                : []),
            ]}
            height={235}
          />
        </div>
      )}

      {selectedComponent === 'local-oscillator' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="Local Oscillator Waveform v_LO(t) (Separate Branch)"
            timeAxisSec={simData.timeAxisSec.slice(0, 320)}
            traces={[{ label: 'v_LO(t)', role: 'theory', samples: simData.loSamples.slice(0, 320) }]}
            height={235}
          />
          <SpectrumPlot
            title="Local Oscillator Spectrum"
            freqHz={simData.loFreqAxisHz}
            traces={[{ label: '|V_LO(f)|', role: 'theory', magValues: simData.loMagV }]}
            minFreqHz={0}
            maxFreqHz={26000}
            annotations={[
              { x: simData.loFreqHz, y: params.loAmpV, label: `fLO=${(simData.loFreqHz / 1000).toFixed(2)}k` },
              { x: simData.wantedCarrierHz, y: 0.5, label: `fS=${(simData.wantedCarrierHz / 1000).toFixed(1)}k` },
            ]}
            height={235}
          />
        </div>
      )}

      {selectedComponent === 'mixer' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--text-secondary)]">
              <strong className="font-mono text-teal-600 dark:text-teal-400">
                f_diff = {(simData.mixerDiffFreqHz / 1000).toFixed(2)} kHz
              </strong>{' '}
              (target {(simData.ifFreqHz / 1000).toFixed(2)} kHz) ·{' '}
              <strong className="font-mono text-purple-600 dark:text-purple-400">
                f_sum = {(simData.mixerSumFreqHz / 1000).toFixed(2)} kHz
              </strong>
            </span>
            <div className="inline-flex rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-0.5 text-[11px]">
              {(
                [
                  ['all', 'Full Band'],
                  ['if-focus', 'Zoom Diff / IF'],
                  ['sum-focus', 'Zoom Sum'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setMixerView(k)}
                  className={`px-2 py-0.5 rounded font-medium ${
                    mixerView === k
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title="Mixer Output Waveform v_M(t)"
              timeAxisSec={simData.timeAxisSec.slice(0, 640)}
              traces={[{ label: 'v_M(t) = RF × LO', role: 'carrier', samples: mixStage.timeSamples.slice(0, 640) }]}
              height={235}
            />
            <SpectrumPlot
              title="Mixer Output Spectrum (Before IF Filtering)"
              freqHz={mixStage.freqHz}
              traces={[
                { label: 'Mixer output', role: 'carrier', magValues: mixStage.magV },
                { label: 'After IF filter', role: 'modulated', magValues: ifStage.magV },
              ]}
              minFreqHz={mixerView === 'sum-focus' ? Math.max(0, simData.mixerSumFreqHz - 6000) : 0}
              maxFreqHz={
                mixerView === 'if-focus'
                  ? Math.max(10000, simData.ifFreqHz + 5500)
                  : mixerView === 'sum-focus'
                  ? Math.min(32000, simData.mixerSumFreqHz + 6000)
                  : 28000
              }
              annotations={[
                { x: simData.mixerDiffFreqHz, y: 0.9, label: `Diff=${(simData.mixerDiffFreqHz / 1000).toFixed(1)}k` },
                { x: simData.mixerSumFreqHz, y: 0.75, label: `Sum=${(simData.mixerSumFreqHz / 1000).toFixed(1)}k` },
                ...(params.loLeakageEnabled
                  ? [{ x: simData.loFreqHz, y: 0.4, label: 'LO leak' }]
                  : []),
              ]}
              height={235}
            />
          </div>
        </div>
      )}

      {selectedComponent === 'if-filter' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="IF Waveform Before vs After Filtering"
            timeAxisSec={tShort}
            traces={[
              { label: 'Mixer out (pre-IF)', role: 'carrier', samples: mixStage.timeSamples.slice(0, timeSliceEnd) },
              { label: 'Filtered IF out', role: 'modulated', samples: ifStage.timeSamples.slice(0, timeSliceEnd) },
            ]}
            envelopeUpper={ifStage.envelopeUpper?.slice(0, timeSliceEnd)}
            envelopeLower={ifStage.envelopeLower?.slice(0, timeSliceEnd)}
            height={235}
          />
          <SpectrumPlot
            title="Fixed IF Filter Response & Isolated Channel"
            freqHz={ifStage.freqHz}
            traces={[
              { label: 'Mixer spectrum', role: 'carrier', magValues: mixStage.magV },
              { label: 'Filtered IF', role: 'modulated', magValues: ifStage.magV },
              { label: '|H_IF(f)|', role: 'theory', magValues: scaledIfFilter, dashed: true },
            ]}
            minFreqHz={0}
            maxFreqHz={12000}
            bandwidthBracketHz={[
              Math.max(0, simData.ifCenterActualHz - params.ifBandwidthHz / 2),
              simData.ifCenterActualHz + params.ifBandwidthHz / 2,
            ]}
            annotations={[
              { x: simData.ifCenterActualHz, y: 0.9, label: `fIF=${(simData.ifCenterActualHz / 1000).toFixed(2)}k` },
            ]}
            height={235}
          />
        </div>
      )}

      {selectedComponent === 'detector' && (
        <div className="space-y-4">
          {simData.demodWarning && (
            <div className="flex items-start gap-2 rounded-md border border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{simData.demodWarning}</span>
            </div>
          )}

          {/* Row 1: Input IF Waveform & Spectrum */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title="Demodulator Input: IF Filter Output"
              timeAxisSec={tShort}
              traces={[
                { label: 'IF input v_IF(t)', role: 'modulated', samples: simData.ifFilteredSamples.slice(0, timeSliceEnd) },
              ]}
              height={215}
            />
            <SpectrumPlot
              title="Demodulator Input IF Spectrum"
              freqHz={ifStage.freqHz}
              traces={[{ label: '|V_IF(f)|', role: 'modulated', magValues: ifStage.magV }]}
              minFreqHz={0}
              maxFreqHz={10000}
              annotations={[
                { x: simData.ifCenterActualHz, y: 0.85, label: `fIF=${(simData.ifCenterActualHz / 1000).toFixed(2)}k` },
              ]}
              height={215}
            />
          </div>

          {/* Row 2: Original vs Recovered Message — full width because it renders 2 internal sub-plots */}
          <OriginalVsRecoveredPlot
            title={`Original vs Recovered (${simData.activeDemodShortLabel})`}
            timeAxisSec={simData.timeAxisSec.slice(0, 1400)}
            originalSamples={simData.messageSamples.slice(0, 1400)}
            recoveredSamples={simData.recoveredSamples.slice(0, 1400)}
            height={215}
          />

          {/* Row 3: Recovered Spectrum + Supported Transfer / Characteristic Curve */}
          <div className={`grid grid-cols-1 gap-4 ${simData.demodTransferCurve ? 'lg:grid-cols-2' : ''}`}>
            <SpectrumPlot
              title="Recovered Baseband Spectrum"
              freqHz={simData.recoveredFreqHz}
              traces={[
                { label: 'Recovered output', role: 'recovered', magValues: simData.recoveredMagV },
              ]}
              minFreqHz={0}
              maxFreqHz={3200}
              annotations={[
                { x: params.messageFreqHz, y: 0.8, label: `fm=${params.messageFreqHz} Hz` },
                { x: params.audioLpfCutoffHz, y: 0.35, label: `LPF=${params.audioLpfCutoffHz}` },
              ]}
              height={215}
            />
            {simData.demodTransferCurve && (
              <TheoryCurvePlot
                title={simData.demodTransferCurve.title}
                xLabel={simData.demodTransferCurve.xLabel}
                yLabel={simData.demodTransferCurve.yLabel}
                xUnit={simData.demodTransferCurve.xUnit}
                yUnit={simData.demodTransferCurve.yUnit}
                series={simData.demodTransferCurve.series}
                xRange={
                  simData.demodTransferCurve.xRange ?? [
                    Math.min(...(simData.demodTransferCurve.series[0]?.x ?? [0])),
                    Math.max(...(simData.demodTransferCurve.series[0]?.x ?? [1])),
                  ]
                }
                yRange={
                  simData.demodTransferCurve.yRange ?? [
                    Math.floor(
                      Math.min(
                        0,
                        ...simData.demodTransferCurve.series.flatMap((s) => s.y),
                      ),
                    ),
                    Math.ceil(
                      Math.max(
                        1,
                        ...simData.demodTransferCurve.series.flatMap((s) => s.y),
                      ) * 1.15,
                    ),
                  ]
                }
                height={215}
              />
            )}
          </div>

          {/* Row 4: Compact Demodulator Output Measurements Bar */}
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3.5 py-2.5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-2 text-xs">
            <div className="flex flex-col">
              <span className="text-[10.5px] text-[var(--text-muted)]">Output SNR</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]">{simData.outputSnrDb.toFixed(1)} dB</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10.5px] text-[var(--text-muted)]">Correlation r</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]">{simData.outputCorrelation.toFixed(2)}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10.5px] text-[var(--text-muted)]">IF Ripple</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]">{simData.detectorRipplePct.toFixed(1)}%</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10.5px] text-[var(--text-muted)]">IF SNR</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]">{simData.ifSnrDb.toFixed(1)} dB</span>
            </div>
            {simData.pllFinalPhaseErrDeg !== null && (
              <div className="flex flex-col">
                <span className="text-[10.5px] text-[var(--text-muted)]">Phase Err</span>
                <span className="font-mono font-semibold text-[var(--text-primary)]">{simData.pllFinalPhaseErrDeg.toFixed(1)}°</span>
              </div>
            )}
            {simData.squarerPeakHz !== null && (
              <div className="flex flex-col">
                <span className="text-[10.5px] text-[var(--text-muted)]">2·fIF Peak</span>
                <span className="font-mono font-semibold text-[var(--text-primary)]">{simData.squarerPeakHz} Hz</span>
              </div>
            )}
            <div className="flex flex-col">
              <span className="text-[10.5px] text-[var(--text-muted)]">Injection</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {simData.sidebandInvertedAtIf ? 'High-side (inv.)' : 'Low-side'}
              </span>
            </div>
          </div>
        </div>
      )}

      {selectedComponent === 'audio-amp' && (
        <div className="space-y-4">
          <OriginalVsRecoveredPlot
            title="Original Message vs Recovered Audio Output"
            timeAxisSec={simData.timeAxisSec.slice(0, 1400)}
            originalSamples={simData.messageSamples.slice(0, 1400)}
            recoveredSamples={simData.recoveredSamples.slice(0, 1400)}
            height={225}
          />
          <SpectrumPlot
            title="Recovered Audio Spectrum"
            freqHz={audStage.freqHz}
            traces={[{ label: '|Audio(f)|', role: 'recovered', magValues: audStage.magV }]}
            minFreqHz={0}
            maxFreqHz={4000}
            annotations={[
              { x: params.messageFreqHz, y: 0.85, label: `fm=${params.messageFreqHz} Hz` },
              { x: params.audioLpfCutoffHz, y: 0.4, label: `LPF=${params.audioLpfCutoffHz} Hz` },
            ]}
            height={215}
          />
        </div>
      )}

      {selectedComponent === 'agc-path' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TheoryCurvePlot
            title="AGC Envelope Response (ON vs OFF)"
            xLabel="Time (ms)"
            yLabel="Envelope (V)"
            xUnit="ms"
            yUnit="V"
            series={[
              { label: 'Input RF envelope', role: 'carrier', x: simData.agcTimeMs, y: simData.agcRfEnvelopeV, dashed: true },
              { label: 'With AGC loop', role: 'recovered', x: simData.agcTimeMs, y: simData.agcIfWithGainV },
              { label: 'AGC OFF', role: 'noise', x: simData.agcTimeMs, y: simData.agcIfNoGainV },
            ]}
            xRange={[0, 50]}
            yRange={[
              0,
              Math.ceil(
                (Math.max(2.6, ...simData.agcRfEnvelopeV, ...simData.agcIfWithGainV) + 0.3) * 2,
              ) / 2,
            ]}
            height={235}
          />
          <TheoryCurvePlot
            title="AGC Control Voltage V_ctrl(t) & Gain G(t)"
            xLabel="Time (ms)"
            yLabel="Gain (dB) / V_ctrl (V)"
            xUnit="ms"
            yUnit="dB/V"
            series={[
              { label: 'Gain G(t) (dB)', role: 'modulated', x: simData.agcTimeMs, y: simData.agcGainDb },
              { label: 'Control V_ctrl (V)', role: 'theory', x: simData.agcTimeMs, y: simData.agcControlVoltageV, dashed: true },
            ]}
            xRange={[0, 50]}
            yRange={[Math.min(-18, params.agcMinGainDb - 2), Math.max(24, params.agcMaxGainDb + 2)]}
            height={235}
          />
        </div>
      )}
    </div>
  );
}
