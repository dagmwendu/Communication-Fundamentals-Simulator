import { useCallback, useMemo, useState } from 'react';
import {
  DEFAULT_TRADEOFF_PARAMS,
  evaluateTradeoffLab,
  getPresetById,
  type PriorityWeights,
  type SchemeId,
  type TradeoffLabParams,
  type TradeoffPresetId,
} from '../../engine/schemesTradeoffLab';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { useSsbAudio } from '../am/ssb/useSsbAudio';
import {
  ControlGroupsPanel,
  RequirementsChallengeSection,
  SignalSpectrumLabSection,
  TradeoffAnalyticsSection,
} from './compare';

export function ComparingSchemesPage() {
  const [params, setParams] = useState<TradeoffLabParams>(() => ({
    ...DEFAULT_TRADEOFF_PARAMS,
    requirements: { ...DEFAULT_TRADEOFF_PARAMS.requirements },
    weights: { ...DEFAULT_TRADEOFF_PARAMS.weights },
  }));
  const [activeInspectorId, setActiveInspectorId] = useState<SchemeId>('FM');
  const [audioFileName, setAudioFileName] = useState<string | null>(null);

  const result = useMemo(() => evaluateTradeoffLab(params), [params]);

  const inspectedScheme = useMemo(
    () => result.schemes.find((s) => s.id === activeInspectorId) ?? result.schemes[0],
    [activeInspectorId, result.schemes],
  );

  const { playingTarget, togglePlay, stop } = useSsbAudio({
    sampleRateHz: Math.min(48000, Math.max(12000, Math.round(result.sampleRateSimHz / 2))),
    messageSamples: result.messageSamples,
    recoveredSamples: inspectedScheme.recoveredWaveform,
  });

  const handleSelectPreset = useCallback((id: TradeoffPresetId) => {
    const preset = getPresetById(id);
    setParams((prev) => ({
      useCase: preset.id,
      ...preset.params,
      requirements: { ...preset.params.requirements },
      weights: { ...preset.params.weights },
      customAudioSamples: prev.customAudioSamples ?? null,
      customAudioSampleRateHz: prev.customAudioSampleRateHz,
    }));
    if (preset.id === 'am-mw') setActiveInspectorId('AM');
    else if (preset.id === 'hf-voice') setActiveInspectorId('SSB-SC');
    else if (preset.id === 'tv-video') setActiveInspectorId('VSB');
    else if (preset.id === 'dsb-subcarrier') setActiveInspectorId('DSB-SC');
    else if (preset.id === 'pm-telemetry') setActiveInspectorId('PM');
    else setActiveInspectorId('FM');
  }, []);

  const handleUpdateParams = useCallback((patch: Partial<TradeoffLabParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateRequirements = useCallback(
    (patch: Partial<TradeoffLabParams['requirements']>) => {
      setParams((prev) => ({
        ...prev,
        requirements: { ...prev.requirements, ...patch },
      }));
    },
    [],
  );

  const handleUpdateWeights = useCallback((patch: Partial<PriorityWeights>) => {
    setParams((prev) => ({
      ...prev,
      weights: { ...prev.weights, ...patch },
    }));
  }, []);

  const handleAudioFileLoaded = useCallback(
    (samples: Float32Array, sampleRate: number, fileName: string) => {
      setAudioFileName(fileName);
      setParams((prev) => ({
        ...prev,
        messageKind: 'audio-file',
        customAudioSamples: samples,
        customAudioSampleRateHz: sampleRate,
      }));
    },
    [],
  );

  const resetPage = useCallback(() => {
    stop();
    setAudioFileName(null);
    setActiveInspectorId('FM');
    setParams({
      ...DEFAULT_TRADEOFF_PARAMS,
      requirements: { ...DEFAULT_TRADEOFF_PARAMS.requirements },
      weights: { ...DEFAULT_TRADEOFF_PARAMS.weights },
    });
  }, [stop]);

  const amMetric = result.schemes.find((s) => s.id === 'AM')!;
  const dsbMetric = result.schemes.find((s) => s.id === 'DSB-SC')!;
  const ssbMetric = result.schemes.find((s) => s.id === 'SSB-SC')!;
  const vsbMetric = result.schemes.find((s) => s.id === 'VSB')!;
  const fmMetric = result.schemes.find((s) => s.id === 'FM')!;
  const pmMetric = result.schemes.find((s) => s.id === 'PM')!;

  const readouts: ReadoutItem[] = [
    {
      id: 'cmp-bw',
      label: 'SSB vs VSB vs AM vs FM/PM Occupied BW',
      measured: `${ssbMetric.occupiedBwKhz.toFixed(1)} / ${vsbMetric.occupiedBwKhz.toFixed(1)} / ${amMetric.occupiedBwKhz.toFixed(1)} / ${fmMetric.occupiedBwKhz.toFixed(1)}`,
      formula: `${result.messageBwKhz.toFixed(1)} / ${(result.messageBwKhz * (1 + params.vsbVestigeFrac)).toFixed(1)} / ${(2 * result.messageBwKhz).toFixed(1)} / ${(2 * (fmMetric.fmPeakDevKhz + result.messageBwKhz)).toFixed(1)}`,
      unit: 'kHz',
      definition: `PM Carson BW ≈ ${pmMetric.occupiedBwKhz.toFixed(1)} kHz (Δf_PM = ${pmMetric.pmPeakDevKhz.toFixed(1)} kHz from max|dm/dt|). Channel B_ch = ${params.availableChannelBwKhz.toFixed(1)} kHz.`,
      matchesFormula: true,
    },
    {
      id: 'cmp-eff',
      label: 'Info-Bearing Power Share (AM vs Suppressed / Angle)',
      measured: `${amMetric.infoBearingPowerPct.toFixed(1)}% vs 100%`,
      formula: `${((100 * params.amModIndexMu * params.amModIndexMu * result.messageRmsNorm * result.messageRmsNorm) / (1 + params.amModIndexMu * params.amModIndexMu * result.messageRmsNorm * result.messageRmsNorm)).toFixed(1)}% vs 100%`,
      unit: '%',
      definition: `Part A sideband share vs Part B PA: AM/DSB/SSB/VSB require linear PA; FM/PM stay constant envelope (${fmMetric.paClippingDistortionPct.toFixed(1)}% clipping).`,
      matchesFormula: true,
    },
    {
      id: 'cmp-snr-lin',
      label: 'Linear Coherent & Envelope Output SNR (AM / DSB / SSB / VSB)',
      measured: `${amMetric.measuredOutputSnrDb.toFixed(1)} / ${dsbMetric.measuredOutputSnrDb.toFixed(1)} / ${ssbMetric.measuredOutputSnrDb.toFixed(1)} / ${vsbMetric.measuredOutputSnrDb.toFixed(1)}`,
      formula: `${amMetric.theoryOutputSnrDb.toFixed(1)} / ${dsbMetric.theoryOutputSnrDb.toFixed(1)} / ${ssbMetric.theoryOutputSnrDb.toFixed(1)} / ${vsbMetric.theoryOutputSnrDb.toFixed(1)}`,
      unit: 'dB',
      definition: `Measured SNR_out at γ = ${params.inputSnrDb} dB including fading (${params.fadingDepthPct}%), LO error (φ=${params.loPhaseErrorDeg}°, Δf=${params.loFreqOffsetHz} Hz), & channel truncation.`,
      matchesFormula: Math.abs(ssbMetric.measuredOutputSnrDb - ssbMetric.theoryOutputSnrDb) < 5,
    },
    {
      id: 'cmp-snr-angle',
      label: `FM vs PM Output SNR (β_FM=${fmMetric.fmBeta.toFixed(2)}, β_p=${pmMetric.pmBetaRad.toFixed(2)} rad)`,
      measured: `${fmMetric.measuredOutputSnrDb.toFixed(1)} / ${pmMetric.measuredOutputSnrDb.toFixed(1)}`,
      formula: `${fmMetric.theoryOutputSnrDb.toFixed(1)} / ${pmMetric.theoryOutputSnrDb.toFixed(1)}`,
      unit: 'dB',
      definition: `${fmMetric.isBelowThreshold ? 'Below FM threshold knee!' : `FM gain ${(fmMetric.measuredOutputSnrDb - params.inputSnrDb).toFixed(1)} dB`} · PM tracks phase with ${params.pmPhaseTrackErrDeg}° jitter.`,
      matchesFormula: !fmMetric.isBelowThreshold,
    },
  ];

  const observations = [
    `All 6 modulation chains (AM, DSB-SC, SSB-SC, VSB, FM, PM) process the identical baseband waveform simultaneously under ${params.txNormMode.replace(/-/g, ' ')} and ${params.noiseBasis.replace(/-/g, ' ')} fairness normalization.`,
    `Bandwidth vs SNR trade-off: SSB-SC packs into ${ssbMetric.occupiedBwKhz.toFixed(1)} kHz (= W) with ${ssbMetric.measuredOutputSnrDb.toFixed(1)} dB SNR_out, VSB expands slightly to ${vsbMetric.occupiedBwKhz.toFixed(1)} kHz to preserve near-DC sync pulses (max |H(fc+f)+H(fc−f)−1| = ${result.vsbFilter.maxComplementDeviation.toFixed(3)}), while FM expands to ${fmMetric.occupiedBwKhz.toFixed(1)} kHz for ${fmMetric.measuredOutputSnrDb.toFixed(1)} dB SNR_out.`,
    `PM vs FM distinction: FM peak deviation stays Δf_FM = kf·Am = ${fmMetric.fmPeakDevKhz.toFixed(1)} kHz regardless of modulating frequency fm, whereas PM deviation Δf_PM = (kp/2π)·max|dm/dt| = ${pmMetric.pmPeakDevKhz.toFixed(1)} kHz scales proportionally with fm.`,
    `Current trade-off leader (${result.bestCandidateId}): ${result.dynamicExplanation}`,
  ];

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Comparing the schemes"
      note="Compare all six analog modulation systems—Conventional AM, DSB-SC, SSB-SC, VSB, FM, and analog PM—side by side by adjusting the live parameters below. Observe how bandwidth, power efficiency, SNR, fidelity, and receiver complexity trade off under the same signal, channel, and receiver conditions."
      formulas={[
        {
          label: 'Bandwidth Ladder & FM/PM Deviation',
          tex: 'B_{\\text{SSB}}=W < B_{\\text{VSB}}=W+f_v < B_{\\text{AM/DSB}}=2W,\\quad B_{\\text{FM}}\\approx 2(k_f A_m+W),\\quad B_{\\text{PM}}\\approx 2\\!\\left(\\frac{k_p}{2\\pi}\\max|\\dot{m}|+W\\right)',
        },
        {
          label: 'Power Efficiency & Output SNR',
          tex: '\\eta_{\\text{AM}}=\\frac{\\mu^2\\overline{m_n^2}}{1+\\mu^2\\overline{m_n^2}},\\quad \\text{SNR}_{\\text{DSB/SSB}}=\\gamma,\\quad \\text{SNR}_{\\text{FM}}\\approx \\frac{3}{2}\\beta^2\\gamma\\;(\\text{above threshold}),\\quad H(f_c+f)+H(f_c-f)=1',
        },
      ]}
      visualsAndControls={
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 space-y-4">
            <ControlGroupsPanel
              params={params}
              result={result}
              activeInspectorId={activeInspectorId}
              playingTarget={playingTarget}
              audioFileName={audioFileName}
              onSelectPreset={handleSelectPreset}
              onUpdateParams={handleUpdateParams}
              onUpdateRequirements={handleUpdateRequirements}
              onUpdateWeights={handleUpdateWeights}
              onToggleAudio={togglePlay}
              onAudioFileLoaded={handleAudioFileLoaded}
            />
          </div>

          <div className="lg:col-span-8 space-y-5">
            <RequirementsChallengeSection
              result={result}
              onSelectInspector={setActiveInspectorId}
              onUpdateWeights={handleUpdateWeights}
            />

            <SignalSpectrumLabSection
              result={result}
              activeInspectorId={activeInspectorId}
              onSelectInspector={setActiveInspectorId}
            />

            <TradeoffAnalyticsSection result={result} />
          </div>
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
