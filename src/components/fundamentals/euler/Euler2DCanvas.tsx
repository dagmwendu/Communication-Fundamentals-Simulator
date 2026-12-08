import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, StepBack, StepForward } from 'lucide-react';
import { getPlotPalette } from '../../../constants/palette';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import {
  DEFAULT_EULER_CONFIG,
  DEFAULT_MULTI_PHASORS,
  evaluateEulerTrajectory,
  type AmplitudeEnvelopeKind,
  type EulerConfig,
  type EulerMode,
  type FreqProfileKind,
  type MultiPhasorTerm,
  type PhaseProfileKind,
} from '../../../engine/eulerLab';

const MODE_OPTIONS: Array<{ id: EulerMode; label: string; badge: string }> = [
  { id: 'const', label: 'A. Const A', badge: 'A e^(j2πft+φ₀)' },
  { id: 'var-amp', label: 'B. Var A(t)', badge: 'A(t) e^(jφ)' },
  { id: 'var-freq', label: 'C. Var ω(t)', badge: 'Chirp / FM' },
  { id: 'var-phase', label: 'D. Var φ(t)', badge: 'PM / Flip / −f' },
  { id: 'combined', label: 'E. A(t)+φ(t)', badge: 'AM + Angle' },
  { id: 'multi-phasor', label: 'F. Multi-Phasor', badge: '∑ z_k(t)' },
];

