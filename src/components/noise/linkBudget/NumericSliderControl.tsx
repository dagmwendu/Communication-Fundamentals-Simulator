import type { ReactNode } from 'react';

export interface NumericSliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  decimals?: number;
  onChange: (value: number) => void;
  subLabel?: string;
  extraAction?: ReactNode;
}

export function NumericSliderControl({
  label,
  value,
  min,
  max,
  step,
  unit,
  decimals = 2,
  onChange,
  subLabel,
  extraAction,
}: NumericSliderControlProps) {
  const handleNumericChange = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    onChange(Math.min(max, Math.max(min, parsed)));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <span className="text-[var(--text-secondary)] font-medium">{label}</span>
          {subLabel && (
            <span className="ml-1.5 text-[11px] font-mono text-[var(--text-muted)]">
              {subLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {extraAction}
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={Number(value.toFixed(decimals))}
            onChange={(e) => handleNumericChange(e.target.value)}
            aria-label={`${label} numeric input`}
            className="w-20 px-1.5 py-0.5 text-right text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-600 bg-[var(--bg-surface)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          <span className="text-[11px] font-mono text-[var(--text-muted)] w-10 text-left">
            {unit}
          </span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="w-full accent-[var(--accent-primary)] cursor-pointer"
      />
    </div>
  );
}
