import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Crosshair, RotateCcw, Trash2 } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import {
  formatEngineeringNumber,
  type PlotMarker,
  type PlotMargin,
  type PlotViewport,
} from './plotCanvasUtils';

export const DEFAULT_PLOT_MARGIN: PlotMargin = {
  top: 28,
  right: 18,
  bottom: 42,
  left: 70,
};

export interface InteractivePlotProps {
  title: string;
  xLabel: string;
  yLabel: string;
  xUnit: string;
  yUnit: string;
  defaultViewport: PlotViewport;
  height?: number;
  showLegend?: boolean;
  /** Render callback called on every animation frame or resize/interaction */
  renderCanvas: (ctx: {
    ctx2d: CanvasRenderingContext2D;
    width: number;
    height: number;
    margin: PlotMargin;
    viewport: PlotViewport;
    markers: PlotMarker[];
    hover: { px: number; py: number; xVal: number; yVal: number } | null;
    theme: 'light' | 'dark';
    showLegend: boolean;
    timeMs: number;
  }) => void;
  /** Optional WebGL canvas mounted behind the 2D annotation overlay */
  webglCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  animate?: boolean;
  testId?: string;
}

export function PlotFrame({
  title,
  xUnit,
  yUnit,
  defaultViewport,
  height = 280,
  showLegend = true,
  renderCanvas,
  webglCanvasRef,
  animate = false,
  testId,
}: InteractivePlotProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 640, height });
  const [markerMode, setMarkerMode] = useState(true);
  const [markers, setMarkers] = useState<PlotMarker[]>([]);
  const [hoverInfo, setHoverInfo] = useState<{
    px: number;
    py: number;
    xVal: number;
    yVal: number;
  } | null>(null);

  // User pan/zoom overrides
  const [customViewport, setCustomViewport] = useState<PlotViewport | null>(null);
  const activeViewport = customViewport ?? defaultViewport;

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startVp: PlotViewport;
    moved: boolean;
  } | null>(null);

  const renderRef = useRef(renderCanvas);
  renderRef.current = renderCanvas;

  const stateRef = useRef({
    size,
    viewport: activeViewport,
    markers,
    hoverInfo,
    theme,
    showLegend,
  });
  stateRef.current = {
    size,
    viewport: activeViewport,
    markers,
    hoverInfo,
    theme,
    showLegend,
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.floor(entry.contentRect.width));
        setSize({ width: w, height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  useEffect(() => {
    let rafId = 0;
    const draw = (timeMs: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const { size: s, viewport, markers: m, hoverInfo: h, theme: th, showLegend: leg } =
          stateRef.current;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.floor(s.width * dpr);
        const targetH = Math.floor(s.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx2d = canvas.getContext('2d');
        if (ctx2d) {
          ctx2d.save();
          ctx2d.scale(dpr, dpr);
          renderRef.current({
            ctx2d,
            width: s.width,
            height: s.height,
            margin: DEFAULT_PLOT_MARGIN,
            viewport,
            markers: m,
            hover: h,
            theme: th,
            showLegend: leg,
            timeMs,
          });
          ctx2d.restore();
        }
      }
      if (animate) {
        rafId = requestAnimationFrame(draw);
      }
    };

    if (animate) {
      rafId = requestAnimationFrame(draw);
      return () => cancelAnimationFrame(rafId);
    } else {
      draw(performance.now());
    }
  }, [animate, size, activeViewport, markers, hoverInfo, theme, showLegend, renderCanvas]);

  const pxToData = useCallback(
    (px: number, py: number) => {
      const m = DEFAULT_PLOT_MARGIN;
      const plotW = Math.max(10, size.width - m.left - m.right);
      const plotH = Math.max(10, size.height - m.top - m.bottom);
      const vp = activeViewport;
      const xVal = vp.xMin + ((px - m.left) / plotW) * (vp.xMax - vp.xMin);
      const yVal = vp.yMax - ((py - m.top) / plotH) * (vp.yMax - vp.yMin);
      return { xVal, yVal, plotW, plotH };
    },
    [size, activeViewport],
  );

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { xVal, yVal } = pxToData(px, py);
    const zoomFactor = e.deltaY < 0 ? 0.85 : 1.18;
    const vp = activeViewport;
    const newXMin = xVal - (xVal - vp.xMin) * zoomFactor;
    const newXMax = xVal + (vp.xMax - xVal) * zoomFactor;
    const newYMin = yVal - (yVal - vp.yMin) * zoomFactor;
    const newYMax = yVal + (vp.yMax - yVal) * zoomFactor;
    setCustomViewport({
      xMin: newXMin,
      xMax: newXMax,
      yMin: newYMin,
      yMax: newYMax,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      active: true,
      startX: e.clientX - rect.left,
      startY: e.clientY - rect.top,
      startVp: activeViewport,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { xVal, yVal, plotW, plotH } = pxToData(px, py);

    const m = DEFAULT_PLOT_MARGIN;
    if (px >= m.left && px <= m.left + plotW && py >= m.top && py <= m.top + plotH) {
      setHoverInfo({ px, py, xVal, yVal });
    } else {
      setHoverInfo(null);
    }

    const drag = dragRef.current;
    if (drag && drag.active) {
      const dx = px - drag.startX;
      const dy = py - drag.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        drag.moved = true;
        const xSpan = drag.startVp.xMax - drag.startVp.xMin;
        const ySpan = drag.startVp.yMax - drag.startVp.yMin;
        const shiftX = -(dx / plotW) * xSpan;
        const shiftY = (dy / plotH) * ySpan;
        setCustomViewport({
          xMin: drag.startVp.xMin + shiftX,
          xMax: drag.startVp.xMax + shiftX,
          yMin: drag.startVp.yMin + shiftY,
          yMax: drag.startVp.yMax + shiftY,
        });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag && !drag.moved && markerMode) {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const { xVal, yVal, plotW, plotH } = pxToData(px, py);
      const m = DEFAULT_PLOT_MARGIN;
      if (px >= m.left && px <= m.left + plotW && py >= m.top && py <= m.top + plotH) {
        setMarkers((prev) => [...prev.slice(-3), { x: xVal, y: yVal }]);
      }
    }
  };

  const handleExportPng = () => {
    const overlayCanvas = canvasRef.current;
    if (!overlayCanvas) return;

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = overlayCanvas.width;
    exportCanvas.height = overlayCanvas.height;
    const ectx = exportCanvas.getContext('2d');
    if (!ectx) return;

    const bgCanvas = webglCanvasRef?.current;
    if (bgCanvas) {
      ectx.drawImage(bgCanvas, 0, 0, exportCanvas.width, exportCanvas.height);
    }
    ectx.drawImage(overlayCanvas, 0, 0);

    const link = document.createElement('a');
    link.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div
      data-testid={testId}
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden"
    >
      {/* Plot Header & Interactive Tools */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[var(--border-hairline)]">
        <h3 className="text-xs font-semibold text-[var(--text-primary)] truncate min-w-0 flex-1">
          {title}
        </h3>
        <div className="flex items-center gap-1.5 shrink-0">
          {hoverInfo && (
            <span className="hidden xl:inline-block font-mono text-[11px] tabular-nums text-[var(--text-muted)] mr-1">
              {formatEngineeringNumber(hoverInfo.xVal)} {xUnit} · {formatEngineeringNumber(hoverInfo.yVal)} {yUnit}
            </span>
          )}
          <button
            type="button"
            onClick={() => setMarkerMode((v) => !v)}
            aria-pressed={markerMode}
            title="Click plot to place marker"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
              markerMode
                ? 'bg-[var(--bg-surface-muted)] text-[var(--accent-primary)] border border-[var(--border-hairline)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            <Crosshair className="h-3 w-3" aria-hidden="true" />
            <span>Marker</span>
          </button>
          {markers.length > 0 && (
            <button
              type="button"
              onClick={() => setMarkers([])}
              aria-label={`Clear markers on ${title}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)]"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
          {customViewport && (
            <button
              type="button"
              onClick={() => setCustomViewport(null)}
              aria-label={`Reset zoom on ${title}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset view</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportPng}
            aria-label={`Export ${title} as PNG`}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Canvas Container */}
      <div
        ref={containerRef}
        className="relative w-full select-none"
        style={{ height }}
      >
        {webglCanvasRef && (
          <canvas
            ref={webglCanvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />
        )}
        <canvas
          ref={canvasRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setHoverInfo(null);
            dragRef.current = null;
          }}
          className="relative z-10 w-full h-full cursor-crosshair block"
        />
      </div>
    </div>
  );
}
