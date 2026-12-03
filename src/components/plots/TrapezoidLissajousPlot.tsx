import { getPlotPalette } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
} from './plotCanvasUtils';

export interface TrapezoidLissajousPlotProps {
  title: string;
  xSignal: Float32Array;
  ySignal: Float32Array;
  xLabel?: string;
  yLabel?: string;
  mode?: 'trapezoid' | 'lissajous';
  rangeV?: number;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function TrapezoidLissajousPlot({
  title,
  xSignal,
  ySignal,
  xLabel = 'Message m(t) (V)',
  yLabel = 'Modulated s(t) (V)',
  mode = 'trapezoid',
  rangeV = 2,
  showLegend = true,
  height = 270,
  testId,
}: TrapezoidLissajousPlotProps) {
  return (
    <PlotFrame
      title={title}
      xLabel={xLabel}
      yLabel={yLabel}
      xUnit="V"
      yUnit="V"
      height={height}
      showLegend={showLegend}
      testId={testId}
      defaultViewport={{
        xMin: -rangeV,
        xMax: rangeV,
        yMin: -rangeV,
        yMax: rangeV,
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

        const len = Math.min(xSignal.length, ySignal.length);
        ctx2d.strokeStyle = mode === 'trapezoid' ? palette.modulated : palette.carrier;
        ctx2d.lineWidth = 1.4;
        ctx2d.beginPath();
        for (let i = 0; i < len; i++) {
          const px = toPx(xSignal[i]);
          const py = toPy(ySignal[i]);
          if (i === 0) ctx2d.moveTo(px, py);
          else ctx2d.lineTo(px, py);
        }
        ctx2d.stroke();
        ctx2d.restore();

        if (leg) {
          drawLegend(
            ctx2d,
            [
              {
                label: mode === 'trapezoid' ? 'AM trapezoid X-Y' : 'Lissajous X-Y',
                color: mode === 'trapezoid' ? palette.modulated : palette.carrier,
              },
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
          'V',
          'V',
          palette,
        );
      }}
    />
  );
}
