import test from 'node:test';
import assert from 'node:assert/strict';
import { openErpDatabase } from '../db.mjs';
import { createErpEngine, sanitizePrintEvent } from '../erp-engine.mjs';
import { renderDocumentHtml } from '../documents.mjs';

function makeEngine() {
  const db = openErpDatabase(':memory:');
  const engine = createErpEngine(db, { seed: true });
  return { db, engine };
}

function assertBalanced(engine, label) {
  const tb = engine.getTrialBalance();
  const bs = engine.getBalanceSheet();
  const rec = engine.getSubledgerReconciliation();
  assert.equal(tb.isBalanced, true, `${label}: Trial Balance unbalanced Dr=${tb.totalDr} Cr=${tb.totalCr}`);
  assert.equal(bs.isBalanced, true, `${label}: Balance Sheet unbalanced A=${bs.totalAssets} L+E=${bs.totalLiabilitiesAndEquity}`);
  assert.equal(rec.allReconciled, true, `${label}: Sub-Ledger mismatch ${JSON.stringify(rec.rows.filter((r) => !r.reconciled))}`);
}

test('seed data initializes balanced GL, multi-line orders, exceptions, and WHT 50 ทวิ', () => {
  const { engine } = makeEngine();
  assertBalanced(engine, 'seed');

  const snap = engine.getBootstrapSnapshot('all');
  assert.ok(snap.orderData.rfqs.length >= 6, 'Should seed >= 6 orders');
  assert.ok(snap.exceptions.some((e) => e.category === 'CREDIT_HOLD'), 'Should seed CREDIT_HOLD exception');
  assert.ok(snap.exceptions.some((e) => e.category === '3WAY_VARIANCE'), 'Should seed 3WAY_VARIANCE exception');
  assert.ok(snap.exceptions.some((e) => e.category === 'RETRY_DELIVERY'), 'Should seed RETRY_DELIVERY exception');
  assert.ok(snap.exceptions.some((e) => e.category === 'PENDING_CHEQUE'), 'Should seed PENDING_CHEQUE exception');

  const whtPmt = snap.payments.find((p) => p.wht_cert_no);
  assert.ok(whtPmt, 'Should seed at least one WHT 50 ทวิ payment');
  const html = renderDocumentHtml(snap, 'wht', whtPmt.wht_cert_no);
  assert.ok(html && html.includes('หนังสือรับรองการหักภาษี ณ ที่จ่าย'), 'WHT 50 ทวิ HTML must render');
});

test('telemetry privacy allowlist strips sensitive fields & dedupes eventId', () => {
  const dirty = {
    eventId: 'priv-1',
    customerId: 'siam-apparel',
    customerName: 'Siam Apparel 192.168.1.55',
    deviceId: 'dev-01 10.0.0.5',
    widthMm: 50,
    heightMm: 25,
    gapMm: 2,
    copies: 1000,
    dpi: 203,
    mediaType: 'direct_thermal',
    printerModel: 'Zebra ZD421',
    barcode: '8851234567890',
    content: 'SECRET-CONTENT',
    serial: 'SN-99999',
    epc: '3034257BF4',
    tid: 'E2806894',
    image: 'data:image/png;base64,AAAA',
    templateName: 'Confidential.lbl',
  };
  const clean = sanitizePrintEvent(dirty);
  assert.equal('barcode' in clean, false);
  assert.equal('content' in clean, false);
  assert.equal('serial' in clean, false);
  assert.equal('epc' in clean, false);
  assert.equal('tid' in clean, false);
  assert.equal('image' in clean, false);
  assert.equal('templateName' in clean, false);
  assert.equal(clean.customerName.includes('192.168'), false);
  assert.equal(clean.deviceId.includes('10.0.0.5'), false);

  const { engine } = makeEngine();
  const r1 = engine.ingestPrintEvents([dirty], { triggerAuto: false });
  const r2 = engine.ingestPrintEvents([dirty], { triggerAuto: false });
  assert.equal(r1.accepted, 1);
  assert.equal(r2.accepted, 0);
  assert.equal(r2.duplicates, 1);
});

