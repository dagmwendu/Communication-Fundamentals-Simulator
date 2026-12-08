import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { getPlotPalette } from '../../../constants/palette';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import {
  DEFAULT_EULER_CONFIG,
  evaluateEulerTrajectory,
  type AmplitudeEnvelopeKind,
  type EulerConfig,
  type EulerMode,
  type FreqProfileKind,
} from '../../../engine/eulerLab';

type HelixMode3D = 'const' | 'var-amp' | 'var-freq' | 'var-phase' | 'chirp' | 'am-fm';

const MODE_3D_LIST: Array<{ id: HelixMode3D; label: string; desc: string }> = [
  { id: 'const', label: 'A. Const A & f', desc: 'Uniform radius helix' },
  { id: 'var-amp', label: 'B. Varying A(t)', desc: 'Radial envelope spiral' },
  { id: 'var-freq', label: 'C. Varying f(t)', desc: 'Turn spacing varies' },
  { id: 'var-phase', label: 'D. Varying φ(t)', desc: 'Phase offset & PM' },
  { id: 'chirp', label: 'E. Linear chirp', desc: 'Progressive tight pitch' },
  { id: 'am-fm', label: 'F. AM + FM', desc: 'Radial & pitch coupling' },
];

export function Euler3DHelixCanvas() {
  const theme = useSimulatorStore((s) => s.theme);
  const palette = getPlotPalette(theme);

  const [mode3d, setMode3d] = useState<HelixMode3D>('const');
  const [amplitude, setAmplitude] = useState(1.0);
  const [frequencyHz, setFrequencyHz] = useState(1.5);
  const [phase0Deg, setPhase0Deg] = useState(0);
  const [cycles, setCycles] = useState(3);
  const [envelopeKind, setEnvelopeKind] = useState<AmplitudeEnvelopeKind>('sine-env');
  const [freqSpanHz, setFreqSpanHz] = useState(2.5);

  const [playing, setPlaying] = useState(true);
  const [speedMult, setSpeedMult] = useState(1);
  const [sampleIdx, setSampleIdx] = useState(180);

  // Camera state (yaw/pitch radians, zoom scale, pan X/Y px)
  const [yaw, setYaw] = useState(0.65);
  const [pitch, setPitch] = useState(0.42);
  const [zoom, setZoom] = useState(1.05);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);

  // Synchronized orthographic wall projections
  const [showXY, setShowXY] = useState(true);
  const [showXZ, setShowXZ] = useState(true);
  const [showYZ, setShowYZ] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    mode: 'orbit' | 'pan';
    startX: number;
    startY: number;
    startYaw: number;
    startPitch: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const eulerCfg = useMemo<EulerConfig>(() => {
    let eulerMode: EulerMode = 'const';
    let fProf: FreqProfileKind = 'constant';
    if (mode3d === 'var-amp') eulerMode = 'var-amp';
    else if (mode3d === 'var-freq') {
      eulerMode = 'var-freq';
      fProf = 'fm-sine';
    } else if (mode3d === 'var-phase') {
      eulerMode = 'var-phase';
    } else if (mode3d === 'chirp') {
      eulerMode = 'var-freq';
      fProf = 'linear-chirp';
    } else if (mode3d === 'am-fm') {
      eulerMode = 'combined';
      fProf = 'fm-sine';
    }

    return {
      ...DEFAULT_EULER_CONFIG,
      mode: eulerMode,
      amplitude,
      frequencyHz,
      phase0Deg,
      cycles,
      envelopeKind,
      freqProfile: fProf,
      freqSpanHz,
      phaseProfile: 'pm-sine',
      numSamples: 320,
    };
  }, [mode3d, amplitude, frequencyHz, phase0Deg, cycles, envelopeKind, freqSpanHz]);

  const traj = useMemo(() => evaluateEulerTrajectory(eulerCfg), [eulerCfg]);
  const totalSamples = traj.timeSec.length;
  const activeIdx = Math.max(0, Math.min(totalSamples - 1, sampleIdx));

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const tick = (now: number) => {
      acc += (now - last) * speedMult;
      last = now;
      const steps = Math.floor(acc / 24);
      if (steps > 0) {
        acc -= steps * 24;
        setSampleIdx((i) => (i + steps) % totalSamples);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speedMult, totalSamples]);

  const resetCamera = () => {
    setYaw(0.65);
    setPitch(0.42);
    setZoom(1.05);
    setPanX(0);
    setPanY(0);
  };

  const resetParams = () => {
    setMode3d('const');
    setAmplitude(1.0);
    setFrequencyHz(1.5);
    setPhase0Deg(0);
    setCycles(3);
    setEnvelopeKind('sine-env');
    setFreqSpanHz(2.5);
    setSampleIdx(180);
    setPlaying(true);
  };

  // Interactive 3D projection renderer: H(t) = (X = Re(z), Y = Im(z), Z = t)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 720;
    const cssH = canvas.clientHeight || 400;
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

    // Map model coordinates (x = Re, y = Im, z = normalized time in [-1.6, 1.6]) to 2D perspective camera
    const R = Math.max(1.2, traj.maxRadius);
    const Z_SPAN = 1.65;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const baseScale = Math.min(cssW, cssH) * 0.25 * zoom;
    const cx = cssW / 2 + panX;
    const cy = cssH / 2 + panY;

    const project = (mx: number, my: number, mz: number): { sx: number; sy: number; depth: number } => {
      // Normalized space: Z is longitudinal axis, X is horizontal Re, Y is vertical Im
      const nx = mx / R;
      const ny = my / R;
      const nz = mz; // -Z_SPAN..+Z_SPAN

      // Rotate yaw around Y axis (vertical), then pitch around X axis
      const rx = nz * cosY - nx * sinY;
      const rz1 = nz * sinY + nx * cosY;
      const ry = ny * cosP - rz1 * sinP;
      const rz = ny * sinP + rz1 * cosP;

      const camDist = 5.4;
      const persp = camDist / Math.max(1.5, camDist - rz);
      return {
        sx: cx + rx * baseScale * persp,
        sy: cy - ry * baseScale * persp,
        depth: rz,
      };
    };

    const zNorm = (i: number) => -Z_SPAN + (2 * Z_SPAN * i) / (totalSamples - 1);

    // Draw reference bounding walls for XY, XZ, YZ planes
    const wallLine = (a: [number, number, number], b: [number, number, number], color: string, dash = false) => {
      const p1 = project(a[0], a[1], a[2]);
      const p2 = project(b[0], b[1], b[2]);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      if (dash) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();
      ctx.restore();
    };

    // Coordinate Axes through origin / back planes
    wallLine([-R, 0, -Z_SPAN], [R, 0, -Z_SPAN], palette.axis, true);
    wallLine([0, -R, -Z_SPAN], [0, R, -Z_SPAN], palette.axis, true);
    wallLine([0, 0, -Z_SPAN], [0, 0, Z_SPAN], palette.axis, false);

    // 1. XY Projection (Complex Plane at Z = -Z_SPAN back wall)
    if (showXY) {
      ctx.save();
      ctx.strokeStyle = `${palette.modulated}AA`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i <= activeIdx; i++) {
        const p = project(traj.re[i], traj.im[i], -Z_SPAN);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 2. XZ Projection (Real component vs Time on bottom floor Y = -R)
    if (showXZ) {
      wallLine([-R, -R, -Z_SPAN], [-R, -R, Z_SPAN], palette.grid);
      wallLine([R, -R, -Z_SPAN], [R, -R, Z_SPAN], palette.grid);
      ctx.save();
      ctx.strokeStyle = `${palette.message}CC`;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (let i = 0; i <= activeIdx; i++) {
        const p = project(traj.re[i], -R, zNorm(i));
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. YZ Projection (Imaginary component vs Time on side wall X = -R)
    if (showYZ) {
      wallLine([-R, -R, -Z_SPAN], [-R, R, -Z_SPAN], palette.grid);
      wallLine([-R, -R, Z_SPAN], [-R, R, Z_SPAN], palette.grid);
      ctx.save();
      ctx.strokeStyle = `${palette.recovered}CC`;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (let i = 0; i <= activeIdx; i++) {
        const p = project(-R, traj.im[i], zNorm(i));
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Full faint future helix guide + bright active helix trace
    ctx.save();
    ctx.strokeStyle = `${palette.theory}55`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < totalSamples; i++) {
      const p = project(traj.re[i], traj.im[i], zNorm(i));
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = palette.highlight;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i <= activeIdx; i++) {
      const p = project(traj.re[i], traj.im[i], zNorm(i));
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.stroke();
    ctx.restore();

    // Rotating vector at active time Z = zNorm(activeIdx)
    const zCur = zNorm(activeIdx);
    const pOrigin = project(0, 0, zCur);
    const pTip = project(traj.re[activeIdx], traj.im[activeIdx], zCur);
    ctx.strokeStyle = palette.carrier;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pOrigin.sx, pOrigin.sy);
    ctx.lineTo(pTip.sx, pTip.sy);
    ctx.stroke();

    // Dashed drop lines to active wall projections
    if (showXY) {
      const pXY = project(traj.re[activeIdx], traj.im[activeIdx], -Z_SPAN);
      ctx.save();
      ctx.strokeStyle = palette.modulated;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(pTip.sx, pTip.sy);
      ctx.lineTo(pXY.sx, pXY.sy);
      ctx.stroke();
      ctx.restore();
    }
    if (showXZ) {
      const pXZ = project(traj.re[activeIdx], -R, zCur);
      ctx.save();
      ctx.strokeStyle = palette.message;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(pTip.sx, pTip.sy);
      ctx.lineTo(pXZ.sx, pXZ.sy);
      ctx.stroke();
      ctx.restore();
    }
    if (showYZ) {
      const pYZ = project(-R, traj.im[activeIdx], zCur);
      ctx.save();
      ctx.strokeStyle = palette.recovered;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(pTip.sx, pTip.sy);
      ctx.lineTo(pYZ.sx, pYZ.sy);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = palette.carrier;
    ctx.beginPath();
    ctx.arc(pTip.sx, pTip.sy, 5, 0, Math.PI * 2);
    ctx.fill();

    // Axis endpoint labels
    const pXEnd = project(R * 1.08, 0, -Z_SPAN);
    const pYEnd = project(0, R * 1.08, -Z_SPAN);
    const pZEnd = project(0, 0, Z_SPAN * 1.06);
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = palette.message;
    ctx.fillText('X = Re', pXEnd.sx, pXEnd.sy);
    ctx.fillStyle = palette.recovered;
    ctx.fillText('Y = Im', pYEnd.sx, pYEnd.sy);
    ctx.fillStyle = palette.text;
    ctx.fillText('Z = Time t', pZEnd.sx, pZEnd.sy);

    ctx.restore();
  }, [palette, traj, totalSamples, activeIdx, yaw, pitch, zoom, panX, panY, showXY, showXZ, showYZ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      mode: e.shiftKey || e.button === 2 ? 'pan' : 'orbit',
      startX: e.clientX,
      startY: e.clientY,
      startYaw: yaw,
      startPitch: pitch,
      startPanX: panX,
      startPanY: panY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || !d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.mode === 'pan') {
      setPanX(d.startPanX + dx);
      setPanY(d.startPanY + dy);
    } else {
      setYaw(d.startYaw + dx * 0.008);
      setPitch(Math.max(-1.45, Math.min(1.45, d.startPitch + dy * 0.008)));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="space-y-4">
      <div className="text-xs text-[var(--text-secondary)]">
        H(t) = (A(t)cos φ(t), A(t)sin φ(t), t): X = Real component, Y = Imaginary component, Z = Time. A complex number itself lives in the 2D complex plane—adding time as the geometric Z coordinate turns rotation into a 3D helix. Drag to orbit, Shift+drag to pan, scroll to zoom.
      </div>

      {/* 3D Mode buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
        {MODE_3D_LIST.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode3d(m.id)}
            className={`p-2 text-left rounded-md border transition-colors ${
              mode3d === m.id
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)]'
            }`}
          >
            <div className="text-xs font-semibold">{m.label}</div>
            <div className={`text-[10px] ${mode3d === m.id ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
              {m.desc}
            </div>
          </button>
        ))}
      </div>

      {/* Main 3D Interactive Canvas */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1.5 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            Interactive 3D Complex Exponential Helix
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPlaying((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => setYaw(0.02)}
              className="px-2 py-1 text-[11px] rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              View XY
            </button>
            <button
              type="button"
              onClick={() => {
                setYaw(Math.PI / 2);
                setPitch(0.05);
              }}
              className="px-2 py-1 text-[11px] rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              View XZ (cos)
            </button>
            <button
              type="button"
              onClick={resetCamera}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset camera</span>
            </button>
            <button
              type="button"
              onClick={resetParams}
              className="px-2 py-1 text-[11px] rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
            >
              Reset params
            </button>
          </div>
        </div>
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.max(0.55, Math.min(2.2, z * (e.deltaY < 0 ? 1.1 : 0.91))));
          }}
          className="w-full h-[390px] rounded border border-[var(--border-hairline)] cursor-grab active:cursor-grabbing block touch-none"
        />
      </div>

      {/* Synchronized Projection toggles + Sliders */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showXY} onChange={(e) => setShowXY(e.target.checked)} />
            <span>XY projection (Complex plane)</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showXZ} onChange={(e) => setShowXZ(e.target.checked)} />
            <span>XZ projection (Real vs t)</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showYZ} onChange={(e) => setShowYZ(e.target.checked)} />
            <span>YZ projection (Imag vs t)</span>
          </label>
        </div>
        <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
          t = {traj.timeSec[activeIdx].toFixed(3)} s · Re = {traj.re[activeIdx].toFixed(2)} · Im = {traj.im[activeIdx].toFixed(2)}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <label className="space-y-1">
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Amplitude A</span>
            <span className="font-mono tabular-nums">{amplitude.toFixed(1)}</span>
          </div>
          <input
            type="range"
            min={0.4}
            max={1.8}
            step={0.1}
            value={amplitude}
            onChange={(e) => setAmplitude(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
        <label className="space-y-1">
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Freq f</span>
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
            <span className="text-[var(--text-secondary)]">Phase φ₀</span>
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
          <span className="text-[var(--text-secondary)] block">Envelope</span>
          <select
            value={envelopeKind}
            onChange={(e) => setEnvelopeKind(e.target.value as AmplitudeEnvelopeKind)}
            disabled={mode3d !== 'var-amp' && mode3d !== 'am-fm'}
            className="w-full px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] disabled:opacity-50"
          >
            <option value="sine-env">Sinusoidal</option>
            <option value="exp-decay">Exp decay</option>
            <option value="gaussian">Gaussian</option>
            <option value="ramp">Ramp</option>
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
    </div>
  );
}
