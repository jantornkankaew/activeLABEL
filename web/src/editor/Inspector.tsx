import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Contrast,
  Database,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  GripVertical,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  ScanLine,
  Trash2,
  Unlock,
  WrapText,
  X,
} from 'lucide-react';
import { SelectField } from '../components/SelectField';
import { NumberField } from '../components/NumberField';
import { ANCHOR_POINTS, computeAutoHriFontMm, fromMm, getAnchorMeta, toMm, unitStep } from './anchorUtils';
import { isRetailBarcodeSymbology } from './barcodeSvg';
import { DataSourceDialog } from './DataSourceDialog';
import { normalizeDataBinding, resolveDataBinding } from './dataBinding';
import { FONT_OPTIONS } from './fonts';
import { FontPickerDropdown } from './FontPickerDropdown';
import { buildMultiAcrossDocument, validatePaperAndLabelLayout } from './paperLayout';
import { computeBarcodeDpiFit, getBarcodeMetrics } from './printQualityAnalyzer';
import { verifyBarcodeScanFromImage, type BarcodeScanResult } from './barcodeScanVerifier';
import {
  DEFAULT_THAI_GDA,
  THAI_GDA_STYLES,
  buildThaiFdaSvg,
  buildThaiGdaSvg,
  extractThaiFdaNumber,
  extractThaiGdaValues,
  symbolToDataUrl,
  type ThaiGdaStyle,
  type ThaiGdaValues,
} from './symbols';
import type {
  AnchorPoint,
  Command,
  DataBinding,
  DataFunctionKind,
  DataSourceConnection,
  DataSourceType,
  LabelDocument,
  LabelObject,
  MeasurementUnit,
  SerialFormat,
  Symbology,
  TextAlign,
} from '../types';

interface InspectorProps {
  doc: LabelDocument;
  selected: LabelObject | null;
  onCommit: (commands: Command[]) => void;
  onRequestDelete: (obj: LabelObject) => void;
  onClose: () => void;
}

const SYMBOLOGIES: { value: Symbology; label: string }[] = [
  { value: 'code128', label: 'Code 128' },
  { value: 'ean13', label: 'EAN-13' },
  { value: 'ean8', label: 'EAN-8' },
  { value: 'upca', label: 'UPC-A' },
  { value: 'code39', label: 'Code 39' },
  { value: 'interleaved2of5', label: 'Interleaved 2 of 5' },
  { value: 'qrcode', label: 'QR Code' },
  { value: 'datamatrix', label: 'Data Matrix' },
];

