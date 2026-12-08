import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
  type PlotLegendItem,
} from './plotCanvasUtils';

export interface CurveSeries {
  label: string;
  role: SignalRole;
  x: number[];
  y: number[];
  dashed?: boolean;
}

export interface TheoryCurvePlotProps {
  title: string;
  xLabel: string;
  yLabel: string;
  xUnit: string;
  yUnit: string;
  series: CurveSeries[];
  xRange: [number, number];
  yRange: [number, number];
  kneeAnnotation?: { x: number; y: number; label: string };
  shadedTail?: { xStart: number; xEnd: number; label?: string };
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function TheoryCurvePlot({
  title,
  xLabel,
  yLabel,
  xUnit,
  yUnit,
  series,
  xRange,
  yRange,
  kneeAnnotation,
  shadedTail,
  showLegend = true,
  height = 270,
  testId,
}: TheoryCurvePlotProps) {
  return (
    <PlotFrame
      title={title}
      xLabel={xLabel}
      yLabel={yLabel}
      xUnit={xUnit}
      yUnit={yUnit}
      height={height}
      showLegend={showLegend}
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: xRange[0],
        xMax: xRange[1],
        yMin: yRange[0],
        yMax: yRange[1],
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
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        if (shadedTail && series.length > 0) {
          const base = series[0];
          const len = Math.min(base.x.length, base.y.length);
          const pts: Array<{ px: number; py: number }> = [];
          for (let i = 0; i < len; i++) {
            if (base.x[i] >= shadedTail.xStart && base.x[i] <= shadedTail.xEnd) {
              pts.push({ px: toPx(base.x[i]), py: toPy(base.y[i]) });
            }
          }
          if (pts.length > 1) {
            const basePy = toPy(0);
            ctx2d.fillStyle = `${palette.noise}55`;
            ctx2d.beginPath();
            ctx2d.moveTo(pts[0].px, basePy);
            for (const p of pts) ctx2d.lineTo(p.px, p.py);
            ctx2d.lineTo(pts[pts.length - 1].px, basePy);
            ctx2d.closePath();
            ctx2d.fill();

            if (shadedTail.label) {
              ctx2d.fillStyle = palette.text;
              ctx2d.font = '500 10px "IBM Plex Mono", monospace';
              ctx2d.textAlign = 'left';
              ctx2d.textBaseline = 'bottom';
              ctx2d.fillText(shadedTail.label, pts[0].px + 4, Math.min(basePy - 8, pts[0].py - 4));
            }
          }
        }

        const legendItems: PlotLegendItem[] = [];
        for (const s of series) {
          const color = getRoleColor(palette, s.role);
          legendItems.push({ label: s.label, color, dashed: s.dashed });

          ctx2d.save();
          ctx2d.strokeStyle = color;
          ctx2d.lineWidth = s.dashed ? 1.8 : 2.2;
          if (s.dashed) ctx2d.setLineDash([6, 4]);
          ctx2d.beginPath();
          const len = Math.min(s.x.length, s.y.length);
          let penDown = false;
          for (let i = 0; i < len; i++) {
            const xv = s.x[i];
            const yv = s.y[i];
            if (!Number.isFinite(xv) || !Number.isFinite(yv)) {
              penDown = false;
              continue;
            }
            const px = toPx(xv);
            const py = toPy(yv);
            if (!penDown) {
              ctx2d.moveTo(px, py);
              penDown = true;
            } else {
              ctx2d.lineTo(px, py);
            }
          }
          ctx2d.stroke();
          ctx2d.restore();
        }

        if (kneeAnnotation) {
          const kx = toPx(kneeAnnotation.x);
          const ky = toPy(kneeAnnotation.y);
          ctx2d.fillStyle = palette.highlight;
          ctx2d.beginPath();
          ctx2d.arc(kx, ky, 4.5, 0, Math.PI * 2);
          ctx2d.fill();

          const placeLeft = kx > margin.left + plotW * 0.45;
          const labelY = Math.max(margin.top + 18, Math.min(margin.top + plotH - 6, ky - 6));
          ctx2d.fillStyle = palette.text;
          ctx2d.font = '500 10px "IBM Plex Mono", monospace';
          ctx2d.textAlign = placeLeft ? 'right' : 'left';
          ctx2d.textBaseline = 'bottom';
          ctx2d.fillText(kneeAnnotation.label, kx + (placeLeft ? -8 : 8), labelY);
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
          xUnit,
          yUnit,
          palette,
        );
      }}
    />
  );
}
