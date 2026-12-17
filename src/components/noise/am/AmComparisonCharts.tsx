import { useMemo, useState } from 'react';
import type { AmNoiseLabResult } from '../../../engine/amNoiseLab';
import {
  BarChartPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../../plots';

type AmChartTab = 'snr-curves' | 'power-fom' | 'psd-vsb';

export function AmComparisonCharts({
  data,
}: {
  data: AmNoiseLabResult;
}) {
  const [tab, setTab] = useState<AmChartTab>('snr-curves');
  const [psdScale, setPsdScale] = useState<'linear' | 'log'>('linear');

  const activeSch = data.activeMetrics;
  const mu = data.config.amModIndexMu;

  // Convert linear PSD to dB when log scale is selected
  const psdTraces = useMemo(() => {
    const half = data.noisePsdFreqHz.length;
    if (psdScale === 'linear') {
      return [
        {
          label: 'Measured Noise PSD',
          role: 'noise' as const,
          magValues: data.noisePsdMeasured,
        },
        {
          label: 'Flat Passband Ref',
          role: 'theory' as const,
          magValues: data.noisePsdTheoryRef,
          dashed: true,
        },
      ];
    }
    const measDb = new Float32Array(half);
    const refDb = new Float32Array(half);
    let peak = 1e-12;
    for (let i = 0; i < half; i++) {
      if (data.noisePsdMeasured[i] > peak) peak = data.noisePsdMeasured[i];
      if (data.noisePsdTheoryRef[i] > peak) peak = data.noisePsdTheoryRef[i];
    }
    for (let i = 0; i < half; i++) {
      measDb[i] = 10 * Math.log10(Math.max(data.noisePsdMeasured[i] / peak, 1e-7));
      refDb[i] = 10 * Math.log10(Math.max(data.noisePsdTheoryRef[i] / peak, 1e-7));
    }
    return [
      { label: 'Measured PSD (dB rel)', role: 'noise' as const, magValues: measDb },
      { label: 'Theory Flat Ref (dB)', role: 'theory' as const, magValues: refDb, dashed: true },
    ];
  }, [data.noisePsdFreqHz, data.noisePsdMeasured, data.noisePsdTheoryRef, psdScale]);

  const snrBars = [
    {
      label: 'AM Env',
      value: Number(Math.max(-18, data.schemes.am.postDetectionSnrDb).toFixed(1)),
      theoryValue:
        data.schemes.am.theoryPostSnrDb !== null
          ? Number(data.schemes.am.theoryPostSnrDb.toFixed(1))
          : undefined,
      role: 'modulated' as const,
    },
    {
      label: 'DSB-SC',
      value: Number(Math.max(-18, data.schemes.dsb.postDetectionSnrDb).toFixed(1)),
      theoryValue:
        data.schemes.dsb.theoryPostSnrDb !== null
          ? Number(data.schemes.dsb.theoryPostSnrDb.toFixed(1))
          : undefined,
      role: 'carrier' as const,
    },
    {
      label: 'SSB-USB',
      value: Number(Math.max(-18, data.schemes['ssb-usb'].postDetectionSnrDb).toFixed(1)),
      theoryValue:
        data.schemes['ssb-usb'].theoryPostSnrDb !== null
          ? Number(data.schemes['ssb-usb'].theoryPostSnrDb.toFixed(1))
          : undefined,
      role: 'recovered' as const,
    },
    {
      label: 'VSB',
      value: Number(Math.max(-18, data.schemes.vsb.postDetectionSnrDb).toFixed(1)),
      role: 'message' as const,
    },
  ];

  const powerBars = [
    {
      label: 'Carrier Pc',
      value: Number(data.schemes.am.carrierPowerW.toFixed(3)),
      role: 'carrier' as const,
    },
    {
      label: 'AM Sideband',
      value: Number(data.schemes.am.sidebandPowerW.toFixed(3)),
      role: 'modulated' as const,
    },
    {
      label: 'DSB Sideband',
      value: Number(data.schemes.dsb.sidebandPowerW.toFixed(3)),
      role: 'recovered' as const,
    },
    {
      label: 'SSB Sideband',
      value: Number(data.schemes['ssb-usb'].sidebandPowerW.toFixed(3)),
      role: 'message' as const,
    },
  ];

  const kneeSnrY =
    data.sweepAmMeasuredDb[data.sweepGammaDb.indexOf(data.amThresholdKneeRefDb)] ??
    data.amThresholdKneeRefDb - 5;

  const amRatioRef = data.schemes.am.totalTxPowerW;
  const pcPct = amRatioRef > 1e-9 ? (data.schemes.am.carrierPowerW / amRatioRef) * 100 : 0;
  const psbPct = amRatioRef > 1e-9 ? (data.schemes.am.sidebandPowerW / amRatioRef) * 100 : 0;

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              AM, DSB-SC, SSB &amp; VSB Noise Performance Suite
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Basis: {data.config.powerMode === 'equal-pt' ? `Equal TX Power PT = ${data.config.txPowerRefW.toFixed(2)} W` : `Same Carrier Ac = ${data.config.carrierAmpV.toFixed(2)} V`} · Active: {activeSch.label}
            </p>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            {(
              [
                { id: 'snr-curves', label: 'SNR Curves' },
                { id: 'power-fom', label: 'Power, FoM & BW' },
                { id: 'psd-vsb', label: 'Noise PSD & VSB' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  tab === item.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {tab === 'snr-curves' && (
          <div className="space-y-4">
            <TheoryCurvePlot
              title="Post-Detection Output SNR vs Input γ"
              xLabel="Reference Input SNR γ (dB)"
              yLabel="Post-Detection SNR (dB)"
              xUnit="dB"
              yUnit="dB"
              xRange={[-2, 34]}
              yRange={[-20, 38]}
              series={[
                {
                  label: 'Theory DSB (F=1)',
                  role: 'theory',
                  x: data.sweepGammaDb,
                  y: data.sweepDsbTheoryDb,
                  dashed: true,
                },
                ...(data.config.powerMode === 'equal-ac'
                  ? [
                      {
                        label: 'Theory SSB (Same Ac: −3 dB)',
                        role: 'recovered' as const,
                        x: data.sweepGammaDb,
                        y: data.sweepSsbTheoryDb,
                        dashed: true,
                      },
                    ]
                  : []),
                {
                  label: `Theory AM (μ=${mu.toFixed(2)})`,
                  role: 'noise',
                  x: data.sweepGammaDb,
                  y: data.sweepAmTheoryDb,
                  dashed: true,
                },
                {
                  label: 'DSB-SC (Sim)',
                  role: 'carrier',
                  x: data.sweepGammaDb,
                  y: data.sweepDsbMeasuredDb,
                },
                {
                  label: data.config.activeScheme === 'ssb-lsb' ? 'SSB-LSB (Sim)' : 'SSB-USB (Sim)',
                  role: 'recovered',
                  x: data.sweepGammaDb,
                  y: data.sweepSsbMeasuredDb,
                },
                {
                  label: 'VSB (Sim)',
                  role: 'message',
                  x: data.sweepGammaDb,
                  y: data.sweepVsbMeasuredDb,
                },
                {
                  label: 'AM Envelope (Sim)',
                  role: 'modulated',
                  x: data.sweepGammaDb,
                  y: data.sweepAmMeasuredDb,
                },
              ]}
              kneeAnnotation={{
                x: data.amThresholdKneeRefDb,
                y: kneeSnrY,
                label: `AM Knee γ≈${data.amThresholdKneeRefDb} dB`,
              }}
              height={300}
              testId="am-noise-post-snr-curves"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TheoryCurvePlot
                title="Pre-Detection IF SNR vs γ"
                xLabel="Input Reference SNR γ (dB)"
                yLabel="Pre-Detection IF SNR (dB)"
                xUnit="dB"
                yUnit="dB"
                xRange={[-2, 34]}
                yRange={[-16, 36]}
                series={[
                  {
                    label: 'SSB IF (BT=W)',
                    role: 'recovered',
                    x: data.sweepGammaDb,
                    y: data.sweepPreSsbDb,
                  },
                  {
                    label: 'VSB IF',
                    role: 'message',
                    x: data.sweepGammaDb,
                    y: data.sweepPreVsbDb,
                  },
                  {
                    label: 'DSB IF (BT=2W)',
                    role: 'carrier',
                    x: data.sweepGammaDb,
                    y: data.sweepPreDsbDb,
                  },
                  {
                    label: 'AM IF (BT=2W)',
                    role: 'modulated',
                    x: data.sweepGammaDb,
                    y: data.sweepPreAmDb,
                  },
                ]}
                height={250}
                testId="am-noise-pre-snr-curves"
              />

              <BarChartPlot
                title={`Scheme SNR at γ = ${data.config.inputSnrDb} dB`}
                xLabel="Scheme"
                yLabel="Post-Detection SNR (dB)"
                yUnit="dB"
                bars={snrBars}
                height={250}
                testId="am-noise-snr-bars"
              />
            </div>
          </div>
        )}

        {tab === 'power-fom' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TheoryCurvePlot
                title="AM Figure of Merit vs μ"
                xLabel="Modulation Index μ"
                yLabel="Figure of Merit F_AM"
                xUnit=""
                yUnit="×"
                xRange={[0.15, 1.4]}
                yRange={[0, 0.55]}
                series={[
                  {
                    label: 'Theory μ²/(2+μ²)',
                    role: 'theory',
                    x: data.fomMuAxis,
                    y: data.fomMuTheory,
                    dashed: true,
                  },
                  {
                    label: 'Measured AM F',
                    role: 'modulated',
                    x: data.fomMuAxis,
                    y: data.fomMuMeasured,
                  },
                ]}
                shadedTail={{
                  xStart: 1.0,
                  xEnd: 1.4,
                  label: 'Overmodulated (μ>1)',
                }}
                kneeAnnotation={{
                  x: 1.0,
                  y: 1 / 3,
                  label: 'μ=1 → F=1/3 (−4.77 dB)',
                }}
                height={265}
                testId="am-noise-fom-vs-mu"
              />

              <TheoryCurvePlot
                title="IF Noise Power vs Filter BW"
                xLabel="IF Bandwidth BT (Hz)"
                yLabel="Admitted IF Noise (W)"
                xUnit="Hz"
                yUnit="W"
                xRange={[data.bwSweepHz[0] ?? 100, data.bwSweepHz[data.bwSweepHz.length - 1] ?? 1200]}
                yRange={[
                  0,
                  Math.max(
                    1e-6,
                    Math.max(...data.bwSweepNoiseMeasuredW, ...data.bwSweepNoiseTheoryW) * 1.2,
                  ),
                ]}
                series={[
                  {
                    label: 'Measured IF Noise (W)',
                    role: 'noise',
                    x: data.bwSweepHz,
                    y: data.bwSweepNoiseMeasuredW,
                  },
                  {
                    label: 'Theory N₀·BT',
                    role: 'theory',
                    x: data.bwSweepHz,
                    y: data.bwSweepNoiseTheoryW,
                    dashed: true,
                  },
                ]}
                kneeAnnotation={{
                  x: activeSch.ifBwHz,
                  y: activeSch.ifNoisePowerMeasuredW,
                  label: `Active BT=${Math.round(activeSch.ifBwHz)} Hz`,
                }}
                height={265}
                testId="am-noise-bw-sweep"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              <BarChartPlot
                title="Carrier vs Sideband Power (W)"
                xLabel="Component"
                yLabel="Power (W)"
                yUnit="W"
                bars={powerBars}
                height={240}
                testId="am-noise-power-split"
              />

              <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    AM Power Allocation at μ = {mu.toFixed(2)}
                  </div>
                  <div className="w-full h-5 rounded overflow-hidden flex border border-[var(--border-hairline)] text-[10px] font-mono">
                    <div
                      style={{ width: `${Math.max(5, pcPct)}%` }}
                      className="bg-sky-600 text-white flex items-center justify-center truncate px-1"
                    >
                      Carrier {pcPct.toFixed(1)}%
                    </div>
                    <div
                      style={{ width: `${Math.max(5, psbPct)}%` }}
                      className="bg-amber-600 text-white flex items-center justify-center truncate px-1"
                    >
                      SB {psbPct.toFixed(1)}%
                    </div>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Lecture Slide 20: At full single-tone modulation (μ = 1), <strong>2/3 (66.7%)</strong> of transmitted AM power sits in the unmodulated carrier and only <strong>1/3 (33.3%)</strong> carries message information. DSB-SC and SSB eliminate the carrier so 100% of PT carries information.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs font-mono">
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Carrier Pc</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.schemes.am.carrierPowerW.toFixed(3)} W
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Sidebands PSB</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.schemes.am.sidebandPowerW.toFixed(3)} W
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Total PT</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {data.schemes.am.totalTxPowerW.toFixed(3)} W
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'psd-vsb' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--text-secondary)]">
                Ensemble-averaged (6 trials) residual output noise PSD inside receiver LPF ({Math.round(data.chain.lpfCutoffHz)} Hz)
              </span>
              <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
                {(['linear', 'log'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPsdScale(mode)}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                      psdScale === mode
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {mode === 'linear' ? 'Linear (V²)' : 'Log (dB)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <SpectrumPlot
                title="Baseband Output Noise PSD"
                freqHz={data.noisePsdFreqHz}
                traces={psdTraces}
                yLabelOverride={psdScale === 'linear' ? 'Noise Density (V²)' : 'Noise PSD (dB rel)'}
                yUnitLabel={psdScale === 'linear' ? 'V²' : 'dB'}
                maxFreqHz={Math.max(800, data.chain.lpfCutoffHz * 2.2)}
                annotations={[
                  {
                    x: data.chain.lpfCutoffHz,
                    y: 0,
                    label: `LPF ${Math.round(data.chain.lpfCutoffHz)} Hz`,
                  },
                ]}
                height={250}
                testId="am-noise-baseband-psd"
              />

              <TheoryCurvePlot
                title={
                  data.config.activeScheme === 'vsb'
                    ? 'VSB Filter |H_VSB(f)| Shaping'
                    : `IF Passband |H_IF(f)| (${activeSch.label})`
                }
                xLabel="RF Frequency (Hz)"
                yLabel="|H(f)|"
                xUnit="Hz"
                yUnit=""
                xRange={[
                  data.ifFilterFreqHz[0] ?? 2000,
                  data.ifFilterFreqHz[data.ifFilterFreqHz.length - 1] ?? 6000,
                ]}
                yRange={[0, 1.15]}
                series={[
                  {
                    label: data.config.activeScheme === 'vsb' ? '|H_VSB(f)|' : '|H_IF(f)|',
                    role: 'carrier',
                    x: data.ifFilterFreqHz,
                    y: data.ifFilterMag,
                  },
                ]}
                kneeAnnotation={{
                  x: data.chain.carrierFreqHz,
                  y: data.config.activeScheme === 'vsb' ? 0.5 : 1.0,
                  label: `fc = ${data.chain.carrierFreqHz} Hz`,
                }}
                height={250}
                testId="am-noise-if-filter"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TheoryCurvePlot
                title="VSB Vestigial Fold Check (≈1.0)"
                xLabel="Offset δ from Carrier fc (Hz)"
                yLabel="H(fc−δ) + H(fc+δ)"
                xUnit="Hz"
                yUnit=""
                xRange={[0, data.vsbFoldFreqHz[data.vsbFoldFreqHz.length - 1] ?? 300]}
                yRange={[0.5, 1.35]}
                series={[
                  {
                    label: 'Measured Fold Sum',
                    role: 'modulated',
                    x: data.vsbFoldFreqHz,
                    y: data.vsbFoldSum,
                  },
                  {
                    label: 'Nyquist Target (1.0)',
                    role: 'theory',
                    x: data.vsbFoldFreqHz,
                    y: data.vsbFoldFreqHz.map(() => 1.0),
                    dashed: true,
                  },
                ]}
                height={225}
                testId="vsb-fold-check"
              />

              <TimePlot
                title="Recovery Error e(t) = m̂(t) − m(t)"
                timeAxisSec={data.timeAxisSec.slice(0, 420)}
                traces={[
                  {
                    label: 'Error e(t)',
                    role: 'noise',
                    samples: data.activeMetrics.errorSamples.slice(0, 420),
                  },
                ]}
                height={225}
                testId="am-noise-error-time"
              />
            </div>
          </div>
        )}
      </div>

      {/* Phase 11 Engineering Comparison Table (Equal PT vs Same Ac + VSB/FM/PM honest notes) */}
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2.5 overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Engineering Noise Performance Reference (Lecture Slides 31–32 + Live Metrics)
          </h3>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            Basis: {data.config.powerMode === 'equal-pt' ? 'Equal PR / PT' : 'Same Carrier Ac'}
          </span>
        </div>
        <table className="w-full text-left text-xs border-collapse min-w-[680px]">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
              <th className="py-1.5 pr-3 font-medium">Scheme</th>
              <th className="py-1.5 pr-3 font-medium">IF BW</th>
              <th className="py-1.5 pr-3 font-medium">Theory FoM F</th>
              <th className="py-1.5 pr-3 font-medium">Sim Post SNR</th>
              <th className="py-1.5 pr-3 font-medium">Detector</th>
              <th className="py-1.5 font-medium">Key Noise &amp; Threshold Behavior</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)] font-mono text-[11px]">
            <tr>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">
                AM (μ = {mu.toFixed(2)})
              </td>
              <td className="py-1.5 pr-3">{Math.round(data.schemes.am.ifBwHz)} Hz (2W)</td>
              <td className="py-1.5 pr-3">
                {data.schemes.am.fomLinearTheory?.toFixed(3)} ({mu === 1 ? '1/3 = −4.77 dB' : `${(10 * Math.log10(Math.max(1e-6, data.schemes.am.fomLinearTheory ?? 1e-6))).toFixed(2)} dB`})
              </td>
              <td className="py-1.5 pr-3">{data.schemes.am.postDetectionSnrDb.toFixed(1)} dB</td>
              <td className="py-1.5 pr-3 font-sans">Diode + RC Envelope</td>
              <td className="py-1.5 font-sans">Carrier power waste; threshold breakdown at low CNR; μ &gt; 1 folds even without noise</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">DSB-SC</td>
              <td className="py-1.5 pr-3">{Math.round(data.schemes.dsb.ifBwHz)} Hz (2W)</td>
              <td className="py-1.5 pr-3">1.000 (0.00 dB)</td>
              <td className="py-1.5 pr-3">{data.schemes.dsb.postDetectionSnrDb.toFixed(1)} dB</td>
              <td className="py-1.5 pr-3 font-sans">Coherent LO (cos φ)</td>
              <td className="py-1.5 font-sans">No threshold; LO phase error cuts output by cos²φ (−∞ dB at 90°)</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">SSB (USB/LSB)</td>
              <td className="py-1.5 pr-3">{Math.round(data.schemes['ssb-usb'].ifBwHz)} Hz (W)</td>
              <td className="py-1.5 pr-3">
                {data.config.powerMode === 'equal-pt' ? '1.000 (0 dB)' : '0.500 (−3.01 dB vs Ac DSB)'}
              </td>
              <td className="py-1.5 pr-3">
                {(data.config.activeScheme === 'ssb-lsb'
                  ? data.schemes['ssb-lsb']
                  : data.schemes['ssb-usb']
                ).postDetectionSnrDb.toFixed(1)}{' '}
                dB
              </td>
              <td className="py-1.5 pr-3 font-sans">Coherent LO + Hilbert</td>
              <td className="py-1.5 font-sans">Half RF BW &amp; half admitted IF noise; LO φ injects quadrature ±m̂(t)sin φ distortion</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">VSB</td>
              <td className="py-1.5 pr-3">{Math.round(data.schemes.vsb.ifBwHz)} Hz (W+fv)</td>
              <td className="py-1.5 pr-3 font-sans text-[var(--text-muted)]">
                Filter-dependent (not SSB F=1)
              </td>
              <td className="py-1.5 pr-3">{data.schemes.vsb.postDetectionSnrDb.toFixed(1)} dB</td>
              <td className="py-1.5 pr-3 font-sans">Coherent + Nyquist Vestige</td>
              <td className="py-1.5 font-sans">Vestige admits slightly more noise than W; Nyquist fold H(fc−δ)+H(fc+δ)=1 prevents low-freq distortion</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">FM (D = 2 ref)</td>
              <td className="py-1.5 pr-3">≈ 6W Carson</td>
              <td className="py-1.5 pr-3">3D²/2 ≈ 6 (+7.78 dB)</td>
              <td className="py-1.5 pr-3 font-sans text-[var(--text-muted)]">See Noise in FM</td>
              <td className="py-1.5 pr-3 font-sans">Limiter + dφ/dt Discriminator</td>
              <td className="py-1.5 font-sans">Trades 3× RF BW for +7.78 dB SNR gain above threshold; 2π clicks erupt below threshold</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">PM (kp ref)</td>
              <td className="py-1.5 pr-3">≈ 2(kpAmW + W)</td>
              <td className="py-1.5 pr-3 font-sans text-[var(--text-muted)]">kp²Pm (no D² FoM)</td>
              <td className="py-1.5 pr-3 font-sans text-[var(--text-muted)]">See Noise in FM (PM)</td>
              <td className="py-1.5 pr-3 font-sans">Phase Detector / Closed-Loop PLL</td>
              <td className="py-1.5 font-sans">Flat detector noise PSD (shaped by |H_PLL(f)|²); BW scales linearly with fm</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
