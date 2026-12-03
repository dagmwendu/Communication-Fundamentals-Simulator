import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import { drawLegend, getRoleColor, type PlotLegendItem } from './plotCanvasUtils';

export interface RadarSeries {
  id: string;
  label: string;
  role: SignalRole;
  values: number[]; // 0..100 normalized per axis
}

export interface RadarPlotProps {
  title: string;
  axes: string[];
  series: RadarSeries[];
  highlightedId?: string;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function RadarPlot({
  title,
  axes,
  series,
  highlightedId,
  showLegend = true,
  height = 320,
  testId,
}: RadarPlotProps) {
  return (
    <PlotFrame
      title={title}
      xLabel="Normalized Score"
      yLabel="0–100 Scale"
      xUnit=""
      yUnit="%"
      height={height}
      showLegend={showLegend}
      animate={false}
      testId={testId}
      defaultViewport={{ xMin: -1.3, xMax: 1.3, yMin: -1.25, yMax: 1.25 }}
      renderCanvas={({ ctx2d, width, height: h, theme, showLegend: leg }) => {
        const palette = getPlotPalette(theme);
        ctx2d.fillStyle = palette.background;
        ctx2d.fillRect(0, 0, width, h);

        // Title
        ctx2d.fillStyle = palette.text;
        ctx2d.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx2d.textAlign = 'left';
        ctx2d.textBaseline = 'top';
        ctx2d.fillText(title, 16, 12);

        const nAxes = Math.max(3, axes.length);
        const cx = width * 0.45;
        const cy = h * 0.54;
        const radius = Math.max(48, Math.min(width * 0.28, (h - 72) * 0.42));

        // Draw concentric web rings (25%, 50%, 75%, 100%)
        const rings = [0.25, 0.5, 0.75, 1.0];
        ctx2d.lineWidth = 1;
        for (const rFrac of rings) {
          ctx2d.strokeStyle = palette.grid;
          ctx2d.beginPath();
          for (let a = 0; a < nAxes; a++) {
            const ang = -Math.PI / 2 + (2 * Math.PI * a) / nAxes;
            const px = cx + Math.cos(ang) * radius * rFrac;
            const py = cy + Math.sin(ang) * radius * rFrac;
            if (a === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.closePath();
          ctx2d.stroke();

          ctx2d.fillStyle = palette.mutedText;
          ctx2d.font = '400 9px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'left';
          ctx2d.textBaseline = 'middle';
          ctx2d.fillText(`${Math.round(rFrac * 100)}`, cx + 4, cy - radius * rFrac);
        }

        // Draw spoke lines & axis labels
        for (let a = 0; a < nAxes; a++) {
          const ang = -Math.PI / 2 + (2 * Math.PI * a) / nAxes;
          const xEnd = cx + Math.cos(ang) * radius;
          const yEnd = cy + Math.sin(ang) * radius;
          ctx2d.strokeStyle = palette.grid;
          ctx2d.beginPath();
          ctx2d.moveTo(cx, cy);
          ctx2d.lineTo(xEnd, yEnd);
          ctx2d.stroke();

          const lx = cx + Math.cos(ang) * (radius + 16);
          const ly = cy + Math.sin(ang) * (radius + 16);
          ctx2d.fillStyle = palette.text;
          ctx2d.font = '500 11px "DM Sans", system-ui, sans-serif';
          const cosA = Math.cos(ang);
          ctx2d.textAlign = cosA > 0.25 ? 'left' : cosA < -0.25 ? 'right' : 'center';
          ctx2d.textBaseline = Math.sin(ang) > 0.35 ? 'top' : Math.sin(ang) < -0.35 ? 'bottom' : 'middle';
          ctx2d.fillText(axes[a] ?? '', lx, ly);
        }

        // Draw polygons (non-highlighted first, highlighted on top)
        const ordered = [...series].sort((a, b) =>
          a.id === highlightedId ? 1 : b.id === highlightedId ? -1 : 0,
        );
        const legendItems: PlotLegendItem[] = series.map((s) => ({
          label: s.label,
          color: getRoleColor(palette, s.role),
        }));

        for (const s of ordered) {
          const color = getRoleColor(palette, s.role);
          const isHi = s.id === highlightedId;
          ctx2d.save();
          ctx2d.strokeStyle = color;
          ctx2d.lineWidth = isHi ? 2.8 : 1.7;
          ctx2d.fillStyle = isHi ? `${color}36` : `${color}16`;
          ctx2d.beginPath();
          for (let a = 0; a < nAxes; a++) {
            const val = Math.max(0, Math.min(100, s.values[a] ?? 0)) / 100;
            const ang = -Math.PI / 2 + (2 * Math.PI * a) / nAxes;
            const px = cx + Math.cos(ang) * radius * val;
            const py = cy + Math.sin(ang) * radius * val;
            if (a === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.closePath();
          ctx2d.fill();
          ctx2d.stroke();

          // Vertices
          for (let a = 0; a < nAxes; a++) {
            const val = Math.max(0, Math.min(100, s.values[a] ?? 0)) / 100;
            const ang = -Math.PI / 2 + (2 * Math.PI * a) / nAxes;
            const px = cx + Math.cos(ang) * radius * val;
            const py = cy + Math.sin(ang) * radius * val;
            ctx2d.fillStyle = color;
            ctx2d.beginPath();
            ctx2d.arc(px, py, isHi ? 4 : 2.8, 0, Math.PI * 2);
            ctx2d.fill();
          }
          ctx2d.restore();
        }

        if (leg) {
          drawLegend(ctx2d, legendItems, width - 14, 14, palette);
        }
      }}
    />
  );
}
