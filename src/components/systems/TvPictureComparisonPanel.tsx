import { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

interface GrayscaleCanvasProps {
  frame: Float32Array;
  width: number;
  height: number;
  label: string;
  caption?: string;
  scale?: number;
  testId?: string;
}

export function GrayscaleTvCanvas({
  frame,
  width,
  height,
  label,
  caption,
  scale = 4,
  testId,
}: GrayscaleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(width, height);
    const data = img.data;
    const total = Math.min(frame.length, width * height);
    for (let i = 0; i < total; i++) {
      const lum = Math.max(0, Math.min(255, Math.round(frame[i] * 255)));
      const p = i * 4;
      data[p] = lum;
      data[p + 1] = lum;
      data[p + 2] = lum;
      data[p + 3] = 255;
    }

    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const offCtx = off.getContext('2d');
    if (offCtx) {
      offCtx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
    }
  }, [frame, width, height, scale]);

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-primary)]">{label}</span>
        {caption && (
          <span className="text-[11px] font-mono text-[var(--text-muted)]">{caption}</span>
        )}
      </div>
      <div className="rounded overflow-hidden border border-[var(--border-hairline)] bg-black">
        <canvas
          ref={canvasRef}
          width={width * scale}
          height={height * scale}
          data-testid={testId}
          aria-label={label}
          className="w-full h-auto block"
        />
      </div>
    </div>
  );
}

export interface TvPictureComparisonPanelProps {
  mode: 'source' | 'compare';
  originalFrame: Float32Array;
  recoveredFrame: Float32Array;
  diffFrame: Float32Array;
  width: number;
  height: number;
  psnrDb: number;
  echoDelayUs?: number;
  echoAmplitude?: number;
  testIdPrefix?: string;
}

export function TvPictureComparisonPanel({
  mode,
  originalFrame,
  recoveredFrame,
  diffFrame,
  width,
  height,
  psnrDb,
  echoDelayUs,
  echoAmplitude,
  testIdPrefix = 'tv-frame',
}: TvPictureComparisonPanelProps) {
  const [enlarged, setEnlarged] = useState(false);

  if (mode === 'source') {
    return (
      <div className="max-w-md">
        <GrayscaleTvCanvas
          frame={originalFrame}
          width={width}
          height={height}
          label="2D Scene Input Raster (96×60 Luminance)"
          caption="Original Scene"
          scale={enlarged ? 6 : 4}
          testId={`${testIdPrefix}-original`}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[var(--text-secondary)]">
          Picture fidelity:{' '}
          <strong className="font-mono text-[var(--accent-primary)]">
            PSNR = {psnrDb.toFixed(1)} dB
          </strong>
          {echoDelayUs !== undefined && echoAmplitude !== undefined && (
            <span className="ml-2 text-[var(--text-muted)]">
              · Ghost echo: {echoDelayUs.toFixed(1)} μs delay ({Math.round(echoAmplitude * 100)}% amplitude)
            </span>
          )}
        </div>
        <button
          type="button"
          data-testid={`${testIdPrefix}-enlarge-toggle`}
          onClick={() => setEnlarged((e) => !e)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] cursor-pointer"
        >
          {enlarged ? (
            <>
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Compact View</span>
            </>
          ) : (
            <>
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Enlarge Picture Comparison</span>
            </>
          )}
        </button>
      </div>

      <div
        className={
          enlarged
            ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
            : 'grid grid-cols-1 sm:grid-cols-3 gap-3'
        }
      >
        <GrayscaleTvCanvas
          frame={originalFrame}
          width={width}
          height={height}
          label="Original Scene"
          caption={`${width}×${height} px`}
          scale={enlarged ? 6 : 4}
          testId={`${testIdPrefix}-original`}
        />
        <GrayscaleTvCanvas
          frame={recoveredFrame}
          width={width}
          height={height}
          label="Recovered TV Picture"
          caption="With Snow + Ghost"
          scale={enlarged ? 6 : 4}
          testId={`${testIdPrefix}-recovered`}
        />
        <GrayscaleTvCanvas
          frame={diffFrame}
          width={width}
          height={height}
          label="Error |Recovered − Original|"
          caption={`PSNR ${psnrDb.toFixed(1)} dB`}
          scale={enlarged ? 6 : 4}
          testId={`${testIdPrefix}-diff`}
        />
      </div>
    </div>
  );
}
