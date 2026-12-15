import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Sparkles } from 'lucide-react';
import { getPlotPalette } from '../../../constants/palette';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import type { SchemeEvaluationResult, SchemeId, TradeoffLabResult } from '../../../engine/schemesTradeoffLab';
import { OriginalVsRecoveredPlot, SpectrumPlot, TheoryCurvePlot, TimePlot } from '../../plots';
import { formatKhz } from './compareTypes';

interface SignalSpectrumLabSectionProps {
  result: TradeoffLabResult;
  activeInspectorId: SchemeId;
  onSelectInspector: (id: SchemeId) => void;
}

type SyncViewMode = 'both' | 'time' | 'spectrum';

interface SyncCanvasProps {
  xValues: Float32Array;
  yValues: Float32Array;
  envUpper?: Float32Array;
  envLower?: Float32Array;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  color: string;
  envColor?: string;
  cursorX: number | null;
  onCursorXChange: (x: number | null) => void;
  channelMaskRange?: [number, number];
  isSpectrum?: boolean;
  height?: number;
  labelLeft: string;
  labelRight?: string;
}

function SyncMiniCanvas({
  xValues,
  yValues,
  envUpper,
  envLower,
  xMin,
  xMax,
  yMin,
  yMax,
  color,
  envColor,
  cursorX,
  onCursorXChange,
  channelMaskRange,
  isSpectrum = false,
  height = 112,
  labelLeft,
  labelRight,
}: SyncCanvasProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = useState(320);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setWidth(Math.max(180, Math.floor(entry.contentRect.width)));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const palette = getPlotPalette(theme);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.floor(width * dpr);
    const ch = Math.floor(height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, width, height);

    const padL = 36;
    const padR = 8;
    const padT = 18;
    const padB = 18;
    const plotW = Math.max(20, width - padL - padR);
    const plotH = Math.max(20, height - padT - padB);
    const spanX = Math.max(1e-6, xMax - xMin);
    const spanY = Math.max(1e-6, yMax - yMin);

    const toPx = (x: number) => padL + ((x - xMin) / spanX) * plotW;
    const toPy = (y: number) => padT + plotH - ((y - yMin) / spanY) * plotH;

    // Grid & midline
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL + 0.5, padT + 0.5, plotW, plotH);

    const midY = (yMin + yMax) * 0.5;
    const midPy = Math.round(toPy(midY)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padL, midPy);
    ctx.lineTo(padL + plotW, midPy);
    ctx.stroke();

    // Channel bandwidth passband mask & out-of-band shading for spectrum panels
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    if (isSpectrum && channelMaskRange) {
      const [m1, m2] = channelMaskRange;
      const x1 = toPx(m1);
      const x2 = toPx(m2);
      // Out-of-band zones shaded softly
      ctx.fillStyle = `${palette.noise}18`;
      if (x1 > padL) ctx.fillRect(padL, padT, Math.min(plotW, x1 - padL), plotH);
      if (x2 < padL + plotW) {
        const sx = Math.max(padL, x2);
        ctx.fillRect(sx, padT, padL + plotW - sx, plotH);
      }
      // Passband mask box
      const bx1 = Math.max(padL, x1);
      const bx2 = Math.min(padL + plotW, x2);
      if (bx2 > bx1) {
        ctx.fillStyle = `${palette.recovered}16`;
        ctx.fillRect(bx1, padT, bx2 - bx1, plotH);
      }
      ctx.strokeStyle = palette.recovered;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      if (x1 >= padL && x1 <= padL + plotW) {
        ctx.moveTo(x1, padT);
        ctx.lineTo(x1, padT + plotH);
      }
      if (x2 >= padL && x2 <= padL + plotW) {
        ctx.moveTo(x2, padT);
        ctx.lineTo(x2, padT + plotH);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Optional envelope traces (AM / Constant-envelope FM/PM)
    if (envUpper && envLower && xValues.length > 0) {
      ctx.strokeStyle = envColor ?? palette.carrier;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 3]);
      const len = Math.min(xValues.length, envUpper.length, envLower.length);
      const stride = Math.max(1, Math.floor(len / Math.max(160, plotW * 2)));
      for (const env of [envUpper, envLower]) {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < len; i += stride) {
          const xv = xValues[i];
          if (xv < xMin || xv > xMax) continue;
          const px = toPx(xv);
          const py = toPy(env[i]);
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Main waveform or spectrum curve
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    const len = Math.min(xValues.length, yValues.length);
    let visibleCount = 0;
    for (let i = 0; i < len; i++) {
      if (xValues[i] >= xMin && xValues[i] <= xMax) visibleCount++;
    }
    const stride = Math.max(1, Math.floor(visibleCount / Math.max(240, plotW * 2)));
    let started = false;
    for (let i = 0; i < len; i++) {
      const xv = xValues[i];
      if (xv < xMin || xv > xMax) continue;
      if (i % stride !== 0 && i !== len - 1) continue;
      const px = toPx(xv);
      const py = toPy(yValues[i]);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();

    // Shared cursor guide line
    if (cursorX !== null && cursorX >= xMin && cursorX <= xMax) {
      const cx = toPx(cursorX);
      ctx.strokeStyle = palette.highlight;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Labels & ticks
    ctx.fillStyle = palette.mutedText;
    ctx.font = '400 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(yMax.toFixed(0), padL - 4, padT + 4);
    ctx.fillText(yMin.toFixed(0), padL - 4, padT + plotH - 4);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = palette.text;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText(labelLeft, padL, 3);
    if (labelRight) {
      ctx.textAlign = 'right';
      ctx.fillStyle = palette.mutedText;
      ctx.fillText(labelRight, width - padR, 3);
    }

    ctx.fillStyle = palette.mutedText;
    ctx.font = '400 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${xMin.toFixed(1)}`, padL, height - 2);
    ctx.textAlign = 'right';
    ctx.fillText(`${xMax.toFixed(1)} ${isSpectrum ? 'kHz' : 'ms'}`, width - padR, height - 2);

    ctx.restore();
  }, [
    channelMaskRange,
    color,
    cursorX,
    envColor,
    envLower,
    envUpper,
    height,
    isSpectrum,
    labelLeft,
    labelRight,
    theme,
    width,
    xMax,
    xMin,
    xValues,
    yMax,
    yMin,
  ]);

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const padL = 36;
    const padR = 8;
    const plotW = Math.max(20, rect.width - padL - padR);
    const rx = e.clientX - rect.left - padL;
    if (rx < 0 || rx > plotW) {
      onCursorXChange(null);
      return;
    }
    onCursorXChange(xMin + (rx / plotW) * (xMax - xMin));
  };

  return (
    <div ref={containerRef} className="w-full">
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: `${height}px` }}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => onCursorXChange(null)}
        className="block rounded border border-[var(--border-hairline)] cursor-crosshair"
      />
    </div>
  );
}

