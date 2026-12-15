import { useRef, useState } from 'react';
import { Maximize2, Tag, ZoomIn, ZoomOut } from 'lucide-react';
import type { ConventionalAmResult } from '../../../engine/amplitudeModulation';
import type { AmDiagramKind, AmViewMode } from './amDiagramTypes';

export interface AmSchematicCanvasProps {
  kind: AmDiagramKind;
  viewMode: Exclude<AmViewMode, 'analysis'>;
  selectedNodeId: string | null;
  onSelectNode: (id: string) => void;
  simData: ConventionalAmResult;
  carrierHz: number;
  carrierAmpV: number;
  messageFreqHz: number;
  messageAmpV: number;
  modulationIndex: number;
  a1Coeff: number;
  a2Coeff: number;
  a3Coeff: number;
  diodeThresholdV: number;
  rcTimeMs: number;
  loadResistanceOhm: number;
  attenuationDb: number;
  noiseRmsV: number;
}

/* ==================== Electrical Schematic Primitives ==================== */

function GroundSymbol({ x, y }: { x: number; y: number }) {
  return (
    <g stroke="currentColor" strokeWidth={1.6} fill="none">
      <line x1={x} y1={y} x2={x} y2={y + 10} />
      <line x1={x - 10} y1={y + 10} x2={x + 10} y2={y + 10} />
      <line x1={x - 6.5} y1={y + 15} x2={x + 6.5} y2={y + 15} />
      <line x1={x - 3} y1={y + 20} x2={x + 3} y2={y + 20} />
    </g>
  );
}

