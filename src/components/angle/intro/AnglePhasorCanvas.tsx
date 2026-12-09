import { useEffect, useRef } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { getPlotPalette } from '../../../constants/palette';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import type { PhasorCarrierMode } from '../../../engine/angleIntroLab';

export interface AnglePhasorCanvasProps {
  mode: PhasorCarrierMode | 'am';
  carrierAmpV: number;
  amRadiusV?: number;
  refAngleRad: number;
  visualRefAngleRad?: number;
  phiRad: number;
  instFreqHz: number;
  carrierHz: number;
  cursorTimeMs: number;
  isPlaying: boolean;
  speedMultiplier: number;
  onTogglePlay: () => void;
  onResetCursor: () => void;
  onSpeedChange?: (speed: number) => void;
  onModeChange?: (mode: PhasorCarrierMode) => void;
  compact?: boolean;
  title?: string;
}

function wrapSignedPi(rad: number): number {
  let x = rad;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x < -Math.PI) x += 2 * Math.PI;
  return x;
}

export function AnglePhasorCanvas({
  mode,
  carrierAmpV,
  amRadiusV,
  refAngleRad,
  visualRefAngleRad,
  phiRad,
  instFreqHz,
  carrierHz,
  cursorTimeMs,
  isPlaying,
  speedMultiplier,
  onTogglePlay,
  onResetCursor,
  onSpeedChange,
  onModeChange,
  compact = false,
  title,
}: AnglePhasorCanvasProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeRadiusV = mode === 'am' && amRadiusV !== undefined ? amRadiusV : carrierAmpV;
  const activePhiRad = mode === 'unmodulated' || mode === 'am' ? 0 : phiRad;
  const totalPsiRad = refAngleRad + activePhiRad;
  const drawRefAngle = visualRefAngleRad ?? refAngleRad;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = getPlotPalette(theme);
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.56;
    const maxScaleR = Math.min(w, h) * 0.32;
    const maxRefV = Math.max(carrierAmpV * (mode === 'am' ? 1.9 : 1.25), 1e-3);
    const pxPerV = maxScaleR / maxRefV;

    const rAcPx = carrierAmpV * pxPerV;
    const rActivePx = activeRadiusV * pxPerV;

    // Constant Ac dashed circle
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, rAcPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Axes
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - maxScaleR - 14, cy);
    ctx.lineTo(cx + maxScaleR + 14, cy);
    ctx.moveTo(cx, cy - maxScaleR - 12);
    ctx.lineTo(cx, cy + maxScaleR + 12);
    ctx.stroke();

    // Axis labels placed away from top title & arc sweep
    ctx.fillStyle = palette.mutedText;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('Re', cx + maxScaleR + 14, cy + 4);
    ctx.textBaseline = 'bottom';
    ctx.fillText('Im', cx - 6, cy - maxScaleR - 2);

    // Visual reference angle rotates smoothly over cursor time so students see carrier rotation + phi offset
    const visualRefAngle = drawRefAngle;
    const refTipX = cx + rAcPx * Math.cos(visualRefAngle);
    const refTipY = cy - rAcPx * Math.sin(visualRefAngle);

    // Dashed Reference Carrier Phasor (2πfc t + θ0)
    ctx.save();
    ctx.strokeStyle = palette.mutedText;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(refTipX, refTipY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Phase deviation arc φ(t) between reference vector and modulated vector
    if (Math.abs(activePhiRad) > 0.03) {
      const arcR = rAcPx * 0.54;
      const startCanvas = -visualRefAngle;
      const clampedPhi = Math.max(-Math.PI * 1.9, Math.min(Math.PI * 1.9, activePhiRad));
      const endCanvas = -(visualRefAngle + clampedPhi);
      ctx.save();
      ctx.strokeStyle = palette.highlight;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, arcR, startCanvas, endCanvas, clampedPhi > 0);
      ctx.stroke();

      // Corner readout pill keeps φ label crisp and free of vector/axis overlap
      const phiBadge = `φ=${wrapSignedPi(activePhiRad).toFixed(2)} rad`;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      const tw = ctx.measureText(phiBadge).width;
      const bw = tw + 12;
      const bx = w - bw - 8;
      const by = 8;
      ctx.fillStyle = theme === 'dark' ? 'rgba(15, 23, 42, 0.85)' : 'rgba(248, 250, 252, 0.92)';
      ctx.strokeStyle = palette.highlight;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 18, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = palette.highlight;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(phiBadge, w - 14, by + 9.5);
      ctx.restore();
    }

    // Active Signal Phasor (total angle ψ(t) = 2πfc t + θ0 + φ(t), radius = activeRadiusV)
    const activeColor =
      mode === 'fm'
        ? palette.modulated
        : mode === 'pm'
        ? palette.carrier
        : mode === 'am'
        ? palette.message
        : palette.text;
    const totalVisAngle = visualRefAngle + activePhiRad;
    const tipX = cx + rActivePx * Math.cos(totalVisAngle);
    const tipY = cy - rActivePx * Math.sin(totalVisAngle);

    ctx.strokeStyle = activeColor;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Arrowhead
    const ang = Math.atan2(tipY - cy, tipX - cx);
    ctx.fillStyle = activeColor;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - 9 * Math.cos(ang - 0.35), tipY - 9 * Math.sin(ang - 0.35));
    ctx.lineTo(tipX - 9 * Math.cos(ang + 0.35), tipY - 9 * Math.sin(ang + 0.35));
    ctx.closePath();
    ctx.fill();

    // Projection line onto Re axis (cos ψ(t))
    ctx.save();
    ctx.strokeStyle = activeColor;
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX, cy);
    ctx.stroke();
    ctx.restore();

    // Top-left label badges inside canvas
    ctx.fillStyle = palette.text;
    ctx.font = '600 11px "DM Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const modeLabel =
      mode === 'unmodulated'
        ? 'Unmodulated Carrier'
        : mode === 'fm'
        ? 'FM Phasor (Rate varies)'
        : mode === 'pm'
        ? 'PM Phasor (Angle follows m)'
        : 'AM Phasor (Radius varies)';
    ctx.fillText(modeLabel, 10, 8);

    ctx.fillStyle = palette.mutedText;
    ctx.font = '400 10px "IBM Plex Mono", monospace';
    ctx.fillText(`r = ${activeRadiusV.toFixed(2)} V (Ac=${carrierAmpV.toFixed(2)}V)`, 10, 24);
  }, [mode, carrierAmpV, activeRadiusV, drawRefAngle, activePhiRad, theme]);

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
      {(title || onModeChange) && (
        <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {title ?? 'Rotating Carrier Phasor (ψ(t) = 2πfc t + θ0 + φ(t))'}
          </span>
          {onModeChange && (
            <div className="flex items-center gap-1" role="group" aria-label="Phasor modulation mode">
              {(['unmodulated', 'fm', 'pm'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onModeChange(m)}
                  aria-pressed={mode === m}
                  className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                    mode === m
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m === 'unmodulated' ? 'Unmod' : m.toUpperCase()}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <canvas
        ref={canvasRef}
        width={compact ? 280 : 360}
        height={compact ? 210 : 250}
        className={`w-full block ${compact ? 'h-52' : 'h-60'}`}
        data-testid={`angle-phasor-canvas-${mode}`}
      />

      {/* Synchronized telemetry + transport bar */}
      <div className="px-3.5 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] space-y-2 text-[11px] font-mono tabular-nums">
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          <div className="flex flex-col">
            <span className="text-[10px] font-sans text-[var(--text-muted)]">Ref 2πfct + θ0</span>
            <span className="text-[var(--text-primary)] whitespace-nowrap">{refAngleRad.toFixed(2)} rad</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px] font-sans text-[var(--text-muted)]">Phase Dev φ(t)</span>
            <span className="text-[var(--accent-primary)] font-semibold whitespace-nowrap">
              {activePhiRad.toFixed(2)} rad ({((activePhiRad * 180) / Math.PI).toFixed(0)}°)
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px] font-sans text-[var(--text-muted)]">Total Phase ψ(t)</span>
            <span className="text-[var(--text-primary)] whitespace-nowrap">{totalPsiRad.toFixed(2)} rad</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px] font-sans text-[var(--text-muted)]">Instantaneous fi(t)</span>
            <span className="text-[var(--text-primary)] whitespace-nowrap">
              {(mode === 'unmodulated' || mode === 'am' ? carrierHz : instFreqHz).toFixed(0)} Hz
            </span>
          </div>
        </div>

        {!compact && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTogglePlay}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-sans font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
              >
                {isPlaying ? <Pause className="h-3 w-3" aria-hidden="true" /> : <Play className="h-3 w-3" aria-hidden="true" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={onResetCursor}
                aria-label="Reset phasor time cursor"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-sans rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>

            {onSpeedChange && (
              <div className="flex items-center gap-1">
                <span className="font-sans text-[10px] text-[var(--text-muted)]">Speed:</span>
                {[0.25, 0.5, 1, 2].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => onSpeedChange(sp)}
                    className={`px-1.5 py-0.5 text-[10px] rounded border ${
                      speedMultiplier === sp
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {sp}×
                  </button>
                ))}
              </div>
            )}

            <span className="text-[10px] text-[var(--text-muted)]">
              t = {cursorTimeMs.toFixed(2)} ms
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function ctx2dMoveToLine(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.lineTo(x, y);
}
