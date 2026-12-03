import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
  type PlotLegendItem,
} from './plotCanvasUtils';

export interface PhasorVector {
  label: string;
  role: SignalRole;
  amplitudeV: number;
  frequencyHz: number;
  phaseRad: number;
}

export interface PhasorPlotProps {
  title: string;
  vectors: PhasorVector[];
  maxRadiusV?: number;
  animate?: boolean;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function PhasorPlot({
  title,
  vectors,
  maxRadiusV = 2,
  animate = true,
  showLegend = true,
  height = 270,
  testId,
}: PhasorPlotProps) {
  return (
    <PlotFrame
      title={title}
      xLabel="In-phase I (V)"
      yLabel="Quadrature Q (V)"
      xUnit="V"
      yUnit="V"
      height={height}
      showLegend={showLegend}
      animate={animate}
      testId={testId}
      defaultViewport={{
        xMin: -maxRadiusV,
        xMax: maxRadiusV,
        yMin: -maxRadiusV,
        yMax: maxRadiusV,
      }}
      renderCanvas={({ ctx2d, width, height: h, margin, viewport, markers, hover, theme, showLegend: leg, timeMs }) => {
        const palette = getPlotPalette(theme);
        const { plotW, plotH, toPx, toPy } = drawCartesianFrame(
          ctx2d,
          width,
          h,
          margin,
          viewport,
          palette,
          'In-phase I (V)',
          'Quadrature Q (V)',
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        // Reference unit circles
        const cx = toPx(0);
        const cy = toPy(0);
        const rx = Math.abs(toPx(maxRadiusV * 0.75) - cx);
        const ry = Math.abs(toPy(maxRadiusV * 0.75) - cy);
        ctx2d.strokeStyle = palette.grid;
        ctx2d.setLineDash([4, 4]);
        ctx2d.beginPath();
        ctx2d.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx2d.stroke();
        ctx2d.setLineDash([]);

        const tSec = timeMs / 1000;
        const legendItems: PlotLegendItem[] = [];
        let tipX = 0;
        let tipY = 0;

        for (const v of vectors) {
          const color = getRoleColor(palette, v.role);
          legendItems.push({ label: v.label, color });
          // Slow visual rotation scaled cleanly so undergraduate students can read rotation direction
          const sign = v.frequencyHz === 0 ? 0 : Math.sign(v.frequencyHz);
          const magFreq = Math.abs(v.frequencyHz);
          const visualFreq =
            sign === 0 ? 0 : sign * Math.min(2.5, Math.max(0.15, magFreq / 200));
          const angle = 2 * Math.PI * visualFreq * tSec + v.phaseRad;
          const vx = v.amplitudeV * Math.cos(angle);
          const vy = v.amplitudeV * Math.sin(angle);
          tipX += vx;
          tipY += vy;

          const px = toPx(vx);
          const py = toPy(vy);

          ctx2d.strokeStyle = color;
          ctx2d.lineWidth = 2.2;
          ctx2d.beginPath();
          ctx2d.moveTo(cx, cy);
          ctx2d.lineTo(px, py);
          ctx2d.stroke();

          // Arrowhead
          const ang = Math.atan2(py - cy, px - cx);
          ctx2d.fillStyle = color;
          ctx2d.beginPath();
          ctx2d.moveTo(px, py);
          ctx2d.lineTo(px - 8 * Math.cos(ang - 0.35), py - 8 * Math.sin(ang - 0.35));
          ctx2d.lineTo(px - 8 * Math.cos(ang + 0.35), py - 8 * Math.sin(ang + 0.35));
          ctx2d.closePath();
          ctx2d.fill();
        }

        if (vectors.length > 1) {
          const rpx = toPx(tipX);
          const rpy = toPy(tipY);
          ctx2d.strokeStyle = palette.highlight;
          ctx2d.lineWidth = 1.6;
          ctx2d.setLineDash([4, 3]);
          ctx2d.beginPath();
          ctx2d.moveTo(cx, cy);
          ctx2d.lineTo(rpx, rpy);
          ctx2d.stroke();
          ctx2d.setLineDash([]);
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
          'V',
          'V',
          palette,
        );
      }}
    />
  );
}
