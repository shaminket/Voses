import type { ReactNode } from "react";

interface StudioFaderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue: string;
  minLabel?: string;
  maxLabel?: string;
  onChange: (value: number) => void;
  onReset?: () => void;
  showReset?: boolean;
  icon?: ReactNode;
  disabled?: boolean;
}

export function StudioFader({
  id,
  label,
  value,
  min,
  max,
  step,
  displayValue,
  minLabel,
  maxLabel,
  onChange,
  onReset,
  showReset,
  icon,
  disabled = false,
}: StudioFaderProps) {
  const percent = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  return (
    <div className={`space-y-2 ${disabled ? "opacity-45" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <label
          htmlFor={id}
          className="flex items-center gap-2 text-sm font-medium text-[#D6D3CB]"
        >
          {icon && <span className="text-[#9B9994]">{icon}</span>}
          <span>{label}</span>
        </label>
        <div className="flex items-center gap-3">
          {showReset && onReset && (
            <button
              type="button"
              onClick={onReset}
              className="text-xs text-[#9B9994] hover:text-[#D4A574] transition-colors cursor-pointer whitespace-nowrap"
            >
              Restablecer
            </button>
          )}
          <span className="font-mono text-xs tabular-nums text-[#ECEAE4] min-w-[3.25rem] text-right">
            {displayValue}
          </span>
        </div>
      </div>

      <div className="relative flex items-center">
        <div className="pointer-events-none absolute inset-x-0 h-[3px] rounded-full bg-white/[0.1]" />
        <div
          className="pointer-events-none absolute left-0 h-[3px] rounded-full bg-[#D4A574]"
          style={{ width: `${percent}%` }}
        />
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="studio-slider relative z-10"
        />
      </div>

      {(minLabel || maxLabel) && (
        <div className="flex items-center justify-between text-[11px] text-[#7A7873]">
          <span>{minLabel}</span>
          <span>{maxLabel}</span>
        </div>
      )}
    </div>
  );
}
