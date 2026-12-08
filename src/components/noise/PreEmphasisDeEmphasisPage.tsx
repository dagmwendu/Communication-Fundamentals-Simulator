import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { computeStageSpectrum } from '../../engine/amplitudeModulation';
import { evaluatePreDeEmphasis, type EmphasisPreset } from '../../engine/noiseAndLink';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BlockFlowExplorer, type BlockFlowNode } from '../am/BlockFlowExplorer';
import { useChainAudio } from '../am/useChainAudio';
import { BarChartPlot, OriginalVsRecoveredPlot, TheoryCurvePlot } from '../plots';

const DEFAULTS = {
  preset: '75us' as EmphasisPreset,
  tauUs: 75,
  audioBwKhz: 15,
  requiredOutputSnrDb: 50,
  inputSnrDb: 28,
  fmToneHz: 8000,
};

export function PreEmphasisDeEmphasisPage() {
  const [preset, setPreset] = useState<EmphasisPreset>(DEFAULTS.preset);
  const [tauUs, setTauUs] = useState(DEFAULTS.tauUs);
  const [audioBwKhz, setAudioBwKhz] = useState(DEFAULTS.audioBwKhz);
  const [requiredOutputSnrDb, setRequiredOutputSnrDb] = useState(DEFAULTS.requiredOutputSnrDb);
  const [inputSnrDb, setInputSnrDb] = useState(DEFAULTS.inputSnrDb);
  const [fmToneHz, setFmToneHz] = useState(DEFAULTS.fmToneHz);
  const [filterPlotView, setFilterPlotView] = useState<'bode' | 'two-sided'>('bode');
  const [sweepingFreq, setSweepingFreq] = useState(false);

  const data = useMemo(
    () =>
      evaluatePreDeEmphasis({
        tauUs,
        audioBwKhz,
        requiredOutputSnrDb,
        inputSnrDb,
        fmToneHz,
      }),
    [tauUs, audioBwKhz, requiredOutputSnrDb, inputSnrDb, fmToneHz],
  );

  useEffect(() => {
    if (!sweepingFreq) return;
    const id = window.setInterval(() => {
      setFmToneHz((prev) => {
        const next = prev + 750;
        return next > audioBwKhz * 1000 ? 500 : next;
      });
    }, 320);
    return () => window.clearInterval(id);
  }, [sweepingFreq, audioBwKhz]);

  const noPeNoiseRms = Number(
    Math.min(1.2, 1 / Math.pow(10, Math.max(2, data.chain.measuredSnrNoPeDb) / 20)).toFixed(4),
  );
  const withPeNoiseRms = Number(
    Math.min(0.6, 1 / Math.pow(10, Math.max(4, data.chain.measuredSnrWithPeDb) / 20)).toFixed(4),
  );

  // Dedicated two-button monitor via useChainAudio (original = No PE/DE hiss, recovered = With PE/DE clean)
  const audioMonitor = useChainAudio({
    sourceKind: 'audio-chord',
    messageFreqHz: Math.min(950, Math.max(220, Math.round(fmToneHz / 12))),
    messageAmpV: 1.0,
    attenuationDb: 0,
    noiseRmsV: withPeNoiseRms,
    fmClickRatePerSec: 0,
  });

  const hissMonitor = useChainAudio({
    sourceKind: 'audio-chord',
    messageFreqHz: Math.min(950, Math.max(220, Math.round(fmToneHz / 12))),
    messageAmpV: 1.0,
    attenuationDb: 0,
    noiseRmsV: noPeNoiseRms,
    fmClickRatePerSec: 0,
  });

  const selectPreset = (p: EmphasisPreset) => {
    setPreset(p);
    setTauUs(p === '50us' ? 50 : 75);
  };

  const resetPage = () => {
    audioMonitor.stop();
    hissMonitor.stop();
    setSweepingFreq(false);
    setFilterPlotView('bode');
    setPreset(DEFAULTS.preset);
    setTauUs(DEFAULTS.tauUs);
    setAudioBwKhz(DEFAULTS.audioBwKhz);
    setRequiredOutputSnrDb(DEFAULTS.requiredOutputSnrDb);
    setInputSnrDb(DEFAULTS.inputSnrDb);
    setFmToneHz(DEFAULTS.fmToneHz);
  };

  const blockSpectra = useMemo(() => {
    const fs = data.chain.sampleRateHz;
    return {
      orig: computeStageSpectrum(data.chain.audioOriginal, fs),
      preTx: computeStageSpectrum(data.chain.preEmphasizedTx, fs),
      discNoisy: computeStageSpectrum(data.chain.discNoisyWithPe, fs),
      deRx: computeStageSpectrum(data.chain.deEmphasizedRecovered, fs),
    };
  }, [data.chain]);

  const audioSlice = 280; // ~5.8 ms at 48 kHz shows 450 Hz, 1800 Hz, and kHz probe tone cleanly
  const specViewMaxHz = Math.min(20000, Math.max(8000, audioBwKhz * 1150));

  const blocks: BlockFlowNode[] = useMemo(
    () => [
      {
        id: 'pe-src',
        section: 'modulator',
        diagramTitle: 'Block 1 · Audio m(t)',
        diagramSymbol: `Probe ${(fmToneHz / 1000).toFixed(1)}k`,
        outputWireLabel: 'm(t)',
        blockTitle: 'Original Baseband Audio m(t) (Speech Fundamental + Probe Tone)',
        ioSummary: `450 Hz + 1.8 kHz + tunable ${(fmToneHz / 1000).toFixed(
          1,
        )} kHz high-frequency probe tone`,
        explanation:
          'Typical speech and music concentrate energy at low frequencies while high frequencies carry small amplitude—making them vulnerable to f² discriminator noise.',
        liveEffectNote: `Probe tone at ${(fmToneHz / 1000).toFixed(
          1,
        )} kHz enters with small 0.22 V amplitude alongside the strong 450 Hz fundamental.`,
        formulaTex: 'm(t) = 0.72\\sin(2\\pi\\cdot 450 t) + 0.34\\sin(2\\pi\\cdot 1800 t) + 0.22\\sin(2\\pi f_{\\text{probe}} t)',
        timeAxisSec: data.chain.timeAxisSec,
        timeTraces: [{ label: 'Original m(t)', role: 'message', samples: data.chain.audioOriginal }],
        rfSliceCount: audioSlice,
        basebandSliceCount: audioSlice * 2,
        defaultZoom: 'rf',
        timePlotTitle: 'Baseband m(t)',
        specPlotTitle: 'Input Audio |M(f)|',
        freqHz: blockSpectra.orig.freqHz,
        specTraces: [{ label: '|M(f)|', role: 'message', magValues: blockSpectra.orig.magV }],
        specMinFreqHz: 0,
        specMaxFreqHz: specViewMaxHz,
      },
      {
        id: 'pe-tx',
        section: 'modulator',
        diagramTitle: 'Block 2 · H_pre(f)',
        diagramSymbol: `+${data.toneBoostDb.toFixed(1)} dB`,
        outputWireLabel: 'm_pre(t)',
        blockTitle: `Pre-Emphasis Filter TX: H_pre(f) = 1 + j(f / f_3dB) (f_3dB = ${Math.round(
          data.cornerFreqHz,
        )} Hz)`,
        ioSummary: `High-frequency audio boosted (+10 to +12 dB at upper band) BEFORE FM modulator`,
        explanation:
          'Raises the high-frequency audio spectral components before FM modulation so they ride safely above the discriminator f² noise floor.',
        liveEffectNote: `At f_probe = ${(fmToneHz / 1000).toFixed(
          1,
        )} kHz, H_pre boosts amplitude by +${data.toneBoostDb.toFixed(
          1,
        )} dB (${Math.pow(10, data.toneBoostDb / 20).toFixed(2)}×)!`,
        statusLabel: `+${data.toneBoostDb.toFixed(1)} dB boost`,
        statusTone: data.toneBoostDb > 6 ? 'nominal' : 'warning',
        formulaTex: 'H_{\\text{pre}}(f) = 1 + j\\frac{f}{f_{\\text{3dB}}},\\quad f_{\\text{3dB}} = \\frac{1}{2\\pi\\tau}',
        timeAxisSec: data.chain.timeAxisSec,
        timeTraces: [
          { label: 'Pre-emphasized m_pre(t)', role: 'carrier', samples: data.chain.preEmphasizedTx },
          { label: 'Original m(t)', role: 'message', samples: data.chain.audioOriginal, dashed: true },
        ],
        rfSliceCount: audioSlice,
        basebandSliceCount: audioSlice * 2,
        defaultZoom: 'rf',
        timePlotTitle: 'Boosted Pre-Emphasis Out',
        specPlotTitle: 'Boosted |M_pre(f)|',
        freqHz: blockSpectra.preTx.freqHz,
        specTraces: [
          { label: '|M_pre(f)|', role: 'carrier', magValues: blockSpectra.preTx.magV },
          { label: 'Original |M(f)|', role: 'message', magValues: blockSpectra.orig.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: specViewMaxHz,
      },
      {
        id: 'pe-disc',
        section: 'channel',
        diagramTitle: 'Block 3 · FM + f² Noise',
        diagramSymbol: `SNR ${data.chain.measuredSnrNoPeDb.toFixed(1)} dB`,
        outputWireLabel: 'y_disc(t)',
        blockTitle: 'FM Channel & Discriminator Output (Adds Parabolic f² High-Freq Noise)',
        ioSummary: `m_pre(t) + discriminator noise n_o(t) with S_no(f) ∝ f² up to W = ${audioBwKhz} kHz`,
        explanation:
          'FM differentiation turns flat RF phase noise into an f² parabola that floods the upper audio band with high-frequency hiss.',
        liveEffectNote: `Without de-emphasis, un-emphasized SNR stays at ${data.chain.measuredSnrNoPeDb.toFixed(
          1,
        )} dB with severe high-frequency f² noise floor across 2–${audioBwKhz} kHz.`,
        formulaTex: 'y_{\\text{disc}}(t) = m_{\\text{pre}}(t) + n_{\\text{FM}}(t),\\quad S_{n_o}(f) \\propto f^2',
        timeAxisSec: data.chain.timeAxisSec,
        timeTraces: [
          { label: 'Noisy Discriminator Out', role: 'noise', samples: data.chain.discNoisyWithPe },
          { label: 'Original m(t)', role: 'message', samples: data.chain.audioOriginal, dashed: true },
        ],
        rfSliceCount: audioSlice,
        basebandSliceCount: audioSlice * 2,
        defaultZoom: 'rf',
        timePlotTitle: 'Discriminator + f² Noise',
        specPlotTitle: 'Pre-DE |Y_disc(f)|',
        freqHz: blockSpectra.discNoisy.freqHz,
        specTraces: [
          { label: '|Y_disc(f)| (m_pre + f² n)', role: 'noise', magValues: blockSpectra.discNoisy.magV },
          { label: 'Original |M(f)|', role: 'message', magValues: blockSpectra.orig.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: specViewMaxHz,
      },
      {
        id: 'pe-de',
        section: 'demodulator',
        diagramTitle: 'Block 4 · H_de(f)',
        diagramSymbol: `+${(
          data.chain.measuredSnrWithPeDb - data.chain.measuredSnrNoPeDb
        ).toFixed(1)} dB gain`,
        outputWireLabel: 'm̂(t)',
        blockTitle: `RC De-Emphasis Filter RX: H_de(f) = 1 / (1 + j(f / f_3dB)) → Clean m̂(t)`,
        ioSummary: `Cancels H_pre(f) boost (H_pre·H_de = 1) while slashing upper-band f² noise`,
        explanation:
          'A simple RC low-pass filter restores flat audio response (zero distortion to m(t)) while cutting high-frequency f² noise by G_de.',
        liveEffectNote: `Measured time-domain SNR climbs from ${data.chain.measuredSnrNoPeDb.toFixed(
          1,
        )} dB → ${data.chain.measuredSnrWithPeDb.toFixed(1)} dB (+${(
          data.chain.measuredSnrWithPeDb - data.chain.measuredSnrNoPeDb
        ).toFixed(1)} dB improvement)!`,
        statusLabel: `SNR ${data.chain.measuredSnrWithPeDb.toFixed(1)} dB`,
        statusTone: 'nominal',
        formulaTex: 'H_{\\text{de}}(f) = \\frac{1}{1 + j f / f_{\\text{3dB}}} \\implies H_{\\text{pre}}(f)H_{\\text{de}}(f) = 1',
        timeAxisSec: data.chain.timeAxisSec,
        timeTraces: [
          { label: 'De-emphasized m̂(t)', role: 'recovered', samples: data.chain.deEmphasizedRecovered },
          { label: 'Original m(t)', role: 'message', samples: data.chain.audioOriginal, dashed: true },
        ],
        rfSliceCount: audioSlice,
        basebandSliceCount: audioSlice * 2,
        defaultZoom: 'rf',
        timePlotTitle: 'Restored Output m̂(t)',
        specPlotTitle: 'Post-DE |M̂(f)| (Flat Audio)',
        freqHz: blockSpectra.deRx.freqHz,
        specTraces: [
          { label: 'Restored |M̂(f)|', role: 'recovered', magValues: blockSpectra.deRx.magV },
          { label: 'Pre-DE |Y_disc(f)|', role: 'noise', magValues: blockSpectra.discNoisy.magV, dashed: true },
        ],
        specMinFreqHz: 0,
        specMaxFreqHz: specViewMaxHz,
      },
    ],
    [data, fmToneHz, audioBwKhz, blockSpectra, specViewMaxHz],
  );

  const bwSavedKhz = Math.max(0, data.carsonBwNoPeKhz - data.carsonBwWithPeKhz);

  const designBars = useMemo(
    () => [
      { label: 'Δf No PE', value: Number(data.peakDevNoPeKhz.toFixed(1)), role: 'carrier' as const },
      { label: 'Δf PE', value: Number(data.peakDevWithPeKhz.toFixed(1)), role: 'modulated' as const },
      { label: 'BT No PE', value: Number(data.carsonBwNoPeKhz.toFixed(1)), role: 'noise' as const },
      { label: 'BT PE', value: Number(data.carsonBwWithPeKhz.toFixed(1)), role: 'recovered' as const },
    ],
    [
      data.peakDevNoPeKhz,
      data.peakDevWithPeKhz,
      data.carsonBwNoPeKhz,
      data.carsonBwWithPeKhz,
    ],
  );

  const maxNoisePsd = Math.max(1.1, ...data.noiseBeforePsd) * 1.08;
  const maxTradeY = Math.ceil(Math.max(...data.snrWithPeCurveDb, requiredOutputSnrDb + 12) / 10) * 10;
  const minTradeY = Math.floor(Math.min(...data.snrNoPeCurveDb, requiredOutputSnrDb - 10) / 10) * 10;
  const minTradeX = Math.floor(data.bwTradeAxisKhz[0] ?? 10);
  const maxTradeX = Math.ceil(data.bwTradeAxisKhz[data.bwTradeAxisKhz.length - 1] ?? 260);
  const maxLinearHpre = Math.ceil(Math.max(...data.twoSidedHpreLinear, 5) * 1.1);

  const readouts: ReadoutItem[] = [
    {
      id: 'corner-f1',
      label: '3 dB Corner Frequency f_3dB',
      measured: Math.round(data.cornerFreqHz).toString(),
      formula: Math.round(1 / (2 * Math.PI * tauUs * 1e-6)).toString(),
      unit: 'Hz',
      definition: `τ = ${tauUs} μs (${tauUs === 75 ? 'Americas/Korea' : tauUs === 50 ? 'Europe/ITU/Africa' : 'Custom'})`,
      matchesFormula: true,
    },
    {
      id: 'de-gain',
      label: 'De-Emphasis SNR Gain G_de',
      measured: data.deEmphasisGainMeasuredDb.toFixed(2),
      formula: data.deEmphasisGainFormulaDb.toFixed(2),
      unit: 'dB',
      definition: `Measured f² time SNR: ${data.chain.measuredSnrNoPeDb.toFixed(
        1,
      )} → ${data.chain.measuredSnrWithPeDb.toFixed(1)} dB`,
      matchesFormula: Math.abs(data.deEmphasisGainMeasuredDb - data.deEmphasisGainFormulaDb) < 0.8,
    },
    {
      id: 'design-dev',
      label: 'Required Deviation Ratio D (With PE)',
      measured: data.devRatioWithPe.toFixed(2),
      formula: `${data.devRatioNoPe.toFixed(2)} (No PE)`,
      unit: 'ratio',
      definition: `Peak deviation Δf = ${data.peakDevWithPeKhz.toFixed(1)} kHz vs ${data.peakDevNoPeKhz.toFixed(1)} kHz`,
      matchesFormula: true,
    },
    {
      id: 'design-carson',
      label: 'Required Carson Bandwidth BT (With PE)',
      measured: data.carsonBwWithPeKhz.toFixed(1),
      formula: `${data.carsonBwNoPeKhz.toFixed(1)} (No PE)`,
      unit: 'kHz',
      definition: `Saves ${bwSavedKhz.toFixed(1)} kHz of RF spectrum for ${requiredOutputSnrDb} dB output SNR`,
      matchesFormula: true,
    },
  ];

  const observations = [
    `At τ = ${tauUs} μs (f_3dB = ${Math.round(
      data.cornerFreqHz,
    )} Hz), Pre-emphasis H_pre(f) boosts the ${(fmToneHz / 1000).toFixed(
      1,
    )} kHz audio probe by +${data.toneBoostDb.toFixed(
      1,
    )} dB at TX while RC De-emphasis H_de(f) cancels the boost at RX for a flat 0 dB net path.`,
    `Because discriminator noise grows as f², attenuating upper frequencies slices integrated output noise power by ${data.deEmphasisGainMeasuredDb.toFixed(
      2,
    )} dB (time-domain chain jumps from ${data.chain.measuredSnrNoPeDb.toFixed(
      1,
    )} dB to ${data.chain.measuredSnrWithPeDb.toFixed(1)} dB).`,
    `To hit ${requiredOutputSnrDb} dB output SNR at γ = ${inputSnrDb} dB, pre-emphasis shrinks required Carson RF bandwidth from ${data.carsonBwNoPeKhz.toFixed(
      1,
    )} kHz down to ${data.carsonBwWithPeKhz.toFixed(1)} kHz (saving ${bwSavedKhz.toFixed(1)} kHz).`,
  ];

  const timeCompareLen = 280;

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Pre-emphasis and de-emphasis"
      note="FM output noise rises quadratically at high |f|. Boosting high audio frequencies before modulation via H_pre(f) = 1 + j(f/f_3dB) and cutting them via an RC filter H_de(f) = 1/(1 + j f/f_3dB) cancels the audio boost while suppressing upper-band f² noise."
      formulas={[
        {
          label: 'Filter Pair (Tx / Rx)',
          tex: 'H_{\\text{pre}}(f) = 1 + j\\frac{f}{f_{\\text{3dB}}},\\quad H_{\\text{de}}(f) = \\frac{1}{1 + j f/f_{\\text{3dB}}},\\quad f_{\\text{3dB}} = \\frac{1}{2\\pi\\tau}',
        },
        {
          label: 'Noise Reduction',
          tex: 'G_{\\text{de}} = \\frac{(W/f_{\\text{3dB}})^3}{3\\,[W/f_{\\text{3dB}} - \\arctan(W/f_{\\text{3dB}})]},\\quad B_T = 2(D + 1)W',
        },
      ]}
      visualsAndControls={
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-4">
              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Emphasis Network Controls
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSweepingFreq((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                      sweepingFreq
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {sweepingFreq ? (
                      <>
                        <Pause className="h-3 w-3" aria-hidden="true" />
                        <span>Stop sweep</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>Animate f sweep</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => selectPreset('50us')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      preset === '50us' && tauUs === 50
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                    }`}
                  >
                    50 μs (ITU / EU)
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPreset('75us')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      preset === '75us' && tauUs === 75
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                    }`}
                  >
                    75 μs (US / KR)
                  </button>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Time constant τ (f_3dB = {Math.round(data.cornerFreqHz)} Hz)</span>
                    <span className="font-mono tabular-nums font-medium">{tauUs} μs</span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    step={5}
                    value={tauUs}
                    onChange={(e) => setTauUs(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Audio bandwidth W</span>
                    <span className="font-mono tabular-nums font-medium">{audioBwKhz} kHz</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={15}
                    step={1}
                    value={audioBwKhz}
                    onChange={(e) => setAudioBwKhz(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Probe tone frequency</span>
                    <span className="font-mono tabular-nums font-medium">
                      {(fmToneHz / 1000).toFixed(1)} kHz (+{data.toneBoostDb.toFixed(1)} dB)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={500}
                    max={15000}
                    step={500}
                    value={fmToneHz}
                    onChange={(e) => {
                      setSweepingFreq(false);
                      setFmToneHz(Number(e.target.value));
                    }}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      audioMonitor.stop();
                      hissMonitor.togglePlay('recovered');
                    }}
                    className={`flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors ${
                      hissMonitor.playingTarget !== null
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {hissMonitor.playingTarget !== null ? (
                      <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>Listen No DE (Hiss)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      hissMonitor.stop();
                      audioMonitor.togglePlay('recovered');
                    }}
                    className={`flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded-md border transition-colors ${
                      audioMonitor.playingTarget !== null
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                    }`}
                  >
                    {audioMonitor.playingTarget !== null ? (
                      <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>Listen With DE</span>
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    FM Link Design Calculator
                  </h2>
                  <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
                    −{bwSavedKhz.toFixed(1)} kHz BT
                  </span>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Required Output SNR</span>
                    <span className="font-mono tabular-nums font-medium">{requiredOutputSnrDb} dB</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={65}
                    step={1}
                    value={requiredOutputSnrDb}
                    onChange={(e) => setRequiredOutputSnrDb(Number(e.target.value))}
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
                    min={15}
                    max={45}
                    step={1}
                    value={inputSnrDb}
                    onChange={(e) => setInputSnrDb(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5 space-y-1">
                    <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                      Without Pre-Emphasis
                    </div>
                    <div className="text-xs font-mono text-[var(--text-primary)]">
                      D = {data.devRatioNoPe.toFixed(2)}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                      Δf = {data.peakDevNoPeKhz.toFixed(1)} kHz
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                      BT = {data.carsonBwNoPeKhz.toFixed(1)} kHz
                    </div>
                  </div>
                  <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--accent-primary)]/40 p-2.5 space-y-1">
                    <div className="text-[11px] font-semibold text-[var(--accent-primary)]">
                      With {tauUs} μs PE/DE
                    </div>
                    <div className="text-xs font-mono text-[var(--text-primary)]">
                      D = {data.devRatioWithPe.toFixed(2)}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                      Δf = {data.peakDevWithPeKhz.toFixed(1)} kHz
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-secondary)]">
                      BT = {data.carsonBwWithPeKhz.toFixed(1)} kHz
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs text-[var(--text-secondary)] font-medium">
                    Filter Curve View
                  </span>
                  <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setFilterPlotView('bode')}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded ${
                        filterPlotView === 'bode'
                          ? 'bg-[var(--accent-primary)] text-white'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Bode (dB)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterPlotView('two-sided')}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded ${
                        filterPlotView === 'two-sided'
                          ? 'bg-[var(--accent-primary)] text-white'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Slide |H(f)| (±f)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filterPlotView === 'bode' ? (
                    <TheoryCurvePlot
                      title="Emphasis Filter Response (dB)"
                      xLabel="Audio Frequency f (Hz)"
                      yLabel="Magnitude Response (dB)"
                      xUnit="Hz"
                      yUnit="dB"
                      xRange={[50, 20000]}
                      yRange={[-24, 24]}
                      series={[
                        {
                          label: 'Pre-emphasis |H_pre|',
                          role: 'carrier',
                          x: data.freqAxisHz,
                          y: data.preEmphasisMagDb,
                        },
                        {
                          label: 'De-emphasis |H_de|',
                          role: 'recovered',
                          x: data.freqAxisHz,
                          y: data.deEmphasisMagDb,
                        },
                        {
                          label: 'Net Audio Path (0 dB)',
                          role: 'theory',
                          x: data.freqAxisHz,
                          y: data.netResponseMagDb,
                          dashed: true,
                        },
                      ]}
                      kneeAnnotation={{
                        x: fmToneHz,
                        y: data.toneBoostDb,
                        label: `Probe ${(fmToneHz / 1000).toFixed(1)}k (+${data.toneBoostDb.toFixed(1)} dB)`,
                      }}
                      height={280}
                      testId="pre-de-bode-curves"
                    />
                  ) : (
                    <TheoryCurvePlot
                      title="Slide H_pre(f) & |H_de(f)|² (±f)"
                      xLabel="Two-Sided Frequency f (kHz)"
                      yLabel="Linear Gain"
                      xUnit="kHz"
                      yUnit="×"
                      xRange={[-20, 20]}
                      yRange={[0, maxLinearHpre]}
                      series={[
                        {
                          label: '|H_pre(f)| = |1 + j f/f_3dB|',
                          role: 'carrier',
                          x: data.twoSidedFreqKhz,
                          y: data.twoSidedHpreLinear,
                        },
                        {
                          label: '|H_de(f)|² = 1/(1+(f/f_3dB)²)',
                          role: 'recovered',
                          x: data.twoSidedFreqKhz,
                          y: data.twoSidedHdeSqLinear,
                        },
                      ]}
                      kneeAnnotation={{
                        x: fmToneHz / 1000,
                        y: Math.pow(10, data.toneBoostDb / 20),
                        label: `+${(fmToneHz / 1000).toFixed(1)} kHz`,
                      }}
                      height={280}
                      testId="pre-de-bode-curves"
                    />
                  )}

                  <TheoryCurvePlot
                    title="Output Noise PSD Before vs After"
                    xLabel="Baseband Frequency f (Hz)"
                    yLabel="Normalized Noise PSD"
                    xUnit="Hz"
                    yUnit="rel"
                    xRange={[0, data.audioBwHz]}
                    yRange={[0, maxNoisePsd]}
                    series={[
                      {
                        label: 'Before De-emphasis (∝ f²)',
                        role: 'noise',
                        x: data.noiseFreqAxisHz,
                        y: data.noiseBeforePsd,
                        dashed: true,
                      },
                      {
                        label: `After ${tauUs} μs De-emphasis`,
                        role: 'recovered',
                        x: data.noiseFreqAxisHz,
                        y: data.noiseAfterPsd,
                      },
                    ]}
                    kneeAnnotation={{
                      x: Math.min(data.audioBwHz * 0.9, data.cornerFreqHz),
                      y:
                        data.noiseAfterPsd[
                          Math.min(
                            data.noiseAfterPsd.length - 1,
                            Math.round((data.cornerFreqHz / data.audioBwHz) * data.noiseAfterPsd.length),
                          )
                        ] ?? 0.05,
                      label: `Gain +${data.deEmphasisGainMeasuredDb.toFixed(1)} dB`,
                    }}
                    height={280}
                    testId="pre-de-noise-psd"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <BarChartPlot
                  title="Design Calculator: Δf & BT (kHz)"
                  xLabel="Design Parameter (No PE vs With PE)"
                  yLabel="Frequency Span (kHz)"
                  yUnit="kHz"
                  bars={designBars}
                  height={255}
                  testId="pre-de-design-bars"
                />

                <TheoryCurvePlot
                  title="Output SNR vs Carson BW (BT)"
                  xLabel="Carson RF Bandwidth BT (kHz)"
                  yLabel="Output SNR (dB)"
                  xUnit="kHz"
                  yUnit="dB"
                  xRange={[minTradeX, maxTradeX]}
                  yRange={[minTradeY, maxTradeY]}
                  series={[
                    {
                      label: `With ${tauUs} μs PE/DE`,
                      role: 'recovered',
                      x: data.bwTradeAxisKhz,
                      y: data.snrWithPeCurveDb,
                    },
                    {
                      label: 'Without Pre-emphasis',
                      role: 'noise',
                      x: data.bwTradeAxisKhz,
                      y: data.snrNoPeCurveDb,
                      dashed: true,
                    },
                  ]}
                  kneeAnnotation={{
                    x: Math.min(maxTradeX - 5, Math.max(minTradeX + 5, data.carsonBwWithPeKhz)),
                    y: requiredOutputSnrDb,
                    label: `BT=${data.carsonBwWithPeKhz.toFixed(1)} kHz`,
                  }}
                  height={255}
                  testId="pre-de-bw-tradeoff"
                />
              </div>

              <OriginalVsRecoveredPlot
                title={`Audio Output: Restored PE/DE (${data.chain.measuredSnrWithPeDb.toFixed(
                  1,
                )} dB) vs Original`}
                timeAxisSec={data.chain.timeAxisSec.slice(0, timeCompareLen)}
                originalSamples={data.chain.audioOriginal.slice(0, timeCompareLen)}
                recoveredSamples={data.chain.deEmphasizedRecovered.slice(0, timeCompareLen)}
                height={215}
                testId="pre-de-orig-vs-rec"
              />
            </div>
          </div>

          <BlockFlowExplorer
            title="Stage-by-Stage Pre-Emphasis & De-Emphasis Chain (Audio m(t) → H_pre TX → FM + f² Noise → RC H_de RX)"
            subtitle="Inspect time waveforms and FFT spectra at every block as you tune τ, probe frequency, or animate the frequency sweep."
            blocks={blocks}
            defaultSelectedId="pe-de"
          />
        </div>
      }
      observations={observations}
      readouts={readouts}
      onResetPage={resetPage}
    />
  );
}
