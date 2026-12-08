import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from '../plots/PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
} from '../plots/plotCanvasUtils';

export interface SdrIqTrajectoryPlotProps {
  title: string;
  inPhase: Float32Array;
  quadrature: Float32Array;
  role?: SignalRole;
  maxRangeFS?: number;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

/**
 * Normalized Complex-Plane I/Q Trajectory (NOT a digital modulation constellation).
 * Units are dimensionless ADC Full-Scale [-1, +1] rather than Volts.
 */
export function SdrIqTrajectoryPlot({
  title,
  inPhase,
  quadrature,
  role = 'modulated',
  maxRangeFS = 1.25,
  showLegend = true,
  height = 235,
  testId,
}: SdrIqTrajectoryPlotProps) {
  return (
    <PlotFrame
      title={title}
      xLabel="In-phase I (norm FS)"
      yLabel="Quadrature Q (norm FS)"
      xUnit="FS"
      yUnit="FS"
      height={height}
      showLegend={showLegend}
      testId={testId}
      defaultViewport={{
        xMin: -maxRangeFS,
        xMax: maxRangeFS,
        yMin: -maxRangeFS,
        yMax: maxRangeFS,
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
          'In-phase I (norm FS)',
          'Quadrature Q (norm FS)',
          title,
        );

        const color = getRoleColor(palette, role);
        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        // Draw ADC ±1.0 Full-Scale clipping box
        const boxLeft = toPx(-1);
        const boxRight = toPx(1);
        const boxTop = toPy(1);
        const boxBottom = toPy(-1);
        ctx2d.strokeStyle = palette.noise;
        ctx2d.lineWidth = 1;
        ctx2d.setLineDash([4, 4]);
        ctx2d.strokeRect(boxLeft, boxTop, boxRight - boxLeft, boxBottom - boxTop);
        ctx2d.setLineDash([]);

        const len = Math.min(inPhase.length, quadrature.length);
        ctx2d.strokeStyle = color;
        ctx2d.lineWidth = 1.6;
        ctx2d.beginPath();
        for (let i = 0; i < len; i++) {
          const px = toPx(inPhase[i]);
          const py = toPy(quadrature[i]);
          if (i === 0) ctx2d.moveTo(px, py);
          else ctx2d.lineTo(px, py);
        }
        ctx2d.stroke();

        if (len > 0) {
          const lx = toPx(inPhase[len - 1]);
          const ly = toPy(quadrature[len - 1]);
          ctx2d.fillStyle = palette.highlight;
          ctx2d.beginPath();
          ctx2d.arc(lx, ly, 4, 0, Math.PI * 2);
          ctx2d.fill();
        }

        ctx2d.restore();

        if (leg) {
          drawLegend(
            ctx2d,
            [
              { label: 'Complex-plane I/Q trajectory (not constellation)', color },
              { label: '±1.0 Full-Scale ADC bound', color: palette.noise, dashed: true },
            ],
            margin.left + plotW - 8,
            margin.top + 8,
            palette,
          );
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
          'FS',
          'FS',
          palette,
        );
      }}
    />
  );
}
