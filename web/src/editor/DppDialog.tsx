import React, { useEffect, useState } from 'react';
import bwipjs from 'bwip-js/browser';
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  Database,
  ExternalLink,
  Layers,
  Leaf,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { generateDppLink, recordPrintJob } from '../bridge';
import { SelectField } from '../components/SelectField';
import { NumberField } from '../components/NumberField';
import type { DigitalProductPassport, DppBatchItem, DppRecord } from '../types';

const API_BASE = 'http://127.0.0.1:3100';

interface DppDialogProps {
  onClose: () => void;
  onInsertQr: (digitalLink: string, gtin: string) => void;
  onCreateFullLabel: (dpp: DigitalProductPassport) => Promise<void>;
}

const DEFAULT_DPP: DigitalProductPassport = {
  baseUrl: 'http://127.0.0.1:3100',
  gtin: '08850123456787',
  modelCode: 'A5-TOTE-2026',
  batch: 'LOT2026A',
  serial: 'SN0001',
  status: 'published',
  esprCategory: 'Textiles & Apparel',
  productName: 'Eco Cotton Tote',
  manufacturer: 'Sample Manufacturer Co., Ltd.',
  manufacturerGln: '8850123000001',
  contactEmail: 'compliance@example.com',
  originCountry: 'TH',
  materials: '80% Organic Cotton, 20% Recycled PET',
  materialBreakdown: [
    { material: 'Organic Cotton', percentage: 80, recycledPercentage: 0, origin: 'TH' },
    { material: 'Recycled PET', percentage: 20, recycledPercentage: 100, origin: 'TH' },
  ],
  substancesOfConcern: 'None (REACH SVHC < 0.1%)',
  carbonFootprintKg: 1.4,
  waterFootprintLiters: 420,
  repairabilityScore: '8.5/10',
  warrantyMonths: 24,
  certificates: [
    { standard: 'OEKO-TEX Standard 100', certNumber: 'OTX-2026-8841', issuer: 'Hohenstein', validUntil: '2028-12-31' },
    { standard: 'ISO 14067 Carbon Footprint', certNumber: 'ISO-CFP-1192', issuer: 'SGS', validUntil: '2027-12-31' },
  ],
  recyclingInstructions: 'Separate textile & metal ring; recycle PET fibers.',
};

