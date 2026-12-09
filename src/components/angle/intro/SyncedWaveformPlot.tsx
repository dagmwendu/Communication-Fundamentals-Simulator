import { useMemo } from 'react';
import { getPlotPalette, type SignalRole } from '../../../constants/palette';
import { PlotFrame } from '../../plots/PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
  type PlotLegendItem,
} from '../../plots/plotCanvasUtils';

export interface SyncTrace {
  label: string;
  role: SignalRole;
  samples: Float32Array;
  dashed?: boolean;
}

export interface SyncedWaveformPlotProps {
  title: string;
  timeAxisSec: Float32Array;
  traces: SyncTrace[];
  xRangeMs?: [number, number];
  yRange?: [number, number];
  yLabel: string;
  yUnit: string;
  envelopeUpper?: Float32Array;
  envelopeLower?: Float32Array;
  referenceHorizontalVal?: number;
  referenceHorizontalLabel?: string;
  shadeAroundReference?: boolean;
  cursorTimeMs?: number;
  zeroCrossingMarks?: Array<{ timesSec: number[]; colorRole: SignalRole; rowOffsetFrac: number; label: string }>;
  peakDisplacementGuide?: {
    tRefSec: number;
    tModSec: number;
    yPeak: number;
    label: string;
  } | null;
  highlighted?: boolean;
  height?: number;
  testId?: string;
}