export const Inspector: React.FC<InspectorProps> = ({
  doc,
  selected,
  onCommit,
  onRequestDelete,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'general' | 'data' | 'position'>('general');
  const [docTab, setDocTab] = useState<'paper' | 'label'>('paper');
  const [dsModal, setDsModal] = useState<{ open: boolean; tab: 'file' | 'database' | 'api' | 'paste' }>({
    open: false,
    tab: 'file',
  });
  const [previewRowIdx, setPreviewRowIdx] = useState(0);
  const [scanTest, setScanTest] = useState<{
    running: boolean;
    key: string;
    result: BarcodeScanResult | null;
  }>({ running: false, key: '', result: null });
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const popoverRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isDragging) return;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.userSelect = prevSelect;
    };
  }, [isDragging]);

  const handleHeaderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = dragOffset.x;
    const origY = dragOffset.y;

    const popEl = popoverRef.current;
    const parentEl = popEl?.offsetParent as HTMLElement | null;
    const popRect = popEl?.getBoundingClientRect();
    const parentRect = parentEl?.getBoundingClientRect();

    // Compute allowed delta bounds so popover stays within parent workspace
    const minDx = popRect && parentRect ? parentRect.left - popRect.left + 8 : -800;
    const maxDx = popRect && parentRect ? parentRect.right - popRect.right - 8 : 200;
    const minDy = popRect && parentRect ? parentRect.top - popRect.top + 8 : -600;
    const maxDy = popRect && parentRect ? parentRect.bottom - popRect.bottom - 8 : 200;

    setIsDragging(true);

    const onMouseMove = (ev: MouseEvent) => {
      const dx = Math.max(minDx, Math.min(maxDx, ev.clientX - startX));
      const dy = Math.max(minDy, Math.min(maxDy, ev.clientY - startY));
      setDragOffset({ x: Math.round(origX + dx), y: Math.round(origY + dy) });
    };

    const onMouseUp = () => {
      setIsDragging(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  if (!selected) {
    return (
      <aside
        ref={popoverRef}
        className="properties-popover"
        style={{ translate: `${dragOffset.x}px ${dragOffset.y}px` }}
      >
        <div
          className={`property-header ${isDragging ? 'dragging' : ''}`}
          onMouseDown={handleHeaderMouseDown}
          onDoubleClick={(e) => {
            if (!(e.target as HTMLElement).closest('button')) setDragOffset({ x: 0, y: 0 });
          }}
          title="Drag to move (double-click to reset)"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <GripVertical size={14} color="#94a3b8" style={{ flexShrink: 0 }} />
            <h3>Document property</h3>
            <span className="property-kind">label</span>
          </div>
          <button className="context-prop-btn" title="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="property-tabs two-cols">
          <button
            type="button"
            className={`property-tab ${docTab === 'paper' ? 'active' : ''}`}
            onClick={() => setDocTab('paper')}
          >
            1. Paper
          </button>
          <button
            type="button"
            className={`property-tab ${docTab === 'label' ? 'active' : ''}`}
            onClick={() => setDocTab('label')}
          >
            2. Label
          </button>
        </div>

        <div className="property-body compact-doc">
          {(() => {
            const paperW = doc.settings.paperWidthMm ?? doc.width;
            const paperH = doc.settings.paperHeightMm ?? doc.height;
            const acrossGap = doc.settings.acrossGapMm ?? 2;
            const mL = doc.settings.marginLeftMm ?? 0;
            const mR = doc.settings.marginRightMm ?? 0;
            const mT = doc.settings.marginTopMm ?? 0;
            const mB = doc.settings.marginBottomMm ?? 0;
            const layout = buildMultiAcrossDocument(doc);
            const validation = validatePaperAndLabelLayout(doc);
            const updateSettings = (patch: Partial<typeof doc.settings>) =>
              onCommit([
                {
                  op: 'setDocumentSettings',
                  settings: { ...doc.settings, ...patch },
                },
              ]);
            const validationBanner = !validation.valid ? (
              <div
                role="alert"
                style={{
                  marginTop: 8,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: 11,
                  lineHeight: 1.45,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontWeight: 600 }}>
                  <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    {validation.errors.map((err, i) => (
                      <div key={i}>{err}</div>
                    ))}
                  </div>
                </div>
                {(validation.labelExceedsPaperWidth || validation.labelExceedsPaperHeight) && (
                  <button
                    type="button"
                    style={{
                      alignSelf: 'flex-start',
                      height: 24,
                      minHeight: 24,
                      padding: '0 8px',
                      fontSize: 11,
                      background: '#ffffff',
                      borderColor: '#fca5a5',
                      color: '#b91c1c',
                    }}
                    onClick={() =>
                      updateSettings({
                        paperWidthMm: Math.max(paperW, doc.width),
                        paperHeightMm: Math.max(paperH, doc.height),
                      })
                    }
                  >
                    ปรับ Paper ให้พอดี ({Math.max(paperW, doc.width)}×{Math.max(paperH, doc.height)} mm)
                  </button>
                )}
              </div>
            ) : null;

            if (docTab === 'paper') {
              return (
                <>
                  <div className="property-section">
                    <h4>Paper Size — ขนาดกระดาษทั้งหมด (mm)</h4>
                    <div className="field-grid">
                      <div className="field-stack" style={{ gap: 4 }}>
                        <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Paper Width (mm)</span>
                        <NumberField
                          ariaLabel="Paper Width (mm)"
                          step={1}
                          min={10}
                          max={300}
                          value={paperW}
                          onChange={(val) => updateSettings({ paperWidthMm: Math.max(10, val || 10) })}
                        />
                      </div>
                      <div className="field-stack" style={{ gap: 4 }}>
                        <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Paper Height (mm)</span>
                        <NumberField
                          ariaLabel="Paper Height (mm)"
                          step={1}
                          min={10}
                          max={300}
                          value={paperH}
                          onChange={(val) => updateSettings({ paperHeightMm: Math.max(10, val || 10) })}
                        />
                      </div>
                    </div>
                    {validationBanner}
                    <div
                      style={{
                        marginTop: 10,
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: layout.cols > 1 ? '#f0f9ff' : '#f8fafc',
                        border: layout.cols > 1 ? '1px solid #bae6fd' : '1px solid #e2e8f0',
                        fontSize: 11.5,
                        color: layout.cols > 1 ? '#0369a1' : '#475569',
                        lineHeight: 1.55,
                      }}
                      className="tabular-nums"
                    >
                      <div><strong>Paper (หน่วยใหญ่):</strong> {paperW} × {paperH} mm</div>
                      <div><strong>Label (หน่วยย่อย):</strong> {doc.width} × {doc.height} mm · ห่าง {acrossGap} mm</div>
                      <div>
                        <strong>จัดวางได้:</strong>{' '}
                        {validation.valid
                          ? layout.rows > 1
                            ? `${layout.cols} × ${layout.rows} = ${layout.perPage} ดวง / แผ่น`
                            : `${layout.cols} ดวง / แถว`
                          : 'ขนาดไม่สอดคล้อง'}
                      </div>
                    </div>
                  </div>

                  <div className="property-section">
                    <h4>Canvas &amp; Printer</h4>
                    <div className="field-stack">
                      <div className="field-stack" style={{ gap: 4 }}>
                        <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Measurement Unit</span>
                        <SelectField
                          ariaLabel="Measurement Unit"
                          value={doc.settings.unit}
                          onChange={(val) => updateSettings({ unit: val as MeasurementUnit })}
                          options={[
                            { value: 'mm', label: 'Millimeters (mm)' },
                            { value: 'cm', label: 'Centimeters (cm)' },
                            { value: 'inch', label: 'Inches (inch)' },
                            { value: 'dot', label: 'Printer Dots (dot)' },
                          ]}
                        />
                      </div>
                      <div className="field-grid">
                        <div className="field-stack" style={{ gap: 4 }}>
                          <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Printer DPI</span>
                          <SelectField
                            ariaLabel="Printer DPI"
                            value={String(doc.settings.dpi)}
                            onChange={(val) => updateSettings({ dpi: Number(val) })}
                            options={[
                              { value: '203', label: '203 DPI' },
                              { value: '300', label: '300 DPI' },
                              { value: '600', label: '600 DPI' },
                            ]}
                          />
                        </div>
                        <div className="field-stack" style={{ gap: 4 }}>
                          <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Grid Step ({doc.settings.unit})</span>
                          <NumberField
                            ariaLabel={`Grid Step (${doc.settings.unit})`}
                            step={unitStep(doc.settings.unit)}
                            min={fromMm(0.5, doc.settings.unit, doc.settings.dpi)}
                            max={fromMm(20, doc.settings.unit, doc.settings.dpi)}
                            value={fromMm(doc.settings.gridStep, doc.settings.unit, doc.settings.dpi)}
                            onChange={(val) =>
                              updateSettings({
                                gridStep: Math.max(0.5, toMm(val || 1, doc.settings.unit, doc.settings.dpi)),
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              );
            }

            return (
              <>
                <div className="property-section">
                  <h4>Label Name</h4>
                  <input
                    type="text"
                    aria-label="Document title"
                    placeholder="Untitled Label"
                    style={{ width: '100%' }}
                    value={doc.title}
                    onChange={(e) => onCommit([{ op: 'setTitle', title: e.target.value }])}
                  />
                </div>

                <div className="property-section">
                  <h4>Label Size — ขนาดฉลาก 1 ดวง ({doc.settings.unit})</h4>
                  <div className="field-grid">
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Label Width ({doc.settings.unit})</span>
                      <NumberField
                        ariaLabel={`Width (${doc.settings.unit})`}
                        step={unitStep(doc.settings.unit)}
                        min={fromMm(10, doc.settings.unit, doc.settings.dpi)}
                        max={fromMm(300, doc.settings.unit, doc.settings.dpi)}
                        value={fromMm(doc.width, doc.settings.unit, doc.settings.dpi)}
                        onChange={(val) => {
                          const mm = toMm(val, doc.settings.unit, doc.settings.dpi);
                          onCommit([{ op: 'resize', width: Math.max(10, Math.min(300, mm || 50)), height: doc.height }]);
                        }}
                      />
                    </div>
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Label Height ({doc.settings.unit})</span>
                      <NumberField
                        ariaLabel={`Height (${doc.settings.unit})`}
                        step={unitStep(doc.settings.unit)}
                        min={fromMm(10, doc.settings.unit, doc.settings.dpi)}
                        max={fromMm(300, doc.settings.unit, doc.settings.dpi)}
                        value={fromMm(doc.height, doc.settings.unit, doc.settings.dpi)}
                        onChange={(val) => {
                          const mm = toMm(val, doc.settings.unit, doc.settings.dpi);
                          onCommit([{ op: 'resize', width: doc.width, height: Math.max(10, Math.min(300, mm || 30)) }]);
                        }}
                      />
                    </div>
                  </div>
                  {doc.objects.length === 0 && (
                    <>
                      <h4 style={{ marginTop: 14 }}>Quick Presets ({doc.settings.unit})</h4>
                      <div className="suggestions">
                        {(doc.settings.unit === 'inch'
                          ? [
                              { label: '2×1" Product', w: 50.8, h: 25.4 },
                              { label: '2.25×1.25" Retail', w: 57.15, h: 31.75 },
                              { label: '3×2" Warehouse', w: 76.2, h: 50.8 },
                              { label: '4×6" Shipping', w: 101.6, h: 152.4 },
                            ]
                          : [
                              { name: 'Product', w: 50, h: 30 },
                              { name: 'Small', w: 40, h: 20 },
                              { name: 'Warehouse', w: 80, h: 50 },
                              { name: 'Shipping', w: 100, h: 150 },
                            ].map((p) => ({
                              label: `${fromMm(p.w, doc.settings.unit, doc.settings.dpi)}×${fromMm(p.h, doc.settings.unit, doc.settings.dpi)} ${p.name}`,
                              w: p.w,
                              h: p.h,
                            }))
                        ).map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => onCommit([{ op: 'resize', width: p.w, height: p.h }])}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <div className="property-section">
                  <h4>Label Padding — เว้นช่องในดวง (mm)</h4>
                  <div className="field-grid">
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Top (mm)</span>
                      <NumberField
                        ariaLabel="Top Margin (mm)"
                        step={0.5}
                        min={0}
                        max={50}
                        value={mT}
                        onChange={(val) => updateSettings({ marginTopMm: Math.max(0, val || 0) })}
                      />
                    </div>
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Bottom (mm)</span>
                      <NumberField
                        ariaLabel="Bottom Margin (mm)"
                        step={0.5}
                        min={0}
                        max={50}
                        value={mB}
                        onChange={(val) => updateSettings({ marginBottomMm: Math.max(0, val || 0) })}
                      />
                    </div>
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Left (mm)</span>
                      <NumberField
                        ariaLabel="Left Margin (mm)"
                        step={0.5}
                        min={0}
                        max={50}
                        value={mL}
                        onChange={(val) => updateSettings({ marginLeftMm: Math.max(0, val || 0) })}
                      />
                    </div>
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Right (mm)</span>
                      <NumberField
                        ariaLabel="Right Margin (mm)"
                        step={0.5}
                        min={0}
                        max={50}
                        value={mR}
                        onChange={(val) => updateSettings({ marginRightMm: Math.max(0, val || 0) })}
                      />
                    </div>
                  </div>
                </div>

                <div className="property-section">
                  <h4>Label Gap — ระยะห่างระหว่างดวง (mm)</h4>
                  <div className="field-grid" style={{ alignItems: 'end' }}>
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Gap (mm)</span>
                      <NumberField
                        ariaLabel="Horizontal Gap (mm)"
                        step={0.5}
                        min={0}
                        max={30}
                        value={acrossGap}
                        onChange={(val) => updateSettings({ acrossGapMm: Math.max(0, val || 0) })}
                      />
                    </div>
                    <div
                      style={{
                        height: 34,
                        borderRadius: 8,
                        background: layout.cols > 1 ? '#e0f2fe' : '#f1f5f9',
                        border: layout.cols > 1 ? '1px solid #bae6fd' : '1px solid #e2e8f0',
                        color: layout.cols > 1 ? '#0369a1' : '#475569',
                        fontSize: 12,
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      className="tabular-nums"
                    >
                      {layout.rows > 1 ? `${layout.cols}×${layout.rows} = ${layout.perPage} ดวง` : `${layout.cols} ดวง / แถว`}
                    </div>
                  </div>
                  {validationBanner}
                </div>
              </>
            );
          })()}
        </div>
      </aside>
    );
  }

  const update = (changes: Partial<Omit<LabelObject, 'id' | 'kind'>>) => {
    onCommit([{ op: 'update', id: selected.id, changes }]);
  };

  const currentBinding = normalizeDataBinding(selected);

  const updateDataBinding = (patch: Partial<DataBinding>, rowOverrideIdx?: number) => {
    const nextBinding: DataBinding = { ...currentBinding, ...patch };
    const nextContent = resolveDataBinding(nextBinding, {
      doc,
      recordIndex: rowOverrideIdx ?? previewRowIdx,
    });
    update({ dataBinding: nextBinding, content: nextContent });
  };

  const handleConnectDataSource = (ds: DataSourceConnection) => {
    const existingList = doc.dataSources ?? [];
    const idx = existingList.findIndex((d) => d.id === ds.id);
    const nextList =
      idx >= 0
        ? existingList.map((d, i) => (i === idx ? ds : d))
        : [...existingList, ds];
    const nextField =
      currentBinding.fieldName && ds.columns.includes(currentBinding.fieldName)
        ? currentBinding.fieldName
        : ds.columns[0] ?? '';
    const nextBinding: DataBinding = {
      ...currentBinding,
      sourceType: 'datasource',
      dataSourceId: ds.id,
      fieldName: nextField,
    };
    const nextDoc: LabelDocument = { ...doc, dataSources: nextList };
    const nextContent = resolveDataBinding(nextBinding, { doc: nextDoc, recordIndex: 0 });
    setPreviewRowIdx(0);
    onCommit([
      { op: 'setDataSources', dataSources: nextList },
      { op: 'update', id: selected.id, changes: { dataBinding: nextBinding, content: nextContent } },
    ]);
    setDsModal({ open: false, tab: 'file' });
  };

  return (
    <aside
      ref={popoverRef}
      className="properties-popover"
      style={{ translate: `${dragOffset.x}px ${dragOffset.y}px` }}
    >
      <div
        className={`property-header ${isDragging ? 'dragging' : ''}`}
        onMouseDown={handleHeaderMouseDown}
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).closest('button')) setDragOffset({ x: 0, y: 0 });
        }}
        title="Drag to move (double-click to reset)"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <GripVertical size={14} color="#94a3b8" style={{ flexShrink: 0 }} />
          <h3>Properties</h3>
          <span className="property-kind">{selected.kind}</span>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            className={`context-prop-btn ${selected.locked ? 'chosen' : ''}`}
            title={selected.locked ? 'Unlock' : 'Lock'}
            onClick={() => update({ locked: !selected.locked })}
          >
            {selected.locked ? <Lock size={14} /> : <Unlock size={14} />}
          </button>
          <button
            className="context-prop-btn"
            title="Delete"
            disabled={selected.locked}
            onClick={() => onRequestDelete(selected)}
          >
            <Trash2 size={14} />
          </button>
          <button className="context-prop-btn" title="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="property-tabs">
        <button
          type="button"
          className={`property-tab ${activeTab === 'general' ? 'active' : ''}`}
          onClick={() => setActiveTab('general')}
        >
          General
        </button>
        <button
          type="button"
          className={`property-tab ${activeTab === 'data' ? 'active' : ''}`}
          onClick={() => setActiveTab('data')}
        >
          <Database size={12} />
          <span>Data</span>
        </button>
        <button
          type="button"
          className={`property-tab ${activeTab === 'position' ? 'active' : ''}`}
          onClick={() => setActiveTab('position')}
        >
          <MapPin size={12} />
          <span>Position</span>
        </button>
      </div>

      <div className="property-body">
      {activeTab === 'general' && (
      <div className="property-section">
        <h4>Content</h4>
        <div className="field-stack">
          <label>
            <span>Object name</span>
            <input
              type="text"
              disabled={selected.locked}
              value={selected.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          {(selected.kind === 'text' || selected.kind === 'barcode') && (
            <label>
              <span>{selected.kind === 'barcode' ? 'Barcode Data' : 'Text'}</span>
              <input
                type="text"
                disabled={selected.locked || currentBinding.sourceType !== 'fixed'}
                value={selected.content}
                onChange={(e) =>
                  updateDataBinding({ sourceType: 'fixed', fixedValue: e.target.value })
                }
              />
            </label>
          )}
          {(selected.kind === 'gda' || selected.kind === 'image') && (() => {
            if (selected.kind === 'image') {
              const fdaNum = extractThaiFdaNumber(selected.content);
              if (fdaNum !== null) {
                return (
                  <label>
                    <span>เลขสารบบอาหาร อย. (13 หลัก)</span>
                    <input
                      type="text"
                      aria-label="Thai FDA number"
                      placeholder="12-3-45678-9-0000"
                      disabled={selected.locked}
                      value={fdaNum}
                      onChange={(e) =>
                        update({ content: symbolToDataUrl(buildThaiFdaSvg(e.target.value)) })
                      }
                    />
                  </label>
                );
              }
            }
            const gda =
              selected.kind === 'gda'
                ? selected.gda || DEFAULT_THAI_GDA
                : extractThaiGdaValues(selected.content);
            if (!gda) return null;
            const updateGda = (patch: Partial<ThaiGdaValues>) => {
              const next = { ...gda, ...patch };
              if (selected.kind === 'gda') {
                update({
                  gda: next,
                  content: `GDA ${next.energyKcal}kcal / น้ำตาล ${next.sugarG}g / ไขมัน ${next.fatG}g / โซเดียม ${next.sodiumMg}mg`,
                });
              } else {
                update({ content: symbolToDataUrl(buildThaiGdaSvg(next)) });
              }
            };
            return (
              <div className="field-stack" style={{ gap: 8 }}>
                <div className="field-stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>
                    รูปแบบฉลาก GDA (หวาน มัน เค็ม)
                  </span>
                  <SelectField
                    ariaLabel="GDA Style"
                    disabled={selected.locked}
                    value={gda.style || 'canister'}
                    onChange={(val) => updateGda({ style: val as ThaiGdaStyle })}
                    options={THAI_GDA_STYLES}
                  />
                </div>
                <label>
                  <span>ฟอนต์ฉลาก GDA ({FONT_OPTIONS.length})</span>
                  <FontPickerDropdown
                    value={selected.fontName || 'Noto Sans Thai'}
                    disabled={selected.locked}
                    placement="down"
                    onChange={(fontName) => update({ fontName })}
                  />
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <label>
                    <span>หน่วยบรรจุภัณฑ์</span>
                    <input
                      type="text"
                      aria-label="GDA serving unit"
                      disabled={selected.locked}
                      value={gda.servingUnit || 'ซอง'}
                      onChange={(e) => updateGda({ servingUnit: e.target.value })}
                    />
                  </label>
                  <div className="field-stack" style={{ gap: 3 }}>
                    <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>แบ่งกิน (ครั้ง)</span>
                    <NumberField
                      ariaLabel="GDA split times"
                      compact
                      min={1}
                      max={20}
                      step={1}
                      disabled={selected.locked}
                      value={gda.splitTimes || 1}
                      onChange={(val) => updateGda({ splitTimes: Math.max(1, Math.round(val)) })}
                    />
                  </div>
                </div>
                {([
                  { key: 'energyKcal', pctKey: 'energyPct', label: 'พลังงาน (kcal)', max: 5000, step: 10, rdi: 2000 },
                  { key: 'sugarG', pctKey: 'sugarPct', label: 'น้ำตาล (กรัม)', max: 500, step: 1, rdi: 65 },
                  { key: 'fatG', pctKey: 'fatPct', label: 'ไขมัน (กรัม)', max: 500, step: 1, rdi: 65 },
                  { key: 'sodiumMg', pctKey: 'sodiumPct', label: 'โซเดียม (มก.)', max: 10000, step: 10, rdi: 2000 },
                ] as const).map((item) => {
                  const val = gda[item.key];
                  const customPct = gda[item.pctKey];
                  const isCustom = typeof customPct === 'number';
                  const effectivePct = isCustom ? customPct : Math.round((val / item.rdi) * 100);
                  return (
                    <div
                      key={item.key}
                      style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, alignItems: 'end' }}
                    >
                      <div className="field-stack" style={{ gap: 3 }}>
                        <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>{item.label}</span>
                        <NumberField
                          ariaLabel={`GDA ${item.key}`}
                          compact
                          min={0}
                          max={item.max}
                          step={item.step}
                          disabled={selected.locked}
                          value={val}
                          onChange={(nextVal) => updateGda({ [item.key]: Math.max(0, Math.round(nextVal)) })}
                        />
                      </div>
                      <div className="field-stack" style={{ gap: 3 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>% RDI</span>
                          {isCustom && (
                            <button
                              type="button"
                              disabled={selected.locked}
                              onClick={() => updateGda({ [item.pctKey]: undefined })}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: '#008CD2',
                                fontSize: 10,
                                fontWeight: 600,
                                cursor: 'pointer',
                                padding: 0,
                              }}
                            >
                              Auto
                            </button>
                          )}
                        </div>
                        <NumberField
                          ariaLabel={`GDA ${item.pctKey}`}
                          compact
                          min={0}
                          max={999}
                          step={1}
                          disabled={selected.locked}
                          value={effectivePct}
                          onChange={(nextPct) => updateGda({ [item.pctKey]: Math.max(0, Math.round(nextPct)) })}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
          {selected.kind === 'barcode' && (
            <>
              <div className="field-stack" style={{ gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Symbology</span>
                <SelectField
                  ariaLabel="Symbology"
                  disabled={selected.locked}
                  value={selected.symbology}
                  onChange={(val) => update({ symbology: val as Symbology })}
                  options={SYMBOLOGIES}
                />
              </div>
              {selected.symbology !== 'qrcode' &&
                selected.symbology !== 'datamatrix' &&
                selected.symbology !== 'pdf417' && (
                <div className="property-row" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className={`property-chip-btn ${selected.showHumanReadable !== false ? 'chosen' : ''}`}
                    disabled={selected.locked}
                    onClick={() => update({ showHumanReadable: selected.showHumanReadable === false })}
                  >
                    {selected.showHumanReadable !== false ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>Human text</span>
                  </button>
                  {!isRetailBarcodeSymbology(selected.symbology) && (
                    <div style={{ display: 'flex', gap: 4 }}>
                      {([
                        { val: 'left', icon: AlignLeft, label: 'Align human text left' },
                        { val: 'center', icon: AlignCenter, label: 'Align human text center' },
                        { val: 'right', icon: AlignRight, label: 'Align human text right' },
                      ] as const).map((al) => {
                        const Icon = al.icon;
                        const active = (selected.textAlign ?? 'center') === al.val;
                        return (
                          <button
                            key={al.val}
                            type="button"
                            title={al.label}
                            aria-label={al.label}
                            disabled={selected.locked || selected.showHumanReadable === false}
                            className={`context-prop-btn ${active ? 'chosen' : ''}`}
                            onClick={() => update({ textAlign: al.val as TextAlign })}
                          >
                            <Icon size={13} />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              {selected.symbology !== 'qrcode' &&
                selected.symbology !== 'datamatrix' &&
                selected.symbology !== 'pdf417' &&
                !isRetailBarcodeSymbology(selected.symbology) && (
                <div className="property-row" style={{ marginTop: 4 }}>
                  <span className="property-row-label">Human font (mm)</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <NumberField
                      ariaLabel="Human text font size"
                      compact
                      min={0.8}
                      max={8}
                      step={0.5}
                      style={{ width: 92 }}
                      disabled={selected.locked || selected.showHumanReadable === false}
                      value={
                        selected.hriFontSize && selected.hriFontSize > 0
                          ? selected.hriFontSize
                          : computeAutoHriFontMm(selected.width, selected.height, selected.content || 'SAMPLE')
                      }
                      onChange={(val) => {
                        if (Number.isFinite(val) && val > 0) {
                          update({ hriFontSize: Number(Math.max(0.8, Math.min(8, val)).toFixed(2)) });
                        }
                      }}
                    />
                    <button
                      type="button"
                      className={`property-chip-btn ${!(selected.hriFontSize && selected.hriFontSize > 0) ? 'chosen' : ''}`}
                      disabled={selected.locked || selected.showHumanReadable === false}
                      onClick={() => update({ hriFontSize: 0 })}
                      title="Auto calculate human-readable font size"
                      style={{ padding: '0 8px', fontSize: 11 }}
                    >
                      Auto
                    </button>
                  </div>
                </div>
              )}
              {(() => {
                const dpi = doc.settings.dpi || 203;
                const m = getBarcodeMetrics(selected, dpi);
                const dpiFit = selected.kind === 'barcode' ? computeBarcodeDpiFit(doc, selected, dpi) : null;
                const dotsPerMm = dpi / 25.4;
                const gradeStyle =
                  m.grade === 'crisp'
                    ? { bg: '#f0fdf4', border: '#bbf7d0', color: '#15803d', label: 'Crisp' }
                    : m.grade === 'small'
                      ? { bg: '#fffbeb', border: '#fcd34d', color: '#b45309', label: 'Small (<10mm)' }
                      : m.grade === 'wobbly'
                        ? { bg: '#fffbeb', border: '#fcd34d', color: '#b45309', label: 'Wobbly' }
                        : { bg: '#fef2f2', border: '#fecaca', color: '#b91c1c', label: m.grade === 'subdot' ? 'Sub-dot' : 'Tight' };
                const scanKey = `${selected.id}|${selected.symbology}|${selected.content}|${selected.width.toFixed(2)}|${selected.height.toFixed(2)}|${dpi}`;
                const activeScan = scanTest.key === scanKey ? scanTest.result : null;
                const isScanning = scanTest.running && scanTest.key === scanKey;
                return (
                  <div
                    style={{
                      marginTop: 8,
                      padding: '8px 10px',
                      borderRadius: 9,
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      fontSize: 11,
                    }}
                    className="tabular-nums"
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: 10.5, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#64748b' }}>
                        Standards · {dpi} DPI
                      </strong>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          padding: '1px 6px',
                          borderRadius: 999,
                          background: gradeStyle.bg,
                          border: `1px solid ${gradeStyle.border}`,
                          color: gradeStyle.color,
                        }}
                      >
                        {gradeStyle.label}
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 8px', color: '#334155' }}>
                      <span>X-dim: <strong>{m.xDimMm.toFixed(3)} mm</strong></span>
                      <span><strong>{m.xDimMil.toFixed(1)} mil</strong></span>
                      <span>Res: <strong>{m.dotsPerModule.toFixed(2)} d/mod</strong></span>
                      <span>
                        Modules: <strong>{m.modules}</strong>
                        {m.is2d && <span style={{ color: '#64748b', fontSize: 10 }}> (+2 QZ)</span>}
                      </span>
                      <span>Quiet min: <strong>{m.quietZoneMinMm.toFixed(1)} mm</strong></span>
                      <span>Size: <strong>{selected.width.toFixed(1)}×{selected.height.toFixed(1)}</strong></span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', paddingTop: 2 }}>
                      <span style={{ fontSize: 10.5, color: '#64748b', marginRight: 2 }}>Snap:</span>
                      {(() => {
                        const base = m.symbology === 'qrcode' ? [3, 4, 5, 6] : m.is2d ? [2, 3, 4, 5] : [1, 2, 3, 4];
                        const cur = Math.max(1, Math.round(m.dotsPerModule));
                        const presetDots = base.includes(cur) ? base : [...base, cur].sort((a, b) => a - b);
                        return presetDots.map((d) => {
                          const targetMm = Number(((d * m.renderModules) / dotsPerMm).toFixed(2));
                          const targetMil = ((25.4 / dpi) * d) / 0.0254;
                          const isActive = Math.abs((m.is2d ? Math.min(selected.width, selected.height) : selected.width) - targetMm) < 0.25;
                          return (
                            <button
                              key={d}
                              type="button"
                              disabled={selected.locked}
                              title={`Set ${m.is2d ? 'size' : 'width'} to ${targetMm} mm (${d}.000 dots/mod · ${targetMil.toFixed(1)} mil)`}
                              className={`property-chip-btn ${isActive ? 'chosen' : ''}`}
                              style={{ height: 22, minHeight: 22, padding: '0 7px', fontSize: 10.5 }}
                              onClick={() =>
                                update(
                                  m.is2d
                                    ? { width: targetMm, height: targetMm }
                                    : { width: targetMm },
                                )
                              }
                            >
                              {d}d ({targetMm}mm)
                            </button>
                          );
                        });
                      })()}
                    </div>
                    {dpiFit && (
                      <button
                        type="button"
                        disabled={selected.locked}
                        className="property-chip-btn"
                        title={`ปรับความกว้างเป็น ${dpiFit.width} mm เพื่อให้ได้ ${dpiFit.dots}.000 dots/module ที่ ${dpi} DPI`}
                        style={{
                          width: '100%',
                          height: 26,
                          minHeight: 26,
                          justifyContent: 'center',
                          gap: 5,
                          fontSize: 11,
                          fontWeight: 600,
                          borderColor: '#008cd2',
                          color: '#0077b3',
                          background: '#f0f9ff',
                        }}
                        onClick={() =>
                          update(
                            dpiFit.is2d
                              ? { width: dpiFit.width, height: dpiFit.height }
                              : { width: dpiFit.width },
                          )
                        }
                      >
                        <RefreshCw size={12} />
                        <span>
                          คำนวณใหม่พอดี {dpi} DPI → {dpiFit.width.toFixed(2)} mm ({dpiFit.dots} dots/mod)
                        </span>
                      </button>
                    )}
                    <div
                      style={{
                        borderTop: '1px solid #e2e8f0',
                        marginTop: 2,
                        paddingTop: 6,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <button
                        type="button"
                        disabled={isScanning}
                        className="property-chip-btn"
                        style={{
                          width: '100%',
                          height: 26,
                          minHeight: 26,
                          justifyContent: 'center',
                          gap: 5,
                          fontSize: 11,
                          fontWeight: 600,
                        }}
                        onClick={async () => {
                          setScanTest({ running: true, key: scanKey, result: null });
                          const res = await verifyBarcodeScanFromImage(selected, dpi);
                          setScanTest({ running: false, key: scanKey, result: res });
                        }}
                      >
                        <ScanLine size={12} />
                        <span>{isScanning ? 'กำลังวิเคราะห์ภาพ 1-bit…' : 'ทดสอบอ่านจากภาพ 1-bit'}</span>
                      </button>
                      {activeScan && (
                        <div
                          style={{
                            padding: '6px 8px',
                            borderRadius: 7,
                            background:
                              activeScan.status === 'pass'
                                ? '#f0fdf4'
                                : activeScan.status === 'mismatch'
                                  ? '#fffbeb'
                                  : '#fef2f2',
                            border: `1px solid ${
                              activeScan.status === 'pass'
                                ? '#bbf7d0'
                                : activeScan.status === 'mismatch'
                                  ? '#fcd34d'
                                  : '#fecaca'
                            }`,
                            color:
                              activeScan.status === 'pass'
                                ? '#166534'
                                : activeScan.status === 'mismatch'
                                  ? '#92400e'
                                  : '#991b1b',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                            fontSize: 10.5,
                            lineHeight: 1.4,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <strong>
                              {activeScan.status === 'pass'
                                ? '✓ อ่านออกตรงค่า'
                                : activeScan.status === 'mismatch'
                                  ? '⚠ อ่านได้แต่ค่าไม่ตรง'
                                  : '✕ อ่านไม่ออกจากภาพ'}
                            </strong>
                            <span style={{ opacity: 0.75 }}>{activeScan.elapsedMs} ms</span>
                          </div>
                          <div>{activeScan.message}</div>
                          {activeScan.previewDataUrl && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                              <img
                                src={activeScan.previewDataUrl}
                                alt="1-bit thermal preview"
                                style={{
                                  maxWidth: 96,
                                  maxHeight: 52,
                                  border: '1px solid rgba(15,23,42,0.16)',
                                  background: '#fff',
                                  borderRadius: 3,
                                  imageRendering: 'pixelated',
                                }}
                              />
                              <span style={{ fontSize: 9.5, color: '#64748b', lineHeight: 1.35 }}>
                                ภาพ 1-bit ที่ทดสอบจริง ({activeScan.widthDots}×{activeScan.heightDots} dots)
                                <br />
                                *ผลซอฟต์แวร์ ไม่แทนการสแกนกระดาษจริง
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </div>
      )}

      {activeTab === 'data' && (
        <div className="property-section">
          <h4>Data Source</h4>
          {selected.kind !== 'text' && selected.kind !== 'barcode' ? (
            <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
              Dynamic data binding is available for Text and Barcode objects.
            </p>
          ) : (
            <div className="field-stack">
              <div className="field-stack" style={{ gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Source Type</span>
                <SelectField
                  ariaLabel="Data Source Type"
                  value={currentBinding.sourceType}
                  onChange={(val) => {
                    const nextType = val as DataSourceType;
                    const patch: Partial<DataBinding> = { sourceType: nextType };
                    if (nextType === 'fixed' && currentBinding.fixedValue === undefined) {
                      patch.fixedValue = selected.content;
                    } else if (nextType === 'datasource' && !currentBinding.fieldName) {
                      patch.fieldName = doc.variables?.[0]?.name || selected.name || 'SKU';
                      patch.fallbackValue = selected.content;
                    } else if (nextType === 'datetime' && !currentBinding.dateFormat) {
                      patch.dateFormat = 'YYYY-MM-DD';
                      patch.offsetDays = 0;
                    } else if (nextType === 'serialize') {
                      patch.serialStart = currentBinding.serialStart ?? 1;
                      patch.serialStep = currentBinding.serialStep ?? 1;
                      patch.serialDigits = currentBinding.serialDigits ?? 4;
                      patch.serialFormat = currentBinding.serialFormat ?? 'decimal';
                    } else if (nextType === 'function') {
                      patch.functionExpr = currentBinding.functionExpr ?? 'upper';
                      patch.functionInput = currentBinding.functionInput ?? selected.content;
                    }
                    updateDataBinding(patch);
                  }}
                  options={[
                    { value: 'fixed', label: 'Fixed Data', description: 'Static text or barcode value' },
                    { value: 'datasource', label: 'Data Source / Variable', description: 'Bind to CSV column or variable' },
                    { value: 'datetime', label: 'Date / Time', description: 'Dynamic date & expiry offset' },
                    { value: 'serialize', label: 'Serialize (Counter)', description: 'Auto-incrementing serial format' },
                    { value: 'function', label: 'Function / Formula', description: 'Transform, check digit, or ID' },
                  ]}
                />
              </div>

              {currentBinding.sourceType === 'fixed' && (
                <label>
                  <span>Value</span>
                  <input
                    type="text"
                    disabled={selected.locked}
                    value={currentBinding.fixedValue ?? selected.content}
                    onChange={(e) => updateDataBinding({ fixedValue: e.target.value })}
                  />
                </label>
              )}

              {currentBinding.sourceType === 'datasource' && (() => {
                const sources = doc.dataSources ?? [];
                const activeDs =
                  (currentBinding.dataSourceId
                    ? sources.find((d) => d.id === currentBinding.dataSourceId)
                    : undefined) ?? sources[0] ?? null;
                const safeRowIdx = activeDs && activeDs.rows.length > 0
                  ? Math.min(previewRowIdx, activeDs.rows.length - 1)
                  : 0;

                return (
                <>
                  {sources.length === 0 ? (
                    <div
                      style={{
                        border: '1px dashed #9cd4f0',
                        background: '#f2f9fd',
                        borderRadius: 9,
                        padding: 10,
                        display: 'grid',
                        gap: 8,
                      }}
                    >
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: '#0f172a' }}>
                        Connect a Data Source
                      </div>
                      <div style={{ display: 'grid', gap: 5 }}>
                        <button
                          type="button"
                          className="btn-sm"
                          style={{ justifyContent: 'flex-start', gap: 7 }}
                          onClick={() => setDsModal({ open: true, tab: 'file' })}
                        >
                          <FileSpreadsheet size={13} color="#008cd2" />
                          <span>From File (CSV / JSON)</span>
                        </button>
                        <button
                          type="button"
                          className="btn-sm"
                          style={{ justifyContent: 'flex-start', gap: 7 }}
                          onClick={() => setDsModal({ open: true, tab: 'database' })}
                        >
                          <Database size={13} color="#008cd2" />
                          <span>Database (SQLite / SQL)</span>
                        </button>
                        <button
                          type="button"
                          className="btn-sm"
                          style={{ justifyContent: 'flex-start', gap: 7 }}
                          onClick={() => setDsModal({ open: true, tab: 'api' })}
                        >
                          <Globe size={13} color="#008cd2" />
                          <span>REST API / Paste Table</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="field-stack" style={{ gap: 4 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Connected Source</span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="data-chip-btn"
                              onClick={() => setDsModal({ open: true, tab: 'file' })}
                            >
                              <Plus size={10} /> Add
                            </button>
                            {activeDs && (
                              <button
                                type="button"
                                className="data-chip-btn"
                                onClick={() =>
                                  setDsModal({
                                    open: true,
                                    tab:
                                      activeDs.kind === 'sqlite_db'
                                        ? 'database'
                                        : activeDs.kind === 'rest_api'
                                          ? 'api'
                                          : activeDs.kind === 'manual_table'
                                            ? 'paste'
                                            : 'file',
                                  })
                                }
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        </div>
                        <SelectField
                          ariaLabel="Connected Data Source"
                          value={activeDs?.id ?? ''}
                          onChange={(id) => {
                            const picked = sources.find((s) => s.id === id);
                            updateDataBinding({
                              dataSourceId: id,
                              fieldName: picked?.columns[0] ?? currentBinding.fieldName,
                            });
                          }}
                          options={sources.map((s) => ({
                            value: s.id,
                            label: s.name,
                            description: `${s.kind.replace('_', ' ')} · ${s.rows.length} rows`,
                          }))}
                        />
                      </div>

                      {activeDs && activeDs.columns.length > 0 && (
                        <div className="field-stack" style={{ gap: 4 }}>
                          <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Field / Column</span>
                          <SelectField
                            ariaLabel="Data Source Column"
                            value={currentBinding.fieldName ?? activeDs.columns[0]}
                            onChange={(col) => updateDataBinding({ fieldName: col })}
                            options={activeDs.columns.map((col) => ({
                              value: col,
                              label: col,
                              description: activeDs.rows[safeRowIdx]?.[col] ?? '',
                            }))}
                          />
                        </div>
                      )}

                      {activeDs && activeDs.rows.length > 0 && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '5px 8px',
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            borderRadius: 7,
                            fontSize: 11,
                          }}
                        >
                          <span className="tabular-nums" style={{ color: '#475569' }}>
                            Preview Row <strong>{safeRowIdx + 1} / {activeDs.rows.length}</strong>
                          </span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="data-chip-btn"
                              disabled={safeRowIdx <= 0}
                              onClick={() => {
                                const nextIdx = Math.max(0, safeRowIdx - 1);
                                setPreviewRowIdx(nextIdx);
                                updateDataBinding({}, nextIdx);
                              }}
                            >
                              <ChevronLeft size={11} />
                            </button>
                            <button
                              type="button"
                              className="data-chip-btn"
                              disabled={safeRowIdx >= activeDs.rows.length - 1}
                              onClick={() => {
                                const nextIdx = Math.min(activeDs.rows.length - 1, safeRowIdx + 1);
                                setPreviewRowIdx(nextIdx);
                                updateDataBinding({}, nextIdx);
                              }}
                            >
                              <ChevronRight size={11} />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {!activeDs && (
                    <label>
                      <span>Field / Variable Name</span>
                      <input
                        type="text"
                        disabled={selected.locked}
                        placeholder="e.g. SKU, Lot, Product"
                        value={currentBinding.fieldName ?? ''}
                        onChange={(e) => updateDataBinding({ fieldName: e.target.value })}
                      />
                    </label>
                  )}

                  <label>
                    <span>Fallback Value (if empty)</span>
                    <input
                      type="text"
                      disabled={selected.locked}
                      value={currentBinding.fallbackValue ?? ''}
                      onChange={(e) => updateDataBinding({ fallbackValue: e.target.value })}
                    />
                  </label>
                </>
                );
              })()}

              {currentBinding.sourceType === 'datetime' && (() => {
                const presetValues = ['YYYY-MM-DD', 'DD/MM/YYYY', 'YYYYMMDD', 'YYYY-MM-DD HH:mm', 'YYWW', 'ISO'];
                const activeFmt = currentBinding.dateFormat ?? 'YYYY-MM-DD';
                const isCustomFmt = !presetValues.includes(activeFmt);
                return (
                <>
                  <div className="field-stack" style={{ gap: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Date / Time Format</span>
                    <SelectField
                      ariaLabel="Date Time Format"
                      value={isCustomFmt ? '__custom__' : activeFmt}
                      onChange={(val) => {
                        if (val === '__custom__') {
                          updateDataBinding({ dateFormat: isCustomFmt ? activeFmt : 'DD-MMM-YYYY HH:mm' });
                        } else {
                          updateDataBinding({ dateFormat: val });
                        }
                      }}
                      options={[
                        { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (2026-12-11)' },
                        { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY (11/12/2026)' },
                        { value: 'YYYYMMDD', label: 'YYYYMMDD (20261211)' },
                        { value: 'YYYY-MM-DD HH:mm', label: 'YYYY-MM-DD HH:mm' },
                        { value: 'YYWW', label: 'YYWW (Year-Week)' },
                        { value: 'ISO', label: 'ISO 8601' },
                        { value: '__custom__', label: 'Custom Format...', description: 'Define your own tokens' },
                      ]}
                    />
                  </div>
                  {isCustomFmt && (
                    <div className="field-stack" style={{ gap: 5 }}>
                      <label>
                        <span>Custom Format Pattern</span>
                        <input
                          type="text"
                          aria-label="Custom Date Time Format"
                          disabled={selected.locked}
                          placeholder="e.g. DD-MMM-YYYY HH:mm"
                          value={activeFmt}
                          onChange={(e) => updateDataBinding({ dateFormat: e.target.value })}
                        />
                      </label>
                      <div className="data-chip-row">
                        {['DD-MMM-YYYY', 'YYDDD', 'YYYY/MM/DD HH:mm', 'DD.MM.YY'].map((ex) => (
                          <button
                            key={ex}
                            type="button"
                            className={`data-chip-btn ${activeFmt === ex ? 'active' : ''}`}
                            onClick={() => updateDataBinding({ dateFormat: ex })}
                          >
                            {ex}
                          </button>
                        ))}
                      </div>
                      <span style={{ fontSize: 10, color: '#64748b', lineHeight: 1.35 }}>
                        Tokens: YYYY, YY, MMM, MM, DD, HH, mm, ss, WW, DDD
                      </span>
                    </div>
                  )}
                  <div className="field-stack" style={{ gap: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Offset Days (+ / -)</span>
                    <NumberField
                      ariaLabel="Offset Days"
                      disabled={selected.locked}
                      value={currentBinding.offsetDays ?? 0}
                      onChange={(val) => updateDataBinding({ offsetDays: val })}
                    />
                  </div>
                </>
                );
              })()}

              {currentBinding.sourceType === 'serialize' && (
                <>
                  <div className="field-stack" style={{ gap: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Serial Format</span>
                    <SelectField
                      ariaLabel="Serial Format"
                      value={currentBinding.serialFormat ?? 'decimal'}
                      onChange={(val) => updateDataBinding({ serialFormat: val as SerialFormat })}
                      options={[
                        { value: 'decimal', label: 'Decimal (0001, 0002...)' },
                        { value: 'hex', label: 'Hexadecimal (0001..00FF)' },
                        { value: 'alpha', label: 'Alphanumeric (A001, A002...)' },
                      ]}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Start #</span>
                      <NumberField
                        ariaLabel="Serial Start"
                        compact
                        min={0}
                        disabled={selected.locked}
                        value={currentBinding.serialStart ?? 1}
                        onChange={(val) => updateDataBinding({ serialStart: val })}
                      />
                    </div>
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Step</span>
                      <NumberField
                        ariaLabel="Serial Step"
                        compact
                        min={1}
                        disabled={selected.locked}
                        value={currentBinding.serialStep ?? 1}
                        onChange={(val) => updateDataBinding({ serialStep: val })}
                      />
                    </div>
                    <div className="field-stack" style={{ gap: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Digits</span>
                      <NumberField
                        ariaLabel="Serial Digits"
                        compact
                        min={1}
                        max={16}
                        disabled={selected.locked}
                        value={currentBinding.serialDigits ?? 4}
                        onChange={(val) => updateDataBinding({ serialDigits: val })}
                      />
                    </div>
                  </div>
                  <div className="data-chip-row">
                    {[3, 4, 6, 8].map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`data-chip-btn ${(currentBinding.serialDigits ?? 4) === d ? 'active' : ''}`}
                        onClick={() => updateDataBinding({ serialDigits: d })}
                      >
                        {d} digits
                      </button>
                    ))}
                  </div>
                </>
              )}

              {currentBinding.sourceType === 'function' && (
                <>
                  <div className="field-stack" style={{ gap: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Function</span>
                    <SelectField
                      ariaLabel="Data Function"
                      value={currentBinding.functionExpr ?? 'upper'}
                      onChange={(val) => updateDataBinding({ functionExpr: val as DataFunctionKind })}
                      options={[
                        { value: 'upper', label: 'UPPERCASE(input)' },
                        { value: 'lower', label: 'lowercase(input)' },
                        { value: 'trim', label: 'TRIM(input)' },
                        { value: 'ean_checkdigit', label: 'EAN-13 Check Digit (12d)' },
                        { value: 'concat_size', label: 'Label Size (W×Hmm)' },
                        { value: 'uuid_short', label: 'Short Batch ID' },
                      ]}
                    />
                  </div>
                  {currentBinding.functionExpr !== 'concat_size' &&
                    currentBinding.functionExpr !== 'uuid_short' && (
                      <label>
                        <span>Input (supports {'{{var}}'})</span>
                        <input
                          type="text"
                          disabled={selected.locked}
                          value={currentBinding.functionInput ?? ''}
                          onChange={(e) => updateDataBinding({ functionInput: e.target.value })}
                        />
                      </label>
                    )}
                </>
              )}

              <div className="field-grid">
                <label>
                  <span>Prefix</span>
                  <input
                    type="text"
                    disabled={selected.locked}
                    placeholder="e.g. SN-"
                    value={currentBinding.prefix ?? ''}
                    onChange={(e) => updateDataBinding({ prefix: e.target.value })}
                  />
                </label>
                <label>
                  <span>Suffix</span>
                  <input
                    type="text"
                    disabled={selected.locked}
                    placeholder="e.g. -TH"
                    value={currentBinding.suffix ?? ''}
                    onChange={(e) => updateDataBinding({ suffix: e.target.value })}
                  />
                </label>
              </div>

              <div className="data-output-preview">
                <span>Resolved Output Preview</span>
                <code>{resolveDataBinding(currentBinding, { doc, recordIndex: previewRowIdx }) || '(empty)'}</code>
              </div>
            </div>
          )}
        </div>
      )}

      {dsModal.open && (
        <DataSourceDialog
          initialTab={dsModal.tab}
          onConnect={handleConnectDataSource}
          onClose={() => setDsModal({ open: false, tab: 'file' })}
        />
      )}

      {activeTab === 'position' && (() => {
        const anchor = getAnchorMeta(selected.positionAnchor);
        const anchorX = Number((selected.x + selected.width * anchor.ax).toFixed(2));
        const anchorY = Number((selected.y + selected.height * anchor.ay).toFixed(2));
        const posLocked = Boolean(selected.locked || selected.positionLocked);

        return (
          <>
            <div className="property-section">
              <h4>Reference Point</h4>
              <div className="anchor-box-card">
                <div
                  style={{
                    position: 'relative',
                    width: 132,
                    height: 68,
                    border: `1.5px solid ${selected.positionLocked ? '#f59e0b' : '#94a3b8'}`,
                    background: '#ffffff',
                    borderRadius: 4,
                    boxShadow: 'inset 0 0 0 1px rgba(148,163,184,0.08)',
                  }}
                >
                  {/* Subtle center crosshairs */}
                  <div
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: 0,
                      bottom: 0,
                      borderLeft: '1px dashed #e2e8f0',
                      pointerEvents: 'none',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: '50%',
                      left: 0,
                      right: 0,
                      borderTop: '1px dashed #e2e8f0',
                      pointerEvents: 'none',
                    }}
                  />
                  {ANCHOR_POINTS.map((pt) => {
                    const isCurrent = anchor.id === pt.id;
                    const activeColor = selected.positionLocked ? '#d97706' : '#008cd2';
                    return (
                      <button
                        key={pt.id}
                        type="button"
                        title={pt.label}
                        aria-label={`Anchor ${pt.label}`}
                        disabled={selected.locked}
                        onClick={() => update({ positionAnchor: pt.id as AnchorPoint })}
                        style={{
                          position: 'absolute',
                          left: `${pt.ax * 100}%`,
                          top: `${pt.ay * 100}%`,
                          transform: 'translate(-50%, -50%)',
                          width: isCurrent ? 16 : 12,
                          height: isCurrent ? 16 : 12,
                          minWidth: 0,
                          minHeight: 0,
                          lineHeight: 0,
                          padding: 0,
                          borderRadius: '50%',
                          border: isCurrent
                            ? `2.5px solid #ffffff`
                            : '1.5px solid #64748b',
                          background: isCurrent ? activeColor : '#ffffff',
                          boxShadow: isCurrent
                            ? `0 0 0 2px ${activeColor}`
                            : '0 1px 2px rgba(15,23,42,0.12)',
                          cursor: selected.locked ? 'not-allowed' : 'pointer',
                          zIndex: isCurrent ? 2 : 1,
                          transition: 'all 0.12s ease',
                        }}
                      />
                    );
                  })}
                </div>
                <span style={{ marginTop: 12, fontSize: 11, fontWeight: 600, color: selected.positionLocked ? '#b45309' : '#008cd2' }}>
                  {anchor.label} {selected.positionLocked ? '· Locked' : ''}
                </span>
              </div>

              <h4>Position & Size ({doc.settings.unit})</h4>
              <div className="field-grid">
                <div className="field-stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>X ({anchor.label})</span>
                  <NumberField
                    ariaLabel="X position"
                    compact
                    step={unitStep(doc.settings.unit)}
                    disabled={posLocked}
                    value={fromMm(anchorX, doc.settings.unit, doc.settings.dpi)}
                    onChange={(val) => {
                      const valMm = toMm(val, doc.settings.unit, doc.settings.dpi);
                      update({ x: Number((valMm - selected.width * anchor.ax).toFixed(2)) });
                    }}
                  />
                </div>
                <div className="field-stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Y ({anchor.label})</span>
                  <NumberField
                    ariaLabel="Y position"
                    compact
                    step={unitStep(doc.settings.unit)}
                    disabled={posLocked}
                    value={fromMm(anchorY, doc.settings.unit, doc.settings.dpi)}
                    onChange={(val) => {
                      const valMm = toMm(val, doc.settings.unit, doc.settings.dpi);
                      update({ y: Number((valMm - selected.height * anchor.ay).toFixed(2)) });
                    }}
                  />
                </div>
                <div className="field-stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Width</span>
                  <NumberField
                    ariaLabel="Object width"
                    compact
                    step={unitStep(doc.settings.unit)}
                    min={fromMm(1, doc.settings.unit, doc.settings.dpi)}
                    disabled={selected.locked}
                    value={fromMm(selected.width, doc.settings.unit, doc.settings.dpi)}
                    onChange={(val) => {
                      const nw = Math.max(1, toMm(val, doc.settings.unit, doc.settings.dpi));
                      update({
                        width: nw,
                        x: Number((anchorX - nw * anchor.ax).toFixed(2)),
                      });
                    }}
                  />
                </div>
                <div className="field-stack" style={{ gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Height</span>
                  <NumberField
                    ariaLabel="Object height"
                    compact
                    step={unitStep(doc.settings.unit)}
                    min={fromMm(1, doc.settings.unit, doc.settings.dpi)}
                    disabled={selected.locked}
                    value={fromMm(selected.height, doc.settings.unit, doc.settings.dpi)}
                    onChange={(val) => {
                      const nh = Math.max(1, toMm(val, doc.settings.unit, doc.settings.dpi));
                      update({
                        height: nh,
                        y: Number((anchorY - nh * anchor.ay).toFixed(2)),
                      });
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="property-section property-section-footer">
              <h4>Locking</h4>
              <div className="field-stack">
                <button
                  type="button"
                  className={`property-toggle-row ${selected.positionLocked ? 'amber' : ''}`}
                  disabled={selected.locked}
                  onClick={() => update({ positionLocked: !selected.positionLocked })}
                  style={{ cursor: selected.locked ? 'not-allowed' : 'pointer' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <MapPin size={13} />
                    <span>Lock Position ({anchor.label})</span>
                  </span>
                  <span style={{ fontSize: 10.5, opacity: 0.85 }}>
                    {selected.positionLocked ? 'Locked' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`property-toggle-row ${selected.locked ? 'dark' : ''}`}
                  onClick={() => update({ locked: !selected.locked })}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {selected.locked ? <Lock size={13} /> : <Unlock size={13} />}
                    <span>Lock All (Position & Edit)</span>
                  </span>
                  <span style={{ fontSize: 10.5, opacity: 0.85 }}>
                    {selected.locked ? 'Locked' : 'Off'}
                  </span>
                </button>
              </div>
            </div>
          </>
        );
      })()}

      {activeTab === 'general' && selected.kind === 'text' && (
        <div className="property-section">
          <h4>Typography</h4>
          <div className="field-stack" style={{ marginBottom: 8 }}>
            <label>
              <span>Font family ({FONT_OPTIONS.length})</span>
              <FontPickerDropdown
                value={selected.fontName || 'Noto Sans'}
                disabled={selected.locked}
                placement="down"
                onChange={(fontName) => update({ fontName })}
              />
            </label>
          </div>
          <div className="field-grid">
            <div className="field-stack" style={{ gap: 4 }}>
              <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Size (mm)</span>
              <NumberField
                ariaLabel="Font Size (mm)"
                step={1}
                min={1}
                max={30}
                disabled={selected.locked}
                value={Math.max(1, Math.round(selected.fontSize))}
                onChange={(val) => update({ fontSize: Math.max(1, Math.round(val)) })}
              />
            </div>
            <label>
              <span>Style</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className={`context-prop-btn ${selected.bold ? 'chosen' : ''}`}
                  disabled={selected.locked}
                  onClick={() => update({ bold: !selected.bold })}
                >
                  <b>B</b>
                </button>
                <button
                  type="button"
                  className={`context-prop-btn ${selected.italic ? 'chosen' : ''}`}
                  disabled={selected.locked}
                  onClick={() => update({ italic: !selected.italic })}
                >
                  <i>I</i>
                </button>
                <button
                  type="button"
                  className={`context-prop-btn ${selected.underline ? 'chosen' : ''}`}
                  disabled={selected.locked}
                  onClick={() => update({ underline: !selected.underline })}
                >
                  <u>U</u>
                </button>
              </div>
            </label>
          </div>
          <div className="property-row" style={{ marginTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className={`property-chip-btn ${selected.autoSize !== false ? 'chosen' : ''}`}
                disabled={selected.locked}
                onClick={() => update({ autoSize: selected.autoSize === false })}
                title="Toggle Auto Size (turn off to align & wrap within box)"
              >
                <span>Auto Size</span>
              </button>
              <button
                type="button"
                className={`context-prop-btn ${selected.inverted ? 'chosen' : ''}`}
                disabled={selected.locked}
                onClick={() => update({ inverted: !selected.inverted })}
                title="Inverse (พื้นดำตัวขาว)"
                aria-label="Toggle inverse background"
              >
                <Contrast size={13} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 3 }}>
              {([
                { val: 'left', icon: AlignLeft, label: 'Align text left' },
                { val: 'center', icon: AlignCenter, label: 'Align text center' },
                { val: 'right', icon: AlignRight, label: 'Align text right' },
              ] as const).map((al) => {
                const Icon = al.icon;
                const active = (selected.textAlign ?? 'left') === al.val;
                return (
                  <button
                    key={al.val}
                    type="button"
                    title={selected.autoSize !== false ? 'Turn off Auto Size to align text' : al.label}
                    aria-label={al.label}
                    disabled={selected.locked || selected.autoSize !== false}
                    className={`context-prop-btn ${active ? 'chosen' : ''}`}
                    onClick={() => update({ textAlign: al.val as TextAlign })}
                  >
                    <Icon size={13} />
                  </button>
                );
              })}
              <button
                type="button"
                title={selected.autoSize !== false ? 'Turn off Auto Size to enable word wrap' : 'Toggle word wrap'}
                aria-label="Toggle word wrap"
                disabled={selected.locked || selected.autoSize !== false}
                className={`context-prop-btn ${selected.wordWrap ? 'chosen' : ''}`}
                onClick={() => update({ wordWrap: !selected.wordWrap })}
              >
                <WrapText size={13} />
              </button>
            </div>
          </div>
        </div>
      )}
      {activeTab === 'general' && (
        <div className="property-section property-section-footer">
          <h4>Align on Label</h4>
          <div className="field-grid">
            <button
              type="button"
              className="property-chip-btn"
              style={{ justifyContent: 'center', width: '100%' }}
              disabled={selected.locked || selected.positionLocked}
              onClick={() =>
                update({ x: Number(((doc.width - selected.width) / 2).toFixed(2)) })
              }
            >
              <AlignCenterHorizontal size={13} />
              <span>Center X</span>
            </button>
            <button
              type="button"
              className="property-chip-btn"
              style={{ justifyContent: 'center', width: '100%' }}
              disabled={selected.locked || selected.positionLocked}
              onClick={() =>
                update({ y: Number(((doc.height - selected.height) / 2).toFixed(2)) })
              }
            >
              <AlignCenterVertical size={13} />
              <span>Center Y</span>
            </button>
          </div>
        </div>
      )}
      </div>
    </aside>
  );
};
