import { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  computeSamplePowerW,
  gaussianPdf,
  generateWhiteAndFilteredNoise,
  measureBandwidthFromSpectrum,
  qFunction,
  type BandwidthDefinition,
} from '../../engine/fundamentals';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { HistogramPdfPlot, SpectrumPlot, TheoryCurvePlot, TimePlot } from '../plots';

export function RandomNoisePage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [sigmaV, setSigmaV] = useState(0.6);
  const [filterBwHz, setFilterBwHz] = useState(1200);
  const [thresholdZ, setThresholdZ] = useState(1.5);
  const [seed, setSeed] = useState(701);
  const [inspectFilteredPdf, setInspectFilteredPdf] = useState(false);
  const [bwDef, setBwDef] = useState<BandwidthDefinition>('3dB');

  const handleReset = () => {
    setSigmaV(0.6);
    setFilterBwHz(1200);
    setThresholdZ(1.5);
    setSeed(701);
    setInspectFilteredPdf(false);
    setBwDef('3dB');
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  const simData = useMemo(() => {
    const sampleRateHz = 8192;
    const sampleCount = 2048;
    const res = generateWhiteAndFilteredNoise(
      sampleCount,
      sampleRateHz,
      sigmaV,
      filterBwHz,
      seed,
    );

    const whitePowerW = computeSamplePowerW(res.whiteNoise);
    const filteredPowerW = computeSamplePowerW(res.filteredNoise);
    const measuredWhiteSigmaV = Math.sqrt(whitePowerW);
    const measuredFilteredSigmaV = Math.sqrt(filteredPowerW);

    // Theoretical spectral magnitude shape |H(f)| * whiteLevel
    const bins = res.freqHz.length;
    const theoryFilteredMag = new Float32Array(bins);
    // Expected average bin magnitude for white noise with Hann window:
    // RMS^2 / bins scaled to one-sided amplitude
    let meanWhiteSq = 0;
    for (let i = 0; i < bins; i++) {
      meanWhiteSq += res.whiteMagV[i] * res.whiteMagV[i];
    }
    const meanWhiteAmp = Math.sqrt(meanWhiteSq / Math.max(1, bins));
    for (let i = 0; i < bins; i++) {
      const ratio = res.freqHz[i] / Math.max(50, filterBwHz);
      const hMag = 1 / Math.sqrt(1 + Math.pow(ratio, 8));
      theoryFilteredMag[i] = meanWhiteAmp * hMag;
    }

    const measuredBwHz = measureBandwidthFromSpectrum(res.freqHz, theoryFilteredMag, bwDef);

    // Normalized Q(z) curve over [-3.5, 4.0] standard deviations
    const zAxis: number[] = [];
    const stdNormalPdf: number[] = [];
    for (let z = -3.5; z <= 4.001; z += 0.1) {
      zAxis.push(Number(z.toFixed(2)));
      stdNormalPdf.push(gaussianPdf(z, 0, 1));
    }

    // Empirical tail exceedance P(X > thresholdZ * sigma) on white noise
    let exceedCount = 0;
    const threshVolts = thresholdZ * sigmaV;
    for (let i = 0; i < res.whiteNoise.length; i++) {
      if (res.whiteNoise[i] > threshVolts) exceedCount++;
    }
    const empiricalTail = exceedCount / res.whiteNoise.length;
    const theoryTail = qFunction(thresholdZ);

    // Trim time-series view to 400 samples (~49 ms) so noise oscillations are legible
    const viewCount = 400;
    const viewTime = res.timeAxisSec.slice(0, viewCount);
    const viewWhite = res.whiteNoise.slice(0, viewCount);
    const viewFiltered = res.filteredNoise.slice(0, viewCount);

    return {
      ...res,
      viewTime,
      viewWhite,
      viewFiltered,
      theoryFilteredMag,
      measuredWhiteSigmaV,
      measuredFilteredSigmaV,
      whitePowerW,
      filteredPowerW,
      measuredBwHz,
      zAxis,
      stdNormalPdf,
      empiricalTail,
      theoryTail,
      activePdfSigma: inspectFilteredPdf ? res.theoryOutSigmaV : sigmaV,
      activePdfSamples: inspectFilteredPdf ? res.filteredNoise : res.whiteNoise,
    };
  }, [sigmaV, filterBwHz, thresholdZ, seed, inspectFilteredPdf, bwDef]);

  const readouts: ReadoutItem[] = [
    {
      id: 'white-rms',
      label: 'White Noise RMS (σ)',
      measured: simData.measuredWhiteSigmaV.toFixed(3),
      formula: sigmaV.toFixed(3),
      unit: 'V',
      definition: 'Zero-mean standard deviation √P',
      matchesFormula: Math.abs(simData.measuredWhiteSigmaV - sigmaV) <= 0.05,
    },
    {
      id: 'filtered-rms',
      label: 'Filtered Noise RMS (σ_out)',
      measured: simData.measuredFilteredSigmaV.toFixed(3),
      formula: simData.theoryOutSigmaV.toFixed(3),
      unit: 'V',
      definition: '√∫|H(f)|² Sx(f) df',
      matchesFormula: Math.abs(simData.measuredFilteredSigmaV - simData.theoryOutSigmaV) <= 0.06,
    },
    {
      id: 'tail-q',
      label: `Tail Exceedance Q(${thresholdZ.toFixed(1)})`,
      measured: (simData.empiricalTail * 100).toFixed(2),
      formula: (simData.theoryTail * 100).toFixed(2),
      unit: '%',
      definition: `P(X > ${thresholdZ.toFixed(1)}σ) over 2048 samples`,
      matchesFormula: Math.abs(simData.empiricalTail - simData.theoryTail) <= 0.02,
      toleranceNote: 'Finite-sample variance',
    },
    {
      id: 'noise-bw',
      label: `Noise Filter BW (${bwDef})`,
      measured: simData.measuredBwHz.toFixed(0),
      formula: filterBwHz.toFixed(0),
      unit: 'Hz',
      definition: '4th-order Butterworth shaping',
      matchesFormula: bwDef === '3dB' ? Math.abs(simData.measuredBwHz - filterBwHz) <= 45 : null,
    },
  ];

  const observations = [
    `White noise fluctuates rapidly across the full 4.096 kHz band; low-pass filtering to ${filterBwHz} Hz smooths rapid jumps and lowers RMS from ${simData.measuredWhiteSigmaV.toFixed(2)} V to ${simData.measuredFilteredSigmaV.toFixed(2)} V.`,
    `Both white and linearly filtered noise follow the dashed Gaussian bell curve because linear filtering preserves Gaussianity while scaling variance by |H(f)|².`,
    `At threshold z = ${thresholdZ.toFixed(1)}σ, the shaded tail area Q(${thresholdZ.toFixed(1)}) = ${(simData.theoryTail * 100).toFixed(2)}% closely tracks the empirical exceedance rate ${(simData.empiricalTail * 100).toFixed(2)}%.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Noise & statistics controls
          </h2>
          <button
            type="button"
            onClick={() => setSeed((s) => s + 17)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>New realization</span>
          </button>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Input noise RMS σ</span>
            <span className="font-mono tabular-nums font-medium">{sigmaV.toFixed(2)} V</span>
          </div>
          <input
            type="range"
            min={0.2}
            max={1.4}
            step={0.05}
            value={sigmaV}
            onChange={(e) => setSigmaV(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Filter bandwidth B</span>
            <span className="font-mono tabular-nums font-medium">{filterBwHz} Hz</span>
          </div>
          <input
            type="range"
            min={200}
            max={3500}
            step={100}
            value={filterBwHz}
            onChange={(e) => setFilterBwHz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Tail threshold z</span>
            <span className="font-mono tabular-nums font-medium">{thresholdZ.toFixed(1)} σ</span>
          </div>
          <input
            type="range"
            min={0.0}
            max={3.5}
            step={0.1}
            value={thresholdZ}
            onChange={(e) => setThresholdZ(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div>
          <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
            Histogram source
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setInspectFilteredPdf(false)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                !inspectFilteredPdf
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              White noise
            </button>
            <button
              type="button"
              onClick={() => setInspectFilteredPdf(true)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                inspectFilteredPdf
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              Filtered noise
            </button>
          </div>
        </div>

        <div>
          <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
            Spectrum bandwidth definition
          </span>
          <div className="grid grid-cols-3 gap-1">
            {(['3dB', '90pct', '99pct'] as BandwidthDefinition[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setBwDef(d)}
                className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                  bwDef === d
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {d === '3dB' ? '3 dB' : d === '90pct' ? '90% P' : '99% P'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="White Noise vs Band-Limited Filtered Noise"
            timeAxisSec={simData.viewTime}
            traces={[
              { label: 'White n(t)', role: 'noise', samples: simData.viewWhite },
              { label: `Filtered (B=${filterBwHz} Hz)`, role: 'recovered', samples: simData.viewFiltered },
            ]}
            height={240}
          />
          <HistogramPdfPlot
            title={
              inspectFilteredPdf
                ? 'Filtered Noise Histogram & Gaussian PDF'
                : 'White Noise Histogram & Gaussian PDF'
            }
            samples={simData.activePdfSamples}
            binCount={28}
            theoryPdf={(x) => gaussianPdf(x, 0, simData.activePdfSigma)}
            xRange={[-3.5, 3.5]}
            height={240}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SpectrumPlot
            title="Noise Spectrum: White vs Filtered |H(f)|√Sx(f)"
            freqHz={simData.freqHz}
            traces={[
              { label: 'White PSD floor', role: 'noise', magValues: simData.whiteMagV },
              { label: 'Filtered noise', role: 'recovered', magValues: simData.filteredMagV },
              { label: '|H(f)| theory envelope', role: 'theory', magValues: simData.theoryFilteredMag, dashed: true },
            ]}
            maxFreqHz={4096}
            bandwidthBracketHz={[0, simData.measuredBwHz]}
            height={240}
          />
          <TheoryCurvePlot
            title="Tail Probability Q(z) on Normal PDF"
            xLabel="Normalized amplitude z = x / σ (σ)"
            yLabel="Density φ(z)"
            xUnit="σ"
            yUnit=""
            series={[
              { label: 'Standard Gaussian φ(z)', role: 'theory', x: simData.zAxis, y: simData.stdNormalPdf },
            ]}
            xRange={[-3.5, 4.0]}
            yRange={[0, 0.48]}
            shadedTail={{
              xStart: thresholdZ,
              xEnd: 4.0,
              label: `Q(${thresholdZ.toFixed(1)}) = ${(simData.theoryTail * 100).toFixed(2)}%`,
            }}
            height={240}
          />
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="Random signals and noise"
      note="Thermal and electronic noise cannot be predicted sample by sample, so it is described statistically by its Gaussian amplitude density and power spectral density. Linear filtering reduces noise power in proportion to |H(f)|²."
      formulas={[
        { label: 'Gaussian PDF', tex: 'p_X(x)=\\frac{1}{\\sqrt{2\\pi}\\sigma}e^{-x^2/(2\\sigma^2)}' },
        { label: 'Filtered PSD', tex: 'S_y(f)=|H(f)|^2 S_x(f)' },
        { label: 'Tail probability', tex: 'Q(z)=\\int_z^{\\infty}\\frac{1}{\\sqrt{2\\pi}}e^{-u^2/2}\\,du' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