function getChannelMaskBoundsKhz(scheme: SchemeEvaluationResult, result: TradeoffLabResult): [number, number] {
  const halfChan = result.params.availableChannelBwKhz * 0.5;
  const wKhz = result.messageBwKhz;
  const center =
    scheme.id === 'SSB-SC'
      ? result.params.ssbSideband === 'usb'
        ? wKhz * 0.5
        : -wKhz * 0.5
      : scheme.id === 'VSB'
        ? wKhz * (1 - result.params.vsbVestigeFrac) * 0.5
        : 0;
  return [center - halfChan, center + halfChan];
}

function sampleAtX(xArr: Float32Array, yArr: Float32Array, targetX: number | null): number | null {
  if (targetX === null || xArr.length === 0 || yArr.length === 0) return null;
  const x0 = xArr[0];
  const xN = xArr[xArr.length - 1];
  if (targetX < x0 || targetX > xN || xN <= x0) return null;
  const frac = (targetX - x0) / (xN - x0);
  const idx = Math.max(0, Math.min(yArr.length - 1, Math.round(frac * (yArr.length - 1))));
  return yArr[idx];
}

export function SignalSpectrumLabSection({
  result,
  activeInspectorId,
  onSelectInspector,
}: SignalSpectrumLabSectionProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const palette = getPlotPalette(theme);

  const [viewMode, setViewMode] = useState<SyncViewMode>('both');
  const [timeWindowFrac, setTimeWindowFrac] = useState(0.35);
  const [freqSpanKhz, setFreqSpanKhz] = useState(50);
  const [syncTimeCursorMs, setSyncTimeCursorMs] = useState<number | null>(null);
  const [syncFreqCursorKhz, setSyncFreqCursorKhz] = useState<number | null>(null);
  const [showVsbFilterCurve, setShowVsbFilterCurve] = useState(false);

  const totalTimeMs = result.timeAxisMs.length > 0 ? result.timeAxisMs[result.timeAxisMs.length - 1] : 10;
  const timeMinMs = 0;
  const timeMaxMs = Math.max(totalTimeMs * 0.08, totalTimeMs * timeWindowFrac);

  const maxSpecOffsetKhz =
    result.freqAxisOffsetKhz.length > 0
      ? Math.max(5, Math.abs(result.freqAxisOffsetKhz[result.freqAxisOffsetKhz.length - 1]))
      : 100;
  const activeFreqSpanKhz = Math.min(maxSpecOffsetKhz, Math.max(6, freqSpanKhz));

  const sharedMsgPeak = useMemo(() => {
    let pk = 0.8;
    for (let i = 0; i < result.messageSamples.length; i++) {
      pk = Math.max(pk, Math.abs(result.messageSamples[i]));
    }
    return Math.ceil(pk * 1.15 * 10) / 10;
  }, [result.messageSamples]);

  const rfTimeYMax = useMemo(() => {
    let pk = 1.0;
    for (const s of result.schemes) {
      for (let i = 0; i < s.txWaveform.length; i += 4) {
        pk = Math.max(pk, Math.abs(s.txWaveform[i]));
      }
    }
    return Math.ceil(pk * 1.1 * 10) / 10;
  }, [result.schemes]);

  const inspectedScheme =
    result.schemes.find((s) => s.id === activeInspectorId) ?? result.schemes[0];

  const inspectorTimeSec = useMemo(() => {
    const out = new Float32Array(result.timeAxisMs.length);
    for (let i = 0; i < out.length; i++) out[i] = result.timeAxisMs[i] / 1000;
    return out;
  }, [result.timeAxisMs]);

  const inspectorFreqHz = useMemo(() => {
    const out = new Float32Array(result.freqAxisOffsetKhz.length);
    for (let i = 0; i < out.length; i++) out[i] = result.freqAxisOffsetKhz[i] * 1000;
    return out;
  }, [result.freqAxisOffsetKhz]);

  const msgCursorVal = sampleAtX(result.timeAxisMs, result.messageSamples, syncTimeCursorMs);

  return (
    <section
      aria-label="Synchronized 6-Scheme Signal and Spectrum Lab"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-4"
    >
      {/* Header + View Mode + Shared Cursor & Zoom Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Synchronized 6-Scheme Waveform & RF Spectrum Lab
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Identical baseband input m(t) modulates all 6 schemes · Shaded green mask = {result.params.availableChannelBwKhz.toFixed(1)} kHz channel · Hover any plot to move shared cursor
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-0.5">
          {(
            [
              ['both', 'Split Time + RF'],
              ['time', 'Time Only'],
              ['spectrum', 'Spectra Only'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                viewMode === mode
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Shared Message Strip + Zoom Sliders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
        <div className="lg:col-span-7">
          <SyncMiniCanvas
            xValues={result.timeAxisMs}
            yValues={result.messageSamples}
            xMin={timeMinMs}
            xMax={timeMaxMs}
            yMin={-sharedMsgPeak}
            yMax={sharedMsgPeak}
            color={palette.message}
            cursorX={syncTimeCursorMs}
            onCursorXChange={setSyncTimeCursorMs}
            height={92}
            labelLeft={`Shared Baseband m(t) · W=${result.messageBwKhz.toFixed(1)} kHz`}
            labelRight={
              syncTimeCursorMs !== null && msgCursorVal !== null
                ? `t=${syncTimeCursorMs.toFixed(2)} ms · m=${msgCursorVal.toFixed(2)} V`
                : `max|dm/dt|=${(result.messageDerivativeMaxVPerSec / 1000).toFixed(1)} kV/s`
            }
          />
        </div>

        <div className="lg:col-span-5 space-y-2.5 text-xs">
          <label className="block space-y-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Shared Time Window</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                0 – {timeMaxMs.toFixed(2)} ms
              </span>
            </div>
            <input
              type="range"
              aria-label="Shared Time Window Zoom"
              min={0.08}
              max={1.0}
              step={0.04}
              value={timeWindowFrac}
              onChange={(e) => setTimeWindowFrac(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Shared RF Spectrum Span (f − f<sub>c</sub>)</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                ±{activeFreqSpanKhz.toFixed(0)} kHz
              </span>
            </div>
            <input
              type="range"
              aria-label="Shared Spectrum Frequency Span"
              min={8}
              max={Math.round(maxSpecOffsetKhz)}
              step={2}
              value={activeFreqSpanKhz}
              onChange={(e) => setFreqSpanKhz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
            <span>
              Time cursor:{' '}
              {syncTimeCursorMs !== null ? `${syncTimeCursorMs.toFixed(2)} ms` : 'hover wave'}
            </span>
            <span>
              Freq cursor:{' '}
              {syncFreqCursorKhz !== null
                ? `${syncFreqCursorKhz >= 0 ? '+' : ''}${syncFreqCursorKhz.toFixed(1)} kHz`
                : 'hover spectrum'}
            </span>
          </div>
        </div>
      </div>

      {/* Synchronized 6-Panel Scheme Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3" data-testid="six-scheme-sync-grid">
        {result.schemes.map((s) => {
          const roleColor = palette[s.role];
          const isInspected = s.id === activeInspectorId;
          const isWinner = s.id === result.bestCandidateId;
          const maskBounds = getChannelMaskBoundsKhz(s, result);
          const timeCursorSample = sampleAtX(result.timeAxisMs, s.txWaveform, syncTimeCursorMs);
          const specCursorVal = sampleAtX(result.freqAxisOffsetKhz, s.txSpectrumDb, syncFreqCursorKhz);

          return (
            <div
              key={s.id}
              data-testid={`scheme-card-${s.id}`}
              className={`rounded-md border p-3 space-y-2 transition-colors ${
                isInspected
                  ? 'bg-[var(--bg-surface-muted)] border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: roleColor }}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">{s.shortLabel}</span>
                    {isWinner && (
                      <span className="text-[10px] font-mono font-semibold text-[var(--accent-primary)]">
                        · TOP PICK
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 tabular-nums">
                    BT: {formatKhz(s.occupiedBwKhz)} ({s.idealBwFormulaLabel}) · 99%: {formatKhz(s.measured99BwKhz)}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid={`enlarge-btn-${s.id}`}
                  onClick={() => onSelectInspector(s.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium whitespace-nowrap ${
                    isInspected
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                  }`}
                >
                  {isInspected ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                  <span>{isInspected ? 'Inspecting' : 'Enlarge'}</span>
                </button>
              </div>

              {(viewMode === 'both' || viewMode === 'time') && (
                <SyncMiniCanvas
                  xValues={result.timeAxisMs}
                  yValues={s.txWaveform}
                  envUpper={s.txEnvelopeUpper}
                  envLower={s.txEnvelopeLower}
                  xMin={timeMinMs}
                  xMax={timeMaxMs}
                  yMin={-rfTimeYMax}
                  yMax={rfTimeYMax}
                  color={roleColor}
                  envColor={palette.carrier}
                  cursorX={syncTimeCursorMs}
                  onCursorXChange={setSyncTimeCursorMs}
                  height={96}
                  labelLeft={s.constantEnvelope ? 'RF (Const)' : 'RF (+Env)'}
                  labelRight={
                    timeCursorSample !== null
                      ? `${timeCursorSample.toFixed(2)}V`
                      : s.amOvermodulated
                        ? 'Overmod!'
                        : `Pk ${Math.sqrt(s.txPeakPowerW).toFixed(1)}V`
                  }
                />
              )}

              {(viewMode === 'both' || viewMode === 'spectrum') && (
                <SyncMiniCanvas
                  xValues={result.freqAxisOffsetKhz}
                  yValues={s.txSpectrumDb}
                  xMin={-activeFreqSpanKhz}
                  xMax={activeFreqSpanKhz}
                  yMin={-65}
                  yMax={5}
                  color={roleColor}
                  cursorX={syncFreqCursorKhz}
                  onCursorXChange={setSyncFreqCursorKhz}
                  channelMaskRange={maskBounds}
                  isSpectrum
                  height={96}
                  labelLeft="RF Spec"
                  labelRight={
                    specCursorVal !== null
                      ? `${specCursorVal.toFixed(1)} dB`
                      : `OOB ${s.outOfBandPowerPct.toFixed(0)}%`
                  }
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
                <span>SNR<sub>out</sub>: {s.measuredOutputSnrDb.toFixed(1)} dB</span>
                <span>Fid: {s.fidelityPct.toFixed(0)}%</span>
                <span className={s.exceedsChannelBw ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}>
                  {s.exceedsChannelBw ? 'TRUNCATED' : 'IN MASK'}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Enlarged Scheme Inspector & VSB Filter View */}
      <div
        data-testid="enlarged-scheme-inspector"
        className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Enlarged Inspector · {inspectedScheme.fullName}
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {inspectedScheme.tradeoffNote}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {result.schemes.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectInspector(s.id)}
                className={`px-2 py-1 rounded border text-[11px] font-mono whitespace-nowrap ${
                  s.id === activeInspectorId
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                {s.id}
              </button>
            ))}
            <button
              type="button"
              data-testid="toggle-vsb-filter-btn"
              onClick={() => setShowVsbFilterCurve((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium whitespace-nowrap ${
                showVsbFilterCurve || inspectedScheme.id === 'VSB'
                  ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
              }`}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              <span>VSB H(fc+f)+H(fc−f)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title={`${inspectedScheme.shortLabel}: Clean TX vs Noisy Channel RX`}
            timeAxisSec={inspectorTimeSec}
            traces={[
              { label: 'Noisy RX s̃(t)', role: 'noise', samples: inspectedScheme.noisyRxWaveform },
              { label: 'Clean TX s(t)', role: inspectedScheme.role, samples: inspectedScheme.txWaveform },
            ]}
            envelopeUpper={inspectedScheme.txEnvelopeUpper}
            envelopeLower={inspectedScheme.txEnvelopeLower}
            height={230}
            testId="inspector-clean-vs-noisy"
          />

          <SpectrumPlot
            title={`${inspectedScheme.shortLabel}: RF Spectrum around fc (dB rel. peak)`}
            freqHz={inspectorFreqHz}
            traces={[
              { label: 'Noisy RX', role: 'noise', magValues: inspectedScheme.rxSpectrumDb, dashed: true },
              { label: 'Clean TX', role: inspectedScheme.role, magValues: inspectedScheme.txSpectrumDb },
            ]}
            yUnit="dBFS"
            yLabelOverride="Magnitude (dB)"
            yUnitLabel="dB"
            minFreqHz={-activeFreqSpanKhz * 1000}
            maxFreqHz={activeFreqSpanKhz * 1000}
            bandwidthBracketHz={[
              getChannelMaskBoundsKhz(inspectedScheme, result)[0] * 1000,
              getChannelMaskBoundsKhz(inspectedScheme, result)[1] * 1000,
            ]}
            height={230}
            testId="inspector-spectrum"
          />
        </div>

        <OriginalVsRecoveredPlot
          title={`${inspectedScheme.shortLabel} Demodulation (SNR_out = ${inspectedScheme.measuredOutputSnrDb.toFixed(1)} dB · Fidelity ${inspectedScheme.fidelityPct.toFixed(0)}%)`}
          timeAxisSec={inspectorTimeSec}
          originalSamples={result.messageSamples}
          recoveredSamples={inspectedScheme.recoveredWaveform}
          height={210}
          testId="inspector-original-vs-recovered"
        />

        {(showVsbFilterCurve || inspectedScheme.id === 'VSB') && (
          <div className="pt-1">
            <TheoryCurvePlot
              title={`VSB Complementary Vestigial Filter · Max |H(fc+f)+H(fc−f)−1| = ${result.vsbFilter.maxComplementDeviation.toFixed(3)}`}
              xLabel="Baseband Offset f − fc (kHz)"
              yLabel="Normalized Gain"
              xUnit="kHz"
              yUnit="gain"
              xRange={[0, result.messageBwKhz]}
              yRange={[0, 1.3]}
              series={[
                {
                  label: 'H(fc + f) + H(fc − f) ≈ 1',
                  role: 'recovered',
                  x: result.vsbFilter.offsetKhz,
                  y: result.vsbFilter.hComplementSum,
                },
                {
                  label: 'H(fc + f) Upper',
                  role: 'theory',
                  x: result.vsbFilter.offsetKhz,
                  y: result.vsbFilter.hUpper,
                  dashed: true,
                },
                {
                  label: 'H(fc − f) Vestige',
                  role: 'modulated',
                  x: result.vsbFilter.offsetKhz,
                  y: result.vsbFilter.hLower,
                  dashed: true,
                },
              ]}
              height={220}
              testId="vsb-complement-filter-plot"
            />
          </div>
        )}
      </div>
    </section>
  );
}
