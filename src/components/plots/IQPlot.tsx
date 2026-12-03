import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
} from './plotCanvasUtils';

export interface IQPlotProps {
  title: string;
  inPhase: Float32Array;
  quadrature: Float32Array;
  role?: SignalRole;
  maxRangeV?: number;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function IQPlot({
  title,
  inPhase,
  quadrature,
  role = 'modulated',
  maxRangeV = 2,
  showLegend = true,
  height = 270,
  testId,
}: IQPlotProps) {
  return (
    <PlotFrame
      title={title}
      xLabel="In-phase I (V)"
      yLabel="Quadrature Q (V)"
      xUnit="V"
      yUnit="V"
      height={height}
      showLegend={showLegend}
      testId={testId}
      defaultViewport={{
        xMin: -maxRangeV,
        xMax: maxRangeV,
        yMin: -maxRangeV,
        yMax: maxRangeV,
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
          'In-phase I (V)',
          'Quadrature Q (V)',
          title,
        );

        const color = getRoleColor(palette, role);
        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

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

        // Highlight latest trajectory tip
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
            [{ label: 'Analytic I/Q trajectory', color }],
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
          'V',
          'V',
          palette,
        );
      }}
    />
  );
}
