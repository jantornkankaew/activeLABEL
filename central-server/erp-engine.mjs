import crypto from 'node:crypto';
import { DEFAULT_AUTOMATION_RULES, plain, plainAll, ymFromSec } from './db.mjs';

const ALLOWED_MEDIA_TYPES = new Set(['direct_thermal', 'thermal_transfer', 'rfid', 'unknown']);
const ALLOWED_STATUSES = new Set(['spooled', 'printed', 'completed', 'failed', 'unknown', 'queued']);
const IPV4_RE = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;

function r2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function stripIp(str) {
  return String(str ?? '').replace(IPV4_RE, '').replace(/\s+/g, ' ').trim();
}

export function sanitizePrintEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const eventId = typeof raw.eventId === 'string' && raw.eventId.trim() ? raw.eventId.trim().slice(0, 64) : null;
  if (!eventId) return null;

  const deviceId =
    typeof raw.deviceId === 'string' && raw.deviceId.trim()
      ? stripIp(raw.deviceId).slice(0, 64) || 'anon-device'
      : 'anon-device';

  const rawCustId = typeof raw.customerId === 'string' ? raw.customerId.trim() : '';
  const customerId = rawCustId
    ? rawCustId.toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 48) || 'unassigned'
    : 'unassigned';

  const customerName = stripIp(raw.customerName || '').slice(0, 64) || (customerId === 'unassigned' ? 'Unassigned' : customerId);
  const clamp = (v, min, max, fb) => {
    const n = Number(v);
    return Number.isFinite(n) ? r2(Math.max(min, Math.min(max, n))) : fb;
  };

  const widthMm = clamp(raw.widthMm, 5, 500, 0);
  const heightMm = clamp(raw.heightMm, 5, 1000, 0);
  const gapMm = clamp(raw.gapMm, 0, 50, 0);
  const copies = Math.max(1, Math.min(1_000_000, Math.round(Number(raw.copies) || 1)));
  const dpi = Math.max(72, Math.min(1200, Math.round(Number(raw.dpi) || 203)));
  const mediaRaw = String(raw.mediaType || 'unknown').toLowerCase().replace(/\s+/g, '_');
  const mediaType = ALLOWED_MEDIA_TYPES.has(mediaRaw) ? mediaRaw : 'unknown';
  const statusRaw = String(raw.status || 'printed').toLowerCase();
  const status = ALLOWED_STATUSES.has(statusRaw) ? statusRaw : 'printed';
  const printerModel = stripIp(raw.printerModel || 'Generic Thermal').slice(0, 64) || 'Generic Thermal';

  const tsNow = nowSec();
  const ts = Number(raw.createdAt);
  const createdAt = Number.isFinite(ts) && ts > 1_600_000_000 && ts < tsNow + 86400 ? Math.floor(ts) : tsNow;

  // Strictly allowlisted object — never keeps barcode, content, serial, epc, tid, image, templateName, or IPs
  return {
    eventId,
    customerId,
    customerName,
    deviceId,
    widthMm,
    heightMm,
    gapMm,
    copies,
    dpi,
    mediaType,
    printerModel,
    status,
    createdAt,
    receivedAt: tsNow,
  };
}

