import { useMemo } from 'react';
import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
  type PlotLegendItem,
} from './plotCanvasUtils';

export interface TimeSeriesTrace {
  label: string;
  role: SignalRole;
  samples: Float32Array;
  dashed?: boolean;
}

export interface TimePlotProps {
  title: string;
  timeAxisSec: Float32Array;
  traces: TimeSeriesTrace[];
  envelopeUpper?: Float32Array;
  envelopeLower?: Float32Array;
  yRangeV?: [number, number];
  yLabelOverride?: string;
  yUnitLabel?: string;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function TimePlot({
  title,
  timeAxisSec,
  traces,
  envelopeUpper,
  envelopeLower,
  yRangeV,
  yLabelOverride,
  yUnitLabel = 'V',
  showLegend = true,
  height = 270,
  testId,
}: TimePlotProps) {
  const { minMs, maxMs } = useMemo(() => {
    if (timeAxisSec.length === 0) return { minMs: 0, maxMs: 20 };
    const firstMs = timeAxisSec[0] * 1000;
    const lastMs = timeAxisSec[timeAxisSec.length - 1] * 1000;
    return {
      minMs: firstMs,
      maxMs: Math.max(firstMs + 0.5, lastMs),
    };
  }, [timeAxisSec]);

  const autoY = useMemo<[number, number]>(() => {
    if (yRangeV) return yRangeV;
    let peak = 1;
    for (const tr of traces) {
      for (let i = 0; i < tr.samples.length; i++) {
        const a = Math.abs(tr.samples[i]);
        if (a > peak) peak = a;
      }
    }
    const pad = Math.ceil(peak * 1.2 * 10) / 10;
    return [-pad, pad];
  }, [traces, yRangeV]);

  const yTitle = yLabelOverride ?? `Amplitude (${yUnitLabel})`;

  return (
    <PlotFrame
      title={title}
      xLabel="Time (ms)"
      yLabel={yTitle}
      xUnit="ms"
      yUnit={yUnitLabel}
      height={height}
      showLegend={showLegend}
      testId={testId}
      defaultViewport={{
        xMin: minMs,
        xMax: maxMs,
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
          yTitle,
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        // Optional envelope overlay
        if (envelopeUpper && envelopeLower && timeAxisSec.length > 0) {
          ctx2d.strokeStyle = palette.carrier;
          ctx2d.lineWidth = 1.5;
          ctx2d.setLineDash([5, 4]);
          for (const env of [envelopeUpper, envelopeLower]) {
            ctx2d.beginPath();
            for (let i = 0; i < env.length; i++) {
              const px = toPx(timeAxisSec[i] * 1000);
              const py = toPy(env[i]);
              if (i === 0) ctx2d.moveTo(px, py);
              else ctx2d.lineTo(px, py);
            }
            ctx2d.stroke();
          }
          ctx2d.setLineDash([]);
        }

        const legendItems: PlotLegendItem[] = [];
        for (const tr of traces) {
          const color = getRoleColor(palette, tr.role);
          legendItems.push({ label: tr.label, color, dashed: tr.dashed });
          ctx2d.save();
          ctx2d.strokeStyle = color;
          ctx2d.lineWidth = tr.dashed ? 1.5 : 1.8;
          if (tr.dashed) ctx2d.setLineDash([6, 4]);
          ctx2d.beginPath();
          const len = Math.min(tr.samples.length, timeAxisSec.length);
          const stride = Math.max(1, Math.floor(len / Math.max(200, plotW * 2)));
          for (let i = 0; i < len; i += stride) {
            const px = toPx(timeAxisSec[i] * 1000);
            const py = toPy(tr.samples[i]);
            if (i === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.stroke();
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
          yUnitLabel,
          palette,
        );
      }}
    />
  );
}
