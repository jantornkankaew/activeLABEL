import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import './select-field.css';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
}

interface SelectFieldProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
  placement?: 'bottom' | 'top';
  align?: 'left' | 'right';
  style?: React.CSSProperties;
}

export const SelectField: React.FC<SelectFieldProps> = ({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = 'Select...',
  disabled = false,
  compact = false,
  placement = 'bottom',
  align = 'left',
  style,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  return (
    <div className="sf-root" ref={rootRef} style={style}>
      <button
        type="button"
        disabled={disabled}
        className={`sf-trigger ${compact ? 'compact' : ''} ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
      >
        <span className="sf-trigger-label">{selectedOption?.label ?? placeholder}</span>
        <ChevronDown size={13} color="#64748b" style={{ flexShrink: 0 }} />
      </button>

      {open && (
        <div
          className={`sf-menu ${placement === 'top' ? 'top' : ''} ${align === 'right' ? 'align-right' : ''}`}
          role="listbox"
          aria-label={ariaLabel}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`sf-option ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="sf-option-body">
                  <span className="sf-option-title">{opt.label}</span>
                  {opt.description && <span className="sf-option-desc">{opt.description}</span>}
                </span>
                {isSelected && <Check size={14} color="#008cd2" style={{ flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
