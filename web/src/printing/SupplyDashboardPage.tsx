import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  PackageCheck,
  Sparkles,
} from 'lucide-react';
import { getPrintHistory, getSupplyAnalytics, seedDemoPrintHistory } from '../bridge';
import { SelectField } from '../components/SelectField';
import type { PeriodUsage, PrintRecord, SupplyAnalyticsReport } from '../types';

interface SupplyDashboardPageProps {
  onBack: () => void;
}

const STICKER_THB_PER_METER = 3.2;
const RIBBON_THB_PER_METER = 1.1;

export const SupplyDashboardPage: React.FC<SupplyDashboardPageProps> = ({ onBack }) => {
  const [report, setReport] = useState<SupplyAnalyticsReport | null>(null);
  const [history, setHistory] = useState<PrintRecord[]>([]);
  const [periodTab, setPeriodTab] = useState<'daily' | 'monthly' | 'yearly'>('daily');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'thermal_transfer' | 'direct_thermal'>('all');
  const [printerFilter, setPrinterFilter] = useState<string>('all');
  const [busyDemo, setBusyDemo] = useState(false);

  const loadData = async () => {
    const [rep, hist] = await Promise.all([getSupplyAnalytics(), getPrintHistory(100)]);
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
  const maxMeters = Math.max(0.1, ...periods.map((p) => p.labelMeters));

  const filteredHistory = useMemo(() => {
    return history.filter((h) => {
      if (mediaFilter !== 'all' && h.mediaType !== mediaFilter) return false;
      if (printerFilter !== 'all' && h.printerName !== printerFilter) return false;
      return true;
    });
  }, [history, mediaFilter, printerFilter]);

  const totalLabels = summary?.totalLabels ?? 0;
  const totalJobs = summary?.totalJobs ?? 0;
  const totalStickerM = summary?.totalLabelMeters ?? 0;
  const totalRibbonM = summary?.estimatedRibbonMeters ?? 0;

  const stickerCost = totalStickerM * STICKER_THB_PER_METER;
  const ribbonCost = totalRibbonM * RIBBON_THB_PER_METER;
  const totalCost = stickerCost + ribbonCost;

  const avgLabelsPerJob = totalJobs > 0 ? Math.round(totalLabels / totalJobs) : 0;
  const activeDays = Math.max(1, (report?.daily ?? []).length);
  const dailyBurnLabels = Math.round(totalLabels / activeDays);
  const dailyBurnMeters = totalStickerM / activeDays;
  const daysPer150mRoll = dailyBurnMeters > 0 ? Math.round(150 / dailyBurnMeters) : 0;

  const topSize = summary?.bySize[0];
  const topPrinter = report?.byPrinter[0];
  const stickerRolls = totalStickerM / 150;
  const ribbonRolls = totalRibbonM / 300;
  const recommendedStickerRolls = Math.max(1, Math.ceil(stickerRolls));
  const recommendedRibbonRolls = totalRibbonM > 0 ? Math.max(1, Math.ceil(ribbonRolls)) : 0;

  const exportCsv = () => {
    const header = 'id,date,printer,dpi,width_mm,height_mm,gap_mm,copies,sticker_m,ribbon_m,est_thb,media_type,status';
    const rows = filteredHistory.map((h) => {
      const dt = new Date(h.createdAt * 1000).toISOString();
      const sm = ((h.heightMm + h.gapMm) * h.copies) / 1000;
      const rm = h.mediaType === 'thermal_transfer' ? sm : 0;
      const thb = sm * STICKER_THB_PER_METER + rm * RIBBON_THB_PER_METER;
      return `${h.id},${dt},"${h.printerName}",${h.dpi},${h.widthMm},${h.heightMm},${h.gapMm},${h.copies},${sm.toFixed(3)},${rm.toFixed(3)},${thb.toFixed(2)},${h.mediaType},${h.status}`;
    });
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u;
    a.download = `activelabel-supply-report.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  };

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
      {/* Minimal Header */}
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
            onClick={onBack}
            style={{ border: '0', background: 'transparent', padding: '0 8px', color: '#55595f' }}
          >
            <ArrowLeft size={16} />
            <span>กลับ</span>
          </button>
          <div style={{ width: 1, height: 18, background: '#e5e4e1' }} />
          <div>
            <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.2px' }}>
              Supply &amp; Print Intelligence
            </div>
            <div style={{ fontSize: 11, color: '#777a80' }}>
              PDPA-Safe · รายวัน / รายเดือน / รายปี
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            disabled={busyDemo}
            style={{ background: 'transparent', borderColor: '#e5e4e1', fontSize: 12 }}
            onClick={async () => {
              setBusyDemo(true);
              await seedDemoPrintHistory();
              await loadData();
              setBusyDemo(false);
            }}
          >
            <Sparkles size={13} /> Demo
          </button>
          <button
            onClick={exportCsv}
            disabled={filteredHistory.length === 0}
            style={{ background: 'transparent', borderColor: '#e5e4e1', fontSize: 12 }}
          >
            <Download size={13} /> CSV
          </button>
          <button
            className="primary"
            style={{ fontSize: 12, padding: '0 16px' }}
            onClick={() => {
              alert(
                `สรุปแนะนำสั่งซื้อ (activeLABEL Studio):\n` +
                  `• สติกเกอร์ ${topSize?.sizeKey ?? '50 × 30 mm'}: ${recommendedStickerRolls} ม้วน\n` +
                  `• Ribbon 300m: ${recommendedRibbonRolls} ม้วน\n` +
                  `• ยอดสะสม: ${totalLabels.toLocaleString()} ดวง (~฿${totalCost.toFixed(0)})`,
              );
            }}
          >
            <PackageCheck size={14} /> สั่งซื้อ Supply ({recommendedStickerRolls} ม้วน)
          </button>
        </div>
      </header>

      {/* Main Minimal Canvas */}
      <div
        style={{
          maxWidth: 1200,
          width: '100%',
          margin: '0 auto',
          padding: '28px 32px 64px',
          display: 'grid',
          gap: 24,
        }}
      >
        {/* Unified Minimal KPI Strip (3x2) */}
        <section
          style={{
            background: '#ffffff',
            border: '1px solid #ecebe7',
            borderRadius: 16,
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
          }}
        >
          {[
            {
              label: 'จำนวนดวงทั้งหมด',
              value: totalLabels.toLocaleString(),
              sub: `${totalJobs} งาน · เฉลี่ย ${avgLabelsPerJob.toLocaleString()} ดวง/งาน`,
            },
            {
              label: 'สติกเกอร์ที่ใช้',
              value: `${totalStickerM.toFixed(1)} m`,
              sub: `≈ ${stickerRolls.toFixed(2)} ม้วน (150m)`,
            },
            {
              label: 'Ribbon ที่ใช้',
              value: `${totalRibbonM.toFixed(1)} m`,
              sub: `≈ ${ribbonRolls.toFixed(2)} ม้วน (300m)`,
            },
            {
              label: 'ประมาณการต้นทุน',
              value: `฿${totalCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
              sub: `Sticker ฿${stickerCost.toFixed(0)} · Ribbon ฿${ribbonCost.toFixed(0)}`,
            },
            {
              label: 'อัตราใช้ต่อวัน',
              value: `${dailyBurnLabels.toLocaleString()} ดวง`,
              sub: `${dailyBurnMeters.toFixed(1)} m/วัน · 1 ม้วนพอ ~${daysPer150mRoll || '—'} วัน`,
            },
            {
              label: 'ขนาดและเครื่องหลัก',
              value: topSize ? topSize.sizeKey : '—',
              sub: topPrinter ? `${topPrinter.printerName} · ${topPrinter.dpi} DPI` : 'ยังไม่มีข้อมูล',
            },
          ].map((kpi, idx) => (
            <div
              key={kpi.label}
              style={{
                padding: '20px 24px',
                borderRight: idx % 3 !== 2 ? '1px solid #f2f1ed' : 'none',
                borderBottom: idx < 3 ? '1px solid #f2f1ed' : 'none',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <div style={{ fontSize: 12, color: '#777a80', marginBottom: 6 }}>{kpi.label}</div>
              <div style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.5px', color: '#202124' }}>
                {kpi.value}
              </div>
              <div style={{ fontSize: 11, color: '#8a8e94', marginTop: 4 }}>{kpi.sub}</div>
            </div>
          ))}
        </section>

        {/* Time-Series & Advisor */}
        <section style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 20 }}>
          <div
            style={{
              background: '#ffffff',
              border: '1px solid #ecebe7',
              borderRadius: 16,
              padding: 24,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 18,
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>แนวโน้มการใช้งาน</div>
                <div style={{ fontSize: 11, color: '#777a80', marginTop: 2 }}>
                  จำนวนดวง (เทาเข้ม) และความยาวเมตร (เขียว)
                </div>
              </div>

              <div
                style={{
                  display: 'inline-flex',
                  background: '#f3f2ee',
                  padding: 3,
                  borderRadius: 10,
                  gap: 2,
                }}
              >
                {([
                  { id: 'daily', label: 'รายวัน' },
                  { id: 'monthly', label: 'รายเดือน' },
                  { id: 'yearly', label: 'รายปี' },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    style={{
                      minHeight: 28,
                      fontSize: 12,
                      padding: '0 12px',
                      border: 0,
                      borderRadius: 8,
                      background: periodTab === t.id ? '#ffffff' : 'transparent',
                      color: periodTab === t.id ? '#202124' : '#777a80',
                      boxShadow: periodTab === t.id ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
                    }}
                    onClick={() => setPeriodTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {periods.length === 0 ? (
              <div style={{ padding: '48px 0', textAlign: 'center', fontSize: 13, color: '#8a8e94' }}>
                ยังไม่มีประวัติการพิมพ์ — กดปุ่ม Demo ด้านบนขวาเพื่อดูตัวอย่างกราฟ
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${periods.length}, minmax(54px, 1fr))`,
                  gap: 10,
                  alignItems: 'end',
                  height: 200,
                  paddingTop: 20,
                  borderBottom: '1px solid #f0efeb',
                  paddingBottom: 8,
                  overflowX: 'auto',
                }}
              >
                {periods.map((p) => {
                  const pctL = Math.max(6, Math.round((p.labels / maxLabels) * 100));
                  const pctM = Math.max(6, Math.round((p.labelMeters / maxMeters) * 100));
                  return (
                    <div
                      key={p.period}
                      title={`${p.period}: ${p.labels.toLocaleString()} ดวง · ${p.labelMeters.toFixed(2)} m`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        height: '100%',
                        justifyContent: 'flex-end',
                        gap: 6,
                      }}
                    >
                      <span style={{ fontSize: 10, color: '#55595f', fontVariantNumeric: 'tabular-nums' }}>
                        {p.labels.toLocaleString()}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: '100%' }}>
                        <div
                          style={{
                            width: 12,
                            height: `${pctL}%`,
                            background: '#202124',
                            borderRadius: '4px 4px 1px 1px',
                          }}
                        />
                        <div
                          style={{
                            width: 8,
                            height: `${pctM}%`,
                            background: '#008cd2',
                            borderRadius: '4px 4px 1px 1px',
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 11, color: '#777a80' }}>
                        {periodTab === 'daily' ? p.period.slice(5) : p.period}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Minimal Procurement Advisor */}
          <div
            style={{
              background: '#ffffff',
              border: '1px solid #ecebe7',
              borderRadius: 16,
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 14 }}>
                คำแนะนำการจัดซื้อ
              </div>

              <div
                style={{
                  background: '#faf9f6',
                  borderRadius: 12,
                  padding: 14,
                  marginBottom: 12,
                  fontSize: 13,
                  lineHeight: 1.6,
                }}
              >
                <div style={{ fontSize: 11, color: '#008cd2', fontWeight: 600, marginBottom: 4 }}>
                  รอบถัดไปที่แนะนำ
                </div>
                <div>• สติกเกอร์ {topSize?.sizeKey ?? '50 × 30 mm'} — <strong>{recommendedStickerRolls} ม้วน</strong></div>
                <div>• Ribbon 300m — <strong>{recommendedRibbonRolls} ม้วน</strong></div>
              </div>

              <div style={{ fontSize: 12, color: '#777a80', lineHeight: 1.6 }}>
                {topSize
                  ? `ขนาด ${topSize.sizeKey} ถูกใช้งาน ${((topSize.labels / Math.max(1, totalLabels)) * 100).toFixed(0)}% ของยอดรวม`
                  : 'เมื่อมีการพิมพ์ ระบบจะวิเคราะห์สัดส่วนขนาดหลักให้อัตโนมัติ'}
              </div>
            </div>

            <div style={{ fontSize: 11, color: '#9ca3af', borderTop: '1px solid #f2f1ed', paddingTop: 12 }}>
              อ้างอิง Sticker ฿{STICKER_THB_PER_METER}/m · Ribbon ฿{RIBBON_THB_PER_METER}/m
            </div>
          </div>
        </section>

        {/* 3-Column Minimal Breakdowns */}
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20 }}>
          {/* Size Mix */}
          <div style={{ background: '#fff', border: '1px solid #ecebe7', borderRadius: 16, padding: 22 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14 }}>แยกตามขนาด</div>
            <div style={{ display: 'grid', gap: 12 }}>
              {(summary?.bySize ?? []).map((s) => {
                const share = totalLabels > 0 ? (s.labels / totalLabels) * 100 : 0;
                return (
                  <div key={s.sizeKey}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 5 }}>
                      <span>{s.sizeKey}</span>
                      <span style={{ color: '#777a80', fontVariantNumeric: 'tabular-nums' }}>
                        {s.labels.toLocaleString()} ({share.toFixed(0)}%)
                      </span>
                    </div>
                    <div style={{ height: 4, background: '#f1f0ec', borderRadius: 999, overflow: 'hidden' }}>
                      <div style={{ width: `${share}%`, height: '100%', background: '#008cd2' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Media Type */}
          <div style={{ background: '#fff', border: '1px solid #ecebe7', borderRadius: 16, padding: 22 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14 }}>แยกตามประเภท</div>
            <div style={{ display: 'grid', gap: 14 }}>
              {(report?.byMedia ?? []).map((m) => (
                <div key={m.mediaType}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 5 }}>
                    <span>{m.mediaType === 'thermal_transfer' ? 'Thermal Transfer' : 'Direct Thermal'}</span>
                    <span style={{ color: '#777a80' }}>{m.sharePct.toFixed(0)}%</span>
                  </div>
                  <div style={{ height: 4, background: '#f1f0ec', borderRadius: 999, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${m.sharePct}%`,
                        height: '100%',
                        background: m.mediaType === 'thermal_transfer' ? '#202124' : '#8a8e94',
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>
                    Sticker {m.labelMeters.toFixed(1)} m · Ribbon {m.ribbonMeters.toFixed(1)} m
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Printer & DPI */}
          <div style={{ background: '#fff', border: '1px solid #ecebe7', borderRadius: 16, padding: 22 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14 }}>แยกตามเครื่องพิมพ์</div>
            <div style={{ display: 'grid', gap: 10 }}>
              {(report?.byPrinter ?? []).map((p) => (
                <div
                  key={`${p.printerName}-${p.dpi}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingBottom: 10,
                    borderBottom: '1px solid #f5f4f0',
                    fontSize: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 500 }}>{p.printerName}</div>
                    <div style={{ fontSize: 11, color: '#9ca3af' }}>{p.dpi} DPI · {p.jobs} jobs</div>
                  </div>
                  <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    {p.labels.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Minimal Print Ledger */}
        <section style={{ background: '#fff', border: '1px solid #ecebe7', borderRadius: 16, padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>
              Print Ledger <span style={{ color: '#9ca3af', fontWeight: 400 }}>({filteredHistory.length})</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <SelectField
                ariaLabel="Filter by media type"
                compact
                align="right"
                style={{ width: 155 }}
                value={mediaFilter}
                onChange={(val) => setMediaFilter(val as typeof mediaFilter)}
                options={[
                  { value: 'all', label: 'ทุกประเภท' },
                  { value: 'thermal_transfer', label: 'Thermal Transfer' },
                  { value: 'direct_thermal', label: 'Direct Thermal' },
                ]}
              />
              <SelectField
                ariaLabel="Filter by printer"
                compact
                align="right"
                style={{ width: 185 }}
                value={printerFilter}
                onChange={setPrinterFilter}
                options={[
                  { value: 'all', label: 'ทุกเครื่องพิมพ์' },
                  ...(report?.byPrinter ?? []).map((p) => ({
                    value: p.printerName,
                    label: p.printerName,
                  })),
                ]}
              />
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #ecebe7', color: '#8a8e94', textAlign: 'left', fontWeight: 500 }}>
                  <th style={{ padding: '10px 6px' }}>วันที่ / เวลา</th>
                  <th style={{ padding: '10px 6px' }}>เครื่องพิมพ์</th>
                  <th style={{ padding: '10px 6px' }}>ขนาด</th>
                  <th style={{ padding: '10px 6px' }}>ประเภท</th>
                  <th style={{ padding: '10px 6px', textAlign: 'right' }}>จำนวน</th>
                  <th style={{ padding: '10px 6px', textAlign: 'right' }}>Sticker</th>
                  <th style={{ padding: '10px 6px', textAlign: 'right' }}>Ribbon</th>
                  <th style={{ padding: '10px 6px', textAlign: 'right' }}>ต้นทุน</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.map((h) => {
                  const sm = ((h.heightMm + h.gapMm) * h.copies) / 1000;
                  const rm = h.mediaType === 'thermal_transfer' ? sm : 0;
                  const thb = sm * STICKER_THB_PER_METER + rm * RIBBON_THB_PER_METER;
                  return (
                    <tr key={h.id} style={{ borderBottom: '1px solid #f5f4f0' }}>
                      <td style={{ padding: '10px 6px', color: '#55595f', whiteSpace: 'nowrap' }}>
                        {new Date(h.createdAt * 1000).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}
                      </td>
                      <td style={{ padding: '10px 6px' }}>{h.printerName} <span style={{ color: '#9ca3af' }}>· {h.dpi}</span></td>
                      <td style={{ padding: '10px 6px' }}>{h.widthMm}×{h.heightMm} mm</td>
                      <td style={{ padding: '10px 6px', color: '#55595f' }}>
                        {h.mediaType === 'thermal_transfer' ? 'Thermal Transfer' : 'Direct Thermal'}
                      </td>
                      <td style={{ padding: '10px 6px', textAlign: 'right', fontWeight: 600 }}>{h.copies.toLocaleString()}</td>
                      <td style={{ padding: '10px 6px', textAlign: 'right' }}>{sm.toFixed(1)} m</td>
                      <td style={{ padding: '10px 6px', textAlign: 'right', color: '#777a80' }}>{rm.toFixed(1)} m</td>
                      <td style={{ padding: '10px 6px', textAlign: 'right' }}>฿{thb.toFixed(0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
