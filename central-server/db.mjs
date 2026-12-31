import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Convert null-prototype row(s) returned by node:sqlite into plain objects.
 */
export function plain(row) {
  return row ? { ...row } : null;
}

export function plainAll(rows) {
  return Array.isArray(rows) ? rows.map((r) => ({ ...r })) : [];
}

/**
 * Standard Thai B2B Chart of Accounts for Label & Auto-ID Supplies Trading.
 */
export const DEFAULT_COA = [
  { code: '1101', name: 'Cash on Hand (เงินสด)', category: 'ASSET', normal_side: 'DR' },
  { code: '1110', name: 'Bank Deposit (เงินฝากธนาคาร)', category: 'ASSET', normal_side: 'DR' },
  { code: '1115', name: 'Post-Dated Cheque Receivable (เช็ครับล่วงหน้า)', category: 'ASSET', normal_side: 'DR' },
  { code: '1120', name: 'Accounts Receivable (ลูกหนี้การค้า)', category: 'ASSET', normal_side: 'DR' },
  { code: '1140', name: 'Merchandise Inventory (สินค้าคงคลัง)', category: 'ASSET', normal_side: 'DR' },
  { code: '1145', name: 'Quarantine / Defective Inventory (คลังของเสีย/เคลม)', category: 'ASSET', normal_side: 'DR' },
  { code: '1150', name: 'Input VAT 7% (ภาษีซื้อ)', category: 'ASSET', normal_side: 'DR' },
  { code: '1160', name: 'Withholding Tax Receivable (50 ทวิ)', category: 'ASSET', normal_side: 'DR' },
  { code: '2110', name: 'Accounts Payable (เจ้าหนี้การค้า)', category: 'LIABILITY', normal_side: 'CR' },
  { code: '2112', name: 'Accrued Purchases / GRNI (พักเจ้าหนี้รับของรอใบแจ้งหนี้)', category: 'LIABILITY', normal_side: 'CR' },
  { code: '2115', name: 'Post-Dated Cheque Payable (เช็คจ่ายล่วงหน้า)', category: 'LIABILITY', normal_side: 'CR' },
  { code: '2130', name: 'Output VAT 7% (ภาษีขาย)', category: 'LIABILITY', normal_side: 'CR' },
  { code: '2140', name: 'Withholding Tax Payable (ภ.ง.ด.3/53)', category: 'LIABILITY', normal_side: 'CR' },
  { code: '3100', name: 'Paid-in Capital & Retained Earnings (ทุนและกำไรสะสม)', category: 'EQUITY', normal_side: 'CR' },
  { code: '4100', name: 'Sales Revenue (รายได้จากการขาย)', category: 'REVENUE', normal_side: 'CR' },
  { code: '4110', name: 'Sales Returns & Allowances (รับคืน/ลดหนี้ CN)', category: 'REVENUE', normal_side: 'DR' },
  { code: '4120', name: 'Service & Repair Revenue (รายได้ค่าบริการ/ซ่อมบำรุง)', category: 'REVENUE', normal_side: 'CR' },
  { code: '5100', name: 'Cost of Goods Sold (ต้นทุนขาย COGS)', category: 'EXPENSE', normal_side: 'DR' },
  { code: '5200', name: 'Inventory Shrinkage & QC Scrap (สินค้าชำรุด/สูญหาย)', category: 'EXPENSE', normal_side: 'DR' },
];

export const DEFAULT_AUTOMATION_RULES = {
  autoTelemetryForecast: true,
  autoQuote: true,
  autoCreditCheck: true,
  autoStockReserveAndSpo: true,
  autoVendorFulfill: false,
  auto3WayMatch: true,
  autoInvoice: true,
  autoDispatchAndRoute: false,
  autoBillingNote: false,
  autoPaymentReceipt: false,
  autoDunning: true,
  autoAfterSalesAndRma: true,
};