test('telemetry depletion auto-creates RFQ & Printhead PM ticket at 25km', () => {
  const { engine } = makeEngine();
  // Deplete customer forecast below 3 rolls and push printer past 25,000 meters
  const res = engine.ingestPrintEvents([
    {
      eventId: 'pm-deplete-1',
      customerId: 'siam-apparel',
      customerName: 'Siam Apparel Co.',
      deviceId: 'dev-pm-test',
      widthMm: 50,
      heightMm: 100,
      gapMm: 5,
      copies: 250000, // 26,250 m -> triggers PM ticket!
      dpi: 203,
      mediaType: 'direct_thermal',
      printerModel: 'Zebra ZT411',
      status: 'printed',
    },
  ]);
  assert.equal(res.accepted, 1);
  assert.ok(res.pmTickets.length >= 1, 'Should open Printhead PM ticket');
  assert.ok(res.autoCreatedOrders.length >= 1, 'Should auto-create RFQ on low stock');
  assertBalanced(engine, 'after telemetry auto');
});

test('zero-touch multi-line order lifecycle + SPO + QC HGRN + 3-Way Match + BN + POD->GRN + QR WHT', () => {
  const { engine } = makeEngine();
  engine.updateAutomationConfig({ mode: 'auto' });

  // Order qty exceeding hub stock (~27 rolls) on RFID yet inside ฿200k credit limit triggers back-to-back SPO + auto EDI + QC + 3-way match + INV + DO!
  const ord = engine.createSalesOrder({
    customerId: 'eastern-rfid',
    lines: [
      { sku: 'LBL-50x25-DT', qty: 10 },
      { sku: 'RFID-UHF-70x25', qty: 50 }, // exceeds hub on_hand so forces SPO, within credit limit!
    ],
    source: 'test_zero_touch',
    autoAdvance: true,
  });

  assert.ok(ord.qtNo, 'QT issued');
  assert.ok(ord.poNo, 'PO confirmed');
  assert.ok(ord.spoNo, 'Back-to-back SPO auto-issued');
  assert.ok(ord.hgrnNo, 'Hub GRN auto-received');
  assert.equal(ord.supplierMatchStatus, 'matched_ap', '3-Way Match posted AP');
  assert.ok(ord.invNo, 'Tax Invoice issued');
  assert.ok(ord.doNo, 'DO dispatched');

  // Verify credit gate HOLDS when an order exceeds available credit limit
  const overOrd = engine.createSalesOrder({
    customerId: 'eastern-rfid',
    lines: [{ sku: 'RFID-UHF-70x25', qty: 500 }],
    autoAdvance: true,
  });
  assert.equal(overOrd.poNo, null, 'Over-limit order must be held by credit gate');
  assert.ok(overOrd.holdReason.length > 0, 'Hold reason must be recorded');

  // POD auto-syncs Customer GRN
  const pod = engine.recordDeliveryStopOutcome(ord.doNo, { status: 'delivered', podReceiver: 'Khun Somchai' });
  assert.equal(pod.order.status, 'received');
  assert.ok(pod.order.grnNo, 'Customer GRN auto-created from POD');

  // PromptPay QR Receipt with WHT 3%
  const rc = engine.recordCustomerReceipt({ invNo: ord.invNo, method: 'PromptPay QR Webhook', whtRate: 3 });
  assert.ok(rc.receipt.wht_cert_no, 'WHT 50 ทวิ issued');
  assert.equal(rc.ar.status, 'paid');

  // Create Billing Note test on any open or simulated order
  const o2 = engine.createSalesOrder({ customerId: 'thaipack-logistics', lines: [{ sku: 'LBL-50x25-DT', qty: 5 }] });
  engine.issueQuotation(o2.id);
  engine.confirmCustomerPo(o2.id);
  const inv2 = engine.issueTaxInvoice(o2.id);
  const bn = engine.createBillingNote('thaipack-logistics', [inv2.invNo]);
  assert.ok(bn.bn_no);

  // Verify A4 rendering for all order docs
  const snap = engine.getBootstrapSnapshot('all');
  for (const [t, n] of [
    ['rfq', ord.id],
    ['qt', ord.qtNo],
    ['po', ord.poNo],
    ['spo', ord.spoNo],
    ['hgrn', ord.hgrnNo],
    ['inv', ord.invNo],
    ['do', ord.doNo],
    ['grn', pod.order.grnNo],
    ['rc', rc.receipt.no],
    ['wht', rc.receipt.wht_cert_no],
    ['bn', bn.bn_no],
  ]) {
    const html = renderDocumentHtml(snap, t, n);
    assert.ok(html && html.includes('<!DOCTYPE html>'), `Failed rendering ${t} ${n}`);
  }

  assertBalanced(engine, 'after full multi-line zero-touch lifecycle');
});

