import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { getPlotPalette } from '../../constants/palette';
import {
  computeQuarterWaveAntennaMeters,
  evaluateWhyModulate,
} from '../../engine/amplitudeModulation';
import { computeSamplePowerW } from '../../engine/fundamentals';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { SpectrumPlot, TheoryCurvePlot, TimePlot } from '../plots';

interface AntennaBand {
  label: string;
  freqHz: number;
  note: string;
}

const ANTENNA_BANDS: AntennaBand[] = [
  { label: 'Voice (1 kHz)', freqHz: 1e3, note: '75 km (impractical)' },
  { label: 'AM Radio (1 MHz)', freqHz: 1e6, note: '75 m broadcast tower' },
  { label: 'FM Radio (100 MHz)', freqHz: 100e6, note: '0.75 m whip antenna' },
  { label: 'Wi-Fi (2.4 GHz)', freqHz: 2.4e9, note: '3.1 cm PCB trace' },
];

function formatLength(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  if (meters >= 1) return `${meters.toFixed(2)} m`;
  return `${(meters * 100).toFixed(2)} cm`;
}

function AntennaScaleCanvas({ selectedBandIdx }: { selectedBandIdx: number }) {
  const theme = useSimulatorStore((s) => s.theme);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = getPlotPalette(theme);
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, w, h);

    // Log10 scale from 1 cm (0.01 m, log=-2) to 100 km (1e5 m, log=5)
    const logMin = -2;
    const logMax = 5.2;
    const padL = 118;
    const padR = 24;
    const padT = 26;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const toX = (m: number) => {
      const lv = Math.log10(Math.max(0.01, m));
      return padL + ((lv - logMin) / (logMax - logMin)) * plotW;
    };

    // Gridlines at decades: 1 cm, 1 m, 100 m, 10 km
    const decades = [
      { val: 0.01, lbl: '1 cm' },
      { val: 0.1, lbl: '10 cm' },
      { val: 1, lbl: '1 m' },
      { val: 100, lbl: '100 m' },
      { val: 10000, lbl: '10 km' },
    ];
    ctx.font = '400 10px "IBM Plex Mono", monospace';
    for (const d of decades) {
      const gx = toX(d.val);
      ctx.strokeStyle = palette.grid;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();

      ctx.fillStyle = palette.mutedText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(d.lbl, gx, padT + plotH + 6);
    }

    // Human height reference line (1.7 m)
    const humanX = toX(1.7);
    ctx.strokeStyle = palette.highlight;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(humanX, padT - 4);
    ctx.lineTo(humanX, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = palette.highlight;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Human (1.7 m)', humanX + 4, padT - 2);

    const rowH = plotH / ANTENNA_BANDS.length;
    ANTENNA_BANDS.forEach((b, idx) => {
      const lenM = computeQuarterWaveAntennaMeters(b.freqHz);
      const yMid = padT + rowH * (idx + 0.52);
      const active = idx === selectedBandIdx;
      const xEnd = Math.min(w - padR, toX(lenM));
      const barW = Math.max(4, xEnd - padL);

      ctx.fillStyle = active ? palette.text : palette.mutedText;
      ctx.font = active ? '600 11px "DM Sans", sans-serif' : '400 11px "DM Sans", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, padL - 10, yMid);

      // Drawn-to-log-scale antenna mast bar
      ctx.fillStyle = active ? palette.modulated : `${palette.carrier}99`;
      ctx.fillRect(padL, yMid - 7, barW, 14);

      const lenText = formatLength(lenM);
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      if (xEnd > w - padR - 64) {
        ctx.fillStyle = '#0F172A';
        ctx.textAlign = 'right';
        ctx.fillText(lenText, xEnd - 6, yMid);
      } else {
        ctx.fillStyle = palette.text;
        ctx.textAlign = 'left';
        ctx.fillText(lenText, xEnd + 6, yMid);
      }
    });
  }, [selectedBandIdx, theme]);

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
      <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          Quarter-Wave Antenna Size L = c / (4f) Drawn to Log Scale
        </h3>
        <span className="text-[11px] font-mono text-[var(--text-muted)] whitespace-nowrap shrink-0">
          1 cm to 100 km
        </span>
      </div>
      <canvas ref={canvasRef} width={640} height={190} className="w-full h-48 block" />
    </div>
  );
}

