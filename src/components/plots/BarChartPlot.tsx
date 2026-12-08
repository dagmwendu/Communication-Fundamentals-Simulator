import { useMemo } from 'react';
import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
} from './plotCanvasUtils';

export interface BarDatum {
  label: string;
  value: number;
  theoryValue?: number;
  role?: SignalRole;
}

export interface BarChartPlotProps {
  title: string;
  xLabel: string;
  yLabel: string;
  yUnit: string;
  bars: BarDatum[];
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function BarChartPlot({
  title,
  xLabel,
  yLabel,
  yUnit,
  bars,
  showLegend = true,
  height = 270,
  testId,
}: BarChartPlotProps) {
  const { minVal, maxVal } = useMemo(() => {
    let minV = 0;
    let maxV = 1;
    for (const b of bars) {
      if (b.value < minV) minV = b.value;
      if (b.value > maxV) maxV = b.value;
      if (b.theoryValue !== undefined) {
        if (b.theoryValue < minV) minV = b.theoryValue;
        if (b.theoryValue > maxV) maxV = b.theoryValue;
      }
    }
    const niceMax = Math.ceil(maxV * 1.2 * 10) / 10;
    const niceMin = minV < 0 ? Math.floor(minV * 1.2 * 10) / 10 : 0;
    return { minVal: niceMin, maxVal: niceMax };
  }, [bars]);

  return (
    <PlotFrame
      title={title}
      xLabel={xLabel}
      yLabel={yLabel}
      xUnit="idx"
      yUnit={yUnit}
      height={height}
      showLegend={showLegend}
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: -0.5,
        xMax: Math.max(1, bars.length - 0.5),
        yMin: minVal,
        yMax: maxVal,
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
          xLabel,
          yLabel,
          title,
          { hideXTicks: true },
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        const barPixelW = Math.max(8, Math.min(44, (plotW / Math.max(1, bars.length)) * 0.56));
        const basePy = toPy(0);

        bars.forEach((b, idx) => {
          const cx = toPx(idx);
          const topPy = toPy(b.value);
          const color = getRoleColor(palette, b.role ?? 'modulated');

          ctx2d.fillStyle = color;
          ctx2d.fillRect(cx - barPixelW / 2, topPy, barPixelW, basePy - topPy);

          if (b.theoryValue !== undefined) {
            const ty = toPy(b.theoryValue);
            ctx2d.strokeStyle = palette.theory;
            ctx2d.lineWidth = 2;
            ctx2d.setLineDash([4, 2]);
            ctx2d.beginPath();
            ctx2d.moveTo(cx - barPixelW * 0.65, ty);
            ctx2d.lineTo(cx + barPixelW * 0.65, ty);
            ctx2d.stroke();
            ctx2d.setLineDash([]);
          }
        });

        ctx2d.restore();

        // Draw category labels cleanly below the X-axis
        const labelStep = bars.length > 10 ? Math.ceil(bars.length / 8) : 1;
        ctx2d.fillStyle = palette.mutedText;
        ctx2d.font = '400 10px "IBM Plex Mono", monospace';
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'top';
        bars.forEach((b, idx) => {
          if (idx % labelStep !== 0 && idx !== bars.length - 1) return;
          const cx = toPx(idx);
          if (cx >= margin.left && cx <= margin.left + plotW) {
            ctx2d.fillText(b.label, cx, margin.top + plotH + 6);
          }
        });

        if (leg) {
          const items = [{ label: `Measured (${yUnit})`, color: palette.modulated }];
          if (bars.some((b) => b.theoryValue !== undefined)) {
            items.push({ label: 'Theory', color: palette.theory, dashed: true } as typeof items[number]);
          }
          drawLegend(ctx2d, items, margin.left + plotW - 8, margin.top + 8, palette);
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
          'bin',
          yUnit,
          palette,
        );
      }}
    />
  );
}