test('exception gates: delivery 3-fail escalation, PDC bounce restores AR, RMA quarantine -> CN, closed period guard', () => {
  const { engine } = makeEngine();

  // 1) 3-fail delivery escalation
  const o = engine.createSalesOrder({ customerId: 'siam-apparel', lines: [{ sku: 'LBL-50x25-DT', qty: 4 }] });
  engine.issueQuotation(o.id);
  engine.confirmCustomerPo(o.id);
  engine.issueTaxInvoice(o.id);
  const d = engine.dispatchDeliveryOrder(o.id);
  const f1 = engine.recordDeliveryStopOutcome(d.doNo, { status: 'failed', failReason: 'Attempt 1 closed' });
  assert.equal(f1.status, 'rerouted');
  assert.equal(f1.attempt, 2);
  const f2 = engine.recordDeliveryStopOutcome(d.doNo, { status: 'failed', failReason: 'Attempt 2 closed' });
  assert.equal(f2.status, 'rerouted');
  assert.equal(f2.attempt, 3);
  const f3 = engine.recordDeliveryStopOutcome(d.doNo, { status: 'failed', failReason: 'Attempt 3 closed' });
  assert.equal(f3.status, 'failed');
  assert.ok(f3.escalatedTicket, '3rd failure must open DELIVERY_ESCALATION ticket');

  // 2) PDC Cheque bounce restores AR balance & posts balanced reversal
  const snapBefore = engine.getBootstrapSnapshot('all');
  const pendingPdc = snapBefore.payments.find((p) => p.kind === 'RC' && p.cheque_no && p.cheque_status === 'pending_clear');
  assert.ok(pendingPdc);
  engine.updateChequeStatus(pendingPdc.no, 'bounced');
  const snapAfterBounce = engine.getBootstrapSnapshot('all');
  const restoredAr = snapAfterBounce.arInvoices.find((a) => a.inv_no === pendingPdc.ref_no);
  assert.ok(restoredAr.balance_due > 0, 'Bounced cheque must restore AR balance');

  // 3) RMA Quarantine -> CN
  const rma = engine.processRmaClaim({ orderId: o.id, sku: 'LBL-50x25-DT', qty: 1, reason: 'Bad adhesive', action: 'CN' });
  assert.ok(rma.resolutionDocNo.startsWith('CN'));
  const htmlCn = renderDocumentHtml(engine.getBootstrapSnapshot('all'), 'cn', rma.resolutionDocNo);
  assert.ok(htmlCn && htmlCn.includes('Credit Note'));

  // 4) Accounting invariants hold across ALL exceptions
  assertBalanced(engine, 'after all exceptions');

  // 5) Closed period blocks new GL postings
  const now = new Date();
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  engine.closeAccountingPeriod(ym, 'CLOSED', 'Test lock');
  assert.throws(() => engine.issueTaxInvoice(engine.createSalesOrder({ customerId: 'siam-apparel', lines: [{ sku: 'LBL-50x25-DT', qty: 2 }] }).id), /CLOSED/);
});

