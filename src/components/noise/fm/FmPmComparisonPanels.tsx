import { useMemo, useState } from 'react';
import type { FmPmNoiseLabResult } from '../../../engine/fmPmNoiseLab';
import {
  IQPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../../plots';

type FmComparisonTab = 'threshold' | 'psd' | 'slips-fom';

export function FmPmComparisonPanels({
  data,
}: {
  data: FmPmNoiseLabResult;
}) {
  const [tab, setTab] = useState<FmComparisonTab>('threshold');
  const [psdScale, setPsdScale] = useState<'linear' | 'log'>('linear');

  const isFm = data.config.angleMode === 'fm';

  const zeroCrossTimeSec = useMemo(() => {
    const ms = data.zeroCrossings.timeMs;
    const out = new Float32Array(ms.length);
    for (let i = 0; i < ms.length; i++) out[i] = ms[i] / 1000;
    return out;
  }, [data.zeroCrossings.timeMs]);

  const psdComparisonTraces = useMemo(() => {
    const half = data.psdFreqHz.length;
    if (psdScale === 'linear') {
      return [
        { label: 'FM Meas (∝f²)', role: 'modulated' as const, magValues: data.psdFmMeasured },
        { label: 'PM Meas (PLL/Flat)', role: 'carrier' as const, magValues: data.psdPmMeasured },
        { label: 'FM f² Theory', role: 'theory' as const, magValues: data.psdFmTheory, dashed: true },
        { label: 'PM |H|² Theory', role: 'recovered' as const, magValues: data.psdPmTheory, dashed: true },
      ];
    }
    let peak = 1e-12;
    for (let i = 0; i < half; i++) {
      if (data.psdFmMeasured[i] > peak) peak = data.psdFmMeasured[i];
      if (data.psdPmMeasured[i] > peak) peak = data.psdPmMeasured[i];
      if (data.psdFmTheory[i] > peak) peak = data.psdFmTheory[i];
      if (data.psdPmTheory[i] > peak) peak = data.psdPmTheory[i];
    }
    const toDb = (src: Float32Array) => {
      const out = new Float32Array(half);
      for (let i = 0; i < half; i++) {
        out[i] = 10 * Math.log10(Math.max(src[i] / peak, 1e-7));
      }
      return out;
    };
    return [
      { label: 'FM Meas (dB rel)', role: 'modulated' as const, magValues: toDb(data.psdFmMeasured) },
      { label: 'PM Meas (dB rel)', role: 'carrier' as const, magValues: toDb(data.psdPmMeasured) },
      { label: 'FM f² Theory (dB)', role: 'theory' as const, magValues: toDb(data.psdFmTheory), dashed: true },
      { label: 'PM Theory (dB)', role: 'recovered' as const, magValues: toDb(data.psdPmTheory), dashed: true },
    ];
  }, [data.psdFreqHz, data.psdFmMeasured, data.psdPmMeasured, data.psdFmTheory, data.psdPmTheory, psdScale]);

  const maxYCurve = Math.ceil(
    Math.max(...data.sweepTheorySnrDb, ...data.sweepMeasuredSnrDb, 50) / 10,
  ) * 10;
  const minYCurve = Math.floor(
    Math.min(...data.sweepMeasuredSnrDb, ...data.sweepLimiterOffSnrDb, -15) / 10,
  ) * 10;
  const kneeIdx = data.sweepGammaDb.indexOf(data.measuredThresholdKneeGammaDb);
  const kneeSnrY =
    kneeIdx >= 0
      ? data.sweepMeasuredSnrDb[kneeIdx]
      : data.measuredThresholdKneeGammaDb + 5;

  const maxFomY = Math.ceil(Math.max(...data.fomVsDTheory, 20) * 1.15);
  const sliceLen = Math.min(900, data.timeAxisSec.length);
  const maxPsdFreqHz = Math.max(850, data.chain.lpfCutoffHz * 1.9);

  const pllCurveX = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < data.psdFreqHz.length; i++) {
      if (data.psdFreqHz[i] <= maxPsdFreqHz) arr.push(Math.round(data.psdFreqHz[i]));
    }
    return arr;
  }, [data.psdFreqHz, maxPsdFreqHz]);
  const pllCurveY = useMemo(() => pllCurveX.map((_, i) => data.pllMagSq[i] ?? 0), [pllCurveX, data.pllMagSq]);
  const lpfCurveY = useMemo(() => pllCurveX.map((_, i) => data.lpfMagSq[i] ?? 0), [pllCurveX, data.lpfMagSq]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              FM vs PM Noise Analysis, PSD Shaping &amp; Threshold Dashboard
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Mode: {isFm ? `FM (Δf=${Math.round(data.effectivePeakDevHz)} Hz, D=${data.devRatioD.toFixed(2)})` : `PM (kp=${data.config.pmSensitivityKp.toFixed(2)} rad/V, βp=${data.pmBetaRad.toFixed(2)} rad, Δf_eff=${Math.round(data.effectivePeakDevHz)} Hz)`} · Carson BT={Math.round(data.carsonBwHz)} Hz
            </p>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            {(
              [
                { id: 'threshold', label: 'Threshold & Limiter' },
                { id: 'psd', label: 'FM f² vs PM PSD' },
                { id: 'slips-fom', label: '2π Clicks & FoM' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  tab === t.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {tab === 'threshold' && (
          <div className="space-y-4">
            <TheoryCurvePlot
              title="Output SNR vs γ (Limiter ON vs Bypassed)"
              xLabel="Reference Input SNR γ (dB)"
              yLabel="Output SNR (dB)"
              xUnit="dB"
              yUnit="dB"
              xRange={[0, 36]}
              yRange={[minYCurve, maxYCurve]}
              series={[
                {
                  label: `Measured ${isFm ? 'FM' : 'PM'} (Limiter ${data.config.limiterEnabled ? 'ON' : 'OFF'})`,
                  role: 'modulated',
                  x: data.sweepGammaDb,
                  y: data.sweepMeasuredSnrDb,
                },
                {
                  label: 'Limiter Bypassed (Ref)',
                  role: 'noise',
                  x: data.sweepGammaDb,
                  y: data.sweepLimiterOffSnrDb,
                },
                {
                  label: isFm ? 'High-CNR FM Theory (3D²·Pm·γ)' : 'High-CNR PM Theory (kp²·Pm·PR/N₀W)',
                  role: 'theory',
                  x: data.sweepGammaDb,
                  y: data.sweepTheorySnrDb,
                  dashed: true,
                },
              ]}
              kneeAnnotation={{
                x: data.measuredThresholdKneeGammaDb,
                y: kneeSnrY,
                label: `Knee γ≈${data.measuredThresholdKneeGammaDb} dB (CNR_IF=${data.measuredThresholdKneeIfCnrDb.toFixed(1)} dB)`,
              }}
              height={295}
              testId="fm-threshold-knee-curve"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TimePlot
                title={`IF Zero-Crossings (${data.zeroCrossings.jitterRmsUs.toFixed(1)} μs RMS)`}
                timeAxisSec={zeroCrossTimeSec}
                traces={[
                  { label: 'Clean TX', role: 'theory', samples: data.zeroCrossings.cleanWave, dashed: true },
                  { label: 'Noisy IF', role: 'carrier', samples: data.zeroCrossings.noisyWave },
                ]}
                height={240}
                testId="fm-zero-crossings"
              />

              <IQPlot
                title={`Post-Limiter I/Q (σφ = ${data.phasorData.phaseJitterDegRms.toFixed(1)}°)`}
                inPhase={data.phasorData.iNoisy}
                quadrature={data.phasorData.qNoisy}
                role={data.isBelowThreshold ? 'noise' : 'modulated'}
                maxRangeV={Math.max(2.0, data.config.carrierAmpV * 1.45)}
                height={240}
                testId="fm-iq-phasor-cloud"
              />
            </div>
          </div>
        )}

        {tab === 'psd' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--text-secondary)]">
                Matched Post-Limiter Residual Noise PSD (identical RF+noise input fed to FM dφ/dt &amp; PM detector) · Active slope: <strong className="font-mono text-[var(--text-primary)]">{data.psdSlopeDbPerOct.toFixed(1)} dB/oct</strong>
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
                title="Matched FM (f²) vs PM Noise PSD"
                freqHz={data.psdFreqHz}
                traces={psdComparisonTraces}
                yLabelOverride={psdScale === 'linear' ? 'Noise Density (V²)' : 'Noise PSD (dB rel)'}
                yUnitLabel={psdScale === 'linear' ? 'V²' : 'dB'}
                maxFreqHz={maxPsdFreqHz}
                height={265}
                testId="fm-pm-matched-psd"
              />

              <TheoryCurvePlot
                title="PM Loop |H_PLL|² & LPF |H_LPF|²"
                xLabel="Baseband Frequency (Hz)"
                yLabel="Magnitude Squared |H(f)|²"
                xUnit="Hz"
                yUnit=""
                xRange={[0, maxPsdFreqHz]}
                yRange={[0, 1.15]}
                series={[
                  {
                    label: data.config.pmDetectorType === 'pll' ? `|H_PLL(f)|² (BW=${data.config.pllBandwidthHz}Hz)` : 'Unwrapped PD |H|=1',
                    role: 'carrier',
                    x: pllCurveX,
                    y: pllCurveY,
                  },
                  {
                    label: `Audio LPF (${Math.round(data.chain.lpfCutoffHz)} Hz)`,
                    role: 'theory',
                    x: pllCurveX,
                    y: lpfCurveY,
                    dashed: true,
                  },
                ]}
                height={265}
                testId="pm-pll-transfer"
              />
            </div>

            <TimePlot
              title="Residual Output Error e(t) = m̂(t) − m(t)"
              timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
              traces={[
                { label: 'Residual Error e(t)', role: 'noise', samples: data.chain.recoveryError.slice(0, sliceLen) },
              ]}
              height={205}
              testId="fm-residual-error"
            />
          </div>
        )}

        {tab === 'slips-fom' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TimePlot
                title={`Unwrapped Phase Error φ_err (${data.clickCount} 2π slips)`}
                timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
                traces={[
                  {
                    label: 'Unwrapped Phase Err (rad)',
                    role: 'noise',
                    samples: data.chain.unwrappedPhaseErrorRad.slice(0, sliceLen),
                  },
                  ...(data.config.angleMode === 'pm' && data.config.pmDetectorType === 'pll'
                    ? [
                        {
                          label: 'PLL Phase Err (rad)',
                          role: 'carrier' as const,
                          samples: data.chain.pllPhaseErrorRad.slice(0, sliceLen),
                          dashed: true,
                        },
                      ]
                    : []),
                ]}
                height={250}
                testId="fm-phase-slip-trace"
              />

              <TimePlot
                title={isFm ? 'Pre-LPF Discriminator Spikes' : 'Pre-LPF Phase Detector Output'}
                timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
                traces={[
                  {
                    label: isFm ? 'Pre-LPF dθ/dt' : 'Pre-LPF PD Out',
                    role: 'modulated',
                    samples: data.chain.discPreLpfOut.slice(0, sliceLen),
                  },
                  {
                    label: 'Ref Message m(t)',
                    role: 'theory',
                    samples: data.normalizedMessage.slice(0, sliceLen),
                    dashed: true,
                  },
                ]}
                height={250}
                testId="fm-click-spikes"
              />
            </div>

            {data.clickTimesMs.length > 0 ? (
              <div className="text-xs font-mono bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 px-3 py-2 rounded">
                Detected {data.clickCount} real ±2π cycle slips at: {data.clickTimesMs.slice(0, 12).map((ms) => `${ms.toFixed(1)} ms`).join(', ')}
                {data.clickTimesMs.length > 12 ? ` (+${data.clickTimesMs.length - 12} more)` : ''}
              </div>
            ) : (
              <div className="text-xs font-mono bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 px-3 py-2 rounded">
                0 cycle slips detected in window — phasor remains locked away from origin (lower γ ≤ knee or enable fading to trigger genuine 2π clicks).
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {isFm ? (
                <TheoryCurvePlot
                  title="FM Figure of Merit vs D = Δf/W"
                  xLabel="Deviation Ratio D = Δf / W"
                  yLabel="Figure of Merit F_FM"
                  xUnit=""
                  yUnit="×"
                  xRange={[0, 3.25]}
                  yRange={[0, maxFomY]}
                  series={[
                    { label: 'Measured FM F', role: 'recovered', x: data.fomVsDAxis, y: data.fomVsDMeasured },
                    { label: 'Theory 3D²·Pm', role: 'theory', x: data.fomVsDAxis, y: data.fomVsDTheory, dashed: true },
                    { label: 'Baseband (F=1)', role: 'noise', x: data.fomVsDAxis, y: data.fomBasebandRef, dashed: true },
                  ]}
                  kneeAnnotation={{
                    x: Math.min(3.2, Math.max(0, data.devRatioD)),
                    y: Math.min(maxFomY * 0.9, data.fomLinearTheory ?? 1),
                    label: `D=${data.devRatioD.toFixed(1)}, F=${(data.fomLinearTheory ?? 0).toFixed(1)}`,
                  }}
                  height={240}
                  testId="fm-fom-vs-d"
                />
              ) : (
                <TimePlot
                  title="PM Inst Freq Prop to dm(t)/dt"
                  timeAxisSec={data.timeAxisSec.slice(0, sliceLen)}
                  traces={[
                    {
                      label: 'Message m(t)',
                      role: 'message',
                      samples: data.normalizedMessage.slice(0, sliceLen),
                    },
                    {
                      label: 'Normalized dm/dt',
                      role: 'modulated',
                      samples: data.chain.messageDerivativeNorm.slice(0, sliceLen),
                    },
                  ]}
                  height={240}
                  testId="pm-derivative-view"
                />
              )}

              <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 flex flex-col justify-center space-y-2 text-xs text-[var(--text-secondary)]">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isFm ? 'FM Threshold & Bandwidth Trade-Off' : 'PM Phase Sensitivity & Derivative Scaling'}
                </div>
                {isFm ? (
                  <>
                    <p>
                      Increasing Δf widens Carson IF bandwidth BT = 2(Δf + W) = 2(D+1)W and lets slightly more IF noise pass, yet post-detection SNR grows quadratically as <strong>3D²·Pm·γ</strong> above threshold.
                    </p>
                    <p>
                      When IF CNR falls below ~10 dB, the noise phasor encircles the origin and creates abrupt <strong>±2π cycle slips</strong>, differentiating into loud threshold click impulses!
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      In PM, phase deviation stays fixed at <strong>βp = kp·Am = {data.pmBetaRad.toFixed(2)} rad</strong> regardless of message frequency fm, whereas instantaneous frequency deviation <strong>Δf_PM = kp·Am·fm ({Math.round(data.effectivePeakDevHz)} Hz)</strong> scales linearly with dm/dt!
                    </p>
                    <p>
                      Unlike FM (3D²·Pm), PM is characterized by <strong>SNR_post,PM = kp²·Pm·PR/(N₀W)</strong> and flat detector noise PSD shaped by the PLL loop &amp; audio LPF.
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Phase 8 & Phase 11 FM vs PM Engineering Reference Table */}
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2.5 overflow-x-auto">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          FM vs PM vs Linear Modulation Noise Performance Comparison (Lecture Slides 29–32)
        </h3>
        <table className="w-full text-left text-xs border-collapse min-w-[680px]">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
              <th className="py-1.5 pr-3 font-medium">Scheme</th>
              <th className="py-1.5 pr-3 font-medium">Information Carrier</th>
              <th className="py-1.5 pr-3 font-medium">IF Bandwidth BT</th>
              <th className="py-1.5 pr-3 font-medium">Noise PSD Shape</th>
              <th className="py-1.5 pr-3 font-medium">SNR / FoM Reference</th>
              <th className="py-1.5 font-medium">Limiter &amp; Threshold Behavior</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)] font-mono text-[11px]">
            <tr className={isFm ? 'bg-[var(--accent-primary)]/5' : ''}>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">
                FM (Active: D={data.devRatioD.toFixed(2)})
              </td>
              <td className="py-1.5 pr-3 font-sans">Instantaneous freq fc + kf m(t)</td>
              <td className="py-1.5 pr-3">2(Δf+W) = 2(D+1)W ({isFm ? `${Math.round(data.carsonBwHz)} Hz` : '6W @ D=2'})</td>
              <td className="py-1.5 pr-3">S_n(f) = N₀f²/(2PR) (+6 dB/oct)</td>
              <td className="py-1.5 pr-3">F_FM = 3D²·Pm (6 @ D=2, +7.78 dB)</td>
              <td className="py-1.5 font-sans">Hard limiter strips AM fades; 2π cycle slips cause click threshold below ~10 dB CNR</td>
            </tr>
            <tr className={!isFm ? 'bg-[var(--accent-primary)]/5' : ''}>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">
                PM (Active: kp={data.config.pmSensitivityKp.toFixed(2)})
              </td>
              <td className="py-1.5 pr-3 font-sans">Instantaneous phase kp m(t)</td>
              <td className="py-1.5 pr-3">2(Δf_PM+W); Δf_PM∝dm/dt</td>
              <td className="py-1.5 pr-3">S_n(f) = |H_PLL|²·N₀/(2PR) (Flat)</td>
              <td className="py-1.5 pr-3 font-sans">kp²Pm·PR/(N₀W) (No D² FoM)</td>
              <td className="py-1.5 font-sans">Limiter helps amplitude constancy; PLL/PD loses lock &amp; slips 2π cycles at low CNR</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 font-sans font-medium text-[var(--text-primary)]">AM (μ=1) / DSB / SSB</td>
              <td className="py-1.5 pr-3 font-sans">Envelope / Sidebands</td>
              <td className="py-1.5 pr-3">2W (AM/DSB) / W (SSB)</td>
              <td className="py-1.5 pr-3">Flat N₀ or N₀/2 over [−W, W]</td>
              <td className="py-1.5 pr-3">F_AM=1/3 (−4.77 dB); DSB/SSB=1</td>
              <td className="py-1.5 font-sans">AM wastes 2/3 power &amp; suffers envelope threshold; DSB/SSB need coherent LO sync</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
