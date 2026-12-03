import { useMemo } from 'react';
import { getPlotPalette } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
} from './plotCanvasUtils';

export interface HistogramPdfPlotProps {
  title: string;
  samples: Float32Array;
  binCount?: number;
  theoryPdf?: (x: number) => number;
  xRange?: [number, number];
  xUnit?: string;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function HistogramPdfPlot({
  title,
  samples,
  binCount = 28,
  theoryPdf,
  xRange = [-1, 1],
  xUnit = 'V',
  showLegend = true,
  height = 270,
  testId,
}: HistogramPdfPlotProps) {
  const { edges, density, maxDensity } = useMemo(() => {
    const [xMin, xMax] = xRange;
    const span = Math.max(1e-6, xMax - xMin);
    const binW = span / binCount;
    const counts = new Float64Array(binCount);
    const len = samples.length;

    for (let i = 0; i < len; i++) {
      const idx = Math.floor(((samples[i] - xMin) / span) * binCount);
      if (idx >= 0 && idx < binCount) {
        counts[idx] += 1;
      }
    }

    const dens = new Float64Array(binCount);
    let maxD = 0.5;
    for (let b = 0; b < binCount; b++) {
      dens[b] = len > 0 ? counts[b] / (len * binW) : 0;
      if (dens[b] > maxD) maxD = dens[b];
    }

    const edgeArr: number[] = [];
    for (let b = 0; b <= binCount; b++) {
      edgeArr.push(xMin + b * binW);
    }

    if (theoryPdf) {
      for (let i = 0; i <= 60; i++) {
        const x = xMin + (span * i) / 60;
        const p = theoryPdf(x);
        if (Number.isFinite(p) && p > maxD) maxD = p;
      }
    }

    return { edges: edgeArr, density: dens, maxDensity: maxD * 1.15 };
  }, [samples, binCount, xRange, theoryPdf]);

  return (
    <PlotFrame
      title={title}
      xLabel={`Amplitude (${xUnit})`}
      yLabel={`Probability density (1/${xUnit})`}
      xUnit={xUnit}
      yUnit={`1/${xUnit}`}
      height={height}
      showLegend={showLegend}
      testId={testId}
      defaultViewport={{
        xMin: xRange[0],
        xMax: xRange[1],
        yMin: 0,
        yMax: maxDensity,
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
          `Amplitude (${xUnit})`,
          `Probability density (1/${xUnit})`,
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        const basePy = toPy(0);
        ctx2d.fillStyle = `${palette.noise}99`;
        ctx2d.strokeStyle = palette.noise;
        ctx2d.lineWidth = 1;

        for (let b = 0; b < density.length; b++) {
          const x1 = toPx(edges[b]);
          const x2 = toPx(edges[b + 1]);
          const py = toPy(density[b]);
          ctx2d.fillRect(x1 + 1, py, Math.max(1, x2 - x1 - 2), basePy - py);
        }

        if (theoryPdf) {
          ctx2d.strokeStyle = palette.theory;
          ctx2d.lineWidth = 2;
          ctx2d.setLineDash([6, 4]);
          ctx2d.beginPath();
          const steps = 120;
          for (let i = 0; i <= steps; i++) {
            const x = viewport.xMin + ((viewport.xMax - viewport.xMin) * i) / steps;
            const y = theoryPdf(x);
            const px = toPx(x);
            const py = toPy(y);
            if (i === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.stroke();
          ctx2d.setLineDash([]);
        }

        ctx2d.restore();

        if (leg) {
          const items = [{ label: 'Sample histogram', color: palette.noise }];
          if (theoryPdf) {
            items.push({ label: 'Theoretical PDF', color: palette.theory, dashed: true } as typeof items[number]);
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
          xUnit,
          `1/${xUnit}`,
          palette,
        );
      }}
    />
  );
}
