import React, { useState } from 'react';
import { Search, X } from 'lucide-react';
import { LABEL_SYMBOLS, symbolToDataUrl, type LabelSymbol, type SymbolCategory } from './symbols';

interface SymbolPickerPopoverProps {
  onSelectSymbol: (symbol: LabelSymbol, dataUrl: string) => void;
  onClose: () => void;
}

const CATEGORIES: { id: 'all' | SymbolCategory; label: string }[] = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'shipping', label: 'ขนส่ง' },
  { id: 'safety', label: 'อันตราย' },
  { id: 'compliance', label: 'มาตรฐาน/Eco' },
  { id: 'care', label: 'อาหาร/ยา/ซัก' },
  { id: 'retail', label: 'ทั่วไป' },
];

export const SymbolPickerPopover: React.FC<SymbolPickerPopoverProps> = ({
  onSelectSymbol,
  onClose,
}) => {
  const [category, setCategory] = useState<'all' | SymbolCategory>('all');
  const [query, setQuery] = useState('');

  const filtered = LABEL_SYMBOLS.filter((s) => {
    const matchCat = category === 'all' || s.category === category;
    const matchQ = !query.trim() || s.name.toLowerCase().includes(query.toLowerCase());
    return matchCat && matchQ;
  });

  return (
    <aside className="symbols-popover" aria-label="Symbol library">
      <div className="popover-header">
        <strong>Symbols & Icons ({filtered.length})</strong>
        <button className="context-prop-btn" onClick={onClose} title="Close">
          <X size={14} />
        </button>
      </div>

      <div className="symbol-search">
        <Search size={13} />
        <input
          type="text"
          placeholder="ค้นหาสัญลักษณ์ เช่น Fragile, QC..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="symbol-tabs">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            className={category === c.id ? 'chosen' : ''}
            onClick={() => setCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="symbol-grid">
        {filtered.length === 0 ? (
          <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '24px 12px', color: '#64748b', fontSize: 12 }}>
            ไม่พบสัญลักษณ์ที่ค้นหา
          </div>
        ) : (
          filtered.map((sym) => (
            <button
              key={sym.id}
              className="symbol-tile"
              title={sym.name}
              onClick={() => {
                onSelectSymbol(sym, symbolToDataUrl(sym.svg));
                onClose();
              }}
            >
              <div
                className="symbol-preview"
                dangerouslySetInnerHTML={{ __html: sym.svg }}
              />
              <span>{sym.name.split(' (')[0]}</span>
            </button>
          ))
        )}
      </div>
    </aside>
  );
};