test('partial HGRN + multi-bill 3-way match, stock adjust, quarantine dispose, cancel release, scoping, CoA CRUD & PM reset', () => {
  const { engine } = makeEngine();

  // 1) Partial receive + 2 separate 3-Way Match AP bills on same PO
  const po = engine.createPurchaseOrder({
    kind: 'replenish',
    supplierId: 'sup-siam-factory',
    lines: [{ sku: 'LBL-50x25-DT', qty: 20, unitCost: 120 }],
  });
  engine.shipPurchaseOrder(po.po_no);
  const r1 = engine.receivePurchaseOrderQc(po.po_no, { passQtyBySku: { 'LBL-50x25-DT': 10 } });
  assert.equal(r1.po.status, 'partial_received');
  const m1 = engine.matchVendorInvoice3Way(po.po_no, { vendorInvNo: 'V-PART-1' });
  assert.equal(m1.varianceHold, false);
  assert.ok(m1.apNo);

  const r2 = engine.receivePurchaseOrderQc(po.po_no, { passQtyBySku: { 'LBL-50x25-DT': 10 } });
  assert.equal(r2.po.status, 'received');
  const m2 = engine.matchVendorInvoice3Way(po.po_no, { vendorInvNo: 'V-PART-2' });
  assert.equal(m2.varianceHold, false);
  assert.notEqual(m2.apNo, m1.apNo);
  assertBalanced(engine, 'after partial HGRN + 2 AP bills');

  // 2) Stock Adjust posts balanced GL 1140 <-> 5200
  engine.adjustStock({ sku: 'LBL-50x25-DT', qtyDelta: -3, note: 'Cycle count loss' });
  engine.adjustStock({ sku: 'LBL-50x25-DT', qtyDelta: 5, note: 'Cycle count gain' });
  assertBalanced(engine, 'after stock adjust');

  // 3) Quarantine disposition (vendor_return + scrap)
  engine.disposeQuarantineStock({ sku: 'RFID-UHF-70x25', qty: 1, action: 'vendor_return', note: 'Returned 1 crushed roll' });
  engine.disposeQuarantineStock({ sku: 'RFID-UHF-70x25', qty: 1, action: 'scrap', note: 'Scrapped 1 roll' });
  assertBalanced(engine, 'after quarantine dispose');

  // 4) Cancel Order releases reserved stock
  const beforeAvail = engine.getBootstrapSnapshot('all').products.find((p) => p.sku === 'LBL-100x150-DT').available;
  const ord = engine.createSalesOrder({ customerId: 'thaipack-logistics', lines: [{ sku: 'LBL-100x150-DT', qty: 10 }] });
  engine.issueQuotation(ord.id);
  const cRes = engine.confirmCustomerPo(ord.id, { autoChain: false });
  assert.equal(cRes.held, false);
  const midAvail = engine.getBootstrapSnapshot('all').products.find((p) => p.sku === 'LBL-100x150-DT').available;
  assert.equal(midAvail, beforeAvail - 10);
  const cancelled = engine.cancelSalesOrder(ord.id, { reason: 'Customer withdrew' });
  assert.equal(cancelled.status, 'cancelled');
  const afterAvail = engine.getBootstrapSnapshot('all').products.find((p) => p.sku === 'LBL-100x150-DT').available;
  assert.equal(afterAvail, beforeAvail);

  // 5) Customer scoping filters AR, routes, forecasts, and exceptions
  const scoped = engine.getBootstrapSnapshot('siam-apparel');
  assert.ok(scoped.arInvoices.every((a) => a.customer_id === 'siam-apparel'));
  assert.ok(scoped.forecasts.every((f) => f.customer_id === 'siam-apparel'));

  // 6) CoA CRUD
  const acc = engine.upsertGlAccount({ code: '5300', name: 'Delivery Fuel (ค่าน้ำมัน)', category: 'EXPENSE', normalSide: 'DR' });
  assert.equal(acc.code, '5300');

  // 7) Printhead PM reset
  engine.ingestPrintEvents([
    { eventId: 'pm-rst-1', customerId: 'siam-apparel', customerName: 'Siam Apparel Co.', deviceId: 'dev-pm-rst', widthMm: 50, heightMm: 100, gapMm: 5, copies: 250000, dpi: 203, mediaType: 'direct_thermal', printerModel: 'Zebra ZT411', status: 'printed' },
  ]);
  const devAfter = engine.completePrintheadPm({ deviceId: 'dev-pm-rst' });
  assert.equal(devAfter.last_pm_meters, devAfter.printed_meters_total);

  // 8) AP A4 voucher renders cleanly without active5 branding
  const snap = engine.getBootstrapSnapshot('all');
  const apHtml = renderDocumentHtml(snap, 'ap', m1.apNo);
  assert.ok(apHtml && apHtml.includes('ใบตั้งหนี้ผู้ขาย') && !apHtml.includes('active5'));

  assertBalanced(engine, 'after full polish test suite');
});

