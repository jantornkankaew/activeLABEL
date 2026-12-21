const COMPANY = {
  name: 'activeLABEL Enterprise Co., Ltd.',
  nameTh: 'บริษัท แอคทีฟเลเบล เอ็นเตอร์ไพรส์ จำกัด (สำนักงานใหญ่)',
  taxId: '0105560000051',
  address: '99/5 Enterprise Tower, Bangna-Trad Rd, Bangna, Bangkok 10260',
  phone: '02-000-0500 · billing@activelabel.co.th',
};

const BRAND_SVG = `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="a5-blue" x1="2" y1="3" x2="18" y2="16" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0095DB"/>
      <stop offset="100%" stop-color="#006CA8"/>
    </linearGradient>
    <linearGradient id="a5-green" x1="8" y1="21" x2="22" y2="6" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#4F8F2B"/>
      <stop offset="100%" stop-color="#7DC242"/>
    </linearGradient>
  </defs>
  <path d="M3 7C3 4.79086 4.79086 3 7 3H17.5C12.2 5.4 7.3 10.7 4.2 18.2C3.4 17.5 3 16.4 3 15.2V7Z" fill="url(#a5-blue)"/>
  <path d="M6.4 14.5C9.2 9.4 14.1 5.6 20.5 3.6C16.2 7.2 12.1 11.4 9.1 16.2C8.1 15.7 7.2 15.1 6.4 14.5Z" fill="#73B943"/>
  <path d="M5.4 20.4C9.5 14.6 14.6 10.4 20.8 7.5V17C20.8 19.2091 19.0091 21 16.8 21H7C6.4 21 5.85 20.8 5.4 20.4Z" fill="url(#a5-green)"/>
</svg>`;

