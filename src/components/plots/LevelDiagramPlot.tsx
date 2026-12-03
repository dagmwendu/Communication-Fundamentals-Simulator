import { getPlotPalette } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
} from './plotCanvasUtils';

export interface LevelStagePoint {
  stageName: string;
  signalDbm: number;
  noiseFloorDbm: number;
}

export interface LevelDiagramPlotProps {
  title: string;
  stages: LevelStagePoint[];
  yRangeDbm?: [number, number];
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function LevelDiagramPlot({
  title,
  stages,
  yRangeDbm = [-130, 30],
  showLegend = true,
  height = 270,
  testId,
}: LevelDiagramPlotProps) {
  return (
    <PlotFrame
      title={title}
      xLabel="Chain Stage"
      yLabel="Power Level (dBm)"
      xUnit="stage"
      yUnit="dBm"
      height={height}
      showLegend={showLegend}
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: -0.3,
        xMax: Math.max(1, stages.length - 0.7),
        yMin: yRangeDbm[0],
        yMax: yRangeDbm[1],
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
          'Chain Stage',
          'Power Level (dBm)',
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        // Signal path (dBm)
        ctx2d.strokeStyle = palette.modulated;
        ctx2d.lineWidth = 2.2;
        ctx2d.beginPath();
        stages.forEach((s, idx) => {
          const px = toPx(idx);
          const py = toPy(s.signalDbm);
          if (idx === 0) ctx2d.moveTo(px, py);
          else ctx2d.lineTo(px, py);
        });
        ctx2d.stroke();

        // Noise floor path (dBm)
        ctx2d.strokeStyle = palette.noise;
        ctx2d.lineWidth = 1.8;
        ctx2d.setLineDash([5, 3]);
        ctx2d.beginPath();
        stages.forEach((s, idx) => {
          const px = toPx(idx);
          const py = toPy(s.noiseFloorDbm);
          if (idx === 0) ctx2d.moveTo(px, py);
          else ctx2d.lineTo(px, py);
        });
        ctx2d.stroke();
        ctx2d.setLineDash([]);

        // Stage points & labels
        stages.forEach((s, idx) => {
          const px = toPx(idx);
          const sy = toPy(s.signalDbm);
          const ny = toPy(s.noiseFloorDbm);

          ctx2d.fillStyle = palette.modulated;
          ctx2d.beginPath();
          ctx2d.arc(px, sy, 4, 0, Math.PI * 2);
          ctx2d.fill();

          ctx2d.fillStyle = palette.noise;
          ctx2d.beginPath();
          ctx2d.arc(px, ny, 3.5, 0, Math.PI * 2);
          ctx2d.fill();

          ctx2d.fillStyle = palette.text;
          ctx2d.font = '500 10px "DM Sans", system-ui, sans-serif';
          ctx2d.textAlign = 'center';
          ctx2d.textBaseline = 'bottom';
          ctx2d.fillText(s.stageName, px, Math.max(margin.top + 14, sy - 7));
        });

        ctx2d.restore();

        if (leg) {
          drawLegend(
            ctx2d,
            [
              { label: 'Signal level (dBm)', color: palette.modulated },
              { label: 'Noise floor (dBm)', color: palette.noise, dashed: true },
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
          'stage',
          'dBm',
          palette,
        );
      }}
    />
  );
}
