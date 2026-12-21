import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { FONT_GROUPS, FONT_OPTIONS } from './fonts';

interface FontPickerDropdownProps {
  value: string;
  disabled?: boolean;
  placement?: 'up' | 'down';
  width?: number | string;
  onChange: (fontName: string) => void;
}

export const FontPickerDropdown: React.FC<FontPickerDropdownProps> = ({
  value,
  disabled = false,
  placement = 'down',
  width = '100%',
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();

  return (
    <div ref={wrapRef} style={{ position: 'relative', width }}>
      <button
        type="button"
        disabled={disabled}
        aria-label="Font family"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          width: '100%',
          height: 30,
          minHeight: 30,
          padding: '0 8px',
          justifyContent: 'space-between',
          borderRadius: 8,
          border: '1px solid #d5d8dc',
          background: '#ffffff',
          fontSize: 12,
          fontFamily: `'${value}', sans-serif`,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {value}
        </span>
        <ChevronDown size={13} style={{ flexShrink: 0, color: '#777a80' }} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Font family list"
          style={{
            position: 'absolute',
            left: 0,
            ...(placement === 'up' ? { bottom: 36 } : { top: 36 }),
            width: 280,
            maxHeight: 360,
            background: 'rgba(255, 255, 255, 0.98)',
            backdropFilter: 'blur(16px)',
            border: '1px solid #e5e4df',
            borderRadius: 14,
            boxShadow: '0 16px 44px rgba(32, 33, 36, 0.16)',
            zIndex: 40,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            whiteSpace: 'normal',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 10px',
              borderBottom: '1px solid #f0efeb',
              color: '#777a80',
            }}
          >
            <Search size={13} />
            <input
              type="text"
              autoFocus
              placeholder="ค้นหาฟอนต์..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{
                border: 0,
                outline: 'none',
                flex: 1,
                fontSize: 12,
                background: 'transparent',
                color: '#202124',
              }}
            />
          </div>

          <div style={{ overflowY: 'auto', padding: '6px', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
            {FONT_GROUPS.map((group) => {
              const items = FONT_OPTIONS.filter(
                (f) => f.group === group && (!q || f.name.toLowerCase().includes(q)),
              );
              if (items.length === 0) return null;
              return (
                <div key={group} style={{ marginBottom: 6, display: 'flex', flexDirection: 'column' }}>
                  <div
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      color: '#8a8e94',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      padding: '4px 8px',
                    }}
                  >
                    {group}
                  </div>
                  {items.map((f) => {
                    const selected = f.name === value;
                    return (
                      <button
                        key={f.name}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          onChange(f.name);
                          setOpen(false);
                          setQuery('');
                        }}
                        style={{
                          display: 'flex',
                          width: '100%',
                          minHeight: 34,
                          padding: '4px 8px',
                          border: 0,
                          borderRadius: 8,
                          background: selected ? '#e8f5fc' : 'transparent',
                          color: selected ? '#008cd2' : '#202124',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          textAlign: 'left',
                          gap: 8,
                        }}
                      >
                        <span
                          style={{
                            fontFamily: `'${f.name}', sans-serif`,
                            fontSize: 13,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {f.name}
                        </span>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontFamily: `'${f.name}', sans-serif`,
                            fontSize: 11,
                            color: selected ? '#008cd2' : '#777a80',
                            flexShrink: 0,
                          }}
                        >
                          กข ABC
                          {selected && <Check size={13} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