export const DppDialog: React.FC<DppDialogProps> = ({
  onClose,
  onInsertQr,
  onCreateFullLabel,
}) => {
  const [tab, setTab] = useState<'designer' | 'registry' | 'batch'>('designer');
  const [dpp, setDpp] = useState<DigitalProductPassport>(DEFAULT_DPP);
  const [previewLink, setPreviewLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [registry, setRegistry] = useState<DppRecord[]>([]);
  const [loadingRegistry, setLoadingRegistry] = useState(false);

  // Batch serialization state
  const [batchPrefix, setBatchPrefix] = useState('SN-2026-');
  const [batchStart, setBatchStart] = useState(1);
  const [batchCount, setBatchCount] = useState(10);
  const [batchItems, setBatchItems] = useState<DppBatchItem[]>([]);

  useEffect(() => {
    generateDppLink(dpp)
      .then((uri) => {
        setPreviewLink(uri);
        setLinkError(null);
      })
      .catch((err) => setLinkError(String(err)));
  }, [dpp]);

  const loadRegistry = async () => {
    setLoadingRegistry(true);
    try {
      const res = await fetch(`${API_BASE}/api/passports`);
      if (res.ok) {
        setRegistry(await res.json());
      }
    } catch {
      // API may not be running in pure frontend mode
    } finally {
      setLoadingRegistry(false);
    }
  };

  useEffect(() => {
    if (tab === 'registry') loadRegistry();
  }, [tab]);

  const publishToRegistry = async () => {
    setStatusMsg(null);
    const materialsSummary =
      (dpp.materialBreakdown ?? []).length > 0
        ? (dpp.materialBreakdown ?? []).map((m) => `${m.percentage}% ${m.material}`).join(', ')
        : dpp.materials;
    const payload: DigitalProductPassport = { ...dpp, materials: materialsSummary };

    const res = await fetch(`${API_BASE}/api/passports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await res.text());
    }
    const saved: DppRecord = await res.json();
    setStatusMsg(`Published to DPP Registry (${saved.gtin14}) — ${saved.digitalLink}`);
    return saved;
  };

  const materialSum = (dpp.materialBreakdown ?? []).reduce((s, m) => s + (m.percentage || 0), 0);

  return (
    <div
      className="atelier"
      style={{
        height: '100dvh',
        overflowY: 'auto',
        background: '#faf9f6',
        color: '#202124',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Minimal Sticky Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          background: 'rgba(250, 249, 246, 0.92)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid #ecebe7',
          height: 68,
          padding: '0 32px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <button
            onClick={onClose}
            style={{ border: '0', background: 'transparent', padding: '0 8px', color: '#55595f' }}
          >
            <ArrowLeft size={16} />
            <span>กลับ</span>
          </button>
          <div style={{ width: 1, height: 18, background: '#e5e4e1' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} color="#008cd2" />
            <div>
              <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.2px' }}>
                Digital Product Passport
              </div>
              <div style={{ fontSize: 11, color: '#777a80' }}>
                EU ESPR · GS1 Digital Link · Post-Quantum Cloud
              </div>
            </div>
          </div>
        </div>

        {/* Segmented Tab Switcher */}
        <div
          style={{
            display: 'inline-flex',
            background: '#f0efeb',
            padding: 3,
            borderRadius: 10,
            gap: 2,
          }}
        >
          {([
            { id: 'designer', label: 'ESPR Designer', icon: Leaf },
            { id: 'registry', label: 'DPP Registry', icon: Database },
            { id: 'batch', label: 'Batch Serialization', icon: Layers },
          ] as const).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                style={{
                  minHeight: 30,
                  fontSize: 12,
                  padding: '0 14px',
                  border: 0,
                  borderRadius: 8,
                  background: active ? '#ffffff' : 'transparent',
                  color: active ? '#202124' : '#777a80',
                  boxShadow: active ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
                }}
                onClick={() => setTab(t.id)}
              >
                <Icon size={13} /> {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'designer' ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              disabled={Boolean(linkError) || materialSum > 100}
              style={{ background: 'transparent', borderColor: '#e5e4e1', fontSize: 12 }}
              onClick={async () => {
                try {
                  await publishToRegistry();
                } catch (err) {
                  setStatusMsg(`Publish failed: ${String(err)}`);
                }
              }}
            >
              <UploadCloud size={14} /> Publish
            </button>
            <button
              disabled={Boolean(linkError)}
              style={{ background: 'transparent', borderColor: '#e5e4e1', fontSize: 12 }}
              onClick={() => {
                onInsertQr(previewLink, dpp.gtin);
                onClose();
              }}
            >
              <QrCode size={14} /> Insert QR
            </button>
            <button
              className="primary"
              disabled={Boolean(linkError) || materialSum > 100}
              style={{ fontSize: 12, padding: '0 16px' }}
              onClick={async () => {
                await publishToRegistry().catch(() => {});
                await onCreateFullLabel(dpp);
                onClose();
              }}
            >
              <Leaf size={14} /> Create DPP Label (60×40)
            </button>
          </div>
        ) : (
          <div style={{ width: 140 }} />
        )}
      </header>

      {/* Main Full-Screen Container */}
      <div
        role="region"
        aria-label="Digital Product Passport Platform"
        style={{
          maxWidth: 1100,
          width: '100%',
          margin: '0 auto',
          padding: '28px 32px 64px',
          display: 'grid',
          gap: 20,
        }}
      >

        {statusMsg && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              background: '#e8f5fc',
              color: '#008cd2',
              fontSize: 12,
              marginBottom: 12,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>{statusMsg}</span>
            <button style={{ minHeight: 24, padding: '0 8px' }} onClick={() => setStatusMsg(null)}>×</button>
          </div>
        )}

        {/* Scrollable Content */}
        <div style={{ flex: 1, overflowY: 'auto', paddingRight: 4 }}>
          {tab === 'designer' && (
            <div style={{ display: 'grid', gap: 14 }}>
              <div className="field-grid">
                <label>
                  <span>Product Name</span>
                  <input value={dpp.productName} onChange={(e) => setDpp({ ...dpp, productName: e.target.value })} />
                </label>
                <div style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>ESPR Category</span>
                  <SelectField
                    ariaLabel="ESPR Category"
                    value={dpp.esprCategory ?? 'Textiles & Apparel'}
                    onChange={(val) => setDpp({ ...dpp, esprCategory: val })}
                    options={[
                      { value: 'Textiles & Apparel', label: 'Textiles & Apparel' },
                      { value: 'Electronics & ICT', label: 'Electronics & ICT' },
                      { value: 'Batteries', label: 'Batteries' },
                      { value: 'Packaging', label: 'Packaging' },
                      { value: 'Industrial Goods', label: 'Industrial Goods' },
                    ]}
                  />
                </div>
                <label>
                  <span>GTIN (8/12/13/14 digits)</span>
                  <input value={dpp.gtin} onChange={(e) => setDpp({ ...dpp, gtin: e.target.value })} />
                </label>
                <label>
                  <span>Model Code</span>
                  <input value={dpp.modelCode ?? ''} onChange={(e) => setDpp({ ...dpp, modelCode: e.target.value })} />
                </label>
                <label>
                  <span>Batch / Lot (AI 10)</span>
                  <input value={dpp.batch ?? ''} onChange={(e) => setDpp({ ...dpp, batch: e.target.value })} />
                </label>
                <label>
                  <span>Serial (AI 21)</span>
                  <input value={dpp.serial ?? ''} onChange={(e) => setDpp({ ...dpp, serial: e.target.value })} />
                </label>
                <label>
                  <span>Manufacturer</span>
                  <input value={dpp.manufacturer} onChange={(e) => setDpp({ ...dpp, manufacturer: e.target.value })} />
                </label>
                <label>
                  <span>Manufacturer GLN</span>
                  <input value={dpp.manufacturerGln ?? ''} onChange={(e) => setDpp({ ...dpp, manufacturerGln: e.target.value })} />
                </label>
                <label>
                  <span>Origin Country (ISO)</span>
                  <input value={dpp.originCountry} onChange={(e) => setDpp({ ...dpp, originCountry: e.target.value })} />
                </label>
                <label>
                  <span>Compliance Email</span>
                  <input value={dpp.contactEmail ?? ''} onChange={(e) => setDpp({ ...dpp, contactEmail: e.target.value })} />
                </label>
              </div>

              {/* Material Breakdown */}
              <div style={{ border: '1px solid #e5e4e1', borderRadius: 12, padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 12 }}>
                    Material Breakdown (รวม {materialSum}% {materialSum > 100 ? '— เกิน 100%!' : ''})
                  </strong>
                  <button
                    type="button"
                    style={{ minHeight: 28, fontSize: 11 }}
                    onClick={() =>
                      setDpp({
                        ...dpp,
                        materialBreakdown: [
                          ...(dpp.materialBreakdown ?? []),
                          { material: 'Material', percentage: 10, recycledPercentage: 0, origin: dpp.originCountry },
                        ],
                      })
                    }
                  >
                    <Plus size={12} /> Add Material
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 32px', gap: 6, marginBottom: 4, fontSize: 10, color: '#777a80', fontWeight: 600 }}>
                  <span>Material</span>
                  <span>%</span>
                  <span>Recycled %</span>
                  <span>Origin</span>
                  <span />
                </div>
                {(dpp.materialBreakdown ?? []).map((m, idx) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 32px', gap: 6, marginBottom: 6 }}>
                    <input
                      placeholder="Material"
                      value={m.material}
                      onChange={(e) => {
                        const next = [...(dpp.materialBreakdown ?? [])];
                        next[idx] = { ...m, material: e.target.value };
                        setDpp({ ...dpp, materialBreakdown: next });
                      }}
                    />
                    <NumberField
                      ariaLabel="Material percentage"
                      compact
                      min={0}
                      max={100}
                      value={m.percentage}
                      onChange={(val) => {
                        const next = [...(dpp.materialBreakdown ?? [])];
                        next[idx] = { ...m, percentage: val };
                        setDpp({ ...dpp, materialBreakdown: next });
                      }}
                    />
                    <NumberField
                      ariaLabel="Recycled percentage"
                      compact
                      min={0}
                      max={100}
                      value={m.recycledPercentage}
                      onChange={(val) => {
                        const next = [...(dpp.materialBreakdown ?? [])];
                        next[idx] = { ...m, recycledPercentage: val };
                        setDpp({ ...dpp, materialBreakdown: next });
                      }}
                    />
                    <input
                      placeholder="Origin"
                      value={m.origin}
                      onChange={(e) => {
                        const next = [...(dpp.materialBreakdown ?? [])];
                        next[idx] = { ...m, origin: e.target.value };
                        setDpp({ ...dpp, materialBreakdown: next });
                      }}
                    />
                    <button
                      type="button"
                      className="context-prop-btn"
                      onClick={() =>
                        setDpp({
                          ...dpp,
                          materialBreakdown: (dpp.materialBreakdown ?? []).filter((_, i) => i !== idx),
                        })
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Sustainability & Compliance */}
              <div className="field-grid">
                <div style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Carbon Footprint (kg CO2e)</span>
                  <NumberField
                    ariaLabel="Carbon Footprint (kg CO2e)"
                    step={0.1}
                    min={0}
                    value={dpp.carbonFootprintKg ?? 0}
                    onChange={(val) => setDpp({ ...dpp, carbonFootprintKg: val })}
                  />
                </div>
                <div style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Water Footprint (Liters)</span>
                  <NumberField
                    ariaLabel="Water Footprint (Liters)"
                    min={0}
                    value={dpp.waterFootprintLiters ?? 0}
                    onChange={(val) => setDpp({ ...dpp, waterFootprintLiters: val })}
                  />
                </div>
                <label>
                  <span>Repairability Score</span>
                  <input value={dpp.repairabilityScore ?? ''} onChange={(e) => setDpp({ ...dpp, repairabilityScore: e.target.value })} />
                </label>
                <div style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Warranty (Months)</span>
                  <NumberField
                    ariaLabel="Warranty (Months)"
                    min={0}
                    value={dpp.warrantyMonths ?? 12}
                    onChange={(val) => setDpp({ ...dpp, warrantyMonths: val })}
                  />
                </div>
              </div>

              <div className="field-stack">
                <label>
                  <span>Substances of Concern (REACH / SVHC)</span>
                  <input value={dpp.substancesOfConcern ?? ''} onChange={(e) => setDpp({ ...dpp, substancesOfConcern: e.target.value })} />
                </label>
                <label>
                  <span>Recycling Instructions</span>
                  <input value={dpp.recyclingInstructions} onChange={(e) => setDpp({ ...dpp, recyclingInstructions: e.target.value })} />
                </label>
                <label>
                  <span>Passport Resolver Base URL</span>
                  <input value={dpp.baseUrl} onChange={(e) => setDpp({ ...dpp, baseUrl: e.target.value })} />
                </label>
              </div>

              {/* GS1 Digital Link Preview */}
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: linkError || materialSum > 100 ? '#fef2f2' : '#e8f5fc',
                  border: `1px solid ${linkError || materialSum > 100 ? '#fecaca' : '#9cd4f0'}`,
                  fontSize: 12,
                }}
              >
                <div style={{ fontWeight: 700, color: linkError ? '#d32f2f' : '#008cd2', marginBottom: 4 }}>
                  GS1 Digital Link URI
                </div>
                <code style={{ wordBreak: 'break-all' }}>{linkError || previewLink}</code>
              </div>
            </div>
          )}

          {tab === 'registry' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  SQLite Persistent Registry ({registry.length} passports)
                </span>
                <button style={{ minHeight: 28, fontSize: 12 }} onClick={loadRegistry} disabled={loadingRegistry}>
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>

              {registry.length === 0 ? (
                <p style={{ fontSize: 13, color: '#64748b' }}>
                  ยังไม่มีรายการใน Registry (กด Publish to DPP Registry ในแท็บ Designer เพื่อบันทึก)
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {registry.map((rec) => (
                    <div
                      key={rec.key}
                      style={{
                        border: '1px solid #e5e4e1',
                        borderRadius: 12,
                        padding: 12,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <strong>{rec.passport.productName}</strong>
                          <span
                            className="status-pill"
                            style={{
                              background: rec.passport.status === 'recalled' ? '#fef2f2' : '#e8f5fc',
                              color: rec.passport.status === 'recalled' ? '#dc2626' : '#008cd2',
                            }}
                          >
                            {rec.passport.status ?? 'published'}
                          </span>
                          <span style={{ fontSize: 11, color: '#64748b' }}>Scans: {rec.scanCount}</span>
                        </div>
                        <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                          GTIN: {rec.gtin14} · {rec.passport.batch ?? '—'} / {rec.passport.serial ?? '—'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button
                          style={{ minHeight: 28, fontSize: 11 }}
                          onClick={() => window.open(rec.digitalLink, '_blank')}
                        >
                          <ExternalLink size={12} /> Portal
                        </button>
                        <button
                          style={{ minHeight: 28, fontSize: 11 }}
                          onClick={async () => {
                            const nextStatus = rec.passport.status === 'recalled' ? 'published' : 'recalled';
                            await fetch(`${API_BASE}/api/passports/${rec.gtin14}/status`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                status: nextStatus,
                                reason: nextStatus === 'recalled' ? 'Safety recall issued' : 'Reactivated',
                              }),
                            });
                            loadRegistry();
                          }}
                        >
                          {rec.passport.status === 'recalled' ? (
                            <>
                              <CheckCircle2 size={12} /> Reactivate
                            </>
                          ) : (
                            <>
                              <AlertOctagon size={12} /> Recall
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'batch' && (
            <div style={{ display: 'grid', gap: 12 }}>
              <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>
                สร้าง Serial Number (`AI 21`) จำนวนมากสำหรับล็อตการผลิตนี้และลงทะเบียนเข้า SQLite Registry อัตโนมัติ
              </p>
              <div className="field-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
                <label>
                  <span>Serial Prefix</span>
                  <input value={batchPrefix} onChange={(e) => setBatchPrefix(e.target.value)} />
                </label>
                <div style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Start #</span>
                  <NumberField ariaLabel="Batch Start" min={0} value={batchStart} onChange={setBatchStart} />
                </div>
                <div style={{ display: 'grid', gap: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: '#50555a' }}>Count (max 500)</span>
                  <NumberField ariaLabel="Batch Count" min={1} max={500} value={batchCount} onChange={setBatchCount} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="primary"
                  onClick={async () => {
                    const res = await fetch(`${API_BASE}/api/batch`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        passport: dpp,
                        prefix: batchPrefix,
                        start: batchStart,
                        count: batchCount,
                      }),
                    });
                    if (res.ok) {
                      const items: DppBatchItem[] = await res.json();
                      setBatchItems(items);
                      setStatusMsg(`Generated ${items.length} serialized DPP passports!`);
                    }
                  }}
                >
                  <Layers size={14} /> Generate {batchCount} Serialized Passports
                </button>
                {batchItems.length > 0 && (
                  <>
                    <button
                      onClick={() => {
                        const csv = ['serial,gs1_digital_link', ...batchItems.map((i) => `${i.serial},${i.digitalLink}`)].join('\n');
                        const blob = new Blob([csv], { type: 'text/csv' });
                        const u = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = u;
                        a.download = `dpp-batch-${dpp.gtin}.csv`;
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(u), 1000);
                      }}
                    >
                      Export CSV ({batchItems.length})
                    </button>
                    <button
                      className="primary"
                      onClick={async () => {
                        await recordPrintJob({
                          printerName: 'DPP Batch Queue',
                          widthMm: 60,
                          heightMm: 40,
                          gapMm: 2,
                          copies: batchItems.length,
                          dpi: 203,
                          mediaType: 'thermal_transfer',
                          status: 'spooled',
                        }).catch(() => {});

                        const cards = batchItems
                          .map((item) => {
                            let svg = '';
                            try {
                              svg = bwipjs.toSVG({ bcid: 'qrcode', text: item.digitalLink, scale: 2 });
                            } catch {
                              svg = '';
                            }
                            return `<div class="lbl"><div class="meta"><strong>${dpp.productName}</strong><span>${dpp.batch ?? ''} · ${item.serial}</span><small>GTIN ${dpp.gtin}</small></div><div class="qr">${svg}</div></div>`;
                          })
                          .join('');

                        const win = window.open('', '_blank', 'width=820,height=640');
                        if (win) {
                          win.document.write(
                            `<!doctype html><html><head><title>DPP Batch Print (${batchItems.length} labels)</title><style>body{font-family:system-ui,sans-serif;margin:16px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}.lbl{border:1px solid #cbd5e1;border-radius:8px;padding:10px;display:flex;justify-content:space-between;align-items:center;page-break-inside:avoid}.meta{display:flex;flex-direction:column;gap:2px;font-size:11px}.qr{width:56px;height:56px}.qr svg{width:100%;height:100%}</style></head><body><h3>Serialized DPP Batch (${batchItems.length} labels · HMAC-SHA256 Signed)</h3><div class="grid">${cards}</div><script>window.print();</script></body></html>`,
                          );
                          win.document.close();
                        }
                      }}
                    >
                      <Printer size={14} /> Print Serialized Batch ({batchItems.length})
                    </button>
                  </>
                )}
              </div>

              {batchItems.length > 0 && (
                <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid #e5e4e1', borderRadius: 10, padding: 8, fontSize: 11 }}>
                  {batchItems.slice(0, 50).map((item) => (
                    <div key={item.serial} style={{ padding: '4px 0', borderBottom: '1px solid #f0f1ec' }}>
                      <strong>{item.serial}</strong> → <code>{item.digitalLink}</code>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