export function SyncedWaveformPlot({
  title,
  timeAxisSec,
  traces,
  xRangeMs,
  yRange,
  yLabel,
  yUnit,
  envelopeUpper,
  envelopeLower,
  referenceHorizontalVal,
  referenceHorizontalLabel,
  shadeAroundReference = false,
  cursorTimeMs,
  zeroCrossingMarks,
  peakDisplacementGuide,
  highlighted = false,
  height = 205,
  testId,
}: SyncedWaveformPlotProps) {
  const defaultX = useMemo<[number, number]>(() => {
    if (xRangeMs) return xRangeMs;
    if (timeAxisSec.length === 0) return [0, 20];
    return [timeAxisSec[0] * 1000, Math.max(0.5, timeAxisSec[timeAxisSec.length - 1] * 1000)];
  }, [timeAxisSec, xRangeMs]);

  const autoY = useMemo<[number, number]>(() => {
    if (yRange) return yRange;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const tr of traces) {
      for (let i = 0; i < tr.samples.length; i++) {
        const v = tr.samples[i];
        if (!Number.isFinite(v)) continue;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    if (referenceHorizontalVal !== undefined) {
      if (referenceHorizontalVal < minV) minV = referenceHorizontalVal;
      if (referenceHorizontalVal > maxV) maxV = referenceHorizontalVal;
    }
    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) return [-1, 1];
    const span = Math.max(1e-3, maxV - minV);
    const pad = span * 0.16;
    if (minV < 0 && maxV > 0 && Math.abs(maxV + minV) < span * 0.25) {
      const sym = Math.max(Math.abs(minV), Math.abs(maxV)) * 1.18;
      return [-sym, sym];
    }
    return [minV - pad, maxV + pad];
  }, [traces, yRange, referenceHorizontalVal]);

  return (
    <div
      className={
        highlighted
          ? 'rounded-lg ring-2 ring-[var(--accent-primary)] transition-shadow'
          : 'rounded-lg transition-shadow'
      }
    >
      <PlotFrame
        title={title}
        xLabel="Time (ms)"
        yLabel={yLabel}
        xUnit="ms"
        yUnit={yUnit}
        height={height}
        showLegend
        testId={testId}
        defaultViewport={{
          xMin: defaultX[0],
          xMax: defaultX[1],
          yMin: autoY[0],
          yMax: autoY[1],
        }}
        renderCanvas={({ ctx2d, width, height: h, margin, viewport, markers, hover, theme, showLegend: leg }) => {
          const palette = getPlotPalette(theme);
          const { plotW, plotH, toPx, toPy } = drawCartesianFrame(
            ctx2d,
            width,
            h,
            margin,
            viewport,
            palette,
            'Time (ms)',
            yLabel,
          );

          ctx2d.save();
          ctx2d.beginPath();
          ctx2d.rect(margin.left, margin.top, plotW, plotH);
          ctx2d.clip();

          // Optional shading above/below horizontal reference (for frequency deviation f_i(t) vs fc)
          if (shadeAroundReference && referenceHorizontalVal !== undefined && traces[0] && timeAxisSec.length > 1) {
            const tr = traces[0];
            const refY = toPy(referenceHorizontalVal);
            const len = Math.min(tr.samples.length, timeAxisSec.length);
            const stride = Math.max(1, Math.floor(len / Math.max(240, plotW * 2)));

            // Positive region (samples > ref)
            ctx2d.fillStyle = theme === 'dark' ? 'rgba(56, 189, 248, 0.18)' : 'rgba(2, 132, 199, 0.14)';
            ctx2d.beginPath();
            ctx2d.moveTo(toPx(timeAxisSec[0] * 1000), refY);
            for (let i = 0; i < len; i += stride) {
              const val = Math.max(referenceHorizontalVal, tr.samples[i]);
              ctx2d.lineTo(toPx(timeAxisSec[i] * 1000), toPy(val));
            }
            ctx2d.lineTo(toPx(timeAxisSec[len - 1] * 1000), refY);
            ctx2d.closePath();
            ctx2d.fill();

            // Negative region (samples < ref)
            ctx2d.fillStyle = theme === 'dark' ? 'rgba(251, 146, 60, 0.2)' : 'rgba(234, 88, 12, 0.14)';
            ctx2d.beginPath();
            ctx2d.moveTo(toPx(timeAxisSec[0] * 1000), refY);
            for (let i = 0; i < len; i += stride) {
              const val = Math.min(referenceHorizontalVal, tr.samples[i]);
              ctx2d.lineTo(toPx(timeAxisSec[i] * 1000), toPy(val));
            }
            ctx2d.lineTo(toPx(timeAxisSec[len - 1] * 1000), refY);
            ctx2d.closePath();
            ctx2d.fill();
          }

          // Optional horizontal reference line (e.g. fc or 0 deviation)
          if (referenceHorizontalVal !== undefined) {
            const pyRef = toPy(referenceHorizontalVal);
            ctx2d.save();
            ctx2d.strokeStyle = palette.mutedText;
            ctx2d.lineWidth = 1.25;
            ctx2d.setLineDash([5, 4]);
            ctx2d.beginPath();
            ctx2d.moveTo(margin.left, pyRef);
            ctx2d.lineTo(margin.left + plotW, pyRef);
            ctx2d.stroke();
            ctx2d.setLineDash([]);
            if (referenceHorizontalLabel) {
              ctx2d.fillStyle = palette.mutedText;
              ctx2d.font = '500 10px "IBM Plex Mono", monospace';
              ctx2d.textAlign = 'left';
              ctx2d.textBaseline = 'bottom';
              ctx2d.fillText(referenceHorizontalLabel, margin.left + 6, Math.max(margin.top + 12, pyRef - 3));
            }
            ctx2d.restore();
          }

          // Optional ±envelope
          if (envelopeUpper && envelopeLower && timeAxisSec.length > 0) {
            ctx2d.save();
            ctx2d.strokeStyle = palette.carrier;
            ctx2d.lineWidth = 1.4;
            ctx2d.setLineDash([5, 4]);
            for (const env of [envelopeUpper, envelopeLower]) {
              ctx2d.beginPath();
              const len = Math.min(env.length, timeAxisSec.length);
              const stride = Math.max(1, Math.floor(len / Math.max(200, plotW * 2)));
              for (let i = 0; i < len; i += stride) {
                const px = toPx(timeAxisSec[i] * 1000);
                const py = toPy(env[i]);
                if (i === 0) ctx2d.moveTo(px, py);
                else ctx2d.lineTo(px, py);
              }
              ctx2d.stroke();
            }
            ctx2d.restore();
          }

          // Traces
          const legendItems: PlotLegendItem[] = [];
          for (const tr of traces) {
            const color = getRoleColor(palette, tr.role);
            legendItems.push({ label: tr.label, color, dashed: tr.dashed });
            ctx2d.save();
            ctx2d.strokeStyle = color;
            ctx2d.lineWidth = tr.dashed ? 1.4 : 1.9;
            if (tr.dashed) ctx2d.setLineDash([5, 4]);
            ctx2d.beginPath();
            const len = Math.min(tr.samples.length, timeAxisSec.length);
            const stride = Math.max(1, Math.floor(len / Math.max(300, plotW * 2.5)));
            let started = false;
            for (let i = 0; i < len; i += stride) {
              const tMs = timeAxisSec[i] * 1000;
              if (tMs < viewport.xMin - 1 || tMs > viewport.xMax + 1) continue;
              const px = toPx(tMs);
              const py = toPy(tr.samples[i]);
              if (!started) {
                ctx2d.moveTo(px, py);
                started = true;
              } else {
                ctx2d.lineTo(px, py);
              }
            }
            ctx2d.stroke();
            ctx2d.restore();
          }

          // Zero-crossing dots & stems if provided
          if (zeroCrossingMarks && zeroCrossingMarks.length > 0) {
            for (const zc of zeroCrossingMarks) {
              const color = getRoleColor(palette, zc.colorRole);
              const py = toPy(zc.rowOffsetFrac);
              ctx2d.save();
              ctx2d.fillStyle = color;
              ctx2d.strokeStyle = color;
              for (const tSec of zc.timesSec) {
                const tMs = tSec * 1000;
                if (tMs < viewport.xMin || tMs > viewport.xMax) continue;
                const px = toPx(tMs);
                ctx2d.beginPath();
                ctx2d.arc(px, py, 3.2, 0, Math.PI * 2);
                ctx2d.fill();
              }
              ctx2d.restore();
            }
          }

          // Optional peak displacement arrow Δt between ref & mod carrier peaks
          if (peakDisplacementGuide) {
            const x1 = toPx(peakDisplacementGuide.tRefSec * 1000);
            const x2 = toPx(peakDisplacementGuide.tModSec * 1000);
            const py = toPy(peakDisplacementGuide.yPeak);
            const yTop = Math.max(margin.top + 18, py - 18);
            ctx2d.save();
            ctx2d.strokeStyle = palette.highlight;
            ctx2d.fillStyle = palette.highlight;
            ctx2d.lineWidth = 1.6;
            ctx2d.beginPath();
            ctx2d.moveTo(x1, py);
            ctx2d.lineTo(x1, yTop + 4);
            ctx2d.moveTo(x2, py);
            ctx2d.lineTo(x2, yTop + 4);
            ctx2d.moveTo(x1, yTop + 6);
            ctx2d.lineTo(x2, yTop + 6);
            ctx2d.stroke();

            ctx2d.beginPath();
            ctx2d.arc(x1, py, 4, 0, Math.PI * 2);
            ctx2d.arc(x2, py, 4, 0, Math.PI * 2);
            ctx2d.fill();

            ctx2d.font = '600 10px "IBM Plex Mono", monospace';
            const labelW = ctx2d.measureText(peakDisplacementGuide.label).width;
            const cxLabel = Math.max(
              margin.left + labelW * 0.5 + 8,
              Math.min(margin.left + plotW - labelW * 0.5 - 8, (x1 + x2) / 2),
            );
            ctx2d.fillStyle = theme === 'dark' ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)';
            ctx2d.fillRect(cxLabel - labelW * 0.5 - 4, yTop - 13, labelW + 8, 14);
            ctx2d.fillStyle = palette.highlight;
            ctx2d.textAlign = 'center';
            ctx2d.textBaseline = 'bottom';
            ctx2d.fillText(peakDisplacementGuide.label, cxLabel, yTop);
            ctx2d.restore();
          }

          // Shared vertical time cursor across synchronized plots
          if (cursorTimeMs !== undefined && cursorTimeMs >= viewport.xMin && cursorTimeMs <= viewport.xMax) {
            const cx = toPx(cursorTimeMs);
            ctx2d.save();
            ctx2d.strokeStyle = palette.highlight;
            ctx2d.lineWidth = 1.6;
            ctx2d.setLineDash([4, 3]);
            ctx2d.beginPath();
            ctx2d.moveTo(cx, margin.top);
            ctx2d.lineTo(cx, margin.top + plotH);
            ctx2d.stroke();
            ctx2d.setLineDash([]);

            // Draw sample dots along cursor
            for (const tr of traces) {
              const color = getRoleColor(palette, tr.role);
              const dt = timeAxisSec.length > 1 ? (timeAxisSec[1] - timeAxisSec[0]) * 1000 : 0.01;
              const idx = Math.max(0, Math.min(tr.samples.length - 1, Math.round(cursorTimeMs / Math.max(1e-6, dt))));
              const cy = toPy(tr.samples[idx]);
              ctx2d.fillStyle = color;
              ctx2d.beginPath();
              ctx2d.arc(cx, cy, 4, 0, Math.PI * 2);
              ctx2d.fill();
            }
            ctx2d.restore();
          }

          ctx2d.restore();

          if (leg) {
            drawLegend(ctx2d, legendItems, margin.left + plotW - 8, margin.top + 8, palette);
          }

          drawMarkersAndCrosshair(
            ctx2d,
            margin,
            plotW,
            plotH,
            toPx,
            toPy,
            markers,
            hover,
            'ms',
            yUnit,
            palette,
          );
        }}
      />
    </div>
  );
}