export function ymFromSec(sec = Math.floor(Date.now() / 1000)) {
  const d = new Date(sec * 1000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function openErpDatabase(dbFilePath) {
  if (dbFilePath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  }

  const sqlite = new DatabaseSync(dbFilePath);
  if (dbFilePath !== ':memory:') {
    sqlite.exec('PRAGMA journal_mode = WAL;');
  }
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');

  // Create relational ACID schema
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS doc_sequences (
      prefix TEXT NOT NULL,
      ym TEXT NOT NULL,
      last_seq INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (prefix, ym)
    );

    CREATE TABLE IF NOT EXISTS gl_accounts (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      normal_side TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS accounting_periods (
      ym TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'OPEN',
      closed_at INTEGER,
      note TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tax_id TEXT DEFAULT '',
      zone TEXT DEFAULT 'BKK-Central',
      address TEXT DEFAULT '',
      email TEXT DEFAULT '',
      credit_limit REAL NOT NULL DEFAULT 100000,
      terms_days INTEGER NOT NULL DEFAULT 30,
      credit_hold INTEGER NOT NULL DEFAULT 0,
      tier TEXT NOT NULL DEFAULT 'STANDARD',
      auto_accept_qt INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tax_id TEXT DEFAULT '',
      lead_time_days INTEGER NOT NULL DEFAULT 3,
      terms_days INTEGER NOT NULL DEFAULT 30,
      on_time_count INTEGER NOT NULL DEFAULT 0,
      total_po_count INTEGER NOT NULL DEFAULT 0,
      qc_pass_qty INTEGER NOT NULL DEFAULT 0,
      qc_total_qty INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      sku TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'LABEL',
      width_mm REAL NOT NULL DEFAULT 50,
      height_mm REAL NOT NULL DEFAULT 30,
      labels_per_roll INTEGER NOT NULL DEFAULT 1000,
      unit TEXT NOT NULL DEFAULT 'rolls',
      supplier_id TEXT REFERENCES suppliers(id),
      std_cost REAL NOT NULL DEFAULT 100,
      base_price REAL NOT NULL DEFAULT 150,
      tier1_qty INTEGER NOT NULL DEFAULT 10,
      tier1_price REAL NOT NULL DEFAULT 142,
      tier2_qty INTEGER NOT NULL DEFAULT 30,
      tier2_price REAL NOT NULL DEFAULT 135,
      reorder_point INTEGER NOT NULL DEFAULT 25,
      reorder_qty INTEGER NOT NULL DEFAULT 60,
      on_hand INTEGER NOT NULL DEFAULT 0,
      reserved INTEGER NOT NULL DEFAULT 0,
      quarantine INTEGER NOT NULL DEFAULT 0,
      avg_cost REAL NOT NULL DEFAULT 100
    );

    CREATE TABLE IF NOT EXISTS fleet_drivers (
      id TEXT PRIMARY KEY,
      zone TEXT NOT NULL,
      driver_name TEXT NOT NULL,
      vehicle_plate TEXT NOT NULL,
      capacity_rolls INTEGER NOT NULL DEFAULT 200,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS print_events (
      event_id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      device_id TEXT NOT NULL,
      width_mm REAL NOT NULL DEFAULT 0,
      height_mm REAL NOT NULL DEFAULT 0,
      gap_mm REAL NOT NULL DEFAULT 0,
      copies INTEGER NOT NULL DEFAULT 1,
      dpi INTEGER NOT NULL DEFAULT 203,
      media_type TEXT NOT NULL DEFAULT 'unknown',
      printer_model TEXT NOT NULL DEFAULT 'Generic Thermal',
      status TEXT NOT NULL DEFAULT 'printed',
      created_at INTEGER NOT NULL,
      received_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_stock_forecasts (
      customer_id TEXT NOT NULL,
      sku TEXT NOT NULL,
      est_rolls_on_hand REAL NOT NULL DEFAULT 10,
      printed_labels_total INTEGER NOT NULL DEFAULT 0,
      daily_burn_labels REAL NOT NULL DEFAULT 0,
      auto_rfq_threshold REAL NOT NULL DEFAULT 3.0,
      last_auto_order_id TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (customer_id, sku)
    );

    CREATE TABLE IF NOT EXISTS printer_devices (
      device_id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      printer_model TEXT NOT NULL,
      dpi INTEGER NOT NULL DEFAULT 203,
      printed_meters_total REAL NOT NULL DEFAULT 0,
      pm_interval_meters REAL NOT NULL DEFAULT 25000,
      last_pm_meters REAL NOT NULL DEFAULT 0,
      last_seen_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_orders (
      id TEXT PRIMARY KEY,
      qt_no TEXT,
      po_no TEXT,
      inv_no TEXT,
      bn_no TEXT,
      do_no TEXT,
      grn_no TEXT,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'rfq_requested',
      source TEXT NOT NULL DEFAULT 'manual',
      origin_ref TEXT DEFAULT '',
      origin_detail TEXT DEFAULT '',
      requires_manual_quote INTEGER NOT NULL DEFAULT 0,
      payment_terms TEXT DEFAULT 'Net 30',
      qt_valid_until INTEGER,
      due_date INTEGER,
      subtotal REAL NOT NULL DEFAULT 0,
      discount_total REAL NOT NULL DEFAULT 0,
      vat_amount REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      cogs_total REAL NOT NULL DEFAULT 0,
      carrier TEXT DEFAULT '',
      tracking_no TEXT DEFAULT '',
      hold_reason TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      quoted_at INTEGER,
      ordered_at INTEGER,
      invoiced_at INTEGER,
      shipped_at INTEGER,
      received_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS sales_order_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
      line_no INTEGER NOT NULL,
      sku TEXT NOT NULL,
      item_name TEXT NOT NULL,
      qty INTEGER NOT NULL,
      reserved_qty INTEGER NOT NULL DEFAULT 0,
      shipped_qty INTEGER NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'rolls',
      list_price REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 0,
      discount_pct REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      cost_unit REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS credit_debit_notes (
      no TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      inv_no TEXT NOT NULL,
      order_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      reason TEXT DEFAULT '',
      subtotal REAL NOT NULL DEFAULT 0,
      vat_amount REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      po_no TEXT PRIMARY KEY,
      pr_no TEXT DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'back_to_back',
      linked_order_id TEXT,
      trigger_source TEXT DEFAULT '',
      trigger_detail TEXT DEFAULT '',
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'po_issued',
      eta_date TEXT DEFAULT '',
      tracking_no TEXT DEFAULT '',
      hgrn_no TEXT,
      vendor_inv_no TEXT DEFAULT '',
      vendor_inv_subtotal REAL,
      matched_grn_subtotal REAL NOT NULL DEFAULT 0,
      match_status TEXT NOT NULL DEFAULT 'pending',
      match_note TEXT DEFAULT '',
      subtotal REAL NOT NULL DEFAULT 0,
      vat_amount REAL NOT NULL DEFAULT 0,
      grand_total REAL NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      shipped_at INTEGER,
      received_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS purchase_order_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      po_no TEXT NOT NULL REFERENCES purchase_orders(po_no) ON DELETE CASCADE,
      sku TEXT NOT NULL,
      item_name TEXT NOT NULL,
      ordered_qty INTEGER NOT NULL,
      received_pass_qty INTEGER NOT NULL DEFAULT 0,
      received_fail_qty INTEGER NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'rolls',
      unit_cost REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      sku TEXT NOT NULL,
      lot_no TEXT DEFAULT '',
      movement_type TEXT NOT NULL,
      bucket TEXT NOT NULL DEFAULT 'ON_HAND',
      qty_delta INTEGER NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      ref_no TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS delivery_routes (
      route_no TEXT PRIMARY KEY,
      zone TEXT NOT NULL,
      driver_id TEXT NOT NULL,
      driver_name TEXT NOT NULL,
      vehicle_plate TEXT NOT NULL,
      plan_date TEXT NOT NULL,
      is_retry INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS delivery_stops (
      id TEXT PRIMARY KEY,
      route_no TEXT NOT NULL REFERENCES delivery_routes(route_no) ON DELETE CASCADE,
      seq_no INTEGER NOT NULL DEFAULT 1,
      do_no TEXT NOT NULL,
      order_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      address TEXT DEFAULT '',
      items_summary TEXT DEFAULT '',
      total_qty INTEGER NOT NULL DEFAULT 0,
      attempt INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'out_for_delivery',
      fail_reason TEXT DEFAULT '',
      pod_receiver TEXT DEFAULT '',
      pod_note TEXT DEFAULT '',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ar_invoices (
      inv_no TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      issue_date INTEGER NOT NULL,
      due_date INTEGER NOT NULL,
      payment_terms TEXT DEFAULT 'Net 30',
      subtotal REAL NOT NULL,
      vat_amount REAL NOT NULL,
      grand_total REAL NOT NULL,
      cn_dn_adj REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_due REAL NOT NULL,
      bn_no TEXT,
      dunning_stage TEXT NOT NULL DEFAULT 'NONE',
      last_dunned_at INTEGER,
      status TEXT NOT NULL DEFAULT 'unbilled'
    );

    CREATE TABLE IF NOT EXISTS billing_notes (
      bn_no TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      inv_nos_json TEXT NOT NULL,
      total_amount REAL NOT NULL,
      issue_date INTEGER NOT NULL,
      due_date INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'billed'
    );

    CREATE TABLE IF NOT EXISTS ap_bills (
      ap_no TEXT PRIMARY KEY,
      po_no TEXT NOT NULL,
      hgrn_no TEXT NOT NULL,
      vendor_inv_no TEXT DEFAULT '',
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      issue_date INTEGER NOT NULL,
      due_date INTEGER NOT NULL,
      subtotal REAL NOT NULL,
      vat_amount REAL NOT NULL,
      grand_total REAL NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_due REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'open'
    );

    CREATE TABLE IF NOT EXISTS treasury_payments (
      no TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      ref_no TEXT NOT NULL,
      party_id TEXT DEFAULT '',
      party_name TEXT NOT NULL,
      gross_amount REAL NOT NULL,
      wht_rate REAL NOT NULL DEFAULT 0,
      wht_amount REAL NOT NULL DEFAULT 0,
      wht_cert_no TEXT DEFAULT '',
      net_amount REAL NOT NULL,
      method TEXT NOT NULL,
      bank_name TEXT DEFAULT '',
      ref_code TEXT DEFAULT '',
      cheque_no TEXT DEFAULT '',
      cheque_date TEXT DEFAULT '',
      cheque_status TEXT NOT NULL DEFAULT 'cleared',
      note TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      cleared_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS gl_journals (
      jrn_no TEXT PRIMARY KEY,
      period_ym TEXT NOT NULL,
      ref_no TEXT NOT NULL,
      source_module TEXT NOT NULL,
      memo TEXT NOT NULL,
      total_dr REAL NOT NULL,
      total_cr REAL NOT NULL,
      balanced INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gl_journal_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jrn_no TEXT NOT NULL REFERENCES gl_journals(jrn_no) ON DELETE CASCADE,
      account_code TEXT NOT NULL,
      account_name TEXT NOT NULL,
      dr REAL NOT NULL DEFAULT 0,
      cr REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS service_tickets (
      ticket_no TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      ref_doc_no TEXT DEFAULT '',
      order_id TEXT DEFAULT '',
      device_id TEXT DEFAULT '',
      sku TEXT DEFAULT '',
      qty INTEGER NOT NULL DEFAULT 0,
      type TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      assigned_tech TEXT DEFAULT '',
      visit_mode TEXT NOT NULL DEFAULT 'remote',
      sla_due_at INTEGER,
      diagnosis TEXT DEFAULT '',
      warranty_covered INTEGER NOT NULL DEFAULT 1,
      labor_fee REAL NOT NULL DEFAULT 0,
      parts_cost_total REAL NOT NULL DEFAULT 0,
      parts_bill_total REAL NOT NULL DEFAULT 0,
      service_inv_no TEXT DEFAULT '',
      customer_signoff TEXT DEFAULT '',
      rma_action TEXT NOT NULL DEFAULT 'NONE',
      resolution_doc_no TEXT DEFAULT '',
      auto_created INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      summary TEXT DEFAULT '',
      resolution TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      resolved_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS service_case_parts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_no TEXT NOT NULL REFERENCES service_tickets(ticket_no) ON DELETE CASCADE,
      sku TEXT NOT NULL,
      item_name TEXT NOT NULL,
      qty INTEGER NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 0,
      billable INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS service_case_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_no TEXT NOT NULL REFERENCES service_tickets(ticket_no) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'system',
      note TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL,
      doc_no TEXT DEFAULT '',
      stage TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'system',
      note TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      mode TEXT NOT NULL DEFAULT 'hybrid',
      enabled INTEGER NOT NULL DEFAULT 1,
      interval_sec INTEGER NOT NULL DEFAULT 15,
      rules_json TEXT NOT NULL,
      last_run_at INTEGER,
      total_actions INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS automation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule TEXT NOT NULL,
      ref_no TEXT NOT NULL,
      outcome TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exceptions_queue (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'high',
      ref_no TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      party_name TEXT DEFAULT '',
      title TEXT NOT NULL,
      reason TEXT NOT NULL,
      suggested_action TEXT DEFAULT '',
      payload_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'open',
      created_at INTEGER NOT NULL,
      resolved_at INTEGER
    );

    /* ============ STUDIO ACCOUNTS, PACKAGES & CLOUD LABEL SYNC (v1 1:1 / Team-Ready) ============ */
    CREATE TABLE IF NOT EXISTS studio_plans (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price_thb REAL NOT NULL DEFAULT 0,
      max_labels INTEGER NOT NULL DEFAULT 10,
      max_users INTEGER NOT NULL DEFAULT 1,
      features_json TEXT NOT NULL,
      description TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_orgs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      customer_id TEXT REFERENCES customers(id),
      plan_code TEXT NOT NULL DEFAULT 'FREE' REFERENCES studio_plans(code),
      max_labels_override INTEGER,
      features_override_json TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      upgrade_requested_plan TEXT DEFAULT '',
      upgrade_note TEXT DEFAULT '',
      deleted_at INTEGER,
      purge_after INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_users (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES studio_orgs(id),
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT 'owner',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      deleted_at INTEGER,
      purge_after INTEGER,
      last_login_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES studio_users(id),
      org_id TEXT NOT NULL REFERENCES studio_orgs(id),
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_labels (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES studio_orgs(id),
      owner_user_id TEXT NOT NULL REFERENCES studio_users(id),
      visibility TEXT NOT NULL DEFAULT 'personal',
      title TEXT NOT NULL,
      width_mm REAL NOT NULL DEFAULT 50,
      height_mm REAL NOT NULL DEFAULT 30,
      doc_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_oauth_identities (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      provider_subject TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES studio_users(id),
      email TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      UNIQUE(provider, provider_subject)
    );

    CREATE TABLE IF NOT EXISTS studio_oauth_states (
      state_hash TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      code_verifier TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      return_origin TEXT NOT NULL,
      remember_me INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS studio_oauth_handoffs (
      code_hash TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES studio_users(id),
      org_id TEXT NOT NULL REFERENCES studio_orgs(id),
      remember_me INTEGER NOT NULL DEFAULT 1,
      is_new_account INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS studio_password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES studio_users(id),
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      admin_email TEXT NOT NULL,
      ip TEXT DEFAULT '',
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      actor TEXT DEFAULT '',
      ip TEXT DEFAULT '',
      detail TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_so_status ON sales_orders(status);
    CREATE INDEX IF NOT EXISTS idx_so_cust ON sales_orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_sol_order ON sales_order_lines(order_id);
    CREATE INDEX IF NOT EXISTS idx_po_linked ON purchase_orders(linked_order_id);
    CREATE INDEX IF NOT EXISTS idx_pol_po ON purchase_order_lines(po_no);
    CREATE INDEX IF NOT EXISTS idx_ar_cust ON ar_invoices(customer_id, status);
    CREATE INDEX IF NOT EXISTS idx_gl_period ON gl_journals(period_ym);
    CREATE INDEX IF NOT EXISTS idx_gll_jrn ON gl_journal_lines(jrn_no);
    CREATE INDEX IF NOT EXISTS idx_exc_status ON exceptions_queue(status);
    CREATE INDEX IF NOT EXISTS idx_ev_cust ON print_events(customer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_scp_ticket ON service_case_parts(ticket_no);
    CREATE INDEX IF NOT EXISTS idx_scl_ticket ON service_case_logs(ticket_no);
    CREATE INDEX IF NOT EXISTS idx_studio_users_org ON studio_users(org_id);
    CREATE INDEX IF NOT EXISTS idx_studio_labels_org ON studio_labels(org_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_studio_sessions_user ON studio_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_studio_oauth_user ON studio_oauth_identities(user_id);
    CREATE INDEX IF NOT EXISTS idx_studio_oauth_states_exp ON studio_oauth_states(expires_at);
    CREATE INDEX IF NOT EXISTS idx_studio_oauth_handoffs_user ON studio_oauth_handoffs(user_id);
    CREATE INDEX IF NOT EXISTS idx_studio_resets_email ON studio_password_resets(email);
    CREATE INDEX IF NOT EXISTS idx_admin_sessions_exp ON admin_sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_sec_audit_time ON security_audit_logs(created_at);
  `);

  // Re-entrant transaction wrapper using SAVEPOINT when nested
  let txDepth = 0;
  function tx(fn) {
    if (txDepth === 0) {
      sqlite.exec('BEGIN IMMEDIATE;');
      txDepth += 1;
      try {
        const result = fn();
        sqlite.exec('COMMIT;');
        txDepth -= 1;
        return result;
      } catch (err) {
        try { sqlite.exec('ROLLBACK;'); } catch {}
        txDepth -= 1;
        throw err;
      }
    }
    const sp = `sp_${txDepth}`;
    sqlite.exec(`SAVEPOINT ${sp};`);
    txDepth += 1;
    try {
      const result = fn();
      sqlite.exec(`RELEASE SAVEPOINT ${sp};`);
      txDepth -= 1;
      return result;
    } catch (err) {
      try { sqlite.exec(`ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp};`); } catch {}
      txDepth -= 1;
      throw err;
    }
  }

  function nextDocNo(prefix, tsSec = Math.floor(Date.now() / 1000)) {
    const ym = ymFromSec(tsSec);
    sqlite
      .prepare('INSERT INTO doc_sequences (prefix, ym, last_seq) VALUES (?, ?, 0) ON CONFLICT(prefix, ym) DO NOTHING')
      .run(prefix, ym);
    sqlite
      .prepare('UPDATE doc_sequences SET last_seq = last_seq + 1 WHERE prefix = ? AND ym = ?')
      .run(prefix, ym);
    const row = sqlite
      .prepare('SELECT last_seq FROM doc_sequences WHERE prefix = ? AND ym = ?')
      .get(prefix, ym);
    return `${prefix}-${ym}-${String(row.last_seq).padStart(4, '0')}`;
  }

  // Safe idempotent migrations for existing databases
  for (const ddl of [
    'ALTER TABLE purchase_orders ADD COLUMN matched_grn_subtotal REAL NOT NULL DEFAULT 0;',
    "ALTER TABLE purchase_orders ADD COLUMN pr_no TEXT DEFAULT '';",
    "ALTER TABLE purchase_orders ADD COLUMN trigger_source TEXT DEFAULT '';",
    "ALTER TABLE purchase_orders ADD COLUMN trigger_detail TEXT DEFAULT '';",
    "ALTER TABLE sales_orders ADD COLUMN origin_ref TEXT DEFAULT '';",
    "ALTER TABLE sales_orders ADD COLUMN origin_detail TEXT DEFAULT '';",
    'ALTER TABLE sales_orders ADD COLUMN requires_manual_quote INTEGER NOT NULL DEFAULT 0;',
    "ALTER TABLE service_tickets ADD COLUMN device_id TEXT DEFAULT '';",
    "ALTER TABLE service_tickets ADD COLUMN assigned_tech TEXT DEFAULT '';",
    "ALTER TABLE service_tickets ADD COLUMN visit_mode TEXT NOT NULL DEFAULT 'remote';",
    'ALTER TABLE service_tickets ADD COLUMN sla_due_at INTEGER;',
    "ALTER TABLE service_tickets ADD COLUMN diagnosis TEXT DEFAULT '';",
    'ALTER TABLE service_tickets ADD COLUMN warranty_covered INTEGER NOT NULL DEFAULT 1;',
    'ALTER TABLE service_tickets ADD COLUMN labor_fee REAL NOT NULL DEFAULT 0;',
    'ALTER TABLE service_tickets ADD COLUMN parts_cost_total REAL NOT NULL DEFAULT 0;',
    'ALTER TABLE service_tickets ADD COLUMN parts_bill_total REAL NOT NULL DEFAULT 0;',
    "ALTER TABLE service_tickets ADD COLUMN service_inv_no TEXT DEFAULT '';",
    "ALTER TABLE service_tickets ADD COLUMN customer_signoff TEXT DEFAULT '';",
    "ALTER TABLE studio_users ADD COLUMN phone TEXT DEFAULT '';",
    'ALTER TABLE studio_users ADD COLUMN deleted_at INTEGER;',
    'ALTER TABLE studio_users ADD COLUMN purge_after INTEGER;',
    'ALTER TABLE studio_orgs ADD COLUMN deleted_at INTEGER;',
    'ALTER TABLE studio_orgs ADD COLUMN purge_after INTEGER;',
  ]) {
    try {
      sqlite.exec(ddl);
    } catch {
      // column already exists
    }
  }

  // Always ensure base Chart of Accounts, current period, and automation_config row exist
  const insCoa = sqlite.prepare(
    'INSERT OR IGNORE INTO gl_accounts (code, name, category, normal_side, active) VALUES (?, ?, ?, ?, 1)',
  );
  for (const acc of DEFAULT_COA) {
    insCoa.run(acc.code, acc.name, acc.category, acc.normal_side);
  }
  const currentYm = ymFromSec();
  sqlite
    .prepare("INSERT OR IGNORE INTO accounting_periods (ym, status, note) VALUES (?, 'OPEN', 'Current fiscal month')")
    .run(currentYm);
  sqlite
    .prepare('INSERT OR IGNORE INTO automation_config (id, mode, enabled, interval_sec, rules_json, last_run_at, total_actions) VALUES (1, ?, 1, 15, ?, NULL, 0)')
    .run('hybrid', JSON.stringify(DEFAULT_AUTOMATION_RULES));

  // Idempotent default Studio packages
  const nowSec = Math.floor(Date.now() / 1000);
  const insPlan = sqlite.prepare(
    `INSERT OR IGNORE INTO studio_plans (code, name, price_thb, max_labels, max_users, features_json, description, active, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  );
  insPlan.run(
    'FREE',
    'Free',
    0,
    10,
    1,
    JSON.stringify({
      batchPrint: false,
      aiDesigner: false,
      rfidEncode: false,
      companyTemplates: false,
      multiAcross: true,
      serialization: true,
    }),
    'Single-user starter plan: up to 10 saved labels with core 1-bit thermal printing, barcodes, QR, multi-across, and serialization.',
    nowSec,
  );
  insPlan.run(
    'PRO',
    'Pro',
    490,
    -1,
    1,
    JSON.stringify({
      batchPrint: true,
      aiDesigner: true,
      rfidEncode: false,
      companyTemplates: false,
      multiAcross: true,
      serialization: true,
    }),
    'Unlimited labels with CSV/Excel Batch Print and AI Label Designer for growing operations.',
    nowSec,
  );
  insPlan.run(
    'TEAM',
    'Team / Enterprise',
    1490,
    -1,
    10,
    JSON.stringify({
      batchPrint: true,
      aiDesigner: true,
      rfidEncode: true,
      companyTemplates: true,
      multiAcross: true,
      serialization: true,
    }),
    'Multi-user organization workspace with Company Template Library, RFID EPC encoding, and unlimited labels.',
    nowSec,
  );

  return {
    sqlite,
    tx,
    nextDocNo,
    plain,
    plainAll,
    close: () => sqlite.close(),
  };
}