export function createErpEngine(db, { seed = true } = {}) {
  const { sqlite, tx, nextDocNo } = db;

  /* ---------------- LOW-LEVEL HELPERS ---------------- */
  function getAutomationConfig() {
    const row = plain(sqlite.prepare('SELECT * FROM automation_config WHERE id = 1').get());
    const rules = { ...DEFAULT_AUTOMATION_RULES, ...(row ? JSON.parse(row.rules_json || '{}') : {}) };
    return {
      mode: row?.mode || 'hybrid',
      enabled: !!row?.enabled,
      intervalSec: row?.interval_sec || 15,
      rules,
      lastRunAt: row?.last_run_at || null,
      totalActions: row?.total_actions || 0,
    };
  }

  function logAuto(rule, refNo, outcome, detail, ts = nowSec()) {
    sqlite
      .prepare('INSERT INTO automation_logs (rule, ref_no, outcome, detail, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(rule, String(refNo || 'SYSTEM'), outcome, String(detail || '').slice(0, 300), ts);
    if (outcome === 'executed') {
      sqlite.prepare('UPDATE automation_config SET total_actions = total_actions + 1 WHERE id = 1').run();
    }
  }

  function logAudit(orderId, docNo, stage, actor, note, ts = nowSec()) {
    sqlite
      .prepare('INSERT INTO order_audit_logs (order_id, doc_no, stage, actor, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(orderId, docNo || '', stage, actor || 'system', String(note || '').slice(0, 300), ts);
  }

  function raiseException({ category, severity = 'high', refNo, entityId = '', partyName = '', title, reason, suggestedAction = '', payload = {}, ts = nowSec() }) {
    const existing = sqlite
      .prepare("SELECT id FROM exceptions_queue WHERE category = ? AND ref_no = ? AND status = 'open'")
      .get(category, refNo);
    if (existing) return existing.id;
    const id = `EXC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    sqlite
      .prepare(
        `INSERT INTO exceptions_queue
         (id, category, severity, ref_no, entity_id, party_name, title, reason, suggested_action, payload_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
      )
      .run(id, category, severity, refNo, entityId, partyName, title, reason, suggestedAction, JSON.stringify(payload), ts);
    return id;
  }

  function resolveExceptionsByRef(category, refNo, ts = nowSec()) {
    sqlite
      .prepare("UPDATE exceptions_queue SET status = 'resolved', resolved_at = ? WHERE category = ? AND ref_no = ? AND status = 'open'")
      .run(ts, category, refNo);
  }

  function ensurePeriodOpen(ym) {
    const row = sqlite.prepare('SELECT status FROM accounting_periods WHERE ym = ?').get(ym);
    if (!row) {
      sqlite.prepare("INSERT INTO accounting_periods (ym, status, note) VALUES (?, 'OPEN', 'Auto-created period')").run(ym);
      return;
    }
    if (row.status === 'CLOSED') {
      throw new Error(`Accounting period ${ym} is CLOSED — cannot post journal entries`);
    }
  }

  function getAccount(code) {
    const acc = plain(sqlite.prepare('SELECT * FROM gl_accounts WHERE code = ?').get(code));
    if (!acc) throw new Error(`Unknown GL account code: ${code}`);
    return acc;
  }

  function postJournal({ refNo, sourceModule, memo, lines, ts = nowSec(), allowZero = false }) {
    const cleanLines = lines
      .map((l) => ({
        accountCode: String(l.accountCode),
        dr: r2(l.dr || 0),
        cr: r2(l.cr || 0),
      }))
      .filter((l) => l.dr > 0 || l.cr > 0);
    if (cleanLines.length === 0) {
      if (allowZero) return null;
      throw new Error(`Empty journal for ${refNo}`);
    }
    const totalDr = r2(cleanLines.reduce((s, l) => s + l.dr, 0));
    const totalCr = r2(cleanLines.reduce((s, l) => s + l.cr, 0));
    if (Math.abs(totalDr - totalCr) >= 0.01) {
      throw new Error(`Unbalanced GL journal for ${refNo}: Dr=${totalDr} Cr=${totalCr}`);
    }
    const periodYm = ymFromSec(ts);
    ensurePeriodOpen(periodYm);

    const jrnNo = nextDocNo('JRN', ts);
    sqlite
      .prepare('INSERT INTO gl_journals (jrn_no, period_ym, ref_no, source_module, memo, total_dr, total_cr, balanced, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)')
      .run(jrnNo, periodYm, refNo, sourceModule, memo, totalDr, totalCr, ts);

    const insLine = sqlite.prepare(
      'INSERT INTO gl_journal_lines (jrn_no, account_code, account_name, dr, cr) VALUES (?, ?, ?, ?, ?)',
    );
    for (const l of cleanLines) {
      const acc = getAccount(l.accountCode);
      insLine.run(jrnNo, acc.code, acc.name, l.dr, l.cr);
    }
    return jrnNo;
  }

  function addMovement({ sku, lotNo = '', movementType, bucket = 'ON_HAND', qtyDelta, unitCost = 0, refNo = '', note = '', ts = nowSec() }) {
    const id = nextDocNo('MOV', ts);
    sqlite
      .prepare('INSERT INTO stock_movements (id, sku, lot_no, movement_type, bucket, qty_delta, unit_cost, ref_no, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, sku, lotNo || `LOT-${ymFromSec(ts)}`, movementType, bucket, Math.round(qtyDelta), r2(unitCost), refNo, note, ts);
    return id;
  }

  function ensureCustomer(customerId, customerName) {
    const cleanId = String(customerId || 'unassigned').toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 48) || 'unassigned';
    let cust = plain(sqlite.prepare('SELECT * FROM customers WHERE id = ?').get(cleanId));
    if (!cust) {
      sqlite
        .prepare('INSERT INTO customers (id, name, zone, credit_limit, terms_days, credit_hold, tier, auto_accept_qt, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?)')
        .run(cleanId, customerName || cleanId, 'BKK-Central', 80000, 30, 'STANDARD', nowSec());
      cust = plain(sqlite.prepare('SELECT * FROM customers WHERE id = ?').get(cleanId));
    }
    return cust;
  }

  function getCustomerCreditSummary(customerId) {
    const ts = nowSec();
    const cust = ensureCustomer(customerId, customerId);
    const openRows = plainAll(sqlite.prepare('SELECT balance_due, due_date FROM ar_invoices WHERE customer_id = ? AND balance_due > 0.01').all(cust.id));
    const usedCredit = r2(openRows.reduce((s, r) => s + Number(r.balance_due), 0));
    const overdueAmount = r2(openRows.filter((r) => r.due_date < ts).reduce((s, r) => s + Number(r.balance_due), 0));
    const overdue90 = openRows.some((r) => Math.floor((ts - r.due_date) / 86400) > 90);
    const availableCredit = r2(cust.credit_limit - usedCredit);
    const utilPct = cust.credit_limit > 0 ? Math.round((usedCredit / cust.credit_limit) * 100) : 0;
    const status = cust.credit_hold
      ? 'HOLD'
      : usedCredit > cust.credit_limit
        ? 'OVER_LIMIT'
        : utilPct >= 80
          ? 'NEAR_LIMIT'
          : 'OK';
    return {
      customerId: cust.id,
      customerName: cust.name,
      taxId: cust.tax_id,
      zone: cust.zone,
      tier: cust.tier,
      creditLimit: r2(cust.credit_limit),
      termsDays: cust.terms_days,
      creditHold: !!cust.credit_hold,
      autoAcceptQt: !!cust.auto_accept_qt,
      usedCredit,
      availableCredit,
      overdueAmount,
      overdue90,
      utilPct,
      status,
    };
  }

  function calcTieredUnitPrice(product, qty, customerTier = 'STANDARD') {
    let base = Number(product.base_price);
    if (qty >= product.tier2_qty && product.tier2_price > 0) base = Number(product.tier2_price);
    else if (qty >= product.tier1_qty && product.tier1_price > 0) base = Number(product.tier1_price);

    const tierDiscountPct = customerTier === 'ENTERPRISE' ? 5 : customerTier === 'VIP' ? 3 : 0;
    const unitPrice = r2(base * (1 - tierDiscountPct / 100));
    const listPrice = Number(product.base_price);
    const totalDiscountPct = listPrice > 0 ? r2(((listPrice - unitPrice) / listPrice) * 100) : 0;
    return { listPrice: r2(listPrice), unitPrice, discountPct: Math.max(0, totalDiscountPct) };
  }

  function agingBucket(dueDate, balanceDue, ts = nowSec()) {
    if (balanceDue <= 0.01) return 'Paid';
    const d = Math.floor((ts - dueDate) / 86400);
    if (d <= 0) return 'Current';
    if (d <= 30) return '1-30d';
    if (d <= 60) return '31-60d';
    if (d <= 90) return '61-90d';
    return '90+d';
  }

  function matchSkuForTelemetry(ev) {
    const products = plainAll(sqlite.prepare('SELECT * FROM products').all());
    const exact = products.find(
      (p) => Math.abs(p.width_mm - ev.widthMm) <= 2 && Math.abs(p.height_mm - ev.heightMm) <= 2 && p.category !== 'PRINTHEAD',
    );
    if (exact) return exact;
    if (ev.mediaType === 'rfid') {
      return products.find((p) => p.category === 'RFID') || products[0];
    }
    if (ev.mediaType === 'thermal_transfer') {
      return products.find((p) => p.sku === 'LBL-40x22-TT') || products[0];
    }
    return products.find((p) => p.sku === 'LBL-50x25-DT') || products[0];
  }

  function getOrderFull(orderId) {
    const order = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
    if (!order) return null;
    const lines = plainAll(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ? ORDER BY line_no ASC').all(orderId));
    const linkedPos = plainAll(sqlite.prepare('SELECT * FROM purchase_orders WHERE linked_order_id = ? ORDER BY created_at DESC').all(orderId)).map((po) => ({
      ...po,
      lines: plainAll(sqlite.prepare('SELECT * FROM purchase_order_lines WHERE po_no = ?').all(po.po_no)),
    }));
    const audit = plainAll(sqlite.prepare('SELECT * FROM order_audit_logs WHERE order_id = ? ORDER BY id ASC').all(orderId));
    const cnDns = plainAll(sqlite.prepare('SELECT * FROM credit_debit_notes WHERE order_id = ? ORDER BY created_at DESC').all(orderId));
    const stop = plain(sqlite.prepare('SELECT * FROM delivery_stops WHERE order_id = ? ORDER BY attempt DESC, updated_at DESC LIMIT 1').get(orderId));
    const receipts = order.inv_no
      ? plainAll(sqlite.prepare("SELECT * FROM treasury_payments WHERE kind = 'RC' AND ref_no = ? ORDER BY created_at DESC").all(order.inv_no))
      : [];
    const tickets = plainAll(sqlite.prepare('SELECT * FROM service_tickets WHERE order_id = ? ORDER BY created_at DESC').all(orderId));
    return formatCompatOrder({ ...order, lines, linkedPos, audit, cnDns, deliveryStop: stop, receipts, tickets });
  }

  /**
   * Formats an order into a superset that is 100% backward-compatible with
   * activeLABEL Studio (web/src/editor/StartScreen.tsx) AND rich ERP v2 UI.
   */
  function formatCompatOrder(o) {
    const first = o.lines?.[0] || null;
    const extraCount = (o.lines?.length || 0) > 1 ? o.lines.length - 1 : 0;
    const totalQty = (o.lines || []).reduce((s, l) => s + Number(l.qty || 0), 0);
    const totalCost = (o.lines || []).reduce((s, l) => s + Number(l.cost_unit || 0) * Number(l.qty || 0), 0);
    const activeSpo = o.linkedPos?.[0] || null;
    const totalReceivedPass = activeSpo
      ? (activeSpo.lines || []).reduce((s, l) => s + Number(l.received_pass_qty || 0), 0)
      : 0;
    const totalSpoCost = activeSpo ? Number(activeSpo.subtotal || 0) : totalCost;
    const marginAmount = r2(Number(o.subtotal || 0) - totalSpoCost);
    const marginPct = o.subtotal > 0 ? Math.round((marginAmount / o.subtotal) * 100) : 0;

    return {
      // Compatible camelCase keys for web/src/editor/StartScreen.tsx & legacy hub callers
      id: o.id,
      qtNo: o.qt_no,
      poNo: o.po_no,
      invNo: o.inv_no,
      bnNo: o.bn_no,
      doNo: o.do_no,
      grnNo: o.grn_no,
      spoNo: activeSpo?.po_no || null,
      hgrnNo: activeSpo?.hgrn_no || null,
      supplierStatus: activeSpo?.status || null,
      supplierMatchStatus: activeSpo?.match_status || null,
      customerId: o.customer_id,
      customerName: o.customer_name,
      sku: first?.sku || 'CUSTOM',
      itemName: first ? (extraCount > 0 ? `${first.item_name} (+${extraCount} items)` : first.item_name) : o.id,
      qty: totalQty || first?.qty || 0,
      unit: first?.unit || 'rolls',
      lineCount: o.lines?.length || 0,
      lines: o.lines || [],
      linkedPos: o.linkedPos || [],
      audit: o.audit || [],
      history: (o.audit || []).map((a) => ({ status: a.stage, note: a.note, at: a.created_at, actor: a.actor })),
      cnDns: o.cnDns || [],
      receipts: o.receipts || [],
      tickets: o.tickets || [],
      deliveryStop: o.deliveryStop || null,
      status: o.status,
      source: o.source,
      originRef: o.origin_ref || '',
      originDetail: o.origin_detail || '',
      requiresManualQuote: !!o.requires_manual_quote,
      prNo: activeSpo?.pr_no || null,
      supplier: activeSpo?.supplier_name || 'Active 5 Direct Store',
      quotedUnitPrice: first?.unit_price ?? null,
      quotedTotal: o.subtotal ? r2(o.subtotal) : null,
      subtotal: r2(o.subtotal),
      discountTotal: r2(o.discount_total),
      vatAmount: o.vat_amount ? r2(o.vat_amount) : 0,
      grandTotal: o.grand_total ? r2(o.grand_total) : 0,
      cogsTotal: r2(o.cogs_total),
      supplierCostTotal: r2(totalSpoCost),
      marginAmount,
      marginPct,
      leadTimeDays: activeSpo ? 3 : 2,
      paymentTerms: o.payment_terms || 'Net 30',
      carrier: o.carrier || '',
      trackingNo: o.tracking_no || '',
      holdReason: o.hold_reason || '',
      note: o.note || '',
      createdAt: o.created_at,
      updatedAt: o.updated_at,
      quotedAt: o.quoted_at,
      orderedAt: o.ordered_at,
      invoicedAt: o.invoiced_at,
      shippedAt: o.shipped_at,
      receivedAt: o.received_at,
      receivedPassQty: totalReceivedPass,
    };
  }

  /* ---------------- 1. TELEMETRY & FORECASTING ---------------- */
  function ingestPrintEvents(rawEvents, { triggerAuto = true } = {}) {
    const arr = Array.isArray(rawEvents) ? rawEvents : [rawEvents];
    let accepted = 0;
    let duplicates = 0;
    let rejected = 0;
    const acceptedIds = [];
    const autoCreatedOrders = [];
    const pmTickets = [];
    const cfg = getAutomationConfig();

    tx(() => {
      const insEv = sqlite.prepare(
        `INSERT OR IGNORE INTO print_events
         (event_id, customer_id, customer_name, device_id, width_mm, height_mm, gap_mm, copies, dpi, media_type, printer_model, status, created_at, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const raw of arr) {
        const ev = sanitizePrintEvent(raw);
        if (!ev) {
          rejected += 1;
          continue;
        }
        const info = insEv.run(
          ev.eventId, ev.customerId, ev.customerName, ev.deviceId,
          ev.widthMm, ev.heightMm, ev.gapMm, ev.copies, ev.dpi,
          ev.mediaType, ev.printerModel, ev.status, ev.createdAt, ev.receivedAt,
        );
        acceptedIds.push(ev.eventId);
        if (info.changes === 0) {
          duplicates += 1;
          continue;
        }
        accepted += 1;
        ensureCustomer(ev.customerId, ev.customerName);

        // Update printhead cumulative meters
        const printedMeters = r2(((ev.heightMm + ev.gapMm) * ev.copies) / 1000);
        let dev = plain(sqlite.prepare('SELECT * FROM printer_devices WHERE device_id = ?').get(ev.deviceId));
        if (!dev) {
          sqlite
            .prepare('INSERT INTO printer_devices (device_id, customer_id, printer_model, dpi, printed_meters_total, pm_interval_meters, last_pm_meters, last_seen_at) VALUES (?, ?, ?, ?, ?, 25000, 0, ?)')
            .run(ev.deviceId, ev.customerId, ev.printerModel, ev.dpi, printedMeters, ev.createdAt);
          dev = plain(sqlite.prepare('SELECT * FROM printer_devices WHERE device_id = ?').get(ev.deviceId));
        } else {
          sqlite
            .prepare('UPDATE printer_devices SET printed_meters_total = printed_meters_total + ?, last_seen_at = ?, printer_model = ?, dpi = ? WHERE device_id = ?')
            .run(printedMeters, ev.createdAt, ev.printerModel, ev.dpi, ev.deviceId);
          dev.printed_meters_total = r2(dev.printed_meters_total + printedMeters);
        }

        // Check Printhead PM threshold
        if (
          triggerAuto &&
          cfg.mode !== 'manual' &&
          cfg.rules.autoTelemetryForecast &&
          dev.printed_meters_total - dev.last_pm_meters >= dev.pm_interval_meters
        ) {
          const existsPm = sqlite
            .prepare("SELECT ticket_no FROM service_tickets WHERE ref_doc_no = ? AND type = 'PRINTHEAD_PM' AND status != 'resolved'")
            .get(dev.device_id);
          if (!existsPm) {
            const t = createServiceTicketInternal({
              customerId: dev.customer_id,
              customerName: ensureCustomer(dev.customer_id, ev.customerName).name,
              refDocNo: dev.device_id,
              sku: 'PH-203DPI-STD',
              qty: 1,
              type: 'PRINTHEAD_PM',
              priority: 'high',
              summary: `Printhead ${dev.printer_model} (${dev.device_id}) reached ${Math.round(dev.printed_meters_total).toLocaleString()} m printed — schedule PM cleaning/inspection.`,
              autoCreated: true,
              ts: ev.createdAt,
            });
            pmTickets.push(t.ticket_no);
            logAuto('autoTelemetryForecast', t.ticket_no, 'executed', `Opened Printhead PM for ${dev.device_id} at ${Math.round(dev.printed_meters_total)} m`, ev.createdAt);
          }
        }

        // Update customer roll depletion forecast
        const skuProd = matchSkuForTelemetry(ev);
        if (skuProd && skuProd.labels_per_roll > 0) {
          const rollsUsed = ev.copies / skuProd.labels_per_roll;
          let fc = plain(
            sqlite.prepare('SELECT * FROM customer_stock_forecasts WHERE customer_id = ? AND sku = ?').get(ev.customerId, skuProd.sku),
          );
          if (!fc) {
            const initialRolls = Math.max(0.5, r2(8 - rollsUsed));
            sqlite
              .prepare('INSERT INTO customer_stock_forecasts (customer_id, sku, est_rolls_on_hand, printed_labels_total, daily_burn_labels, auto_rfq_threshold, updated_at) VALUES (?, ?, ?, ?, ?, 3.0, ?)')
              .run(ev.customerId, skuProd.sku, initialRolls, ev.copies, Math.max(50, ev.copies), ev.createdAt);
            fc = plain(sqlite.prepare('SELECT * FROM customer_stock_forecasts WHERE customer_id = ? AND sku = ?').get(ev.customerId, skuProd.sku));
          } else {
            const nextRolls = Math.max(0, r2(fc.est_rolls_on_hand - rollsUsed));
            const nextTotal = fc.printed_labels_total + ev.copies;
            const nextBurn = Math.round(fc.daily_burn_labels * 0.7 + ev.copies * 0.3);
            sqlite
              .prepare('UPDATE customer_stock_forecasts SET est_rolls_on_hand = ?, printed_labels_total = ?, daily_burn_labels = ?, updated_at = ? WHERE customer_id = ? AND sku = ?')
              .run(nextRolls, nextTotal, Math.max(50, nextBurn), ev.createdAt, ev.customerId, skuProd.sku);
            fc.est_rolls_on_hand = nextRolls;
          }

          // Auto-create RFQ when customer's estimated stock drops <= threshold
          if (
            triggerAuto &&
            cfg.mode !== 'manual' &&
            cfg.rules.autoTelemetryForecast &&
            fc.est_rolls_on_hand <= fc.auto_rfq_threshold
          ) {
            const hasOpen = sqlite
              .prepare(
                `SELECT so.id FROM sales_orders so
                 JOIN sales_order_lines sol ON sol.order_id = so.id
                 WHERE so.customer_id = ? AND sol.sku = ? AND so.status NOT IN ('received','cancelled')
                 LIMIT 1`,
              )
              .get(ev.customerId, skuProd.sku);
            if (!hasOpen) {
              const orderQty = Math.max(10, Math.round(skuProd.tier1_qty || 12));
              const ord = createSalesOrderInternal({
                customerId: ev.customerId,
                lines: [{ sku: skuProd.sku, qty: orderQty }],
                source: 'auto_telemetry',
                originRef: ev.eventId,
                originDetail: `Auto-reorder from print job ${ev.eventId} (${skuProd.sku} dropped to ${fc.est_rolls_on_hand.toFixed(1)} ≤ ${fc.auto_rfq_threshold} rolls)`,
                note: `Auto-generated from print telemetry (${ev.eventId}: ${fc.est_rolls_on_hand.toFixed(1)} rolls est. left ≤ ${fc.auto_rfq_threshold})`,
                ts: ev.createdAt,
              });
              sqlite
                .prepare('UPDATE customer_stock_forecasts SET last_auto_order_id = ? WHERE customer_id = ? AND sku = ?')
                .run(ord.id, ev.customerId, skuProd.sku);
              autoCreatedOrders.push(ord.id);
              logAuto('autoTelemetryForecast', ord.id, 'executed', `Forecast ${ev.customerId} ${skuProd.sku} at ${fc.est_rolls_on_hand.toFixed(1)} rolls (${ev.eventId}) — auto-created ${ord.id} (${orderQty} ${skuProd.unit})`, ev.createdAt);
            }
          }
        }
      }
    });

    if (triggerAuto && autoCreatedOrders.length > 0 && cfg.mode !== 'manual' && cfg.rules.autoQuote) {
      for (const id of autoCreatedOrders) {
        orchestrateOrder(id);
      }
    }

    return { ok: true, accepted, duplicates, rejected, acceptedIds, autoCreatedOrders, pmTickets };
  }

  /* ---------------- 2. COMMERCIAL MULTI-LINE ORDERS ---------------- */
  function createSalesOrderInternal({ customerId, customerName, lines, source = 'manual', originRef = '', originDetail = '', requiresManualQuote = false, note = '', ts = nowSec() }) {
    const cust = ensureCustomer(customerId, customerName);
    const id = nextDocNo('RFQ', ts);
    const finalOriginRef = String(originRef || (source === 'studio_app' ? 'STUDIO-APP' : source === 'portal' ? 'PORTAL' : source === 'rma_replacement' ? 'RMA-REP' : 'MANUAL-SALES')).slice(0, 64);
    const finalOriginDetail = String(originDetail || note || (source === 'studio_app' ? 'Submitted from activeLABEL Studio' : 'Created via ERP order desk')).slice(0, 240);
    const cleanLines = (Array.isArray(lines) && lines.length ? lines : []).map((l, idx) => {
      const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(l.sku));
      const qty = Math.max(1, Math.round(Number(l.qty) || 1));
      if (!prod) {
        const fallbackPrice = r2(l.unitPrice || 165);
        return {
          lineNo: idx + 1,
          sku: String(l.sku || 'CUSTOM').slice(0, 40),
          itemName: String(l.itemName || l.sku || 'Custom Label').slice(0, 120),
          qty,
          unit: String(l.unit || 'rolls').slice(0, 16),
          listPrice: fallbackPrice,
          unitPrice: fallbackPrice,
          discountPct: 0,
          lineTotal: r2(fallbackPrice * qty),
          costUnit: r2(fallbackPrice * 0.72),
        };
      }
      const priced = calcTieredUnitPrice(prod, qty, cust.tier);
      const unitPrice = l.unitPrice != null ? r2(l.unitPrice) : priced.unitPrice;
      const discountPct = priced.listPrice > 0 ? Math.max(0, r2(((priced.listPrice - unitPrice) / priced.listPrice) * 100)) : 0;
      return {
        lineNo: idx + 1,
        sku: prod.sku,
        itemName: prod.name,
        qty,
        unit: prod.unit,
        listPrice: priced.listPrice,
        unitPrice,
        discountPct,
        lineTotal: r2(unitPrice * qty),
        costUnit: r2(prod.avg_cost || prod.std_cost),
      };
    });

    if (cleanLines.length === 0) throw new Error('Order requires at least one line item');

    const subtotal = r2(cleanLines.reduce((s, l) => s + l.lineTotal, 0));
    const listSum = r2(cleanLines.reduce((s, l) => s + l.listPrice * l.qty, 0));
    const discountTotal = r2(Math.max(0, listSum - subtotal));

    sqlite
      .prepare(
        `INSERT INTO sales_orders
         (id, customer_id, customer_name, status, source, origin_ref, origin_detail, requires_manual_quote, payment_terms, subtotal, discount_total, vat_amount, grand_total, note, created_at, updated_at)
         VALUES (?, ?, ?, 'rfq_requested', ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
      )
      .run(id, cust.id, cust.name, source, finalOriginRef, finalOriginDetail, requiresManualQuote ? 1 : 0, `Net ${cust.terms_days}`, subtotal, discountTotal, String(note || '').slice(0, 240), ts, ts);

    const insLine = sqlite.prepare(
      `INSERT INTO sales_order_lines
       (order_id, line_no, sku, item_name, qty, reserved_qty, shipped_qty, unit, list_price, unit_price, discount_pct, line_total, cost_unit)
       VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)`,
    );
    for (const l of cleanLines) {
      insLine.run(id, l.lineNo, l.sku, l.itemName, l.qty, l.unit, l.listPrice, l.unitPrice, l.discountPct, l.lineTotal, l.costUnit);
    }

    logAudit(id, id, 'rfq_requested', source === 'auto_telemetry' ? 'auto-pilot' : 'customer', `RFQ created (${cleanLines.length} line(s), est. ฿${subtotal.toLocaleString()})`, ts);
    return getOrderFull(id);
  }

  function createSalesOrder(payload) {
    const order = tx(() => createSalesOrderInternal(payload));
    if (payload.autoAdvance) {
      orchestrateOrder(order.id);
      return getOrderFull(order.id);
    }
    return order;
  }

  function issueQuotation(orderId, { unitPrice = null, validDays = 14, actor = 'system', ts = nowSec() } = {}) {
    return tx(() => {
      const order = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      if (!order) throw new Error('Order not found');
      const cust = ensureCustomer(order.customer_id, order.customer_name);
      const lines = plainAll(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ? ORDER BY line_no').all(orderId));

      let subtotal = 0;
      let listSum = 0;
      for (const l of lines) {
        const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(l.sku));
        let uPrice = l.unit_price;
        let lPrice = l.list_price || uPrice;
        let discPct = l.discount_pct || 0;
        if (unitPrice != null && lines.length === 1) {
          uPrice = r2(unitPrice);
          discPct = lPrice > 0 ? Math.max(0, r2(((lPrice - uPrice) / lPrice) * 100)) : 0;
        } else if (prod) {
          const p = calcTieredUnitPrice(prod, l.qty, cust.tier);
          lPrice = p.listPrice;
          uPrice = p.unitPrice;
          discPct = p.discountPct;
        }
        const lt = r2(uPrice * l.qty);
        subtotal += lt;
        listSum += lPrice * l.qty;
        sqlite
          .prepare('UPDATE sales_order_lines SET list_price = ?, unit_price = ?, discount_pct = ?, line_total = ? WHERE id = ?')
          .run(lPrice, uPrice, discPct, lt, l.id);
      }

      subtotal = r2(subtotal);
      const discountTotal = r2(Math.max(0, listSum - subtotal));
      const vatAmount = r2(subtotal * 0.07);
      const grandTotal = r2(subtotal + vatAmount);
      const qtNo = order.qt_no || nextDocNo('QT', ts);

      sqlite
        .prepare(
          `UPDATE sales_orders
           SET qt_no = ?, status = 'quoted', qt_valid_until = ?, subtotal = ?, discount_total = ?, vat_amount = ?, grand_total = ?, hold_reason = '', quoted_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(qtNo, ts + validDays * 86400, subtotal, discountTotal, vatAmount, grandTotal, ts, ts, orderId);

      logAudit(orderId, qtNo, 'quoted', actor, `Issued Quotation ${qtNo} · Subtotal ฿${subtotal.toLocaleString()} + VAT 7% = ฿${grandTotal.toLocaleString()}${discountTotal > 0 ? ` (disc ฿${discountTotal.toLocaleString()})` : ''}`, ts);
      return getOrderFull(orderId);
    });
  }

  function allocateStockForOrder(orderId, ts = nowSec()) {
    const lines = plainAll(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?').all(orderId));
    const shortfalls = [];
    for (const l of lines) {
      const need = Math.max(0, l.qty - l.reserved_qty - l.shipped_qty);
      if (need <= 0) continue;
      const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(l.sku));
      if (!prod) continue;
      const avail = Math.max(0, prod.on_hand - prod.reserved);
      const take = Math.min(avail, need);
      if (take > 0) {
        sqlite.prepare('UPDATE products SET reserved = reserved + ? WHERE sku = ?').run(take, prod.sku);
        sqlite.prepare('UPDATE sales_order_lines SET reserved_qty = reserved_qty + ? WHERE id = ?').run(take, l.id);
        addMovement({ sku: prod.sku, movementType: 'RESERVE', bucket: 'RESERVED', qtyDelta: take, unitCost: prod.avg_cost, refNo: orderId, note: `Reserved for ${orderId}`, ts });
      }
      if (need - take > 0) {
        shortfalls.push({ sku: prod.sku, itemName: prod.name, shortQty: need - take, unit: prod.unit, supplierId: prod.supplier_id, costUnit: r2(prod.avg_cost || prod.std_cost) });
      }
    }
    return shortfalls;
  }

  function createPurchaseOrderInternal({ kind = 'back_to_back', linkedOrderId = null, prNo = '', triggerSource = '', triggerDetail = '', supplierId, lines, etaDays = null, note = '', ts = nowSec() }) {
    const sup = plain(sqlite.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId))
      || plain(sqlite.prepare('SELECT * FROM suppliers LIMIT 1').get());
    if (!sup) throw new Error('No supplier configured');

    const prefix = kind === 'replenish' ? 'RPO' : 'SPO';
    const poNo = nextDocNo(prefix, ts);
    const finalPrNo = prNo || nextDocNo('PR', ts);
    const finalTriggerSource = triggerSource || (kind === 'back_to_back' ? 'SALES_SHORTFALL' : 'MANUAL_PR');
    const finalTriggerDetail = String(triggerDetail || note || (linkedOrderId ? `Back-to-back shortfall for ${linkedOrderId}` : 'Manual buyer requisition')).slice(0, 260);
    const cleanLines = lines.map((l) => {
      const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(l.sku));
      const qty = Math.max(1, Math.round(Number(l.qty || l.orderedQty) || 1));
      const unitCost = r2(l.unitCost ?? prod?.std_cost ?? 100);
      return {
        sku: prod?.sku || l.sku,
        itemName: prod?.name || l.itemName || l.sku,
        orderedQty: qty,
        unit: prod?.unit || l.unit || 'rolls',
        unitCost,
        lineTotal: r2(qty * unitCost),
      };
    });

    const subtotal = r2(cleanLines.reduce((s, l) => s + l.lineTotal, 0));
    const vatAmount = r2(subtotal * 0.07);
    const grandTotal = r2(subtotal + vatAmount);
    const etaDate = new Date((ts + (etaDays ?? sup.lead_time_days ?? 3) * 86400) * 1000).toISOString().slice(0, 10);

    sqlite
      .prepare(
        `INSERT INTO purchase_orders
         (po_no, pr_no, kind, linked_order_id, trigger_source, trigger_detail, supplier_id, supplier_name, status, eta_date, match_status, subtotal, vat_amount, grand_total, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'po_issued', ?, 'pending', ?, ?, ?, ?, ?)`,
      )
      .run(poNo, finalPrNo, kind, linkedOrderId, finalTriggerSource, finalTriggerDetail, sup.id, sup.name, etaDate, subtotal, vatAmount, grandTotal, ts, ts);

    const insLine = sqlite.prepare(
      'INSERT INTO purchase_order_lines (po_no, sku, item_name, ordered_qty, received_pass_qty, received_fail_qty, unit, unit_cost, line_total) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)',
    );
    for (const l of cleanLines) {
      insLine.run(poNo, l.sku, l.itemName, l.orderedQty, l.unit, l.unitCost, l.lineTotal);
    }

    sqlite.prepare('UPDATE suppliers SET total_po_count = total_po_count + 1 WHERE id = ?').run(sup.id);
    if (linkedOrderId) {
      logAudit(linkedOrderId, poNo, 'supplier_po', 'procurement', `Issued ${finalPrNo} → ${poNo} to ${sup.name} (${finalTriggerDetail}, Cost ฿${subtotal.toLocaleString()})`, ts);
    }
    return plain(sqlite.prepare('SELECT * FROM purchase_orders WHERE po_no = ?').get(poNo));
  }

  function confirmCustomerPo(orderId, { poNo = '', bypassCredit = false, actor = 'customer', ts = nowSec(), autoChain = true } = {}) {
    const res = tx(() => {
      const order = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      if (!order) throw new Error('Order not found');
      if (order.status === 'cancelled') throw new Error('Cannot confirm a cancelled order');
      if (order.status === 'rfq_requested') {
        issueQuotation(orderId, { actor, ts });
      }
      const fresh = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      const credit = getCustomerCreditSummary(fresh.customer_id);
      const cfg = getAutomationConfig();

      if (!bypassCredit && cfg.rules.autoCreditCheck) {
        if (credit.creditHold || credit.overdue90 || credit.availableCredit < fresh.grand_total) {
          const reason = credit.creditHold
            ? `${fresh.customer_name} is on CREDIT HOLD`
            : credit.overdue90
              ? `${fresh.customer_name} has 90+d overdue AR`
              : `Insufficient credit (need ฿${fresh.grand_total.toLocaleString()}, avail ฿${credit.availableCredit.toLocaleString()})`;
          sqlite.prepare("UPDATE sales_orders SET hold_reason = ?, updated_at = ? WHERE id = ?").run(reason, ts, orderId);
          raiseException({
            category: 'CREDIT_HOLD',
            severity: 'high',
            refNo: orderId,
            entityId: fresh.customer_id,
            partyName: fresh.customer_name,
            title: `Credit Hold: ${orderId}`,
            reason,
            suggestedAction: 'APPROVE_CREDIT_OVERRIDE',
            payload: { orderId, grandTotal: fresh.grand_total, availableCredit: credit.availableCredit },
            ts,
          });
          logAudit(orderId, orderId, 'credit_hold', 'credit-gate', reason, ts);
          return { ok: true, held: true, reason, order: getOrderFull(orderId) };
        }
      }

      resolveExceptionsByRef('CREDIT_HOLD', orderId, ts);
      const finalPoNo = fresh.po_no || (poNo && poNo.trim() ? poNo.trim().slice(0, 40) : nextDocNo('PO', ts));
      sqlite
        .prepare("UPDATE sales_orders SET po_no = ?, status = 'ordered', hold_reason = '', payment_terms = ?, ordered_at = ?, updated_at = ? WHERE id = ?")
        .run(finalPoNo, `Net ${credit.termsDays}`, ts, ts, orderId);
      logAudit(orderId, finalPoNo, 'ordered', actor, `Confirmed Customer PO ${finalPoNo}${bypassCredit ? ' (Credit Override Approved)' : ''}`, ts);

      // Reserve available hub stock immediately
      const shortfalls = allocateStockForOrder(orderId, ts);

      // Auto Back-to-Back SPO per supplier when stock is short
      const createdSpos = [];
      if (shortfalls.length > 0 && cfg.rules.autoStockReserveAndSpo) {
        const hasOpenSpo = sqlite
          .prepare("SELECT po_no FROM purchase_orders WHERE linked_order_id = ? AND status NOT IN ('received','qc_rejected')")
          .get(orderId);
        if (!hasOpenSpo) {
          const bySup = new Map();
          for (const sf of shortfalls) {
            const sid = sf.supplierId || 'sup-siam-factory';
            const arr = bySup.get(sid) || [];
            arr.push({ sku: sf.sku, qty: sf.shortQty, unitCost: sf.costUnit, itemName: sf.itemName, unit: sf.unit });
            bySup.set(sid, arr);
          }
          for (const [sid, slines] of bySup.entries()) {
            const detail = `Shortfall ${slines.map((x) => `${x.sku}×${x.qty}`).join(', ')} for ${orderId} (${finalPoNo})`;
            const spo = createPurchaseOrderInternal({ kind: 'back_to_back', linkedOrderId: orderId, triggerSource: 'SALES_SHORTFALL', triggerDetail: detail, supplierId: sid, lines: slines, ts });
            createdSpos.push(spo.po_no);
          }
        }
      }

      return { ok: true, held: false, shortfalls, createdSpos, order: getOrderFull(orderId) };
    });

    if (autoChain && !res.held && getAutomationConfig().mode !== 'manual') {
      orchestrateOrder(orderId);
      res.order = getOrderFull(orderId);
    }
    return res;
  }

  function cancelSalesOrder(orderId, { reason = 'Cancelled by operator', actor = 'operator', ts = nowSec() } = {}) {
    return tx(() => {
      const order = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      if (!order) throw new Error('Order not found');
      if (order.status === 'cancelled') return getOrderFull(orderId);
      if (order.inv_no) throw new Error('Order already invoiced — issue a Credit Note (CN) instead of cancelling');

      const lines = plainAll(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?').all(orderId));
      for (const l of lines) {
        if (l.reserved_qty > 0) {
          const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(l.sku));
          if (prod) {
            sqlite.prepare('UPDATE products SET reserved = MAX(0, reserved - ?) WHERE sku = ?').run(l.reserved_qty, prod.sku);
            addMovement({ sku: prod.sku, movementType: 'UNRESERVE', bucket: 'RESERVED', qtyDelta: -l.reserved_qty, unitCost: prod.avg_cost, refNo: orderId, note: `Released reservation on cancel: ${reason}`, ts });
          }
          sqlite.prepare('UPDATE sales_order_lines SET reserved_qty = 0 WHERE id = ?').run(l.id);
        }
      }

      resolveExceptionsByRef('CREDIT_HOLD', orderId, ts);
      sqlite
        .prepare("UPDATE sales_orders SET status = 'cancelled', hold_reason = '', note = ?, updated_at = ? WHERE id = ?")
        .run(String(reason || 'Cancelled').slice(0, 240), ts, orderId);
      logAudit(orderId, orderId, 'cancelled', actor, `Cancelled order & released reserved stock — ${reason}`, ts);
      return getOrderFull(orderId);
    });
  }

  /* ---------------- 3. PROCUREMENT, QC & 3-WAY MATCH ---------------- */
  function runAutoReplenishment(ts = nowSec()) {
    return tx(() => {
      const products = plainAll(sqlite.prepare("SELECT * FROM products WHERE category != 'PRINTHEAD'").all());
      const bySup = new Map();
      for (const p of products) {
        const avail = Math.max(0, p.on_hand - p.reserved);
        if (avail > p.reorder_point) continue;
        const openLine = sqlite
          .prepare(
            `SELECT po.po_no FROM purchase_orders po
             JOIN purchase_order_lines pol ON pol.po_no = po.po_no
             WHERE pol.sku = ? AND po.status IN ('po_issued','supplier_shipped','partial_received')
             LIMIT 1`,
          )
          .get(p.sku);
        if (openLine) continue;
        const sid = p.supplier_id || 'sup-siam-factory';
        const list = bySup.get(sid) || [];
        list.push({ sku: p.sku, qty: Math.max(p.reorder_qty || 40, p.reorder_point * 2 - avail), unitCost: p.std_cost, avail, rop: p.reorder_point });
        bySup.set(sid, list);
      }

      const created = [];
      for (const [sid, lines] of bySup.entries()) {
        const triggerDetail = `Low stock auto-ROP (${lines.map((l) => `${l.sku} avail ${l.avail} ≤ ROP ${l.rop}`).join(', ')})`;
        const rpo = createPurchaseOrderInternal({ kind: 'replenish', triggerSource: 'AUTO_ROP', triggerDetail, supplierId: sid, lines, ts });
        created.push(rpo);
        logAuto('autoReplenish', rpo.po_no, 'executed', `Issued ${rpo.pr_no} → ${rpo.po_no} to ${rpo.supplier_name} (${triggerDetail})`, ts);
      }
      return { ok: true, createdCount: created.length, created };
    });
  }

  function shipPurchaseOrder(poNo, { trackingNo = '', ts = nowSec() } = {}) {
    return tx(() => {
      const po = plain(sqlite.prepare('SELECT * FROM purchase_orders WHERE po_no = ?').get(poNo));
      if (!po) throw new Error('Purchase Order not found');
      const trk = trackingNo && trackingNo.trim() ? trackingNo.trim() : `VTRK-${po.po_no.slice(-4)}`;
      sqlite
        .prepare("UPDATE purchase_orders SET status = 'supplier_shipped', tracking_no = ?, shipped_at = ?, updated_at = ? WHERE po_no = ?")
        .run(trk, ts, ts, poNo);
      if (po.linked_order_id) {
        logAudit(po.linked_order_id, poNo, 'supplier_shipped', 'vendor-edi', `Supplier shipped ${poNo} (${trk})`, ts);
      }
      return getPurchaseOrderFull(poNo);
    });
  }

  function receivePurchaseOrderQc(poNo, { passQtyBySku = null, failQtyBySku = null, defaultQc = 'pass', note = '', ts = nowSec(), fromOrchestrator = false } = {}) {
    const res = tx(() => {
      const po = plain(sqlite.prepare('SELECT * FROM purchase_orders WHERE po_no = ?').get(poNo));
      if (!po) throw new Error('Purchase Order not found');
      const lines = plainAll(sqlite.prepare('SELECT * FROM purchase_order_lines WHERE po_no = ?').all(poNo));
      const hgrnNo = po.hgrn_no || nextDocNo('HGRN', ts);
      let anyPass = 0;
      let anyFail = 0;
      let totalPassVal = 0;
      let totalFailVal = 0;
      let allDone = true;

      for (const l of lines) {
        const rem = Math.max(0, l.ordered_qty - l.received_pass_qty - l.received_fail_qty);
        if (rem <= 0) continue;
        const passQty = passQtyBySku && Object.hasOwn(passQtyBySku, l.sku)
          ? Math.min(rem, Math.max(0, Math.round(Number(passQtyBySku[l.sku]))))
          : (defaultQc === 'fail' ? 0 : rem);
        const failQty = failQtyBySku && Object.hasOwn(failQtyBySku, l.sku)
          ? Math.min(rem - passQty, Math.max(0, Math.round(Number(failQtyBySku[l.sku]))))
          : (defaultQc === 'fail' ? rem : 0);

        if (passQty > 0) {
          const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(l.sku));
          const inVal = r2(passQty * l.unit_cost);
          totalPassVal = r2(totalPassVal + inVal);
          if (prod) {
            const oldVal = r2(prod.on_hand * prod.avg_cost);
            const nextOnHand = prod.on_hand + passQty;
            // Preserve exact weighted-average value conservation (no premature rounding)
            const nextAvg = nextOnHand > 0 ? (oldVal + inVal) / nextOnHand : l.unit_cost;
            sqlite.prepare('UPDATE products SET on_hand = ?, avg_cost = ? WHERE sku = ?').run(nextOnHand, nextAvg, prod.sku);
          }
          addMovement({ sku: l.sku, movementType: 'IN_HGRN', bucket: 'ON_HAND', qtyDelta: passQty, unitCost: l.unit_cost, refNo: hgrnNo, note: `QC PASS from ${po.supplier_name} (${po.po_no})`, ts });
          anyPass += passQty;
        }

        if (failQty > 0) {
          const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(l.sku));
          const failVal = r2(failQty * (prod?.avg_cost || l.unit_cost));
          totalFailVal = r2(totalFailVal + failVal);
          if (prod) {
            const oldQVal = r2(prod.quarantine * (prod.avg_cost || l.unit_cost));
            const nextQ = prod.quarantine + failQty;
            sqlite.prepare('UPDATE products SET quarantine = ? WHERE sku = ?').run(nextQ, l.sku);
            // Keep quarantine sub-ledger aligned with GL 1145 using current avg_cost
            if (prod.on_hand === 0 && nextQ > 0) {
              sqlite.prepare('UPDATE products SET avg_cost = ? WHERE sku = ?').run((oldQVal + failVal) / nextQ, l.sku);
            }
          }
          addMovement({ sku: l.sku, movementType: 'IN_QUARANTINE', bucket: 'QUARANTINE', qtyDelta: failQty, unitCost: prod?.avg_cost || l.unit_cost, refNo: hgrnNo, note: `QC FAIL defect from ${po.supplier_name}: ${note || 'print/adhesive defect'}`, ts });
          createServiceTicketInternal({
            customerId: po.supplier_id,
            customerName: po.supplier_name,
            refDocNo: hgrnNo,
            orderId: po.linked_order_id || po.po_no,
            sku: l.sku,
            qty: failQty,
            type: 'QC_VENDOR_CLAIM',
            priority: 'high',
            summary: `QC rejected ${failQty} ${l.unit} of ${l.sku} on ${po.po_no} — ${note || 'defect quarantine'}. Vendor replacement/CN required.`,
            autoCreated: true,
            ts,
          });
          anyFail += failQty;
        }

        const newPass = l.received_pass_qty + passQty;
        const newFail = l.received_fail_qty + failQty;
        sqlite.prepare('UPDATE purchase_order_lines SET received_pass_qty = ?, received_fail_qty = ? WHERE id = ?').run(newPass, newFail, l.id);
        sqlite.prepare('UPDATE suppliers SET qc_pass_qty = qc_pass_qty + ?, qc_total_qty = qc_total_qty + ? WHERE id = ?').run(passQty, passQty + failQty, po.supplier_id);
        if (newPass + newFail < l.ordered_qty) allDone = false;
      }

      // Accrue received inventory immediately into GL against 2112 GRNI so Sub-Ledger === GL 100%
      const totalAccrual = r2(totalPassVal + totalFailVal);
      if (totalAccrual > 0) {
        const jLines = [];
        if (totalPassVal > 0) jLines.push({ accountCode: '1140', dr: totalPassVal, cr: 0 });
        if (totalFailVal > 0) jLines.push({ accountCode: '1145', dr: totalFailVal, cr: 0 });
        jLines.push({ accountCode: '2112', dr: 0, cr: totalAccrual });
        postJournal({
          refNo: hgrnNo,
          sourceModule: 'HGRN_ACCRUAL',
          memo: `Hub GRN ${hgrnNo} (${po.po_no}) — ${anyPass} pass / ${anyFail} quarantine (GRNI accrual)`,
          lines: jLines,
          ts,
        });
      }

      const nextStatus = anyFail > 0 && anyPass === 0 ? 'qc_rejected' : (allDone ? 'received' : 'partial_received');
      sqlite
        .prepare('UPDATE purchase_orders SET hgrn_no = ?, status = ?, received_at = ?, updated_at = ? WHERE po_no = ?')
        .run(hgrnNo, nextStatus, ts, ts, poNo);

      // Mark on-time receipt on supplier scorecard
      if (nextStatus === 'received' && po.eta_date) {
        const receivedDate = new Date(ts * 1000).toISOString().slice(0, 10);
        if (receivedDate <= po.eta_date) {
          sqlite.prepare('UPDATE suppliers SET on_time_count = on_time_count + 1 WHERE id = ?').run(po.supplier_id);
        }
      }

      // Immediately allocate newly arrived passed stock to waiting linked customer order!
      if (po.linked_order_id && anyPass > 0) {
        allocateStockForOrder(po.linked_order_id, ts);
        logAudit(po.linked_order_id, hgrnNo, 'hub_received', 'warehouse-qc', `Received ${hgrnNo} (${anyPass} pass, ${anyFail} quarantine) & allocated stock`, ts);
      }

      return { ok: true, hgrnNo, anyPass, anyFail, linkedOrderId: po.linked_order_id, po: getPurchaseOrderFull(poNo) };
    });

    if (!fromOrchestrator && res.linkedOrderId && res.anyPass > 0 && getAutomationConfig().mode !== 'manual') {
      orchestrateOrder(res.linkedOrderId);
    }
    return { ok: res.ok, hgrnNo: res.hgrnNo, anyPass: res.anyPass, anyFail: res.anyFail, po: res.po };
  }

  function matchVendorInvoice3Way(poNo, { vendorInvNo = '', vendorSubtotal = null, approveVariance = false, ts = nowSec() } = {}) {
    return tx(() => {
      const po = plain(sqlite.prepare('SELECT * FROM purchase_orders WHERE po_no = ?').get(poNo));
      if (!po) throw new Error('Purchase Order not found');
      if (!po.hgrn_no) throw new Error('Receive Hub GRN before 3-Way Match');

      const lines = plainAll(sqlite.prepare('SELECT * FROM purchase_order_lines WHERE po_no = ?').all(poNo));
      const totalPassSubtotal = r2(lines.reduce((s, l) => s + Number(l.received_pass_qty) * Number(l.unit_cost), 0));
      const unbilledPassSubtotal = r2(Math.max(0, totalPassSubtotal - Number(po.matched_grn_subtotal || 0)));
      if (unbilledPassSubtotal <= 0.01) {
        const existingAp = plain(sqlite.prepare('SELECT * FROM ap_bills WHERE po_no = ? ORDER BY issue_date DESC LIMIT 1').get(poNo));
        return { ok: true, alreadyMatched: true, ap: existingAp, po: getPurchaseOrderFull(poNo) };
      }

      const billedSubtotal = vendorSubtotal != null ? r2(vendorSubtotal) : unbilledPassSubtotal;
      const vInv = vendorInvNo && vendorInvNo.trim() ? vendorInvNo.trim() : `VINV-${po.po_no.slice(-4)}-${Math.floor(Math.random() * 90 + 10)}`;
      const diff = r2(billedSubtotal - unbilledPassSubtotal);
      const pctDiff = unbilledPassSubtotal > 0 ? Math.abs(diff) / unbilledPassSubtotal : 0;

      if (pctDiff > 0.005 && !approveVariance) {
        const reason = `Vendor bill ฿${billedSubtotal.toLocaleString()} vs HGRN ฿${unbilledPassSubtotal.toLocaleString()} (variance ${diff >= 0 ? '+' : ''}฿${diff.toLocaleString()}, ${(pctDiff * 100).toFixed(1)}%)`;
        sqlite
          .prepare("UPDATE purchase_orders SET vendor_inv_no = ?, vendor_inv_subtotal = ?, match_status = 'variance_hold', match_note = ?, updated_at = ? WHERE po_no = ?")
          .run(vInv, billedSubtotal, reason, ts, poNo);
        raiseException({
          category: '3WAY_VARIANCE',
          severity: 'high',
          refNo: poNo,
          entityId: po.supplier_id,
          partyName: po.supplier_name,
          title: `3-Way Match Variance: ${poNo}`,
          reason,
          suggestedAction: 'APPROVE_3WAY_VARIANCE',
          payload: { poNo, vendorInvNo: vInv, vendorSubtotal: billedSubtotal, grnSubtotal: unbilledPassSubtotal },
          ts,
        });
        return { ok: true, varianceHold: true, diff, reason, po: getPurchaseOrderFull(poNo) };
      }

      resolveExceptionsByRef('3WAY_VARIANCE', poNo, ts);
      const sup = plain(sqlite.prepare('SELECT * FROM suppliers WHERE id = ?').get(po.supplier_id));
      const vatAmount = r2(billedSubtotal * 0.07);
      const grandTotal = r2(billedSubtotal + vatAmount);
      const apNo = nextDocNo('AP', ts);

      sqlite
        .prepare(
          `INSERT INTO ap_bills (ap_no, po_no, hgrn_no, vendor_inv_no, supplier_id, supplier_name, issue_date, due_date, subtotal, vat_amount, grand_total, paid_amount, balance_due, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'open')`,
        )
        .run(apNo, po.po_no, po.hgrn_no, vInv, po.supplier_id, po.supplier_name, ts, ts + (sup?.terms_days || 30) * 86400, billedSubtotal, vatAmount, grandTotal, grandTotal);

      const nextMatched = r2(Number(po.matched_grn_subtotal || 0) + unbilledPassSubtotal);
      sqlite
        .prepare("UPDATE purchase_orders SET vendor_inv_no = ?, vendor_inv_subtotal = ?, matched_grn_subtotal = ?, match_status = 'matched_ap', match_note = ?, updated_at = ? WHERE po_no = ?")
        .run(vInv, billedSubtotal, nextMatched, approveVariance ? `Variance approved (diff ฿${diff})` : 'Exact 3-Way Match OK', ts, poNo);

      // Clear GRNI accrual (2112) into Accounts Payable (2110); any approved variance hits 5200
      const jLines = [
        { accountCode: '2112', dr: unbilledPassSubtotal, cr: 0 },
        { accountCode: '1150', dr: vatAmount, cr: 0 },
        { accountCode: '2110', dr: 0, cr: grandTotal },
      ];
      if (diff > 0.01) jLines.push({ accountCode: '5200', dr: diff, cr: 0 });
      else if (diff < -0.01) jLines.push({ accountCode: '5200', dr: 0, cr: Math.abs(diff) });

      postJournal({
        refNo: apNo,
        sourceModule: 'AP_3WAY',
        memo: `3-Way Matched AP ${apNo} (${po.po_no} / ${po.hgrn_no}) — ${po.supplier_name}`,
        lines: jLines,
        ts,
      });

      return { ok: true, varianceHold: false, apNo, po: getPurchaseOrderFull(poNo) };
    });
  }

  function getPurchaseOrderFull(poNo) {
    const po = plain(sqlite.prepare('SELECT * FROM purchase_orders WHERE po_no = ?').get(poNo));
    if (!po) return null;
    const lines = plainAll(sqlite.prepare('SELECT * FROM purchase_order_lines WHERE po_no = ?').all(poNo));
    return { ...po, lines };
  }

  /* ---------------- 4. INVOICING, BILLING, DELIVERY & POD->GRN ---------------- */
  function issueTaxInvoice(orderId, { paymentTerms = '', actor = 'system', ts = nowSec() } = {}) {
    return tx(() => {
      const order = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      if (!order) throw new Error('Order not found');
      if (order.inv_no) return getOrderFull(orderId);
      const cust = ensureCustomer(order.customer_id, order.customer_name);
      const invNo = nextDocNo('INV', ts);
      const terms = paymentTerms || order.payment_terms || `Net ${cust.terms_days}`;
      const termsDays = terms.toLowerCase().includes('cod') ? 0 : (parseInt(terms.replace(/\D/g, ''), 10) || cust.terms_days || 30);
      const dueDate = ts + termsDays * 86400;
      const subtotal = r2(order.subtotal);
      const vatAmount = r2(order.vat_amount || subtotal * 0.07);
      const grandTotal = r2(order.grand_total || subtotal + vatAmount);

      sqlite
        .prepare("UPDATE sales_orders SET inv_no = ?, status = 'invoiced', payment_terms = ?, due_date = ?, vat_amount = ?, grand_total = ?, invoiced_at = ?, updated_at = ? WHERE id = ?")
        .run(invNo, terms, dueDate, vatAmount, grandTotal, ts, ts, orderId);

      sqlite
        .prepare(
          `INSERT INTO ar_invoices (inv_no, order_id, customer_id, customer_name, issue_date, due_date, payment_terms, subtotal, vat_amount, grand_total, cn_dn_adj, paid_amount, balance_due, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'unbilled')`,
        )
        .run(invNo, orderId, order.customer_id, order.customer_name, ts, dueDate, terms, subtotal, vatAmount, grandTotal, grandTotal);

      postJournal({
        refNo: invNo,
        sourceModule: 'SALES_INV',
        memo: `Sales Tax Invoice ${invNo} — ${order.customer_name}`,
        lines: [
          { accountCode: '1120', dr: grandTotal, cr: 0 },
          { accountCode: '4100', dr: 0, cr: subtotal },
          { accountCode: '2130', dr: 0, cr: vatAmount },
        ],
        ts,
      });

      logAudit(orderId, invNo, 'invoiced', actor, `Issued Tax Invoice ${invNo} (${terms}) · Total ฿${grandTotal.toLocaleString()} (posted AR/GL)`, ts);
      return getOrderFull(orderId);
    });
  }

  function createBillingNote(customerId, invNos, ts = nowSec()) {
    return tx(() => {
      const ids = Array.isArray(invNos) ? invNos.filter(Boolean) : [];
      if (!ids.length) throw new Error('Select at least one invoice');
      const placeholders = ids.map(() => '?').join(',');
      const rows = plainAll(
        sqlite
          .prepare(`SELECT * FROM ar_invoices WHERE inv_no IN (${placeholders}) AND balance_due > 0.01`)
          .all(...ids),
      ).filter((r) => !customerId || r.customer_id === customerId);

      if (!rows.length) throw new Error('No open invoices eligible for Billing Note');
      const bnNo = nextDocNo('BN', ts);
      const totalAmount = r2(rows.reduce((s, r) => s + Number(r.balance_due), 0));
      const dueDate = Math.max(...rows.map((r) => r.due_date));

      sqlite
        .prepare('INSERT INTO billing_notes (bn_no, customer_id, customer_name, inv_nos_json, total_amount, issue_date, due_date, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(bnNo, rows[0].customer_id, rows[0].customer_name, JSON.stringify(rows.map((r) => r.inv_no)), totalAmount, ts, dueDate, 'billed');

      for (const r of rows) {
        sqlite
          .prepare("UPDATE ar_invoices SET bn_no = ?, status = CASE WHEN status = 'unbilled' THEN 'billed' ELSE status END WHERE inv_no = ?")
          .run(bnNo, r.inv_no);
        sqlite.prepare('UPDATE sales_orders SET bn_no = ?, updated_at = ? WHERE id = ?').run(bnNo, ts, r.order_id);
      }

      const bn = plain(sqlite.prepare('SELECT * FROM billing_notes WHERE bn_no = ?').get(bnNo));
      return { ...bn, invNos: JSON.parse(bn.inv_nos_json || '[]') };
    });
  }

  function collectBillingNotePayment({ bnNo, method = 'Bank Transfer', whtRate = 3, bankName = 'KBANK', refCode = '', chequeNo = '', chequeDate = '', note = '', ts = nowSec() }) {
    return tx(() => {
      const bn = plain(sqlite.prepare('SELECT * FROM billing_notes WHERE bn_no = ?').get(bnNo));
      if (!bn) throw new Error('Billing Note not found');
      const invNos = JSON.parse(bn.inv_nos_json || '[]');
      const receipts = [];
      for (const invNo of invNos) {
        const ar = plain(sqlite.prepare('SELECT * FROM ar_invoices WHERE inv_no = ?').get(invNo));
        if (!ar || ar.balance_due <= 0.01) continue;
        const r = recordCustomerReceipt({
          invNo: ar.inv_no,
          amount: ar.balance_due,
          method,
          whtRate,
          bankName,
          refCode: refCode || `BN-${bnNo.slice(-4)}`,
          chequeNo,
          chequeDate,
          note: note || `Settled via Billing Note ${bnNo}`,
          ts,
        });
        receipts.push(r.receipt);
      }
      if (!receipts.length) throw new Error(`Billing Note ${bnNo} has no open invoices left to pay`);
      sqlite.prepare("UPDATE billing_notes SET status = 'paid' WHERE bn_no = ?").run(bnNo);
      const updated = plain(sqlite.prepare('SELECT * FROM billing_notes WHERE bn_no = ?').get(bnNo));
      return { ok: true, billingNote: { ...updated, invNos }, receipts };
    });
  }

  function assignOrderToZoneRoute(order, doNo, ts = nowSec()) {
    const cust = ensureCustomer(order.customer_id, order.customer_name);
    const driver = plain(sqlite.prepare('SELECT * FROM fleet_drivers WHERE zone = ? AND active = 1 LIMIT 1').get(cust.zone))
      || plain(sqlite.prepare('SELECT * FROM fleet_drivers WHERE active = 1 LIMIT 1').get());
    const planDate = new Date(ts * 1000).toISOString().slice(0, 10);

    let route = plain(
      sqlite.prepare("SELECT * FROM delivery_routes WHERE zone = ? AND plan_date = ? AND is_retry = 0 AND status = 'active' LIMIT 1").get(cust.zone, planDate),
    );
    if (!route) {
      const routeNo = nextDocNo('RT', ts);
      sqlite
        .prepare("INSERT INTO delivery_routes (route_no, zone, driver_id, driver_name, vehicle_plate, plan_date, is_retry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 'active', ?)")
        .run(routeNo, cust.zone, driver?.id || 'drv-1', driver?.driver_name || 'Somchai', driver?.vehicle_plate || 'กข-1010', planDate, ts);
      route = plain(sqlite.prepare('SELECT * FROM delivery_routes WHERE route_no = ?').get(routeNo));
    }

    const exists = sqlite.prepare('SELECT id FROM delivery_stops WHERE do_no = ?').get(doNo);
    if (exists) return route;

    const lines = plainAll(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?').all(order.id));
    const totalQty = lines.reduce((s, l) => s + Number(l.qty || 0), 0);
    const summary = lines.length > 1 ? `${lines[0].item_name} (+${lines.length - 1} items)` : (lines[0]?.item_name || order.id);
    const seqRow = sqlite.prepare('SELECT COUNT(*) AS cnt FROM delivery_stops WHERE route_no = ?').get(route.route_no);
    const stopId = `STP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

    sqlite
      .prepare(
        `INSERT INTO delivery_stops
         (id, route_no, seq_no, do_no, order_id, customer_id, customer_name, address, items_summary, total_qty, attempt, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'out_for_delivery', ?)`,
      )
      .run(stopId, route.route_no, (seqRow?.cnt || 0) + 1, doNo, order.id, cust.id, cust.name, cust.address || cust.zone, summary, totalQty, ts);

    return route;
  }

  function dispatchDeliveryOrder(orderId, { carrier = '', trackingNo = '', actor = 'warehouse', ts = nowSec() } = {}) {
    return tx(() => {
      const order = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      if (!order) throw new Error('Order not found');
      if (!order.inv_no) issueTaxInvoice(orderId, { actor, ts });
      if (order.do_no) return getOrderFull(orderId);

      const doNo = nextDocNo('DO', ts);
      const lines = plainAll(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?').all(orderId));
      let cogsTotal = 0;

      for (const l of lines) {
        const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(l.sku));
        const shipQty = Number(l.qty);
        let lineCogs = 0;
        let unitCost = Number(l.cost_unit || 0);
        if (prod) {
          const oldVal = r2(prod.on_hand * prod.avg_cost);
          const nextOnHand = Math.max(0, prod.on_hand - shipQty);
          lineCogs = nextOnHand === 0 ? oldVal : Math.min(oldVal, r2(shipQty * prod.avg_cost));
          unitCost = shipQty > 0 ? lineCogs / shipQty : prod.avg_cost;
          const nextAvg = nextOnHand > 0 ? (oldVal - lineCogs) / nextOnHand : prod.std_cost;
          const nextRes = Math.max(0, prod.reserved - Math.min(prod.reserved, l.reserved_qty || shipQty));
          sqlite.prepare('UPDATE products SET on_hand = ?, reserved = ?, avg_cost = ? WHERE sku = ?').run(nextOnHand, nextRes, nextAvg, prod.sku);
        } else {
          lineCogs = r2(shipQty * unitCost);
        }
        sqlite.prepare('UPDATE sales_order_lines SET shipped_qty = ?, cost_unit = ? WHERE id = ?').run(shipQty, r2(unitCost), l.id);
        addMovement({ sku: l.sku, movementType: 'OUT_DO', bucket: 'ON_HAND', qtyDelta: -shipQty, unitCost: r2(unitCost), refNo: doNo, note: `Dispatched to ${order.customer_name}`, ts });
        cogsTotal = r2(cogsTotal + lineCogs);
      }

      cogsTotal = r2(cogsTotal);
      const finalCarrier = carrier || 'Active 5 Fleet';
      const finalTrk = trackingNo || `TRK-${doNo.slice(-4)}`;
      sqlite
        .prepare("UPDATE sales_orders SET do_no = ?, status = 'shipped', carrier = ?, tracking_no = ?, cogs_total = ?, shipped_at = ?, updated_at = ? WHERE id = ?")
        .run(doNo, finalCarrier, finalTrk, cogsTotal, ts, ts, orderId);

      if (cogsTotal > 0) {
        postJournal({
          refNo: doNo,
          sourceModule: 'WMS_COGS',
          memo: `COGS Dispatch ${doNo} — ${order.customer_name}`,
          lines: [
            { accountCode: '5100', dr: cogsTotal, cr: 0 },
            { accountCode: '1140', dr: 0, cr: cogsTotal },
          ],
          ts,
        });
      }

      const route = assignOrderToZoneRoute(order, doNo, ts);
      logAudit(orderId, doNo, 'shipped', actor, `Issued DO ${doNo} · Assigned route ${route.route_no} (${finalTrk}) · COGS ฿${cogsTotal.toLocaleString()}`, ts);
      return getOrderFull(orderId);
    });
  }

  function recordDeliveryStopOutcome(stopIdOrDoNo, { status, failReason = '', podReceiver = '', podNote = '', ts = nowSec() } = {}) {
    return tx(() => {
      const stop = plain(
        sqlite.prepare('SELECT * FROM delivery_stops WHERE id = ? OR do_no = ? ORDER BY attempt DESC LIMIT 1').get(stopIdOrDoNo, stopIdOrDoNo),
      );
      if (!stop) throw new Error('Delivery stop not found');
      const srcRoute = plain(sqlite.prepare('SELECT * FROM delivery_routes WHERE route_no = ?').get(stop.route_no));

      if (status === 'delivered') {
        sqlite
          .prepare("UPDATE delivery_stops SET status = 'delivered', pod_receiver = ?, pod_note = ?, fail_reason = '', updated_at = ? WHERE id = ?")
          .run(podReceiver || 'Warehouse Receiver', podNote || 'Signed & verified POD', ts, stop.id);
        resolveExceptionsByRef('RETRY_DELIVERY', stop.do_no, ts);
        resolveExceptionsByRef('DELIVERY_ESCALATION', stop.do_no, ts);

        // Automatically sync Customer GRN on linked sales_order (closing the loop atomically!)
        const grnOrder = confirmCustomerGrn(stop.order_id, { actor: 'tms-pod', ts });
        return { ok: true, status: 'delivered', order: grnOrder, stop: plain(sqlite.prepare('SELECT * FROM delivery_stops WHERE id = ?').get(stop.id)) };
      }

      if (status === 'failed') {
        const reason = failReason || 'Customer closed / no receiver';
        const cfg = getAutomationConfig();

        if (stop.attempt < 3 && cfg.rules.autoDispatchAndRoute !== null) {
          const tomorrow = new Date((ts + 86400) * 1000).toISOString().slice(0, 10);
          let retryRoute = plain(
            sqlite.prepare('SELECT * FROM delivery_routes WHERE zone = ? AND plan_date = ? AND is_retry = 1 LIMIT 1').get(srcRoute.zone, tomorrow),
          );
          if (!retryRoute) {
            const rNo = nextDocNo('RT', ts + 86400);
            sqlite
              .prepare("INSERT INTO delivery_routes (route_no, zone, driver_id, driver_name, vehicle_plate, plan_date, is_retry, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 'planned', ?)")
              .run(rNo, srcRoute.zone, srcRoute.driver_id, srcRoute.driver_name, srcRoute.vehicle_plate, tomorrow, ts);
            retryRoute = plain(sqlite.prepare('SELECT * FROM delivery_routes WHERE route_no = ?').get(rNo));
          }

          sqlite
            .prepare("UPDATE delivery_stops SET status = 'rerouted', fail_reason = ?, updated_at = ? WHERE id = ?")
            .run(reason, ts, stop.id);
          const nextStopId = `STP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
          const nextAttempt = stop.attempt + 1;
          sqlite
            .prepare(
              `INSERT INTO delivery_stops
               (id, route_no, seq_no, do_no, order_id, customer_id, customer_name, address, items_summary, total_qty, attempt, status, fail_reason, pod_note, updated_at)
               VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 'out_for_delivery', ?, ?, ?)`,
            )
            .run(nextStopId, retryRoute.route_no, stop.do_no, stop.order_id, stop.customer_id, stop.customer_name, stop.address, stop.items_summary, stop.total_qty, nextAttempt, reason, `Re-routed from ${srcRoute.route_no}`, ts);

          raiseException({
            category: 'RETRY_DELIVERY',
            severity: 'high',
            refNo: stop.do_no,
            entityId: stop.order_id,
            partyName: stop.customer_name,
            title: `Retry Delivery #${nextAttempt}: ${stop.do_no}`,
            reason: `${reason} — re-routed to ${retryRoute.route_no} (${tomorrow})`,
            suggestedAction: 'CONFIRM_POD',
            payload: { stopId: nextStopId, doNo: stop.do_no, routeNo: retryRoute.route_no },
            ts,
          });
          logAudit(stop.order_id, stop.do_no, 'rerouted', 'tms', `Delivery attempt #${stop.attempt} failed (${reason}) → auto re-routed to ${retryRoute.route_no} (#${nextAttempt})`, ts);
          return { ok: true, status: 'rerouted', attempt: nextAttempt, retryRouteNo: retryRoute.route_no, stopId: nextStopId };
        }

        // Max 3 attempts reached → escalate high-priority exception + SRV ticket
        sqlite
          .prepare("UPDATE delivery_stops SET status = 'failed', fail_reason = ?, updated_at = ? WHERE id = ?")
          .run(reason, ts, stop.id);
        resolveExceptionsByRef('RETRY_DELIVERY', stop.do_no, ts);
        const srv = createServiceTicketInternal({
          customerId: stop.customer_id,
          customerName: stop.customer_name,
          refDocNo: stop.do_no,
          orderId: stop.order_id,
          type: 'DELIVERY_ESCALATION',
          priority: 'high',
          summary: `Delivery FAILED 3 attempts on ${stop.do_no} (${reason}) — return to hub or reschedule with customer.`,
          autoCreated: true,
          ts,
        });
        raiseException({
          category: 'DELIVERY_ESCALATION',
          severity: 'high',
          refNo: stop.do_no,
          entityId: stop.order_id,
          partyName: stop.customer_name,
          title: `3x Failed Delivery: ${stop.do_no}`,
          reason: `${reason} — opened ${srv.ticket_no}`,
          suggestedAction: 'RESOLVE_TICKET',
          payload: { ticketNo: srv.ticket_no, doNo: stop.do_no },
          ts,
        });
        logAudit(stop.order_id, stop.do_no, 'delivery_failed', 'tms', `Failed 3rd attempt (${reason}) → escalated ${srv.ticket_no}`, ts);
        return { ok: true, status: 'failed', escalatedTicket: srv.ticket_no };
      }

      throw new Error(`Unsupported stop status: ${status}`);
    });
  }

  function confirmCustomerGrn(orderId, { actor = 'customer', ts = nowSec() } = {}) {
    return tx(() => {
      const order = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      if (!order) throw new Error('Order not found');
      if (order.grn_no) return getOrderFull(orderId);

      const grnNo = nextDocNo('GRN', ts);
      sqlite
        .prepare("UPDATE sales_orders SET grn_no = ?, status = 'received', received_at = ?, updated_at = ? WHERE id = ?")
        .run(grnNo, ts, ts, orderId);

      // Update any pending delivery stop for this order as delivered
      sqlite
        .prepare("UPDATE delivery_stops SET status = 'delivered', pod_note = 'Confirmed by customer GRN', updated_at = ? WHERE order_id = ? AND status = 'out_for_delivery'")
        .run(ts, orderId);
      if (order.do_no) {
        resolveExceptionsByRef('RETRY_DELIVERY', order.do_no, ts);
      }

      // Replenish customer's estimated stock forecast
      const lines = plainAll(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?').all(orderId));
      for (const l of lines) {
        const fc = sqlite.prepare('SELECT * FROM customer_stock_forecasts WHERE customer_id = ? AND sku = ?').get(order.customer_id, l.sku);
        if (fc) {
          sqlite
            .prepare('UPDATE customer_stock_forecasts SET est_rolls_on_hand = est_rolls_on_hand + ?, updated_at = ? WHERE customer_id = ? AND sku = ?')
            .run(l.qty, ts, order.customer_id, l.sku);
        }
      }

      logAudit(orderId, grnNo, 'received', actor, `Customer GRN ${grnNo} confirmed — goods received into customer stock`, ts);

      const cfg = getAutomationConfig();
      if (cfg.rules.autoAfterSalesAndRma) {
        createServiceTicketInternal({
          customerId: order.customer_id,
          customerName: order.customer_name,
          refDocNo: grnNo,
          orderId,
          sku: lines[0]?.sku || '',
          qty: lines[0]?.qty || 0,
          type: 'WARRANTY_CHECK',
          priority: 'normal',
          summary: `Post-delivery warranty & barcode readability check for ${grnNo} (${lines.length} SKU line(s)).`,
          autoCreated: true,
          ts,
        });
      }

      return getOrderFull(orderId);
    });
  }

  /* ---------------- 5. TREASURY (RC / PDC / WHT 50 ทวิ / PV / DUNNING) ---------------- */
  function recordCustomerReceipt({ invNo, amount = null, method = 'Bank Transfer', whtRate = 0, bankName = '', refCode = '', chequeNo = '', chequeDate = '', note = '', ts = nowSec() }) {
    return tx(() => {
      const ar = plain(sqlite.prepare('SELECT * FROM ar_invoices WHERE inv_no = ?').get(invNo));
      if (!ar) throw new Error('AR Invoice not found');
      const grossAmt = r2(Math.min(ar.balance_due, Math.max(0, amount != null ? Number(amount) : ar.balance_due)));
      if (grossAmt <= 0) throw new Error('Receipt amount must be > 0');

      const rate = Math.max(0, Math.min(10, Number(whtRate) || 0));
      const exVatRatio = ar.grand_total > 0 ? ar.subtotal / ar.grand_total : 1;
      const whtAmount = rate > 0 ? r2(grossAmt * exVatRatio * (rate / 100)) : 0;
      const netAmount = r2(grossAmt - whtAmount);
      const isCheque = String(method).toLowerCase().includes('cheque');
      const isCash = String(method).toLowerCase().includes('cash');

      const rcNo = nextDocNo('RC', ts);
      const whtCertNo = whtAmount > 0 ? nextDocNo('WHT', ts) : '';
      const finalChequeNo = isCheque ? (chequeNo || `CHQ-${rcNo.slice(-4)}`) : '';
      const finalChequeDate = isCheque ? (chequeDate || new Date((ts + 7 * 86400) * 1000).toISOString().slice(0, 10)) : '';

      const newPaid = r2(ar.paid_amount + grossAmt);
      const newBal = r2(Math.max(0, ar.grand_total - ar.cn_dn_adj - newPaid));
      const newStatus = newBal <= 0.01 ? 'paid' : 'partial';

      sqlite.prepare('UPDATE ar_invoices SET paid_amount = ?, balance_due = ?, status = ? WHERE inv_no = ?').run(newPaid, newBal, newStatus, invNo);
      sqlite
        .prepare(
          `INSERT INTO treasury_payments
           (no, kind, ref_no, party_id, party_name, gross_amount, wht_rate, wht_amount, wht_cert_no, net_amount, method, bank_name, ref_code, cheque_no, cheque_date, cheque_status, note, created_at)
           VALUES (?, 'RC', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(rcNo, invNo, ar.customer_id, ar.customer_name, grossAmt, rate, whtAmount, whtCertNo, netAmount, method, bankName, refCode, finalChequeNo, finalChequeDate, isCheque ? 'pending_clear' : 'cleared', note, ts);

      const drCode = isCheque ? '1115' : (isCash ? '1101' : '1110');
      const jLines = [{ accountCode: drCode, dr: netAmount, cr: 0 }];
      if (whtAmount > 0) jLines.push({ accountCode: '1160', dr: whtAmount, cr: 0 });
      jLines.push({ accountCode: '1120', dr: 0, cr: grossAmt });
      postJournal({
        refNo: rcNo,
        sourceModule: 'AR_RC',
        memo: `Receipt ${rcNo} (${invNo}) via ${method}${whtAmount > 0 ? ` · ${whtCertNo} (${rate}%)` : ''}`,
        lines: jLines,
        ts,
      });

      if (isCheque) {
        raiseException({
          category: 'PENDING_CHEQUE',
          severity: 'med',
          refNo: rcNo,
          entityId: ar.customer_id,
          partyName: ar.customer_name,
          title: `Pending PDC Cheque: ${finalChequeNo}`,
          reason: `${bankName || 'Bank'} · Net ฿${netAmount.toLocaleString()} (dated ${finalChequeDate})`,
          suggestedAction: 'CLEAR_CHEQUE',
          payload: { rcNo, chequeNo: finalChequeNo },
          ts,
        });
      }

      // Release auto credit hold if customer cleared overdue balance
      const freshCredit = getCustomerCreditSummary(ar.customer_id);
      if (freshCredit.overdueAmount <= 0.01 && freshCredit.usedCredit <= freshCredit.creditLimit) {
        sqlite.prepare('UPDATE customers SET credit_hold = 0 WHERE id = ?').run(ar.customer_id);
        resolveExceptionsByRef('AR_OVERDUE_HOLD', ar.customer_id, ts);
      }

      return { ok: true, receipt: plain(sqlite.prepare('SELECT * FROM treasury_payments WHERE no = ?').get(rcNo)), ar: plain(sqlite.prepare('SELECT * FROM ar_invoices WHERE inv_no = ?').get(invNo)) };
    });
  }

  function updateChequeStatus(rcNo, status, ts = nowSec()) {
    return tx(() => {
      const pmt = plain(sqlite.prepare("SELECT * FROM treasury_payments WHERE no = ? AND kind = 'RC' AND cheque_no != ''").get(rcNo));
      if (!pmt) throw new Error('Cheque receipt not found');
      if (pmt.cheque_status !== 'pending_clear') throw new Error(`Cheque already ${pmt.cheque_status}`);

      resolveExceptionsByRef('PENDING_CHEQUE', rcNo, ts);
      if (status === 'cleared') {
        sqlite.prepare("UPDATE treasury_payments SET cheque_status = 'cleared', cleared_at = ? WHERE no = ?").run(ts, rcNo);
        postJournal({
          refNo: `${rcNo}-CLR`,
          sourceModule: 'TREASURY',
          memo: `Cheque Cleared ${pmt.cheque_no} (${pmt.party_name})`,
          lines: [
            { accountCode: '1110', dr: pmt.net_amount, cr: 0 },
            { accountCode: '1115', dr: 0, cr: pmt.net_amount },
          ],
          ts,
        });
        return { ok: true, status: 'cleared', payment: plain(sqlite.prepare('SELECT * FROM treasury_payments WHERE no = ?').get(rcNo)) };
      }

      if (status === 'bounced') {
        sqlite.prepare("UPDATE treasury_payments SET cheque_status = 'bounced' WHERE no = ?").run(rcNo);
        const ar = plain(sqlite.prepare('SELECT * FROM ar_invoices WHERE inv_no = ?').get(pmt.ref_no));
        if (ar) {
          const newPaid = r2(Math.max(0, ar.paid_amount - pmt.gross_amount));
          const newBal = r2(Math.max(0, ar.grand_total - ar.cn_dn_adj - newPaid));
          const newStatus = newPaid > 0 ? 'partial' : (ar.bn_no ? 'billed' : 'unbilled');
          sqlite.prepare('UPDATE ar_invoices SET paid_amount = ?, balance_due = ?, status = ? WHERE inv_no = ?').run(newPaid, newBal, newStatus, ar.inv_no);
        }
        const jLines = [{ accountCode: '1120', dr: pmt.gross_amount, cr: 0 }, { accountCode: '1115', dr: 0, cr: pmt.net_amount }];
        if (pmt.wht_amount > 0) jLines.push({ accountCode: '1160', dr: 0, cr: pmt.wht_amount });
        postJournal({
          refNo: `${rcNo}-BNC`,
          sourceModule: 'TREASURY',
          memo: `Cheque BOUNCED ${pmt.cheque_no} (${pmt.party_name}) — AR restored`,
          lines: jLines,
          ts,
        });
        raiseException({
          category: 'CHEQUE_BOUNCED',
          severity: 'high',
          refNo: pmt.cheque_no,
          entityId: pmt.party_id,
          partyName: pmt.party_name,
          title: `Bounced Cheque: ${pmt.cheque_no}`,
          reason: `AR ฿${pmt.gross_amount.toLocaleString()} restored on ${pmt.ref_no}`,
          suggestedAction: 'VIEW_AR',
          payload: { rcNo, invNo: pmt.ref_no },
          ts,
        });
        return { ok: true, status: 'bounced', payment: plain(sqlite.prepare('SELECT * FROM treasury_payments WHERE no = ?').get(rcNo)) };
      }

      throw new Error('Cheque status must be cleared or bounced');
    });
  }

  function recordSupplierPayment({ apNo, amount = null, method = 'Bank Transfer', whtRate = 0, bankName = '', refCode = '', chequeNo = '', chequeDate = '', note = '', ts = nowSec() }) {
    return tx(() => {
      const ap = plain(sqlite.prepare('SELECT * FROM ap_bills WHERE ap_no = ?').get(apNo));
      if (!ap) throw new Error('AP bill not found');
      const grossAmt = r2(Math.min(ap.balance_due, Math.max(0, amount != null ? Number(amount) : ap.balance_due)));
      if (grossAmt <= 0) throw new Error('Payment amount must be > 0');

      const rate = Math.max(0, Math.min(10, Number(whtRate) || 0));
      const exVatRatio = ap.grand_total > 0 ? ap.subtotal / ap.grand_total : 1;
      const whtAmount = rate > 0 ? r2(grossAmt * exVatRatio * (rate / 100)) : 0;
      const netAmount = r2(grossAmt - whtAmount);
      const isCheque = String(method).toLowerCase().includes('cheque');

      const pvNo = nextDocNo('PV', ts);
      const whtCertNo = whtAmount > 0 ? nextDocNo('WHT', ts) : '';
      const newPaid = r2(ap.paid_amount + grossAmt);
      const newBal = r2(Math.max(0, ap.grand_total - newPaid));
      sqlite.prepare('UPDATE ap_bills SET paid_amount = ?, balance_due = ?, status = ? WHERE ap_no = ?').run(newPaid, newBal, newBal <= 0.01 ? 'paid' : 'partial', apNo);

      sqlite
        .prepare(
          `INSERT INTO treasury_payments
           (no, kind, ref_no, party_id, party_name, gross_amount, wht_rate, wht_amount, wht_cert_no, net_amount, method, bank_name, ref_code, cheque_no, cheque_date, cheque_status, note, created_at)
           VALUES (?, 'PV', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(pvNo, apNo, ap.supplier_id, ap.supplier_name, grossAmt, rate, whtAmount, whtCertNo, netAmount, method, bankName, refCode, isCheque ? (chequeNo || `PCHK-${pvNo.slice(-4)}`) : '', isCheque ? (chequeDate || '') : '', isCheque ? 'pending_clear' : 'cleared', note, ts);

      const crCode = isCheque ? '2115' : '1110';
      const jLines = [{ accountCode: '2110', dr: grossAmt, cr: 0 }, { accountCode: crCode, dr: 0, cr: netAmount }];
      if (whtAmount > 0) jLines.push({ accountCode: '2140', dr: 0, cr: whtAmount });
      postJournal({
        refNo: pvNo,
        sourceModule: 'AP_PV',
        memo: `Supplier Payment ${pvNo} (${apNo}) — ${ap.supplier_name}${whtAmount > 0 ? ` · WHT ${rate}%` : ''}`,
        lines: jLines,
        ts,
      });

      return { ok: true, payment: plain(sqlite.prepare('SELECT * FROM treasury_payments WHERE no = ?').get(pvNo)) };
    });
  }

  function runAutoDunning(ts = nowSec()) {
    return tx(() => {
      const openArs = plainAll(sqlite.prepare('SELECT * FROM ar_invoices WHERE balance_due > 0.01').all());
      let updated = 0;
      let heldCustomers = 0;

      for (const ar of openArs) {
        const diffDays = Math.floor((ts - ar.due_date) / 86400);
        let stage = 'NONE';
        if (diffDays >= 30) stage = 'HOLD_T30';
        else if (diffDays >= 7) stage = 'OVERDUE_T7';
        else if (diffDays >= 1) stage = 'OVERDUE_T1';
        else if (diffDays >= -3) stage = 'PRE_DUE_T3';

        if (stage !== ar.dunning_stage) {
          sqlite.prepare('UPDATE ar_invoices SET dunning_stage = ?, last_dunned_at = ? WHERE inv_no = ?').run(stage, ts, ar.inv_no);
          updated += 1;
          if (stage === 'HOLD_T30') {
            sqlite.prepare('UPDATE customers SET credit_hold = 1 WHERE id = ?').run(ar.customer_id);
            raiseException({
              category: 'AR_OVERDUE_HOLD',
              severity: 'high',
              refNo: ar.customer_id,
              entityId: ar.inv_no,
              partyName: ar.customer_name,
              title: `Auto Credit Hold (30+d Overdue): ${ar.customer_name}`,
              reason: `${ar.inv_no} overdue ${diffDays} days (฿${ar.balance_due.toLocaleString()})`,
              suggestedAction: 'VIEW_AR',
              payload: { customerId: ar.customer_id, invNo: ar.inv_no },
              ts,
            });
            heldCustomers += 1;
          }
        }
      }
      return { ok: true, updated, heldCustomers };
    });
  }

  /* ---------------- 6. CREDIT/DEBIT NOTES & RMA REVERSE LOGISTICS ---------------- */
  function issueCreditDebitNote({ invNo, kind = 'CN', amount, reason = 'Customer adjustment / RMA', ts = nowSec() }) {
    return tx(() => {
      const ar = plain(sqlite.prepare('SELECT * FROM ar_invoices WHERE inv_no = ?').get(invNo));
      if (!ar) throw new Error('AR Invoice not found');
      const subtotal = r2(Math.max(0.01, Number(amount) || 0));
      const vatAmount = r2(subtotal * 0.07);
      const grandTotal = r2(subtotal + vatAmount);
      const no = nextDocNo(kind === 'DN' ? 'DN' : 'CN', ts);

      sqlite
        .prepare('INSERT INTO credit_debit_notes (no, kind, inv_no, order_id, customer_id, customer_name, reason, subtotal, vat_amount, grand_total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(no, kind === 'DN' ? 'DN' : 'CN', invNo, ar.order_id, ar.customer_id, ar.customer_name, reason, subtotal, vatAmount, grandTotal, ts);

      const adj = kind === 'DN' ? grandTotal : -grandTotal;
      const newAdj = r2(ar.cn_dn_adj + adj);
      const newBal = r2(Math.max(0, ar.grand_total + newAdj - ar.paid_amount));
      const newStatus = newBal <= 0.01 ? 'paid' : ar.status;
      sqlite.prepare('UPDATE ar_invoices SET cn_dn_adj = ?, balance_due = ?, status = ? WHERE inv_no = ?').run(newAdj, newBal, newStatus, invNo);

      if (kind === 'DN') {
        postJournal({
          refNo: no,
          sourceModule: 'SALES_DN',
          memo: `Debit Note ${no} (${invNo}) — ${reason}`,
          lines: [
            { accountCode: '1120', dr: grandTotal, cr: 0 },
            { accountCode: '4100', dr: 0, cr: subtotal },
            { accountCode: '2130', dr: 0, cr: vatAmount },
          ],
          ts,
        });
      } else {
        postJournal({
          refNo: no,
          sourceModule: 'SALES_CN',
          memo: `Credit Note ${no} (${invNo}) — ${reason}`,
          lines: [
            { accountCode: '4110', dr: subtotal, cr: 0 },
            { accountCode: '2130', dr: vatAmount, cr: 0 },
            { accountCode: '1120', dr: 0, cr: grandTotal },
          ],
          ts,
        });
      }

      logAudit(ar.order_id, no, kind === 'DN' ? 'debit_note' : 'credit_note', 'finance', `Issued ${no} (฿${grandTotal.toLocaleString()} incl. VAT) — ${reason}`, ts);
      return plain(sqlite.prepare('SELECT * FROM credit_debit_notes WHERE no = ?').get(no));
    });
  }

  function createServiceTicketInternal({
    customerId,
    customerName,
    refDocNo = '',
    orderId = '',
    deviceId = '',
    sku = '',
    qty = 0,
    type = 'WARRANTY_CHECK',
    priority = 'normal',
    assignedTech = '',
    visitMode = 'remote',
    warrantyCovered = true,
    laborFee = 0,
    diagnosis = '',
    status = '',
    rmaAction = 'NONE',
    resolutionDocNo = '',
    autoCreated = false,
    summary = '',
    ts = nowSec(),
  }) {
    const ticketNo = nextDocNo('SRV', ts);
    const custName = customerName || (customerId && customerId !== 'unassigned' ? ensureCustomer(customerId, customerId).name : 'Customer');
    const finalStatus = status || (assignedTech ? 'assigned' : 'open');
    const slaDueAt = ts + (priority === 'high' ? 86400 : 86400 * 3);
    const finalDevice = deviceId || (type === 'PRINTHEAD_PM' ? refDocNo : '');
    const finalVisit = ['remote', 'onsite', 'depot'].includes(visitMode) ? visitMode : (type === 'PRINTER_REPAIR' ? 'onsite' : 'remote');
    sqlite
      .prepare(
        `INSERT INTO service_tickets
         (ticket_no, customer_id, customer_name, ref_doc_no, order_id, device_id, sku, qty, type, priority, assigned_tech, visit_mode, sla_due_at, diagnosis, warranty_covered, labor_fee, parts_cost_total, parts_bill_total, service_inv_no, customer_signoff, rma_action, resolution_doc_no, auto_created, status, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, '', '', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ticketNo, customerId || 'unassigned', custName, refDocNo, orderId, finalDevice, sku, Math.round(qty || 0),
        type, priority, assignedTech || '', finalVisit, slaDueAt, String(diagnosis || '').slice(0, 400),
        warrantyCovered ? 1 : 0, r2(laborFee || 0), rmaAction, resolutionDocNo, autoCreated ? 1 : 0,
        finalStatus, String(summary || '').slice(0, 260), ts,
      );
    logServiceCase(
      ticketNo,
      finalStatus,
      autoCreated ? 'auto-pilot' : 'service-desk',
      `Opened ${type} case${assignedTech ? ` → assigned to ${assignedTech}` : ''}: ${String(summary || '').slice(0, 180)}`,
      ts,
    );
    return getServiceCaseFull(ticketNo);
  }

  const SERVICE_TECHS = [
    'Somkiat T. (BKK Field)',
    'Nattapong K. (EEC Field)',
    'Wipawee S. (Remote / QC)',
    'Chatchai P. (CNX Field)',
  ];

  function logServiceCase(ticketNo, stage, actor, note, ts = nowSec()) {
    sqlite
      .prepare('INSERT INTO service_case_logs (ticket_no, stage, actor, note, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(ticketNo, stage, actor || 'system', String(note || '').slice(0, 300), ts);
  }

  function getServiceCaseFull(ticketNo) {
    const t = plain(sqlite.prepare('SELECT * FROM service_tickets WHERE ticket_no = ?').get(ticketNo));
    if (!t) return null;
    const parts = plainAll(sqlite.prepare('SELECT * FROM service_case_parts WHERE ticket_no = ? ORDER BY id ASC').all(ticketNo));
    const logs = plainAll(sqlite.prepare('SELECT * FROM service_case_logs WHERE ticket_no = ? ORDER BY id ASC').all(ticketNo));
    const slaBreached = t.status !== 'resolved' && !!t.sla_due_at && nowSec() > t.sla_due_at;
    return { ...t, parts, logs, slaBreached };
  }

  function updateServiceCase(ticketNo, { status, assignedTech, visitMode, diagnosis, warrantyCovered, laborFee, actor = 'service-desk', note = '', ts = nowSec() } = {}) {
    return tx(() => {
      const cur = plain(sqlite.prepare('SELECT * FROM service_tickets WHERE ticket_no = ?').get(ticketNo));
      if (!cur) throw new Error('Service case not found');
      const allowed = ['open', 'assigned', 'diagnosing', 'waiting_parts', 'resolved'];
      const nextTech = assignedTech !== undefined ? String(assignedTech || '').trim() : cur.assigned_tech;
      let nextStatus = status !== undefined && allowed.includes(status) ? status : cur.status;
      if (status === undefined && cur.status === 'open' && nextTech) nextStatus = 'assigned';
      const nextVisit = visitMode !== undefined && ['remote', 'onsite', 'depot'].includes(visitMode) ? visitMode : cur.visit_mode;
      const nextDiag = diagnosis !== undefined ? String(diagnosis || '').slice(0, 400) : cur.diagnosis;
      const nextWarranty = warrantyCovered !== undefined ? (warrantyCovered ? 1 : 0) : cur.warranty_covered;
      const nextLabor = laborFee !== undefined ? r2(Math.max(0, Number(laborFee) || 0)) : cur.labor_fee;

      // Recalculate billable parts total if warranty coverage flag toggled (only before billing)
      let nextPartsBill = cur.parts_bill_total;
      if (!cur.service_inv_no && warrantyCovered !== undefined && nextWarranty !== cur.warranty_covered) {
        sqlite.prepare('UPDATE service_case_parts SET billable = ? WHERE ticket_no = ?').run(nextWarranty ? 0 : 1, ticketNo);
        const parts = plainAll(sqlite.prepare('SELECT qty, unit_price, billable FROM service_case_parts WHERE ticket_no = ?').all(ticketNo));
        nextPartsBill = r2(parts.filter((p) => p.billable).reduce((s, p) => s + Number(p.qty) * Number(p.unit_price), 0));
      }

      sqlite
        .prepare(
          `UPDATE service_tickets
           SET status = ?, assigned_tech = ?, visit_mode = ?, diagnosis = ?, warranty_covered = ?, labor_fee = ?, parts_bill_total = ?
           WHERE ticket_no = ?`,
        )
        .run(nextStatus, nextTech, nextVisit, nextDiag, nextWarranty, nextLabor, nextPartsBill, ticketNo);

      const logMsg = note || `Updated case → ${nextStatus}${nextTech ? ` · Tech: ${nextTech}` : ''} · ${nextWarranty ? 'Warranty Covered' : `Billable (Labor ฿${nextLabor.toLocaleString()})`}`;
      logServiceCase(ticketNo, nextStatus, actor, logMsg, ts);
      return { ok: true, ticket: getServiceCaseFull(ticketNo) };
    });
  }

  function issueServiceSparePart(ticketNo, { sku, qty = 1, actor = 'technician', ts = nowSec() } = {}) {
    return tx(() => {
      const cur = plain(sqlite.prepare('SELECT * FROM service_tickets WHERE ticket_no = ?').get(ticketNo));
      if (!cur) throw new Error('Service case not found');
      if (cur.status === 'resolved') throw new Error('Cannot issue spare parts to a resolved case');
      const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(sku));
      if (!prod) throw new Error(`Spare part SKU ${sku} not found`);
      const issueQty = Math.max(1, Math.round(Number(qty) || 1));
      const avail = Math.max(0, prod.on_hand - prod.reserved);
      if (avail < issueQty) {
        throw new Error(`Insufficient hub stock for ${sku} (available: ${avail}, need: ${issueQty}) — set case to Waiting Parts & raise PR`);
      }

      const oldVal = r2(prod.on_hand * prod.avg_cost);
      const nextOnHand = prod.on_hand - issueQty;
      const lineCogs = nextOnHand === 0 ? oldVal : Math.min(oldVal, r2(issueQty * prod.avg_cost));
      const unitCost = issueQty > 0 ? lineCogs / issueQty : prod.avg_cost;
      const nextAvg = nextOnHand > 0 ? (oldVal - lineCogs) / nextOnHand : prod.std_cost;

      sqlite.prepare('UPDATE products SET on_hand = ?, avg_cost = ? WHERE sku = ?').run(nextOnHand, nextAvg, prod.sku);
      addMovement({ sku: prod.sku, movementType: 'OUT_SERVICE', bucket: 'ON_HAND', qtyDelta: -issueQty, unitCost: r2(unitCost), refNo: ticketNo, note: `Issued spare part for ${ticketNo} (${cur.customer_name})`, ts });

      if (lineCogs > 0) {
        postJournal({
          refNo: ticketNo,
          sourceModule: 'SRV_PART',
          memo: `Service Spare Part ${prod.sku}×${issueQty} for ${ticketNo} — ${cur.customer_name}`,
          lines: [
            { accountCode: '5100', dr: lineCogs, cr: 0 },
            { accountCode: '1140', dr: 0, cr: lineCogs },
          ],
          ts,
        });
      }

      const billable = cur.warranty_covered ? 0 : 1;
      const unitPrice = r2(prod.base_price);
      sqlite
        .prepare('INSERT INTO service_case_parts (ticket_no, sku, item_name, qty, unit_cost, unit_price, billable, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(ticketNo, prod.sku, prod.name, issueQty, r2(unitCost), unitPrice, billable, ts);

      const nextCostTotal = r2(Number(cur.parts_cost_total || 0) + lineCogs);
      const nextBillTotal = r2(Number(cur.parts_bill_total || 0) + (billable ? issueQty * unitPrice : 0));
      const nextStatus = cur.status === 'open' || cur.status === 'assigned' || cur.status === 'waiting_parts' ? 'diagnosing' : cur.status;
      sqlite
        .prepare('UPDATE service_tickets SET parts_cost_total = ?, parts_bill_total = ?, status = ? WHERE ticket_no = ?')
        .run(nextCostTotal, nextBillTotal, nextStatus, ticketNo);

      logServiceCase(ticketNo, nextStatus, actor, `Issued ${prod.sku} × ${issueQty} from Hub WMS (COGS ฿${lineCogs.toLocaleString()}${billable ? `, bill ฿${r2(issueQty * unitPrice).toLocaleString()}` : ', warranty'})`, ts);
      return { ok: true, ticket: getServiceCaseFull(ticketNo) };
    });
  }

  function billServiceCase(ticketNo, { actor = 'service-billing', ts = nowSec() } = {}) {
    return tx(() => {
      const cur = plain(sqlite.prepare('SELECT * FROM service_tickets WHERE ticket_no = ?').get(ticketNo));
      if (!cur) throw new Error('Service case not found');
      if (cur.warranty_covered) throw new Error('Case is Warranty/MA Covered — switch off Warranty Covered to bill customer');
      if (cur.service_inv_no) return { ok: true, alreadyBilled: true, invNo: cur.service_inv_no, ticket: getServiceCaseFull(ticketNo) };

      const subtotal = r2(Number(cur.labor_fee || 0) + Number(cur.parts_bill_total || 0));
      if (subtotal <= 0) throw new Error('Add Labor Fee or billable Spare Parts before invoicing');

      const cust = ensureCustomer(cur.customer_id, cur.customer_name);
      const vatAmount = r2(subtotal * 0.07);
      const grandTotal = r2(subtotal + vatAmount);
      const invNo = nextDocNo('INV', ts);
      const terms = `Net ${cust.terms_days || 30}`;
      const dueDate = ts + (cust.terms_days || 30) * 86400;

      sqlite
        .prepare(
          `INSERT INTO ar_invoices (inv_no, order_id, customer_id, customer_name, issue_date, due_date, payment_terms, subtotal, vat_amount, grand_total, cn_dn_adj, paid_amount, balance_due, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'unbilled')`,
        )
        .run(invNo, ticketNo, cust.id, cust.name, ts, dueDate, terms, subtotal, vatAmount, grandTotal, grandTotal);

      postJournal({
        refNo: invNo,
        sourceModule: 'SERVICE_INV',
        memo: `Service Invoice ${invNo} (${ticketNo}) — ${cust.name}`,
        lines: [
          { accountCode: '1120', dr: grandTotal, cr: 0 },
          { accountCode: '4120', dr: 0, cr: subtotal },
          { accountCode: '2130', dr: 0, cr: vatAmount },
        ],
        ts,
      });

      sqlite.prepare('UPDATE service_tickets SET service_inv_no = ? WHERE ticket_no = ?').run(invNo, ticketNo);
      logServiceCase(ticketNo, cur.status, actor, `Issued Service Tax Invoice ${invNo} · Subtotal ฿${subtotal.toLocaleString()} + VAT 7% = ฿${grandTotal.toLocaleString()} (GL 4120)`, ts);
      return { ok: true, invNo, ticket: getServiceCaseFull(ticketNo) };
    });
  }

  function completeServiceCase(ticketNo, { resolution = 'Service completed & verified', customerSignoff = 'Customer Authorized', resetPm = false, returnVendorQuarantine = false, actor = 'technician', ts = nowSec() } = {}) {
    return tx(() => {
      const cur = plain(sqlite.prepare('SELECT * FROM service_tickets WHERE ticket_no = ?').get(ticketNo));
      if (!cur) throw new Error('Service case not found');

      if ((resetPm || cur.type === 'PRINTHEAD_PM') && cur.device_id) {
        const dev = sqlite.prepare('SELECT device_id FROM printer_devices WHERE device_id = ?').get(cur.device_id);
        if (dev) {
          sqlite.prepare('UPDATE printer_devices SET last_pm_meters = printed_meters_total WHERE device_id = ?').run(cur.device_id);
          logServiceCase(ticketNo, 'pm_reset', actor, `Reset Printhead PM meter on ${cur.device_id}`, ts);
        }
      }

      if (returnVendorQuarantine && cur.type === 'QC_VENDOR_CLAIM' && cur.sku && cur.qty > 0) {
        const prod = plain(sqlite.prepare('SELECT quarantine FROM products WHERE sku = ?').get(cur.sku));
        if (prod && prod.quarantine >= cur.qty) {
          disposeQuarantineStock({ sku: cur.sku, qty: cur.qty, action: 'vendor_return', note: `Vendor claim closed via ${ticketNo}`, ts });
          logServiceCase(ticketNo, 'vendor_return', actor, `Returned ${cur.qty} defective ${cur.sku} from Quarantine (1145) to vendor (GRNI 2112)`, ts);
        }
      }

      sqlite
        .prepare("UPDATE service_tickets SET status = 'resolved', resolution = ?, customer_signoff = ?, resolved_at = ? WHERE ticket_no = ?")
        .run(String(resolution || 'Resolved').slice(0, 300), String(customerSignoff || 'Authorized').slice(0, 120), ts, ticketNo);
      resolveExceptionsByRef('DELIVERY_ESCALATION', ticketNo, ts);
      logServiceCase(ticketNo, 'resolved', actor, `Closed case (${customerSignoff}) — ${resolution}`, ts);
      return { ok: true, ticket: getServiceCaseFull(ticketNo) };
    });
  }

  function processRmaClaim({ orderId, sku, qty, reason = 'Defective adhesive / scan fail', action = 'CN', ts = nowSec() }) {
    return tx(() => {
      const order = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      if (!order) throw new Error('Order not found');
      const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(sku));
      const rmaQty = Math.max(1, Math.round(Number(qty) || 1));
      const unitCost = prod ? Number(prod.avg_cost || prod.std_cost) : 100;
      const orderLine = plain(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ? AND sku = ?').get(orderId, sku));
      const unitSell = orderLine ? Number(orderLine.unit_price) : Number(prod?.base_price || 150);

      // Move returned defective rolls into Quarantine Inventory (1145)
      if (prod) {
        sqlite.prepare('UPDATE products SET quarantine = quarantine + ? WHERE sku = ?').run(rmaQty, prod.sku);
      }
      addMovement({ sku, movementType: 'IN_RMA_QUARANTINE', bucket: 'QUARANTINE', qtyDelta: rmaQty, unitCost, refNo: order.inv_no || orderId, note: `RMA return: ${reason}`, ts });

      // Post defective return back into Quarantine asset offsetting COGS
      const costVal = r2(rmaQty * unitCost);
      if (costVal > 0) {
        postJournal({
          refNo: `RMA-${orderId.slice(-4)}`,
          sourceModule: 'RMA',
          memo: `RMA Quarantine Return (${sku}×${rmaQty}) — ${order.customer_name}`,
          lines: [
            { accountCode: '1145', dr: costVal, cr: 0 },
            { accountCode: '5100', dr: 0, cr: costVal },
          ],
          ts,
        });
      }

      let resolutionDocNo = '';
      if (action === 'CN' && order.inv_no) {
        const cn = issueCreditDebitNote({ invNo: order.inv_no, kind: 'CN', amount: r2(rmaQty * unitSell), reason: `RMA ${sku}×${rmaQty}: ${reason}`, ts });
        resolutionDocNo = cn.no;
      } else if (action === 'REPLACEMENT_DO') {
        const rep = createSalesOrderInternal({
          customerId: order.customer_id,
          lines: [{ sku, qty: rmaQty, unitPrice: 0 }],
          source: 'rma_replacement',
          note: `Free replacement for ${orderId} (${reason})`,
          ts,
        });
        resolutionDocNo = rep.id;
      }

      const ticket = createServiceTicketInternal({
        customerId: order.customer_id,
        customerName: order.customer_name,
        refDocNo: order.inv_no || orderId,
        orderId,
        sku,
        qty: rmaQty,
        type: 'RMA_DEFECT',
        priority: 'high',
        rmaAction: action,
        resolutionDocNo,
        autoCreated: false,
        summary: `RMA ${rmaQty} × ${sku} (${reason}) → Quarantine + ${action}${resolutionDocNo ? ` (${resolutionDocNo})` : ''}`,
        ts,
      });

      return { ok: true, ticket, resolutionDocNo };
    });
  }

  /* ---------------- 7. CHAINED EVENT-DRIVEN AUTONOMOUS ENGINE ---------------- */
  function orchestrateOrder(orderId) {
    const cfg = getAutomationConfig();
    if (cfg.mode === 'manual') return { ok: true, executed: 0, held: 0 };
    let executed = 0;
    let held = 0;
    const ts = nowSec();

    // Advance order cleanly through every eligible automated stage in a single pass
    for (let guard = 0; guard < 8; guard += 1) {
      const o = plain(sqlite.prepare('SELECT * FROM sales_orders WHERE id = ?').get(orderId));
      if (!o || o.status === 'received' || o.status === 'cancelled') break;

      if (o.status === 'rfq_requested' && cfg.rules.autoQuote && !o.requires_manual_quote) {
        const q = issueQuotation(orderId, { actor: 'auto-pilot', ts });
        executed += 1;
        logAuto('autoQuote', q.qtNo, 'executed', `Auto-issued ${q.qtNo} (฿${q.grandTotal.toLocaleString()} incl. VAT)`, ts);
        continue;
      }

      const cust = ensureCustomer(o.customer_id, o.customer_name);
      if (o.status === 'quoted' && cfg.mode === 'auto' && cust.auto_accept_qt) {
        const cRes = confirmCustomerPo(orderId, { actor: 'auto-pilot', ts, autoChain: false });
        if (cRes.held) {
          held += 1;
          logAuto('autoCreditCheck', orderId, 'held', cRes.reason, ts);
          break;
        }
        executed += 1;
        logAuto('autoStockReserveAndSpo', cRes.order.poNo, 'executed', `Auto-confirmed ${cRes.order.poNo}${cRes.createdSpos.length ? ` + SPO ${cRes.createdSpos.join(',')}` : ' (reserved from hub)'}`, ts);
        continue;
      }

      if (o.status === 'ordered') {
        const openPos = plainAll(sqlite.prepare('SELECT * FROM purchase_orders WHERE linked_order_id = ?').all(orderId));
        if (openPos.length > 0 && cfg.rules.autoVendorFulfill) {
          for (const po of openPos) {
            if (po.status === 'po_issued') {
              shipPurchaseOrder(po.po_no, { ts });
              executed += 1;
              logAuto('autoVendorFulfill', po.po_no, 'executed', `Auto EDI shipped ${po.po_no}`, ts);
            }
            const refreshedPo = plain(sqlite.prepare('SELECT * FROM purchase_orders WHERE po_no = ?').get(po.po_no));
            if (refreshedPo.status === 'supplier_shipped') {
              const rec = receivePurchaseOrderQc(po.po_no, { defaultQc: 'pass', ts, fromOrchestrator: true });
              executed += 1;
              logAuto('autoVendorFulfill', rec.hgrnNo, 'executed', `Auto QC passed & received ${rec.hgrnNo}`, ts);
            }
            const refreshedPo2 = plain(sqlite.prepare('SELECT * FROM purchase_orders WHERE po_no = ?').get(po.po_no));
            if (cfg.rules.auto3WayMatch && refreshedPo2.hgrn_no && refreshedPo2.match_status === 'pending') {
              const m = matchVendorInvoice3Way(po.po_no, { ts });
              if (!m.varianceHold) {
                executed += 1;
                logAuto('auto3WayMatch', m.apNo, 'executed', `Auto 3-way matched ${po.po_no} → ${m.apNo}`, ts);
              } else {
                held += 1;
                logAuto('auto3WayMatch', po.po_no, 'held', m.reason, ts);
              }
            }
          }
        }

        const stillShort = plainAll(sqlite.prepare('SELECT * FROM sales_order_lines WHERE order_id = ?').all(orderId))
          .some((l) => l.reserved_qty < l.qty);
        if (!stillShort && cfg.rules.autoInvoice) {
          const inv = issueTaxInvoice(orderId, { actor: 'auto-pilot', ts });
          executed += 1;
          logAuto('autoInvoice', inv.invNo, 'executed', `Auto-issued ${inv.invNo} (฿${inv.grandTotal.toLocaleString()}) & posted AR/GL`, ts);
          continue;
        }
        break;
      }

      if (o.status === 'invoiced' && cfg.rules.autoDispatchAndRoute) {
        const d = dispatchDeliveryOrder(orderId, { actor: 'auto-pilot', ts });
        executed += 1;
        logAuto('autoDispatchAndRoute', d.doNo, 'executed', `Auto-dispatched ${d.doNo} (${d.trackingNo}) & assigned route`, ts);
        continue;
      }

      break;
    }

    return { ok: true, executed, held };
  }

  function runAutonomousCycle(trigger = 'manual') {
    const ts = nowSec();
    const cfg = getAutomationConfig();
    sqlite.prepare('UPDATE automation_config SET last_run_at = ? WHERE id = 1').run(ts);

    if (cfg.mode === 'manual') {
      logAuto('cycle', 'SYSTEM', 'skipped', `Mode is MANUAL — cycle skipped (${trigger})`, ts);
      return { ok: true, mode: cfg.mode, executed: 0, held: 0 };
    }

    let executed = 0;
    let held = 0;

    // 1. Orchestrate all open orders
    const openOrders = plainAll(sqlite.prepare("SELECT id FROM sales_orders WHERE status NOT IN ('received','cancelled') ORDER BY created_at ASC").all());
    for (const row of openOrders) {
      const r = orchestrateOrder(row.id);
      executed += r.executed;
      held += r.held;
    }

    // 2. Auto Stock Replenishment
    if (cfg.rules.autoStockReserveAndSpo) {
      const rep = runAutoReplenishment(ts);
      executed += rep.createdCount;
    }

    // 3. Auto-Billing Notes for unbilled open invoices (>= 2 per customer)
    if (cfg.rules.autoBillingNote) {
      const byCust = new Map();
      for (const ar of plainAll(sqlite.prepare("SELECT inv_no, customer_id FROM ar_invoices WHERE status = 'unbilled' AND balance_due > 0.01").all())) {
        const list = byCust.get(ar.customer_id) || [];
        list.push(ar.inv_no);
        byCust.set(ar.customer_id, list);
      }
      for (const [cid, invNos] of byCust.entries()) {
        if (invNos.length >= 2) {
          const bn = createBillingNote(cid, invNos, ts);
          executed += 1;
          logAuto('autoBillingNote', bn.bn_no, 'executed', `Grouped ${invNos.length} unbilled invoices into ${bn.bn_no}`, ts);
        }
      }
    }

    // 4. Auto Payment Receipt reconciliation
    if (cfg.rules.autoPaymentReceipt) {
      const openArs = plainAll(sqlite.prepare("SELECT inv_no, balance_due FROM ar_invoices WHERE balance_due > 0.01").all());
      for (const ar of openArs) {
        const rc = recordCustomerReceipt({ invNo: ar.inv_no, amount: ar.balance_due, method: 'PromptPay QR Webhook', bankName: 'KBANK-QR', refCode: `QR-${Date.now().toString().slice(-6)}`, ts });
        executed += 1;
        logAuto('autoPaymentReceipt', rc.receipt.no, 'executed', `Auto-reconciled QR ฿${rc.receipt.net_amount.toLocaleString()} for ${ar.inv_no}`, ts);
      }
    }

    // 5. Auto Dunning & Overdue Credit Hold
    if (cfg.rules.autoDunning) {
      const dun = runAutoDunning(ts);
      if (dun.updated > 0) {
        executed += dun.updated;
        logAuto('autoDunning', 'AR', 'executed', `Updated ${dun.updated} AR dunning stage(s) (${dun.heldCustomers} credit hold(s))`, ts);
      }
    }

    if (executed === 0 && held === 0) {
      logAuto('cycle', 'SYSTEM', 'skipped', `Cycle complete (${trigger}) — nothing pending`, ts);
    }
    return { ok: true, mode: cfg.mode, executed, held, lastRunAt: ts };
  }

  /* ---------------- 8. FINANCIAL STATEMENTS ---------------- */
  function getTrialBalance() {
    const accounts = plainAll(sqlite.prepare('SELECT * FROM gl_accounts ORDER BY code ASC').all());
    const sums = plainAll(
      sqlite.prepare('SELECT account_code, SUM(dr) AS sum_dr, SUM(cr) AS sum_cr FROM gl_journal_lines GROUP BY account_code').all(),
    );
    const map = new Map(sums.map((s) => [s.account_code, s]));

    let totalDr = 0;
    let totalCr = 0;
    const rows = accounts
      .map((a) => {
        const s = map.get(a.code) || { sum_dr: 0, sum_cr: 0 };
        const dr = r2(s.sum_dr || 0);
        const cr = r2(s.sum_cr || 0);
        const net = a.normal_side === 'DR' ? r2(dr - cr) : r2(cr - dr);
        totalDr += dr;
        totalCr += cr;
        return { code: a.code, name: a.name, category: a.category, normalSide: a.normal_side, debit: dr, credit: cr, netBalance: net };
      })
      .filter((r) => r.debit > 0 || r.credit > 0);

    totalDr = r2(totalDr);
    totalCr = r2(totalCr);
    return { rows, totalDr, totalCr, isBalanced: Math.abs(totalDr - totalCr) < 0.01 };
  }

  function getIncomeStatement() {
    const tb = getTrialBalance();
    const byCode = new Map(tb.rows.map((r) => [r.code, r]));
    const salesGross = r2(byCode.get('4100')?.netBalance || 0);
    const serviceRevenue = r2(byCode.get('4120')?.netBalance || 0);
    const salesReturns = r2(byCode.get('4110')?.debit - (byCode.get('4110')?.credit || 0) || 0);
    const netSales = r2(salesGross + serviceRevenue - salesReturns);
    const cogs = r2(byCode.get('5100')?.netBalance || 0);
    const grossProfit = r2(netSales - cogs);
    const grossMarginPct = netSales > 0 ? r2((grossProfit / netSales) * 100) : 0;
    const scrapExpense = r2(byCode.get('5200')?.netBalance || 0);
    const netIncome = r2(grossProfit - scrapExpense);
    return { salesGross, serviceRevenue, salesReturns, netSales, cogs, grossProfit, grossMarginPct, scrapExpense, netIncome };
  }

  function getBalanceSheet() {
    const tb = getTrialBalance();
    const pnl = getIncomeStatement();
    const assets = tb.rows.filter((r) => r.category === 'ASSET').map((r) => ({ ...r, balance: r2(r.debit - r.credit) }));
    const liabilities = tb.rows.filter((r) => r.category === 'LIABILITY').map((r) => ({ ...r, balance: r2(r.credit - r.debit) }));
    const equity = tb.rows.filter((r) => r.category === 'EQUITY').map((r) => ({ ...r, balance: r2(r.credit - r.debit) }));

    const totalAssets = r2(assets.reduce((s, r) => s + r.balance, 0));
    const totalLiabilities = r2(liabilities.reduce((s, r) => s + r.balance, 0));
    const totalEquityBase = r2(equity.reduce((s, r) => s + r.balance, 0));
    const totalEquityWithIncome = r2(totalEquityBase + pnl.netIncome);
    const totalLiabilitiesAndEquity = r2(totalLiabilities + totalEquityWithIncome);

    return {
      assets,
      liabilities,
      equity,
      currentNetIncome: pnl.netIncome,
      totalAssets,
      totalLiabilities,
      totalEquity: totalEquityWithIncome,
      totalLiabilitiesAndEquity,
      isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01,
    };
  }

  function getVatAndWhtReport() {
    const tb = getTrialBalance();
    const byCode = new Map(tb.rows.map((r) => [r.code, r]));
    const outputVat = r2(byCode.get('2130')?.netBalance || 0);
    const inputVat = r2(byCode.get('1150')?.netBalance || 0);
    const netVatPayable = r2(outputVat - inputVat);
    const whtReceivable = r2(byCode.get('1160')?.netBalance || 0);
    const whtPayable = r2(byCode.get('2140')?.netBalance || 0);
    return { outputVat, inputVat, netVatPayable, whtReceivable, whtPayable };
  }

  function getSubledgerReconciliation() {
    const tb = getTrialBalance();
    const byCode = new Map(tb.rows.map((r) => [r.code, r.netBalance]));
    const prods = plainAll(sqlite.prepare('SELECT on_hand, quarantine, avg_cost FROM products').all());
    const stockSub = r2(prods.reduce((s, p) => s + Number(p.on_hand) * Number(p.avg_cost), 0));
    const quarSub = r2(prods.reduce((s, p) => s + Number(p.quarantine) * Number(p.avg_cost), 0));
    const arSub = r2(plainAll(sqlite.prepare('SELECT balance_due FROM ar_invoices').all()).reduce((s, r) => s + Number(r.balance_due), 0));
    const apSub = r2(plainAll(sqlite.prepare('SELECT balance_due FROM ap_bills').all()).reduce((s, r) => s + Number(r.balance_due), 0));
    const pdcSub = r2(
      plainAll(sqlite.prepare("SELECT net_amount FROM treasury_payments WHERE kind = 'RC' AND cheque_no != '' AND cheque_status = 'pending_clear'").all())
        .reduce((s, r) => s + Number(r.net_amount), 0),
    );
    const grniGl = r2(byCode.get('2112') || 0);

    const rows = [
      { code: '1140', name: 'Merchandise Inventory (WMS)', subledger: stockSub, gl: r2(byCode.get('1140') || 0) },
      { code: '1145', name: 'Quarantine Inventory (QC/RMA)', subledger: quarSub, gl: r2(byCode.get('1145') || 0) },
      { code: '1120', name: 'Accounts Receivable (AR)', subledger: arSub, gl: r2(byCode.get('1120') || 0) },
      { code: '2110', name: 'Accounts Payable (AP)', subledger: apSub, gl: r2(byCode.get('2110') || 0) },
      { code: '1115', name: 'PDC Cheques Receivable', subledger: pdcSub, gl: r2(byCode.get('1115') || 0) },
    ].map((r) => {
      const diff = r2(r.subledger - r.gl);
      return { ...r, diff, reconciled: Math.abs(diff) < 0.05 };
    });

    return {
      rows,
      grniAccruedBalance: grniGl,
      allReconciled: rows.every((r) => r.reconciled),
    };
  }

  function disposeQuarantineStock({ sku, qty, action = 'scrap', note = '', ts = nowSec() }) {
    return tx(() => {
      const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(sku));
      if (!prod) throw new Error('SKU not found');
      const dQty = Math.round(Number(qty) || 0);
      if (dQty <= 0 || dQty > prod.quarantine) {
        throw new Error(`Invalid quarantine qty (available: ${prod.quarantine})`);
      }
      const val = dQty === prod.quarantine ? r2(prod.quarantine * (prod.avg_cost || prod.std_cost)) : r2(dQty * (prod.avg_cost || prod.std_cost));
      sqlite.prepare('UPDATE products SET quarantine = MAX(0, quarantine - ?) WHERE sku = ?').run(dQty, sku);
      addMovement({
        sku,
        movementType: action === 'vendor_return' ? 'OUT_VENDOR_RET' : 'OUT_SCRAP',
        bucket: 'QUARANTINE',
        qtyDelta: -dQty,
        unitCost: prod.avg_cost || prod.std_cost,
        refNo: action === 'vendor_return' ? 'VRET' : 'SCRAP',
        note: note || (action === 'vendor_return' ? 'Returned defective stock to vendor' : 'Scrapped defective quarantine stock'),
        ts,
      });

      if (val > 0) {
        if (action === 'vendor_return') {
          const tb = getTrialBalance();
          const grniBal = r2(tb.rows.find((r) => r.code === '2112')?.netBalance || 0);
          const toGrni = r2(Math.min(Math.max(0, grniBal), val));
          const toScrap = r2(val - toGrni);
          const jLines = [];
          if (toGrni > 0) jLines.push({ accountCode: '2112', dr: toGrni, cr: 0 });
          if (toScrap > 0) jLines.push({ accountCode: '5200', dr: toScrap, cr: 0 });
          jLines.push({ accountCode: '1145', dr: 0, cr: val });
          postJournal({ refNo: `VRET-${sku.slice(0, 8)}`, sourceModule: 'WMS_QUAR', memo: `Vendor return ${sku}×${dQty} (${note || 'QC defect'})`, lines: jLines, ts });
        } else {
          postJournal({
            refNo: `SCR-${sku.slice(0, 8)}`,
            sourceModule: 'WMS_SCRAP',
            memo: `Scrap quarantine ${sku}×${dQty} (${note || 'damaged'})`,
            lines: [
              { accountCode: '5200', dr: val, cr: 0 },
              { accountCode: '1145', dr: 0, cr: val },
            ],
            ts,
          });
        }
      }
      return plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(sku));
    });
  }

  function completePrintheadPm({ deviceId, note = 'Cleaned & calibrated printhead', ts = nowSec() }) {
    return tx(() => {
      const dev = plain(sqlite.prepare('SELECT * FROM printer_devices WHERE device_id = ?').get(deviceId));
      if (!dev) throw new Error('Printer device not found');
      sqlite.prepare('UPDATE printer_devices SET last_pm_meters = printed_meters_total WHERE device_id = ?').run(deviceId);
      sqlite
        .prepare("UPDATE service_tickets SET status = 'resolved', resolution = ?, resolved_at = ? WHERE ref_doc_no = ? AND type = 'PRINTHEAD_PM' AND status != 'resolved'")
        .run(note, ts, deviceId);
      return plain(sqlite.prepare('SELECT * FROM printer_devices WHERE device_id = ?').get(deviceId));
    });
  }

  function upsertGlAccount({ code, name, category, normalSide }) {
    return tx(() => {
      const c = String(code || '').trim().slice(0, 12);
      const n = String(name || '').trim().slice(0, 120);
      const cat = String(category || 'EXPENSE').toUpperCase();
      const side = String(normalSide || (cat === 'ASSET' || cat === 'EXPENSE' ? 'DR' : 'CR')).toUpperCase();
      if (!c || !n) throw new Error('Account code and name are required');
      if (!['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].includes(cat)) throw new Error(`Invalid category: ${cat}`);
      if (!['DR', 'CR'].includes(side)) throw new Error(`Invalid normal side: ${side}`);
      sqlite
        .prepare('INSERT INTO gl_accounts (code, name, category, normal_side, active) VALUES (?, ?, ?, ?, 1) ON CONFLICT(code) DO UPDATE SET name=excluded.name, category=excluded.category, normal_side=excluded.normal_side')
        .run(c, n, cat, side);
      return plain(sqlite.prepare('SELECT * FROM gl_accounts WHERE code = ?').get(c));
    });
  }

  /* ---------------- 9. ANALYTICS & BOOTSTRAP SNAPSHOT ---------------- */
  function getPrintStats(customerId = 'all') {
    const where = customerId && customerId !== 'all' ? 'WHERE customer_id = ?' : '';
    const params = customerId && customerId !== 'all' ? [customerId] : [];
    const list = plainAll(sqlite.prepare(`SELECT * FROM print_events ${where} ORDER BY created_at DESC`).all(...params));
    const allList = plainAll(sqlite.prepare('SELECT customer_id, customer_name, device_id, width_mm, height_mm, gap_mm, copies, created_at FROM print_events').all());

    let totalLabels = 0;
    let totalMeters = 0;
    const devices = new Set();
    const byDpi = {};
    const byMedia = {};
    const bySize = {};
    const byPrinter = {};
    const byDay = {};
    const today = new Date();
    for (let i = 13; i >= 0; i -= 1) {
      byDay[new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10)] = 0;
    }

    for (const e of list) {
      totalLabels += e.copies;
      totalMeters += ((e.height_mm + e.gap_mm) * e.copies) / 1000;
      devices.add(e.device_id);
      byDpi[`${e.dpi} DPI`] = (byDpi[`${e.dpi} DPI`] || 0) + e.copies;
      byMedia[e.media_type] = (byMedia[e.media_type] || 0) + e.copies;
      bySize[`${e.width_mm}×${e.height_mm} mm`] = (bySize[`${e.width_mm}×${e.height_mm} mm`] || 0) + e.copies;
      byPrinter[e.printer_model] = (byPrinter[e.printer_model] || 0) + e.copies;
      const dayKey = new Date(e.created_at * 1000).toISOString().slice(0, 10);
      if (dayKey in byDay) byDay[dayKey] += e.copies;
    }

    const custMap = new Map();
    for (const e of allList) {
      let c = custMap.get(e.customer_id);
      if (!c) {
        c = { customerId: e.customer_id, customerName: e.customer_name, totalJobs: 0, totalLabels: 0, devices: new Set(), totalMeters: 0, lastSeenAt: 0 };
        custMap.set(e.customer_id, c);
      }
      c.totalJobs += 1;
      c.totalLabels += e.copies;
      c.devices.add(e.device_id);
      c.totalMeters += ((e.height_mm + e.gap_mm) * e.copies) / 1000;
      if (e.created_at > c.lastSeenAt) c.lastSeenAt = e.created_at;
    }
    const sortObj = (obj) => Object.entries(obj).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);

    return {
      selectedCustomerId: customerId || 'all',
      totalCustomers: custMap.size,
      totalJobs: list.length,
      totalLabels,
      activeDevices: devices.size,
      totalMeters: r2(totalMeters),
      byCustomer: [...custMap.values()].map((c) => ({ ...c, activeDevices: c.devices.size, totalMeters: r2(c.totalMeters), devices: undefined })).sort((a, b) => b.totalLabels - a.totalLabels),
      byDpi: sortObj(byDpi),
      byMedia: sortObj(byMedia),
      bySize: sortObj(bySize).slice(0, 6),
      byPrinter: sortObj(byPrinter).slice(0, 6),
      daily: Object.entries(byDay).map(([date, count]) => ({ date, count })),
      events: list.slice(0, 40),
    };
  }

  function queryOrders({ customerId = 'all', status = 'all', q = '', sort = 'newest', page = 1, pageSize = 50 } = {}) {
    const byCust = customerId && customerId !== 'all'
      ? plainAll(sqlite.prepare('SELECT id FROM sales_orders WHERE customer_id = ?').all(customerId))
      : plainAll(sqlite.prepare('SELECT id FROM sales_orders').all());

    const allOrders = byCust.map((r) => getOrderFull(r.id)).filter(Boolean);
    const countsByStatus = { all: allOrders.length, rfq_requested: 0, quoted: 0, ordered: 0, invoiced: 0, shipped: 0, received: 0, cancelled: 0 };
    let pipelineValueThb = 0;
    for (const o of allOrders) {
      if (o.status in countsByStatus) countsByStatus[o.status] += 1;
      if (o.status !== 'cancelled') pipelineValueThb += Number(o.grandTotal || o.subtotal || 0);
    }

    let filtered = allOrders;
    if (status && status !== 'all') filtered = filtered.filter((o) => o.status === status);
    const ql = String(q || '').trim().toLowerCase();
    if (ql) {
      filtered = filtered.filter((o) =>
        [o.id, o.qtNo, o.poNo, o.invNo, o.doNo, o.grnNo, o.spoNo, o.customerName, o.sku, o.itemName, o.trackingNo]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(ql)),
      );
    }
    filtered.sort((a, b) => {
      if (sort === 'oldest') return (a.createdAt || 0) - (b.createdAt || 0);
      if (sort === 'value_desc') return (b.grandTotal || 0) - (a.grandTotal || 0);
      if (sort === 'qty_desc') return (b.qty || 0) - (a.qty || 0);
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    const pSize = Math.max(5, Math.min(200, Math.round(Number(pageSize) || 50)));
    const totalPages = Math.max(1, Math.ceil(filtered.length / pSize));
    const safePage = Math.max(1, Math.min(Math.round(Number(page) || 1), totalPages));
    const rfqs = filtered.slice((safePage - 1) * pSize, safePage * pSize);

    return {
      rfqs,
      total: filtered.length,
      page: safePage,
      pageSize: pSize,
      totalPages,
      countsByStatus,
      pipelineValueThb: r2(pipelineValueThb),
    };
  }

  function getAccountLedger(accountCode) {
    const code = String(accountCode || '').trim();
    const account = plain(sqlite.prepare('SELECT * FROM gl_accounts WHERE code = ?').get(code));
    if (!account) throw new Error(`GL account ${code} not found`);
    const rows = plainAll(
      sqlite
        .prepare(
          `SELECT gll.id, gll.jrn_no, gll.dr, gll.cr, gj.period_ym, gj.ref_no, gj.source_module, gj.memo, gj.created_at
           FROM gl_journal_lines gll
           JOIN gl_journals gj ON gj.jrn_no = gll.jrn_no
           WHERE gll.account_code = ?
           ORDER BY gj.created_at ASC, gll.id ASC`,
        )
        .all(code),
    );
    let running = 0;
    const entries = rows.map((r) => {
      const delta = account.normal_side === 'DR' ? r2(r.dr - r.cr) : r2(r.cr - r.dr);
      running = r2(running + delta);
      return { ...r, delta, runningBalance: running };
    });
    return { ok: true, account, entries, closingBalance: running };
  }

  function getSkuStockCard(sku) {
    const cleanSku = String(sku || '').trim();
    const product = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(cleanSku));
    if (!product) throw new Error(`SKU ${cleanSku} not found`);
    const rows = plainAll(
      sqlite.prepare('SELECT * FROM stock_movements WHERE sku = ? ORDER BY created_at ASC, rowid ASC').all(cleanSku),
    );
    let runOnHand = 0;
    let runReserved = 0;
    let runQuarantine = 0;
    const movements = rows.map((m) => {
      if (m.bucket === 'ON_HAND') runOnHand += Number(m.qty_delta || 0);
      else if (m.bucket === 'RESERVED') runReserved += Number(m.qty_delta || 0);
      else if (m.bucket === 'QUARANTINE') runQuarantine += Number(m.qty_delta || 0);
      return { ...m, runningOnHand: runOnHand, runningReserved: runReserved, runningQuarantine: runQuarantine };
    });
    return {
      ok: true,
      product: { ...product, available: Math.max(0, product.on_hand - product.reserved), stockValue: r2(product.on_hand * product.avg_cost) },
      movements,
      reconciledOnHand: runOnHand === product.on_hand,
      computedOnHand: runOnHand,
      computedQuarantine: runQuarantine,
    };
  }

  function buildOrderLineageChain(order, activeRef) {
    const chain = [];
    const refs = new Set([order.id, order.qtNo, order.poNo, order.invNo, order.bnNo, order.doNo, order.grnNo].filter(Boolean));
    if (order.originRef) {
      const ev = plain(sqlite.prepare('SELECT * FROM print_events WHERE event_id = ?').get(order.originRef));
      if (ev) {
        refs.add(ev.event_id);
        chain.push({ stage: '01 · Origin Telemetry', refNo: ev.event_id, printableType: null, title: `${ev.printer_model} (${ev.width_mm}×${ev.height_mm} mm)`, detail: `${ev.copies.toLocaleString()} labels printed by ${ev.customer_name}`, status: ev.status, at: ev.created_at, active: activeRef === ev.event_id });
      } else {
        chain.push({ stage: '01 · Origin Source', refNo: order.originRef, printableType: null, title: order.source, detail: order.originDetail || order.note || 'Created manually', status: 'origin', at: order.createdAt, active: activeRef === order.originRef });
      }
    }
    chain.push({ stage: '02 · RFQ', refNo: order.id, printableType: 'rfq', title: `Request for Quotation (${order.lineCount} line)`, detail: order.itemName, status: order.status, at: order.createdAt, active: activeRef === order.id });
    if (order.qtNo) chain.push({ stage: '03 · Quotation', refNo: order.qtNo, printableType: 'qt', title: `Tiered QT (${moneyLabel(order.grandTotal)})`, detail: `Subtotal ${moneyLabel(order.subtotal)} + VAT ${moneyLabel(order.vatAmount)}`, status: 'quoted', at: order.quotedAt, active: activeRef === order.qtNo });
    if (order.poNo || order.holdReason) chain.push({ stage: '04 · Customer PO', refNo: order.poNo || order.id, printableType: order.poNo ? 'po' : null, title: order.poNo ? `Confirmed PO (${order.paymentTerms})` : 'Credit Gate HOLD', detail: order.holdReason || `Credit approved for ${order.customerName}`, status: order.holdReason ? 'HOLD' : 'ordered', at: order.orderedAt, active: activeRef === order.poNo });
    for (const po of order.linkedPos || []) {
      refs.add(po.pr_no); refs.add(po.po_no); if (po.hgrn_no) refs.add(po.hgrn_no);
      chain.push({ stage: '04b · Supply PR → SPO', refNo: po.po_no, printableType: po.kind === 'replenish' ? 'rpo' : 'spo', title: `${po.pr_no || 'PR'} → ${po.po_no} (${po.supplier_name})`, detail: po.trigger_detail || `Back-to-back shortfall`, status: po.status, at: po.created_at, active: activeRef === po.po_no || activeRef === po.pr_no });
      if (po.hgrn_no) chain.push({ stage: '04c · Hub GRN (QC)', refNo: po.hgrn_no, printableType: 'hgrn', title: `Hub Receipt ${po.hgrn_no}`, detail: `Match: ${po.match_status}`, status: po.match_status, at: po.received_at, active: activeRef === po.hgrn_no });
      const aps = plainAll(sqlite.prepare('SELECT * FROM ap_bills WHERE po_no = ?').all(po.po_no));
      for (const ap of aps) {
        refs.add(ap.ap_no);
        chain.push({ stage: '04d · Vendor AP Bill', refNo: ap.ap_no, printableType: 'ap', title: `AP ${ap.ap_no} (${moneyLabel(ap.grand_total)})`, detail: `Vendor INV ${ap.vendor_inv_no}`, status: ap.status, at: ap.issue_date, active: activeRef === ap.ap_no });
        for (const pv of plainAll(sqlite.prepare("SELECT * FROM treasury_payments WHERE kind = 'PV' AND ref_no = ?").all(ap.ap_no))) {
          refs.add(pv.no);
          chain.push({ stage: '04e · Supplier PV', refNo: pv.no, printableType: 'pv', title: `Payment ${pv.no} (${moneyLabel(pv.net_amount)})`, detail: pv.method, status: pv.cheque_status, at: pv.created_at, active: activeRef === pv.no });
        }
      }
    }
    if (order.invNo) chain.push({ stage: '05 · Tax Invoice', refNo: order.invNo, printableType: 'inv', title: `INV ${order.invNo} (${moneyLabel(order.grandTotal)})`, detail: `Due ${order.paymentTerms}`, status: 'invoiced', at: order.invoicedAt, active: activeRef === order.invNo });
    if (order.bnNo) chain.push({ stage: '05b · Billing Note', refNo: order.bnNo, printableType: 'bn', title: `Billing Note ${order.bnNo}`, detail: 'Grouped customer billing statement', status: 'billed', at: order.invoicedAt, active: activeRef === order.bnNo });
    if (order.doNo) {
      const stop = order.deliveryStop;
      if (stop?.route_no) refs.add(stop.route_no);
      chain.push({ stage: '06 · Delivery (DO/TMS)', refNo: order.doNo, printableType: 'do', title: `${order.doNo}${stop?.route_no ? ` · ${stop.route_no}` : ''}`, detail: stop ? `Attempt #${stop.attempt} · ${stop.status}${stop.fail_reason ? ` (${stop.fail_reason})` : ''}` : order.carrier, status: stop?.status || 'shipped', at: order.shippedAt, active: activeRef === order.doNo || activeRef === stop?.route_no });
    }
    if (order.grnNo) chain.push({ stage: '07 · Customer GRN', refNo: order.grnNo, printableType: 'grn', title: `GRN ${order.grnNo} (POD Confirmed)`, detail: order.deliveryStop?.pod_receiver ? `Signed by ${order.deliveryStop.pod_receiver}` : 'Stock received by customer', status: 'received', at: order.receivedAt, active: activeRef === order.grnNo });
    for (const cn of order.cnDns || []) {
      refs.add(cn.no);
      chain.push({ stage: `07b · ${cn.kind}`, refNo: cn.no, printableType: cn.kind.toLowerCase(), title: `${cn.kind} ${cn.no} (${moneyLabel(cn.grand_total)})`, detail: cn.reason, status: 'posted', at: cn.created_at, active: activeRef === cn.no });
    }
    for (const rc of order.receipts || []) {
      refs.add(rc.no);
      if (rc.wht_cert_no) refs.add(rc.wht_cert_no);
      chain.push({ stage: '08 · Receipt (RC)', refNo: rc.no, printableType: 'rc', title: `${rc.no} · ${rc.method} (${moneyLabel(rc.net_amount)})`, detail: rc.wht_cert_no ? `WHT ${rc.wht_rate}%: ${rc.wht_cert_no} (${moneyLabel(rc.wht_amount)})` : (rc.cheque_no || rc.ref_code || 'Cleared'), status: rc.cheque_status, at: rc.created_at, active: activeRef === rc.no || activeRef === rc.wht_cert_no });
    }
    for (const t of order.tickets || []) {
      refs.add(t.ticket_no);
      chain.push({ stage: '09 · After-Sales SRV', refNo: t.ticket_no, printableType: null, title: `${t.type} · ${t.ticket_no}`, detail: t.summary, status: t.status, at: t.created_at, active: activeRef === t.ticket_no });
    }
    return { chain, refs };
  }

  function buildPoLineageChain(po, activeRef) {
    const chain = [];
    const refs = new Set([po.pr_no, po.po_no, po.hgrn_no, po.linked_order_id].filter(Boolean));
    chain.push({ stage: '01 · Purchase Requisition', refNo: po.pr_no || po.po_no, printableType: 'pr', title: `${po.pr_no || 'PR'} (${po.trigger_source || po.kind})`, detail: po.trigger_detail || 'Inventory replenishment trigger', status: 'approved', at: po.created_at, active: activeRef === po.pr_no });
    if (po.linked_order_id) {
      chain.push({ stage: '01b · Triggering Order', refNo: po.linked_order_id, printableType: 'rfq', title: `Sales Order ${po.linked_order_id}`, detail: 'Back-to-back customer demand shortfall', status: 'linked', at: po.created_at, active: activeRef === po.linked_order_id });
    }
    chain.push({ stage: '02 · Supplier PO', refNo: po.po_no, printableType: po.kind === 'replenish' ? 'rpo' : 'spo', title: `${po.po_no} → ${po.supplier_name}`, detail: `Total ${moneyLabel(po.grand_total)} · ETA ${po.eta_date}`, status: po.status, at: po.created_at, active: activeRef === po.po_no });
    if (po.hgrn_no) {
      chain.push({ stage: '03 · Hub GRN & QC', refNo: po.hgrn_no, printableType: 'hgrn', title: `HGRN ${po.hgrn_no}`, detail: `Vendor tracking ${po.tracking_no || '-'} · GRNI 2112 accrued`, status: po.status, at: po.received_at, active: activeRef === po.hgrn_no });
      const claims = plainAll(sqlite.prepare('SELECT * FROM service_tickets WHERE ref_doc_no = ?').all(po.hgrn_no));
      for (const t of claims) {
        refs.add(t.ticket_no);
        chain.push({ stage: '03b · QC Vendor Claim', refNo: t.ticket_no, printableType: null, title: `${t.ticket_no} (${t.type})`, detail: t.summary, status: t.status, at: t.created_at, active: activeRef === t.ticket_no });
      }
    }
    const aps = plainAll(sqlite.prepare('SELECT * FROM ap_bills WHERE po_no = ? ORDER BY issue_date ASC').all(po.po_no));
    for (const ap of aps) {
      refs.add(ap.ap_no);
      chain.push({ stage: '04 · 3-Way Match AP', refNo: ap.ap_no, printableType: 'ap', title: `AP ${ap.ap_no} (${moneyLabel(ap.grand_total)})`, detail: `Vendor INV ${ap.vendor_inv_no} · Cleared GRNI 2112 → 2110`, status: ap.status, at: ap.issue_date, active: activeRef === ap.ap_no });
      for (const pv of plainAll(sqlite.prepare("SELECT * FROM treasury_payments WHERE kind = 'PV' AND ref_no = ?").all(ap.ap_no))) {
        refs.add(pv.no);
        if (pv.wht_cert_no) refs.add(pv.wht_cert_no);
        chain.push({ stage: '05 · Payment Voucher (PV)', refNo: pv.no, printableType: 'pv', title: `PV ${pv.no} (${moneyLabel(pv.net_amount)})`, detail: `${pv.method}${pv.wht_cert_no ? ` · ${pv.wht_cert_no}` : ''}`, status: pv.cheque_status, at: pv.created_at, active: activeRef === pv.no || activeRef === pv.wht_cert_no });
      }
    }
    if (po.match_status === 'variance_hold') {
      chain.push({ stage: '04 · 3-Way Hold', refNo: po.po_no, printableType: null, title: 'Variance Hold (>0.5% tolerance)', detail: po.match_note, status: 'variance_hold', at: po.updated_at, active: false });
    }
    return { chain, refs };
  }

  function moneyLabel(v) {
    return `฿${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function fetchJournalsAndMovements(refSet) {
    const refs = [...refSet].filter(Boolean);
    if (!refs.length) return { journals: [], movements: [] };
    const ph = refs.map(() => '?').join(',');
    const journals = plainAll(sqlite.prepare(`SELECT * FROM gl_journals WHERE ref_no IN (${ph}) ORDER BY created_at ASC, rowid ASC`).all(...refs)).map((j) => ({
      ...j,
      lines: plainAll(sqlite.prepare('SELECT * FROM gl_journal_lines WHERE jrn_no = ?').all(j.jrn_no)),
    }));
    const movements = plainAll(sqlite.prepare(`SELECT * FROM stock_movements WHERE ref_no IN (${ph}) ORDER BY created_at ASC, rowid ASC`).all(...refs));
    return { journals, movements };
  }

  function getDocumentLineage(rawRef) {
    const ref = String(rawRef || '').trim();
    if (!ref) throw new Error('Document reference required');

    // 1) Opening Balance Voucher
    if (ref.startsWith('OB-')) {
      const { journals, movements } = fetchJournalsAndMovements(new Set([ref]));
      return {
        ok: true,
        refNo: ref,
        docType: 'ob',
        printableType: 'ob',
        title: `Opening Balance Voucher · ${ref}`,
        subtitle: 'Initial paid-in capital, bank deposit & hub warehouse inventory opening balances',
        status: 'posted',
        createdAt: journals[0]?.created_at || null,
        chain: [
          { stage: '01 · Opening Capital & Stock', refNo: ref, printableType: 'ob', title: ref, detail: `${movements.length} SKU opening movement(s) → reconciled to GL 1140`, status: 'posted', at: journals[0]?.created_at, active: true },
        ],
        journals,
        movements,
      };
    }

    // 2) Sales Order match across any sales ref
    const directOrder = plain(
      sqlite
        .prepare('SELECT id FROM sales_orders WHERE id = ? OR qt_no = ? OR po_no = ? OR inv_no = ? OR do_no = ? OR grn_no = ? OR origin_ref = ? LIMIT 1')
        .get(ref, ref, ref, ref, ref, ref, ref),
    );
    if (directOrder) {
      const order = getOrderFull(directOrder.id);
      const { chain, refs } = buildOrderLineageChain(order, ref);
      const { journals, movements } = fetchJournalsAndMovements(refs);
      return { ok: true, refNo: ref, docType: 'order', printableType: ref === order.invNo ? 'inv' : ref === order.qtNo ? 'qt' : ref === order.doNo ? 'do' : ref === order.grnNo ? 'grn' : 'rfq', title: `${ref} · ${order.customerName}`, subtitle: `Sales Order ${order.id} · Origin: ${order.originRef || order.source}`, status: order.status, orderId: order.id, chain, journals, movements };
    }

    // 3) Print Event (without auto-created order yet)
    const ev = plain(sqlite.prepare('SELECT * FROM print_events WHERE event_id = ?').get(ref));
    if (ev) {
      return {
        ok: true, refNo: ref, docType: 'event', printableType: null,
        title: `Print Telemetry Event · ${ev.event_id}`,
        subtitle: `${ev.customer_name} · ${ev.printer_model} (${ev.dpi} DPI)`,
        status: ev.status, createdAt: ev.created_at,
        chain: [{ stage: '01 · activeLABEL Telemetry', refNo: ev.event_id, printableType: null, title: `${ev.width_mm}×${ev.height_mm} mm (${ev.media_type})`, detail: `${ev.copies.toLocaleString()} copies printed (allowlisted metadata only)`, status: ev.status, at: ev.created_at, active: true }],
        journals: [], movements: [],
      };
    }

    // 4) Billing Note
    const bn = plain(sqlite.prepare('SELECT * FROM billing_notes WHERE bn_no = ?').get(ref));
    if (bn) {
      const invNos = JSON.parse(bn.inv_nos_json || '[]');
      const refs = new Set([ref, ...invNos]);
      const chain = [{ stage: 'Billing Note (BN)', refNo: bn.bn_no, printableType: 'bn', title: `${bn.bn_no} (${moneyLabel(bn.total_amount)})`, detail: `${bn.customer_name} · ${invNos.length} invoice(s)`, status: bn.status, at: bn.issue_date, active: true }];
      for (const invNo of invNos) {
        const ar = plain(sqlite.prepare('SELECT * FROM ar_invoices WHERE inv_no = ?').get(invNo));
        if (ar) {
          refs.add(ar.order_id);
          chain.push({ stage: 'Bundled Invoice', refNo: invNo, printableType: 'inv', title: `${invNo} (${moneyLabel(ar.grand_total)})`, detail: `Order ${ar.order_id} · Bal ${moneyLabel(ar.balance_due)}`, status: ar.status, at: ar.issue_date, active: false });
        }
      }
      const { journals, movements } = fetchJournalsAndMovements(refs);
      return { ok: true, refNo: ref, docType: 'bn', printableType: 'bn', title: `Billing Note · ${bn.bn_no}`, subtitle: bn.customer_name, status: bn.status, chain, journals, movements };
    }

    // 5) Purchase Order / PR / HGRN
    const poRow = plain(sqlite.prepare('SELECT po_no FROM purchase_orders WHERE po_no = ? OR pr_no = ? OR hgrn_no = ? LIMIT 1').get(ref, ref, ref));
    if (poRow) {
      const po = getPurchaseOrderFull(poRow.po_no);
      const { chain, refs } = buildPoLineageChain(po, ref);
      const { journals, movements } = fetchJournalsAndMovements(refs);
      return { ok: true, refNo: ref, docType: 'po', printableType: ref === po.hgrn_no ? 'hgrn' : ref === po.pr_no ? 'pr' : (po.kind === 'replenish' ? 'rpo' : 'spo'), title: `${ref} · ${po.supplier_name}`, subtitle: `${po.pr_no} → ${po.po_no} · ${po.trigger_source}`, status: po.status, poNo: po.po_no, chain, journals, movements };
    }

    // 6) AP Bill
    const ap = plain(sqlite.prepare('SELECT * FROM ap_bills WHERE ap_no = ?').get(ref));
    if (ap) {
      const po = getPurchaseOrderFull(ap.po_no);
      if (po) {
        const { chain, refs } = buildPoLineageChain(po, ref);
        const { journals, movements } = fetchJournalsAndMovements(refs);
        return { ok: true, refNo: ref, docType: 'ap', printableType: 'ap', title: `AP Bill · ${ap.ap_no}`, subtitle: `${ap.supplier_name} · ${ap.vendor_inv_no}`, status: ap.status, poNo: ap.po_no, chain, journals, movements };
      }
    }

    // 7) Treasury Payment / WHT / Cheque
    const pmt = plain(sqlite.prepare('SELECT * FROM treasury_payments WHERE no = ? OR wht_cert_no = ? OR cheque_no = ? LIMIT 1').get(ref, ref, ref));
    if (pmt) {
      if (pmt.kind === 'RC') {
        const ar = plain(sqlite.prepare('SELECT order_id FROM ar_invoices WHERE inv_no = ?').get(pmt.ref_no));
        if (ar) return getDocumentLineage(ar.order_id);
      } else {
        return getDocumentLineage(pmt.ref_no);
      }
    }

    // 8) Delivery Route
    const stop = plain(sqlite.prepare('SELECT order_id FROM delivery_stops WHERE route_no = ? LIMIT 1').get(ref));
    if (stop) return getDocumentLineage(stop.order_id);

    // 9) Credit/Debit Note
    const cn = plain(sqlite.prepare('SELECT order_id FROM credit_debit_notes WHERE no = ?').get(ref));
    if (cn) return getDocumentLineage(cn.order_id);

    // 9b) Service Invoice (ar_invoices where order_id starts with SRV-)
    const srvInv = plain(sqlite.prepare("SELECT order_id FROM ar_invoices WHERE inv_no = ? AND order_id LIKE 'SRV-%' LIMIT 1").get(ref));
    if (srvInv) return getDocumentLineage(srvInv.order_id);

    // 10) Service Ticket / FSM Case
    const srv = getServiceCaseFull(ref);
    if (srv) {
      const refs = new Set([srv.ticket_no, srv.service_inv_no, srv.resolution_doc_no, srv.ref_doc_no, srv.order_id].filter(Boolean));
      const chain = [];
      if (srv.ref_doc_no && srv.ref_doc_no !== srv.ticket_no) {
        chain.push({ stage: '01 · Origin Reference', refNo: srv.ref_doc_no, printableType: null, title: srv.device_id ? `Device ${srv.device_id}` : srv.ref_doc_no, detail: srv.order_id ? `Linked Order ${srv.order_id}` : 'Triggering source', status: 'origin', at: srv.created_at, active: false });
      }
      chain.push({ stage: '02 · Service Case (SRV)', refNo: srv.ticket_no, printableType: 'srv', title: `${srv.type} (${srv.priority})`, detail: `${srv.assigned_tech || 'Unassigned'} · ${srv.visit_mode} · ${srv.summary}`, status: srv.status, at: srv.created_at, active: ref === srv.ticket_no });
      for (const p of srv.parts || []) {
        chain.push({ stage: '03 · Spare Part Issued', refNo: srv.ticket_no, printableType: null, title: `${p.sku} × ${p.qty} (${p.billable ? 'Billable' : 'Warranty'})`, detail: `${p.item_name} · Cost ${moneyLabel(p.qty * p.unit_cost)}`, status: 'issued', at: p.created_at, active: false });
      }
      if (srv.service_inv_no) {
        const ar = plain(sqlite.prepare('SELECT * FROM ar_invoices WHERE inv_no = ?').get(srv.service_inv_no));
        chain.push({ stage: '04 · Service Tax Invoice', refNo: srv.service_inv_no, printableType: 'inv', title: `INV ${srv.service_inv_no} (${moneyLabel(ar?.grand_total || 0)})`, detail: 'Service & Repair Revenue (GL 4120)', status: ar?.status || 'unbilled', at: ar?.issue_date, active: ref === srv.service_inv_no });
        for (const rc of plainAll(sqlite.prepare("SELECT * FROM treasury_payments WHERE kind = 'RC' AND ref_no = ?").all(srv.service_inv_no))) {
          refs.add(rc.no);
          chain.push({ stage: '05 · Receipt (RC)', refNo: rc.no, printableType: 'rc', title: `${rc.no} (${moneyLabel(rc.net_amount)})`, detail: rc.method, status: rc.cheque_status, at: rc.created_at, active: ref === rc.no });
        }
      }
      if (srv.resolution_doc_no) {
        chain.push({ stage: '04b · Resolution Doc', refNo: srv.resolution_doc_no, printableType: srv.resolution_doc_no.startsWith('CN') ? 'cn' : null, title: srv.resolution_doc_no, detail: `RMA Action: ${srv.rma_action}`, status: 'posted', at: srv.resolved_at, active: false });
      }
      const { journals, movements } = fetchJournalsAndMovements(refs);
      return {
        ok: true, refNo: ref, docType: 'srv', printableType: ref === srv.service_inv_no ? 'inv' : 'srv',
        title: `Service Case · ${srv.ticket_no}`, subtitle: `${srv.type} · ${srv.customer_name}${srv.device_id ? ` · ${srv.device_id}` : ''}`, status: srv.status,
        orderId: srv.order_id && sqlite.prepare('SELECT id FROM sales_orders WHERE id = ?').get(srv.order_id) ? srv.order_id : null,
        ticketNo: srv.ticket_no,
        chain, journals, movements,
      };
    }

    // 11) GL Journal or generic movement ref
    const jrn = plain(sqlite.prepare('SELECT * FROM gl_journals WHERE jrn_no = ? OR ref_no = ? LIMIT 1').get(ref, ref));
    if (jrn) {
      if (jrn.ref_no && jrn.ref_no !== ref) {
        try { return getDocumentLineage(jrn.ref_no); } catch {}
      }
      const { journals, movements } = fetchJournalsAndMovements(new Set([jrn.ref_no]));
      return {
        ok: true, refNo: ref, docType: 'journal', printableType: null,
        title: `GL Entry · ${jrn.jrn_no}`, subtitle: jrn.memo, status: 'posted',
        chain: [{ stage: jrn.source_module, refNo: jrn.ref_no, printableType: null, title: jrn.jrn_no, detail: jrn.memo, status: 'posted', at: jrn.created_at, active: true }],
        journals, movements,
      };
    }

    const movs = plainAll(sqlite.prepare('SELECT * FROM stock_movements WHERE ref_no = ?').all(ref));
    return {
      ok: true, refNo: ref, docType: 'ref', printableType: null,
      title: `Document Reference · ${ref}`, subtitle: 'No further downstream links recorded', status: 'info',
      chain: [{ stage: 'Reference', refNo: ref, printableType: null, title: ref, detail: `${movs.length} stock movement(s)`, status: 'info', active: true }],
      journals: [], movements: movs,
    };
  }

  function getBootstrapSnapshot(customerId = 'all') {
    const ts = nowSec();
    const isScoped = customerId && customerId !== 'all';
    const orderData = queryOrders({ customerId, pageSize: 100 });
    const scopedOrderIds = new Set(orderData.rfqs.map((o) => o.id));
    const scopedDoNos = new Set(orderData.rfqs.map((o) => o.doNo).filter(Boolean));
    const allOrdersById = new Map(plainAll(sqlite.prepare('SELECT id, po_no, inv_no, do_no, grn_no, bn_no FROM sales_orders').all()).map((o) => [o.id, o]));
    const allPosByNo = new Map(plainAll(sqlite.prepare('SELECT po_no, pr_no, trigger_source, trigger_detail, linked_order_id FROM purchase_orders').all()).map((p) => [p.po_no, p]));
    const allPayments = plainAll(sqlite.prepare('SELECT * FROM treasury_payments ORDER BY created_at DESC LIMIT 150').all());

    const purchaseOrders = plainAll(sqlite.prepare('SELECT * FROM purchase_orders ORDER BY created_at DESC').all())
      .filter((po) => !isScoped || (po.linked_order_id && scopedOrderIds.has(po.linked_order_id)))
      .map((po) => ({
        ...po,
        lines: plainAll(sqlite.prepare('SELECT * FROM purchase_order_lines WHERE po_no = ?').all(po.po_no)),
      }));
    const products = plainAll(sqlite.prepare('SELECT * FROM products ORDER BY sku ASC').all()).map((p) => ({
      ...p,
      available: Math.max(0, p.on_hand - p.reserved),
      stockValue: r2(p.on_hand * p.avg_cost),
      isLow: p.category !== 'PRINTHEAD' && Math.max(0, p.on_hand - p.reserved) <= p.reorder_point,
    }));
    const customers = plainAll(sqlite.prepare('SELECT * FROM customers ORDER BY name ASC').all()).map((c) => getCustomerCreditSummary(c.id));
    const suppliers = plainAll(sqlite.prepare('SELECT * FROM suppliers ORDER BY name ASC').all()).map((s) => ({
      ...s,
      onTimePct: s.total_po_count > 0 ? Math.round((s.on_time_count / s.total_po_count) * 100) : 100,
      qcPassPct: s.qc_total_qty > 0 ? Math.round((s.qc_pass_qty / s.qc_total_qty) * 100) : 100,
    }));
    const fleet = plainAll(sqlite.prepare('SELECT * FROM fleet_drivers ORDER BY zone ASC').all());
    const coa = plainAll(sqlite.prepare('SELECT * FROM gl_accounts ORDER BY code ASC').all());
    const periods = plainAll(sqlite.prepare('SELECT * FROM accounting_periods ORDER BY ym DESC').all());
    const stockMovements = plainAll(sqlite.prepare('SELECT * FROM stock_movements ORDER BY created_at DESC, rowid DESC LIMIT 80').all());
    const routes = plainAll(sqlite.prepare('SELECT * FROM delivery_routes ORDER BY created_at DESC').all())
      .map((r) => ({
        ...r,
        stops: plainAll(sqlite.prepare('SELECT * FROM delivery_stops WHERE route_no = ? ORDER BY seq_no ASC').all(r.route_no))
          .filter((st) => !isScoped || st.customer_id === customerId)
          .map((st) => {
            const ord = allOrdersById.get(st.order_id);
            return { ...st, po_no: ord?.po_no || '', inv_no: ord?.inv_no || '', grn_no: ord?.grn_no || '' };
          }),
      }))
      .filter((r) => !isScoped || r.stops.length > 0);
    const aging = { Current: 0, '1-30d': 0, '31-60d': 0, '61-90d': 0, '90+d': 0 };
    const arInvoices = plainAll(sqlite.prepare('SELECT * FROM ar_invoices ORDER BY issue_date DESC').all())
      .filter((a) => !isScoped || a.customer_id === customerId)
      .map((a) => {
        const b = agingBucket(a.due_date, a.balance_due, ts);
        if (b in aging) aging[b] = r2(aging[b] + a.balance_due);
        const ord = allOrdersById.get(a.order_id);
        const receipts = allPayments.filter((p) => p.kind === 'RC' && p.ref_no === a.inv_no);
        return { ...a, agingBucket: b, po_no: ord?.po_no || '', do_no: ord?.do_no || '', grn_no: ord?.grn_no || '', receipts };
      });
    const billingNotes = plainAll(sqlite.prepare('SELECT * FROM billing_notes ORDER BY issue_date DESC').all())
      .filter((b) => !isScoped || b.customer_id === customerId)
      .map((b) => {
        const invNos = JSON.parse(b.inv_nos_json || '[]');
        const openBal = r2(arInvoices.filter((a) => invNos.includes(a.inv_no)).reduce((s, a) => s + Number(a.balance_due || 0), 0));
        return { ...b, invNos, openBalance: openBal };
      });
    const apBills = plainAll(sqlite.prepare('SELECT * FROM ap_bills ORDER BY issue_date DESC').all()).map((b) => {
      const po = allPosByNo.get(b.po_no);
      const pvs = allPayments.filter((p) => p.kind === 'PV' && p.ref_no === b.ap_no);
      return { ...b, pr_no: po?.pr_no || '', trigger_source: po?.trigger_source || '', trigger_detail: po?.trigger_detail || '', linked_order_id: po?.linked_order_id || '', pvs };
    });
    const payments = allPayments.filter((p) => !isScoped || (p.kind === 'RC' && p.party_id === customerId));
    const creditDebitNotes = plainAll(sqlite.prepare('SELECT * FROM credit_debit_notes ORDER BY created_at DESC').all())
      .filter((n) => !isScoped || n.customer_id === customerId);
    const journals = plainAll(sqlite.prepare('SELECT * FROM gl_journals ORDER BY created_at DESC, rowid DESC LIMIT 60').all()).map((j) => ({
      ...j,
      lines: plainAll(sqlite.prepare('SELECT * FROM gl_journal_lines WHERE jrn_no = ?').all(j.jrn_no)),
    }));
    const serviceTickets = plainAll(sqlite.prepare('SELECT ticket_no FROM service_tickets ORDER BY created_at DESC').all())
      .map((r) => getServiceCaseFull(r.ticket_no))
      .filter((t) => t && (!isScoped || t.customer_id === customerId || (t.order_id && scopedOrderIds.has(t.order_id))));
    const forecasts = plainAll(sqlite.prepare('SELECT * FROM customer_stock_forecasts ORDER BY est_rolls_on_hand ASC').all())
      .filter((f) => !isScoped || f.customer_id === customerId)
      .map((f) => {
        const c = customers.find((x) => x.customerId === f.customer_id);
        const p = products.find((x) => x.sku === f.sku);
        const daysLeft = f.daily_burn_labels > 0 && p ? r2((f.est_rolls_on_hand * p.labels_per_roll) / f.daily_burn_labels) : null;
        return { ...f, customerName: c?.customerName || f.customer_id, productName: p?.name || f.sku, daysLeft };
      });
    const devices = plainAll(sqlite.prepare('SELECT * FROM printer_devices ORDER BY printed_meters_total DESC').all())
      .filter((d) => !isScoped || d.customer_id === customerId);
    const exceptions = plainAll(sqlite.prepare("SELECT * FROM exceptions_queue WHERE status = 'open' ORDER BY created_at DESC").all())
      .filter((e) => !isScoped || e.entity_id === customerId || scopedOrderIds.has(e.ref_no) || scopedDoNos.has(e.ref_no))
      .map((e) => ({
        ...e,
        payload: JSON.parse(e.payload_json || '{}'),
      }));
    const automationLogs = plainAll(sqlite.prepare('SELECT * FROM automation_logs ORDER BY id DESC LIMIT 40').all());
    const obRow = plain(sqlite.prepare("SELECT ref_no FROM gl_journals WHERE source_module = 'OPENING' ORDER BY created_at ASC LIMIT 1").get());

    const trialBalance = getTrialBalance();
    const incomeStatement = getIncomeStatement();
    const balanceSheet = getBalanceSheet();
    const vatWht = getVatAndWhtReport();
    const reconciliation = getSubledgerReconciliation();
    const printStats = getPrintStats(customerId);
    const automation = getAutomationConfig();

    const totalStockValue = r2(products.reduce((s, p) => s + p.stockValue, 0));
    const totalArOpen = r2(arInvoices.reduce((s, a) => s + a.balance_due, 0));
    const totalApOpen = r2(apBills.reduce((s, a) => s + a.balance_due, 0));
    const cashCollected = r2(payments.filter((p) => p.kind === 'RC').reduce((s, p) => s + p.net_amount, 0));
    const bankBalance = r2(balanceSheet.assets.find((a) => a.code === '1110')?.balance || 0);
    const pendingCheques = payments.filter((p) => p.kind === 'RC' && p.cheque_no && p.cheque_status === 'pending_clear').length;
    const outForDelivery = routes.reduce((s, r) => s + r.stops.filter((st) => st.status === 'out_for_delivery').length, 0);
    const deliveredStops = routes.reduce((s, r) => s + r.stops.filter((st) => st.status === 'delivered').length, 0);
    const retryStops = routes.reduce((s, r) => s + r.stops.filter((st) => st.status === 'rerouted' || (r.is_retry && st.status === 'out_for_delivery')).length, 0);
    const varianceHoldCount = purchaseOrders.filter((p) => p.match_status === 'variance_hold').length;
    const creditHoldCount = orderData.rfqs.filter((o) => !!o.holdReason).length;

    const sumOrdersByStatus = (st) => r2(orderData.rfqs.filter((o) => o.status === st).reduce((s, o) => s + Number(o.grandTotal || o.subtotal || 0), 0));
    const openPoValue = r2(purchaseOrders.filter((p) => !['received', 'qc_rejected'].includes(p.status) || p.match_status !== 'matched_ap').reduce((s, p) => s + Number(p.grand_total || 0), 0));
    const openStopsValue = r2(
      orderData.rfqs.filter((o) => o.status === 'shipped').reduce((s, o) => s + Number(o.grandTotal || 0), 0),
    );
    const lowStockCount = products.filter((p) => p.isLow).length;
    const openTickets = serviceTickets.filter((t) => t.status !== 'resolved').length;
    const stageMetrics = [
      { step: '01', name: 'Telemetry & RFQ', count: orderData.countsByStatus.rfq_requested, value: sumOrdersByStatus('rfq_requested'), sub: `${forecasts.length} forecasts`, target: 'service', health: orderData.countsByStatus.rfq_requested > 0 ? 'warn' : 'ok' },
      { step: '02', name: 'Tiered QT', count: orderData.countsByStatus.quoted, value: sumOrdersByStatus('quoted'), sub: 'VAT 7% ready', target: 'orders:quoted', health: 'ok' },
      { step: '03', name: 'PO & Credit Gate', count: orderData.countsByStatus.ordered + creditHoldCount, value: sumOrdersByStatus('ordered'), sub: `${creditHoldCount} credit hold`, target: 'orders:ordered', health: creditHoldCount > 0 ? 'alert' : 'ok' },
      { step: '04', name: 'SPO & 3-Way Match', count: purchaseOrders.filter((p) => !['received', 'qc_rejected'].includes(p.status) || p.match_status === 'variance_hold').length, value: openPoValue, sub: `${varianceHoldCount} variance hold`, target: 'procurement', health: varianceHoldCount > 0 ? 'alert' : 'ok' },
      { step: '05', name: 'INV, BN & TMS', count: outForDelivery, value: openStopsValue, sub: `${retryStops} retry route`, target: 'wms:tms', health: retryStops > 0 ? 'warn' : 'ok' },
      { step: '06', name: 'RC, PDC & WHT', count: pendingCheques, value: totalArOpen, sub: `${pendingCheques} pending PDC`, target: 'ar', health: pendingCheques > 0 ? 'warn' : 'ok' },
      { step: '07', name: 'RMA & Printhead PM', count: openTickets, value: null, sub: `${lowStockCount} low SKU`, target: 'service', health: openTickets > 0 || lowStockCount > 0 ? 'warn' : 'ok' },
    ];

    return {
      generatedAt: ts,
      openingDocNo: obRow?.ref_no || '',
      automation: { ...automation, logs: automationLogs },
      kpis: {
        pipelineValue: orderData.pipelineValueThb,
        totalOrders: orderData.countsByStatus.all,
        netSales: incomeStatement.netSales,
        grossProfit: incomeStatement.grossProfit,
        grossMarginPct: incomeStatement.grossMarginPct,
        netIncome: incomeStatement.netIncome,
        bankBalance,
        cashCollected,
        totalArOpen,
        totalApOpen,
        totalStockValue,
        lowStockCount,
        openSpoCount: purchaseOrders.filter((p) => !['received', 'qc_rejected'].includes(p.status)).length,
        varianceHoldCount,
        outForDelivery,
        deliveredStops,
        retryStops,
        pendingCheques,
        openTickets,
        openExceptions: exceptions.length,
        glBalanced: trialBalance.isBalanced && balanceSheet.isBalanced,
        subledgerReconciled: reconciliation.allReconciled,
      },
      stageMetrics,
      orderData,
      purchaseOrders,
      products,
      customers,
      suppliers,
      fleet,
      coa,
      periods,
      stockMovements,
      routes,
      aging,
      arInvoices,
      billingNotes,
      apBills,
      payments,
      creditDebitNotes,
      journals,
      serviceTickets,
      serviceTechs: SERVICE_TECHS,
      forecasts,
      devices,
      exceptions,
      financials: { trialBalance, incomeStatement, balanceSheet, vatWht, reconciliation },
      printStats,
      rawEvents: printStats.events,
    };
  }

  /* ---------------- 10. 1-CLICK LIVE SIMULATOR & EXCEPTION RESOLVER ---------------- */
  function resolveException(excId, ts = nowSec()) {
    const exc = plain(sqlite.prepare("SELECT * FROM exceptions_queue WHERE id = ? AND status = 'open'").get(excId));
    if (!exc) throw new Error('Exception not found or already resolved');
    const payload = JSON.parse(exc.payload_json || '{}');

    if (exc.category === 'CREDIT_HOLD') {
      return confirmCustomerPo(payload.orderId || exc.ref_no, { bypassCredit: true, actor: 'manager-override', ts });
    }
    if (exc.category === '3WAY_VARIANCE') {
      return matchVendorInvoice3Way(payload.poNo || exc.ref_no, { vendorInvNo: payload.vendorInvNo, vendorSubtotal: payload.vendorSubtotal, approveVariance: true, ts });
    }
    if (exc.category === 'RETRY_DELIVERY') {
      return recordDeliveryStopOutcome(payload.stopId || exc.ref_no, { status: 'delivered', podReceiver: 'Receiver (Signed)', ts });
    }
    if (exc.category === 'PENDING_CHEQUE') {
      return updateChequeStatus(payload.rcNo || exc.ref_no, 'cleared', ts);
    }
    if (exc.category === 'DELIVERY_ESCALATION' && payload.ticketNo) {
      sqlite.prepare("UPDATE service_tickets SET status = 'resolved', resolution = 'Rescheduled & confirmed with customer', resolved_at = ? WHERE ticket_no = ?").run(ts, payload.ticketNo);
      resolveExceptionsByRef('DELIVERY_ESCALATION', exc.ref_no, ts);
      return { ok: true };
    }

    sqlite.prepare("UPDATE exceptions_queue SET status = 'resolved', resolved_at = ? WHERE id = ?").run(ts, excId);
    return { ok: true };
  }

  function simulateScenario(scenario) {
    const ts = nowSec();
    if (scenario === 'telemetry_depletion') {
      return ingestPrintEvents([
        {
          eventId: `sim-tel-${crypto.randomUUID().slice(0, 8)}`,
          customerId: 'siam-apparel',
          customerName: 'Siam Apparel Co.',
          deviceId: 'dev-bkk-01',
          widthMm: 50,
          heightMm: 25,
          gapMm: 2,
          copies: 5500,
          dpi: 203,
          mediaType: 'direct_thermal',
          printerModel: 'Zebra ZD421',
          status: 'printed',
          createdAt: ts,
        },
      ]);
    }
    if (scenario === 'multiline_order') {
      const ord = createSalesOrder({
        customerId: 'siam-apparel',
        lines: [
          { sku: 'LBL-50x25-DT', qty: 15 },
          { sku: 'RBN-WAX-110x300', qty: 8 },
        ],
        source: 'simulator_zero_touch',
        note: 'Simulated multi-line combo order',
        autoAdvance: true,
      });
      return { ok: true, order: ord };
    }
    if (scenario === 'qr_payment') {
      const ar = plain(sqlite.prepare("SELECT * FROM ar_invoices WHERE balance_due > 0.01 ORDER BY issue_date ASC LIMIT 1").get());
      if (!ar) return { ok: false, error: 'No open AR invoice to pay' };
      const res = recordCustomerReceipt({ invNo: ar.inv_no, amount: ar.balance_due, method: 'PromptPay QR Webhook', whtRate: 3, bankName: 'KBANK-QR', refCode: `QR-${String(Date.now()).slice(-6)}`, ts });
      logAuto('autoPaymentReceipt', res.receipt.no, 'executed', `Webhook reconciled ฿${res.receipt.net_amount.toLocaleString()} + WHT ฿${res.receipt.wht_amount.toLocaleString()}`, ts);
      return res;
    }
    if (scenario === '3way_variance') {
      const po = tx(() => {
        const created = createPurchaseOrderInternal({
          kind: 'replenish',
          supplierId: 'sup-thai-pack',
          lines: [{ sku: 'LBL-100x150-DT', qty: 10, unitCost: 155 }],
          ts,
        });
        shipPurchaseOrder(created.po_no, { ts });
        receivePurchaseOrderQc(created.po_no, { defaultQc: 'pass', ts });
        return matchVendorInvoice3Way(created.po_no, { vendorSubtotal: 1720, ts }); // +11% variance -> holds!
      });
      return po;
    }
    if (scenario === 'rma_cn') {
      const ord = plain(sqlite.prepare("SELECT id FROM sales_orders WHERE inv_no IS NOT NULL AND status = 'received' LIMIT 1").get());
      if (!ord) return { ok: false, error: 'No invoiced delivered order for RMA' };
      const line = plain(sqlite.prepare('SELECT sku FROM sales_order_lines WHERE order_id = ? LIMIT 1').get(ord.id));
      return processRmaClaim({ orderId: ord.id, sku: line.sku, qty: 2, reason: 'Adhesive edge lifting (batch defect)', action: 'CN', ts });
    }
    throw new Error(`Unknown scenario: ${scenario}`);
  }

  /* ---------------- 11. REALISTIC BALANCED INITIAL SEED ---------------- */
  function seedInitialErpData() {
    const existing = sqlite.prepare('SELECT COUNT(*) AS cnt FROM customers').get();
    if ((existing?.cnt || 0) > 0) return;

    const ts = nowSec();
    tx(() => {
      // Customers
      const custSeed = [
        ['siam-apparel', 'Siam Apparel Co.', '0105561001234', 'BKK-Central', 'Sukhumvit 62, Bangkok', 'ap@siamapparel.co.th', 150000, 30, 0, 'VIP', 1],
        ['thaipack-logistics', 'ThaiPack Logistics', '0105562004567', 'CNX-North', 'Nimman Rd, Chiang Mai', 'fin@thaipack.co.th', 85000, 30, 0, 'STANDARD', 0],
        ['eastern-rfid', 'Eastern RFID Mfg.', '0205563007891', 'EEC-Rayong', 'Amata City, Rayong', 'acc@easternrfid.com', 200000, 45, 0, 'ENTERPRISE', 1],
        ['metro-coldchain', 'Metro ColdChain Foods', '0105564009912', 'BKK-East', 'Bangna-Trad Km.18, Samut Prakan', 'buy@metrocold.co.th', 45000, 15, 0, 'STANDARD', 0],
      ];
      const insCust = sqlite.prepare('INSERT INTO customers (id, name, tax_id, zone, address, email, credit_limit, terms_days, credit_hold, tier, auto_accept_qt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      for (const c of custSeed) insCust.run(...c, ts - 86400 * 60);

      // Suppliers
      const supSeed = [
        ['sup-siam-factory', 'Siam Label Factory Co.', '0105559001122', 3, 30, 14, 15, 980, 995],
        ['sup-thai-pack', 'Thai Packaging Supply', '0105558003344', 2, 30, 9, 10, 490, 500],
        ['sup-thai-rfid', 'Thai RFID Supply Ltd.', '0205560005566', 4, 45, 6, 7, 295, 300],
      ];
      const insSup = sqlite.prepare('INSERT INTO suppliers (id, name, tax_id, lead_time_days, terms_days, on_time_count, total_po_count, qc_pass_qty, qc_total_qty, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      for (const s of supSeed) insSup.run(...s, ts - 86400 * 90);

      // Products (multi-spec + tiered pricing; LBL-40x22-TT & RFID-UHF-70x25 sit just below ROP to causally trigger Auto-RPO & SPO)
      const prodSeed = [
        ['LBL-50x25-DT', 'Direct Thermal 50×25 mm (2,000/roll)', 'LABEL', 50, 25, 2000, 'rolls', 'sup-siam-factory', 118, 165, 10, 158, 30, 149, 40, 80, 160, 0, 0, 118],
        ['LBL-100x150-DT', 'Shipping Thermal 100×150 mm (500/roll)', 'LABEL', 100, 150, 500, 'rolls', 'sup-thai-pack', 155, 210, 10, 200, 30, 190, 35, 60, 120, 0, 0, 155],
        ['LBL-40x22-TT', 'Thermal Transfer 40×22 mm (3-across)', 'LABEL', 40, 22, 3000, 'rolls', 'sup-siam-factory', 105, 140, 15, 134, 40, 126, 45, 80, 42, 0, 0, 105],
        ['RBN-WAX-110x300', 'Wax-Resin Ribbon 110 mm × 300 m', 'RIBBON', 110, 300, 1, 'rolls', 'sup-siam-factory', 132, 185, 10, 178, 25, 168, 25, 50, 85, 0, 0, 132],
        ['RFID-UHF-70x25', 'RAIN UHF Inlay Label 70×25 mm (M730)', 'RFID', 70, 25, 500, 'rolls', 'sup-thai-rfid', 1080, 1450, 5, 1390, 15, 1320, 15, 30, 14, 0, 0, 1080],
        ['PH-203DPI-STD', 'Thermal Printhead 203 DPI Replacement', 'PRINTHEAD', 108, 108, 1, 'pcs', 'sup-thai-rfid', 4200, 6500, 2, 6200, 5, 5800, 2, 5, 6, 0, 0, 4200],
      ];
      const insProd = sqlite.prepare(
        `INSERT INTO products (sku, name, category, width_mm, height_mm, labels_per_roll, unit, supplier_id, std_cost, base_price, tier1_qty, tier1_price, tier2_qty, tier2_price, reorder_point, reorder_qty, on_hand, reserved, quarantine, avg_cost)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const p of prodSeed) insProd.run(...p);

      // Fleet
      const fleetSeed = [
        ['drv-bkk-c', 'BKK-Central', 'Somchai K.', '1กข-4521', 250],
        ['drv-bkk-e', 'BKK-East', 'Prasert M.', '2ฒณ-8812', 300],
        ['drv-cnx', 'CNX-North', 'Niran P.', 'ผก-3310', 180],
        ['drv-eec', 'EEC-Rayong', 'Wichai T.', 'บฉ-9904', 400],
      ];
      const insFleet = sqlite.prepare('INSERT INTO fleet_drivers (id, zone, driver_name, vehicle_plate, capacity_rolls, active) VALUES (?, ?, ?, ?, ?, 1)');
      for (const f of fleetSeed) insFleet.run(...f);

      // Step A: Opening Balance Voucher (OB) — writes OPENING stock_movements for ALL 6 SKUs so ∑ movements === on_hand!
      const obTs = ts - 86400 * 30;
      const obNo = nextDocNo('OB', obTs);
      for (const p of prodSeed) {
        addMovement({ sku: p[0], lotNo: `OPEN-${ymFromSec(obTs)}`, movementType: 'OPENING', bucket: 'ON_HAND', qtyDelta: p[16], unitCost: p[19], refNo: obNo, note: `Opening balance (${obNo})`, ts: obTs });
      }
      const openingInvVal = r2(prodSeed.reduce((s, p) => s + p[16] * p[19], 0));
      const openingBank = 500000;
      postJournal({
        refNo: obNo,
        sourceModule: 'OPENING',
        memo: `Opening Capital, Bank Deposit & Hub Inventory (${prodSeed.length} SKUs)`,
        lines: [
          { accountCode: '1110', dr: openingBank, cr: 0 },
          { accountCode: '1140', dr: openingInvVal, cr: 0 },
          { accountCode: '3100', dr: 0, cr: r2(openingBank + openingInvVal) },
        ],
        ts: obTs,
      });

      // Step B: Telemetry Events (4 baseline + 1 real depletion trigger for Siam Apparel LBL-40x22-TT -> auto-creates RFQ & QT!)
      ingestPrintEvents([
        { eventId: 'EV-202612-0001', customerId: 'siam-apparel', customerName: 'Siam Apparel Co.', deviceId: 'dev-bkk-01', widthMm: 50, heightMm: 25, gapMm: 2, copies: 4800, dpi: 203, mediaType: 'direct_thermal', printerModel: 'Zebra ZD421', status: 'printed', createdAt: ts - 86400 * 3 },
        { eventId: 'EV-202612-0002', customerId: 'thaipack-logistics', customerName: 'ThaiPack Logistics', deviceId: 'dev-cnx-02', widthMm: 100, heightMm: 150, gapMm: 3, copies: 1850, dpi: 300, mediaType: 'direct_thermal', printerModel: 'TSC TE210', status: 'printed', createdAt: ts - 86400 * 2 },
        { eventId: 'EV-202612-0003', customerId: 'eastern-rfid', customerName: 'Eastern RFID Mfg.', deviceId: 'dev-ryg-03', widthMm: 70, heightMm: 25, gapMm: 3, copies: 2200, dpi: 300, mediaType: 'rfid', printerModel: 'Zebra ZT411R', status: 'printed', createdAt: ts - 86400 },
        { eventId: 'EV-202612-0004', customerId: 'metro-coldchain', customerName: 'Metro ColdChain Foods', deviceId: 'dev-bkk-04', widthMm: 40, heightMm: 22, gapMm: 2, copies: 3600, dpi: 203, mediaType: 'thermal_transfer', printerModel: 'Xprinter XP-365B', status: 'printed', createdAt: ts - 3600 * 8 },
      ], { triggerAuto: false });

      // Step C1: Order 1 — Closed-Won Multi-Line Order + Billing Note #1 + Paid Transfer + WHT 3%
      const o1 = createSalesOrderInternal({
        customerId: 'siam-apparel',
        lines: [{ sku: 'LBL-50x25-DT', qty: 20 }, { sku: 'RBN-WAX-110x300', qty: 10 }],
        source: 'studio_app',
        originRef: 'STUDIO-APP',
        originDetail: 'Reorder from activeLABEL Studio Stock Watchlist',
        ts: ts - 86400 * 12,
      });
      issueQuotation(o1.id, { ts: ts - 86400 * 11 });
      confirmCustomerPo(o1.id, { poNo: 'SA-PO-8801', ts: ts - 86400 * 11, autoChain: false });
      const o1Inv = issueTaxInvoice(o1.id, { ts: ts - 86400 * 10 });
      createBillingNote('siam-apparel', [o1Inv.invNo], ts - 86400 * 10);
      dispatchDeliveryOrder(o1.id, { ts: ts - 86400 * 9 });
      recordDeliveryStopOutcome(getOrderFull(o1.id).doNo, { status: 'delivered', podReceiver: 'Khun Somying', ts: ts - 86400 * 8 });
      recordCustomerReceipt({ invNo: o1Inv.invNo, method: 'Bank Transfer', whtRate: 3, bankName: 'KBANK', refCode: 'SLIP-8801', ts: ts - 86400 * 5 });
      sqlite.prepare("UPDATE billing_notes SET status = 'paid' WHERE customer_id = 'siam-apparel'").run();

      // Step C2: Order 2 — Back-to-Back SPO Flow! (Needs 20 rolls, hub has 14 -> auto PR + SPO for 6 short rolls -> HGRN -> AP -> PV -> INV -> DO -> Retry #2)
      const o2 = createSalesOrderInternal({
        customerId: 'eastern-rfid',
        lines: [{ sku: 'RFID-UHF-70x25', qty: 20 }],
        source: 'studio_app',
        originRef: 'STUDIO-APP',
        originDetail: 'UHF RFID batch order (20 rolls exceeds 14 on-hand → Back-to-Back SPO)',
        ts: ts - 86400 * 6,
      });
      issueQuotation(o2.id, { ts: ts - 86400 * 6 });
      const o2Po = confirmCustomerPo(o2.id, { poNo: 'ER-PO-2204', ts: ts - 86400 * 5, autoChain: false });
      if (o2Po.createdSpos?.[0]) {
        const spoNo = o2Po.createdSpos[0];
        shipPurchaseOrder(spoNo, { trackingNo: 'VTRK-B2B-01', ts: ts - 86400 * 4 });
        receivePurchaseOrderQc(spoNo, { defaultQc: 'pass', ts: ts - 86400 * 4, fromOrchestrator: true });
        const spoMatch = matchVendorInvoice3Way(spoNo, { vendorInvNo: 'TRF-B2B-101', ts: ts - 86400 * 4 });
        if (spoMatch.apNo) {
          recordSupplierPayment({ apNo: spoMatch.apNo, method: 'Bank Transfer', bankName: 'SCB', refCode: 'PV-B2B-01', ts: ts - 86400 * 3 });
        }
      }
      issueTaxInvoice(o2.id, { ts: ts - 86400 * 4 });
      dispatchDeliveryOrder(o2.id, { ts: ts - 86400 * 2 });
      recordDeliveryStopOutcome(getOrderFull(o2.id).doNo, { status: 'failed', failReason: 'Receiving dock closed (lunch/shift change)', ts: ts - 86400 });

      // Step C3: Order 3 — Delivered + Billing Note #2 + Pending PDC Cheque (ThaiPack)
      const o3 = createSalesOrderInternal({
        customerId: 'thaipack-logistics',
        lines: [{ sku: 'LBL-100x150-DT', qty: 18 }, { sku: 'RBN-WAX-110x300', qty: 6 }],
        source: 'studio_app',
        originRef: 'STUDIO-APP',
        originDetail: 'Monthly shipping label & wax-resin ribbon reorder',
        ts: ts - 86400 * 5,
      });
      issueQuotation(o3.id, { ts: ts - 86400 * 5 });
      confirmCustomerPo(o3.id, { poNo: 'TP-PO-4410', ts: ts - 86400 * 4, autoChain: false });
      const o3Inv = issueTaxInvoice(o3.id, { ts: ts - 86400 * 4 });
      createBillingNote('thaipack-logistics', [o3Inv.invNo], ts - 86400 * 4);
      dispatchDeliveryOrder(o3.id, { ts: ts - 86400 * 3 });
      recordDeliveryStopOutcome(getOrderFull(o3.id).doNo, { status: 'delivered', podReceiver: 'Khun Anan', ts: ts - 86400 * 2 });
      recordCustomerReceipt({ invNo: o3Inv.invNo, method: 'Cheque (PDC)', whtRate: 3, bankName: 'SCB', chequeNo: 'CHQ-554102', chequeDate: new Date((ts + 8 * 86400) * 1000).toISOString().slice(0, 10), ts: ts - 86400 });

      // Step C4: Order 4 — Credit Hold Exception (Metro ColdChain exceeds ฿45k limit!)
      const o4 = createSalesOrderInternal({
        customerId: 'metro-coldchain',
        lines: [{ sku: 'RFID-UHF-70x25', qty: 40 }],
        source: 'studio_app',
        originRef: 'STUDIO-APP',
        originDetail: 'Cold-chain RFID rollout request (exceeds ฿45,000 credit limit)',
        note: 'Large RFID rollout request — exceeds credit limit',
        ts: ts - 3600 * 10,
      });
      issueQuotation(o4.id, { ts: ts - 3600 * 9 });
      confirmCustomerPo(o4.id, { poNo: 'MC-PO-9901', ts: ts - 3600 * 8, autoChain: false });

      // Step C5: REAL Telemetry Depletion Event EV-202612-0005 -> causally creates auto-RFQ & auto-QT for Siam Apparel!
      ingestPrintEvents([
        { eventId: 'EV-202612-0005', customerId: 'siam-apparel', customerName: 'Siam Apparel Co.', deviceId: 'dev-bkk-01', widthMm: 40, heightMm: 22, gapMm: 2, copies: 16500, dpi: 203, mediaType: 'thermal_transfer', printerModel: 'Zebra ZD421', status: 'printed', createdAt: ts - 3600 * 3 },
      ], { triggerAuto: true });

      // Step C6: Custom-Spec RFQ awaiting human estimator pricing (never mutated silently by autoQuote!)
      createSalesOrderInternal({
        customerId: 'eastern-rfid',
        lines: [{ sku: 'LBL-100x150-DT', qty: 25 }],
        source: 'manual_rfq',
        originRef: 'CUSTOM-SPEC',
        originDetail: 'Custom chemical-resistant drum die-cut spec — requires manual estimator review',
        requiresManualQuote: true,
        note: 'Awaiting estimator quote for custom adhesive',
        ts: ts - 3600 * 2,
      });

      // Step D: CAUSAL Auto-Replenishment RPOs (triggered because RFID avail 0 <= ROP 15 & LBL-40x22-TT avail 42 <= ROP 45)
      const rep = runAutoReplenishment(ts - 86400 * 3);
      for (const rpo of rep.created) {
        if (rpo.supplier_id === 'sup-thai-rfid') {
          shipPurchaseOrder(rpo.po_no, { trackingNo: 'VTRK-RF99', ts: ts - 86400 * 2 });
          receivePurchaseOrderQc(rpo.po_no, { passQtyBySku: { 'RFID-UHF-70x25': 28 }, failQtyBySku: { 'RFID-UHF-70x25': 2 }, note: '2 rolls crushed core on arrival', ts: ts - 86400, fromOrchestrator: true });
          const full = getPurchaseOrderFull(rpo.po_no);
          // Vendor bills full 30 rolls instead of 28 passed -> 3-Way Variance Hold!
          matchVendorInvoice3Way(rpo.po_no, { vendorInvNo: 'TRF-INV-771', vendorSubtotal: r2(full.subtotal), ts: ts - 3600 * 12 });
        } else {
          shipPurchaseOrder(rpo.po_no, { trackingNo: 'VTRK-SL41', ts: ts - 86400 * 2 });
          receivePurchaseOrderQc(rpo.po_no, { defaultQc: 'pass', ts: ts - 86400, fromOrchestrator: true });
          matchVendorInvoice3Way(rpo.po_no, { vendorInvNo: 'SLF-INV-302', ts: ts - 3600 * 18 });
        }
      }

      // Step E: Seed 1 active On-Site Printer Repair FSM Case ready for spare part issue & billing
      createServiceTicketInternal({
        customerId: 'siam-apparel',
        customerName: 'Siam Apparel Co.',
        refDocNo: 'dev-bkk-01',
        deviceId: 'dev-bkk-01',
        sku: 'PH-203DPI-STD',
        qty: 1,
        type: 'PRINTER_REPAIR',
        priority: 'high',
        assignedTech: 'Somkiat T. (BKK Field)',
        visitMode: 'onsite',
        warrantyCovered: false,
        laborFee: 1200,
        status: 'diagnosing',
        diagnosis: 'Right-edge barcode fading on 203 DPI test pattern — recommend printhead PH-203DPI-STD replacement & platen calibration.',
        summary: 'On-site inspection for Zebra ZD421 (dev-bkk-01): faded right-edge bars during batch print.',
        autoCreated: false,
        ts: ts - 3600 * 4,
      });

      logAuto('system', obNo, 'executed', `Initialized causally grounded ERP v2 (${obNo} → Telemetry EV-202612-0005 → B2B SPO → Auto-ROP RPOs → FSM Case)`, ts);
    });
  }

  if (seed) seedInitialErpData();

  return {
    sanitizePrintEvent,
    ingestPrintEvents,
    createSalesOrder,
    issueQuotation,
    confirmCustomerPo,
    issueTaxInvoice,
    createBillingNote,
    collectBillingNotePayment,
    getDocumentLineage,
    getAccountLedger,
    getSkuStockCard,
    dispatchDeliveryOrder,
    recordDeliveryStopOutcome,
    confirmCustomerGrn,
    runAutoReplenishment,
    shipPurchaseOrder,
    receivePurchaseOrderQc,
    matchVendorInvoice3Way,
    recordCustomerReceipt,
    updateChequeStatus,
    recordSupplierPayment,
    runAutoDunning,
    issueCreditDebitNote,
    processRmaClaim,
    createServiceTicket: (payload) => tx(() => createServiceTicketInternal(payload)),
    getServiceCaseFull,
    updateServiceCase,
    issueServiceSparePart,
    billServiceCase,
    completeServiceCase,
    resolveServiceTicket: ({ ticketNo, resolution = 'Resolved & confirmed' }) =>
      completeServiceCase(ticketNo, { resolution }),
    adjustStock: ({ sku, qtyDelta, note = 'Manual adjustment', ts = nowSec() }) =>
      tx(() => {
        const prod = plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(sku));
        if (!prod) throw new Error('SKU not found');
        const delta = Math.round(Number(qtyDelta) || 0);
        if (!delta) throw new Error('Delta must be non-zero');
        const oldVal = r2(prod.on_hand * prod.avg_cost);
        const nextOnHand = Math.max(0, prod.on_hand + delta);
        const actualDelta = nextOnHand - prod.on_hand;
        if (actualDelta === 0) return prod;
        const unitCost = prod.avg_cost || prod.std_cost;
        const valDelta = nextOnHand === 0 ? -oldVal : r2(actualDelta * unitCost);
        const nextAvg = nextOnHand > 0 ? (oldVal + valDelta) / nextOnHand : prod.std_cost;
        sqlite.prepare('UPDATE products SET on_hand = ?, avg_cost = ? WHERE sku = ?').run(nextOnHand, nextAvg, sku);
        addMovement({ sku, movementType: 'ADJUST', bucket: 'ON_HAND', qtyDelta: actualDelta, unitCost: r2(unitCost), refNo: 'ADJ', note, ts });
        if (Math.abs(valDelta) > 0.01) {
          const absV = Math.abs(valDelta);
          postJournal({
            refNo: `ADJ-${sku.slice(0, 8)}`,
            sourceModule: 'WMS_ADJ',
            memo: `Stock adjustment ${sku} (${actualDelta > 0 ? '+' : ''}${actualDelta}) — ${note}`,
            lines: valDelta > 0
              ? [{ accountCode: '1140', dr: absV, cr: 0 }, { accountCode: '5200', dr: 0, cr: absV }]
              : [{ accountCode: '5200', dr: absV, cr: 0 }, { accountCode: '1140', dr: 0, cr: absV }],
            ts,
          });
        }
        return plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(sku));
      }),
    upsertCustomer: (c) =>
      tx(() => {
        const id = String(c.id || c.name || '').toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 48);
        if (!id) throw new Error('Customer ID required');
        sqlite
          .prepare(
            `INSERT INTO customers (id, name, tax_id, zone, address, email, credit_limit, terms_days, credit_hold, tier, auto_accept_qt, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name=excluded.name, tax_id=excluded.tax_id, zone=excluded.zone, address=excluded.address, email=excluded.email,
             credit_limit=excluded.credit_limit, terms_days=excluded.terms_days, credit_hold=excluded.credit_hold, tier=excluded.tier, auto_accept_qt=excluded.auto_accept_qt`,
          )
          .run(id, c.name || id, c.taxId || '', c.zone || 'BKK-Central', c.address || '', c.email || '', r2(c.creditLimit ?? 100000), Math.round(c.termsDays ?? 30), c.creditHold ? 1 : 0, c.tier || 'STANDARD', c.autoAcceptQt ? 1 : 0, nowSec());
        return getCustomerCreditSummary(id);
      }),
    upsertSupplier: (s) =>
      tx(() => {
        const id = String(s.id || s.name || '').toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 48);
        if (!id) throw new Error('Supplier ID required');
        sqlite
          .prepare(
            `INSERT INTO suppliers (id, name, tax_id, lead_time_days, terms_days, created_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name=excluded.name, tax_id=excluded.tax_id, lead_time_days=excluded.lead_time_days, terms_days=excluded.terms_days`,
          )
          .run(id, s.name || id, s.taxId || '', Math.round(s.leadTimeDays ?? 3), Math.round(s.termsDays ?? 30), nowSec());
        return plain(sqlite.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
      }),
    upsertProduct: (p) =>
      tx(() => {
        const sku = String(p.sku || '').trim().slice(0, 40);
        if (!sku) throw new Error('SKU required');
        const exists = plain(sqlite.prepare('SELECT sku FROM products WHERE sku = ?').get(sku));
        const initQty = Math.max(0, Math.round(Number(p.onHand || 0)));
        const stdCost = r2(p.stdCost || 100);
        sqlite
          .prepare(
            `INSERT INTO products (sku, name, category, width_mm, height_mm, labels_per_roll, unit, supplier_id, std_cost, base_price, tier1_qty, tier1_price, tier2_qty, tier2_price, reorder_point, reorder_qty, on_hand, avg_cost)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(sku) DO UPDATE SET name=excluded.name, category=excluded.category, width_mm=excluded.width_mm, height_mm=excluded.height_mm,
             labels_per_roll=excluded.labels_per_roll, unit=excluded.unit, supplier_id=excluded.supplier_id, std_cost=excluded.std_cost,
             base_price=excluded.base_price, tier1_qty=excluded.tier1_qty, tier1_price=excluded.tier1_price, tier2_qty=excluded.tier2_qty,
             tier2_price=excluded.tier2_price, reorder_point=excluded.reorder_point, reorder_qty=excluded.reorder_qty`,
          )
          .run(sku, p.name || sku, p.category || 'LABEL', Number(p.widthMm || 50), Number(p.heightMm || 30), Math.round(p.labelsPerRoll || 1000), p.unit || 'rolls', p.supplierId || 'sup-siam-factory', stdCost, r2(p.basePrice || 150), Math.round(p.tier1Qty || 10), r2(p.tier1Price || 140), Math.round(p.tier2Qty || 30), r2(p.tier2Price || 130), Math.round(p.reorderPoint || 20), Math.round(p.reorderQty || 50), initQty, stdCost);
        if (!exists && initQty > 0 && stdCost > 0) {
          const val = r2(initQty * stdCost);
          addMovement({ sku, movementType: 'OPENING', bucket: 'ON_HAND', qtyDelta: initQty, unitCost: stdCost, refNo: 'OPEN-SKU', note: `Opening balance for new SKU ${sku}` });
          postJournal({
            refNo: `OPN-${sku.slice(0, 8)}`,
            sourceModule: 'OPENING',
            memo: `Opening stock balance for ${sku} (${initQty} @ ฿${stdCost})`,
            lines: [
              { accountCode: '1140', dr: val, cr: 0 },
              { accountCode: '3100', dr: 0, cr: val },
            ],
          });
        }
        return plain(sqlite.prepare('SELECT * FROM products WHERE sku = ?').get(sku));
      }),
    upsertFleet: (f) =>
      tx(() => {
        const id = String(f.id || f.zone || '').toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 40);
        if (!id) throw new Error('Driver ID required');
        sqlite
          .prepare('INSERT INTO fleet_drivers (id, zone, driver_name, vehicle_plate, capacity_rolls, active) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(id) DO UPDATE SET zone=excluded.zone, driver_name=excluded.driver_name, vehicle_plate=excluded.vehicle_plate, capacity_rolls=excluded.capacity_rolls')
          .run(id, f.zone || 'BKK-Central', f.driverName || id, f.vehiclePlate || 'กข-1000', Math.round(f.capacityRolls || 200));
        return plain(sqlite.prepare('SELECT * FROM fleet_drivers WHERE id = ?').get(id));
      }),
    closeAccountingPeriod: (ym, status = 'CLOSED', note = '') =>
      tx(() => {
        sqlite
          .prepare('INSERT INTO accounting_periods (ym, status, closed_at, note) VALUES (?, ?, ?, ?) ON CONFLICT(ym) DO UPDATE SET status=excluded.status, closed_at=excluded.closed_at, note=excluded.note')
          .run(ym, status, status === 'CLOSED' ? nowSec() : null, note);
        return plain(sqlite.prepare('SELECT * FROM accounting_periods WHERE ym = ?').get(ym));
      }),
    updateAutomationConfig: (patch) => {
      const cur = getAutomationConfig();
      const nextMode = patch.mode && ['auto', 'hybrid', 'manual'].includes(patch.mode) ? patch.mode : cur.mode;
      let nextRules = { ...cur.rules, ...(patch.rules || {}) };
      if (patch.mode === 'auto') {
        for (const k of Object.keys(DEFAULT_AUTOMATION_RULES)) nextRules[k] = true;
      }
      const nextEnabled = nextMode === 'manual'
        ? 0
        : (typeof patch.enabled === 'boolean'
            ? (patch.enabled ? 1 : 0)
            : (patch.mode ? 1 : (cur.enabled ? 1 : 0)));
      sqlite
        .prepare('UPDATE automation_config SET mode = ?, enabled = ?, rules_json = ? WHERE id = 1')
        .run(nextMode, nextEnabled, JSON.stringify(nextRules));
      return getAutomationConfig();
    },
    getAutomationConfig,
    cancelSalesOrder,
    disposeQuarantineStock,
    completePrintheadPm,
    upsertGlAccount,
    getSubledgerReconciliation,
    createPurchaseOrder: (payload) => tx(() => createPurchaseOrderInternal(payload)),
    getPurchaseOrderFull,
    getOrderFull,
    queryOrders,
    getPrintStats,
    getTrialBalance,
    getIncomeStatement,
    getBalanceSheet,
    getVatAndWhtReport,
    getBootstrapSnapshot,
    resolveException,
    runAutonomousCycle,
    orchestrateOrder,
    simulateScenario,
    getCustomerCreditSummary,
  };
}
