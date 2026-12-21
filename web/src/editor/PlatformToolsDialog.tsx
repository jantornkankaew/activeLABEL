import React, { useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Radio, Shield, X } from 'lucide-react';
import { NumberField } from '../components/NumberField';

interface PlatformToolsDialogProps {
  onClose: () => void;
}

const SGTIN96_PARTITIONS: [number, number][] = [
  [40, 4],
  [37, 7],
  [34, 10],
  [30, 14],
  [27, 17],
  [24, 20],
  [20, 24],
];

function encodeSgtin96Hex(
  filter: number,
  partition: number,
  companyPrefix: number,
  itemRef: number,
  serial: number,
): string {
  const part = SGTIN96_PARTITIONS[partition];
  if (!part) throw new Error('Partition must be 0..6');
  const [cpBits] = part;
  let epc = BigInt(0x30) << 88n;
  epc |= BigInt(filter & 0x7) << 85n;
  epc |= BigInt(partition & 0x7) << 82n;
  epc |= BigInt(companyPrefix) << BigInt(82 - cpBits);
  epc |= BigInt(itemRef) << 38n;
  epc |= BigInt(serial);
  return epc.toString(16).toUpperCase().padStart(24, '0');
}

export const PlatformToolsDialog: React.FC<PlatformToolsDialogProps> = ({ onClose }) => {
  const [tab, setTab] = useState<'rfid' | 'cost' | 'compat' | 'privacy'>('rfid');

  // RFID SGTIN-96 state
  const [filter, setFilter] = useState(1);
  const [partition, setPartition] = useState(5);
  const [companyPrefix, setCompanyPrefix] = useState(614141);
  const [itemRef, setItemRef] = useState(812345);
  const [serial, setSerial] = useState(42);

  // Cost & TCO state
  const [unitAttemptCost, setUnitAttemptCost] = useState(0.8);
  const [yieldRate, setYieldRate] = useState(0.95);
  const [capex, setCapex] = useState(25000);
  const [monthlyRecurring, setMonthlyRecurring] = useState(4500);
  const [monthlySavings, setMonthlySavings] = useState(2500);

  // Compatibility state
  const [printerMaxWidth, setPrinterMaxWidth] = useState(108);
  const [supplyWidth, setSupplyWidth] = useState(100);
  const [hasRfidInlay, setHasRfidInlay] = useState(true);
  const [hardwareTested, setHardwareTested] = useState(false);

  // Privacy Consent state (opt-in only, off by default)
  const [telemetryConsent, setTelemetryConsent] = useState(() => {
    try {
      return localStorage.getItem('activelable.consent.telemetry') === '1';
    } catch {
      return false;
    }
  });
  const [marketingConsent, setMarketingConsent] = useState(() => {
    try {
      return localStorage.getItem('activelable.consent.marketing') === '1';
    } catch {
      return false;
    }
  });

  const epcHex = useMemo(() => {
    try {
      return encodeSgtin96Hex(filter, partition, companyPrefix, itemRef, serial);
    } catch {
      return 'Invalid parameters';
    }
  }, [filter, partition, companyPrefix, itemRef, serial]);

  const goodItemCost = yieldRate > 0 && yieldRate <= 1 ? unitAttemptCost / yieldRate : null;
  const tco3Yr = capex + monthlyRecurring * 36;
  const paybackMonths = monthlySavings > 0 ? capex / monthlySavings : null;

  const compatStatus = useMemo(() => {
    if (supplyWidth > printerMaxWidth) {
      return { status: 'Incompatible', reason: `Supply width ${supplyWidth}mm exceeds printer max ${printerMaxWidth}mm` };
    }
    if (hasRfidInlay && !hardwareTested) {
      return { status: 'Conditional', reason: 'Dimensions fit; RFID inlay requires physical calibration & yield verification' };
    }
    if (!hardwareTested) {
      return { status: 'Unknown', reason: 'Dimensions fit; not yet hardware-verified on target model' };
    }
    return { status: 'Verified', reason: 'Dimensions and test evidence match' };
  }, [printerMaxWidth, supplyWidth, hasRfidInlay, hardwareTested]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Auto-ID Platform Tools"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(15, 23, 42, 0.36)',
        backdropFilter: 'blur(4px)',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
      }}
    >
      <div
        style={{
          width: 'min(680px, 94vw)',
          maxHeight: '90dvh',
          overflowY: 'auto',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 16,
          padding: '22px 24px',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.22)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Auto-ID Platform Tools</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
          <button type="button" className={tab === 'rfid' ? 'primary' : ''} onClick={() => setTab('rfid')}>
            <Radio size={14} /> RFID SGTIN-96
          </button>
          <button type="button" className={tab === 'cost' ? 'primary' : ''} onClick={() => setTab('cost')}>
            <Calculator size={14} /> Cost &amp; TCO
          </button>
          <button type="button" className={tab === 'compat' ? 'primary' : ''} onClick={() => setTab('compat')}>
            <CheckCircle2 size={14} /> Compatibility
          </button>
          <button type="button" className={tab === 'privacy' ? 'primary' : ''} onClick={() => setTab('privacy')}>
            <Shield size={14} /> Privacy &amp; Consent
          </button>
        </div>

        {tab === 'rfid' && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Filter (0–7)</span>
                <NumberField ariaLabel="Filter" min={0} max={7} value={filter} onChange={setFilter} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Partition (0–6)</span>
                <NumberField ariaLabel="Partition" min={0} max={6} value={partition} onChange={setPartition} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Serial</span>
                <NumberField ariaLabel="Serial" min={0} value={serial} onChange={setSerial} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Company Prefix</span>
                <NumberField ariaLabel="Company Prefix" min={0} value={companyPrefix} onChange={setCompanyPrefix} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Item Reference</span>
                <NumberField ariaLabel="Item Reference" min={0} value={itemRef} onChange={setItemRef} />
              </div>
            </div>
            <div style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: 11, color: '#64748b', marginBottom: 4 }}>Encoded SGTIN-96 EPC (24-Hex)</div>
              <code style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{epcHex}</code>
            </div>
          </div>
        )}

        {tab === 'cost' && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Variable Cost / Attempt (THB)</span>
                <NumberField ariaLabel="Variable Cost" step={0.05} min={0} value={unitAttemptCost} onChange={setUnitAttemptCost} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Yield Rate (0.01 – 1.00)</span>
                <NumberField ariaLabel="Yield Rate" step={0.01} min={0.01} max={1} value={yieldRate} onChange={setYieldRate} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Printer Capex (THB)</span>
                <NumberField ariaLabel="Printer Capex" min={0} value={capex} onChange={setCapex} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Monthly Media + Maint (THB)</span>
                <NumberField ariaLabel="Monthly Recurring" min={0} value={monthlyRecurring} onChange={setMonthlyRecurring} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Monthly Savings (THB)</span>
                <NumberField ariaLabel="Monthly Savings" min={0} value={monthlySavings} onChange={setMonthlySavings} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <div style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 11, color: '#64748b' }}>Cost / Good Label (c/y)</div>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{goodItemCost ? `${goodItemCost.toFixed(3)} THB` : 'Invalid'}</strong>
              </div>
              <div style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 11, color: '#64748b' }}>3-Year Cash TCO</div>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{tco3Yr.toLocaleString()} THB</strong>
              </div>
              <div style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 11, color: '#64748b' }}>Payback</div>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{paybackMonths ? `${paybackMonths.toFixed(1)} mo` : 'N/A'}</strong>
              </div>
            </div>
          </div>
        )}

        {tab === 'compat' && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Printer Max Width (mm)</span>
                <NumberField ariaLabel="Printer Max Width" min={1} value={printerMaxWidth} onChange={setPrinterMaxWidth} />
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span>Supply Width (mm)</span>
                <NumberField ariaLabel="Supply Width" min={1} value={supplyWidth} onChange={setSupplyWidth} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, fontSize: 13 }}>
              <label style={{ display: 'inline-flex', flexDirection: 'row', alignItems: 'center', gap: 8, width: 'auto', cursor: 'pointer' }}>
                <input type="checkbox" style={{ width: 16, height: 16, margin: 0, flexShrink: 0 }} checked={hasRfidInlay} onChange={(e) => setHasRfidInlay(e.target.checked)} />
                <span>Has UHF RFID Inlay</span>
              </label>
              <label style={{ display: 'inline-flex', flexDirection: 'row', alignItems: 'center', gap: 8, width: 'auto', cursor: 'pointer' }}>
                <input type="checkbox" style={{ width: 16, height: 16, margin: 0, flexShrink: 0 }} checked={hardwareTested} onChange={(e) => setHardwareTested(e.target.checked)} />
                <span>Hardware Tested</span>
              </label>
            </div>
            <div style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <strong>Result: {compatStatus.status}</strong>
              <p style={{ margin: '4px 0 0', fontSize: 12, color: '#475569' }}>{compatStatus.reason}</p>
            </div>
          </div>
        )}

        {tab === 'privacy' && (
          <div style={{ display: 'grid', gap: 12, fontSize: 13 }}>
            <p style={{ margin: 0, color: '#475569', lineHeight: 1.5 }}>
              Label templates, text/barcode payloads, EPC/TID, internal printer IPs, and private costs remain strictly local and are never sent in telemetry.
            </p>
            <label style={{ display: 'inline-flex', flexDirection: 'row', gap: 8, alignItems: 'center', width: 'auto', cursor: 'pointer' }}>
              <input
                type="checkbox"
                style={{ width: 16, height: 16, margin: 0, flexShrink: 0 }}
                checked={telemetryConsent}
                onChange={(e) => {
                  setTelemetryConsent(e.target.checked);
                  localStorage.setItem('activelable.consent.telemetry', e.target.checked ? '1' : '0');
                }}
              />
              <span>Allow anonymous aggregate usage sharing (optional)</span>
            </label>
            <label style={{ display: 'inline-flex', flexDirection: 'row', gap: 8, alignItems: 'center', width: 'auto', cursor: 'pointer' }}>
              <input
                type="checkbox"
                style={{ width: 16, height: 16, margin: 0, flexShrink: 0 }}
                checked={marketingConsent}
                onChange={(e) => {
                  setMarketingConsent(e.target.checked);
                  localStorage.setItem('activelable.consent.marketing', e.target.checked ? '1' : '0');
                }}
              />
              <span>Allow direct product &amp; supply updates (optional)</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