const DOC_META = {
  ob: { title: 'Opening Balance Voucher (OB)', titleTh: 'ใบสำคัญยอดยกมา', color: '#334155' },
  pr: { title: 'Purchase Requisition (PR)', titleTh: 'ใบขอซื้อสินค้า', color: '#0E7490' },
  rfq: { title: 'Request for Quotation (RFQ)', titleTh: 'ใบขอเสนอราคา', color: '#008CD2' },
  qt: { title: 'Quotation (QT)', titleTh: 'ใบเสนอราคา', color: '#008CD2' },
  po: { title: 'Customer Purchase Order (PO)', titleTh: 'ใบสั่งซื้อลูกค้า', color: '#0F6CBD' },
  spo: { title: 'Supplier Purchase Order (SPO)', titleTh: 'ใบสั่งซื้อผู้ขาย (Back-to-Back)', color: '#0E7490' },
  rpo: { title: 'Replenishment PO (RPO)', titleTh: 'ใบสั่งซื้อเติมสต็อก', color: '#0E7490' },
  hgrn: { title: 'Hub Goods Received Note (HGRN)', titleTh: 'ใบรับสินค้าเข้าคลัง (QC)', color: '#6EB43F' },
  inv: { title: 'Tax Invoice / Delivery Note (INV)', titleTh: 'ใบกำกับภาษี / ใบแจ้งหนี้', color: '#008CD2' },
  cn: { title: 'Credit Note (CN)', titleTh: 'ใบลดหนี้ / ใบกำกับภาษีลดหนี้', color: '#DC2626' },
  dn: { title: 'Debit Note (DN)', titleTh: 'ใบเพิ่มหนี้', color: '#D97706' },
  bn: { title: 'Billing Note (BN)', titleTh: 'ใบวางบิล', color: '#4338CA' },
  do: { title: 'Delivery Order (DO)', titleTh: 'ใบส่งของ / ใบกำกับสินค้า', color: '#0284C7' },
  grn: { title: 'Customer Goods Received Note (GRN)', titleTh: 'ใบตรวจรับสินค้าปลายทาง (POD)', color: '#6EB43F' },
  rc: { title: 'Official Receipt (RC)', titleTh: 'ใบเสร็จรับเงิน', color: '#15803D' },
  ap: { title: 'Accounts Payable Bill (AP)', titleTh: 'ใบตั้งหนี้ผู้ขาย (3-Way Match)', color: '#7C2D12' },
  pv: { title: 'Payment Voucher (PV)', titleTh: 'ใบสำคัญจ่าย', color: '#7C2D12' },
  wht: { title: 'Withholding Tax Certificate (50 ทวิ)', titleTh: 'หนังสือรับรองการหักภาษี ณ ที่จ่าย', color: '#334155' },
  srv: { title: 'Service Job Sheet & RMA Form (SRV)', titleTh: 'ใบแจ้งซ่อม / ใบรับเคลมสินค้าและบริการ', color: '#0284C7' },
};

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function money(v) {
  const n = Number(v || 0);
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(sec) {
  if (!sec) return '-';
  const d = new Date(Number(sec) * 1000);
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
}

function fmtDateEn(sec) {
  if (!sec) return '-';
  return new Date(Number(sec) * 1000).toISOString().slice(0, 10);
}

function renderBase({ meta, docNo, docDate, refPills, partyTitle, party, linesHtml, totalsHtml, extraHtml = '', sigLeft = 'ผู้จัดทำ / Prepared By', sigRight = 'ผู้อนุมัติ / Authorized Signature', footerNote = '' }) {
  const pillsHtml = (refPills || [])
    .filter((p) => p && p.value)
    .map((p) => `<span class="pill"><b>${esc(p.label)}:</b> ${esc(p.value)}</span>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(docNo)} — ${esc(meta.title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; background: #eef2f6; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Thai", sans-serif; font-size: 13px; line-height: 1.45; }
    .toolbar { max-width: 210mm; margin: 0 auto 14px; display: flex; justify-content: space-between; align-items: center; }
    .btn { background: #008CD2; color: #fff; border: 0; border-radius: 8px; padding: 9px 16px; font-weight: 600; cursor: pointer; font-size: 13px; }
    .btn-ghost { background: #fff; color: #334155; border: 1px solid #cbd5e1; margin-right: 8px; }
    .sheet { max-width: 210mm; min-height: 270mm; margin: 0 auto; background: #fff; border-radius: 10px; padding: 14mm 14mm 12mm; box-shadow: 0 8px 30px rgba(15,23,42,0.1); position: relative; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid ${meta.color}; padding-bottom: 14px; margin-bottom: 16px; gap: 16px; }
    .brand { display: flex; gap: 10px; align-items: center; }
    .logo { width: 38px; height: 38px; border-radius: 9px; background: #fff; border: 1px solid #e2e8f0; display: grid; place-items: center; }
    .co-name { font-size: 15px; font-weight: 700; color: #0f172a; }
    .co-sub { font-size: 11.5px; color: #475569; margin-top: 2px; }
    .doc-badge { text-align: right; }
    .doc-title-th { font-size: 17px; font-weight: 800; color: ${meta.color}; }
    .doc-title-en { font-size: 12px; font-weight: 600; color: #334155; margin-top: 2px; }
    .doc-no { font-size: 15px; font-weight: 800; margin-top: 8px; font-variant-numeric: tabular-nums; }
    .doc-date { font-size: 11.5px; color: #64748b; }
    .pills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
    .pill { background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 999px; padding: 3px 10px; font-size: 11px; color: #334155; font-variant-numeric: tabular-nums; }
    .party-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 16px; display: grid; grid-template-columns: 1.4fr 1fr; gap: 12px; }
    .party-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; font-weight: 700; margin-bottom: 4px; }
    .party-name { font-size: 14px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th { background: #f1f5f9; color: #334155; text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; padding: 8px 9px; border-top: 1px solid #cbd5e1; border-bottom: 1px solid #cbd5e1; }
    td { padding: 8px 9px; border-bottom: 1px solid #e2e8f0; vertical-align: top; font-size: 12.5px; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .center { text-align: center; }
    .summary { display: flex; justify-content: flex-end; margin-top: 14px; }
    .summary-table { width: 290px; border-collapse: collapse; }
    .summary-table td { border: 0; padding: 5px 8px; font-size: 12.5px; }
    .summary-table tr.grand td { border-top: 2px solid ${meta.color}; border-bottom: 2px solid ${meta.color}; font-size: 14.5px; font-weight: 800; color: ${meta.color}; padding: 8px; background: #f8fafc; }
    .extra { margin-top: 14px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; font-size: 12px; }
    .wht-grid { border: 1px solid #334155; border-radius: 4px; margin-top: 12px; overflow: hidden; }
    .wht-row { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1px solid #cbd5e1; }
    .wht-row > div { padding: 10px 12px; }
    .wht-row > div:first-child { border-right: 1px solid #cbd5e1; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 44px; padding-top: 8px; }
    .sig-box { text-align: center; }
    .sig-line { border-bottom: 1px dashed #64748b; height: 34px; margin: 0 18px 6px; }
    .sig-lbl { font-size: 11.5px; color: #475569; }
    .foot { margin-top: 26px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      .sheet { box-shadow: none; border-radius: 0; padding: 10mm; min-height: auto; }
      @page { size: A4; margin: 8mm; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span style="color:#475569;font-size:12px;">activeLABEL Autonomous Label ERP v2 · Printable A4 Document</span>
    <div>
      <button class="btn btn-ghost" onclick="window.close()">Close</button>
      <button class="btn" onclick="window.print()">Print / Save PDF</button>
    </div>
  </div>
  <div class="sheet">
    <div class="head">
      <div class="brand">
        <div class="logo">${BRAND_SVG}</div>
        <div>
          <div class="co-name">${esc(COMPANY.nameTh)}</div>
          <div class="co-sub">${esc(COMPANY.name)} · Tax ID: <b>${esc(COMPANY.taxId)}</b></div>
          <div class="co-sub">${esc(COMPANY.address)}</div>
          <div class="co-sub">${esc(COMPANY.phone)}</div>
        </div>
      </div>
      <div class="doc-badge">
        <div class="doc-title-th">${esc(meta.titleTh)}</div>
        <div class="doc-title-en">${esc(meta.title)}</div>
        <div class="doc-no">${esc(docNo)}</div>
        <div class="doc-date">Date: ${esc(docDate)}</div>
      </div>
    </div>

    ${pillsHtml ? `<div class="pills">${pillsHtml}</div>` : ''}

    <div class="party-box">
      <div>
        <div class="party-label">${esc(partyTitle)}</div>
        <div class="party-name">${esc(party.name || '-')}</div>
        <div class="co-sub">${esc(party.address || party.zone || '-')}</div>
        <div class="co-sub">Tax ID: <b>${esc(party.taxId || '0000000000000')}</b></div>
      </div>
      <div>
        <div class="party-label">Document Terms / Reference</div>
        <div class="co-sub">${party.metaHtml || ''}</div>
      </div>
    </div>

    ${linesHtml}
    ${totalsHtml ? `<div class="summary"><table class="summary-table">${totalsHtml}</table></div>` : ''}
    ${extraHtml}

    <div class="sigs">
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-lbl">${esc(sigLeft)}</div>
        <div class="sig-lbl">Date: ____ / ____ / ______</div>
      </div>
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-lbl">${esc(sigRight)}</div>
        <div class="sig-lbl">Date: ____ / ____ / ______</div>
      </div>
    </div>

    <div class="foot">
      <span>${esc(footerNote || 'Generated by activeLABEL Autonomous Label ERP v2 (SQLite ACID Double-Entry Prototype)')}</span>
      <span>Ref: ${esc(docNo)}</span>
    </div>
  </div>
</body>
</html>`;
}

function findOrder(snap, docType, docNo) {
  const orders = snap.orderData?.rfqs || [];
  return orders.find(
    (o) =>
      o.id === docNo ||
      o.qtNo === docNo ||
      o.poNo === docNo ||
      o.invNo === docNo ||
      o.doNo === docNo ||
      o.grnNo === docNo ||
      (docType === 'inv' && o.invNo === docNo) ||
      (docType === 'qt' && o.qtNo === docNo),
  );
}

export function renderDocumentHtml(snap, rawDocType, rawDocNo) {
  const docType = String(rawDocType || 'inv').toLowerCase();
  const docNo = String(rawDocNo || '').trim();
  const meta = DOC_META[docType] || DOC_META.inv;

  const custById = new Map((snap.customers || []).map((c) => [c.customerId, c]));
  const supById = new Map((snap.suppliers || []).map((s) => [s.id, s]));

  // 0) Opening Balance Voucher (OB)
  if (docType === 'ob') {
    const movs = (snap.stockMovements || []).filter((m) => m.ref_no === docNo);
    const jrn = (snap.journals || []).find((j) => j.ref_no === docNo);
    if (!movs.length && !jrn) return null;
    const invTotal = movs.reduce((s, m) => s + Number(m.qty_delta) * Number(m.unit_cost), 0);
    return renderBase({
      meta,
      docNo,
      docDate: `${fmtDate(jrn?.created_at || movs[0]?.created_at)} (${fmtDateEn(jrn?.created_at || movs[0]?.created_at)})`,
      refPills: [{ label: 'Journal', value: jrn?.jrn_no }, { label: 'SKUs', value: String(movs.length) }],
      partyTitle: 'Internal Accounting Voucher',
      party: { name: COMPANY.nameTh, taxId: COMPANY.taxId, address: COMPANY.address, metaHtml: `Module: <b>OPENING</b><br/>Balanced: <b>Dr = Cr</b>` },
      linesHtml: `<table>
        <thead><tr><th>#</th><th>SKU</th><th>Lot No.</th><th class="num">Opening Qty</th><th class="num">Unit Cost</th><th class="num">Opening Value</th></tr></thead>
        <tbody>${movs.map((m, i) => `<tr><td>${i + 1}</td><td><b>${esc(m.sku)}</b></td><td>${esc(m.lot_no)}</td><td class="num">${m.qty_delta}</td><td class="num">฿${money(m.unit_cost)}</td><td class="num"><b>฿${money(m.qty_delta * m.unit_cost)}</b></td></tr>`).join('')}</tbody>
      </table>`,
      totalsHtml: `<tr><td>Opening Inventory (1140)</td><td class="num">฿${money(invTotal)}</td></tr><tr class="grand"><td>Total Opening Capital (Dr/Cr)</td><td class="num">฿${money(jrn?.total_dr || invTotal)}</td></tr>`,
      extraHtml: jrn ? `<div class="extra"><b>GL Memo:</b> ${esc(jrn.memo)} (${esc(jrn.jrn_no)})</div>` : '',
    });
  }

  // 1) WHT 50 ทวิ (Withholding Tax Certificate)
  if (docType === 'wht') {
    const pmt = (snap.payments || []).find((p) => p.wht_cert_no === docNo || p.no === docNo);
    if (!pmt) return null;
    const isRc = pmt.kind === 'RC';
    const counterparty = isRc ? custById.get(pmt.party_id) : supById.get(pmt.party_id);
    const payer = isRc
      ? { name: pmt.party_name, taxId: counterparty?.taxId || '0000000000000', address: counterparty?.zone || 'Thailand' }
      : { name: COMPANY.nameTh, taxId: COMPANY.taxId, address: COMPANY.address };
    const payee = isRc
      ? { name: COMPANY.nameTh, taxId: COMPANY.taxId, address: COMPANY.address }
      : { name: pmt.party_name, taxId: counterparty?.tax_id || '0000000000000', address: 'Thailand' };
    const exVatBase = pmt.wht_rate > 0 ? Math.round((pmt.wht_amount / (pmt.wht_rate / 100)) * 100) / 100 : pmt.gross_amount;

    const extra = `
      <div class="wht-grid">
        <div class="wht-row">
          <div>
            <div class="party-label">ผู้มีหน้าที่หักภาษี ณ ที่จ่าย (Payer / Withholder)</div>
            <div class="party-name">${esc(payer.name)}</div>
            <div class="co-sub">Tax ID: <b>${esc(payer.taxId)}</b></div>
            <div class="co-sub">${esc(payer.address)}</div>
          </div>
          <div>
            <div class="party-label">ผู้ถูกหักภาษี ณ ที่จ่าย (Payee)</div>
            <div class="party-name">${esc(payee.name)}</div>
            <div class="co-sub">Tax ID: <b>${esc(payee.taxId)}</b></div>
            <div class="co-sub">${esc(payee.address)}</div>
          </div>
        </div>
      </div>
      <div class="extra"><b>แบบยื่นรายการภาษี (Form):</b> ภ.ง.ด.53 (นิติบุคคล) · <b>Payment Ref:</b> ${esc(pmt.no)} (${esc(pmt.method)}) · <b>Invoice/Bill:</b> ${esc(pmt.ref_no)} · <b>Note:</b> Prototype certificate — not legally e-filed with Thai Revenue Department.</div>
    `;

    return renderBase({
      meta,
      docNo: pmt.wht_cert_no || pmt.no,
      docDate: `${fmtDate(pmt.created_at)} (${fmtDateEn(pmt.created_at)})`,
      refPills: [
        { label: 'Payment', value: pmt.no },
        { label: 'Ref Doc', value: pmt.ref_no },
        { label: 'Rate', value: `${pmt.wht_rate}%` },
      ],
      partyTitle: isRc ? 'Withheld By (Customer)' : 'Payee (Supplier)',
      party: {
        name: pmt.party_name,
        taxId: counterparty?.taxId || counterparty?.tax_id || '',
        address: counterparty?.zone || 'Thailand',
        metaHtml: `Method: <b>${esc(pmt.method)}</b><br/>Bank/Ref: <b>${esc(pmt.bank_name || '-')} ${esc(pmt.ref_code || '')}</b>`,
      },
      linesHtml: `<table>
        <thead><tr><th>ประเภทเงินได้พึงประเมิน (Income Type)</th><th class="center">วันเดือนปีที่จ่าย</th><th class="num">จำนวนเงินที่จ่าย (ก่อน VAT)</th><th class="num">อัตรา (%)</th><th class="num">ภาษีที่หักนำส่ง (฿)</th></tr></thead>
        <tbody>
          <tr>
            <td>ค่าบริการ / ค่าผลิตและจัดส่งฉลากและริบบอน (Section 40(8) / Hire of Work)</td>
            <td class="center">${esc(fmtDateEn(pmt.created_at))}</td>
            <td class="num">${money(exVatBase)}</td>
            <td class="num">${Number(pmt.wht_rate || 0).toFixed(2)}%</td>
            <td class="num"><b>${money(pmt.wht_amount)}</b></td>
          </tr>
        </tbody>
      </table>`,
      totalsHtml: `
        <tr><td>Gross Settlement (incl. VAT)</td><td class="num">฿${money(pmt.gross_amount)}</td></tr>
        <tr><td>Withholding Tax (${pmt.wht_rate}%)</td><td class="num">-฿${money(pmt.wht_amount)}</td></tr>
        <tr class="grand"><td>Net Cash Paid</td><td class="num">฿${money(pmt.net_amount)}</td></tr>
      `,
      extraHtml: extra,
      sigLeft: 'ผู้มีหน้าที่หักภาษี ณ ที่จ่าย',
      sigRight: 'ผู้รับเงิน / ผู้ถูกหักภาษี',
    });
  }

  // 2) Receipt (RC) or Payment Voucher (PV)
  if (docType === 'rc' || docType === 'pv') {
    const pmt = (snap.payments || []).find((p) => p.no === docNo);
    if (!pmt) return null;
    const isRc = docType === 'rc';
    const partyRec = isRc ? custById.get(pmt.party_id) : supById.get(pmt.party_id);
    return renderBase({
      meta,
      docNo: pmt.no,
      docDate: `${fmtDate(pmt.created_at)} (${fmtDateEn(pmt.created_at)})`,
      refPills: [
        { label: isRc ? 'Invoice' : 'AP Bill', value: pmt.ref_no },
        { label: 'Method', value: pmt.method },
        { label: 'WHT 50 ทวิ', value: pmt.wht_cert_no || null },
        { label: 'Cheque', value: pmt.cheque_no ? `${pmt.cheque_no} (${pmt.cheque_status})` : null },
      ],
      partyTitle: isRc ? 'Received From (Customer)' : 'Paid To (Supplier)',
      party: {
        name: pmt.party_name,
        taxId: partyRec?.taxId || partyRec?.tax_id || '',
        address: partyRec?.zone || 'Thailand',
        metaHtml: `Bank: <b>${esc(pmt.bank_name || '-')}</b><br/>Ref Code: <b>${esc(pmt.ref_code || pmt.cheque_no || '-')}</b><br/>Status: <b>${esc(pmt.cheque_status)}</b>`,
      },
      linesHtml: `<table>
        <thead><tr><th>#</th><th>Reference Document</th><th>Payment Method</th><th class="num">Gross Amount</th><th class="num">WHT (${pmt.wht_rate}%)</th><th class="num">Net Paid</th></tr></thead>
        <tbody>
          <tr>
            <td>1</td>
            <td><b>${esc(pmt.ref_no)}</b><div class="co-sub">${esc(pmt.note || (isRc ? 'Customer invoice settlement' : 'Supplier AP bill payment'))}</div></td>
            <td>${esc(pmt.method)}${pmt.cheque_no ? `<div class="co-sub">Chq: ${esc(pmt.cheque_no)} · Date: ${esc(pmt.cheque_date)}</div>` : ''}</td>
            <td class="num">฿${money(pmt.gross_amount)}</td>
            <td class="num">฿${money(pmt.wht_amount)}</td>
            <td class="num"><b>฿${money(pmt.net_amount)}</b></td>
          </tr>
        </tbody>
      </table>`,
      totalsHtml: `
        <tr><td>Gross Settled</td><td class="num">฿${money(pmt.gross_amount)}</td></tr>
        <tr><td>Withholding Tax (${pmt.wht_rate}%)</td><td class="num">-฿${money(pmt.wht_amount)}</td></tr>
        <tr class="grand"><td>Net Amount</td><td class="num">฿${money(pmt.net_amount)}</td></tr>
      `,
      sigLeft: isRc ? 'ผู้รับเงิน / Collector' : 'ผู้จัดทำ / Accountant',
      sigRight: isRc ? 'ผู้ชำระเงิน / Payer' : 'ผู้รับเงิน / Payee',
    });
  }

  // 2b) AP Bill / 3-Way Match Voucher (AP)
  if (docType === 'ap') {
    const bill = (snap.apBills || []).find((b) => b.ap_no === docNo);
    if (!bill) return null;
    const sup = supById.get(bill.supplier_id);
    const po = (snap.purchaseOrders || []).find((p) => p.po_no === bill.po_no);
    return renderBase({
      meta,
      docNo: bill.ap_no,
      docDate: `${fmtDate(bill.issue_date)} (${fmtDateEn(bill.issue_date)})`,
      refPills: [
        { label: 'PR', value: bill.pr_no },
        { label: 'PO', value: bill.po_no },
        { label: 'HGRN', value: bill.hgrn_no },
        { label: 'Vendor INV', value: bill.vendor_inv_no },
        { label: 'Status', value: bill.status },
      ],
      partyTitle: 'Supplier / เจ้าหนี้การค้า',
      party: {
        name: bill.supplier_name,
        taxId: sup?.tax_id || '',
        address: 'Vendor Warehouse / Factory',
        metaHtml: `Due Date: <b>${esc(fmtDateEn(bill.due_date))}</b><br/>Trigger: <b>${esc(bill.trigger_source || 'PO')}</b><br/>Match: <b>${esc(po?.match_status || 'matched_ap')}</b>`,
      },
      linesHtml: `<table>
        <thead><tr><th>#</th><th>Reference PO / HGRN</th><th>Vendor Invoice</th><th class="num">Subtotal</th><th class="num">Input VAT 7%</th><th class="num">Total Payable</th></tr></thead>
        <tbody>
          <tr>
            <td>1</td>
            <td><b>${esc(bill.po_no)}</b><div class="co-sub">HGRN: ${esc(bill.hgrn_no)}</div></td>
            <td>${esc(bill.vendor_inv_no)}</td>
            <td class="num">฿${money(bill.subtotal)}</td>
            <td class="num">฿${money(bill.vat_amount)}</td>
            <td class="num"><b>฿${money(bill.grand_total)}</b></td>
          </tr>
        </tbody>
      </table>`,
      totalsHtml: `
        <tr><td>Subtotal (Excl. VAT)</td><td class="num">฿${money(bill.subtotal)}</td></tr>
        <tr><td>Input VAT 7%</td><td class="num">฿${money(bill.vat_amount)}</td></tr>
        <tr><td>Paid to Date</td><td class="num">-฿${money(bill.paid_amount)}</td></tr>
        <tr class="grand"><td>Balance Due</td><td class="num">฿${money(bill.balance_due)}</td></tr>
      `,
      sigLeft: 'ฝ่ายบัญชีเจ้าหนี้ / AP Clerk',
      sigRight: 'ผู้อนุมัติจ่าย / Authorized',
    });
  }

  // 3) Credit / Debit Note (CN / DN)
  if (docType === 'cn' || docType === 'dn') {
    const note = (snap.creditDebitNotes || []).find((n) => n.no === docNo);
    if (!note) return null;
    const cust = custById.get(note.customer_id);
    return renderBase({
      meta,
      docNo: note.no,
      docDate: `${fmtDate(note.created_at)} (${fmtDateEn(note.created_at)})`,
      refPills: [
        { label: 'Original INV', value: note.inv_no },
        { label: 'Order', value: note.order_id },
      ],
      partyTitle: 'Customer / ลูกค้า',
      party: {
        name: note.customer_name,
        taxId: cust?.taxId || '',
        address: cust?.zone || '',
        metaHtml: `Reason: <b>${esc(note.reason)}</b>`,
      },
      linesHtml: `<table>
        <thead><tr><th>#</th><th>Description / รายการปรับปรุง</th><th class="num">Amount (Excl. VAT)</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>${esc(note.kind === 'CN' ? 'ลดหนี้ / รับคืนสินค้า (Credit Adjustment)' : 'เพิ่มหนี้ (Debit Adjustment)')} — อ้างอิง ${esc(note.inv_no)}<div class="co-sub">${esc(note.reason)}</div></td><td class="num">฿${money(note.subtotal)}</td></tr>
        </tbody>
      </table>`,
      totalsHtml: `
        <tr><td>Subtotal</td><td class="num">฿${money(note.subtotal)}</td></tr>
        <tr><td>VAT 7%</td><td class="num">฿${money(note.vat_amount)}</td></tr>
        <tr class="grand"><td>Total ${esc(note.kind)}</td><td class="num">฿${money(note.grand_total)}</td></tr>
      `,
    });
  }

  // 4) Billing Note (BN)
  if (docType === 'bn') {
    const bn = (snap.billingNotes || []).find((b) => b.bn_no === docNo);
    if (!bn) return null;
    const cust = custById.get(bn.customer_id);
    const invs = (snap.arInvoices || []).filter((a) => bn.invNos.includes(a.inv_no));
    const rowsHtml = invs
      .map(
        (inv, i) => `<tr>
          <td>${i + 1}</td>
          <td><b>${esc(inv.inv_no)}</b></td>
          <td>${esc(inv.order_id)}</td>
          <td class="center">${esc(fmtDateEn(inv.issue_date))}</td>
          <td class="center">${esc(fmtDateEn(inv.due_date))}</td>
          <td class="num">฿${money(inv.grand_total)}</td>
          <td class="num"><b>฿${money(inv.balance_due)}</b></td>
        </tr>`,
      )
      .join('');
    return renderBase({
      meta,
      docNo: bn.bn_no,
      docDate: `${fmtDate(bn.issue_date)} (${fmtDateEn(bn.issue_date)})`,
      refPills: [{ label: 'Invoices', value: String(invs.length) }, { label: 'Due Date', value: fmtDateEn(bn.due_date) }],
      partyTitle: 'Customer / ลูกค้าวางบิล',
      party: {
        name: bn.customer_name,
        taxId: cust?.taxId || '',
        address: cust?.zone || '',
        metaHtml: `Terms: <b>Net ${cust?.termsDays || 30} days</b><br/>Status: <b>${esc(bn.status)}</b>`,
      },
      linesHtml: `<table>
        <thead><tr><th>#</th><th>Invoice No.</th><th>Order</th><th class="center">Issue Date</th><th class="center">Due Date</th><th class="num">Original Total</th><th class="num">Balance Due</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>`,
      totalsHtml: `<tr class="grand"><td>Total Billed Amount</td><td class="num">฿${money(bn.total_amount)}</td></tr>`,
      sigLeft: 'ผู้วางบิล / Billing Clerk',
      sigRight: 'ผู้รับวางบิล / Customer',
    });
  }

  // 5) Purchase Requisition / Supplier PO / Replenishment PO / Hub GRN (PR / SPO / RPO / HGRN)
  if (docType === 'pr' || docType === 'spo' || docType === 'rpo' || docType === 'hgrn') {
    const po = (snap.purchaseOrders || []).find((p) => p.po_no === docNo || p.pr_no === docNo || p.hgrn_no === docNo);
    if (!po) return null;
    const sup = supById.get(po.supplier_id);
    const rowsHtml = (po.lines || [])
      .map(
        (l, i) => `<tr>
          <td>${i + 1}</td>
          <td><b>${esc(l.sku)}</b><div class="co-sub">${esc(l.item_name)}</div></td>
          <td class="num">${l.ordered_qty} ${esc(l.unit)}</td>
          <td class="num">${l.received_pass_qty}</td>
          <td class="num">${l.received_fail_qty}</td>
          <td class="num">฿${money(l.unit_cost)}</td>
          <td class="num">฿${money(l.line_total)}</td>
        </tr>`,
      )
      .join('');
    return renderBase({
      meta,
      docNo: docType === 'hgrn' ? (po.hgrn_no || po.po_no) : (docType === 'pr' ? (po.pr_no || po.po_no) : po.po_no),
      docDate: `${fmtDate(po.created_at)} (${fmtDateEn(po.created_at)})`,
      refPills: [
        { label: 'PR', value: po.pr_no },
        { label: 'PO', value: po.po_no },
        { label: 'Trigger', value: po.trigger_source },
        { label: 'Linked Order', value: po.linked_order_id || 'Hub Replenish' },
        { label: 'HGRN', value: po.hgrn_no },
        { label: 'Match', value: po.match_status },
      ],
      partyTitle: 'Supplier / ผู้ขาย',
      party: {
        name: po.supplier_name,
        taxId: sup?.tax_id || '',
        address: 'Vendor Warehouse / Factory',
        metaHtml: `ETA: <b>${esc(po.eta_date || '-')}</b><br/>Tracking: <b>${esc(po.tracking_no || '-')}</b><br/>Vendor INV: <b>${esc(po.vendor_inv_no || '-')}</b>`,
      },
      linesHtml: `<table>
        <thead><tr><th>#</th><th>SKU / Item</th><th class="num">Ordered</th><th class="num">QC Pass</th><th class="num">QC Fail</th><th class="num">Unit Cost</th><th class="num">Line Total</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>`,
      totalsHtml: `
        <tr><td>Subtotal</td><td class="num">฿${money(po.subtotal)}</td></tr>
        <tr><td>Input VAT 7%</td><td class="num">฿${money(po.vat_amount)}</td></tr>
        <tr class="grand"><td>Grand Total</td><td class="num">฿${money(po.grand_total)}</td></tr>
      `,
      extraHtml: `<div class="extra"><b>Requisition Reason (${esc(po.trigger_source || 'MANUAL')}):</b> ${esc(po.trigger_detail || '-')}${po.match_note ? `<br/><b>3-Way Match Note:</b> ${esc(po.match_note)}` : ''}</div>`,
      sigLeft: docType === 'hgrn' ? 'ผู้ตรวจรับ QC / Warehouse' : 'ฝ่ายจัดซื้อ / Buyer',
      sigRight: 'ผู้ขาย / Supplier',
    });
  }

  // 5b) Service Job Sheet & RMA Form (SRV)
  if (docType === 'srv') {
    const t = (snap.serviceTickets || []).find((x) => x.ticket_no === docNo);
    if (!t) return null;
    const cust = custById.get(t.customer_id);
    const parts = t.parts || [];
    const billSub = t.warranty_covered ? 0 : Math.round((Number(t.labor_fee || 0) + Number(t.parts_bill_total || 0)) * 100) / 100;
    const billVat = Math.round(billSub * 0.07 * 100) / 100;
    const billGrand = Math.round((billSub + billVat) * 100) / 100;
    const rowsHtml = [
      ...parts.map((p, i) => `<tr>
        <td>${i + 1}</td>
        <td><b>${esc(p.sku)}</b><div class="co-sub">${esc(p.item_name)}</div></td>
        <td class="num">${p.qty}</td>
        <td class="center">${p.billable ? 'Billable' : 'Warranty'}</td>
        <td class="num">${p.billable ? `฿${money(p.unit_price)}` : '฿0.00'}</td>
        <td class="num"><b>${p.billable ? `฿${money(p.qty * p.unit_price)}` : '฿0.00'}</b></td>
      </tr>`),
      `<tr>
        <td>${parts.length + 1}</td>
        <td><b>Service Labor / Field Calibration Fee</b><div class="co-sub">${esc(t.type)} · ${esc(t.visit_mode)}</div></td>
        <td class="num">1</td>
        <td class="center">${t.warranty_covered ? 'Warranty' : 'Billable'}</td>
        <td class="num">${t.warranty_covered ? '฿0.00' : `฿${money(t.labor_fee)}`}</td>
        <td class="num"><b>${t.warranty_covered ? '฿0.00' : `฿${money(t.labor_fee)}`}</b></td>
      </tr>`,
    ].join('');
    const logsHtml = (t.logs || []).length
      ? `<div class="extra"><b>Work Log Timeline:</b><ul style="margin:6px 0 0;padding-left:18px;">${t.logs.map((l) => `<li><b>${esc(l.stage)}</b> (${esc(fmtDateEn(l.created_at))} · ${esc(l.actor)}): ${esc(l.note)}</li>`).join('')}</ul></div>`
      : '';

    return renderBase({
      meta,
      docNo: t.ticket_no,
      docDate: `${fmtDate(t.created_at)} (${fmtDateEn(t.created_at)})`,
      refPills: [
        { label: 'Type', value: t.type },
        { label: 'Priority', value: t.priority },
        { label: 'Device', value: t.device_id || null },
        { label: 'Origin', value: t.ref_doc_no || null },
        { label: 'Invoice', value: t.service_inv_no || null },
        { label: 'Status', value: t.status },
      ],
      partyTitle: 'Customer / ผู้แจ้งซ่อม',
      party: {
        name: t.customer_name,
        taxId: cust?.taxId || '',
        address: cust?.zone || 'Thailand',
        metaHtml: `Technician: <b>${esc(t.assigned_tech || 'Unassigned')}</b><br/>Visit Mode: <b>${esc(t.visit_mode)}</b><br/>Coverage: <b>${t.warranty_covered ? 'Warranty / MA Covered' : 'Out-of-Warranty (Billable)'}</b>`,
      },
      linesHtml: `<div class="extra" style="margin-top:0;margin-bottom:12px;"><b>Reported Issue:</b> ${esc(t.summary || '-')}<br/><b>Technician Diagnosis:</b> ${esc(t.diagnosis || 'Pending diagnosis')}${t.resolution ? `<br/><b>Resolution:</b> ${esc(t.resolution)}` : ''}</div>
      <table>
        <thead><tr><th>#</th><th>Part / Service Description</th><th class="num">Qty</th><th class="center">Coverage</th><th class="num">Unit Price</th><th class="num">Amount</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>`,
      totalsHtml: t.warranty_covered
        ? `<tr class="grand"><td>Total Payable (Warranty Covered)</td><td class="num">฿0.00</td></tr>`
        : `<tr><td>Service Subtotal</td><td class="num">฿${money(billSub)}</td></tr><tr><td>VAT 7%</td><td class="num">฿${money(billVat)}</td></tr><tr class="grand"><td>Grand Total</td><td class="num">฿${money(billGrand)}</td></tr>`,
      extraHtml: logsHtml,
      sigLeft: `ช่างผู้ปฏิบัติงาน / ${t.assigned_tech || 'Technician'}`,
      sigRight: `ลูกค้าผู้รับมอบงาน / ${t.customer_signoff || 'Customer'}`,
    });
  }

  // 6) Order-based Commercial Documents (RFQ, QT, PO, INV, DO, GRN)
  const ord = findOrder(snap, docType, docNo);
  if (!ord) {
    // Fallback for Service Tax Invoices (where ar_invoices.order_id is SRV-...)
    if (docType === 'inv') {
      const ar = (snap.arInvoices || []).find((a) => a.inv_no === docNo && String(a.order_id || '').startsWith('SRV-'));
      if (ar) {
        const t = (snap.serviceTickets || []).find((x) => x.ticket_no === ar.order_id);
        const cust = custById.get(ar.customer_id);
        const parts = (t?.parts || []).filter((p) => p.billable);
        const rows = [
          ...parts.map((p, i) => `<tr><td>${i + 1}</td><td><b>${esc(p.sku)}</b><div class="co-sub">${esc(p.item_name)}</div></td><td class="num">${p.qty}</td><td class="num">฿${money(p.unit_price)}</td><td class="num"><b>฿${money(p.qty * p.unit_price)}</b></td></tr>`),
          ...(Number(t?.labor_fee || 0) > 0 ? [`<tr><td>${parts.length + 1}</td><td><b>Service Labor &amp; Calibration Fee</b><div class="co-sub">${esc(t?.ticket_no || '')} · ${esc(t?.type || '')}</div></td><td class="num">1</td><td class="num">฿${money(t.labor_fee)}</td><td class="num"><b>฿${money(t.labor_fee)}</b></td></tr>`] : []),
        ].join('');
        return renderBase({
          meta,
          docNo: ar.inv_no,
          docDate: `${fmtDate(ar.issue_date)} (${fmtDateEn(ar.issue_date)})`,
          refPills: [{ label: 'Service Case', value: ar.order_id }, { label: 'Device', value: t?.device_id || null }, { label: 'Terms', value: ar.payment_terms }],
          partyTitle: 'Customer / ลูกค้า',
          party: { name: ar.customer_name, taxId: cust?.taxId || '', address: cust?.zone || 'Thailand', metaHtml: `Due Date: <b>${esc(fmtDateEn(ar.due_date))}</b><br/>GL Account: <b>4120 Service Revenue</b><br/>Status: <b>${esc(ar.status)}</b>` },
          linesHtml: `<table><thead><tr><th>#</th><th>Service / Spare Part</th><th class="num">Qty</th><th class="num">Unit Price</th><th class="num">Line Total</th></tr></thead><tbody>${rows}</tbody></table>`,
          totalsHtml: `<tr><td>Subtotal (Excl. VAT)</td><td class="num">฿${money(ar.subtotal)}</td></tr><tr><td>VAT 7%</td><td class="num">฿${money(ar.vat_amount)}</td></tr><tr class="grand"><td>Grand Total</td><td class="num">฿${money(ar.grand_total)}</td></tr>`,
        });
      }
    }
    return null;
  }
  const cust = custById.get(ord.customerId);
  const displayNo =
    docType === 'qt' ? (ord.qtNo || ord.id)
      : docType === 'po' ? (ord.poNo || ord.id)
        : docType === 'inv' ? (ord.invNo || ord.id)
          : docType === 'do' ? (ord.doNo || ord.id)
            : docType === 'grn' ? (ord.grnNo || ord.id)
              : ord.id;

  const isLogistics = docType === 'do' || docType === 'grn';
  const rowsHtml = (ord.lines || [])
    .map(
      (l, i) => `<tr>
        <td>${i + 1}</td>
        <td><b>${esc(l.sku)}</b><div class="co-sub">${esc(l.item_name)}</div></td>
        <td class="num">${l.qty} ${esc(l.unit)}</td>
        ${isLogistics
          ? `<td class="num">${l.reserved_qty || 0}</td><td class="num">${l.shipped_qty || 0}</td>`
          : `<td class="num">฿${money(l.list_price || l.unit_price)}</td><td class="num">${Number(l.discount_pct || 0).toFixed(1)}%</td><td class="num">฿${money(l.unit_price)}</td><td class="num"><b>฿${money(l.line_total)}</b></td>`}
      </tr>`,
    )
    .join('');

  return renderBase({
    meta,
    docNo: displayNo,
    docDate: `${fmtDate(ord.createdAt)} (${fmtDateEn(ord.createdAt)})`,
    refPills: [
      { label: 'Origin', value: ord.originRef || ord.source },
      { label: 'RFQ', value: ord.id },
      { label: 'QT', value: ord.qtNo },
      { label: 'PO', value: ord.poNo },
      { label: 'INV', value: ord.invNo },
      { label: 'BN', value: ord.bnNo },
      { label: 'DO', value: ord.doNo },
      { label: 'GRN', value: ord.grnNo },
      { label: 'PR', value: ord.prNo },
      { label: 'SPO', value: ord.spoNo },
    ],
    partyTitle: 'Customer / ลูกค้า',
    party: {
      name: ord.customerName,
      taxId: cust?.taxId || '',
      address: cust?.zone || 'Bangkok, Thailand',
      metaHtml: `Terms: <b>${esc(ord.paymentTerms || 'Net 30')}</b><br/>Carrier: <b>${esc(ord.carrier || '-')}</b> ${ord.trackingNo ? `(${esc(ord.trackingNo)})` : ''}<br/>Status: <b>${esc(ord.status)}</b>`,
    },
    linesHtml: isLogistics
      ? `<table><thead><tr><th>#</th><th>SKU / Item Description</th><th class="num">Qty Ordered</th><th class="num">Reserved</th><th class="num">Shipped</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
      : `<table><thead><tr><th>#</th><th>SKU / Item Description</th><th class="num">Qty</th><th class="num">List Price</th><th class="num">Disc %</th><th class="num">Unit Price</th><th class="num">Line Total</th></tr></thead><tbody>${rowsHtml}</tbody></table>`,
    totalsHtml: isLogistics
      ? ''
      : `
        ${ord.discountTotal > 0 ? `<tr><td>Volume / Tier Discount</td><td class="num">-฿${money(ord.discountTotal)}</td></tr>` : ''}
        <tr><td>Subtotal (Excl. VAT)</td><td class="num">฿${money(ord.subtotal)}</td></tr>
        <tr><td>VAT 7%</td><td class="num">฿${money(ord.vatAmount)}</td></tr>
        <tr class="grand"><td>Grand Total</td><td class="num">฿${money(ord.grandTotal || ord.subtotal * 1.07)}</td></tr>
      `,
    extraHtml: ord.deliveryStop?.pod_receiver
      ? `<div class="extra"><b>Proof of Delivery (POD):</b> Received by <b>${esc(ord.deliveryStop.pod_receiver)}</b> · ${esc(ord.deliveryStop.pod_note || 'Signed')}</div>`
      : ord.note
        ? `<div class="extra"><b>Note:</b> ${esc(ord.note)}</div>`
        : '',
    sigLeft: docType === 'do' ? 'ผู้ส่งของ / Driver' : 'ผู้จัดทำ / Sales & Finance',
    sigRight: docType === 'grn' || docType === 'do' ? 'ผู้รับสินค้า / Receiver' : 'ผู้อนุมัติ / Customer',
  });
}