export function WhyModulatePage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [messageFreqHz, setMessageFreqHz] = useState(400);
  const [carrierHz, setCarrierHz] = useState(3200);
  const [tuneCenterHz, setTuneCenterHz] = useState(5200);
  const [tuneBandwidthHz, setTuneBandwidthHz] = useState(1800);
  const [selectedBandIdx, setSelectedBandIdx] = useState(2);

  const handleReset = () => {
    setMessageFreqHz(400);
    setCarrierHz(3200);
    setTuneCenterHz(5200);
    setTuneBandwidthHz(1800);
    setSelectedBandIdx(2);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  const simData = useMemo(() => {
    const res = evaluateWhyModulate({
      messageFreqHz,
      carrierHz,
      tuneCenterHz,
      tuneBandwidthHz,
    });

    const basePow = computeSamplePowerW(res.basebandSamples);
    const transPow = computeSamplePowerW(res.translatedSamples);
    const fdmPow = computeSamplePowerW(res.fdmSamples);
    const tunedPow = computeSamplePowerW(res.tunedOutSamples);
    const adjPow = Math.max(1e-6, fdmPow - tunedPow);
    const fdmSelectivityDb = 10 * Math.log10(Math.max(1e-6, tunedPow / adjPow));

    // Antenna length vs frequency curve across 1 kHz .. 3 GHz (log-freq vs log-length)
    const logF: number[] = [];
    const logL: number[] = [];
    for (let lf = 3; lf <= 9.5; lf += 0.25) {
      const f = Math.pow(10, lf);
      logF.push(lf);
      logL.push(Math.log10(computeQuarterWaveAntennaMeters(f)));
    }

    const activeBand = ANTENNA_BANDS[selectedBandIdx];
    const activeAntM = computeQuarterWaveAntennaMeters(activeBand.freqHz);

    return {
      ...res,
      basePow,
      transPow,
      fdmPow,
      tunedPow,
      fdmSelectivityDb,
      logF,
      logL,
      activeBand,
      activeAntM,
    };
  }, [messageFreqHz, carrierHz, tuneCenterHz, tuneBandwidthHz, selectedBandIdx]);

  const basebandMaxHz = messageFreqHz * 1.8;

  const readouts: ReadoutItem[] = [
    {
      id: 'antenna',
      label: `λ/4 Antenna (${simData.activeBand.label})`,
      measured: formatLength(simData.activeAntM),
      formula: formatLength(2.99792458e8 / (4 * simData.activeBand.freqHz)),
      unit: '',
      definition: 'L = c / (4f)',
      matchesFormula: true,
    },
    {
      id: 'bw',
      label: 'Translated Passband BW',
      measured: (2 * basebandMaxHz).toFixed(0),
      formula: `2 × ${basebandMaxHz.toFixed(0)}`,
      unit: 'Hz',
      definition: 'Centered at fc (DSB translation)',
      matchesFormula: true,
    },
    {
      id: 'power',
      label: 'Translated Power vs ½ Pm',
      measured: simData.transPow.toFixed(3),
      formula: (0.5 * simData.basePow).toFixed(3),
      unit: 'W',
      definition: 'x(t)cos(2πfct) halves average power',
      matchesFormula: Math.abs(simData.transPow - 0.5 * simData.basePow) < 0.03,
    },
    {
      id: 'fdm-snr',
      label: 'FDM Tuned-to-Adjacent Ratio',
      measured: simData.fdmSelectivityDb.toFixed(1),
      formula: `${simData.tunedPow.toFixed(2)} / ${simData.fdmPow.toFixed(2)} W`,
      unit: 'dB',
      definition: `Tuned power in [${Math.round(tuneCenterHz - tuneBandwidthHz / 2)}, ${Math.round(tuneCenterHz + tuneBandwidthHz / 2)}] Hz (index 1.00)`,
      matchesFormula: null,
    },
  ];

  const observations = [
    `At ${simData.activeBand.label}, a quarter-wave antenna measures ${formatLength(simData.activeAntM)}—translating audio to MHz/GHz shrinks km-tall towers down to handheld dimensions.`,
    simData.hasLowCarrierOverlap
      ? `Warning: fc = ${carrierHz} Hz is too close to the message top edge (${Math.round(basebandMaxHz)} Hz), so the lower sideband folds past 0 Hz and overlaps!`
      : `Translating to fc = ${carrierHz} Hz centers both sidebands cleanly at ${carrierHz} ± ${Math.round(basebandMaxHz)} Hz with zero baseband overlap.`,
    `Multiplexing places three independent signals at 2.2, 5.2, and 8.2 kHz; sweeping the receiver window to ${tuneCenterHz} Hz isolates that station without interference.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
          Translation, multiplexing & antenna controls
        </h2>

        <div>
          <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
            RF band for antenna scale
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {ANTENNA_BANDS.map((b, i) => (
              <button
                key={b.label}
                type="button"
                onClick={() => setSelectedBandIdx(i)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  selectedBandIdx === i
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Message fundamental fm</span>
            <span className="font-mono tabular-nums font-medium">{messageFreqHz} Hz</span>
          </div>
          <input
            type="range"
            min={200}
            max={900}
            step={50}
            value={messageFreqHz}
            onChange={(e) => setMessageFreqHz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
            <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
          </div>
          <input
            type="range"
            min={500}
            max={7500}
            step={100}
            value={carrierHz}
            onChange={(e) => setCarrierHz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        {simData.hasLowCarrierOverlap && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Carrier too low: fc ({carrierHz} Hz) &le; signal bandwidth ({Math.round(basebandMaxHz)} Hz) causes spectral fold-over and sideband overlap.
            </span>
          </div>
        )}

        <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            FDM Receiver Tuning Window
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {simData.carrierCentersHz.map((c, idx) => (
              <button
                key={c}
                type="button"
                onClick={() => setTuneCenterHz(c)}
                className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                  Math.abs(tuneCenterHz - c) < 250
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Ch {idx + 1} ({(c / 1000).toFixed(1)}k)
              </button>
            ))}
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Receiver tune center</span>
              <span className="font-mono tabular-nums font-medium">{tuneCenterHz} Hz</span>
            </div>
            <input
              type="range"
              min={1500}
              max={9500}
              step={100}
              value={tuneCenterHz}
              onChange={(e) => setTuneCenterHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Tuner filter width B</span>
              <span className="font-mono tabular-nums font-medium">{tuneBandwidthHz} Hz</span>
            </div>
            <input
              type="range"
              min={800}
              max={3200}
              step={100}
              value={tuneBandwidthHz}
              onChange={(e) => setTuneBandwidthHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <AntennaScaleCanvas selectedBandIdx={selectedBandIdx} />
          <TheoryCurvePlot
            title="Antenna Length vs Frequency (Log10–Log10)"
            xLabel="Log10 Frequency (log10 Hz)"
            yLabel="Log10 Length (log10 m)"
            xUnit="log Hz"
            yUnit="log m"
            series={[
              { label: 'L = c / (4f)', role: 'modulated', x: simData.logF, y: simData.logL, dashed: true },
            ]}
            xRange={[3, 9.5]}
            yRange={[-2, 5.2]}
            kneeAnnotation={{
              x: Math.log10(simData.activeBand.freqHz),
              y: Math.log10(simData.activeAntM),
              label: formatLength(simData.activeAntM),
            }}
            height={225}
          />
        </div>

        <SpectrumPlot
          title="Spectrum Sliding Up to Carrier fc"
          freqHz={simData.freqHz}
          traces={[
            { label: 'Baseband |X(f)|', role: 'message', magValues: simData.basebandMagV },
            { label: `Translated around ${carrierHz} Hz`, role: 'modulated', magValues: simData.translatedMagV },
          ]}
          maxFreqHz={9500}
          bandwidthBracketHz={[
            Math.max(0, carrierHz - basebandMaxHz),
            carrierHz + basebandMaxHz,
          ]}
          height={230}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SpectrumPlot
            title="Frequency-Division Multiplexing & Tuning Window"
            freqHz={simData.freqHz}
            traces={[
              { label: '3 FDM stations', role: 'carrier', magValues: simData.fdmMagV },
            ]}
            maxFreqHz={10500}
            bandwidthBracketHz={[
              Math.max(0, tuneCenterHz - tuneBandwidthHz / 2),
              tuneCenterHz + tuneBandwidthHz / 2,
            ]}
            height={230}
          />
          <TimePlot
            title="Isolated Tuned Station Waveform"
            timeAxisSec={simData.timeAxisSec.slice(0, 600)}
            traces={[
              { label: `Tuned @ ${tuneCenterHz} Hz`, role: 'recovered', samples: simData.tunedOutSamples.slice(0, 600) },
            ]}
            height={230}
          />
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="Why modulate"
      note="Modulation translates baseband signals to high carriers so antennas shrink to practical sizes, multiple stations share one medium via frequency-division multiplexing, and channels match propagation bands without spectral overlap."
      formulas={[
        { label: 'Antenna', tex: 'L=\\frac{c}{4f}' },
        { label: 'Translation', tex: 'x(t)\\cos(2\\pi f_c t)\\leftrightarrow \\tfrac{1}{2}[X(f-f_c)+X(f+f_c)]' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}
