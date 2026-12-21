import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Download,
  Layers,
  PackageCheck,
  Printer,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { getPrintHistory, getSupplyAnalytics, seedDemoPrintHistory } from '../bridge';
import type { PeriodUsage, PrintRecord, SupplyAnalyticsReport } from '../types';

interface SupplyHistoryModalProps {
  onClose: () => void;
}

export const SupplyHistoryModal: React.FC<SupplyHistoryModalProps> = ({ onClose }) => {
  const [report, setReport] = useState<SupplyAnalyticsReport | null>(null);
  const [history, setHistory] = useState<PrintRecord[]>([]);
  const [periodTab, setPeriodTab] = useState<'daily' | 'monthly' | 'yearly'>('daily');
  const [busyDemo, setBusyDemo] = useState(false);

  const loadData = async () => {
    const [rep, hist] = await Promise.all([getSupplyAnalytics(), getPrintHistory(50)]);
    setReport(rep);
    setHistory(hist);
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  const summary = report?.summary;
  const periods: PeriodUsage[] =
    periodTab === 'daily'
      ? report?.daily ?? []
      : periodTab === 'monthly'
        ? report?.monthly ?? []
        : report?.yearly ?? [];

  const maxLabels = Math.max(1, ...periods.map((p) => p.labels));
  const topSize = summary?.bySize[0];
  const stickerRolls = summary ? summary.totalLabelMeters / 150 : 0; // ~150m standard roll
  const ribbonRolls = summary ? summary.estimatedRibbonMeters / 300 : 0; // ~300m ribbon roll

  const exportCsv = () => {
    const header = 'id,date,printer,dpi,width_mm,height_mm,gap_mm,copies,meters,media_type,status';
    const rows = history.map((h) => {
      const dt = new Date(h.createdAt * 1000).toISOString();
      const meters = (((h.heightMm + h.gapMm) * h.copies) / 1000).toFixed(3);
      return `${h.id},${dt},"${h.printerName}",${h.dpi},${h.widthMm},${h.heightMm},${h.gapMm},${h.copies},${meters},${h.mediaType},${h.status}`;
    });
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u;
    a.download = `activelabel-supply-ledger.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50,
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Supply Usage & Print Ledger Analytics"
        style={{
          width: 980,
          maxWidth: '95vw',
          maxHeight: '90vh',
          background: '#faf9f6',
          borderRadius: 18,
          padding: 22,
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 64px rgba(0,0,0,0.25)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BarChart3 size={22} color="#008cd2" />
            <div>
              <strong style={{ fontSize: 17 }}>Supply Usage &amp; Print Ledger Analytics</strong>
              <div style={{ fontSize: 11, color: '#64748b' }}>
                วิเคราะห์การใช้สติกเกอร์ &amp; ริบบอน (รายวัน / รายเดือน / รายปี / ขนาด / ประเภท) · PDPA-Safe (ไม่เก็บเนื้อหาฉลาก)
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              disabled={busyDemo}
              onClick={async () => {
                setBusyDemo(true);
                await seedDemoPrintHistory();
                await loadData();
                setBusyDemo(false);
              }}
            >
              <Sparkles size={14} /> จำลองข้อมูลย้อนหลัง (Demo)
            </button>
            <button onClick={exportCsv} disabled={history.length === 0}>
              <Download size={14} /> Export CSV
            </button>
            <button className="context-prop-btn" aria-label="Close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div style={{ flex: 1, overflowY: 'auto', display: 'grid', gap: 14, paddingRight: 4 }}>
          {/* Top 5 KPIs */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 10 }}>
            <div className="ai-settings-box" style={{ background: '#fff', margin: 0 }}>
              <span style={{ fontSize: 11, color: '#64748b' }}>จำนวนดวงที่พิมพ์ทั้งหมด</span>
              <strong style={{ fontSize: 22 }}>{(summary?.totalLabels ?? 0).toLocaleString()} ดวง</strong>
              <span style={{ fontSize: 11, color: '#008cd2' }}>จาก {summary?.totalJobs ?? 0} งานพิมพ์</span>
            </div>
            <div className="ai-settings-box" style={{ background: '#fff', margin: 0 }}>
              <span style={{ fontSize: 11, color: '#64748b' }}>ความยาวสติกเกอร์ที่ใช้</span>
              <strong style={{ fontSize: 22 }}>{(summary?.totalLabelMeters ?? 0).toFixed(2)} m</strong>
              <span style={{ fontSize: 11, color: '#64748b' }}>≈ {stickerRolls.toFixed(2)} ม้วน (150m/ม้วน)</span>
            </div>
            <div className="ai-settings-box" style={{ background: '#fff', margin: 0 }}>
              <span style={{ fontSize: 11, color: '#64748b' }}>ความยาว Ribbon โดยประมาณ</span>
              <strong style={{ fontSize: 22 }}>{(summary?.estimatedRibbonMeters ?? 0).toFixed(2)} m</strong>
              <span style={{ fontSize: 11, color: '#64748b' }}>≈ {ribbonRolls.toFixed(2)} ม้วน (300m/ม้วน)</span>
            </div>
            <div className="ai-settings-box" style={{ background: '#fff', margin: 0 }}>
              <span style={{ fontSize: 11, color: '#64748b' }}>ขนาดที่ใช้มากที่สุด</span>
              <strong style={{ fontSize: 18 }}>{topSize ? topSize.sizeKey : '—'}</strong>
              <span style={{ fontSize: 11, color: '#64748b' }}>
                {topSize ? `${topSize.labels.toLocaleString()} ดวง (${topSize.labelMeters.toFixed(1)} m)` : 'ยังไม่มีข้อมูล'}
              </span>
            </div>
          </div>

          {/* Time-Series Chart Card */}
          <div style={{ background: '#fff', border: '1px solid #e5e4e1', borderRadius: 14, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
                <Calendar size={15} color="#008cd2" />
                <span>แนวโน้มการพิมพ์และใช้ Supply</span>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                {([
                  { id: 'daily', label: 'รายวัน (Daily)' },
                  { id: 'monthly', label: 'รายเดือน (Monthly)' },
                  { id: 'yearly', label: 'รายปี (Yearly)' },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    className={periodTab === t.id ? 'primary' : ''}
                    style={{ minHeight: 28, fontSize: 12, padding: '0 10px' }}
                    onClick={() => setPeriodTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {periods.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center', fontSize: 12, color: '#64748b' }}>
                ยังไม่มีประวัติการพิมพ์ — กดปุ่ม <strong>"จำลองข้อมูลย้อนหลัง (Demo)"</strong> ด้านบนเพื่อดูกราฟวิเคราะห์ได้เลยครับ
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${periods.length}, minmax(54px, 1fr))`, gap: 8, alignItems: 'end', height: 165, paddingTop: 24, overflowX: 'auto' }}>
                {periods.map((p) => {
                  const pct = Math.max(8, Math.round((p.labels / maxLabels) * 100));
                  return (
                    <div
                      key={p.period}
                      title={`${p.period}: ${p.labels.toLocaleString()} ดวง (${p.labelMeters.toFixed(2)} m, ${p.jobs} jobs)`}
                      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: 4 }}
                    >
                      <span style={{ fontSize: 10, fontWeight: 700, color: '#008cd2' }}>
                        {p.labels.toLocaleString()}
                      </span>
                      <div
                        style={{
                          width: '72%',
                          maxWidth: 42,
                          height: `${pct}%`,
                          background: '#008cd2',
                          borderRadius: '6px 6px 2px 2px',
                          minHeight: 8,
                        }}
                      />
                      <span style={{ fontSize: 10, color: '#4f5359', whiteSpace: 'nowrap' }}>
                        {periodTab === 'daily' ? p.period.slice(5) : p.period}
                      </span>
                      <span style={{ fontSize: 9, color: '#94a3b8' }}>{p.labelMeters.toFixed(1)}m</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3-Column Breakdown: Size | Media Type | Printer */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            {/* By Size */}
            <div style={{ background: '#fff', border: '1px solid #e5e4e1', borderRadius: 14, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, marginBottom: 10 }}>
                <Layers size={15} color="#008cd2" />
                <span>แยกตามขนาดสติกเกอร์</span>
              </div>
              {(summary?.bySize ?? []).length === 0 ? (
                <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>ยังไม่มีข้อมูล</p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {(summary?.bySize ?? []).map((s) => {
                    const share = summary?.totalLabels ? (s.labels / summary.totalLabels) * 100 : 0;
                    return (
                      <div key={s.sizeKey}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
                          <strong>{s.sizeKey}</strong>
                          <span>{s.labels.toLocaleString()} ดวง ({share.toFixed(0)}%)</span>
                        </div>
                        <div style={{ height: 6, background: '#eeede9', borderRadius: 999, overflow: 'hidden' }}>
                          <div style={{ width: `${share}%`, height: '100%', background: '#008cd2' }} />
                        </div>
                        <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>
                          {s.labelMeters.toFixed(2)} m · {s.jobs} งาน
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* By Media Type */}
            <div style={{ background: '#fff', border: '1px solid #e5e4e1', borderRadius: 14, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, marginBottom: 10 }}>
                <Tag size={15} color="#008cd2" />
                <span>แยกตามประเภทการพิมพ์ / วัสดุ</span>
              </div>
              {(report?.byMedia ?? []).length === 0 ? (
                <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>ยังไม่มีข้อมูล</p>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {(report?.byMedia ?? []).map((m) => (
                    <div key={m.mediaType}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 3 }}>
                        <strong>
                          {m.mediaType === 'thermal_transfer' ? 'Thermal Transfer (ใช้ Ribbon)' : 'Direct Thermal (ไม่ใช้ Ribbon)'}
                        </strong>
                        <span>{m.sharePct.toFixed(0)}%</span>
                      </div>
                      <div style={{ height: 6, background: '#eeede9', borderRadius: 999, overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${m.sharePct}%`,
                            height: '100%',
                            background: m.mediaType === 'thermal_transfer' ? '#2563eb' : '#f59e0b',
                          }}
                        />
                      </div>
                      <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>
                        {m.labels.toLocaleString()} ดวง · Sticker {m.labelMeters.toFixed(2)} m · Ribbon {m.ribbonMeters.toFixed(2)} m
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* By Printer */}
            <div style={{ background: '#fff', border: '1px solid #e5e4e1', borderRadius: 14, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, marginBottom: 10 }}>
                <Printer size={15} color="#008cd2" />
                <span>แยกตามเครื่องพิมพ์ &amp; DPI</span>
              </div>
              {(report?.byPrinter ?? []).length === 0 ? (
                <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>ยังไม่มีข้อมูล</p>
              ) : (
                <div style={{ display: 'grid', gap: 6 }}>
                  {(report?.byPrinter ?? []).map((p) => (
                    <div
                      key={`${p.printerName}-${p.dpi}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 8px',
                        background: '#faf9f6',
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <strong>{p.printerName}</strong>
                        <div style={{ fontSize: 10, color: '#64748b' }}>{p.dpi} DPI · {p.jobs} jobs</div>
                      </div>
                      <strong>{p.labels.toLocaleString()} ดวง</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Full Print Ledger Table */}
          <div style={{ background: '#fff', border: '1px solid #e5e4e1', borderRadius: 14, padding: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
              Print Ledger ({history.length} รายการล่าสุด)
            </div>
            {history.length === 0 ? (
              <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>ยังไม่มีรายการพิมพ์</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e5e4e1', color: '#64748b', textAlign: 'left' }}>
                      <th style={{ padding: '6px 4px' }}>วันที่ / เวลา</th>
                      <th style={{ padding: '6px 4px' }}>เครื่องพิมพ์</th>
                      <th style={{ padding: '6px 4px' }}>ขนาด</th>
                      <th style={{ padding: '6px 4px' }}>ประเภท</th>
                      <th style={{ padding: '6px 4px' }}>จำนวน</th>
                      <th style={{ padding: '6px 4px' }}>ความยาว</th>
                      <th style={{ padding: '6px 4px' }}>สถานะ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.slice(0, 20).map((h) => {
                      const m = ((h.heightMm + h.gapMm) * h.copies) / 1000;
                      return (
                        <tr key={h.id} style={{ borderBottom: '1px solid #f0f1ec' }}>
                          <td style={{ padding: '6px 4px', whiteSpace: 'nowrap' }}>
                            {new Date(h.createdAt * 1000).toLocaleString('th-TH', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td style={{ padding: '6px 4px' }}>{h.printerName} ({h.dpi} DPI)</td>
                          <td style={{ padding: '6px 4px' }}>{h.widthMm}×{h.heightMm} mm</td>
                          <td style={{ padding: '6px 4px' }}>
                            {h.mediaType === 'thermal_transfer' ? 'Thermal Transfer' : 'Direct Thermal'}
                          </td>
                          <td style={{ padding: '6px 4px', fontWeight: 600 }}>{h.copies.toLocaleString()} ดวง</td>
                          <td style={{ padding: '6px 4px' }}>{m.toFixed(2)} m</td>
                          <td style={{ padding: '6px 4px' }}>
                            <span className="status-pill online">{h.status}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer Reorder CTA */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #e5e4e1', paddingTop: 12, marginTop: 12 }}>
          <span style={{ fontSize: 11, color: '#64748b' }}>
            แนะนำสำหรับ activeLABEL Studio: สเปกหลัก {topSize?.sizeKey ?? '50 × 30 mm'} · ใช้ Ribbon รวม {(summary?.estimatedRibbonMeters ?? 0).toFixed(1)} m
          </span>
          <button
            className="primary"
            onClick={() => {
              alert(
                `สรุปใบสั่งซื้อซ้ำอัตโนมัติ (activeLABEL Studio):\n` +
                  `- พิมพ์สะสม: ${(summary?.totalLabels ?? 0).toLocaleString()} ดวง (${(summary?.totalLabelMeters ?? 0).toFixed(2)} m)\n` +
                  `- ขนาดที่ใช้บ่อยสุด: ${topSize?.sizeKey ?? '50 × 30 mm'}\n` +
                  `- Ribbon ที่ใช้: ${(summary?.estimatedRibbonMeters ?? 0).toFixed(2)} m (~${ribbonRolls.toFixed(2)} ม้วน)`,
              );
            }}
          >
            <PackageCheck size={15} /> สั่งซื้อ Label / Ribbon ซ้ำตามสเปกจริง
          </button>
        </div>
      </div>
    </div>
  );
};