test('zero floating documents: stock card conservation, causal PR/PO/EV links, lineage, T-ledger & BN batch pay', () => {
  const { engine } = makeEngine();
  const snap = engine.getBootstrapSnapshot('all');

  // 1) Stock Card conservation: for EVERY SKU, SUM(ON_HAND movements) === product.on_hand!
  for (const p of snap.products) {
    const card = engine.getSkuStockCard(p.sku);
    assert.equal(card.reconciledOnHand, true, `Stock card mismatch for ${p.sku}: sum=${card.computedOnHand} vs on_hand=${p.on_hand}`);
    assert.ok(card.movements.some((m) => m.movement_type === 'OPENING'), `${p.sku} must have explicit OPENING movement`);
  }

  // 2) Zero orphan POs: every PO has a non-empty pr_no and trigger_source
  for (const po of snap.purchaseOrders) {
    assert.ok(po.pr_no && po.pr_no.startsWith('PR-'), `${po.po_no} missing PR number`);
    assert.ok(po.trigger_source, `${po.po_no} missing trigger_source`);
  }

  // 3) Every auto_telemetry order links to a real print_event for that exact customer
  const autoOrders = snap.orderData.rfqs.filter((o) => o.source === 'auto_telemetry');
  assert.ok(autoOrders.length >= 1, 'Should have causally triggered auto_telemetry order');
  for (const ao of autoOrders) {
    const ev = snap.rawEvents.find((e) => e.event_id === ao.originRef);
    assert.ok(ev, `Auto order ${ao.id} references missing print event ${ao.originRef}`);
    assert.equal(ev.customer_id, ao.customerId);
  }

  // 4) Custom-spec RFQ stays in rfq_requested even after running autonomous cycle
  const customOrd = snap.orderData.rfqs.find((o) => o.requiresManualQuote);
  assert.ok(customOrd, 'Should seed custom-spec manual-quote RFQ');
  engine.runAutonomousCycle('test');
  assert.equal(engine.getOrderFull(customOrd.id).status, 'rfq_requested');

  // 5) Document Lineage works across OB, EV, PR, SPO, RPO, HGRN, INV, BN, DO, GRN, RC, AP, PV, WHT, SRV
  const spo = snap.purchaseOrders.find((p) => p.kind === 'back_to_back');
  assert.ok(spo, 'Should seed back-to-back SPO');
  for (const ref of [
    snap.openingDocNo,
    autoOrders[0].originRef,
    spo.pr_no,
    spo.po_no,
    spo.hgrn_no,
    snap.billingNotes[0].bn_no,
    snap.apBills[0].ap_no,
    snap.payments[0].no,
  ]) {
    const lin = engine.getDocumentLineage(ref);
    assert.equal(lin.ok, true);
    assert.ok(lin.chain.length >= 1, `Lineage empty for ${ref}`);
  }

  // 6) GL Account T-Ledger closing balance equals Trial Balance netBalance
  const tb1110 = snap.financials.trialBalance.rows.find((r) => r.code === '1110').netBalance;
  const ledger1110 = engine.getAccountLedger('1110');
  assert.equal(ledger1110.closingBalance, tb1110);

  // 7) OB & PR printable A4 vouchers render cleanly
  assert.ok(renderDocumentHtml(snap, 'ob', snap.openingDocNo).includes('ใบสำคัญยอดยกมา'));
  assert.ok(renderDocumentHtml(snap, 'pr', spo.pr_no).includes('ใบขอซื้อสินค้า'));

  // 8) Billing Note batch payment settles bundled open invoices & preserves Dr===Cr and Sub-Ledger===GL
  const oNew = engine.createSalesOrder({ customerId: 'thaipack-logistics', lines: [{ sku: 'LBL-50x25-DT', qty: 6 }] });
  engine.issueQuotation(oNew.id);
  engine.confirmCustomerPo(oNew.id, { autoChain: false });
  const invNew = engine.issueTaxInvoice(oNew.id);
  const bnNew = engine.createBillingNote('thaipack-logistics', [invNew.invNo]);
  const payRes = engine.collectBillingNotePayment({ bnNo: bnNew.bn_no, method: 'Bank Transfer', whtRate: 3 });
  assert.equal(payRes.billingNote.status, 'paid');
  assert.equal(payRes.receipts.length, 1);

  assertBalanced(engine, 'after causal provenance & BN pay suite');
});

