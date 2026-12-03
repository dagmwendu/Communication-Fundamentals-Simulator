import { useMemo, useState } from 'react';
import { evaluatePreDeEmphasis, type EmphasisPreset } from '../../engine/noiseAndLink';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BarChartPlot, TheoryCurvePlot } from '../plots';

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

  const selectPreset = (p: EmphasisPreset) => {
    setPreset(p);
    setTauUs(p === '50us' ? 50 : 75);
  };

  const resetPage = () => {
    setPreset(DEFAULTS.preset);
    setTauUs(DEFAULTS.tauUs);
    setAudioBwKhz(DEFAULTS.audioBwKhz);
    setRequiredOutputSnrDb(DEFAULTS.requiredOutputSnrDb);
    setInputSnrDb(DEFAULTS.inputSnrDb);
    setFmToneHz(DEFAULTS.fmToneHz);
  };

  const bwSavedKhz = Math.max(0, data.carsonBwNoPeKhz - data.carsonBwWithPeKhz);

  const designBars = useMemo(
    () => [
      {
        label: 'Δf No PE',
        value: Number(data.peakDevNoPeKhz.toFixed(1)),
        role: 'carrier' as const,
      },
      {
        label: 'Δf PE',
        value: Number(data.peakDevWithPeKhz.toFixed(1)),
        role: 'modulated' as const,
      },
      {
        label: 'BT No PE',
        value: Number(data.carsonBwNoPeKhz.toFixed(1)),
        role: 'noise' as const,
      },
      {
        label: 'BT PE',
        value: Number(data.carsonBwWithPeKhz.toFixed(1)),
        role: 'recovered' as const,
      },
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

  const readouts: ReadoutItem[] = [
    {
      id: 'corner-f1',
      label: '3 dB Corner Frequency f1',
      measured: Math.round(data.cornerFreqHz).toString(),
      formula: Math.round(1 / (2 * Math.PI * tauUs * 1e-6)).toString(),
      unit: 'Hz',
      definition: `τ = ${tauUs} μs (${tauUs === 75 ? 'Americas/Korea' : tauUs === 50 ? 'Europe/ITU/Africa' : 'Custom'})`,
      matchesFormula: true,
    },
    {
      id: 'de-gain',
      label: 'De-Emphasis SNR Improvement G_de',
      measured: data.deEmphasisGainMeasuredDb.toFixed(2),
      formula: data.deEmphasisGainFormulaDb.toFixed(2),
      unit: 'dB',
      definition: `Integrated parabolic noise reduction across 0–${audioBwKhz} kHz`,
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
    `At τ = ${tauUs} μs (corner f1 = ${Math.round(data.cornerFreqHz)} Hz), pre-emphasis boosts a ${(fmToneHz / 1000).toFixed(1)} kHz audio tone by +${data.toneBoostDb.toFixed(1)} dB before FM modulation while de-emphasis cuts it equally, keeping the audio response flat.`,
    `Because discriminator noise grows as f², attenuating high frequencies above ${Math.round(data.cornerFreqHz)} Hz slices total output noise power by ${data.deEmphasisGainMeasuredDb.toFixed(2)} dB (formula ${data.deEmphasisGainFormulaDb.toFixed(2)} dB).`,
    `To deliver ${requiredOutputSnrDb} dB output SNR from γ = ${inputSnrDb} dB input SNR, pre-emphasis lowers required Carson bandwidth from ${data.carsonBwNoPeKhz.toFixed(1)} kHz down to ${data.carsonBwWithPeKhz.toFixed(1)} kHz (saving ${bwSavedKhz.toFixed(1)} kHz).`,
  ];

  return (
    <PageTemplate
      groupLabel="Noise and link"
      title="Pre-emphasis and de-emphasis"
      note="FM output noise rises quadratically at high audio frequencies where typical speech and music have little energy. Boosting high frequencies at the transmitter (pre-emphasis) and cutting them identically at the receiver (de-emphasis) keeps the recovered signal flat while suppressing upper-band noise."
      formulas={[
        {
          label: 'Filter Pair',
          tex: '|H_{\\text{pe}}(f)|^2 = 1 + \\left(\\frac{f}{f_1}\\right)^2,\\quad |H_{\\text{de}}(f)|^2 = \\frac{1}{1 + (f/f_1)^2},\\quad f_1 = \\frac{1}{2\\pi\\tau}',
        },
        {
          label: 'Noise Reduction',
          tex: 'G_{\\text{de}} = \\frac{(W/f_1)^3}{3\\,[W/f_1 - \\arctan(W/f_1)]},\\quad B_T = 2(D + 1)W',
        },
      ]}
      visualsAndControls={
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-4">
            <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Emphasis Network Controls
                </h2>
                <span className="text-xs font-mono text-[var(--text-muted)]">
                  f1 = {Math.round(data.cornerFreqHz)} Hz
                </span>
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
                  <span className="text-[var(--text-secondary)]">Time constant τ</span>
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
                  onChange={(e) => setFmToneHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                    label: 'Pre-emphasis |H_pe|',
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
                  x: data.cornerFreqHz,
                  y: -3.01,
                  label: `f1=${Math.round(data.cornerFreqHz)} Hz (−3 dB)`,
                }}
                height={280}
                testId="pre-de-bode-curves"
              />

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

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <BarChartPlot
                title="Design Calculator: Δf & BT (kHz)"
                xLabel="Design Parameter (No PE vs With PE)"
                yLabel="Frequency Span (kHz)"
                yUnit="kHz"
                bars={designBars}
                height={270}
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
                height={270}
                testId="pre-de-bw-tradeoff"
              />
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
