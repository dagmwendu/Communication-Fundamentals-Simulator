import { getPlotPalette } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
} from './plotCanvasUtils';

export interface PolarPlotProps {
  title: string;
  anglesRad: number[];
  radii: number[];
  maxRadius?: number;
  unitLabel?: string;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function PolarPlot({
  title,
  anglesRad,
  radii,
  maxRadius = 1,
  unitLabel = 'V',
  showLegend = true,
  height = 270,
  testId,
}: PolarPlotProps) {
  return (
    <PlotFrame
      title={title}
      xLabel={`Horizontal (${unitLabel})`}
      yLabel={`Vertical (${unitLabel})`}
      xUnit={unitLabel}
      yUnit={unitLabel}
      height={height}
      showLegend={showLegend}
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: -maxRadius * 1.15,
        xMax: maxRadius * 1.15,
        yMin: -maxRadius * 1.15,
        yMax: maxRadius * 1.15,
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
          `Horizontal (${unitLabel})`,
          `Vertical (${unitLabel})`,
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        const cx = toPx(0);
        const cy = toPy(0);
        const rx = Math.abs(toPx(maxRadius) - cx);
        const ry = Math.abs(toPy(maxRadius) - cy);

        // Concentric polar rings & degree spokes
        ctx2d.strokeStyle = palette.grid;
        ctx2d.lineWidth = 1;
        for (const frac of [0.33, 0.66, 1.0]) {
          ctx2d.beginPath();
          ctx2d.ellipse(cx, cy, rx * frac, ry * frac, 0, 0, Math.PI * 2);
          ctx2d.stroke();
        }
        for (let deg = 0; deg < 360; deg += 45) {
          const rad = (deg * Math.PI) / 180;
          ctx2d.beginPath();
          ctx2d.moveTo(cx, cy);
          ctx2d.lineTo(toPx(maxRadius * Math.cos(rad)), toPy(maxRadius * Math.sin(rad)));
          ctx2d.stroke();
        }

        // Polar pattern trace
        ctx2d.strokeStyle = palette.message;
        ctx2d.fillStyle = `${palette.message}26`;
        ctx2d.lineWidth = 2;
        ctx2d.beginPath();
        const len = Math.min(anglesRad.length, radii.length);
        for (let i = 0; i < len; i++) {
          const x = radii[i] * Math.cos(anglesRad[i]);
          const y = radii[i] * Math.sin(anglesRad[i]);
          const px = toPx(x);
          const py = toPy(y);
          if (i === 0) ctx2d.moveTo(px, py);
          else ctx2d.lineTo(px, py);
        }
        if (len > 2) ctx2d.closePath();
        ctx2d.fill();
        ctx2d.stroke();

        ctx2d.restore();

        if (leg) {
          drawLegend(
            ctx2d,
            [{ label: `Polar magnitude (${unitLabel})`, color: palette.message }],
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
          unitLabel,
          unitLabel,
          palette,
        );
      }}
    />
  );
}
