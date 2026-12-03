import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  getRoleColor,
} from './plotCanvasUtils';

export interface ToneLayer {
  label: string;
  frequencyHz: number;
  amplitudeV: number;
  phaseDeg: number;
  role: SignalRole;
}

export interface Tone3DViewPlotProps {
  title: string;
  dcOffsetV: number;
  tones: ToneLayer[];
  durationMs?: number;
  maxFreqHz?: number;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

/**
 * 3D isometric time-frequency plot showing the composite waveform at front
 * and each sinusoidal component standing at its frequency depth behind it.
 */
export function Tone3DViewPlot({
  title,
  dcOffsetV,
  tones,
  durationMs = 20,
  maxFreqHz = 1000,
  showLegend = true,
  height = 300,
  testId,
}: Tone3DViewPlotProps) {
  let maxAmp = Math.abs(dcOffsetV) + 0.5;
  for (const t of tones) maxAmp += Math.abs(t.amplitudeV);

  return (
    <PlotFrame
      title={title}
      xLabel="Time (ms) + Frequency Depth (Hz)"
      yLabel="Amplitude (V)"
      xUnit="ms"
      yUnit="V"
      height={height}
      showLegend={showLegend}
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: 0,
        xMax: durationMs,
        yMin: -maxAmp * 1.15,
        yMax: maxAmp * 1.25,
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
          'Time (ms) · Back axis: Frequency (Hz)',
          'Amplitude (V)',
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        const samples = 240;
        const depthShiftX = plotW * 0.2;
        const depthShiftY = -plotH * 0.24;

        // Draw back-to-front: individual tone layers sorted descending by frequency
        const sortedTones = [...tones].sort((a, b) => b.frequencyHz - a.frequencyHz);
        for (const tone of sortedTones) {
          const depth = Math.min(1, Math.max(0.08, tone.frequencyHz / Math.max(100, maxFreqHz)));
          const dx = depth * depthShiftX;
          const dy = depth * depthShiftY;
          const color = getRoleColor(palette, tone.role);

          // Spectral stem on the right back plane
          const stemBaseX = toPx(durationMs) + dx;
          const stemBaseY = toPy(0) + dy;
          ctx2d.strokeStyle = color;
          ctx2d.lineWidth = 2.2;
          ctx2d.beginPath();
          ctx2d.moveTo(stemBaseX, stemBaseY);
          ctx2d.lineTo(stemBaseX, toPy(tone.amplitudeV) + dy);
          ctx2d.stroke();

          ctx2d.fillStyle = color;
          ctx2d.beginPath();
          ctx2d.arc(stemBaseX, toPy(tone.amplitudeV) + dy, 3.5, 0, Math.PI * 2);
          ctx2d.fill();

          // Tone waveform at its frequency plane
          ctx2d.strokeStyle = color;
          ctx2d.globalAlpha = 0.78;
          ctx2d.lineWidth = 1.5;
          ctx2d.beginPath();
          for (let i = 0; i <= samples; i++) {
            const tMs = (durationMs * i) / samples;
            const tSec = tMs / 1000;
            const val =
              tone.amplitudeV *
              Math.cos(2 * Math.PI * tone.frequencyHz * tSec + (tone.phaseDeg * Math.PI) / 180);
            const px = toPx(tMs) + dx;
            const py = toPy(val) + dy;
            if (i === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.stroke();
          ctx2d.globalAlpha = 1;

          ctx2d.fillStyle = palette.mutedText;
          ctx2d.font = '500 10px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'right';
          ctx2d.textBaseline = 'bottom';
          ctx2d.fillText(`${tone.frequencyHz} Hz`, stemBaseX - 6, stemBaseY - 2);
        }

        // Front plane: composite sum x(t)
        ctx2d.strokeStyle = palette.message;
        ctx2d.lineWidth = 2.2;
        ctx2d.beginPath();
        for (let i = 0; i <= samples; i++) {
          const tMs = (durationMs * i) / samples;
          const tSec = tMs / 1000;
          let sum = dcOffsetV;
          for (const tone of tones) {
            sum +=
              tone.amplitudeV *
              Math.cos(2 * Math.PI * tone.frequencyHz * tSec + (tone.phaseDeg * Math.PI) / 180);
          }
          const px = toPx(tMs);
          const py = toPy(sum);
          if (i === 0) ctx2d.moveTo(px, py);
          else ctx2d.lineTo(px, py);
        }
        ctx2d.stroke();

        ctx2d.restore();

        if (leg) {
          drawLegend(
            ctx2d,
            [
              { label: 'Composite x(t) (front)', color: palette.message },
              { label: 'Individual tones (depth = f)', color: palette.carrier },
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
          'ms',
          'V',
          palette,
        );
      }}
    />
  );
}