export function Euler2DCanvas() {
  const theme = useSimulatorStore((s) => s.theme);
  const palette = getPlotPalette(theme);

  const [mode, setMode] = useState<EulerMode>('const');
  const [amplitude, setAmplitude] = useState(1.0);
  const [frequencyHz, setFrequencyHz] = useState(1.5);
  const [phase0Deg, setPhase0Deg] = useState(0);
  const [constPhaseOffsetDeg, setConstPhaseOffsetDeg] = useState(45);
  const [rotationDir, setRotationDir] = useState<1 | -1>(1);
  const [cycles, setCycles] = useState(3);
  const [envelopeKind, setEnvelopeKind] = useState<AmplitudeEnvelopeKind>('sine-env');
  const [envelopeDepth, setEnvelopeDepth] = useState(0.6);
  const [envelopeRateHz, setEnvelopeRateHz] = useState(0.5);
  const [freqProfile, setFreqProfile] = useState<FreqProfileKind>('linear-chirp');
  const [freqSpanHz, setFreqSpanHz] = useState(2.5);
  const [phaseProfile, setPhaseProfile] = useState<PhaseProfileKind>('pm-sine');
  const [phaseSwingRad, setPhaseSwingRad] = useState(1.8);
  const [multiPhasors, setMultiPhasors] = useState<MultiPhasorTerm[]>(DEFAULT_MULTI_PHASORS);

  const [sampleIdx, setSampleIdx] = useState(60);
  const [playing, setPlaying] = useState(true);
  const [speedMult, setSpeedMult] = useState(1);
  const [trailFraction, setTrailFraction] = useState(0.75);

  const [showProjections, setShowProjections] = useState(true);
  const [showVector, setShowVector] = useState(true);
  const [showUnitCircle, setShowUnitCircle] = useState(true);
  const [showTrajectory, setShowTrajectory] = useState(true);
  const [showAngleArc, setShowAngleArc] = useState(true);

  const planeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const config = useMemo<EulerConfig>(
    () => ({
      ...DEFAULT_EULER_CONFIG,
      mode,
      amplitude,
      frequencyHz,
      phase0Deg,
      constPhaseOffsetDeg,
      rotationDir,
      cycles,
      envelopeKind,
      envelopeDepth,
      envelopeRateHz,
      freqProfile,
      freqSpanHz,
      phaseProfile,
      phaseSwingRad,
      multiPhasors,
      numSamples: 360,
    }),
    [
      mode,
      amplitude,
      frequencyHz,
      phase0Deg,
      constPhaseOffsetDeg,
      rotationDir,
      cycles,
      envelopeKind,
      envelopeDepth,
      envelopeRateHz,
      freqProfile,
      freqSpanHz,
      phaseProfile,
      phaseSwingRad,
      multiPhasors,
    ],
  );

  const traj = useMemo(() => evaluateEulerTrajectory(config), [config]);
  const totalSamples = traj.timeSec.length;
  const clampedIdx = Math.max(0, Math.min(totalSamples - 1, sampleIdx));

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    let accum = 0;
    const step = (now: number) => {
      const dtMs = now - last;
      last = now;
      accum += dtMs * speedMult;
      const steps = Math.floor(accum / 22);
      if (steps > 0) {
        accum -= steps * 22;
        setSampleIdx((prev) => (prev + steps) % totalSamples);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speedMult, totalSamples]);

  const currentValues = useMemo(() => {
    const i = clampedIdx;
    return {
      tSec: traj.timeSec[i],
      re: traj.re[i],
      im: traj.im[i],
      mag: traj.ampT[i],
      argRad: traj.argWrappedRad[i],
      argDeg: (traj.argWrappedRad[i] * 180) / Math.PI,
      omega: traj.instOmegaRadPerSec[i],
      freqHz: traj.instFreqHz[i],
    };
  }, [traj, clampedIdx]);

  // Render Complex Plane Canvas
  useEffect(() => {
    const canvas = planeCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 360;
    const cssH = canvas.clientHeight || 320;
    if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, cssW, cssH);

    const cx = cssW / 2;
    const cy = cssH / 2;
    const scale = (Math.min(cssW, cssH) * 0.4) / Math.max(1.1, traj.maxRadius);

    // Subtle grid
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    const step = Math.max(0.5, Math.ceil(traj.maxRadius / 3) * 0.5);
    for (let g = -3; g <= 3; g++) {
      const val = g * step;
      ctx.beginPath();
      ctx.moveTo(cx + val * scale, 12);
      ctx.lineTo(cx + val * scale, cssH - 12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(12, cy - val * scale);
      ctx.lineTo(cssW - 12, cy - val * scale);
      ctx.stroke();
    }

    // Real & Imaginary axes
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(14, cy);
    ctx.lineTo(cssW - 14, cy);
    ctx.moveTo(cx, 14);
    ctx.lineTo(cx, cssH - 14);
    ctx.stroke();

    ctx.fillStyle = palette.mutedText;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText('Re{z} (cos)', cssW - 78, cy - 6);
    ctx.fillText('Im{z} (sin)', cx + 6, 22);

    // Unit circle |z| = 1 reference
    if (showUnitCircle) {
      ctx.save();
      ctx.strokeStyle = palette.theory;
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx, cy, 1.0 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = palette.mutedText;
      ctx.fillText('Unit circle |e^jφ|=1', cx + 4, cy - scale - 4);
      ctx.restore();
    }

    // Trajectory trail
    if (showTrajectory) {
      const trailLen = Math.max(4, Math.floor(totalSamples * trailFraction));
      const start = Math.max(0, clampedIdx - trailLen);
      ctx.save();
      ctx.strokeStyle = palette.modulated;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = start; i <= clampedIdx; i++) {
        const px = cx + traj.re[i] * scale;
        const py = cy - traj.im[i] * scale;
        if (i === start) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    const vx = cx + currentValues.re * scale;
    const vy = cy - currentValues.im * scale;

    // Projection drop lines onto Real & Imaginary axes
    if (showProjections) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.5;
      // Drop to Real axis
      ctx.strokeStyle = palette.message;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.lineTo(vx, cy);
      ctx.stroke();
      // Drop to Imag axis
      ctx.strokeStyle = palette.recovered;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.lineTo(cx, vy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Highlighted axis projection bars
      ctx.lineWidth = 4;
      ctx.strokeStyle = palette.message;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(vx, cy);
      ctx.stroke();

      ctx.strokeStyle = palette.recovered;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, vy);
      ctx.stroke();

      // Projection dots
      ctx.fillStyle = palette.message;
      ctx.beginPath();
      ctx.arc(vx, cy, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.recovered;
      ctx.beginPath();
      ctx.arc(cx, vy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Multi-phasor tip-to-tail vectors when in Mode F
    if (mode === 'multi-phasor' && showVector && traj.phasorComponents.length > 0) {
      let tipX = cx;
      let tipY = cy;
      const compColors = [palette.carrier, palette.noise, palette.highlight];
      traj.phasorComponents.forEach((comp, k) => {
        const nextX = tipX + comp.re[clampedIdx] * scale;
        const nextY = tipY - comp.im[clampedIdx] * scale;
        ctx.strokeStyle = compColors[k % compColors.length];
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(nextX, nextY);
        ctx.stroke();
        tipX = nextX;
        tipY = nextY;
      });
    }

    // Angle arc + direction indicator
    if (showAngleArc && currentValues.mag > 0.05) {
      const arcR = Math.min(34, currentValues.mag * scale * 0.48);
      ctx.save();
      ctx.strokeStyle = palette.highlight;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      // Canvas Y points down so positive mathematical angle is clockwise on canvas -> invert sign
      const endCanvasAng = -currentValues.argRad;
      ctx.arc(cx, cy, arcR, 0, endCanvasAng, currentValues.argRad >= 0);
      ctx.stroke();
      ctx.fillStyle = palette.highlight;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillText(
        `θ=${currentValues.argDeg.toFixed(0)}° ${currentValues.freqHz >= 0 ? '↺CCW' : '↻CW'}`,
        12,
        22,
      );
      ctx.restore();
    }

    // Main rotating complex vector z(t)
    if (showVector) {
      // Optional unit vector dot when amplitude varies
      if (mode === 'var-amp' || mode === 'combined') {
        const ux = cx + traj.unitRe[clampedIdx] * scale;
        const uy = cy - traj.unitIm[clampedIdx] * scale;
        ctx.fillStyle = palette.theory;
        ctx.beginPath();
        ctx.arc(ux, uy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = palette.carrier;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(vx, vy);
      ctx.stroke();

      ctx.fillStyle = palette.carrier;
      ctx.beginPath();
      ctx.arc(vx, vy, 5.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }, [
    palette,
    traj,
    clampedIdx,
    currentValues,
    totalSamples,
    trailFraction,
    showProjections,
    showVector,
    showUnitCircle,
    showTrajectory,
    showAngleArc,
    mode,
  ]);

  // Render Synchronized Time-Domain Re(t) and Im(t) Canvas
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 440;
    const cssH = canvas.clientHeight || 320;
    if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, cssW, cssH);

    const padL = 46;
    const padR = 14;
    const padT = 22;
    const padB = 26;
    const plotW = cssW - padL - padR;
    const halfH = (cssH - padT - padB - 16) / 2;

    const drawSubWave = (
      topY: number,
      titleText: string,
      samples: Float32Array,
      color: string,
      currentVal: number,
    ) => {
      const midY = topY + halfH / 2;
      const yScale = (halfH * 0.42) / Math.max(1.0, traj.maxRadius);

      ctx.strokeStyle = palette.grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, topY, plotW, halfH);
      ctx.beginPath();
      ctx.moveTo(padL, midY);
      ctx.lineTo(padL + plotW, midY);
      ctx.stroke();

      ctx.fillStyle = palette.text;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillText(titleText, padL + 6, topY + 12);

      // Envelope guide +/- |z(t)| when amplitude varies
      if (mode === 'var-amp' || mode === 'combined') {
        ctx.save();
        ctx.strokeStyle = palette.theory;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < totalSamples; i++) {
          const px = padL + (i / (totalSamples - 1)) * plotW;
          const py = midY - traj.ampT[i] * yScale;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Waveform curve
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < totalSamples; i++) {
        const px = padL + (i / (totalSamples - 1)) * plotW;
        const py = midY - samples[i] * yScale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Synchronized cursor dot at current sampleIdx
      const curX = padL + (clampedIdx / (totalSamples - 1)) * plotW;
      const curY = midY - currentVal * yScale;
      ctx.strokeStyle = palette.highlight;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(curX, topY);
      ctx.lineTo(curX, topY + halfH);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(curX, curY, 4.5, 0, Math.PI * 2);
      ctx.fill();
    };

    drawSubWave(
      padT,
      `Re{z(t)}: ${currentValues.re.toFixed(3)}   [A·cos φ]`,
      traj.re,
      palette.message,
      currentValues.re,
    );
    drawSubWave(
      padT + halfH + 16,
      `Im{z(t)}: ${currentValues.im.toFixed(3)}   [A·sin φ]`,
      traj.im,
      palette.recovered,
      currentValues.im,
    );

    ctx.fillStyle = palette.mutedText;
    ctx.font = '400 10px "IBM Plex Mono", monospace';
    ctx.fillText(`t = 0`, padL, cssH - 8);
    ctx.fillText(`t = ${traj.durationSec.toFixed(2)} s`, cssW - 76, cssH - 8);

    ctx.restore();
  }, [palette, traj, clampedIdx, currentValues, totalSamples, mode]);

  const resetAll = () => {
    setMode('const');
    setAmplitude(1.0);
    setFrequencyHz(1.5);
    setPhase0Deg(0);
    setConstPhaseOffsetDeg(45);
    setRotationDir(1);
    setCycles(3);
    setEnvelopeKind('sine-env');
    setEnvelopeDepth(0.6);
    setEnvelopeRateHz(0.5);
    setFreqProfile('linear-chirp');
    setFreqSpanHz(2.5);
    setPhaseProfile('pm-sine');
    setPhaseSwingRad(1.8);
    setMultiPhasors(DEFAULT_MULTI_PHASORS);
    setSampleIdx(0);
    setPlaying(true);
  };

  return (
    <div className="space-y-4">
      {/* Mode selector strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
        {MODE_OPTIONS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              setMode(m.id);
              setSampleIdx(0);
            }}
            className={`p-2 text-left rounded-md border transition-colors ${
              mode === m.id
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)]'
            }`}
          >
            <div className="text-xs font-semibold">{m.label}</div>
            <div className={`text-[10px] font-mono ${mode === m.id ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
              {m.badge}
            </div>
          </button>
        ))}
      </div>

      {/* Interactive Split: Complex Plane + Synchronized Real/Imag Time Plots */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-2">
          <div className="flex items-center justify-between px-2 pb-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <span>2D Complex Plane z(t) = A(t)e^(jφ(t))</span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              t = {currentValues.tSec.toFixed(3)} s
            </span>
          </div>
          <canvas
            ref={planeCanvasRef}
            className="w-full h-[310px] rounded border border-[var(--border-hairline)] block"
          />
        </div>

        <div className="lg:col-span-7 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-2">
          <div className="flex items-center justify-between px-2 pb-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <span>Synchronized Real (cos) & Imaginary (sin) Projections</span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              f_i = {currentValues.freqHz.toFixed(2)} Hz
            </span>
          </div>
          <canvas
            ref={waveCanvasRef}
            className="w-full h-[310px] rounded border border-[var(--border-hairline)] block"
          />
        </div>
      </div>

      {/* Playback + Time Scrubber + Readouts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setSampleIdx((i) => (i - 8 + totalSamples) % totalSamples);
            }}
            className="p-1.5 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
            aria-label="Step backward Euler time"
          >
            <StepBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPlaying((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setSampleIdx((i) => (i + 8) % totalSamples);
            }}
            className="p-1.5 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
            aria-label="Step forward Euler time"
          >
            <StepForward className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setSampleIdx(0);
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>t=0</span>
          </button>
          <button
            type="button"
            onClick={resetAll}
            className="px-2 py-1.5 text-xs rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
          >
            Reset 2D
          </button>
          <input
            type="range"
            min={0}
            max={totalSamples - 1}
            value={clampedIdx}
            onChange={(e) => {
              setPlaying(false);
              setSampleIdx(Number(e.target.value));
            }}
            aria-label="Time scrubber"
            className="flex-1 min-w-[110px] accent-[var(--accent-primary)]"
          />
        </div>

        {/* Live numeric readouts */}
        <div className="lg:col-span-7 grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs font-mono tabular-nums">
          <div className="p-2 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <div className="text-[10px] text-[var(--text-muted)]">Re&#123;z&#125;</div>
            <div className="font-semibold">{currentValues.re.toFixed(3)}</div>
          </div>
          <div className="p-2 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <div className="text-[10px] text-[var(--text-muted)]">Im&#123;z&#125;</div>
            <div className="font-semibold">{currentValues.im.toFixed(3)}</div>
          </div>
          <div className="p-2 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <div className="text-[10px] text-[var(--text-muted)]">|z(t)|</div>
            <div className="font-semibold">{currentValues.mag.toFixed(3)}</div>
          </div>
          <div className="p-2 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <div className="text-[10px] text-[var(--text-muted)]">arg(z)</div>
            <div className="font-semibold">{currentValues.argDeg.toFixed(1)}°</div>
          </div>
          <div className="p-2 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <div className="text-[10px] text-[var(--text-muted)]">ω_i (rad/s)</div>
            <div className="font-semibold">{currentValues.omega.toFixed(2)}</div>
          </div>
          <div className="p-2 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <div className="text-[10px] text-[var(--text-muted)]">f_i (Hz)</div>
            <div className="font-semibold">{currentValues.freqHz.toFixed(2)}</div>
          </div>
        </div>
      </div>

      {/* Parameter Sliders + Visibility Toggles */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[var(--border-hairline)] text-xs">
        <label className="space-y-1">
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Amplitude A</span>
            <span className="font-mono tabular-nums">{amplitude.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0.3}
            max={1.8}
            step={0.1}
            value={amplitude}
            onChange={(e) => setAmplitude(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Frequency f</span>
            <span className="font-mono tabular-nums">{frequencyHz.toFixed(2)} Hz</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={4.0}
            step={0.25}
            value={frequencyHz}
            onChange={(e) => setFrequencyHz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Initial phase φ₀</span>
            <span className="font-mono tabular-nums">{phase0Deg}°</span>
          </div>
          <input
            type="range"
            min={-180}
            max={180}
            step={15}
            value={phase0Deg}
            onChange={(e) => setPhase0Deg(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)] block">Direction</span>
            <select
              value={rotationDir}
              onChange={(e) => setRotationDir(Number(e.target.value) as 1 | -1)}
              className="w-full px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
            >
              <option value={1}>+f (CCW)</option>
              <option value={-1}>−f (CW)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[var(--text-secondary)] block">Speed</span>
            <select
              value={speedMult}
              onChange={(e) => setSpeedMult(Number(e.target.value))}
              className="w-full px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
            >
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
            </select>
          </label>
        </div>

        {(mode === 'var-amp' || mode === 'combined') && (
          <>
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)] block">Amplitude envelope</span>
              <select
                value={envelopeKind}
                onChange={(e) => setEnvelopeKind(e.target.value as AmplitudeEnvelopeKind)}
                className="w-full px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
              >
                <option value="constant">Constant</option>
                <option value="sine-env">Sinusoidal envelope</option>
                <option value="ramp">Linear ramp</option>
                <option value="exp-decay">Exponential decay</option>
                <option value="gaussian">Gaussian envelope</option>
                <option value="custom-am">Custom AM (1+μ cos)</option>
              </select>
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Envelope depth μ</span>
                <span className="font-mono tabular-nums">{envelopeDepth.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.3}
                step={0.1}
                value={envelopeDepth}
                onChange={(e) => setEnvelopeDepth(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </>
        )}

        {(mode === 'var-freq' || mode === 'combined') && (
          <>
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)] block">Frequency law</span>
              <select
                value={freqProfile}
                onChange={(e) => setFreqProfile(e.target.value as FreqProfileKind)}
                className="w-full px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
              >
                <option value="constant">Constant ω</option>
                <option value="increasing">Increasing ω(t)</option>
                <option value="decreasing">Decreasing ω(t)</option>
                <option value="linear-chirp">Linear chirp</option>
                <option value="fm-sine">FM sinusoidal</option>
              </select>
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Freq span Δf</span>
                <span className="font-mono tabular-nums">{freqSpanHz.toFixed(1)} Hz</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={5.0}
                step={0.25}
                value={freqSpanHz}
                onChange={(e) => setFreqSpanHz(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </>
        )}

        {mode === 'var-phase' && (
          <>
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)] block">Phase experiment</span>
              <select
                value={phaseProfile}
                onChange={(e) => setPhaseProfile(e.target.value as PhaseProfileKind)}
                className="w-full px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
              >
                <option value="initial">Initial angle φ₀</option>
                <option value="const-offset">Constant phase offset</option>
                <option value="pm-sine">Sinusoidal PM</option>
                <option value="phase-reversal">180° Phase reversal</option>
                <option value="negative-freq">Negative frequency (−f)</option>
              </select>
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">
                  {phaseProfile === 'const-offset' ? 'Offset Δφ' : 'Phase swing kp'}
                </span>
                <span className="font-mono tabular-nums">
                  {phaseProfile === 'const-offset'
                    ? `${constPhaseOffsetDeg}°`
                    : `${phaseSwingRad.toFixed(2)} rad`}
                </span>
              </div>
              {phaseProfile === 'const-offset' ? (
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={15}
                  value={constPhaseOffsetDeg}
                  onChange={(e) => setConstPhaseOffsetDeg(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              ) : (
                <input
                  type="range"
                  min={0.2}
                  max={3.5}
                  step={0.1}
                  value={phaseSwingRad}
                  onChange={(e) => setPhaseSwingRad(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              )}
            </label>
          </>
        )}

        {mode === 'multi-phasor' && (
          <div className="lg:col-span-2 p-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] space-y-1.5">
            <div className="font-medium">Phasor components summed (z = z₁ + z₂ + z₃)</div>
            <div className="grid grid-cols-3 gap-2">
              {multiPhasors.map((p, idx) => (
                <div key={idx} className="space-y-1 font-mono text-[11px]">
                  <div>z{idx + 1}: A={p.amp.toFixed(2)}, f={p.freqHz.toFixed(1)}Hz</div>
                  <input
                    type="range"
                    min={0}
                    max={1.2}
                    step={0.1}
                    value={p.amp}
                    onChange={(e) => {
                      const next = [...multiPhasors];
                      next[idx] = { ...p, amp: Number(e.target.value) };
                      setMultiPhasors(next);
                    }}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="lg:col-span-2 grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Cycles</span>
              <span className="font-mono tabular-nums">{cycles}</span>
            </div>
            <input
              type="range"
              min={1}
              max={6}
              step={1}
              value={cycles}
              onChange={(e) => setCycles(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
          <label className="space-y-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Trail length</span>
              <span className="font-mono tabular-nums">{Math.round(trailFraction * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1.0}
              step={0.1}
              value={trailFraction}
              onChange={(e) => setTrailFraction(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      {/* Layer visibility checkboxes */}
      <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
        {[
          { label: 'Projections', checked: showProjections, set: setShowProjections },
          { label: 'Vector', checked: showVector, set: setShowVector },
          { label: 'Unit circle', checked: showUnitCircle, set: setShowUnitCircle },
          { label: 'Trajectory', checked: showTrajectory, set: setShowTrajectory },
          { label: 'Angle θ arc', checked: showAngleArc, set: setShowAngleArc },
        ].map((item) => (
          <label key={item.label} className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={item.checked}
              onChange={(e) => item.set(e.target.checked)}
            />
            <span>{item.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