test('field service FSM: dispatch, diagnose, WMS spare parts, GL 4120 billing, PM reset, vendor quarantine return & A4 Job Sheet', () => {
  const { engine } = makeEngine();

  // 1) Seeded active printer repair case
  const initSnap = engine.getBootstrapSnapshot('all');
  const repair = initSnap.serviceTickets.find((t) => t.type === 'PRINTER_REPAIR');
  assert.ok(repair, 'Should seed an active PRINTER_REPAIR FSM case');
  assert.equal(repair.warranty_covered, 0);

  // 2) Update tech & labor fee
  const upd = engine.updateServiceCase(repair.ticket_no, {
    assignedTech: 'Somkiat T. (BKK Field)',
    visitMode: 'onsite',
    laborFee: 1500,
    diagnosis: 'Printhead element burnout — replaced PH-203DPI-STD',
  });
  assert.equal(upd.ticket.labor_fee, 1500);

  // 3) Issue spare part PH-203DPI-STD x 1 from Hub WMS -> posts 5100/1140 COGS & OUT_SERVICE stock movement
  const beforePh = engine.getSkuStockCard('PH-203DPI-STD').product.on_hand;
  const partRes = engine.issueServiceSparePart(repair.ticket_no, { sku: 'PH-203DPI-STD', qty: 1 });
  assert.equal(partRes.ticket.parts.length, 1);
  assert.equal(partRes.ticket.parts_bill_total, 6500);
  const phCard = engine.getSkuStockCard('PH-203DPI-STD');
  assert.equal(phCard.product.on_hand, beforePh - 1);
  assert.equal(phCard.reconciledOnHand, true);
  assertBalanced(engine, 'after issuing service spare part');

  // 4) Bill Service Tax Invoice (INV) -> posts AR 1120 / Service Revenue 4120 / Output VAT 2130
  const bill = engine.billServiceCase(repair.ticket_no);
  assert.ok(bill.invNo && bill.invNo.startsWith('INV-'));
  const pnl = engine.getIncomeStatement();
  assert.equal(pnl.serviceRevenue, 8000); // 1500 labor + 6500 printhead
  assertBalanced(engine, 'after billing service invoice GL 4120');

  // 5) Complete service case with PM meter reset
  const done = engine.completeServiceCase(repair.ticket_no, {
    resolution: 'Replaced printhead and calibrated 203 DPI burn test',
    customerSignoff: 'Khun Somying',
    resetPm: true,
  });
  assert.equal(done.ticket.status, 'resolved');
  const dev = engine.getBootstrapSnapshot('all').devices.find((d) => d.device_id === repair.device_id);
  assert.equal(dev.last_pm_meters, dev.printed_meters_total);

  // 6) Verify printable A4 Service Job Sheet (SRV) & Service INV + full SRV lineage
  const snap = engine.getBootstrapSnapshot('all');
  const srvHtml = renderDocumentHtml(snap, 'srv', repair.ticket_no);
  assert.ok(srvHtml && srvHtml.includes('ใบแจ้งซ่อม') && srvHtml.includes('PH-203DPI-STD'));
  const invHtml = renderDocumentHtml(snap, 'inv', bill.invNo);
  assert.ok(invHtml && invHtml.includes('4120 Service Revenue') && invHtml.includes('8,560.00'));
  const lin = engine.getDocumentLineage(repair.ticket_no);
  assert.ok(lin.chain.some((c) => c.refNo === bill.invNo));

  // 7) Close QC_VENDOR_CLAIM returning defective rolls from Quarantine 1145 -> GRNI 2112
  const qcClaim = snap.serviceTickets.find((t) => t.type === 'QC_VENDOR_CLAIM' && t.status !== 'resolved');
  assert.ok(qcClaim, 'Should have open QC_VENDOR_CLAIM');
  engine.completeServiceCase(qcClaim.ticket_no, {
    resolution: 'Vendor accepted return of crushed RFID rolls',
    customerSignoff: 'Thai RFID Supply Ltd.',
    returnVendorQuarantine: true,
  });
  assertBalanced(engine, 'after closing QC vendor claim with quarantine return');
});
