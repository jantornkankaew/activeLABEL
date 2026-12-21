import React, { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import './number-field.css';

interface NumberFieldProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  style?: React.CSSProperties;
}

function roundToStep(n: number, step: number): number {
  const decimals = (String(step).split('.')[1] || '').length;
  return decimals > 0 ? Number(n.toFixed(decimals)) : Math.round(n);
}

export const NumberField: React.FC<NumberFieldProps> = ({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled = false,
  compact = false,
  ariaLabel,
  style,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const clamp = (n: number): number => {
    let next = n;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return roundToStep(next, step);
  };

  const commitDraft = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      const next = clamp(parsed);
      onChange(next);
      setDraft(String(next));
    } else {
      setDraft(String(value));
    }
  };

  const stepBy = (dir: -1 | 1) => {
    if (disabled) return;
    const base = Number.isFinite(value) ? value : 0;
    const next = clamp(base + dir * step);
    onChange(next);
    setDraft(String(next));
  };

  const atMin = min !== undefined && value <= min;
  const atMax = max !== undefined && value >= max;

  return (
    <div
      className={`nf-root ${compact ? 'compact' : ''} ${disabled ? 'disabled' : ''}`}
      style={style}
    >
      <button
        type="button"
        className="nf-btn dec"
        aria-label={ariaLabel ? `Decrease ${ariaLabel}` : 'Decrease'}
        disabled={disabled || atMin}
        onClick={() => stepBy(-1)}
      >
        <Minus size={compact ? 11 : 13} />
      </button>
      <input
        type="text"
        inputMode="decimal"
        className="nf-input"
        aria-label={ariaLabel}
        disabled={disabled}
        value={focused ? draft : String(value)}
        onFocus={(e) => {
          setFocused(true);
          setDraft(String(value));
          e.currentTarget.select();
        }}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const parsed = Number(raw);
          if (raw.trim() !== '' && raw !== '-' && !raw.endsWith('.') && Number.isFinite(parsed)) {
            onChange(clamp(parsed));
          }
        }}
        onBlur={() => {
          setFocused(false);
          commitDraft(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitDraft(draft);
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            stepBy(1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            stepBy(-1);
          }
        }}
      />
      <button
        type="button"
        className="nf-btn inc"
        aria-label={ariaLabel ? `Increase ${ariaLabel}` : 'Increase'}
        disabled={disabled || atMax}
        onClick={() => stepBy(1)}
      >
        <Plus size={compact ? 11 : 13} />
      </button>
    </div>
  );
};