function AcSourceSymbol({
  cx,
  cy,
  r = 18,
  label,
  sublabel,
  showLabel,
  selected,
  onClick,
  id,
}: {
  cx: number;
  cy: number;
  r?: number;
  label: string;
  sublabel?: string;
  showLabel: boolean;
  selected: boolean;
  onClick: (id: string) => void;
  id: string;
}) {
  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        onClick(id);
      }}
      style={{ cursor: 'pointer' }}
      data-testid={`am-node-${id}`}
    >
      <circle
        cx={cx}
        cy={cy}
        r={r}
        className={
          selected
            ? 'fill-[var(--accent-primary)]/18 stroke-[var(--accent-primary)]'
            : 'fill-[var(--bg-surface)] stroke-[var(--border-strong)] hover:stroke-[var(--accent-primary)]'
        }
        strokeWidth={selected ? 2.4 : 1.7}
      />
      {/* Sine wave inside source */}
      <path
        d={`M ${cx - 10} ${cy} Q ${cx - 5} ${cy - 9}, ${cx} ${cy} T ${cx + 10} ${cy}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
      />
      {showLabel && (
        <>
          <text
            x={cx}
            y={cy - r - 8}
            textAnchor="middle"
            className="fill-[var(--text-primary)] font-semibold"
            fontSize={11}
          >
            {label}
          </text>
          {sublabel && (
            <text
              x={cx + r + 8}
              y={cy - 9}
              textAnchor="start"
              className="fill-[var(--text-muted)] font-mono"
              fontSize={9.5}
              pointerEvents="none"
            >
              {sublabel}
            </text>
          )}
        </>
      )}
    </g>
  );
}

function ResistorH({
  x1,
  x2,
  y,
  label,
  showLabel,
  highlight,
}: {
  x1: number;
  x2: number;
  y: number;
  label?: string;
  showLabel: boolean;
  highlight?: boolean;
}) {
  const mid = (x1 + x2) / 2;
  const hw = 18;
  const d = `M ${x1} ${y} L ${mid - hw} ${y} L ${mid - 12} ${y - 6} L ${mid - 6} ${y + 6} L ${mid} ${y - 6} L ${mid + 6} ${y + 6} L ${mid + 12} ${y - 6} L ${mid + hw} ${y} L ${x2} ${y}`;
  return (
    <g pointerEvents="none" className={highlight ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={highlight ? 2.2 : 1.65} strokeLinejoin="round" />
      {showLabel && label && (
        <text x={mid} y={y - 11} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={10}>
          {label}
        </text>
      )}
    </g>
  );
}

function ResistorV({
  x,
  y1,
  y2,
  label,
  side = 'right',
  showLabel,
  highlight,
}: {
  x: number;
  y1: number;
  y2: number;
  label?: string;
  side?: 'left' | 'right';
  showLabel: boolean;
  highlight?: boolean;
}) {
  const mid = (y1 + y2) / 2;
  const hh = 18;
  const d = `M ${x} ${y1} L ${x} ${mid - hh} L ${x - 6} ${mid - 12} L ${x + 6} ${mid - 6} L ${x - 6} ${mid} L ${x + 6} ${mid + 6} L ${x - 6} ${mid + 12} L ${x} ${mid + hh} L ${x} ${y2}`;
  return (
    <g pointerEvents="none" className={highlight ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={highlight ? 2.2 : 1.65} strokeLinejoin="round" />
      {showLabel && label && (
        <text
          x={side === 'right' ? x + 11 : x - 11}
          y={mid + 4}
          textAnchor={side === 'right' ? 'start' : 'end'}
          className="fill-[var(--text-muted)] font-mono"
          fontSize={10}
        >
          {label}
        </text>
      )}
    </g>
  );
}

function CapacitorV({
  x,
  y1,
  y2,
  label,
  side = 'left',
  showLabel,
  highlight,
}: {
  x: number;
  y1: number;
  y2: number;
  label?: string;
  side?: 'left' | 'right';
  showLabel: boolean;
  highlight?: boolean;
}) {
  const mid = (y1 + y2) / 2;
  return (
    <g pointerEvents="none" className={highlight ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'}>
      <line x1={x} y1={y1} x2={x} y2={mid - 4} stroke="currentColor" strokeWidth={highlight ? 2.2 : 1.65} />
      <line x1={x - 11} y1={mid - 4} x2={x + 11} y2={mid - 4} stroke="currentColor" strokeWidth={highlight ? 2.4 : 2.1} />
      <line x1={x - 11} y1={mid + 4} x2={x + 11} y2={mid + 4} stroke="currentColor" strokeWidth={highlight ? 2.4 : 2.1} />
      <line x1={x} y1={mid + 4} x2={x} y2={y2} stroke="currentColor" strokeWidth={highlight ? 2.2 : 1.65} />
      {showLabel && label && (
        <text
          x={side === 'right' ? x + 15 : x - 15}
          y={mid + 4}
          textAnchor={side === 'right' ? 'start' : 'end'}
          className="fill-[var(--text-muted)] font-mono"
          fontSize={10}
        >
          {label}
        </text>
      )}
    </g>
  );
}

function CapacitorH({
  x1,
  x2,
  y,
  label,
  showLabel,
  highlight,
}: {
  x1: number;
  x2: number;
  y: number;
  label?: string;
  showLabel: boolean;
  highlight?: boolean;
}) {
  const mid = (x1 + x2) / 2;
  return (
    <g pointerEvents="none" className={highlight ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'}>
      <line x1={x1} y1={y} x2={mid - 4} y2={y} stroke="currentColor" strokeWidth={highlight ? 2.2 : 1.65} />
      <line x1={mid - 4} y1={y - 12} x2={mid - 4} y2={y + 12} stroke="currentColor" strokeWidth={highlight ? 2.5 : 2.1} />
      <line x1={mid + 4} y1={y - 12} x2={mid + 4} y2={y + 12} stroke="currentColor" strokeWidth={highlight ? 2.5 : 2.1} />
      <line x1={mid + 4} y1={y} x2={x2} y2={y} stroke="currentColor" strokeWidth={highlight ? 2.2 : 1.65} />
      {showLabel && label && (
        <text x={mid} y={y - 17} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={10}>
          {label}
        </text>
      )}
    </g>
  );
}

function InductorV({
  x,
  y1,
  y2,
  label,
  side = 'left',
  showLabel,
}: {
  x: number;
  y1: number;
  y2: number;
  label?: string;
  side?: 'left' | 'right';
  showLabel: boolean;
}) {
  const mid = (y1 + y2) / 2;
  const start = mid - 20;
  const d = `M ${x} ${y1} L ${x} ${start}
    C ${x + 11} ${start}, ${x + 11} ${start + 10}, ${x} ${start + 10}
    C ${x + 11} ${start + 10}, ${x + 11} ${start + 20}, ${x} ${start + 20}
    C ${x + 11} ${start + 20}, ${x + 11} ${start + 30}, ${x} ${start + 30}
    C ${x + 11} ${start + 30}, ${x + 11} ${start + 40}, ${x} ${start + 40}
    L ${x} ${y2}`;
  return (
    <g pointerEvents="none">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.65} />
      {showLabel && label && (
        <text
          x={side === 'right' ? x + 15 : x - 11}
          y={mid + 4}
          textAnchor={side === 'right' ? 'start' : 'end'}
          className="fill-[var(--text-muted)] font-mono"
          fontSize={10}
        >
          {label}
        </text>
      )}
    </g>
  );
}

function DiodeH({
  x1,
  x2,
  y,
  label,
  sublabel,
  showLabel,
  highlight,
}: {
  x1: number;
  x2: number;
  y: number;
  label?: string;
  sublabel?: string;
  showLabel: boolean;
  highlight?: boolean;
}) {
  const mid = (x1 + x2) / 2;
  return (
    <g pointerEvents="none" className={highlight ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'}>
      <line x1={x1} y1={y} x2={mid - 9} y2={y} stroke="currentColor" strokeWidth={highlight ? 2.2 : 1.7} />
      <polygon
        points={`${mid - 9},${y - 9} ${mid - 9},${y + 9} ${mid + 8},${y}`}
        className={highlight ? 'fill-[var(--accent-primary)] stroke-[var(--accent-primary)]' : 'fill-[var(--accent-primary)]/25 stroke-current'}
        strokeWidth={1.7}
      />
      <line x1={mid + 9} y1={y - 9} x2={mid + 9} y2={y + 9} stroke="currentColor" strokeWidth={2.2} />
      <line x1={mid + 9} y1={y} x2={x2} y2={y} stroke="currentColor" strokeWidth={highlight ? 2.2 : 1.7} />
      {showLabel && label && (
        <text x={mid} y={y - 14} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-semibold" fontSize={10.5}>
          {label}
        </text>
      )}
      {showLabel && sublabel && (
        <text x={mid} y={y + 22} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>
          {sublabel}
        </text>
      )}
    </g>
  );
}

function Wire({
  d,
  active = false,
  dashed = false,
  arrow = false,
}: {
  d: string;
  active?: boolean;
  dashed?: boolean;
  arrow?: boolean;
}) {
  return (
    <path
      d={d}
      fill="none"
      pointerEvents="none"
      className={active ? 'stroke-[var(--accent-primary)]' : 'stroke-[var(--text-secondary)]'}
      strokeWidth={active ? 2.4 : 1.65}
      strokeDasharray={dashed ? '5 3' : undefined}
      markerEnd={arrow ? (active ? 'url(#am-arrow-accent)' : 'url(#am-arrow)') : undefined}
    />
  );
}

function NodeDot({ cx, cy, active }: { cx: number; cy: number; active?: boolean }) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r={active ? 4.2 : 3.2}
      pointerEvents="none"
      className={active ? 'fill-[var(--accent-primary)]' : 'fill-[var(--text-primary)]'}
    />
  );
}

function ClickZone({
  id,
  x,
  y,
  w,
  h,
  label,
  selected,
  warning,
  showLabel,
  onSelect,
}: {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
  selected: boolean;
  warning?: boolean;
  showLabel: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={label || id}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(id);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(id);
        }
      }}
      style={{ cursor: 'pointer', pointerEvents: 'all' }}
      data-testid={`am-node-${id}`}
    >
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={9}
        fill="transparent"
        className={
          selected
            ? 'fill-[var(--accent-primary)]/10 stroke-[var(--accent-primary)]'
            : warning
            ? 'fill-amber-500/8 stroke-amber-500/80 hover:stroke-amber-500'
            : 'stroke-[var(--border-hairline)] hover:stroke-[var(--accent-primary)]/70'
        }
        strokeWidth={selected ? 2.1 : 1.1}
        strokeDasharray={selected ? undefined : '4 3'}
      />
      {showLabel && label && (
        <text
          x={x + w / 2}
          y={y + h + 13}
          textAnchor="middle"
          className={
            selected
              ? 'fill-[var(--accent-primary)] font-semibold'
              : warning
              ? 'fill-amber-700 dark:fill-amber-400 font-medium'
              : 'fill-[var(--text-muted)] font-medium'
          }
          fontSize={10}
        >
          {label}
        </text>
      )}
    </g>
  );
}

function FuncBlock({
  id,
  x,
  y,
  w,
  h,
  title,
  subtitle,
  selected,
  warning,
  onSelect,
}: {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  subtitle?: string;
  selected: boolean;
  warning?: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        onSelect(id);
      }}
      style={{ cursor: 'pointer' }}
      data-testid={`am-node-${id}`}
    >
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={8}
        className={
          selected
            ? 'fill-[var(--accent-primary)]/14 stroke-[var(--accent-primary)]'
            : warning
            ? 'fill-amber-500/10 stroke-amber-500'
            : 'fill-[var(--bg-surface)] stroke-[var(--border-strong)] hover:stroke-[var(--accent-primary)]'
        }
        strokeWidth={selected ? 2.4 : 1.5}
      />
      <text
        x={x + w / 2}
        y={y + (subtitle ? h * 0.43 : h * 0.56)}
        textAnchor="middle"
        className="fill-[var(--text-primary)] font-semibold"
        fontSize={12}
      >
        {title}
      </text>
      {subtitle && (
        <text
          x={x + w / 2}
          y={y + h * 0.72}
          textAnchor="middle"
          className="fill-[var(--text-secondary)] font-mono"
          fontSize={10}
        >
          {subtitle}
        </text>
      )}
    </g>
  );
}

function CircleOp({
  id,
  cx,
  cy,
  r = 22,
  symbol,
  label,
  labelPos = 'bottom',
  selected,
  warning,
  showLabel,
  onSelect,
}: {
  id: string;
  cx: number;
  cy: number;
  r?: number;
  symbol: string;
  label?: string;
  labelPos?: 'top' | 'bottom';
  selected: boolean;
  warning?: boolean;
  showLabel: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        onSelect(id);
      }}
      style={{ cursor: 'pointer' }}
      data-testid={`am-node-${id}`}
    >
      <circle
        cx={cx}
        cy={cy}
        r={r}
        className={
          selected
            ? 'fill-[var(--accent-primary)]/18 stroke-[var(--accent-primary)]'
            : warning
            ? 'fill-amber-500/12 stroke-amber-500'
            : 'fill-[var(--bg-surface)] stroke-[var(--border-strong)] hover:stroke-[var(--accent-primary)]'
        }
        strokeWidth={selected ? 2.4 : 1.7}
      />
      <text x={cx} y={cy + 5.5} textAnchor="middle" className="fill-[var(--text-primary)] font-bold" fontSize={16}>
        {symbol}
      </text>
      {showLabel && label && (
        <text
          x={cx}
          y={labelPos === 'top' ? cy - r - 8 : cy + r + 14}
          textAnchor="middle"
          className="fill-[var(--text-secondary)] font-mono"
          fontSize={10}
        >
          {label}
        </text>
      )}
    </g>
  );
}

export function AmSchematicCanvas({
  kind,
  viewMode,
  selectedNodeId,
  onSelectNode,
  simData,
  carrierHz,
  carrierAmpV,
  messageFreqHz,
  messageAmpV,
  modulationIndex,
  a1Coeff,
  a2Coeff,
  a3Coeff,
  diodeThresholdV,
  rcTimeMs,
  loadResistanceOhm,
}: AmSchematicCanvasProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showLabels, setShowLabels] = useState(true);
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; px: number; py: number }>({
    active: false,
    sx: 0,
    sy: 0,
    px: 0,
    py: 0,
  });

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.sx;
    const dy = e.clientY - dragRef.current.sy;
    if (Math.hypot(dx, dy) < 5) return;
    setPan({
      x: Math.max(-220, Math.min(220, dragRef.current.px + dx / zoom)),
      y: Math.max(-130, Math.min(130, dragRef.current.py + dy / zoom)),
    });
  };
  const onPointerUp = () => {
    dragRef.current.active = false;
  };

  const sel = (id: string) => selectedNodeId === id;
  const activeMu = simData.effectiveMu;
  const overMod = activeMu > 1;
  const rcWarn = simData.rcStatus !== 'optimal';

  const headerNote =
    viewMode === 'functional'
      ? 'Functional Block Diagram'
      : kind === 'tx-square-law'
      ? 'Circuit Schematic (Conceptual Nonlinear Element + RLC Tuned BPF)'
      : kind === 'tx-switching'
      ? 'Circuit Schematic (Half-Wave Series Diode Switch + RLC Tuned BPF)'
      : kind === 'tx-direct'
      ? 'Conceptual Amplitude-Controlled Stage (Ideal Direct AM Equation)'
      : kind === 'rx-envelope'
      ? 'Circuit Schematic (Passive 3-Stage Diode Envelope Detector)'
      : 'Circuit Schematic (Synchronous Product Mixer + LPF + DC Block)';

  return (
    <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] overflow-hidden">
      {/* Diagram Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[var(--text-primary)]">{headerNote}</div>
          <div className="text-[11px] font-normal text-[var(--text-muted)]">
            Click any block or component to inspect · Drag to pan
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
              showLabels
                ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
            title="Show or hide component and wire labels"
          >
            <Tag className="h-3 w-3" aria-hidden="true" />
            <span>Labels</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
            className="p-1 rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Zoom out diagram"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="text-[11px] font-mono tabular-nums px-1 text-[var(--text-muted)]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.65, +(z + 0.15).toFixed(2)))}
            className="p-1 rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Zoom in diagram"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={resetView}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* SVG Viewport */}
      <div className="w-full overflow-hidden select-none text-[var(--text-secondary)]">
        <svg
          viewBox="0 0 860 315"
          className="w-full h-[250px] sm:h-[300px] cursor-grab active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerUp}
        >
          <defs>
            <marker id="am-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
              <path d="M0,0 L7,3.5 L0,7 z" className="fill-[var(--text-secondary)]" />
            </marker>
            <marker id="am-arrow-accent" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
              <path d="M0,0 L7,3.5 L0,7 z" className="fill-[var(--accent-primary)]" />
            </marker>
          </defs>

          <g transform={`translate(${430 + pan.x}, ${157 + pan.y}) scale(${zoom}) translate(-430, -157)`}>
            {/* ================================================================= */}
            {/*                 1A. SQUARE-LAW CIRCUIT SCHEMATIC                  */}
            {/* ================================================================= */}
            {viewMode === 'schematic' && kind === 'tx-square-law' && (
              <g>
                {/* Message & Carrier AC sources + Ground */}
                <AcSourceSymbol id="am-inputs" cx={72} cy={92} label="m(t)" sublabel={`${messageAmpV.toFixed(1)}V`} showLabel={showLabels} selected={sel('am-inputs')} onClick={onSelectNode} />
                <Wire d="M 72 110 L 72 128" />
                <GroundSymbol x={72} y={128} />

                <AcSourceSymbol id="am-inputs" cx={72} cy={222} label="c(t)" sublabel={`${carrierAmpV.toFixed(1)}V`} showLabel={showLabels} selected={sel('am-inputs')} onClick={onSelectNode} />
                <Wire d="M 72 240 L 72 256" />
                <GroundSymbol x={72} y={256} />

                {/* Resistive Summing Network (clickable am-adder) */}
                <ClickZone
                  id="am-adder"
                  x={128}
                  y={64}
                  w={140}
                  h={182}
                  label="Resistive Summer"
                  selected={sel('am-adder')}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />
                <Wire d="M 90 92 L 138 92" active={sel('am-inputs') || sel('am-adder')} />
                <ResistorH x1={138} x2={220} y={92} label="Ra" showLabel={showLabels} highlight={sel('am-adder')} />
                <Wire d="M 90 222 L 138 222" active={sel('am-inputs') || sel('am-adder')} />
                <ResistorH x1={138} x2={220} y={222} label="Rb" showLabel={showLabels} highlight={sel('am-adder')} />
                <Wire d="M 220 92 L 240 92 L 240 222 L 220 222" active={sel('am-adder')} />
                <NodeDot cx={240} cy={156} active={sel('am-adder') || sel('am-nonlinear')} />
                <Wire d="M 240 156 L 316 156" active={sel('am-adder') || sel('am-nonlinear')} arrow />
                {showLabels && (
                  <text x={282} y={145} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-medium" fontSize={10}>
                    vi(t)
                  </text>
                )}

                {/* Conceptual Nonlinear Square-Law Element (Diode/FET Bias Stage) */}
                <ClickZone
                  id="am-nonlinear"
                  x={322}
                  y={74}
                  w={176}
                  h={174}
                  label={simData.isCubicActive ? 'Cubic NL (a3≠0)' : 'Square-Law NL (a3=0)'}
                  selected={sel('am-nonlinear')}
                  warning={simData.hasSpectralOverlap || simData.isCubicActive}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />
                {/* V_bias note + Diode/transistor curved-char box */}
                <g pointerEvents="none">
                  <line x1={322} y1={156} x2={352} y2={156} stroke="currentColor" strokeWidth={1.7} />
                  <rect
                    x={352}
                    y={114}
                    width={116}
                    height={84}
                    rx={6}
                    className={
                      sel('am-nonlinear')
                        ? 'fill-[var(--accent-primary)]/12 stroke-[var(--accent-primary)]'
                        : 'fill-[var(--bg-surface)] stroke-[var(--border-strong)]'
                    }
                    strokeWidth={sel('am-nonlinear') ? 2.2 : 1.6}
                  />
                  {/* Mini diode curve icon inside NL device */}
                  <path
                    d="M 372 178 Q 408 176, 444 128"
                    fill="none"
                    className="stroke-[var(--accent-primary)]"
                    strokeWidth={2.2}
                  />
                  <line x1={370} y1={178} x2={448} y2={178} className="stroke-[var(--border-strong)]" strokeWidth={1} />
                  {showLabels && (
                    <>
                      <text x={410} y={102} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-semibold" fontSize={10}>
                        a1={a1Coeff.toFixed(1)}, a2={a2Coeff.toFixed(2)}{simData.isCubicActive ? `, a3=${a3Coeff.toFixed(2)}` : ''}
                      </text>
                      <text x={410} y={192} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={9}>
                        NL Bias Device
                      </text>
                    </>
                  )}
                </g>
                <Wire d="M 410 198 L 410 218" />
                <GroundSymbol x={410} y={218} />
                <Wire d="M 468 156 L 552 156" active={sel('am-nonlinear') || sel('am-bpf')} arrow />
                {showLabels && (
                  <text x={516} y={145} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-medium" fontSize={10}>
                    vo(t)
                  </text>
                )}

                {/* Parallel RLC Tuned Bandpass Filter @ fc */}
                <ClickZone
                  id="am-bpf"
                  x={558}
                  y={74}
                  w={198}
                  h={174}
                  label={`BPF @ ${carrierHz} Hz`}
                  selected={sel('am-bpf')}
                  warning={overMod}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />
                <Wire d="M 558 156 L 774 156" active={sel('am-bpf')} />
                {/* Series coupling cap into tank */}
                <CapacitorH x1={558} x2={600} y={156} label="Cc" showLabel={showLabels} highlight={sel('am-bpf')} />
                <NodeDot cx={622} cy={156} active={sel('am-bpf')} />
                <InductorV x={622} y1={156} y2={224} label="L" side="left" showLabel={showLabels} />
                <GroundSymbol x={622} y={224} />
                <NodeDot cx={676} cy={156} active={sel('am-bpf')} />
                <CapacitorV x={676} y1={156} y2={224} label="C" side="right" showLabel={showLabels} highlight={sel('am-bpf')} />
                <GroundSymbol x={676} y={224} />
                <NodeDot cx={728} cy={156} active={sel('am-bpf')} />
                <ResistorV x={728} y1={156} y2={224} label={`R=${loadResistanceOhm}Ω`} side="right" showLabel={showLabels} highlight={sel('am-bpf')} />
                <GroundSymbol x={728} y={224} />
                {showLabels && (
                  <text x={657} y={102} textAnchor="middle" className="fill-[var(--text-secondary)] font-mono" fontSize={10}>
                    BW = {simData.bpfBandwidthHz.toFixed(0)} Hz (4th-ord)
                  </text>
                )}

                {/* Output terminal */}
                <circle cx={782} cy={156} r={5} className="fill-[var(--bg-surface)] stroke-[var(--accent-primary)]" strokeWidth={2.2} />
                {showLabels && (
                  <text x={796} y={152} textAnchor="start" className="fill-[var(--accent-primary)] font-mono font-semibold" fontSize={11}>
                    s_AM(t)
                  </text>
                )}
                {showLabels && (
                  <text x={796} y={168} textAnchor="start" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>
                    μ = {activeMu.toFixed(2)}
                  </text>
                )}
              </g>
            )}

            {/* ================================================================= */}
            {/*                 1B. SWITCHING CIRCUIT SCHEMATIC                   */}
            {/* ================================================================= */}
            {viewMode === 'schematic' && kind === 'tx-switching' && (
              <g>
                <AcSourceSymbol id="am-inputs" cx={72} cy={92} label="m(t)" sublabel={`${messageAmpV.toFixed(1)}V`} showLabel={showLabels} selected={sel('am-inputs')} onClick={onSelectNode} />
                <Wire d="M 72 110 L 72 128" />
                <GroundSymbol x={72} y={128} />

                <AcSourceSymbol id="am-inputs" cx={72} cy={222} label="c(t)" sublabel={`Ac=${carrierAmpV.toFixed(1)}V`} showLabel={showLabels} selected={sel('am-inputs')} onClick={onSelectNode} />
                <Wire d="M 72 240 L 72 256" />
                <GroundSymbol x={72} y={256} />

                {/* Linear Summer */}
                <ClickZone id="am-adder" x={128} y={64} w={138} h={182} label="Summer (Ac ≫ |m|)" selected={sel('am-adder')} warning={carrierAmpV < messageAmpV * 1.4} showLabel={showLabels} onSelect={onSelectNode} />
                <Wire d="M 90 92 L 138 92" active={sel('am-inputs') || sel('am-adder')} />
                <ResistorH x1={138} x2={218} y={92} label="R1" showLabel={showLabels} highlight={sel('am-adder')} />
                <Wire d="M 90 222 L 138 222" active={sel('am-inputs') || sel('am-adder')} />
                <ResistorH x1={138} x2={218} y={222} label="R2" showLabel={showLabels} highlight={sel('am-adder')} />
                <Wire d="M 218 92 L 238 92 L 238 222 L 218 222" active={sel('am-adder')} />
                <NodeDot cx={238} cy={156} active={sel('am-adder') || sel('am-switch')} />
                <Wire d="M 238 156 L 316 156" active={sel('am-adder') || sel('am-switch')} arrow />
                {showLabels && (
                  <text x={280} y={145} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-medium" fontSize={10}>
                    v1(t)
                  </text>
                )}

                {/* Half-Wave Series Diode Switch (NOT DSB-SC ring!) */}
                <ClickZone id="am-switch" x={322} y={74} w={180} h={174} label={`Half-Wave Diode (D=${(simData.switchingDutyCycle * 100).toFixed(0)}%)`} selected={sel('am-switch')} showLabel={showLabels} onSelect={onSelectNode} />
                <DiodeH
                  x1={328}
                  x2={446}
                  y={156}
                  label="D (Switch)"
                  sublabel={`Vγ = ${diodeThresholdV.toFixed(2)} V`}
                  showLabel={showLabels}
                  highlight={sel('am-switch')}
                />
                <NodeDot cx={466} cy={156} active={sel('am-switch')} />
                <Wire d="M 446 156 L 466 156" active={sel('am-switch')} />
                <ResistorV x={466} y1={156} y2={224} label="Rs" side="right" showLabel={showLabels} highlight={sel('am-switch')} />
                <GroundSymbol x={466} y={224} />
                {showLabels && (
                  <text x={410} y={98} textAnchor="middle" className="fill-[var(--text-secondary)] font-mono" fontSize={9.5}>
                    v2 = max(0, v1 − Vγ)
                  </text>
                )}
                <Wire d="M 466 156 L 552 156" active={sel('am-switch') || sel('am-bpf')} arrow />
                {showLabels && (
                  <text x={516} y={145} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-medium" fontSize={10}>
                    v2(t)
                  </text>
                )}

                {/* Tuned LC Bandpass Filter */}
                <ClickZone id="am-bpf" x={558} y={74} w={198} h={174} label={`BPF @ ${carrierHz} Hz (kills 3fc, 5fc)`} selected={sel('am-bpf')} warning={overMod} showLabel={showLabels} onSelect={onSelectNode} />
                <Wire d="M 558 156 L 774 156" active={sel('am-bpf')} />
                <CapacitorH x1={558} x2={600} y={156} label="Cc" showLabel={showLabels} highlight={sel('am-bpf')} />
                <NodeDot cx={622} cy={156} active={sel('am-bpf')} />
                <InductorV x={622} y1={156} y2={224} label="L" side="left" showLabel={showLabels} />
                <GroundSymbol x={622} y={224} />
                <NodeDot cx={676} cy={156} active={sel('am-bpf')} />
                <CapacitorV x={676} y1={156} y2={224} label="C" side="right" showLabel={showLabels} highlight={sel('am-bpf')} />
                <GroundSymbol x={676} y={224} />
                <NodeDot cx={728} cy={156} active={sel('am-bpf')} />
                <ResistorV x={728} y1={156} y2={224} label={`R=${loadResistanceOhm}Ω`} side="right" showLabel={showLabels} highlight={sel('am-bpf')} />
                <GroundSymbol x={728} y={224} />
                {showLabels && (
                  <text x={657} y={102} textAnchor="middle" className="fill-[var(--text-secondary)] font-mono" fontSize={10}>
                    BW = {simData.bpfBandwidthHz.toFixed(0)} Hz
                  </text>
                )}

                <circle cx={782} cy={156} r={5} className="fill-[var(--bg-surface)] stroke-[var(--accent-primary)]" strokeWidth={2.2} />
                {showLabels && (
                  <>
                    <text x={796} y={152} textAnchor="start" className="fill-[var(--accent-primary)] font-mono font-semibold" fontSize={11}>
                      s_AM(t)
                    </text>
                    <text x={796} y={168} textAnchor="start" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>
                      μ = {activeMu.toFixed(2)}
                    </text>
                  </>
                )}
              </g>
            )}

            {/* ================================================================= */}
            {/*            1C. DIRECT AM CONCEPTUAL SCHEMATIC STAGE               */}
            {/* ================================================================= */}
            {viewMode === 'schematic' && kind === 'tx-direct' && (
              <g>
                <AcSourceSymbol id="am-inputs" cx={82} cy={92} label="m_n(t)" sublabel="norm." showLabel={showLabels} selected={sel('am-inputs')} onClick={onSelectNode} />
                <Wire d="M 82 110 L 82 128" />
                <GroundSymbol x={82} y={128} />

                <AcSourceSymbol id="am-inputs" cx={82} cy={222} label="cos(2πfct)" sublabel={`${carrierHz} Hz`} showLabel={showLabels} selected={sel('am-inputs')} onClick={onSelectNode} />
                <Wire d="M 82 240 L 82 256" />
                <GroundSymbol x={82} y={256} />

                {/* Gain mu + DC Offset (+1) */}
                <Wire d="M 100 92 L 178 92" active={sel('am-inputs') || sel('am-bpf')} arrow />
                <FuncBlock
                  id="am-bpf"
                  x={184}
                  y={64}
                  w={124}
                  h={56}
                  title="Depth Gain μ"
                  subtitle={`× ${modulationIndex.toFixed(2)}`}
                  selected={sel('am-bpf')}
                  warning={overMod}
                  onSelect={onSelectNode}
                />
                <Wire d="M 308 92 L 366 92" active={sel('am-bpf')} arrow />

                <CircleOp
                  id="am-bpf"
                  cx={394}
                  cy={92}
                  symbol="+"
                  label="DC Bias +1"
                  labelPos="top"
                  selected={sel('am-bpf')}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />
                <Wire d="M 394 146 L 394 118" active={sel('am-bpf')} arrow />
                {showLabels && (
                  <text x={394} y={160} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-semibold" fontSize={10.5}>
                    +1 (Carrier Ref)
                  </text>
                )}

                {/* Controlled Carrier-Amplitude Multiplier */}
                <Wire d="M 416 92 L 510 92 L 510 132" active={sel('am-bpf')} arrow />
                <Wire d="M 100 222 L 510 222 L 510 184" active={sel('am-inputs') || sel('am-bpf')} arrow />
                <CircleOp
                  id="am-bpf"
                  cx={510}
                  cy={158}
                  r={26}
                  symbol="×"
                  label={`Ac = ${carrierAmpV.toFixed(2)} V`}
                  selected={sel('am-bpf')}
                  warning={overMod}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />

                <Wire d="M 536 158 L 626 158" active={sel('am-bpf')} arrow />
                <FuncBlock
                  id="am-bpf"
                  x={632}
                  y={122}
                  w={178}
                  h={72}
                  title="AM Output s_AM(t)"
                  subtitle={`Ac[1+μm_n]cos · η=${simData.efficiencyPct.toFixed(1)}%`}
                  selected={sel('am-bpf')}
                  warning={overMod}
                  onSelect={onSelectNode}
                />
                {showLabels && (
                  <text x={450} y={286} textAnchor="middle" className="fill-[var(--text-muted)] italic" fontSize={10}>
                    Conceptual mathematical amplitude-controlled stage (ideal equation model)
                  </text>
                )}
              </g>
            )}

            {/* ================================================================= */}
            {/*            2A. DIODE ENVELOPE DETECTOR CIRCUIT SCHEMATIC          */}
            {/* ================================================================= */}
            {viewMode === 'schematic' && kind === 'rx-envelope' && (
              <g>
                {/* Input terminal r(t) */}
                <AcSourceSymbol id="am-ch" cx={68} cy={146} label="r(t)" sublabel="Rx BPF" showLabel={showLabels} selected={sel('am-ch')} onClick={onSelectNode} />
                <Wire d="M 68 164 L 68 232" />
                <GroundSymbol x={68} y={232} />
                <Wire d="M 86 146 L 146 146" active={sel('am-ch') || sel('am-rect')} arrow />

                {/* Stage 1: Series Diode Rectifier D1 */}
                <ClickZone
                  id="am-rect"
                  x={150}
                  y={76}
                  w={150}
                  h={128}
                  label="1. Diode Rectifier"
                  selected={sel('am-rect')}
                  warning={overMod}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />
                <DiodeH
                  x1={154}
                  x2={294}
                  y={146}
                  label="D1 (Ideal)"
                  sublabel="max(0, r)"
                  showLabel={showLabels}
                  highlight={sel('am-rect')}
                />
                <NodeDot cx={302} cy={146} active={sel('am-rect') || sel('am-rc')} />
                <Wire d="M 294 146 L 348 146" active={sel('am-rect') || sel('am-rc')} />
                {showLabels && (
                  <text x={324} y={134} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-medium" fontSize={10}>
                    v_rect
                  </text>
                )}

                {/* Stage 2: Parallel RC Peak-Tracking Filter (C1 || R1 to GND) */}
                <ClickZone
                  id="am-rc"
                  x={350}
                  y={76}
                  w={188}
                  h={174}
                  label={`2. RC Filter (${rcTimeMs.toFixed(2)} ms)`}
                  selected={sel('am-rc')}
                  warning={rcWarn}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />
                <Wire d="M 348 146 L 538 146" active={sel('am-rc')} />
                <NodeDot cx={404} cy={146} active={sel('am-rc')} />
                <CapacitorV x={404} y1={146} y2={224} label="C1" side="left" showLabel={showLabels} highlight={sel('am-rc')} />
                <GroundSymbol x={404} y={224} />
                <NodeDot cx={492} cy={146} active={sel('am-rc')} />
                <ResistorV x={492} y1={146} y2={224} label="R1" side="right" showLabel={showLabels} highlight={sel('am-rc')} />
                <GroundSymbol x={492} y={224} />
                {showLabels && (
                  <text
                    x={448}
                    y={98}
                    textAnchor="middle"
                    className={rcWarn ? 'fill-amber-700 dark:fill-amber-400 font-mono font-semibold' : 'fill-emerald-700 dark:fill-emerald-400 font-mono font-semibold'}
                    fontSize={10}
                  >
                    {simData.rcStatus === 'optimal' ? 'Optimal τ=RC' : simData.rcStatus === 'too-fast' ? 'Ripple (τ low)' : 'Diag. clip (τ high)'}
                  </text>
                )}

                <Wire d="M 538 146 L 584 146" active={sel('am-rc') || sel('am-out')} />
                {showLabels && (
                  <text x={560} y={134} textAnchor="middle" className="fill-[var(--text-primary)] font-mono font-medium" fontSize={10}>
                    v_RC
                  </text>
                )}

                {/* Stage 3: Series DC-Blocking Capacitor Cb + Load RL */}
                <ClickZone
                  id="am-out"
                  x={586}
                  y={76}
                  w={176}
                  h={174}
                  label="3. DC Block + Audio Out"
                  selected={sel('am-out')}
                  warning={overMod}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />
                <CapacitorH x1={586} x2={682} y={146} label="Cb (DC Block)" showLabel={showLabels} highlight={sel('am-out')} />
                <NodeDot cx={724} cy={146} active={sel('am-out')} />
                <Wire d="M 682 146 L 774 146" active={sel('am-out')} />
                <ResistorV x={724} y1={146} y2={224} label={`RL=${loadResistanceOhm}Ω`} side="right" showLabel={showLabels} highlight={sel('am-out')} />
                <GroundSymbol x={724} y={224} />

                {/* Output terminal m^(t) */}
                <circle cx={782} cy={146} r={5} className="fill-[var(--bg-surface)] stroke-[var(--accent-primary)]" strokeWidth={2.2} />
                {showLabels && (
                  <>
                    <text x={796} y={142} textAnchor="start" className="fill-[var(--accent-primary)] font-mono font-semibold" fontSize={11.5}>
                      m̂(t)
                    </text>
                    <text x={796} y={158} textAnchor="start" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>
                      Zero-mean
                    </text>
                  </>
                )}
              </g>
            )}

            {/* ================================================================= */}
            {/*            2B. COHERENT (SYNCHRONOUS) DETECTOR SCHEMATIC          */}
            {/* ================================================================= */}
            {viewMode === 'schematic' && kind === 'rx-coherent' && (
              <g>
                <AcSourceSymbol id="am-ch" cx={72} cy={92} label="r(t)" sublabel="Rx BPF" showLabel={showLabels} selected={sel('am-ch')} onClick={onSelectNode} />
                <Wire d="M 72 110 L 72 128" />
                <GroundSymbol x={72} y={128} />

                <AcSourceSymbol id="coh-lo" cx={72} cy={222} label="Local Osc." sublabel={`2cos(2π·${carrierHz}t)`} showLabel={showLabels} selected={sel('coh-lo')} onClick={onSelectNode} />
                <Wire d="M 72 240 L 72 256" />
                <GroundSymbol x={72} y={256} />

                <Wire d="M 90 92 L 244 92 L 244 132" active={sel('am-ch') || sel('coh-mix')} arrow />
                <Wire d="M 90 222 L 244 222 L 244 184" active={sel('coh-lo') || sel('coh-mix')} arrow />
                <CircleOp
                  id="coh-mix"
                  cx={244}
                  cy={158}
                  r={26}
                  symbol="×"
                  label="Product Mixer"
                  selected={sel('coh-mix')}
                  showLabel={showLabels}
                  onSelect={onSelectNode}
                />
                <Wire d="M 270 158 L 352 158" active={sel('coh-mix') || sel('coh-out')} arrow />

                {/* LPF + DC-Blocking Cap */}
                <ClickZone id="coh-out" x={356} y={76} w={394} h={172} label="LPF (kills 2fc) + DC Block → m̂_coh(t)" selected={sel('coh-out')} showLabel={showLabels} onSelect={onSelectNode} />
                <FuncBlock
                  id="coh-out"
                  x={370}
                  y={124}
                  w={144}
                  h={68}
                  title="Baseband LPF"
                  subtitle="4th-ord Butterworth"
                  selected={sel('coh-out')}
                  onSelect={onSelectNode}
                />
                <Wire d="M 514 158 L 570 158" active={sel('coh-out')} />
                <CapacitorH x1={570} x2={654} y={158} label="Cb (DC Block)" showLabel={showLabels} highlight={sel('coh-out')} />
                <NodeDot cx={698} cy={158} active={sel('coh-out')} />
                <Wire d="M 654 158 L 768 158" active={sel('coh-out')} />
                <ResistorV x={698} y1={158} y2={224} label={`RL=${loadResistanceOhm}Ω`} side="right" showLabel={showLabels} highlight={sel('coh-out')} />
                <GroundSymbol x={698} y={224} />
                <circle cx={776} cy={158} r={5} className="fill-[var(--bg-surface)] stroke-[var(--accent-primary)]" strokeWidth={2.2} />
                {showLabels && (
                  <text x={788} y={162} textAnchor="start" className="fill-[var(--accent-primary)] font-mono font-semibold" fontSize={11}>
                    m̂_coh(t)
                  </text>
                )}
              </g>
            )}

            {/* ================================================================= */}
            {/*                 FUNCTIONAL BLOCK DIAGRAMS (ALL 5)                 */}
            {/* ================================================================= */}
            {viewMode === 'functional' && kind === 'tx-square-law' && (
              <g>
                <FuncBlock id="am-inputs" x={30} y={56} w={150} h={60} title="Message Source" subtitle={`m(t) · ${messageFreqHz} Hz`} selected={sel('am-inputs')} onSelect={onSelectNode} />
                <FuncBlock id="am-inputs" x={30} y={196} w={150} h={60} title="RF Carrier Osc." subtitle={`Ac=${carrierAmpV.toFixed(1)}V @ ${carrierHz}Hz`} selected={sel('am-inputs')} onSelect={onSelectNode} />
                <Wire d="M 180 86 L 266 86 L 266 132" active={sel('am-inputs') || sel('am-adder')} arrow />
                <Wire d="M 180 226 L 266 226 L 266 184" active={sel('am-inputs') || sel('am-adder')} arrow />
                <CircleOp id="am-adder" cx={266} cy={158} r={24} symbol="Σ" label="Linear Adder" selected={sel('am-adder')} showLabel={showLabels} onSelect={onSelectNode} />
                <Wire d="M 290 158 L 352 158" active={sel('am-adder') || sel('am-nonlinear')} arrow />
                <FuncBlock
                  id="am-nonlinear"
                  x={358}
                  y={120}
                  w={198}
                  h={76}
                  title={simData.isCubicActive ? 'Cubic Nonlinear Device' : 'Square-Law Device'}
                  subtitle={simData.isCubicActive ? 'vo = a1·vi + a2·vi² + a3·vi³' : 'vo = a1·vi + a2·vi²'}
                  selected={sel('am-nonlinear')}
                  warning={simData.hasSpectralOverlap || simData.isCubicActive}
                  onSelect={onSelectNode}
                />
                <Wire d="M 556 158 L 620 158" active={sel('am-nonlinear') || sel('am-bpf')} arrow />
                <FuncBlock
                  id="am-bpf"
                  x={626}
                  y={120}
                  w={198}
                  h={76}
                  title={`Bandpass Filter (${carrierHz} Hz)`}
                  subtitle={`BT=2W · μ=${activeMu.toFixed(2)}`}
                  selected={sel('am-bpf')}
                  warning={overMod}
                  onSelect={onSelectNode}
                />
                {showLabels && (
                  <>
                    <text x={321} y={146} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={10}>vi(t)</text>
                    <text x={588} y={146} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={10}>vo(t)</text>
                    <text x={725} y={222} textAnchor="middle" className="fill-[var(--accent-primary)] font-mono font-medium" fontSize={10}>
                      Strips m, m², 2fc{simData.isCubicActive ? ', 3fc' : ''} → s_AM(t)
                    </text>
                  </>
                )}
              </g>
            )}

            {viewMode === 'functional' && kind === 'tx-switching' && (
              <g>
                <FuncBlock id="am-inputs" x={30} y={56} w={150} h={60} title="Message Source" subtitle={`m(t) · ${messageAmpV.toFixed(1)} V`} selected={sel('am-inputs')} onSelect={onSelectNode} />
                <FuncBlock id="am-inputs" x={30} y={196} w={150} h={60} title="Large Carrier Osc." subtitle={`Ac=${carrierAmpV.toFixed(1)}V @ ${carrierHz}Hz`} selected={sel('am-inputs')} onSelect={onSelectNode} />
                <Wire d="M 180 86 L 266 86 L 266 132" active={sel('am-inputs') || sel('am-adder')} arrow />
                <Wire d="M 180 226 L 266 226 L 266 184" active={sel('am-inputs') || sel('am-adder')} arrow />
                <CircleOp id="am-adder" cx={266} cy={158} r={24} symbol="Σ" label="v1 = m + Ac cos" selected={sel('am-adder')} warning={carrierAmpV < messageAmpV * 1.4} showLabel={showLabels} onSelect={onSelectNode} />
                <Wire d="M 290 158 L 352 158" active={sel('am-adder') || sel('am-switch')} arrow />
                <FuncBlock
                  id="am-switch"
                  x={358}
                  y={120}
                  w={198}
                  h={76}
                  title="Diode Switching Stage"
                  subtitle={`p(t) D=${(simData.switchingDutyCycle * 100).toFixed(0)}% · Vγ=${diodeThresholdV.toFixed(2)}V`}
                  selected={sel('am-switch')}
                  onSelect={onSelectNode}
                />
                <Wire d="M 556 158 L 620 158" active={sel('am-switch') || sel('am-bpf')} arrow />
                <FuncBlock
                  id="am-bpf"
                  x={626}
                  y={120}
                  w={198}
                  h={76}
                  title={`Bandpass Filter (${carrierHz} Hz)`}
                  subtitle={`Selects fc · μ=${activeMu.toFixed(2)}`}
                  selected={sel('am-bpf')}
                  warning={overMod}
                  onSelect={onSelectNode}
                />
                {showLabels && (
                  <>
                    <text x={321} y={146} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={10}>v1(t)</text>
                    <text x={588} y={146} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={10}>v2(t)</text>
                    <text x={725} y={222} textAnchor="middle" className="fill-[var(--accent-primary)] font-mono font-medium" fontSize={10}>
                      Removes 0, 2fc, 3fc, 5fc → s_AM(t)
                    </text>
                  </>
                )}
              </g>
            )}

            {viewMode === 'functional' && kind === 'tx-direct' && (
              <g>
                <FuncBlock id="am-inputs" x={48} y={64} w={170} h={62} title="Message Signal m(t)" subtitle={`Peak ${messageAmpV.toFixed(2)} V · W=${simData.messageBwHz.toFixed(0)}Hz`} selected={sel('am-inputs')} onSelect={onSelectNode} />
                <FuncBlock id="am-inputs" x={48} y={194} w={170} h={62} title="Carrier Oscillator" subtitle={`${carrierAmpV.toFixed(2)} cos(2π·${carrierHz}t)`} selected={sel('am-inputs')} onSelect={onSelectNode} />
                <Wire d="M 218 95 L 308 95" active={sel('am-inputs') || sel('am-bpf')} arrow />
                <FuncBlock
                  id="am-bpf"
                  x={314}
                  y={60}
                  w={206}
                  h={70}
                  title="Amplitude Control Stage"
                  subtitle={`Ac[1 + μ·m_n(t)] · μ=${modulationIndex.toFixed(2)}`}
                  selected={sel('am-bpf')}
                  warning={overMod}
                  onSelect={onSelectNode}
                />
                <Wire d="M 520 95 L 570 95 L 570 156 L 616 156" active={sel('am-bpf')} arrow />
                <Wire d="M 218 225 L 570 225 L 570 176 L 616 176" active={sel('am-inputs') || sel('am-bpf')} arrow />
                <FuncBlock
                  id="am-bpf"
                  x={622}
                  y={128}
                  w={196}
                  h={76}
                  title="Conventional AM Output"
                  subtitle={`s_AM(t) · BT=${simData.transmissionBwHz.toFixed(0)} Hz`}
                  selected={sel('am-bpf')}
                  warning={overMod}
                  onSelect={onSelectNode}
                />
              </g>
            )}

            {viewMode === 'functional' && kind === 'rx-envelope' && (
              <g>
                <FuncBlock id="am-ch" x={20} y={120} w={156} h={74} title="Received AM r(t)" subtitle={`Rx BPF · ${simData.channelSnrDb.toFixed(1)} dB SNR`} selected={sel('am-ch')} onSelect={onSelectNode} />
                <Wire d="M 176 157 L 222 157" active={sel('am-ch') || sel('am-rect')} arrow />
                <FuncBlock id="am-rect" x={228} y={120} w={162} h={74} title="1. Diode Rectifier" subtitle="max(0, r(t))" selected={sel('am-rect')} warning={overMod} onSelect={onSelectNode} />
                <Wire d="M 390 157 L 436 157" active={sel('am-rect') || sel('am-rc')} arrow />
                <FuncBlock id="am-rc" x={442} y={120} w={174} h={74} title="2. RC Peak Tracker" subtitle={`RC=${rcTimeMs.toFixed(2)}ms · ${simData.rcStatus}`} selected={sel('am-rc')} warning={rcWarn} onSelect={onSelectNode} />
                <Wire d="M 616 157 L 662 157" active={sel('am-rc') || sel('am-out')} arrow />
                <FuncBlock id="am-out" x={668} y={120} w={172} h={74} title="3. DC Block → m̂(t)" subtitle={`SINAD ${simData.outputSinadDb.toFixed(1)} dB`} selected={sel('am-out')} warning={overMod} onSelect={onSelectNode} />
                {showLabels && (
                  <>
                    <text x={200} y={145} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>r(t)</text>
                    <text x={414} y={145} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>v_rect</text>
                    <text x={640} y={145} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>v_RC</text>
                  </>
                )}
              </g>
            )}

            {viewMode === 'functional' && kind === 'rx-coherent' && (
              <g>
                <FuncBlock id="am-ch" x={30} y={58} w={164} h={60} title="Received AM r(t)" subtitle={`Rx BPF @ ${carrierHz} Hz`} selected={sel('am-ch')} onSelect={onSelectNode} />
                <FuncBlock id="coh-lo" x={30} y={194} w={164} h={60} title="Coherent LO" subtitle={`2 cos(2π·${carrierHz}t)`} selected={sel('coh-lo')} onSelect={onSelectNode} />
                <Wire d="M 194 88 L 286 88 L 286 132" active={sel('am-ch') || sel('coh-mix')} arrow />
                <Wire d="M 194 224 L 286 224 L 286 184" active={sel('coh-lo') || sel('coh-mix')} arrow />
                <CircleOp id="coh-mix" cx={286} cy={158} r={25} symbol="×" label="Product Mixer" selected={sel('coh-mix')} showLabel={showLabels} onSelect={onSelectNode} />
                <Wire d="M 311 158 L 386 158" active={sel('coh-mix') || sel('coh-out')} arrow />
                <FuncBlock id="coh-out" x={392} y={120} w={194} h={76} title="LPF + DC Block" subtitle="Rejects 2fc & carrier DC" selected={sel('coh-out')} onSelect={onSelectNode} />
                <Wire d="M 586 158 L 638 158" active={sel('coh-out')} arrow />
                <FuncBlock id="coh-out" x={644} y={120} w={184} h={76} title="Recovered m̂_coh(t)" subtitle={`SINAD ${simData.coherentSinadDb.toFixed(1)} dB`} selected={sel('coh-out')} onSelect={onSelectNode} />
              </g>
            )}
          </g>
        </svg>
      </div>
    </div>
  );
}
