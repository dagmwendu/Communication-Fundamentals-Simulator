import { getPlotPalette } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  formatEngineeringNumber,
} from './plotCanvasUtils';

export interface BodePlotProps {
  title: string;
  freqHz: number[];
  magnitudeDb: number[];
  phaseDeg?: number[];
  cutoffHz?: number;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function BodePlot({
  title,
  freqHz,
  magnitudeDb,
  phaseDeg,
  cutoffHz,
  showLegend = true,
  height = 270,
  testId,
}: BodePlotProps) {
  const maxF = freqHz.length > 0 ? freqHz[freqHz.length - 1] : 5000;

  return (
    <PlotFrame
      title={title}
      xLabel="Frequency (Hz)"
      yLabel="Magnitude (dB)"
      xUnit="Hz"
      yUnit="dB"
      height={height}
      showLegend={showLegend}
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: 0,
        xMax: maxF,
        yMin: -60,
        yMax: 10,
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
          'Frequency (Hz)',
          'Magnitude (dB)',
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        // Magnitude curve
        ctx2d.strokeStyle = palette.message;
        ctx2d.lineWidth = 2.2;
        ctx2d.beginPath();
        for (let i = 0; i < freqHz.length; i++) {
          const px = toPx(freqHz[i]);
          const py = toPy(magnitudeDb[i]);
          if (i === 0) ctx2d.moveTo(px, py);
          else ctx2d.lineTo(px, py);
        }
        ctx2d.stroke();

        // Optional phase curve mapped [-180, 180] onto plot height
        if (phaseDeg && phaseDeg.length === freqHz.length) {
          ctx2d.save();
          ctx2d.strokeStyle = palette.carrier;
          ctx2d.lineWidth = 1.5;
          ctx2d.setLineDash([5, 3]);
          ctx2d.beginPath();
          for (let i = 0; i < freqHz.length; i++) {
            const px = toPx(freqHz[i]);
            const norm = (phaseDeg[i] + 180) / 360;
            const py = margin.top + plotH - norm * plotH;
            if (i === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.stroke();
          ctx2d.restore();
        }

        if (cutoffHz !== undefined) {
          const cx = toPx(cutoffHz);
          ctx2d.strokeStyle = palette.highlight;
          ctx2d.lineWidth = 1;
          ctx2d.setLineDash([4, 4]);
          ctx2d.beginPath();
          ctx2d.moveTo(cx, margin.top);
          ctx2d.lineTo(cx, margin.top + plotH);
          ctx2d.stroke();
          ctx2d.setLineDash([]);

          ctx2d.fillStyle = palette.highlight;
          ctx2d.font = '500 10px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'left';
          ctx2d.textBaseline = 'top';
          ctx2d.fillText(`fc = ${formatEngineeringNumber(cutoffHz)} Hz`, cx + 5, margin.top + 8);
        }

        ctx2d.restore();

        if (leg) {
          const items = [{ label: 'Magnitude |H(f)| (dB)', color: palette.message }];
          if (phaseDeg) {
            items.push({ label: 'Phase ∠H(f) (°)', color: palette.carrier, dashed: true } as typeof items[number]);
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
          'Hz',
          'dB',
          palette,
        );
      }}
    />
  );
}
