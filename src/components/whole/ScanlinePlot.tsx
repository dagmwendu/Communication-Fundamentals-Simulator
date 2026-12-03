import { useMemo } from 'react';
import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from '../plots/PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
  type PlotLegendItem,
} from '../plots/plotCanvasUtils';

export interface ScanlineTrace {
  label: string;
  role: SignalRole;
  samples: Float32Array;
  dashed?: boolean;
}

export interface ScanlinePlotProps {
  title: string;
  xAxisUs: Float32Array;
  traces: ScanlineTrace[];
  yRangeV?: [number, number];
  highlightSyncRegions?: boolean;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

/**
 * 1D horizontal video scanline plot in microseconds (0..63.5 us)
 * with shaded Horizontal Sync Pulse (-0.4 V) and Blanking Porch zones.
 */
export function ScanlinePlot({
  title,
  xAxisUs,
  traces,
  yRangeV = [-0.55, 1.25],
  highlightSyncRegions = true,
  showLegend = true,
  height = 225,
  testId,
}: ScanlinePlotProps) {
  const maxUs = useMemo(
    () => (xAxisUs.length > 0 ? Math.max(10, xAxisUs[xAxisUs.length - 1]) : 63.5),
    [xAxisUs],
  );

  return (
    <PlotFrame
      title={title}
      xLabel="Scanline time (μs)"
      yLabel="Voltage (V)"
      xUnit="μs"
      yUnit="V"
      height={height}
      showLegend={showLegend}
      testId={testId}
      defaultViewport={{
        xMin: 0,
        xMax: maxUs,
        yMin: yRangeV[0],
        yMax: yRangeV[1],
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
          'Scanline time (μs)',
          'Voltage (V)',
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        if (highlightSyncRegions) {
          // Horizontal sync tip zone (0 .. ~6 us) and porches
          const syncX0 = toPx(0);
          const syncX1 = toPx((11 / 127) * maxUs);
          const backX1 = toPx((19 / 127) * maxUs);
          const frontX0 = toPx((116 / 127) * maxUs);
          const frontX1 = toPx(maxUs);

          ctx2d.fillStyle = theme === 'dark' ? 'rgba(245, 158, 11, 0.14)' : 'rgba(217, 119, 6, 0.10)';
          ctx2d.fillRect(syncX0, margin.top, Math.max(2, syncX1 - syncX0), plotH);
          ctx2d.fillStyle = theme === 'dark' ? 'rgba(148, 163, 184, 0.10)' : 'rgba(100, 116, 139, 0.08)';
          ctx2d.fillRect(syncX1, margin.top, Math.max(1, backX1 - syncX1), plotH);
          ctx2d.fillRect(frontX0, margin.top, Math.max(1, frontX1 - frontX0), plotH);

          // Tiny Sync label inside shaded bar
          ctx2d.fillStyle = palette.mutedText;
          ctx2d.font = '600 9px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'left';
          ctx2d.textBaseline = 'top';
          ctx2d.fillText('SYNC', syncX0 + 3, margin.top + 4);
        }

        const legendItems: PlotLegendItem[] = [];
        for (const tr of traces) {
          const color = getRoleColor(palette, tr.role);
          legendItems.push({ label: tr.label, color, dashed: tr.dashed });
          ctx2d.save();
          ctx2d.strokeStyle = color;
          ctx2d.lineWidth = tr.dashed ? 1.5 : 1.9;
          if (tr.dashed) ctx2d.setLineDash([5, 4]);
          ctx2d.beginPath();
          const len = Math.min(tr.samples.length, xAxisUs.length);
          for (let i = 0; i < len; i++) {
            const px = toPx(xAxisUs[i]);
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
          'μs',
          'V',
          palette,
        );
      }}
    />
  );
}
